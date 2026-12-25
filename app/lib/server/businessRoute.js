import { BusinessError, BusinessUnavailable } from "@/app/lib/server/businessStore";
import { BUSINESS_MIGRATION } from "@/app/lib/business";

// Shared answer for the partner routes. Until the migration has run: reads answer 200 with
// { available: false }, writes 503 with a message (the admin is told which file to run).
export async function businessAnswer(caller, fn, { write = false } = {}) {
  try {
    return Response.json({ available: true, ...(await fn()) });
  } catch (err) {
    if (err instanceof BusinessUnavailable) {
      return Response.json(
        {
          available: false,
          error: "Kairos partners are on the way. Try again soon.",
          ...(caller?.isAdmin ? { setup: `Run supabase/migrations/${BUSINESS_MIGRATION} in Supabase.` } : {}),
        },
        { status: write ? 503 : 200 }
      );
    }
    if (err instanceof BusinessError) return Response.json({ error: err.message }, { status: err.status });
    console.error("Partner request failed", err);
    return Response.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}

export const readJson = (request) => request.json().catch(() => ({})).then((b) => (b && typeof b === "object" ? b : {}));
