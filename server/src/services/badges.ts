// ─────────────────────────────────────────────────────────────
// Badges & Achievements service — Phase 12
// ─────────────────────────────────────────────────────────────
import { query } from '~/db/pool';
import { getSavings } from '~/services/savings';

export interface BadgeDefinition {
  key: 'first_ride' | 'ten_trips' | 'eco_warrior' | 'reliable_host' | 'trusted_commuter';
  title: string;
  icon: string;
  description: string;
  target: number;
}

export const BADGE_CATALOG: BadgeDefinition[] = [
  {
    key: 'first_ride',
    title: 'First Shared Ride',
    icon: '🚗',
    description: 'Complete your first shared ride as a rider or passenger.',
    target: 1,
  },
  {
    key: 'ten_trips',
    title: 'Commute Regular',
    icon: '🔟',
    description: 'Complete 10 shared rides on RideColab.',
    target: 10,
  },
  {
    key: 'eco_warrior',
    title: 'Eco Warrior',
    icon: '🌿',
    description: 'Avoid at least 25 kg of CO₂ emissions.',
    target: 25,
  },
  {
    key: 'reliable_host',
    title: 'Reliable Host',
    icon: '🛡️',
    description: 'Host 3 completed shared rides as a rider.',
    target: 3,
  },
  {
    key: 'trusted_commuter',
    title: 'Trusted Commuter',
    icon: '⭐',
    description: 'Reach a trust score of 75+ and join a community.',
    target: 75,
  },
];

export interface BadgeStatus extends BadgeDefinition {
  earned: boolean;
  earned_at: string | null;
  progress: number;
}

export async function evaluateAndGetBadges(userId: string): Promise<{
  badges: BadgeStatus[];
  earned_count: number;
  total_count: number;
}> {
  const [savings, countsRes, existingRes] = await Promise.all([
    getSavings(userId),
    query<{
      hosted_completed: number;
      pax_completed: number;
      trust_score: number;
      in_community: boolean;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM trips t
          WHERE t.rider_id = $1 AND t.status = 'completed'
            AND EXISTS (SELECT 1 FROM bookings b WHERE b.trip_id = t.id AND b.status = 'completed')) AS hosted_completed,
         (SELECT COUNT(*)::int FROM bookings b WHERE b.passenger_id = $1 AND b.status = 'completed') AS pax_completed,
         COALESCE((SELECT ts.score::int FROM trust_scores ts WHERE ts.user_id = $1), 50) AS trust_score,
         EXISTS(SELECT 1 FROM community_members cm WHERE cm.user_id = $1) AS in_community`,
      [userId],
    ),
    query<{ badge_key: string; earned_at: string }>(
      `SELECT badge_key, earned_at FROM user_badges WHERE user_id = $1`,
      [userId],
    ),
  ]);

  const counts = countsRes.rows[0]!;
  const totalSharedRides = counts.hosted_completed + counts.pax_completed;
  const earnedMap = new Map(existingRes.rows.map((r) => [r.badge_key, r.earned_at]));

  const progressFor: Record<BadgeDefinition['key'], { value: number; unlocked: boolean }> = {
    first_ride: { value: totalSharedRides, unlocked: totalSharedRides >= 1 },
    ten_trips: { value: totalSharedRides, unlocked: totalSharedRides >= 10 },
    eco_warrior: { value: Math.round(savings.co2_avoided_kg * 10) / 10, unlocked: savings.co2_avoided_kg >= 25 },
    reliable_host: { value: counts.hosted_completed, unlocked: counts.hosted_completed >= 3 },
    trusted_commuter: {
      value: counts.trust_score,
      unlocked: counts.trust_score >= 75 && counts.in_community,
    },
  };

  for (const def of BADGE_CATALOG) {
    const p = progressFor[def.key];
    if (p.unlocked && !earnedMap.has(def.key)) {
      const ins = await query<{ earned_at: string }>(
        `INSERT INTO user_badges (user_id, badge_key)
         VALUES ($1, $2)
         ON CONFLICT (user_id, badge_key) DO UPDATE SET badge_key = EXCLUDED.badge_key
         RETURNING earned_at`,
        [userId, def.key],
      );
      if (ins.rows[0]) {
        earnedMap.set(def.key, ins.rows[0].earned_at);
      }
    }
  }

  const badges: BadgeStatus[] = BADGE_CATALOG.map((def) => ({
    ...def,
    earned: earnedMap.has(def.key),
    earned_at: earnedMap.get(def.key) ?? null,
    progress: Math.min(def.target, progressFor[def.key].value),
  }));

  return {
    badges,
    earned_count: badges.filter((b) => b.earned).length,
    total_count: badges.length,
  };
}
