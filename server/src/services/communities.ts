// ─────────────────────────────────────────────────────────────
// Communities service — open membership, peer vouching, feed,
// structured rides-needed board & anti-gaming 1h cached leaderboard
// ─────────────────────────────────────────────────────────────
import crypto from 'crypto';
import { query } from '~/db/pool';
import { cache } from '~/db/cache';
import { recalcTrustScore } from '~/services/ratings';

export interface CommunityRow {
  id: string;
  name: string;
  description: string | null;
  invite_code: string;
  category: string;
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

export interface LeaderboardEntry {
  user_id: string;
  name: string;
  is_verified_member: boolean;
  trust_score: number;
  shared_rides_count: number;
  co2_saved_kg: number;
}

export function generateInviteCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    code += chars[bytes[i]! % chars.length];
  }
  return code;
}

export async function listCommunities(userId: string): Promise<CommunityRow[]> {
  const res = await query<CommunityRow>(
    `SELECT
       c.id, c.name, c.description, c.invite_code, c.category, c.city,
       c.status, c.is_active, c.created_by, c.created_at,
       (SELECT COUNT(*)::int FROM community_members cm WHERE cm.community_id = c.id) AS member_count,
       EXISTS(SELECT 1 FROM community_members cm WHERE cm.community_id = c.id AND cm.user_id = $1) AS is_member,
       COALESCE(
         (SELECT cm.is_verified_member FROM community_members cm WHERE cm.community_id = c.id AND cm.user_id = $1),
         FALSE
       ) AS is_verified_member,
       (SELECT cm.role FROM community_members cm WHERE cm.community_id = c.id AND cm.user_id = $1) AS my_role
     FROM communities c
     WHERE (c.status = 'approved' AND c.is_active = TRUE)
        OR c.created_by = $1
     ORDER BY is_member DESC, member_count DESC, c.created_at DESC`,
    [userId],
  );
  return res.rows;
}

export async function requestCommunity(
  userId: string,
  input: { name: string; description?: string; category?: string; city?: string },
): Promise<CommunityRow> {
  const inviteCode = generateInviteCode(6);
  const res = await query<{ id: string }>(
    `INSERT INTO communities (name, description, invite_code, created_by, status, category, city, is_active)
     VALUES ($1, $2, $3, $4, 'pending', $5, $6, FALSE)
     RETURNING id`,
    [
      input.name.trim(),
      input.description?.trim() || null,
      inviteCode,
      userId,
      input.category ?? 'college',
      input.city?.trim() || 'Pune',
    ],
  );
  const id = res.rows[0]!.id;

  // Creator becomes organizer member once approved
  await query(
    `INSERT INTO community_members (community_id, user_id, role, is_verified_member)
     VALUES ($1, $2, 'admin', TRUE)
     ON CONFLICT DO NOTHING`,
    [id, userId],
  );

  const list = await listCommunities(userId);
  return list.find((c) => c.id === id)!;
}

export async function joinCommunityById(userId: string, communityId: string): Promise<CommunityRow> {
  const cRes = await query<{ id: string; status: string; is_active: boolean }>(
    `SELECT id, status, is_active FROM communities WHERE id = $1`,
    [communityId],
  );
  if (cRes.rows.length === 0) {
    throw Object.assign(new Error('Community not found'), { code: 'NOT_FOUND', status: 404 });
  }
  const comm = cRes.rows[0]!;
  if (comm.status !== 'approved' || !comm.is_active) {
    throw Object.assign(new Error('Community is pending approval or inactive'), { code: 'COMMUNITY_INACTIVE', status: 409 });
  }

  await query(
    `INSERT INTO community_members (community_id, user_id, role)
     VALUES ($1, $2, 'member')
     ON CONFLICT DO NOTHING`,
    [communityId, userId],
  );

  await cache.del(`community:lb:${communityId}`).catch(() => {});
  await recalcTrustScore(userId).catch(() => {});

  const list = await listCommunities(userId);
  return list.find((c) => c.id === communityId)!;
}

