// Where the store's delivery areas are on the map — shared by checkout and
// the address form.

export const HOSUR = [12.7409, 77.8253];
// How far from an area's centre still counts as that area (metres).
export const AREA_RADIUS_M = 1500;

// An area's centre: the location the admin set for it (Settings → Stores →
// area "Location", sent as `areaPoints`), else an OpenStreetMap search for its
// name kept to ~10 km around the store (so "Teachers Colony" never lands in
// Bengaluru). Searched once and remembered in this browser. null = not found.
const centres = new Map();

export async function areaCentre(area, { pincode = "", city = "", near = null, points = null } = {}) {
  const set = points?.[area];
  if (Array.isArray(set) && set.length === 2) return set;

  const key = `${area}|${pincode}`;
  if (centres.has(key)) return centres.get(key);
  const cacheKey = `commerce.web.areaCentre.${key}`;
  try {
    const hit = JSON.parse(localStorage.getItem(cacheKey) || "null");
    if (hit) {
      centres.set(key, hit);
      return hit;
    }
  } catch { /* ignore */ }

  const [lat, lng] = near || HOSUR;
  const box = [lng - 0.1, lat + 0.1, lng + 0.1, lat - 0.1].join(",");
  const ask = async (q) => {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&bounded=1&viewbox=${box}&q=${encodeURIComponent(q)}`,
      { headers: { Accept: "application/json" } }
    );
    const rows = r.ok ? await r.json() : [];
    return rows[0] ? [Number(rows[0].lat), Number(rows[0].lon)] : null;
  };
  // Local spellings to what the map calls them: "Bastand" -> "Bus Stand".
  const plain = area.replace(/\bbus+\s*tand\b|\bbas+t?and\b/i, "Bus Stand");
  const tries = [...new Set([area, plain, `${plain}, ${city || "Hosur"}`])];
  let found = null;
  try {
    for (const q of tries) {
      found = await ask(q);
      if (found) break;
    }
  } catch { /* offline: no centre */ }
  centres.set(key, found);
  try { if (found) localStorage.setItem(cacheKey, JSON.stringify(found)); } catch { /* ignore */ }
  return found;
}

// How far an area reaches: the radius the admin set for it (`areaRadius`), else the default.
export const radiusOf = (info, area) => {
  const r = Number(info?.areaRadius?.[area]);
  return Number.isFinite(r) && r > 0 ? r : AREA_RADIUS_M;
};

// Straight-line distance in metres between two [lat, lng] points.
export function metres(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
