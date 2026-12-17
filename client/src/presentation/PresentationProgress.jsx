export default function PresentationProgress({
  slides,
  currentIndex,
  onSelectSlide,
  showThumbnails
}) {
  const pct = ((currentIndex + 1) / slides.length) * 100;

  return (
    <div className="space-y-2">
      {showThumbnails && (
        <div
          aria-label="Slide thumbnails"
          className="flex gap-2 overflow-x-auto rounded-2xl border border-[#8b9dff]/20 bg-[#060b18]/95 p-2 backdrop-blur-md"
        >
          {slides.map((s, idx) => {
            const active = idx === currentIndex;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSlide(idx)}
                className={`min-w-[116px] shrink-0 rounded-xl border px-3 py-1.5 text-left transition ${
                  active
                    ? 'border-[#8b9dff] bg-[#16234a] text-white shadow-[0_0_16px_rgba(139,157,255,0.25)]'
                    : 'border-slate-800 bg-[#090f21] text-slate-400 hover:border-[#8b9dff]/40 hover:text-white'
                }`}
              >
                <div className="font-mono text-[10px] text-[#8b9dff]">
                  {String(idx + 1).padStart(2, '0')}
                </div>
                <div className="truncate text-xs font-semibold">{s.shortTitle}</div>
              </button>
            );
          })}
        </div>
      )}

      {/* Sleek Floating Progress Indicator */}
      <div className="flex items-center gap-2">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-900/90">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#5e72eb] via-[#8b9dff] to-[#b8c4ff] transition-all duration-500 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="hidden items-center gap-1 sm:flex">
          {slides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Jump to slide ${idx + 1}: ${s.shortTitle}`}
              onClick={() => onSelectSlide(idx)}
              className={`h-1.5 rounded-full transition-all ${
                idx === currentIndex ? 'w-4 bg-[#a8b6ff]' : 'w-1.5 bg-slate-700 hover:bg-slate-500'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
