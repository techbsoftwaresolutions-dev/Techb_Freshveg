const express = require("express");

const router = express.Router();

// The till's remembered product list (pos:*) is dropped when stock, prices or sales change.
// (Storefront caches are cleared by invalidateOnWrite just below.)
const cache = require("../core/cache");
router.use(["/catalog", "/inventory", "/pos", "/orders", "/returns"], (req, res, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    res.on("finish", () => {
      if (res.statusCode < 400) cache.del("pos:*");
    });
  }
  next();
});
// Any write that changes what shoppers see clears the storefront cache.
router.use(require("../core/storefrontCache").invalidateOnWrite);

// --- Identity -------------------------------------------------------------
router.use("/auth", require("../modules/auth/auth.routes"));

// --- Storefront (public reads; a token only adds personalisation) ----------
router.use("/storefront", require("../modules/catalog/storefront.routes"));
router.use("/banners", require("../modules/marketing/banner.routes"));
router.use("/settings", require("../modules/settings/settings.routes"));

// --- Shopping -------------------------------------------------------------
router.use("/cart", require("../modules/cart/cart.routes"));
router.use("/wishlist", require("../modules/wishlist/wishlist.routes"));
router.use("/stock-alerts", require("../modules/stockAlerts/stockAlert.routes"));
router.use("/orders", require("../modules/orders/order.routes"));
router.use("/bills", require("../modules/orders/bill.routes"));
router.use("/returns", require("../modules/orders/return.routes"));
router.use("/payments", require("../modules/payments/payment.routes"));
router.use("/wallet", require("../modules/wallet/wallet.routes"));
router.use("/reviews", require("../modules/reviews/review.routes"));
router.use("/referrals", require("../modules/referrals/referral.routes"));
router.use("/notifications", require("../modules/notifications/notification.routes"));
router.use("/push", require("../modules/push/push.routes"));
router.use("/support", require("../modules/support/support.routes"));

// --- Operations -----------------------------------------------------------
router.use("/catalog", require("../modules/catalog/catalog.routes"));
router.use("/inventory", require("../modules/inventory/inventory.routes"));
router.use("/stores", require("../modules/stores/store.routes"));
router.use("/delivery", require("../modules/delivery/delivery.routes"));
router.use("/customers", require("../modules/customers/customer.routes"));
router.use("/staff", require("../modules/staff/staff.routes"));
router.use("/marketing/offers", require("../modules/pricing/offer.routes"));
router.use("/pos", require("../modules/pos/pos.routes"));
router.use("/blog", require("../modules/blog/blog.routes"));
router.use("/maintenance", require("../modules/maintenance/maintenance.routes"));

// --- Oversight ------------------------------------------------------------
router.use("/reports", require("../modules/reports/report.routes"));
router.use("/audit", require("../modules/audit/audit.routes"));
router.use("/uploads", require("../modules/storage/storage.routes"));

module.exports = router;
