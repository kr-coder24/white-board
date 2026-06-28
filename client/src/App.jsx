import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { useEffect } from "react";
import axios from "axios";
import toast from "react-hot-toast";

import LandingPage from "./pages/LandingPage";
import Dashboard from "./components/Dashboard/Dashboard";
import BoardPage from "./pages/BoardPage";
import SharedBoardPage from "./pages/SharedBoardPage";
import AuthCallbackPage from "./pages/AuthCallbackPage";
import AuthModal from "./components/AuthModal/AuthModal";
import useAuthStore from "./store/authStore";
import useThemeStore from "./store/themeStore";


function ProtectedRoute({ children }) {
  const { token, isInitialized } = useAuthStore();

  // While still initializing auth, show loading
  if (!isInitialized) return null;

  if (!token) {
    return <Navigate to="/" replace />;
  }

  return children;
}

export default function App() {
  const { checkAuth, isInitialized } = useAuthStore();
  const initTheme = useThemeStore((s) => s.initTheme);

  useEffect(() => {
    checkAuth();
    initTheme();

    const interceptor = axios.interceptors.response.use(
      (res) => res,
      (err) => {
        if (err.response?.status === 401) {
          useAuthStore.getState().logout();
          toast.error("Session expired — please sign in again");
        }
        return Promise.reject(err);
      }
    );
    return () => axios.interceptors.response.eject(interceptor);
  }, [checkAuth, initTheme]);

  if (!isInitialized) {
    return (
      <div
        className="flex h-screen items-center justify-center"
        style={{ background: "var(--color-bg-primary)" }}
      >
        <div
          className="animate-spin rounded-full h-8 w-8 border-b-2"
          style={{ borderColor: "var(--color-accent-emerald)" }}
        ></div>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/board/:id"
          element={
            <ProtectedRoute>
              <BoardPage />
            </ProtectedRoute>
          }
        />
        <Route path="/board/share/:shareId" element={<SharedBoardPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
      </Routes>

      {/* Global auth modal overlay */}
      <AuthModal />

      {/* Toast notifications */}
      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            background: "var(--color-glass-strong-bg)",
            color: "var(--color-text-primary)",
            border: "1px solid var(--color-glass-border)",
            borderRadius: "12px",
            fontSize: "14px",
            fontFamily: "Inter, sans-serif",
            backdropFilter: "blur(10px)",
          },
          success: {
            iconTheme: {
              primary: "#10b981",
              secondary: "var(--color-glass-strong-bg)",
            },
          },
          error: {
            iconTheme: {
              primary: "#f43f5e",
              secondary: "var(--color-glass-strong-bg)",
            },
          },
        }}
      />
    </BrowserRouter>
  );
}
 
// Fixed ProtectedRoute race condition 
