import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";

// Pilates add-on checkout. Placeholder: no payment provider is connected yet, so this always
// answers 501 and the paywall says payments aren't live. See app/lib/pilates/payments.js for the
// steps to connect one; the provider's secret key belongs in a server env var read here.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();

  // TODO(payments): create a checkout session for caller.userId and return Response.json({ url }).
  return Response.json(
    { error: "Payments aren't live yet. Subscriptions are coming soon." },
    { status: 501 }
  );
}
