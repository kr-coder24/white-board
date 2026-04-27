import { useNavigate } from "react-router-dom";
import { Pencil, Users, Zap, Share2, ArrowRight } from "lucide-react";
import useAuthStore from "../store/authStore";
import ThemeToggle from "../components/ThemeToggle/ThemeToggle";

export default function LandingPage() {
  const navigate = useNavigate();
  const { user, requireAuth } = useAuthStore();

  const handleGetStarted = () => {
    if (user) {
      navigate("/dashboard");
    } else {
      requireAuth(() => navigate("/dashboard"));
    }
  };

  const features = [
    {
      icon: Pencil,
      title: "Infinite Canvas",
      desc: "Pan, zoom, and draw without limits. Like Excalidraw, but yours.",
      color: "#10b981", // emerald
    },
    {
      icon: Users,
      title: "Real-time Collaboration",
      desc: "See cursors, watch strokes appear live. Draw together, anywhere.",
      color: "#14b8a6", // teal
    },
    {
      icon: Zap,
      title: "Full Toolkit",
      desc: "Pen, shapes, text, eraser, select. Keyboard shortcuts for everything.",
      color: "#f59e0b", // amber
    },
    {
      icon: Share2,
      title: "Easy Sharing",
      desc: "Share with a link. View-only or edit access — you control it.",
      color: "#06b6d4", // cyan
    },
  ];

  return (
    <div
      className="h-full overflow-auto relative"
      style={{ background: "var(--color-bg-primary)" }}
    >
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      {/* Animated Background Orb */}
      <div
        className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full opacity-20 pointer-events-none animate-pulse-glow"
        style={{
          background: "radial-gradient(circle, var(--color-accent-emerald) 0%, transparent 70%)",
          filter: "blur(80px)",
        }}
      />
      <div
        className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full opacity-10 pointer-events-none animate-float"
        style={{
          background: "radial-gradient(circle, var(--color-accent-amber) 0%, transparent 70%)",
          filter: "blur(100px)",
        }}
      />

      {/* Nav */}
      <nav
        className="glass-strong sticky top-0 z-20"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{
                background:
                  "linear-gradient(135deg, var(--color-accent-emerald), var(--color-accent-teal))",
              }}
            >
              <Pencil size={18} color="white" />
            </div>
            <span className="text-lg font-bold gradient-text">Whiteboard</span>
          </div>

          <div className="flex items-center gap-3">
            {user ? (
              <button
                onClick={() => navigate("/dashboard")}
                className="btn-primary flex items-center gap-2"
                id="landing-dashboard-btn"
              >
                Dashboard
                <ArrowRight size={16} />
              </button>
            ) : (
              <>
                <button
                  onClick={() =>
                    useAuthStore.getState().openAuthModal(() => navigate("/dashboard"))
                  }
                  className="btn-ghost"
                  id="landing-signin-btn"
                >
                  Sign In
                </button>
                <button
                  onClick={handleGetStarted}
                  className="btn-primary"
                  id="landing-getstarted-btn"
                >
                  Get Started
                </button>
              </>
            )}
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-6 pt-20 pb-16 text-center">
        <div className="animate-fadeIn">
          <div
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-medium mb-6 animate-fadeIn"
            style={{
              background: "rgba(16, 185, 129, 0.1)",
              border: "1px solid rgba(16, 185, 129, 0.2)",
              color: "var(--color-accent-emerald)",
            }}
          >
            <Zap size={12} />
            Real-time collaborative drawing
          </div>

          <h1
            className="text-5xl md:text-7xl font-extrabold mb-6 leading-tight"
            style={{ color: "#e2e2ea" }}
          >
            Draw ideas,
            <br />
            <span className="gradient-text">together</span>
          </h1>

          <p
            className="text-lg md:text-xl max-w-2xl mx-auto mb-10"
            style={{ color: "var(--color-dark-200)", lineHeight: "1.7" }}
          >
            A beautiful infinite whiteboard for teams. Draw, diagram, and brainstorm
            in real-time with anyone, anywhere.
          </p>

          <div className="flex items-center justify-center gap-4">
            <button
              onClick={handleGetStarted}
              className="btn-primary text-base px-8 py-3 flex items-center gap-2"
              id="hero-cta-btn"
            >
              Start Drawing
              <ArrowRight size={18} />
            </button>
          </div>
        </div>

        {/* Canvas preview */}
        <div
          className="mt-16 rounded-2xl overflow-hidden mx-auto max-w-4xl animate-slideUp"
          style={{
            background: "var(--color-dark-800)",
            border: "1px solid var(--color-dark-600)",
            boxShadow: "0 25px 60px rgba(0, 0, 0, 0.4)",
            height: "360px",
            position: "relative",
          }}
        >
          {/* Simulated canvas with grid dots */}
          <div
            className="w-full h-full relative"
            style={{
              background:
                "radial-gradient(circle, rgba(255,255,255,0.03) 1px, transparent 1px)",
              backgroundSize: "30px 30px",
            }}
          >
            {/* Decorative strokes */}
            <svg
              className="absolute inset-0 w-full h-full"
              viewBox="0 0 800 360"
            >
              <defs>
                <linearGradient id="stroke1" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="var(--color-accent-emerald)" stopOpacity="0.8" />
                  <stop offset="100%" stopColor="var(--color-accent-cyan)" stopOpacity="0.8" />
                </linearGradient>
                <linearGradient id="stroke2" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="var(--color-accent-amber)" stopOpacity="0.6" />
                  <stop offset="100%" stopColor="var(--color-accent-red)" stopOpacity="0.6" />
                </linearGradient>
                <style>
                  {`
                    @keyframes drawPath {
                      0% { stroke-dasharray: 1000; stroke-dashoffset: 1000; }
                      100% { stroke-dasharray: 1000; stroke-dashoffset: 0; }
                    }
                    .draw-anim { animation: drawPath 3s ease-out forwards; }
                  `}
                </style>
              </defs>
              {/* Freehand curves */}
              <path
                className="draw-anim"
                d="M50 180 C 150 80, 250 100, 350 160 S 550 240, 700 120"
                stroke="url(#stroke1)"
                strokeWidth="3"
                fill="none"
                strokeLinecap="round"
                opacity="0.7"
              />
              {/* Rectangle */}
              <rect
                className="draw-anim"
                x="550"
                y="60"
                width="180"
                height="120"
                rx="4"
                stroke="var(--color-accent-cyan)"
                strokeWidth="2"
                fill="none"
                opacity="0.5"
                style={{ animationDelay: "0.5s" }}
              />
              {/* Circle */}
              <ellipse
                className="draw-anim"
                cx="200"
                cy="250"
                rx="80"
                ry="60"
                stroke="var(--color-accent-amber)"
                strokeWidth="2"
                fill="none"
                opacity="0.5"
                style={{ animationDelay: "1s" }}
              />
              {/* Line */}
              <line
                className="draw-anim"
                x1="400"
                y1="220"
                x2="650"
                y2="270"
                stroke="url(#stroke2)"
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.6"
                style={{ animationDelay: "1.5s" }}
              />
              {/* Cursor indicators */}
              <circle cx="430" cy="175" r="4" fill="var(--color-accent-emerald)" opacity="0.8" className="animate-pulse" />
              <circle cx="680" cy="180" r="4" fill="var(--color-accent-amber)" opacity="0.8" className="animate-pulse" style={{ animationDelay: "1s" }} />
            </svg>

            {/* Fake cursor labels */}
            <div
              className="absolute px-2 py-0.5 rounded text-xs font-medium text-white transition-all duration-1000 ease-in-out"
              style={{
                left: "435px",
                top: "160px",
                background: "var(--color-accent-emerald)",
                fontSize: "10px",
              }}
            >
              Alice
            </div>
            <div
              className="absolute px-2 py-0.5 rounded text-xs font-medium text-white transition-all duration-1000 ease-in-out"
              style={{
                left: "685px",
                top: "165px",
                background: "var(--color-accent-amber)",
                fontSize: "10px",
              }}
            >
              Bob
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="max-w-6xl mx-auto px-6 py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {features.map((f, i) => {
            const Icon = f.icon;
            return (
              <div
                key={i}
                className="rounded-2xl p-6 transition-all hover:translate-y-[-4px] hover:scale-[1.02] cursor-default animate-slideUp"
                style={{
                  background: "var(--color-dark-800)",
                  border: "1px solid var(--color-dark-600)",
                  animationDelay: `${i * 0.1}s`,
                  boxShadow: "0 4px 20px rgba(0,0,0,0.2)",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = f.color;
                  e.currentTarget.style.boxShadow = `0 10px 30px ${f.color}20`;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = "var(--color-dark-600)";
                  e.currentTarget.style.boxShadow = "0 4px 20px rgba(0,0,0,0.2)";
                }}
              >
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center mb-4 transition-transform duration-300 group-hover:scale-110"
                  style={{
                    background: `${f.color}15`,
                  }}
                >
                  <Icon size={20} style={{ color: f.color }} />
                </div>
                <h3
                  className="font-semibold mb-2"
                  style={{ color: "#e2e2ea" }}
                >
                  {f.title}
                </h3>
                <p
                  className="text-sm leading-relaxed"
                  style={{ color: "var(--color-dark-200)" }}
                >
                  {f.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Footer */}
      <footer
        className="max-w-6xl mx-auto px-6 py-8 text-center"
        style={{
          borderTop: "1px solid var(--color-dark-600)",
          color: "var(--color-dark-400)",
        }}
      >
        <p className="text-xs">
          Built with ❤️ using React, Canvas API, Socket.IO & MongoDB
        </p>
      </footer>
    </div>
  );
}
