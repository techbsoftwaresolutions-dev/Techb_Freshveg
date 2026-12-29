// "Combo Offers" is a category like any other (admin → Categories), with one
// rule that keeps it and the product's Offer dropdown in step:
//
//   - a product filed under Combo Offers is a combo offer, and
//   - a product marked "Combo offer" is listed under Combo Offers too, while
//     staying in its own category (Grocery, Fresh Vegetables…).
//
// The second is done by adding Combo Offers to the product's categoryPath, which
// every list, count and filter already reads — so the admin, the website and the
// customer app all agree without knowing about combos.
const Category = require("./category.model");

const COMBO_SLUG = "combo-offers";

const comboCategory = () => Category.findOne({ slug: COMBO_SLUG }).select("_id").lean();

// Sets the product's categoryPath (and, inside Combo Offers, its offer kind).
// The caller saves. Returns whether the path changed.
async function applyComboRule(product) {
  const [category, combo] = await Promise.all([
    Category.findById(product.category).select("ancestors").lean(),
    comboCategory(),
  ]);
  if (!category) return false;

  const path = [...(category.ancestors || []), category._id].map(String);
  if (combo) {
    const comboId = String(combo._id);
    if (path.includes(comboId) && !product.offer?.kind) {
      product.offer = { kind: "combo", title: product.offer?.title || product.name.slice(0, 60), details: product.offer?.details || "" };
    }
    if (product.offer?.kind === "combo" && !path.includes(comboId)) path.push(comboId);
  }

  const changed = path.join() !== (product.categoryPath || []).map(String).join();
  if (changed) product.categoryPath = path;
  return changed;
}

module.exports = { COMBO_SLUG, comboCategory, applyComboRule };
