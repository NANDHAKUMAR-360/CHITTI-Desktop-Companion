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
      'CHITTI is an interactive physical desk companion built on a Seeed XIAO ESP32-S3 main controller and a 1.3-inch OLED screen.',
      'Today, CHITTI already supports 11 animated eye expressions, touch and motion responses, local clock, weather, and web control. Voice and Gemini AI chat are planned for upcoming stages.'
    ]
  },
  {
    id: 2,
    slug: 'problem',
    shortTitle: 'The Problem',
    title: 'Why Do We Need a Companion Like CHITTI?',
    subtitle: 'Ordinary desk gadgets show static text and never respond to you',
    notes: [
      'Most desk clocks only display numbers and ignore the person sitting beside them.',
      'Studying or working alone for long hours can feel repetitive, and simple habits like drinking water are easy to forget.',
      'CHITTI transforms a plain static clock into a responsive, friendly desktop companion.'
    ]
  },
  {
    id: 3,
    slug: 'meet-chitti',
    shortTitle: 'Meet CHITTI',
    title: 'Meet CHITTI – More Than a Desk Gadget',
    subtitle: '11 programmed eye expressions you can preview right on this slide',
    notes: [
      'Click any of the 11 expressions on this slide to see CHITTI’s OLED eyes morph smoothly.',
      'Important distinction: these 11 expressions are programmed visual responses to sensors and commands—not genuine human emotions.',
      'In future stages, Gemini AI will connect with these expressions during natural conversations.'
    ]
  },
  {
    id: 4,
    slug: 'hardware',
    shortTitle: 'Hardware',
    title: 'Inside CHITTI – The Technology That Brings It to Life',
    subtitle: 'Verified hardware built around the Seeed XIAO ESP32-S3',
    notes: [
      'The Seeed XIAO ESP32-S3 acts as the main controller powered by USB.',
      'Both the 1.3-inch SH1106 OLED screen and the MPU6050 motion sensor share the display and sensor connection.',
      'The capacitive touch sensor connects to pin D10. Optional battery monitoring on D9 and D7 is prepared in the program but currently disabled.'
    ]
  },
  {
    id: 5,
    slug: 'daily-life',
    shortTitle: 'Daily Life',
    title: 'How CHITTI Adapts to Your Daily Life',
    subtitle: 'A day-in-the-life timeline from morning wake-up to night sleep',
    notes: [
      'Select Morning, Daytime, Interaction, Movement, or Night to walk through a full day with CHITTI.',
      'Every touch tap, motion shake, water reminder, and night sleep rule shown here comes directly from CHITTI’s running program.'
    ]
  },
  {
    id: 6,
    slug: 'applications',
    shortTitle: 'Everyday Life',
    title: 'A Friendly Companion for Everyday Life',
    subtitle: 'Real-world examples on a student or work desk',
    notes: [
      'CHITTI works as a study desk companion, visual clock and weather display, and water/event reminder.',
      'It makes everyday hardware approachable and engaging, without claiming to replace human relationships or professional healthcare.'
    ]
  },
  {
    id: 7,
    slug: 'software',
    shortTitle: 'How Software Works',
    title: 'The Technology Behind CHITTI',
    subtitle: 'Simple end-to-end communication from website to OLED screen',
    notes: [
      'When you pick an expression on the website, the server saves the command in a queue and delivers it when CHITTI connects, then CHITTI confirms back.',
      'Today, the server, website, and local storage are tested and working. Connecting the physical ESP32-S3 and activating online Supabase storage are the next integration steps.'
    ]
  },
  {
    id: 8,
    slug: 'future',
    shortTitle: 'Future & Conclusion',
    title: 'The Future of CHITTI',
    subtitle: 'Moving toward a voice-enabled, AI-powered desktop companion',
    notes: [
      'Next steps include full hardware confirmation testing, online calendar sync, Gemini AI chat, and mobile microphone plus Bluetooth speaker voice output.',
      'Thank you for your time! Team 2.0 from II Year CSE B is ready for your questions.'
    ]
  }
];
