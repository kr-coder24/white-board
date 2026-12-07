import { useCallback, useRef, useState } from "react";
import toast from "react-hot-toast";
import useCanvasStore from "../../store/canvasStore";
import useAuthStore from "../../store/authStore";
import { screenToWorld } from "../../utils/viewportUtils";
import {
  generateStrokeId,
  getStrokeBounds,
  isPointNearStroke,
  offsetStroke,
  detectArrowheadFromPen, detectShapeFromPen, erasePen, sortStrokesByZIndex,
} from "../../utils/drawingUtils";
import { canEditElement, updateElement } from "../../utils/editing";

function boundsBetween(start, end) {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
}

function textBoxBetween(start, end) {
  const bounds = boundsBetween(start, end);
  const { scale } = useCanvasStore.getState().viewport;
  if (Math.hypot(bounds.w, bounds.h) * scale < 8) return null;
  return { ...bounds, w: Math.max(40, bounds.w), h: Math.max(40, bounds.h) };
}

function eraseAtPoint(point, affected) {
  const state = useCanvasStore.getState();
  const radius = 18 / state.viewport.scale;
  for (const stroke of state.strokes) {
    if (!canEditElement(stroke) || !isPointNearStroke(point, stroke, radius)) continue;
    const remaining = stroke.type === "pen" ? erasePen(stroke, point, radius) : { points: [] };
    if (!remaining || remaining.points.length > 10000) continue;
    if (!affected.has(stroke.strokeId)) affected.set(stroke.strokeId, stroke);
    if (remaining.points.length < 2) state.removeStroke(stroke.strokeId);
    else state.updateStroke(stroke.strokeId, remaining);
  }
}

