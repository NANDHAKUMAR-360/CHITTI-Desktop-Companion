/**
 * Centralized, extensible language knowledge registry for CHITTI AI.
 * Supports Tamil, English, Tanglish (romanized spoken Tamil), and mixed-language chat.
 * Organized into 15 structured intent & conversational categories without duplicating rules.
 */

const SHARED_INTENTS = {
  WAKE: { action: 'WAKE', emotion: 'HAPPY', page: 'NONE', minConfidence: 0.8 },
  SLEEP: { action: 'SLEEP', emotion: 'SLEEPY', page: 'NONE', minConfidence: 0.8 },
  HAPPY_CMD: { action: 'EMOTION', emotion: 'HAPPY', page: 'NONE', minConfidence: 0.78 },
  ANGRY_CMD: { action: 'EMOTION', emotion: 'ANGRY', page: 'NONE', minConfidence: 0.8 },
  EXCITED_SHARE: { action: 'EMOTION', emotion: 'EXCITED', page: 'NONE', minConfidence: 0.72 },
  SAD_EMPATHY: { action: 'EMOTION', emotion: 'SAD', page: 'NONE', minConfidence: 0.7 },
  LOVE_AFFECTION: { action: 'EMOTION', emotion: 'LOVE', page: 'NONE', minConfidence: 0.75 },
  CLOCK_PAGE: { action: 'PAGE', emotion: 'CURIOUS', page: 'CLOCK', minConfidence: 0.78 },
  WEATHER_PAGE: { action: 'PAGE', emotion: 'CURIOUS', page: 'WEATHER', minConfidence: 0.78 },
  TODAY_PAGE: { action: 'PAGE', emotion: 'CURIOUS', page: 'TODAY', minConfidence: '0.75' },
  CONVERSATION: { action: 'NONE', emotion: 'CURIOUS', page: 'NONE', minConfidence: 0.6 },
  MOTIVATION: { action: 'EMOTION', emotion: 'HAPPY', page: 'NONE', minConfidence: 0.68 },
  GREETING: { action: 'EMOTION', emotion: 'HAPPY', page: 'NONE', minConfidence: 0.65 },
  GOODBYE: { action: 'EMOTION', emotion: 'SLEEPY', page: 'NONE', minConfidence: 0.65 },
  CLARIFICATION: { action: 'EMOTION', emotion: 'CONFUSED', page: 'NONE', minConfidence: 0.6 }
};

function patternEntry(id, language, intentCategory, examples, meaning, intentKey, regex = null) {
  const base = SHARED_INTENTS[intentKey] || SHARED_INTENTS.CONVERSATION;
  return {
    id,
    language,
    examples,
    meaning,
    intentCategory,
    expectedAction: base.action,
    supportedEmotion: base.emotion,
    expectedPage: base.page,
    confidenceRequired: Number(base.minConfidence),
    matcher: regex
  };
}

const TAMIL_PATTERNS = [
  patternEntry('ta_wake', 'TAMIL', 'PHYSICAL_ACTION', ['கண்ணு தொறடா', 'எழுந்திரு', 'தூங்காத'], 'Wake CHITTI up and open OLED eyes', 'WAKE', /(கண்ணு.*தொற|கண்.*திற|எழுந்திரு|தூங்காத)/),
  patternEntry('ta_sleep', 'TAMIL', 'PHYSICAL_ACTION', ['தூங்கு', 'கண்ண மூடு', 'போய் தூங்கு'], 'Tell CHITTI to go to sleep', 'SLEEP', /(^|\s)(தூங்கு|போய்\s*தூங்கு|கண்ண.*மூடு)/),
  patternEntry('ta_angry', 'TAMIL', 'EXPLICIT_EMOTION', ['கோவமா இரு', 'என் மேல கோவப்படு'], 'Ask CHITTI to display ANGRY eyes', 'ANGRY_CMD', /(கோவமா\s*இரு|கோபமா\s*இரு|கோவப்படு)/),
  patternEntry('ta_happy', 'TAMIL', 'EXPLICIT_EMOTION', ['சிரிடா', 'சந்தோஷமா இரு'], 'Ask CHITTI to smile with HAPPY eyes', 'HAPPY_CMD', /(சிரிடா|சந்தோஷமா\s*இரு)/),
  patternEntry('ta_sad_user', 'TAMIL', 'EMPATHETIC_CHAT', ['எனக்கு ரொம்ப கஷ்டமா இருக்கு', 'எனக்கு பயமா இருக்கு'], 'User shares sadness or worry; respond warmly without force-sleeping', 'SAD_EMPATHY', /(கஷ்டமா\s*இருக்கு|பயமா\s*இருக்கு|வருத்தமா)/),
  patternEntry('ta_clock', 'TAMIL', 'CONTEXT_PAGE', ['மணி என்ன ஆச்சு', 'நேரம் காட்டு'], 'Check current local time and CLOCK OLED view', 'CLOCK_PAGE', /(மணி\s*என்ன|நேரம்\s*காட்டு)/)
];

