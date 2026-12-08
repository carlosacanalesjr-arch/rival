// RevenueCat webhook (Apple in-app purchases) for Pilates subscriptions. PLACEHOLDER: not connected.
//
// To connect (see app/lib/pilates/payments/revenueCat.js):
//   - Check the Authorization header against REVENUECAT_WEBHOOK_AUTH before trusting anything.
//   - Ignore events whose entitlement_ids don't include PILATES_PAYMENTS.revenueCatEntitlementId.
//   - Map event.type to a status (INITIAL_PURCHASE / RENEWAL / UNCANCELLATION -> active,
//     BILLING_ISSUE -> grace_period, CANCELLATION -> canceled, EXPIRATION -> expired) and call
//     recordPilatesEntitlement() from app/lib/server/pilatesEntitlements.js with provider
//     "revenuecat", userId = event.app_user_id, currentPeriodEnd = event.expiration_at_ms,
//     eventId = event.id, eventAt = event.event_timestamp_ms.
export async function POST() {
  return Response.json({ error: "Not connected" }, { status: 501 });
}
