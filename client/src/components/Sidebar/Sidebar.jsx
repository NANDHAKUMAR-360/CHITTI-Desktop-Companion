import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Home,
  Monitor,
  Activity,
  MessageSquare,
  CalendarDays,
  Settings,
  Sparkles,
  Lock,
  BookOpen,
  Cpu,
  Presentation,
  PanelLeftClose,
  PanelLeftOpen,
  X
} from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';

const SIDEBAR_COLLAPSED_KEY = 'chitti.ui.sidebarCollapsed';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/studio', label: 'Display Studio', icon: Monitor },
  { to: '/monitor', label: 'Device Monitor', icon: Activity },
  { to: '/calendar', label: 'Calendar & Reminders', icon: CalendarDays },
  { to: '/overview', label: 'Project Overview', icon: BookOpen },
  { to: '/presentation', label: 'Project Presentation', icon: Presentation },
  { to: '/wiring', label: 'Hardware & Wiring', icon: Cpu },
  { to: '/chat', label: 'AI Chat', icon: MessageSquare },
  { to: '/settings', label: 'Settings', icon: Settings }
];

export default function Sidebar({ open, onClose }) {
  const {
    deviceOnline,
    connectivityState,
    oledState,
    backendOnline,
    replayIntro,
    authState,
    lockDashboard
  } = useChitti();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(collapsed));
    } catch {}
  }, [collapsed]);

  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <>
      {open && (
        <div
          onClick={onClose}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-black/65 backdrop-blur-xs lg:hidden"
        />
      )}

      <aside
        aria-label="Sidebar navigation"
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-[#8b9dff]/14 bg-[#060a16]/95 p-3.5 backdrop-blur-xl transition-all duration-200 lg:static lg:translate-x-0 ${
          open ? 'translate-x-0 w-72' : '-translate-x-full w-72'
        } ${collapsed ? 'lg:w-[4.75rem] lg:px-2.5' : 'lg:w-68 lg:p-4'}`}
      >
        {/* Brand & Collapse Controls */}
        <div className={`mb-5 flex items-center ${collapsed ? 'lg:flex-col lg:gap-2.5 lg:justify-center justify-between' : 'justify-between px-1'}`}>
          <div className={`flex items-center gap-2.5 ${collapsed ? 'lg:justify-center' : ''}`}>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#8b9dff]/35 bg-[#121c3b] shadow-[0_0_20px_rgba(110,130,255,0.2)]">
              <div className="flex gap-1" aria-hidden="true">
                <span className="h-2.5 w-1.5 rounded-sm bg-[#b8c4ff]" />
                <span className="h-2.5 w-1.5 rounded-sm bg-[#b8c4ff]" />
              </div>
            </div>
            <div className={collapsed ? 'lg:hidden' : ''}>
              <div className="text-sm font-bold tracking-wider text-white">CHITTI AI</div>
              <div className="text-[10px] uppercase tracking-widest text-[#8b9dff]">Control Center</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden rounded-xl border border-slate-800/80 bg-[#080e20] p-1.5 text-slate-400 transition hover:border-[#8b9dff]/40 hover:text-white lg:inline-flex"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" aria-hidden="true" /> : <PanelLeftClose className="h-4 w-4" aria-hidden="true" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Primary navigation" className="chitti-scroll flex-1 space-y-1 overflow-y-auto pr-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={onClose}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `group relative flex items-center rounded-2xl text-sm font-medium transition ${
                    collapsed ? 'gap-3 px-3.5 py-2.5 lg:justify-center lg:px-0 lg:py-2.5' : 'gap-3 px-3.5 py-2.5'
                  } ${
                    isActive
                      ? 'chitti-glow-ring bg-[#141f42] text-white'
                      : 'text-slate-400 hover:bg-slate-900/85 hover:text-slate-100'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-1.5 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-[#a8b6ff] ${
                          collapsed ? 'lg:left-1' : ''
                        }`}
                      />
                    )}
                    <Icon
                      className={`h-4 w-4 shrink-0 transition ${
                        isActive ? 'text-[#b8c4ff]' : 'text-[#8b9dff]/85 group-hover:text-[#a8b6ff]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Footer Status & Actions */}
        <div className="mt-4 space-y-2 border-t border-slate-800/80 pt-3.5">
          <div
            title={
              collapsed
                ? `Backend: ${backendOnline ? 'Connected' : 'Offline'} | ESP32-S3: ${connectivityState} | OLED: ${oledState}`
                : undefined
            }
            className={`rounded-2xl border border-slate-800/85 bg-[#080e1f] text-xs ${
              collapsed ? 'p-3 lg:flex lg:flex-col lg:items-center lg:gap-2 lg:p-2' : 'p-3'
            }`}
          >
            <div className={`flex items-center ${collapsed ? 'justify-between lg:justify-center lg:gap-1.5' : 'justify-between'}`}>
              <span className={`flex items-center gap-1.5 text-slate-400 ${collapsed ? 'lg:hidden' : ''}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${backendOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                Backend
              </span>
              <span
                className={`hidden h-2 w-2 rounded-full ${collapsed ? 'lg:inline-block' : ''} ${
                  backendOnline ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <span className={`font-medium ${backendOnline ? 'text-emerald-300' : 'text-amber-300'} ${collapsed ? 'lg:hidden' : ''}`}>
                {backendOnline ? 'Connected' : 'Offline'}
              </span>
            </div>
            <div className={`mt-1.5 flex items-center ${collapsed ? 'justify-between lg:mt-0 lg:justify-center' : 'justify-between'}`}>
              <span className={`flex items-center gap-1.5 text-slate-400 ${collapsed ? 'lg:hidden' : ''}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${deviceOnline ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                ESP32-S3
              </span>
              <span
                className={`hidden h-2 w-2 rounded-full ${collapsed ? 'lg:inline-block' : ''} ${
                  deviceOnline ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              <span className={`font-medium ${deviceOnline ? 'text-emerald-300' : 'text-slate-400'} ${collapsed ? 'lg:hidden' : ''}`}>
                {connectivityState === 'ONLINE' ? 'Online' : (connectivityState === 'OFFLINE' ? 'Offline' : 'Unknown')}
              </span>
            </div>
            <div className={`mt-1.5 flex items-center ${collapsed ? 'hidden' : 'justify-between'}`}>
              <span className="flex items-center gap-1.5 text-slate-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    oledState === 'SLEEPING'
                      ? 'bg-indigo-400'
                      : oledState === 'AWAKE'
                        ? 'bg-emerald-400'
                        : 'bg-slate-500'
                  }`}
                />
                OLED Screen
              </span>
              <span
                className={`font-medium ${
                  oledState === 'SLEEPING'
                    ? 'text-indigo-200'
                    : oledState === 'AWAKE'
                      ? 'text-emerald-300'
                      : 'text-slate-400'
                }`}
              >
                {oledState === 'SLEEPING' ? 'Sleeping' : (oledState === 'AWAKE' ? 'Awake' : 'Unknown')}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              replayIntro();
            }}
            title={collapsed ? 'Replay Intro' : undefined}
            aria-label="Replay Intro"
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#8b9dff]/25 bg-[#101936] px-3 py-2 text-xs font-medium text-[#b9c5ff] transition hover:border-[#8b9dff]/50 hover:text-white"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className={collapsed ? 'lg:hidden' : ''}>Replay Intro</span>
          </button>

          {authState.authRequired && authState.authenticated && (
            <button
              type="button"
              onClick={lockDashboard}
              title={collapsed ? 'Lock Dashboard' : undefined}
              aria-label="Lock Dashboard"
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-[#070b17] px-3 py-2 text-xs font-medium text-slate-400 transition hover:border-slate-700 hover:text-white"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className={collapsed ? 'lg:hidden' : ''}>Lock Dashboard</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
