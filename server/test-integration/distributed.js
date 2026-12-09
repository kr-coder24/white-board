const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const path = require("node:path");
const { it } = require("node:test");
const mongoose = require("mongoose");
const request = require("supertest");
const { io: connect } = require("socket.io-client");

const mongoUrl = process.env.MONGODB_REPL_TEST_URL;
const redisUrl = process.env.REDIS_TEST_URL;
const note = { type: "sticky", bounds: { x: 10, y: 20, w: 200, h: 160 }, text: "Workshop" };
const line = { type: "line", start: { x: 0, y: 0 }, end: { x: 100, y: 20 } };

function waitFor(client, name) {
  return once(client, name, { signal: AbortSignal.timeout(8000) }).then(([payload]) => payload);
}

it("orders edits on two backends, replays on reconnect, and enforces revocation across processes", { skip: !mongoUrl, timeout: 60000 }, async () => {
  const url = new URL(mongoUrl);
  assert.equal(url.protocol, "mongodb:");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname), "Use a disposable loopback replica set");
  url.pathname = `/whiteboard_repl_test_${randomUUID().replaceAll("-", "")}`;
  const children = [];
  const clients = [];

  async function start() {
    const child = spawn(process.execPath, ["server.js"], {
      cwd: path.join(__dirname, ".."),
      env: { ...process.env, NODE_ENV: "test", PORT: "0", DISTRIBUTED_BOARD_SYNC: "true", MONGODB_URL: url.href, REDIS_URL: redisUrl || "", CLIENT_URL: "http://localhost:5173" },
      stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
    });
    children.push(child);
    let output = "";
    child.stderr.on("data", (chunk) => { output += chunk; });
    const signal = AbortSignal.timeout(15000);
    const origin = await new Promise((resolve, reject) => {
      let stdout = "";
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
        const match = /Whiteboard server listening on (\d+)/.exec(stdout);
        if (match) resolve(`http://127.0.0.1:${match[1]}`);
      });
      child.once("error", reject);
      child.once("exit", (code) => reject(new Error(`Server exited ${code}\n${output}`)));
      signal.addEventListener("abort", () => reject(new Error(`Server startup timed out\n${output}`)), { once: true });
    });
    return { child, origin, http: request(origin) };
  }

  async function register(server, name) {
    const response = await server.http.post("/api/auth/register").send({ name, email: `${randomUUID()}@example.test`, password: "test-suite-password" }).expect(201);
    return response.headers["set-cookie"][0].split(";")[0];
  }

  async function connected(server, cookie) {
    const client = connect(server.origin, { transports: ["websocket"], extraHeaders: { Cookie: cookie }, reconnection: false });
    clients.push(client);
    await waitFor(client, "connect");
    return client;
  }

  async function join(server, boardId, cookie, shareId, sinceRevision, event = "board-state", options = {}) {
    const client = await connected(server, cookie);
    const response = waitFor(client, event);
    const presence = options.previewBatch && waitFor(client, "cursor-snapshot");
    client.emit("join-board", { boardId, shareId, sinceRevision, ...options });
    const state = await response;
    if (presence) await presence;
    return { client, state };
  }

  function edit(client, kind, strokeId, data = {}) {
    return client.timeout(8000).emitWithAck("board-operation", { kind, strokeId, operationId: randomUUID(), ...data });
  }

  async function stop(child) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  }

  try {
    // Initialize indexes before the second backend starts, just as on an existing deployment.
    const first = await start();
    const second = await start();
    const ownerCookie = await register(first, "Board owner");
    const guestCookie = await register(second, "Guest editor");
    const { body: { board: room } } = await first.http.post("/api/boards").set("Cookie", ownerCookie)
      .send({ name: "Shared room", kind: "room" }).expect(201);
    const { body: { shareId: roomLink } } = await first.http.post(`/api/boards/${room.id}/share`)
      .set("Cookie", ownerCookie).send({ mode: "view" }).expect(200);
    const history = `/api/rooms/${room.id}/messages`;
    await second.http.get(history).query({ shareId: roomLink }).expect(401);
    await second.http.get(history).set("Cookie", guestCookie).expect(404);
    const viewer = await join(second, room.id, guestCookie, roomLink);
    assert.equal(viewer.state.canWrite, false);
    const message = { id: randomUUID(), text: "Cross-gateway room message" };
    await second.http.post(history).query({ shareId: roomLink }).set("Cookie", guestCookie)
      .send({ ...message, askAi: true }).expect(403);
    const host = await join(first, room.id, ownerCookie);
    const event = redisUrl ? waitFor(host.client, "room-message") : null;
    const { body: posted } = await second.http.post(history).query({ shareId: roomLink })
      .set("Cookie", guestCookie).send(message).expect(201);
    if (event) assert.deepEqual(await event, posted.message);
    await first.http.post(history).query({ shareId: roomLink }).set("Cookie", guestCookie).send(message).expect(200);
    const saved = await first.http.get(history).set("Cookie", ownerCookie).expect(200);
    assert.deepEqual(saved.body, { messages: [posted.message], hasMore: false });
    host.client.disconnect();
    viewer.client.disconnect();

    const { body } = await first.http.post("/api/boards").set("Cookie", ownerCookie).send({
      name: "Shared", templateStrokes: [{ ...note, strokeId: "note" }],
    }).expect(201);
    const boardId = body.board.id;
    const { body: { shareId } } = await first.http.post(`/api/boards/${boardId}/share`).set("Cookie", ownerCookie).send({ mode: "edit" }).expect(200);
    const owner = await join(first, boardId, ownerCookie);
    const guest = await join(second, boardId, guestCookie, shareId);
    assert.equal(owner.state.revision, 1);
    assert.equal(guest.state.revision, 1);
    const observed = [[], []];
    owner.client.on("board-change", (change) => observed[0].push(change));
    guest.client.on("board-change", (change) => observed[1].push(change));

    const operationId = randomUUID();
    const [created, other] = await Promise.all([
      edit(owner.client, "create", "a", { stroke: line, operationId }),
      edit(guest.client, "create", "b", { stroke: line }),
    ]);
    assert.deepEqual([created.revision, other.revision].sort(), [2, 3]);
    const votes = await Promise.all([
      edit(owner.client, "vote", "note", { voted: true }),
      edit(guest.client, "vote", "note", { voted: true }),
    ]);
    assert.deepEqual(votes.map((item) => item.revision).sort(), [4, 5]);
    assert.equal(votes.find((item) => item.revision === 5).stroke.votes.length, 2);
    for (const [index, member] of [owner, guest].entries()) {
      while (observed[index].length < 4) await waitFor(member.client, "board-change");
      assert.deepEqual(observed[index].map((change) => change.revision), [2, 3, 4, 5]);
    }

    const { body: large } = await first.http.post("/api/boards").set("Cookie", ownerCookie).send({
      name: "Large snapshot",
      templateStrokes: Array.from({ length: 210 }, (_, index) => ({ ...line, strokeId: `line-${index}`, zIndex: index })),
    }).expect(201);
    const largeId = large.board.id;
    const { body: view } = await second.http.post(`/api/boards/${largeId}/share`).set("Cookie", ownerCookie).send({ mode: "view" }).expect(200);
    const loader = await connected(second, guestCookie);
    const writer = await join(first, largeId, ownerCookie);
    const started = waitFor(loader, "board-load-start");
    const finished = waitFor(loader, "board-state");
    const chunks = [];
    let releaseFirst;
    loader.on("board-load-chunk", (chunk, acknowledge) => {
      chunks.push(chunk);
      if (chunks.length === 1) releaseFirst = () => acknowledge(true);
      else acknowledge(true);
    });
    const firstChunk = waitFor(loader, "board-load-chunk");
    loader.emit("join-board", { boardId: largeId, shareId: view.shareId, chunkedSnapshots: true });
    const initial = await started;
    await firstChunk;
    assert.equal(initial.revision, 1);
    const streamedEdit = waitFor(loader, "board-change");
    assert.equal((await edit(writer.client, "update", "line-180", { updates: { end: { x: 400, y: 20 } } })).revision, 2);
    assert.deepEqual((await streamedEdit).stroke.end, { x: 400, y: 20 });
    assert.equal(chunks.length, 1, "One chunk remains in flight while its receipt is pending");
    releaseFirst();
    const final = await finished;
    assert.equal(final.snapshotId, initial.snapshotId);
    assert.equal(final.revision, 2);
    assert.equal(final.chunks, chunks.length);
    assert.equal(final.strokes, undefined);
    assert.equal(final.canWrite, false);
    assert.deepEqual(chunks.map((chunk) => chunk.sequence), [0, 1, 2]);
    const snapshotStrokes = chunks.flatMap((chunk) => chunk.strokes);
    assert.equal(snapshotStrokes.length, 210);
    assert.deepEqual(snapshotStrokes.find((stroke) => stroke.strokeId === "line-180").end, line.end);

    const revokedLoader = await connected(second, guestCookie);
    let receivedChunks = 0;
    let receivedReady = false;
    revokedLoader.on("board-load-chunk", () => { receivedChunks++; });
    revokedLoader.on("board-state", () => { receivedReady = true; });
    const stalled = once(revokedLoader, "board-load-chunk", { signal: AbortSignal.timeout(8000) });
    revokedLoader.emit("join-board", { boardId: largeId, shareId: view.shareId, chunkedSnapshots: true });
    const [, acknowledgeChunk] = await stalled;
    const revokedDuringLoad = waitFor(revokedLoader, "board-access");
    await first.http.delete(`/api/boards/${largeId}/share/view`).set("Cookie", ownerCookie).expect(200);
    assert.equal((await revokedDuringLoad).canRead, false);
    acknowledgeChunk(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(receivedChunks, 1);
    assert.equal(receivedReady, false);
    revokedLoader.disconnect();

    const { body: crowded } = await first.http.post("/api/boards").set("Cookie", ownerCookie).send({ name: "Crowded previews" }).expect(201);
    const crowdId = crowded.board.id;
    const crowd = [];
    for (let index = 0; index < 12; index++) {
      crowd.push((await join(redisUrl && index % 2 ? second : first, crowdId, ownerCookie,
        undefined, undefined, "board-state", { previewBatch: true })).client);
    }
    const sender = crowd[11];
    const observer = crowd[0];
    const batchPromise = waitFor(observer, "preview-batch");
    const startPromise = waitFor(observer, "stroke-start");
    let rawMoves = 0;
    observer.on("cursor-move", () => rawMoves++);
    observer.on("stroke-move", () => rawMoves++);
    sender.emit("stroke-start", { strokeId: "preview", type: "pen", point: { x: 0, y: 0 }, style: { color: "auto" } });
    for (let x = 1; x <= 20; x++) {
      sender.emit("stroke-move", { strokeId: "preview", point: { x, y: x } });
      sender.emit("cursor-move", { x, y: x });
    }
    assert.equal((await startPromise).strokeId, "preview");
    const [batch] = await batchPromise;
    assert.equal(rawMoves, 0);
    assert.equal(batch.cursor.cursorId, sender.id);
    assert.deepEqual({ x: batch.cursor.x, y: batch.cursor.y }, { x: 20, y: 20 });
    assert.equal(batch.moves.length, 1);
    assert.ok(batch.moves[0].points.length <= 6);
    assert.deepEqual(batch.moves[0].points.at(-1), { x: 20, y: 20 });
    const durable = waitFor(observer, "board-change");
    assert.equal((await edit(sender, "create", "preview", { stroke: line })).ok, true);
    assert.equal((await durable).strokeId, "preview");

    await stop(first.child);
    const update = await edit(guest.client, "update", "b", { updates: { end: { x: 120, y: 40 } } });
    assert.equal(update.revision, 6);
    const current = await join(second, boardId, guestCookie, shareId);
    assert.equal(current.state.revision, 6);
    assert.deepEqual(current.state.strokes.find((stroke) => stroke.strokeId === "b").end, { x: 120, y: 40 });
    const restarted = await start();
    const recovered = await join(restarted, boardId, ownerCookie, undefined, 5);
    assert.equal(recovered.state.revision, 6);
    assert.deepEqual(recovered.state.changes.map(({ strokeId, revision }) => ({ strokeId, revision })), [{ strokeId: "b", revision: 6 }]);
    assert.equal(recovered.state.strokes, undefined);
    const duplicate = await edit(recovered.client, "create", "a", { stroke: line, operationId });
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.revision, created.revision);

    const revoked = waitFor(guest.client, "board-access");
    await restarted.http.delete(`/api/boards/${boardId}/share/edit`).set("Cookie", ownerCookie).expect(200);
    const rejected = await edit(guest.client, "create", "after-revocation", { stroke: line });
    assert.equal(rejected.ok, false);
    assert.deepEqual(await revoked, { canRead: false, canWrite: false, isOwner: false, shareMode: "private", revision: 7 });
    const invalid = await join(second, boardId, guestCookie, shareId, 6, "board-error");
    assert.match(invalid.state.message, /revoked/);
    const fallback = await join(second, boardId, ownerCookie, undefined, 5);
    assert.equal(fallback.state.revision, 7);
    assert.deepEqual(fallback.state.strokes.map((stroke) => stroke.strokeId).sort(), ["a", "b", "note"]);

    const deleted = waitFor(fallback.client, "board-deleted");
    await restarted.http.delete(`/api/boards/${boardId}`).set("Cookie", ownerCookie).expect(200);
    await deleted;
    const ended = waitFor(fallback.client, "disconnect");
    await restarted.http.post("/api/auth/logout").set("Cookie", ownerCookie).expect(204);
    await ended;
  } finally {
    for (const client of clients) client.disconnect();
    await Promise.all(children.map(stop));
    if (children.length) {
      await mongoose.connect(url.href, { serverSelectionTimeoutMS: 5000 });
      try { await mongoose.connection.dropDatabase(); }
      finally { await mongoose.disconnect(); }
    }
  }
});
