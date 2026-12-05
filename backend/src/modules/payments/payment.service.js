const Payment = require("./payment.model");
const Refund = require("./refund.model");
const Order = require("../orders/order.model");
const Store = require("../stores/store.model");
const Settings = require("../settings/settings.model");
const ApiError = require("../../core/ApiError");
const gateways = require("./gateways");
const walletService = require("../wallet/wallet.service");

// Payment is kept at arm's length from the order lifecycle: this module knows
// about money moving, the order state machine knows about fulfilment, and they
// meet at exactly two points — "payment succeeded" and "refund this order".

async function providerFor() {
  const settings = await Settings.load();
  if (!settings.payment.onlineEnabled) return gateways.resolve("none");
  return gateways.resolve(settings.payment.provider);
}

/**
 * Opens a payment attempt for an order. For cash on delivery this just records
 * the intent; for an online method it asks the gateway to create its own order
 * and returns whatever the client needs to open a checkout sheet.
 */
async function initiate(order, { method, customer, idempotencyKey, gateway } = {}) {
  if (order.payment.status === "paid") {
    throw ApiError.conflict("This order is already paid");
  }

  // A retried request with the same key must not create a second attempt.
  if (idempotencyKey) {
    const existing = await Payment.findOne({ idempotencyKey });
    if (existing) return existing;
  }

  const attempts = await Payment.countDocuments({ order: order._id });
  // UPI here is manual collection (a VPA shown to the customer, no gateway
  // round-trip) — same as cash on delivery, never routed through an online
  // provider even if one happens to be configured.
  // gateway: "razorpay" is the customer choosing to pay by UPI through the
  // Razorpay checkout, which confirms the payment automatically.
  const viaRazorpay = method === "upi" && gateway === "razorpay";
  if (viaRazorpay && !gateways.razorpay.configured) {
    throw ApiError.badRequest(
      "Razorpay is not set up yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the backend .env and restart it."
    );
  }
  const provider = viaRazorpay
    ? gateways.razorpay
    : method === "cod" || method === "upi"
      ? gateways.manual
      : await providerFor();

  const payment = new Payment({
    order: order._id,
    orderCode: order.code,
    customer: order.customer,
    store: order.store,
    method,
    amount: order.pricing.total,
    provider: provider.name,
    attempt: attempts + 1,
    idempotencyKey: idempotencyKey || undefined,
    status: method === "cod" ? "pending" : "created",
  });

  if (method !== "cod" && order.pricing.total > 0) {
    try {
      const created = await provider.createOrder({
        amount: order.pricing.total,
        orderCode: order.code,
        customer,
      });
      payment.providerOrderId = created.providerOrderId;
      await payment.save();
      return { payment, checkout: created.checkout };
    } catch (err) {
      payment.status = "failed";
      payment.failureReason = err.message;
      payment.failedAt = new Date();
      await payment.save();
      throw ApiError.badRequest(`Could not start the payment: ${err.message}`);
    }
  }

  await payment.save();
  return { payment, checkout: null };
}

/**
 * Confirms an online payment. The signature is checked against the gateway's
 * secret, so a client cannot invent a payment id — see gateways.razorpay.verify.
 */
async function confirm(paymentId, { providerPaymentId, signature }) {
  const payment = await Payment.findById(paymentId);
  if (!payment) throw ApiError.notFound("Payment not found");
  if (payment.status === "captured") return payment; // already done; idempotent
  // An offline (COD / manual UPI) payment has no signature to check — the
  // store marks it received; a customer must not be able to self-confirm it.
  if (payment.provider === "none") throw ApiError.badRequest("This payment is confirmed by the store once received");

  const provider = gateways.resolve(payment.provider);
  const result = await provider.verify({
    providerOrderId: payment.providerOrderId,
    providerPaymentId,
    signature,
  });

  if (!result.ok) {
    payment.status = "failed";
    payment.failureReason = result.reason || "Verification failed";
    payment.failedAt = new Date();
    await payment.save();
    throw ApiError.badRequest(payment.failureReason);
  }

  payment.status = "captured";
  payment.providerPaymentId = result.providerPaymentId;
  payment.providerSignature = signature || "";
  payment.providerPayload = result.payload || {};
  payment.amountCaptured = payment.amount;
  payment.capturedAt = new Date();
  await payment.save();

  return payment;
}

