import { shopSummary } from "@/lib/agentSummary";

// llms.txt (llmstxt.org): a plain summary of the shop for AI assistants.
export const revalidate = 600;

export async function GET() {
  return new Response(await shopSummary(), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
