import { Link, useParams } from "react-router-dom";
import { LockKeyhole, ArrowRight } from "lucide-react";
import { BoardEditor } from "./BoardPage";
import useAuthStore from "../store/authStore";

export default function SharedBoardPage() {
  const { shareId } = useParams();
  const { user, openAuthModal } = useAuthStore();
  if (!user) {
    return <main className="board-gate">
      <section aria-labelledby="shared-title" className="gate-card">
        <span className="gate-icon"><LockKeyhole size={22} /></span>
        <h1 id="shared-title">You have a board link.</h1>
        <p>Sign in or create an account to open the board.</p>
        <button className="btn-primary" onClick={() => openAuthModal()}>Sign in to continue <ArrowRight size={17} /></button>
        <Link to="/">Back to Whiteboard</Link>
      </section>
    </main>;
  }
  return <BoardEditor key={shareId} shareId={shareId} />;
}
