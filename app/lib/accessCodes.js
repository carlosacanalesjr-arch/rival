"use client";

import { supabase } from "@/app/lib/supabase";
import { programCategories } from "@/app/lib/programsData";

// Access and promo codes (supabase/migrations/20261225000000_access_codes.sql). The database
// checks and applies every code; this file calls it and turns its answers into words.
//
// Invite-only on/off, invites per member and their free days live in Admin > Codes > Settings
// (the database enforces them, so they aren't in this file). Every call reports
// { status: "unavailable" } while the migration hasn't been run, and the app then works as
// before (no code needed to sign up).

export const CODE_KINDS = [
  { id: "app_access", label: "App access", hint: "Free membership days. Lets a new member sign up." },
  { id: "program_access", label: "Program access", hint: "Unlocks one program for a number of days." },
  { id: "discount", label: "Discount", hint: "% off, saved to the member's account for checkout." },
];

export const APPLIES_TO = [
  { id: "membership", label: "Membership" },
  { id: "program", label: "A specific program" },
  { id: "all", label: "Everything" },
];

// Programs a code can unlock: the program categories (Pilates, HYROX, …).
export const CODE_PROGRAMS = programCategories;

export const kindLabel = (id) =>
  id === "challenge_access" ? "Challenge join code" : CODE_KINDS.find((k) => k.id === id)?.label || id;

const isMissing = (error) => ["PGRST202", "PGRST205", "42P01", "42883"].includes(error?.code);

// Letters and digits, upper case: what the database matches on.
export const normalizeCode = (text) => String(text || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();

const formatDay = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

// What a code gives, in words: "30 days of free membership", "Pilates for 7 days", "20% off
// membership for your first month".
export function describeBenefit(r) {
  if (!r?.kind) return "";
  if (r.kind === "challenge_access") return "Lets you join a code-only challenge";
  if (r.kind === "app_access") return `${r.days} days of free membership`;
  if (r.kind === "program_access") return `${r.program_id} for ${r.days} days`;
  const target = r.applies_to === "program" ? r.program_id : r.applies_to === "all" ? "everything" : "membership";
  const span = !r.discount_months ? "" : r.discount_months === 1 ? " for your first month" : ` for ${r.discount_months} months`;
  return `${r.discount_percent}% off ${target}${span}`;
}

// The database's reason -> what the member reads. atGate: on the "Enter your invite code"
// screen (already has an account).
export function codeMessage(r, { atGate = false } = {}) {
  switch (r?.reason) {
    case null:
    case undefined:
      return r?.ok ? "" : "That code didn't work. Try again.";
    case "invalid":
      return "That code isn't valid. Check the spelling and try again.";
    case "inactive":
      return "That code is no longer active.";
    case "not_yet":
      return r.valid_from ? `That code isn't active yet. It starts ${formatDay(r.valid_from)}.` : "That code isn't active yet.";
    case "expired":
      return "That code has expired.";
    case "used_up":
      return "That code has already been used.";
    case "already_used":
      return "You've already used this code.";
    case "own_invite":
      return "That's one of your own invite codes. Share it with a friend instead.";
    case "new_members_only":
      return "That code is for new members only.";
    case "wrong_kind":
      return atGate
        ? "That code unlocks a program or a discount, not membership. Enter your invite code first; you can redeem this one in Profile after."
        : "That code unlocks a program or a discount, not membership. To join you need an invite code; you can use this one after you sign up.";
    case "rate_limited":
      return "Too many tries. Wait 15 minutes and try again.";
    case "challenge_code":
      return "That's a join code for a challenge. Open the challenge and enter it when you join.";
    default:
      return "That code didn't work. Try again.";
  }
}

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (isMissing(error)) return { status: "unavailable" };
  if (error) return { status: "error", error: error.message };
  return { status: "ok", data };
}

// Signup page: { status, inviteOnly }.
export async function fetchCodesStatus() {
  const r = await call("access_codes_status");
  return r.status === "ok" ? { status: "ok", inviteOnly: Boolean(r.data?.invite_only) } : r;
}

// Check without using it. signup: only app access codes count. { status, result }.
export async function checkCode(code, signup = true) {
  const r = await call("check_access_code", { p_code: normalizeCode(code), p_signup: signup });
  return r.status === "ok" ? { status: "ok", result: r.data } : r;
}

// Use a code on the signed-in account. { status, result }.
export async function redeemCode(code) {
  const r = await call("redeem_access_code", { p_code: normalizeCode(code) });
  return r.status === "ok" ? { status: "ok", result: r.data } : r;
}

