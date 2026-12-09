const RoomVoiceSeat = require("../models/RoomVoiceSeat");
const { canReadBoard } = require("./boardAuth");
const { isId } = require("../utils/validateStroke");

const VOICE_LIMIT = 6;
const LEASE_MS = 90000;
const reactions = new Set(["like", "heart", "celebrate", "clap"]);
const voiceRoom = (boardId) => `voice:${boardId}`;
const peerRoom = (boardId, socketId) => `${voiceRoom(boardId)}:${socketId}`;
const memberInfo = (socket) => ({ id: socket.id, name: socket.data.user.name, muted: socket.data.voice.muted });

async function claimSeat(boardId, socketId) {
  const now = new Date();
  for (let index = 0; index < VOICE_LIMIT; index++) {
    const seat = `${boardId}:${index}`;
    try {
      await RoomVoiceSeat.updateOne({ _id: seat, $or: [{ expiresAt: { $lte: now } }, { socketId }] },
        { $set: { socketId, expiresAt: new Date(Date.now() + LEASE_MS) } }, { upsert: true });
      return seat;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
  return null;
}

function signalPayload(value) {
  if (value?.description && !value.candidate) {
    const { type, sdp } = value.description;
    if (["offer", "answer"].includes(type) && typeof sdp === "string" && sdp.length <= 16000 &&
      /^m=audio /m.test(sdp) && !/^m=(?!audio )/m.test(sdp)) return { description: { type, sdp } };
  } else if (value?.candidate && !value.description) {
    const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = value.candidate;
    if (typeof candidate === "string" && candidate.length <= 768 &&
      (sdpMid == null || (typeof sdpMid === "string" && sdpMid.length <= 25)) &&
      (sdpMLineIndex == null || sdpMLineIndex === 0) &&
      (usernameFragment == null || (typeof usernameFragment === "string" && usernameFragment.length <= 100))) {
      return { candidate: { candidate, sdpMid, sdpMLineIndex, usernameFragment } };
    }
  }
  return null;
}

function createRoomRealtime(io) {
  const active = new Map();
  const reactionBatches = new Map();

  function queueReaction(boardId, emoji, name) {
    if (!reactionBatches.has(boardId)) {
      const entries = new Map();
      const timer = setTimeout(() => {
        reactionBatches.delete(boardId);
        io.to(`board:${boardId}`).volatile.emit("room-reactions", [...entries.values()]);
      }, 180);
      timer.unref();
      reactionBatches.set(boardId, { entries, timer });
    }
    const entries = reactionBatches.get(boardId).entries;
    const latest = entries.get(emoji);
    entries.set(emoji, { emoji, name, count: (latest?.count || 0) + 1 });
  }
  async function leaveVoice(socket, reason) {
    const voice = socket?.data.voice;
    if (!voice) return;
    delete socket.data.voice;
    active.delete(socket.id);
    await socket.leave(peerRoom(voice.boardId, socket.id));
    await socket.leave(voiceRoom(voice.boardId));
    io.to(voiceRoom(voice.boardId)).emit("room-voice-left", { id: socket.id });
    if (reason) socket.emit("room-voice-stopped", { message: reason });
    await RoomVoiceSeat.deleteOne({ _id: voice.seat, socketId: socket.id }).catch(() => {});
  }

  let renewing = false;
  const heartbeat = setInterval(async () => {
    if (renewing || !active.size) return;
    renewing = true;
    const sockets = [...active.values()];
    try {
      const now = new Date();
      for (let offset = 0; offset < sockets.length; offset += 200) {
        const group = sockets.slice(offset, offset + 200).filter((socket) => socket.data.voice);
        if (!group.length) continue;
        const result = await RoomVoiceSeat.bulkWrite(group.map((socket) => ({ updateOne: {
          filter: { _id: socket.data.voice.seat, socketId: socket.id, expiresAt: { $gt: now } },
          update: { $set: { expiresAt: new Date(Date.now() + LEASE_MS) } },
        } })), { ordered: false });
        if (result.matchedCount !== group.length) {
          const occupied = await RoomVoiceSeat.find({ _id: { $in: group.map((socket) => socket.data.voice?.seat).filter(Boolean) }, expiresAt: { $gt: now } }).lean();
          const lease = new Map(occupied.map(({ _id, socketId }) => [_id, socketId]));
          await Promise.all(group.filter((socket) => socket.data.voice && lease.get(socket.data.voice.seat) !== socket.id)
            .map((socket) => leaveVoice(socket, "Voice connection expired. Join again.")));
        }
      }
    } catch (error) { console.error("Voice lease renewal failed:", error.message); }
    finally { renewing = false; }
  }, 30000);
  heartbeat.unref();
  io.httpServer?.once("close", () => {
    clearInterval(heartbeat);
    for (const { timer } of reactionBatches.values()) clearTimeout(timer);
    reactionBatches.clear();
  });

  function register(socket, inBoard) {
    let reactionAt = 0;
    let muteAt = 0;
    let joining = false;
    let generation = 0;
    let signalWindow = 0;
    let signals = 0;
    const ready = () => Boolean(inBoard() && !socket.data.snapshotId && socket.data.user);

    socket.on("room-reaction", (emoji) => {
      if (!ready() || !reactions.has(emoji) || Date.now() - reactionAt < 900) return;
      reactionAt = Date.now();
      queueReaction(socket.data.boardId, emoji, socket.data.user.name);
    });

    socket.on("room-voice-join", async (ack) => {
      if (typeof ack !== "function") return;
      if (!ready() || socket.data.boardKind !== "room") return ack({ ok: false, message: "Open a room to join voice" });
      if (joining) return ack({ ok: false, message: "Voice is connecting" });
      joining = true;
      const version = ++generation;
      const { boardId, shareId, user } = socket.data;
      let seat;
      try {
        if (!(await canReadBoard(boardId, user.userId, shareId)).ok) return ack({ ok: false, message: "Room access expired" });
        if (!socket.data.voice) {
          seat = await claimSeat(boardId, socket.id);
          if (!seat) return ack({ ok: false, message: `Voice is full (${VOICE_LIMIT} people)` });
          if (!socket.connected || generation !== version || !ready() || socket.data.boardId !== boardId) return;
          socket.data.voice = { boardId, seat, muted: false };
          active.set(socket.id, socket);
          await socket.join([voiceRoom(boardId), peerRoom(boardId, socket.id)]);
          socket.to(voiceRoom(boardId)).emit("room-voice-peer", memberInfo(socket));
        }
        const members = await io.in(voiceRoom(boardId)).fetchSockets();
        if (!socket.data.voice || generation !== version) return;
        ack({ ok: true, id: socket.id, peers: members.filter((member) => member.id !== socket.id && member.data.voice).map(memberInfo) });
      } catch (error) {
        await leaveVoice(socket).catch(() => {});
        ack({ ok: false, message: "Voice couldn't connect. Try again." });
        console.error("Voice join failed:", error.message);
      } finally {
        joining = false;
        if (seat && socket.data.voice?.seat !== seat) await RoomVoiceSeat.deleteOne({ _id: seat, socketId: socket.id }).catch(() => {});
      }
    });

    socket.on("room-voice-leave", () => { generation++; void leaveVoice(socket).catch(console.error); });
    socket.on("room-voice-mute", (muted) => {
      if (!ready() || !socket.data.voice || typeof muted !== "boolean" || socket.data.voice.muted === muted || Date.now() - muteAt < 150) return;
      muteAt = Date.now();
      socket.data.voice.muted = muted;
      socket.to(voiceRoom(socket.data.voice.boardId)).emit("room-voice-peer", memberInfo(socket));
    });
    socket.on("room-voice-signal", (value) => {
      if (!ready() || !socket.data.voice || !isId(value?.target) || value.target === socket.id) return;
      if (Date.now() - signalWindow > 1000) { signals = 0; signalWindow = Date.now(); }
      if (++signals > 100) return;
      const payload = signalPayload(value);
      if (payload) io.to(peerRoom(socket.data.voice.boardId, value.target)).emit("room-voice-signal", { ...payload, from: socket.id });
    });
  }

  return { register, leaveVoice, removeAll: async (boardId) => {
    await Promise.all([...active.values()].filter((socket) => socket.data.voice?.boardId === boardId).map((socket) => leaveVoice(socket)));
  } };
}

module.exports = { createRoomRealtime };
