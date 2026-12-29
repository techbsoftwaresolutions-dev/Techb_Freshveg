const express = require("express");
const asyncHandler = require("../../core/asyncHandler");
const ApiError = require("../../core/ApiError");
const { paginate, escapeRegex } = require("../../core/query");
const { requireAuth, requirePermission } = require("../../middleware/auth");

const Attribute = require("./attribute.model");
const Category = require("./category.model");
const Brand = require("./brand.model");
const Product = require("./product.model");
const Variant = require("./variant.model");

const categoryService = require("./category.service");
const productService = require("./product.service");
const { resolveStore } = require("./cardDetails.service");
const { applyComboRule } = require("./comboCategory");
const inventoryService = require("../inventory/inventory.service");
const { placeNewProduct } = require("./productOrder");
const audit = require("../audit/audit.service");
const { resolveCategorySchema } = require("./schema.service");
const { FEATURES } = require("./featureRegistry");
const { uniqueSlug } = require("../../core/slugify");

const router = express.Router();

// Everything in this file is admin-side. The storefront reads the same data
// through its own router, which never exposes cost price or draft records.
router.use(requireAuth);

const canView = requirePermission("catalog.view");
const canManage = requirePermission("catalog.manage");

// ---------------------------------------------------------------- translate

// English → Tamil for a product name (the admin's "Tamil name" box).
const { translateText, transliterate } = require("../../core/translate");

router.get(
  "/translate",
  canManage,
  asyncHandler(async (req, res) => {
    const text = String(req.query.text || "").trim().slice(0, 200);
    const to = /^[a-z]{2}$/.test(req.query.to || "") ? req.query.to : "ta";
    if (!text) throw ApiError.badRequest("Nothing to translate");
    const result = await translateText(text, to);
    if (!result) throw new ApiError(502, "Couldn't translate right now. Type the Tamil name instead.");
    res.json({ success: true, text: result });
  })
);

// Tamil script → Tanglish for the admin's "Tanglish name" box:
// வெங்காயம் → vengaayam.
router.get(
  "/tanglish",
  canManage,
  asyncHandler(async (req, res) => {
    const { toTanglish } = require("../../core/tanglish");
    res.json({ success: true, text: toTanglish(String(req.query.text || "").slice(0, 200)) });
  })
);

// Tamil typed in English letters → Tamil script, with choices:
// "sakkaravalli kizhangu" → சக்கரவள்ளி கிழங்கு, சக்கரவல்லி கிழங்கு, …
router.get(
  "/transliterate",
  canManage,
  asyncHandler(async (req, res) => {
    const text = String(req.query.text || "").trim().slice(0, 200);
    if (!text) throw ApiError.badRequest("Nothing to convert");
    let options = [];
    try {
      options = await transliterate(text, "ta", 5);
    } catch { /* offline */ }
    if (!options.length) throw new ApiError(502, "Couldn't convert right now. Try again.");
    res.json({ success: true, options });
  })
);

// ---------------------------------------------------------------- attributes

router.get(
  "/attributes",
  canView,
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.scope) filter.scope = req.query.scope;
    if (req.query.search) {
      const rx = new RegExp(escapeRegex(req.query.search), "i");
      filter.$or = [{ name: rx }, { code: rx }];
    }
    const result = await paginate(Attribute, filter, req.query, { defaultSort: { group: 1, seq: 1 } });
    res.json({ success: true, ...result });
  })
);

router.get(
  "/attributes/input-types",
  canView,
  asyncHandler(async (_req, res) => {
    res.json({ success: true, inputTypes: Attribute.INPUT_TYPES });
  })
);

router.post(
  "/attributes",
  canManage,
  asyncHandler(async (req, res) => {
    const attribute = await Attribute.create(req.body);
    res.status(201).json({ success: true, attribute });
  })
);

