#include "reminder_manager.h"
#include <stdio.h>

ReminderManager::ReminderManager(INvsBackend* storageBackend)
  : storage_(storageBackend),
    pendingEventCount_(0),
    pendingWaterOpCount_(0),
    nextWaterOpSeq_(1),
    serverProtocolV2_(false),
    serverOccasionsSynced_(false),
    waterInitializedToday_(false),
    waterBootReconciled_(false),
    dirtyMeta_(false),
    dirtyQueue_(false),
    dirtyHist_(false),
    dirtyEvents_(false),
    dirtyWaterOps_(false) {
  meta_ = ReminderStorage::makeDefaultMeta();
  memset(pendingEvents_, 0, sizeof(pendingEvents_));
  memset(pendingWaterOps_, 0, sizeof(pendingWaterOps_));
  memset(waterDate_, 0, sizeof(waterDate_));
  memset(lastReportedDisplayedId_, 0, sizeof(lastReportedDisplayedId_));
  memset(lastReportedDisplayedSlot_, 0, sizeof(lastReportedDisplayedSlot_));
}

void ReminderManager::init(uint32_t nowEpochSec) {
  (void)nowEpochSec;
  ReminderItem loadedQ[MAX_ACTIVE_REMINDERS];
  DismissedRecord loadedH[MAX_DISMISSED_HISTORY];
  ReminderSyncEvent loadedE[MAX_PENDING_REM_EVENTS];
  PendingWaterOp loadedW[MAX_PENDING_WATER_OPS];
  size_t qCnt = 0, hCnt = 0, eCnt = 0, wCnt = 0;
  uint32_t loadedSeq = 1;
  char loadedDate[12] = "";

  bool loaded = storage_.loadAll(
    meta_,
    loadedQ, qCnt,
    loadedH, hCnt,
    loadedE, eCnt,
    loadedW, &wCnt,
    &loadedSeq, loadedDate, sizeof(loadedDate)
  );
  if (loaded) {
    queue_.loadFrom(loadedQ, qCnt);
    dismissed_.loadFrom(loadedH, hCnt);

    pendingEventCount_ = 0;
    memset(pendingEvents_, 0, sizeof(pendingEvents_));
    for (size_t i = 0; i < eCnt && pendingEventCount_ < MAX_PENDING_REM_EVENTS; i++) {
      if (loadedE[i].valid && loadedE[i].reminderId[0]) {
        pendingEvents_[pendingEventCount_++] = loadedE[i];
      }
    }

    pendingWaterOpCount_ = 0;
    memset(pendingWaterOps_, 0, sizeof(pendingWaterOps_));
    for (size_t i = 0; i < wCnt && pendingWaterOpCount_ < MAX_PENDING_WATER_OPS; i++) {
      if (loadedW[i].valid && loadedW[i].opId[0]) {
        pendingWaterOps_[pendingWaterOpCount_++] = loadedW[i];
      }
    }
    nextWaterOpSeq_ = (loadedSeq > 0) ? loadedSeq : 1;
    safeCopyStr(waterDate_, sizeof(waterDate_), loadedDate);

    // Ensure restored queue never contains anything recorded in dismissed history
    for (size_t i = 0; i < queue_.count();) {
      const ReminderItem& it = queue_.items()[i];
      if (dismissed_.isDismissed(it.id, it.slotKey)) {
        queue_.removeById(it.id);
        dirtyQueue_ = true;
      } else {
        i++;
      }
    }
  } else {
    queue_.clear();
    dismissed_.clear();
    pendingEventCount_ = 0;
    pendingWaterOpCount_ = 0;
    nextWaterOpSeq_ = 1;
    waterDate_[0] = '\0';
    meta_ = ReminderStorage::makeDefaultMeta();
  }

  // Reconcile displayed item across reboot cleanly
  const ReminderItem* disp = queue_.selectActive();
  if (disp) {
    safeCopyStr(meta_.activeReminderId, sizeof(meta_.activeReminderId), disp->id);
  } else {
    meta_.activeReminderId[0] = '\0';
  }
}

