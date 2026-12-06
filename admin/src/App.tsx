import { useState, useEffect, useCallback } from 'react';
import {
  adminApi,
  getStoredSession,
  clearSession,
  type AdminUserSession,
  type AdminStats,
  type AdminSosRow,
  type AdminReportRow,
  type AdminCommunityRow,
  type AdminUserRow,
  type FuelPriceRow,
  type AppConfigRow,
  type AuditLogRow,
} from './api';
import { DashboardPanel } from './components/DashboardPanel';
import {
  SosPanel,
  ReportsPanel,
  CommunitiesPanel,
  UsersPanel,
  SettingsPanel,
} from './components/OperationsPanels';

type Tab = 'overview' | 'sos' | 'reports' | 'communities' | 'users' | 'settings';

export function App() {
  const initial = getStoredSession();
  const [session, setSession] = useState<AdminUserSession | null>(initial.user);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [auditLog, setAuditLog] = useState<AuditLogRow[]>([]);
  const [sosItems, setSosItems] = useState<AdminSosRow[]>([]);
  const [reports, setReports] = useState<AdminReportRow[]>([]);
  const [communities, setCommunities] = useState<AdminCommunityRow[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userStatus, setUserStatus] = useState('all');
  const [fuelPrices, setFuelPrices] = useState<FuelPriceRow[]>([]);
  const [configs, setConfigs] = useState<AppConfigRow[]>([]);

  const loadAll = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const [sRes, aRes, sosRes, repRes, commRes, usrRes, fuelRes, cfgRes] = await Promise.all([
        adminApi.getStats(),
        adminApi.getAuditLog(),
        adminApi.getSosLog(),
        adminApi.getReports(),
        adminApi.getCommunities(),
        adminApi.getUsers(userSearch, userStatus),
        adminApi.getFuelPrices(),
        adminApi.getConfig(),
      ]);
      setStats(sRes);
      setAuditLog(aRes);
      setSosItems(sosRes);
      setReports(repRes);
      setCommunities(commRes);
      setUsers(usrRes);
      setFuelPrices(fuelRes);
      setConfigs(cfgRes);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load admin telemetry');
      if (!getStoredSession().token) setSession(null);
    } finally {
      setLoading(false);
    }
  }, [session, userSearch, userStatus]);

  useEffect(() => {
    if (session) void loadAll();
  }, [session, loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setAuthError(null);
    try {
      const user = await adminApi.login(email.trim(), password);
      setSession(user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    clearSession();
    setSession(null);
  };

  if (!session) {
    return (
      <div className="login-shell">
        <form className="login-card" onSubmit={(e) => void handleLogin(e)}>
          <div className="brand-badge">RideColab Ops</div>
          <h1>Operations & Safety Console</h1>
          <p className="muted">
            Sign in with your administrator credentials to triage SOS alerts, approve communities, and adjust cost-sharing baselines.
          </p>
          {authError && <div className="alert-error">{authError}</div>}
          <label className="field">
            <span>Admin Email</span>
            <input
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@ridecolab.dev"
              required
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={loggingIn}>
            {loggingIn ? 'Authenticating…' : 'Sign In to Console'}
          </button>
          <p className="muted small" style={{ textAlign: 'center', marginTop: 8 }}>
            Non-profit student cost-sharing platform · Zero commission
          </p>
        </form>
      </div>
    );
  }

  const openSosCount = sosItems.filter((i) => !i.resolved).length;
  const openReportsCount = reports.filter((r) => r.status === 'pending' || r.status === 'investigating').length;
  const pendingCommsCount = communities.filter((c) => c.status === 'pending').length;

  return (
    <div className="console-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-dot" />
          <div>
            <strong>RideColab</strong>
            <div className="muted small">Admin Console</div>
          </div>
        </div>

        <nav className="nav-list">
          {(
            [
              { key: 'overview', label: 'Overview & Telemetry', badge: 0 },
              { key: 'sos', label: 'Live SOS Queue', badge: openSosCount, danger: openSosCount > 0 },
              { key: 'reports', label: 'Safety Reports', badge: openReportsCount },
              { key: 'communities', label: 'Communities', badge: pendingCommsCount },
              { key: 'users', label: 'Users & Trust', badge: 0 },
              { key: 'settings', label: 'Fuel & Config', badge: 0 },
            ] as Array<{ key: Tab; label: string; badge: number; danger?: boolean }>
          ).map((item) => (
            <button
              key={item.key}
              className={`nav-btn ${tab === item.key ? 'active' : ''}`}
              onClick={() => setTab(item.key)}
            >
              <span>{item.label}</span>
              {item.badge > 0 && (
                <span className={`nav-badge ${item.danger ? 'danger' : ''}`}>{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="small">
            <strong>{session.name}</strong>
            <div className="muted">{session.email}</div>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <h2>
            {tab === 'overview' && 'Platform Telemetry & Daily Volume'}
            {tab === 'sos' && 'Emergency SOS Safety Queue'}
            {tab === 'reports' && 'User Reports & Moderation'}
            {tab === 'communities' && 'Open Commuter Communities'}
            {tab === 'users' && 'User Management & Trust Resets'}
            {tab === 'settings' && 'Fuel Prices & System Guardrails'}
          </h2>
          <button className="btn btn-secondary btn-sm" onClick={() => void loadAll()} disabled={loading}>
            {loading ? 'Refreshing…' : '↻ Refresh'}
          </button>
        </header>

        {error && <div className="alert-error">{error}</div>}

        {tab === 'overview' && (
          <DashboardPanel
            stats={stats}
            auditLog={auditLog}
            onNavigate={(t) => setTab(t)}
            onRefresh={() => void loadAll()}
          />
        )}
        {tab === 'sos' && <SosPanel items={sosItems} onRefresh={() => void loadAll()} />}
        {tab === 'reports' && <ReportsPanel items={reports} onRefresh={() => void loadAll()} />}
        {tab === 'communities' && (
          <CommunitiesPanel items={communities} onRefresh={() => void loadAll()} />
        )}
        {tab === 'users' && (
          <UsersPanel
            items={users}
            weeklyLimit={parseInt(configs.find((c) => c.key === 'trip.weekly_limit')?.value ?? '14', 10)}
            search={userSearch}
            statusFilter={userStatus}
            onSearchChange={setUserSearch}
            onStatusChange={setUserStatus}
            onRefresh={() => void loadAll()}
          />
        )}
        {tab === 'settings' && (
          <SettingsPanel fuelPrices={fuelPrices} configs={configs} onRefresh={() => void loadAll()} />
        )}
      </main>
    </div>
  );
}

export default App;
