#pragma once

#include <stdint.h>
#include <stddef.h>
#include <string.h>

#ifndef CHITTI_FIRMWARE_VERSION
  #define CHITTI_FIRMWARE_VERSION "4.5.0"
#endif

#ifndef CHITTI_REMINDER_PROTOCOL_VERSION
  #define CHITTI_REMINDER_PROTOCOL_VERSION 2
#endif

// Queue & storage capacities (fixed bounded memory, zero dynamic allocation)
static const size_t MAX_ACTIVE_REMINDERS      = 8;
static const size_t MAX_DISMISSED_HISTORY     = 24;
static const size_t MAX_PENDING_REM_EVENTS    = 16;
static const size_t MAX_REM_EVENTS_PER_SYNC   = 4;
static const size_t MAX_PENDING_WATER_OPS     = 12;
static const size_t MAX_WATER_OPS_PER_SYNC    = 4;
static const size_t MAX_OCCASION_ITEMS        = 4;

// Numeric priority mapping matching backend reminderStorageHelpers.js & validators.js:
//   4 = CRITICAL (highest priority, preempts 1..3)
//   3 = HIGH     (e.g. YEARLY_BIRTHDAY)
//   2 = NORMAL   (default reminder priority)
//   1 = LOW      (lowest priority)
enum ReminderPriority : uint8_t {
  REM_PRIO_LOW      = 1,
  REM_PRIO_NORMAL   = 2,
  REM_PRIO_HIGH     = 3,
  REM_PRIO_CRITICAL = 4
};

enum ReminderCategory : uint8_t {
  REM_CAT_CUSTOM   = 0,
  REM_CAT_WATER    = 1,
  REM_CAT_BIRTHDAY = 2,
  REM_CAT_OCCASION = 3,
  REM_CAT_ALARM    = 4,
  REM_CAT_WEDDING  = 5,
  REM_CAT_FESTIVAL = 6
};

enum ReminderAnimPreset : uint8_t {
  REM_ANIM_DEFAULT          = 0,
  REM_ANIM_BIRTHDAY_SPARK   = 1,
  REM_ANIM_WEDDING_HEARTS   = 2,
  REM_ANIM_FESTIVAL_LANTERN = 3,
  REM_ANIM_OCCASION_STAR    = 4,
  REM_ANIM_ALARM_PULSE      = 5,
  REM_ANIM_REMINDER_CARD    = 6,
  REM_ANIM_WATER_DROP       = 7
};

enum TextAlignMode : uint8_t {
  TXT_ALIGN_LEFT   = 0,
  TXT_ALIGN_CENTER = 1,
  TXT_ALIGN_RIGHT  = 2
};

enum TextSizeMode : uint8_t {
  TXT_SIZE_SMALL  = 0,
  TXT_SIZE_MEDIUM = 1,
  TXT_SIZE_LARGE  = 2,
  TXT_SIZE_XLARGE = 3
};

enum ReminderDisplayState : uint8_t {
  REM_STATE_IDLE      = 0,
  REM_STATE_QUEUED    = 1,
  REM_STATE_DISPLAYED = 2,
  REM_STATE_DISMISSED = 3,
  REM_STATE_SNOOZED   = 4,
  REM_STATE_EXPIRED   = 5
};

enum ReminderEventType : uint8_t {
  REM_EVT_NONE      = 0,
  REM_EVT_DISPLAYED = 1,
  REM_EVT_DISMISSED = 2
};

enum ReminderDismissSource : uint8_t {
  REM_DISMISS_TOUCH        = 1,
  REM_DISMISS_DASHBOARD    = 2,
  REM_DISMISS_AUTO_EXPIRED = 3
};

struct ReminderItem {
  char id[48];
  ReminderCategory category;
  ReminderAnimPreset animPreset;
  char schedTime[8];             // Optional "HH:MM" for alarms/events
  char title[24];
  char message[128];
  uint8_t priority;              // 1=Low, 2=Normal, 3=High, 4=Critical
  ReminderDisplayState state;
  bool sticky;
  char slotKey[32];
  uint32_t expiresAtSec;         // 0 = no auto-expiry
  uint32_t createdOrder;
  bool isServerSynced;
  bool active;
};

struct DismissedRecord {
  char id[48];
  char slotKey[32];
  uint32_t dismissedAtSec;
  bool valid;
};

struct ReminderSyncEvent {
  char reminderId[48];
  char slotKey[32];
  uint8_t eventType;             // ReminderEventType
  uint8_t dismissSource;         // ReminderDismissSource
  bool valid;
};

struct PendingWaterOp {
  char opId[44];
  int8_t delta;
  char waterDate[12];            // YYYY-MM-DD (Asia/Kolkata)
  uint32_t seq;
  bool valid;
};

struct HydrationConfigState {
  int32_t waterGoal;             // 1..50 (default 8)
  int32_t waterIntervalMinutes;  // 15..720 (default 60)
  int32_t waterStartHour;        // 0..23 (default 9)
  int32_t waterEndHour;          // 0..23 (default 21)
  bool waterReminderEnabled;     // default true
  bool persistentUntilTouch;     // default true
};

inline void safeCopyStr(char* dst, size_t dstSize, const char* src) {
  if (!dst || dstSize == 0) return;
  if (!src) {
    dst[0] = '\0';
    return;
  }
  strncpy(dst, src, dstSize - 1);
  dst[dstSize - 1] = '\0';
}

inline HydrationConfigState defaultHydrationConfig() {
  HydrationConfigState cfg;
  cfg.waterGoal = 8;
  cfg.waterIntervalMinutes = 60;
  cfg.waterStartHour = 9;
  cfg.waterEndHour = 21;
  cfg.waterReminderEnabled = true;
  cfg.persistentUntilTouch = true;
  return cfg;
}

inline const char* reminderCategoryLabel(ReminderCategory cat) {
  switch (cat) {
    case REM_CAT_WATER:    return "WATER";
    case REM_CAT_BIRTHDAY: return "BDAY";
    case REM_CAT_OCCASION: return "EVENT";
    case REM_CAT_ALARM:    return "ALARM";
    case REM_CAT_WEDDING:  return "WEDDING";
    case REM_CAT_FESTIVAL: return "FESTIVAL";
    default:               return "REMIND";
  }
}

inline ReminderAnimPreset defaultAnimForCategory(ReminderCategory cat) {
  switch (cat) {
    case REM_CAT_WATER:    return REM_ANIM_WATER_DROP;
    case REM_CAT_BIRTHDAY: return REM_ANIM_BIRTHDAY_SPARK;
    case REM_CAT_WEDDING:  return REM_ANIM_WEDDING_HEARTS;
    case REM_CAT_FESTIVAL: return REM_ANIM_FESTIVAL_LANTERN;
    case REM_CAT_OCCASION: return REM_ANIM_OCCASION_STAR;
    case REM_CAT_ALARM:    return REM_ANIM_ALARM_PULSE;
    default:               return REM_ANIM_REMINDER_CARD;
  }
}

inline ReminderAnimPreset effectiveReminderAnim(const ReminderItem& item) {
  return (item.animPreset != REM_ANIM_DEFAULT) ? item.animPreset : defaultAnimForCategory(item.category);
}

inline uint8_t clampReminderPriority(int p) {
  if (p < REM_PRIO_LOW) return REM_PRIO_LOW;
  if (p > REM_PRIO_CRITICAL) return REM_PRIO_CRITICAL;
  return (uint8_t)p;
}
