import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Heart,
  Layers,
  Lightbulb,
  Rocket,
  Sparkles,
  Target,
  Workflow
} from 'lucide-react';
import { useChitti } from '../context/ChittiContext';

function Section({ id, icon: Icon, title, children }) {
  return (
    <section aria-labelledby={id} className="chitti-glass rounded-3xl p-4 sm:p-6">
      <div className="mb-3 flex items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#8b9dff]/30 bg-[#121c3b]">
          <Icon className="h-4 w-4 text-[#a8b6ff]" aria-hidden="true" />
        </div>
        <h3 id={id} className="text-base font-semibold text-white sm:text-lg">{title}</h3>
      </div>
      <div className="space-y-3 text-sm leading-relaxed text-slate-300">
        {children}
      </div>
    </section>
  );
}

const WORKFLOW_STEPS = [
  {
    step: '1',
    title: 'User interacts with CHITTI',
    detail: 'You tap or hold CHITTI’s touch sensor, tilt or shake the desk robot, or pick an emotion or message on this web dashboard.'
  },
  {
    step: '2',
    title: 'Sensors detect supported physical interactions',
    detail: 'The touch sensor detects taps and petting holds, while the motion sensor detects tilting, lifting, and gentle or strong shakes.'
  },
  {
    step: '3',
    title: 'ESP32 processes the interaction',
    detail: 'The ESP32-S3 microcontroller decides which mood, timer, clock, weather, or water reminder should run next.'
  },
  {
    step: '4',
    title: 'OLED displays the corresponding animation',
    detail: 'The 128×64 OLED screen smoothly morphs CHITTI’s eyes, draws floating icons (like hearts or sparkles), or displays custom text.'
  },
  {
    step: '5',
    title: 'Dashboard communicates through the backend',
    detail: 'Commands sent from your phone or computer go safely to the Node.js + Express backend, where they are checked and queued.'
  },
  {
    step: '6',
    title: 'Device state and acknowledgements are synchronized',
    detail: 'When the ESP32-S3 checks in, it receives waiting commands, runs them on the OLED, and confirms delivery back to the dashboard.'
  }
];

const ARCHITECTURE_LAYERS = [
  {
    name: 'User / Web Dashboard',
    role: 'Shows the OLED preview, emotion buttons, custom messages, and calendar.',
    returnArrow: 'Shows live confirmation once the robot replies'
  },
  {
    name: 'Node.js + Express Backend',
    role: 'Checks login passcodes, validates requests, and runs the reminder schedule.',
    returnArrow: 'Updates saved device status and command history'
  },
  {
    name: 'Command Queue & Storage',
    role: 'Holds pending commands safely so messages are not lost if Wi-Fi drops.',
    returnArrow: 'Marks commands as Delivered and Acknowledged'
  },
  {
    name: 'ESP32-S3 Microcontroller',
    role: 'Runs CHITTI’s brain: sensors, timers, Wi-Fi clock/weather, and eye animations.',
    returnArrow: 'Sends battery, water, emotion, and confirmation updates'
  },
  {
    name: 'OLED Screen, Sensors & Animations',
    role: 'Draws CHITTI’s eyes and reacts to physical touch and movement on your desk.',
    returnArrow: 'Physical feedback visible right in front of you'
  }
];

