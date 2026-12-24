import { publicEvent } from "@/app/lib/server/eventShareStore";
import { eventCardImage } from "@/app/lib/server/eventImages";

// The link-preview image of a shared event (Open Graph / Twitter), 1200 × 630. Public, like the
// preview page: it shows only the event's public fields.
export async function GET(request, { params }) {
  const { id } = await params;
  const event = await publicEvent(id);
  if (!event) return new Response("Not found", { status: 404 });
  return eventCardImage(event);
}
