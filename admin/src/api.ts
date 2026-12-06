const BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') || 'http://localhost:4000/api/v1';

const TOKEN_KEY = 'ridecolab_admin_token';
const USER_KEY = 'ridecolab_admin_user';

export interface AdminUserSession {
  id: string;
  email: string;
  name: string;
  role: string;
}

export interface AdminStats {
  users_total: number;
  users_suspended: number;
  trips_active: number;
  trips_completed: number;
  trips_today: number;
  bookings_total: number;
  communities_approved: number;
  communities_pending: number;
  reports_pending: number;
  sos_open: number;
  daily_trips: Array<{ day: string; trips: number }>;
  telemetry: {
    db_size_mb: number;
    route_cache_count: number;
    geocoding_cache_count: number;
    live_locations_count: number;
  };
}

export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  gender: string | null;
  mode: string;
  role: string;
  is_active: boolean;
  can_post_trips: boolean;
  weekly_trips_used: number;
  trust_score: number;
  total_trips: number;
  created_at: string;
}

export interface AdminCommunityRow {
  id: string;
  name: string;
  description: string | null;
  invite_code: string;
  category: string;
  city: string;
  status: 'pending' | 'approved' | 'rejected';
  is_active: boolean;
  member_count: number;
  creator_name: string | null;
  creator_email: string | null;
  created_at: string;
}

export interface AdminReportRow {
  id: string;
  reporter_name: string;
  reporter_email: string;
  reported_id: string;
  reported_name: string;
  reported_email: string;
  reported_is_active: boolean;
  reason: string;
  details: string | null;
  status: 'pending' | 'investigating' | 'reviewed' | 'resolved' | 'dismissed';
  resolution_note: string | null;
  created_at: string;
}

export interface AdminSosRow {
  id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  trip_id: string | null;
  origin_label: string | null;
  dest_label: string | null;
  trip_status: string | null;
  lat: number | null;
  lng: number | null;
  resolved: boolean;
  resolved_at: string | null;
  created_at: string;
  emergency_contacts: Array<{ name: string; phone: string; relation: string | null }> | null;
}

export interface FuelPriceRow {
  id: string;
  fuel_type: string;
  city: string;
  price_per_unit: number;
  unit: string;
  updated_at: string;
}

export interface AppConfigRow {
  key: string;
  value: string;
  description: string | null;
  updated_at: string;
}

export interface AuditLogRow {
  id: string;
  admin_name: string | null;
  admin_email: string | null;
  action: string;
  target_table: string;
  target_id: string;
  new_value: unknown;
  created_at: string;
}

export function getStoredSession(): { token: string | null; user: AdminUserSession | null } {
  const token = localStorage.getItem(TOKEN_KEY);
  const rawUser = localStorage.getItem(USER_KEY);
  if (!token || !rawUser) return { token: null, user: null };
  try {
    return { token, user: JSON.parse(rawUser) as AdminUserSession };
  } catch {
    return { token: null, user: null };
  }
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { token } = getStoredSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  const json = (await res.json()) as {
    success: boolean;
    data?: T;
    error?: { code?: string; message?: string };
  };

  if (!res.ok || !json.success) {
    if (res.status === 401) clearSession();
    throw new Error(json.error?.message || `Request failed (${res.status})`);
  }

  return json.data as T;
}

export const adminApi = {
  async login(email: string, password: string): Promise<AdminUserSession> {
    const data = await apiRequest<{
      access_token: string;
      user: AdminUserSession;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    if (data.user.role !== 'admin') {
      throw new Error('This account does not have admin permissions.');
    }

    localStorage.setItem(TOKEN_KEY, data.access_token);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    return data.user;
  },

  getStats: () => apiRequest<AdminStats>('/admin/stats'),
  getUsers: (q = '', status = 'all') =>
    apiRequest<AdminUserRow[]>(`/admin/users?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`),
  setUserSuspended: (id: string, suspended: boolean, reason?: string) =>
    apiRequest<{ id: string; is_active: boolean }>(`/admin/users/${id}/suspend`, {
      method: 'PATCH',
      body: JSON.stringify({ suspended, reason }),
    }),
  resetStreak: (id: string) =>
    apiRequest<{ reset: boolean }>(`/admin/users/${id}/reset-streak`, { method: 'PATCH' }),

  getCommunities: () => apiRequest<AdminCommunityRow[]>('/admin/communities'),
  createCommunity: (payload: {
    name: string;
    description?: string;
    category: string;
    city: string;
    invite_code?: string;
  }) =>
    apiRequest<AdminCommunityRow>('/admin/communities', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approveCommunity: (id: string, approve: boolean) =>
    apiRequest<AdminCommunityRow>(`/admin/communities/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approve }),
    }),
  rotateCode: (id: string) =>
    apiRequest<AdminCommunityRow>(`/admin/communities/${id}/rotate-code`, { method: 'POST' }),

  getReports: () => apiRequest<AdminReportRow[]>('/admin/reports'),
  updateReport: (id: string, status: AdminReportRow['status'], resolution_note?: string) =>
    apiRequest<AdminReportRow>(`/admin/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, resolution_note }),
    }),

  getSosLog: () => apiRequest<AdminSosRow[]>('/admin/sos-log'),
  resolveSos: (id: string) =>
    apiRequest<AdminSosRow>(`/admin/sos-log/${id}/resolve`, { method: 'PATCH' }),

  getFuelPrices: () => apiRequest<FuelPriceRow[]>('/admin/fuel-prices'),
  updateFuelPrice: (id: string, price_per_unit: number) =>
    apiRequest<FuelPriceRow>(`/admin/fuel-prices/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ price_per_unit }),
    }),

  getConfig: () => apiRequest<AppConfigRow[]>('/admin/config'),
  updateConfig: (key: string, value: string) =>
    apiRequest<AppConfigRow>('/admin/config', {
      method: 'PATCH',
      body: JSON.stringify({ key, value }),
    }),

  getAuditLog: () => apiRequest<AuditLogRow[]>('/admin/audit-log'),

  runCleanup: () =>
    apiRequest<{
      live_locations_deleted: number;
      refresh_tokens_deleted: number;
      geocoding_cache_deleted: number;
      route_cache_deleted: number;
      ride_alerts_deleted: number;
      notifications_deleted: number;
      rides_needed_deleted: number;
      total_deleted: number;
      ran_at: string;
    }>('/admin/maintenance/cleanup', { method: 'POST' }),
};
