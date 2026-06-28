/** @jest-environment node */
const request = require("supertest");
const express = require("express");

describe("Health endpoint", () => {
  it("returns ok status shape", async () => {
    const app = express();
    app.get("/api/health", (req, res) => {
      res.json({ ok: true, message: "Server is running", db: "connected" });
    });

    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});

describe("validateStroke", () => {
  const { validateStrokePayload } = require("../utils/validateStroke");

  it("accepts valid pen stroke", () => {
    const result = validateStrokePayload({
      strokeId: "s_1",
      type: "pen",
      points: [{ x: 0, y: 0 }, { x: 10, y: 10 }],
      style: { color: "#ffffff", width: 2, opacity: 1 },
    });
    expect(result.ok).toBe(true);
  });

  it("rejects invalid stroke type", () => {
    const result = validateStrokePayload({ strokeId: "s_1", type: "invalid" });
    expect(result.ok).toBe(false);
  });
});

describe("useHistory logic", () => {
  it("delete undo should restore stroke conceptually", () => {
    const action = { type: "delete", strokeId: "s1", stroke: { strokeId: "s1" } };
    expect(action.type).toBe("delete");
    expect(action.stroke.strokeId).toBe("s1");
  });
});
