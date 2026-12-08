import { createClient } from "@supabase/supabase-js";

// Server-only. The one place payment webhooks write paid Pilates access, for any store.
// Not used yet: no payment provider is connected (see app/lib/pilates/payments/).
//
// Needs SUPABASE_SERVICE_ROLE_KEY in the server environment (never a NEXT_PUBLIC_ variable).
// record_pilates_entitlement() can only be called with the service role, and it ignores events
// older than the last one applied, so retried or out-of-order webhooks are safe.

let client;
function getServiceClient() {
  if (!client) {
    client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return client;
}

// provider: "stripe" | "revenuecat"
// status:   "active" | "grace_period" | "canceled" (access until currentPeriodEnd) | "expired"
// Returns true if applied, false if it was older than what's already recorded.
export async function recordPilatesEntitlement({
  userId,
  provider,
  status,
  currentPeriodEnd,
  eventId,
  eventAt,
  productId = null,
  providerCustomerId = null,
  providerSubscriptionId = null,
}) {
  const { data, error } = await getServiceClient().rpc("record_pilates_entitlement", {
    p_user_id: userId,
    p_provider: provider,
    p_status: status,
    p_current_period_end: currentPeriodEnd,
    p_event_id: eventId,
    p_event_at: eventAt,
    p_product_id: productId,
    p_provider_customer_id: providerCustomerId,
    p_provider_subscription_id: providerSubscriptionId,
  });
  if (error) throw error;
  return data;
}
