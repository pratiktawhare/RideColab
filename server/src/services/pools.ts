// ─────────────────────────────────────────────────────────────
// Carpool Pools service — buddy groups & non-monetary ride-turn tally
// Strictly respects the Money Rule: zero money handled by app
// ─────────────────────────────────────────────────────────────
import { query } from '~/db/pool';
import { generateInviteCode } from '~/services/communities';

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

export async function listMyPools(userId: string): Promise<PoolSummary[]> {
  const res = await query<PoolSummary>(
    `SELECT p.id, p.name, p.description, p.invite_code, p.created_at,
            pm.role AS my_role,
            (SELECT COUNT(*)::int FROM carpool_pool_members m WHERE m.pool_id = p.id) AS member_count,
            (SELECT COUNT(*)::int FROM pool_turn_logs l WHERE l.pool_id = p.id) AS turns_count
     FROM carpool_pools p
     JOIN carpool_pool_members pm ON pm.pool_id = p.id AND pm.user_id = $1
     ORDER BY p.created_at DESC`,
    [userId],
  );
  return res.rows;
}

export async function createPool(
  userId: string,
  input: { name: string; description?: string },
): Promise<PoolSummary> {
  const code = generateInviteCode(6);
  const res = await query<{ id: string }>(
    `INSERT INTO carpool_pools (name, description, invite_code, created_by)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [input.name.trim(), input.description?.trim() || null, code, userId],
  );
  const poolId = res.rows[0]!.id;

  await query(
    `INSERT INTO carpool_pool_members (pool_id, user_id, role)
     VALUES ($1, $2, 'admin')
     ON CONFLICT DO NOTHING`,
    [poolId, userId],
  );

  const list = await listMyPools(userId);
  return list.find((p) => p.id === poolId)!;
}

export async function joinPoolByCode(userId: string, inviteCode: string): Promise<PoolSummary> {
  const codeClean = inviteCode.trim().toUpperCase();
  const res = await query<{ id: string }>(
    `SELECT id FROM carpool_pools WHERE UPPER(invite_code) = $1`,
    [codeClean],
  );
  if (res.rows.length === 0) {
    throw Object.assign(new Error('No carpool pool found with this invite code'), {
      code: 'INVALID_CODE',
      status: 404,
    });
  }
  const poolId = res.rows[0]!.id;

  await query(
    `INSERT INTO carpool_pool_members (pool_id, user_id, role)
     VALUES ($1, $2, 'member')
     ON CONFLICT DO NOTHING`,
    [poolId, userId],
  );

  const list = await listMyPools(userId);
  return list.find((p) => p.id === poolId)!;
}

export async function leavePool(userId: string, poolId: string): Promise<void> {
  await query(
    `DELETE FROM carpool_pool_members WHERE pool_id = $1 AND user_id = $2`,
    [poolId, userId],
  );
}

export async function getPoolDetail(userId: string, poolId: string): Promise<{
  pool: PoolSummary;
  members: PoolMemberTally[];
  recent_turns: PoolTurnLog[];
}> {
  const myList = await listMyPools(userId);
  const pool = myList.find((p) => p.id === poolId);
  if (!pool) {
    throw Object.assign(new Error('You are not a member of this pool'), {
      code: 'FORBIDDEN',
      status: 403,
    });
  }

  const [membersRes, turnsRes] = await Promise.all([
    query<PoolMemberTally>(
      `SELECT m.user_id, u.name, m.role, m.joined_at,
              (SELECT COUNT(*)::int FROM pool_turn_logs l WHERE l.pool_id = m.pool_id AND l.driver_id = m.user_id) AS turns_driven
       FROM carpool_pool_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.pool_id = $1
       ORDER BY turns_driven DESC, m.joined_at ASC`,
      [poolId],
    ),
    query<PoolTurnLog>(
      `SELECT l.id, l.driver_id, u.name AS driver_name, l.trip_date::text,
              l.notes, l.settled_in_person, l.created_at
       FROM pool_turn_logs l
       JOIN users u ON u.id = l.driver_id
       WHERE l.pool_id = $1
       ORDER BY l.trip_date DESC, l.created_at DESC
       LIMIT 30`,
      [poolId],
    ),
  ]);

  return {
    pool,
    members: membersRes.rows,
    recent_turns: turnsRes.rows,
  };
}

export async function logPoolTurn(
  userId: string,
  poolId: string,
  input: { driver_id?: string; trip_date?: string; notes?: string; settled_in_person?: boolean },
): Promise<PoolTurnLog> {
  const memCheck = await query(
    `SELECT 1 FROM carpool_pool_members WHERE pool_id = $1 AND user_id = $2`,
    [poolId, userId],
  );
  if (memCheck.rows.length === 0) {
    throw Object.assign(new Error('Join this pool first to log turns'), {
      code: 'FORBIDDEN',
      status: 403,
    });
  }

  const driverId = input.driver_id ?? userId;
  const drvCheck = await query(
    `SELECT 1 FROM carpool_pool_members WHERE pool_id = $1 AND user_id = $2`,
    [poolId, driverId],
  );
  if (drvCheck.rows.length === 0) {
    throw Object.assign(new Error('Driver must be a member of this pool'), {
      code: 'INVALID_TARGET',
      status: 400,
    });
  }

  const ins = await query<{ id: string }>(
    `INSERT INTO pool_turn_logs (pool_id, driver_id, trip_date, notes, settled_in_person, logged_by)
     VALUES ($1, $2, COALESCE($3::date, CURRENT_DATE), $4, $5, $6)
     RETURNING id`,
    [poolId, driverId, input.trip_date ?? null, input.notes?.trim() || null, input.settled_in_person ?? true, userId],
  );

  const rowRes = await query<PoolTurnLog>(
    `SELECT l.id, l.driver_id, u.name AS driver_name, l.trip_date::text,
            l.notes, l.settled_in_person, l.created_at
     FROM pool_turn_logs l
     JOIN users u ON u.id = l.driver_id
     WHERE l.id = $1`,
    [ins.rows[0]!.id],
  );
  return rowRes.rows[0]!;
}
