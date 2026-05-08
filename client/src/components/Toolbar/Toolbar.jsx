import {
  Pencil,
  Square,
  Circle,
  Minus,
  Type,
  Eraser,
  Hand,
  MousePointer2,
  Undo2,
  Redo2,
  ArrowRight,
  StickyNote,
  Image,
} from "lucide-react";
import useCanvasStore from "../../store/canvasStore";

const tools = [
  { id: "select", icon: MousePointer2, label: "Select", shortcut: "V" },
  { id: "pen", icon: Pencil, label: "Pen", shortcut: "P" },
  { id: "rect", icon: Square, label: "Rectangle", shortcut: "R" },
  { id: "ellipse", icon: Circle, label: "Ellipse", shortcut: "O" },
  { id: "line", icon: Minus, label: "Line", shortcut: "L" },
  { id: "arrow", icon: ArrowRight, label: "Arrow", shortcut: "A" },
  { id: "sticky", icon: StickyNote, label: "Sticky", shortcut: "N" },
  { id: "image", icon: Image, label: "Image", shortcut: "I" },
  { id: "text", icon: Type, label: "Text", shortcut: "T" },
  { id: "eraser", icon: Eraser, label: "Eraser", shortcut: "E" },
  { id: "hand", icon: Hand, label: "Hand", shortcut: "H" },
];

export default function Toolbar({ onUndo, onRedo }) {
  const { tool, setTool, undoStack, redoStack } = useCanvasStore();

  return (
    <div
      className="fixed left-4 top-1/2 -translate-y-1/2 z-30 glass-strong rounded-2xl p-2 flex flex-col gap-1 animate-slideUp"
      style={{ boxShadow: "0 8px 32px rgba(0, 0, 0, 0.3)" }}
      id="toolbar"
    >
      {tools.map((t) => {
        const Icon = t.icon;
        const isActive = tool === t.id;
        return (
          <button
            key={t.id}
            onClick={() => setTool(t.id)}
            className="tooltip relative w-10 h-10 rounded-xl flex items-center justify-center transition-all"
            style={{
              background: isActive
                ? "linear-gradient(135deg, var(--color-accent-emerald), var(--color-accent-teal))"
                : "transparent",
              color: isActive ? "#fff" : "var(--color-dark-200)",
            }}
            data-tooltip={`${t.label} (${t.shortcut})`}
            id={`tool-${t.id}`}
          >
            <Icon size={18} />
            {isActive && (
              <div
                className="absolute -right-1 top-1/2 -translate-y-1/2 w-1 h-5 rounded-full"
                style={{
                  background:
                    "linear-gradient(to bottom, var(--color-accent-emerald), var(--color-accent-teal))",
                }}
              />
            )}
          </button>
        );
      })}

      {/* Divider */}
      <div
        className="my-1 mx-2 h-px"
        style={{ background: "var(--color-dark-500)" }}
      />

      {/* Undo/Redo */}
      <button
        onClick={onUndo}
        disabled={undoStack.length === 0}
        className="tooltip w-10 h-10 rounded-xl flex items-center justify-center transition-all"
        style={{
          color:
            undoStack.length > 0
              ? "var(--color-dark-200)"
              : "var(--color-dark-500)",
        }}
        data-tooltip="Undo (Ctrl+Z)"
        id="tool-undo"
      >
        <Undo2 size={18} />
      </button>
      <button
        onClick={onRedo}
        disabled={redoStack.length === 0}
        className="tooltip w-10 h-10 rounded-xl flex items-center justify-center transition-all"
        style={{
          color:
            redoStack.length > 0
              ? "var(--color-dark-200)"
              : "var(--color-dark-500)",
        }}
        data-tooltip="Redo (Ctrl+Shift+Z)"
        id="tool-redo"
      >
        <Redo2 size={18} />
      </button>
    </div>
  );
}
