import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import http from "http";
import { randomUUID } from "crypto";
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

function parseBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : undefined);
      } catch {
        resolve(undefined);
      }
    });
    req.on("error", reject);
  });
}

async function main() {
  const baseUrl = requireEnv("ALAYACARE_BASE_URL");
  const username = requireEnv("ALAYACARE_USERNAME");
  const password = requireEnv("ALAYACARE_PASSWORD");
  const transport = process.env.MCP_TRANSPORT ?? "http";

  const alayaCareClient = new AlayaCareClient(baseUrl, username, password);

  function buildServer(): McpServer {
    const server = new McpServer({ name: "alayacare-mcp", version: "1.0.0" });
    registerEmployeeTools(server, alayaCareClient);
    registerClientTools(server, alayaCareClient);
    registerScheduleTools(server, alayaCareClient);
    registerUtilizationTools(server, alayaCareClient);
    registerGeoTools(server, alayaCareClient);
    return server;
  }

  if (transport === "http" || transport === "sse") {
    // HTTP Streamable mode — N8N "HTTP Streamable" MCP node
    const port = parseInt(process.env.MCP_PORT ?? "3000", 10);
    const sessions = new Map<string, StreamableHTTPServerTransport>();

    const httpServer = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", `http://localhost:${port}`);

      if (url.pathname === "/mcp") {
        const body = req.method === "POST" ? await parseBody(req) : undefined;
        const sessionId = req.headers["mcp-session-id"] as string | undefined;

        let sessionTransport: StreamableHTTPServerTransport;

        if (sessionId && sessions.has(sessionId)) {
          sessionTransport = sessions.get(sessionId)!;
        } else if (!sessionId && isInitializeRequest(body)) {
          sessionTransport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (newId) => {
              sessions.set(newId, sessionTransport);
            },
          });
          sessionTransport.onclose = () => {
            if (sessionTransport.sessionId) sessions.delete(sessionTransport.sessionId);
          };
          await buildServer().connect(sessionTransport);
        } else {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              error: { code: -32000, message: "Bad Request: missing or invalid session" },
              id: null,
            })
          );
          return;
        }

        await sessionTransport.handleRequest(req, res, body);
        return;
      }

      if (url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({ status: "ok", server: "alayacare-mcp", sessions: sessions.size })
        );
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    httpServer.listen(port, () => {
      console.error(`AlayaCare MCP Server running on http://localhost:${port}`);
      console.error(`  MCP endpoint: /mcp  (HTTP Streamable)`);
      console.error(`  Health check: GET /health`);
    });
  } else {
    // stdio mode — for local testing and N8N stdio MCP node
    const stdioTransport = new StdioServerTransport();
    await buildServer().connect(stdioTransport);
    console.error("AlayaCare MCP Server running on stdio");
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
