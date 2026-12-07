import { create } from "zustand";

function readPreference(key) {
  try { return globalThis.localStorage?.getItem(key); } catch { return null; }
}

function savePreference(key, value) {
  try { globalThis.localStorage?.setItem(key, value); } catch { /* Keep the active preference in memory. */ }
}

const useCanvasStore = create((set, get) => ({
  // Current tool
  tool: "pen",
  setTool: (tool) => set({ tool }),

  // Stroke style
  strokeColor: "auto",
  strokeWidth: 2,
  opacity: 1,
  fillColor: "transparent",
  strokeStyle: "solid", // solid | dashed | dotted
  fontFamily: "sans",
  setFontFamily: (fontFamily) => set({ fontFamily }),
  paper: readPreference("wb_paper") === "black" ? "black" : "white",
  grid: ["dots", "lines", "off"].includes(readPreference("wb_grid")) ? readPreference("wb_grid") : "lines",
  setPaper: (paper) => { savePreference("wb_paper", paper); set({ paper }); },
  setGrid: (grid) => { savePreference("wb_grid", grid); set({ grid }); },
  setStrokeColor: (color) => set({ strokeColor: color }),
  setStrokeWidth: (width) => set({ strokeWidth: width }),
  setOpacity: (opacity) => set({ opacity }),
  setFillColor: (fillColor) => set({ fillColor }),
  setStrokeStyle: (strokeStyle) => set({ strokeStyle }),
  smartShapeEnabled: readPreference("wb_auto_shapes") !== "off",
  workshopMode: false,
  followUserId: null,
  setSmartShapeEnabled: (enabled) => {
    savePreference("wb_auto_shapes", enabled ? "on" : "off");
    set({ smartShapeEnabled: enabled });
  },
  setWorkshopMode: (v) => set({ workshopMode: v }),
  setFollowUserId: (id) => set({ followUserId: id }),

  // Viewport
  viewport: { offsetX: 0, offsetY: 0, scale: 1 },
  setViewport: (viewport) => set({ viewport }),
  resetViewport: () => set({ viewport: { offsetX: 0, offsetY: 0, scale: 1 } }),

  // Strokes
  strokes: [],
  setStrokes: (strokes) => set({ strokes }),
  addStroke: (stroke) => set((s) => ({
    strokes: s.strokes.some((element) => element.strokeId === stroke.strokeId)
      ? s.strokes.map((element) => element.strokeId === stroke.strokeId ? stroke : element)
      : [...s.strokes, stroke],
  })),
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
  // Currently drawing stroke
  activeStroke: null,
  setActiveStroke: (stroke) => set({ activeStroke: stroke }),

  // Remote active strokes (from other users)
  remoteStrokes: {},
  setRemoteStroke: (strokeId, stroke, cursor) =>
    set((s) => ({
      remoteStrokes: { ...s.remoteStrokes, [strokeId]: stroke },
      ...(cursor && { remoteCursors: { ...s.remoteCursors, [cursor.cursorId]: cursor } }),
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
  canEdit: false,
  connectionError: null,
  shareMode: "private",
  shareLinks: {},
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
      followUserId: null,
      workshopMode: false,
      tool: "pen",
      viewport: { offsetX: 0, offsetY: 0, scale: 1 },
      saveStatus: "connecting",
      connectionError: null,
      boardId: null,
      boardName: "Untitled Board",
      isOwner: false,
      canEdit: false,
      shareMode: "private",
      shareLinks: {},
    }),

  // Connected users
  connectedUsers: [],
  setConnectedUsers: (users) => set({ connectedUsers: users }),

  // Remote cursors
  remoteCursors: {},
  setRemoteCursor: (cursorId, cursor) =>
    set((s) => ({
      remoteCursors: { ...s.remoteCursors, [cursorId]: cursor },
    })),
  removeRemoteCursor: (cursorId) =>
    set((s) => {
      const { [cursorId]: _, ...rest } = s.remoteCursors;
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
