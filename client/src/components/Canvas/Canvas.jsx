import { useRef, useEffect, useCallback, useState } from "react";
import useCanvasStore from "../../store/canvasStore";
import useThemeStore from "../../store/themeStore";
import useViewport from "./useViewport";
import useCanvas from "./useCanvas";
import { drawStroke, sortStrokesByZIndex, isPointNearStroke } from "../../utils/drawingUtils";
import UserCursors from "../UserCursors/UserCursors";
import RemoteDrawingLabels from "../UserCursors/RemoteDrawingLabels";

export default function Canvas({ socketEmitters, onShowShortcuts }) {
  const canvasRef = useRef(null);
  const animFrameRef = useRef(null);
  const cursorThrottleRef = useRef(0);
  const [spaceDown, setSpaceDown] = useState(false);
  const [isPanningUi, setIsPanningUi] = useState(false);

  const {
    tool,
    viewport,
    strokes,
    activeStroke,
    remoteStrokes,
    selectedStrokeId,
    canEdit,
    showGrid,
  } = useCanvasStore();

  const theme = useThemeStore((s) => s.theme);

  const {
    isPanning,
    spacePressed,
    startPan,
    movePan,
    endPan,
    handleWheel,
    setSpacePressed,
  } = useViewport(canvasRef);

  const {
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
  } = useCanvas(canvasRef, socketEmitters);

  // ─── Resize canvas to fill window ───
  useEffect(() => {
    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  // ─── Render loop ───
  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;

    // Clear
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Background
    const canvasBg =
      getComputedStyle(document.documentElement)
        .getPropertyValue("--color-canvas-bg")
        .trim() || "#0f0f12";
    ctx.fillStyle = canvasBg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Apply viewport transform
    ctx.setTransform(
      viewport.scale * dpr,
      0,
      0,
      viewport.scale * dpr,
      viewport.offsetX * dpr,
      viewport.offsetY * dpr
    );

    // Draw grid dots
    if (showGrid) {
      drawGrid(ctx, viewport, canvas.width / dpr, canvas.height / dpr);
    }

    // Draw all committed strokes
    sortStrokesByZIndex(strokes).forEach((stroke) => {
      drawStroke(ctx, stroke);

      // Draw selection indicator
      if (stroke.strokeId === selectedStrokeId) {
        drawSelectionBox(ctx, stroke);
      }
    });

    // Draw remote in-progress strokes
    Object.values(remoteStrokes).forEach((stroke) => {
      drawStroke(ctx, stroke);
    });

    // Draw local active stroke
    if (activeStroke) {
      drawStroke(ctx, activeStroke);
    }

    animFrameRef.current = requestAnimationFrame(render);
  }, [viewport, strokes, activeStroke, remoteStrokes, selectedStrokeId, theme, showGrid]);

  useEffect(() => {
    animFrameRef.current = requestAnimationFrame(render);
    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [render]);

  // ─── Keyboard shortcuts ───
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Don't intercept when typing in inputs
      if (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "TEXTAREA" ||
        e.target.isContentEditable
      )
        return;

      if (e.code === "Space") {
        e.preventDefault();
        setSpacePressed(true);
        setSpaceDown(true);
      }

      // Tool shortcuts
      const shortcuts = {
        KeyV: "select",
        KeyP: "pen",
        KeyR: "rect",
        KeyO: "ellipse",
        KeyL: "line",
        KeyA: "arrow",
        KeyN: "sticky",
        KeyI: "image",
        KeyT: "text",
        KeyE: "eraser",
        KeyH: "hand",
      };
      if (!e.ctrlKey && !e.metaKey && shortcuts[e.code]) {
        useCanvasStore.getState().setTool(shortcuts[e.code]);
      }

      if (e.key === "?" && !e.ctrlKey && !e.metaKey) {
        onShowShortcuts?.();
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        useCanvasStore.getState().resetViewport();
      }

      // Delete selected stroke
      if (
        (e.code === "Delete" || e.code === "Backspace") &&
        selectedStrokeId
      ) {
        const stroke = strokes.find(
          (s) => s.strokeId === selectedStrokeId
        );
        if (stroke) {
          useCanvasStore.getState().removeStroke(selectedStrokeId);
          useCanvasStore
            .getState()
            .pushUndo({ type: "delete", strokeId: selectedStrokeId, stroke });
          socketEmitters?.emitStrokeDelete?.(selectedStrokeId);
          useCanvasStore.getState().setSelectedStrokeId(null);
        }
      }
    };

    const handleKeyUp = (e) => {
      if (e.code === "Space") {
        setSpacePressed(false);
        setSpaceDown(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [selectedStrokeId, strokes, socketEmitters, setSpacePressed, onShowShortcuts]);

  // ─── Mouse handlers with pan priority ───
  const onMouseDown = useCallback(
    (e) => {
      if (!canEdit && tool !== "hand" && tool !== "select") return;

      // Middle click or space+left click → pan
      if (
        e.button === 1 ||
        (e.button === 0 && (spacePressed.current || spaceDown || tool === "hand"))
      ) {
        startPan(e);
        setIsPanningUi(true);
        return;
      }

      handleMouseDown(e);
      if (useCanvasStore.getState().workshopMode) {
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect) {
          const vp = useCanvasStore.getState().viewport;
          const wx = (e.clientX - rect.left - vp.offsetX) / vp.scale;
          const wy = (e.clientY - rect.top - vp.offsetY) / vp.scale;
          handleStickyClick({ x: wx, y: wy });
        }
      }
    },
    [tool, canEdit, spacePressed, spaceDown, startPan, handleMouseDown, handleStickyClick]
  );

  const onMouseMove = useCallback(
    (e) => {
      if (isPanning.current) {
        movePan(e);
        return;
      }

      handleMouseMove(e);

      // Emit cursor position (throttled)
      const now = Date.now();
      if (now - cursorThrottleRef.current > 30) {
        cursorThrottleRef.current = now;
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect) {
          const vp = useCanvasStore.getState().viewport;
          socketEmitters?.emitCursorMove?.({
            x: (e.clientX - rect.left - vp.offsetX) / vp.scale,
            y: (e.clientY - rect.top - vp.offsetY) / vp.scale,
          });
        }
      }
    },
    [isPanning, movePan, handleMouseMove, socketEmitters]
  );

  const onMouseUp = useCallback(
    (e) => {
      if (isPanning.current) {
        endPan();
        setIsPanningUi(false);
        return;
      }
      handleMouseUp(e);
    },
    [isPanning, endPan, handleMouseUp]
  );

  // ─── Double-click for sticky note editing ───
  const onDoubleClick = useCallback(
    (e) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vp = useCanvasStore.getState().viewport;
      const wx = (e.clientX - rect.left - vp.offsetX) / vp.scale;
      const wy = (e.clientY - rect.top - vp.offsetY) / vp.scale;
      const point = { x: wx, y: wy };
      const strokes = useCanvasStore.getState().strokes;
      const hit = strokes.find(
        (s) => s.type === "sticky" && isPointNearStroke(point, s, 5)
      );
      if (hit) {
        setStickyEditId(hit.strokeId);
      }
    },
    [setStickyEditId]
  );

  // ─── Cursor style ───
  const getCursorClass = () => {
    if (isPanningUi || spaceDown || tool === "hand")
      return isPanningUi ? "cursor-grabbing" : "cursor-grab";
    if (tool === "eraser") return "cursor-eraser";
    if (tool === "text") return "cursor-text";
    if (tool === "select") return "cursor-default";
    return "cursor-crosshair";
  };

  return (
    <div className="relative w-full h-full" id="canvas-container">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImageFile}
      />
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 ${getCursorClass()}`}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
        onDoubleClick={onDoubleClick}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        id="drawing-canvas"
      />

      {/* Text input overlay */}
      {textInput?.visible && (
        <TextInputOverlay
          x={textInput.x}
          y={textInput.y}
          viewport={viewport}
          onSubmit={handleTextSubmit}
          onCancel={() => setTextInput(null)}
        />
      )}

      {/* Remote collaboration overlays */}
      <UserCursors />
      <RemoteDrawingLabels />

      {/* Sticky note text editing overlay */}
      {stickyEditId && (
        <StickyEditOverlay
          strokeId={stickyEditId}
          viewport={viewport}
          onClose={() => setStickyEditId(null)}
          socketEmitters={socketEmitters}
        />
      )}

      {/* Zoom moved to ZoomControls component */}
    </div>
  );
}

// ─── Text Input Overlay ───
function TextInputOverlay({ x, y, viewport, onSubmit, onCancel }) {
  const [text, setText] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSubmit(text);
    }
    if (e.key === "Escape") {
      onCancel();
    }
  };

  const screenX = x * viewport.scale + viewport.offsetX;
  const screenY = y * viewport.scale + viewport.offsetY;

  return (
    <textarea
      ref={inputRef}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={() => {
        if (text.trim()) onSubmit(text);
        else onCancel();
      }}
      className="absolute z-30 outline-none resize-none rounded-lg p-2"
      style={{
        left: `${screenX}px`,
        top: `${screenY}px`,
        color: useCanvasStore.getState().strokeColor,
        fontSize: `${Math.max(14, 16 * viewport.scale)}px`,
        fontFamily: "Inter, sans-serif",
        minWidth: "150px",
        minHeight: "40px",
        background: "var(--color-glass-strong-bg)",
        border: "2px solid var(--color-accent-emerald)",
        backdropFilter: "blur(10px)",
        boxShadow: "0 4px 16px rgba(0,0,0,0.15)",
      }}
      placeholder="Type here..."
      id="text-input-overlay"
    />
  );
}

// ─── Grid Drawing ───
function drawGrid(ctx, viewport, screenW, screenH) {
  const gridSize = 40;
  const dotSize = 1.5;

  if (viewport.scale < 0.3) return;

  const gridColor =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--color-grid-dot")
      .trim() || "rgba(255, 255, 255, 0.1)";
  ctx.fillStyle = gridColor;

  const startX =
    Math.floor((-viewport.offsetX / viewport.scale - screenW) / gridSize) *
    gridSize;
  const startY =
    Math.floor((-viewport.offsetY / viewport.scale - screenH) / gridSize) *
    gridSize;
  const endX = startX + (screenW / viewport.scale) * 3;
  const endY = startY + (screenH / viewport.scale) * 3;

  for (let x = startX; x < endX; x += gridSize) {
    for (let y = startY; y < endY; y += gridSize) {
      ctx.fillRect(x - dotSize / 2, y - dotSize / 2, dotSize, dotSize);
    }
  }
}

// ─── Selection Box ───
function drawSelectionBox(ctx, stroke) {
  let minX, minY, maxX, maxY;

  if (stroke.type === "pen" && stroke.points) {
    minX = Math.min(...stroke.points.map((p) => p.x));
    minY = Math.min(...stroke.points.map((p) => p.y));
    maxX = Math.max(...stroke.points.map((p) => p.x));
    maxY = Math.max(...stroke.points.map((p) => p.y));
  } else if (stroke.bounds) {
    minX = stroke.bounds.x;
    minY = stroke.bounds.y;
    maxX = stroke.bounds.x + stroke.bounds.w;
    maxY = stroke.bounds.y + stroke.bounds.h;
  } else if (stroke.start && stroke.end) {
    minX = Math.min(stroke.start.x, stroke.end.x);
    minY = Math.min(stroke.start.y, stroke.end.y);
    maxX = Math.max(stroke.start.x, stroke.end.x);
    maxY = Math.max(stroke.start.y, stroke.end.y);
  } else if (stroke.position) {
    minX = stroke.position.x;
    minY = stroke.position.y;
    maxX = stroke.position.x + 200;
    maxY = stroke.position.y + 30;
  } else {
    return;
  }

  const pad = 8;
  ctx.strokeStyle = "#4f8cff";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 5]);
  ctx.strokeRect(
    minX - pad,
    minY - pad,
    maxX - minX + pad * 2,
    maxY - minY + pad * 2
  );
  ctx.setLineDash([]);
}

// ─── Sticky Note Edit Overlay ───
function StickyEditOverlay({ strokeId, viewport, onClose, socketEmitters }) {
  const [text, setText] = useState("");
  const inputRef = useRef(null);
  const stroke = useCanvasStore((s) => s.strokes.find((st) => st.strokeId === strokeId));

  useEffect(() => {
    if (stroke) {
      setText(stroke.text || "");
    }
    setTimeout(() => inputRef.current?.focus(), 50);
  }, [strokeId]); // eslint-disable-line

  if (!stroke || !stroke.bounds) {
    return null;
  }

  const screenX = stroke.bounds.x * viewport.scale + viewport.offsetX;
  const screenY = stroke.bounds.y * viewport.scale + viewport.offsetY;
  const screenW = stroke.bounds.w * viewport.scale;
  const screenH = stroke.bounds.h * viewport.scale;

  const handleSave = () => {
    const finalText = text.trim() || "Sticky note";
    useCanvasStore.getState().updateStroke(strokeId, { text: finalText });
    socketEmitters?.emitStrokeUpdate?.(strokeId, { text: finalText });
    onClose();
  };

  const handleKeyDown = (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSave();
    }
    if (e.key === "Escape") {
      handleSave();
    }
  };

  return (
    <textarea
      ref={inputRef}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={handleSave}
      className="absolute z-40 outline-none resize-none rounded-md p-2"
      style={{
        left: `${screenX}px`,
        top: `${screenY}px`,
        width: `${Math.max(screenW, 100)}px`,
        height: `${Math.max(screenH, 60)}px`,
        background: stroke.style?.fillColor || "#fef08a",
        color: "#1e293b",
        fontSize: `${Math.max(12, 14 * viewport.scale)}px`,
        fontFamily: "Inter, sans-serif",
        border: "2px solid rgba(0,0,0,0.2)",
      }}
      placeholder="Type your note..."
      id="sticky-edit-overlay"
    />
  );
}
 
// Sticky note editing overlay support 
 
// Enhanced text overlay contrast for light mode 
