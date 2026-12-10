const crypto = require("crypto");

const Order = require("./order.model");
const Cart = require("../cart/cart.model");
const Store = require("../stores/store.model");
const User = require("../auth/user.model");
const Offer = require("../pricing/offer.model");
const ApiError = require("../../core/ApiError");
const { nextSequence, highestIssued } = require("../../core/sequence");
const cartService = require("../cart/cart.service");
const paymentService = require("../payments/payment.service");
const walletService = require("../wallet/wallet.service");
const loyaltyService = require("../loyalty/loyalty.service");
const referralService = require("../referrals/referral.service");
const notificationService = require("../notifications/notification.service");
const inventoryService = require("../inventory/inventory.service");
const {
  STATUSES,
  canTransition,
  allowedTransitions,
  buildTimeline,
  stockIsCommitted,
} = require("./orderStatus");

// Sequential per day, so codes stay short and sortable: ORD-250918-0007.
// The number comes from an atomic per-day counter, so two checkouts in the
// same instant can never be handed the same code (see core/sequence).
async function nextOrderCode() {
  const now = new Date();
  const day = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const prefix = `ORD-${day}-`;
  const seq = await nextSequence(`order:${day}`, { floor: await highestIssued(Order, prefix) });
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

const deliveryOtp = () => String(crypto.randomInt(1000, 10000));

function appendStatus(order, status, actor, note = "") {
  order.status = status;
  order.statusHistory.push({
    status,
    at: new Date(),
    by: actor?.id,
    byName: actor?.name || "",
    byRole: actor?.role || "system",
    note,
  });
}

// Turns a priced cart into an order. Stock is reserved here, not at
// ORDER_ACCEPTED, because the moment a customer has paid the items have to be
// theirs — a reservation that fails must fail the checkout, not the picking.
async function placeOrder({ cartId, userId, addressId, paymentMethod = "cod", slot, note, source = "app" }) {
  const cart = await Cart.findOne({ _id: cartId, customer: userId, status: "active" });
  if (!cart) throw ApiError.notFound("Cart not found");

  // An earlier online order from this cart still waiting for its payment is
  // replaced by this one — unless that payment did land, in which case this
  // cart has already been bought.
  if (cart.pendingOrder) {
    const earlier = await Order.findById(cart.pendingOrder);
    if (earlier && earlier.status === "PAYMENT_PENDING") {
      const paid = await require("../payments/payment.service").checkOnlinePayment(earlier);
      if (paid) throw ApiError.badRequest(`This cart was just paid for as order ${earlier.code}.`);
      await dropUnpaidOrder(earlier, "Replaced by a new checkout");
    }
    cart.pendingOrder = null;
  }

  const [store, customer] = await Promise.all([Store.findById(cart.store), User.findById(userId)]);
  if (!store) throw ApiError.badRequest("Store not found");
  if (!store.isOpenNow()) {
    const why =
      store.status !== "active"
        ? `the store is ${store.status}`
        : !store.settings?.acceptingOrders
          ? "\"Accepting orders\" is switched off for the store"
          : "the store is marked closed today";
    console.warn(`[order] store ${store.name || store._id} not open: ${why}`);
    throw ApiError.conflict("This store is not accepting orders right now", { reason: why });
  }

  // After the cut-off (7 pm by default) the order is still taken, then
  // delivered early next morning.
  const afterHoursInfo = require("../stores/deliveryTime").afterHours(store.settings);

  const address = customer.addresses.id(addressId) || customer.defaultAddress();
  if (!address) throw ApiError.badRequest("Add a delivery address before placing the order");

  if (store.servicePincodes.length && !store.servicePincodes.includes(address.pincode)) {
    throw ApiError.conflict(`${store.name} does not deliver to ${address.pincode}`);
  }

  // Where the admin has named the areas served inside this pincode, only
  // those areas are delivered to. The area is the one the address mentions
  // ("near Hosur Bastand"), else the one saved on it, else the location the
  // shopper set in the app. None of them, or one not served: not delivered.
  const pinAreas = (store.pincodeAreas || []).filter((r) => r.pincode === address.pincode).map((r) => r.area);
  const { findArea, addressText } = require("../../core/areaMatch");
  const chosenArea =
    (pinAreas.length && findArea(addressText(address), pinAreas)) ||
    address.area ||
    require("../../core/requestContext").current().area ||
    "";
  if (pinAreas.length && !pinAreas.includes(chosenArea)) {
    throw ApiError.conflict(
      `Sorry, we can't deliver to your location. In ${address.pincode} we deliver only to ${pinAreas.join(", ")}.`,
      { reason: "area_not_served", areas: pinAreas }
    );
  }

  const summary = await cartService.summarise(cart, { paymentMethod });

  if (!summary.items.length) throw ApiError.badRequest("Your cart is empty");
  if (summary.unavailable.length) {
    throw ApiError.conflict("Some items went out of stock", {
      items: summary.unavailable.map((i) => ({ name: i.name, available: i.available })),
    });
  }
  if (!summary.summary.meetsMinimum) {
    throw ApiError.badRequest(
      `Minimum order value is ₹${(summary.summary.minOrderValue / 100).toFixed(0)}`,
      { shortfall: summary.summary.shortfallToMinimum }
    );
  }
  // The wallet covers the whole bill: nothing is collected at the door, so
  // the order is paid by wallet, not cash on delivery.
  const paidByWallet = summary.summary.total <= 0 && summary.summary.walletApplied > 0;
  if (paidByWallet) paymentMethod = "wallet";
  if (paymentMethod === "cod") {
    if (!store.settings.codEnabled) throw ApiError.badRequest("Cash on delivery is not available at this store");
    if (summary.summary.total > store.settings.maxCodValue) {
      throw ApiError.badRequest(
        `Cash on delivery is available up to ₹${(store.settings.maxCodValue / 100).toFixed(0)}`
      );
    }
  }

  // Reserve everything before writing the order; if any line fails, release
  // what was already taken so a failed checkout leaves no stock locked up.
  const reserved = [];
  try {
    for (const line of summary.items) {
      await inventoryService.reserve(store._id, line.variant, line.quantity, {
        refType: "checkout",
        reason: "Order placement",
      });
      reserved.push(line);
    }
  } catch (err) {
    for (const line of reserved) {
      await inventoryService.release(store._id, line.variant, line.quantity, {
        refType: "checkout",
        reason: "Checkout rolled back",
      });
    }
    throw err;
  }

  const code = await nextOrderCode();

  // An OTP sign-up has no name on the account; the name typed on the delivery
  // address is who the order is for, and becomes the account's name too.
  const addressName = String(address.contactName || "").trim();
  const customerName = String(customer.name || "").trim() || addressName;
  if (!String(customer.name || "").trim() && addressName) {
    User.updateOne({ _id: customer._id }, { $set: { name: addressName } }).catch(() => {});
  }

  const order = new Order({
    code,
    customer: userId,
    customerSnapshot: { name: customerName, phone: customer.phone, email: customer.email },
    store: store._id,
    source,
    status: "ORDER_PLACED",
    items: summary.items.map((line) => ({
      variant: line.variant,
      product: line.product,
      // Snapshotted with the rest of the line: the return window and the right
      // to return at all are read off this category later, and a product moved
      // to another department must not change a past order's terms.
      category: line.category,
      name: line.name,
      variantName: line.variantName,
      sku: line.sku,
      image: line.image,
      unit: line.unit,
      packSize: line.packSize,
      weightGrams: line.weightGrams || 0,
      quantity: line.quantity,
      unitPrice: line.pricing.unitPrice,
      mrp: line.pricing.mrp,
      lineTotal: line.pricing.lineTotal,
      discount: line.pricing.discount,
      payable: line.pricing.payable,
      taxRatePct: line.pricing.taxRatePct,
      tax: line.pricing.tax,
    })),
    pricing: summary.summary,
    appliedOffers: summary.offers.applied.map((o) => ({
      offer: o.id, code: o.code, title: o.title, type: o.type, discount: o.discount,
    })),
    payment: {
      method: paymentMethod,
      // COD is owed on delivery; everything else has to clear before the store
      // starts picking.
      status: paidByWallet ? "paid" : "pending",
      amountPaid: paidByWallet ? summary.summary.walletApplied : 0,
      ...(paidByWallet ? { paidAt: new Date() } : {}),
    },
    delivery: {
      address: {
        label: address.label, contactName: address.contactName || customer.name,
        contactPhone: address.contactPhone || customer.phone,
        line1: address.line1, line2: address.line2, landmark: address.landmark,
        city: address.city, state: address.state, pincode: address.pincode,
        area: pinAreas.includes(chosenArea) ? chosenArea : "",
        location: address.location,
      },
      slot: slot || cart.deliverySlot,
      otp: deliveryOtp(),
      instructions: note || "",
      expectedBy: (afterHoursInfo || { expectedBy: require("../stores/deliveryTime").expectedBy(store.settings) }).expectedBy,
    },
    customerNote: note || "",
  });

  appendStatus(order, "ORDER_PLACED", { role: "system" }, `Placed from ${source}`);
  await order.save();

  // Charge the wallet and points promised in the summary — through the
  // ledgers, so the balances stay explainable.
  if (summary.summary.walletApplied > 0) {
    await walletService.debit(customer._id, summary.summary.walletApplied, {
      reason: "order_payment",
      note: `Paid towards order ${order.code}`,
      order: order._id,
      orderCode: order.code,
    });
  }
  if (summary.summary.loyaltyPointsUsed > 0) {
    await loyaltyService.redeem(customer._id, summary.summary.loyaltyPointsUsed, {
      order: order._id,
      orderCode: order.code,
    });
  }

  // Opens the payment attempt: a record for cash on delivery, a gateway order
  // for anything online.
  // A wallet-paid order has nothing left to collect.
  if (!paidByWallet) {
    await paymentService
      .initiate(order, { method: paymentMethod, customer })
      .catch((err) => console.warn("[order] payment initiate:", err.message));
  }

  for (const applied of summary.offers.applied) {
    await Offer.findByIdAndUpdate(applied.id, { $inc: { "limits.usedCount": 1 } });
  }

  // Paid at the door or from the wallet: the cart is used up now. Waiting for
  // an online payment: it stays as it is until that payment lands.
  if (!paidByWallet && paymentMethod !== "cod") {
    cart.pendingOrder = order._id;
  } else {
    cart.status = "converted";
    cart.convertedOrder = order._id;
  }
  await cart.save();

  // ORDER_PLACED is set directly rather than through transition(), so it needs
  // announcing here — and "we've got your order" is the one notification a
  // customer actually waits for.
  // An online payment (Razorpay / Scan QR) that has not been made yet is not
  // an order for anyone yet: the customer's "order placed" message and the
  // owner's alert go out once the payment lands (see PAYMENT_CONFIRMED in
  // transition). Cash on delivery and wallet orders are announced now.
  const awaitsOnlinePayment = !paidByWallet && paymentMethod !== "cod";
  if (!awaitsOnlinePayment) {
    await announce(order, "ORDER_PLACED");
    notifyOwnerNewOrder(order).catch(() => {});
  }


  // COD needs no payment step, so it can go straight on to confirmation.
  if (paidByWallet) {
    await transition(order, "ORDER_CONFIRMED", { role: "system" }, "Paid from wallet");
  } else if (paymentMethod === "cod") {
    await transition(order, "ORDER_CONFIRMED", { role: "system" }, "Cash on delivery");
  } else {
    await transition(order, "PAYMENT_PENDING", { role: "system" });
  }

  // Tell the customer when to expect it — after the cut-off that is early next
  // morning, with the reason; otherwise the store's Delivery time setting
  // (15 min, 30 min, 1 hour, next day or a name the admin added). Sent after
  // the confirmation so it reads as the last word. It also stamps the order,
  // so tracking shows the same promise.
  // An online order that is not paid yet is only stamped now (so its page
  // already says "tomorrow morning"); the customer hears about it once the
  // payment lands (see PAYMENT_CONFIRMED in transition) — never "confirmed"
  // for an order that was not paid.
  if (awaitsOnlinePayment) {
    if (afterHoursInfo) await stampAfterHours(order, afterHoursInfo).catch(() => {});
  } else {
    await promiseDelivery(order, store);
  }

  return order;
}

// Tells the customer when the order will arrive: early next morning when it
// came in after the cut-off, otherwise the store's Delivery time.
async function promiseDelivery(order, store) {
  try {
    const dt = require("../stores/deliveryTime");
    store = store || (await Store.findById(order.store));
    if (!store) return;
    const info = dt.afterHours(store.settings);
    if (info) await tellAfterHours(order, info);
    else await setDeliveryTime(order, dt.infoFor(store.settings).key, store.settings);
  } catch (err) {
    console.warn("[order] delivery time notice:", err.message);
  }
}

// The only way an order's status changes. Guards the move against the state
// machine, then runs whatever that particular step implies for stock, wallet
// and delivery fields.
async function transition(order, to, actor = {}, note = "") {
  if (!STATUSES[to]) throw ApiError.badRequest(`Unknown status: ${to}`);

  if (!canTransition(order.status, to)) {
    throw ApiError.conflict(
      `An order that is "${STATUSES[order.status].label}" cannot move to "${STATUSES[to].label}"`,
      { from: order.status, to, allowed: STATUSES[order.status].next }
    );
  }

  const from = order.status;
  const role = actor.role || "system";
  const permitted = allowedTransitions(order.status, role);
  if (role !== "system" && !permitted.includes(to)) {
    throw ApiError.forbidden(`A ${role} cannot move this order to ${STATUSES[to].label}`);
  }

  switch (to) {
    // "Assigned" with nobody assigned leaves an order no rider can see — it
    // sits in limbo. The only way in is through assignDeliveryPartner, which
    // records the partner first.
    case "ASSIGNED_TO_DELIVERY":
      if (!order.delivery?.partner) {
        throw ApiError.badRequest("Choose a delivery partner to assign this order to");
      }
      break;

    case "PAYMENT_CONFIRMED":
      order.payment.status = "paid";
      order.payment.paidAt = new Date();
      order.payment.amountPaid = order.pricing.total;
      break;

    case "PICKED_UP":
      order.delivery.pickedUpAt = new Date();
      break;

    case "ARRIVED":
      order.delivery.arrivedAt = new Date();
      break;

    case "DELIVERED": {
      // A declined return puts the order back to Delivered. It was delivered
      // already: cash, stock and rewards were settled then and must not be
      // settled a second time, and the delivery time stays the real one.
      if (from === "RETURN_REQUESTED") break;
      order.delivery.deliveredAt = new Date();
      if (order.payment.method === "cod") {
        order.payment.status = "paid";
        order.payment.paidAt = new Date();
        order.payment.amountPaid = order.pricing.total;
        // Records who took the cash, so it can be reconciled at shift end.
        await paymentService.collectCod(order, actor);
      }
      // Stock physically leaves the building here, clearing the reservation
      // made at checkout.
      for (const item of order.items) {
        // An item held back for a later day has not left the building yet; its
        // stock is dispatched when it is delivered (see the delayed-items route).
        if (item.deferred?.expectedOn && !item.deferred.deliveredAt) continue;
        await inventoryService.dispatch(order.store, item.variant, item.pickedQuantity ?? item.quantity, {
          refType: "order", refId: order._id, refCode: order.code, reason: "Delivered",
          actor,
        });
      }
      await creditRewards(order);
      break;
    }

    case "CANCELLED":
    case "REJECTED":
      await releaseStock(order, actor, to === "CANCELLED" ? "Order cancelled" : "Order rejected");
      order.cancellation = { reason: note, by: actor.id, byRole: role, at: new Date() };
      // Points and wallet spent on this order go back before the refund, so a
      // customer is never left out of pocket on both.
      await reverseCredits(order, actor);
      // A cancelled order gives its coupon use back, so a limited coupon is
      // not burned by orders that never happened.
      for (const applied of order.appliedOffers || []) {
        if (applied.offer) {
          await Offer.updateOne(
            { _id: applied.offer, "limits.usedCount": { $gt: 0 } },
            { $inc: { "limits.usedCount": -1 } }
          );
        }
      }
      if (order.payment.status === "paid") {
        await paymentService.refund(order, {
          reason: note || `Order ${to.toLowerCase()}`,
          actor,
        });
      }
      break;

    case "REFUNDED":
      if (order.payment.status === "paid" && order.payment.amountRefunded < order.payment.amountPaid) {
        await paymentService.refund(order, { reason: note || "Refunded", actor });
      }
      break;

    default:
      break;
  }

  appendStatus(order, to, actor, note);
  await order.save();

  // Tell the customer last, once the state change has actually stuck — a
  // notification about something that then failed to save is worse than none.
  // Back to Delivered after a declined return is not a second delivery: no
  // "your order is delivered" message (the customer sees the decline reason on
  // the order page instead).
  const returnDeclined = from === "RETURN_REQUESTED" && to === "DELIVERED";
  // Nobody hears about an online order until it is paid: no "awaiting
  // payment" message, and an unpaid one that is dropped goes quietly.
  const silent = returnDeclined || to === "PAYMENT_PENDING" || (from === "PAYMENT_PENDING" && to === "CANCELLED");
  // Paid at last: now it is a real order — "order placed" for the customer
  // and the new-order alert for the owner, as cash orders get at checkout.
  if (from === "PAYMENT_PENDING" && to === "PAYMENT_CONFIRMED") {
    // The cart it was placed from is used up now.
    await Cart.updateMany(
      { pendingOrder: order._id, status: "active" },
      { status: "converted", convertedOrder: order._id, pendingOrder: null }
    );
    await announce(order, "ORDER_PLACED");
    // The delivery promise ("tomorrow morning at 7 am" after the cut-off)
    // is worked out now that it is a real order, so the owner's alert below
    // already carries it.
    await promiseDelivery(order);
    notifyOwnerNewOrder(order).catch(() => {});
  }
  if (!silent) await announce(order, to, ["CANCELLED", "REJECTED"].includes(to) ? note : "");
  if (to === "ASSIGNED_TO_DELIVERY" && order.delivery?.partner) {
    await announceDeliveryPartner(order);
  }

  // Send owner-specific WhatsApp alert on key status changes
  if (!silent) notifyOwnerStatusUpdate(order, to).catch(() => {});

  // A rider was already chosen while the store was preparing this order, so
  // hand it over the moment it is ready instead of waiting for a second click.
  if (to === "READY_FOR_PICKUP" && from !== "ASSIGNED_TO_DELIVERY" && order.delivery?.partner) {
    return transition(order, "ASSIGNED_TO_DELIVERY", { role: "system" }, `Assigned to ${order.delivery.partnerName}`);
  }

  return order;
}

// Every status change the customer should hear about goes out through the
// notification engine, which owns the copy and the channel rules. The event
// name is the status itself, so adding a stage to the state machine and adding
// a template for it is all it takes.
// "Tomato 1 kg × 2, Onion 500 g × 1 and 3 more" — what the customer ordered, for
// messages that go outside the app (WhatsApp) where there is no order screen.
function itemSummary(order, max = 6) {
  const lines = (order.items || []).map((i) => `${i.name}${i.variantName ? ` ${i.variantName}` : ""} × ${i.quantity}`);
  return lines.length > max ? `${lines.slice(0, max).join(", ")} and ${lines.length - max} more` : lines.join(", ");
}

/**
 * Drops an online order that was never paid: cancelled quietly (stock, wallet
 * and coupon go back), and its cart is left with the customer, items intact.
 */
async function dropUnpaidOrder(order, note = "Payment not received") {
  if (order.status !== "PAYMENT_PENDING") return order;
  const Payment = require("../payments/payment.model");
  await Payment.updateMany({ order: order._id, status: { $in: ["created", "pending"] } }, { status: "cancelled" });
  await transition(order, "CANCELLED", { role: "system" }, note);

  // The cart it came from: still active (normal case) just loses the link;
  // one already marked used (orders placed before this change) comes back.
  await Cart.updateMany({ pendingOrder: order._id }, { pendingOrder: null });
  // Only a recent one: an old order's items turning up in a cart days later
  // would just be confusing.
  const recent = order.placedAt && Date.now() - new Date(order.placedAt).getTime() < 3 * 60 * 60 * 1000;
  const old = recent ? await Cart.findOne({ convertedOrder: order._id, status: "converted" }) : null;
  if (old) {
    const actives = await Cart.find({ customer: order.customer, store: old.store, status: "active" });
    const withItems = actives.find((c) => c.items.length);
    if (!withItems) {
      if (actives.length) await Cart.deleteMany({ _id: { $in: actives.map((c) => c._id) } });
      old.status = "active";
      old.convertedOrder = undefined;
      old.walletRequested = 0;
      old.lastActivityAt = new Date();
      await old.save();
    } else {
      for (const item of old.items) {
        if (!withItems.items.some((i) => String(i.variant) === String(item.variant))) {
          withItems.items.push({ variant: item.variant, product: item.product, quantity: item.quantity });
        }
      }
      await withItems.save();
    }
  }
  return order;
}

async function announce(order, status, reason = "") {
  await notificationService.notify(order.customer, status, {
    reason,
    code: order.code,
    items: itemSummary(order),
    orderId: order._id.toString(),
    total: `₹${((order.pricing.total || 0) / 100).toFixed(0)}`,
    itemCount: order.items.length,
    partner: order.delivery.partnerName || "Our delivery partner",
    otp: order.delivery.otp || "",
    eta: order.delivery.expectedBy
      ? new Date(order.delivery.expectedBy).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "shortly",
  });
}

async function announceDeliveryPartner(order) {
  const orderId = order._id.toString();
  await notificationService.notify(
    order.delivery.partner,
    "ASSIGNED_TO_DELIVERY",
    { code: order.code, orderId },
    {
      audience: "delivery_partner",
      data: { orderId },
    }
  );
}

// The owner's WhatsApp number, or null while WhatsApp is not set up.
async function ownerWhatsApp() {
  let settings = null;
  const mongoose = require("mongoose");
  if (mongoose.connection.readyState === 1) {
    try {
      const Settings = require("../settings/settings.model");
      settings = await Settings.load();
    } catch {
      // In dev/demo or if settings not yet seeded
    }
  }

  const callmebotKey = process.env.CALLMEBOT_API_KEY || "";
  const isWhatsAppOn =
    settings?.notifications?.channels?.whatsapp ||
    process.env.WHATSAPP_DRY_RUN === "true" ||
    (callmebotKey.trim() !== "" && !callmebotKey.includes("←") && !callmebotKey.includes("paste"));
  if (!isWhatsAppOn) return null;
  return settings?.notifications?.ownerWhatsApp || process.env.OWNER_WHATSAPP_NUMBER || "+919003597158";
}

// "7:00 am" in India time.
const istClock = (date) =>
  new Date(date).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toLowerCase();

// The morning reminder to the owner: the after-hours orders that go out in
// the coming morning run, so packing can start on time.
async function notifyOwnerMorningRun(orders) {
  if (!orders.length) return;
  try {
    const ownerPhone = await ownerWhatsApp();
    if (!ownerPhone) return;
    const channels = require("../notifications/channels");
    const by = istClock(orders[0].delivery.expectedBy);
    const lines = orders
      .slice(0, 15)
      .map((o) => `• #${o.code} · ${o.customerSnapshot?.name || "Customer"} · ₹${((o.pricing?.total || 0) / 100).toFixed(0)}${o.payment?.method === "cod" ? " (COD)" : ""}`)
      .join("\n");
    await channels.whatsapp(
      {
        event: "OWNER_MORNING_RUN",
        title: `🌅 FreshVeg - ${orders.length} morning deliver${orders.length === 1 ? "y" : "ies"} due by ${by}`,
        body: `Orders placed after last night's cut-off — please pack and dispatch:\n${lines}${orders.length > 15 ? `\n…and ${orders.length - 15} more` : ""}\n\n🔗 Admin Link: http://localhost:5180/orders`,
      },
      { phone: ownerPhone }
    );
  } catch (err) {
    console.warn("[order] notifyOwnerMorningRun error:", err.message);
  }
}

// Sends owner-tailored WhatsApp notifications on key order lifecycle stages
async function notifyOwnerStatusUpdate(order, status) {
  try {
    const channels = require("../notifications/channels");
    const ownerPhone = await ownerWhatsApp();
    if (!ownerPhone) return;
    const isCOD = order.payment?.method === "cod";
    const totalFormatted = `₹${((order.pricing?.total || 0) / 100).toFixed(0)}`;
    const customerName = order.customerSnapshot?.name || "Customer";
    const customerPhone = order.customerSnapshot?.phone || "";
    const partnerName = order.delivery?.partnerName || "Assigned Partner";
    const partnerPhone = order.delivery?.partnerPhone || "";

    const addr = order.delivery?.address;
    const addressStr = addr
      ? [addr.line1, addr.line2, addr.city, addr.pincode].filter(Boolean).join(", ")
      : "Store pickup";

    let title = "";
    let body = "";
    const event = `OWNER_${status}`;

    // Estimated delivery time in minutes
    let minsToDeliver = 30;
    if (order.delivery?.expectedBy) {
      const diffMs = new Date(order.delivery.expectedBy).getTime() - Date.now();
      minsToDeliver = Math.max(5, Math.round(diffMs / 60000));
    }

    // Owner only receives concise, essential business notifications to avoid message rush:
    // 1. New Order Confirmed (items, payment mode, payment amount, ETA in mins, delivered status: NO)
    // 2. Order Delivered (payment collected, delivered status: YES)
    switch (status) {
      case "ORDER_PLACED":
      case "ORDER_CONFIRMED": {
        const paymentModeText = isCOD
          ? `⚠️ Cash on Delivery (COD) - Collect ${totalFormatted}`
          : `✅ Online Payment (PAID)`;

        const itemsSummary = (order.items || [])
          .map((item) => `• ${item.name} (${item.quantity} ${item.unit || "unit"}) - ₹${((item.payable || item.lineTotal) / 100).toFixed(0)}`)
          .join("\n");

        title = `🚨 FreshVeg - New Order #${order.code}`;
        body = 
`🛒 Ordered Products:
${itemsSummary || "• Order items"}

💰 Payment Amount: ${totalFormatted}
💳 Payment Mode: ${paymentModeText}
${order.delivery?.etaOption === "next_morning" && order.delivery?.expectedBy
  ? `🌅 Deliver: Morning run, by ${istClock(order.delivery.expectedBy)} (placed after cut-off)`
  : `⏱️ To Deliver In: ~${minsToDeliver} mins`}
📦 Status: ⏳ NOT DELIVERED (Pending)

👤 Customer: ${customerName} (📞 ${customerPhone})
📍 Address: ${addressStr}

🔗 Admin Link: http://localhost:5180/orders`;
        break;
      }

      case "DELIVERED": {
        const paymentModeText = isCOD
          ? `✅ Cash Collected (${totalFormatted})`
          : `✅ Paid Online (${totalFormatted})`;

        title = `✅ FreshVeg - Order #${order.code} Delivered`;
        body = 
`📦 Status: ✅ DELIVERED
💰 Payment Amount: ${totalFormatted}
💳 Payment Mode: ${paymentModeText}
👤 Customer: ${customerName} (📞 ${customerPhone})`;
        break;
      }

      default:
        // Skip intermediate updates (OUT_FOR_DELIVERY, ARRIVED) for owner to avoid rush
        return;
    }

    await channels.whatsapp({ event, title, body }, { phone: ownerPhone });
  } catch (err) {
    console.warn("[order] notifyOwnerStatusUpdate error:", err.message);
  }
}

// Backwards compatibility alias
const notifyOwnerNewOrder = (order) => {
  // Alerts the admin's browser even when the page is closed or the laptop is locked.
  require("../push/webPush.service").notifyNewOrder(order).catch(() => {});
  return notifyOwnerStatusUpdate(order, "ORDER_CONFIRMED");
};

// Told to the customer when some items of an order will come on a later day,
// and again when they arrive. The templates are created on first use, so a
// shop whose notification templates were seeded before this existed still
// sends them (an admin can reword them afterwards like any other).
const NotificationTemplate = require("../notifications/notificationTemplate.model");
const deferredTemplates = require("../../seed/notificationTemplates").filter((tpl) =>
  ["ITEMS_DELAYED", "DELAYED_ITEMS_DELIVERED", "DELIVERY_TIME_SET", "AFTER_HOURS_ORDER", "MORNING_DELIVERY_REMINDER"].includes(tpl.event)
);

const shortDate = (date) =>
  new Date(date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

async function announceDeferred(order, event, items) {
  const tpl = deferredTemplates.find((t) => t.event === event);
  if (tpl) {
    await NotificationTemplate.updateOne(
      { event, audience: "customer" },
      { $setOnInsert: { ...tpl, audience: "customer", enabled: true, isSystem: true } },
      { upsert: true }
    ).catch(() => {});
  }
  const names = items.map((i) => `${i.name}${i.variantName ? ` (${i.variantName})` : ""}`);
  const first = items[0];
  await notificationService.notify(order.customer, event, {
    code: order.code,
    orderId: order._id.toString(),
    items: names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", "),
    count: items.length,
    date: first?.deferred?.expectedOn ? shortDate(first.deferred.expectedOn) : "",
    reason: first?.deferred?.reason ? `${first.deferred.reason}. ` : "",
  });
}

// Creates the notification template on first use. Once WhatsApp is configured
// it is also added to that template's channels (admins can still switch it off
// by removing it from the template afterwards — it is only added while the
// template does not list it and WhatsApp credentials are present).
async function ensureTemplate(event) {
  const tpl = deferredTemplates.find((t) => t.event === event);
  if (!tpl) return;
  await NotificationTemplate.updateOne(
    { event, audience: "customer" },
    { $setOnInsert: { ...tpl, audience: "customer", enabled: true, isSystem: true } },
    { upsert: true }
  ).catch(() => {});
  if ((process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) || process.env.WHATSAPP_DRY_RUN === "true") {
    await NotificationTemplate.updateOne(
      { event, audience: "customer", whatsappOffered: { $ne: true } },
      { $addToSet: { channels: "whatsapp" }, $set: { whatsappOffered: true } }
    ).catch(() => {});
  }
}

// An order placed after the cut-off: confirmed now, delivered early next
// morning, and the customer is told why.
async function stampAfterHours(order, info) {
  order.delivery.expectedBy = info.expectedBy;
  order.delivery.etaOption = "next_morning";
  order.delivery.etaLabel = info.label;
  order.delivery.etaReason = info.reason;
  order.delivery.etaSetAt = new Date();
  await order.save();
}

async function tellAfterHours(order, info) {
  await stampAfterHours(order, info);
  await ensureTemplate("AFTER_HOURS_ORDER");
  await notificationService.notify(order.customer, "AFTER_HOURS_ORDER", {
    code: order.code,
    orderItems: itemSummary(order),
    orderId: order._id.toString(),
    when: info.when,
    reason: info.reason,
  });
}

// The morning after: an hour before the morning run, every after-hours order
// that has not left yet gets a "good morning, it's being packed, arriving by
// 7:00 am" (push, SMS, in-app — which the website shows too), and the owner
// gets one WhatsApp listing that morning's orders. Each order is reminded once.
const MORNING_REMINDER_LEAD_MIN = 60;
const BEFORE_DISPATCH = [
  "ORDER_PLACED", "PAYMENT_CONFIRMED", "ORDER_CONFIRMED", "ORDER_ACCEPTED",
  "PICKING", "PACKING", "READY_FOR_PICKUP", "ASSIGNED_TO_DELIVERY",
];

// The after-hours orders due in the coming (or current) morning run.
function morningRunFilter(now = new Date()) {
  return {
    "delivery.etaOption": "next_morning",
    status: { $in: BEFORE_DISPATCH },
    "delivery.expectedBy": {
      $gte: new Date(now.getTime() - 3 * 3600000),
      $lte: new Date(now.getTime() + MORNING_REMINDER_LEAD_MIN * 60000),
    },
  };
}

async function morningReminders(now = new Date()) {
  const due = await Order.find({ ...morningRunFilter(now), "delivery.morningReminderAt": null })
    .sort({ "delivery.expectedBy": 1 })
    .limit(200);
  if (!due.length) return { reminded: 0 };

  await ensureTemplate("MORNING_DELIVERY_REMINDER");
  const sent = [];
  for (const order of due) {
    // Claimed first, so two sweeps can never remind the same order twice.
    const claim = await Order.updateOne(
      { _id: order._id, "delivery.morningReminderAt": null },
      { $set: { "delivery.morningReminderAt": now } }
    );
    if (!claim.modifiedCount) continue;
    await notificationService.notify(order.customer, "MORNING_DELIVERY_REMINDER", {
      code: order.code,
      orderId: order._id.toString(),
      items: itemSummary(order),
      time: istClock(order.delivery.expectedBy),
    });
    sent.push(order);
  }

  const byStore = new Map();
  for (const order of sent) {
    const key = String(order.store);
    byStore.set(key, [...(byStore.get(key) || []), order]);
  }
  for (const orders of byStore.values()) await notifyOwnerMorningRun(orders);

  return { reminded: sent.length };
}

// Tells the customer when to expect the order and records it as the order's
// expected delivery time (the tracking screen and "on time" report read it).
// `settings` is the store's: its standard choices plus any it added itself.
async function setDeliveryTime(order, optionKey, settings) {
  const dt = require("../stores/deliveryTime");
  const choice = dt.optionsFor(settings).find((o) => o.key === optionKey);
  if (!choice) throw new Error("Unknown delivery time");
  const expectedBy = dt.expectedByOption(choice);
  let when = choice.text;
  if (choice.key === "next_day") {
    when = `tomorrow, ${expectedBy.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}`;
  }
  order.delivery.expectedBy = expectedBy;
  order.delivery.etaOption = choice.key;
  order.delivery.etaLabel = choice.label;
  order.delivery.etaReason = "";
  order.delivery.etaSetAt = new Date();
  await order.save();

  await ensureTemplate("DELIVERY_TIME_SET");
  await notificationService.notify(order.customer, "DELIVERY_TIME_SET", {
    code: order.code,
    items: itemSummary(order),
    orderId: order._id.toString(),
    when,
  });
  return { expectedBy, label: choice.label, when };
}

// Returns wallet money and loyalty points that were put against an order when
// it is cancelled before delivery.
async function reverseCredits(order, actor) {
  const { walletApplied, loyaltyPointsUsed } = order.pricing || {};

  if (walletApplied > 0) {
    await walletService.credit(order.customer, walletApplied, {
      reason: "refund",
      note: `Wallet returned from cancelled order ${order.code}`,
      order: order._id,
      orderCode: order.code,
      actor,
    });
  }

  if (loyaltyPointsUsed > 0) {
    await loyaltyService.reverse(order.customer, loyaltyPointsUsed, {
      order: order._id,
      orderCode: order.code,
    });
  }
}

// Undoes the checkout reservation, or puts dispatched stock back if the order
// had already gone out.
async function releaseStock(order, actor, reason) {
  const dispatched = stockIsCommitted(order.status) && order.reachedAt("DELIVERED");

  for (const item of order.items) {
    const quantity = item.pickedQuantity ?? item.quantity;
    if (dispatched) {
      await inventoryService.receive(order.store, item.variant, quantity, {
        refType: "order", refId: order._id, refCode: order.code, reason, actor,
      });
    } else {
      await inventoryService.release(order.store, item.variant, quantity, {
        refType: "order", refId: order._id, refCode: order.code, reason, actor,
      });
    }
  }
}

// Loyalty points and any cashback the offers promised, credited on delivery
// rather than at checkout so a cancelled order does not pay out.
//
// Both go through their ledgers rather than $inc-ing the user directly, so the
// balance a customer sees can always be explained line by line.
async function creditRewards(order) {
  const earned = await loyaltyService.earn(order.customer, order.pricing.total, {
    order: order._id,
    orderCode: order.code,
  });

  const cashback = order.pricing.cashbackEarned || 0;
  if (cashback > 0) {
    await walletService.credit(order.customer, cashback, {
      reason: "cashback",
      note: `Cashback on order ${order.code}`,
      order: order._id,
      orderCode: order.code,
    });
  }

  // A first delivered order is what makes a referral real — until then the
  // referrer could invite themselves and collect.
  await referralService.settleForOrder(order).catch(() => {});

  return { points: earned.points, cashback };
}

async function assignDeliveryPartner(order, partnerId, actor) {
  const partner = await User.findOne({ _id: partnerId, role: "delivery_partner" });
  if (!partner) throw ApiError.badRequest("That delivery partner does not exist");
  if (partner.status !== "active") throw ApiError.badRequest("That delivery partner is not active");

  order.delivery.partner = partner._id;
  order.delivery.partnerName = partner.name;
  order.delivery.partnerPhone = partner.phone;
  order.delivery.assignedAt = new Date();

  if (canTransition(order.status, "ASSIGNED_TO_DELIVERY")) {
    return transition(order, "ASSIGNED_TO_DELIVERY", actor, `Assigned to ${partner.name}`);
  }
  await order.save();
  await announceDeliveryPartner(order);
  return order;
}

// Delivery completion with proof. The OTP is the customer's, so a partner
// cannot close an order they never handed over.
async function completeDelivery(order, { otp, photo, signature, location }, actor) {
  if (order.delivery.otp && String(otp) !== order.delivery.otp) {
    throw ApiError.badRequest("That delivery OTP is incorrect");
  }

  order.delivery.otpVerifiedAt = new Date();
  if (photo) order.delivery.proofPhoto = photo;
  if (signature) order.delivery.signature = signature;
  if (location?.length === 2) {
    order.delivery.deliveredLocation = { type: "Point", coordinates: location };
  }

  return transition(order, "DELIVERED", actor, "Delivered with OTP verification");
}

// What the customer's tracking screen renders.
function trackingView(order) {
  return {
    delayedItems: (order.items || [])
      .filter((item) => item.deferred?.expectedOn)
      .map((item) => ({
        id: item.id,
        name: item.name,
        variantName: item.variantName,
        expectedOn: item.deferred.expectedOn,
        deliveredAt: item.deferred.deliveredAt || null,
        reason: item.deferred.reason || "",
      })),
    code: order.code,
    status: order.status,
    statusLabel: STATUSES[order.status].customerLabel,
    // Why the store cancelled / rejected it, as written on the order page.
    cancelReason: ["CANCELLED", "REJECTED"].includes(order.status) ? order.cancellation?.reason || "" : "",
    isOpen: order.isOpen,
    timeline: buildTimeline(order.status, order.statusHistory),
    expectedBy: order.delivery.expectedBy,
    etaOption: order.delivery.etaOption || "",
    etaLabel: order.delivery.etaLabel || "",
    etaSetAt: order.delivery.etaSetAt || null,
    etaReason: order.delivery.etaReason || "",
    partner: order.delivery.partner
      ? { name: order.delivery.partnerName, phone: order.delivery.partnerPhone }
      : null,
    otp: ["OUT_FOR_DELIVERY", "ARRIVED", "PICKED_UP"].includes(order.status) ? order.delivery.otp : null,
    deliveredAt: order.delivery.deliveredAt,
  };
}

module.exports = {
  dropUnpaidOrder,
  announceDeferred,
  setDeliveryTime,
  placeOrder,
  transition,
  assignDeliveryPartner,
  completeDelivery,
  trackingView,
  nextOrderCode,
  creditRewards,
  notifyOwnerStatusUpdate,
  morningReminders,
  morningRunFilter,
  MORNING_REMINDER_LEAD_MIN,
};
