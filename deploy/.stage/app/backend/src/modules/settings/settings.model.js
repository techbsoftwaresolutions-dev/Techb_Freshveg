const { mongoose, baseOptions, money, percent } = require("../../core/schemaBase");

// One settings document for the whole platform (`key: "global"`), so a change
// is a single write and reads can be cached under one key.
//
// Store-level commercial rules live on the Store — these are the things that
// apply everywhere: tax behaviour, loyalty maths, which channels notifications
// go out on, what the apps are allowed to do.

const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global", unique: true },

    company: {
      name: { type: String, default: "Hosur Basket" },
      legalName: { type: String, default: "" },
      gstin: { type: String, default: "" },
      fssai: { type: String, default: "" },
      supportPhone: { type: String, default: "" },
      supportEmail: { type: String, default: "" },
      address: { type: String, default: "" },
      logo: { type: String, default: "" },
    },

    tax: {
      // Prices in this engine are tax-inclusive by default — that is what a
      // shopper in India expects to see on a shelf label.
      pricesIncludeTax: { type: Boolean, default: true },
      defaultRatePct: percent(5),
      // Intra-state sales split the same rate into CGST + SGST; inter-state is
      // a single IGST line. The split is presentational — the total is the same.
      splitCgstSgst: { type: Boolean, default: true },
      homeStateCode: { type: String, default: "33" }, // Tamil Nadu
    },

    payment: {
      codEnabled: { type: Boolean, default: true },
      onlineEnabled: { type: Boolean, default: false },
      provider: { type: String, enum: ["none", "razorpay", "stripe"], default: "none" },
      // Keys are read from the environment, never stored here — a settings
      // document ends up in backups, logs and admin screens.
      testMode: { type: Boolean, default: true },
      allowWallet: { type: Boolean, default: true },
      allowLoyalty: { type: Boolean, default: true },
      autoRefundToWallet: { type: Boolean, default: true },
    },

    loyalty: {
      enabled: { type: Boolean, default: true },
      // ₹100 spent earns 1 point; 100 points are worth ₹10.
      rupeesPerPoint: { type: Number, default: 100 },
      pointValuePaise: { type: Number, default: 10 },
      minPointsToRedeem: { type: Number, default: 100 },
      maxRedeemPctOfOrder: percent(20),
      expiryDays: { type: Number, default: 365 },
    },

    referral: {
      enabled: { type: Boolean, default: true },
      referrerReward: money(5000), // ₹50 to the person who shared
      refereeReward: money(5000),  // ₹50 to the new customer
      minFirstOrderValue: money(19900),
    },

    delivery: {
      slotsEnabled: { type: Boolean, default: true },
      slotDays: { type: Number, default: 3 },      // how far ahead slots open
      liveTrackingEnabled: { type: Boolean, default: true },
      proofPhotoRequired: { type: Boolean, default: false },
      proofSignatureRequired: { type: Boolean, default: false },
      otpRequired: { type: Boolean, default: true },
    },

    notifications: {
      channels: {
        push: { type: Boolean, default: true },
        sms: { type: Boolean, default: false },
        email: { type: Boolean, default: false },
        whatsapp: { type: Boolean, default: false },
      },
      abandonedCart: {
        enabled: { type: Boolean, default: true },
        firstReminderMinutes: { type: Number, default: 30 },
        secondReminderHours: { type: Number, default: 6 },
        secondReminderCoupon: { type: String, default: "" },
      },
      winBack: {
        enabled: { type: Boolean, default: true },
        inactiveDays: { type: Number, default: 30 },
      },
      lowStockAlerts: { type: Boolean, default: true },
      // The admin's new-order alert: which sound, how loud (10–100 %), how many times.
      alertSound: {
        sound: { type: String, default: "bell" },
        volume: { type: Number, default: 100, min: 10, max: 100 },
        repeat: { type: Number, default: 3, min: 1, max: 5 },
        // Keep ringing until the order is opened (otherwise: `repeat` times).
        continuous: { type: Boolean, default: true },
      },
    },

    app: {
      minSupportedVersion: { type: String, default: "0.1.0" },
      maintenanceMode: { type: Boolean, default: false },
      maintenanceMessage: { type: String, default: "" },
      guestCheckoutEnabled: { type: Boolean, default: false },
      reviewsEnabled: { type: Boolean, default: true },
      reviewsNeedApproval: { type: Boolean, default: true },
      wishlistEnabled: { type: Boolean, default: true },
    },

    // Which screen layout the POS billing page uses (chosen in Settings -> POS).
    pos: {
      template: { type: String, enum: ["standard", "compact", "touch", "terminal"], default: "standard" },
      // After a bill is saved, send it to the customer's number:
      // off | sms | whatsapp | both. (Settings -> General -> POS)
      sendBill: { type: String, enum: ["off", "sms", "whatsapp", "both"], default: "whatsapp" }, // older setting
      // Any mix of the three, ticked in Settings -> General -> POS.
      // Empty = don't send. Unset = WhatsApp (see the invoice header).
      sendBillVia: { type: [{ type: String, enum: ["whatsapp", "sms", "email"] }], default: undefined },
    },

    // How printed / downloaded invoices look (chosen in Settings -> Print).
    print: {
      invoiceTemplate: {
        type: String,
        // "compact" is a retired template, kept so older saved values still load.
        // receipt* are the 80mm counter bills; "receipt" is the default.
        enum: [
          "thermal", "thermal_58",
          "receipt", "receipt_bold", "receipt_compact", "receipt_logo", "receipt_gst", "receipt_modern",
          "classic", "modern", "elegant", "minimal", "compact",
        ],
        default: "receipt",
      },
      // The POS (walk-in, manual) bill — its own formats, separate from the
      // online-order invoice above. Chosen in Settings -> Print -> POS bill.
      posTemplate: {
        type: String,
        // Its own formats, or any of the online invoice templates.
        enum: [
          "pos_manual", "pos_manual_a4", "pos_thermal", "pos_thermal_58",
          "receipt", "receipt_bold", "receipt_compact", "receipt_logo", "receipt_gst", "receipt_modern",
          "classic", "modern", "elegant", "minimal",
        ],
        default: "receipt",
      },
      // Base font size (px) of the 80mm / 58mm receipts: Small 8, Medium 10,
      // Large 12, or any size typed in (5-20).
      posFontSize: { type: Number, min: 5, max: 20, default: 10 },
      invoiceFontSize: { type: Number, min: 5, max: 20, default: 10 },
    },

    website: {
      title: { type: String, default: "Hosur Basket" },
      tagline: { type: String, default: "Fresh from the market, at your door" },
      metaDescription: { type: String, default: "" },
      socialLinks: { type: mongoose.Schema.Types.Mixed, default: {} },
      // Settings → General → Website: product names in Tamil beside the
      // English ones ("Onion / வெங்காயம்") on the website and app.
      tamilNames: { type: Boolean, default: true },
      // Which second name: "tamil" (வெங்காயம்), "tanglish" (vengaayam) or "off".
      nameStyle: { type: String, enum: ["tamil", "tanglish", "off"], default: "tamil" },
      // Which extra names show beside the English one — either, both or none.
      // Unset = worked out from the older tamilNames / nameStyle above.
      showTamil: { type: Boolean },
      showTanglish: { type: Boolean },
    },

    // Audit log clean-up (modules/audit/audit.retention.js). Off until an
    // admin turns it on; then the whole log is deleted once a month, on
    // `nextDeleteAt`, with the admins told a few days before.
    auditLog: {
      autoDelete: { type: Boolean, default: false },
      periodStart: Date, // start of the month the next deletion clears
      nextDeleteAt: Date,
      noticeSentFor: Date, // the nextDeleteAt the admins were already told about
      lastNoticeDay: String, // IST day of the last reminder: one a day
      lastDeletedAt: Date,
      lastDeletedCount: { type: Number, default: 0 },
    },

    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  baseOptions
);

// There is exactly one settings document; create it on first read so nothing
// downstream has to handle "settings do not exist yet".
settingsSchema.statics.load = async function load() {
  const existing = await this.findOne({ key: "global" });
  if (existing) return existing;
  return this.create({ key: "global" });
};

module.exports = mongoose.models.Settings || mongoose.model("Settings", settingsSchema);
