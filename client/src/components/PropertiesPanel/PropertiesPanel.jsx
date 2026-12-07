import { useState } from "react";
import { ChevronRight, ChevronLeft } from "lucide-react";
import useCanvasStore from "../../store/canvasStore";
import { updateElement } from "../../utils/editing";
import { BOARD_FONTS, PAPER_COLORS, inkColor } from "../../utils/boardAppearance";

const DASH_OPTIONS = [
  { id: "solid", label: "Solid" },
  { id: "dashed", label: "Dashed" },
  { id: "dotted", label: "Dotted" },
];

const FILL_PRESETS = [
  "transparent",
  "#f7b8bd",
  "#ffe59c",
  "#bfebd5",
  "#cce5fc",
  "#e1d5fa",
  "#ffffff",
  "#1e293b",
];

export default function PropertiesPanel({ emitStrokeUpdate }) {
  const [collapsed, setCollapsed] = useState(true);
  const {
    strokeColor,
    strokeWidth,
    opacity,
    fillColor,
    strokeStyle,
    selectedStrokeId,
    setStrokeColor,
    setStrokeWidth,
    setOpacity,
    setFillColor,
    setStrokeStyle,
    strokes,
    paper,
    tool,
    fontFamily,
    setFontFamily,
  } = useCanvasStore();

  const selected = strokes.find((stroke) => stroke.strokeId === selectedStrokeId);
  const activeStyle = selected?.style || {};
  const rawColor = inkColor(activeStyle.color ?? strokeColor, PAPER_COLORS[paper]);
  const color = rawColor.length === 7 ? rawColor : "#222333";
  const width = activeStyle.width ?? strokeWidth;
  const alpha = activeStyle.opacity ?? opacity;
  const fill = activeStyle.fillColor ?? fillColor;
  const dash = activeStyle.dash ?? strokeStyle;

  function changeStyle(field, value, setDefault) {
    if (selected) updateElement(selected, { style: { ...activeStyle, [field]: value } }, emitStrokeUpdate);
    else setDefault(value);
  }

  function moveLayer(front) {
    const others = strokes.filter((stroke) => stroke.strokeId !== selectedStrokeId);
    if (!selected || !others.length) return;
    const zIndex = others.reduce((current, stroke) => front
      ? Math.max(current, stroke.zIndex ?? 0)
      : Math.min(current, stroke.zIndex ?? 0), front ? -Infinity : Infinity) + (front ? 1 : -1);
    if (zIndex !== selected.zIndex) updateElement(selected, { zIndex }, emitStrokeUpdate);
  }

  return (
    <div
      className="properties-anchor"
      id="properties-panel"
    >
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="surface icon-button properties-toggle"
        style={{ color: "var(--color-text-muted)" }}
        title={collapsed ? "Show properties" : "Hide properties"}
        aria-label={collapsed ? "Show properties" : "Hide properties"}
        aria-expanded={!collapsed}
      >
        {collapsed ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
      </button>
      {!collapsed && (
        <div
          className="surface properties-content p-4 w-56"
        >
          <h3 className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: "var(--color-text-muted)" }}>
            Properties
          </h3>

          <div className="space-y-4">
            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>Stroke</label>
              <input
                type="color"
                value={color}
                aria-label="Stroke color"
                onChange={(e) => changeStyle("color", e.target.value, setStrokeColor)}
                className="w-full h-8 rounded cursor-pointer bg-transparent"
              />
            </div>

            {(["text", "sticky"].includes(selected?.type) || (!selected && ["text", "sticky"].includes(tool))) && <div>
              <label htmlFor="board-font" className="property-label">Typeface</label>
              <select id="board-font" className="input-field" style={{ fontFamily: BOARD_FONTS[selected?.fontFamily ?? fontFamily] }} value={selected ? selected.fontFamily || "sans" : fontFamily} onChange={(event) => {
                const value = event.target.value;
                if (selected) updateElement(selected, { fontFamily: value }, emitStrokeUpdate);
                else setFontFamily(value);
              }}>
                <option value="sans">Sans</option><option value="hand">Handwritten</option><option value="mono">Mono</option>
              </select>
            </div>}

            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>Fill</label>
              <div className="flex flex-wrap gap-1.5">
                {FILL_PRESETS.map((c) => (
                  <button
                    key={c}
                    onClick={() => changeStyle("fillColor", c, setFillColor)}
                    className="w-6 h-6 rounded-md border-2 transition-transform hover:scale-110"
                    style={{
                      background: c === "transparent" ? "var(--color-dark-700)" : c,
                      borderColor: fill === c ? "var(--color-accent-emerald)" : "var(--color-dark-500)",
                    }}
                    title={c}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>
                Width: {width}px
              </label>
              <input
                type="range"
                min={1}
                max={50}
                value={width}
                aria-label="Stroke width"
                onChange={(e) => changeStyle("width", Number(e.target.value), setStrokeWidth)}
                className="w-full"
              />
            </div>

            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>
                Opacity: {Math.round(alpha * 100)}%
              </label>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.1}
                value={alpha}
                aria-label="Opacity"
                onChange={(e) => changeStyle("opacity", Number(e.target.value), setOpacity)}
                className="w-full"
              />
            </div>

            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>Stroke style</label>
              <div className="flex gap-1">
                {DASH_OPTIONS.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => changeStyle("dash", d.id, setStrokeStyle)}
                    className="flex-1 py-1.5 rounded-lg text-xs font-medium transition-all"
                    style={{
                      background: dash === d.id ? "var(--color-accent-emerald)" : "var(--color-dark-700)",
                      color: dash === d.id ? "#fff" : "var(--color-text-muted)",
                    }}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            {selectedStrokeId && (
              <div>
                <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>Layers</label>
                <div className="flex gap-1">
                  <button
                    onClick={() => moveLayer(true)}
                    className="flex-1 py-1.5 rounded-lg text-xs"
                    style={{ background: "var(--color-dark-700)", color: "var(--color-text-muted)" }}
                  >
                    To Front
                  </button>
                  <button
                    onClick={() => moveLayer(false)}
                    className="flex-1 py-1.5 rounded-lg text-xs"
                    style={{ background: "var(--color-dark-700)", color: "var(--color-text-muted)" }}
                  >
                    To Back
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

 
// Default to collapsed state 
