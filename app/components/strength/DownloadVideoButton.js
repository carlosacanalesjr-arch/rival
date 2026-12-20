"use client";

import { useState } from "react";
import { authFetch } from "@/app/lib/authFetch";

// "Download my video": asks for a short-lived download link to the member's own result video
// (/api/challenges/[id]/my-video) and opens it. Used on the retention notice and the challenge page.
export default function DownloadVideoButton({ challengeId, className = "" }) {
  const [state, setState] = useState("idle"); // idle | busy | expired | error
  const [message, setMessage] = useState(null);

  const download = async () => {
    setState("busy");
    setMessage(null);
    try {
      const res = await authFetch(`/api/challenges/${encodeURIComponent(challengeId)}/my-video`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setState(data.expired ? "expired" : "error");
        setMessage(data.error || "Couldn't get your video. Try again.");
        return;
      }
      window.location.assign(data.url);
      setState("idle");
    } catch {
      setState("error");
      setMessage("Couldn't get your video. Try again.");
    }
  };

  if (state === "expired") return <p className="mt-2 text-xs font-semibold text-muted-2">Video expired</p>;
  return (
    <>
      <button
        type="button"
        onClick={download}
        disabled={state === "busy"}
        className={
          className ||
          "mt-2 inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3 text-xs font-semibold text-foreground disabled:opacity-50"
        }
      >
        {state === "busy" ? "Getting your video…" : "Download my video"}
      </button>
      {message && <p className="mt-1 text-xs text-rival-red">{message}</p>}
    </>
  );
}
