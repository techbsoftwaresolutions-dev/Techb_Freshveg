import { usePageState } from "../../lib/pageState";
import Select from "../../components/Select";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { useApi } from "../../api/useApi";
import { useAuth } from "../../context/AuthContext";
import DateFilter, { defaultRange } from "../../components/DateFilter";
import { Banner, Card, ConfirmDialog, Empty, Loading, Modal, Pagination, Pill, Table, Tabs, payStatus, rupees, when } from "../../components/ui";

// The filter chips are built from the status table the API returns, so a new
// stage added to the engine shows up here without a frontend change.
const GROUP_TONE = {
  placed: "info",
  processing: "warn",
  delivery: "accent",
  closed: "ok",
  returns: "danger",
};

export function statusTone(status, statuses) {
  if (["CANCELLED", "REJECTED"].includes(status)) return "danger";
  if (status === "DELIVERED") return "ok";
  return GROUP_TONE[statuses?.[status]?.group] || undefined;
}

// The Payment dropdown. Values are what GET /orders?pay= understands.
const ONLINE_PAY = [
  { value: "", label: "All payments" },
  { value: "paid", label: "Paid" },
  { value: "unpaid", label: "Not paid" },
  { value: "cod", label: "Cash on delivery" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "netbanking", label: "Netbanking" },
  { value: "wallet", label: "Wallet" },
];
const POS_PAY = [
  { value: "", label: "All payments" },
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
];

// Orders that are finished can no longer be handed to a rider.
const CLOSED = ["DELIVERED", "CANCELLED", "REJECTED", "REFUNDED"];

// Counter (POS) bills have no rider: this is shown as who delivered them.
export const POS_DELIVERED_BY = "Super Admin";

const AV_TONES = ["green", "blue", "amber", "violet", "pink", "indigo"];
export function Avatar({ name = "", size = 34 }) {
  const tone = AV_TONES[[...name].reduce((n, ch) => n + ch.charCodeAt(0), 0) % AV_TONES.length];
  return (
    <span className={`cat-avatar letter ${tone}`} style={{ width: size, height: size, borderRadius: size * 0.32, fontSize: size * 0.42 }}>
      {(name || "?").trim().charAt(0).toUpperCase()}
    </span>
  );
}

