import { Activity, Cpu, HardDrive, Server, Wifi } from 'lucide-react';
import { useChitti } from '../context/ChittiContext';

function Row({ label, value }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-800/70 py-2 text-xs last:border-b-0">
      <span className="text-slate-400">{label}</span>
      <span className="font-mono font-medium text-white">{value}</span>
    </div>
  );
}

export default function DeviceMonitor() {
  const {
    device,
    deviceOnline,
    confirmedStatus,
    backendOnline,
    healthInfo,
    recentCommands,
    capabilities
  } = useChitti();

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-white sm:text-xl">Device &amp; Backend Monitor</h2>
        <p className="text-xs text-slate-400">
          Real telemetry reported by hardware &amp; backend — unavailable values are never fabricated
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* ESP32 Hardware Status */}
        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#8b9dff]" />
            <h3 className="text-sm font-semibold text-white">ESP32-S3 Telemetry</h3>
          </div>
          <Row label="Device ID" value={device.deviceId} />
          <Row label="Connection Status" value={deviceOnline ? 'ONLINE' : 'OFFLINE'} />
          <Row label="Last Heartbeat" value={device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Never'} />
          <Row
            label="Heartbeat Age"
            value={device.statusAgeMs !== null && device.statusAgeMs !== undefined ? `${Math.round(device.statusAgeMs / 1000)}s` : 'N/A'}
          />
          <Row label="Heartbeat Count" value={device.heartbeatCount ?? 0} />
          <Row label="Current Emotion" value={deviceOnline && confirmedStatus ? confirmedStatus.emotion : 'N/A (Offline)'} />
          <Row label="Current Page" value={deviceOnline && confirmedStatus ? confirmedStatus.page : 'N/A (Offline)'} />
          <Row
            label="Sleep State"
            value={deviceOnline && confirmedStatus ? (confirmedStatus.sleeping ? 'Sleeping' : 'Awake') : 'N/A (Offline)'}
          />
          <Row
            label="Device Uptime"
            value={deviceOnline && confirmedStatus?.uptimeSec !== undefined ? `${confirmedStatus.uptimeSec}s` : 'N/A (Offline)'}
          />
          <Row
            label="Firmware Version"
            value={confirmedStatus?.firmwareVersion || 'N/A'}
          />
          <Row
            label="Touch / MPU6050"
            value={
              deviceOnline && confirmedStatus
                ? `${confirmedStatus.touchActive ? 'Touched' : 'Idle'} • MPU ${confirmedStatus.mpuOK ? 'OK' : 'N/A'}`
                : 'N/A (Offline)'
            }
          />
          <Row
            label="Motion (Tilt / Shake)"
            value={
              deviceOnline && confirmedStatus?.mpuOK &&
              (confirmedStatus?.tilt !== undefined || confirmedStatus?.shakeEnergy !== undefined)
                ? `${confirmedStatus?.tilt ?? 'N/A'} / ${confirmedStatus?.shakeEnergy ?? 'N/A'}`
                : 'N/A'
            }
          />
          <Row label="Reboot Capability" value={capabilities.rebootSupported ? 'Supported' : 'Requires Firmware Update'} />
        </section>

        {/* Wi-Fi, Memory & Backend */}
        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <Wifi className="h-4 w-4 text-[#8b9dff]" />
            <h3 className="text-sm font-semibold text-white">Network, Memory &amp; Backend</h3>
          </div>
          <Row
            label="Device Wi-Fi"
            value={deviceOnline && confirmedStatus ? (confirmedStatus.wifiConnected ? 'Connected' : 'Disconnected') : 'Disconnected (Offline)'}
          />
          <Row
            label="Wi-Fi RSSI"
            value={deviceOnline && confirmedStatus?.wifiConnected && confirmedStatus?.wifiRssi !== undefined ? `${confirmedStatus.wifiRssi} dBm` : 'N/A'}
          />
          <Row
            label="Free / Min Heap"
            value={
              deviceOnline && confirmedStatus?.freeHeap !== undefined
                ? `${confirmedStatus.freeHeap} / ${confirmedStatus.minFreeHeap ?? '?'} B`
                : 'N/A'
            }
          />
          <Row
            label="Task Stack Min Free (wx / loop)"
            value={
              deviceOnline && confirmedStatus?.weatherStackMinFree !== undefined
                ? `${confirmedStatus.weatherStackMinFree} / ${confirmedStatus.loopStackMinFree ?? '?'} B`
                : 'N/A'
            }
          />
          <Row label="Backend Status" value={backendOnline ? 'Healthy' : 'Unreachable'} />
          <Row label="Storage Engine" value={healthInfo?.storageType || 'N/A'} />
          <Row
            label="Polling Interval"
            value={healthInfo?.pollingIntervalMs ? `${healthInfo.pollingIntervalMs} ms` : 'N/A'}
          />
          <Row
            label="Offline Threshold"
            value={healthInfo?.offlineThresholdMs ? `${healthInfo.offlineThresholdMs} ms` : 'N/A'}
          />
          <Row
            label="Firmware HTTP Sync"
            value={capabilities.httpPollingEnabledInFirmware ? 'Active' : 'Pending Stage 3+ Firmware'}
          />
        </section>
      </div>

      {/* Command Queue Log */}
      <section className="chitti-glass rounded-3xl p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#8b9dff]" />
            <h3 className="text-sm font-semibold text-white">Command Delivery &amp; Acknowledgement Log</h3>
          </div>
          <span className="inline-flex items-center gap-1 text-xs text-slate-400">
            <Server className="h-3.5 w-3.5" />
            {recentCommands.length} recent
          </span>
        </div>

        {recentCommands.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-4 text-center text-xs text-slate-400">
            No commands recorded in storage yet.
          </div>
        ) : (
          <>
            {/* Mobile Stacked Cards */}
            <div className="space-y-2 md:hidden">
              {recentCommands.map((c) => (
                <div key={c.id} className="rounded-2xl border border-slate-800 bg-[#060a15] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{c.type}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      c.status === 'ACKNOWLEDGED'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : c.status === 'DELIVERED'
                          ? 'bg-[#8b9dff]/15 text-[#b8c4ff]'
                          : 'bg-amber-500/15 text-amber-300'
                    }`}>
                      {c.status}
                    </span>
                  </div>
                  <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
                    {JSON.stringify(c.payload)}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Attempts: {c.deliveryCount ?? 0}</span>
                    <span>{new Date(c.createdAt).toLocaleTimeString()}</span>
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
                  {recentCommands.map((c) => (
                    <tr key={c.id} className="text-slate-200">
                      <td className="py-2 pr-3 font-semibold text-white">{c.type}</td>
                      <td className="max-w-xs truncate py-2 pr-3 font-mono text-[11px] text-slate-400">
                        {JSON.stringify(c.payload)}
                      </td>
                      <td className="py-2 pr-3">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          c.status === 'ACKNOWLEDGED'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : c.status === 'DELIVERED'
                              ? 'bg-[#8b9dff]/15 text-[#b8c4ff]'
                              : 'bg-amber-500/15 text-amber-300'
                        }`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-mono">{c.deliveryCount ?? 0}</td>
                      <td className="py-2 text-slate-400">{new Date(c.createdAt).toLocaleTimeString()}</td>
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
