import { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, BrainCircuit, Clock, HeartOff, MonitorOff, Sparkles } from 'lucide-react';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const PROBLEM_PILLARS = [
  {
    icon: Clock,
    title: 'Limitations of Traditional Gadgets',
    detail: 'Conventional desk clocks and desktop timers only display static numbers and offer no interactive feedback.'
  },
  {
    icon: HeartOff,
    title: 'Lack of Emotional Interaction',
    detail: 'Standard hardware never acknowledges touch, tilting, user presence, or prolonged absence.'
  },
  {
    icon: BrainCircuit,
    title: 'Limited Contextual Intelligence',
    detail: 'Passive gadgets cannot understand natural conversation, time-of-day routines, weather, or regional languages.'
  },
  {
    icon: MonitorOff,
    title: 'Need for an AI Companion',
    detail: 'Students and professionals working at desks benefit from a unified physical robot backed by conversational AI and cloud reminders.'
  }
];

export default function Slide02Problem() {
  const [showSolutionGap, setShowSolutionGap] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setShowSolutionGap((v) => !v), 3600);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-8">
      {/* Problem Statement Pillars */}
      <div className="min-w-0 space-y-4 lg:col-span-7">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
            <AlertCircle className="h-3.5 w-3.5" />
            02 • Problem Statement
          </span>
          <h2 className="mt-2.5 text-2xl font-bold text-white sm:text-4xl">
            Why Traditional Desktop Gadgets Fall Short
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-300 sm:text-sm">
            Ordinary desktop tools remain isolated, passive displays that fail to combine tactile hardware awareness with modern conversational AI.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {PROBLEM_PILLARS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="pres-blur-in pres-card-hover chitti-glass min-w-0 rounded-2xl p-3.5"
                style={{ animationDelay: `${idx * 95}ms` }}
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[#b9c5ff] sm:text-sm">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-[#8b9dff]/30 bg-[#121c3b]">
                    <Icon className="h-4 w-4 text-[#8b9dff]" />
                  </span>
                  <span className="min-w-0 break-words">{item.title}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-300 break-words">
                  {item.detail}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Interactive Contrast Showcase */}
      <div className="chitti-glass flex flex-col items-center rounded-3xl p-5 sm:p-6 lg:col-span-5">
        <div className="mb-4 flex w-full items-center justify-between text-xs font-semibold">
          <span className={!showSolutionGap ? 'text-white' : 'text-slate-500'}>
            Traditional Desk Clock
          </span>
          <ArrowRight className="h-4 w-4 text-[#8b9dff]" />
          <span className={showSolutionGap ? 'inline-flex items-center gap-1 text-[#b9c5ff]' : 'text-slate-500'}>
            <Sparkles className="h-3.5 w-3.5" /> Interactive AI Need
          </span>
        </div>

        <div className="w-full max-w-[330px] transition-all duration-500">
          {!showSolutionGap ? (
            <div className="flex aspect-[2/1] w-full flex-col items-center justify-center rounded-2xl border border-slate-700/90 bg-[#04070f] p-4 font-mono text-slate-500">
              <div className="text-3xl font-bold tracking-widest text-slate-400">09:30</div>
              <div className="mt-2 text-[10px] uppercase tracking-wider text-slate-500">
                No Sensors • No AI • Static UI
              </div>
            </div>
          ) : (
            <PresentationRobotEyes emotion="CURIOUS" />
          )}
        </div>

        <div className="mt-4 w-full space-y-1.5 rounded-2xl border border-slate-800/90 bg-[#070d1f] p-3 text-center text-xs">
          <div className="font-semibold text-white">
            {showSolutionGap
              ? 'Responsive Presence + AI Context Needed'
              : 'Disconnected Utility Without Feedback'}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-400">
            {showSolutionGap
              ? 'Users need animated expressions, tactile feedback, hydration/calendar cues, and natural multilingual AI dialogue.'
              : 'Conventional desk displays ignore physical interaction and require manual phone checks for weather or reminders.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowSolutionGap((v) => !v)}
          className="mt-3.5 rounded-xl border border-[#8b9dff]/35 bg-[#121c3b] px-4 py-2 text-xs font-semibold text-[#c7d1ff] transition hover:border-[#8b9dff] hover:text-white"
        >
          {showSolutionGap ? 'Compare Traditional Clock' : 'Preview Target Companion'}
        </button>
      </div>
    </div>
  );
}
