import { useEffect, useRef, useState } from "react";
import { CircleHelp, Grid2X2, Minus, Plus, Scan } from "lucide-react";
import useCanvasStore from "../../store/canvasStore";
import { zoomAtPoint } from "../../utils/viewportUtils";

export default function ZoomControls({ onShowShortcuts }) {
  const { viewport, setViewport, resetViewport, paper, setPaper, grid, setGrid } = useCanvasStore();
  const [showView, setShowView] = useState(false);
  const viewRef = useRef(null);

  useEffect(() => {
    if (!showView) return;
    const dismiss = (event) => {
      if (event.key === "Escape" || (event.type === "pointerdown" && !viewRef.current?.contains(event.target))) setShowView(false);
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", dismiss);
    return () => { window.removeEventListener("pointerdown", dismiss); window.removeEventListener("keydown", dismiss); };
  }, [showView]);

  const zoomBy = (delta) => setViewport(zoomAtPoint(viewport, window.innerWidth / 2, window.innerHeight / 2, delta));

  return (
    <div id="zoom-controls" className="surface view-controls">
      <div className="view-anchor" ref={viewRef}>
        <button className="icon-button" onClick={() => setShowView(!showView)} aria-label="Board appearance" title="Canvas and grid" aria-expanded={showView}><Grid2X2 size={17} /></button>
        {showView && <div className="surface view-popover">
          <h2>Board appearance</h2>
          <div className="view-section"><span>Canvas</span><div role="group" aria-label="Canvas background" className="view-choices">
            {["white", "black"].map((color) => <button key={color} aria-pressed={paper === color} onClick={() => setPaper(color)}><i data-swatch={color} />{color === "white" ? "White" : "Black"}</button>)}
          </div></div>
          <div className="view-section"><span>Grid</span><div role="group" aria-label="Grid style" className="view-choices">
            {["dots", "lines", "off"].map((mode) => <button key={mode} aria-pressed={grid === mode} onClick={() => setGrid(mode)}>{mode[0].toUpperCase() + mode.slice(1)}</button>)}
          </div></div>
        </div>}
      </div>
      <span className="panel-divider" />
      <button className="icon-button" onClick={() => zoomBy(100)} aria-label="Zoom out" title="Zoom out"><Minus size={16} /></button>
      <button className="zoom-value" onClick={resetViewport} aria-label="Reset view" title="Reset view">{Math.round(viewport.scale * 100)}%</button>
      <button className="icon-button" onClick={() => zoomBy(-100)} aria-label="Zoom in" title="Zoom in"><Plus size={16} /></button>
      <button className="icon-button reset-view" onClick={resetViewport} aria-label="Reset pan and zoom" title="Reset view"><Scan size={16} /></button>
      <button className="icon-button" onClick={onShowShortcuts} aria-label="Keyboard shortcuts" title="Keyboard shortcuts"><CircleHelp size={17} /></button>
    </div>
  );
}
