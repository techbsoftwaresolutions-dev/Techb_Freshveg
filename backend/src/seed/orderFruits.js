/* eslint-disable no-console */
// Orders the whole shop to follow your printed sheet:
//   1. vegetable list items (1 → 58)
//   2. every other vegetable already in the shop, continuing 59, 60 … (no gaps)
//   3. fruit list items, starting right after the last vegetable, in the printed order (Banana first)
//   4. every other fruit, then everything else, each keeping the order it already had.
// Fruit list items that are missing are CREATED as drafts (price, pack size and opening stock
// filled in — you only add the photo and press "Save & publish"). Fruit list products that were
// switched inactive earlier are made active again. Nothing is deleted and no other product is
// made inactive. Safe to run again: it never duplicates, it only re-places.
//
//   node src/seed/orderFruits.js           preview only (changes nothing)
//   node src/seed/orderFruits.js --apply   do it
//   add --list-numbers to put the fruit list at 59 → 101 (the printed numbers) instead, which
//   pushes the other vegetables to 102 onward.
//
// Run orderVegetables.js --apply first if you have not (it creates the missing vegetables).
// Restart the backend afterwards. Prices on newly created products are placeholders.
const { LIST: VEG_LIST, plan, norm } = require("./orderVegetables");

// [name, category slug, price ₹ per kg, [other spellings that mean the same product]]
// Position in this array + 58 = number on the printed list (Banana is 59).
const LIST = [
  ["Banana", "daily-fruits", 60, ["bananas"]],
  ["Yelakki Banana", "daily-fruits", 80, ["yellaki banana", "yalucky banana", "elakki banana"]],
  ["Red Banana", "daily-fruits", 90, []],
  ["Lendhram Banana", "daily-fruits", 70, ["lendra banana", "nendran banana", "nendrapazham"]],
  ["Kashmir Apples", "daily-fruits", 180, ["kashmir apple", "kashmiri apple"]],
  ["Royal Gala Apples", "daily-fruits", 220, ["royal gala apple"]],
  ["Iran Apples", "daily-fruits", 160, ["iran apple", "iranian apple"]],
  ["Watermelon", "seasonal-fruits", 30, ["water melon"]],
  ["Kiran Watermelon", "seasonal-fruits", 35, ["kiran water melon"]],
  ["Muskmelon", "seasonal-fruits", 55, ["musk melon"]],
  ["Tigger Muskmelon", "seasonal-fruits", 60, ["tiger muskmelon", "tiger musk melon", "tigger musk melon"]],
  ["Pineapples", "daily-fruits", 70, ["pineapple", "pinne apple"]],
  ["Sapota", "seasonal-fruits", 55, ["chikoo"]],
  ["Orange", "daily-fruits", 90, ["oranges"]],
  ["Malta Orange", "daily-fruits", 110, ["malta oranges"]],
  ["Guava", "daily-fruits", 60, ["guavas", "gvava"]],
  ["Thai Pink Guava", "exotic-fruits", 90, []],
  ["Baby Shimla Apples", "daily-fruits", 180, ["baby shimla apple", "shimla apple"]],
  ["Kiwi", "exotic-fruits", 400, ["kiwi fruit", "chilean green kiwi", "green kiwi"]],
  ["Pomegranate", "daily-fruits", 140, ["pomegranates"]],
  ["Papaya", "daily-fruits", 50, []],
  ["Dragon Fruit Red", "exotic-fruits", 200, ["dragon fruit red flesh", "red dragon fruit", "dragon fruit"]],
  ["Green Seedless Grapes", "daily-fruits", 120, ["green grapes seedless"]],
  ["Green Seeded Grapes", "daily-fruits", 100, ["green grapes"]],
  ["Black Seeded Grapes", "daily-fruits", 110, []],
  ["Black Seedless Grapes", "daily-fruits", 130, []],
  ["Black Paneer Grapes", "daily-fruits", 100, ["black panneer grapes", "paneer grapes"]],
  ["Sweet Lemon", "daily-fruits", 70, ["mosambi", "musambi", "sweet lime"]],
  ["Mango Badami", "seasonal-fruits", 100, ["badami mango"]],
  ["Mango Bangenapalli", "seasonal-fruits", 90, ["bangenapalli mango", "banganapalli mango", "mango banganapalli"]],
  ["Mango Sindhura", "seasonal-fruits", 90, ["sindhura mango"]],
  ["Mango Alphanso", "seasonal-fruits", 250, ["mango alphonso", "alphonso mango", "alphanso mango"]],
  ["Avacado", "exotic-fruits", 450, ["avocado", "hass avocado", "hass avocada"]],
  ["Strawberry", "exotic-fruits", 220, ["strawberries"]],
  ["Green Apples", "daily-fruits", 200, ["green apple"]],
  ["Lichi", "exotic-fruits", 240, ["litchi", "lychee"]],
  ["Pears", "exotic-fruits", 120, ["pear"]],
  ["Fig", "seasonal-fruits", 300, ["figs", "fresh figs"]],
  ["Jackfruit", "seasonal-fruits", 70, ["jack fruit"]],
  ["Starfruit", "seasonal-fruits", 100, ["star fruit"]],
  ["Jamun", "seasonal-fruits", 160, ["jamun fruit", "java plum"]],
  ["Indian Pear", "seasonal-fruits", 90, []],
  ["Ooty Apples", "daily-fruits", 200, ["ooty apple"]],
];
const FIRST_NUMBER = VEG_LIST.length + 1; // 59
const FRUIT_SLUGS = ["daily-fruits", "exotic-fruits", "seasonal-fruits"];
const VEG_SLUGS = ["root-vegetables", "green-vegetables", "exotic-vegetables", "green-leafy", "cut-vegetables"];

