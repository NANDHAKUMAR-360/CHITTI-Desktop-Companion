const { AppError, isPlainObject } = require('../utils/validators');
const { getZonedParts } = require('./scheduleService');
const {
  sanitizeText,
  formatHumanTime,
  formatHumanDate,
  buildDedupeKey,
  parseConfirmationTurn,
  parseNaturalLanguageReminder,
  resolveClarificationFollowUp,
  validateGeminiReminderIntent,
  formatProposalReply
} = require('./reminderIntentParser');

const MAX_LIST_IN_CHAT = 8;

function findMatchingReminders(reminders, { query = null, matchTime = null, matchDate = null } = {}) {
  const cleanQuery = query ? sanitizeText(query, 100).toLowerCase() : null;
  const activePool = reminders.filter((r) => r && r.enabled !== false && r.displayState !== 'EXPIRED');
  const searchPool = activePool.length > 0 ? activePool : reminders;

  return searchPool.filter((rem) => {
    if (matchTime && rem.startTime !== matchTime) return false;
    if (matchDate && rem.startDate !== matchDate) return false;
    if (cleanQuery) {
      const hay = `${rem.title || ''} ${rem.message || ''}`.toLowerCase();
      const tokens = cleanQuery.split(/\s+/).filter((t) => t.length >= 2);
      if (tokens.length === 0) return hay.includes(cleanQuery);
      return tokens.every((tok) => hay.includes(tok));
    }
    return true;
  });
}

function formatReminderLine(rem, todayDateStr) {
  const timeStr = formatHumanTime(rem.startTime || '09:00');
  const dateStr = formatHumanDate(rem.startDate, todayDateStr);
  const recStr = rem.type && rem.type !== 'ONE_TIME' ? ` [${rem.type}]` : '';
  return `• ${rem.title} — ${timeStr}, ${dateStr}${recStr}`;
}

