import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import {
  SocialError,
  SocialUnavailable,
  addComment,
  adminRemove,
  answerFollower,
  block,
  blockedPeople,
  connections,
  deleteActivity,
  deleteComment,
  feed,
  follow,
  getSettings,
  recordActivity,
  saveSettings,
  searchPeople,
  suggestions,
  toggleFire,
  unblock,
  unfollow,
} from "@/app/lib/server/socialStore";
import { getProgram } from "@/app/lib/programsData";
import { SOCIAL_MIGRATION } from "@/app/lib/social";

export const dynamic = "force-dynamic";

// Friends (app/lib/server/socialStore.js). Signed-in members only.
//   GET                 the Home feed: { feed, connections, suggestions }
//   GET ?view=settings  privacy, what's shared, and the block list
//   GET ?q=name         people search
//   POST { action, ... } follow / unfollow / accept / decline / block / unblock / fire / comment /
//                        delete_comment / delete_activity / settings / workout
// Until the migration has run: 200 with { available: false } (writes: 503 with a message).
const unavailable = (caller, status = 200) =>
  Response.json(
    {
      available: false,
      error: "Friends are on the way.",
      ...(caller?.isAdmin ? { setup: `Run ${SOCIAL_MIGRATION} in Supabase to turn on the Friends feed.` } : {}),
    },
    { status },
  );

async function handle(caller, fn, status = 200) {
  try {
    return Response.json({ available: true, ...(await fn()) });
  } catch (err) {
    if (err instanceof SocialUnavailable) return unavailable(caller, status);
    if (err instanceof SocialError) return Response.json({ error: err.message }, { status: err.status });
    console.error("Friends request failed", err);
    return Response.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}

export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const url = new URL(request.url);
  const q = url.searchParams.get("q");
  if (q != null) return handle(caller, async () => ({ people: await searchPeople(caller.userId, q) }));
  if (url.searchParams.get("view") === "settings") {
    return handle(caller, async () => ({ settings: await getSettings(caller.userId), blocked: await blockedPeople(caller.userId) }));
  }
  return handle(caller, async () => {
    const [items, conn] = await Promise.all([feed(caller.userId), connections(caller.userId)]);
    const people = conn.following + conn.requested === 0 || items.length < 3 ? await suggestions(caller.userId) : [];
    return { feed: items, connections: conn, suggestions: people };
  });
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = (await request.json().catch(() => null)) || {};
  const me = caller.userId;
  const target = typeof body.userId === "string" ? body.userId : null;
  const activityId = typeof body.activityId === "string" ? body.activityId : null;
  const write = (fn) => handle(caller, fn, 503);
  switch (body.action) {
    case "follow":
      return write(async () => ({ relation: await follow(me, target) }));
    case "unfollow":
      return write(async () => ({ relation: await unfollow(me, target) }));
    case "accept":
    case "decline":
      return write(async () => {
        await answerFollower(me, target, body.action === "accept");
        return {};
      });
    case "block":
      return write(async () => {
        await block(me, target);
        return {};
      });
    case "unblock":
      return write(async () => {
        await unblock(me, target);
        return {};
      });
    case "fire":
      return write(async () => ({ fired: await toggleFire(me, activityId) }));
    case "comment":
      return write(async () => ({ id: await addComment(me, activityId, body.body) }));
    case "delete_comment":
      return write(async () => {
        await deleteComment(me, String(body.commentId || ""));
        return {};
      });
    case "delete_activity":
      return write(async () => {
        await deleteActivity(me, activityId);
        return {};
      });
    case "settings":
      return write(async () => ({ settings: await saveSettings(me, body.settings) }));
    case "admin_remove":
      // Admin > Reports: a reported post or comment, down for everyone.
      if (!caller.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
      return write(async () => {
        await adminRemove(body.kind, String(body.id || ""));
        return {};
      });
    case "workout": {
      // A program day checked off (TrainingFlow.js). Posted only if the program exists.
      const program = getProgram(String(body.programId || ""));
      const week = Number(body.week);
      const day = Number(body.day);
      if (!program || !Number.isInteger(week) || !Number.isInteger(day) || week < 1 || day < 1 || week > 60 || day > 14) {
        return Response.json({ error: "Unknown workout" }, { status: 400 });
      }
      await recordActivity(me, {
        kind: "workout",
        title: `Finished Week ${week} · Day ${day}`,
        detail: program.title,
        ref: `workout:${program.id}:${week}:${day}`,
      });
      return Response.json({ ok: true });
    }
    default:
      return Response.json({ error: "Unknown action" }, { status: 400 });
  }
}
