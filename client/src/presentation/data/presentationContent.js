// Centralized CHITTI presentation content, branding, and official team details.

export const BRAND_INFO = {
  name: 'CHITTI',
  subtitle: 'THE DESKTOP COMPANION WITH AI',
  tagline: 'An expressive, interactive desktop companion that brings together emotions, awareness, helpful daily routines, and intelligent interaction.'
};

export const TEAM_INFO = {
  teamName: '2.0',
  department: 'Computer Science and Engineering',
  yearAndSection: 'II Year – CSE B',
  members: [
    'Nandhakumar R',
    'Kishore kumar V',
    'Ragul A',
    'Ragava K',
    'Pavadharasan M M'
  ]
};

export const IMPLEMENTED_VS_PLANNED = {
  implemented: [
    'Animated OLED eyes',
    '11 programmed expressions',
    'Touch interaction',
    'Motion awareness through MPU6050',
    'Local time synchronization',
    'Weather information',
    'Sleep and wake behavior',
    'Daily reminders',
    'Web dashboard controls',
    'Server command queue'
  ],
  planned: [
    'Gemini-powered AI conversations',
    'Voice input through a mobile phone',
    'Voice output through a Bluetooth speaker',
    'Advanced contextual interaction',
    'Expanded online personalization',
    'Alexa-style voice-enabled companion experience'
  ]
};

export const EXPRESSION_DESCRIPTIONS = {
  NEUTRAL: 'CHITTI stays calm, blinks naturally, and looks around gently while waiting on your desk.',
  HAPPY: 'CHITTI shows a cheerful expression when you interact with it or greet it.',
  SAD: 'CHITTI shows droopy eyes when left alone for a long time or during rainy weather.',
  ANGRY: 'CHITTI narrows its eyes if poked repeatedly or shaken for too long.',
  SLEEPY: 'CHITTI changes its expression during its scheduled night mode after 11 PM.',
  SURPRISED: 'CHITTI widens its eyes when it detects a sudden nudge or wake-up touch.',
  CURIOUS: 'CHITTI uses curious asymmetric eyes to create a playful, attentive response.',
  CONFUSED: 'CHITTI tilts its brows when it gets an unexpected tap pattern or recovers from dizziness.',
  EXCITED: 'CHITTI bounces happily when reunited after being left alone or when plugged in.',
  LOVE: 'CHITTI displays a heart-shaped expression as a friendly response when you pet and hold the touch sensor.',
  DIZZY: 'CHITTI spins its pupils if shaken strongly for more than two seconds.'
};

export const DAY_TIMELINE_SCENARIOS = [
  {
    id: 'morning',
    label: 'MORNING',
    timeHint: '6:00 AM',
    emotion: 'HAPPY',
    headline: 'Gentle Morning Wake-Up',
    points: [
      'CHITTI wakes naturally from its scheduled night sleep mode at 6:00 AM.',
      'Opens its eyelids smoothly and displays a cheerful "Good morning!" expression.',
      'Shows the local time and checks if today has a special occasion or birthday.'
    ]
  },
  {
    id: 'daytime',
    label: 'DAYTIME',
    timeHint: '9:30 AM – 9:30 PM',
    emotion: 'EXCITED',
    headline: 'Daily Weather & Hydration Companion',
    points: [
      'Retrieves local weather when internet access is available and shows matching sky effects.',
      'Plays an animated drinking-bottle water reminder every hour at :30.',
      'Responds to quick touch taps for clock, weather, and daily water glass tracking.'
    ]
  },
  {
    id: 'interaction',
    label: 'INTERACTION',
    timeHint: 'Touch Gestures',
    emotion: 'LOVE',
    headline: 'Programmed Touch Responses',
    points: [
      '1 tap shows local time; 2 taps show live weather; 3 taps log +1 glass of water.',
      'Holding the touch sensor for 0.8 seconds triggers friendly heart-shaped Love eyes.',
      '5 fast taps or holding too long (7 seconds) triggers a playful grumpy reaction.'
    ]
  },
  {
    id: 'movement',
    label: 'MOVEMENT',
    timeHint: 'Motion Sensor',
    emotion: 'DIZZY',
    headline: 'Tilt, Nudge & Shake Awareness',
    points: [
      'The motion sensor leans CHITTI’s eyes smoothly when the robot is tilted.',
      'A light nudge triggers a brief Surprised reaction.',
      'A strong shake for 2 seconds makes CHITTI Dizzy; shaking for 5 seconds triggers Angry.'
    ]
  },
  {
    id: 'night',
    label: 'NIGHT',
    timeHint: '11:00 PM – 6:00 AM',
    emotion: 'SLEEPY',
    headline: 'Scheduled Night Sleep Mode',
    points: [
      'CHITTI switches to its scheduled night behavior and shows sleepy eyes.',
      'Screen brightness dims automatically and enters sleep mode after 40 seconds of inactivity.',
      'Disturbing CHITTI repeatedly at night triggers playful sleepy warnings before returning to sleep.'
    ]
  }
];

