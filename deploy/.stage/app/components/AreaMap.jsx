"use client";

import { useEffect, useRef, useState } from "react";
import { loadLeaflet, OSM_TILES } from "@/lib/leaflet";
import { HOSUR } from "@/lib/area-geo";

// The address form's big map: every delivery area of the pincode marked by
// name, the chosen one outlined (anywhere inside is delivered to), and the
// delivery pin — drag it, or tap the map, to put it on the door.
//
//   centres  { "Basthi": [lat, lng], … }   (areas whose place is known)
//   selected "Basthi" | ""
//   pin      [lat, lng] | null
//   onPin    ([lat, lng]) => void
function pinIcon(L) {
  return L.divIcon({
    className: "amap-pin-wrap",
    html: '<span class="amap-pin"><i></i></span>',
    iconSize: [30, 40],
    iconAnchor: [15, 38],
  });
}

function dotIcon(L, on) {
  return L.divIcon({
    className: "area-dot-wrap",
    html: `<span class="area-dot${on ? " on" : ""}"></span>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}

//   radii    { "Municipality": 450, … }  (metres; others use `radius`)
export default function AreaMap({ centres = {}, selected = "", radius = 1500, radii = {}, pin = null, onPin }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null); // area dots, labels and the outline
  const marker = useRef(null);
  const onPinRef = useRef(onPin);
  onPinRef.current = onPin;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadLeaflet()
      .then((L) => {
        if (cancelled || !box.current || map.current) return;
        map.current = L.map(box.current, { zoomControl: true, scrollWheelZoom: false }).setView(HOSUR, 13);
        L.tileLayer(OSM_TILES, { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map.current);
        layer.current = L.layerGroup().addTo(map.current);
        map.current.on("click", (e) => onPinRef.current?.([e.latlng.lat, e.latlng.lng]));
        setReady(true);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (map.current) {
        map.current.remove();
        map.current = null;
        layer.current = null;
        marker.current = null;
      }
    };
  }, []);

  // Areas and the chosen one's outline; fit the view to what matters.
  const centresKey = JSON.stringify(centres);
  useEffect(() => {
    const L = window.L;
    if (!ready || !L || !layer.current) return;
    layer.current.clearLayers();
    // An area chosen: only that one, outlined. None yet: every area as a
    // labelled dot (no circles), to help pick.
    const shown = Object.entries(centres).filter(
      ([name, c]) => Array.isArray(c) && (!Array.isArray(centres[selected]) || name === selected)
    );
    let view = null;
    for (const [name, c] of shown) {
      const on = name === selected;
      L.marker(c, { icon: dotIcon(L, on), interactive: false, keyboard: false })
        .bindTooltip(name, { permanent: true, direction: "top", offset: [0, -6], className: `area-map-label${on ? " on" : ""}` })
        .addTo(layer.current);
      if (on) {
        const ring = L.circle(c, {
          radius: radii[name] || radius,
          color: "#2f6b1a",
          weight: 2.5,
          fillColor: "#6c961e",
          fillOpacity: 0.18,
          interactive: false,
        }).addTo(layer.current);
        const b = ring.getBounds();
        view = L.latLngBounds(b.getSouthWest(), b.getNorthEast());
      } else {
        view = view ? view.extend(c) : L.latLngBounds(c, c);
      }
    }
    if (view && !Array.isArray(centres[selected])) view = view.pad(0.2);
    if (view) {
      if (pin) view.extend(pin);
      map.current.fitBounds(view, { padding: [24, 24], maxZoom: 16 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, centresKey, selected, radius, JSON.stringify(radii)]);

  // The delivery pin.
  useEffect(() => {
    const L = window.L;
    if (!ready || !L || !map.current) return;
    if (!pin) {
      if (marker.current) {
        marker.current.remove();
        marker.current = null;
      }
      return;
    }
    if (!marker.current) {
      marker.current = L.marker(pin, { draggable: true, icon: pinIcon(L), autoPan: true, zIndexOffset: 1000 }).addTo(map.current);
      marker.current.on("dragend", () => {
        const p = marker.current.getLatLng();
        onPinRef.current?.([p.lat, p.lng]);
      });
    } else {
      marker.current.setLatLng(pin);
    }
    if (!map.current.getBounds().contains(pin)) map.current.panTo(pin);
  }, [ready, pin?.[0], pin?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <div className="area-map failed">The map could not load. Check your connection and try again.</div>;
  return (
    <div className="area-map">
      <div ref={box} className="area-map-canvas" aria-label="Map of the delivery areas" />
      {!selected ? <span className="amap-hint">Select your area to see it on the map</span> : null}
    </div>
  );
}
