const express = require("express");
const { dateBounds } = require("../../core/dateRange");
const QRCode = require("qrcode");
const asyncHandler = require("../../core/asyncHandler");
const ApiError = require("../../core/ApiError");
const { paginate, escapeRegex } = require("../../core/query");
const {
  requireAuth,
  requirePermission,
  requireAnyPermission,
  requireRole,
} = require("../../middleware/auth");

const Order = require("./order.model");
const User = require("../auth/user.model");
const Store = require("../stores/store.model");
const orderService = require("./order.service");
const orderAlerts = require("./orderAlerts");
const { nextSequence } = require("../../core/sequence");
const deliveryTimes = require("../stores/deliveryTime");
const audit = require("../audit/audit.service");
const { STATUSES, allowedTransitions, buildTimeline, describeAction } = require("./orderStatus");

const router = express.Router();

// Delivery partners hold orders.view, so every order route a rider can reach
// limits them to orders assigned to them, and never hands them the customer's
// delivery OTP — that code is the customer's proof of handover.
const isRider = (req) => req.user?.role === "delivery_partner";
function assertRiderOwns(req, order) {
  if (isRider(req) && String(order.delivery?.partner) !== req.user.id) {
    throw ApiError.forbidden("This order is assigned to another partner");
  }
}
function withoutOtp(order) {
  const json = typeof order?.toJSON === "function" ? order.toJSON() : { ...order };
  if (json.delivery) json.delivery = { ...json.delivery, otp: undefined };
  return json;
}
const forViewer = (req, order) => (isRider(req) ? withoutOtp(order) : order);

// Tracking map: the rider is shown only while the order is with them, and only
// if their last position is recent (a stale dot is worse than none).
const RIDER_VISIBLE = ["ASSIGNED_TO_DELIVERY", "PICKED_UP", "OUT_FOR_DELIVERY", "ARRIVED"];
const RIDER_FRESH_MS = 5 * 60 * 1000;

// An address saved without a map pin (every one added in the app) still has a
// place on the map: its delivery area, which the admin put there in
// Settings → Stores. Marked `approx` so the map can say so.
function areaPoint(store, address) {
  const areas = (store?.pincodeAreas || []).filter(
    (r) => r.pincode === address?.pincode && Array.isArray(r.point) && r.point.length === 2
  );
  if (!areas.length) return null;
  const text = [address.line1, address.line2, address.landmark].filter(Boolean).join(" ").toLowerCase();
  const named =
    areas.find((r) => r.area && r.area === address.area) ||
    areas.find((r) => r.area && text.includes(r.area.toLowerCase()));
  const found = named || areas.find((r) => r.area === store.defaultArea) || areas[0];
  return { lat: found.point[0], lng: found.point[1], approx: true, area: named ? named.area : "" };
}
router.use(requireAuth);

// Orders keep a snapshot of each item's photo, but ones placed before photos
// were snapshotted (or whose product had none then) come back empty. Fill
// those from the product's current photo so the order list never shows a hole.
async function fillMissingItemImages(orders) {
  const missing = new Set();
  for (const order of orders) {
    for (const line of order.items || []) {
      if (!line.image && line.product) missing.add(String(line.product));
    }
  }
  if (!missing.size) return;

  const Product = require("../catalog/product.model");
  const products = await Product.find({ _id: { $in: [...missing] } })
    .select("media")
    .lean();
  const imageOf = new Map(
    products.map((p) => [
      String(p._id),
      (p.media || []).find((m) => m.type === "image")?.url || p.media?.[0]?.url || "",
    ])
  );

  for (const order of orders) {
    for (const line of order.items || []) {
      if (!line.image && line.product) line.image = imageOf.get(String(line.product)) || "";
    }
  }
}

// What the customer's handover QR encodes. The rider scans it before entering
// the OTP, which proves they are standing at the right order.
const orderQrValue = (order) => `HBORDER:${order.code}`;

// The whole status table, so the admin and delivery apps build their action
// buttons from the engine rather than hardcoding a copy of it.
router.get(
  "/statuses",
  asyncHandler(async (_req, res) => {
    res.json({
      success: true,
      statuses: Object.entries(STATUSES).map(([key, def]) => ({ key, ...def })),
    });
  })
);

// ---------------------------------------------------------------- customer

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const order = await orderService.placeOrder({
      cartId: req.body.cart,
      userId: req.user.id,
      addressId: req.body.address,
      paymentMethod: req.body.paymentMethod || "cod",
      slot: req.body.slot,
      note: req.body.note,
      source: req.body.source || "app",
    });
    res.status(201).json({ success: true, order, tracking: orderService.trackingView(order) });
  })
);

