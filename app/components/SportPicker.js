"use client";

import { HOME_SPORTS } from "@/app/lib/homeSports";

// Main sport (one) and extra sports (any), for onboarding and Settings (app/lib/homeSports.js).
// Home shows challenges for these.
export default function SportPicker({ main, extras, onChange }) {
  const chip = (on) =>
    `min-h-10 rounded-full border px-3.5 text-xs font-semibold transition ${
      on ? "border-rival-red bg-rival-red/15 text-rival-red" : "border-border-subtle bg-surface text-muted hover:border-border-strong"
    }`;
  const pickMain = (sport) => onChange({ main: sport, extras: extras.filter((s) => s !== sport) });
  const toggleExtra = (sport) =>
    onChange({ main, extras: extras.includes(sport) ? extras.filter((s) => s !== sport) : [...extras, sport] });
  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="text-sm font-semibold text-foreground">Main sport</legend>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Main sport">
          {HOME_SPORTS.map((sport) => (
            <button key={sport} type="button" role="radio" aria-checked={main === sport} onClick={() => pickMain(sport)} className={chip(main === sport)}>
              {sport}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-semibold text-foreground">
          Other sports <span className="font-normal text-muted-2">(optional)</span>
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {HOME_SPORTS.filter((s) => s !== main).map((sport) => (
            <button
              key={sport}
              type="button"
              aria-pressed={extras.includes(sport)}
              aria-label={`Also ${sport}`}
              onClick={() => toggleExtra(sport)}
              className={chip(extras.includes(sport))}
            >
              {sport}
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
