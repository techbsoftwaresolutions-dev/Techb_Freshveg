/* eslint-disable no-console */
// Continues the shop order with the GROCERY list (printed 102 → 129), right after the
// vegetables and fruits that are already in place:
//   1. every vegetable and fruit product stays exactly where it is (positions 1 → 150 today),
//   2. the grocery list follows in the printed order (Sugar first, so position 151 today) —
//      an existing product is used when the name matches, so nothing is duplicated,
//   3. every other product continues after the list, each keeping the order it already had.
// Grocery list items that are missing are CREATED as drafts (price, pack size and opening stock
// filled in — you only add the photo and press "Save & publish"). Grocery list products that were
// switched inactive earlier are made active again. Nothing is deleted and no other product is
// made inactive. Safe to run again.
//
//   node src/seed/orderGrocery.js           preview only (changes nothing)
//   node src/seed/orderGrocery.js --apply   do it
//
// Restart the backend afterwards. Prices on newly created products are placeholders —
// check price, pack size and category before publishing.
const { plan, norm } = require("./orderVegetables");
const { planAll } = require("./orderFruits");

// [name, category slug, price ₹ per pack, [other spellings that mean the same product]]
// Position in this array + 101 = number on the printed list (Sugar is 102).
const LIST = [
  ["Sugar", "oils-ghee", 48, ["white sugar"]],
  ["Toor Dal", "dals", 140, ["toor dal premium", "tur dal", "toovar dal", "arhar dal", "toor dhal"]],
  ["Urad Dal", "dals", 125, ["urad dhal", "black gram dal"]],
  ["Moong Dal", "dals", 115, ["moong dal split", "moong dhal", "green moong dal"]],
  ["Channa Dal", "dals", 100, ["chana dal", "chana dal premium", "chenna dal"]],
  ["Channa White", "dals", 120, ["kabuli chana", "white chana", "chana white", "white channa"]],
  ["Channa Brown", "dals", 90, ["black chana", "brown chana", "kala chana", "chana brown", "brown channa"]],
  ["Peas", "dals", 95, ["green peas dried", "dried green peas", "dry peas", "dry green peas"]],
  ["Green Gram", "dals", 110, ["whole green moong", "green moong", "whole moong", "moong whole"]],
  ["Idli Rice", "oils-ghee", 65, ["idly rice"]],
  ["Horse Gram", "dals", 85, ["kulthi"]],
  ["Cowpea Gram", "dals", 105, ["cowpea", "lobia", "black eyed peas"]],
  ["Groundnuts", "snacks-beverages", 40, ["groundnut", "grounduts", "raw peanuts", "peanuts dried"]],
  ["Jaggery", "oils-ghee", 60, ["jaggery powder", "bella", "vellam"]],
  ["Maida", "oils-ghee", 45, ["maida flour", "refined flour"]],
  ["Rava", "oils-ghee", 50, ["sooji", "suji", "semolina"]],
  ["Bansi Rava", "oils-ghee", 55, ["bansi"]],
  ["Idli Rava", "oils-ghee", 55, ["idly rava"]],
  ["Sesame Seeds White", "snacks-beverages", 65, ["sesame seeds", "white sesame seeds", "white sesame", "sesame seeds white"]],
  ["Sesame Seeds Black", "snacks-beverages", 75, ["black sesame seeds", "black sesame"]],
  ["Dry Chilli", "spices-masala", 90, ["dry red chilli", "dried red chilli", "dry chili", "red chilli dry"]],
  ["Masoor Dal", "dals", 100, ["masoor dhal", "red lentils"]],
  ["Tamarind", "spices-masala", 60, ["imli", "tamarind pack"]],
  ["Dry Grapes", "snacks-beverages", 110, ["raisins", "kismis"]],
  ["Cashew Nuts", "snacks-beverages", 250, ["cashews", "cashew"]],
  ["Badam", "snacks-beverages", 220, ["almonds", "almond"]],
  ["Pista", "snacks-beverages", 280, ["pistachio", "pistachios"]],
  ["Dry Fruits Mix", "snacks-beverages", 280, ["mixed nuts", "mixed dry fruits", "dry fruit mix"]],
];
const FIRST_PRINTED = 102;

/**
 * Pure planning step (no database). products: current display order, each
 * { id, name, status, soldOut, isVeg, isFruit }.
 *  front   = every vegetable / fruit product (and anything on the veg / fruit lists), current order,
 *  matches = grocery list entry -> product | null,
 *  rest    = everything else, current order.
 */
function planGrocery(products) {
  const vf = planAll(products);
  const front = new Set([...vf.veg.listed, ...vf.fruit.listed]);
  for (const p of products) if (p.isVeg || p.isFruit) front.add(p.id);
  const frontIds = products.filter((p) => front.has(p.id)).map((p) => p.id);
  const candidates = products.filter((p) => !front.has(p.id)).map((p) => ({ ...p, isVeg: false }));
  const g = plan(candidates, LIST);
  const taken = new Set(g.listed);
  return {
    frontIds,
    matches: g.matches,
    extras: g.extras,
    rest: candidates.filter((p) => !taken.has(p.id)).map((p) => p.id),
    restProducts: candidates.filter((p) => !taken.has(p.id)),
  };
}

