"use client";

// Asks the points pop-up (app/components/PointsCelebration.js) to check for new points now, e.g.
// right after an action that can earn them. It also checks on app load and when the app comes
// back into view (awards like placement bonuses land while the member is away).
export const POINTS_CHECK_EVENT = "kairos:points-check";

export function requestPointsCheck() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(POINTS_CHECK_EVENT));
}