export default function useCanvas(canvasRef, socketEmitters) {
  const {
    tool,
    strokeColor,
    strokeWidth,
    opacity,
    fillColor,
    fontFamily,
    strokeStyle,
    smartShapeEnabled,
    workshopMode,
    selectedStrokeId,
    addStroke,
    updateStroke,
    setActiveStroke,
    pushUndo,
    setSelectedStrokeId,
  } = useCanvasStore();

  const user = useAuthStore((s) => s.user);

  const isDrawing = useRef(false);
  const currentStroke = useRef(null);
  const dragRef = useRef(null);
  const erasedRef = useRef(new Map());
  const fileInputRef = useRef(null);
  const [textInput, setTextInput] = useState(null);
  const [stickyEditId, setStickyEditId] = useState(null);

  const getWorldPoint = useCallback(
    (e) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const vp = useCanvasStore.getState().viewport;
      return screenToWorld(e.clientX - rect.left, e.clientY - rect.top, vp);
    },
    [canvasRef]
  );

  const finishStroke = useCallback(
    (stroke) => {
      if (!useCanvasStore.getState().canEdit) return;
      stroke.userId = user?.id;
      stroke.userName = user?.name;
      stroke.zIndex = stroke.zIndex ?? Date.now();
      addStroke(stroke);
      pushUndo({ type: "add", strokeId: stroke.strokeId, stroke });
      socketEmitters?.emitStrokeEnd?.({
        strokeId: stroke.strokeId,
        finalStroke: stroke,
      });
    },
    [addStroke, pushUndo, socketEmitters, user]
  );

  const handleMouseDown = useCallback(
    (e) => {
      if (e.button !== 0 || !useCanvasStore.getState().canEdit) return;
      const point = getWorldPoint(e);

      switch (tool) {
        case "pen":
        case "rect":
        case "ellipse":
        case "line":
        case "arrow": {
          isDrawing.current = true;
          const strokeId = generateStrokeId();
          const style = {
            color: strokeColor,
            width: strokeWidth,
            opacity,
            fillColor,
            dash: strokeStyle,
          };
          currentStroke.current = {
            strokeId,
            type: tool,
            style,
            points: tool === "pen" ? [point] : [],
            start: tool !== "pen" ? point : undefined,
            bounds:
              tool === "rect" || tool === "ellipse"
                ? { x: point.x, y: point.y, w: 0, h: 0 }
                : undefined,
            end: tool === "line" || tool === "arrow" ? point : undefined,
          };
          setActiveStroke(currentStroke.current);
          socketEmitters?.emitStrokeStart?.({ strokeId, type: tool, style, point });
          break;
        }
        case "sticky": {
          isDrawing.current = true;
          const strokeId = generateStrokeId();
          currentStroke.current = {
            strokeId,
            type: "sticky",
            start: point,
            text: "Sticky note",
            votes: [],
            fontFamily,
            style: { fillColor: fillColor === "transparent" ? "#ffe59c" : fillColor, opacity: 1, color: "#222333", width: 1 },
            bounds: { x: point.x, y: point.y, w: 0, h: 0 },
          };
          setActiveStroke(currentStroke.current);
          break;
        }
        case "image": {
          fileInputRef.current?.click();
          break;
        }
        case "text": {
          isDrawing.current = true;
          currentStroke.current = { type: "text", start: point };
          break;
        }
        case "eraser": {
          isDrawing.current = true;
          currentStroke.current = { type: "eraser" };
          // Erase at initial click point
          erasedRef.current.clear();
          eraseAtPoint(point, erasedRef.current);
          break;
        }
        case "select": {
          const { strokes, viewport } = useCanvasStore.getState();
          const threshold = 12 / viewport.scale;
          const selected = strokes.find((stroke) => stroke.strokeId === selectedStrokeId);
          const bounds = (selected?.bounds || selected?.type === "triangle") ? getStrokeBounds(selected) : null;
          const resize = Boolean(bounds && canEditElement(selected) && Math.hypot(point.x - bounds.x - bounds.w, point.y - bounds.y - bounds.h) <= threshold);
          const hit = resize ? selected : sortStrokesByZIndex(strokes).reverse().find((stroke) => isPointNearStroke(point, stroke, threshold));
          setSelectedStrokeId(canEditElement(hit) ? hit.strokeId : null);
          if (canEditElement(hit)) dragRef.current = { strokeId: hit.strokeId, start: point, original: hit, resizeFrom: resize ? bounds : null, updates: null };
          break;
        }
        default:
          break;
      }
    },
    [
      tool, strokeColor, strokeWidth, opacity, fillColor, strokeStyle, fontFamily,
      getWorldPoint, setActiveStroke, setSelectedStrokeId, socketEmitters, selectedStrokeId,
    ]
  );

  const handleMouseMove = useCallback(
    (e) => {
      const point = getWorldPoint(e);

      if (dragRef.current) {
        const { strokeId, start, original, resizeFrom } = dragRef.current;
        const dx = point.x - start.x;
        const dy = point.y - start.y;
        let updates;
        if (resizeFrom) {
          const { x, y, w: oldWidth, h: oldHeight } = resizeFrom;
          const equalSides = original.type === "circle" || original.type === "square";
          const widthChange = equalSides && Math.abs(dy) > Math.abs(dx) ? dy : dx;
          const minimum = original.type === "text" ? 40 : 4;
          const w = Math.max(minimum, oldWidth + widthChange);
          let h = Math.max(minimum, oldHeight + dy);
          if (equalSides) h = w;
          else if (e.shiftKey || original.type === "image") h = Math.max(4, w * oldHeight / Math.max(1, oldWidth));
          updates = original.type === "triangle"
            ? { points: original.points.map((p) => ({ x: x + (p.x - x) * w / oldWidth, y: y + (p.y - y) * h / oldHeight })) }
            : { bounds: { x, y, w, h } };
        } else {
          const moved = offsetStroke(original, dx, dy);
          updates = Object.fromEntries(["points", "bounds", "start", "end", "position"]
            .filter((key) => moved[key] && (key !== "points" || ["pen", "triangle"].includes(original.type)))
            .map((key) => [key, moved[key]]));
        }
        dragRef.current.updates = updates;
        updateStroke(strokeId, updates);
        return;
      }

      if (!isDrawing.current || !currentStroke.current) return;
      const stroke = currentStroke.current;

      switch (stroke.type) {
        case "pen":
          if (stroke.points.length >= 10000) return;
          stroke.points.push(point);
          socketEmitters?.emitStrokeMove?.({ strokeId: stroke.strokeId, point });
          break;
        case "sticky":
          stroke.bounds = boundsBetween(stroke.start, point);
          break;
        case "text":
          stroke.bounds = textBoxBetween(stroke.start, point);
          break;
        case "rect":
        case "ellipse":
          stroke.bounds = boundsBetween(stroke.start, point);
          if (e.shiftKey) {
            const size = Math.max(stroke.bounds.w, stroke.bounds.h);
            stroke.bounds.w = size;
            stroke.bounds.h = size;
          }
          socketEmitters?.emitStrokeMove?.({ strokeId: stroke.strokeId, point, bounds: stroke.bounds });
          break;
        case "line":
        case "arrow":
          stroke.end = point;
          if (e.shiftKey && stroke.start) {
            const dx = point.x - stroke.start.x;
            const dy = point.y - stroke.start.y;
            const angle = Math.atan2(dy, dx);
            const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
            const dist = Math.hypot(dx, dy);
            stroke.end = {
              x: stroke.start.x + Math.cos(snapped) * dist,
              y: stroke.start.y + Math.sin(snapped) * dist,
            };
          }
          socketEmitters?.emitStrokeMove?.({ strokeId: stroke.strokeId, point, end: stroke.end });
          break;
        case "eraser":
          eraseAtPoint(point, erasedRef.current);
          return; // Don't call setActiveStroke for eraser
      }
      setActiveStroke({ ...stroke });
    },
    [getWorldPoint, setActiveStroke, socketEmitters, updateStroke]
  );

  const handleMouseUp = useCallback((event) => {
    if (dragRef.current) {
      const { original, updates } = dragRef.current;
      if (updates) updateElement(original, updates, socketEmitters.emitStrokeUpdate);
      dragRef.current = null;
      return;
    }

    if (!isDrawing.current || !currentStroke.current) return;
    isDrawing.current = false;
    let stroke = currentStroke.current;

    if (stroke.type === "text") {
      const point = getWorldPoint(event);
      const bounds = textBoxBetween(stroke.start, point);
      const { strokes, viewport } = useCanvasStore.getState();
      const hit = bounds ? null : sortStrokesByZIndex(strokes).reverse().find(
        (item) => item.type === "text" && isPointNearStroke(point, item, 5 / viewport.scale)
      );
      if (canEditElement(hit)) setTextInput(hit);
      else setTextInput(bounds ? { bounds } : { position: stroke.start });
      currentStroke.current = null;
      setActiveStroke(null);
      return;
    }

    // Eraser: just stop erasing, no stroke to finish
    if (stroke.type === "eraser") {
      const state = useCanvasStore.getState();
      const current = new Map(state.strokes.map((element) => [element.strokeId, element]));
      const actions = [];
      for (const [strokeId, original] of erasedRef.current) {
        const element = current.get(strokeId);
        if (element) {
          const before = { points: original.points, breaks: original.breaks || [] };
          const after = { points: element.points, breaks: element.breaks || [] };
          actions.push({ type: "update", strokeId, before, after });
          socketEmitters.emitStrokeUpdate(strokeId, after);
        } else {
          actions.push({ type: "delete", strokeId, stroke: original });
          socketEmitters.emitStrokeDelete(strokeId);
        }
      }
      if (actions.length) pushUndo({ actions });
      erasedRef.current.clear();
      currentStroke.current = null;
      return;
    }

    if (stroke.type === "pen") {
      const end = getWorldPoint(event);
      const last = stroke.points.at(-1);
      if (stroke.points.length < 10000 && (end.x !== last.x || end.y !== last.y)) {
        stroke.points.push(end);
      }
      if (smartShapeEnabled) {
        const { strokes, undoStack, viewport } = useCanvasStore.getState();
        const previous = undoStack.at(-1);
        const shaft = previous?.type === "add" ? strokes.find((element) => element.strokeId === previous.strokeId) : null;
        const arrow = detectArrowheadFromPen(stroke.points, shaft, viewport.scale);
        if (arrow && canEditElement(shaft)) {
          updateElement(shaft, arrow, socketEmitters.emitStrokeUpdate);
          socketEmitters.emitStrokeCancel(stroke.strokeId);
          currentStroke.current = null;
          setActiveStroke(null);
          return;
        }
        const detected = detectShapeFromPen(stroke.points, viewport.scale);
        if (detected) stroke = { ...stroke, points: undefined, start: undefined, end: undefined, ...detected };
      }
    }

    if (stroke.type === "sticky") {
      if (stroke.bounds?.w > 20 && stroke.bounds?.h > 20) {
        stroke.text = "";
        finishStroke(stroke);
        // Immediately open text editing for the new sticky
        setStickyEditId(stroke.strokeId);
      }
      currentStroke.current = null;
      setActiveStroke(null);
      return;
    }

    const hasContent =
      (["pen", "triangle"].includes(stroke.type) && stroke.points?.length > 1) ||
      (["rect", "square", "ellipse", "circle"].includes(stroke.type) && stroke.bounds?.w > 1) ||
      ((stroke.type === "line" || stroke.type === "arrow") && stroke.end);

    if (hasContent) finishStroke(stroke);
    else socketEmitters.emitStrokeCancel(stroke.strokeId);
    currentStroke.current = null;
    setActiveStroke(null);
  }, [finishStroke, getWorldPoint, setActiveStroke, smartShapeEnabled, socketEmitters, pushUndo]);

  const cancelPointer = useCallback(() => {
    const state = useCanvasStore.getState();
    if (state.canEdit && dragRef.current) state.addStroke(dragRef.current.original);
    if (state.canEdit) for (const stroke of erasedRef.current.values()) state.addStroke(stroke);
    if (currentStroke.current?.strokeId) socketEmitters.emitStrokeCancel(currentStroke.current.strokeId);
    erasedRef.current.clear();
    dragRef.current = null;
    currentStroke.current = null;
    isDrawing.current = false;
    setActiveStroke(null);
  }, [setActiveStroke, socketEmitters]);

  const handleImageFile = useCallback(
    (file, position) => {
      const boardId = useCanvasStore.getState().boardId;
      if (!file || !useCanvasStore.getState().canEdit) return;
      if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)) {
        toast.error("Choose a PNG, JPEG, WebP, GIF or AVIF image");
        return;
      }
      if (file.size > 2000000) {
        toast.error("Image must be under 2MB");
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => {
        toast.error("Failed to read image");
      };
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          if (useCanvasStore.getState().boardId !== boardId || !useCanvasStore.getState().canEdit) return;
          if (img.naturalWidth * img.naturalHeight > 20_000_000) return toast.error("Image dimensions are too large");
          const strokeId = generateStrokeId();
          const vp = useCanvasStore.getState().viewport;
          // Use natural aspect ratio, max 300px wide
          const maxW = 300;
          const ratio = img.naturalHeight / img.naturalWidth;
          const w = Math.min(img.naturalWidth, maxW);
          const h = w * ratio;
          const stroke = {
            strokeId,
            type: "image",
            src: reader.result,
            bounds: {
              x: position?.x ?? (-vp.offsetX + 100) / vp.scale,
              y: position?.y ?? (-vp.offsetY + 100) / vp.scale,
              w,
              h,
            },
            style: { opacity: 1 },
          };
          finishStroke(stroke);
        };
        img.onerror = () => toast.error("Failed to load image");
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    },
    [finishStroke]
  );

  const handleTextSubmit = useCallback(
    (text) => {
      if (!text.trim() || !textInput) return;
      if (textInput.strokeId) {
        const stroke = useCanvasStore.getState().strokes.find((element) => element.strokeId === textInput.strokeId);
        if (stroke && stroke.text !== text) updateElement(stroke, { text }, socketEmitters.emitStrokeUpdate);
        setTextInput(null);
        return;
      }
      const stroke = {
        strokeId: generateStrokeId(),
        type: "text",
        text,
        ...(textInput.bounds ? { bounds: textInput.bounds } : { position: textInput.position }),
        fontSize: 16,
        fontFamily,
        style: { color: strokeColor, width: strokeWidth, opacity, fillColor, dash: strokeStyle },
      };
      finishStroke(stroke);
      setTextInput(null);
    },
    [textInput, strokeColor, strokeWidth, opacity, fillColor, strokeStyle, fontFamily, finishStroke, socketEmitters]
  );

  const handleStickyClick = useCallback(
    (point) => {
      if (!workshopMode) return false;
      const hit = useCanvasStore.getState().strokes.find(
        (s) => s.type === "sticky" && isPointNearStroke(point, s, 5)
      );
      if (hit) socketEmitters?.emitVoteSticky?.(hit.strokeId);
      return Boolean(hit);
    },
    [workshopMode, socketEmitters]
  );

  return {
    isDrawing,
    textInput,
    setTextInput,
    stickyEditId,
    setStickyEditId,
    fileInputRef,
    getWorldPoint,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleTextSubmit,
    handleImageFile,
    cancelPointer,
    handleStickyClick,
  };
}
 
// Sticky note editing overlay support 
 
// Added strict file type checking 
 
// Gradual point removal logic for eraser 
