import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Cpu,
  Home,
  MessageSquare,
  Monitor,
  Settings
} from 'lucide-react';
import AnimatedCounter from '../components/AnimatedCounter';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const MODULES = [
  {
    id: 'home',
    route: '/',
    icon: Home,
    name: 'Home',
    emotion: 'HAPPY',
    summary: 'OLED-first hero preview, live device telemetry strip, quick wake/sleep/water triggers & instant text bar.',
    controls: ['Live 128×64 OLED canvas mirror', 'One-tap Wake, Sleep, Water +1 & quick pages']
  },
  {
    id: 'studio',
    route: '/studio',
    icon: Monitor,
    name: 'Display Studio',
    emotion: 'EXCITED',
    summary: 'Interactive control room for all 11 emotions, preset animations, multi-line CUSTOM_TEXT wrapping & sync tracking.',
    controls: ['Word-wrapped 4–5 line OLED preview', 'Tracks PENDING → DELIVERED → ACKNOWLEDGED']
  },
  {
    id: 'monitor',
    route: '/monitor',
    icon: Activity,
    name: 'Device Monitor',
    emotion: 'NEUTRAL',
    summary: 'Real-time hardware diagnostics without fabricated telemetry: free heap, task stack marks, Wi-Fi RSSI & command logs.',
    controls: ['Reads live ESP32 uptime & heartbeat age', 'Shows firmware capability flags & storage mode']
  },
  {
    id: 'calendar',
    route: '/calendar',
    icon: CalendarDays,
    name: 'Calendar',
    emotion: 'CURIOUS',
    summary: 'Full 2026–2027 monthly calendar, event CRUD, and recurring reminders managed by a 15s IST backend scheduler.',
    controls: ['6 event types & 6 recurring reminder rules', 'Respects Asia/Kolkata timezone & device ACK']
  },
  {
    id: 'chat',
    route: '/chat',
    icon: MessageSquare,
    name: 'Chat',
    emotion: 'LOVE',
    summary: 'Multilingual Gemini 2.5 Flash chat with context strip, browser mic/TTS voice, proactive check-ins & opt-in OLED sync.',
    controls: ['English, Tamil & Tanglish intent routing', 'MediaRecorder transcribe fallback + TTS toggle']
  },
  {
    id: 'wiring',
    route: '/wiring',
    icon: Cpu,
    name: 'Wiring',
    emotion: 'SURPRISED',
    summary: 'Interactive Hardware & Wiring Studio visualizing D4/D5 I2C, D10 Touch, USB power & disabled D9/D7 battery pins.',
    controls: ['Animated signal flow & wire group filters', 'Exact register, address & debounce specs']
  },
  {
    id: 'overview',
    route: '/overview',
    icon: BookOpen,
    name: 'Overview',
    emotion: 'NEUTRAL',
    summary: 'Accessible project architecture guide explaining workflows, command flow, and ethical companion boundaries.',
    controls: ['Layer-by-layer visual architecture', 'Clear overview for reviewers & users']
  },
  {
    id: 'settings',
    route: '/settings',
    icon: Settings,
    name: 'Settings',
    emotion: 'SLEEPY',
    summary: 'Manages intro playback, UI audio chimes, auto-polling, and clearly disables unsupported firmware toggles.',
    controls: ['Persists dashboard preferences safely', 'Guards unimplemented NET_CMD_SET_CONFIG flags']
  }
];

export default function Slide08Dashboard() {
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState('studio');
  const active = MODULES.find((m) => m.id === selectedId) || MODULES[0];

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
            <Monitor className="h-3.5 w-3.5" />
            08 • Dashboard &amp; Application Features
          </span>
          <h2 className="mt-1.5 text-2xl font-bold text-white sm:text-4xl">
            Interactive Web Control Center Modules
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-2xl border border-[#8b9dff]/25 bg-[#091127] px-3 py-1.5 text-center">
            <div className="font-mono text-sm font-extrabold text-white">
              <AnimatedCounter target={8} />
            </div>
            <div className="text-[10px] uppercase tracking-wider text-[#9aaaff]">Core Modules</div>
          </div>
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-center">
            <div className="font-mono text-sm font-extrabold text-emerald-300">Live UI</div>
            <div className="text-[10px] uppercase tracking-wider text-emerald-200">Vercel SPA</div>
          </div>
        </div>
      </div>

      {/* 8 Modules Grid + Interactive Inspector */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:col-span-7">
          {MODULES.map((mod, idx) => {
            const Icon = mod.icon;
            const isSelected = mod.id === active.id;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setSelectedId(mod.id)}
                className={`pres-blur-in pres-card-hover flex flex-col items-start rounded-2xl border p-3 text-left transition ${
                  isSelected
                    ? 'chitti-glow-ring border-[#8b9dff] bg-[#16234a] text-white'
                    : 'border-slate-800 bg-[#080e1f]/90 text-slate-300 hover:text-white'
                }`}
                style={{ animationDelay: `${idx * 55}ms` }}
              >
                <div className="flex w-full items-center justify-between">
                  <Icon className="h-4 w-4 text-[#8b9dff]" />
                  <span className="font-mono text-[10px] text-slate-400">{mod.route}</span>
                </div>
                <div className="mt-2 text-xs font-bold text-white sm:text-sm">{mod.name}</div>
                <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-slate-400">
                  {mod.summary}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Module Live Inspector */}
        <div className="chitti-glass flex flex-col justify-between rounded-3xl p-4 sm:p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#8b9dff]">
                  Active Route: {active.route}
                </div>
                <h3 className="text-lg font-bold text-white">{active.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => navigate(active.route)}
                className="inline-flex items-center gap-1 rounded-xl bg-[#5e72eb] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#6f82f5]"
              >
                Open Live <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-slate-300">{active.summary}</p>

            <ul className="mt-3 space-y-1.5">
              {active.controls.map((pt) => (
                <li key={pt} className="rounded-xl border border-slate-800/90 bg-[#070c1b] px-3 py-2 text-[11px] text-slate-200">
                  • {pt}
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-3.5 flex flex-col items-center rounded-2xl border border-[#8b9dff]/20 bg-[#050914] p-3">
            <PresentationRobotEyes emotion={active.emotion} className="w-full max-w-[205px]" />
            <span className="mt-1.5 text-[10px] text-slate-400">
              Live interactive dashboard preview (no static mock screenshots)
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
