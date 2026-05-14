import { useState, useEffect } from "react";
import { X, Copy, Check, Globe, Lock, Edit3 } from "lucide-react";
import useCanvasStore from "../../store/canvasStore";
import axios from "axios";
import toast from "react-hot-toast";

export default function ShareModal({ isOpen, onClose }) {
  const { boardId, shareMode, shareId: storedShareId, setBoardInfo } = useCanvasStore();
  const [shareUrl, setShareUrl] = useState("");
  const [shareId, setShareId] = useState("");
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState(shareMode);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    setMode(shareMode);
  }, [shareMode]);

  // Restore existing share link when modal opens
  useEffect(() => {
    if (isOpen && storedShareId && shareMode !== "private") {
      const url = `${window.location.origin}/board/share/${storedShareId}`;
      setShareUrl(url);
      setShareId(storedShareId);
    }
  }, [isOpen, storedShareId, shareMode]);

  if (!isOpen) return null;

  const generateLink = async (shareType) => {
    setIsLoading(true);
    try {
      const res = await axios.post(`/api/boards/${boardId}/share`, {
        mode: shareType,
      });
      const url = `${window.location.origin}/board/share/${res.data.shareId}`;
      setShareUrl(url);
      setShareId(res.data.shareId);
      setBoardInfo({ shareMode: shareType, shareId: res.data.shareId });
    } catch (err) {
      toast.error("Failed to generate share link");
    } finally {
      setIsLoading(false);
    }
  };

  const makePrivate = async () => {
    setIsLoading(true);
    try {
      await axios.put(`/api/boards/${boardId}/share`, { mode: "private" });
      setMode("private");
      setShareUrl("");
      setShareId("");
      setBoardInfo({ shareMode: "private", shareId: null });
      toast.success("Board is now private");
    } catch (err) {
      toast.error("Failed to update settings");
    } finally {
      setIsLoading(false);
    }
  };

  const copyLink = () => {
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    toast.success("Link copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center animate-fadeIn"
      style={{ background: "rgba(0, 0, 0, 0.6)", backdropFilter: "blur(8px)" }}
      id="share-modal-overlay"
    >
      <div
        className="glass-strong rounded-2xl p-6 w-full max-w-md relative animate-scaleIn"
        style={{ boxShadow: "0 25px 60px rgba(0, 0, 0, 0.5)" }}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-white/5 transition-colors"
          style={{ color: "var(--color-dark-300)" }}
          id="share-modal-close"
        >
          <X size={18} />
        </button>

        <h2 className="text-lg font-bold mb-1" style={{ color: "#e2e2ea" }}>
          Share Board
        </h2>
        <p
          className="text-sm mb-5"
          style={{ color: "var(--color-dark-300)" }}
        >
          Choose how others can access this board
        </p>

        {/* Share options */}
        <div className="space-y-2 mb-5">
          {/* View only */}
          <button
            onClick={() => generateLink("view")}
            disabled={isLoading}
            className="w-full p-3 rounded-xl text-left flex items-center gap-3 transition-all"
            style={{
              background:
                mode === "view"
                  ? "rgba(16,185,129,0.1)"
                  : "var(--color-dark-700)",
              border:
                mode === "view"
                  ? "1px solid var(--color-accent-emerald)"
                  : "1px solid var(--color-dark-500)",
            }}
            id="share-view-btn"
          >
            <Globe
              size={18}
              style={{
                color:
                  mode === "view"
                    ? "var(--color-accent-emerald)"
                    : "var(--color-dark-300)",
              }}
            />
            <div>
              <div
                className="text-sm font-medium"
                style={{ color: "#e2e2ea" }}
              >
                View Only
              </div>
              <div
                className="text-xs"
                style={{ color: "var(--color-dark-300)" }}
              >
                Anyone with the link can view
              </div>
            </div>
          </button>

          {/* Edit access */}
          <button
            onClick={() => generateLink("edit")}
            disabled={isLoading}
            className="w-full p-3 rounded-xl text-left flex items-center gap-3 transition-all"
            style={{
              background:
                mode === "edit"
                  ? "rgba(245,158,11,0.1)"
                  : "var(--color-dark-700)",
              border:
                mode === "edit"
                  ? "1px solid var(--color-accent-amber)"
                  : "1px solid var(--color-dark-500)",
            }}
            id="share-edit-btn"
          >
            <Edit3
              size={18}
              style={{
                color:
                  mode === "edit"
                    ? "var(--color-accent-amber)"
                    : "var(--color-dark-300)",
              }}
            />
            <div>
              <div
                className="text-sm font-medium"
                style={{ color: "#e2e2ea" }}
              >
                Edit Access
              </div>
              <div
                className="text-xs"
                style={{ color: "var(--color-dark-300)" }}
              >
                Logged-in users with link can draw
              </div>
            </div>
          </button>

          {/* Private */}
          <button
            onClick={makePrivate}
            disabled={isLoading}
            className="w-full p-3 rounded-xl text-left flex items-center gap-3 transition-all"
            style={{
              background:
                mode === "private"
                  ? "rgba(244,63,94,0.1)"
                  : "var(--color-dark-700)",
              border:
                mode === "private"
                  ? "1px solid var(--color-accent-red)"
                  : "1px solid var(--color-dark-500)",
            }}
            id="share-private-btn"
          >
            <Lock
              size={18}
              style={{
                color:
                  mode === "private"
                    ? "var(--color-accent-red)"
                    : "var(--color-dark-300)",
              }}
            />
            <div>
              <div
                className="text-sm font-medium"
                style={{ color: "#e2e2ea" }}
              >
                Private
              </div>
              <div
                className="text-xs"
                style={{ color: "var(--color-dark-300)" }}
              >
                Only you can access
              </div>
            </div>
          </button>
        </div>

        {/* Share URL */}
        {shareUrl && (
          <div className="animate-slideUp">
            <span
              className="text-xs font-medium mb-2 block"
              style={{ color: "var(--color-dark-300)" }}
            >
              Share Link
            </span>
            <div
              className="flex items-center gap-2 p-2 rounded-xl"
              style={{
                background: "var(--color-dark-800)",
                border: "1px solid var(--color-dark-500)",
              }}
            >
              <input
                value={shareUrl}
                readOnly
                className="flex-1 bg-transparent text-sm outline-none truncate"
                style={{ color: "var(--color-dark-100)" }}
                id="share-url-input"
              />
              <button
                onClick={copyLink}
                className="p-2 rounded-lg transition-colors"
                style={{
                  background: copied
                    ? "rgba(16,185,129,0.15)"
                    : "var(--color-dark-600)",
                  color: copied
                    ? "var(--color-accent-green)"
                    : "var(--color-dark-200)",
                }}
                id="copy-link-btn"
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
