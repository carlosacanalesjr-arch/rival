import { NextResponse } from "next/server";
import { verifyAccessToken } from "@/app/lib/server/auth";
import { SESSION_COOKIE, isPublicApiPath, isPublicPath, welcomeUrlFor } from "@/app/lib/publicPaths";

// Kairos is members-only. A visitor who isn't signed in can open the welcome screen, the auth
// screens and the legal documents (app/lib/publicPaths.js); any other page sends them to
// /welcome?next=<the page>, so nothing of the app (or a shared challenge or profile link) is served
// to them. API routes answer 401 without a session; each route still verifies the token itself.
//
// Who's signed in comes from the session cookie the app writes (app/lib/sessionCookie.js). Its
// token is verified (signature and expiry) and the answer kept in memory until it expires.

const verified = new Map(); // token -> exp (seconds)
const MAX_CACHED = 2000;

async function isSignedIn(token) {
  if (!token) return false;
  const now = Date.now() / 1000;
  const exp = verified.get(token);
  if (exp && exp > now) return true;
  const result = await verifyAccessToken(token);
  if (!result || (result.exp && result.exp <= now)) return false;
  if (verified.size >= MAX_CACHED) {
    for (const [t, e] of verified) if (e <= now) verified.delete(t);
    if (verified.size >= MAX_CACHED) verified.clear();
  }
  verified.set(token, result.exp || now + 60);
  return true;
}

// Sign-in providers come back with ?code= or ?error= (and #access_token= in the URL fragment,
// which the browser keeps across the redirect). Carried over so the welcome screen can finish it.
const AUTH_PARAMS = ["code", "error", "error_code", "error_description"];

export async function proxy(request) {
  const { pathname, search, searchParams } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    if (isPublicApiPath(pathname)) return NextResponse.next();
    const hasBearer = /^Bearer\s+\S/i.test(request.headers.get("authorization") || "");
    if (hasBearer || request.cookies.get(SESSION_COOKIE)?.value) return NextResponse.next();
    return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  }

  if (isPublicPath(pathname)) return NextResponse.next();
  if (await isSignedIn(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  const url = new URL(welcomeUrlFor(`${pathname}${search}`), request.url);
  for (const key of AUTH_PARAMS) {
    const value = searchParams.get(key);
    if (value != null) url.searchParams.set(key, value);
  }
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export const config = {
  matcher: [
    // Everything but Next's build files and the files in public/ (icons, the service worker,
    // templates) or other static files.
    "/((?!_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|js|mjs|wasm|json|txt|xml|csv|webmanifest|tflite|task|binarypb|data|map)$).*)",
  ],
};
