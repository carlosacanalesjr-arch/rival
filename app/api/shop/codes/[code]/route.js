import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { businessCode, lookupCode, normalizeCode, RedeemError, markCodeUsed } from "@/app/lib/server/shopStore";

export const dynamic = "force-dynamic";

// Businesses check a member's code at checkout and mark it used. Only the business that owns the
// product (or the admin) can see or use a code.
async function load(request, params) {
  const caller = await getVerifiedUser(request);
  if (!caller) return { response: unauthorized() };
  const code = normalizeCode((await params).code);
  const record = code ? await lookupCode(code) : null;
  if (!record) return { response: Response.json({ error: "No code found." }, { status: 404 }) };
  if (record.businessId !== caller.userId && !caller.isAdmin) {
    // Same answer as a missing code, so codes can't be probed.
    return { response: Response.json({ error: "No code found." }, { status: 404 }) };
  }
  return { record };
}

export async function GET(request, { params }) {
  const { response, record } = await load(request, params);
  return response || Response.json({ code: businessCode(record) });
}

// Mark used. Body is ignored.
export async function POST(request, { params }) {
  const { response, record } = await load(request, params);
  if (response) return response;
  try {
    return Response.json({ code: businessCode(await markCodeUsed(record.code)) });
  } catch (err) {
    if (err instanceof RedeemError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
