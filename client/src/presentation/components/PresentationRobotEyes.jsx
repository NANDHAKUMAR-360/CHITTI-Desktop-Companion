import { useEffect, useRef } from 'react';
import {
  BLINK_LIDS,
  OLED_H,
  OLED_W,
  SCALE,
  drawEyeP,
  drawParticlesCanvas,
  lerpEye,
  spawnParticleForEmotion,
  targetFace
} from '../../utils/oledRenderer';

const FG = '#dbe5ff';
const BG = '#02040b';

export default function PresentationRobotEyes({
  emotion = 'NEUTRAL',
  openingDelayMs = 0,
  showParticles = true,
  className = ''
}) {
  const canvasRef = useRef(null);
  const emotionRef = useRef(emotion);
  emotionRef.current = emotion;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    const faceNow = targetFace(emotionRef.current);
    const startT = performance.now();
    const openLids = [20, 18, 15, 11, 7, 3, 0];
    let lastFrame = startT;
    let lookX = 0;
    let lookY = 0;
    let lookTX = 0;
    let lookTY = 0;
    let nextLook = startT + 1500;
    let nextBlink = startT + 2200 + openingDelayMs;
    let blinkStep = -1;
    let lastEmo = emotionRef.current;
    let nextSpawn = startT + 400;

    const particles = Array.from({ length: 5 }, () => ({
      x: 0, y: 0, vx: 0, vy: 0, life: 0, type: 'SPARK', on: false
    }));

    let rafId = 0;
    function frame(now) {
      const dtMs = Math.min(70, Math.max(8, now - lastFrame));
      lastFrame = now;
      const ds = dtMs / 40;
      const curEmo = emotionRef.current;

      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, OLED_W * SCALE, OLED_H * SCALE);

      const sinceStart = now - startT;
      if (openingDelayMs > 0 && sinceStart < openingDelayMs) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      const tgt = targetFace(curEmo);
      const k = reducedMotion ? 1 : 1 - Math.exp(-dtMs / 75);
      lerpEye(faceNow.L, tgt.L, k);
      lerpEye(faceNow.R, tgt.R, k);
      if (tgt.heart !== faceNow.heart) {
        if (reducedMotion || (blinkStep >= 2 && blinkStep <= 4)) {
          faceNow.heart = tgt.heart;
        } else if (blinkStep < 0) {
          blinkStep = 0;
        }
      }

      if (curEmo !== lastEmo) {
        lastEmo = curEmo;
        for (const p of particles) p.on = false;
        nextSpawn = now + 150;
      }

      if (!reducedMotion && showParticles && curEmo !== 'NEUTRAL' && now >= nextSpawn) {
        spawnParticleForEmotion(particles, curEmo);
        nextSpawn = now + 850;
      }

      for (const p of particles) {
        if (!p.on) continue;
        p.x += p.vx * ds;
        p.y += p.vy * ds;
        p.life -= ds;
        if (p.life <= 0 || p.y < -8 || p.y > 66) p.on = false;
      }

      let lid = 0;
      const openElapsed = sinceStart - openingDelayMs;
      if (!reducedMotion && openingDelayMs > 0 && openElapsed < 420) {
        const idx = Math.min(openLids.length - 1, Math.floor((openElapsed / 420) * openLids.length));
        lid = openLids[idx];
      } else if (!reducedMotion && blinkStep >= 0) {
        lid = BLINK_LIDS[blinkStep];
        if (Math.floor(now / 28) !== Math.floor((now - dtMs) / 28)) {
          blinkStep += 1;
          if (blinkStep >= BLINK_LIDS.length) blinkStep = -1;
        }
      } else if (!reducedMotion && now >= nextBlink && curEmo !== 'DIZZY') {
        blinkStep = 0;
        nextBlink = now + 2600 + Math.random() * 2400;
      }

      if (!reducedMotion && now >= nextLook) {
        lookTX = (Math.random() - 0.5) * 10;
        lookTY = (Math.random() - 0.5) * 5;
        nextLook = now + 1600 + Math.random() * 1800;
      }
      lookX += (lookTX - lookX) * (reducedMotion ? 0 : 1 - Math.exp(-dtMs / 100));
      lookY += (lookTY - lookY) * (reducedMotion ? 0 : 1 - Math.exp(-dtMs / 100));

      const breath = reducedMotion || curEmo === 'DIZZY' ? 0 : Math.sin(now / 1100) * 1.1;
      const bounce = !reducedMotion && curEmo === 'EXCITED' ? Math.sin(now / 110) * 2.2 : 0;
      const hs = reducedMotion ? 1 : 1 + 0.1 * Math.sin(now / 170);

      if (showParticles) drawParticlesCanvas(ctx, particles, FG);
      drawEyeP(ctx, Math.round(38 + lookX), Math.round(32 + lookY + breath + bounce), faceNow.L, true, lid, faceNow.heart, hs, now, FG, BG);
      drawEyeP(ctx, Math.round(90 + lookX), Math.round(32 + lookY + breath + bounce), faceNow.R, false, lid, faceNow.heart, hs, now, FG, BG);

      rafId = requestAnimationFrame(frame);
    }

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [openingDelayMs, showParticles]);

  return (
    <div className={`overflow-hidden rounded-2xl border border-[#8b9dff]/30 bg-[#02040b] p-2 shadow-[0_0_45px_rgba(110,130,255,0.22)] ${className}`}>
      <canvas
        ref={canvasRef}
        width={OLED_W * SCALE}
        height={OLED_H * SCALE}
        style={{ imageRendering: 'pixelated' }}
        className="block aspect-[2/1] w-full"
        aria-label={`CHITTI animated OLED eyes showing ${emotion}`}
      />
    </div>
  );
}
