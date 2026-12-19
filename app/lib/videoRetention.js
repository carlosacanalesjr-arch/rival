// Challenge video retention. No "use client": the server (which deletes the files) and the app
// (which shows the rule) share it.
//
// A result video is deleted VIDEO_RETENTION_DAYS (or the admin's setting at /admin/storage) after
// the challenge's results are final: placement points paid, after the dispute window and any
// dispute or appeal closed (FINALIZED_KEY's finalizedAt). A video that's part of an open dispute,
// appeal, flag or top-3 review is kept until that's resolved. The member is told
// DELETE_NOTICE_DAYS before (a notification with "Download my video", if their "Video deletion
// notices" setting is on), and it's never deleted sooner than that after the notice.
//
// Only the video file goes. The result, rankings, points, badges and the result photo stay; the
// app shows "Video expired" where the video was.
//
// The job runs from pg_cron (supabase/migrations/20270103000000_deka_video_retention.sql), which
// calls /api/cron/video-retention every hour.

export const DEFAULT_VIDEO_RETENTION_DAYS = 30;
export const MIN_VIDEO_RETENTION_DAYS = 7;
export const MAX_VIDEO_RETENTION_DAYS = 365;
export const DELETE_NOTICE_DAYS = 7;

export const cleanRetentionDays = (value) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= MIN_VIDEO_RETENTION_DAYS && n <= MAX_VIDEO_RETENTION_DAYS ? n : null;
};

export const retentionRule = (days = DEFAULT_VIDEO_RETENTION_DAYS) =>
  `Videos are deleted ${days} days after the results are final (longer if they're part of an open dispute or review). You'll get a reminder ${DELETE_NOTICE_DAYS} days before to download yours. Your result, points, badge and any photo are kept.`;
