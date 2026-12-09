// Server-only. Program points and Shop redemptions. Imported only from app/api/** route handlers.
//
// Program points (both balances, see pointsWallet.js):
//   +PROGRAM_WEEK_POINTS the first time a member finishes each week of a program
//   +PROGRAM_COMPLETE_POINTS the first time they finish every week of it
//   Each pays out once per account, however many times the program is restarted.
//
// Redemptions:
//   A member spends a tier's points (DISCOUNT_TIERS) on a product and gets a unique code for that
//   business: percent off one order, at most MAX_DISCOUNT_PER_ORDER. One per calendar month.
//   The business marks the code used at checkout (/shop/manage). A code still unused after
//   CODE_EXPIRY_DAYS expires and its points go back to the member's spendable balance. An expired,
//   refunded code doesn't count toward the monthly limit.
//
// Expiry is applied lazily, whenever the member's codes or that code are next read (there's no
// scheduler). Nothing depends on it running sooner: the refund only matters once someone looks.
//
// Status changes ("active" -> "used" / "refunded") are compare-and-set Lua scripts on a plain
// string field, and a refund is applied in the same script as its status change, so a code can't
// be both used and refunded, or refunded twice.
import { randomInt } from "node:crypto";
import {
  getRedis,
  POINTS_SPENDABLE_KEY,
  POINTS_IDENTITY_KEY,
  SHOP_CODES_KEY,
  SHOP_CODE_STATUS_KEY,
  shopUserCodesKey,
  programAwardsKey,
} from "@/app/lib/kv";
import {
  CODE_EXPIRY_DAYS,
  MAX_DISCOUNT_PER_ORDER,
  PROGRAM_COMPLETE_POINTS,
  PROGRAM_WEEK_POINTS,
  REDEMPTIONS_PER_MONTH,
  discountFor,
  monthKey,
} from "@/app/lib/shop/shopConfig";
import { spendPoints } from "@/app/lib/server/pointsWallet";
import { addPoints, getBalances, logPoints, notify } from "@/app/lib/server/challengeStore";
import { withUserLock } from "@/app/lib/server/locks";

const DAY_MS = 24 * 60 * 60 * 1000;

// --- programs -------------------------------------------------------------------------------

// Records that the member finished `week` of `program` and pays out what's due. Idempotent.
// Returns { weekAwarded, programAwarded, lifetime, spendable }.
export async function awardProgramWeek(userId, { program, week, name, initials }) {
  return withUserLock(userId, async () => {
    const redis = getRedis();
    const key = programAwardsKey(userId);
    const at = new Date().toISOString();

    if (name) await redis.hset(POINTS_IDENTITY_KEY, { [userId]: { name, initials: initials || "?" } });

    let weekAwarded = false;
    let programAwarded = false;
    if (await redis.hsetnx(key, `${program.id}:w${week}`, at)) {
      await addPoints(userId, PROGRAM_WEEK_POINTS, { reason: "program_week", program });
      weekAwarded = true;
    }

    const done = new Set((await redis.hkeys(key)) || []);
    const allWeeks = Array.from({ length: program.duration }, (_, i) => `${program.id}:w${i + 1}`);
    if (allWeeks.every((k) => done.has(k)) && (await redis.hsetnx(key, `${program.id}:complete`, at))) {
      await addPoints(userId, PROGRAM_COMPLETE_POINTS, { reason: "program_complete", program });
      programAwarded = true;
      await notify(userId, {
        title: `You finished ${program.title}`,
        body: `${PROGRAM_COMPLETE_POINTS} bonus points have been added to your total.`,
      });
    }

    const { lifetime, spendable } = await getBalances(userId);
    return { weekAwarded, programAwarded, lifetime, spendable };
  });
}

// --- codes ----------------------------------------------------------------------------------

// No 0/O, 1/I/L, so a code read aloud or off a screen can't be misread.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const block = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
export const normalizeCode = (code) => (typeof code === "string" ? code.trim().toUpperCase().replace(/\s+/g, "") : "");

// KEYS: 1 status. ARGV: 1 code. active -> used.
const USE_SCRIPT = `
if redis.call("HGET", KEYS[1], ARGV[1]) ~= "active" then return 0 end
redis.call("HSET", KEYS[1], ARGV[1], "used")
return 1`;

