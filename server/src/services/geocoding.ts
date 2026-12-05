// ─────────────────────────────────────────────────────────────
// Geocoding service — Live OpenStreetMap / HeiGIT exact place search
// ─────────────────────────────────────────────────────────────
// Strategy:
//  1. Check geocoding_cache (24 h TTL by SHA-256 hash of normalized query).
//  2. On cache miss, query live providers:
//     a) HeiGIT Pelias (if ORS_API_KEY allows)
//     b) Photon by Komoot (live OpenStreetMap search, Pune-biased, no key needed)
//     c) OpenStreetMap Nominatim (live fallback if Photon returns empty)
//  3. Cache successful live results for 24 h.
//  4. Fallback to DB landmarks table ONLY if all live providers are offline/unavailable.
// ─────────────────────────────────────────────────────────────
import crypto from 'crypto';
import { query } from '~/db/pool';
import { env } from '~/config/app';
import { logger } from '~/utils/logger';

export interface GeoResult {
  label: string;
  lat: number;
  lng: number;
  source: 'landmark' | 'cache' | 'ors' | 'photon' | 'nominatim';
}

const PUNE_LAT = 18.5204;
const PUNE_LNG = 73.8567;

// ── Offline Landmark fallback ──────────────────────────────────
export async function searchLandmarks(q: string): Promise<GeoResult[]> {
  const pattern = `%${q.toLowerCase()}%`;
  const res = await query<{
    name: string;
    lat: number;
    lng: number;
  }>(
    `SELECT name,
            ST_Y(location::geometry) AS lat,
            ST_X(location::geometry) AS lng
     FROM landmarks
     WHERE LOWER(name) LIKE $1
        OR LOWER(name_hi) LIKE $1
        OR LOWER(name_mr) LIKE $1
     ORDER BY name
     LIMIT 10`,
    [pattern],
  );

  return res.rows.map((r) => ({
    label: r.name,
    lat: Number(r.lat),
    lng: Number(r.lng),
    source: 'landmark' as const,
  }));
}

// ── Get all landmarks (for empty-query quick-picks) ───────────
export async function getAllLandmarks(): Promise<GeoResult[]> {
  const res = await query<{
    name: string;
    lat: number;
    lng: number;
    category: string;
  }>(
    `SELECT name,
            ST_Y(location::geometry) AS lat,
            ST_X(location::geometry) AS lng,
            category
     FROM landmarks
     ORDER BY category, name
     LIMIT 50`,
  );

  return res.rows.map((r) => ({
    label: r.name,
    lat: Number(r.lat),
    lng: Number(r.lng),
    source: 'landmark' as const,
  }));
}

// ── Deduplicate near-identical place results ──────────────────
function deduplicateResults(items: GeoResult[]): GeoResult[] {
  const seen = new Set<string>();
  const out: GeoResult[] = [];
  for (const item of items) {
    const key = `${item.label.toLowerCase()}|${item.lat.toFixed(3)}|${item.lng.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= 8) break;
  }
  return out;
}

// ── 1. HeiGIT Pelias Geocoding (migrated from api.openrouteservice.org) ──
async function geocodeWithHeiGIT(q: string): Promise<GeoResult[]> {
  if (!env.ORS_API_KEY) return [];

  const url = `https://api.heigit.org/pelias/v1/search?api_key=${encodeURIComponent(env.ORS_API_KEY)}&text=${encodeURIComponent(q)}&boundary.country=IN&size=6&focus.point.lat=${PUNE_LAT}&focus.point.lon=${PUNE_LNG}`;

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) {
      logger.debug({ status: response.status, q }, 'HeiGIT Pelias unavailable — trying Photon');
      return [];
    }

    const data = (await response.json()) as {
      features?: Array<{
        geometry: { coordinates: [number, number] };
        properties: { label: string };
      }>;
    };

    return (data.features || []).map((f) => ({
      label: f.properties.label,
      lat: f.geometry.coordinates[1],
      lng: f.geometry.coordinates[0],
      source: 'ors' as const,
    }));
  } catch {
    return [];
  }
}

