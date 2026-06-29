import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import http from "http";
import { AlayaCareClient } from "./alayacare/client.js";
import { registerEmployeeTools } from "./tools/employees.js";
import { registerClientTools } from "./tools/clients.js";
import { registerScheduleTools } from "./tools/schedules.js";
import { registerUtilizationTools } from "./tools/utilization.js";
import { registerGeoTools } from "./tools/geo.js";

function requireEnv(name: string): string {
  const val = process.env[name];
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

async function main() {
  const baseUrl = requireEnv("ALAYACARE_BASE_URL");
  const username = requireEnv("ALAYACARE_USERNAME");
  const password = requireEnv("ALAYACARE_PASSWORD");
  const transport = process.env.MCP_TRANSPORT ?? "stdio";

  const alayaCareClient = new AlayaCareClient(baseUrl, username, password);

  const server = new McpServer({
    name: "alayacare-mcp",
    version: "1.0.0",
  });

  // Register all tool groups
  registerEmployeeTools(server, alayaCareClient);
  registerClientTools(server, alayaCareClient);
  registerScheduleTools(server, alayaCareClient);
  registerUtilizationTools(server, alayaCareClient);
  registerGeoTools(server, alayaCareClient);

  if (transport === "sse") {
    // HTTP/SSE mode — for N8N MCP node or any HTTP-based MCP client
    const port = parseInt(process.env.MCP_PORT ?? "3000", 10);
    const sseTransports = new Map<string, SSEServerTransport>();

    const httpServer = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", `http://localhost:${port}`);

      if (req.method === "GET" && url.pathname === "/sse") {
        // Client opens SSE connection
        const sseTransport = new SSEServerTransport("/messages", res);
        sseTransports.set(sseTransport.sessionId, sseTransport);

        res.on("close", () => {
          sseTransports.delete(sseTransport.sessionId);
        });

        await server.connect(sseTransport);
        return;
      }

      if (req.method === "POST" && url.pathname === "/messages") {
        // Client sends a message back on the SSE session
        const sessionId = url.searchParams.get("sessionId");
        if (!sessionId) {
          res.writeHead(400);
          res.end("Missing sessionId");
          return;
        }

        const sseTransport = sseTransports.get(sessionId);
        if (!sseTransport) {
          res.writeHead(404);
          res.end("Session not found");
          return;
        }

        await sseTransport.handlePostMessage(req, res);
        return;
      }

      if (url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", server: "alayacare-mcp" }));
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    httpServer.listen(port, () => {
      console.error(`AlayaCare MCP Server running on http://localhost:${port}`);
      console.error(`  SSE endpoint:    GET  /sse`);
      console.error(`  Message endpoint: POST /messages?sessionId=<id>`);
      console.error(`  Health check:    GET  /health`);
    });
  } else {
    // stdio mode — for local testing and N8N MCP stdio node
    const stdioTransport = new StdioServerTransport();
    await server.connect(stdioTransport);
    console.error("AlayaCare MCP Server running on stdio");
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
