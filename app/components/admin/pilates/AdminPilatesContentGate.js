"use client";

import { usePilatesContent } from "@/app/lib/pilates/pilatesStore";

// Pilates content is stored in Supabase. Editors stay hidden until it has loaded, so an edit can
// never be based on placeholders and overwrite real content.
export default function AdminPilatesContentGate({ children }) {
  const { ready, error, retry } = usePilatesContent();
  if (error) {
    return (
      <div className="mt-8 text-center">
        <p className="text-sm font-bold text-foreground">{error}</p>
        <p className="mt-1 text-xs text-muted-2">
          If this keeps happening, check that supabase/migrations/20261210000000_pilates_content.sql has been run.
        </p>
        <button onClick={retry} className="mt-3 rounded-full bg-rival-red px-4 py-2 text-xs font-bold text-white">
          Try again
        </button>
      </div>
    );
  }
  if (!ready) return <p className="mt-8 text-center text-sm text-muted-2">Loading Pilates content…</p>;
  return children;
}
