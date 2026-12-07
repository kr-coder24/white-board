import { describe, it, expect } from "vitest";
import { detectArrowheadFromPen, detectShapeFromPen, offsetStroke, erasePen, getTextLayout, isPointNearStroke } from "./drawingUtils";
import { gridStep, inkColor, PAPER_COLORS } from "./boardAppearance";

it("keeps the grid visible across the zoom range and resolves automatic ink per canvas", () => {
  for (const zoom of [0.1, 0.25, 0.6, 1, 2.5, 5]) {
    const spacing = gridStep(zoom) * zoom;
    expect(spacing).toBeGreaterThanOrEqual(16);
    expect(spacing).toBeLessThan(32);
  }
  expect(inkColor("auto", PAPER_COLORS.black)).not.toBe(inkColor("auto", PAPER_COLORS.white));
  expect(inkColor("#5452d8", PAPER_COLORS.black)).toBe("#5452d8");
});

describe("detectShapeFromPen", () => {
  it("detects a closed rectangle traced in order", () => {
    const corners = [[10, 10], [110, 10], [110, 90], [10, 90], [10, 10]];
    const points = corners.slice(0, -1).flatMap(([x, y], edge) => {
      const [endX, endY] = corners[edge + 1];
      return Array.from({ length: 16 }, (_, i) => ({ x: x + (endX - x) * i / 16, y: y + (endY - y) * i / 16 }));
    });
    points.push(points[0]);
    expect(detectShapeFromPen(points)).toEqual({ type: "rect", bounds: { x: 10, y: 10, w: 100, h: 80 } });
  });

  it("snaps an almost-square pen loop to equal sides around its original center", () => {
    const points = [[10, 10], [60, 10], [108, 11], [108, 60], [110, 106], [60, 103], [12, 104], [12, 68], [10, 14]]
      .map(([x, y]) => ({ x, y }));
    expect(detectShapeFromPen(points)).toEqual({ type: "square", bounds: { x: 11, y: 9, w: 98, h: 98 } });
  });

  it("detects ellipses and leaves open strokes alone", () => {
    const ellipse = Array.from({ length: 65 }, (_, i) => ({ x: 100 + 50 * Math.cos(i * Math.PI / 32), y: 100 + 30 * Math.sin(i * Math.PI / 32) }));
    expect(detectShapeFromPen(ellipse)?.type).toBe("ellipse");
    expect(detectShapeFromPen(ellipse.slice(0, 32))).toBeNull();
  });

  it("recognizes quick rectangles even when the pointer pauses at a corner", () => {
    const points = [
      { x: 12, y: 10 }, { x: 55, y: 9 }, { x: 149, y: 12 },
      ...Array(35).fill({ x: 149, y: 12 }),
      { x: 151, y: 78 }, { x: 8, y: 80 }, { x: 11, y: 18 },
    ];
    expect(detectShapeFromPen(points)?.type).toBe("rect");
    expect(detectShapeFromPen(points.slice(0, 3).concat(points.slice(-3)))?.type).toBe("rect");
    expect(detectShapeFromPen(points.toReversed())?.type).toBe("rect");
  });

  it("recognizes slightly uneven ovals with irregular sampling and a small closing gap", () => {
    const points = Array.from({ length: 23 }, (_, index) => {
      const angle = 0.3 + (2 * Math.PI - 0.19) * (index / 22) ** 1.35;
      return { x: 160 + 99 * Math.cos(angle) + Math.sin(index * 3) * 2.4,
        y: 100 + 34 * Math.sin(angle) + Math.cos(index * 2) * 2.1 };
    });
    expect(detectShapeFromPen(points)?.type).toBe("ellipse");
    expect(detectShapeFromPen(points.slice(0, -3))).toBeNull();
  });

  it("recognizes rounded rectangles without treating them as ellipses", () => {
    const points = [
      [20, 0], [110, 2], [124, 5], [130, 16], [128, 68], [123, 78],
      [110, 82], [17, 80], [4, 75], [0, 63], [1, 18], [7, 6], [20, 0],
    ].map(([x, y]) => ({ x, y }));
    expect(detectShapeFromPen(points)?.type).toBe("rect");
  });

  it("recognizes a hand-drawn square with slanted sides in either drawing direction", () => {
    const points = [[40, 15], [96, 25], [155, 37], [142, 88], [128, 151], [80, 138], [16, 132], [29, 70], [37, 26]]
      .map(([x, y]) => ({ x, y }));
    for (const path of [points, points.toReversed()]) {
      const detected = detectShapeFromPen(path);
      expect(detected?.type).toBe("square");
      expect(detected.bounds.w).toBe(detected.bounds.h);
    }
  });

  it("recognizes a slightly skewed rectangle when the pen lifts short of its starting point", () => {
    const points = [[110, 30], [179, 34], [256, 38], [257, 77], [249, 122], [120, 111], [39, 116], [29, 78], [28, 27], [42, 29]]
      .map(([x, y]) => ({ x, y }));
    const detected = detectShapeFromPen(points);
    expect(detected?.type).toBe("rect");
    expect(detected.bounds.w / detected.bounds.h).toBeGreaterThan(2);
  });

  it("straightens open strokes in any direction while keeping their endpoints", () => {
    const strokes = [
      [[12, 18], [52, 19], [90, 16], [140, 18]],
      [[24, 110], [25, 65], [22, 50], [24, 22]],
      [[150, 110], [115, 86], [78, 65], [26, 26]],
      [[20, 20], [100, 70]],
    ];
    for (const stroke of strokes) {
      const points = stroke.map(([x, y]) => ({ x, y }));
      expect(detectShapeFromPen(points)).toEqual({ type: "line", start: points[0], end: points.at(-1) });
    }
  });

  it("recognizes traced arrows in either drawing order and at different angles", () => {
    for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 3]) {
      const rotate = ([x, y]) => ({ x: 150 + x * Math.cos(angle) - y * Math.sin(angle), y: 160 + x * Math.sin(angle) + y * Math.cos(angle) });
      const tail = [0, 0];
      const tip = [116, 0];
      const wings = [[94, -17], [91, 14]];
      const openHead = [tail, [54, 1], tip, wings[0], [115, 2], wings[1]];
      for (const path of [openHead, openHead.toReversed(), [tail, tip, wings[0], wings[1], tip], [wings[0], tip, tail, tip, wings[1]]]) {
        const arrow = detectShapeFromPen(path.map(rotate));
        expect(arrow?.type).toBe("arrow");
        expect(arrow.start).toEqual(rotate(tail));
        const end = rotate(tip);
        expect(Math.hypot(arrow.end.x - end.x, arrow.end.y - end.y)).toBeLessThan(3);
      }
    }
  });

  it("leaves a chevron, a one-wing stroke, and a bent shaft as freehand", () => {
    const paths = [
      [[20, 15], [40, 0], [22, -15]],
      [[0, 0], [47, 1], [120, 0], [100, -15], [120, 0]],
      [[0, 0], [45, -18], [115, 0], [94, -17], [115, 0], [94, 17]],
    ];
    for (const path of paths) {
      expect(detectShapeFromPen(path.map(([x, y]) => ({ x, y })))).toBeNull();
    }
  });

  it("snaps round loops to equal sides while preserving visibly elongated ovals", () => {
    const loop = (rx, ry) => Array.from({ length: 33 }, (_, index) => {
      const angle = index * Math.PI / 16;
      return { x: 150 + rx * Math.cos(angle), y: 90 + ry * Math.sin(angle) };
    });
    const circle = detectShapeFromPen(loop(52, 48));
    expect(circle?.type).toBe("circle");
    expect(circle.bounds).toEqual({ x: 100, y: 40, w: 100, h: 100 });
    expect(detectShapeFromPen(loop(65, 42))?.type).toBe("ellipse");
  });

  it("recognizes right and tilted triangles and retains their corner locations", () => {
    const paths = [
      { corners: [[10, 10], [140, 10], [10, 120]], path: [[10, 10], [140, 10], [10, 120], [10, 10]] },
      { corners: [[25, 20], [164, 107], [46, 145]], path: [[25, 20], [76, 50], [118, 80], [164, 107], [128, 121], [74, 136], [46, 145], [36, 112], [27, 62], [26, 26]] },
    ];
    for (const { corners, path } of paths) {
      const triangle = detectShapeFromPen(path.map(([x, y]) => ({ x, y })));
      expect(triangle?.type).toBe("triangle");
      expect(triangle.points).toHaveLength(3);
      for (const [x, y] of corners) {
        expect(Math.min(...triangle.points.map((point) => Math.hypot(point.x - x, point.y - y)))).toBeLessThan(6);
      }
    }
  });

  it("keeps diamonds, crossed loops, retracing, open corners, bends, and spirals as freehand", () => {
    const paths = [
      [[0, 50], [50, 0], [100, 50], [50, 100], [0, 50]],
      [[0, 0], [100, 100], [0, 100], [100, 0], [0, 0]],
      [[0, 0], [100, 0], [0, 0], [100, 0], [100, 80], [0, 80], [0, 0]],
      [[0, 0], [100, 0], [100, 100], [30, 100]],
      [[0, 0], [24, 11], [50, 18], [90, 0]],
      [[0, 0], [95, 2], [52, 0], [120, 0]],
      Array.from({ length: 85 }, (_, index) => {
        const angle = 4 * Math.PI * index / 84;
        const radius = 35 + 15 * index / 84;
        return [radius * Math.cos(angle), radius * Math.sin(angle)];
      }),
    ];
    for (const path of paths) {
      expect(detectShapeFromPen(path.map(([x, y]) => ({ x, y })))).toBeNull();
    }
  });

  it("uses the visible size at the current zoom to leave tiny marks alone", () => {
    const small = [[0, 0], [9, 0], [9, 9], [0, 9], [0, 0]].map(([x, y]) => ({ x, y }));
    expect(detectShapeFromPen(small)).toBeNull();
    expect(detectShapeFromPen(small, 3)?.type).toBe("square");
    const line = small.slice(0, 2);
    expect(detectShapeFromPen(line)).toBeNull();
    expect(detectShapeFromPen(line, 3)?.type).toBe("line");
  });
});

