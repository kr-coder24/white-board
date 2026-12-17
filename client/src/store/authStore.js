import { create } from "zustand";
import axios from "axios";
import toast from "react-hot-toast";

const API = "/api/auth";
axios.defaults.baseURL = import.meta.env.VITE_API_URL || undefined;
axios.defaults.withCredentials = true;

const useAuthStore = create((set, get) => {
  async function authenticate(method, details) {
    set({ isLoading: true, error: null, errorCode: null });
    try {
      const { data } = await axios.post(`${API}/${method}`, details);
      if (data.verificationRequired) {
        set({ isLoading: false });
        return "verification_required";
      }
      const { pendingAction, sessionVersion } = get();
      set({ user: data.user, sessionVersion: sessionVersion + 1, isLoading: false, showAuthModal: false, pendingAction: null });
      pendingAction?.();
      return true;
    } catch (error) {
      set({
        error: error.response?.data?.message || "Could not sign in",
        errorCode: error.response?.data?.code || null,
        isLoading: false,
      });
      return false;
    }
  }

  return {
    user: null,
    sessionVersion: 0,
    isLoading: false,
    error: null,
    errorCode: null,
    showAuthModal: false,
    pendingAction: null,
    isInitialized: false,

    openAuthModal: (pendingAction = null) => set({ showAuthModal: true, pendingAction, error: null, errorCode: null }),
    closeAuthModal: () => set({ showAuthModal: false, pendingAction: null, error: null, errorCode: null }),
    clearAuthError: () => set({ error: null, errorCode: null }),
    register: (name, email, password, verification) => authenticate("register", { name, email, password, ...verification }),
    login: (email, password) => authenticate("login", { email, password }),

    clearSession: () => set((state) => state.user ? { user: null, sessionVersion: state.sessionVersion + 1 } : state),
    logout: async () => {
      try {
        await axios.post(`${API}/logout`);
        get().clearSession();
        return true;
      } catch {
        toast.error("Could not sign out. Please try again.");
        return false;
      }
    },

    checkAuth: async () => {
      // Remove the retired browser-stored bearer token after upgrading.
      try { localStorage.removeItem("wb_token"); } catch { /* Storage may be disabled. */ }
      const sessionVersion = get().sessionVersion;
      try {
        const { data } = await axios.get(`${API}/me`);
        if (get().sessionVersion === sessionVersion) set({ user: data.user });
      } catch {
        if (get().sessionVersion === sessionVersion) set({ user: null });
      } finally {
        set({ isInitialized: true });
      }
    },

    requireAuth: (action) => {
      if (get().user) action();
      else get().openAuthModal(action);
    },
  };
});

export default useAuthStore;