void ReminderManager::queueSyncEvent(const char* reminderId, const char* slotKey, ReminderEventType evt, ReminderDismissSource src) {
  if (!reminderId || !reminderId[0]) return;
  // Only server-originated IDs should generate Stage 7.4 sync events (skip local_* IDs)
  if (strncmp(reminderId, "local_", 6) == 0) return;

  const char* safeSlot = slotKey ? slotKey : "";

  for (size_t i = 0; i < pendingEventCount_; i++) {
    if (pendingEvents_[i].valid &&
        pendingEvents_[i].eventType == evt &&
        strcmp(pendingEvents_[i].reminderId, reminderId) == 0 &&
        strcmp(pendingEvents_[i].slotKey, safeSlot) == 0) {
      return; // Deduplicate identical unsent event
    }
  }

  if (pendingEventCount_ >= MAX_PENDING_REM_EVENTS) {
    // Drop oldest event to stay strictly bounded while keeping newest dismissal
    memmove(&pendingEvents_[0], &pendingEvents_[1], (MAX_PENDING_REM_EVENTS - 1) * sizeof(ReminderSyncEvent));
    pendingEventCount_ = MAX_PENDING_REM_EVENTS - 1;
  }

  ReminderSyncEvent& dst = pendingEvents_[pendingEventCount_++];
  memset(&dst, 0, sizeof(dst));
  safeCopyStr(dst.reminderId, sizeof(dst.reminderId), reminderId);
  safeCopyStr(dst.slotKey, sizeof(dst.slotKey), safeSlot);
  dst.eventType = (uint8_t)evt;
  dst.dismissSource = (uint8_t)src;
  dst.valid = true;
  dirtyEvents_ = true;
}

void ReminderManager::maybeRecordDisplayedEvent(const ReminderItem* active) {
  if (!active || !active->isServerSynced) return;
  if (strcmp(lastReportedDisplayedId_, active->id) == 0 &&
      strcmp(lastReportedDisplayedSlot_, active->slotKey) == 0) {
    return;
  }
  safeCopyStr(lastReportedDisplayedId_, sizeof(lastReportedDisplayedId_), active->id);
  safeCopyStr(lastReportedDisplayedSlot_, sizeof(lastReportedDisplayedSlot_), active->slotKey);
  queueSyncEvent(active->id, active->slotKey, REM_EVT_DISPLAYED, REM_DISMISS_TOUCH);
}

const ReminderItem* ReminderManager::evaluateActiveReminder(uint32_t nowEpochSec) {
  // Handle optional expiry ONLY if non-sticky OR explicit past server expiry (expiresAtSec > 0)
  // Sticky reminders (sticky == true) never auto-close unless explicitly expired/dismissed.
  bool expiredAny = false;
  if (nowEpochSec > 0) {
    for (size_t i = 0; i < queue_.count();) {
      const ReminderItem& it = queue_.items()[i];
      if (!it.sticky && it.expiresAtSec > 0 && nowEpochSec >= it.expiresAtSec) {
        char idCopy[48];
        char slotCopy[32];
        safeCopyStr(idCopy, sizeof(idCopy), it.id);
        safeCopyStr(slotCopy, sizeof(slotCopy), it.slotKey);
        queue_.removeById(idCopy);
        dismissed_.add(idCopy, slotCopy, nowEpochSec);
        if (it.isServerSynced) {
          queueSyncEvent(idCopy, slotCopy, REM_EVT_DISMISSED, REM_DISMISS_AUTO_EXPIRED);
        }
        expiredAny = true;
      } else {
        i++;
      }
    }
  }
  if (expiredAny) {
    dirtyQueue_ = true;
    dirtyHist_ = true;
  }

  const ReminderItem* prevDisp = queue_.getDisplayed();
  const ReminderItem* cur = queue_.selectActive();

  if (cur != prevDisp || (cur && strcmp(meta_.activeReminderId, cur->id) != 0)) {
    if (cur) safeCopyStr(meta_.activeReminderId, sizeof(meta_.activeReminderId), cur->id);
    else meta_.activeReminderId[0] = '\0';
    dirtyMeta_ = true;
    dirtyQueue_ = true;
  }

  if (cur) {
    maybeRecordDisplayedEvent(cur);
  }
  return cur;
}

