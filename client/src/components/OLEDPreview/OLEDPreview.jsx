import { useEffect, useRef } from 'react';
import { Radio, Sparkles, WifiOff, CheckCircle2, Clock, AlertTriangle, Moon } from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';
import { EMOTIONS, FIRMWARE_PAGES } from '../../utils/constants';
import {
  BLINK_LIDS,
  OLED_H,
  OLED_W,
  SCALE,
  drawCustomTextFrame,
  drawEyeP,
  drawInfoPageFrame,
  drawParticlesCanvas,
  drawSleepFrame,
  lerpEye,
  spawnParticleForEmotion,
  targetFace
} from '../../utils/oledRenderer';

const FG_COLOR = '#e2e9ff';
const BG_COLOR = '#02040a';

function SyncBadge({ connectivityState, oledState, lastKnownOledState, freshnessState, syncTracker }) {
  const isOnline = connectivityState === 'ONLINE';
  const isSleeping = oledState === 'SLEEPING';

  if (syncTracker.phase === 'pending' || syncTracker.phase === 'sending' || syncTracker.phase === 'delivered') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/40 bg-[#8b9dff]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#b8c4ff]">
        <Clock className="h-3 w-3 animate-spin" />
        {syncTracker.phase === 'delivered' ? 'DELIVERED • WAIT ACK' : 'SYNCING'}
      </span>
    );
  }

  if (syncTracker.phase === 'acknowledged' && isOnline) {
    if (isSleeping) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/45 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200">
          <Moon className="h-3 w-3 text-indigo-300" />
          ACKNOWLEDGED • OLED SLEEPING
        </span>
      );
    }
    if (oledState === 'AWAKE') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
          <CheckCircle2 className="h-3 w-3 text-emerald-300" />
          ACKNOWLEDGED • OLED AWAKE
        </span>
      );
    }
  }

  if (syncTracker.phase === 'offline_queued') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b9dff]/40 bg-[#8b9dff]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#b8c4ff]">
        <Clock className="h-3 w-3" />
        QUEUED • ESP32 OFFLINE
      </span>
    );
  }

  if (syncTracker.phase === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-medium text-rose-300">
        <AlertTriangle className="h-3 w-3" />
        SYNC FAILED
      </span>
    );
  }

  if (isOnline) {
    if (isSleeping) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/45 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200">
          <Moon className="h-3 w-3 text-indigo-300" />
          ONLINE • OLED SLEEPING
        </span>
      );
    }
    if (oledState === 'AWAKE') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          ONLINE • OLED AWAKE
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-600 bg-slate-800/70 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
        <Clock className="h-3 w-3" />
        ONLINE • OLED UNKNOWN
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
      <Sparkles className="h-3 w-3" />
      {freshnessState === 'STALE' && lastKnownOledState !== 'UNKNOWN'
        ? `SIMULATION • LAST ${lastKnownOledState} (STALE)`
        : 'SIMULATION (OLED UNKNOWN)'}
    </span>
  );
}

