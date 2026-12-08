"use client";

import { PAYMENTS_COMING_SOON_MESSAGE } from "@/app/lib/pilates/pilatesConfig";

// Web purchases through Stripe. PLACEHOLDER: not connected.
//
// To connect:
//   1. app/api/pilates/checkout/route.js: create a Stripe Checkout Session in subscription mode
//      for PILATES_PAYMENTS.stripePriceId, with client_reference_id = the caller's user id, and
//      return { url }. The Stripe secret key stays in a server env var.
//   2. app/api/pilates/webhooks/stripe/route.js: verify the Stripe signature, then on
//      checkout.session.completed / customer.subscription.updated / .deleted call
//      record_pilates_entitlement(user_id, 'stripe', status, current_period_end, event.id, event.created, ...).
//   3. Replace purchase() below with:
//        const res = await authFetch("/api/pilates/checkout", { method: "POST" });
//        const { url, error } = await res.json();
//        if (url) { window.location.assign(url); return { ok: true }; }
//        return { ok: false, message: error };
//   4. Set connected: true.
export const stripeWebProvider = {
  id: "stripe",
  connected: false,
  canRestore: false,
  async purchase() {
    return { ok: false, message: PAYMENTS_COMING_SOON_MESSAGE };
  },
  async restore() {
    // Web subscriptions are tied to the account, so there's nothing to restore.
    return { ok: true };
  },
};
