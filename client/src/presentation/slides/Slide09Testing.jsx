import { CheckCircle2, Cloud, Database, Mic, Rocket, ShieldCheck, Sparkles, Terminal, TestTube2, Wifi } from 'lucide-react';
import AnimatedCounter from '../components/AnimatedCounter';

const IMPLEMENTED_ACHIEVEMENTS = [
  {
    icon: Terminal,
    title: '32/32 Backend Tests Passed',
    metric: '32 / 32 Passed',
    pct: 100,
    detail: 'Authentication, protocol, Gemini AI, multilingual actions, scheduler, and Supabase synchronization verified cleanly.'
  },
  {
    icon: CheckCircle2,
    title: 'Successful Frontend Production Build',
    metric: 'Build Verified',
    pct: 100,
    detail: 'React + Vite production build verified cleanly with zero errors for Vercel deployment.'
  },
  {
    icon: Wifi,
    title: 'ESP32 Hardware Synchronization',
    metric: '350 ms Sync',
    pct: 100,
    detail: 'Physical XIAO ESP32-S3 LAN synchronization and command acknowledgement (PENDING → DELIVERED → ACKNOWLEDGED).'
  },
  {
    icon: Database,
    title: 'Cloud Database Integration',
    metric: '6 Active Tables',
    pct: 100,
    detail: 'Six active PostgreSQL tables with Row Level Security and cross-instance state synchronization.'
  }
];

const NEXT_EVOLUTION = [
  {
    stage: '01',
    icon: Cloud,
    title: 'Direct Secure Cloud Connectivity',
    detail: 'Enable direct ESP32-to-cloud communication using secure HTTPS.'
  },
  {
    stage: '02',
    icon: Mic,
    title: 'Onboard Voice Hardware',
    detail: 'Integrate a dedicated microphone and speaker for standalone voice interaction.'
  },
  {
    stage: '03',
    icon: Sparkles,
    title: 'Long-Term Companion Memory',
    detail: 'Activate persistent AI companion memories for personalized conversations.'
  },
  {
    stage: '04',
    icon: TestTube2,
    title: 'Expanded Automated Testing',
    detail: 'Introduce frontend unit and component testing for stronger quality assurance.'
  }
];

export default function Slide09Testing() {
  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            09 • Achievements &amp; Roadmap
          </span>
          <h2 className="mt-1.5 text-2xl font-bold text-white sm:text-4xl">
            Project Achievements &amp; Future Enhancements
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="pres-node-active rounded-2xl border border-emerald-400/40 bg-emerald-500/10 px-3.5 py-1.5 text-center">
            <div className="font-mono text-sm font-extrabold text-emerald-300">
              <AnimatedCounter target={32} suffix="/32" />
            </div>
            <div className="text-[10px] uppercase tracking-wider text-emerald-200">Backend Tests</div>
          </div>
          <div className="pres-node-active rounded-2xl border border-[#8b9dff]/35 bg-[#091127] px-3.5 py-1.5 text-center">
            <div className="font-mono text-sm font-extrabold text-[#b9c5ff]">
              <AnimatedCounter target={6} /> Active
            </div>
            <div className="text-[10px] uppercase tracking-wider text-[#9aaaff]">RLS Tables</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT SECTION – IMPLEMENTED ACHIEVEMENTS */}
        <div className="chitti-glass space-y-2.5 rounded-3xl border-emerald-400/25 p-4 lg:col-span-7">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            <span>Implemented Achievements</span>
          </div>

          {IMPLEMENTED_ACHIEVEMENTS.map((res, idx) => {
            const Icon = res.icon;
            return (
              <div
                key={res.title}
                className="pres-blur-in pres-card-hover rounded-2xl border border-emerald-500/20 bg-gradient-to-r from-[#07151b]/95 to-[#081024]/95 p-3"
                style={{ animationDelay: `${idx * 85}ms` }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-white">
                    <Icon className="h-4 w-4 text-emerald-300" />
                    {res.title}
                  </span>
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                    {res.metric}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-900">
                  <div
                    className="pres-bar-fill h-full rounded-full bg-gradient-to-r from-emerald-400 via-[#5e72eb] to-sky-400"
                    style={{ width: `${res.pct}%`, animationDelay: `${200 + idx * 90}ms` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-slate-300">{res.detail}</p>
              </div>
            );
          })}
        </div>

        {/* RIGHT SECTION – NEXT EVOLUTION OF CHITTI */}
        <div className="chitti-glass space-y-2.5 rounded-3xl border-violet-400/25 p-4 lg:col-span-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-violet-200">
            <Rocket className="h-4 w-4 text-violet-300" />
            <span>Next Evolution of CHITTI</span>
          </div>

          {NEXT_EVOLUTION.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="pres-blur-in pres-card-hover rounded-2xl border border-[#8b9dff]/25 bg-gradient-to-br from-[#0e1430]/95 to-[#151232]/90 p-3"
                style={{ animationDelay: `${120 + idx * 85}ms` }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-violet-400/30 bg-violet-500/15 font-mono text-[10px] font-bold text-violet-200">
                      {item.stage}
                    </span>
                    <span>{item.title}</span>
                  </div>
                  <Icon className="h-3.5 w-3.5 shrink-0 text-[#a8b6ff]" />
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">{item.detail}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
