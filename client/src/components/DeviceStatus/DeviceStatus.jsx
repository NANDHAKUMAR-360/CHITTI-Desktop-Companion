import { Activity, Droplets, Server, Wifi, WifiOff, Clock } from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';

export default function DeviceStatus() {
  const { device, deviceOnline, confirmedStatus, backendOnline, pendingCount } = useChitti();

  const lastSeenLabel = device?.lastSeenAt
    ? new Date(device.lastSeenAt).toLocaleTimeString()
    : 'Never';

  return (
    <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 sm:grid-cols-2 lg:grid-cols-4">
      <div className="chitti-glass rounded-2xl p-3.5 transition hover:border-[#8b9dff]/25">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>ESP32 Device</span>
          {deviceOnline ? <Wifi className="h-4 w-4 text-emerald-400" /> : <WifiOff className="h-4 w-4 text-slate-500" />}
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-white">
          <span>{deviceOnline ? 'Online' : 'Offline'}</span>
          {deviceOnline && confirmedStatus && (
            <span className="rounded-full border border-slate-700 bg-[#070d1e] px-2 py-0.5 text-[10px] font-medium text-slate-300">
              {confirmedStatus.sleeping ? 'Sleeping' : confirmedStatus.emotion}
            </span>
          )}
        </div>
        <div className="mt-0.5 truncate text-[11px] text-slate-400">{device.deviceId}</div>
      </div>

      <div className="chitti-glass rounded-2xl p-3.5 transition hover:border-[#8b9dff]/25">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Backend API</span>
          <Server className={`h-4 w-4 ${backendOnline ? 'text-[#8b9dff]' : 'text-amber-400'}`} />
        </div>
        <div className="mt-1.5 text-sm font-semibold text-white">
          {backendOnline ? 'Connected' : 'Unreachable'}
        </div>
        <div className="mt-0.5 text-[11px] text-slate-400">{pendingCount} pending cmds</div>
      </div>

      <div className="chitti-glass rounded-2xl p-3.5 transition hover:border-[#8b9dff]/25">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Last Heartbeat</span>
          <Clock className="h-4 w-4 text-[#8b9dff]" />
        </div>
        <div className="mt-1.5 text-sm font-semibold text-white">{lastSeenLabel}</div>
        <div className="mt-0.5 text-[11px] text-slate-400">
          {device?.statusAgeMs !== null && device?.statusAgeMs !== undefined
            ? `${Math.round(device.statusAgeMs / 1000)}s ago`
            : 'No heartbeat yet'}
        </div>
      </div>

      <div className="chitti-glass rounded-2xl p-3.5 transition hover:border-[#8b9dff]/25">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Hydration / Uptime</span>
          {deviceOnline && confirmedStatus ? <Droplets className="h-4 w-4 text-sky-400" /> : <Activity className="h-4 w-4 text-slate-500" />}
        </div>
        <div className="mt-1.5 text-sm font-semibold text-white">
          {deviceOnline && confirmedStatus
            ? `${confirmedStatus.waterCount ?? 0} / ${confirmedStatus.waterGoal ?? 8} glasses`
            : 'N/A (Offline)'}
        </div>
        <div className="mt-0.5 text-[11px] text-slate-400">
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
