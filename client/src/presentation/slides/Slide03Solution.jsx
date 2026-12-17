import { useState } from 'react';
import { Info, Sparkles } from 'lucide-react';
import { EMOTIONS } from '../../utils/constants';
import { EXPRESSION_DESCRIPTIONS } from '../data/presentationContent';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

export default function Slide03Solution() {
  const [selectedEmo, setSelectedEmo] = useState('HAPPY');
  const activeMeta = EMOTIONS.find((e) => e.id === selectedEmo) || EMOTIONS[1];

  return (
    <div className="space-y-4">
      <div className="text-center">
        <span className="inline-block rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
          03 • Meet CHITTI
        </span>
        <h2 className="mt-2 text-2xl font-bold text-white sm:text-4xl">
          Meet CHITTI – More Than a Desk Gadget
        </h2>
        <p className="mx-auto mt-1.5 max-w-2xl text-xs text-slate-300 sm:text-sm">
          Select any of CHITTI’s 11 programmed expressions to preview how its OLED eyes respond.
        </p>
      </div>

      <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
        {/* Large Central Animated Robot */}
        <div className="chitti-glass flex flex-col items-center rounded-3xl p-5 sm:p-6 lg:col-span-6">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#a8b6ff]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Expression: {activeMeta.label}</span>
          </div>

          <div className="pres-float w-full max-w-[360px]">
            <PresentationRobotEyes emotion={selectedEmo} className="w-full" />
          </div>

          <div className="mt-4 w-full rounded-2xl border border-[#8b9dff]/25 bg-[#070d1f] p-3.5 text-center">
            <div className="text-xs font-bold text-white sm:text-sm">{activeMeta.label}</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300 sm:text-sm">
              {EXPRESSION_DESCRIPTIONS[selectedEmo]}
            </p>
          </div>
        </div>

        {/* All 11 Programmed Expressions Selector + Honest Explanation */}
        <div className="space-y-3 lg:col-span-6">
          <div className="chitti-glass rounded-3xl p-4 sm:p-5">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#a8b6ff]">
              11 Programmed Expressions
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {EMOTIONS.map((emo, idx) => {
                const selected = emo.id === selectedEmo;
                return (
                  <button
                    key={emo.id}
                    type="button"
                    onClick={() => setSelectedEmo(emo.id)}
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                      selected
                        ? 'chitti-glow-ring border-[#8b9dff] bg-[#16234a] text-white'
                        : 'border-slate-800 bg-[#070c1b] text-slate-300 hover:border-[#8b9dff]/40 hover:text-white'
                    }`}
                  >
                    <span className="mr-1.5 font-mono text-[10px] text-[#8b9dff]">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    {emo.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-[#8b9dff]/25 bg-[#080f22]/90 p-3.5 text-xs leading-relaxed text-slate-300">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#8b9dff]" />
              <div className="space-y-1">
                <p>
                  <strong>Programmed Visual Expressions:</strong> These 11 expressions are programmed responses to touch, motion, time, weather, and dashboard commands — not genuine human emotions.
                </p>
                <p className="text-slate-400">
                  <strong>Future AI Conversations:</strong> In upcoming stages, Gemini AI will reply to spoken or typed questions and automatically choose matching CHITTI expressions.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
