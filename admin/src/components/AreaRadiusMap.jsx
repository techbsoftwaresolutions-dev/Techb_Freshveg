import { useEffect, useRef, useState } from "react";

// A live preview of the delivery areas under Settings → Stores: every area is
// drawn as a circle of its Radius, and the circle follows the numbers as they
// are typed (500 m → 750 m grows it at once). The area picked in the chips
// above is highlighted and brought into view.
//
// An area with a Location is drawn there (solid circle). One without is
// looked up by name on OpenStreetMap — the same way the website finds it —
// and drawn dashed, with "Use this location" to copy that spot into its
// Location box (so what the admin sees is exactly what customers get).
// Leaflet + OpenStreetMap from the CDN, the same as the website's maps.

const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist";
const DEFAULT_RADIUS = 1500;
const HOSUR = [12.7409, 77.8253];

let loading = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-leaflet="1"]')) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = `${LEAFLET}/leaflet.css`;
      css.dataset.leaflet = "1";
      document.head.appendChild(css);
    }
    const script = document.createElement("script");
    script.src = `${LEAFLET}/leaflet.js`;
    script.async = true;
    script.onload = () => resolve(window.L);
    script.onerror = () => {
      loading = null;
      reject(new Error("Could not load the map"));
    };
    document.body.appendChild(script);
  });
  return loading;
}

