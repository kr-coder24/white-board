import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronDown, Download, MessageCircle, Pencil, Plus, Vote } from "lucide-react";
import axios from "axios";
import toast from "react-hot-toast";
import useCanvasStore from "../../store/canvasStore";
import useAuthStore from "../../store/authStore";
import { exportAsPng, exportAsJson, exportAsSvg, importFromJson } from "../../utils/exportUtils";
import { PAPER_COLORS } from "../../utils/boardAppearance";
import BoardReactions from "../Room/BoardReactions";

const SAVE_LABELS = { saved: "Saved", saving: "Saving…", connecting: "Connecting…", loading: "Loading board…", offline: "Offline", pending: "Edits pending", error: "Save failed" };

export default function Header({ onOpenShare, socketEmitters, isRoom, roomOpen, onToggleRoom }) {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const { boardId, boardName, isOwner, canEdit, connectedUsers, saveStatus, strokes, paper, followUserId, workshopMode,
    setBoardInfo, setFollowUserId, setWorkshopMode } = useCanvasStore();
  const [editName, setEditName] = useState(null);
  const [showExport, setShowExport] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const exportRef = useRef(null);
  const renameCancelled = useRef(false);

  useEffect(() => {
    if (!showExport) return;
    function dismiss(event) {
      if (event.key === "Escape" || (event.type === "pointerdown" && !exportRef.current?.contains(event.target))) setShowExport(false);
    }
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", dismiss);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", dismiss);
    };
  }, [showExport]);

  async function saveName() {
    const name = editName?.trim();
    setEditName(null);
    if (renameCancelled.current || !name || name === boardName) return;
    try {
      await axios.put(`/api/boards/${boardId}`, { name });
      setBoardInfo({ boardName: name });
    } catch {
      toast.error("Could not rename the board");
    }
  }

  function canLeave() {
    if (!["saving", "pending"].includes(useCanvasStore.getState().saveStatus)) return true;
    toast.error("Wait for your edits to save before leaving");
    return false;
  }

  async function processFile(action) {
    setShowExport(false);
    setFileBusy(true);
    try { await action(); }
    catch (error) { toast.error(error.response?.data?.message || error.message || "Could not process the file"); }
    finally { setFileBusy(false); }
  }

  async function importBoard() {
    if (!canLeave()) return;
    const imported = await importFromJson();
    if (!imported) return;
    const name = typeof imported.name === "string" ? imported.name.trim().slice(0, 120) : "";
    const { data } = await axios.post("/api/boards", { name: name || "Imported board", templateStrokes: imported.strokes });
    navigate(`/board/${data.board.id}`);
  }

  return (
    <header id="board-header" className="board-header">
      <div className="surface board-identity">
        <button className="icon-button" id="header-back-btn" aria-label="Leave board" title="My boards" onClick={() => { if (canLeave()) navigate("/dashboard"); }}><ArrowLeft size={18} /></button>
        <span className="panel-divider" />
        {editName !== null ? <input id="board-name-input" autoFocus aria-label="Board name" maxLength={120} value={editName} onChange={(event) => setEditName(event.target.value)} onBlur={saveName} onKeyDown={(event) => {
          if (event.key === "Escape") { renameCancelled.current = true; event.currentTarget.blur(); }
          if (event.key === "Enter") event.currentTarget.blur();
        }} /> : isOwner ? <button id="board-name-display" className="board-title" onClick={() => { renameCancelled.current = false; setEditName(boardName); }}>
          <span>{boardName}</span><Pencil size={13} />
        </button> : <span id="board-name-display" className="board-title"><span>{boardName}</span></span>}
        <div className="save-indicator" role="status"><span className={`save-dot ${saveStatus}`} /><span>{SAVE_LABELS[saveStatus]}</span></div>
      </div>
      <div className="surface board-actions">
        {connectedUsers.length > 0 && <div id="connected-users" className="board-presence" aria-label="People on this board">
          {connectedUsers.slice(0, 4).map((member) => <button key={member.userId} className="presence-avatar" style={{ "--avatar-color": member.color }} title={member.name} disabled={member.userId === user?.id} aria-pressed={followUserId === member.userId} aria-label={`Follow ${member.name}`} onClick={() => {
            const next = followUserId === member.userId ? null : member.userId;
            setFollowUserId(next);
            if (next) socketEmitters.requestViewport(next);
          }}>{member.name?.trim().slice(0, 1).toUpperCase()}</button>)}
          {connectedUsers.length > 4 && <span className="presence-more">+{connectedUsers.length - 4}</span>}
        </div>}
        {canEdit && <button className="icon-button action-button" aria-label="Vote" aria-pressed={workshopMode} title="Vote on sticky notes" onClick={() => setWorkshopMode(!workshopMode)}><Vote size={17} /><span>Vote</span></button>}
        <BoardReactions socket={socketEmitters.roomSocket} />
        {isRoom && <button className="icon-button action-button" aria-label="Room chat" aria-expanded={roomOpen} title="Room chat and voice" onClick={onToggleRoom}><MessageCircle size={17} /><span>Room</span></button>}
        <div className="file-menu-anchor" ref={exportRef}>
          <button className="icon-button action-button" id="header-export-btn" aria-label="File options" aria-expanded={showExport} disabled={fileBusy || saveStatus === "loading"} title="File options" onClick={() => setShowExport(!showExport)}><Download size={17} /><ChevronDown size={12} /></button>
          {showExport && saveStatus !== "loading" && <div className="surface file-menu">
            <button id="export-png-btn" onClick={() => processFile(() => exportAsPng(strokes, boardName, PAPER_COLORS[paper]))}>Download PNG</button>
            <button id="export-svg-btn" onClick={() => processFile(() => exportAsSvg(strokes, boardName, PAPER_COLORS[paper]))}>Download SVG</button>
            <button id="export-json-btn" onClick={() => processFile(() => exportAsJson(strokes, boardName))}>Download JSON</button>
            {canEdit && <button id="import-json-btn" onClick={() => processFile(importBoard)}>Import JSON as new board</button>}
          </div>}
        </div>
        {isOwner && <button className="btn-primary invite-button" id="header-share-btn" onClick={onOpenShare}><Plus size={17} /> Invite</button>}
      </div>
      {workshopMode && canEdit && <div className="surface vote-hint" role="status"><Vote size={16} /> Select a sticky note to add or remove your vote. <button onClick={() => setWorkshopMode(false)}>Done</button></div>}
    </header>
  );
}
