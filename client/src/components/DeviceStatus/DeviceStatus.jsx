import { Activity, Droplets, Server, Wifi, WifiOff, Clock } from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';

export default function DeviceStatus() {
  const { authState, device, deviceOnline, confirmedStatus, backendOnline, pendingCount } = useChitti();

  const lastSeenLabel = device?.lastSeenAt
    ? new Date(device.lastSeenAt).toLocaleTimeString()
    : 'Never';

  const showSkeleton = authState?.checked === false && !backendOnline && !device?.lastSeenAt;

  if (showSkeleton) {
    return (
      <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-4" aria-label="Loading device telemetry">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="chitti-glass rounded-2xl p-3.5">
            <div className="h-3 w-24 animate-pulse rounded bg-slate-800" />
            <div className="mt-2.5 h-5 w-20 animate-pulse rounded bg-slate-800/80" />
            <div className="mt-1.5 h-3 w-28 animate-pulse rounded bg-slate-800/60" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-4">
      <div
        className={`chitti-glass rounded-2xl p-3.5 transition ${
          deviceOnline
            ? 'border-emerald-500/30 hover:border-emerald-400/50'
            : 'hover:border-[#8b9dff]/25'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
          <span>ESP32 Device</span>
          {deviceOnline ? (
            <Wifi className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          ) : (
            <WifiOff className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-white">
          <span
            className={`h-2 w-2 rounded-full ${
              deviceOnline ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
            }`}
            aria-hidden="true"
          />
          <span className={deviceOnline ? 'text-emerald-200' : 'text-slate-200'}>
            {deviceOnline ? 'Online' : 'Offline'}
          </span>
          {deviceOnline && confirmedStatus && (
            <span className="rounded-full border border-emerald-400/25 bg-[#070d1e] px-2 py-0.5 text-[10px] font-medium text-emerald-200">
              {confirmedStatus.sleeping ? 'Sleeping' : confirmedStatus.emotion}
            </span>
          )}
        </div>
        <div className="mt-1 truncate font-mono text-[11px] text-slate-400">{device.deviceId}</div>
      </div>

      <div
        className={`chitti-glass rounded-2xl p-3.5 transition ${
          backendOnline ? 'hover:border-[#8b9dff]/30' : 'border-amber-500/30'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
          <span>Backend API</span>
          <Server className={`h-4 w-4 ${backendOnline ? 'text-[#8b9dff]' : 'text-amber-400'}`} aria-hidden="true" />
        </div>
        <div className={`mt-1.5 text-sm font-semibold ${backendOnline ? 'text-white' : 'text-amber-200'}`}>
          {backendOnline ? 'Connected' : 'Unreachable'}
        </div>
        <div className="mt-1 tabular-nums text-[11px] text-slate-400">{pendingCount} pending cmds</div>
      </div>

      <div className="chitti-glass rounded-2xl p-3.5 transition hover:border-[#8b9dff]/25">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
          <span>Last Heartbeat</span>
          <Clock className="h-4 w-4 text-[#8b9dff]" aria-hidden="true" />
        </div>
        <div className="mt-1.5 tabular-nums text-sm font-semibold text-white">{lastSeenLabel}</div>
        <div className="mt-1 tabular-nums text-[11px] text-slate-400">
          {device?.statusAgeMs !== null && device?.statusAgeMs !== undefined
            ? `${Math.round(device.statusAgeMs / 1000)}s ago`
            : 'No heartbeat yet'}
        </div>
      </div>

      <div className="chitti-glass rounded-2xl p-3.5 transition hover:border-[#8b9dff]/25">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
          <span>Hydration / Uptime</span>
          {deviceOnline && confirmedStatus ? (
            <Droplets className="h-4 w-4 text-sky-400" aria-hidden="true" />
          ) : (
            <Activity className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
        </div>
        <div className="mt-1.5 tabular-nums text-sm font-semibold text-white">
          {deviceOnline && confirmedStatus
            ? `${confirmedStatus.waterCount ?? 0} / ${confirmedStatus.waterGoal ?? 8} glasses`
            : 'N/A (Offline)'}
        </div>
        <div className="mt-1 tabular-nums text-[11px] text-slate-400">
          {deviceOnline && confirmedStatus?.uptimeSec !== undefined
            ? `Up ${confirmedStatus.uptimeSec}s`
            : confirmedStatus
              ? `Last: ${confirmedStatus.waterCount ?? 0}/${confirmedStatus.waterGoal ?? 8} • Offline`
              : 'Awaiting telemetry'}
        </div>
      </div>
    </div>
  );
}
