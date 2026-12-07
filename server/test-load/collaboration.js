const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { createInterface } = require("node:readline");
const { setTimeout: delay } = require("node:timers/promises");
const path = require("node:path");
const mongoose = require("mongoose");
const { io } = require("socket.io-client");
const Board = require("../models/Board");
const Session = require("../models/Session");
const Stroke = require("../models/Stroke");
const User = require("../models/User");

function setting(name, fallback, minimum = 1) {
  const value = Number(process.env[name] ?? fallback);
  assert.ok(Number.isSafeInteger(value) && value >= minimum, `${name} must be an integer of at least ${minimum}`);
  return value;
}

function localUrl(key, protocol) {
  if (!process.env[key]) return null;
  const url = new URL(process.env[key]);
  assert.ok(url.protocol === protocol && ["127.0.0.1", "localhost"].includes(url.hostname), `${key} must point to a loopback service`);
  return url;
}

function nextEvent(socket, event) {
  return once(socket, event, { signal: AbortSignal.timeout(10000) }).then(([data]) => data);
}

function startBackend(env, children) {
  const child = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, ".."), env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-3000); });
  const lines = createInterface({ input: child.stdout });
  let timeout;
  return new Promise((resolve, reject) => {
    timeout = setTimeout(() => reject(new Error(`Backend startup timed out\n${stderr}`)), 15000);
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`Backend exited ${code}\n${stderr}`)));
    lines.on("line", (line) => {
      const match = /^Whiteboard server listening on (\d+)$/.exec(line);
      if (match) resolve(`http://127.0.0.1:${match[1]}`);
    });
  }).finally(() => { clearTimeout(timeout); lines.close(); });
}

async function stopBackend(child) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const exited = once(child, "exit");
  child.kill();
  await exited;
}

function latency(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const percentile = (p) => Math.round(sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] * 10) / 10;
  return { samples: sorted.length, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) };
}

const geometry = { type: "line", start: { x: 100, y: 100 }, end: { x: 180, y: 165 } };

