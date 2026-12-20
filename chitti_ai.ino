// =====================================================
// CHITTI - Stage 11 : BASE variant (no mic / amp yet)
//
// TOUCH   1 tap = clock (special day shows after 4 sec if today has one)
//         2 taps = weather | 3 taps = water log (+1 glass)
//         4 taps = confused | 5 fast taps (or 4 quick pokes) = angry
//         hold 0.8s = love (petting) | hold 7s = "Enough!"
//         touch after long neglect = happy reunion (tap still works)
// MOTION  light shake = jolt | strong shake 2s = dizzy | 5s+ = angry
// AUTO    special day 3 times a day (morning / afternoon / evening)
//         water reminder every hour at :30 (9:30 AM - 9:30 PM) with drinking animation
//         hourly clock at :00 | good morning wake at 6 AM | sleepy at night
// NIGHT   (11 PM - 6 AM) touch while sleeping:
//         1st = "Nee thoongalaya?"  2nd = "Ippo thaan sonnen!"  3rd+ = angry, then sleeps
// CHARGE  eyes stay + hyper happy + bolt between eyes (g key = demo)
//
// Serial Monitor keys (115200):
//   n h s a z u c f e l d = preview an emotion (4 sec)
//   m = sensor numbers | w = weather refresh | q = sleep now | t = print time
//   k = clock demo | j = today page | r = water reminder demo | b = water log +1
//   i = feel lonely now | g = charging demo | y = pretend night | v = weather fx test
// =====================================================
#include <U8g2lib.h>
#include <Wire.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <time.h>
#include <math.h>
#include <ctype.h>
#include <string.h>
#include <stdlib.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>
#include "secrets.h"
#include "reminder_types.h"
#include "reminder_queue.h"
#include "reminder_storage.h"
#include "reminder_touch.h"
#include "reminder_sync.h"
#include "reminder_manager.h"
#include "reminder_display.h"

#define FIRMWARE_VERSION CHITTI_FIRMWARE_VERSION

U8G2_SH1106_128X64_NONAME_F_HW_I2C u8g2(U8G2_R0, U8X8_PIN_NONE);

// ---------- EDIT THESE ----------
const char* WIFI_SSID = CHITTI_WIFI_SSID;
const char* WIFI_PASS = CHITTI_WIFI_PASS;
#ifndef CHITTI_BACKEND_USE_TLS
  #define CHITTI_BACKEND_USE_TLS ((CHITTI_BACKEND_PORT == 443) ? 1 : 0)
#endif
static const time_t CHITTI_MIN_VALID_EPOCH = 1700000000L;
const float LAT = 11.66;          // Salem
const float LON = 78.15;
const long  IST_OFFSET = 19800;   // India = UTC + 5:30

#define TEST_MODE 0               // 1 = timers romba kammi (test panna)
#define WEATHER_FX 1              // 1 = mazhai/veyil/panipozhivu background effects
#define NIGHT_GRUMPY 1            // 1 = raathiri ezhuppina kovam (0 = off)
#define USE_BATT_ADC 0            // 1 = battery % (divider connect panna aprom)
#define USE_CHRG_PIN 0            // 1 = TP4056 CHRG pin (battery connect panna aprom)
#define CPU_MHZ 160
#define I2C_HZ 400000             // screen glitch na 300000 try pannunga

#if TEST_MODE
const unsigned long LONELY_AFTER_MS = 12000;
const unsigned long SLEEP_AFTER_MS = 30000;
const unsigned long NIGHT_SLEEP_AFTER_MS = 20000;
#else
const unsigned long LONELY_AFTER_MS = 60000;       // 1 min thodaama vittaa lonely
const unsigned long SLEEP_AFTER_MS = 150000;       // 2.5 min la thookkam
const unsigned long NIGHT_SLEEP_AFTER_MS = 40000;  // raathiri seekiram thookkam
#endif

const int WATER_GOAL = 8;         // oru naalaiku glasses

// Shake: "m" key la shake= number paarunga
const float SHAKE_LIGHT = 1.8;    // idhukku mela = jolt
const float SHAKE_STRONG = 3.2;   // idhukku mela 2 sec = dizzy
const float TILT_SIGN = 1.0;      // tilt opposite ah pona -1.0
const float MAX_TILT = 0.6;

// ---------- Pins ----------
const int TOUCH_PIN = D10;
const int BAT_ADC_PIN = D9;       // battery divider (100k + 100k)
const int CHRG_PIN = D7;          // TP4056 CHRG pin
const uint8_t MPU_ADDR = 0x68;

// =====================================================
// TYPES  (must stay ABOVE the first function!)
// =====================================================
enum Emotion {
  NEUTRAL, HAPPY, SAD, ANGRY, SLEEPY,
  SURPRISED, CURIOUS, CONFUSED, EXCITED, LOVE, DIZZY,
  EMOTION_COUNT
};
enum Page { PAGE_FACE, PAGE_CLOCK, PAGE_WEATHER, PAGE_TODAY, PAGE_WATER, PAGE_WATERLOG, PAGE_CUSTOM_TEXT, PAGE_REMINDER };
enum FxMode { FX_NONE, FX_RAIN, FX_SNOW, FX_SUN, FX_CLOUD, FX_STARS };
enum PType { PT_HEART, PT_SPARK, PT_TEAR, PT_STEAM, PT_Z, PT_QUEST, PT_EXCL, PT_STAR };
enum NetCmdType : uint8_t {
  NET_CMD_NONE = 0,
  NET_CMD_EMOTION,
  NET_CMD_CUSTOM_TEXT,
  NET_CMD_WAKE,
  NET_CMD_SLEEP,
  NET_CMD_LOG_WATER,
  NET_CMD_PAGE,
  NET_CMD_WEATHER_REFRESH
};

struct Occasion { uint16_t y; uint8_t d; uint8_t m; const char* text; };   // y = 0 -> every year
struct Step { Emotion e; unsigned int ms; };
struct Particle {
  float x, y, vx, vy;
  float life;
  uint8_t type;
  bool on;
};
struct Fx {
  float x, y, vx, vy;
  float life;
  uint8_t kind;      // 0 rain, 1 snow, 2 cloud, 3 star
  bool on;
};
// Oru kannu: ella parameters-um smooth ah maarum (morph)
struct EyeP { float w, h, dy, slope, top, smile, pupil, orbit; };
struct FaceP { EyeP L, R; bool heart; };

// Stage 1 / 4.2: Cross-core command, ACK & status snapshot types (fixed buffers, no String)
struct NetCommand {
  NetCmdType type;
  Emotion emotion;
  Page page;
  TextAlignMode textAlign;
  TextSizeMode textSize;
  unsigned long durationMs;
  int priority;
  bool wakeIfSleeping;
  char cmdId[40];
  char title[24];
  char text[128];
};

struct CmdAck {
  char id[40];
};

struct StatusSnapshot {
  Emotion emotion;
  Page page;
  bool sleeping;
  bool nightNow;
  bool lonelyMode;
  bool charging;
  int batPct;
  int waterCount;
  int waterGoal;
  bool waterInitializedToday;
  bool waterBootReconciled;
  bool weatherOK;
  float wxTemp;
  int wxHumidity;
  int wxCode;
  bool wifiConnected;
  int wifiRssi;
  bool mpuOK;
  bool touchActive;
  float tilt;
  float shakeEnergy;
  bool todayHasOcc;
  char occasion[32];
  char activeMsg[24];
  char firmwareVersion[16];
  uint32_t freeHeap;
  uint32_t minFreeHeap;
  uint32_t uptimeSec;
  unsigned long lastInteractionMs;
  UBaseType_t weatherStackMinFree;
  UBaseType_t loopStackMinFree;
};

const char* emotionNames[] = {
  "Neutral", "Happy", "Sad", "Angry", "Sleepy",
  "Surprised", "Curious", "Confused", "Excited", "Love", "Dizzy"
};

const char* emotionUpperNames[] = {
  "NEUTRAL", "HAPPY", "SAD", "ANGRY", "SLEEPY",
  "SURPRISED", "CURIOUS", "CONFUSED", "EXCITED", "LOVE", "DIZZY"
};

const char* pageNames[] = {
  "FACE", "CLOCK", "WEATHER", "TODAY", "WATER", "WATERLOG", "CUSTOM_TEXT", "REMINDER"
};

const char* wirePageName(Page p) {
  if (p == PAGE_REMINDER) return "CUSTOM_TEXT";
  if (p >= PAGE_FACE && p <= PAGE_CUSTOM_TEXT) return pageNames[(int)p];
  return "FACE";
}

const int PR_LOW = 1, PR_MID = 2, PR_HIGH = 3, PR_MAX = 4;

const int EYE_R = 8;
const int LEFT_CX = 38;
const int RIGHT_CX = 90;
const int EYE_CY = 32;
const int EYE_H = 40;

const int BLINK_LIDS[7] = {0, 7, 14, 20, 14, 7, 0};

// =====================================================
// SPECIAL DAYS
// =====================================================
// Friends birthday inga add pannunga: { 0, naal, maadham, "Text" }   (text 21 letters ku mela vendaam)
const Occasion BIRTHDAYS[] = {
  // { 0, 15, 8, "Raj birthday today!" },
  { 0, 0, 0, "" }
};

const Occasion DAYS[] = {
  // ---- every year (fixed date) ----
  { 0, 1, 1, "Happy New Year!" },
  { 0, 12, 1, "National Youth Day" },
  { 0, 24, 1, "Girl Child Day" },
  { 0, 26, 1, "Republic Day" },
  { 0, 30, 1, "Martyrs' Day" },
  { 0, 7, 2, "Rose Day" },
  { 0, 8, 2, "Propose Day" },
  { 0, 9, 2, "Chocolate Day" },
  { 0, 10, 2, "Teddy Day" },
  { 0, 11, 2, "Promise Day" },
  { 0, 12, 2, "Hug Day" },
  { 0, 13, 2, "Kiss Day" },
  { 0, 14, 2, "Valentine's Day" },
  { 0, 28, 2, "Science Day" },
  { 0, 8, 3, "Women's Day" },
  { 0, 14, 3, "Pi Day" },
  { 0, 22, 3, "World Water Day" },
  { 0, 1, 4, "April Fools' Day" },
  { 0, 7, 4, "World Health Day" },
  { 0, 14, 4, "Tamil New Year!" },
  { 0, 22, 4, "Earth Day" },
  { 0, 1, 5, "Labour Day" },
  { 0, 11, 5, "Technology Day" },
  { 0, 5, 6, "Environment Day" },
  { 0, 21, 6, "Yoga Day" },
  { 0, 1, 7, "Doctors' Day" },
  { 0, 15, 8, "Independence Day" },
  { 0, 5, 9, "Teachers' Day" },
  { 0, 15, 9, "Engineers' Day" },
  { 0, 2, 10, "Gandhi Jayanti" },
  { 0, 15, 10, "Dr Kalam Birthday" },
  { 0, 31, 10, "Halloween" },
  { 0, 1, 11, "Tamil Nadu Day" },
  { 0, 14, 11, "Children's Day" },
  { 0, 24, 12, "Christmas Eve" },
  { 0, 25, 12, "Merry Christmas!" },
  { 0, 31, 12, "New Year's Eve" },
  // ---- 2027 (moon / lunar festivals - ovvoru varushamum update pannanum) ----
  { 2027, 14, 1, "Bhogi / Sankranti" },
  { 2027, 15, 1, "Happy Pongal!" },
  { 2027, 16, 1, "Mattu Pongal" },
  { 2027, 11, 2, "Vasant Panchami" },
  { 2027, 6, 3, "Maha Shivaratri" },
  { 2027, 10, 3, "Eid Mubarak!" },
  { 2027, 23, 3, "Happy Holi!" },
  { 2027, 26, 3, "Good Friday" },
  { 2027, 28, 3, "Happy Easter!" },
  { 2027, 7, 4, "Happy Ugadi!" },
  { 2027, 15, 4, "Ram Navami" },
  { 2027, 19, 4, "Mahavir Jayanti" },
  { 2027, 17, 5, "Bakrid Mubarak!" },
  { 2027, 20, 5, "Buddha Purnima" },
  { 2027, 16, 6, "Muharram" },
  { 2027, 5, 7, "Rath Yatra" },
  { 2027, 15, 8, "Milad-un-Nabi" },
  { 2027, 17, 8, "Raksha Bandhan" },
  { 2027, 25, 8, "Janmashtami" },
  { 2027, 4, 9, "Vinayaka Chaturthi" },
  { 2027, 12, 9, "Happy Onam!" },
  { 2027, 30, 9, "Navaratri begins" },
  { 2027, 8, 10, "Ayudha Pooja" },
  { 2027, 9, 10, "Vijayadashami" },
  { 2027, 28, 10, "Happy Deepavali!" },
  { 2027, 29, 10, "Happy Diwali!" },
  { 2027, 14, 11, "Guru Nanak Jayanti" }
};

