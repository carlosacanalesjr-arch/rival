"use client";

import { supabase } from "@/app/lib/supabase";

// fetch() that attaches the signed-in user's Supabase access token, which every identity-aware
// API route verifies server-side (app/lib/server/auth.js). getSession() returns a refreshed token
// when the current one is near expiry. Signed-out callers just send no token.
export async function authFetch(url, options = {}) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const headers = { ...(options.headers || {}) };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  return fetch(url, { ...options, headers });
}
