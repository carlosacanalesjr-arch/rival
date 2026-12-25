import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { advertiserItems, deleteAdvertiserItem, saveAd, saveDeal } from "@/app/lib/server/businessStore";
import { businessAnswer, readJson } from "@/app/lib/server/businessRoute";

export const dynamic = "force-dynamic";

// Advertiser: ad banners (home screen) and Explore deals. Every new or changed one waits for the
// admin's approval.
//   GET                                   { ads, deals }
//   POST { kind: "ad" | "deal", id?, ... } submit or change one
//   DELETE { kind, id }                   take one down
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  return businessAnswer(caller, () => advertiserItems(caller.userId));
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = await readJson(request);
  return businessAnswer(
    caller,
    async () => (body.kind === "ad" ? { ad: await saveAd(caller.userId, body.id || null, body) } : { deal: await saveDeal(caller.userId, body.id || null, body) }),
    { write: true }
  );
}

export async function DELETE(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = await readJson(request);
  return businessAnswer(caller, async () => {
    await deleteAdvertiserItem(caller.userId, body.kind === "ad" ? "ad" : "deal", body.id);
    return { ok: true };
  }, { write: true });
}