QueueInsertResult ReminderManager::enqueueLocalReminder(
  const char* id,
  ReminderCategory cat,
  const char* title,
  const char* message,
  uint8_t priority,
  const char* slotKey,
  bool sticky,
  uint32_t nowEpochSec
) {
  (void)nowEpochSec;
  ReminderItem item = {};
  safeCopyStr(item.id, sizeof(item.id), id);
  item.category = cat;
  safeCopyStr(item.title, sizeof(item.title), title);
  safeCopyStr(item.message, sizeof(item.message), message);
  item.priority = clampReminderPriority(priority);
  item.state = REM_STATE_QUEUED;
  item.sticky = sticky;
  safeCopyStr(item.slotKey, sizeof(item.slotKey), slotKey);
  item.isServerSynced = false;
  item.active = true;

  QueueInsertResult res = queue_.upsert(item, dismissed_);
  if (res == Q_INSERT_ADDED || res == Q_INSERT_REPLACED_LOW || res == Q_INSERT_UPDATED) {
    dirtyQueue_ = true;
    evaluateActiveReminder(nowEpochSec);
  }
  return res;
}

void ReminderManager::incrementWaterCount(int32_t maxCap) {
  if (meta_.waterCount < maxCap) {
    meta_.waterCount++;
    waterInitializedToday_ = true;
    waterBootReconciled_ = true;
    dirtyMeta_ = true;
  }
}

void ReminderManager::setWaterCount(int32_t count) {
  if (count < 0) count = 0;
  if (count > 100) count = 100;
  if (meta_.waterCount != count) {
    meta_.waterCount = count;
    dirtyMeta_ = true;
  }
  waterInitializedToday_ = true;
  waterBootReconciled_ = true;
}

bool ReminderManager::logWaterOfflineSafe(int8_t delta, const char* customOpId, uint32_t nowEpochSec) {
  if (delta < 1 || delta > 10) return false;

  char generatedId[44] = "";
  const char* opIdToUse = customOpId;
  if (!opIdToUse || !opIdToUse[0]) {
    uint32_t seq = nextWaterOpSeq_++;
    unsigned long tag = (nowEpochSec > 0) ? (unsigned long)nowEpochSec : (unsigned long)seq;
    snprintf(generatedId, sizeof(generatedId), "w_%lu_%u", tag, (unsigned)seq);
    opIdToUse = generatedId;
  } else {
    for (size_t i = 0; i < pendingWaterOpCount_; i++) {
      if (pendingWaterOps_[i].valid && strcmp(pendingWaterOps_[i].opId, opIdToUse) == 0) {
        return false; // Duplicate opId already pending
      }
    }
  }

  int32_t nextCount = meta_.waterCount + (int32_t)delta;
  if (nextCount > 100) nextCount = 100;
  meta_.waterCount = nextCount;
  waterInitializedToday_ = true;
  dirtyMeta_ = true;

  // Bounded pending outbox: collapse oldest if full so offline intake is never silently dropped
  if (pendingWaterOpCount_ >= MAX_PENDING_WATER_OPS) {
    if (pendingWaterOps_[0].valid && pendingWaterOps_[1].valid &&
        strcmp(pendingWaterOps_[0].waterDate, pendingWaterOps_[1].waterDate) == 0) {
      int combined = (int)pendingWaterOps_[0].delta + (int)pendingWaterOps_[1].delta;
      if (combined <= 10) {
        pendingWaterOps_[1].delta = (int8_t)combined;
      }
    }
    memmove(&pendingWaterOps_[0], &pendingWaterOps_[1], (MAX_PENDING_WATER_OPS - 1) * sizeof(PendingWaterOp));
    pendingWaterOpCount_ = MAX_PENDING_WATER_OPS - 1;
  }

  PendingWaterOp& dst = pendingWaterOps_[pendingWaterOpCount_++];
  memset(&dst, 0, sizeof(dst));
  safeCopyStr(dst.opId, sizeof(dst.opId), opIdToUse);
  dst.delta = delta;
  safeCopyStr(dst.waterDate, sizeof(dst.waterDate), waterDate_);
  dst.seq = nextWaterOpSeq_;
  dst.valid = true;
  dirtyWaterOps_ = true;
  return true;
}

