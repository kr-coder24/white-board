import { useState, useEffect } from "react";
import { X, Mail, Lock, User } from "lucide-react";
import axios from "axios";
import { Link, Navigate, useLocation } from "react-router-dom";
import useAuthStore from "../../store/authStore";
import { authDestination, googleAuthUrl } from "../../utils/googleAuth";

export default function AuthModal({ page }) {
  const { user, showAuthModal, closeAuthModal, login, register, isLoading, error, errorCode, clearAuthError } =
    useAuthStore();
  const location = useLocation();
  const returnTo = authDestination(page ? new URLSearchParams(location.search).get("returnTo") : location.pathname);
  const returnQuery = new URLSearchParams({ returnTo });
  const [mode, setMode] = useState(page || "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [options, setOptions] = useState(null);
  const [challengeId, setChallengeId] = useState("");
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [verificationSent, setVerificationSent] = useState(false);

  useEffect(() => {
    if (!page && !showAuthModal) return;
    const controller = new AbortController();
    axios.get("/api/auth/options", { signal: controller.signal }).then(({ data }) => setOptions(data))
      .catch(() => { if (!controller.signal.aborted) setFeedback("Couldn't load account options. Reload the page to try again."); });
    return () => controller.abort();
  }, [showAuthModal, page]);

  if (!page && !showAuthModal) return null;
  if (page && user) return <Navigate to={returnTo} replace />;

  const verifiedSignup = mode === "register" && options?.emailSignUp === "verify";
  const canRegister = ["verify", "local", "firebase"].includes(options?.emailSignUp);
  const registerDisabled = mode === "register" && !canRegister;
  const Container = page ? "main" : "div";
  const Title = page ? "h1" : "h2";
  const titleId = page ? "account-page-title" : "auth-title";

  async function sendCode() {
    if (sending) return;
    clearAuthError();
    setFeedback("");
    setSending(true);
    try {
      const { data } = await axios.post("/api/auth/email/send-code", { email });
      setChallengeId(data.challengeId);
      setCode("");
    } catch (failure) {
      setFeedback(failure.response?.data?.message || "Couldn't send a verification code.");
    } finally { setSending(false); }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (registerDisabled || sending || isLoading) return;
    setFeedback("");
    if (mode === "login") {
      if (await login(email, password)) setPassword("");
    } else if (verifiedSignup && !challengeId) {
      if (new TextEncoder().encode(password).length > 72) setFeedback("Use a password of at most 72 bytes.");
      else await sendCode();
    } else {
      const result = await register(name, email, password, verifiedSignup ? { challengeId, code } : undefined);
      if (result === "verification_required") {
        setPassword("");
        setVerificationSent(true);
      } else if (result) {
        switchMode("login");
      }
    }
  }

  async function resendVerification() {
    setSending(true);
    setFeedback("");
    try {
      await axios.post("/api/auth/email/resend-verification", { email, password });
      clearAuthError();
      setPassword("");
      setVerificationSent(true);
    } catch (failure) {
      setFeedback(failure.response?.data?.message || "Couldn't send a verification link.");
    } finally {
      setSending(false);
    }
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setPassword("");
    setChallengeId("");
    setCode("");
    setFeedback("");
    setVerificationSent(false);
    clearAuthError();
  }

  function close() {
    switchMode("login");
    closeAuthModal();
  }

  return (
    <Container
      className={page ? "board-gate min-h-dvh" : "fixed inset-0 z-50 flex items-center justify-center animate-fadeIn overflow-y-auto"}
      style={page ? undefined : { background: "#26253f55" }}
    >
      <div
        className="surface rounded-2xl p-8 w-[calc(100%-28px)] max-w-md relative animate-scaleIn"
        role={page ? undefined : "dialog"}
        aria-modal={page ? undefined : "true"}
        aria-labelledby={titleId}
      >
        {page ? <Link className="btn-ghost text-sm inline-flex mb-4" to="/">Back to Sketchit</Link> : (
        <button
          onClick={close}
          disabled={sending || isLoading}
          className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-dark-600 transition-colors"
          style={{ color: "var(--color-dark-300)" }}
          id="auth-modal-close"
          aria-label="Close sign-in"
        >
          <X size={18} />
        </button>)}

        <div className="text-center mb-6">
          <Title className="text-2xl font-bold mb-1" id={titleId} style={{ fontFamily: "var(--font-display)" }}>
            {mode === "login" ? "Welcome Back" : "Create Account"}
          </Title>
          <p className="text-sm" style={{ color: "var(--color-dark-200)" }}>
            {mode === "login"
              ? "Sign in to open your workspace"
              : "Create a Sketchit account with your email and password"}
          </p>
        </div>

        {options?.google && page !== "register" && (
          <>
            <button
              type="button"
              onClick={() => window.location.assign(googleAuthUrl({ returnTo }))}
              disabled={sending || isLoading}
              className="w-full flex items-center justify-center gap-3 py-2.5 rounded-xl text-sm font-medium mb-4 transition-all hover:opacity-90"
              style={{
                background: "var(--color-dark-700)",
                border: "1px solid var(--color-dark-500)",
                color: "var(--color-text-primary)",
              }}
              id="auth-google-btn"
            >
              <svg width="18" height="18" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              Continue with Google
            </button>
            <div className="flex items-center gap-3 mb-4">
              <div className="flex-1 h-px" style={{ background: "var(--color-dark-500)" }} />
              <span className="text-xs" style={{ color: "var(--color-dark-300)" }}>or</span>
              <div className="flex-1 h-px" style={{ background: "var(--color-dark-500)" }} />
            </div>
          </>
        )}

        {!page && canRegister && <div
          className="flex gap-1 mb-6 p-1 rounded-xl"
          style={{ background: "var(--color-dark-800)" }}
        >
          <button
            onClick={() => switchMode("login")}
            disabled={sending || isLoading}
            className="flex-1 py-2 rounded-lg text-sm font-medium transition-all"
            style={{
              background: mode === "login" ? "var(--accent-wash)" : "transparent",
              color: mode === "login" ? "var(--primary)" : "var(--color-text-muted)",
            }}
            id="auth-tab-login"
            aria-pressed={mode === "login"}
          >
            Sign In
          </button>
          <button
            onClick={() => switchMode("register")}
            disabled={sending || isLoading}
            className="flex-1 py-2 rounded-lg text-sm font-medium transition-all"
            style={{
              background: mode === "register" ? "var(--accent-wash)" : "transparent",
              color: mode === "register" ? "var(--primary)" : "var(--color-text-muted)",
            }}
            id="auth-tab-register"
            aria-pressed={mode === "register"}
          >
            Create Account
          </button>
        </div>}

        {(error || feedback) && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-lg text-sm animate-slideDown flex items-center justify-center font-medium"
            style={{
              background: "rgba(244, 63, 94, 0.1)",
              border: "1px solid rgba(244, 63, 94, 0.2)",
              color: "var(--color-accent-red)",
            }}
          >
            {feedback || error}
          </div>
        )}

        {page === "register" && options?.emailSignUp === "off" && <p role="status" className="text-sm mb-4" style={{ color: "var(--color-text-muted)" }}>
          Email sign-up is currently unavailable. If you already have a password, you can still sign in.
        </p>}
        {verificationSent && <p role="status" className="text-sm mb-4" style={{ color: "var(--color-text-muted)" }}>
          We sent a verification link to <strong>{email}</strong>. Open it, then sign in to Sketchit.
        </p>}
        {!(mode === "register" && verificationSent) && <form onSubmit={handleSubmit}>
          <fieldset className="space-y-4" disabled={registerDisabled}>
          {mode === "register" && (
            <div className="relative">
              <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-dark-300)" }} />
              <input type="text" aria-label="Full name" placeholder="Full name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="input-field input-with-icon" minLength={2} maxLength={50} required id="auth-name-input" />
            </div>
          )}
          <div className="relative">
            <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-dark-300)" }} />
            <input type="email" aria-label="Email address" placeholder="Email address" autoComplete="email" maxLength={254} value={email} readOnly={sending || isLoading} onChange={(e) => { setEmail(e.target.value); setChallengeId(""); setCode(""); setVerificationSent(false); clearAuthError(); }} className="input-field input-with-icon" required id="auth-email-input" />
          </div>
          <div className="relative">
            <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-dark-300)" }} />
            <input type="password" aria-label="Password" placeholder="Password" value={password} readOnly={sending || isLoading} onChange={(e) => { setPassword(e.target.value); clearAuthError(); }} className="input-field input-with-icon" required minLength={mode === "register" ? 8 : undefined} autoComplete={mode === "register" ? "new-password" : "current-password"} id="auth-password-input" />
          </div>
          {verifiedSignup && challengeId && <div className="space-y-2">
            <p className="text-sm" role="status">Enter the 8-digit code sent to {email}.</p>
            <input aria-label="Verification code" placeholder="8-digit code" className="input-field" inputMode="numeric" autoComplete="one-time-code"
              pattern="[0-9]{8}" maxLength={8} required value={code} onChange={(event) => setCode(event.target.value)} />
            <button type="button" className="btn-ghost text-sm" disabled={sending || isLoading} onClick={sendCode}>Resend code</button>
          </div>}
          <button type="submit" className="btn-primary w-full flex items-center justify-center gap-2" disabled={isLoading || sending} id="auth-submit-btn">
            {isLoading || sending ? "Please wait…" : mode === "login" ? "Sign In" : verifiedSignup && !challengeId ? "Send verification code" : "Create Account"}
          </button>
          {errorCode === "email_verification_required" && <button type="button" className="btn-ghost text-sm" disabled={sending || isLoading} onClick={resendVerification}>Resend verification link</button>}
          </fieldset>
        </form>}

        <p className="text-center text-sm mt-5" style={{ color: "var(--color-text-muted)" }}>
          {page === "register" || mode === "register" ? <>{!verificationSent && "Already have an account? "}<Link className="underline" to={`/signin?${returnQuery}`} onClick={page ? clearAuthError : close}>Sign in</Link></>
            : <Link className="underline" to={`/signup?${returnQuery}`} onClick={page ? clearAuthError : close}>Create an account with email</Link>}
        </p>
      </div>
    </Container>
  );
}
