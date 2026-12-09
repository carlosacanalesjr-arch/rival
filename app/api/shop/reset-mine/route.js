import { forbidden, getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { resetMemberShopData } from "@/app/lib/server/shopStore";
import { lockedResponse } from "@/app/lib/server/locks";

export const dynamic = "force-dynamic";

// Trainer accounts only: reset the caller's own Shop test data (redeemed codes, program points,
// spendable balance). It never touches anyone else's account.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  if (!caller.isAdmin) return forbidden();
  return lockedResponse(async () => Response.json(await resetMemberShopData(caller.userId)));
}
