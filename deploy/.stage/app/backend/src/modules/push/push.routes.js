const express = require("express");
const asyncHandler = require("../../core/asyncHandler");
const ApiError = require("../../core/ApiError");
const { requireAuth, requirePermission, requireRole } = require("../../middleware/auth");
const { STAFF_ROLES } = require("../auth/roles");
const PushSubscription = require("./pushSubscription.model");
const webPush = require("./webPush.service");

const router = express.Router();
// Riders hold orders.view too, but their app is the delivery app, not the admin.
router.use(requireAuth, requireRole(...STAFF_ROLES), requirePermission("orders.view"));

// The public key the browser needs to subscribe (null while Web Push is not set up).
router.get("/key", (_req, res) => res.json({ success: true, publicKey: webPush.enabled() ? webPush.publicKey() : null }));

router.post(
  "/subscribe",
  asyncHandler(async (req, res) => {
    const { endpoint, keys } = req.body || {};
    if (typeof endpoint !== "string" || !/^https:\/\//.test(endpoint) || typeof keys?.p256dh !== "string" || typeof keys?.auth !== "string") {
      throw ApiError.badRequest("A valid push subscription is required");
    }
    // Same device, new sign-in: the row moves to the current user.
    await PushSubscription.updateOne(
      { endpoint },
      { $set: { user: req.user.id, keys: { p256dh: keys.p256dh, auth: keys.auth }, userAgent: String(req.headers["user-agent"] || "").slice(0, 200) } },
      { upsert: true }
    );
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
