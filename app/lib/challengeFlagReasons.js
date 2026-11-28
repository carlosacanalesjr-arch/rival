// Shared by the flag modal (client) and /api/challenge-flags (server) — no "use client" so both
// can import it.
export const FLAG_REASONS = [
  "Photo doesn't match result",
  "Result seems unrealistic",
  "No proof / wrong photo",
  "Other",
];

export function resultKey(challengeId, entryId) {
  return `${challengeId}:${entryId}`;
}