const char* dayNames[] = {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
const char* monthNames[] = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"};

// =====================================================
// STATE
// =====================================================
Page page = PAGE_FACE;
Page lastPage = PAGE_FACE;
unsigned long pageEnd = 0;
unsigned long pageStart = 0;
bool clockSpecialDone = false;
unsigned long todayPageAt = 0;
Page afterPage = PAGE_FACE;            // page mudinjadhum oru reaction
Emotion afterEmo = HAPPY;
char afterMsg[24] = "";

Emotion baseEmo = NEUTRAL;
Emotion overrideEmo = NEUTRAL;
unsigned long overrideEnd = 0;
int overridePrio = 0;
Step queueBuf[4];
int qLen = 0;

char msgBuf[24] = "";
unsigned long msgEnd = 0;
char msg2Buf[24] = "";
unsigned long msg2At = 0;
unsigned long msg2Dur = 0;

FaceP faceNow;                 // ippo screen la theriyura (smooth maarum) mugam
float shiftNow = 0;            // message varumbodhu kannu mela smooth ah pogum
bool giggleOn = false;
bool chargeLayoutNow = false;
unsigned long lastFrameT = 0;
Emotion lastShownEmo = NEUTRAL;

float lookXf = 0, lookYf = 0;
int lookTX = 0, lookTY = 0;
int lookX = 0, lookY = 0;
int lookHoldX = 0;
unsigned long lookHoldUntil = 0;
int jitterX = 0, jitterY = 0;
float tiltNow = 0, tiltTarget = 0;
int blinkStep = -1;
bool doubleBlink = false;

const int MAX_P = 5;
Particle P[MAX_P];
const int MAX_FX = 14;
Fx FX[MAX_FX];
FxMode fxMode = FX_NONE;
int fxForce = 0;                 // 0 = auto, 1..5 = test
unsigned long nextFxSpawn = 0;

// motion
bool mpuOK = false;
float ax = 0, ay = 1, az = 0;
float refAx = 0, refAy = 1, refAz = 0;
float prevAx = 0, prevAy = 1, prevAz = 0;
float shakeEnergy = 0;
unsigned long lastMpu = 0;
unsigned long liftSince = 0;
bool shaking = false;
unsigned long shakeStartT = 0, lastStrongT = 0, lastJoltT = 0;
bool angryShakeDone = false;
bool dizzyWatch = false;
int joltCount = 0;
bool debugPrint = false;

// timers
unsigned long nextBlink = 0, nextLook = 0, nextFrame = 0, nextSensor = 0;
unsigned long nextDebug = 0, nextSpawn = 0, nextSlow = 0, nextQuirk = 0, nextLonely = 0, nextNag = 0, nextDiag = 0;

// Stage 1 / 4.2 / 4.3 / 7.6: backend integration & persistent reminder primitives
const int NET_CMD_QUEUE_LEN = 16;
const int NET_ACK_QUEUE_LEN = 32;
QueueHandle_t netCmdQueue = NULL;
QueueHandle_t ackCmdQueue = NULL;
SemaphoreHandle_t statusMutex = NULL;
SemaphoreHandle_t reminderSyncMutex = NULL;
TaskHandle_t weatherTaskHandle = NULL;
TaskHandle_t chittiLoopTaskHandle = NULL;
StatusSnapshot statusSnap = {};
char customTitle[24] = "CHITTI";
char customBody[128] = "";
TextAlignMode customTextAlign = TXT_ALIGN_LEFT;
TextSizeMode customTextSize = TXT_SIZE_MEDIUM;
char todayOccBuf[32] = "";

// Stage 7.6: Persistent OLED Reminder Engine (Core 1) + Cross-core Sync Bridge
ReminderManager reminderManager(getEsp32NvsBackend());
ReminderTouchHandler reminderTouchHandler;
unsigned long reminderShownSinceMs = 0;
unsigned long reminderDismissAnimEnd = 0;
ReminderCategory reminderDismissAnimCat = REM_CAT_CUSTOM;
bool reminderDismissAnimHasNext = false;
static const unsigned long REM_DISMISS_ANIM_MS = 1600UL;
char lastShownReminderId[48] = "";
static char sleepSuppressedRemId[48] = "";

struct ReminderSyncBridge {
  char activeReminderId[48];
  ReminderSyncEvent pendingEvents[MAX_PENDING_REM_EVENTS];
  size_t pendingEventCount;
  PendingWaterOp pendingWaterOps[MAX_PENDING_WATER_OPS];
  size_t pendingWaterOpCount;
  bool waterInitializedToday;
  bool waterBootReconciled;
  ReminderSyncEvent ackedEvents[MAX_PENDING_REM_EVENTS];
  size_t ackedEventCount;
  bool hasServerUpdate;
  ParsedServerSync serverSync;
};

static ReminderSyncBridge remBridge = {};
volatile bool reminderEventsWaiting = false;
volatile bool waterOpsWaiting = false;

uint32_t currentEpochSec() {
  time_t nowSec = time(nullptr);
  return (nowSec >= CHITTI_MIN_VALID_EPOCH) ? (uint32_t)nowSec : 0;
}

// life
bool sleeping = false;
bool sleptAtNight = false;
bool nightNow = false;
bool forceNight = false;
bool lonelyMode = false;
int curMonth = 5;
unsigned long lastInteraction = 0;
unsigned long lastWakeTime = 0;
int lastBlock = -1;
int lastHourKey = -1;
int lastWaterKey = -1;
int lastOccKey = -1;
bool todayHasOcc = false;
int lonelyIdx = 0;
int nagIdx = 0;

// water
unsigned long waterStart = 0;
int waterCount = 0;
int waterDay = -1;

// night strikes
int nightStrikes = 0;
unsigned long lastStrike = 0;
unsigned long grumpUntil = 0;
unsigned long forceSleepAt = 0;

// touch
bool touchRaw = false, touchStable = false;
unsigned long touchRawAt = 0;
bool wasTouch = false;
unsigned long pressStart = 0;
bool holdLove = false;
bool holdAngry = false;
bool touchIgnored = false;
int tapSeq = 0;
unsigned long lastTapRelease = 0;
unsigned long lastSeqEnd = 0;
unsigned long reunionUntil = 0;
int pokes = 0;
unsigned long angryStart = 0;

// weather (background task updates these)
volatile bool weatherOK = false;
volatile float wxTemp = 0;
volatile int wxHumidity = 0;
volatile int wxCode = 0;
volatile unsigned long lastWeather = 0;
volatile bool wxRequest = false;
volatile bool wxBusy = false;
unsigned long lastWxTry = 0;
unsigned long lastWifiTry = 0;
unsigned long lastNtpSyncAttemptMs = 0;
bool wifiWasConnected = false;
volatile bool ntpResyncNeeded = false;

// battery / charging
bool charging = false;
bool chargeDemo = false;
bool chargeHyper = false;
bool fullAnnounced = false;
int batPct = -1;
unsigned long chargeStart = 0;
unsigned long nextBat = 0;
unsigned long lastLowMsg = 0;

// =====================================================
// MESSAGES, PAGES, REACTION QUEUE
// =====================================================
void showMsg(const char* s, unsigned long ms) {
  strncpy(msgBuf, s, 21);
  msgBuf[21] = 0;
  msgEnd = millis() + ms;
  msg2At = 0;
}

void queueMsg(const char* s, unsigned long afterMs, unsigned long ms) {
  strncpy(msg2Buf, s, 21);
  msg2Buf[21] = 0;
  msg2At = millis() + afterMs;
  msg2Dur = ms;
}

bool msgActive(unsigned long now) {
  return now < msgEnd;
}

bool overrideActive(unsigned long now) {
  return now < overrideEnd || qLen > 0;
}

void enqueue(Emotion e, unsigned int ms) {
  if (qLen < 4) {
    queueBuf[qLen].e = e;
    queueBuf[qLen].ms = ms;
    qLen++;
  }
}

Emotion currentEmotion(unsigned long now) {
  if (now >= overrideEnd && qLen > 0) {
    overrideEmo = queueBuf[0].e;
    overrideEnd = now + queueBuf[0].ms;
    for (int i = 1; i < qLen; i++) queueBuf[i - 1] = queueBuf[i];
    qLen--;
  }
  if (now < overrideEnd) return overrideEmo;
  overridePrio = 0;
  return baseEmo;
}

void openPage(Page p, unsigned long ms) {
  unsigned long now = millis();
  page = p;
  pageStart = now;
  pageEnd = now + ms;
  clockSpecialDone = false;
}

bool trigger(Emotion e, unsigned long ms, int prio) {
  unsigned long now = millis();
  if (overrideActive(now) && prio < overridePrio) return false;
  qLen = 0;
  overrideEmo = e;
  overrideEnd = now + ms;
  overridePrio = prio;
  if (prio >= PR_HIGH && (e == ANGRY || e == DIZZY)) page = PAGE_FACE;
  Serial.print("Reaction: ");
  Serial.println(emotionNames[e]);
  return true;
}

// Emotion kidaichaa mattum message kaattum (message-um emotion-um maaraama irukka)
bool react(Emotion e, unsigned long ms, int prio, const char* msg, unsigned long msgMs) {
  bool ok = trigger(e, ms, prio);
  if (ok && msg) showMsg(msg, msgMs);
  return ok;
}

bool eqIgnoreCaseTrimmed(const char* a, const char* b) {
  while (*a && isspace((unsigned char)*a)) a++;
  size_t lenA = strlen(a);
  while (lenA > 0 && isspace((unsigned char)a[lenA - 1])) lenA--;
  size_t lenB = strlen(b);
  if (lenA != lenB) return false;
  for (size_t i = 0; i < lenA; i++) {
    if (tolower((unsigned char)a[i]) != tolower((unsigned char)b[i])) return false;
  }
  return true;
}

bool parseEmotion(const char* name, Emotion& out) {
  if (!name || !name[0]) return false;
  for (int i = 0; i < EMOTION_COUNT; i++) {
    if (eqIgnoreCaseTrimmed(name, emotionNames[i])) {
      out = (Emotion)i;
      return true;
    }
  }
  return false;
}

bool parsePageName(const char* name, Page& out) {
  if (!name || !name[0]) return false;
  for (int i = 0; i <= (int)PAGE_CUSTOM_TEXT; i++) {
    if (eqIgnoreCaseTrimmed(name, pageNames[i])) {
      out = (Page)i;
      return true;
    }
  }
  return false;
}

// =====================================================
// SPECIAL DAY LOOKUP
// =====================================================
int occasionsToday(const struct tm& t, const char** out, int maxN) {
  int n = 0;
  int year = t.tm_year + 1900;
  for (size_t i = 0; i < sizeof(BIRTHDAYS) / sizeof(BIRTHDAYS[0]) && n < maxN; i++) {
    const Occasion& o = BIRTHDAYS[i];
    if (o.d != 0 && o.d == t.tm_mday && o.m == t.tm_mon + 1 && (o.y == 0 || o.y == year)) out[n++] = o.text;
  }
  for (size_t i = 0; i < sizeof(DAYS) / sizeof(DAYS[0]) && n < maxN; i++) {
    const Occasion& o = DAYS[i];
    if (o.d == t.tm_mday && o.m == t.tm_mon + 1 && (o.y == 0 || o.y == year)) out[n++] = o.text;
  }
  if (n < maxN && t.tm_mon == 4 && t.tm_wday == 0 && t.tm_mday >= 8 && t.tm_mday <= 14) out[n++] = "Happy Mother's Day!";
  if (n < maxN && t.tm_mon == 5 && t.tm_wday == 0 && t.tm_mday >= 15 && t.tm_mday <= 21) out[n++] = "Happy Father's Day!";
  if (n < maxN && t.tm_mon == 7 && t.tm_wday == 0 && t.tm_mday <= 7) out[n++] = "Friendship Day";
  return n;
}

const char* todaysOccasion(const struct tm& t) {
  static char joined[64];
  const char* o[2];
  int n = occasionsToday(t, o, 2);
  if (n == 0) return nullptr;
  if (n == 1) return o[0];
  snprintf(joined, sizeof(joined), "%s, %s", o[0], o[1]);
  return joined;
}

// =====================================================
// FACE MORPHING (emotion maarumbodhu smooth ah maarum)
// =====================================================
EyeP mk(float w, float h, float dy, float slope, float top, float smile, float pupil, float orbit) {
  EyeP p;
  p.w = w; p.h = h; p.dy = dy; p.slope = slope; p.top = top;
  p.smile = smile; p.pupil = pupil; p.orbit = orbit;
  return p;
}

FaceP targetFace(Emotion e) {
  FaceP f;
  f.heart = false;
  f.L = mk(32, 40, 0, 0, 0, 0, 0, 0);
  f.R = f.L;
  switch (e) {
    case HAPPY:     f.L.smile = 1; f.R.smile = 1; break;
    case SAD:       f.L.slope = -1; f.R.slope = -1; break;
    case ANGRY:     f.L.slope = 1; f.R.slope = 1; break;
    case SLEEPY:    f.L.top = 0.5; f.R.top = 0.5; break;
    case SURPRISED: f.L = mk(36, 48, 0, 0, 0, 0, 6, 0); f.R = f.L; break;
    case CURIOUS:   f.L = mk(28, 32, 0, 0, 0, 0, 0, 0); f.R = mk(36, 46, 0, 0, 0, 0, 0, 0); break;
    case CONFUSED:  f.L = mk(32, 40, 0, 1, 0, 0, 0, 0); f.R = mk(32, 34, 2, -1, 0, 0, 0, 0); break;
    case EXCITED:   f.L = mk(34, 44, 0, 0, 0, 1, 0, 0); f.R = f.L; break;
    case LOVE:      f.heart = true; break;
    case DIZZY:     f.L = mk(32, 40, 0, 0, 0, 0, 6, 1); f.R = f.L; break;
    default: break;
  }
  return f;
}

FaceP chargeFace(bool hyper) {
  FaceP f;
  f.heart = false;
  f.L = mk(28, hyper ? 42 : 40, 0, 0, 0, 1, 0, 0);
  f.R = f.L;
  return f;
}

void lerpEye(EyeP& a, const EyeP& b, float k) {
  a.w += (b.w - a.w) * k;
  a.h += (b.h - a.h) * k;
  a.dy += (b.dy - a.dy) * k;
  a.slope += (b.slope - a.slope) * k;
  a.top += (b.top - a.top) * k;
  a.smile += (b.smile - a.smile) * k;
  a.pupil += (b.pupil - a.pupil) * k;
  a.orbit += (b.orbit - a.orbit) * k;
}

void updateFace(const FaceP& tgt, float dtMs) {
  float k = 1.0f - expf(-dtMs / 75.0f);
  lerpEye(faceNow.L, tgt.L, k);
  lerpEye(faceNow.R, tgt.R, k);
  if (tgt.heart != faceNow.heart) {            // heart <-> normal: blink la maatthuvom
    if (blinkStep < 0) blinkStep = 0;
    if (blinkStep >= 2 && blinkStep <= 4) faceNow.heart = tgt.heart;
  }
}

// =====================================================
// EMOTION PARTICLES (reaction nadakkum bodhu mattum, kammi)
// =====================================================
void clearParticles() {
  for (int i = 0; i < MAX_P; i++) P[i].on = false;
}

void spawnParticle(Emotion e) {
  int slot = -1;
  for (int i = 0; i < MAX_P; i++) if (!P[i].on) { slot = i; break; }
  if (slot < 0) return;
  Particle &p = P[slot];
  bool left = random(2);
  p.vx = 0; p.vy = 0; p.on = true;
  switch (e) {
    case LOVE:
      p.type = PT_HEART; p.x = left ? random(4, 14) : random(114, 124); p.y = 58; p.vy = -0.5; p.life = 95; break;
    case HAPPY:
      p.type = PT_SPARK; p.x = left ? random(4, 14) : random(114, 124); p.y = random(8, 30); p.life = 14; break;
    case EXCITED:
      p.type = PT_STAR; p.x = random(4, 124); p.y = 2; p.vy = 1.2; p.life = 45; break;
    case SAD:
      p.type = PT_TEAR; p.x = left ? random(26, 34) : random(96, 104); p.y = 54; p.vy = 0.5; p.life = 14; break;
    case ANGRY:
      p.type = PT_STEAM; p.x = left ? random(6, 16) : random(112, 122); p.y = 14;
      p.vx = left ? -0.1 : 0.1; p.vy = -0.45; p.life = 26; break;
    case SURPRISED:
      p.type = PT_EXCL; p.x = left ? 6 : 118; p.y = 24; p.vy = -0.1; p.life = 14; break;
    case CONFUSED:
    case CURIOUS:
      p.type = PT_QUEST; p.x = left ? 8 : 116; p.y = 26; p.vy = -0.3; p.life = 30; break;
    case DIZZY:
      p.type = PT_STAR; p.x = left ? random(6, 18) : random(110, 122); p.y = random(6, 50); p.life = 12; break;
    case SLEEPY:
      p.type = PT_Z; p.x = random(100, 118); p.y = 24; p.vx = 0.2; p.vy = -0.3; p.life = 50; break;
    default:
      p.on = false; break;
  }
}

// Ovvoru emotion-ku idaiveli (ms) - romba kammi
unsigned long particleGap(Emotion e) {
  switch (e) {
    case LOVE: return 900;
    case HAPPY: return 1400;
    case EXCITED: return 350;
    case SAD: return 1800;
    case ANGRY: return 700;
    case SURPRISED: return 1200;
    case CONFUSED:
    case CURIOUS: return 1700;
    case DIZZY: return 500;
    case SLEEPY: return 2500;
    default: return 3000;
  }
}

void updateParticles(float ds) {
  for (int i = 0; i < MAX_P; i++) {
    if (!P[i].on) continue;
    P[i].x += P[i].vx * ds;
    P[i].y += P[i].vy * ds;
    if (P[i].type == PT_HEART || P[i].type == PT_Z) P[i].x += sinf(P[i].life * 0.2f) * 0.3f * ds;
    P[i].life -= ds;
    if (P[i].life <= 0 || P[i].y < -8 || P[i].y > 66) P[i].on = false;
  }
}

void drawParticles() {
  u8g2.setDrawColor(1);
  for (int i = 0; i < MAX_P; i++) {
    if (!P[i].on) continue;
    int x = (int)P[i].x, y = (int)P[i].y;
    if (x < 2 || x > 125) continue;
    switch (P[i].type) {
      case PT_HEART:
        u8g2.drawDisc(x - 2, y, 2);
        u8g2.drawDisc(x + 2, y, 2);
        u8g2.drawTriangle(x - 4, y + 1, x + 4, y + 1, x, y + 6);
        break;
      case PT_SPARK:
      case PT_STAR:
        if (y >= 3 && y <= 60) {
          if (P[i].life > 5) { u8g2.drawHLine(x - 2, y, 5); u8g2.drawVLine(x, y - 2, 5); }
          else u8g2.drawPixel(x, y);
        }
        break;
      case PT_TEAR:
        u8g2.drawTriangle(x, y - 3, x - 1, y, x + 1, y);
        u8g2.drawDisc(x, y + 1, 1);
        break;
      case PT_STEAM:
        u8g2.drawCircle(x, y, 2);
        break;
      case PT_Z:
        u8g2.setFont(u8g2_font_5x7_tr);
        u8g2.drawStr(x, y, "z");
        break;
      case PT_QUEST:
        u8g2.setFont(u8g2_font_6x10_tr);
        u8g2.drawStr(x, y, "?");
        break;
      case PT_EXCL:
        u8g2.setFont(u8g2_font_6x10_tr);
        u8g2.drawStr(x, y, "!");
        break;
    }
  }
}

// =====================================================
// WEATHER BACKGROUND EFFECTS (kannu kku pinnaadi, kammiyaa)
// =====================================================
void clearFx() {
  for (int i = 0; i < MAX_FX; i++) FX[i].on = false;
}

int freeFxSlot() {
  for (int i = 0; i < MAX_FX; i++) if (!FX[i].on) return i;
  return -1;
}

void updateFx(unsigned long now, float ds) {
  if (fxMode == FX_NONE || fxMode == FX_SUN) return;

  if (now >= nextFxSpawn) {
    int s = freeFxSlot();
    switch (fxMode) {
      case FX_RAIN:
        if (s >= 0) {
          FX[s].kind = 0; FX[s].x = random(0, 134); FX[s].y = -4; FX[s].vx = -0.9; FX[s].vy = 3.2;
          FX[s].life = 40; FX[s].on = true;
        }
        nextFxSpawn = now + 210;
        break;
      case FX_SNOW:
        if (s >= 0) {
          FX[s].kind = 1; FX[s].x = random(0, 128); FX[s].y = -2; FX[s].vx = 0; FX[s].vy = 0.7;
          FX[s].life = random(60, 110); FX[s].on = true;
        }
        nextFxSpawn = now + 420;
        break;
      case FX_CLOUD: {
        bool have = false;
        for (int i = 0; i < MAX_FX; i++) if (FX[i].on && FX[i].kind == 2) have = true;
        if (!have && s >= 0 && random(100) < 40) {
          FX[s].kind = 2; FX[s].x = -14; FX[s].y = random(1, 4); FX[s].vx = 0.18; FX[s].vy = 0;
          FX[s].life = 1200; FX[s].on = true;
        }
        nextFxSpawn = now + 9000;
        break;
      }
      case FX_STARS:
        if (s >= 0) {
          FX[s].kind = 3; FX[s].x = random(2, 126); FX[s].y = random(2) ? random(2, 9) : random(56, 62);
          FX[s].vx = 0; FX[s].vy = 0; FX[s].life = random(25, 55); FX[s].on = true;
        }
        nextFxSpawn = now + 800;
        break;
      default:
        break;
    }
  }

  for (int i = 0; i < MAX_FX; i++) {
    if (!FX[i].on) continue;
    FX[i].x += FX[i].vx * ds;
    FX[i].y += FX[i].vy * ds;
    FX[i].life -= ds;
    if (FX[i].life <= 0 || FX[i].y > 66 || FX[i].x > 150 || FX[i].x < -30) FX[i].on = false;
  }
}

void drawFx(unsigned long now) {
  if (fxMode == FX_NONE) return;
  u8g2.setDrawColor(1);

  if (fxMode == FX_SUN) {
    float a = now / 2200.0f;
    u8g2.drawDisc(120, 7, 3);
    for (int i = 0; i < 8; i++) {
      float ang = a + i * (PI / 4);
      u8g2.drawLine(120 + (int)(cosf(ang) * 5), 7 + (int)(sinf(ang) * 5),
                    120 + (int)(cosf(ang) * 7), 7 + (int)(sinf(ang) * 7));
    }
    return;
  }

  for (int i = 0; i < MAX_FX; i++) {
    if (!FX[i].on) continue;
    int x = (int)FX[i].x, y = (int)FX[i].y;
    switch (FX[i].kind) {
      case 0:
        u8g2.drawLine(x, y, x - 1, y + 3);
        break;
      case 1:
        u8g2.drawPixel(x, y);
        if (FX[i].life > 40) { u8g2.drawPixel(x - 1, y); u8g2.drawPixel(x + 1, y); u8g2.drawPixel(x, y - 1); u8g2.drawPixel(x, y + 1); }
        break;
      case 2:
        u8g2.drawDisc(x, y + 2, 2);
        u8g2.drawDisc(x + 4, y, 3);
        u8g2.drawDisc(x + 8, y + 2, 2);
        u8g2.drawBox(x, y + 2, 9, 3);
        break;
      case 3:
        if (FX[i].life > 10 || ((int)FX[i].life % 2)) {
          u8g2.drawPixel(x, y);
          if (FX[i].life > 14) { u8g2.drawPixel(x - 1, y); u8g2.drawPixel(x + 1, y); u8g2.drawPixel(x, y - 1); u8g2.drawPixel(x, y + 1); }
        }
        break;
    }
  }
}

// =====================================================
// EYES
// =====================================================
void drawHeart(int cx, int cy, float s) {
  int r = (int)(8 * s);
  int o = (int)(8 * s);
  int top = (int)(6 * s);
  u8g2.drawDisc(cx - o, cy - top, r);
  u8g2.drawDisc(cx + o, cy - top, r);
  u8g2.drawTriangle(cx - (int)(15 * s), cy - (int)(2 * s), cx + (int)(15 * s), cy - (int)(2 * s), cx, cy + (int)(16 * s));
}

// Lightning bolt. h = half height
void drawBolt(int cx, int cy, int h) {
  int w = h * 6 / 11 + 1;
  u8g2.drawTriangle(cx + w / 2 + 1, cy - h, cx - w, cy + h / 5, cx + 1, cy + h / 5);
  u8g2.drawTriangle(cx - w / 2 - 1, cy + h, cx + w, cy - h / 5, cx - 1, cy - h / 5);
}

void drawEyeP(int cx, int cy, const EyeP& p, bool isLeft, int lid, bool heart, float hs, unsigned long now) {
  int w = (int)lroundf(p.w);
  int h = (int)lroundf(p.h);
  int x = cx - w / 2;
  int y = cy + (int)lroundf(p.dy) - h / 2;
  int r = (EYE_R < w / 2) ? EYE_R : w / 2;

  // Mask: kannu kku mela cloud / rain / particles varaadhu
  u8g2.setDrawColor(0);
  u8g2.drawRBox(x - 2, y - 2, w + 4, h + 4, r + 2);

  u8g2.setDrawColor(1);
  if (heart) drawHeart(cx, cy + (int)lroundf(p.dy), hs);
  else u8g2.drawRBox(x, y, w, h, r);

  u8g2.setDrawColor(0);
  if (!heart) {
    // kovam / sogam imai (slope: + = ullaara (inner) thaazhum, - = veliyaara (outer) thaazhum)
    int depth = (int)lroundf(fabsf(p.slope) * (h / 2));
    if (depth > 0) {
      bool lowerRight = isLeft ? (p.slope > 0) : (p.slope < 0);
      if (lowerRight) u8g2.drawTriangle(x - 1, y - 1, x + w + 1, y - 1, x + w + 1, y + depth);
      else            u8g2.drawTriangle(x - 1, y - 1, x + w + 1, y - 1, x - 1, y + depth);
    }
    // thookka imai
    int cov = (int)lroundf(p.top * h);
    if (cov > 0) u8g2.drawBox(x - 1, y - 1, w + 2, cov + 1);
    // sirippu (keezha vali)
    if (p.smile > 0.03f) {
      int off = (int)lroundf((1.0f - p.smile) * 16);
      if (off < 14) u8g2.drawDisc(cx, y + h + 4 + off, 14);
    }
    // pupil (surprised / dizzy)
    if (p.pupil > 0.8f) {
      float t = now / 110.0f;
      int ox = (int)(cosf(t) * 8 * p.orbit);
      int oy = (int)(sinf(t) * 12 * p.orbit);
      u8g2.drawDisc(cx + ox, cy + (int)lroundf(p.dy) + oy, (int)lroundf(p.pupil));
    }
  }
  // blink
  if (lid > 0) {
    int l = lid * h / EYE_H;
    u8g2.drawBox(x - 1, y - 1, w + 2, l + 1);
    u8g2.drawBox(x - 1, y + h - l, w + 2, l + 1);
  }
  u8g2.setDrawColor(1);
}

void drawEyes(Emotion e, int lid) {
  unsigned long now = millis();
  float frac = tiltNow / MAX_TILT;
  int leanX = (int)(frac * 14);
  int leanY = (int)(fabsf(frac) * 3);
  int sh = (int)lroundf(shiftNow);
  int breath = (e == DIZZY) ? 0 : (int)lroundf(sinf(now / 1100.0f) * 1.2f);
  int giggle = giggleOn ? (int)lroundf(sinf(now / 60.0f) * 1.5f) : 0;

  int cx0 = LEFT_CX + lookX + leanX;
  int cx1 = RIGHT_CX + lookX + leanX;
  int cy = EYE_CY + lookY + leanY + sh + breath + giggle;
  int cl = cy, cr = cy;
  int bounce = 0;

  if (e == ANGRY) { cx0 += jitterX; cx1 += jitterX; cl += jitterY; cr += jitterY; }
  if (e == DIZZY) {
    float t = now / 150.0f;
    int wx = (int)(cosf(t) * 5), wy = (int)(sinf(t) * 4);
    cx0 += wx; cx1 += wx; cl += wy; cr += wy;
  }
  if (chargeLayoutNow) {
    cx0 = LEFT_CX + lookX / 2;
    cx1 = RIGHT_CX + lookX / 2;
    if (chargeHyper) bounce = (int)lroundf(sinf(now / 70.0f) * 3.0f);
  } else if (e == EXCITED) {
    bounce = (int)lroundf(sinf(now / 110.0f) * 2.5f);
  }

  float hs = 1.0f + 0.12f * sinf(now / 170.0f);   // heart thudikkum

  u8g2.clearBuffer();
  drawFx(now);
  drawParticles();

  drawEyeP(cx0, cl + bounce, faceNow.L, true, lid, faceNow.heart, hs, now);
  drawEyeP(cx1, cr + bounce, faceNow.R, false, lid, faceNow.heart, hs, now);

  if (chargeLayoutNow) {
    bool show = chargeHyper ? (((now / 300) % 2) == 0) : true;
    if (show) {
      u8g2.setDrawColor(1);
      drawBolt(64, cy + bounce, chargeHyper ? 11 : 9);
    }
  } else if (charging) {
    u8g2.setDrawColor(1);
    drawBolt(120, 8, 5);                          // charging aagum bodhu chinna bolt
  }

  if (charging && batPct >= 0) {
    int safeBatPct = (batPct > 100) ? 100 : batPct;
    char b[16];
    snprintf(b, sizeof(b), "%d%%", safeBatPct);
    u8g2.setDrawColor(1);
    u8g2.setFont(u8g2_font_5x7_tr);
    u8g2.drawStr(2, 63, b);
  }

  if (msgActive(now)) {
    u8g2.setDrawColor(1);
    u8g2.setFont(u8g2_font_6x10_tr);
    int w = u8g2.getStrWidth(msgBuf);
    u8g2.drawStr((128 - w) / 2, 61, msgBuf);
  }
  u8g2.sendBuffer();
}

void drawSleepFrame() {
  int bob = (int)(sin(millis() / 700.0) * 1.5);
  int cy = EYE_CY + bob;
  u8g2.clearBuffer();
  drawParticles();
  u8g2.setDrawColor(1);
  u8g2.drawRBox(LEFT_CX - 16, cy - 1, 32, 3, 1);
  u8g2.drawRBox(RIGHT_CX - 16, cy - 1, 32, 3, 1);
  if (charging) drawBolt(120, 8, 5);
  u8g2.sendBuffer();
}

// =====================================================
// WEATHER (network work background task la nadakkum)
// =====================================================
float getNum(const String& s, const char* key, int from) {
  String k = String("\"") + key + "\":";
  int i = s.indexOf(k, from);
  if (i < 0) return NAN;
  return s.substring(i + k.length()).toFloat();
}

bool fetchWeatherNow() {
  if (WiFi.status() != WL_CONNECTED) return false;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  String url = String("https://api.open-meteo.com/v1/forecast?latitude=") + String(LAT, 2) +
               "&longitude=" + String(LON, 2) +
               "&current=temperature_2m,relative_humidity_2m,weather_code";
  http.setTimeout(6000);
  if (!http.begin(client, url)) return false;
  int code = http.GET();
  if (code != 200) { http.end(); return false; }
  String p = http.getString();
  http.end();

  const char* bodyStart = p.c_str();
  const char* bodyEnd = bodyStart + p.length();
  int c = p.indexOf("\"current\":{");
  if (c < 0) return false;
  const char* curObj = bodyStart + c + 10; // points to '{' of "current":{...}
  const char* curEnd = jsonSkipValue(curObj, bodyEnd);
  if (!curEnd || curEnd <= curObj) return false;

  int spanStart = (int)(curObj - bodyStart);
  int spanLen = (int)(curEnd - curObj);
  String curSlice = p.substring(spanStart, spanStart + spanLen);

  float t = getNum(curSlice, "temperature_2m", 0);
  float h = getNum(curSlice, "relative_humidity_2m", 0);
  float w = getNum(curSlice, "weather_code", 0);
  if (isnan(t) || isnan(h) || isnan(w)) return false;

  wxCode = (int)lroundf(w);
  wxHumidity = (int)lroundf(h);
  wxTemp = t;
  lastWeather = millis();
  weatherOK = true;
  Serial.print("Weather: ");
  Serial.print(t);
  Serial.print("C, ");
  Serial.print((int)h);
  Serial.print("%, code ");
  Serial.println((int)w);
  return true;
}

// =====================================================
// STAGE 4.2: CORE 0 BACKEND HTTP SYNC (JSON + RETRY + DEDUP)
// =====================================================
static const int EXEC_HISTORY_LEN = 48;
static char executedCmdIds[EXEC_HISTORY_LEN][40] = {};
static int executedCmdWriteIdx = 0;
static int executedCmdCount = 0;

static const int PENDING_ACK_CAP = 32;
static const size_t MAX_ACK_BATCH = 10;
static char pendingAckIds[PENDING_ACK_CAP][40] = {};
static int pendingAckCount = 0;

static unsigned long backendPollIntervalMs = 350;
static unsigned long nextBackendSyncMs = 1500;
static int syncFailStreak = 0;
static bool lastSyncDispatchedCmd = false;

bool isSystemTimeValidForTls() {
  return time(nullptr) >= CHITTI_MIN_VALID_EPOCH;
}

bool wasCmdExecuted(const char* id) {
  if (!id || !id[0]) return false;
  for (int i = 0; i < executedCmdCount; i++) {
    if (strncmp(executedCmdIds[i], id, 39) == 0) return true;
  }
  return false;
}

void recordExecutedCmd(const char* id) {
  if (!id || !id[0] || wasCmdExecuted(id)) return;
  strncpy(executedCmdIds[executedCmdWriteIdx], id, 39);
  executedCmdIds[executedCmdWriteIdx][39] = '\0';
  executedCmdWriteIdx = (executedCmdWriteIdx + 1) % EXEC_HISTORY_LEN;
  if (executedCmdCount < EXEC_HISTORY_LEN) executedCmdCount++;
}

void addPendingAckId(const char* id) {
  if (!id || !id[0]) return;
  for (int i = 0; i < pendingAckCount; i++) {
    if (strncmp(pendingAckIds[i], id, 39) == 0) return;
  }
  if (pendingAckCount < PENDING_ACK_CAP) {
    strncpy(pendingAckIds[pendingAckCount], id, 39);
    pendingAckIds[pendingAckCount][39] = '\0';
    pendingAckCount++;
  }
}

void drainAckQueue() {
  if (!ackCmdQueue) return;
  CmdAck ack;
  while (pendingAckCount < PENDING_ACK_CAP && xQueueReceive(ackCmdQueue, &ack, 0) == pdTRUE) {
    addPendingAckId(ack.id);
  }
}

void consumePendingAckIds(size_t count) {
  if (count == 0) return;
  if ((int)count >= pendingAckCount) {
    pendingAckCount = 0;
    return;
  }
  int remaining = pendingAckCount - (int)count;
  memmove(&pendingAckIds[0], &pendingAckIds[count], (size_t)remaining * sizeof(pendingAckIds[0]));
  pendingAckCount = remaining;
}

size_t buildSyncRequestBody(
  char* buf,
  size_t bufSize,
  const StatusSnapshot& s,
  size_t maxAcks,
  size_t& acksIncluded,
  const char* activeReminderId,
  const ReminderSyncEvent* remEvents,
  size_t remEventsCount,
  size_t& remEventsIncluded,
  const PendingWaterOp* waterOps,
  size_t waterOpsCount,
  size_t& waterOpsIncluded
) {
  acksIncluded = 0;
  remEventsIncluded = 0;
  waterOpsIncluded = 0;
  if (!buf || bufSize < 64) return 0;

  size_t pos = 0;
  bool overflow = false;
  auto appendFmt = [&](const char* fmt, ...) {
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
  };

  int emoIdx = (s.emotion >= 0 && s.emotion < EMOTION_COUNT) ? (int)s.emotion : (int)NEUTRAL;
  int safeBat = (s.batPct < -1) ? -1 : ((s.batPct > 100) ? 100 : s.batPct);
  int safeWater = (s.waterCount < 0) ? 0 : ((s.waterCount > 100) ? 100 : s.waterCount);
  int safeGoal = (s.waterGoal < 1) ? 1 : ((s.waterGoal > 50) ? 50 : s.waterGoal);
  int safeRssi = (s.wifiRssi > 0) ? 0 : ((s.wifiRssi < -127) ? -127 : s.wifiRssi);

  appendFmt("{\"deviceId\":\"%s\",\"emotion\":\"%s\",\"page\":\"%s\",",
            CHITTI_DEVICE_ID, emotionUpperNames[emoIdx], wirePageName(s.page));
  appendFmt("\"sleeping\":%s,\"nightNow\":%s,\"lonelyMode\":%s,\"charging\":%s,",
            s.sleeping ? "true" : "false",
            s.nightNow ? "true" : "false",
            s.lonelyMode ? "true" : "false",
            s.charging ? "true" : "false");
  appendFmt("\"batPct\":%d,", safeBat);
  if (s.waterBootReconciled || safeWater > 0) {
    appendFmt("\"waterCount\":%d,", safeWater);
  }
  appendFmt("\"waterGoal\":%d,\"weatherOK\":%s,", safeGoal, s.weatherOK ? "true" : "false");

  if (s.weatherOK && isfinite(s.wxTemp)) {
    int safeHum = (s.wxHumidity < 0) ? 0 : ((s.wxHumidity > 100) ? 100 : s.wxHumidity);
    int safeCode = (s.wxCode < 0) ? 0 : ((s.wxCode > 999) ? 999 : s.wxCode);
    appendFmt("\"wxTemp\":%.2f,\"wxHumidity\":%d,\"wxCode\":%d,", s.wxTemp, safeHum, safeCode);
  }

  appendFmt("\"wifiConnected\":%s,", s.wifiConnected ? "true" : "false");
  if (s.wifiConnected) {
    appendFmt("\"wifiRssi\":%d,", safeRssi);
  }

  appendFmt("\"mpuOK\":%s,\"touchActive\":%s,",
            s.mpuOK ? "true" : "false",
            s.touchActive ? "true" : "false");
  if (s.mpuOK && isfinite(s.tilt) && isfinite(s.shakeEnergy)) {
    float safeTilt = fmaxf(-10.0f, fminf(10.0f, s.tilt));
    float safeShake = fmaxf(0.0f, fminf(100.0f, s.shakeEnergy));
    appendFmt("\"tilt\":%.3f,\"shakeEnergy\":%.3f,", safeTilt, safeShake);
  }

  appendFmt("\"todayHasOcc\":%s,\"occasion\":\"", s.todayHasOcc ? "true" : "false");
  jsonAppendEscaped(buf, bufSize, pos, s.occasion, &overflow);
  appendFmt("\",\"activeMsg\":\"");
  jsonAppendEscaped(buf, bufSize, pos, s.activeMsg, &overflow);
  appendFmt("\",\"firmwareVersion\":\"%s\",", s.firmwareVersion[0] ? s.firmwareVersion : FIRMWARE_VERSION);
  appendFmt("\"uptimeSec\":%lu,\"freeHeap\":%lu,\"minFreeHeap\":%lu,",
            (unsigned long)s.uptimeSec, (unsigned long)s.freeHeap, (unsigned long)s.minFreeHeap);
  appendFmt("\"lastInteractionMs\":%lu,\"weatherStackMinFree\":%lu,\"loopStackMinFree\":%lu,",
            (unsigned long)s.lastInteractionMs,
            (unsigned long)s.weatherStackMinFree,
            (unsigned long)s.loopStackMinFree);

  appendFmt("\"acknowledgedIds\":[");
  for (int i = 0; i < pendingAckCount && acksIncluded < maxAcks && !overflow; i++) {
    size_t worstItemBytes = (strlen(pendingAckIds[i]) * 2) + 6; // comma + quotes + closing ]}
    if (pos + worstItemBytes >= bufSize) {
      break;
    }
    if (acksIncluded > 0) appendFmt(",");
    appendFmt("\"");
    jsonAppendEscaped(buf, bufSize, pos, pendingAckIds[i], &overflow);
    appendFmt("\"");
    if (!overflow) acksIncluded++;
  }
  appendFmt("]");

  appendReminderSyncFields(
    buf,
    bufSize,
    pos,
    overflow,
    activeReminderId,
    remEvents,
    remEventsCount,
    MAX_REM_EVENTS_PER_SYNC,
    remEventsIncluded,
    waterOps,
    waterOpsCount,
    MAX_WATER_OPS_PER_SYNC,
    &waterOpsIncluded
  );

  appendFmt("}");
  if (overflow) {
    acksIncluded = 0;
    remEventsIncluded = 0;
    waterOpsIncluded = 0;
    return 0;
  }
  return pos;
}

bool dispatchParsedCommandObject(const char* objStart, const char* objEnd) {
  const char* vEnd = nullptr;
  char cmdId[40] = "";
  char cmdType[24] = "";

  const char* idVal = jsonFindKeyInObject(objStart, objEnd, "id", &vEnd);
  if (!idVal || !jsonExtractString(idVal, vEnd, cmdId, sizeof(cmdId)) || !cmdId[0]) {
    return false;
  }

  // Prevent duplicate execution even if server re-sends a DELIVERED command
  if (wasCmdExecuted(cmdId)) {
    addPendingAckId(cmdId);
    return true;
  }

  const char* typeVal = jsonFindKeyInObject(objStart, objEnd, "type", &vEnd);
  if (!typeVal || !jsonExtractString(typeVal, vEnd, cmdType, sizeof(cmdType))) {
    return false;
  }

  const char* payEnd = nullptr;
  const char* payVal = jsonFindKeyInObject(objStart, objEnd, "payload", &payEnd);
  if (!payVal || jsonSkipWs(payVal, payEnd) >= payEnd || *jsonSkipWs(payVal, payEnd) != '{') {
    payVal = "{}";
    payEnd = payVal + 2;
  } else {
    payVal = jsonSkipWs(payVal, payEnd);
  }

  NetCommand cmd = {};
  strncpy(cmd.cmdId, cmdId, sizeof(cmd.cmdId) - 1);

  if (strcmp(cmdType, "EMOTION") == 0) {
    char emoStr[24] = "";
    const char* ev = jsonFindKeyInObject(payVal, payEnd, "emotion", &vEnd);
    Emotion em;
    if (!ev || !jsonExtractString(ev, vEnd, emoStr, sizeof(emoStr)) || !parseEmotion(emoStr, em)) {
      Serial.printf("[SYNC] Reject invalid EMOTION cmd %s\n", cmdId);
      return false;
    }
    long dur = 3000;
    long prio = PR_MID;
    bool wake = false;
    const char* dv = jsonFindKeyInObject(payVal, payEnd, "durationMs", &vEnd);
    if (dv) jsonExtractLong(dv, vEnd, dur);
    const char* pv = jsonFindKeyInObject(payVal, payEnd, "priority", &vEnd);
    if (pv) jsonExtractLong(pv, vEnd, prio);
    const char* wv = jsonFindKeyInObject(payVal, payEnd, "wakeIfSleeping", &vEnd);
    if (wv) jsonExtractBool(wv, vEnd, wake);
    const char* tv = jsonFindKeyInObject(payVal, payEnd, "text", &vEnd);
    if (tv) jsonExtractString(tv, vEnd, cmd.text, sizeof(cmd.text));

    cmd.type = NET_CMD_EMOTION;
    cmd.emotion = em;
    cmd.durationMs = (dur >= 100 && dur <= 60000) ? (unsigned long)dur : 3000UL;
    cmd.priority = (prio >= PR_LOW && prio <= PR_MAX) ? (int)prio : PR_MID;
    cmd.wakeIfSleeping = wake;
  } else if (strcmp(cmdType, "CUSTOM_TEXT") == 0) {
    const char* tv = jsonFindKeyInObject(payVal, payEnd, "text", &vEnd);
    if (!tv || !jsonExtractString(tv, vEnd, cmd.text, sizeof(cmd.text)) || !cmd.text[0]) {
      Serial.printf("[SYNC] Reject empty CUSTOM_TEXT cmd %s\n", cmdId);
      return false;
    }
    strncpy(cmd.title, "CHITTI", sizeof(cmd.title) - 1);
    const char* ttl = jsonFindKeyInObject(payVal, payEnd, "title", &vEnd);
    if (ttl) jsonExtractString(ttl, vEnd, cmd.title, sizeof(cmd.title));
    long dur = 6000;
    bool wake = true;
    const char* dv = jsonFindKeyInObject(payVal, payEnd, "durationMs", &vEnd);
    if (dv) jsonExtractLong(dv, vEnd, dur);
    const char* wv = jsonFindKeyInObject(payVal, payEnd, "wakeIfSleeping", &vEnd);
    if (wv) jsonExtractBool(wv, vEnd, wake);

    char alStr[12] = "";
    const char* av = jsonFindKeyInObject(payVal, payEnd, "align", &vEnd);
    if (av && jsonExtractString(av, vEnd, alStr, sizeof(alStr))) {
      if (strcmp(alStr, "CENTER") == 0) cmd.textAlign = TXT_ALIGN_CENTER;
      else if (strcmp(alStr, "RIGHT") == 0) cmd.textAlign = TXT_ALIGN_RIGHT;
      else cmd.textAlign = TXT_ALIGN_LEFT;
    }
    char szStr[12] = "";
    const char* sv = jsonFindKeyInObject(payVal, payEnd, "textSize", &vEnd);
    if (!sv) sv = jsonFindKeyInObject(payVal, payEnd, "fontSize", &vEnd);
    if (sv && jsonExtractString(sv, vEnd, szStr, sizeof(szStr))) {
      if (strcmp(szStr, "SMALL") == 0) cmd.textSize = TXT_SIZE_SMALL;
      else if (strcmp(szStr, "LARGE") == 0) cmd.textSize = TXT_SIZE_LARGE;
      else if (strcmp(szStr, "XLARGE") == 0) cmd.textSize = TXT_SIZE_XLARGE;
      else cmd.textSize = TXT_SIZE_MEDIUM;
    } else {
      cmd.textSize = TXT_SIZE_MEDIUM;
    }

    cmd.type = NET_CMD_CUSTOM_TEXT;
    cmd.durationMs = (dur >= 500 && dur <= 60000) ? (unsigned long)dur : 6000UL;
    cmd.wakeIfSleeping = wake;
  } else if (strcmp(cmdType, "WAKE") == 0) {
    cmd.type = NET_CMD_WAKE;
  } else if (strcmp(cmdType, "SLEEP") == 0) {
    cmd.type = NET_CMD_SLEEP;
  } else if (strcmp(cmdType, "LOG_WATER") == 0) {
    bool wake = true;
    const char* wv = jsonFindKeyInObject(payVal, payEnd, "wakeIfSleeping", &vEnd);
    if (wv) jsonExtractBool(wv, vEnd, wake);
    cmd.type = NET_CMD_LOG_WATER;
    cmd.wakeIfSleeping = wake;
  } else if (strcmp(cmdType, "PAGE") == 0) {
    char pgStr[24] = "";
    const char* pgv = jsonFindKeyInObject(payVal, payEnd, "page", &vEnd);
    Page pg;
    if (!pgv || !jsonExtractString(pgv, vEnd, pgStr, sizeof(pgStr)) || !parsePageName(pgStr, pg)) {
      Serial.printf("[SYNC] Reject invalid PAGE cmd %s\n", cmdId);
      return false;
    }
    long dur = 8000;
    bool wake = true;
    const char* dv = jsonFindKeyInObject(payVal, payEnd, "durationMs", &vEnd);
    if (dv) jsonExtractLong(dv, vEnd, dur);
    const char* wv = jsonFindKeyInObject(payVal, payEnd, "wakeIfSleeping", &vEnd);
    if (wv) jsonExtractBool(wv, vEnd, wake);
    if (pg == PAGE_CUSTOM_TEXT) {
      strncpy(cmd.title, "CHITTI", sizeof(cmd.title) - 1);
      const char* ttl = jsonFindKeyInObject(payVal, payEnd, "title", &vEnd);
      if (ttl) jsonExtractString(ttl, vEnd, cmd.title, sizeof(cmd.title));
      const char* tv = jsonFindKeyInObject(payVal, payEnd, "text", &vEnd);
      if (tv) jsonExtractString(tv, vEnd, cmd.text, sizeof(cmd.text));
      if (!cmd.text[0]) return false;

      char alStr[12] = "";
      const char* av = jsonFindKeyInObject(payVal, payEnd, "align", &vEnd);
      if (av && jsonExtractString(av, vEnd, alStr, sizeof(alStr))) {
        if (strcmp(alStr, "CENTER") == 0) cmd.textAlign = TXT_ALIGN_CENTER;
        else if (strcmp(alStr, "RIGHT") == 0) cmd.textAlign = TXT_ALIGN_RIGHT;
        else cmd.textAlign = TXT_ALIGN_LEFT;
      }
      char szStr[12] = "";
      const char* sv = jsonFindKeyInObject(payVal, payEnd, "textSize", &vEnd);
      if (!sv) sv = jsonFindKeyInObject(payVal, payEnd, "fontSize", &vEnd);
      if (sv && jsonExtractString(sv, vEnd, szStr, sizeof(szStr))) {
        if (strcmp(szStr, "SMALL") == 0) cmd.textSize = TXT_SIZE_SMALL;
        else if (strcmp(szStr, "LARGE") == 0) cmd.textSize = TXT_SIZE_LARGE;
        else if (strcmp(szStr, "XLARGE") == 0) cmd.textSize = TXT_SIZE_XLARGE;
        else cmd.textSize = TXT_SIZE_MEDIUM;
      } else {
        cmd.textSize = TXT_SIZE_MEDIUM;
      }
    }
    cmd.type = NET_CMD_PAGE;
    cmd.page = pg;
    cmd.durationMs = (dur >= 500 && dur <= 60000) ? (unsigned long)dur : 8000UL;
    cmd.wakeIfSleeping = wake;
  } else if (strcmp(cmdType, "WEATHER_REFRESH") == 0) {
    cmd.type = NET_CMD_WEATHER_REFRESH;
  } else {
    Serial.printf("[SYNC] Unknown cmd type '%s' ignored (%s)\n", cmdType, cmdId);
    return false;
  }

  if (enqueueNetCommand(cmd)) {
    recordExecutedCmd(cmdId);
    Serial.printf("[SYNC] Queued cmd %s (%s)\n", cmdType, cmdId);
    return true;
  }
  Serial.printf("[SYNC] NetCommand queue full for %s\n", cmdId);
  return false;
}

bool processSyncResponseBody(const char* body, size_t len) {
  const char* end = body + len;
  const char* root = jsonSkipWs(body, end);
  if (root >= end || *root != '{') return false;

  const char* vEnd = nullptr;
  bool okVal = false;
  const char* okField = jsonFindKeyInObject(root, end, "ok", &vEnd);
  if (!okField || !jsonExtractBool(okField, vEnd, okVal) || !okVal) {
    return false;
  }

  long pollMs = 0;
  const char* pollField = jsonFindKeyInObject(root, end, "pollingIntervalMs", &vEnd);
  if (pollField && jsonExtractLong(pollField, vEnd, pollMs)) {
    if (pollMs >= 200 && pollMs <= 10000) {
      backendPollIntervalMs = (unsigned long)pollMs;
    }
  }

  ParsedServerSync parsedSrv = {};
  if (parseSyncReminderResponse(body, len, parsedSrv)) {
    if (reminderSyncMutex && xSemaphoreTake(reminderSyncMutex, pdMS_TO_TICKS(10)) == pdTRUE) {
      remBridge.serverSync = parsedSrv;
      remBridge.hasServerUpdate = true;
      xSemaphoreGive(reminderSyncMutex);
    }
  }

  lastSyncDispatchedCmd = false;
  const char* cmdsEnd = nullptr;
  const char* cmdsVal = jsonFindKeyInObject(root, end, "commands", &cmdsEnd);
  if (cmdsVal) {
    const char* p = jsonSkipWs(cmdsVal, cmdsEnd);
    if (p < cmdsEnd && *p == '[') {
      p++;
      while (p < cmdsEnd) {
        p = jsonSkipWs(p, cmdsEnd);
        if (p >= cmdsEnd || *p == ']') break;
        if (*p == ',') { p++; continue; }
        const char* itemEnd = jsonSkipValue(p, cmdsEnd);
        if (*p == '{') {
          if (dispatchParsedCommandObject(p, itemEnd)) {
            lastSyncDispatchedCmd = true;
          }
        }
        p = itemEnd;
      }
    }
  }

  return true;
}

#if CHITTI_BACKEND_USE_TLS
static WiFiClientSecure backendTlsClient;
static bool backendTlsConfigured = false;
#else
static WiFiClient backendPlainClient;
#endif
static HTTPClient backendHttp;

void resetBackendTransport() {
  backendHttp.setReuse(false);
  backendHttp.end();
#if CHITTI_BACKEND_USE_TLS
  backendTlsClient.stop();
#else
  backendPlainClient.stop();
#endif
}

bool syncWithBackendNow() {
  if (WiFi.status() != WL_CONNECTED) {
    resetBackendTransport();
    return false;
  }

#if CHITTI_BACKEND_USE_TLS
  if (!isSystemTimeValidForTls()) {
    return false;
  }
#endif

  StatusSnapshot snap;
  if (!getStatusSnapshot(snap, pdMS_TO_TICKS(15))) {
    return false;
  }

  drainAckQueue();

  char activeRemIdSnap[48] = "";
  ReminderSyncEvent outRemEvents[MAX_PENDING_REM_EVENTS];
  size_t outRemEventCount = 0;
  PendingWaterOp outWaterOps[MAX_PENDING_WATER_OPS];
  size_t outWaterOpCount = 0;
  if (reminderSyncMutex && xSemaphoreTake(reminderSyncMutex, pdMS_TO_TICKS(10)) == pdTRUE) {
    safeCopyStr(activeRemIdSnap, sizeof(activeRemIdSnap), remBridge.activeReminderId);
    outRemEventCount = remBridge.pendingEventCount;
    if (outRemEventCount > MAX_PENDING_REM_EVENTS) outRemEventCount = MAX_PENDING_REM_EVENTS;
    for (size_t i = 0; i < outRemEventCount; i++) {
      outRemEvents[i] = remBridge.pendingEvents[i];
    }
    outWaterOpCount = remBridge.pendingWaterOpCount;
    if (outWaterOpCount > MAX_PENDING_WATER_OPS) outWaterOpCount = MAX_PENDING_WATER_OPS;
    for (size_t i = 0; i < outWaterOpCount; i++) {
      outWaterOps[i] = remBridge.pendingWaterOps[i];
    }
    xSemaphoreGive(reminderSyncMutex);
  }

  static char reqBuf[2048];
  size_t sentAckCount = 0;
  size_t sentRemEventCount = 0;
  size_t sentWaterOpCount = 0;
  size_t reqLen = buildSyncRequestBody(
    reqBuf,
    sizeof(reqBuf),
    snap,
    MAX_ACK_BATCH,
    sentAckCount,
    activeRemIdSnap,
    outRemEvents,
    outRemEventCount,
    sentRemEventCount,
    outWaterOps,
    outWaterOpCount,
    sentWaterOpCount
  );
  if (reqLen == 0) {
    Serial.println("[SYNC] Aborted sync: request buffer truncation detected");
    return false;
  }
  (void)sentWaterOpCount;

#if CHITTI_BACKEND_USE_TLS
  if (!backendTlsConfigured) {
    backendTlsClient.useBuiltinCACertBundle();
    backendTlsClient.setHandshakeTimeout(8);
    backendTlsClient.setNoDelay(true);
    backendTlsConfigured = true;
  }
  NetworkClient& transport = backendTlsClient;
  const bool useTls = true;
#else
  backendPlainClient.setNoDelay(true);
  NetworkClient& transport = backendPlainClient;
  const bool useTls = false;
#endif

  int code = -1;
  String resp;
  for (int attempt = 0; attempt < 2; attempt++) {
    bool wasConnected = transport.connected();
    if (!backendHttp.begin(transport, CHITTI_BACKEND_HOST, (uint16_t)CHITTI_BACKEND_PORT, "/api/device/sync", useTls)) {
      if (syncFailStreak < 2 || (syncFailStreak % 5) == 0) {
        Serial.println("[SYNC] HTTP begin failed");
      }
      resetBackendTransport();
      return false;
    }

    backendHttp.setReuse(true);
    backendHttp.setConnectTimeout(8000);
    backendHttp.setTimeout(useTls ? 8000 : 3000);
    backendHttp.addHeader("Content-Type", "application/json");
    backendHttp.addHeader("x-device-token", CHITTI_DEVICE_TOKEN);

    code = backendHttp.POST((uint8_t*)reqBuf, reqLen);
    if (code == 200) {
      resp = backendHttp.getString();
      backendHttp.end();
      break;
    }

    if (attempt == 0 && wasConnected && code < 0) {
      resetBackendTransport();
      continue;
    }

    if (syncFailStreak < 2 || (syncFailStreak % 5) == 0) {
#if CHITTI_BACKEND_USE_TLS
      char tlsErr[96] = "";
      backendTlsClient.lastError(tlsErr, sizeof(tlsErr));
      if (code < 0 && tlsErr[0]) {
        Serial.printf("[SYNC] HTTPS error %d (%s)\n", code, tlsErr);
      } else {
        Serial.printf("[SYNC] HTTPS %d from %s:%d\n", code, CHITTI_BACKEND_HOST, (int)CHITTI_BACKEND_PORT);
      }
#else
      Serial.printf("[SYNC] HTTP %d from %s:%d\n", code, CHITTI_BACKEND_HOST, (int)CHITTI_BACKEND_PORT);
#endif
    }
    resetBackendTransport();
    return false;
  }

  if (!processSyncResponseBody(resp.c_str(), resp.length())) {
    Serial.println("[SYNC] Invalid JSON sync response");
    resetBackendTransport();
    return false;
  }

  // Only remove the batch confirmed by server 200 ok:true
  consumePendingAckIds(sentAckCount);
  if (sentRemEventCount > 0 && reminderSyncMutex && xSemaphoreTake(reminderSyncMutex, pdMS_TO_TICKS(10)) == pdTRUE) {
    for (size_t i = 0; i < sentRemEventCount && remBridge.ackedEventCount < MAX_PENDING_REM_EVENTS; i++) {
      remBridge.ackedEvents[remBridge.ackedEventCount++] = outRemEvents[i];
    }
    xSemaphoreGive(reminderSyncMutex);
  }
  return true;
}

void weatherTask(void* arg) {
  (void)arg;
  for (;;) {
    if (wxRequest) {
      wxRequest = false;
      resetBackendTransport(); // Avoid simultaneous TLS sessions on Core 0
      wxBusy = true;
      fetchWeatherNow();
      wxBusy = false;
    }

    unsigned long now = millis();
    if (WiFi.status() == WL_CONNECTED) {
      if (ntpResyncNeeded) {
        ntpResyncNeeded = false;
        configTime(IST_OFFSET, 0, "pool.ntp.org", "time.nist.gov");
        lastNtpSyncAttemptMs = now;
      }

      bool hasPendingAck = (pendingAckCount > 0) ||
                           (ackCmdQueue && uxQueueMessagesWaiting(ackCmdQueue) > 0) ||
                           reminderEventsWaiting ||
                           waterOpsWaiting;
#if CHITTI_BACKEND_USE_TLS
      if (!isSystemTimeValidForTls()) {
        if ((now - lastNtpSyncAttemptMs) >= 30000UL) {
          configTime(IST_OFFSET, 0, "pool.ntp.org", "time.nist.gov");
          lastNtpSyncAttemptMs = now;
        }
        if ((long)(now - nextBackendSyncMs) >= 0) {
          Serial.println("[SYNC] Waiting for NTP sync before HTTPS TLS");
          nextBackendSyncMs = now + 2000UL;
        }
      } else
#endif
      if ((hasPendingAck && syncFailStreak == 0) || (long)(now - nextBackendSyncMs) >= 0) {
        if (syncWithBackendNow()) {
          if (syncFailStreak > 0) {
            Serial.println("[SYNC] Backend reconnected");
          }
          syncFailStreak = 0;
          unsigned long nextDelay = (lastSyncDispatchedCmd || pendingAckCount > 0) ? 70UL : backendPollIntervalMs;
          nextBackendSyncMs = millis() + nextDelay;
        } else {
          if (syncFailStreak < 6) syncFailStreak++;
          unsigned long shift = (syncFailStreak > 3) ? 3 : (unsigned long)syncFailStreak;
          unsigned long backoff = backendPollIntervalMs << shift;
          if (backoff < 1000UL) backoff = 1000UL;
          if (backoff > 15000UL) backoff = 15000UL;
          nextBackendSyncMs = millis() + backoff;
        }
      }
    } else {
      resetBackendTransport();
    }

    vTaskDelay(20 / portTICK_PERIOD_MS);
  }
}

void requestWeather() {
  lastWxTry = millis();
  if (!wxBusy) wxRequest = true;
}

const char* wxText(int c) {
  if (c == 0) return "Clear sky";
  if (c == 1) return "Mainly clear";
  if (c == 2) return "Partly cloudy";
  if (c == 3) return "Overcast";
  if (c == 45 || c == 48) return "Foggy";
  if (c >= 51 && c <= 57) return "Drizzle";
  if (c >= 61 && c <= 67) return "Rain";
  if (c >= 71 && c <= 77) return "Snow";
  if (c >= 80 && c <= 82) return "Showers";
  if (c == 85 || c == 86) return "Snow showers";
  if (c >= 95 && c <= 99) return "Thunderstorm";
  return "Cloudy";
}

bool isSnowCode(int c) {
  return (c >= 71 && c <= 77) || c == 85 || c == 86;
}

bool isRainCode(int c) {
  return (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || (c >= 95 && c <= 99);
}

bool isWinterCold() {
  return (curMonth == 11 || curMonth <= 1) && wxTemp <= 22;
}

void updateBaseMood() {
  baseEmo = nightNow ? SLEEPY : NEUTRAL;
}

void updateFxMode() {
#if WEATHER_FX
  FxMode m = FX_NONE;
  if (fxForce > 0) {
    m = (FxMode)fxForce;
  } else if (!weatherOK) {
    m = nightNow ? FX_STARS : FX_NONE;
  } else {
    int c = wxCode;
    if (isSnowCode(c) || isWinterCold()) m = FX_SNOW;
    else if (isRainCode(c)) m = FX_RAIN;
    else if (c <= 1) m = nightNow ? FX_STARS : FX_SUN;
    else if (c == 2 || c == 3 || c == 45 || c == 48) m = FX_CLOUD;
  }
  if (m != fxMode) {
    fxMode = m;
    clearFx();
  }
#else
  fxMode = FX_NONE;
#endif
}

// Weather ku etha mood (idle quirk la sila neram mattum)
void weatherFlash() {
  if (!weatherOK) { trigger(CURIOUS, 1800, PR_LOW); return; }
  int c = wxCode;
  float t = wxTemp;
  if (isSnowCode(c) || isWinterCold()) react(EXCITED, 2200, PR_LOW, "Brrr, so cold!", 2200);
  else if (isRainCode(c)) react(SAD, 2600, PR_LOW, "It's raining...", 2400);
  else if (t >= 36) react(SLEEPY, 2600, PR_LOW, "So hot today...", 2400);
  else if (c <= 1 && !nightNow) react(HAPPY, 2200, PR_LOW, "Nice sunny day!", 2200);
  else trigger(CURIOUS, 1800, PR_LOW);
}

// =====================================================
// PAGES: clock, weather, today, water
// =====================================================
void drawSun(int cx, int cy) {
  u8g2.drawDisc(cx, cy, 7);
  for (int i = 0; i < 8; i++) {
    float a = i * PI / 4;
    u8g2.drawLine(cx + cos(a) * 10, cy + sin(a) * 10, cx + cos(a) * 14, cy + sin(a) * 14);
  }
}

void drawCloud(int cx, int cy) {
  u8g2.drawDisc(cx - 8, cy + 3, 6);
  u8g2.drawDisc(cx, cy - 3, 8);
  u8g2.drawDisc(cx + 9, cy + 3, 6);
  u8g2.drawBox(cx - 8, cy + 3, 18, 6);
}

void drawPartlyCloudy(int cx, int cy) {
  u8g2.drawDisc(cx - 9, cy - 7, 5);
  u8g2.drawLine(cx - 9, cy - 15, cx - 9, cy - 13);
  u8g2.drawLine(cx - 17, cy - 7, cx - 15, cy - 7);
  u8g2.drawLine(cx - 15, cy - 13, cx - 13, cy - 11);
  u8g2.drawLine(cx - 3, cy - 13, cx - 5, cy - 11);
  drawCloud(cx + 2, cy + 2);
}

void drawFog(int cx, int cy) {
  u8g2.drawHLine(cx - 11, cy - 6, 22);
  u8g2.drawHLine(cx - 13, cy - 2, 26);
  u8g2.drawHLine(cx - 10, cy + 2, 20);
  u8g2.drawHLine(cx - 12, cy + 6, 24);
}

void drawWeatherIcon(int cx, int cy, int code) {
  if (code == 0) {
    drawSun(cx, cy);
  } else if (code == 1 || code == 2) {
    drawPartlyCloudy(cx, cy);
  } else if (code == 45 || code == 48) {
    drawFog(cx, cy);
  } else if (code >= 51 && code <= 57) {
    drawCloud(cx, cy - 4);
    u8g2.drawDisc(cx - 6, cy + 10, 1);
    u8g2.drawDisc(cx, cy + 12, 1);
    u8g2.drawDisc(cx + 6, cy + 10, 1);
  } else if (isSnowCode(code)) {
    drawCloud(cx, cy - 4);
    u8g2.drawLine(cx - 7, cy + 9, cx - 5, cy + 11);
    u8g2.drawLine(cx - 5, cy + 9, cx - 7, cy + 11);
    u8g2.drawLine(cx + 5, cy + 9, cx + 7, cy + 11);
    u8g2.drawLine(cx + 7, cy + 9, cx + 5, cy + 11);
  } else if (code >= 95 && code <= 99) {
    drawCloud(cx, cy - 4);
    u8g2.drawLine(cx + 1, cy + 6, cx - 3, cy + 11);
    u8g2.drawLine(cx - 3, cy + 11, cx + 2, cy + 11);
    u8g2.drawLine(cx + 2, cy + 11, cx - 2, cy + 16);
  } else if (isRainCode(code)) {
    drawCloud(cx, cy - 4);
    u8g2.drawLine(cx - 6, cy + 8, cx - 8, cy + 13);
    u8g2.drawLine(cx, cy + 8, cx - 2, cy + 13);
    u8g2.drawLine(cx + 6, cy + 8, cx + 4, cy + 13);
  } else {
    drawCloud(cx, cy);
  }
}

void drawClockPage() {
  struct tm t;
  u8g2.clearBuffer();
  if (!getLocalTime(&t, 10) || t.tm_year < 124) {
    u8g2.setFont(u8g2_font_helvB10_tr);
    u8g2.drawStr(14, 36, WiFi.status() == WL_CONNECTED ? "Syncing time..." : "No WiFi");
    u8g2.sendBuffer();
    return;
  }

  int h12 = t.tm_hour % 12;
  if (h12 == 0) h12 = 12;                                   // 0 -> 12 AM, 12 -> 12 PM
  const char* ampm = (t.tm_hour >= 12) ? "PM" : "AM";       // 0-11 AM, 12-23 PM

  char tbuf[8];
  snprintf(tbuf, sizeof(tbuf), "%d:%02d", h12, t.tm_min);
  u8g2.setFont(u8g2_font_logisoso24_tn);
  int tw = u8g2.getStrWidth(tbuf);
  int tx = (128 - tw) / 2 - 8;
  u8g2.drawStr(tx, 30, tbuf);
  u8g2.setFont(u8g2_font_helvB10_tr);
  u8g2.drawStr(tx + tw + 4, 30, ampm);

  u8g2.drawHLine(6, 37, 116);

  char dbuf[12];
  unsigned dayNum = (t.tm_mday >= 1 && t.tm_mday <= 31) ? (unsigned)t.tm_mday : 1U;
  unsigned monNum = (t.tm_mon >= 0 && t.tm_mon <= 11) ? (unsigned)(t.tm_mon + 1) : 1U;
  snprintf(dbuf, sizeof(dbuf), "%u/%u", dayNum, monNum);
  u8g2.setFont(u8g2_font_helvB10_tr);
  int dw = u8g2.getStrWidth(dbuf);
  u8g2.drawStr((44 - dw) / 2, 57, dbuf);

  u8g2.drawVLine(46, 43, 18);

  const char* dn = dayNames[t.tm_wday];
  u8g2.setFont(u8g2_font_helvB10_tr);
  int nw = u8g2.getStrWidth(dn);
  if (nw > 76) {
    u8g2.setFont(u8g2_font_helvB08_tr);
    nw = u8g2.getStrWidth(dn);
  }
  u8g2.drawStr(48 + (80 - nw) / 2, 57, dn);

  u8g2.sendBuffer();
}

void drawWeatherPage() {
  u8g2.clearBuffer();
  if (!weatherOK) {
    u8g2.setFont(u8g2_font_helvB10_tr);
    u8g2.drawStr(10, 36, WiFi.status() == WL_CONNECTED ? "Weather loading" : "No WiFi");
    u8g2.sendBuffer();
    return;
  }

  drawWeatherIcon(22, 20, wxCode);

  char buf[8];
  snprintf(buf, sizeof(buf), "%d", (int)round(wxTemp));
  u8g2.setFont(u8g2_font_logisoso24_tn);
  int w = u8g2.getStrWidth(buf);
  u8g2.drawStr(52, 32, buf);
  u8g2.drawCircle(52 + w + 5, 10, 2);
  u8g2.setFont(u8g2_font_helvB10_tr);
  u8g2.drawStr(52 + w + 10, 32, "C");

  u8g2.drawHLine(6, 40, 116);

  const char* txt = wxText(wxCode);
  u8g2.setFont(u8g2_font_helvB10_tr);
  int tw = u8g2.getStrWidth(txt);
  u8g2.drawStr((128 - tw) / 2, 54, txt);

  char hbuf[20];
  snprintf(hbuf, sizeof(hbuf), "Humidity %d%%", (int)wxHumidity);
  u8g2.setFont(u8g2_font_6x10_tr);
  int hw = u8g2.getStrWidth(hbuf);
  u8g2.drawStr((128 - hw) / 2, 63, hbuf);

  u8g2.sendBuffer();
}

void splitLines(const char* s, char* l1, char* l2) {
  size_t n = strlen(s);
  l2[0] = 0;
  if (n <= 20) {
    strncpy(l1, s, 23);
    l1[23] = 0;
    return;
  }
  int cut = 20;
  while (cut > 0 && s[cut] != ' ') cut--;
  if (cut == 0) cut = 20;
  strncpy(l1, s, cut);
  l1[cut] = 0;
  const char* rest = s + cut;
  if (*rest == ' ') rest++;
  strncpy(l2, rest, 23);
  l2[23] = 0;
}

void drawTodayPage() {
  struct tm t;
  u8g2.clearBuffer();
  if (!getLocalTime(&t, 10) || t.tm_year < 124) {
    u8g2.setFont(u8g2_font_helvB10_tr);
    u8g2.drawStr(14, 36, WiFi.status() == WL_CONNECTED ? "Syncing time..." : "No WiFi");
    u8g2.sendBuffer();
    return;
  }

  u8g2.setFont(u8g2_font_helvB10_tr);
  const char* dn = dayNames[t.tm_wday];
  int w = u8g2.getStrWidth(dn);
  u8g2.drawStr((128 - w) / 2, 13, dn);

  char buf[24];
  snprintf(buf, sizeof(buf), "%d %s %d", t.tm_mday, monthNames[t.tm_mon], t.tm_year + 1900);
  u8g2.setFont(u8g2_font_6x10_tr);
  w = u8g2.getStrWidth(buf);
  u8g2.drawStr((128 - w) / 2, 27, buf);

  u8g2.drawHLine(6, 33, 116);

  const char* occ = todaysOccasion(t);
  if (!occ) occ = "No special day";
  char l1[24], l2[24];
  splitLines(occ, l1, l2);
  w = u8g2.getStrWidth(l1);
  if (l2[0]) {
    u8g2.drawStr((128 - w) / 2, 47, l1);
    w = u8g2.getStrWidth(l2);
    u8g2.drawStr((128 - w) / 2, 60, l2);
  } else {
    u8g2.drawStr((128 - w) / 2, 53, l1);
  }
  u8g2.sendBuffer();
}

static int chittiMeasureU8g2Bridge(const char* s, void* ctx) {
  U8G2* d = static_cast<U8G2*>(ctx);
  return d ? d->getStrWidth(s) : (int)(strlen(s) * 6);
}

void showCustomTextPage(
  const char* title,
  const char* body,
  unsigned long ms,
  TextAlignMode align = TXT_ALIGN_LEFT,
  TextSizeMode textSize = TXT_SIZE_MEDIUM
) {
  if (title && title[0]) {
    strncpy(customTitle, title, sizeof(customTitle) - 1);
    customTitle[sizeof(customTitle) - 1] = 0;
  } else {
    customTitle[0] = 0;
  }
  if (body) {
    strncpy(customBody, body, sizeof(customBody) - 1);
    customBody[sizeof(customBody) - 1] = 0;
  } else {
    customBody[0] = 0;
  }
  customTextAlign = align;
  customTextSize = textSize;
  openPage(PAGE_CUSTOM_TEXT, (ms > 0) ? ms : 6000UL);
}

void drawCustomTextPage() {
  u8g2.clearBuffer();
  u8g2.setDrawColor(1);

  bool hasTitle = (customTitle[0] != 0);
  if (hasTitle) {
    u8g2.setFont(u8g2_font_helvB08_tr);
    int tw = u8g2.getStrWidth(customTitle);
    int tx = (tw < 128) ? (128 - tw) / 2 : 2;
    u8g2.drawStr(tx, 10, customTitle);
    u8g2.drawHLine(6, 13, 116);
  }

  int lineHeight = 11;
  int maxChars = 20;
  int maxLines = hasTitle ? 4 : 5;
  int startY = hasTitle ? 25 : 13;

  switch (customTextSize) {
    case TXT_SIZE_SMALL:
      u8g2.setFont(u8g2_font_5x7_tr);
      lineHeight = 9;
      maxChars = 24;
      maxLines = hasTitle ? 5 : 6;
      startY = hasTitle ? 23 : 10;
      break;
    case TXT_SIZE_LARGE:
      u8g2.setFont(u8g2_font_helvB10_tr);
      lineHeight = 14;
      maxChars = 16;
      maxLines = hasTitle ? 3 : 4;
      startY = hasTitle ? 27 : 15;
      break;
    case TXT_SIZE_XLARGE:
      u8g2.setFont(u8g2_font_helvB14_tr);
      lineHeight = 19;
      maxChars = 12;
      maxLines = hasTitle ? 2 : 3;
      startY = hasTitle ? 33 : 20;
      break;
    case TXT_SIZE_MEDIUM:
    default:
      u8g2.setFont(u8g2_font_6x10_tr);
      lineHeight = 11;
      maxChars = 20;
      maxLines = hasTitle ? 4 : 5;
      startY = hasTitle ? 25 : 13;
      break;
  }

  char lines[6][28] = {};
  bool truncated = false;
  int count = wrapReminderLines(
    customBody,
    maxChars,
    120,
    chittiMeasureU8g2Bridge,
    &u8g2,
    lines,
    maxLines,
    truncated
  );

  // Vertically center fewer lines inside the body area nicely when using Center or Large/XLarge
  int availTop = hasTitle ? 16 : 2;
  int availH = 64 - availTop;
  int y = startY;
  if (count > 0 && (customTextAlign == TXT_ALIGN_CENTER || customTextSize == TXT_SIZE_LARGE || customTextSize == TXT_SIZE_XLARGE)) {
    int totalH = count * lineHeight;
    if (totalH < availH) {
      int topOffset = availTop + (availH - totalH) / 2;
      y = topOffset + lineHeight - 2;
    }
  }

  for (int i = 0; i < count; i++) {
    char* line = lines[i];
    if (i == count - 1 && truncated) {
      int dotsW = u8g2.getStrWidth("...");
      size_t len = strlen(line);
      while (len > 0 && ((u8g2.getStrWidth(line) + dotsW > 120) || (len + 3 >= sizeof(lines[0])))) {
        line[--len] = '\0';
      }
      while (len > 0 && line[len - 1] == ' ') {
        line[--len] = '\0';
      }
      if (len + 3 < sizeof(lines[0])) {
        strcpy(line + len, "...");
      }
    }
    int lw = u8g2.getStrWidth(line);
    int x = 4;
    if (customTextAlign == TXT_ALIGN_CENTER) {
      x = (lw < 128) ? ((128 - lw) / 2) : 2;
    } else if (customTextAlign == TXT_ALIGN_RIGHT) {
      x = (lw < 124) ? (124 - lw) : 2;
    }
    if (x < 2) x = 2;
    u8g2.drawStr(x, y, line);
    y += lineHeight;
  }
  u8g2.sendBuffer();
}

// ---------- water reminder animation (robot thanni kudikkum) ----------
float easeOut(float x) {
  if (x < 0) x = 0;
  if (x > 1) x = 1;
  return 1.0f - (1.0f - x) * (1.0f - x);
}

void rotPt(float lx, float ly, float ang, float px, float py, int& ox, int& oy) {
  float c = cosf(ang), s = sinf(ang);
  ox = (int)lroundf(px + lx * c - ly * s);
  oy = (int)lroundf(py + lx * s + ly * c);
}

void lineLocal(float x0, float y0, float x1, float y1, float ang, float px, float py) {
  int a, b, c, d;
  rotPt(x0, y0, ang, px, py, a, b);
  rotPt(x1, y1, ang, px, py, c, d);
  u8g2.drawLine(a, b, c, d);
}

void quadLocal(float x0, float y0, float x1, float y1, float x2, float y2, float x3, float y3,
               float ang, float px, float py) {
  int a, b, c, d, e, f, g, h;
  rotPt(x0, y0, ang, px, py, a, b);
  rotPt(x1, y1, ang, px, py, c, d);
  rotPt(x2, y2, ang, px, py, e, f);
  rotPt(x3, y3, ang, px, py, g, h);
  u8g2.drawTriangle(a, b, c, d, e, f);
  u8g2.drawTriangle(a, b, e, f, g, h);
}

void drawBottle(float px, float py, float ang, float level) {
  lineLocal(-6, -11, 6, -11, ang, px, py);
  lineLocal(6, -11, 6, 11, ang, px, py);
  lineLocal(6, 11, -6, 11, ang, px, py);
  lineLocal(-6, 11, -6, -11, ang, px, py);
  lineLocal(-3, -14, -3, -11, ang, px, py);
  lineLocal(3, -14, 3, -11, ang, px, py);
  quadLocal(-4, -18, 4, -18, 4, -14, -4, -14, ang, px, py);          // cap
  if (level > 0.03f) {
    float top = 9.0f - level * 18.0f;
    quadLocal(-4, top, 4, top, 4, 9, -4, 9, ang, px, py);            // water
  }
}

void drawWaterPage(unsigned long now) {
  drawWaterDropletAnimationFrame(u8g2, now, waterStart, "Drink water!");
}

void drawGlass(int x, int y, bool filled) {
  u8g2.drawLine(x, y, x + 2, y + 13);
  u8g2.drawLine(x + 2, y + 13, x + 7, y + 13);
  u8g2.drawLine(x + 7, y + 13, x + 9, y);
  u8g2.drawLine(x, y, x + 9, y);
  if (filled) u8g2.drawBox(x + 2, y + 5, 6, 8);
}

void drawWaterLogPage() {
  int curWater = reminderManager.waterCount();
  int curGoal = reminderManager.waterGoal();
  int iconsToDraw = (curGoal <= 8) ? curGoal : 8;

  u8g2.clearBuffer();
  u8g2.setDrawColor(1);
  u8g2.setFont(u8g2_font_helvB10_tr);
  const char* title = "Water today";
  u8g2.drawStr((128 - u8g2.getStrWidth(title)) / 2, 13, title);
  int startX = (128 - (iconsToDraw * 15 - 5)) / 2;
  if (startX < 4) startX = 4;
  for (int i = 0; i < iconsToDraw; i++) {
    int filledThreshold = (curGoal <= 8) ? curWater : ((curWater * 8) / curGoal);
    drawGlass(startX + i * 15, 22, i < filledThreshold);
  }
  char b[24];
  snprintf(b, sizeof(b), "%d / %d glasses", curWater, curGoal);
  u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.drawStr((128 - u8g2.getStrWidth(b)) / 2, 54, b);
  if (curWater >= curGoal) {
    const char* g = "Goal done!";
    u8g2.drawStr((128 - u8g2.getStrWidth(g)) / 2, 63, g);
  }
  u8g2.sendBuffer();
}

// =====================================================
// BATTERY + CHARGING
// =====================================================
#if USE_BATT_ADC
int voltsToPct(float v) {
  static const float tv[] = {3.30, 3.50, 3.60, 3.70, 3.80, 3.90, 4.00, 4.10, 4.20};
  static const int tp[] = {0, 4, 12, 28, 45, 62, 78, 90, 100};
  if (v <= tv[0]) return 0;
  if (v >= tv[8]) return 100;
  for (int i = 1; i < 9; i++) {
    if (v <= tv[i]) {
      float f = (v - tv[i - 1]) / (tv[i] - tv[i - 1]);
      return (int)(tp[i - 1] + f * (tp[i] - tp[i - 1]));
    }
  }
  return 100;
}
#endif

void setCharging(bool c) {
  if (c == charging) return;
  unsigned long now = millis();
  charging = c;
  fullAnnounced = false;
  if (c) {
    chargeStart = now;
    if (!sleeping) {
      lastInteraction = now;
      react(EXCITED, 3000, PR_MID, "Yummy power!", 3000);
    }
  } else {
    chargeHyper = false;
    if (!sleeping) react(HAPPY, 2000, PR_MID, "Thanks!", 2000);
  }
  Serial.println(c ? "Charging started" : "Charging stopped");
}

void updateBattery(unsigned long now) {
#if USE_BATT_ADC
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) sum += analogReadMilliVolts(BAT_ADC_PIN);
  float v = (sum / 16.0f) * 2.0f / 1000.0f;       // 100k + 100k divider
  batPct = voltsToPct(v);
#endif
#if USE_CHRG_PIN
  if (!chargeDemo) setCharging(digitalRead(CHRG_PIN) == LOW);    // TP4056: LOW = charging
#endif
  if (chargeDemo) {
    setCharging(true);
    if (now >= nextBat) {
      batPct++;
      if (batPct > 100) batPct = 20;
      nextBat = now + 300;
    }
  } else {
#if !USE_CHRG_PIN
    setCharging(false);
#endif
  }

  chargeHyper = charging && (now - chargeStart < 60000UL) && batPct < 100;

  if (charging && batPct >= 100 && !fullAnnounced && !sleeping) {
    fullAnnounced = true;
    react(LOVE, 3500, PR_MID, "I am full!", 3000);
  }

#if USE_BATT_ADC
  if (!charging && batPct >= 0 && batPct <= 15 && now - lastLowMsg > 180000UL && !sleeping) {
    lastLowMsg = now;
    if (batPct <= 5) react(SAD, 4000, PR_MID, "Battery very low!", 3500);
    else react(SAD, 4000, PR_MID, "Charge me...", 3500);
  }
#endif
}

// =====================================================
// BEHAVIOURS: sleep, wake, night, angry, water, quirks
// =====================================================
void setBright(bool full) {
  u8g2.setContrast(full ? 255 : 12);
}

void goToSleep() {
  const ReminderItem* activeRem = reminderManager.getDisplayed();
  if (activeRem && activeRem->id[0]) {
    safeCopyStr(sleepSuppressedRemId, sizeof(sleepSuppressedRemId), activeRem->id);
  }
  page = PAGE_FACE;
  blinkStep = -1;
  sleeping = true;
  sleptAtNight = nightNow;
  refAx = ax; refAy = ay; refAz = az;
  clearParticles();
  msgEnd = 0;
  msg2At = 0;
  lonelyMode = false;
  forceSleepAt = 0;
  updateStatusSnapshot(millis());
  FaceP sl = targetFace(SLEEPY);
  for (int l = 0; l <= 19; l += 3) {
    updateFace(sl, 70);
    drawEyes(SLEEPY, l);
    delay(70);
  }
  setBright(false);                       // thookkathula screen dim (battery + OLED life)
  nextSpawn = millis() + 600;
  updateStatusSnapshot(millis());
  Serial.println("Sleeping...");
}

// Pagal la thaanaave lesaa ezhundhu (water reminder ku)
void wakeSoft() {
  unsigned long now = millis();
  sleeping = false;
  setBright(true);
  clearParticles();
  page = PAGE_FACE;
  lastInteraction = now;
  nextBlink = now + 3500;
  updateStatusSnapshot(now);
  Serial.println("Soft wake");
}

// Pagal thookkam la yaaro ezhuppinaa
void wakeUp() {
  unsigned long now = millis();
  sleeping = false;
  setBright(true);
  clearParticles();
  page = PAGE_FACE;
  bool grumpy = (now - lastWakeTime < 45000UL);
  lastWakeTime = now;
  lastInteraction = now;
  if (grumpy) {
    trigger(SURPRISED, 500, PR_HIGH);
    enqueue(ANGRY, 1500);
    enqueue(SLEEPY, 2000);
    showMsg("Don't wake me!", 2400);
  } else {
    trigger(SURPRISED, 700, PR_HIGH);
    enqueue(SLEEPY, 1800);
    enqueue(HAPPY, 1200);
    showMsg("Oh! Hi...", 2200);
  }
  nextBlink = now + 3500;
  updateStatusSnapshot(now);
  Serial.println(grumpy ? "Woke up (grumpy)" : "Woke up");
}

// Kaalaila thaanaave mella kannu thirandhu "Good morning"
void naturalWake(const struct tm& t) {
  unsigned long now = millis();
  sleeping = false;
  sleptAtNight = false;
  setBright(true);
  clearParticles();
  page = PAGE_FACE;
  lastInteraction = now;
  updateStatusSnapshot(now);
  FaceP sl = targetFace(SLEEPY);
  for (int l = 19; l >= 0; l -= 2) {
    updateFace(sl, 60);
    drawEyes(SLEEPY, l);
    delay(60);
  }
  trigger(SLEEPY, 1200, PR_HIGH);
  enqueue(HAPPY, 2800);
  showMsg("Good morning!", 3500);
  lastBlock = 0;
  int key = t.tm_yday * 4 + 0;
  if (todaysOccasion(t) && lastOccKey != key) {
    lastOccKey = key;
    todayPageAt = now + 4200;
  }
  updateStatusSnapshot(millis());
  Serial.println("Natural wake up");
}

// Raathiri (11 PM - 6 AM) thoongumbodhu / ezhundha udane thirumba thondharavu.
// 1st = "Nee thoongalaya?"  2nd = "Ippo thaan sonnen!"  3rd+ = kovam, appuram thookkam
bool nightPoke(unsigned long now, bool wasSleeping) {
#if NIGHT_GRUMPY
  if (!nightNow) return false;
  if (!wasSleeping && now >= grumpUntil) return false;

  if (now - lastStrike > 300000UL) nightStrikes = 0;
  nightStrikes++;
  lastStrike = now;
  grumpUntil = now + 60000UL;

  sleeping = false;
  setBright(true);
  clearParticles();
  page = PAGE_FACE;
  lonelyMode = false;
  lastInteraction = now;
  lastWakeTime = now;
  nextBlink = now + 3500;

  if (nightStrikes == 1) {
    trigger(SURPRISED, 500, PR_HIGH);
    enqueue(SLEEPY, 2600);
    showMsg("Nee thoongalaya?", 2200);
    queueMsg("Po, poi thoongu!", 2300, 2200);
    forceSleepAt = now + 9000UL;
  } else if (nightStrikes == 2) {
    trigger(ANGRY, 1200, PR_HIGH);
    enqueue(SLEEPY, 2200);
    showMsg("Ippo thaan sonnen!", 1800);
    queueMsg("Thoongu po da!", 1900, 2200);
    forceSleepAt = now + 8000UL;
  } else {
    trigger(ANGRY, 3000, PR_HIGH);
    showMsg("Podaa! Thoongu!", 3000);
    forceSleepAt = now + 6500UL;
  }
  Serial.print("Night poke #");
  Serial.println(nightStrikes);
  return true;
#else
  (void)now; (void)wasSleeping;
  return false;
#endif
}

void startAngry() {
  unsigned long now = millis();
  tapSeq = 0;
  pokes = 0;
  angryStart = now;
  react(ANGRY, 4500, PR_HIGH, "Hey! Stop it!", 3500);
}

void startWater() {
  unsigned long now = millis();
  waterStart = now;
  openPage(PAGE_WATER, 5600);
  afterPage = PAGE_WATER;
  afterEmo = HAPPY;
  strncpy(afterMsg, "Aahh! Refreshed!", 23);
  afterMsg[23] = 0;
  Serial.println("Water reminder");
}

void logWaterWithOpId(const char* customOpId) {
  reminderManager.logWaterOfflineSafe(1, customOpId, currentEpochSec());
  waterCount = reminderManager.waterCount();
  int goal = reminderManager.waterGoal();
  reminderManager.flushDirtyToNvs();
  publishReminderSyncBridge();
  if (page != PAGE_REMINDER) {
    openPage(PAGE_WATERLOG, 3400);
    afterPage = PAGE_WATERLOG;
    if (waterCount == goal) {
      afterEmo = LOVE;
      strncpy(afterMsg, "Goal done! Great!", 23);
    } else if (waterCount > goal) {
      afterEmo = HAPPY;
      strncpy(afterMsg, "Hydrated hero!", 23);
    } else {
      afterEmo = HAPPY;
      strncpy(afterMsg, "Nice! Keep going!", 23);
    }
    afterMsg[23] = 0;
  }
}

void logWater() {
  logWaterWithOpId(nullptr);
}

void idleQuirk(unsigned long now) {
  int r = random(0, 7);
  if (nightNow && random(3) == 0) r = 3;
  switch (r) {
    case 0: trigger(CURIOUS, 1800, PR_LOW); break;
    case 1:
      lookHoldX = random(2) ? -9 : 9;
      lookHoldUntil = now + 1400;
      break;
    case 2: trigger(HAPPY, 1800, PR_LOW); break;
    case 3: trigger(SLEEPY, 2000, PR_LOW); break;       // kottavi
    case 4: doubleBlink = true; nextBlink = now; break;
    case 5: trigger(CONFUSED, 1500, PR_LOW); break;
    default: weatherFlash(); break;
  }
}

// =====================================================
// MPU6050
// =====================================================
void mpuWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

bool readMPU() {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((uint8_t)MPU_ADDR, (uint8_t)6) != 6) return false;
  int16_t x = (Wire.read() << 8) | Wire.read();
  int16_t y = (Wire.read() << 8) | Wire.read();
  int16_t z = (Wire.read() << 8) | Wire.read();
  ax = x / 8192.0;
  ay = y / 8192.0;
  az = z / 8192.0;
  return true;
}

