import { useGoBack } from "../../lib/pageState";
import Select from "../../components/Select";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { Banner, Card, Field, Loading, Pill, useConfirm } from "../../components/ui";
import SchemaForm from "../../components/SchemaForm";
import SelectMenu from "../../components/SelectMenu";
import { suggestDetails } from "./productAutofill";
import { toast } from "../../components/Toaster";

// This screen is the point of the whole engine. Pick a category and the rest
// of the form rebuilds itself from that category's resolved schema — which
// fields exist, which of them are required, which split the product into
// variants, and what the defaults are. Nothing below names a category.

const emptyProduct = {
  name: "",
  nameTa: "", // Tamil name, translated from the name
  nameTanglish: "", // the Tamil name in English letters ("vengaayam")
  showNameTa: true, // Active: shown on the website
  showNameTanglish: true,
  category: "",
  brand: "",
  shortDescription: "",
  description: "",
  seo: { title: "", description: "" }, // what Google shows; empty = generated from the name and price
  tags: [],
  status: "draft",
  isFeatured: false,
  offer: { kind: "", title: "", discountPct: "", details: "" },
  attributes: {},
  media: [],
};

// What "Duplicate product" carries over: everything the admin typed, none of
// what the system generated. Ids, slug, SKU and barcode are left out so the
// create API issues fresh ones; stock lives in its own collection and is never
// part of this payload, so the copy starts with none.
const VARIANT_SYSTEM_FIELDS = [
  "id", "_id", "product", "category", "categoryPath", "sku", "barcode", "axisKey",
  "totalStock", "inStock", "createdAt", "updatedAt", "discountPct", "savings", "unitPrice",
];

// What the offer dropdown sends: only the fields that belong to the chosen kind.
// With a "Discount" offer on the product, the MRP is the list price and the selling
// price is what is left after the discount — worked out here (to the whole rupee,
// like a shop's price tag) rather than typed twice. Prices are in paise.
function effectiveSelling(mrp, selling, pct) {
  if (!(pct > 0) || !(mrp > 0)) return selling;
  return Math.max(100, Math.round((mrp * (100 - pct)) / 100 / 100) * 100);
}

function offerPayload(offer = {}) {
  const kind = offer.kind || "";
  if (!kind) return { kind: "", title: "", details: "" };
  const pct = Number(offer.discountPct);
  return {
    kind,
    title: offer.title || "",
    details: kind === "combo" ? offer.details || "" : "",
    ...(kind === "discount" && offer.discountPct !== "" && Number.isFinite(pct) ? { discountPct: pct } : {}),
  };
}

function duplicateOf({ product, variants }) {
  const copy = {
    ...emptyProduct,
    name: product.name,
    nameTa: product.nameTa || "",
    nameTanglish: product.nameTanglish || "",
    showNameTa: product.showNameTa !== false,
    showNameTanglish: product.showNameTanglish !== false,
    category: product.category?.id || product.category,
    brand: product.brand?.id || product.brand || "",
    shortDescription: product.shortDescription || "",
    description: product.description || "",
    tags: product.tags || [],
    isFeatured: Boolean(product.isFeatured),
    offer: { ...emptyProduct.offer, ...(product.offer || {}) },
    attributes: product.attributes || {},
    media: (product.media || []).map((m) => ({ ...m })),
  };
  const copiedVariants = variants.map((v, i) => {
    const rest = { ...v };
    VARIANT_SYSTEM_FIELDS.forEach((key) => delete rest[key]);
    return {
      ...rest,
      _key: `new-${Date.now()}-${i}`,
      axis: Object.fromEntries((v.axisValues || []).map((a) => [a.code, a.value])),
    };
  });
  return { copy, copiedVariants };
}

// The red asterisk beside a mandatory field's label.
const Req = () => <span style={{ color: "var(--danger)" }}> *</span>;

