// Guide videos: an optional YouTube link on a challenge, an agency assessment or a program day,
// shown as YouTube's own embedded player ("Watch the guide", app/components/GuideVideo.js).
// Nothing is downloaded or stored but the link.
//
// Challenges: one link per challenge, saved in Admin > Challenges > Manage (challenge_templates key
// "guide_videos", { videos: { <challenge id without its month>: url } }), so a monthly challenge
// keeps its video every month. Assessments and program days keep theirs on their own record.

export const GUIDE_VIDEOS_KEY = "guide_videos";
export const GUIDE_VIDEOS_MIGRATION = "20270111000000_guide_videos_ready_test_sims.sql";
const MAX_VIDEOS = 2000;

const ID = /^[A-Za-z0-9_-]{11}$/;

// The video's id from any usual YouTube link (watch, youtu.be, shorts, embed, live), or null.
export function youTubeId(raw) {
  if (typeof raw !== "string") return null;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id = null;
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
      if (m) id = m[1];
    }
  }
  return id && ID.test(id) ? id : null;
}

export const isYouTubeId = (id) => typeof id === "string" && ID.test(id);

// The link as saved: "https://www.youtube.com/watch?v=<id>", or "" if it isn't a YouTube video.
export function cleanYouTubeUrl(raw) {
  const id = youTubeId(raw);
  return id ? `https://www.youtube.com/watch?v=${id}` : "";
}

// A challenge's key for its guide video: its id without a trailing month (-YYYY-MM).
export const guideKey = (id) => String(id || "").replace(/-\d{4}-\d{2}$/, "");

export function cleanGuideVideos(raw) {
  const videos = {};
  const src = raw && typeof raw === "object" && raw.videos && typeof raw.videos === "object" ? raw.videos : {};
  for (const [k, v] of Object.entries(src).slice(0, MAX_VIDEOS)) {
    const key = guideKey(k).slice(0, 120);
    const url = cleanYouTubeUrl(v);
    if (key && url) videos[key] = url;
  }
  return { videos };
}

const state = { videos: {} };

// Applied wherever definitions load (ChallengesContext.js, server customChallengeStore.js).
export function applyGuideVideos(raw) {
  state.videos = cleanGuideVideos(raw).videos;
}

export const guideVideoFor = (challenge) => (challenge?.id ? state.videos[guideKey(challenge.id)] || "" : "");
