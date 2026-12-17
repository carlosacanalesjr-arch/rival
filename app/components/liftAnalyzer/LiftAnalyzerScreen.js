"use client";

import { useState } from "react";
import Link from "next/link";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import AnalyzeFlow from "@/app/components/liftAnalyzer/AnalyzeFlow";
import LiftHistory from "@/app/components/liftAnalyzer/LiftHistory";
import { useAuth } from "@/app/lib/AuthContext";
import { LIFT_ANALYZER_LAUNCHED, canOpenLiftAnalyzer } from "@/app/lib/liftAnalyzer/liftConfig";

// AI lift analyzer (Olympic Weightlifting). Members see Coming Soon until LIFT_ANALYZER_LAUNCHED
// (app/lib/liftAnalyzer/liftConfig.js) is on; trainer/admin accounts always get the full tool.

const TABS = ["Analyze", "My lifts"];

function Centered({ children }) {
  return <div className="flex flex-col items-center gap-3 px-6 pt-24 text-center">{children}</div>;
}

function ComingSoon() {
  return (
    <Centered>
      <span className="rounded-full bg-rival-red/15 px-2.5 py-1 text-[11px] font-bold text-rival-red">Olympic Weightlifting</span>
      <p className="text-lg font-bold text-foreground">The lift analyzer is coming soon</p>
      <p className="max-w-xs text-sm text-muted-2">
        Film your snatch or clean &amp; jerk from the side and see your bar path, bar speed, timing and positions. Check back soon.
      </p>
      <Link href="/programs" className="mt-2 rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white">
        Back to Programs
      </Link>
    </Centered>
  );
}

export default function LiftAnalyzerScreen() {
  const { user, initializing } = useAuth();
  const [tab, setTab] = useState(TABS[0]);
  const [savedCount, setSavedCount] = useState(0);

  let body;
  if (initializing) body = <Centered><p className="text-sm text-muted-2">Loading…</p></Centered>;
  else if (!user)
    body = (
      <Centered>
        <p className="text-lg font-bold text-foreground">Sign in to use the lift analyzer</p>
        <Link href="/login" className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white">
          Sign in
        </Link>
      </Centered>
    );
  else if (!canOpenLiftAnalyzer(user)) body = <ComingSoon />;
  else
    body = (
      <div className="px-4 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xl font-extrabold text-foreground">Lift analyzer</p>
            <p className="text-xs text-muted-2">Bar path, speed, timing and positions from a side-view video.</p>
          </div>
          {!LIFT_ANALYZER_LAUNCHED && (
            <span className="shrink-0 rounded-full border border-border-subtle bg-surface px-2.5 py-1 text-[10px] font-bold text-muted">
              Trainer preview
            </span>
          )}
        </div>
        <div className="mt-4 grid grid-cols-2 rounded-full border border-border-subtle bg-surface p-1" role="tablist">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-full py-2 text-sm font-bold ${tab === t ? "bg-rival-red text-white" : "text-muted"}`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="mt-4">
          {/* Both stay mounted so switching tabs doesn't throw away an analysis in progress. */}
          <div hidden={tab !== "Analyze"}>
            <AnalyzeFlow user={user} onSaved={() => setSavedCount((n) => n + 1)} />
          </div>
          {tab === "My lifts" && <LiftHistory refreshKey={savedCount} />}
        </div>
      </div>
    );

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 pb-28">{body}</main>
      <BottomNav />
    </div>
  );
}
