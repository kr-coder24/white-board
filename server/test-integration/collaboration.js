const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { describe, before, after, it } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { io: connect } = require("socket.io-client");
const assetDir = mkdtempSync(path.join(tmpdir(), "whiteboard-test-assets-"));
process.env.BOARD_ASSET_DIR = assetDir;
delete process.env.BOARD_ASSET_BUCKET;
process.on("exit", () => rmSync(assetDir, { recursive: true, force: true }));
const { createApplication } = require("../app");
const Board = require("../models/Board");
const Stroke = require("../models/Stroke");
const Session = require("../models/Session");
const User = require("../models/User");
const { randomUUID } = require("node:crypto");
const { migrateBoardImages } = require("../scripts/migrateBoardImages");

const mongoUrl = process.env.MONGODB_TEST_URL;
const sticky = { type: "sticky", bounds: { x: 10, y: 20, w: 200, h: 160 }, text: "Workshop note" };
const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+bCioAAAAASUVORK5CYII=";

describe("collaborative boards with MongoDB", { skip: !mongoUrl }, () => {
  let runtime;
  let baseUrl;
  let http;
  const clients = [];

  before(async () => {
    if (!/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+(?:\/[^?]*)?(?:\?.*)?$/.test(mongoUrl)) throw new Error("MONGODB_TEST_URL must reference a disposable loopback database");
    await mongoose.connect(mongoUrl, { dbName: `whiteboard_test_${randomUUID().replaceAll("-", "")}`, serverSelectionTimeoutMS: 5000, family: 4 });
    await Promise.all([Board.init(), Stroke.init(), Session.init(), User.init()]);
    runtime = createApplication();
    const listening = once(runtime.server, "listening");
    runtime.server.listen(0, "127.0.0.1");
    await listening;
    baseUrl = `http://127.0.0.1:${runtime.server.address().port}`;
    http = request(baseUrl);
  }, { timeout: 20000 });

  after(async () => {
    for (const client of clients) client.disconnect();
    await runtime?.io.close();
    if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  async function register(name) {
    const email = `${randomUUID()}@example.test`;
    const password = "test-suite-password";
    const response = await http.post("/api/auth/register").send({ name, email, password }).expect(201);
    const cookies = response.headers["set-cookie"];
    assert.match(cookies[0], /HttpOnly/);
    return { user: response.body.user, cookie: cookies[0].split(";")[0] };
  }

  function take(client, event) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        client.off(event, handle);
        reject(new Error(`Timed out waiting for ${event}`));
      }, 5000);
      function handle(value) {
        clearTimeout(timeout);
        resolve(value);
      }
      client.once(event, handle);
    });
  }

  async function join(boardId, { cookie, shareId } = {}, event = "board-state") {
    const client = connect(baseUrl, { transports: ["websocket"], extraHeaders: cookie ? { Cookie: cookie } : {}, reconnection: false });
    clients.push(client);
    await take(client, "connect");
    const snapshot = take(client, event);
    client.emit("join-board", { boardId, shareId });
    return { client, state: await snapshot };
  }

  function edit(client, kind, strokeId, data = {}) {
    return client.timeout(5000).emitWithAck("board-operation", { kind, strokeId, operationId: randomUUID(), ...data });
  }

  it("syncs acknowledged edits, reconnects, and updates open sessions on sharing changes", { timeout: 20000 }, async () => {
    const alice = await register("Alice Editor");
    const bob = await register("Bob Editor");
    const { body } = await http.post("/api/boards").set("Cookie", alice.cookie).send({
      name: "Launch workshop", templateStrokes: [{ ...sticky, strokeId: "note" }],
    }).expect(201);
    const boardId = body.board.id;
    const sharing = await http.post(`/api/boards/${boardId}/share`).set("Cookie", alice.cookie).send({ mode: "edit" }).expect(200);
    const { shareId } = sharing.body;
    const owner = await join(boardId, alice);
    const editor = await join(boardId, { ...bob, shareId });
    await http.get(`/api/share/${shareId}`).expect(401);
    const guest = await join(boardId, { shareId }, "board-error");
    assert.equal(editor.state.canWrite, true);
    assert.match(guest.state.message, /sign in/i);

    const { body: viewing } = await http.post(`/api/boards/${boardId}/share`).set("Cookie", alice.cookie).send({ mode: "view" }).expect(200);
    const viewShareId = viewing.shareId;
    assert.notEqual(viewShareId, shareId);
    const viewer = await join(boardId, { ...bob, shareId: viewShareId });
    const ownerAsViewer = await join(boardId, { ...alice, shareId: viewShareId });
    const ownerView = await http.get(`/api/share/${viewShareId}`).set("Cookie", alice.cookie).expect(200);
    assert.equal(ownerView.body.board.canEdit, false);
    assert.equal(viewer.state.canWrite, false);
    assert.equal(ownerAsViewer.state.canWrite, false);
    assert.equal((await edit(viewer.client, "create", "view-test", { stroke: sticky })).ok, false);
    assert.equal((await edit(ownerAsViewer.client, "create", "owner-view-test", { stroke: sticky })).ok, false);
    await http.get(`/api/share/${viewShareId}`).expect(401);

    const operationId = randomUUID();
    const broadcast = take(editor.client, "board-change");
    const created = await edit(owner.client, "create", "art", { operationId, stroke: { type: "image", bounds: sticky.bounds, src: pixel } });
    assert.equal(created.ok, true);
    assert.equal(created.stroke.src, undefined);
    assert.match(created.stroke.assetId, /^[a-f0-9]{64}\.png$/);
    const received = await broadcast;
    assert.equal(received.strokeId, "art");
    assert.equal(received.stroke.assetId, created.stroke.assetId);
    assert.equal(received.stroke.src, undefined);
    const assetPath = `/api/boards/${boardId}/assets/${created.stroke.assetId}`;
    const image = await http.get(assetPath).set("Cookie", alice.cookie).expect("Content-Type", "image/png").expect(200);
    assert.equal(image.body.toString("base64"), pixel.split(",")[1]);
    await http.get(assetPath).query({ shareId: viewShareId }).expect(401);
    await http.get(assetPath).set("Cookie", bob.cookie).expect(404);
    await http.get(assetPath).set("Cookie", bob.cookie).query({ shareId: viewShareId }).expect(200);
    const otherBoard = await http.post("/api/boards").set("Cookie", alice.cookie).send({ name: "Unrelated board" }).expect(201);
    await http.get(`/api/boards/${otherBoard.body.board.id}/assets/${created.stroke.assetId}`).set("Cookie", alice.cookie).expect(404);
    assert.equal((await edit(owner.client, "create", "art", { operationId, stroke: { type: "image", bounds: sticky.bounds, src: pixel } })).duplicate, true);
    assert.equal(await Stroke.countDocuments({ boardId, strokeId: "art" }), 1);

    const updates = await Promise.all([
      edit(owner.client, "vote", "note", { voted: true }),
      edit(editor.client, "vote", "note", { voted: true }),
    ]);
    assert.ok(updates.every((result) => result.ok));
    assert.deepEqual(await edit(owner.client, "delete", "art"), { ok: true, stroke: null });
    assert.equal((await edit(owner.client, "restore", "art")).stroke.assetId, created.stroke.assetId);
    const resized = await edit(owner.client, "update", "art", { updates: { bounds: { ...sticky.bounds, w: 240 }, assetId: "untrusted" } });
    assert.equal(resized.stroke.assetId, created.stroke.assetId);

    editor.client.disconnect();
    const rejoined = await join(boardId, { ...bob, shareId });
    assert.equal(rejoined.state.strokes.find((stroke) => stroke.strokeId === "note").votes.length, 2);
    assert.equal(rejoined.state.strokes.find((stroke) => stroke.strokeId === "art").bounds.w, 240);

    const downgrade = take(rejoined.client, "board-access");
    await http.put(`/api/boards/${boardId}/share`).set("Cookie", alice.cookie).send({ mode: "view" }).expect(200);
    const downgraded = await downgrade;
    assert.equal(downgraded.canRead, false);
    assert.equal(downgraded.canWrite, false);
    const survivingView = await http.get(`/api/share/${viewShareId}`).set("Cookie", bob.cookie).expect(200);
    assert.equal(survivingView.body.board.canEdit, false);

    const revokedViewer = take(viewer.client, "board-access");
    const revokedOwnerView = take(ownerAsViewer.client, "board-access");
    await http.put(`/api/boards/${boardId}/share`).set("Cookie", alice.cookie).send({ mode: "private" }).expect(200);
    const revoked = await revokedViewer;
    assert.equal(revoked.canRead, false);
    assert.equal(revoked.canWrite, false);
    assert.equal((await revokedOwnerView).canRead, false);
    await http.get(`/api/share/${shareId}`).set("Cookie", bob.cookie).expect(404);
    await http.get(`/api/share/${viewShareId}`).set("Cookie", bob.cookie).expect(404);
    assert.equal((await runtime.io.in(`board:${boardId}`).fetchSockets()).length, 1);

    const signedOut = take(owner.client, "disconnect");
    await http.post("/api/auth/logout").set("Cookie", alice.cookie).expect(204);
    await signedOut;
    await http.get("/api/auth/me").set("Cookie", alice.cookie).expect(401);
  });

  it("continues to broadcast the cursor during dense stroke preview traffic", async () => {
    const alice = await register("Fast pen editor");
    const bob = await register("Cursor viewer");
    const { body } = await http.post("/api/boards").set("Cookie", alice.cookie).send({ name: "Cursor test" }).expect(201);
    const boardId = body.board.id;
    const { body: { shareId } } = await http.post(`/api/boards/${boardId}/share`).set("Cookie", alice.cookie).send({ mode: "view" }).expect(200);
    const sender = await join(boardId, alice);
    const viewer = await join(boardId, { ...bob, shareId });
    const nextCursor = take(viewer.client, "cursor-move");
    sender.client.emit("stroke-start", { strokeId: "preview", type: "pen", point: { x: 10, y: 10 }, style: { color: "auto", width: 2 } });
    for (let index = 0; index < 160; index++) {
      sender.client.emit("stroke-move", { strokeId: "preview", point: { x: index, y: 25 } });
    }
    sender.client.emit("cursor-move", { x: 170, y: 25 });
    const cursor = await nextCursor;
    assert.equal(cursor.userId, alice.user.id);
    assert.equal(cursor.cursorId, sender.client.id);
    assert.deepEqual({ x: cursor.x, y: cursor.y }, { x: 170, y: 25 });

    const secondTab = await join(boardId, alice, "cursor-snapshot");
    assert.deepEqual(secondTab.state, [cursor]);
    const secondCursor = take(viewer.client, "cursor-move");
    secondTab.client.emit("cursor-move", { x: 380, y: 210 });
    const other = await secondCursor;
    assert.equal(other.userId, alice.user.id);
    assert.notEqual(other.cursorId, cursor.cursorId);
    const paused = take(viewer.client, "cursor-move");
    secondTab.client.emit("cursor-move", { x: 380, y: 210, idle: true });
    assert.deepEqual(await paused, { ...other, idle: true });
    const departed = take(viewer.client, "cursor-left");
    sender.client.disconnect();
    assert.deepEqual(await departed, { cursorId: cursor.cursorId });
  });

  it("uses the live pen point for cursor presence even without a hover update", async () => {
    const owner = await register("Pen owner");
    const guest = await register("Pen observer");
    const { body } = await http.post("/api/boards").set("Cookie", owner.cookie).send({ name: "Pen cursor" }).expect(201);
    const boardId = body.board.id;
    const { body: { shareId } } = await http.post(`/api/boards/${boardId}/share`).set("Cookie", owner.cookie).send({ mode: "view" }).expect(200);
    const sender = await join(boardId, owner);
    const viewer = await join(boardId, { ...guest, shareId });
    const start = take(viewer.client, "stroke-start");
    sender.client.emit("stroke-start", { strokeId: "pen-cursor", type: "pen", point: { x: 420, y: 270 }, style: { color: "auto", width: 2 } });
    assert.deepEqual((await start).cursor, { userId: owner.user.id, name: owner.user.name, color: owner.user.color, cursorId: sender.client.id, x: 420, y: 270 });
    const move = take(viewer.client, "stroke-move");
    sender.client.emit("stroke-move", { strokeId: "pen-cursor", point: { x: 530, y: 270 } });
    assert.deepEqual((await move).point, { x: 530, y: 270 });
    const { state: cursors } = await join(boardId, { ...guest, shareId }, "cursor-snapshot");
    assert.equal(cursors[0].cursorId, sender.client.id);
    assert.deepEqual({ x: cursors[0].x, y: cursors[0].y }, { x: 530, y: 270 });
  });

  it("migrates embedded image, vote, and deletion data exactly once", async () => {
    const { user, cookie } = await register("Legacy Owner");
    const board = await Board.create({ name: "Legacy board", owner: user.id, strokes: [
      { ...sticky, strokeId: "legacy-note", votes: [{ userId: user.id, userName: user.name }] },
      { type: "image", strokeId: "legacy-image", bounds: sticky.bounds, src: pixel },
      { ...sticky, strokeId: "legacy-deleted", isDeleted: true },
    ] });
    await Stroke.create({ boardId: board._id, strokeId: "legacy-image", type: "image", bounds: sticky.bounds });
    for (let read = 0; read < 2; read++) {
      const snapshot = await http.get(`/api/boards/${board.id}`).set("Cookie", cookie).expect(200);
      assert.equal(snapshot.body.board.strokes.length, 2);
      assert.equal(snapshot.body.board.strokes.find((stroke) => stroke.type === "image").src, pixel);
      assert.equal(snapshot.body.board.strokes.find((stroke) => stroke.type === "sticky").votes.length, 1);
    }
    assert.equal(await Stroke.countDocuments({ boardId: board._id }), 3);
    assert.equal((await Board.findById(board._id)).strokeStorageVersion, 1);
    const migration = await migrateBoardImages();
    assert.ok(migration.converted >= 2);
    assert.equal(migration.unsupported, 0);
    assert.deepEqual(await migrateBoardImages(), { converted: 0, unsupported: 0 });
    const stored = await Stroke.findOne({ boardId: board._id, strokeId: "legacy-image" }).lean();
    assert.equal(stored.src, undefined);
    assert.equal((await Board.findById(board.id).lean()).strokes[1].src, undefined);
    const response = await http.get(`/api/boards/${board.id}/assets/${stored.assetId}`).set("Cookie", cookie).expect(200);
    assert.equal(response.body.toString("base64"), pixel.split(",")[1]);
  });

  it("keeps legacy links read-only even after the owner issues an edit link", async () => {
    const account = await register("Legacy Link Owner");
    const board = await Board.create({ name: "Older shared board", owner: account.user.id, shareId: "legacy-invite", shareMode: "edit" });
    const url = "/api/share/legacy-invite";
    await http.get(url).expect(401);
    const getLegacy = () => http.get(url).set("Cookie", account.cookie).expect(200);
    assert.equal((await getLegacy()).body.board.canEdit, false);
    const editLink = await http.post(`/api/boards/${board.id}/share`).set("Cookie", account.cookie).send({ mode: "edit" }).expect(200);
    assert.notEqual(editLink.body.shareId, "legacy-invite");
    assert.equal((await getLegacy()).body.board.canEdit, false);
    await http.delete(`/api/boards/${board.id}/share/edit`).set("Cookie", account.cookie).expect(200);
    assert.equal((await getLegacy()).body.board.shareMode, "view");
  });
});
