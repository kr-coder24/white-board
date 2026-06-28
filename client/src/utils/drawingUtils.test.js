import { describe, it, expect } from "vitest";
import { detectShapeFromPen, offsetStroke } from "./drawingUtils";

describe("detectShapeFromPen", () => {
  it("detects a rough shape from pen points", () => {
    const points = [];
    for (let x = 10; x <= 110; x += 8) {
      points.push({ x, y: 10 });
      points.push({ x, y: 90 });
    }
    for (let y = 10; y <= 90; y += 8) {
      points.push({ x: 10, y });
      points.push({ x: 110, y });
    }
    const shape = detectShapeFromPen(points);
    expect(shape).not.toBeNull();
    expect(["rect", "ellipse"]).toContain(shape?.type);
  });
});

describe("offsetStroke", () => {
  it("moves stroke by delta", () => {
    const moved = offsetStroke(
      { type: "text", position: { x: 10, y: 20 } },
      5,
      5
    );
    expect(moved.position).toEqual({ x: 15, y: 25 });
  });
});