// ── 2. Photon Live OpenStreetMap Geocoding (Pune-biased, no key needed) ──
async function geocodeWithPhoton(q: string): Promise<GeoResult[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${PUNE_LAT}&lon=${PUNE_LNG}&limit=10`;
  logger.info({ q }, 'calling Photon live geocoding');

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      logger.warn({ status: response.status, q }, 'Photon geocoding failed');
      return [];
    }

    const data = (await response.json()) as {
      features?: Array<{
        geometry: { coordinates: [number, number] };
        properties: {
          name?: string;
          street?: string;
          housenumber?: string;
          district?: string;
          locality?: string;
          city?: string;
          county?: string;
          state?: string;
          countrycode?: string;
        };
      }>;
    };

    const features = (data.features || []).filter(
      (f) => !f.properties.countrycode || f.properties.countrycode.toUpperCase() === 'IN',
    );

    const mapped: GeoResult[] = features
      .map((f): GeoResult | null => {
        const p = f.properties;
        const parts: string[] = [];
        if (p.name) parts.push(p.name);
        if (p.street && p.street !== p.name) parts.push(p.street);
        if (p.district && !parts.includes(p.district)) parts.push(p.district);
        else if (p.locality && !parts.includes(p.locality)) parts.push(p.locality);
        if (p.city && !parts.includes(p.city)) parts.push(p.city);
        if (p.state && parts.length < 3 && !parts.includes(p.state)) parts.push(p.state);

        const label = parts.join(', ');
        if (!label) return null;

        return {
          label,
          lat: f.geometry.coordinates[1],
          lng: f.geometry.coordinates[0],
          source: 'photon',
        };
      })
      .filter((x): x is GeoResult => x !== null);

    return deduplicateResults(mapped);
  } catch (err) {
    logger.warn({ err, q }, 'Photon geocoding failed or timed out');
    return [];
  }
}

// ── 3. Nominatim Live OSM Geocoding (secondary live fallback) ──
async function geocodeWithNominatim(q: string): Promise<GeoResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&addressdetails=1&countrycodes=in&viewbox=73.55,18.78,74.15,18.30&bounded=0&limit=6`;
  logger.info({ q }, 'calling Nominatim live geocoding');

  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'RideColab-Pune/1.0',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return [];

    const rows = (await response.json()) as Array<{
      display_name: string;
      name?: string;
      lat: string;
      lon: string;
      address?: {
        road?: string;
        suburb?: string;
        neighbourhood?: string;
        town?: string;
        city?: string;
        state_district?: string;
      };
    }>;

    const mapped: GeoResult[] = rows.map((r) => {
      const a = r.address;
      const parts: string[] = [];
      if (r.name) parts.push(r.name);
      if (a?.road && !parts.includes(a.road)) parts.push(a.road);
      const area = a?.neighbourhood || a?.suburb || a?.town;
      if (area && !parts.includes(area)) parts.push(area);
      const city = a?.city || a?.state_district;
      if (city && !parts.includes(city)) parts.push(city);

      return {
        label: parts.length > 0 ? parts.join(', ') : r.display_name,
        lat: Number(r.lat),
        lng: Number(r.lon),
        source: 'nominatim' as const,
      };
    });

    return deduplicateResults(mapped);
  } catch (err) {
    logger.warn({ err, q }, 'Nominatim geocoding failed or timed out');
    return [];
  }
}

// ── Reverse Geocoding (for GPS "Use Current Location") ────────
export async function reverseGeocode(lat: number, lng: number): Promise<GeoResult> {
  // 1. Try Photon reverse
  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        features?: Array<{
          properties: { name?: string; street?: string; district?: string; city?: string };
        }>;
      };
      const p = data.features?.[0]?.properties;
      if (p) {
        const parts = [p.name, p.street, p.district, p.city].filter(
          (v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i,
        );
        if (parts.length > 0) {
          return { label: parts.join(', '), lat, lng, source: 'photon' };
        }
      }
    }
  } catch {
    // fallback below
  }

  // 2. Fallback: nearest DB landmark within 500m
  try {
    const lm = await query<{ name: string }>(
      `SELECT name FROM landmarks
       WHERE ST_DWithin(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, 500)
       ORDER BY ST_Distance(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography)
       LIMIT 1`,
      [lng, lat],
    );
    if (lm.rows[0]?.name) {
      return { label: `Near ${lm.rows[0].name}`, lat, lng, source: 'landmark' };
    }
  } catch {
    // ignore
  }

  return {
    label: `Current Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    lat,
    lng,
    source: 'landmark',
  };
}

// ── Main search: Cache -> Live (HeiGIT -> Photon -> Nominatim) -> DB Landmarks fallback ──
export async function geocodeSearch(q: string): Promise<GeoResult[]> {
  const normalized = q.trim();
  if (normalized.length < 2) return [];

  const hash = crypto.createHash('sha256').update(normalized.toLowerCase()).digest('hex');

  // 1. Cache check
  const cached = await query<{ results: GeoResult[] }>(
    `SELECT results FROM geocoding_cache
     WHERE query_hash = $1 AND expires_at > NOW()`,
    [hash],
  );
  if (cached.rows.length > 0 && cached.rows[0]!.results.length > 0) {
    logger.debug({ q: normalized }, 'geocoding cache hit');
    return cached.rows[0]!.results;
  }

  // 2. Live search: HeiGIT Pelias -> Photon -> Nominatim
  let liveResults = await geocodeWithHeiGIT(normalized);
  if (liveResults.length === 0) {
    liveResults = await geocodeWithPhoton(normalized);
  }
  if (liveResults.length === 0) {
    liveResults = await geocodeWithNominatim(normalized);
  }

  if (liveResults.length > 0) {
    await query(
      `INSERT INTO geocoding_cache (query_hash, query_text, results, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '24 hours')
       ON CONFLICT (query_hash) DO UPDATE
       SET results = $3, expires_at = NOW() + INTERVAL '24 hours'`,
      [hash, normalized, JSON.stringify(liveResults)],
    ).catch(() => {});

    logger.debug({ q: normalized, count: liveResults.length }, 'geocoding served from live API');
    return liveResults;
  }

  // 3. Emergency fallback to DB landmarks only when live APIs return empty / offline
  const landmarks = await searchLandmarks(normalized);
  if (landmarks.length > 0) {
    logger.debug({ q: normalized, count: landmarks.length }, 'geocoding fallback served from landmarks');
    return landmarks;
  }

  return [];
}
