"use client";

import { supabase } from "@/app/lib/supabase";

// Reads and writes for Shop products and ad banners (Supabase tables from
// supabase/migrations/20261212000000_shop_and_ads.sql). Row-level security decides who can do what:
// business accounts and trainers add; owners and trainers change; members read active rows.

const BUCKET = "shop-media";
const PRODUCT_COLUMNS =
  "id, owner_id, business_name, name, description, price_cents, image_url, link_url, category, active, created_at";
const AD_COLUMNS = "id, owner_id, business_name, image_url, headline, discount_text, link_url, active, created_at";

// Uploads a cropped image into the caller's own folder and returns its public URL.
export async function uploadShopImage(userId, blob) {
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw error;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// Best effort: a leftover file only costs storage.
export function removeShopImage(url) {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = typeof url === "string" ? url.indexOf(marker) : -1;
  if (i === -1) return;
  supabase.storage
    .from(BUCKET)
    .remove([decodeURIComponent(url.slice(i + marker.length))])
    .catch(() => {});
}

// --- products -------------------------------------------------------------------------------

export async function fetchActiveProducts() {
  const { data, error } = await supabase
    .from("shop_products")
    .select(PRODUCT_COLUMNS)
    .eq("active", true)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

// The caller's own products (all of them, for a trainer).
export async function fetchManagedProducts(user) {
  let query = supabase.from("shop_products").select(PRODUCT_COLUMNS).order("created_at", { ascending: false });
  if (!user.isTrainer) query = query.eq("owner_id", user.id);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function saveProduct(fields, id = null) {
  const { data, error } = id
    ? await supabase.from("shop_products").update(fields).eq("id", id).select(PRODUCT_COLUMNS).single()
    : await supabase.from("shop_products").insert(fields).select(PRODUCT_COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function deleteProduct(product) {
  const { error } = await supabase.from("shop_products").delete().eq("id", product.id);
  if (error) throw error;
  removeShopImage(product.image_url);
}

// --- ads ------------------------------------------------------------------------------------

// Active ads, newest first. The banner picks one of them.
export async function fetchActiveAds() {
  const { data, error } = await supabase
    .from("sponsored_ads")
    .select(AD_COLUMNS)
    .eq("active", true)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return data || [];
}

export async function fetchManagedAds(user) {
  let query = supabase.from("sponsored_ads").select(AD_COLUMNS).order("created_at", { ascending: false });
  if (!user.isTrainer) query = query.eq("owner_id", user.id);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function saveAd(fields, id = null) {
  const { data, error } = id
    ? await supabase.from("sponsored_ads").update(fields).eq("id", id).select(AD_COLUMNS).single()
    : await supabase.from("sponsored_ads").insert(fields).select(AD_COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function deleteAd(ad) {
  const { error } = await supabase.from("sponsored_ads").delete().eq("id", ad.id);
  if (error) throw error;
  removeShopImage(ad.image_url);
}
