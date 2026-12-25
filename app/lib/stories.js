"use client";

import { supabase } from "@/app/lib/supabase";
import { authFetch } from "@/app/lib/authFetch";
import { getInitials } from "@/app/lib/initials";
import { IMAGE_FORMATS_TEXT, isImageFile, prepareImage, uploadToStorage, withPreparing } from "@/app/lib/imageUpload";

// Client side of 24-hour Stories. Reads and writes go straight to Supabase under the RLS policies
// in supabase/migrations/20261203000000_stories.sql (expiry and blocks are enforced there, not
// here); only tag notifications and place search go through our API routes.

export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const VIDEO_MAX_SECONDS = 30;
export const CAPTION_MAX = 300;
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
// Photos of any kind a phone gives (HEIC included) are converted and shrunk before posting.
export const ACCEPTED_MEDIA = ["image/*", ".heic", ".heif", ...VIDEO_TYPES].join(",");
const SIGNED_URL_SECONDS = 60 * 60;

export function displayName(profile) {
  return profile?.full_name || profile?.username || "Athlete";
}

function videoDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(video.duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Couldn't read that video. Try an MP4."));
    };
    video.src = url;
  });
}

// Returns { mediaType, file } or throws with a message fit to show the user. A photo comes back
// ready to post: a JPEG (or the original when already small), at most 2000px and under 2 MB,
// so HEIC photos and 48 MP originals work; small GIFs stay GIFs. The size limits are also
// enforced by the bucket; video length can only be checked here.
export async function validateMedia(file) {
  if (!VIDEO_TYPES.includes(file.type) && isImageFile(file)) {
    const prepared = await withPreparing("Preparing photo", () => prepareImage(file, { keepGif: true }));
    if (prepared.size > IMAGE_MAX_BYTES) throw new Error("Photo too large. Choose a smaller photo.");
    return { mediaType: "image", file: prepared };
  }
  if (VIDEO_TYPES.includes(file.type)) {
    if (file.size > VIDEO_MAX_BYTES) throw new Error("Videos must be 50MB or smaller.");
    const seconds = await videoDuration(file);
    // A hair of tolerance: phones often record "30s" clips as 30.0x seconds.
    if (!Number.isFinite(seconds) || seconds > VIDEO_MAX_SECONDS + 0.5) {
      throw new Error("Videos must be 30 seconds or shorter.");
    }
    return { mediaType: "video", file };
  }
  throw new Error(`Use a ${IMAGE_FORMATS_TEXT} photo, or an MP4, MOV or WebM video.`);
}

async function profilesById(ids) {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.rpc("story_profiles", { ids });
  if (error) throw error;
  return new Map(data.map((p) => [p.id, p]));
}

// Every visible story, grouped per poster: [{ userId, name, initials, isSelf, hasUnviewed,
// stories: [{ ...row, url, viewed, tags: [{ userId, name }] }] }]. Your own group first, then
// groups with something unviewed, then most recent.
export async function fetchStoryGroups(myId) {
  const { data: stories, error } = await supabase
    .from("stories")
    .select("*, story_tags(tagged_user_id)")
    .order("created_at", { ascending: true });
  if (error) throw error;
  if (!stories.length) return [];

  const ids = stories.map((s) => s.id);
  const userIds = new Set(stories.map((s) => s.user_id));
  stories.forEach((s) => s.story_tags.forEach((t) => userIds.add(t.tagged_user_id)));

  const [{ data: views, error: viewsError }, { data: signed, error: signError }, profiles] = await Promise.all([
    supabase.from("story_views").select("story_id").eq("viewer_id", myId).in("story_id", ids),
    supabase.storage.from("stories").createSignedUrls(
      stories.map((s) => s.media_url),
      SIGNED_URL_SECONDS
    ),
    profilesById([...userIds]),
  ]);
  if (viewsError) throw viewsError;
  if (signError) throw signError;

  const viewed = new Set(views.map((v) => v.story_id));
  const urls = new Map(signed.filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl]));

  const groups = new Map();
  for (const s of stories) {
    const url = urls.get(s.media_url);
    if (!url) continue;
    if (!groups.has(s.user_id)) {
      const name = displayName(profiles.get(s.user_id));
      groups.set(s.user_id, {
        userId: s.user_id,
        name,
        initials: getInitials({ firstName: name }),
        isSelf: s.user_id === myId,
        stories: [],
      });
    }
    groups.get(s.user_id).stories.push({
      ...s,
      url,
      viewed: s.user_id === myId || viewed.has(s.id),
      tags: s.story_tags
        // story_profiles hides blocked users, so a tag on someone you've blocked just drops out.
        .filter((t) => profiles.has(t.tagged_user_id))
        .map((t) => ({ userId: t.tagged_user_id, name: displayName(profiles.get(t.tagged_user_id)) })),
    });
  }

  const latest = (g) => g.stories[g.stories.length - 1].created_at;
  return [...groups.values()]
    .map((g) => ({ ...g, hasUnviewed: g.stories.some((s) => !s.viewed) }))
    .sort((a, b) => {
      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      return latest(b).localeCompare(latest(a));
    });
}

