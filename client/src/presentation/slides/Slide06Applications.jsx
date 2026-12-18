import { useEffect, useState } from 'react';
import { Bell, Bot, Languages, Mic, Rocket, Sparkles, Volume2, Zap } from 'lucide-react';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const AI_MODULES = [
  {
    icon: Bot,
    title: 'Gemini 2.5 Flash SDK',
    desc: 'Structured JSON responses via @google/genai, 50-session conversation memory, timeouts & IP rate limiting.'
  },
  {
    icon: Languages,
    title: 'English, Tamil & Tanglish',
    desc: 'Structured pattern registry detects English, Tamil, Tanglish, and mixed queries and replies naturally.'
  },
  {
    icon: Sparkles,
    title: 'Live Context Engine',
    desc: 'Injects IST time, Open-Meteo weather, sleep/water telemetry, and today/tomorrow calendar events per turn.'
  },
  {
    icon: Zap,
    title: 'Priority Action Planner',
    desc: 'Executes explicit WAKE/SLEEP/EMOTION/PAGE commands (Priority 1–3) & contextual moods (Priority 4) with cooldowns.'
  },
  {
    icon: Mic,
    title: 'Browser Voice I/O',
    desc: 'Web SpeechRecognition + MediaRecorder /api/ai/transcribe fallback + browser speechSynthesis TTS.'
  },
  {
    icon: Bell,
    title: 'Proactive Check-Ins',
    desc: 'IST morning/afternoon/evening/night greetings, inactivity nudges, daily caps & wraparound quiet hours.'
  }
];

const DEMO_SCENARIOS = [
  {
    id: 'tanglish',
    prompt: '"Dei CHITTI, wakeup da! Enna time?"',
    lang: 'TANGLISH',
    action: 'WAKE + PAGE: CLOCK (Priority 1)',
    emotion: 'HAPPY',
    reply: '"Eyes open! Ippo time 09:30 AM IST — ready to help!"'
  },
  {
    id: 'tamil',
    prompt: '"Konjam santhoshama sirichitu iru!"',
    lang: 'TAMIL / TANGLISH',
    action: 'EMOTION: HAPPY (Priority 3)',
    emotion: 'EXCITED',
    reply: '"Nichayama! Always bright and happy with you!"'
  },
  {
    id: 'comfort',
    prompt: '"Tired after studying late tonight"',
    lang: 'ENGLISH',
    action: 'MOOD: CARING (emotionEngine cooldown)',
    emotion: 'LOVE',
    reply: '"Take a quick water break—you have covered good ground today!"'
  }
];

const VOICE_FEATURES = [
  'Voice input through browser Speech Recognition',
  'Gemini audio transcription fallback',
  'Spoken responses through browser Speech Synthesis',
  'Works through the user’s PC or mobile browser'
];

export default function Slide06Applications() {
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const active = DEMO_SCENARIOS[scenarioIdx];

  useEffect(() => {
    const id = setInterval(() => {
      setScenarioIdx((i) => (i + 1) % DEMO_SCENARIOS.length);
    }, 4200);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="space-y-3">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
          <Bot className="h-3.5 w-3.5" />
          06 • AI &amp; Intelligent Interaction
        </span>
        <h2 className="mt-1.5 text-2xl font-bold text-white sm:text-4xl">
          Gemini 2.5 Flash &amp; Context-Aware Companion Brain
        </h2>
      </div>

      {/* Interactive Multilingual AI -> OLED Action Pipeline */}
      <div className="grid grid-cols-1 items-center gap-3.5 lg:grid-cols-12">
        <div className="chitti-glass rounded-3xl p-4 lg:col-span-8">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">
              Live Intent-to-Hardware Pipeline
            </span>
            <div className="flex flex-wrap gap-1.5">
              {DEMO_SCENARIOS.map((sc, idx) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setScenarioIdx(idx)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    scenarioIdx === idx
                      ? 'border-[#8b9dff] bg-[#16234a] text-white'
                      : 'border-slate-800 bg-[#070c1b] text-slate-400 hover:text-white'
                  }`}
                >
                  {sc.lang}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-800 bg-[#070c1b] p-3">
              <div className="font-mono text-[10px] uppercase text-[#8b9dff]">1. User Prompt</div>
              <div className="mt-1 text-xs font-semibold text-white">{active.prompt}</div>
              <div className="mt-1 text-[10px] text-slate-400">Detected: {active.lang}</div>
            </div>
            <div className="pres-node-active rounded-2xl border border-[#8b9dff]/40 bg-[#0b132b] p-3">
              <div className="font-mono text-[10px] uppercase text-sky-300">2. Gemini + Planner</div>
              <div className="mt-1 text-xs font-semibold text-sky-200">{active.action}</div>
              <div className="mt-1 text-[10px] text-slate-300">12s per-emotion cooldown</div>
            </div>
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-3">
              <div className="font-mono text-[10px] uppercase text-emerald-300">3. Chat + OLED Sync</div>
              <div className="mt-1 text-xs font-medium text-emerald-100">{active.reply}</div>
            </div>
          </div>
        </div>

        <div className="chitti-glass flex flex-col items-center rounded-3xl p-3.5 lg:col-span-4">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#b9c5ff]">
            <Volume2 className="h-3.5 w-3.5 text-[#8b9dff]" />
            <span>AI Dispatched: {active.emotion}</span>
          </div>
          <PresentationRobotEyes emotion={active.emotion} className="w-full max-w-[225px]" />
        </div>
      </div>

      {/* 6 AI & Voice Capabilities */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {AI_MODULES.map((mod, idx) => {
          const Icon = mod.icon;
          return (
            <div
              key={mod.title}
              className="pres-blur-in pres-card-hover chitti-glass rounded-2xl p-3"
              style={{ animationDelay: `${idx * 70}ms` }}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-[#b9c5ff]">
                <Icon className="h-4 w-4 shrink-0 text-[#8b9dff]" />
                <span>{mod.title}</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-300">{mod.desc}</p>
            </div>
          );
        })}
      </div>

      {/* Positive Current Voice Interaction Card + Future Enhancement Pill */}
      <div className="pres-blur-in chitti-glass rounded-2xl border-emerald-400/25 bg-gradient-to-r from-[#091a24]/90 via-[#0b132b]/90 to-[#14112c]/90 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
            <Mic className="h-4 w-4 shrink-0" />
            <span>Current Voice Interaction</span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/35 bg-violet-500/15 px-3 py-0.5 text-[11px] font-medium text-violet-200">
            <Rocket className="h-3 w-3 text-violet-300" />
            <strong>Future Enhancement:</strong> Dedicated onboard microphone &amp; speaker integration for independent voice interaction
          </span>
        </div>

        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
          {VOICE_FEATURES.map((feat) => (
            <div
              key={feat}
              className="rounded-xl border border-emerald-400/20 bg-[#06111c]/85 px-2.5 py-1.5 text-[11px] text-slate-200"
            >
              • {feat}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
