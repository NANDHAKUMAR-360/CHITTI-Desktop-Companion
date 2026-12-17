import { ChevronLeft, ChevronRight, LayoutGrid, Maximize2, Minimize2, StickyNote, X } from 'lucide-react';
import PresentationProgress from './PresentationProgress';
import PresentationControls from './PresentationControls';
import SpeakerNotes from './SpeakerNotes';

const AMBIENT_STARS = [
  { top: '12%', left: '8%', delay: '0s' },
  { top: '24%', left: '88%', delay: '1.1s' },
  { top: '72%', left: '12%', delay: '2.2s' },
  { top: '80%', left: '84%', delay: '0.7s' },
  { top: '46%', left: '94%', delay: '1.8s' },
  { top: '14%', left: '54%', delay: '2.8s' }
];

export default function PresentationLayout({
  stageRef,
  slides,
  currentIndex,
  isFullscreen,
  showNotes,
  showThumbnails,
  onSelectSlide,
  onPrev,
  onNext,
  onToggleFullscreen,
  onToggleNotes,
  onToggleThumbnails,
  onExitPresentation,
  onTouchStart,
  onTouchEnd,
  children
}) {
  const currentSlide = slides[currentIndex];
  const isFirst = currentIndex === 0;
  const isLast = currentIndex === slides.length - 1;

  return (
    <div
      ref={stageRef}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      className="relative flex min-h-dvh w-full flex-col justify-between overflow-x-hidden bg-[#030610] text-[#eef2ff]"
    >
      {/* Ambient Backdrop Lighting & Subtle Stars */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="pres-ambient absolute -left-24 top-8 h-[28rem] w-[28rem] rounded-full bg-[#5e72eb]/14 blur-3xl" />
        <div className="pres-ambient absolute -right-24 bottom-8 h-[28rem] w-[28rem] rounded-full bg-[#8b9dff]/10 blur-3xl [animation-delay:2.5s]" />
        {AMBIENT_STARS.map((st, idx) => (
          <span
            key={idx}
            className="pres-star absolute h-1 w-1 rounded-full bg-[#b8c4ff]"
            style={{ top: st.top, left: st.left, animationDelay: st.delay }}
          />
        ))}
      </div>

      {/* Subtle Floating Top Bar */}
      <header
        className={`relative z-20 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 transition-opacity duration-300 sm:px-6 ${
          isFullscreen ? 'opacity-80 hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
        }`}
      >
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#8b9dff]/20 bg-[#060b19]/80 px-3 py-1.5 backdrop-blur-md">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#8b9dff]/35 bg-[#121c3b]">
            <div className="flex gap-1">
              <span className="h-2 w-1 rounded-sm bg-[#b8c4ff]" />
              <span className="h-2 w-1 rounded-sm bg-[#b8c4ff]" />
            </div>
          </div>
          <div className="leading-tight">
            <div className="text-xs font-bold tracking-wider text-white">CHITTI</div>
            <div className="text-[10px] text-[#9aaaff]">
              The Desktop Companion with AI • {currentSlide.shortTitle}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#8b9dff]/20 bg-[#060b19]/80 p-1.5 backdrop-blur-md">
          <span
            aria-label={`Slide ${currentIndex + 1} of ${slides.length}`}
            className="hidden rounded-xl bg-[#0e1730] px-2.5 py-1 font-mono text-xs font-semibold text-[#b9c5ff] sm:inline-flex"
          >
            {String(currentIndex + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')}
          </span>

          <button
            type="button"
            onClick={onToggleThumbnails}
            aria-label="Toggle slide thumbnails"
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition ${
              showThumbnails
                ? 'bg-[#1a2954] text-white'
                : 'text-slate-300 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 text-[#8b9dff]" />
            <span className="hidden md:inline">Slides</span>
          </button>

          <button
            type="button"
            onClick={onToggleNotes}
            aria-label="Toggle speaker notes"
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition ${
              showNotes
                ? 'bg-[#1a2954] text-white'
                : 'text-slate-300 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <StickyNote className="h-3.5 w-3.5 text-[#8b9dff]" />
            <span className="hidden md:inline">Notes</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-900 hover:text-white"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5 text-[#8b9dff]" /> : <Maximize2 className="h-3.5 w-3.5 text-[#8b9dff]" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>

          <button
            type="button"
            onClick={onExitPresentation}
            aria-label="Exit presentation"
            className="inline-flex items-center gap-1 rounded-xl bg-rose-500/15 px-2.5 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
          >
            <X className="h-3.5 w-3.5" />
            <span>Exit</span>
          </button>
        </div>
      </header>

      {/* Subtle Edge Floating Slide Arrows (Desktop/Projector) */}
      <button
        type="button"
        onClick={onPrev}
        disabled={isFirst}
        aria-label="Previous slide edge control"
        className="fixed left-3 top-1/2 z-20 hidden -translate-y-1/2 rounded-full border border-[#8b9dff]/20 bg-[#070d1f]/65 p-2.5 text-slate-300 backdrop-blur-md transition hover:border-[#8b9dff]/60 hover:text-white disabled:pointer-events-none disabled:opacity-0 xl:flex"
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <button
        type="button"
        onClick={onNext}
        disabled={isLast}
        aria-label="Next slide edge control"
        className="fixed right-3 top-1/2 z-20 hidden -translate-y-1/2 rounded-full border border-[#8b9dff]/20 bg-[#070d1f]/65 p-2.5 text-slate-300 backdrop-blur-md transition hover:border-[#8b9dff]/60 hover:text-white disabled:pointer-events-none disabled:opacity-0 xl:flex"
      >
        <ChevronRight className="h-5 w-5" />
      </button>

      {/* Main 16:9 Adaptive Presentation Stage */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-3 py-2 sm:px-6 lg:px-12">
        <div className="pres-stage-canvas flex min-w-0 flex-col justify-center">
          <div key={currentSlide.id} className="pres-slide-enter w-full min-w-0">
            {children}
          </div>
        </div>
      </main>

      {/* Speaker Notes Drawer */}
      <SpeakerNotes slide={currentSlide} open={showNotes} onClose={onToggleNotes} />

      {/* Sleek Floating Footer Progress + Controls */}
      <footer
        className={`relative z-20 px-4 pb-3 pt-1.5 transition-opacity duration-300 sm:px-6 ${
          isFullscreen ? 'opacity-80 hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
        }`}
      >
        <div className="mx-auto max-w-6xl space-y-2">
          <PresentationProgress
            slides={slides}
            currentIndex={currentIndex}
            onSelectSlide={onSelectSlide}
            showThumbnails={showThumbnails}
          />
          <PresentationControls
            currentIndex={currentIndex}
            totalSlides={slides.length}
            onPrev={onPrev}
            onNext={onNext}
          />
        </div>
      </footer>
    </div>
  );
}