async function main() {
  const mongoose = require("mongoose");
  const { connectDb } = require("../config/db");
  const Category = require("../modules/catalog/category.model");
  const Product = require("../modules/catalog/product.model");
  const Variant = require("../modules/catalog/variant.model");
  const Store = require("../modules/stores/store.model");
  const productService = require("../modules/catalog/product.service");
  const inventoryService = require("../modules/inventory/inventory.service");
  const categoryService = require("../modules/catalog/category.service");
  const { resolveCategorySchema } = require("../modules/catalog/schema.service");
  const { sectionOf } = require("../modules/catalog/productOrder");
  const { CATALOG, productAttributes, variantFor, OPENING_STOCK } = require("./addDailyProducts");

  await connectDb();
  try {
    const apply = process.argv.includes("--apply");
    const cats = await Category.find().select("slug").lean();
    const slugOf = new Map(cats.map((c) => [String(c._id), c.slug || ""]));
    const VEG = ["root-vegetables", "green-vegetables", "exotic-vegetables", "green-leafy", "cut-vegetables"];
    const FRUIT = ["daily-fruits", "exotic-fruits", "seasonal-fruits"];

    const rows = await Product.find({ status: { $ne: "archived" } })
      .sort({ sortOrder: 1, createdAt: -1, _id: 1 })
      .select("name status soldOut category categoryPath")
      .lean();
    const products = rows.map((p) => {
      const leafFirst = [...(p.categoryPath || [])].reverse().map((c) => slugOf.get(String(c)) || "");
      const section = sectionOf(leafFirst);
      return {
        id: String(p._id),
        name: p.name,
        status: p.status,
        soldOut: !!p.soldOut,
        isVeg: section === "veg" || VEG.includes(slugOf.get(String(p.category))),
        isFruit: section === "fruit" || FRUIT.includes(slugOf.get(String(p.category))),
      };
    });

    const result = planGrocery(products);
    const toCreate = LIST.filter((_, i) => !result.matches[i]);
    const toActivate = result.matches.filter((p) => p && p.status !== "draft" && !(p.status === "active" && !p.soldOut));
    const first = result.frontIds.length + 1;

    console.log(`Vegetables + fruits stay in place: positions 1 → ${result.frontIds.length}.`);
    console.log(`Grocery list: ${LIST.length} items — ${LIST.length - toCreate.length} already in the shop, ${toCreate.length} missing.\n`);
    console.log("ORDER (printed number → position → product in shop):");
    LIST.forEach((entry, i) => {
      const p = result.matches[i];
      const tag = p ? (toActivate.includes(p) ? `  [${p.status}${p.soldOut ? ", sold out" : ""} → will be ACTIVE]` : p.status === "draft" ? "  [draft]" : "") : "";
      console.log(`  ${String(FIRST_PRINTED + i).padStart(3)} → #${first + i}  ${entry[0]}  →  ${p ? `"${p.name}"${tag}` : `NEW (${entry[1]}, ₹${entry[2]})`}`);
    });
    console.log(`\nThen ${result.rest.length} other products continue after position ${first + LIST.length - 1}.`);
    if (result.extras.length) {
      console.log(`\nPossible duplicates (also match a list name, left in the remaining block — merge/delete them yourself if they are the same product):`);
      for (const p of result.extras) console.log(`  ${p.name}  [${p.status}]`);
    }
    if (!apply) {
      console.log("\nPreview only. Re-run with --apply to make these changes.");
      return;
    }

    for (const p of toActivate) {
      await Product.updateOne({ _id: p.id }, { $set: { status: "active", soldOut: false, publishedAt: new Date() } });
      await productService.refreshRollup(p.id);
    }

    const created = new Map();
    if (toCreate.length) {
      const store = await Store.findOne({ status: "active" }).sort({ isDefault: -1, createdAt: 1 });
      if (!store) throw new Error("No active store found; refusing to create unstocked products");
      for (const entry of toCreate) {
        const [name, slug, price] = entry;
        const category = await Category.findOne({ slug, status: "active" });
        const base = CATALOG[slug];
        if (!category || !base) {
          console.warn(`Skipped ${name}: category "${slug}" not found.`);
          continue;
        }
        const schema = await resolveCategorySchema(category._id);
        const variant = variantFor(category, schema, { ...base, items: [[name, price]] }, name, 0);
        const description = `${name}.`;
        const product = await productService.createProduct({
          name,
          category: category._id,
          unit: base.unit,
          shortDescription: description,
          description,
          media: [],
          attributes: productAttributes(schema, name),
          status: "draft",
          productType: "simple",
          tags: ["grocery"],
          searchKeywords: norm(name).split(" ").filter(Boolean),
          variants: [variant],
        });
        const v = await Variant.findOne({ product: product._id, status: "active" });
        if (v) {
          await inventoryService.receive(store._id, v._id, OPENING_STOCK, {
            reason: "Opening stock for new catalogue product",
            batchNo: `GRO-${v.sku}`,
            costPrice: variant.costPrice,
          });
        }
        created.set(entry, String(product._id));
        console.log(`created: ${name}`);
      }
    }

    const listed = LIST.map((entry, i) => (result.matches[i] ? result.matches[i].id : created.get(entry))).filter(Boolean);
    const sequence = [...result.frontIds, ...listed, ...result.rest];
    await Product.bulkWrite(
      sequence.map((id, index) => ({ updateOne: { filter: { _id: id }, update: { $set: { sortOrder: index + 1 } } } })),
      { timestamps: false }
    );
    await categoryService.refreshProductCounts();
    console.log(`\nDone. ${listed.length} grocery items placed from position ${first}, ${toCreate.length} created as drafts, ${toActivate.length} re-activated.`);
    if (toCreate.length) console.log("Upload photos for the new drafts, check price / pack size / category, then Save & publish. Restart the backend to refresh the website.");
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { LIST, planGrocery };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
