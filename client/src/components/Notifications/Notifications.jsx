import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';

export default function Notifications() {
  const { notifications, dismissNotification } = useChitti();
  if (notifications.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Dashboard notifications"
      className="pointer-events-none fixed bottom-20 right-3 z-40 flex w-[calc(100%-1.5rem)] max-w-sm flex-col gap-2 sm:right-4 lg:bottom-4"
    >
      {notifications.map((n) => (
        <div
          key={n.id}
          className={`chitti-glass animate-chitti-fade-up pointer-events-auto flex items-start gap-3 rounded-2xl p-3.5 shadow-2xl ${
            n.type === 'error'
              ? 'border-rose-500/35'
              : n.type === 'success'
                ? 'border-emerald-500/30'
                : 'border-[#8b9dff]/30'
          }`}
        >
          {n.type === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          ) : n.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#8b9dff]" aria-hidden="true" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white">{n.title}</div>
            <div className="mt-0.5 text-[11px] leading-relaxed text-slate-300">{n.message}</div>
          </div>
          <button
            type="button"
            onClick={() => dismissNotification(n.id)}
            aria-label={`Dismiss ${n.title}`}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
