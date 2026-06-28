import { useCallback, useRef, useState } from "react";
import toast from "react-hot-toast";
import useCanvasStore from "../../store/canvasStore";
import useAuthStore from "../../store/authStore";
import { screenToWorld } from "../../utils/viewportUtils";
import {
  generateStrokeId,
  isPointNearStroke,
  offsetStroke,
  detectShapeFromPen,
} from "../../utils/drawingUtils";

function isOwnStroke(stroke, userId) {
  if (!userId) return false;
  if (!stroke.userId) return true;
  return String(stroke.userId) === String(userId);
}

function eraseAtPoint(point, userId, removeStroke, updateStroke, pushUndo, socketEmitters) {
  const strokes = useCanvasStore.getState().strokes;
  const eraserRadius = 18;
  for (const s of strokes) {
    if (!isOwnStroke(s, userId)) continue;
    if (!isPointNearStroke(point, s, eraserRadius)) continue;

    if (s.type === "pen" && s.points && s.points.length > 2) {
      // Gradual erase: remove points near the eraser
      const remaining = s.points.filter(
        (p) => Math.hypot(p.x - point.x, p.y - point.y) > eraserRadius
      );
      if (remaining.length < 2) {
        // Too few points left — delete the whole stroke
        removeStroke(s.strokeId);
        pushUndo({ type: "delete", strokeId: s.strokeId, stroke: s });
        socketEmitters?.emitStrokeDelete?.(s.strokeId);
      } else {
        updateStroke(s.strokeId, { points: remaining });
        socketEmitters?.emitStrokeUpdate?.(s.strokeId, { points: remaining });
      }
    } else {
      // Non-pen shapes: delete whole shape
      removeStroke(s.strokeId);
      pushUndo({ type: "delete", strokeId: s.strokeId, stroke: s });
      socketEmitters?.emitStrokeDelete?.(s.strokeId);
    }
    break; // Only erase one stroke per move tick
  }
}

