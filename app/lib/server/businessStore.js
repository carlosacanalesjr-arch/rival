import { serviceSupabase } from "@/app/lib/server/serviceSupabase";
import { notify } from "@/app/lib/server/challengeStore";
import { getRedis } from "@/app/lib/kv";
import { AGREEMENT_VERSIONS } from "@/app/lib/legal/agreements";
import { dealCategories } from "@/app/lib/exploreSeedData";
import {
  BUSINESS_TYPES,
  DEFAULT_PLANS,
  EVENT_FORMATS,
  FEATURE_KEYS,
  FEATURES,
  cleanPlans,
  featureStatus,
  isHttpsUrl,
  todayUtc,
} from "@/app/lib/business";

// Kairos partners (app/lib/business.js), server side. Every read and write here uses the service
// role, after the API route has checked who is calling. Tables:
// supabase/migrations/20270113000000_business_partners.sql. Until that has run every call throws
// BusinessUnavailable, which the routes turn into a calm "on the way" answer.

export class BusinessUnavailable extends Error {}
export class BusinessError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const MISSING = new Set(["PGRST205", "PGRST204", "PGRST202", "42P01", "42703", "42883"]);
const isMissing = (error) => MISSING.has(error?.code) || /business_|explore_deals|review_status|event_view|app_settings|host_business_id|price_info/.test(error?.message || "") && /does not exist|schema cache|Could not find/.test(error?.message || "");

function db() {
  const sb = serviceSupabase();
  if (!sb) throw new BusinessUnavailable("SUPABASE_SERVICE_ROLE_KEY is not set");
  return sb;
}

// Runs a query; missing tables/columns -> BusinessUnavailable, other errors are thrown.
async function run(query) {
  const { data, error } = await query;
  if (error) {
    if (isMissing(error)) throw new BusinessUnavailable(error.message);
    throw error;
  }
  return data;
}

const text = (v, max) => String(v ?? "").trim().slice(0, max);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isUuid = (s) => UUID.test(String(s || ""));

