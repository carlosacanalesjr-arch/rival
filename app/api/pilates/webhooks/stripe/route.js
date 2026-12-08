// Stripe webhook for Pilates subscriptions. PLACEHOLDER: not connected.
//
// To connect (see app/lib/pilates/payments/stripeWeb.js):
//   - Verify the Stripe-Signature header with STRIPE_WEBHOOK_SECRET before trusting anything.
//   - Map checkout.session.completed / customer.subscription.updated / customer.subscription.deleted
//     to recordPilatesEntitlement() from app/lib/server/pilatesEntitlements.js with
//     provider "stripe", eventId = event.id, eventAt = event.created.
export async function POST() {
  return Response.json({ error: "Not connected" }, { status: 501 });
}
