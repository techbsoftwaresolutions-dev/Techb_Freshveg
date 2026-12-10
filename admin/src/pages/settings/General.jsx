import { usePageState } from "../../lib/pageState";
import Select from "../../components/Select";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../../api/client";
import { Banner, Field, Loading, Tabs } from "../../components/ui";
import { Affix, FormSection, Segmented, SwitchRow } from "../../components/FormKit";
import { DEFAULT_TEMPLATE, INVOICE_TEMPLATES, RECEIPT_FONT, invoiceHtml, sampleInvoice } from "../orders/invoice";
import { DEFAULT_POS_TEMPLATE, POS_TEMPLATES as POS_BILL_TEMPLATES, posBillHtml, posBillPage, samplePosBill } from "../pos/posBill";
import { ALERT_SOUNDS, alertConfig, previewAlert } from "../../lib/alertSounds";
import DeviceAlerts from "../../components/DeviceAlerts";
// The POS bill can use its own formats or any of the online invoice templates:
// the two thermal receipts (80mm, 58mm) first, then the 80mm counter
// bills, the A4 invoices, and the manual A5 / A4 bills last.
// The invoice thermal receipts are left out here: the POS bill has its own.
const invoiceEntries = Object.entries(INVOICE_TEMPLATES).filter(([, t]) => !t.thermal);
const thermalEntries = Object.entries(INVOICE_TEMPLATES).filter(([, t]) => t.thermal);
const POS_BILL_CHOICES = Object.fromEntries([
  ["pos_thermal", POS_BILL_TEMPLATES.pos_thermal],
  ["pos_thermal_58", POS_BILL_TEMPLATES.pos_thermal_58],
  ...invoiceEntries.filter(([, t]) => t.receipt),
  ...invoiceEntries.filter(([, t]) => !t.receipt),
  ["pos_manual", POS_BILL_TEMPLATES.pos_manual],
  ["pos_manual_a4", POS_BILL_TEMPLATES.pos_manual_a4],
]);
// Online invoice: the thermal receipts (80mm, 58mm) first, then the full
// invoices, the 80mm counter bills last.
const INVOICE_CHOICES = Object.fromEntries([
  ...thermalEntries,
  ...invoiceEntries.filter(([, t]) => !t.receipt),
  ...invoiceEntries.filter(([, t]) => t.receipt),
]);

// One settings document, edited a section at a time — so two admins working on
// different areas do not overwrite each other with a whole-document save.
const SECTIONS = [
  { key: "company", label: "Company" },
  { key: "payment", label: "Payment" },
  { key: "loyalty", label: "Loyalty" },
  { key: "referral", label: "Referrals" },
  { key: "delivery", label: "Delivery" },
  { key: "notifications", label: "Notifications" },
  { key: "app", label: "Apps" },
  { key: "website", label: "Website" },
  { key: "pos", label: "POS" },
  { key: "print", label: "Print" },
];

const POS_TEMPLATES = {
  standard: "Standard - scan bar, category chips, bill table and a Quick Add row",
  compact: "Compact - scan bar and a tall bill list only; best for barcode scanners",
  touch: "Touch - large product tiles first, bigger buttons; best for touch screens",
  terminal: "Terminal - full screen with its own top bar, category rail, product grid and bottom action bar; best for a dedicated counter screen",
};

