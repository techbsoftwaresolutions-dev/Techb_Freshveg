const express = require("express");
const asyncHandler = require("../../core/asyncHandler");
const ApiError = require("../../core/ApiError");
const { paginate } = require("../../core/query");
const { requireAuth, requirePermission } = require("../../middleware/auth");

const Offer = require("./offer.model");

const router = express.Router();
router.use(requireAuth);

const canView = requirePermission("marketing.view");
const canManage = requirePermission("marketing.manage");

// The offer types and the condition/reward keys the engine understands, so the
// admin builds its form from the engine rather than from a duplicated list.
router.get(
  "/meta",
  canView,
  asyncHandler(async (_req, res) => {
    res.json({
      success: true,
      types: [
        { value: "percentage", label: "Percentage off", rewards: ["discountPct", "maxDiscount"] },
        { value: "fixed", label: "Fixed amount off", rewards: ["discountAmount"] },
        { value: "free_delivery", label: "Free delivery", rewards: [] },
        { value: "bogo", label: "Buy X get Y free", rewards: ["buyQuantity", "getQuantity"] },
        { value: "cashback", label: "Wallet cashback", rewards: ["cashbackPct", "cashbackMax"] },
        { value: "free_item", label: "Free item", rewards: ["freeVariant", "getQuantity"] },
      ],
      conditions: [
        { key: "minCartValue", label: "Minimum cart value", type: "money" },
        { key: "minQuantity", label: "Minimum quantity", type: "number" },
        { key: "categories", label: "Limited to categories", type: "categories" },
        { key: "firstOrderOnly", label: "First order only", type: "boolean" },
      ],
    });
  })
);

// The items an admin can pick as the gift of a "free item" offer — every
// product size, searched by product name or SKU.
router.get(
  "/gift-options",
  canView,
  asyncHandler(async (req, res) => {
    const Variant = require("../catalog/variant.model");
    const Product = require("../catalog/product.model");
    const search = String(req.query.search || "").trim().slice(0, 60);
    const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

    const products = await Product.find({ status: { $in: ["active", "hidden"] }, ...(search ? { name: rx } : {}) })
      .select("name media")
      .sort({ name: 1 })
      .limit(30);
    const variantFilter = search
      ? { status: "active", $or: [{ product: { $in: products.map((p) => p._id) } }, { sku: rx }] }
      : { status: "active", product: { $in: products.map((p) => p._id) } };
    const variants = await Variant.find(variantFilter).select("name sku sellingPrice mrp product media").limit(60);

    const missing = variants.filter((v) => !products.some((p) => String(p._id) === String(v.product)));
    const extra = missing.length ? await Product.find({ _id: { $in: missing.map((v) => v.product) } }).select("name media") : [];
    const productById = new Map([...products, ...extra].map((p) => [String(p._id), p]));

    res.json({
      success: true,
      items: variants
        .map((v) => {
          const product = productById.get(String(v.product));
          if (!product) return null;
          return {
            id: v.id,
            name: product.name,
            variantName: v.name,
            sku: v.sku,
            sellingPrice: v.sellingPrice,
            image: v.media?.[0]?.url || product.media?.[0]?.url || "",
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name)),
    });
  })
);

router.get(
  "/",
  canView,
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.type) filter.type = req.query.type;
    if (req.query.kind === "coupon") filter.requiresCode = true;
    if (req.query.kind === "offer") filter.requiresCode = false;

    const result = await paginate(Offer, filter, req.query, {
      defaultSort: { editedAt: -1, createdAt: -1 },
      populate: [
        { path: "conditions.categories", select: "name slug" },
        // The gift's name, so the list and the form can say what is free.
        { path: "reward.freeVariant", select: "name sku sellingPrice product media", populate: { path: "product", select: "name media" } },
      ],
    });

    // `isLive` is a method, so it has to be computed before the documents are
    // serialised — the admin list shows "active but not running right now"
    // (a weekend-only coupon on a Tuesday) as its own state.
    res.json({
      success: true,
      ...result,
      items: result.items.map((offer) => ({ ...offer.toJSON(), isLive: offer.isLive() })),
    });
  })
);

// Fields the admin gets back in a response but that are never the client's to
// set. `isLive` in particular is a *method* on the document: copying the
// `isLive: true` the list sends back onto it replaces the method with a
// boolean, and the next `offer.isLive()` throws "isLive is not a function".
const READ_ONLY = ["id", "_id", "__v", "isLive", "createdAt", "updatedAt", "createdBy", "editedAt"];
function clean(body) {
  const out = { ...body };
  for (const key of READ_ONLY) delete out[key];
  // The list sends the gift back populated; only its id is stored.
  const gift = out.reward?.freeVariant;
  if (gift && typeof gift === "object") out.reward = { ...out.reward, freeVariant: gift.id || gift._id || null };
  if (out.reward && out.reward.freeVariant === "") out.reward = { ...out.reward, freeVariant: null };
  if (out.type === "free_item" && !out.reward?.freeVariant) {
    throw ApiError.badRequest("Pick the item to give free");
  }
  return out;
}

router.post(
  "/",
  canManage,
  asyncHandler(async (req, res) => {
    if (req.body.requiresCode && !req.body.code) {
      throw ApiError.badRequest("A coupon needs a code");
    }
    const offer = await Offer.create({ ...clean(req.body), createdBy: req.user.id, editedAt: new Date() });
    res.status(201).json({ success: true, offer });
  })
);

router.patch(
  "/:id",
  canManage,
  asyncHandler(async (req, res) => {
    const offer = await Offer.findById(req.params.id);
    if (!offer) throw ApiError.notFound("Offer not found");

    // usedCount is a running total the checkout increments; letting it be
    // patched would let someone reset a limited coupon by editing it.
    const body = clean(req.body);
    delete body.limits?.usedCount;

    offer.set(body);
    offer.editedAt = new Date();
    await offer.save();
    res.json({ success: true, offer: { ...offer.toJSON(), isLive: offer.isLive() } });
  })
);

router.delete(
  "/:id",
  canManage,
  asyncHandler(async (req, res) => {
    // Paused, not deleted — past orders reference the offer that discounted them.
    const offer = await Offer.findByIdAndUpdate(req.params.id, { status: "paused" }, { new: true });
    if (!offer) throw ApiError.notFound("Offer not found");
    res.json({ success: true, offer });
  })
);

module.exports = router;