// The customer left the payment (closed the Razorpay window, or "Back to
// cart" on the Scan QR screen) without paying. An unpaid online order is not
// an order yet, so it is cancelled quietly (stock, wallet and coupon go back)
// and its items go back into the cart. Razorpay is asked first: if the money
// did land, the order stands and the customer is told it is paid.
router.post(
  "/:id/abandon",
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id).catch(() => null);
    if (!order) throw ApiError.notFound("Order not found");
    if (String(order.customer) !== req.user.id) throw ApiError.forbidden("Not your order");
    if (order.status !== "PAYMENT_PENDING") {
      return res.json({ success: true, paid: order.payment.status === "paid", cancelled: order.status === "CANCELLED" });
    }

    const paid = await require("../payments/payment.service").checkOnlinePayment(order);
    if (paid) return res.json({ success: true, paid: true });
    // Cancelled quietly; the cart (still holding the items) stays with them.
    await orderService.dropUnpaidOrder(order, "Customer left the payment");
    res.json({ success: true, paid: false, cancelled: true });
  })
);

router.get(
  "/mine",
  asyncHandler(async (req, res) => {
    // Not paid yet = not placed yet, from the customer's side too.
    const filter = { customer: req.user.id, status: { $ne: "PAYMENT_PENDING" } };
    if (req.query.status) filter.status = req.query.status;
    if (req.query.open === "true") {
      filter.status = { $nin: ["DELIVERED", "CANCELLED", "REJECTED", "REFUNDED", "PAYMENT_PENDING"] };
    }
    // Returns & refunds page: orders with a return under way or money given back.
    if (req.query.returns === "true") {
      filter.$or = [
        { status: { $in: ["RETURN_REQUESTED", "RETURN_APPROVED", "RETURN_PICKED", "REFUNDED"] } },
        { "payment.amountRefunded": { $gt: 0 } },
        { "items.itemStatus": "returned" },
      ];
    }

    const result = await paginate(Order, filter, req.query, { defaultSort: { placedAt: -1 } });
    await fillMissingItemImages(result.items);
    res.json({ success: true, ...result });
  })
);

router.get(
  "/:id/track",
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");

    // A customer may only track their own order; staff may track any.
    const isOwner = String(order.customer) === req.user.id;
    if (!isOwner && !req.user.permissions.includes("orders.view")) {
      throw ApiError.forbidden("Not your order");
    }

    const tracking = orderService.trackingView(order);
    if (!isOwner) assertRiderOwns(req, order);
    if (isRider(req) && !isOwner) tracking.otp = null;

    // The tracking map: the store, where it's going, and — while the order is
    // actually on its way — the rider's latest position (if recent).
    const [store, rider] = await Promise.all([
      Store.findById(order.store).select("name location pincodeAreas defaultArea").lean(),
      order.delivery.partner && RIDER_VISIBLE.includes(order.status)
        ? User.findById(order.delivery.partner).select("liveLocation").lean()
        : null,
    ]);
    const point = (coords) =>
      Array.isArray(coords) && coords.length === 2 && (coords[0] || coords[1]) ? { lat: coords[1], lng: coords[0] } : null;
    const live = rider?.liveLocation;
    tracking.map = {
      store: point(store?.location?.coordinates) && { ...point(store.location.coordinates), name: store.name },
      destination: point(order.delivery.address?.location?.coordinates) || areaPoint(store, order.delivery.address),
      rider:
        live?.lat && live?.at && Date.now() - new Date(live.at).getTime() < RIDER_FRESH_MS
          ? { lat: live.lat, lng: live.lng, heading: live.heading ?? null, at: live.at }
          : null,
    };

    // The QR is only handed out while the rider can actually use it (the same
    // window as the OTP), and only to the order's owner.
    if (tracking.otp && isOwner) {
      tracking.qr = await QRCode.toDataURL(orderQrValue(order), { width: 280, margin: 1 });
    }

    res.json({ success: true, tracking });
  })
);

// The delivery app reports the rider's position here (every few seconds while
// an order is with them). Only the latest point is kept.
router.post(
  "/delivery/location",
  requireRole("delivery_partner", "admin", "super_admin", "store_manager"),
  asyncHandler(async (req, res) => {
    const lat = Number(req.body.lat);
    const lng = Number(req.body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw ApiError.badRequest("A valid lat and lng are needed");
    }
    const heading = Number.isFinite(Number(req.body.heading)) ? Number(req.body.heading) : null;
    await User.updateOne({ _id: req.user.id }, { $set: { liveLocation: { lat, lng, heading, at: new Date() } } });
    res.json({ success: true });
  })
);