// Images must be files this account uploaded to the app's own storage.
function ownImage(url, bucket, userId) {
  if (url == null || url === "") return null;
  const base = String(process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const prefix = `${base}/storage/v1/object/public/${bucket}/${userId}/`;
  const s = String(url);
  if (!s.startsWith(prefix) || s.length > 1000 || /\s|\.\./.test(s)) throw new BusinessError("Upload the image again.");
  return s;
}

// --- features, agreement, status --------------------------------------------------------------

export async function grantsFor(userId) {
  const rows = await run(db().from("business_features").select("feature, ends_on").eq("user_id", userId));
  const out = {};
  for (const key of FEATURE_KEYS) {
    const row = rows.find((r) => r.feature === key);
    const grant = row ? { endsOn: row.ends_on } : null;
    out[key] = { endsOn: grant?.endsOn || null, status: featureStatus(grant) };
  }
  return out;
}

async function acceptedSponsorVersion(userId) {
  const rows = await run(
    db().from("agreement_acceptances").select("version, accepted_at").eq("user_id", userId).eq("document", "sponsor").order("accepted_at", { ascending: false }).limit(1)
  );
  return rows[0]?.version || null;
}

function clientIp(request) {
  const h = request.headers;
  return (h.get("x-real-ip") || (h.get("x-forwarded-for") || "").split(",")[0] || "").trim().slice(0, 64) || null;
}

async function recordSponsorAcceptance(userId, request) {
  const { error } = await db().from("agreement_acceptances").insert({
    user_id: userId,
    document: "sponsor",
    version: AGREEMENT_VERSIONS.sponsor,
    ip_address: clientIp(request),
    user_agent: (request.headers.get("user-agent") || "").slice(0, 512) || null,
    source: "application",
  });
  if (error && error.code !== "23505") {
    if (isMissing(error) || error.code === "23514") throw new BusinessUnavailable(error.message);
    throw error;
  }
}

export async function acceptSponsorAgreement(userId, request) {
  await recordSponsorAcceptance(userId, request);
  return { version: AGREEMENT_VERSIONS.sponsor, current: true };
}

const toApplication = (r) =>
  r && {
    id: r.id,
    businessName: r.business_name,
    contactName: r.contact_name,
    email: r.email,
    phone: r.phone,
    website: r.website,
    city: r.city,
    businessType: r.business_type,
    wantsEventHost: r.wants_event_host,
    wantsAdvertiser: r.wants_advertiser,
    description: r.description,
    agreementVersion: r.agreement_version,
    status: r.status,
    adminNote: r.admin_note,
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
    userId: r.user_id,
  };

const toProfile = (r) =>
  r && {
    id: r.user_id,
    businessName: r.business_name,
    logoUrl: r.logo_url,
    about: r.about,
    website: r.website,
    city: r.city,
    businessType: r.business_type,
  };

// The caller's partner status: their latest application, profile, features and agreement.
export async function partnerStatus(userId) {
  const sb = db();
  const [apps, profiles, features, version] = await Promise.all([
    run(sb.from("business_applications").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(1)),
    run(sb.from("business_profiles").select("*").eq("user_id", userId).limit(1)),
    grantsFor(userId),
    acceptedSponsorVersion(userId),
  ]);
  return {
    application: toApplication(apps[0]) || null,
    profile: toProfile(profiles[0]) || null,
    features,
    agreement: { version: AGREEMENT_VERSIONS.sponsor, acceptedVersion: version, current: version === AGREEMENT_VERSIONS.sponsor },
  };
}

// Throws unless the caller has the feature today and has accepted the current agreement.
async function requireFeature(userId, feature) {
  const [grants, version, profiles] = await Promise.all([
    grantsFor(userId),
    acceptedSponsorVersion(userId),
    run(db().from("business_profiles").select("business_name").eq("user_id", userId).limit(1)),
  ]);
  const g = grants[feature];
  if (g.status === "off") throw new BusinessError(`Your account doesn't have ${FEATURES[feature].label} yet.`, 403);
  if (g.status === "expired") throw new BusinessError(`Your ${FEATURES[feature].label} access ended on ${g.endsOn}. Contact Kairos to renew.`, 403);
  if (version !== AGREEMENT_VERSIONS.sponsor) throw new BusinessError("Accept the updated Business & Sponsor Agreement first.", 403);
  return { businessName: profiles[0]?.business_name || "" };
}

// --- applications -----------------------------------------------------------------------------

export async function submitApplication(userId, body, request) {
  const f = {
    business_name: text(body.businessName, 120),
    contact_name: text(body.contactName, 120),
    email: text(body.email, 200).toLowerCase(),
    phone: text(body.phone, 40),
    website: text(body.website, 300),
    city: text(body.city, 120),
    business_type: text(body.businessType, 60),
    wants_event_host: Boolean(body.wantsEventHost),
    wants_advertiser: Boolean(body.wantsAdvertiser),
    description: text(body.description, 1000),
  };
  if (!f.business_name) throw new BusinessError("Add your business name.");
  if (!f.contact_name) throw new BusinessError("Add a contact name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) throw new BusinessError("Add a valid email.");
  if (f.phone && !/^[0-9+().\-\s]{7,40}$/.test(f.phone)) throw new BusinessError("Check the phone number.");
  if (f.website && !/^https?:\/\/[^\s/]+\.[^\s]+$/.test(f.website)) throw new BusinessError("The website should start with https://");
  if (!BUSINESS_TYPES.includes(f.business_type)) throw new BusinessError("Pick a business type.");
  if (!f.wants_event_host && !f.wants_advertiser) throw new BusinessError("Pick Event Host, Advertiser, or both.");
  if (body.agreementVersion !== AGREEMENT_VERSIONS.sponsor || body.acceptAgreement !== true) {
    throw new BusinessError("Accept the Business & Sponsor Agreement to apply.");
  }
  const sb = db();
  const [pending, grants] = await Promise.all([
    run(sb.from("business_applications").select("id").eq("user_id", userId).eq("status", "pending").limit(1)),
    grantsFor(userId),
  ]);
  if (pending.length) throw new BusinessError("Your application is already waiting for review.", 409);
  if (FEATURE_KEYS.some((k) => grants[k].status === "active")) {
    throw new BusinessError("You're already a Kairos partner. Contact Kairos to change your features.", 409);
  }
  await recordSponsorAcceptance(userId, request);
  const { data, error } = await sb
    .from("business_applications")
    .insert({ ...f, user_id: userId, agreement_version: AGREEMENT_VERSIONS.sponsor })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") throw new BusinessError("Your application is already waiting for review.", 409);
    if (isMissing(error)) throw new BusinessUnavailable(error.message);
    throw error;
  }
  return toApplication(data);
}

// --- profile ----------------------------------------------------------------------------------

export async function updateProfile(userId, body) {
  const rows = await run(db().from("business_profiles").select("user_id").eq("user_id", userId).limit(1));
  if (!rows.length) throw new BusinessError("Your partner profile is created when Kairos approves your application.", 403);
  const grants = await grantsFor(userId);
  if (!FEATURE_KEYS.some((k) => grants[k].status === "active")) throw new BusinessError("Your partner access has ended. Contact Kairos to renew.", 403);
  const patch = {
    business_name: text(body.businessName, 120),
    about: text(body.about, 2000),
    website: text(body.website, 300),
    city: text(body.city, 120),
    updated_at: new Date().toISOString(),
  };
  if (!patch.business_name) throw new BusinessError("Add your business name.");
  if (patch.website && !/^https?:\/\/[^\s/]+\.[^\s]+$/.test(patch.website)) throw new BusinessError("The website should start with https://");
  if ("logoUrl" in body) patch.logo_url = ownImage(body.logoUrl, "shop-media", userId);
  const data = await run(db().from("business_profiles").update(patch).eq("user_id", userId).select("*").single());
  return toProfile(data);
}

// --- Event Host -------------------------------------------------------------------------------

const EVENT_COLUMNS =
  "id, owner_id, event_type, event_format, title, description, starts_at, ends_at, time_zone, venue, city, latitude, longitude, " +
  "price_cents, price_info, host_name, host_business_id, link_url, link_label, image_url, status, review_note, created_at";

const toHostEvent = (r) => ({
  id: r.id,
  ownerId: r.owner_id,
  type: r.event_type,
  format: r.event_format,
  title: r.title,
  description: r.description,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  timeZone: r.time_zone,
  venue: r.venue,
  city: r.city,
  lat: r.latitude,
  lng: r.longitude,
  priceInfo: r.price_info,
  hostName: r.host_name,
  hostBusinessId: r.host_business_id,
  linkUrl: r.link_url,
  linkLabel: r.link_label,
  imageUrl: r.image_url,
  status: r.status,
  reviewNote: r.review_note,
  createdAt: r.created_at,
});

function cleanEvent(body, userId) {
  const format = EVENT_FORMATS.find((f) => f.id === body.format);
  const startsAt = Date.parse(body.startsAt);
  const endsAt = Date.parse(body.endsAt);
  const lat = body.lat == null ? null : Number(body.lat);
  const lng = body.lng == null ? null : Number(body.lng);
  const row = {
    event_format: format?.id,
    event_type: format?.type,
    title: text(body.title, 120),
    description: text(body.description, 4000),
    starts_at: Number.isFinite(startsAt) ? new Date(startsAt).toISOString() : null,
    ends_at: Number.isFinite(endsAt) ? new Date(endsAt).toISOString() : null,
    time_zone: text(body.timeZone, 64) || null,
    venue: text(body.venue, 200),
    city: text(body.city, 120),
    latitude: Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : null,
    longitude: Number.isFinite(lng) && Math.abs(lng) <= 180 ? lng : null,
    price_info: text(body.priceInfo, 120),
    price_cents: 0,
    link_url: text(body.linkUrl, 1000),
    link_label: body.linkLabel === "Learn more" ? "Learn more" : "Register",
    image_url: ownImage(body.imageUrl, "event-media", userId),
  };
  if (!format) throw new BusinessError("Pick competition, race or fitness event.");
  if (!row.title) throw new BusinessError("Add the event name.");
  if (!row.starts_at || !row.ends_at) throw new BusinessError("Add the date.");
  if (endsAt < startsAt) throw new BusinessError("The end must be after the start.");
  if (endsAt <= Date.now()) throw new BusinessError("That date has already passed.");
  if (!row.venue && !row.city) throw new BusinessError("Add the location.");
  if (!isHttpsUrl(row.link_url)) throw new BusinessError("Add a registration link starting with https://");
  return row;
}

async function eventStats(ids) {
  if (!ids.length) return {};
  const sb = db();
  const [views, shares] = await Promise.all([
    sb.from("event_view_counts").select("event_id, source, views").in("event_id", ids),
    sb.from("event_shares").select("event_id, method").in("event_id", ids).limit(10000),
  ]);
  const out = Object.fromEntries(ids.map((id) => [id, { views: 0, appViews: 0, linkViews: 0, shares: 0, sharesByMethod: {} }]));
  for (const v of views.error ? [] : views.data || []) {
    out[v.event_id].views += v.views;
    out[v.event_id][v.source === "link" ? "linkViews" : "appViews"] += v.views;
  }
  for (const s of shares.error ? [] : shares.data || []) {
    out[s.event_id].shares += 1;
    out[s.event_id].sharesByMethod[s.method] = (out[s.event_id].sharesByMethod[s.method] || 0) + 1;
  }
  return out;
}

export async function hostEvents(userId) {
  const rows = await run(db().from("explore_events").select(EVENT_COLUMNS).eq("owner_id", userId).not("host_business_id", "is", null).order("starts_at", { ascending: false }).limit(200));
  const stats = await eventStats(rows.map((r) => r.id));
  return rows.map((r) => ({ ...toHostEvent(r), stats: stats[r.id] }));
}

export async function createHostEvent(userId, body) {
  const { businessName } = await requireFeature(userId, "event_host");
  const row = cleanEvent(body, userId);
  // (Plain selects, not head counts: a head request on a missing table has no error message.)
  const recent = await run(db().from("explore_events").select("id").eq("owner_id", userId).eq("status", "pending").limit(20));
  if (recent.length >= 20) throw new BusinessError("You have 20 events waiting for review. Try again once some are reviewed.", 429);
  const data = await run(
    db()
      .from("explore_events")
      .insert({ ...row, owner_id: userId, host_name: businessName || "Kairos partner", host_business_id: userId, status: "pending", review_note: "" })
      .select(EVENT_COLUMNS)
      .single()
  );
  return toHostEvent(data);
}

async function ownHostEvent(userId, id) {
  if (!isUuid(id)) throw new BusinessError("Event not found.", 404);
  const rows = await run(db().from("explore_events").select(EVENT_COLUMNS).eq("id", id).eq("owner_id", userId).limit(1));
  if (!rows.length || !rows[0].host_business_id) throw new BusinessError("Event not found.", 404);
  return rows[0];
}

// Any change sends it back for review (a removed event stays removed).
export async function updateHostEvent(userId, id, body) {
  const { businessName } = await requireFeature(userId, "event_host");
  const current = await ownHostEvent(userId, id);
  if (current.status === "removed") throw new BusinessError("Kairos removed this event, so it can't be edited.", 403);
  const row = cleanEvent(body, userId);
  const data = await run(
    db()
      .from("explore_events")
      .update({ ...row, host_name: businessName || current.host_name, status: "pending", review_note: "" })
      .eq("id", id)
      .eq("owner_id", userId)
      .select(EVENT_COLUMNS)
      .single()
  );
  return toHostEvent(data);
}

// Withdrawing is allowed even after the feature ends.
export async function deleteHostEvent(userId, id) {
  await ownHostEvent(userId, id);
  await run(db().from("explore_events").delete().eq("id", id).eq("owner_id", userId));
}

// --- Advertiser: ads and deals ---------------------------------------------------------------

const AD_COLUMNS = "id, owner_id, business_name, image_url, headline, discount_text, link_url, active, review_status, review_note, created_at";
const toAd = (r) => ({
  id: r.id,
  ownerId: r.owner_id,
  businessName: r.business_name,
  imageUrl: r.image_url,
  headline: r.headline || "",
  discountText: r.discount_text || "",
  linkUrl: r.link_url || "",
  active: r.active,
  reviewStatus: r.review_status,
  reviewNote: r.review_note || "",
  createdAt: r.created_at,
});

function cleanAd(body, userId) {
  const row = {
    image_url: ownImage(body.imageUrl, "shop-media", userId),
    headline: text(body.headline, 80) || null,
    discount_text: text(body.discountText, 40) || null,
    link_url: text(body.linkUrl, 1000),
  };
  if (!row.image_url) throw new BusinessError("Add the banner image.");
  if (!isHttpsUrl(row.link_url)) throw new BusinessError("Add a link starting with https://");
  return row;
}

const DEAL_COLUMNS =
  "id, owner_id, business_name, title, description, discount, category, location, expires_on, promo_code, link_url, image_url, review_status, review_note, active, created_at";
export const toDeal = (r) => ({
  id: r.id,
  source: "db",
  ownerId: r.owner_id,
  businessName: r.business_name,
  title: r.title,
  description: r.description,
  discount: r.discount,
  category: r.category,
  location: r.location,
  expiresOn: r.expires_on,
  expiry: `${new Date(`${r.expires_on}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`,
  promoCode: r.promo_code,
  redeemUrl: r.link_url,
  imageUrl: r.image_url,
  reviewStatus: r.review_status,
  reviewNote: r.review_note || "",
  active: r.active,
  status: "approved",
  createdAt: r.created_at,
});

function cleanDeal(body, userId) {
  const row = {
    title: text(body.title, 120),
    description: text(body.description, 1000),
    discount: text(body.discount, 60),
    category: text(body.category, 60),
    location: text(body.location, 120),
    expires_on: DAY.test(body.expiresOn || "") ? body.expiresOn : null,
    promo_code: text(body.promoCode, 40) || null,
    link_url: text(body.linkUrl, 1000) || null,
    image_url: ownImage(body.imageUrl, "shop-media", userId),
  };
  if (!row.title) throw new BusinessError("Add the deal's title.");
  if (!row.discount) throw new BusinessError("Add the offer, e.g. 20% off.");
  if (!dealCategories.includes(row.category)) throw new BusinessError("Pick a category.");
  if (!row.expires_on || row.expires_on < todayUtc()) throw new BusinessError("Add an end date that hasn't passed.");
  if (row.link_url && !isHttpsUrl(row.link_url)) throw new BusinessError("The link should start with https://");
  if (!row.link_url && !row.promo_code) throw new BusinessError("Add a link or a promo code so members can redeem it.");
  return row;
}

export async function advertiserItems(userId) {
  const sb = db();
  const [ads, deals] = await Promise.all([
    run(sb.from("sponsored_ads").select(AD_COLUMNS).eq("owner_id", userId).order("created_at", { ascending: false }).limit(100)),
    run(sb.from("explore_deals").select(DEAL_COLUMNS).eq("owner_id", userId).order("created_at", { ascending: false }).limit(100)),
  ]);
  return { ads: ads.map(toAd), deals: deals.map(toDeal) };
}

async function pendingCount(table, userId) {
  const r = await run(db().from(table).select("id").eq("owner_id", userId).eq("review_status", "pending").limit(50));
  return r.length;
}

export async function saveAd(userId, id, body) {
  const { businessName } = await requireFeature(userId, "advertiser");
  const row = { ...cleanAd(body, userId), business_name: (businessName || "Kairos partner").slice(0, 80), review_status: "pending", review_note: "", active: true };
  const sb = db();
  if (id) {
    if (!isUuid(id)) throw new BusinessError("Ad not found.", 404);
    const data = await run(sb.from("sponsored_ads").update(row).eq("id", id).eq("owner_id", userId).select(AD_COLUMNS).maybeSingle());
    if (!data) throw new BusinessError("Ad not found.", 404);
    return toAd(data);
  }
  if ((await pendingCount("sponsored_ads", userId)) >= 10) throw new BusinessError("You have 10 ads waiting for review.", 429);
  return toAd(await run(sb.from("sponsored_ads").insert({ ...row, owner_id: userId }).select(AD_COLUMNS).single()));
}

export async function saveDeal(userId, id, body) {
  const { businessName } = await requireFeature(userId, "advertiser");
  const row = { ...cleanDeal(body, userId), business_name: businessName || "Kairos partner", review_status: "pending", review_note: "", active: true, updated_at: new Date().toISOString() };
  const sb = db();
  if (id) {
    if (!isUuid(id)) throw new BusinessError("Deal not found.", 404);
    const data = await run(sb.from("explore_deals").update(row).eq("id", id).eq("owner_id", userId).select(DEAL_COLUMNS).maybeSingle());
    if (!data) throw new BusinessError("Deal not found.", 404);
    return toDeal(data);
  }
  if ((await pendingCount("explore_deals", userId)) >= 10) throw new BusinessError("You have 10 deals waiting for review.", 429);
  return toDeal(await run(sb.from("explore_deals").insert({ ...row, owner_id: userId }).select(DEAL_COLUMNS).single()));
}

// Taking an ad or deal down is allowed even after the feature ends.
export async function deleteAdvertiserItem(userId, kind, id) {
  if (!isUuid(id)) throw new BusinessError("Not found.", 404);
  const table = kind === "ad" ? "sponsored_ads" : "explore_deals";
  await run(db().from(table).delete().eq("id", id).eq("owner_id", userId));
}

// --- what members see -------------------------------------------------------------------------

async function activeAdvertisers(ownerIds) {
  const ids = [...new Set(ownerIds)];
  if (!ids.length) return new Set();
  const rows = await run(db().from("business_features").select("user_id, ends_on").eq("feature", "advertiser").in("user_id", ids));
  const today = todayUtc();
  return new Set(rows.filter((r) => !r.ends_on || r.ends_on >= today).map((r) => r.user_id));
}

// Approved, switched-on deals that haven't ended, from Advertisers whose feature hasn't ended.
export async function liveDeals({ ownerId } = {}) {
  let q = db().from("explore_deals").select(DEAL_COLUMNS).eq("review_status", "approved").eq("active", true).gte("expires_on", todayUtc());
  if (ownerId) q = q.eq("owner_id", ownerId);
  const rows = await run(q.order("created_at", { ascending: false }).limit(200));
  const ok = await activeAdvertisers(rows.map((r) => r.owner_id));
  return rows.filter((r) => ok.has(r.owner_id)).map((r) => {
    const d = toDeal(r);
    delete d.reviewStatus;
    delete d.reviewNote;
    return d;
  });
}

export async function partnerPage(id) {
  if (!isUuid(id)) return null;
  const sb = db();
  const profiles = await run(sb.from("business_profiles").select("*").eq("user_id", id).limit(1));
  if (!profiles.length) return null;
  const [events, deals] = await Promise.all([
    run(
      sb
        .from("explore_events")
        .select("id, event_type, event_format, title, starts_at, ends_at, time_zone, venue, city, image_url, price_info, host_name, host_business_id, link_url, link_label, status")
        .eq("owner_id", id)
        .eq("status", "active")
        .gt("ends_at", new Date().toISOString())
        .order("starts_at", { ascending: true })
        .limit(50)
    ),
    liveDeals({ ownerId: id }),
  ]);
  return {
    profile: toProfile(profiles[0]),
    events: events.map((r) => ({ ...toHostEvent({ ...r, owner_id: id, description: "", latitude: null, longitude: null, review_note: "", created_at: null }), source: "db" })),
    deals,
  };
}

// --- views ------------------------------------------------------------------------------------

// Counts one view per viewer per event per day. Best effort: never fails the page.
export async function recordView(eventId, source, viewerKey) {
  try {
    const sb = serviceSupabase();
    if (!sb || !viewerKey) return false;
    const day = todayUtc();
    const first = await getRedis().set(`rival:event-viewed:${eventId}:${source}:${viewerKey}:${day}`, 1, { nx: true, ex: 60 * 60 * 26 });
    if (!first) return false;
    const { error } = await sb.rpc("bump_event_view", { p_event_id: eventId, p_source: source });
    return !error;
  } catch {
    return false;
  }
}

// --- event suggestions (members) -------------------------------------------------------------

export async function suggestEvent(userId, body) {
  const row = {
    user_id: userId,
    name: text(body.name, 120),
    starts_on: DAY.test(body.date || "") ? body.date : null,
    location: text(body.location, 160),
    link_url: text(body.link, 1000) || null,
  };
  if (!row.name) throw new BusinessError("Add the event's name.");
  if (!row.starts_on) throw new BusinessError("Add the date.");
  if (!row.location) throw new BusinessError("Add where it is.");
  if (row.link_url && !/^https?:\/\/[^\s/]+\.[^\s]+$/.test(row.link_url)) throw new BusinessError("The link should start with https://");
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recent = await run(db().from("event_suggestions").select("id").eq("user_id", userId).gte("created_at", since).limit(10));
  if (recent.length >= 10) throw new BusinessError("Thanks! That's the limit for today. Try again tomorrow.", 429);
  await run(db().from("event_suggestions").insert(row));
}

// --- admin ------------------------------------------------------------------------------------

async function namesFor(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return {};
  const rows = await run(db().from("profiles").select("id, full_name").in("id", list)).catch(() => []);
  return Object.fromEntries((rows || []).map((r) => [r.id, r.full_name || ""]));
}

export async function getPlans() {
  const rows = await run(db().from("app_settings").select("value").eq("key", "business_plans").limit(1));
  return rows.length ? cleanPlans(rows[0].value?.plans) : cleanPlans(DEFAULT_PLANS);
}

export async function savePlans(list) {
  const plans = cleanPlans(list);
  await run(db().from("app_settings").upsert({ key: "business_plans", value: { plans }, updated_at: new Date().toISOString() }));
  return plans;
}

export async function adminOverview() {
  const sb = db();
  const [apps, profiles, features, events, ads, deals, suggestions, plans] = await Promise.all([
    run(sb.from("business_applications").select("*").order("created_at", { ascending: false }).limit(300)),
    run(sb.from("business_profiles").select("*").order("business_name").limit(500)),
    run(sb.from("business_features").select("user_id, feature, ends_on")),
    run(sb.from("explore_events").select(EVENT_COLUMNS).in("status", ["pending"]).order("created_at").limit(200)),
    run(sb.from("sponsored_ads").select(AD_COLUMNS).eq("review_status", "pending").order("created_at").limit(200)),
    run(sb.from("explore_deals").select(DEAL_COLUMNS).eq("review_status", "pending").order("created_at").limit(200)),
    run(sb.from("event_suggestions").select("*").order("created_at", { ascending: false }).limit(300)),
    getPlans(),
  ]);
  const names = await namesFor(suggestions.map((s) => s.user_id));
  const byUser = {};
  for (const f of features) (byUser[f.user_id] ||= {})[f.feature] = { endsOn: f.ends_on };
  const partners = profiles.map((p) => ({
    ...toProfile(p),
    features: Object.fromEntries(FEATURE_KEYS.map((k) => [k, { endsOn: byUser[p.user_id]?.[k]?.endsOn || null, status: featureStatus(byUser[p.user_id]?.[k] || null) }])),
  }));
  return {
    applications: apps.map(toApplication),
    partners,
    queue: { events: events.map(toHostEvent), ads: ads.map(toAd), deals: deals.map(toDeal) },
    suggestions: suggestions.map((s) => ({
      id: s.id,
      name: s.name,
      date: s.starts_on,
      location: s.location,
      link: s.link_url,
      status: s.status,
      createdAt: s.created_at,
      suggestedBy: names[s.user_id] || null,
    })),
    plans,
  };
}

function cleanGrant(g) {
  if (!g || !g.on) return null;
  if (g.endsOn != null && g.endsOn !== "" && !DAY.test(g.endsOn)) throw new BusinessError("Use a valid end date.");
  return { endsOn: g.endsOn || null };
}

async function writeGrant(userId, feature, grant) {
  const sb = db();
  if (!grant) return run(sb.from("business_features").delete().eq("user_id", userId).eq("feature", feature));
  return run(sb.from("business_features").upsert({ user_id: userId, feature, ends_on: grant.endsOn, updated_at: new Date().toISOString() }));
}

const NOTE = (n) => text(n, 1000);

export async function reviewApplication(id, { decision, note, features }) {
  if (!isUuid(id)) throw new BusinessError("Application not found.", 404);
  if (!["approved", "denied"].includes(decision)) throw new BusinessError("Approve or deny.");
  const sb = db();
  const rows = await run(sb.from("business_applications").select("*").eq("id", id).limit(1));
  if (!rows.length) throw new BusinessError("Application not found.", 404);
  const app = rows[0];
  const grants = decision === "approved" ? Object.fromEntries(FEATURE_KEYS.map((k) => [k, cleanGrant(features?.[k])])) : null;
  if (grants && !FEATURE_KEYS.some((k) => grants[k])) throw new BusinessError("Turn on Event Host, Advertiser, or both.");
  await run(sb.from("business_applications").update({ status: decision, admin_note: NOTE(note), reviewed_at: new Date().toISOString() }).eq("id", id));
  if (grants) {
    const existing = await run(sb.from("business_profiles").select("user_id").eq("user_id", app.user_id).limit(1));
    if (!existing.length) {
      await run(
        sb.from("business_profiles").insert({
          user_id: app.user_id,
          business_name: app.business_name,
          about: app.description,
          website: app.website,
          city: app.city,
          business_type: app.business_type,
        })
      );
    }
    for (const k of FEATURE_KEYS) await writeGrant(app.user_id, k, grants[k]);
  }
  const on = grants ? FEATURE_KEYS.filter((k) => grants[k]).map((k) => FEATURES[k].label).join(" and ") : "";
  await notify(app.user_id, {
    title: decision === "approved" ? "You're a Kairos partner" : "Your partner application",
    body: decision === "approved" ? `Approved for ${on}.${note ? ` ${NOTE(note)}` : ""}` : `It wasn't approved this time.${note ? ` ${NOTE(note)}` : ""}`,
    action: { type: "open_business" },
  }).catch(() => {});
  return { ok: true };
}

