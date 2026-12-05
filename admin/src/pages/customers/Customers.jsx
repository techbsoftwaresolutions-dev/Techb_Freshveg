import Select from "../../components/Select";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { useApi } from "../../api/useApi";
import FormRoute from "../../components/FormRoute";
import { useAuth } from "../../context/AuthContext";
import { Avatar } from "../orders/Orders";
import { IconCustomers, IconOrders, IconWallet, IconOffers } from "../../components/Icons";
import {
  Banner, Card, Divider, Empty, Field, Loading, Modal, Pagination, Pill, Stat, Table, Tabs, rupees, when, ChipDropdown } from "../../components/ui";

export default function Customers() {
  const { can } = useAuth();
  const canManage = can("customers.manage");

  const [filters, setFilters] = useState({ search: "", status: "", activeWithin: "", page: 1 });
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(null);

  // Typing in the search box waits 250 ms before asking the server; the 20-row page then comes
  // from the shared cache, and the previous page stays visible while the next one loads.
  const [searchTerm, setSearchTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(filters.search), filters.search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [filters.search]);
  const listQ = useApi("/customers", { limit: 20, ...filters, search: searchTerm });
  const data = listQ.data || { items: [], meta: null };
  const loading = listQ.loading;
  const load = listQ.reload;

  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: key === "page" ? value : 1 }));

  return (
    <div className="page products-page customers-page">
      <div className="page-head">
        <div>
          <h1>Customers</h1>
          {listQ.data?.activeNow != null ? (
            <p className="muted">
              <Pill tone={listQ.data.activeNow ? "ok" : undefined}>{listQ.data.activeNow} active now</Pill> signed in and using the site or app in the last 15 minutes
            </p>
          ) : null}
        </div>
      </div>

      <Banner tone="error">{error || (listQ.error && !listQ.data ? listQ.error.message : "")}</Banner>

      <div className="toolbar products-filters">
        <span className="search-field">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            type="search"
            placeholder="Search name, phone, email, address or pincode…"
            value={filters.search}
            onChange={(e) => set("search", e.target.value)}
          />
        </span>
        <ChipDropdown ariaLabel="Status" options={[{ value: "", label: "All" }, { value: "active", label: "Active" }, { value: "blocked", label: "Blocked" }]} value={filters.status} onChange={(v) => set("status", v)} />
        <ChipDropdown ariaLabel="Activity" options={[{ value: "", label: "Any activity" }, { value: "15", label: "Active now (15 min)" }, { value: "60", label: "Last hour" }, { value: "1440", label: "Today (24 h)" }, { value: "10080", label: "This week" }]} value={filters.activeWithin} onChange={(v) => set("activeWithin", v)} />
      </div>

      <Card tight>
        {loading ? (
          <Loading />
        ) : (
          <>
            <Table
              title="Customers" search={false}
              columns={[
                {
                  key: "name",
                  label: "Customer",
                  render: (row) => (
                    <span className="person-cell">
                      <Avatar name={row.name || row.phone} />
                      <span className="stack">
                        <span className="row-title">{row.name || "—"}</span>
                        <span className="row-sub">{row.phone}{row.email ? ` · ${row.email}` : ""}</span>
                      </span>
                    </span>
                  ),
                },
                { key: "orders", label: "Orders", align: "right", render: (row) => <span className="count-pill">{row.orders || 0}</span> },
                {
                  key: "referralCount",
                  label: "Referrals",
                  align: "right",
                  render: (row) =>
                    row.referralCount ? (
                      <span className="stack" style={{ alignItems: "flex-end" }} title={`${row.referralRewarded || 0} rewarded`}>
                        <span className="count-pill">{row.referralCount}</span>
                        <span className="row-sub">{row.referralRewarded || 0} rewarded</span>
                      </span>
                    ) : (
                      <span className="faint">0</span>
                    ),
                },
                {
                  key: "totalSpend",
                  label: "Spend",
                  align: "right",
                  render: (row) => <strong>{rupees(row.totalSpend)}</strong>,
                },
                {
                  key: "lastOrderAt",
                  label: "Last order",
                  render: (row) => <span className="muted">{row.lastOrderAt ? when(row.lastOrderAt) : "Never"}</span>,
                },
                {
                  key: "lastActiveAt",
                  label: "Last active",
                  render: (row) => <span className="muted">{row.lastActiveAt ? when(row.lastActiveAt) : "—"}</span>,
                },
                {
                  key: "walletBalance",
                  label: "Wallet",
                  align: "right",
                  render: (row) => (row.walletBalance ? rupees(row.walletBalance) : "—"),
                },
                {
                  key: "loyaltyPoints",
                  label: "Points",
                  align: "right",
                  render: (row) => row.loyaltyPoints || "—",
                },
                {
                  key: "status",
                  label: "Status",
                  render: (row) => (
                    <Pill tone={row.status === "active" ? "ok" : "danger"}>{row.status}</Pill>
                  ),
                },
                {
                  key: "actions",
                  label: "",
                  align: "right",
                  sortable: false,
                  exportable: false,
                  render: (row) =>
                    canManage && (
                      <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                        <button type="button" className="icon-edit" title={`Edit ${row.name || row.phone}`} aria-label={`Edit ${row.name || row.phone}`} onClick={() => navigate(`/customers/${row.id}/edit`)}>
                          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" /></svg>
                        </button>
                        <button type="button" className="icon-delete" title={`Delete ${row.name || row.phone}`} aria-label={`Delete ${row.name || row.phone}`} onClick={() => setDeleting(row)}>
                          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
                        </button>
                      </div>
                    ),
                },
              ]}
              rows={data.items}
              onRowClick={(row) => navigate(`/customers/${row.id}`)}
              empty={<Empty title="No customers yet" hint="Accounts are created the first time someone signs in." />}
            />
            <Pagination meta={data.meta} onPage={(page) => set("page", page)} onLimit={(n) => set("limit", n)} />
          </>
        )}
      </Card>

      {deleting ? (
        <DeleteCustomerModal
          customer={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            load();
          }}
          onBlocked={() => {
            setDeleting(null);
            load();
          }}
        />
      ) : null}
    </div>
  );
}