export const SLIDES_META = [
  {
    id: 1,
    slug: 'introduction',
    shortTitle: 'Introduction',
    title: 'CHITTI',
    subtitle: 'The Desktop Companion with AI',
    notes: [
      'Hello everyone! We are Team 2.0 from II Year CSE B, presenting CHITTI – The Desktop Companion with AI.',
      'CHITTI is an interactive desktop companion built around a Seeed Studio XIAO ESP32-S3, a 1.3-inch SH1106 OLED screen, motion/touch sensors, Gemini 2.5 Flash AI, and cloud web synchronization.'
    ]
  },
  {
    id: 2,
    slug: 'problem-statement',
    shortTitle: 'Problem Statement',
    title: 'Why Traditional Desktop Gadgets Fall Short',
    subtitle: 'Static displays lack emotional presence, physical awareness, and intelligent context',
    notes: [
      'Ordinary desk clocks and alarms show passive numbers and never react when touched, tilted, or moved.',
      'Without expressive visual feedback or contextual intelligence, standalone desk tools fail to assist users naturally with daily routines like hydration, schedules, or conversational support.',
      'This motivates CHITTI: bridging physical microcontroller feedback with Gemini AI and live web connectivity.'
    ]
  },
  {
    id: 3,
    slug: 'proposed-solution',
    shortTitle: 'Proposed Solution',
    title: 'Proposed Solution: CHITTI Desktop Companion',
    subtitle: 'Embedded OLED expressions, Gemini AI intelligence, and synchronized web controls',
    notes: [
      'Click any of the 11 emotions to preview CHITTI’s live SH1106 eye interpolation and particles.',
      'CHITTI combines three integrated pillars: ESP32-S3 hardware on the desk, Gemini 2.5 Flash AI in the backend, and a synchronized React web dashboard.',
      'Note honestly: the 11 expressions are programmed visual responses driven by sensors, dashboard controls, and AI intent—not genuine human feelings.'
    ]
  },
  {
    id: 4,
    slug: 'hardware',
    shortTitle: 'Hardware',
    title: 'Inside CHITTI – The Technology That Brings It to Life',
    subtitle: 'Verified hardware built around the Seeed XIAO ESP32-S3',
    notes: [
      'The Seeed XIAO ESP32-S3 serves as the main controller powered over USB-C (5V regulated to 3.3V).',
      'Both the 1.3-inch SH1106 OLED (0x3C) and the MPU6050 motion sensor (0x68) share the I2C bus on pins D4 (SDA) and D5 (SCL) at 400 kHz.',
      'The capacitive touch sensor connects to pin D10. Optional Li-Po battery monitoring on D9 and D7 is prepared in firmware but currently disabled.'
    ]
  },
  {
    id: 5,
    slug: 'firmware-working',
    shortTitle: 'Firmware & Working',
    title: 'Firmware v4.3.0 & Dual-Core Working',
    subtitle: 'FreeRTOS task isolation, 7 OLED pages, multi-tap touch gestures, and IMU physics',
    notes: [
      'Firmware v4.3.0 separates Core 0 (weatherTask for Open-Meteo HTTPS and LAN HTTP /api/device/sync polling) from Core 1 (15 ms touch/IMU sampling, 7 OLED pages, and 11 smooth eye animations) using mutex-protected snapshots and FreeRTOS queues.',
      'Touch D10 supports 1–5 taps plus 0.8s Love petting and 7s Angry hold; MPU6050 triggers jolt, tilt, 2s Dizzy, and 5s Angry; NTP keeps IST time for :30 water reminders and 11 PM–6 AM night sleep.'
    ]
  },
  {
    id: 6,
    slug: 'ai-interaction',
    shortTitle: 'AI & Voice',
    title: 'Gemini 2.5 Flash & Intelligent Interaction',
    subtitle: 'Multilingual English, Tamil & Tanglish NLU, action planning, and browser voice I/O',
    notes: [
      'CHITTI uses Gemini 2.5 Flash via the official @google/genai SDK on the Node.js backend, returning strict JSON with detected language, reply text, emotion, mood hint, and physical action intent.',
      'Natural-language requests like "Wake up" or "Be happy" execute real ESP32 commands via actionPlanner and emotionEngine with cooldown protection.',
      'Current voice interaction runs smoothly through the user’s PC or mobile browser (Web Speech Recognition, Gemini audio transcription fallback, and browser Speech Synthesis), with onboard microphone and speaker hardware planned as a future enhancement.'
    ]
  },
  {
    id: 7,
    slug: 'software-architecture',
    shortTitle: 'System Architecture',
    title: 'Current Hybrid Connectivity Architecture',
    subtitle: 'Vercel + Render + Supabase PostgreSQL paired with reliable local LAN hardware sync',
    notes: [
      'The cloud web stack runs React 19 + Vite 6 + Tailwind CSS 4 on Vercel, connecting over HTTPS to Node.js + Express on Render and Supabase PostgreSQL across six RLS-protected tables.',
      'ESP32-S3 communicates with the local Windows Node.js backend on port 5000 over LAN HTTP, while local and Render backends synchronize state via Supabase PostgreSQL. Direct ESP32-to-cloud HTTPS is the next planned connectivity evolution.'
    ]
  },
  {
    id: 8,
    slug: 'dashboard-features',
    shortTitle: 'Dashboard Features',
    title: 'CHITTI Web Dashboard & Control Center',
    subtitle: 'Monitoring, live OLED mirroring, AI chat, calendar scheduling, and wiring inspection',
    notes: [
      'The web app provides Home, Display Studio, Device Monitor, Calendar & Reminders, AI Chat, Hardware & Wiring, Project Overview, Settings, plus this Presentation.',
      'All controls track real PENDING -> DELIVERED -> ACKNOWLEDGED hardware states and enforce capability checks cleanly.'
    ]
  },
  {
    id: 9,
    slug: 'achievements-roadmap',
    shortTitle: 'Achievements & Roadmap',
    title: 'Project Achievements & Future Enhancements',
    subtitle: 'Verified test outcomes, active cloud integration, and the next evolution of CHITTI',
    notes: [
      'All 32/32 backend tests pass (auth, protocol, Gemini AI, multilingual actions, scheduler, and Supabase sync), the React + Vite production build is verified, physical ESP32 LAN sync and ACK succeed, and 6 RLS-protected Supabase tables are active.',
      'Next evolution opportunities include direct secure HTTPS for ESP32, dedicated onboard voice hardware, activating long-term companion memories, and expanding frontend component unit testing.'
    ]
  },
  {
    id: 10,
    slug: 'conclusion-future',
    shortTitle: 'Conclusion & Future',
    title: 'Conclusion & Future Scope',
    subtitle: 'Combining embedded systems, conversational AI, cloud persistence, and expressive UI',
    notes: [
      'CHITTI demonstrates how embedded microcontrollers, Gemini AI, cloud databases, and responsive web engineering come together in an expressive desktop companion.',
      'Future upgrades focus on direct HTTPS on ESP32, onboard I2S microphone/speaker hardware, activating companion memory migration 004, and deeper personalization. Thank you! Team 2.0 is ready for questions.'
    ]
  }
];
