const { memo } = require("../../core/storefrontCache");
const Product = require("./product.model");
const Variant = require("./variant.model");
const Store = require("../stores/store.model");
const inventoryService = require("../inventory/inventory.service");

// Which pack a product card shows, and that pack's own price, MRP and size.
// Every list of products (home, category, search, related, wishlist) goes
// through here, so the Default pack set in the admin shows the same everywhere.

/** 1 -> "1", 1.5 -> "1.5". Trailing zeroes on a shelf label read as noise. */
function trimNumber(value) {
  return Number(value.toFixed(2)).toString();
}

/**
 * "1 kg", "500 ml", "Pack of 6" — what one unit of this variant physically is.
 *
 * Fractions step down to the smaller unit, because a shop writes "500 ml" on a
 * shelf label and never "0.5 l".
 */
function packLabel(packSize, fallbackUnit) {
  if (!packSize || !packSize.value) return fallbackUnit || "";

  let { value, unit } = packSize;

  if (value < 1 && (unit === "kg" || unit === "l" || unit === "ltr")) {
    value = Math.round(value * 1000);
    unit = unit === "kg" ? "g" : "ml";
  }

  if (unit === "pcs") return value === 1 ? "1 pack" : `Pack of ${value}`;
  if (unit === "l" || unit === "ltr") return `${trimNumber(value)} ltr`;

  return `${trimNumber(value)} ${unit}`;
}

/**
 * Finishes each card for the store being shopped: whether it can be bought
 * there, which pack its Add button adds, and that pack's size.
 *
 * A product's own `inStock` is a roll-up across every store and can lag, so a
 * card built from it can offer an Add the store then refuses as out of stock.
 * Here stock is read for this store: a card is in stock when at least one
 * pack can be bought, and its Add button gets a pack that can be — the
 * default one when it is available, else the first that is.
 *
 * A price with no size beside it cannot be compared — ₹155 means nothing until
 * you know it buys 5 kg. Done in one pass for the whole page rather than a
 * lookup per card.
 */
// Every active pack and its stock at this store, read once and shared by every
// card on every page for a few seconds (cleared at once by any order, POS
// bill or stock/catalogue change). The catalogue is small, so this replaces
// two round trips per page with none.
function cardData(store) {
  return memo(`cards:${store ? store._id : "none"}`, 15000, async () => {
    const [variants, products] = await Promise.all([
      Variant.find({ status: "active" }).select("product packSize sellingPrice mrp").sort({ sellingPrice: 1 }).lean(),
      Product.find({ status: "active" }).select("defaultVariant").lean(),
    ]);
    const stock = store ? await inventoryService.availabilityMap(store._id, variants.map((v) => v._id)) : null;
    const byProduct = new Map();
    for (const v of variants) {
      const key = String(v.product);
      if (!byProduct.has(key)) byProduct.set(key, []);
      byProduct.get(key).push(v);
    }
    // Each product's shown price and discount, so sorting and filtering by
    // price agree with the figure on the card.
    const shown = new Map();
    for (const p of products) {
      const pick = pickPack(byProduct.get(String(p._id)) || [], p.defaultVariant, stock);
      if (!pick) continue;
      const { priceFrom: price, mrpFrom: mrp } = packPrice(pick);
      shown.set(String(p._id), { price, discountPct: mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0 });
    }
    return { byProduct, stock, shown };
  });
}

const canBuy = (variant, stock) => !stock || (stock.get(String(variant._id))?.available ?? 0) >= 1;

// The Default pack when it can be bought, else the cheapest that can. With
// nothing to buy, the default again (shown as out of stock). `own` is the
// product's active packs, cheapest first.
function pickPack(own, defaultVariant, stock) {
  const isDefault = (v) => String(v._id) === String(defaultVariant);
  const buyable = own.filter((v) => canBuy(v, stock));
  return buyable.find(isDefault) || buyable[0] || own.find(isDefault) || own[0] || null;
}

// The price, MRP and pack shown together must all be the same pack's. The
// product roll-ups are the lowest of each across every pack, so a sold-out
// 500 g price ended up beside a "1 kg" label.
const packPrice = (pick) => ({
  priceFrom: pick.sellingPrice,
  mrpFrom: Math.max(pick.mrp || 0, pick.sellingPrice),
});

async function withCardDetails(cards, store) {
  if (!cards.length) return cards;

  const { byProduct, stock } = await cardData(store);

  return cards.map((card) => {
    const own = byProduct.get(String(card.id)) || [];
    const pick = pickPack(own, card.defaultVariant, stock);
    return {
      ...card,
      // Marked sold out by the store: shown, but as out of stock.
      inStock: card.soldOut ? false : stock ? own.some((v) => canBuy(v, stock)) : card.inStock,
      defaultVariant: pick ? String(pick._id) : card.defaultVariant,
      packLabel: packLabel(pick?.packSize, card.unit),
      ...(pick ? packPrice(pick) : {}),
    };
  });
}

// Resolves which store is serving this request: an explicit ?store=, the one
// covering the given pincode, or the default. Everything price- and
// stock-related hangs off this.
// Memoised: the serving store is read by every storefront request.
function resolveStore(req) {
  const pincode = req.query.pincode || req.headers["x-delivery-pincode"] || "";
  return memo(`store:${req.query.store || ""}:${pincode}`, 30000, () => findStore(req));
}

async function findStore(req) {
  if (req.query.store) {
    const store = await Store.findById(req.query.store);
    if (store) return store;
  }
  const pincode = req.query.pincode || req.headers["x-delivery-pincode"];
  if (pincode) {
    const store = await Store.findOne({ status: "active", servicePincodes: String(pincode) });
    if (store) return store;
  }
  return Store.findOne({ status: "active" }).sort({ isDefault: -1 });
}

module.exports = { cardData, withCardDetails, resolveStore };
