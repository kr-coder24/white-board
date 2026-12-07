import { useCallback } from "react";
import useCanvasStore from "../store/canvasStore";

export default function useHistory(emitDelete, emitRestore, emitUpdate) {
  const apply = useCallback((reverse) => {
    const state = useCanvasStore.getState();
    if (!state.canEdit) return;
    const entry = reverse ? state.popUndo() : state.popRedo();
    if (!entry) return;
    const actions = entry.actions ? [...entry.actions] : [entry];
    if (reverse) actions.reverse();
    for (const action of actions) {
      const { stroke, strokeId } = action;
      if (action.type === "update") {
        const updates = reverse ? action.before : action.after;
        state.updateStroke(strokeId, updates);
        emitUpdate(strokeId, updates);
      } else if ((action.type === "add") !== reverse) {
        state.addStroke(stroke);
        emitRestore(strokeId, stroke);
      } else {
        state.removeStroke(strokeId);
        emitDelete(strokeId);
      }
    }
  }, [emitDelete, emitRestore, emitUpdate]);

  const undo = useCallback(() => apply(true), [apply]);
  const redo = useCallback(() => apply(false), [apply]);
  return { undo, redo };
}
