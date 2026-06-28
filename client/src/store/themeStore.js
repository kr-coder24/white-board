import { create } from "zustand";
import useCanvasStore from "./canvasStore";

const STORAGE_KEY = "wb_theme";

function getSystemTheme() {
  if (typeof window === "undefined") return "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function applyTheme(mode) {
  const resolved = mode === "system" ? getSystemTheme() : mode;
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.dataset.theme = resolved;
  useCanvasStore.getState().setStrokeColor(resolved === "dark" ? "#ffffff" : "#1e293b");
}

const useThemeStore = create((set, get) => ({
  theme: "system", // 'light' | 'dark' | 'system'

  initTheme: () => {
    const stored = localStorage.getItem(STORAGE_KEY) || "system";
    set({ theme: stored });
    applyTheme(stored);

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (get().theme === "system") applyTheme("system");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  },

  setTheme: (theme) => {
    localStorage.setItem(STORAGE_KEY, theme);
    set({ theme });
    applyTheme(theme);
  },

  cycleTheme: () => {
    const order = ["light", "dark", "system"];
    const next = order[(order.indexOf(get().theme) + 1) % order.length];
    get().setTheme(next);
  },

  getResolvedTheme: () => {
    const { theme } = get();
    return theme === "system" ? getSystemTheme() : theme;
  },
}));

export default useThemeStore;
