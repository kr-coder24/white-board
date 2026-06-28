import { useEffect, useState, useCallback } from "react";
import { useParams } from "react-router-dom";
import axios from "axios";
import toast from "react-hot-toast";

import Canvas from "../components/Canvas/Canvas";
import Toolbar from "../components/Toolbar/Toolbar";
import ColorPicker from "../components/ColorPicker/ColorPicker";
import Header from "../components/Header/Header";
import PropertiesPanel from "../components/PropertiesPanel/PropertiesPanel";

import useSocket from "../hooks/useSocket";
import useHistory from "../hooks/useHistory";
import useCanvasStore from "../store/canvasStore";
import useAuthStore from "../store/authStore";
import ZoomControls from "../components/ZoomControls/ZoomControls";

export default function SharedBoardPage() {
  const { shareId } = useParams();
  const [isLoading, setIsLoading] = useState(true);
  const [boardId, setBoardId] = useState(null);
  const { user, openAuthModal } = useAuthStore();
  const { resetCanvasState, setBoardInfo, canEdit, shareMode } = useCanvasStore();

  const loadSharedBoard = useCallback(async () => {
    try {
      const res = await axios.get(`/api/share/${shareId}`);
      const board = res.data.board;
      setBoardId(board.id);
      setBoardInfo({
        boardId: board.id,
        boardName: board.name,
        isOwner: board.isOwner,
        canEdit: board.canEdit,
        shareMode: board.shareMode,
        shareId: shareId,
      });
    } catch (err) {
      if (err.response?.status === 404) {
        toast.error("Shared board not found");
      } else if (err.response?.status === 403) {
        toast.error("This board is private");
      } else {
        toast.error("Failed to load board");
      }
    } finally {
      setIsLoading(false);
    }
  }, [shareId, setBoardInfo]);

  useEffect(() => {
    resetCanvasState();
    if (shareId) loadSharedBoard();
    return () => resetCanvasState();
  }, [shareId, resetCanvasState, loadSharedBoard]);

  // Auto-open auth modal for edit links when logged out
  useEffect(() => {
    if (!isLoading && shareMode === "edit" && !user && !canEdit) {
      openAuthModal(() => loadSharedBoard());
    }
  }, [isLoading, shareMode, user, canEdit, openAuthModal, loadSharedBoard]);

  const {
    emitStrokeStart,
    emitStrokeMove,
    emitStrokeEnd,
    emitStrokeDelete,
    emitCursorMove,
    emitUndo,
    emitRedo,
    emitStrokeUpdate,
  } = useSocket(boardId);

  const { undo, redo } = useHistory(emitUndo, emitRedo);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "z" && e.shiftKey) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [undo, redo]);

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center" style={{ background: "var(--color-dark-900)" }}>
        <div className="flex flex-col items-center gap-4 animate-fadeIn">
          <div
            className="w-12 h-12 border-3 border-t-transparent rounded-full animate-spin"
            style={{
              borderColor: "var(--color-accent-blue)",
              borderTopColor: "transparent",
            }}
          />
          <span className="text-sm" style={{ color: "var(--color-dark-300)" }}>
            Loading shared board...
          </span>
        </div>
      </div>
    );
  }

  const showViewOnlyBanner = !canEdit;

  return (
    <div className="h-full w-full relative overflow-hidden" style={{ background: "var(--color-dark-900)" }}>
      <Header onOpenShare={() => {}} />
      <Canvas
        socketEmitters={
          canEdit
            ? {
                emitStrokeStart,
                emitStrokeMove,
                emitStrokeEnd,
                emitStrokeDelete,
                emitCursorMove,
                emitStrokeUpdate,
              }
            : { emitCursorMove }
        }
      />
      {canEdit && <Toolbar onUndo={undo} onRedo={redo} />}
      {canEdit && <PropertiesPanel />}
      {canEdit && <ColorPicker />}
      <ZoomControls />

      {showViewOnlyBanner && (
        <div
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 glass-strong rounded-full px-5 py-2.5 flex items-center gap-2 animate-slideUp"
          style={{ boxShadow: "0 8px 32px rgba(0, 0, 0, 0.3)" }}
          id="view-only-banner"
        >
          <div
            className="w-2 h-2 rounded-full"
            style={{ background: "var(--color-accent-yellow)" }}
          />
          <span className="text-sm font-medium" style={{ color: "var(--color-dark-200)" }}>
            View only — {user ? "editing not allowed" : "sign in to edit"}
          </span>
          {!user && shareMode === "edit" && (
            <button
              onClick={() => openAuthModal(() => loadSharedBoard())}
              className="ml-2 text-sm font-semibold"
              style={{ color: "var(--color-accent-blue)" }}
              id="view-only-signin"
            >
              Sign In
            </button>
          )}
        </div>
      )}
    </div>
  );
}
 
// Render properties panel for editors 
