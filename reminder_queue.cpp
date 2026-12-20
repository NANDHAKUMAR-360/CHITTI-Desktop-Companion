#include "reminder_queue.h"

DismissedHistory::DismissedHistory() {
  clear();
}

void DismissedHistory::clear() {
  memset(records_, 0, sizeof(records_));
  count_ = 0;
  writeIdx_ = 0;
}

void DismissedHistory::add(const char* id, const char* slotKey, uint32_t nowEpochSec) {
  if (!id || !id[0]) return;
  const char* safeSlot = slotKey ? slotKey : "";

  for (size_t i = 0; i < count_; i++) {
    if (records_[i].valid &&
        strcmp(records_[i].id, id) == 0 &&
        strcmp(records_[i].slotKey, safeSlot) == 0) {
      records_[i].dismissedAtSec = nowEpochSec;
      return;
    }
  }

  DismissedRecord rec = {};
  safeCopyStr(rec.id, sizeof(rec.id), id);
  safeCopyStr(rec.slotKey, sizeof(rec.slotKey), safeSlot);
  rec.dismissedAtSec = nowEpochSec;
  rec.valid = true;

  records_[writeIdx_] = rec;
  writeIdx_ = (writeIdx_ + 1) % MAX_DISMISSED_HISTORY;
  if (count_ < MAX_DISMISSED_HISTORY) count_++;
}

bool DismissedHistory::isDismissed(const char* id, const char* slotKey) const {
  if (!id || !id[0]) return false;
  const char* safeSlot = slotKey ? slotKey : "";

  for (size_t i = 0; i < count_; i++) {
    if (!records_[i].valid) continue;
    if (strcmp(records_[i].id, id) != 0) continue;

    // A new recurrence slotKey is genuinely allowed to appear again;
    // identical slotKey (or empty/non-slotted one-time reminder) stays dismissed.
    if (strcmp(records_[i].slotKey, safeSlot) == 0) {
      return true;
    }
  }
  return false;
}

void DismissedHistory::loadFrom(const DismissedRecord* src, size_t cnt) {
  clear();
  if (!src) return;
  size_t limit = (cnt > MAX_DISMISSED_HISTORY) ? MAX_DISMISSED_HISTORY : cnt;
  for (size_t i = 0; i < limit; i++) {
    if (!src[i].valid || !src[i].id[0]) continue;
    records_[count_] = src[i];
    records_[count_].id[sizeof(records_[count_].id) - 1] = '\0';
    records_[count_].slotKey[sizeof(records_[count_].slotKey) - 1] = '\0';
    count_++;
  }
  writeIdx_ = count_ % MAX_DISMISSED_HISTORY;
}

// =====================================================
// ReminderQueue
// =====================================================
ReminderQueue::ReminderQueue() {
  clear();
}

void ReminderQueue::clear() {
  memset(items_, 0, sizeof(items_));
  count_ = 0;
  nextOrder_ = 1;
}

int ReminderQueue::findIndexById(const char* id) const {
  if (!id || !id[0]) return -1;
  for (size_t i = 0; i < count_; i++) {
    if (items_[i].active && strcmp(items_[i].id, id) == 0) return (int)i;
  }
  return -1;
}

int ReminderQueue::findDisplayedIndex() const {
  for (size_t i = 0; i < count_; i++) {
    if (items_[i].active && items_[i].state == REM_STATE_DISPLAYED) return (int)i;
  }
  return -1;
}

int ReminderQueue::findHighestPriorityQueuedIndex() const {
  int bestIdx = -1;
  for (size_t i = 0; i < count_; i++) {
    if (!items_[i].active || items_[i].state != REM_STATE_QUEUED) continue;
    if (bestIdx < 0) {
      bestIdx = (int)i;
      continue;
    }
    if (items_[i].priority > items_[bestIdx].priority) {
      bestIdx = (int)i;
    } else if (items_[i].priority == items_[bestIdx].priority &&
               items_[i].createdOrder < items_[bestIdx].createdOrder) {
      bestIdx = (int)i;
    }
  }
  return bestIdx;
}

