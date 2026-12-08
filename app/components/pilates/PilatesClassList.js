"use client";

import { useRouter } from "next/navigation";
import ImageSlot from "@/app/components/ImageSlot";
import { useContentEntry } from "@/app/lib/ExerciseContentContext";
import { getClassType } from "@/app/lib/pilates/pilatesConfig";
import {
  buildBaseClass,
  classNumbers,
  pilatesClassKey,
  pilatesClassThumbKey,
  pilatesTypeImageKey,
} from "@/app/lib/pilates/pilatesContent";
import { PilatesHeader, NotFound, ChevronRight } from "@/app/components/pilates/PilatesShared";

function ClassRow({ type, classNumber }) {
  const { content } = useContentEntry(pilatesClassKey(type.slug, classNumber), buildBaseClass(type.slug, classNumber));
  const router = useRouter();
  const meta = [content.focus?.length, content.focus?.intensity].filter(Boolean).join(" · ");
  const open = () => router.push(`/programs/pilates/${type.slug}/${classNumber}`);

  // A div rather than a <Link>, like TrainingFlow's DayRow: the thumbnail's upload button
  // (trainer-only) can't sit inside a link without the link swallowing its click.
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
      className="flex cursor-pointer items-center gap-3 rounded-xl border border-border-subtle bg-surface p-3 transition hover:border-rival-red/40"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border-subtle text-sm font-extrabold text-muted">
        {classNumber}
      </span>
      {/* stopPropagation so uploading/replacing the thumbnail doesn't also open the class */}
      <div onClick={(e) => e.stopPropagation()} className="shrink-0">
        <ImageSlot
          mediaKey={pilatesClassThumbKey(type.slug, classNumber)}
          alt={content.label}
          compact
          showLabel={false}
          className="h-10 w-10 rounded-lg"
        />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-foreground">{content.label}</p>
        <p className="mt-0.5 truncate text-xs text-muted-2">
          {meta || content.focus?.targetAreas || "Details coming soon"}
        </p>
      </div>
      <ChevronRight className="shrink-0 text-muted" />
    </div>
  );
}

export default function PilatesClassList({ slug }) {
  const type = getClassType(slug);
  if (!type) return <NotFound message="Class type not found" />;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <PilatesHeader title={type.name} backHref="/programs/pilates" />
      <main className="mx-auto w-full max-w-md flex-1 pb-16">
        <div className="relative mx-4 mt-4 flex min-h-44 flex-col justify-end overflow-hidden rounded-2xl">
          <div className="absolute inset-0">
            <ImageSlot
              mediaKey={pilatesTypeImageKey(type.slug)}
              alt={`${type.name} background`}
              label="Add image"
              cornerControlsOnly
              className="h-full w-full"
            />
          </div>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/55 to-transparent" aria-hidden />
          <div className="relative z-10 p-4">
            <p className="text-xs font-bold text-white/80">Pilates</p>
            <h2 className="mt-1 text-xl font-extrabold text-white">{type.name}</h2>
            <p className="mt-1 text-sm text-white/80">{type.description}</p>
          </div>
        </div>
        <div className="mt-4 space-y-2 px-4">
          {classNumbers(type).map((n) => (
            <ClassRow key={n} type={type} classNumber={n} />
          ))}
        </div>
      </main>
    </div>
  );
}
