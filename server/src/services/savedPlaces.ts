// ─────────────────────────────────────────────────────────────
// Saved Places service — 1-tap Home / College / Work pins
// ─────────────────────────────────────────────────────────────
import { query } from '~/db/pool';

export type PlaceType = 'home' | 'work' | 'college' | 'transit' | 'custom';

export interface SavedPlaceRow {
  id: string;
  user_id: string;
  label: string;
  place_type: PlaceType;
  address_label: string;
  lat: number;
  lng: number;
  created_at: string;
}

export async function listSavedPlaces(userId: string): Promise<SavedPlaceRow[]> {
  const res = await query<SavedPlaceRow>(
    `SELECT id, user_id, label, place_type, address_label,
            lat::float8 AS lat, lng::float8 AS lng, created_at
     FROM user_saved_places
     WHERE user_id = $1
     ORDER BY CASE place_type
       WHEN 'home' THEN 0
       WHEN 'college' THEN 1
       WHEN 'work' THEN 2
       WHEN 'transit' THEN 3
       ELSE 4
     END, created_at DESC
     LIMIT 15`,
    [userId],
  );
  return res.rows;
}

export async function createSavedPlace(
  userId: string,
  input: {
    label: string;
    place_type: PlaceType;
    address_label: string;
    lat: number;
    lng: number;
  },
): Promise<SavedPlaceRow> {
  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM user_saved_places WHERE user_id = $1`,
    [userId],
  );
  if (parseInt(countRes.rows[0]?.count ?? '0', 10) >= 15) {
    throw Object.assign(new Error('Maximum 15 saved places reached. Delete one to add another.'), {
      code: 'SAVED_PLACES_LIMIT',
      status: 400,
    });
  }

  const res = await query<SavedPlaceRow>(
    `INSERT INTO user_saved_places (user_id, label, place_type, address_label, lat, lng)
     VALUES ($1, $2, $3, $4, $5::float8, $6::float8)
     RETURNING id, user_id, label, place_type, address_label,
               lat::float8 AS lat, lng::float8 AS lng, created_at`,
    [userId, input.label.trim(), input.place_type, input.address_label.trim(), input.lat, input.lng],
  );
  return res.rows[0]!;
}

export async function deleteSavedPlace(userId: string, placeId: string): Promise<boolean> {
  const res = await query(
    `DELETE FROM user_saved_places WHERE id = $1 AND user_id = $2 RETURNING id`,
    [placeId, userId],
  );
  return res.rows.length > 0;
}