int ReminderQueue::findLowestNonDisplayedIndex() const {
  int worstIdx = -1;
  for (size_t i = 0; i < count_; i++) {
    if (!items_[i].active || items_[i].state == REM_STATE_DISPLAYED) continue;
    if (worstIdx < 0) {
      worstIdx = (int)i;
      continue;
    }
    if (items_[i].priority < items_[worstIdx].priority) {
      worstIdx = (int)i;
    } else if (items_[i].priority == items_[worstIdx].priority &&
               items_[i].createdOrder > items_[worstIdx].createdOrder) {
      worstIdx = (int)i;
    }
  }
  return worstIdx;
}

bool ReminderQueue::containsId(const char* id) const {
  return findIndexById(id) >= 0;
}

bool ReminderQueue::containsSlotKey(const char* slotKey, ReminderCategory cat) const {
  if (!slotKey || !slotKey[0]) return false;
  for (size_t i = 0; i < count_; i++) {
    if (items_[i].active && items_[i].category == cat && strcmp(items_[i].slotKey, slotKey) == 0) {
      return true;
    }
  }
  return false;
}

bool ReminderQueue::matchesText(const char* title, const char* text) const {
  if (!title && !text) return false;
  for (size_t i = 0; i < count_; i++) {
    if (!items_[i].active) continue;
    if (text && text[0] && strcmp(items_[i].message, text) == 0) {
      if (!title || !title[0] || strcmp(items_[i].title, title) == 0) {
        return true;
      }
    }
  }
  return false;
}

QueueInsertResult ReminderQueue::upsert(const ReminderItem& raw, const DismissedHistory& dismissed) {
  if (!raw.id[0]) return Q_INSERT_INVALID;

  if (dismissed.isDismissed(raw.id, raw.slotKey)) {
    return Q_INSERT_ALREADY_DISMISSED;
  }

  ReminderItem clean = raw;
  clean.id[sizeof(clean.id) - 1] = '\0';
  clean.title[sizeof(clean.title) - 1] = '\0';
  clean.message[sizeof(clean.message) - 1] = '\0';
  clean.slotKey[sizeof(clean.slotKey) - 1] = '\0';
  clean.priority = clampReminderPriority(clean.priority);
  clean.active = true;
  if (clean.state == REM_STATE_IDLE) {
    clean.state = REM_STATE_QUEUED;
  }

  int existingIdx = findIndexById(clean.id);
  if (existingIdx >= 0) {
    // Update fields without dropping current DISPLAYED status or resetting order
    ReminderDisplayState preservedState = items_[existingIdx].state;
    uint32_t preservedOrder = items_[existingIdx].createdOrder;
    items_[existingIdx] = clean;
    items_[existingIdx].createdOrder = preservedOrder;
    if (preservedState == REM_STATE_DISPLAYED) {
      items_[existingIdx].state = REM_STATE_DISPLAYED;
    } else if (clean.state == REM_STATE_DISPLAYED && findDisplayedIndex() >= 0) {
      items_[existingIdx].state = REM_STATE_QUEUED;
    }
    return Q_INSERT_UPDATED;
  }

  if (clean.slotKey[0]) {
    for (size_t i = 0; i < count_; i++) {
      if (!items_[i].active) continue;
      if (items_[i].category == clean.category && strcmp(items_[i].slotKey, clean.slotKey) == 0) {
        if (clean.category == REM_CAT_WATER ||
            (strcmp(items_[i].title, clean.title) == 0 && strcmp(items_[i].message, clean.message) == 0)) {
          return Q_INSERT_DUP_SLOT;
        }
      }
    }
  }

  // If server reports item already DISPLAYED but another higher/equal item is DISPLAYED locally,
  // normalize incoming state to QUEUED so preemption rules pick the true active item cleanly.
  if (clean.state == REM_STATE_DISPLAYED && findDisplayedIndex() >= 0) {
    clean.state = REM_STATE_QUEUED;
  }

  clean.createdOrder = nextOrder_++;

  if (count_ < MAX_ACTIVE_REMINDERS) {
    items_[count_++] = clean;
    return Q_INSERT_ADDED;
  }

  // Queue is at capacity (8): only displace a STRICTLY lower-priority non-displayed entry.
  int lowestIdx = findLowestNonDisplayedIndex();
  if (lowestIdx >= 0 && clean.priority > items_[lowestIdx].priority) {
    items_[lowestIdx] = clean;
    return Q_INSERT_REPLACED_LOW;
  }

  return Q_INSERT_FULL;
}

