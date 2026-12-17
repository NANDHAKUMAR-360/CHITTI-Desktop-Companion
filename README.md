<div align="center">

# CHITTI – The Desktop Companion with AI

**A smart AI-powered desktop companion with emotional intelligence and interactive OLED expressions.**

[![ESP32-S3](https://img.shields.io/badge/Hardware-XIAO%20ESP32--S3-0ea5e9?style=for-the-badge)](chitti_ai.ino)
[![React 19](https://img.shields.io/badge/Frontend-React%20%2B%20Vite-5e72eb?style=for-the-badge)](client/package.json)
[![Node.js Express](https://img.shields.io/badge/Backend-Node.js%20%2B%20Express-22c55e?style=for-the-badge)](server/package.json)
[![Supabase PostgreSQL](https://img.shields.io/badge/Database-Supabase%20PostgreSQL-10b981?style=for-the-badge)](server/supabase/migrations)
[![Gemini 2.5 Flash](https://img.shields.io/badge/AI-Gemini%202.5%20Flash-8b9dff?style=for-the-badge)](server/src/services/geminiService.js)

[Overview](#-project-overview) • [Features](#-key-features) • [Architecture](#-system-architecture) • [Getting Started](#-getting-started) • [API](#-api-overview) • [Hardware](#-hardware-setup) • [Deployment](#-deployment) • [Team](#-project-team)

</div>

---

## 1. Project Overview

**CHITTI** transforms passive desktop gadgets into an expressive, context-aware hardware + AI companion.

* **What it solves**: Conventional desk clocks and static widgets show numbers without reacting to presence, mood, daily routines, or conversation.
* **How it works**: A physical **Seeed Studio XIAO ESP32-S3** renders procedural animated eyes and sensor responses on a 1.3-inch **SH1106 128×64 OLED**, while a **Node.js + Express** backend integrates **Google Gemini 2.5 Flash**, **Supabase PostgreSQL**, and a **React + Vite** dashboard. Physical hardware and web UI stay synchronized via an outbound HTTP polling queue (`PENDING → DELIVERED → ACKNOWLEDGED`).
* **AI transparency**: CHITTI clearly identifies itself as an AI companion rather than claiming human feelings or biological states.

---

## 2. Key Features

| Area | Implemented Capabilities |
| :--- | :--- |
| **Multilingual AI Chat** | Natural-language conversations in **English**, **Tamil**, **Tanglish** (spoken Tamil in Latin script), and mixed code-switching via Gemini 2.5 Flash + centralized [`chittiLanguagePatterns.js`](server/src/ai/chittiLanguagePatterns.js) |
| **11 Emotional Expressions** | Smooth OLED eye morphing & dashboard sync across `NEUTRAL`, `HAPPY`, `SAD`, `ANGRY`, `SLEEPY`, `SURPRISED`, `CURIOUS`, `CONFUSED`, `EXCITED`, `LOVE`, and `DIZZY` |
| **Priority Physical Actions** | Conversational intent routing for `WAKE`, `SLEEP`, explicit `EMOTION` requests, and OLED utility `PAGE` switches (`CLOCK`, `WEATHER`, `TODAY`, `WATERLOG`, `CUSTOM_TEXT`) |
| **ESP32-S3 Sensor Awareness** | Dual-core FreeRTOS firmware (`v4.3.0`) handling capacitive touch multi-tap/petting (`D10`), tilt/shake/dizzy IMU detection (`MPU6050`), and scheduled night sleep |
| **Time, Weather & Hydration** | `Asia/Kolkata` NTP/system clock, Open-Meteo telemetry (`wxTemp`, `wxCode`, `wxHumidity`), daily glass tracking (`waterCount / waterGoal`), and custom OLED text display |
| **Calendar & Reminders** | Full 2026–2027 monthly calendar CRUD and recurring scheduler (`ONE_TIME`, `HOURLY`, `DAILY`, `WEEKLY`, `YEARLY_BIRTHDAY`, `CUSTOM`) |
| **Proactive Check-Ins** | Configurable morning/afternoon/evening/night greetings, context check-ins, inactivity prompts, frequency limits, and overnight quiet hours persisted in Supabase |
| **Hybrid Voice Architecture** | Browser Web Speech recognition (`SpeechRecognition`) with an authenticated `MediaRecorder` fallback (`POST /api/ai/transcribe`) and `speechSynthesis` TTS controls *(microphone/speaker behavior in live Chrome/Edge requires interactive browser testing)* |
| **Web Dashboard & Slides** | OLED-first Display Studio, real-time Device Monitor, Interactive Wiring Studio, and an 8-slide fullscreen Project Presentation (`/presentation`) |

---

## 3. Project Preview

> *Screenshot placeholders — replace with captured PNG assets from live hardware and Chrome/Edge UI verification.*

| Dashboard Preview | Physical Hardware & AI Chat |
| :--- | :--- |
| `[Screenshot Placeholder: Live 128×64 OLED Display Studio (Desktop)]` | `[Screenshot Placeholder: Multilingual AI Chat + Live Context Strip]` |
| `[Screenshot Placeholder: Calendar 2026–2027 & Hardware Wiring SVG]` | `[Photo Placeholder: XIAO ESP32-S3 + SH1106 OLED Showing Happy / Angry Eyes]` |

---

## 4. System Architecture

```mermaid
flowchart TB
    User["👤 User (Web / Touch / Motion)"]
    Frontend["⚛️ React + Vite Dashboard\n(Display Studio • AI Chat • Calendar • Wiring)"]
    Backend["🟢 Node.js + Express API\n(Auth • Command Queue • Action Planner • Proactive & Emotion Engines)"]
    Gemini["✨ Google Gemini 2.5 Flash\n(Multilingual Chat • Intent Classification • Ephemeral STT)"]
    Supabase["🐘 Supabase PostgreSQL\n(Devices • Commands • Events • Reminders • Settings)"]
    ESP32["🔌 Seeed XIAO ESP32-S3 (v4.3.0)\n(Core 0 HTTP Poll • Core 1 Render & Sensors)"]
    Hardware["🖥️ SH1106 128×64 OLED + MPU6050 + Touch (D10)"]

    User <-->|"Web UI / Voice"| Frontend
    User <-->|"Tap / Pet / Shake"| Hardware
    Frontend <-->|"REST API (/api/*)"| Backend
    Backend <-->|"JSON Schema / Audio"| Gemini
    Backend <-->|"service_role HTTPS (RLS Enabled)"| Supabase
    Backend <-->|"POST /api/device/sync\nPENDING → DELIVERED → ACKNOWLEDGED"| ESP32
    ESP32 <-->|"I2C 0x3C / 0x68 & GPIO D10"| Hardware
```

---

## 5. Hardware Components

* **Seeed Studio XIAO ESP32-S3** — Main dual-core Wi-Fi microcontroller (USB-C powered; Core 0 handles HTTP sync & Open-Meteo weather, Core 1 drives OLED & sensors).
* **1.3-inch SH1106 OLED (128×64, I2C `0x3C`)** — Renders animated eyes, particle effects, weather overlays, clock, hydration animations, and multi-line custom text.
* **MPU6050 6-Axis IMU (I2C `0x68`)** — Tracks tilt angle, nudges (`SURPRISED`), 2s shakes (`DIZZY`), and 5s shakes (`ANGRY`).
* **Capacitive Touch Sensor (`D10`)** — Handles 1–5 tap shortcuts and petting holds (`0.8s` → `LOVE`, `7s` → grumpy warning).

---

## 6. Software Technology Stack

* **Frontend**: React 19, Vite 6, Tailwind CSS 4, React Router 7, Lucide Icons
* **Backend**: Node.js (`>=20.0.0`), Express 4, CORS, dotenv
* **AI**: `@google/genai` (`gemini-2.5-flash`)
* **Database**: `@supabase/supabase-js` with Supabase PostgreSQL & Row Level Security (plus local JSON fallback adapter)
* **Embedded Firmware**: Arduino C++ (`chitti_ai.ino` v4.3.0) with `U8g2`, `Wire`, `WiFi`, `HTTPClient`, and FreeRTOS queues

---

## 7. Project Structure

```text
CHITTI-Desktop-Companion/
├── chitti_ai.ino                         # XIAO ESP32-S3 firmware v4.3.0 (OLED, IMU, Touch, HTTP Sync)
├── secrets.example.h                     # Firmware Wi-Fi & device token template (copy to secrets.h)
├── render.yaml                           # Render Web Service deployment blueprint
├── .gitignore                            # Excludes .env, secrets.h, server/data/, node_modules, dist
├── client/                               # React + Vite frontend
│   ├── .env.example                      # Optional VITE_API_BASE_URL & VITE_DEFAULT_DEVICE_ID
│   ├── vercel.json                       # Vercel SPA rewrite configuration
│   ├── vite.config.js                    # Dev server & /api proxy to 127.0.0.1:5000
│   ├── package.json
│   └── src/
│       ├── components/                   # OLEDPreview, DeviceStatus, EmotionSelector, Sidebar, etc.
│       ├── context/ChittiContext.jsx     # Telemetry polling, command ACK tracker & proactive alerts
│       ├── layouts/DashboardLayout.jsx   # Responsive shell, auth unlock & mobile bottom nav
│       ├── pages/                        # Home, DisplayStudio, DeviceMonitor, AIChat, Calendar, Wiring, Settings
│       ├── presentation/                 # 8-slide interactive fullscreen presentation
│       ├── services/                     # API clients (api, aiService, commandService, deviceService, calendarService)
│       └── utils/                        # oledRenderer, speech (Web Speech + MediaRecorder), constants, sound
└── server/                               # Node.js + Express backend
    ├── .env.example                      # Backend environment variable template
    ├── package.json
    ├── scripts/migrateJsonToSupabase.js  # JSON-to-Supabase data migration tool
    ├── supabase/migrations/              # 001_initial_schema.sql .. 004_companion_memories.sql
    ├── tests/                            # Node test runner suite (9 test files)
    └── src/
        ├── ai/chittiLanguagePatterns.js  # 15-category Tamil / English / Tanglish language registry
        ├── config/config.js
        ├── controllers/                  # aiController, authController, calendarController, commandController, dashboardController, deviceController
        ├── middleware/                   # Device token auth, HMAC dashboard session auth & error handler
        ├── routes/                       # Express routers (/api/auth, /device, /commands, /dashboard, /calendar, /ai)
        ├── services/                     # geminiService, emotionEngine, actionPlanner, companionContext, proactiveService, scheduleService, commandService, deviceService, storageService, supabaseStorageService
        └── utils/                        # validators, structured logger
```

---

## 8. Getting Started

### Prerequisites

* **Node.js `>= 20.0.0`** and npm
* A configured **Supabase** project (SQL migrations in [`server/supabase/migrations/`](server/supabase/migrations) `001`–`003` executed in SQL Editor; `004_companion_memories.sql` is reserved for deferred long-term memory)
* A Google **Gemini API Key** (`GEMINI_API_KEY`) for AI Chat and optional audio transcription fallback
* *(Optional for hardware sync)* Arduino IDE / Arduino CLI with ESP32 board package (`esp32:esp32:XIAO_ESP32S3`) and `U8g2` library

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/NANDHAKUMAR-360/CHITTI-Desktop-Companion.git
cd CHITTI-Desktop-Companion

# 2. Install backend dependencies
cd server
npm install

# 3. Install frontend dependencies
cd ../client
npm install
```

---

## 9. Environment Variables

Create local ignored `.env` files from the provided templates (**never commit `.env` or `secrets.h`**):

### Backend ([`server/.env.example`](server/.env.example) → `server/.env`)

| Variable | Example Placeholder | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | `development` or `production` |
| `PORT` | `5000` | Express server port |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated allowed frontend origins |
| `DEVICE_TOKEN` | `your-device-token-here` | Shared auth token required by `/api/device/*` |
| `DEFAULT_DEVICE_ID` | `CHITTI_001` | Default ESP32 companion ID |
| `DASHBOARD_PASSCODE` | `your-dashboard-passcode-here` | Dashboard login passcode |
| `DASHBOARD_SESSION_SECRET` | `random-32-plus-char-hex-secret` | Persistent HMAC session signing secret |
| `DEFAULT_TIMEZONE` | `Asia/Kolkata` | Default timezone for greetings, quiet hours & calendar |
| `STORAGE_BACKEND` | `supabase` | `json` (local file) or `supabase` (PostgreSQL) |
| `SUPABASE_URL` | `https://your-project-ref.supabase.co` | Supabase project URL *(backend-only)* |
| `SUPABASE_SERVICE_ROLE_KEY` | `your-service-role-key` | Supabase privileged key *(backend-only, never expose in frontend)* |
| `GEMINI_API_KEY` | `your-google-gemini-api-key` | Google AI Studio key *(backend-only)* |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model ID |
| `GEMINI_TIMEOUT_MS` | `15000` | Gemini request timeout (ms) |

### Frontend ([`client/.env.example`](client/.env.example) → `client/.env`)

| Variable | Example Placeholder | Description |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | *(blank locally / `https://...` in prod)* | Backend API origin; blank uses Vite `/api` proxy |
| `VITE_DEFAULT_DEVICE_ID` | `CHITTI_001` | Default device ID shown in dashboard |

---

## 10. Running the Project

Start the backend and frontend in separate terminals using the scripts from [`server/package.json`](server/package.json) and [`client/package.json`](client/package.json):

### Backend (`server/`)
```bash
npm run dev      # Development with nodemon
npm start        # Production Node start
npm test         # Run Node test suite (node --test tests/*.test.js)
```

### Frontend (`client/`)
```bash
npm run dev      # Start Vite dev server (--host, default port 5173)
npm run build    # Build production static bundle into client/dist/
npm run preview  # Preview production build
```

---

## 11. API Overview

| Group | Method & Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| **Health** | `GET /api/health` | Public | Server uptime, active storage backend, polling config |
| **Auth** | `GET /api/auth/session`, `POST /api/auth/login`, `POST /api/auth/logout` | Cookie / Bearer | Dashboard passcode authentication |
| **Device** | `POST /api/device/heartbeat`, `POST /api/device/sync`, `GET /api/device/status`, `POST /api/device/ack` | `x-device-token` | ESP32 telemetry reporting, polling pending commands & ACK |
| **Commands** | `POST /api/commands/`, `/emotion`, `/display`, `/wake`, `/sleep`, `GET /pending`, `POST /ack` | Dashboard | Queue & track commands (`EMOTION`, `CUSTOM_TEXT`, `WAKE`, `SLEEP`, `LOG_WATER`, `PAGE`, `WEATHER_REFRESH`) |
| **Dashboard** | `GET /api/dashboard/status`, `GET /api/dashboard/commands`, `GET /api/dashboard/commands/:id` | Dashboard | Aggregated UI telemetry & command ACK inspection |
| **Calendar** | `GET/POST/PUT/DELETE /api/calendar/events`, `GET/POST/PUT/DELETE /api/calendar/reminders` | Dashboard | 2026–2027 event CRUD & timezone-aware recurring reminders |
| **AI & Voice** | `GET /api/ai/status`, `GET /api/ai/context`, `POST /api/ai/chat`, `POST /api/ai/transcribe`, `DELETE /api/ai/session/:sessionId` | Dashboard | Multilingual Gemini chat, unified context, action dispatch & ephemeral STT fallback |
| **Proactive** | `GET /api/ai/proactive`, `PUT /api/ai/proactive/settings`, `POST /api/ai/proactive/check` | Dashboard | Time-window greetings, quiet hours, inactivity & context check-ins |

---

## 12. Hardware Setup

Verified GPIO and I2C wiring from [`chitti_ai.ino`](chitti_ai.ino):

| Component | XIAO ESP32-S3 Pin / Bus | Notes |
| :--- | :--- | :--- |
| **SH1106 1.3" OLED (`0x3C`)** | `D4` (SDA), `D5` (SCL), `3V3`, `GND` | Hardware `Wire` I2C @ `400 kHz` (`U8G2_SH1106_128X64_NONAME_F_HW_I2C`) |
| **MPU6050 IMU (`0x68`)** | `D4` (SDA), `D5` (SCL), `3V3`, `GND` | Shares `Wire` I2C bus with OLED |
| **Capacitive Touch** | `D10` (`TOUCH_PIN`), `3V3`, `GND` | Configured as `INPUT` with 25 ms debounce |
| **Battery Monitor *(Optional, Disabled)*** | `D9` (`BAT_ADC_PIN`), `D7` (`CHRG_PIN`) | Disabled in firmware (`USE_BATT_ADC = 0`, `USE_CHRG_PIN = 0`) |

Copy [`secrets.example.h`](secrets.example.h) to `secrets.h` with your Wi-Fi SSID, Wi-Fi password, PC LAN IPv4 address (never `localhost`), and matching `DEVICE_TOKEN`, then upload using board FQBN `esp32:esp32:XIAO_ESP32S3`.

---

## 13. Deployment

Prepared for cloud hosting (**configuration files added; live public deployment requires your Vercel + Render account setup**):

1. **Database (Active Cloud)**: Execute [`001_initial_schema.sql`](server/supabase/migrations/001_initial_schema.sql), [`002_dashboard_settings_and_rls.sql`](server/supabase/migrations/002_dashboard_settings_and_rls.sql), and [`003_service_role_grants.sql`](server/supabase/migrations/003_service_role_grants.sql) in Supabase.
2. **Backend (Render)**: Deploy [`render.yaml`](render.yaml) (`rootDir: server`, `/api/health`) and enter all server secrets in Render's environment dashboard.
3. **Frontend (Vercel)**: Deploy `client/` using [`client/vercel.json`](client/vercel.json) with `VITE_API_BASE_URL` pointing to your Render URL, then add your Vercel origin to Render's `CORS_ORIGIN`.

---

## 14. Project Team

**Team Name:** `2.0`

* **Nandhakumar R**
* **Kishore kumar V**
* **Ragul A**
* **Ragava K**
* **Pavadharasan M M**

---

## 15. Future Scope

* **Long-Term Persistent Companion Memory**: Activate curated user preferences, project facts, and editable memory controls using [`004_companion_memories.sql`](server/supabase/migrations/004_companion_memories.sql).
* **Advanced Voice & Audio Hardware**: Dedicated onboard microphone + Bluetooth/amplifier speaker output on ESP32-S3 alongside closed-browser Web Push support.
* **Firmware `v4.4.0` Enhancements**: NVS-persisted runtime toggles (`NET_CMD_SET_CONFIG`), persistent night wake-override deadlines, and dedicated `SHY`/`CARING` OLED sprites.

---

## 16. Security

* `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DEVICE_TOKEN`, `DASHBOARD_PASSCODE`, and `DASHBOARD_SESSION_SECRET` remain strictly server-side (or firmware-only inside ignored `secrets.h`).
* Public `anon` and `authenticated` roles are explicitly denied across all Supabase tables via Row Level Security; only backend `service_role` access is granted.
* Dashboard APIs use HMAC-SHA256 session authentication (`HttpOnly` cookie + Bearer header). Ephemeral voice audio clips in `POST /api/ai/transcribe` are processed strictly in RAM and never written to disk or logs.

---

## 17. Contributing

1. Fork the repository and create a feature branch (`git checkout -b feature/your-feature`).
2. Keep `secrets.h` and `.env` files untracked and never commit real API keys or tokens.
3. Run `npm test` in `server/` and `npm run build` in `client/` before opening a pull request.

---

## 18. License

No top-level repository `LICENSE` file has been added yet *(Note: `server/package.json` specifies `MIT` metadata; add a root `LICENSE` file before redistributing).*

---

## 19. Acknowledgements

* **Google Gemini API** (`@google/genai`) for multilingual conversational and audio intelligence
* **Supabase** for PostgreSQL & Row Level Security hosting
* **U8g2 (`olikraus`)**, **Seeed Studio**, **Open-Meteo**, **React**, **Vite**, and **Tailwind CSS**
