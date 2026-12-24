// Server-only. Friends: follows, privacy, the activity feed, 🔥 reactions, comments and blocks
// (supabase/migrations/20270107000000_friends_feed_and_home_sports.sql). Everything goes through
// the service role, and every rule is applied here:
//   - privacy: "public" accounts are followed straight away; "friends" accounts approve each
//     follower (pending until then); "private" accounts share nothing with anyone.
//   - a follower sees an activity only if the follow is accepted, the account isn't private, and
//     the member shares that kind of activity (Settings > Friends & privacy). Turning a kind off
//     hides the ones already posted too.
//   - a block (either way) hides everything both ways and removes any follow between them.
// Until the migration has run (or without SUPABASE_SERVICE_ROLE_KEY) every read says
// `available: false` and every write is skipped, so nothing crashes.
import { serviceSupabase } from "@/app/lib/server/serviceSupabase";
import { avatarUrl } from "@/app/lib/avatar";
import { ACTIVITY_KINDS, DEFAULT_SOCIAL_SETTINGS, PRIVACY_LEVELS, shareKey } from "@/app/lib/social";

export class SocialUnavailable extends Error {}
const EVENT_KIND = "event";
export class SocialError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const MISSING = new Set(["42P01", "PGRST205", "PGRST204", "42703"]);
const isMissing = (error) => Boolean(error) && (MISSING.has(error.code) || /does not exist|schema cache/i.test(error.message || ""));

function db() {
  const client = serviceSupabase();
  if (!client) throw new SocialUnavailable("SUPABASE_SERVICE_ROLE_KEY isn't set");
  return client;
}

// Runs a query and throws SocialUnavailable when the tables aren't there yet.
async function run(query) {
  const { data, error } = await query;
  if (error) {
    if (isMissing(error)) throw new SocialUnavailable(error.message);
    throw error;
  }
  return data;
}

// --- activity -------------------------------------------------------------------------------

// Posts one activity to the member's feed. Best effort: never throws (a missing table, a
// duplicate `ref` or a network error just means nothing is posted).
export async function recordActivity(userId, { kind, title, detail = null, ref }) {
  if (!userId || !ACTIVITY_KINDS.includes(kind) || !title || !ref) return;
  try {
    const client = serviceSupabase();
    if (!client) return;
    const { error } = await client
      .from("activity_events")
      .upsert(
        { user_id: userId, kind, title: String(title).slice(0, 200), detail: detail ? String(detail).slice(0, 300) : null, ref: String(ref).slice(0, 200) },
        { onConflict: "user_id,ref", ignoreDuplicates: true }
      );
    if (error && !isMissing(error)) console.error("Couldn't post the activity", error);
  } catch (err) {
    console.error("Couldn't post the activity", err);
  }
}

// Takes a posted activity back off the feed (a run deleted, a result withdrawn). Best effort.
export async function removeActivity(userId, ref) {
  if (!userId || !ref) return;
  try {
    const client = serviceSupabase();
    if (!client) return;
    const { error } = await client.from("activity_events").delete().eq("user_id", userId).eq("ref", String(ref).slice(0, 200));
    if (error && !isMissing(error)) console.error("Couldn't remove the activity", error);
  } catch (err) {
    console.error("Couldn't remove the activity", err);
  }
}

// --- settings -------------------------------------------------------------------------------

function cleanSettings(row) {
  // A fresh share object: the defaults must never be changed by one member's settings.
  const s = { privacy: DEFAULT_SOCIAL_SETTINGS.privacy, share: { ...DEFAULT_SOCIAL_SETTINGS.share } };
  if (row) {
    if (PRIVACY_LEVELS.includes(row.privacy)) s.privacy = row.privacy;
    for (const kind of ACTIVITY_KINDS) if (typeof row[shareKey(kind)] === "boolean") s.share[kind] = row[shareKey(kind)];
  }
  return { privacy: s.privacy, share: { ...s.share } };
}

async function settingsFor(ids) {
  if (!ids.length) return {};
  const rows = await run(db().from("social_settings").select("*").in("user_id", ids));
  const byId = Object.fromEntries(rows.map((r) => [r.user_id, r]));
  return Object.fromEntries(ids.map((id) => [id, cleanSettings(byId[id])]));
}

