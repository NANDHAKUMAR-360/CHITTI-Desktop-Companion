import { useMemo, useState } from 'react';
import { Activity, Cpu, RefreshCw, Server, Wifi } from 'lucide-react';
import { useChitti } from '../context/ChittiContext';
import { classifyWmoCode } from '../utils/weather';

function Row({ label, value, tone = 'default' }) {
  const valueTone =
    tone === 'online'
      ? 'text-emerald-300'
      : tone === 'muted'
        ? 'text-slate-500'
        : tone === 'warn'
          ? 'text-amber-300'
          : 'text-white';

  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-800/70 py-2.5 text-xs last:border-b-0">
      <span className="text-slate-400">{label}</span>
      <span className={`text-right font-mono font-medium tabular-nums ${valueTone}`}>{value}</span>
    </div>
  );
}

const STATUS_FILTERS = ['ALL', 'ACKNOWLEDGED', 'DELIVERED', 'PENDING'];

export default function DeviceMonitor() {
  const {
    device,
    deviceOnline,
    connectivityState,
    oledState,
    lastKnownOledState,
    freshnessState,
    confirmedStatus,
    backendOnline,
    healthInfo,
    recentCommands,
    capabilities,
    refreshConnection,
    notify
  } = useChitti();

  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filteredCommands = useMemo(() => {
    if (statusFilter === 'ALL') return recentCommands;
    return recentCommands.filter((c) => c.status === statusFilter);
  }, [recentCommands, statusFilter]);

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const res = await refreshConnection({ full: true });
      if (res?.error || !res?.backendOnline) {
        notify('error', 'Monitor Refresh Failed', res?.error?.message || 'Unable to reach backend.');
      }
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-wide text-white sm:text-xl">
            Device &amp; Backend Monitor
          </h2>
          <p className="text-xs text-slate-400">
            Real telemetry reported by hardware &amp; backend — unavailable values are never fabricated
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#080e20] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-[#8b9dff]/45 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#8b9dff] ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{refreshing ? 'Refreshing...' : 'Refresh Telemetry'}</span>
        </button>
      </div>

      {/* Live Telemetry Overview Strip */}
      <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-4">
        <div className={`chitti-glass rounded-2xl p-3.5 ${connectivityState === 'ONLINE' ? 'border-emerald-500/30' : ''}`}>
          <div className="text-[11px] font-medium text-slate-400">Network Connectivity</div>
          <div className={`mt-1 text-sm font-semibold ${connectivityState === 'ONLINE' ? 'text-emerald-200' : 'text-slate-200'}`}>
            {connectivityState}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-400">
            OLED: {oledState === 'UNKNOWN' && freshnessState === 'STALE' && lastKnownOledState !== 'UNKNOWN'
              ? `${lastKnownOledState} (Stale)`
              : oledState}
          </div>
        </div>
        <div className="chitti-glass rounded-2xl p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Wi-Fi Signal</div>
          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-white">
            {deviceOnline && confirmedStatus?.wifiConnected && confirmedStatus?.wifiRssi !== undefined
              ? `${confirmedStatus.wifiRssi} dBm`
              : 'N/A'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {deviceOnline && confirmedStatus?.wifiConnected ? 'Connected' : 'Disconnected'}
          </div>
        </div>
        <div className="chitti-glass rounded-2xl p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Free Heap Memory</div>
          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-white">
            {deviceOnline && confirmedStatus?.freeHeap !== undefined ? `${confirmedStatus.freeHeap} B` : 'N/A'}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-400">
            {deviceOnline && confirmedStatus?.minFreeHeap !== undefined
              ? `Min: ${confirmedStatus.minFreeHeap} B`
              : 'Awaiting telemetry'}
          </div>
        </div>
        <div className="chitti-glass rounded-2xl p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Recent Commands</div>
          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-white">
            {recentCommands.length} tracked
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {backendOnline ? `${healthInfo?.storageType || 'Backend'} ready` : 'Backend offline'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* ESP32 Hardware Status */}
        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#8b9dff]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-white">ESP32-S3 Telemetry</h3>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                deviceOnline
                  ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${deviceOnline ? 'bg-emerald-400' : 'bg-slate-500'}`} />
              {deviceOnline ? 'ONLINE' : 'OFFLINE'}
            </span>
          </div>
          <Row label="Device ID" value={device.deviceId} />
          <Row
            label="Connection Status"
            value={connectivityState}
            tone={connectivityState === 'ONLINE' ? 'online' : (connectivityState === 'UNKNOWN' ? 'warn' : 'muted')}
          />
          <Row
            label="Data Freshness"
            value={freshnessState}
            tone={freshnessState === 'CURRENT' ? 'online' : (freshnessState === 'STALE' ? 'warn' : 'muted')}
          />
          <Row
            label="Last Heartbeat"
            value={device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Never'}
            tone={device.lastSeenAt ? 'default' : 'muted'}
          />
          <Row
            label="Heartbeat Age"
            value={device.statusAgeMs !== null && device.statusAgeMs !== undefined ? `${Math.round(device.statusAgeMs / 1000)}s` : 'N/A'}
            tone={device.statusAgeMs !== null && device.statusAgeMs !== undefined ? 'default' : 'muted'}
          />
          <Row label="Heartbeat Count" value={device.heartbeatCount ?? 0} />
          <Row
            label="Current Emotion"
            value={deviceOnline && confirmedStatus ? confirmedStatus.emotion : 'N/A (Offline)'}
            tone={deviceOnline && confirmedStatus ? 'default' : 'muted'}
          />
          <Row
            label="Current Page"
            value={deviceOnline && confirmedStatus ? confirmedStatus.page : 'N/A (Offline)'}
            tone={deviceOnline && confirmedStatus ? 'default' : 'muted'}
          />
          <Row
            label="Physical OLED State"
            value={
              oledState === 'UNKNOWN' && freshnessState === 'STALE' && lastKnownOledState !== 'UNKNOWN'
                ? `Unknown (Last: ${lastKnownOledState} • Stale)`
                : oledState
            }
            tone={oledState === 'UNKNOWN' ? (freshnessState === 'STALE' ? 'warn' : 'muted') : 'default'}
          />
          <Row
            label="Device Uptime"
            value={deviceOnline && confirmedStatus?.uptimeSec !== undefined ? `${confirmedStatus.uptimeSec}s` : 'N/A (Offline)'}
            tone={deviceOnline && confirmedStatus?.uptimeSec !== undefined ? 'default' : 'muted'}
          />
          <Row
            label="Firmware Version"
            value={confirmedStatus?.firmwareVersion || 'N/A'}
            tone={confirmedStatus?.firmwareVersion ? 'default' : 'muted'}
          />
          <Row
            label="Touch / MPU6050"
            value={
              deviceOnline && confirmedStatus
                ? `${confirmedStatus.touchActive ? 'Touched' : 'Idle'} • MPU ${confirmedStatus.mpuOK ? 'OK' : 'N/A'}`
                : 'N/A (Offline)'
            }
            tone={deviceOnline && confirmedStatus ? 'default' : 'muted'}
          />
          <Row
            label="Motion (Tilt / Shake)"
            value={
              deviceOnline && confirmedStatus?.mpuOK &&
              (confirmedStatus?.tilt !== undefined || confirmedStatus?.shakeEnergy !== undefined)
                ? `${confirmedStatus?.tilt ?? 'N/A'} / ${confirmedStatus?.shakeEnergy ?? 'N/A'}`
                : 'N/A'
            }
            tone={deviceOnline && confirmedStatus?.mpuOK ? 'default' : 'muted'}
          />
          <Row
            label="Weather Telemetry"
            value={
              !deviceOnline || !confirmedStatus
                ? 'N/A (Offline)'
                : confirmedStatus.weatherOK
                  ? `${classifyWmoCode(confirmedStatus.wxCode).condition} (WMO ${confirmedStatus.wxCode ?? '?'}) • ${Math.round(confirmedStatus.wxTemp)}°C • ${confirmedStatus.wxHumidity ?? '--'}%`
                  : 'Unavailable'
            }
            tone={deviceOnline && confirmedStatus?.weatherOK ? 'online' : 'muted'}
          />
          <Row
            label="Reboot Capability"
            value={capabilities.rebootSupported ? 'Supported' : 'Requires Firmware Update'}
            tone={capabilities.rebootSupported ? 'online' : 'warn'}
          />
        </section>

        {/* Wi-Fi, Memory & Backend */}
        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wifi className="h-4 w-4 text-[#8b9dff]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-white">Network, Memory &amp; Backend</h3>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                backendOnline
                  ? 'border-[#8b9dff]/35 bg-[#8b9dff]/12 text-[#b8c4ff]'
                  : 'border-amber-500/35 bg-amber-500/12 text-amber-300'
              }`}
            >
              {backendOnline ? 'API Healthy' : 'API Unreachable'}
            </span>
          </div>
          <Row
            label="Device Wi-Fi"
            value={deviceOnline && confirmedStatus ? (confirmedStatus.wifiConnected ? 'Connected' : 'Disconnected') : 'Disconnected (Offline)'}
            tone={deviceOnline && confirmedStatus?.wifiConnected ? 'online' : 'muted'}
          />
          <Row
            label="Wi-Fi RSSI"
            value={deviceOnline && confirmedStatus?.wifiConnected && confirmedStatus?.wifiRssi !== undefined ? `${confirmedStatus.wifiRssi} dBm` : 'N/A'}
            tone={deviceOnline && confirmedStatus?.wifiConnected && confirmedStatus?.wifiRssi !== undefined ? 'default' : 'muted'}
          />
          <Row
            label="Free / Min Heap"
            value={
              deviceOnline && confirmedStatus?.freeHeap !== undefined
                ? `${confirmedStatus.freeHeap} / ${confirmedStatus.minFreeHeap ?? '?'} B`
                : 'N/A'
            }
            tone={deviceOnline && confirmedStatus?.freeHeap !== undefined ? 'default' : 'muted'}
          />
          <Row
            label="Task Stack Min Free (wx / loop)"
            value={
              deviceOnline && confirmedStatus?.weatherStackMinFree !== undefined
                ? `${confirmedStatus.weatherStackMinFree} / ${confirmedStatus.loopStackMinFree ?? '?'} B`
                : 'N/A'
            }
            tone={deviceOnline && confirmedStatus?.weatherStackMinFree !== undefined ? 'default' : 'muted'}
          />
          <Row
            label="Backend Status"
            value={backendOnline ? 'Healthy' : 'Unreachable'}
            tone={backendOnline ? 'online' : 'warn'}
          />
          <Row label="Storage Engine" value={healthInfo?.storageType || 'N/A'} tone={healthInfo?.storageType ? 'default' : 'muted'} />
          <Row
            label="Polling Interval"
            value={healthInfo?.pollingIntervalMs ? `${healthInfo.pollingIntervalMs} ms` : 'N/A'}
            tone={healthInfo?.pollingIntervalMs ? 'default' : 'muted'}
          />
          <Row
            label="Offline Threshold"
            value={healthInfo?.offlineThresholdMs ? `${healthInfo.offlineThresholdMs} ms` : 'N/A'}
            tone={healthInfo?.offlineThresholdMs ? 'default' : 'muted'}
          />
          <Row
            label="Firmware HTTP Sync"
            value={capabilities.httpPollingEnabledInFirmware ? 'Active' : 'Pending Stage 3+ Firmware'}
            tone={capabilities.httpPollingEnabledInFirmware ? 'online' : 'warn'}
          />
        </section>
      </div>

      {/* Command Queue Log */}
      <section className="chitti-glass rounded-3xl p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#8b9dff]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-white">Command Delivery &amp; Acknowledgement Log</h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-xl border px-2.5 py-1 text-[10px] font-semibold transition ${
                  statusFilter === st
                    ? 'border-[#8b9dff]/55 bg-[#141f42] text-white'
                    : 'border-slate-800 bg-[#060a15] text-slate-400 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
            <span className="ml-1 inline-flex items-center gap-1 text-xs text-slate-400">
              <Server className="h-3.5 w-3.5" aria-hidden="true" />
              {filteredCommands.length}
            </span>
          </div>
        </div>

        {filteredCommands.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-6 text-center text-xs text-slate-400">
            {recentCommands.length === 0
              ? 'No commands recorded in storage yet.'
              : `No ${statusFilter.toLowerCase()} commands in the recent history window.`}
          </div>
        ) : (
          <>
            {/* Mobile Stacked Cards */}
            <div className="space-y-2 md:hidden">
              {filteredCommands.map((c) => (
                <div key={c.id} className="rounded-2xl border border-slate-800 bg-[#060a15] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{c.type}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                      c.status === 'ACKNOWLEDGED'
                        ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                        : c.status === 'DELIVERED'
                          ? 'border-[#8b9dff]/35 bg-[#8b9dff]/15 text-[#b8c4ff]'
                          : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                    }`}>
                      {c.status}
                    </span>
                  </div>
                  <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
                    {JSON.stringify(c.payload)}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Attempts: {c.deliveryCount ?? 0}</span>
                    <span className="tabular-nums">{new Date(c.createdAt).toLocaleTimeString()}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Payload</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Attempts</th>
                    <th className="py-2">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredCommands.map((c) => (
                    <tr key={c.id} className="text-slate-200 transition hover:bg-[#080e20]/60">
                      <td className="py-2.5 pr-3 font-semibold text-white">{c.type}</td>
                      <td className="max-w-xs truncate py-2.5 pr-3 font-mono text-[11px] text-slate-400">
                        {JSON.stringify(c.payload)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          c.status === 'ACKNOWLEDGED'
                            ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                            : c.status === 'DELIVERED'
                              ? 'border-[#8b9dff]/35 bg-[#8b9dff]/15 text-[#b8c4ff]'
                              : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                        }`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{c.deliveryCount ?? 0}</td>
                      <td className="py-2.5 tabular-nums text-slate-400">{new Date(c.createdAt).toLocaleTimeString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
