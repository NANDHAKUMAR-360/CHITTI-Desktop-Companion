#include "reminder_display.h"
#include <stdio.h>

int wrapReminderLines(
  const char* text,
  int maxCharsPerLine,
  int maxPxWidth,
  ReminderMeasureWidthFn measureFn,
  void* measureCtx,
  char linesOut[][28],
  int maxLines,
  bool& outHasMore
) {
  outHasMore = false;
  if (!text || !text[0] || !linesOut || maxLines <= 0) return 0;
  if (maxCharsPerLine > 26) maxCharsPerLine = 26;

  int count = 0;
  const char* p = text;

  while (*p && count < maxLines) {
    while (*p == ' ') p++;
    if (!*p) break;
    if (*p == '\n') {
      p++;
      linesOut[count][0] = '\0';
      count++;
      continue;
    }

    int fit = 0;
    int lastSpace = -1;
    char cand[28] = "";

    while (p[fit] && p[fit] != '\n' && fit < maxCharsPerLine) {
      cand[fit] = p[fit];
      cand[fit + 1] = '\0';
      if (measureFn && measureFn(cand, measureCtx) > maxPxWidth) {
        break;
      }
      if (p[fit] == ' ') lastSpace = fit;
      fit++;
    }

    int len = fit;
    if (p[fit] && p[fit] != '\n' && p[fit] != ' ' && lastSpace > 0) {
      len = lastSpace;
    }
    if (len <= 0) len = 1;

    strncpy(linesOut[count], p, (size_t)len);
    linesOut[count][len] = '\0';
    while (len > 0 && linesOut[count][len - 1] == ' ') {
      linesOut[count][--len] = '\0';
    }

    const char* next = p + len;
    while (*next == ' ') next++;
    if (*next == '\n') next++;

    p = next;
    count++;
  }

  if (*p) outHasMore = true;
  return count;
}

#ifdef ARDUINO
static int u8g2MeasureBridge(const char* s, void* ctx) {
  U8G2* d = static_cast<U8G2*>(ctx);
  return d ? d->getStrWidth(s) : (int)(strlen(s) * 6);
}

static void drawSparkStar(U8G2& u8g2, int x, int y, bool big) {
  u8g2.drawPixel(x, y);
  if (big) {
    u8g2.drawPixel(x - 1, y);
    u8g2.drawPixel(x + 1, y);
    u8g2.drawPixel(x, y - 1);
    u8g2.drawPixel(x, y + 1);
  }
}

static float remEaseOut(float x) {
  if (x < 0.0f) x = 0.0f;
  if (x > 1.0f) x = 1.0f;
  return 1.0f - (1.0f - x) * (1.0f - x);
}

static void remRotPt(float lx, float ly, float ang, float px, float py, int& ox, int& oy) {
  float c = cosf(ang), s = sinf(ang);
  ox = (int)lroundf(px + lx * c - ly * s);
  oy = (int)lroundf(py + lx * s + ly * c);
}

static void remLineLocal(U8G2& u8g2, float x0, float y0, float x1, float y1, float ang, float px, float py) {
  int a, b, c, d;
  remRotPt(x0, y0, ang, px, py, a, b);
  remRotPt(x1, y1, ang, px, py, c, d);
  u8g2.drawLine(a, b, c, d);
}

static void remQuadLocal(U8G2& u8g2, float x0, float y0, float x1, float y1, float x2, float y2, float x3, float y3,
                         float ang, float px, float py) {
  int a, b, c, d, e, f, g, h;
  remRotPt(x0, y0, ang, px, py, a, b);
  remRotPt(x1, y1, ang, px, py, c, d);
  remRotPt(x2, y2, ang, px, py, e, f);
  remRotPt(x3, y3, ang, px, py, g, h);
  u8g2.drawTriangle(a, b, c, d, e, f);
  u8g2.drawTriangle(a, b, e, f, g, h);
}

static void drawAnimatedBottle(U8G2& u8g2, float px, float py, float ang, float level) {
  remLineLocal(u8g2, -6, -11, 6, -11, ang, px, py);
  remLineLocal(u8g2, 6, -11, 6, 11, ang, px, py);
  remLineLocal(u8g2, 6, 11, -6, 11, ang, px, py);
  remLineLocal(u8g2, -6, 11, -6, -11, ang, px, py);
  remLineLocal(u8g2, -3, -14, -3, -11, ang, px, py);
  remLineLocal(u8g2, 3, -14, 3, -11, ang, px, py);
  remQuadLocal(u8g2, -4, -18, 4, -18, 4, -14, -4, -14, ang, px, py);
  if (level > 0.03f) {
    float top = 9.0f - level * 18.0f;
    remQuadLocal(u8g2, -4, top, 4, top, 4, 9, -4, 9, ang, px, py);
  }
}

