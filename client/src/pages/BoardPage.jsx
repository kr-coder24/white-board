import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import axios from "axios";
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
import useAuthStore from "../store/authStore";

const BoardAssistant = lazy(() => import("../components/BoardAssistant/BoardAssistant"));
const RoomPanel = lazy(() => import("../components/Room/RoomPanel"));

export function BoardEditor({ id, shareId }) {
  const [board, setBoard] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [showShare, setShowShare] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(null);
  const [roomOpen, setRoomOpen] = useState(true);
  const user = useAuthStore((state) => state.user);
  const { canEdit, isOwner, connectionError, shareMode, paper, viewport, followUserId } = useCanvasStore();
  const socket = useSocket(board?.id, shareId);
  const { emitViewportSync, emitUndo, emitRedo, emitStrokeUpdate } = socket;
  const { undo, redo } = useHistory(emitUndo, emitRedo, emitStrokeUpdate);
  useThumbnail(board?.id, isOwner);

  useEffect(() => {
    const controller = new AbortController();
    useCanvasStore.getState().resetCanvasState();
    const path = shareId ? `/api/share/${shareId}` : `/api/boards/${id}`;
    axios.get(path, { params: { includeStrokes: false }, signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      const details = data.board;
      useCanvasStore.getState().setBoardInfo({
        boardId: details.id, boardName: details.name, isOwner: details.isOwner,
        shareMode: details.shareMode, shareLinks: details.shareLinks || {},
      });
      setBoard(details);
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadError(error.response?.data?.message || "Could not load this board.");
    });
    return () => {
      controller.abort();
      useCanvasStore.getState().resetCanvasState();
    };
  }, [id, shareId]);

  useEffect(() => {
    if (followUserId) return;
    const timer = setTimeout(() => emitViewportSync(viewport), 100);
    return () => clearTimeout(timer);
  }, [viewport, emitViewportSync, followUserId]);

  useEffect(() => {
    if (!canEdit) return;
    const handleKeyDown = (event) => {
      const target = event.target;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "z" || key === "y") {
        event.preventDefault();
        if (key === "y" || event.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canEdit, undo, redo]);

  if (loadError || connectionError) {
    return (
      <main className="h-full flex flex-col items-center justify-center gap-4">
        <p role="alert">{loadError || connectionError}</p>
        <Link className="btn-primary" to={user ? "/dashboard" : "/"}>Go back</Link>
      </main>
    );
  }

  if (!board) {
    return <main className="h-full flex items-center justify-center" role="status">Loading board…</main>;
  }

  return (
    <div className="board-workspace" data-paper={paper}>
      <Header onOpenShare={() => setShowShare(true)} socketEmitters={socket} isRoom={board.kind === "room"}
        roomOpen={roomOpen} onToggleRoom={() => setRoomOpen((current) => !current)} />
      <Canvas socketEmitters={socket} onShowShortcuts={() => setShowShortcuts(true)} />
      {canEdit && <Toolbar onUndo={undo} onRedo={redo} assistantOpen={Boolean(assistantOpen)} onToggleAssistant={() => setAssistantOpen(!assistantOpen)} />}
      {canEdit && <PropertiesPanel emitStrokeUpdate={emitStrokeUpdate} />}
      {canEdit && <ColorPicker />}
      <ZoomControls onShowShortcuts={() => setShowShortcuts(true)} />
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}
      {canEdit && assistantOpen !== null && <Suspense fallback={null}>
        <BoardAssistant isOpen={assistantOpen} boardId={board.id} shareId={shareId}
          emitStrokeEnd={socket.emitStrokeEnd} onClose={() => setAssistantOpen(false)} />
      </Suspense>}
      {isOwner && <ShareModal isOpen={showShare} onClose={() => setShowShare(false)} />}
      {board.kind === "room" && <Suspense fallback={null}>
        <RoomPanel socket={socket.roomSocket} boardId={board.id} shareId={shareId} canEdit={canEdit}
          open={roomOpen} onClose={() => setRoomOpen(false)} />
      </Suspense>}
      {shareId && shareMode === "view" && (
        <div id="view-only-banner" className="view-only-banner" role="status">View only</div>
      )}
    </div>
  );
}

export default function BoardPage() {
  const { id } = useParams();
  return <BoardEditor key={id} id={id} />;
}
