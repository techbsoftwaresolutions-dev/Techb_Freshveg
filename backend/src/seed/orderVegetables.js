/* eslint-disable no-console */
// Puts the vegetables in the SAME ORDER as the printed vegetable list (1 → 58):
//   1. every list item that already exists in the shop is moved to its list position
//      (matched by name / spelling variants, so nothing is duplicated),
//   2. list items that are missing are CREATED as drafts (price, pack size and
//      opening stock filled in — you only add the photo and press "Save & publish"),
//   3. every OTHER vegetable product already in the shop continues after the list,
//      in the order it already had,
//   4. products that were switched inactive earlier but are on this list are made
//      active again. Nothing is deleted and no other product is made inactive.
//
//   node src/seed/orderVegetables.js           preview only (changes nothing)
//   node src/seed/orderVegetables.js --apply   do it
//
// Order is saved in the same `sortOrder` the admin Products page (drag / "move to
// position") uses, so it also shows on the website. Restart the backend afterwards.
// Prices on newly created products are placeholders — check them before publishing.

// [name, category slug, price ₹ per pack, [other spellings that mean the same product]]
// Position in this array = number on the printed list.
const LIST = [
  ["Onion", "root-vegetables", 40, ["onions", "fresh onions"]],
  ["Potato", "root-vegetables", 35, ["potatoes"]],
  ["Baby Potato", "root-vegetables", 50, []],
  ["Sweet Potato", "root-vegetables", 45, ["seet potato"]],
  ["Garlic", "root-vegetables", 120, ["fresh garlic"]],
  ["Ginger", "root-vegetables", 90, []],
  ["Tomato", "green-vegetables", 35, ["tomatoes", "local tomato"]],
  ["Hybrid Tomato", "green-vegetables", 40, ["tomato hybrid"]],
  ["Carrot", "root-vegetables", 50, []],
  ["Ooty Carrot", "root-vegetables", 70, []],
  ["Beetroot", "root-vegetables", 40, ["fresh beetroot"]],
  ["Radish", "root-vegetables", 30, ["fresh radish"]],
  ["Green Chilli", "green-vegetables", 55, ["green chille", "green chilly"]],
  ["Capsicum", "green-vegetables", 70, ["green capsicum"]],
  ["Chilli Bajji", "green-vegetables", 60, ["bajji chilli", "bajji chili", "chilli bhajji"]],
  ["Cucumber", "green-vegetables", 35, ["local cucumber"]],
  ["English Cucumber", "exotic-vegetables", 60, []],
  ["Amla", "green-vegetables", 65, ["amala"]],
  ["Lemon", "green-vegetables", 80, []],
  ["Raw Banana", "green-vegetables", 35, []],
  ["Bottle Gourd", "green-vegetables", 35, ["bottle guard"]],
  ["Drumstick", "green-vegetables", 80, ["drum stick"]],
  ["Sweet Corn", "green-vegetables", 60, []],
  ["Baby Corn", "exotic-vegetables", 100, []],
  ["Beans", "green-vegetables", 60, ["fresh green beans", "green beans"]],
  ["Balli Beans", "green-vegetables", 70, ["bali beans"]],
  ["Green Long Brinjal", "green-vegetables", 45, []],
  ["Worry Brinjal", "green-vegetables", 50, ["varikatrikai"]],
  ["Ladies Finger", "green-vegetables", 45, ["lady's finger", "ladys finger", "lady finger", "okra"]],
  ["Sweet Pumpkin", "green-vegetables", 35, ["pumpkin"]],
  ["White Pumpkin", "green-vegetables", 30, ["ash gourd"]],
  ["Green Peas", "green-vegetables", 90, ["fresh green peas"]],
  ["Cowpea Beans", "green-vegetables", 60, ["cowpca beans", "cowpea"]],
  ["Cauliflower", "green-vegetables", 40, []],
  ["Cabbage", "green-vegetables", 35, []],
  ["Broccoli", "exotic-vegetables", 90, []],
  ["Bharat Brinjal", "green-vegetables", 50, ["bharta brinjal", "bharta baingan"]],
  ["Parwal", "green-vegetables", 80, ["pointed gourd"]],
  ["Spring Onion", "green-leafy", 30, []],
  ["Ridge Gourd", "green-vegetables", 50, ["ridge guard"]],
  ["Snake Gourd", "green-vegetables", 45, ["snake guard"]],
  ["Chow Chow", "green-vegetables", 45, ["chayote"]],
  ["Coccinia", "green-vegetables", 50, ["ivy gourd", "tindora"]],
  ["Knol Khol", "green-vegetables", 45, ["knol knol", "kohlrabi"]],
  ["Raw Mango", "green-vegetables", 60, []],
  ["Coconut", "green-vegetables", 35, []],
  ["Red Capsicum", "exotic-vegetables", 150, []],
  ["Yellow Capsicum", "exotic-vegetables", 150, []],
  ["Bitter Gourd", "green-vegetables", 55, ["bitter guard", "bitter melon"]],
  ["Bitter Gourd Mini", "green-vegetables", 70, ["mini bitter gourd"]],
  ["Broad Beans", "green-vegetables", 70, []],
  ["Hyacinth Beans", "green-vegetables", 80, ["field beans", "avarekai"]],
  ["Mushroom", "exotic-vegetables", 80, ["mushrooms", "button mushroom"]],
  ["Seed Beans", "green-vegetables", 80, []],
  ["Cluster Beans", "green-vegetables", 60, []],
  ["Flat Beans", "green-vegetables", 70, []],
  ["Pigeon Beans", "green-vegetables", 90, []],
  ["Peanuts", "green-vegetables", 100, ["groundnut", "groundnuts", "peanut"]],
];

