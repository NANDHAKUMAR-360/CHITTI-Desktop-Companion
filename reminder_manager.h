#pragma once

#include "reminder_queue.h"
#include "reminder_storage.h"
#include "reminder_sync.h"
#include <time.h>

class ReminderManager {
public:
  explicit ReminderManager(INvsBackend* storageBackend = nullptr);

  void init(uint32_t nowEpochSec);

  // Boot & daily clock maintenance (water rollover, configurable water slots, birthdays/occasions)
  void onTimeTick(const struct tm& localTm, uint32_t nowEpochSec, bool nightNow, bool quietSuppression);

  // Explicit water logging (only when user logs intake via touch 3-tap, serial 'b', or LOG_WATER)
  void incrementWaterCount(int32_t maxCap = 30);
  void setWaterCount(int32_t count);
  bool logWaterOfflineSafe(int8_t delta = 1, const char* customOpId = nullptr, uint32_t nowEpochSec = 0);
  void markWaterOpsSynced(const char (*ackedIds)[44], size_t ackedCount);
  int32_t pendingWaterDeltaForDate(const char* dateStr) const;

  // Hydration config updates (e.g., from NVS or backend sync)
  void updateHydrationConfig(const HydrationConfigState& cfg);

  // Enqueues local persistent reminder (water, birthday, occasion)
  QueueInsertResult enqueueLocalReminder(
    const char* id,
    ReminderCategory cat,
    const char* title,
    const char* message,
    uint8_t priority,
    const char* slotKey,
    bool sticky,
    uint32_t nowEpochSec
  );

  // Reconciles incoming Stage 7.4 server reminders cleanly while respecting local dismissals
  void applyServerSync(const ParsedServerSync& syncData, const struct tm* localTm, uint32_t nowEpochSec);

  // Marks pending outbox events acknowledged by a 200 OK backend sync
  void markEventsSynced(const ReminderSyncEvent* sentEvents, size_t sentCount);

  // Physical touch dismissal (or explicit authorized command dismissal)
  bool dismissActiveReminder(ReminderDismissSource source, uint32_t nowEpochSec, ReminderItem* outDismissed = nullptr);
  bool dismissReminderById(const char* id, const char* slotKey, ReminderDismissSource source, uint32_t nowEpochSec);

  // Marks displayed transition & queues DISPLAYED sync event once per displayed reminder
  const ReminderItem* evaluateActiveReminder(uint32_t nowEpochSec);

  // Flush dirty state to NVS safely (writes only changed sections, never every frame)
  void flushDirtyToNvs();

  // Wake policy helper: determines if queued/active reminder should wake a sleeping OLED
  bool shouldWakeForReminder(const ReminderItem& item, bool nightNow, bool quietSuppression) const;

  // Read accessors
  const ReminderItem* getDisplayed() const { return queue_.getDisplayed(); }
  bool hasActiveReminder() const { return queue_.getDisplayed() != nullptr; }
  bool hasAnyQueued() const { return queue_.count() > 0; }
  bool isServerProtocolV2Active() const { return serverProtocolV2_; }
  bool isServerOccasionsSynced() const { return serverOccasionsSynced_; }
  bool isWaterInitializedToday() const { return waterInitializedToday_; }
  bool isWaterBootReconciled() const { return waterBootReconciled_; }

  int32_t waterCount() const { return meta_.waterCount; }
  int32_t waterGoal() const { return meta_.hydration.waterGoal; }
  const char* waterDate() const { return waterDate_; }
  const HydrationConfigState& hydrationConfig() const { return meta_.hydration; }
  int32_t lastWaterSlotKey() const { return meta_.lastWaterSlotKey; }
  int32_t lastOccasionDay() const { return meta_.lastOccasionDay; }

  const ReminderQueue& queue() const { return queue_; }
  const DismissedHistory& dismissedHistory() const { return dismissed_; }
  size_t pendingEventCount() const { return pendingEventCount_; }
  const ReminderSyncEvent* pendingEvents() const { return pendingEvents_; }
  size_t pendingWaterOpCount() const { return pendingWaterOpCount_; }
  const PendingWaterOp* pendingWaterOps() const { return pendingWaterOps_; }
  const char* activeServerReminderId() const;

  bool shouldSkipDuplicateCustomText(const char* title, const char* text) const;

  // Marks birthday/occasion celebration slot shown today so reboot will not repeat it
  void markOccasionDismissedForDay(int32_t year, int32_t yday);
  bool wasOccasionDoneForDay(int32_t year, int32_t yday) const;

  // Helper exposed for testing
  static int32_t makeDayKey(int32_t year, int32_t yday) { return year * 1000 + yday; }

private:
  ReminderStorage storage_;
  PersistedMeta meta_;
  ReminderQueue queue_;
  DismissedHistory dismissed_;
  ReminderSyncEvent pendingEvents_[MAX_PENDING_REM_EVENTS];
  size_t pendingEventCount_;
  PendingWaterOp pendingWaterOps_[MAX_PENDING_WATER_OPS];
  size_t pendingWaterOpCount_;
  uint32_t nextWaterOpSeq_;
  char waterDate_[12];

  char lastReportedDisplayedId_[48];
  char lastReportedDisplayedSlot_[32];
  bool serverProtocolV2_;
  bool serverOccasionsSynced_;
  bool waterInitializedToday_;
  bool waterBootReconciled_;

  bool dirtyMeta_;
  bool dirtyQueue_;
  bool dirtyHist_;
  bool dirtyEvents_;
  bool dirtyWaterOps_;

  void queueSyncEvent(const char* reminderId, const char* slotKey, ReminderEventType evt, ReminderDismissSource src);
  void maybeRecordDisplayedEvent(const ReminderItem* active);
  static bool eqDayDateStr(const struct tm& tmVal, const char* slotKeyPrefix);
};
