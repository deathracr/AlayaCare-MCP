import { z, ZodRawShape } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AlayaCareClient } from "../alayacare/client.js";

export function registerEmployeeTools(server: McpServer, client: AlayaCareClient): void {
  const listPswsSchema = {
    status: z
      .enum(["active", "inactive", "all"])
      .default("active")
      .describe("Filter employees by employment status"),
  } satisfies ZodRawShape;

  server.tool(
    "list_psws",
    "List all Personal Support Workers (PSWs / employees) with their home addresses and status. Use this to understand who is on the team and where they live.",
    listPswsSchema,
    async ({ status }) => {
      const employees = await client.getEmployees(
        status !== "all" ? { status } : undefined
      );

      const rows = employees.map((e) => ({
        id: e.id,
        name: `${e.first_name} ${e.last_name}`,
        status: e.status,
        email: e.email,
        phone: e.phone,
        home_address: e.home_address,
        weekly_hours_available: e.weekly_hours_available,
        employment_type: e.employment_type,
        skills: e.skills,
      }));

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ total: rows.length, employees: rows }, null, 2),
          },
        ],
      };
    }
  );

  const getPswSchema = {
    employee_id: z.number().int().positive().describe("The AlayaCare employee ID"),
  } satisfies ZodRawShape;

  server.tool(
    "get_psw",
    "Get detailed information about a single PSW / employee by their ID.",
    getPswSchema,
    async ({ employee_id }) => {
      const emp = await client.getEmployee(employee_id);
      return {
        content: [{ type: "text", text: JSON.stringify(emp, null, 2) }],
      };
    }
  );
}
