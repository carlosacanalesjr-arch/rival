// Server-only. HYROX machine tests (app/lib/hyroxTests.js): one-time proof codes, divisions, and
// duplicate photo/video detection. Imported only from app/api/** route handlers.
import { createHash, randomBytes } from "node:crypto";
import { getRedis, proofCodeKey, MEDIA_HASHES_KEY, MEDIA_FINGERPRINTS_KEY } from "@/app/lib/kv";
import { participantKey } from "@/app/lib/server/challengeStore";
import { isMissingColumnError } from "@/app/lib/notificationPrefs";
import { isMissingTable } from "@/app/lib/server/customChallengeStore";
import {
  PROOF_CODE_MINUTES,
  ageGroupFor,
  hammingDistance,
  isDHash,
  makeProofCode,
  NEAR_DUPLICATE_BITS,
} from "@/app/lib/hyroxTests";

// --- one-time proof codes ---------------------------------------------------------------------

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
  const record = {
    code: makeProofCode(randomBytes(4)),
    issuedAt: now,
    expiresAt: now + PROOF_CODE_MINUTES * 60_000,
  };
  await redis.set(key, record, { ex: PROOF_CODE_MINUTES * 60 });
  return record;
}

// The issued code if `code` matches it and it hasn't expired, else null.
export async function checkProofCode(challengeId, userId, code) {
  const record = await getRedis().get(proofCodeKey(challengeId, userId));
  if (!record?.code || record.code !== code || record.expiresAt < Date.now()) return null;
  return record;
}

// Used up: the next submission needs a new code.
export const consumeProofCode = (challengeId, userId) => getRedis().del(proofCodeKey(challengeId, userId));

// --- divisions --------------------------------------------------------------------------------

// The member's division for a challenge in `year`, from their profile (read as them). Gender is
// required; birth year is optional (no age group without it). Returns { division } or { error }.
// The birth year itself is never stored with the result, only the age group.
export async function readDivision(supabase, userId, year) {
  const { data, error } = await supabase.from("profiles").select("sex").eq("id", userId).maybeSingle();
  if (error) {
    if (isMissingColumnError(error)) return { error: "Divisions aren't set up yet. Try again later.", status: 503 };
    console.error("Couldn't read a member's gender", error);
    return { error: "Couldn't read your profile. Try again.", status: 502 };
  }
  const sex = data?.sex;
  if (sex !== "male" && sex !== "female") {
    return { error: "Set your gender in Settings first: it picks your division (Men or Women).", status: 409, needsProfile: true };
  }
  let ageGroup = null;
  const birth = await supabase.from("member_birth_years").select("birth_year").eq("user_id", userId).maybeSingle();
  if (birth.error) {
    if (!isMissingTable(birth.error)) console.error("Couldn't read a member's birth year", birth.error);
  } else {
    ageGroup = ageGroupFor(birth.data?.birth_year, year);
  }
  return { division: { sex, ageGroup } };
}

// --- duplicate photos and videos --------------------------------------------------------------

const isSha256 = (h) => typeof h === "string" && /^[0-9a-f]{64}$/.test(h);
export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// What the client sent about the files, checked. `photoUrl` is hashed here, on the server.
export function mediaFingerprints(body, photoUrl) {
  const media = body?.media || {};
  return {
    exact: [
      photoUrl ? ["photo-data", sha256(photoUrl)] : null,
      isSha256(media.photoFileHash) ? ["photo-file", media.photoFileHash] : null,
      isSha256(media.videoFileHash) ? ["video-file", media.videoFileHash] : null,
    ].filter(Boolean),
    photo: isDHash(media.photoDHash) ? media.photoDHash : null,
    video: isDHash(media.videoDHash) ? media.videoDHash : null,
  };
}

const KIND_LABEL = {
  "photo-data": "photo",
  "photo-file": "photo",
  "video-file": "video",
};

// Records this result's fingerprints and returns earlier submissions (anyone else's result, or this
// member's result in another challenge) that used the same file or a near-identical picture:
// [{ challengeId, userId, media: "photo" | "video", match: "same file" | "near-identical" }].
export async function recordMedia(challengeId, userId, fingerprints) {
  const redis = getRedis();
  const self = participantKey(challengeId, userId);
  const at = new Date().toISOString();
  const matches = new Map();
  const add = (ref, media, match) => {
    const k = `${participantKey(ref.challengeId, ref.userId)}:${media}`;
    if (participantKey(ref.challengeId, ref.userId) === self) return;
    if (!matches.has(k) || match === "same file") matches.set(k, { challengeId: ref.challengeId, userId: ref.userId, media, match });
  };

  // Exact files.
  if (fingerprints.exact.length) {
    const fields = fingerprints.exact.map(([kind, hash]) => `${kind}:${hash}`);
    const existing = await redis.hmget(MEDIA_HASHES_KEY, ...fields);
    const update = {};
    fingerprints.exact.forEach(([kind], i) => {
      const refs = (existing && (Array.isArray(existing) ? existing[i] : existing[fields[i]])) || [];
      for (const ref of refs) add(ref, KIND_LABEL[kind], "same file");
      const kept = refs.filter((r) => participantKey(r.challengeId, r.userId) !== self).slice(-20);
      update[fields[i]] = [...kept, { challengeId, userId, at }];
    });
    await redis.hset(MEDIA_HASHES_KEY, update);
  }

  // Near-identical pictures (the monitor photo, and a frame from the video). Nearly flat pictures
  // (a black frame) hash to almost all 0s or 1s and would match each other, so they're skipped.
  for (const media of ["photo", "video"]) {
    const bits = fingerprints[media] ? hammingDistance(fingerprints[media], "0000000000000000") : 0;
    if (bits < 8 || bits > 56) fingerprints = { ...fingerprints, [media]: null };
  }
  if (fingerprints.photo || fingerprints.video) {
    const all = (await redis.hgetall(MEDIA_FINGERPRINTS_KEY)) || {};
    for (const [key, ref] of Object.entries(all)) {
      if (key === self || !ref) continue;
      for (const media of ["photo", "video"]) {
        const mine = fingerprints[media];
        if (!mine) continue;
        // A video frame can match a photo too (a screenshot of someone's video).
        for (const theirs of [ref.photo, ref.video]) {
          if (isDHash(theirs) && hammingDistance(mine, theirs) <= NEAR_DUPLICATE_BITS) add(ref, media, "near-identical");
        }
      }
    }
    await redis.hset(MEDIA_FINGERPRINTS_KEY, {
      [self]: { challengeId, userId, photo: fingerprints.photo, video: fingerprints.video, at },
    });
  }
  return [...matches.values()];
}
