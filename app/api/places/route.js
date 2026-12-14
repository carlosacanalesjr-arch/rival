import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";

export const dynamic = "force-dynamic";

// Location search for story locations and Explore event cities, backed by Photon (OpenStreetMap data, built for
// search-as-you-type, no API key). Proxied so the client gets one stable shape and the external
// service only ever sees the search text. place_id is the OSM element, e.g. "osm:N123".
const PHOTON_URL = "https://photon.komoot.io/api/";

const TYPE_TAGS = {
  gym: ["leisure:fitness_centre", "leisure:sports_centre", "amenity:gym"],
  park: ["leisure:park", "leisure:nature_reserve", "boundary:national_park"],
  city: ["place:city", "place:town", "place:village"],
};

export async function GET(request) {
  if (!(await getVerifiedUser(request))) return unauthorized();

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim().slice(0, 100);
  const type = searchParams.get("type");
  if (q.length < 2 || !TYPE_TAGS[type]) return Response.json([]);

  const url = new URL(PHOTON_URL);
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "8");
  url.searchParams.set("lang", "en");
  for (const tag of TYPE_TAGS[type]) url.searchParams.append("osm_tag", tag);

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "stories-location-search/1.0" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Photon ${res.status}`);
    const { features = [] } = await res.json();

    const seen = new Set();
    const places = [];
    for (const { properties: p, geometry } of features) {
      if (!p?.name || !p.osm_id) continue;
      const placeId = `osm:${p.osm_type || ""}${p.osm_id}`;
      if (seen.has(placeId)) continue;
      seen.add(placeId);
      const area = [type === "city" ? null : p.city, p.state, p.country].filter(Boolean);
      // [longitude, latitude] (GeoJSON); used by the Explore events distance filter.
      const [lng, lat] = Array.isArray(geometry?.coordinates) ? geometry.coordinates : [];
      places.push({
        placeId,
        name: p.name,
        type,
        detail: [...new Set(area)].join(", "),
        ...(Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {}),
      });
    }
    return Response.json(places);
  } catch (err) {
    console.error("Place search failed", err);
    return Response.json({ error: "Location search is unavailable right now" }, { status: 502 });
  }
}
