<div align="center">

# CHITTI AI – Smart AI Desktop Companion

**An emotionally expressive ESP32-S3 + SH1106 OLED desk companion synchronized with a Node.js + Express backend, Supabase PostgreSQL, Gemini 2.5 Flash, and a React + Vite dashboard.**

[![ESP32-S3](https://img.shields.io/badge/Hardware-XIAO%20ESP32--S3-0ea5e9?style=for-the-badge)](chitti_ai.ino)
[![React 19](https://img.shields.io/badge/Frontend-React%20%2B%20Vite-5e72eb?style=for-the-badge)](client/package.json)
[![Node.js Express](https://img.shields.io/badge/Backend-Node.js%20%2B%20Express-22c55e?style=for-the-badge)](server/package.json)
[![Supabase PostgreSQL](https://img.shields.io/badge/Database-Supabase%20PostgreSQL-10b981?style=for-the-badge)](server/supabase/migrations)
[![Gemini 2.5 Flash](https://img.shields.io/badge/AI-Gemini%202.5%20Flash-8b9dff?style=for-the-badge)](server/src/services/geminiService.js)

</div>

---

## 1. Project Name & Overview

**CHITTI AI** is a desktop hardware-and-cloud AI companion built around a **Seeed Studio XIAO ESP32-S3** and a **1.3-inch SH1106 128×64 OLED**. It pairs autonomous animated eye expressions, physical touch/IMU interactions, sticky OLED reminders/alarms, and live weather visuals with a web dashboard and conversational AI backend.

---

## 2. Main Features

- **11 Emotional Eye Expressions:** Procedural morphing eyes and particles on `128×64` OLED (`NEUTRAL`, `HAPPY`, `SAD`, `ANGRY`, `SLEEPY`, `SURPRISED`, `CURIOUS`, `CONFUSED`, `EXCITED`, `LOVE`, `DIZZY`).
- **Smart Alarms & Sticky OLED Reminders:** Persistent `ONE_TIME`, `HOURLY`, `DAILY`, `WEEKLY`, `MONTHLY`, `YEARLY_BIRTHDAY`, and `ALARM` schedules (`ALARM_PULSE`, `BIRTHDAY_SPARK`, `WEDDING_HEARTS`, `FESTIVAL_LANTERN`, `REMINDER_CARD`) with deliberate D10 touch dismissal and separate transport vs user-dismissal lifecycle states.
- **2026–2027 Calendar & Occasions:** Birthday (`Feb 29` leap-year safe), wedding/anniversary, festival, custom event, and smart alarm management in `Asia/Kolkata`.
- **Hydration & Config Persistence:** Dashboard-tracked daily water intake and configurable water reminder schedule with offline operation `opId` idempotency.
- **Consistent WMO Weather Pipeline:** Unified WMO weather codes (`0` Clear sky through `95–99` Thunderstorm) across Open-Meteo, ESP32 OLED, Backend telemetry, Home weather widget, `OLEDPreview`, and AI context.
- **Multilingual AI Companion (Gemini 2.5 Flash):** Natural-language chat in English, Tamil, and Tanglish, confirmation-gated reminder/alarm scheduling, Mood Sync toggle (`ON`/`OFF` persisted), and optional audio transcription fallback.
- **OLED Display Studio & Wiring Monitor:** Pixel-aligned custom text preview (`SMALL`/`MEDIUM`/`LARGE`/`XLARGE`, `LEFT`/`CENTER`/`RIGHT`), separated `Connectivity`, `Physical OLED State`, and `Telemetry Freshness` indicators, plus an interactive hardware wiring guide.

---

## 3. System Architecture

```mermaid
flowchart TB
    User["User (Web UI / Touch / Motion)"]
    Frontend["React + Vite Dashboard (Vercel)"]
    Backend["Node.js + Express Backend (Render / Local)"]
    Gemini["Google Gemini 2.5 Flash API"]
    Supabase["Supabase PostgreSQL (RLS Enabled)"]
    ESP32["Seeed Studio XIAO ESP32-S3 (Outbound HTTPS Polling)"]
    Hardware["SH1106 128x64 OLED + MPU6050 + D10 Touch"]

    User <-->|"HTTPS REST / Chat / Calendar"| Frontend
    User <-->|"Physical Touch & Shake/Tilt"| Hardware
    Frontend <-->|"REST API (/api/*)"| Backend
    Backend <-->|"Text & Ephemeral Audio"| Gemini
    Backend <-->|"service_role HTTPS"| Supabase
    ESP32 -->|"POST /api/device/sync (Outbound Polling)"| Backend
    ESP32 <-->|"I2C 0x3C / 0x68 & GPIO D10"| Hardware
```

**Important Connectivity Model:**
- The **Vercel-hosted React dashboard cannot connect directly** to an ESP32 behind a home Wi-Fi router.
- The **ESP32-S3 initiates outbound HTTPS requests** to the backend (`POST /api/device/sync`) using Wi-Fi + NTP clock sync + built-in CA verification (`WiFiClientSecure`).
- Commands and persistent reminders are delivered and acknowledged through the outbound polling queue (`PENDING → DELIVERED → ACKNOWLEDGED`), while reminder user dismissal (`TOUCH` / `DASHBOARD` / `AUTO_EXPIRED`) is tracked separately from transport ACK.
- Synchronization uses HTTP/HTTPS REST polling (no WebSocket server is used).

---

## 4. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 6, Tailwind CSS 4, React Router 7, Lucide Icons |
| **Backend** | Node.js `>= 20`, Express 4, CORS, dotenv, Node native test runner (`node --test`) |
| **Database** | Supabase PostgreSQL (`@supabase/supabase-js`) with Row Level Security + local JSON storage adapter fallback |
| **AI** | Google Gemini 2.5 Flash (`@google/genai`) |
| **Firmware** | Arduino C++ (`esp32:esp32:XIAO_ESP32S3`), `U8g2`, `Wire`, `WiFiClientSecure`, `HTTPClient`, FreeRTOS queues & NVS (`Preferences`) |

---

## 5. Hardware Components & Wiring

| Component | ESP32-S3 Pin / Bus | Notes |
| :--- | :--- | :--- |
| **Seeed Studio XIAO ESP32-S3** | USB-C (`5V` regulated to `3.3V`) | Dual-core MCU: Core 0 HTTP/Weather, Core 1 OLED + Sensors |
| **1.3" SH1106 128×64 OLED (`0x3C`)** | `D4` (`SDA`), `D5` (`SCL`), `3V3`, `GND` | Shared hardware `Wire` I2C bus @ `400 kHz` |
| **MPU6050 6-Axis IMU (`0x68`)** | `D4` (`SDA`), `D5` (`SCL`), `3V3`, `GND` | Shared hardware `Wire` I2C bus; shake/jolt/tilt detection |
| **Capacitive Touch Sensor** | `D10` (`TOUCH_PIN`), `3V3`, `GND` | Digital `INPUT`, 25 ms debounce, multi-tap & reminder dismissal |
| **Battery Monitor *(Optional, Disabled)*** | `D9` (`BAT_ADC_PIN`), `D7` (`CHRG_PIN`) | `USE_BATT_ADC = 0`, `USE_CHRG_PIN = 0` |

*Voice hardware modules (`INMP441`, `MAX98357A`, speaker) are currently parked/inactive in both wiring and firmware.*

---

## 6. Firmware Overview (`v4.5.0` Local / `v4.4.0` Baseline)

- **`chitti_ai.ino`:** Core 0 Wi-Fi/NTP/HTTPS `/api/device/sync` client + Open-Meteo fetcher; Core 1 non-blocking 60 fps eye renderer, IMU shake/tilt detector, touch state machine, and CRC32-backed NVS bridge.
- **Modular Reminder Engine (`reminder_*.h/.cpp`):** Bounded 8-item priority queue (`reminder_queue`), 24-slot dismissed history + CRC32 NVS persistence (`reminder_storage`), zero-allocation JSON serializer/parser (`reminder_sync`), deliberate touch dismissal latch (`reminder_touch`), sync reconciler (`reminder_manager`), and custom OLED animations (`reminder_display`).

---

## 7. Project Structure

```text
CHITTI-Desktop-Companion/
├── chitti_ai.ino                  # Main ESP32-S3 sketch (compiled v4.5.0)
├── reminder_*.h / reminder_*.cpp  # Persistent reminder queue, sync, NVS, touch & display modules
├── secrets.example.h              # Firmware Wi-Fi & device token template (copy to secrets.h)
├── render.yaml                    # Render backend service spec
├── .gitignore                     # Excludes .env*, secrets.h, backups/, server/data/, dist/, build/
├── README.md                      # Project documentation
├── client/                        # React + Vite frontend
│   ├── .env.example               # Frontend environment template
│   ├── vercel.json                # Vercel SPA routing config
│   └── src/                       # Components, context, pages, presentation, services, utils
└── server/                        # Node.js + Express backend
    ├── .env.example               # Backend environment template
    ├── supabase/migrations/       # SQL migrations 001..007
    ├── tests/                     # Backend & fake-ESP32 integration test suites
    └── src/                       # Controllers, middleware, routes, services, AI, utils
```

---

## 8. Setup Instructions (Database, Environment, Firmware & Running Locally)

### 8.1 Database Setup (Supabase PostgreSQL)
Execute SQL migrations inside [`server/supabase/migrations/`](server/supabase/migrations) in numeric order (`001` through `007`) via the Supabase SQL Editor:
- `001`–`004`: Core device telemetry, command queue, calendar events, reminders, reminder logs, dashboard settings JSONB, RLS policies, and service-role grants.
- `005`–`007` *(pending local migrations for full Stage 7.2–7.8 features)*: Persistent OLED display lifecycle states, `chitti_hydration_state`, `expires_at`, idempotent water `processed_op_ids`, `is_alarm`, and `animation_preset`.

*(Note: When `STORAGE_BACKEND=supabase` runs against a `001`–`004` baseline prior to applying `005`–`007`, the backend logs schema warnings in `/api/health` and degrades missing optional columns/tables safely without crashing `/api/device/sync`.)*

### 8.2 Environment Configuration
Copy each template and fill your own private values locally (**never commit `.env` or `secrets.h`**):

- **Backend (`server/.env` from [`server/.env.example`](server/.env.example)):**
  - `NODE_ENV`, `PORT`, `CORS_ORIGIN`
  - `DEVICE_TOKEN`, `DEFAULT_DEVICE_ID`
  - `DASHBOARD_PASSCODE`, `DASHBOARD_SESSION_SECRET`, `DASHBOARD_SESSION_TTL_MS`
  - `POLLING_INTERVAL_MS`, `DEVICE_OFFLINE_THRESHOLD_MS`, `DEFAULT_TIMEZONE`, `REMINDER_CHECK_INTERVAL_MS`
  - `STORAGE_BACKEND` (`json` or `supabase`), `STORAGE_FILE`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
  - `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_TIMEOUT_MS`, `GEMINI_MAX_HISTORY_TURNS`, `GEMINI_RATE_LIMIT_MAX`, `GEMINI_RATE_LIMIT_WINDOW_MS`
- **Frontend (`client/.env` from [`client/.env.example`](client/.env.example)):**
  - `VITE_API_BASE_URL` *(leave empty in local `npm run dev` to use Vite `/api` proxy)*
  - `VITE_DEFAULT_DEVICE_ID`
- **Firmware (`secrets.h` from [`secrets.example.h`](secrets.example.h)):**
  - `CHITTI_WIFI_SSID`, `CHITTI_WIFI_PASS`
  - `CHITTI_DEVICE_ID`, `CHITTI_BACKEND_HOST`, `CHITTI_BACKEND_PORT`, `CHITTI_BACKEND_USE_TLS`
  - `CHITTI_DEVICE_TOKEN` *(must match `DEVICE_TOKEN` in `server/.env`)*

### 8.3 Running Locally
```bash
# Backend
cd server
npm install
npm test -- --test-concurrency=1
npm start

# Frontend (new terminal)
cd ../client
npm install
npm run build
npm run dev
```

### 8.4 Firmware Configuration & Compile
1. Copy `secrets.example.h` to `secrets.h` and configure Wi-Fi + backend host + token.
2. Open `chitti_ai.ino` in Arduino IDE (`Seeed XIAO_ESP32S3`, `U8g2` library installed) or compile with `arduino-cli --fqbn esp32:esp32:XIAO_ESP32S3`.

---

## 9. API Architecture

| Route Group | Base Path | Auth | Responsibility |
| :--- | :--- | :--- | :--- |
| **Health** | `/api/health` | Public | Health check, storage type, polling cadence, schema warnings |
| **Auth** | `/api/auth/*` | Passcode / Session | Dashboard unlock, session verification, logout |
| **Device** | `/api/device/*` | `x-device-token` | Outbound ESP32 heartbeat, bidirectional `/sync`, status, command ACK, device reminder dismiss |
| **Commands** | `/api/commands/*` | Dashboard | Queue/inspect `EMOTION`, `CUSTOM_TEXT`, `WAKE`, `SLEEP`, `LOG_WATER`, `PAGE`, `WEATHER_REFRESH` |
| **Dashboard** | `/api/dashboard/*` | Dashboard | Live telemetry status (`light=1` hot poll supported), command inspector, persisted settings (`GET/PUT /settings`) |
| **Calendar** | `/api/calendar/*` | Dashboard | Events CRUD (`2026–2027`+, `ALARM`, `BIRTHDAY`, `WEDDING`, `FESTIVAL`) and reminders CRUD |
| **Reminders & Hydration** | `/api/reminders/*`, `/api/hydration/*` | Dashboard | Active OLED queue state, snooze/dismiss/expire, water target/interval & daily intake |
| **AI & Context** | `/api/ai/*` | Dashboard | Unified companion context, multilingual chat + reminder NLU, ephemeral audio STT, proactive settings |

---

## 10. Reminder, Alarm & Weather Systems

- **Alarm & Reminder Lifecycle:** Scheduler checks due slots (`Asia/Kolkata`) using `slotKey` duplicate protection (`REMINDER_CHECK_INTERVAL_MS=15000`), enforces queue capacity (`max 8`), transitions overdue `expiresAt` items to `EXPIRED`, wakes sleeping night OLED for `CRITICAL` (`priority = 4`) alarms, and separates **Transport Status** (`PENDING`, `QUEUED`, `DELIVERED`, `RETRYING`, `ACKNOWLEDGED`, `FAILED`) from **User Dismissal** (`DISPLAYED`, `SNOOZED`, `DISMISSED_TOUCH`, `DISMISSED_DASHBOARD`, `EXPIRED`).
- **Weather Integration (Open-Meteo WMO):** Firmware polls Open-Meteo `current=temperature_2m,relative_humidity_2m,weather_code`, renders WMO-matched icons (`0` Clear sky, `1` Mainly clear, `2` Partly cloudy, `3` Overcast, `45/48` Foggy, `51–57` Drizzle, `61–67` Rain, `71–77` Snow, `80–82` Showers, `85–86` Snow showers, `95–99` Thunderstorm), and syncs `wxTemp`, `wxHumidity`, `wxCode`, `weatherOK` so the dashboard Home card, Device Monitor, `OLEDPreview`, and AI context agree. Stale weather fields are purged when `weatherOK=false`.

---

## 11. Troubleshooting

- **ESP32-S3 sync returns `401` / `403`:** Ensure `CHITTI_DEVICE_TOKEN` in `secrets.h` matches `DEVICE_TOKEN` in `server/.env` / Render env vars.
- **Dashboard shows offline despite device power:** Check serial output for Wi-Fi, NTP time sync (`isSystemTimeValidForTls`), and `DEVICE_OFFLINE_THRESHOLD_MS`.
- **Supabase missing table/column warning in `/api/health`:** Apply pending SQL migrations `005`–`007` in Supabase SQL Editor.

---

## 12. Development Status & Known Limitations

- **Software Stack & Local Build:** Backend test suite (`102/102`), frontend production Vite build, C++ host tests, and `XIAO_ESP32S3` firmware compilation pass cleanly.
- **Pending Physical Hardware Verification:** Physical XIAO ESP32-S3 board still runs **`v4.4.0`**; firmware **`v4.5.0`** has compiled cleanly locally but has **not yet been flashed or physically tested** on OLED/touch/IMU hardware.
- **Pending Cloud Deployment & DB Migrations:** Supabase migrations `005`–`007` and Render/Vercel production updates remain pending until physical verification.
- **Voice Hardware Parked:** Dedicated microphone/amplifier modules (`INMP441`, `MAX98357A`, speaker) are deferred and inactive.

---

## 13. Security Instructions

- Never commit `.env`, `.env.production`, `.env.local`, `secrets.h`, `server/data/store.json`, `server/data/.session-secret`, or personal keys/tokens.
- Keep `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `DEVICE_TOKEN`, and `DASHBOARD_PASSCODE` strictly on the backend (or inside ignored `secrets.h` for `CHITTI_DEVICE_TOKEN`).

---

## 14. Roadmap

1. Flash `v4.5.0` firmware onto XIAO ESP32-S3 and run the full physical hardware & OLED checklist.
2. Apply additive Supabase migrations `005`–`007` and deploy updated backend (Render) and frontend (Vercel).
3. Activate long-term companion memory (`004_companion_memories.sql`) and future audio/voice hardware modules.

---

## Project Team

**Team 2.0:** Nandhakumar R • Kishore kumar V • Ragul A • Ragava K • Pavadharasan M M