router.post(
  "/:id/cancel",
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");
    if (String(order.customer) !== req.user.id) throw ApiError.forbidden("Not your order");
    // The customer has to say why; the admin sees it on the order.
    const reason = String(req.body.reason || "").trim().slice(0, 300);
    if (!reason) throw ApiError.badRequest("Please tell us why you are cancelling this order");

    await orderService.transition(
      order,
      "CANCELLED",
      { id: req.user.id, name: req.user.name, role: "customer" },
      reason
    );
    res.json({ success: true, order });
  })
);

router.post(
  "/:id/rate",
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");
    if (String(order.customer) !== req.user.id) throw ApiError.forbidden("Not your order");
    if (order.status !== "DELIVERED") throw ApiError.badRequest("You can rate an order once it is delivered");

    order.rating = { ...req.body, ratedAt: new Date() };
    await order.save();
    res.json({ success: true, order });
  })
);

// ---------------------------------------------------------------- staff

router.get(
  "/",
  requirePermission("orders.view"),
  asyncHandler(async (req, res) => {
    const filter = {};
    // An online order whose payment has not come in is not shown (or rung in
    // the bell) until it is paid; asking for that status by name still works.
    filter.status = req.query.status ? { $in: String(req.query.status).split(",") } : { $ne: "PAYMENT_PENDING" };
    if (req.query.store) filter.store = req.query.store;
    if (req.query.partner) filter["delivery.partner"] = req.query.partner;
    if (isRider(req)) filter["delivery.partner"] = req.user.id;
    // The Unopened / Opened dropdown: has anyone opened its page yet?
    if (req.query.unopened === "true") filter.alertSince = { $ne: null };
    else if (req.query.unopened === "false") filter.alertSince = null;
    if (req.query.paymentStatus) filter["payment.status"] = req.query.paymentStatus;
    // Counter (POS) bills and online orders are listed apart.
    if (req.query.channel === "pos") filter.source = "pos";
    else if (req.query.channel === "online") filter.source = { $ne: "pos" };
    const placed = dateBounds(req.query.from, req.query.to);
    if (placed) filter.placedAt = placed;

    // ?pay= — the Payment dropdown: "paid", "unpaid" (online, not cash on
    // delivery, not yet paid) or a method. A POS bill split across methods
    // matches each method it used. Kept in $and so it never clobbers ?q='s $or.
    const pay = String(req.query.pay || "").trim();
    const and = [];
    if (pay === "paid") and.push({ "payment.status": "paid" });
    else if (pay === "unpaid") {
      and.push({ "payment.method": { $ne: "cod" }, "payment.status": { $in: ["pending", "authorized", "failed"] } });
    } else if (["cod", "cash", "upi", "card", "netbanking", "wallet"].includes(pay)) {
      and.push({ $or: [{ "payment.method": pay }, { "posPayments.method": pay }] });
    }
    if (and.length) filter.$and = and;

    // ?q= — anything on the bill: order id, bill / invoice number, customer
    // name, phone or email, an item's name, size or code, or the amount
    // (e.g. 676 or 676.00).
    const q = String(req.query.q || "").trim().slice(0, 60);
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      const or = [
        { code: rx },
        { invoiceNo: rx },
        { "customerSnapshot.name": rx },
        { "customerSnapshot.phone": rx },
        { "customerSnapshot.email": rx },
        { "items.name": rx },
        { "items.variantName": rx },
        { "items.sku": rx },
        { cashierName: rx },
      ];
      const amount = Number(q.replace(/[₹,\s]/g, ""));
      if (q.replace(/[₹,\s]/g, "") !== "" && Number.isFinite(amount) && amount > 0) {
        or.push({ "pricing.total": Math.round(amount * 100) });
      }
      filter.$or = or;
    }

    // ?view=summary: just what a glance list shows (dashboard, notification bell), about 1/20th
    // of a full order. Lean documents, so no Mongoose overhead either.
    const summary = req.query.view === "summary";
    const result = await paginate(Order, filter, req.query, {
      defaultSort: { placedAt: -1 },
      ...(summary ? { select: "code customerSnapshot pricing.total status placedAt source payment.status payment.method delivery.etaOption delivery.expectedBy", lean: true } : {}),
    });
    res.json({ success: true, ...result });
  })
);

