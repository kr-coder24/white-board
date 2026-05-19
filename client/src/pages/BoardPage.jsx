import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import axios from "axios";
import toast from "react-hot-toast";

import Canvas from "../components/Canvas/Canvas";
import Toolbar from "../components/Toolbar/Toolbar";
import ColorPicker from "../components/ColorPicker/ColorPicker";
import Header from "../components/Header/Header";
import ShareModal from "../components/ShareModal/ShareModal";
import ZoomControls from "../components/ZoomControls/ZoomControls";
import PropertiesPanel from "../components/PropertiesPanel/PropertiesPanel";
import ShortcutsModal from "../components/ShortcutsModal/ShortcutsModal";

import useSocket from "../hooks/useSocket";
import useHistory from "../hooks/useHistory";
import useThumbnail from "../hooks/useThumbnail";
import useCanvasStore from "../store/canvasStore";

export default function BoardPage() {
  const { id } = useParams();
  const [isLoading, setIsLoading] = useState(true);
  const [showShare, setShowShare] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const { resetCanvasState, setBoardInfo, isOwner, viewport } = useCanvasStore();

  const {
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
  } = useSocket(id);

  useThumbnail(id, isOwner);

  const { undo, redo } = useHistory(emitUndo, emitRedo);

  useEffect(() => {
    const t = setTimeout(() => emitViewportSync(viewport), 200);
    return () => clearTimeout(t);
  }, [viewport, emitViewportSync]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")
        return;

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

  useEffect(() => {
    resetCanvasState();

    const fetchBoard = async () => {
      try {
        const res = await axios.get(`/api/boards/${id}`);
        const board = res.data.board;
        setBoardInfo({
          boardId: board.id,
          boardName: board.name,
          isOwner: board.isOwner,
          canEdit: board.isOwner,
          shareMode: board.shareMode,
          shareId: board.shareId || null,
        });
      } catch (err) {
        toast.error("Failed to load board");
      } finally {
        setIsLoading(false);
      }
    };

    if (id) fetchBoard();

    return () => resetCanvasState();
  }, [id, setBoardInfo, resetCanvasState]);

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center" style={{ background: "var(--color-bg-primary)" }}>
        <div className="flex flex-col items-center gap-4 animate-fadeIn">
          <div
            className="w-12 h-12 border-3 border-t-transparent rounded-full animate-spin"
            style={{
              borderColor: "var(--color-accent-blue)",
              borderTopColor: "transparent",
            }}
          />
          <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            Loading board...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full relative overflow-hidden" style={{ background: "var(--color-bg-primary)" }}>
      <Header
        onOpenShare={() => setShowShare(true)}
        onFollowUser={(userId) => userId && emitFollowViewport(userId)}
      />
      <Canvas
        socketEmitters={{
          emitStrokeStart,
          emitStrokeMove,
          emitStrokeEnd,
          emitStrokeDelete,
          emitCursorMove,
          emitStrokeUpdate,
          emitViewportSync,
          emitVoteSticky,
        }}
        onShowShortcuts={() => setShowShortcuts(true)}
      />
      <Toolbar onUndo={undo} onRedo={redo} />
      <PropertiesPanel />
      <ColorPicker />
      <ZoomControls />
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}
      <ShareModal isOpen={showShare} onClose={() => setShowShare(false)} />
    </div>
  );
}