async function run() {
  const url = localUrl("MONGODB_REPL_TEST_URL", "mongodb:");
  assert.ok(url?.searchParams.get("replicaSet"), "Set MONGODB_REPL_TEST_URL to a local MongoDB replica set URI");
  const redis = localUrl("LOAD_REDIS_URL", "redis:");
  const boards = setting("LOAD_BOARDS", 4);
  const peers = setting("LOAD_CLIENTS_PER_BOARD", 4, 2);
  const editors = setting("LOAD_EDITORS_PER_BOARD", 2);
  assert.ok(editors <= peers, "LOAD_EDITORS_PER_BOARD cannot exceed LOAD_CLIENTS_PER_BOARD");
  const edits = setting("LOAD_EDITS_PER_EDITOR", 8);
  const spacing = setting("LOAD_EDIT_INTERVAL_MS", 150, 0);
  const initial = setting("LOAD_INITIAL_STROKES", 0, 0);
  const cursorHz = setting("LOAD_CURSOR_HZ", 10, 0);
  const batchPreviews = process.env.LOAD_LEGACY_PREVIEWS !== "true";
  assert.ok(cursorHz <= 30, "LOAD_CURSOR_HZ must be within the editor's sampling rate");
  const dbName = `whiteboard_load_${randomUUID().replaceAll("-", "")}`;
  url.pathname = `/${dbName}`;
  const children = [];
  const clients = [];
  const cursorWork = new AbortController();
  try {
    await mongoose.connect(url.href, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([User.init(), Session.init(), Board.init(), Stroke.init()]);
    const env = { ...process.env, NODE_ENV: "test", HOST: "127.0.0.1", PORT: "0", DISTRIBUTED_BOARD_SYNC: "true",
      MONGODB_URL: url.href, REDIS_URL: redis?.href || "", CLIENT_URL: "http://localhost:5173" };
    const origins = [await startBackend(env, children), await startBackend(env, children)];
    const accounts = await User.insertMany(Array.from({ length: boards * peers }, (_, index) => ({
      name: `Load user ${index}`, email: `load-${index}@example.test`,
    })));
    const tokens = accounts.map(() => randomBytes(32).toString("hex"));
    await Session.insertMany(accounts.map((account, index) => ({
      _id: createHash("sha256").update(tokens[index]).digest("hex"), userId: account._id, expiresAt: new Date(Date.now() + 3600000),
    })));
    const rooms = await Board.insertMany(Array.from({ length: boards }, (_, index) => ({
      name: `Load board ${index}`, owner: accounts[index * peers]._id, shareMode: "edit", shareLinks: { edit: randomUUID() }, strokeStorageVersion: 1,
    })));
    for (const board of rooms) {
      if (!initial) break;
      await Stroke.insertMany(Array.from({ length: initial }, (_, index) => ({
        ...geometry, strokeId: `initial-${index}`, boardId: board._id, userId: board.owner,
      })));
    }

    const joins = [];
    const firstChunks = [];
    let maxSnapshotChunk = 0;
    const acks = [];
    const peerLatency = [];
    let cursorDeliveries = 0;
    let cursorSent = 0;
    let previewPackets = 0;
    const sent = new Map();
    const expected = boards * editors * edits;
    const expectedPeerEvents = expected * (peers - 1);
    let finishPeerEvents;
    const peerEvents = new Promise((resolve) => { finishPeerEvents = resolve; });

    async function join(account, index) {
      const roomIndex = Math.floor(index / peers);
      const board = rooms[roomIndex];
      const gateway = (index % peers) % origins.length;
      const socket = io(origins[gateway], { transports: ["websocket"], forceNew: true, reconnection: false, autoConnect: false,
        extraHeaders: { Cookie: `wb_session=${tokens[index]}` } });
      clients.push(socket);
      const joined = nextEvent(socket, "connect");
      socket.connect();
      await joined;
      socket.on("board-change", ({ strokeId, stroke }) => {
        if (!stroke || String(stroke.userId) === String(account._id)) return;
        const started = sent.get(strokeId);
        if (started === undefined) return;
        peerLatency.push(performance.now() - started);
        if (peerLatency.length === expectedPeerEvents) finishPeerEvents();
      });
      socket.on("cursor-move", ({ userId }) => {
        previewPackets++;
        if (String(userId) !== String(account._id)) cursorDeliveries++;
      });
      socket.on("preview-batch", (entries) => {
        previewPackets++;
        cursorDeliveries += entries.filter(({ cursor }) => String(cursor.userId) !== String(account._id)).length;
      });
      const snapshot = nextEvent(socket, "board-state");
      const presence = nextEvent(socket, "cursor-snapshot");
      const started = performance.now();
      let chunkedCount = 0;
      socket.on("board-load-chunk", ({ sequence, strokes }, acknowledge) => {
        if (sequence === 0) firstChunks.push(performance.now() - started);
        chunkedCount += strokes.length;
        maxSnapshotChunk = Math.max(maxSnapshotChunk, strokes.length);
        acknowledge(true);
      });
      socket.emit("join-board", { boardId: String(board._id), shareId: board.shareLinks.edit, chunkedSnapshots: true, previewBatch: batchPreviews });
      const state = await snapshot;
      joins.push(performance.now() - started);
      assert.equal(state.strokes?.length ?? chunkedCount, initial);
      assert.equal(state.canWrite, true);
      await presence;
      return socket;
    }

    const members = await Promise.all(accounts.map(join));
    const active = members.filter((_, index) => index % peers < editors);
    const started = performance.now();
    const cursorRun = Promise.all(active.map(async (socket) => {
      for (let sample = 0; sample < cursorHz; sample++) {
        await delay(1000 / cursorHz, undefined, { signal: cursorWork.signal });
        cursorSent++;
        socket.emit("cursor-move", { x: Math.random() * 2000, y: Math.random() * 500 });
      }
    })).catch((error) => { if (error.name !== "AbortError") throw error; });
    const ackRun = Promise.all(active.map(async (socket) => {
      for (let index = 0; index < edits; index++) {
        const strokeId = randomUUID();
        const start = performance.now();
        sent.set(strokeId, start);
        const result = await socket.timeout(10000).emitWithAck("board-operation", { kind: "create", operationId: randomUUID(), strokeId, stroke: geometry });
        assert.equal(result.ok, true, result.message);
        acks.push(performance.now() - start);
        if (index + 1 < edits && spacing) await delay(spacing);
      }
    })).then(() => (performance.now() - started) / 1000);
    const [ackSeconds] = await Promise.all([ackRun, cursorRun]);
    const deliveryTimeout = AbortSignal.timeout(10000);
    await Promise.race([peerEvents, new Promise((_, reject) => deliveryTimeout.addEventListener("abort", () => reject(new Error(`Received ${peerLatency.length} of ${expectedPeerEvents} saved edits`)), { once: true }))]);
    if (cursorHz) await delay(100);
    assert.equal(await Stroke.countDocuments({ strokeId: { $in: [...sent.keys()] } }), expected);
    console.log(JSON.stringify({ topology: { gateways: origins.length, boards, peers, editors, initial, redis: Boolean(redis), batchPreviews },
      savedEdits: expected, savedEditsPerSecond: Math.round(expected / ackSeconds * 10) / 10,
      boardJoinMs: latency(joins), firstChunkMs: firstChunks.length ? latency(firstChunks) : null, maxSnapshotChunk,
      acknowledgementMs: latency(acks), peerDeliveryMs: latency(peerLatency),
      liveCursorUpdatesSent: cursorSent, liveCursorDeliveries: cursorDeliveries, livePreviewPackets: previewPackets }, null, 2));
  } finally {
    cursorWork.abort();
    for (const client of clients) client.disconnect();
    await Promise.all(children.map(stopBackend));
    try {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
    } finally { await mongoose.disconnect(); }
  }
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; });
