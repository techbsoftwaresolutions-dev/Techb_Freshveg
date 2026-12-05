import { getCategories, SITE_URL } from "@/lib/api";

// The shop in Markdown for AI agents: served as /llms.txt and as the
// homepage when a client asks for Accept: text/markdown (see middleware.js).
export async function shopSummary() {
  const data = await getCategories();
  const categories = (data?.categories || []).map((c) => `- [${c.name}](${SITE_URL}/c/${c.slug})`);
  const page = (name, path, note) => `- [${name}](${SITE_URL}${path}): ${note}`;

  return [
    "# Hosur Basket",
    "",
    "> Online supermarket in Hosur, Tamil Nadu, India. Fresh fruit, vegetables, groceries, personal care and household essentials with same-day delivery. Store: #74/22, GKD Nagar, Avalapalli Road, Hosur 635109. Phone: +91 90035 97158.",
    "",
    "Prices are in Indian rupees (INR) and include applicable taxes. Payment by cash on delivery or UPI.",
    "",
    `Agents can search products and list categories through our read-only MCP server: ${SITE_URL}/mcp`,
    "",
    "## Shop",
    "",
    page("All categories", "/c", "browse the full catalogue"),
    ...categories,
    "",
    "## Customer information",
    "",
    page("Delivery areas", "/delivery-areas", "pincodes and areas we deliver to"),
    page("Help Center", "/help", "answers to common questions"),
    page("Returns & Refunds", "/returns", "how returns and refunds work"),
    page("Contact", "/contact", "phone, WhatsApp and store address"),
    page("About", "/about", "who we are"),
    "",
    "## Optional",
    "",
    page("Blog", "/blog", "recipes and grocery tips"),
    page("Terms & Conditions", "/terms", "terms of service"),
    page("Privacy Policy", "/privacy", "how we handle personal data"),
    "",
  ].join("\n");
}
