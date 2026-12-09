import { getUserSupabase, getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { memberCode, redeem, RedeemError } from "@/app/lib/server/shopStore";
import { lockedResponse } from "@/app/lib/server/locks";
import { SHOP_LAUNCHED, canOpenCategory, getTier } from "@/app/lib/shop/shopConfig";

export const dynamic = "force-dynamic";

// Spend points on a product: { productId, points } where `points` names a tier in DISCOUNT_TIERS.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized("Sign in to redeem points");
  if (!SHOP_LAUNCHED && !caller.isAdmin) {
    return Response.json({ error: "The Shop is coming soon." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) || {};
  const tier = getTier(body.points);
  if (!tier) return Response.json({ error: "Pick a discount." }, { status: 400 });
  if (typeof body.productId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.productId)) {
    return Response.json({ error: "Product not found." }, { status: 404 });
  }

  // Read as the caller, through the same row-level security as the app.
  const { data: product, error } = await getUserSupabase(request)
    .from("shop_products")
    .select("id, owner_id, business_name, name, price_cents, link_url, category, active")
    .eq("id", body.productId)
    .maybeSingle();
  if (error) {
    console.error("Couldn't load product", error);
    return Response.json({ error: "We couldn't load that product. Try again." }, { status: 502 });
  }
  if (!product || !product.active) return Response.json({ error: "This product isn't available." }, { status: 404 });
  // Categories that haven't launched (SHOP_CATEGORIES) are open to trainer/admin accounts only.
  if (!canOpenCategory({ isTrainer: caller.isAdmin }, product.category)) {
    return Response.json({ error: "This category is coming soon." }, { status: 403 });
  }

  return lockedResponse(async () => {
    try {
      const { code, spendable } = await redeem(caller.userId, { product, tier });
      return Response.json({ code: memberCode(code), spendable }, { status: 201 });
    } catch (err) {
      if (err instanceof RedeemError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });
}