router.patch(
  "/attributes/:id",
  canManage,
  asyncHandler(async (req, res) => {
    const attribute = await Attribute.findById(req.params.id);
    if (!attribute) throw ApiError.notFound("Attribute not found");
    // The code is what product documents are keyed by; changing it would
    // silently orphan every stored value.
    delete req.body.code;
    Object.assign(attribute, req.body);
    await attribute.save();
    res.json({ success: true, attribute });
  })
);

// One choice added from inside a dropdown on the product form ("+ Add Copper").
// A single push rather than a rewrite of the whole list, so two people adding
// at once keep both choices. Adding a name that exists returns that choice.
router.post(
  "/attributes/:id/options",
  canManage,
  asyncHandler(async (req, res) => {
    const label = String(req.body.label || "").trim().replace(/\s+/g, " ");
    if (!label) throw ApiError.badRequest("Type a name first");
    if (label.length > 60) throw ApiError.badRequest("Keep the name under 60 characters");
    const attribute = await Attribute.findById(req.params.id);
    if (!attribute) throw ApiError.notFound("Attribute not found");
    const isChoice = ["select", "multiselect"].includes(attribute.inputType) || attribute.options.length > 0;
    if (!isChoice) throw ApiError.badRequest(`${attribute.name} is not a list of choices`);

    const same = attribute.options.find((o) => o.label.toLowerCase() === label.toLowerCase());
    if (same) return res.json({ success: true, option: same });

    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "option";
    const taken = new Set(attribute.options.map((o) => o.value));
    let value = base;
    for (let n = 2; taken.has(value); n += 1) value = `${base}_${n}`;
    const seq = attribute.options.reduce((max, o) => Math.max(max, o.seq || 0), 0) + 1;
    const option = { value, label, hex: "", image: "", seq };

    const result = await Attribute.updateOne(
      { _id: attribute._id, "options.value": { $ne: value } },
      { $push: { options: option } }
    );
    if (!result.modifiedCount) throw ApiError.conflict("Someone just added this. Reload and pick it from the list.");
    return res.status(201).json({ success: true, option });
  })
);

// Rename a choice. Only its label changes: products store its value.
router.patch(
  "/attributes/:id/options",
  canManage,
  asyncHandler(async (req, res) => {
    const value = String(req.body.value || "");
    const label = String(req.body.label || "").trim().replace(/\s+/g, " ");
    if (!label) throw ApiError.badRequest("Type a name first");
    if (label.length > 60) throw ApiError.badRequest("Keep the name under 60 characters");
    const attribute = await Attribute.findById(req.params.id);
    if (!attribute) throw ApiError.notFound("Attribute not found");
    const option = attribute.options.find((o) => o.value === value);
    if (!option) throw ApiError.notFound("This choice no longer exists");
    if (attribute.options.some((o) => o.value !== value && o.label.toLowerCase() === label.toLowerCase())) {
      throw ApiError.conflict(`"${label}" is already in the list`);
    }
    await Attribute.updateOne({ _id: attribute._id, "options.value": value }, { $set: { "options.$.label": label } });
    // Packs keep a copy of the label of the choice they were split by.
    await Variant.updateMany(
      { axisValues: { $elemMatch: { code: attribute.code, value } } },
      { $set: { "axisValues.$[a].label": label } },
      { arrayFilters: [{ "a.code": attribute.code, "a.value": value }] }
    );
    option.label = label;
    res.json({ success: true, option });
  })
);

