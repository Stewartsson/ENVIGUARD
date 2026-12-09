// ============================================================================
// ENVIGUARD CENTRAL LORA -> FIREBASE RTDB & FASTAPI GATEWAY
// ============================================================================
// Hardware: ESP32 DevKit + Ai-Thinker Ra-02 (SX1278 433MHz, same VSPI pins)
// Placement: Connected to home/base-station Wi-Fi with internet access.
// Function:
//   - Continuously receives LoRa JSON telemetry packets from all 7 field nodes
//   - Parses hazard key, node ID, RSSI/SNR, and sensor object
//   - Pushes live telemetry immediately to:
//       1) Firebase RTDB /hazards/{hazard_key}.json (PATCH)
//       2) Render FastAPI /api/sensor-data (POST) -> AI Risk + LLM + WS + Archive
//   - Updates Firebase RTDB /system heartbeat every 30 seconds
// ============================================================================

#include <Arduino.h>
#include <SPI.h>
#include <LoRa.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <time.h>
#include <esp_task_wdt.h>
#include <esp_idf_version.h>

// ---------------- WI-FI & CLOUD ENDPOINTS (EDIT WI-FI CREDENTIALS) ----------------
static const char *WIFI_SSID = "YOUR_WIFI_SSID";
static const char *WIFI_PASS = "YOUR_WIFI_PASSWORD";

static const char *FIREBASE_RTDB_BASE =
  "https://envi-guard-default-rtdb.asia-southeast1.firebasedatabase.app";
static const char *BACKEND_API_URL =
  "https://enviguard-backend.onrender.com/api/sensor-data";

// ---------------- AI-THINKER RA-02 PINOUT (433MHz) ----------------
static const uint8_t PIN_SCK = 18;
static const uint8_t PIN_MISO = 19;
static const uint8_t PIN_MOSI = 23;
static const uint8_t PIN_SS = 5;
static const uint8_t PIN_RST = 14;
static const uint8_t PIN_DIO0 = 26;
static const uint8_t PIN_LED = 2;

static const long LORA_FREQ = 433E6;
static const uint8_t LORA_SYNC = 0xE7;
static const uint8_t LORA_SF = 9;
static const long LORA_BW = 125E3;

// Ring buffer so consecutive LoRa packets are never lost during HTTPS TLS calls
struct QueuedPacket {
  String raw;
  int rssi;
  float snr;
};

static const size_t QUEUE_CAP = 12;
QueuedPacket pktQueue[QUEUE_CAP];
size_t qHead = 0, qTail = 0, qCount = 0;
uint32_t lastHeartbeatMs = 0;
uint32_t forwardedTotal = 0;

inline void feedWdt() { esp_task_wdt_reset(); }

void initWdt() {
#if ESP_IDF_VERSION_MAJOR >= 5
  esp_task_wdt_config_t cfg = { .timeout_ms = 45000, .idle_core_mask = 0, .trigger_panic = true };
  esp_task_wdt_reconfigure(&cfg);
#else
  esp_task_wdt_init(45, true);
#endif
  esp_task_wdt_add(NULL);
}

void ensureWifiConnected() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("[WiFi] Connecting to %s", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) {
    feedWdt();
    Serial.print(".");
    delay(400);
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[WiFi] Connected, IP=");
    Serial.println(WiFi.localIP());
    configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  } else {
    Serial.println("[WiFi] Connection timeout — will keep queuing LoRa packets.");
  }
}

void pollLoRaIntoQueue() {
  int packetSize = LoRa.parsePacket();
  while (packetSize > 0) {
    String payload;
    payload.reserve((size_t)packetSize + 4);
    while (LoRa.available()) {
      payload += (char)LoRa.read();
    }
    int rssi = LoRa.packetRssi();
    float snr = LoRa.packetSnr();

    if (payload.startsWith("{") && payload.endsWith("}")) {
      if (qCount < QUEUE_CAP) {
        pktQueue[qTail] = {payload, rssi, snr};
        qTail = (qTail + 1) % QUEUE_CAP;
        qCount++;
      } else {
        // Overwrite oldest when full so fresh telemetry is never stalled
        qHead = (qHead + 1) % QUEUE_CAP;
        pktQueue[qTail] = {payload, rssi, snr};
        qTail = (qTail + 1) % QUEUE_CAP;
      }
      Serial.printf("[LoRa RX] RSSI=%ddBm SNR=%.1f Len=%d: %s\n",
                    rssi, snr, packetSize, payload.c_str());
    }
    packetSize = LoRa.parsePacket();
  }
}

