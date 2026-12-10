// Loads Leaflet (the map library) once, for every map on the site. The files
// are the site's own (public/vendor/leaflet), so the maps do not depend on an
// outside CDN; that is only the second try. The map tiles need no API key.
const SOURCES = ["/vendor/leaflet", "https://unpkg.com/leaflet@1.9.4/dist"];

let leafletLoading = null;

// Adds a <script> or <link> and waits for it.
function load(tag, attrs) {
  return new Promise((resolve, reject) => {
    const el = document.createElement(tag);
    Object.assign(el, attrs);
    el.onload = resolve;
    el.onerror = () => {
      el.remove();
      reject(new Error("Could not load the map"));
    };
    document.head.appendChild(el);
  });
}

async function loadFrom(base) {
  // Both, styles included: a map drawn before its styles arrive comes out blank.
  await Promise.all([
    load("link", { rel: "stylesheet", href: `${base}/leaflet.css` }),
    load("script", { src: `${base}/leaflet.js`, async: true }),
  ]);
  if (!window.L) throw new Error("Could not load the map");
  return window.L;
}

export function loadLeaflet() {
  if (typeof window === "undefined") return Promise.reject(new Error("No browser"));
  if (!leafletLoading) {
    leafletLoading = loadFrom(SOURCES[0])
      .catch(() => loadFrom(SOURCES[1]))
      .catch((err) => {
        leafletLoading = null; // the next map on the page tries again
        throw err;
      });
  }
  return leafletLoading;
}

const TILES = [
  ["https://tile.openstreetmap.org/{z}/{x}/{y}.png", "&copy; OpenStreetMap"],
  ["https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png", "&copy; OpenStreetMap &copy; CARTO"],
];

// Draws the streets on a map. If the first tile server refuses (it limits busy
// sites), the second takes over. Also keeps the map the size of its box: one
// opened inside a hidden or growing panel would otherwise stay grey.
export function addStreets(L, map) {
  let failures = 0;
  const layer = (i) =>
    L.tileLayer(TILES[i][0], {
      maxZoom: 19,
      attribution: TILES[i][1],
      // The tile server refuses requests that do not say which site they are for.
      referrerPolicy: "strict-origin-when-cross-origin",
    }).addTo(map);
  const first = layer(0);
  first.on("tileerror", () => {
    failures += 1;
    if (failures !== 3) return;
    first.remove();
    layer(1);
  });
  if (typeof ResizeObserver !== "undefined") {
    const watch = new ResizeObserver(() => map.invalidateSize());
    watch.observe(map.getContainer());
    map.on("unload", () => watch.disconnect());
  }
}
