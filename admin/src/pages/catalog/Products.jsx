import { usePageState } from "../../lib/pageState";
import QRCode from "qrcode";
import Select from "../../components/Select";
import MultiSelect from "../../components/MultiSelect";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { Banner, Card, Empty, Loading, Modal, Pagination, Pill, Switch, Table, rupees, useConfirm } from "../../components/ui";
import { StockCard } from "./ProductForm";

const OFFER_LABEL = { discount: "Discount", special: "Special offer", combo: "Combo offer" };
// QR pictures by value, kept for the page's life so the table and the Word /
// PDF downloads use the same image without drawing it twice.
const qrCache = new Map();

function QrCell({ value }) {
  const [url, setUrl] = useState(() => (value ? qrCache.get(value) || "" : ""));
  useEffect(() => {
    if (!value) return undefined;
    if (qrCache.has(value)) {
      setUrl(qrCache.get(value));
      return undefined;
    }
    let alive = true;
    QRCode.toDataURL(value, { margin: 1, width: 160 })
      .then((data) => {
        qrCache.set(value, data);
        if (alive) setUrl(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [value]);
  if (!value) return <span className="muted">—</span>;
  return url ? <img className="qr-cell" src={url} alt={`QR code ${value}`} title={value} /> : <span className="qr-cell qr-wait" />;
}

// Readable names for the stored product unit codes.
// The product's unit follows its default variant's pack (set by the server
// whenever variants are saved); any other unit (g, ml, can, tin…) shows as is.
const UNIT_NAME = { pcs: "piece", piece: "piece", nos: "piece", l: "ltr", ltr: "ltr" };
// "500 grams", "1 kg", "2 piece" — the default variant's pack as entered.
const packText = (row) => {
  const unit = row.packSize?.unit || row.unit || "pcs";
  const value = Number(row.packSize?.value) > 0 ? Number(row.packSize.value) : 1;
  return `${+value.toFixed(3)} ${UNIT_NAME[unit] || unit}`;
};

export default function Products() {
  const [confirm, confirmDialog] = useConfirm();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [data, setData] = useState({ items: [], meta: null });
  const [roots, setRoots] = useState([]);
  // Ticked categories and sub-categories, in ONE shared selection: the chip at the
  // top and the sub-category dropdown are two views of the same ticks. Ticking a
  // category ticks everything under it; a category shows ticked when all of its
  // sub-categories are, and half-ticked (—) when only some are.
  const [picked, setPicked] = usePageState("picked", []);
  // A search typed into the admin's topbar lands here as ?search=, so that
  // box is a real shortcut into this page rather than a decoration.
  const [filters, setFilters] = usePageState("filters", {
    search: searchParams.get("search") || "",
    category: "",
    status: "",
    offer: "",
    page: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [removingId, setRemovingId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  // The product whose stock is open in the pop-up (Stock column).
  const [stockOf, setStockOf] = useState(null);
  const canManage = can("catalog.manage");

  useEffect(() => {
    api
      .get("/catalog/categories/tree", { status: "active" })
      .then(({ tree }) => setRoots(tree))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(
      () =>
        api
          .get("/catalog/products", { limit: 20, ...filters })
          .then(setData)
          .catch((err) => setError(err.message))
          .finally(() => setLoading(false)),
      filters.search ? 250 : 0
    );
    return () => clearTimeout(timer);
  }, [filters, reloadKey]);

  const tree = useMemo(() => buildTree(roots), [roots]);
  const ticked = useMemo(() => new Set(picked), [picked]);
  const partial = (id) => !ticked.has(id) && (tree.descendants.get(id) || []).some((d) => ticked.has(d));

  const commit = (next) => {
    setPicked([...next]);
    // The API gets the biggest ticked branches: a ticked category covers its whole subtree.
    const ids = [];
    const walk = (nodes) => {
      for (const n of nodes) {
        if (next.has(n.id)) ids.push(n.id);
        else walk(n.children || []);
      }
    };
    walk(roots);
    setFilters((f) => ({ ...f, category: ids.join(","), page: 1 }));
  };
  const toggleNode = (id, on) => {
    const next = new Set(picked);
    for (const x of [id, ...(tree.descendants.get(id) || [])]) (on ? next.add(x) : next.delete(x));
    // Parents follow their children, nearest first.
    for (let p = tree.parentOf.get(id); p; p = tree.parentOf.get(p)) {
      const kids = tree.childrenOf.get(p) || [];
      if (kids.length && kids.every((k) => next.has(k))) next.add(p);
      else next.delete(p);
    }
    commit(next);
  };

  const treeRows = treeOptions(roots).map((o) => ({ ...o, partial: partial(o.value) }));
  const rootRows = roots.map((r) => ({ value: r.id, label: r.name, partial: partial(r.id) }));
  const nameOf = new Map(treeRows.map((o) => [o.value, o.label]));
  const summarize = (names, none) => (!names.length ? none : names.length === 1 ? names[0] : `${names[0]} +${names.length - 1}`);
  // Chip: the main categories that are ticked or half-ticked. Dropdown: the branches that are ticked.
  const chipSummary = summarize(rootRows.filter((r) => ticked.has(r.value) || r.partial).map((r) => r.label), "All categories");
  const branchNames = [];
  (function walkNames(nodes) {
    for (const n of nodes) {
      if (ticked.has(n.id)) branchNames.push(n.name);
      else walkNames(n.children || []);
    }
  })(roots);
  const subSummary = summarize(branchNames, "All sub-categories");

  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: key === "page" ? value : 1 }));

  // The row's switches. The change shows at once and is undone if the save
  // fails; the server's reply then sets the row's real stock state, since
  // "in stock" also depends on the counts underneath.
  async function quickUpdate(product, change) {
    setBusyId(product.id);
    setError("");
    const patchRow = (fields) =>
      setData((d) => ({ ...d, items: d.items.map((p) => (p.id === product.id ? { ...p, ...fields } : p)) }));
    patchRow(change);
    try {
      const { product: fresh } = await api.patch(`/catalog/products/${product.id}/quick`, change);
      patchRow({ status: fresh.status, soldOut: fresh.soldOut, inStock: fresh.inStock, offer: fresh.offer });
    } catch (err) {
      patchRow({ status: product.status, soldOut: product.soldOut, inStock: product.inStock, offer: product.offer });
      setError(`${product.name}: ${err.message}`);
    } finally {
      setBusyId(null);
    }
  }

  // Drag a row to a new place. The list moves at once; the server then stores
  // the new order, and the list is put back if that fails.
  async function reorder(from, to) {
    const before = data.items;
    const items = [...before];
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    // The rows trade their position numbers along with their places.
    const slots = before.map((p) => p.position);
    setData((d) => ({ ...d, items: items.map((p, i) => ({ ...p, position: slots[i] })) }));
    setError("");
    try {
      await api.post("/catalog/products/reorder", { ids: items.map((p) => p.id) });
    } catch (err) {
      setData((d) => ({ ...d, items: before }));
      setError(`Could not save the new order: ${err.message}`);
    }
  }

  // Typed position: the server moves the product there and the list reloads.
  async function moveTo(product, position) {
    setError("");
    try {
      await api.post(`/catalog/products/${product.id}/move`, { position });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(`${product.name}: ${err.message}`);
    }
  }

  // The backend archives rather than hard-deletes (order history still points
  // at these documents), so drop it from the visible list here rather than
  // trusting a refetch to hide it again.
  async function removeProduct(product) {
    if (!(await confirm({ title: "Delete this product?", message: product.name, confirmLabel: "Delete" }))) return;
    setRemovingId(product.id);
    setError("");
    try {
      await api.delete(`/catalog/products/${product.id}`);
      setData((d) => ({ ...d, items: d.items.filter((p) => p.id !== product.id) }));
    } catch (err) {
      setError(err.message);
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="page products-page">
      {confirmDialog}
      {stockOf ? (
        <StockPopup
          product={stockOf}
          editable={can("inventory.adjust")}
          onClose={() => setStockOf(null)}
          onChanged={() => setReloadKey((k) => k + 1)}
        />
      ) : null}
      <div className="page-head">
        <div>
          <h1>Products</h1>
        </div>
        {can("catalog.manage") && (
          <button className="btn primary" onClick={() => navigate("/catalog/products/new")}>
            + New product
          </button>
        )}
      </div>

      <Banner tone="error">{error}</Banner>

      <MultiSelect
        variant="chip"
        ariaLabel="Categories"
        allLabel="All categories"
        summary={chipSummary}
        options={rootRows}
        value={picked}
        onToggle={toggleNode}
        onChange={() => commit(new Set())}
      />

      <div className="toolbar products-filters">
        <span className="search-field">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            type="search"
            placeholder="Search by name, product code or barcode…"
            value={filters.search}
            onChange={(e) => set("search", e.target.value)}
          />
        </span>
        <MultiSelect
          ariaLabel="Sub-categories"
          allLabel="All sub-categories"
          summary={subSummary}
          options={treeRows}
          value={picked}
          onToggle={toggleNode}
          onChange={() => commit(new Set())}
        />
        <Select value={filters.status} onChange={(e) => set("status", e.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="draft">Draft</option>
          <option value="hidden">Hidden</option>
          <option value="archived">Archived</option>
        </Select>
        <Select value={filters.offer} onChange={(e) => set("offer", e.target.value)}>
          <option value="">All offers</option>
          <option value="any">Any offer</option>
          <option value="none">No offer</option>
          <option value="discount">Discount</option>
          <option value="special">Special offer</option>
          <option value="combo">Combo offer</option>
        </Select>
      </div>

      <Card tight>
        {loading ? (
          <Loading />
        ) : (
          <>
            <Table
              title="Products" search={false}
              columns={[
                ...(canManage
                  ? [
                      {
                        key: "position",
                        label: "#",
                        sortable: false,
                        exportable: false,
                        width: 70,
                        render: (row) =>
                          row.position ? <PositionInput row={row} onMove={moveTo} /> : null,
                      },
                    ]
                  : []),
                {
                  key: "name",
                  label: "Product name",
                  exportValue: (row) => row.name || "",
                  render: (row) => {
                    const media = row.media?.[0];
                    return (
                      <div className="row-with-media">
                        {media ? (
                          <img
                            className="row-media"
                            src={media.url}
                            alt=""
                            style={{ objectPosition: `${media.focalX ?? 50}% ${media.focalY ?? 50}%` }}
                          />
                        ) : (
                          <span className="row-media row-media-empty" aria-hidden="true">
                            <IconImagePlaceholder />
                          </span>
                        )}
                        <div className="stack">
                          <span className="row-title">{row.name}</span>
                          <span className="row-sub">
                            {row.category?.name}
                            {row.brand?.name ? ` · ${row.brand.name}` : ""}
                          </span>
                        </div>
                      </div>
                    );
                  },
                },
                {
                  // The main variant's SKU — what the QR code and labels carry.
                  key: "code",
                  label: "Product code",
                  exportValue: (row) => row.code || "",
                  render: (row) => (row.code ? <span className="code-cell">{row.code}</span> : "—"),
                },
                {
                  key: "offer",
                  label: "Offer",
                  sortable: false,
                  exportable: false,
                  width: 170,
                  render: (row) =>
                    canManage && row.status !== "archived" ? (
                      <div onClick={(e) => e.stopPropagation()} draggable={false}>
                        <Select
                          value={row.offer?.kind || ""}
                          disabled={busyId === row.id}
                          onChange={(e) => quickUpdate(row, { offer: { kind: e.target.value } })}
                          aria-label={`Offer for ${row.name}`}
                        >
                          <option value="">No offer</option>
                          <option value="discount">Discount</option>
                          <option value="special">Special offer</option>
                          <option value="combo">Combo offer</option>
                        </Select>
                      </div>
                    ) : (
                      OFFER_LABEL[row.offer?.kind] || "—"
                    ),
                },
                {
                  // What one of the product is sold as ("1 pack", "1 piece"),
                  // from the product's own unit; never a weight like 68 g.
                  key: "unit",
                  label: "Unit",
                  exportValue: (row) => packText(row),
                  render: (row) => <span className="unit-cell">{packText(row)}</span>,
                },
                {
                  key: "variantCount",
                  label: "Variants",
                  align: "right",
                  exportValue: (row) => row.variantCount || 0,
                  render: (row) => row.variantCount || 0,
                },
                {
                  key: "price",
                  label: "Price",
                  align: "right",
                  exportValue: (row) => {
                    const from = (row.priceFrom || 0) / 100;
                    const to = (row.priceTo || 0) / 100;
                    return from === to ? `₹${from}` : `₹${from} - ₹${to}`;
                  },
                  render: (row) => (
                    <strong className="price-cell">
                      {row.priceFrom === row.priceTo
                        ? rupees(row.priceFrom)
                        : `${rupees(row.priceFrom)} - ${rupees(row.priceTo)}`}
                    </strong>
                  ),
                },
                {
                  key: "totalStock",
                  label: "Stock",
                  align: "right",
                  exportValue: (row) => row.totalStock ?? 0,
                  render: (row) => {
                    const stock = row.totalStock ?? 0;
                    const isLow = stock > 0 && stock <= 5;
                    const isOut = stock === 0 || row.soldOut;
                    return (
                      <button
                        type="button"
                        className="stock-cell-btn"
                        title="Change stock"
                        onClick={(e) => {
                          e.stopPropagation();
                          setStockOf(row);
                        }}
                      >
                        <span
                          style={{
                            fontWeight: 700,
                            fontSize: "13.5px",
                            color: isOut ? "#dc2626" : isLow ? "#d97706" : "#15803d",
                          }}
                        >
                          {stock}
                        </span>
                        {isLow ? (
                          <span
                            style={{
                              background: "#fef08a",
                              color: "#854d0e",
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "2px 6px",
                              borderRadius: "4px",
                              border: "1px solid #fde047",
                            }}
                          >
                            Low
                          </span>
                        ) : isOut ? (
                          <span
                            style={{
                              background: "#fee2e2",
                              color: "#991b1b",
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "2px 6px",
                              borderRadius: "4px",
                              border: "1px solid #fecaca",
                            }}
                          >
                            Out
                          </span>
                        ) : null}
                        <span className="stock-cell-edit" aria-hidden="true">±</span>
                      </button>
                    );
                  },
                },
                {
                  key: "status",
                  label: "Status",
                  // Status is only "is it on the website": Active = shown
                  // (as "Out of stock" when there is none), Inactive = hidden.
                  // Stock is the column before.
                  exportValue: (row) => (row.status === "active" ? "Active" : "Inactive"),
                  render: (row) => {
                    const stock = row.totalStock ?? 0;
                    const active = row.status === "active";
                    const out = stock === 0 || row.soldOut;
                    const isLow = false;
                    const statusText = active ? "Active" : "Inactive";
                    const statusTone = active ? "ok" : "danger";

                    return (
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <Pill
                          tone={statusTone}
                          title={
                            active
                              ? out
                                ? "Shown on the website as out of stock"
                                : "Shown on the website"
                              : "Hidden from the website"
                          }
                          style={
                            isLow
                              ? { background: "#fef08a", color: "#854d0e", borderColor: "#fde047", fontWeight: 700 }
                              : undefined
                          }
                        >
                          {statusText}
                        </Pill>
                        {canManage && row.status !== "archived" ? (
                          <Switch
                            checked={active}
                            onChange={(on) =>
                              // On: shown on the website (and no longer held back
                              // as sold out). Off: hidden. Stock is left as it is.
                              quickUpdate(row, on ? { status: "active", soldOut: false } : { status: "hidden" })
                            }
                            disabled={busyId === row.id}
                            tone="accent"
                            title={active ? "Hide from the website" : "Show on the website"}
                          />
                        ) : null}
                      </div>
                    );
                  },
                },
                {
                  // QR of the barcode (or the code when there is none) — the
                  // same thing the POS labels print. Word and PDF downloads
                  // carry the picture; CSV and Excel the code it holds.
                  key: "qr",
                  label: "QR code",
                  sortable: false,
                  exportValue: (row) => row.barcode || row.code || "",
                  exportImage: (row) => qrCache.get(row.barcode || row.code) || null,
                  render: (row) => <QrCell value={row.barcode || row.code} />,
                },
                {
                  key: "actions",
                  label: "",
                  align: "right",
                  sortable: false,
                  exportable: false,
                  render: (row) =>
                    can("catalog.manage") && (
                      <button
                        type="button"
                        className="icon-delete"
                        disabled={removingId === row.id}
                        title={`Delete ${row.name}`}
                        aria-label={`Delete ${row.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeProduct(row);
                        }}
                      >
                        {removingId === row.id ? (
                          "…"
                        ) : (
                          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
                          </svg>
                        )}
                      </button>
                    ),
                },
              ]}
              rows={data.items}
              onReorder={canManage && data.items.length > 1 ? reorder : undefined}
              onRowClick={(row) => navigate(`/catalog/products/${row.id}`)}
              empty={
                <Empty
                  title="No products"
                  hint="Create one, or clear the filters above."
                  action={
                    can("catalog.manage") && (
                      <Link className="btn primary" to="/catalog/products/new">
                        + New product
                      </Link>
                    )
                  }
                />
              }
            />
            <Pagination meta={data.meta} onPage={(page) => set("page", page)} onLimit={(limit) => set("limit", limit)} />
          </>
        )}
      </Card>
    </div>
  );
}

// A small number box: type where the product should sit and press Enter (or
// click away). Out-of-range numbers are clamped by the server.
function PositionInput({ row, onMove }) {
  const [value, setValue] = useState(String(row.position));
  useEffect(() => setValue(String(row.position)), [row.position]);
  const commit = () => {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n) || n < 1) return setValue(String(row.position));
    if (n !== row.position) onMove(row, n);
  };
  return (
    <input
      className="position-input"
      type="number"
      min="1"
      value={value}
      draggable={false}
      title="Type a position and press Enter"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setValue(String(row.position));
      }}
    />
  );
}

// Plain gray placeholder for products that have no photo yet — a real gap
// in the data (the merchant hasn't uploaded one), not a bug, so this stays
// neutral rather than faking a product image.
function IconImagePlaceholder() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="8.5" cy="9.5" r="1.6" fill="currentColor" />
      <path
        d="M4 17l5-5 3.5 3.5L16 12l4 5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Flattens the category tree into rows with a depth for the indent.
function treeOptions(nodes, depth = 0, out = []) {
  for (const node of nodes) {
    out.push({ value: node.id, label: node.name, depth });
    if (node.children?.length) treeOptions(node.children, depth + 1, out);
  }
  return out;
}

// Parent / child lookups over the category tree.
function buildTree(roots) {
  const parentOf = new Map();
  const childrenOf = new Map();
  const descendants = new Map();
  const visit = (node, parent) => {
    if (parent) parentOf.set(node.id, parent);
    const kids = node.children || [];
    childrenOf.set(node.id, kids.map((k) => k.id));
    const all = [];
    for (const kid of kids) all.push(kid.id, ...visit(kid, node.id));
    descendants.set(node.id, all);
    return all;
  };
  roots.forEach((r) => visit(r, null));
  return { parentOf, childrenOf, descendants };
}

// Stock column → the same Stock box as the product page: each pack's stock,
// with Qty, − Remove and + Add.
function StockPopup({ product, editable, onClose, onChanged }) {
  const [variants, setVariants] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .get(`/catalog/products/${product.id}`)
      .then((res) => setVariants(res.variants || []))
      .catch((err) => setError(err.message));
  }, [product.id]);
  return (
    <Modal title={`Stock · ${product.name}`} onClose={onClose}>
      <Banner tone="error">{error}</Banner>
      {!variants && !error ? (
        <Loading />
      ) : variants?.length ? (
        <div className="stock-popup">
          <StockCard productId={product.id} variants={variants} editable={editable} onChanged={onChanged} />
        </div>
      ) : variants ? (
        <Empty title="No packs yet" hint="Add a pack (variant) on the product page first." />
      ) : null}
    </Modal>
  );
}