const HARDWARE_ITEMS = [
  {
    name: 'Seeed XIAO ESP32-S3 (Main Brain)',
    does: 'Runs all animations, sensor checks, time/weather updates, and Wi-Fi communication.',
    why: 'Small enough to fit inside a compact desk robot while offering dual-core speed and built-in Wi-Fi.',
    connects: 'Connects to the OLED screen and motion sensor over two I2C data pins, and to the touch sensor on pin D10.'
  },
  {
    name: '1.3-inch SH1106 OLED Display (128×64)',
    does: 'Shows CHITTI’s animated eyes, clock, weather icon, water bottle animation, and short text messages.',
    why: 'High-contrast black-and-white pixels look sharp on a desk and dim gently when CHITTI goes to sleep.',
    connects: 'Shares the 3.3V power rail, ground (GND), and two I2C wires (SDA on D4, SCL on D5).'
  },
  {
    name: 'MPU6050 Motion Sensor',
    does: 'Detects when CHITTI is tilted, picked up, nudged, or shaken.',
    why: 'Lets CHITTI react naturally—leaning its eyes when tilted, looking surprised when nudged, or getting dizzy when shaken.',
    connects: 'Shares the same 3.3V power, GND, and I2C bus (D4 and D5) at address 0x68.'
  },
  {
    name: 'Capacitive Touch Sensor',
    does: 'Detects finger taps and long petting holds without needing a physical mechanical button.',
    why: 'Supports 1–5 tap shortcuts (clock, weather, water log) and gentle petting holds for happy heart eyes.',
    connects: 'Powered by 3.3V and GND, with its signal pin wired to digital pin D10.'
  },
  {
    name: 'Optional Battery & Charger (Disabled in Current Config)',
    does: 'Measures battery percentage and detects when a USB charger is plugged in.',
    why: 'Prepared in firmware for future portable battery builds without changing pin numbers later.',
    connects: 'Optional resistor divider to pin D9 and charger status pin to D7 (currently turned off in firmware).'
  }
];

