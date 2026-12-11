const mongoose = require("mongoose");

// An order's bill as a PDF, kept so the customer can open it from the link in
// their WhatsApp message. One per order; sending again replaces the PDF and
// keeps the link. Removed 90 days after it was last sent.
const schema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, unique: true },
  // Unguessable: whoever has the link can read the bill, and nobody else.
  token: { type: String, required: true, unique: true },
  fileName: { type: String, required: true },
  pdf: { type: Buffer, required: true },
  sentAt: { type: Date, default: Date.now, expires: 90 * 24 * 60 * 60 },
});

module.exports = mongoose.models.OrderBill || mongoose.model("OrderBill", schema);
