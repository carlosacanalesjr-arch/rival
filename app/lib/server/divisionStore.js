// Server-only. A member's leaderboard division (app/lib/leaderboardDivisions.js): gender and age
// group, read from their profile as them. Never blocks anything: with no gender set, or before the
// migration is run, they're in Overall only.
import { isMissingColumnError } from "@/app/lib/notificationPrefs";
import { isMissingTable } from "@/app/lib/server/customChallengeStore";
import { ageGroupFor } from "@/app/lib/leaderboardDivisions";

// The member's gender and birth year (birth year never leaves the server).
export async function readProfileDivision(supabase, userId) {
  try {
    const [profile, birth] = await Promise.all([
      supabase.from("profiles").select("sex").eq("id", userId).maybeSingle(),
      supabase.from("member_birth_years").select("birth_year").eq("user_id", userId).maybeSingle(),
    ]);
    if (profile.error && !isMissingColumnError(profile.error)) console.error("Couldn't read a member's gender", profile.error);
    if (birth.error && !isMissingTable(birth.error) && birth.error.code !== "PGRST204") {
      console.error("Couldn't read a member's birth year", birth.error);
    }
    const sex = profile.data?.sex === "male" || profile.data?.sex === "female" ? profile.data.sex : null;
    return { sex, birthYear: birth.error ? null : birth.data?.birth_year ?? null };
  } catch (err) {
    console.error("Couldn't read a member's division", err);
    return { sex: null, birthYear: null };
  }
}

// What's stored with a participation: { sex, ageGroup } for the challenge's year, or null.
export function divisionFor(profile, year) {
  const ageGroup = ageGroupFor(profile?.birthYear, year);
  if (!profile?.sex && !ageGroup) return null;
  return { sex: profile?.sex || null, ageGroup };
}
