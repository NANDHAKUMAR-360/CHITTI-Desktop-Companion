import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, SkipForward, WifiOff } from 'lucide-react';
import { useChitti } from '../../context/ChittiContext';
import { BLINK_LIDS, OLED_H, OLED_W, SCALE, drawEyeP, targetFace } from '../../utils/oledRenderer';

const LETTERS = ['C', 'H', 'I', 'T', 'T', 'I'];

export default function StartupIntro() {
  const {
    showIntro,
    skipIntro,
    backendOnline,
    deviceOnline,
    device,
    refreshConnection
  } = useChitti();

  const [step, setStep] = useState(1); // 1=black, 2=name, 3=init, 4=eyes, 5=connect, 6=fadeout
  const [visibleLetters, setVisibleLetters] = useState(0);
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!showIntro) return undefined;

    setStep(1);
    setVisibleLetters(0);

    const timers = [];
    timers.push(setTimeout(() => setStep(2), 380));
    LETTERS.forEach((_, idx) => {
      timers.push(setTimeout(() => setVisibleLetters(idx + 1), 460 + idx * 130));
    });
    timers.push(setTimeout(() => setStep(3), 1350));
    timers.push(setTimeout(() => setStep(4), 2250));
    timers.push(setTimeout(() => {
      setStep(5);
      refreshConnection();
    }, 3400));
    timers.push(setTimeout(() => setStep(6), 4750));
    timers.push(setTimeout(() => skipIntro(), 5250));

    return () => timers.forEach(clearTimeout);
  }, [showIntro, refreshConnection, skipIntro]);

  useEffect(() => {
    if (!showIntro || step < 4) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');

    const face = targetFace('NEUTRAL');
    const start = performance.now();
    const openLids = [19, 17, 13, 8, 4, 1, 0];
    let rafId = 0;

    function frame(now) {
      const elapsed = now - start;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, OLED_W * SCALE, OLED_H * SCALE);

      let lid = 0;
      if (elapsed < 420) {
        const idx = Math.min(openLids.length - 1, Math.floor((elapsed / 420) * openLids.length));
        lid = openLids[idx];
      } else if (elapsed > 1350 && elapsed < 1580) {
        const bIdx = Math.min(BLINK_LIDS.length - 1, Math.floor(((elapsed - 1350) / 230) * BLINK_LIDS.length));
        lid = BLINK_LIDS[bIdx];
      }

      const breath = Math.sin(now / 900) * 1.1;
      drawEyeP(ctx, 38, 32 + breath, face.L, true, lid, false, 1, now, '#d9e3ff', '#000000');
      drawEyeP(ctx, 90, 32 + breath, face.R, false, lid, false, 1, now, '#d9e3ff', '#000000');

      rafId = requestAnimationFrame(frame);
    }

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [showIntro, step]);

  if (!showIntro) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-black px-6 transition-opacity duration-500 ${
        step === 6 ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Subtle ambient periwinkle aura */}
      <div className="animate-chitti-pulse pointer-events-none absolute h-80 w-80 rounded-full bg-[#6e82ff]/12 blur-3xl" />

      {/* Skip Intro Button */}
      <button
        type="button"
        onClick={skipIntro}
        className="absolute right-5 top-5 inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900/70 px-3.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-[#8b9dff]/50 hover:text-white"
      >
        <SkipForward className="h-3.5 w-3.5" />
        Skip Intro
      </button>

      <div className="relative z-10 flex w-full max-w-md flex-col items-center text-center">
        {/* Step 2+: CHITTI Name Reveal */}
        <div className={`transition-all duration-700 ${step >= 2 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'}`}>
          <div className="flex items-center justify-center gap-2 sm:gap-3">
            {LETTERS.map((ch, idx) => (
              <span
                key={`${ch}-${idx}`}
                className={`text-4xl font-bold tracking-[0.22em] transition-all duration-300 sm:text-5xl ${
                  idx < visibleLetters
                    ? 'animate-chitti-letter text-white drop-shadow-[0_0_24px_rgba(139,157,255,0.55)]'
                    : 'opacity-0'
                }`}
              >
                {ch}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs uppercase tracking-[0.35em] text-[#8b9dff]/80">
            Emotional Desktop Companion
          </p>
        </div>

        {/* Step 3: Initializing indicator */}
        <div
          className={`mt-7 flex flex-col items-center transition-all duration-500 ${
            step >= 3 && step < 4 ? 'opacity-100' : step >= 4 ? 'opacity-70' : 'opacity-0'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            {step < 5 ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8b9dff]" /> : null}
            <span>{step >= 5 ? 'Connecting to CHITTI...' : 'Initializing CHITTI AI...'}</span>
          </div>
          <div className="mt-2.5 h-1 w-44 overflow-hidden rounded-full bg-slate-900">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#5e72eb] to-[#a8b6ff] transition-all duration-700"
              style={{ width: step === 3 ? '48%' : step === 4 ? '78%' : step >= 5 ? '100%' : '12%' }}
            />
          </div>
        </div>

        {/* Step 4+: Robot Eyes Appear */}
        <div
          className={`mt-8 w-full max-w-[260px] overflow-hidden rounded-2xl border border-[#8b9dff]/25 bg-black p-2 shadow-[0_0_40px_rgba(110,130,255,0.18)] transition-all duration-500 ${
            step >= 4 ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
          }`}
        >
          <canvas
            ref={canvasRef}
            width={OLED_W * SCALE}
            height={OLED_H * SCALE}
            className="block aspect-[2/1] w-full"
          />
        </div>

        {/* Step 5: Honest Connection Status */}
        <div
          className={`mt-6 w-full max-w-xs space-y-2 rounded-2xl border border-slate-800/80 bg-[#070b17]/90 p-3.5 text-left text-xs transition-all duration-500 ${
            step >= 5 ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Backend API</span>
            {backendOnline ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Connected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-amber-300">
                <WifiOff className="h-3.5 w-3.5" /> Offline (Simulation)
              </span>
            )}
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">ESP32-S3 ({device.deviceId})</span>
            {deviceOnline ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Online
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-slate-400">
                <WifiOff className="h-3.5 w-3.5" /> Offline
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
