"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/app/lib/AuthContext";
import { isDisputeAdminEmail } from "@/app/lib/trainerAccess";

export default function AdminLayout({ children }) {
  const { user, initializing, setViewAsMember } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  // The real role: /admin stays open while "View as member" is on, so it can be switched back.
  const isTrainer = Boolean(user?.isRealTrainer);

  // `initializing` tracks the real supabase.auth.getSession() round trip (see
  // AuthContext.js) rather than guessing at how long client hydration takes — a hard page
  // load or refresh on an /admin/* URL needs to actually wait for that session check before
  // it's safe to conclude "not a trainer" and redirect, since until it resolves `user` is
  // indistinguishable from a genuinely logged-out visitor.
  useEffect(() => {
    if (!initializing && !isTrainer) router.replace("/");
  }, [initializing, isTrainer, router]);

  if (initializing || !isTrainer) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p className="text-sm text-muted-2">Checking access…</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
        <Link href="/admin" className="text-sm font-extrabold text-foreground">
          Admin <span className="text-rival-red">·</span> Kairos
        </Link>
        <nav className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
          <button
            type="button"
            onClick={() => setViewAsMember(!user.viewingAsMember, user.viewingAsMember ? undefined : "/")}
            className="rounded-full border border-amber-500/40 px-2.5 py-1 text-xs font-semibold text-amber-400 hover:bg-amber-500/10"
            data-testid="admin-view-as-member"
          >
            {user.viewingAsMember ? "Back to admin view" : "View as member"}
          </button>
          <Link
            href="/admin"
            className={`text-xs font-semibold ${pathname === "/admin" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Programs
          </Link>
          <Link
            href="/admin/upload"
            className={`text-xs font-semibold ${pathname === "/admin/upload" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Upload
          </Link>
          <Link
            href="/admin/reports"
            className={`text-xs font-semibold ${pathname === "/admin/reports" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Reports
          </Link>
          <Link
            href="/admin/challenges"
            className={`text-xs font-semibold ${pathname === "/admin/challenges" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Challenges
          </Link>
          <Link
            href="/admin/safety-prep"
            className={`text-xs font-semibold ${pathname === "/admin/safety-prep" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Safety Prep
          </Link>
          <Link
            href="/admin/kairos-ready"
            className={`text-xs font-semibold ${pathname === "/admin/kairos-ready" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Kairos Ready
          </Link>
          <Link
            href="/admin/hyrox-sims"
            className={`text-xs font-semibold ${pathname === "/admin/hyrox-sims" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            HYROX Sims
          </Link>
          <Link
            href="/admin/codes"
            className={`text-xs font-semibold ${pathname === "/admin/codes" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Codes
          </Link>
          <Link
            href="/admin/events"
            className={`text-xs font-semibold ${pathname === "/admin/events" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Events
          </Link>
          <Link
            href="/admin/partners"
            className={`text-xs font-semibold ${pathname === "/admin/partners" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Partners
          </Link>
          <Link
            href="/admin/taper"
            className={`text-xs font-semibold ${pathname === "/admin/taper" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Taper
          </Link>
          <Link
            href="/admin/cardio"
            className={`text-xs font-semibold ${pathname === "/admin/cardio" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Cardio
          </Link>
          <Link
            href="/admin/flags"
            className={`text-xs font-semibold ${pathname === "/admin/flags" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Flags
          </Link>
          <Link
            href="/admin/strength"
            className={`text-xs font-semibold ${pathname === "/admin/strength" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Strength
          </Link>
          <Link
            href="/admin/analytics"
            className={`text-xs font-semibold ${pathname === "/admin/analytics" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Analytics
          </Link>
          <Link
            href="/admin/storage"
            className={`text-xs font-semibold ${pathname === "/admin/storage" ? "text-foreground" : "text-muted hover:text-foreground"}`}
          >
            Storage
          </Link>
          {isDisputeAdminEmail(user?.email) && (
            <Link
              href="/admin/disputes"
              className={`text-xs font-semibold ${pathname === "/admin/disputes" ? "text-foreground" : "text-muted hover:text-foreground"}`}
            >
              Disputes
            </Link>
          )}
          <Link href="/" className="text-xs font-semibold text-muted hover:text-foreground">
            Back to app
          </Link>
        </nav>
      </header>
      {/* Analytics has wide tables and charts; every other admin page is phone width. */}
      <main className={`mx-auto w-full flex-1 px-4 pb-12 pt-4 ${pathname === "/admin/analytics" ? "max-w-6xl" : "max-w-md"}`}>{children}</main>
    </div>
  );
}
