import { useEffect, useState } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  Moon,
  Sun,
  RefreshCw,
  Sparkles,
  Eraser,
  Bot,
  AlertTriangle,
  X
} from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';

export default function MasterControls() {
  const {
    capabilities,
    deviceOnline,
    previewState,
    triggerWake,
    triggerSleep,
    triggerEmotion,
    triggerPage,
    replayIntro
  } = useChitti();

  const [showRebootModal, setShowRebootModal] = useState(false);

  useEffect(() => {
    if (!showRebootModal) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') setShowRebootModal(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showRebootModal]);

  const controls = [
    {
      id: 'start',
      label: 'Start',
      sub: 'Wake & greet (HAPPY)',
      icon: Play,
      available: true,
      onClick: () => triggerEmotion('HAPPY', { durationMs: 3000, priority: 2, wakeIfSleeping: true })
    },
    {
      id: 'stop',
      label: 'Stop',
      sub: 'Return to calm NEUTRAL',
      icon: Square,
      available: true,
      onClick: () => triggerEmotion('NEUTRAL', { durationMs: 1200, priority: 4, wakeIfSleeping: true })
    },
    {
      id: 'reboot',
      label: 'Reboot ESP32',
      sub: capabilities.rebootSupported ? 'Restart hardware' : 'Requires Firmware Update',
      icon: RotateCcw,
      available: Boolean(capabilities.rebootSupported),
      onClick: () => setShowRebootModal(true)
    },
    {
      id: 'sleep',
      label: 'Sleep',
      sub: previewState.sleeping ? 'Currently sleeping' : 'Enter sleep mode',
      icon: Moon,
      available: true,
      active: previewState.sleeping,
      onClick: triggerSleep
    },
    {
      id: 'wake',
      label: 'Wake',
      sub: !previewState.sleeping ? 'Currently awake' : 'Exit sleep mode',
      icon: Sun,
      available: true,
      active: !previewState.sleeping,
      onClick: triggerWake
    },
    {
      id: 'reset_emotion',
      label: 'Reset Emotion',
      sub: 'Set NEUTRAL expression',
      icon: RefreshCw,
      available: true,
      onClick: () => triggerEmotion('NEUTRAL', { durationMs: 3000, priority: 4, wakeIfSleeping: true })
    },
    {
      id: 'replay_intro',
      label: 'Replay Intro',
      sub: 'Website startup sequence',
      icon: Sparkles,
      available: true,
      onClick: replayIntro
    },
    {
      id: 'oled_clear',
      label: 'OLED Clear',
      sub: 'Clear custom text page',
      icon: Eraser,
      available: true,
      onClick: () => triggerPage('FACE', { wakeIfSleeping: true })
    },
    {
      id: 'auto_anim',
      label: 'Auto Animation',
      sub: 'Firmware autonomous only',
      icon: Bot,
      available: Boolean(capabilities.autoAnimationToggleSupported),
      onClick: () => {}
    }
  ];

  return (
    <section className="chitti-glass rounded-3xl p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white sm:text-base">Master Control Panel</h3>
          <p className="text-xs text-slate-400">
            Immediate system controls • Hardware capabilities are strictly enforced
          </p>
        </div>
        <span className="rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-1 text-[11px] text-slate-300">
          {deviceOnline ? 'ESP32 Ready' : 'Offline Simulation'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {controls.map((ctrl) => {
          const Icon = ctrl.icon;
          return (
            <button
              key={ctrl.id}
              type="button"
              onClick={ctrl.onClick}
              disabled={!ctrl.available && ctrl.id !== 'reboot'}
              className={`flex flex-col items-start justify-between rounded-2xl border p-3.5 text-left transition ${
                !ctrl.available
                  ? 'border-slate-800/70 bg-[#060a15]/70 opacity-75 hover:border-amber-500/35'
                  : ctrl.active
                    ? 'chitti-glow-ring border-[#8b9dff]/50 bg-[#141f42]/85'
                    : 'border-slate-800/90 bg-[#070c1a]/80 hover:border-[#8b9dff]/40 hover:bg-[#0d1630]'
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <Icon className={`h-4 w-4 ${ctrl.available ? 'text-[#8b9dff]' : 'text-amber-400/80'}`} />
                {!ctrl.available && (
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                    UNAVAILABLE
                  </span>
                )}
              </div>
              <div className="mt-2.5">
                <div className="text-xs font-semibold text-white sm:text-sm">{ctrl.label}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{ctrl.sub}</div>
              </div>
            </button>
          );
        })}
      </div>

      {showRebootModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reboot-modal-title"
          onClick={() => setShowRebootModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="chitti-glass animate-chitti-fade-up w-full max-w-md rounded-3xl p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-amber-500/15 p-2 text-amber-300">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h4 id="reboot-modal-title" className="text-sm font-semibold text-white">ESP32 Reboot Unavailable</h4>
                  <p className="text-xs text-slate-400">Requires Firmware Update (Stage 4+)</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowRebootModal(false)}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 rounded-2xl border border-slate-800 bg-[#060a15] p-3.5 text-xs text-slate-300">
              <p>
                A real hardware reboot must restart the physical Seeed XIAO ESP32-S3 — never just reset the React UI.
              </p>
              <p className="text-slate-400">
                Current frozen Stage 1 firmware (<code className="text-[#a8b6ff]">chitti_ai.ino</code>) does not include <code className="text-[#a8b6ff]">NET_CMD_REBOOT</code> or the Core 0 HTTP polling client yet.
              </p>
              <p className="text-slate-400">
                Required flow once firmware support is added: Confirm dialog → Queue <code className="text-[#a8b6ff]">REBOOT</code> → Device ACKs &amp; calls <code className="text-[#a8b6ff]">ESP.restart()</code> → Dashboard shows Rebooting/Offline → Fresh heartbeat confirms reconnection.
              </p>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setShowRebootModal(false)}
                className="rounded-xl bg-[#5e72eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6f82f5]"
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
