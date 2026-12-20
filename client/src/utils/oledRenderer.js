// Faithful 2x scaled (256x128 logical -> 128x64 SH1106) renderer matching chitti_ai.ino
import { classifyWmoCode } from './weather.js';

export const OLED_W = 128;
export const OLED_H = 64;
export const SCALE = 2;

const EYE_R = 8;
const LEFT_CX = 38;
const RIGHT_CX = 90;
const EYE_CY = 32;
const EYE_H = 40;
export const BLINK_LIDS = [0, 7, 14, 20, 14, 7, 0];

function mk(w, h, dy, slope, top, smile, pupil, orbit) {
  return { w, h, dy, slope, top, smile, pupil, orbit };
}

export function targetFace(emotion) {
  const f = {
    L: mk(32, 40, 0, 0, 0, 0, 0, 0),
    R: mk(32, 40, 0, 0, 0, 0, 0, 0),
    heart: false
  };
  switch (emotion) {
    case 'HAPPY':
      f.L.smile = 1;
      f.R.smile = 1;
      break;
    case 'SAD':
      f.L.slope = -1;
      f.R.slope = -1;
      break;
    case 'ANGRY':
      f.L.slope = 1;
      f.R.slope = 1;
      break;
    case 'SLEEPY':
      f.L.top = 0.5;
      f.R.top = 0.5;
      break;
    case 'SURPRISED':
      f.L = mk(36, 48, 0, 0, 0, 0, 6, 0);
      f.R = { ...f.L };
      break;
    case 'CURIOUS':
      f.L = mk(28, 32, 0, 0, 0, 0, 0, 0);
      f.R = mk(36, 46, 0, 0, 0, 0, 0, 0);
      break;
    case 'CONFUSED':
      f.L = mk(32, 40, 0, 1, 0, 0, 0, 0);
      f.R = mk(32, 34, 2, -1, 0, 0, 0, 0);
      break;
    case 'EXCITED':
      f.L = mk(34, 44, 0, 0, 0, 1, 0, 0);
      f.R = { ...f.L };
      break;
    case 'LOVE':
      f.heart = true;
      break;
    case 'DIZZY':
      f.L = mk(32, 40, 0, 0, 0, 0, 6, 1);
      f.R = { ...f.L };
      break;
    default:
      break;
  }
  return f;
}

export function lerpEye(a, b, k) {
  a.w += (b.w - a.w) * k;
  a.h += (b.h - a.h) * k;
  a.dy += (b.dy - a.dy) * k;
  a.slope += (b.slope - a.slope) * k;
  a.top += (b.top - a.top) * k;
  a.smile += (b.smile - a.smile) * k;
  a.pupil += (b.pupil - a.pupil) * k;
  a.orbit += (b.orbit - a.orbit) * k;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.roundRect(x * SCALE, y * SCALE, w * SCALE, h * SCALE, rad * SCALE);
  ctx.fill();
}

function drawDisc(ctx, cx, cy, r) {
  ctx.beginPath();
  ctx.arc(cx * SCALE, cy * SCALE, Math.max(0.5, r * SCALE), 0, Math.PI * 2);
  ctx.fill();
}

function drawTriangle(ctx, x0, y0, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x0 * SCALE, y0 * SCALE);
  ctx.lineTo(x1 * SCALE, y1 * SCALE);
  ctx.lineTo(x2 * SCALE, y2 * SCALE);
  ctx.closePath();
  ctx.fill();
}

function drawHeart(ctx, cx, cy, s) {
  const r = 8 * s;
  const o = 8 * s;
  const top = 6 * s;
  drawDisc(ctx, cx - o, cy - top, r);
  drawDisc(ctx, cx + o, cy - top, r);
  drawTriangle(ctx, cx - 15 * s, cy - 2 * s, cx + 15 * s, cy - 2 * s, cx, cy + 16 * s);
}

