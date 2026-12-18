import { useState } from 'react';
import { Cpu, Droplets, Hand, Layers, Moon, Move, Radio, Wifi } from 'lucide-react';
import AnimatedCounter from '../components/AnimatedCounter';
import PresentationRobotEyes from '../components/PresentationRobotEyes';

const TABS = [
  { id: 'gestures', label: 'Touch & IMU Motion' },
  { id: 'pages', label: '7 OLED Pages' },
  { id: 'routine', label: 'IST Clock, Weather & Sleep' }
];

const TOUCH_AND_MOTION = [
  { icon: Hand, title: 'Multi-Tap Sequences (D10)', detail: '1 tap = Clock (auto-shows Today occasion at 4.2s) • 2 taps = Weather • 3 taps = Water +1 • 4 taps = Confused • 5 taps / 4 fast pokes = Angry.' },
  { icon: Hand, title: 'Capacitive Holds & Reunion', detail: '25 ms debounce • Hold 0.8s triggers Heart Love eyes • Hold 7s triggers Angry ("Enough da!") • Touch after >60s neglect triggers Excited reunion.' },
  { icon: Move, title: 'MPU6050 Physics (0x68)', detail: 'Sampled every 15 ms: lateral atan2 tilt leans eyes • Light shake = Surprised jolt • 2s strong shake = Dizzy • 5s shake = Angry • 0.5s lift wakes device.' }
];

const OLED_PAGES = [
  { id: 'FACE', emo: 'HAPPY', desc: 'Smooth procedural eye interpolation with blink frames & particles' },
  { id: 'CLOCK', emo: 'NEUTRAL', desc: 'IST time via pool.ntp.org / time.nist.gov (UTC +5:30) + weekday' },
  { id: 'WEATHER', emo: 'SURPRISED', desc: 'Open-Meteo live temp, humidity & FX (rain/snow/sun/cloud/stars)' },
  { id: 'TODAY', emo: 'EXCITED', desc: 'Date display + built-in 2026–2027 annual & festival occasions' },
  { id: 'WATER', emo: 'HAPPY', desc: 'Animated drinking-bottle reminder at :30 every hour (9:30 AM–9:30 PM)' },
  { id: 'WATERLOG', emo: 'LOVE', desc: 'Daily hydration glass tracker toward goal of 8 glasses/day' },
  { id: 'CUSTOM_TEXT', emo: 'CURIOUS', desc: 'Multi-line word-wrapped text delivered from the web dashboard' }
];

const ROUTINE_RULES = [
  { icon: Wifi, title: 'IST Time & Open-Meteo Weather', detail: 'Synced via NTP (UTC+5:30) with weather refreshed every 10 min on Core 0 without blocking animations.' },
  { icon: Droplets, title: 'Hydration & Special Day Scheduler', detail: 'Hourly :30 water bottle animation (9:30 AM–9:30 PM) and morning/afternoon/evening special-day prompts.' },
  { icon: Moon, title: 'Smart Sleep & Night Grumpy Mode', detail: 'Enters low-contrast sleep after 150s idle (40s between 11 PM–6 AM), wakes cleanly at 6:00 AM, and reacts to night pokes before sleeping.' }
];

