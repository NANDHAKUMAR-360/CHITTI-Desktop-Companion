import { useRef, useState } from 'react';
import { Cpu, Info, List, RotateCcw, Zap, ZoomIn, ZoomOut } from 'lucide-react';

const COMPONENTS = [
  {
    id: 'esp32',
    name: 'Seeed XIAO ESP32-S3',
    badge: 'Main Controller',
    purpose: 'Dual-core Wi-Fi microcontroller running CHITTI firmware (Core 1: OLED + Sensors, Core 0: Network tasks).',
    power: '5V USB-C (VBUS) regulated onboard to 3.3V logic',
    pins: [
      'D4 (Wire SDA) → Hardware I2C Data @ 400 kHz',
      'D5 (Wire SCL) → Hardware I2C Clock @ 400 kHz',
      'D10 (TOUCH_PIN) → Digital Input (Capacitive Touch)',
      'D9 (BAT_ADC_PIN) → Optional Analog Input (USE_BATT_ADC = 0)',
      'D7 (CHRG_PIN) → Optional Digital INPUT_PULLUP (USE_CHRG_PIN = 0)'
    ],
    howItWorks: 'Initializes U8g2 OLED and MPU6050 on Wire I2C at 400 kHz, polls TOUCH_PIN every 15 ms with 25 ms debounce, and isolates network weather requests on Core 0.'
  },
  {
    id: 'oled',
    name: '1.3" SH1106 128×64 OLED',
    badge: 'I2C 0x3C',
    purpose: 'Primary visual display rendering procedural eyes, particles, weather effects, clock, water animation, and custom text.',
    power: '3.3V VCC, GND (~15–25 mA typical)',
    pins: [
      'VCC → XIAO 3V3',
      'GND → XIAO GND',
      'SDA → XIAO D4 (Wire SDA)',
      'SCL → XIAO D5 (Wire SCL)'
    ],
    howItWorks: 'Driven via U8G2_SH1106_128X64_NONAME_F_HW_I2C full-framebuffer mode at I2C_HZ = 400000. Contrast dims to 12 in sleep mode and 255 when awake.'
  },
  {
    id: 'mpu6050',
    name: 'MPU6050 6-Axis IMU',
    badge: 'I2C 0x68',
    purpose: 'Detects desk pickup/lift, light jolts (SURPRISED), 2s strong shake (DIZZY), 5s shake (ANGRY), and lateral tilt.',
    power: '3.3V VCC, GND (~3.6 mA active)',
    pins: [
      'VCC → XIAO 3V3',
      'GND → XIAO GND',
      'SDA → XIAO D4 (Shared Wire I2C Bus)',
      'SCL → XIAO D5 (Shared Wire I2C Bus)'
    ],
    howItWorks: 'Configured at MPU_ADDR = 0x68 (wake 0x6B=0x00, ±4g range 0x1C=0x08). Reads 6 accelerometer bytes from 0x3B every 15 ms to compute jerk shakeEnergy and tilt.'
  },
  {
    id: 'touch',
    name: 'Capacitive Touch Sensor',
    badge: 'Pin D10',
    purpose: 'Detects 1–5 tap sequences (clock, weather, water +1, confused, angry), petting holds (0.8s LOVE), and 7s over-hold.',
    power: '3.3V VCC, GND',
    pins: [
      'VCC → XIAO 3V3',
      'GND → XIAO GND',
      'SIG / OUT → XIAO D10 (TOUCH_PIN)'
    ],
    howItWorks: 'Configured as pinMode(TOUCH_PIN, INPUT). Firmware applies 25 ms software debounce and a 420 ms multi-tap window in resolveTaps().'
  },
  {
    id: 'battery',
    name: 'TP4056 + Battery Divider',
    badge: 'Optional (Disabled)',
    purpose: 'Optional Li-Po charging detection and voltage percentage readout (disabled in Stage 1: USE_BATT_ADC = 0, USE_CHRG_PIN = 0).',
    power: 'Li-Po 3.7V–4.2V via TP4056; 100k+100k resistor divider to D9',
    pins: [
      'Divider Midpoint → XIAO D9 (BAT_ADC_PIN)',
      'TP4056 CHRG (Active LOW) → XIAO D7 (CHRG_PIN)',
      'GND → Common XIAO GND'
    ],
    howItWorks: 'When enabled in firmware, D9 averages 16 ADC millivolt samples × 2 for battery %, while D7 reads LOW when TP4056 is actively charging.'
  }
];

