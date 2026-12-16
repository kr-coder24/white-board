export function authDestination(path) {
  return /^\/(?:dashboard|board\/(?:share\/)?[a-zA-Z0-9_-]{1,100}|room\/[a-fA-F0-9]{24})$/.test(path || "") ? path : "/dashboard";
}

export function googleAuthUrl({ returnTo = window.location.pathname, link = false } = {}) {
  const url = new URL("/api/auth/google", import.meta.env.VITE_API_URL || window.location.origin);
  url.searchParams.set("origin", window.location.origin);
  url.searchParams.set("returnTo", returnTo);
  if (link) url.searchParams.set("link", "1");
  return url.href;
}
