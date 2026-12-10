const express = require("express");
const asyncHandler = require("../../core/asyncHandler");
const ApiError = require("../../core/ApiError");
const { requireAuth } = require("../../middleware/auth");
const { STAFF_ROLES } = require("../auth/roles");
const PushSubscription = require("./pushSubscription.model");
const webPush = require("./webPush.service");

// Browser notifications, for anyone signed in:
//   customers on the website      → order updates and offers
//   staff / partners on the admin → new-order alerts (needs orders.view)
const router = express.Router();
router.use(requireAuth);

function audienceOf(user) {
  if (user.role === "customer") return "customer";
  const staff = STAFF_ROLES.includes(user.role) || user.role === "delivery_partner";
  if (staff && (user.permissions || []).includes("orders.view")) return "staff";
  throw ApiError.forbidden("This account cannot receive alerts");
}

// The public key the browser needs to subscribe (null while Web Push is not set up).
router.get("/key", (_req, res) => res.json({ success: true, publicKey: webPush.enabled() ? webPush.publicKey() : null }));

router.post(
  "/subscribe",
  asyncHandler(async (req, res) => {
    const audience = audienceOf(req.user);
    // resync: the device re-registering itself on a page load, not someone turning alerts on.
    const { endpoint, keys, resync } = req.body || {};
    if (typeof endpoint !== "string" || !/^https:\/\//.test(endpoint) || typeof keys?.p256dh !== "string" || typeof keys?.auth !== "string") {
      throw ApiError.badRequest("A valid push subscription is required");
    }
    if (resync && (await PushSubscription.exists({ endpoint, user: req.user.id, off: true }))) {
      return res.json({ success: true, off: true });
    }
    // Same device, new sign-in: the row moves to the current user.
    await PushSubscription.updateOne(
      { endpoint },
      {
        $set: {
          user: req.user.id,
          audience,
          off: false,
          keys: { p256dh: keys.p256dh, auth: keys.auth },
          userAgent: String(req.headers["user-agent"] || "").slice(0, 200),
        },
      },
      { upsert: true }
    );
    res.json({ success: true });
  })
);

// "Send me a test": lets someone check alerts reach this device.
router.post(
  "/test",
  asyncHandler(async (req, res) => {
    const sent = await webPush.notifyUser(req.user.id, {
      title: "Hosur Basket alerts are on ✅",
      body: "You will get a notification like this even when the page is closed.",
      url: req.user.role === "customer" ? "/" : "/orders",
      tag: `test-${Date.now()}`,
    });
    res.json({ success: true, sent });
  })
);

// "Browser · Windows" from a user agent, so people can tell their devices apart.
function deviceName(ua = "") {
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet"
    : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android phone"
    : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "device";
  return `${browser} on ${os}`;
}

// Your own devices with alerts on (Settings → Notifications lists them).
router.get(
  "/devices",
  asyncHandler(async (req, res) => {
    const rows = await PushSubscription.find({ user: req.user.id, off: { $ne: true } }).sort({ updatedAt: -1 }).lean();
    res.json({
      success: true,
      devices: rows.map((r) => ({
        id: String(r._id),
        name: deviceName(r.userAgent),
        endpoint: r.endpoint,
        since: r.createdAt,
        lastSeen: r.updatedAt,
      })),
    });
  })
);

// Turn alerts off for one of your devices — e.g. an old phone you no longer use.
router.delete(
  "/devices/:id",
  asyncHandler(async (req, res) => {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) throw ApiError.badRequest("Unknown device");
    // Kept, marked off: that device re-registers itself on its next visit and is told so then.
    const { matchedCount } = await PushSubscription.updateOne({ _id: req.params.id, user: req.user.id }, { $set: { off: true } });
    if (!matchedCount) throw ApiError.notFound("That device has no alerts on");
    res.json({ success: true });
  })
);

router.post(
  "/unsubscribe",
  asyncHandler(async (req, res) => {
    // Only your own device's row.
    await PushSubscription.deleteOne({ endpoint: String(req.body?.endpoint || ""), user: req.user.id });
    res.json({ success: true });
  })
);

module.exports = router;
