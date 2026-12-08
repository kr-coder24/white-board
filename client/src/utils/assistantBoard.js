import useAuthStore from "../store/authStore";
import useCanvasStore from "../store/canvasStore";
import { generateStrokeId, getStrokeBounds, getTextLayout } from "./drawingUtils";
import { clampScale, screenToWorld } from "./viewportUtils";

export function rasterizeIllustration(scene) {
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 650;
  const ctx = canvas.getContext("2d");
  ctx.scale(canvas.width / 1000, canvas.height / 1000);
  ctx.fillStyle = scene.background;
  ctx.fillRect(0, 0, 1000, 1000);
  for (const { shape, color, x, y, w, h, x2, y2 } of scene.elements) {
    ctx.fillStyle = color;
    if (shape === "rect") ctx.fillRect(x, y, w, h);
    else {
      ctx.beginPath();
      if (shape === "ellipse") {
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (shape === "triangle") {
        ctx.moveTo(x + w / 2, y);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x, y + h);
        ctx.fill();
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, w);
        ctx.lineCap = "round";
        ctx.moveTo(x, y);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
  }
  return canvas.toDataURL("image/png");
}

export function assistantNote(text) {
  const width = 380;
  const node = { type: "text", text, fontSize: 17, fontFamily: "sans", style: { color: "auto" },
    bounds: { x: 0, y: 0, w: width, h: 4000 } };
  const measurement = getTextLayout(node, document.createElement("canvas").getContext("2d"));
  const height = Math.max(50, (measurement?.lines.length || 1) * (measurement?.lineHeight || 22) + 22);
  node.bounds.h = height;
  return { width, height, elements: [node] };
}

export function insertAssistantElements(boardId, layout, emitStrokeEnd) {
  const state = useCanvasStore.getState();
  const canvas = document.getElementById("drawing-canvas");
  if (!state.canEdit || state.boardId !== boardId || !canvas || !layout) return false;
  const user = useAuthStore.getState().user;
  const { width, height } = canvas.getBoundingClientRect();
  const center = screenToWorld(width / 2, height / 2, state.viewport);
  let left = center.x - layout.width / 2;
  const top = center.y - layout.height / 2;
  const boxes = state.strokes.map((stroke) => getStrokeBounds(stroke)).filter(Boolean);
  const overlaps = boxes.some((box) => box.x < left + layout.width + 20 && box.x + box.w > left - 20 &&
    box.y < top + layout.height + 20 && box.y + box.h > top - 20);
  if (overlaps) left = boxes.reduce((right, box) => Math.max(right, box.x + box.w + 48), left);
  const position = ({ x, y }) => ({ x: x + left, y: y + top });
  const zIndex = Math.min(Number.MAX_SAFE_INTEGER - layout.elements.length,
    state.strokes.reduce((highest, stroke) => Math.max(highest, stroke.zIndex || 0), Date.now()));
  const strokes = layout.elements.map((element, index) => ({
    ...element, strokeId: generateStrokeId(), zIndex: zIndex + index + 1, userId: user?.id, userName: user?.name,
    ...(element.start ? { start: position(element.start), end: position(element.end) } :
      { bounds: { ...element.bounds, ...position(element.bounds) } }),
  }));
  state.setStrokes([...state.strokes, ...strokes]);
  state.pushUndo({ actions: strokes.map((stroke) => ({ type: "add", strokeId: stroke.strokeId, stroke })) });
  for (const stroke of strokes) emitStrokeEnd({ strokeId: stroke.strokeId, finalStroke: stroke });
  const scale = clampScale(Math.min(state.viewport.scale, (width - 48) / layout.width, (height - 135) / layout.height));
  state.setFollowUserId(null);
  state.setWorkshopMode(false);
  state.setTool("select");
  state.setViewport({ scale, offsetX: width / 2 - (left + layout.width / 2) * scale,
    offsetY: height / 2 - (top + layout.height / 2) * scale });
  return true;
}