bool ReminderQueue::removeById(const char* id) {
  int idx = findIndexById(id);
  if (idx < 0) return false;
  for (size_t i = (size_t)idx; i + 1 < count_; i++) {
    items_[i] = items_[i + 1];
  }
  if (count_ > 0) {
    count_--;
    memset(&items_[count_], 0, sizeof(ReminderItem));
  }
  return true;
}

const ReminderItem* ReminderQueue::getDisplayed() const {
  int idx = findDisplayedIndex();
  return (idx >= 0) ? &items_[idx] : nullptr;
}

const ReminderItem* ReminderQueue::selectActive() {
  int curIdx = findDisplayedIndex();
  int bestQueuedIdx = findHighestPriorityQueuedIndex();

  if (curIdx >= 0) {
    // Preemption policy: strictly higher priority preempts without discarding current item!
    if (bestQueuedIdx >= 0 && items_[bestQueuedIdx].priority > items_[curIdx].priority) {
      items_[curIdx].state = REM_STATE_QUEUED;
      items_[bestQueuedIdx].state = REM_STATE_DISPLAYED;
      return &items_[bestQueuedIdx];
    }
    return &items_[curIdx];
  }

  if (bestQueuedIdx >= 0) {
    items_[bestQueuedIdx].state = REM_STATE_DISPLAYED;
    return &items_[bestQueuedIdx];
  }

  return nullptr;
}

bool ReminderQueue::dismissDisplayed(DismissedHistory& dismissed, uint32_t nowEpochSec, ReminderItem* outDismissed) {
  int idx = findDisplayedIndex();
  if (idx < 0) return false;
  ReminderItem removed = items_[idx];
  dismissed.add(removed.id, removed.slotKey, nowEpochSec);
  if (outDismissed) *outDismissed = removed;
  removeById(removed.id);
  return true;
}

bool ReminderQueue::dismissById(const char* id, const char* slotKey, DismissedHistory& dismissed, uint32_t nowEpochSec) {
  if (!id || !id[0]) return false;
  int idx = findIndexById(id);
  const char* effectiveSlot = (idx >= 0 && items_[idx].slotKey[0]) ? items_[idx].slotKey : (slotKey ? slotKey : "");
  dismissed.add(id, effectiveSlot, nowEpochSec);
  if (idx >= 0) {
    removeById(id);
    return true;
  }
  return false;
}

void ReminderQueue::compact() {
  size_t w = 0;
  for (size_t r = 0; r < count_ && r < MAX_ACTIVE_REMINDERS; r++) {
    if (items_[r].active && items_[r].id[0]) {
      if (w != r) items_[w] = items_[r];
      w++;
    }
  }
  count_ = w;
  for (size_t i = count_; i < MAX_ACTIVE_REMINDERS; i++) {
    memset(&items_[i], 0, sizeof(ReminderItem));
  }
}

void ReminderQueue::loadFrom(const ReminderItem* src, size_t cnt) {
  clear();
  if (!src) return;
  size_t limit = (cnt > MAX_ACTIVE_REMINDERS) ? MAX_ACTIVE_REMINDERS : cnt;
  uint32_t maxOrder = 0;
  for (size_t i = 0; i < limit; i++) {
    if (!src[i].active || !src[i].id[0]) continue;
    ReminderItem item = src[i];
    item.id[sizeof(item.id) - 1] = '\0';
    item.title[sizeof(item.title) - 1] = '\0';
    item.message[sizeof(item.message) - 1] = '\0';
    item.slotKey[sizeof(item.slotKey) - 1] = '\0';
    item.priority = clampReminderPriority(item.priority);
    if (item.state != REM_STATE_QUEUED && item.state != REM_STATE_DISPLAYED) {
      item.state = REM_STATE_QUEUED;
    }
    if (item.createdOrder > maxOrder) maxOrder = item.createdOrder;
    items_[count_++] = item;
  }
  nextOrder_ = maxOrder + 1;
}