// The admin bell's "Morning deliveries": orders taken after last night's
// cut-off that go out in the coming morning run and have not left yet.
// `remindNow` turns true from an hour before the run, when the bell rings.
router.get(
  "/morning-run",
  requirePermission("orders.view"),
  asyncHandler(async (req, res) => {
    const now = new Date();
    const filter = {
      "delivery.etaOption": "next_morning",
      status: orderService.morningRunFilter(now).status,
      // Anything due from three hours ago up to the next day and a half.
      "delivery.expectedBy": { $gte: new Date(now.getTime() - 3 * 3600000), $lte: new Date(now.getTime() + 36 * 3600000) },
    };
    if (req.query.store) filter.store = req.query.store;
    const items = await Order.find(filter)
      .sort({ "delivery.expectedBy": 1 })
      .limit(100)
      .select("code customerSnapshot pricing.total status placedAt payment.method delivery.expectedBy")
      .lean();
    const first = items[0]?.delivery?.expectedBy;
    res.json({
      success: true,
      items: items.map((o) => ({ ...o, id: String(o._id) })),
      dueBy: first || null,
      remindNow: Boolean(first && new Date(first).getTime() - now.getTime() <= orderService.MORNING_REMINDER_LEAD_MIN * 60000),
    });
  })
);

// New orders nobody has opened yet: the admin rings until this is empty.
router.get(
  "/alerts",
  requirePermission("orders.view"),
  asyncHandler(async (req, res) => {
    if (isRider(req)) return res.json({ success: true, items: [], unopened: 0 });
    const [items, unopened] = await Promise.all([orderAlerts.list(), orderAlerts.countUnopened()]);
    res.json({ success: true, items, unopened });
  })
);

// "Mark all as read" on the orders page.
router.post(
  "/seen-all",
  requirePermission("orders.view"),
  asyncHandler(async (req, res) => {
    if (isRider(req)) throw ApiError.forbidden("Only the store can do this");
    res.json({ success: true, marked: await orderAlerts.seenAll() });
  })
);

// "I have opened this order": its alert stops on every device.
router.post(
  "/:id/seen",
  requirePermission("orders.view"),
  asyncHandler(async (req, res) => {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) throw ApiError.badRequest("Unknown order");
    if (isRider(req)) throw ApiError.forbidden("Only the store can do this");
    res.json({ success: true, stopped: await orderAlerts.seen(req.params.id) });
  })
);

router.get(
  "/:id",
  requirePermission("orders.view"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");
    assertRiderOwns(req, order);
    const store = await Store.findById(order.store).select("settings");

    res.json({
      success: true,
      order: forViewer(req, order),
      // The choices the store offers for "tell the customer when it arrives".
      deliveryTimes: deliveryTimes.optionsFor(store?.settings).map(({ key, label }) => ({ key, label })),
      timeline: buildTimeline(order.status, order.statusHistory),
      // Exactly the moves this user may make from here.
      actions: allowedTransitions(order.status, req.user.role).map(describeAction),
    });
  })
);

router.post(
  "/:id/status",
  // A delivery partner reaches this endpoint too; the state machine decides
  // which transitions their role may actually make.
  requireAnyPermission("orders.manage", "delivery.fulfil"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");
    assertRiderOwns(req, order);
    // A rider completes a delivery only through /:id/deliver, which checks the
    // customer's OTP — never by setting the status directly.
    if (isRider(req) && req.body.status === "DELIVERED") {
      throw ApiError.badRequest("Enter the customer's delivery OTP to complete this order");
    }

    await orderService.transition(
      order,
      req.body.status,
      { id: req.user.id, name: req.user.name, role: req.user.role },
      req.body.note || ""
    );

    res.json({
      success: true,
      order: forViewer(req, order),
      actions: allowedTransitions(order.status, req.user.role).map(describeAction),
    });
  })
);

// The order's invoice number, given out the first time an invoice is printed
// or downloaded. Same series as POS bills: STORE/DD-MM-YY/0001 (one running
// number per store per day), so online and counter invoices never clash and a
// cancelled order that was never invoiced leaves no gap.
router.post(
  "/:id/invoice-number",
  requirePermission("orders.view"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id).select("invoiceNo store placedAt createdAt");
    if (!order) throw ApiError.notFound("Order not found");
    if (order.invoiceNo) return res.json({ success: true, invoiceNo: order.invoiceNo });

    const store = await Store.findById(order.store).select("code");
    const when = order.placedAt || order.createdAt || new Date();
    // DD-MM-YY, e.g. HSR01/14-11-26/0001
    const day = `${String(when.getDate()).padStart(2, "0")}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getFullYear()).slice(2)}`;
    const code = store?.code || "INV";
    const seq = await nextSequence(`invoice:${code}:${day}`);
    const invoiceNo = `${code}/${day}/${String(seq).padStart(4, "0")}`;

    // Only if still unnumbered: two clicks at once must not give it two numbers.
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, $or: [{ invoiceNo: "" }, { invoiceNo: { $exists: false } }] },
      { $set: { invoiceNo } },
      { new: true, projection: { invoiceNo: 1 } }
    );
    const final = updated?.invoiceNo || (await Order.findById(order._id).select("invoiceNo"))?.invoiceNo;
    res.json({ success: true, invoiceNo: final });
  })
);

