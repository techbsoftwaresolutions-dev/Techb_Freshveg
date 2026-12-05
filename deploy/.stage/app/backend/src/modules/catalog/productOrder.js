// Where a NEW product lands in the saved display order (the `sortOrder` the admin
// Products page and the website both use).
//
// Without this a new product has no sortOrder and jumps to position 1. Instead it is
// appended to the end of its section, so the list stays the way it was arranged:
//   - a new vegetable goes after the last vegetable  (e.g. position 94),
//   - a new fruit goes after the last fruit          (the end of the fruit block),
//   - any other product goes after the last product in its own category,
//     or at the very end when its category is empty.
const Category = require("./category.model");
const Product = require("./product.model");

// Same order the Products list is sorted by.
const PRODUCT_ORDER = { sortOrder: 1, createdAt: -1, _id: 1 };

// "veg" / "fruit" from category slugs, leaf first. A slug that mentions both
// ("fruits-vegetables") says nothing, so the search moves up to a more specific one.
function sectionOf(slugsLeafFirst) {
  for (const slug of slugsLeafFirst) {
    const veg = /vegetable|leafy|greens/.test(slug);
    const fruit = /fruit/.test(slug);
    if (veg !== fruit) return veg ? "veg" : "fruit";
  }
  return null;
}

async function placeNewProduct(productId) {
  const id = String(productId);
  const [cats, rows] = await Promise.all([
    Category.find().select("slug").lean(),
    Product.find({ status: { $ne: "archived" } }).sort(PRODUCT_ORDER).select("category categoryPath").lean(),
  ]);
  const slugOf = new Map(cats.map((c) => [String(c._id), c.slug || ""]));
  const keyOf = (p) => {
    // categoryPath is root → leaf, so read it backwards for leaf first.
    const leafFirst = [...(p.categoryPath || [])].reverse().map((c) => slugOf.get(String(c)) || "");
    return sectionOf(leafFirst) || `cat:${p.category}`;
  };

  const mine = rows.find((p) => String(p._id) === id);
  if (!mine) return;
  const key = keyOf(mine);
  const others = rows.filter((p) => String(p._id) !== id);

  let at = -1;
  others.forEach((p, i) => {
    if (keyOf(p) === key) at = i;
  });
  const sequence = others.map((p) => String(p._id));
  // Right after the last product of the same section; at the very end when there is none.
  sequence.splice(at === -1 ? sequence.length : at + 1, 0, id);

  await Product.bulkWrite(
    sequence.map((pid, index) => ({ updateOne: { filter: { _id: pid }, update: { $set: { sortOrder: index + 1 } } } })),
    { timestamps: false }
  );
}

module.exports = { placeNewProduct, sectionOf, PRODUCT_ORDER };
