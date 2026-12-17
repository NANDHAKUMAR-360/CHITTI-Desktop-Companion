import { ArrowLeft, ArrowRight, CheckCircle2, Clock, Cpu, Database, Layout, Server } from 'lucide-react';

const STACK = [
  { icon: Cpu, title: 'Hardware', desc: 'The physical main controller, OLED screen, touch sensor, and motion sensor.' },
  { icon: Server, title: 'Program Inside CHITTI', desc: 'Controls CHITTI’s animated eyes, sensors, timers, and sleep behavior.' },
  { icon: Server, title: 'Server', desc: 'Manages commands, login security, reminders, and device status updates.' },
  { icon: Layout, title: 'Website Dashboard', desc: 'The interactive screen used to control and monitor CHITTI from phone or PC.' },
  { icon: Database, title: 'Storage', desc: 'Saves events, reminders, and status in local storage today (online cloud database prepared).' }
];

const FLOW_NODES = ['Dashboard', 'Server', 'ESP32-S3', 'OLED Display'];

export default function Slide07Architecture() {
  return (
    <div className="space-y-4">
      <div>
        <span className="inline-block rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
          07 • How the Software Works
        </span>
        <h2 className="mt-2 text-2xl font-bold text-white sm:text-4xl">
          The Technology Behind CHITTI
        </h2>
      </div>

      {/* Plain-English Stack Cards */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {STACK.map((item, idx) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="pres-stagger chitti-glass min-w-0 rounded-2xl p-3.5"
              style={{ animationDelay: `${idx * 80}ms` }}
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.title}</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300 break-words">{item.desc}</p>
            </div>
          );
        })}
      </div>

      {/* Communication Flow */}
      <div className="chitti-glass rounded-3xl p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white sm:text-base">
            Command &amp; Device Confirmation Flow
          </h3>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> Software &amp; Server Tests Passed
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-amber-300">
              <Clock className="h-3 w-3" /> Physical ESP32 Sync Pending
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#8b9dff]/30 bg-[#8b9dff]/10 px-2.5 py-0.5 text-[#b9c5ff]">
              <Database className="h-3 w-3" /> Online Cloud Pending Config
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-7">
          {FLOW_NODES.map((node, i) => (
            <div key={node} className="contents">
              <div className="rounded-2xl border border-[#8b9dff]/35 bg-[#0b1329] p-3 text-center">
                <div className="text-xs font-bold text-white sm:text-sm">{node}</div>
              </div>
              {i < FLOW_NODES.length - 1 && (
                <div className="hidden items-center justify-center sm:flex">
                  <ArrowRight className="h-5 w-5 text-[#8b9dff]" />
                </div>
              )}
            </div>
          ))}
        </div>

        <svg viewBox="0 0 600 28" className="my-2 h-5 w-full">
          <line x1="20" y1="8" x2="580" y2="8" stroke="#5e72eb" strokeWidth="2.5" className="pres-signal-flow" />
          <line x1="580" y1="20" x2="20" y2="20" stroke="#34d399" strokeWidth="2.5" className="pres-signal-flow" />
        </svg>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-2 text-xs text-emerald-200">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <ArrowLeft className="h-4 w-4" />
            Return Confirmation: ESP32-S3 → Server → Dashboard
          </span>
        </div>

        <p className="mt-3 rounded-2xl border border-slate-800 bg-[#070c1b] p-3 text-xs leading-relaxed text-slate-300 sm:text-sm">
          &ldquo;When you select an expression on the website, the command is sent to the server. The server manages the command and delivers it to CHITTI when the device connects. The device responds and sends confirmation back.&rdquo;
        </p>
      </div>
    </div>
  );
}