// { status, access: { hasAccess, inviteOnly, freeUntil, programs: [{ programId, expiresAt }], discounts } }
export async function fetchMyAccess() {
  const r = await call("my_access");
  if (r.status !== "ok") return r;
  const d = r.data || {};
  return {
    status: "ok",
    access: {
      hasAccess: Boolean(d.has_access),
      inviteOnly: Boolean(d.invite_only),
      freeUntil: d.free_until || null,
      serverNow: d.server_now || null,
      programs: (d.programs || []).map((p) => ({ programId: p.program_id, expiresAt: p.expires_at })),
      discounts: (d.discounts || []).map((x) => ({
        id: x.id,
        code: x.code,
        percent: x.percent,
        months: x.months,
        appliesTo: x.applies_to,
        programId: x.program_id,
        redeemedAt: x.redeemed_at,
      })),
    },
  };
}

// { status, allowed, codes: [{ code, active, used, joined: [{ name, joined_at }] }] }
export async function fetchMyInvites() {
  const r = await call("my_invite_codes");
  return r.status === "ok" ? { status: "ok", allowed: r.data?.allowed || 0, codes: r.data?.codes || [] } : r;
}

// The link a member shares: opens athlete signup with the code filled in.
export const inviteLink = (code) => `${typeof window !== "undefined" ? window.location.origin : ""}/signup/athlete?code=${code}`;

// ---- Admin ------------------------------------------------------------------------------------

const CODE_COLUMNS =
  "id, code, kind, applies_to, program_id, days, discount_percent, discount_months, valid_from, valid_until, " +
  "max_uses, uses, one_per_person, new_members_only, active, source, owner_id, batch_id, note, created_at";

export async function adminFetchSettings() {
  const { data, error } = await supabase.from("access_settings").select("*").eq("id", 1).maybeSingle();
  if (isMissing(error)) return { status: "unavailable" };
  if (error) return { status: "error", error: error.message };
  return { status: "ok", settings: data };
}

export async function adminUpdateSettings(patch) {
  const { data, error } = await supabase
    .from("access_settings")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("*")
    .maybeSingle();
  if (error) return { status: "error", error: error.message };
  return data ? { status: "ok", settings: data } : { status: "error", error: "Not saved (admins only)." };
}

// source: "admin" | "member_invite"
export async function adminFetchCodes(source = "admin") {
  const { data, error } = await supabase
    .from("access_codes")
    .select(CODE_COLUMNS)
    .eq("source", source)
    .order("created_at", { ascending: false })
    .limit(2000);
  if (isMissing(error)) return { status: "unavailable" };
  if (error) return { status: "error", error: error.message };
  return { status: "ok", codes: data || [] };
}

// fields: kind, applies_to, program_id, days, discount_percent, discount_months, valid_from,
// valid_until, max_uses, one_per_person, new_members_only, note. code: custom text or null.
export async function adminCreateCodes(fields, code, count) {
  const r = await call("admin_create_access_codes", { p_fields: fields, p_code: code ? normalizeCode(code) : null, p_count: count });
  return r.status === "ok" ? { status: "ok", codes: r.data?.codes || [], batchId: r.data?.batch_id || null } : r;
}

export async function adminSetCodeActive(id, active) {
  const { data, error } = await supabase.from("access_codes").update({ active }).eq("id", id).select(CODE_COLUMNS).maybeSingle();
  if (error) return { status: "error", error: error.message };
  return data ? { status: "ok", code: data } : { status: "error", error: "Not saved (admins only)." };
}

export async function adminFetchRedemptions(codeId) {
  const r = await call("admin_access_code_redemptions", { p_code_id: codeId });
  return r.status === "ok" ? { status: "ok", redemptions: r.data || [] } : r;
}

export async function adminFetchOwners(ids) {
  if (ids.length === 0) return { status: "ok", owners: [] };
  const r = await call("admin_access_code_owners", { p_ids: ids });
  return r.status === "ok" ? { status: "ok", owners: r.data || [] } : r;
}

// CSV of codes for download: code, type, benefit, valid dates, uses.
export function codesToCsv(codes) {
  const esc = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [["code", "type", "benefit", "valid_from", "valid_until", "max_uses", "uses", "one_per_person", "new_members_only", "active", "note"]];
  for (const c of codes) {
    rows.push([
      c.code,
      kindLabel(c.kind),
      describeBenefit(c),
      c.valid_from || "",
      c.valid_until || "",
      c.max_uses ?? "",
      c.uses ?? 0,
      c.one_per_person ? "yes" : "no",
      c.new_members_only ? "yes" : "no",
      c.active === false ? "no" : "yes",
      c.note || "",
    ]);
  }
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}

export function downloadCsv(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
