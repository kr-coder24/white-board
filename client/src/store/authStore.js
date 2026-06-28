import { create } from "zustand";
import axios from "axios";

const API = "/api/auth";

const useAuthStore = create((set, get) => ({
  user: null,
  token: localStorage.getItem("wb_token") || null,
  isLoading: false,
  error: null,
  showAuthModal: false,
  pendingAction: null, // Action to execute after login
  isInitialized: false,

  // Open auth modal with optional pending action
  openAuthModal: (pendingAction = null) => {
    set({ showAuthModal: true, pendingAction, error: null });
  },

  closeAuthModal: () => {
    set({ showAuthModal: false, pendingAction: null, error: null });
  },

  register: async (name, email, password) => {
    set({ isLoading: true, error: null });
    try {
      const res = await axios.post(`${API}/register`, { name, email, password });
      const { token, user } = res.data;
      localStorage.setItem("wb_token", token);
      axios.defaults.headers.common["Authorization"] = `Bearer ${token}`;
      set({ user, token, isLoading: false, showAuthModal: false });

      // Execute pending action
      const pending = get().pendingAction;
      if (pending) {
        pending();
        set({ pendingAction: null });
      }
      return true;
    } catch (err) {
      set({
        error: err.response?.data?.message || "Registration failed",
        isLoading: false,
      });
      return false;
    }
  },

  login: async (email, password) => {
    set({ isLoading: true, error: null });
    try {
      const res = await axios.post(`${API}/login`, { email, password });
      const { token, user } = res.data;
      localStorage.setItem("wb_token", token);
      axios.defaults.headers.common["Authorization"] = `Bearer ${token}`;
      set({ user, token, isLoading: false, showAuthModal: false });

      // Execute pending action
      const pending = get().pendingAction;
      if (pending) {
        pending();
        set({ pendingAction: null });
      }
      return true;
    } catch (err) {
      set({
        error: err.response?.data?.message || "Login failed",
        isLoading: false,
      });
      return false;
    }
  },

  logout: () => {
    localStorage.removeItem("wb_token");
    delete axios.defaults.headers.common["Authorization"];
    set({ user: null, token: null });
  },

  // Check if user is logged in (restore session)
  checkAuth: async () => {
    const token = get().token;
    if (!token) {
      set({ isInitialized: true });
      return;
    }

    try {
      axios.defaults.headers.common["Authorization"] = `Bearer ${token}`;
      const res = await axios.get(`${API}/me`);
      set({ user: res.data.user, isInitialized: true });
    } catch (err) {
      // Token expired/invalid
      localStorage.removeItem("wb_token");
      delete axios.defaults.headers.common["Authorization"];
      set({ user: null, token: null, isInitialized: true });
    }
  },

  // Helper: require auth for an action
  requireAuth: (action) => {
    const { user } = get();
    if (user) {
      action();
    } else {
      get().openAuthModal(action);
    }
  },

  completeOAuthLogin: async (token) => {
    try {
      localStorage.setItem("wb_token", token);
      axios.defaults.headers.common["Authorization"] = `Bearer ${token}`;
      const res = await axios.get(`${API}/me`);
      set({
        user: res.data.user,
        token,
        showAuthModal: false,
        error: null,
      });
      const pending = get().pendingAction;
      if (pending) {
        pending();
        set({ pendingAction: null });
      }
      return true;
    } catch (err) {
      localStorage.removeItem("wb_token");
      delete axios.defaults.headers.common["Authorization"];
      set({ user: null, token: null, error: "OAuth login failed" });
      return false;
    }
  },
}));

export default useAuthStore;
