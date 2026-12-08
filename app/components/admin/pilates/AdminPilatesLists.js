"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContentEntry } from "@/app/lib/ExerciseContentContext";
import { PILATES_CLASS_TYPES, PILATES_PRICING, getClassType, formatPrice } from "@/app/lib/pilates/pilatesConfig";
import { buildBaseClass, classNumbers, pilatesClassKey } from "@/app/lib/pilates/pilatesContent";
import { BackIcon } from "@/app/components/admin/AdminIcons";
import { findLocalPilatesData, uploadLocalPilatesData } from "@/app/lib/pilates/pilatesStore";

// "contentCount,mediaCount" for Pilates edits still saved in this browser (from before content
// moved to Supabase). A string so useSyncExternalStore gets a stable snapshot.
function readLocalCounts() {
  const { content, media } = findLocalPilatesData();
  return `${content.length},${media.length}`;
}
function subscribeStorage(cb) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}

// One-time move of Pilates content entered before it was stored in Supabase. Hidden once there's
// nothing left in this browser.
function LocalContentImport() {
  const counts = useSyncExternalStore(subscribeStorage, readLocalCounts, () => "0,0");
  const [contentCount, mediaCount] = counts.split(",").map(Number);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  if (contentCount + mediaCount === 0 && !result) return null;

  if (result) {
    return (
      <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-foreground-secondary">
        Uploaded {result.uploaded} item{result.uploaded === 1 ? "" : "s"}
        {result.skipped > 0 && `, skipped ${result.skipped} already in Supabase`}
        {result.failed > 0 && `, ${result.failed} failed (try again)`}.
        {result.failed > 0 && (
          <button onClick={() => setResult(null)} className="ml-2 font-bold text-rival-red">
            Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
      <p className="text-xs font-bold text-amber-400">Content saved only in this browser</p>
      <p className="mt-1 text-xs text-muted">
        {contentCount} class{contentCount === 1 ? "" : "es"} and {mediaCount} video link/image
        {mediaCount === 1 ? "" : "s"} were entered before Pilates content moved to Supabase. Members can&apos;t see
        them until they&apos;re uploaded. Anything Supabase already has is left as is.
      </p>
      <button
        onClick={async () => {
          setBusy(true);
          setResult(await uploadLocalPilatesData());
          setBusy(false);
        }}
        disabled={busy}
        className="mt-2 rounded-full bg-rival-red px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-60"
      >
        {busy ? "Uploading…" : "Upload to Supabase"}
      </button>
    </div>
  );
}

// /admin/pilates: the class types. Pilates has no levels or weeks, so this replaces the usual
// level -> week -> day steps with class type -> class.
export function AdminPilatesHome() {
  const router = useRouter();
  return (
    <div>
      <button onClick={() => router.push("/admin")} className="flex items-center gap-2 text-sm text-muted hover:text-foreground">
        <BackIcon /> Programs
      </button>
      <div className="mt-3 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-foreground">Pilates Studio</h1>
          <p className="mt-1 text-sm text-muted-2">Pick a class type, then a class to edit.</p>
        </div>
        <Link
          href="/programs/pilates"
          className="shrink-0 rounded-full border border-border-subtle px-3.5 py-2 text-xs font-bold text-foreground-secondary hover:text-foreground"
        >
          View in app
        </Link>
      </div>

      <LocalContentImport />

      <div className="mt-4 grid grid-cols-2 gap-2">
        {PILATES_CLASS_TYPES.map((t) => (
          <Link
            key={t.slug}
            href={`/admin/pilates/${t.slug}`}
            className="rounded-xl border border-border-subtle bg-surface p-3 text-sm font-bold text-foreground transition hover:border-rival-red/40"
          >
            {t.name}
            <span className="mt-0.5 block truncate text-[11px] font-normal text-muted-2">
              {t.classCount} class{t.classCount === 1 ? "" : "es"}
            </span>
          </Link>
        ))}
      </div>

      <div className="mt-6 rounded-xl border border-border-subtle bg-surface p-3 text-[11px] leading-relaxed text-muted-2">
        <p>
          <span className="font-bold text-foreground-secondary">Class types and class counts</span> are set in{" "}
          <code className="text-foreground-secondary">app/lib/pilates/pilatesConfig.js</code>.
        </p>
        <p className="mt-1.5">
          <span className="font-bold text-foreground-secondary">Class content</span> (titles, focus, equipment,
          exercises, videos, images) saves to Supabase as you edit, and members see it right away.
        </p>
        <p className="mt-1.5">
          <span className="font-bold text-foreground-secondary">Add-on price:</span>{" "}
          {formatPrice(PILATES_PRICING.addOnMonthly)}/month (placeholder, same file) on top of the{" "}
          {formatPrice(PILATES_PRICING.basePlanMonthly)}/month plan, with a {PILATES_PRICING.trialDays}-day free trial.
        </p>
      </div>
    </div>
  );
}

function AdminClassLink({ slug, classNumber }) {
  const { content, isOverridden } = useContentEntry(pilatesClassKey(slug, classNumber), buildBaseClass(slug, classNumber));
  return (
    <Link
      href={`/admin/pilates/${slug}/${classNumber}`}
      className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface p-3 transition hover:border-rival-red/40"
    >
      <span className="min-w-0">
        <span className="block truncate text-sm font-bold text-foreground">{content.label}</span>
        <span className="block text-[11px] text-muted-2">{isOverridden ? "Edited" : "Placeholder content"}</span>
      </span>
      <span className="shrink-0 text-xs font-semibold text-rival-red">Edit</span>
    </Link>
  );
}

// /admin/pilates/[classType]: the classes in one type.
export function AdminPilatesClassList({ slug }) {
  const router = useRouter();
  const type = getClassType(slug);
  if (!type) return <p className="text-sm text-muted-2">Class type not found.</p>;

  return (
    <div>
      <button onClick={() => router.push("/admin/pilates")} className="flex items-center gap-2 text-sm text-muted hover:text-foreground">
        <BackIcon /> Class types
      </button>
      <h1 className="mt-3 text-xl font-extrabold text-foreground">{type.name}</h1>
      <p className="mt-1 text-sm text-muted-2">{type.description}</p>
      <div className="mt-4 space-y-2">
        {classNumbers(type).map((n) => (
          <AdminClassLink key={n} slug={slug} classNumber={n} />
        ))}
      </div>
    </div>
  );
}
