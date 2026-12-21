import { createClient } from "@supabase/supabase-js";
import { VIEW_AS_MEMBER_HEADER, isTrainerEmail } from "@/app/lib/trainerAccess";
import { SESSION_COOKIE } from "@/app/lib/publicPaths";

// Server-only. Establishes who's calling an API route from the Supabase access token the
// client sends as `Authorization: Bearer <token>` (see app/lib/authFetch.js) — never from
// anything the client could simply assert, like a user id or email header.
//
// getClaims() verifies the token's signature and expiry: locally against the project's cached
// JWKS when it uses asymmetric signing keys, otherwise with a round trip to Supabase Auth.
// Either way a forged, tampered, or expired token is rejected.

let client;
function getAuthClient() {
  if (!client) {
    client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return client;
}

// Verifies a Supabase access token. Returns { userId, email, exp } for a signed-in member's
// token, or null (forged, tampered, expired, or an anonymous key).
export async function verifyAccessToken(token) {
  if (!token) return null;
  try {
    const { data, error } = await getAuthClient().auth.getClaims(token);
    const claims = data?.claims;
    if (error || !claims?.sub || claims.role !== "authenticated") return null;
    const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : null;
    return { userId: claims.sub, email, exp: Number(claims.exp) || 0 };
  } catch (err) {
    console.error("Token verification failed", err);
    return null;
  }
}

function toCaller(verified, request) {
  if (!verified) return null;
  // "View as member" (app/lib/viewAsMember.js): a trainer looking at the app as a member gets
  // member answers. The header can only remove admin rights.
  const asMember = request.headers.get(VIEW_AS_MEMBER_HEADER) === "1";
  return { userId: verified.userId, email: verified.email, isAdmin: isTrainerEmail(verified.email) && !asMember };
}

// Returns { userId, email, isAdmin } for a valid signed-in caller, or null.
export async function getVerifiedUser(request) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return toCaller(await verifyAccessToken(match[1]), request);
}

// Same, from the session cookie (app/lib/sessionCookie.js). Only for GET requests a browser makes
// on its own, like an <img src> that can't send an Authorization header. Never for writes.
export async function getVerifiedUserFromCookie(request) {
  const token = request.cookies?.get?.(SESSION_COOKIE)?.value || readCookie(request.headers.get("cookie"), SESSION_COOKIE);
  return toCaller(await verifyAccessToken(token), request);
}

function readCookie(header, name) {
  for (const part of String(header || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

// A Supabase client that acts as the calling user (their access token on every request), so
// queries go through the same RLS policies the browser would. Pair with getVerifiedUser().
export function getUserSupabase(request) {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: request.headers.get("authorization") || "" } },
  });
}

export const unauthorized = (message = "Sign in first") => Response.json({ error: message }, { status: 401 });
export const forbidden = () => Response.json({ error: "Forbidden" }, { status: 403 });
