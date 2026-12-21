// Single source of truth for "who is a trainer/admin" — no "use client" directive so it's
// importable from both AuthContext.js (client, for showing admin UI) and app/lib/server/auth.js
// (server). Server routes only ever check this against the email in the caller's *verified*
// Supabase token, so claiming an admin email from the client doesn't grant access.
//
// The database has its own copy for Pilates content permissions: public.app_trainers
// (supabase/migrations/20261210000000_pilates_content.sql). Add or remove a trainer in both.
const TRAINER_EMAILS = new Set(["carlosa.canalesjr@gmail.com"]);

// Sent by authFetch while a trainer has "View as member" on (app/lib/viewAsMember.js): the server
// then treats that call as a regular member's. It only ever removes admin rights.
export const VIEW_AS_MEMBER_HEADER = "x-kairos-view-as-member";

export function isTrainerEmail(email) {
  return Boolean(email) && TRAINER_EMAILS.has(email.trim().toLowerCase());
}

// Who sees the dispute appeal queue (/admin/disputes) and makes the final call on appeals
// (app/lib/challengeDisputes.js). Deliberately separate from trainers: adding a trainer doesn't
// give them this.
const DISPUTE_ADMIN_EMAILS = new Set(["carlosa.canalesjr@gmail.com"]);

export function isDisputeAdminEmail(email) {
  return Boolean(email) && DISPUTE_ADMIN_EMAILS.has(email.trim().toLowerCase());
}
