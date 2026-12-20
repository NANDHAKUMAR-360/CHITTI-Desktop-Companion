#include "reminder_storage.h"

#ifdef ARDUINO
#include <Preferences.h>

class Esp32NvsBackend : public INvsBackend {
public:
  bool begin(const char* ns, bool readOnly) override {
    return prefs_.begin(ns, readOnly);
  }
  void end() override {
    prefs_.end();
  }
  size_t getBytesLength(const char* key) override {
    return prefs_.getBytesLength(key);
  }
  size_t getBytes(const char* key, void* buf, size_t maxLen) override {
    return prefs_.getBytes(key, buf, maxLen);
  }
  size_t putBytes(const char* key, const void* buf, size_t len) override {
    return prefs_.putBytes(key, buf, len);
  }
private:
  Preferences prefs_;
};

static Esp32NvsBackend g_esp32NvsBackend;

INvsBackend* getEsp32NvsBackend() {
  return &g_esp32NvsBackend;
}
#endif

static const char* NVS_NS         = "chitti_rem";
static const char* KEY_META       = "meta";
static const char* KEY_QUEUE      = "queue";
static const char* KEY_HIST       = "hist";
static const char* KEY_EVENTS     = "evts";
static const char* KEY_WATER_OPS  = "wops";

ReminderStorage::ReminderStorage(INvsBackend* backend) : backend_(backend) {}

void ReminderStorage::setBackend(INvsBackend* backend) {
  backend_ = backend;
}

uint32_t ReminderStorage::computeCrc32(const uint8_t* data, size_t len) {
  uint32_t crc = 0xFFFFFFFFUL;
  for (size_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (int b = 0; b < 8; b++) {
      uint32_t mask = (uint32_t)(-(int32_t)(crc & 1UL));
      crc = (crc >> 1) ^ (0xEDB88320UL & mask);
    }
  }
  return ~crc;
}

PersistedMeta ReminderStorage::makeDefaultMeta() {
  PersistedMeta m = {};
  m.magic = MAGIC_META;
  m.version = SCHEMA_VER;
  m.waterCount = 0;
  m.waterDay = -1;
  m.waterYear = -1;
  m.lastWaterSlotKey = -1;
  m.lastOccasionDay = -1;
  m.hydration = defaultHydrationConfig();
  m.activeReminderId[0] = '\0';
  m.crc32 = computeCrc32((const uint8_t*)&m, sizeof(PersistedMeta) - sizeof(uint32_t));
  return m;
}

void ReminderStorage::sanitizeMeta(PersistedMeta& m) {
  if (m.waterCount < 0) m.waterCount = 0;
  if (m.waterCount > 100) m.waterCount = 100;
  if (m.waterDay < -1 || m.waterDay > 366) m.waterDay = -1;
  if (m.waterYear < -1 || m.waterYear > 2200) m.waterYear = -1;

  if (m.hydration.waterGoal < 1 || m.hydration.waterGoal > 50) m.hydration.waterGoal = 8;
  if (m.hydration.waterIntervalMinutes < 15 || m.hydration.waterIntervalMinutes > 720) m.hydration.waterIntervalMinutes = 60;
  if (m.hydration.waterStartHour < 0 || m.hydration.waterStartHour > 23) m.hydration.waterStartHour = 9;
  if (m.hydration.waterEndHour < 0 || m.hydration.waterEndHour > 23) m.hydration.waterEndHour = 21;
  if (m.hydration.waterStartHour > m.hydration.waterEndHour) {
    m.hydration.waterStartHour = 9;
    m.hydration.waterEndHour = 21;
  }
  m.activeReminderId[sizeof(m.activeReminderId) - 1] = '\0';
}

bool ReminderStorage::readValidatedBlob(const char* key, void* outBuf, size_t expectedSize, uint32_t expectedMagic) {
  if (!backend_) return false;
  size_t actualLen = backend_->getBytesLength(key);
  if (actualLen != expectedSize) return false;

  memset(outBuf, 0, expectedSize);
  size_t readLen = backend_->getBytes(key, outBuf, expectedSize);
  if (readLen != expectedSize) return false;

  // Header layout across all blobs: uint32_t magic, uint16_t version, ... uint32_t crc32 (trailing)
  uint32_t magic = 0;
  uint16_t ver = 0;
  uint32_t storedCrc = 0;
  memcpy(&magic, outBuf, sizeof(magic));
  memcpy(&ver, (const uint8_t*)outBuf + sizeof(uint32_t), sizeof(ver));
  memcpy(&storedCrc, (const uint8_t*)outBuf + expectedSize - sizeof(uint32_t), sizeof(storedCrc));

  if (magic != expectedMagic || ver != SCHEMA_VER) return false;

  uint32_t calcCrc = computeCrc32((const uint8_t*)outBuf, expectedSize - sizeof(uint32_t));
  return calcCrc == storedCrc;
}

