const express = require("express");
const crypto = require("crypto");
const { dateBounds } = require("../../core/dateRange");
const QRCode = require("qrcode");
const asyncHandler = require("../../core/asyncHandler");
const ApiError = require("../../core/ApiError");
const { paginate, escapeRegex } = require("../../core/query");
const { requireAuth, requirePermission } = require("../../middleware/auth");

const Payment = require("./payment.model");
const Refund = require("./refund.model");
const Order = require("../orders/order.model");
const Store = require("../stores/store.model");
const User = require("../auth/user.model");
const paymentService = require("./payment.service");
const orderService = require("../orders/order.service");
const gateways = require("./gateways");
const audit = require("../audit/audit.service");

const router = express.Router();

// ---------------------------------------------------------------- webhook
//
// Mounted before requireAuth: a gateway has no bearer token. Authenticity is
// established by the signature instead, which is why the raw body matters —
// re-serialised JSON would not hash to the same value.

router.post(
  "/webhook/:provider",
  express.raw({ type: "application/json" }),
  asyncHandler(async (req, res) => {
    const provider = gateways.providers[req.params.provider];
    if (!provider?.verifyWebhook) return res.status(404).json({ success: false });

    const raw = req.rawBody
      ? req.rawBody.toString("utf8")
      : Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body);
    const signature = req.headers["x-razorpay-signature"] || req.headers["stripe-signature"];

    if (!provider.verifyWebhook(raw, signature)) {
      // Do not explain why — an attacker probing signatures learns nothing.
      return res.status(400).json({ success: false });
    }

    const event = JSON.parse(raw);
    const entity = event?.payload?.payment?.entity;

    // A wallet "Add money" payment rather than an order payment.
    const isTopup = entity?.order_id
      ? await require("../wallet/topup.service").fromWebhook(entity).catch((err) => {
          console.error("[wallet] top-up webhook failed:", err.message);
          return true; // it was a top-up; leave it for a retry rather than treat it as an order
        })
      : false;

    if (entity?.order_id && !isTopup) {
      const payment = await Payment.findOne({ providerOrderId: entity.order_id });
      if (payment && payment.status !== "captured" && entity.status === "captured") {
        payment.status = "captured";
        payment.providerPaymentId = entity.id;
        payment.amountCaptured = entity.amount;
        payment.capturedAt = new Date();
        payment.providerPayload = entity;
        await payment.save();

        // The webhook may beat the customer back from the gateway, so this is
        // often what actually advances the order.
        const order = await Order.findById(payment.order);
        if (order && order.status === "PAYMENT_PENDING") {
          await orderService.transition(order, "PAYMENT_CONFIRMED", { role: "system" }, "Gateway webhook");
          await orderService.transition(order, "ORDER_CONFIRMED", { role: "system" });
        }
      }
    }

    // Always 200 once the signature is good: a gateway that gets an error
    // retries for hours.
    res.json({ success: true });
  })
);

// A UPI payment QR for a store, sized to the order amount — public in the
// same way the store's own VPA already is (returned by GET /stores/public):
// it is meant to be shown to a customer, like a QR taped to a shop counter,
// not a credential that needs a session behind it.
router.get(
  "/upi-qr",
  asyncHandler(async (req, res) => {
    const store = await Store.findById(req.query.store).catch(() => null);
    const upi = store?.settings?.upi;
    if (!upi?.enabled || !upi?.vpa) {
      throw ApiError.notFound("UPI is not set up for this store yet");
    }

    const amountPaise = Math.max(0, Number(req.query.amount) || 0);
    const payee = upi.payeeName || store.name;
    // The owner's uploaded Razorpay QR (keeps Razorpay's reference) while it
    // still matches the UPI ID; otherwise a plain QR for the UPI ID.
    const raw = String(upi.qrString || "").trim();
    const fromRaw = raw ? new URLSearchParams(raw.slice(raw.indexOf("?") + 1)) : null;
    // The Razorpay QR is an "any amount" QR and is used exactly as printed:
    // adding an amount to it makes the bank decline the payment.
    let text = "";
    if (fromRaw && String(fromRaw.get("pa") || "").toLowerCase() === upi.vpa.toLowerCase()) {
      text = raw;
    } else {
      const params = new URLSearchParams({ pa: upi.vpa, pn: payee, cu: "INR", tn: "Order payment" });
      if (amountPaise > 0) params.set("am", (amountPaise / 100).toFixed(2));
      text = `upi://pay?${params.toString().replace(/%40/g, "@").replace(/\+/g, "%20")}`;
    }
    const png = await QRCode.toBuffer(text, {
      type: "png",
      width: 320,
      margin: 1,
      color: { dark: "#135c2b", light: "#ffffff" },
    });

    res.set("Content-Type", "image/png");
    res.set("Cache-Control", "no-store");
    res.send(png);
  })
);

