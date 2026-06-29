import { z, ZodRawShape } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AlayaCareClient } from "../alayacare/client.js";
import { addressToGeoPoint, sortByDistance, distanceKm } from "../utils/distance.js";
import { durationHours, todayISO } from "../utils/dates.js";

const today = todayISO();

export function registerGeoTools(server: McpServer, client: AlayaCareClient): void {
  const nearestClientsSchema = {
    employee_id: z
      .number()
      .int()
      .positive()
      .describe("The PSW's AlayaCare employee ID"),
    limit: z
      .number()
      .int()
      .positive()
      .max(50)
      .default(10)
      .describe("Maximum number of clients to return"),
    max_distance_km: z
      .number()
      .positive()
      .optional()
      .describe("Only return clients within this distance in kilometers"),
  } satisfies ZodRawShape;

  server.tool(
    "find_nearest_clients",
    "Given a PSW, rank all active clients by distance from the PSW's home address. Useful for identifying which clients are geographically closest and reducing travel time.",
    nearestClientsSchema,
    async ({ employee_id, limit, max_distance_km }) => {
      const [employee, patients] = await Promise.all([
        client.getEmployee(employee_id),
        client.getPatients({ status: "active" }),
      ]);

      const pswPoint = addressToGeoPoint(
        employee.home_address,
        employee.id,
        `${employee.first_name} ${employee.last_name}`
      );

      if (!pswPoint) {
        return {
          content: [
            {
              type: "text",
              text: `PSW ${employee.first_name} ${employee.last_name} (ID: ${employee.id}) does not have lat/lng coordinates in their home address. Geocoding is required.`,
            },
          ],
        };
      }

      const clientPoints = patients
        .map((p) =>
          addressToGeoPoint(
            p.service_address,
            p.id,
            `${p.first_name} ${p.last_name}`
          )
        )
        .filter((p): p is NonNullable<typeof p> => p !== null);

      let ranked = sortByDistance(pswPoint, clientPoints);

      if (max_distance_km !== undefined) {
        ranked = ranked.filter((r) => r.distance_km <= max_distance_km);
      }

      ranked = ranked.slice(0, limit);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                psw: {
                  id: employee.id,
                  name: pswPoint.label,
                  home_address: employee.home_address,
                },
                nearest_clients: ranked.map((r, i) => ({
                  rank: i + 1,
                  client_id: r.id,
                  client_name: r.label,
                  distance_km: r.distance_km,
                })),
                clients_without_coordinates:
                  patients.length - clientPoints.length,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  const nearestPswSchema = {
    patient_id: z
      .number()
      .int()
      .positive()
      .describe("The client's AlayaCare patient ID"),
    limit: z
      .number()
      .int()
      .positive()
      .max(20)
      .default(5)
      .describe("Maximum number of PSWs to return"),
    max_distance_km: z
      .number()
      .positive()
      .optional()
      .describe("Only return PSWs within this distance in kilometers"),
  } satisfies ZodRawShape;

  server.tool(
    "find_nearest_psw_for_client",
    "Given a client, rank all active PSWs by how close their home is to the client's service address. Useful for finding the most travel-efficient PSW assignment.",
    nearestPswSchema,
    async ({ patient_id, limit, max_distance_km }) => {
      const [patient, employees] = await Promise.all([
        client.getPatient(patient_id),
        client.getEmployees({ status: "active" }),
      ]);

      const clientPoint = addressToGeoPoint(
        patient.service_address,
        patient.id,
        `${patient.first_name} ${patient.last_name}`
      );

      if (!clientPoint) {
        return {
          content: [
            {
              type: "text",
              text: `Client ${patient.first_name} ${patient.last_name} (ID: ${patient.id}) does not have lat/lng coordinates in their service address. Geocoding is required.`,
            },
          ],
        };
      }

      const pswPoints = employees
        .map((e) =>
          addressToGeoPoint(
            e.home_address,
            e.id,
            `${e.first_name} ${e.last_name}`
          )
        )
        .filter((p): p is NonNullable<typeof p> => p !== null);

      let ranked = sortByDistance(clientPoint, pswPoints);

      if (max_distance_km !== undefined) {
        ranked = ranked.filter((r) => r.distance_km <= max_distance_km);
      }

      ranked = ranked.slice(0, limit);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                client: {
                  id: patient.id,
                  name: clientPoint.label,
                  service_address: patient.service_address,
                },
                nearest_psws: ranked.map((r, i) => ({
                  rank: i + 1,
                  employee_id: r.id,
                  employee_name: r.label,
                  distance_km: r.distance_km,
                })),
                psws_without_coordinates: employees.length - pswPoints.length,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  const analyzeTravelSchema = {
    employee_id: z
      .number()
      .int()
      .positive()
      .describe("The PSW's AlayaCare employee ID"),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default(today)
      .describe("Date to analyze in YYYY-MM-DD format"),
  } satisfies ZodRawShape;

  server.tool(
    "analyze_schedule_travel",
    "Analyze a PSW's day schedule: visit order, gaps between visits, travel distances between consecutive stops, and total care hours. Identifies inefficient routing.",
    analyzeTravelSchema,
    async ({ employee_id, date }) => {
      const [employee, visits] = await Promise.all([
        client.getEmployee(employee_id),
        client.getEmployeeVisits(employee_id, {
          start_date: date,
          end_date: date,
        }),
      ]);

      const sorted = [...visits].sort(
        (a, b) =>
          new Date(a.scheduled_start).getTime() -
          new Date(b.scheduled_start).getTime()
      );

      const homePoint = addressToGeoPoint(employee.home_address, employee.id, "Home");

      const visitPoints = sorted.map((v, i) =>
        addressToGeoPoint(v.address, v.id, `Visit ${i + 1} (Client ${v.patient_id})`)
      );

      // Build travel legs: home → v1 → v2 → ... → home
      const legs = sorted.map((v, i) => {
        const from = i === 0 ? homePoint : visitPoints[i - 1];
        const to = visitPoints[i];

        const gapMinutes =
          i > 0
            ? Math.round(
                (new Date(v.scheduled_start).getTime() -
                  new Date(sorted[i - 1].scheduled_end).getTime()) /
                  60_000
              )
            : null;

        return {
          leg: i + 1,
          from: from?.label ?? "Unknown (no coords)",
          to: to?.label ?? "Unknown (no coords)",
          distance_km:
            from && to ? Math.round(distanceKm(from, to) * 10) / 10 : null,
          gap_before_minutes: gapMinutes,
          visit: {
            id: v.id,
            patient_id: v.patient_id,
            scheduled_start: v.scheduled_start,
            scheduled_end: v.scheduled_end,
            duration_hours: durationHours(v.scheduled_start, v.scheduled_end),
            status: v.status,
          },
        };
      });

      // Return leg
      const lastVisitPoint = visitPoints[visitPoints.length - 1];
      const returnLeg =
        homePoint && lastVisitPoint
          ? {
              leg: sorted.length + 1,
              from: lastVisitPoint.label,
              to: "Home",
              distance_km:
                Math.round(distanceKm(lastVisitPoint, homePoint) * 10) / 10,
              gap_before_minutes: null,
              visit: null,
            }
          : null;

      const totalCareHours = sorted.reduce(
        (s, v) => s + durationHours(v.scheduled_start, v.scheduled_end),
        0
      );

      const totalDistanceKm = [...legs, ...(returnLeg ? [returnLeg] : [])]
        .map((l) => l.distance_km ?? 0)
        .reduce((s, d) => s + d, 0);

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
                date,
                summary: {
                  visit_count: sorted.length,
                  total_care_hours: Math.round(totalCareHours * 100) / 100,
                  total_travel_km: Math.round(totalDistanceKm * 10) / 10,
                  coords_missing:
                    visitPoints.filter((p) => p === null).length +
                    (homePoint ? 0 : 1),
                },
                legs: [...legs, ...(returnLeg ? [returnLeg] : [])],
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
