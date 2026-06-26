import { useEffect, useRef, useCallback } from "react";
import { io } from "socket.io-client";
import toast from "react-hot-toast";
import useAuthStore from "../store/authStore";
import useCanvasStore from "../store/canvasStore";
import { EVENTS } from "../utils/socketEvents";

const CURSOR_STALE_MS = 3000;

export default function useSocket(boardId) {
  const socketRef = useRef(null);
  const cursorTimersRef = useRef({});
  const hadConnectedRef = useRef(false);
  const initialConnectRef = useRef(true);
  const { token } = useAuthStore();
  const shareId = useCanvasStore((s) => s.shareId);

  const scheduleCursorStale = useCallback((userId) => {
    if (cursorTimersRef.current[userId]) {
      clearTimeout(cursorTimersRef.current[userId]);
    }
    cursorTimersRef.current[userId] = setTimeout(() => {
      useCanvasStore.getState().removeRemoteCursor(userId);
      delete cursorTimersRef.current[userId];
    }, CURSOR_STALE_MS);
  }, []);

  useEffect(() => {
    if (!boardId) return;

    const store = useCanvasStore.getState;

    const socket = io("/", {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });

    socketRef.current = socket;
    initialConnectRef.current = true;

    socket.on("connect", () => {
      if (hadConnectedRef.current && !initialConnectRef.current) {
        toast.success("Reconnected to board");
      }
      hadConnectedRef.current = true;
      initialConnectRef.current = false;
      store().setSaveStatus("saved");
      socket.emit(EVENTS.JOIN_BOARD, { boardId, shareId });
    });

    socket.on("disconnect", (reason) => {
      if (reason !== "io client disconnect") {
        store().setSaveStatus("error");
        toast.error("Connection lost — reconnecting...");
      }
    });

    socket.io.on("reconnect_failed", () => {
      toast.error("Could not reconnect. Refresh the page.");
    });

    socket.on(EVENTS.BOARD_STATE, (data) => {
      store().setStrokes(data.strokes || []);
    });

    socket.on(EVENTS.STROKE_START, (data) => {
      store().setRemoteStroke(data.strokeId, {
        ...data,
        points: data.point ? [data.point] : [],
      });
    });

    socket.on(EVENTS.STROKE_MOVE, (data) => {
      useCanvasStore.setState((state) => {
        const existing = state.remoteStrokes[data.strokeId];
        if (!existing) return state;
        return {
          remoteStrokes: {
            ...state.remoteStrokes,
            [data.strokeId]: {
              ...existing,
              points: [...(existing.points || []), data.point],
              ...(data.bounds && { bounds: data.bounds }),
              ...(data.end && { end: data.end }),
            },
          },
        };
      });
    });

    socket.on(EVENTS.STROKE_END, (data) => {
      store().removeRemoteStroke(data.strokeId);
      if (data.finalStroke) {
        store().addStroke(data.finalStroke);
      }
    });

    socket.on(EVENTS.STROKE_DELETE, ({ strokeId }) => {
      store().removeStroke(strokeId);
    });

    socket.on(EVENTS.CURSOR_MOVE, (data) => {
      store().setRemoteCursor(data.userId, { ...data, lastSeen: Date.now() });
      scheduleCursorStale(data.userId);
    });

    socket.on(EVENTS.USER_JOINED, ({ name, userId }) => {
      // Don't show toast for self
      const currentUser = useAuthStore.getState().user;
      if (currentUser && String(currentUser.id) === String(userId)) return;
      toast(`${name} joined`, { icon: "👋", duration: 2000 });
    });

    socket.on(EVENTS.USER_LEFT, ({ userId }) => {
      store().removeRemoteCursor(userId);
      if (cursorTimersRef.current[userId]) {
        clearTimeout(cursorTimersRef.current[userId]);
        delete cursorTimersRef.current[userId];
      }
    });

    socket.on(EVENTS.ROOM_USERS, (users) => {
      store().setConnectedUsers(users);
    });

    socket.on(EVENTS.UNDO, ({ strokeId }) => {
      store().removeStroke(strokeId);
    });

    socket.on(EVENTS.REDO, ({ strokeId, stroke }) => {
      if (stroke) store().addStroke(stroke);
    });

    socket.on(EVENTS.STROKE_UPDATE, ({ strokeId, updates }) => {
      store().updateStroke(strokeId, updates);
    });

    socket.on(EVENTS.VOTE_STICKY, ({ strokeId, votes }) => {
      store().updateStroke(strokeId, { votes });
    });

    socket.on(EVENTS.VIEWPORT_SYNC, ({ userId, viewport }) => {
      const followId = store().followUserId;
      if (followId && followId === userId) {
        store().setViewport(viewport);
      }
    });

    socket.on(EVENTS.BOARD_DELETED, () => {
      toast.error("This board was deleted");
      window.location.href = "/dashboard";
    });

    socket.on(EVENTS.SAVE_CONFIRMED, () => {
      store().setSaveStatus("saved");
    });

    socket.on(EVENTS.SAVE_ERROR, () => {
      store().setSaveStatus("error");
      toast.error("Failed to save stroke");
    });

    socket.on(EVENTS.BOARD_ERROR, ({ message }) => {
      console.error("Board socket error:", message);
      store().setSaveStatus("error");
      toast.error(message || "Board access denied");
    });

    return () => {
      hadConnectedRef.current = false;
      Object.values(cursorTimersRef.current).forEach(clearTimeout);
      cursorTimersRef.current = {};
      socket.emit(EVENTS.LEAVE_BOARD, { boardId });
      socket.disconnect();
      socketRef.current = null;
    };
  }, [boardId, token, shareId, scheduleCursorStale]);

  const emitStrokeStart = useCallback((data) => {
    socketRef.current?.emit(EVENTS.STROKE_START, data);
  }, []);

  const emitStrokeMove = useCallback((data) => {
    socketRef.current?.emit(EVENTS.STROKE_MOVE, data);
  }, []);

  const emitStrokeEnd = useCallback((data) => {
    useCanvasStore.getState().setSaveStatus("saving");
    socketRef.current?.emit(EVENTS.STROKE_END, data);
  }, []);

  const emitStrokeDelete = useCallback((strokeId) => {
    socketRef.current?.emit(EVENTS.STROKE_DELETE, { strokeId });
  }, []);

  const emitCursorMove = useCallback((data) => {
    socketRef.current?.emit(EVENTS.CURSOR_MOVE, data);
  }, []);

  const emitUndo = useCallback((strokeId) => {
    socketRef.current?.emit(EVENTS.UNDO, { strokeId });
  }, []);

  const emitRedo = useCallback((strokeId, stroke) => {
    socketRef.current?.emit(EVENTS.REDO, { strokeId, stroke });
  }, []);

  const emitStrokeUpdate = useCallback((strokeId, updates) => {
    socketRef.current?.emit(EVENTS.STROKE_UPDATE, { strokeId, updates });
  }, []);

  const emitFollowViewport = useCallback((targetUserId) => {
    socketRef.current?.emit(EVENTS.FOLLOW_VIEWPORT, { targetUserId });
  }, []);

  const emitViewportSync = useCallback((viewport) => {
    socketRef.current?.emit(EVENTS.VIEWPORT_SYNC, viewport);
  }, []);

  const emitVoteSticky = useCallback((strokeId) => {
    socketRef.current?.emit(EVENTS.VOTE_STICKY, { strokeId });
  }, []);

  return {
    socket: socketRef,
    emitStrokeStart,
    emitStrokeMove,
    emitStrokeEnd,
    emitStrokeDelete,
    emitCursorMove,
    emitUndo,
    emitRedo,
    emitStrokeUpdate,
    emitFollowViewport,
    emitViewportSync,
    emitVoteSticky,
  };
}
 
// Optimized listener attachments 