// Categories that count as "vegetables" for the "remaining vegetables continue after the list" block.
const VEG_SLUGS = ["root-vegetables", "green-vegetables", "exotic-vegetables", "green-leafy", "cut-vegetables"];

const norm = (v) =>
  String(v || "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^fresh /, "");

/**
 * Pure planning step (no database).
 * products: [{ id, name, status, soldOut, isVeg }] already in the shop's current display order.
 * Returns { matches: [entry index -> product | null], extras: products matching a list name
 * that were not picked (possible duplicates), order: ids with the list first, then remaining veg, then the rest }.
 */
function plan(products, list = LIST) {
  const taken = new Set();
  const matches = list.map(() => null);

  // Exact name first (so "Tomato" never steals "Hybrid Tomato"), then alternate spellings.
  const passes = [(entry) => [entry[0]], (entry) => entry[3]];
  for (const keysOf of passes) {
    list.forEach((entry, i) => {
      if (matches[i]) return;
      const keys = new Set(keysOf(entry).map(norm));
      const hit = products.find((p) => !taken.has(p.id) && keys.has(norm(p.name)));
      if (hit) {
        matches[i] = hit;
        taken.add(hit.id);
      }
    });
  }

  const allKeys = new Map();
  list.forEach((entry, i) => [entry[0], ...entry[3]].forEach((n) => allKeys.set(norm(n), i)));
  const extras = products.filter((p) => !taken.has(p.id) && allKeys.has(norm(p.name)));

  const listed = matches.filter(Boolean).map((p) => p.id);
  const remainingVeg = products.filter((p) => !taken.has(p.id) && p.isVeg).map((p) => p.id);
  const rest = products.filter((p) => !taken.has(p.id) && !p.isVeg).map((p) => p.id);
  return { matches, extras, listed, remainingVeg, rest };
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
  const { CATALOG, productAttributes, variantFor, OPENING_STOCK } = require("./addDailyProducts");

  await connectDb();
  try {
    const apply = process.argv.includes("--apply");
    const vegCategories = await Category.find({ slug: { $in: VEG_SLUGS } }).select("_id").lean();
    const vegIds = new Set(vegCategories.map((c) => String(c._id)));

    // Current display order, exactly as the admin Products page sorts it.
    const rows = await Product.find({ status: { $ne: "archived" } })
      .sort({ sortOrder: 1, createdAt: -1, _id: 1 })
      .select("name status soldOut category categoryPath")
      .lean();
    const products = rows.map((p) => ({
      id: String(p._id),
      name: p.name,
      status: p.status,
      soldOut: !!p.soldOut,
      isVeg: vegIds.has(String(p.category)) || (p.categoryPath || []).some((c) => vegIds.has(String(c))),
    }));

    const result = plan(products);
    const toCreate = LIST.filter((_, i) => !result.matches[i]);
    // Inactive (hidden / sold out) list products come back. Drafts stay drafts.
    const toActivate = result.matches.filter((p) => p && p.status !== "draft" && !(p.status === "active" && !p.soldOut));

    console.log(`Vegetable list: ${LIST.length} items — ${LIST.length - toCreate.length} already in the shop, ${toCreate.length} missing.\n`);
    console.log("ORDER (list number → product in shop):");
    LIST.forEach((entry, i) => {
      const p = result.matches[i];
      const tag = p ? (toActivate.includes(p) ? `  [${p.status}${p.soldOut ? ", sold out" : ""} → will be ACTIVE]` : p.status === "draft" ? "  [draft]" : "") : "";
      console.log(`  ${String(i + 1).padStart(2)}. ${entry[0]}  →  ${p ? `"${p.name}"${tag}` : `NEW (${entry[1]}, ₹${entry[2]})`}`);
    });
    console.log(`\nThen ${result.remainingVeg.length} other vegetable products continue after position ${LIST.length}.`);
    if (result.extras.length) {
      console.log(`\nPossible duplicates (also match a list name, left in the "remaining" block — merge/delete them yourself if they are the same product):`);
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

    // Create the missing ones (as drafts) and remember their ids by list position.
    const createdAt = new Map();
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
        const description = `Fresh ${name}.`;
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
          tags: ["vegetables"],
          searchKeywords: norm(name).split(" ").filter(Boolean),
          variants: [variant],
        });
        const v = await Variant.findOne({ product: product._id, status: "active" });
        if (v) {
          await inventoryService.receive(store._id, v._id, OPENING_STOCK, {
            reason: "Opening stock for new catalogue product",
            batchNo: `VEG-${v.sku}`,
            costPrice: variant.costPrice,
          });
        }
        createdAt.set(entry, String(product._id));
        console.log(`created: ${name}`);
      }
    }

    // Final order: the list (1 → 58, existing or just created), then the remaining vegetables, then the rest.
    const listed = LIST.map((entry, i) => (result.matches[i] ? result.matches[i].id : createdAt.get(entry))).filter(Boolean);
    const sequence = [...listed, ...result.remainingVeg, ...result.rest];
    await Product.bulkWrite(
      sequence.map((id, index) => ({ updateOne: { filter: { _id: id }, update: { $set: { sortOrder: index + 1 } } } })),
      { timestamps: false }
    );
    // Anything created by someone else while this ran keeps working: it has no sortOrder and sorts first.
    await categoryService.refreshProductCounts();
    console.log(`\nDone. ${listed.length} list items placed first, ${toCreate.length} created as drafts, ${toActivate.length} re-activated.`);
    if (toCreate.length) console.log("Upload photos for the new drafts, check price / pack size, then Save & publish. Restart the backend to refresh the website.");
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { LIST, plan, norm };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