describe("detectArrowheadFromPen", () => {
  it("snaps a separate, slightly uneven chevron to either end of a shaft", () => {
    for (const angle of [0, Math.PI / 2, -Math.PI / 3]) {
      const rotate = ([x, y]) => ({ x: 150 + x * Math.cos(angle) - y * Math.sin(angle), y: 160 + x * Math.sin(angle) + y * Math.cos(angle) });
      const shaft = { type: "line", start: rotate([0, 0]), end: rotate([140, 0]) };
      const head = [[114, -16], [125, -10], [137, 1], [129, 7], [115, 17]].map(rotate);
      const reverseHead = [[22, 16], [2, 1], [23, -16]].map(rotate);
      expect(detectArrowheadFromPen(head, shaft)).toEqual({ type: "arrow", start: shaft.start, end: shaft.end });
      expect(detectArrowheadFromPen(head.toReversed(), shaft)?.type).toBe("arrow");
      expect(detectArrowheadFromPen(reverseHead, shaft)).toEqual({ type: "arrow", start: shaft.end, end: shaft.start });
    }
  });

  it("uses screen size and accepts a small head on a long shaft", () => {
    const shaft = { type: "line", start: { x: 0, y: 0 }, end: { x: 400, y: 0 } };
    const head = [{ x: 397, y: -3 }, { x: 400, y: 0 }, { x: 397, y: 3 }];
    expect(detectArrowheadFromPen(head, shaft)).toBeNull();
    expect(detectArrowheadFromPen(head, shaft, 3)?.type).toBe("arrow");
  });

  it("keeps marks away from the endpoints and non-chevron marks separate", () => {
    const shaft = { type: "line", start: { x: 0, y: 0 }, end: { x: 140, y: 0 } };
    const paths = [
      [[45, -16], [70, 0], [45, 16]],
      [[91, -16], [117, 0], [91, 16]],
      [[164, -16], [140, 0], [164, 16]],
      [[114, -16], [140, 0], [114, -16]],
      [[114, -16], [140, 0], [120, 10], [135, 19], [114, 23]],
    ];
    for (const path of paths) {
      expect(detectArrowheadFromPen(path.map(([x, y]) => ({ x, y })), shaft)).toBeNull();
    }
  });
});