const ENGLISH_PATTERNS = [
  patternEntry('en_wake', 'ENGLISH', 'PHYSICAL_ACTION', ['Wake up', 'Open your eyes', 'Get up', "Don't sleep now", 'Please wake up for me', 'Stay with me'], 'Explicit command to wake OLED from sleep', 'WAKE', /(?:^|[,.!?]\s*|\bplease\s+|\bchitti[,:\s]+)(?:wake\s*up|wakeup|open\s+your\s+eyes|get\s+up|don'?t\s+sleep(?:\s+now)?|do\s+not\s+sleep|stay\s+awake)\b/i),
  patternEntry('en_sleep', 'ENGLISH', 'PHYSICAL_ACTION', ['Go to sleep', 'Close your eyes', 'Sleep now', 'Take some rest'], 'Explicit command to put CHITTI to sleep', 'SLEEP', /\b(go\s+to\s+sleep|close\s+your\s+eyes|sleep\s+now|(?:please|you\s+can)\s+take\s+(?:some\s+)?rest)\b/i),
  patternEntry('en_angry', 'ENGLISH', 'EXPLICIT_EMOTION', ['Get angry', 'Be angry', 'Look angry'], 'Explicit emotion request for ANGRY eyes', 'ANGRY_CMD', /\b(get|be|look|act|show)\s+angry\b/i),
  patternEntry('en_happy', 'ENGLISH', 'EXPLICIT_EMOTION', ['Be happy', 'Smile for me', 'Look happy'], 'Explicit emotion request for HAPPY eyes', 'HAPPY_CMD', /\b(be\s+happy|look\s+happy|smile\s+(?:for\s+me|please))\b/i),
  patternEntry('en_clock', 'ENGLISH', 'CONTEXT_PAGE', ['Show the time', 'Open the clock', 'What time is it?'], 'Time inquiry and optional CLOCK OLED view', 'CLOCK_PAGE', /\b(what\s+time|time\s+is\s+it|show\s+(?:me\s+)?(?:the\s+)?time|open\s+(?:the\s+)?clock|current\s+time)\b/i),
  patternEntry('en_weather', 'ENGLISH', 'CONTEXT_PAGE', ["Show today's weather", 'How is the weather?'], 'Weather inquiry and WEATHER OLED view', 'WEATHER_PAGE', /\b(how\s+is\s+the\s+weather|what'?s\s+the\s+weather|show\s+(?:today'?s\s+)?weather|temperature\s+outside)\b/i)
];

const TANGLISH_PATTERNS = [
  patternEntry('tg_wake', 'TANGLISH', 'PHYSICAL_ACTION', ['Kannu thorada', 'Kan thora', 'Kannu thorakku', 'Kannu thorandhu paaru', 'Dei wake up da', 'Nee thoongadha', 'Wake up da'], 'Colloquial Tanglish request to wake CHITTI up', 'WAKE', /\b(kan(?:nu)?\s*thora(?:da|kku|ndhu)?|ezhundhiru|wake\s*up\s*(?:da|bro|pa)|nee\s+thoongadha|thoongadha\s*(?:da|ippo)?)\b/i),
  patternEntry('tg_sleep', 'TANGLISH', 'PHYSICAL_ACTION', ['Thoongu', 'Poi thoongu', 'Poi thoongu da', 'Po poi thoongu', 'Kannu moodu'], 'Direct Tanglish command telling CHITTI to sleep', 'SLEEP', /\b((?:po\s+)?(?:poi\s+)?thoongu(?:\s*da)?|kannu\s*moodu)\b/i),
  patternEntry('tg_angry', 'TANGLISH', 'EXPLICIT_EMOTION', ['Kovama iru', 'Konjam kovama iru', 'En mela kovama iru', 'En mela kovama iru da'], 'Tanglish request for ANGRY expression', 'ANGRY_CMD', /\b((?:konjam\s+|en\s+mela\s+)?(?:kovama|kobama)\s*iru(?:\s*da)?)\b/i),
  patternEntry('tg_happy', 'TANGLISH', 'EXPLICIT_EMOTION', ['Sirida', 'Konjam sirida', 'Santhoshama iru', 'Konjam happy-ah iru', 'Konjam happy-ah iru da'], 'Tanglish request for HAPPY expression', 'HAPPY_CMD', /\b((?:konjam\s+)?(?:sirida|siri\s*da|santhoshama\s*iru|happy[-\s]?a[ah]?\s*iru(?:\s*da)?))\b/i),
  patternEntry('tg_sad_user', 'TANGLISH', 'EMPATHETIC_CHAT', ['Enakku romba kashtama irukku', 'Enakku mood sari illa', 'Enakku bayama irukku', 'Enakku bore adikkuthu'], 'User sharing low mood/boredom in Tanglish', 'SAD_EMPATHY', /\b(kashtama\s*irukku|mood\s*sari\s*illa|bayama\s*irukku|romba\s*tired|bore\s*adikk?(?:uthu|udhu))\b/i),
  patternEntry('tg_question_sleep', 'TANGLISH', 'FRIENDLY_CHAT', ['Innum thoongalaya?', 'Thoongalaya?', 'Thoongitiya?'], 'Friendly check-in question — NOT a sleep command', 'CONVERSATION', /\b(thoongalaya\??|thoongitiya\??|thoonguniya\??)\b/i),
  patternEntry('tg_clock', 'TANGLISH', 'CONTEXT_PAGE', ['Time kaatu', 'Dei time enna aachu?', 'Time enna da'], 'Tanglish time query', 'CLOCK_PAGE', /\b(time\s*kaatu|(?:^|\s)(?:dei\s+)?time\s*enna(?:\s*aachu|\s*da)?|mani\s*enna)\b/i),
  patternEntry('tg_weather', 'TANGLISH', 'CONTEXT_PAGE', ['Weather epdi irukku?', 'Weather kaatu', 'Mazhai varuma?'], 'Tanglish weather query', 'WEATHER_PAGE', /\b(weather\s*(?:epdi|eppadi|kaatu)|mazhai\s*varuma)\b/i)
];

const MIXED_LANGUAGE_PATTERNS = [
  patternEntry('mx_wake', 'MIXED', 'PHYSICAL_ACTION', ['CHITTI, please kannu thorada', 'Wake up da, time aachu'], 'Mixed English + Tanglish wake command', 'WAKE', /\b(please\s+kannu\s+thora|wake\s*up\s*da\b)/i),
  patternEntry('mx_motivate', 'MIXED', 'MOTIVATION', ['I am tired da, konjam motivate pannu', 'Today college romba hectic-ah irundhuchu', 'Today college romba bore da'], 'Mixed stress/fatigue sharing seeking supportive encouragement', 'MOTIVATION', /\b(tired\s*da|motivate\s*pannu|hectic[-\s]?a[ah]?|bore\s*da)\b/i),
  patternEntry('mx_goodnight', 'MIXED', 'GOODBYE', ['Good night, nalla thoongu'], 'Warm bilingual good night wish (conditional SLEEP only if addressed to CHITTI)', 'GOODBYE', /\bgood\s*night.*thoongu\b/i)
];

const WAKE_PATTERNS = [TAMIL_PATTERNS[0], ENGLISH_PATTERNS[0], TANGLISH_PATTERNS[0], MIXED_LANGUAGE_PATTERNS[0]];
const SLEEP_PATTERNS = [TAMIL_PATTERNS[1], ENGLISH_PATTERNS[1], TANGLISH_PATTERNS[1]];
const EMOTION_PATTERNS = [
  TAMIL_PATTERNS[2],
  TAMIL_PATTERNS[3],
  ENGLISH_PATTERNS[2],
  ENGLISH_PATTERNS[3],
  TANGLISH_PATTERNS[2],
  TANGLISH_PATTERNS[3],
  patternEntry('em_user_sleepy', 'TANGLISH', 'USER_STATE', ['Enakku thookam varudhu', 'I am going to sleep'], 'User says THEY are sleepy (not commanding CHITTI to wake)', 'GOODBYE', /\b(enakku\s+thookam\s+varudhu|going\s+to\s+sleep)\b/i),
  patternEntry('em_excited_win', 'MIXED', 'CELEBRATION', ['Naan hackathon-la win panniten!', 'I won first prize!'], 'User shares big success -> EXCITED celebration', 'EXCITED_SHARE', /\b(win\s+panniten|won\s+first\s+prize|hackathon.*win|first\s+prize)\b/i),
  patternEntry('em_love', 'MIXED', 'AFFECTION', ['I love you CHITTI', 'Love you da'], 'Affectionate expression -> LOVE eyes', 'LOVE_AFFECTION', /\b(i\s+love\s+you|love\s+you\s+(?:chitti|da))\b/i)
];
const PAGE_COMMAND_PATTERNS = [
  ENGLISH_PATTERNS[4],
  ENGLISH_PATTERNS[5],
  TANGLISH_PATTERNS[6],
  TANGLISH_PATTERNS[7],
  patternEntry('pg_today', 'MIXED', 'CONTEXT_PAGE', ['Innaiku enna special?', "Show today's events", "What's special today?"], 'Check today special day/events and TODAY page', 'TODAY_PAGE', /\b(innaiku\s+enna\s+special|special\s+today|today'?s\s+events)\b/i)
];
const TIME_PATTERNS = [TAMIL_PATTERNS[5], ENGLISH_PATTERNS[4], TANGLISH_PATTERNS[6]];
const WEATHER_PATTERNS = [ENGLISH_PATTERNS[5], TANGLISH_PATTERNS[7]];
const FRIENDLY_CONVERSATION_PATTERNS = [
  TANGLISH_PATTERNS[5],
  patternEntry('conv_howareyou', 'MIXED', 'FRIENDLY_CHAT', ['How are you?', 'Eppadi irukka?', 'Nalla irukiya?', 'Enna panra?', 'Enna pandra?', 'Enna pannitu irukka?', 'Saaptiya?', 'Saptiya da?', 'Nee enga irukka?', 'Enna aachu?', 'என்ன பண்ற?'], 'Casual greeting/check-in across Tamil, English, and Tanglish', 'CONVERSATION', /(என்ன\s*பண்ற|\b(eppadi|epdi|nalla|enga)\s+iruk(?:ka|kiya|keya)|\benna\s+(?:panra|pandra|pannitu\s+iruk(?:ka|kiya)|aachu|achu)(?:\s*da)?|\bsa?ptiy[ae](?:\s*da)?|\bhow\s+are\s+you\b)/i)
];
const MOTIVATION_PATTERNS = [MIXED_LANGUAGE_PATTERNS[1]];
const GREETING_PATTERNS = [
  patternEntry('gr_hi', 'MIXED', 'GREETING', ['Hi CHITTI', 'Vanakkam', 'Dei CHITTI', 'Good morning'], 'Friendly opening greeting', 'GREETING', /\b(vanakkam|good\s*morning|hey\s*chitti|hi\s*chitti)\b/i)
];
const GOODBYE_PATTERNS = [MIXED_LANGUAGE_PATTERNS[2], EMOTION_PATTERNS[6]];
const CORRECTION_AND_CLARIFICATION_PATTERNS = [
  patternEntry('cl_repeat', 'MIXED', 'CLARIFICATION', ['Enna sonna?', 'Puriyala', "I didn't understand", 'Say that again'], 'User asks CHITTI to clarify or repeat gently', 'CLARIFICATION', /\b(puriyala|enna\s+sonna|didn'?t\s+understand|say\s+that\s+again)\b/i)
];

const ALL_LANGUAGE_PATTERNS = [
  ...TAMIL_PATTERNS,
  ...ENGLISH_PATTERNS,
  ...TANGLISH_PATTERNS,
  ...MIXED_LANGUAGE_PATTERNS,
  ...EMOTION_PATTERNS.slice(6),
  ...PAGE_COMMAND_PATTERNS.slice(4),
  ...FRIENDLY_CONVERSATION_PATTERNS.slice(1),
  ...GREETING_PATTERNS,
  ...CORRECTION_AND_CLARIFICATION_PATTERNS
];

const TANGLISH_MARKERS = new Set([
  'da', 'di', 'machan', 'macha', 'nanba', 'dei', 'deiii', 'illa', 'illada', 'ama', 'aamam',
  'irukku', 'irukka', 'irukiya', 'irukkiya', 'irundhuchu', 'aachu', 'achu', 'panra', 'pandra',
  'pannu', 'pannitu', 'panniten', 'sollu', 'solluda', 'epdi', 'eppadi', 'enna', 'innaiku',
  'thoongu', 'thoongadha', 'thoongalaya', 'thoongitiya', 'thoonguniya', 'thookam', 'kannu',
  'kan', 'thora', 'thorada', 'thorakku', 'thorandhu', 'paaru', 'moodu', 'kovam', 'kovama',
  'kobama', 'santhosham', 'santhoshama', 'kashtam', 'kashtama', 'bayama', 'mazhai', 'varuma',
  'varudhu', 'romba', 'konjam', 'aiyoo', 'semma', 'seri', 'kaatu', 'nalla', 'poi', 'po',
  'enakku', 'mela', 'innum', 'siri', 'sirida', 'puriyala', 'sonna', 'kidaichuchu', 'pesu',
  'pesanum', 'inga', 'enga', 'nee', 'naan', 'saaptiya', 'saptiya', 'saapten', 'sapten',
  'adikkuthu', 'adikkudhu', 'vaanga', 'ponga', 'thambi', 'kooda', 'thaan', 'dhane'
]);

const TANGLISH_SUFFIX_RE = /(?:tiya|kiya|kku|thu|dhu|tten|iten|anga|unga|la|ra|da|di)$/;

/**
 * Detects whether a user message is Tamil script, English, Tanglish, or Mixed.
 * Avoids counting unrecognized colloquial Tanglish stems/inflections as English words.
 */
function detectMessageLanguage(text) {
  const clean = String(text || '').trim();
  if (!clean) return 'ENGLISH';

  const hasTamilScript = /[\u0B80-\u0BFF]/.test(clean);
  const words = clean.toLowerCase().replace(/[^a-z\u0B80-\u0BFF\s-]/g, ' ').split(/\s+/).filter(Boolean);
  let tanglishHits = 0;
  let likelyTanglishUnknowns = 0;
  let englishHits = 0;

  for (const w of words) {
    if (/[\u0B80-\u0BFF]/.test(w)) continue;
    const parts = w.split('-');
    if (parts.some((p) => TANGLISH_MARKERS.has(p))) {
      tanglishHits += 1;
    } else if (/^[a-z]{3,}$/.test(w) && TANGLISH_SUFFIX_RE.test(w)) {
      likelyTanglishUnknowns += 1;
    } else if (/^[a-z]{2,}$/.test(w)) {
      englishHits += 1;
    }
  }

  if (hasTamilScript && (englishHits > 0 || tanglishHits > 0 || likelyTanglishUnknowns > 0)) return 'MIXED';
  if (hasTamilScript) return 'TAMIL';
  if (tanglishHits > 0 && englishHits >= 3) return 'MIXED';
  if (tanglishHits > 0 || likelyTanglishUnknowns >= 2) return 'TANGLISH';
  return 'ENGLISH';
}

/**
 * Checks if user explicitly asked CHITTI to switch response language.
 */
function detectExplicitLanguagePreference(text) {
  const lower = String(text || '').toLowerCase();
  if (/\b(reply in tamil|speak in tamil|tamil-?la pesu|தமிழில் பேசு)\b/i.test(lower)) return 'TAMIL';
  if (/\b(reply in tanglish|speak in tanglish|tanglish-?la pesu)\b/i.test(lower)) return 'TANGLISH';
  if (/\b(reply in english|speak in english|english-?la pesu)\b/i.test(lower)) return 'ENGLISH';
  return null;
}

/**
 * Matches curated structural pattern hints as lightweight signals to assist
 * Gemini intent classification (not a blind keyword-only override).
 */
function matchLanguageHints(text) {
  const clean = String(text || '').trim();
  const matches = [];
  for (const entry of ALL_LANGUAGE_PATTERNS) {
    if (entry.matcher && entry.matcher.test(clean)) {
      matches.push({
        id: entry.id,
        category: entry.intentCategory,
        expectedAction: entry.expectedAction,
        supportedEmotion: entry.supportedEmotion,
        expectedPage: entry.expectedPage,
        confidenceRequired: entry.confidenceRequired
      });
    }
  }
  return matches;
}

function buildMultilingualPromptRules() {
  return [
    'Multilingual Intelligence (Tamil, English, Tanglish & Mixed):',
    '- Understand spoken everyday Tamil script, Tanglish (Tamil words in Latin letters, e.g., "kannu thorada", "thoongu", "konjam sirida", "kovama iru", "time kaatu", "mazhai varuma?"), English, and natural code-switching.',
    '- Match the user response language and script strictly:',
    '  * If detectedInput=ENGLISH -> write "reply" strictly in natural, warm English.',
    '  * If detectedInput=TAMIL (Tamil Unicode script) -> write "reply" in natural spoken Tamil Unicode script (தமிழ் எழுத்துகள்), NOT romanized Tanglish unless the user asks for Tanglish.',
    '  * If detectedInput=TANGLISH -> write "reply" in warm colloquial Tanglish (Latin letters).',
    '  * If detectedInput=MIXED -> respond naturally in mixed Tamil-English or Tanglish.',
    '- Resolve colloquial ambiguity carefully from context:',
    '  * Direct instruction to CHITTI ("Thoongu", "Poi thoongu da", "Go to sleep", "Close your eyes") -> actionType="SLEEP", explicitAction=true.',
    '  * User expressing own tiredness ("Enakku thookam varudhu", "I am tired") -> empathetic reply + emotion="SLEEPY", explicitAction=false, actionType="NONE" (do NOT sleep the robot unless user is saying goodnight to CHITTI).',
    '  * Direct wake instruction ("Wake up", "Kannu thorada", "Kan thora", "Dei wake up da", "Nee thoongadha") -> actionType="WAKE", explicitAction=true, emotion="HAPPY".',
    '  * Question about sleeping ("Thoongalaya?", "Innum thoongalaya?") -> friendly answer in chat, actionType="NONE", explicitAction=false.',
    '  * Explicit mood direction ("Get angry", "Konjam kovama iru", "En mela kovama iru", "Sirida", "Santhoshama iru", "Be happy") -> actionType="EMOTION", explicitAction=true, with matching emotion.'
  ].join('\n');
}

module.exports = {
  TAMIL_PATTERNS,
  ENGLISH_PATTERNS,
  TANGLISH_PATTERNS,
  MIXED_LANGUAGE_PATTERNS,
  WAKE_PATTERNS,
  SLEEP_PATTERNS,
  EMOTION_PATTERNS,
  PAGE_COMMAND_PATTERNS,
  TIME_PATTERNS,
  WEATHER_PATTERNS,
  FRIENDLY_CONVERSATION_PATTERNS,
  MOTIVATION_PATTERNS,
  GREETING_PATTERNS,
  GOODBYE_PATTERNS,
  CORRECTION_AND_CLARIFICATION_PATTERNS,
  ALL_LANGUAGE_PATTERNS,
  detectMessageLanguage,
  detectExplicitLanguagePreference,
  matchLanguageHints,
  buildMultilingualPromptRules
};