/**
 * Checks with the gateway whether a pending payment has been paid and, if so,
 * records it. Returns the payment (captured or still pending).
 */
async function sync(paymentId) {
  const payment = await Payment.findById(paymentId);
  if (!payment) throw ApiError.notFound("Payment not found");
  if (payment.status === "captured") return payment;

  const provider = gateways.providers[payment.provider];
  if (!provider?.findPaid || !provider.configured) return payment;

  const paid = await provider.findPaid(payment.providerOrderId);
  if (!paid) return payment;

  payment.status = "captured";
  payment.providerPaymentId = paid.id;
  payment.providerPayload = paid;
  payment.amountCaptured = paid.amount || payment.amount;
  payment.capturedAt = new Date();
  await payment.save();
  return payment;
}

// ---------------------------------------------------------------- UPI QR at the door
//
// A cash-on-delivery customer who has no cash pays by scanning a Razorpay UPI
// QR on the rider's phone. The QR is single-use and fixed to the order total;
// the order only counts as paid once Razorpay itself reports the payment.

const DOOR_QR_MINUTES = 30;

/**
 * Razorpay sends its QR as a branded poster image. This reads the UPI code
 * inside it and draws only the plain QR (the same payment data, so it pays
 * exactly the same). Saved on the payment so it is read once. Falls back to
 * Razorpay's own image if it cannot be read.
 */
async function plainQrImage(payment, { width = 420, dark = "#000000" } = {}) {
  const info = payment.providerPayload || {};
  let text = info.qrText || "";
  if (!text && info.imageUrl) {
    try {
      const res = await fetch(info.imageUrl, { redirect: "follow" });
      const buf = Buffer.from(await res.arrayBuffer());
      const { PNG } = require("pngjs");
      const png = PNG.sync.read(buf);
      const code = require("jsqr")(new Uint8ClampedArray(png.data), png.width, png.height);
      if (code?.data && /^upi:\/\//i.test(code.data)) {
        text = code.data;
        payment.providerPayload = { ...info, qrText: text };
        payment.markModified?.("providerPayload");
        await payment.save?.();
      }
    } catch (err) {
      console.warn("[payment] could not read the Razorpay QR image:", err.message);
    }
  }
  if (!text) return info.imageUrl || "";
  return require("qrcode").toDataURL(text, { width, margin: 1, color: { dark, light: "#ffffff" } });
}

/** The open door QR for an order, or a new one. */
// One QR at a time per order: two requests arriving together (a page that
// asks twice) share the same QR instead of making two.
const doorQrInFlight = new Map();
function doorQr(order) {
  const key = String(order._id);
  if (!doorQrInFlight.has(key)) {
    doorQrInFlight.set(
      key,
      makeDoorQr(order).finally(() => doorQrInFlight.delete(key))
    );
  }
  return doorQrInFlight.get(key);
}

