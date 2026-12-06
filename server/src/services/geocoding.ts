// ─────────────────────────────────────────────────────────────
// Geocoding service — BlaBlaCar / Uber-grade live place search
// ─────────────────────────────────────────────────────────────
// Strategy:
//  1. Versioned cache lookup (`v2:`) in geocoding_cache (24 h TTL).
//  2. Live search in Pune Metro bounding box first (Photon + Nominatim),
//     falling back to India-wide biased search for inter-city routes.
//  3. Builds rich structured addresses (title + detailed subtitle + distance)
//     and prioritizes Pune / exact POIs over distant duplicate village names.
//  4. Offline fallback to DB landmarks ONLY if all live providers fail.
// ─────────────────────────────────────────────────────────────
import crypto from 'crypto';
import { query } from '~/db/pool';
import { cache } from '~/db/cache';
import { env } from '~/config/app';
import { logger } from '~/utils/logger';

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

const PUNE_LAT = 18.5204;
const PUNE_LNG = 73.8567;
// Pune & PCMC Metropolitan Region bounding box [minLon, minLat, maxLon, maxLat]
const PUNE_BBOX = { minLon: 73.55, minLat: 18.25, maxLon: 74.20, maxLat: 18.85 };

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function isInsidePuneMetro(lat: number, lng: number): boolean {
  return (
    lat >= PUNE_BBOX.minLat &&
    lat <= PUNE_BBOX.maxLat &&
    lng >= PUNE_BBOX.minLon &&
    lng <= PUNE_BBOX.maxLon
  );
}

