import { z, ZodRawShape } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AlayaCareClient } from "../alayacare/client.js";
import { durationHours, todayISO, offsetDays } from "../utils/dates.js";

const today = todayISO();
const weekOut = offsetDays(today, 7);

export function registerScheduleTools(server: McpServer, client: AlayaCareClient): void {
  const getVisitsSchema = {
    start_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default(today)
      .describe("Start date in YYYY-MM-DD format (default: today)"),
    end_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default(weekOut)
      .describe("End date in YYYY-MM-DD format (default: 7 days from today)"),
    employee_id: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Limit to a specific PSW"),
    patient_id: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Limit to a specific client"),
    status: z
      .enum(["scheduled", "completed", "missed", "cancelled", "all"])
      .default("all")
      .describe("Filter by visit status"),
  } satisfies ZodRawShape;

  server.tool(
    "get_visits",
    "Retrieve scheduled visits within a date range, optionally filtered by PSW or client. Returns each visit's timing, status, assigned PSW, and client.",
    getVisitsSchema,
    async ({ start_date, end_date, employee_id, patient_id, status }) => {
      const visits = await client.getVisits({
        start_date,
        end_date,
        employee_id,
        patient_id,
        status: status !== "all" ? status : undefined,
      });

      const rows = visits.map((v) => ({
        id: v.id,
        patient_id: v.patient_id,
        employee_id: v.employee_id,
        status: v.status,
        scheduled_start: v.scheduled_start,
        scheduled_end: v.scheduled_end,
        duration_hours: durationHours(v.scheduled_start, v.scheduled_end),
        actual_start: v.actual_start,
        actual_end: v.actual_end,
        service_code: v.service_code,
        address: v.address,
      }));

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { total: rows.length, date_range: { start_date, end_date }, visits: rows },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  const getPswScheduleSchema = {
    employee_id: z.number().int().positive().describe("The PSW's AlayaCare employee ID"),
    start_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default(today)
      .describe("Start date in YYYY-MM-DD format"),
    end_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default(weekOut)
      .describe("End date in YYYY-MM-DD format"),
  } satisfies ZodRawShape;

  server.tool(
    "get_psw_schedule",
    "Get the full visit schedule for a specific PSW within a date range. Shows all their assigned clients, times, and locations.",
    getPswScheduleSchema,
    async ({ employee_id, start_date, end_date }) => {
      const [employee, visits] = await Promise.all([
        client.getEmployee(employee_id),
        client.getEmployeeVisits(employee_id, { start_date, end_date }),
      ]);

      const totalHours = visits.reduce(
        (sum, v) => sum + durationHours(v.scheduled_start, v.scheduled_end),
        0
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                employee: {
                  id: employee.id,
                  name: `${employee.first_name} ${employee.last_name}`,
                  home_address: employee.home_address,
                },
                date_range: { start_date, end_date },
                summary: {
                  visit_count: visits.length,
                  total_scheduled_hours: Math.round(totalHours * 100) / 100,
                },
                visits: visits.map((v) => ({
                  id: v.id,
                  patient_id: v.patient_id,
                  scheduled_start: v.scheduled_start,
                  scheduled_end: v.scheduled_end,
                  duration_hours: durationHours(v.scheduled_start, v.scheduled_end),
                  status: v.status,
                  address: v.address,
                })),
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );
}
