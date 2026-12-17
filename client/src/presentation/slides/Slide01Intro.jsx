import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Cpu, Monitor, Users } from 'lucide-react';
import { BRAND_INFO, TEAM_INFO } from '../data/presentationContent';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const TITLE_CHARS = ['C', 'H', 'I', 'T', 'T', 'I'];

export default function Slide01Intro() {
  const [phase, setPhase] = useState(0); // 0=dark, 1=title, 2=eyes, 3=story, 4=team

  useEffect(() => {
    const t1 = setTimeout(() => setPhase(1), 80);
    const t2 = setTimeout(() => setPhase(2), 360);
    const t3 = setTimeout(() => setPhase(3), 700);
    const t4 = setTimeout(() => setPhase(4), 950);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
    };
  }, []);

  return (
    <div className="flex flex-col items-center text-center">
      {/* Main Title */}
      <h1 className="flex flex-wrap items-center justify-center gap-x-2 text-4xl font-extrabold tracking-[0.2em] text-white sm:text-6xl lg:text-7xl">
        {TITLE_CHARS.map((ch, idx) => (
          <span
            key={idx}
            className={phase >= 1 ? 'pres-letter inline-block drop-shadow-[0_0_28px_rgba(139,157,255,0.5)]' : 'opacity-0'}
            style={{ animationDelay: `${idx * 65}ms` }}
          >
            {ch}
          </span>
        ))}
      </h1>

      <div
        className={`mt-2 text-xs font-bold uppercase tracking-[0.28em] text-[#9eb0ff] transition-all duration-500 sm:text-sm ${
          phase >= 1 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
        }`}
      >
        {BRAND_INFO.subtitle}
      </div>

      {/* Central Booting Robot Eyes + Welcome */}
      <div
        className={`mt-4 w-full max-w-[260px] transition-all duration-500 sm:max-w-[310px] ${
          phase >= 2 ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
      >
        <PresentationRobotEyes emotion="HAPPY" openingDelayMs={240} />
        <p className="mt-2 text-xs font-medium text-emerald-300 sm:text-sm">
          &ldquo;Hello! Ready to brighten your desk.&rdquo;
        </p>
      </div>

      {/* Supporting Description + Implemented vs Planned Distinction */}
      <p
        className={`mt-3 max-w-2xl text-xs leading-relaxed text-slate-300 transition-all duration-500 sm:text-sm ${
          phase >= 3 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
        }`}
      >
        {BRAND_INFO.tagline}
      </p>

      <div
        className={`mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] sm:text-xs transition-all duration-500 ${
          phase >= 3 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-[#0a1226] px-3 py-1 text-slate-200">
          <Cpu className="h-3.5 w-3.5 text-[#8b9dff]" />
          Seeed XIAO ESP32-S3
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-[#0a1226] px-3 py-1 text-slate-200">
          <Monitor className="h-3.5 w-3.5 text-[#8b9dff]" />
          1.3-inch OLED (128×64)
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" />
          11 Expressions, Touch &amp; Motion Ready
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-[#b9c5ff]">
          <Clock className="h-3.5 w-3.5" />
          Gemini AI &amp; Voice Planned
        </span>
      </div>

      {/* Team 2.0 Showcase */}
      <div
        className={`chitti-glass mt-4 w-full max-w-4xl rounded-3xl p-3.5 sm:p-4 transition-all duration-500 ${
          phase >= 4 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
        }`}
      >
        <div className="mb-2.5 flex flex-wrap items-center justify-center gap-2">
          <Users className="h-4 w-4 text-[#8b9dff]" />
          <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
            Team Name:
          </span>
          <span className="rounded-full border border-[#8b9dff]/55 bg-[#5e72eb]/30 px-3 py-0.5 text-sm font-extrabold tracking-wider text-white shadow-[0_0_20px_rgba(110,130,255,0.3)]">
            {TEAM_INFO.teamName}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {TEAM_INFO.members.map((member, idx) => (
            <div
              key={member}
              className="pres-stagger min-w-0 rounded-2xl border border-[#8b9dff]/20 bg-[#080f22]/90 px-2.5 py-2 text-center"
              style={{ animationDelay: `${980 + idx * 75}ms` }}
            >
              <div className="text-xs font-semibold text-white sm:text-sm break-words">
                {member}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-2.5 text-xs font-semibold tracking-wide text-[#a8b6ff]">
          {TEAM_INFO.yearAndSection} • {TEAM_INFO.department}
        </div>
      </div>
    </div>
  );
}
