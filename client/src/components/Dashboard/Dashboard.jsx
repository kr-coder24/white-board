import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  LayoutGrid,
  Clock,
  Trash2,
  Share2,
  LogOut,
  Pencil,
  X,
} from "lucide-react";
import axios from "axios";
import toast from "react-hot-toast";
import useAuthStore from "../../store/authStore";
import { BOARD_TEMPLATES } from "../../data/templates";
import { generateStrokeId } from "../../utils/drawingUtils";

export default function Dashboard() {
  const [boards, setBoards] = useState([]);
  const [isCreating, setIsCreating] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [showTemplates, setShowTemplates] = useState(false);
  const navigate = useNavigate();
  const { user, logout, requireAuth } = useAuthStore();

  useEffect(() => {
    fetchBoards();
  }, []);

  const fetchBoards = async () => {
    try {
      const res = await axios.get("/api/boards");
      setBoards(res.data.boards);
    } catch (err) {
      toast.error("Failed to load boards");
    } finally {
      setIsLoading(false);
    }
  };

  const createBoard = async (templateId = "blank") => {
    setIsCreating(true);
    setShowTemplates(false);
    try {
      const template = BOARD_TEMPLATES.find((t) => t.id === templateId) || BOARD_TEMPLATES[0];
      const templateStrokes = template.strokes.map((s) => ({
        ...s,
        strokeId: generateStrokeId(),
      }));
      const res = await axios.post("/api/boards", {
        name: template.id === "blank" ? "Untitled Board" : template.name,
        templateStrokes: templateStrokes.length ? templateStrokes : undefined,
      });
      navigate(`/board/${res.data.board.id}`);
    } catch (err) {
      toast.error("Failed to create board");
    } finally {
      setIsCreating(false);
    }
  };

  const deleteBoard = async (e, boardId) => {
    e.stopPropagation();
    if (!confirm("Delete this board? This cannot be undone.")) return;
    try {
      await axios.delete(`/api/boards/${boardId}`);
      setBoards(boards.filter((b) => b._id !== boardId));
      toast.success("Board deleted");
    } catch (err) {
      toast.error("Failed to delete board");
    }
  };

  const handleLogout = () => {
    logout();
    navigate("/");
  };

  const formatDate = (dateStr) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  return (
    <div className="h-full overflow-auto" style={{ background: "var(--color-dark-950)" }}>
      <header
        className="glass-strong sticky top-0 z-20"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{
                background: "linear-gradient(135deg, var(--color-accent-emerald), var(--color-accent-teal))",
              }}
            >
              <Pencil size={18} color="white" />
            </div>
            <h1 className="text-lg font-bold gradient-text">Whiteboard</h1>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-3">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold text-white"
                style={{ background: user?.color || "var(--color-accent-emerald)" }}
              >
                {user?.name?.charAt(0).toUpperCase()}
              </div>
              <span className="text-sm font-medium hidden sm:block" style={{ color: "var(--color-dark-100)" }}>
                {user?.name}
              </span>
            </div>
            <button onClick={handleLogout} className="btn-ghost flex items-center gap-2 text-xs" id="dashboard-logout-btn">
              <LogOut size={14} />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h2 className="text-2xl font-bold" style={{ color: "#e2e2ea" }}>My Boards</h2>
            <p className="text-sm mt-1" style={{ color: "var(--color-dark-300)" }}>
              {boards.length} board{boards.length !== 1 ? "s" : ""}
            </p>
          </div>
          <button
            onClick={() => requireAuth(() => setShowTemplates(true))}
            disabled={isCreating}
            className="btn-primary flex items-center gap-2"
            id="create-board-btn"
          >
            <Plus size={18} />
            {isCreating ? "Creating..." : "New Board"}
          </button>
        </div>

        {isLoading && (
          <div className="flex items-center justify-center py-20">
            <div
              className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin"
              style={{ borderColor: "var(--color-accent-emerald)", borderTopColor: "transparent" }}
            />
          </div>
        )}

        {!isLoading && boards.length === 0 && (
          <div className="text-center py-20 animate-fadeIn">
            <div className="w-20 h-20 mx-auto mb-6 rounded-2xl flex items-center justify-center" style={{ background: "var(--color-dark-800)" }}>
              <LayoutGrid size={32} style={{ color: "var(--color-dark-400)" }} />
            </div>
            <h3 className="text-lg font-semibold mb-2" style={{ color: "var(--color-dark-200)" }}>No boards yet</h3>
            <p className="text-sm mb-6" style={{ color: "var(--color-dark-400)" }}>Create your first whiteboard to start drawing</p>
            <button onClick={() => requireAuth(() => setShowTemplates(true))} className="btn-primary" id="empty-create-board-btn">
              <Plus size={16} className="inline mr-2" />
              Create Board
            </button>
          </div>
        )}

        {!isLoading && boards.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 animate-fadeIn">
            {boards.map((board) => (
              <div
                key={board._id}
                onClick={() => navigate(`/board/${board._id}`)}
                className="board-card rounded-xl overflow-hidden cursor-pointer group"
                style={{ background: "var(--color-dark-800)", border: "1px solid var(--color-dark-600)" }}
                id={`board-card-${board._id}`}
              >
                <div
                  className="h-36 flex items-center justify-center relative overflow-hidden"
                  style={{
                    background: board.thumbnail
                      ? `url(${board.thumbnail}) center/cover`
                      : "linear-gradient(135deg, var(--color-dark-700), var(--color-dark-600))",
                  }}
                >
                  {!board.thumbnail && <Pencil size={28} style={{ color: "var(--color-dark-500)" }} />}
                  <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }}>
                    <span className="text-sm font-medium text-white">Open Board</span>
                  </div>
                </div>
                <div className="p-4">
                  <h3 className="font-semibold text-sm truncate mb-2" style={{ color: "#e2e2ea" }}>{board.name}</h3>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs" style={{ color: "var(--color-dark-300)" }}>
                      <Clock size={12} />
                      {formatDate(board.updatedAt)}
                    </div>
                    <div className="flex gap-1">
                      {board.shareMode !== "private" && (
                        <div className="p-1.5 rounded-md" style={{ background: "rgba(16, 185, 129, 0.1)", color: "var(--color-accent-emerald)" }}>
                          <Share2 size={12} />
                        </div>
                      )}
                      <button
                        onClick={(e) => deleteBoard(e, board._id)}
                        className="p-1.5 rounded-md opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500/10"
                        style={{ color: "var(--color-accent-red)" }}
                        id={`delete-board-${board._id}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {showTemplates && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.6)" }}>
          <div className="glass-strong rounded-2xl p-6 w-full max-w-lg relative">
            <button onClick={() => setShowTemplates(false)} className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-white/5">
              <X size={18} />
            </button>
            <h2 className="text-lg font-bold mb-1" style={{ color: "var(--color-text-primary)" }}>Choose a Template</h2>
            <p className="text-sm mb-4" style={{ color: "var(--color-text-muted)" }}>Start faster with a pre-built layout</p>
            <div className="grid grid-cols-2 gap-3">
              {BOARD_TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => createBoard(t.id)}
                  disabled={isCreating}
                  className="p-4 rounded-xl text-left transition-all hover:scale-[1.02]"
                  style={{ background: "var(--color-dark-700)", border: "1px solid var(--color-dark-500)" }}
                >
                  <div className="font-medium text-sm mb-1" style={{ color: "var(--color-text-primary)" }}>{t.name}</div>
                  <div className="text-xs" style={{ color: "var(--color-text-muted)" }}>{t.description}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
