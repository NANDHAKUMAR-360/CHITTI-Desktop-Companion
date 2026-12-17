import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CloudSun,
  Clock,
  Droplets,
  Moon,
  Send,
  Sun,
  Sparkles,
  CheckCircle2
} from 'lucide-react';
import OLEDPreview from '../components/OLEDPreview/OLEDPreview';
import DeviceStatus from '../components/DeviceStatus/DeviceStatus';
import EmotionSelector from '../components/EmotionSelector/EmotionSelector';
import { useChitti } from '../context/ChittiContext';

export default function Home() {
  const {
    device,
    deviceOnline,
    confirmedStatus,
    recentCommands,
    triggerWake,
    triggerSleep,
    triggerWaterLog,
    triggerPage,
    sendDisplayText,
    replayIntro
  } = useChitti();

  const [quickText, setQuickText] = useState('');
  const [clockText, setClockText] = useState(() => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

  useEffect(() => {
    const id = setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(id);
  }, []);

  function handleQuickSend(e) {
    e.preventDefault();
    if (!quickText.trim()) return;
    sendDisplayText({ title: 'CHITTI', text: quickText.trim(), durationMs: 6000 });
    setQuickText('');
  }

  return (
    <div className="space-y-5">
      {/* OLED-First Hero */}
      <OLEDPreview />

      {/* Live Status Strip */}
      <DeviceStatus />

      {/* Quick Actions + Quick Text + Environment */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="chitti-glass rounded-3xl p-4 sm:p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Quick Companion Controls</h3>
            <Link
              to="/studio"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#8b9dff] hover:text-[#b8c4ff]"
            >
              Open Display Studio <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <button
              type="button"
              onClick={triggerWake}
              className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-[#080e20] px-3 py-2.5 text-xs font-semibold text-white transition hover:border-[#8b9dff]/45"
            >
              <Sun className="h-4 w-4 text-amber-300" /> Wake
            </button>
            <button
              type="button"
              onClick={triggerSleep}
              className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-[#080e20] px-3 py-2.5 text-xs font-semibold text-white transition hover:border-[#8b9dff]/45"
            >
              <Moon className="h-4 w-4 text-[#8b9dff]" /> Sleep
            </button>
            <button
              type="button"
              onClick={triggerWaterLog}
              className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-[#080e20] px-3 py-2.5 text-xs font-semibold text-white transition hover:border-[#8b9dff]/45"
            >
              <Droplets className="h-4 w-4 text-sky-400" /> Water +1
            </button>
            <button
              type="button"
              onClick={() => triggerPage('CLOCK', { durationMs: 8000, wakeIfSleeping: true })}
              className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-[#080e20] px-3 py-2.5 text-xs font-semibold text-white transition hover:border-[#8b9dff]/45"
            >
              <Clock className="h-4 w-4 text-[#a8b6ff]" /> Show Clock
            </button>
          </div>

          <form onSubmit={handleQuickSend} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              maxLength={127}
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder="Send quick message to OLED (max 127 chars)..."
              className="flex-1 rounded-2xl border border-slate-800 bg-[#060a15] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-[#8b9dff] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!quickText.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#5e72eb] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#6f82f5] disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              Send OLED Text
            </button>
          </form>
        </div>

        {/* Time & Weather Telemetry */}
        <div className="chitti-glass flex flex-col justify-between rounded-3xl p-4 sm:p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Local Time &amp; Weather</span>
              <button
                type="button"
                onClick={replayIntro}
                className="inline-flex items-center gap-1 text-[11px] text-[#8b9dff] hover:text-white"
              >
                <Sparkles className="h-3 w-3" /> Intro
              </button>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <div className="text-2xl font-bold tracking-tight text-white">{clockText}</div>
              <span className="text-[11px] text-slate-400">{new Date().toLocaleDateString()}</span>
            </div>
          </div>

          <div className="mt-4 rounded-2xl border border-slate-800/90 bg-[#060a15] p-3">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <CloudSun className="h-4 w-4 text-[#8b9dff]" />
              <span>ESP32 Weather Sensor / API</span>
            </div>
            {deviceOnline && confirmedStatus?.weatherOK ? (
              <div className="mt-1.5 flex items-baseline justify-between">
                <span className="text-lg font-semibold text-white">
                  {Math.round(confirmedStatus.wxTemp)}°C
                </span>
                <span className="text-xs text-slate-400">
                  Humidity {confirmedStatus.wxHumidity ?? '--'}%
                </span>
              </div>
            ) : (
              <div className="mt-1.5 text-xs text-slate-400">
                Unavailable until ESP32-S3 syncs weather
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Quick Emotion Picker */}
      <EmotionSelector compact />

      {/* Recent Activity */}
      <section className="chitti-glass rounded-3xl p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Recent Command Activity</h3>
            <p className="text-xs text-slate-400">
              Tracked queue history for {device.deviceId}
            </p>
          </div>
          <Link to="/monitor" className="text-xs font-medium text-[#8b9dff] hover:text-white">
            Full Monitor
          </Link>
        </div>

        {recentCommands.length === 0 ? (
          <div className="rounded-2xl border border-slate-800/80 bg-[#060a15] p-4 text-center text-xs text-slate-400">
            No backend commands dispatched yet. Select an emotion or send OLED text above.
          </div>
        ) : (
          <div className="space-y-2">
            {recentCommands.slice(0, 5).map((cmd) => (
              <div
                key={cmd.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800/80 bg-[#060a15] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    className={`h-3.5 w-3.5 ${
                      cmd.status === 'ACKNOWLEDGED'
                        ? 'text-emerald-400'
                        : cmd.status === 'DELIVERED'
                          ? 'text-[#8b9dff]'
                          : 'text-amber-300'
                    }`}
                  />
                  <span className="font-semibold text-white">{cmd.type}</span>
                  <span className="text-slate-400">
                    {cmd.payload?.emotion || cmd.payload?.text || cmd.payload?.page || ''}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                    {cmd.status}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {new Date(cmd.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
