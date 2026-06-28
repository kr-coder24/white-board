import { useState, useEffect } from "react";
import { X, Mail, Lock, User } from "lucide-react";
import axios from "axios";
import useAuthStore from "../../store/authStore";

export default function AuthModal() {
  const { showAuthModal, closeAuthModal, login, register, isLoading, error } =
    useAuthStore();
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [googleEnabled, setGoogleEnabled] = useState(false);

  useEffect(() => {
    axios.get("/api/auth/google/enabled").then((res) => {
      setGoogleEnabled(res.data.enabled);
    }).catch(() => setGoogleEnabled(false));
  }, []);

  if (!showAuthModal) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (mode === "login") {
      await login(email, password);
    } else {
      await register(name, email, password);
    }
  };

  const handleGoogleSignIn = () => {
    window.location.href = "/api/auth/google";
  };

  const switchMode = () => {
    setMode(mode === "login" ? "register" : "login");
    setName("");
    setEmail("");
    setPassword("");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center animate-fadeIn"
      style={{ background: "rgba(0, 0, 0, 0.6)", backdropFilter: "blur(8px)" }}
    >
      <div
        className="glass-strong rounded-2xl p-8 w-full max-w-md relative animate-scaleIn"
        style={{ boxShadow: "0 25px 60px rgba(0, 0, 0, 0.5)" }}
      >
        <button
          onClick={closeAuthModal}
          className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-dark-600 transition-colors"
          style={{ color: "var(--color-dark-300)" }}
          id="auth-modal-close"
        >
          <X size={18} />
        </button>

        <div className="text-center mb-6">
          <h2 className="text-2xl font-bold gradient-text mb-1">
            {mode === "login" ? "Welcome Back" : "Create Account"}
          </h2>
          <p className="text-sm" style={{ color: "var(--color-dark-200)" }}>
            {mode === "login"
              ? "Sign in to continue drawing"
              : "Join and start collaborating"}
          </p>
        </div>

        {googleEnabled && (
          <>
            <button
              type="button"
              onClick={handleGoogleSignIn}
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

        <div
          className="flex gap-1 mb-6 p-1 rounded-xl"
          style={{ background: "var(--color-dark-800)" }}
        >
          <button
            onClick={() => setMode("login")}
            className="flex-1 py-2 rounded-lg text-sm font-medium transition-all"
            style={{
              background: mode === "login" ? "var(--color-dark-600)" : "transparent",
              color: mode === "login" ? "#fff" : "var(--color-dark-300)",
            }}
            id="auth-tab-login"
          >
            Sign In
          </button>
          <button
            onClick={() => setMode("register")}
            className="flex-1 py-2 rounded-lg text-sm font-medium transition-all"
            style={{
              background: mode === "register" ? "var(--color-dark-600)" : "transparent",
              color: mode === "register" ? "#fff" : "var(--color-dark-300)",
            }}
            id="auth-tab-register"
          >
            Create Account
          </button>
        </div>

        {error && (
          <div
            className="mb-4 p-3 rounded-lg text-sm animate-slideDown flex items-center justify-center font-medium"
            style={{
              background: "rgba(244, 63, 94, 0.1)",
              border: "1px solid rgba(244, 63, 94, 0.2)",
              color: "var(--color-accent-red)",
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <div className="relative">
              <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-dark-300)" }} />
              <input type="text" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} className="input-field input-with-icon" required id="auth-name-input" />
            </div>
          )}
          <div className="relative">
            <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-dark-300)" }} />
            <input type="email" placeholder="Email address" value={email} onChange={(e) => setEmail(e.target.value)} className="input-field input-with-icon" required id="auth-email-input" />
          </div>
          <div className="relative">
            <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-dark-300)" }} />
            <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} className="input-field input-with-icon" required minLength={6} id="auth-password-input" />
          </div>
          <button type="submit" className="btn-primary w-full flex items-center justify-center gap-2" disabled={isLoading} id="auth-submit-btn">
            {isLoading ? "Please wait..." : mode === "login" ? "Sign In" : "Create Account"}
          </button>
        </form>

        <p className="text-center text-sm mt-5" style={{ color: "var(--color-dark-300)" }}>
          {mode === "login" ? "Don't have an account?" : "Already have an account?"}{" "}
          <button onClick={switchMode} className="font-medium hover:underline" style={{ color: "var(--color-accent-emerald)" }} id="auth-switch-mode">
            {mode === "login" ? "Create one" : "Sign in"}
          </button>
        </p>
      </div>
    </div>
  );
}