// Where Razorpay sends the customer's screen back to after paying inside the
// phone app (it posts a form; there is no login on that request). Nothing is
// believed without Razorpay's signature; then the usual checks run.
router.post(
  "/razorpay/return",
  asyncHandler(async (req, res) => {
    const str = (v) => (typeof v === "string" ? v : "");
    const orderId = str(req.body?.razorpay_order_id) || str(req.query.order);
    const paymentId = str(req.body?.razorpay_payment_id);
    const signature = str(req.body?.razorpay_signature);
    const secret = gateways.razorpay.keySecret;

    let signed = false;
    if (orderId && paymentId && signature && secret) {
      const a = Buffer.from(crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex"));
      const b = Buffer.from(signature);
      signed = a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    const payment = orderId ? await Payment.findOne({ providerOrderId: orderId }) : null;
    if (payment) {
      let paid = payment.status === "captured";
      if (signed) {
        try {
          const confirmed = await paymentService.confirm(payment._id, { providerPaymentId: paymentId, signature });
          paid = confirmed.status === "captured";
          const order = await Order.findById(confirmed.order);
          if (order && order.status === "PAYMENT_PENDING") {
            await orderService.transition(order, "PAYMENT_CONFIRMED", { role: "system" }, "Paid online");
            await orderService.transition(order, "ORDER_CONFIRMED", { role: "system" });
          }
        } catch (err) {
          console.error("[razorpay] return failed:", err.message);
        }
      }
      return res.redirect(303, `/orders/${payment.order}${paid ? "?placed=1&paid=1" : ""}`);
    }

    // Not an order: adding money to the wallet.
    const WalletTopup = require("../wallet/walletTopup.model");
    const topup = orderId ? await WalletTopup.findOne({ providerOrderId: orderId }) : null;
    if (topup && signed) {
      await require("../wallet/topup.service")
        .confirm(topup.user, topup._id, { providerPaymentId: paymentId, signature })
        .catch((err) => console.error("[razorpay] top-up return failed:", err.message));
    }
    res.redirect(303, topup ? "/account/wallet" : "/orders");
  })
);

router.use(requireAuth);

// ---------------------------------------------------------------- customer

router.get(
  "/methods",
  asyncHandler(async (req, res) => {
    const store = await Store.findById(req.query.store).catch(() => null);
    const result = await paymentService.availableMethods({
      store: store || (await Store.findOne({ status: "active" }).sort({ isDefault: -1 })),
      total: Number(req.query.total) || 0,
    });
    res.json({ success: true, ...result });
  })
);

// Starts (or retries) payment for an order the customer already placed.
router.post(
  "/orders/:orderId/initiate",
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.orderId);
    if (!order) throw ApiError.notFound("Order not found");
    if (String(order.customer) !== req.user.id) throw ApiError.forbidden("Not your order");

    const customer = await User.findById(req.user.id);
    const result = await paymentService.initiate(order, {
      method: req.body.method || order.payment.method,
      customer,
      idempotencyKey: req.body.idempotencyKey,
      gateway: req.body.gateway,
    });

    res.json({ success: true, payment: result.payment, checkout: result.checkout });
  })
);

// "Scan QR" at checkout, after the order is placed: a one-time Razorpay QR
// for exactly what is owed, so the customer's UPI app opens with the amount
// filled in. Falls back to the store's printed QR (customer types the amount)
// when Razorpay will not make one.
async function customerQrOrder(req) {
  const order = await Order.findById(req.params.orderId).catch(() => null);
  if (!order) throw ApiError.notFound("Order not found");
  if (String(order.customer) !== req.user.id) throw ApiError.forbidden("Not your order");
  return order;
}

