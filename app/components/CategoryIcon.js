// One consistent line-icon set for every challenge/program category — replaces the emoji that
// used to stand in as icons. All icons share the same 24×24 grid, 1.75 stroke, round caps/joins
// and `currentColor`, so they inherit text color and match the hand-rolled Lucide-style SVGs used
// across the rest of the app (BackIcon, CameraIcon, TrophyIcon, …). Size is the only knob.
const PATHS = {
  Running: (
    <>
      <path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" />
      <path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" />
      <path d="M16 17h4M4 13h4" />
    </>
  ),
  Biking: (
    <>
      <circle cx="18.5" cy="17.5" r="3.5" />
      <circle cx="5.5" cy="17.5" r="3.5" />
      <circle cx="15" cy="5" r="1" />
      <path d="M12 17.5V14l-3-3 4-3 2 3h2" />
    </>
  ),
  // Ski erg: top housing, two pull cables with handles, flywheel at the base.
  SkiErg: (
    <>
      <path d="M6 3h12" />
      <path d="M9 3v8M15 3v8" />
      <path d="M7.5 11h3M13.5 11h3" />
      <circle cx="12" cy="17.5" r="3.5" />
    </>
  ),
  // Rowing: oar across a wave line.
  Rowing: (
    <>
      <path d="M5 17 17 5" />
      <path d="m15.5 3.5 5 5-2 2-5-5Z" />
      <path d="M2 20c1.5 0 1.5-1.2 3.3-1.2S7 20 8.7 20s1.7-1.2 3.3-1.2 1.7 1.2 3.3 1.2 1.7-1.2 3.4-1.2S20.4 20 22 20" />
    </>
  ),
  // Barbell: bar with two plates and collars.
  "Olympic Weightlifting": (
    <>
      <path d="M2 12h20" />
      <rect x="5" y="6.5" width="3" height="11" rx="1" />
      <rect x="16" y="6.5" width="3" height="11" rx="1" />
      <path d="M3.5 9.5v5M20.5 9.5v5" />
    </>
  ),
  // Pilates: a magic circle (ring) with its two pads.
  Pilates: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M10 2.5h4M10 21.5h4" />
    </>
  ),
  HYROX: (
    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5Z" />
  ),
  DEKA: <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z" />,
  // Kettlebell.
  // Strength: a dumbbell.
  Strength: (
    <>
      <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
    </>
  ),
  "Strength & Conditioning": (
    <>
      <path d="M8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5" />
      <circle cx="12" cy="15" r="6" />
    </>
  ),
  // Our own icon (a stopwatch with a check), never an agency's badge, patch or seal.
  "Safety Prep": (
    <>
      <circle cx="12" cy="14" r="7" />
      <path d="M10 2h4M12 2v5M18.5 7.5 20 6" />
      <path d="m9.5 14 1.75 1.75L14.5 12.5" />
    </>
  ),
  "Public Safety Prep": (
    <>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
};

// Generic fallback (target) for any category not mapped above.
const FALLBACK = (
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1" />
  </>
);

export default function CategoryIcon({ category, size = 20, className = "" }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden
    >
      {PATHS[category] ?? FALLBACK}
    </svg>
  );
}

// Small status glyphs used in place of ✓ / ⚠ text characters, same stroke style.
export function CheckIcon({ size = 12, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export function AlertIcon({ size = 12, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  );
}

export function FlagIcon({ size = 12, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7" />
    </svg>
  );
}
