"use client";

import { stripeWebProvider } from "@/app/lib/pilates/payments/stripeWeb";
import { revenueCatProvider } from "@/app/lib/pilates/payments/revenueCat";

// ============================================================================================
// Pilates payments: which store to sell through, and the one API the paywall calls.
// ============================================================================================
// NO REAL PAYMENTS ARE CONNECTED. Both providers below are placeholders whose purchase() returns
// "Payments coming soon." The trial and paywall don't depend on them.
//
// How access works once a provider is connected (nothing here changes):
//   1. The paywall calls purchasePilates(). The provider for this platform runs its checkout.
//   2. The store tells our server about the purchase through a webhook
//      (app/api/pilates/webhooks/stripe or .../revenuecat). The webhook calls
//      record_pilates_entitlement() in Supabase.
//   3. get_pilates_access() sees the active entitlement and the app unlocks. It doesn't matter
//      which store it came from: a subscriber on web is a subscriber on iPhone, and vice versa.
//
// Every provider implements:
//   id              "stripe" | "revenuecat" (matches pilates_entitlements.provider)
//   connected       false until it's really wired up
//   canRestore      true for app stores; Apple requires a "Restore Purchases" button
//   purchase()      -> { ok: true } | { ok: false, message }
//   restore()       -> { ok: true } | { ok: false, message }
// ============================================================================================

// Which platform the app is running on. There's no native wrapper yet, so this is always "web".
// When the iPhone app ships (e.g. Capacitor), detect it here, for example:
//   if (window.Capacitor?.getPlatform?.() === "ios") return "ios";
export function getPlatform() {
  return "web";
}

// Apple requires in-app purchase for digital subscriptions bought inside an iPhone app, so iOS
// must sell through RevenueCat and never link out to the Stripe checkout.
export function getPaymentProvider(platform = getPlatform()) {
  return platform === "ios" || platform === "android" ? revenueCatProvider : stripeWebProvider;
}

export async function purchasePilates() {
  return getPaymentProvider().purchase();
}

export async function restorePilatesPurchases() {
  return getPaymentProvider().restore();
}
