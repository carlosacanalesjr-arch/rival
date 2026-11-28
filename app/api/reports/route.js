import { getRedis, REPORTS_KEY } from "@/app/lib/kv";
import { getVerifiedUser } from "@/app/lib/server/auth";

export const dynamic = "force-dynamic";

const VALID_KINDS = new Set(["event", "deal", "app_feedback"]);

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

// Open to anyone, signed in or not. The reporter's email is taken from their verified token when
// they're signed in — never from the request body, so a report can't be attributed to someone else.
export async function POST(request) {
  const body = await request.json();
  const { kind, itemId = null, itemLabel = null, reason = null, details = null, screenshotUrl = null } = body || {};
  const reporterEmail = (await getVerifiedUser(request))?.email ?? null;

  if (!VALID_KINDS.has(kind)) {
    return Response.json({ error: "Invalid kind" }, { status: 400 });
  }

  const report = {
    id: `rp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    itemId,
    itemLabel,
    reason,
    details,
    screenshotUrl,
    reporterEmail,
    reviewed: false,
    createdAt: new Date().toISOString(),
  };

  await getRedis().hset(REPORTS_KEY, { [report.id]: report });
  return Response.json(report, { status: 201 });
}
