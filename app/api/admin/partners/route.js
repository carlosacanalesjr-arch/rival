import { getVerifiedUser } from "@/app/lib/server/auth";
import {
  BusinessError,
  adminOverview,
  reviewApplication,
  reviewItem,
  savePlans,
  setFeature,
  setSuggestionStatus,
} from "@/app/lib/server/businessStore";
import { businessAnswer, readJson } from "@/app/lib/server/businessRoute";

export const dynamic = "force-dynamic";

// Admin > Partners. Admin (trainer) accounts only.
//   GET  { applications, partners, queue: { events, ads, deals }, suggestions, plans }
//   POST { action: "application", id, decision: approved|denied, note, features: { event_host: { on, endsOn }, advertiser } }
//        { action: "feature", userId, feature, on, endsOn }
//        { action: "review", kind: event|ad|deal, id, decision: approved|rejected, note }
//        { action: "suggestion", id, status: new|added|dismissed }
//        { action: "plans", plans: [...] }
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  return businessAnswer(caller, () => adminOverview());
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const b = await readJson(request);
  return businessAnswer(
    caller,
    async () => {
      switch (b.action) {
        case "application":
          return reviewApplication(b.id, b);
        case "feature":
          return { features: await setFeature(b.userId, b.feature, { on: b.on, endsOn: b.endsOn }) };
        case "review":
          return reviewItem(b.kind, b.id, b);
        case "suggestion":
          return setSuggestionStatus(b.id, b.status);
        case "plans":
          return { plans: await savePlans(b.plans) };
        default:
          throw new BusinessError("Unknown action.");
      }
    },
    { write: true }
  );
}
