import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { CalendarDays, Home, Menu, MessageSquare, Monitor, RefreshCw, ShieldAlert } from 'lucide-react';
import Sidebar from '../components/Sidebar/Sidebar';
import Notifications from '../components/Notifications/Notifications';
import { useChitti } from '../context/ChittiContext';

export default function DashboardLayout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { authState, backendOnline, deviceOnline, confirmedStatus, unlockDashboard, refreshConnection, notify } = useChitti();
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
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-800/70 bg-[#050811]/85 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-xl border border-slate-800 bg-[#091022] p-2 text-slate-300 hover:text-white lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-sm font-semibold text-white sm:text-base">
                CHITTI AI Companion OS
              </h1>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                Seeed XIAO ESP32-S3 • 1.3&quot; SH1106 128×64 OLED Control Center
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                deviceOnline
                  ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                  : 'border-slate-800 bg-[#091022] text-slate-400'
              }`}
              title={
                deviceOnline
                  ? `CHITTI online (${confirmedStatus?.sleeping ? 'Sleeping' : confirmedStatus?.emotion || 'NEUTRAL'})`
                  : 'ESP32-S3 disconnected (Simulation mode)'
              }
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  deviceOnline ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              <span className="hidden xs:inline sm:inline">
                {deviceOnline ? (confirmedStatus?.sleeping ? 'Sleeping' : 'Live') : 'Offline'}
              </span>
            </span>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#091022] px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-[#8b9dff]/40 hover:text-white disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#8b9dff] ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{syncing ? 'Syncing...' : 'Refresh Sync'}</span>
            </button>
          </div>
        </header>

        {/* Initial Session Check Loading Indicator */}
        {!authState.checked && (
          <div className="mx-4 mt-4 sm:mx-6">
            <div className="chitti-glass flex items-center gap-2.5 rounded-2xl px-4 py-3 text-xs text-slate-300">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#8b9dff]" />
              <span>Verifying CHITTI backend session...</span>
            </div>
          </div>
        )}

        {/* Dashboard Authentication Banner if backend requires passcode */}
        {backendOnline && authState.checked && authState.authRequired && !authState.authenticated && (
          <div className="mx-4 mt-4 sm:mx-6">
            <form
              onSubmit={handleUnlock}
              className="chitti-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl border-amber-500/30 p-4"
            >
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="h-5 w-5 shrink-0 text-amber-300" />
                <div>
                  <div className="text-xs font-semibold text-white">Dashboard Locked — Unlock to Send Commands</div>
                  <div className="text-[11px] text-slate-400">
                    Enter your backend <code className="text-[#a8b6ff]">DASHBOARD_PASSCODE</code> (DEVICE_TOKEN stays server-side).
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Dashboard passcode"
                  className="rounded-xl border border-slate-700 bg-[#060a15] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#8b9dff] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={unlocking || !passcode.trim()}
                  className="rounded-xl bg-[#5e72eb] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#6f82f5] disabled:opacity-50"
                >
                  {unlocking ? 'Unlocking...' : 'Unlock'}
                </button>
              </div>
              {authError && <div className="w-full text-xs text-rose-300">{authError}</div>}
            </form>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 pb-24 sm:p-6 lg:pb-6">
          {children}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-around border-t border-slate-800/85 bg-[#060a16]/95 px-1 py-1.5 backdrop-blur-lg lg:hidden"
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
                  `flex min-w-[60px] flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-medium transition ${
                    isActive ? 'text-[#a8b6ff]' : 'text-slate-400 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open full navigation menu"
            className="flex min-w-[60px] flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-medium text-slate-400 hover:text-white"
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
