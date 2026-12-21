import { getRedis, REPORTS_KEY } from "@/app/lib/kv";
import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";

export const dynamic = "force-dynamic";

// activity / comment / member: the Friends feed (Report on a post, a comment or a person).
const VALID_KINDS = new Set(["event", "deal", "app_feedback", "activity", "comment", "member"]);

// Reports are stored as a Redis hash (id -> report JSON) rather than one big array blob, so
// concurrent submissions (POST) never race on a read-modify-write of the whole list — each
// submission just sets its own field.
export async function GET(request) {
  if (!(await getVerifiedUser(request))?.isAdmin) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const reportsMap = (await getRedis().hgetall(REPORTS_KEY)) || {};
  return Response.json(Object.values(reportsMap));
}

// Signed-in members only. The reporter's email is taken from their verified token — never from the
// request body, so a report can't be attributed to someone else.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = await request.json().catch(() => null);
  const { kind, itemId = null, itemLabel = null, reason = null, details = null, screenshotUrl = null } = body || {};
  const reporterEmail = caller.email ?? null;

  if (!VALID_KINDS.has(kind)) {
    return Response.json({ error: "Invalid kind" }, { status: 400 });
  }

  const clip = (v, n) => (v == null ? null : String(v).slice(0, n));
  const report = {
    id: `rp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    itemId: clip(itemId, 200),
    itemLabel: clip(itemLabel, 500),
    reason: clip(reason, 200),
    details: clip(details, 4000),
    screenshotUrl,
    reporterEmail,
    reviewed: false,
    createdAt: new Date().toISOString(),
  };

  await getRedis().hset(REPORTS_KEY, { [report.id]: report });
  return Response.json(report, { status: 201 });
}
