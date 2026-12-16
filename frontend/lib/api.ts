export type Role = "establishment" | "admin" | "tourism" | "marketing";

export type User = {
  id: string;
  role: Role;
  display_name: string;
  whatsapp?: string;
  establishment_name?: string;
  parcel_number?: string;
  accommodation_name?: string;
  address?: string;
  phone?: string;
  social_reason?: string;
  email?: string;
  category_number?: number;
  category_numbers?: number[];
  accommodation_types?: string[];
  habilitation_number?: string;
  nomenclature?: string;
  neighborhood?: string;
  units?: number;
  places?: number;
  accommodation_type?: string;
  registration_date?: string;
  commercial_closure_date?: string;
  temporary_leave_start?: string;
  temporary_leave_end?: string;
  temporary_leave_history?: { start: string; end: string }[];
  active_days?: number | null;
  responded_days?: number;
  participation_percent?: number | null;
  response_count?: number;
  last_response?: string;
};

export type Entry = {
  id: string;
  establishment_id: string;
  establishment_name: string;
  week_start: string;
  occupancy_segment?: "general" | "camping" | "dormis";
  occupied_places: number;
  occupied_units: number;
  notes?: string;
  created_at: string;
  updated_at: string;
};

export type Compliance = {
  establishment_id: string;
  establishment_name: string;
  whatsapp?: string;
  week_start: string;
  completed: boolean;
  missing_fields: string[];
  status: "complete" | "missing";
};

export type StatsRow = {
  label: string;
  occupied_places: number;
  occupied_units: number;
  entries: number;
};

export type TypeStatsRow = {
  accommodation_type: string;
  establishments: number;
  participant_establishments: number;
  participation_percent: number;
  expected_responses: number;
  response_count: number;
  missing_responses: number;
  response_rate_percent: number;
  occupied_places: number;
  available_places: number;
  respondent_available_places: number;
  occupancy_rate_percent: number;
  occupied_units: number;
  available_units: number;
  respondent_available_units: number;
  unit_occupancy_percent: number;
};

export type StatsResponse = {
  period: string;
  year?: number;
  month?: number;
  week_start?: string;
  range_start?: string;
  range_end?: string;
  weeks: number;
  rows: StatsRow[];
  type_rows: TypeStatsRow[];
};

export type StatsAvailability = {
  years: number[];
  months_by_year: Record<string, number[]>;
};

export type EstablishmentSummary = {
  id: string;
  establishment_name: string;
  whatsapp: string;
  parcel_number?: string;
  accommodation_name?: string;
  address?: string;
  phone?: string;
  social_reason?: string;
  email?: string;
  category_number?: number;
  category_numbers?: number[];
  accommodation_types?: string[];
  habilitation_number?: string;
  nomenclature?: string;
  neighborhood?: string;
  units?: number;
  places?: number;
  accommodation_type?: string;
  registration_date?: string;
  commercial_closure_date?: string;
  temporary_leave_start?: string;
  temporary_leave_end?: string;
  temporary_leave_history?: { start: string; end: string }[];
  active_days?: number | null;
  responded_days?: number;
  participation_percent?: number | null;
  response_count?: number;
  last_response?: string;
};

export type EstablishmentPayload = {
  habilitation_number?: string;
  parcel_number: string;
  accommodation_name: string;
  address: string;
  phone: string;
  units?: number;
  places?: number;
  accommodation_type?: string;
  registration_date?: string;
  commercial_closure_date?: string;
  temporary_leave_start?: string;
  temporary_leave_end?: string;
  temporary_leave_history?: { start: string; end: string }[];
};

export type CorrectionRequest = {
  id: string;
  establishment_id: string;
  establishment_name: string;
  field_name: string;
  field_label: string;
  current_value?: string;
  requested_value: string;
  notes?: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_at?: string;
};

export type CorrectionRequestPayload = {
  field_name: string;
  requested_value: string;
  notes?: string;
};

export type WhatsAppBulkResult = {
  establishment_id: string;
  establishment_name: string;
  phone?: string;
  ok: boolean;
  message_id?: string;
  error?: string;
};

export type WhatsAppBulkResponse = {
  configured: boolean;
  attempted: number;
  sent: number;
  failed: number;
  estimated_cost_ars: number;
  audit_id?: string;
  results: WhatsAppBulkResult[];
};