// Remove a choice, unless a product still uses it: that product could no
// longer be saved with a value missing from the list.
router.delete(
  "/attributes/:id/options/:value",
  canManage,
  asyncHandler(async (req, res) => {
    const { value } = req.params;
    const attribute = await Attribute.findById(req.params.id);
    if (!attribute) throw ApiError.notFound("Attribute not found");
    const option = attribute.options.find((o) => o.value === value);
    if (!option) return res.json({ success: true });
    if (attribute.options.length === 1) {
      throw ApiError.badRequest("This is the only choice in the list. Add another one before removing it.");
    }

    const key = `attributes.${attribute.code}`;
    const variantProducts = await Variant.distinct("product", {
      status: { $ne: "archived" },
      $or: [{ axisValues: { $elemMatch: { code: attribute.code, value } } }, { [key]: value }],
    });
    const using = { status: { $ne: "archived" }, $or: [{ _id: { $in: variantProducts } }, { [key]: value }] };
    const count = await Product.countDocuments(using);
    if (count) {
      const sample = await Product.find(using).select("name").limit(3).lean();
      const names = sample.map((p) => p.name).join(", ");
      throw ApiError.conflict(
        `"${option.label}" is used by ${count} product${count === 1 ? "" : "s"}: ${names}${count > sample.length ? "…" : ""}. Change ${count === 1 ? "it" : "them"} first.`
      );
    }
    const defaulting = await Category.findOne({
      attributeBindings: { $elemMatch: { attribute: attribute._id, defaultValue: value } },
    }).select("name");
    if (defaulting) throw ApiError.conflict(`"${option.label}" is the default for ${defaulting.name}. Change that first.`);

    await Attribute.updateOne({ _id: attribute._id }, { $pull: { options: { value } } });
    return res.json({ success: true });
  })
);

router.delete(
  "/attributes/:id",
  canManage,
  asyncHandler(async (req, res) => {
    const inUse = await Category.countDocuments({ "attributeBindings.attribute": req.params.id });
    if (inUse) {
      throw ApiError.conflict(`This attribute is bound to ${inUse} categor${inUse === 1 ? "y" : "ies"}. Unbind it first.`);
    }
    // Archived rather than removed, so historic product values still resolve.
    await Attribute.findByIdAndUpdate(req.params.id, { status: "archived" });
    res.json({ success: true });
  })
);

// ---------------------------------------------------------------- categories

router.get(
  "/categories/tree",
  canView,
  asyncHandler(async (req, res) => {
    const tree = await categoryService.buildTree({
      status: req.query.status || "all",
      rootId: req.query.root || null,
    });
    res.json({ success: true, tree });
  })
);

// The registry the admin renders its feature switches from — so a new
// capability appears in the UI as soon as it exists in the engine.
router.get(
  "/categories/features",
  canView,
  asyncHandler(async (_req, res) => {
    res.json({
      success: true,
      features: Object.entries(FEATURES).map(([key, def]) => ({ key, ...def })),
    });
  })
);

router.get(
  "/categories",
  canView,
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.parent) filter.parent = req.query.parent === "root" ? null : req.query.parent;
    if (req.query.level !== undefined) filter.level = Number(req.query.level);
    if (req.query.search) filter.name = new RegExp(escapeRegex(req.query.search), "i");

    const result = await paginate(Category, filter, req.query, { defaultSort: { level: 1, seq: 1 } });
    res.json({ success: true, ...result });
  })
);

// The resolved form schema for a category — the endpoint the admin product
// form and the storefront filter bar are both built from.
router.get(
  "/categories/:id/schema",
  canView,
  asyncHandler(async (req, res) => {
    const schema = await resolveCategorySchema(req.params.id);
    res.json({ success: true, ...schema });
  })
);

router.get(
  "/categories/:id",
  canView,
  asyncHandler(async (req, res) => {
    const category = await Category.findById(req.params.id).populate("attributeBindings.attribute");
    if (!category) throw ApiError.notFound("Category not found");
    res.json({ success: true, category });
  })
);

router.post(
  "/categories",
  canManage,
  asyncHandler(async (req, res) => {
    const category = await categoryService.createCategory(req.body);
    res.status(201).json({ success: true, category });
  })
);

router.patch(
  "/categories/:id",
  canManage,
  asyncHandler(async (req, res) => {
    const category = await categoryService.updateCategory(req.params.id, req.body);
    res.json({ success: true, category });
  })
);

