import { usePageState } from "../../lib/pageState";
import Select from "../../components/Select";
import AreaRadiusMap from "../../components/AreaRadiusMap";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import FormRoute from "../../components/FormRoute";
import SelectMenu from "../../components/SelectMenu";
import { useAuth } from "../../context/AuthContext";
import { Affix, FormSection, SwitchRow } from "../../components/FormKit";
import { Avatar } from "../orders/Orders";
import {
  Banner,
  Card,
  Empty,
  Field,
  Loading,
  Modal,
  Pagination,
  Pill,
  Table,
  rupees,
  useConfirm,
} from "../../components/ui";

// Commercial rules are per store — a city branch can carry a higher free
// delivery threshold than a small-town one without any code change.
export default function Stores() {
  const [confirm, confirmDialog] = useConfirm();
  const { can } = useAuth();
  const editable = can("settings.manage");

  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = usePageState("page", 1);
  const [limit, setLimit] = usePageState("limit", 20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleted, setDeleted] = useState("");
  const [deleting, setDeleting] = useState(null);
  const navigate = useNavigate();
  // A save returns here as ?saved=<store name>, which is the confirmation.
  const [params] = useSearchParams();
  const saved = params.get("saved");

  useEffect(() => {
    setLoading(true);
    api
      .get("/stores", { limit, page })
      .then((data) => {
        setItems(data.items);
        setMeta(data.meta);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [page, limit]);

  // The API refuses when deleting would lose history or widen a rule (orders
  // on record, the default store, staff or offers tied to it alone) and says
  // why; that reason is shown as it comes.
  async function removeStore(store) {
    if (
      !(await confirm({
        title: "Delete this store?",
        message: store.name,
        confirmLabel: "Delete",
      }))
    )
      return;
    setDeleting(store.id);
    setError("");
    setDeleted("");
    try {
      await api.delete(`/stores/${store.id}`);
      setItems((list) => list.filter((s) => s.id !== store.id));
      setMeta((m) => (m ? { ...m, total: Math.max(0, m.total - 1) } : m));
      setDeleted(store.name);
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(null);
    }
  }

  if (loading)
    return (
      <div className="page">
        <Loading />
      </div>
    );

  return (
    <div className="page products-page stores-page">
      {confirmDialog}
      <div className="page-head">
        <div>
          <h1>Stores</h1>
        </div>
      </div>

      <Banner tone="error">{error}</Banner>
      <Banner tone="ok">
        {deleted ? `${deleted} deleted.` : saved ? `${saved} saved.` : ""}
      </Banner>

      <Card tight>
        <Table
          title="Stores"
          columns={[
            {
              key: "name",
              label: "Store",
              render: (row) => (
                <span className="person-cell">
                  <Avatar name={row.name} size={42} />
                  <span className="stack">
                    <span className="row-title">
                      {row.name}{" "}
                      {row.isDefault && <Pill tone="accent">default</Pill>}
                    </span>
                    <span className="row-sub">
                      <span className="tag">{row.code}</span> ·{" "}
                      {row.type.replace(/_/g, " ")}
                    </span>
                  </span>
                </span>
              ),
            },
            {
              key: "address",
              label: "Location",
              render: (row) => (
                <span className="muted">
                  {row.address?.city} {row.address?.pincode}
                </span>
              ),
            },
            {
              key: "pincodes",
              label: "Delivers to",
              render: (row) => (
                row.servicePincodes?.length ? (
                  <span className="reward-pill">{row.servicePincodes.length} pincodes</span>
                ) : (
                  <span className="faint">—</span>
                )
              ),
            },
            {
              key: "minOrder",
              label: "Min order",
              align: "right",
              render: (row) => rupees(row.settings?.minOrderValue),
            },
            {
              key: "freeDelivery",
              label: "Free above",
              align: "right",
              render: (row) =>
                row.settings?.freeDeliveryEnabled === false ||
                !row.settings?.freeDeliveryAbove
                  ? "Off"
                  : rupees(row.settings.freeDeliveryAbove),
            },
            {
              key: "status",
              label: "Status",
              render: (row) => (
                <div className="inline" style={{ gap: 4 }}>
                  <Pill tone={row.status === "active" ? "ok" : "warn"}>
                    {row.status}
                  </Pill>
                  {!row.settings?.acceptingOrders && (
                    <Pill tone="danger">paused</Pill>
                  )}
                </div>
              ),
            },
            ...(editable
              ? [
                  {
                    key: "actions",
                    label: "",
                    align: "right",
                    render: (row) => (
                      <span className="inline" style={{ gap: 2, justifyContent: "flex-end", flexWrap: "nowrap" }}>
                      <button
                        type="button"
                        className="icon-edit"
                        title={`Edit ${row.name}`}
                        aria-label={`Edit ${row.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          navigate(`/settings/stores/${row.id}`);
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" /></svg>
                      </button>
                      <button
                        type="button"
                        className="icon-delete"
                        aria-label={`Delete ${row.name}`}
                        disabled={row.isDefault || deleting === row.id}
                        title={
                          row.isDefault
                            ? "The default store can't be deleted"
                            : undefined
                        }
                        onClick={(event) => {
                          event.stopPropagation(); // the row itself opens the store
                          removeStore(row);
                        }}
                      >
                        {deleting === row.id ? "…" : (
                          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
                        )}
                      </button>
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
          rows={items}
          onRowClick={
            editable
              ? (row) => navigate(`/settings/stores/${row.id}`)
              : undefined
          }
          empty={
            <Empty
              title="No stores"
              hint="Seed the backend or create one via the API."
            />
          }
        />
        <Pagination meta={meta} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} />
      </Card>
    </div>
  );
}

// /settings/stores/:id — the store's settings as a page.
export function StoreFormPage() {
  return (
    <FormRoute
      backTo="/settings/stores"
      backLabel="Stores"
      load={async (id) => {
        if (!id) return null; // stores are created by the setup, not here
        const { items } = await api.get("/stores", { limit: 50 });
        const store = items.find((s) => s.id === id);
        return store ? structuredClone(store) : null;
      }}
      render={(store, back, { save, saving }) => (
        <StoreModal
          value={store}
          saving={saving}
          onClose={back}
          onSave={(draft) =>
            save(async () => {
              await api.patch(`/stores/${draft.id}`, {
                name: draft.name,
                status: draft.status,
                servicePincodes: draft.servicePincodes,
                // The named areas inside each pincode — they were never sent, so
                // they vanished on reload.
                pincodeAreas: draft.pincodeAreas || [],
                // The area the website prices for shoppers who have not given one.
                defaultArea: draft.defaultArea || "",
                settings: draft.settings,
              });
              // Stay on the store's page: areas and radii are tuned a few at a time.
              return { stay: `${draft.name} saved` };
            })
          }
        />
      )}
    />
  );
}

// Pincodes from free text: commas, spaces or new lines between them, duplicates
// dropped, anything that is not six digits set aside to be pointed out.
// Reads the store's own UPI QR from an uploaded photo or screenshot and hands
// back its UPI ID, name and the full QR text, so nobody has to type a UPI ID by
// hand. A QR with an amount already in it is for one payment and is refused.
function UpiQrUpload({ onFound }) {
  const [state, setState] = useState({ tone: "", text: "" });
  const inputRef = useRef(null);

  async function read(file) {
    if (!file) return;
    setState({ tone: "", text: "Reading the QR…" });
    try {
      const { default: jsQR } = await import("jsqr");
      const bitmap = await createImageBitmap(file);
      // Big photos are scaled down: faster, and jsQR copes better.
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: "attemptBoth" });
      if (!code?.data) {
        setState({ tone: "error", text: "No QR found in that image. Try a clearer, straight-on photo of the QR." });
        return;
      }
      const text = code.data.trim();
      if (!/^upi:\/\/pay\?/i.test(text)) {
        setState({ tone: "error", text: "That QR is not a UPI payment QR." });
        return;
      }
      const params = new URLSearchParams(text.slice(text.indexOf("?") + 1));
      const vpa = (params.get("pa") || "").trim();
      if (!vpa) {
        setState({ tone: "error", text: "That UPI QR has no UPI ID in it." });
        return;
      }
      if (params.get("am")) {
        setState({
          tone: "error",
          text: "This QR already has an amount in it, so it is for one payment only. Upload the store's permanent QR instead.",
        });
        return;
      }
      const name = (params.get("pn") || "").trim();
      onFound({ vpa, name, qr: text });
      setState({ tone: "ok", text: `Found UPI ID ${vpa}${name ? ` (${name})` : ""}. Save the store to use it.` });
    } catch {
      setState({ tone: "error", text: "Could not read that image. Try a PNG or JPG photo of the QR." });
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="upi-qr-upload">
      <div>
        <strong>Store UPI QR for delivery partners</strong>
        <p className="muted" style={{ margin: "2px 0 0" }}>
          Upload the owner's UPI QR to fill in the UPI ID below.
        </p>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => read(e.target.files?.[0])}
      />
      <button type="button" className="btn secondary" onClick={() => inputRef.current?.click()}>
        Upload QR image
      </button>
      {state.text ? (
        <Banner tone={state.tone === "ok" ? "ok" : state.tone === "error" ? "error" : undefined}>{state.text}</Banner>
      ) : null}
    </div>
  );
}

function parsePincodes(text) {
  const parts = text
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const valid = [...new Set(parts.filter((p) => /^\d{6}$/.test(p)))];
  const invalid = parts.filter((p) => !/^\d{6}$/.test(p));
  return { valid, invalid };
}

const DEFAULT_DELIVERY_TIMES = [
  { value: "15m", label: "15 min", minutes: 15 },
  { value: "30m", label: "30 min", minutes: 30 },
  { value: "1h", label: "1 hour", minutes: 60 },
  { value: "next_day", label: "Next day", minutes: 1440 },
];

// The standard choices plus the ones this store added, shortest first.
function deliveryOptions(settings = {}) {
  const custom = (settings.deliveryTimeOptions || []).map((o) => ({
    value: o.key,
    label: o.label,
    minutes: o.minutes,
    at: o.at,
    plain: o.plain,
    custom: true,
  }));
  const rank = (o) => (o.plain ? 100000 : o.minutes);
  return [...DEFAULT_DELIVERY_TIMES, ...custom].sort((x, y) => rank(x) - rank(y));
}

// Stores saved before this choice existed only have a number of minutes.
function deliveryTimeOf(settings = {}) {
  const options = deliveryOptions(settings);
  if (options.some((o) => o.value === settings.deliveryTime)) return settings.deliveryTime;
  const minutes = Number(settings.prepTimeMinutes) || 30;
  return (options.find((o) => !o.custom && o.minutes >= minutes) || options[options.length - 1]).value;
}

const UNIT_MINUTES = { min: 1, hour: 60, day: 1440 };

// "19:00" -> "7:00 pm"
const clock12 = (hhmm) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
// Every half hour of the day, plus the saved time when it falls between.
const timeChoices = (current) => {
  const list = [];
  for (let i = 0; i < 48; i += 1) list.push(`${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
  if (current && !list.includes(current)) list.push(current);
  return list.sort().map((v) => ({ value: v, label: clock12(v) }));
};

function StoreModal({ value, saving, onClose, onSave }) {
  const [form, setForm] = useState({
    ...value,
    servicePincodes: value.servicePincodes || [],
  });
  const [pinOpen, setPinOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [areaInput, setAreaInput] = useState("");
  // Which area is in focus: null = all of them, otherwise an index into
  // form.pincodeAreas (an index, so renaming the area does not lose the focus).
  // It opens on the store's saved default area, if it has one.
  const [focusArea, setFocusArea] = useState(() => {
    const i = (value.pincodeAreas || []).findIndex((r) => r.area && r.area === value.defaultArea);
    return i >= 0 ? i : null;
  });
  const areaListRef = useRef(null);
  // Brand-wise packaging: the brand list loads the first time the panel opens.
  const [brandsOpen, setBrandsOpen] = useState(false);
  const [brandList, setBrandList] = useState(null);
  const [brandSearch, setBrandSearch] = useState("");
  useEffect(() => {
    if (!brandsOpen || brandList) return;
    api
      .get("/catalog/brands", { limit: 100 })
      .then((res) => setBrandList(res.items || []))
      .catch(() => setBrandList([]));
  }, [brandsOpen, brandList]);
  const badPincodes = parsePincodes(pinInput).invalid;
  // An area is a named place inside a pincode ("NGGO Colony" in 635109);
  // several areas can share one pincode.
  const areaEntries = form.pincodeAreas || [];
  // What is being typed in each area's Location box, until it is left.
  const [pointText, setPointText] = useState({});
  // The area picked in the pincode box (null = All areas). While one is picked,
  // the Delivery charge field below shows and edits that area's own charge.
  const focusEntry = focusArea !== null ? areaEntries[focusArea] || null : null;
  const storeCharge = form.settings?.deliveryCharge || 0;
  // The area chosen here is the one the website prices for shoppers who have not
  // given an area of their own (see pricing.service). "All areas" = none: the
  // store's normal charge. It is saved with the rest of the store.
  const chosenArea = focusEntry?.area || "";
  useEffect(() => {
    setForm((f) => ((f.defaultArea || "") === chosenArea ? f : { ...f, defaultArea: chosenArea }));
  }, [chosenArea]);
  const shownCharge = focusEntry && Number.isFinite(focusEntry.deliveryCharge) ? focusEntry.deliveryCharge : storeCharge;
  const areasOf = (code) => areaEntries.filter((r) => r.pincode === code).map((r) => r.area);
  function addPincodes() {
    const { valid, invalid } = parsePincodes(pinInput);
    if (!valid.length) return;
    const area = areaInput.trim().slice(0, 40);
    setForm((f) => {
      const have = f.pincodeAreas || [];
      const added = area
        ? valid
            .filter((code) => !have.some((r) => r.pincode === code && r.area.toLowerCase() === area.toLowerCase()))
            .map((code) => ({ pincode: code, area }))
        : [];
      return {
        ...f,
        servicePincodes: [...new Set([...(f.servicePincodes || []), ...valid])],
        pincodeAreas: [...have, ...added],
      };
    });
    // Anything that was not a 6-digit pincode stays in the box to be fixed.
    setPinInput(invalid.join(", "));
    setAreaInput("");
    // Show every area again (a single-area filter would hide the new one) and
    // bring the newly added row, at the bottom of the list, into view.
    setFocusArea(null);
    setTimeout(() => {
      const list = areaListRef.current;
      if (list && list.lastElementChild) list.lastElementChild.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 60);
  }
  const removePincode = (code) =>
    setFocusArea(null) ||
    setForm((f) => ({
      ...f,
      servicePincodes: f.servicePincodes.filter((c) => c !== code),
      pincodeAreas: (f.pincodeAreas || []).filter((r) => r.pincode !== code),
    }));
  const removeArea = (entry) =>
    setFocusArea(null) ||
    setForm((f) => ({
      ...f,
      pincodeAreas: (f.pincodeAreas || []).filter((r) => !(r.pincode === entry.pincode && r.area === entry.area)),
    }));
  const setAreaCharge = (index, text) =>
    setForm((f) => ({
      ...f,
      pincodeAreas: (f.pincodeAreas || []).map((r, i) => {
        if (i !== index) return r;
        const { deliveryCharge, ...rest } = r;
        const rupees = text === "" ? null : Math.max(0, Math.round(Number(text)));
        return rupees === null || Number.isNaN(rupees) ? rest : { ...rest, deliveryCharge: rupees * 100 };
      }),
    }));
  // "Free above ₹X" for one area: an order at or above it gets free delivery to
  // that area; below it pays the area's charge. Blank = no area rule.
  const setAreaFreeAbove = (index, text) =>
    setForm((f) => ({
      ...f,
      pincodeAreas: (f.pincodeAreas || []).map((r, i) => {
        if (i !== index) return r;
        const { freeAbove, ...rest } = r;
        const rupees = text === "" ? null : Math.max(0, Math.round(Number(text)));
        return rupees === null || Number.isNaN(rupees) || rupees === 0 ? rest : { ...rest, freeAbove: rupees * 100 };
      }),
    }));
  // Where the area is: "12.7469, 77.8395" (as copied from Google Maps). The
  // website's checkout shows it on the map, and a delivery pin within 1.5 km of
  // it counts as this area. Blank = found by its name instead.
  // Any way it comes from Google Maps: "12.74, 77.82", "12.74,77.82,17z",
  // "@12.74,77.82,17z" or the whole maps link. Text that isn't a location
  // (half typed) leaves the saved one alone; only an empty box clears it.
  const setAreaPoint = (index, text) => {
    const value = String(text || "").trim();
    const point = parseLatLng(value);
    if (!point && value) return false;
    setForm((f) => ({
      ...f,
      pincodeAreas: (f.pincodeAreas || []).map((r, i) => {
        if (i !== index) return r;
        const { point: _old, ...rest } = r;
        return point ? { ...rest, point } : rest;
      }),
    }));
    return true;
  };
  // How far the area reaches around its location, in metres. Blank = 1500 m.
  // Any number while typing (so "750" can be typed through "7" and "75");
  // kept between 50 m and 10 km once the box is left.
  const setAreaRadius = (index, text, { final = false } = {}) =>
    setForm((f) => ({
      ...f,
      pincodeAreas: (f.pincodeAreas || []).map((r, i) => {
        if (i !== index) return r;
        const { radius, ...rest } = r;
        const m = text === "" ? null : Math.round(Number(text));
        if (m === null || Number.isNaN(m) || m <= 0) return rest;
        return { ...rest, radius: final ? Math.min(10000, Math.max(50, m)) : Math.min(10000, m) };
      }),
    }));
  const renameArea = (index, name) =>
    setForm((f) => ({
      ...f,
      pincodeAreas: (f.pincodeAreas || []).map((r, i) => (i === index ? { ...r, area: name } : r)),
    }));
  const setSetting = (key, next) =>
    setForm((f) => ({ ...f, settings: { ...f.settings, [key]: next } }));
  // Typed inside the Delivery time dropdown: "2 hours" / "45 min" become a
  // length of time, anything else ("Next morning", "Evening") is kept as the
  // name the customer sees.
  function addDeliveryTime(text) {
    const typed = String(text || "").trim().replace(/\s+/g, " ").slice(0, 24);
    if (!typed) return;
    const m = typed.match(/^(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)$/i);
    let option;
    if (m) {
      const n = Number(m[1]);
      const u = m[2].toLowerCase()[0];
      const minutes = Math.round(n * (u === "m" ? 1 : u === "h" ? 60 : 1440));
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 14400) return;
      const unit = u === "m" ? "min" : u === "h" ? (n === 1 ? "hour" : "hours") : n === 1 ? "day" : "days";
      option = { key: `c${minutes}`, label: `${n} ${unit}`, minutes };
    } else {
      const slug = typed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!slug) return;
      option = { key: `t${slug}`, label: typed[0].toUpperCase() + typed.slice(1), plain: true, minutes: 0 };
    }
    setForm((f) => {
      const have = deliveryOptions(f.settings).find((o) => o.value === option.key || (!option.plain && !o.at && !o.plain && o.minutes === option.minutes));
      if (have) return { ...f, settings: { ...f.settings, deliveryTime: have.value, prepTimeMinutes: have.minutes || f.settings?.prepTimeMinutes } };
      return {
        ...f,
        settings: {
          ...f.settings,
          deliveryTimeOptions: [...(f.settings?.deliveryTimeOptions || []), option],
          deliveryTime: option.key,
          prepTimeMinutes: option.plain ? 1440 : option.minutes,
        },
      };
    });
  }
  function removeDeliveryTime(key) {
    setForm((f) => {
      const left = (f.settings?.deliveryTimeOptions || []).filter((o) => o.key !== key);
      const picked = f.settings?.deliveryTime === key;
      return {
        ...f,
        settings: {
          ...f.settings,
          deliveryTimeOptions: left,
          ...(picked ? { deliveryTime: "30m", prepTimeMinutes: 30 } : {}),
        },
      };
    });
  }
  const setUpi = (key, next) =>
    setForm((f) => ({
      ...f,
      settings: { ...f.settings, upi: { ...f.settings?.upi, [key]: next } },
    }));
  const money = (key) => (e) =>
    setSetting(key, Math.round(Number(e.target.value || 0) * 100));

  // Free delivery. A store saved before the switch existed with no amount
  // means "no free delivery", so it opens switched off rather than invalid.
  const storedAmount = form.settings?.freeDeliveryAbove || 0;
  const freeOn =
    form.settings?.freeDeliveryEnabled === true ||
    (form.settings?.freeDeliveryEnabled !== false && storedAmount > 0);
  const [freeText, setFreeText] = useState(
    storedAmount ? String(storedAmount / 100) : "",
  );
  const freeAmount = Number(freeText);
  // Rupees with at most paise: ₹399.50 is fine, ₹399.555 is not.
  const freeError = !freeOn
    ? ""
    : freeText.trim() === "" || !Number.isFinite(freeAmount)
      ? "Enter the minimum order value."
      : freeAmount <= 0
        ? "Must be more than ₹0."
        : Math.round(freeAmount * 100) !== Number((freeAmount * 100).toFixed(4))
          ? "Use at most two decimal places."
          : "";
  const submit = () =>
    onSave({
      ...form,
      settings: {
        ...form.settings,
        freeDeliveryEnabled: freeOn,
        // Kept while switched off so turning it back on needs no retyping.
        freeDeliveryAbove:
          freeError || freeText.trim() === ""
            ? storedAmount
            : Math.round(freeAmount * 100),
      },
    });

  return (
    <Modal
      title={form.name}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={saving || Boolean(freeError)}
            onClick={submit}
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      {/* Full width: the summary panel on the right was removed. */}
      <div>
        <div className="offer-main">
          <FormSection step="1" title="Store details">
            <div className="grid cols-2">
              <Field label="Name">
                <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Field>
              <Field label="Status">
                <SelectMenu
                  value={form.status}
                  onChange={(v) => setForm({ ...form, status: v })}
                  options={[
                    { value: "active", label: "Active" },
                    { value: "paused", label: "Paused" },
                    { value: "closed", label: "Closed" },
                  ]}
                />
              </Field>
            </div>

            <Field label="Delivery pincodes">
              <div className={`pin-dd${pinOpen ? " open" : ""}`}>
                <button type="button" className="pin-dd-trigger" aria-expanded={pinOpen} onClick={() => setPinOpen((o) => !o)}>
                  <span className="pin-dd-value">
                    {areaEntries.length || form.servicePincodes.length
                      ? `${areaEntries.length ? `${areaEntries.length} ${areaEntries.length === 1 ? "area" : "areas"} · ` : ""}${form.servicePincodes.length} ${form.servicePincodes.length === 1 ? "pincode" : "pincodes"}`
                      : "No pincodes yet"}
                  </span>
                  <svg className="pin-dd-chevron" viewBox="0 0 10 10" width="12" height="12" fill="none" aria-hidden="true">
                    <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                {pinOpen ? (
                  <div className="pin-dd-panel">
                    <div className="pin-dd-add">
                      <input
                        className="pin-area-input"
                        type="text"
                        maxLength={40}
                        value={areaInput}
                        placeholder="Area name, e.g. NGGO Colony"
                        onChange={(e) => setAreaInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addPincodes();
                          }
                        }}
                        aria-label="Area name"
                      />
                      <input
                        className="pin-code-input"
                        type="text"
                        inputMode="numeric"
                        value={pinInput}
                        placeholder="Pincode"
                        onChange={(e) => setPinInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addPincodes();
                          }
                        }}
                        aria-label="Pincode"
                      />
                      <button type="button" className="btn sm primary" disabled={!parsePincodes(pinInput).valid.length} onClick={addPincodes}>
                        Add
                      </button>
                    </div>
                    {badPincodes.length ? (
                      <span className="error">Not 6-digit pincodes: {badPincodes.join(", ")}</span>
                    ) : null}
                    {areaEntries.length > 1 ? (
                      <div className="pin-focus" role="tablist" aria-label="Show area">
                        <button type="button" role="tab" aria-selected={focusArea === null} className={`pin-focus-chip${focusArea === null ? " on" : ""}`} onClick={() => setFocusArea(null)}>
                          All areas
                        </button>
                        {areaEntries.map((entry, index) => (
                          <button
                            key={index}
                            type="button"
                            role="tab"
                            aria-selected={focusArea === index}
                            className={`pin-focus-chip${focusArea === index ? " on" : ""}`}
                            onClick={() => setFocusArea(index)}
                          >
                            {entry.area || "—"}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {form.servicePincodes.length ? (
                      <div className="pin-areas" ref={areaListRef}>
                        {areaEntries
                          .map((entry, index) => ({ entry, index }))
                          .filter(({ entry, index }) => form.servicePincodes.includes(entry.pincode) && (focusArea === null || focusArea === index))
                          .map(({ entry, index }) => (
                            <div key={index} className="pin-area-row">
                              {/* Click the name to rename it (fix a spelling, say). */}
                              <input
                                className="pin-area-edit"
                                value={entry.area}
                                maxLength={40}
                                aria-label={`Area name for ${entry.pincode}`}
                                title="Click to rename"
                                onChange={(e) => renameArea(index, e.target.value)}
                                onBlur={(e) => renameArea(index, e.target.value.trim())}
                              />
                              {/* Delivery charge for this area alone. Blank = the store's
                                  normal charge; 0 = free delivery to this area. */}
                              <label className={`pin-area-fee${entry.deliveryCharge === 0 ? " free" : ""}`} title="Delivery charge for this area. Blank = store charge · 0 = always free">
                                <small className="pin-fee-label">Charge</small>
                                <span>₹</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  inputMode="numeric"
                                  placeholder={String(Math.round((form.settings?.deliveryCharge || 0) / 100))}
                                  value={entry.deliveryCharge === undefined || entry.deliveryCharge === null ? "" : entry.deliveryCharge / 100}
                                  onChange={(e) => setAreaCharge(index, e.target.value)}
                                  aria-label={`Delivery charge for ${entry.area}`}
                                />
                                {entry.deliveryCharge === 0 ? <b>Free</b> : null}
                              </label>
                              {/* Orders at or above this value get free delivery to this area;
                                  smaller orders pay the charge. Blank = no area rule. */}
                              <label className={`pin-area-fee${entry.freeAbove > 0 ? " free" : ""}`} title="Orders at or above this amount get free delivery here; below it they pay the charge">
                                <small className="pin-fee-label">Free above</small>
                                <span>₹</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  inputMode="numeric"
                                  placeholder="—"
                                  value={entry.freeAbove > 0 ? entry.freeAbove / 100 : ""}
                                  onChange={(e) => setAreaFreeAbove(index, e.target.value)}
                                  aria-label={`Free delivery above, for ${entry.area}`}
                                />
                              </label>
                              {/* Where the area is on the map — paste "lat, lng" from Google Maps. */}
                              <label className={`pin-area-fee${entry.point ? " free" : ""}`} title="Area location for the checkout map — paste “lat, lng” from Google Maps. Blank = found by name.">
                                <small className="pin-fee-label">Location</small>
                                <span>📍</span>
                                <input
                                  type="text"
                                  placeholder="lat, lng"
                                  style={{ width: 130 }}
                                  value={pointText[index] ?? (entry.point ? entry.point.join(", ") : "")}
                                  // Taken as soon as it reads as "lat, lng" (typed or pasted),
                                  // so the map moves at once and Save always has it.
                                  onChange={(e) => {
                                    const text = e.target.value;
                                    setPointText((t) => ({ ...t, [index]: text }));
                                    setAreaPoint(index, text);
                                  }}
                                  onBlur={(e) => {
                                    // A good location is tidied to "lat, lng"; anything else stays
                                    // (marked red) so it can be fixed instead of vanishing.
                                    if (!e.target.value.trim() || parseLatLng(e.target.value)) {
                                      setPointText((t) => { const { [index]: _gone, ...rest } = t; return rest; });
                                    }
                                  }}
                                  className={pointText[index] && !parseLatLng(pointText[index]) ? "point-bad" : undefined}
                                  title={pointText[index] && !parseLatLng(pointText[index]) ? "Not a location — paste “lat, lng” from Google Maps" : undefined}
                                  aria-label={`Map location for ${entry.area}`}
                                />
                              </label>
                              {/* How far around the location the area reaches. */}
                              <label className={`pin-area-fee${entry.radius ? " free" : ""}`} title="How far the area reaches around its location, in metres. Blank = 1500 m.">
                                <small className="pin-fee-label">Radius</small>
                                <input
                                  type="number"
                                  min="50"
                                  max="10000"
                                  step="50"
                                  inputMode="numeric"
                                  placeholder="1500"
                                  value={entry.radius || ""}
                                  onChange={(e) => setAreaRadius(index, e.target.value)}
                                  onBlur={(e) => setAreaRadius(index, e.target.value, { final: true })}
                                  aria-label={`Area radius in metres for ${entry.area}`}
                                />
                                <span>m</span>
                              </label>
                              <span className="pick-chip on static pin-chip">{entry.pincode}</span>
                              <button type="button" className="pin-area-remove" aria-label={`Remove ${entry.area}`} onClick={() => removeArea(entry)}>
                                ×
                              </button>
                            </div>
                          ))}
                        {form.servicePincodes
                          .filter((code) => focusArea === null && !areasOf(code).length)
                          .map((code) => (
                            <div key={code} className="pin-area-row">
                              <span className="pin-area-name muted">Whole pincode</span>
                              <span className="pick-chip on static pin-chip">{code}</span>
                              <button type="button" className="pin-area-remove" aria-label={`Remove ${code}`} onClick={() => removePincode(code)}>
                                ×
                              </button>
                            </div>
                          ))}
                      </div>
                    ) : null}
                    {areaEntries.length ? (
                      <AreaRadiusMap
                        areas={areaEntries.filter((r) => form.servicePincodes.includes(r.pincode))}
                        focus={focusEntry?.area || ""}
                        near={
                          Array.isArray(form.location?.coordinates) && form.location.coordinates.length === 2
                            ? [form.location.coordinates[1], form.location.coordinates[0]]
                            : null
                        }
                        // "Use this location": copy the spot found by name into the area's Location box.
                        onUseLocation={(name, point) => {
                          const i = areaEntries.findIndex((r) => r.area === name);
                          if (i >= 0) setAreaPoint(i, `${point[0]}, ${point[1]}`);
                        }}
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            </Field>
          </FormSection>

          <FormSection step="2" title="Charges & limits">
            <div className="grid cols-3">
              <Field label="Minimum order">
                <Affix prefix="₹">
                  <input type="number" min="0" value={(form.settings?.minOrderValue || 0) / 100} onChange={money("minOrderValue")} />
                </Affix>
              </Field>
              <Field label={focusEntry ? `Delivery charge · ${focusEntry.area}` : "Delivery charge"}>
                <Affix prefix="₹">
                  <input
                    type="number"
                    min="0"
                    value={shownCharge / 100}
                    onChange={(e) => (focusEntry ? setAreaCharge(focusArea, e.target.value === "" ? "0" : e.target.value) : money("deliveryCharge")(e))}
                  />
                </Affix>
              </Field>
              <Field label="Packaging charge">
                <div className="pack-row">
                  <Affix prefix="₹">
                    <input type="number" min="0" value={(form.settings?.packagingCharge || 0) / 100} onChange={money("packagingCharge")} />
                  </Affix>
                  <button
                    type="button"
                    className={`pack-brand-toggle${brandsOpen ? " open" : ""}`}
                    aria-expanded={brandsOpen}
                    onClick={() => setBrandsOpen((o) => !o)}
                    title="Set a different packaging charge for particular brands"
                  >
                    By brand
                    {(form.settings?.brandPackaging || []).length ? <b>{(form.settings.brandPackaging || []).length}</b> : null}
                    <svg viewBox="0 0 10 10" width="11" height="11" fill="none" aria-hidden="true">
                      <path d="M3.5 2L6.5 5L3.5 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </div>
              </Field>
              {brandsOpen ? (
                <div className="pack-brands" style={{ gridColumn: "1 / -1" }}>
                  <div className="pack-brands-head">
                    <strong>Packaging charge by brand</strong>
                    <input
                      type="search"
                      className="pack-brands-search"
                      placeholder="Search brands"
                      value={brandSearch}
                      onChange={(e) => setBrandSearch(e.target.value)}
                    />
                  </div>
                  {brandList === null ? (
                    <p className="muted">Loading brands…</p>
                  ) : !brandList.length ? (
                    <p className="muted">No brands yet.</p>
                  ) : (
                    <div className="pack-brands-grid">
                      {brandList
                        .filter((b) => b.name.toLowerCase().includes(brandSearch.trim().toLowerCase()))
                        .map((b) => {
                          const rule = (form.settings?.brandPackaging || []).find((r) => String(r.brand) === String(b.id));
                          return (
                            <label key={b.id} className={`pack-brand${rule ? " set" : ""}`}>
                              <span className="pack-brand-name">{b.name}</span>
                              <span className="pack-brand-fee">
                                <span>₹</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  inputMode="numeric"
                                  placeholder={String(Math.round((form.settings?.packagingCharge || 0) / 100))}
                                  value={rule ? rule.charge / 100 : ""}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setForm((f) => {
                                      const others = (f.settings?.brandPackaging || []).filter((r) => String(r.brand) !== String(b.id));
                                      const next = raw === "" ? others : [...others, { brand: b.id, charge: Math.max(0, Math.round(Number(raw) * 100)) }];
                                      return { ...f, settings: { ...f.settings, brandPackaging: next } };
                                    });
                                  }}
                                  aria-label={`Packaging charge for ${b.name}`}
                                />
                              </span>
                            </label>
                          );
                        })}
                    </div>
                  )}
                </div>
              ) : null}
              <Field label="Max COD value">
                <Affix prefix="₹">
                  <input type="number" min="0" value={(form.settings?.maxCodValue || 0) / 100} onChange={money("maxCodValue")} />
                </Affix>
              </Field>
              <Field label="Delivery time">
                <SelectMenu
                  value={deliveryTimeOf(form.settings)}
                  onChange={(next) => {
                    const option = deliveryOptions(form.settings).find((o) => o.value === next);
                    setForm((f) => ({
                      ...f,
                      settings: { ...f.settings, deliveryTime: next, prepTimeMinutes: option?.plain ? 1440 : option?.minutes || f.settings?.prepTimeMinutes },
                    }));
                  }}
                  options={deliveryOptions(form.settings).map((o) => ({ value: o.value, label: o.label, removable: o.custom }))}
                  onAdd={addDeliveryTime}
                  addPlaceholder="Add new… e.g. Next morning"
                  onRemove={removeDeliveryTime}
                />
              </Field>
              <Field label="Order cut-off">
                <SelectMenu
                  value={form.settings?.orderCutoff || "19:00"}
                  onChange={(next) => setSetting("orderCutoff", next)}
                  options={timeChoices(form.settings?.orderCutoff || "19:00")}
                  searchable={false}
                />
              </Field>
              <Field label="Next-morning delivery">
                <SelectMenu
                  value={form.settings?.morningDelivery || "07:00"}
                  onChange={(next) => setSetting("morningDelivery", next)}
                  options={timeChoices(form.settings?.morningDelivery || "07:00")}
                  searchable={false}
                />
              </Field>
            </div>
          </FormSection>

          <FormSection step="3" title="Free delivery">
            <SwitchRow
              checked={freeOn}
              onChange={(next) => setSetting("freeDeliveryEnabled", next)}
              title={freeOn ? "Free delivery is on" : "Free delivery is off"}
            />
            <Field label="Minimum order value" error={freeError}>
              <Affix prefix="₹">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={freeText}
                  onChange={(e) => setFreeText(e.target.value)}
                  disabled={!freeOn}
                  aria-invalid={Boolean(freeError)}
                />
              </Affix>
            </Field>

            {/* The same per-area Charge / Free above as the area rows above, as
                one table: each area's own rule replaces the store-wide one. */}
            {areaEntries.length ? (
              <div className="area-fee-table">
                <div className="area-fee-head">
                  <strong>Delivery by area</strong>
                  <span className="faint">Type the charge and the order value above which delivery is free.</span>
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>Area</th>
                      <th>Delivery charge</th>
                      <th>Free above</th>
                      <th>Customer pays</th>
                    </tr>
                  </thead>
                  <tbody>
                    {areaEntries.map((entry, index) => {
                      const charge = Number.isFinite(entry.deliveryCharge) ? entry.deliveryCharge : form.settings?.deliveryCharge || 0;
                      const above = Number.isFinite(entry.freeAbove) && entry.freeAbove > 0 ? entry.freeAbove : 0;
                      const rule =
                        charge === 0
                          ? "Free delivery"
                          : above
                            ? `₹${charge / 100}, free from ₹${above / 100}`
                            : `₹${charge / 100} on every order`;
                      return (
                        <tr key={`${entry.pincode}:${entry.area}`}>
                          <td>
                            <strong>{entry.area}</strong> <span className="faint">{entry.pincode}</span>
                          </td>
                          <td>
                            <Affix prefix="₹">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                inputMode="numeric"
                                placeholder={String(Math.round((form.settings?.deliveryCharge || 0) / 100))}
                                value={entry.deliveryCharge === undefined || entry.deliveryCharge === null ? "" : entry.deliveryCharge / 100}
                                onChange={(e) => setAreaCharge(index, e.target.value)}
                                aria-label={`Delivery charge for ${entry.area}`}
                              />
                            </Affix>
                          </td>
                          <td>
                            <Affix prefix="₹">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                inputMode="numeric"
                                placeholder="No limit"
                                value={entry.freeAbove ? entry.freeAbove / 100 : ""}
                                onChange={(e) => setAreaFreeAbove(index, e.target.value)}
                                aria-label={`Free delivery above, for ${entry.area}`}
                              />
                            </Affix>
                          </td>
                          <td className={charge === 0 ? "area-fee-free" : ""}>{rule}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </FormSection>

          <FormSection step="4" title="Orders & payments">
            <SwitchRow
              checked={Boolean(form.settings?.acceptingOrders)}
              onChange={(v) => setSetting("acceptingOrders", v)}
              title="Accepting orders"
            />
            <SwitchRow
              checked={Boolean(form.settings?.codEnabled)}
              onChange={(v) => setSetting("codEnabled", v)}
              title="Cash on delivery allowed"
            />
            <SwitchRow
              checked={Boolean(form.settings?.upi?.enabled)}
              onChange={(v) => setUpi("enabled", v)}
              title="Show UPI as a payment option at checkout"
            />
            <UpiQrUpload
              onFound={({ vpa, name, qr }) => {
                setUpi("vpa", vpa);
                setUpi("qrString", qr);
                if (name && !form.settings?.upi?.payeeName) setUpi("payeeName", name);
              }}
            />
            <div className="grid cols-2">
              <Field
                label="UPI ID or mobile number"
                help="The UPI ID on your Razorpay QR, shown to COD customers at the door."
              >
                <input
                  type="text"
                  value={form.settings?.upi?.vpa || ""}
                  onChange={(e) => setUpi("vpa", e.target.value)}
                  placeholder="e.g. hosurbasket@icici"
                />
              </Field>
              <Field label="Payee name shown to customer">
                <input
                  type="text"
                  value={form.settings?.upi?.payeeName || ""}
                  onChange={(e) => setUpi("payeeName", e.target.value)}
                  placeholder="Hosur Basket"
                />
              </Field>
            </div>
          </FormSection>
        </div>

      </div>
    </Modal>
  );
}

// "12.7491507, 77.8233863" → [12.7491507, 77.8233863]. Also takes Google Maps'
// "12.74,77.82,17z", "@12.74,77.82,17z" and full links (a dropped pin's
// "!3d…!4d…" wins over the view centre). null when there is no location in it.
export function parseLatLng(text) {
  const s = String(text || "");
  const ok = (lat, lng) =>
    Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)
      ? [lat, lng]
      : null;
  const pin = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pin) return ok(Number(pin[1]), Number(pin[2]));
  const pair = s.match(/(-?\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)/);
  return pair ? ok(Number(pair[1]), Number(pair[2])) : null;
}