async function makeDoorQr(order) {
  if (order.payment.status === "paid") throw ApiError.badRequest("This order is already paid");
  const razorpay = gateways.providers.razorpay;
  if (!razorpay.configured) throw ApiError.badRequest("UPI QR is not set up. Please collect cash.");

  const amount = Math.max(0, (order.pricing?.total || 0) - (order.payment.amountPaid || 0));
  if (!amount) throw ApiError.badRequest("Nothing to collect on this order");

  // The owner's UPI ID (the one on their Razorpay QR, set in Admin > Settings >
  // Stores > UPI). Without it there is no QR to show.
  const store = await Store.findById(order.store).select("name settings.upi").lean();
  const vpa = String(store?.settings?.upi?.vpa || "").trim();
  // The uploaded Razorpay QR, used only while it still matches the UPI ID
  // (someone may have typed a different UPI ID in by hand since).
  const rawQr = String(store?.settings?.upi?.qrString || "").trim();
  const qrString =
    rawQr && new URLSearchParams(rawQr.slice(rawQr.indexOf("?") + 1)).get("pa")?.toLowerCase() === vpa.toLowerCase()
      ? rawQr
      : "";
  if (!vpa) {
    throw ApiError.badRequest(
      "The store's UPI ID is not set yet. Ask the admin to add it in Settings > Stores > UPI. Collect cash for now."
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const payeeName = store.settings.upi.payeeName || store.name || "Hosur Basket";
  const doorQuery = {
    order: order._id,
    method: "upi",
    provider: "razorpay",
    status: "created",
    amount,
    "providerPayload.purpose": "cod_at_door",
    "providerPayload.closeBy": { $gt: now + 60 },
  };
  // Earlier door attempts are closed, so the status check only ever looks at
  // the newest one.
  const closeOthers = () =>
    Payment.updateMany(
      { order: order._id, status: "created", "providerPayload.purpose": "cod_at_door" },
      { status: "cancelled" }
    );
  const base = {
    order: order._id,
    orderCode: order.code,
    customer: order.customer,
    store: order.store,
    method: "upi",
    amount,
    provider: "razorpay",
    status: "created",
  };

  // First choice: a one-time Razorpay QR for exactly this amount. GPay /
  // PhonePe / Paytm open it with the amount already filled in, the money
  // lands in the owner's Razorpay account, and Razorpay reports the payment
  // against this QR. A rider reopening the screen gets the same QR back.
  const openFixed = await Payment.findOne({ ...doorQuery, "providerPayload.kind": "qr" }).sort({ createdAt: -1 });
  if (openFixed) return openFixed;
  try {
    const qr = await razorpay.createQr({ amount, orderCode: order.code, minutes: DOOR_QR_MINUTES });
    if (qr?.qrId && qr.imageUrl) {
      await closeOthers();
      return Payment.create({
        ...base,
        providerOrderId: qr.qrId,
        providerPayload: {
          purpose: "cod_at_door",
          kind: "qr",
          imageUrl: qr.imageUrl,
          vpa,
          payeeName,
          since: now,
          closeBy: qr.closeBy || now + DOOR_QR_MINUTES * 60,
        },
      });
    }
  } catch (err) {
    console.warn("[payment] Razorpay fixed-amount QR unavailable, using the store QR:", err.message);
  }

  // Fallback: the owner's printed QR (any amount, so the customer types it).
  const open = await Payment.findOne({
    ...doorQuery,
    "providerPayload.kind": "upi",
    "providerPayload.vpa": vpa,
    "providerPayload.qrString": qrString,
  }).sort({ createdAt: -1 });
  if (open) return open;
  await closeOthers();
  return Payment.create({
    ...base,
    providerOrderId: `door_${order.code}_${now.toString(36)}`,
    providerPayload: {
      purpose: "cod_at_door",
      kind: "upi",
      vpa,
      qrString,
      payeeName,
      since: now,
      closeBy: now + DOOR_QR_MINUTES * 60,
    },
  });
}

/**
 * A payment made by scanning the store's own UPI QR carries no order id of
 * ours, so it is found by what it does carry: UPI, the exact amount, made
 * after this QR was shown, and not already claimed by another order or
 * belonging to a website checkout.
 */
async function matchStoreUpiPayment(payment) {
  const since = Number(payment.providerPayload?.since) || Math.floor(payment.createdAt.getTime() / 1000);
  const candidates = (await gateways.providers.razorpay.recentUpiPayments(since - 30)).filter(
    (p) => p.amount === payment.amount && p.created_at >= since - 30
  );
  for (const p of candidates.reverse()) {
    // Oldest first, so two same-amount orders are matched in the order paid.
    const claimed = await Payment.exists({ providerPaymentId: p.id });
    if (claimed) continue;
    if (p.order_id && (await Payment.exists({ providerOrderId: p.order_id }))) continue;
    return p;
  }
  return null;
}

/**
 * Asks Razorpay whether the door QR was paid. When it was, the payment is
 * captured and the order switches from cash on delivery to paid by UPI.
 * Returns { paid, payment }.
 */
async function syncDoorQr(order) {
  if (order.payment.status === "paid") return { paid: true, payment: null };

  // Every QR made for this order is checked, newest first — including ones
  // we replaced with a newer QR: a customer may still have been looking at
  // (and paid) the older one, and money that reached Razorpay counts.
  const candidates = await Payment.find({
    order: order._id,
    method: "upi",
    provider: "razorpay",
    "providerPayload.purpose": "cod_at_door",
    "providerPayload.kind": { $in: ["upi", "qr", "checkout"] },
    status: { $in: ["created", "captured", "cancelled"] },
  }).sort({ createdAt: -1 });
  if (!candidates.length) return { paid: false, payment: null };

  let payment = candidates.find((c) => c.status === "captured") || null;
  if (!payment) {
    const razorpay = gateways.providers.razorpay;
    let paid = null;
    for (const candidate of candidates) {
      const kind = candidate.providerPayload?.kind;
      // A replaced plain store-QR session is not looked at again: matching by
      // amount alone could pick up a different customer's payment.
      if (candidate.status === "cancelled" && kind === "upi") continue;
      paid =
        kind === "upi"
          ? await matchStoreUpiPayment(candidate)
          : kind === "checkout"
            ? await razorpay.findPaid(candidate.providerOrderId)
            : await razorpay.qrPaid(candidate.providerOrderId);
      if (paid) {
        payment = candidate;
        break;
      }
    }
    if (!paid) return { paid: false, payment: candidates[0] };
    payment.status = "captured";
    payment.providerPaymentId = paid.id;
    payment.amountCaptured = paid.amount || payment.amount;
    payment.capturedAt = new Date();
    payment.providerPayload = { ...payment.providerPayload, payment: paid };
    payment.markModified("providerPayload");
    await payment.save();
  }

  // The cash row made at checkout is no longer owed — nobody is holding cash.
  await Payment.updateMany(
    { order: order._id, method: "cod", status: { $in: ["created", "pending"] } },
    { status: "cancelled" }
  );

  order.payment.method = "upi";
  order.payment.status = "paid";
  order.payment.provider = "razorpay";
  order.payment.transactionId = payment.providerPaymentId;
  order.payment.amountPaid = (order.payment.amountPaid || 0) + payment.amountCaptured;
  order.payment.paidAt = payment.capturedAt;
  await order.save();

  return { paid: true, payment };
}

/**
 * Records a UPI QR payment once Razorpay has it, and, for a website order that
 * was waiting for that payment, confirms the order (which is when the admin is
 * told about it). Safe to call any number of times.
 */
async function settleQrPayment(order) {
  if (order.payment.status !== "paid") {
    const result = await syncDoorQr(order);
    if (!result.paid) return false;
  }
  // The UPI attempt opened when the order was placed is settled by this one.
  await Payment.updateMany(
    { order: order._id, provider: { $in: ["manual", "none"] }, status: { $in: ["created", "pending"] } },
    { status: "cancelled" }
  );
  if (order.status === "PAYMENT_PENDING") {
    const orderService = require("../orders/order.service");
    await orderService.transition(order, "PAYMENT_CONFIRMED", { role: "system" }, "Paid by UPI QR");
    await orderService.transition(order, "ORDER_CONFIRMED", { role: "system" });
  }
  return true;
}

/**
 * Background check (every minute): any QR payment still open from the last
 * 40 minutes is looked up at Razorpay, so a paid order is confirmed even if
 * the customer closed the page or the rider closed the QR.
 */
async function sweepOpenQrPayments() {
  const since = new Date(Date.now() - 40 * 60 * 1000);
  const orderIds = await Payment.distinct("order", {
    provider: "razorpay",
    status: "created",
    "providerPayload.purpose": "cod_at_door",
    createdAt: { $gte: since },
  });
  const Order = require("../orders/order.model");
  let settled = 0;
  for (const id of orderIds) {
    const order = await Order.findById(id);
    if (!order) continue;
    try {
      if (await settleQrPayment(order)) settled += 1;
    } catch (err) {
      console.warn(`[payment] QR check for ${order.code}:`, err.message);
    }
  }
  return { checked: orderIds.length, settled };
}

/**
 * An online order (Razorpay or Scan QR) still unpaid an hour after it was
 * placed was abandoned — a visit, a mistaken tap. Its stock, wallet money and
 * coupon go back by cancelling it, quietly. Razorpay is asked one last time
 * first, so a payment that did land confirms the order instead.
 */
const UNPAID_ORDER_MINUTES = 60;

/**
 * Asks Razorpay whether an online order waiting for payment has been paid
 * (Scan QR or the Razorpay window) and, if so, confirms it. True when paid.
 */
async function checkOnlinePayment(order) {
  if (order.status !== "PAYMENT_PENDING") return order.payment.status === "paid";
  let paid = await settleQrPayment(order).catch(() => false);
  if (paid) return true;
  const open = await Payment.find({ order: order._id, provider: "razorpay", status: { $in: ["created", "pending"] } });
  for (const payment of open) {
    if (String(payment.providerOrderId || "").startsWith("order_")) {
      const synced = await sync(payment._id).catch(() => payment);
      if (synced.status === "captured") paid = true;
    }
  }
  if (paid && order.status === "PAYMENT_PENDING") {
    const orderService = require("../orders/order.service");
    await orderService.transition(order, "PAYMENT_CONFIRMED", { role: "system" }, "Paid online");
    await orderService.transition(order, "ORDER_CONFIRMED", { role: "system" });
  }
  return paid;
}

async function expireUnpaidOrders() {
  const Order = require("../orders/order.model");
  const orderService = require("../orders/order.service");
  const cutoff = new Date(Date.now() - UNPAID_ORDER_MINUTES * 60 * 1000);
  const orders = await Order.find({ status: "PAYMENT_PENDING", placedAt: { $lt: cutoff } }).limit(50);
  let cancelled = 0;
  let confirmed = 0;
  for (const order of orders) {
    try {
      if (await checkOnlinePayment(order)) {
        confirmed += 1;
        continue;
      }
      await orderService.dropUnpaidOrder(order, "Payment not received");
      cancelled += 1;
    } catch (err) {
      console.warn(`[payment] unpaid order ${order.code}:`, err.message);
    }
  }
  return { cancelled, confirmed };
}

/**
 * The rider confirms a UPI payment at the door that the server cannot see
 * (paid to the owner's own UPI ID, outside Razorpay). Recorded as captured
 * with the rider's name on it, so the owner can match it to the bank.
 */
async function confirmDoorUpiByRider(order, actor) {
  if (order.payment.status === "paid") return order;
  const store = await Store.findById(order.store).select("settings.upi").lean();
  const amount = Math.max(0, (order.pricing?.total || 0) - (order.payment.amountPaid || 0));
  const now = new Date();

  // Close any open door QR attempt and the cash row: neither is owed now.
  await Payment.updateMany(
    { order: order._id, status: { $in: ["created", "pending"] }, $or: [{ method: "cod" }, { "providerPayload.purpose": "cod_at_door" }] },
    { status: "cancelled" }
  );
  await Payment.create({
    order: order._id,
    orderCode: order.code,
    customer: order.customer,
    store: order.store,
    method: "upi",
    amount,
    amountCaptured: amount,
    provider: "none",
    providerOrderId: `door_${order.code}_${Math.floor(now.getTime() / 1000).toString(36)}`,
    status: "captured",
    capturedAt: now,
    providerPayload: {
      purpose: "cod_at_door",
      kind: "rider_confirmed",
      vpa: store?.settings?.upi?.vpa || "",
      confirmedBy: actor?.id,
      confirmedByName: actor?.name || "",
    },
  });

  order.payment.method = "upi";
  order.payment.status = "paid";
  order.payment.provider = "none";
  order.payment.amountPaid = (order.payment.amountPaid || 0) + amount;
  order.payment.paidAt = now;
  await order.save();
  return order;
}

/** Records that a delivery partner took cash at the door. */
async function collectCod(order, actor) {
  const payment =
    (await Payment.findOne({ order: order._id, method: "cod" }).sort({ createdAt: -1 })) ||
    new Payment({
      order: order._id,
      orderCode: order.code,
      customer: order.customer,
      store: order.store,
      method: "cod",
      amount: order.pricing.total,
      provider: "none",
    });

  payment.status = "captured";
  payment.amountCaptured = order.pricing.total;
  payment.capturedAt = new Date();
  payment.codCollectedBy = actor?.id;
  payment.codCollectedAt = new Date();
  await payment.save();

  return payment;
}

/** Marks collected cash as handed in at the store, closing the loop. */
async function settleCod(paymentIds, actor) {
  const result = await Payment.updateMany(
    { _id: { $in: paymentIds }, method: "cod", codSettledAt: null },
    { codSettledAt: new Date() }
  );
  return { settled: result.modifiedCount, by: actor?.name };
}

/**
 * Refunds an order, in full or in part.
 *
 * Wallet refunds are instant and keep the money in the business; gateway
 * refunds take days. The destination defaults to whatever the admin configured
 * but can be overridden per refund.
 */
async function refund(order, { amount, reason, destination, items, actor } = {}) {
  const settings = await Settings.load();
  const payment = await Payment.findOne({ order: order._id, status: "captured" }).sort({ createdAt: -1 });

  const alreadyRefunded = order.payment.amountRefunded || 0;
  const paid = order.payment.amountPaid || 0;
  const maximum = paid - alreadyRefunded;

  const value = amount ? Math.min(amount, maximum) : maximum;
  if (value <= 0) throw ApiError.badRequest("There is nothing left to refund on this order");

  const target =
    destination ||
    (payment && payment.method !== "cod" && !settings.payment.autoRefundToWallet ? "source" : "wallet");

  const record = await Refund.create({
    order: order._id,
    orderCode: order.code,
    payment: payment?._id,
    customer: order.customer,
    amount: value,
    destination: target,
    reason: reason || "",
    items: items || [],
    requestedBy: actor?.id,
    requestedByName: actor?.name || "",
    status: "processing",
  });

  try {
    if (target === "wallet") {
      await walletService.credit(order.customer, value, {
        reason: "refund",
        note: reason || `Refund for ${order.code}`,
        order: order._id,
        orderCode: order.code,
        actor,
      });
    } else if (target === "source" && payment?.providerPaymentId) {
      const provider = gateways.resolve(payment.provider);
      const result = await provider.refund({
        providerPaymentId: payment.providerPaymentId,
        amount: value,
        notes: { orderCode: order.code, reason: reason || "" },
      });
      record.providerRefundId = result.providerRefundId;
      record.providerPayload = result.payload || {};
      record.provider = payment.provider;
    }
    // "cash" means the store hands notes back at the door — nothing to move
    // here, the record is the receipt.

    record.status = "completed";
    record.completedAt = new Date();
    await record.save();
  } catch (err) {
    record.status = "failed";
    record.failureReason = err.message;
    await record.save();
    throw ApiError.badRequest(`Refund failed: ${err.message}`);
  }

  // Keep the order's payment summary in step with the refund rows.
  order.payment.amountRefunded = alreadyRefunded + value;
  order.payment.status =
    order.payment.amountRefunded >= paid ? "refunded" : "partially_refunded";
  await order.save();

  if (payment) {
    payment.amountRefunded = (payment.amountRefunded || 0) + value;
    payment.status = payment.amountRefunded >= payment.amountCaptured ? "refunded" : "partially_refunded";
    await payment.save();
  }

  return record;
}

/** What the checkout screen should offer, given the store and the cart. */
async function availableMethods({ store, total, hasPhysicalItems = true }) {
  const settings = await Settings.load();
  const methods = [];

  if (settings.payment.codEnabled && store?.settings?.codEnabled && hasPhysicalItems) {
    const overLimit = total > (store.settings.maxCodValue || Infinity);
    methods.push({
      key: "cod",
      label: "Cash on delivery",
      available: !overLimit,
      reason: overLimit
        ? `Available up to ₹${((store.settings.maxCodValue || 0) / 100).toFixed(0)}`
        : null,
    });
  }

  // UPI is manual collection, not a gateway integration: a store sets its own
  // VPA in Admin → Stores, and it shows up here the moment that's saved. No
  // online provider needs to be configured for this to work.
  // When Razorpay keys are present the customer can also pay by UPI through
  // the Razorpay checkout (automatic confirmation), with or without a VPA.
  const upi = store?.settings?.upi;
  const manualUpi = Boolean(upi?.enabled && upi?.vpa);
  const razorpay = gateways.razorpay.configured;
  if (manualUpi || razorpay) {
    methods.push({
      key: "upi",
      label: "UPI",
      available: true,
      manual: manualUpi,
      razorpay,
      vpa: manualUpi ? upi.vpa : "",
      payeeName: upi?.payeeName || store?.name || "Hosur Basket",
      reason: null,
    });
  }

  return { methods };
}

module.exports = {
  initiate,
  confirm,
  sync,
  doorQr,
  plainQrImage,
  settleQrPayment,
  sweepOpenQrPayments,
  expireUnpaidOrders,
  checkOnlinePayment,
  syncDoorQr,
  confirmDoorUpiByRider,
  collectCod,
  settleCod,
  refund,
  availableMethods,
  providerFor,
};