router.post(
  "/orders/:orderId/scan-qr",
  asyncHandler(async (req, res) => {
    const order = await customerQrOrder(req);
    if (order.payment.status === "paid") return res.json({ success: true, paid: true });
    if (order.status !== "PAYMENT_PENDING") throw ApiError.badRequest("This order is not waiting for payment");
    const payment = await paymentService.doorQr(order);
    const info = payment.providerPayload || {};
    let imageUrl = info.kind === "qr" ? await paymentService.plainQrImage(payment) : info.imageUrl || "";
    if (info.kind === "upi") {
      const text = info.qrString || `upi://pay?pa=${info.vpa}&pn=${encodeURIComponent(info.payeeName || "")}&cu=INR`;
      imageUrl = await QRCode.toDataURL(text, { width: 420, margin: 1, color: { dark: "#135c2b", light: "#ffffff" } });
    }
    res.json({
      success: true,
      paid: false,
      orderCode: order.code,
      qr: {
        imageUrl,
        amount: payment.amount,
        // true: an "any amount" QR, so the customer types the amount.
        enterAmount: info.kind !== "qr",
        payeeName: info.payeeName || "",
        closeBy: info.closeBy,
      },
    });
  })
);

router.get(
  "/orders/:orderId/scan-qr/status",
  asyncHandler(async (req, res) => {
    const order = await customerQrOrder(req);
    const paid = await paymentService.settleQrPayment(order);
    res.json({ success: true, paid });
  })
);

// Called by the client after the gateway sheet closes. The signature is what
// makes this trustworthy — see gateways.razorpay.verify.
router.post(
  "/:paymentId/confirm",
  asyncHandler(async (req, res) => {
    const payment = await Payment.findById(req.params.paymentId);
    if (!payment) throw ApiError.notFound("Payment not found");
    if (String(payment.customer) !== req.user.id) throw ApiError.forbidden("Not your payment");

    const confirmed = await paymentService.confirm(payment._id, {
      providerPaymentId: req.body.providerPaymentId,
      signature: req.body.signature,
    });

    const order = await Order.findById(confirmed.order);
    if (order && order.status === "PAYMENT_PENDING") {
      await orderService.transition(order, "PAYMENT_CONFIRMED", { role: "system" }, "Paid online");
      await orderService.transition(order, "ORDER_CONFIRMED", { role: "system" });
    }

    res.json({ success: true, payment: confirmed, order });
  })
);

// Polled by the checkout while the Razorpay window is open. Asks Razorpay
// itself whether the order was paid, so a UPI QR paid from a phone still
// confirms the order even if the window never calls back.
router.get(
  "/:paymentId/status",
  asyncHandler(async (req, res) => {
    const payment = await Payment.findById(req.params.paymentId).catch(() => null);
    if (!payment) throw ApiError.notFound("Payment not found");
    if (String(payment.customer) !== req.user.id) throw ApiError.forbidden("Not your payment");

    const synced = await paymentService.sync(payment._id);
    const order = await Order.findById(synced.order);
    if (synced.status === "captured" && order && order.status === "PAYMENT_PENDING") {
      await orderService.transition(order, "PAYMENT_CONFIRMED", { role: "system" }, "Paid online");
      await orderService.transition(order, "ORDER_CONFIRMED", { role: "system" });
    }

    res.json({ success: true, paid: synced.status === "captured", status: synced.status });
  })
);

router.get(
  "/mine",
  asyncHandler(async (req, res) => {
    const result = await paginate(Payment, { customer: req.user.id }, req.query, {
      defaultSort: { createdAt: -1 },
      select: "-providerPayload -providerSignature",
    });
    res.json({ success: true, ...result });
  })
);

// ---------------------------------------------------------------- admin

const canView = requirePermission("orders.view");
const canManage = requirePermission("orders.manage");

