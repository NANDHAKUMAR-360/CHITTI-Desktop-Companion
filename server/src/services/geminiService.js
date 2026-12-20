const { GoogleGenAI, Type } = require('@google/genai');
const { AppError, VALID_EMOTIONS } = require('../utils/validators');
const {
  detectMessageLanguage,
  detectExplicitLanguagePreference,
  buildMultilingualPromptRules
} = require('../ai/chittiLanguagePatterns');

const MAX_SESSIONS = 50;
const LANGUAGES = ['ENGLISH', 'TAMIL', 'TANGLISH', 'MIXED'];
const ACTION_TYPES = ['NONE', 'WAKE', 'SLEEP', 'EMOTION', 'PAGE', 'CUSTOM_TEXT'];
const MOOD_HINTS = [
  'CALM',
  'HAPPY',
  'LAUGH',
  'PLAYFUL',
  'EXCITED',
  'CARING',
  'COMFORTING',
  'SAD',
  'SHY',
  'AFFECTIONATE',
  'CURIOUS',
  'SURPRISED',
  'CONFUSED',
  'TIRED',
  'SLEEPY',
  'ANGRY',
  'DIZZY'
];
const RECOMMENDED_PAGES = ['NONE', 'CLOCK', 'WEATHER', 'TODAY', 'WATERLOG'];

const CHITTI_SYSTEM_INSTRUCTION = [
  'You are CHITTI, a warm, witty, emotionally expressive desktop companion on a user desk (Seeed XIAO ESP32-S3 with animated SH1106 OLED eyes).',
  'Speak like a real friendly buddy — natural, short (usually 1–3 sentences), warm, and never robotic or repetitive across turns.',
  buildMultilingualPromptRules(),
  'Ask occasional relevant follow-ups, avoid repeating canned greetings, avoid excessive emojis (at most 1 rare emoji or none), and preserve conversational flow.',
  'Honesty & Device Accuracy: You are an AI companion, not human (if asked "Saaptiya?" or similar, answer playfully as an AI who doesn’t eat and ask if they ate). Never claim an ESP32 OLED action happened or that CHITTI is currently awake/sleeping/showing live sensor data when [LIVE CONTEXT] marks ESP32 as OFFLINE, telemetry unavailable, or actions disabled. Distinguish network connectivity from physical OLED state: "ESP32 Connectivity: ONLINE" only means the backend/Wi-Fi heartbeat is connected, NOT that CHITTI is physically awake. "sleeping=true" / "Physical OLED State: SLEEPING" means the physical OLED eyes are asleep. Never claim "I am awake", "I am active and awake", or that the physical device is awake when confirmed telemetry says sleeping=true unless you are executing an authorized WAKE command right now. Report the actual confirmed hardware state honestly, and never invent battery percentage or hardware sensor values not present in [LIVE CONTEXT]. If ESP32 is OFFLINE, treat any telemetry in context as historical only.',
  'Do not run code or modify databases directly. For reminder or hydration configuration requests, propose a structured "reminderIntent" in Asia/Kolkata timezone and ask the user to confirm before scheduling — never claim a reminder or setting was saved before server confirmation. If asked to create a calendar event unrelated to reminders, guide them to the Calendar & Reminders tab (/calendar).',
  'For time, date, weather, special days, reminders, or water progress, rely strictly on [LIVE CONTEXT], and set "recommendedPage" to "CLOCK", "WEATHER", "TODAY", or "WATERLOG" only when displaying that OLED page genuinely fits; otherwise "NONE".',
  `Always return valid JSON with keys: "reply" (natural concise text under 450 characters, no markdown code blocks), "detectedLanguage" (${LANGUAGES.join('|')}), "responseLanguage" (${LANGUAGES.join('|')}), "actionType" (${ACTION_TYPES.join('|')}), "explicitAction" (boolean), "emotion" (${VALID_EMOTIONS.join(', ')}), "moodHint" (${MOOD_HINTS.join(', ')}), "shouldExpressEmotion" (boolean), "recommendedPage" (${RECOMMENDED_PAGES.join(', ')}), and optional "reminderIntent" object when the user asks to create, list, update, cancel, snooze a reminder or configure hydration.`,
  'Set "explicitAction" to true ONLY when the user genuinely asks CHITTI (not themselves) to wake up, go to sleep, display an emotion, or switch an OLED page. Ordinary greetings/questions ("Enna panra?", "Saaptiya?", "Thoongitiya?", "I wake up at 6", "I need rest") MUST have "explicitAction": false and "actionType": "NONE".'
].join(' ');

