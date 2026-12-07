import { BOARD_FONTS, PAPER_COLORS, inkColor } from "./boardAppearance";

export const TEXT_BOX_PADDING = 8;
export const TEXT_LINE_HEIGHT = 1.4;
let textMeasurementContext;
const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

// Generate unique stroke ID
export function generateStrokeId() {
  return globalThis.crypto?.randomUUID?.() || `s_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export function sortStrokesByZIndex(strokes) {
  return [...strokes].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
}

export function offsetStroke(stroke, dx, dy) {
  const s = { ...stroke };
  if (s.points) s.points = s.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  if (s.bounds) s.bounds = { ...s.bounds, x: s.bounds.x + dx, y: s.bounds.y + dy };
  if (s.start) s.start = { x: s.start.x + dx, y: s.start.y + dy };
  if (s.end) s.end = { x: s.end.x + dx, y: s.end.y + dy };
  if (s.position) s.position = { x: s.position.x + dx, y: s.position.y + dy };
  return s;
}

export function penSegments({ points = [], breaks = [] }) {
  if (!breaks.length) return [points];
  return [0, ...breaks].map((start, index) => points.slice(start, breaks[index] ?? points.length));
}

export function erasePen(stroke, center, radius) {
  const remaining = [];
  let changed = false;
  for (const segment of penSegments(stroke)) {
    let run = [segment[0]];
    for (let index = 1; index < segment.length; index++) {
      const start = segment[index - 1];
      const end = segment[index];
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const x = start.x - center.x;
      const y = start.y - center.y;
      const lengthSquared = dx * dx + dy * dy;
      const projection = x * dx + y * dy;
      const discriminant = projection ** 2 - lengthSquared * (x * x + y * y - radius * radius);
      const root = Math.sqrt(Math.max(0, discriminant));
      const entry = Math.max(0, (-projection - root) / lengthSquared);
      const exit = Math.min(1, (-projection + root) / lengthSquared);
      if (discriminant <= 0 || !(entry < exit)) {
        run.push(end);
        continue;
      }
      changed = true;
      if (entry > 0) run.push({ x: start.x + entry * dx, y: start.y + entry * dy });
      if (run.length > 1) remaining.push(run);
      run = exit < 1 ? [{ x: start.x + exit * dx, y: start.y + exit * dy }, end] : [end];
    }
    if (run.length > 1) remaining.push(run);
  }
  if (!changed) return null;
  const points = [];
  const breaks = [];
  for (const segment of remaining) {
    if (points.length) breaks.push(points.length);
    points.push(...segment);
  }
  return { points, breaks };
}

function wrapTextLine(paragraph, width, measure) {
  const lines = [];
  let line = "";
  for (const token of paragraph.match(/\s+|\S+/gu) || []) {
    if (measure(line + token) <= width) {
      line += token;
      continue;
    }
    if (line) lines.push(line.trimEnd());
    line = "";
    if (!token.trim()) continue;
    if (measure(token) <= width) {
      line = token;
      continue;
    }
    const characters = graphemes ? Array.from(graphemes.segment(token), ({ segment }) => segment) : Array.from(token);
    for (const character of characters) {
      if (line && measure(line + character) > width) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

export function getTextLayout(stroke, context) {
  const frame = stroke.bounds || stroke.position;
  if (!frame) return null;
  const fontSize = stroke.fontSize || 16;
  const font = `${fontSize}px ${BOARD_FONTS[stroke.fontFamily] || BOARD_FONTS.sans}`;
  const lineHeight = fontSize * TEXT_LINE_HEIGHT;
  const padding = stroke.bounds ? TEXT_BOX_PADDING : 0;
  if (!context && !textMeasurementContext && typeof document !== "undefined") {
    textMeasurementContext = document.createElement("canvas").getContext("2d");
  }
  const ctx = context || textMeasurementContext;
  const previousFont = ctx?.font;
  if (ctx) ctx.font = font;
  const measure = (line) => ctx ? ctx.measureText(line).width : line.length * fontSize * 0.6;
  const paragraphs = (stroke.text || "").split(/\r\n?|\n/u);
  const lines = stroke.bounds
    ? paragraphs.flatMap((line) => wrapTextLine(line, Math.max(1, frame.w - 2 * padding), measure))
    : paragraphs;
  const w = stroke.bounds ? frame.w : Math.max(1, ...lines.map(measure));
  if (ctx) ctx.font = previousFont;
  return {
    x: frame.x + padding,
    y: frame.y + padding,
    font,
    fontSize,
    lineHeight,
    lines,
    bounds: { x: frame.x, y: frame.y, w, h: Math.max(frame.h || 0, lines.length * lineHeight + 2 * padding) },
  };
}

export function getStrokeBounds(stroke, context) {
  if (stroke.type === "text") return getTextLayout(stroke, context)?.bounds ?? null;
  if (stroke.bounds) return stroke.bounds;
  const points = stroke.type === "pen" || stroke.type === "triangle" ? stroke.points : [stroke.start, stroke.end];
  if (!points?.length || !points[0] || !points.at(-1)) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

// Sample by distance so time spent at a corner and pointer event frequency do not bias the fit.
function samplePath(points, sampleCount, closed) {
  const vertices = [points[0]];
  const distances = [0];
  const last = closed ? points.length : points.length - 1;
  for (let index = 1; index <= last; index++) {
    const next = points[index % points.length];
    const previous = vertices.at(-1);
    const distance = Math.hypot(next.x - previous.x, next.y - previous.y);
    if (distance === 0) continue;
    vertices.push(next);
    distances.push(distances.at(-1) + distance);
  }

  const length = distances.at(-1);
  let segment = 1;
  const samples = Array.from({ length: sampleCount }, (_, index) => {
    const target = length * (index / (closed ? sampleCount : sampleCount - 1));
    while (distances[segment] < target) segment++;
    const start = vertices[segment - 1];
    const end = vertices[segment];
    const fraction = (target - distances[segment - 1]) / (distances[segment] - distances[segment - 1]);
    return { x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction };
  });
  return { samples, length };
}

const RECTANGLE_CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const RECTANGLE_SIDES = [["x", "y", -1], ["x", "y", 1], ["y", "x", -1], ["y", "x", 1]];

function cross(a, b, p) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

function goesAroundOnce(samples, center) {
  let previous = samples.at(-1);
  let rotation = 0;
  let angularTravel = 0;
  for (const point of samples) {
    const dot = (previous.x - center.x) * (point.x - center.x) + (previous.y - center.y) * (point.y - center.y);
    const turn = Math.atan2(cross(center, previous, point), dot);
    rotation += turn;
    angularTravel += Math.abs(turn);
    previous = point;
  }
  const fullTurn = 2 * Math.PI;
  return Math.abs(Math.abs(rotation) - fullTurn) <= 0.1 && angularTravel - fullTurn <= 0.75;
}

function fitStraightLine(points, scale) {
  const start = points[0];
  const end = points.at(-1);
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length * scale < 24) return null;

  const tolerance = Math.min(9 / scale, length * 0.065);
  let travelled = 0;
  for (let index = 1; index < points.length; index++) {
    const point = points[index];
    if (distToSegment(point, start, end) > tolerance) return null;
    travelled += Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y);
  }
  return travelled <= length * 1.18 ? { type: "line", start, end } : null;
}

function simplifyArrowPath(points, tolerance) {
  const last = points.length - 1;
  const corners = [0, last];
  const ranges = [[0, last]];
  while (ranges.length) {
    const [start, end] = ranges.pop();
    let farthest = -1;
    let greatestDeviation = tolerance;
    for (let index = start + 1; index < end; index++) {
      const deviation = distToSegment(points[index], points[start], points[end]);
      if (deviation > greatestDeviation) {
        farthest = index;
        greatestDeviation = deviation;
      }
    }
    if (farthest < 0) continue;
    corners.push(farthest);
    if (corners.length > 8) return [];
    ranges.push([start, farthest], [farthest, end]);
  }
  return corners.sort((a, b) => a - b).map((index) => points[index]);
}

function tracesArrowEdges(path, tip, tail, left, right, tolerance) {
  const edges = [[tip, tail], [tip, left], [tip, right], [left, right]];
  const covered = new Set();
  for (let index = 1; index < path.length; index++) {
    const start = path[index - 1];
    const end = path[index];
    let best = -1;
    let error = Infinity;
    for (const [edge, [a, b]] of edges.entries()) {
      const from = distToSegment(start, a, b);
      const to = distToSegment(end, a, b);
      if (Math.max(from, to) <= tolerance && from + to < error) {
        best = edge;
        error = from + to;
      }
    }
    if (best < 0) return false;
    const [a, b] = edges[best];
    if (Math.hypot(end.x - start.x, end.y - start.y) >= 0.62 * Math.hypot(b.x - a.x, b.y - a.y)) covered.add(best);
  }
  return covered.has(0) && covered.has(1) && covered.has(2);
}

function arrowWingOffset(point, tip, axis, shaftLength, minWidth) {
  const dx = point.x - tip.x;
  const dy = point.y - tip.y;
  const back = -(dx * axis.x + dy * axis.y);
  const side = axis.x * dy - axis.y * dx;
  const width = Math.abs(side);
  if (back < Math.min(shaftLength * 0.035, minWidth) || back > shaftLength * 0.44 || width < minWidth ||
    width < back * 0.30 || width > back * 1.8) return 0;
  return side;
}

function fitArrow(points, bounds, scale) {
  const span = Math.hypot(bounds.w, bounds.h);
  if (points.length < 5 || span * scale < 28) return null;
  const path = simplifyArrowPath(points, Math.min(4 / scale, span * 0.024));
  if (path.length < 5) return null;

  for (const tip of path) {
    let tail = tip;
    let length = 0;
    for (const point of path) {
      const distance = Math.hypot(point.x - tip.x, point.y - tip.y);
      if (distance > length) {
        tail = point;
        length = distance;
      }
    }
    if (length * scale < 28) continue;
    const axis = { x: (tip.x - tail.x) / length, y: (tip.y - tail.y) / length };
    const tolerance = Math.min(7 / scale, length * 0.08);
    const minWidth = Math.max(4 / scale, tolerance * 1.15);
    let left;
    let right;
    for (const point of path) {
      const side = arrowWingOffset(point, tip, axis, length, minWidth);
      const width = Math.abs(side);
      if (side > 0 && (!left || width > left.width)) left = { point, width };
      if (side < 0 && (!right || width > right.width)) right = { point, width };
    }
    if (!left || !right || Math.max(left.width, right.width) > 2.4 * Math.min(left.width, right.width)) continue;
    if (tracesArrowEdges(path, tip, tail, left.point, right.point, tolerance)) return { type: "arrow", start: tail, end: tip };
  }
  return null;
}

export function detectArrowheadFromPen(points, shaft, scale = 1) {
  if (shaft?.type !== "line" || !shaft.start || !shaft.end || !(points?.length >= 3) || !Number.isFinite(scale) || scale <= 0) return null;
  const length = Math.hypot(shaft.end.x - shaft.start.x, shaft.end.y - shaft.start.y);
  if (length * scale < 24) return null;

  const path = simplifyArrowPath(points, Math.min(4 / scale, length * 0.075));
  if (path.length !== 3) return null;
  const [firstWing, tip, secondWing] = path;
  const distanceToStart = Math.hypot(tip.x - shaft.start.x, tip.y - shaft.start.y);
  const distanceToEnd = Math.hypot(tip.x - shaft.end.x, tip.y - shaft.end.y);
  const tipTolerance = Math.min(11 / scale, Math.max(5 / scale, length * 0.085));
  if (Math.min(distanceToStart, distanceToEnd) > tipTolerance) return null;

  const pointsToStart = distanceToStart < distanceToEnd;
  const start = pointsToStart ? shaft.end : shaft.start;
  const end = pointsToStart ? shaft.start : shaft.end;
  const axis = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const first = arrowWingOffset(firstWing, tip, axis, length, 4 / scale);
  const second = arrowWingOffset(secondWing, tip, axis, length, 4 / scale);
  if (first * second >= 0 || Math.max(Math.abs(first), Math.abs(second)) > 2.4 * Math.min(Math.abs(first), Math.abs(second))) return null;

  return { type: "arrow", start, end };
}

function equalSidedBounds(bounds) {
  const size = (bounds.w + bounds.h) / 2;
  return {
    x: bounds.x + (bounds.w - size) / 2,
    y: bounds.y + (bounds.h - size) / 2,
    w: size,
    h: size,
  };
}

function normalizePath(points, bounds) {
  return points.map(({ x, y }) => ({
    x: 2 * (x - bounds.x) / bounds.w - 1,
    y: 2 * (y - bounds.y) / bounds.h - 1,
  }));
}

function tracesRectangleSides(samples) {
  return RECTANGLE_SIDES.every(([normal, tangent, edge]) => {
    let min = Infinity;
    let max = -Infinity;
    for (const point of samples) {
      if (Math.abs(point[normal] - edge) > 0.25) continue;
      min = Math.min(min, point[tangent]);
      max = Math.max(max, point[tangent]);
    }
    return max - min >= 0.9;
  });
}

function fitRectangle(points, originalBounds, scale) {
  let best;
  // Fit a few nearby orientations to tolerate tilted strokes. Keep the snapped shape axis-aligned.
  const origin = points[0];
  for (const degrees of [0, -5, 5, -10, 10, -15, 15, -20, 20]) {
    const angle = degrees * Math.PI / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const projected = degrees === 0 ? points : points.map(({ x, y }) => ({
      x: origin.x + (x - origin.x) * cos + (y - origin.y) * sin,
      y: origin.y - (x - origin.x) * sin + (y - origin.y) * cos,
    }));
    const bounds = degrees === 0 ? originalBounds : getStrokeBounds({ type: "pen", points: projected });
    if (Math.min(bounds.w, bounds.h) * scale < 16) continue;

    const path = normalizePath(projected, bounds);
    const first = path[0];
    const last = path.at(-1);
    if (Math.hypot(last.x - first.x, last.y - first.y) > 0.80) continue;

    // Only the pen's actual path supplies evidence for corners and sides.
    const { samples, length } = samplePath(path, 72, false);
    if (length > 9.5 || !goesAroundOnce(samples, { x: 0, y: 0 })) continue;
    if (!RECTANGLE_CORNERS.every(([x, y]) => samples.some((point) => Math.hypot(point.x - x, point.y - y) < 0.48))) continue;
    if (!tracesRectangleSides(samples)) continue;

    let boxError = 0;
    let ovalError = 0;
    for (const { x, y } of samples) {
      boxError += (1 - Math.max(Math.abs(x), Math.abs(y))) ** 2;
      ovalError += (Math.hypot(x, y) - 1) ** 2;
    }
    const error = Math.sqrt(boxError / samples.length);
    const score = error + Math.abs(degrees) * 0.003;
    if (error > 0.19 || boxError >= ovalError || (best && score >= best.score)) continue;

    const centerX = bounds.x + bounds.w / 2 - origin.x;
    const centerY = bounds.y + bounds.h / 2 - origin.y;
    const snapped = {
      ...bounds,
      x: origin.x + centerX * cos - centerY * sin - bounds.w / 2,
      y: origin.y + centerX * sin + centerY * cos - bounds.h / 2,
    };
    const isSquare = Math.min(bounds.w, bounds.h) / Math.max(bounds.w, bounds.h) >= 0.84;
    const shape = isSquare ? { type: "square", bounds: equalSidedBounds(snapped) } : { type: "rect", bounds: snapped };
    best = { score, shape };
  }
  return best?.shape ?? null;
}

function fitTriangle(samples, pathLength, bounds) {
  // Two corners span the longest chord. The remaining corner is farthest from that side.
  let a = samples[0];
  let b = samples[0];
  let longest = 0;
  for (let index = 0; index < samples.length - 1; index++) {
    for (let other = index + 1; other < samples.length; other++) {
      const start = samples[index];
      const end = samples[other];
      const distance = (end.x - start.x) ** 2 + (end.y - start.y) ** 2;
      if (distance > longest) {
        longest = distance;
        a = start;
        b = end;
      }
    }
  }
  let c = a;
  let area = 0;
  for (const point of samples) {
    const candidate = Math.abs(cross(a, b, point));
    if (candidate > area) {
      c = point;
      area = candidate;
    }
  }
  if (area < 0.6) return null;

  const perimeter = Math.sqrt(longest) + Math.hypot(c.x - b.x, c.y - b.y) + Math.hypot(a.x - c.x, a.y - c.y);
  if (pathLength > perimeter * 1.25) return null;
  let squaredError = 0;
  for (const point of samples) {
    const error = Math.min(distToSegment(point, a, b), distToSegment(point, b, c), distToSegment(point, c, a));
    if (error > 0.20) return null;
    squaredError += error ** 2;
  }
  const center = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
  if (squaredError / samples.length > 0.095 ** 2 || !goesAroundOnce(samples, center)) return null;

  return {
    type: "triangle",
    points: [a, b, c].map(({ x, y }) => ({ x: bounds.x + (x + 1) * bounds.w / 2, y: bounds.y + (y + 1) * bounds.h / 2 })),
  };
}

export function detectShapeFromPen(points, scale = 1) {
  if (!points || points.length < 2 || !Number.isFinite(scale) || scale <= 0 ||
    !points.every((point) => Number.isFinite(point?.x) && Number.isFinite(point?.y))) return null;
  const bounds = getStrokeBounds({ type: "pen", points });
  const openShape = fitArrow(points, bounds, scale) || fitStraightLine(points, scale);
  if (openShape) return openShape;
  if (points.length < 4) return null;
  const rectangle = fitRectangle(points, bounds, scale);
  if (rectangle) return rectangle;
  // The minimum is in screen pixels, so deliberate shapes still work while zoomed in.
  if (Math.min(bounds.w, bounds.h) * scale < 18) return null;

  // Fit in normalized coordinates so narrow ellipses use the same tolerances as round ones.
  const path = normalizePath(points, bounds);
  const first = path[0];
  const last = path.at(-1);
  if (Math.hypot(last.x - first.x, last.y - first.y) > 0.46) return null;

  const { samples, length } = samplePath(path, 64, true);
  const triangle = fitTriangle(samples, length, bounds);
  if (triangle) return triangle;

  // A shape goes around its center once. Allow a little wobble without accepting retraced paths.
  if (!goesAroundOnce(samples, { x: 0, y: 0 })) return null;

  let ellipseError = 0;
  let ellipseOutliers = 0;
  for (const { x, y } of samples) {
    const radialError = Math.abs(Math.hypot(x, y) - 1);
    ellipseError += radialError ** 2;
    if (radialError > 0.23) ellipseOutliers++;
  }

  const ellipseFit = Math.sqrt(ellipseError / samples.length);
  const aspectRatio = Math.min(bounds.w, bounds.h) / Math.max(bounds.w, bounds.h);
  if (length <= 7.6 && ellipseFit < 0.13 && ellipseOutliers <= 4) {
    if (aspectRatio >= 0.86) return { type: "circle", bounds: equalSidedBounds(bounds) };
    return { type: "ellipse", bounds };
  }
  return null;
}

function applyStrokeStyle(ctx, style) {
  ctx.strokeStyle = style.color || "#ffffff";
  ctx.lineWidth = style.width || 2;
  ctx.globalAlpha = style.opacity ?? 1;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (style.dash === "dashed") ctx.setLineDash([12, 6]);
  else if (style.dash === "dotted") ctx.setLineDash([3, 4]);
  else ctx.setLineDash([]);
}

function applyFill(ctx, style) {
  if (style.fillColor && style.fillColor !== "transparent") {
    ctx.fillStyle = style.fillColor;
    ctx.globalAlpha = (style.opacity ?? 1) * 0.5;
    return true;
  }
  return false;
}

function resetCtx(ctx) {
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

export function drawPenStroke(ctx, points, style) {
  if (!points || points.length < 2) return;
  applyStrokeStyle(ctx, style);
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  resetCtx(ctx);
}

export function drawRect(ctx, bounds, style) {
  if (!bounds) return;
  applyStrokeStyle(ctx, style);
  if (applyFill(ctx, style)) {
    ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
    ctx.globalAlpha = style.opacity ?? 1;
  }
  ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
  resetCtx(ctx);
}

export function drawEllipse(ctx, bounds, style) {
  if (!bounds) return;
  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;
  const rx = Math.abs(bounds.w / 2);
  const ry = Math.abs(bounds.h / 2);
  applyStrokeStyle(ctx, style);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  if (applyFill(ctx, style)) ctx.fill();
  ctx.globalAlpha = style.opacity ?? 1;
  ctx.stroke();
  resetCtx(ctx);
}

function drawTriangle(ctx, points, style) {
  if (points?.length !== 3) return;
  const [a, b, c] = points;
  applyStrokeStyle(ctx, style);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.closePath();
  if (applyFill(ctx, style)) ctx.fill();
  ctx.globalAlpha = style.opacity ?? 1;
  ctx.stroke();
  resetCtx(ctx);
}

export function drawLine(ctx, start, end, style) {
  if (!start || !end) return;
  applyStrokeStyle(ctx, style);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  resetCtx(ctx);
}

export function drawArrow(ctx, start, end, style) {
  if (!start || !end) return;
  drawLine(ctx, start, end, style);

  const headLen = Math.max(12, (style.width || 2) * 4);
  const angle = Math.atan2(end.y - start.y, end.x - start.x);

  applyStrokeStyle(ctx, style);
  ctx.beginPath();
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(
    end.x - headLen * Math.cos(angle - Math.PI / 6),
    end.y - headLen * Math.sin(angle - Math.PI / 6)
  );
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(
    end.x - headLen * Math.cos(angle + Math.PI / 6),
    end.y - headLen * Math.sin(angle + Math.PI / 6)
  );
  ctx.stroke();
  resetCtx(ctx);
}

export function stickyLines(stroke, ctx) {
  if (!stroke.text || !stroke.bounds) return [];
  const { w, h } = stroke.bounds;
  const width = Math.max(1, w - 16);
  const limit = Math.max(0, Math.floor((h - 16 - (stroke.votes?.length ? 20 : 0)) / 20));
  ctx.font = `16px ${BOARD_FONTS[stroke.fontFamily] || BOARD_FONTS.sans}`;
  const lines = [];
  for (const paragraph of stroke.text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    if (lines.length >= limit) break;
  }
  return lines.slice(0, limit);
}

export function drawSticky(ctx, stroke) {
  if (!stroke.bounds) return;
  const { x, y, w, h } = stroke.bounds;
  const fill = stroke.style?.fillColor || "#fef08a";
  ctx.fillStyle = fill;
  ctx.globalAlpha = stroke.style?.opacity ?? 1;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(0,0,0,0.15)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  if (stroke.text) {
    ctx.fillStyle = "#1e293b";
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 7, y + 7, Math.max(0, w - 14), Math.max(0, h - 14));
    ctx.clip();
    ctx.textBaseline = "top";
    stickyLines(stroke, ctx).forEach((line, i) => ctx.fillText(line, x + 8, y + 8 + i * 20, Math.max(1, w - 16)));
    ctx.restore();
  }
  const votes = stroke.votes?.length || 0;
  if (votes > 0) {
    ctx.fillStyle = "#5650cc";
    ctx.beginPath();
    ctx.arc(x + w - 12, y + h - 12, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10px Inter, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(String(votes), x + w - 12, y + h - 12);
    ctx.textAlign = "left";
  }
  resetCtx(ctx);
}

const imageCache = new Map();

export function loadBoardImage(src) {
  const cached = imageCache.get(src);
  if (cached) return cached.loaded;
  if (imageCache.size >= 64) imageCache.delete(imageCache.keys().next().value);
  const image = new Image();
  if (!src.startsWith("data:")) image.crossOrigin = "use-credentials";
  const loaded = new Promise((resolve, reject) => {
    let retry = !src.startsWith("data:");
    image.onload = () => resolve(image);
    image.onerror = () => {
      if (retry) {
        retry = false;
        setTimeout(() => { image.src = src; }, 400);
        return;
      }
      if (imageCache.get(src)?.image === image) imageCache.delete(src);
      reject(new Error("Could not load a board image"));
    };
    image.src = src;
  });
  imageCache.set(src, { image, loaded });
  return loaded;
}

export function drawImageStroke(ctx, stroke, images) {
  if (!stroke.bounds || !stroke.src) return;
  const image = images?.get(stroke.src) || imageCache.get(stroke.src)?.image;
  if (!image?.complete || !image.naturalWidth) return;
  ctx.globalAlpha = stroke.style?.opacity ?? 1;
  const { x, y, w, h } = stroke.bounds;
  ctx.drawImage(image, x, y, w, h);
  resetCtx(ctx);
}

function drawText(ctx, stroke, style) {
  if (!stroke.text) return;
  const layout = getTextLayout(stroke, ctx);
  if (!layout) return;
  ctx.fillStyle = style.color || "#ffffff";
  ctx.globalAlpha = style.opacity ?? 1;
  ctx.font = layout.font;
  ctx.textBaseline = "top";
  layout.lines.forEach((line, index) => {
    ctx.fillText(line, layout.x, layout.y + index * layout.lineHeight);
  });
  resetCtx(ctx);
}

export function drawStroke(ctx, stroke, images, paper = PAPER_COLORS.white) {
  const style = {
    color: inkColor(stroke.style?.color, paper),
    width: stroke.style?.width || 2,
    opacity: stroke.style?.opacity ?? 1,
    fillColor: stroke.style?.fillColor,
    dash: stroke.style?.dash,
  };

  switch (stroke.type) {
    case "pen":
      for (const segment of penSegments(stroke)) drawPenStroke(ctx, segment, style);
      break;
    case "rect":
    case "square":
      drawRect(ctx, stroke.bounds, style);
      break;
    case "ellipse":
    case "circle":
      drawEllipse(ctx, stroke.bounds, style);
      break;
    case "triangle":
      drawTriangle(ctx, stroke.points, style);
      break;
    case "line":
      drawLine(ctx, stroke.start, stroke.end, style);
      break;
    case "arrow":
      drawArrow(ctx, stroke.start, stroke.end, style);
      break;
    case "text":
      drawText(ctx, stroke, style);
      break;
    case "sticky":
      drawSticky(ctx, stroke);
      break;
    case "image":
      drawImageStroke(ctx, stroke, images);
      break;
    default:
      break;
  }
}

export function isPointNearStroke(point, stroke, threshold = 10) {
  switch (stroke.type) {
    case "pen":
      return penSegments(stroke).some((segment) => segment.some((end, index) =>
        index > 0 && distToSegment(point, segment[index - 1], end) < threshold));
    case "rect":
    case "square":
      if (!stroke.bounds) return false;
      { const b = stroke.bounds;
      return (
        point.x >= b.x - threshold &&
        point.x <= b.x + b.w + threshold &&
        point.y >= b.y - threshold &&
        point.y <= b.y + b.h + threshold
      ); }
    case "ellipse":
    case "circle":
      if (!stroke.bounds) return false;
      { const eb = stroke.bounds;
      const cx = eb.x + eb.w / 2;
      const cy = eb.y + eb.h / 2;
      const rx = Math.abs(eb.w / 2) + threshold;
      const ry = Math.abs(eb.h / 2) + threshold;
      const dx = point.x - cx;
      const dy = point.y - cy;
      return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1; }
    case "triangle": {
      if (stroke.points?.length !== 3) return false;
      const [a, b, c] = stroke.points;
      const sides = [cross(a, b, point), cross(b, c, point), cross(c, a, point)];
      if (sides.every((side) => side >= 0) || sides.every((side) => side <= 0)) return true;
      return Math.min(distToSegment(point, a, b), distToSegment(point, b, c), distToSegment(point, c, a)) < threshold;
    }
    case "line":
    case "arrow":
      if (!stroke.start || !stroke.end) return false;
      return distToSegment(point, stroke.start, stroke.end) < threshold;
    case "text":
    case "sticky":
    case "image":
      { const sb = getStrokeBounds(stroke);
      if (!sb) return false;
      return (
        point.x >= sb.x - threshold &&
        point.x <= sb.x + sb.w + threshold &&
        point.y >= sb.y - threshold &&
        point.y <= sb.y + sb.h + threshold
      ); }
    default:
      return false;
  }
}

function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
 
// Implemented corner detection heuristics 
