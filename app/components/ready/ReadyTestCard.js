"use client";

import Link from "next/link";
import { READY_NAME, READY_URL, readyConfig } from "@/app/lib/readyTest";

// A link card to the Kairos Ready Test (/kairos-ready), on the Challenges page and in Safety Prep.
export default function ReadyTestCard({ className = "" }) {
  const cfg = readyConfig();
  return (
    <Link
      href={READY_URL}
      className={`flex items-center gap-3 rounded-2xl border border-border-subtle bg-gradient-to-br from-slate-800 to-slate-950 p-4 transition-colors hover:border-rival-red/50 ${className}`}
      data-testid="ready-card"
    >
      <span aria-hidden className="text-2xl">
        🎖️
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body font-bold text-white">{READY_NAME}</span>
        <span className="block text-meta text-white/70">
          {cfg.events.length} events · scored out of {cfg.events.length * 100} · Bronze to Elite badges · retest every {Math.round(cfg.retestDays / 30)} months
        </span>
      </span>
      <span aria-hidden className="text-white/60">
        →
      </span>
    </Link>
  );
}
