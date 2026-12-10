import { LEAFLET_CSS, LEAFLET_JS } from "../lib/leafletAssets";

// The page inside TrackingMap's WebView. `window.show({ store, destination, rider })`
// places the pins; it is called again each time the rider moves.
const SCRIPT = `
var map = L.map("map", { scrollWheelZoom: false }).setView([12.7409, 77.8253], 13);
var pins = {}, line = null, framed = "";

var TILES = [
  "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png"
];
var failures = 0;
var streets = L.tileLayer(TILES[0], { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map);
streets.on("tileerror", function () {
  if (++failures !== 3) return;
  streets.remove();
  L.tileLayer(TILES[1], { maxZoom: 19, attribution: "&copy; OpenStreetMap &copy; CARTO" }).addTo(map);
});

var ICONS = {
  store: '<path d="M3 9.5 5 4h14l2 5.5"/><path d="M4 10v10h16V10"/><path d="M9 20v-6h6v6"/>',
  destination: '<path d="m3 11 9-7 9 7"/><path d="M5 10v10h14V10"/>',
  rider: '<circle cx="5.5" cy="17.5" r="3"/><circle cx="18.5" cy="17.5" r="3"/><path d="M15 6h2l3 11.5M5.5 17.5 9 10h6l3.5 7.5M9 10 7.5 6H5"/>'
};
function put(key, p) {
  if (!p) {
    if (pins[key]) { pins[key].remove(); delete pins[key]; }
    return null;
  }
  var at = [p.lat, p.lng];
  if (pins[key]) pins[key].setLatLng(at);
  else pins[key] = L.marker(at, {
    zIndexOffset: key === "rider" ? 1000 : 0,
    icon: L.divIcon({
      className: "", iconSize: [34, 34], iconAnchor: [17, 17],
      html: '<span class="pin ' + key + '"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[key] + '</svg></span>'
    })
  }).addTo(map);
  return at;
}
window.show = function (d) {
  var path = [put("store", d.store), put("rider", d.rider), put("destination", d.destination)].filter(Boolean);
  if (line) line.remove();
  line = path.length > 1 ? L.polyline(path, { color: "#547f1a", weight: 3, opacity: 0.8, dashArray: "6 8" }).addTo(map) : null;
  // Frame everything once, and again when the rider first appears.
  var key = path.length + (d.rider ? "r" : "");
  if (!path.length || key === framed) return;
  framed = key;
  if (path.length === 1) map.setView(path[0], 15);
  else map.fitBounds(path, { padding: [36, 36], maxZoom: 16 });
};
window.addEventListener("resize", function () { map.invalidateSize(); });
window.ReactNativeWebView && window.ReactNativeWebView.postMessage("ready");
`;

export const TRACKING_PAGE = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>${LEAFLET_CSS}
html,body,#map{height:100%;margin:0;background:#eef3ea}
.leaflet-control-attribution{font-size:9px}
.pin{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.3)}
.store{background:#2e7d32}.destination{background:#e65100}.rider{background:#1565c0}
</style></head><body><div id="map"></div><script>${LEAFLET_JS}</script><script>${SCRIPT}</script></body></html>`;