void updateMotion(unsigned long now) {
  if (!mpuOK) return;
  if (!readMPU()) return;

  unsigned long dt = now - lastMpu;
  lastMpu = now;
  if (dt == 0) dt = 1;
  if (dt > 200) dt = 200;

  // Shake energy: seekiram asaiyum bodhu athigam, nindraa kuraiyum
  float jerk = fabsf(ax - prevAx) + fabsf(ay - prevAy) + fabsf(az - prevAz);
  prevAx = ax; prevAy = ay; prevAz = az;
  shakeEnergy = shakeEnergy * expf(-(float)dt / 90.0f) + jerk;

  // ---- strong shake: thodarndhu 2 sec -> dizzy, 5 sec -> angry ----
  if (shakeEnergy > SHAKE_STRONG) {
    lastStrongT = now;
    if (!shaking) {
      shaking = true;
      shakeStartT = now;
      angryShakeDone = false;
    }
  } else if (shaking && now - lastStrongT > 350) {
    shaking = false;
  }

  if (shaking) {
    lastInteraction = now;
    unsigned long dur = now - shakeStartT;
    if (dur >= 2000) {
      if (sleeping) {
        if (!nightPoke(now, true)) wakeUp();
      }
      if (dur >= 5000) {
        if (!angryShakeDone) {
          angryShakeDone = true;
          dizzyWatch = false;
          react(ANGRY, 2500, PR_HIGH, "Why shake me?", 2500);
        } else if (overrideEmo == ANGRY && now < overrideEnd && overrideEnd < now + 1200) {
          overrideEnd = now + 1200;
        }
      } else {
        if (overrideEmo == DIZZY && now < overrideEnd) {
          overrideEnd = now + 1200;                 // kulukkitte irundha dizzy neelum
        } else if (react(DIZZY, 1500, PR_HIGH, "Whoa!", 1500)) {
          dizzyWatch = true;
        }
      }
    }
    joltCount = 0;
  } else if (shakeEnergy > SHAKE_LIGHT && !sleeping) {
    // lesaa aattunaa oru jolt (2 sample thodarndhu irundha mattum, noise ku alla)
    joltCount++;
    if (joltCount >= 2 && now - lastJoltT > 4000 && !overrideActive(now)) {
      lastJoltT = now;
      trigger(SURPRISED, 450, PR_LOW);
    }
  } else {
    joltCount = 0;
  }

  // ---- thookkittu pona (gravity maarudhu, 0.5 sec nindraa) -> activity ----
  float dRef = fabsf(ax - refAx) + fabsf(ay - refAy) + fabsf(az - refAz);
  if (dRef > 0.4f) {
    if (liftSince == 0) liftSince = now;
  } else {
    liftSince = 0;
  }
  if (liftSince != 0 && now - liftSince >= 500 && !shaking) {
    liftSince = 0;
    refAx = ax; refAy = ay; refAz = az;
    lastInteraction = now;
    if (sleeping) {
      if (!nightPoke(now, true)) wakeUp();
    } else {
      nightPoke(now, false);
    }
  }

  // ---- tilt ----
  float flat = sqrtf(ax * ax + ay * ay);
  float target = 0;
  if (flat > 0.4) {
    float ang = atan2f(ax, ay) * TILT_SIGN;
    if (fabsf(ang) > 0.14) {
      if (ang > MAX_TILT) ang = MAX_TILT;
      if (ang < -MAX_TILT) ang = -MAX_TILT;
      target = ang;
    }
  }
  tiltTarget = target;
}

