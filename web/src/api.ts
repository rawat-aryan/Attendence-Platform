/** Thin fetch wrapper over the Phase 1 API.
 *
 * Access tokens expire in 30 minutes, so a long-lived admin tab will hit 401
 * mid-session. `request` retries once through /auth/refresh; a second failure
 * clears the tokens and the app falls back to the login screen.
 */

export type Role = "SUPER_ADMIN" | "TENANT_ADMIN" | "SITE_MANAGER" | "MARKER" | "VIEWER";
export type Direction = "IN" | "OUT" | "PRESENT" | "ABSENT" | "LEAVE";
export type SessionStatus = "PRESENT" | "LATE" | "HALF_DAY" | "ABSENT" | "OVERTIME";
export type SyncState = "PENDING" | "SYNCED" | "CONFLICT";
export type CaptureMethod =
  | "FACE" | "FINGERPRINT" | "QR" | "NFC" | "MANUAL" | "GEO" | "PIN" | "RFID";

export interface User {
  id: string;
  tenant_id: string | null;
  email: string;
  phone: string | null;
  role: Role;
  is_active: boolean;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  plan: string;
  is_active: boolean;
  created_at: string;
}

export interface Site {
  id: string;
  tenant_id: string;
  name: string;
  timezone: string;
  geofence_lat: number | null;
  geofence_lng: number | null;
  geofence_radius_m: number | null;
  is_active: boolean;
}

export interface Subject {
  id: string;
  tenant_id: string;
  site_id: string | null;
  user_id: string | null;
  external_ref: string | null;
  display_name: string;
  phone: string | null;
  is_active: boolean;
  valid_from: string | null;
  valid_until: string | null;
  metadata_json: Record<string, unknown>;
}

export interface SubjectIn {
  display_name: string;
  site_id?: string | null;
  external_ref?: string | null;
  phone?: string | null;
  is_active?: boolean;
  valid_from?: string | null;
  valid_until?: string | null;
}

export interface SiteIn {
  name: string;
  timezone: string;
  geofence_lat?: number | null;
  geofence_lng?: number | null;
  geofence_radius_m?: number | null;
}

export interface UserIn {
  email: string;
  password: string;
  role: Role;
  phone?: string | null;
}

export interface AttendanceEvent {
  id: string;
  tenant_id: string;
  site_id: string | null;
  subject_id: string;
  direction: Direction;
  device_time: string;
  server_time: string;
  effective_time: string;
  capture_method: CaptureMethod;
  actor_id: string | null;
  confidence: number | null;
  evidence_ref: string | null;
  device_id: string | null;
  is_override: boolean;
  override_reason: string | null;
  sync_state: SyncState;
  created_at: string;
}

export interface AttendanceSession {
  id: string;
  tenant_id: string;
  site_id: string | null;
  subject_id: string;
  date: string;
  first_in: string | null;
  last_out: string | null;
  total_minutes: number;
  status: SessionStatus;
  computed_at: string;
}

export interface Policy {
  id: string;
  tenant_id: string;
  site_id: string | null;
  config_json: Record<string, unknown>;
  version: number;
  effective_from: string;
}

export interface EffectivePolicy {
  tenant_id: string;
  site_id: string | null;
  config_json: Record<string, unknown>;
  version: number;
}

const ACCESS = "att.access";
const REFRESH = "att.refresh";

export const tokens = {
  get access() {
    return localStorage.getItem(ACCESS);
  },
  set(access: string, refresh: string) {
    localStorage.setItem(ACCESS, access);
    localStorage.setItem(REFRESH, refresh);
  },
  clear() {
    localStorage.removeItem(ACCESS);
    localStorage.removeItem(REFRESH);
  },
};

/** Thrown for any non-2xx. `status` lets callers distinguish 403 (wrong role,
 *  show a message) from 404 (empty state) without parsing strings. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function raise(res: Response): Promise<never> {
  let detail = res.statusText;
  try {
    const body = await res.json();
    if (typeof body.detail === "string") detail = body.detail;
    else if (Array.isArray(body.detail)) detail = body.detail.map((d: { msg: string }) => d.msg).join(", ");
  } catch {
    // non-JSON error body; statusText is the best we have
  }
  throw new ApiError(res.status, detail);
}

async function refreshAccess(): Promise<boolean> {
  const refresh_token = localStorage.getItem(REFRESH);
  if (!refresh_token) return false;
  const res = await fetch("/api/v1/auth/refresh", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refresh_token }),
  });
  if (!res.ok) return false;
  const body = await res.json();
  tokens.set(body.access_token, body.refresh_token);
  return true;
}

async function send(path: string, init: RequestInit): Promise<Response> {
  const access = tokens.access;
  return fetch(`/api/v1${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(access ? { authorization: `Bearer ${access}` } : {}),
      ...init.headers,
    },
  });
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res = await send(path, init);
  if (res.status === 401) {
    if (await refreshAccess()) {
      res = await send(path, init);
    } else {
      tokens.clear();
      window.dispatchEvent(new Event("att:logout"));
    }
  }
  if (!res.ok) await raise(res);
  return res.status === 204 ? (undefined as T) : res.json();
}

const qs = (params: Record<string, string | undefined | null>) => {
  const search = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v != null && v !== "") as [string, string][],
  ).toString();
  return search ? `?${search}` : "";
};

export const api = {
  async login(email: string, password: string) {
    const res = await fetch("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) await raise(res);
    const body = await res.json();
    tokens.set(body.access_token, body.refresh_token);
  },

  me: () => request<User>("/auth/me"),
  myTenant: () => request<Tenant>("/tenants/me"),
  tenants: () => request<Tenant[]>("/tenants"),
  sites: () => request<Site[]>("/sites"),
  createSite: (body: SiteIn) =>
    request<Site>("/sites", { method: "POST", body: JSON.stringify(body) }),

  users: () => request<User[]>("/users"),
  /** TENANT_ADMIN only. The API refuses to mint a SUPER_ADMIN through here. */
  createUser: (body: UserIn) =>
    request<User>("/users", { method: "POST", body: JSON.stringify(body) }),

  subjects: (site_id?: string) => request<Subject[]>(`/subjects${qs({ site_id })}`),
  createSubject: (body: SubjectIn) =>
    request<Subject>("/subjects", { method: "POST", body: JSON.stringify(body) }),
  updateSubject: (id: string, body: Partial<SubjectIn>) =>
    request<Subject>(`/subjects/${id}`, { method: "PATCH", body: JSON.stringify(body) }),

  events: (params: { subject_id?: string; limit?: number } = {}) =>
    request<AttendanceEvent[]>(
      `/events${qs({ subject_id: params.subject_id, limit: params.limit?.toString() })}`,
    ),

  sessions: (params: { subject_id?: string; date_from?: string; date_to?: string } = {}) =>
    request<AttendanceSession[]>(`/sessions${qs(params)}`),

  recomputeSessions: (day: string, subject_id?: string) =>
    request<AttendanceSession[]>(`/sessions/recompute${qs({ day, subject_id })}`, {
      method: "POST",
    }),

  effectivePolicy: (site_id?: string) =>
    request<EffectivePolicy>(`/policies/effective${qs({ site_id })}`),
  policyVersions: (site_id?: string) => request<Policy[]>(`/policies${qs({ site_id })}`),
  savePolicy: (config_json: Record<string, unknown>, site_id?: string | null) =>
    request<Policy>("/policies", {
      method: "POST",
      body: JSON.stringify({ config_json, site_id: site_id ?? null }),
    }),
};
