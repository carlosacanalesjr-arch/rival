// Server-only. Short-lived Redis mutexes that serialize read-modify-write sections which can't be
// expressed as a single atomic Redis command — e.g. "check this user hasn't already earned the
// submit point, then record the result and award it", or "add a flag to this result's record".
//
// SET key token NX PX ttl acquires; a compare-and-delete Lua script releases, so a request whose
// lock already expired can never delete a lock someone else now holds. The TTL bounds how long a
// crashed request can block others. Lock order, to stay deadlock-free:
//   dispute:<challengeId>  →  flag:<key>  →  placements:<challengeId>  →  user:<id>
// (an admin review holds the flag lock while invalidating a user and re-ranking placements; a
// dispute holds its challenge's dispute lock while applying its outcome).
// Nothing acquires a lock that appears to its left while holding one to its right — e.g. leaving
// clears the result's flags only after releasing the user lock.
import { getRedis } from "@/app/lib/kv";

const RELEASE_SCRIPT = `if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end`;

export class LockBusyError extends Error {
  constructor(name) {
    super(`Lock busy: ${name}`);
    this.name = "LockBusyError";
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withLock(name, fn, { ttlMs = 10_000, waitMs = 8_000 } = {}) {
  const redis = getRedis();
  const key = `rival:lock:${name}`;
  const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const started = Date.now();

  while ((await redis.set(key, token, { nx: true, px: ttlMs })) !== "OK") {
    if (Date.now() - started >= waitMs) throw new LockBusyError(name);
    await sleep(40 + Math.random() * 80);
  }
  try {
    return await fn();
  } finally {
    try {
      await redis.eval(RELEASE_SCRIPT, [key], [token]);
    } catch (err) {
      // The TTL frees it anyway; never let a release failure mask fn()'s own result/error.
      console.error("Lock release failed", name, err);
    }
  }
}

export const withUserLock = (userId, fn) => withLock(`user:${userId}`, fn);

// For route handlers: run `fn`, turning lock contention into a retryable 503.
export async function lockedResponse(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof LockBusyError) {
      return Response.json({ error: "We're busy processing another update. Try again." }, { status: 503 });
    }
    throw err;
  }
}