export async function getSettings(userId) {
  return (await settingsFor([userId]))[userId];
}

export async function saveSettings(userId, patch) {
  const current = await getSettings(userId);
  const next = { privacy: PRIVACY_LEVELS.includes(patch?.privacy) ? patch.privacy : current.privacy, share: { ...current.share } };
  for (const kind of ACTIVITY_KINDS) if (typeof patch?.share?.[kind] === "boolean") next.share[kind] = patch.share[kind];
  const row = { user_id: userId, privacy: next.privacy, updated_at: new Date().toISOString() };
  for (const kind of ACTIVITY_KINDS) row[shareKey(kind)] = next.share[kind];
  await run(db().from("social_settings").upsert(row, { onConflict: "user_id" }));
  // Going public approves everyone waiting.
  if (next.privacy === "public") {
    await run(db().from("follows").update({ status: "accepted" }).eq("followee_id", userId).eq("status", "pending"));
  }
  return next;
}

// --- people ---------------------------------------------------------------------------------

async function profilesFor(ids) {
  const unique = [...new Set(ids)].filter(Boolean);
  if (!unique.length) return {};
  // Older databases may lack a column: fall back to fewer.
  let rows;
  for (const columns of ["id, full_name, username, avatar_path, home_gym, sport_interests", "id, full_name, username, home_gym", "id, full_name"]) {
    const { data, error } = await db().from("profiles").select(columns).in("id", unique);
    if (!error) {
      rows = data;
      break;
    }
    if (!isMissing(error)) throw error;
  }
  return Object.fromEntries((rows || []).map((p) => [p.id, publicPerson(p)]));
}

function publicPerson(p) {
  const name = p.full_name || (p.username ? `@${p.username}` : "Athlete");
  return {
    id: p.id,
    name,
    username: p.username || null,
    avatarUrl: avatarUrl(p.avatar_path),
    homeGym: p.home_gym || null,
    sports: Array.isArray(p.sport_interests) ? p.sport_interests.slice(0, 3) : [],
  };
}

