import { useState } from 'react';
import { EMOTIONS } from '../../utils/constants';
import { useChitti } from '../../context/ChittiContext';

function MiniEyes({ emotion, color }) {
  switch (emotion) {
    case 'HAPPY':
    case 'EXCITED':
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <path d="M10 20 Q18 9 26 20" fill="none" stroke={color} strokeWidth="4.5" strokeLinecap="round" />
          <path d="M38 20 Q46 9 54 20" fill="none" stroke={color} strokeWidth="4.5" strokeLinecap="round" />
        </svg>
      );
    case 'LOVE':
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <path d="M18 25 C12 20 8 15 11 10 C14 7 18 10 18 12 C18 10 22 7 25 10 C28 15 24 20 18 25 Z" fill={color} />
          <path d="M46 25 C40 20 36 15 39 10 C42 7 46 10 46 12 C46 10 50 7 53 10 C56 15 52 20 46 25 Z" fill={color} />
        </svg>
      );
    case 'ANGRY':
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <path d="M10 9 L26 15 L26 24 L10 24 Z" fill={color} />
          <path d="M54 9 L38 15 L38 24 L54 24 Z" fill={color} />
        </svg>
      );
    case 'SAD':
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <path d="M10 15 L26 9 L26 24 L10 24 Z" fill={color} />
          <path d="M54 15 L38 9 L38 24 L54 24 Z" fill={color} />
        </svg>
      );
    case 'SLEEPY':
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <rect x="10" y="16" width="16" height="8" rx="3" fill={color} />
          <rect x="38" y="16" width="16" height="8" rx="3" fill={color} />
        </svg>
      );
    case 'CURIOUS':
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <rect x="11" y="10" width="13" height="14" rx="4" fill={color} />
          <rect x="37" y="5" width="17" height="22" rx="5" fill={color} />
        </svg>
      );
    case 'CONFUSED':
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <path d="M10 9 L26 14 L26 24 L10 24 Z" fill={color} />
          <path d="M54 14 L38 10 L38 24 L54 24 Z" fill={color} />
        </svg>
      );
    case 'SURPRISED':
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <rect x="9" y="5" width="17" height="22" rx="6" fill={color} />
          <circle cx="17.5" cy="16" r="3" fill="#050811" />
          <rect x="38" y="5" width="17" height="22" rx="6" fill={color} />
          <circle cx="46.5" cy="16" r="3" fill="#050811" />
        </svg>
      );
    case 'DIZZY':
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <rect x="10" y="7" width="16" height="18" rx="5" fill={color} />
          <circle cx="20" cy="14" r="3" fill="#050811" />
          <rect x="38" y="7" width="16" height="18" rx="5" fill={color} />
          <circle cx="44" cy="18" r="3" fill="#050811" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 64 32" className="h-7 w-14">
          <rect x="10" y="7" width="16" height="18" rx="5" fill={color} />
          <rect x="38" y="7" width="16" height="18" rx="5" fill={color} />
        </svg>
      );
  }
}

export default function EmotionSelector({ compact = false }) {
  const { previewState, triggerEmotion } = useChitti();
  const [durationMs, setDurationMs] = useState(3500);
  const [priority, setPriority] = useState(2);

  return (
    <div className="chitti-glass rounded-3xl p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white sm:text-base">Emotion Expressions (11)</h3>
          <p className="text-xs text-slate-400">Select an expression to preview and dispatch to CHITTI</p>
        </div>

        {!compact && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#070c1b] px-2.5 py-1.5 text-slate-300">
              <span>Duration</span>
              <select
                value={durationMs}
                onChange={(e) => setDurationMs(Number(e.target.value))}
                className="bg-transparent font-medium text-[#a8b6ff] focus:outline-none"
              >
                <option value={2000} className="bg-[#080d1d]">2.0s</option>
                <option value={3500} className="bg-[#080d1d]">3.5s</option>
                <option value={6000} className="bg-[#080d1d]">6.0s</option>
                <option value={10000} className="bg-[#080d1d]">10s</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#070c1b] px-2.5 py-1.5 text-slate-300">
              <span>Priority</span>
              <select
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
                className="bg-transparent font-medium text-[#a8b6ff] focus:outline-none"
              >
                <option value={1} className="bg-[#080d1d]">Low (1)</option>
                <option value={2} className="bg-[#080d1d]">Mid (2)</option>
                <option value={3} className="bg-[#080d1d]">High (3)</option>
                <option value={4} className="bg-[#080d1d]">Max (4)</option>
              </select>
            </label>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {EMOTIONS.map((emo) => {
          const selected = !previewState.sleeping && previewState.page === 'FACE' && previewState.emotion === emo.id;
          return (
            <button
              key={emo.id}
              type="button"
              aria-pressed={selected}
              onClick={() => triggerEmotion(emo.id, { durationMs: compact ? emo.defaultDuration : durationMs, priority })}
              className={`group flex flex-col items-center rounded-2xl border p-3 text-center transition active:scale-[0.98] ${
                selected
                  ? 'chitti-glow-ring border-[#8b9dff]/60 bg-[#141f42]/90'
                  : 'border-slate-800/90 bg-[#070c1a]/75 hover:border-[#8b9dff]/40 hover:bg-[#0d152d]/90'
              }`}
            >
              <div className="mb-1.5 flex h-9 items-center justify-center rounded-xl border border-slate-800/70 bg-[#02040a] px-2.5 transition group-hover:border-[#8b9dff]/30">
                <MiniEyes emotion={emo.id} color={selected ? '#dbe4ff' : emo.accent} />
              </div>
              <span className="text-xs font-semibold text-white">{emo.label}</span>
              {!compact && <span className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">{emo.tagline}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