export async function setFeature(userId, feature, grant) {
  if (!isUuid(userId)) throw new BusinessError("Partner not found.", 404);
  if (!FEATURE_KEYS.includes(feature)) throw new BusinessError("Unknown feature.");
  const profiles = await run(db().from("business_profiles").select("user_id").eq("user_id", userId).limit(1));
  if (!profiles.length) throw new BusinessError("Partner not found.", 404);
  await writeGrant(userId, feature, cleanGrant(grant));
  return grantsFor(userId);
}

const REVIEW_TABLES = {
  event: { table: "explore_events", approve: { status: "active" }, reject: { status: "rejected" }, field: "status", label: "event" },
  ad: { table: "sponsored_ads", approve: { review_status: "approved" }, reject: { review_status: "rejected" }, label: "ad banner" },
  deal: { table: "explore_deals", approve: { review_status: "approved" }, reject: { review_status: "rejected" }, label: "deal" },
};

export async function reviewItem(kind, id, { decision, note }) {
  const cfg = REVIEW_TABLES[kind];
  if (!cfg || !isUuid(id)) throw new BusinessError("Not found.", 404);
  if (!["approved", "rejected"].includes(decision)) throw new BusinessError("Approve or reject.");
  const patch = { ...(decision === "approved" ? cfg.approve : cfg.reject), review_note: NOTE(note) };
  const select = kind === "event" ? "id, owner_id, title, host_business_id" : kind === "ad" ? "id, owner_id, headline" : "id, owner_id, title";
  const data = await run(db().from(cfg.table).update(patch).eq("id", id).select(select).maybeSingle());
  if (!data) throw new BusinessError("Not found.", 404);
  const name = data.title || data.headline || `Your ${cfg.label}`;
  await notify(data.owner_id, {
    title: decision === "approved" ? `Approved: ${name}` : `Not approved: ${name}`,
    body:
      decision === "approved"
        ? `Your ${cfg.label} is live on Kairos.${note ? ` ${NOTE(note)}` : ""}`
        : `Your ${cfg.label} wasn't approved.${note ? ` ${NOTE(note)}` : " Edit it and send it again."}`,
    action: kind === "event" && decision === "approved" ? { type: "open_event", eventId: data.id } : { type: "open_business" },
  }).catch(() => {});
  return { ok: true };
}

export async function setSuggestionStatus(id, status) {
  if (!isUuid(id) || !["new", "added", "dismissed"].includes(status)) throw new BusinessError("Not found.", 404);
  await run(db().from("event_suggestions").update({ status }).eq("id", id));
  return { ok: true };
}