export default function General() {
  const [settings, setSettings] = useState(null);
  // ?section=notifications opens that tab (the bell's "Manage alerts" link).
  const [section, setSection] = usePageState("section", () => {
    const asked = new URLSearchParams(window.location.search).get("section");
    return SECTIONS.some((s) => s.key === asked) ? asked : "company";
  });
  const location = useLocation();
  useEffect(() => {
    const asked = new URLSearchParams(location.search).get("section");
    if (SECTIONS.some((s) => s.key === asked)) setSection(asked);
  }, [location.search]);
  const [draft, setDraft] = useState({});
  // Settings -> Print has two sets of formats: the online-order invoice and
  // the POS (walk-in) bill. This picks which one the page is showing.
  const [printKind, setPrintKind] = usePageState("printKind", "pos");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api
      .get("/settings")
      .then((data) => {
        setSettings(data.settings);
        setDraft(data.settings[section] || {});
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (settings) setDraft(structuredClone(settings[section] || {}));
  }, [section, settings]);

  async function save() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const data = await api.patch(`/settings/${section}`, draft);
      setSettings(data.settings);
      setNotice("Saved");
      // The bell picks up a new alert sound at once, without a reload.
      if (section === "notifications") {
        window.dispatchEvent(new CustomEvent("hb:alert-sound", { detail: data.settings?.notifications?.alertSound }));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading)
    return (
      <div className="page">
        <Loading />
      </div>
    );

  const set = (key) => (event) => {
    const value =
      event.target.type === "checkbox"
        ? event.target.checked
        : event.target.type === "number"
          ? Number(event.target.value)
          : event.target.value;
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const setNested = (parent, key) => (event) => {
    const value =
      event.target.type === "checkbox"
        ? event.target.checked
        : event.target.value;
    setDraft((d) => ({
      ...d,
      [parent]: { ...(d[parent] || {}), [key]: value },
    }));
  };

  // Money fields are stored in paise; the form works in rupees.
  const money = (key) => ({
    type: "number",
    value: (draft[key] || 0) / 100,
    onChange: (e) =>
      setDraft((d) => ({
        ...d,
        [key]: Math.round(Number(e.target.value) * 100),
      })),
  });

  // On/off rows, top-level or inside a nested block (channels, abandoned cart…).
  const flag = (key, title) => (
    <SwitchRow checked={Boolean(draft[key])} onChange={(v) => setDraft((d) => ({ ...d, [key]: v }))} title={title} />
  );
  const nestedFlag = (parent, key, title) => (
    <SwitchRow
      checked={Boolean(draft[parent]?.[key])}
      onChange={(v) => setDraft((d) => ({ ...d, [parent]: { ...(d[parent] || {}), [key]: v } }))}
      title={title}
    />
  );
  const nestedNumber = (parent, key, fallback) => ({
    type: "number",
    value: draft[parent]?.[key] ?? fallback,
    onChange: (e) => setDraft((d) => ({ ...d, [parent]: { ...(d[parent] || {}), [key]: Number(e.target.value) } })),
  });

  return (
    <div className="page products-page settings-page">
      <div className="page-head">
        <div>
          <h1>General settings</h1>
        </div>
      </div>

      <Banner tone="error">{error}</Banner>
      <Banner tone="ok">{notice}</Banner>

      <Tabs tabs={SECTIONS} active={section} onChange={setSection} />

      <div className="offer-main settings-main">
        {section === "company" ? (
          <>
            <FormSection step="1" title="Business">
              <div className="grid cols-2">
                <Field label="Trading name">
                  <input type="text" value={draft.name || ""} onChange={set("name")} />
                </Field>
                <Field label="Legal name">
                  <input type="text" value={draft.legalName || ""} onChange={set("legalName")} />
                </Field>
              </div>
              <div className="grid cols-2">
                <Field label="GSTIN">
                  <input type="text" className="mono" value={draft.gstin || ""} onChange={set("gstin")} />
                </Field>
                <Field label="FSSAI licence">
                  <input type="text" className="mono" value={draft.fssai || ""} onChange={set("fssai")} />
                </Field>
              </div>
            </FormSection>
            <FormSection step="2" title="Contact">
              <div className="grid cols-2">
                <Field label="Support phone">
                  <input type="text" value={draft.supportPhone || ""} onChange={set("supportPhone")} />
                </Field>
                <Field label="Support email">
                  <input type="text" value={draft.supportEmail || ""} onChange={set("supportEmail")} />
                </Field>
              </div>
              <Field label="Address">
                <textarea rows={3} value={draft.address || ""} onChange={set("address")} />
              </Field>
            </FormSection>
          </>
        ) : null}

        {section === "payment" ? (
          <>
            <FormSection step="1" title="Ways to pay">
              {flag("codEnabled", "Cash on delivery")}
              {flag("onlineEnabled", "Online payment")}
              {flag("allowWallet", "Allow wallet at checkout")}
              {flag("allowLoyalty", "Allow points at checkout")}
            </FormSection>
            <FormSection step="2" title="Gateway & refunds">
              <Field label="Gateway">
                <Segmented
                  value={draft.provider || "none"}
                  onChange={(v) => setDraft((d) => ({ ...d, provider: v }))}
                  options={[
                    { value: "none", label: "None" },
                    { value: "razorpay", label: "Razorpay" },
                    { value: "stripe", label: "Stripe" },
                  ]}
                />
              </Field>
              {flag("autoRefundToWallet", "Refund to wallet by default (instant)")}
              <Banner tone="info">
                Without gateway keys, checkout falls back to cash on delivery.
              </Banner>
            </FormSection>
          </>
        ) : null}

        {section === "loyalty" ? (
          <>
            <FormSection step="1" title="Programme">
              {flag("enabled", "Loyalty points are running")}
            </FormSection>
            <FormSection step="2" title="Earning & redeeming">
              <div className="grid cols-3">
                <Field label="Rupees per point">
                  <Affix prefix="₹">
                    <input type="number" value={draft.rupeesPerPoint ?? 100} onChange={set("rupeesPerPoint")} />
                  </Affix>
                </Field>
                <Field label="Point value">
                  <Affix suffix="paise">
                    <input type="number" value={draft.pointValuePaise ?? 10} onChange={set("pointValuePaise")} />
                  </Affix>
                </Field>
                <Field label="Minimum to redeem">
                  <Affix suffix="points">
                    <input type="number" value={draft.minPointsToRedeem ?? 0} onChange={set("minPointsToRedeem")} />
                  </Affix>
                </Field>
                <Field label="Max share of an order">
                  <Affix suffix="%">
                    <input type="number" value={draft.maxRedeemPctOfOrder ?? 0} onChange={set("maxRedeemPctOfOrder")} />
                  </Affix>
                </Field>
                <Field label="Points expire after">
                  <Affix suffix="days">
                    <input type="number" value={draft.expiryDays ?? 0} onChange={set("expiryDays")} />
                  </Affix>
                </Field>
              </div>
            </FormSection>
          </>
        ) : null}

        {section === "referral" ? (
          <>
            <FormSection step="1" title="Programme">
              {flag("enabled", "Referrals are running")}
            </FormSection>
            <FormSection step="2" title="Rewards">
              <div className="grid cols-3">
                <Field label="Reward to the referrer">
                  <Affix prefix="₹"><input {...money("referrerReward")} /></Affix>
                </Field>
                <Field label="Reward to the friend">
                  <Affix prefix="₹"><input {...money("refereeReward")} /></Affix>
                </Field>
                <Field label="Minimum first order">
                  <Affix prefix="₹"><input {...money("minFirstOrderValue")} /></Affix>
                </Field>
              </div>
              <Banner tone="info">
                Rewards are paid when the friend's first order is{" "}
                <strong>delivered</strong>, not when they sign up.
              </Banner>
            </FormSection>
          </>
        ) : null}

        {section === "delivery" ? (
          <>
            <FormSection step="1" title="Delivery options">
              {flag("slotsEnabled", "Let customers choose a delivery slot")}
              {flag("liveTrackingEnabled", "Live rider tracking")}
              <div className="grid cols-3">
                <Field label="Open slots this many days ahead">
                  <Affix suffix="days">
                    <input type="number" value={draft.slotDays ?? 3} onChange={set("slotDays")} />
                  </Affix>
                </Field>
              </div>
            </FormSection>
            <FormSection step="2" title="Proof at handover">
              {flag("otpRequired", "Require a handover OTP")}
              {flag("proofPhotoRequired", "Require a photo at handover")}
              {flag("proofSignatureRequired", "Require a signature")}
            </FormSection>
          </>
        ) : null}

        {section === "notifications" ? (
          <>
            <FormSection step="1" title="New-order alerts (this device)">
              <DeviceAlerts />
            </FormSection>

            <FormSection step="2" title="Channels">
              <div className="type-grid">
                {["push", "sms", "email", "whatsapp"].map((channel) => {
                  const on = Boolean(draft.channels?.[channel]);
                  return (
                    <button
                      key={channel}
                      type="button"
                      aria-pressed={on}
                      className={`type-tile${on ? " on" : ""}`}
                      onClick={() =>
                        setDraft((d) => ({ ...d, channels: { ...(d.channels || {}), [channel]: !on } }))
                      }
                    >
                      <span className="type-glyph">{on ? "✓" : "+"}</span>
                      <strong style={{ textTransform: "capitalize" }}>{channel === "sms" ? "SMS" : channel}</strong>
                    </button>
                  );
                })}
              </div>
            </FormSection>

            <FormSection step="3" title="Order alert sound">
              <AlertSoundPicker
                value={alertConfig(draft.alertSound)}
                onChange={(alertSound) => setDraft((d) => ({ ...d, alertSound }))}
              />
            </FormSection>

            <FormSection step="4" title="Abandoned cart">
              {nestedFlag("abandonedCart", "enabled", "Nudge customers who leave something in the cart")}
              <div className="grid cols-3">
                <Field label="First nudge after">
                  <Affix suffix="min"><input {...nestedNumber("abandonedCart", "firstReminderMinutes", 30)} /></Affix>
                </Field>
                <Field label="Second nudge after">
                  <Affix suffix="hours"><input {...nestedNumber("abandonedCart", "secondReminderHours", 6)} /></Affix>
                </Field>
                <Field label="Coupon in the second nudge">
                  <input
                    type="text"
                    className="mono"
                    value={draft.abandonedCart?.secondReminderCoupon || ""}
                    onChange={setNested("abandonedCart", "secondReminderCoupon")}
                  />
                </Field>
              </div>
            </FormSection>

            <FormSection step="5" title="Win back">
              {nestedFlag("winBack", "enabled", "Message customers who have not ordered in a while")}
              <div className="grid cols-3">
                <Field label="Inactive for">
                  <Affix suffix="days"><input {...nestedNumber("winBack", "inactiveDays", 30)} /></Affix>
                </Field>
              </div>
            </FormSection>

            <FormSection step="6" title="Staff alerts">
              {flag("lowStockAlerts", "Alert staff when stock runs low")}
            </FormSection>
          </>
        ) : null}

        {section === "website" ? (
          <FormSection step="1" title="Product names">
            {(() => {
              // Tick any: English always shows; Tamil and Tanglish each on or off.
              const on = draft.tamilNames !== false;
              const style = draft.nameStyle || "tamil";
              const tamil = typeof draft.showTamil === "boolean" ? draft.showTamil : on && style === "tamil";
              const tanglish = typeof draft.showTanglish === "boolean" ? draft.showTanglish : on && style === "tanglish";
              const set = (patch) => setDraft((d) => ({ ...d, showTamil: tamil, showTanglish: tanglish, ...patch }));
              const example = ["Onion", tanglish ? " / vengaayam" : "", tamil ? " / வெங்காயம்" : ""].join("");
              return (
                <>
                  <div className="type-grid name-style-grid" role="group" aria-label="Names on the website">
                    <button type="button" className="type-tile on" disabled title="Always shown">
                      <span className="type-glyph">✓</span>
                      <strong>English</strong>
                      <span className="muted" style={{ fontSize: 12.5 }}>Onion · always shown</span>
                    </button>
                    {[
                      ["showTanglish", tanglish, "Tanglish", "vengaayam"],
                      ["showTamil", tamil, "Tamil", "வெங்காயம்"],
                    ].map(([key, checked, label, sample]) => (
                      <button
                        key={key}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        className={`type-tile${checked ? " on" : ""}`}
                        onClick={() => set({ [key]: !checked })}
                      >
                        <span className="type-glyph">{checked ? "✓" : "+"}</span>
                        <strong>{label}</strong>
                        <span className="muted" style={{ fontSize: 12.5 }}>{sample}</span>
                      </button>
                    ))}
                  </div>
                  <p className="name-style-preview">
                    On the website: <strong>{example}</strong>
                  </p>
                </>
              );
            })()}
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              Tick Tamil, Tanglish or both. Each product keeps all its names either way.
            </p>
          </FormSection>
        ) : null}

        {section === "app" ? (
          <>
            <FormSection step="1" title="Shop features">
              {flag("reviewsEnabled", "Reviews")}
              {flag("reviewsNeedApproval", "Hold reviews for approval")}
              {flag("wishlistEnabled", "Wishlist")}
              {flag("guestCheckoutEnabled", "Guest checkout")}
            </FormSection>
            <FormSection step="2" title="App version">
              <div className="grid cols-2">
                <Field label="Minimum supported app version">
                  <input type="text" className="mono" value={draft.minSupportedVersion || ""} onChange={set("minSupportedVersion")} placeholder="1.0.0" />
                </Field>
              </div>
            </FormSection>
            <FormSection step="3" title="Maintenance">
              {flag("maintenanceMode", "Maintenance mode — the apps show a message instead of the shop")}
              {draft.maintenanceMode ? (
                <Field label="What the message says">
                  <textarea rows={3} value={draft.maintenanceMessage || ""} onChange={set("maintenanceMessage")} />
                </Field>
              ) : null}
            </FormSection>
          </>
        ) : null}

        {section === "pos" ? (
          <>
          <FormSection step="1" title="Billing screen">
            <Field label="POS screen template" help={POS_TEMPLATES[draft.template || "standard"]}>
              <Select value={draft.template || "standard"} onChange={set("template")}>
                <option value="standard">Standard</option>
                <option value="compact">Compact</option>
                <option value="touch">Touch</option>
                <option value="terminal">Terminal (full screen)</option>
              </Select>
            </Field>
          </FormSection>
          <FormSection step="2" title="Send bill to customer">
            <Field
              label="After a bill is saved, send it to the customer by"
              help="Tick any. None ticked = bills are only printed."
            >
              {(() => {
                const via = Array.isArray(draft.sendBillVia)
                  ? draft.sendBillVia
                  : { off: [], sms: ["sms"], both: ["whatsapp", "sms"] }[draft.sendBill] || ["whatsapp"];
                const toggle = (key) =>
                  setDraft((d) => {
                    const cur = Array.isArray(d.sendBillVia) ? d.sendBillVia : via;
                    return { ...d, sendBillVia: cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key] };
                  });
                const all = ["whatsapp", "sms", "email"];
                return (
                  <div className="send-via">
                    {[
                      ["whatsapp", "WhatsApp"],
                      ["sms", "Message (SMS)"],
                      ["email", "Email"],
                    ].map(([key, label]) => (
                      <label key={key} className={`send-via-opt${via.includes(key) ? " on" : ""}`}>
                        <input type="checkbox" checked={via.includes(key)} onChange={() => toggle(key)} /> {label}
                      </label>
                    ))}
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => setDraft((d) => ({ ...d, sendBillVia: all.every((k) => via.includes(k)) ? [] : all }))}
                    >
                      {all.every((k) => via.includes(k)) ? "Clear all" : "Select all"}
                    </button>
                  </div>
                );
              })()}
            </Field>
          </FormSection>
          </>
        ) : null}

        {section === "print" ? (
          // One page: all templates in a column on the left, the live preview
          // of the picked one on the right.
          <FitToScreen className="print-layout">
            <div className="print-list" role="radiogroup" aria-label={printKind === "pos" ? "POS bill format" : "Invoice template"}>
              <div className="print-kind" role="tablist" aria-label="Which bill">
                <button type="button" role="tab" aria-selected={printKind === "pos"} className={printKind === "pos" ? "on" : ""} onClick={() => setPrintKind("pos")}>
                  POS bill
                </button>
                <button type="button" role="tab" aria-selected={printKind === "invoice"} className={printKind === "invoice" ? "on" : ""} onClick={() => setPrintKind("invoice")}>
                  Online invoice
                </button>
              </div>
              {(() => {
                // Font size of the 80mm / 58mm receipts: a preset or a size typed in.
                const tpl = printKind === "pos" ? draft.posTemplate || DEFAULT_POS_TEMPLATE : draft.invoiceTemplate || DEFAULT_TEMPLATE;
                const isReceipt = printKind === "pos" ? posBillPage(tpl) === "80mm" || posBillPage(tpl) === "58mm" : Boolean(INVOICE_TEMPLATES[tpl]?.receipt);
                if (!isReceipt) return null;
                const field = printKind === "pos" ? "posFontSize" : "invoiceFontSize";
                const value = draft[field] ?? RECEIPT_FONT.medium;
                const setSize = (v) => setDraft((d) => ({ ...d, [field]: v }));
                const clamp = (v) => Math.min(RECEIPT_FONT.max, Math.max(RECEIPT_FONT.min, Math.round(Number(v) || RECEIPT_FONT.medium)));
                return (
                  <div className="print-font">
                    <span className="print-font-label">Font size</span>
                    <div className="print-font-presets" role="radiogroup" aria-label="Font size">
                      {[["small", "Small"], ["medium", "Medium"], ["large", "Large"]].map(([k, label]) => (
                        <button key={k} type="button" role="radio" aria-checked={Number(value) === RECEIPT_FONT[k]} className={Number(value) === RECEIPT_FONT[k] ? "on" : ""} onClick={() => setSize(RECEIPT_FONT[k])}>
                          {label}
                        </button>
                      ))}
                    </div>
                    <label className="print-font-custom">
                      <span>Custom</span>
                      <button type="button" aria-label="Smaller" disabled={Number(value) <= RECEIPT_FONT.min} onClick={() => setSize(clamp(Number(value) - 1))}>−</button>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Font size in px"
                        value={value}
                        onChange={(e) => setSize(e.target.value.replace(/\D/g, "").slice(0, 2))}
                        onBlur={() => setSize(clamp(value))}
                      />
                      <button type="button" aria-label="Larger" disabled={Number(value) >= RECEIPT_FONT.max} onClick={() => setSize(clamp(Number(value) + 1))}>+</button>
                      <span>px</span>
                    </label>
                  </div>
                );
              })()}
              {(printKind === "pos" ? Object.entries(POS_BILL_CHOICES) : Object.entries(INVOICE_CHOICES)).map(([key, tpl]) => {
                const field = printKind === "pos" ? "posTemplate" : "invoiceTemplate";
                const fallback = printKind === "pos" ? DEFAULT_POS_TEMPLATE : DEFAULT_TEMPLATE;
                const on = (draft[field] || fallback) === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    title={tpl.description}
                    className={`print-item${on ? " on" : ""}`}
                    onClick={() => setDraft((d) => ({ ...d, [field]: key }))}
                  >
                    <span className="print-item-head">
                      <i className="print-dot" style={{ background: `rgb(${tpl.accent.join(",")})` }} />
                      <strong>{tpl.label}</strong>
                      {on && <span className="print-check" aria-hidden="true">✓</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            {printKind === "pos" ? (
              <InvoicePreview key="pos" pos template={draft.posTemplate || DEFAULT_POS_TEMPLATE} fontSize={draft.posFontSize} />
            ) : (
              <InvoicePreview key="invoice" template={draft.invoiceTemplate || DEFAULT_TEMPLATE} fontSize={draft.invoiceFontSize} />
            )}
          </FitToScreen>
        ) : null}

        <div className="settings-savebar">
          <button className="btn primary" disabled={saving} onClick={save}>
            {saving
              ? "Saving…"
              : `Save ${SECTIONS.find((s) => s.key === section)?.label.toLowerCase()} settings`}
          </button>
        </div>
      </div>
    </div>
  );
}

// Fills the screen from where it starts down to just above the sticky save
// bar, so the page itself never needs scrolling.
function FitToScreen({ className, children }) {
  const ref = useRef(null);
  const [height, setHeight] = useState(null);
  useEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      // Room left for the save bar (and its gap) under the panel.
      setHeight(Math.max(420, window.innerHeight - top - 96));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div ref={ref} className={className} style={height ? { height } : undefined}>
      {children}
    </div>
  );
}

// A scaled-down A4 page showing the chosen template with a sample order.
// "Fit" shrinks it until the whole page shows; the zoom buttons (bottom-right)
// scale from there, and only the preview area scrolls when zoomed in.
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

// On-screen widths of the POS bill pages (A4/A5 sheets, 80/58mm receipts).
const POS_PAGE_W = { A4: 820, A5: 600, "80mm": 380, "58mm": 300 };

function InvoicePreview({ template, pos = false, fontSize }) {
  const html = useMemo(() => {
    if (!pos) return invoiceHtml(sampleInvoice(template, fontSize));
    const sample = samplePosBill();
    return posBillHtml(sample.order, { ...sample.header, posFontSize: fontSize }, template);
  }, [template, pos, fontSize]);
  // POS bills are always measured to their real height, like a receipt.
  const receipt = pos ? posBillPage(template) !== "A4" || !INVOICE_TEMPLATES[template] : Boolean(INVOICE_TEMPLATES[template]?.receipt);
  // A4 pages use a fixed sheet; an 80mm bill is a narrow strip whose length
  // depends on its content, so it is measured once the frame has loaded.
  const [billH, setBillH] = useState(RECEIPT_H);
  const pageW = pos
    ? INVOICE_TEMPLATES[template]
      ? INVOICE_TEMPLATES[template].receipt ? RECEIPT_W : PAGE_W
      : POS_PAGE_W[POS_BILL_TEMPLATES[template]?.page] || 600
    : receipt ? (INVOICE_TEMPLATES[template]?.width === 58 ? POS_PAGE_W["58mm"] : RECEIPT_W) : PAGE_W;
  const pageH = receipt ? billH : PAGE_H;
  const box = useRef(null);
  const [area, setArea] = useState(null); // inner size of the preview area
  const [zoom, setZoom] = useState(1); // multiple of `fit`
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(() => {
      // Inner size, less the padding round the page.
      setArea({ width: el.clientWidth - 24, height: el.clientHeight - 24 });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setZoom(1), [template]);
  // A bill is shown at full width (up to 100%) and scrolls if it is long;
  // an A4 page is scaled so the whole sheet fits.
  const fit = !area
    ? 0.5
    : receipt
      ? Math.max(0.3, Math.min(1, area.width / pageW, Math.max(area.height / pageH, 0.85)))
      : Math.max(0.15, Math.min(area.width / pageW, area.height / pageH));
  const measure = (event) => {
    if (!receipt) return;
    try {
      // The bill element's own height: the document's scrollHeight would
      // never drop below the frame's current height.
      const doc = event.currentTarget.contentDocument;
      const bill = doc?.querySelector(".rc") || (pos ? doc?.body : null);
      const h = bill?.getBoundingClientRect().height;
      if (h) setBillH(Math.ceil(h) + 4);
    } catch {
      // cross-origin or not ready: keep the default height
    }
  };

  const scale = fit * zoom;
  const step = (dir) =>
    setZoom((z) => {
      const i = ZOOM_STEPS.findIndex((s) => s >= z - 0.001);
      const next = ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, (i < 0 ? ZOOM_STEPS.length - 1 : i) + dir))];
      return next;
    });

  return (
    <div className="invoice-preview">
      <div className="invoice-scroll" ref={box}>
        <div className="invoice-page" style={{ width: pageW * scale, height: pageH * scale }}>
          <iframe
            title="Invoice preview"
            srcDoc={html}
            onLoad={measure}
            style={{ width: pageW, height: pageH, transform: `scale(${scale})` }}
          />
        </div>
      </div>
      <div className="zoom-ctl" role="group" aria-label="Preview zoom">
        <button type="button" onClick={() => step(-1)} disabled={zoom <= ZOOM_STEPS[0]} aria-label="Zoom out">−</button>
        <span className="zoom-val" aria-live="polite">{Math.round(scale * 100)}%</span>
        <button type="button" onClick={() => step(1)} disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} aria-label="Zoom in">+</button>
        <button type="button" className="zoom-fit" onClick={() => setZoom(1)} disabled={zoom === 1} title="Fit the whole page">Fit</button>
      </div>
    </div>
  );
}

