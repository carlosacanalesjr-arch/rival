"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/app/lib/AuthContext";

// The partner area. Any signed-in account can open it: it shows where their partner application
// stands, and approved partners' features. What a partner can do is checked by the server
// (app/lib/server/businessStore.js), never here.
export default function BusinessLayout({ children }) {
  const { user, initializing } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!initializing && !user) router.replace("/");
  }, [initializing, user, router]);

  if (initializing || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p className="text-sm text-muted-2">Checking access…</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
        <Link href="/business" className="text-sm font-extrabold text-foreground">
          Partner <span className="text-rival-red">·</span> Kairos
        </Link>
        <Link href="/" className="ml-auto text-xs font-semibold text-muted hover:text-foreground">
          Back to app
        </Link>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-12 pt-4">{children}</main>
    </div>
  );
}
