import { Link, useNavigate, useSearchParams } from "react-router-dom";
import useAuthStore from "../store/authStore";

const messages = {
  not_configured: "Google sign-in is unavailable.",
  account_exists: "This email already has a Whiteboard account. Sign in with your password, then choose Connect Google in My boards.",
  access_denied: "Google sign-in was canceled.",
  email_unverified: "Google couldn't verify this account's email address. Try another Google account.",
  link_session_ended: "Sign in to Whiteboard again before connecting Google.",
  link_email_mismatch: "Choose the Google account that uses your Whiteboard email address.",
  google_already_linked: "That Google account is connected to another Whiteboard account.",
};

export default function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuthStore();
  const requested = params.get("returnTo");
  const returnTo = /^\/(?:board\/share\/[a-zA-Z0-9_-]{1,100}|dashboard)$/.test(requested || "") ? requested : "/dashboard";
  function retry() {
    navigate(returnTo === "/dashboard" && !user ? "/" : returnTo);
    if (!user) openAuthModal(() => navigate(returnTo));
  }
  return (
    <main className="board-gate">
      <section className="gate-card" aria-labelledby="auth-result">
        <h1 id="auth-result">Google sign-in</h1>
        <p role="alert">{messages[params.get("error")] || "Google sign-in did not complete. Please try again."}</p>
        <button className="btn-primary" onClick={retry}>{user ? "Go back" : "Back to sign in"}</button>
        <Link to="/">Home</Link>
      </section>
    </main>
  );
}
