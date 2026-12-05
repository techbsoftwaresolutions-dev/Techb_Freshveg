import { SERVER_INFO, TOOLS } from "./tools";

// A minimal stateless MCP server (Streamable HTTP, JSON responses only):
// initialize, ping, tools/list and tools/call. No sessions, no streaming.
export const dynamic = "force-dynamic";

const reply = (id, result) => ({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function answer(msg) {
  const { id, method, params = {} } = msg || {};
  if (id === undefined) return null; // a notification: nothing to answer
  if (method === "initialize") {
    return reply(id, {
      protocolVersion: params.protocolVersion || "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
    });
  }
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") {
    return reply(id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  }
  if (method === "tools/call") {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return fail(id, -32602, `Unknown tool: ${params.name}`);
    try {
      const result = await tool.run(params.arguments || {});
      return reply(id, { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: { result } });
    } catch {
      return reply(id, { content: [{ type: "text", text: "The shop could not be reached. Try again shortly." }], isError: true });
    }
  }
  return fail(id, -32601, `Method not found: ${method}`);
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json(fail(null, -32700, "Parse error"), { status: 400 });
  }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(answer))).filter(Boolean);
    return out.length ? Response.json(out) : new Response(null, { status: 202 });
  }
  const out = await answer(body);
  return out ? Response.json(out) : new Response(null, { status: 202 });
}

// No server-to-client stream is offered.
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