static void drawSmoothDroplet(U8G2& u8g2, int cx, int y) {
  u8g2.drawTriangle(cx, y - 4, cx - 3, y + 1, cx + 3, y + 1);
  u8g2.drawDisc(cx, y + 2, 3);
}

void drawWaterDropletAnimationFrame(U8G2& u8g2, unsigned long nowMs, unsigned long shownSinceMs, const char* promptText) {
  // Smooth continuous 5.2s cycle so reminder loops cleanly until physical touch
  float cycleMs = (float)((nowMs - shownSinceMs) % 5200UL);
  float px = 70.0f;
  float py = 36.0f + sinf(nowMs / 320.0f) * 1.1f;
  float tilt = 0.0f;
  float level = 1.0f;

  if (cycleMs < 800.0f) px = 128.0f - 58.0f * remEaseOut(cycleMs / 800.0f);
  if (cycleMs >= 800.0f && cycleMs < 1550.0f) tilt = remEaseOut((cycleMs - 800.0f) / 750.0f);
  else if (cycleMs >= 1550.0f && cycleMs < 3700.0f) tilt = 1.0f;
  else if (cycleMs >= 3700.0f && cycleMs < 4450.0f) tilt = 1.0f - remEaseOut((cycleMs - 3700.0f) / 750.0f);

  if (cycleMs >= 1550.0f && cycleMs < 3700.0f) level = 1.0f - 0.65f * ((cycleMs - 1550.0f) / 2150.0f);
  else if (cycleMs >= 3700.0f) level = 0.35f;

  float ang = -1.25f * tilt;
  px -= 8.0f * tilt;
  bool drinking = (cycleMs >= 1450.0f && cycleMs < 3750.0f);

  u8g2.clearBuffer();
  u8g2.setDrawColor(1);

  // Happy/winking CHITTI face on left
  u8g2.drawRBox(10, 10, 16, 18, 6);
  u8g2.drawRBox(34, 10, 16, 18, 6);
  if (drinking) {
    u8g2.setDrawColor(0);
    u8g2.drawDisc(18, 31, 10);
    u8g2.drawDisc(42, 31, 10);
    u8g2.setDrawColor(1);
  }
  int mr = drinking ? 3 + (int)((nowMs / 110UL) % 2) * 2 : 2;
  u8g2.drawCircle(30, 40, mr);

  // Animated water bottle & internal bubbles
  drawAnimatedBottle(u8g2, px, py, ang, level);
  if (drinking) {
    for (int i = 0; i < 2; i++) {
      float by = 8.0f - (float)(((nowMs / 85UL) + (unsigned long)(i * 6)) % 14);
      int bx, byi;
      remRotPt(i ? 2.0f : -2.0f, by, ang, px, py, bx, byi);
      u8g2.drawCircle(bx, byi, 1);
    }
  }

  // Smooth falling water droplets & splash ripples on right (x = 104 & x = 117)
  for (int d = 0; d < 2; d++) {
    float phase = fmodf((float)((nowMs + (unsigned long)(d * 700)) % 1400UL) / 1400.0f, 1.0f);
    int dx = (d == 0) ? 102 : 117;
    if (phase < 0.78f) {
      float tNorm = phase / 0.78f;
      int dy = 6 + (int)(tNorm * tNorm * 37.0f); // smooth gravity acceleration
      drawSmoothDroplet(u8g2, dx, dy);
    } else {
      float sNorm = (phase - 0.78f) / 0.22f;
      int rx = 3 + (int)(sNorm * 6.0f);
      u8g2.drawEllipse(dx, 46, rx, 2);
    }
  }

  // Footer prompt bar (pulsing gently on sticky reminders)
  u8g2.setFont(u8g2_font_5x7_tr);
  const char* msg = (promptText && promptText[0]) ? promptText : "Drink water! Touch";
  int mw = u8g2.getStrWidth(msg);
  u8g2.drawHLine(4, 51, 120);
  u8g2.drawStr((128 - mw) / 2, 61, msg);
  u8g2.sendBuffer();
}