function sanitizeEmotionOutput(rawEmotion, rawShouldExpress) {
  if (typeof rawEmotion !== 'string') {
    return { emotion: 'NEUTRAL', shouldExpressEmotion: false };
  }
  const aliasMap = {
    LAUGH: 'HAPPY',
    LAUGHING: 'HAPPY',
    SLEEP: 'SLEEPY',
    TIRED: 'SLEEPY',
    SCARED: 'SURPRISED'
  };
  const upper = rawEmotion.trim().toUpperCase();
  const normalized = aliasMap[upper] || upper;
  if (!VALID_EMOTIONS.includes(normalized)) {
    return { emotion: 'NEUTRAL', shouldExpressEmotion: false };
  }
  return {
    emotion: normalized,
    shouldExpressEmotion: Boolean(rawShouldExpress) && normalized !== 'NEUTRAL'
  };
}

function parseModelOutput(rawText) {
  const cleaned = typeof rawText === 'string' ? rawText.trim() : '';
  if (!cleaned) {
    throw new AppError(502, 'AI_EMPTY_RESPONSE', 'Gemini returned an empty response');
  }

  try {
    const parsed = JSON.parse(cleaned);
    const reply = typeof parsed?.reply === 'string' ? parsed.reply.trim() : '';
    if (!reply) {
      throw new AppError(502, 'AI_EMPTY_RESPONSE', 'Gemini returned an empty reply');
    }
    const { emotion, shouldExpressEmotion } = sanitizeEmotionOutput(
      parsed.emotion,
      parsed.shouldExpressEmotion
    );
    const rawHint = typeof parsed?.moodHint === 'string' ? parsed.moodHint.trim().toUpperCase() : emotion;
    const moodHint = MOOD_HINTS.includes(rawHint) ? rawHint : emotion;
    const rawPage = typeof parsed?.recommendedPage === 'string' ? parsed.recommendedPage.trim().toUpperCase() : 'NONE';
    const recommendedPage = RECOMMENDED_PAGES.includes(rawPage) ? rawPage : 'NONE';
    const rawAction = typeof parsed?.actionType === 'string' ? parsed.actionType.trim().toUpperCase() : 'NONE';
    const actionType = ACTION_TYPES.includes(rawAction) ? rawAction : 'NONE';
    const detectedLang = typeof parsed?.detectedLanguage === 'string' && LANGUAGES.includes(parsed.detectedLanguage.trim().toUpperCase())
      ? parsed.detectedLanguage.trim().toUpperCase()
      : null;
    const responseLang = typeof parsed?.responseLanguage === 'string' && LANGUAGES.includes(parsed.responseLanguage.trim().toUpperCase())
      ? parsed.responseLanguage.trim().toUpperCase()
      : null;

    const reminderIntent = parsed?.reminderIntent && typeof parsed.reminderIntent === 'object' && !Array.isArray(parsed.reminderIntent)
      ? parsed.reminderIntent
      : null;

    return {
      reply: reply.slice(0, 1200),
      emotion,
      moodHint,
      shouldExpressEmotion,
      recommendedPage,
      actionType,
      explicitAction: Boolean(parsed?.explicitAction),
      detectedLanguage: detectedLang,
      responseLanguage: responseLang,
      reminderIntent
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
      throw new AppError(502, 'AI_MALFORMED_RESPONSE', 'Gemini returned a malformed JSON response');
    }
    // Fallback if model returned plain text instead of JSON
    return {
      reply: cleaned.slice(0, 1200),
      emotion: 'NEUTRAL',
      moodHint: 'CALM',
      shouldExpressEmotion: false,
      recommendedPage: 'NONE',
      actionType: 'NONE',
      explicitAction: false,
      reminderIntent: null,
      detectedLanguage: null,
      responseLanguage: null
    };
  }
}