// ── Offline Landmark fallback ──────────────────────────────────
export async function searchLandmarks(q: string): Promise<GeoResult[]> {
  const pattern = `%${q.toLowerCase()}%`;
  const res = await query<{
    name: string;
    category: string;
    lat: number;
    lng: number;
  }>(
    `SELECT name,
            category,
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

  return res.rows.map((r) => {
    const lat = Number(r.lat);
    const lng = Number(r.lng);
    return {
      label: `${r.name}, Pune, Maharashtra`,
      title: r.name,
      subtitle: 'Pune, Maharashtra',
      category: r.category,
      distance_km: haversineKm(PUNE_LAT, PUNE_LNG, lat, lng),
      lat,
      lng,
      source: 'landmark' as const,
    };
  });
}

// ── Get all landmarks (for quick-picks) ───────────────────────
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
    label: `${r.name}, Pune`,
    title: r.name,
    subtitle: 'Pune, Maharashtra',
    category: r.category,
    lat: Number(r.lat),
    lng: Number(r.lng),
    source: 'landmark' as const,
  }));
}

// ── Smart ranking & deduplication ──────────────────────────────
function rankAndDeduplicate(
  items: GeoResult[],
  queryLower: string,
  biasLat: number,
  biasLng: number,
): GeoResult[] {
  // If Pune Metro has rich non-ORS coverage (>= 2 matches), suppress sparse ORS/out-of-city clutter
  const puneMatches = items.filter((item) => isInsidePuneMetro(item.lat, item.lng));
  const richPuneMatches = puneMatches.filter(
    (item) => item.source !== 'ors' || (item.subtitle ?? '').split(',').filter(Boolean).length >= 3,
  );
  const candidates =
    richPuneMatches.length >= 2
      ? richPuneMatches
      : puneMatches.length >= 3
        ? puneMatches
        : items;

  const seen = new Set<string>();
  const unique: GeoResult[] = [];

  for (const item of candidates) {
    // Key keeps distinct streets/roads at ~150m precision so Katraj Bus Stand (Satara Rd)
    // and Katraj Bus Stand (Kondhwa Rd) stay distinct, while duplicate polygons merge.
    const titleKey = (item.title ?? item.label).toLowerCase().trim();
    const subKey = (item.subtitle ?? '').split(',')[0]?.toLowerCase().trim() ?? '';
    const coordKey = `${item.lat.toFixed(3)}|${item.lng.toFixed(3)}`;
    const key = `${titleKey}|${subKey}|${coordKey}`;
    if (seen.has(key)) continue;

    // Merge sparse fallback entries (e.g. "..., MH, India") if a richer entry with the same title is nearby
    const itemRichness = (item.subtitle ?? '').split(',').filter(Boolean).length;
    const nearIdx = unique.findIndex(
      (u) =>
        (u.title ?? u.label).toLowerCase().trim() === titleKey &&
        Math.abs(u.lat - item.lat) < 0.012 &&
        Math.abs(u.lng - item.lng) < 0.012,
    );
    if (nearIdx >= 0) {
      const existing = unique[nearIdx]!;
      const existingRichness = (existing.subtitle ?? '').split(',').filter(Boolean).length;
      if (itemRichness > existingRichness || (itemRichness === existingRichness && existing.source === 'ors' && item.source !== 'ors')) {
        unique[nearIdx] = {
          ...item,
          distance_km: item.distance_km ?? haversineKm(biasLat, biasLng, item.lat, item.lng),
        };
      }
      seen.add(key);
      continue;
    }

    seen.add(key);
    unique.push({
      ...item,
      distance_km: item.distance_km ?? haversineKm(biasLat, biasLng, item.lat, item.lng),
    });
  }

  // Score: Pune Metro bonus + exact title match + token coverage + address richness + proximity
  const tokens = queryLower.split(/\s+/).filter((t) => t.length >= 2);
  const scored = unique.map((item) => {
    let score = 0;
    const titleLow = (item.title ?? item.label).toLowerCase();
    const labelLow = item.label.toLowerCase();
    const subPartsCount = (item.subtitle ?? '').split(',').filter(Boolean).length;

    if (isInsidePuneMetro(item.lat, item.lng)) score += 150;
    if (titleLow === queryLower) score += 60;
    else if (titleLow.startsWith(queryLower)) score += 40;
    else if (titleLow.includes(queryLower)) score += 25;

    let matchedTokens = 0;
    for (const tok of tokens) {
      if (titleLow.includes(tok)) {
        score += 18;
        matchedTokens++;
      } else if (labelLow.includes(tok)) {
        score += 8;
        matchedTokens++;
      }
    }

    // Prefer detailed street/locality addresses over sparse region-only labels
    if (subPartsCount >= 3 && item.source !== 'ors') score += 15;
    if (subPartsCount <= 1 || (item.source === 'ors' && subPartsCount <= 2)) score -= 25;

    // Proximity decay (up to +20 for nearby locations)
    const dist = item.distance_km ?? 50;
    score += Math.max(0, 20 - dist * 0.4);

    return { item, score, matchedTokens };
  });

  // For multi-word queries (e.g. "katraj bus stand"), suppress 1-word partial noise if strong multi-word matches exist
  let filtered = scored;
  if (tokens.length >= 2) {
    const multiMatches = scored.filter((s) => s.matchedTokens >= Math.min(2, tokens.length));
    if (multiMatches.length >= 2) {
      filtered = multiMatches;
    }
  }

  filtered.sort((a, b) => b.score - a.score);
  return filtered.slice(0, 8).map((s) => s.item);
}

// ── Helper to build crisp, unambiguous address parts ──────────
function buildPhotonAddress(p: {
  name?: string;
  street?: string;
  housenumber?: string;
  district?: string;
  locality?: string;
  city?: string;
  county?: string;
  state?: string;
  postcode?: string;
  osm_key?: string;
  osm_value?: string;
  type?: string;
}): { title: string; subtitle: string; label: string; category: string } | null {
  const title = (p.name || p.street || p.district || p.city)?.replace(/\s+/g, ' ').trim();
  if (!title) return null;

  const subParts: string[] = [];
  const pushUnique = (val?: string) => {
    if (!val) return;
    const trimmed = val.replace(/\s+/g, ' ').trim();
    if (!trimmed) return;
    const low = trimmed.toLowerCase();
    if (low === title.toLowerCase()) return;
    if (subParts.some((s) => s.toLowerCase() === low)) return;
    subParts.push(trimmed);
  };

  if (p.housenumber && p.street) {
    pushUnique(`${p.housenumber} ${p.street}`);
  } else {
    pushUnique(p.street);
  }
  pushUnique(p.district || p.locality);

  // Normalize city casing (e.g. "pune" -> "Pune")
  const cityNormalized = p.city ? p.city.charAt(0).toUpperCase() + p.city.slice(1) : undefined;
  pushUnique(cityNormalized);

  // If city isn't Pune/Pimpri-Chinchwad, include county/subdistrict (e.g. "Karmala") so villages aren't confused!
  if (!cityNormalized || !/pune|pimpri/i.test(cityNormalized)) {
    pushUnique(p.county);
  }

  pushUnique(p.state);
  if (p.postcode) pushUnique(p.postcode);

  const subtitle = subParts.join(', ') || 'Maharashtra, India';
  const label = `${title}, ${subtitle}`;
  const category = p.osm_value || p.osm_key || p.type || 'place';

  return { title, subtitle, label, category };
}

// ── 1. Photon Live OSM Search ──────────────────────────────────
async function geocodeWithPhoton(
  q: string,
  biasLat: number,
  biasLng: number,
  usePuneBbox: boolean,
): Promise<GeoResult[]> {
  const bboxParam = usePuneBbox
    ? `&bbox=${PUNE_BBOX.minLon},${PUNE_BBOX.minLat},${PUNE_BBOX.maxLon},${PUNE_BBOX.maxLat}`
    : '';
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${biasLat}&lon=${biasLng}${bboxParam}&limit=10`;
  logger.info({ q, usePuneBbox }, 'calling Photon live geocoding');

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) return [];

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
          postcode?: string;
          countrycode?: string;
          osm_key?: string;
          osm_value?: string;
          type?: string;
        };
      }>;
    };

    const features = (data.features || []).filter(
      (f) => !f.properties.countrycode || f.properties.countrycode.toUpperCase() === 'IN',
    );

    const mapped = features
      .map((f): GeoResult | null => {
        const addr = buildPhotonAddress(f.properties);
        if (!addr) return null;
        const lat = f.geometry.coordinates[1];
        const lng = f.geometry.coordinates[0];
        return {
          label: addr.label,
          title: addr.title,
          subtitle: addr.subtitle,
          category: addr.category,
          distance_km: haversineKm(biasLat, biasLng, lat, lng),
          lat,
          lng,
          source: 'photon',
        };
      })
      .filter((x): x is GeoResult => x !== null);

    return mapped;
  } catch (err) {
    logger.warn({ err, q }, 'Photon geocoding failed or timed out');
    return [];
  }
}

