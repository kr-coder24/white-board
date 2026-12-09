const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const User = require("../models/User");
const { getSession } = require("../services/sessionService");
const { createBoardQueue, runBoardTask } = require("../services/boardQueue");
const { createBoardFeed, createSnapshotCache, findReceipt, readChanges, recordEvent, runTransaction,
  SNAPSHOT_CHUNK_ITEMS, SNAPSHOT_CHUNK_BYTES } = require("../services/boardSync");
const strokes = require("../services/strokeService");
const { saveImage } = require("../services/boardAssets");
const { validateStrokePayload, validateStrokeUpdate, isId, isPoint, isBounds, isRecord, validateStyle } = require("../utils/validateStroke");
const { boardPermissions, getShareLinks, canReadBoard, canWriteBoard, canMutateStroke } = require("./boardAuth");
const { createPreviewDelivery } = require("./previewDelivery");
const { createRoomRealtime } = require("./roomRealtime");

const roomPreviews = new WeakMap();
const realtimeRooms = new WeakMap();

function roomName(boardId) {
  return `board:${boardId}`;
}

async function publishPresence(io, boardId, joiningSocket) {
  const room = roomName(boardId);
  const members = await io.in(room).fetchSockets();
  roomPreviews.get(io)?.setPresence(room, members, Boolean(process.env.REDIS_URL));
  const users = new Map(members.filter((member) => member.data.user)
    .map(({ data }) => [data.user.userId, data.user]));
  io.to(room).emit("room-users", [...users.values()]);
  if (joiningSocket?.rooms.has(room)) {
    joiningSocket.emit("cursor-snapshot", members
      .filter((member) => member.id !== joiningSocket.id && member.data.cursor)
      .map((member) => member.data.cursor));
  }
}

async function applyPermissions(io, board) {
  const room = roomName(String(board._id));
  const members = await io.in(room).fetchSockets();
  await Promise.all(members.map(async (member) => {
    const { user, shareId } = member.data;
    const access = boardPermissions(board, user?.userId, shareId);
    member.emit("board-access", { ...access, ...(access.isOwner && { shareLinks: getShareLinks(board) }) });
    if (!access.canRead) {
      await member.leave(room);
      await realtimeRooms.get(io)?.leaveVoice(io.of("/").sockets.get(member.id));
      io.to(room).emit("cursor-left", { cursorId: member.id });
    } else {
      member.data.canWrite = access.canWrite;
    }
  }));
  await publishPresence(io, String(board._id));
}

async function removeBoard(io, boardId) {
  const room = roomName(boardId);
  io.to(room).emit("board-deleted");
  await io.in(room).socketsLeave(room);
  await realtimeRooms.get(io)?.removeAll(boardId);
}

const rejected = (message, terminal = false) => ({ ok: false, message, terminal });

function makeRateLimit(limit) {
  let windowStart = 0;
  let count = 0;
  return () => {
    const now = Date.now();
    if (now - windowStart >= 1000) {
      windowStart = now;
      count = 0;
    }
    return ++count <= limit;
  };
}

async function applyOperation(board, user, data, session, prepared) {
  const { kind, operationId, strokeId } = data;
  const boardId = String(board._id);
  const receipt = `${user.userId}:${operationId}`;
  if (session) {
    const event = await findReceipt(boardId, receipt, session);
    if (event) {
      if (event.payload.strokeId !== strokeId) return rejected("Operation ID already used");
      return { ok: true, stroke: event.payload.stroke, revision: event.revision, duplicate: true };
    }
  }
  const stored = await strokes.findStroke(boardId, strokeId, session);
  if (stored?.recentOperations?.includes(receipt)) {
    return { ok: true, stroke: strokes.publicStroke(stored), duplicate: true, ...(session && { revision: board.revision || 0 }) };
  }

  async function saved(stroke) {
    const visible = strokes.publicStroke(stroke);
    const result = { ok: true, stroke: visible };
    if (session) result.revision = await recordEvent(boardId, "edit", { strokeId, stroke: visible }, session, receipt);
    return result;
  }

  if (kind === "create") {
    if (stored) return rejected("This element already exists");
    const result = prepared || validateStrokePayload({ ...data.stroke, strokeId });
    if (!result.ok) return result;
    return saved(await strokes.addStroke(boardId, result.stroke, user.userId, user.name, receipt, session));
  }

  if (!stored) return rejected("This element no longer exists");
  let updates;
  if (kind === "vote") {
    if (stored.isDeleted || stored.type !== "sticky" || typeof data.voted !== "boolean") {
      return rejected("Voting requires an active sticky note");
    }
    const votes = (stored.votes || []).filter((vote) => vote.userId !== user.userId);
    if (data.voted) votes.push({ userId: user.userId, userName: user.name });
    updates = { votes };
  } else {
    if (!canMutateStroke(board, stored, user.userId)) return rejected("You cannot edit this element");
    if (kind === "update" && !stored.isDeleted) {
      const result = validateStrokeUpdate(stored, data.updates);
      if (!result.ok) return result;
      updates = result.updates;
    } else if (kind === "delete" || kind === "restore") {
      updates = { isDeleted: kind === "delete" };
    } else {
      return rejected("Invalid operation for this element");
    }
  }

  return saved(await strokes.updateStrokeDoc(boardId, strokeId, updates, receipt, session));
}

