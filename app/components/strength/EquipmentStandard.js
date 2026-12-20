"use client";

// The equipment a test needs, as the admin entered it (Admin > Challenges > Templates):
// HYROX Wall Balls' ball weight and target height per division (app/lib/hyroxWallBalls.js), or
// the ball / RAM weight or box height of a DEKA test (app/lib/dekaTests.js). `division`: the member's own
// (Open / Pro), highlighted.
const pending = "Coming soon";
const pair = (men, women) => `${men || pending} men · ${women || pending} women`;

export default function EquipmentStandard({ challenge, division = null }) {
  if (challenge.divisionStandards && challenge.competitionDivisions) {
    return (
      <ul className="space-y-2" data-testid="equipment-standard">
        {challenge.competitionDivisions.map((d) => {
          const s = challenge.divisionStandards[d.key] || {};
          const mine = division === d.key;
          return (
            <li key={d.key} className={`rounded-xl border p-3 ${mine ? "border-rival-red/60 bg-rival-red/5" : "border-border-subtle bg-background"}`}>
              <p className="text-sm font-semibold text-foreground">
                {d.label}
                {mine ? <span className="ml-2 text-label uppercase text-rival-red">Your division</span> : null}
              </p>
              <p className="mt-1 text-meta text-muted">Ball: {pair(s.weightMen, s.weightWomen)}</p>
              <p className="text-meta text-muted">Target: {pair(s.targetMen, s.targetWomen)}</p>
            </li>
          );
        })}
      </ul>
    );
  }
  if (challenge.equipment) {
    return (
      <p data-testid="equipment-standard">
        {challenge.equipment.label}: {pair(challenge.equipment.men, challenge.equipment.women)}
      </p>
    );
  }
  return null;
}

export const hasEquipmentStandard = (challenge) => Boolean(challenge?.divisionStandards || challenge?.equipment);
