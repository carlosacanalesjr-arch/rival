import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { BusinessError, partnerPage } from "@/app/lib/server/businessStore";
import { businessAnswer } from "@/app/lib/server/businessRoute";

export const dynamic = "force-dynamic";

// A partner's profile page: { profile, events (approved, upcoming), deals (live) }. Members only.
export async function GET(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const { id } = await params;
  return businessAnswer(caller, async () => {
    const page = await partnerPage(id);
    if (!page) throw new BusinessError("This partner page isn't available.", 404);
    return page;
  });
}
