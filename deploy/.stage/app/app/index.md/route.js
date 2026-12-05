import { shopSummary } from "@/lib/agentSummary";

// The homepage as Markdown; middleware.js rewrites "/" here for Accept: text/markdown.
export const revalidate = 600;

export async function GET() {
  return new Response(await shopSummary(), {
    headers: { "Content-Type": "text/markdown; charset=utf-8", Vary: "Accept" },
  });
}
