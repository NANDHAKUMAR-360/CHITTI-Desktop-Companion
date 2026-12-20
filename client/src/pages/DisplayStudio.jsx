import { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Eraser,
  History,
  Moon,
  Send,
  Sparkles,
  Sun,
  Type
} from 'lucide-react';
import OLEDPreview from '../components/OLEDPreview/OLEDPreview';
import EmotionSelector from '../components/EmotionSelector/EmotionSelector';
import AnimationControls from '../components/AnimationControls/AnimationControls';
import MasterControls from '../components/MasterControls/MasterControls';
import { useChitti } from '../context/ChittiContext';
import { TEXT_ALIGN_OPTIONS, TEXT_SIZE_OPTIONS } from '../utils/constants';
import { wrapOledLines } from '../utils/oledRenderer';

export default function DisplayStudio() {
  const {
    previewState,
    setPreviewState,
    sendDisplayText,
    triggerPage,
    triggerWake,
    triggerSleep,
    textHistory,
    displayTextAlign,
    setDisplayTextAlign,
    displayTextSize,
    setDisplayTextSize,
    introEnabled,
    setIntroEnabled,
    autoPlayIntro,
    setAutoPlayIntro,
    replayIntro,
    skipIntro
  } = useChitti();

  const [title, setTitle] = useState('CHITTI');
  const [text, setText] = useState('Hello! I am CHITTI.');
  const [durationMs, setDurationMs] = useState(6000);

  const sizeMeta = TEXT_SIZE_OPTIONS.find((s) => s.id === displayTextSize) || TEXT_SIZE_OPTIONS[1];
  const maxLines = title.trim() ? sizeMeta.maxLinesTitle : sizeMeta.maxLinesNoTitle;
  const { lines: wrappedLines, truncated: willTruncate } = wrapOledLines(text, maxLines, sizeMeta.maxChars, {
    textSize: displayTextSize,
    hasTitle: Boolean(title.trim()),
    applyEllipsis: true
  });

  function handleSendText(e) {
    e.preventDefault();
    if (!text.trim()) return;
    sendDisplayText({
      title: title.trim(),
      text: text.trim(),
      durationMs,
      align: displayTextAlign,
      textSize: displayTextSize
    });
  }

  function handleLocalTextPreview(nextTitle, nextText, nextAlign = displayTextAlign, nextSize = displayTextSize) {
    setTitle(nextTitle);
    setText(nextText);
    setPreviewState((prev) => ({
      ...prev,
      page: 'CUSTOM_TEXT',
      sleeping: false,
      customTitle: nextTitle,
      customText: nextText,
      customAlign: nextAlign,
      customSize: nextSize
    }));
  }

  function handleSelectAlign(nextAlign) {
    setDisplayTextAlign(nextAlign);
    handleLocalTextPreview(title, text, nextAlign, displayTextSize);
  }

  function handleSelectSize(nextSize) {
    setDisplayTextSize(nextSize);
    handleLocalTextPreview(title, text, displayTextAlign, nextSize);
  }

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-wide text-white sm:text-xl">
            CHITTI DISPLAY STUDIO
          </h2>
          <p className="text-xs text-slate-400">
            Synchronized 128×64 OLED preview, 11 emotions, supported animations, and custom text studio
          </p>
        </div>
      </div>

      {/* Prominent Live OLED Preview */}
      <OLEDPreview />

      {/* A. Emotion Controls */}
      <EmotionSelector />

      {/* B. Animation Controls */}
      <AnimationControls />

      {/* C. Display Text Control */}
      <section className="chitti-glass rounded-3xl p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Type className="h-4 w-4 text-[#8b9dff]" />
            <div>
              <h3 className="text-sm font-semibold text-white sm:text-base">Custom OLED Text Studio</h3>
              <p className="text-xs text-slate-400">
                Customize alignment, font size, header, and wrapped message for CHITTI&apos;s 128×64 display
              </p>
            </div>
          </div>
          <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-300">
            {text.length} / 127 chars
          </span>
        </div>

        <form onSubmit={handleSendText} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                <label htmlFor="oled-title">Header Title (optional)</label>
                <span>{title.length}/23</span>
              </div>
              <input
                id="oled-title"
                type="text"
                maxLength={23}
                value={title}
                onChange={(e) => handleLocalTextPreview(e.target.value, text)}
                placeholder="Leave blank for 5 body lines"
                className="w-full rounded-2xl border border-slate-800 bg-[#060a15] px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#8b9dff] focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                <label htmlFor="oled-body">Multiline OLED Body</label>
                <span>{wrappedLines.length}/{maxLines} lines</span>
              </div>
              <textarea
                id="oled-body"
                rows={4}
                maxLength={127}
                value={text}
                onChange={(e) => handleLocalTextPreview(title, e.target.value)}
                placeholder="Type message for CHITTI OLED..."
                className="w-full rounded-2xl border border-slate-800 bg-[#060a15] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-[#8b9dff] focus:outline-none"
              />
              {willTruncate && (
                <p className="mt-1 text-[11px] text-amber-300">
                  Firmware truncates text beyond {maxLines} OLED lines with &quot;...&quot;.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-[11px] font-medium text-slate-400">Text Alignment</div>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-[#060a15] p-1">
                  {TEXT_ALIGN_OPTIONS.map((opt) => {
                    const active = displayTextAlign === opt.id;
                    const Icon = opt.id === 'CENTER' ? AlignCenter : opt.id === 'RIGHT' ? AlignRight : AlignLeft;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSelectAlign(opt.id)}
                        className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                          active
                            ? 'bg-[#5e72eb] text-white shadow'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[11px] font-medium text-slate-400">Font Size &amp; Zoom</div>
                <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-800 bg-[#060a15] p-1">
                  {TEXT_SIZE_OPTIONS.map((opt) => {
                    const active = displayTextSize === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSelectSize(opt.id)}
                        className={`rounded-lg px-1.5 py-1.5 text-[10px] font-medium transition sm:text-[11px] ${
                          active
                            ? 'bg-[#5e72eb] text-white shadow'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {opt.label.replace(' / Max', '')}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={durationMs}
                onChange={(e) => setDurationMs(Number(e.target.value))}
                className="rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-xs text-[#a8b6ff] focus:outline-none"
              >
                <option value={4000}>Show 4s</option>
                <option value={6000}>Show 6s</option>
                <option value={10000}>Show 10s</option>
                <option value={20000}>Show 20s</option>
              </select>

              <button
                type="submit"
                disabled={!text.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#5e72eb] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#6f82f5] disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                Send to OLED
              </button>

              <button
                type="button"
                onClick={() => triggerPage('FACE', { wakeIfSleeping: true })}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#080e1f] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-[#8b9dff]/45"
              >
                <Eraser className="h-3.5 w-3.5" />
                Clear Display
              </button>
            </div>
          </div>

          {/* Line wrap inspection + recent text history */}
          <div className="space-y-3">
            <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-3.5">
              <div className="mb-2 flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
                <span>Firmware Line-Wrap ({sizeMeta.label} • {displayTextAlign})</span>
                <span className="text-[10px] text-slate-500">max {sizeMeta.maxChars} chars/line</span>
              </div>
              <div className="space-y-1 font-mono text-xs text-[#dbe4ff]">
                {title.trim() && (
                  <div className="border-b border-slate-800 pb-1 text-center font-bold text-[#a8b6ff]">
                    {title.trim()}
                  </div>
                )}
                {wrappedLines.length === 0 ? (
                  <div className="text-slate-600">(Empty message)</div>
                ) : (
                  wrappedLines.map((line, i) => (
                    <div
                      key={`${i}-${line}`}
                      className={`truncate ${
                        displayTextAlign === 'CENTER'
                          ? 'text-center'
                          : displayTextAlign === 'RIGHT'
                            ? 'text-right'
                            : 'text-left'
                      }`}
                    >
                      <span className="mr-2 text-slate-600">{i + 1}:</span>
                      {line}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                <History className="h-3.5 w-3.5 text-[#8b9dff]" />
                Recent Text History
              </div>
              {textHistory.length === 0 ? (
                <div className="text-xs text-slate-500">No text sent yet.</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {textHistory.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.align) setDisplayTextAlign(item.align);
                        if (item.textSize) setDisplayTextSize(item.textSize);
                        handleLocalTextPreview(item.title, item.text, item.align || displayTextAlign, item.textSize || displayTextSize);
                      }}
                      className="max-w-full truncate rounded-xl border border-slate-800 bg-[#0c1326] px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-[#8b9dff]/40 hover:text-white"
                    >
                      {item.text}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </form>
      </section>

      {/* D & E. Startup Controls + Sleep/Wake */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#8b9dff]" />
            <h3 className="text-sm font-semibold text-white">Startup &amp; Intro Controls</h3>
          </div>
          <p className="mb-3 text-xs text-slate-400">
            Website intro animation is independent from the ESP32 physical <code className="text-[#a8b6ff]">bootAnimation()</code>.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={replayIntro}
              className="rounded-xl bg-[#5e72eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#6f82f5]"
            >
              Replay Website Intro
            </button>
            <button
              type="button"
              onClick={skipIntro}
              className="rounded-xl border border-slate-700 bg-[#070c1a] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-[#8b9dff]/40"
            >
              Skip / Close Intro
            </button>
            <button
              type="button"
              aria-pressed={introEnabled}
              onClick={() => setIntroEnabled(!introEnabled)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                introEnabled
                  ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
                  : 'border-slate-700 bg-[#070c1a] text-slate-400 hover:border-slate-600 hover:text-slate-200'
              }`}
            >
              Website Intro: {introEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              aria-pressed={autoPlayIntro}
              onClick={() => setAutoPlayIntro(!autoPlayIntro)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                autoPlayIntro
                  ? 'border-[#8b9dff]/45 bg-[#8b9dff]/15 text-[#b9c5ff]'
                  : 'border-slate-700 bg-[#070c1a] text-slate-400 hover:border-slate-600 hover:text-slate-200'
              }`}
            >
              Auto-Play on Visit: {autoPlayIntro ? 'ON' : 'OFF'}
            </button>
          </div>
          <div className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/8 px-3 py-2 text-[11px] text-amber-200/90">
            Physical ESP32 boot replay is unavailable remotely (requires <code className="text-white">NET_CMD_BOOT_REPLAY</code> firmware support).
          </div>
        </section>

        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Sleep &amp; Wake Control</h3>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              previewState.sleeping
                ? 'border border-[#8b9dff]/35 bg-[#8b9dff]/12 text-[#b9c5ff]'
                : 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            }`}>
              {previewState.sleeping ? 'SLEEPING' : 'AWAKE'}
            </span>
          </div>
          <p className="mb-4 text-xs text-slate-400">
            Synchronizes with firmware <code className="text-[#a8b6ff]">goToSleep()</code> and <code className="text-[#a8b6ff]">wakeSoft()</code>.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              aria-pressed={!previewState.sleeping}
              onClick={triggerWake}
              className={`flex items-center justify-center gap-2 rounded-2xl border py-3 text-xs font-semibold transition active:scale-[0.99] ${
                !previewState.sleeping
                  ? 'chitti-glow-ring border-[#8b9dff]/60 bg-[#141f42] text-white'
                  : 'border-slate-800 bg-[#070c1a] text-slate-300 hover:border-[#8b9dff]/40 hover:text-white'
              }`}
            >
              <Sun className="h-4 w-4 text-amber-300" aria-hidden="true" />
              Wake CHITTI
            </button>
            <button
              type="button"
              aria-pressed={previewState.sleeping}
              onClick={triggerSleep}
              className={`flex items-center justify-center gap-2 rounded-2xl border py-3 text-xs font-semibold transition active:scale-[0.99] ${
                previewState.sleeping
                  ? 'chitti-glow-ring border-[#8b9dff]/60 bg-[#141f42] text-white'
                  : 'border-slate-800 bg-[#070c1a] text-slate-300 hover:border-[#8b9dff]/40 hover:text-white'
              }`}
            >
              <Moon className="h-4 w-4 text-[#8b9dff]" aria-hidden="true" />
              Enter Sleep
            </button>
          </div>
        </section>
      </div>

      {/* Master Control Panel */}
      <MasterControls />
    </div>
  );
}
