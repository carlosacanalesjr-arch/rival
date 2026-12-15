import { getUserSupabase, getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { awardProgramWeek } from "@/app/lib/server/shopStore";
import { lockedResponse } from "@/app/lib/server/locks";
import { programs, isLockedFor } from "@/app/lib/programsData";

export const dynamic = "force-dynamic";

const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// A Coming Soon program unlocked with a program access code (false until the codes migration is
// run).
async function hasProgramCode(request, category) {
  const { data, error } = await getUserSupabase(request).rpc("has_program_access_code", { p_program: category });
  return !error && data === true;
}

// The app calls this when a member finishes a program week: { programId, week, name, initials }.
// Each week (+1) and each whole program (+5) pays out once per account.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized("Sign in to earn points");

  const body = (await request.json().catch(() => null)) || {};
  const program = programs.find((p) => p.id === body.programId && p.kind !== "pilates");
  if (!program || !program.duration || (isLockedFor(program, caller.isAdmin) && !(await hasProgramCode(request, program.category)))) {
    return Response.json({ error: "Program not found." }, { status: 404 });
  }
  const week = Number(body.week);
  if (!Number.isInteger(week) || week < 1 || week > program.duration) {
    return Response.json({ error: "That week isn't part of this program." }, { status: 400 });
  }

  return lockedResponse(async () =>
    Response.json(
      await awardProgramWeek(caller.userId, {
        program,
        week,
        name: clean(body.name, 60),
        initials: clean(body.initials, 3).toUpperCase(),
      })
    )
  );
}
