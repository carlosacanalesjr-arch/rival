// Server-only. Challenge video retention (the rules are in app/lib/videoRetention.js).
//
// runVideoRetention() is called by /api/cron/video-retention, which pg_cron calls every hour
// (supabase/migrations/20270103000000_deka_video_retention.sql). For every result video:
//   1. its challenge's results are final (FINALIZED_KEY finalizedAt), so it's due for deletion
//      `days` later (the admin's setting, /admin/storage);
//   2. DELETE_NOTICE_DAYS before that, the member is told (a "Download my video" notification if
//      their "Video deletion notices" setting is on), and the deletion date is fixed at no sooner
//      than DELETE_NOTICE_DAYS after the notice;
//   3. once that date passes, the file is removed from storage and the result is marked
//      `videoExpiredAt`. The result itself (score, rank, points, badge, photo) stays.
// Olympic Weightlifting lift log videos (liftStore.js) follow the same steps, counted from when the
// video was reviewed (or logged, if it needs no review); one waiting for review or disputed is held.
// A video that's part of an open dispute or appeal, an open flag, or a top-3 review still waiting
// for the admin is left alone (no notice, no deletion) until that's resolved.
import { getRedis, FINALIZED_KEY, CHALLENGE_FLAGS_KEY, VIDEO_RETENTION_DAYS_KEY, VIDEO_RETENTION_LAST_RUN_KEY } from "@/app/lib/kv";
import { getAllParticipants, getChallenge, getParticipant, notify, saveParticipant } from "@/app/lib/server/challengeStore";
import { getDisputes } from "@/app/lib/server/disputeStore";
import { getReviewQueue } from "@/app/lib/server/strengthStore";
import { withUserLock } from "@/app/lib/server/locks";
import { liftVideosForRetention, updateLiftVideo } from "@/app/lib/server/liftStore";
import { OPEN_STATUSES } from "@/app/lib/challengeDisputes";
import { VIDEO_BUCKET } from "@/app/lib/strengthChallenges";
import { DEFAULT_VIDEO_RETENTION_DAYS, DELETE_NOTICE_DAYS, cleanRetentionDays } from "@/app/lib/videoRetention";
import {
  NOTIFICATION_PREFS_TABLE,
  NOTIFICATION_PREF_DEFAULTS,
  isMissingTableError,
  prefsFromRow,
  readNotificationPrefsRow,
} from "@/app/lib/notificationPrefs";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getRetentionDays() {
  const saved = cleanRetentionDays(await getRedis().get(VIDEO_RETENTION_DAYS_KEY));
  return saved ?? DEFAULT_VIDEO_RETENTION_DAYS;
}

export async function setRetentionDays(days) {
  const clean = cleanRetentionDays(days);
  if (clean == null) return null;
  await getRedis().set(VIDEO_RETENTION_DAYS_KEY, clean);
  return clean;
}

export const getLastRetentionRun = async () => (await getRedis().get(VIDEO_RETENTION_LAST_RUN_KEY)) || null;

// What holds a video back: `${challengeId}:${userId}` -> reason.
async function heldResults() {
  const held = new Map();
  const [disputes, flags, queue] = await Promise.all([
    getDisputes(),
    getRedis().hgetall(CHALLENGE_FLAGS_KEY),
    getReviewQueue().catch((err) => {
      console.error("Couldn't read the review queue; holding nothing for review this run", err);
      return [];
    }),
  ]);
  for (const d of disputes) {
    if (OPEN_STATUSES.has(d.status)) held.set(`${d.challengeId}:${d.accusedId}`, d.appeal ? "open appeal" : "open dispute");
  }
  for (const record of Object.values(flags || {})) {
    const userId = record?.userId;
    if (userId && record.flags?.length) held.set(`${record.challengeId}:${userId}`, "open flag");
  }
  for (const item of queue) {
    if (!item.reviewStatus) held.set(`${item.challengeId}:${item.userId}`, "waiting for review");
  }
  return held;
}

// The member's "Video deletion notices" setting, read with the service role (the job runs with
// nobody signed in). Before its column exists it stays on.
async function wantsNotice(supabase, userId) {
  try {
    const read = (columns) => supabase.from(NOTIFICATION_PREFS_TABLE).select(columns).eq("user_id", userId).maybeSingle();
    const { data, error } = await readNotificationPrefsRow(read);
    if (error) return isMissingTableError(error) ? NOTIFICATION_PREF_DEFAULTS.videoDeletionNotices : true;
    return prefsFromRow(data).videoDeletionNotices;
  } catch {
    return true;
  }
}

const formatDay = (ms) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });

