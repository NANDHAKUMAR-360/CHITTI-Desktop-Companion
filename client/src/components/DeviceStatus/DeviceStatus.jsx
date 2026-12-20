import { Activity, Clock, Monitor, Moon, Sun, Wifi, WifiOff } from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';

export default function DeviceStatus() {
  const {
    authState,
    device,
    connectivityState,
    oledState,
    lastKnownOledState,
    freshnessState,
    confirmedStatus,
    hydration,
    backendOnline,
    pendingCount
  } = useChitti();
  const displayWaterCount = hydration?.intake?.waterCount ?? confirmedStatus?.waterCount ?? 0;
  const displayWaterGoal = hydration?.intake?.waterGoal ?? confirmedStatus?.waterGoal ?? 8;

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
      {/* A. Network Connectivity */}
      <div
        className={`chitti-glass rounded-2xl p-3.5 transition ${
          connectivityState === 'ONLINE'
            ? 'border-emerald-500/30 hover:border-emerald-400/50'
            : 'hover:border-[#8b9dff]/25'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
          <span>Device Connectivity</span>
          {connectivityState === 'ONLINE' ? (
            <Wifi className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          ) : (
            <WifiOff className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-white">
          <span
            className={`h-2 w-2 rounded-full ${
              connectivityState === 'ONLINE'
                ? 'bg-emerald-400 animate-pulse'
                : connectivityState === 'OFFLINE'
                  ? 'bg-slate-500'
                  : 'bg-amber-400'
            }`}
            aria-hidden="true"
          />
          <span
            className={
              connectivityState === 'ONLINE'
                ? 'text-emerald-200'
                : connectivityState === 'OFFLINE'
                  ? 'text-slate-200'
                  : 'text-amber-200'
            }
          >
            {connectivityState}
          </span>
        </div>
        <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
          {device.deviceId} • {backendOnline ? 'API Connected' : 'API Unreachable'}
        </div>
      </div>

      {/* B. Physical OLED State */}
      <div
        className={`chitti-glass rounded-2xl p-3.5 transition ${
          oledState === 'SLEEPING'
            ? 'border-indigo-500/30 hover:border-indigo-400/50'
            : oledState === 'AWAKE'
              ? 'border-emerald-500/25 hover:border-emerald-400/45'
              : 'hover:border-[#8b9dff]/25'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
          <span>Physical OLED State</span>
          {oledState === 'SLEEPING' ? (
            <Moon className="h-4 w-4 text-indigo-300" aria-hidden="true" />
          ) : oledState === 'AWAKE' ? (
            <Sun className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          ) : (
            <Monitor className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm font-semibold">
          <span
            className={
              oledState === 'SLEEPING'
                ? 'text-indigo-200'
                : oledState === 'AWAKE'
                  ? 'text-emerald-200'
                  : 'text-amber-200'
            }
          >
            {oledState}
          </span>
          {oledState !== 'UNKNOWN' && confirmedStatus?.page && (
            <span className="rounded-full border border-slate-700/80 bg-[#070d1e] px-2 py-0.5 text-[10px] font-medium text-slate-300">
              {confirmedStatus.page}
            </span>
          )}
        </div>
        <div className="mt-1 truncate text-[11px] text-slate-400">
          {oledState === 'SLEEPING'
            ? 'Screen dimmed • Sleep mode'
            : oledState === 'AWAKE'
              ? `Emotion: ${confirmedStatus?.emotion || 'NEUTRAL'}`
              : (freshnessState === 'STALE' && lastKnownOledState !== 'UNKNOWN'
                  ? `Last reported: ${lastKnownOledState} (Stale)`
                  : 'No current OLED telemetry')}
        </div>
      </div>

      {/* C. Data Freshness */}
      <div className="chitti-glass rounded-2xl p-3.5 transition hover:border-[#8b9dff]/25">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
          <span>Telemetry Freshness</span>
          <Clock
            className={`h-4 w-4 ${
              freshnessState === 'CURRENT'
                ? 'text-[#8b9dff]'
                : freshnessState === 'STALE'
                  ? 'text-amber-400'
                  : 'text-slate-500'
            }`}
            aria-hidden="true"
          />
        </div>
        <div
          className={`mt-1.5 text-sm font-semibold ${
            freshnessState === 'CURRENT'
              ? 'text-white'
              : freshnessState === 'STALE'
                ? 'text-amber-200'
                : 'text-slate-300'
          }`}
        >
          {freshnessState === 'CURRENT' ? 'Current' : (freshnessState === 'STALE' ? 'Stale' : 'Unknown')}
          <span className="ml-1.5 text-xs font-normal tabular-nums text-slate-400">({lastSeenLabel})</span>
        </div>
        <div className="mt-1 tabular-nums text-[11px] text-slate-400">
          {device?.statusAgeMs !== null && device?.statusAgeMs !== undefined
            ? `Heartbeat ${Math.round(device.statusAgeMs / 1000)}s ago`
            : 'No heartbeat yet'}
        </div>
      </div>

      {/* D. Command Queue & Hydration */}
      <div className="chitti-glass rounded-2xl p-3.5 transition hover:border-[#8b9dff]/25">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
          <span>Queue &amp; Hydration</span>
          <Activity
            className={`h-4 w-4 ${connectivityState === 'ONLINE' ? 'text-sky-400' : 'text-slate-500'}`}
            aria-hidden="true"
          />
        </div>
        <div className="mt-1.5 tabular-nums text-sm font-semibold text-white">
          {pendingCount} pending cmds
        </div>
        <div className="mt-1 tabular-nums text-[11px] text-slate-400">
          Water: {displayWaterCount} / {displayWaterGoal} glasses
          {freshnessState !== 'CURRENT' ? ' (Cached)' : ''}
        </div>
      </div>
    </div>
  );
}
