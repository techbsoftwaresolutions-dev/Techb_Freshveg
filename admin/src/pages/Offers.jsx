import { usePageState } from "../lib/pageState";
import DatePicker from "../components/DatePicker";
import Select from "../components/Select";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import FormRoute from "../components/FormRoute";
import { useAuth } from "../context/AuthContext";
import { Banner, Card, Empty, Field, Loading, Modal, Pagination, Pill, Table, rupees, ChipDropdown, chipPairs } from "../components/ui";
import { Affix, FormSection as OfferSection, Segmented, SwitchRow } from "../components/FormKit";

// One screen covers both auto-applied offers and coupons, because the engine
// treats them as one thing — the only difference is whether a code is needed.

const blank = {
  title: "",
  description: "",
  badge: "",
  image: "",
  requiresCode: false,
  code: "",
  type: "percentage",
  conditions: { minCartValue: 0, categories: [], firstOrderOnly: false },
  reward: { discountPct: 0, maxDiscount: 0, discountAmount: 0 },
  schedule: { endsAt: "" },
  status: "draft",
  combinable: false,
  priority: 0,
  limits: { perCustomer: 0, totalUses: 0 },
};

// The date-time picker works in "YYYY-MM-DDTHH:mm" in local time, not
// the ISO string the API stores — these two just convert between them.
function toLocalInputValue(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalInputValue(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export default function Offers() {
  const { can } = useAuth();
  const editable = can("marketing.manage");

  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = usePageState("page", 1);
  const [limit, setLimit] = usePageState("limit", 20);
  const [status, setStatus] = usePageState("status", "");
  const [kind, setKind] = usePageState("kind", "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = () =>
    api
      .get("/marketing/offers", { limit, page, ...(status ? { status } : {}), ...(kind ? { kind } : {}) })
      .then((data) => {
        setItems(data.items);
        setMeta(data.meta);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    setLoading(true);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, limit, status, kind]);

  async function toggle(offer) {
    setBusyId(offer.id);
    setError("");
    try {
      await api.patch(`/marketing/offers/${offer.id}`, { status: offer.status === "active" ? "paused" : "active" });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  if (loading && !items.length && !status && !kind) return <div className="page"><Loading /></div>;

  return (
    <div className="page products-page offers-page">
      <div className="page-head">
        <div>
          <h1>Offers & Coupons</h1>
        </div>
        {editable && (
          <button className="btn primary" onClick={() => navigate("/marketing/offers/new")}>
            + New offer
          </button>
        )}
      </div>

      <Banner tone="error">{error}</Banner>

      <div className="toolbar products-filters">
        <ChipDropdown ariaLabel="Status" options={chipPairs([["", "All"], ["active", "Active"], ["draft", "Draft"], ["paused", "Paused"]])} value={status} onChange={(v) => { setStatus(v); setPage(1); }} />
        <span className="spacer" />
        <ChipDropdown small ariaLabel="Kind" options={chipPairs([["", "Any type"], ["offer", "Auto offers"], ["coupon", "Coupons"]])} value={kind} onChange={(v) => { setKind(v); setPage(1); }} />
      </div>

      <Card tight>
        <Table
          title="Offers"
          columns={[
            {
              key: "title",
              label: "Offer",
              render: (row) => (
                <div className="offer-cell">
                  <OfferIcon row={row} />
                  <div className="stack">
                    <span className="row-title">
                      {row.title}
                      {row.badge ? <span className="offer-mini-badge">{row.badge}</span> : null}
                    </span>
                    <span className="row-sub">{row.description}</span>
                  </div>
                </div>
              ),
            },
            {
              key: "code",
              label: "Code",
              render: (row) =>
                row.requiresCode ? <span className="tag">{row.code}</span> : <span className="faint">auto</span>,
            },
            {
              key: "type",
              label: "Reward",
              render: (row) => <span className="reward-pill">{describeReward(row)}</span>,
            },
            {
              key: "conditions",
              label: "Applies when",
              render: (row) => <span className="muted">{describeConditions(row)}</span>,
            },
            {
              key: "used",
              label: "Used",
              align: "right",
              render: (row) => {
                const used = row.limits?.usedCount || 0;
                const cap = row.limits?.totalUses || 0;
                return (
                  <span className="used-cell">
                    <strong>{used}</strong>
                    {cap ? <span className="faint"> / {cap}</span> : null}
                    {cap ? (
                      <span className="level-bar" aria-hidden="true" style={{ width: 70, marginTop: 4 }}>
                        <span className="level-fill" style={{ width: `${Math.min(100, Math.round((used / cap) * 100))}%` }} />
                      </span>
                    ) : null}
                  </span>
                );
              },
            },
            {
              key: "status",
              label: "Status",
              render: (row) =>
                row.status !== "active" ? (
                  <Pill tone={row.status === "draft" ? "warn" : undefined}>{row.status}</Pill>
                ) : row.isLive ? (
                  <Pill tone="ok">Running</Pill>
                ) : (
                  // Active but outside its schedule — a weekend coupon on a
                  // Tuesday. Worth showing distinctly, or it looks broken.
                  <Pill tone="info">Scheduled</Pill>
                ),
            },
            ...(editable
              ? [
                  {
                    key: "actions",
                    label: "",
                    align: "right",
                    sortable: false,
                    exportable: false,
                    render: (row) =>
                      row.status === "draft" ? null : (
                        <button
                          type="button"
                          className="btn sm"
                          disabled={busyId === row.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(row);
                          }}
                        >
                          {busyId === row.id ? "…" : row.status === "active" ? "Pause" : "Activate"}
                        </button>
                      ),
                  },
                ]
              : []),
          ]}
          rows={items}
          onRowClick={editable ? (row) => navigate(`/marketing/offers/${row.id}`) : undefined}
          empty={<Empty title="No offers yet" hint="Create one to start discounting." />}
        />
        <Pagination meta={meta} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} />
      </Card>

    </div>
  );
}

// /marketing/offers/new and /marketing/offers/:id — the offer form as a page.
export function OfferFormPage() {
  return (
    <FormRoute
      backTo="/marketing/offers"
      backLabel="Offers & Coupons"
      load={async (id) => {
        const [list, { tree }] = await Promise.all([
          id ? api.get("/marketing/offers", { limit: 100 }) : Promise.resolve({ items: [] }),
          api.get("/catalog/categories/tree", { status: "active" }),
        ]);
        const offer = id ? list.items.find((o) => o.id === id) : blank;
        return offer ? { value: structuredClone({ ...blank, ...offer }), categories: flatten(tree) } : null;
      }}
      render={({ value, categories }, back, { save, saving }) => (
        <OfferModal
          value={value}
          categories={categories}
          saving={saving}
          onClose={back}
          onSave={(draft) =>
            save(() =>
              draft.id ? api.patch(`/marketing/offers/${draft.id}`, draft) : api.post("/marketing/offers", draft)
            )
          }
        />
      )}
    />
  );
}

// The tile at the start of an offer row: the offer's photo when it has one that
// loads, otherwise the glyph for its type.
function OfferIcon({ row }) {
  const [broken, setBroken] = useState(false);
  if (row.image && !broken) {
    return (
      <span className={`offer-icon ${row.type}`} style={{ padding: 0, overflow: "hidden" }}>
        <img src={row.image} alt="" onError={() => setBroken(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </span>
    );
  }
  return <span className={`offer-icon ${row.type}`}>{OFFER_TYPES.find((t) => t.value === row.type)?.glyph || "%"}</span>;
}

// The photo on the offer's card on the storefront homepage. Optional — without
// one the card is text on its tint.
function OfferImageField({ value, onChange }) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [broken, setBroken] = useState(false);

  return (
    <Field label="Image">
      <div className="offer-image-row">
        {value && !broken ? (
          <div className="media-thumb" style={{ width: 96, height: 96 }}>
            <img key={value} src={value} alt="" onError={() => setBroken(true)} />
          </div>
        ) : value ? (
          <span className="offer-image-empty" title={value}>Link broken. Upload again</span>
        ) : (
          <span className="offer-image-empty" aria-hidden="true">No photo</span>
        )}
        <div className="inline" style={{ gap: 10, alignItems: "center" }}>
          <label className="btn sm" style={{ cursor: uploading ? "default" : "pointer", opacity: uploading ? 0.6 : 1 }}>
            {uploading ? "Uploading…" : value ? "Change photo" : "Upload photo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              style={{ display: "none" }}
              disabled={uploading}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setUploading(true);
                setUploadError("");
                try {
                  const result = await api.upload(file, "offers");
                  setBroken(false);
                  onChange(result.url);
                } catch (err) {
                  setUploadError(err.message);
                } finally {
                  setUploading(false);
                }
              }}
            />
          </label>
          {value ? (
            <button type="button" className="btn sm" onClick={() => onChange("")}>
              Remove
            </button>
          ) : null}
        </div>
      </div>
      {uploadError ? <span className="field-error" style={{ color: "var(--danger)", fontSize: 12 }}>{uploadError}</span> : null}
    </Field>
  );
}

function describeReward(offer) {
  const r = offer.reward || {};
  switch (offer.type) {
    case "percentage":
      return `${r.discountPct}% off${r.maxDiscount ? ` (max ${rupees(r.maxDiscount)})` : ""}`;
    case "fixed":
      return `${rupees(r.discountAmount)} off`;
    case "free_delivery":
      return "Free delivery";
    case "bogo":
      return `Buy ${r.buyQuantity} get ${r.getQuantity}`;
    case "cashback":
      return `${r.cashbackPct}% cashback`;
    case "free_item": {
      const gift = r.freeVariant && typeof r.freeVariant === "object" ? giftLabel(r.freeVariant) : "";
      const qty = r.getQuantity > 1 ? `${r.getQuantity} × ` : "";
      return gift ? `Free ${qty}${gift}` : "Free item";
    }
    default:
      return offer.type;
  }
}

function describeConditions(offer) {
  const c = offer.conditions || {};
  const parts = [];
  if (c.minCartValue) parts.push(`cart ≥ ${rupees(c.minCartValue)}`);
  if (c.minQuantity) parts.push(`${c.minQuantity}+ items`);
  if (c.categories?.length) parts.push(c.categories.map((x) => x.name || "category").join(", "));
  if (c.firstOrderOnly) parts.push("first order");
  return parts.join(" · ") || "any cart";
}

const OFFER_TYPES = [
  { value: "percentage", glyph: "%", label: "Percentage off" },
  { value: "fixed", glyph: "₹", label: "Fixed amount" },
  { value: "free_delivery", glyph: "→", label: "Free delivery" },
  { value: "bogo", glyph: "2+1", label: "Buy X get Y" },
  { value: "cashback", glyph: "↺", label: "Wallet cashback" },
  { value: "free_item", glyph: "🎁", label: "Free item" },
];

// "Cauliflower · 1 pc" — the gift as the admin sees it. Works on both the
// populated variant from the list and an option from the gift search.
function giftLabel(v) {
  const name = v.product?.name || v.name || "";
  const size = v.product ? v.name : v.variantName;
  // A size named after the product ("Cauliflower · Cauliflower") says nothing.
  const same = String(size || "").trim().toLowerCase() === String(name).trim().toLowerCase();
  return [name, same ? "" : size].filter(Boolean).join(" · ");
}

// Search-and-pick for the item a "free item" offer gives away.
function GiftPicker({ value, onChange }) {
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      api
        .get("/marketing/offers/gift-options", search.trim() ? { search: search.trim() } : {})
        .then((data) => !cancelled && (setOptions(data.items), setError("")))
        .catch((err) => !cancelled && setError(err.message))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search]);

  const selectedId = value ? value.id || value._id || value : "";
  const selected = value && typeof value === "object" ? value : options.find((o) => o.id === selectedId);

  return (
    <Field label="Free item" help="The product size given free when the offer applies. It is added to the order at ₹0 and taken from stock.">
      {selected ? (
        <div className="inline" style={{ gap: 10, alignItems: "center", marginBottom: 8 }}>
          <span className="tag">🎁 {giftLabel(selected)}</span>
          {selected.sellingPrice ? <span className="faint">worth {rupees(selected.sellingPrice)}</span> : null}
          <button type="button" className="btn sm" onClick={() => onChange(null)}>Change</button>
        </div>
      ) : (
        <>
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a product, e.g. Cauliflower" />
          {error ? <span className="field-error" style={{ color: "var(--danger)", fontSize: 12 }}>{error}</span> : null}
          <div className="pick-list" style={{ marginTop: 8, maxHeight: 220, overflowY: "auto" }}>
            {loading && !options.length ? <span className="faint">Searching…</span> : null}
            {!loading && !options.length ? <span className="faint">No products match.</span> : null}
            {options.map((o) => (
              <button key={o.id} type="button" className="pick-chip" onClick={() => onChange(o)}>
                {giftLabel(o)} <span className="faint">· {rupees(o.sellingPrice)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </Field>
  );
}

function OfferModal({ value, categories, saving, onClose, onSave }) {
  const [form, setForm] = useState(value);

  const set = (key, next) => setForm((f) => ({ ...f, [key]: next }));
  const setCondition = (key, next) => setForm((f) => ({ ...f, conditions: { ...f.conditions, [key]: next } }));
  const setReward = (key, next) => setForm((f) => ({ ...f, reward: { ...f.reward, [key]: next } }));
  const setSchedule = (key, next) => setForm((f) => ({ ...f, schedule: { ...f.schedule, [key]: next } }));

  const selectedCategories = (form.conditions.categories || []).map((c) => c.id || c);
  const toggleCategory = (id) =>
    setCondition(
      "categories",
      selectedCategories.includes(id) ? selectedCategories.filter((x) => x !== id) : [...selectedCategories, id]
    );

  const rupeeValue = (paise) => (paise ? paise / 100 : "");
  const toPaise = (text) => Math.round(Number(text || 0) * 100);
  const rewardText = describeReward({ type: form.type, reward: form.reward });
  const conditionText = describeConditions({
    conditions: {
      ...form.conditions,
      categories: selectedCategories.map((id) => ({ name: categories.find((c) => c.id === id)?.rawName })),
    },
  });

  // Why "Save offer" is greyed out, said next to it.
  const missing = !form.title.trim()
    ? "Enter a title to save"
    : form.requiresCode && !form.code.trim()
      ? "Enter a coupon code to save"
      : form.type === "free_item" && !form.reward.freeVariant
        ? "Pick the free item (Reward section) to save"
        : "";

  return (
    <Modal
      title={form.id ? form.title : "New offer"}
      onClose={onClose}
      wide
      footer={
        <>
          {missing ? <span className="faint" style={{ marginRight: "auto" }}>{missing}</span> : null}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            title={missing || undefined}
            disabled={saving || Boolean(missing)}
            onClick={() =>
              onSave({
                ...(({ isLive, id: _id, createdAt, updatedAt, ...rest }) => rest)(form),
                ...(form.id ? { id: form.id } : {}),
                conditions: { ...form.conditions, categories: selectedCategories },
                reward: {
                  ...form.reward,
                  // Only the gift's id is stored.
                  freeVariant: form.type === "free_item" ? form.reward.freeVariant?.id || form.reward.freeVariant?._id || form.reward.freeVariant || null : null,
                },
                schedule: { ...form.schedule, endsAt: fromLocalInputValue(form.schedule?.endsAt) },
              })
            }
          >
            {saving ? "Saving…" : "Save offer"}
          </button>
        </>
      }
    >
      <div className="offer-layout">
        <div className="offer-main">
          <OfferSection step="1" title="The basics">
            <div className="grid cols-2">
              <Field label="Title">
                <input type="text" autoFocus value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Weekend Grocery Sale" />
              </Field>
              <Field label="Badge">
                <input type="text" value={form.badge} onChange={(e) => set("badge", e.target.value)} placeholder="e.g. NEW" />
              </Field>
            </div>
            <Field label="Description">
              <input type="text" value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="One line about the offer" />
            </Field>
            <OfferImageField value={form.image || ""} onChange={(url) => set("image", url)} />
          </OfferSection>

          <OfferSection step="2" title="How it applies">
            <Segmented
              value={form.requiresCode ? "coupon" : "auto"}
              onChange={(v) => set("requiresCode", v === "coupon")}
              options={[
                { value: "auto", label: "Automatically" },
                { value: "coupon", label: "Customer enters a code" },
              ]}
            />
            {form.requiresCode ? (
              <Field label="Coupon code">
                <input
                  type="text"
                  className="mono coupon-input"
                  value={form.code}
                  placeholder="e.g. WELCOME50"
                  onChange={(e) => set("code", e.target.value.toUpperCase().replace(/\s/g, ""))}
                />
              </Field>
            ) : null}
          </OfferSection>

          <OfferSection step="3" title="Reward">
            <div className="type-grid" role="radiogroup" aria-label="Reward type">
              {OFFER_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={form.type === t.value}
                  className={`type-tile${form.type === t.value ? " on" : ""}`}
                  onClick={() => set("type", t.value)}
                >
                  <span className="type-glyph">{t.glyph}</span>
                  <strong>{t.label}</strong>
                </button>
              ))}
            </div>

            {form.type === "percentage" && (
              <div className="grid cols-2">
                <Field label="Discount">
                  <Affix suffix="%">
                    <input type="number" min="0" max="100" value={form.reward.discountPct || ""} onChange={(e) => setReward("discountPct", Number(e.target.value))} />
                  </Affix>
                </Field>
                <Field label="Maximum discount">
                  <Affix prefix="₹">
                    <input type="number" min="0" value={rupeeValue(form.reward.maxDiscount)} onChange={(e) => setReward("maxDiscount", toPaise(e.target.value))} />
                  </Affix>
                </Field>
              </div>
            )}

            {form.type === "fixed" && (
              <Field label="Discount amount">
                <Affix prefix="₹">
                  <input type="number" min="0" value={rupeeValue(form.reward.discountAmount)} onChange={(e) => setReward("discountAmount", toPaise(e.target.value))} />
                </Affix>
              </Field>
            )}

            {form.type === "bogo" && (
              <div className="grid cols-2">
                <Field label="Buy quantity">
                  <input type="number" min="1" value={form.reward.buyQuantity || 1} onChange={(e) => setReward("buyQuantity", Number(e.target.value))} />
                </Field>
                <Field label="Get free">
                  <input type="number" min="1" value={form.reward.getQuantity || 1} onChange={(e) => setReward("getQuantity", Number(e.target.value))} />
                </Field>
              </div>
            )}

            {form.type === "free_item" && (
              <>
                <GiftPicker value={form.reward.freeVariant || null} onChange={(v) => setReward("freeVariant", v)} />
                <Field label="Quantity given free">
                  <input type="number" min="1" value={form.reward.getQuantity || 1} onChange={(e) => setReward("getQuantity", Math.max(1, Number(e.target.value) || 1))} />
                </Field>
              </>
            )}

            {form.type === "cashback" && (
              <div className="grid cols-2">
                <Field label="Cashback">
                  <Affix suffix="%">
                    <input type="number" min="0" value={form.reward.cashbackPct || ""} onChange={(e) => setReward("cashbackPct", Number(e.target.value))} />
                  </Affix>
                </Field>
                <Field label="Maximum cashback">
                  <Affix prefix="₹">
                    <input type="number" min="0" value={rupeeValue(form.reward.cashbackMax)} onChange={(e) => setReward("cashbackMax", toPaise(e.target.value))} />
                  </Affix>
                </Field>
              </div>
            )}
          </OfferSection>

          <OfferSection step="4" title="Conditions">
            <Field label="Minimum cart value">
              <Affix prefix="₹">
                <input type="number" min="0" value={rupeeValue(form.conditions.minCartValue)} onChange={(e) => setCondition("minCartValue", toPaise(e.target.value))} placeholder="0" />
              </Affix>
            </Field>
            <Field label="Limit to categories">
              <div className="pick-list">
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={selectedCategories.includes(c.id)}
                    className={`pick-chip${selectedCategories.includes(c.id) ? " on" : ""}${c.depth ? " sub" : ""}`}
                    onClick={() => toggleCategory(c.id)}
                  >
                    {selectedCategories.includes(c.id) ? "✓ " : ""}
                    {c.rawName}
                  </button>
                ))}
              </div>
            </Field>
            <SwitchRow
              checked={Boolean(form.conditions.firstOrderOnly)}
              onChange={(v) => setCondition("firstOrderOnly", v)}
              title="First order only"
            />
          </OfferSection>

          <OfferSection step="5" title="Publication">
            <Field label="Status">
              <Segmented
                value={form.status}
                onChange={(v) => set("status", v)}
                options={[
                  { value: "draft", label: "Draft" },
                  { value: "active", label: "Active" },
                  { value: "paused", label: "Paused" },
                ]}
              />
            </Field>
            <div className="grid cols-2">
              <Field label="Flash sale ends at">
                <DatePicker withTime value={toLocalInputValue(form.schedule?.endsAt)} onChange={(next) => setSchedule("endsAt", next)} />
              </Field>
              <Field label="Priority">
                <input type="number" value={form.priority} onChange={(e) => set("priority", Number(e.target.value))} />
              </Field>
            </div>
            <div className="grid cols-2">
              <Field label="Uses per customer" help="Coupons default to 1. Enter a higher number to allow repeat use.">
                <input
                  type="number"
                  min="0"
                  value={form.limits?.perCustomer || ""}
                  placeholder="1"
                  onChange={(e) => setForm((f) => ({ ...f, limits: { ...f.limits, perCustomer: Math.max(0, Number(e.target.value) || 0) } }))}
                />
              </Field>
              <Field label="Total uses" help="Leave empty for unlimited.">
                <input
                  type="number"
                  min="0"
                  value={form.limits?.totalUses || ""}
                  placeholder="Unlimited"
                  onChange={(e) => setForm((f) => ({ ...f, limits: { ...f.limits, totalUses: Math.max(0, Number(e.target.value) || 0) } }))}
                />
              </Field>
            </div>
            <SwitchRow
              checked={Boolean(form.combinable)}
              onChange={(v) => set("combinable", v)}
              title="Can combine with other offers"
            />
          </OfferSection>
        </div>

        <aside className="offer-preview" aria-label="Preview">
          <span className="newcat-preview-label">Preview</span>
          <div className="offer-card-preview">
            {form.image ? <div className="offer-card-img" style={{ backgroundImage: `url(${form.image})` }} /> : null}
            <div className="offer-card-body">
              {form.badge ? <span className="offer-card-badge">{form.badge}</span> : null}
              <strong>{form.title.trim() || "Offer title"}</strong>
              <span className="offer-card-desc">{form.description.trim() || "A short line about the offer."}</span>
              <span className="offer-card-reward">{rewardText}</span>
              {form.requiresCode ? <span className="offer-card-code">Use code <b className="mono">{form.code || "CODE"}</b></span> : <span className="offer-card-code">Applied automatically</span>}
            </div>
          </div>
          <ul className="offer-facts">
            <li><span>Applies when</span><b>{conditionText}</b></li>
            <li><span>Status</span><b>{form.status}</b></li>
            <li><span>Stacking</span><b>{form.combinable ? "Combines with others" : "Stands alone"}</b></li>
          </ul>
        </aside>
      </div>
    </Modal>
  );
}

function flatten(nodes, depth = 0, out = []) {
  for (const node of nodes) {
    out.push({ id: node.id, name: `${"— ".repeat(depth)}${node.name}`, rawName: node.name, depth });
    if (node.children?.length) flatten(node.children, depth + 1, out);
  }
  return out;
}
