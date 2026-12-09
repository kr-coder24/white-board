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
  MessagesSquare,
  Link2,
  X,
} from "lucide-react";
import axios from "axios";
import toast from "react-hot-toast";
import useAuthStore from "../../store/authStore";
import { BOARD_TEMPLATES } from "../../data/templates";
import { generateStrokeId } from "../../utils/drawingUtils";
import { googleAuthUrl } from "../../utils/googleAuth";

export default function Dashboard() {
  const [boards, setBoards] = useState([]);
  const [isCreating, setIsCreating] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [showTemplates, setShowTemplates] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const navigate = useNavigate();
  const { user, logout, requireAuth } = useAuthStore();

  useEffect(() => {
    fetchBoards();
  }, []);

  useEffect(() => {
    if (!user || user.googleConnected) return;
    const controller = new AbortController();
    axios.get("/api/auth/options", { signal: controller.signal })
      .then(({ data }) => setGoogleAvailable(data.google)).catch(() => {});
    return () => controller.abort();
  }, [user]);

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

  const createRoom = async () => {
    setCreatingRoom(true);
    try {
      const { data } = await axios.post("/api/boards", { kind: "room", name: "Untitled Room" });
      navigate(`/room/${data.board.id}`);
    } catch { toast.error("Failed to create room"); }
    finally { setCreatingRoom(false); }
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

  const handleLogout = async () => {
    if (await logout()) navigate("/");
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
    <div className="dashboard-workspace h-full overflow-auto">
      <header
        className="dashboard-header sticky top-0 z-20"
      >
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <a className="wordmark" href="/"><span><Pencil size={18} /></span> Whiteboard</a>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-3">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold text-white"
                style={{ background: user?.color || "var(--color-accent-emerald)" }}
              >
                {user?.name?.charAt(0).toUpperCase()}
              </div>
              <span className="text-sm font-medium hidden sm:block">
                {user?.name}
              </span>
            </div>
            {googleAvailable && !user?.googleConnected && <a className="btn-ghost flex items-center gap-1 text-xs" href={googleAuthUrl({ link: true })}>
              <Link2 size={14} /> Connect Google
            </a>}
            <button onClick={handleLogout} className="btn-ghost flex items-center gap-2 text-xs" id="dashboard-logout-btn">
              <LogOut size={14} />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
          <div>
            <h1 className="dashboard-title">My boards</h1>
            <p className="text-sm mt-1" style={{ color: "var(--color-dark-300)" }}>Boards and collaboration rooms</p>
          </div>
          <div className="flex flex-wrap gap-2">
          <button onClick={() => requireAuth(createRoom)} disabled={isCreating || creatingRoom} className="btn-ghost flex items-center gap-2">
            <MessagesSquare size={17} />{creatingRoom ? "Creating…" : "New Room"}
          </button>
          <button
            onClick={() => requireAuth(() => setShowTemplates(true))}
            disabled={isCreating || creatingRoom}
            className="btn-primary flex items-center gap-2"
            id="create-board-btn"
          >
            <Plus size={18} />
            {isCreating ? "Creating..." : "New Board"}
          </button>
          </div>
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
          </div>
        )}

        {!isLoading && boards.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 animate-fadeIn">
            {boards.map((board) => (
              <div
                key={board._id}
                onClick={() => navigate(`/${board.kind === "room" ? "room" : "board"}/${board._id}`)}
                className="board-card rounded-xl overflow-hidden cursor-pointer group"
                style={{ background: "white", border: "1px solid var(--color-glass-border)" }}
                id={`board-card-${board._id}`}
              >
                <div
                  className="h-36 flex items-center justify-center relative overflow-hidden"
                  style={{
                    background: board.thumbnail
                      ? `url(${board.thumbnail}) center/cover`
                      : "radial-gradient(#cbcede 1px, #f7f7fc 1px) center / 16px 16px",
                  }}
                >
                  {!board.thumbnail && <Pencil size={28} style={{ color: "var(--color-dark-500)" }} />}
                  <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }}>
                    <span className="text-sm font-medium text-white">{board.kind === "room" ? "Open Room" : "Open Board"}</span>
                  </div>
                </div>
                <div className="p-4">
                  <h3 className="font-semibold text-sm truncate mb-2">{board.name}</h3>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs" style={{ color: "var(--color-dark-300)" }}>
                      <Clock size={12} />
                      {formatDate(board.updatedAt)}
                    </div>
                    <div className="flex gap-1">
                      {board.kind === "room" && <span className="room-card-label"><MessagesSquare size={13} /> Room</span>}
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
