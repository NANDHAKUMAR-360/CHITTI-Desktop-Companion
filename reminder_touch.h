#pragma once

#include <stdint.h>

// Clean touch state machine for PAGE_REMINDER physical dismissal.
// Handles deliberate touch detection, debounce, single-fire latching per touch,
// and complete isolation from normal FACE/CLOCK/WEATHER/WATERLOG gestures.
class ReminderTouchHandler {
public:
  ReminderTouchHandler();
  void reset();

  // Call every sensor poll while touchStable represents the debounced hardware touch state.
  // Returns true if this touch cycle is owned/consumed by PAGE_REMINDER dismissal
  // (meaning normal gesture state machine MUST skip tapSeq/holdLove/reunion for this touch).
  // Sets outShouldDismiss = true on the single frame that triggers dismissal.
  bool update(bool reminderActive, bool touchStable, unsigned long nowMs, bool& outShouldDismiss);

  bool isTouchConsumed() const { return consumedUntilRelease_; }

private:
  bool prevTouch_;
  bool activeOnPress_;
  bool dismissedThisTouch_;
  bool consumedUntilRelease_;
  unsigned long pressStartMs_;

  static const unsigned long DELIBERATE_HOLD_MS    = 180;
  static const unsigned long DELIBERATE_RELEASE_MS = 50;
};
