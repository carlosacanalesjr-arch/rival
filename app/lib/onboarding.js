import { supabase } from "@/app/lib/supabase";

// The steps a new member goes through after creating their account, in order (AgreementGate):
//   1. invite code      (only an account that joined without one, e.g. Google with no code)
//   2. agreements       /accept-agreements
//   3. Kairos meaning   /meaning (app/lib/kairosIntro.js)
//   4. main sport       /select-sports
//   5. free month       /start
// Steps 4 and 5 are for members who joined from NEW_MEMBER_SINCE on; earlier accounts already
// picked a sport at signup and are past their first month. Business accounts skip 3 to 5.
//
// Like the intro, a finished step is saved on the account (auth user_metadata) and on this
// device (localStorage), so the gate lets the member through right away even while the account
// update is still saving.
export const SPORT_PATH = "/select-sports";
export const START_PATH = "/start";

export const NEW_MEMBER_SINCE = "2026-12-21T00:00:00Z";

export function isNewMember(user) {
  if (!user || user.isBusiness || !user.createdAt) return false;
  return new Date(user.createdAt).getTime() >= new Date(NEW_MEMBER_SINCE).getTime();
}

const doneKey = (step, userId) => `kairos_onboarding_v1:${step}:${userId}`;

function doneOnDevice(step, userId) {
  try {
    return window.localStorage.getItem(doneKey(step, userId)) === "1";
  } catch {
    return false;
  }
}

export function markDoneOnDevice(step, userId) {
  try {
    window.localStorage.setItem(doneKey(step, userId), "1");
  } catch {
    // Private mode or storage full: the account flag covers it.
  }
}

export function needsSport(user) {
  return isNewMember(user) && !user.primarySport && !doneOnDevice("sport", user.id);
}

export function needsStart(user) {
  return isNewMember(user) && !user.welcomeDone && !doneOnDevice("start", user.id);
}

export async function markStarted(user) {
  markDoneOnDevice("start", user.id);
  const { error } = await supabase.auth.updateUser({ data: { welcomeDone: true } });
  if (error) console.error("Couldn't save that the free month was started", error);
}

// An invite code typed on the signup screen before "Continue with Google": the account doesn't
// exist yet, so it's kept on this device and used by the invite-code screen once they're back.
const PENDING_INVITE_KEY = "kairos_pending_invite_v1";

export function savePendingInvite(code) {
  try {
    if (code) window.localStorage.setItem(PENDING_INVITE_KEY, code);
    else window.localStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // Without storage they type it again on the invite screen.
  }
}

export function takePendingInvite() {
  try {
    const code = window.localStorage.getItem(PENDING_INVITE_KEY);
    window.localStorage.removeItem(PENDING_INVITE_KEY);
    return code || "";
  } catch {
    return "";
  }
}
