import { z, ZodRawShape } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AlayaCareClient } from "../alayacare/client.js";
import { durationHours, weekBounds } from "../utils/dates.js";

export function registerUtilizationTools(server: McpServer, client: AlayaCareClient): void {
  const utilizationSchema = {
    start_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Start of the analysis period (YYYY-MM-DD). Defaults to start of current week."),
    end_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("End of the analysis period (YYYY-MM-DD). Defaults to end of current week."),
    employee_ids: z
      .array(z.number().int().positive())
      .optional()
      .describe("Limit analysis to specific PSW IDs. Omit to analyze all active PSWs."),
    min_utilization_pct: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe("Only return PSWs with utilization at or above this threshold"),
    max_utilization_pct: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe("Only return PSWs with utilization at or below this threshold"),
  } satisfies ZodRawShape;

  server.tool(
    "get_psw_utilization",
    "Calculate utilization rates for PSWs — how many hours they are scheduled versus how many hours they are available. Identifies under- or over-utilized workers.",
    utilizationSchema,
    async ({ start_date, end_date, employee_ids, min_utilization_pct, max_utilization_pct }) => {
      const bounds = weekBounds();
      const from = start_date ?? bounds.start_date;
      const to = end_date ?? bounds.end_date;

      const employees = await client.getEmployees({ status: "active" });
      const filtered = employee_ids
        ? employees.filter((e) => employee_ids.includes(e.id))
        : employees;

      const reports = await Promise.all(
        filtered.map(async (emp) => {
          const visits = await client.getEmployeeVisits(emp.id, {
            start_date: from,
            end_date: to,
          });

          const scheduledHours = visits
            .filter((v) => v.status !== "cancelled")
            .reduce((sum, v) => sum + durationHours(v.scheduled_start, v.scheduled_end), 0);

          const availableHours = emp.weekly_hours_available ?? 40;
          const days =
            (new Date(to).getTime() - new Date(from).getTime()) / 86_400_000 + 1;
          const scaledAvailable = (availableHours / 7) * days;

          const utilizationPct =
            scaledAvailable > 0
              ? Math.round((scheduledHours / scaledAvailable) * 1000) / 10
              : 0;

          return {
            employee_id: emp.id,
            employee_name: `${emp.first_name} ${emp.last_name}`,
            scheduled_hours: Math.round(scheduledHours * 100) / 100,
            available_hours: Math.round(scaledAvailable * 100) / 100,
            utilization_pct: utilizationPct,
            visit_count: visits.filter((v) => v.status !== "cancelled").length,
          };
        })
      );

      const result = reports
        .filter((r) => {
          if (min_utilization_pct !== undefined && r.utilization_pct < min_utilization_pct)
            return false;
          if (max_utilization_pct !== undefined && r.utilization_pct > max_utilization_pct)
            return false;
          return true;
        })
        .sort((a, b) => b.utilization_pct - a.utilization_pct);

      const summary = {
        average_utilization_pct:
          result.length > 0
            ? Math.round(
                (result.reduce((s, r) => s + r.utilization_pct, 0) / result.length) * 10
              ) / 10
            : 0,
        over_utilized: result.filter((r) => r.utilization_pct > 100).length,
        under_utilized: result.filter((r) => r.utilization_pct < 70).length,
        well_utilized: result.filter(
          (r) => r.utilization_pct >= 70 && r.utilization_pct <= 100
        ).length,
      };

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { date_range: { start_date: from, end_date: to }, summary, psws: result },
              null,
              2
            ),
          },
        ],
      };
    }
  );
}
