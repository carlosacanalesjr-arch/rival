// Explore > Races & Events: the event types. Edit this list to add, rename or reorder types; the
// filter chips, the posting form and the card badges all read it.
//
//   id     stored with each event: keep it once events use it (lowercase letters, digits, dashes)
//   label  what members see
//   hint   shown under the type in the posting form
//
// An event whose type was removed from this list still shows, with the badge "Event".
export const EVENT_TYPES = [
  { id: "races", label: "Races & Competitions", hint: "Races, HYROX, DEKA, CrossFit and other competitions" },
  { id: "expos", label: "Expos", hint: "Fitness and race expos" },
  { id: "health", label: "Health & Wellness", hint: "Health fairs, wellness events, screenings" },
  { id: "workshops", label: "Workshops & Seminars", hint: "Nutrition, mobility, clinics" },
  { id: "community", label: "Community", hint: "Group runs, charity workouts, meetups" },
];

export function eventTypeLabel(id) {
  return EVENT_TYPES.find((t) => t.id === id)?.label || "Event";
}

// Events posted before these types existed used sport names; they count as races.
export const LEGACY_EVENT_TYPES = { HYROX: "races", CrossFit: "races", DEKA: "races", Spartan: "races", Other: "community" };
