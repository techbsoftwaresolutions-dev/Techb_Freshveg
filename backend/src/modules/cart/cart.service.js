const Cart = require("./cart.model");
const Variant = require("../catalog/variant.model");
const Product = require("../catalog/product.model");
const Store = require("../stores/store.model");
const User = require("../auth/user.model");
const Order = require("../orders/order.model");
const ApiError = require("../../core/ApiError");
const inventoryService = require("../inventory/inventory.service");
const { priceCart } = require("../pricing/pricing.service");
const requestContext = require("../../core/requestContext");

async function resolveStore(storeId) {
  const store = storeId
    ? await Store.findById(storeId)
    : await Store.findOne({ status: "active" }).sort({ isDefault: -1 });
  if (!store) throw ApiError.badRequest("No active store is configured");
  return store;
}

async function getOrCreateCart({ userId, sessionId, storeId }) {
  const owner = userId ? { customer: userId } : { sessionId, customer: null };
  if (!userId && !sessionId) throw ApiError.badRequest("A session id is required for guest carts");

  // With a store id the store and the cart are looked up side by side — each
  // query is a round trip to the database.
  const [store, found] = storeId
    ? await Promise.all([resolveStore(storeId), Cart.findOne({ ...owner, store: storeId, status: "active" })])
    : [await resolveStore(null), null];

  let cart = found || (await Cart.findOne({ ...owner, store: store._id, status: "active" }));
  if (!cart) cart = await Cart.create({ ...owner, store: store._id });

  cart.$locals.store = store; // summarise() reuses it instead of reading it again
  return cart;
}

// A cart quantity is a count of the variant — packs or pieces, never kilos.
// The variant's min / max / step are whole numbers (see variant.model), and
// anything a client posts is rounded to a whole unit here as well.
function normaliseQuantity(variant, requested) {
  const min = Math.max(1, Math.ceil(variant.minOrderQty || 1));
  const max = variant.maxOrderQty || Infinity;

  if (requested <= 0) return 0;

  const rounded = Math.round(requested);
  if (rounded < min) return min;
  if (rounded > max) {
    throw ApiError.badRequest(`You can order at most ${max} of this item`, { max });
  }
  return rounded;
}

async function addItem(cart, variantId, quantity = null) {
  const [variant, stock] = await Promise.all([
    Variant.findById(variantId),
    inventoryService.availability(cart.store, variantId),
  ]);
  if (!variant || variant.status !== "active") throw ApiError.notFound("This item is not available");

  const existing = cart.findItem(variantId);
  const requested = quantity ?? (existing ? existing.quantity + 1 : 1);
  const finalQty = normaliseQuantity(variant, requested);

  if (stock.available < finalQty) {
    // Whole units only — a stock row can still hold part of a unit reserved
    // by an older order placed by weight.
    const units = Math.floor(stock.available);
    throw ApiError.conflict(units > 0 ? `Only ${units} left` : "Out of stock at your store", { available: units });
  }

  if (existing) {
    existing.quantity = finalQty;
    existing.savedForLater = false;
  } else {
    cart.items.push({ variant: variant._id, product: variant.product, quantity: finalQty });
  }

  cart.touch();
  await cart.save();
  return cart;
}

async function setQuantity(cart, variantId, quantity) {
  const item = cart.findItem(variantId);
  if (!item) throw ApiError.notFound("That item is not in your cart");

  if (quantity <= 0) {
    item.deleteOne();
    cart.touch();
    await cart.save();
    return cart;
  }

  return addItem(cart, variantId, quantity);
}

async function removeItem(cart, variantId) {
  const item = cart.findItem(variantId);
  if (item) {
    item.deleteOne();
    cart.touch();
    await cart.save();
  }
  return cart;
}

