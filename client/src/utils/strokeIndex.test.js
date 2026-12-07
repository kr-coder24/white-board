import { expect, it } from "vitest";
import { createStrokeIndex } from "./strokeIndex";

it("finds visible elements on a large board in stable paint order", () => {
  const strokes = Array.from({ length: 160 }, (_, index) => ({
    strokeId: `element-${index}`, type: "rect", bounds: { x: index * 200 - 16000, y: 0, w: 20, h: 20 }, zIndex: 1,
  }));
  const wide = { strokeId: "wide", type: "rect", bounds: { x: -20000, y: -60, w: 40000, h: 120 }, zIndex: 0 };
  const sameLayer = { ...strokes[80], strokeId: "same-layer" };
  const query = createStrokeIndex([...strokes, wide, sameLayer]);
  expect(query({ left: -10, right: 30, top: -10, bottom: 30 }).map(({ strokeId }) => strokeId)).toEqual(["wide", "element-80", "same-layer"]);
  expect(query({ left: -420, right: -370, top: -10, bottom: 30 }).map(({ strokeId }) => strokeId)).toEqual(["wide", "element-78"]);
  expect(query({ left: -50, right: 50, top: 1000, bottom: 1100 })).toEqual([]);
});

it("retains the paint margin around thick strokes", () => {
  const stroke = { type: "line", start: { x: 125, y: 50 }, end: { x: 200, y: 50 }, style: { width: 20 } };
  const query = createStrokeIndex([stroke]);
  expect(query({ left: -100, top: -100, right: 50, bottom: 50 })).toEqual([stroke]);
  expect(query({ left: -100, top: -100, right: 20, bottom: 50 })).toEqual([]);
});
