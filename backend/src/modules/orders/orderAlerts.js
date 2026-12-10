// New-order alerts that keep going until someone opens the order.
//
//   start(order)        a real new order: marked as "ringing"
//   seen(orderId)       its order page was opened in the admin, or it moved on:
//                       every open screen goes quiet
//   list()              what is still waiting (the admin bell rings for these)
//   startRepeating()    push again and again to closed browsers and phones
//
// Open admin pages ring by themselves (NotificationBell.jsx). A closed page
// runs nothing, and one push makes one sound, so the server repeats the push:
// browsers every 30 s for 30 minutes, phones every minute for 10 (a phone
// stacks them up). Off when Settings → Notifications → "keep ringing" is off.

const Order = require("./order.model");
const realtime = require("../../core/realtime");

// Nobody has started on these yet.
const WAITING = ["ORDER_PLACED", "PAYMENT_CONFIRMED", "ORDER_CONFIRMED"];
const LIST_MS = 12 * 60 * 60 * 1000;
const TICK_MS = 10 * 1000;
const BROWSER_EVERY_MS = 30 * 1000;
const BROWSER_FOR_MS = 30 * 60 * 1000;
const PHONE_EVERY_MS = 60 * 1000;
const PHONE_FOR_MS = 10 * 60 * 1000;

async function start(order) {
  const now = new Date();
  await Order.updateOne({ _id: order._id }, { $set: { alertSince: now, alertPushedAt: now, alertPhoneAt: now } });
}

async function seen(orderId) {
  const { modifiedCount } = await Order.updateOne({ _id: orderId, alertSince: { $ne: null } }, { $set: { alertSince: null } });
  if (modifiedCount) realtime.orderSeen(orderId);
  return modifiedCount > 0;
}

// Orders whose page nobody has opened yet, however old: highlighted in the
// admin's order list and counted beside "All Orders".
const UNOPENED = { alertSince: { $ne: null }, status: { $ne: "PAYMENT_PENDING" } };
const countUnopened = () => Order.countDocuments(UNOPENED);

// "Mark all as read".
async function seenAll() {
  const rows = await Order.find(UNOPENED).select("_id").lean();
  for (const { _id } of rows) await seen(_id);
  return rows.length;
}

const waiting = (sinceMs) => ({ alertSince: { $gt: new Date(Date.now() - sinceMs) }, status: { $in: WAITING } });

async function list() {
  const rows = await Order.find(waiting(LIST_MS))
    .sort({ alertSince: -1 })
    .limit(30)
    .select("code customerSnapshot.name pricing.total delivery.etaOption")
    .lean();
  return rows.map((o) => ({
    id: String(o._id),
    code: o.code,
    name: o.customerSnapshot?.name || "Customer",
    total: o.pricing?.total ?? null,
    morning: o.delivery?.etaOption === "next_morning",
  }));
}

async function keepRinging() {
  const settings = await require("../settings/settings.model").load();
  return settings.notifications?.alertSound?.continuous !== false;
}

// Takes this order's turn for one kind of push. Only one caller gets it, so
// two server processes never both send.
async function claim(id, field, everyMs, forMs) {
  const now = Date.now();
  return Order.findOneAndUpdate(
    {
      _id: id,
      status: { $in: WAITING },
      alertSince: { $gt: new Date(now - forMs) },
      [field]: { $lte: new Date(now - everyMs) },
    },
    { $set: { [field]: new Date(now) } }
  ).lean();
}

async function repeat() {
  const orders = await Order.find(waiting(BROWSER_FOR_MS)).select("_id").limit(20).lean();
  if (!orders.length || !(await keepRinging())) return 0;
  const push = require("../push/webPush.service");
  let sent = 0;
  for (const { _id } of orders) {
    const browsers = await claim(_id, "alertPushedAt", BROWSER_EVERY_MS, BROWSER_FOR_MS);
    if (browsers) sent += await push.remindBrowsers(browsers).catch(() => 0);
    const phones = await claim(_id, "alertPhoneAt", PHONE_EVERY_MS, PHONE_FOR_MS);
    if (phones) sent += await push.remindPhones(phones).catch(() => 0);
  }
  return sent;
}

let timer = null;
let busy = false;
function startRepeating() {
  if (timer) return;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await repeat();
    } catch (err) {
      console.warn("[alerts] repeat failed:", err.message);
    } finally {
      busy = false;
    }
  }, TICK_MS);
  timer.unref?.();
}

function stopRepeating() {
  clearInterval(timer);
  timer = null;
}

module.exports = { WAITING, start, seen, seenAll, countUnopened, list, repeat, startRepeating, stopRepeating };