const CONNECTIONS = [
  { id: 'pwr-oled', group: 'power', from: 'esp32', to: 'oled', fromPin: '3V3 / GND', toPin: 'VCC / GND', label: '3V3 & GND → OLED Power', status: 'Verified', d: 'M 210 110 C 260 110, 290 78, 355 78', color: '#f87171', dashed: false },
  { id: 'pwr-mpu', group: 'power', from: 'esp32', to: 'mpu6050', fromPin: '3V3 / GND', toPin: 'VCC / GND', label: '3V3 & GND → MPU6050 Power', status: 'Verified', d: 'M 210 125 C 265 125, 290 212, 355 212', color: '#f87171', dashed: false },
  { id: 'pwr-touch', group: 'power', from: 'esp32', to: 'touch', fromPin: '3V3 / GND', toPin: 'VCC / GND', label: '3V3 & GND → Touch Power', status: 'Verified', d: 'M 210 140 C 250 140, 270 330, 355 330', color: '#f87171', dashed: false },
  { id: 'i2c-sda-oled', group: 'i2c', from: 'esp32', to: 'oled', fromPin: 'D4 (SDA)', toPin: 'SDA (0x3C)', label: 'D4 (Wire SDA) ↔ OLED SDA (0x3C)', status: 'Verified', d: 'M 210 168 C 275 168, 295 104, 355 104', color: '#60a5fa', dashed: false },
  { id: 'i2c-scl-oled', group: 'i2c', from: 'esp32', to: 'oled', fromPin: 'D5 (SCL)', toPin: 'SCL (400 kHz)', label: 'D5 (Wire SCL) → OLED SCL (400 kHz)', status: 'Verified', d: 'M 210 192 C 285 192, 305 126, 355 126', color: '#a78bfa', dashed: false },
  { id: 'i2c-sda-mpu', group: 'i2c', from: 'esp32', to: 'mpu6050', fromPin: 'D4 (SDA)', toPin: 'SDA (0x68)', label: 'D4 (Wire SDA) ↔ MPU6050 SDA (0x68)', status: 'Verified', d: 'M 210 168 C 275 168, 295 236, 355 236', color: '#60a5fa', dashed: false },
  { id: 'i2c-scl-mpu', group: 'i2c', from: 'esp32', to: 'mpu6050', fromPin: 'D5 (SCL)', toPin: 'SCL (400 kHz)', label: 'D5 (Wire SCL) → MPU6050 SCL (400 kHz)', status: 'Verified', d: 'M 210 192 C 285 192, 305 258, 355 258', color: '#a78bfa', dashed: false },
  { id: 'touch-sig', group: 'touch', from: 'esp32', to: 'touch', fromPin: 'D10 (TOUCH_PIN)', toPin: 'SIG / OUT', label: 'D10 (TOUCH_PIN) ← Capacitive SIG', status: 'Verified', d: 'M 210 222 C 265 222, 285 356, 355 356', color: '#34d399', dashed: false },
  { id: 'opt-bat', group: 'battery', from: 'esp32', to: 'battery', fromPin: 'D9 (BAT_ADC_PIN)', toPin: '100k+100k Div', label: 'D9 (BAT_ADC_PIN) ← Battery Divider', status: 'Optional (Disabled)', d: 'M 210 250 C 245 250, 260 448, 355 448', color: '#fbbf24', dashed: true },
  { id: 'opt-chrg', group: 'battery', from: 'esp32', to: 'battery', fromPin: 'D7 (CHRG_PIN)', toPin: 'TP4056 CHRG', label: 'D7 (CHRG_PIN) ← TP4056 CHRG', status: 'Optional (Disabled)', d: 'M 210 274 C 235 274, 245 470, 355 470', color: '#fb923c', dashed: true }
];

