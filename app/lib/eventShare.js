// Sharing Explore events (competitions, races, fitness events). No "use client": the server, the
// public preview page (/e/<id>) and the app share these.
//
// Only events members can see on Explore are shareable: business posts that are live ("active",
// the admin removes any that break the rules) and official events the admin approved. The public
// preview page shows just the name, date, location, image, short description and official link.

export const SHARE_METHODS = ["native", "copy", "email", "friend", "feed", "story"];
export const SHARE_METHOD_LABELS = {
  native: "Share sheet",
  copy: "Copied link",
  email: "Email",
  friend: "Sent to a friend",
  feed: "Posted to feed",
  story: "Story image",
};
export const EVENT_SHARES_MIGRATION = "20270112000000_event_sharing.sql";

// Explore ids: a business post's uuid, or "official-<uuid>". Device-only (old local) posts can't be
// shared: nobody else can open them.
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ID_RE = new RegExp(`^(official-)?${UUID}$`);
export const isShareableId = (id) => typeof id === "string" && ID_RE.test(id);
export const canShareEvent = (event) =>
  Boolean(event) &&
  isShareableId(event.id) &&
  !["removed", "pending", "rejected"].includes(event.status) && event.officialStatus !== "rejected" && event.officialStatus !== "pending";

export const eventPreviewPath = (id) => `/e/${id}`;
export const eventAppPath = (id) => `/explore/events/${id}`;

// Short description for previews (one or two sentences).
export function shortDescription(text, max = 220) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).replace(/[,.;:]$/, "")}…`;
}

// "mailto:" with the event's name, date and link.
export function emailHref({ title, when, location, url }) {
  const subject = `${title}${when ? ` · ${when}` : ""}`;
  const body = [title, when, location, "", url, "", "Shared from Kairos"].filter((l, i) => l || i === 3 || i === 5).join("\n");
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// The text that goes with the link in the native share sheet.
export const shareText = ({ title, when }) => `${title}${when ? ` · ${when}` : ""}`;
