import { useEffect, useRef, useState } from "react";
import { Copy, Eye, Link2, LockKeyhole, Pencil, X } from "lucide-react";
import axios from "axios";
import QRCode from "qrcode";
import useCanvasStore from "../../store/canvasStore";

const modes = [
  { id: "view", title: "Can view", description: "Look around and follow the board live.", icon: Eye },
  { id: "edit", title: "Can edit", description: "Add elements and edit their own work.", icon: Pencil },
];

export default function ShareModal({ isOpen, onClose }) {
  const { boardId, shareLinks, setBoardInfo } = useCanvasStore();
  const [mode, setMode] = useState("view");
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(null);
  const [notice, setNotice] = useState(null);
  const dialog = useRef(null);
  const urlInput = useRef(null);
  const shareId = shareLinks[mode];
  const url = shareId ? new URL(`/board/share/${shareId}`, window.location.origin).href : "";

  useEffect(() => {
    if (isOpen && !dialog.current?.open) dialog.current?.showModal();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !url) return;
    let active = true;
    QRCode.toDataURL(url, { width: 216, margin: 3, errorCorrectionLevel: "M" }).then((image) => {
      if (active) setQr({ url, image });
    }).catch(() => { if (active) setQr(null); });
    return () => { active = false; };
  }, [isOpen, url]);

  async function change(action) {
    setBusy(true);
    setNotice(null);
    const endpoint = `/api/boards/${boardId}/share`;
    try {
      const response = action === "create"
        ? await axios.post(endpoint, { mode })
        : await axios.delete(`${endpoint}/${mode}`);
      setBoardInfo({ shareMode: response.data.shareMode, shareLinks: response.data.shareLinks });
      if (action === "revoke") setNotice({ mode, message: "Link revoked" });
    } catch (error) {
      setNotice({ mode, message: error.response?.data?.message || "Could not update the link" });
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice({ mode, url, message: "Copied" });
    } catch {
      urlInput.current?.select();
      setNotice({ mode, message: "Link selected. Press Ctrl+C or Command+C to copy." });
    }
  }

  if (!isOpen) return null;

  return (
    <dialog id="share-modal-overlay" className="share-dialog" ref={dialog} onClose={onClose} aria-labelledby="share-title" onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div className="share-content">
        <header className="share-heading">
          <span className="share-mark"><Link2 size={20} /></span>
          <div><h2 id="share-title">Invite collaborators</h2><p>Share a link with the access you want to give.</p></div>
          <button className="icon-button" id="share-modal-close" aria-label="Close sharing" onClick={() => dialog.current.close()}><X size={19} /></button>
        </header>
        <div className="share-columns">
          <div className="share-options" role="group" aria-label="Link permission">
            {modes.map(({ id, title, description, icon: Icon }) => (
              <button key={id} id={`share-${id}-btn`} className="share-option" aria-pressed={mode === id} disabled={busy} onClick={() => setMode(id)}>
                <Icon size={19} /><span><strong>{title}</strong><small>{description}</small></span>
              </button>
            ))}
            <p className="share-signin"><LockKeyhole size={16} /> Everyone signs in before the board opens.</p>
          </div>
          <section className="share-preview" aria-label={`${mode === "view" ? "View" : "Edit"} link`}>
            {url ? <>
              {qr?.url === url && <img className="share-qr" src={qr.image} alt={`${mode === "view" ? "View" : "Edit"} link QR code`} width="132" height="132" />}
              <label className="sr-only" htmlFor="share-url-input">Share link</label>
              <input id="share-url-input" ref={urlInput} value={url} readOnly onFocus={(event) => event.target.select()} />
              <div className="share-actions">
                <button className="btn-primary" onClick={copyLink}><Copy size={15} /> {notice?.url === url ? "Copied" : "Copy link"}</button>
                <button className="text-danger" disabled={busy} onClick={() => change("revoke")}>Revoke link</button>
              </div>
            </> : <>
              <Link2 size={27} className="share-empty-icon" />
              <button className="btn-primary" disabled={busy} onClick={() => change("create")}>Create {mode} link</button>
            </>}
            {notice?.mode === mode && (!notice.url || notice.url === url) && <p className="text-xs" role="status">{notice.message}</p>}
          </section>
        </div>
      </div>
    </dialog>
  );
}
