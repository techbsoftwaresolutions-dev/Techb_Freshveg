const webpush = require("web-push");
const PushSubscription = require("./pushSubscription.model");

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

// Sends to every subscribed staff device; a device the push service says is gone
// (404/410) is forgotten. shortcut: goes to all subscribers, not filtered by store or
// later permission changes; revisit if staff are split by branch.
async function notifyStaff({ title, body, url = "/orders", tag }) {
  if (!setup()) return;
  const payload = JSON.stringify({ title, body, url, tag });
  const subs = await PushSubscription.find({}).lean();
  await Promise.all(
    subs.map((sub) =>
      webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: 3600, urgency: "high" }).catch((err) => {
        if (err.statusCode === 404 || err.statusCode === 410) return PushSubscription.deleteOne({ _id: sub._id });
        console.warn("[push] send failed:", err.statusCode || err.message);
        return null;
      })
    )
  );
}

function notifyNewOrder(order) {
  const total = order.pricing?.total;
  return notifyStaff({
    title: `New order ${order.code}`,
    body: `${order.customerSnapshot?.name || "Customer"}${total != null ? ` · ₹${total}` : ""}`,
    url: `/orders/${order.id || order._id}`,
    tag: `order-${order.code}`,
  });
}

module.exports = { enabled, publicKey, notifyStaff, notifyNewOrder };