bool ReminderStorage::writeBlob(const char* key, const void* buf, size_t size) {
  if (!backend_) return false;
  if (!backend_->begin(NVS_NS, false)) return false;
  size_t written = backend_->putBytes(key, buf, size);
  backend_->end();
  return written == size;
}

bool ReminderStorage::loadAll(
  PersistedMeta& outMeta,
  ReminderItem* outQueue, size_t& outQueueCount,
  DismissedRecord* outHist, size_t& outHistCount,
  ReminderSyncEvent* outEvents, size_t& outEventCount,
  PendingWaterOp* outWaterOps, size_t* outWaterOpCount,
  uint32_t* outNextOpSeq, char* outWaterDate, size_t outWaterDateSize
) {
  outMeta = makeDefaultMeta();
  outQueueCount = 0;
  outHistCount = 0;
  outEventCount = 0;
  if (outWaterOpCount) *outWaterOpCount = 0;
  if (outNextOpSeq) *outNextOpSeq = 1;
  if (outWaterDate && outWaterDateSize > 0) outWaterDate[0] = '\0';

  if (!backend_) return false;
  if (!backend_->begin(NVS_NS, true)) {
    return false;
  }

  bool anyLoaded = false;

  PersistedMeta metaBuf = {};
  if (readValidatedBlob(KEY_META, &metaBuf, sizeof(PersistedMeta), MAGIC_META)) {
    sanitizeMeta(metaBuf);
    outMeta = metaBuf;
    anyLoaded = true;
  }

  if (outQueue) {
    PersistedQueueBlob qBuf = {};
    if (readValidatedBlob(KEY_QUEUE, &qBuf, sizeof(PersistedQueueBlob), MAGIC_QUEUE)) {
      size_t cnt = (qBuf.count > MAX_ACTIVE_REMINDERS) ? MAX_ACTIVE_REMINDERS : qBuf.count;
      for (size_t i = 0; i < cnt; i++) {
        outQueue[i] = qBuf.items[i];
        outQueue[i].id[sizeof(outQueue[i].id) - 1] = '\0';
        outQueue[i].schedTime[sizeof(outQueue[i].schedTime) - 1] = '\0';
        outQueue[i].title[sizeof(outQueue[i].title) - 1] = '\0';
        outQueue[i].message[sizeof(outQueue[i].message) - 1] = '\0';
        outQueue[i].slotKey[sizeof(outQueue[i].slotKey) - 1] = '\0';
        outQueue[i].priority = clampReminderPriority(outQueue[i].priority);
      }
      outQueueCount = cnt;
      anyLoaded = true;
    }
  }

  if (outHist) {
    PersistedHistoryBlob hBuf = {};
    if (readValidatedBlob(KEY_HIST, &hBuf, sizeof(PersistedHistoryBlob), MAGIC_HIST)) {
      size_t cnt = (hBuf.count > MAX_DISMISSED_HISTORY) ? MAX_DISMISSED_HISTORY : hBuf.count;
      for (size_t i = 0; i < cnt; i++) {
        outHist[i] = hBuf.records[i];
        outHist[i].id[sizeof(outHist[i].id) - 1] = '\0';
        outHist[i].slotKey[sizeof(outHist[i].slotKey) - 1] = '\0';
      }
      outHistCount = cnt;
      anyLoaded = true;
    }
  }

  if (outEvents) {
    PersistedEventsBlob eBuf = {};
    if (readValidatedBlob(KEY_EVENTS, &eBuf, sizeof(PersistedEventsBlob), MAGIC_EVENTS)) {
      size_t cnt = (eBuf.count > MAX_PENDING_REM_EVENTS) ? MAX_PENDING_REM_EVENTS : eBuf.count;
      for (size_t i = 0; i < cnt; i++) {
        outEvents[i] = eBuf.events[i];
        outEvents[i].reminderId[sizeof(outEvents[i].reminderId) - 1] = '\0';
        outEvents[i].slotKey[sizeof(outEvents[i].slotKey) - 1] = '\0';
      }
      outEventCount = cnt;
      anyLoaded = true;
    }
  }

  if (outWaterOps && outWaterOpCount) {
    PersistedWaterOpsBlob wBuf = {};
    if (readValidatedBlob(KEY_WATER_OPS, &wBuf, sizeof(PersistedWaterOpsBlob), MAGIC_WOPS)) {
      size_t cnt = (wBuf.count > MAX_PENDING_WATER_OPS) ? MAX_PENDING_WATER_OPS : wBuf.count;
      for (size_t i = 0; i < cnt; i++) {
        outWaterOps[i] = wBuf.ops[i];
        outWaterOps[i].opId[sizeof(outWaterOps[i].opId) - 1] = '\0';
        outWaterOps[i].waterDate[sizeof(outWaterOps[i].waterDate) - 1] = '\0';
      }
      *outWaterOpCount = cnt;
      if (outNextOpSeq) *outNextOpSeq = (wBuf.nextOpSeq > 0) ? wBuf.nextOpSeq : 1;
      if (outWaterDate && outWaterDateSize > 0) {
        wBuf.waterDate[sizeof(wBuf.waterDate) - 1] = '\0';
        safeCopyStr(outWaterDate, outWaterDateSize, wBuf.waterDate);
      }
      anyLoaded = true;
    }
  }

  backend_->end();
  return anyLoaded;
}