// KEYS: 1 status, 2 spendable. ARGV: 1 code, 2 userId, 3 points. active -> refunded, points back.
const REFUND_SCRIPT = `
if redis.call("HGET", KEYS[1], ARGV[1]) ~= "active" then return -1 end
redis.call("HSET", KEYS[1], ARGV[1], "refunded")
return redis.call("HINCRBY", KEYS[2], ARGV[2], tonumber(ARGV[3]))`;

async function readCodes(codes) {
  if (codes.length === 0) return [];
  const redis = getRedis();
  const [records, statuses] = await Promise.all([
    redis.hmget(SHOP_CODES_KEY, ...codes),
    redis.hmget(SHOP_CODE_STATUS_KEY, ...codes),
  ]);
  return codes
    .map((code) => (records?.[code] ? { ...records[code], status: statuses?.[code] || "active" } : null))
    .filter(Boolean);
}

export async function getCode(code) {
  const [record] = await readCodes([code]);
  return record || null;
}

// If `record` is active and past its expiry, refund it. Returns the record as it now stands.
async function expireIfDue(record, now = Date.now()) {
  if (record.status !== "active" || Date.parse(record.expiresAt) > now) return record;
  const result = Number(
    await getRedis().eval(REFUND_SCRIPT, [SHOP_CODE_STATUS_KEY, POINTS_SPENDABLE_KEY], [record.code, record.userId, String(record.points)])
  );
  if (result === -1) return getCode(record.code); // someone else changed it first
  await logPoints(record.userId, {
    reason: "code_expired_refund",
    delta: 0,
    spendableDelta: record.points,
    spendable: result,
    code: record.code,
  });
  await notify(record.userId, {
    title: "Your discount code expired",
    body: `${record.code} for ${record.productName} wasn't used, so its ${record.points} points are back in your balance.`,
  });
  return { ...record, status: "refunded" };
}

// Every code the member has redeemed, newest first, with expired ones refunded.
export async function getMemberCodes(userId) {
  const codes = (await getRedis().hkeys(shopUserCodesKey(userId))) || [];
  const records = await readCodes(codes);
  const settled = [];
  for (const r of records) settled.push(await expireIfDue(r));
  return settled.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const countsTowardLimit = (r, month) => r.monthKey === month && (r.status === "active" || r.status === "used");

export function redeemedThisMonth(records, month = monthKey()) {
  return records.filter((r) => countsTowardLimit(r, month)).length;
}

// What the member's own app may see about a code.
export function memberCode(r) {
  return {
    code: r.code,
    productId: r.productId,
    productName: r.productName,
    businessName: r.businessName,
    linkUrl: r.linkUrl || null,
    percent: r.percent,
    points: r.points,
    maxDiscount: r.maxDiscount,
    discountUsd: r.discountUsd,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    usedAt: r.usedAt || null,
    status: r.status,
  };
}

// What a business sees when it looks up a code: no member identity.
export function businessCode(r) {
  const { linkUrl: _l, ...rest } = memberCode(r);
  return rest;
}

export class RedeemError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

// Spends a tier's points on `product` and returns the new code. Under the member's lock, so two
// taps can't redeem twice in one month. Throws RedeemError with a member-facing message.
export async function redeem(userId, { product, tier }) {
  return withUserLock(userId, async () => {
    const redis = getRedis();
    const month = monthKey();
    const mine = await getMemberCodes(userId);
    if (redeemedThisMonth(mine, month) >= REDEMPTIONS_PER_MONTH) {
      throw new RedeemError(
        REDEMPTIONS_PER_MONTH === 1
          ? "You've already redeemed a discount this month. You can redeem again next month."
          : `You've already redeemed ${REDEMPTIONS_PER_MONTH} discounts this month.`
      );
    }

    const spent = await spendPoints(userId, tier.points);
    if (!spent.ok) {
      throw new RedeemError(`You need ${tier.points} points for ${tier.percent}% off. You have ${spent.spendable}.`);
    }

    try {
      const now = new Date();
      const record = {
        userId,
        productId: product.id,
        productName: product.name,
        businessId: product.owner_id,
        businessName: product.business_name,
        linkUrl: product.link_url || null,
        priceCents: product.price_cents,
        percent: tier.percent,
        points: tier.points,
        maxDiscount: MAX_DISCOUNT_PER_ORDER,
        discountUsd: discountFor(product.price_cents, tier.percent),
        monthKey: month,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + CODE_EXPIRY_DAYS * DAY_MS).toISOString(),
      };

      let code = null;
      for (let i = 0; i < 8 && !code; i++) {
        const candidate = `RIVAL-${block()}-${block()}`;
        if (await redis.hsetnx(SHOP_CODES_KEY, candidate, { ...record, code: candidate })) code = candidate;
      }
      if (!code) throw new Error("Couldn't generate a unique code");

      await redis.hset(SHOP_CODE_STATUS_KEY, { [code]: "active" });
      await redis.hset(shopUserCodesKey(userId), { [code]: 1 });
      await logPoints(userId, {
        reason: "redeemed",
        delta: 0,
        spendableDelta: -tier.points,
        spendable: spent.spendable,
        code,
        productId: product.id,
      });
      return { code: { ...record, code, status: "active" }, spendable: spent.spendable };
    } catch (err) {
      // The points were taken but no code was issued: give them back.
      await redis.hincrby(POINTS_SPENDABLE_KEY, userId, tier.points);
      throw err;
    }
  });
}

