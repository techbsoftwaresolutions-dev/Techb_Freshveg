"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "@/components/Providers";
import AreaMap from "@/components/AreaMap";
import { api } from "@/lib/client-api";
import { addressText, findArea } from "@/lib/area-match";
import { areaCentre, metres, radiusOf } from "@/lib/area-geo";

const LABELS = ["Home", "Work", "Other"];

// Pulls an address out of OpenStreetMap's reverse-geocoding answer. Only what
// it reliably knows is filled in; the rest is left for the customer to type.
async function lookupAddress(latitude, longitude) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${latitude}&lon=${longitude}`;
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("lookup failed");
  const data = await response.json();
  const a = data.address || {};
  return {
    pincode: String(a.postcode || "").replace(/\D/g, "").slice(0, 6),
    city: a.city || a.town || a.village || a.municipality || a.state_district || a.county || "",
    line1: [a.house_number, a.road].filter(Boolean).join(", "),
    line2: [a.neighbourhood || a.suburb, a.city_district].filter(Boolean).join(", "),
    landmark: "",
  };
}

const readLocal = (key) => {
  try { return localStorage.getItem(key) || ""; } catch { return ""; }
};

// Add or edit a delivery address. Used by checkout and by the account page.
//
//   left:  who it is for, the pincode, and the delivery area (a dropdown of
//          the store's areas for that pincode)
//   right: the map — the areas marked, the chosen one outlined, and the pin
//   below: the address itself, which opens only once the area is chosen and
//          the pin is inside it. Outside every area: "Sorry, we can't deliver
//          to your location", and nothing to fill in or save.
export default function AddressForm({ address, onSaved, onCancel }) {
  const { user } = useAuth();
  const uid = useId();
  const id = (name) => `${uid}-${name}`;

  const [form, setForm] = useState(
    address
      ? {
          label: address.label || "Home",
          contactName: address.contactName || "",
          contactPhone: (address.contactPhone || "").replace(/\D/g, "").slice(-10),
          line1: address.line1 || "",
          line2: address.line2 || "",
          landmark: address.landmark || "",
          city: address.city || "",
          pincode: address.pincode || "",
          isDefault: Boolean(address.isDefault),
        }
      : {
          label: "Home",
          contactName: user?.name || "",
          contactPhone: (user?.phone || "").replace(/\D/g, "").slice(-10),
          line1: "",
          line2: "",
          landmark: "",
          city: "Hosur",
          pincode: "",
          isDefault: false,
        }
  );
  const saved = address?.location?.coordinates;
  const [pin, setPin] = useState(Array.isArray(saved) && saved.length === 2 ? [saved[1], saved[0]] : null);
  const [area, setArea] = useState("");
  const [locating, setLocating] = useState(false);
  const [located, setLocated] = useState(false); // the pin came from "Use my current location"
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const digits = (key, max) => (event) =>
    setForm((f) => ({ ...f, [key]: event.target.value.replace(/\D/g, "").slice(0, max) }));

  // A new address starts on the pincode the shopper already gave us.
  useEffect(() => {
    if (address || form.pincode) return;
    const pin6 = readLocal("commerce.web.pincode");
    if (/^\d{6}$/.test(pin6)) setForm((f) => ({ ...f, pincode: pin6 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The pincode's delivery areas (and where each one is on the map).
  const [pinInfo, setPinInfo] = useState(null); // null = not checked
  const [centres, setCentres] = useState({}); // name -> [lat, lng] | null (not found)
  useEffect(() => {
    const code = form.pincode;
    if (code.length !== 6) {
      setPinInfo(null);
      setCentres({});
      return undefined;
    }
    let live = true;
    setPinInfo({ checking: true });
    api
      .get("/storefront/serviceability", { pincode: code })
      .then(async (data) => {
        if (!live) return;
        setPinInfo(data || { serviceable: false });
        const areas = data?.serviceable ? data.areas || [] : [];
        // Which area to start on: the one saved, the one the address names,
        // or the one picked in Check delivery.
        setArea((current) => {
          if (areas.includes(current)) return current;
          if (areas.includes(address?.area)) return address.area;
          const fromText = address ? findArea(addressText(address), areas) : "";
          if (fromText) return fromText;
          const picked = readLocal("commerce.web.area");
          return areas.includes(picked) ? picked : areas.length === 1 ? areas[0] : "";
        });
        // One at a time: the map search asks for no more than one a second.
        const found = {};
        for (const name of areas) {
          found[name] = await areaCentre(name, {
            pincode: code,
            city: form.city,
            near: data.storePoint,
            points: data.areaPoints,
          });
          if (!live) return;
          setCentres({ ...found });
        }
      })
      .catch(() => live && setPinInfo({ failed: true }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.pincode]);

  const areas = pinInfo?.serviceable ? pinInfo.areas || [] : [];
  const known = Object.fromEntries(Object.entries(centres).filter(([, c]) => Array.isArray(c)));
  const centre = area ? centres[area] : undefined; // undefined = still looking, null = not on the map
  const reach = (name) => radiusOf(pinInfo, name);
  // The area the pin is in — any of them will do (the nearest where circles overlap).
  const areaAt = (p) =>
    p
      ? Object.entries(known)
          .map(([name, c]) => [name, metres(p, c)])
          .filter(([name, d]) => d <= reach(name))
          .sort((a, b) => a[1] - b[1])[0]?.[0] || ""
      : "";
  const pinArea = areaAt(pin);
  const inside = Boolean(pinArea);

  // Picking an area from the list moves the pin into it (then drag it to the door).
  const picked = useRef(false);
  useEffect(() => {
    if (!picked.current || !Array.isArray(centre)) return;
    picked.current = false;
    if (!pin || areaAt(pin) !== area) setPin(centre);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, centre]);

  // Wherever the pin lands, the area it is in becomes the address's area.
  function movePin(next, { fromGps = false } = {}) {
    setLocated(fromGps);
    setPin(next);
    const landed = areaAt(next);
    if (landed) setArea(landed);
  }
  // Once the areas are on the map, a saved pin picks its own area.
  useEffect(() => {
    if (pinArea && pinArea !== area) setArea(pinArea);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinArea]);
  // The customer's current location outside every area's radius: no area is
  // picked for them, and they are told we don't deliver there.
  const allFound = areas.length > 0 && areas.every((name) => name in centres);
  useEffect(() => {
    if (located && allFound && !pinArea) setArea("");
  }, [located, allFound, pinArea]);

  // "ok" | "pincode" | "checking" | "unserviceable" | "choose" | "finding" | "pin" | "outside"
  const status =
    form.pincode.length !== 6
      ? "pincode"
      : !pinInfo || pinInfo.checking
        ? "checking"
        : pinInfo.failed
          ? "ok"
          : !pinInfo.serviceable
            ? "unserviceable"
            : !areas.length
              ? "ok"
              : inside
                ? "ok"
                : !area
                  ? pin && Object.keys(centres).length === areas.length
                    ? "outside"
                    : "choose"
                  : centre === undefined
                    ? "finding"
                    : !pin
                      ? "pin"
                      : centre === null
                        ? "ok"
                        : "outside";
  const locked = status !== "ok";

  function getAddress() {
    setError("");
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("This device can't share its location. Pick your area and drag the pin instead.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords: c }) => {
        movePin([c.latitude, c.longitude], { fromGps: true });
        try {
          const found = await lookupAddress(c.latitude, c.longitude);
          setForm((f) => ({
            ...f,
            line1: f.line1 || found.line1,
            line2: f.line2 || found.line2,
            city: found.city || f.city,
            pincode: found.pincode || f.pincode,
          }));
        } catch {
          // The pin is set; the address can still be typed.
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        setError(
          err.code === 1
            ? "Location permission is off. Allow it in your browser, or pick your area and drag the pin."
            : "Couldn't get your location. Pick your area and drag the pin instead."
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }

  const valid =
    !locked &&
    form.contactName.trim() &&
    form.contactPhone.length === 10 &&
    form.line1.trim() &&
    form.line2.trim() &&
    form.city.trim() &&
    form.pincode.length === 6;

  async function save(event) {
    event.preventDefault();
    if (!valid) return;
    setSaving(true);
    setError("");
    const body = {
      ...form,
      contactName: form.contactName.trim(),
      contactPhone: form.contactPhone,
      line1: form.line1.trim(),
      line2: form.line2.trim(),
      area: areas.includes(area) ? area : "",
    };
    if (pin) body.location = { type: "Point", coordinates: [Number(pin[1].toFixed(6)), Number(pin[0].toFixed(6))] };
    try {
      if (address) {
        await api.patch(`/auth/me/addresses/${address.id}`, body);
      } else {
        await api.post("/auth/me/addresses", body);
      }
      await onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const statusLine = {
    pincode: ["", "Enter your 6-digit pincode."],
    checking: ["", "Checking delivery…"],
    unserviceable: ["bad", `Sorry, we can't deliver to your location — we don't deliver to ${form.pincode} yet.`],
    choose: ["warn", "Select your delivery area to continue."],
    finding: ["", `Finding ${area} on the map…`],
    pin: ["warn", `Tap the map to drop the pin at your door in ${area}.`],
    outside: [
      "bad",
      located
        ? `Sorry, we're not delivering to your area yet — your current location is outside our delivery areas (${areas.join(", ")}).`
        : "Sorry, we can't deliver to your location — the pin is outside our delivery areas.",
    ],
    ok: [
      "good",
      area
        ? centre === null
          ? `✓ ${area} — drop the pin at your door, then fill in the address.`
          : located
            ? `✓ Your location is in ${area} — we deliver here. Drag the pin to your door if needed, then fill in the address.`
            : `✓ We deliver to ${area}. Drag the pin to your door, then fill in the address.`
        : "✓ We deliver here.",
    ],
  }[status];

  return (
    <form onSubmit={save} className="ae-form">
      <div className="ae-body">
        <section className="ae-card">
          <div className="ae-row">
            <label className="ae-field" htmlFor={id("name")}>
              <input
                id={id("name")}
                type="text"
                placeholder=" "
                autoComplete="name"
                value={form.contactName}
                onChange={set("contactName")}
              />
              <span>Name<b className="req"> *</b></span>
            </label>
            <label className="ae-field" htmlFor={id("phone")}>
              <input
                id={id("phone")}
                type="tel"
                inputMode="numeric"
                placeholder=" "
                autoComplete="tel-national"
                value={form.contactPhone}
                onChange={digits("contactPhone", 10)}
              />
              <span>Contact number<b className="req"> *</b></span>
            </label>
          </div>
        </section>

        {error ? <p className="notice error ae-note">{error}</p> : null}

        {/* Where: pincode and area on the left, the map on the right. */}
        <section className="ae-card ae-split">
          <div className="ae-split-left">
            <label className="ae-field" htmlFor={id("pincode")}>
              <input
                id={id("pincode")}
                type="tel"
                inputMode="numeric"
                placeholder=" "
                autoComplete="postal-code"
                value={form.pincode}
                onChange={digits("pincode", 6)}
              />
              <span>Pincode<b className="req"> *</b></span>
            </label>

            <label className="ae-select" htmlFor={id("area")}>
              <span>Delivery area<b className="req"> *</b></span>
              <select
                id={id("area")}
                value={areas.includes(area) ? area : ""}
                disabled={!areas.length}
                onChange={(e) => {
                  picked.current = true;
                  setArea(e.target.value);
                }}
              >
                <option value="" disabled>
                  {areas.length ? "Select your area" : status === "unserviceable" ? "Not delivered here" : "Enter pincode first"}
                </option>
                {areas.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>

            <button type="button" className="ae-relocate" onClick={getAddress} disabled={locating}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                <path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" />
              </svg>
              {locating ? "Finding your location…" : "Use my current location"}
            </button>

            <p className={`ae-area-line ${statusLine[0]}`} role={statusLine[0] === "bad" ? "alert" : "status"}>
              {statusLine[1]}
            </p>
          </div>

          <div className="ae-split-right">
            <AreaMap centres={known} selected={area} radius={reach(area)} radii={pinInfo?.areaRadius || {}} pin={pin} onPin={movePin} />
          </div>
        </section>

        {/* The address — open once the area and pin are right. */}
        <section className={`ae-card ae-address${locked ? " locked" : ""}`} aria-disabled={locked}>
          {locked ? (
            <p className="ae-lock-note">
              🔒 {status === "outside" || status === "unserviceable"
                ? "We can't deliver to this location, so the address can't be saved."
                : "Select your area and set your location on the map to enter the address."}
            </p>
          ) : null}

          <fieldset disabled={locked} className="ae-fields">
            <label className="ae-field" htmlFor={id("line1")}>
              <input id={id("line1")} type="text" placeholder=" " autoComplete="address-line1" value={form.line1} onChange={set("line1")} />
              <span>House no., building, street<b className="req"> *</b></span>
            </label>

            <label className="ae-field" htmlFor={id("line2")}>
              <input id={id("line2")} type="text" placeholder=" " autoComplete="address-line2" value={form.line2} onChange={set("line2")} />
              <span>Address (street, area)<b className="req"> *</b></span>
            </label>

            <div className="ae-row">
              <label className="ae-field" htmlFor={id("landmark")}>
                <input id={id("landmark")} type="text" placeholder=" " value={form.landmark} onChange={set("landmark")} />
                <span>Landmark (optional)</span>
              </label>
              <label className="ae-field" htmlFor={id("city")}>
                <input id={id("city")} type="text" placeholder=" " autoComplete="address-level2" value={form.city} onChange={set("city")} />
                <span>City<b className="req"> *</b></span>
              </label>
            </div>

            <div className="ae-label-pick" role="radiogroup" aria-label="Save address as">
              <span>Save address as</span>
              {LABELS.map((label) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={form.label === label}
                  className={form.label === label ? "on" : ""}
                  onClick={() => setForm((f) => ({ ...f, label }))}
                >
                  {label}
                </button>
              ))}
            </div>

            {!address?.isDefault ? (
              <label className="addr-default-check">
                <input
                  type="checkbox"
                  checked={form.isDefault}
                  onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
                />
                Make this my default address
              </label>
            ) : null}
          </fieldset>
        </section>
      </div>

      <div className="ae-foot">
        <button className="ae-save" disabled={saving || !valid}>
          {saving ? "Saving…" : address ? "Save changes" : "Save address"}
        </button>
      </div>
    </form>
  );
}
