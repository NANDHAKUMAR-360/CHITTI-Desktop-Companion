#pragma once

// Copy this file to secrets.h and fill in your local values.
// NEVER commit secrets.h, and NEVER use localhost or 127.0.0.1 for CHITTI_BACKEND_HOST.

#define CHITTI_WIFI_SSID       "YOUR_WIFI_SSID"
#define CHITTI_WIFI_PASS       "YOUR_WIFI_PASSWORD"
#define CHITTI_DEVICE_ID       "CHITTI_001"
#define CHITTI_BACKEND_HOST    "chitti-desktop-companion.onrender.com"
#define CHITTI_BACKEND_PORT    443
#define CHITTI_BACKEND_USE_TLS 1
// Optional local LAN HTTP fallback:
// #define CHITTI_BACKEND_HOST    "192.168.1.100"
// #define CHITTI_BACKEND_PORT    5000
// #define CHITTI_BACKEND_USE_TLS 0
#define CHITTI_DEVICE_TOKEN    "replace-with-matching-server-device-token"
