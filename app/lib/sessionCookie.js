import { SESSION_COOKIE } from "@/app/lib/publicPaths";

// Mirrors the Supabase session (kept in localStorage by supabase-js) into a cookie, so page and
// photo requests carry it and proxy.js can keep signed-out visitors out. It holds the same access
// token the app already sends as "Authorization: Bearer", and lives only as long as that token.
// SameSite=Lax: sent on normal navigation to this site, not on other sites' requests.
export function writeSessionCookie(session) {
  if (typeof document === "undefined") return;
  const token = session?.access_token;
  if (!token) return clearSessionCookie();
  const expiresAt = Number(session.expires_at) || 0;
  const maxAge = expiresAt ? Math.max(0, Math.floor(expiresAt - Date.now() / 1000)) : 3600;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

export function clearSessionCookie() {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${SESSION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}