void ReminderManager::markWaterOpsSynced(const char (*ackedIds)[44], size_t ackedCount) {
  if (!ackedIds || ackedCount == 0 || pendingWaterOpCount_ == 0) return;

  size_t w = 0;
  bool removedAny = false;
  for (size_t i = 0; i < pendingWaterOpCount_; i++) {
    bool matched = false;
    for (size_t s = 0; s < ackedCount; s++) {
      if (pendingWaterOps_[i].valid && ackedIds[s][0] &&
          strcmp(pendingWaterOps_[i].opId, ackedIds[s]) == 0) {
        matched = true;
        break;
      }
    }
    if (matched) {
      removedAny = true;
    } else {
      if (w != i) pendingWaterOps_[w] = pendingWaterOps_[i];
      w++;
    }
  }

  if (removedAny) {
    pendingWaterOpCount_ = w;
    for (size_t i = pendingWaterOpCount_; i < MAX_PENDING_WATER_OPS; i++) {
      memset(&pendingWaterOps_[i], 0, sizeof(PendingWaterOp));
    }
    dirtyWaterOps_ = true;
  }
}

int32_t ReminderManager::pendingWaterDeltaForDate(const char* dateStr) const {
  int32_t sum = 0;
  for (size_t i = 0; i < pendingWaterOpCount_; i++) {
    if (!pendingWaterOps_[i].valid) continue;
    if (!dateStr || !dateStr[0] || !pendingWaterOps_[i].waterDate[0] ||
        strcmp(pendingWaterOps_[i].waterDate, dateStr) == 0) {
      sum += (int32_t)pendingWaterOps_[i].delta;
    }
  }
  return sum;
}

void ReminderManager::updateHydrationConfig(const HydrationConfigState& cfg) {
  HydrationConfigState clean = cfg;
  if (clean.waterGoal < 1 || clean.waterGoal > 50) clean.waterGoal = 8;
  if (clean.waterIntervalMinutes < 15 || clean.waterIntervalMinutes > 720) clean.waterIntervalMinutes = 60;
  if (clean.waterStartHour < 0 || clean.waterStartHour > 23) clean.waterStartHour = 9;
  if (clean.waterEndHour < 0 || clean.waterEndHour > 23) clean.waterEndHour = 21;
  if (clean.waterEndHour < clean.waterStartHour) {
    clean.waterStartHour = 9;
    clean.waterEndHour = 21;
  }
  bool changed = (
    meta_.hydration.waterGoal != clean.waterGoal ||
    meta_.hydration.waterIntervalMinutes != clean.waterIntervalMinutes ||
    meta_.hydration.waterStartHour != clean.waterStartHour ||
    meta_.hydration.waterEndHour != clean.waterEndHour ||
    meta_.hydration.waterReminderEnabled != clean.waterReminderEnabled ||
    meta_.hydration.persistentUntilTouch != clean.persistentUntilTouch
  );
  if (changed) {
    meta_.hydration = clean;
    dirtyMeta_ = true;
  }
}

bool ReminderManager::wasOccasionDoneForDay(int32_t year, int32_t yday) const {
  return meta_.lastOccasionDay == makeDayKey(year, yday);
}