export default function ProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const goBack = useGoBack("/catalog/products");
  const { can } = useAuth();
  const editable = can("catalog.manage");
  const isNew = id === "new";
  const [searchParams] = useSearchParams();
  const fromId = isNew ? searchParams.get("from") : null;
  const [basedOn, setBasedOn] = useState("");

  const [product, setProduct] = useState(emptyProduct);

  // New product: opening stock per pack (by its key), added once it is saved.

  const [openingStock, setOpeningStock] = useState({});

  const stockStoreRef = useRef("");

  // The Tamil name was set from the typed Tanglish name: don't translate over it.

  const [tamilFromTanglish, setTamilFromTanglish] = useState(false);
  // Which extra names the website shows at all (same rule as the storefront).
  const [siteNames, setSiteNames] = useState({ tamil: true, tanglish: true });
  useEffect(() => {
    api
      .get("/settings/public")
      .then(({ settings }) => {
        const w = settings?.website || {};
        const on = w.tamilNames !== false;
        const style = w.nameStyle || "tamil";
        setSiteNames({
          tamil: typeof w.showTamil === "boolean" ? w.showTamil : on && style === "tamil",
          tanglish: typeof w.showTanglish === "boolean" ? w.showTanglish : on && style === "tanglish",
        });
      })
      .catch(() => {}); // only a hint
  }, []);
  const [variants, setVariants] = useState([]);
  const [schema, setSchema] = useState(null);
  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // State updates are not instant, so a quick double-click (or Save draft then
  // Publish) used to fire two requests and create the product twice. The ref
  // blocks the second one immediately; savedId makes any later save of a
  // brand-new product update it instead of creating another.
  const savingRef = useRef(false);
  const savedIdRef = useRef(null);
  // What was last saved (or loaded), as the JSON that would be sent; a save with
  // an identical payload is "already saved". Re-taken whenever baselineTick changes.
  const lastSavedRef = useRef(null);
  const [baselineTick, setBaselineTick] = useState(0);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [notice, setNotice] = useState("");
  // Flipped on the first failed save; from then on the checklist is re-run on
  // every edit, so each message disappears as soon as its field is filled in.
  const [submitted, setSubmitted] = useState(false);

  // A different route (new → saved product, or another product) starts clean.
  useEffect(() => {
    savingRef.current = false;
    savedIdRef.current = null;
  }, [id, isNew, fromId]);

  useEffect(() => {
    Promise.all([
      api.get("/catalog/categories/tree", { status: "active" }),
      api.get("/catalog/brands", { limit: 100 }),
      isNew && !fromId ? Promise.resolve(null) : api.get(`/catalog/products/${fromId || id}`),
    ])
      .then(([tree, brandData, detail]) => {
        setCategories(flatten(tree.tree));
        setBrands(brandData.items);
        if (detail && fromId) {
          const { copy, copiedVariants } = duplicateOf(detail);
          setProduct(copy);
          setVariants(copiedVariants);
          setSchema(detail.schema);
          setBasedOn(detail.product.name);
        } else if (detail) {
          setProduct({
            ...emptyProduct,
            ...detail.product,
            category: detail.product.category?.id || detail.product.category,
            brand: detail.product.brand?.id || detail.product.brand || "",
          });
          setVariants(detail.variants);
          setSchema(detail.schema);
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => {
        setLoading(false);
        lastSavedRef.current = null;
        setBaselineTick((t) => t + 1);
      });
  }, [id, isNew, fromId]);

  // Once the product has loaded (or just been saved) its current state is the baseline.
  useEffect(() => {
    if (isNew || loading || !baselineTick) return;
    // Raw: the prices as stored, so a discount not yet applied still counts as a change.
    lastSavedRef.current = JSON.stringify(buildPayload(false, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baselineTick, loading]);

  // Changing the category swaps the entire field set. Values whose field no
  // longer exists are dropped rather than sent to a schema that would reject
  // them.
  async function pickCategory(categoryId) {
    // A product filed under Combo Offers is a combo: open its combo fields.
    const isCombo = categories.find((c) => c.id === categoryId)?.slug === "combo-offers";
    setProduct((p) => ({
      ...p,
      category: categoryId,
      ...(isCombo && !p.offer?.kind ? { offer: { ...p.offer, kind: "combo" } } : {}),
    }));
    if (!categoryId) {
      setSchema(null);
      return;
    }
    try {
      const next = await api.get(`/catalog/categories/${categoryId}/schema`);
      setSchema(next);
      setProduct((p) => {
        const allowed = new Set(next.fields.map((f) => f.code));
        const kept = Object.fromEntries(
          Object.entries(p.attributes || {}).filter(([code]) => allowed.has(code))
        );
        return { ...p, attributes: kept };
      });
      // Seed one variant per axis combination the category implies, so a new
      // product is immediately sellable.
      // Rows that carry no price yet (the starter row, or ones pre-filled for the
      // previous category) belong to the old category's axes, so start fresh.
      setVariants((vs) =>
        !vs.length || vs.every((v) => !v.mrp && !v.sellingPrice) ? [blankVariant(next)] : vs
      );
    } catch (err) {
      setError(err.message);
    }
  }

  // Choices added or renamed inside a dropdown are saved to the attribute at
  // once, then shown everywhere this form lists them.
  const patchOptions = (code, change) =>
    setSchema((s) => {
      if (!s) return s;
      const fix = (f) => (f.code === code ? { ...f, options: change(f.options || []) } : f);
      return {
        ...s,
        fields: s.fields.map(fix),
        groups: s.groups.map((g) => ({ ...g, fields: g.fields.map(fix) })),
        variantAxes: s.variantAxes.map(fix),
      };
    });

  async function addOption(field, label) {
    const { option } = await api.post(`/catalog/attributes/${field.attributeId}/options`, { label });
    patchOptions(field.code, (list) => (list.some((o) => o.value === option.value) ? list : [...list, option]));
    return option.value;
  }

  async function renameOption(field, value, label) {
    const { option } = await api.patch(`/catalog/attributes/${field.attributeId}/options`, { value, label });
    patchOptions(field.code, (list) => list.map((o) => (o.value === value ? { ...o, label: option.label } : o)));
  }

  async function deleteOption(field, value) {
    await api.delete(`/catalog/attributes/${field.attributeId}/options/${encodeURIComponent(value)}`);
    patchOptions(field.code, (list) => list.filter((o) => o.value !== value));
    // Clear it from this form too, where it may be picked but not saved yet.
    setProduct((p) => {
      const now = p.attributes?.[field.code];
      const next = Array.isArray(now) ? now.filter((v) => v !== value) : now === value ? "" : now;
      return next === now ? p : { ...p, attributes: { ...p.attributes, [field.code]: next } };
    });
    setVariants((vs) =>
      vs.map((v) => (v.axis?.[field.code] === value ? { ...v, axis: { ...v.axis, [field.code]: "" } } : v))
    );
  }

  async function deleteBrand(brandId) {
    await api.delete(`/catalog/brands/${brandId}`);
    setBrands((list) => list.filter((b) => b.id !== brandId));
    setProduct((p) => (p.brand === brandId ? { ...p, brand: "" } : p));
  }

  async function addBrand(name) {
    const { brand } = await api.post("/catalog/brands", { name });
    setBrands((list) => [...list, brand]);
    return brand.id;
  }

  async function renameBrand(brandId, name) {
    const { brand } = await api.patch(`/catalog/brands/${brandId}`, { name });
    setBrands((list) => list.map((b) => (b.id === brandId ? { ...b, name: brand.name } : b)));
  }

  const axes = schema?.variantAxes || [];
  // The product's "Discount" offer %, when one is switched on — it sets every
  // variant's selling price from its MRP.
  const discountPct =
    product.offer?.kind === "discount" ? Math.min(99, Math.max(0, Number(product.offer.discountPct) || 0)) : 0;

  // The mandatory checklist. Returns { name, category, ..., variants: {i: {...}},
  // attributes: {code: msg} } — empty when everything required is filled in.
  function validate() {
    const errs = { variants: {}, attributes: {} };
    if (!product.name.trim()) errs.name = "Product name is required";
    if (!product.category) errs.category = "Select a category";
    if (!(product.shortDescription || "").trim()) errs.shortDescription = "Short description is required";
    if (!(product.media || []).length) errs.photos = "Add at least one product photo";

    if (!variants.length) errs.noVariants = "Add at least one variant with its price";
    variants.forEach((v, i) => {
      const row = {};
      if (!v.mrp || v.mrp <= 0) row.mrp = "Enter MRP";
      const selling = effectiveSelling(v.mrp, v.sellingPrice, discountPct);
      if (!selling || selling <= 0) row.sellingPrice = "Enter selling price";
      else if (v.mrp > 0 && selling > v.mrp) row.sellingPrice = "Cannot be more than MRP";
      if (Object.keys(row).length) errs.variants[i] = row;
    });

    for (const field of schema?.fields || []) {
      if (!field.required || field.scope !== "product" || field.isVariantAxis) continue;
      const value = product.attributes?.[field.code];
      const empty =
        value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
      if (empty) errs.attributes[field.code] = `${field.label} is required`;
    }
    return errs;
  }

  const hasErrors = (errs) =>
    Boolean(
      errs.name || errs.category || errs.shortDescription || errs.photos || errs.noVariants ||
        Object.keys(errs.variants).length || Object.keys(errs.attributes).length
    );

  const formErrors = submitted ? validate() : { variants: {}, attributes: {} };

  // Everything the server is sent for this product, as one object. Also what
  // "has anything changed since the last save?" compares.
  function buildPayload(publish, raw = false) {
    return {
      name: product.name,
      nameTa: (product.nameTa || "").trim(),
      nameTanglish: (product.nameTanglish || "").trim(),
      showNameTa: product.showNameTa !== false,
      showNameTanglish: product.showNameTanglish !== false,
      category: product.category,
      brand: product.brand || null,
      shortDescription: product.shortDescription,
      description: product.description,
      seo: { title: (product.seo?.title || "").trim(), description: (product.seo?.description || "").trim() },
      tags: product.tags,
      isFeatured: product.isFeatured,
      offer: offerPayload(product.offer),
      status: publish ? "active" : product.status,
      attributes: product.attributes,
      media: (product.media || []).map((m, index) => ({
        url: m.url,
        alt: m.alt || product.name,
        type: m.type || "image",
        seq: index,
        focalX: m.focalX ?? 50,
        focalY: m.focalY ?? 50,
      })),
      variants: variants.map((v) => {
        const axisValues = axes
          .map((axis) => ({
            code: axis.code,
            value: v.axis?.[axis.code] ?? "",
            label: axis.options?.find((o) => o.value === v.axis?.[axis.code])?.label,
          }))
          .filter((a) => a.value !== "");
        return {
          ...v,
          mrp: v.mrp ?? 0,
          sellingPrice: raw ? v.sellingPrice ?? 0 : effectiveSelling(v.mrp, v.sellingPrice ?? 0, discountPct),
          costPrice: v.costPrice ?? 0,
          weightGrams: v.weightGrams ?? 0,
          // A pack box left empty saves as 1 of its unit.
          packSize: {
            ...v.packSize,
            value: v.packSize?.value === "" || v.packSize?.value == null ? 1 : Number(v.packSize.value),
          },
          axisValues,
          // A variant with no name of its own is unreadable everywhere it's
          // listed alone (Stock panel, Inventory, order lines) — fall back
          // to its axis labels ("250 g") and, failing that, the product's
          // own name, so this is never blank.
          name:
            (v.name || "").trim() ||
            axisValues.map((a) => a.label || a.value).filter(Boolean).join(" / ") ||
            product.name,
        };
      }),
    };
  }

  async function save({ publish } = {}) {
    if (savingRef.current) return;
    const errs = validate();
    if (hasErrors(errs)) {
      setSubmitted(true);
      setNotice("");
      setError("Please fill in the required fields marked below — nothing was saved.");
      // Wait a tick so the inline messages exist, then bring the first one into view.
      setTimeout(() => {
        document.querySelector(".field .error, .photos-error, .variant-error")?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }, 50);
      return;
    }

    const payload = buildPayload(publish);

    // Nothing edited since the last save: say so instead of saving the same thing again.
    if (!isNew && lastSavedRef.current && JSON.stringify(payload) === lastSavedRef.current) {
      setNotice("");
      toast.info("Already saved");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setError("");
    setFieldErrors({});
    setNotice("");

    try {
      const existingId = isNew ? savedIdRef.current : id;
      const result = existingId
        ? await api.patch(`/catalog/products/${existingId}`, payload)
        : await api.post("/catalog/products", payload);

      setNotice("Saved");
      toast.success("Product saved");
      if (isNew) {
        // Stay locked: we are about to leave this page for the saved product.
        savedIdRef.current = result.product.id;
        // Opening stock typed in the Stock box before the first save: receive
        // it now that each pack has an id (packs come back in the same order).
        const store = stockStoreRef.current;
        const saved = result.variants || [];
        if (store && can("inventory.adjust")) {
          const jobs = variants
            .map((v, i) => ({ qty: Number(openingStock[v._key || v.id]) || 0, variant: saved[i]?.id }))
            .filter((j) => j.qty > 0 && j.variant)
            .map((j) =>
              api.post("/inventory/receive", { store, variant: j.variant, quantity: j.qty, reason: "Initial stock" })
            );
          const done = await Promise.allSettled(jobs);
          if (done.some((d) => d.status === "rejected")) toast.error("Product saved, but some stock wasn't added — add it in the Stock box.");
        }
        navigate(`/catalog/products/${result.product.id}`, { replace: true });
        return;
      } else {
        setProduct((p) => ({ ...p, ...result.product, category: product.category, brand: product.brand }));
        setVariants(result.variants);
        setBaselineTick((t) => t + 1);
      }
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
      // A 422 carries per-field messages; hand them to the schema form so they
      // render against the right inputs.
      if (err.details) setFieldErrors(err.details);
    } finally {
      // After creating a product we leave this page; keep the lock until then.
      if (!(isNew && savedIdRef.current)) savingRef.current = false;
      setSaving(false);
    }
  }

  // Choosing the Default pack of a saved product saves at once (it decides which
  // pack the website shows first), without saving any other edit on the page.
  async function saveDefaultPack(variant) {
    if (isNew || !variant?.id) return;
    try {
      const result = await api.patch(`/catalog/products/${id}/default-variant`, { variant: variant.id });
      // The saved state now has this default; other unsaved edits still count.
      if (lastSavedRef.current) {
        const base = JSON.parse(lastSavedRef.current);
        base.variants = (base.variants || []).map((v) => ({ ...v, isDefault: v.id === variant.id }));
        lastSavedRef.current = JSON.stringify(base);
      }
      const label = [variant.packSize?.value, variant.packSize?.unit].filter(Boolean).join(" ") || variant.name || "This pack";
      if (result?.inStock === false) {
        toast.error(`${label} is saved as the default, but it has no stock. The website shows another pack until you add stock.`);
      } else {
        toast.success(`${label} is now the default — shown first on the website`);
      }
    } catch (err) {
      toast.error(err.message);
    }
  }

  const categoryName = useMemo(
    () => categories.find((c) => c.id === product.category)?.rawName,
    [categories, product.category]
  );


  // New product: once a category is picked and a name typed, look the product up
  // (own catalogue → built-in guide → Open Food Facts) and fill what is still
  // empty. A field is only overwritten if it still holds what the last lookup
  // put there, so anything the admin typed or edited by hand is left alone.
  const lastAuto = useRef({});
  const productRef = useRef(product);
  productRef.current = product;
  const variantsRef = useRef(variants);
  variantsRef.current = variants;
  const [autoNote, setAutoNote] = useState(null);
  useEffect(() => {
    if (!isNew || fromId || !editable) return undefined;
    const name = product.name.trim();
    if (name.length < 3 || !product.category || !schema) {
      setAutoNote(null);
      return undefined;
    }
    let alive = true;
    setAutoNote({ state: "loading" });
    const timer = setTimeout(async () => {
      let found = null;
      try {
        found = await suggestDetails({ name, categoryId: product.category, categoryName, schema, brands });
      } catch {
        found = null;
      }
      if (!alive) return;
      if (!found) {
        setAutoNote(null);
        return;
      }
      const { patch } = found;
      const last = lastAuto.current;
      const isEmpty = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
      const free = (key, current) => isEmpty(current) || JSON.stringify(current) === JSON.stringify(last[key]);
      const current = productRef.current;
      const filled = [];
      const record = {};
      const changes = {};
      const put = (key, label, value) => {
        if (isEmpty(value) || !free(key, current[key])) return;
        changes[key] = value;
        record[key] = value;
        filled.push(label);
      };
      put("shortDescription", "short description", patch.shortDescription);
      put("description", "description", patch.description);
      put("tags", "tags", patch.tags);
      put("brand", "brand", patch.brand);
      put("media", "photo", patch.media);
      const attrs = { ...(current.attributes || {}) };
      let attrCount = 0;
      for (const [code, value] of Object.entries(patch.attributes || {})) {
        if (isEmpty(value) || !free(`attr:${code}`, attrs[code])) continue;
        attrs[code] = value;
        record[`attr:${code}`] = value;
        attrCount += 1;
      }
      if (attrCount) {
        changes.attributes = attrs;
        filled.push(`${attrCount} detail${attrCount > 1 ? "s" : ""}`);
      }
      lastAuto.current = { ...last, ...record };
      if (Object.keys(changes).length) setProduct((p) => ({ ...p, ...changes, attributes: changes.attributes ? { ...(p.attributes || {}), ...changes.attributes } : p.attributes }));
      const rows = found.variantRows || [];
      const sig = (list) => JSON.stringify(list.map((v) => [v.axis || {}, v.packSize?.value ?? null, v.packSize?.unit ?? null, v.weightGrams || 0]));
      const cur = variantsRef.current;
      const unpriced = cur.every((v) => !v.mrp && !v.sellingPrice);
      const starter = cur.length === 1 && !Object.keys(cur[0].axis || {}).length;
      // Replace the variant rows only while they are still untouched: the empty
      // starter row, or rows this lookup added earlier (no price typed since).
      if (unpriced && (starter || sig(cur) === last.variantsSig)) {
        if (rows.length) {
          const defaultAt = Math.min(rows.length - 1, Math.floor(rows.length / 2));
          const built = rows.map((row, i) => ({
            ...blankVariant(schema),
            _key: makeVariantKey(),
            axis: row.axis || {},
            ...(row.packSize?.value ? { packSize: row.packSize } : {}),
            ...(row.weightGrams ? { weightGrams: row.weightGrams } : {}),
            isDefault: i === defaultAt,
          }));
          setVariants(built);
          lastAuto.current.variantsSig = sig(built);
          filled.push(`${rows.length} pack size${rows.length > 1 ? "s" : ""}`);
        } else if (last.variantsSig) {
          setVariants([blankVariant(schema)]);
          lastAuto.current.variantsSig = "";
        }
      }
      setAutoNote(
        filled.length
          ? { state: "done", text: `Filled ${filled.join(", ")} from ${found.label}. Please check before saving.` }
          : { state: "kept", text: "Details are already filled in — nothing was changed." }
      );
    }, 800);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // The schema's category, not the schema: adding a choice must not re-run this.
  }, [product.name, product.category, schema?.category?.id]);

  if (loading) return <div className="page"><Loading /></div>;

  return (
    <div className="page product-page">
      <div className="page-head product-head">
        <div>
          <button type="button" className="product-crumb" onClick={goBack}>
            ← Back
          </button>
          <h1>{isNew ? "New product" : product.name || "Product"}</h1>
          {basedOn && <span className="faint" style={{ fontSize: 12 }}>Based on: {basedOn}</span>}
        </div>
        <div className="inline">
          {editable && !isNew && (
            <button className="btn ghost" onClick={() => navigate(`/catalog/products/new?from=${id}`)}>
              Duplicate product
            </button>
          )}
          {editable && (
            <>
              <button className="btn" disabled={saving || !product.category} onClick={() => save()}>
                {saving ? "Saving…" : "Save draft"}
              </button>
              <button
                className="btn primary"
                disabled={saving || !product.category || !product.name}
                onClick={() => save({ publish: true })}
              >
                Save & publish
              </button>
            </>
          )}
        </div>
      </div>

      <Banner tone="error">{error}</Banner>
      <Banner tone="ok">{notice}</Banner>

      <div className="grid split">
        <div style={{ display: "grid", gap: 14 }}>
          <Card title="Basics">
            {autoNote ? (
              <div className={`autofill-note ${autoNote.state}`} role="status">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 3v4M17 5h4" /></svg>
                <span>{autoNote.state === "loading" ? "Looking up product details…" : autoNote.text}</span>
              </div>
            ) : null}
            {/* English, Tamil and Tanglish names side by side, one line. */}
            <div className="grid cols-3">
              <Field label={<>Product name<Req /></>} error={formErrors.name}>
                <input
                  type="text"
                  value={product.name}
                  onChange={(e) => setProduct({ ...product, name: e.target.value })}
                  disabled={!editable}
                  placeholder="e.g. Tomato"
                />
              </Field>
              <TanglishName
                tamil={product.nameTa || ""}
                value={product.nameTanglish || ""}
                active={
                  <NameActive
                    kind="Tanglish"
                    allowed={siteNames.tanglish}
                    checked={product.showNameTanglish !== false}
                    onChange={(showNameTanglish) => setProduct((p) => ({ ...p, showNameTanglish }))}
                    disabled={!editable}
                  />
                }
                onChange={(nameTanglish) => setProduct((p) => ({ ...p, nameTanglish }))}
                onTamil={(nameTa) => {
                  setTamilFromTanglish(true);
                  setProduct((p) => ({ ...p, nameTa }));
                }}
                disabled={!editable}
              />
              <TamilName
                keep={tamilFromTanglish}
                onTranslate={() => setTamilFromTanglish(false)}
                name={product.name}
                value={product.nameTa || ""}
                active={
                  <NameActive
                    kind="Tamil"
                    allowed={siteNames.tamil}
                    checked={product.showNameTa !== false}
                    onChange={(showNameTa) => setProduct((p) => ({ ...p, showNameTa }))}
                    disabled={!editable}
                  />
                }
                onChange={(nameTa) => setProduct((p) => ({ ...p, nameTa }))}
                disabled={!editable}
              />
            </div>

            <div className="grid cols-2">
              <Field label={<>Category<Req /></>} error={formErrors.category}>
                <SelectMenu
                  value={product.category}
                  onChange={pickCategory}
                  disabled={!editable}
                  placeholder="Select a category"
                  searchable
                  options={categories.map((c) => ({ value: c.id, label: c.rawName, depth: c.depth }))}
                />
              </Field>
              <Field label="Brand">
                <SelectMenu
                  value={product.brand || ""}
                  onChange={(brand) => setProduct({ ...product, brand })}
                  disabled={!editable}
                  emptyLabel="No brand"
                  onCreate={editable ? addBrand : undefined}
                  onRename={editable ? renameBrand : undefined}
                  onDelete={editable ? deleteBrand : undefined}
                  createNoun="brand"
                  options={brands.map((b) => ({ value: b.id, label: b.name }))}
                />
              </Field>
            </div>

            <div className="grid">
              <Field label="Tags">
                <input
                  type="text"
                  value={(product.tags || []).join(", ")}
                  onChange={(e) =>
                    setProduct({
                      ...product,
                      tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean),
                    })
                  }
                  disabled={!editable}
                />
              </Field>
            </div>

            <Field label={<>Short description<Req /></>} error={formErrors.shortDescription}>
              <input
                type="text"
                value={product.shortDescription}
                onChange={(e) => setProduct({ ...product, shortDescription: e.target.value })}
                disabled={!editable}
              />
            </Field>
            <Field label="Description">
              <textarea
                value={product.description}
                onChange={(e) => setProduct({ ...product, description: e.target.value })}
                disabled={!editable}
              />
            </Field>
            <Field label="Google search title" help={`${(product.seo?.title || "").length}/60 characters. Leave empty to use \"Buy ${product.name || "this product"} online in Hosur\".`}>
              <input
                type="text"
                maxLength={70}
                value={product.seo?.title || ""}
                placeholder={`Buy ${product.name || "…"} online in Hosur`}
                onChange={(e) => setProduct({ ...product, seo: { ...(product.seo || {}), title: e.target.value } })}
                disabled={!editable}
              />
            </Field>
            <Field label="Google search description" help={`${(product.seo?.description || "").length}/160 characters. Leave empty to use the short description.`}>
              <textarea
                rows={2}
                maxLength={200}
                value={product.seo?.description || ""}
                onChange={(e) => setProduct({ ...product, seo: { ...(product.seo || {}), description: e.target.value } })}
                disabled={!editable}
              />
            </Field>
            <OfferField
              offer={{ ...emptyProduct.offer, ...(product.offer || {}) }}
              editable={editable}
              onChange={(offer) => setProduct({ ...product, offer })}
            />
            <label className="checkbox">
              <input
                type="checkbox"
                checked={product.isFeatured}
                onChange={(e) => setProduct({ ...product, isFeatured: e.target.checked })}
                disabled={!editable}
              />
              Feature on the app home screen
            </label>
          </Card>

          <MediaUploader
            media={product.media || []}
            requiredError={formErrors.photos}
            name={product.name}
            editable={editable}
            onChange={(next) =>
              setProduct((p) => ({ ...p, media: typeof next === "function" ? next(p.media || []) : next }))
            }
          />

          {schema && (
            <Card
              title={`Details for ${categoryName}`}
              actions={<span className="faint" style={{ fontSize: 12 }}>{schema.fields.length} fields</span>}
            >
              <SchemaForm
                groups={schema.groups}
                values={product.attributes || {}}
                errors={{ ...fieldErrors, ...formErrors.attributes }}
                onChange={(attributes) => setProduct({ ...product, attributes })}
                onAddOption={editable ? addOption : undefined}
                onRenameOption={editable ? renameOption : undefined}
                onDeleteOption={editable ? deleteOption : undefined}
              />
            </Card>
          )}

          {schema && (
            <VariantEditor
              axes={axes}
              variants={variants}
              schema={schema}
              editable={editable}
              errors={formErrors}
              discountPct={discountPct}
              onChange={setVariants}
              onAddOption={addOption}
              onRenameOption={renameOption}
              onDeleteOption={deleteOption}
              onDefault={saveDefaultPack}
            />
          )}
        </div>

        <div style={{ display: "grid", gap: 14 }}>

          {!isNew && (
            <Card title="Status">
              <Field label="Publication status">
                <SelectMenu
                  value={product.status}
                  onChange={(status) => setProduct({ ...product, status })}
                  disabled={!editable}
                  options={[
                    { value: "draft", label: "Draft", hint: "Not on the store" },
                    { value: "active", label: "Active", hint: "Live on the store" },
                    { value: "hidden", label: "Hidden", hint: "Direct link only" },
                    { value: "archived", label: "Archived", hint: "Retired" },
                  ]}
                />
              </Field>
              <div className="stack faint" style={{ fontSize: 12 }}>
                <span>Slug: {product.slug}</span>
                <span>Variants: {variants.length}</span>
              </div>
            </Card>
          )}

          {variants.length > 0 && (
            <StockCard
              productId={isNew ? null : id}
              variants={variants}
              editable={can("inventory.adjust")}
              opening={openingStock}
              onOpening={setOpeningStock}
              onStore={(store) => (stockStoreRef.current = store)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// A brand-new product has a category, photos and a price the moment it's
// saved, but nothing here ever asks how many are on the shelf — that lives
// in Inventory, keyed off a stock record that does not exist until someone
// receives a first batch. Without this card there is no way to give a fresh
// variant its opening stock short of the Inventory tab, which only lists
// variants that already have a record — so a brand-new one never appears
// there either. This closes that gap right where the gap is felt.
// 0 = out (red), up to 5 = low (amber), more = fine (green): as the products list.
const levelOf = (n) => (n <= 0 ? "out" : n <= 5 ? "low" : "ok");

export function StockCard({ productId, variants, editable, opening = {}, onOpening, onStore, onChanged }) {
  const [stores, setStores] = useState([]);
  const [store, setStore] = useState("");
  const [rows, setRows] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [receiving, setReceiving] = useState(null);
  const [qty, setQty] = useState({});

  useEffect(() => {
    api
      .get("/stores/public")
      .then(({ stores: list }) => {
        setStores(list);
        if (list.length) setStore(list[0].id);
        if (!list.length || !productId) setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    onStore?.(store);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  useEffect(() => {
    if (!store || !productId) return;
    setLoading(true);
    api
      .get("/inventory", { store, product: productId, limit: 100 })
      .then(({ items }) => {
        const byVariant = {};
        for (const row of items) byVariant[row.variant?.id || row.variant] = row;
        setRows(byVariant);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [store, productId]);

  // "− Remove": takes stock off (counted short, spoiled, taken back) through
  // the same stock adjustment the Inventory page uses, so it is logged as
  // usual. Stock held for open orders can't be removed.
  async function remove(variantId, all = false) {
    const quantity = all ? rows[variantId]?.available ?? 0 : Number(qty[variantId]);
    if (!quantity || quantity <= 0) return;
    const row = rows[variantId];
    const onHand = row?.onHand ?? 0;
    const free = row?.available ?? Math.max(0, onHand - (row?.reserved ?? 0));
    if (quantity > free) {
      setError(
        free > 0
          ? `Only ${free} can be removed — the rest is held for open orders.`
          : "Nothing to remove — there is no free stock."
      );
      return;
    }
    setReceiving(variantId);
    setError("");
    try {
      const { inventory } = await api.post("/inventory/adjust", {
        store,
        variant: variantId,
        quantity: onHand - quantity,
        reason: "Stock removed",
        note: `Removed ${quantity} from the product page`,
      });
      setRows((prev) => ({ ...prev, [variantId]: inventory }));
      setQty((prev) => ({ ...prev, [variantId]: "" }));
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setReceiving(null);
    }
  }

  async function receive(variantId) {
    const quantity = Number(qty[variantId]);
    if (!quantity || quantity <= 0) return;
    setReceiving(variantId);
    setError("");
    try {
      const { inventory } = await api.post("/inventory/receive", {
        store,
        variant: variantId,
        quantity,
        reason: "Initial stock",
      });
      setRows((prev) => ({ ...prev, [variantId]: inventory }));
      setQty((prev) => ({ ...prev, [variantId]: "" }));
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setReceiving(null);
    }
  }

  return (
    <Card
      title="Stock"
      actions={
        stores.length > 1 ? (
          <Select value={store} onChange={(e) => setStore(e.target.value)} style={{ fontSize: 12 }}>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        ) : null
      }
    >
      <Banner tone="error">{error}</Banner>
      {loading ? (
        <Loading />
      ) : (
        <div className="stock-list">
          {productId ? (
            // The whole product at a glance: the same number the products list shows.
            <div className="stock-total">
              <span>Total in stock</span>
              <strong className={`stock-level ${levelOf(variants.reduce((sum, v) => sum + (rows[v.id]?.available ?? 0), 0))}`}>
                {variants.reduce((sum, v) => sum + (rows[v.id]?.available ?? 0), 0)}
              </strong>
            </div>
          ) : null}
          {variants.map((variant) => {
            // Before a product is saved for the first time (or right after a
            // failed save), a freshly-added variant has no backend id yet —
            // fall back to its client-side _key so it still gets a row of
            // its own instead of colliding with any other unsaved variant.
            const rowKey = variant.id || variant._key;
            const row = variant.id ? rows[variant.id] : null;
            const available = row?.available ?? 0;
            const held = row?.reserved ?? 0;
            const busyRow = receiving === variant.id;
            const typed = Number(qty[rowKey]) > 0;
            return (
              <div key={rowKey} className="stock-item">
                <div className="stock-item-head">
                  <span className="stock-item-name">{variant.name || variant.sku || "Unnamed pack"}</span>
                  {productId ? (
                    variant.id ? (
                      <span className={`stock-count ${levelOf(available)}`}>
                        <strong>{available}</strong> in stock
                      </span>
                    ) : (
                      <span className="stock-count none">Not saved yet</span>
                    )
                  ) : (
                    <span className={`stock-count ${Number(opening[rowKey]) > 0 ? "ok" : "none"}`}>
                      <strong>{Number(opening[rowKey]) || 0}</strong> on save
                    </span>
                  )}
                </div>
                {held > 0 ? <span className="stock-item-held">{held} held for open orders</span> : null}

                {editable && !productId ? (
                  // New product: the opening stock, added when the product is saved.
                  <div className="stock-item-controls">
                    <input
                      type="number"
                      min="0"
                      placeholder="Opening stock"
                      value={opening[rowKey] || ""}
                      onChange={(e) => onOpening?.((prev) => ({ ...prev, [rowKey]: e.target.value }))}
                      aria-label={`Opening stock for ${variant.name || "this pack"}`}
                    />
                    <span className="stock-item-note">added on save</span>
                  </div>
                ) : editable && variant.id ? (
                  <>
                    <div className="stock-item-controls">
                      <input
                        type="number"
                        min="1"
                        placeholder="Qty"
                        value={qty[rowKey] || ""}
                        onChange={(e) => setQty((prev) => ({ ...prev, [rowKey]: e.target.value }))}
                        onKeyDown={(e) => {
                          // Enter adds (the usual case); never submits the product form.
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (typed && !busyRow) receive(variant.id);
                          }
                        }}
                        aria-label={`Quantity for ${variant.name || "this pack"}`}
                      />
                      <button
                        type="button"
                        className="stock-btn minus"
                        title={available > 0 ? "Take this many off the stock" : "Nothing in stock to remove"}
                        disabled={busyRow || !typed || available <= 0}
                        onClick={() => remove(variant.id)}
                      >
                        − Remove
                      </button>
                      <button
                        type="button"
                        className="stock-btn plus"
                        title="Add this many to the stock"
                        disabled={busyRow || !typed}
                        onClick={() => receive(variant.id)}
                      >
                        {busyRow ? "Saving…" : "+ Add"}
                      </button>
                    </div>
                    {available > 0 ? (
                      <button
                        type="button"
                        className="stock-clear-link"
                        disabled={busyRow}
                        title="Take all free stock off — shows as out of stock on the website"
                        onClick={() => remove(variant.id, true)}
                      >
                        Remove all ({available}) · make out of stock
                      </button>
                    ) : null}
                  </>
                ) : editable ? (
                  <span className="stock-item-note">Save the product first</span>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

let variantKeySeq = 0;
function makeVariantKey() {
  variantKeySeq += 1;
  return `new-${Date.now()}-${variantKeySeq}`;
}

function blankVariant(schema) {
  return {
    _key: makeVariantKey(),
    axis: {},
    sellingPrice: null,
    mrp: null,
    costPrice: null,
    packSize: { value: 1, unit: schema?.defaults?.unit || "pcs" },
    stepQty: schema?.defaults?.stepQty ?? 1,
    minOrderQty: schema?.defaults?.minOrderQty ?? 1,
    status: "active",
    isDefault: true,
  };
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

// The store shows a blank tile until a product has at least one photo — this
// is the only place that gap gets closed. Uploads go straight to the storage
// API and land in `media` as soon as each one finishes; nothing here is
// persisted until the product itself is saved.
const OFFER_KINDS = [
  { value: "", label: "No offer" },
  { value: "discount", label: "Discount" },
  { value: "special", label: "Special offer" },
  { value: "combo", label: "Combo offer" },
];

// An expandable "Offer" dropdown: pick a kind and the fields for it open below.
function OfferField({ offer, editable, onChange }) {
  const set = (patch) => onChange({ ...offer, ...patch });
  return (
    <div className="offer-field">
      <Field label="Offer">
        <Select value={offer.kind || ""} onChange={(e) => set({ kind: e.target.value })} disabled={!editable}>
          {OFFER_KINDS.map((k) => (
            <option key={k.value} value={k.value}>{k.label}</option>
          ))}
        </Select>
      </Field>

      {offer.kind ? (
        <div className="offer-panel">
          {offer.kind === "discount" ? (
            <Field label="Discount %">
              <input
                type="number"
                min="0"
                max="100"
                value={offer.discountPct ?? ""}
                onChange={(e) => set({ discountPct: e.target.value })}
                placeholder="e.g. 10"
                disabled={!editable}
              />
            </Field>
          ) : null}
          <Field label={offer.kind === "combo" ? "Combo name" : "Offer title"}>
            <input
              type="text"
              value={offer.title || ""}
              maxLength={60}
              onChange={(e) => set({ title: e.target.value })}
              placeholder={
                offer.kind === "combo" ? "e.g. Breakfast combo" : offer.kind === "special" ? "e.g. Festival special" : "Optional, e.g. Weekend deal"
              }
              disabled={!editable}
            />
          </Field>
          {offer.kind === "combo" ? (
            <Field label="What's in the combo">
              <input
                type="text"
                value={offer.details || ""}
                maxLength={200}
                onChange={(e) => set({ details: e.target.value })}
                placeholder="e.g. Milk 1 L + Bread + Butter 100 g"
                disabled={!editable}
              />
            </Field>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function MediaUploader({ media, name, editable, onChange, requiredError }) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  // Index of the photo whose options popup is open, or null.
  const [picked, setPicked] = useState(null);
  const [confirm, confirmDialog] = useConfirm();
  const [dragging, setDragging] = useState(false);
  // Drag-to-reorder: which thumbnail is being dragged, and which one it is over.
  const [dragIndex, setDragIndex] = useState(null);
  const [overIndex, setOverIndex] = useState(null);
  // An image is being dragged over the "Add" tile itself.
  const [addOver, setAddOver] = useState(false);
  const pickedItem = picked !== null ? media[picked] : null;

  // A file dropped slightly outside the zone would make the browser navigate
  // to the image and lose the unsaved form — swallow those drops.
  useEffect(() => {
    if (!editable) return undefined;
    const stop = (e) => {
      if (Array.from(e.dataTransfer?.types || []).includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, [editable]);

  useEffect(() => {
    if (picked === null) return undefined;
    const onKey = (e) => e.key === "Escape" && setPicked(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [picked]);

  // Any number of photos at once. Each file is checked and uploaded on its own,
  // a few at a time, so one bad file (wrong type, too big, a failed upload) is
  // reported by name and the rest are still added — it no longer throws away
  // the whole selection.
  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    setError("");
    setUploading(true);
    setProgress({ done: 0, total: files.length });

    const slots = new Array(files.length).fill(null);
    const problems = [];
    let done = 0;
    let next = 0;

    async function worker() {
      while (next < files.length) {
        const index = next;
        next += 1;
        const file = files[index];
        try {
          if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
            throw new Error("only JPEG, PNG, WebP and GIF images are accepted");
          }
          if (file.size > MAX_UPLOAD_BYTES) throw new Error("larger than 5 MB");
          const result = await api.upload(file, "products");
          slots[index] = { url: result.url, alt: name || "", type: "image" };
        } catch (err) {
          problems.push(`${file.name}: ${err.message}`);
        } finally {
          done += 1;
          setProgress({ done, total: files.length });
        }
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(3, files.length) }, worker));
      const uploaded = slots.filter(Boolean);
      // Functional update: add to whatever is there now, in the order picked.
      if (uploaded.length) onChange((current) => [...current, ...uploaded]);
      if (problems.length) {
        setError(
          `${uploaded.length ? `${uploaded.length} photo${uploaded.length === 1 ? "" : "s"} added. ` : ""}Not added — ${problems.join("; ")}`
        );
      } else if (uploaded.length > 1) {
        toast.success(`${uploaded.length} photos added`);
      }
    } finally {
      setUploading(false);
      setProgress(null);
    }
  }

  const remove = (index) => onChange(media.filter((_, i) => i !== index));

  const setFocal = (index, focalX, focalY) =>
    onChange(media.map((m, i) => (i === index ? { ...m, focalX, focalY } : m)));

  const FOCAL_POINTS = [
    [0, 0], [50, 0], [100, 0],
    [0, 50], [50, 50], [100, 50],
    [0, 100], [50, 100], [100, 100],
  ];

  // The first photo is what the storefront's card and gallery lead with, so
  // "make primary" is just moving an entry to the front of the array.
  const makePrimary = (index) => {
    if (index === 0) return;
    const next = [...media];
    const [picked] = next.splice(index, 1);
    next.unshift(picked);
    onChange(next);
  };

  // Move a photo to a new position (drop it onto another thumbnail). Dropping
  // on the first slot makes it the primary photo.
  const moveTo = (from, to) => {
    if (from === null || to === null || from === to) return;
    const next = [...media];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };
  const endReorder = () => { setDragIndex(null); setOverIndex(null); setAddOver(false); };
  // An outside drop: image files from the computer, or an image dragged from
  // another web page (arrives as a URL, which we fetch and upload).
  const hasOutsideImage = (e) => {
    if (dragIndex !== null) return false;
    const types = Array.from(e.dataTransfer?.types || []);
    return types.includes("Files") || types.includes("text/uri-list");
  };
  async function dropImages(dt) {
    if (dt.files && dt.files.length) return handleFiles(dt.files);
    const url = (dt.getData("text/uri-list") || dt.getData("text/plain") || "").split("\n")[0].trim();
    if (!/^https?:\/\//i.test(url)) return undefined;
    try {
      const blob = await (await fetch(url)).blob();
      const ext = (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
      return handleFiles([new File([blob], `image.${ext}`, { type: blob.type })]);
    } catch {
      setError("Couldn't read that image from the other page — save it to your computer and drop the file instead.");
      return undefined;
    }
  }

  return (
    <Card
      title={<h2>Photos<Req /></h2>}
    >
      {requiredError && !media.length && <div className="photos-error">{requiredError}</div>}
      <Banner tone="error">{error}</Banner>

      {pickedItem ? (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setPicked(null)}>
          <div className="modal photo-options" role="dialog" aria-modal="true" aria-label="Photo options">
            <header className="modal-head">
              <h2>Photo {picked + 1}{picked === 0 ? " · Primary" : ""}</h2>
              <button type="button" className="btn ghost sm" onClick={() => setPicked(null)} aria-label="Close">
                ✕
              </button>
            </header>
            <div className="modal-body">
              <div className="media-thumb photo-options-thumb">
                <img
                  src={pickedItem.url}
                  alt={pickedItem.alt || ""}
                  style={{ objectPosition: `${pickedItem.focalX ?? 50}% ${pickedItem.focalY ?? 50}%` }}
                />
                {/* Where the storefront card crops this photo from — only
                    matters once it's cropped to a square. */}
                <div className="media-focal-grid">
                  {FOCAL_POINTS.map(([fx, fy]) => (
                    <button
                      key={`${fx}-${fy}`}
                      type="button"
                      className={(pickedItem.focalX ?? 50) === fx && (pickedItem.focalY ?? 50) === fy ? "active" : ""}
                      aria-label={`Crop focus: ${fy === 0 ? "top" : fy === 100 ? "bottom" : "middle"} ${fx === 0 ? "left" : fx === 100 ? "right" : "center"}`}
                      onClick={() => setFocal(picked, fx, fy)}
                    />
                  ))}
                </div>
              </div>
            </div>
            <footer className="modal-foot">
              {picked !== 0 ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    makePrimary(picked);
                    setPicked(null);
                  }}
                >
                  Make primary
                </button>
              ) : null}
              <button
                type="button"
                className="btn danger"
                onClick={async () => {
                  const index = picked;
                  if (!(await confirm({ title: "Remove this photo?", confirmLabel: "Remove" }))) return;
                  remove(index);
                  setPicked(null);
                }}
              >
                Remove
              </button>
              <button type="button" className="btn primary" onClick={() => setPicked(null)}>
                Done
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      <div
        className={`photo-zone${dragging ? " dragging" : ""}`}
        onDragEnter={(e) => {
          if (!editable || !hasOutsideImage(e)) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragOver={(e) => {
          if (!editable || !hasOutsideImage(e)) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => { setDragging(false); setAddOver(false); }}
        onDrop={(e) => {
          if (!editable || !hasOutsideImage(e)) return;
          e.preventDefault();
          setDragging(false);
          setAddOver(false);
          dropImages(e.dataTransfer);
        }}
      >
      {media.length ? (
        <div className="media-grid">
          {media.map((item, index) => (
            <div
              key={`${item.url}-${index}`}
              className={`media-item${editable ? " draggable" : ""}${dragIndex === index ? " is-dragging" : ""}${overIndex === index && dragIndex !== null && dragIndex !== index ? " drop-target" : ""}`}
              draggable={editable && !uploading}
              onDragStart={(e) => {
                setDragIndex(index);
                e.dataTransfer.effectAllowed = "move";
                try { e.dataTransfer.setData("text/plain", String(index)); } catch { /* ignore */ }
              }}
              onDragOver={(e) => {
                if (dragIndex === null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (overIndex !== index) setOverIndex(index);
              }}
              onDrop={(e) => {
                if (dragIndex === null) return;
                e.preventDefault();
                e.stopPropagation();
                moveTo(dragIndex, index);
                endReorder();
              }}
              onDragEnd={endReorder}
            >
              {/* Click a photo to open its options: make it the main photo,
                  remove it, or choose where its crop is centred. */}
              <button
                type="button"
                className={`media-thumb media-thumb-btn${editable ? "" : " readonly"}`}
                onClick={() => editable && setPicked(index)}
                aria-label={editable ? `Photo ${index + 1} options` : `Photo ${index + 1}`}
                disabled={!editable}
              >
                <img
                  src={item.url}
                  alt={item.alt || ""}
                  draggable={false}
                  style={{ objectPosition: `${item.focalX ?? 50}% ${item.focalY ?? 50}%` }}
                />
                {index === 0 ? <span className="media-primary">Primary</span> : null}
              </button>
            </div>
          ))}
          {editable ? (
            <label
              className={`photo-add-tile${addOver ? " drag-over" : ""}`}
              title="Add more photos — or drop an image here"
              onDragEnter={(e) => {
                if (dragIndex === null && !hasOutsideImage(e)) return;
                e.preventDefault();
                setAddOver(true);
              }}
              onDragOver={(e) => {
                if (dragIndex === null && !hasOutsideImage(e)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = dragIndex !== null ? "move" : "copy";
                setAddOver(true);
              }}
              onDragLeave={() => setAddOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setAddOver(false);
                setDragging(false);
                if (dragIndex !== null) {
                  // A photo from the row dropped on Add: send it to the end.
                  moveTo(dragIndex, media.length - 1);
                  endReorder();
                } else if (hasOutsideImage(e)) {
                  dropImages(e.dataTransfer);
                }
              }}
            >
              <span>{uploading ? "…" : addOver ? "⤓" : "＋"}</span>
              {uploading ? (progress ? `${progress.done}/${progress.total}` : "Uploading") : addOver ? (dragIndex !== null ? "Move to end" : "Drop to add") : "Add"}
              <input
                type="file"
                accept={ACCEPTED_IMAGE_TYPES.join(",")}
                multiple
                hidden
                disabled={uploading}
                onChange={(e) => {
                  handleFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          ) : null}
        </div>
      ) : editable ? (
        <label className="photo-drop">
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 16l4-4 3 3 4-5 5 6" />
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <circle cx="9" cy="9" r="1.3" />
          </svg>
          <strong>{uploading ? `Uploading${progress ? ` ${progress.done} of ${progress.total}` : ""}…` : "Drag photos here, or click to choose (you can select many)"}</strong>
          <span>JPEG, PNG, WebP or GIF · the first photo is the primary one</span>
          <input
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(",")}
            multiple
            hidden
            disabled={uploading}
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      ) : null}
      </div>
      {confirmDialog}
    </Card>
  );
}

// Variants are a table, not a form: the axes are columns because the category
// decided what they are, so the editor has no fixed shape either.
// The Pack unit dropdown. The value is what is stored and shown on the website
// ("500 g", "1 kg"); search matches it. A unit already saved on a product that
// is not listed here is kept as an extra option rather than lost.
const PACK_UNITS = [
  "g", "kg", "ml", "l", "pcs", "dozen", "pack", "bunch", "box", "bottle",
  "packet", "pouch", "jar", "can", "tray", "bag", "nos", "pair", "sachet", "tin",
  "cup", "kit", "set",
];
// Shown spelled out in the admin ("Kilogram (kg)"); the short form is what is
// stored and what the website prints ("1 kg").
const UNIT_NAMES = {
  g: "Gram (g)", kg: "Kilogram (kg)", ml: "Millilitre (ml)", l: "Litre (l)", pcs: "Piece (pcs)",
  dozen: "Dozen", pack: "Pack", bunch: "Bunch", box: "Box", bottle: "Bottle", packet: "Packet",
  pouch: "Pouch", jar: "Jar", can: "Can", tray: "Tray", bag: "Bag", nos: "Numbers (nos)", pair: "Pair",
  sachet: "Sachet", tin: "Tin", cup: "Cup", kit: "Kit", set: "Set",
};
// `used`: the units already on this product's packs, so an added one stays listed.
function unitOptions(used) {
  const units = [...new Set([...PACK_UNITS, ...used.filter(Boolean)])];
  return units.map((u) => ({ value: u, label: UNIT_NAMES[u] || u }));
}

function VariantEditor({ axes, variants, schema, editable, onChange, onAddOption, onRenameOption, onDeleteOption, onDefault = null, discountPct = 0, errors = { variants: {} } }) {
  const set = (index, patch) =>
    onChange(variants.map((v, i) => (i === index ? { ...v, ...patch } : v)));
  // Selling price above the MRP: flagged live, and Save refuses it.
  const overMrp = (v) => v.mrp > 0 && effectiveSelling(v.mrp, v.sellingPrice, discountPct) > v.mrp;

  // Picking a pack size ("500 g", "1 Litre", "Pack of 6") also fills the Pack
  // box (what the website shows on the card) and, for g / kg sizes, the
  // weight - so the same thing is not typed in twice.
  const packFromOption = (value, label) => {
    const text = `${value || ""} ${label || ""}`.toLowerCase();
    const m = String(value || "").toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(g|kg|ml|l|pc|pcs)$/) ||
      text.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|litre|liter|l|piece|pcs|pc)\b/) ||
      text.match(/pack of (\d+)()/);
    if (!m) return null;
    const qty = Number(m[1]);
    const unit = { litre: "l", liter: "l", piece: "pcs", pc: "pcs", "": "pcs" }[m[2]] ?? m[2];
    const weightGrams = unit === "g" ? qty : unit === "kg" ? qty * 1000 : null;
    return { packSize: { value: qty, unit }, ...(weightGrams ? { weightGrams } : {}) };
  };

  const setAxis = (index, code, value) => {
    const option = axes.find((a) => a.code === code)?.options?.find((o) => o.value === value);
    const pack = code === "pack_size" && value ? packFromOption(value, option?.label) : null;
    onChange(
      variants.map((v, i) => (i === index ? { ...v, ...(pack || {}), axis: { ...(v.axis || {}), [code]: value } } : v))
    );
  };

  // Prices are entered in rupees but stored as integer paise.
  const money = (index, key) => (e) => {
    if (e.target.value === "") {
      // Leave it genuinely empty rather than coercing to 0 — that 0 would
      // immediately become this input's controlled `value` again, and the
      // field would look like it refuses to clear. save() below fills in 0
      // for anything still empty at submit time.
      set(index, { [key]: null });
      return;
    }
    const rupeeValue = Number(e.target.value);
    if (Number.isNaN(rupeeValue)) return;
    set(index, { [key]: Math.round(rupeeValue * 100) });
  };

  return (
    <Card
      title={<h2>Variants & pricing<Req /></h2>}
      actions={
        editable && (
          <button className="btn sm" onClick={() =>
            // A new pack is never the default when there already is one.
            onChange([...variants, { ...blankVariant(schema), isDefault: !variants.some((v) => v.isDefault) }])
          }>
            + Add variant
          </button>
        )
      }
      tight
    >
      {errors.noVariants && <div className="variant-error" style={{ padding: "10px 16px" }}>{errors.noVariants}</div>}
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              {axes.map((axis) => (
                <th key={axis.code}>{axis.label}</th>
              ))}
              <th title="Size label shown on the website, cart, bills and invoices (e.g. 500 g). Leave empty to use the pack size.">
                Variant label
              </th>
              <th className="num">MRP ₹</th>
              <th className="num">Selling ₹</th>
              <th className="num">Cost ₹</th>
              <th className="num">Pack</th>
              <th className="num" title="Shipping weight of one unit — used to total an order's weight">
                Weight (g)
              </th>
              <th>Default</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {variants.map((variant, index) => (
              <tr key={variant.id || variant._key || index}>
                {axes.map((axis) => (
                  <td key={axis.code}>
                    {axis.options?.length ? (
                      <SelectMenu
                        ariaLabel={axis.label}
                        value={
                          variant.axis?.[axis.code] ??
                          variant.axisValues?.find((a) => a.code === axis.code)?.value ??
                          ""
                        }
                        onChange={(next) => setAxis(index, axis.code, next)}
                        disabled={!editable}
                        emptyLabel="—"
                        options={axis.options.map((o) => ({ value: o.value, label: o.label }))}
                        onCreate={(text) => onAddOption(axis, text)}
                        onRename={(option, label) => onRenameOption(axis, option, label)}
                        onDelete={(option) => onDeleteOption(axis, option)}
                        createNoun={axis.label.toLowerCase()}
                      />
                    ) : (
                      <input
                        type="text"
                        value={variant.axis?.[axis.code] ?? ""}
                        onChange={(e) => setAxis(index, axis.code, e.target.value)}
                        disabled={!editable}
                      />
                    )}
                  </td>
                ))}
                <td>
                  <input
                    type="text"
                    value={variant.name ?? ""}
                    onChange={(e) => set(index, { name: e.target.value })}
                    placeholder="Auto, e.g. 500 g"
                    disabled={!editable}
                    style={{ width: 130 }}
                  />
                </td>
                <td className="num">
                  <input
                    type="number"
                    value={variant.mrp === null || variant.mrp === undefined ? "" : variant.mrp / 100}
                    onChange={money(index, "mrp")}
                    disabled={!editable}
                    style={{ width: 92 }}
                    className={errors.variants?.[index]?.mrp ? "invalid" : undefined}
                    placeholder="Required"
                  />
                  {errors.variants?.[index]?.mrp && <div className="variant-error">{errors.variants[index].mrp}</div>}
                </td>
                <td className="num">
                  <input
                    type="number"
                    value={(() => {
                      const shown = effectiveSelling(variant.mrp, variant.sellingPrice, discountPct);
                      return shown === null || shown === undefined ? "" : shown / 100;
                    })()}
                    onChange={money(index, "sellingPrice")}
                    readOnly={discountPct > 0 && variant.mrp > 0}
                    title={discountPct > 0 ? `MRP less the ${discountPct}% discount` : undefined}
                    disabled={!editable}
                    style={{ width: 92 }}
                    className={errors.variants?.[index]?.sellingPrice || overMrp(variant) ? "invalid" : undefined}
                    placeholder="Required"
                  />
                  {discountPct > 0 && variant.mrp > 0 ? (
                    <div className="hint" style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 3 }}>
                      MRP − {discountPct}%
                    </div>
                  ) : null}
                  {errors.variants?.[index]?.sellingPrice ? (
                    <div className="variant-error">{errors.variants[index].sellingPrice}</div>
                  ) : overMrp(variant) ? (
                    // Shown as soon as it is typed, not only after a failed save.
                    <div className="variant-error">Cannot be more than MRP (₹{variant.mrp / 100})</div>
                  ) : null}
                </td>
                <td className="num">
                  <input
                    type="number"
                    value={variant.costPrice === null || variant.costPrice === undefined ? "" : variant.costPrice / 100}
                    onChange={money(index, "costPrice")}
                    disabled={!editable}
                    style={{ width: 92 }}
                  />
                </td>
                <td className="num">
                  <div className="inline" style={{ flexWrap: "nowrap" }}>
                    <input
                      type="number"
                      className="no-spin"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={variant.packSize?.value ?? ""}
                      placeholder="1"
                      onChange={(e) => {
                        // Keep what was typed ("", "0", "0.5"); a cleared box stays
                        // empty instead of turning into a 0 that "1" gets added to.
                        const raw = e.target.value.replace(/^0+(?=\d)/, "");
                        set(index, { packSize: { ...variant.packSize, value: raw === "" ? "" : raw } });
                      }}
                      disabled={!editable}
                      style={{ width: 66 }}
                    />
                    <SelectMenu
                      ariaLabel="Pack unit"
                      value={variant.packSize?.unit ?? "pcs"}
                      onChange={(unit) => set(index, { packSize: { ...variant.packSize, unit } })}
                      searchable
                      disabled={!editable}
                      style={{ width: 92 }}
                      options={unitOptions(variants.map((v) => v.packSize?.unit))}
                      onCreate={async (text) => text}
                      createNoun="unit"
                    />
                  </div>
                </td>
                <td className="num">
                  <input
                    type="number"
                    min="0"
                    value={variant.weightGrams ?? ""}
                    onChange={(e) =>
                      set(index, { weightGrams: e.target.value === "" ? null : Number(e.target.value) })
                    }
                    placeholder="0"
                    disabled={!editable}
                    style={{ width: 78 }}
                  />
                </td>
                <td>
                  <input
                    type="radio"
                    name="defaultVariant"
                    checked={Boolean(variant.isDefault)}
                    onChange={() => {
                      onChange(variants.map((v, i) => ({ ...v, isDefault: i === index })));
                      onDefault?.(variant);
                    }}
                    disabled={!editable}
                  />
                </td>
                <td className="right">
                  {editable && variants.length > 1 && (
                    <button
                      className="btn ghost sm danger"
                      onClick={() => onChange(variants.filter((_, i) => i !== index))}
                    >
                      ✕
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function flatten(nodes, depth = 0, out = []) {
  for (const node of nodes) {
    out.push({ id: node.id, name: `${"— ".repeat(depth)}${node.name}`, rawName: node.name, slug: node.slug, depth });
    if (node.children?.length) flatten(node.children, depth + 1, out);
  }
  return out;
}

// The Active tick under the Tanglish and Tamil names: only an active name is
// shown on the website. `allowed` is the whole website's own switch for that
// name (Settings → General → Website), which comes first.
function NameActive({ kind, allowed, checked, onChange, disabled }) {
  return (
    <>
      <label className="checkbox name-active">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
        <span>{checked ? "Active: shown on website" : "Inactive: hidden on website"}</span>
      </label>
      {checked && !allowed ? (
        <span className="name-active-off">
          {kind} names are off for the whole website. Turn them on in Settings → General → Website.
        </span>
      ) : null}
    </>
  );
}

// "Tamil name", next to the product name. Two ways to fill it:
//   - Translate: the meaning of the English name (Onion → வெங்காயம்). Done
//     automatically as the name is typed, until the admin types their own.
//   - Type it in English letters, the way it sounds ("sakkaravalli kizhangu"),
//     and pick the Tamil spelling from the choices (சக்கரவள்ளி கிழங்கு).
const LATIN = /[A-Za-z]/;
function TamilName({ name, value, onChange, disabled, active, keep = false, onTranslate }) {
  const [state, setState] = useState(""); // "" | "busy" | "error"
  const [options, setOptions] = useState([]); // Tamil spellings of what was typed
  const [converting, setConverting] = useState(false);
  const typed = useRef(false); // the admin wrote it themselves
  const lastName = useRef(null);
  const lastAsk = useRef("");
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  async function translate(text) {
    const english = text.trim();
    if (!english) return;
    setState("busy");
    setOptions([]);
    try {
      const { text: tamil } = await api.get("/catalog/translate", { text: english, to: "ta" });
      if (lastName.current === text) {
        onChangeRef.current(tamil);
        setState("");
      }
    } catch {
      if (lastName.current === text) setState("error");
    }
  }

  // Follow the English name (a short pause after typing). An existing
  // product's saved Tamil name is kept; an empty one is filled in.
  useEffect(() => {
    const first = lastName.current === null;
    lastName.current = name;
    if (disabled || typed.current || keep || !name.trim()) return undefined;
    if (first && value) return undefined;
    const t = setTimeout(() => translate(name), first ? 0 : 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, disabled]);

  // English letters in the box: offer the Tamil spellings as it is typed.
  const hasLatin = LATIN.test(value);
  useEffect(() => {
    if (disabled || !hasLatin) {
      setOptions([]);
      return undefined;
    }
    const text = value.trim();
    const t = setTimeout(async () => {
      lastAsk.current = text;
      setConverting(true);
      try {
        const { options: found } = await api.get("/catalog/transliterate", { text });
        if (lastAsk.current === text) setOptions(found || []);
      } catch {
        if (lastAsk.current === text) setOptions([]);
      } finally {
        if (lastAsk.current === text) setConverting(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [value, hasLatin, disabled]);

  function pick(tamil) {
    typed.current = true;
    lastAsk.current = "";
    setOptions([]);
    setConverting(false);
    onChange(tamil);
  }

  return (
    <Field
      label={
        <span className="ta-name-label">
          Tamil name <span className="faint">(தமிழ்)</span>
          {!disabled && name.trim() ? (
            <button
              type="button"
              className="ta-name-again"
              title={`Translate "${name.trim()}" to Tamil`}
              onClick={() => {
                typed.current = false;
                lastName.current = name;
                onTranslate?.();
                translate(name);
              }}
              disabled={state === "busy"}
            >
              {state === "busy" ? "Translating…" : "↻ Translate name"}
            </button>
          ) : null}
        </span>
      }
      help={
        state === "error"
          ? "Couldn't translate right now — type the Tamil name, or try again."
          : ""
      }
    >
      <input
        type="text"
        lang="ta"
        value={value}
        onChange={(e) => {
          typed.current = e.target.value.trim() !== "";
          onChange(e.target.value);
        }}
        onKeyDown={(e) => {
          // Enter takes the first Tamil spelling (and doesn't submit the form).
          if (e.key === "Enter" && hasLatin) {
            e.preventDefault();
            if (options[0]) pick(options[0]);
          }
        }}
        disabled={disabled}
        placeholder={state === "busy" ? "Translating…" : "Type in Tamil, or in English letters: sakkaravalli kizhangu"}
      />
      {!disabled && hasLatin ? (
        <div className="ta-options" role="listbox" aria-label="Tamil spellings">
          <span className="ta-options-label">{converting && !options.length ? "Converting to Tamil…" : "Pick the Tamil spelling:"}</span>
          {options.map((tamil, i) => (
            <button
              key={tamil}
              type="button"
              role="option"
              aria-selected={i === 0}
              className={`ta-option${i === 0 ? " first" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(tamil)}
              lang="ta"
            >
              {tamil}
            </button>
          ))}
          {options.length ? <span className="ta-options-hint">Enter = first</span> : null}
        </div>
      ) : (
        !disabled ? (
          <span className="ta-name-tip">
            Or type in English letters (e.g. vengayam) to get Tamil.
          </span>
        ) : null
      )}
      {active}
    </Field>
  );
}

// "Tanglish name": the Tamil name in English letters (வெங்காயம் → vengaayam).
// Follows the Tamil name as it changes, until the admin types their own;
// "↻ From Tamil" brings the automatic one back.
// What the admin types here is trusted over the translation: it is turned
// into Tamil (vendakkai → வெண்டைக்காய்) and, if that differs from the Tamil
// name, replaces it.
function TanglishName({ tamil, value, onChange, onTamil, disabled, active }) {
  const typed = useRef(false);
  const [note, setNote] = useState(""); // "" | "busy" | "same" | "changed"
  const tamilRef = useRef(tamil);
  tamilRef.current = tamil;
  const onTamilRef = useRef(onTamil);
  onTamilRef.current = onTamil;
  const lastAsk = useRef("");

  useEffect(() => {
    const text = value.trim();
    if (disabled || !typed.current || !text) {
      if (!text) setNote("");
      return undefined;
    }
    const t = setTimeout(async () => {
      lastAsk.current = text;
      setNote("busy");
      try {
        const { options } = await api.get("/catalog/transliterate", { text });
        if (lastAsk.current !== text) return;
        const fromTanglish = (options || [])[0] || "";
        if (!fromTanglish) return setNote("");
        if (fromTanglish === tamilRef.current.trim()) return setNote("same");
        onTamilRef.current?.(fromTanglish);
        setNote("changed");
      } catch {
        if (lastAsk.current === text) setNote("");
      }
    }, 700);
    return () => clearTimeout(t);
  }, [value, disabled]);
  const lastTamil = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  async function generate(text) {
    if (!text.trim()) return;
    try {
      const { text: latin } = await api.get("/catalog/tanglish", { text });
      if (lastTamil.current === text) onChangeRef.current(latin);
    } catch {
      /* leave it to be typed */
    }
  }

  useEffect(() => {
    const first = lastTamil.current === null;
    lastTamil.current = tamil;
    if (disabled || typed.current || !tamil.trim()) return undefined;
    if (first && value) return undefined; // a saved Tanglish name is kept
    const t = setTimeout(() => generate(tamil), first ? 0 : 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tamil, disabled]);

  return (
    <Field
      help={
        note === "busy"
          ? "Checking the Tamil name…"
          : note === "same"
            ? "✓ Matches the Tamil name"
            : note === "changed"
              ? "Tamil name updated to match"
              : ""
      }
      label={
        <span className="ta-name-label">
          Tanglish name
          {!disabled && tamil.trim() ? (
            <button
              type="button"
              className="ta-name-again"
              onClick={() => {
                typed.current = false;
                lastAsk.current = "";
                setNote("");
                lastTamil.current = tamil;
                generate(tamil);
              }}
            >
              ↻ From Tamil
            </button>
          ) : null}
        </span>
      }
    >
      <input
        type="text"
        value={value}
        onChange={(e) => {
          typed.current = e.target.value.trim() !== "";
          onChange(e.target.value);
        }}
        disabled={disabled}
        placeholder="e.g. vengaayam"
      />
      {active}
    </Field>
  );
}
