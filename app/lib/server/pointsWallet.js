// Server-only. Every member has two points balances in Redis:
//
//   lifetime   POINTS_TOTALS_KEY     leaderboards and badges. Shopping never lowers it.
//   spendable  POINTS_SPENDABLE_KEY  what the Shop spends. Redeeming lowers it; a code that
//                                    expires unused gives its points back.
//
// Earning and losing points (challenges, programs, penalties) changes both by the same amount,
// each floored at 0 on its own.
//
// Take-backs (points a member earned and then loses again: leaving a challenge, dropping back
// below a goal, a result found invalid) can't be dodged by spending first. Whatever part of a
// take-back the spendable balance couldn't cover (it stopped at 0) is recorded as owed
// (POINTS_SPENDABLE_OWED_KEY) and paid from the next spendable points earned. Without this, a
// member could finish, spend, un-finish (losing nothing, already at 0) and finish again for free
// points. Penalties (the -1 invalid point, a rejected dispute's stake) just stop at 0: nothing is
// owed. The spendable balance shown is never below 0. Spendable points roll over month to month and expire only after
// SPENDABLE_INACTIVITY_MONTHS with no activity (earning points or redeeming).
//
// Every change runs as one Lua script so concurrent updates can't overwrite each other. Each
// script starts with SYNC, which:
//   - seeds the spendable balance from the lifetime total the first time a member is touched
//     (so points earned before the Shop existed can be spent)
//   - starts the inactivity clock for members who don't have one yet
//   - zeroes the spendable balance if the member has been inactive too long
import { getRedis, POINTS_TOTALS_KEY, POINTS_SPENDABLE_KEY, POINTS_ACTIVITY_KEY, POINTS_SPENDABLE_OWED_KEY } from "@/app/lib/kv";
import { SPENDABLE_INACTIVITY_MONTHS } from "@/app/lib/shop/shopConfig";

// Calendar months approximated as 30.44 days; the exact boundary doesn't matter at this scale.
export const INACTIVITY_MS = Math.round(SPENDABLE_INACTIVITY_MONTHS * 30.44 * 24 * 60 * 60 * 1000);

// KEYS: 1 lifetime, 2 spendable, 3 activity, 4 owed. ARGV: 1 userId, 2 now (ms), 3 inactivity (ms).
// Inactivity expiry clears anything owed too (the balance it would come out of is gone).
const SYNC = `
local uid = ARGV[1]
local now = tonumber(ARGV[2])
local life = tonumber(redis.call("HGET", KEYS[1], uid)) or 0
local spend = tonumber(redis.call("HGET", KEYS[2], uid))
if spend == nil then
  spend = life
  redis.call("HSET", KEYS[2], uid, spend)
end
local expired = 0
local last = tonumber(redis.call("HGET", KEYS[3], uid))
if last == nil then
  redis.call("HSET", KEYS[3], uid, now)
elseif now - last > tonumber(ARGV[3]) then
  if spend > 0 then
    expired = spend
    spend = 0
    redis.call("HSET", KEYS[2], uid, 0)
  end
  redis.call("HDEL", KEYS[4], uid)
end
local owed = tonumber(redis.call("HGET", KEYS[4], uid)) or 0
`;

// ARGV 4: delta, 5: how much of a negative delta is a take-back (owed if spendable can't cover it).
// Returns {lifetime, lifetimeApplied, spendable, spendableApplied, expired, owed}.
const ADD_SCRIPT = `${SYNC}
local delta = tonumber(ARGV[4])
local takeBack = tonumber(ARGV[5]) or 0
local nl = life + delta
if nl < 0 then nl = 0 end
local ns
if delta >= 0 then
  local repay = math.min(owed, delta)
  owed = owed - repay
  ns = spend + delta - repay
else
  ns = spend + delta
  if ns < 0 then
    owed = owed + math.min(-ns, takeBack)
    ns = 0
  end
end
redis.call("HSET", KEYS[1], uid, nl)
redis.call("HSET", KEYS[2], uid, ns)
if owed > 0 then redis.call("HSET", KEYS[4], uid, owed) else redis.call("HDEL", KEYS[4], uid) end
if delta > 0 then redis.call("HSET", KEYS[3], uid, now) end
return {nl, nl - life, ns, ns - spend, expired, owed}`;

// Returns {lifetime, spendable, expired, owed}.
const READ_SCRIPT = `${SYNC}
return {life, spend, expired, owed}`;

// ARGV 4: cost. Returns {ok (1/0), spendable, expired}.
const SPEND_SCRIPT = `${SYNC}
local cost = tonumber(ARGV[4])
if spend < cost then return {0, spend, expired} end
spend = spend - cost
redis.call("HSET", KEYS[2], uid, spend)
redis.call("HSET", KEYS[3], uid, now)
return {1, spend, expired}`;

const keys = [POINTS_TOTALS_KEY, POINTS_SPENDABLE_KEY, POINTS_ACTIVITY_KEY, POINTS_SPENDABLE_OWED_KEY];
const args = (userId, ...rest) => [userId, String(Date.now()), String(INACTIVITY_MS), ...rest.map(String)];

// `takeBack`: how much of a negative `delta` is points being taken back (see above), 0 for a
// penalty.
export async function addToBothBalances(userId, delta, takeBack = 0) {
  const [lifetime, lifetimeApplied, spendable, spendableApplied, expired, owed] = (
    await getRedis().eval(ADD_SCRIPT, keys, args(userId, delta, Math.max(0, takeBack)))
  ).map(Number);
  return { lifetime, lifetimeApplied, spendable, spendableApplied, expired, owed };
}

export async function readBalances(userId) {
  const [lifetime, spendable, expired, owed] = (await getRedis().eval(READ_SCRIPT, keys, args(userId))).map(Number);
  return { lifetime, spendable, expired, owed };
}

// Takes `cost` from the spendable balance if there's enough. Returns { ok, spendable, expired }.
export async function spendPoints(userId, cost) {
  const [ok, spendable, expired] = (await getRedis().eval(SPEND_SCRIPT, keys, args(userId, cost))).map(Number);
  return { ok: ok === 1, spendable, expired };
}
