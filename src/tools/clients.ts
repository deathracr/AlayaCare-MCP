import { z, ZodRawShape } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AlayaCareClient } from "../alayacare/client.js";

export function registerClientTools(server: McpServer, client: AlayaCareClient): void {
  const listClientsSchema = {
    status: z
      .enum(["active", "inactive", "all"])
      .default("active")
      .describe("Filter clients by their care status"),
  } satisfies ZodRawShape;

  server.tool(
    "list_clients",
    "List all clients (patients) receiving care, including their service addresses. Use this to understand where visits take place geographically.",
    listClientsSchema,
    async ({ status }) => {
      const patients = await client.getPatients(
        status !== "all" ? { status } : undefined
      );

      const rows = patients.map((p) => ({
        id: p.id,
        name: `${p.first_name} ${p.last_name}`,
        status: p.status,
        phone: p.phone,
        service_address: p.service_address,
        primary_language: p.primary_language,
      }));

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ total: rows.length, clients: rows }, null, 2),
          },
        ],
      };
    }
  );

  const getClientSchema = {
    patient_id: z.number().int().positive().describe("The AlayaCare patient ID"),
  } satisfies ZodRawShape;

  server.tool(
    "get_client",
    "Get detailed information about a single client / patient by their ID.",
    getClientSchema,
    async ({ patient_id }) => {
      const patient = await client.getPatient(patient_id);
      return {
        content: [{ type: "text", text: JSON.stringify(patient, null, 2) }],
      };
    }
  );
}
