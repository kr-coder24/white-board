import { useRef, useEffect, useLayoutEffect, useCallback, useMemo, useState } from "react";
import useCanvasStore from "../../store/canvasStore";
import { BOARD_FONTS, PAPER_COLORS, gridStep, inkColor } from "../../utils/boardAppearance";
import useViewport from "./useViewport";
import useCanvas from "./useCanvas";
import { drawStroke, sortStrokesByZIndex, isPointNearStroke, getStrokeBounds, loadBoardImage, TEXT_BOX_PADDING, TEXT_LINE_HEIGHT } from "../../utils/drawingUtils";
import { createStrokeIndex } from "../../utils/strokeIndex";
import { canEditElement, updateElement } from "../../utils/editing";
import { clampScale, screenToWorld, worldToScreen } from "../../utils/viewportUtils";
import UserCursors from "../UserCursors/UserCursors";

export default function Canvas({ socketEmitters, onShowShortcuts }) {
  const canvasRef = useRef(null);
  const previewRef = useRef(null);
  const pointerRef = useRef(null);
  const touchPointsRef = useRef(new Map());
  const pinchRef = useRef(null);
  const cursorRef = useRef({ lastSent: -Infinity, timer: null });
  const [sizeRevision, setSizeRevision] = useState(0);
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
    paper,
    grid,
    workshopMode,
  } = useCanvasStore();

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
    handleStickyClick,
    cancelPointer,
  } = useCanvas(canvasRef, socketEmitters);

  const queryStrokes = useMemo(() => createStrokeIndex(strokes), [strokes, sizeRevision]);
  const editingTextId = textInput?.strokeId;

  useEffect(() => {
    const cursor = cursorRef.current;
    return () => clearTimeout(cursor.timer);
  }, []);

  const publishCursor = useCallback((event) => {
    const cursor = cursorRef.current;
    cursor.point = getWorldPoint(event);
    cursor.parked = false;
    const { left, top, right, bottom } = canvasRef.current.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (isPanning.current) cursor.drawingPoint = null;
    if (isDrawing.current && x >= left && x < right && y >= top && y < bottom) cursor.drawingPoint = cursor.point;
    // An exit often ends with a sample at the edge of the canvas or under a toolbar.
    if (x >= left + 12 && x < right - 12 && y >= top + 12 && y < bottom - 12) cursor.interiorPoint = cursor.point;
    if (cursor.timer !== null) return;
    const delay = 33 - (performance.now() - cursor.lastSent);
    const send = () => {
      cursor.timer = null;
      cursor.lastSent = performance.now();
      socketEmitters?.emitCursorMove?.(cursor.point);
    };
    // Keep the latest position, and deliver it even if pointer events keep arriving.
    if (delay <= 0) send();
    else cursor.timer = setTimeout(send, delay);
  }, [getWorldPoint, isDrawing, isPanning, socketEmitters]);

  const parkCursor = useCallback(() => {
    const cursor = cursorRef.current;
    clearTimeout(cursor.timer);
    cursor.timer = null;
    cursor.lastSent = -Infinity;
    const point = cursor.drawingPoint || cursor.interiorPoint || cursor.point;
    if (!point || cursor.parked) return;
    cursor.parked = true;
    socketEmitters?.emitCursorMove?.({ ...point, idle: true });
  }, [socketEmitters]);

  useEffect(() => {
    const parkIfHidden = () => { if (document.hidden) parkCursor(); };
    window.addEventListener("blur", parkCursor);
    document.addEventListener("visibilitychange", parkIfHidden);
    return () => {
      window.removeEventListener("blur", parkCursor);
      document.removeEventListener("visibilitychange", parkIfHidden);
    };
  }, [parkCursor]);

  // ─── Resize canvas to fill window ───
  useEffect(() => {
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      for (const canvas of [canvasRef.current, previewRef.current]) {
        if (!canvas) continue;
        canvas.width = window.innerWidth * dpr;
        canvas.height = window.innerHeight * dpr;
        canvas.style.width = `${window.innerWidth}px`;
        canvas.style.height = `${window.innerHeight}px`;
      }
      setSizeRevision((revision) => revision + 1);
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.allSettled(Object.values(BOARD_FONTS).map((font) => document.fonts.load(`16px ${font}`))).then(() => {
      if (active) setSizeRevision((revision) => revision + 1);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [handleWheel]);

  const visibleBounds = useMemo(() => {
    const dpr = window.devicePixelRatio || 1;
    const left = -viewport.offsetX / viewport.scale;
    const top = -viewport.offsetY / viewport.scale;
    return { left, top,
      right: left + (canvasRef.current?.width / dpr || window.innerWidth) / viewport.scale,
      bottom: top + (canvasRef.current?.height / dpr || window.innerHeight) / viewport.scale,
    };
  }, [viewport, sizeRevision]);
  const visibleStrokes = useMemo(() => queryStrokes(visibleBounds), [queryStrokes, visibleBounds]);
  const selected = useMemo(() => selectedStrokeId && strokes.find((stroke) => stroke.strokeId === selectedStrokeId), [strokes, selectedStrokeId]);

  useEffect(() => {
    let cancelled = false;
    const images = new Map();
    const background = PAPER_COLORS[paper];
    let frame;
    const render = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const ctx = prepareCanvas(canvasRef.current, viewport, background);
        if (grid !== "off") drawGrid(ctx, visibleBounds, viewport.scale, paper, grid);
        for (const stroke of visibleStrokes) {
          if (stroke.strokeId !== editingTextId) drawStroke(ctx, stroke, images, background);
        }
      });
    };
    render();
    const sources = new Set(visibleStrokes.filter((stroke) => stroke.type === "image" && typeof stroke.src === "string").map((stroke) => stroke.src));
    const remaining = sources.values();
    async function loadVisibleImages() {
      for (const source of remaining) {
        if (cancelled) return;
        try {
          const loaded = await loadBoardImage(source);
          if (cancelled) return;
          images.set(source, loaded);
          render();
        } catch {
          // A missing image should not block rendering other elements.
        }
      }
    }
    for (let i = 0; i < Math.min(sources.size, 4); i++) void loadVisibleImages();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [viewport, paper, grid, visibleBounds, visibleStrokes, editingTextId]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const ctx = prepareCanvas(previewRef.current, viewport);
      const background = PAPER_COLORS[paper];
      if (selected && selected.strokeId !== editingTextId) drawSelectionBox(ctx, selected, viewport.scale);
      for (const stroke of Object.values(remoteStrokes)) drawStroke(ctx, stroke, undefined, background);
      if (activeStroke) drawStroke(ctx, activeStroke, undefined, background);
    });
    return () => cancelAnimationFrame(frame);
  }, [viewport, paper, selected, editingTextId, activeStroke, remoteStrokes, sizeRevision]);

  useEffect(() => {
    if (!canEdit) {
      cancelPointer();
      setTextInput(null);
      setStickyEditId(null);
      useCanvasStore.getState().setWorkshopMode(false);
    }
  }, [canEdit, cancelPointer, setStickyEditId, setTextInput]);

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

      if (e.code === "Space" && !e.target.closest?.("button, a")) {
        e.preventDefault();
        setSpacePressed(true);
        setSpaceDown(true);
      }

      if (e.key === "Escape") useCanvasStore.getState().setWorkshopMode(false);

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
      if (canEdit && !e.ctrlKey && !e.metaKey && shortcuts[e.code]) {
        useCanvasStore.getState().setTool(shortcuts[e.code]);
        useCanvasStore.getState().setWorkshopMode(false);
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
        canEdit && selectedStrokeId
      ) {
        const stroke = strokes.find(
          (s) => s.strokeId === selectedStrokeId
        );
        if (canEditElement(stroke)) {
          e.preventDefault();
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
  }, [selectedStrokeId, strokes, socketEmitters, setSpacePressed, onShowShortcuts, canEdit]);

  // ─── Mouse handlers with pan priority ───
  const onMouseDown = useCallback(
    (e) => {
      if (e.pointerType === "touch") {
        const points = touchPointsRef.current;
        points.set(e.pointerId, { x: e.clientX, y: e.clientY });
        e.currentTarget.setPointerCapture(e.pointerId);
        if (points.size >= 2) {
          if (!pinchRef.current) {
            const [first, second] = points.values();
            const rect = e.currentTarget.getBoundingClientRect();
            const current = useCanvasStore.getState().viewport;
            const x = (first.x + second.x) / 2 - rect.left;
            const y = (first.y + second.y) / 2 - rect.top;
            pinchRef.current = { anchor: screenToWorld(x, y, current), scale: current.scale,
              distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)) };
            pointerRef.current = null;
            endPan();
            setIsPanningUi(false);
            cancelPointer();
          }
          return;
        }
      }
      if (pointerRef.current !== null || ![0, 1].includes(e.button)) return;
      pointerRef.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      publishCursor(e);

      // Middle click or space+left click → pan
      if (
        e.button === 1 ||
        (e.button === 0 && (spacePressed.current || spaceDown || tool === "hand" || !canEdit))
      ) {
        startPan(e);
        setIsPanningUi(true);
        return;
      }

      if (useCanvasStore.getState().workshopMode) {
        handleStickyClick(getWorldPoint(e));
        return;
      }
      handleMouseDown(e);
    },
    [tool, canEdit, spacePressed, spaceDown, startPan, endPan, cancelPointer, handleMouseDown, handleStickyClick, getWorldPoint, publishCursor]
  );

  const onMouseMove = useCallback(
    (e) => {
      if (e.pointerType === "touch" && touchPointsRef.current.has(e.pointerId)) {
        const points = touchPointsRef.current;
        points.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pinch = pinchRef.current;
        if (pinch) {
          if (points.size === 2) {
            const [first, second] = points.values();
            const rect = e.currentTarget.getBoundingClientRect();
            const scale = clampScale(pinch.scale * Math.hypot(first.x - second.x, first.y - second.y) / pinch.distance);
            useCanvasStore.getState().setViewport({ scale,
              offsetX: (first.x + second.x) / 2 - rect.left - pinch.anchor.x * scale,
              offsetY: (first.y + second.y) / 2 - rect.top - pinch.anchor.y * scale });
          }
          return;
        }
      }
      if (pointerRef.current !== null && pointerRef.current !== e.pointerId) return;
      if (isPanning.current) movePan(e);
      else handleMouseMove(e);
      publishCursor(e);
    },
    [isPanning, movePan, handleMouseMove, publishCursor]
  );

  const onMouseUp = useCallback(
    (e) => {
      if (e.pointerType === "touch") {
        touchPointsRef.current.delete(e.pointerId);
        if (touchPointsRef.current.size === 0) pinchRef.current = null;
      }
      if (pointerRef.current !== e.pointerId) return;
      pointerRef.current = null;
      publishCursor(e);
      if (isPanning.current) {
        endPan();
        setIsPanningUi(false);
        return;
      }
      if (canEdit) handleMouseUp(e);
    },
    [isPanning, endPan, handleMouseUp, canEdit, publishCursor]
  );

  const onPointerCancel = (event) => {
    touchPointsRef.current.delete(event.pointerId);
    if (touchPointsRef.current.size === 0) pinchRef.current = null;
    if (pointerRef.current !== event.pointerId) return;
    pointerRef.current = null;
    endPan();
    setIsPanningUi(false);
    cancelPointer();
    parkCursor();
  };

  // Double-click an editable note or text element to update its contents.
  const onDoubleClick = useCallback(
    (e) => {
      if (useCanvasStore.getState().workshopMode || useCanvasStore.getState().tool === "text") return;
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vp = useCanvasStore.getState().viewport;
      const wx = (e.clientX - rect.left - vp.offsetX) / vp.scale;
      const wy = (e.clientY - rect.top - vp.offsetY) / vp.scale;
      const point = { x: wx, y: wy };
      const strokes = useCanvasStore.getState().strokes;
      const hit = sortStrokesByZIndex(strokes).reverse().find(
        (s) => ["sticky", "text"].includes(s.type) && isPointNearStroke(point, s, 5 / vp.scale)
      );
      if (canEditElement(hit)) {
        if (hit.type === "sticky") setStickyEditId(hit.strokeId);
        else setTextInput(hit);
      }
    },
    [setStickyEditId, setTextInput]
  );

  // ─── Cursor style ───
  const getCursorClass = () => {
    if (workshopMode) return "cursor-pointer";
    if (!canEdit) return isPanningUi ? "cursor-grabbing" : "cursor-grab";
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
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        className="hidden"
        onChange={(event) => {
          handleImageFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 ${getCursorClass()}`}
        style={{ touchAction: "none" }}
        aria-label="Whiteboard canvas"
        onPointerDown={onMouseDown}
        onPointerMove={onMouseMove}
        onPointerEnter={publishCursor}
        onPointerLeave={() => { if (pointerRef.current === null) parkCursor(); }}
        onPointerUp={onMouseUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
        onDragOver={(event) => { if (canEdit) event.preventDefault(); }}
        onDrop={(event) => {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          handleImageFile(event.dataTransfer.files[0], screenToWorld(event.clientX - rect.left, event.clientY - rect.top, viewport));
        }}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        id="drawing-canvas"
      />
      <canvas ref={previewRef} className="pointer-events-none absolute inset-0" aria-hidden="true" id="drawing-preview" />

      {canEdit && activeStroke?.type === "text" && activeStroke.bounds && (
        <TextBoxPreview bounds={activeStroke.bounds} viewport={viewport} />
      )}
      {canEdit && textInput && (
        <TextInputOverlay
          key={textInput.strokeId || "new"}
          draft={textInput}
          paper={PAPER_COLORS[paper]}
          viewport={viewport}
          onSubmit={handleTextSubmit}
          onCancel={() => setTextInput(null)}
        />
      )}

      {/* Remote collaboration overlays */}
      <UserCursors />

      {/* Sticky note text editing overlay */}
      {canEdit && stickyEditId && (
        <StickyEditOverlay
          strokeId={stickyEditId}
          key={stickyEditId}
          viewport={viewport}
          onClose={() => setStickyEditId(null)}
          socketEmitters={socketEmitters}
        />
      )}

      {/* Zoom moved to ZoomControls component */}
    </div>
  );
}

function prepareCanvas(canvas, viewport, background) {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  ctx.setTransform(viewport.scale * dpr, 0, 0, viewport.scale * dpr, viewport.offsetX * dpr, viewport.offsetY * dpr);
  return ctx;
}

function TextBoxPreview({ bounds, viewport }) {
  const { x, y } = worldToScreen(bounds.x, bounds.y, viewport);
  return <div className="text-box-preview" aria-hidden="true" style={{
    left: x, top: y, width: bounds.w * viewport.scale, height: bounds.h * viewport.scale,
  }} />;
}

function TextInputOverlay({ draft, paper, viewport, onSubmit, onCancel }) {
  const [text, setText] = useState(draft.text || "");
  const inputRef = useRef(null);
  const finished = useRef(false);
  const strokeColor = useCanvasStore((state) => state.strokeColor);
  const fontFamily = useCanvasStore((state) => state.fontFamily);

  useLayoutEffect(() => {
    const input = inputRef.current;
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  }, []);

  function finish(save) {
    if (finished.current) return;
    finished.current = true;
    if (save && text.trim()) onSubmit(text);
    else onCancel();
  }

  const handleKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      finish(true);
    }
    if (e.key === "Escape") {
      e.stopPropagation();
      finish(false);
    }
  };

  const frame = draft.bounds || draft.position;
  const { x, y } = worldToScreen(frame.x, frame.y, viewport);
  const fontSize = Math.max(12, (draft.fontSize || 16) * viewport.scale);
  const padding = draft.bounds ? TEXT_BOX_PADDING * viewport.scale : 4;
  const contentBounds = draft.strokeId && getStrokeBounds(draft);
  const reservedWidth = (draft.bounds?.w || contentBounds?.w || 0) * viewport.scale;
  const reservedHeight = (contentBounds?.h || draft.bounds?.h || 0) * viewport.scale;
  const width = Math.min(window.innerWidth - 16, Math.max(draft.bounds ? 56 : 240, reservedWidth));
  const height = Math.min(window.innerHeight - 16, Math.max(44, reservedHeight));

  return (
    <textarea
      ref={inputRef}
      value={text}
      maxLength={5000}
      aria-label="Board text"
      wrap={draft.bounds ? "soft" : "off"}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={() => finish(true)}
      className="board-text-input"
      style={{
        left: Math.max(8, Math.min(x - (draft.bounds ? 0 : padding), window.innerWidth - width - 8)),
        top: Math.max(8, Math.min(y - (draft.bounds ? 0 : padding), window.innerHeight - height - 8)),
        width,
        height,
        padding,
        color: inkColor(draft.strokeId ? draft.style?.color : strokeColor, paper),
        fontSize,
        lineHeight: TEXT_LINE_HEIGHT,
        fontFamily: BOARD_FONTS[draft.strokeId ? draft.fontFamily || "sans" : fontFamily],
        background: paper,
        overflowWrap: draft.bounds ? "anywhere" : undefined,
      }}
      placeholder="Type here..."
      id="text-input-overlay"
    />
  );
}

// ─── Grid Drawing ───
function drawGrid(ctx, bounds, scale, paper, grid) {
  const { left, top, right, bottom } = bounds;
  const step = gridStep(scale);
  const x0 = Math.ceil(left / step) * step;
  const y0 = Math.ceil(top / step) * step;
  if (grid === "lines") {
    ctx.beginPath();
    ctx.lineWidth = 1 / scale;
    ctx.strokeStyle = paper === "black" ? "#292b35" : "#e7e8ee";
    for (let x = x0; x <= right; x += step) { ctx.moveTo(x, top); ctx.lineTo(x, bottom); }
    for (let y = y0; y <= bottom; y += step) { ctx.moveTo(left, y); ctx.lineTo(right, y); }
    ctx.stroke();
    return;
  }
  ctx.fillStyle = paper === "black" ? "#464957" : "#d0d2df";
  const size = 1.75 / scale;
  for (let x = x0; x <= right; x += step) {
    for (let y = y0; y <= bottom; y += step) ctx.fillRect(x - size / 2, y - size / 2, size, size);
  }
}

// ─── Selection Box ───
function drawSelectionBox(ctx, stroke, scale) {
  const bounds = getStrokeBounds(stroke, ctx);
  if (!bounds) return;
  const { x, y, w, h } = bounds;
  const canResize = stroke.bounds || stroke.type === "triangle";
  const pad = canResize ? 0 : 5 / scale;
  ctx.strokeStyle = "#4f8cff";
  ctx.lineWidth = 1.5 / scale;
  ctx.setLineDash([5 / scale, 5 / scale]);
  ctx.strokeRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
  ctx.setLineDash([]);
  if (canResize) {
    const size = 8 / scale;
    ctx.fillStyle = "#4f8cff";
    ctx.fillRect(x + w - size / 2, y + h - size / 2, size, size);
  }
}

// ─── Sticky Note Edit Overlay ───
function StickyEditOverlay({ strokeId, viewport, onClose, socketEmitters }) {
  const stroke = useCanvasStore((s) => s.strokes.find((st) => st.strokeId === strokeId));
  const [text, setText] = useState(() => stroke?.text || "");
  const inputRef = useRef(null);
  const finished = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  if (!stroke || !stroke.bounds) {
    return null;
  }

  const screenX = stroke.bounds.x * viewport.scale + viewport.offsetX;
  const screenY = stroke.bounds.y * viewport.scale + viewport.offsetY;
  const screenW = stroke.bounds.w * viewport.scale;
  const screenH = stroke.bounds.h * viewport.scale;

  const handleSave = () => {
    if (finished.current) return;
    finished.current = true;
    const finalText = text.trim();
    if (finalText !== (stroke.text || "")) updateElement(stroke, { text: finalText }, socketEmitters.emitStrokeUpdate);
    onClose();
  };

  const handleKeyDown = (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSave();
    }
    if (e.key === "Escape") {
      finished.current = true;
      onClose();
    }
  };

  return (
    <textarea
      ref={inputRef}
      value={text}
      aria-label="Sticky note text"
      maxLength={5000}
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
        fontFamily: BOARD_FONTS[stroke.fontFamily] || BOARD_FONTS.sans,
        border: "2px solid rgba(0,0,0,0.2)",
      }}
      placeholder="Type your note..."
      id="sticky-edit-overlay"
    />
  );
}
 
// Sticky note editing overlay support 
 
// Enhanced text overlay contrast for light mode 