export default function Slide05Working() {
  const [activeTab, setActiveTab] = useState('gestures');
  const [selectedPageIdx, setSelectedPageIdx] = useState(0);

  const previewEmo = activeTab === 'pages'
    ? OLED_PAGES[selectedPageIdx].emo
    : activeTab === 'routine'
      ? 'SLEEPY'
      : 'EXCITED';

  return (
    <div className="space-y-3.5">
      {/* Header + Verified Firmware Metrics */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
            <Cpu className="h-3.5 w-3.5" />
            05 • Firmware v4.3.0 &amp; Working
          </span>
          <h2 className="mt-1.5 text-2xl font-bold text-white sm:text-4xl">
            Dual-Core FreeRTOS Firmware Architecture
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { label: 'Firmware', raw: 'v4.3.0' },
            { label: 'Emotions', target: 11 },
            { label: 'OLED Pages', target: 7 },
            { label: 'Sensor Poll', target: 15, suffix: ' ms' }
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-[#8b9dff]/25 bg-[#091127] px-3 py-1.5 text-center">
              <div className="font-mono text-sm font-extrabold text-white">
                {stat.raw ? stat.raw : <AnimatedCounter target={stat.target} suffix={stat.suffix || ''} />}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-[#9aaaff]">{stat.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Dual-Core Isolation Diagram */}
      <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-11">
        <div className="pres-blur-in pres-node-active chitti-glass rounded-2xl p-3.5 lg:col-span-4" style={{ animationDelay: '60ms' }}>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-300">
              <Radio className="h-3.5 w-3.5" /> Core 0 • weatherTask
            </span>
            <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] text-sky-300">16 KB Stack</span>
          </div>
          <ul className="mt-2 space-y-1 text-[11px] text-slate-300">
            <li>• HTTPS weather fetch (Open-Meteo API)</li>
            <li>• Non-blocking LAN HTTP <code className="font-mono text-sky-200">/api/device/sync</code> polling</li>
            <li>• Parses 7 command types &amp; dispatches ACKs</li>
          </ul>
        </div>

        <div className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#8b9dff]/25 bg-[#070d1f] p-2.5 text-center lg:col-span-3">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#b9c5ff]">
            Cross-Core Sync
          </div>
          <div className="flex flex-wrap justify-center gap-1 text-[10px]">
            <span className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 font-mono text-sky-200">netCmdQueue</span>
            <span className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-emerald-200">ackCmdQueue</span>
            <span className="rounded-lg border border-[#8b9dff]/30 bg-[#5e72eb]/15 px-2 py-0.5 font-mono text-[#c7d1ff]">statusMutex</span>
          </div>
          <div className="text-[10px] text-slate-400">Zero Wire / OLED calls from Core 0</div>
        </div>

        <div className="pres-blur-in pres-node-active chitti-glass rounded-2xl p-3.5 lg:col-span-4" style={{ animationDelay: '140ms' }}>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <Layers className="h-3.5 w-3.5" /> Core 1 • loop() UI
            </span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">160 MHz</span>
          </div>
          <ul className="mt-2 space-y-1 text-[11px] text-slate-300">
            <li>• Smooth SH1106 U8g2 eye &amp; particle rendering</li>
            <li>• Touch D10 &amp; MPU6050 I2C sampling (15 ms)</li>
            <li>• IST scheduler, <code className="font-mono text-emerald-200">processNetCommands()</code> &amp; serial debug</li>
          </ul>
        </div>
      </div>

      {/* Interactive Feature Tabs + Live Eyes */}
      <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
        <div className="chitti-glass rounded-3xl p-4 lg:col-span-8">
          <div className="mb-3 flex flex-wrap gap-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === t.id
                    ? 'chitti-glow-ring border-[#8b9dff] bg-[#16234a] text-white'
                    : 'border-slate-800 bg-[#070c1b] text-slate-300 hover:border-[#8b9dff]/40 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeTab === 'gestures' && (
            <div className="space-y-2">
              {TOUCH_AND_MOTION.map((row) => {
                const Icon = row.icon;
                return (
                  <div key={row.title} className="pres-card-hover rounded-2xl border border-slate-800/85 bg-[#070c1b] p-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#b9c5ff]">
                      <Icon className="h-3.5 w-3.5 text-[#8b9dff]" />
                      <span>{row.title}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">{row.detail}</p>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'pages' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {OLED_PAGES.map((pg, idx) => (
                  <button
                    key={pg.id}
                    type="button"
                    onClick={() => setSelectedPageIdx(idx)}
                    className={`rounded-xl border px-2.5 py-2 text-left font-mono text-[11px] font-semibold transition ${
                      selectedPageIdx === idx
                        ? 'chitti-glow-ring border-[#8b9dff] bg-[#16234a] text-white'
                        : 'border-slate-800 bg-[#070c1b] text-slate-300 hover:border-[#8b9dff]/40'
                    }`}
                  >
                    {pg.id}
                  </button>
                ))}
              </div>
              <div className="rounded-2xl border border-[#8b9dff]/25 bg-[#070d1f] p-3 text-xs text-slate-200">
                <span className="font-mono font-bold text-[#a8b6ff]">{OLED_PAGES[selectedPageIdx].id}:</span>{' '}
                {OLED_PAGES[selectedPageIdx].desc}
              </div>
            </div>
          )}

          {activeTab === 'routine' && (
            <div className="space-y-2">
              {ROUTINE_RULES.map((rule) => {
                const Icon = rule.icon;
                return (
                  <div key={rule.title} className="pres-card-hover rounded-2xl border border-slate-800/85 bg-[#070c1b] p-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#b9c5ff]">
                      <Icon className="h-3.5 w-3.5 text-[#8b9dff]" />
                      <span>{rule.title}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">{rule.detail}</p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="chitti-glass flex flex-col items-center rounded-3xl p-4 lg:col-span-4">
          <div className="mb-2 rounded-full border border-[#8b9dff]/30 bg-[#121c3b] px-3 py-0.5 text-[11px] font-semibold text-[#b9c5ff]">
            OLED State: {previewEmo}
          </div>
          <PresentationRobotEyes emotion={previewEmo} className="w-full max-w-[260px]" />
          <p className="mt-2 text-center text-[11px] text-slate-400">
            FreeRTOS keeps Core 1 frame rendering smooth even during Core 0 Wi-Fi sync.
          </p>
        </div>
      </div>
    </div>
  );
}
