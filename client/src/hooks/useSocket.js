import { useEffect, useRef, useCallback, useMemo, useState } from "react";
import { io } from "socket.io-client";
import toast from "react-hot-toast";
import useAuthStore from "../store/authStore";
import useCanvasStore from "../store/canvasStore";
import { generateStrokeId } from "../utils/drawingUtils";
import { openOfflineEdits } from "../utils/offlineEdits";
import { resolveBoardImage } from "../utils/boardImages";

function pendingElement(stroke, pending, userId) {
  for (const { kind, updates, optimisticStroke, voted } of pending) {
    if (kind === "create" || kind === "restore") stroke = stroke || optimisticStroke;
    if (kind === "delete") stroke = null;
    if (kind === "update" && stroke) stroke = { ...stroke, ...updates };
    if (kind === "vote" && stroke) {
      const votes = (stroke.votes || []).filter((vote) => vote.userId !== userId);
      if (voted) votes.push({ userId });
      stroke = { ...stroke, votes };
    }
  }
  return stroke;
}

export default function useSocket(boardId, shareId) {
  const socketRef = useRef(null);
  const [roomSocket, setRoomSocket] = useState(null);
  const queueRef = useRef(null);
  const cursorEmitterRef = useRef(null);
  const sessionVersion = useAuthStore((state) => state.sessionVersion);

  useEffect(() => {
    if (!boardId) return;
    const store = useCanvasStore.getState;
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    const socket = io(import.meta.env.VITE_API_URL || undefined, { withCredentials: true, autoConnect: false });
    const committed = new Map();
    const queue = [];
    const drafts = openOfflineEdits(userId, boardId, shareId);
    const draftWrites = new Set();
    const previewTimers = new Map();
    let ready = false;
    let latestCursor;
    let cursorsDuringJoin = new Set();
    let writable = false;
    let disposed = false;
    let retryTimer;
    let sending = false;
    let failures = 0;
    let joinTimer;
    let generation = 0;
    let revision;
    let snapshot;
    let snapshotPaint;
    let storageWarning = false;

    socketRef.current = socket;
    setRoomSocket(socket);
    cursorEmitterRef.current = (point) => {
      latestCursor = point;
      if (ready && socket.connected) socket.emit("cursor-move", point);
    };
    store().setSaveStatus("connecting");
    useCanvasStore.setState({ canEdit: false, connectionError: null });

    function renderElement(strokeId) {
      const stroke = pendingElement(committed.get(strokeId), queue.filter((entry) => entry.strokeId === strokeId), userId);
      if (stroke) store().addStroke(stroke);
      else store().removeStroke(strokeId);
    }

    function renderBoard() {
      const ids = new Set([...committed.keys(), ...queue.map((entry) => entry.strokeId)]);
      const pending = new Map();
      for (const entry of queue) {
        if (!pending.has(entry.strokeId)) pending.set(entry.strokeId, []);
        pending.get(entry.strokeId).push(entry);
      }
      store().setStrokes([...ids].map((id) => pendingElement(committed.get(id), pending.get(id) || [], userId)).filter(Boolean));
    }

    function updateCommitted(strokeId, stroke) {
      if (stroke) committed.set(strokeId, resolveBoardImage(stroke, boardId, shareId));
      else committed.delete(strokeId);
    }

    function commit(strokeId, stroke) {
      updateCommitted(strokeId, stroke);
      clearPreview(strokeId);
      renderElement(strokeId);
    }

    function acceptRevision(next) {
      if (next === undefined) return true;
      const current = snapshot ? snapshot.revision : revision;
      if ((!ready && !snapshot) || next <= current) return false;
      if (next !== current + 1) {
        socket.disconnect().connect();
        return false;
      }
      if (snapshot) snapshot.revision = next;
      else revision = next;
      return true;
    }

    function resetSnapshot() {
      snapshot = undefined;
      clearTimeout(snapshotPaint);
      snapshotPaint = undefined;
    }

    function allowJoinTime() {
      clearTimeout(joinTimer);
      joinTimer = setTimeout(() => {
        store().setSaveStatus("offline");
        socket.disconnect().connect();
      }, 15000);
    }

    function paintSnapshot() {
      if (snapshotPaint) return;
      snapshotPaint = setTimeout(() => {
        snapshotPaint = undefined;
        if (!snapshot) return;
        const visible = new Map(snapshot.strokes);
        for (const [id, stroke] of snapshot.changes) {
          if (stroke) visible.set(id, stroke);
          else visible.delete(id);
        }
        store().setStrokes([...visible.values()]);
      }, 160);
    }

    function confirmAcknowledged() {
      const operation = queue[0];
      if (operation?.acknowledgedRevision === undefined || !Number.isSafeInteger(revision) || operation.acknowledgedRevision > revision) return;
      removeFirstEdit();
      renderElement(operation.strokeId);
      store().setSaveStatus(queue.length ? "saving" : "saved");
      flush();
    }

    function clearPreview(strokeId) {
      clearTimeout(previewTimers.get(strokeId));
      previewTimers.delete(strokeId);
      store().removeRemoteStroke(strokeId);
    }

    function schedulePreview(strokeId) {
      clearTimeout(previewTimers.get(strokeId));
      previewTimers.set(strokeId, setTimeout(() => clearPreview(strokeId), 4000));
    }

    function warnStorage() {
      if (disposed || storageWarning) return;
      storageWarning = true;
      toast.error("Offline edit storage is unavailable. Keep this tab open until edits are saved.");
    }

    function trackDraftWrite(promise) {
      const tracked = promise.catch(warnStorage).finally(() => draftWrites.delete(tracked));
      draftWrites.add(tracked);
      return tracked;
    }

    function forgetDraft(operation) {
      operation.discarded = true;
      if (operation.draftId !== undefined) trackDraftWrite(drafts.remove(operation.draftId));
    }

    function removeFirstEdit() {
      forgetDraft(queue.shift());
    }

    function flush() {
      if (disposed || !ready || !writable || !socket.connected || sending || retryTimer || !queue.length || queue[0].storing || queue[0].acknowledgedRevision !== undefined) return;
      const operation = queue[0];
      const version = generation;
      const { optimisticStroke, draftId, storing, ...payload } = operation;
      sending = true;
      store().setSaveStatus("saving");
      socket.timeout(8000).emit("board-operation", payload, (error, result) => {
        if (disposed || version !== generation) return;
        sending = false;
        if (error || result?.retryable) {
          store().setSaveStatus("pending");
          retryTimer = setTimeout(() => {
            retryTimer = undefined;
            flush();
          }, Math.min(8000, 500 * 2 ** failures++));
          return;
        }
        failures = 0;
        if (result?.ok && result.revision !== undefined) {
          // The ordered feed, including our own edit, is the source of confirmed state.
          operation.acknowledgedRevision = result.revision;
          if (ready) confirmAcknowledged();
          return;
        }
        removeFirstEdit();
        if (result?.ok) {
          commit(operation.strokeId, result.stroke);
          store().setSaveStatus(queue.length ? "saving" : "saved");
        } else {
          renderElement(operation.strokeId);
          useCanvasStore.setState({ saveStatus: "error", undoStack: [], redoStack: [] });
          toast.error(result?.message || "The edit could not be saved");
        }
        flush();
      });
    }

    function clearPending(discard = false) {
      generation++;
      sending = false;
      clearTimeout(retryTimer);
      retryTimer = undefined;
      if (discard) queue.forEach(forgetDraft);
      queue.length = 0;
    }

    function denyAccess(message) {
      clearTimeout(joinTimer);
      resetSnapshot();
      clearPending(true);
      ready = false;
      writable = false;
      committed.clear();
      useCanvasStore.setState({
        canEdit: false, connectionError: message, saveStatus: "error", strokes: [],
        remoteStrokes: {}, activeStroke: null, remoteCursors: {}, connectedUsers: [],
        selectedStrokeId: null, undoStack: [], redoStack: [],
      });
    }

    queueRef.current = (operation) => {
      if (!writable) return;
      const edit = { ...operation, operationId: generateStrokeId() };
      const pending = { ...edit, storing: true };
      queue.push(pending);
      store().setSaveStatus(ready ? "saving" : "pending");
      trackDraftWrite(drafts.put(edit).then(async (id) => {
        pending.draftId = id;
        if (pending.discarded) await drafts.remove(id);
      })).finally(() => {
        pending.storing = false;
        flush();
      });
    };

    socket.on("connect", () => {
      cursorsDuringJoin = new Set();
      socket.emit("join-board", { boardId, shareId, sinceRevision: revision, chunkedSnapshots: true, previewBatch: true });
      allowJoinTime();
    });

    socket.on("disconnect", () => {
      clearTimeout(joinTimer);
      if (snapshot) {
        resetSnapshot();
        renderBoard();
      }
      ready = false;
      store().setSaveStatus(queue.length ? "pending" : "offline");
      useCanvasStore.setState({ remoteStrokes: {}, remoteCursors: {}, connectedUsers: [] });
    });

    socket.on("connect_error", (error) => {
      if (error.message === "Session expired") useAuthStore.getState().clearSession();
      else store().setSaveStatus(queue.length ? "pending" : "offline");
    });
    socket.on("session-expired", () => {
      toast.error("Session expired. Sign in to continue.");
      useAuthStore.getState().clearSession();
    });
    socket.on("session-ended", () => useAuthStore.getState().clearSession());

    socket.on("board-load-start", ({ snapshotId, revision: initial }) => {
      resetSnapshot();
      snapshot = { id: snapshotId, next: 0, revision: initial, strokes: new Map(), changes: new Map() };
      ready = false;
      writable = false;
      useCanvasStore.setState({ canEdit: false, saveStatus: "loading" });
      allowJoinTime();
    });

    socket.on("board-load-chunk", ({ snapshotId, sequence, strokes }, acknowledge) => {
      if (!snapshot || snapshot.id !== snapshotId || sequence !== snapshot.next) return acknowledge(false);
      for (const stroke of strokes) snapshot.strokes.set(stroke.strokeId, resolveBoardImage(stroke, boardId, shareId));
      snapshot.next++;
      paintSnapshot();
      allowJoinTime();
      acknowledge(true);
    });

    socket.on("board-state", ({ strokes, changes, snapshotId, chunks, revision: latest, canWrite, isOwner, shareMode, shareLinks }) => {
      clearTimeout(joinTimer);
      if (snapshotId && snapshot?.id === snapshotId && snapshot.next === chunks && snapshot.revision === latest) {
        committed.clear();
        for (const [id, stroke] of snapshot.strokes) committed.set(id, stroke);
        for (const [id, stroke] of snapshot.changes) updateCommitted(id, stroke);
        resetSnapshot();
      } else if (strokes) {
        committed.clear();
        for (const stroke of strokes) updateCommitted(stroke.strokeId, stroke);
      } else if (changes && changes.length === latest - revision && changes.every((change, index) => change.revision === revision + index + 1)) {
        for (const { strokeId, stroke } of changes) updateCommitted(strokeId, stroke);
      } else {
        revision = undefined;
        socket.disconnect().connect();
        return;
      }
      revision = latest;
      ready = true;
      if (latestCursor) socket.emit("cursor-move", latestCursor);
      writable = canWrite;
      if (!canWrite) {
        if (queue.length) toast.error("Editing access changed. Pending edits were discarded.");
        clearPending(true);
      }
      renderBoard();
      useCanvasStore.setState({ canEdit: canWrite, isOwner, shareMode, shareLinks: shareLinks || {}, connectionError: null, saveStatus: queue.length ? "saving" : "saved" });
      confirmAcknowledged();
      flush();
    });

    socket.on("board-change", ({ strokeId, stroke, revision: next }) => {
      if (!acceptRevision(next)) return;
      if (snapshot) {
        snapshot.changes.set(strokeId, stroke && resolveBoardImage(stroke, boardId, shareId));
        paintSnapshot();
        return;
      }
      commit(strokeId, stroke);
      confirmAcknowledged();
    });
    socket.on("board-access", ({ canRead, canWrite, isOwner, shareMode, shareLinks, revision: next }) => {
      if (!acceptRevision(next)) return;
      if (!canRead) return denyAccess("This share link is no longer available.");
      if (snapshot) return;
      writable = canWrite;
      if (!canWrite) {
        if (queue.length) toast.error("Editing access changed. Pending edits were discarded.");
        clearPending(true);
        renderBoard();
        useCanvasStore.setState({ activeStroke: null, selectedStrokeId: null, undoStack: [], redoStack: [], saveStatus: "saved" });
      }
      useCanvasStore.setState({ canEdit: canWrite, isOwner, shareMode, shareLinks: shareLinks || {} });
      confirmAcknowledged();
    });
    socket.on("board-error", ({ message, retryable }) => {
      if (retryable) store().setSaveStatus(queue.length ? "pending" : "offline");
      else denyAccess(message);
    });
    socket.on("board-deleted", () => denyAccess("This board was deleted."));

    socket.on("stroke-start", ({ cursor, ...data }) => {
      if (!ready) return;
      if (cursor) cursorsDuringJoin?.add(cursor.cursorId);
      store().setRemoteStroke(data.strokeId, { ...data, cursor, points: [data.point], start: data.point }, cursor);
      schedulePreview(data.strokeId);
    });
    function movePreview(data) {
      const existing = store().remoteStrokes[data.strokeId];
      if (!ready || !existing) return;
      schedulePreview(data.strokeId);
      const cursor = existing.cursor && { ...existing.cursor, x: data.point.x, y: data.point.y };
      if (cursor) cursorsDuringJoin?.add(cursor.cursorId);
      store().setRemoteStroke(data.strokeId, {
        ...existing,
        ...(existing.type === "pen" && { points: [...existing.points, ...(data.points || [data.point])].slice(-10000) }),
        ...(data.bounds && { bounds: data.bounds }),
        ...(data.end && { end: data.end }),
      }, cursor);
    }
    socket.on("stroke-move", movePreview);
    socket.on("stroke-cancel", ({ strokeId }) => clearPreview(strokeId));

    function showCursor(data) {
      if (!ready) return;
      const id = data.cursorId || data.userId;
      cursorsDuringJoin?.add(id);
      store().setRemoteCursor(id, data);
    }
    socket.on("cursor-move", showCursor);
    socket.on("preview-batch", (entries) => {
      if (!ready) return;
      for (const { cursor, moves } of entries) {
        if (cursor.cursorId === socket.id) continue;
        for (const move of moves) movePreview(move);
        showCursor(cursor);
      }
    });
    socket.on("cursor-left", ({ cursorId }) => {
      cursorsDuringJoin?.add(cursorId);
      store().removeRemoteCursor(cursorId);
    });
    socket.on("user-left", ({ userId: leavingUser }) => store().removeRemoteCursor(leavingUser));
    socket.on("cursor-snapshot", (cursors) => {
      if (!ready || !cursorsDuringJoin) return;
      for (const cursor of cursors) {
        if (!cursorsDuringJoin.has(cursor.cursorId)) store().setRemoteCursor(cursor.cursorId, cursor);
      }
      cursorsDuringJoin = null;
    });
    socket.on("room-users", (users) => {
      const following = store().followUserId;
      if (following && !users.some((user) => user.userId === following)) store().setFollowUserId(null);
      store().setConnectedUsers(users);
    });
    socket.on("viewport-sync", ({ userId: presenterId, viewport }) => {
      if (store().followUserId === presenterId) store().setViewport(viewport);
    });
    socket.on("viewport-request", () => {
      if (!store().followUserId) socket.emit("viewport-sync", store().viewport);
    });

    const warnUnsaved = (event) => {
      if (!queue.some(({ draftId }) => draftId === undefined)) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnUnsaved);
    drafts.load().then((saved) => {
      if (!disposed) queue.push(...saved);
    }).catch(warnStorage).finally(() => {
      if (!disposed) socket.connect();
    });

    return () => {
      disposed = true;
      clearTimeout(joinTimer);
      resetSnapshot();
      clearPending();
      for (const timer of previewTimers.values()) clearTimeout(timer);
      window.removeEventListener("beforeunload", warnUnsaved);
      socket.removeAllListeners();
      socket.disconnect();
      void Promise.allSettled([...draftWrites]).then(() => drafts.close());
      socketRef.current = null;
      queueRef.current = null;
      cursorEmitterRef.current = null;
    };
  }, [boardId, shareId, sessionVersion]);

  const emitStrokeStart = useCallback((data) => {
    const socket = socketRef.current;
    if (socket?.connected) socket.emit("stroke-start", data);
  }, []);
  const emitStrokeMove = useCallback((data) => socketRef.current?.volatile.emit("stroke-move", data), []);
  const emitStrokeCancel = useCallback((strokeId) => {
    const socket = socketRef.current;
    if (socket?.connected) socket.emit("stroke-cancel", { strokeId });
  }, []);
  const emitCursorMove = useCallback((data) => {
    cursorEmitterRef.current?.(data);
  }, []);
  const emitViewportSync = useCallback((viewport) => socketRef.current?.volatile.emit("viewport-sync", viewport), []);
  const requestViewport = useCallback((userId) => socketRef.current?.emit("viewport-request", { userId }), []);
  const emitStrokeEnd = useCallback(({ strokeId, finalStroke }) => queueRef.current?.({ kind: "create", strokeId, stroke: finalStroke, optimisticStroke: finalStroke }), []);
  const emitStrokeDelete = useCallback((strokeId) => queueRef.current?.({ kind: "delete", strokeId }), []);
  const emitStrokeUpdate = useCallback((strokeId, updates) => queueRef.current?.({ kind: "update", strokeId, updates }), []);
  const emitRedo = useCallback((strokeId, stroke) => queueRef.current?.({ kind: "restore", strokeId, optimisticStroke: stroke }), []);
  const emitVoteSticky = useCallback((strokeId) => {
    const userId = useAuthStore.getState().user?.id;
    const state = useCanvasStore.getState();
    const stroke = state.strokes.find((item) => item.strokeId === strokeId);
    if (!userId || !stroke || !state.canEdit) return;
    const votes = stroke.votes || [];
    const voted = !votes.some((vote) => vote.userId === userId);
    state.updateStroke(strokeId, { votes: voted ? [...votes, { userId }] : votes.filter((vote) => vote.userId !== userId) });
    queueRef.current?.({ kind: "vote", strokeId, voted });
  }, []);

  return useMemo(() => ({ roomSocket, emitStrokeStart, emitStrokeMove, emitStrokeCancel, emitStrokeEnd, emitStrokeDelete, emitCursorMove, emitUndo: emitStrokeDelete, emitRedo, emitStrokeUpdate, emitViewportSync, emitVoteSticky, requestViewport }),
    [roomSocket, emitStrokeStart, emitStrokeMove, emitStrokeCancel, emitStrokeEnd, emitStrokeDelete, emitCursorMove, emitRedo, emitStrokeUpdate, emitViewportSync, emitVoteSticky, requestViewport]);
}
