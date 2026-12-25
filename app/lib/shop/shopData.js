"use client";

import { uploadToStorage } from "@/app/lib/imageUpload";
import { supabase } from "@/app/lib/supabase";

// Reads and writes for Shop products and ad banners (Supabase tables from
// supabase/migrations/20261212000000_shop_and_ads.sql). Row-level security decides who can do what:
// business accounts and trainers add; owners and trainers change; members read active rows.

const BUCKET = "shop-media";
const PRODUCT_COLUMNS =
  "id, owner_id, business_name, name, description, price_cents, image_url, link_url, category, active, created_at";
const AD_COLUMNS = "id, owner_id, business_name, image_url, headline, discount_text, link_url, active, created_at";
// Kept so an image can be re-cropped later (supabase/migrations/20261227000000_image_crops.sql).
// Until that migration has run, these columns are left out and images just can't be re-cropped.
const CROP_COLUMNS = ", image_original_url, image_crop";
const CROP_FIELDS = ["image_original_url", "image_crop"];
let cropColumns = true;

function isMissingColumn(error) {
  return ["42703", "PGRST204"].includes(error?.code) || /image_(original_url|crop)|review_status/.test(error?.message || "");
}

// Runs a query that reads or writes the crop columns, and again without them if they're missing.
async function withCropColumns(run) {
  if (cropColumns) {
    const result = await run(true);
    if (!result.error || !isMissingColumn(result.error)) return result;
    cropColumns = false;
  }
  return run(false);
}

function withoutCropFields(fields) {
  const rest = { ...fields };
  for (const key of CROP_FIELDS) delete rest[key];
  return rest;
}

async function saveRow(table, columns, fields, id) {
  const { data, error } = await withCropColumns((crop) => {
    const cols = crop ? columns + CROP_COLUMNS : columns;
    const values = crop ? fields : withoutCropFields(fields);
    return id
      ? supabase.from(table).update(values).eq("id", id).select(cols).single()
      : supabase.from(table).insert(values).select(cols).single();
  });
  if (error) throw error;
  return data;
}

async function fetchManaged(table, columns, user) {
  const { data, error } = await withCropColumns((crop) => {
    let query = supabase.from(table).select(crop ? columns + CROP_COLUMNS : columns).order("created_at", { ascending: false });
    if (!user.isTrainer) query = query.eq("owner_id", user.id);
    return query;
  });
  if (error) throw error;
  return data || [];
}

// Whether a re-croppable original can be saved (false until the migration has run).
export function canKeepOriginals() {
  return cropColumns;
}

// Uploads a cropped image into the caller's own folder and returns its public URL.
export async function uploadShopImage(userId, blob) {
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  await uploadToStorage(BUCKET, path, blob, {
    label: "Uploading image",
    denied: "Your account can't upload shop or partner images right now. Check that your Kairos for business features are active.",
  });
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
export function fetchManagedProducts(user) {
  return fetchManaged("shop_products", PRODUCT_COLUMNS, user);
}

export function saveProduct(fields, id = null) {
  return saveRow("shop_products", PRODUCT_COLUMNS, fields, id);
}

export async function deleteProduct(product) {
  const { error } = await supabase.from("shop_products").delete().eq("id", product.id);
  if (error) throw error;
  removeShopImage(product.image_url);
  removeShopImage(product.image_original_url);
}

// --- ads ------------------------------------------------------------------------------------

// Active ads, newest first. The banner picks one of them.
// Approved ones only (partners' ads wait for the admin: supabase/migrations/
// 20270113000000_business_partners.sql); before that migration has run every ad counts as approved.
let adReview = true;
export async function fetchActiveAds() {
  const query = () => supabase.from("sponsored_ads").select(AD_COLUMNS).eq("active", true).order("created_at", { ascending: false }).limit(20);
  let { data, error } = adReview ? await query().eq("review_status", "approved") : await query();
  if (adReview && error && isMissingColumn(error)) {
    adReview = false;
    ({ data, error } = await query());
  }
  if (error) throw error;
  return data || [];
}

export function fetchManagedAds(user) {
  return fetchManaged("sponsored_ads", AD_COLUMNS, user);
}

export function saveAd(fields, id = null) {
  return saveRow("sponsored_ads", AD_COLUMNS, fields, id);
}

export async function deleteAd(ad) {
  const { error } = await supabase.from("sponsored_ads").delete().eq("id", ad.id);
  if (error) throw error;
  removeShopImage(ad.image_url);
  removeShopImage(ad.image_original_url);
}

// Uploads a crop from PhotoCropEditor (and the original, when a new file was chosen) and returns
// the image fields to save on the row. `current` is the row's saved image fields, if any: a new
// crop of the same original keeps that original. Call removeReplacedImages after the row saves.
export async function uploadCroppedShopImage(userId, { blob, original, crop }, current = null) {
  const image_url = await uploadShopImage(userId, blob);
  let image_original_url = current?.image_original_url || null;
  if (original && canKeepOriginals()) {
    try {
      image_original_url = await uploadShopImage(userId, original);
    } catch {
      image_original_url = null; // the crop still saves; it just can't be re-cropped later
    }
  } else if (original) {
    image_original_url = null;
  }
  return { image_url, image_original_url, image_crop: image_original_url ? crop : null };
}

// After a row saved new image fields, removes the files it no longer uses.
export function removeReplacedImages(before, after) {
  if (!before) return;
  if (before.image_url && before.image_url !== after.image_url) removeShopImage(before.image_url);
  if (before.image_original_url && before.image_original_url !== after.image_original_url) {
    removeShopImage(before.image_original_url);
  }
}