/**
 * Pure planning step (no database). products: current display order, each
 * { id, name, status, soldOut, isVeg, isFruit }.
 * Returns the vegetable matches, fruit matches, and the final id order.
 */
function planAll(products) {
  const veg = plan(products, VEG_LIST);
  const vegTaken = new Set(veg.listed);
  const fruit = plan(
    products.filter((p) => !vegTaken.has(p.id)).map((p) => ({ ...p, isVeg: p.isFruit })),
    LIST
  );
  const taken = new Set([...veg.listed, ...fruit.listed]);
  const left = products.filter((p) => !taken.has(p.id));
  return {
    veg,
    fruit,
    remainingVeg: left.filter((p) => p.isVeg).map((p) => p.id),
    remainingFruit: left.filter((p) => !p.isVeg && p.isFruit).map((p) => p.id),
    rest: left.filter((p) => !p.isVeg && !p.isFruit).map((p) => p.id),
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
  const { CATALOG, productAttributes, variantFor, OPENING_STOCK } = require("./addDailyProducts");

  await connectDb();
  try {
    const apply = process.argv.includes("--apply");
    const afterAllVeg = !process.argv.includes("--list-numbers");
    const cats = await Category.find({ slug: { $in: [...VEG_SLUGS, ...FRUIT_SLUGS] } }).select("slug").lean();
    const idsOf = (slugs) => new Set(cats.filter((c) => slugs.includes(c.slug)).map((c) => String(c._id)));
    const vegIds = idsOf(VEG_SLUGS);
    const fruitIds = idsOf(FRUIT_SLUGS);
    const inSet = (set, p) => set.has(String(p.category)) || (p.categoryPath || []).some((c) => set.has(String(c)));

    const rows = await Product.find({ status: { $ne: "archived" } })
      .sort({ sortOrder: 1, createdAt: -1, _id: 1 })
      .select("name status soldOut category categoryPath")
      .lean();
    const products = rows.map((p) => ({
      id: String(p._id),
      name: p.name,
      status: p.status,
      soldOut: !!p.soldOut,
      isVeg: inSet(vegIds, p),
      isFruit: inSet(fruitIds, p),
    }));

    const result = planAll(products);
    const fruitMatches = result.fruit.matches;
    const toCreate = LIST.filter((_, i) => !fruitMatches[i]);
    const toActivate = fruitMatches.filter((p) => p && p.status !== "draft" && !(p.status === "active" && !p.soldOut));
    const vegMissing = VEG_LIST.filter((_, i) => !result.veg.matches[i]).length;

    console.log(`Fruit list: ${LIST.length} items — ${LIST.length - toCreate.length} already in the shop, ${toCreate.length} missing.`);
    if (vegMissing) console.log(`(Note: ${vegMissing} vegetable list items are still missing — run orderVegetables.js --apply first.)`);
    console.log("\nORDER (list number → product in shop):");
    const firstFruit = afterAllVeg ? VEG_LIST.length + result.remainingVeg.length + 1 : FIRST_NUMBER;
    LIST.forEach((entry, i) => {
      const p = fruitMatches[i];
      const tag = p ? (toActivate.includes(p) ? `  [${p.status}${p.soldOut ? ", sold out" : ""} → will be ACTIVE]` : p.status === "draft" ? "  [draft]" : "") : "";
      console.log(`  ${String(firstFruit + i).padStart(3)}. ${entry[0]}  →  ${p ? `"${p.name}"${tag}` : `NEW (${entry[1]}, ₹${entry[2]})`}`);
    });
    if (afterAllVeg) {
      console.log(`\nFruits start AFTER all vegetables: list 1-${VEG_LIST.length}, ${result.remainingVeg.length} other vegetables, then the fruit list from position ${VEG_LIST.length + result.remainingVeg.length + 1}, then ${result.remainingFruit.length} other fruits and ${result.rest.length} other products.`);
    } else {
      console.log(`\nThen ${result.remainingVeg.length} other vegetables, ${result.remainingFruit.length} other fruits and ${result.rest.length} other products continue after position ${FIRST_NUMBER + LIST.length - 1}.`);
    }
    if (result.fruit.extras.length) {
      console.log(`\nPossible duplicates (also match a list name, left in the "other fruits" block — merge/delete them yourself if they are the same product):`);
      for (const p of result.fruit.extras) console.log(`  ${p.name}  [${p.status}]`);
    }
    const others = products.filter((p) => result.remainingFruit.includes(p.id));
    if (others.length) console.log(`\nOther fruits (continue after the list): ${others.map((p) => p.name).join(", ")}`);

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
          tags: ["fruits"],
          searchKeywords: norm(name).split(" ").filter(Boolean),
          variants: [variant],
        });
        const v = await Variant.findOne({ product: product._id, status: "active" });
        if (v) {
          await inventoryService.receive(store._id, v._id, OPENING_STOCK, {
            reason: "Opening stock for new catalogue product",
            batchNo: `FRU-${v.sku}`,
            costPrice: variant.costPrice,
          });
        }
        created.set(entry, String(product._id));
        console.log(`created: ${name}`);
      }
    }

    const fruitListed = LIST.map((entry, i) => (fruitMatches[i] ? fruitMatches[i].id : created.get(entry))).filter(Boolean);
    const sequence = afterAllVeg
      ? [...result.veg.listed, ...result.remainingVeg, ...fruitListed, ...result.remainingFruit, ...result.rest]
      : [...result.veg.listed, ...fruitListed, ...result.remainingVeg, ...result.remainingFruit, ...result.rest];
    await Product.bulkWrite(
      sequence.map((id, index) => ({ updateOne: { filter: { _id: id }, update: { $set: { sortOrder: index + 1 } } } })),
      { timestamps: false }
    );
    await categoryService.refreshProductCounts();
    console.log(`\nDone. ${fruitListed.length} fruit list items placed after the vegetables, ${toCreate.length} created as drafts, ${toActivate.length} re-activated.`);
    if (toCreate.length) console.log("Upload photos for the new drafts, check price / pack size, then Save & publish. Restart the backend to refresh the website.");
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { LIST, planAll };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