void ReminderManager::markOccasionDismissedForDay(int32_t year, int32_t yday) {
  int32_t key = makeDayKey(year, yday);
  if (meta_.lastOccasionDay != key) {
    meta_.lastOccasionDay = key;
    dirtyMeta_ = true;
  }
}

void ReminderManager::onTimeTick(const struct tm& localTm, uint32_t nowEpochSec, bool nightNow, bool quietSuppression) {
  int32_t curYear = localTm.tm_year + 1900;
  int32_t curYday = localTm.tm_yday;

  char todayStr[12];
  unsigned yU = (unsigned)((curYear >= 0 && curYear <= 9999) ? curYear : 2026);
  unsigned mU = (unsigned)((localTm.tm_mon >= 0 && localTm.tm_mon <= 11) ? (localTm.tm_mon + 1) : 1);
  unsigned dU = (unsigned)((localTm.tm_mday >= 1 && localTm.tm_mday <= 31) ? localTm.tm_mday : 1);
  snprintf(todayStr, sizeof(todayStr), "%04u-%02u-%02u", yU % 10000U, mU % 100U, dU % 100U);

  // Daily water rollover using Asia/Kolkata local calendar date
  if (meta_.waterDay != curYday || meta_.waterYear != curYear ||
      (waterDate_[0] != '\0' && strcmp(waterDate_, todayStr) != 0)) {
    meta_.waterDay = curYday;
    meta_.waterYear = curYear;
    meta_.waterCount = pendingWaterDeltaForDate(todayStr);
    meta_.lastWaterSlotKey = -1;
    safeCopyStr(waterDate_, sizeof(waterDate_), todayStr);
    waterInitializedToday_ = true;
    dirtyMeta_ = true;
    dirtyWaterOps_ = true;
  } else {
    if (!waterDate_[0]) {
      safeCopyStr(waterDate_, sizeof(waterDate_), todayStr);
      dirtyWaterOps_ = true;
    }
    waterInitializedToday_ = true;
  }

  // Configurable local hydration schedule foundation
  const HydrationConfigState& hCfg = meta_.hydration;
  if (hCfg.waterReminderEnabled && !nightNow && !quietSuppression) {
    int hour = localTm.tm_hour;
    int minute = localTm.tm_min;
    bool inWindow = (hCfg.waterStartHour == hCfg.waterEndHour)
      ? (hour == hCfg.waterStartHour)
      : (hour >= hCfg.waterStartHour && hour < hCfg.waterEndHour);
    if (inWindow) {
      int minsSinceStart = (hour - hCfg.waterStartHour) * 60 + minute;
      int slotIdx = minsSinceStart / hCfg.waterIntervalMinutes;
      int slotStartMinOfDay = hCfg.waterStartHour * 60 + slotIdx * hCfg.waterIntervalMinutes;
      int slotHour = slotStartMinOfDay / 60;
      int slotMin = slotStartMinOfDay % 60;
      int32_t slotIntKey = curYday * 2400 + slotHour * 100 + slotMin;

      if (minsSinceStart >= 30 || hCfg.waterIntervalMinutes < 60 || hour > hCfg.waterStartHour) {
        if (meta_.lastWaterSlotKey != slotIntKey) {
          char slotStr[32];
          char remId[48];
          unsigned hU = (unsigned)((slotHour >= 0 && slotHour <= 23) ? slotHour : 0);
          unsigned minU = (unsigned)((slotMin >= 0 && slotMin <= 59) ? slotMin : 0);
          snprintf(slotStr, sizeof(slotStr), "%04u-%02u-%02u_%02u%02u",
                   yU % 10000U, mU % 100U, dU % 100U, hU % 100U, minU % 100U);
          snprintf(remId, sizeof(remId), "local_water_%04u%02u%02u_%02u%02u",
                   yU % 10000U, mU % 100U, dU % 100U, hU % 100U, minU % 100U);

          meta_.lastWaterSlotKey = slotIntKey;
          dirtyMeta_ = true;

          if (hCfg.persistentUntilTouch) {
            char msg[128];
            snprintf(msg, sizeof(msg), "Drink a glass of water (%ld/%ld today)",
                     (long)meta_.waterCount, (long)hCfg.waterGoal);
            enqueueLocalReminder(
              remId,
              REM_CAT_WATER,
              "Hydration Reminder",
              msg,
              REM_PRIO_NORMAL,
              slotStr,
              true,
              nowEpochSec
            );
          }
        }
      }
    }
  }
}

