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
  X
} from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';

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
  const { deviceOnline, backendOnline, replayIntro, authState, lockDashboard } = useChitti();

  return (
    <>
      {open && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-30 bg-black/65 backdrop-blur-xs lg:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-68 flex-col border-r border-[#8b9dff]/12 bg-[#060a16]/95 p-4 backdrop-blur-xl transition-transform duration-200 lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-6 flex items-center justify-between px-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#8b9dff]/35 bg-[#121c3b] shadow-[0_0_20px_rgba(110,130,255,0.2)]">
              <div className="flex gap-1">
                <span className="h-2.5 w-1.5 rounded-sm bg-[#b8c4ff]" />
                <span className="h-2.5 w-1.5 rounded-sm bg-[#b8c4ff]" />
              </div>
            </div>
            <div>
              <div className="text-sm font-bold tracking-wider text-white">CHITTI AI</div>
              <div className="text-[10px] uppercase tracking-widest text-[#8b9dff]">Control Center</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={onClose}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'chitti-glow-ring bg-[#141f42] text-white'
                      : 'text-slate-400 hover:bg-slate-900/80 hover:text-slate-100'
                  }`
                }
              >
                <Icon className="h-4 w-4 text-[#8b9dff]" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="mt-4 space-y-2 border-t border-slate-800/80 pt-4">
          <div className="rounded-2xl border border-slate-800/80 bg-[#080e1f] p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Backend</span>
              <span className={backendOnline ? 'text-emerald-300' : 'text-amber-300'}>
                {backendOnline ? 'Connected' : 'Offline'}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-slate-400">ESP32-S3</span>
              <span className={deviceOnline ? 'text-emerald-300' : 'text-slate-400'}>
                {deviceOnline ? 'Online' : 'Offline'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              replayIntro();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#8b9dff]/25 bg-[#101936] px-3 py-2 text-xs font-medium text-[#b9c5ff] transition hover:border-[#8b9dff]/50 hover:text-white"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Replay Intro
          </button>

          {authState.authRequired && authState.authenticated && (
            <button
              type="button"
              onClick={lockDashboard}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-[#070b17] px-3 py-2 text-xs font-medium text-slate-400 transition hover:border-slate-700 hover:text-white"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock Dashboard
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
