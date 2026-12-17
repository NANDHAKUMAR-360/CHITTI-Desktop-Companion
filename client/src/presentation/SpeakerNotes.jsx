import { StickyNote, X } from 'lucide-react';

export default function SpeakerNotes({ slide, open, onClose }) {
  if (!open || !slide) return null;

  return (
    <aside
      aria-label="Presenter speaker notes"
      className="fixed bottom-20 right-4 z-40 w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[#8b9dff]/35 bg-[#070d1f]/95 p-4 shadow-2xl backdrop-blur-xl sm:bottom-24 sm:right-6"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#a8b6ff]">
          <StickyNote className="h-4 w-4" />
          <span>Presenter Notes • Slide {String(slide.id).padStart(2, '0')}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close speaker notes"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-200 sm:text-sm">
        {slide.notes.map((note, idx) => (
          <li key={idx}>{note}</li>
        ))}
      </ul>
    </aside>
  );
}
