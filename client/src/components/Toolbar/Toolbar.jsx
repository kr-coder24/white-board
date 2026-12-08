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
  Shapes,
  Sparkles,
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

export default function Toolbar({ onUndo, onRedo, assistantOpen, onToggleAssistant }) {
  const { tool, setTool, undoStack, redoStack, smartShapeEnabled, setSmartShapeEnabled } = useCanvasStore();

  return (
    <div
      className="surface drawing-toolbar"
      id="toolbar"
      role="toolbar"
      aria-label="Drawing tools"
    >
      <button type="button" className="icon-button assistant-toggle" aria-expanded={assistantOpen}
        aria-label="Board assistant" title="Board assistant" onClick={onToggleAssistant}><Sparkles size={19} /></button>
      <span className="panel-divider" />
      <button
        type="button"
        className="icon-button auto-shapes-toggle"
        role="switch"
        aria-label="Auto shapes"
        aria-checked={smartShapeEnabled}
        title="Recognize pen shapes. For a two-stroke arrow, draw the shaft, then a V with its point at either end."
        onClick={() => setSmartShapeEnabled(!smartShapeEnabled)}
      >
        <Shapes size={17} aria-hidden="true" /> <span>Auto shapes</span><span className="auto-shapes-indicator" aria-hidden="true" />
      </button>
      <span className="panel-divider" />
      {tools.map((t) => {
        const Icon = t.icon;
        const isActive = tool === t.id;
        return (
          <button
            key={t.id}
            onClick={() => { setTool(t.id); useCanvasStore.getState().setWorkshopMode(false); }}
            className="icon-button"
            title={t.id === "text" ? "Text (T) · Click to type or drag a text box" : `${t.label} (${t.shortcut})`}
            aria-label={t.label}
            aria-pressed={isActive}
            id={`tool-${t.id}`}
          >
            <Icon size={18} />
          </button>
        );
      })}

      {/* Divider */}
      <span className="panel-divider" />

      {/* Undo/Redo */}
      <button
        onClick={onUndo}
        disabled={undoStack.length === 0}
        className="icon-button"
        title="Undo (Ctrl+Z)"
        aria-label="Undo"
        id="tool-undo"
      >
        <Undo2 size={18} />
      </button>
      <button
        onClick={onRedo}
        disabled={redoStack.length === 0}
        className="icon-button"
        title="Redo (Ctrl+Shift+Z)"
        aria-label="Redo"
        id="tool-redo"
      >
        <Redo2 size={18} />
      </button>
    </div>
  );
}