function classifyGeminiError(err) {
  if (err instanceof AppError) return err;
  const status = err?.status || err?.statusCode || err?.code;
  const msg = String(err?.message || err || '');

  if (err?.name === 'AbortError' || /aborted|timed?\s*out/i.test(msg)) {
    return new AppError(504, 'AI_TIMEOUT', 'Gemini AI request timed out');
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|rate\s*limit|quota/i.test(msg)) {
    const quotaExhausted = /RESOURCE_EXHAUSTED|quota/i.test(msg);
    const retryMatch = msg.match(/retry(?:\s+in|\s+after)?\s+(\d+(?:\.\d+)?)\s*s/i);
    const retryAfterSec = retryMatch ? Math.ceil(Number.parseFloat(retryMatch[1])) : null;
    const message = quotaExhausted
      ? `Gemini AI quota/rate limit reached.${retryAfterSec ? ` Try again in ~${retryAfterSec}s.` : ' Please wait briefly and try again.'}`
      : 'Gemini AI rate limit exceeded. Please wait a few seconds and retry.';
    return new AppError(429, 'AI_RATE_LIMITED', message, {
      quotaExhausted,
      ...(retryAfterSec ? { retryAfterSec } : {})
    });
  }
  if (status === 401 || status === 403 || /API\s*key|PERMISSION_DENIED/i.test(msg)) {
    return new AppError(502, 'AI_AUTH_ERROR', 'Gemini AI authentication failed on backend');
  }
  return new AppError(502, 'AI_UPSTREAM_ERROR', 'Gemini AI service is temporarily unavailable');
}

