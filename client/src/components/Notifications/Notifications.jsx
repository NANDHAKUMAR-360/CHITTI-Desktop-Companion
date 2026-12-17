import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';

export default function Notifications() {
  const { notifications, dismissNotification } = useChitti();
  if (notifications.length === 0) return null;

  return (
    <div className="fixed bottom-20 right-4 z-40 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 lg:bottom-4">
      {notifications.map((n) => (
        <div
          key={n.id}
          className="chitti-glass flex items-start gap-3 rounded-2xl p-3.5 shadow-xl"
        >
          {n.type === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          ) : n.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#8b9dff]" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white">{n.title}</div>
            <div className="mt-0.5 text-[11px] text-slate-300">{n.message}</div>
          </div>
          <button
            type="button"
            onClick={() => dismissNotification(n.id)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