// ── 2. Nominatim Live OSM Search ──────────────────────────────
async function geocodeWithNominatim(
  q: string,
  biasLat: number,
  biasLng: number,
  boundedToPune: boolean,
): Promise<GeoResult[]> {
  const viewbox = `viewbox=${PUNE_BBOX.minLon},${PUNE_BBOX.maxLat},${PUNE_BBOX.maxLon},${PUNE_BBOX.minLat}&bounded=${boundedToPune ? 1 : 0}`;
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&addressdetails=1&countrycodes=in&${viewbox}&limit=8`;
  logger.info({ q, boundedToPune }, 'calling Nominatim live geocoding');

  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'RideColab-Pune/1.0',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) return [];

    const rows = (await response.json()) as Array<{
      display_name: string;
      name?: string;
      type?: string;
      class?: string;
      lat: string;
      lon: string;
      address?: {
        road?: string;
        suburb?: string;
        neighbourhood?: string;
        town?: string;
        village?: string;
        city?: string;
        county?: string;
        state_district?: string;
        state?: string;
        postcode?: string;
      };
    }>;

    return rows.map((r) => {
      const a = r.address;
      const lat = Number(r.lat);
      const lng = Number(r.lon);
      const title = r.name || a?.road || a?.neighbourhood || a?.suburb || r.display_name.split(',')[0]!.trim();

      const subParts: string[] = [];
      const pushUnique = (val?: string) => {
        if (!val) return;
        const t = val.trim();
        if (!t || t.toLowerCase() === title.toLowerCase()) return;
        if (!subParts.some((s) => s.toLowerCase() === t.toLowerCase())) subParts.push(t);
      };

      pushUnique(a?.road);
      pushUnique(a?.neighbourhood || a?.suburb || a?.town || a?.village);
      pushUnique(a?.city || a?.state_district);
      if (!a?.city || !/pune|pimpri/i.test(a.city)) pushUnique(a?.county);
      pushUnique(a?.state);
      pushUnique(a?.postcode);

      const subtitle = subParts.join(', ') || r.display_name;
      return {
        label: `${title}, ${subtitle}`,
        title,
        subtitle,
        category: r.type || r.class || 'place',
        distance_km: haversineKm(biasLat, biasLng, lat, lng),
        lat,
        lng,
        source: 'nominatim' as const,
      };
    });
  } catch (err) {
    logger.warn({ err, q }, 'Nominatim geocoding failed or timed out');
    return [];
  }
}

// ── 3. HeiGIT Pelias (optional if updated key works) ───────────
async function geocodeWithHeiGIT(q: string, biasLat: number, biasLng: number): Promise<GeoResult[]> {
  if (!env.ORS_API_KEY) return [];

  const url = `https://api.heigit.org/pelias/v1/search?api_key=${encodeURIComponent(env.ORS_API_KEY)}&text=${encodeURIComponent(q)}&boundary.country=IN&size=6&focus.point.lat=${biasLat}&focus.point.lon=${biasLng}`;

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return [];

    const data = (await response.json()) as {
      features?: Array<{
        geometry: { coordinates: [number, number] };
        properties: { label: string; name?: string; street?: string; locality?: string; region?: string };
      }>;
    };

    return (data.features || []).map((f) => {
      const p = f.properties;
      const lat = f.geometry.coordinates[1];
      const lng = f.geometry.coordinates[0];
      const title = p.name || p.label.split(',')[0]!.trim();
      const subtitle = p.label.includes(',') ? p.label.slice(p.label.indexOf(',') + 1).trim() : 'India';
      return {
        label: p.label,
        title,
        subtitle,
        category: 'place',
        distance_km: haversineKm(biasLat, biasLng, lat, lng),
        lat,
        lng,
        source: 'ors' as const,
      };
    });
  } catch {
    return [];
  }
}

