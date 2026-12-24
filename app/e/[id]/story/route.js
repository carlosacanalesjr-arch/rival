import { publicEvent } from "@/app/lib/server/eventShareStore";
import { eventStoryImage } from "@/app/lib/server/eventImages";

// A 9:16 image of the event for Instagram / Facebook Stories (1080 × 1920). ?download=1 saves it
// as a file. Public, like the preview page: it shows only the event's public fields.
export async function GET(request, { params }) {
  const { id } = await params;
  const event = await publicEvent(id);
  if (!event) return new Response("Not found", { status: 404 });
  return eventStoryImage(event, { download: new URL(request.url).searchParams.get("download") === "1" });
}
