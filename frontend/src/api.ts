export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

export type AlertStatus = "new" | "assigned" | "en_route" | "on_scene" | "closed";


export type SpecialistAvailability = "available" | "busy" | "off_duty";

export interface SpecialistRecord {
  id: number;
  name: string;
  email: string | null;
  role: string;
  availability: SpecialistAvailability;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AlertRecord {
  id: number;
  latitude: number;
  longitude: number;
  accuracy_meters: number | null;
  approximate_address: string;
  category: string | null;
  unit_count: string | null;
  note: string | null;
  status: AlertStatus;
  assigned_to: string | null;
  staff_note: string | null;
  created_at: string;
  updated_at: string;
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || "Request failed");
  }
  return response.json() as Promise<T>;
}

export async function checkLocation(latitude: number, longitude: number) {
  const response = await fetch(`${API_URL}/location/check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ latitude, longitude }),
  });
  return parseResponse<{ inside_city: boolean; approximate_address: string | null }>(response);
}

export async function createAlert(payload: Record<string, unknown>) {
  const response = await fetch(`${API_URL}/alerts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return parseResponse<AlertRecord>(response);
}

export async function getAlerts(key: string) {
  const response = await fetch(`${API_URL}/staff/alerts`, { headers: { "X-Staff-Key": key } });
  return parseResponse<AlertRecord[]>(response);
}

export async function updateAlert(key: string, id: number, payload: Record<string, unknown>) {
  const response = await fetch(`${API_URL}/staff/alerts/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-Staff-Key": key },
    body: JSON.stringify(payload),
  });
  return parseResponse<AlertRecord>(response);
}


export async function getSpecialists(key: string) {
  const response = await fetch(`${API_URL}/staff/specialists`, { headers: { "X-Staff-Key": key } });
  return parseResponse<SpecialistRecord[]>(response);
}

export async function createSpecialist(key: string, payload: Record<string, unknown>) {
  const response = await fetch(`${API_URL}/staff/specialists`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Staff-Key": key },
    body: JSON.stringify(payload),
  });
  return parseResponse<SpecialistRecord>(response);
}

export async function updateSpecialist(key: string, id: number, payload: Record<string, unknown>) {
  const response = await fetch(`${API_URL}/staff/specialists/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-Staff-Key": key },
    body: JSON.stringify(payload),
  });
  return parseResponse<SpecialistRecord>(response);
}

export type StaffSocketEvent =
  | { type: "connected" }
  | { type: "alert.created"; alert: AlertRecord }
  | { type: "alert.updated"; alert: AlertRecord }
  | { type: "specialist.created"; specialist: SpecialistRecord }
  | { type: "specialist.updated"; specialist: SpecialistRecord };

export function getStaffWebSocketUrl(key: string) {
  const url = new URL(API_URL);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws/staff/alerts";
  url.search = `?key=${encodeURIComponent(key)}`;
  return url.toString();
}
