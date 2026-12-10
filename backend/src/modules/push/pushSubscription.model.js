const { mongoose, baseOptions, objectId } = require("../../core/schemaBase");

// One browser/device a staff member turned alerts on for. Only people allowed
// to see orders can subscribe (see push.routes), so every row is a valid target.
const pushSubscriptionSchema = new mongoose.Schema(
  {
    user: objectId("User", { required: true, index: true }),
    endpoint: { type: String, required: true, unique: true },
    keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
    userAgent: { type: String, default: "" },
  },
  baseOptions
);

module.exports = mongoose.models.PushSubscription || mongoose.model("PushSubscription", pushSubscriptionSchema);
