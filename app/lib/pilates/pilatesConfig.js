// Pilates settings, all in one place. No "use client", so server code can import it too.
//
// To add, rename, reorder or remove a class type, edit PILATES_CLASS_TYPES below. Keep each
// `slug` stable once a class type has content: the slug is part of the key that the class's
// admin edits, images and video links are saved under, so changing it leaves that content
// behind under the old slug.

// ---------------------------------------------------------------------------------------------
// LAUNCH SWITCH
// ---------------------------------------------------------------------------------------------
// false: members see the Pilates card with a "Coming soon" badge and can't open it or start a
//        trial. Trainer accounts (app/lib/trainerAccess.js) still have full access.
// true:  live for every signed-in member: 7-day free trial, then the paywall.
//
// The database has its own switch, which blocks trials and class content until it's on too. Run
// this in the Supabase SQL Editor when you launch (see 20261211000000_pilates_launch_gate.sql):
//   update public.app_settings set value = 'true' where key = 'pilates_launched';
export const PILATES_LAUNCHED = false;

// ---------------------------------------------------------------------------------------------
// Pricing (placeholders: no real payments are connected yet, see app/lib/pilates/payments/)
// ---------------------------------------------------------------------------------------------
export const PILATES_PRICING = {
  // The base membership Pilates sits on top of. Shown for context only.
  basePlanMonthly: 10,
  // Placeholder price for the Pilates add-on. Change it here; every screen reads it from here.
  addOnMonthly: 7.99,
  currency: "USD",
  // Free-trial length shown in the app. The database decides when a trial really ends: if you
  // change this, change pilates_trial_length() in supabase/migrations/20261208000000_pilates_addon.sql
  // to match.
  trialDays: 7,
};

// Payment settings, used once real payments are connected (see app/lib/pilates/payments/).
// Until then the Subscribe button just shows PAYMENTS_COMING_SOON_MESSAGE.
export const PILATES_PAYMENTS = {
  // Web: the Stripe Price for the add-on (price_...).
  stripePriceId: "",
  // iPhone: the RevenueCat entitlement that unlocks Pilates, and the offering it's sold in. The
  // App Store product itself is attached to that entitlement in the RevenueCat dashboard.
  revenueCatEntitlementId: "pilates",
  revenueCatOfferingId: "default",
};

export const PAYMENTS_COMING_SOON_MESSAGE = "Payments coming soon.";

export function formatPrice(amount, currency = PILATES_PRICING.currency) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}

// ---------------------------------------------------------------------------------------------
// Class types (shown in this order). Pilates has no levels; it's split by class type instead.
// ---------------------------------------------------------------------------------------------
// slug              URL and storage key (lowercase, dashes). Don't change once it has content.
// name              Shown everywhere.
// description       One line under the name.
// classCount        How many class pages this type has (Class 1..N).
// defaultLength     Starting "Class length" for each class, until you set one in /admin.
// defaultEquipment  Starting "Recommended Equipment", until you set it in /admin.
export const PILATES_CLASS_TYPES = [
  {
    slug: "mat",
    name: "Mat Pilates",
    description: "Classic mat work for core strength, posture and control.",
    classCount: 4,
    defaultLength: "30 min",
    defaultEquipment: ["Mat"],
  },
  {
    slug: "reformer",
    name: "Reformer",
    description: "Spring-loaded resistance on the reformer for full-body strength.",
    classCount: 4,
    defaultLength: "45 min",
    defaultEquipment: ["Reformer"],
  },
  {
    slug: "sculpt",
    name: "Sculpt",
    description: "Pilates with light weights to tone and build endurance.",
    classCount: 4,
    defaultLength: "30 min",
    defaultEquipment: ["Mat", "Light dumbbells", "Ankle weights"],
  },
  {
    slug: "barre",
    name: "Barre",
    description: "Small, controlled movements inspired by ballet.",
    classCount: 4,
    defaultLength: "30 min",
    defaultEquipment: ["Mat", "Light dumbbells", "Ball"],
  },
  {
    slug: "mix",
    name: "Pilates Mix",
    description: "A fusion of mat, sculpt and barre in one class.",
    classCount: 4,
    defaultLength: "40 min",
    defaultEquipment: ["Mat", "Resistance band", "Pilates ring"],
  },
  {
    slug: "core",
    name: "Core",
    description: "Short, focused classes for deep core and abs.",
    classCount: 4,
    defaultLength: "20 min",
    defaultEquipment: ["Mat", "Ball"],
  },
  {
    slug: "stretch",
    name: "Stretch & Mobility",
    description: "Lengthen, release and move better.",
    classCount: 4,
    defaultLength: "20 min",
    defaultEquipment: ["Mat", "Resistance band"],
  },
];

export function getClassType(slug) {
  return PILATES_CLASS_TYPES.find((t) => t.slug === slug) || null;
}

// Quick-pick chips in the admin "Recommended Equipment" editor. Anything else can be typed in.
export const PILATES_EQUIPMENT_OPTIONS = [
  "Mat",
  "Light dumbbells",
  "Ankle weights",
  "Resistance band",
  "Pilates ring",
  "Ball",
  "Reformer",
  "Chair or barre",
  "Towel",
];

// Choices in the admin "Intensity" field.
export const PILATES_INTENSITY_OPTIONS = ["Low", "Low–Moderate", "Moderate", "Moderate–High", "High"];