void ReminderManager::applyServerSync(const ParsedServerSync& syncData, const struct tm* localTm, uint32_t nowEpochSec) {
  // 1. Acknowledge offline water ops applied by backend FIRST so remaining pendingDelta is exact
  if (syncData.ackedWaterOpCount > 0) {
    markWaterOpsSynced(syncData.ackedWaterOpIds, syncData.ackedWaterOpCount);
  }

  // 2. Apply validated hydration configuration (completely isolated from intake count)
  if (syncData.hasHydrationConfig) {
    updateHydrationConfig(syncData.hydration);
  }

  char todayStr[12] = "";
  if (localTm && localTm->tm_year >= 124) {
    unsigned yU = (unsigned)(localTm->tm_year + 1900);
    unsigned mU = (unsigned)(localTm->tm_mon + 1);
    unsigned dU = (unsigned)(localTm->tm_mday);
    snprintf(todayStr, sizeof(todayStr), "%04u-%02u-%02u", yU % 10000U, mU % 100U, dU % 100U);
  } else if (waterDate_[0]) {
    safeCopyStr(todayStr, sizeof(todayStr), waterDate_);
  } else if (syncData.serverWaterDate[0]) {
    safeCopyStr(todayStr, sizeof(todayStr), syncData.serverWaterDate);
  }

  // 3. Reconcile water intake safely without blind overwrites or double-counting
  if (syncData.hasServerWater) {
    if (syncData.serverWaterDate[0]) {
      const char* effectiveDate = todayStr[0] ? todayStr : syncData.serverWaterDate;
      if (strcmp(syncData.serverWaterDate, effectiveDate) == 0) {
        int32_t pendingDelta = pendingWaterDeltaForDate(effectiveDate);
        int32_t reconciled = syncData.serverWaterCount + pendingDelta;
        if (reconciled < 0) reconciled = 0;
        if (reconciled > 100) reconciled = 100;

        if (!waterDate_[0] || strcmp(waterDate_, effectiveDate) != 0) {
          safeCopyStr(waterDate_, sizeof(waterDate_), effectiveDate);
          dirtyWaterOps_ = true;
        }
        if (localTm && (meta_.waterDay != localTm->tm_yday || meta_.waterYear != (localTm->tm_year + 1900))) {
          meta_.waterDay = localTm->tm_yday;
          meta_.waterYear = localTm->tm_year + 1900;
          dirtyMeta_ = true;
        }
        if (meta_.waterCount != reconciled) {
          meta_.waterCount = reconciled;
          dirtyMeta_ = true;
        }
        waterInitializedToday_ = true;
      }
    } else if (!waterBootReconciled_) {
      // Legacy fallback when server only exposed device.status.waterCount without waterDate
      if (meta_.waterCount == 0 && syncData.serverWaterCount > 0) {
        meta_.waterCount = syncData.serverWaterCount;
        dirtyMeta_ = true;
      }
      if (!syncData.hasHydrationConfig &&
          syncData.serverWaterGoal >= 1 && syncData.serverWaterGoal <= 50 &&
          meta_.hydration.waterGoal == 8 && syncData.serverWaterGoal != 8) {
        meta_.hydration.waterGoal = syncData.serverWaterGoal;
        dirtyMeta_ = true;
      }
      if (localTm && meta_.waterDay < 0) {
        meta_.waterDay = localTm->tm_yday;
        meta_.waterYear = localTm->tm_year + 1900;
        waterInitializedToday_ = true;
        dirtyMeta_ = true;
      }
    }
    waterBootReconciled_ = true;
  }

  // 4. Reconcile Stage 7.7 occasionReminders (today's birthdays/special days from backend calendar)
  if (syncData.hasOccasions) {
    serverOccasionsSynced_ = true;
    for (size_t i = 0; i < syncData.occasionCount; i++) {
      const ReminderItem& occ = syncData.occasions[i];
      if (!occ.id[0]) continue;
      if (todayStr[0] && occ.slotKey[0] && strcmp(occ.slotKey, todayStr) != 0) {
        continue; // Do not pop non-today preview dates prematurely
      }
      QueueInsertResult res = queue_.upsert(occ, dismissed_);
      if (res == Q_INSERT_ADDED || res == Q_INSERT_REPLACED_LOW || res == Q_INSERT_UPDATED) {
        dirtyQueue_ = true;
      }
    }
  }

  // Only prune server-synced reminder queue items when server explicitly spoke protocol v2
  if (!syncData.hasReminderProtocolV2) {
    if (syncData.hasOccasions) {
      evaluateActiveReminder(nowEpochSec);
    }
    return;
  }
  serverProtocolV2_ = true;

  for (size_t i = 0; i < queue_.count();) {
    const ReminderItem& cur = queue_.items()[i];
    if (cur.isServerSynced) {
      bool stillPresent = false;
      for (size_t j = 0; j < syncData.itemCount; j++) {
        if (strcmp(cur.id, syncData.items[j].id) == 0) {
          stillPresent = true;
          break;
        }
      }
      if (!stillPresent) {
        queue_.removeById(cur.id);
        dirtyQueue_ = true;
        continue;
      }
    }
    i++;
  }

  for (size_t i = 0; i < syncData.itemCount; i++) {
    const ReminderItem& srv = syncData.items[i];

    bool pendingDismiss = false;
    for (size_t p = 0; p < pendingEventCount_; p++) {
      if (pendingEvents_[p].valid &&
          pendingEvents_[p].eventType == REM_EVT_DISMISSED &&
          strcmp(pendingEvents_[p].reminderId, srv.id) == 0 &&
          strcmp(pendingEvents_[p].slotKey, srv.slotKey) == 0) {
        pendingDismiss = true;
        break;
      }
    }
    if (pendingDismiss) continue;

    QueueInsertResult res = queue_.upsert(srv, dismissed_);
    if (res == Q_INSERT_ADDED || res == Q_INSERT_REPLACED_LOW || res == Q_INSERT_UPDATED) {
      dirtyQueue_ = true;
    }
  }

  evaluateActiveReminder(nowEpochSec);
}