// One pass. `supabase` is the service-role client (deletes files, reads settings).
// Returns { days, checked, noticed, deleted, held, errors }.
export async function runVideoRetention(supabase, now = Date.now()) {
  const days = await getRetentionDays();
  const [participants, finalized, held] = await Promise.all([getAllParticipants(), getRedis().hgetall(FINALIZED_KEY), heldResults()]);
  const summary = { at: new Date(now).toISOString(), days, checked: 0, noticed: 0, deleted: 0, held: 0, errors: 0 };

  for (const p of participants) {
    if (!p.videoPath || p.videoExpiredAt) continue;
    const finalAt = Date.parse(finalized?.[p.challengeId]?.finalizedAt || "");
    if (!Number.isFinite(finalAt)) continue;
    summary.checked += 1;
    if (held.has(`${p.challengeId}:${p.userId}`)) {
      summary.held += 1;
      continue;
    }
    const due = finalAt + days * DAY_MS;
    try {
      if (!p.videoNoticeAt) {
        if (now < due - DELETE_NOTICE_DAYS * DAY_MS) continue;
        const deleteAfter = Math.max(due, now + DELETE_NOTICE_DAYS * DAY_MS);
        const challenge = getChallenge(p.challengeId);
        const title = challenge?.title || "a challenge";
        const send = await wantsNotice(supabase, p.userId);
        const saved = await withUserLock(p.userId, async () => {
          const fresh = await getParticipant(p.challengeId, p.userId);
          if (!fresh || fresh.videoNoticeAt || fresh.videoExpiredAt || fresh.videoPath !== p.videoPath) return false;
          await saveParticipant({ ...fresh, videoNoticeAt: new Date(now).toISOString(), videoDeleteAfter: new Date(deleteAfter).toISOString() });
          return true;
        });
        if (saved && send) {
          await notify(p.userId, {
            title: "Your challenge video will be deleted soon",
            body: `Your video for ${title} will be deleted on ${formatDay(deleteAfter)}. Your result, points and badge stay. Download it if you'd like to keep it.`,
            action: { type: "download_video", challengeId: p.challengeId },
          });
        }
        if (saved) summary.noticed += 1;
        continue;
      }
      // Never sooner than the date in the notice; a longer setting pushes it back.
      const deleteAfter = Math.max(Date.parse(p.videoDeleteAfter) || 0, due);
      if (now < deleteAfter) continue;
      const { error } = await supabase.storage.from(VIDEO_BUCKET).remove([p.videoPath]);
      if (error) throw error;
      const saved = await withUserLock(p.userId, async () => {
        const fresh = await getParticipant(p.challengeId, p.userId);
        if (!fresh || fresh.videoPath !== p.videoPath || fresh.videoExpiredAt) return false;
        await saveParticipant({ ...fresh, videoExpiredAt: new Date(now).toISOString() });
        return true;
      });
      if (saved) summary.deleted += 1;
    } catch (err) {
      summary.errors += 1;
      console.error("Video retention failed for", p.challengeId, p.userId, err);
    }
  }
  // Olympic Weightlifting lift log videos.
  let liftVideos = [];
  try {
    liftVideos = await liftVideosForRetention();
  } catch (err) {
    summary.errors += 1;
    console.error("Couldn't read the lift log videos", err);
  }
  for (const { p, log, finalAt, held: holdReason } of liftVideos) {
    if (!Number.isFinite(finalAt)) continue;
    summary.checked += 1;
    if (holdReason) {
      summary.held += 1;
      continue;
    }
    const video = log.lift.video;
    const due = finalAt + days * DAY_MS;
    try {
      if (!video.noticeAt) {
        if (now < due - DELETE_NOTICE_DAYS * DAY_MS) continue;
        const deleteAfter = Math.max(due, now + DELETE_NOTICE_DAYS * DAY_MS);
        const title = getChallenge(p.challengeId)?.title || "a lift";
        const send = await wantsNotice(supabase, p.userId);
        const saved = await withUserLock(p.userId, () =>
          updateLiftVideo(p.challengeId, p.userId, log.id, video.path, {
            noticeAt: new Date(now).toISOString(),
            deleteAfter: new Date(deleteAfter).toISOString(),
          })
        );
        if (saved && send) {
          await notify(p.userId, {
            title: "Your lift video will be deleted soon",
            body: `Your ${title} video from ${formatDay(Date.parse(log.date + "T12:00:00Z"))} will be deleted on ${formatDay(deleteAfter)}. Your log, PR and points stay. Open the lift to download it.`,
            action: { type: "open_challenge", challengeId: p.challengeId },
          });
        }
        if (saved) summary.noticed += 1;
        continue;
      }
      const deleteAfter = Math.max(Date.parse(video.deleteAfter) || 0, due);
      if (now < deleteAfter) continue;
      const { error } = await supabase.storage.from(VIDEO_BUCKET).remove([video.path]);
      if (error) throw error;
      const saved = await withUserLock(p.userId, () => updateLiftVideo(p.challengeId, p.userId, log.id, video.path, { expiredAt: new Date(now).toISOString() }));
      if (saved) summary.deleted += 1;
    } catch (err) {
      summary.errors += 1;
      console.error("Video retention failed for a lift log", p.challengeId, p.userId, log.id, err);
    }
  }
  await getRedis().set(VIDEO_RETENTION_LAST_RUN_KEY, summary);
  return summary;
}
