#include "reminder_touch.h"

ReminderTouchHandler::ReminderTouchHandler() {
  reset();
}

void ReminderTouchHandler::reset() {
  prevTouch_ = false;
  activeOnPress_ = false;
  dismissedThisTouch_ = false;
  consumedUntilRelease_ = false;
  pressStartMs_ = 0;
}

bool ReminderTouchHandler::update(bool reminderActive, bool touchStable, unsigned long nowMs, bool& outShouldDismiss) {
  outShouldDismiss = false;

  // Touch begins
  if (touchStable && !prevTouch_) {
    pressStartMs_ = nowMs;
    dismissedThisTouch_ = false;
    activeOnPress_ = reminderActive;
    consumedUntilRelease_ = reminderActive;
  }

  // While holding while reminder is active
  if (touchStable && activeOnPress_) {
    if (!dismissedThisTouch_ && (nowMs - pressStartMs_) >= DELIBERATE_HOLD_MS) {
      dismissedThisTouch_ = true;
      outShouldDismiss = true;
    }
  }

  // Touch release while reminder was active on press (deliberate quick tap)
  if (!touchStable && prevTouch_ && activeOnPress_) {
    if (!dismissedThisTouch_ && (nowMs - pressStartMs_) >= DELIBERATE_RELEASE_MS) {
      dismissedThisTouch_ = true;
      outShouldDismiss = true;
    }
  }

  bool consumed = consumedUntilRelease_;

  // Clear latch only after physical finger release so one long press never re-triggers
  // or leaks into normal FACE/tap gestures.
  if (!touchStable) {
    activeOnPress_ = false;
    dismissedThisTouch_ = false;
    consumedUntilRelease_ = false;
  }

  prevTouch_ = touchStable;
  return consumed || activeOnPress_;
}
