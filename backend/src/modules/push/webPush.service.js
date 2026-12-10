const webpush = require("web-push");
const PushSubscription = require("./pushSubscription.model");

// Browser push (Web Push): reaches a browser or an installed website/admin
// app even when its page is closed or the phone is locked.
//
// Off (silently) until VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are set, so a missing
// key can never break placing an order.
const publicKey = () => process.env.VAPID_PUBLIC_KEY || "";
const enabled = () => Boolean(publicKey() && process.env.VAPID_PRIVATE_KEY);

let configured = false;
function setup() {
  if (!enabled()) return false;
  if (!configured) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://hosurbasket.com", publicKey(), process.env.VAPID_PRIVATE_KEY);
    configured = true;
  }
  return true;
}

// Sends one payload to these subscriptions; a device the push service says is
// gone (404/410) is forgotten. Resolves to how many accepted it.
async function sendTo(subs, payload, { ttl = 3600 } = {}) {
  if (!subs.length || !setup()) return 0;
  const body = JSON.stringify(payload);
  const results = await Promise.all(
    subs.map((sub) =>
      webpush
        .sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, body, { TTL: ttl, urgency: "high" })
        .then(() => 1)
        .catch((err) => {
          if (err.statusCode === 404 || err.statusCode === 410) {
            console.warn("[push] device gone, forgotten:", err.statusCode);
            PushSubscription.deleteOne({ _id: sub._id }).catch(() => {});
          }
          else console.warn("[push] send failed:", err.statusCode || err.message);
          return 0;
        })
    )
  );
  return results.reduce((a, b) => a + b, 0);
}

// Every admin-panel browser that turned alerts on. shortcut: not filtered by
// store; revisit if staff are split by branch.
async function notifyStaff({ title, body, url = "/orders", tag, ttl }) {
  if (!enabled()) return 0;
  const subs = await PushSubscription.find({ audience: { $ne: "customer" }, off: { $ne: true } }).lean();
  return sendTo(subs, { title, body, url, tag, alert: true }, { ttl });
}

// One person's browsers (customer website, or a staff member's admin panel).
async function notifyUser(userId, { title, body, url = "/", tag }) {
  if (!enabled() || !userId) return 0;
  const subs = await PushSubscription.find({ user: userId, off: { $ne: true } }).lean();
  return sendTo(subs, { title, body, url, tag });
}

// Phones with the partner app, for every active staff member and delivery
// partner — one person often does admin, packing and delivery, so they all
// hear about a new order. Needs the partner app built with Firebase
// (google-services.json); without it Android phones register no token.
async function notifyStaffPhones({ title, body, data }) {
  const User = require("../auth/user.model");
  const { STAFF_ROLES } = require("../auth/roles");
  const { sendExpo } = require("../notifications/channels");
  const people = await User.find({
    role: { $in: [...STAFF_ROLES, "delivery_partner"] },
    status: "active",
    "devices.0": { $exists: true },
  })
    .select("devices")
    .lean();
  const tokens = [...new Set(people.flatMap((p) => (p.devices || []).map((d) => d.token).filter(Boolean)))];
  if (!tokens.length) return 0;
  const { sent, failures } = await sendExpo(tokens, { title, body, data, channelId: "delivery_assignments_v2" });
  if (failures.length) console.warn("[push] new-order phone alert:", failures.slice(0, 3).join("; "));
  return sent;
}

function newOrderMessage(order) {
  const total = order.pricing?.total;
  const orderId = String(order.id || order._id);
  const title = `🛒 New order ${order.code}`;
  const body = `${order.customerSnapshot?.name || "Customer"}${total != null ? ` · ₹${(total / 100).toFixed(0)}` : ""}${
    order.payment?.method === "cod" ? " · Cash on delivery" : ""
  } — tap to open`;
  return {
    web: { title, body, url: `/orders/${orderId}`, tag: `order-${order.code}` },
    phone: { title, body, data: { event: "NEW_ORDER", orderId, code: order.code } },
  };
}

// The order is still waiting: ring again (orderAlerts.js). Short-lived, so a
// device that was offline does not get a pile of them when it comes back.
const remindBrowsers = (order) => notifyStaff({ ...newOrderMessage(order).web, ttl: 30 });
const remindPhones = (order) => notifyStaffPhones(newOrderMessage(order).phone);

function notifyNewOrder(order) {
  const { web, phone } = newOrderMessage(order);
  return Promise.all([
    notifyStaff(web).catch(() => 0),
    notifyStaffPhones(phone).catch((err) => {
      console.warn("[push] new-order phone alert failed:", err.message);
      return 0;
    }),
  ]);
}

module.exports = { enabled, publicKey, notifyStaff, notifyUser, notifyNewOrder, remindBrowsers, remindPhones };