export default function useCanvas(canvasRef, socketEmitters) {
  const {
    tool,
    strokeColor,
    strokeWidth,
    opacity,
    fillColor,
    strokeStyle,
    smartShapeEnabled,
    workshopMode,
    selectedStrokeId,
    addStroke,
    removeStroke,
    updateStroke,
    setActiveStroke,
    pushUndo,
    setSelectedStrokeId,
  } = useCanvasStore();

  const user = useAuthStore((s) => s.user);

  const isDrawing = useRef(false);
  const currentStroke = useRef(null);
  const dragRef = useRef(null);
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
      if (e.button !== 0) return;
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
            style: { fillColor: "#fef08a", opacity: 1, color: "#1e293b", width: 1 },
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
          setTextInput({ x: point.x, y: point.y, visible: true });
          break;
        }
        case "eraser": {
          isDrawing.current = true;
          currentStroke.current = { type: "eraser" };
          // Erase at initial click point
          eraseAtPoint(point, user?.id, removeStroke, updateStroke, pushUndo, socketEmitters);
          break;
        }
        case "select": {
          const strokes = useCanvasStore.getState().strokes;
          const hit = strokes.find((s) => isPointNearStroke(point, s, 15));
          if (hit && isOwnStroke(hit, user?.id)) {
            if (hit.strokeId === selectedStrokeId) {
              dragRef.current = {
                strokeId: hit.strokeId,
                start: point,
                original: JSON.parse(JSON.stringify(hit)),
              };
            } else {
              setSelectedStrokeId(hit.strokeId);
            }
          } else {
            setSelectedStrokeId(null);
          }
          break;
        }
        default:
          break;
      }
    },
    [
      tool, strokeColor, strokeWidth, opacity, fillColor, strokeStyle,
      getWorldPoint, setActiveStroke, removeStroke, pushUndo,
      setSelectedStrokeId, socketEmitters, user, selectedStrokeId,
    ]
  );

  const handleMouseMove = useCallback(
    (e) => {
      const point = getWorldPoint(e);

      if (dragRef.current) {
        const { strokeId, start, original } = dragRef.current;
        const dx = point.x - start.x;
        const dy = point.y - start.y;
        const moved = offsetStroke(original, dx, dy);
        updateStroke(strokeId, moved);
        return;
      }

      if (!isDrawing.current || !currentStroke.current) return;
      const stroke = currentStroke.current;

      switch (stroke.type) {
        case "pen":
          stroke.points.push(point);
          socketEmitters?.emitStrokeMove?.({ strokeId: stroke.strokeId, point });
          break;
        case "sticky":
          stroke.bounds = {
            x: Math.min(stroke.start.x, point.x),
            y: Math.min(stroke.start.y, point.y),
            w: Math.abs(point.x - stroke.start.x),
            h: Math.abs(point.y - stroke.start.y),
          };
          break;
        case "rect":
        case "ellipse":
          stroke.bounds = {
            x: Math.min(stroke.start.x, point.x),
            y: Math.min(stroke.start.y, point.y),
            w: Math.abs(point.x - stroke.start.x),
            h: Math.abs(point.y - stroke.start.y),
          };
          if (e.shiftKey) {
            const size = Math.max(stroke.bounds.w, stroke.bounds.h);
            stroke.bounds.w = size;
            stroke.bounds.h = size;
          }
          socketEmitters?.emitStrokeMove?.({ strokeId: stroke.strokeId, bounds: stroke.bounds });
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
          socketEmitters?.emitStrokeMove?.({ strokeId: stroke.strokeId, end: stroke.end });
          break;
        case "eraser":
          eraseAtPoint(point, user?.id, removeStroke, updateStroke, pushUndo, socketEmitters);
          return; // Don't call setActiveStroke for eraser
      }
      setActiveStroke({ ...stroke });
    },
    [getWorldPoint, setActiveStroke, socketEmitters, updateStroke, removeStroke, pushUndo, user]
  );

  const handleMouseUp = useCallback(() => {
    if (dragRef.current) {
      const { strokeId } = dragRef.current;
      const stroke = useCanvasStore.getState().strokes.find((s) => s.strokeId === strokeId);
      if (stroke) {
        socketEmitters?.emitStrokeUpdate?.(strokeId, stroke);
      }
      dragRef.current = null;
      return;
    }

    if (!isDrawing.current || !currentStroke.current) return;
    isDrawing.current = false;
    let stroke = currentStroke.current;

    // Eraser: just stop erasing, no stroke to finish
    if (stroke.type === "eraser") {
      currentStroke.current = null;
      return;
    }

    if (stroke.type === "pen" && smartShapeEnabled) {
      const detected = detectShapeFromPen(stroke.points);
      if (detected) {
        stroke = {
          ...stroke,
          type: detected.type,
          bounds: detected.bounds,
          points: undefined,
          start: undefined,
          end: undefined,
          style: stroke.style,
        };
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
      (stroke.type === "pen" && stroke.points?.length > 1) ||
      ((stroke.type === "rect" || stroke.type === "ellipse") && stroke.bounds?.w > 1) ||
      ((stroke.type === "line" || stroke.type === "arrow") && stroke.end);

    if (hasContent) finishStroke(stroke);
    currentStroke.current = null;
    setActiveStroke(null);
  }, [finishStroke, setActiveStroke, smartShapeEnabled, socketEmitters]);

  const handleImageFile = useCallback(
    (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        toast.error("Please select an image file");
        e.target.value = "";
        return;
      }
      if (file.size > 2000000) {
        toast.error("Image must be under 2MB");
        e.target.value = "";
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => {
        toast.error("Failed to read image");
        e.target.value = "";
      };
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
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
              x: (-vp.offsetX + 100) / vp.scale,
              y: (-vp.offsetY + 100) / vp.scale,
              w,
              h,
            },
            style: { opacity: 1 },
          };
          finishStroke(stroke);
          toast.success("Image added");
        };
        img.onerror = () => toast.error("Failed to load image");
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
      e.target.value = "";
    },
    [finishStroke]
  );

  const handleTextSubmit = useCallback(
    (text) => {
      if (!text.trim() || !textInput) return;
      const strokeId = generateStrokeId();
      const stroke = {
        strokeId,
        type: "text",
        text,
        userId: user?.id,
        userName: user?.name,
        position: { x: textInput.x, y: textInput.y },
        fontSize: 16,
        style: { color: strokeColor, width: strokeWidth, opacity, fillColor, dash: strokeStyle },
      };
      finishStroke(stroke);
      setTextInput(null);
    },
    [textInput, strokeColor, strokeWidth, opacity, fillColor, strokeStyle, finishStroke, user]
  );

  const handleStickyClick = useCallback(
    (point) => {
      if (!workshopMode) return;
      const hit = useCanvasStore.getState().strokes.find(
        (s) => s.type === "sticky" && isPointNearStroke(point, s, 5)
      );
      if (hit) socketEmitters?.emitVoteSticky?.(hit.strokeId);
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
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleTextSubmit,
    handleImageFile,
    handleStickyClick,
  };
}
 
// Sticky note editing overlay support 
 
// Added strict file type checking 
 
// Gradual point removal logic for eraser 
