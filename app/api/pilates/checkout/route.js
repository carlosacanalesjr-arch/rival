import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { PAYMENTS_COMING_SOON_MESSAGE } from "@/app/lib/pilates/pilatesConfig";

// Web (Stripe) checkout for the Pilates add-on. PLACEHOLDER: not connected, and the app doesn't
// call it yet (app/lib/pilates/payments/stripeWeb.js). Steps to connect are in that file.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();

  // TODO(stripe): create a Checkout Session for caller.userId and return Response.json({ url }).
  return Response.json({ error: PAYMENTS_COMING_SOON_MESSAGE }, { status: 501 });
}