// =====================================================
// TOUCH
// =====================================================
bool readTouch(unsigned long now) {
  bool r = digitalRead(TOUCH_PIN);
  if (r != touchRaw) {
    touchRaw = r;
    touchRawAt = now;
  }
  if (now - touchRawAt >= 25) touchStable = touchRaw;     // 25 ms debounce (noise filter)
  return touchStable;
}

void publishReminderSyncBridge() {
  if (!reminderSyncMutex) return;
  if (xSemaphoreTake(reminderSyncMutex, pdMS_TO_TICKS(5)) == pdTRUE) {
    safeCopyStr(remBridge.activeReminderId, sizeof(remBridge.activeReminderId), reminderManager.activeServerReminderId());
    remBridge.pendingEventCount = reminderManager.pendingEventCount();
    for (size_t i = 0; i < remBridge.pendingEventCount && i < MAX_PENDING_REM_EVENTS; i++) {
      remBridge.pendingEvents[i] = reminderManager.pendingEvents()[i];
    }
    remBridge.pendingWaterOpCount = reminderManager.pendingWaterOpCount();
    for (size_t i = 0; i < remBridge.pendingWaterOpCount && i < MAX_PENDING_WATER_OPS; i++) {
      remBridge.pendingWaterOps[i] = reminderManager.pendingWaterOps()[i];
    }
    remBridge.waterInitializedToday = reminderManager.isWaterInitializedToday();
    remBridge.waterBootReconciled = reminderManager.isWaterBootReconciled();
    reminderEventsWaiting = (remBridge.pendingEventCount > 0);
    waterOpsWaiting = (remBridge.pendingWaterOpCount > 0);
    xSemaphoreGive(reminderSyncMutex);
  }
}