static void formatHmTo12h(const char* hm, char* out, size_t outSize) {
  if (!hm || strlen(hm) < 5 || hm[2] != ':') {
    safeCopyStr(out, outSize, hm ? hm : "");
    return;
  }
  int h = (hm[0] - '0') * 10 + (hm[1] - '0');
  int m = (hm[3] - '0') * 10 + (hm[4] - '0');
  if (h < 0 || h > 23 || m < 0 || m > 59) {
    safeCopyStr(out, outSize, hm);
    return;
  }
  const char* ap = (h >= 12) ? "PM" : "AM";
  int h12 = h % 12;
  if (h12 == 0) h12 = 12;
  snprintf(out, outSize, "%d:%02d %s", h12, m, ap);
}

static void drawMiniHeart(U8G2& u8g2, int cx, int cy) {
  u8g2.drawDisc(cx - 2, cy, 2);
  u8g2.drawDisc(cx + 2, cy, 2);
  u8g2.drawTriangle(cx - 4, cy + 1, cx + 4, cy + 1, cx, cy + 6);
}

static void drawMiniBell(U8G2& u8g2, int cx, int cy, int shakeX, bool pulse) {
  int x = cx + shakeX;
  u8g2.drawDisc(x, cy - 1, 3);
  u8g2.drawBox(x - 4, cy - 1, 9, 4);
  u8g2.drawHLine(x - 5, cy + 3, 11);
  u8g2.drawPixel(x, cy + 4);
  if (pulse) {
    u8g2.drawPixel(x - 6, cy - 2);
    u8g2.drawPixel(x + 6, cy - 2);
  }
}

static void drawMiniDiya(U8G2& u8g2, int cx, int cy, bool flicker) {
  // Festive oil lamp / lantern bowl + animated flame
  u8g2.drawTriangle(cx, cy - (flicker ? 5 : 4), cx - 2, cy - 1, cx + 2, cy - 1);
  u8g2.drawTriangle(cx - 5, cy + 1, cx + 5, cy + 1, cx, cy + 4);
  u8g2.drawHLine(cx - 3, cy + 4, 7);
}

static void drawMiniWeddingRings(U8G2& u8g2, int cx, int cy, bool pulse) {
  u8g2.drawCircle(cx - 2, cy, 3);
  u8g2.drawCircle(cx + 2, cy, 3);
  if (pulse) drawSparkStar(u8g2, cx, cy - 5, false);
}