router.get(
  "/",
  canView,
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status) filter.status = { $in: String(req.query.status).split(",") };
    if (req.query.method) filter.method = { $in: String(req.query.method).split(",") };
    if (req.query.store) filter.store = req.query.store;
    // Search: order code, gateway order / payment id, method, status, the
    // customer's name, phone or email, or the amount (e.g. 676 or ₹676.00).
    if (req.query.search) {
      const term = String(req.query.search).trim().slice(0, 60);
      const rx = new RegExp(escapeRegex(term), "i");
      const customers = await User.find({ $or: [{ name: rx }, { phone: rx }, { email: rx }] }).distinct("_id");
      const or = [
        { orderCode: rx },
        { providerOrderId: rx },
        { providerPaymentId: rx },
        { method: rx },
        { status: rx },
        { provider: rx },
        { customer: { $in: customers } },
      ];
      const amount = Number(term.replace(/[₹,\s]/g, ""));
      if (term.replace(/[₹,\s]/g, "") !== "" && Number.isFinite(amount) && amount > 0) {
        const paise = Math.round(amount * 100);
        or.push({ amount: paise }, { amountCaptured: paise }, { amountRefunded: paise });
      }
      filter.$or = or;
    }
    const created = dateBounds(req.query.from, req.query.to);
    if (created) filter.createdAt = created;

    const result = await paginate(Payment, filter, req.query, { defaultSort: { createdAt: -1 } });

    // The totals a finance screen needs, over the same filter rather than the
    // current page.
    const [totals] = await Payment.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          captured: { $sum: "$amountCaptured" },
          refunded: { $sum: "$amountRefunded" },
          count: { $sum: 1 },
        },
      },
    ]);

    res.json({
      success: true,
      ...result,
      totals: totals || { captured: 0, refunded: 0, count: 0 },
    });
  })
);

// Cash a partner is holding but has not handed in.
router.get(
  "/cod/outstanding",
  canView,
  asyncHandler(async (req, res) => {
    const outstanding = await Payment.find({
      method: "cod",
      status: "captured",
      codSettledAt: null,
    })
      .populate("codCollectedBy", "name phone")
      .sort({ codCollectedAt: 1 });

    const byPartner = new Map();
    for (const payment of outstanding) {
      const key = payment.codCollectedBy?.id || "unassigned";
      const entry = byPartner.get(key) || {
        partner: payment.codCollectedBy
          ? { id: payment.codCollectedBy.id, name: payment.codCollectedBy.name, phone: payment.codCollectedBy.phone }
          : null,
        orders: 0,
        amount: 0,
        paymentIds: [],
      };
      entry.orders += 1;
      entry.amount += payment.amountCaptured;
      entry.paymentIds.push(payment.id);
      byPartner.set(key, entry);
    }

    res.json({
      success: true,
      partners: [...byPartner.values()],
      total: outstanding.reduce((sum, p) => sum + p.amountCaptured, 0),
    });
  })
);

router.post(
  "/cod/settle",
  canManage,
  asyncHandler(async (req, res) => {
    const result = await paymentService.settleCod(req.body.paymentIds || [], req.user);
    await audit.record({
      req,
      action: "settle",
      entity: "Payment",
      summary: `Settled ${result.settled} cash payment(s)`,
    });
    res.json({ success: true, ...result });
  })
);

router.get(
  "/refunds",
  canView,
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    const result = await paginate(Refund, filter, req.query, { defaultSort: { createdAt: -1 } });

    // An order an admin has deleted still has its refund on record, but there
    // is no order page left to open — tell the screen so it doesn't link there.
    const ids = result.items.map((r) => r.order).filter(Boolean);
    const alive = new Set((await Order.find({ _id: { $in: ids } }).select("_id").lean()).map((o) => String(o._id)));
    result.items = result.items.map((r) => {
      const row = typeof r.toJSON === "function" ? r.toJSON() : r;
      return { ...row, orderExists: alive.has(String(r.order)) };
    });

    res.json({ success: true, ...result });
  })
);

// Manual refund, in full or in part — the support desk's main lever.
router.post(
  "/orders/:orderId/refund",
  canManage,
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.orderId);
    if (!order) throw ApiError.notFound("Order not found");

    const refund = await paymentService.refund(order, {
      amount: req.body.amount,
      reason: req.body.reason,
      destination: req.body.destination,
      items: req.body.items,
      actor: req.user,
    });

    await audit.record({
      req,
      action: "refund",
      entity: "Order",
      entityId: order._id,
      label: order.code,
      summary: `Refunded ₹${(refund.amount / 100).toFixed(2)} to ${refund.destination}${
        req.body.reason ? ` — ${req.body.reason}` : ""
      }`,
    });

    res.json({ success: true, refund, order });
  })
);

module.exports = router;
