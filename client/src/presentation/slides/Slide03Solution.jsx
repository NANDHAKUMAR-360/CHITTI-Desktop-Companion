import { useState } from 'react';
import { Bot, Cpu, Globe, Info, Sparkles } from 'lucide-react';
import { EMOTIONS } from '../../utils/constants';
import { EXPRESSION_DESCRIPTIONS } from '../data/presentationContent';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const PILLARS = [
  {
    icon: Cpu,
    title: 'Expressive Hardware',
    desc: 'XIAO ESP32-S3 drives 128×64 OLED eye interpolation, touch D10, and MPU6050 physics.'
  },
  {
    icon: Bot,
    title: 'Gemini AI Intelligence',
    desc: 'Gemini 2.5 Flash understands English, Tamil & Tanglish and dispatches physical actions.'
  },
  {
    icon: Globe,
    title: 'Web & Cloud Sync',
    desc: 'React dashboard, Express backend, and Supabase keep status, calendar & commands aligned.'
  }
];

export default function Slide03Solution() {
  const [selectedEmo, setSelectedEmo] = useState('HAPPY');
  const activeMeta = EMOTIONS.find((e) => e.id === selectedEmo) || EMOTIONS[1];

  return (
    <div className="space-y-4">
      <div className="text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
          <Sparkles className="h-3.5 w-3.5" />
          03 • Proposed Solution: CHITTI
        </span>
        <h2 className="mt-2 text-2xl font-bold text-white sm:text-4xl">
          CHITTI – Expressive AI Desktop Companion
        </h2>
        <p className="mx-auto mt-1 max-w-3xl text-xs text-slate-300 sm:text-sm">
          Unifying physical microcontroller expressions, Gemini 2.5 Flash intelligence, and a live cloud-backed control center.
        </p>
      </div>

      {/* Three Integrated Pillars */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {PILLARS.map((pillar, idx) => {
          const Icon = pillar.icon;
          return (
            <div
              key={pillar.title}
              className="pres-blur-in pres-card-hover chitti-glass rounded-2xl p-3"
              style={{ animationDelay: `${idx * 80}ms` }}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-[#a8b6ff]">
                <Icon className="h-4 w-4 shrink-0 text-[#8b9dff]" />
                <span>{pillar.title}</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{pillar.desc}</p>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
        {/* Live Interactive OLED Eyes Preview */}
        <div className="chitti-glass flex flex-col items-center rounded-3xl p-4 sm:p-5 lg:col-span-6">
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#a8b6ff]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Expression: {activeMeta.label}</span>
          </div>

          <div className="pres-float w-full max-w-[330px]">
            <PresentationRobotEyes emotion={selectedEmo} className="w-full" />
          </div>

          <div className="mt-3 w-full rounded-2xl border border-[#8b9dff]/25 bg-[#070d1f] p-3 text-center">
            <div className="text-xs font-bold text-white sm:text-sm">{activeMeta.label}</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              {EXPRESSION_DESCRIPTIONS[selectedEmo]}
            </p>
          </div>
        </div>

        {/* All 11 Emotional Expressions Selector */}
        <div className="space-y-3 lg:col-span-6">
          <div className="chitti-glass rounded-3xl p-4 sm:p-5">
            <div className="mb-2.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#a8b6ff]">
              <span>11 Implemented Emotional Expressions</span>
              <span className="font-mono text-[10px] text-emerald-300">Interactive Preview</span>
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

          <div className="rounded-2xl border border-[#8b9dff]/25 bg-[#080f22]/90 p-3 text-xs leading-relaxed text-slate-300">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#8b9dff]" />
              <p>
                <strong>How They Trigger:</strong> All 11 expressions are programmed visual responses driven by capacitive touch (D10), IMU motion (MPU6050), scheduled time/weather rules, dashboard commands, and Gemini AI conversation intent—not human consciousness.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