// A business (or the admin) looks up a code. Expired codes are refunded on the way.
export async function lookupCode(code) {
  const record = await getCode(code);
  return record ? expireIfDue(record) : null;
}

// Marks a code used. Returns the updated record, or throws RedeemError.
export async function markCodeUsed(code) {
  const record = await lookupCode(code);
  if (!record) throw new RedeemError("No code found.", 404);
  if (record.status === "used") throw new RedeemError("This code has already been used.");
  if (record.status === "refunded") throw new RedeemError("This code expired and can't be used.");
  const changed = Number(await getRedis().eval(USE_SCRIPT, [SHOP_CODE_STATUS_KEY], [record.code]));
  if (!changed) throw new RedeemError("This code can no longer be used.");
  const usedAt = new Date().toISOString();
  await getRedis().hset(SHOP_CODES_KEY, { [record.code]: { ...record, status: undefined, usedAt } });
  return { ...record, status: "used", usedAt };
}

// --- test reset (trainer accounts only, see app/api/shop/reset-mine) -------------------------

// Puts one member back to how they were before they used the Shop or earned program points:
//   - takes back the program points they earned (from both balances, floored at 0)
//   - forgets which program weeks and programs have paid out, so they can earn them again
//   - deletes every code they redeemed, which also frees this month's redemption
//   - resets spendable to the (now restored) lifetime total
// Challenge points and the leaderboard history are left alone.
export async function resetMemberShopData(userId) {
  return withUserLock(userId, async () => {
    const redis = getRedis();
    const awardsKey = programAwardsKey(userId);
    const awarded = (await redis.hkeys(awardsKey)) || [];
    const programPoints = awarded.reduce(
      (sum, k) => sum + (k.endsWith(":complete") ? PROGRAM_COMPLETE_POINTS : PROGRAM_WEEK_POINTS),
      0
    );
    if (programPoints > 0) await addPoints(userId, -programPoints, { reason: "test_reset_program_points" });
    await redis.del(awardsKey);

    const codes = (await redis.hkeys(shopUserCodesKey(userId))) || [];
    if (codes.length > 0) {
      await redis.hdel(SHOP_CODES_KEY, ...codes);
      await redis.hdel(SHOP_CODE_STATUS_KEY, ...codes);
    }
    await redis.del(shopUserCodesKey(userId));

    // With no spendable value stored, the next read seeds it from the lifetime total.
    await redis.hdel(POINTS_SPENDABLE_KEY, userId);
    const { lifetime, spendable } = await getBalances(userId);
    await logPoints(userId, { reason: "test_reset", delta: 0, codesRemoved: codes.length, programPointsRemoved: programPoints, spendable });
    return { codesRemoved: codes.length, programPointsRemoved: programPoints, lifetime, spendable };
  });
}
