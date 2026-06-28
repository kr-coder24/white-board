import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import axios from "axios";
import toast from "react-hot-toast";
import useAuthStore from "../store/authStore";

export default function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { completeOAuthLogin } = useAuthStore();

  useEffect(() => {
    const error = params.get("error");
    const token = params.get("token");

    if (error) {
      toast.error(
        error === "not_configured"
          ? "Google sign-in is not configured"
          : "Google sign-in failed"
      );
      navigate("/", { replace: true });
      return;
    }

    if (token) {
      completeOAuthLogin(token).then((ok) => {
        if (ok) {
          toast.success("Signed in with Google");
          navigate("/dashboard", { replace: true });
        } else {
          toast.error("Failed to complete sign-in");
          navigate("/", { replace: true });
        }
      });
    } else {
      navigate("/", { replace: true });
    }
  }, [params, navigate, completeOAuthLogin]);

  return (
    <div
      className="h-full flex items-center justify-center"
      style={{ background: "var(--color-bg-primary)" }}
    >
      <div className="flex flex-col items-center gap-4">
        <div
          className="w-10 h-10 border-2 border-t-transparent rounded-full animate-spin"
          style={{ borderColor: "var(--color-accent-emerald)" }}
        />
        <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          Completing sign-in...
        </span>
      </div>
    </div>
  );
}
