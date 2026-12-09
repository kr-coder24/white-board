import { useEffect, useRef, useState } from "react";
import { SmilePlus } from "lucide-react";

const reactions = { like: ["👍", "Like"], heart: ["💜", "Heart"], celebrate: ["🎉", "Celebrate"], clap: ["👏", "Applause"] };

export default function BoardReactions({ socket }) {
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState([]);
  const timers = useRef(new Set());
  const number = useRef(0);
  const nextReaction = useRef(0);

  useEffect(() => {
    if (!socket) return;
    function show({ emoji, name, count }) {
      if (!Object.hasOwn(reactions, emoji)) return;
      const key = ++number.current;
      setRecent((items) => [...items.slice(-3), { emoji, name, count, key }]);
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        setRecent((items) => items.filter((item) => item.key !== key));
      }, 2800);
      timers.current.add(timer);
      if (timers.current.size > 12) {
        const oldest = timers.current.values().next().value;
        timers.current.delete(oldest); clearTimeout(oldest);
      }
    }
    const showBatch = (items) => items.forEach(show);
    socket.on("room-reactions", showBatch);
    return () => { socket.off("room-reactions", showBatch); timers.current.forEach(clearTimeout); timers.current.clear(); };
  }, [socket]);

  return <div className="board-reactions" onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>
    <button className="icon-button action-button" aria-label="Live reactions" aria-expanded={open} title="Live reactions" onClick={() => setOpen(!open)}><SmilePlus size={17} /></button>
    {open && <div className="surface reactions-picker" aria-label="Choose a reaction">
      {Object.entries(reactions).map(([id, [emoji, label]]) => <button key={id} aria-label={label} title={label} onClick={() => {
        if (socket?.connected && Date.now() >= nextReaction.current) { nextReaction.current = Date.now() + 900; socket.emit("room-reaction", id); }
        setOpen(false);
      }}>{emoji}</button>)}
    </div>}
    <div className="reactions-live" aria-live="polite">{recent.map(({ emoji, name, count, key }) => <div className="surface" key={key}><span>{reactions[emoji][0]}</span>{name}{count > 1 ? ` +${count - 1}` : ""}</div>)}</div>
  </div>;
}
