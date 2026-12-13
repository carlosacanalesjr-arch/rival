import { supabase } from "@/app/lib/supabase";
import { KAIROS_COPY } from "@/app/lib/kairosCopy";

// The one-time "what Kairos means" screen. Whether a member has seen it is saved on their
// Supabase account (auth user_metadata.kairosIntroSeen), so it follows them across devices and
// needs no table. This device also remembers it in localStorage, so the screen never comes back
// while the account update is still saving, or if it fails.
export const INTRO_PATH = "/meaning";

const storageKey = (userId) => `kairos_intro_seen_v1:${userId}`;

export function hasSeenIntro(user) {
  if (!user) return true;
  if (user.kairosIntroSeen) return true;
  try {
    return window.localStorage.getItem(storageKey(user.id)) === "1";
  } catch {
    return false;
  }
}

export async function markIntroSeen(user) {
  try {
    window.localStorage.setItem(storageKey(user.id), "1");
  } catch {
    // Private mode or storage full: the account flag below still covers it.
  }
  const { error } = await supabase.auth.updateUser({ data: { kairosIntroSeen: true } });
  if (error) console.error("Couldn't save that the Kairos intro was seen", error);
}

// The loading screen's line: a different one on each app load, in turn. Picked once per page
// load (so it doesn't change while the splash is up) and only in the browser.
let splashLine = null;

export function currentSplashLine() {
  if (splashLine != null) return splashLine;
  const lines = KAIROS_COPY.splashLines;
  if (!lines.length) return (splashLine = "");
  let index = 0;
  try {
    const last = Number(window.localStorage.getItem("kairos_splash_line_v1"));
    index = Number.isInteger(last) && last >= 0 ? (last + 1) % lines.length : 0;
    window.localStorage.setItem("kairos_splash_line_v1", String(index));
  } catch {
    index = Math.floor(Math.random() * lines.length);
  }
  return (splashLine = lines[index]);
}