// Sends the bill (a PDF the admin page has drawn) to the customer on WhatsApp.
router.post(
  "/:id/whatsapp-bill",
  requirePermission("orders.manage"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");
    const site = (process.env.SITE_URL || process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
    res.json({ success: true, ...(await require("./bill.service").sendBill(order, req.body?.pdf, site, { manual: req.body?.manual === true })) });
  })
);

// Records what was actually put in the bag. Loose produce rarely matches the
// ordered weight exactly, so the picked quantity is what gets billed.
router.post(
  "/:id/pick",
  // Picking happens in the store, so this one stays store-side only.
  requirePermission("orders.manage"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");

    for (const picked of req.body.items || []) {
      const item = order.items.id(picked.item);
      if (!item) continue;
      item.pickedQuantity = picked.quantity;
      item.pickedBatchNo = picked.batchNo || "";
      item.itemStatus = picked.quantity > 0 ? "picked" : "unavailable";
    }
    await order.save();
    res.json({ success: true, order });
  })
);

// Items that cannot go out with the rest of the order and will come on a later
// day. The customer is told straight away (push, SMS and in-app), and the order
// page shows those lines as "arriving <date>".
router.post(
  "/:id/delay-items",
  requirePermission("orders.manage"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");
    if (order.status === "DELIVERED") {
      throw ApiError.badRequest("This order is already delivered — its items can't be delivered later");
    }
    if (["CANCELLED", "REJECTED", "REFUNDED"].includes(order.status)) {
      throw ApiError.badRequest("This order is closed — nothing can be delayed");
    }

    const day = String(req.body.expectedOn || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw ApiError.badRequest("Choose the new delivery date");
    const expectedOn = new Date(`${day}T00:00:00+05:30`);
    const todayIst = new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}T00:00:00+05:30`);
    if (Number.isNaN(expectedOn.getTime()) || expectedOn < todayIst) {
      throw ApiError.badRequest("The new delivery date can't be in the past");
    }

    const ids = Array.isArray(req.body.items) ? req.body.items.map(String) : [];
    const chosen = ids.map((id) => order.items.id(id)).filter(Boolean);
    if (!chosen.length) throw ApiError.badRequest("Select at least one item");
    if (chosen.some((item) => item.deferred?.deliveredAt)) {
      throw ApiError.badRequest("An item you picked has already been delivered");
    }

    const reason = String(req.body.reason || "").trim().slice(0, 120);
    for (const item of chosen) {
      item.deferred = {
        expectedOn,
        reason,
        markedAt: new Date(),
        deliveredAt: undefined,
        // Already delivered with the order = the stock is gone; otherwise it
        // is taken off the shelf when the item is finally delivered.
        dispatched: item.deferred?.dispatched || order.status === "DELIVERED",
      };
    }
    await order.save();

    await orderService.announceDeferred(order, "ITEMS_DELAYED", chosen);
    await audit.record({
      req, action: "update", entity: "Order", entityId: order._id, label: order.code,
      after: { delayedItems: chosen.map((i) => i.name), expectedOn: day, reason },
    });

    res.json({ success: true, order });
  })
);

// Tells the customer when the order will arrive: 15 min, 30 min, 1 hour or
// next day. They get a push / SMS / in-app message and the order's expected
// delivery time is updated to match.
router.post(
  "/:id/delivery-time",
  requirePermission("orders.manage"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");
    if (["DELIVERED", "CANCELLED", "REJECTED", "REFUNDED"].includes(order.status)) {
      throw ApiError.badRequest("This order is closed — the delivery time can't be changed");
    }
    let option = String(req.body.option || "");
    const store = await Store.findById(order.store);
    // A new choice typed into the dropdown joins the store's list, so it is
    // there next time too.
    if (req.body.add) {
      const typed = deliveryTimes.parseTyped(req.body.add);
      if (!typed) throw ApiError.badRequest("Type a delivery time, like Next morning or 2 hours");
      const before = deliveryTimes.optionsFor(store.settings);
      const merged = deliveryTimes.normaliseCustom([...(store.settings.deliveryTimeOptions || []), typed]);
      store.settings.deliveryTimeOptions = merged;
      store.markModified("settings");
      await store.save();
      const after = deliveryTimes.optionsFor(store.settings);
      const found = after.find(
        (o) => o.label.toLowerCase() === typed.label.toLowerCase() || (!typed.plain && o.minutes === typed.minutes && !o.at && !o.plain)
      );
      if (!found) throw ApiError.badRequest("That delivery time can't be added");
      option = found.key;
      void before;
    }
    if (!deliveryTimes.optionsFor(store?.settings).some((o) => o.key === option)) {
      throw ApiError.badRequest("Choose one of the delivery times in the list");
    }

    const result = await orderService.setDeliveryTime(order, option, store?.settings);
    await audit.record({
      req, action: "update", entity: "Order", entityId: order._id, label: order.code,
      after: { deliveryTime: result.label },
    });
    res.json({
      success: true,
      order,
      deliveryTime: result,
      deliveryTimes: deliveryTimes.optionsFor(store?.settings).map(({ key, label }) => ({ key, label })),
    });
  })
);

// The delayed items have arrived.
router.post(
  "/:id/delayed-items/delivered",
  requireAnyPermission("orders.manage", "delivery.fulfil"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");

    assertRiderOwns(req, order);
    const ids = Array.isArray(req.body.items) ? req.body.items.map(String) : [];
    const chosen = ids
      .map((id) => order.items.id(id))
      .filter((item) => item?.deferred?.expectedOn && !item.deferred.deliveredAt);
    if (!chosen.length) throw ApiError.badRequest("Nothing delayed to mark as delivered");

    const inventoryService = require("../inventory/inventory.service");
    for (const item of chosen) {
      item.deferred.deliveredAt = new Date();
      if (!item.deferred.dispatched) {
        await inventoryService.dispatch(order.store, item.variant, item.pickedQuantity ?? item.quantity, {
          refType: "order", refId: order._id, refCode: order.code, reason: "Delivered later",
          actor: { id: req.user.id, name: req.user.name, role: req.user.role },
        });
        item.deferred.dispatched = true;
      }
    }
    await order.save();

    await orderService.announceDeferred(order, "DELAYED_ITEMS_DELIVERED", chosen);
    await audit.record({
      req, action: "update", entity: "Order", entityId: order._id, label: order.code,
      after: { delayedItemsDelivered: chosen.map((i) => i.name) },
    });

    res.json({ success: true, order });
  })
);

// Who an order can be handed to, with today's load so the dispatcher can pick
// the least busy partner rather than the first in the list.
router.get(
  "/delivery/partners",
  requirePermission("orders.assign"),
  asyncHandler(async (req, res) => {
    const filter = { role: "delivery_partner", status: "active" };
    if (req.query.store) filter.$or = [{ stores: req.query.store }, { stores: { $size: 0 } }];

    const partners = await User.find(filter).select("name phone stores").sort({ name: 1 });

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const load = await Order.aggregate([
      {
        $match: {
          "delivery.partner": { $in: partners.map((p) => p._id) },
          placedAt: { $gte: startOfDay },
        },
      },
      {
        $group: {
          _id: "$delivery.partner",
          assigned: { $sum: 1 },
          delivered: { $sum: { $cond: [{ $eq: ["$status", "DELIVERED"] }, 1, 0] } },
        },
      },
    ]);

    const byPartner = new Map(load.map((l) => [String(l._id), l]));

    res.json({
      success: true,
      partners: partners.map((partner) => {
        const stats = byPartner.get(partner.id) || { assigned: 0, delivered: 0 };
        return {
          id: partner.id,
          name: partner.name,
          phone: partner.phone,
          stores: (partner.stores || []).map(String),
          assignedToday: stats.assigned,
          deliveredToday: stats.delivered,
          openNow: stats.assigned - stats.delivered,
        };
      }),
    });
  })
);

router.post(
  "/:id/assign",
  requirePermission("orders.assign"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");

    await orderService.assignDeliveryPartner(order, req.body.partner, {
      id: req.user.id, name: req.user.name, role: req.user.role,
    });
    res.json({ success: true, order });
  })
);

// Permanently removes an order (admins only). An order that is still open is
// cancelled first, so its reserved stock goes back on the shelf and any money
// taken is refunded; a finished order is simply removed.
router.delete(
  "/:id",
  requireRole("admin", "super_admin"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");

    const actor = { id: req.user.id, name: req.user.name, role: req.user.role };
    const terminal = ["DELIVERED", "CANCELLED", "REJECTED", "REFUNDED"];
    if (!terminal.includes(order.status) && STATUSES[order.status]?.next?.includes("CANCELLED")) {
      await orderService.transition(order, "CANCELLED", actor, "Order deleted by admin");
    }

    await audit.record({
      req,
      action: "delete",
      entity: "Order",
      entityId: order.id,
      label: `${order.code} (${order.status})`,
    });
    await Order.deleteOne({ _id: order._id });
    res.json({ success: true });
  })
);

// ---------------------------------------------------------------- delivery app

const LIVE_STATUSES = ["ASSIGNED_TO_DELIVERY", "PICKED_UP", "OUT_FOR_DELIVERY", "ARRIVED"];

// Orders an admin has already given to a rider while the store is still
// preparing them. The rider sees them as "coming up" and they become live the
// moment the order reaches Ready for pickup.
const UPCOMING_STATUSES = [
  "ORDER_PLACED", "PAYMENT_PENDING", "PAYMENT_CONFIRMED", "ORDER_CONFIRMED",
  "ORDER_ACCEPTED", "PICKING", "PACKING", "READY_FOR_PICKUP",
];

// The partner app's home screen in one request: what is in hand right now, and
// what today has been worth. Everything here is computed from real orders —
// earnings are deliveries × the store's configured per-delivery fee, not an
// estimate.
router.get(
  "/delivery/queue",
  requireRole("delivery_partner", "admin", "super_admin", "store_manager"),
  asyncHandler(async (req, res) => {
    // A rider sees only their own runs; staff may look at any partner's.
    const partnerId = isRider(req) ? req.user.id : req.query.partner || req.user.id;

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [orders, upcomingOrders, deliveredToday, stores] = await Promise.all([
      Order.find({ "delivery.partner": partnerId, status: { $in: LIVE_STATUSES } })
        .sort({ "delivery.assignedAt": 1 }),
      Order.find({ "delivery.partner": partnerId, status: { $in: UPCOMING_STATUSES } })
        .sort({ "delivery.assignedAt": 1 }),
      Order.find({
        "delivery.partner": partnerId,
        status: "DELIVERED",
        "delivery.deliveredAt": { $gte: startOfDay },
      }).select("store pricing payment delivery.deliveredAt code"),
      Store.find({ status: { $ne: "closed" } }).select("name code address location contact settings"),
    ]);

    const storeById = new Map(stores.map((s) => [s.id, s]));

    // Fee is per store, so a partner working two branches earns each branch's
    // rate rather than an average.
    const earnings = deliveredToday.reduce(
      (sum, order) => sum + (storeById.get(String(order.store))?.settings?.partnerFeePerDelivery ?? 0),
      0
    );

    // Cash the partner is holding and owes back to the store at shift end.
    const codCollected = deliveredToday
      .filter((order) => order.payment.method === "cod")
      .reduce((sum, order) => sum + (order.pricing?.total || 0), 0);

    // Each live order carries its pickup store, so the app can offer "navigate
    // to store" without a second lookup per card.
    const withPickupInfo = (order) => {
      const store = storeById.get(String(order.store));
      return {
        ...withoutOtp(order),
        pickup: store
          ? {
              id: store.id,
              name: store.name,
              address: store.address,
              location: store.location,
              phone: store.contact?.phone || "",
            }
          : null,
      };
    };
    const withPickup = orders.map(withPickupInfo);
    const upcoming = upcomingOrders.map(withPickupInfo);

    res.json({
      success: true,
      orders: withPickup,
      upcoming,
      stats: {
        pending: orders.length,
        upcoming: upcoming.length,
        deliveredToday: deliveredToday.length,
        assignedToday: orders.length + deliveredToday.length,
        earnings,
        codCollected,
      },
    });
  })
);

// Completed runs, newest first — the "what did I do today / this week" screen.
router.get(
  "/delivery/history",
  requireRole("delivery_partner", "admin", "super_admin", "store_manager"),
  asyncHandler(async (req, res) => {
    // A rider sees only their own runs; staff may look at any partner's.
    const partnerId = isRider(req) ? req.user.id : req.query.partner || req.user.id;

    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (Number(req.query.days) || 7) + 1);

    const result = await paginate(
      Order,
      {
        "delivery.partner": partnerId,
        status: "DELIVERED",
        "delivery.deliveredAt": { $gte: since },
      },
      req.query,
      { defaultSort: { "delivery.deliveredAt": -1 } }
    );
    result.items = result.items.map(withoutOtp);

    res.json({ success: true, ...result });
  })
);

// ---- UPI QR at the door: a cash-on-delivery customer with no cash scans a
// Razorpay QR on the rider's phone instead. Only while the order is out with
// its rider; the order counts as paid only once Razorpay reports the payment.
const DOOR_QR_STATUSES = ["PICKED_UP", "OUT_FOR_DELIVERY", "ARRIVED"];

async function riderOrderForQr(req) {
  const order = await Order.findById(req.params.id);
  if (!order) throw ApiError.notFound("Order not found");
  if (req.user.role === "delivery_partner" && String(order.delivery?.partner) !== req.user.id) {
    throw ApiError.forbidden("This order is assigned to another partner");
  }
  return order;
}

router.post(
  "/:id/upi-qr",
  requireRole("delivery_partner", "admin", "super_admin", "store_manager"),
  asyncHandler(async (req, res) => {
    const order = await riderOrderForQr(req);
    if (!DOOR_QR_STATUSES.includes(order.status)) {
      throw ApiError.badRequest("A payment QR can be shown once the order is picked up");
    }
    const payment = await require("../payments/payment.service").doorQr(order);
    const info = payment.providerPayload || {};
    // kind "upi": the store's own UPI ID as a plain UPI QR with the amount
    // filled in — GPay / PhonePe / Paytm / Navi pay it directly.
    // kind "qr": a Razorpay UPI QR image. kind "checkout": a Razorpay order the
    // app opens in Razorpay Checkout, showing Checkout's own UPI QR.
    let imageUrl =
      info.kind === "qr"
        ? await require("../payments/payment.service").plainQrImage(payment, { width: 520 })
        : info.imageUrl || "";
    if (info.kind === "upi") {
      const amount = (payment.amount / 100).toFixed(2);
      let params;
      let text = "";
      if (info.qrString) {
        // The owner's Razorpay QR exactly as uploaded. It is an "any amount"
        // QR: adding am to it makes the bank decline the payment, so the
        // customer types the amount shown on the rider's screen.
        text = info.qrString;
      } else {
        params = new URLSearchParams({
          pa: info.vpa,
          pn: info.payeeName || "Hosur Basket",
          am: amount,
          cu: "INR",
          tn: `Order ${order.code}`,
        });
        text = `upi://pay?${params.toString().replace(/%40/g, "@").replace(/\+/g, "%20")}`;
      }
      imageUrl = await require("qrcode").toDataURL(text, {
        width: 520,
        margin: 1,
        color: { dark: "#0b3d1e", light: "#ffffff" },
      });
    }
    res.json({
      success: true,
      qr: {
        id: payment.id,
        kind: info.kind || "qr",
        imageUrl,
        payeeName: info.payeeName || "",
        vpa: info.kind === "upi" ? info.vpa : "",
        checkout: info.kind === "checkout" ? info.checkout : null,
        amount: payment.amount,
        // true: the customer must type the amount (the owner's Razorpay QR).
        enterAmount: Boolean(info.qrString),
        closeBy: info.closeBy,
      },
    });
  })
);