async function sendSnapshot(socket, boardId, snapshotId, session, isCurrent) {
  const cursor = strokes.streamBoardStrokes(boardId, session);
  let chunk = [];
  let chunkBytes = 0;
  let sequence = 0;

  async function sendChunk() {
    if (!isCurrent()) return false;
    const accepted = await socket.timeout(10000).emitWithAck("board-load-chunk", { snapshotId, sequence, strokes: chunk });
    chunk = [];
    chunkBytes = 0;
    sequence++;
    return accepted === true && isCurrent();
  }

  try {
    for await (const stroke of cursor) {
      if (!isCurrent()) return null;
      const bytes = Buffer.byteLength(JSON.stringify(stroke));
      if (chunk.length && (chunk.length >= SNAPSHOT_CHUNK_ITEMS || chunkBytes + bytes > SNAPSHOT_CHUNK_BYTES) && !await sendChunk()) return null;
      chunk.push(stroke);
      chunkBytes += bytes;
    }
    const cache = sequence === 0 && chunkBytes <= SNAPSHOT_CHUNK_BYTES ? chunk : null;
    if (chunk.length && !await sendChunk()) return null;
    return { sequence, cache };
  } finally {
    await cursor.close();
  }
}

function boardState(state, distributed) {
  return {
    ...state.contents, canWrite: state.canWrite, isOwner: state.isOwner, shareMode: state.shareMode,
    ...(distributed && { revision: state.revision }),
    ...(state.isOwner && { shareLinks: getShareLinks(state.board) }),
  };
}