// /customers/:id — one customer's record (orders, wallet, points, addresses)
// as a page. The small balance adjustments it offers stay as dialogs.
export function CustomerPage() {
  const { can } = useAuth();
  return (
    <FormRoute
      backTo="/customers"
      backLabel="Customers"
      load={async (id) => (id ? { id } : null)}
      render={({ id }, back) => (
        <CustomerDrawer id={id} canManage={can("customers.manage")} onClose={back} onChanged={() => {}} />
      )}
    />
  );
}

// /customers/:id/edit — the edit form as a page, like the other add/edit forms.
export function CustomerEditPage() {
  return (
    <FormRoute
      backTo="/customers"
      backLabel="Customers"
      load={async (id) => (id ? (await api.get(`/customers/${id}`)).customer : null)}
      render={(customer, back) => (
        <EditCustomerModal customer={customer} onClose={() => back()} onSaved={() => back("/customers")} />
      )}
    />
  );
}

function CustomerDrawer({ id, canManage, onClose, onChanged }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("orders");
  const [adjusting, setAdjusting] = useState(null);
  const [deletingCustomer, setDeletingCustomer] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api
      .get(`/customers/${id}`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) {
    return <Modal title="Customer" onClose={onClose} wide><Loading /></Modal>;
  }

  const { customer, orders, wallet, loyalty, stats, referral } = data;

  return (
    <Modal
      title={
        <div className="inline">
          <h2>Customer</h2>
          <Pill tone={customer.status === "active" ? "ok" : "danger"}>{customer.status}</Pill>
        </div>
      }
      onClose={onClose}
      wide
      footer={<button className="btn" onClick={onClose}>Close</button>}
    >
      <Banner tone="error">{error}</Banner>

      <div className="cust-profile">
        <Avatar name={customer.name || customer.phone} size={72} />
        <div className="cust-profile-main">
          <h3>{customer.name || customer.phone}</h3>
          <div className="cust-contact">
            <a href={`tel:${customer.phone}`}>{customer.phone}</a>
            {customer.email ? <a href={`mailto:${customer.email}`}>{customer.email}</a> : null}
          </div>
          <div className="cust-meta">
            {customer.createdAt ? <span>Joined {when(customer.createdAt)}</span> : null}
            <span>{stats.lastOrderAt || orders[0]?.placedAt ? `Last order ${when(stats.lastOrderAt || orders[0].placedAt)}` : "No orders yet"}</span>
            {customer.referralCode ? <span>Referral code <b className="mono">{customer.referralCode}</b></span> : null}
            <span>
              Referred <b>{referral?.invited || 0}</b> {referral?.invited === 1 ? "person" : "people"}
              {referral?.invited ? ` (${referral.rewarded} rewarded)` : ""}
            </span>
            {referral?.referredBy ? (
              <span>
                Joined with{" "}
                <Link to={`/customers/${referral.referredBy.id}`}>{referral.referredBy.name || referral.referredBy.phone}</Link>
                &apos;s code
              </span>
            ) : null}
          </div>
        </div>
        <div className="cust-profile-actions">
          <a className="btn sm" href={`tel:${customer.phone}`}>Call</a>
          {canManage ? (
            <>
              <button className="btn sm" onClick={() => navigate(`/customers/${id}/edit`)}>Edit</button>
              <button className="btn sm danger" onClick={() => setDeletingCustomer(true)}>Delete</button>
            </>
          ) : null}
        </div>
      </div>

      <div className="grid cols-4" style={{ marginBottom: 16 }}>
        <Stat label="Orders" value={stats.orders} foot={`${stats.delivered} delivered`} icon={IconOrders} hue="blue" />
        <Stat label="Lifetime spend" value={rupees(stats.totalSpend)} foot={`avg ${rupees(stats.averageOrder)}`} icon={IconCustomers} hue="green" />
        <Stat label="Wallet" value={rupees(customer.walletBalance)} foot={canManage ? "Use the buttons below to adjust" : undefined} icon={IconWallet} hue="violet" />
        <Stat label="Points" value={customer.loyaltyPoints} icon={IconOffers} hue="amber" />
      </div>

      {canManage ? (
        <div className="inline" style={{ marginBottom: 14, gap: 8 }}>
          <button className="btn sm" onClick={() => setAdjusting("wallet")}>Adjust wallet</button>
          <button className="btn sm" onClick={() => setAdjusting("loyalty")}>Adjust points</button>
        </div>
      ) : null}

      <Tabs
        tabs={[
          { key: "orders", label: "Orders", count: orders.length },
          { key: "wallet", label: "Wallet", count: wallet.length },
          { key: "loyalty", label: "Points", count: loyalty.length },
          { key: "addresses", label: "Addresses", count: customer.addresses?.length },
          { key: "referrals", label: "Referrals", count: referral?.invited || 0 },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === "orders" ? (
        <Table
          title="Customer orders"
          columns={[
            {
              key: "code",
              label: "Order",
              render: (row) => (
                <div className="stack">
                  <Link to={`/orders/${row.id}`} className="mono" onClick={onClose}>{row.code}</Link>
                  <span className="row-sub">{when(row.placedAt)}</span>
                </div>
              ),
            },
            { key: "items", label: "Items", align: "right", render: (row) => row.items?.length },
            { key: "total", label: "Total", align: "right", render: (row) => rupees(row.pricing?.total) },
            {
              key: "status",
              label: "Status",
              render: (row) => (
                <Pill tone={row.status === "DELIVERED" ? "ok" : "info"}>
                  {row.status.replace(/_/g, " ").toLowerCase()}
                </Pill>
              ),
            },
          ]}
          rows={orders}
          empty={<Empty title="No orders yet" />}
        />
      ) : null}

      {tab === "wallet" ? (
        <Table
          title="Wallet ledger"
          columns={[
            { key: "when", label: "When", render: (row) => when(row.createdAt) },
            { key: "reason", label: "Reason", render: (row) => <span className="muted">{row.reason.replace(/_/g, " ")}</span> },
            { key: "note", label: "Note", render: (row) => <span className="row-sub">{row.note || "—"}</span> },
            {
              key: "amount",
              label: "Amount",
              align: "right",
              render: (row) => (
                <strong style={{ color: row.amount > 0 ? "var(--ok)" : "var(--danger)" }}>
                  {row.amount > 0 ? "+" : "−"}{rupees(Math.abs(row.amount))}
                </strong>
              ),
            },
            { key: "balanceAfter", label: "Balance", align: "right", render: (row) => rupees(row.balanceAfter) },
          ]}
          rows={wallet}
          empty={<Empty title="No wallet activity" hint="Refunds, cashback and adjustments appear here." />}
        />
      ) : null}

      {tab === "loyalty" ? (
        <Table
          title="Loyalty points"
          columns={[
            { key: "when", label: "When", render: (row) => when(row.createdAt) },
            { key: "reason", label: "Reason", render: (row) => <span className="muted">{row.reason}</span> },
            { key: "order", label: "Order", render: (row) => <span className="mono row-sub">{row.orderCode || "—"}</span> },
            {
              key: "points",
              label: "Points",
              align: "right",
              render: (row) => (
                <strong style={{ color: row.points > 0 ? "var(--ok)" : "var(--danger)" }}>
                  {row.points > 0 ? "+" : ""}{row.points}
                </strong>
              ),
            },
            { key: "balanceAfter", label: "Balance", align: "right" },
          ]}
          rows={loyalty}
          empty={<Empty title="No points activity" />}
        />
      ) : null}

      {tab === "referrals" ? (
        <Table
          title="People referred"
          columns={[
            {
              key: "name",
              label: "Friend",
              render: (row) => (
                <span className="stack">
                  <span className="row-title">{row.name || "—"}</span>
                  <span className="row-sub">{row.phone}</span>
                </span>
              ),
            },
            { key: "joinedAt", label: "Joined", render: (row) => <span className="muted">{when(row.joinedAt)}</span> },
            {
              key: "status",
              label: "Status",
              render: (row) => (
                <Pill tone={row.status === "rewarded" ? "ok" : row.status === "pending" ? "warn" : undefined}>
                  {row.status === "pending" ? "waiting for first order" : row.status}
                </Pill>
              ),
            },
            { key: "qualifyingOrderCode", label: "First order", render: (row) => <span className="mono row-sub">{row.qualifyingOrderCode || "—"}</span> },
            {
              key: "reward",
              label: "Reward",
              align: "right",
              render: (row) => (row.status === "rewarded" ? <strong>{rupees(row.reward)}</strong> : <span className="faint">—</span>),
            },
          ]}
          rows={referral?.friends || []}
          onRowClick={(row) => row.customerId && navigate(`/customers/${row.customerId}`)}
          empty={<Empty title="No referrals yet" hint={`Nobody has signed up with ${customer.referralCode || "this customer's"} code.`} />}
        />
      ) : null}

      {tab === "addresses" ? (
        <div className="address-grid">
          {(customer.addresses || []).map((address) => (
            <div key={address.id} className="address-card">
              <div className="inline">
                <strong>{address.label}</strong>
                {address.isDefault ? <Pill tone="accent">default</Pill> : null}
              </div>
              <div className="muted" style={{ fontSize: 13 }}>
                {[address.line1, address.line2, address.landmark, address.city, address.pincode]
                  .filter(Boolean)
                  .join(", ")}
              </div>
            </div>
          ))}
          {!customer.addresses?.length ? <Empty title="No saved addresses" /> : null}
        </div>
      ) : null}

      {deletingCustomer ? (
        <DeleteCustomerModal
          customer={{ ...customer, orders: stats.orders }}
          onClose={() => setDeletingCustomer(false)}
          onDeleted={() => {
            setDeletingCustomer(false);
            onChanged();
            onClose();
          }}
          onBlocked={() => {
            setDeletingCustomer(false);
            load();
            onChanged();
          }}
        />
      ) : null}

      {adjusting ? (
        <AdjustModal
          kind={adjusting}
          customerId={id}
          onClose={() => setAdjusting(null)}
          onSaved={() => {
            setAdjusting(null);
            load();
            onChanged();
          }}
        />
      ) : null}
    </Modal>
  );
}

function AdjustModal({ kind, customerId, onClose, onSaved }) {
  const isWallet = kind === "wallet";
  const [value, setValue] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      if (isWallet) {
        await api.post(`/customers/${customerId}/wallet`, { amount: Math.round(value * 100), note });
      } else {
        await api.post(`/customers/${customerId}/loyalty`, { points: Math.round(value), note });
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isWallet ? "Adjust wallet balance" : "Adjust loyalty points"}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !value || !note.trim()} onClick={save}>
            {busy ? "Saving…" : "Apply adjustment"}
          </button>
        </>
      }
    >
      <Banner tone="error">{error}</Banner>

      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        Use a negative number to take {isWallet ? "money" : "points"} away. This writes a ledger
        entry with your name against it — the note is required because a balance nobody can explain
        is worse than no balance at all.
      </p>

      <Field label={isWallet ? "Amount (₹)" : "Points"}>
        <input type="number" autoFocus value={value} onChange={(e) => setValue(Number(e.target.value))} />
      </Field>

      <Field label="Reason">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={isWallet ? "Goodwill for a late delivery" : "Correction after a failed redemption"}
        />
      </Field>
    </Modal>
  );
}

