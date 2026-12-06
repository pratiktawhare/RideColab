import { useState } from 'react';
import { adminApi } from '../api';
import type { AdminStats, AuditLogRow } from '../api';

export function DashboardPanel({
  stats,
  auditLog,
  onNavigate,
  onRefresh,
}: {
  stats: AdminStats | null;
  auditLog: AuditLogRow[];
  onNavigate: (tab: 'sos' | 'reports' | 'communities' | 'users') => void;
  onRefresh: () => void;
}) {
  const [cleaning, setCleaning] = useState(false);
  const [cleanupMsg, setCleanupMsg] = useState<string | null>(null);

  if (!stats) {
    return <div className="panel-card">Loading telemetry…</div>;
  }

  const handleCleanup = async () => {
    setCleaning(true);
    setCleanupMsg(null);
    try {
      const res = await adminApi.runCleanup();
      setCleanupMsg(
        `Cleaned ${res.total_deleted} stale rows (${res.live_locations_deleted} live GPS, ${res.route_cache_deleted} routes, ${res.geocoding_cache_deleted} geocodes, ${res.refresh_tokens_deleted} tokens).`,
      );
      onRefresh();
    } catch (err) {
      setCleanupMsg(err instanceof Error ? err.message : 'Storage cleanup failed');
    } finally {
      setCleaning(false);
    }
  };

  const maxTrips = Math.max(1, ...stats.daily_trips.map((d) => d.trips));
  const dbPct = Math.min(100, Math.round((stats.telemetry.db_size_mb / 500) * 100));

  return (
    <div className="stack">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Active Users</div>
          <div className="kpi-value">{stats.users_total}</div>
          <div className="kpi-sub">{stats.users_suspended} suspended</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active Trips</div>
          <div className="kpi-value">{stats.trips_active}</div>
          <div className="kpi-sub">
            {stats.trips_today} posted today · {stats.trips_completed} completed total
          </div>
        </div>
        <div className="kpi-card clickable" onClick={() => onNavigate('communities')}>
          <div className="kpi-label">Communities</div>
          <div className="kpi-value">{stats.communities_approved}</div>
          <div className="kpi-sub">
            {stats.communities_pending > 0 ? (
              <span className="badge-warn">{stats.communities_pending} pending approval</span>
            ) : (
              'All requests reviewed'
            )}
          </div>
        </div>
        <div className="kpi-card clickable" onClick={() => onNavigate('reports')}>
          <div className="kpi-label">Open Reports</div>
          <div className="kpi-value">{stats.reports_pending}</div>
          <div className="kpi-sub">{stats.bookings_total} total bookings</div>
        </div>
        <div
          className={`kpi-card clickable ${stats.sos_open > 0 ? 'kpi-danger' : ''}`}
          onClick={() => onNavigate('sos')}
        >
          <div className="kpi-label">Live SOS Alerts</div>
          <div className="kpi-value">{stats.sos_open}</div>
          <div className="kpi-sub">
            {stats.sos_open > 0 ? 'Requires immediate attention' : 'All clear'}
          </div>
        </div>
      </div>

      <div className="two-col">
        <div className="panel-card">
          <h3>Trips Created (Last 7 Days)</h3>
          <div className="bar-chart" role="img" aria-label="7-day daily trips bar chart">
            {stats.daily_trips.map((d) => {
              const heightPct = Math.max(8, Math.round((d.trips / maxTrips) * 100));
              return (
                <div key={d.day} className="bar-col">
                  <div className="bar-count">{d.trips}</div>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ height: `${heightPct}%` }} />
                  </div>
                  <div className="bar-label">{d.day}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="panel-card">
          <h3>Free-Tier Infrastructure Telemetry</h3>
          <div className="telemetry-list">
            <div className="telemetry-item">
              <div className="row-between">
                <span>Neon Postgres Storage</span>
                <strong>{stats.telemetry.db_size_mb} MB / 500 MB ({dbPct}%)</strong>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${dbPct}%` }} />
              </div>
            </div>
            <div className="telemetry-row">
              <span>Cached Routes (ORS saved)</span>
              <strong>{stats.telemetry.route_cache_count}</strong>
            </div>
            <div className="telemetry-row">
              <span>Cached Geocodes (24h)</span>
              <strong>{stats.telemetry.geocoding_cache_count}</strong>
            </div>
            <div className="telemetry-row">
              <span>Active Ephemeral Live GPS Points</span>
              <strong>{stats.telemetry.live_locations_count}</strong>
            </div>
            <div style={{ marginTop: 12 }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => void handleCleanup()}
                disabled={cleaning}
              >
                {cleaning ? 'Cleaning stale rows…' : '🧹 Run Storage Cleanup'}
              </button>
              {cleanupMsg && (
                <div className="muted small" style={{ marginTop: 6 }}>
                  {cleanupMsg}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="panel-card">
        <h3>Recent Moderator Audit Log</h3>
        {auditLog.length === 0 ? (
          <p className="muted">No moderator actions recorded yet.</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Moderator</th>
                <th>Action</th>
                <th>Target</th>
              </tr>
            </thead>
            <tbody>
              {auditLog.slice(0, 12).map((row) => (
                <tr key={row.id}>
                  <td>{new Date(row.created_at).toLocaleString()}</td>
                  <td>{row.admin_name ?? row.admin_email ?? 'Admin'}</td>
                  <td>
                    <span className="pill">{row.action}</span>
                  </td>
                  <td className="mono">{row.target_table}:{row.target_id.slice(0, 8)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