export async function joinCommunityByCode(userId: string, inviteCode: string): Promise<CommunityRow> {
  const codeClean = inviteCode.trim().toUpperCase();
  const cRes = await query<{ id: string }>(
    `SELECT id FROM communities WHERE UPPER(invite_code) = $1 AND status = 'approved' AND is_active = TRUE`,
    [codeClean],
  );
  if (cRes.rows.length === 0) {
    throw Object.assign(new Error('No active community matches this invite code'), { code: 'INVALID_CODE', status: 404 });
  }
  return joinCommunityById(userId, cRes.rows[0]!.id);
}

export async function leaveCommunity(userId: string, communityId: string): Promise<void> {
  await query(
    `DELETE FROM community_members WHERE community_id = $1 AND user_id = $2`,
    [communityId, userId],
  );
  await cache.del(`community:lb:${communityId}`).catch(() => {});
  await recalcTrustScore(userId).catch(() => {});
}

export async function vouchMember(
  voucherId: string,
  communityId: string,
  targetUserId: string,
): Promise<{ verified: boolean }> {
  if (voucherId === targetUserId) {
    throw Object.assign(new Error('Cannot vouch for yourself'), { code: 'INVALID_TARGET', status: 400 });
  }

  const memCheck = await query<{ user_id: string }>(
    `SELECT user_id FROM community_members WHERE community_id = $1 AND user_id IN ($2, $3)`,
    [communityId, voucherId, targetUserId],
  );
  const ids = new Set(memCheck.rows.map((r) => r.user_id));
  if (!ids.has(voucherId)) {
    throw Object.assign(new Error('Join the community first to vouch for members'), { code: 'NOT_A_MEMBER', status: 403 });
  }
  if (!ids.has(targetUserId)) {
    throw Object.assign(new Error('Target user is not a member of this community'), { code: 'NOT_FOUND', status: 404 });
  }

  await query(
    `UPDATE community_members
     SET is_verified_member = TRUE, vouched_by = $3, vouched_at = NOW()
     WHERE community_id = $1 AND user_id = $2`,
    [communityId, targetUserId, voucherId],
  );
  await cache.del(`community:lb:${communityId}`).catch(() => {});
  return { verified: true };
}

export async function getCommunityLeaderboard(communityId: string): Promise<LeaderboardEntry[]> {
  const cacheKey = `community:lb:${communityId}`;
  const cached = await cache.get(cacheKey);
  if (cached) {
    return JSON.parse(cached) as LeaderboardEntry[];
  }

  // Anti-gaming: count only completed trips with >= 1 completed booking (driver) OR completed passenger bookings
  const res = await query<LeaderboardEntry>(
    `WITH driver_stats AS (
       SELECT t.rider_id AS uid,
              COUNT(DISTINCT t.id)::int AS drv_trips,
              COALESCE(SUM(t.distance_m), 0)::numeric AS drv_dist_m
       FROM trips t
       WHERE t.status = 'completed'
         AND EXISTS (SELECT 1 FROM bookings b WHERE b.trip_id = t.id AND b.status = 'completed')
       GROUP BY t.rider_id
     ),
     pax_stats AS (
       SELECT b.passenger_id AS uid,
              COUNT(*)::int AS pax_trips,
              COALESCE(SUM(COALESCE(b.sub_leg_distance_km, 0) * 1000), 0)::numeric AS pax_dist_m
       FROM bookings b
       WHERE b.status = 'completed'
       GROUP BY b.passenger_id
     )
     SELECT
       cm.user_id,
       u.name,
       cm.is_verified_member,
       COALESCE(ts.score, 50)::int AS trust_score,
       (COALESCE(ds.drv_trips, 0) + COALESCE(ps.pax_trips, 0))::int AS shared_rides_count,
       ROUND(((COALESCE(ds.drv_dist_m, 0) + COALESCE(ps.pax_dist_m, 0)) / 1000.0 * 0.17)::numeric, 1)::float AS co2_saved_kg
     FROM community_members cm
     JOIN users u ON u.id = cm.user_id AND u.is_active = TRUE
     LEFT JOIN trust_scores ts ON ts.user_id = u.id
     LEFT JOIN driver_stats ds ON ds.uid = u.id
     LEFT JOIN pax_stats ps ON ps.uid = u.id
     WHERE cm.community_id = $1
     ORDER BY shared_rides_count DESC, co2_saved_kg DESC, trust_score DESC
     LIMIT 25`,
    [communityId],
  );

  await cache.set(cacheKey, JSON.stringify(res.rows), 3600);
  return res.rows;
}