// Binding an attribute to a category is the whole "new category without a
// rebuild" story, so it gets its own endpoint rather than being buried in a
// PATCH body.
router.post(
  "/categories/:id/attributes",
  canManage,
  asyncHandler(async (req, res) => {
    const category = await Category.findById(req.params.id);
    if (!category) throw ApiError.notFound("Category not found");

    const attribute = await Attribute.findById(req.body.attribute);
    if (!attribute) throw ApiError.badRequest("Attribute not found");

    const existing = category.attributeBindings.find(
      (b) => String(b.attribute) === String(req.body.attribute)
    );
    if (existing) Object.assign(existing, req.body);
    else category.attributeBindings.push(req.body);

    await category.save();
    const schema = await resolveCategorySchema(category._id);
    res.json({ success: true, category, schema });
  })
);

router.delete(
  "/categories/:id/attributes/:attributeId",
  canManage,
  asyncHandler(async (req, res) => {
    const category = await Category.findById(req.params.id);
    if (!category) throw ApiError.notFound("Category not found");

    category.attributeBindings = category.attributeBindings.filter(
      (b) => String(b.attribute) !== String(req.params.attributeId)
    );
    await category.save();
    res.json({ success: true, category });
  })
);

router.delete(
  "/categories/:id",
  canManage,
  asyncHandler(async (req, res) => {
    await categoryService.deleteCategory(req.params.id);
    res.json({ success: true });
  })
);

// ---------------------------------------------------------------- brands

router.get(
  "/brands",
  canView,
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.category) filter.categories = req.query.category;
    if (req.query.search) filter.name = new RegExp(escapeRegex(req.query.search), "i");
    const result = await paginate(Brand, filter, req.query, { defaultSort: { seq: 1, name: 1 } });
    res.json({ success: true, ...result });
  })
);

router.post(
  "/brands",
  canManage,
  asyncHandler(async (req, res) => {
    const slug = await uniqueSlug(Brand, req.body.slug || req.body.name);
    const brand = await Brand.create({ ...req.body, slug });
    res.status(201).json({ success: true, brand });
  })
);

router.patch(
  "/brands/:id",
  canManage,
  asyncHandler(async (req, res) => {
    const brand = await Brand.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!brand) throw ApiError.notFound("Brand not found");
    res.json({ success: true, brand });
  })
);

router.delete(
  "/brands/:id",
  canManage,
  asyncHandler(async (req, res) => {
    // A brand isn't order-critical the way a product is — nothing downstream
    // points straight at it — so, unlike a product, it can actually be
    // removed rather than only archived. The one thing that has to hold is
    // that no live product is still filed under it when it goes, the same
    // rule a category delete already enforces.
    const productCount = await Product.countDocuments({ brand: req.params.id, status: { $ne: "archived" } });
    if (productCount) {
      const sample = await Product.find({ brand: req.params.id, status: { $ne: "archived" } })
        .select("name status")
        .limit(5)
        .lean();
      throw ApiError.conflict(
        `${productCount} product(s) are filed under this brand. Reassign or remove them first.`,
        { productCount, products: sample.map((p) => ({ id: String(p._id), name: p.name, status: p.status })) }
      );
    }

    const brand = await Brand.findByIdAndDelete(req.params.id);
    if (!brand) throw ApiError.notFound("Brand not found");
    res.json({ success: true });
  })
);

// ---------------------------------------------------------------- products

// The saved display order. Products nobody has placed yet have no sortOrder and
// come first (newest first), then the placed ones by position.
const PRODUCT_ORDER = { sortOrder: 1, createdAt: -1, _id: 1 };

// Writes 1..N for a full list of ids, in that order.
const saveOrder = (ids) =>
  Product.bulkWrite(
    ids.map((id, index) => ({ updateOne: { filter: { _id: id }, update: { $set: { sortOrder: index + 1 } } } })),
    { timestamps: false }
  );

