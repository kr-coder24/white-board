import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { ArrowUp, Copy, ExternalLink, FileText, GitFork, Image, Link2, MessageCircle, Paperclip, Plus, Sparkles, X } from "lucide-react";
import { drawStroke, loadBoardImage } from "../../utils/drawingUtils";
import { readFlowchartAttachment } from "../../utils/flowchartAttachments";
import { layoutFlowchart } from "../../utils/flowchartLayout";
import { assistantNote, insertAssistantElements, rasterizeIllustration } from "../../utils/assistantBoard";

const modes = [{ id: "chat", label: "Chat", Icon: MessageCircle }, { id: "flowchart", label: "Flowchart", Icon: GitFork }, { id: "image", label: "Image", Icon: Image }];
const placeholders = { chat: "Ask a question or paste a link", flowchart: "Describe a process or attach a source", image: "Describe the image you want" };

function FlowchartPreview({ draft, layout }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas.getContext("2d");
    const scale = Math.min(canvas.width / layout.width, canvas.height / layout.height, 2.5);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.translate((canvas.width - layout.width * scale) / 2, (canvas.height - layout.height * scale) / 2);
    context.scale(scale, scale);
    for (const element of layout.elements) drawStroke(context, element);
  }, [layout]);
  return <div className="assistant-preview">
    <h3>{draft.title}</h3>
    <canvas ref={ref} width={760} height={420} role="img" aria-label={`${draft.title}, ${draft.nodes.length} steps and ${draft.edges.length} connections`} />
    <details><summary>Steps and source pages</summary>
      <ul>{draft.nodes.map(({ id, label, page }) => <li key={id}>{label}{page > 0 && <small> · Page {page}</small>}</li>)}</ul>
    </details>
  </div>;
}

