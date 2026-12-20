#pragma once

#include "reminder_types.h"

struct ParsedServerSync {
  bool hasReminderProtocolV2;
  ReminderItem items[MAX_ACTIVE_REMINDERS];
  size_t itemCount;

  bool hasOccasions;
  ReminderItem occasions[MAX_OCCASION_ITEMS];
  size_t occasionCount;

  bool hasServerWater;
  int32_t serverWaterCount;
  int32_t serverWaterGoal;
  char serverWaterDate[12];

  bool hasHydrationConfig;
  HydrationConfigState hydration;

  char ackedWaterOpIds[MAX_WATER_OPS_PER_SYNC][44];
  size_t ackedWaterOpCount;
};

// Shared compact zero-allocation JSON parser/writer primitives
const char* jsonSkipWs(const char* p, const char* end);
const char* jsonSkipString(const char* p, const char* end);
const char* jsonSkipValue(const char* p, const char* end);
const char* jsonFindKeyInObject(const char* objStart, const char* objEnd, const char* key, const char** valEndOut = nullptr);
bool jsonExtractString(const char* valStart, const char* valEnd, char* out, size_t outSize);
bool jsonExtractLong(const char* valStart, const char* valEnd, long& out);
bool jsonExtractBool(const char* valStart, const char* valEnd, bool& out);
void jsonAppendEscaped(char* dst, size_t dstSize, size_t& pos, const char* src, bool* overflowOut = nullptr);

// Serializes Stage 7.4 reminder fields (reminderProtocolVersion, activeReminderId,
// reminderDisplayEvents) into an existing JSON object buffer just before closing '}'.
// Stops before overflowing bufSize and reports how many pending events were included.
bool appendReminderSyncFields(
  char* buf,
  size_t bufSize,
  size_t& pos,
  bool& overflow,
  const char* activeReminderId,
  const ReminderSyncEvent* pendingEvents,
  size_t pendingCount,
  size_t maxEventsPerBatch,
  size_t& outEventsIncluded,
  const PendingWaterOp* pendingWaterOps = nullptr,
  size_t pendingWaterCount = 0,
  size_t maxWaterOpsPerBatch = MAX_WATER_OPS_PER_SYNC,
  size_t* outWaterOpsIncluded = nullptr
);

// Parses Stage 7.4 activeReminders, queuedReminders, and boot device.status water fields.
// Tolerates missing keys and older pre-7.4 production backend responses cleanly.
bool parseSyncReminderResponse(const char* body, size_t len, ParsedServerSync& out);
