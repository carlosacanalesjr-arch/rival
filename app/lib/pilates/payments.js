"use client";

import { authFetch } from "@/app/lib/authFetch";

// ============================================================================================
// CONNECT REAL PAYMENTS HERE
// ============================================================================================
// The paywall's "Subscribe" button calls startPilatesCheckout(). Today the server route it calls
// (app/api/pilates/checkout/route.js) answers 501 "not connected", and the paywall shows a
// "payments aren't live yet" message.
//
// To go live (e.g. with Stripe):
//   1. In app/api/pilates/checkout/route.js, create a Checkout Session for the add-on price
//      (PILATES_PRICING.addOnMonthly) and return { url }. Secret keys stay on the server.
//   2. Add a webhook route that, on a successful payment / renewal / cancellation, updates the
//      user's row in public.pilates_subscriptions with the service role key:
//      subscription_status, current_period_end, payment_provider, provider_*_id.
//   3. Nothing else changes: get_pilates_access() already treats subscription_status = 'active'
//      as full access, and this function already sends the browser to the returned url.
// ============================================================================================

// Returns { ok: true } after redirecting, or { ok: false, message } to show on the paywall.
export async function startPilatesCheckout() {
  try {
    const res = await authFetch("/api/pilates/checkout", { method: "POST" });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.url) {
      window.location.assign(body.url);
      return { ok: true };
    }
    return { ok: false, message: body.error || "Couldn't start checkout. Try again in a moment." };
  } catch {
    return { ok: false, message: "Couldn't reach the server. Check your connection and try again." };
  }
}
