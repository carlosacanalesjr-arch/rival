"use client";

import { authFetch } from "@/app/lib/authFetch";

// Browser side of web push for daily challenge reminders (server: app/lib/server/pushStore.js;
// service worker: public/sw.js). Used by Settings (PushNotificationsGuide.js) and the prompt after
// joining a daily challenge (PushPrompt.js).

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
export const PUSH_PROMPT_EVENT = "kairos:push-prompt";

// Ask the app-wide prompt (PushPrompt.js) to offer notifications, e.g. right after joining.
export function requestPushPrompt() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PUSH_PROMPT_EVENT));
}

// What this device can do: { supported, ios, standalone, permission, configured }.
// On iPhone, push works only once the app is on the Home Screen and opened from there.
export function pushSupport() {
  if (typeof window === "undefined") return { supported: false, ios: false, standalone: false, permission: "default", configured: false };
  const ua = navigator.userAgent || "";
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return { supported, ios, standalone, permission: supported ? Notification.permission : "default", configured: Boolean(PUBLIC_KEY) };
}

function keyBytes(base64) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

// This device's subscription, if it has one (registers the service worker first).
export async function deviceSubscription() {
  if (!pushSupport().supported) return null;
  try {
    const reg = await registration();
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

// Whether this device gets reminders: subscribed in the browser and saved for this member.
export async function pushStatus() {
  const support = pushSupport();
  if (!support.supported || !support.configured) return { ...support, on: false };
  const sub = await deviceSubscription();
  if (!sub || support.permission !== "granted") return { ...support, on: false };
  try {
    const res = await authFetch(`/api/push/subscription?endpoint=${encodeURIComponent(sub.endpoint)}`);
    const data = res.ok ? await res.json() : {};
    return { ...support, configured: data.configured !== false, on: Boolean(data.subscribed) };
  } catch {
    return { ...support, on: false };
  }
}

// Asks for permission (must follow a tap), subscribes and saves the device. Returns
// { ok } or { ok: false, error }.
export async function enablePush({ test = true } = {}) {
  const support = pushSupport();
  if (!support.configured) return { ok: false, error: "Push notifications aren't set up yet." };
  if (!support.supported) {
    return {
      ok: false,
      error: support.ios ? "On iPhone, add Kairos to your Home Screen first, then open it from there." : "This browser doesn't support notifications.",
    };
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return { ok: false, error: "Notifications are blocked. Allow them for Kairos in your device or browser settings, then try again." };
    }
    const reg = await registration();
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) }));
    const res = await authFetch("/api/push/subscription", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), test }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data.error || "Couldn't turn on notifications. Please try again." };
    }
    return { ok: true };
  } catch (err) {
    console.error("Couldn't turn on push", err);
    return { ok: false, error: "Couldn't turn on notifications. Please try again." };
  }
}

export async function disablePush() {
  const sub = await deviceSubscription();
  if (!sub) return { ok: true };
  try {
    await authFetch("/api/push/subscription", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    await sub.unsubscribe();
    return { ok: true };
  } catch (err) {
    console.error("Couldn't turn off push", err);
    return { ok: false, error: "Couldn't turn off notifications. Please try again." };
  }
}
