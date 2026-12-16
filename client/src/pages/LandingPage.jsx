import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, AudioLines, GitFork, Headphones, MessageCircle, MousePointer2, PenLine, Plus, RotateCcw, Smile, Sparkles } from "lucide-react";
import useAuthStore from "../store/authStore";

const demos = [
  { label: "Sketch", icon: PenLine, title: "What could we make?", notes: ["Start with\nthe small thing.", "Try one idea\nin ten minutes.", "Keep what\nworks ↗"], badge: "Maya is drawing" },
  { label: "Plan", icon: GitFork, title: "A plan for launch", notes: ["Map the\nuser journey", "Pick one\nexperiment", "Review the\nresults ↗"], badge: "Draft from a PDF" },
  { label: "Meet", icon: Headphones, title: "Bring the team in", notes: ["Leave a\nquick update", "Talk through\nthe next step", "Save what\nwe decided ↗"], badge: "3 people in voice" },
];
const features = [
  { icon: MousePointer2, title: "Draw together", description: "See live cursors and pen strokes while teammates sketch, edit text, or arrange sticky notes." },
  { icon: Sparkles, title: "Create with AI", description: "Ask questions, summarize a link, or turn an uploaded PDF into an editable flowchart." },
  { icon: AudioLines, title: "Talk in a room", description: "Start a room for live voice, saved messages, and one shared conversation with the AI." },
  { icon: Smile, title: "React in the moment", description: "Send a quick reaction while someone explains an idea, or use a vote to choose a sticky note." },
];
const notePositions = [[12, 36], [44, 31], [58, 60]];
const noteColors = ["yellow", "lilac", "mint"];
const directions = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, -3], ArrowDown: [0, 3] };
const sampleNotes = (mode) => demos[mode].notes.map((text, index) => ({ text, x: notePositions[index][0], y: notePositions[index][1] }));
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

export default function LandingPage() {
  const navigate = useNavigate();
  const { user, requireAuth } = useAuthStore();
  const [demo, setDemo] = useState(0);
  const [notes, setNotes] = useState(() => sampleNotes(0));
  const [selected, setSelected] = useState(null);
  const preview = useRef(null);
  const drag = useRef(null);
  const openWorkspace = () => requireAuth(() => navigate("/dashboard"));
  const example = demos[demo];
  const DemoIcon = example.icon;

  function reset(mode = demo) {
    setDemo(mode);
    setNotes(sampleNotes(mode));
    setSelected(null);
    drag.current = null;
  }

  function move(index, x, y) {
    setNotes((current) => current.map((note, at) => at === index
      ? { ...note, x: clamp(x, 2, 68), y: clamp(y, 15, 69) } : note));
  }

  function startMove(event, index, note) {
    if (event.button !== 0) return;
    const { width, height } = preview.current.getBoundingClientRect();
    drag.current = { index, pointer: event.pointerId, left: event.clientX, top: event.clientY, width, height, x: note.x, y: note.y };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(index);
  }

  function movePointer(event) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId) return;
    move(start.index, start.x + (event.clientX - start.left) * 100 / start.width, start.y + (event.clientY - start.top) * 100 / start.height);
  }

  function moveWithKeyboard(event, index, note) {
    const delta = directions[event.key];
    if (!delta) return;
    event.preventDefault();
    move(index, note.x + delta[0], note.y + delta[1]);
    setSelected(index);
  }

  function addNote() {
    if (notes.length >= 5) return;
    setSelected(notes.length);
    setNotes((current) => [...current, { text: "New idea", x: current.length === 3 ? 23 : 45, y: current.length === 3 ? 61 : 18 }]);
  }

  return <div className="landing-workspace">
    <header className="site-header">
      <a className="wordmark" href="/"><span><PenLine size={21} /></span> Sketchit</a>
      <nav className="landing-nav" aria-label="Home">
        <a className="landing-features-link" href="#features">Features</a>
        <button className="btn-ghost" onClick={openWorkspace}>{user ? "My boards" : "Sign in"}</button>
        {!user && <Link className="btn-primary" to="/signup">Create account</Link>}
      </nav>
    </header>
    <main>
      <div className="landing-main">
        <section className="landing-copy" aria-labelledby="landing-title">
          <h1 id="landing-title">Room for <em>big ideas.</em></h1>
          <p>Sketch with your team, turn a PDF into an editable diagram, or start a room to talk through the next step.</p>
          <div className="landing-actions">
            <button className="btn-primary" id="landing-getstarted-btn" onClick={openWorkspace}>{user ? "Open my boards" : "Start a board"}<ArrowRight size={18} /></button>
            <a className="landing-features-link" href="#preview">Try the board preview</a>
          </div>
        </section>
        <section className="landing-demo" id="preview" aria-label="Interactive whiteboard preview">
          <div className="landing-board" ref={preview}>
            <div className="landing-board-label"><DemoIcon size={14} /> {example.label} together</div>
            <div className="sample-title">{example.title}</div>
            {notes.map((note, index) => <button key={`${demo}-${index}`} type="button" className={`sample-note sample-note-${noteColors[index % noteColors.length]}`}
              style={{ left: `${note.x}%`, top: `${note.y}%`, zIndex: selected === index ? 2 : 1 }}
              aria-label={note.text.trim().replace(/\s+/g, " ") || "Blank note"} aria-pressed={selected === index}
              onPointerDown={(event) => startMove(event, index, note)} onPointerMove={movePointer}
              onLostPointerCapture={() => { drag.current = null; }} onClick={() => setSelected(index)}
              onKeyDown={(event) => moveWithKeyboard(event, index, note)}>
              {note.text || "Blank note"}
            </button>)}
            <div className="landing-demo-presence"><DemoIcon size={14} />{example.badge}</div>
          </div>
          <div className="landing-demo-controls" aria-label="Preview mode">
            {demos.map(({ label, icon: Icon }, index) => <button key={label} aria-pressed={index === demo} onClick={() => reset(index)}><Icon size={15} />{label}</button>)}
          </div>
          <div className="landing-preview-tools">
            <button className="btn-ghost" type="button" onClick={addNote} disabled={notes.length >= 5}><Plus size={14} /> Add note</button>
            {selected === null ? <p>Drag a note, or focus it and use the arrow keys.</p> : <input className="input-field" aria-label="Edit selected note" maxLength={65}
              value={notes[selected].text} onChange={(event) => setNotes((current) => current.map((note, index) => index === selected ? { ...note, text: event.target.value } : note))} />}
            <button className="btn-ghost" type="button" aria-label="Reset preview" onClick={() => reset()}><RotateCcw size={15} /></button>
          </div>
        </section>
      </div>
      <section className="landing-feature-area" id="features" aria-labelledby="feature-title">
        <div className="landing-section-heading"><h2 id="feature-title">From a first sketch to a shared plan.</h2><p>Use the canvas on its own, or start a room when the work needs a conversation.</p></div>
        <div className="landing-feature-grid">
          {features.map(({ icon: Icon, title, description }) => <article key={title}><span><Icon size={20} /></span><h3>{title}</h3><p>{description}</p></article>)}
        </div>
        <div className="landing-room-strip">
          <div><h2>Start with a board. Bring people into the room.</h2><p>Share a view or edit link, see who’s there, and keep the decisions on the canvas.</p></div>
          <div className="landing-room-icons" aria-hidden="true"><MousePointer2 size={22} /><MessageCircle size={22} /><Headphones size={22} /></div>
        </div>
      </section>
    </main>
  </div>;
}