void ReminderManager::markEventsSynced(const ReminderSyncEvent* sentEvents, size_t sentCount) {
  if (!sentEvents || sentCount == 0 || pendingEventCount_ == 0) return;

  size_t w = 0;
  bool removedAny = false;
  for (size_t i = 0; i < pendingEventCount_; i++) {
    bool matched = false;
    for (size_t s = 0; s < sentCount; s++) {
      if (pendingEvents_[i].valid &&
          pendingEvents_[i].eventType == sentEvents[s].eventType &&
          strcmp(pendingEvents_[i].reminderId, sentEvents[s].reminderId) == 0 &&
          strcmp(pendingEvents_[i].slotKey, sentEvents[s].slotKey) == 0) {
        matched = true;
        break;
      }
    }
    if (matched) {
      removedAny = true;
    } else {
      if (w != i) pendingEvents_[w] = pendingEvents_[i];
      w++;
    }
  }

  if (removedAny) {
    pendingEventCount_ = w;
    for (size_t i = pendingEventCount_; i < MAX_PENDING_REM_EVENTS; i++) {
      memset(&pendingEvents_[i], 0, sizeof(ReminderSyncEvent));
    }
    dirtyEvents_ = true;
  }
}

bool ReminderManager::dismissActiveReminder(ReminderDismissSource source, uint32_t nowEpochSec, ReminderItem* outDismissed) {
  ReminderItem removed = {};
  if (!queue_.dismissDisplayed(dismissed_, nowEpochSec, &removed)) {
    return false;
  }

  if (outDismissed) *outDismissed = removed;
  dirtyQueue_ = true;
  dirtyHist_ = true;
  dirtyMeta_ = true;

  // Stage 7.7 Real-Life Requirement: Physical touch on a sticky WATER reminder
  // confirms the user drank water (+1 glass once per reminder occurrence).
  // Dashboard dismissal or non-water reminders NEVER increment waterCount.
  if (removed.category == REM_CAT_WATER && source == REM_DISMISS_TOUCH) {
    char rawOp[44] = "";
    const char* keyPart = removed.slotKey[0] ? removed.slotKey : removed.id;
    snprintf(rawOp, sizeof(rawOp), "wrem_%.38s", keyPart);
    for (size_t i = 0; rawOp[i] != '\0'; i++) {
      char c = rawOp[i];
      bool ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
                c == '_' || c == '.' || c == ':' || c == '-';
      if (!ok) rawOp[i] = '_';
    }
    logWaterOfflineSafe(1, rawOp, nowEpochSec);
  }

  if (removed.isServerSynced) {
    queueSyncEvent(removed.id, removed.slotKey, REM_EVT_DISMISSED, source);
  }

  lastReportedDisplayedId_[0] = '\0';
  lastReportedDisplayedSlot_[0] = '\0';
  evaluateActiveReminder(nowEpochSec);
  return true;
}