void drawReminderPage(U8G2& u8g2, const ReminderItem& rem, unsigned long nowMs, unsigned long shownSinceMs) {
  ReminderAnimPreset preset = effectiveReminderAnim(rem);
  if (preset == REM_ANIM_WATER_DROP) {
    const char* prompt = ((nowMs / 1800UL) % 2 == 0) ? "Drink water!" : "Touch when done!";
    drawWaterDropletAnimationFrame(u8g2, nowMs, shownSinceMs, prompt);
    return;
  }

  // Dedicated Smart Alarm OLED screen with pulsing bell animation + prominent time + purpose
  if (preset == REM_ANIM_ALARM_PULSE || rem.category == REM_CAT_ALARM) {
    u8g2.clearBuffer();
    u8g2.setDrawColor(1);

    bool pulse = ((nowMs / 320UL) % 2) == 0;
    int shake = ((nowMs / 110UL) % 2 == 0) ? -1 : 1;

    u8g2.drawFrame(0, 0, 128, 64);
    if (pulse) {
      u8g2.drawFrame(2, 2, 124, 60);
    }

    drawMiniBell(u8g2, 12, 8, shake, pulse);
    drawMiniBell(u8g2, 115, 8, -shake, pulse);

    u8g2.setFont(u8g2_font_helvB08_tr);
    const char* hdr = "ALARM";
    u8g2.drawStr((128 - u8g2.getStrWidth(hdr)) / 2, 12, hdr);
    u8g2.drawHLine(4, 15, 120);

    char timeDisp[14] = "";
    if (rem.schedTime[0]) {
      formatHmTo12h(rem.schedTime, timeDisp, sizeof(timeDisp));
    }

    const char* purpose = rem.message[0] ? rem.message : (rem.title[0] ? rem.title : "Alarm");
    if (strncmp(purpose, "ALARM: ", 7) == 0 && strlen(purpose) > 7) {
      purpose += 7;
    }

    int bodyStartY = 27;
    int maxBodyLines = 2;
    if (timeDisp[0]) {
      u8g2.setFont(u8g2_font_helvB10_tr);
      int tw = u8g2.getStrWidth(timeDisp);
      u8g2.drawStr((128 - tw) / 2, 29, timeDisp);
      bodyStartY = 42;
      maxBodyLines = 1;
    } else {
      bodyStartY = 28;
      maxBodyLines = 2;
    }

    u8g2.setFont(u8g2_font_6x10_tr);
    char lines[4][28] = {};
    bool trunc = false;
    int cnt = wrapReminderLines(purpose, 20, 116, u8g2MeasureBridge, &u8g2, lines, maxBodyLines, trunc);
    for (int i = 0; i < cnt; i++) {
      int lw = u8g2.getStrWidth(lines[i]);
      u8g2.drawStr((128 - lw) / 2, bodyStartY + i * 11, lines[i]);
    }

    u8g2.setFont(u8g2_font_5x7_tr);
    const char* stopMsg = "Touch to stop alarm";
    int sw = u8g2.getStrWidth(stopMsg);
    if (pulse) {
      u8g2.setDrawColor(1);
      u8g2.drawBox(4, 51, 120, 11);
      u8g2.setDrawColor(0);
      u8g2.drawStr((128 - sw) / 2, 60, stopMsg);
      u8g2.setDrawColor(1);
    } else {
      u8g2.drawHLine(4, 51, 120);
      u8g2.drawStr((128 - sw) / 2, 60, stopMsg);
    }

    u8g2.sendBuffer();
    return;
  }

  u8g2.clearBuffer();
  u8g2.setDrawColor(1);

  u8g2.drawFrame(0, 0, 128, 64);

  int titleStartX = 4;
  int rightMarginX = 124;
  bool pulse = ((nowMs / 380UL) % 2) == 0;
  if (preset == REM_ANIM_BIRTHDAY_SPARK || preset == REM_ANIM_OCCASION_STAR) {
    drawSparkStar(u8g2, 7, 7, pulse);
    drawSparkStar(u8g2, 120, 7, !pulse);
    titleStartX = 15;
    rightMarginX = 112;
  } else if (preset == REM_ANIM_WEDDING_HEARTS) {
    drawMiniHeart(u8g2, 8, 5);
    drawMiniWeddingRings(u8g2, 117, 7, pulse);
    titleStartX = 16;
    rightMarginX = 109;
  } else if (preset == REM_ANIM_FESTIVAL_LANTERN) {
    drawMiniDiya(u8g2, 9, 7, pulse);
    drawMiniDiya(u8g2, 118, 7, !pulse);
    titleStartX = 18;
    rightMarginX = 108;
  } else if (preset == REM_ANIM_REMINDER_CARD) {
    u8g2.drawDisc(7, 7, pulse ? 2 : 1);
    titleStartX = 13;
  }

  char prioTag[6] = "";
  if (rem.priority >= REM_PRIO_CRITICAL) safeCopyStr(prioTag, sizeof(prioTag), "!!");
  else if (rem.priority == REM_PRIO_HIGH) safeCopyStr(prioTag, sizeof(prioTag), "!");

  u8g2.setFont(u8g2_font_helvB08_tr);
  int prioW = prioTag[0] ? (u8g2.getStrWidth(prioTag) + 4) : 0;
  int maxTitlePx = rightMarginX - titleStartX - prioW;

  const char* rawTitle = rem.title[0] ? rem.title : reminderCategoryLabel(rem.category);
  char hdr[28];
  safeCopyStr(hdr, sizeof(hdr), rawTitle);
  while (strlen(hdr) > 3 && u8g2.getStrWidth(hdr) > maxTitlePx) {
    size_t l = strlen(hdr);
    hdr[l - 1] = '\0';
  }
  int hdrW = u8g2.getStrWidth(hdr);
  int hdrX = titleStartX + ((maxTitlePx - hdrW > 0) ? (maxTitlePx - hdrW) / 2 : 0);
  u8g2.drawStr(hdrX, 11, hdr);

  if (prioTag[0]) {
    u8g2.drawStr(rightMarginX - u8g2.getStrWidth(prioTag), 11, prioTag);
  }

  u8g2.drawHLine(3, 14, 122);

  u8g2.setFont(u8g2_font_6x10_tr);
  char lines[6][28] = {};
  bool truncated = false;
  int totalLines = wrapReminderLines(
    rem.message[0] ? rem.message : rawTitle,
    21,
    118,
    u8g2MeasureBridge,
    &u8g2,
    lines,
    6,
    truncated
  );

  int startLine = 0;
  int pageNum = 1;
  int totalPages = (totalLines > 3) ? 2 : 1;
  if (totalPages > 1) {
    unsigned long elapsed = nowMs - shownSinceMs;
    if (((elapsed / 3200UL) % 2) == 1) {
      startLine = 3;
      pageNum = 2;
    }
  }

  int shownCount = totalLines - startLine;
  if (shownCount > 3) shownCount = 3;
  int baseY = (shownCount <= 2) ? 29 : 25;

  for (int i = 0; i < shownCount; i++) {
    const char* ln = lines[startLine + i];
    int w = u8g2.getStrWidth(ln);
    int x = (w < 120) ? ((128 - w) / 2) : 4;
    u8g2.drawStr(x, baseY + i * 11, ln);
  }

  bool inv = ((nowMs / 900UL) % 2) == 1;
  u8g2.setFont(u8g2_font_5x7_tr);
  const char* prompt = "Touch to dismiss";
  int pw = u8g2.getStrWidth(prompt);
  int px = (totalPages > 1) ? 8 : ((128 - pw) / 2);

  if (inv) {
    u8g2.setDrawColor(1);
    u8g2.drawBox(4, 52, 120, 10);
    u8g2.setDrawColor(0);
    u8g2.drawStr(px, 60, prompt);
    if (totalPages > 1) {
      char pgTag[8];
      snprintf(pgTag, sizeof(pgTag), "%d/%d", pageNum, totalPages);
      u8g2.drawStr(106, 60, pgTag);
    }
    u8g2.setDrawColor(1);
  } else {
    u8g2.drawHLine(4, 51, 120);
    u8g2.drawStr(px, 60, prompt);
    if (totalPages > 1) {
      char pgTag[8];
      snprintf(pgTag, sizeof(pgTag), "%d/%d", pageNum, totalPages);
      u8g2.drawStr(106, 60, pgTag);
    }
  }

  u8g2.sendBuffer();
}

