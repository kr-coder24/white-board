import { Link, useNavigate, useSearchParams } from "react-router-dom";
import useAuthStore from "../store/authStore";
import { authDestination } from "../utils/googleAuth";

const messages = {
  not_configured: "Google sign-in is unavailable.",
  account_exists: "This email already has a Sketchit account. Sign in with your password, then choose Connect Google in My boards.",
  access_denied: "Google sign-in was canceled.",
  email_unverified: "Google couldn't verify this account's email address. Try another Google account.",
  link_session_ended: "Sign in to Sketchit again before connecting Google.",
  link_email_mismatch: "Choose the Google account that uses your Sketchit email address.",
  google_already_linked: "That Google account is connected to another Sketchit account.",
};

export default function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const returnTo = authDestination(params.get("returnTo"));
  const returnQuery = new URLSearchParams({ returnTo });
  function retry() {
    navigate(user ? returnTo : `/signin?${returnQuery}`, { replace: true });
  }
  return (
    <main className="board-gate">
      <section className="gate-card" aria-labelledby="auth-result">
        <h1 id="auth-result">Google sign-in</h1>
        <p role="alert">{messages[params.get("error")] || "Google sign-in did not complete. Please try again."}</p>
        <button className="btn-primary" onClick={retry}>{user ? "Go back" : "Back to sign in"}</button>
        {!user && <Link to={`/signup?${returnQuery}`}>Create an account with email</Link>}
        <Link to="/">Home</Link>
      </section>
    </main>
  );
}
