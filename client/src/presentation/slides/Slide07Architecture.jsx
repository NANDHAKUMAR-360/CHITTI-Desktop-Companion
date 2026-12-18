import { useEffect, useState } from 'react';
import { Cloud, Cpu, Database, Globe, Info, Layers, Server } from 'lucide-react';

const TECH_STACK = [
  { icon: Globe, name: 'Frontend (Vercel)', detail: 'React 19, Vite 6, Tailwind CSS 4' },
  { icon: Server, name: 'Cloud Backend (Render)', detail: 'Node.js & Express REST API' },
  { icon: Layers, name: 'AI Engine', detail: 'Gemini 2.5 Flash (@google/genai)' },
  { icon: Database, name: 'Database (Supabase)', detail: 'PostgreSQL + 6 RLS-Protected Tables' }
];

const FLOW_STEPS = [
  { id: 'cloud-ui', label: '1. Vercel → Render', desc: 'User browser loads React SPA on Vercel and sends authenticated HTTPS API requests to Render.' },
  { id: 'cloud-db', label: '2. Render ↔ Supabase', desc: 'Render backend executes Gemini AI calls and reads/writes device status, commands, and schedules via short-TTL Supabase sync.' },
  { id: 'lan-sync', label: '3. Local :5000 ↔ ESP32', desc: 'Local Windows Node.js backend (port 5000) shares Supabase and exchanges /api/device/sync polls & ACKs with ESP32 over LAN HTTP.' }
];

