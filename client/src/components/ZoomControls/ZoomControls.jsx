import { ZoomIn, ZoomOut, Maximize, Grid3x3 } from "lucide-react";
import useCanvasStore from "../../store/canvasStore";
import { zoomAtPoint } from "../../utils/viewportUtils";

export default function ZoomControls() {
  const { viewport, setViewport, showGrid, toggleShowGrid } = useCanvasStore();

  const zoomBy = (factor) => {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const deltaY = factor > 1 ? -100 : 100;
    setViewport(zoomAtPoint(viewport, cx, cy, deltaY));
  };

  const resetView = () => {
    setViewport({ offsetX: 0, offsetY: 0, scale: 1 });
  };

  return (
    <div
      className="fixed bottom-4 left-4 z-30 glass rounded-xl p-1 flex items-center gap-0.5"
      id="zoom-controls"
    >
      <button
        onClick={() => zoomBy(0.8)}
        className="p-2 rounded-lg hover:bg-white/5 transition-colors"
        style={{ color: "var(--color-text-muted)" }}
        title="Zoom out"
      >
        <ZoomOut size={16} />
      </button>
      <span
        className="text-xs font-medium px-2 min-w-[48px] text-center"
        style={{ color: "var(--color-text-muted)" }}
      >
        {Math.round(viewport.scale * 100)}%
      </span>
      <button
        onClick={() => zoomBy(1.25)}
        className="p-2 rounded-lg hover:bg-white/5 transition-colors"
        style={{ color: "var(--color-text-muted)" }}
        title="Zoom in"
      >
        <ZoomIn size={16} />
      </button>
      <div className="w-px h-5 mx-1" style={{ background: "var(--color-dark-500)" }} />
      <button
        onClick={resetView}
        className="p-2 rounded-lg hover:bg-white/5 transition-colors"
        style={{ color: "var(--color-text-muted)" }}
        title="Reset view (Ctrl+0)"
      >
        <Maximize size={16} />
      </button>
      <button
        onClick={toggleShowGrid}
        className="p-2 rounded-lg transition-colors"
        style={{
          color: showGrid ? "var(--color-accent-emerald)" : "var(--color-text-muted)",
        }}
        title="Toggle grid"
      >
        <Grid3x3 size={16} />
      </button>
    </div>
  );
}