// Loads the catalogue data each line needs for pricing. Prices come from the
// variant every time — the cart itself stores only quantities.
async function hydrate(cart, { includeSaved = false } = {}) {
  const items = includeSaved ? cart.items : cart.activeItems;
  if (!items.length) return [];

  // The cart line already records its product, so all three lookups go out
  // together.
  const variantIds = items.map((i) => i.variant);
  const [variants, stock, products] = await Promise.all([
    Variant.find({ _id: { $in: variantIds } }),
    inventoryService.availabilityMap(cart.store, variantIds),
    Product.find({ _id: { $in: items.map((i) => i.product) } }).select(
      "name slug media brand category categoryPath unit taxRatePct"
    ),
  ]);

  const variantById = new Map(variants.map((v) => [v._id.toString(), v]));
  const productById = new Map(products.map((p) => [p._id.toString(), p]));

  return items
    .map((item) => {
      const variant = variantById.get(item.variant.toString());
      if (!variant) return null; // variant deleted since it was added
      const product = productById.get(variant.product.toString());
      const availability = stock.get(variant._id.toString()) || { available: 0 };

      return {
        key: item._id.toString(),
        itemId: item._id.toString(),
        variant: variant._id,
        product: variant.product,
        brand: product?.brand,
        // The leaf category decides returnability and the return window once
        // this line becomes an order item; categoryPath is what offers match on.
        category: product?.category,
        categoryPath: product?.categoryPath || [],
        name: product?.name || "",
        variantName: variant.name,
        sku: variant.sku,
        image: variant.media?.[0]?.url || product?.media?.[0]?.url || "",
        unit: product?.unit || variant.packSize?.unit || "pcs",
        packSize: variant.packSize,
        // Per-reference-unit shipping weight, carried onto the order line so
        // a picked/packed order can report a real total weight later —
        // multiplies the same way unitPrice does (weightGrams * quantity).
        weightGrams: variant.weightGrams || 0,
        quantity: item.quantity,
        sellingPrice: variant.sellingPrice,
        mrp: variant.mrp,
        taxRatePct: variant.taxRatePct,
        taxInclusive: variant.taxInclusive,
        stepQty: variant.stepQty,
        minOrderQty: variant.minOrderQty,
        maxOrderQty: variant.maxOrderQty,
        savedForLater: item.savedForLater,
        available: availability.available,
        // The cart screen shows these rather than silently dropping the line,
        // so the customer decides what to do about it.
        inStock: availability.available >= item.quantity,
        isLow: availability.isLow,
      };
    })
    .filter(Boolean);
}

// The cart as the client should render it: lines, live totals, applied and
// rejected offers.
async function summarise(cart, { couponCode, paymentMethod } = {}) {
  // One hydrate covers both the live lines and the saved-for-later ones, and
  // everything that doesn't depend on another lookup runs in parallel.
  const [store, all, customer, orderCount] = await Promise.all([
    cart.$locals.store || Store.findById(cart.store),
    hydrate(cart, { includeSaved: true }),
    cart.customer ? User.findById(cart.customer) : null,
    cart.customer ? Order.countDocuments({ customer: cart.customer }) : 0,
  ]);
  const lines = all.filter((l) => !l.savedForLater && l.quantity > 0);
  const saved = all.filter((l) => l.savedForLater);

  const sellable = lines.filter((l) => !l.savedForLater && l.inStock);

  const priced = await priceCart({
    lines: sellable,
    store,
    customer: customer
      ? {
          id: customer.id,
          walletBalance: customer.walletBalance,
          loyaltyPoints: customer.loyaltyPoints,
          orderCount,
        }
      : null,
    couponCode: couponCode ?? cart.couponCode ?? null,
    area: requestContext.current(),
    paymentMethod,
    walletRequested: cart.walletRequested || 0,
    loyaltyPointsRequested: cart.loyaltyPointsRequested || 0,
  });

  // Re-attach display fields the pricing service does not care about.
  const byKey = new Map(priced.lines.map((l) => [l.key, l]));
  const decorated = lines.map((line) => ({ ...line, pricing: byKey.get(line.key) || null }));

  const freeItems = await resolveFreeItems(cart.store, priced, sellable);

  return {
    id: cart.id,
    store: store ? { id: store.id, name: store.name, isOpen: store.isOpenNow() } : null,
    items: decorated.filter((l) => !l.savedForLater),
    // Gifts from "free item" offers: ₹0 lines that go into the bag with the
    // order. Kept apart from `items` so quantity controls never act on them.
    freeItems,
    savedForLater: saved,
    unavailable: decorated.filter((l) => !l.savedForLater && !l.inStock),
    ...priced,
    couponCode: cart.couponCode || null,
    deliverySlot: cart.deliverySlot,
  };
}