export default function ProjectOverview() {
  const { healthInfo } = useChitti();
  const isSupabaseActive = healthInfo?.storageType === 'supabase';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold tracking-wide text-white sm:text-xl">
          Project Overview
        </h2>
        <p className="mt-1 text-xs text-slate-400 sm:text-sm">
          A clear guide to what CHITTI AI is, why we built it, and how every part works together.
        </p>
      </div>

      {/* A & B */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Section id="sec-what" icon={Sparkles} title="A. What is CHITTI AI?">
          <p>
            <strong>CHITTI AI</strong> is an interactive emotional desktop companion powered by an{' '}
            <strong>ESP32-S3</strong> microcontroller. It uses animated OLED eyes, touch interactions,
            motion awareness, and software connectivity to provide an engaging companion experience right on your desk.
          </p>
          <p>
            Instead of showing plain numbers like a basic digital clock, CHITTI reacts to you like a tiny friendly robot—blinking, looking around, smiling when petted, getting sleepy late at night, and reminding you to drink water.
          </p>
        </Section>

        <Section id="sec-why" icon={Lightbulb} title="B. Why did we build CHITTI AI?">
          <ul className="list-disc space-y-2 pl-5">
            <li><strong>Ordinary desktop gadgets are not interactive:</strong> Most clocks and desk displays just sit passively and never respond to you.</li>
            <li><strong>More natural interaction with technology:</strong> People enjoy technology that feels responsive, playful, and easy to glance at.</li>
            <li><strong>Helpful reminders and daily assistance:</strong> Simple prompts for water breaks, dates, birthdays, and weather fit naturally into a desk routine.</li>
            <li><strong>Approachable embedded hardware:</strong> CHITTI turns microcontroller sensors and code into an expressive companion anyone can understand.</li>
          </ul>
        </Section>
      </div>

      {/* C. Objectives */}
      <Section id="sec-obj" icon={Target} title="C. Project Objectives">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <CheckCircle2 className="h-4 w-4" /> Completed in Software &amp; Firmware
            </div>
            <ul className="list-disc space-y-1.5 pl-4 text-xs sm:text-sm">
              <li>11 animated emotional eye expressions with smooth transitions.</li>
              <li>Interactive touch taps, petting holds, and motion shake/tilt responses.</li>
              <li>Custom multi-line messages on the 128×64 OLED display.</li>
              <li>Automatic internet clock, weather display, and hourly water reminders.</li>
              <li>Web dashboard control center with 2026–2027 calendar &amp; reminders.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-[#8b9dff]/25 bg-[#8b9dff]/5 p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#b9c5ff]">
              <Clock className="h-4 w-4" /> Planned for Upcoming Stages
            </div>
            <ul className="list-disc space-y-1.5 pl-4 text-xs sm:text-sm">
              <li>Live ESP32-S3 HTTP polling connection &amp; full hardware-software sync test.</li>
              <li>Gemini AI conversational replies with automatic mood selection.</li>
              <li>Mobile microphone voice input and Bluetooth speaker voice output.</li>
              <li>Live cloud database activation (Supabase adapter prepared, credentials pending).</li>
              <li>Remote hardware reboot and remote firmware setting toggles.</li>
            </ul>
          </div>
        </div>
      </Section>

      {/* D. How does CHITTI AI work? */}
      <Section id="sec-how" icon={Workflow} title="D. How does CHITTI AI work?">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <ol className="space-y-2.5">
            {WORKFLOW_STEPS.map((item) => (
              <li key={item.step} className="flex gap-3 rounded-2xl border border-slate-800/80 bg-[#060a15] p-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#5e72eb]/25 text-xs font-bold text-[#b9c5ff]">
                  {item.step}
                </span>
                <div>
                  <div className="text-xs font-semibold text-white sm:text-sm">{item.title}</div>
                  <p className="mt-0.5 text-xs text-slate-400">{item.detail}</p>
                </div>
              </li>
            ))}
          </ol>

          {/* Visual Architecture Diagram */}
          <div className="rounded-2xl border border-slate-800/80 bg-[#060a15] p-4">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#a8b6ff]">
              System Architecture &amp; Sync Flow
            </div>
            <div className="space-y-1.5">
              {ARCHITECTURE_LAYERS.map((layer, i) => (
                <div key={layer.name}>
                  <div className="rounded-xl border border-[#8b9dff]/25 bg-[#0c142b] p-3">
                    <div className="text-xs font-bold text-white">{layer.name}</div>
                    <div className="mt-0.5 text-[11px] text-slate-300">{layer.role}</div>
                    <div className="mt-1 flex items-center gap-1 text-[11px] text-emerald-300">
                      <ArrowUp className="h-3 w-3 shrink-0" /> {layer.returnArrow}
                    </div>
                  </div>
                  {i < ARCHITECTURE_LAYERS.length - 1 && (
                    <div className="flex items-center justify-center gap-3 py-0.5 text-[10px] text-slate-400">
                      <span className="inline-flex items-center gap-1 text-[#8b9dff]">
                        <ArrowDown className="h-3 w-3" /> Command
                      </span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <ArrowUp className="h-3 w-3" /> Sync / ACK
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </Section>

      {/* E. Hardware Components */}
      <Section id="sec-hw" icon={Cpu} title="E. Hardware Components">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {HARDWARE_ITEMS.map((hw) => (
            <div key={hw.name} className="rounded-2xl border border-slate-800/80 bg-[#060a15] p-4">
              <h4 className="text-sm font-semibold text-white">{hw.name}</h4>
              <dl className="mt-2 space-y-1.5 text-xs">
                <div>
                  <dt className="inline font-semibold text-[#a8b6ff]">What it does: </dt>
                  <dd className="inline text-slate-300">{hw.does}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold text-[#a8b6ff]">Why it is used: </dt>
                  <dd className="inline text-slate-300">{hw.why}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold text-[#a8b6ff]">How it connects: </dt>
                  <dd className="inline text-slate-300">{hw.connects}</dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </Section>

      {/* F. Software and Technology Stack */}
      <Section id="sec-sw" icon={Database} title="F. Software and Technology Stack">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">Web Interface (React + Vite)</h4>
            <p className="mt-1.5 text-xs text-slate-300">
              React builds the interactive buttons, calendar, and live OLED eye preview. Vite bundles the website quickly for mobile and desktop browsers.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">Backend Server (Node.js + Express)</h4>
            <p className="mt-1.5 text-xs text-slate-300">
              Acts as the secure middleman between your browser and the ESP32—checking your passcode, queueing commands, and running the Asia/Kolkata reminder clock.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">Robot Firmware (ESP32 + C++)</h4>
            <p className="mt-1.5 text-xs text-slate-300">
              Runs directly on the ESP32-S3 chip, drawing smooth OLED eyes with U8g2 while keeping Wi-Fi weather checks separated so animations never lag.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-4 sm:col-span-2 lg:col-span-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">Database &amp; Storage</h4>
            <p className="mt-1.5 text-xs text-slate-300">
              {isSupabaseActive ? (
                <>
                  <strong>Currently Active:</strong> Cloud <strong>Supabase PostgreSQL</strong> (Row Level Security enabled, backend service-role access) persists device telemetry, commands, calendar events, reminders, and companion settings across restarts, with JSON fallback (<code className="text-white">server/data/store.json</code>) supported for offline local runs.
                </>
              ) : (
                <>
                  <strong>Active Storage Adapter:</strong>{' '}
                  {healthInfo?.storageType === 'json'
                    ? 'Persistent local JSON file storage (server/data/store.json) with Supabase PostgreSQL cloud adapter available via STORAGE_BACKEND=supabase.'
                    : 'Supports both Supabase PostgreSQL cloud persistence and local JSON fallback (server/data/store.json).'}
                </>
              )}
            </p>
          </div>
        </div>
      </Section>

      {/* G & H */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Section id="sec-apps" icon={Layers} title="G. Real-World Applications">
          <ul className="list-disc space-y-1.5 pl-5">
            <li><strong>Interactive Desktop Companion:</strong> Adds character and responsiveness to a study or work desk.</li>
            <li><strong>Personal Reminder Assistant:</strong> Tracks birthdays, festivals, and custom scheduled messages.</li>
            <li><strong>Daily Hydration Reminders:</strong> Friendly hourly drinking animation and daily glass counter.</li>
            <li><strong>Learning &amp; Educational Demonstrations:</strong> Great showcase for microcontrollers, I2C sensors, and full-stack IoT design.</li>
            <li><strong>Human-Computer Interaction Experiments:</strong> Explores how non-verbal eye animations make hardware feel intuitive.</li>
            <li><strong>Smart Desk Companion:</strong> Combines clock, weather effects, and quick notifications in a compact form factor.</li>
          </ul>
        </Section>

        <Section id="sec-emo" icon={Heart} title="H. Emotional Interaction">
          <p>
            CHITTI communicates using <strong>11 distinct eye expressions</strong>—Neutral, Happy, Sad, Angry, Sleepy, Surprised, Curious, Confused, Excited, Love, and Dizzy—paired with small symbols like floating hearts, question marks, or sleepy &quot;z&quot; letters.
          </p>
          <p>
            Even without a speaker yet, tilted eyelids, bouncy smiles, and gentle blinking give immediate visual feedback when you tap, pet, or send a message. Having a friendly, responsive companion on your desk can make daily routines and reminders more engaging to follow.
          </p>
        </Section>
      </div>

      {/* I. Future Scope */}
      <Section id="sec-future" icon={Rocket} title="I. Future Scope (Planned, Not Yet Implemented)">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { name: 'Gemini AI Conversation', desc: 'Connect the AI Chat page to Google Gemini so CHITTI can answer questions and automatically pick matching eye expressions.' },
            { name: 'Voice Input & Speaker Output', desc: 'Use a mobile microphone for voice questions and play spoken replies through a mobile or Bluetooth speaker.' },
            { name: 'Cloud Database Activation', desc: 'Switch the backend storage flag to Supabase once project keys are configured for cloud sync and backups.' },
            { name: 'Dynamic On-Device Reminders', desc: 'Sync backend calendar events directly into ESP32 flash memory so reminders work even if Wi-Fi temporarily drops.' },
            { name: 'Remote Firmware Controls', desc: 'Add firmware commands for safe remote ESP32 rebooting and toggling idle/weather effects from Settings.' },
            { name: 'Multi-Device Support', desc: 'Manage multiple CHITTI desk companions from one dashboard with individual device profiles.' }
          ].map((item) => (
            <div key={item.name} className="rounded-2xl border border-slate-800/80 bg-[#060a15] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-white">{item.name}</h4>
                <span className="rounded-full border border-[#8b9dff]/30 bg-[#8b9dff]/10 px-2 py-0.5 text-[10px] text-[#b9c5ff]">
                  Planned
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-400">{item.desc}</p>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
