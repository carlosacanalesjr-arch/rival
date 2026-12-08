"use client";

import { PAYMENTS_COMING_SOON_MESSAGE } from "@/app/lib/pilates/pilatesConfig";

// Apple in-app purchase (and Google Play later) through RevenueCat. PLACEHOLDER: not connected,
// and there's no iPhone app yet. getPaymentProvider() only picks this on iOS/Android.
//
// To connect:
//   1. In RevenueCat: create the "pilates" entitlement (PILATES_PAYMENTS.revenueCatEntitlementId),
//      attach the App Store subscription product to it, and put it in the offering
//      (PILATES_PAYMENTS.revenueCatOfferingId).
//   2. In the iPhone app, configure the RevenueCat SDK with appUserID = the Supabase user id, so
//      purchases are tied to the same account the website uses.
//   3. Replace purchase() below with the SDK's getOfferings() + purchasePackage(), and restore()
//      with restorePurchases(). Return { ok: true } once the customer has the entitlement.
//   4. app/api/pilates/webhooks/revenuecat/route.js: check the webhook's Authorization header,
//      then map each event (INITIAL_PURCHASE, RENEWAL, CANCELLATION, BILLING_ISSUE, EXPIRATION, ...)
//      to record_pilates_entitlement(app_user_id, 'revenuecat', status, expiration_at, event.id, event_timestamp, ...).
//   5. Set connected: true and canRestore stays true (Apple requires a Restore Purchases button).
export const revenueCatProvider = {
  id: "revenuecat",
  connected: false,
  canRestore: true,
  async purchase() {
    return { ok: false, message: PAYMENTS_COMING_SOON_MESSAGE };
  },
  async restore() {
    return { ok: false, message: PAYMENTS_COMING_SOON_MESSAGE };
  },
};
