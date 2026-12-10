const crypto = require("node:crypto");
const ApiError = require("../../core/ApiError");
const Bill = require("./bill.model");
const Settings = require("../settings/settings.model");

const MAX_PDF_BYTES = 1400 * 1024; // the API takes 2 MB of JSON, and base64 adds a third

// The customer's number for WhatsApp: the one given for this delivery first,
// else the account's. "" when there is none (a walk-in bill).
function customerPhone(order) {
  const digits = (v) => String(v || "").replace(/\D/g, "").slice(-10);
  return (
    [order.delivery?.address?.contactPhone, order.customerSnapshot?.phone]
      .map(digits)
      .find((d) => /^[6-9]\d{9}$/.test(d)) || ""
  );
}

// Meta's WhatsApp Cloud API: sends by itself, with the PDF attached. Needs a
// WhatsApp Business account — WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID —
// and an approved template (WHATSAPP_BILL_TEMPLATE) with a document header and
// this body: "Your {{1}} bill for order {{2}} is {{3}}. Thank you!"
const isConfigured = () => Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

async function sendDirect({ phone, url, fileName, values }) {
  const base = process.env.WHATSAPP_API_URL || "https://graph.facebook.com/v23.0";
  const res = await fetch(`${base}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: `91${phone}`,
      type: "template",
      template: {
        name: process.env.WHATSAPP_BILL_TEMPLATE || "order_bill",
        language: { code: process.env.WHATSAPP_BILL_LANGUAGE || "en" },
        components: [
          { type: "header", parameters: [{ type: "document", document: { link: url, filename: fileName } }] },
          { type: "body", parameters: values.map((text) => ({ type: "text", text })) },
        ],
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error?.message || `HTTP ${res.status}`);
  }
}

// Sends an order's bill to its customer on WhatsApp. Returns { sent: true }
// when it has gone, else { sent: false, phone, text }: the message, with a link
// to the PDF, for the admin to send from their own WhatsApp.
async function sendBill(order, pdfBase64, siteUrl, { manual = false } = {}) {
  const phone = customerPhone(order);
  if (!phone) throw ApiError.badRequest("This order has no customer mobile number");

  const pdf = Buffer.from(String(pdfBase64 || ""), "base64");
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw ApiError.badRequest("The bill is not a PDF");
  if (pdf.length > MAX_PDF_BYTES) throw ApiError.badRequest("The bill PDF is too large to send");

  const fileName = `Bill-${String(order.code).replace(/[^\w-]/g, "-")}.pdf`;
  const bill = await Bill.findOneAndUpdate(
    { order: order._id },
    { $set: { pdf, fileName, sentAt: new Date() }, $setOnInsert: { token: crypto.randomBytes(16).toString("hex") } },
    { upsert: true, new: true, projection: { token: 1 } }
  );
  const url = `${siteUrl}/api/v1/bills/${bill.token}/${fileName}`;

  const settings = await Settings.load();
  const shop = settings.company?.name || "Hosur Basket";
  const total = `₹${((order.pricing?.total || 0) / 100).toFixed(2).replace(/\.00$/, "")}`;
  const text = `Your ${shop} bill for order ${order.code} is ${total}. Open the PDF: ${url}`;

  if (isConfigured() && !manual) {
    try {
      await sendDirect({ phone, url, fileName, values: [shop, order.code, total] });
      return { sent: true, phone };
    } catch (err) {
      console.warn(`[whatsapp] bill ${order.code} not sent: ${err.message}`);
      return { sent: false, phone, text, reason: err.message };
    }
  }
  return { sent: false, phone, text };
}

module.exports = { sendBill };
