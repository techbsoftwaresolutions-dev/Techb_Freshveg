import { SITE_URL } from "@/lib/api";

// A plain route rather than app/robots.js: Next's robots object has no field
// for Content-Signal (how AI may use the pages: search and answers yes, training no).
export function GET() {
  const body = [
    "User-agent: *",
    "Content-Signal: search=yes, ai-input=yes, ai-train=no",
    "Allow: /",
    // Nothing behind a sign-in, and nothing per-session, belongs in an index.
    ...["/cart", "/checkout", "/account", "/orders", "/login", "/search", "/wishlist"].map((p) => `Disallow: ${p}`),
    "",
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