function createAiReminderHandler({
  scheduleService,
  reminderQueueService = null,
  hydrationService = null,
  pendingStore,
  config,
  logger,
  nowFn = () => Date.now()
}) {
  const timezone = config.defaultTimezone || 'Asia/Kolkata';

  function getTodayDateStr() {
    return getZonedParts(new Date(nowFn()), timezone).dateStr;
  }

  async function executeConfirmedIntent(deviceId, entry) {
    const intent = entry.intent;

    if (intent.intentType === 'CONFIGURE_HYDRATION') {
      if (!hydrationService) {
        throw new AppError(500, 'SERVICE_UNAVAILABLE', 'Hydration service is unavailable');
      }
      const hydrationResult = await hydrationService.updateConfig(deviceId, intent.hydrationPatch);
      pendingStore.finishConfirm(entry.intentId, {
        intentType: 'CONFIGURE_HYDRATION',
        hydration: hydrationResult
      });
      return {
        status: 'CONFIRMED',
        intentType: 'CONFIGURE_HYDRATION',
        deduplicated: false,
        hydration: hydrationResult,
        reply: `Hydration settings updated: ${intent.summaryText || 'saved'}.`
      };
    }

    const rData = intent.reminderData;
    const existingList = await scheduleService.listReminders(deviceId);
    const existingDup = rData.dedupeKey
      ? existingList.find((r) => r.dedupeKey === rData.dedupeKey && r.enabled !== false && !r.dismissedAt)
      : null;

    if (existingDup) {
      pendingStore.finishConfirm(entry.intentId, {
        intentType: intent.intentType,
        reminder: existingDup,
        deduplicated: true
      });
      return {
        status: 'CONFIRMED',
        intentType: intent.intentType,
        deduplicated: true,
        reminder: existingDup,
        reply: `That reminder ("${existingDup.title}" at ${formatHumanTime(existingDup.startTime)}) is already scheduled.`
      };
    }

    if (reminderQueueService && typeof reminderQueueService.getQueueOverview === 'function') {
      const overview = await reminderQueueService.getQueueOverview(deviceId);
      if (overview.remaining <= 0) {
        throw new AppError(
          409,
          'REMINDER_QUEUE_FULL',
          `Active reminder queue is full (${overview.used}/${overview.maxActive}). Dismiss an existing reminder before adding another.`
        );
      }
    }

    const created = await scheduleService.createReminder({
      deviceId,
      ...rData,
      enabled: true
    });

    pendingStore.finishConfirm(entry.intentId, {
      intentType: intent.intentType,
      reminder: created,
      deduplicated: false
    });

    return {
      status: 'CONFIRMED',
      intentType: intent.intentType,
      deduplicated: false,
      reminder: created,
      reply: `Scheduled "${created.title}" for ${formatHumanTime(created.startTime)} on ${formatHumanDate(created.startDate, getTodayDateStr())}.`
    };
  }

  async function confirmPendingIntent({ deviceId, sessionId = 'default', intentId = null, throwOnError = false }) {
    let targetId = intentId ? String(intentId).trim() : null;

    if (!targetId) {
      const sessionStatus = pendingStore.getSessionEntryStatus(deviceId, sessionId);
      if (sessionStatus.status === 'EXPIRED') {
        return {
          handled: true,
          reply: 'That pending reminder confirmation expired after 5 minutes. Please tell me the reminder again so I can prepare a new one.',
          reminderAction: {
            status: 'EXPIRED',
            confirmationRequired: false
          }
        };
      }
      if (sessionStatus.status === 'NONE') {
        if (throwOnError) {
          throw new AppError(404, 'PENDING_REMINDER_NOT_FOUND', 'No active pending reminder confirmation found for this session');
        }
        return { handled: false };
      }
      targetId = sessionStatus.entry.intentId;
    }

    const begin = pendingStore.beginConfirm(targetId, deviceId);
    if (begin.status === 'ALREADY_CONFIRMED') {
      return {
        handled: true,
        reply: 'That reminder has already been confirmed and scheduled.',
        reminderAction: {
          ...(begin.result || {}),
          status: 'ALREADY_CONFIRMED',
          deduplicated: true,
          pendingIntentId: targetId
        }
      };
    }
    if (begin.status === 'EXPIRED') {
      if (throwOnError) {
        throw new AppError(410, 'PENDING_REMINDER_EXPIRED', 'Pending reminder confirmation has expired');
      }
      return {
        handled: true,
        reply: 'That pending reminder confirmation has expired. Please share the reminder details again.',
        reminderAction: {
          status: 'EXPIRED',
          pendingIntentId: targetId
        }
      };
    }
    if (begin.status === 'NOT_FOUND') {
      if (throwOnError) {
        throw new AppError(404, 'PENDING_REMINDER_NOT_FOUND', 'Pending reminder confirmation not found');
      }
      return { handled: false };
    }

    try {
      const outcome = await executeConfirmedIntent(deviceId, begin.entry);
      return {
        handled: true,
        reply: outcome.reply,
        reminderAction: {
          status: outcome.status,
          intentType: outcome.intentType,
          pendingIntentId: targetId,
          deduplicated: outcome.deduplicated,
          ...(outcome.reminder ? { reminder: outcome.reminder } : {}),
          ...(outcome.hydration ? { hydration: outcome.hydration } : {})
        }
      };
    } catch (err) {
      pendingStore.abortConfirm(targetId);

      if (err?.code === 'DUPLICATE_REMINDER') {
        pendingStore.finishConfirm(targetId, { deduplicated: true });
        return {
          handled: true,
          reply: 'That exact reminder is already scheduled.',
          reminderAction: {
            status: 'CONFIRMED',
            pendingIntentId: targetId,
            deduplicated: true
          }
        };
      }

      if (err?.code === 'REMINDER_QUEUE_FULL') {
        if (throwOnError) throw err;
        return {
          handled: true,
          reply: 'Your active reminder queue is full (8 active reminders). Dismiss one first, then reply "Yes" again — I kept your pending reminder ready.',
          reminderAction: {
            status: 'QUEUE_FULL',
            errorCode: 'REMINDER_QUEUE_FULL',
            pendingIntentId: targetId,
            preserved: true
          }
        };
      }

      logger.error('Failed to persist confirmed AI reminder/hydration intent', {
        deviceId,
        intentId: targetId,
        error: err.message
      });

      if (throwOnError) throw err;
      return {
        handled: true,
        reply: "I couldn't save that reminder right now. Please try again.",
        reminderAction: {
          status: 'SAVE_FAILED',
          errorCode: err?.code || 'INTERNAL_ERROR',
          pendingIntentId: targetId,
          preserved: true
        }
      };
    }
  }

  async function cancelPendingIntent({ deviceId, sessionId = 'default', intentId = null, throwOnError = false }) {
    const res = pendingStore.cancelPending({ deviceId, sessionId, intentId });
    if (!res.cancelled) {
      if (throwOnError) {
        if (res.status === 'EXPIRED') {
          throw new AppError(410, 'PENDING_REMINDER_EXPIRED', 'Pending reminder confirmation already expired');
        }
        if (res.status === 'ALREADY_CONFIRMED') {
          throw new AppError(409, 'ALREADY_CONFIRMED', 'That pending reminder was already confirmed');
        }
        throw new AppError(404, 'PENDING_REMINDER_NOT_FOUND', 'No active pending reminder confirmation found');
      }
      if (res.status === 'EXPIRED') {
        return {
          handled: true,
          reply: 'That pending reminder had already expired.',
          reminderAction: { status: 'EXPIRED' }
        };
      }
      return { handled: false };
    }

    return {
      handled: true,
      reply: 'Okay, cancelled — I did not schedule that reminder.',
      reminderAction: {
        status: 'CANCELLED',
        pendingIntentId: res.entry.intentId
      }
    };
  }

  async function handleEditPendingTurn({ deviceId, sessionId, turn }) {
    const active = pendingStore.getActiveForSession(deviceId, sessionId);
    if (!active || active.intent.intentType === 'CONFIGURE_HYDRATION' || active.intent.intentType === 'CLARIFICATION') {
      return { handled: false };
    }

    const nowMs = nowFn();
    const todayDateStr = getTodayDateStr();

    if (turn.action === 'EDIT_TITLE') {
      const updated = pendingStore.updatePending(active.intentId, deviceId, (prev) => {
        const nextData = {
          ...prev.reminderData,
          title: turn.title,
          message: turn.title
        };
        nextData.dedupeKey = buildDedupeKey({ deviceId, ...nextData });
        return {
          ...prev,
          reminderData: nextData
        };
      });
      if (updated.status !== 'ACTIVE') return { handled: false };
      return {
        handled: true,
        reply: formatProposalReply(updated.entry.intent, { todayDateStr }),
        reminderAction: {
          status: 'CONFIRMATION_REQUIRED',
          pendingIntentId: updated.entry.intentId,
          expiresAt: updated.entry.expiresAt,
          intentType: updated.entry.intent.intentType,
          proposal: updated.entry.intent.reminderData
        }
      };
    }

    if (turn.action === 'EDIT_SCHEDULE') {
      const existingData = active.intent.reminderData;
      const syntheticPrompt = `Remind me ${turn.scheduleExpr} to ${existingData.title}`;
      let reparsed = parseNaturalLanguageReminder(syntheticPrompt, { deviceId, nowMs, timezone });

      if (reparsed && reparsed.intentType === 'NEEDS_CLARIFICATION') {
        if (reparsed.clarificationType === 'MISSING_DATE') {
          reparsed = parseNaturalLanguageReminder(
            `Remind me on ${existingData.startDate} ${turn.scheduleExpr} to ${existingData.title}`,
            { deviceId, nowMs, timezone }
          );
        } else if (reparsed.clarificationType === 'MISSING_TIME') {
          reparsed = parseNaturalLanguageReminder(
            `Remind me ${turn.scheduleExpr} at ${formatHumanTime(existingData.startTime)} to ${existingData.title}`,
            { deviceId, nowMs, timezone }
          );
        }
      }

      if (!reparsed || reparsed.intentType === 'NEEDS_CLARIFICATION' || reparsed.intentType === 'REJECTED') {
        return {
          handled: true,
          reply: reparsed?.reply || 'Please specify the new time clearly, for example "6:30 PM" or "tomorrow at 9 AM".',
          reminderAction: {
            status: reparsed?.intentType || 'NEEDS_CLARIFICATION',
            pendingIntentId: active.intentId,
            preserved: true
          }
        };
      }

      if (reparsed.reminderData) {
        const updated = pendingStore.updatePending(active.intentId, deviceId, (prev) => {
          const nextData = {
            ...prev.reminderData,
            startDate: reparsed.reminderData.startDate,
            startTime: reparsed.reminderData.startTime,
            type: prev.reminderData.type !== 'ONE_TIME' ? prev.reminderData.type : reparsed.reminderData.type
          };
          nextData.dedupeKey = buildDedupeKey({ deviceId, ...nextData });
          return {
            ...prev,
            reminderData: nextData
          };
        });
        return {
          handled: true,
          reply: formatProposalReply(updated.entry.intent, { todayDateStr }),
          reminderAction: {
            status: 'CONFIRMATION_REQUIRED',
            pendingIntentId: updated.entry.intentId,
            expiresAt: updated.entry.expiresAt,
            intentType: updated.entry.intent.intentType,
            proposal: updated.entry.intent.reminderData
          }
        };
      }
    }

    return { handled: false };
  }

  async function executeResolvedIntent({ deviceId, sessionId, intent }) {
    const todayDateStr = getTodayDateStr();

    if (intent.intentType === 'REJECTED') {
      return {
        handled: true,
        reply: intent.reply,
        reminderAction: {
          status: 'REJECTED',
          reason: intent.reason || 'INVALID_REQUEST',
          confirmationRequired: false
        }
      };
    }

    if (intent.intentType === 'NEEDS_CLARIFICATION') {
      if (intent.partialContext) {
        pendingStore.setPending({
          deviceId,
          sessionId,
          intent: {
            intentType: 'CLARIFICATION',
            clarificationType: intent.clarificationType,
            partialContext: intent.partialContext
          }
        });
      }
      return {
        handled: true,
        reply: intent.reply,
        reminderAction: {
          status: 'NEEDS_CLARIFICATION',
          clarificationType: intent.clarificationType || 'MISSING_INFO',
          confirmationRequired: false
        }
      };
    }

    if (
      intent.intentType === 'CREATE_REMINDER'
      || intent.intentType === 'CREATE_RECURRING_REMINDER'
      || intent.intentType === 'CONFIGURE_HYDRATION'
    ) {
      const pending = pendingStore.setPending({ deviceId, sessionId, intent });
      return {
        handled: true,
        reply: formatProposalReply(intent, { todayDateStr }),
        reminderAction: {
          status: 'CONFIRMATION_REQUIRED',
          confirmationRequired: true,
          pendingIntentId: pending.intentId,
          expiresAt: pending.expiresAt,
          intentType: intent.intentType,
          proposal: intent.reminderData || intent.hydrationPatch
        }
      };
    }

    if (intent.intentType === 'LIST_REMINDERS') {
      const all = await scheduleService.listReminders(deviceId);
      const filtered = all.filter((r) => {
        if (r.enabled === false) return false;
        if (intent.dateFilter && r.startDate !== intent.dateFilter) return false;
        return true;
      });
      if (filtered.length === 0) {
        return {
          handled: true,
          reply: intent.dateFilter
            ? `You have no active reminders for ${formatHumanDate(intent.dateFilter, todayDateStr)}.`
            : 'You have no active reminders right now.',
          reminderAction: {
            status: 'LISTED',
            intentType: 'LIST_REMINDERS',
            reminders: []
          }
        };
      }
      const shown = filtered.slice(0, MAX_LIST_IN_CHAT);
      const lines = shown.map((r) => formatReminderLine(r, todayDateStr)).join('\n');
      return {
        handled: true,
        reply: `Here are your active reminders:\n${lines}`,
        reminderAction: {
          status: 'LISTED',
          intentType: 'LIST_REMINDERS',
          total: filtered.length,
          reminders: shown
        }
      };
    }

    if (intent.intentType === 'CANCEL_REMINDER') {
      const all = await scheduleService.listReminders(deviceId);
      const matches = findMatchingReminders(all, {
        query: intent.query,
        matchTime: intent.matchTime,
        matchDate: intent.matchDate
      });

      if (matches.length === 0) {
        return {
          handled: true,
          reply: 'I could not find an active reminder matching that description.',
          reminderAction: {
            status: 'NOT_FOUND',
            intentType: 'CANCEL_REMINDER'
          }
        };
      }

      if (matches.length > 1) {
        const choices = matches.slice(0, 5).map((r) => formatReminderLine(r, todayDateStr)).join('\n');
        return {
          handled: true,
          reply: `I found multiple matching reminders. Which one should I cancel?\n${choices}`,
          reminderAction: {
            status: 'DISAMBIGUATION_REQUIRED',
            intentType: 'CANCEL_REMINDER',
            candidates: matches.slice(0, 5).map((r) => ({
              id: r.id,
              title: r.title,
              startDate: r.startDate,
              startTime: r.startTime
            }))
          }
        };
      }

      const target = matches[0];
      await scheduleService.deleteReminder(deviceId, target.id);
      return {
        handled: true,
        reply: `Cancelled your reminder "${target.title}" (${formatHumanTime(target.startTime)} on ${formatHumanDate(target.startDate, todayDateStr)}).`,
        reminderAction: {
          status: 'CANCELLED_REMINDER',
          intentType: 'CANCEL_REMINDER',
          reminder: target
        }
      };
    }

    if (intent.intentType === 'UPDATE_REMINDER') {
      const all = await scheduleService.listReminders(deviceId);
      const matches = findMatchingReminders(all, { query: intent.query });

      if (matches.length === 0) {
        return {
          handled: true,
          reply: `I could not find an active reminder matching "${intent.query || 'that'}".`,
          reminderAction: { status: 'NOT_FOUND', intentType: 'UPDATE_REMINDER' }
        };
      }

      if (matches.length > 1) {
        const choices = matches.slice(0, 5).map((r) => formatReminderLine(r, todayDateStr)).join('\n');
        return {
          handled: true,
          reply: `Multiple reminders matched "${intent.query}". Which one do you want to update?\n${choices}`,
          reminderAction: {
            status: 'DISAMBIGUATION_REQUIRED',
            intentType: 'UPDATE_REMINDER',
            candidates: matches.slice(0, 5).map((r) => ({
              id: r.id,
              title: r.title,
              startDate: r.startDate,
              startTime: r.startTime
            }))
          }
        };
      }

      const target = matches[0];
      const patch = {};
      if (intent.patch?.startDate) patch.startDate = intent.patch.startDate;
      if (intent.patch?.startTime) patch.startTime = intent.patch.startTime;
      if (intent.patch?.title) {
        patch.title = intent.patch.title;
        patch.message = intent.patch.title;
      }

      const updated = await scheduleService.updateReminder(deviceId, target.id, patch);
      return {
        handled: true,
        reply: `Updated "${updated.title}" to ${formatHumanTime(updated.startTime)} on ${formatHumanDate(updated.startDate, todayDateStr)}.`,
        reminderAction: {
          status: 'UPDATED_REMINDER',
          intentType: 'UPDATE_REMINDER',
          reminder: updated
        }
      };
    }

    if (intent.intentType === 'SNOOZE_REMINDER') {
      if (!reminderQueueService) {
        throw new AppError(500, 'SERVICE_UNAVAILABLE', 'Reminder queue service unavailable');
      }
      const all = await scheduleService.listReminders(deviceId);
      const displayed = all.filter((r) => r.displayState === 'DISPLAYED');
      let candidates = intent.query
        ? findMatchingReminders(all, { query: intent.query })
        : (displayed.length > 0 ? displayed : findMatchingReminders(all, {}));

      if (candidates.length === 0) {
        return {
          handled: true,
          reply: 'There is no matching reminder to snooze right now.',
          reminderAction: { status: 'NOT_FOUND', intentType: 'SNOOZE_REMINDER' }
        };
      }

      if (candidates.length > 1 && displayed.length !== 1) {
        const choices = candidates.slice(0, 5).map((r) => formatReminderLine(r, todayDateStr)).join('\n');
        return {
          handled: true,
          reply: `Which reminder would you like to snooze for ${intent.snoozeMinutes} minutes?\n${choices}`,
          reminderAction: {
            status: 'DISAMBIGUATION_REQUIRED',
            intentType: 'SNOOZE_REMINDER',
            candidates: candidates.slice(0, 5).map((r) => ({
              id: r.id,
              title: r.title,
              startDate: r.startDate,
              startTime: r.startTime
            }))
          }
        };
      }

      const target = displayed.length === 1 && !intent.query ? displayed[0] : candidates[0];
      const snoozed = await reminderQueueService.snoozeReminder(deviceId, target.id, {
        snoozeMinutes: intent.snoozeMinutes
      });
      return {
        handled: true,
        reply: `Snoozed "${snoozed.title}" for ${intent.snoozeMinutes} minutes.`,
        reminderAction: {
          status: 'SNOOZED_REMINDER',
          intentType: 'SNOOZE_REMINDER',
          snoozeMinutes: intent.snoozeMinutes,
          reminder: snoozed
        }
      };
    }

    return { handled: false };
  }

  /**
   * Runs before Gemini to handle pending confirmations/cancellations/edits,
   * clarification follow-ups, and deterministic NL reminder/hydration intents.
   */
  async function handleChatPreGemini({ deviceId, sessionId = 'default', message, pendingIntentId = null }) {
    const nowMs = nowFn();

    if (pendingIntentId) {
      // Explicit intentId check enforces cross-device 403 immediately
      pendingStore.getByIntentId(pendingIntentId, deviceId);
    }

    const sessionStatus = pendingStore.getSessionEntryStatus(deviceId, sessionId);
    const activeEntry = sessionStatus.status === 'ACTIVE' ? sessionStatus.entry : null;

    // 1. If a clarification draft is waiting in this session, check follow-up first
    if (activeEntry && activeEntry.intent?.intentType === 'CLARIFICATION') {
      const followUpIntent = resolveClarificationFollowUp(message, activeEntry.intent.partialContext, {
        deviceId,
        nowMs,
        timezone
      });
      if (followUpIntent) {
        return executeResolvedIntent({ deviceId, sessionId, intent: followUpIntent });
      }
    }

    // 2. If a confirmation entry is active or recently expired, check confirm/cancel/edit phrases
    const turn = parseConfirmationTurn(message);
    if (turn) {
      if (activeEntry && activeEntry.intent?.intentType !== 'CLARIFICATION') {
        if (turn.action === 'CONFIRM') {
          return confirmPendingIntent({ deviceId, sessionId, intentId: pendingIntentId || activeEntry.intentId });
        }
        if (turn.action === 'CANCEL') {
          return cancelPendingIntent({ deviceId, sessionId, intentId: pendingIntentId || activeEntry.intentId });
        }
        if (turn.action === 'EDIT_TITLE' || turn.action === 'EDIT_SCHEDULE') {
          return handleEditPendingTurn({ deviceId, sessionId, turn });
        }
      } else if (sessionStatus.status === 'EXPIRED' && turn.action === 'CONFIRM') {
        return confirmPendingIntent({
          deviceId,
          sessionId,
          intentId: pendingIntentId || sessionStatus.entry?.intentId || null
        });
      } else if (pendingIntentId && turn.action === 'CONFIRM') {
        return confirmPendingIntent({ deviceId, sessionId, intentId: pendingIntentId });
      } else if (pendingIntentId && turn.action === 'CANCEL') {
        return cancelPendingIntent({ deviceId, sessionId, intentId: pendingIntentId });
      }
    }

    // 3. Deterministic NL reminder / hydration / management parsing
    const nlIntent = parseNaturalLanguageReminder(message, { deviceId, nowMs, timezone });
    if (nlIntent) {
      return executeResolvedIntent({ deviceId, sessionId, intent: nlIntent });
    }

    return { handled: false };
  }

  /**
   * Runs after Gemini only if pre-Gemini did not handle the turn and Gemini emitted reminderIntent.
   */
  async function handleChatPostGemini({ deviceId, sessionId = 'default', aiResult }) {
    if (!aiResult || !isPlainObject(aiResult.reminderIntent)) {
      return { handled: false };
    }
    const validated = validateGeminiReminderIntent(aiResult.reminderIntent, {
      deviceId,
      nowMs: nowFn(),
      timezone
    });
    if (!validated) {
      return { handled: false };
    }
    return executeResolvedIntent({ deviceId, sessionId, intent: validated });
  }

  function clearSession(deviceId, sessionId = 'default') {
    pendingStore.clearSession(deviceId, sessionId);
  }

  return {
    handleChatPreGemini,
    handleChatPostGemini,
    confirmPendingIntent,
    cancelPendingIntent,
    clearSession
  };
}

module.exports = { createAiReminderHandler };
