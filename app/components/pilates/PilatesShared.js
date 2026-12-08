"use client";

import { useRouter } from "next/navigation";

export function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ChevronRight({ className = "" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <path d="m9 18 6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Same sticky header as ProgramDetail / TrainingFlow. `backHref` goes to a fixed page instead
// of history, so a deep link still has somewhere sensible to go back to.
export function PilatesHeader({ title, backHref, right }) {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
      <button
        onClick={() => (backHref ? router.push(backHref) : router.back())}
        aria-label="Back"
        className="text-foreground-secondary hover:text-foreground"
      >
        <BackIcon />
      </button>
      <h1 className="min-w-0 flex-1 truncate text-base font-bold text-foreground">{title}</h1>
      {right}
    </header>
  );
}

export function InfoTile({ label, value }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <p className="text-[10px] uppercase tracking-wide text-muted-2">{label}</p>
      <p className="mt-1 text-sm font-bold text-foreground">{value}</p>
    </div>
  );
}

export function NotFound({ message = "Class not found" }) {
  const router = useRouter();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
      <p className="text-lg font-bold text-foreground">{message}</p>
      <button
        onClick={() => router.push("/programs/pilates")}
        className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white"
      >
        Back to Pilates
      </button>
    </div>
  );
}
