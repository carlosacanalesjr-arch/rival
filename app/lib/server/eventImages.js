// Server-only. The images for a shared event (app/lib/eventShare.js), drawn with next/og:
//   card   1200 × 630, the link preview in texts and DMs (Open Graph / Twitter)
//   story  1080 × 1920, for Instagram / Facebook Stories
// Both show the event's image (or the type's colors when it has none), its name, date and place,
// and the Kairos logo. Used by app/e/[id]/card and app/e/[id]/story.
import { ImageResponse } from "next/og";
import { eventTypeLabel } from "@/app/lib/eventTypes";

const RED = "#ef233c";
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

// The event's photo as a data URL (so a slow or missing image can't break the drawing), or null.
async function photoData(url) {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    if (!["image/jpeg", "image/png"].includes(type)) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_IMAGE_BYTES) return null;
    return `data:${type};base64,${Buffer.from(buf).toString("base64")}`;
  } catch {
    return null;
  }
}

function Logo({ size }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", color: "white", fontSize: size, fontWeight: 800, letterSpacing: size * 0.04 }}>
      KAIROS
      <span style={{ color: RED }}>.</span>
    </div>
  );
}

const clamp = (text, max) => (text && text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text || "");

function Background({ photo }) {
  return photo ? (
    // eslint-disable-next-line @next/next/no-img-element -- drawn into a PNG, not a page
    <img src={photo} alt="" style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", objectFit: "cover" }} />
  ) : (
    <div style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", display: "flex", backgroundImage: "linear-gradient(135deg, #1f2937 0%, #0b0b0f 55%, #5b0a14 100%)" }} />
  );
}

const shade = { position: "absolute", top: 0, left: 0, width: "100%", height: "100%", display: "flex", backgroundImage: "linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0.92) 100%)" };

function Chip({ text, size }) {
  return (
    <div style={{ display: "flex", alignSelf: "flex-start", background: RED, color: "white", fontSize: size, fontWeight: 700, padding: `${size * 0.3}px ${size * 0.8}px`, borderRadius: 999 }}>
      {text}
    </div>
  );
}

export async function eventCardImage(event) {
  const photo = await photoData(event.imageUrl);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "#0b0b0f", fontFamily: "sans-serif" }}>
        <Background photo={photo} />
        <div style={shade} />
        <div style={{ position: "absolute", top: 48, left: 56, right: 56, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Logo size={44} />
          <Chip text={event.official ? "Official event" : eventTypeLabel(event.type)} size={24} />
        </div>
        <div style={{ position: "absolute", left: 56, right: 56, bottom: 52, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", color: "white", fontSize: event.title.length > 40 ? 58 : 72, fontWeight: 800, lineHeight: 1.05 }}>{clamp(event.title, 80)}</div>
          <div style={{ display: "flex", marginTop: 20, color: "#f3f4f6", fontSize: 32, fontWeight: 600 }}>{clamp(event.when, 60)}</div>
          {event.location ? <div style={{ display: "flex", marginTop: 6, color: "#d1d5db", fontSize: 28 }}>{clamp(event.location, 70)}</div> : null}
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" } }
  );
}

export async function eventStoryImage(event, { download = false } = {}) {
  const photo = await photoData(event.imageUrl);
  const headers = { "Cache-Control": "public, max-age=3600, s-maxage=3600" };
  if (download) headers["Content-Disposition"] = `attachment; filename="kairos-event-story.png"`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0b0b0f", fontFamily: "sans-serif", padding: 72 }}>
        <div style={{ display: "flex", justifyContent: "center", marginTop: 40 }}>
          <Logo size={64} />
        </div>
        <div style={{ display: "flex", position: "relative", marginTop: 72, width: 936, height: 1180, borderRadius: 48, overflow: "hidden", border: "2px solid #27272a" }}>
          <Background photo={photo} />
          <div style={shade} />
          <div style={{ position: "absolute", top: 40, left: 40, display: "flex" }}>
            <Chip text={event.official ? "Official event" : eventTypeLabel(event.type)} size={30} />
          </div>
          <div style={{ position: "absolute", left: 48, right: 48, bottom: 56, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", color: "white", fontSize: event.title.length > 40 ? 76 : 92, fontWeight: 800, lineHeight: 1.05 }}>{clamp(event.title, 90)}</div>
            <div style={{ display: "flex", marginTop: 28, color: "#f3f4f6", fontSize: 42, fontWeight: 600 }}>{clamp(event.when, 50)}</div>
            {event.location ? <div style={{ display: "flex", marginTop: 10, color: "#d1d5db", fontSize: 38 }}>{clamp(event.location, 60)}</div> : null}
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "center", marginTop: 64, color: "#e5e7eb", fontSize: 40, fontWeight: 700 }}>Who&apos;s in? Find it on Kairos</div>
      </div>
    ),
    { width: 1080, height: 1920, headers }
  );
}
