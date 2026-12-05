import { getCategories, getProducts, SITE_URL } from "@/lib/api";
import { rupees } from "@/lib/format";

export const SERVER_INFO = { name: "hosurbasket", version: "1.0.0" };

// Read-only: nothing here signs in, changes a cart or places an order.
export const TOOLS = [
  {
    name: "search_products",
    description: "Search the Hosur Basket catalogue. Returns product names, prices in INR, stock and links.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to look for, e.g. 'onion' or 'basmati rice'" },
        category: { type: "string", description: "Optional category slug from list_categories" },
        limit: { type: "integer", minimum: 1, maximum: 20, default: 10 },
      },
      required: ["query"],
    },
    async run({ query, category, limit = 10 }) {
      const n = Math.min(Math.max(Number(limit) || 10, 1), 20);
      const data = await getProducts({ q: String(query || "").slice(0, 60), ...(category ? { category } : {}), limit: n, page: 1 });
      const items = (data?.items || []).map((p) => ({
        name: p.name,
        price: p.priceFrom != null ? rupees(p.priceFrom) : null,
        inStock: p.inStock !== false,
        url: `${SITE_URL}/p/${p.slug}`,
      }));
      return items;
    },
  },
  {
    name: "list_categories",
    description: "List the shop's product categories with links.",
    inputSchema: { type: "object", properties: {} },
    async run() {
      const data = await getCategories();
      return (data?.categories || []).map((c) => ({ name: c.name, slug: c.slug, url: `${SITE_URL}/c/${c.slug}` }));
    },
  },
];