void drawReminderDismissAnim(U8G2& u8g2, unsigned long elapsedMs, ReminderCategory category, bool hasMoreQueued) {
  u8g2.clearBuffer();
  u8g2.setDrawColor(1);

  // Joyful happy winking/smiling CHITTI eyes at top
  u8g2.drawRBox(40, 6, 16, 16, 5);
  u8g2.drawRBox(72, 6, 16, 16, 5);
  u8g2.setDrawColor(0);
  u8g2.drawDisc(48, 25, 10);
  u8g2.drawDisc(80, 25, 10);
  u8g2.setDrawColor(1);

  if (category == REM_CAT_BIRTHDAY || category == REM_CAT_OCCASION) {
    bool pulse = ((elapsedMs / 180UL) % 2) == 0;
    drawSparkStar(u8g2, 22, 12, pulse);
    drawSparkStar(u8g2, 106, 12, !pulse);
  } else if (category == REM_CAT_WEDDING) {
    drawMiniHeart(u8g2, 22, 10);
    drawMiniHeart(u8g2, 106, 10);
  } else if (category == REM_CAT_FESTIVAL) {
    bool pulse = ((elapsedMs / 180UL) % 2) == 0;
    drawMiniDiya(u8g2, 22, 12, pulse);
    drawMiniDiya(u8g2, 106, 12, !pulse);
  } else if (category == REM_CAT_ALARM) {
    bool pulse = ((elapsedMs / 200UL) % 2) == 0;
    drawSparkStar(u8g2, 22, 12, pulse);
    drawSparkStar(u8g2, 106, 12, pulse);
  } else if (category == REM_CAT_WATER) {
    int dy = 18 - (int)((elapsedMs / 60UL) % 10);
    drawSmoothDroplet(u8g2, 22, dy);
    drawSmoothDroplet(u8g2, 106, dy);
  }

  const char* line1 = "Okay! Super!";
  const char* line2 = "Do it well!";
  if (category == REM_CAT_ALARM) {
    line1 = "Alarm stopped!";
    line2 = hasMoreQueued ? "Next reminder..." : "You're right on time";
  } else if (category == REM_CAT_BIRTHDAY) {
    line1 = "Okay! Super!";
    line2 = hasMoreQueued ? "Next celebration..." : "Wish your friend!";
  } else if (category == REM_CAT_WEDDING) {
    line1 = "Lovely!";
    line2 = hasMoreQueued ? "Next celebration..." : "Warm wishes!";
  } else if (category == REM_CAT_FESTIVAL) {
    line1 = "Happy Festival!";
    line2 = hasMoreQueued ? "Next celebration..." : "Celebrate joyfully!";
  } else if (category == REM_CAT_WATER) {
    line1 = "Refresh!";
    line2 = hasMoreQueued ? "Next reminder..." : "Water confirmed!";
  } else if (hasMoreQueued) {
    line2 = "Next reminder...";
  }

  u8g2.setFont(u8g2_font_helvB10_tr);
  u8g2.drawStr((128 - u8g2.getStrWidth(line1)) / 2, 41, line1);

  u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.drawStr((128 - u8g2.getStrWidth(line2)) / 2, 57, line2);

  u8g2.sendBuffer();
}
#endif
