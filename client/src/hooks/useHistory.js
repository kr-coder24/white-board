import { useCallback } from "react";
import useCanvasStore from "../store/canvasStore";

export default function useHistory(emitUndo, emitRedo) {
  const { popUndo, popRedo, addStroke, removeStroke } = useCanvasStore();

  const undo = useCallback(() => {
    const action = popUndo();
    if (!action) return;

    if (action.type === "add") {
      removeStroke(action.strokeId);
      emitUndo?.(action.strokeId);
    } else if (action.type === "delete") {
      addStroke(action.stroke);
      emitRedo?.(action.strokeId, action.stroke);
    }
  }, [popUndo, removeStroke, emitUndo, addStroke]);

  const redo = useCallback(() => {
    const action = popRedo();
    if (!action) return;

    if (action.type === "add") {
      addStroke(action.stroke);
      emitRedo?.(action.strokeId, action.stroke);
    } else if (action.type === "delete") {
      removeStroke(action.strokeId);
      emitUndo?.(action.strokeId);
    }
  }, [popRedo, addStroke, emitRedo, removeStroke, emitUndo]);

  return { undo, redo };
}
