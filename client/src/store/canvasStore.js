import { create } from "zustand";

function getDefaultStrokeColor() {
  if (typeof document !== "undefined") {
    const v = getComputedStyle(document.documentElement)
      .getPropertyValue("--color-default-stroke")
      .trim();
    if (v) return v;
  }
  return "#ffffff";
}

const useCanvasStore = create((set, get) => ({
  // Current tool
  tool: "pen",
  setTool: (tool) => set({ tool }),

  // Stroke style
  strokeColor: getDefaultStrokeColor(),
  strokeWidth: 2,
  opacity: 1,
  fillColor: "transparent",
  strokeStyle: "solid", // solid | dashed | dotted
  showGrid: true,
  setStrokeColor: (color) => set({ strokeColor: color }),
  setStrokeWidth: (width) => set({ strokeWidth: width }),
  setOpacity: (opacity) => set({ opacity }),
  setFillColor: (fillColor) => set({ fillColor }),
  setStrokeStyle: (strokeStyle) => set({ strokeStyle }),
  toggleShowGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  smartShapeEnabled: true,
  workshopMode: false,
  followUserId: null,
  setSmartShapeEnabled: (v) => set({ smartShapeEnabled: v }),
  setWorkshopMode: (v) => set({ workshopMode: v }),
  setFollowUserId: (id) => set({ followUserId: id }),

  // Viewport
  viewport: { offsetX: 0, offsetY: 0, scale: 1 },
  setViewport: (viewport) => set({ viewport }),
  resetViewport: () => set({ viewport: { offsetX: 0, offsetY: 0, scale: 1 } }),

  // Strokes
  strokes: [],
  setStrokes: (strokes) => set({ strokes }),
  addStroke: (stroke) => set((s) => ({ strokes: [...s.strokes, stroke] })),
  removeStroke: (strokeId) =>
    set((s) => ({
      strokes: s.strokes.filter((st) => st.strokeId !== strokeId),
    })),
  updateStroke: (strokeId, updates) =>
    set((s) => ({
      strokes: s.strokes.map((st) =>
        st.strokeId === strokeId ? { ...st, ...updates } : st
      ),
    })),
  bringToFront: (strokeId) =>
    set((s) => {
      const maxZ = Math.max(0, ...s.strokes.map((st) => st.zIndex ?? 0));
      return {
        strokes: s.strokes.map((st) =>
          st.strokeId === strokeId ? { ...st, zIndex: maxZ + 1 } : st
        ),
      };
    }),
  sendToBack: (strokeId) =>
    set((s) => {
      const minZ = Math.min(0, ...s.strokes.map((st) => st.zIndex ?? 0));
      return {
        strokes: s.strokes.map((st) =>
          st.strokeId === strokeId ? { ...st, zIndex: minZ - 1 } : st
        ),
      };
    }),

  // Currently drawing stroke
  activeStroke: null,
  setActiveStroke: (stroke) => set({ activeStroke: stroke }),

  // Remote active strokes (from other users)
  remoteStrokes: {},
  setRemoteStroke: (strokeId, stroke) =>
    set((s) => ({
      remoteStrokes: { ...s.remoteStrokes, [strokeId]: stroke },
    })),
  removeRemoteStroke: (strokeId) =>
    set((s) => {
      const { [strokeId]: _, ...rest } = s.remoteStrokes;
      return { remoteStrokes: rest };
    }),

  // Selection
  selectedStrokeId: null,
  setSelectedStrokeId: (id) => set({ selectedStrokeId: id }),

  // Board info
  boardId: null,
  boardName: "Untitled Board",
  isOwner: false,
  canEdit: true,
  shareMode: "private",
  shareId: null,
  setBoardInfo: (info) => set(info),

  resetCanvasState: () =>
    set({
      strokes: [],
      remoteStrokes: {},
      remoteCursors: {},
      activeStroke: null,
      selectedStrokeId: null,
      undoStack: [],
      redoStack: [],
      connectedUsers: [],
      viewport: { offsetX: 0, offsetY: 0, scale: 1 },
      saveStatus: "saved",
      boardId: null,
      boardName: "Untitled Board",
      isOwner: false,
      canEdit: true,
      shareMode: "private",
      shareId: null,
    }),

  // Connected users
  connectedUsers: [],
  setConnectedUsers: (users) => set({ connectedUsers: users }),

  // Remote cursors
  remoteCursors: {},
  setRemoteCursor: (userId, cursor) =>
    set((s) => ({
      remoteCursors: { ...s.remoteCursors, [userId]: cursor },
    })),
  removeRemoteCursor: (userId) =>
    set((s) => {
      const { [userId]: _, ...rest } = s.remoteCursors;
      return { remoteCursors: rest };
    }),

  // Save status
  saveStatus: "saved", // "saved" | "saving" | "error"
  setSaveStatus: (status) => set({ saveStatus: status }),

  // Undo/Redo stacks
  undoStack: [],
  redoStack: [],
  pushUndo: (action) =>
    set((s) => ({
      undoStack: [...s.undoStack, action],
      redoStack: [], // Clear redo on new action
    })),
  popUndo: () => {
    const { undoStack } = get();
    if (undoStack.length === 0) return null;
    const action = undoStack[undoStack.length - 1];
    set((s) => ({
      undoStack: s.undoStack.slice(0, -1),
      redoStack: [...s.redoStack, action],
    }));
    return action;
  },
  popRedo: () => {
    const { redoStack } = get();
    if (redoStack.length === 0) return null;
    const action = redoStack[redoStack.length - 1];
    set((s) => ({
      redoStack: s.redoStack.slice(0, -1),
      undoStack: [...s.undoStack, action],
    }));
    return action;
  },
}));

export default useCanvasStore;
 
// Dynamic stroke color default 