void processReminderEngine(unsigned long now) {
  ParsedServerSync srvUpdate = {};
  bool hasSrv = false;
  ReminderSyncEvent acked[MAX_PENDING_REM_EVENTS];
  size_t ackedCnt = 0;

  if (reminderSyncMutex && xSemaphoreTake(reminderSyncMutex, pdMS_TO_TICKS(5)) == pdTRUE) {
    if (remBridge.ackedEventCount > 0) {
      ackedCnt = remBridge.ackedEventCount;
      for (size_t i = 0; i < ackedCnt; i++) acked[i] = remBridge.ackedEvents[i];
      remBridge.ackedEventCount = 0;
    }
    if (remBridge.hasServerUpdate) {
      srvUpdate = remBridge.serverSync;
      remBridge.hasServerUpdate = false;
      hasSrv = true;
    }
    xSemaphoreGive(reminderSyncMutex);
  }

  uint32_t epochSec = currentEpochSec();
  if (ackedCnt > 0) {
    reminderManager.markEventsSynced(acked, ackedCnt);
  }
  if (hasSrv) {
    struct tm t = {};
    bool haveTm = getLocalTime(&t, 0) && t.tm_year >= 124;
    reminderManager.applyServerSync(srvUpdate, haveTm ? &t : nullptr, epochSec);
    waterCount = reminderManager.waterCount();
  }

  const ReminderItem* active = reminderManager.evaluateActiveReminder(epochSec);

  if (now >= reminderDismissAnimEnd) {
    if (active != nullptr) {
      if (sleeping) {
        bool sameSuppressed = (sleepSuppressedRemId[0] != '\0' && strcmp(sleepSuppressedRemId, active->id) == 0);
        if (!sameSuppressed && reminderManager.shouldWakeForReminder(*active, nightNow, forceSleepAt > 0)) {
          sleepSuppressedRemId[0] = '\0';
          wakeSoft();
          page = PAGE_REMINDER;
          reminderShownSinceMs = now;
          safeCopyStr(lastShownReminderId, sizeof(lastShownReminderId), active->id);
        }
      } else {
        if (page != PAGE_REMINDER || strcmp(lastShownReminderId, active->id) != 0) {
          page = PAGE_REMINDER;
          reminderShownSinceMs = now;
          safeCopyStr(lastShownReminderId, sizeof(lastShownReminderId), active->id);
        }
      }
    } else {
      sleepSuppressedRemId[0] = '\0';
      lastShownReminderId[0] = '\0';
      if (page == PAGE_REMINDER) {
        page = PAGE_FACE;
      }
    }
  }

  reminderManager.flushDirtyToNvs();
  publishReminderSyncBridge();
}