function EditCustomerModal({ customer, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: customer.name || "",
    phone: customer.phone || "",
    email: customer.email || "",
    status: customer.status || "active",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const phoneOk = /^\d{10}$/.test(form.phone);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.patch(`/customers/${customer.id}`, form);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Edit customer"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !phoneOk} onClick={save}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      <Banner tone="error">{error}</Banner>
      <div className="newcat-layout">
        <div className="newcat-fields">
          <Field label="Name">
            <input type="text" autoFocus value={form.name} onChange={set("name")} placeholder="Customer name" />
          </Field>
          <div className="grid cols-2">
            <Field
              label="Phone"
              error={form.phone && !phoneOk ? "Enter a 10-digit number" : ""}
            >
              <input type="tel" inputMode="numeric" maxLength={10} value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, "") }))} />
            </Field>
            <Field label="Status" help="Blocked customers can't sign in or order.">
              <Select value={form.status} onChange={set("status")}>
                <option value="active">Active</option>
                <option value="blocked">Blocked</option>
              </Select>
            </Field>
          </div>
          <Field label="Email">
            <input type="email" value={form.email} onChange={set("email")} placeholder="name@example.com" />
          </Field>
        </div>

        <aside className="newcat-preview" aria-label="Preview">
          <span className="newcat-preview-label">Preview</span>
          <div className="newcat-tile">
            <Avatar name={form.name || form.phone} size={72} />
            <strong>{form.name.trim() || "Customer name"}</strong>
            <span className="newcat-where">{form.status === "blocked" ? "Blocked" : "Active"}</span>
            <span className="muted" style={{ fontSize: 12.5 }}>{form.phone || "Phone number"}{form.email ? ` · ${form.email}` : ""}</span>
          </div>
        </aside>
      </div>
    </Modal>
  );
}