export function drawEyeP(ctx, cx, cy, p, isLeft, lid, heart, hs, now, fgColor, bgColor) {
  const w = Math.round(p.w);
  const h = Math.round(p.h);
  const x = cx - w / 2;
  const y = cy + Math.round(p.dy) - h / 2;
  const r = Math.min(EYE_R, w / 2);

  ctx.fillStyle = bgColor;
  drawRoundedRect(ctx, x - 2, y - 2, w + 4, h + 4, r + 2);

  ctx.fillStyle = fgColor;
  if (heart) drawHeart(ctx, cx, cy + Math.round(p.dy), hs);
  else drawRoundedRect(ctx, x, y, w, h, r);

  ctx.fillStyle = bgColor;
  if (!heart) {
    const depth = Math.round(Math.abs(p.slope) * (h / 2));
    if (depth > 0) {
      const lowerRight = isLeft ? p.slope > 0 : p.slope < 0;
      if (lowerRight) drawTriangle(ctx, x - 1, y - 1, x + w + 1, y - 1, x + w + 1, y + depth);
      else drawTriangle(ctx, x - 1, y - 1, x + w + 1, y - 1, x - 1, y + depth);
    }

    const cov = Math.round(p.top * h);
    if (cov > 0) {
      ctx.fillRect((x - 1) * SCALE, (y - 1) * SCALE, (w + 2) * SCALE, (cov + 1) * SCALE);
    }

    if (p.smile > 0.03) {
      const off = Math.round((1 - p.smile) * 16);
      if (off < 14) drawDisc(ctx, cx, y + h + 4 + off, 14);
    }

    if (p.pupil > 0.8) {
      const t = now / 110;
      const ox = Math.cos(t) * 8 * p.orbit;
      const oy = Math.sin(t) * 12 * p.orbit;
      drawDisc(ctx, cx + ox, cy + Math.round(p.dy) + oy, Math.round(p.pupil));
    }
  }

  if (lid > 0) {
    const l = (lid * h) / EYE_H;
    ctx.fillRect((x - 1) * SCALE, (y - 1) * SCALE, (w + 2) * SCALE, (l + 1) * SCALE);
    ctx.fillRect((x - 1) * SCALE, (y + h - l) * SCALE, (w + 2) * SCALE, (l + 1) * SCALE);
  }
}

export function drawSleepFrame(ctx, now, particles, fgColor, bgColor) {
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, OLED_W * SCALE, OLED_H * SCALE);
  drawParticlesCanvas(ctx, particles, fgColor);
  const bob = Math.sin(now / 700) * 1.5;
  const cy = EYE_CY + bob;
  ctx.fillStyle = fgColor;
  drawRoundedRect(ctx, LEFT_CX - 16, cy - 1, 32, 3, 1);
  drawRoundedRect(ctx, RIGHT_CX - 16, cy - 1, 32, 3, 1);
}

export function spawnParticleForEmotion(particles, emotion) {
  const slot = particles.find((p) => !p.on);
  if (!slot) return;
  const left = Math.random() < 0.5;
  slot.vx = 0;
  slot.vy = 0;
  slot.on = true;
  switch (emotion) {
    case 'LOVE':
      slot.type = 'HEART';
      slot.x = left ? 4 + Math.random() * 10 : 114 + Math.random() * 10;
      slot.y = 58;
      slot.vy = -0.5;
      slot.life = 95;
      break;
    case 'HAPPY':
      slot.type = 'SPARK';
      slot.x = left ? 4 + Math.random() * 10 : 114 + Math.random() * 10;
      slot.y = 8 + Math.random() * 22;
      slot.life = 14;
      break;
    case 'EXCITED':
      slot.type = 'STAR';
      slot.x = 4 + Math.random() * 120;
      slot.y = 2;
      slot.vy = 1.2;
      slot.life = 45;
      break;
    case 'SAD':
      slot.type = 'TEAR';
      slot.x = left ? 26 + Math.random() * 8 : 96 + Math.random() * 8;
      slot.y = 54;
      slot.vy = 0.5;
      slot.life = 14;
      break;
    case 'ANGRY':
      slot.type = 'STEAM';
      slot.x = left ? 6 + Math.random() * 10 : 112 + Math.random() * 10;
      slot.y = 14;
      slot.vx = left ? -0.1 : 0.1;
      slot.vy = -0.45;
      slot.life = 26;
      break;
    case 'SURPRISED':
      slot.type = 'EXCL';
      slot.x = left ? 6 : 118;
      slot.y = 24;
      slot.vy = -0.1;
      slot.life = 14;
      break;
    case 'CONFUSED':
    case 'CURIOUS':
      slot.type = 'QUEST';
      slot.x = left ? 8 : 116;
      slot.y = 26;
      slot.vy = -0.3;
      slot.life = 30;
      break;
    case 'DIZZY':
      slot.type = 'STAR';
      slot.x = left ? 6 + Math.random() * 12 : 110 + Math.random() * 12;
      slot.y = 6 + Math.random() * 44;
      slot.life = 12;
      break;
    case 'SLEEPY':
      slot.type = 'Z';
      slot.x = 100 + Math.random() * 18;
      slot.y = 24;
      slot.vx = 0.2;
      slot.vy = -0.3;
      slot.life = 50;
      break;
    default:
      slot.on = false;
      break;
  }
}

