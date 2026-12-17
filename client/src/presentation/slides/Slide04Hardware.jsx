import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Cpu } from 'lucide-react';

const HW_NODES = [
  { id: 'oled', title: '1.3-inch SH1106 OLED (128×64)', detail: 'Displays animated eyes, clock, weather, and messages (D4 / D5)', status: 'Verified' },
  { id: 'mpu', title: 'MPU6050 Motion Sensor', detail: 'Detects movement, tilting, nudges, and shakes (D4 / D5)', status: 'Verified' },
  { id: 'touch', title: 'Capacitive Touch Sensor', detail: 'Detects finger taps and petting holds on pin D10', status: 'Verified' },
  { id: 'usb', title: 'USB Power Supply', detail: 'Powers the main controller and sensors over USB-C', status: 'Verified' },
  { id: 'battery', title: 'Optional Battery Monitoring', detail: 'Prepared on pins D9 & D7 — currently disabled in program', status: 'Disabled' }
];

export default function Slide04Hardware() {
  const navigate = useNavigate();
  const [activeId, setActiveId] = useState('oled');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="inline-block rounded-full border border-[#8b9dff]/35 bg-[#8b9dff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#b9c5ff]">
            04 • Hardware Inside CHITTI
          </span>
          <h2 className="mt-2 text-2xl font-bold text-white sm:text-4xl">
            Inside CHITTI – The Technology That Brings It to Life
          </h2>
        </div>

        <button
          type="button"
          onClick={() => navigate('/wiring')}
          className="inline-flex items-center gap-2 rounded-xl bg-[#5e72eb] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#6f82f5] sm:text-sm"
        >
          Open Hardware &amp; Wiring Studio
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
        {/* Animated Hardware Architecture SVG */}
        <div className="chitti-glass rounded-3xl p-4 lg:col-span-7">
          <svg viewBox="0 0 560 320" className="w-full select-none" role="img" aria-label="CHITTI hardware architecture diagram">
            {[
              { id: 'oled', d: 'M 280 160 L 115 62', color: '#60a5fa' },
              { id: 'mpu', d: 'M 280 160 L 445 62', color: '#a78bfa' },
              { id: 'touch', d: 'M 280 160 L 115 252', color: '#34d399' },
              { id: 'usb', d: 'M 280 160 L 445 252', color: '#f87171' },
              { id: 'battery', d: 'M 280 160 L 280 286', color: '#fbbf24', dashed: true }
            ].map((line) => {
              const active = activeId === line.id;
              return (
                <g key={line.id}>
                  <path
                    d={line.d}
                    stroke={line.color}
                    strokeWidth={active ? 3.5 : 1.5}
                    strokeOpacity={active ? 0.45 : 0.2}
                    strokeDasharray={line.dashed ? '5 5' : undefined}
                    fill="none"
                  />
                  <path
                    d={line.d}
                    stroke={line.color}
                    strokeWidth={active ? 3 : 1.8}
                    fill="none"
                    className="pres-signal-flow"
                  />
                </g>
              );
            })}

            {/* Center Hub: Main Controller */}
            <rect x="188" y="118" width="184" height="82" rx="16" fill="#0e1733" stroke="#8b9dff" strokeWidth="2" />
            <text x="280" y="152" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700">Seeed XIAO ESP32-S3</text>
            <text x="280" y="172" textAnchor="middle" fill="#a8b6ff" fontSize="10.5">Main Controller + Wi-Fi</text>

            <g onClick={() => setActiveId('oled')} className="cursor-pointer">
              <rect x="18" y="24" width="185" height="64" rx="12" fill="#091024" stroke={activeId === 'oled' ? '#60a5fa' : '#334155'} strokeWidth="2" />
              <text x="110" y="50" textAnchor="middle" fill="#ffffff" fontSize="11.5" fontWeight="700">1.3-inch SH1106 OLED</text>
              <text x="110" y="68" textAnchor="middle" fill="#93c5fd" fontSize="9.5">Animated Eyes (D4 / D5)</text>
            </g>

            <g onClick={() => setActiveId('mpu')} className="cursor-pointer">
              <rect x="357" y="24" width="185" height="64" rx="12" fill="#091024" stroke={activeId === 'mpu' ? '#a78bfa' : '#334155'} strokeWidth="2" />
              <text x="450" y="50" textAnchor="middle" fill="#ffffff" fontSize="11.5" fontWeight="700">MPU6050 Motion Sensor</text>
              <text x="450" y="68" textAnchor="middle" fill="#c4b5fd" fontSize="9.5">Tilt &amp; Shake (D4 / D5)</text>
            </g>

            <g onClick={() => setActiveId('touch')} className="cursor-pointer">
              <rect x="18" y="220" width="185" height="64" rx="12" fill="#091024" stroke={activeId === 'touch' ? '#34d399' : '#334155'} strokeWidth="2" />
              <text x="110" y="246" textAnchor="middle" fill="#ffffff" fontSize="11.5" fontWeight="700">Capacitive Touch Sensor</text>
              <text x="110" y="264" textAnchor="middle" fill="#6ee7b7" fontSize="9.5">User Touch Input (D10)</text>
            </g>

            <g onClick={() => setActiveId('usb')} className="cursor-pointer">
              <rect x="357" y="220" width="185" height="64" rx="12" fill="#091024" stroke={activeId === 'usb' ? '#f87171' : '#334155'} strokeWidth="2" />
              <text x="450" y="246" textAnchor="middle" fill="#ffffff" fontSize="11.5" fontWeight="700">USB Power (5V → 3.3V)</text>
              <text x="450" y="264" textAnchor="middle" fill="#fca5a5" fontSize="9.5">Powers the Device</text>
            </g>

            <g onClick={() => setActiveId('battery')} className="cursor-pointer">
              <rect x="188" y="266" width="184" height="44" rx="10" fill="#091024" stroke="#fbbf24" strokeDasharray="4 4" strokeWidth="1.5" />
              <text x="280" y="285" textAnchor="middle" fill="#fde68a" fontSize="10" fontWeight="700">Optional Battery Monitoring</text>
              <text x="280" y="299" textAnchor="middle" fill="#94a3b8" fontSize="9">Currently Disabled (D9 / D7)</text>
            </g>
          </svg>
        </div>

        {/* Plain-English Component List */}
        <div className="space-y-2 lg:col-span-5">
          {HW_NODES.map((node) => {
            const active = activeId === node.id;
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => setActiveId(node.id)}
                className={`flex w-full items-start justify-between gap-2 rounded-2xl border p-3 text-left transition ${
                  active
                    ? 'chitti-glow-ring border-[#8b9dff]/60 bg-[#141f42]'
                    : 'border-slate-800 bg-[#080e1f]/90 hover:border-[#8b9dff]/35'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white sm:text-sm">
                    <Cpu className="h-3.5 w-3.5 shrink-0 text-[#8b9dff]" />
                    <span className="break-words">{node.title}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-300 break-words">{node.detail}</div>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  node.status === 'Verified'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-300'
                }`}>
                  {node.status}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