export default function BoardAssistant({ isOpen, boardId, shareId, emitStrokeEnd, onClose }) {
  const input = useRef(null);
  const composer = useRef(null);
  const activeRequest = useRef(null);
  const transcript = useRef(null);
  const [mode, setMode] = useState("chat");
  const [prompt, setPrompt] = useState("");
  const [file, setFile] = useState(null);
  const [source, setSource] = useState(null);
  const [links, setLinks] = useState([]);
  const [linkEntry, setLinkEntry] = useState(null);
  const [includeBoard, setIncludeBoard] = useState(false);
  const [draft, setDraft] = useState(null);
  const [artwork, setArtwork] = useState(null);
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const layout = useMemo(() => draft ? layoutFlowchart(draft) : null, [draft]);

  useEffect(() => { if (isOpen) composer.current?.focus(); }, [isOpen]);
  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [messages, busy, error]);

  function close() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setBusy("");
    onClose();
  }

  function clearChat() {
    setPrompt(""); setFile(null); setSource(null); setLinks([]); setLinkEntry(null);
    setDraft(null); setArtwork(null); setMessages([]); setError(""); setMode("chat"); setIncludeBoard(false);
    composer.current?.focus();
  }

  function chooseAttachment(next) {
    setFile(next);
    setSource(null);
    setError("");
  }

  function attachLink() {
    try {
      const url = new URL(linkEntry.trim());
      if (url.protocol !== "https:" || url.username || url.password || url.port) throw new Error();
      url.hash = "";
      if (!links.includes(url.href) && links.length >= 2) return setError("Attach up to two links at a time.");
      setLinks((current) => [...new Set([...current, url.href])]);
      setLinkEntry(null);
      setError("");
    } catch { setError("Enter a public HTTPS link."); }
  }

  async function submit(event) {
    event.preventDefault();
    const request = prompt.trim();
    if (activeRequest.current || (!request && !file && !links.length)) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setError("");
    try {
      let context = source;
      if (file && !source) {
        setBusy("Reading attachment…");
        context = await readFlowchartAttachment(file, controller.signal);
        controller.signal.throwIfAborted();
        setSource(context);
      }
      setBusy(mode === "image" ? "Creating an image…" : "Working on your request…");
      const { data } = await axios.post(`/api/ai/boards/${encodeURIComponent(boardId)}/assistant`, {
        prompt: request, mode, links, includeBoard, source: context,
        draft: draft && { title: draft.title, nodes: draft.nodes, edges: draft.edges },
        history: messages.slice(-6).map(({ request, response }) => ({ request, response })),
      }, { params: { shareId }, signal: controller.signal });
      controller.signal.throwIfAborted();
      const notes = data.draft?.sourceNotes || data.sourceNotes || [];
      if (context && notes.length) {
        const pages = new Map(context.pages.map(({ page, text }) => [page, text]));
        for (const note of notes) pages.set(note.page, [pages.get(note.page), note.text].filter(Boolean).join("\n").slice(0, 8000));
        setSource({ ...context, pages: [...pages].map(([page, text]) => ({ page, text })),
          images: context.images.filter(({ page }) => !notes.some((note) => note.page === page)) });
      }
      const response = data.draft?.message || data.message;
      setMessages((previous) => [...previous.slice(-12), { request: request || (file ? `Use ${file.name}` : "Use the linked sources"), response,
        sources: data.sources || [], warnings: data.warnings || [], kind: data.kind }]);
      if (data.draft?.nodes.length) { setDraft(data.draft); setArtwork(null); }
      if (data.kind === "image") {
        setArtwork({ src: data.image || rasterizeIllustration(data.scene), title: data.scene?.title || "Generated image" });
        setDraft(null);
      }
      if (data.kind !== "chat") setMode(data.kind);
      setPrompt("");
      const mentioned = (request.match(/https:\/\/[^\s<>"']+/gi) || []).map((url) => url.replace(/[),.;!?]+$/, ""));
      if (mentioned.length) setLinks((current) => [...new Set([...current, ...mentioned.map((url) => new URL(url).href)])].slice(0, 2));
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.response?.data?.message || failure.message || "The assistant couldn't respond.");
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setBusy("");
      }
    }
  }

  function addNote(message) {
    if (insertAssistantElements(boardId, assistantNote(message), emitStrokeEnd)) toast.success("Added to board");
  }

  async function copy(message) {
    try { await navigator.clipboard.writeText(message); toast.success("Copied to clipboard"); }
    catch { toast.error("Could not copy this response"); }
  }

  async function insertImage() {
    try {
      const image = await loadBoardImage(artwork.src);
      const scale = Math.min(1, 520 / Math.max(image.naturalWidth, image.naturalHeight));
      const width = image.naturalWidth * scale;
      const height = image.naturalHeight * scale;
      if (insertAssistantElements(boardId, { width, height, elements: [{ type: "image", src: artwork.src,
        bounds: { x: 0, y: 0, w: width, h: height }, style: { opacity: 1 } }] }, emitStrokeEnd)) {
        setArtwork(null); close();
      }
    } catch { setError("Could not insert this image on the board."); }
  }

  function insertFlowchart() {
    if (insertAssistantElements(boardId, layout, emitStrokeEnd)) { setDraft(null); close(); }
  }

  return <aside className="board-assistant surface" hidden={!isOpen} aria-labelledby="assistant-title"
    onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
    <header className="assistant-header">
      <h2 id="assistant-title"><Sparkles size={19} /> Board assistant</h2>
      <div>
        <button className="icon-button" aria-label="New chat" title="New chat" disabled={Boolean(busy)} onClick={clearChat}><Plus size={17} /></button>
        <button className="icon-button" aria-label="Close board assistant" title="Close" onClick={close}><X size={19} /></button>
      </div>
    </header>
    <div className="assistant-modes" aria-label="Assistant modes">
      {modes.map(({ id, label, Icon }) => <button key={id} aria-pressed={mode === id} disabled={Boolean(busy)} onClick={() => setMode(id)}><Icon size={15} />{label}</button>)}
    </div>
    <div className="assistant-transcript" ref={transcript} aria-live="polite">
      {!messages.length && !busy && !error && <p className="assistant-start">Ask a question, attach a file, or bring in a link. Add responses or drafts to the board when they’re ready.</p>}
      {messages.map((turn, index) => <div className="assistant-exchange" key={index}>
        <p className="assistant-request">{turn.request}</p>
        <p className="assistant-response">{turn.response}</p>
        {turn.sources.length > 0 && <ul className="assistant-sources">{turn.sources.map(({ url, title }) => <li key={url}><a href={url} target="_blank" rel="noreferrer"><ExternalLink size={12} />{title}</a></li>)}</ul>}
        {turn.warnings.map((warning) => <p className="assistant-warning" key={warning}>{warning}</p>)}
        {turn.kind === "chat" && <div className="assistant-response-actions">
          <button onClick={() => copy(turn.response)}><Copy size={13} />Copy</button>
          <button onClick={() => addNote(turn.response)}><Plus size={13} />Add to board</button>
        </div>}
      </div>)}
      {draft && <FlowchartPreview draft={draft} layout={layout} />}
      {artwork && <div className="assistant-preview"><h3>{artwork.title}</h3><img src={artwork.src} alt={artwork.title} /></div>}
      {busy && <p className="assistant-response" role="status">{busy}</p>}
      {error && <p className="assistant-error" role="alert">{error}</p>}
    </div>
    <form className="assistant-form" onSubmit={submit}>
      {(file || links.length > 0) && <div className="assistant-attachments">
        {file && <div><FileText size={14} /><span title={file.name}>{file.name}</span><button type="button" aria-label="Remove attachment" disabled={Boolean(busy)} onClick={() => chooseAttachment(null)}><X size={13} /></button></div>}
        {links.map((url) => <div key={url}><Link2 size={14} /><span title={url}>{new URL(url).hostname}</span><button type="button" aria-label={`Remove link ${new URL(url).hostname}`} disabled={Boolean(busy)} onClick={() => setLinks((current) => current.filter((link) => link !== url))}><X size={13} /></button></div>)}
      </div>}
      {linkEntry !== null && <div className="assistant-link-entry">
        <input value={linkEntry} aria-label="Public HTTPS link" placeholder="https://…" onChange={(event) => setLinkEntry(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); attachLink(); } }} />
        <button className="btn-ghost" type="button" onClick={attachLink}>Add link</button>
      </div>}
      <div className="assistant-composer">
        <textarea ref={composer} aria-label="Message" rows={2} value={prompt} maxLength={1800} disabled={Boolean(busy)} placeholder={placeholders[mode]}
          onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
          }} />
        <div className="assistant-compose-actions">
          <input ref={input} type="file" hidden aria-label="Assistant attachment" accept="application/pdf,image/png,image/jpeg,image/webp,.pdf"
            onChange={(event) => { if (event.target.files[0]) chooseAttachment(event.target.files[0]); event.target.value = ""; }} />
          <button type="button" className="icon-button" aria-label="Attach PDF or image" title="Attach PDF or image" disabled={Boolean(busy)} onClick={() => input.current.click()}><Paperclip size={17} /></button>
          <button type="button" className="icon-button" aria-label="Attach link" title="Attach link" disabled={Boolean(busy)} onClick={() => setLinkEntry(linkEntry === null ? "" : null)}><Link2 size={17} /></button>
          <label><input type="checkbox" checked={includeBoard} disabled={Boolean(busy)} onChange={(event) => setIncludeBoard(event.target.checked)} />Use board text</label>
          <button type="submit" className="assistant-send" aria-label="Send message" title="Send" disabled={Boolean(busy) || (!prompt.trim() && !file && !links.length)}><ArrowUp size={17} /></button>
        </div>
      </div>
      {file && <p className="assistant-file-note">Relevant attachment content is sent to the AI provider. Up to 12 MB per file.</p>}
      {(draft || artwork) && <button type="button" className="btn-primary assistant-insert" disabled={Boolean(busy)} onClick={artwork ? insertImage : insertFlowchart}>Insert {artwork ? "image" : "flowchart"} on board</button>}
    </form>
  </aside>;
}