const FILTERS = [
  { id: 'all', label: 'All Wires' },
  { id: 'i2c', label: 'I2C Bus (D4/D5)' },
  { id: 'touch', label: 'Touch (D10)' },
  { id: 'power', label: 'Power / GND' },
  { id: 'battery', label: 'Optional Battery (D9/D7)' }
];

export default function HardwareWiring() {
  const [selectedCompId, setSelectedCompId] = useState('esp32');
  const [filterGroup, setFilterGroup] = useState('all');
  const [selectedWireId, setSelectedWireId] = useState(null);
  const [viewMode, setViewMode] = useState('schematic'); // schematic | list
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragStartRef = useRef(null);

  const selectedComp = COMPONENTS.find((c) => c.id === selectedCompId) || COMPONENTS[0];
  const selectedWire = CONNECTIONS.find((w) => w.id === selectedWireId) || null;

  function isWireHighlighted(wire) {
    if (selectedWireId) return wire.id === selectedWireId;
    if (filterGroup !== 'all') return wire.group === filterGroup;
    if (selectedCompId !== 'esp32') return wire.to === selectedCompId;
    return true;
  }

  function handlePointerDown(e) {
    if (e.target.closest('[data-interactive="true"]')) return;
    dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  }

  function handlePointerMove(e) {
    if (!dragStartRef.current) return;
    setPan({
      x: Math.max(-180, Math.min(180, e.clientX - dragStartRef.current.x)),
      y: Math.max(-140, Math.min(140, e.clientY - dragStartRef.current.y))
    });
  }

  function handlePointerUp() {
    dragStartRef.current = null;
  }

  function resetViewport() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  const visibleConnections = CONNECTIONS.filter((w) => filterGroup === 'all' || w.group === filterGroup);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-wide text-white sm:text-xl">
            Hardware &amp; Wiring Studio
          </h2>
          <p className="text-xs text-slate-400">
            Verified pinout from <code className="text-[#a8b6ff]">chitti_ai.ino</code> — click any module or wire to inspect connections
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-800 bg-[#070c1a] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('schematic')}
              className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                viewMode === 'schematic' ? 'bg-[#5e72eb] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Schematic Diagram
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition ${
                viewMode === 'list' ? 'bg-[#5e72eb] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <List className="h-3.5 w-3.5" /> Connection List
            </button>
          </div>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => {
              setFilterGroup(f.id);
              setSelectedWireId(null);
            }}
            className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
              filterGroup === f.id && !selectedWireId
                ? 'chitti-glow-ring border-[#8b9dff]/60 bg-[#141f42] text-white'
                : 'border-slate-800 bg-[#070c1a] text-slate-400 hover:text-white'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {/* Left: Schematic OR Connection List */}
        <div className="chitti-glass rounded-3xl p-4 sm:p-5 xl:col-span-2">
          {viewMode === 'schematic' ? (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>Interactive Schematic (Drag to pan • Zoom controls for mobile)</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Zoom out diagram"
                    onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
                    className="rounded-lg border border-slate-800 bg-[#070c1a] p-1.5 text-slate-300 hover:border-[#8b9dff]/40 hover:text-white"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[44px] text-center font-mono text-[11px] text-[#a8b6ff]">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in diagram"
                    onClick={() => setZoom((z) => Math.min(1.9, Number((z + 0.15).toFixed(2))))}
                    className="rounded-lg border border-slate-800 bg-[#070c1a] p-1.5 text-slate-300 hover:border-[#8b9dff]/40 hover:text-white"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Reset diagram view"
                    onClick={resetViewport}
                    className="rounded-lg border border-slate-800 bg-[#070c1a] p-1.5 text-slate-300 hover:border-[#8b9dff]/40 hover:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="relative touch-none overflow-hidden rounded-2xl border border-slate-800/90 bg-[#040711] p-2 cursor-grab active:cursor-grabbing"
              >
                <div
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: 'center center',
                    transition: dragStartRef.current ? 'none' : 'transform 150ms ease-out'
                  }}
                >
                  <svg viewBox="0 0 640 510" className="w-full select-none" role="img" aria-label="CHITTI AI hardware wiring schematic">
                    <defs>
                      <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
                        <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(139,157,255,0.06)" strokeWidth="1" />
                      </pattern>
                    </defs>
                    <rect width="640" height="510" fill="url(#grid)" rx="14" />

                    {/* Animated Wire Paths */}
                    {CONNECTIONS.map((w) => {
                      const active = isWireHighlighted(w);
                      return (
                        <g
                          key={w.id}
                          data-interactive="true"
                          onClick={() => {
                            setSelectedWireId(w.id);
                            setSelectedCompId(w.to);
                          }}
                          className="cursor-pointer"
                        >
                          <path
                            d={w.d}
                            fill="none"
                            stroke={w.color}
                            strokeWidth={active ? 3.5 : 1.5}
                            strokeOpacity={active ? 0.32 : 0.14}
                            strokeDasharray={w.dashed ? '5 5' : undefined}
                            className={active ? 'wire-draw' : ''}
                          />
                          {active && (
                            <path
                              d={w.d}
                              fill="none"
                              stroke={w.color}
                              strokeWidth={2.5}
                              strokeLinecap="round"
                              className="wire-flow"
                            />
                          )}
                        </g>
                      );
                    })}

                    {/* Left Node: XIAO ESP32-S3 */}
                    <g
                      data-interactive="true"
                      onClick={() => {
                        setSelectedCompId('esp32');
                        setSelectedWireId(null);
                      }}
                      className="cursor-pointer"
                    >
                      <rect
                        x="26"
                        y="78"
                        width="184"
                        height="230"
                        rx="16"
                        fill="#0b1329"
                        stroke={selectedCompId === 'esp32' ? '#a8b6ff' : 'rgba(139,157,255,0.35)'}
                        strokeWidth={selectedCompId === 'esp32' ? 2.5 : 1.5}
                      />
                      <text x="42" y="102" fill="#ffffff" fontSize="13" fontWeight="700">Seeed XIAO</text>
                      <text x="42" y="118" fill="#8b9dff" fontSize="11" fontWeight="600">ESP32-S3</text>
                      <text x="42" y="136" fill="#94a3b8" fontSize="9.5">160 MHz • Dual Core</text>

                      <circle cx="210" cy="110" r="4" fill="#f87171" />
                      <text x="150" y="113" fill="#fca5a5" fontSize="9.5" fontFamily="monospace">3V3 / GND</text>

                      <circle cx="210" cy="140" r="4" fill="#f87171" />
                      <text x="156" y="143" fill="#fca5a5" fontSize="9.5" fontFamily="monospace">PWR Rail</text>

                      <circle cx="210" cy="168" r="4.5" fill="#60a5fa" />
                      <text x="138" y="171" fill="#93c5fd" fontSize="10" fontFamily="monospace">D4 (SDA)</text>

                      <circle cx="210" cy="192" r="4.5" fill="#a78bfa" />
                      <text x="138" y="195" fill="#c4b5fd" fontSize="10" fontFamily="monospace">D5 (SCL)</text>

                      <circle cx="210" cy="222" r="4.5" fill="#34d399" />
                      <text x="128" y="225" fill="#6ee7b7" fontSize="10" fontFamily="monospace">D10 (TOUCH)</text>

                      <circle cx="210" cy="250" r="4" fill="#fbbf24" />
                      <text x="120" y="253" fill="#fde68a" fontSize="9.5" fontFamily="monospace">D9 (BAT_ADC)</text>

                      <circle cx="210" cy="274" r="4" fill="#fb923c" />
                      <text x="126" y="277" fill="#fdba74" fontSize="9.5" fontFamily="monospace">D7 (CHRG)</text>
                    </g>

                    {/* Module 1: OLED */}
                    <g
                      data-interactive="true"
                      onClick={() => { setSelectedCompId('oled'); setSelectedWireId(null); }}
                      className="cursor-pointer"
                    >
                      <rect
                        x="355" y="48" width="255" height="96" rx="14"
                        fill="#0b1329"
                        stroke={selectedCompId === 'oled' ? '#a8b6ff' : 'rgba(139,157,255,0.28)'}
                        strokeWidth={selectedCompId === 'oled' ? 2.5 : 1.5}
                      />
                      <text x="372" y="70" fill="#ffffff" fontSize="12" fontWeight="700">1.3&quot; SH1106 OLED (128×64)</text>
                      <text x="372" y="86" fill="#94a3b8" fontSize="10">I2C Addr: 0x3C • U8g2 HW I2C</text>
                      <circle cx="355" cy="78" r="4" fill="#f87171" />
                      <text x="372" y="106" fill="#93c5fd" fontSize="9.5" fontFamily="monospace">VCC→3V3  GND→GND  SDA→D4  SCL→D5</text>
                      <circle cx="355" cy="104" r="4" fill="#60a5fa" />
                      <circle cx="355" cy="126" r="4" fill="#a78bfa" />
                      <rect x="546" y="64" width="48" height="24" rx="5" fill="#02040a" stroke="#334155" />
                      <rect x="556" y="70" width="8" height="12" rx="2" fill="#dbe4ff" />
                      <rect x="576" y="70" width="8" height="12" rx="2" fill="#dbe4ff" />
                    </g>

                    {/* Module 2: MPU6050 */}
                    <g
                      data-interactive="true"
                      onClick={() => { setSelectedCompId('mpu6050'); setSelectedWireId(null); }}
                      className="cursor-pointer"
                    >
                      <rect
                        x="355" y="182" width="255" height="94" rx="14"
                        fill="#0b1329"
                        stroke={selectedCompId === 'mpu6050' ? '#a8b6ff' : 'rgba(139,157,255,0.28)'}
                        strokeWidth={selectedCompId === 'mpu6050' ? 2.5 : 1.5}
                      />
                      <text x="372" y="204" fill="#ffffff" fontSize="12" fontWeight="700">MPU6050 6-Axis IMU</text>
                      <text x="372" y="220" fill="#94a3b8" fontSize="10">I2C Addr: 0x68 • ±4g Shake &amp; Tilt</text>
                      <text x="372" y="244" fill="#c4b5fd" fontSize="9.5" fontFamily="monospace">VCC→3V3  GND→GND  SDA→D4  SCL→D5</text>
                      <circle cx="355" cy="212" r="4" fill="#f87171" />
                      <circle cx="355" cy="236" r="4" fill="#60a5fa" />
                      <circle cx="355" cy="258" r="4" fill="#a78bfa" />
                    </g>

                    {/* Module 3: Capacitive Touch */}
                    <g
                      data-interactive="true"
                      onClick={() => { setSelectedCompId('touch'); setSelectedWireId(null); }}
                      className="cursor-pointer"
                    >
                      <rect
                        x="355" y="306" width="255" height="82" rx="14"
                        fill="#0b1329"
                        stroke={selectedCompId === 'touch' ? '#a8b6ff' : 'rgba(52,211,153,0.35)'}
                        strokeWidth={selectedCompId === 'touch' ? 2.5 : 1.5}
                      />
                      <text x="372" y="328" fill="#ffffff" fontSize="12" fontWeight="700">Capacitive Touch Sensor</text>
                      <text x="372" y="344" fill="#94a3b8" fontSize="10">Taps, Petting Hold &amp; Night Strikes</text>
                      <text x="372" y="366" fill="#6ee7b7" fontSize="9.5" fontFamily="monospace">VCC→3V3  GND→GND  SIG→D10</text>
                      <circle cx="355" cy="330" r="4" fill="#f87171" />
                      <circle cx="355" cy="356" r="4" fill="#34d399" />
                    </g>

                    {/* Module 4: Optional Battery / TP4056 */}
                    <g
                      data-interactive="true"
                      onClick={() => { setSelectedCompId('battery'); setSelectedWireId(null); }}
                      className="cursor-pointer"
                    >
                      <rect
                        x="355" y="416" width="255" height="74" rx="14"
                        fill="#0b1329"
                        stroke={selectedCompId === 'battery' ? '#fbbf24' : 'rgba(251,191,36,0.28)'}
                        strokeDasharray="5 4"
                        strokeWidth={selectedCompId === 'battery' ? 2.5 : 1.5}
                      />
                      <text x="372" y="438" fill="#fde68a" fontSize="11.5" fontWeight="700">Optional Battery + TP4056</text>
                      <text x="372" y="454" fill="#94a3b8" fontSize="9.5">Disabled in Stage 1 (USE_BATT_ADC=0, USE_CHRG_PIN=0)</text>
                      <text x="372" y="472" fill="#fdba74" fontSize="9.5" fontFamily="monospace">100k+100k→D9   CHRG→D7</text>
                      <circle cx="355" cy="448" r="4" fill="#fbbf24" />
                      <circle cx="355" cy="470" r="4" fill="#fb923c" />
                    </g>
                  </svg>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-2.5">
              <div className="mb-2 text-xs font-semibold text-white">
                Verified Pin-to-Pin Connection List ({visibleConnections.length})
              </div>
              {visibleConnections.map((w) => {
                const targetComp = COMPONENTS.find((c) => c.id === w.to);
                const selected = selectedWireId === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      setSelectedWireId(w.id);
                      setSelectedCompId(w.to);
                    }}
                    className={`flex w-full flex-col gap-1.5 rounded-2xl border p-3 text-left transition sm:flex-row sm:items-center sm:justify-between ${
                      selected
                        ? 'chitti-glow-ring border-[#8b9dff]/60 bg-[#141f42]'
                        : 'border-slate-800 bg-[#060a15] hover:border-[#8b9dff]/35'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-white">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: w.color }} />
                        <span>{targetComp?.name}</span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-[#b9c5ff]">
                        XIAO {w.fromPin} ↔ {w.toPin}
                      </div>
                    </div>
                    <span className={`self-start rounded-full border px-2 py-0.5 text-[10px] font-medium sm:self-center ${
                      w.status === 'Verified'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                    }`}>
                      {w.status}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Wiring Legend */}
          <div className="mt-3 flex flex-wrap items-center gap-3 px-1 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-4 rounded-full bg-[#f87171]" /> 3.3V / GND
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-4 rounded-full bg-[#60a5fa]" /> I2C SDA (D4)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-4 rounded-full bg-[#a78bfa]" /> I2C SCL (D5)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-4 rounded-full bg-[#34d399]" /> Touch (D10)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-[#fbbf24]" /> Optional Battery (D9/D7)
            </span>
          </div>
        </div>

        {/* Component / Wire Inspector Panel */}
        <div className="space-y-4">
          <div className="chitti-glass rounded-3xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#8b9dff]" />
                <h3 className="text-sm font-semibold text-white">{selectedComp.name}</h3>
              </div>
              <span className="rounded-full border border-[#8b9dff]/30 bg-[#8b9dff]/10 px-2.5 py-0.5 text-[10px] font-medium text-[#b9c5ff]">
                {selectedComp.badge}
              </span>
            </div>

            {selectedWire && (
              <div className="mt-3 rounded-2xl border border-[#8b9dff]/35 bg-[#121c3b]/80 px-3 py-2 text-xs text-[#dce4ff]">
                <span className="font-semibold">Selected Wire:</span> {selectedWire.label}
              </div>
            )}

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Purpose</div>
                <p className="mt-1 text-slate-200">{selectedComp.purpose}</p>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Power Requirements</div>
                <p className="mt-1 flex items-center gap-1.5 text-slate-200">
                  <Zap className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span>{selectedComp.power}</span>
                </p>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Pin Connections</div>
                <ul className="mt-1 space-y-1 font-mono text-[11px] text-[#b9c5ff]">
                  {selectedComp.pins.map((pin) => (
                    <li key={pin} className="rounded-lg bg-[#060a15] px-2.5 py-1.5">
                      {pin}
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">How It Works</div>
                <p className="mt-1 leading-relaxed text-slate-300">{selectedComp.howItWorks}</p>
              </div>
            </div>
          </div>

          <div className="chitti-glass rounded-3xl p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white">
              <Info className="h-4 w-4 text-[#8b9dff]" />
              Quick Component Select
            </div>
            <div className="flex flex-wrap gap-1.5">
              {COMPONENTS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCompId(c.id);
                    setSelectedWireId(null);
                  }}
                  className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition ${
                    selectedCompId === c.id
                      ? 'border-[#8b9dff]/60 bg-[#141f42] text-white'
                      : 'border-slate-800 bg-[#060a15] text-slate-400 hover:text-white'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