router.get(
  "/products",
  canView,
  asyncHandler(async (req, res) => {
    const filter = {};
    // "Delete" on the admin list just archives the product (order history
    // still points at it), so leaving it out of the default view is what
    // makes the delete actually stick across a refresh. Picking "Archived"
    // explicitly in the status filter still finds it.
    if (req.query.status) filter.status = req.query.status;
    else filter.status = { $ne: "archived" };
    if (req.query.brand) filter.brand = req.query.brand;
    if (req.query.category) {
      // Matches the whole subtree, so filtering by "Grocery" includes "Rice".
      // One id, or several separated by commas (the admin's multi-select);
      // anything that is not an ObjectId is dropped rather than failing the query.
      const ids = String(req.query.category)
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^[0-9a-fA-F]{24}$/.test(s));
      if (ids.length) filter.categoryPath = ids.length > 1 ? { $in: ids } : ids[0];
    }
    if (req.query.inStock !== undefined) filter.inStock = req.query.inStock === "true";
    // Offer filter: one kind ("discount", "special", "combo"), or "none" for products
    // with no offer (kind empty or never set).
    if (req.query.offer === "none") filter["offer.kind"] = { $in: ["", null] };
    else if (["discount", "special", "combo"].includes(req.query.offer)) filter["offer.kind"] = req.query.offer;
    else if (req.query.offer === "any") filter["offer.kind"] = { $in: ["discount", "special", "combo"] };
    if (req.query.search) {
      // By name, or by product code: any of its sizes' SKU or barcode.
      const term = String(req.query.search).trim();
      const rx = new RegExp(escapeRegex(term), "i");
      const byCode = await Variant.find({ $or: [{ sku: rx }, { barcode: rx }] }).distinct("product");
      filter.$or = [{ name: rx }, { _id: { $in: byCode } }];
    }

    const result = await paginate(Product, filter, req.query, {
      defaultSort: PRODUCT_ORDER,
      populate: [
        { path: "category", select: "name slug path" },
        { path: "brand", select: "name slug" },
      ],
    });
    // Where each row sits in the full saved order (1 = first), so the admin can
    // show it and let someone type a new position.
    const productIds = result.items.map((p) => p._id);
    const [order, variantStock] = await Promise.all([
      Product.find({ status: { $ne: "archived" } })
        .sort(PRODUCT_ORDER)
        .select("_id")
        .lean(),
      Variant.aggregate([
        { $match: { product: { $in: productIds }, status: { $ne: "archived" } } },
        { $group: { _id: "$product", totalStock: { $sum: "$totalStock" } } },
      ]),
    ]);
    const place = new Map(order.map((p, i) => [String(p._id), i + 1]));
    const stockByProduct = new Map(variantStock.map((v) => [String(v._id), v.totalStock]));

    // Product code for the list (and its QR code): the main variant's SKU and
    // barcode — the default one, else the cheapest active one.
    const listIds = result.items.map((doc) => doc._id || doc.id);
    const codeVariants = await Variant.find({ product: { $in: listIds }, status: { $ne: "archived" } })
      .select("product sku barcode isDefault sellingPrice")
      .sort({ isDefault: -1, sellingPrice: 1 })
      .lean();
    const codeByProduct = new Map();
    for (const v of codeVariants) {
      const key = String(v.product);
      if (!codeByProduct.has(key)) codeByProduct.set(key, { code: v.sku || "", barcode: v.barcode || "" });
    }

    result.items = result.items.map((doc) => {
      const row = typeof doc.toJSON === "function" ? doc.toJSON() : doc;
      const totalStock = stockByProduct.get(String(row.id || row._id)) ?? (row.totalStock ?? 0);
      const { code = "", barcode = "" } = codeByProduct.get(String(row.id || row._id)) || {};
      return {
        ...row,
        position: place.get(String(row.id)) || null,
        totalStock,
        code,
        barcode,
      };
    });

    res.json({ success: true, ...result });
  })
);

