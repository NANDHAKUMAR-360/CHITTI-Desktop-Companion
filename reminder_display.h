#pragma once

#include "reminder_types.h"

#ifdef ARDUINO
#include <U8g2lib.h>
#endif

typedef int (*ReminderMeasureWidthFn)(const char* str, void* ctx);

// Word-wraps up to maxLines lines cleanly using an optional pixel width callback
// (defaults to character-count limit when measureFn is null for host unit tests).
int wrapReminderLines(
  const char* text,
  int maxCharsPerLine,
  int maxPxWidth,
  ReminderMeasureWidthFn measureFn,
  void* measureCtx,
  char linesOut[][28],
  int maxLines,
  bool& outHasMore
);

#ifdef ARDUINO
void drawReminderPage(U8G2& u8g2, const ReminderItem& rem, unsigned long nowMs, unsigned long shownSinceMs);
void drawWaterDropletAnimationFrame(U8G2& u8g2, unsigned long nowMs, unsigned long shownSinceMs, const char* promptText);
void drawReminderDismissAnim(U8G2& u8g2, unsigned long elapsedMs, ReminderCategory category, bool hasMoreQueued);
#endif