export default function Slide07Architecture() {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setStepIdx((i) => (i + 1) % FLOW_STEPS.length);
    }, 3400);
    return () => clearInterval(id);
  }, []);

  const activeStep = FLOW_STEPS[stepIdx];

  return (
    <div className="space-y-3.5">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
          <Cloud className="h-3.5 w-3.5" />
          07 • Software &amp; System Architecture
        </span>
        <h2 className="mt-1.5 text-2xl font-bold text-white sm:text-4xl">
          Cloud Stack &amp; Hybrid LAN Hardware Architecture
        </h2>
      </div>

      {/* Actual Tech Stack Cards */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {TECH_STACK.map((item, idx) => {
          const Icon = item.icon;
          return (
            <div
              key={item.name}
              className="pres-blur-in pres-card-hover chitti-glass rounded-2xl p-3"
              style={{ animationDelay: `${idx * 75}ms` }}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-[#a8b6ff]">
                <Icon className="h-4 w-4 shrink-0 text-[#8b9dff]" />
                <span>{item.name}</span>
              </div>
              <div className="mt-1 text-xs font-medium text-slate-200">{item.detail}</div>
            </div>
          );
        })}
      </div>

      {/* Animated SVG Architecture Diagram */}
      <div className="chitti-glass rounded-3xl p-4 sm:p-5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#b9c5ff] sm:text-sm">
            Verified Two-Path Communication Topology
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {FLOW_STEPS.map((st, idx) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStepIdx(idx)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  stepIdx === idx
                    ? 'border-[#8b9dff] bg-[#16234a] text-white'
                    : 'border-slate-800 bg-[#070c1b] text-slate-400 hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        <svg viewBox="0 0 820 220" className="w-full select-none" role="img" aria-label="CHITTI cloud and LAN hardware architecture diagram">
          {/* Cloud Path Arrows: User -> Vercel -> Render -> Supabase */}
          <line
            x1="125" y1="62" x2="185" y2="62"
            stroke={stepIdx === 0 ? '#93c5fd' : '#475569'}
            strokeWidth={stepIdx === 0 ? 3 : 2}
            className="pres-signal-flow"
          />
          <line
            x1="335" y1="62" x2="395" y2="62"
            stroke={stepIdx === 0 ? '#93c5fd' : '#475569'}
            strokeWidth={stepIdx === 0 ? 3 : 2}
            className="pres-signal-flow"
          />
          <line
            x1="565" y1="62" x2="630" y2="62"
            stroke={stepIdx === 1 ? '#6ee7b7' : '#475569'}
            strokeWidth={stepIdx === 1 ? 3 : 2}
            className="pres-signal-flow"
          />

          {/* Hybrid Bridge: Supabase <-> Local Windows Node :5000 <-> ESP32-S3 */}
          <line
            x1="715" y1="98" x2="715" y2="144"
            stroke={stepIdx === 2 ? '#6ee7b7' : '#475569'}
            strokeWidth={stepIdx === 2 ? 3 : 2}
            className="pres-signal-flow"
          />
          <line
            x1="590" y1="176" x2="365" y2="176"
            stroke={stepIdx === 2 ? '#fbbf24' : '#475569'}
            strokeWidth={stepIdx === 2 ? 3 : 2}
            className="pres-signal-return"
          />

          {/* Disabled Direct ESP32 -> Render Indicator */}
          <line
            x1="275" y1="142" x2="460" y2="98"
            stroke="#ef4444"
            strokeOpacity="0.45"
            strokeDasharray="4 5"
            strokeWidth="1.5"
          />
          <text x="356" y="114" textAnchor="middle" fill="#fca5a5" fontSize="9.5" fontWeight="600">
            No Direct HTTPS Yet
          </text>

          {/* Row 1: Cloud Software Nodes */}
          <rect x="15" y="26" width="110" height="70" rx="14" fill="#091127" stroke={stepIdx === 0 ? '#8b9dff' : '#334155'} strokeWidth="2" />
          <text x="70" y="56" textAnchor="middle" fill="#fff" fontSize="12" fontWeight="700">User</text>
          <text x="70" y="75" textAnchor="middle" fill="#94a3b8" fontSize="10">Browser / Phone</text>

          <rect x="185" y="26" width="150" height="70" rx="14" fill="#091127" stroke={stepIdx === 0 ? '#8b9dff' : '#334155'} strokeWidth="2" />
          <text x="260" y="56" textAnchor="middle" fill="#fff" fontSize="12" fontWeight="700">Vercel Frontend</text>
          <text x="260" y="75" textAnchor="middle" fill="#93c5fd" fontSize="10">React 19 + Vite 6</text>

          <rect x="395" y="26" width="170" height="70" rx="14" fill="#091127" stroke={stepIdx <= 1 ? '#8b9dff' : '#334155'} strokeWidth="2" />
          <text x="480" y="56" textAnchor="middle" fill="#fff" fontSize="12" fontWeight="700">Render Backend</text>
          <text x="480" y="75" textAnchor="middle" fill="#a8b6ff" fontSize="10">Express + Gemini 2.5</text>

          <rect x="630" y="26" width="170" height="70" rx="14" fill="#091127" stroke={stepIdx >= 1 ? '#34d399' : '#334155'} strokeWidth="2" />
          <text x="715" y="56" textAnchor="middle" fill="#fff" fontSize="12" fontWeight="700">Supabase DB</text>
          <text x="715" y="75" textAnchor="middle" fill="#6ee7b7" fontSize="10">PostgreSQL + 6 RLS</text>

          {/* Row 2: Local LAN Hardware Bridge */}
          <rect x="590" y="144" width="210" height="64" rx="14" fill="#0b152d" stroke={stepIdx === 2 ? '#34d399' : '#334155'} strokeWidth="2" />
          <text x="695" y="172" textAnchor="middle" fill="#fff" fontSize="11.5" fontWeight="700">Local Windows Backend</text>
          <text x="695" y="190" textAnchor="middle" fill="#6ee7b7" fontSize="10">Node.js on Port 5000</text>

          <rect x="135" y="144" width="230" height="64" rx="14" fill="#0b152d" stroke={stepIdx === 2 ? '#fbbf24' : '#334155'} strokeWidth="2" />
          <text x="250" y="172" textAnchor="middle" fill="#fff" fontSize="11.5" fontWeight="700">XIAO ESP32-S3 (v4.3.0)</text>
          <text x="250" y="190" textAnchor="middle" fill="#fde68a" fontSize="10">WiFiClient Plain HTTP • LAN Sync</text>

          <text x="478" y="167" textAnchor="middle" fill="#fde68a" fontSize="10" fontWeight="600">
            LAN HTTP /api/device/sync (350 ms)
          </text>
        </svg>

        <div className="mt-2 rounded-2xl border border-[#8b9dff]/25 bg-[#070d1f] px-3.5 py-2 text-xs text-slate-200">
          <span className="font-bold text-[#a8b6ff]">{activeStep.label}:</span> {activeStep.desc}
        </div>
      </div>

      {/* Explicit Technical Accuracy Notice */}
      <div className="flex items-start gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <span>
          <strong>Connectivity Boundary:</strong> Direct ESP32-to-Render HTTPS is <strong>not implemented</strong>. The ESP32 polls the local Node.js backend (<code className="font-mono text-amber-200">:5000</code>) over LAN HTTP, while Local and Render backends synchronize state via Supabase PostgreSQL.
        </span>
      </div>
    </div>
  );
}
