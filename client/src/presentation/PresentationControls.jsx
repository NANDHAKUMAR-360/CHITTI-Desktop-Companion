import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function PresentationControls({
  currentIndex,
  totalSlides,
  onPrev,
  onNext
}) {
  const isFirst = currentIndex === 0;
  const isLast = currentIndex === totalSlides - 1;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="hidden items-center gap-1.5 text-[11px] text-slate-400 md:flex">
        <span className="rounded border border-slate-700/80 bg-slate-900/75 px-1.5 py-0.5 font-mono text-slate-300">←</span>
        <span className="rounded border border-slate-700/80 bg-slate-900/75 px-1.5 py-0.5 font-mono text-slate-300">→</span>
        <span className="rounded border border-slate-700/80 bg-slate-900/75 px-1.5 py-0.5 font-mono text-slate-300">Space</span>
        <span>Navigate</span>
        <span className="mx-1 text-slate-600">•</span>
        <span className="rounded border border-slate-700/80 bg-slate-900/75 px-1.5 py-0.5 font-mono text-slate-300">F</span>
        <span>Fullscreen</span>
        <span className="mx-1 text-slate-600">•</span>
        <span className="rounded border border-slate-700/80 bg-slate-900/75 px-1.5 py-0.5 font-mono text-slate-300">Esc</span>
        <span>Exit</span>
      </div>

      <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
        <button
          type="button"
          onClick={onPrev}
          disabled={isFirst}
          aria-label="Previous slide"
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#0b1224]/90 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-[#8b9dff]/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 sm:text-sm"
        >
          <ChevronLeft className="h-4 w-4" />
          Previous
        </button>

        <span className="font-mono text-xs font-semibold text-[#a8b6ff] sm:hidden">
          {String(currentIndex + 1).padStart(2, '0')} / {String(totalSlides).padStart(2, '0')}
        </span>

        <button
          type="button"
          onClick={onNext}
          disabled={isLast}
          aria-label="Next slide"
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#5e72eb] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#6f82f5] disabled:cursor-not-allowed disabled:opacity-40 sm:text-sm"
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
