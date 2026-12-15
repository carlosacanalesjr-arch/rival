// Discount codes at checkout. No "use client": the checkout server route can use it too.
//
// Discount codes are created in Admin > Codes and checked by the database
// (supabase/migrations/20261225000000_access_codes.sql). When a member redeems one (Profile >
// Have a code?) it's saved to their account in member_discounts, waiting here. Nothing is charged
// yet: no payments are connected (app/lib/pilates/payments/).
//
// WHEN PAYMENTS ARE CONNECTED (Stripe):
//   1. At checkout, pick the member's discount for what they're buying with pickDiscount()
//      (the discounts come from my_access(), see useAccess().access.discounts).
//   2. Turn it into a Stripe coupon with toStripeCoupon() and pass it to the Checkout Session
//      (`discounts: [{ coupon: <id> }]`), creating the coupon once per code and reusing it.
//   3. In the Stripe webhook, once the payment succeeds, call the database function
//      mark_discount_applied(discount_id, checkout_session_id) with the service role, so it
//      can't be used twice. Put discount_id in the Checkout Session's metadata for that.

// target: "membership" or a program category ("Pilates"). Returns the best unused discount that
// covers it, or null.
export function pickDiscount(discounts, target) {
  const fits = (d) =>
    d.appliesTo === "all" ||
    (target === "membership" ? d.appliesTo === "membership" : d.appliesTo === "program" && d.programId === target);
  return (discounts || []).filter(fits).sort((a, b) => b.percent - a.percent)[0] || null;
}

// The Stripe coupon for a discount: percent off, once (first month), repeating for N months, or
// forever when the code has no duration.
export function toStripeCoupon(discount) {
  const base = { percent_off: discount.percent, name: `${discount.code} (${discount.percent}% off)`, metadata: { kairos_code: discount.code } };
  if (!discount.months) return { ...base, duration: "forever" };
  if (discount.months === 1) return { ...base, duration: "once" };
  return { ...base, duration: "repeating", duration_in_months: discount.months };
}

// "20% off your first month", "20% off for 3 months", "20% off".
export function discountLine(discount) {
  if (!discount) return "";
  const span = !discount.months ? "" : discount.months === 1 ? " your first month" : ` for ${discount.months} months`;
  return `${discount.percent}% off${span}`;
}