const extFor = (file) =>
  ({
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "video/webm": "webm",
  })[file.type] || "bin";

// Uploads the file, then creates the story and its tags, then asks the server to notify the
// tagged users. If the story row can't be created the upload is removed again.
// location: { name, type, placeId } | null. tags: [{ userId }].
export async function createStory({ userId, file, mediaType, caption, location, tags }) {
  const path = `${userId}/${crypto.randomUUID()}.${extFor(file)}`;
  await uploadToStorage("stories", path, file, {
    label: mediaType === "video" ? "Uploading video" : "Uploading photo",
    what: mediaType === "video" ? "video" : "photo",
    denied: "Couldn't post your story: your account isn't allowed to upload here. Sign out and back in, then try again.",
  });

  const { data: story, error } = await supabase
    .from("stories")
    .insert({
      user_id: userId,
      media_url: path,
      media_type: mediaType,
      caption: caption?.trim() || null,
      location_name: location?.name || null,
      location_type: location?.type || null,
      location_place_id: location?.placeId || null,
    })
    .select("id")
    .single();
  if (error) {
    await supabase.storage.from("stories").remove([path]);
    console.error("Couldn't create the story", error);
    throw new Error("Uploaded, but couldn't post your story. Try again.");
  }

  if (tags.length) {
    const { error: tagError } = await supabase
      .from("story_tags")
      .insert(tags.map((t) => ({ story_id: story.id, tagged_user_id: t.userId })));
    // The story itself is posted; a tag failure (e.g. someone blocked you meanwhile) shouldn't undo it.
    if (tagError) console.error(tagError);
    else authFetch(`/api/stories/${story.id}/tag-notifications`, { method: "POST" }).catch(console.error);
  }
  return story;
}

export async function deleteStory(story) {
  const { error } = await supabase.from("stories").delete().eq("id", story.id);
  if (error) throw error;
  // Best effort; the hourly cleanup sweeps any file left behind.
  const { error: removeError } = await supabase.storage.from("stories").remove([story.media_url]);
  if (removeError) console.error(removeError);
}

export async function markStoryViewed(myId, storyId) {
  const { error } = await supabase
    .from("story_views")
    .upsert({ story_id: storyId, viewer_id: myId }, { onConflict: "story_id,viewer_id", ignoreDuplicates: true });
  if (error) console.error(error);
}

export async function fetchViewCount(storyId) {
  const { count, error } = await supabase
    .from("story_views")
    .select("viewer_id", { count: "exact", head: true })
    .eq("story_id", storyId);
  if (error) throw error;
  return count ?? 0;
}

// Returns { ok: true } | { ok: false, alreadyReported?: true, error }.
export async function reportStory(myId, story, reason, note) {
  const { error } = await supabase.from("story_reports").insert({
    story_id: story.id,
    reporter_id: myId,
    reported_user_id: story.user_id,
    caption_snapshot: story.caption,
    reason,
    note: note || null,
  });
  if (!error) return { ok: true };
  if (error.code === "23505") return { ok: false, alreadyReported: true };
  console.error(error);
  return { ok: false, error: "Couldn't send the report. Try again." };
}

export async function blockUser(myId, userId) {
  const { error } = await supabase.from("user_blocks").insert({ blocker_id: myId, blocked_id: userId });
  if (error && error.code !== "23505") throw error;
}

export async function removeMyTag(myId, storyId) {
  const { error } = await supabase.from("story_tags").delete().eq("story_id", storyId).eq("tagged_user_id", myId);
  if (error) throw error;
}

export async function searchTaggableUsers(q) {
  const { data, error } = await supabase.rpc("search_story_taggable_users", { q });
  if (error) throw error;
  return data.map((p) => ({ userId: p.id, name: displayName(p), username: p.username }));
}

export async function searchPlaces(q, type) {
  const res = await authFetch(`/api/places?${new URLSearchParams({ q, type })}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Location search failed");
  return data;
}

export function timeAgo(iso) {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h`;
}
