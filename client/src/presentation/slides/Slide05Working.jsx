import { useEffect, useState } from 'react';
import { Clock, CloudSun, Hand, Monitor, Move, Pause, Play } from 'lucide-react';
import { DAY_TIMELINE_SCENARIOS } from '../data/presentationContent';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const AWARENESS_PILLS = [
  { icon: Hand, title: 'Touch Awareness', desc: 'Responds to taps and petting holds.' },
  { icon: Move, title: 'Motion Awareness', desc: 'Detects tilting, lifting, and shaking.' },
  { icon: Clock, title: 'Time Awareness', desc: 'Uses synced local time for daily routines.' },
  { icon: CloudSun, title: 'Weather Awareness', desc: 'Fetches local weather over Wi-Fi.' },
  { icon: Monitor, title: 'Dashboard Control', desc: 'Select expressions and text from the web.' }
];

export default function Slide05Working() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);

  useEffect(() => {
    if (!autoPlay) return undefined;
    const id = setInterval(() => {
      setActiveIdx((i) => (i + 1) % DAY_TIMELINE_SCENARIOS.length);
    }, 3600);
    return () => clearInterval(id);
  }, [autoPlay]);

  const active = DAY_TIMELINE_SCENARIOS[activeIdx];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="inline-block rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
            05 • A Day with CHITTI
          </span>
          <h2 className="mt-2 text-2xl font-bold text-white sm:text-4xl">
            How CHITTI Adapts to Your Daily Life
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setAutoPlay((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#8b9dff]/35 bg-[#101936] px-3.5 py-2 text-xs font-semibold text-[#c7d1ff] transition hover:border-[#8b9dff] hover:text-white"
        >
          {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{autoPlay ? 'Pause Day Cycle' : 'Auto-Play Day'}</span>
        </button>
      </div>

      {/* 5-Stage Day-in-the-Life Timeline Selector */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {DAY_TIMELINE_SCENARIOS.map((sc, idx) => {
          const selected = idx === activeIdx;
          return (
            <button
              key={sc.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`rounded-2xl border px-3 py-2.5 text-left transition ${
                selected
                  ? 'chitti-glow-ring border-[#8b9dff] bg-[#16234a] text-white'
                  : 'border-slate-800 bg-[#080e1f]/90 text-slate-300 hover:border-[#8b9dff]/40 hover:text-white'
              }`}
            >
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#8b9dff]">
                {sc.label}
              </div>
              <div className="mt-0.5 truncate text-xs font-semibold">{sc.timeHint}</div>
            </button>
          );
        })}
      </div>

      {/* Active Scenario Visual + Details */}
      <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
        <div className="chitti-glass flex flex-col items-center rounded-3xl p-4 sm:p-5 lg:col-span-5">
          <div className="mb-2 rounded-full border border-[#8b9dff]/30 bg-[#121c3b] px-3 py-0.5 text-[11px] font-semibold text-[#b9c5ff]">
            {active.label} • {active.emotion}
          </div>
          <PresentationRobotEyes emotion={active.emotion} className="w-full max-w-[300px]" />
          <div className="mt-2.5 text-xs text-slate-400">{active.timeHint}</div>
        </div>

        <div className="chitti-glass rounded-3xl p-4 sm:p-6 lg:col-span-7">
          <h3 className="text-base font-bold text-white sm:text-xl">{active.headline}</h3>
          <ul className="mt-3 space-y-2.5">
            {active.points.map((pt, i) => (
              <li
                key={pt}
                className="flex items-start gap-2.5 rounded-2xl border border-slate-800/80 bg-[#070c1b] p-3 text-xs leading-relaxed text-slate-200 sm:text-sm"
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#5e72eb]/30 font-mono text-[11px] font-bold text-[#b9c5ff]">
                  {i + 1}
                </span>
                <span className="min-w-0 break-words">{pt}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Five Awareness Pillars */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {AWARENESS_PILLS.map((pill) => {
          const Icon = pill.icon;
          return (
            <div key={pill.title} className="rounded-2xl border border-slate-800/85 bg-[#070c1b]/90 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#b9c5ff]">
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{pill.title}</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-400">{pill.desc}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
