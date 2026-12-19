import { createClient } from "@supabase/supabase-js";

// Server-only. A Supabase client with the service role, for jobs that run with no member signed in
// (the video retention job, the admin storage totals). Needs SUPABASE_SERVICE_ROLE_KEY in the
// server environment (a Vercel environment variable, never a NEXT_PUBLIC_ one, never in the repo).
// Returns null when it isn't set, so callers can say what's missing instead of crashing.
let client = null;
export function serviceSupabase() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return null;
  if (!client) {
    client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return client;
}
