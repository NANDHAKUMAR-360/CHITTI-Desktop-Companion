import { useEffect, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const PROBLEMS = [
  'Ordinary desk clocks only show time and ignore the user.',
  'Most desk gadgets do not react naturally to touch or movement.',
  'Studying or working alone for long hours can feel repetitive.',
  'People sometimes forget simple daily habits like drinking water.',
  'Traditional microcontroller gadgets often lack expressive visual interaction.'
];

export default function Slide02Problem() {
  const [transformed, setTransformed] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setTransformed((v) => !v), 3200);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-2 lg:gap-10">
      <div className="min-w-0 space-y-4">
        <div>
          <span className="inline-block rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
            02 • The Problem
          </span>
          <h2 className="mt-2.5 text-2xl font-bold text-white sm:text-4xl">
            Why Do We Need a Companion Like CHITTI?
          </h2>
          <p className="mt-2 text-sm text-slate-300 sm:text-base">
            Everyday desk tools display static information, yet almost none feel engaging or responsive.
          </p>
        </div>

        <ul className="space-y-2">
          {PROBLEMS.map((point, idx) => (
            <li
              key={point}
              className="pres-stagger flex items-start gap-3 rounded-2xl border border-slate-800/80 bg-[#080e1f]/90 p-3 text-xs text-slate-200 sm:text-sm"
              style={{ animationDelay: `${idx * 95}ms` }}
            >
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#5e72eb]/25 text-[11px] font-bold text-[#b9c5ff]">
                {idx + 1}
              </span>
              <span className="min-w-0 break-words">{point}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Visual Transformation: Ordinary Desk Gadget -> CHITTI */}
      <div className="chitti-glass flex flex-col items-center rounded-3xl p-5 sm:p-7">
        <div className="mb-4 flex w-full items-center justify-between text-xs font-semibold">
          <span className={!transformed ? 'text-white' : 'text-slate-500'}>Ordinary Desk Gadget</span>
          <ArrowRight className="h-4 w-4 text-[#8b9dff]" />
          <span className={transformed ? 'inline-flex items-center gap-1 text-[#b9c5ff]' : 'text-slate-500'}>
            <Sparkles className="h-3.5 w-3.5" /> CHITTI Companion
          </span>
        </div>

        <div className="w-full max-w-[330px]">
          {!transformed ? (
            <div className="flex aspect-[2/1] w-full flex-col items-center justify-center rounded-2xl border border-slate-700 bg-[#04070f] p-4 font-mono text-slate-500">
              <div className="text-3xl font-bold tracking-widest">08:30</div>
              <div className="mt-1.5 text-[11px] uppercase tracking-wider">Static Clock • No Interaction</div>
            </div>
          ) : (
            <PresentationRobotEyes emotion="CURIOUS" />
          )}
        </div>

        <p className="mt-3 text-center text-xs text-slate-400">
          {transformed
            ? 'CHITTI responds with blinking eyes, curiosity, and helpful daily prompts.'
            : 'A standard digital display never notices when you tap, move, or sit nearby.'}
        </p>

        <button
          type="button"
          onClick={() => setTransformed((v) => !v)}
          className="mt-4 rounded-xl border border-[#8b9dff]/35 bg-[#121c3b] px-4 py-2 text-xs font-semibold text-[#c7d1ff] transition hover:border-[#8b9dff] hover:text-white"
        >
          {transformed ? 'View Ordinary Gadget' : 'Transform into CHITTI'}
        </button>
      </div>
    </div>
  );
}
