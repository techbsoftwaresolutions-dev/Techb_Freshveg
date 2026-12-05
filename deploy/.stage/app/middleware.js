import { NextResponse } from "next/server";

// Homepage only: agents asking for Markdown get /index.md, and every answer
// points at the agent-readable versions with an RFC 8288 Link header.
const LINKS = [
  '</llms.txt>; rel="describedby"; type="text/plain"',
  '</index.md>; rel="alternate"; type="text/markdown"',
  '</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"',
].join(", ");

export function middleware(request) {
  const wantsMarkdown = (request.headers.get("accept") || "").includes("text/markdown");
  const response = wantsMarkdown
    ? NextResponse.rewrite(new URL("/index.md", request.url))
    : NextResponse.next();
  response.headers.set("Link", LINKS);
  response.headers.set("Vary", "Accept");
  return response;
}

export const config = { matcher: "/" };
