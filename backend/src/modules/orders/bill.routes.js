const express = require("express");
const asyncHandler = require("../../core/asyncHandler");
const ApiError = require("../../core/ApiError");
const Bill = require("./bill.model");

const router = express.Router();

// The bill PDF behind the link in a customer's WhatsApp message. No sign-in:
// the token in the link is the key.
router.get(
  "/:token/:fileName",
  asyncHandler(async (req, res) => {
    const bill = /^[a-f0-9]{32}$/.test(req.params.token) ? await Bill.findOne({ token: req.params.token }) : null;
    if (!bill) throw ApiError.notFound("This bill is no longer available");
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${bill.fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    });
    res.send(bill.pdf);
  })
);

module.exports = router;
