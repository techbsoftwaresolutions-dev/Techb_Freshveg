// One-off: set every product's unit from its default variant's pack size
// (products saved before the unit followed the variants still say "pcs").
// Safe to run more than once — it only recomputes the derived fields.
//
//   npm run sync:product-units
const mongoose = require("mongoose");
const { connectDb } = require("../config/db");
const Product = require("../modules/catalog/product.model");
const { refreshRollup } = require("../modules/catalog/product.service");

(async () => {
  await connectDb();
  const ids = await Product.find({}).distinct("_id");
  let changed = 0;
  for (const id of ids) {
    const before = await Product.findById(id).select("unit").lean();
    const after = await refreshRollup(id);
    if (after && after.unit !== before?.unit) changed += 1;
  }
  console.log(`Checked ${ids.length} products; unit updated on ${changed}.`);
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
