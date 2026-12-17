import { Play, Info, Layers } from 'lucide-react';
import { ANIMATION_CONTROLS, FIRMWARE_PAGES } from '../../utils/constants';
import { useChitti } from '../../context/ChittiContext';

export default function AnimationControls() {
  const {
    previewState,
    triggerEmotion,
    triggerSleep,
    triggerWake,
    triggerPage
  } = useChitti();

  function handleAnimationClick(item) {
    if (item.commandType === 'EMOTION') {
      triggerEmotion(item.payload.emotion, {
        durationMs: item.payload.durationMs,
        priority: item.payload.priority
      });
    } else if (item.commandType === 'SLEEP') {
      triggerSleep();
    } else if (item.commandType === 'WAKE') {
      triggerWake();
    } else if (item.commandType === 'PAGE') {
      triggerPage(item.payload.page, item.payload);
    }
  }

  return (
    <div className="space-y-5">
      <div className="chitti-glass rounded-3xl p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white sm:text-base">Firmware Animation Controls</h3>
            <p className="text-xs text-slate-400">
              Mapped strictly to supported Stage 1 firmware commands
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#8b9dff]/30 bg-[#8b9dff]/10 px-2.5 py-0.5 text-[11px] text-[#b4c0ff]">
            <Info className="h-3 w-3" />
            Blink &amp; Look run autonomously in FACE mode
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {ANIMATION_CONTROLS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleAnimationClick(item)}
              className="flex items-start justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#070c1a]/80 p-3.5 text-left transition hover:border-[#8b9dff]/40 hover:bg-[#0e1730] active:scale-[0.99]"
            >
              <div>
                <div className="flex items-center gap-2">
                  <Play className="h-3.5 w-3.5 text-[#8b9dff]" />
                  <span className="text-xs font-semibold text-white sm:text-sm">{item.label}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{item.description}</p>
              </div>
              <span className="shrink-0 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                {item.commandType}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Supported OLED Pages */}
      <div className="chitti-glass rounded-3xl p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2">
          <Layers className="h-4 w-4 text-[#8b9dff]" />
          <h3 className="text-sm font-semibold text-white sm:text-base">OLED Display Pages</h3>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {FIRMWARE_PAGES.filter((p) => p.id !== 'CUSTOM_TEXT').map((pg) => {
            const active = previewState.page === pg.id;
            return (
              <button
                key={pg.id}
                type="button"
                onClick={() => triggerPage(pg.id, { durationMs: pg.durationMs || 8000, wakeIfSleeping: true })}
                className={`rounded-2xl border p-3 text-left transition ${
                  active
                    ? 'chitti-glow-ring border-[#8b9dff]/60 bg-[#141f42]/90'
                    : 'border-slate-800/90 bg-[#070c1a]/75 hover:border-[#8b9dff]/35'
                }`}
              >
                <div className="text-xs font-semibold text-white">{pg.label}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{pg.description}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