bool ReminderStorage::saveMeta(const PersistedMeta& inMeta) {
  PersistedMeta m = inMeta;
  m.magic = MAGIC_META;
  m.version = SCHEMA_VER;
  m.reserved = 0;
  sanitizeMeta(m);
  m.crc32 = computeCrc32((const uint8_t*)&m, sizeof(PersistedMeta) - sizeof(uint32_t));
  return writeBlob(KEY_META, &m, sizeof(PersistedMeta));
}

bool ReminderStorage::saveQueue(const ReminderItem* items, size_t count) {
  PersistedQueueBlob q = {};
  q.magic = MAGIC_QUEUE;
  q.version = SCHEMA_VER;
  size_t cnt = (count > MAX_ACTIVE_REMINDERS) ? MAX_ACTIVE_REMINDERS : count;
  q.count = (uint8_t)cnt;
  if (items && cnt > 0) {
    memcpy(q.items, items, cnt * sizeof(ReminderItem));
  }
  q.crc32 = computeCrc32((const uint8_t*)&q, sizeof(PersistedQueueBlob) - sizeof(uint32_t));
  return writeBlob(KEY_QUEUE, &q, sizeof(PersistedQueueBlob));
}

bool ReminderStorage::saveHistory(const DismissedRecord* records, size_t count) {
  PersistedHistoryBlob h = {};
  h.magic = MAGIC_HIST;
  h.version = SCHEMA_VER;
  size_t cnt = (count > MAX_DISMISSED_HISTORY) ? MAX_DISMISSED_HISTORY : count;
  h.count = (uint8_t)cnt;
  if (records && cnt > 0) {
    memcpy(h.records, records, cnt * sizeof(DismissedRecord));
  }
  h.crc32 = computeCrc32((const uint8_t*)&h, sizeof(PersistedHistoryBlob) - sizeof(uint32_t));
  return writeBlob(KEY_HIST, &h, sizeof(PersistedHistoryBlob));
}

bool ReminderStorage::saveEvents(const ReminderSyncEvent* events, size_t count) {
  PersistedEventsBlob e = {};
  e.magic = MAGIC_EVENTS;
  e.version = SCHEMA_VER;
  size_t cnt = (count > MAX_PENDING_REM_EVENTS) ? MAX_PENDING_REM_EVENTS : count;
  e.count = (uint8_t)cnt;
  if (events && cnt > 0) {
    memcpy(e.events, events, cnt * sizeof(ReminderSyncEvent));
  }
  e.crc32 = computeCrc32((const uint8_t*)&e, sizeof(PersistedEventsBlob) - sizeof(uint32_t));
  return writeBlob(KEY_EVENTS, &e, sizeof(PersistedEventsBlob));
}

bool ReminderStorage::saveWaterOps(const PendingWaterOp* ops, size_t count, uint32_t nextOpSeq, const char* waterDate) {
  PersistedWaterOpsBlob w = {};
  w.magic = MAGIC_WOPS;
  w.version = SCHEMA_VER;
  size_t cnt = (count > MAX_PENDING_WATER_OPS) ? MAX_PENDING_WATER_OPS : count;
  w.count = (uint8_t)cnt;
  w.nextOpSeq = (nextOpSeq > 0) ? nextOpSeq : 1;
  if (waterDate) {
    safeCopyStr(w.waterDate, sizeof(w.waterDate), waterDate);
  }
  if (ops && cnt > 0) {
    memcpy(w.ops, ops, cnt * sizeof(PendingWaterOp));
  }
  w.crc32 = computeCrc32((const uint8_t*)&w, sizeof(PersistedWaterOpsBlob) - sizeof(uint32_t));
  return writeBlob(KEY_WATER_OPS, &w, sizeof(PersistedWaterOpsBlob));
}
