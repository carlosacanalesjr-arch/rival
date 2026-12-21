// Home page settings (app/page.js). No "use client": plain values.

// The rotating challenge card (app/components/HomeChallenges.js): seconds per card. Members with
// "reduce motion" turned on get no auto-advance (they swipe or use the dots).
export const HOME_ROTATE_SECONDS = 5;

// The Sponsored slot (app/components/SponsoredBanner.js) shows a real ad when one is active
// (Shop > Manage). Until then it rotates these house ads, one every HOUSE_AD_SECONDS.
export const HOUSE_AD_SECONDS = 8;

// Where "Advertise with Kairos" goes. Set NEXT_PUBLIC_ADVERTISE_URL in Vercel to point it at a
// contact form or a mailto: address; without it, it opens the business sign-up.
export const ADVERTISE_URL = process.env.NEXT_PUBLIC_ADVERTISE_URL || "/signup/business";

export const HOUSE_ADS = [
  { id: "gear", business_name: "Kairos gear", headline: "Earn points, unlock discounts", link_url: "/shop", cta: "Shop" },
  { id: "advertise", business_name: "Advertise with Kairos", headline: "Put your brand in front of athletes who train", link_url: ADVERTISE_URL, cta: "Get in touch" },
];