bool extractJsonString(const String &src, const char *key, String &out) {
  String pattern = String("\"") + key + "\":\"";
  int idx = src.indexOf(pattern);
  if (idx < 0) return false;
  int start = idx + pattern.length();
  int end = src.indexOf('"', start);
  if (end < 0) return false;
  out = src.substring(start, end);
  return true;
}

bool extractJsonDouble(const String &src, const char *key, double &out) {
  String pattern = String("\"") + key + "\":";
  int idx = src.indexOf(pattern);
  if (idx < 0) return false;
  int start = idx + pattern.length();
  int end = start;
  while (end < (int)src.length() && src[end] != ',' && src[end] != '}') end++;
  out = src.substring(start, end).toDouble();
  return true;
}

bool extractJsonNumber(const String &src, const char *key, float &out) {
  double val = 0.0;
  if (!extractJsonDouble(src, key, val)) return false;
  out = (float)val;
  return true;
}

bool extractSensorsObject(const String &src, String &sensorsObjOut) {
  int idx = src.indexOf("\"s\":{");
  if (idx < 0) return false;
  int start = idx + 4;
  int close = src.indexOf('}', start);
  if (close < 0) return false;
  sensorsObjOut = src.substring(start, close + 1);
  return true;
}

String getUtcIsoTimestamp(bool &synced) {
  struct tm timeinfo;
  if (getLocalTime(&timeinfo, 20) && timeinfo.tm_year + 1900 >= 2025) {
    synced = true;
    char buf[32];
    strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &timeinfo);
    return String(buf);
  }
  synced = false;
  return "";
}

void pushPacketToCloud(const QueuedPacket &pkt) {
  String hazardKey, nodeId, sensorsJson;
  if (!extractJsonString(pkt.raw, "k", hazardKey) ||
      !extractJsonString(pkt.raw, "n", nodeId) ||
      !extractSensorsObject(pkt.raw, sensorsJson)) {
    Serial.println("[Gateway] Malformed LoRa frame skipped.");
    return;
  }

  float edgeRisk = 0.0f, predRisk = 0.0f;
  extractJsonNumber(pkt.raw, "r", edgeRisk);
  extractJsonNumber(pkt.raw, "p", predRisk);

  double lat = 0.0, lng = 0.0, gfVal = 0.0, svVal = 0.0;
  bool hasLt = extractJsonDouble(pkt.raw, "lt", lat);
  bool hasLn = extractJsonDouble(pkt.raw, "ln", lng);
  extractJsonDouble(pkt.raw, "gf", gfVal);
  extractJsonDouble(pkt.raw, "sv", svVal);
  bool gpsFix = (gfVal > 0.5) && hasLt && hasLn && !(fabs(lat) < 0.001 && fabs(lng) < 0.001);

  String gpsMeta = gpsFix
    ? (String(",\"latitude\":") + String(lat, 5) +
       ",\"longitude\":" + String(lng, 5) +
       ",\"gps_fix\":true,\"satellites\":" + String((int)svVal))
    : (String(",\"gps_fix\":false,\"satellites\":") + String((int)svVal));

  bool ntpSynced = false;
  String isoTs = getUtcIsoTimestamp(ntpSynced);
  const char *sev = (edgeRisk >= 80.0f) ? "CRITICAL" :
                    (edgeRisk >= 60.0f) ? "HIGH" :
                    (edgeRisk >= 35.0f) ? "WARNING" : "SAFE";

  ensureWifiConnected();
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  http.setTimeout(6000);

  // 1. Firebase RTDB PATCH /hazards/{hazardKey}.json (preserves sibling nodes)
  String rtdbUrl = String(FIREBASE_RTDB_BASE) + "/hazards/" + hazardKey + ".json";
  String tsField = ntpSynced ? (String("\"") + isoTs + "\"") : String("{\".sv\":\"timestamp\"}");
  String rtdbBody =
    String("{\"node\":\"") + nodeId +
    "\",\"hazard\":\"" + hazardKey +
    "\",\"risk\":" + String(edgeRisk, 1) +
    ",\"predicted_risk\":" + String(predRisk, 1) +
    ",\"severity\":\"" + sev +
    "\",\"status\":\"LIVE\",\"rssi\":" + String(pkt.rssi) +
    ",\"snr\":" + String(pkt.snr, 1) +
    gpsMeta +
    ",\"last_update\":" + tsField +
    ",\"sensors\":" + sensorsJson + "}";

  feedWdt();
  if (http.begin(client, rtdbUrl)) {
    http.addHeader("Content-Type", "application/json");
    int code = http.PATCH(rtdbBody);
    Serial.printf("[Firebase RTDB] PATCH /hazards/%s -> HTTP %d (GPS=%s)\n",
                  hazardKey.c_str(), code, gpsFix ? "FIX" : "WAIT");
    http.end();
  }

  // Drain LoRa FIFO immediately between HTTP calls so concurrent nodes aren't dropped
  pollLoRaIntoQueue();
  feedWdt();

  // 2. FastAPI POST /api/sensor-data -> updates AI prediction, SQLite & WS live stream
  String apiBody =
    String("{\"node\":\"") + nodeId +
    "\",\"hazard\":\"" + hazardKey +
    "\",\"data_source\":\"lora_gateway\"" +
    gpsMeta +
    ",\"sensors\":" + sensorsJson +
    (ntpSynced ? (String(",\"timestamp\":\"") + isoTs + "\"") : String("")) + "}";

  if (http.begin(client, BACKEND_API_URL)) {
    http.addHeader("Content-Type", "application/json");
    int code = http.POST(apiBody);
    Serial.printf("[FastAPI] POST /api/sensor-data (%s) -> HTTP %d\n", nodeId.c_str(), code);
    http.end();
  }

  forwardedTotal++;
}

void pushSystemHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;
  bool ntpSynced = false;
  String isoTs = getUtcIsoTimestamp(ntpSynced);
  String tsField = ntpSynced ? (String("\"") + isoTs + "\"") : String("{\".sv\":\"timestamp\"}");

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  http.setTimeout(5000);

  String url = String(FIREBASE_RTDB_BASE) + "/system.json";
  String body =
    String("{\"monitoring\":true,\"status\":\"ONLINE\",\"gateway_packets\":") +
    String(forwardedTotal) +
    ",\"last_update\":" + tsField + "}";

  feedWdt();
  if (http.begin(client, url)) {
    http.addHeader("Content-Type", "application/json");
    http.PATCH(body);
    http.end();
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== ENVIGUARD CENTRAL LORA-TO-FIREBASE GATEWAY ===");

  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, LOW);

  initWdt();
  ensureWifiConnected();

  SPI.begin(PIN_SCK, PIN_MISO, PIN_MOSI, PIN_SS);
  LoRa.setPins(PIN_SS, PIN_RST, PIN_DIO0);
  if (!LoRa.begin(LORA_FREQ)) {
    Serial.println("[LoRa] Gateway Ra-02 init FAILED — check wiring & 433MHz antenna!");
    while (true) {
      feedWdt();
      delay(500);
    }
  }
  LoRa.setSpreadingFactor(LORA_SF);
  LoRa.setSignalBandwidth(LORA_BW);
  LoRa.setCodingRate4(5);
  LoRa.setSyncWord(LORA_SYNC);
  LoRa.enableCrc();
  Serial.printf("[LoRa] Listening on 433MHz (Sync=0x%02X, SF=%u)...\n", LORA_SYNC, LORA_SF);

  pushSystemHeartbeat();
  lastHeartbeatMs = millis();
}

void loop() {
  feedWdt();
  pollLoRaIntoQueue();

  if (qCount > 0) {
    digitalWrite(PIN_LED, HIGH);
    QueuedPacket pkt = pktQueue[qHead];
    qHead = (qHead + 1) % QUEUE_CAP;
    qCount--;
    pushPacketToCloud(pkt);
    digitalWrite(PIN_LED, LOW);
  }

  if (millis() - lastHeartbeatMs >= 30000UL) {
    lastHeartbeatMs = millis();
    ensureWifiConnected();
    pushSystemHeartbeat();
  }

  delay(10);
}
