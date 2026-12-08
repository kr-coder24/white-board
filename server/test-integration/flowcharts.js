const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { it } = require("node:test");
const mongoose = require("mongoose");
const request = require("supertest");
const { createApplication } = require("../app");
const FlowchartUsage = require("../models/FlowchartUsage");

const mongoUrl = process.env.MONGODB_TEST_URL;

it("grounds PDF and image drafts, gates Groq by board access, and enforces shared usage limits", { skip: !mongoUrl, timeout: 20000 }, async (t) => {
  const url = new URL(mongoUrl);
  assert.equal(url.protocol, "mongodb:");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  url.pathname = `/whiteboard_ai_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(url.href, { serverSelectionTimeoutMS: 5000 });
  const { app, io } = createApplication();
  t.after(async () => {
    await io.close();
    try { await mongoose.connection.dropDatabase(); }
    finally { await mongoose.disconnect(); }
  });

  const env = { GROQ_API_KEY: "groq-test-key", GROQ_USER_DAILY_LIMIT: "3", GROQ_APP_DAILY_LIMIT: "20",
    GROQ_TEXT_MODEL: "openai/gpt-oss-20b", GROQ_VISION_MODEL: "qwen/qwen3.8-27b" };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const calls = [];
  const image = "data:image/jpeg;base64,/9j/2Q==";
  const notes = [{ page: 1, text: "The picture has a start, a review, and a branch labelled Approved." }];
  t.mock.method(globalThis, "fetch", async (endpoint, options) => {
    assert.equal(endpoint, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer groq-test-key");
    const body = JSON.parse(options.body);
    const userContent = body.messages.at(-1).content;
    const data = JSON.parse(Array.isArray(userContent) ? userContent[0].text : userContent);
    calls.push({ body, data });
    assert.equal(body.response_format.json_schema.strict, true);
    const kind = body.response_format.json_schema.name;
    if (kind === "answer") return Response.json({ choices: [{ message: { content: JSON.stringify({ message: "Start with the review note.", sourceNotes: [] }) } }] });
    if (kind === "illustration") return Response.json({ choices: [{ message: { content: JSON.stringify({ title: "Sketch", message: "A simple drawing.",
      background: "#ffffff", sourceNotes: [], elements: [{ shape: "ellipse", color: "#123456", x: 100, y: 200, w: 300, h: 200, x2: 0, y2: 0 }] }) } }] });
    const vision = Array.isArray(userContent);
    const result = {
      title: "Return approval", message: "Drafted the approval flow.",
      nodes: [{ id: "start", label: "Receive a request", kind: "start", page: vision ? 1 : 6 },
        { id: "review", label: "Review a request", kind: "decision", page: 30 }],
      edges: [{ from: "start", to: data.prompt === "invalid graph" ? "ghost" : "review", label: "" }],
      sourceNotes: vision ? notes : [],
    };
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
  });

  const http = request(app);
  async function session(name) {
    const account = await http.post("/api/auth/register").send({ name, email: `${randomUUID()}@example.test`, password: "test-pass-123" }).expect(201);
    return account.headers["set-cookie"][0].split(";")[0];
  }
  const owner = await session("AI owner");
  const guest = await session("AI guest");
  const { body: { board } } = await http.post("/api/boards").set("Cookie", owner).send({ name: "AI test", templateStrokes: [
    { strokeId: "note", type: "sticky", text: "Start with the review note.", bounds: { x: 0, y: 0, w: 150, h: 80 } },
  ] }).expect(201);
  const path = `/api/ai/boards/${board.id}/flowchart`;
  const { body: view } = await http.post(`/api/boards/${board.id}/share`).set("Cookie", owner).send({ mode: "view" }).expect(200);
  await http.post(path).send({ prompt: "Draw this" }).expect(401);
  await http.post(path).query({ shareId: view.shareId }).set("Cookie", guest).send({ prompt: "Draw this" }).expect(403);
  await http.post(path).set("Cookie", owner).send({ source: { name: "remote.jpg", pages: [], images: [{ page: 1, url: "https://example.test/image" }] } }).expect(400);
  assert.equal(calls.length, 0);

  const pages = Array.from({ length: 6 }, (_, index) => ({ page: index + 1,
    text: index === 5 ? "Refund requests go to the manager for return approval." : "General store details and business hours." }));
  const pdf = await http.post(path).set("Cookie", owner).send({ prompt: "Draw refund approval from page 6", source: { name: "policy.pdf", pages, images: [] } }).expect(200);
  assert.equal(calls[0].body.model, env.GROQ_TEXT_MODEL);
  assert.ok(calls[0].data.source.excerpts.some(({ page, text }) => page === 6 && text.includes("Refund requests")));
  assert.deepEqual(pdf.body.draft.nodes.map(({ page }) => page), [6, 0]);

  const visual = await http.post(path).set("Cookie", owner).send({ source: { name: "sketch.jpg", pages: [], images: [{ page: 1, url: image }] } }).expect(200);
  assert.equal(calls[1].body.model, env.GROQ_VISION_MODEL);
  assert.ok(calls[1].body.messages.at(-1).content.some(({ image_url }) => image_url?.url === image));
  assert.deepEqual(visual.body.draft.sourceNotes, notes);

  await http.post(path).set("Cookie", owner).send({ prompt: "Add a rejection branch", draft: visual.body.draft,
    source: { name: "sketch.jpg", pages: notes, images: [] } }).expect(200);
  assert.equal(calls[2].data.draft.nodes.length, 2);
  assert.equal(calls[2].body.model, env.GROQ_TEXT_MODEL);
  assert.match(calls[2].data.source.excerpts[0].text, /Approved/);
  await http.post(path).set("Cookie", owner).send({ prompt: "Again" }).expect(429);
  assert.equal(calls.length, 3);

  const { body: edit } = await http.post(`/api/boards/${board.id}/share`).set("Cookie", owner).send({ mode: "edit" }).expect(200);
  await http.post(path).query({ shareId: edit.shareId }).set("Cookie", guest).send({ prompt: "invalid graph" }).expect(422);
  assert.equal(calls.length, 4);
  const assistant = `/api/ai/boards/${board.id}/assistant`;
  await http.post(assistant).query({ shareId: view.shareId }).set("Cookie", guest).send({ mode: "chat", prompt: "Summarize" }).expect(403);
  for (const url of ["https://127.0.0.1/", "https://169.254.169.254/", "https://user:pass@example.com/", "https://example.com:7000/", "http://example.com/"]) {
    await http.post(assistant).query({ shareId: edit.shareId }).set("Cookie", guest).send({ mode: "chat", prompt: "Summarize", links: [url] }).expect(400);
  }
  const chat = await http.post(assistant).query({ shareId: edit.shareId }).set("Cookie", guest).send({ mode: "chat", prompt: "Summarize the board", includeBoard: true }).expect(200);
  assert.equal(chat.body.kind, "chat");
  assert.match(calls[4].data.context.board, /Start with the review note/);
  const drawing = await http.post(assistant).query({ shareId: edit.shareId }).set("Cookie", guest).send({ mode: "chat", prompt: "Generate an image of the process", includeBoard: true }).expect(200);
  assert.equal(drawing.body.kind, "image");
  assert.equal(drawing.body.scene.elements[0].shape, "ellipse");
  assert.equal((await FlowchartUsage.findOne({ _id: /:app$/ }).lean()).count, 6);
});
