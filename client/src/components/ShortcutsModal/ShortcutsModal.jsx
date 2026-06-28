import { X } from "lucide-react";

const shortcuts = [
  { keys: ["V"], desc: "Select tool" },
  { keys: ["P"], desc: "Pen tool" },
  { keys: ["R"], desc: "Rectangle" },
  { keys: ["O"], desc: "Ellipse" },
  { keys: ["L"], desc: "Line" },
  { keys: ["A"], desc: "Arrow" },
  { keys: ["T"], desc: "Text" },
  { keys: ["E"], desc: "Eraser" },
  { keys: ["H"], desc: "Hand (pan)" },
  { keys: ["Space", "drag"], desc: "Pan canvas" },
  { keys: ["Scroll"], desc: "Zoom" },
  { keys: ["Ctrl", "0"], desc: "Reset view" },
  { keys: ["Ctrl", "Z"], desc: "Undo" },
  { keys: ["Ctrl", "Shift", "Z"], desc: "Redo" },
  { keys: ["Delete"], desc: "Delete selected" },
  { keys: ["?"], desc: "This help menu" },
];

export default function ShortcutsModal({ onClose }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center animate-fadeIn"
      style={{ background: "rgba(0,0,0,0.5)", backdropFilter: "blur(4px)" }}
      onClick={onClose}
    >
      <div
        className="glass-strong rounded-2xl p-6 w-full max-w-md relative animate-scaleIn"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-white/5"
          style={{ color: "var(--color-text-muted)" }}
        >
          <X size={18} />
        </button>
        <h2 className="text-lg font-bold mb-4" style={{ color: "var(--color-text-primary)" }}>
          Keyboard Shortcuts
        </h2>
        <div className="space-y-2 max-h-[60vh] overflow-y-auto">
          {shortcuts.map((s) => (
            <div key={s.desc} className="flex items-center justify-between py-1.5">
              <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>
                {s.desc}
              </span>
              <div className="flex gap-1">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="px-2 py-0.5 rounded text-xs font-mono"
                    style={{
                      background: "var(--color-dark-700)",
                      color: "var(--color-text-primary)",
                      border: "1px solid var(--color-dark-500)",
                    }}
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
