const request = require("supertest");
const { createApplication } = require("../app");
const { validateStrokePayload, validateStrokeUpdate } = require("../utils/validateStroke");

describe("HTTP application", () => {
  const { app, io, server } = createApplication();

  afterAll(() => io.close());

  it("reports liveness while MongoDB is disconnected", async () => {
    await request(app).get("/api/live").expect(200, { ok: true });
    await request(app).get("/api/health").expect(503, { ok: false, db: "disconnected" });
  });

  it("requires a session for private board routes and handles input errors", async () => {
    await request(app).get("/api/boards").expect(401);
    await request(app).post("/api/auth/register").send({ name: "A", email: "", password: "short" }).expect(400);
    await request(app).get("/api/unknown").expect(404);
  });

  it("accepts the matching loopback alias only in development", async () => {
    const previous = process.env.NODE_ENV;
    let dev;
    try {
      process.env.NODE_ENV = "development";
      dev = createApplication({ clientUrl: "http://127.0.0.1:5174" });
    } finally {
      process.env.NODE_ENV = previous;
    }
    try {
      const endpoint = "/socket.io/?EIO=4&transport=polling";
      await request(dev.server).get(endpoint).set("Origin", "http://localhost:5174").expect(200);
      await request(dev.server).get(endpoint).set("Origin", "http://localhost:5175").expect(403);
      await request(server).get(endpoint).set("Origin", "http://127.0.0.1:5173").expect(403);
    } finally {
      await dev.io.close();
    }
  });
});

describe("stroke validation", () => {
  const pen = { strokeId: "s_1", type: "pen", points: [{ x: 0, y: 5 }, { x: 10, y: 20 }] };

  it("accepts valid geometry, including a transparent template fill", () => {
    expect(validateStrokePayload(pen)).toMatchObject({ ok: true });
    expect(validateStrokePayload({ strokeId: "s_2", type: "rect", bounds: { x: 0, y: 0, w: 10, h: 10 }, style: { fillColor: "#8b5cf622" } }).ok).toBe(true);
  });

  it("rejects malformed geometry and leaves metadata server-owned", () => {
    expect(validateStrokePayload({ ...pen, points: [null] }).ok).toBe(false);
    expect(validateStrokePayload({ ...pen, type: "invalid" }).ok).toBe(false);
    expect(validateStrokeUpdate(pen, { zIndex: Infinity }).ok).toBe(false);
    expect(validateStrokeUpdate(pen, { style: { width: 4 }, votes: [] })).toEqual({ ok: true, updates: { style: { width: 4 } } });
  });

  it("validates circle bounds and preserves exactly three non-collinear triangle corners", () => {
    const circle = { strokeId: "circle", type: "circle", bounds: { x: 0, y: 0, w: 40, h: 40 } };
    const triangle = { strokeId: "triangle", type: "triangle", points: [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 0, y: 55 }] };
    expect(validateStrokePayload(circle)).toEqual({ ok: true, stroke: circle });
    expect(validateStrokePayload(triangle)).toEqual({ ok: true, stroke: triangle });
    expect(validateStrokeUpdate(circle, { bounds: { ...circle.bounds, h: 30 } }).ok).toBe(false);
    expect(validateStrokeUpdate(triangle, { points: [triangle.points[0], triangle.points[1], { x: 30, y: 0 }] }).ok).toBe(false);
  });

  it("keeps square sides equal through updates and accepts the existing arrow format", () => {
    const square = { strokeId: "square", type: "square", bounds: { x: 0, y: 0, w: 40, h: 40 } };
    const arrow = { strokeId: "arrow", type: "arrow", start: { x: 0, y: 0 }, end: { x: 120, y: 40 } };
    expect(validateStrokePayload(square)).toEqual({ ok: true, stroke: square });
    expect(validateStrokePayload(arrow)).toEqual({ ok: true, stroke: arrow });
    expect(validateStrokeUpdate(square, { bounds: { x: 0, y: 0, w: 60, h: 60 } }).ok).toBe(true);
    expect(validateStrokeUpdate(square, { bounds: { x: 0, y: 0, w: 60, h: 40 } }).ok).toBe(false);
  });

  it("updates a line into an arrow and back with the same stroke ID", () => {
    const line = { strokeId: "shaft", type: "line", start: { x: 0, y: 0 }, end: { x: 120, y: 40 } };
    const arrow = { type: "arrow", start: line.end, end: line.start };
    expect(validateStrokeUpdate(line, { ...arrow, strokeId: "replacement" })).toEqual({ ok: true, updates: arrow });
    expect(validateStrokeUpdate({ ...line, ...arrow }, line)).toEqual({ ok: true, updates: { type: "line", start: line.start, end: line.end } });
    expect(validateStrokeUpdate(line, { ...arrow, end: null }).ok).toBe(false);
    expect(validateStrokeUpdate(line, { type: "pen" })).toEqual({ ok: true, updates: {} });
    expect(validateStrokeUpdate(pen, arrow)).toEqual({ ok: true, updates: {} });
  });

  it("preserves both point text and a sized text box through validation and edits", () => {
    const text = { strokeId: "text", type: "text", text: "A line\nAnother line", fontSize: 16 };
    const label = { ...text, position: { x: 30, y: 50 } };
    const box = { ...text, bounds: { x: 30, y: 50, w: 130, h: 60 } };
    expect(validateStrokePayload(label)).toEqual({ ok: true, stroke: label });
    expect(validateStrokePayload(box)).toEqual({ ok: true, stroke: box });
    expect(validateStrokeUpdate(label, { text: "Edited" })).toEqual({ ok: true, updates: { text: "Edited" } });
    expect(validateStrokeUpdate(box, { bounds: { ...box.bounds, w: 180 } })).toEqual({ ok: true, updates: { bounds: { ...box.bounds, w: 180 } } });
    expect(validateStrokeUpdate(box, { bounds: { ...box.bounds, w: 0 } }).ok).toBe(false);
  });
});
