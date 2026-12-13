"use client";

import { useRouter } from "next/navigation";
import { KAIROS_COPY } from "@/app/lib/kairosCopy";

function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Settings > About Kairos. Wording: KAIROS_COPY.about (app/lib/kairosCopy.js).
export default function AboutKairosScreen() {
  const router = useRouter();
  const copy = KAIROS_COPY.about;
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
        <button onClick={() => router.back()} aria-label="Back" className="text-foreground-secondary hover:text-foreground">
          <BackIcon />
        </button>
        <h1 className="text-base font-bold text-foreground">{copy.title}</h1>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-6 py-10">
        <h2 className="text-3xl font-extrabold tracking-tight text-foreground">
          KAIROS<span className="text-rival-red">.</span>
        </h2>
        <p className="mt-5 text-base leading-relaxed text-foreground-secondary">{copy.text}</p>
      </main>
    </div>
  );
}