router.get(
  "/:id/upi-qr/status",
  requireRole("delivery_partner", "admin", "super_admin", "store_manager"),
  asyncHandler(async (req, res) => {
    const order = await riderOrderForQr(req);
    const { paid } = await require("../payments/payment.service").syncDoorQr(order);
    res.json({ success: true, paid, order: forViewer(req, order) });
  })
);

// The rider saw the customer's UPI success screen but the money went somewhere
// the server cannot see (the owner's bank UPI rather than Razorpay). Recorded
// as a rider-confirmed UPI payment, with who confirmed it, for the owner to
// match against the bank statement.
router.post(
  "/:id/upi-qr/confirm",
  requireRole("delivery_partner", "admin", "super_admin", "store_manager"),
  asyncHandler(async (req, res) => {
    const order = await riderOrderForQr(req);
    const paymentService = require("../payments/payment.service");
    // Razorpay may have it after all; prefer that.
    const synced = await paymentService.syncDoorQr(order);
    if (!synced.paid) {
      await paymentService.confirmDoorUpiByRider(order, { id: req.user.id, name: req.user.name, role: req.user.role });
    }
    await audit.record({
      req,
      action: "payment",
      entity: "Order",
      entityId: order._id,
      label: order.code,
      summary: synced.paid ?"UPI payment at the door confirmed by Razorpay" : "UPI payment at the door confirmed by delivery partner",
    });
    res.json({ success: true, paid: true, order: forViewer(req, order) });
  })
);

router.post(
  "/:id/deliver",
  requireRole("delivery_partner", "admin", "super_admin", "store_manager"),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw ApiError.notFound("Order not found");

    if (req.user.role === "delivery_partner" && String(order.delivery.partner) !== req.user.id) {
      throw ApiError.forbidden("This order is assigned to another partner");
    }

    // The QR scan is optional now (the delivery OTP is the proof of handover).
    // If a QR value *is* sent it still has to match this order.
    const scannedQr = String(req.body.scanned || "").trim();
    if (req.user.role === "delivery_partner" && scannedQr && scannedQr !== orderQrValue(order)) {
      throw ApiError.badRequest("That QR belongs to a different order");
    }

    await orderService.completeDelivery(order, req.body, {
      id: req.user.id, name: req.user.name, role: req.user.role,
    });
    res.json({ success: true, order });
  })
);

module.exports = router;
