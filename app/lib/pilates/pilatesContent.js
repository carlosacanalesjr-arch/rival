// Keys and placeholder content for Pilates class pages. Trainer edits from /admin are layered on
// top of buildBaseClass() by ExerciseContentContext (useContentEntry), and stored in Supabase
// (app/lib/pilates/pilatesStore.js) so every member sees them.

import { getClassType } from "@/app/lib/pilates/pilatesConfig";

export const PILATES_PROGRAM_ID = "pilates";

// ExerciseContentContext key for one class. Other programs use 4-part keys
// (program:level:week:day), so these 3-part keys can't collide with them.
export function pilatesClassKey(slug, classNumber) {
  return `${PILATES_PROGRAM_ID}:${slug}:${classNumber}`;
}

// MediaContext keys.
export const pilatesVideoKey = (slug, classNumber) => `pilates-video:${slug}:${classNumber}`;
export const pilatesClassThumbKey = (slug, classNumber) => `pilates-class-thumb:${slug}:${classNumber}`;
export const pilatesTypeImageKey = (slug) => `pilates-type-bg:${slug}`;

// The same placeholder slots the other programs use (Warm-Up 1, Exercise 1-3, Cooldown 1),
// plus the Pilates-only "Today's Focus" and "Recommended Equipment" fields.
export function buildBaseClass(slug, classNumber) {
  const type = getClassType(slug);
  return {
    label: `${type?.name || "Pilates"} · Class ${classNumber}`,
    focus: {
      targetAreas: "",
      length: type?.defaultLength || "",
      intensity: "",
      description: "",
    },
    equipment: type?.defaultEquipment ? [...type.defaultEquipment] : [],
    warmup: [{ name: "Warm-Up 1" }],
    exercises: [{ name: "Exercise 1" }, { name: "Exercise 2" }, { name: "Exercise 3" }],
    cooldown: [{ name: "Cooldown 1" }],
  };
}

export function classNumbers(type) {
  return Array.from({ length: type.classCount }, (_, i) => i + 1);
}

// Turns a pasted video link into something the player can show:
//   { kind: "iframe", src }  YouTube or Vimeo
//   { kind: "video", src }   a direct .mp4 / .webm / .mov file
//   { kind: "link", src }    anything else (opened in a new tab)
// Only http(s) links are accepted, so a pasted javascript: URL never reaches an href or src.
export function parseVideoUrl(raw) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const host = url.hostname.replace(/^www\.|^m\./, "");
  let youtubeId = null;
  if (host === "youtu.be") youtubeId = url.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") youtubeId = url.searchParams.get("v");
    else {
      const m = url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
      if (m) youtubeId = m[1];
    }
  }
  if (youtubeId && /^[\w-]{6,20}$/.test(youtubeId)) {
    return { kind: "iframe", src: `https://www.youtube-nocookie.com/embed/${youtubeId}` };
  }

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = url.pathname.match(/(\d{6,})/);
    if (m) return { kind: "iframe", src: `https://player.vimeo.com/video/${m[1]}` };
  }

  if (/\.(mp4|webm|mov|m4v)$/i.test(url.pathname)) return { kind: "video", src: url.href };

  return { kind: "link", src: url.href };
}