void updateTouch(unsigned long now) {
  bool t = readTouch(now);

  // Physical touch dismissal interception while PAGE_REMINDER is visible
  bool dismissTriggered = false;
  bool remActiveNow = (page == PAGE_REMINDER && now >= reminderDismissAnimEnd && reminderManager.hasActiveReminder());
  bool remOwnedTouch = reminderTouchHandler.update(remActiveNow, t, now, dismissTriggered);
  if (dismissTriggered) {
    ReminderItem dismissedItem = {};
    if (reminderManager.dismissActiveReminder(REM_DISMISS_TOUCH, currentEpochSec(), &dismissedItem)) {
      waterCount = reminderManager.waterCount();
      lastInteraction = now;
      tapSeq = 0;
      pokes = 0;
      sleepSuppressedRemId[0] = '\0';
      lastShownReminderId[0] = '\0';
      reminderDismissAnimCat = dismissedItem.category;
      reminderDismissAnimHasNext = reminderManager.hasActiveReminder();
      reminderDismissAnimEnd = now + REM_DISMISS_ANIM_MS;
      reminderManager.flushDirtyToNvs();
      publishReminderSyncBridge();
      Serial.printf("[REM] Dismissed '%s' (cat=%d) by touch, waterCount=%d\n",
                    dismissedItem.id, (int)dismissedItem.category, waterCount);
    }
  }
  if (remOwnedTouch) {
    wasTouch = t;
    return;
  }

  bool angryNow = (overrideEmo == ANGRY && now < overrideEnd);

  // ---- touch start ----
  if (t && !wasTouch) {
    pressStart = now;
    holdLove = false;
    holdAngry = false;
    unsigned long idleBefore = now - lastInteraction;
    lastInteraction = now;
    touchIgnored = false;
    if (sleeping) {
      if (!nightPoke(now, true)) wakeUp();
      touchIgnored = true;
    } else if (nightPoke(now, false)) {
      touchIgnored = true;
    } else if (idleBefore >= LONELY_AFTER_MS && !nightNow && !charging && page == PAGE_FACE && !angryNow) {
      reunionUntil = now + 1900;                         // santhosham 1.9 sec, appuram tap work aagum
      react(EXCITED, 2000, PR_MID, "Yay! You came!", 2000);
    } else if (page == PAGE_FACE) {                      // thottadhu theriyum: ungala paarkkum + blink
      lookTX = 0;
      lookTY = 0;
      lookHoldUntil = 0;
      nextBlink = now;
    }
  }
  if (t) lastInteraction = now;

  // ---- holding ----
  if (t && !touchIgnored) {
    unsigned long held = now - pressStart;
    if (angryNow) {
      if (!holdLove && held >= 1500) {          // kovathula irukkumbodhu thadavina -> samaadhaanam
        holdLove = true;
        pokes = 0;
        react(LOVE, 2800, PR_MAX, "Hmm... okay.", 2600);
      }
    } else {
      if (!holdLove && held >= 800) {
        holdLove = true;
        tapSeq = 0;
        if (page != PAGE_FACE) page = PAGE_FACE;
        pokes = 0;
      }
      if (holdLove && !holdAngry) {
        if (overrideEmo == LOVE && now < overrideEnd) overrideEnd = now + 800;
        else trigger(LOVE, 800, PR_MID);
      }
      if (holdLove && !holdAngry && held >= 7000) {
        holdAngry = true;
        react(ANGRY, 2500, PR_HIGH, "Enough da!", 2200);
      }
    }
  }

  // ---- touch end ----
  if (!t && wasTouch) {
    if (!touchIgnored) {
      if (holdLove) {
        if (!holdAngry) {
          if (overrideEmo == LOVE && now < overrideEnd) {
            overrideEnd = now + 600;
            enqueue(HAPPY, 1500);
          }
          showMsg("Hehe, thanks!", 2000);
        }
      } else if (angryNow) {
        unsigned long ne = overrideEnd + 800;      // thattitte irundha kovam neelum
        unsigned long cap = angryStart + 9000;
        if (ne > cap) ne = cap;
        if (ne > overrideEnd) overrideEnd = ne;
      } else {
        tapSeq++;
        lastTapRelease = now;
        if (tapSeq >= 5) startAngry();              // 5 vegama tap
      }
    }
  }
  wasTouch = t;
}

