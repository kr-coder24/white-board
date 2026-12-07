import { getStrokeBounds, sortStrokesByZIndex } from "./drawingUtils";

const LEAF_SIZE = 12;
const intersects = (a, b) => a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;

function buildTree(entries) {
  if (!entries.length) return null;
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const { bounds } of entries) {
    box.left = Math.min(box.left, bounds.left);
    box.top = Math.min(box.top, bounds.top);
    box.right = Math.max(box.right, bounds.right);
    box.bottom = Math.max(box.bottom, bounds.bottom);
  }
  if (entries.length <= LEAF_SIZE) return { box, entries };

  const axis = box.right - box.left >= box.bottom - box.top ? "x" : "y";
  entries.sort((a, b) => a.center[axis] - b.center[axis]);
  const middle = Math.floor(entries.length / 2);
  return { box, children: [buildTree(entries.slice(0, middle)), buildTree(entries.slice(middle))] };
}

function collect(node, viewport, matches) {
  if (!node || !intersects(node.box, viewport)) return;
  if (node.entries) {
    for (const item of node.entries) if (intersects(item.bounds, viewport)) matches.push(item);
  } else {
    for (const child of node.children) collect(child, viewport, matches);
  }
}

export function createStrokeIndex(strokes) {
  const entries = [];
  const fallback = [];
  sortStrokesByZIndex(strokes).forEach((stroke, order) => {
    const bounds = getStrokeBounds(stroke);
    if (!bounds || ![bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite)) {
      fallback.push({ stroke, order });
      return;
    }
    const { x, y, w, h } = bounds;
    const margin = Math.max(40, (stroke.style?.width || 0) * 5);
    entries.push({ stroke, order, center: { x: x + w / 2, y: y + h / 2 }, bounds: {
      left: x - margin, top: y - margin, right: x + w + margin, bottom: y + h + margin,
    } });
  });
  const tree = buildTree(entries);
  return (viewport) => {
    const matches = [...fallback];
    collect(tree, viewport, matches);
    return matches.sort((a, b) => a.order - b.order).map(({ stroke }) => stroke);
  };
}
