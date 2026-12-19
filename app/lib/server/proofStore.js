// Server-only. Anti-cheating checks for every challenge submission (app/lib/challengeProof.js):
// one-time codes, display photo vs app screenshot, and duplicate photo/video detection.
// Imported only from app/api/** route handlers.
import { createHash, randomBytes } from "node:crypto";
import { getRedis, proofCodeKey, MEDIA_HASHES_KEY, MEDIA_FINGERPRINTS_KEY } from "@/app/lib/kv";
import { flagForReview, getChallenge, getParticipant } from "@/app/lib/server/challengeStore";
import { isDayInChallenge } from "@/app/lib/challengeDates";
import {
  PROOF_CODE_MINUTES,
  formatActivityDate,
  hammingDistance,
  isDHash,
  isProofCodeShape,
  isProofKind,
  makeProofCode,
  NEAR_DUPLICATE_BITS,
} from "@/app/lib/challengeProof";

// --- one-time codes ---------------------------------------------------------------------------

// The member's current code for this challenge: the unexpired one if there is one (so closing and
// reopening the form keeps the code they may already be filming), otherwise a new one.
export async function issueProofCode(challengeId, userId, { fresh = false } = {}) {
  const redis = getRedis();
  const key = proofCodeKey(challengeId, userId);
  const now = Date.now();
  if (!fresh) {
    const existing = await redis.get(key);
    if (existing?.code && existing.expiresAt > now + 60_000) return existing;
  }
  const record = { code: makeProofCode(randomBytes(4)), issuedAt: now, expiresAt: now + PROOF_CODE_MINUTES * 60_000 };
  await redis.set(key, record, { ex: PROOF_CODE_MINUTES * 60 });
  return record;
}

// The issued code if `code` matches it and it hasn't expired, else null.
async function checkProofCode(challengeId, userId, code) {
  const record = await getRedis().get(proofCodeKey(challengeId, userId));
  if (!record?.code || record.code !== code || record.expiresAt < Date.now()) return null;
  return record;
}

// Used up: the next submission needs a new code.
export const consumeProofCode = (challengeId, userId) => getRedis().del(proofCodeKey(challengeId, userId));

// What kind of proof a submission is, checked before anything is saved.
//   video        a video (with or without a photo): code required
//   photoKind    "display" (code required) or "screenshot" (activity date required, in the window)
//   activityDay  for results, the screenshot's activity date (body.activityDate); runs and logs
//                pass their own day, which their routes already keep inside the challenge
// Returns { error, status } or { proof: { kind, needsCode, activityDate } }.
export function readProof(challenge, body, { video = false, photo = true, forceDisplay = false, activityDay } = {}) {
  if (!video && !photo) return { proof: { kind: null, needsCode: false, activityDate: null } };
  let kind = null;
  if (photo) {
    kind = forceDisplay ? "display" : body?.proofKind;
    if (!isProofKind(kind)) return { error: "Choose Display photo or App screenshot.", status: 400 };
  }
  const needsCode = video || kind === "display";
  if (needsCode && !isProofCodeShape(body?.proofCode)) {
    return { error: "Tap Submit or Log to get your one-time code first.", status: 400 };
  }
  let activityDate = null;
  if (kind === "screenshot" && !video) {
    activityDate = activityDay ?? body?.activityDate;
    if (!isDayInChallenge(challenge, activityDate)) {
      return { error: "Enter the activity date shown in the screenshot. It has to be inside the challenge dates.", status: 400 };
    }
  }
  return { proof: { kind: video && !photo ? "video" : kind, needsCode, activityDate } };
}

// Under the member's lock, right before saving: the code is the one issued and still valid.
// Returns { fields } to store with the submission, or { error, status }.
export async function verifyProofCode(challenge, userId, proof, code) {
  const fields = { proofKind: proof.kind, ...(proof.activityDate ? { activityDate: proof.activityDate } : {}) };
  if (!proof.needsCode) return { fields };
  const record = await checkProofCode(challenge.id, userId, code);
  if (!record) {
    return { error: "That code has expired or was already used. Get a new code and take your photo or video again.", status: 409, codeExpired: true };
  }
  return { fields: { ...fields, proofCode: record.code, proofCodeIssuedAt: new Date(record.issuedAt).toISOString() } };
}

// --- duplicate photos and videos --------------------------------------------------------------

// Each submitted item has one key: a challenge result, a logged run/session (shared by every
// challenge it counts toward), or a training log.
export const resultMediaKey = (challengeId, userId) => `result:${challengeId}:${userId}`;
export const runMediaKey = (userId, runId) => `run:${userId}:${runId}`;
export const logMediaKey = (userId, logId) => `log:${userId}:${logId}`;

const isSha256 = (h) => typeof h === "string" && /^[0-9a-f]{64}$/.test(h);
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// Nearly flat pictures (a black frame) hash to almost all 0s or 1s and would match each other.
const informative = (h) => {
  if (!isDHash(h)) return null;
  const bits = hammingDistance(h, "0000000000000000");
  return bits >= 8 && bits <= 56 ? h : null;
};

// What the client sent about the files, checked; the photo itself is hashed here, on the server.
export function mediaFingerprints(body, photoUrl) {
  const media = body?.media || {};
  return {
    exact: [
      photoUrl ? ["photo-data", sha256(photoUrl)] : null,
      isSha256(media.photoFileHash) ? ["photo-file", media.photoFileHash] : null,
      isSha256(media.videoFileHash) ? ["video-file", media.videoFileHash] : null,
    ].filter(Boolean),
    photo: informative(media.photoDHash),
    video: informative(media.videoDHash),
  };
}