function normalizeChatMessage(message) {
  return String(message ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function createGeminiService({ config, logger, aiClientFactory = null }) {
  const sessions = new Map();
  const sessionLanguages = new Map();
  const inFlightChats = new Map();
  let client = null;

  function isConfigured() {
    return Boolean(config.geminiApiKey && config.geminiApiKey.trim().length > 0);
  }

  function getClient() {
    if (!isConfigured()) {
      throw new AppError(
        503,
        'AI_NOT_CONFIGURED',
        'GEMINI_API_KEY is not configured in server/.env'
      );
    }
    if (!client) {
      client = aiClientFactory
        ? aiClientFactory({ apiKey: config.geminiApiKey })
        : new GoogleGenAI({ apiKey: config.geminiApiKey });
    }
    return client;
  }

  function getOrCreateHistory(sessionId) {
    if (sessions.has(sessionId)) {
      const existing = sessions.get(sessionId);
      // Touch for LRU ordering
      sessions.delete(sessionId);
      sessions.set(sessionId, existing);
      return existing;
    }
    if (sessions.size >= MAX_SESSIONS) {
      const oldestKey = sessions.keys().next().value;
      sessions.delete(oldestKey);
    }
    const created = [];
    sessions.set(sessionId, created);
    return created;
  }

  function clearSession(sessionId) {
    sessionLanguages.delete(sessionId);
    const sid = String(sessionId ?? 'default');
    for (const key of inFlightChats.keys()) {
      if (JSON.parse(key)[0] === sid) {
        inFlightChats.delete(key);
      }
    }
    return sessions.delete(sessionId);
  }

  function getStatus() {
    return {
      configured: isConfigured(),
      model: config.geminiModel,
      timeoutMs: config.geminiTimeoutMs,
      maxHistoryTurns: config.geminiMaxHistoryTurns,
      supportedEmotions: VALID_EMOTIONS
    };
  }

  async function chat({ message, sessionId = 'default', contextBlock = '', preferredLanguage = null }) {
    const normalizedMessage = normalizeChatMessage(message);
    const dedupeKey = JSON.stringify([String(sessionId ?? 'default'), normalizedMessage]);
    if (inFlightChats.has(dedupeKey)) {
      return inFlightChats.get(dedupeKey);
    }

    let settled = false;
    let trackedPromise;

    const executeChat = async () => {
      try {
        const ai = getClient();
        const history = getOrCreateHistory(sessionId);
        const maxItems = (config.geminiMaxHistoryTurns || 12) * 2;

        const localDetectedLang = detectMessageLanguage(message);
        const explicitLangOverride = preferredLanguage || detectExplicitLanguagePreference(message);
        if (explicitLangOverride) {
          sessionLanguages.set(sessionId, explicitLangOverride);
        } else if (!sessionLanguages.has(sessionId) || localDetectedLang !== 'ENGLISH') {
          sessionLanguages.set(sessionId, localDetectedLang);
        }
        const targetReplyLang = explicitLangOverride || sessionLanguages.get(sessionId) || localDetectedLang;

        const contents = [
          ...history.slice(-maxItems),
          { role: 'user', parts: [{ text: message }] }
        ];

        const langDirective = `Language Context: detectedInput=${localDetectedLang}, preferredSessionLanguage=${targetReplyLang}. Respond naturally in ${targetReplyLang}.`;
        const fullSystemInstruction = contextBlock
          ? `${CHITTI_SYSTEM_INSTRUCTION}\n\n${langDirective}\n\n[LIVE CONTEXT]\n${contextBlock}`
          : `${CHITTI_SYSTEM_INSTRUCTION}\n\n${langDirective}`;

        const startedAt = Date.now();
        const abortController = new AbortController();
        let timerId = null;

        try {
          const timeoutPromise = new Promise((_, reject) => {
            timerId = setTimeout(() => {
              abortController.abort();
              reject(new AppError(504, 'AI_TIMEOUT', `Gemini request timed out after ${config.geminiTimeoutMs}ms`));
            }, config.geminiTimeoutMs);
          });

          const callGenerate = () => ai.models.generateContent({
            model: config.geminiModel,
            contents,
            config: {
              abortSignal: abortController.signal,
              systemInstruction: fullSystemInstruction,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  reply: { type: Type.STRING, description: 'Natural conversational response as CHITTI.' },
                  detectedLanguage: { type: Type.STRING, enum: LANGUAGES },
                  responseLanguage: { type: Type.STRING, enum: LANGUAGES },
                  actionType: { type: Type.STRING, enum: ACTION_TYPES },
                  explicitAction: { type: Type.BOOLEAN },
                  emotion: {
                    type: Type.STRING,
                    enum: VALID_EMOTIONS,
                    description: 'Suggested firmware-supported CHITTI OLED emotion.'
                  },
                  moodHint: {
                    type: Type.STRING,
                    enum: MOOD_HINTS,
                    description: 'Nuanced conversational mood cue.'
                  },
                  shouldExpressEmotion: {
                    type: Type.BOOLEAN,
                    description: 'True when an expressive OLED emotion reaction fits naturally.'
                  },
                  recommendedPage: {
                    type: Type.STRING,
                    enum: RECOMMENDED_PAGES,
                    description: 'OLED utility page if user explicitly asked about time, weather, today, or water.'
                  },
                  reminderIntent: {
                    type: Type.OBJECT,
                    description: 'Optional structured reminder or hydration intent for server validation and confirmation.',
                    properties: {
                      intentType: {
                        type: Type.STRING,
                        enum: [
                          'NONE',
                          'CREATE_REMINDER',
                          'CREATE_RECURRING_REMINDER',
                          'LIST_REMINDERS',
                          'CANCEL_REMINDER',
                          'UPDATE_REMINDER',
                          'SNOOZE_REMINDER',
                          'CONFIGURE_HYDRATION'
                        ]
                      },
                      title: { type: Type.STRING },
                      message: { type: Type.STRING },
                      type: { type: Type.STRING, enum: ['ONE_TIME', 'HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY_BIRTHDAY'] },
                      startDate: { type: Type.STRING },
                      startTime: { type: Type.STRING },
                      repeatDaysOfWeek: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                      repeatIntervalHours: { type: Type.INTEGER },
                      reminderCategory: { type: Type.STRING, enum: ['WATER', 'BIRTHDAY', 'OCCASION', 'CUSTOM'] },
                      targetQuery: { type: Type.STRING },
                      snoozeMinutes: { type: Type.INTEGER },
                      waterGoal: { type: Type.INTEGER },
                      waterIntervalMinutes: { type: Type.INTEGER },
                      waterStartHour: { type: Type.INTEGER },
                      waterEndHour: { type: Type.INTEGER },
                      waterReminderEnabled: { type: Type.BOOLEAN }
                    }
                  }
                },
                required: ['reply', 'emotion', 'shouldExpressEmotion', 'actionType', 'explicitAction']
              }
            }
          });

          const generateWithTransientRetry = async () => {
            try {
              return await callGenerate();
            } catch (err) {
              if (abortController.signal.aborted) throw err;
              const mapped = classifyGeminiError(err);
              const remainingMs = config.geminiTimeoutMs - (Date.now() - startedAt);
              if (mapped.code === 'AI_UPSTREAM_ERROR' && remainingMs > 250) {
                await new Promise((r) => setTimeout(r, 60));
                if (abortController.signal.aborted) throw err;
                return callGenerate();
              }
              throw err;
            }
          };

          const response = await Promise.race([generateWithTransientRetry(), timeoutPromise]);
          const rawText = typeof response?.text === 'function' ? response.text() : response?.text;
          const result = parseModelOutput(rawText);
          const detectedLanguage = result.detectedLanguage || localDetectedLang;
          const responseLanguage = result.responseLanguage || targetReplyLang;

          // Store compact clean turns in session history (avoid bloating history with action flags or ephemeral context)
          history.push({ role: 'user', parts: [{ text: message }] });
          history.push({
            role: 'model',
            parts: [{
              text: JSON.stringify({
                reply: result.reply,
                responseLanguage,
                emotion: result.emotion
              })
            }]
          });
          if (history.length > maxItems) {
            history.splice(0, history.length - maxItems);
          }

          const latencyMs = Date.now() - startedAt;
          logger.info('Gemini chat completed', {
            sessionId,
            model: config.geminiModel,
            detectedLanguage,
            responseLanguage,
            actionType: result.actionType,
            explicitAction: result.explicitAction,
            emotion: result.emotion,
            moodHint: result.moodHint,
            shouldExpressEmotion: result.shouldExpressEmotion,
            recommendedPage: result.recommendedPage,
            replyLength: result.reply.length,
            latencyMs
          });

          return {
            ...result,
            detectedLanguage,
            responseLanguage,
            sessionPreferredLanguage: sessionLanguages.get(sessionId) || responseLanguage,
            sessionId,
            model: config.geminiModel,
            latencyMs
          };
        } catch (err) {
          const mapped = classifyGeminiError(err);
          logger.warn('Gemini chat error', {
            sessionId,
            code: mapped.code,
            statusCode: mapped.statusCode
          });
          throw mapped;
        } finally {
          if (timerId) clearTimeout(timerId);
        }
      } finally {
        settled = true;
        if (trackedPromise && inFlightChats.get(dedupeKey) === trackedPromise) {
          inFlightChats.delete(dedupeKey);
        }
      }
    };

    trackedPromise = executeChat();
    if (!settled) {
      inFlightChats.set(dedupeKey, trackedPromise);
    }
    return trackedPromise;
  }

  /**
   * Ephemeral speech-to-text transcription using Gemini multimodal inlineData.
   * Audio bytes stay strictly in RAM for the single request and are never persisted.
   */
  async function transcribeAudio({ audioBase64, mimeType, language = 'en-US' }) {
    const ai = getClient();
    const startedAt = Date.now();
    const abortController = new AbortController();
    let timerId = null;

    try {
      const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
          abortController.abort();
          reject(new AppError(504, 'AI_TIMEOUT', `Gemini transcription timed out after ${config.geminiTimeoutMs}ms`));
        }, config.geminiTimeoutMs);
      });

      const generatePromise = ai.models.generateContent({
        model: config.geminiModel,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: audioBase64
                }
              },
              {
                text: `Transcribe the spoken speech accurately (expected language: ${language}). Do not answer the question or add commentary. If only silence or background noise is present, return an empty string.`
              }
            ]
          }
        ],
        config: {
          abortSignal: abortController.signal,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              transcript: { type: Type.STRING, description: 'Exact verbatim transcription of speech or empty string.' },
              detectedLanguage: { type: Type.STRING, description: 'Detected language tag.' }
            },
            required: ['transcript']
          }
        }
      });

      const response = await Promise.race([generatePromise, timeoutPromise]);
      const rawText = typeof response?.text === 'function' ? response.text() : response?.text;
      const cleaned = typeof rawText === 'string' ? rawText.trim() : '';
      let transcript = '';
      let detectedLanguage = language;

      if (cleaned) {
        let parsed = null;
        let parsedAsJson = false;
        try {
          parsed = JSON.parse(cleaned);
          parsedAsJson = true;
        } catch {
          if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
            throw new AppError(502, 'AI_MALFORMED_RESPONSE', 'Gemini returned an invalid transcription response');
          }
          transcript = cleaned;
        }

        if (parsedAsJson) {
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.transcript !== 'string') {
            throw new AppError(502, 'AI_MALFORMED_RESPONSE', 'Gemini returned an invalid transcription response');
          }
          transcript = parsed.transcript.trim();
          if (typeof parsed.detectedLanguage === 'string' && parsed.detectedLanguage.trim()) {
            detectedLanguage = parsed.detectedLanguage.trim();
          }
        }
      }

      const latencyMs = Date.now() - startedAt;
      logger.info('Gemini audio transcription completed', {
        mimeType,
        language,
        transcriptLength: transcript.length,
        latencyMs
      });

      return {
        transcript: transcript.slice(0, 1000),
        detectedLanguage,
        model: config.geminiModel,
        latencyMs
      };
    } catch (err) {
      const mapped = classifyGeminiError(err);
      logger.warn('Gemini transcription error', {
        code: mapped.code,
        statusCode: mapped.statusCode
      });
      throw mapped;
    } finally {
      if (timerId) clearTimeout(timerId);
    }
  }

  return {
    isConfigured,
    getStatus,
    chat,
    transcribeAudio,
    clearSession
  };
}

module.exports = {
  createGeminiService,
  sanitizeEmotionOutput,
  parseModelOutput
};
