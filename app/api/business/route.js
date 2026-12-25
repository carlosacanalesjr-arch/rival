import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { BusinessError, acceptSponsorAgreement, getPlans, partnerStatus, submitApplication, updateProfile } from "@/app/lib/server/businessStore";
import { businessAnswer, readJson } from "@/app/lib/server/businessRoute";

export const dynamic = "force-dynamic";

// The caller's partner area (app/lib/business.js).
//   GET                                  { application, profile, features, agreement, plans }
//   POST { action: "apply", ... }        the "Become a Kairos partner" application
//   POST { action: "accept_agreement" }  accept the current Business & Sponsor Agreement
//   POST { action: "profile", ... }      business name, about, website, city, logoUrl
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  return businessAnswer(caller, async () => {
    const [status, plans] = await Promise.all([partnerStatus(caller.userId), getPlans()]);
    // Plan prices aren't shown yet ("Payments coming soon"): only their names.
    return { ...status, plans: plans.map((p) => ({ id: p.id, name: p.name })) };
  });
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = await readJson(request);
  return businessAnswer(
    caller,
    async () => {
      if (body.action === "apply") return { application: await submitApplication(caller.userId, body, request) };
      if (body.action === "accept_agreement") return { agreement: await acceptSponsorAgreement(caller.userId, request) };
      if (body.action === "profile") return { profile: await updateProfile(caller.userId, body) };
      throw new BusinessError("Unknown action.");
    },
    { write: true }
  );
}
