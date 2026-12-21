"use client";

// "View as member" (trainer/admin accounts): while it's on, the app treats the account as a regular
// member everywhere outside /admin, so the trainer sees exactly what members see. Kept in this
// browser's localStorage; AuthContext.js applies it to `user.isTrainer`, authFetch.js tells API
// routes with VIEW_AS_MEMBER_HEADER, and app/lib/server/auth.js drops admin rights for that call.
// The header can only take rights away, never add them.
import { VIEW_AS_MEMBER_HEADER } from "@/app/lib/trainerAccess";

const KEY = "kairos:view-as-member";
const listeners = new Set();

export function readViewAsMember() {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

// Turns it on or off and reloads the page (or opens `goTo`), so everything (lists, server answers)
// is loaded again the way the new view sees it.
export function setViewAsMember(on, goTo) {
  try {
    if (on) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
    // Private mode etc.: nothing to save.
  }
  listeners.forEach((l) => l());
  if (goTo) window.location.assign(goTo);
  else window.location.reload();
}

export function subscribeViewAsMember(listener) {
  listeners.add(listener);
  const onStorage = (e) => {
    if (e.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

// The header authFetch adds (not on /admin pages, which always act as the trainer).
export function viewAsMemberHeaders() {
  if (!readViewAsMember()) return {};
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/admin")) return {};
  return { [VIEW_AS_MEMBER_HEADER]: "1" };
}
