#pragma once

#include "reminder_types.h"

class INvsBackend {
public:
  virtual ~INvsBackend() {}
  virtual bool begin(const char* ns, bool readOnly) = 0;
  virtual void end() = 0;
  virtual size_t getBytesLength(const char* key) = 0;
  virtual size_t getBytes(const char* key, void* buf, size_t maxLen) = 0;
  virtual size_t putBytes(const char* key, const void* buf, size_t len) = 0;
};

struct PersistedMeta {
  uint32_t magic;
  uint16_t version;
  uint16_t reserved;
  int32_t waterCount;
  int32_t waterDay;
  int32_t waterYear;
  int32_t lastWaterSlotKey;
  int32_t lastOccasionDay;
  HydrationConfigState hydration;
  char activeReminderId[48];
  uint32_t crc32;
};

struct PersistedQueueBlob {
  uint32_t magic;
  uint16_t version;
  uint8_t count;
  uint8_t reserved;
  ReminderItem items[MAX_ACTIVE_REMINDERS];
  uint32_t crc32;
};

struct PersistedHistoryBlob {
  uint32_t magic;
  uint16_t version;
  uint8_t count;
  uint8_t reserved;
  DismissedRecord records[MAX_DISMISSED_HISTORY];
  uint32_t crc32;
};

struct PersistedEventsBlob {
  uint32_t magic;
  uint16_t version;
  uint8_t count;
  uint8_t reserved;
  ReminderSyncEvent events[MAX_PENDING_REM_EVENTS];
  uint32_t crc32;
};

struct PersistedWaterOpsBlob {
  uint32_t magic;
  uint16_t version;
  uint8_t count;
  uint8_t reserved;
  uint32_t nextOpSeq;
  char waterDate[12];
  PendingWaterOp ops[MAX_PENDING_WATER_OPS];
  uint32_t crc32;
};

class ReminderStorage {
public:
  static const uint32_t MAGIC_META   = 0x43484D31; // CHM1
  static const uint32_t MAGIC_QUEUE  = 0x43485131; // CHQ1
  static const uint32_t MAGIC_HIST   = 0x43484831; // CHH1
  static const uint32_t MAGIC_EVENTS = 0x43484531; // CHE1
  static const uint32_t MAGIC_WOPS   = 0x43485731; // CHW1
  static const uint16_t SCHEMA_VER   = 1;

  explicit ReminderStorage(INvsBackend* backend = nullptr);

  void setBackend(INvsBackend* backend);
  bool loadAll(
    PersistedMeta& outMeta,
    ReminderItem* outQueue, size_t& outQueueCount,
    DismissedRecord* outHist, size_t& outHistCount,
    ReminderSyncEvent* outEvents, size_t& outEventCount,
    PendingWaterOp* outWaterOps = nullptr, size_t* outWaterOpCount = nullptr,
    uint32_t* outNextOpSeq = nullptr, char* outWaterDate = nullptr, size_t outWaterDateSize = 0
  );

  bool saveMeta(const PersistedMeta& meta);
  bool saveQueue(const ReminderItem* items, size_t count);
  bool saveHistory(const DismissedRecord* records, size_t count);
  bool saveEvents(const ReminderSyncEvent* events, size_t count);
  bool saveWaterOps(const PendingWaterOp* ops, size_t count, uint32_t nextOpSeq, const char* waterDate);

  static PersistedMeta makeDefaultMeta();
  static void sanitizeMeta(PersistedMeta& meta);
  static uint32_t computeCrc32(const uint8_t* data, size_t len);

private:
  INvsBackend* backend_;

  bool readValidatedBlob(const char* key, void* outBuf, size_t expectedSize, uint32_t expectedMagic);
  bool writeBlob(const char* key, const void* buf, size_t size);
};

#ifdef ARDUINO
INvsBackend* getEsp32NvsBackend();
#endif
