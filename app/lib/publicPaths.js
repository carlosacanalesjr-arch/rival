// The pages anyone can open without signing in. Every other page sends a signed-out visitor to the
// welcome screen (proxy.js on the server, AgreementGate in the browser), and back to the page they
// wanted once they've logged in (?next=).
//
// Shared by proxy.js and the client, so no "use client" and nothing browser-only here.
export const WELCOME_PATH = "/welcome";

export const PUBLIC_PATHS = [
  WELCOME_PATH,
  "/login",
  "/signup", // and /signup/athlete, /signup/business
  "/verify-email",
  "/reset-password",
  "/terms",
  "/waiver",
  "/guidelines",
  "/partner-agreement",
  // A shared event's preview (/e/<id>) and its images: only the event's name, date, place, image,
  // short description and official link (app/e/[id], app/lib/server/eventShareStore.js).
  "/e",
];

export function isPublicPath(pathname) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

// API routes that answer without a member's session: scheduled jobs (they check CRON_SECRET) and
// provider webhooks (they check the provider's signature).
export const PUBLIC_API_PREFIXES = ["/api/cron/", "/api/pilates/webhooks/"];

export function isPublicApiPath(pathname) {
  return PUBLIC_API_PREFIXES.some((p) => pathname.startsWith(p));
}

// The cookie the browser keeps the member's current Supabase access token in (app/lib/sessionCookie.js),
// so the server can tell who's signed in on a page load. The token is verified on every check.
export const SESSION_COOKIE = "kairos-session";

// "/welcome?next=/challenges/abc": where a signed-out visitor is sent.
export function welcomeUrlFor(pathWithSearch) {
  if (!pathWithSearch || pathWithSearch === "/") return WELCOME_PATH;
  return `${WELCOME_PATH}?next=${encodeURIComponent(pathWithSearch)}`;
}
