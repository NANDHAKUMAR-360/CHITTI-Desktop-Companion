import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { CalendarDays, Home, Menu, MessageSquare, Monitor, Moon, RefreshCw, ShieldAlert, Sun } from 'lucide-react';
import Sidebar from '../components/Sidebar/Sidebar';
import Notifications from '../components/Notifications/Notifications';
import { useChitti } from '../context/ChittiContext';

export default function DashboardLayout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const {
    authState,
    backendOnline,
    deviceOnline,
    connectivityState,
    oledState,
    lastKnownOledState,
    freshnessState,
    confirmedStatus,
    unlockDashboard,
    refreshConnection,
    notify
  } = useChitti();
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [syncing, setSyncing] = useState(false);

  async function handleManualRefresh() {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await refreshConnection({ full: true });
      if (!res || res.superseded) return;
      if (res.error || !res.backendOnline) {
        notify('error', 'Refresh Sync Failed', res.error?.message || 'Unable to reach CHITTI backend.');
        return;
      }
      notify(
        'success',
        'Sync Complete',
        res.deviceOnline ? 'Live ESP32 telemetry updated.' : 'Backend synced • ESP32 offline.'
      );
    } finally {
      setSyncing(false);
    }
  }

  async function handleUnlock(e) {
    e.preventDefault();
    setAuthError('');
    setUnlocking(true);
    try {
      await unlockDashboard(passcode);
      setPasscode('');
    } catch (err) {
      setAuthError(err.message || 'Unlock failed');
    } finally {
      setUnlocking(false);
    }
  }

  return (
    <div className="relative flex min-h-screen bg-[#050811] text-[#eef2ff]">
      {/* Ambient radial glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-[#5e72eb]/10 blur-3xl" />
        <div className="absolute bottom-0 right-0 h-96 w-96 rounded-full bg-[#8b9dff]/8 blur-3xl" />
      </div>

      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-slate-800/75 bg-[#050811]/90 px-3.5 py-2.5 backdrop-blur-md sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="shrink-0 rounded-xl border border-slate-800 bg-[#091022] p-2 text-slate-300 transition hover:border-[#8b9dff]/40 hover:text-white lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold tracking-tight text-white sm:text-base">
                CHITTI AI Companion OS
              </h1>
              <p className="hidden truncate text-[11px] text-slate-400 sm:block">
                Seeed XIAO ESP32-S3 • 1.3&quot; SH1106 128×64 OLED Control Center
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                connectivityState === 'ONLINE'
                  ? 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300'
                  : connectivityState === 'OFFLINE'
                    ? 'border-slate-800 bg-[#091022] text-slate-400'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              }`}
              title={`Device Connectivity: ${connectivityState} • Freshness: ${freshnessState}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connectivityState === 'ONLINE'
                    ? 'bg-emerald-400 animate-pulse'
                    : connectivityState === 'OFFLINE'
                      ? 'bg-slate-500'
                      : 'bg-amber-400'
                }`}
              />
              <span>
                {connectivityState === 'ONLINE'
                  ? 'Device: Online'
                  : connectivityState === 'OFFLINE'
                    ? 'Device: Offline'
                    : 'Device: Unknown'}
              </span>
            </span>

            <span
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition sm:inline-flex ${
                oledState === 'SLEEPING'
                  ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200'
                  : oledState === 'AWAKE'
                    ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                    : 'border-slate-800 bg-[#091022] text-slate-400'
              }`}
              title={
                oledState === 'UNKNOWN' && freshnessState === 'STALE' && lastKnownOledState !== 'UNKNOWN'
                  ? `Physical OLED state unconfirmed (last reported ${lastKnownOledState.toLowerCase()}, telemetry stale)`
                  : `Physical OLED: ${oledState}`
              }
            >
              {oledState === 'SLEEPING' ? (
                <Moon className="h-3 w-3 text-indigo-300" aria-hidden="true" />
              ) : oledState === 'AWAKE' ? (
                <Sun className="h-3 w-3 text-emerald-300" aria-hidden="true" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-slate-500" aria-hidden="true" />
              )}
              <span>
                {oledState === 'SLEEPING'
                  ? 'OLED: Sleeping'
                  : oledState === 'AWAKE'
                    ? `OLED: Awake${confirmedStatus?.emotion && confirmedStatus.emotion !== 'NEUTRAL' ? ` (${confirmedStatus.emotion})` : ''}`
                    : 'OLED: Unknown'}
              </span>
            </span>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={syncing}
              aria-label={syncing ? 'Syncing telemetry' : 'Refresh device sync'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#091022] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-[#8b9dff]/45 hover:bg-[#0e1730] hover:text-white disabled:opacity-60 sm:px-3"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#8b9dff] ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">{syncing ? 'Syncing...' : 'Refresh Sync'}</span>
            </button>
          </div>
        </header>

        {/* Initial Session Check Loading Indicator */}
        {!authState.checked && (
          <div className="mx-3.5 mt-3.5 sm:mx-6 sm:mt-4">
            <div className="chitti-glass flex items-center gap-2.5 rounded-2xl px-4 py-3 text-xs text-slate-300">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#8b9dff]" aria-hidden="true" />
              <span>Verifying CHITTI backend session...</span>
            </div>
          </div>
        )}

        {/* Dashboard Authentication Banner if backend requires passcode */}
        {backendOnline && authState.checked && authState.authRequired && !authState.authenticated && (
          <div className="mx-3.5 mt-3.5 sm:mx-6 sm:mt-4">
            <form
              onSubmit={handleUnlock}
              className="chitti-glass flex flex-col gap-3 rounded-2xl border-amber-500/35 p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4"
            >
              <div className="flex items-start gap-2.5 sm:items-center">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300 sm:mt-0" aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold text-white">Dashboard Locked — Unlock to Send Commands</div>
                  <div className="text-[11px] text-slate-400">
                    Enter your backend <code className="text-[#a8b6ff]">DASHBOARD_PASSCODE</code> (DEVICE_TOKEN stays server-side).
                  </div>
                </div>
              </div>

              <div className="flex w-full items-center gap-2 sm:w-auto">
                <input
                  type="password"
                  aria-label="Dashboard passcode"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Dashboard passcode"
                  className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#060a15] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#8b9dff] focus:outline-none sm:w-48 sm:flex-none"
                />
                <button
                  type="submit"
                  disabled={unlocking || !passcode.trim()}
                  className="shrink-0 rounded-xl bg-[#5e72eb] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#6f82f5] disabled:opacity-50"
                >
                  {unlocking ? 'Unlocking...' : 'Unlock'}
                </button>
              </div>
              {authError && <div className="w-full text-xs text-rose-300">{authError}</div>}
            </form>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 p-3.5 pb-24 sm:p-6 lg:pb-8">
          {children}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-around gap-1 border-t border-slate-800/85 bg-[#060a16]/95 px-2 py-1.5 backdrop-blur-lg lg:hidden"
        >
          {[
            { to: '/', label: 'Home', icon: Home },
            { to: '/studio', label: 'Studio', icon: Monitor },
            { to: '/chat', label: 'AI Chat', icon: MessageSquare },
            { to: '/calendar', label: 'Calendar', icon: CalendarDays }
          ].map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex flex-1 flex-col items-center gap-0.5 rounded-xl px-1.5 py-1.5 text-[10px] font-medium transition ${
                    isActive
                      ? 'bg-[#141f42] text-[#b8c4ff] shadow-[inset_0_1px_0_rgba(168,182,255,0.2)]'
                      : 'text-slate-400 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open full navigation menu"
            className="flex flex-1 flex-col items-center gap-0.5 rounded-xl px-1.5 py-1.5 text-[10px] font-medium text-slate-400 transition hover:text-white"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
            <span>Menu</span>
          </button>
        </nav>
      </div>

      <Notifications />
    </div>
  );
}