export default function Orders() {
  const navigate = useNavigate();
  const { can, user } = useAuth();
  // Deleting an order is for admins only (the API enforces it too).
  const canDelete = ["admin", "super_admin"].includes(user?.role);
  const [confirming, setConfirming] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");
  const canAssign = can("orders.assign");
  const [partners, setPartners] = useState([]);
  const [assigningId, setAssigningId] = useState(null);
  // Which row's Delivery cell is being edited, and the rider picked so far.
  const [editing, setEditing] = useState({ id: null, partner: "" });
  const [searchParams] = useSearchParams();
  const [statuses, setStatuses] = useState({});
  // A dashboard card (e.g. "Pending Orders") links here with ?status=..., so
  // that lands on the matching bucket instead of always opening on "All".
  const [filters, setFilters] = usePageState("filters", { status: searchParams.get("status") || "", channel: "online", page: 1 });
  // The calendar button next to the status chips: { from, to } as yyyy-mm-dd.
  // Arriving from a dashboard link (?status=...) means "show me all of these",
  // so the day filter starts at All Time instead of hiding older orders.
  const [range, setRange] = usePageState("range", defaultRange);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/orders/statuses")
      .then(({ statuses: list }) =>
        setStatuses(Object.fromEntries(list.map((s) => [s.key, s])))
      )
      .catch(() => {});
  }, []);

  // Active delivery boys for the dropdown in the Delivery column.
  useEffect(() => {
    if (!canAssign) return;
    api
      .get("/orders/delivery/partners")
      .then(({ partners: list }) => setPartners(list))
      .catch(() => {});
  }, [canAssign]);

  // Re-reads the current page (also done automatically after any save, and every 30 s).
  function load() {
    return ordersQ.reload();
  }

  async function removeOrder(order) {
    setDeleting(true);
    setError("");
    setNotice("");
    try {
      await api.delete(`/orders/${order.id}`);
      setConfirming(null);
      setNotice(`Order ${order.code} was deleted.`);
      await load();
    } catch (err) {
      setError(err.message);
      setConfirming(null);
    } finally {
      setDeleting(false);
    }
  }

  async function assign(order, partnerId) {
    if (!partnerId) return;
    setAssigningId(order.id);
    setError("");
    try {
      await api.post(`/orders/${order.id}/assign`, { partner: partnerId });
      setEditing({ id: null, partner: "" });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setAssigningId(null);
    }
  }

  // Server-paginated, 20 per page. Cached and shared; the previous page stays on screen while the
  // next one loads; refreshed in the background every 30 s while the tab is visible.
  // Search box: anything on the bill (order id, bill no, customer, phone,
  // item, code, amount). Sent a moment after typing stops. While searching,
  // all dates are looked through — a bill being looked up is rarely today's.
  const [search, setSearch] = usePageState("search", "");
  const [q, setQ] = usePageState("q", "");
  useEffect(() => {
    // Nothing new typed (the page just opened, or was come back to).
    if (search.trim() === q) return undefined;
    const t = setTimeout(() => {
      setQ(search.trim());
      setFilters((f) => ({ ...f, page: 1 }));
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const ordersQ = useApi(
    "/orders",
    { limit: 20, ...filters, ...(q ? { q, from: "", to: "" } : filters.unopened === "true" ? { from: "", to: "" } : range) },
    // 10s so a rider starting / finishing a delivery shows without a reload.
    { refreshMs: 10000 }
  );
  const data = ordersQ.data || { items: [], meta: null };

  // Orders nobody has opened yet: highlighted below, counted in the menu.
  const alertsQ = useApi("/orders/alerts", undefined, { refreshMs: 30000 });
  const unopened = alertsQ.data?.unopened || 0;
  async function markAllRead() {
    setError("");
    try {
      await api.post("/orders/seen-all", {});
      window.dispatchEvent(new Event("hb:orders-read")); // the bell stops ringing
      await Promise.all([load(), alertsQ.reload()]);
    } catch (err) {
      setError(err.message);
    }
  }
  const loading = ordersQ.loading;

  // A handful of useful buckets rather than all 19 statuses as chips. The
  // "Pending" value must match PENDING_ORDER_STATUSES in Dashboard.jsx
  // exactly (same statuses, same order) so that card's link highlights the
  // right chip here instead of landing with nothing selected.
  const buckets = [
    { label: "All", value: "" },
    {
      label: "Pending",
      value:
        "ORDER_PLACED,PAYMENT_PENDING,ORDER_CONFIRMED,ORDER_ACCEPTED,PICKING,PACKING,READY_FOR_PICKUP,ASSIGNED_TO_DELIVERY,PICKED_UP,OUT_FOR_DELIVERY,ARRIVED",
    },
    { label: "New", value: "ORDER_PLACED,PAYMENT_PENDING,ORDER_CONFIRMED" },
    { label: "Preparing", value: "ORDER_ACCEPTED,PICKING,PACKING" },
    { label: "Ready", value: "READY_FOR_PICKUP" },
    { label: "Out for delivery", value: "ASSIGNED_TO_DELIVERY,PICKED_UP,OUT_FOR_DELIVERY,ARRIVED" },
    { label: "Delivered", value: "DELIVERED" },
    { label: "Cancelled", value: "CANCELLED,REJECTED" },
  ];

  return (
    <div className="page products-page orders-page">
      <div className="page-head">
        <div>
          <h1>Orders</h1>
        </div>
      </div>

      <Banner tone="error">{error || (ordersQ.error && !ordersQ.data ? ordersQ.error.message : "")}</Banner>
      <Banner tone="ok">{notice}</Banner>

      <Tabs
        tabs={[{ key: "online", label: "Online Invoice" }, { key: "pos", label: "POS Bill" }]}
        active={filters.channel}
        onChange={(channel) => setFilters((f) => ({ limit: f.limit, status: "", pay: "", channel, page: 1 }))}
      />

      <div className="toolbar products-filters">
        <span className="search-field orders-search">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            type="search"
            placeholder="Search order no, bill no, customer, phone, item or amount…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search orders"
          />
        </span>
        <Select
          aria-label="Order status"
          value={filters.status}
          onChange={(e) => {
            const value = e.target.value;
            // Pending orders are whatever is still open, however old, so
            // that bucket (and All) looks across all time.
            if (value === buckets.find((b) => b.label === "Pending").value) setRange({ from: "", to: "" });
            setFilters((f) => ({ ...f, status: value, page: 1 }));
          }}
        >
          {buckets.map((b) => (
            <option key={b.label} value={b.value}>{b.value ? b.label : "All statuses"}</option>
          ))}
        </Select>
        <Select
          aria-label="Payment"
          value={filters.pay || ""}
          onChange={(e) => {
            const value = e.target.value;
            setFilters((f) => ({ ...f, pay: value, page: 1 }));
          }}
        >
          {(filters.channel === "pos" ? POS_PAY : ONLINE_PAY).map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </Select>
        {filters.channel === "online" ? (
          <Select
            aria-label="Opened or unopened"
            value={filters.unopened || ""}
            onChange={(e) => {
              const value = e.target.value;
              setFilters((f) => ({ ...f, unopened: value, page: 1 }));
            }}
          >
            <option value="">All orders</option>
            <option value="true">{unopened ? `Unopened (${unopened})` : "Unopened"}</option>
            <option value="false">Opened</option>
          </Select>
        ) : null}
        <span className="spacer" />
        {q ? <span className="muted orders-search-note">Searching all dates</span> : null}
        <DateFilter
          value={range}
          onChange={(next) => {
            setRange(next);
            setFilters((f) => ({ ...f, page: 1 }));
          }}
        />
      </div>

      {unopened > 0 && filters.channel === "online" ? (
        <div className="orders-unread">
          <span className="notif-dot" />
          <strong>
            {unopened} unopened {unopened === 1 ? "order" : "orders"}
          </strong>
          <span className="spacer" />
          <button type="button" className="btn sm" onClick={markAllRead}>Mark all as read</button>
        </div>
      ) : null}

      <Card tight>
        {loading ? (
          <Loading />
        ) : (
          <>
            <Table
              title="Orders" search={false}
              columns={[
                {
                  key: "code",
                  label: "Order",
                  render: (row) => (
                    <div className="stack">
                      <span className="row-title mono">
                        {row.code}
                        {row.alertSince ? <span className="order-new-tag">NEW</span> : null}
                      </span>
                      <span className="row-sub">{when(row.placedAt)}</span>
                    </div>
                  ),
                },
                {
                  key: "customer",
                  label: "Customer",
                  render: (row) => (
                    <span className="person-cell">
                      <Avatar name={row.customerSnapshot?.name} />
                      <span className="stack">
                        <span className="row-title">{row.customerSnapshot?.name || "—"}</span>
                        <span className="row-sub">{row.customerSnapshot?.phone}</span>
                      </span>
                    </span>
                  ),
                },
                {
                  key: "items",
                  label: "Items",
                  align: "right",
                  render: (row) => <span className="count-pill">{row.items?.length || 0}</span>,
                },
                {
                  key: "total",
                  label: "Total",
                  align: "right",
                  render: (row) => <strong>{rupees(row.pricing?.total)}</strong>,
                },
                {
                  key: "payment",
                  label: "Payment",
                  render: (row) => (
                    <div className="stack">
                      <Pill tone={payStatus(row.payment).tone}>{payStatus(row.payment).label}</Pill>
                      <span className="nowrap pay-method faint">{row.payment?.method?.toUpperCase()}</span>
                    </div>
                  ),
                },
                {
                  key: "status",
                  label: "Status",
                  render: (row) => (
                    <div className="stack">
                      <Pill tone={statusTone(row.status, statuses)}>
                        {statuses[row.status]?.label || row.status}
                      </Pill>
                      {row.cancellation?.reason ? (
                        <span className="row-sub order-cancel-why" title={row.cancellation.reason}>
                          {row.cancellation.byRole === "customer" ? "Customer: " : ""}
                          {row.cancellation.reason}
                        </span>
                      ) : null}
                    </div>
                  ),
                },
                {
                  key: "partner",
                  label: "Delivery",
                  render: (row) => {
                    if (row.source === "pos" && !row.delivery?.partnerName) {
                      return <span className="person-cell"><Avatar name={POS_DELIVERED_BY} size={26} /><span>{POS_DELIVERED_BY}</span></span>;
                    }
                    const assigned = row.delivery?.partner ? String(row.delivery.partner) : "";
                    // Riders for this order's store (a rider with no store set works for all).
                    const choices = partners.filter(
                      (p) => !p.stores?.length || p.stores.includes(String(row.store))
                    );
                    if (!canAssign || CLOSED.includes(row.status)) {
                      return row.delivery?.partnerName ? (
                        <span className="person-cell"><Avatar name={row.delivery.partnerName} size={26} /><span>{row.delivery.partnerName}</span></span>
                      ) : (
                        <span className="faint">—</span>
                      );
                    }
                    if (editing.id !== row.id) {
                      return (
                        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                          {row.delivery?.partnerName ? (
                            <span className="person-cell"><Avatar name={row.delivery.partnerName} size={26} /><span>{row.delivery.partnerName}</span></span>
                          ) : (
                            <span className="faint">—</span>
                          )}
                          <button
                            className="btn sm"
                            onClick={() => setEditing({ id: row.id, partner: assigned })}
                          >
                            {assigned ? "Edit" : "Assign"}
                          </button>
                        </div>
                      );
                    }
                    const busy = assigningId === row.id;
                    return (
                      <div className="row-actions" onClick={(e) => e.stopPropagation()} style={{ flexWrap: "nowrap" }}>
                        <Select
                          value={editing.partner}
                          disabled={busy}
                          onChange={(e) => setEditing({ id: row.id, partner: e.target.value })}
                          aria-label="Delivery boy"
                          style={{ minWidth: 140 }}
                        >
                          <option value="">Select delivery boy</option>
                          {row.delivery?.partnerName && !choices.some((p) => p.id === assigned) ? (
                            <option value={assigned}>{row.delivery.partnerName}</option>
                          ) : null}
                          {choices.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </Select>
                        <button
                          className="btn sm primary"
                          disabled={!editing.partner || editing.partner === assigned || busy}
                          onClick={() => assign(row, editing.partner)}
                        >
                          {busy ? "Saving…" : "Save"}
                        </button>
                        <button
                          className="btn sm"
                          disabled={busy}
                          onClick={() => setEditing({ id: null, partner: "" })}
                        >
                          Cancel
                        </button>
                      </div>
                    );
                  },
                },
                ...(canDelete
                  ? [
                      {
                        key: "actions",
                        label: "Actions",
                        align: "right",
                        exportable: false,
                        sortable: false,
                        render: (row) => (
                          <button
                            type="button"
                            className="icon-delete"
                            title={`Delete ${row.code}`}
                            aria-label={`Delete ${row.code}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirming(row);
                            }}
                          >
                            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
                            </svg>
                          </button>
                        ),
                      },
                    ]
                  : []),
              ]}
              rows={data.items.map((row) => ({ ...row, partner: row.delivery?.partnerName || (row.source === "pos" ? POS_DELIVERED_BY : "") }))}
              rowClass={(row) => (row.alertSince ? "order-unopened" : "")}
              onRowClick={(row) => navigate(`/orders/${row.id}`)}
              empty={<Empty title="No orders" hint="Orders placed from the app or website land here." />}
            />
            <Pagination meta={data.meta} onPage={(page) => setFilters((f) => ({ ...f, page }))} onLimit={(limit) => setFilters((f) => ({ ...f, limit, page: 1 }))} />
          </>
        )}
      </Card>

      {confirming && (
        <ConfirmDialog
          title="Delete this order?"
          message={confirming.code}
          confirmLabel="Delete"
          onAnswer={(yes) => {
            const row = confirming;
            setConfirming(null);
            if (yes && !deleting) removeOrder(row);
          }}
        />
      )}
    </div>
  );
}