export function drawParticlesCanvas(ctx, particles, fgColor) {
  ctx.fillStyle = fgColor;
  ctx.strokeStyle = fgColor;
  ctx.lineWidth = SCALE;
  for (const p of particles) {
    if (!p.on) continue;
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    if (x < 2 || x > 125) continue;
    switch (p.type) {
      case 'HEART':
        drawDisc(ctx, x - 2, y, 2);
        drawDisc(ctx, x + 2, y, 2);
        drawTriangle(ctx, x - 4, y + 1, x + 4, y + 1, x, y + 6);
        break;
      case 'SPARK':
      case 'STAR':
        if (y >= 3 && y <= 60) {
          if (p.life > 5) {
            ctx.fillRect((x - 2) * SCALE, y * SCALE, 5 * SCALE, SCALE);
            ctx.fillRect(x * SCALE, (y - 2) * SCALE, SCALE, 5 * SCALE);
          } else {
            ctx.fillRect(x * SCALE, y * SCALE, SCALE, SCALE);
          }
        }
        break;
      case 'TEAR':
        drawTriangle(ctx, x, y - 3, x - 1, y, x + 1, y);
        drawDisc(ctx, x, y + 1, 1);
        break;
      case 'STEAM':
        ctx.beginPath();
        ctx.arc(x * SCALE, y * SCALE, 2 * SCALE, 0, Math.PI * 2);
        ctx.stroke();
        break;
      case 'Z':
      case 'QUEST':
      case 'EXCL':
        ctx.font = `bold ${9 * SCALE}px monospace`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(p.type === 'Z' ? 'z' : p.type === 'QUEST' ? '?' : '!', x * SCALE, y * SCALE);
        break;
      default:
        break;
    }
  }
}

let _measureCtx = null;

function getMeasureContext() {
  if (_measureCtx) return _measureCtx;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    _measureCtx = c.getContext('2d');
    return _measureCtx;
  }
  return null;
}

export function getCustomTextSpec(hasTitle = false, textSize = 'MEDIUM') {
  const size = String(textSize || 'MEDIUM').toUpperCase();
  if (size === 'SMALL') {
    return {
      size,
      fontCss: `${8 * SCALE}px monospace`,
      lineHeight: 9,
      maxChars: 24,
      maxLines: hasTitle ? 5 : 6,
      startY: hasTitle ? 23 : 10,
      maxPxWidth: 120,
      approxCharPx: 5
    };
  }
  if (size === 'LARGE') {
    return {
      size,
      fontCss: `bold ${10.5 * SCALE}px "Helvetica Neue", Helvetica, Arial, sans-serif`,
      lineHeight: 14,
      maxChars: 16,
      maxLines: hasTitle ? 3 : 4,
      startY: hasTitle ? 27 : 15,
      maxPxWidth: 120,
      approxCharPx: 7.5
    };
  }
  if (size === 'XLARGE') {
    return {
      size,
      fontCss: `bold ${14.5 * SCALE}px "Helvetica Neue", Helvetica, Arial, sans-serif`,
      lineHeight: 19,
      maxChars: 12,
      maxLines: hasTitle ? 2 : 3,
      startY: hasTitle ? 33 : 20,
      maxPxWidth: 120,
      approxCharPx: 10.5
    };
  }
  return {
    size: 'MEDIUM',
    fontCss: `${9.5 * SCALE}px monospace`,
    lineHeight: 11,
    maxChars: 20,
    maxLines: hasTitle ? 4 : 5,
    startY: hasTitle ? 25 : 13,
    maxPxWidth: 120,
    approxCharPx: 6
  };
}

