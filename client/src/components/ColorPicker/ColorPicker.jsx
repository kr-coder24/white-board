import { useEffect, useRef, useState } from "react";
import { ChevronUp } from "lucide-react";
import useCanvasStore from "../../store/canvasStore";
import { PAPER_COLORS, inkColor } from "../../utils/boardAppearance";

const colors = ["auto", "#202333", "#5452d8", "#356abb", "#21836b", "#a44d83", "#c65a42", "#966e18", "#ffffff"];

export default function ColorPicker() {
  const [open, setOpen] = useState(false);
  const anchor = useRef(null);
  const { paper, strokeColor, strokeWidth, setStrokeColor, setStrokeWidth } = useCanvasStore();
  const current = inkColor(strokeColor, PAPER_COLORS[paper]);

  useEffect(() => {
    if (!open) return;
    const close = (event) => {
      if (event.key === "Escape" || (event.type === "pointerdown" && !anchor.current?.contains(event.target))) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close); };
  }, [open]);

  return <div className="color-picker" id="color-picker" ref={anchor}>
    <button className="surface color-toggle" id="color-picker-toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Drawing color and width">
      <i style={{ background: current }} /><span>Ink</span><ChevronUp size={14} />
    </button>
    {open && <div className="surface ink-popover">
      <h2>Drawing ink</h2>
      <div className="ink-swatches" role="group" aria-label="Ink color">
        {colors.map((color) => <button key={color} aria-pressed={color === strokeColor} aria-label={color === "auto" ? "Automatic ink" : `Ink ${color}`} title={color === "auto" ? "Automatic contrast" : color} style={{ "--swatch": inkColor(color, PAPER_COLORS[paper]) }} onClick={() => setStrokeColor(color)}>{color === "auto" && "A"}</button>)}
      </div>
      <label>Custom color <input type="color" value={current} onChange={(event) => setStrokeColor(event.target.value)} /></label>
      <label>Width <input type="range" min="1" max="20" value={strokeWidth} onChange={(event) => setStrokeWidth(Number(event.target.value))} /></label>
    </div>}
  </div>;
}
