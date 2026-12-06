// ─────────────────────────────────────────────────────────────
// API service — typed fetch wrapper with JWT + refresh rotation
// ─────────────────────────────────────────────────────────────
import { env } from '@/constants/env';
import { useAuthStore } from '@/store/authStore';

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

async function refreshTokens(): Promise<string | null> {
  const { refreshToken, setTokens, logout } = useAuthStore.getState();
  if (!refreshToken) { logout(); return null; }

  try {
    const res = await fetch(`${env.API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    // Only logout on explicit auth rejection (token invalid/expired).
    // On 5xx or network errors, preserve the session and let the
    // original request fail — don't punish the user for a server blip.
    if (res.status === 401 || res.status === 403) {
      logout();
      return null;
    }
    if (!res.ok) {
      // Server error or network issue — don't logout, just fail this refresh
      return null;
    }

    const json = await res.json() as { data: { access_token: string; refresh_token: string } };
    setTokens(json.data.access_token, json.data.refresh_token);
    return json.data.access_token;
  } catch {
    // Network error — server unreachable, don't logout
    return null;
  }
}


let refreshing: Promise<string | null> | null = null;

async function request<T>(
  path: string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  const { accessToken } = useAuthStore.getState();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;

  const res = await fetch(`${env.API_URL}${path}`, { ...options, headers });

  if (res.status === 401 && !retried) {
    // Deduplicate concurrent refresh calls
    if (!refreshing) refreshing = refreshTokens().finally(() => { refreshing = null; });
    const newToken = await refreshing;
    if (!newToken) throw new ApiError('AUTH_INVALID_TOKEN', 'Session expired', 401);
    return request<T>(path, options, true);
  }

  const body = await res.json() as { success: boolean; data: T; error?: { code: string; message: string } };

  if (!res.ok || !body.success) {
    throw new ApiError(
      body.error?.code ?? 'UNKNOWN',
      body.error?.message ?? 'Request failed',
      res.status,
    );
  }

  return body.data;
}

// ─── Auth endpoints ───────────────────────────────────────────
export const authApi = {
  register: (email: string, password: string, name: string) =>
    request<{ access_token: string; refresh_token: string; user: import('@/store/authStore').AuthUser }>(
      '/auth/register', { method: 'POST', body: JSON.stringify({ email, password, name }) },
    ),

  login: (email: string, password: string) =>
    request<{ access_token: string; refresh_token: string; user: import('@/store/authStore').AuthUser }>(
      '/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) },
    ),

  logout: () => request<void>('/auth/logout', { method: 'POST' }),

  consent: () => request<void>('/auth/consent', { method: 'POST' }),

  googleIdToken: (idToken: string) =>
    request<{ access_token: string; refresh_token: string; user: import('@/store/authStore').AuthUser }>(
      '/auth/google/id-token', { method: 'POST', body: JSON.stringify({ id_token: idToken }) },
    ),
};

// ─── User endpoints ───────────────────────────────────────────
export const userApi = {
  me: () => request<import('@/store/authStore').AuthUser>('/users/me'),
  updateMe: (data: Partial<import('@/store/authStore').AuthUser>) =>
    request<import('@/store/authStore').AuthUser>('/users/me', { method: 'PATCH', body: JSON.stringify(data) }),
  switchMode: (mode: 'rider' | 'passenger') =>
    request<{ mode: string }>('/users/me/settings', { method: 'PATCH', body: JSON.stringify({ mode }) }),
  updateSettings: (data: { mode?: 'rider' | 'passenger'; language?: 'en' | 'hi' | 'mr'; dark_mode?: boolean }) =>
    request<{ mode: string; language?: string; dark_mode?: boolean }>('/users/me/settings', {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  exportData: () => request<Record<string, unknown>>('/users/me/export'),
  deleteAccount: () => request<{ deleted: boolean }>('/users/me', { method: 'DELETE' }),
};

// ─── Catalog & Vehicles endpoints ─────────────────────────────
export interface VehicleCatalogItem {
  id: string;
  type: 'car' | 'bike' | 'auto' | 'ev' | string;
  make: string;
  model: string;
  variant: string | null;
  fuel_type: 'petrol' | 'diesel' | 'cng' | 'electric' | string;
  claimed_kmpl: number | null;
  kwh_per_100km: number | null;
  seats: number;
}

export interface MyVehicle {
  id: string;
  catalog_id: string;
  plate_number: string;
  color: string;
  seats_offered: number;
  is_private_plate: boolean;
  verification_status: 'unverified' | 'pending' | 'verified';
  type: string;
  make: string;
  model: string;
  variant: string | null;
  fuel_type: string;
  claimed_kmpl: number | null;
  kwh_per_100km: number | null;
  seats: number;
  is_custom: boolean;
}

export const catalogApi = {
  vehicles: (params?: { type?: string; make?: string; q?: string }) => {
    const q = new URLSearchParams(params as Record<string, string>).toString();
    return request<VehicleCatalogItem[]>(`/catalog/vehicles${q ? `?${q}` : ''}`);
  },
};

export const vehiclesApi = {
  mine: () => request<MyVehicle[]>('/users/me/vehicles'),

  add: (payload: {
    catalog_id?: string;
    custom?: {
      type: 'car' | 'bike' | 'ev';
      make: string;
      model: string;
      variant?: string;
      fuel_type: 'petrol' | 'diesel' | 'cng' | 'electric';
      seats?: number;
    };
    plate_number: string;
    color?: string;
    seats_offered?: number;
    is_private_plate?: boolean;
  }) =>
    request<MyVehicle>('/users/me/vehicles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  update: (id: string, payload: { plate_number?: string; color?: string; seats_offered?: number }) =>
    request<MyVehicle>(`/users/me/vehicles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  remove: (id: string) =>
    request<{ message: string }>(`/users/me/vehicles/${id}`, { method: 'DELETE' }),
};

// ─── Fare endpoints ───────────────────────────────────────────
export interface FareEstimate {
  low: number;
  high: number;
  cap: number;
  per_seat_min: number;
  per_seat_recommended_low: number;
  per_seat_recommended_high: number;
  per_seat_default: number;
  per_seat_cap: number;
  breakdown: {
    fuel_type: string;
    fuel_price: number;
    claimed_kmpl: number | null;
    kwh_per_100km: number | null;
    real_world_factor: number;
    maintenance_per_km?: number;
    vehicle_type?: string;
    distance_km: number;
    cost_per_km_low: number;
    cost_per_km_high: number;
  };
}

export const fareApi = {
  estimate: (vehicleId: string, distanceM: number, seats: number) => {
    const q = new URLSearchParams({
      vehicle_id: vehicleId,
      distance_m: String(distanceM),
      seats: String(seats),
    }).toString();
    return request<FareEstimate>(`/fare/estimate?${q}`);
  },
};

// ─── Geocoding endpoints ──────────────────────────────────────
export interface GeoResult {
  label: string;
  title?: string;
  subtitle?: string;
  category?: string;
  distance_km?: number;
  lat: number;
  lng: number;
  source: 'landmark' | 'cache' | 'ors' | 'photon' | 'nominatim';
}

export const geocodingApi = {
  landmarks: () => request<GeoResult[]>('/geocoding/landmarks'),
  search: (q: string, coords?: { lat: number; lng: number }) => {
    const params = new URLSearchParams({ q });
    if (coords) {
      params.set('lat', String(coords.lat));
      params.set('lng', String(coords.lng));
    }
    return request<GeoResult[]>(`/geocoding/search?${params.toString()}`);
  },
  reverse: (lat: number, lng: number) =>
    request<GeoResult>(`/geocoding/reverse?lat=${lat}&lng=${lng}`),
};

// ─── Trips endpoints ──────────────────────────────────────────
export interface Stopover {
  order: number;
  label: string;
  lat: number;
  lng: number;
  est_offset_mins?: number;
}

export interface TripPreferences {
  chat: 'quiet' | 'friendly' | 'chatty';
  smoking: boolean;
  pets: boolean;
  music: boolean;
  luggage: 'small' | 'medium' | 'large';
  spare_helmet: boolean;
}

export interface Trip {
  id: string;
  rider_id: string;
  origin_label: string;
  origin_lat: number;
  origin_lng: number;
  dest_label: string;
  dest_lat: number;
  dest_lng: number;
  depart_at: string;
  seats_total: number;
  seats_available: number;
  fare_set: number;
  fare_per_seat?: number | null;
  fare_recommended_low?: number | null;
  fare_recommended_high?: number | null;
  fare_cap: number;
  status: 'open' | 'full' | 'in_progress' | 'completed' | 'cancelled';
  vehicle_id: string | null;
  vehicle_name?: string;
  vehicle_type?: string;
  is_recurring: boolean;
  rrule: string | null;
  community_id: string | null;
  notes: string | null;
  distance_m: number | null;
  duration_s: number | null;
  created_at: string;
  stopovers?: Stopover[];
  route_geojson?: string | null;
  rider_name?: string;
  rider_trust?: number;
  rider_avg_rating?: number;
  rider_total_trips?: number;
  bookings?: Booking[];
  bookings_count?: number | string;
  corridor_radius_m?: number;
  instant_book?: boolean;
  allow_enroute_pickup?: boolean;
  max_two_in_back?: boolean;
  prefs?: TripPreferences;
  return_trip_id?: string | null;
}

export interface RouteStep {
  instruction: string;
  road: string;
  distance_m: number;
  duration_s: number;
  lat: number;
  lng: number;
  maneuver_type: string;
  maneuver_modifier?: string;
}

export interface RouteLegSummary {
  from_label: string;
  to_label: string;
  distance_m: number;
  duration_s: number;
}

export interface RouteDirections {
  distance_m: number;
  duration_s: number;
  steps: RouteStep[];
  legs: RouteLegSummary[];
  geojson: object;
}

export interface CreateTripPayload {
  origin_label: string;
  origin_lat: number;
  origin_lng: number;
  dest_label: string;
  dest_lat: number;
  dest_lng: number;
  depart_at: string;
  seats_total: number;
  fare_set?: number;
  fare_per_seat?: number;
  vehicle_id: string;
  community_id?: string;
  is_recurring?: boolean;
  rrule?: string;
  notes?: string;
  is_women_only?: boolean;
  stopovers?: Stopover[];
  corridor_radius_m?: number;
  instant_book?: boolean;
  allow_enroute_pickup?: boolean;
  max_two_in_back?: boolean;
  prefs?: TripPreferences;
  return_depart_at?: string;
}

export const tripsApi = {
  create: (payload: CreateTripPayload) =>
    request<Trip & { fare_estimate: FareEstimate; return_trip_id?: string | null }>(
      '/trips',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  mine: (page = 1) => request<Trip[]>(`/trips/mine?page=${page}`),
  get: (id: string) => request<Trip>(`/trips/${id}`),
  directions: (id: string) => request<RouteDirections>(`/trips/${id}/directions`),
  start: (id: string) => request<Trip>(`/trips/${id}/start`, { method: 'POST' }),
  complete: (id: string) => request<Trip>(`/trips/${id}/complete`, { method: 'POST' }),
  suggestStopovers: (coords: { origin_lat: number; origin_lng: number; dest_lat: number; dest_lng: number }) =>
    request<Array<{ name: string; lat: number; lng: number; category: string; position_fraction: number }>>(
      `/trips/suggest-stopovers?origin_lat=${coords.origin_lat}&origin_lng=${coords.origin_lng}&dest_lat=${coords.dest_lat}&dest_lng=${coords.dest_lng}`,
    ),
  update: (id: string, data: Partial<Pick<Trip, 'fare_set' | 'fare_per_seat' | 'seats_total' | 'notes' | 'depart_at' | 'instant_book' | 'allow_enroute_pickup' | 'max_two_in_back' | 'prefs'>>) =>
    request<Trip>(`/trips/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  cancel: (id: string, reason?: string) =>
    request<{ message: string; cancelled_bookings?: number }>(`/trips/${id}`, {
      method: 'DELETE',
      ...(reason ? { body: JSON.stringify({ reason }) } : {}),
    }),
};

// ─── Health & Version check ───────────────────────────────────
export interface VersionInfo {
  version: string;
  minClientVersion: string;
  apkUrl: string | null;
  otaChannel?: string;
}

export const healthApi = {
  check: () =>
    fetch(`${env.API_URL}/health`)
      .then((r) => r.json() as Promise<{ success: boolean }>)
      .catch(() => ({ success: false })),
  version: () =>
    fetch(`${env.API_URL}/version`)
      .then((r) => r.json() as Promise<{ success: boolean; data?: VersionInfo }>)
      .catch(() => ({ success: false as const, data: undefined })),
};

// ─── Search (Phase 7) ──────────────────────────────────────────
export interface SmartPickup {
  lat: number;
  lng: number;
  landmark: string | null;
}

export interface MatchResult {
  trip_id: string;
  rider_id: string;
  rider_name: string;
  trust_score: number;
  rider_avg_rating?: number;
  rider_total_trips?: number;
  departure_time: string;
  origin_label: string;
  destination_label: string;
  origin_lat?: number;
  origin_lng?: number;
  dest_lat?: number;
  dest_lng?: number;
  route_geojson?: string | null;
  seats_available: number;
  seats_total?: number;
  fare_set: number | null;
  fare_per_seat?: number | null;
  fare_cap: number;
  pro_rata_fare_set: number | null;
  pro_rata_fare_cap: number;
  sub_leg_distance_km: number;
  total_distance_km?: number;
  duration_mins?: number;
  walking_distance_m: number;
  relative_time_badge: string;
  is_women_only: boolean;
  instant_book?: boolean;
  allow_enroute_pickup?: boolean;
  trip_status?: 'open' | 'in_progress';
  max_two_in_back?: boolean;
  prefs?: TripPreferences;
  vehicle_type: string;
  vehicle_make: string;
  vehicle_model: string;
  registration_suffix: string;
  community_id: string | null;
  notes: string | null;
  smart_pickup: SmartPickup;
  smart_dropoff?: SmartPickup;
  stopovers?: Stopover[];
  score: number;
  score_breakdown: {
    route_overlap: number;
    time_fit: number;
    detour: number;
    trust: number;
    preferences: number;
  };
}

export interface RideSearchParams {
  pickup_lat: number;
  pickup_lng: number;
  dropoff_lat: number;
  dropoff_lng: number;
  departure_time: string;
  seats?: number;
  radius_m?: number;
  window_mins?: number;
  women_only?: boolean;
  instant_only?: boolean;
  community_id?: string | null;
  vehicle_type?: string | null;
}

export const searchApi = {
  searchRides: (params: RideSearchParams) =>
    request<MatchResult[]>('/search/rides', {
      method: 'POST',
      body: JSON.stringify(params),
    }),
};

// ─────────────────────────────────────────────────────────────
// Booking types
// ─────────────────────────────────────────────────────────────
export interface Booking {
  id: string;
  trip_id: string;
  passenger_id: string;
  rider_id: string;
  status: 'pending' | 'accepted' | 'started' | 'completed' | 'declined' | 'cancelled';
  seats_booked: number;
  pickup_label: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_label: string | null;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  pickup_landmark?: string | null;
  dropoff_landmark?: string | null;
  walking_distance_m?: number | null;
  sub_leg_distance_km?: number | null;
  boarding_otp?: string | null;
  boarded_at?: string | null;
  cash_acknowledged_at?: string | null;
  fare_share: number | null;
  ride_code: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  // joined trip fields
  origin_label: string;
  dest_label: string;
  origin_lat?: number;
  origin_lng?: number;
  dest_lat?: number;
  dest_lng?: number;
  route_geojson?: string | null;
  depart_at: string;
  trip_status?: string;
  instant_book?: boolean;
  allow_enroute_pickup?: boolean;
  max_two_in_back?: boolean;
  prefs?: TripPreferences;
  rider_name: string;
  rider_upi?: string | null;
  rider_trust: number;
  passenger_name?: string;
  passenger_trust?: number;
  vehicle_type?: string;
  vehicle_make: string;
  vehicle_model: string;
  plate_number: string;
  stopovers?: Stopover[];
  // Phase 9 safety fields
  helmet_checked_at?: string | null;
  safe_arrival_at?: string | null;
}

export interface ChatMessage {
  id: string;
  sender_id: string;
  sender_name: string;
  body: string;
  created_at: string;
  is_mine: boolean;
}

export interface CreateBookingParams {
  trip_id: string;
  seats_booked?: number;
  pickup_label?: string;
  pickup_lat?: number;
  pickup_lng?: number;
  dropoff_label?: string;
  dropoff_lat?: number;
  dropoff_lng?: number;
  pickup_landmark?: string;
  dropoff_landmark?: string;
  walking_distance_m?: number;
  sub_leg_distance_km?: number;
  fare_share?: number;
}

// ─────────────────────────────────────────────────────────────
// Booking API
// ─────────────────────────────────────────────────────────────
export const bookingApi = {
  create: (params: CreateBookingParams) =>
    request<Booking>('/bookings', { method: 'POST', body: JSON.stringify(params) }),

  mine: () => request<Booking[]>('/bookings/mine'),

  getById: (id: string) => request<Booking>(`/bookings/${id}`),

  accept: (id: string) =>
    request<Booking>(`/bookings/${id}/accept`, { method: 'POST' }),

  decline: (id: string) =>
    request<{ declined: boolean }>(`/bookings/${id}/decline`, { method: 'POST' }),

  cancel: (id: string, reason?: string) =>
    request<{ cancelled: boolean }>(`/bookings/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  generateRideCode: (id: string) =>
    request<{ ride_code: string }>(`/bookings/${id}/ride-code`, { method: 'POST' }),

  startRide: (id: string, ride_code: string) =>
    request<Booking>(`/bookings/${id}/start`, {
      method: 'POST',
      body: JSON.stringify({ ride_code }),
    }),

  complete: (id: string) =>
    request<Booking>(`/bookings/${id}/complete`, { method: 'POST' }),

  verifyBoardingOtp: (id: string, otp: string) =>
    request<{ success: boolean; message: string; bookedAt: string }>(
      `/bookings/${id}/board`,
      { method: 'POST', body: JSON.stringify({ otp }) },
    ),

  acknowledgeCash: (id: string) =>
    request<{ acknowledged_at: string }>(`/bookings/${id}/cash-ack`, { method: 'POST' }),

  getMessages: (id: string) => request<ChatMessage[]>(`/bookings/${id}/messages`),

  sendMessage: (id: string, body: string) =>
    request<ChatMessage>(`/bookings/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),

  registerPushToken: (push_token: string) =>
    request<{ registered: boolean }>('/bookings/push-token', {
      method: 'POST',
      body: JSON.stringify({ push_token }),
    }),
};

// ─── Live Ride & Safety API (Phase 9) ─────────────────────────
export interface LiveLocationPoint {
  userId: string;
  lat: number;
  lng: number;
  bearing?: number;
  speed?: number;
  ts: number;
}

export interface SosResponse {
  sos_id: string;
  emergency_contacts: Array<{ name: string; phone: string }>;
}

export const liveApi = {
  /** Generate or retrieve share link for a trip (rider only) */
  shareLink: (tripId: string) =>
    request<{ share_token: string; share_url: string }>(`/trips/${tripId}/live-share`, {
      method: 'POST',
    }),

  /** Get all live locations for a trip (occupants only) */
  getLocations: (tripId: string) => request<LiveLocationPoint[]>(`/live/${tripId}`),

  /** Trigger SOS — returns sos_id + emergency contacts */
  triggerSos: (tripId: string, lat?: number, lng?: number) =>
    request<SosResponse>(`/trips/${tripId}/sos`, {
      method: 'POST',
      body: JSON.stringify({ lat, lng }),
    }),

  /** Log helmet check for a booking */
  helmetCheck: (bookingId: string) =>
    request<{ helmet_checked: boolean }>(`/bookings/${bookingId}/helmet-check`, {
      method: 'POST',
    }),

  /** Log safe arrival for a booking */
  safeArrival: (bookingId: string) =>
    request<{ safe_arrival_logged: boolean }>(`/bookings/${bookingId}/safe-arrival`, {
      method: 'POST',
    }),
};

// ─── Ratings & Trust API (Phase 10) ───────────────────────────
export interface Review {
  id: string;
  booking_id: string;
  reviewer_id: string;
  reviewer_name?: string;
  reviewee_id: string;
  rating: number;
  tags: string[];
  comment: string | null;
  created_at: string;
}

export interface RatingInput {
  rating: number;
  tags: string[];
  comment?: string;
}

export interface TrustScoreInfo {
  score: number;
  badge: 'New' | 'Regular' | 'Trusted' | 'Verified';
  avg_rating: number;
  total_trips: number;
  total_ratings: number;
  community_member: boolean;
  profile_complete: boolean;
  cancellation_rate: number;
}

export interface SavingsSummary {
  money_saved: number;
  co2_avoided_kg: number;
  commute_streak: number;
  total_trips: number;
  total_distance_km: number;
}

export interface PublicUserProfile {
  id: string;
  name: string;
  trust_score: number;
  avg_rating: number;
  total_ratings: number;
  total_trips: number;
  community_member: boolean;
  created_at: string;
}

export interface ReportInput {
  reported_id: string;
  booking_id?: string;
  reason: string;
  details?: string;
}

export interface Report {
  id: string;
  reporter_id: string;
  reported_id: string;
  booking_id: string | null;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
}

export const ratingsApi = {
  rate: (bookingId: string, data: RatingInput) =>
    request<Review>(`/bookings/${bookingId}/rate`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getUserRatings: (userId: string, page = 1) =>
    request<{ reviews: Review[]; total: number; page: number }>(`/users/${userId}/ratings?page=${page}`),

  getUserTrust: (userId: string) => request<TrustScoreInfo>(`/users/${userId}/trust`),

  getTags: () => request<string[]>('/ratings/tags'),
};

export const savingsApi = {
  getSavings: () => request<SavingsSummary>('/users/me/savings'),
};

export const trustApi = {
  blockUser: (userId: string) =>
    request<{ blocked: boolean }>(`/users/${userId}/block`, { method: 'POST' }),

  unblockUser: (userId: string) =>
    request<{ blocked: boolean }>(`/users/${userId}/block`, { method: 'DELETE' }),

  fileReport: (data: ReportInput) =>
    request<Report>('/reports', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getPublicProfile: (userId: string) => request<PublicUserProfile>(`/users/${userId}`),
};

// ─── Communities, Ride Alerts & Notification Inbox (Phase 11) ─
export interface Community {
  id: string;
  name: string;
  description: string | null;
  invite_code: string;
  category: 'college' | 'workplace' | 'neighborhood' | 'general' | string;
  city: string;
  status: 'pending' | 'approved' | 'rejected';
  is_active: boolean;
  created_by: string | null;
  member_count: number;
  is_member: boolean;
  is_verified_member: boolean;
  my_role: 'admin' | 'member' | null;
  created_at: string;
}

export interface CommunityMember {
  user_id: string;
  name: string;
  role: 'admin' | 'member';
  is_verified_member: boolean;
  joined_at: string;
  trust_score: number;
}

export interface CommunityPost {
  id: string;
  community_id: string;
  author_id: string;
  author_name: string;
  title: string | null;
  body: string;
  is_pinned: boolean;
  created_at: string;
}

export interface CommunityRideNeeded {
  id: string;
  community_id: string;
  requester_id: string;
  requester_name: string;
  requester_trust: number;
  origin_label: string;
  origin_lat: number;
  origin_lng: number;
  dest_label: string;
  dest_lat: number;
  dest_lng: number;
  depart_at: string;
  seats_needed: number;
  notes: string | null;
  status: string;
  created_at: string;
}

export interface LeaderboardEntry {
  user_id: string;
  name: string;
  is_verified_member: boolean;
  trust_score: number;
  shared_rides_count: number;
  co2_saved_kg: number;
}

export const communitiesApi = {
  list: () => request<Community[]>('/communities'),

  requestNew: (data: {
    name: string;
    description?: string;
    category?: 'college' | 'workplace' | 'neighborhood' | 'general';
    city?: string;
  }) =>
    request<Community>('/communities/request', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  join: (communityId: string, invite_code?: string) =>
    request<Community>(`/communities/${communityId}/join`, {
      method: 'POST',
      body: JSON.stringify(invite_code ? { invite_code } : {}),
    }),

  joinByCode: (invite_code: string) =>
    request<Community>('/communities/join-by-code', {
      method: 'POST',
      body: JSON.stringify({ invite_code }),
    }),

  leave: (communityId: string) =>
    request<{ left: boolean }>(`/communities/${communityId}/leave`, { method: 'DELETE' }),

  vouch: (communityId: string, target_user_id: string) =>
    request<{ verified: boolean }>(`/communities/${communityId}/vouch`, {
      method: 'POST',
      body: JSON.stringify({ target_user_id }),
    }),

  members: (communityId: string) =>
    request<CommunityMember[]>(`/communities/${communityId}/members`),

  feed: (communityId: string) =>
    request<CommunityPost[]>(`/communities/${communityId}/feed`),

  createPost: (communityId: string, data: { title?: string; body: string; is_pinned?: boolean }) =>
    request<CommunityPost>(`/communities/${communityId}/posts`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  ridesNeeded: (communityId: string) =>
    request<CommunityRideNeeded[]>(`/communities/${communityId}/rides-needed`),

  createRideNeeded: (
    communityId: string,
    data: {
      origin_label: string;
      origin_lat: number;
      origin_lng: number;
      dest_label: string;
      dest_lat: number;
      dest_lng: number;
      depart_at: string;
      seats_needed?: number;
      notes?: string;
    },
  ) =>
    request<CommunityRideNeeded>(`/communities/${communityId}/rides-needed`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  leaderboard: (communityId: string) =>
    request<LeaderboardEntry[]>(`/communities/${communityId}/leaderboard`),
};

export interface RideAlert {
  id: string;
  user_id: string;
  community_id: string | null;
  origin_label: string;
  origin_lat: number;
  origin_lng: number;
  dest_label: string;
  dest_lat: number;
  dest_lng: number;
  depart_from: string;
  depart_to: string;
  radius_m: number;
  seats_needed: number;
  is_active: boolean;
  last_matched_trip_id: string | null;
  created_at: string;
}

export const rideAlertsApi = {
  list: () => request<RideAlert[]>('/ride-alerts'),

  create: (data: {
    community_id?: string | null;
    origin_label: string;
    origin_lat: number;
    origin_lng: number;
    dest_label: string;
    dest_lat: number;
    dest_lng: number;
    depart_from: string;
    depart_to: string;
    radius_m?: number;
    seats_needed?: number;
  }) =>
    request<RideAlert>('/ride-alerts', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  remove: (id: string) =>
    request<{ deleted: boolean }>(`/ride-alerts/${id}`, { method: 'DELETE' }),
};

export interface UserNotification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  is_read: boolean;
  created_at: string;
}

export const notificationsApi = {
  list: (limit = 30) =>
    request<{ items: UserNotification[]; unread_count: number }>(`/notifications?limit=${limit}`),

  markRead: (id: string) =>
    request<{ id: string; is_read: boolean }>(`/notifications/${id}/read`, { method: 'PATCH' }),

  markAllRead: () =>
    request<{ updated: boolean }>('/notifications/read-all', { method: 'POST' }),
};

// ─── Saved Places, Schedules, Pools & Eco Badges (Phase 12) ───
export type PlaceType = 'home' | 'work' | 'college' | 'transit' | 'custom';

export interface SavedPlace {
  id: string;
  user_id: string;
  label: string;
  place_type: PlaceType;
  address_label: string;
  lat: number;
  lng: number;
  created_at: string;
}

export const savedPlacesApi = {
  list: () => request<SavedPlace[]>('/users/me/saved-places'),

  create: (data: {
    label: string;
    place_type: PlaceType;
    address_label: string;
    lat: number;
    lng: number;
  }) =>
    request<SavedPlace>('/users/me/saved-places', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  remove: (id: string) =>
    request<{ deleted: boolean }>(`/users/me/saved-places/${id}`, { method: 'DELETE' }),
};

export interface CommuteSchedule {
  id: string;
  user_id: string;
  label: string;
  role: 'passenger' | 'rider';
  origin_label: string;
  origin_lat: number;
  origin_lng: number;
  dest_label: string;
  dest_lat: number;
  dest_lng: number;
  depart_time: string;
  days_of_week: number[];
  radius_m: number;
  is_active: boolean;
  created_at: string;
}

export interface ScheduleSuggestion {
  schedule_id: string;
  schedule_label: string;
  depart_time: string;
  origin_label: string;
  origin_lat: number;
  origin_lng: number;
  dest_label: string;
  dest_lat: number;
  dest_lng: number;
  matching_trips: Array<{
    trip_id: string;
    rider_name: string;
    rider_trust: number;
    origin_label: string;
    dest_label: string;
    depart_at: string;
    seats_available: number;
    fare_per_seat: number | null;
    fare_set: number | null;
  }>;
}

export const schedulesApi = {
  list: () => request<CommuteSchedule[]>('/users/me/schedules'),

  create: (data: {
    label: string;
    role?: 'passenger' | 'rider';
    origin_label: string;
    origin_lat: number;
    origin_lng: number;
    dest_label: string;
    dest_lat: number;
    dest_lng: number;
    depart_time: string;
    days_of_week?: number[];
    radius_m?: number;
  }) =>
    request<CommuteSchedule>('/users/me/schedules', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  remove: (id: string) =>
    request<{ deleted: boolean }>(`/users/me/schedules/${id}`, { method: 'DELETE' }),

  suggestions: () => request<ScheduleSuggestion[]>('/users/me/schedule-suggestions'),
};

export interface PoolSummary {
  id: string;
  name: string;
  description: string | null;
  invite_code: string;
  member_count: number;
  turns_count: number;
  my_role: 'admin' | 'member';
  created_at: string;
}

export interface PoolMemberTally {
  user_id: string;
  name: string;
  role: 'admin' | 'member';
  turns_driven: number;
  joined_at: string;
}

export interface PoolTurnLog {
  id: string;
  driver_id: string;
  driver_name: string;
  trip_date: string;
  notes: string | null;
  settled_in_person: boolean;
  created_at: string;
}

export interface PoolDetail {
  pool: PoolSummary;
  members: PoolMemberTally[];
  recent_turns: PoolTurnLog[];
}

export const poolsApi = {
  list: () => request<PoolSummary[]>('/pools'),

  create: (data: { name: string; description?: string }) =>
    request<PoolSummary>('/pools', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  joinByCode: (invite_code: string) =>
    request<PoolSummary>('/pools/join-by-code', {
      method: 'POST',
      body: JSON.stringify({ invite_code }),
    }),

  leave: (id: string) =>
    request<{ left: boolean }>(`/pools/${id}/leave`, { method: 'DELETE' }),

  detail: (id: string) => request<PoolDetail>(`/pools/${id}`),

  logTurn: (
    id: string,
    data: { driver_id?: string; trip_date?: string; notes?: string; settled_in_person?: boolean },
  ) =>
    request<PoolTurnLog>(`/pools/${id}/turns`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

export interface BadgeStatus {
  key: 'first_ride' | 'ten_trips' | 'eco_warrior' | 'reliable_host' | 'trusted_commuter';
  title: string;
  icon: string;
  description: string;
  target: number;
  earned: boolean;
  earned_at: string | null;
  progress: number;
}

export interface BadgesResponse {
  badges: BadgeStatus[];
  earned_count: number;
  total_count: number;
}

export const badgesApi = {
  getMyBadges: () => request<BadgesResponse>('/users/me/badges'),
};