function DeleteCustomerModal({ customer, onClose, onDeleted, onBlocked }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refused, setRefused] = useState(false);
  const label = customer.name || customer.phone;
  const hasBalance = customer.walletBalance > 0 || customer.loyaltyPoints > 0;

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api.delete(`/customers/${customer.id}`);
      onDeleted();
    } catch (err) {
      setError(err.message);
      setRefused(err.status === 409 || /can't be deleted/i.test(err.message));
    } finally {
      setBusy(false);
    }
  }

  async function blockInstead() {
    setBusy(true);
    setError("");
    try {
      await api.patch(`/customers/${customer.id}`, { status: "blocked" });
      onBlocked();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const balance = [
    customer.walletBalance > 0 ? `${rupees(customer.walletBalance)} wallet` : "",
    customer.loyaltyPoints > 0 ? `${customer.loyaltyPoints} points` : "",
  ].filter(Boolean).join(" · ");

  // Same small centred card as every other delete; if the customer has orders
  // (the server refuses), it offers blocking instead.
  return (
    <div className="confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="del-customer-title">
        <span className="confirm-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
          </svg>
        </span>
        <h2 id="del-customer-title">{refused ? "Can't delete this customer" : "Delete this customer?"}</h2>
        <p className="confirm-message">{label}</p>
        {refused ? (
          <p className="confirm-note">They have orders on record. Block them instead.</p>
        ) : error ? (
          <p className="confirm-note error">{error}</p>
        ) : hasBalance ? (
          <p className="confirm-note">Has {balance}</p>
        ) : null}
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy} autoFocus>
            Cancel
          </button>
          {refused ? (
            customer.status === "blocked" ? null : (
              <button type="button" className="btn primary" disabled={busy} onClick={blockInstead}>
                {busy ? "Blocking…" : "Block"}
              </button>
            )
          ) : (
            <button type="button" className="btn confirm-danger" disabled={busy} onClick={remove}>
              {busy ? "Deleting…" : "Delete"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
