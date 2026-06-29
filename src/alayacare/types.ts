export interface Address {
  street?: string;
  city?: string;
  province?: string;
  postal_code?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
}

export interface Employee {
  id: number;
  first_name: string;
  last_name: string;
  email?: string;
  phone?: string;
  status?: string;
  home_address?: Address;
  skills?: string[];
  employment_type?: string;
  weekly_hours_available?: number;
}

export interface Patient {
  id: number;
  first_name: string;
  last_name: string;
  status?: string;
  service_address?: Address;
  phone?: string;
  care_plan?: string;
  primary_language?: string;
}

export interface Visit {
  id: number;
  patient_id: number;
  employee_id?: number;
  scheduled_start: string;
  scheduled_end: string;
  actual_start?: string;
  actual_end?: string;
  status: string;
  service_code?: string;
  visit_type?: string;
  address?: Address;
}

export interface Schedule {
  employee_id: number;
  employee_name?: string;
  visits: Visit[];
}

export interface UtilizationReport {
  employee_id: number;
  employee_name: string;
  scheduled_hours: number;
  available_hours: number;
  utilization_pct: number;
  visit_count: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total?: number;
  page?: number;
  per_page?: number;
}