// ── Reverse Geocoding (for GPS "Use Current Location") ────────
export async function reverseGeocode(lat: number, lng: number): Promise<GeoResult> {
  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        features?: Array<{
          properties: {
            name?: string;
            street?: string;
            district?: string;
            locality?: string;
            city?: string;
            state?: string;
            postcode?: string;
          };
        }>;
      };
      const p = data.features?.[0]?.properties;
      if (p) {
        const addr = buildPhotonAddress(p);
        if (addr) {
          return {
            label: addr.label,
            title: addr.title,
            subtitle: addr.subtitle,
            category: addr.category,
            lat,
            lng,
            source: 'photon',
          };
        }
      }
    }
  } catch {
    // fallback below
  }

  try {
    const lm = await query<{ name: string }>(
      `SELECT name FROM landmarks
       WHERE ST_DWithin(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, 500)
       ORDER BY ST_Distance(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography)
       LIMIT 1`,
      [lng, lat],
    );
    if (lm.rows[0]?.name) {
      return {
        label: `Near ${lm.rows[0].name}, Pune`,
        title: `Near ${lm.rows[0].name}`,
        subtitle: 'Pune, Maharashtra',
        lat,
        lng,
        source: 'landmark',
      };
    }
  } catch {
    // ignore
  }

  return {
    label: `Current Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    title: 'Current Location',
    subtitle: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    lat,
    lng,
    source: 'landmark',
  };
}

// ── Main Search Pipeline ──────────────────────────────────────
export async function geocodeSearch(
  q: string,
  biasLat = PUNE_LAT,
  biasLng = PUNE_LNG,
): Promise<GeoResult[]> {
  const normalized = q.trim();
  if (normalized.length < 2) return [];

  // v2 cache key guarantees stale pre-migration ORS rows are never served
  const cacheInput = `v2:${normalized.toLowerCase()}:${biasLat.toFixed(2)}:${biasLng.toFixed(2)}`;
  const hash = crypto.createHash('sha256').update(cacheInput).digest('hex');
  const redisKey = `geo:${hash}`;

  try {
    const rawCached = await cache.get(redisKey);
    if (rawCached) {
      const parsed = JSON.parse(rawCached) as GeoResult[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        logger.debug({ q: normalized }, 'geocoding v2 redis cache hit');
        return parsed.map((r) => ({ ...r, source: 'cache' as const }));
      }
    }
  } catch (err) {
    logger.warn({ err }, 'Redis geocoding cache read failed; falling back to DB');
  }

  const cached = await query<{ results: GeoResult[] }>(
    `SELECT results FROM geocoding_cache
     WHERE query_hash = $1 AND expires_at > NOW()`,
    [hash],
  );
  if (cached.rows.length > 0 && cached.rows[0]!.results.length > 0) {
    logger.debug({ q: normalized }, 'geocoding v2 cache hit');
    void cache.set(redisKey, JSON.stringify(cached.rows[0]!.results), 86400).catch(() => {});
    return cached.rows[0]!.results;
  }

  // Run Pune-Metro bounded Photon + HeiGIT in parallel, putting detailed Photon first
  const [punePhoton, heigitResults] = await Promise.all([
    geocodeWithPhoton(normalized, biasLat, biasLng, true),
    geocodeWithHeiGIT(normalized, biasLat, biasLng),
  ]);

  let combined: GeoResult[] = [...punePhoton, ...heigitResults];

  // If Pune Photon returns fewer than 3 exact matches, also check Pune Nominatim + India-wide Photon
  if (punePhoton.length < 3) {
    const [puneNom, indiaPhoton] = await Promise.all([
      geocodeWithNominatim(normalized, biasLat, biasLng, true),
      geocodeWithPhoton(normalized, biasLat, biasLng, false),
    ]);
    combined = [...combined, ...puneNom, ...indiaPhoton];
  }

  // If still empty (e.g. outer Maharashtra / highway stop), check India-wide Nominatim
  if (combined.length === 0) {
    const indiaNom = await geocodeWithNominatim(normalized, biasLat, biasLng, false);
    combined = [...indiaNom];
  }

  const ranked = rankAndDeduplicate(combined, normalized.toLowerCase(), biasLat, biasLng);

  if (ranked.length > 0) {
    void cache.set(redisKey, JSON.stringify(ranked), 86400).catch(() => {});
    await query(
      `INSERT INTO geocoding_cache (query_hash, query_text, results, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '24 hours')
       ON CONFLICT (query_hash) DO UPDATE
       SET results = $3, expires_at = NOW() + INTERVAL '24 hours'`,
      [hash, normalized, JSON.stringify(ranked)],
    ).catch(() => {});

    logger.debug({ q: normalized, count: ranked.length }, 'geocoding served from live API');
    return ranked;
  }

  // Offline / emergency fallback
  return searchLandmarks(normalized);
}
