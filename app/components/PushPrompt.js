"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { IphoneSteps, REMINDER_TIMES } from "@/app/components/PushNotificationsGuide";
import { PUSH_PROMPT_EVENT, enablePush, pushStatus } from "@/app/lib/pushClient";

// After joining a daily challenge (requestPushPrompt in app/lib/pushClient.js): offer to turn on
// push reminders on this device. Not shown when they're already on, or push isn't set up yet.
// On iPhone outside the Home Screen app, shows the Add to Home Screen steps instead.
export default function PushPrompt() {
  const { user } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const userId = user?.id || null;

  useEffect(() => {
    if (!userId) return;
    const onPrompt = async () => {
      const s = await pushStatus();
      if (!s.configured || s.on || s.permission === "denied") return;
      if (!s.supported && !s.ios) return;
      setError("");
      setStatus(s);
    };
    window.addEventListener(PUSH_PROMPT_EVENT, onPrompt);
    return () => window.removeEventListener(PUSH_PROMPT_EVENT, onPrompt);
  }, [userId]);

  if (!status || !userId) return null;
  const close = () => setStatus(null);
  const iphoneSteps = status.ios && !status.standalone;

  const turnOn = async () => {
    setBusy(true);
    const result = await enablePush();
    setBusy(false);
    if (result.ok) close();
    else setError(result.error);
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="push-prompt-title" className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={close}>
      <div className="w-full max-w-sm rounded-3xl border border-border-subtle bg-surface p-6 shadow-2xl" onClick={(e) => e.stopPropagation()} data-testid="push-prompt">
        <p id="push-prompt-title" className="text-lg font-extrabold leading-snug text-foreground">
          Turn on reminders?
        </p>
        <p className="mt-2 text-sm text-foreground-secondary">
          We&apos;ll send a notification at {REMINDER_TIMES} if today&apos;s goal isn&apos;t done yet.
        </p>
        {iphoneSteps ? (
          <>
            <p className="mt-4 text-xs font-bold uppercase tracking-wide text-muted">On iPhone</p>
            <IphoneSteps />
            <button
              type="button"
              onClick={() => {
                close();
                router.push("/settings#notifications");
              }}
              className="btn btn-primary mt-5 w-full"
            >
              Open notification settings
            </button>
          </>
        ) : (
          <button type="button" onClick={turnOn} disabled={busy} className="btn btn-primary mt-5 w-full">
            {busy ? "Turning on…" : "Turn on notifications"}
          </button>
        )}
        {error && <p className="mt-2 text-center text-meta text-rival-red">{error}</p>}
        <button type="button" onClick={close} className="btn btn-secondary mt-2 w-full">
          Not now
        </button>
      </div>
    </div>
  );
}