// Turns each applied "free item" offer into a ₹0 line the order can carry.
// A gift that is switched off or out of stock is dropped, and its offer is
// taken off the applied list so it is not counted as used.
async function resolveFreeItems(storeId, priced, lines = []) {
  // Quantity 0: the gift was taken from units already in the cart.
  const wanted = priced.offers.applied.filter((o) => o.freeItem?.variant && o.freeItem.quantity > 0);
  priced.summary.freeItemValue = 0;
  if (!wanted.length) return [];

  const variantIds = wanted.map((o) => o.freeItem.variant);
  const [variants, stock] = await Promise.all([
    Variant.find({ _id: { $in: variantIds } }),
    inventoryService.availabilityMap(storeId, variantIds),
  ]);
  const products = await Product.find({ _id: { $in: variants.map((v) => v.product) } }).select(
    "name media category unit status"
  );
  const variantById = new Map(variants.map((v) => [String(v._id), v]));
  const productById = new Map(products.map((p) => [String(p._id), p]));

  const gifts = [];
  const dropped = new Set();
  for (const offer of wanted) {
    const variant = variantById.get(String(offer.freeItem.variant));
    const product = variant && productById.get(String(variant.product));
    const quantity = offer.freeItem.quantity || 1;
    // The same item may also be in the cart as a paid line; the gift needs
    // stock on top of that.
    const inCart = lines
      .filter((l) => String(l.variant) === String(offer.freeItem.variant))
      .reduce((sum, l) => sum + l.quantity, 0);
    const available = (stock.get(String(offer.freeItem.variant))?.available || 0) - inCart;
    if (!variant || variant.status !== "active" || !product || !["active", "hidden"].includes(product.status) || available < quantity) {
      dropped.add(offer.id);
      continue;
    }
    const value = (variant.sellingPrice || 0) * quantity;
    gifts.push({
      key: `gift:${offer.id}`,
      isFree: true,
      offerId: offer.id,
      offerTitle: offer.title,
      variant: variant._id,
      product: variant.product,
      category: product.category,
      name: product.name,
      variantName: variant.name,
      sku: variant.sku,
      image: variant.media?.[0]?.url || product.media?.[0]?.url || "",
      unit: product.unit || variant.packSize?.unit || "pcs",
      packSize: variant.packSize,
      weightGrams: variant.weightGrams || 0,
      quantity,
      // What it would have cost — shown struck through next to "FREE".
      mrp: variant.mrp || variant.sellingPrice || 0,
      value,
    });
    priced.summary.freeItemValue += value;
  }

  if (dropped.size) priced.offers.applied = priced.offers.applied.filter((o) => !dropped.has(o.id));
  priced.summary.totalSavings += priced.summary.freeItemValue;
  return gifts;
}

// Signing in merges whatever the guest had in their cart into the account's.
async function mergeGuestCart(sessionId, userId, storeId) {
  if (!sessionId) return null;

  const guestCart = await Cart.findOne({ sessionId, customer: null, status: "active" });
  if (!guestCart || !guestCart.items.length) return null;

  const userCart = await getOrCreateCart({ userId, storeId: storeId || guestCart.store });

  for (const item of guestCart.items) {
    const existing = userCart.findItem(item.variant);
    // The larger of the two quantities, not the sum — adding them would
    // surprise someone who had the same item in both.
    if (existing) existing.quantity = Math.max(existing.quantity, item.quantity);
    else userCart.items.push({ variant: item.variant, product: item.product, quantity: item.quantity });
  }

  userCart.touch();
  await userCart.save();

  guestCart.status = "converted";
  await guestCart.save();

  return userCart;
}

module.exports = {
  getOrCreateCart,
  addItem,
  setQuantity,
  removeItem,
  hydrate,
  summarise,
  mergeGuestCart,
  normaliseQuantity,
};
