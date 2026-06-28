import { useState } from "react";
import { ChevronRight, ChevronLeft } from "lucide-react";
import useCanvasStore from "../../store/canvasStore";

const DASH_OPTIONS = [
  { id: "solid", label: "Solid" },
  { id: "dashed", label: "Dashed" },
  { id: "dotted", label: "Dotted" },
];

const FILL_PRESETS = [
  "transparent",
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#ffffff",
  "#1e293b",
];

export default function PropertiesPanel() {
  const [collapsed, setCollapsed] = useState(true);
  const {
    strokeColor,
    strokeWidth,
    opacity,
    fillColor,
    strokeStyle,
    selectedStrokeId,
    smartShapeEnabled,
    setStrokeColor,
    setStrokeWidth,
    setOpacity,
    setFillColor,
    setStrokeStyle,
    setSmartShapeEnabled,
    bringToFront,
    sendToBack,
  } = useCanvasStore();

  return (
    <div
      className="fixed right-4 top-20 z-30 flex items-start gap-1 animate-slideUp"
      id="properties-panel"
    >
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="mt-2 p-1.5 rounded-lg glass-strong transition-colors hover:bg-white/10"
        style={{ color: "var(--color-text-muted)" }}
        title={collapsed ? "Show properties" : "Hide properties"}
      >
        {collapsed ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
      </button>
      {!collapsed && (
        <div
          className="glass-strong rounded-2xl p-4 w-52"
          style={{ boxShadow: "0 8px 32px rgba(0,0,0,0.2)" }}
        >
          <h3 className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: "var(--color-text-muted)" }}>
            Properties
          </h3>

          <div className="space-y-4">
            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>Stroke</label>
              <input
                type="color"
                value={strokeColor}
                onChange={(e) => setStrokeColor(e.target.value)}
                className="w-full h-8 rounded cursor-pointer bg-transparent"
              />
            </div>

            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>Fill</label>
              <div className="flex flex-wrap gap-1.5">
                {FILL_PRESETS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setFillColor(c)}
                    className="w-6 h-6 rounded-md border-2 transition-transform hover:scale-110"
                    style={{
                      background: c === "transparent" ? "var(--color-dark-700)" : c,
                      borderColor: fillColor === c ? "var(--color-accent-emerald)" : "var(--color-dark-500)",
                    }}
                    title={c}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>
                Width: {strokeWidth}px
              </label>
              <input
                type="range"
                min={1}
                max={12}
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>
                Opacity: {Math.round(opacity * 100)}%
              </label>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.1}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div>
              <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>Stroke style</label>
              <div className="flex gap-1">
                {DASH_OPTIONS.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => setStrokeStyle(d.id)}
                    className="flex-1 py-1.5 rounded-lg text-xs font-medium transition-all"
                    style={{
                      background: strokeStyle === d.id ? "var(--color-accent-emerald)" : "var(--color-dark-700)",
                      color: strokeStyle === d.id ? "#fff" : "var(--color-text-muted)",
                    }}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: "var(--color-text-muted)" }}>
              <input
                type="checkbox"
                checked={smartShapeEnabled}
                onChange={(e) => setSmartShapeEnabled(e.target.checked)}
              />
              Smart shape recognition
            </label>

            {selectedStrokeId && (
              <div>
                <label className="text-xs mb-1.5 block" style={{ color: "var(--color-text-muted)" }}>Layers</label>
                <div className="flex gap-1">
                  <button
                    onClick={() => bringToFront(selectedStrokeId)}
                    className="flex-1 py-1.5 rounded-lg text-xs"
                    style={{ background: "var(--color-dark-700)", color: "var(--color-text-muted)" }}
                  >
                    To Front
                  </button>
                  <button
                    onClick={() => sendToBack(selectedStrokeId)}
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
