"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client-api";
import { addressText, findArea } from "@/lib/area-match";
import AddressMap from "./AddressMap";
import { areaCentre, metres, radiusOf } from "@/lib/area-geo";
import { useAuth, useCart } from "./Providers";

const AREA_KEY = "commerce.web.area";
const PINCODE_KEY = "commerce.web.pincode";

// Checkout, under the chosen address: the store's delivery areas for its
// pincode, the map with EVERY area drawn as a circle, and one line saying
// whether we deliver there.
//
// The address is delivered to when its pin is inside any of the circles —
// that area is picked for it automatically. An area whose place isn't known on
// the map counts when the address names it ("near Basthi"). Outside them all:
// "Sorry, we can't deliver to your location", and Place order stays locked.
// The area buttons only bring an area into view.
//
// The check follows the pin as it is moved, before it is saved: a spot inside
// an area asks for "Save location" first; one outside every area says so.
//
// Choosing the delivery area is required: the pin has to be inside the one
// chosen (a pin inside another area says which one to pick instead).
//
// Tells the page through onStatus:
//   "loading" | "ok" | "choose" | "mismatch" | "unsaved" | "outside" | "unserviceable".
export default function DeliveryAreaPicker({ address, onStatus, onSaved }) {
  const cart = useCart();
  const { refreshUser } = useAuth();
  const [info, setInfo] = useState(null); // serviceability answer for the pincode
  const [centres, setCentres] = useState({}); // name -> [lat, lng] | null (not on the map)
  const [focus, setFocus] = useState(""); // area brought into view
  const [located, setLocated] = useState(false); // pin came from "Use my location"
  const pincode = address?.pincode || "";
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;

  // The pincode's areas, and where each one is.
  useEffect(() => {
    if (!pincode) {
      setInfo(null);
      setCentres({});
      return undefined;
    }
    let live = true;
    setInfo(null);
    setCentres({});
    api
      .get("/storefront/serviceability", { pincode })
      .then(async (data) => {
        if (!live) return;
        setInfo(data || { serviceable: false });
        const areas = data?.serviceable ? data.areas || [] : [];
        const found = {};
        // One at a time: the map search asks for no more than one a second.
        for (const name of areas) {
          found[name] = await areaCentre(name, {
            pincode,
            city: address?.city,
            near: data.storePoint,
            points: data.areaPoints,
          });
          if (!live) return;
          setCentres({ ...found });
        }
      })
      .catch(() => live && setInfo({ serviceable: false, failed: true }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pincode, address?.id]);

  const areas = info?.serviceable ? info.areas || [] : [];
  const allLooked = areas.every((name) => name in centres);
  const coords = address?.location?.coordinates;
  const savedPin = Array.isArray(coords) && coords.length === 2 ? [coords[1], coords[0]] : null;
  // Where the pin is right now on the map — dragged there but maybe not saved yet.
  const [livePin, setLivePin] = useState(undefined);
  useEffect(() => {
    setLivePin(undefined);
    setLocated(false);
  }, [address?.id]);
  const pin = livePin === undefined ? savedPin : livePin;
  const unsaved =
    Boolean(pin) && (!savedPin || Math.abs(pin[0] - savedPin[0]) > 1e-6 || Math.abs(pin[1] - savedPin[1]) > 1e-6);

  // The area the pin is in (the nearest centre, where circles overlap)…
  const byPin = pin
    ? Object.entries(centres)
        .filter(([, c]) => Array.isArray(c))
        .map(([name, c]) => [name, metres(pin, c)])
        .filter(([name, d]) => d <= radiusOf(info, name))
        .sort((a, b) => a[1] - b[1])[0]?.[0] || ""
    : "";
  // The delivery area is a required choice. It is right when the pin is
  // inside it — or, for an area not on the map, when the address names it
  // (or there is no pin to go by).
  const chosen = areas.includes(focus) ? focus : "";
  const chosenCentre = chosen ? centres[chosen] : undefined; // undefined = still looking
  const chosenOk = Boolean(chosen) && (
    Array.isArray(chosenCentre)
      ? Boolean(pin) && metres(pin, chosenCentre) <= radiusOf(info, chosen)
      : chosenCentre === null && (!pin || findArea(addressText(address), [chosen]) === chosen || !byPin)
  );
  const area = chosenOk ? chosen : "";

  const status = !address
    ? "ok"
    : !info
      ? "loading"
      : info.failed
        ? "ok"
        : !info.serviceable
          ? "unserviceable"
          : !areas.length
            ? "ok"
            : !chosen
              ? located && allLooked && pin && !byPin
                ? "outside"
                : "choose"
              : chosenCentre === undefined
                ? "loading"
                : chosenOk
                  ? unsaved
                    ? "unsaved"
                    : "ok"
                  : byPin
                    ? "mismatch"
                    : !allLooked
                      ? "loading"
                      : "outside";

  useEffect(() => {
    statusRef.current?.(status);
  }, [status]);

  // An address whose area is already known is not asked again: the area
  // confirmed before (saved on it below), else the area its saved pin sits in.
  // Any other address starts with no area picked. The customer can still tap
  // another area to change it.
  const savedArea = areas.includes(address?.area) ? address.area : "";
  const savedPinArea = livePin === undefined && savedPin ? byPin : "";
  useEffect(() => {
    setFocus(savedArea || (allLooked ? savedPinArea : "") || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address?.id]);
  useEffect(() => {
    if (focus) return;
    if (savedArea) setFocus(savedArea);
    else if (allLooked && savedPinArea) setFocus(savedPinArea);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedArea, savedPinArea, allLooked, address?.id]);

  // "Use my location": the area whose radius (set in admin) holds the spot is
  // selected for the customer; outside them all, they are told at once.
  useEffect(() => {
    if (!located || !allLooked) return;
    setFocus(byPin || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located, allLooked, byPin]);

  // The area prices the order (delivery charge per area) and is saved on the
  // address, so the store and the app see the same one.
  useEffect(() => {
    if (!info?.serviceable || status === "loading" || status === "unsaved") return;
    const real = status === "ok" ? area : "";
    let before = "";
    try {
      before = localStorage.getItem(AREA_KEY) || "";
      localStorage.setItem(PINCODE_KEY, pincode);
      localStorage.setItem(AREA_KEY, real);
    } catch { /* ignore */ }
    if (real !== before) {
      window.dispatchEvent(new Event("commerce-area"));
      cart.refresh?.();
    }
    if (real && address && address.area !== real) {
      api.patch(`/auth/me/addresses/${address.id}`, { area: real }).then(() => refreshUser?.()).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, area, address?.id]);

  const circles = areas
    .filter((name) => Array.isArray(centres[name]))
    .map((name) => ({ name, center: centres[name], radius: radiusOf(info, name) }));

  return (
    <>
      {areas.length ? (
        <div className="co-areas" role="group" aria-label="Our delivery areas">
          <span className="co-areas-label">
            Select your delivery area<b className="req"> *</b>
          </span>
          {areas.map((name) => (
            <button
              key={name}
              type="button"
              className="pincode-area"
              title="Deliver to this area"
              aria-pressed={focus === name}
              onClick={() => setFocus(name)}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}

      <AddressMap
        address={address}
        onSaved={onSaved || refreshUser}
        areas={circles}
        focus={focus ? { name: focus } : null}
        onPinChange={setLivePin}
        onLocated={(here) => setLocated(Boolean(here))}
      />

      {status === "ok" && area ? (
        <p className="co-area-line good" role="status">✓ We deliver to {area}, {pincode}</p>
      ) : status === "unsaved" && located ? (
        <p className="co-area-line warn" role="status">
          ✓ Your location is in {area} — tap <strong>Save location</strong> to deliver here.
        </p>
      ) : status === "choose" ? (
        <p className="co-area-line warn" role="status">Select your delivery area above to place the order.</p>
      ) : status === "mismatch" ? (
        <p className="co-area-line warn" role="status">
          This spot is in {byPin}, not {chosen}. Select {byPin}, or move the pin into {chosen}.
        </p>
      ) : status === "unsaved" ? (
        <p className="co-area-line warn" role="status">
          ✓ This spot is in {area} — tap <strong>Save location</strong> to deliver here.
        </p>
      ) : status === "outside" && located ? (
        <p className="co-area-line bad" role="alert">
          Sorry, we&apos;re not delivering to your area yet — your current location is outside our delivery areas
          ({areas.join(", ")}). Choose another address, or move the pin into a green circle.
        </p>
      ) : status === "outside" ? (
        <p className="co-area-line bad" role="alert">
          Sorry, we can&apos;t deliver to your location — this spot is outside our delivery areas. Move the pin into
          a green circle, or choose another address.
        </p>
      ) : status === "unserviceable" ? (
        <p className="co-area-line bad" role="alert">
          Sorry, we can&apos;t deliver to your location — we don&apos;t deliver to {pincode} yet.
        </p>
      ) : null}
    </>
  );
}