export default function OLEDPreview({ compact = false }) {
  const {
    device,
    deviceOnline,
    connectivityState,
    oledState,
    lastKnownOledState,
    freshnessState,
    confirmedStatus,
    previewState,
    syncTracker,
    backendOnline
  } = useChitti();

  const canvasRef = useRef(null);
  const stateRef = useRef(previewState);
  const confirmedRef = useRef(confirmedStatus);
  const onlineRef = useRef(deviceOnline);
  stateRef.current = previewState;
  confirmedRef.current = confirmedStatus;
  onlineRef.current = deviceOnline;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');

    const faceNow = targetFace(stateRef.current.emotion || 'NEUTRAL');
    let lookX = 0;
    let lookY = 0;
    let lookTX = 0;
    let lookTY = 0;
    let shiftNow = 0;
    let nextLook = performance.now() + 1400;
    let nextBlink = performance.now() + 2400;
    let blinkStep = -1;
    let lastFrame = performance.now();
    let lastEmo = stateRef.current.emotion;
    let nextSpawn = performance.now() + 250;

    const particles = Array.from({ length: 5 }, () => ({
      x: 0, y: 0, vx: 0, vy: 0, life: 0, type: 'SPARK', on: false
    }));

    let rafId = 0;
    function render(now) {
      if (typeof document !== 'undefined' && document.hidden) {
        lastFrame = now;
        rafId = requestAnimationFrame(render);
        return;
      }
      const dtMs = Math.min(80, Math.max(8, now - lastFrame));
      lastFrame = now;
      const ds = dtMs / 40;

      const curPreview = stateRef.current;
      const emotion = curPreview.sleeping ? 'SLEEPY' : (curPreview.emotion || 'NEUTRAL');
      const page = curPreview.page || 'FACE';

      if (emotion !== lastEmo) {
        lastEmo = emotion;
        for (const p of particles) p.on = false;
        nextSpawn = now + 120;
      }

      if (now >= nextSpawn && (curPreview.sleeping || emotion !== 'NEUTRAL')) {
        spawnParticleForEmotion(particles, curPreview.sleeping ? 'SLEEPY' : emotion);
        nextSpawn = now + (curPreview.sleeping ? 2200 : 850);
      }

      for (const p of particles) {
        if (!p.on) continue;
        p.x += p.vx * ds;
        p.y += p.vy * ds;
        if (p.type === 'HEART' || p.type === 'Z') p.x += Math.sin(p.life * 0.2) * 0.3 * ds;
        p.life -= ds;
        if (p.life <= 0 || p.y < -8 || p.y > 66) p.on = false;
      }

      if (curPreview.sleeping && page === 'FACE') {
        drawSleepFrame(ctx, now, particles, FG_COLOR, BG_COLOR);
      } else if (page === 'CUSTOM_TEXT') {
        drawCustomTextFrame(ctx, curPreview.customTitle, curPreview.customText, FG_COLOR, BG_COLOR, {
          align: curPreview.customAlign,
          textSize: curPreview.customSize
        });
      } else if (page !== 'FACE') {
        drawInfoPageFrame(ctx, page, onlineRef.current ? confirmedRef.current : null, FG_COLOR, BG_COLOR, now);
      } else {
        const tgt = targetFace(emotion);
        const k = 1 - Math.exp(-dtMs / 75);
        lerpEye(faceNow.L, tgt.L, k);
        lerpEye(faceNow.R, tgt.R, k);
        if (tgt.heart !== faceNow.heart) {
          if (blinkStep < 0) blinkStep = 0;
          if (blinkStep >= 2 && blinkStep <= 4) faceNow.heart = tgt.heart;
        }

        if (blinkStep < 0 && now >= nextBlink && emotion !== 'DIZZY') {
          blinkStep = 0;
          nextBlink = now + 2400 + Math.random() * 2800;
        }

        if (now >= nextLook) {
          lookTX = Math.round((Math.random() - 0.5) * 12);
          lookTY = Math.round((Math.random() - 0.5) * 6);
          nextLook = now + 1500 + Math.random() * 2000;
        }

        const kk = 1 - Math.exp(-dtMs / 90);
        lookX += (lookTX - lookX) * kk;
        lookY += (lookTY - lookY) * kk;
        const shTarget = curPreview.caption ? -5 : 0;
        shiftNow += (shTarget - shiftNow) * (1 - Math.exp(-dtMs / 110));

        const breath = emotion === 'DIZZY' ? 0 : Math.sin(now / 1100) * 1.2;
        const giggle = emotion === 'HAPPY' ? Math.sin(now / 60) * 1.3 : 0;
        const bounce = emotion === 'EXCITED' ? Math.sin(now / 110) * 2.5 : 0;
        const jx = emotion === 'ANGRY' ? (Math.random() - 0.5) * 3 : 0;
        const jy = emotion === 'ANGRY' ? (Math.random() - 0.5) * 2 : 0;
        const dizzyX = emotion === 'DIZZY' ? Math.cos(now / 150) * 5 : 0;
        const dizzyY = emotion === 'DIZZY' ? Math.sin(now / 150) * 4 : 0;

        const cx0 = Math.round(38 + lookX + jx + dizzyX);
        const cx1 = Math.round(90 + lookX + jx + dizzyX);
        const cy = Math.round(32 + lookY + shiftNow + breath + giggle + bounce + jy + dizzyY);

        const lid = blinkStep >= 0 ? BLINK_LIDS[blinkStep] : 0;
        if (blinkStep >= 0 && Math.floor(now / 28) !== Math.floor((now - dtMs) / 28)) {
          blinkStep += 1;
          if (blinkStep >= BLINK_LIDS.length) blinkStep = -1;
        }

        ctx.fillStyle = BG_COLOR;
        ctx.fillRect(0, 0, OLED_W * SCALE, OLED_H * SCALE);
        drawParticlesCanvas(ctx, particles, FG_COLOR);

        const hs = 1 + 0.12 * Math.sin(now / 170);
        drawEyeP(ctx, cx0, cy, faceNow.L, true, lid, faceNow.heart, hs, now, FG_COLOR, BG_COLOR);
        drawEyeP(ctx, cx1, cy, faceNow.R, false, lid, faceNow.heart, hs, now, FG_COLOR, BG_COLOR);

        if (curPreview.caption) {
          ctx.fillStyle = FG_COLOR;
          ctx.font = `${9 * SCALE}px monospace`;
          ctx.textAlign = 'center';
          ctx.fillText(curPreview.caption.slice(0, 21), 64 * SCALE, 61 * SCALE);
        }
      }

      rafId = requestAnimationFrame(render);
    }

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <section className="chitti-glass relative overflow-hidden rounded-3xl p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Radio
              className={`h-4 w-4 shrink-0 ${
                connectivityState === 'ONLINE'
                  ? (oledState === 'SLEEPING' ? 'text-indigo-400' : 'text-emerald-400')
                  : 'text-[#8b9dff]'
              }`}
              aria-hidden="true"
            />
            <h2 className="truncate text-sm font-semibold tracking-wide text-white sm:text-base">
              SH1106 128×64 OLED Display Preview
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            {connectivityState === 'ONLINE'
              ? `${device.deviceId} Online • Physical OLED: ${oledState === 'SLEEPING' ? 'Sleeping' : (oledState === 'AWAKE' ? 'Awake' : 'Unknown')}`
              : (freshnessState === 'STALE'
                  ? `${device.deviceId} ${connectivityState === 'UNKNOWN' ? 'Status Unknown' : 'Offline'} — Stale telemetry (Simulation preview)`
                  : 'ESP32-S3 disconnected — Local OLED simulation active')}
          </p>
        </div>
        <SyncBadge
          connectivityState={connectivityState}
          oledState={oledState}
          lastKnownOledState={lastKnownOledState}
          freshnessState={freshnessState}
          syncTracker={syncTracker}
        />
      </div>

      {/* Physical OLED Bezel */}
      <div
        className={`mx-auto max-w-2xl rounded-2xl border bg-gradient-to-b from-[#10182d] to-[#060a14] p-2.5 transition-shadow duration-300 sm:p-4 ${
          connectivityState === 'ONLINE' && oledState === 'AWAKE'
            ? 'border-[#8b9dff]/35 shadow-[0_24px_60px_rgba(0,0,0,0.75),0_0_40px_rgba(94,114,235,0.14)]'
            : 'border-slate-700/70 shadow-[0_24px_60px_rgba(0,0,0,0.75)]'
        }`}
      >
        <div className="mb-2 flex items-center justify-between px-1 text-[10px] font-mono uppercase tracking-widest text-slate-500">
          <span>1.3&quot; OLED • I2C 0x3C</span>
          <span className="flex items-center gap-1.5">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connectivityState === 'ONLINE'
                  ? (oledState === 'SLEEPING' ? 'bg-indigo-400' : (oledState === 'AWAKE' ? 'bg-emerald-400' : 'bg-amber-400'))
                  : 'bg-slate-600'
              }`}
              aria-hidden="true"
            />
            <span>128 × 64 PX</span>
          </span>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-[#8b9dff]/25 bg-[#02040a] shadow-inner">
          <canvas
            ref={canvasRef}
            width={OLED_W * SCALE}
            height={OLED_H * SCALE}
            role="img"
            aria-label={`CHITTI 128 by 64 OLED preview displaying ${
              previewState.sleeping ? 'sleeping eyes' : `${previewState.emotion || 'NEUTRAL'} on page ${previewState.page || 'FACE'}`
            }`}
            style={{ imageRendering: 'pixelated' }}
            className="block aspect-[2/1] w-full"
          />
          <div className="oled-scanlines pointer-events-none absolute inset-0" aria-hidden="true" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.02] to-[#8b9dff]/[0.05]" aria-hidden="true" />
        </div>
      </div>

      {/* Two-Way Sync State Strip */}
      {!compact && (() => {
        const previewEmotionId = previewState.sleeping ? 'SLEEPY' : (previewState.emotion || 'NEUTRAL');
        const previewEmoMeta = EMOTIONS.find((e) => e.id === previewEmotionId);
        const previewPageMeta = FIRMWARE_PAGES.find((p) => p.id === previewState.page);

        const confirmedEmotionId = confirmedStatus?.sleeping ? 'SLEEPY' : (confirmedStatus?.emotion || 'NEUTRAL');
        const confirmedEmoMeta = EMOTIONS.find((e) => e.id === confirmedEmotionId);
        const confirmedPageMeta = FIRMWARE_PAGES.find((p) => p.id === (confirmedStatus?.page || 'FACE'));

        return (
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-800/90 bg-[#070c1a]/90 px-3.5 py-2.5 transition hover:border-[#8b9dff]/25">
              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Preview State</div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-medium text-[#b9c5ff]">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: previewEmoMeta?.accent || '#8b9dff' }}
                />
                <span>{previewState.sleeping ? 'Sleeping' : (previewEmoMeta?.label || previewEmotionId)}</span>
                <span className="text-slate-600">•</span>
                <span className="text-xs text-slate-300">{previewPageMeta?.label || previewState.page}</span>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800/90 bg-[#070c1a]/90 px-3.5 py-2.5 transition hover:border-[#8b9dff]/25">
              <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-slate-400">
                <span>Confirmed OLED State</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                    freshnessState === 'CURRENT'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : freshnessState === 'STALE'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {freshnessState}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-medium text-white">
                {connectivityState === 'ONLINE' && confirmedStatus ? (
                  <>
                    {oledState === 'SLEEPING' ? (
                      <Moon className="h-3.5 w-3.5 shrink-0 text-indigo-300" aria-hidden="true" />
                    ) : oledState === 'AWAKE' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    )}
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: confirmedEmoMeta?.accent || '#8b9dff' }}
                    />
                    <span>{oledState === 'SLEEPING' ? 'Sleeping' : (oledState === 'AWAKE' ? (confirmedEmoMeta?.label || 'Awake') : 'Unknown')}</span>
                    <span className="text-xs text-slate-400">({confirmedPageMeta?.label || confirmedStatus.page || 'Robot Face'})</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                    <span className="text-slate-400">
                      {lastKnownOledState !== 'UNKNOWN' && freshnessState === 'STALE'
                        ? `Last: ${lastKnownOledState === 'SLEEPING' ? 'Sleeping' : 'Awake'} (Stale)`
                        : 'Unknown (Disconnected)'}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800/90 bg-[#070c1a]/90 px-3.5 py-2.5 transition hover:border-[#8b9dff]/25">
              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Command Sync</div>
              <div className="mt-1 truncate text-xs font-medium text-slate-200" title={syncTracker.label}>
                {backendOnline ? syncTracker.label : 'Backend unreachable — Simulation'}
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
