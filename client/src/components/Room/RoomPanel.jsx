import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { Headphones, MessageCircle, Mic, MicOff, Send, Sparkles, X } from "lucide-react";
import useRoomVoice from "../../hooks/useRoomVoice";
import { generateStrokeId } from "../../utils/drawingUtils";

const PAGE_SIZE = 40;

function ordered(current, incoming) {
  const messages = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) {
    const previous = messages.get(item.id);
    if (previous?.ai === "done" && item.ai !== "done") continue;
    if (previous?.ai === "failed" && item.ai === "pending") continue;
    messages.set(item.id, item);
  }
  return [...messages.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

function mergeLatest(current, incoming, hasMore = false) {
  const messages = ordered(current.messages, incoming);
  return { messages: messages.slice(-PAGE_SIZE), hasMore: hasMore || current.hasMore || messages.length > PAGE_SIZE };
}

export default function RoomPanel({ socket, boardId, shareId, canEdit, open, onClose }) {
  const [latest, setLatest] = useState({ messages: [], hasMore: false });
  const [history, setHistory] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [askAi, setAskAi] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(null);
  const historyRequest = useRef(null);
  const pendingMessage = useRef(null);
  const scroll = useRef(null);
  const scrollToLatest = useRef(true);
  const endpoint = `/api/rooms/${boardId}/messages`;
  const voice = useRoomVoice(socket, boardId, shareId);
  const { messages, hasMore } = history || latest;

  const loadLatest = useCallback(async (signal) => {
    try {
      const { data } = await axios.get(endpoint, { signal, params: { shareId } });
      setLatest((current) => mergeLatest(current, data.messages, data.hasMore));
    } catch (failure) {
      if (!signal?.aborted) setError(failure.response?.data?.message || "Couldn't load room messages.");
    }
  }, [endpoint, shareId]);

  async function loadOlder() {
    if (historyRequest.current || !messages.length) return;
    const controller = new AbortController();
    historyRequest.current = controller;
    setLoadingHistory(true);
    setError("");
    try {
      const { data } = await axios.get(endpoint, { signal: controller.signal, params: { shareId, before: messages[0].id } });
      setHistory(data);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.response?.data?.message || "Couldn't load room messages.");
    } finally {
      if (historyRequest.current === controller) {
        historyRequest.current = null;
        setLoadingHistory(false);
      }
    }
  }

  function backToLive() {
    historyRequest.current?.abort();
    historyRequest.current = null;
    setLoadingHistory(false);
    scrollToLatest.current = true;
    setHistory(null);
  }

  useEffect(() => {
    if (!socket) return;
    const controller = new AbortController();
    const reload = () => loadLatest(controller.signal);
    const receive = (message) => {
      scrollToLatest.current = !scroll.current || scroll.current.scrollHeight - scroll.current.scrollTop - scroll.current.clientHeight < 100;
      setLatest((current) => mergeLatest(current, [message]));
    };
    socket.on("room-message", receive).on("board-state", reload);
    window.addEventListener("focus", reload);
    reload();
    return () => {
      controller.abort();
      window.removeEventListener("focus", reload);
      socket.off("room-message", receive).off("board-state", reload);
      request.current?.abort();
      historyRequest.current?.abort();
    };
  }, [socket, loadLatest]);

  useEffect(() => {
    if (!scroll.current) return;
    if (history) scroll.current.scrollTop = 0;
    else if (scrollToLatest.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [history, messages, open]);

  async function send(event) {
    event.preventDefault();
    const text = prompt.trim();
    if (!text || sending) return;
    setError(""); setSending(true);
    const controller = new AbortController();
    request.current = controller;
    const useAi = canEdit && askAi;
    if (pendingMessage.current?.text !== text || pendingMessage.current?.askAi !== useAi) {
      pendingMessage.current = { id: generateStrokeId(), text, askAi: useAi };
    }
    try {
      const { data } = await axios.post(endpoint, pendingMessage.current, { params: { shareId }, signal: controller.signal });
      backToLive();
      setLatest((current) => mergeLatest(current, [data.message]));
      setPrompt("");
      pendingMessage.current = null;
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.response?.data?.message || "Couldn't send the message. Try again.");
    } finally { if (!controller.signal.aborted) setSending(false); }
  }

  return <>
    {!open && voice.status !== "idle" && <div className="surface room-voice-minibar" aria-label="Active room voice">
      <Headphones size={16} />
      {voice.status === "joined" && <button aria-label={voice.muted ? "Unmute microphone" : "Mute microphone"} className="icon-button" onClick={voice.toggleMute}>{voice.muted ? <MicOff size={16} /> : <Mic size={16} />}</button>}
      <button onClick={voice.leave}>Leave voice</button>
    </div>}
    <aside hidden={!open} className="surface room-panel" aria-labelledby="room-title">
      <header><h2 id="room-title"><MessageCircle size={17} /> Room chat</h2><button className="icon-button" aria-label="Close room chat" onClick={onClose}><X size={18} /></button></header>
      <section className="room-voice" aria-label="Room voice">
        <div><Headphones size={17} /><strong>{voice.status === "joined" ? `Voice · ${voice.people.length + 1} in call` : "Room voice"}</strong></div>
        {voice.status === "idle" && <button className="btn-ghost" onClick={voice.join}>Join voice</button>}
        {voice.status === "joining" && <button className="btn-ghost" onClick={voice.leave}>Cancel</button>}
        {voice.status === "joined" && <>
          <button className="icon-button" title={voice.muted ? "Unmute" : "Mute"} aria-label={voice.muted ? "Unmute microphone" : "Mute microphone"} onClick={voice.toggleMute}>{voice.muted ? <MicOff size={18} /> : <Mic size={18} />}</button>
          <button className="btn-ghost" onClick={voice.leave}>Leave</button>
        </>}
        {voice.people.length > 0 && <p className="room-voice-members">{voice.people.map((person) => `${person.name}${person.muted ? " (muted)" : ""}`).join(", ")}</p>}
        {voice.audioBlocked && <button className="btn-ghost" onClick={voice.enableAudio}>Enable audio</button>}
        {voice.error && <p className="room-error" role="alert">{voice.error}</p>}
      </section>
      <div className="room-transcript" ref={scroll} aria-live="polite">
        {history && <button className="room-load" onClick={backToLive}>Back to live messages</button>}
        {hasMore && <button className="room-load" disabled={loadingHistory} onClick={loadOlder}>{loadingHistory ? "Loading older messages…" : "Load older messages"}</button>}
        {!messages.length && <p className="room-empty">Say hello or ask the shared AI a question.</p>}
        {messages.map((message) => <article key={message.id} className="room-message">
          <strong>{message.name}{message.ai && <small> · Asked AI</small>}</strong><p>{message.text}</p>
          {message.ai && <div className="room-ai-answer"><Sparkles size={15} /><p>{message.reply || (message.ai === "failed" ? "AI couldn't respond. You can ask again." : "Thinking…")}</p></div>}
        </article>)}
      </div>
      <form className="room-composer" onSubmit={send}>
        {error && <p className="room-error" role="alert">{error}</p>}
        {canEdit && <label className="room-ask"><input type="checkbox" checked={askAi} disabled={sending} onChange={(event) => setAskAi(event.target.checked)} /><Sparkles size={14} /> Ask the shared AI</label>}
        <div><textarea rows={2} aria-label="Room message" placeholder={askAi && canEdit ? "Ask a question for everyone" : "Write a message"}
          maxLength={1400} value={prompt} disabled={sending} onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) send(event); }} />
          <button className="btn-primary" type="submit" aria-label="Send room message" disabled={sending || !prompt.trim()}><Send size={16} /></button></div>
      </form>
    </aside>
  </>;
}