function setupSocket(io, { distributed = false } = {}) {
  const previewDelivery = createPreviewDelivery(io);
  const roomRealtime = createRoomRealtime(io);
  realtimeRooms.set(io, roomRealtime);
  roomPreviews.set(io, previewDelivery);
  // Distributed snapshots and live delivery must agree on the join boundary. MongoDB orders the writes.
  const runMembershipTask = distributed ? createBoardQueue() : runBoardTask;
  const snapshots = distributed ? createSnapshotCache() : null;
  const feed = distributed ? createBoardFeed(io, (event) => {
    const boardId = String(event.boardId);
    const room = roomName(boardId);
    const namespace = io.of("/");
    return runMembershipTask(boardId, async () => {
      const sockets = [...(namespace.adapter.rooms.get(room) || [])];
      for (const id of sockets) {
        const member = namespace.sockets.get(id);
        if (!member || event.revision <= member.data.boardRevision) continue;
        if (event.revision !== member.data.boardRevision + 1) {
          member.conn.close();
          continue;
        }
        member.data.boardRevision = event.revision;
        if (event.kind === "edit") {
          member.emit("board-change", { ...event.payload, revision: event.revision });
        } else if (event.kind === "access") {
          const access = boardPermissions(event.payload, member.data.user?.userId, member.data.shareId);
          member.data.canWrite = access.canWrite;
          member.emit("board-access", { ...access, revision: event.revision, ...(access.isOwner && { shareLinks: getShareLinks(event.payload) }) });
          if (!access.canRead) {
            delete member.data.cursor;
            await member.leave(room);
            await roomRealtime.leaveVoice(member);
            io.to(room).emit("cursor-left", { cursorId: member.id });
          }
        } else {
          member.emit("board-deleted");
          await member.leave(room);
          await roomRealtime.leaveVoice(member);
        }
      }
      if (event.kind === "access") publishPresence(io, boardId).catch((error) => console.error("Board presence error:", error.message));
    });
  }) : null;

  io.use(async (socket, next) => {
    try {
      const session = await getSession(socket.request.headers);
      if (!session) return next();
      const user = await User.findById(session.userId).select("name color").lean();
      if (!user) return next(new Error("Session expired"));
      socket.data.user = { userId: String(user._id), name: user.name, color: user.color };
      socket.data.expiresAt = session.expiresAt.getTime();
      socket.data.sessionId = session._id;
      next();
    } catch {
      next(new Error("Session expired"));
    }
  });

  io.on("connection", (socket) => {
    const { user, expiresAt, sessionId } = socket.data;
    if (sessionId) socket.join(`session:${sessionId}`);
    const expiryTimer = expiresAt && setTimeout(() => {
      socket.emit("session-expired");
      socket.disconnect(true);
    }, Math.max(0, expiresAt - Date.now()));
    expiryTimer?.unref();
    let joinVersion = 0;
    let stagingImage = false;
    const withinRateLimit = makeRateLimit(150);
    const withinCursorLimit = makeRateLimit(60);
    const previews = new Map();

    function inBoard() {
      return socket.data.boardId && socket.rooms.has(roomName(socket.data.boardId));
    }

    roomRealtime.register(socket, inBoard);

    function canPreview() {
      return inBoard() && !socket.data.snapshotId && socket.data.canWrite;
    }

    function rememberCursor(point, idle = false) {
      const cursor = { ...user, cursorId: socket.id, x: point.x, y: point.y, ...(idle && { idle: true }) };
      socket.data.cursor = cursor;
      return cursor;
    }

    async function leave() {
      const boardId = socket.data.boardId;
      if (!boardId) return;
      delete socket.data.boardId;
      delete socket.data.boardKind;
      delete socket.data.canWrite;
      delete socket.data.shareId;
      delete socket.data.boardRevision;
      delete socket.data.cursor;
      delete socket.data.snapshotId;
      delete socket.data.batchPreviews;
      const room = roomName(boardId);
      previewDelivery.leave(room, socket.id);
      for (const strokeId of previews.keys()) socket.to(room).emit("stroke-cancel", { strokeId });
      previews.clear();
      await socket.leave(room);
      await roomRealtime.leaveVoice(socket);
      if (user) socket.to(room).emit("cursor-left", { cursorId: socket.id });
      await publishPresence(io, boardId);
    }

    const logPresenceError = (error) => console.error("Board presence error:", error.message);

    socket.on("join-board", async (data) => {
      if (!withinRateLimit() || typeof data?.boardId !== "string" || (data.shareId && !isId(data.shareId))) return;
      const boardId = data.boardId.toLowerCase();
      const version = ++joinVersion;
      let snapshotSession;
      try {
        const joined = await runMembershipTask(boardId, async () => {
          if (!socket.connected || version !== joinVersion) return;
          if (feed && !feed.isReady()) {
            socket.emit("board-error", { message: "Board sync is starting", retryable: true });
            return;
          }
          if (!user || Date.now() >= expiresAt || !await getSession(socket.request.headers)) {
            await leave();
            socket.emit("board-error", { message: "Sign in to open this board" });
            return;
          }
          let state = await runTransaction(distributed, async (session) => {
            const access = await canReadBoard(boardId, user.userId, data.shareId, session);
            if (!access.ok) return access;
            const revision = access.board.revision || 0;
            const changes = session ? await readChanges(boardId, data.sinceRevision, revision, session) : null;
            const cached = snapshots?.read(boardId, revision);
            let contents;
            if (changes !== null) contents = { changes };
            else if (cached) contents = { strokes: cached };
            else if (data.chunkedSnapshots === true) {
              await strokes.migrateEmbeddedStrokes(boardId, session);
              contents = { snapshotId: randomUUID() };
            } else contents = { strokes: await strokes.getBoardStrokes(boardId, session) };
            return { ...access, contents, revision };
          });
          if (state.ok && state.contents.snapshotId && distributed) {
            // A read-only snapshot session keeps all cursor batches at the join revision.
            snapshotSession = await mongoose.startSession({ snapshot: true });
            const access = await canReadBoard(boardId, user.userId, data.shareId, snapshotSession);
            state = { ...state, ...access, revision: access.board?.revision || 0 };
          }
          if (!state.ok) {
            await leave();
            socket.emit("board-error", { message: "Board is unavailable or access was revoked" });
            return;
          }
          await leave();
          if (!socket.connected || version !== joinVersion || (feed && !feed.isReady())) return;
          if (state.contents.strokes) snapshots?.store(boardId, state.revision, state.contents.strokes);
          socket.data.boardId = boardId;
          socket.data.boardKind = state.board.kind || "board";
          socket.data.shareId = data.shareId || null;
          socket.data.canWrite = state.canWrite;
          socket.data.previewBatch = data.previewBatch === true;
          if (distributed) socket.data.boardRevision = state.revision;
          await socket.join(roomName(boardId));
          const { snapshotId } = state.contents;
          if (snapshotId) {
            socket.data.snapshotId = snapshotId;
            socket.emit("board-load-start", { snapshotId, ...(distributed && { revision: state.revision }) });
          } else socket.emit("board-state", boardState(state, distributed));
          if (user) socket.to(roomName(boardId)).emit("user-joined", user);
          return state;
        });
        if (!joined || version !== joinVersion) return;
        const { snapshotId } = joined.contents;
        if (snapshotId) {
          const isCurrent = () => socket.connected && version === joinVersion && inBoard() && socket.data.snapshotId === snapshotId;
          const result = await sendSnapshot(socket, boardId, snapshotId, snapshotSession, isCurrent);
          if (!result) {
            if (isCurrent()) socket.conn.close();
            return;
          }
          if (result.cache) snapshots?.store(boardId, joined.revision, result.cache);
          await runMembershipTask(boardId, async () => {
            if (!isCurrent()) return;
            const access = await canReadBoard(boardId, user.userId, data.shareId);
            if (!isCurrent()) return;
            if (!access.ok) {
              await leave();
              socket.emit("board-error", { message: "Board is unavailable or access was revoked" });
              return;
            }
            delete socket.data.snapshotId;
            socket.data.canWrite = access.canWrite;
            socket.emit("board-state", boardState({ ...access, revision: socket.data.boardRevision, contents: {
              snapshotId, chunks: result.sequence,
            } }, distributed));
          });
        }
        if (version === joinVersion && inBoard()) publishPresence(io, boardId, socket).catch(logPresenceError);
      } catch (error) {
        if (version !== joinVersion || !socket.connected) return;
        console.error("Board join error:", error.message);
        socket.emit("board-error", { message: "Failed to load board", retryable: true });
      } finally {
        await snapshotSession?.endSession().catch(logPresenceError);
      }
    });

    socket.on("leave-board", () => {
      joinVersion++;
      leave().catch(logPresenceError);
    });

    socket.on("board-operation", async (data, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      if (!isRecord(data) || !isId(data.operationId) || !isId(data.strokeId)) return acknowledge(rejected("Invalid board operation"));
      if (!withinRateLimit()) return acknowledge({ ok: false, retryable: true });
      if (!inBoard() || !user) return acknowledge(rejected("Board access was revoked", true));
      if (socket.data.snapshotId) return acknowledge({ ok: false, retryable: true });
      const { boardId, shareId } = socket.data;
      const room = roomName(boardId);
      try {
        let prepared;
        if (data.kind === "create" && data.stroke?.type === "image") {
          if (stagingImage) return acknowledge({ ok: false, retryable: true });
          const result = validateStrokePayload({ ...data.stroke, strokeId: data.strokeId });
          if (!result.ok) return acknowledge(result);
          stagingImage = true;
          try {
            if (!await getSession(socket.request.headers) || !(await canWriteBoard(boardId, user.userId, shareId)).ok) {
              return acknowledge(rejected("This session has view-only access", true));
            }
            prepared = { ok: true, stroke: await saveImage(boardId, result.stroke) };
          } finally {
            stagingImage = false;
          }
        }
        const result = await runBoardTask(boardId, async () => {
          if (!socket.rooms.has(room) || socket.data.shareId !== shareId || socket.data.snapshotId ||
            Date.now() >= expiresAt || !await getSession(socket.request.headers)) {
            return rejected("Board access was revoked", true);
          }
          if (feed && !feed.isReady()) return { ok: false, retryable: true };
          const result = await runTransaction(distributed, async (session) => {
            const access = await canWriteBoard(boardId, user.userId, shareId, session);
            if (!access.ok) return rejected("This session has view-only access", true);
            return applyOperation(access.board, user, data, session, prepared);
          });
          previews.delete(data.strokeId);
          previewDelivery.cancel(room, socket.id, data.strokeId);
          if (!distributed && result.ok && !result.duplicate) {
            socket.to(room).emit("board-change", { strokeId: data.strokeId, stroke: result.stroke });
          } else if (!result.ok) {
            socket.to(room).emit("stroke-cancel", { strokeId: data.strokeId });
          }
          // Send within the queue so the sender sees commits in the same order as peers.
          acknowledge(result);
          return null;
        });
        if (result) acknowledge(result);
      } catch (error) {
        if (error.code === "INVALID_IMAGE") return acknowledge(rejected(error.message));
        console.error("Board write error:", error.message);
        acknowledge({ ok: false, retryable: true });
      }
    });

    socket.on("stroke-start", (data) => {
      if (!canPreview() || !withinRateLimit() || !isId(data?.strokeId) || !isPoint(data.point)) return;
      if (!["pen", "rect", "ellipse", "line", "arrow"].includes(data.type) || previews.size >= 4) return;
      const style = validateStyle(data.style);
      if (!style) return;
      previews.set(data.strokeId, data.type);
      socket.to(roomName(socket.data.boardId)).emit("stroke-start", {
        strokeId: data.strokeId, type: data.type, style, point: data.point,
        cursor: rememberCursor(data.point),
      });
    });

    socket.on("stroke-move", (data) => {
      const type = previews.get(data?.strokeId);
      if (!canPreview() || !withinRateLimit() || !type || !isPoint(data.point)) return;
      const point = { x: data.point.x, y: data.point.y };
      previewDelivery.move(roomName(socket.data.boardId), socket, {
        strokeId: data.strokeId, point,
        ...(isBounds(data.bounds) && { bounds: { x: data.bounds.x, y: data.bounds.y, w: data.bounds.w, h: data.bounds.h } }),
        ...(isPoint(data.end) && { end: { x: data.end.x, y: data.end.y } }),
      }, rememberCursor(point), type);
    });

    socket.on("stroke-cancel", (data) => {
      if (!inBoard() || !previews.delete(data?.strokeId)) return;
      const room = roomName(socket.data.boardId);
      previewDelivery.cancel(room, socket.id, data.strokeId);
      socket.to(room).emit("stroke-cancel", { strokeId: data.strokeId });
    });

    socket.on("cursor-move", (data) => {
      if (!inBoard() || socket.data.snapshotId || !user || !withinCursorLimit() || !isPoint(data)) return;
      previewDelivery.cursor(roomName(socket.data.boardId), socket, rememberCursor(data, data.idle === true));
    });

    socket.on("viewport-sync", (viewport) => {
      if (!inBoard() || !user || !withinRateLimit()) return;
      if (!isPoint({ x: viewport?.offsetX, y: viewport?.offsetY }) || !Number.isFinite(viewport.scale) || viewport.scale < 0.1 || viewport.scale > 5) return;
      const { offsetX, offsetY, scale } = viewport;
      socket.to(roomName(socket.data.boardId)).volatile.emit("viewport-sync", { userId: user.userId, viewport: { offsetX, offsetY, scale } });
    });

    socket.on("viewport-request", async (data) => {
      if (!inBoard() || !user || !withinRateLimit() || !isId(data?.userId)) return;
      try {
        const members = await io.in(roomName(socket.data.boardId)).fetchSockets();
        for (const member of members) {
          if (member.data.user?.userId === data.userId) member.emit("viewport-request");
        }
      } catch (error) {
        logPresenceError(error);
      }
    });

    socket.on("disconnect", () => {
      clearTimeout(expiryTimer);
      joinVersion++;
      leave().catch(logPresenceError);
    });
  });

  return feed;
}

module.exports = setupSocket;
module.exports.applyPermissions = applyPermissions;
module.exports.removeBoard = removeBoard;