function apiUrl() {
  const configuredUrl = process.env.NEXT_PUBLIC_API_URL;
  if (typeof window === "undefined") {
    return configuredUrl ?? "http://localhost:8000";
  }
  if (configuredUrl && !configuredUrl.includes("localhost")) {
    return configuredUrl;
  }
  return "/api/backend";
}

let accessToken: string | null = null;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiUrl()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: "Bearer " + accessToken } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export type Meeting = { id: string; title: string; date: string; attendee_ids: string[]; revision: number };
export type MeetingPayload = Omit<Meeting, "id">;

export const api = {
  meetings: () => request<Meeting[]>("/tourism/meetings"),
  saveMeeting: (payload: MeetingPayload, id?: string) => request<Meeting>(id ? `/tourism/meetings/${encodeURIComponent(id)}` : "/tourism/meetings", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  setToken: (token: string | null) => { accessToken = token; },
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }).finally(() => { accessToken = null; }),
  login: (userId: string, method: "hc" | "id" = "hc") => request<{ user: User; access_token: string }>("/auth/login", {
    method: "POST",
    body: JSON.stringify(method === "id" ? { user_id: userId } : { habilitation_number: userId }),
  }),
  adminLogin: (username: string, password: string) => request<{ user: User; access_token: string }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  }),
  entries: (userId: string, establishmentId: string) =>
    request<Entry[]>(`/establishments/${establishmentId}/entries?userId=${userId}`),
  saveEntry: (userId: string, establishmentId: string, payload: {
    week_start: string;
    occupancy_segment?: "general" | "camping" | "dormis";
    occupied_places: number;
    occupied_units: number;
    notes?: string;
  }) =>
    request<Entry>(`/establishments/${establishmentId}/entries?userId=${userId}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  compliance: (userId: string, weekStart: string, compliancePeriod: string) =>
    request<Compliance[]>(
      `/admin/compliance?userId=${userId}&week_start=${weekStart}&compliance_period=${compliancePeriod}`,
    ),
  stats: (
    userId: string,
    period: string,
    year: number,
    month: number,
    weekStart: string,
    rangeStart: string,
    rangeEnd: string,
  ) =>
    request<StatsResponse>(
      `/admin/stats?userId=${userId}&period=${period}&year=${year}&month=${month}&week_start=${weekStart}&range_start=${rangeStart}&range_end=${rangeEnd}`,
    ),
  statsAvailability: (userId: string) =>
    request<StatsAvailability>(`/admin/stats/availability?userId=${userId}`),
  establishments: (userId: string) =>
    request<EstablishmentSummary[]>(`/establishments?userId=${userId}`),
  createEstablishment: (
    userId: string,
    payload: EstablishmentPayload,
  ) =>
    request<EstablishmentSummary>(`/admin/establishments?userId=${userId}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateEstablishment: (userId: string, establishmentId: string, payload: EstablishmentPayload) =>
    request<EstablishmentSummary>(`/admin/establishments/${establishmentId}?userId=${userId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteEstablishment: (userId: string, establishmentId: string) =>
    request<void>(`/admin/establishments/${establishmentId}?userId=${userId}`, {
      method: "DELETE",
    }),
  deleteEntry: (userId: string, establishmentId: string, weekStart: string, occupancySegment = "general") =>
    request<void>(
      `/establishments/${establishmentId}/entries/${weekStart}?userId=${userId}&occupancy_segment=${occupancySegment}`,
      {
      method: "DELETE",
      },
    ),
  createCorrectionRequest: (userId: string, establishmentId: string, payload: CorrectionRequestPayload) =>
    request<CorrectionRequest>(`/establishments/${establishmentId}/correction-requests?userId=${userId}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  correctionRequests: (userId: string, status = "pending") =>
    request<CorrectionRequest[]>(`/admin/correction-requests?userId=${userId}&status=${status}`),
  reviewCorrectionRequest: (userId: string, requestId: string, status: "approved" | "rejected") =>
    request<CorrectionRequest>(`/admin/correction-requests/${requestId}/review?userId=${userId}`, {
      method: "POST",
      body: JSON.stringify({ status }),
    }),
  sendBulkWhatsApp: (userId: string, payload: {
    establishment_ids: string[];
    detail: string;
    period_start: string;
    confirmed: boolean;
    template_name?: string;
    language_code?: string;
  }) =>
    request<WhatsAppBulkResponse>(`/admin/whatsapp/bulk?userId=${userId}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