const PAGE_W = 820;
const PAGE_H = 1100;
// 80mm counter bill: the bill's on-screen width (340px + padding) and a
// starting height until the real one is measured.
const RECEIPT_W = 380;
const RECEIPT_H = 900;

// Settings → Notifications: the sound the admin plays when an order comes in.
// Tap a sound to choose it (it plays once); volume and repeats below; "Test"
// plays the full alert as it will sound.
function AlertSoundPicker({ value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div className="alert-sound">
      <div className="alert-sound-grid" role="radiogroup" aria-label="Order alert sound">
        {ALERT_SOUNDS.map((s) => {
          const on = value.sound === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={on}
              className={`alert-sound-tile${on ? " on" : ""}`}
              onClick={() => {
                set({ sound: s.id });
                previewAlert({ ...value, sound: s.id, repeat: 1 });
              }}
            >
              <span className="alert-sound-play" aria-hidden="true">{on ? "✓" : "▶"}</span>
              <span className="alert-sound-text">
                <strong>{s.label}</strong>
                <span>{s.note}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="alert-sound-controls">
        <label className="alert-sound-volume">
          <span>Volume</span>
          <input
            type="range"
            min="10"
            max="100"
            step="10"
            value={value.volume}
            onChange={(e) => set({ volume: Number(e.target.value) })}
          />
          <b>{value.volume}%</b>
        </label>
        <label className="alert-sound-repeat">
          <span>Play</span>
          <select
            value={value.continuous ? "keep" : value.repeat}
            onChange={(e) =>
              set(e.target.value === "keep" ? { continuous: true } : { continuous: false, repeat: Number(e.target.value) })
            }
          >
            <option value="keep">until the order is opened</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "once" : `${n} times`}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn" onClick={() => previewAlert(value)}>
          🔊 Test alert
        </button>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>
        {value.continuous
          ? "Keeps ringing until someone opens the new order in the admin. With the admin closed, the notification repeats every 30 seconds for up to 30 minutes."
          : "Plays when a new order arrives."}{" "}
        Click Save to keep it.
      </p>
    </div>
  );
}
