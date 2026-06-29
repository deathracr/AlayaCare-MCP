import axios, { AxiosInstance, AxiosRequestConfig } from "axios";
import {
  Employee,
  Patient,
  Visit,
  PaginatedResponse,
} from "./types.js";

export class AlayaCareClient {
  private http: AxiosInstance;

  constructor(baseUrl: string, username: string, password: string) {
    this.http = axios.create({
      baseURL: baseUrl.replace(/\/$/, ""),
      auth: { username, password },
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      timeout: 30_000,
    });
  }

  private async paginate<T>(
    path: string,
    params: Record<string, unknown> = {}
  ): Promise<T[]> {
    const results: T[] = [];
    let page = 1;
    const perPage = 100;

    while (true) {
      const response = await this.http.get<PaginatedResponse<T> | T[]>(path, {
        params: { ...params, page, per_page: perPage },
      });

      const body = response.data;

      // Support both paginated envelope and raw arrays
      if (Array.isArray(body)) {
        results.push(...body);
        if (body.length < perPage) break;
      } else {
        results.push(...body.data);
        const total = body.total ?? 0;
        if (results.length >= total || body.data.length < perPage) break;
      }

      page++;
    }

    return results;
  }

  async getEmployees(params?: {
    status?: string;
    role?: string;
  }): Promise<Employee[]> {
    return this.paginate<Employee>("/api/v1/employees", params);
  }

  async getEmployee(id: number): Promise<Employee> {
    const res = await this.http.get<Employee>(`/api/v1/employees/${id}`);
    return res.data;
  }

  async getPatients(params?: { status?: string }): Promise<Patient[]> {
    return this.paginate<Patient>("/api/v1/patients", params);
  }

  async getPatient(id: number): Promise<Patient> {
    const res = await this.http.get<Patient>(`/api/v1/patients/${id}`);
    return res.data;
  }

  async getVisits(params: {
    start_date: string;
    end_date: string;
    employee_id?: number;
    patient_id?: number;
    status?: string;
  }): Promise<Visit[]> {
    return this.paginate<Visit>("/api/v1/visits", params);
  }

  async getEmployeeVisits(
    employeeId: number,
    params: { start_date: string; end_date: string }
  ): Promise<Visit[]> {
    return this.paginate<Visit>(
      `/api/v1/employees/${employeeId}/visits`,
      params
    );
  }
}
