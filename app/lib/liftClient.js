"use client";

// Olympic Weightlifting PR tracking, from the app (server: app/lib/server/liftStore.js).
import { authFetch } from "@/app/lib/authFetch";

async function call(url, options) {
  try {
    const res = await authFetch(url, options);
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ...body };
  } catch {
    return { ok: false, error: "Couldn't reach Kairos. Check your connection." };
  }
}

const json = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// { badges, prCount, month, monthLabel, monthStatus, points, reviewed, earnedMonths }
export const fetchLiftStatus = () => call("/api/lift-prs", { cache: "no-store" });

// A signed link to a lift log's video ({ url }). `download`: the owner's own, as a download.
export const fetchLiftVideo = ({ challengeId, userId, logId, download = false }) =>
  call(
    `/api/lift-prs/video?${new URLSearchParams({ challengeId, logId, ...(userId ? { userId } : {}), ...(download ? { download: "1" } : {}) })}`,
    { cache: "no-store" }
  );

export const disputeLiftVideo = ({ challengeId, userId, logId, reason }) => call("/api/lift-prs/disputes", json({ challengeId, userId, logId, reason }));

export const fetchLiftReviews = () => call("/api/admin/lift-prs", { cache: "no-store" });
export const decideLiftReview = (item, decision) =>
  call("/api/admin/lift-prs", json({ challengeId: item.challengeId, userId: item.userId, logId: item.logId, decision }));
