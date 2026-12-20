#include "reminder_sync.h"
#include <ctype.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>

const char* jsonSkipWs(const char* p, const char* end) {
  while (p < end && (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n')) p++;
  return p;
}

const char* jsonSkipString(const char* p, const char* end) {
  if (p >= end || *p != '"') return p;
  p++;
  while (p < end) {
    if (*p == '\\') {
      p += (p + 1 < end) ? 2 : 1;
      continue;
    }
    if (*p == '"') return p + 1;
    p++;
  }
  return end;
}

const char* jsonSkipValue(const char* p, const char* end) {
  p = jsonSkipWs(p, end);
  if (p >= end) return end;
  if (*p == '"') return jsonSkipString(p, end);
  if (*p == '{' || *p == '[') {
    char openCh = *p;
    char closeCh = (openCh == '{') ? '}' : ']';
    int depth = 0;
    while (p < end) {
      if (*p == '"') {
        p = jsonSkipString(p, end);
        continue;
      }
      if (*p == openCh) depth++;
      else if (*p == closeCh) {
        depth--;
        if (depth == 0) return p + 1;
      }
      p++;
    }
    return end;
  }
  while (p < end && *p != ',' && *p != '}' && *p != ']' && *p != ' ' && *p != '\t' && *p != '\r' && *p != '\n') {
    p++;
  }
  return p;
}

const char* jsonFindKeyInObject(const char* objStart, const char* objEnd, const char* key, const char** valEndOut) {
  const char* p = jsonSkipWs(objStart, objEnd);
  if (p >= objEnd || *p != '{') return nullptr;
  p++;
  size_t keyLen = strlen(key);

  while (p < objEnd) {
    p = jsonSkipWs(p, objEnd);
    if (p >= objEnd || *p == '}') break;
    if (*p == ',') { p++; continue; }
    if (*p != '"') break;

    const char* kStart = p + 1;
    const char* afterKey = jsonSkipString(p, objEnd);
    size_t tokLen = (afterKey > kStart && *(afterKey - 1) == '"') ? (size_t)((afterKey - 1) - kStart) : 0;

    p = jsonSkipWs(afterKey, objEnd);
    if (p >= objEnd || *p != ':') break;
    p = jsonSkipWs(p + 1, objEnd);
    const char* vEnd = jsonSkipValue(p, objEnd);

    if (tokLen == keyLen && strncmp(kStart, key, keyLen) == 0) {
      if (valEndOut) *valEndOut = vEnd;
      return p;
    }
    p = vEnd;
  }
  return nullptr;
}

bool jsonExtractString(const char* valStart, const char* valEnd, char* out, size_t outSize) {
  if (!out || outSize == 0) return false;
  out[0] = '\0';
  valStart = jsonSkipWs(valStart, valEnd);
  if (valStart >= valEnd || *valStart != '"') return false;
  const char* p = valStart + 1;
  size_t w = 0;
  while (p < valEnd && *p != '"' && w + 1 < outSize) {
    if (*p == '\\' && p + 1 < valEnd) {
      p++;
      switch (*p) {
        case 'n': out[w++] = '\n'; break;
        case 'r': out[w++] = '\r'; break;
        case 't': out[w++] = '\t'; break;
        case '"': out[w++] = '"'; break;
        case '\\': out[w++] = '\\'; break;
        case '/': out[w++] = '/'; break;
        default: out[w++] = *p; break;
      }
      p++;
    } else {
      out[w++] = *p++;
    }
  }
  out[w] = '\0';
  return true;
}

bool jsonExtractLong(const char* valStart, const char* valEnd, long& out) {
  valStart = jsonSkipWs(valStart, valEnd);
  if (valStart >= valEnd) return false;
  if (*valStart != '-' && !isdigit((unsigned char)*valStart)) return false;
  out = strtol(valStart, nullptr, 10);
  return true;
}

bool jsonExtractBool(const char* valStart, const char* valEnd, bool& out) {
  valStart = jsonSkipWs(valStart, valEnd);
  if ((size_t)(valEnd - valStart) >= 4 && strncmp(valStart, "true", 4) == 0) {
    out = true;
    return true;
  }
  if ((size_t)(valEnd - valStart) >= 5 && strncmp(valStart, "false", 5) == 0) {
    out = false;
    return true;
  }
  return false;
}

void jsonAppendEscaped(char* dst, size_t dstSize, size_t& pos, const char* src, bool* overflowOut) {
  if (!src) return;
  for (size_t i = 0; src[i] != '\0'; i++) {
    unsigned char ch = (unsigned char)src[i];
    size_t needed = 0;
    if (ch == '"' || ch == '\\' || ch == '\n' || ch == '\r' || ch == '\t') {
      needed = 2;
    } else if (ch >= 0x20) {
      needed = 1;
    }
    if (needed == 0) continue;
    if (pos + needed >= dstSize) {
      if (overflowOut) *overflowOut = true;
      break;
    }
    if (ch == '"' || ch == '\\') {
      dst[pos++] = '\\';
      dst[pos++] = (char)ch;
    } else if (ch == '\n') {
      dst[pos++] = '\\';
      dst[pos++] = 'n';
    } else if (ch == '\r') {
      dst[pos++] = '\\';
      dst[pos++] = 'r';
    } else if (ch == '\t') {
      dst[pos++] = '\\';
      dst[pos++] = 't';
    } else {
      dst[pos++] = (char)ch;
    }
  }
  if (pos < dstSize) dst[pos] = '\0';
}

static void appendRaw(char* buf, size_t bufSize, size_t& pos, bool& overflow, const char* fmt, ...) {
  if (overflow || pos >= bufSize) {
    overflow = true;
    return;
  }
  va_list ap;
  va_start(ap, fmt);
  int n = vsnprintf(buf + pos, bufSize - pos, fmt, ap);
  va_end(ap);
  if (n < 0 || (size_t)n >= (bufSize - pos)) {
    overflow = true;
    pos = bufSize - 1;
    buf[pos] = '\0';
  } else {
    pos += (size_t)n;
  }
}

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
  const PendingWaterOp* pendingWaterOps,
  size_t pendingWaterCount,
  size_t maxWaterOpsPerBatch,
  size_t* outWaterOpsIncluded
) {
  outEventsIncluded = 0;
  if (outWaterOpsIncluded) *outWaterOpsIncluded = 0;
  if (overflow || !buf) return false;

  appendRaw(buf, bufSize, pos, overflow, ",\"reminderProtocolVersion\":%d", CHITTI_REMINDER_PROTOCOL_VERSION);

  if (activeReminderId && activeReminderId[0]) {
    appendRaw(buf, bufSize, pos, overflow, ",\"activeReminderId\":\"");
    jsonAppendEscaped(buf, bufSize, pos, activeReminderId, &overflow);
    appendRaw(buf, bufSize, pos, overflow, "\"");
  }

  if (pendingEvents && pendingCount > 0 && maxEventsPerBatch > 0 && !overflow) {
    // Only emit events array if at least header + 1 worst-case event fits safely before closing '}'.
    size_t savedPos = pos;
    appendRaw(buf, bufSize, pos, overflow, ",\"reminderDisplayEvents\":[");
    size_t added = 0;

    for (size_t i = 0; i < pendingCount && added < maxEventsPerBatch && !overflow; i++) {
      const ReminderSyncEvent& ev = pendingEvents[i];
      if (!ev.valid || !ev.reminderId[0]) continue;
      if (ev.eventType != REM_EVT_DISPLAYED && ev.eventType != REM_EVT_DISMISSED) continue;

      size_t beforeItem = pos;
      size_t worstItem = (strlen(ev.reminderId) * 2) + (strlen(ev.slotKey) * 2) + 96;
      if (pos + worstItem >= bufSize) {
        break;
      }

      if (added > 0) appendRaw(buf, bufSize, pos, overflow, ",");
      appendRaw(buf, bufSize, pos, overflow, "{\"reminderId\":\"");
      jsonAppendEscaped(buf, bufSize, pos, ev.reminderId, &overflow);
      appendRaw(
        buf, bufSize, pos, overflow, "\",\"event\":\"%s\"",
        (ev.eventType == REM_EVT_DISPLAYED) ? "DISPLAYED" : "DISMISSED"
      );

      if (ev.eventType == REM_EVT_DISMISSED) {
        const char* srcStr = "TOUCH";
        if (ev.dismissSource == REM_DISMISS_DASHBOARD) srcStr = "DASHBOARD";
        else if (ev.dismissSource == REM_DISMISS_AUTO_EXPIRED) srcStr = "AUTO_EXPIRED";
        appendRaw(buf, bufSize, pos, overflow, ",\"dismissSource\":\"%s\"", srcStr);
      }

      if (ev.slotKey[0]) {
        appendRaw(buf, bufSize, pos, overflow, ",\"slotKey\":\"");
        jsonAppendEscaped(buf, bufSize, pos, ev.slotKey, &overflow);
        appendRaw(buf, bufSize, pos, overflow, "\"");
      }

      appendRaw(buf, bufSize, pos, overflow, "}");
      if (overflow) {
        overflow = false;
        pos = beforeItem;
        buf[pos] = '\0';
        break;
      }
      added++;
    }

    if (added == 0) {
      overflow = false;
      pos = savedPos;
      buf[pos] = '\0';
    } else {
      appendRaw(buf, bufSize, pos, overflow, "]");
      outEventsIncluded = overflow ? 0 : added;
    }
  }

  if (pendingWaterOps && pendingWaterCount > 0 && maxWaterOpsPerBatch > 0 && !overflow) {
    size_t savedPos = pos;
    appendRaw(buf, bufSize, pos, overflow, ",\"waterIntakeEvents\":[");
    size_t addedOps = 0;

    for (size_t i = 0; i < pendingWaterCount && addedOps < maxWaterOpsPerBatch && !overflow; i++) {
      const PendingWaterOp& op = pendingWaterOps[i];
      if (!op.valid || !op.opId[0] || op.delta <= 0) continue;

      size_t beforeItem = pos;
      size_t worstItem = (strlen(op.opId) * 2) + (strlen(op.waterDate) * 2) + 56;
      if (pos + worstItem >= bufSize) {
        break;
      }

      if (addedOps > 0) appendRaw(buf, bufSize, pos, overflow, ",");
      appendRaw(buf, bufSize, pos, overflow, "{\"opId\":\"");
      jsonAppendEscaped(buf, bufSize, pos, op.opId, &overflow);
      appendRaw(buf, bufSize, pos, overflow, "\",\"delta\":%d", (int)op.delta);
      if (op.waterDate[0]) {
        appendRaw(buf, bufSize, pos, overflow, ",\"waterDate\":\"");
        jsonAppendEscaped(buf, bufSize, pos, op.waterDate, &overflow);
        appendRaw(buf, bufSize, pos, overflow, "\"");
      }
      appendRaw(buf, bufSize, pos, overflow, "}");

      if (overflow) {
        overflow = false;
        pos = beforeItem;
        buf[pos] = '\0';
        break;
      }
      addedOps++;
    }

    if (addedOps == 0) {
      overflow = false;
      pos = savedPos;
      buf[pos] = '\0';
    } else {
      appendRaw(buf, bufSize, pos, overflow, "]");
      if (!overflow && outWaterOpsIncluded) {
        *outWaterOpsIncluded = addedOps;
      }
    }
  }

  return !overflow;
}

static ReminderCategory parseCategory(const char* str) {
  if (!str) return REM_CAT_CUSTOM;
  if (strcmp(str, "WATER") == 0) return REM_CAT_WATER;
  if (strcmp(str, "BIRTHDAY") == 0) return REM_CAT_BIRTHDAY;
  if (strcmp(str, "WEDDING") == 0 || strcmp(str, "ANNIVERSARY") == 0) return REM_CAT_WEDDING;
  if (strcmp(str, "FESTIVAL") == 0) return REM_CAT_FESTIVAL;
  if (strcmp(str, "ALARM") == 0) return REM_CAT_ALARM;
  if (strcmp(str, "OCCASION") == 0) return REM_CAT_OCCASION;
  return REM_CAT_CUSTOM;
}

static ReminderAnimPreset parseAnimPreset(const char* str, ReminderCategory cat) {
  if (str && str[0]) {
    if (strcmp(str, "BIRTHDAY_SPARK") == 0) return REM_ANIM_BIRTHDAY_SPARK;
    if (strcmp(str, "WEDDING_HEARTS") == 0) return REM_ANIM_WEDDING_HEARTS;
    if (strcmp(str, "FESTIVAL_LANTERN") == 0) return REM_ANIM_FESTIVAL_LANTERN;
    if (strcmp(str, "OCCASION_STAR") == 0) return REM_ANIM_OCCASION_STAR;
    if (strcmp(str, "ALARM_PULSE") == 0) return REM_ANIM_ALARM_PULSE;
    if (strcmp(str, "REMINDER_CARD") == 0) return REM_ANIM_REMINDER_CARD;
    if (strcmp(str, "WATER_DROP") == 0) return REM_ANIM_WATER_DROP;
  }
  return defaultAnimForCategory(cat);
}

static ReminderDisplayState parseDisplayState(const char* str, ReminderDisplayState fallback) {
  if (!str) return fallback;
  if (strcmp(str, "DISPLAYED") == 0) return REM_STATE_DISPLAYED;
  if (strcmp(str, "QUEUED") == 0) return REM_STATE_QUEUED;
  if (strcmp(str, "DISMISSED") == 0) return REM_STATE_DISMISSED;
  if (strcmp(str, "SNOOZED") == 0) return REM_STATE_SNOOZED;
  if (strcmp(str, "EXPIRED") == 0) return REM_STATE_EXPIRED;
  if (strcmp(str, "IDLE") == 0) return REM_STATE_IDLE;
  return fallback;
}

static void parseReminderArrayInto(
  const char* arrStart,
  const char* arrEnd,
  ReminderDisplayState defaultState,
  bool isServerTracked,
  ReminderItem* targetArr,
  size_t& targetCount,
  size_t targetCap
) {
  if (!arrStart || !targetArr) return;
  const char* p = jsonSkipWs(arrStart, arrEnd);
  if (p >= arrEnd || *p != '[') return;
  p++;

  while (p < arrEnd && targetCount < targetCap) {
    p = jsonSkipWs(p, arrEnd);
    if (p >= arrEnd || *p == ']') break;
    if (*p == ',') { p++; continue; }

    const char* itemEnd = jsonSkipValue(p, arrEnd);
    if (*p == '{') {
      const char* vEnd = nullptr;
      ReminderItem item = {};
      item.priority = REM_PRIO_NORMAL;
      item.sticky = true;
      item.state = defaultState;
      item.isServerSynced = isServerTracked;
      item.active = true;

      const char* idV = jsonFindKeyInObject(p, itemEnd, "id", &vEnd);
      if (idV && jsonExtractString(idV, vEnd, item.id, sizeof(item.id)) && item.id[0]) {
        const char* tV = jsonFindKeyInObject(p, itemEnd, "title", &vEnd);
        if (tV) jsonExtractString(tV, vEnd, item.title, sizeof(item.title));

        const char* mV = jsonFindKeyInObject(p, itemEnd, "message", &vEnd);
        if (mV) jsonExtractString(mV, vEnd, item.message, sizeof(item.message));

        char catBuf[16] = "";
        const char* cV = jsonFindKeyInObject(p, itemEnd, "category", &vEnd);
        if (cV && jsonExtractString(cV, vEnd, catBuf, sizeof(catBuf))) {
          item.category = parseCategory(catBuf);
        }

        bool isAlarmFlag = false;
        const char* alV = jsonFindKeyInObject(p, itemEnd, "isAlarm", &vEnd);
        if (alV && jsonExtractBool(alV, vEnd, isAlarmFlag) && isAlarmFlag) {
          item.category = REM_CAT_ALARM;
        }

        char animBuf[24] = "";
        const char* anV = jsonFindKeyInObject(p, itemEnd, "anim", &vEnd);
        if (!anV) anV = jsonFindKeyInObject(p, itemEnd, "animationPreset", &vEnd);
        if (anV) jsonExtractString(anV, vEnd, animBuf, sizeof(animBuf));
        item.animPreset = parseAnimPreset(animBuf, item.category);

        if (item.animPreset == REM_ANIM_WEDDING_HEARTS && item.category == REM_CAT_OCCASION) {
          item.category = REM_CAT_WEDDING;
        } else if (item.animPreset == REM_ANIM_FESTIVAL_LANTERN && item.category == REM_CAT_OCCASION) {
          item.category = REM_CAT_FESTIVAL;
        }

        const char* tmV = jsonFindKeyInObject(p, itemEnd, "time", &vEnd);
        if (tmV) jsonExtractString(tmV, vEnd, item.schedTime, sizeof(item.schedTime));

        long prio = REM_PRIO_NORMAL;
        const char* pV = jsonFindKeyInObject(p, itemEnd, "priority", &vEnd);
        if (pV && jsonExtractLong(pV, vEnd, prio)) {
          item.priority = clampReminderPriority((int)prio);
        }

        char stBuf[16] = "";
        const char* sV = jsonFindKeyInObject(p, itemEnd, "state", &vEnd);
        if (sV && jsonExtractString(sV, vEnd, stBuf, sizeof(stBuf))) {
          item.state = parseDisplayState(stBuf, defaultState);
        }

        bool sticky = true;
        const char* stkyV = jsonFindKeyInObject(p, itemEnd, "sticky", &vEnd);
        if (stkyV && jsonExtractBool(stkyV, vEnd, sticky)) {
          item.sticky = sticky;
        }
        bool persistent = true;
        const char* persV = jsonFindKeyInObject(p, itemEnd, "persistent", &vEnd);
        if (persV && jsonExtractBool(persV, vEnd, persistent)) {
          item.sticky = persistent;
        }

        const char* slotV = jsonFindKeyInObject(p, itemEnd, "slot", &vEnd);
        if (slotV) jsonExtractString(slotV, vEnd, item.slotKey, sizeof(item.slotKey));

        if (!item.message[0] && item.title[0]) {
          safeCopyStr(item.message, sizeof(item.message), item.title);
        }
        if (!item.title[0]) {
          safeCopyStr(item.title, sizeof(item.title), reminderCategoryLabel(item.category));
        }

        targetArr[targetCount++] = item;
      }
    }
    p = itemEnd;
  }
}

bool parseSyncReminderResponse(const char* body, size_t len, ParsedServerSync& out) {
  memset(&out, 0, sizeof(out));
  if (!body || len == 0) return false;

  const char* end = body + len;
  const char* root = jsonSkipWs(body, end);
  if (root >= end || *root != '{') return false;

  const char* actEnd = nullptr;
  const char* actVal = jsonFindKeyInObject(root, end, "activeReminders", &actEnd);
  const char* qEnd = nullptr;
  const char* qVal = jsonFindKeyInObject(root, end, "queuedReminders", &qEnd);

  out.hasReminderProtocolV2 = (actVal != nullptr || qVal != nullptr);
  if (actVal) parseReminderArrayInto(actVal, actEnd, REM_STATE_DISPLAYED, true, out.items, out.itemCount, MAX_ACTIVE_REMINDERS);
  if (qVal) parseReminderArrayInto(qVal, qEnd, REM_STATE_QUEUED, true, out.items, out.itemCount, MAX_ACTIVE_REMINDERS);

  // Parse Stage 7.7 occasionReminders (compact birthday & special occasion array)
  const char* occEnd = nullptr;
  const char* occVal = jsonFindKeyInObject(root, end, "occasionReminders", &occEnd);
  if (occVal) {
    out.hasOccasions = true;
    parseReminderArrayInto(occVal, occEnd, REM_STATE_QUEUED, false, out.occasions, out.occasionCount, MAX_OCCASION_ITEMS);
  }

  // Parse Stage 7.7 hydrationConfig
  const char* hcEnd = nullptr;
  const char* hcVal = jsonFindKeyInObject(root, end, "hydrationConfig", &hcEnd);
  if (hcVal && *jsonSkipWs(hcVal, hcEnd) == '{') {
    HydrationConfigState cfg = defaultHydrationConfig();
    const char* vEnd = nullptr;
    long lVal = 0;
    bool bVal = false;
    bool valid = true;

    const char* wgV = jsonFindKeyInObject(hcVal, hcEnd, "waterGoal", &vEnd);
    if (wgV && jsonExtractLong(wgV, vEnd, lVal)) {
      if (lVal >= 1 && lVal <= 50) cfg.waterGoal = (int32_t)lVal;
      else valid = false;
    }
    const char* wiV = jsonFindKeyInObject(hcVal, hcEnd, "waterIntervalMinutes", &vEnd);
    if (wiV && jsonExtractLong(wiV, vEnd, lVal)) {
      if (lVal >= 15 && lVal <= 720) cfg.waterIntervalMinutes = (int32_t)lVal;
      else valid = false;
    }
    const char* wsV = jsonFindKeyInObject(hcVal, hcEnd, "waterStartHour", &vEnd);
    if (wsV && jsonExtractLong(wsV, vEnd, lVal)) {
      if (lVal >= 0 && lVal <= 23) cfg.waterStartHour = (int32_t)lVal;
      else valid = false;
    }
    const char* weV = jsonFindKeyInObject(hcVal, hcEnd, "waterEndHour", &vEnd);
    if (weV && jsonExtractLong(weV, vEnd, lVal)) {
      if (lVal >= 0 && lVal <= 23) cfg.waterEndHour = (int32_t)lVal;
      else valid = false;
    }
    if (cfg.waterEndHour < cfg.waterStartHour) valid = false;

    const char* wrV = jsonFindKeyInObject(hcVal, hcEnd, "waterReminderEnabled", &vEnd);
    if (wrV && jsonExtractBool(wrV, vEnd, bVal)) cfg.waterReminderEnabled = bVal;
    const char* wpV = jsonFindKeyInObject(hcVal, hcEnd, "persistentUntilTouch", &vEnd);
    if (wpV && jsonExtractBool(wpV, vEnd, bVal)) cfg.persistentUntilTouch = bVal;

    if (valid) {
      out.hasHydrationConfig = true;
      out.hydration = cfg;
    }
  }

  // Parse Stage 7.7 hydrationState (authoritative backend water intake + Asia/Kolkata date)
  const char* hsEnd = nullptr;
  const char* hsVal = jsonFindKeyInObject(root, end, "hydrationState", &hsEnd);
  if (hsVal && *jsonSkipWs(hsVal, hsEnd) == '{') {
    const char* vEnd = nullptr;
    long wc = 0;
    const char* wcV = jsonFindKeyInObject(hsVal, hsEnd, "waterCount", &vEnd);
    if (wcV && jsonExtractLong(wcV, vEnd, wc) && wc >= 0 && wc <= 100) {
      out.hasServerWater = true;
      out.serverWaterCount = (int32_t)wc;
      out.serverWaterGoal = out.hasHydrationConfig ? out.hydration.waterGoal : 8;
      const char* wdV = jsonFindKeyInObject(hsVal, hsEnd, "waterDate", &vEnd);
      if (wdV) jsonExtractString(wdV, vEnd, out.serverWaterDate, sizeof(out.serverWaterDate));
    }
  }

  // Parse Stage 7.7 waterIntakeResult.acknowledgedOpIds
  const char* wrEnd = nullptr;
  const char* wrVal = jsonFindKeyInObject(root, end, "waterIntakeResult", &wrEnd);
  if (wrVal && *jsonSkipWs(wrVal, wrEnd) == '{') {
    const char* idsEnd = nullptr;
    const char* idsVal = jsonFindKeyInObject(wrVal, wrEnd, "acknowledgedOpIds", &idsEnd);
    if (idsVal) {
      const char* p = jsonSkipWs(idsVal, idsEnd);
      if (p < idsEnd && *p == '[') {
        p++;
        while (p < idsEnd && out.ackedWaterOpCount < MAX_WATER_OPS_PER_SYNC) {
          p = jsonSkipWs(p, idsEnd);
          if (p >= idsEnd || *p == ']') break;
          if (*p == ',') { p++; continue; }
          const char* itemEnd = jsonSkipValue(p, idsEnd);
          char opBuf[44] = "";
          if (jsonExtractString(p, itemEnd, opBuf, sizeof(opBuf)) && opBuf[0]) {
            safeCopyStr(out.ackedWaterOpIds[out.ackedWaterOpCount++], sizeof(out.ackedWaterOpIds[0]), opBuf);
          }
          p = itemEnd;
        }
      }
    }
  }

  // Fallback for pre-7.7 device.status waterCount when hydrationState is absent
  if (!out.hasServerWater) {
    const char* devEnd = nullptr;
    const char* devVal = jsonFindKeyInObject(root, end, "device", &devEnd);
    if (devVal) {
      const char* stEnd = nullptr;
      const char* stVal = jsonFindKeyInObject(devVal, devEnd, "status", &stEnd);
      if (stVal) {
        const char* vEnd = nullptr;
        long wc = 0;
        const char* wcV = jsonFindKeyInObject(stVal, stEnd, "waterCount", &vEnd);
        if (wcV && jsonExtractLong(wcV, vEnd, wc) && wc >= 0 && wc <= 100) {
          out.hasServerWater = true;
          out.serverWaterCount = (int32_t)wc;
          out.serverWaterGoal = 8;
          long wg = 8;
          const char* wgV = jsonFindKeyInObject(stVal, stEnd, "waterGoal", &vEnd);
          if (wgV && jsonExtractLong(wgV, vEnd, wg) && wg >= 1 && wg <= 50) {
            out.serverWaterGoal = (int32_t)wg;
          }
        }
      }
    }
  }

  return true;
}
