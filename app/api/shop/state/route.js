import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { getBalances } from "@/app/lib/server/challengeStore";
import { getMemberCodes, memberCode, redeemedThisMonth } from "@/app/lib/server/shopStore";
import { lockedResponse, withUserLock } from "@/app/lib/server/locks";
import { REDEMPTIONS_PER_MONTH } from "@/app/lib/shop/shopConfig";

export const dynamic = "force-dynamic";

// The Shop header: both balances, the member's codes (expired ones refunded first), and whether
// they can still redeem this month.
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized("Sign in to use the Shop");

  return lockedResponse(() =>
    withUserLock(caller.userId, async () => {
      const codes = await getMemberCodes(caller.userId);
      const { lifetime, spendable, owed } = await getBalances(caller.userId);
      const used = redeemedThisMonth(codes);
      return Response.json({
        lifetime,
        spendable,
        // Points taken back (e.g. leaving a challenge) after they'd been spent: the next points
        // earned go to these first (pointsWallet.js).
        owed,
        codes: codes.map(memberCode),
        redeemedThisMonth: used,
        canRedeemThisMonth: used < REDEMPTIONS_PER_MONTH,
      });
    })
  );
}