router.get(
  "/products/:id",
  canView,
  asyncHandler(async (req, res) => {
    const product = await Product.findById(req.params.id)
      .populate("category", "name slug path")
      .populate("brand", "name slug");
    if (!product) throw ApiError.notFound("Product not found");

    const [variants, schema] = await Promise.all([
      Variant.find({ product: product._id, status: { $ne: "archived" } }).sort({ sellingPrice: 1 }),
      resolveCategorySchema(product.category._id || product.category),
    ]);

    res.json({ success: true, product, variants, schema });
  })
);

// Drag-to-reorder from the Products page. `ids` are the rows the admin was
// looking at, in their new order. They trade places among the slots they
// already held in the full list, so reordering a filtered or paged view never
// disturbs products that were not on screen.
router.post(
  "/products/reorder",
  canManage,
  asyncHandler(async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(String) : [];
    if (ids.length < 2 || new Set(ids).size !== ids.length) {
      throw ApiError.badRequest("Send at least two different products to reorder");
    }

    const all = await Product.find({ status: { $ne: "archived" } })
      .sort(PRODUCT_ORDER)
      .select("_id")
      .lean();
    const sequence = all.map((p) => String(p._id));
    const wanted = new Set(ids);
    const slots = [];
    sequence.forEach((id, index) => wanted.has(id) && slots.push(index));
    if (slots.length !== ids.length) throw ApiError.unprocessable("Some of those products no longer exist");

    const next = [...sequence];
    slots.forEach((slot, i) => {
      next[slot] = ids[i];
    });

    await saveOrder(next);
    res.json({ success: true });
  })
);

// "Put this product at position N" — the typed-number alternative to dragging,
// for when the product is pages away from where it should go.
router.post(
  "/products/:id/move",
  canManage,
  asyncHandler(async (req, res) => {
    const target = Math.floor(Number(req.body.position));
    if (!Number.isFinite(target) || target < 1) throw ApiError.badRequest("Position must be 1 or more");

    const all = await Product.find({ status: { $ne: "archived" } }).sort(PRODUCT_ORDER).select("_id").lean();
    const sequence = all.map((p) => String(p._id));
    const from = sequence.indexOf(String(req.params.id));
    if (from < 0) throw ApiError.notFound("Product not found");

    sequence.splice(from, 1);
    sequence.splice(Math.min(target, sequence.length + 1) - 1, 0, String(req.params.id));
    await saveOrder(sequence);
    res.json({ success: true, position: sequence.indexOf(String(req.params.id)) + 1 });
  })
);

router.post(
  "/products",
  canManage,
  asyncHandler(async (req, res) => {
    const product = await productService.createProduct(req.body, req.user);
    // New products go to the end of their section (vegetable / fruit / category), not position 1.
    await placeNewProduct(product._id).catch(() => {});
    await categoryService.refreshProductCounts();
    const variants = await Variant.find({ product: product._id });
    res.status(201).json({ success: true, product, variants });
  })
);

router.patch(
  "/products/:id",
  canManage,
  asyncHandler(async (req, res) => {
    const product = await productService.updateProduct(req.params.id, req.body, req.user);
    await categoryService.refreshProductCounts();
    const variants = await Variant.find({ product: product._id, status: { $ne: "archived" } });
    res.json({ success: true, product, variants });
  })
);

