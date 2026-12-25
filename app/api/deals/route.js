import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { liveDeals } from "@/app/lib/server/businessStore";
import { businessAnswer } from "@/app/lib/server/businessRoute";

export const dynamic = "force-dynamic";

// Explore > Deals: approved deals from Advertisers whose feature hasn't ended. Members only.
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  return businessAnswer(caller, async () => ({ deals: await liveDeals() }));
}