const MEDIA_LABEL = { "photo-data": "photo", "photo-file": "photo", "video-file": "video" };

// Earlier submissions (by anyone, in any challenge, or the member's own other items) that used the
// same file or a near-identical picture. Doesn't record anything.
// Returns [{ media: "photo" | "video", match: "same file" | "near-identical", ref }].
export async function findDuplicates(selfKey, fp) {
  const redis = getRedis();
  const matches = new Map();
  const add = (ref, media, match) => {
    if (!ref || ref.key === selfKey) return;
    const k = `${ref.key}:${media}`;
    if (!matches.has(k) || match === "same file") matches.set(k, { media, match, ref });
  };
  if (fp.exact.length) {
    const fields = fp.exact.map(([kind, hash]) => `${kind}:${hash}`);
    const found = await redis.hmget(MEDIA_HASHES_KEY, ...fields);
    fp.exact.forEach(([kind], i) => {
      for (const ref of (found && (Array.isArray(found) ? found[i] : found[fields[i]])) || []) add(ref, MEDIA_LABEL[kind], "same file");
    });
  }
  if (fp.photo || fp.video) {
    const all = (await redis.hgetall(MEDIA_FINGERPRINTS_KEY)) || {};
    for (const ref of Object.values(all)) {
      if (!ref || ref.key === selfKey) continue;
      for (const media of ["photo", "video"]) {
        if (!fp[media]) continue;
        // A video frame can match a photo too (a screenshot of someone's video).
        for (const theirs of [ref.photo, ref.video]) {
          if (isDHash(theirs) && hammingDistance(fp[media], theirs) <= NEAR_DUPLICATE_BITS) add(ref, media, "near-identical");
        }
      }
    }
  }
  return [...matches.values()];
}

// Records a saved item's fingerprints. `ref`: { challengeId, userId, item, itemId?, day? }.
// Returns the exact-hash fields, to keep on the item so deleting it can forget them.
export async function rememberMedia(selfKey, ref, fp) {
  const redis = getRedis();
  const entry = { key: selfKey, ...ref, at: new Date().toISOString() };
  const fields = fp.exact.map(([kind, hash]) => `${kind}:${hash}`);
  if (fields.length) {
    const found = await redis.hmget(MEDIA_HASHES_KEY, ...fields);
    const update = {};
    fields.forEach((field, i) => {
      const refs = (found && (Array.isArray(found) ? found[i] : found[field])) || [];
      update[field] = [...refs.filter((r) => r.key !== selfKey).slice(-20), entry];
    });
    await redis.hset(MEDIA_HASHES_KEY, update);
  }
  if (fp.photo || fp.video) {
    await redis.hset(MEDIA_FINGERPRINTS_KEY, { [selfKey]: { ...entry, photo: fp.photo, video: fp.video } });
  }
  return fields;
}

// A deleted item no longer counts as an earlier submission.
export async function forgetMedia(selfKey, fields = []) {
  const redis = getRedis();
  await redis.hdel(MEDIA_FINGERPRINTS_KEY, selfKey);
  if (!fields.length) return;
  const found = await redis.hmget(MEDIA_HASHES_KEY, ...fields);
  const update = {};
  const empty = [];
  fields.forEach((field, i) => {
    const refs = ((found && (Array.isArray(found) ? found[i] : found[field])) || []).filter((r) => r.key !== selfKey);
    if (refs.length) update[field] = refs;
    else empty.push(field);
  });
  if (Object.keys(update).length) await redis.hset(MEDIA_HASHES_KEY, update);
  if (empty.length) await redis.hdel(MEDIA_HASHES_KEY, ...empty);
}

// What the duplicates are, for the admin (kept on the item and in the flag's note).
export async function describeDuplicates(duplicates) {
  const out = [];
  for (const d of duplicates) {
    const owner = await getParticipant(d.ref.challengeId, d.ref.userId).catch(() => null);
    const title = getChallenge(d.ref.challengeId)?.title || d.ref.challengeId;
    const what = d.ref.item === "result" ? `result in ${title}` : `${d.ref.item === "run" ? "session" : "log"}${d.ref.day ? ` on ${formatActivityDate(d.ref.day)}` : ""} in ${title}`;
    out.push({
      media: d.media,
      match: d.match,
      challengeId: d.ref.challengeId,
      userId: d.ref.userId,
      item: d.ref.item,
      memberName: owner?.name || null,
      text: `${d.media === "photo" ? "Photo" : "Video"} ${d.match === "same file" ? "is the same file as" : "looks near-identical to"} ${owner?.name || `member ${String(d.ref.userId).slice(0, 8)}`}'s ${what}.`,
    });
  }
  return out;
}

// Into the admin flags queue (/admin/flags) for review: never rejected automatically. Call without
// holding the member's lock (lock order: flag → user).
export async function flagDuplicates(challenge, userId, described, { where = null } = {}) {
  if (!described.length) return;
  const note = `${where ? `${where}: ` : ""}${described.map((d) => d.text).join(" ")}`;
  await flagForReview(challenge, userId, { reason: "Duplicate photo/video", note }).catch((err) =>
    console.error("Couldn't flag a duplicate", err)
  );
}
