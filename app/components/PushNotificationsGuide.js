"use client";

import { useEffect, useState } from "react";
import { PUSH_REMINDER_HOURS } from "@/app/lib/hundredDays";
import { disablePush, enablePush, pushStatus } from "@/app/lib/pushClient";

const hourLabel = (h) => `${((h + 11) % 12) + 1} ${h < 12 ? "AM" : "PM"}`;
export const REMINDER_TIMES = `${PUSH_REMINDER_HOURS.map(hourLabel).join(" and ")} Central`;

// iPhone: push works only from the Home Screen app (iOS 16.4 or later).
export function IphoneSteps({ compact = false }) {
  return (
    <ol className={`list-decimal space-y-1.5 pl-5 text-sm text-foreground-secondary ${compact ? "" : "mt-2"}`} data-testid="iphone-steps">
      <li>Open Kairos in Safari.</li>
      <li>
        Tap <span className="font-semibold text-foreground">Share</span> (the square with an arrow), then{" "}
        <span className="font-semibold text-foreground">Add to Home Screen</span>, then <span className="font-semibold text-foreground">Add</span>.
      </li>
      <li>Open Kairos from your Home Screen and sign in.</li>
      <li>
        Go to Settings → Notifications, tap <span className="font-semibold text-foreground">Turn on notifications</span>, then{" "}
        <span className="font-semibold text-foreground">Allow</span>.
      </li>
    </ol>
  );
}

// Settings: "Turn on notifications", with how-to steps for iPhone and other devices.
export default function PushNotificationsGuide() {
  const [status, setStatus] = useState(null); // pushStatus() result
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    pushStatus().then((s) => !cancelled && setStatus(s));
    return () => {
      cancelled = true;
    };
  }, []);

  const turnOn = async () => {
    setBusy(true);
    setMessage("");
    const result = await enablePush();
    setMessage(result.ok ? "Notifications are on for this device." : result.error);
    setStatus(await pushStatus());
    setBusy(false);
  };
  const turnOff = async () => {
    setBusy(true);
    setMessage("");
    const result = await disablePush();
    setMessage(result.ok ? "Notifications are off for this device." : result.error);
    setStatus(await pushStatus());
    setBusy(false);
  };

  const iphoneNeedsHomeScreen = status?.ios && !status?.standalone;
  return (
    <div className="mt-6 rounded-2xl border border-border-subtle bg-surface p-4" data-testid="push-guide">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-foreground">Turn on notifications</p>
          <p className="mt-0.5 text-sm text-muted-2">
            Get a reminder at {REMINDER_TIMES} when today&apos;s daily challenge goal isn&apos;t done. Uses the &quot;Daily challenge reminders&quot; setting.
          </p>
        </div>
        {status?.on && <span className="shrink-0 rounded-full bg-green-500/15 px-2 py-0.5 text-label font-bold text-green-400">On</span>}
      </div>

      {status && !status.configured && <p className="mt-3 text-sm text-muted-2">Push notifications are coming soon.</p>}

      {status?.configured && !iphoneNeedsHomeScreen && status.supported && (
        <div className="mt-3">
          {status.on ? (
            <button type="button" onClick={turnOff} disabled={busy} className="btn btn-secondary w-full">
              {busy ? "Turning off…" : "Turn off on this device"}
            </button>
          ) : (
            <button type="button" onClick={turnOn} disabled={busy} className="btn btn-primary w-full" data-testid="push-turn-on">
              {busy ? "Turning on…" : "Turn on notifications"}
            </button>
          )}
          {status.permission === "denied" && !status.on && (
            <p className="mt-2 text-meta text-muted-2">Notifications are blocked for Kairos. Allow them in your browser&apos;s site settings, then tap the button again.</p>
          )}
        </div>
      )}
      {message && <p className="mt-2 text-sm text-foreground-secondary">{message}</p>}

      <div className="mt-4 space-y-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-muted">iPhone or iPad</p>
          <IphoneSteps />
          <p className="mt-1.5 text-meta text-muted-2">Needs iOS 16.4 or later. Already blocked? Settings app → Notifications → Kairos → Allow Notifications.</p>
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-muted">Android or computer</p>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-foreground-secondary">
            <li>Tap Turn on notifications.</li>
            <li>Choose Allow when your browser asks.</li>
          </ol>
        </div>
      </div>
    </div>
  );
}
