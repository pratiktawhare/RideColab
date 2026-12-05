import { useState } from 'react';
import {
  adminApi,
  type AdminSosRow,
  type AdminReportRow,
  type AdminCommunityRow,
  type AdminUserRow,
  type FuelPriceRow,
  type AppConfigRow,
} from '../api';

export function SosPanel({
  items,
  onRefresh,
}: {
  items: AdminSosRow[];
  onRefresh: () => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleResolve = async (id: string) => {
    setBusyId(id);
    try {
      await adminApi.resolveSos(id);
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="panel-card">
      <div className="row-between">
        <h3>Live SOS Safety Queue</h3>
        <span className="muted">{items.filter((i) => !i.resolved).length} open</span>
      </div>
      {items.length === 0 ? (
        <p className="muted">No SOS alerts triggered.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Status</th>
              <th>User</th>
              <th>Trip Route</th>
              <th>GPS</th>
              <th>Emergency Contacts</th>
              <th>Triggered</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id}>
                <td>
                  <span className={row.resolved ? 'pill-ok' : 'pill-danger'}>
                    {row.resolved ? 'Resolved' : 'OPEN SOS'}
                  </span>
                </td>
                <td>
                  <strong>{row.user_name}</strong>
                  <div className="muted small">{row.user_email}</div>
                </td>
                <td>
                  {row.origin_label && row.dest_label
                    ? `${row.origin_label} → ${row.dest_label}`
                    : '—'}
                </td>
                <td>
                  {row.lat != null && row.lng != null ? (
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${row.lat}&mlon=${row.lng}#map=16/${row.lat}/${row.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="link"
                    >
                      {row.lat.toFixed(4)}, {row.lng.toFixed(4)}
                    </a>
                  ) : (
                    'No GPS'
                  )}
                </td>
                <td>
                  {(row.emergency_contacts ?? []).length > 0 ? (
                    row.emergency_contacts!.map((ec, i) => (
                      <div key={i} className="small">
                        {ec.name}: <strong>{ec.phone}</strong>
                      </div>
                    ))
                  ) : (
                    <span className="muted small">None listed</span>
                  )}
                </td>
                <td className="small">{new Date(row.created_at).toLocaleString()}</td>
                <td>
                  {!row.resolved && (
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={busyId === row.id}
                      onClick={() => void handleResolve(row.id)}
                    >
                      {busyId === row.id ? 'Resolving…' : 'Mark Resolved'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function ReportsPanel({
  items,
  onRefresh,
}: {
  items: AdminReportRow[];
  onRefresh: () => void;
}) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleUpdate = async (id: string, status: AdminReportRow['status']) => {
    setBusyId(id);
    try {
      await adminApi.updateReport(id, status, notes[id]);
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleSuspendTarget = async (userId: string, name: string) => {
    if (!window.confirm(`Suspend user ${name} immediately?`)) return;
    await adminApi.setUserSuspended(userId, true, 'Suspended via moderator report review');
    onRefresh();
  };

  return (
    <div className="panel-card">
      <h3>Safety & Trust Reports</h3>
      {items.length === 0 ? (
        <p className="muted">No reports filed.</p>
      ) : (
        <div className="stack">
          {items.map((r) => (
            <div key={r.id} className="sub-card">
              <div className="row-between">
                <div>
                  <strong>{r.reason}</strong> ·{' '}
                  <span className={r.status === 'pending' ? 'pill-warn' : 'pill'}>{r.status}</span>
                </div>
                <span className="muted small">{new Date(r.created_at).toLocaleString()}</span>
              </div>
              <div className="small">
                <strong>Reporter:</strong> {r.reporter_name} ({r.reporter_email}) ·{' '}
                <strong>Reported:</strong> {r.reported_name} ({r.reported_email}){' '}
                {!r.reported_is_active && <span className="pill-danger">Suspended</span>}
              </div>
              {r.details && <p className="small">{r.details}</p>}
              <div className="row-gap">
                <input
                  className="input"
                  placeholder="Moderator resolution note..."
                  value={notes[r.id] ?? r.resolution_note ?? ''}
                  onChange={(e) => setNotes((p) => ({ ...p, [r.id]: e.target.value }))}
                />
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={busyId === r.id}
                  onClick={() => void handleUpdate(r.id, 'investigating')}
                >
                  Investigate
                </button>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={busyId === r.id}
                  onClick={() => void handleUpdate(r.id, 'resolved')}
                >
                  Resolve
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={busyId === r.id}
                  onClick={() => void handleUpdate(r.id, 'dismissed')}
                >
                  Dismiss
                </button>
                {r.reported_is_active && (
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => void handleSuspendTarget(r.reported_id, r.reported_name)}
                  >
                    Suspend User
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function CommunitiesPanel({
  items,
  onRefresh,
}: {
  items: AdminCommunityRow[];
  onRefresh: () => void;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('college');
  const [city, setCity] = useState('Pune');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      await adminApi.createCommunity({ name: name.trim(), category, city, description });
      setName('');
      setDescription('');
      onRefresh();
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="stack">
      <form className="panel-card stack" onSubmit={(e) => void handleCreate(e)}>
        <h3>Create Official Community</h3>
        <div className="row-gap">
          <input
            className="input"
            placeholder="Community name (e.g. Baner Tech Corridor)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <select className="input" style={{ maxWidth: 160 }} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="college">College</option>
            <option value="workplace">Workplace</option>
            <option value="neighborhood">Area / Corridor</option>
            <option value="general">General</option>
          </select>
          <input
            className="input"
            style={{ maxWidth: 140 }}
            placeholder="City"
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
        </div>
        <div className="row-gap">
          <input
            className="input"
            placeholder="Short description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" disabled={creating}>
            {creating ? 'Creating…' : '+ Create & Activate'}
          </button>
        </div>
      </form>

      <div className="panel-card">
        <h3>Communities Directory & Pending Requests</h3>
        <table className="data-table">
          <thead>
            <tr>
              <th>Community</th>
              <th>Status</th>
              <th>Category</th>
              <th>Members</th>
              <th>Invite Code</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((cm) => (
              <tr key={cm.id}>
                <td>
                  <strong>{cm.name}</strong>
                  <div className="muted small">
                    {cm.city} {cm.creator_name ? `· Requested by ${cm.creator_name}` : ''}
                  </div>
                </td>
                <td>
                  <span
                    className={
                      cm.status === 'pending'
                        ? 'pill-warn'
                        : cm.status === 'approved'
                        ? 'pill-ok'
                        : 'pill-danger'
                    }
                  >
                    {cm.status}
                  </span>
                </td>
                <td>{cm.category}</td>
                <td>{cm.member_count}</td>
                <td className="mono">{cm.invite_code}</td>
                <td>
                  <div className="row-gap">
                    {cm.status === 'pending' && (
                      <>
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => void adminApi.approveCommunity(cm.id, true).then(onRefresh)}
                        >
                          Approve
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => void adminApi.approveCommunity(cm.id, false).then(onRefresh)}
                        >
                          Reject
                        </button>
                      </>
                    )}
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => void adminApi.rotateCode(cm.id).then(onRefresh)}
                    >
                      Rotate Code
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function UsersPanel({
  items,
  weeklyLimit,
  search,
  statusFilter,
  onSearchChange,
  onStatusChange,
  onRefresh,
}: {
  items: AdminUserRow[];
  weeklyLimit: number;
  search: string;
  statusFilter: string;
  onSearchChange: (q: string) => void;
  onStatusChange: (s: string) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="panel-card stack">
      <div className="row-between">
        <h3>User Accounts & Trust</h3>
        <div className="row-gap">
          <input
            className="input"
            placeholder="Search name or email..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          <select className="input" value={statusFilter} onChange={(e) => onStatusChange(e.target.value)}>
            <option value="all">All Users</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </div>

      <table className="data-table">
        <thead>
          <tr>
            <th>User</th>
            <th>Role / Mode</th>
            <th>Trust</th>
            <th>Weekly Trips</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((u) => (
            <tr key={u.id}>
              <td>
                <strong>{u.name}</strong>
                <div className="muted small">{u.email}</div>
              </td>
              <td>
                {u.role} · {u.mode}
              </td>
              <td>
                ⭐ {u.trust_score} <span className="muted small">({u.total_trips} trips)</span>
              </td>
              <td>
                {weeklyLimit > 0 && weeklyLimit < 9999
                  ? `${u.weekly_trips_used} / ${weeklyLimit}`
                  : `${u.weekly_trips_used}`}
              </td>
              <td>
                <span className={u.is_active ? 'pill-ok' : 'pill-danger'}>
                  {u.is_active ? 'Active' : 'Suspended'}
                </span>
              </td>
              <td>
                <div className="row-gap">
                  {u.role !== 'admin' && (
                    <button
                      className={`btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-primary'}`}
                      onClick={() => void adminApi.setUserSuspended(u.id, u.is_active).then(onRefresh)}
                    >
                      {u.is_active ? 'Suspend' : 'Reactivate'}
                    </button>
                  )}
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => void adminApi.resetStreak(u.id).then(onRefresh)}
                  >
                    Reset Streak
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SettingsPanel({
  fuelPrices,
  configs,
  onRefresh,
}: {
  fuelPrices: FuelPriceRow[];
  configs: AppConfigRow[];
  onRefresh: () => void;
}) {
  const [fuelEdits, setFuelEdits] = useState<Record<string, string>>({});
  const [cfgEdits, setCfgEdits] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleSaveFuel = async (fp: FuelPriceRow) => {
    const num = parseFloat(fuelEdits[fp.id] ?? String(fp.price_per_unit));
    if (!Number.isFinite(num) || num <= 0) {
      setSaveError('Please enter a valid positive fuel price.');
      return;
    }
    setSavingKey(fp.id);
    setSaveError(null);
    setSavedKey(null);
    try {
      await adminApi.updateFuelPrice(fp.id, num);
      setSavedKey(fp.id);
      onRefresh();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Failed to save fuel price.');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveConfig = async (cfg: AppConfigRow) => {
    const nextVal = cfgEdits[cfg.key] ?? cfg.value;
    setSavingKey(cfg.key);
    setSaveError(null);
    setSavedKey(null);
    try {
      await adminApi.updateConfig(cfg.key, nextVal);
      setSavedKey(cfg.key);
      onRefresh();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : `Failed to save ${cfg.key}.`);
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="stack">
      {saveError && <div className="alert-error">{saveError}</div>}
      <div className="two-col">
        <div className="panel-card stack">
          <h3>Pune Fuel Prices (Cost Ceiling Baseline)</h3>
          {fuelPrices.map((fp) => (
            <div key={fp.id} className="row-between">
              <div>
                <strong>{fp.fuel_type.toUpperCase()}</strong> ({fp.city})
                <div className="muted small">per {fp.unit}</div>
              </div>
              <div className="row-gap">
                <input
                  className="input"
                  style={{ width: 96 }}
                  type="number"
                  step="0.5"
                  value={fuelEdits[fp.id] ?? String(fp.price_per_unit)}
                  onChange={(e) => setFuelEdits((p) => ({ ...p, [fp.id]: e.target.value }))}
                />
                <button
                  className="btn btn-primary btn-sm"
                  disabled={savingKey === fp.id}
                  onClick={() => void handleSaveFuel(fp)}
                >
                  {savingKey === fp.id ? 'Saving…' : savedKey === fp.id ? 'Saved ✓' : 'Save'}
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="panel-card stack">
          <h3>System Config (`app_config`)</h3>
          {configs.map((cfg) => (
            <div key={cfg.key} className="sub-card">
              <div className="row-between">
                <div>
                  <strong className="mono">{cfg.key}</strong>
                  {cfg.description && <div className="muted small">{cfg.description}</div>}
                </div>
                <div className="row-gap">
                  <input
                    className="input"
                    style={{ width: 140 }}
                    value={cfgEdits[cfg.key] ?? cfg.value}
                    onChange={(e) => setCfgEdits((p) => ({ ...p, [cfg.key]: e.target.value }))}
                  />
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={savingKey === cfg.key}
                    onClick={() => void handleSaveConfig(cfg)}
                  >
                    {savingKey === cfg.key ? 'Saving…' : savedKey === cfg.key ? 'Saved ✓' : 'Save'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
