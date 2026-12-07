import useAuthStore from "../store/authStore";
import useCanvasStore from "../store/canvasStore";

export function canEditElement(stroke) {
  const { isOwner, canEdit } = useCanvasStore.getState();
  const user = useAuthStore.getState().user;
  return Boolean(stroke && user && canEdit && (isOwner || String(stroke.userId) === String(user.id)));
}

export function updateElement(stroke, updates, emit, original = stroke) {
  if (!canEditElement(stroke)) return;
  const state = useCanvasStore.getState();
  const before = Object.fromEntries(Object.keys(updates).map((key) => [key, key === "fontFamily" ? original.fontFamily || "sans" : original[key]]));
  state.updateStroke(stroke.strokeId, updates);
  state.pushUndo({ type: "update", strokeId: stroke.strokeId, before, after: updates });
  emit(stroke.strokeId, updates);
}
