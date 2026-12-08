// Server-only. Every member has two points balances in Redis:
//
//   lifetime   POINTS_TOTALS_KEY     leaderboards and badges. Shopping never lowers it.
//   spendable  POINTS_SPENDABLE_KEY  what the Shop spends. Redeeming lowers it; a code that
//                                    expires unused gives its points back.
//
// Earning and losing points (challenges, programs, penalties) changes both by the same amount,
// each floored at 0 on its own. Spendable points roll over month to month and expire only after
// SPENDABLE_INACTIVITY_MONTHS with no activity (earning points or redeeming).
//
// Every change runs as one Lua script so concurrent updates can't overwrite each other. Each
// script starts with SYNC, which:
//   - seeds the spendable balance from the lifetime total the first time a member is touched
//     (so points earned before the Shop existed can be spent)
//   - starts the inactivity clock for members who don't have one yet
//   - zeroes the spendable balance if the member has been inactive too long
import { getRedis, POINTS_TOTALS_KEY, POINTS_SPENDABLE_KEY, POINTS_ACTIVITY_KEY } from "@/app/lib/kv";
import { SPENDABLE_INACTIVITY_MONTHS } from "@/app/lib/shop/shopConfig";

// Calendar months approximated as 30.44 days; the exact boundary doesn't matter at this scale.
export const INACTIVITY_MS = Math.round(SPENDABLE_INACTIVITY_MONTHS * 30.44 * 24 * 60 * 60 * 1000);

// KEYS: 1 lifetime, 2 spendable, 3 activity. ARGV: 1 userId, 2 now (ms), 3 inactivity (ms).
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
elseif spend > 0 and now - last > tonumber(ARGV[3]) then
  expired = spend
  spend = 0
  redis.call("HSET", KEYS[2], uid, 0)
end
`;

// ARGV 4: delta. Returns {lifetime, lifetimeApplied, spendable, spendableApplied, expired}.
const ADD_SCRIPT = `${SYNC}
local delta = tonumber(ARGV[4])
local nl = life + delta
if nl < 0 then nl = 0 end
local ns = spend + delta
if ns < 0 then ns = 0 end
redis.call("HSET", KEYS[1], uid, nl)
redis.call("HSET", KEYS[2], uid, ns)
if delta > 0 then redis.call("HSET", KEYS[3], uid, now) end
return {nl, nl - life, ns, ns - spend, expired}`;

// Returns {lifetime, spendable, expired}.
const READ_SCRIPT = `${SYNC}
return {life, spend, expired}`;

// ARGV 4: cost. Returns {ok (1/0), spendable, expired}.
const SPEND_SCRIPT = `${SYNC}
local cost = tonumber(ARGV[4])
if spend < cost then return {0, spend, expired} end
spend = spend - cost
redis.call("HSET", KEYS[2], uid, spend)
redis.call("HSET", KEYS[3], uid, now)
return {1, spend, expired}`;

const keys = [POINTS_TOTALS_KEY, POINTS_SPENDABLE_KEY, POINTS_ACTIVITY_KEY];
const args = (userId, ...rest) => [userId, String(Date.now()), String(INACTIVITY_MS), ...rest.map(String)];

export async function addToBothBalances(userId, delta) {
  const [lifetime, lifetimeApplied, spendable, spendableApplied, expired] = (
    await getRedis().eval(ADD_SCRIPT, keys, args(userId, delta))
  ).map(Number);
  return { lifetime, lifetimeApplied, spendable, spendableApplied, expired };
}

export async function readBalances(userId) {
  const [lifetime, spendable, expired] = (await getRedis().eval(READ_SCRIPT, keys, args(userId))).map(Number);
  return { lifetime, spendable, expired };
}

// Takes `cost` from the spendable balance if there's enough. Returns { ok, spendable, expired }.
export async function spendPoints(userId, cost) {
  const [ok, spendable, expired] = (await getRedis().eval(SPEND_SCRIPT, keys, args(userId, cost))).map(Number);
  return { ok: ok === 1, spendable, expired };
}
