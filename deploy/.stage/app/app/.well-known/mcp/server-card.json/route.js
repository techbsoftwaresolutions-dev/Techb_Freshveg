import { SITE_URL } from "@/lib/api";
import { SERVER_INFO, TOOLS } from "@/app/mcp/tools";

// MCP Server Card (SEP-1649): what app/mcp offers, for agents to discover.
export function GET() {
  return Response.json({
    $schema: "https://static.modelcontextprotocol.io/schemas/mcp-server-card/v1.json",
    version: "1.0",
    protocolVersion: "2025-06-18",
    serverInfo: { ...SERVER_INFO, title: "Hosur Basket", websiteUrl: SITE_URL },
    description: "Read-only product search and category listing for Hosur Basket, a grocery delivery store in Hosur, India.",
    transport: { type: "streamable-http", endpoint: `${SITE_URL}/mcp` },
    capabilities: { tools: { listChanged: false } },
    authentication: { required: false },
    tools: TOOLS.map(({ name, description }) => ({ name, description })),
  });
}
