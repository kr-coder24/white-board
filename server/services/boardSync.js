const mongoose = require("mongoose");
const Board = require("../models/Board");
const BoardEvent = require("../models/BoardEvent");
const Session = require("../models/Session");

const REPLAY_LIMIT = 100;
const REPLAY_BYTES = 1024 * 1024;
const SNAPSHOT_CACHE_LIMIT = 16;
const SNAPSHOT_CACHE_TTL_MS = 5000;
const SNAPSHOT_CHUNK_ITEMS = 96;
const SNAPSHOT_CHUNK_BYTES = 384 * 1024;

function createSnapshotCache() {
  const cache = new Map();
  return {
    read(boardId, revision) {
      const entry = cache.get(boardId);
      if (!entry || entry.revision !== revision || entry.expiresAt <= Date.now()) return null;
      return entry.strokes;
    },
    store(boardId, revision, strokes) {
      if (cache.get(boardId)?.strokes === strokes) return;
      if (strokes.length > SNAPSHOT_CHUNK_ITEMS || mongoose.mongo.BSON.calculateObjectSize({ strokes }) > SNAPSHOT_CHUNK_BYTES) return;
      cache.delete(boardId);
      if (cache.size >= SNAPSHOT_CACHE_LIMIT) cache.delete(cache.keys().next().value);
      cache.set(boardId, { revision, strokes, expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS });
    },
  };
}

function runTransaction(enabled, task) {
  if (!enabled) return task(null);
  return mongoose.connection.transaction(task, {
    readPreference: "primary",
    readConcern: { level: "snapshot" },
    writeConcern: { w: "majority" },
  });
}

async function recordEvent(boardId, kind, payload, session, receipt) {
  const board = await Board.findByIdAndUpdate(boardId, { $inc: { revision: 1 } }, {
    session, returnDocument: "after", timestamps: false, projection: { revision: 1 },
  }).lean();
  await BoardEvent.create([{
    boardId, revision: board.revision, kind, receipt, payload,
    payloadBytes: Buffer.byteLength(JSON.stringify(payload)),
  }], { session });
  return board.revision;
}

function findReceipt(boardId, receipt, session) {
  return BoardEvent.findOne({ boardId, receipt }).session(session).lean();
}

async function readChanges(boardId, since, revision, session) {
  if (!Number.isSafeInteger(since) || since < 0 || since > revision || revision - since > REPLAY_LIMIT) return null;
  if (since === revision) return [];
  const filter = { boardId, revision: { $gt: since, $lte: revision } };
  const events = await BoardEvent.find(filter).select("revision kind payloadBytes").sort({ revision: 1 }).session(session).lean();
  // Across permission changes, establish a fresh snapshot under the current access rules.
  if (events.length !== revision - since || events.some((event) => event.kind !== "edit") ||
    events.reduce((sum, event) => sum + event.payloadBytes, 0) > REPLAY_BYTES) return null;
  const changes = await BoardEvent.find(filter).sort({ revision: 1 }).session(session).lean();
  return changes.map((event) => ({ ...event.payload, revision: event.revision }));
}

function createBoardFeed(io, deliver) {
  let stream;
  let running;
  let ready = false;
  let stopped = false;
  let retry;

  async function handleChange(change) {
    if (change.operationType === "invalidate" || change.operationType === "drop") throw new Error("Board sync collections changed");
    if (change.ns.coll === Session.collection.name) {
      const room = io.of("/").adapter.rooms.get(`session:${change.documentKey._id}`);
      for (const id of room || []) {
        const socket = io.of("/").sockets.get(id);
        socket?.emit("session-ended");
        socket?.disconnect(true);
      }
      return;
    }
    await deliver(change.fullDocument);
  }

  async function open() {
    const eventCollection = BoardEvent.collection.name;
    const sessionCollection = Session.collection.name;
    const pipeline = [{ $match: { $or: [
      { operationType: "insert", "ns.coll": eventCollection },
      { operationType: "delete", "ns.coll": sessionCollection },
      { operationType: "drop", "ns.coll": { $in: [eventCollection, sessionCollection] } },
      { operationType: "invalidate" },
    ] } }];
    stream = BoardEvent.db.db.watch(pipeline, { maxAwaitTimeMS: 500 });
    try {
      const first = await stream.tryNext();
      if (stopped) return stream.close();
      ready = true;
      running = consume(first);
    } catch (error) {
      await stream.close();
      throw error;
    }
  }

  async function consume(first) {
    try {
      if (first) await handleChange(first);
      for await (const change of stream) await handleChange(change);
      if (!stopped) throw new Error("Board change stream ended");
    } catch (error) {
      if (stopped) return;
      ready = false;
      console.error("Board feed interrupted:", error.message);
      // Existing sockets may have missed a commit. Reconnect and recover from their last revision.
      for (const socket of io.of("/").sockets.values()) socket.conn.close();
      await stream.close().catch(() => {});
      scheduleRetry();
    }
  }

  function scheduleRetry() {
    if (stopped) return;
    retry = setTimeout(() => open().catch(scheduleRetry), 1000);
    retry.unref();
  }

  return {
    start: open,
    isReady: () => ready,
    async stop() {
      stopped = true;
      ready = false;
      clearTimeout(retry);
      await stream?.close();
      await running;
    },
  };
}

module.exports = { createBoardFeed, createSnapshotCache, findReceipt, readChanges, recordEvent, runTransaction, SNAPSHOT_CHUNK_ITEMS, SNAPSHOT_CHUNK_BYTES };
