"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import ImageSlot from "@/app/components/ImageSlot";
import { getProgram } from "@/app/lib/programsData";
import { PILATES_CLASS_TYPES, PILATES_PRICING, formatPrice } from "@/app/lib/pilates/pilatesConfig";
import { PILATES_PROGRAM_ID, pilatesTypeImageKey } from "@/app/lib/pilates/pilatesContent";
import { usePilatesAccess } from "@/app/lib/pilates/PilatesAccessContext";
import { PilatesHeader, InfoTile, ChevronRight } from "@/app/components/pilates/PilatesShared";

// The Pilates program page: same layout as ProgramDetail (hero, overview, coach), but its
// breakdown is the list of class types instead of a 3-month week plan.
export default function PilatesHome() {
  const program = getProgram(PILATES_PROGRAM_ID);
  const { isTrainer } = usePilatesAccess();
  const router = useRouter();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <PilatesHeader
        title={program.title}
        backHref="/programs"
        right={
          isTrainer && (
            <Link href="/admin/pilates" className="shrink-0 text-xs font-semibold text-rival-red">
              Edit in Admin
            </Link>
          )
        }
      />

      <main className="mx-auto w-full max-w-md flex-1 pb-16">
        <div className="relative h-44 w-full">
          <ImageSlot
            mediaKey={`program-hero:${program.id}`}
            alt={`${program.title} hero image`}
            label="Add program image"
            className="h-full w-full"
          />
        </div>

        <div className="relative border-b border-border-subtle bg-surface px-4 pb-5 pt-5">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-rival-red to-orange-500" aria-hidden />
          <span className="inline-block rounded-full bg-rival-red/15 px-2.5 py-1 text-[11px] font-bold text-rival-red">
            {program.category}
          </span>
          <h2 className="mt-3 text-2xl font-extrabold text-foreground">{program.title}</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">{program.fullDescription}</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <InfoTile label="Class Types" value={PILATES_CLASS_TYPES.length} />
            <InfoTile label="Format" value="On demand" />
            <InfoTile label="Category" value={program.category} />
            <InfoTile label="Add-on" value={`${formatPrice(PILATES_PRICING.addOnMonthly)}/mo`} />
          </div>
        </div>

        <section className="mt-6 px-4">
          <h3 className="text-base font-bold text-foreground">Your Coach</h3>
          <div className="mt-3 flex items-center gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-rival-red to-rival-red-dim text-lg font-extrabold text-white">
              {program.coach.initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-foreground">{program.coach.name}</p>
              <p className="truncate text-xs text-rival-red">{program.coach.title}</p>
              <p className="mt-1 text-xs text-muted">{program.coach.bio}</p>
            </div>
          </div>
        </section>

        <section className="mt-6">
          <h3 className="px-4 text-base font-bold text-foreground">Class Types</h3>
          <ul className="mx-4 mt-3 space-y-3">
            {PILATES_CLASS_TYPES.map((type) => (
              <li key={type.slug}>
                {/* A div rather than a <Link>, like the Browse category cards: the background's
                    corner upload button (trainer-only) can't sit inside a link. */}
                <div
                  role="link"
                  tabIndex={0}
                  onClick={() => router.push(`/programs/pilates/${type.slug}`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      router.push(`/programs/pilates/${type.slug}`);
                    }
                  }}
                  className="relative flex min-h-28 cursor-pointer flex-col justify-end overflow-hidden rounded-2xl border border-border-subtle"
                >
                  <div className="absolute inset-0">
                    <ImageSlot
                      mediaKey={pilatesTypeImageKey(type.slug)}
                      alt={`${type.name} background`}
                      label="Add image"
                      cornerControlsOnly
                      className="h-full w-full"
                    />
                  </div>
                  <div
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/55 to-transparent"
                    aria-hidden
                  />
                  <div className="relative z-10 flex items-end justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white/80">
                        {type.classCount} class{type.classCount === 1 ? "" : "es"}
                      </p>
                      <p className="truncate text-base font-extrabold text-white">{type.name}</p>
                      <p className="mt-0.5 text-xs text-white/80">{type.description}</p>
                    </div>
                    <ChevronRight className="shrink-0 text-white/80" />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