// Tap sequence mudinjadhum (420 ms gap) appuram thaan page maarum
void resolveTaps(unsigned long now) {
  if (tapSeq <= 0 || wasTouch) return;
  if (now - lastTapRelease < 420) return;
  if (now < reunionUntil) return;                   // reunion santhosham mudiyatum, appuram page
  int n = tapSeq;
  tapSeq = 0;
  if (sleeping) return;
  if (overrideEmo == ANGRY && now < overrideEnd) return;

  // Seekiram seekiram thondharavu (poke): 4 sequence 1.8 sec idaiveli la -> kovam
  if (now - lastSeqEnd < 1800UL) pokes++;
  else pokes = 0;
  lastSeqEnd = now;
  if (pokes >= 3) {
    startAngry();
    return;
  }

  if (page == PAGE_REMINDER) return;
  if (n == 3) {                                      // 3 taps = water log
    logWater();
    return;
  }
  if (page == PAGE_WATER) {                          // water animation ah tap panni mudikkalam
    page = PAGE_FACE;
    return;
  }

  switch (n) {
    case 1:
      if (page == PAGE_CLOCK) page = PAGE_FACE;
      else openPage(PAGE_CLOCK, 8000);
      break;
    case 2:
      if (page == PAGE_WEATHER) page = PAGE_FACE;
      else {
        openPage(PAGE_WEATHER, 8000);
        if (!weatherOK) requestWeather();
      }
      break;
    default:
      page = PAGE_FACE;
      react(CONFUSED, 1800, PR_MID, "Enna da?", 1800);
      break;
  }
}

// =====================================================
// TIME BASED LIFE (greetings, special day, water, hourly clock, night)
// =====================================================
void greet(int block, const struct tm& t) {
  unsigned long now = millis();
  if (block != 3) {
    const char* occ[2];
    int n = occasionsToday(t, occ, 2);
    int key = t.tm_yday * 4 + block;                 // oru naalaiku 3 dhadava (kaalai, madhiyam, maalai)
    if (n > 0 && lastOccKey != key) {
      lastOccKey = key;
      react(EXCITED, 3500, PR_MID, occ[0], 4500);
      todayPageAt = now + 4800;
      return;
    }
  }
  switch (block) {
    case 0: react(HAPPY, 2500, PR_MID, "Good morning!", 4000); break;
    case 1: react(HAPPY, 2500, PR_MID, "Good afternoon!", 4000); break;
    case 2: react(HAPPY, 2500, PR_MID, "Good evening!", 4000); break;
    default:
      react(SLEEPY, 3000, PR_MID, "Time to sleep...", 4000);
      nextNag = now + 45000;
      break;
  }
}

void scheduler(unsigned long now) {
  struct tm t;
  if (!getLocalTime(&t, 5) || t.tm_year < 124) return;

  int hour = t.tm_hour;
  int year = t.tm_year + 1900;
  curMonth = t.tm_mon;
  nightNow = forceNight || (hour >= 23 || hour < 6);

  // Sync configurable water schedule, daily rollover, and persistent sticky water reminders
  reminderManager.onTimeTick(t, currentEpochSec(), nightNow, forceSleepAt > 0);
  waterCount = reminderManager.waterCount();

  // Persistent static BIRTHDAYS[] sticky celebrations (preserves all multiple same-day birthdays;
  // DismissedHistory suppresses individually touched IDs for the current year slot)
  for (size_t i = 0; i < sizeof(BIRTHDAYS) / sizeof(BIRTHDAYS[0]); i++) {
    const Occasion& b = BIRTHDAYS[i];
    if (b.d != 0 && b.d == t.tm_mday && b.m == t.tm_mon + 1 && (b.y == 0 || b.y == year)) {
      char bId[48];
      char bSlot[32];
      snprintf(bSlot, sizeof(bSlot), "%04d-%02d-%02d", year, t.tm_mon + 1, t.tm_mday);
      snprintf(bId, sizeof(bId), "local_bday_%04d%02d%02d_%u", year, t.tm_mon + 1, t.tm_mday, (unsigned)i);
      reminderManager.enqueueLocalReminder(
        bId,
        REM_CAT_BIRTHDAY,
        "Happy Birthday!",
        b.text,
        REM_PRIO_HIGH,
        bSlot,
        true,
        currentEpochSec()
      );
    }
  }

  const char* occToday = todaysOccasion(t);
  todayHasOcc = (occToday != nullptr);
  if (occToday) {
    strncpy(todayOccBuf, occToday, sizeof(todayOccBuf) - 1);
    todayOccBuf[sizeof(todayOccBuf) - 1] = 0;
  } else {
    todayOccBuf[0] = 0;
  }

  int hourKey = t.tm_yday * 24 + hour;

  if (sleeping) {
    if (sleptAtNight && !nightNow) { naturalWake(t); return; }    // kaalai 6 mani -> thaanaave ezhum
    return;
  }

  bool freeNow = !overrideActive(now) && !msgActive(now) && page == PAGE_FACE;
  if (!freeNow) return;

  int block = (hour >= 6 && hour < 12) ? 0 : (hour >= 12 && hour < 16) ? 1 : (hour >= 16 && hour < 23) ? 2 : 3;
  if (block != lastBlock) {
    lastBlock = block;
    greet(block, t);
    return;
  }

  if (!nightNow && t.tm_min <= 1 && hourKey != lastHourKey) {   // mani adichaa 10 sec clock
    lastHourKey = hourKey;
    openPage(PAGE_CLOCK, 10000);
    return;
  }

  if (nightNow && now >= nextNag) {                         // raathiri thoongu nu sollum
    static const char* nagMsgs[] = {"I am sleepy...", "Go to sleep, ok?", "Switch me off, ok?"};
    react(SLEEPY, 3500, PR_LOW, nagMsgs[nagIdx % 3], 3500);
    nagIdx++;
    nextNag = now + 100000;
  }
}

// =====================================================
// STAGE 1: CROSS-CORE COMMAND QUEUE, STATUS SNAPSHOT & DIAGNOSTICS
// =====================================================
bool enqueueNetCommand(const NetCommand& cmd) {
  if (!netCmdQueue) return false;
  return xQueueSend(netCmdQueue, &cmd, 0) == pdTRUE;
}

void updateStatusSnapshot(unsigned long now) {
  if (!statusMutex) return;
  StatusSnapshot s = {};
  Emotion curEmo = (now < overrideEnd) ? overrideEmo : baseEmo;
  if (sleeping) curEmo = SLEEPY;
  else if (charging && !overrideActive(now)) curEmo = chargeHyper ? EXCITED : HAPPY;
  s.emotion = curEmo;
  s.page = page;
  s.sleeping = sleeping && (page != PAGE_REMINDER);
  s.nightNow = nightNow;
  s.lonelyMode = lonelyMode;
  s.charging = charging;
  s.batPct = batPct;
  s.waterCount = reminderManager.waterCount();
  s.waterGoal = reminderManager.waterGoal();
  s.waterInitializedToday = reminderManager.isWaterInitializedToday();
  s.waterBootReconciled = reminderManager.isWaterBootReconciled();
  s.weatherOK = weatherOK;
  s.wxTemp = wxTemp;
  s.wxHumidity = wxHumidity;
  s.wxCode = wxCode;
  s.wifiConnected = (WiFi.status() == WL_CONNECTED);
  s.wifiRssi = s.wifiConnected ? WiFi.RSSI() : 0;
  s.mpuOK = mpuOK;
  s.touchActive = touchStable;
  s.tilt = tiltNow;
  s.shakeEnergy = shakeEnergy;
  s.todayHasOcc = todayHasOcc;
  strncpy(s.occasion, todayOccBuf, sizeof(s.occasion) - 1);
  if (page == PAGE_REMINDER && reminderManager.hasActiveReminder()) {
    const ReminderItem* curRem = reminderManager.getDisplayed();
    if (curRem && curRem->title[0]) {
      strncpy(s.activeMsg, curRem->title, sizeof(s.activeMsg) - 1);
      s.activeMsg[sizeof(s.activeMsg) - 1] = '\0';
    }
  } else if (msgActive(now)) {
    strncpy(s.activeMsg, msgBuf, sizeof(s.activeMsg) - 1);
  }
  strncpy(s.firmwareVersion, FIRMWARE_VERSION, sizeof(s.firmwareVersion) - 1);
  s.freeHeap = ESP.getFreeHeap();
  s.minFreeHeap = ESP.getMinFreeHeap();
  s.uptimeSec = now / 1000UL;
  s.lastInteractionMs = now - lastInteraction;
  s.weatherStackMinFree = weatherTaskHandle ? uxTaskGetStackHighWaterMark(weatherTaskHandle) : 0;
  s.loopStackMinFree = chittiLoopTaskHandle ? uxTaskGetStackHighWaterMark(chittiLoopTaskHandle) : 0;

  if (xSemaphoreTake(statusMutex, pdMS_TO_TICKS(5)) == pdTRUE) {
    statusSnap = s;
    xSemaphoreGive(statusMutex);
  }
}

bool getStatusSnapshot(StatusSnapshot& out, TickType_t waitTicks) {
  if (!statusMutex) return false;
  if (xSemaphoreTake(statusMutex, waitTicks) != pdTRUE) return false;
  out = statusSnap;
  xSemaphoreGive(statusMutex);
  return true;
}

bool getStatusSnapshot(StatusSnapshot& out) {
  return getStatusSnapshot(out, pdMS_TO_TICKS(10));
}

void printDiagnostics() {
  StatusSnapshot s;
  if (!getStatusSnapshot(s)) return;
  Serial.printf("[DIAG] up=%lus heap=%lu minHeap=%lu wxStack=%lu loopStack=%lu emo=%s page=%d sleep=%d wifi=%d(%ddBm)\n",
                (unsigned long)s.uptimeSec,
                (unsigned long)s.freeHeap,
                (unsigned long)s.minFreeHeap,
                (unsigned long)s.weatherStackMinFree,
                (unsigned long)s.loopStackMinFree,
                emotionNames[s.emotion],
                (int)s.page,
                (int)s.sleeping,
                (int)s.wifiConnected,
                s.wifiRssi);
}

void enqueueAckId(const char* cmdId) {
  if (!ackCmdQueue || !cmdId || !cmdId[0]) return;
  CmdAck ack = {};
  strncpy(ack.id, cmdId, sizeof(ack.id) - 1);
  xQueueSend(ackCmdQueue, &ack, 0);
}

void processNetCommands(unsigned long now) {
  if (!netCmdQueue) return;
  NetCommand cmd;
  CmdAck batchAcks[16];
  int batchAckCount = 0;
  int processed = 0;
  while (processed < 16 && xQueueReceive(netCmdQueue, &cmd, 0) == pdTRUE) {
    processed++;
    bool ack = false;
    switch (cmd.type) {
      case NET_CMD_EMOTION: {
        if (cmd.emotion < 0 || cmd.emotion >= EMOTION_COUNT) break;
        if (sleeping && cmd.wakeIfSleeping) wakeSoft();
        if (sleeping) {
          Serial.println("[SYNC] EMOTION ignored while sleeping");
          ack = true;
          break;
        }
        lastInteraction = now;
        page = PAGE_FACE;
        afterPage = PAGE_FACE;
        unsigned long dur = (cmd.durationMs > 0) ? cmd.durationMs : 3000UL;
        int prio = (cmd.priority >= PR_LOW && cmd.priority <= PR_MAX) ? cmd.priority : PR_MID;
        if (cmd.text[0]) react(cmd.emotion, dur, prio, cmd.text, dur);
        else trigger(cmd.emotion, dur, prio);
        ack = true;
        break;
      }
      case NET_CMD_CUSTOM_TEXT: {
        if (reminderManager.shouldSkipDuplicateCustomText(cmd.title, cmd.text)) {
          Serial.println("[SYNC] Skipping duplicate CUSTOM_TEXT already handled by Stage 7.4 reminder queue");
          ack = true;
          break;
        }
        if (page == PAGE_REMINDER && reminderManager.hasActiveReminder()) {
          Serial.println("[SYNC] Preserving sticky PAGE_REMINDER against timed CUSTOM_TEXT");
          ack = true;
          break;
        }
        if (sleeping && cmd.wakeIfSleeping) wakeSoft();
        if (sleeping) {
          Serial.println("[SYNC] CUSTOM_TEXT ignored while sleeping");
          ack = true;
          break;
        }
        lastInteraction = now;
        showCustomTextPage(cmd.title, cmd.text, cmd.durationMs, cmd.textAlign, cmd.textSize);
        ack = true;
        break;
      }
      case NET_CMD_WAKE:
        sleepSuppressedRemId[0] = '\0';
        if (sleeping) wakeSoft();
        else lastInteraction = now;
        ack = true;
        break;
      case NET_CMD_SLEEP:
        if (!sleeping) goToSleep();
        ack = true;
        break;
      case NET_CMD_LOG_WATER: {
        if (sleeping && cmd.wakeIfSleeping) wakeSoft();
        char cmdOpId[44] = "";
        if (cmd.cmdId[0]) {
          snprintf(cmdOpId, sizeof(cmdOpId), "cmd_%s", cmd.cmdId);
        }
        logWaterWithOpId(cmdOpId[0] ? cmdOpId : nullptr);
        ack = true;
        break;
      }
      case NET_CMD_PAGE: {
        if (cmd.page < PAGE_FACE || cmd.page > PAGE_CUSTOM_TEXT) break;
        if (page == PAGE_REMINDER && reminderManager.hasActiveReminder()) {
          Serial.println("[SYNC] Preserving sticky PAGE_REMINDER against PAGE command");
          ack = true;
          break;
        }
        if (sleeping && cmd.wakeIfSleeping) wakeSoft();
        if (sleeping) {
          Serial.println("[SYNC] PAGE ignored while sleeping");
          ack = true;
          break;
        }
        lastInteraction = now;
        if (cmd.page == PAGE_FACE) page = PAGE_FACE;
        else if (cmd.page == PAGE_WATER) startWater();
        else if (cmd.page == PAGE_CUSTOM_TEXT) showCustomTextPage(cmd.title, cmd.text, cmd.durationMs, cmd.textAlign, cmd.textSize);
        else openPage(cmd.page, (cmd.durationMs > 0) ? cmd.durationMs : 8000UL);
        ack = true;
        break;
      }
      case NET_CMD_WEATHER_REFRESH:
        requestWeather();
        ack = true;
        break;
      default:
        break;
    }
    if (ack && cmd.cmdId[0] && batchAckCount < 16) {
      memset(&batchAcks[batchAckCount], 0, sizeof(CmdAck));
      strncpy(batchAcks[batchAckCount].id, cmd.cmdId, sizeof(batchAcks[batchAckCount].id) - 1);
      batchAckCount++;
    }
  }
  if (processed > 0) {
    // Sync StatusSnapshot BEFORE pushing ACKs so backend never receives ACK with stale telemetry
    updateStatusSnapshot(now);
    for (int i = 0; i < batchAckCount; i++) {
      enqueueAckId(batchAcks[i].id);
    }
  }
}

