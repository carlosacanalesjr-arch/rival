// Stand-in artwork for events with no photo of their own (official events always use it, so no
// organizer's logo or photos are shown): the event type's icon on a soft gradient. Types missing
// here get the calendar.

const ICONS = {
  // Finish flag
  races: (
    <>
      <path d="M5 21V4" strokeLinecap="round" />
      <path d="M5 4h12l-2 4 2 4H5" strokeLinejoin="round" />
    </>
  ),
  // Booth with a banner
  expos: (
    <>
      <path d="M3 9h18l-2-5H5L3 9Z" strokeLinejoin="round" />
      <path d="M5 9v11M19 9v11M3 20h18M9 20v-6h6v6" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  // Heart with a pulse
  health: (
    <>
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" strokeLinejoin="round" />
      <path d="M7.5 12h2.5l1.5-2.5 2 4 1.5-1.5h1.5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  // Presentation board
  workshops: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="1.5" />
      <path d="M12 16v4M8 20h8M7 12l3-3 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  // Group of people
  community: (
    <>
      <circle cx="9" cy="8" r="3" />
      <circle cx="17" cy="9" r="2.3" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.3c2.9-.6 6 1.4 6 4.7" strokeLinecap="round" />
    </>
  ),
};

const CALENDAR = (
  <>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M8 3v4M16 3v4M3 10h18" strokeLinecap="round" />
  </>
);

const TINTS = {
  races: "from-rival-red/35 via-rival-red/10 to-orange-500/20 text-rival-red",
  expos: "from-violet-500/30 via-violet-500/10 to-sky-500/20 text-violet-300",
  health: "from-emerald-500/30 via-emerald-500/10 to-teal-400/20 text-emerald-300",
  workshops: "from-amber-500/30 via-amber-500/10 to-orange-400/20 text-amber-300",
  community: "from-sky-500/30 via-sky-500/10 to-indigo-500/20 text-sky-300",
};

export default function EventTypeArt({ type, size = "md" }) {
  const px = size === "lg" ? 56 : 44;
  return (
    <div
      aria-hidden
      className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${TINTS[type] || "from-surface-raised to-surface text-muted-3"}`}
    >
      <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        {ICONS[type] || CALENDAR}
      </svg>
    </div>
  );
}
