"use client";

import { useRouter } from "next/navigation";

// Full-page placeholder for a program whose category is still in comingSoonCategories —
// shown if someone lands on /programs/[id] or /programs/[id]/train via a direct link.
export default function ComingSoonScreen({ title, category }) {
  const router = useRouter();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
      <span className="rounded-full bg-rival-red/15 px-2.5 py-1 text-[11px] font-bold text-rival-red">{category}</span>
      <p className="text-lg font-bold text-foreground">{title} is coming soon</p>
      <p className="max-w-xs text-sm text-muted-2">
        We&apos;re still building this program. Check back soon — it&apos;ll show up in Programs as soon as it&apos;s ready.
      </p>
      <button
        onClick={() => router.push("/programs")}
        className="mt-2 rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white"
      >
        Back to Programs
      </button>
    </div>
  );
}
