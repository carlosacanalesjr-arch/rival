import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { lockedResponse } from "@/app/lib/server/locks";
import { isLockedFor } from "@/app/lib/programsData";
import {
  getEnrolledCounts,
  getEnrollments,
  sanitizeEnrollment,
  saveablePrograms,
  saveEnrollment,
} from "@/app/lib/server/programEnrollmentStore";

export const dynamic = "force-dynamic";

// Real enrolled counts for every program, plus — for a signed-in caller — their own saved
// enrollment and progress per program.
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  const [counts, mine] = await Promise.all([getEnrolledCounts(), caller ? getEnrollments(caller.userId) : null]);
  return Response.json({ counts, mine });
}

// Save the caller's enrollment and progress for one program: { programId, enrollment }.
export async function PUT(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized("Sign in to save your progress");

  const body = (await request.json().catch(() => null)) || {};
  const program = saveablePrograms().find((p) => p.id === body.programId);
  if (!program || isLockedFor(program, caller.isAdmin)) {
    return Response.json({ error: "Program not found." }, { status: 404 });
  }
  const record = sanitizeEnrollment(program, body.enrollment);
  if (!record) return Response.json({ error: "That progress doesn't fit this program." }, { status: 400 });

  return lockedResponse(async () => Response.json(await saveEnrollment(caller.userId, program, record)));
}
