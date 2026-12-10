import { useGoBack } from "../../lib/pageState";
import DatePicker from "../../components/DatePicker";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { Banner, Card, Empty, Field, Loading, Modal, Pill, payStatus, rupees, useConfirm, when } from "../../components/ui";
import SelectMenu from "../../components/SelectMenu";
import { toast } from "../../components/toast";
import { Avatar, POS_DELIVERED_BY, statusTone } from "./Orders";
import {
  buildInvoice,
  downloadInvoiceFile,
  invoicePdfBlob,
  loadInvoiceSetup,
  printInvoice,
  whatsappUrl,
} from "./invoice";

// Same buckets as the customer's tracking page (website/app/orders/[id]).
const LIVE_CLOSED = ["DELIVERED", "CANCELLED", "REJECTED", "REFUNDED"];
const LIVE_RIDING = ["ASSIGNED_TO_DELIVERY", "PICKED_UP", "OUT_FOR_DELIVERY", "ARRIVED"];

const blobBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("The bill could not be read"));
    reader.readAsDataURL(blob);
  });

export default function OrderDetail() {
  const [, confirmDialog] = useConfirm();
  const { id } = useParams();
  const goBack = useGoBack("/orders");
  const { can } = useAuth();

  const [order, setOrder] = useState(null);
  const [timeline, setTimeline] = useState([]);
  // `actions` is what the API says this user may do from here — the buttons
  // are not a frontend guess at the state machine, they are the state machine.
  const [actions, setActions] = useState([]);
  const [statuses, setStatuses] = useState({});
  const [partners, setPartners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // Cancel / Reject waiting for its reason (the dialog below).
  const [exiting, setExiting] = useState(null);
  const [error, setError] = useState("");
  const [assigning, setAssigning] = useState(false);
  // Items ticked for "Deliver later", and the popup that asks for the date.
  const [picked, setPicked] = useState([]);
  const [delaying, setDelaying] = useState(false);
  const [deliveryTimes, setDeliveryTimes] = useState([]);

  const load = useCallback(async () => {
    // force: always ask the server - this page polls for the rider's progress.
    const data = await api.get(`/orders/${id}`, undefined, { force: true });
    setOrder(data.order);
    setTimeline(data.timeline);
    setActions(data.actions);
    setDeliveryTimes(data.deliveryTimes || []);
  }, [id]);

  useEffect(() => {
    Promise.all([load(), api.get("/orders/statuses")])
      .then(([, s]) => setStatuses(Object.fromEntries(s.statuses.map((x) => [x.key, x]))))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [load]);

  // Follow the delivery live, like the customer's tracking page: when the
  // rider starts, picks up, arrives or delivers, this page updates on its own
  // instead of waiting for a manual refresh. Every 10s while a rider has it,
  // 20s otherwise; stops once the order is closed and pauses in a hidden tab.
  const liveStatus = order?.status;
  useEffect(() => {
    if (!liveStatus || LIVE_CLOSED.includes(liveStatus)) return undefined;
    const riding = LIVE_RIDING.includes(liveStatus);
    const refresh = () => {
      if (!document.hidden) load().catch(() => {});
    };
    const timer = setInterval(refresh, riding ? 10000 : 20000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [liveStatus, load]);

  // Picks (or adds) the delivery time and tells the customer straight away.
  async function sendDeliveryTime(body) {
    setBusy(true);
    setError("");
    try {
      const res = await api.post(`/orders/${id}/delivery-time`, body);
      if (res.deliveryTimes) setDeliveryTimes(res.deliveryTimes);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function advance(status, note = "") {
    setBusy(true);
    setError("");
    try {
      await api.post(`/orders/${id}/status`, { status, note });
      await load();
    } catch (err) {
      // Usually the order moved on while this page was open (the delivery
      // partner finished it in the app, or this was clicked twice). Show the
      // order as it really is now instead of leaving the old status on screen.
      await load().catch(() => {});
      setError(
        err.status === 409
          ? "This order was just updated by someone else — it now shows its latest status."
          : err.message
      );
    } finally {
      setBusy(false);
    }
  }



  async function openAssign() {
    setAssigning(true);
    setError("");
    try {
      // Read the roster live, with today's load, rather than caching a list
      // that goes stale between dispatches.
      const data = await api.get("/orders/delivery/partners", { store: order.store });
      setPartners(data.partners);
    } catch (err) {
      setError(err.message);
      setPartners([]);
    }
  }

  async function assign(partnerId) {
    setBusy(true);
    try {
      await api.post(`/orders/${id}/assign`, { partner: partnerId });
      setAssigning(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }



  async function delayItems({ expectedOn, reason }) {
    setBusy(true);
    setError("");
    try {
      await api.post(`/orders/${id}/delay-items`, { items: picked, expectedOn, reason });
      setDelaying(false);
      setPicked([]);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }



  async function delayedArrived(...items) {
    setBusy(true);
    setError("");
    try {
      await api.post(`/orders/${id}/delayed-items/delivered`, { items: items.map((i) => i.id) });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }



  // Builds the invoice from the loaded order (plus the store letterhead) at
  // click time, so it always reflects the order as it is now.
  async function currentInvoice() {
    // Read the template fresh each time, so a change in Settings -> Print
    // applies to the very next print or download.
    // The invoice gets its own number (STORE/FY/00001), separate from the
    // order number; the server issues it the first time it is needed.
    const [{ header, template, fontSize }, invoiceNo] = await Promise.all([
      loadInvoiceSetup(order.store),
      order.invoiceNo
        ? order.invoiceNo
        : api.post(`/orders/${order.id}/invoice-number`).then((r) => r.invoiceNo).catch(() => ""),
    ]);
    if (invoiceNo && invoiceNo !== order.invoiceNo) setOrder((o) => (o ? { ...o, invoiceNo } : o));
    return buildInvoice({ ...order, invoiceNo: invoiceNo || order.invoiceNo }, header, {
      template,
      fontSize,
      packLabel: (item) => formatPackSize(item.packSize, item.variantName),
      statusLabel: statuses[order.status]?.label,
    });
  }

  async function printOrderInvoice() {
    try {
      printInvoice(await currentInvoice());
    } catch (err) {
      setError(`Could not print the invoice: ${err.message}`);
    }
  }

  async function downloadInvoice(format) {
    try {
      // The "Save as" window opens first, then the invoice is loaded and built.
      await downloadInvoiceFile(currentInvoice, format, order.code);
    } catch (err) {
      setError(`Could not create the invoice: ${err.message}`);
    }
  }

  async function shareLink() {
    const link = window.location.href;
    try {
      await navigator.clipboard.writeText(link);
      toast("Order link copied");
    } catch {
      window.prompt("Copy this link", link);
    }
  }

  // Sends the customer their bill on WhatsApp: one line, with the PDF. The
  // server sends it by itself when the shop's WhatsApp Business account is
  // connected. The button never leaves this page; `manual` (Share → WhatsApp)
  // opens the customer's chat instead, with the message ready to send.
  async function whatsappBill({ manual = false } = {}) {
    // Open the tab first (synchronously) so the browser doesn't block it as a popup.
    const tab = manual ? window.open("", "_blank") : null;
    setBusy(true);
    setError("");
    try {
      const pdf = await blobBase64(await invoicePdfBlob(await currentInvoice()));
      const res = await api.post(`/orders/${id}/whatsapp-bill`, { pdf, manual });
      if (manual) {
        const url = whatsappUrl(res.phone, res.text);
        if (tab) tab.location.href = url;
        else window.location.href = url;
      } else if (res.sent) {
        toast(`Bill sent to the customer on WhatsApp (${res.phone})`);
      } else {
        setError(
          res.reason
            ? `WhatsApp did not send the bill: ${res.reason}`
            : "The bill was not sent: the shop's WhatsApp Business account is not connected yet. To send it yourself, use Share → WhatsApp."
        );
      }
    } catch (err) {
      tab?.close();
      setError(`Could not send the bill: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page"><Loading /></div>;
  if (!order) {
    return (
      <div className="page">
        <Card>
          <Empty
            title="This order no longer exists"
            hint="It may have been deleted. Refunds stay under Payments → Refunds."
          />
          <div style={{ textAlign: "center", paddingBottom: 20 }}>
            <button className="btn primary" onClick={goBack}>Back</button>
          </div>
        </Card>
      </div>
    );
  }

  // The way forward, and the ways out, kept apart so "Cancel order" is never
  // the button sitting where "Start packing" was a second ago. Assigning a
  // partner needs orders.assign as well as orders.manage.
  const forward = actions.filter(
    (a) => a.kind !== "danger" && (a.status !== "ASSIGNED_TO_DELIVERY" || can("orders.assign"))
  );
  const exits = actions.filter((a) => a.kind === "danger");
  // A counter (POS) bill is handed over in the shop: nothing to track, no rider.
  const isPos = order.source === "pos";

  // Items can be moved to a later delivery only until the order goes out: once it is
  // delivered (or closed) everything on it has already reached the customer.
  const canDelay = can("orders.manage") && !["DELIVERED", "CANCELLED", "REJECTED", "REFUNDED"].includes(order.status);
  const waitingItems = order.items.filter((i) => i.deferred?.expectedOn && !i.deferred.deliveredAt);
  const togglePick = (itemId) =>
    setPicked((list) => (list.includes(itemId) ? list.filter((x) => x !== itemId) : [...list, itemId]));

  const address = order.delivery?.address || {};
  const receiverName = String(address.contactName || "").trim() || order.customerSnapshot?.name || "";
  const receiverPhone = address.contactPhone || order.customerSnapshot?.phone || "";
  const digits = (p) => String(p || "").replace(/\D/g, "").slice(-10);
  const accountDiffers =
    Boolean(order.customerSnapshot?.phone || order.customerSnapshot?.name) &&
    (digits(order.customerSnapshot?.phone) !== digits(receiverPhone) ||
      (order.customerSnapshot?.name && order.customerSnapshot.name !== receiverName));
  // weightGrams is per the same reference unit unitPrice is quoted against,
  // so it multiplies by quantity exactly like unitPrice does. Lines whose
  // variant never had a weight set contribute 0, same as an unset price would.
  // Part paid from the wallet, the balance by COD or online.
  const walletSplit = order.pricing?.walletApplied > 0 && order.payment?.method !== "wallet";
  const totalWeightGrams = order.items.reduce((sum, item) => sum + (item.weightGrams || 0) * item.quantity, 0);

  return (
    <div className="page products-page order-page">
      {confirmDialog}
      {exiting ? (
        <ExitReasonDialog
          action={exiting}
          code={order.code}
          busy={busy}
          onClose={() => setExiting(null)}
          onConfirm={async (reason) => {
            const action = exiting;
            setExiting(null);
            await advance(action.status, reason);
          }}
        />
      ) : null}
      {order.cancellation?.reason ? (
        <div className="order-cancel-note" role="note">
          <strong>
            {order.cancellation.byRole === "customer"
              ? "Cancelled by the customer"
              : order.status === "REJECTED"
                ? "Rejected by the store"
                : order.cancellation.byRole === "system"
                  ? "Cancelled automatically"
                  : "Cancelled by the store"}
          </strong>
          <span>Reason: {order.cancellation.reason}</span>
          {order.cancellation.at ? <small>{when(order.cancellation.at)}</small> : null}
        </div>
      ) : null}
      <div className="page-head order-head">
        <div>
          <button type="button" className="form-page-back order-back" onClick={goBack}>
            ← Back
          </button>
          <h1 className="mono">{order.code}</h1>
          <p>
            Placed {when(order.placedAt)} · {order.source} ·{" "}
            <Pill tone={statusTone(order.status, statuses)}>
              {statuses[order.status]?.label || order.status}
            </Pill>
          </p>
        </div>
        <div className="inline">
          <MenuButton
            label="Download"
            icon={<IconDownload />}
            items={[
              { label: "PDF (.pdf)", onClick: () => downloadInvoice("pdf") },
              { label: "Word (.doc)", onClick: () => downloadInvoice("word") },
              { label: "Excel (.xlsx)", onClick: () => downloadInvoice("excel") },
            ]}
          />
          <MenuButton
            label="Share"
            icon={<IconShare />}
            items={[
              { label: "Copy link", onClick: shareLink },
              { label: "WhatsApp", onClick: () => whatsappBill({ manual: true }) },
            ]}
          />
          <button className="btn" onClick={printOrderInvoice}>
            Print
          </button>
        </div>
      </div>

      <Banner tone="error">{error}</Banner>

      <div className="order-summary">
        <div className="order-sum-tile">
          <span className="order-sum-label">Order total</span>
          <strong>{rupees(order.pricing.total)}</strong>
          <span className="order-sum-foot">{order.items.length} item{order.items.length === 1 ? "" : "s"}{totalWeightGrams > 0 ? ` · ${(totalWeightGrams / 1000).toFixed(2)} kg` : ""}</span>
        </div>
        <div className="order-sum-tile">
          <span className="order-sum-label">Payment</span>
          <strong>{walletSplit ? `WALLET + ${(order.payment?.method || "cod").toUpperCase()}` : (order.payment?.method || "cod").toUpperCase()}</strong>
          <span className="order-sum-foot">
            {walletSplit ? (
              <span style={{ marginRight: 6 }}>
                Wallet {rupees(order.pricing.walletApplied)} paid · {(order.payment?.method || "cod").toUpperCase()} {rupees(order.pricing.total)}
              </span>
            ) : null}
            <Pill tone={payStatus(order.payment).tone}>{payStatus(order.payment).label}</Pill>
          </span>
        </div>
        <div className="order-sum-tile">
          <span className="order-sum-label">Customer</span>
          <strong>{address.contactName || order.customerSnapshot?.name || "—"}</strong>
          <span className="order-sum-foot">{address.contactPhone || order.customerSnapshot?.phone || ""}</span>
        </div>
        <div className="order-sum-tile">
          <span className="order-sum-label">Delivery</span>
          <strong>{order.delivery?.partnerName || (isPos ? POS_DELIVERED_BY : "Not assigned")}</strong>
          <span className="order-sum-foot">
            {order.delivery?.partnerName ? order.delivery.partnerPhone : isPos ? "Handed over at the counter" : "Waiting for a partner"}
          </span>
        </div>
      </div>

      {/* Where the order is on its way from "placed" to "delivered", at a
          glance — the same steps the customer sees on their tracker. */}
      {isPos ? null : <StageTracker timeline={timeline} status={order.status} statuses={statuses} />}

      {can("orders.manage") && (forward.length || exits.length) ? (
        <div className="next-step">
          <div className="next-step-copy" title={nextStepHint(order)}>
            <span className="section-label">Next step</span>
            <strong>{nextStepHint(order)}</strong>
          </div>
          <label className="next-step-time">
            <span className="next-step-time-label">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M9 2h6" /></svg>
              Delivery in
            </span>
            <SelectMenu
              value={order.delivery?.etaOption || ""}
              placeholder="Delivery time"
              ariaLabel="Delivery time"
              options={deliveryTimes.map((o) => ({ value: o.key, label: o.label }))}
              onChange={(key) => sendDeliveryTime({ option: key })}
              onAdd={(text) => sendDeliveryTime({ add: text })}
              addPlaceholder="Add new… e.g. Next morning"
            />
          </label>
          <div className="next-step-actions">
            {forward.map((action) => (
              <button
                key={action.status}
                className="btn primary next-step-go"
                disabled={busy}
                onClick={() =>
                  // Assigning is not a bare status change: a partner has to be
                  // chosen, so this opens the picker instead.
                  action.status === "ASSIGNED_TO_DELIVERY" ? openAssign() : advance(action.status)
                }
              >
                {action.label}
              </button>
            ))}
            <button
              type="button"
              className="btn secondary next-step-wa"
              disabled={busy}
              onClick={() => whatsappBill()}
              title="Send this order's bill (PDF) to the customer on WhatsApp"
            >
              <svg viewBox="0 0 32 32" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M16.02 3.2A12.65 12.65 0 0 0 5.12 22.27L3.4 28.6l6.48-1.7a12.63 12.63 0 1 0 6.14-23.7Zm0 22.96c-1.91 0-3.78-.51-5.42-1.48l-.39-.23-3.85 1.01 1.03-3.75-.25-.4a10.26 10.26 0 1 1 8.88 4.85Zm5.63-7.69c-.31-.16-1.82-.9-2.1-1-.29-.1-.5-.15-.71.16-.21.32-.8 1-.98 1.21-.18.21-.36.24-.67.08-.31-.16-1.31-.48-2.5-1.52-.92-.82-1.54-1.83-1.72-2.14-.18-.32-.02-.49.14-.65.14-.14.31-.36.47-.53.16-.18.21-.31.31-.52.11-.21.06-.4-.03-.56-.08-.16-.71-1.71-.97-2.34-.25-.61-.51-.53-.7-.54h-.6c-.21 0-.55.08-.84.4-.29.32-1.1 1.06-1.1 2.59s1.12 3 1.28 3.21c.15.21 2.2 3.36 5.33 4.71.75.32 1.33.51 1.78.65.75.24 1.43.21 1.97.13.6-.09 1.82-.74 2.08-1.45.25-.71.25-1.32.18-1.45-.08-.13-.29-.21-.6-.37Z" /></svg>
              WhatsApp bill
            </button>
            {exits.length ? <span className="next-step-sep" aria-hidden="true" /> : null}
            {exits.map((action) => (
              <button
                key={action.status}
                className="btn ghost next-step-exit"
                disabled={busy}
                onClick={() => setExiting(action)}
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid split">
        <div style={{ display: "grid", gap: 14 }}>
          <Card
            title={
              <h2 className="inline" style={{ gap: 8 }}>
                <IconItemsHero /> Items ({order.items.length})
              </h2>
            }
            tight
            actions={
              <>
                {canDelay ? (
                  <button className="btn sm" disabled={!picked.length || busy} onClick={() => setDelaying(true)}>
                    Deliver later{picked.length ? ` (${picked.length})` : ""}
                  </button>
                ) : null}
                {waitingItems.length ? <Pill tone="warn">{waitingItems.length} arriving later</Pill> : null}
                {waitingItems.length > 1 && can("orders.manage") ? (
                  <button className="btn sm primary" disabled={busy} onClick={() => delayedArrived(...waitingItems)}>
                    Mark all {waitingItems.length} delivered
                  </button>
                ) : null}
                <Pill>
                  <IconBoxSm /> {order.items.length} item{order.items.length === 1 ? "" : "s"}
                </Pill>
                {/* Only shown when at least one line actually has a weight
                    recorded on its variant — otherwise this would read as a
                    real figure ("0 kg") when it's really just unset data. */}
                {totalWeightGrams > 0 && (
                  <Pill>
                    <IconScaleSm /> {(totalWeightGrams / 1000).toFixed(2)} kg
                  </Pill>
                )}
                <Pill tone="accent">
                  <IconRupeeSm /> {rupees(order.pricing.total)}
                </Pill>
              </>
            }
          >
            {canDelay ? (
              <div className={`delay-bar${picked.length ? " active" : ""}`}>
                {picked.length ? (
                  <>
                    <strong>{picked.length} of {order.items.length} items selected</strong>
                    <span className="muted">— they will not go out today. The other {order.items.length - picked.length} are delivered now.</span>
                    <span className="spacer" />
                    <button className="btn sm primary" disabled={busy} onClick={() => setDelaying(true)}>
                      Deliver these later…
                    </button>
                    <button className="btn sm" disabled={busy} onClick={() => setPicked([])}>Clear</button>
                  </>
                ) : (
                  <span className="muted">
                    Some items can't go out today? Tick them below, then choose a later delivery date.
                  </span>
                )}
              </div>
            ) : null}
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    {canDelay ? <th style={{ width: 28 }} aria-label="Select" /> : null}
                    <th style={{ width: 32 }}>#</th>
                    <th>Item</th>
                    <th className="num">Qty</th>
                    <th className="num">Unit</th>
                    <th className="num">Payable</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item, itemIndex) => (
                    <tr key={item.id || item.sku}>
                      {canDelay ? (
                        <td>
                          <input
                            type="checkbox"
                            checked={picked.includes(item.id)}
                            disabled={Boolean(item.deferred?.deliveredAt)}
                            onChange={() => togglePick(item.id)}
                            aria-label={`Deliver ${item.name} later`}
                          />
                        </td>
                      ) : null}
                      <td className="muted">{itemIndex + 1}</td>
                      <td>
                        <div className="row-with-media">
                          {item.image ? (
                            <img className="row-media" src={item.image} alt="" />
                          ) : (
                            <span className="row-media row-media-empty" aria-hidden="true">
                              <IconImagePlaceholder />
                            </span>
                          )}
                          <div className="stack">
                            <span className="row-title">{item.name}</span>
                            <span className="tag tag-plain">{item.sku}</span>
                            {item.deferred?.expectedOn ? (
                              <span className="inline" style={{ gap: 8, marginTop: 4 }}>
                                {item.deferred.deliveredAt ? (
                                  <Pill tone="ok">Delivered later · {when(item.deferred.deliveredAt)}</Pill>
                                ) : (
                                  <>
                                    <Pill tone="warn">
                                      Arriving {new Date(item.deferred.expectedOn).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}
                                    </Pill>
                                    {can("orders.manage") ? (
                                      <button className="btn sm" disabled={busy} onClick={() => delayedArrived(item)}>
                                        Mark delivered
                                      </button>
                                    ) : null}
                                  </>
                                )}
                                {item.deferred.reason ? <span className="row-sub">{item.deferred.reason}</span> : null}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="num">
                        {item.quantity}
                        {item.pickedQuantity !== null && item.pickedQuantity !== undefined && (
                          <div className="row-sub">picked {item.pickedQuantity}</div>
                        )}
                      </td>
                      <td className="num">
                        {formatPackSize(item.packSize, item.variantName)}
                      </td>
                      <td className="num">
                        <strong>{rupees(item.payable)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Payment summary" className="pay-card">
            <table className="data">
              <tbody>
                <Row label="Subtotal" value={rupees(order.pricing.subtotal)} />
                {order.pricing.catalogueSavings > 0 && (
                  <Row label="Catalogue savings" value={`− ${rupees(order.pricing.catalogueSavings)}`} tone="ok" />
                )}
                {order.pricing.offerDiscount > 0 && (
                  <Row label="Offer discount" value={`− ${rupees(order.pricing.offerDiscount)}`} tone="ok" />
                )}
                <Row
                  label="Delivery"
                  value={order.pricing.deliveryFree ? "Free" : rupees(order.pricing.deliveryCharge)}
                />
                {order.pricing.packagingCharge > 0 && (
                  <Row label="Packaging" value={rupees(order.pricing.packagingCharge)} />
                )}
                {order.pricing.walletApplied > 0 && (
                  <Row label="Wallet" value={`− ${rupees(order.pricing.walletApplied)}`} tone="ok" />
                )}
                {order.pricing.loyaltyApplied > 0 && (
                  <Row
                    label={`Loyalty (${order.pricing.loyaltyPointsUsed} pts)`}
                    value={`− ${rupees(order.pricing.loyaltyApplied)}`}
                    tone="ok"
                  />
                )}
                {order.pricing.roundOff !== 0 && (
                  <Row label="Round off" value={rupees(order.pricing.roundOff, { decimals: true })} />
                )}
                <tr className="total-row">
                  <td>
                    <strong>{walletSplit ? "Balance" : "Total"}</strong>
                  </td>
                  <td className="num">
                    <strong style={{ fontSize: 17 }}>{rupees(order.pricing.total)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="pay-foot">
              {walletSplit ? (
                <span>
                  Wallet <strong>{rupees(order.pricing.walletApplied)}</strong> paid ·
                </span>
              ) : null}
              <span>
                {walletSplit ? `Balance ${rupees(order.pricing.total)} by ` : "Paid by "}
                <strong>{(order.payment?.method || "cod").toUpperCase()}</strong>
                {order.payment?.provider ? ` · ${order.payment.provider}` : ""}
              </span>
              <Pill tone={order.payment?.status === "paid" ? "ok" : "warn"}>{order.payment?.status || "pending"}</Pill>
              {order.payment?.transactionId ? <span className="mono faint">{order.payment.transactionId}</span> : null}
              {order.payment?.amountRefunded > 0 ? <span className="faint">Refunded {rupees(order.payment.amountRefunded)}</span> : null}
            </div>
            {order.note ? <div className="order-note"><span className="section-label">Customer note</span>{order.note}</div> : null}
          </Card>
        </div>

        <div style={{ display: "grid", gap: 14 }}>
          {isPos ? null : <Card
            className="track-card"
            title={
              <h2 className="track-title">
                <TrackIcon name="truck" size={22} />
                Tracking
              </h2>
            }
          >
            <TrackingSteps timeline={timeline} status={order.status} />
          </Card>}

          <Card title="Customer">
            {/* Who to call and deliver to: the name and number saved on the
                delivery address; the account's own, when they differ, below. */}
            <div className="person-cell person-big">
              <Avatar name={receiverName || receiverPhone || "?"} size={44} />
              <div className="stack">
                <strong>{receiverName || "—"}</strong>
                <span className="muted">{receiverPhone}</span>
              </div>
              {receiverPhone ? (
                <a className="btn sm person-call" href={`tel:${receiverPhone}`}>Call</a>
              ) : null}
            </div>
            {accountDiffers ? (
              <p className="faint" style={{ fontSize: 12.5, margin: "8px 0 0" }}>
                Ordered by {order.customerSnapshot?.name || "account"}
                {order.customerSnapshot?.phone ? ` · ${order.customerSnapshot.phone}` : ""}
              </p>
            ) : null}
            <div className="divider" />
            <div className="section-label">Delivery address</div>
            <div className="stack muted" style={{ fontSize: 13 }}>
              <span>{address.line1}</span>
              {address.line2 && <span>{address.line2}</span>}
              {address.landmark && <span className="faint">Near {address.landmark}</span>}
              <span>
                {address.city} {address.pincode}
              </span>
            </div>
            {order.delivery?.instructions && (
              <p className="faint" style={{ fontSize: 12.5, marginBottom: 0 }}>
                “{order.delivery.instructions}”
              </p>
            )}
          </Card>


          <Card title="Delivery">
            {order.delivery?.partnerName ? (
              <div className="person-cell person-big">
                <Avatar name={order.delivery.partnerName} size={44} />
                <div className="stack">
                  <strong>{order.delivery.partnerName}</strong>
                  <span className="muted">{order.delivery.partnerPhone}</span>
                  <span className="faint" style={{ fontSize: 12 }}>
                    Assigned {when(order.delivery.assignedAt)}
                  </span>
                </div>
                {order.delivery.partnerPhone ? (
                  <a className="btn sm person-call" href={`tel:${order.delivery.partnerPhone}`}>Call</a>
                ) : null}
              </div>
            ) : isPos ? (
              <div className="person-cell person-big">
                <Avatar name={POS_DELIVERED_BY} size={44} />
                <div className="stack">
                  <strong>{POS_DELIVERED_BY}</strong>
                  <span className="muted">Handed over at the counter</span>
                </div>
              </div>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                No delivery partner assigned yet.
              </p>
            )}
            {order.delivery?.otp && order.status !== "DELIVERED" && (
              <>
                <div className="divider" />
                <div className="section-label">Handover OTP</div>
                <span className="mono" style={{ fontSize: 20, letterSpacing: "0.2em" }}>
                  {order.delivery.otp}
                </span>
                <p className="faint" style={{ fontSize: 12, marginBottom: 0 }}>
                  The customer reads this to the partner at the door.
                </p>
              </>
            )}
          </Card>

          {order.delivery?.proofPhoto && (
            <Card title="Delivery photo">
              <a href={order.delivery.proofPhoto} target="_blank" rel="noreferrer">
                <img
                  src={order.delivery.proofPhoto}
                  alt="Proof of delivery"
                  style={{ width: "100%", maxHeight: 280, objectFit: "cover", borderRadius: 10, display: "block" }}
                />
              </a>
              <p className="faint" style={{ fontSize: 12, marginBottom: 0 }}>
                Taken by {order.delivery.partnerName || "the partner"} at the door. Click to open full size.
              </p>
            </Card>
          )}
        </div>
      </div>

      {delaying && (
        <DelayModal
          busy={busy}
          items={order.items.filter((i) => picked.includes(i.id))}
          onClose={() => setDelaying(false)}
          onSave={delayItems}
        />
      )}

      {assigning && (
        <AssignModal
          busy={busy}
          partners={partners}
          onClose={() => setAssigning(false)}
          onAssign={assign}
        />
      )}
    </div>
  );
}

// What the store should be doing about this order right now, in words.
function nextStepHint(order) {
  switch (order.status) {
    case "ORDER_PLACED":
    case "PAYMENT_CONFIRMED":
      return "Confirm the order so the store can start on it.";
    case "PAYMENT_PENDING":
      return "Waiting for the customer's payment to clear.";
    case "ORDER_CONFIRMED":
      return "Accept and start preparing.";
    case "ORDER_ACCEPTED":
      return "Start collecting the items from the shelves.";
    case "PICKING":
      return "When every item is collected, start packing.";
    case "PACKING":
      return "When the bag is sealed, mark it ready for pickup.";
    case "READY_FOR_PICKUP":
      return "Assign a delivery partner to take it out.";
    case "ASSIGNED_TO_DELIVERY":
      return `Waiting for ${order.delivery?.partnerName || "the partner"} to collect it from the counter.`;
    case "PICKED_UP":
    case "OUT_FOR_DELIVERY":
      return `${order.delivery?.partnerName || "The partner"} is taking it to the customer.`;
    case "ARRIVED":
      return "The partner is at the door, waiting for the customer's code.";
    default:
      return "";
  }
}

// The order's journey as a row of numbered steps: done ones ticked, the
// current one highlighted, the rest waiting. Off-path states (cancelled,
// rejected, returns) replace the row with a single line saying so.
const DELIVERY_STAGES = [
  { label: "Order placed", statuses: ["ORDER_PLACED", "PAYMENT_PENDING"] },
  { label: "Order confirmed", statuses: ["ORDER_CONFIRMED"] },
  { label: "Preparing order", statuses: ["ORDER_ACCEPTED", "PICKING", "PACKING", "READY_FOR_PICKUP", "ASSIGNED_TO_DELIVERY", "PICKED_UP"] },
  { label: "Out for delivery", statuses: ["OUT_FOR_DELIVERY"] },
  { label: "Arrived at address", statuses: ["ARRIVED"] },
  { label: "Delivered", statuses: ["DELIVERED"] },
];

function deliveryStages(timeline, status) {
  const current = DELIVERY_STAGES.findIndex((stage) => stage.statuses.includes(status));
  return DELIVERY_STAGES.map((stage, index) => {
    const events = timeline.filter((step) => stage.statuses.includes(step.status));
    const reached = events.find((step) => step.at);
    return {
      status: stage.statuses[0],
      label: stage.label,
      at: reached?.at || null,
      state: index === current ? "active" : (current >= 0 && index < current) || events.some((step) => step.state === "done") ? "done" : "pending",
    };
  });
}

// Line icons for the tracking card, one per step.
const TRACK_ICON_PATHS = {
  cart: "M3 4h2l2.4 11h10.2L20 8H6.2M9 20h.01M17 20h.01",
  clipboard: "M9 4h6v3H9zM7 5.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1h-1M9 11h6M9 15h6",
  box: "M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10",
  truck: "M2 6h11v10H2zM13 9h4l4 4v3h-8M6 19a2 2 0 1 0 0-.01M17 19a2 2 0 1 0 0-.01",
  pin: "M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 7.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  done: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.5 12l2.5 2.5 5-5",
  check: "M5 12.5l4.5 4.5L19 7.5",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
};
function TrackIcon({ name, size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={TRACK_ICON_PATHS[name]} />
    </svg>
  );
}
const TRACK_STEP_ICONS = ["cart", "clipboard", "box", "truck", "pin", "done"];

// The order's journey as a vertical list: a coloured icon per step joined by
// a line, the time it happened, and a Completed / In progress / Pending tag.
function TrackingSteps({ timeline, status }) {
  const steps = deliveryStages(timeline, status);
  return (
    <ol className="track-steps">
      {steps.map((step, index) => {
        const last = index === steps.length - 1;
        // Reaching "Delivered" finishes the order: it reads as completed, not in progress.
        const state = step.state === "active" ? (last ? "done" : "active") : step.state;
        const tone = state === "done" ? (last ? "final" : "done") : state;
        return (
          <li key={step.status} className={`track-step ${tone} step-${index + 1}`}>
            <span className="track-dot">
              <TrackIcon name={TRACK_STEP_ICONS[index] || "box"} size={22} />
            </span>
            <div className="track-box">
              <div className="track-text">
                <strong>{step.label}</strong>
                <span>{step.at ? when(step.at) : "—"}</span>
              </div>
              <span className="track-tag">
                <TrackIcon name={state === "done" ? "check" : state === "active" ? "truck" : "clock"} size={15} />
                {state === "done" ? "Completed" : state === "active" ? "In progress" : "Pending"}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function StageTracker({ timeline, status }) {
  const steps = deliveryStages(timeline, status);
  // Only while the order is on its way: once it is delivered, cancelled,
  // rejected, refunded or being returned, the bar is hidden.
  if (status === "DELIVERED" || !DELIVERY_STAGES.some((stage) => stage.statuses.includes(status))) return null;

  return (
    <div className="track-row-wrap">
      <ol className="stage-tracker track-row" aria-label="Order progress">
        {steps.map((step, index) => {
          const last = index === steps.length - 1;
          // Reaching "Delivered" finishes the order: it reads as completed.
          const state = step.state === "active" ? (last ? "done" : "active") : step.state;
          const tone = state === "done" ? (last ? "final" : "done") : state;
          return (
            <li key={step.status} className={`track-step ${tone} step-${index + 1}`}>
              <span className="track-dot">
                <TrackIcon name={TRACK_STEP_ICONS[index] || "box"} size={22} />
              </span>
              <strong className="track-row-label">{step.label}</strong>
              <span className="track-row-time">{step.at ? when(step.at) : "—"}</span>
              <span className="track-tag">
                <TrackIcon name={state === "done" ? "check" : state === "active" ? "truck" : "clock"} size={14} />
                {state === "done" ? "Completed" : state === "active" ? "In progress" : "Pending"}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// Plain gray placeholder for order lines whose product has no photo (a
// real data gap, not a bug) — same treatment as the Products list.
function IconItemsHero() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path
        d="M4 8l8-4 8 4-8 4-8-4Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M4 8v8l8 4 8-4V8" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M12 12v8" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function IconBoxSm() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true">
      <path
        d="M4 8l8-4 8 4-8 4-8-4Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M4 8v8l8 4 8-4V8" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function IconScaleSm() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true">
      <path d="M12 3v18M7 21h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M5 7h6M13 7h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M5 7l-2.5 5a2.5 2.5 0 0 0 5 0L5 7ZM19 7l-2.5 5a2.5 2.5 0 0 0 5 0L19 7Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconRupeeSm() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true">
      <path
        d="M7 5h10M7 9h10M7 5c4.5 0 7 1.3 7 4s-2.5 4-7 4h-.5L15 19"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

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

// A button that opens a small list of choices below it; closes on pick,
// outside click or Escape.
function MenuButton({ label, icon, items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="menu-btn" ref={ref}>
      <button type="button" className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {icon} {label} <span aria-hidden="true" className="menu-caret">▾</span>
      </button>
      {open && (
        <div className="menu-list" role="menu">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function IconDownload() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconShare() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">
      <circle cx="18" cy="5" r="2.5" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="6" cy="12" r="2.5" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="18" cy="19" r="2.5" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function Row({ label, value, tone }) {
  return (
    <tr>
      <td className="muted">{label}</td>
      <td className="num" style={tone ? { color: `var(--${tone})` } : undefined}>
        {value}
      </td>
    </tr>
  );
}

function formatPackSize(packSize, fallback) {
  const value = Number(packSize?.value);
  let unit = String(packSize?.unit || "").trim().toLowerCase();
  if (!Number.isFinite(value) || value <= 0 || !unit) return fallback || "—";

  if (unit === "kg" && value < 1) {
    return `${(value * 1000).toLocaleString("en-IN", { maximumFractionDigits: 3 })} g`;
  }
  if (unit === "l" && value < 1) {
    return `${(value * 1000).toLocaleString("en-IN", { maximumFractionDigits: 3 })} ml`;
  }
  if (unit === "pcs" && value === 1) unit = "pc";

  return `${value.toLocaleString("en-IN", { maximumFractionDigits: 3 })} ${unit}`;
}

// Asks when the chosen items will arrive. Saving tells the customer straight
// away (push, SMS and in the app) and marks the lines on their order page.
function DelayModal({ busy, items, onClose, onSave }) {
  const today = new Date().toLocaleDateString("en-CA");
  const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString("en-CA");
  const [expectedOn, setExpectedOn] = useState(tomorrow);
  const [reason, setReason] = useState("");

  return (
    <Modal
      title="Deliver these items later"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!expectedOn || busy} onClick={() => onSave({ expectedOn, reason })}>
            {busy ? "Saving…" : "Save & notify customer"}
          </button>
        </>
      }
    >
      <ul className="muted" style={{ margin: "0 0 14px", paddingLeft: 18 }}>
        {items.map((i) => (
          <li key={i.id}>{i.name} · {formatPackSize(i.packSize, i.variantName)} × {i.quantity}</li>
        ))}
      </ul>
      <div className="grid cols-2">
        <Field label="New delivery date">
          <DatePicker min={today} value={expectedOn} onChange={setExpectedOn} clearable={false} />
        </Field>
        <Field label="Reason (shown to the customer)">
          <input type="text" maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Out of stock today" />
        </Field>
      </div>
    </Modal>
  );
}

function AssignModal({ busy, partners, onClose, onAssign }) {
  const [partnerId, setPartnerId] = useState("");

  return (
    <Modal
      title="Assign delivery partner"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!partnerId || busy} onClick={() => onAssign(partnerId)}>
            {busy ? "Assigning…" : "Assign"}
          </button>
        </>
      }
    >
      {partners.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          No active delivery partners for this store. Add one under Users first.
        </p>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th style={{ width: 36 }} />
                <th>Partner</th>
                <th className="num">Open now</th>
                <th className="num">Delivered today</th>
              </tr>
            </thead>
            <tbody>
              {partners.map((partner) => (
                <tr key={partner.id} onClick={() => setPartnerId(partner.id)} style={{ cursor: "pointer" }}>
                  <td>
                    <input
                      type="radio"
                      name="partner"
                      checked={partnerId === partner.id}
                      onChange={() => setPartnerId(partner.id)}
                    />
                  </td>
                  <td>
                    <div className="stack">
                      <span className="row-title">{partner.name}</span>
                      <span className="row-sub">{partner.phone}</span>
                    </div>
                  </td>
                  <td className="num">
                    {/* The least busy partner is usually the right one, so the
                        current load is what the dispatcher sees first. */}
                    <Pill tone={partner.openNow > 3 ? "warn" : undefined}>{partner.openNow}</Pill>
                  </td>
                  <td className="num muted">{partner.deliveredToday}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

// Cancel / Reject: pick a reason (or write one), then confirm. The reason is
// saved on the order and sent to the customer with the cancellation message.
const CANCEL_REASONS = [
  "Items out of stock",
  "Delivery area not serviceable",
  "Customer asked to cancel",
  "Customer not reachable",
  "Store closed / delivery not possible today",
  "Duplicate order",
  "Payment issue",
  "Other",
];
function ExitReasonDialog({ action, code, busy, onClose, onConfirm }) {
  const [choice, setChoice] = useState("");
  const [text, setText] = useState("");
  const [asking, setAsking] = useState(false); // second step: "Yes, cancel?"
  const verb = action.label.replace(/\s*order$/i, "").toLowerCase(); // "cancel" / "reject"
  const reason = choice === "Other" ? text.trim() : [choice, text.trim()].filter(Boolean).join(" — ");
  const ready = choice && (choice !== "Other" || text.trim());

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop exit-reason-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal exit-reason" role="dialog" aria-modal="true" aria-labelledby="exit-reason-title">
        {!asking ? (
          <>
            <h3 id="exit-reason-title">{action.label} {code}</h3>
            <p className="muted">Tell the customer why. They'll see this reason.</p>
            <label className="field">
              <span>Reason</span>
              <select value={choice} onChange={(e) => setChoice(e.target.value)} autoFocus>
                <option value="">Choose a reason…</option>
                {CANCEL_REASONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{choice === "Other" ? "Write the reason" : "Message to customer (optional)"}</span>
              <textarea
                rows={3}
                maxLength={300}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="e.g. Tomatoes are finished today, sorry for the trouble."
              />
            </label>
            <div className="exit-reason-actions">
              <button type="button" className="btn ghost" onClick={onClose}>Back</button>
              <button type="button" className="btn danger" disabled={!ready} onClick={() => setAsking(true)}>
                Continue
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 id="exit-reason-title">Yes, {verb} this order?</h3>
            <p className="muted">{code}</p>
            <div className="exit-reason-quote">
              <strong>Reason:</strong> {reason}
            </div>
            <div className="exit-reason-actions">
              <button type="button" className="btn ghost" onClick={() => setAsking(false)} disabled={busy}>
                No, keep it
              </button>
              <button type="button" className="btn danger" onClick={() => onConfirm(reason)} disabled={busy}>
                Yes, {verb} order
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