// The website's name search (website/lib/area-geo.js), kept the same so the
// admin sees where the website will put an area that has no Location.
const found = new Map();
async function findByName(area, near) {
  if (found.has(area)) return found.get(area);
  const cacheKey = `hb.areaByName.${area}`;
  try {
    const hit = JSON.parse(localStorage.getItem(cacheKey) || "null");
    if (hit) {
      found.set(area, hit);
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
    return rows[0] ? [Number(Number(rows[0].lat).toFixed(6)), Number(Number(rows[0].lon).toFixed(6))] : null;
  };
  const plain = area.replace(/\bbus+\s*tand\b|\bbas+t?and\b/i, "Bus Stand");
  let point = null;
  try {
    for (const q of [...new Set([area, plain, `${plain}, Hosur`])]) {
      point = await ask(q);
      if (point) break;
    }
  } catch { /* offline */ }
  found.set(area, point);
  try { if (point) localStorage.setItem(cacheKey, JSON.stringify(point)); } catch { /* ignore */ }
  return point;
}

const hasPoint = (a) => Array.isArray(a.point) && a.point.length === 2;

export default function AreaRadiusMap({ areas = [], focus = "", near = null, onUseLocation = null }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [byName, setByName] = useState({}); // area -> [lat, lng] | null (not found)
  const [tick, setTick] = useState(0); // redraw (resize / zoom)

  useEffect(() => {
    let cancelled = false;
    loadLeaflet()
      .then((L) => {
        if (cancelled || !box.current || map.current) return;
        map.current = L.map(box.current, { scrollWheelZoom: false }).setView(HOSUR, 13);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "&copy; OpenStreetMap",
        }).addTo(map.current);
        layer.current = L.layerGroup().addTo(map.current);
        setReady(true);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (map.current) {
        map.current.remove();
        map.current = null;
        layer.current = null;
      }
    };
  }, []);

  // The map is built while its panel may still be opening: keep Leaflet in
  // step with the box's real size, or it fits the areas to the wrong size.
  const lastFit = useRef("");
  const lastKey = useRef("");
  useEffect(() => {
    if (!ready || !box.current || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => {
      map.current?.invalidateSize();
      lastFit.current = ""; // refit to the new size
      setTick((t) => t + 1);
    });
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [ready]);

  // Areas without a Location: find them by name, one at a time.
  const missingNames = areas.filter((a) => !hasPoint(a)).map((a) => a.area);
  const missingKey = missingNames.join("|");
  useEffect(() => {
    let live = true;
    (async () => {
      for (const name of missingNames) {
        if (name in byName) continue;
        const point = await findByName(name, near);
        if (!live) return;
        setByName((b) => ({ ...b, [name]: point }));
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey]);

  const drawn = areas
    .map((a) => (hasPoint(a) ? { ...a, how: "set" } : Array.isArray(byName[a.area]) ? { ...a, point: byName[a.area], how: "name" } : null))
    .filter(Boolean);
  const key = JSON.stringify(drawn.map((a) => [a.area, a.point, a.radius, a.how]));

  useEffect(() => {
    const L = window.L;
    if (!ready || !L || !layer.current || !map.current) return;
    map.current.invalidateSize();
    layer.current.clearLayers();
    let all = null;
    let focused = null;
    for (const a of drawn) {
      const on = a.area === focus;
      const r = a.radius || DEFAULT_RADIUS;
      const circle = L.circle(a.point, {
        radius: r,
        color: on ? "#1b5e20" : a.how === "name" ? "#ef6c00" : "#2e7d32",
        weight: on ? 3 : 1.5,
        dashArray: a.how === "name" ? "6 6" : null,
        fillColor: a.how === "name" ? "#ffb74d" : "#43a047",
        fillOpacity: on ? 0.22 : 0.1,
      }).addTo(layer.current);
      // The label sits on the circle's top edge, so circles whose centres are
      // close together do not hide each other's names.
      L.marker(a.point, { icon: L.divIcon({ className: "", iconSize: [0, 0] }), interactive: false, keyboard: false })
        .bindTooltip(`${a.area} · ${r} m${a.how === "name" ? " (by name)" : ""}`, {
          permanent: true,
          direction: "top",
          offset: [0, -Math.max(0, metresToPixels(map.current, a.point, r)) ],
          className: `area-radius-label${on ? " on" : ""}${a.how === "name" ? " guess" : ""}`,
        })
        .addTo(layer.current);
      const b = circle.getBounds();
      all = all ? all.extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast());
      if (on) focused = b;
    }
    // Refit when the areas or the highlighted one change, or when an edit
    // makes a circle outgrow the view — never just because the admin zoomed.
    const view = focused || all;
    const fitKey = `${focus}|${drawn.map((a) => a.area).join(",")}`;
    const edited = key !== lastKey.current;
    lastKey.current = key;
    if (view && (fitKey !== lastFit.current || (edited && !map.current.getBounds().contains(view)))) {
      map.current.fitBounds(view, { padding: [28, 28], maxZoom: 16 });
      lastFit.current = fitKey;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key, focus, tick]);

  // Labels follow the zoom (their offset is the circle's size on screen).
  useEffect(() => {
    if (!ready || !map.current) return undefined;
    const redraw = () => setTick((t) => t + 1);
    map.current.on("zoomend", redraw);
    return () => map.current?.off("zoomend", redraw);
  }, [ready]);

  const guessed = areas.filter((a) => !hasPoint(a));

  return (
    <div className="area-radius-map">
      <div className="area-radius-head">
        <strong>Delivery areas on the map</strong>
        <span className="faint">
          Change a Radius above and its circle resizes here. Customers inside a circle can order. Green = Location
          set · dashed orange = found by name only.
        </span>
      </div>
      {failed ? (
        <div className="area-radius-canvas failed">The map could not load.</div>
      ) : (
        <div ref={box} className="area-radius-canvas" aria-label="Map of the delivery areas" />
      )}
      {guessed.length ? (
        <ul className="area-radius-guess">
          {guessed.map((a) => {
            const p = byName[a.area];
            return (
              <li key={a.area}>
                <strong>{a.area}</strong>
                {p === undefined ? (
                  <span className="faint"> — looking it up by name…</span>
                ) : p ? (
                  <>
                    <span className="faint">
                      {" "}— no Location set; found by name at {p[0]}, {p[1]}.
                    </span>
                    {onUseLocation ? (
                      <button type="button" className="btn ghost sm" onClick={() => onUseLocation(a.area, p)}>
                        Use this location
                      </button>
                    ) : null}
                  </>
                ) : (
                  <span className="faint"> — not found by name. Paste its “lat, lng” from Google Maps into Location.</span>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

// How many screen pixels `m` metres is at this point and zoom.
function metresToPixels(map, point, m) {
  try {
    const L = window.L;
    const a = map.latLngToContainerPoint(point);
    const north = L.latLng(point[0] + m / 111320, point[1]);
    const b = map.latLngToContainerPoint(north);
    return Math.round(Math.abs(a.y - b.y));
  } catch {
    return 0;
  }
}
