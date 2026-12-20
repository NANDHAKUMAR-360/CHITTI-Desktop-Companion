const {
  AppError,
  isPlainObject,
  validateOptionalString,
  validateAiChatRequest,
  validateAiSessionId,
  validateAiTranscribeRequest,
  validateDeviceId,
  validateProactiveSettingsPatch,
  validateProactiveCheckRequest,
  VALID_AI_LANGUAGES,
  VALID_EMOTIONS
} = require('../utils/validators');
const { buildCompanionContext, classifyRequestRoute } = require('../services/companionContext');

function createAiController({
  geminiService,
  emotionEngine,
  actionPlanner,
  proactiveService,
  commandService,
  deviceService,
  scheduleService,
  aiReminderHandler = null,
  config
}) {
  async function getStatus(_req, res) {
    res.json({
      ok: true,
      ...geminiService.getStatus(),
      supportedLanguages: VALID_AI_LANGUAGES,
      transcribeFallbackSupported: true
    });
  }

  async function getContext(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const { summary } = await buildCompanionContext({
        deviceId,
        deviceService,
        scheduleService,
        commandService,
        config,
        resolveWakeOverride: ({ device, recentCommands, pendingCommands }) =>
          actionPlanner.reconcileWakeOverride(deviceId, { device, recentCommands, pendingCommands })
      });
      res.json({
        ok: true,
        context: summary
      });
    } catch (err) {
      next(err);
    }
  }

  async function chat(req, res, next) {
    try {
      const parsed = validateAiChatRequest(req.body, config.defaultDeviceId);
      const { device, recentCommands, pendingCommands, summary, contextBlock } = await buildCompanionContext({
        deviceId: parsed.deviceId,
        deviceService,
        scheduleService,
        commandService,
        config,
        resolveWakeOverride: ({ device: curDev, recentCommands: recCmds, pendingCommands: pendCmds }) =>
          actionPlanner.reconcileWakeOverride(parsed.deviceId, {
            device: curDev,
            recentCommands: recCmds,
            pendingCommands: pendCmds
          })
      });

      const effectiveExecuteActions = parsed.hasExecuteActions
        ? parsed.executeActions
        : parsed.dispatchEmotion;
      const effectiveDispatchEmotion = parsed.dispatchEmotion;
      const actionContextNote =
        `Hardware Authorization: executeActions=${effectiveExecuteActions}, dispatchEmotion=${effectiveDispatchEmotion}, wakeOverrideActive=${summary.wakeOverrideActive}`;

      if (aiReminderHandler) {
        const preOutcome = await aiReminderHandler.handleChatPreGemini({
          deviceId: parsed.deviceId,
          sessionId: parsed.sessionId,
          message: parsed.message,
          pendingIntentId: parsed.pendingIntentId
        });
        if (preOutcome?.handled) {
          return res.json({
            ok: true,
            reply: preOutcome.reply,
            routeCategory: 'REMINDER',
            emotion: 'CARING',
            moodHint: 'CARING',
            shouldExpressEmotion: false,
            recommendedPage: 'NONE',
            contextSummary: summary,
            sessionId: parsed.sessionId,
            model: 'chitti-reminder-nlu',
            latencyMs: 0,
            language: {
              detected: 'ENGLISH',
              response: 'ENGLISH',
              sessionPreferred: parsed.preferredLanguage
            },
            actionIntent: {
              actionType: 'NONE',
              explicitAction: false,
              priorityTier: 0,
              targetEmotion: null,
              targetPage: 'NONE',
              source: 'reminder-nlu',
              authorized: false,
              statusLabel: 'Reminder Assistant',
              wakeOverrideActive: summary.wakeOverrideActive
            },
            physicalActionDispatched: false,
            emotionDispatched: false,
            commandDispatched: false,
            emotionDecision: {
              mappedFrom: 'CARING',
              deduplicated: false,
              cooldownRemainingMs: 0,
              reason: 'Handled by reminder assistant'
            },
            commands: [],
            reminderAction: preOutcome.reminderAction
          });
        }
      }

      const aiResult = await geminiService.chat({
        message: parsed.message,
        sessionId: parsed.sessionId,
        contextBlock: `${contextBlock}\n${actionContextNote}`,
        preferredLanguage: parsed.preferredLanguage
      });

      if (aiReminderHandler && aiResult.reminderIntent) {
        const postOutcome = await aiReminderHandler.handleChatPostGemini({
          deviceId: parsed.deviceId,
          sessionId: parsed.sessionId,
          aiResult
        });
        if (postOutcome?.handled) {
          return res.json({
            ok: true,
            reply: postOutcome.reply,
            routeCategory: 'REMINDER',
            emotion: aiResult.emotion || 'CARING',
            moodHint: aiResult.moodHint || 'CARING',
            shouldExpressEmotion: false,
            recommendedPage: 'NONE',
            contextSummary: summary,
            sessionId: aiResult.sessionId,
            model: aiResult.model,
            latencyMs: aiResult.latencyMs,
            language: {
              detected: aiResult.detectedLanguage,
              response: aiResult.responseLanguage,
              sessionPreferred: aiResult.sessionPreferredLanguage
            },
            actionIntent: {
              actionType: 'NONE',
              explicitAction: false,
              priorityTier: 0,
              targetEmotion: null,
              targetPage: 'NONE',
              source: 'gemini-reminder-intent',
              authorized: false,
              statusLabel: 'Reminder Assistant',
              wakeOverrideActive: summary.wakeOverrideActive
            },
            physicalActionDispatched: false,
            emotionDispatched: false,
            commandDispatched: false,
            emotionDecision: {
              mappedFrom: aiResult.emotion || 'CARING',
              deduplicated: false,
              cooldownRemainingMs: 0,
              reason: 'Handled by structured reminder assistant'
            },
            commands: [],
            reminderAction: postOutcome.reminderAction
          });
        }
      }

      if (proactiveService) {
        setImmediate(() => {
          proactiveService
            .recordUserActivity(parsed.deviceId, { minSyncIntervalMs: 30000 })
            .catch(() => {});
        });
      }

      const actionIntent = actionPlanner.resolveActionIntent({
        userMessage: parsed.message,
        aiResult
      });

      const executionPlan = actionPlanner.buildExecutionPlan({
        deviceId: parsed.deviceId,
        intent: actionIntent,
        device,
        executeActions: effectiveExecuteActions,
        pendingCommands,
        recentCommands
      });

      const decision = emotionEngine.evaluate({
        deviceId: parsed.deviceId,
        userMessage: parsed.message,
        aiResult: {
          ...aiResult,
          emotion: actionIntent.targetEmotion || aiResult.emotion
        },
        device,
        dispatchOptIn: effectiveDispatchEmotion === true,
        wakeOverrideActive: executionPlan.wakeOverrideActive
      });

      const queuedCommands = [];
      let physicalActionDispatched = false;
      let emotionDispatched = false;

      // Priority 1..3: Explicit User Physical Action (WAKE, SLEEP, Explicit EMOTION, Explicit PAGE)
      if (executionPlan.shouldExecute && executionPlan.commandsToQueue.length > 0) {
        for (const cmdSpec of executionPlan.commandsToQueue) {
          const created = await commandService.createCommand({
            deviceId: parsed.deviceId,
            type: cmdSpec.type,
            payload: cmdSpec.payload
          });
          queuedCommands.push(created);
          if (cmdSpec.type === 'EMOTION') {
            emotionEngine.recordDispatched(parsed.deviceId, { emotion: cmdSpec.payload.emotion });
          } else if (cmdSpec.type === 'PAGE') {
            emotionEngine.recordDispatched(parsed.deviceId, { page: cmdSpec.payload.page });
          }
        }
        physicalActionDispatched = queuedCommands.length > 0;
      } else if (actionIntent.actionType === 'NONE') {
        // Priority 4: Contextual AI Mood Sync (only when user opted into Mood Sync)
        if (decision.shouldDispatchPage && decision.recommendedPage !== 'NONE') {
          const created = await commandService.createCommand({
            deviceId: parsed.deviceId,
            type: 'PAGE',
            payload: {
              page: decision.recommendedPage,
              durationMs: 7000,
              wakeIfSleeping: true
            }
          });
          queuedCommands.push(created);
          emotionEngine.recordDispatched(parsed.deviceId, { page: decision.recommendedPage });
          emotionDispatched = true;
        } else if (
          decision.shouldDispatchEmotion &&
          VALID_EMOTIONS.includes(decision.emotion) &&
          decision.emotion !== 'NEUTRAL'
        ) {
          const created = await commandService.createCommand({
            deviceId: parsed.deviceId,
            type: 'EMOTION',
            payload: {
              emotion: decision.emotion,
              durationMs: decision.durationMs,
              priority: 2,
              wakeIfSleeping: executionPlan.wakeOverrideActive
            }
          });
          queuedCommands.push(created);
          emotionEngine.recordDispatched(parsed.deviceId, { emotion: decision.emotion });
          emotionDispatched = true;
        }
      }

      const primaryCommand = queuedCommands[0] || null;
      const commandDispatched = queuedCommands.length > 0;
      const recommendedPage = actionIntent.targetPage !== 'NONE' ? actionIntent.targetPage : decision.recommendedPage;
      const routeCategory = classifyRequestRoute({
        userMessage: parsed.message,
        actionType: actionIntent.actionType,
        recommendedPage
      });

      res.json({
        ok: true,
        reply: aiResult.reply,
        routeCategory,
        emotion: actionIntent.explicitAction ? actionIntent.targetEmotion : decision.emotion,
        moodHint: decision.moodHint,
        shouldExpressEmotion: decision.shouldExpressEmotion,
        recommendedPage,
        contextSummary: summary,
        sessionId: aiResult.sessionId,
        model: aiResult.model,
        latencyMs: aiResult.latencyMs,
        language: {
          detected: aiResult.detectedLanguage,
          response: aiResult.responseLanguage,
          sessionPreferred: aiResult.sessionPreferredLanguage
        },
        actionIntent: {
          actionType: actionIntent.actionType,
          explicitAction: actionIntent.explicitAction,
          priorityTier: actionIntent.priorityTier,
          targetEmotion: actionIntent.targetEmotion,
          targetPage: actionIntent.targetPage,
          source: actionIntent.source,
          authorized: executionPlan.authorized,
          statusLabel: executionPlan.statusLabel,
          wakeOverrideActive: executionPlan.wakeOverrideActive
        },
        physicalActionDispatched,
        emotionDispatched,
        commandDispatched,
        emotionDecision: {
          mappedFrom: decision.mappedFrom,
          deduplicated: physicalActionDispatched ? false : decision.deduplicated,
          cooldownRemainingMs: physicalActionDispatched ? 0 : decision.cooldownRemainingMs,
          reason: physicalActionDispatched ? `Executed ${actionIntent.actionType}` : decision.reason
        },
        ...(primaryCommand ? { command: primaryCommand, commands: queuedCommands } : { commands: [] })
      });
    } catch (err) {
      next(err);
    }
  }

  async function transcribe(req, res, next) {
    try {
      const parsed = validateAiTranscribeRequest(req.body);
      const result = await geminiService.transcribeAudio(parsed);
      res.json({
        ok: true,
        ...result
      });
    } catch (err) {
      next(err);
    }
  }

  async function resetSession(req, res, next) {
    try {
      const sessionId = validateAiSessionId(req.params.sessionId);
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const cleared = geminiService.clearSession(sessionId);
      if (aiReminderHandler) {
        aiReminderHandler.clearSession(deviceId, sessionId);
      }
      res.json({
        ok: true,
        sessionId,
        cleared
      });
    } catch (err) {
      next(err);
    }
  }

  async function confirmReminder(req, res, next) {
    try {
      if (!aiReminderHandler) {
        throw new AppError(500, 'SERVICE_UNAVAILABLE', 'AI reminder handler is unavailable');
      }
      const body = req.body === undefined ? {} : req.body;
      if (!isPlainObject(body)) {
        throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
      }
      const deviceId = validateDeviceId(body.deviceId, config.defaultDeviceId);
      const sessionId = validateAiSessionId(body.sessionId);
      const rawId = body.pendingIntentId !== undefined ? body.pendingIntentId : body.intentId;
      const intentId = rawId !== undefined && rawId !== null
        ? validateOptionalString(rawId, 'pendingIntentId', 100)
        : null;

      const outcome = await aiReminderHandler.confirmPendingIntent({
        deviceId,
        sessionId,
        intentId,
        throwOnError: true
      });
      res.json({
        ok: true,
        deviceId,
        sessionId,
        reply: outcome.reply,
        reminderAction: outcome.reminderAction
      });
    } catch (err) {
      next(err);
    }
  }

  async function cancelReminder(req, res, next) {
    try {
      if (!aiReminderHandler) {
        throw new AppError(500, 'SERVICE_UNAVAILABLE', 'AI reminder handler is unavailable');
      }
      const body = req.body === undefined ? {} : req.body;
      if (!isPlainObject(body)) {
        throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
      }
      const deviceId = validateDeviceId(body.deviceId, config.defaultDeviceId);
      const sessionId = validateAiSessionId(body.sessionId);
      const rawId = body.pendingIntentId !== undefined ? body.pendingIntentId : body.intentId;
      const intentId = rawId !== undefined && rawId !== null
        ? validateOptionalString(rawId, 'pendingIntentId', 100)
        : null;

      const outcome = await aiReminderHandler.cancelPendingIntent({
        deviceId,
        sessionId,
        intentId,
        throwOnError: true
      });
      res.json({
        ok: true,
        deviceId,
        sessionId,
        reply: outcome.reply,
        reminderAction: outcome.reminderAction
      });
    } catch (err) {
      next(err);
    }
  }

  async function getProactiveState(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const state = await proactiveService.getStateSnapshot(deviceId);
      res.json({
        ok: true,
        deviceId,
        ...state
      });
    } catch (err) {
      next(err);
    }
  }

  async function updateProactiveSettings(req, res, next) {
    try {
      const { deviceId, patch } = validateProactiveSettingsPatch(
        req.body,
        config.defaultDeviceId,
        config.defaultTimezone
      );
      const state = await proactiveService.updatePreferences(deviceId, patch);
      res.json({
        ok: true,
        deviceId,
        ...state
      });
    } catch (err) {
      next(err);
    }
  }

  async function checkProactive(req, res, next) {
    try {
      const { deviceId, clientActive, preferredLanguage } = validateProactiveCheckRequest(
        req.body,
        config.defaultDeviceId
      );
      const outcome = await proactiveService.evaluateAndMaybeTrigger({
        deviceId,
        preferredLanguage,
        clientActive
      });
      res.json({
        ok: true,
        deviceId,
        ...outcome
      });
    } catch (err) {
      next(err);
    }
  }

  return {
    getStatus,
    getContext,
    chat,
    confirmReminder,
    cancelReminder,
    transcribe,
    resetSession,
    getProactiveState,
    updateProactiveSettings,
    checkProactive
  };
}

module.exports = { createAiController };