// The product list's quick switches: on sale or sold out, live or hidden —
// without opening the full form. Only these two fields are accepted here, and
// the permission is the same one the full form's save needs.
router.patch(
  "/products/:id/quick",
  canManage,
  asyncHandler(async (req, res) => {
    const product = await Product.findById(req.params.id);
    if (!product || product.status === "archived") throw ApiError.notFound("Product not found");

    const before = { soldOut: product.soldOut, status: product.status };

    if (typeof req.body.soldOut === "boolean") product.soldOut = req.body.soldOut;
    if (req.body.status !== undefined) {
      // Active or hidden only — drafting and archiving go through the form.
      if (!["active", "hidden"].includes(req.body.status)) {
        throw ApiError.badRequest("Status can be switched between active and hidden here");
      }
      product.status = req.body.status;
      if (req.body.status === "active" && !product.publishedAt) product.publishedAt = new Date();
    }
    // The offer dropdown on the list: only the kind is set here. Clearing it
    // (or changing kind) drops details that belong to the old kind; the title
    // and discount % are edited in the full form.
    if (req.body.offer && typeof req.body.offer === "object") {
      const kind = req.body.offer.kind || "";
      if (!["", "discount", "special", "combo"].includes(kind)) throw ApiError.badRequest("Unknown offer type");
      if (kind !== (product.offer?.kind || "")) {
        product.offer = kind ? { kind, title: "", details: "" } : { kind: "", title: "", details: "" };
      }
    }
    // Marking it a combo here also lists it under Combo Offers, and back.
    const pathChanged = await applyComboRule(product);
    await product.save();
    if (pathChanged) await Variant.updateMany({ product: product._id }, { categoryPath: product.categoryPath });

    // inStock follows the switch (and the counts underneath it), and the
    // category counts follow the status.
    await productService.refreshRollup(product._id);
    if (pathChanged || before.status !== product.status) await categoryService.refreshProductCounts();

    await audit.record({
      req, action: "update", entity: "Product", entityId: product._id, label: product.name,
      before, after: { soldOut: product.soldOut, status: product.status },
    });

    const fresh = await Product.findById(product._id).select("status soldOut inStock offer");
    res.json({ success: true, product: fresh });
  })
);

// The product page's "Default" radio: which pack the website shows first and
// adds with one tap. Saved on its own, at once.
router.patch(
  "/products/:id/default-variant",
  canManage,
  asyncHandler(async (req, res) => {
    const product = await Product.findById(req.params.id).select("_id name status");
    if (!product || product.status === "archived") throw ApiError.notFound("Product not found");
    const variant = await Variant.findOne({ _id: req.body.variant, product: product._id, status: { $ne: "archived" } });
    if (!variant) throw ApiError.badRequest("That pack isn't part of this product");
    await Variant.updateMany({ product: product._id, _id: { $ne: variant._id } }, { $set: { isDefault: false } });
    variant.isDefault = true;
    await variant.save();
    await productService.refreshRollup(product._id);
    await audit.record({
      req, action: "update", entity: "Product", entityId: product._id, label: product.name,
      after: { defaultVariant: String(variant._id) },
    });
    // With no stock the website shows the next pack that can be bought, so the
    // admin is told rather than left wondering why the default isn't showing.
    const store = await resolveStore({ query: {}, headers: {} });
    const stock = store ? await inventoryService.availabilityMap(store._id, [variant._id]) : null;
    const inStock = !stock || (stock.get(String(variant._id))?.available ?? 0) >= 1;
    res.json({ success: true, defaultVariant: String(variant._id), inStock });
  })
);

router.post(
  "/products/:id/publish",
  requirePermission("catalog.publish"),
  asyncHandler(async (req, res) => {
    const publish = req.body.publish !== false;
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      publish
        ? { status: "active", publishedAt: new Date() }
        : { status: "hidden" },
      { new: true }
    );
    if (!product) throw ApiError.notFound("Product not found");
    await categoryService.refreshProductCounts();
    res.json({ success: true, product });
  })
);

router.delete(
  "/products/:id",
  canManage,
  asyncHandler(async (req, res) => {
    // Archived, never deleted — order history points at these documents.
    await Product.findByIdAndUpdate(req.params.id, { status: "archived" });
    await Variant.updateMany({ product: req.params.id }, { status: "archived" });
    res.json({ success: true });
  })
);

module.exports = router;