bool ReminderManager::dismissReminderById(const char* id, const char* slotKey, ReminderDismissSource source, uint32_t nowEpochSec) {
  bool wasServer = false;
  const ReminderItem* items = queue_.items();
  for (size_t i = 0; i < queue_.count(); i++) {
    if (strcmp(items[i].id, id) == 0) {
      wasServer = items[i].isServerSynced;
      break;
    }
  }

  bool removed = queue_.dismissById(id, slotKey, dismissed_, nowEpochSec);
  if (removed) {
    dirtyQueue_ = true;
    dirtyHist_ = true;
    if (wasServer) {
      queueSyncEvent(id, slotKey, REM_EVT_DISMISSED, source);
    }
    evaluateActiveReminder(nowEpochSec);
  }
  return removed;
}

bool ReminderManager::shouldWakeForReminder(const ReminderItem& item, bool nightNow, bool quietSuppression) const {
  if (item.priority >= REM_PRIO_CRITICAL) return true;
  if (quietSuppression || nightNow) {
    // Respect quiet/night sleep: do not unexpectedly wake for low/normal reminders at night
    return false;
  }
  return item.priority >= REM_PRIO_NORMAL;
}

const char* ReminderManager::activeServerReminderId() const {
  const ReminderItem* cur = queue_.getDisplayed();
  if (!cur || !cur->isServerSynced) return "";
  return cur->id;
}

bool ReminderManager::shouldSkipDuplicateCustomText(const char* title, const char* text) const {
  if (!serverProtocolV2_) return false;
  return queue_.matchesText(title, text);
}

void ReminderManager::flushDirtyToNvs() {
  if (dirtyMeta_) {
    if (storage_.saveMeta(meta_)) dirtyMeta_ = false;
  }
  if (dirtyQueue_) {
    if (storage_.saveQueue(queue_.items(), queue_.count())) dirtyQueue_ = false;
  }
  if (dirtyHist_) {
    if (storage_.saveHistory(dismissed_.records(), dismissed_.count())) dirtyHist_ = false;
  }
  if (dirtyEvents_) {
    if (storage_.saveEvents(pendingEvents_, pendingEventCount_)) dirtyEvents_ = false;
  }
  if (dirtyWaterOps_) {
    if (storage_.saveWaterOps(pendingWaterOps_, pendingWaterOpCount_, nextWaterOpSeq_, waterDate_)) {
      dirtyWaterOps_ = false;
    }
  }
}
