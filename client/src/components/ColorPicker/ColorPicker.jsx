import { useState } from "react";
import { Palette, ChevronDown } from "lucide-react";
import useCanvasStore from "../../store/canvasStore";

const presetColors = [
  "#ffffff", "#e2e2ea", "#8a8b9a",
  "#4f8cff", "#3b82f6", "#2563eb",
  "#a855f7", "#8b5cf6", "#7c3aed",
  "#ec4899", "#f43f5e", "#ef4444",
  "#10b981", "#22c55e", "#84cc16",
  "#f59e0b", "#f97316", "#06b6d4",
];

const widths = [1, 2, 3, 5, 8];

export default function ColorPicker() {
  const [isOpen, setIsOpen] = useState(false);
  const {
    strokeColor,
    strokeWidth,
    opacity,
    setStrokeColor,
    setStrokeWidth,
    setOpacity,
  } = useCanvasStore();

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30" id="color-picker">
      {/* Collapsed pill */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="glass-strong rounded-full px-4 py-2.5 flex items-center gap-3 transition-all hover:scale-105"
        style={{ boxShadow: "0 8px 32px rgba(0, 0, 0, 0.3)" }}
        id="color-picker-toggle"
      >
        <div
          className="w-6 h-6 rounded-full border-2"
          style={{
            backgroundColor: strokeColor,
            borderColor: "rgba(255,255,255,0.15)",
          }}
        />
        <div
          className="w-8 h-0.5 rounded-full"
          style={{
            background: strokeColor,
            height: `${Math.max(2, strokeWidth)}px`,
          }}
        />
        <ChevronDown
          size={14}
          className="transition-transform"
          style={{
            transform: isOpen ? "rotate(180deg)" : "rotate(0)",
            color: "var(--color-dark-300)",
          }}
        />
      </button>

      {/* Expanded panel */}
      {isOpen && (
        <div
          className="absolute bottom-full mb-3 left-1/2 -translate-x-1/2 glass-strong rounded-2xl p-4 animate-slideUp"
          style={{
            boxShadow: "0 12px 40px rgba(0, 0, 0, 0.4)",
            minWidth: "260px",
          }}
        >
          {/* Colors */}
          <div className="mb-4">
            <span
              className="text-xs font-medium mb-2 block"
              style={{ color: "var(--color-dark-300)" }}
            >
              Color
            </span>
            <div className="grid grid-cols-6 gap-2">
              {presetColors.map((color) => (
                <button
                  key={color}
                  onClick={() => setStrokeColor(color)}
                  className="w-8 h-8 rounded-lg transition-transform hover:scale-110"
                  style={{
                    backgroundColor: color,
                    border:
                      strokeColor === color
                        ? "2px solid var(--color-accent-emerald)"
                        : "2px solid transparent",
                    boxShadow:
                      strokeColor === color
                        ? "0 0 0 2px rgba(16,185,129,0.3)"
                        : "none",
                  }}
                  id={`color-${color.replace("#", "")}`}
                />
              ))}
            </div>
            {/* Custom color */}
            <div className="mt-2 flex items-center gap-2">
              <input
                type="color"
                value={strokeColor}
                onChange={(e) => setStrokeColor(e.target.value)}
                className="w-8 h-8 rounded-lg cursor-pointer border-0 bg-transparent"
                id="custom-color-input"
              />
              <span
                className="text-xs font-mono"
                style={{ color: "var(--color-dark-300)" }}
              >
                {strokeColor}
              </span>
            </div>
          </div>

          {/* Width */}
          <div className="mb-4">
            <span
              className="text-xs font-medium mb-2 block"
              style={{ color: "var(--color-dark-300)" }}
            >
              Stroke Width
            </span>
            <div className="flex gap-2">
              {widths.map((w) => (
                <button
                  key={w}
                  onClick={() => setStrokeWidth(w)}
                  className="flex-1 h-10 rounded-lg flex items-center justify-center transition-all"
                  style={{
                    background:
                      strokeWidth === w
                        ? "rgba(16,185,129,0.15)"
                        : "var(--color-dark-700)",
                    border:
                      strokeWidth === w
                        ? "1px solid var(--color-accent-emerald)"
                        : "1px solid var(--color-dark-500)",
                  }}
                  id={`width-${w}`}
                >
                  <div
                    className="rounded-full"
                    style={{
                      width: `${Math.min(w * 3, 20)}px`,
                      height: `${Math.min(w * 3, 20)}px`,
                      background: strokeColor,
                    }}
                  />
                </button>
              ))}
            </div>
          </div>

          {/* Opacity */}
          <div>
            <span
              className="text-xs font-medium mb-2 block"
              style={{ color: "var(--color-dark-300)" }}
            >
              Opacity: {Math.round(opacity * 100)}%
            </span>
            <input
              type="range"
              min="0.1"
              max="1"
              step="0.1"
              value={opacity}
              onChange={(e) => setOpacity(parseFloat(e.target.value))}
              className="w-full accent-emerald-500"
              id="opacity-slider"
            />
          </div>
        </div>
      )}
    </div>
  );
}
