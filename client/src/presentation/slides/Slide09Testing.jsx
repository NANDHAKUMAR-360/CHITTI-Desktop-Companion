import { AlertTriangle, CheckCircle2, Database, ShieldCheck, Terminal, Wifi } from 'lucide-react';
import AnimatedCounter from '../components/AnimatedCounter';

const VERIFIED_RESULTS = [
  {
    icon: Terminal,
    title: 'Backend Automated Test Suite',
    metric: '32 / 32 Passed',
    pct: 100,
    detail: 'node --test tests/*.test.js verified auth, protocol, Gemini AI, multilingual actions, proactive scheduler, Stage 4.3 concurrency & Supabase sync.'
  },
  {
    icon: CheckCircle2,
    title: 'Frontend Vite Production Build',
    metric: '1645 Modules',
    pct: 100,
    detail: 'npm run build succeeds cleanly with Vercel SPA routing configured and zero production secrets leaked into client bundles.'
  },
  {
    icon: Wifi,
    title: 'ESP32 LAN Sync & ACK Lifecycle',
    metric: '350 ms Poll',
    pct: 100,
    detail: 'Physical XIAO ESP32-S3 v4.3.0 executes LAN HTTP /api/device/sync polls and completes PENDING → DELIVERED → ACKNOWLEDGED round-trips.'
  },
  {
    icon: Database,
    title: 'Supabase Cloud Persistence & RLS',
    metric: '6 Active Tables',
    pct: 100,
    detail: 'chitti_devices, commands, calendar_events, reminders, reminder_logs, and dashboard_settings protected with RLS + cross-instance TTL sync.'
  }
];

const LIMITATIONS = [
  {
    title: 'Direct ESP32-to-Render HTTPS Not Implemented',
    detail: 'Firmware v4.3.0 uses WiFiClient plain HTTP against a local Node.js backend on port 5000 over LAN rather than direct TLS to Render.'
  },
  {
    title: 'Onboard Microphone & Speaker Not Implemented',
    detail: 'Voice input and spoken replies run through the user’s browser/mobile interface; no I2S microphone or speaker is fitted in BASE hardware.'
  },
  {
    title: 'Companion Memories Migration 004 Inactive',
    detail: '004_companion_memories.sql is drafted in server/supabase/migrations/ for long-term AI memory, but has not been activated yet.'
  },
  {
    title: 'No Frontend Unit-Test Runner Configured',
    detail: 'client/package.json provides dev/build/preview scripts without Vitest/Jest; client verification uses production builds & manual integration tests.'
  }
];

export default function Slide09Testing() {
  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            09 • Testing, Results &amp; Limitations
          </span>
          <h2 className="mt-1.5 text-2xl font-bold text-white sm:text-4xl">
            Verified Outcomes &amp; Honest Engineering Scope
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-center">
            <div className="font-mono text-sm font-extrabold text-emerald-300">
              <AnimatedCounter target={32} suffix="/32" />
            </div>
            <div className="text-[10px] uppercase tracking-wider text-emerald-200">Backend Tests</div>
          </div>
          <div className="rounded-2xl border border-[#8b9dff]/30 bg-[#091127] px-3 py-1.5 text-center">
            <div className="font-mono text-sm font-extrabold text-white">
              <AnimatedCounter target={6} />
            </div>
            <div className="text-[10px] uppercase tracking-wider text-[#9aaaff]">RLS Tables</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Verified Test Results */}
        <div className="chitti-glass space-y-2.5 rounded-3xl p-4 lg:col-span-7">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
            Verified Implementation Results
          </div>

          {VERIFIED_RESULTS.map((res, idx) => {
            const Icon = res.icon;
            return (
              <div
                key={res.title}
                className="pres-blur-in pres-card-hover rounded-2xl border border-slate-800/85 bg-[#070c1b] p-3"
                style={{ animationDelay: `${idx * 85}ms` }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                    <Icon className="h-3.5 w-3.5 text-emerald-300" />
                    {res.title}
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                    {res.metric}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-900">
                  <div
                    className="pres-bar-fill h-full rounded-full bg-gradient-to-r from-[#5e72eb] to-emerald-400"
                    style={{ width: `${res.pct}%`, animationDelay: `${200 + idx * 90}ms` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-slate-300">{res.detail}</p>
              </div>
            );
          })}
        </div>

        {/* Honest Current Limitations */}
        <div className="chitti-glass space-y-2.5 rounded-3xl border-amber-500/25 p-4 lg:col-span-5">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Disclosed Current Limitations</span>
          </div>

          {LIMITATIONS.map((lim, idx) => (
            <div
              key={lim.title}
              className="pres-blur-in rounded-2xl border border-amber-400/20 bg-[#120f14]/85 p-3"
              style={{ animationDelay: `${120 + idx * 85}ms` }}
            >
              <div className="text-xs font-bold text-amber-200">{lim.title}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{lim.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
