import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Share2,
  Download,
  Users,
  Check,
  Pencil,
} from "lucide-react";
import useCanvasStore from "../../store/canvasStore";
import ThemeToggle from "../ThemeToggle/ThemeToggle";
import useAuthStore from "../../store/authStore";
import { exportAsPng, exportAsJson, exportAsSvg, importFromJson } from "../../utils/exportUtils";
import axios from "axios";
import toast from "react-hot-toast";

function useClickOutside(ref, handler) {
  useEffect(() => {
    const listener = (e) => {
      if (!ref.current || ref.current.contains(e.target)) return;
      handler();
    };
    document.addEventListener("mousedown", listener);
    return () => document.removeEventListener("mousedown", listener);
  }, [ref, handler]);
}

export default function Header({ onOpenShare, onFollowUser }) {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const {
    boardId,
    boardName,
    isOwner,
    connectedUsers,
    remoteStrokes,
    saveStatus,
    strokes,
    followUserId,
    workshopMode,
    setBoardInfo,
    setStrokes,
    setFollowUserId,
    setWorkshopMode,
  } = useCanvasStore();
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(boardName);
  const [showExport, setShowExport] = useState(false);
  const inputRef = useRef(null);
  const exportRef = useRef(null);

  useClickOutside(exportRef, () => setShowExport(false));

  useEffect(() => {
    setEditName(boardName);
  }, [boardName]);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const saveName = async () => {
    setIsEditing(false);
    if (editName.trim() && editName !== boardName) {
      try {
        await axios.put(`/api/boards/${boardId}`, { name: editName.trim() });
        setBoardInfo({ boardName: editName.trim() });
      } catch (err) {
        toast.error("Failed to update board name");
        setEditName(boardName);
      }
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") saveName();
    if (e.key === "Escape") {
      setIsEditing(false);
      setEditName(boardName);
    }
  };

  const drawingUserIds = new Set(
    Object.values(remoteStrokes)
      .map((s) => s.userId)
      .filter(Boolean)
  );

  return (
    <header
      className="fixed top-0 left-0 right-0 z-30 glass-strong animate-slideDown"
      style={{
        borderBottom: "1px solid var(--color-header-border)",
        height: "52px",
      }}
      id="board-header"
    >
      <div className="h-full px-4 flex items-center justify-between">
        {/* Left */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/dashboard")}
            className="p-2 rounded-lg transition-colors hover:bg-white/5"
            style={{ color: "var(--color-dark-200)" }}
            id="header-back-btn"
          >
            <ArrowLeft size={18} />
          </button>

          {/* Board name */}
          {isEditing ? (
            <input
              ref={inputRef}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              onBlur={saveName}
              onKeyDown={handleKeyDown}
              className="bg-transparent border-b border-accent-emerald text-sm font-semibold outline-none px-1 py-0.5"
              style={{ color: "var(--color-text-primary)", minWidth: "120px" }}
              id="board-name-input"
            />
          ) : (
            <button
              onClick={() => isOwner && setIsEditing(true)}
              className="flex items-center gap-2 text-sm font-semibold hover:opacity-80 transition-opacity"
              style={{ color: "var(--color-text-primary)" }}
              id="board-name-display"
            >
              {boardName}
              {isOwner && (
                <Pencil size={12} style={{ color: "var(--color-dark-400)" }} />
              )}
            </button>
          )}

          {/* Save status */}
          <div className="save-indicator ml-2">
            <div className={`save-dot ${saveStatus}`} />
            <span>
              {saveStatus === "saved"
                ? "Saved"
                : saveStatus === "saving"
                ? "Saving..."
                : "Error"}
            </span>
          </div>
        </div>

        {/* Right */}
        <div className="flex items-center gap-2">
          {/* Connected users */}
          {connectedUsers.length > 0 && (
            <div className="flex items-center -space-x-2 mr-2" id="connected-users">
              {connectedUsers.slice(0, 5).map((u) => (
                <button
                  key={u.userId}
                  type="button"
                  onClick={() => {
                    if (u.userId === user?.id) return;
                    const next = followUserId === u.userId ? null : u.userId;
                    setFollowUserId(next);
                    onFollowUser?.(next);
                  }}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold text-white border-2 transition-transform"
                  style={{
                    background: u.color,
                    borderColor: followUserId === u.userId
                      ? "#fff"
                      : drawingUserIds.has(u.userId)
                      ? "#fff"
                      : "var(--color-dark-700)",
                    boxShadow:
                      followUserId === u.userId
                        ? "0 0 0 2px var(--color-accent-emerald)"
                        : drawingUserIds.has(u.userId)
                        ? `0 0 0 2px ${u.color}`
                        : "none",
                    transform: drawingUserIds.has(u.userId) ? "scale(1.1)" : "scale(1)",
                  }}
                  title={`${u.name}${followUserId === u.userId ? " (following)" : drawingUserIds.has(u.userId) ? " (drawing)" : " — click to follow"}`}
                >
                  {u.name?.charAt(0).toUpperCase()}
                </button>
              ))}
              {connectedUsers.length > 5 && (
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium border-2"
                  style={{
                    background: "var(--color-dark-600)",
                    borderColor: "var(--color-dark-700)",
                    color: "var(--color-dark-200)",
                  }}
                >
                  +{connectedUsers.length - 5}
                </div>
              )}
            </div>
          )}

          <ThemeToggle />

          <button
            onClick={() => setWorkshopMode(!workshopMode)}
            className="btn-ghost text-xs px-2"
            style={{
              color: workshopMode ? "var(--color-accent-emerald)" : "var(--color-dark-200)",
            }}
            title="Workshop mode — vote on sticky notes"
          >
            Workshop
          </button>

          {/* Share */}
          {isOwner && (
            <button
              onClick={onOpenShare}
              className="btn-ghost flex items-center gap-1.5 text-xs"
              id="header-share-btn"
            >
              <Share2 size={14} />
              Share
            </button>
          )}

          {/* Export dropdown */}
          <div className="relative" ref={exportRef}>
            <button
              onClick={() => setShowExport(!showExport)}
              className="btn-ghost flex items-center gap-1.5 text-xs"
              id="header-export-btn"
            >
              <Download size={14} />
              Export
            </button>
            {showExport && (
              <div
                className="absolute right-0 top-full mt-2 glass-strong rounded-xl p-1 animate-scaleIn"
                style={{
                  minWidth: "140px",
                  boxShadow: "0 8px 24px rgba(0,0,0,0.3)",
                }}
              >
                <button
                  onClick={() => {
                    exportAsPng(strokes);
                    setShowExport(false);
                  }}
                  className="w-full px-3 py-2 text-left text-sm rounded-lg transition-colors hover:bg-white/5"
                  style={{ color: "var(--color-dark-100)" }}
                  id="export-png-btn"
                >
                  Export as PNG
                </button>
                <button
                  onClick={() => {
                    exportAsJson(strokes, boardName);
                    setShowExport(false);
                  }}
                  className="w-full px-3 py-2 text-left text-sm rounded-lg transition-colors hover:bg-white/5"
                  style={{ color: "var(--color-dark-100)" }}
                  id="export-json-btn"
                >
                  Export as JSON
                </button>
                <button
                  onClick={() => {
                    importFromJson((imported) => {
                      setStrokes(imported);
                      toast.success("Board imported");
                    });
                    setShowExport(false);
                  }}
                  className="w-full px-3 py-2 text-left text-sm rounded-lg transition-colors hover:bg-white/5"
                  style={{ color: "var(--color-dark-100)" }}
                  id="import-json-btn"
                >
                  Import JSON
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
 
// Added click-outside logic 