// Ids blocked either way.
async function blockedWith(userId) {
  const rows = await run(db().from("user_blocks").select("blocker_id, blocked_id").or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`));
  return new Set(rows.map((r) => (r.blocker_id === userId ? r.blocked_id : r.blocker_id)));
}

async function followRows(userId) {
  const [out, inc] = await Promise.all([
    run(db().from("follows").select("followee_id, status").eq("follower_id", userId)),
    run(db().from("follows").select("follower_id, status, created_at").eq("followee_id", userId)),
  ]);
  return { out, inc };
}

// How `viewerId` relates to each of `ids`: "following" | "requested" | "none".
async function relationTo(viewerId, ids) {
  if (!ids.length) return {};
  const rows = await run(db().from("follows").select("followee_id, status").eq("follower_id", viewerId).in("followee_id", ids));
  const map = Object.fromEntries(rows.map((r) => [r.followee_id, r.status === "accepted" ? "following" : "requested"]));
  return Object.fromEntries(ids.map((id) => [id, map[id] || "none"]));
}

// People to follow: same home gym first, then the same sports. Leaves out the member, anyone
// they already follow or asked to, blocks either way and private accounts.
export async function suggestions(userId, limit = 6) {
  const me = (await profilesFor([userId]))[userId];
  const [{ out }, blocked] = await Promise.all([followRows(userId), blockedWith(userId)]);
  const skip = new Set([userId, ...out.map((r) => r.followee_id), ...blocked]);
  const found = [];
  const add = (rows, why) => {
    for (const p of rows || []) if (!skip.has(p.id) && !found.some((f) => f.person.id === p.id)) found.push({ person: publicPerson(p), why });
  };
  const columns = "id, full_name, username, avatar_path, home_gym, sport_interests";
  if (me?.homeGym) {
    const { data, error } = await db().from("profiles").select(columns).ilike("home_gym", me.homeGym).limit(30);
    if (error && !isMissing(error)) throw error;
    add(data, `Trains at ${me.homeGym}`);
  }
  if (me?.sports?.length && found.length < limit * 2) {
    const { data, error } = await db().from("profiles").select(columns).overlaps("sport_interests", me.sports).limit(40);
    if (error && !isMissing(error)) throw error;
    add(data, null);
  }
  const settings = await settingsFor(found.map((f) => f.person.id));
  return found
    .filter((f) => settings[f.person.id]?.privacy !== "private")
    .slice(0, limit)
    .map((f) => ({
      ...f.person,
      why: f.why || `Also into ${f.person.sports.find((s) => me.sports.includes(s)) || f.person.sports[0] || "training"}`,
      privacy: settings[f.person.id]?.privacy,
      relation: "none",
    }));
}

// Search by name or username (3+ characters), minus blocks.
export async function searchPeople(userId, q) {
  const term = String(q || "").trim().replace(/[%_,()]/g, "");
  if (term.length < 2) return [];
  const { data, error } = await db()
    .from("profiles")
    .select("id, full_name, username, avatar_path, home_gym, sport_interests")
    .or(`full_name.ilike.%${term}%,username.ilike.%${term}%`)
    .limit(15);
  if (error) {
    if (isMissing(error)) throw new SocialUnavailable(error.message);
    throw error;
  }
  const blocked = await blockedWith(userId);
  const people = (data || []).filter((p) => p.id !== userId && !blocked.has(p.id)).map(publicPerson);
  const [relations, settings] = await Promise.all([relationTo(userId, people.map((p) => p.id)), settingsFor(people.map((p) => p.id))]);
  return people.map((p) => ({ ...p, relation: relations[p.id], privacy: settings[p.id]?.privacy }));
}

// --- follows --------------------------------------------------------------------------------

export async function follow(userId, targetId) {
  if (!targetId || targetId === userId) throw new SocialError("You can't follow yourself.");
  if ((await blockedWith(userId)).has(targetId)) throw new SocialError("You can't follow this member.", 403);
  const exists = (await profilesFor([targetId]))[targetId];
  if (!exists) throw new SocialError("Member not found.", 404);
  const { privacy } = await getSettings(targetId);
  const status = privacy === "public" ? "accepted" : "pending";
  const current = await run(db().from("follows").select("status").eq("follower_id", userId).eq("followee_id", targetId));
  if (current.length) return current[0].status === "accepted" ? "following" : "requested";
  await run(db().from("follows").insert({ follower_id: userId, followee_id: targetId, status }));
  return status === "accepted" ? "following" : "requested";
}

export async function unfollow(userId, targetId) {
  await run(db().from("follows").delete().eq("follower_id", userId).eq("followee_id", targetId));
  return "none";
}

// The member answers a follow request, or removes a follower.
export async function answerFollower(userId, followerId, accept) {
  if (accept) {
    await run(db().from("follows").update({ status: "accepted" }).eq("follower_id", followerId).eq("followee_id", userId));
  } else {
    await run(db().from("follows").delete().eq("follower_id", followerId).eq("followee_id", userId));
  }
}

// --- blocks ---------------------------------------------------------------------------------

export async function block(userId, targetId) {
  if (!targetId || targetId === userId) throw new SocialError("You can't block yourself.");
  await run(db().from("user_blocks").upsert({ blocker_id: userId, blocked_id: targetId }, { onConflict: "blocker_id,blocked_id", ignoreDuplicates: true }));
  await run(db().from("follows").delete().eq("follower_id", userId).eq("followee_id", targetId));
  await run(db().from("follows").delete().eq("follower_id", targetId).eq("followee_id", userId));
}

export async function unblock(userId, targetId) {
  await run(db().from("user_blocks").delete().eq("blocker_id", userId).eq("blocked_id", targetId));
}

export async function blockedPeople(userId) {
  const rows = await run(db().from("user_blocks").select("blocked_id").eq("blocker_id", userId));
  const people = await profilesFor(rows.map((r) => r.blocked_id));
  return rows.map((r) => people[r.blocked_id] || { id: r.blocked_id, name: "Member" });
}

// --- feed -----------------------------------------------------------------------------------

// Whose activity `viewerId` can see right now, with the kinds each of them shares. The member's
// own activity is always included.
async function visibleAuthors(viewerId) {
  const [{ out }, blocked] = await Promise.all([followRows(viewerId), blockedWith(viewerId)]);
  const followed = out.filter((r) => r.status === "accepted" && !blocked.has(r.followee_id)).map((r) => r.followee_id);
  const settings = await settingsFor(followed);
  // Shared events ("Post to my feed") are posted on purpose, so they show to every follower the
  // member's privacy allows (no per-kind switch).
  const kinds = { [viewerId]: [...ACTIVITY_KINDS, EVENT_KIND] };
  for (const id of followed) {
    const s = settings[id];
    if (s.privacy === "private") continue;
    kinds[id] = [...ACTIVITY_KINDS.filter((k) => s.share[k]), EVENT_KIND];
  }
  return { kinds, blocked };
}

function canSee(kinds, activity) {
  return Boolean(kinds[activity.user_id]?.includes(activity.kind));
}

export async function feed(viewerId, { limit = 30 } = {}) {
  const { kinds, blocked } = await visibleAuthors(viewerId);
  const authors = Object.keys(kinds);
  const rows = (await run(db().from("activity_events").select("*").in("user_id", authors).order("created_at", { ascending: false }).limit(limit * 2)))
    .filter((a) => canSee(kinds, a))
    .slice(0, limit);
  const ids = rows.map((a) => a.id);
  const [reactions, comments] = ids.length
    ? await Promise.all([
        run(db().from("activity_reactions").select("activity_id, user_id").in("activity_id", ids)),
        run(db().from("activity_comments").select("*").in("activity_id", ids).order("created_at", { ascending: true })),
      ])
    : [[], []];
  const visibleComments = comments.filter((c) => !blocked.has(c.user_id));
  const people = await profilesFor([...rows.map((a) => a.user_id), ...visibleComments.map((c) => c.user_id)]);
  return rows.map((a) => {
    const fires = reactions.filter((r) => r.activity_id === a.id && !blocked.has(r.user_id));
    return {
      id: a.id,
      kind: a.kind,
      title: a.title,
      detail: a.detail,
      createdAt: a.created_at,
      mine: a.user_id === viewerId,
      author: people[a.user_id] || { id: a.user_id, name: "Athlete" },
      // An Olympic Weightlifting PR with a video (liftStore.js): it can be watched and disputed.
      // A shared Explore event ("Post to my feed"): links to the event in the app.
      ...(a.kind === EVENT_KIND && typeof a.ref === "string" && a.ref.startsWith("event:") ? { event: { id: a.ref.split(":")[1] } } : {}),
      ...(typeof a.ref === "string" && a.ref.startsWith("liftpr:")
        ? { liftPr: { challengeId: a.ref.split(":")[1], logId: a.ref.split(":")[2], userId: a.user_id } }
        : {}),
      fires: fires.length,
      fired: fires.some((r) => r.user_id === viewerId),
      comments: visibleComments
        .filter((c) => c.activity_id === a.id)
        .slice(-20)
        .map((c) => ({ id: c.id, body: c.body, createdAt: c.created_at, mine: c.user_id === viewerId, author: people[c.user_id] || { id: c.user_id, name: "Athlete" } })),
    };
  });
}

async function visibleActivity(viewerId, activityId) {
  const rows = await run(db().from("activity_events").select("*").eq("id", activityId));
  const activity = rows[0];
  if (!activity) throw new SocialError("That post is gone.", 404);
  const { kinds } = await visibleAuthors(viewerId);
  if (!canSee(kinds, activity)) throw new SocialError("You can't see that post.", 403);
  return activity;
}

export async function toggleFire(viewerId, activityId) {
  await visibleActivity(viewerId, activityId);
  const existing = await run(db().from("activity_reactions").select("user_id").eq("activity_id", activityId).eq("user_id", viewerId));
  if (existing.length) {
    await run(db().from("activity_reactions").delete().eq("activity_id", activityId).eq("user_id", viewerId));
    return false;
  }
  await run(db().from("activity_reactions").insert({ activity_id: activityId, user_id: viewerId }));
  return true;
}

export async function addComment(viewerId, activityId, body) {
  const text = String(body || "").trim().slice(0, 500);
  if (!text) throw new SocialError("Write something first.");
  await visibleActivity(viewerId, activityId);
  const rows = await run(db().from("activity_comments").insert({ activity_id: activityId, user_id: viewerId, body: text }).select("id"));
  return rows[0]?.id;
}

// Your own comment, or any comment on your own post.
export async function deleteComment(viewerId, commentId) {
  const rows = await run(db().from("activity_comments").select("id, user_id, activity_id").eq("id", commentId));
  const comment = rows[0];
  if (!comment) return;
  if (comment.user_id !== viewerId) {
    const owner = await run(db().from("activity_events").select("user_id").eq("id", comment.activity_id));
    if (owner[0]?.user_id !== viewerId) throw new SocialError("You can't delete that comment.", 403);
  }
  await run(db().from("activity_comments").delete().eq("id", commentId));
}

export async function deleteActivity(viewerId, activityId) {
  await run(db().from("activity_events").delete().eq("id", activityId).eq("user_id", viewerId));
}

// Admin moderation (Admin > Reports): takes a reported post or comment down for everyone.
export async function adminRemove(kind, id) {
  if (kind === "activity") await run(db().from("activity_events").delete().eq("id", id));
  else if (kind === "comment") await run(db().from("activity_comments").delete().eq("id", id));
  else throw new SocialError("Unknown item.");
}

// Follow requests waiting for the member, and their follower / following counts.
export async function connections(userId) {
  const { out, inc } = await followRows(userId);
  const pending = inc.filter((r) => r.status === "pending");
  const people = await profilesFor(pending.map((r) => r.follower_id));
  return {
    requests: pending.map((r) => people[r.follower_id] || { id: r.follower_id, name: "Athlete" }),
    followers: inc.filter((r) => r.status === "accepted").length,
    following: out.filter((r) => r.status === "accepted").length,
    requested: out.filter((r) => r.status === "pending").length,
  };
}

// --- sharing events (app/lib/eventShare.js) -------------------------------------------------

// The people a member can send an event to: everyone they follow (accepted), minus blocks either
// way, A–Z.
export async function shareRecipients(userId) {
  const [{ out }, blocked] = await Promise.all([followRows(userId), blockedWith(userId)]);
  const ids = out.filter((r) => r.status === "accepted" && !blocked.has(r.followee_id)).map((r) => r.followee_id);
  const people = await profilesFor(ids);
  return ids
    .map((id) => people[id])
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Checks `toIds` against shareRecipients: returns the ids that may receive it.
export async function allowedRecipients(userId, toIds) {
  const wanted = [...new Set((Array.isArray(toIds) ? toIds : []).filter((x) => typeof x === "string"))];
  if (!wanted.length) throw new SocialError("Pick someone to send it to.");
  if (wanted.length > 20) throw new SocialError("Send it to 20 people at most at once.");
  const allowed = new Set((await shareRecipients(userId)).map((p) => p.id));
  const ok = wanted.filter((id) => allowed.has(id));
  if (!ok.length) throw new SocialError("You can only send events to people you follow.", 403);
  return ok;
}

export async function senderName(userId) {
  return (await profilesFor([userId]))[userId]?.name || "A friend";
}

// "Post to my feed": a feed post linking to the event, with an optional note. Followers see it
// unless the member's account is private (then only they do). Throws SocialUnavailable until
// 20270112000000_event_sharing.sql adds the "event" kind.
export async function postEventToFeed(userId, event, note) {
  const text = String(note || "").trim().slice(0, 300);
  const { error } = await db()
    .from("activity_events")
    .insert({ user_id: userId, kind: EVENT_KIND, title: `Shared an event: ${event.title}`.slice(0, 200), detail: text || null, ref: `event:${event.id}:${Date.now()}` });
  if (error) {
    if (error.code === "23514" || isMissing(error)) throw new SocialUnavailable(error.message);
    throw error;
  }
  const { privacy } = await getSettings(userId);
  return { privacy };
}