describe("getTextLayout", () => {
  const context = { font: "", measureText: (line) => ({ width: [...line].length * 8 }) };

  it("keeps position-only text unwrapped and preserves explicit line breaks", () => {
    const text = { type: "text", position: { x: 40, y: 60 }, text: "A long line\nNext line", fontSize: 10 };
    expect(getTextLayout(text, context)).toMatchObject({
      x: 40, y: 60, lines: ["A long line", "Next line"], bounds: { x: 40, y: 60, w: 88, h: 28 },
    });
  });

  it("wraps dragged text boxes to their width and keeps overflow within the selectable area", () => {
    const text = { type: "text", bounds: { x: 40, y: 60, w: 56, h: 40 }, text: "one two\nabcdefghi", fontSize: 10 };
    expect(getTextLayout(text, context)).toMatchObject({
      x: 48, y: 68, lines: ["one", "two", "abcde", "fghi"], bounds: { x: 40, y: 60, w: 56, h: 72 },
    });
    expect(isPointNearStroke({ x: 55, y: 110 }, text, 0)).toBe(true);
    expect(isPointNearStroke({ x: 110, y: 110 }, text, 0)).toBe(false);
  });
});

describe("erasePen", () => {
  it("erases across a sparse segment and keeps both sides disconnected", () => {
    const stroke = { type: "pen", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] };
    const erased = erasePen(stroke, { x: 50, y: 0 }, 10);
    expect(erased.breaks).toEqual([2]);
    expect(erased.points.map((point) => point.x)).toEqual([0, 40, 60, 100]);
    expect(isPointNearStroke({ x: 50, y: 0 }, { ...stroke, ...erased }, 1)).toBe(false);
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

  it("moves triangles and hits the actual polygon instead of its bounding box", () => {
    const triangle = { type: "triangle", points: [{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 0, y: 90 }] };
    const moved = offsetStroke(triangle, 20, 10);
    expect(isPointNearStroke({ x: 30, y: 20 }, moved)).toBe(true);
    expect(isPointNearStroke({ x: 100, y: 90 }, moved)).toBe(false);
  });
});