// =====================================================
// SERIAL (testing keys)
// =====================================================
void handleSerial(unsigned long now) {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r' || c == ' ') continue;
    if (c != 'i') lastInteraction = now;
    switch (c) {
      case 'n': trigger(NEUTRAL, 4000, PR_MAX); break;
      case 'h': trigger(HAPPY, 4000, PR_MAX); break;
      case 's': trigger(SAD, 4000, PR_MAX); break;
      case 'a': trigger(ANGRY, 4000, PR_MAX); break;
      case 'z': trigger(SLEEPY, 4000, PR_MAX); break;
      case 'u': trigger(SURPRISED, 4000, PR_MAX); break;
      case 'c': trigger(CURIOUS, 4000, PR_MAX); break;
      case 'f': trigger(CONFUSED, 4000, PR_MAX); break;
      case 'e': trigger(EXCITED, 4000, PR_MAX); break;
      case 'l': trigger(LOVE, 4000, PR_MAX); break;
      case 'd': trigger(DIZZY, 4000, PR_MAX); break;
      case 'm': debugPrint = !debugPrint; break;
      case 'w': requestWeather(); break;
      case 'q': if (!sleeping) goToSleep(); break;
      case 'k': openPage(PAGE_CLOCK, 10000); break;
      case 'j': openPage(PAGE_TODAY, 5000); break;
      case 'r': if (sleeping) wakeSoft(); startWater(); break;
      case 'b': logWater(); break;
      case 'i': lastInteraction = now - LONELY_AFTER_MS - 1000; break;
      case 'g':
        chargeDemo = !chargeDemo;
        if (chargeDemo) batPct = 20;
        break;
      case 'y':
        forceNight = !forceNight;
        nightNow = forceNight;
        Serial.println(forceNight ? "Night mode ON (test)" : "Night mode OFF");
        break;
      case 'v':
        fxForce = (fxForce + 1) % 6;
        clearFx();
        Serial.print("fx test mode: ");
        Serial.println(fxForce);
        break;
      case 't': {
        struct tm t;
        if (getLocalTime(&t, 100)) {
          int h12 = t.tm_hour % 12;
          if (h12 == 0) h12 = 12;
          Serial.printf("Time: %d:%02d:%02d %s  (24h %02d:%02d)  date %02d/%02d/%d  night=%d\n",
                        h12, t.tm_min, t.tm_sec, (t.tm_hour >= 12) ? "PM" : "AM",
                        t.tm_hour, t.tm_min, t.tm_mday, t.tm_mon + 1, t.tm_year + 1900, nightNow);
        } else {
          Serial.println("Time not synced yet");
        }
        break;
      }
      case 'p':
        updateStatusSnapshot(now);
        printDiagnostics();
        break;
      case 'x': {
        NetCommand cmd = {};
        cmd.type = NET_CMD_CUSTOM_TEXT;
        cmd.durationMs = 5000;
        cmd.wakeIfSleeping = true;
        strncpy(cmd.title, "CHITTI TEST", sizeof(cmd.title) - 1);
        strncpy(cmd.text, "Stage 1 queue & multi-line OLED renderer ready!", sizeof(cmd.text) - 1);
        enqueueNetCommand(cmd);
        break;
      }
      default: break;
    }
  }
}

// =====================================================
// BOOT ANIMATION
// =====================================================
void drawBootFrame(int letters, int barPct, bool showBar) {
  const char* name = "CHITTI";
  char buf[8];
  int n = letters;
  if (n > 6) n = 6;
  strncpy(buf, name, n);
  buf[n] = 0;

  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_helvB18_tr);
  int fullW = u8g2.getStrWidth(name);
  int x = (128 - fullW) / 2;
  int y = showBar ? 28 : 40;
  u8g2.drawStr(x, y, buf);

  if (showBar) {
    u8g2.drawRFrame(14, 38, 100, 10, 3);
    int fillW = (96 * barPct) / 100;
    if (fillW > 0) u8g2.drawBox(16, 40, fillW, 6);
    u8g2.setFont(u8g2_font_6x10_tr);
    const char* lt = "Loading...";
    u8g2.drawStr((128 - u8g2.getStrWidth(lt)) / 2, 62, lt);
  }
  u8g2.sendBuffer();
}

void bootAnimation() {
  for (int i = 0; i <= 6; i++) {
    drawBootFrame(i, 0, false);
    delay(i == 0 ? 200 : 170);
  }
  delay(300);

  int pct = 0;
  drawBootFrame(6, 0, true);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  unsigned long t0 = millis();
  while ((WiFi.status() != WL_CONNECTED && millis() - t0 < 9000) || millis() - t0 < 1500) {
    unsigned long el = millis() - t0;
    int target = el / 25;
    if (target > 55) target = 55 + (el > 1500 ? (el - 1500) / 500 : 0);
    if (target > 75) target = 75;
    pct = target;
    drawBootFrame(6, pct, true);
    delay(30);
  }

  configTime(IST_OFFSET, 0, "pool.ntp.org", "time.nist.gov");
  lastWifiTry = millis();
  lastNtpSyncAttemptMs = lastWifiTry;
  wifiWasConnected = (WiFi.status() == WL_CONNECTED);

  if (wifiWasConnected) {
    Serial.println("WiFi connected");
    for (; pct < 80; pct += 2) { drawBootFrame(6, pct, true); delay(10); }
    fetchWeatherNow();
  } else {
    Serial.println("WiFi failed - kannu mattum work aagum, 60 sec ku oru dhadava retry");
  }
  for (; pct <= 100; pct += 3) { drawBootFrame(6, pct > 100 ? 100 : pct, true); delay(15); }
  drawBootFrame(6, 100, true);
  delay(300);

  u8g2.clearBuffer();
  u8g2.sendBuffer();
  delay(350);
  tiltNow = 0; lookX = 0; lookY = 0;
  faceNow = targetFace(NEUTRAL);
  int lids[] = {19, 19, 18, 14, 10, 6, 3, 0};
  for (int i = 0; i < 8; i++) {
    drawEyes(NEUTRAL, lids[i]);
    delay(i < 2 ? 120 : 35);
  }
}

// =====================================================
// SETUP / LOOP
// =====================================================
void setup() {
  Serial.begin(115200);
  setCpuFrequencyMhz(CPU_MHZ);
  u8g2.begin();
  u8g2.setBusClock(I2C_HZ);
  pinMode(TOUCH_PIN, INPUT);
#if USE_CHRG_PIN
  pinMode(CHRG_PIN, INPUT_PULLUP);
#endif
  randomSeed(analogRead(0));
  faceNow = targetFace(NEUTRAL);

  Wire.beginTransmission(MPU_ADDR);
  mpuOK = (Wire.endTransmission() == 0);
  if (mpuOK) {
    mpuWrite(0x6B, 0x00);
    mpuWrite(0x1C, 0x08);
    Serial.println("MPU6050 found");
    delay(100);
    if (readMPU()) {
      refAx = ax; refAy = ay; refAz = az;
      prevAx = ax; prevAy = ay; prevAz = az;
    }
  } else {
    Serial.println("MPU6050 NOT found - wiring check pannunga");
  }

  bootAnimation();

  // Stage 1 / 4.2 / 7.6: FreeRTOS synchronization & NVS persistent reminder restore
  statusMutex = xSemaphoreCreateMutex();
  reminderSyncMutex = xSemaphoreCreateMutex();
  netCmdQueue = xQueueCreate(NET_CMD_QUEUE_LEN, sizeof(NetCommand));
  ackCmdQueue = xQueueCreate(NET_ACK_QUEUE_LEN, sizeof(CmdAck));
  chittiLoopTaskHandle = xTaskGetCurrentTaskHandle();

  reminderManager.init(currentEpochSec());
  waterCount = reminderManager.waterCount();
  publishReminderSyncBridge();

  // Weather + backend HTTP sync work: Core 0 la (kannu animation freeze aagaadhu)
  xTaskCreatePinnedToCore(weatherTask, "weather", 16384, NULL, 1, &weatherTaskHandle, 0);

  unsigned long now = millis();
  if (reminderManager.hasActiveReminder()) {
    const ReminderItem* restored = reminderManager.getDisplayed();
    page = PAGE_REMINDER;
    reminderShownSinceMs = now;
    if (restored) safeCopyStr(lastShownReminderId, sizeof(lastShownReminderId), restored->id);
  }
  lastInteraction = now;
  lastMpu = now;
  lastFrameT = now;
  nextBlink = now + 2500;
  nextLook = now + 1500;
  nextQuirk = now + 9000;
  nextNag = now + 45000;
  nextDiag = now + 60000UL;
  updateStatusSnapshot(now);
  trigger(HAPPY, 1800, PR_LOW);
  Serial.println("Keys: n h s a z u c f e l d = emotions | m sensor | w weather | q sleep | t time");
  Serial.println("      k clock | j today | r water demo | b water +1 | i lonely | g charge | y night | v fx");
  Serial.println("      p diag/snapshot | x custom text queue test");
}

void loop() {
  unsigned long now = millis();

  handleSerial(now);
  processReminderEngine(now);
  processNetCommands(now);

  if (now >= nextSensor) {
    updateMotion(now);
    updateTouch(now);
    nextSensor = now + 15;
  }
  resolveTaps(now);

  // 1 second ku oru dhadava
  if (now >= nextSlow) {
    nextSlow = now + 1000;
    scheduler(now);
    updateBaseMood();
    updateFxMode();
    updateBattery(now);
    if (charging && !nightNow) lastInteraction = now;        // pagal la charging la thoongaadhu

    // Weather refresh / retry (background task kitta kekkum)
    if (WiFi.status() == WL_CONNECTED && !wxBusy) {
      if (weatherOK && now - lastWeather > 600000UL) requestWeather();
      else if (!weatherOK && now - lastWxTry > 60000UL) requestWeather();
    }

    updateStatusSnapshot(now);
    if (now >= nextDiag) {
      printDiagnostics();
      nextDiag = now + 60000UL;
    }

    // Maintenance reboot: 49 naal millis overflow varaama, thookkathula 20 naal ku oru dhadava
    if (now > 1728000000UL && (sleeping || now > 3456000000UL)) {
      Serial.println("Maintenance restart");
      delay(100);
      ESP.restart();
    }
  }

  lonelyMode = (!nightNow && !sleeping && !charging && (now - lastInteraction) > LONELY_AFTER_MS);

  // ---- pages ----
  if (page == PAGE_CLOCK && todayHasOcc && !clockSpecialDone && now - pageStart >= 4200) {
    clockSpecialDone = true;                                 // time paartha aprom special day 3.5 sec
    page = PAGE_TODAY;
    pageEnd = now + 3500;
  }
  if (page != PAGE_FACE && page != PAGE_REMINDER && now > pageEnd) {
    Page old = page;
    page = PAGE_FACE;
    if (afterPage == old) {
      afterPage = PAGE_FACE;
      react(afterEmo, 2400, PR_MID, afterMsg, 2400);
    }
  }
  if (todayPageAt && now >= todayPageAt) {
    todayPageAt = 0;
    if (page == PAGE_FACE && !reminderManager.hasActiveReminder() && !(overrideEmo == ANGRY && now < overrideEnd)) openPage(PAGE_TODAY, 3500);
  }
  if (page != lastPage) {                                    // page maarumbodhu pazhaya particles azhikkum
    clearParticles();
    lastPage = page;
  }

  if (msg2At && now >= msg2At) {
    char tmp[24];
    strncpy(tmp, msg2Buf, 23);
    tmp[23] = 0;
    unsigned long d = msg2Dur;
    showMsg(tmp, d);
  }

  // Wi-Fi illa na 30 sec ku oru dhadava reconnect retry; reconnect aana NTP check
  bool wifiUp = (WiFi.status() == WL_CONNECTED);
  if (wifiUp && !wifiWasConnected) {
    wifiWasConnected = true;
    ntpResyncNeeded = true;
  } else if (!wifiUp) {
    wifiWasConnected = false;
    if (now - lastWifiTry > 30000UL) {
      WiFi.disconnect(false);
      WiFi.begin(WIFI_SSID, WIFI_PASS);
      lastWifiTry = now;
    }
  }

  // Dizzy mudinjadhum: konjam kuzhappam
  if (dizzyWatch) {
    if (overrideEmo != DIZZY) dizzyWatch = false;
    else if (now >= overrideEnd) {
      dizzyWatch = false;
      trigger(CONFUSED, 1000, PR_MID);
    }
  }

  // Raathiri kovam kaattina aprom seekiram thookkam (never closes sticky PAGE_REMINDER)
  if (forceSleepAt && now >= forceSleepAt && !sleeping && !overrideActive(now) && page != PAGE_REMINDER) {
    forceSleepAt = 0;
    goToSleep();
    return;
  }

  // Thookkam (only from idle PAGE_FACE without active sticky reminder)
  if (!sleeping && page == PAGE_FACE && !reminderManager.hasActiveReminder() && !overrideActive(now) && !msgActive(now) && !(charging && !nightNow)) {
    unsigned long lim = nightNow ? NIGHT_SLEEP_AFTER_MS : SLEEP_AFTER_MS;
    if (now - lastInteraction > lim) {
      goToSleep();
      return;
    }
  }

  if (sleeping) {
    if (now >= nextSpawn) {
      Particle &p = P[0];
      if (!p.on) {                                   // thookkathula 'z' mattum, rombavum kammi
        p.type = PT_Z; p.x = random(100, 118); p.y = 30; p.vx = 0.2; p.vy = -0.3; p.life = 80; p.on = true;
      }
      nextSpawn = now + 2600;
    }
    if (now >= nextFrame) {
      updateParticles(1.25f);
      drawSleepFrame();
      nextFrame = now + 50;
    }
    lastFrameT = now;
    return;
  }

  if (now < reminderDismissAnimEnd) {
    if (now >= nextFrame) {
      lastFrameT = now;
      unsigned long animStart = reminderDismissAnimEnd - REM_DISMISS_ANIM_MS;
      unsigned long elapsed = (now >= animStart) ? (now - animStart) : 0;
      drawReminderDismissAnim(u8g2, elapsed, reminderDismissAnimCat, reminderDismissAnimHasNext);
      nextFrame = now + 45;
    }
    return;
  }

  if (page == PAGE_FACE) {
    Emotion cur = currentEmotion(now);
    bool reacting = overrideActive(now);
    chargeLayoutNow = charging && !reacting;
    if (chargeLayoutNow) cur = chargeHyper ? EXCITED : HAPPY;
    bool angry = (cur == ANGRY && reacting);
    giggleOn = (cur == HAPPY && reacting && !charging);

    tiltNow += (tiltTarget - tiltNow) * 0.25f;

    if (angry) {
      jitterX = random(-2, 3);
      jitterY = random(-1, 2);
    } else {
      jitterX = 0; jitterY = 0;
    }

    // Emotion maarumbodhu pazhaya particles azhinjidum
    if (cur != lastShownEmo) {
      lastShownEmo = cur;
      clearParticles();
      nextSpawn = now + 150;
    }

    // Thaniyaa irukkumbodhu uyirodu irukkura madhiri
    bool calm = !reacting && !msgActive(now);
    if (calm && !charging) {
      unsigned long idle = now - lastInteraction;
      if (lonelyMode) {
        if (now >= nextLonely) {
          static const char* lonelyMsgs[] = {"Talk to me...", "Miss you...", "Anybody there?", "I am bored..."};
          react(SAD, 3600, PR_LOW, lonelyMsgs[lonelyIdx % 4], 3000);
          lonelyIdx++;
          nextLonely = now + random(9000, 15000);
        }
      } else if (idle > 5000 && now >= nextQuirk) {
        idleQuirk(now);
        nextQuirk = now + random(9000, 18000);
      }
    }

    // Blink (non-blocking: frame frame ah nadakkum)
    if (blinkStep < 0 && now >= nextBlink && cur != DIZZY) {
      blinkStep = 0;
      if (doubleBlink) {
        doubleBlink = false;
        nextBlink = now + 320;
      } else {
        nextBlink = now + (cur == SLEEPY ? random(1500, 3500) : random(2200, 5500));
      }
    }

    if (now >= nextLook) {
      if (lonelyMode) {
        lookTX = ((now / 1600) % 2) ? 9 : -9;     // yaaraavadhu varaanga nu thedum
        lookTY = 0;
      } else {
        lookTX = random(-6, 7);
        lookTY = random(-3, 4);
      }
      nextLook = now + random(1500, 3500);
    }
    if (now < lookHoldUntil) {
      lookTX = lookHoldX;
      lookTY = 0;
      nextLook = lookHoldUntil + 300;
    }

    // Particles: reaction nadakkum bodhu mattum, kammiyaa
    if ((reacting || (charging && chargeHyper)) && now >= nextSpawn) {
      if (!(cur == SAD && msgActive(now))) spawnParticle(cur);
      nextSpawn = now + particleGap(cur) + random(0, 400);
    }

    if (now >= nextFrame) {
      float dtMs = (float)(now - lastFrameT);
      lastFrameT = now;
      if (dtMs < 8) dtMs = 8;
      if (dtMs > 120) dtMs = 120;
      float ds = dtMs / 40.0f;                                // frame time ku etha speed (smooth)

      FaceP tgt = chargeLayoutNow ? chargeFace(chargeHyper) : targetFace(cur);
      updateFace(tgt, dtMs);
      updateParticles(ds);
      updateFx(now, ds);

      float kk = 1.0f - expf(-dtMs / 90.0f);
      lookXf += (lookTX - lookXf) * kk;                       // kannu smooth ah move aagum
      lookYf += (lookTY - lookYf) * kk;
      lookX = (int)lroundf(lookXf);
      lookY = (int)lroundf(lookYf);
      float shTarget = msgActive(now) ? -5.0f : 0.0f;         // message varumbodhu kannu smooth ah mela
      shiftNow += (shTarget - shiftNow) * (1.0f - expf(-dtMs / 110.0f));

      int lid = (blinkStep >= 0) ? BLINK_LIDS[blinkStep] : 0;
      drawEyes(cur, lid);
      if (blinkStep >= 0) {
        blinkStep++;
        if (blinkStep >= 7) blinkStep = -1;
      }
      nextFrame = now + ((blinkStep >= 0) ? 28 : 40);
    }
  } else if (now >= nextFrame) {
    lastFrameT = now;
    if (page == PAGE_REMINDER) {
      const ReminderItem* activeRem = reminderManager.getDisplayed();
      if (activeRem) {
        drawReminderPage(u8g2, *activeRem, now, reminderShownSinceMs);
        nextFrame = now + ((activeRem->category == REM_CAT_WATER) ? 45 : 200);
      } else {
        page = PAGE_FACE;
        nextFrame = now + 40;
      }
    }
    else if (page == PAGE_CLOCK) { drawClockPage(); nextFrame = now + 200; }
    else if (page == PAGE_WEATHER) { drawWeatherPage(); nextFrame = now + 200; }
    else if (page == PAGE_TODAY) { drawTodayPage(); nextFrame = now + 200; }
    else if (page == PAGE_WATER) { drawWaterPage(now); nextFrame = now + 35; }
    else if (page == PAGE_CUSTOM_TEXT) { drawCustomTextPage(); nextFrame = now + 200; }
    else { drawWaterLogPage(); nextFrame = now + 200; }
  }

  if (debugPrint && now >= nextDebug) {
    Serial.print("shake="); Serial.print(shakeEnergy, 2);
    Serial.print(" (light "); Serial.print(SHAKE_LIGHT, 1);
    Serial.print(", strong "); Serial.print(SHAKE_STRONG, 1);
    Serial.print(") ax="); Serial.print(ax, 2);
    Serial.print(" ay="); Serial.print(ay, 2);
    Serial.print(" az="); Serial.print(az, 2);
    Serial.print(" tilt="); Serial.print(tiltNow, 2);
    Serial.print(" pokes="); Serial.print(pokes);
    Serial.print(" touch="); Serial.println(touchStable);
    nextDebug = now + 300;
  }
}