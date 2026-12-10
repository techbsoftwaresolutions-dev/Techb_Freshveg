// Channel adapters. Each one is a function that takes a rendered message and
// tries to deliver it.
//
// Supported WhatsApp delivery options:
// 1. CallMeBot (100% Free Gateway for personal testing, no Meta developer account required)
// 2. Meta WhatsApp Cloud API (Official Meta API)
// 3. Twilio WhatsApp API
// 4. Clickable direct wa.me link & terminal logging

const config = require("../../config");

const stub = (name, envVar) => async (message, recipient) => {
  if (!process.env[envVar]) {
    return {
      status: "skipped",
      reason: `${name} is not configured (set ${envVar})`,
    };
  }
  return { status: "failed", error: `${name} adapter is not implemented yet` };
};

// Android notification channels the apps create (each rings at its own
// importance; a channel the app has not created would not show at all).
//   delivery_assignments_v2 — partner app (orders to deliver, new orders)
//   orders / offers         — customer app
function androidChannel(recipient, message) {
  if (recipient.role && recipient.role !== "customer") return "delivery_assignments_v2";
  return message.category === "marketing" ? "offers" : "orders";
}

// Expo push to the phone apps (Android through Firebase, iPhone through
// Apple). Returns { sent, failures }.
async function sendExpo(tokens, { title, body, data = {}, channelId = "orders" }) {
  let sent = 0;
  const failures = [];
  const messages = tokens.map((token) => ({
    to: token,
    title,
    body,
    data,
    sound: "default",
    priority: "high",
    channelId,
  }));

  for (let index = 0; index < messages.length; index += 100) {
    try {
      const response = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Accept-Encoding": "gzip, deflate",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(messages.slice(index, index + 100)),
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        failures.push(payload?.errors?.[0]?.message || `Expo Push API returned HTTP ${response.status}`);
        continue;
      }

      const tickets = Array.isArray(payload.data) ? payload.data : [payload.data];
      tickets.forEach((ticket, n) => {
        if (ticket?.status === "ok") sent += 1;
        else {
          failures.push(ticket?.message || "Expo could not deliver the push notification");
          // The app was uninstalled or its token replaced: stop sending to it.
          if (ticket?.details?.error === "DeviceNotRegistered") forgetToken(messages[index + n].to);
        }
      });
    } catch (err) {
      failures.push(err.message);
    }
  }
  return { sent, failures };
}

function forgetToken(token) {
  require("../auth/user.model")
    .updateMany({ "devices.token": token }, { $pull: { devices: { token } } })
    .catch(() => {});
}

// One person: their phone apps (Expo) and their browsers / installed website
// app (Web Push). Delivered if any of them took it.
const push = async (message, recipient) => {
  const tokens = (recipient.devices || []).filter((d) => d.token).map((d) => d.token);
  const data = {
    event: message.event,
    deeplink: message.deeplink,
    ...(message.data || {}),
  };

  const [expo, web] = await Promise.all([
    tokens.length
      ? sendExpo(tokens, { title: message.title, body: message.body, data, channelId: androidChannel(recipient, message) })
      : { sent: 0, failures: [] },
    require("../push/webPush.service")
      .notifyUser(recipient._id, {
        title: message.title,
        body: message.body,
        url: webLink(recipient, message),
        tag: message.data?.orderId ? `order-${message.data.orderId}` : `${message.event}-${Date.now()}`,
      })
      .catch(() => 0),
  ]);

  if (!tokens.length && !web) return { status: "skipped", reason: "No device registered" };
  if (expo.sent || web) return { status: "sent", ...(expo.failures.length ? { reason: expo.failures.join("; ") } : {}) };
  return { status: "failed", error: expo.failures.join("; ") || "No device accepted the push notification" };
};

// Where a tap on a browser notification opens on the website.
function webLink(recipient, message) {
  const orderId = message.data?.orderId;
  if (recipient.role === "customer" || !recipient.role) return orderId ? `/orders/${orderId}` : "/";
  return orderId ? `/orders/${orderId}` : "/orders";
}

const sms = async (message, recipient) => {
  if (!process.env.SMS_API_KEY) {
    if (!config.isProd) console.log(`[sms] → ${recipient.phone}: ${message.body}`);
    return { status: "skipped", reason: "SMS is not configured (set SMS_API_KEY)" };
  }
  return { status: "failed", error: "SMS adapter is not implemented yet" };
};

// In-app needs no provider: writing the Notification row *is* the delivery.
const inapp = async () => ({ status: "sent" });

module.exports = {
  push,
  sendExpo,
  sms,
  inapp,
  email: stub("Email", "SMTP_URL"),
  whatsapp: stub("WhatsApp", "WHATSAPP_TOKEN"),
};