function measureLogicalOledWidth(str, spec, ctxOverride = null) {
  if (!str) return 0;
  const ctx = ctxOverride || getMeasureContext();
  if (ctx) {
    ctx.font = spec.fontCss;
    return ctx.measureText(str).width / SCALE;
  }
  // Deterministic fallback when no DOM canvas exists (e.g. Node unit tests)
  let px = 0;
  for (const ch of str) {
    if (spec.size === 'LARGE' || spec.size === 'XLARGE') {
      const wide = /[MWQG@#%&]/.test(ch);
      const upper = /[A-Z]/.test(ch);
      const narrow = /[iljtfrI1!.,:;'| ]/.test(ch);
      const factor = wide ? 1.32 : (upper ? 1.12 : (narrow ? 0.55 : 0.92));
      px += spec.approxCharPx * factor;
    } else {
      px += spec.approxCharPx;
    }
  }
  return px;
}

function truncateLineWithEllipsis(line, spec, ctxOverride = null) {
  const dotsW = measureLogicalOledWidth('...', spec, ctxOverride);
  let trimmed = String(line || '');
  while (trimmed.length > 0 && measureLogicalOledWidth(trimmed, spec, ctxOverride) + dotsW > spec.maxPxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  trimmed = trimmed.replace(/\s+$/g, '');
  if (!trimmed) return '...';
  return `${trimmed}...`;
}

export function wrapOledLines(text, maxLines = 4, maxChars = 20, options = {}) {
  if (!text) return { lines: [], truncated: false };
  const spec = getCustomTextSpec(Boolean(options?.hasTitle), options?.textSize || 'MEDIUM');
  const effMaxLines = maxLines || spec.maxLines;
  const effMaxChars = maxChars || spec.maxChars;
  const maxPxWidth = options?.maxPxWidth ?? spec.maxPxWidth;
  const ctxOverride = options?.ctx || null;

  const fits = (cand) =>
    cand.length <= effMaxChars && measureLogicalOledWidth(cand, spec, ctxOverride) <= maxPxWidth;

  const allLines = [];
  const paragraphs = text.split('\n');
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      allLines.push('');
      continue;
    }
    let cur = '';
    for (const word of words) {
      const next = cur ? `${cur} ${word}` : word;
      if (fits(next)) {
        cur = next;
      } else {
        if (cur) allLines.push(cur);
        if (fits(word)) {
          cur = word;
        } else {
          // Character-by-character split matching firmware wrapReminderLines() on long unbroken words
          let rem = word;
          while (rem.length > 0) {
            let take = 1;
            while (take < rem.length && fits(rem.slice(0, take + 1))) {
              take += 1;
            }
            allLines.push(rem.slice(0, take));
            rem = rem.slice(take);
          }
          cur = '';
        }
      }
    }
    if (cur) allLines.push(cur);
  }

  const truncated = allLines.length > effMaxLines;
  const sliced = allLines.slice(0, effMaxLines);
  if (truncated && options?.applyEllipsis && sliced.length > 0) {
    sliced[sliced.length - 1] = truncateLineWithEllipsis(sliced[sliced.length - 1], spec, ctxOverride);
  }
  return {
    lines: sliced,
    truncated
  };
}

export function drawCustomTextFrame(ctx, title, body, fgColor, bgColor, options = {}) {
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, OLED_W * SCALE, OLED_H * SCALE);
  ctx.fillStyle = fgColor;

  const hasTitle = Boolean(title && title.trim());
  if (hasTitle) {
    ctx.font = `bold ${8 * SCALE}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(title.trim().slice(0, 23), (OLED_W * SCALE) / 2, 10 * SCALE);
    ctx.fillRect(6 * SCALE, 13 * SCALE, 116 * SCALE, SCALE);
  }

  const align = String(options?.align || 'LEFT').toUpperCase();
  const size = String(options?.textSize || 'MEDIUM').toUpperCase();
  const spec = getCustomTextSpec(hasTitle, size);

  const { lines } = wrapOledLines(body, spec.maxLines, spec.maxChars, {
    textSize: size,
    hasTitle,
    ctx,
    maxPxWidth: spec.maxPxWidth,
    applyEllipsis: true
  });

  const availTop = hasTitle ? 16 : 2;
  const availH = 64 - availTop;
  let y = spec.startY;
  if (lines.length > 0 && (align === 'CENTER' || size === 'LARGE' || size === 'XLARGE')) {
    const totalH = lines.length * spec.lineHeight;
    if (totalH < availH) {
      y = availTop + (availH - totalH) / 2 + spec.lineHeight - 2;
    }
  }

  ctx.font = spec.fontCss;
  let x = 4;
  if (align === 'CENTER') {
    ctx.textAlign = 'center';
    x = 64;
  } else if (align === 'RIGHT') {
    ctx.textAlign = 'right';
    x = 124;
  } else {
    ctx.textAlign = 'left';
    x = 4;
  }

  for (let i = 0; i < lines.length; i += 1) {
    ctx.fillText(lines[i], x * SCALE, y * SCALE);
    y += spec.lineHeight;
  }
}

function drawOledLine(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1 * SCALE, y1 * SCALE);
  ctx.lineTo(x2 * SCALE, y2 * SCALE);
  ctx.stroke();
}

function drawOledSun(ctx, cx, cy) {
  drawDisc(ctx, cx, cy, 7);
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    drawOledLine(ctx, cx + Math.cos(a) * 10, cy + Math.sin(a) * 10, cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
  }
}

function drawOledCloud(ctx, cx, cy) {
  drawDisc(ctx, cx - 8, cy + 3, 6);
  drawDisc(ctx, cx, cy - 3, 8);
  drawDisc(ctx, cx + 9, cy + 3, 6);
  ctx.fillRect((cx - 8) * SCALE, (cy + 3) * SCALE, 18 * SCALE, 6 * SCALE);
}

function drawWeatherIconCanvas(ctx, cx, cy, category) {
  if (category === 'CLEAR') {
    drawOledSun(ctx, cx, cy);
  } else if (category === 'MAINLY_CLEAR' || category === 'PARTLY_CLOUDY') {
    drawDisc(ctx, cx - 9, cy - 7, 5);
    drawOledLine(ctx, cx - 9, cy - 15, cx - 9, cy - 13);
    drawOledLine(ctx, cx - 17, cy - 7, cx - 15, cy - 7);
    drawOledLine(ctx, cx - 15, cy - 13, cx - 13, cy - 11);
    drawOledLine(ctx, cx - 3, cy - 13, cx - 5, cy - 11);
    drawOledCloud(ctx, cx + 2, cy + 2);
  } else if (category === 'FOG') {
    ctx.fillRect((cx - 11) * SCALE, (cy - 6) * SCALE, 22 * SCALE, SCALE);
    ctx.fillRect((cx - 13) * SCALE, (cy - 2) * SCALE, 26 * SCALE, SCALE);
    ctx.fillRect((cx - 10) * SCALE, (cy + 2) * SCALE, 20 * SCALE, SCALE);
    ctx.fillRect((cx - 12) * SCALE, (cy + 6) * SCALE, 24 * SCALE, SCALE);
  } else if (category === 'DRIZZLE') {
    drawOledCloud(ctx, cx, cy - 4);
    drawDisc(ctx, cx - 6, cy + 10, 1);
    drawDisc(ctx, cx, cy + 12, 1);
    drawDisc(ctx, cx + 6, cy + 10, 1);
  } else if (category === 'SNOW') {
    drawOledCloud(ctx, cx, cy - 4);
    drawOledLine(ctx, cx - 7, cy + 9, cx - 5, cy + 11);
    drawOledLine(ctx, cx - 5, cy + 9, cx - 7, cy + 11);
    drawOledLine(ctx, cx + 5, cy + 9, cx + 7, cy + 11);
    drawOledLine(ctx, cx + 7, cy + 9, cx + 5, cy + 11);
  } else if (category === 'THUNDERSTORM') {
    drawOledCloud(ctx, cx, cy - 4);
    drawOledLine(ctx, cx + 1, cy + 6, cx - 3, cy + 11);
    drawOledLine(ctx, cx - 3, cy + 11, cx + 2, cy + 11);
    drawOledLine(ctx, cx + 2, cy + 11, cx - 2, cy + 16);
  } else if (category === 'RAIN') {
    drawOledCloud(ctx, cx, cy - 4);
    drawOledLine(ctx, cx - 6, cy + 8, cx - 8, cy + 13);
    drawOledLine(ctx, cx, cy + 8, cx - 2, cy + 13);
    drawOledLine(ctx, cx + 6, cy + 8, cx + 4, cy + 13);
  } else {
    drawOledCloud(ctx, cx, cy);
  }
}

export function drawInfoPageFrame(ctx, page, status, fgColor, bgColor, now) {
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, OLED_W * SCALE, OLED_H * SCALE);
  ctx.fillStyle = fgColor;
  ctx.strokeStyle = fgColor;
  ctx.lineWidth = SCALE;

  if (page === 'CLOCK') {
    const d = new Date();
    let h = d.getHours() % 12;
    if (h === 0) h = 12;
    const m = String(d.getMinutes()).padStart(2, '0');
    const ampm = d.getHours() >= 12 ? 'PM' : 'AM';
    ctx.font = `bold ${22 * SCALE}px monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(`${h}:${m}`, 54 * SCALE, 30 * SCALE);
    ctx.font = `bold ${10 * SCALE}px sans-serif`;
    ctx.fillText(ampm, 104 * SCALE, 30 * SCALE);
    ctx.fillRect(6 * SCALE, 37 * SCALE, 116 * SCALE, SCALE);
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    ctx.font = `bold ${9 * SCALE}px sans-serif`;
    ctx.fillText(`${d.getDate()}/${d.getMonth() + 1}`, 24 * SCALE, 56 * SCALE);
    ctx.fillRect(46 * SCALE, 43 * SCALE, SCALE, 18 * SCALE);
    ctx.fillText(days[d.getDay()], 86 * SCALE, 56 * SCALE);
    return;
  }

  if (page === 'WEATHER') {
    if (!status?.weatherOK) {
      ctx.font = `bold ${10 * SCALE}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(status ? 'Weather loading' : 'Awaiting ESP32 Weather', 64 * SCALE, 36 * SCALE);
      return;
    }
    const wmo = classifyWmoCode(status.wxCode);
    drawWeatherIconCanvas(ctx, 22, 20, wmo.category);
    ctx.font = `bold ${22 * SCALE}px monospace`;
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(status.wxTemp)}°C`, 50 * SCALE, 32 * SCALE);
    ctx.fillRect(6 * SCALE, 40 * SCALE, 116 * SCALE, SCALE);
    ctx.font = `bold ${9 * SCALE}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(wmo.condition, 64 * SCALE, 53 * SCALE);
    ctx.font = `${6 * SCALE}px monospace`;
    ctx.fillText(`Humidity ${status.wxHumidity ?? '--'}%`, 64 * SCALE, 62 * SCALE);
    return;
  }

  if (page === 'TODAY') {
    const d = new Date();
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    ctx.font = `bold ${10 * SCALE}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(days[d.getDay()], 64 * SCALE, 13 * SCALE);
    ctx.font = `${9 * SCALE}px monospace`;
    ctx.fillText(`${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`, 64 * SCALE, 27 * SCALE);
    ctx.fillRect(6 * SCALE, 33 * SCALE, 116 * SCALE, SCALE);
    ctx.fillText(status?.occasion || 'No special day', 64 * SCALE, 52 * SCALE);
    return;
  }

  if (page === 'WATER') {
    const t = (now % 4500);
    const drinking = t >= 1500 && t < 3900;
    drawRoundedRect(ctx, 10, 12, 16, 18, 6);
    drawRoundedRect(ctx, 34, 12, 16, 18, 6);
    if (drinking) {
      ctx.fillStyle = bgColor;
      drawDisc(ctx, 18, 33, 10);
      drawDisc(ctx, 42, 33, 10);
      ctx.fillStyle = fgColor;
    }
    const mr = drinking ? 3 + (Math.floor(now / 110) % 2) * 2 : 2;
    ctx.beginPath();
    ctx.arc(30 * SCALE, 44 * SCALE, mr * SCALE, 0, Math.PI * 2);
    ctx.stroke();
    // Bottle tilt silhouette
    ctx.save();
    ctx.translate(64 * SCALE, 38 * SCALE);
    ctx.rotate(drinking ? -1.1 : -0.3);
    ctx.strokeRect(-6 * SCALE, -11 * SCALE, 12 * SCALE, 22 * SCALE);
    ctx.fillRect(-4 * SCALE, -18 * SCALE, 8 * SCALE, 4 * SCALE);
    ctx.restore();
    ctx.font = `${9 * SCALE}px monospace`;
    ctx.textAlign = 'center';
    ctx.fillText('Drink water!', 64 * SCALE, 61 * SCALE);
    return;
  }

  // WATERLOG
  const count = status?.waterCount ?? 0;
  const goal = status?.waterGoal ?? 8;
  ctx.font = `bold ${10 * SCALE}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('Water today', 64 * SCALE, 13 * SCALE);
  for (let i = 0; i < Math.min(goal, 8); i += 1) {
    const x = 4 + i * 15;
    const y = 22;
    ctx.strokeRect(x * SCALE, y * SCALE, 9 * SCALE, 13 * SCALE);
    if (i < count) ctx.fillRect((x + 2) * SCALE, (y + 5) * SCALE, 5 * SCALE, 8 * SCALE);
  }
  ctx.font = `${9 * SCALE}px monospace`;
  ctx.fillText(`${count} / ${goal} glasses`, 64 * SCALE, 54 * SCALE);
}
