import { Lock, ShieldCheck, Sliders } from 'lucide-react';
import { useChitti } from '../context/ChittiContext';

function ToggleRow({ title, description, state, onToggle, badge }) {
  const isAvailable = state === 'ON' || state === 'OFF';
  const isOn = state === 'ON';

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/85 bg-[#060a15] p-3.5 transition hover:border-slate-700/90">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-white sm:text-sm">{title}</span>
          {badge && (
            <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300">
              {badge}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">{description}</p>
      </div>

      {isAvailable ? (
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-label={title}
          onClick={onToggle}
          className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
            isOn
              ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-[#8b9dff]/40 hover:text-slate-200'
          }`}
        >
          <span
            aria-hidden="true"
            className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
              isOn ? 'bg-emerald-500/75' : 'bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
                isOn ? 'translate-x-3.5' : 'translate-x-0.5'
              }`}
            />
          </span>
          <span>{isOn ? 'ON' : 'OFF'}</span>
        </button>
      ) : (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-300">
          <Lock className="h-3 w-3" aria-hidden="true" />
          <span>{state}</span>
        </span>
      )}
    </div>
  );
}

export default function Settings() {
  const {
    introEnabled,
    setIntroEnabled,
    autoPlayIntro,
    setAutoPlayIntro,
    soundEnabled,
    setSoundEnabled,
    autoPollEnabled,
    setAutoPollEnabled,
    moodSyncEnabled,
    setMoodSyncEnabled,
    replayIntro
  } = useChitti();

  const firmwareToggles = [
    {
      title: 'Physical ESP32 Startup Animation',
      desc: 'Controlled locally on boot by bootAnimation(). Requires NET_CMD_SET_CONFIG.'
    },
    {
      title: 'Automatic Idle Animation (idleQuirk)',
      desc: 'Runs autonomously on ESP32 after 5s idle. Requires NET_CMD_SET_CONFIG.'
    },
    {
      title: 'Automatic Emotional Reactions (Touch / MPU6050)',
      desc: 'Local touch & shake reactions run autonomously. Requires NET_CMD_SET_CONFIG.'
    },
    {
      title: 'Night Grumpy & Sleep Behavior',
      desc: 'Compile-time NIGHT_GRUMPY & SLEEP_AFTER_MS. Requires remote config command.'
    },
    {
      title: 'Hourly Clock Auto-Display',
      desc: 'Autonomous :00 scheduler trigger. Can only be viewed on demand via PAGE: CLOCK.'
    },
    {
      title: 'Weather Background FX (WEATHER_FX)',
      desc: 'Compile-time macro in chitti_ai.ino. Requires remote config command.'
    },
    {
      title: 'Custom Recurring Reminders',
      desc: 'Scheduled for Stage 4 backend + NVS sync.'
    }
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-white sm:text-xl">Settings &amp; Feature Controls</h2>
        <p className="text-xs text-slate-400">
          Website UI preferences are live and persisted locally; remote firmware settings clearly report required updates
        </p>
      </div>

      {/* Website-Only Settings */}
      <section className="chitti-glass space-y-3 rounded-3xl p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#8b9dff]" />
            <h3 className="text-sm font-semibold text-white">Website Dashboard Settings</h3>
          </div>
          <button
            type="button"
            onClick={replayIntro}
            className="text-xs font-medium text-[#8b9dff] hover:text-white"
          >
            Replay Intro Now
          </button>
        </div>

        <ToggleRow
          title="Website Startup Intro Animation"
          description="Show animated CHITTI intro sequence when opening the dashboard"
          badge="Website UI"
          state={introEnabled ? 'ON' : 'OFF'}
          onToggle={() => setIntroEnabled(!introEnabled)}
        />
        <ToggleRow
          title="Auto-Play Intro on Every Visit"
          description="Automatically launch the boot sequence on page load when intro is enabled"
          badge="Website UI"
          state={autoPlayIntro ? 'ON' : 'OFF'}
          onToggle={() => setAutoPlayIntro(!autoPlayIntro)}
        />
        <ToggleRow
          title="Dashboard UI Sound Feedback"
          description="Subtle Web Audio confirmation tones on commands and acknowledgements"
          badge="Website Audio"
          state={soundEnabled ? 'ON' : 'OFF'}
          onToggle={() => setSoundEnabled(!soundEnabled)}
        />
        <ToggleRow
          title="Mood Sync (AI Chat → ESP32 OLED)"
          description="Automatically mirror conversational emotions from AI Chat onto CHITTI's OLED eyes when awake"
          badge="AI Companion"
          state={moodSyncEnabled ? 'ON' : 'OFF'}
          onToggle={() => setMoodSyncEnabled(!moodSyncEnabled)}
        />
        <ToggleRow
          title="Auto-Poll Backend Telemetry (2s)"
          description="Continuously synchronize device status and command acknowledgements"
          badge="Sync"
          state={autoPollEnabled ? 'ON' : 'OFF'}
          onToggle={() => setAutoPollEnabled(!autoPollEnabled)}
        />
      </section>

      {/* Firmware Settings (Unavailable without firmware update) */}
      <section className="chitti-glass space-y-3 rounded-3xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-amber-300" />
          <div>
            <h3 className="text-sm font-semibold text-white">Hardware Compile-Time Toggles</h3>
            <p className="text-xs text-slate-400">
              Controlled directly inside ESP32-S3 firmware and reported here for transparency
            </p>
          </div>
        </div>

        {firmwareToggles.map((item) => (
          <ToggleRow
            key={item.title}
            title={item.title}
            description={item.desc}
            badge="ESP32 Firmware"
            state="UNAVAILABLE"
            onToggle={() => {}}
          />
        ))}
      </section>

      {/* Security Documentation */}
      <section className="chitti-glass rounded-3xl p-4 sm:p-5">
        <div className="mb-2 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-white">Security Architecture Notes</h3>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-xs text-slate-300">
          <li><code className="text-[#a8b6ff]">DEVICE_TOKEN</code> stays exclusively on the Node.js backend and ESP32 — never included in React code or <code className="text-[#a8b6ff]">VITE_*</code> env variables.</li>
          <li>Dashboard command routes require an <code className="text-[#a8b6ff]">HttpOnly</code> HMAC-SHA256 session cookie / Bearer session token obtained via <code className="text-[#a8b6ff]">POST /api/auth/login</code>.</li>
          <li>For production deployment outside localhost/LAN, terminate TLS (HTTPS) via Nginx/Caddy/Cloudflare so session cookies (<code className="text-white">Secure</code> flag) and passcodes are encrypted in transit.</li>
        </ul>
      </section>
    </div>
  );
}
