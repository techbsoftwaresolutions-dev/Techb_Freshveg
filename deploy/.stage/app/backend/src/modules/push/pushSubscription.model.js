const { mongoose, baseOptions, objectId } = require("../../core/schemaBase");

// One browser (or installed website/admin app) that turned notifications on.
//
// audience:
//   staff    — the admin panel (admin.hosurbasket.com): new-order alerts.
//              Rows saved before customers could subscribe have no audience
//              and are staff rows (only staff could subscribe then).
//   customer — the shop website (hosurbasket.com): order updates and offers.
const pushSubscriptionSchema = new mongoose.Schema(
  {
    user: objectId("User", { required: true, index: true }),
    endpoint: { type: String, required: true, unique: true },
    keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
    audience: { type: String, enum: ["staff", "customer"], default: "staff", index: true },
    // Turned off from another device's list: stays off until it is turned on there again.
    off: { type: Boolean, default: false },
    userAgent: { type: String, default: "" },
  },
  baseOptions
);

module.exports = mongoose.models.PushSubscription || mongoose.model("PushSubscription", pushSubscriptionSchema);
