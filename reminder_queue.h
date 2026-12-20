#pragma once

#include "reminder_types.h"

enum QueueInsertResult : uint8_t {
  Q_INSERT_INVALID = 0,
  Q_INSERT_ALREADY_DISMISSED,
  Q_INSERT_DUP_SLOT,
  Q_INSERT_UPDATED,
  Q_INSERT_ADDED,
  Q_INSERT_REPLACED_LOW,
  Q_INSERT_FULL
};

class DismissedHistory {
public:
  DismissedHistory();
  void clear();
  void add(const char* id, const char* slotKey, uint32_t nowEpochSec);
  bool isDismissed(const char* id, const char* slotKey) const;
  size_t count() const { return count_; }
  const DismissedRecord* records() const { return records_; }
  void loadFrom(const DismissedRecord* src, size_t cnt);

private:
  DismissedRecord records_[MAX_DISMISSED_HISTORY];
  size_t count_;
  size_t writeIdx_;
};

class ReminderQueue {
public:
  ReminderQueue();
  void clear();

  QueueInsertResult upsert(const ReminderItem& item, const DismissedHistory& dismissed);
  bool removeById(const char* id);
  const ReminderItem* selectActive();
  const ReminderItem* getDisplayed() const;
  bool dismissDisplayed(DismissedHistory& dismissed, uint32_t nowEpochSec, ReminderItem* outDismissed = nullptr);
  bool dismissById(const char* id, const char* slotKey, DismissedHistory& dismissed, uint32_t nowEpochSec);

  bool containsSlotKey(const char* slotKey, ReminderCategory cat) const;
  bool containsId(const char* id) const;
  bool matchesText(const char* title, const char* text) const;

  size_t count() const { return count_; }
  const ReminderItem* items() const { return items_; }
  ReminderItem* mutableItems() { return items_; }
  void loadFrom(const ReminderItem* src, size_t cnt);

  void compact();

private:
  ReminderItem items_[MAX_ACTIVE_REMINDERS];
  size_t count_;
  uint32_t nextOrder_;

  int findIndexById(const char* id) const;
  int findDisplayedIndex() const;
  int findHighestPriorityQueuedIndex() const;
  int findLowestNonDisplayedIndex() const;
};
