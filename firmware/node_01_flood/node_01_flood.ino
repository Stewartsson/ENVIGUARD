// ============================================================================
// ENVIGUARD NODE 01 — FLOOD DETECTION (RIVER_01 / hazard: "flood")
// ============================================================================
// Sensors (Low-Cost + High Sensitivity):
//   1. JSN-SR04T Waterproof Ultrasonic -> water_level (cm depth above bed)
//   2. YL-83 Rain Module (or Tipping Bucket reed switch) -> rainfall (mm/hr eq)
//   3. Capacitive Soil Moisture v1.2/v2.0 -> soil_moisture (%)
//   4. (Optional) YF-S201 Hall Flow Sensor -> flow_rate (L/min proxy)
// Comms: Ai-Thinker Ra-02 LoRa 433MHz (SPI) + SIM7600 4G LTE SMS (UART2)
// GPS  : u-blox NEO-6M GPS (UART1 RX=GPIO 13 <- NEO-6M TXD, 9600 baud)
// ============================================================================

// Uncomment to allow direct Wi-Fi push when bench testing without Gateway:
// #define ENABLE_DIRECT_WIFI_UPLOAD true
// #define DIRECT_WIFI_SSID "YourWiFi"
// #define DIRECT_WIFI_PASS "YourPass"

#include <EnviguardNodeLib.h>

using namespace enviguard;

// ---------------- NODE PINOUT ----------------
static const uint8_t PIN_TRIG = 25;         // JSN-SR04T TRIG
static const uint8_t PIN_ECHO = 4;          // JSN-SR04T ECHO (use 10k/20k divider if 5V board!)
static const uint8_t PIN_RAIN_ADC = 34;     // YL-83 AO (ADC1)
static const uint8_t PIN_RAIN_PULSE = 32;   // Optional tipping bucket reed pulse (GPIO 13 used by NEO-6M GPS)
static const uint8_t PIN_SOIL_ADC = 35;     // Capacitive Soil AO (ADC1, 3.3V powered)
static const uint8_t PIN_FLOW_PULSE = 33;   // Optional YF-S201 flow pulse

// ---------------- CALIBRATION CONSTANTS ----------------
static const bool USE_TIPPING_BUCKET = false;     // Set true if using reed tipping-bucket gauge
static const bool ENABLE_FLOW_SENSOR = false;     // Set true if YF-S201 flow meter attached
static const float SENSOR_MOUNT_HEIGHT_CM = 150.0f; // Distance from JSN-SR04T face to normal dry bed
static const float SOIL_DRY_MV = 2850.0f;         // Capacitive sensor voltage in dry air (mV)
static const float SOIL_WET_MV = 1250.0f;         // Capacitive sensor voltage submerged (mV)
static const float RAIN_DRY_MV = 3200.0f;         // YL-83 AO dry (mV on 3.3V divider)
static const float RAIN_WET_MV = 900.0f;          // YL-83 AO heavy deluge (mV)

// Emergency SMS recipients (replace with real phone numbers with country code)
const char *const ALERT_PHONES[] = {
  "+91XXXXXXXXXX",
};

EnviguardNode node(
  "RIVER_01",
  "flood",
  0,
  ALERT_PHONES,
  sizeof(ALERT_PHONES) / sizeof(ALERT_PHONES[0]),
  11.01680,
  76.95580
);

AdaptiveEma emaWater, emaRain, emaSoil;
volatile uint32_t rainPulseCount = 0;
volatile uint32_t flowPulseCount = 0;
uint32_t lastPulseWindowMs = 0;

void IRAM_ATTR onRainPulse() { rainPulseCount++; }
void IRAM_ATTR onFlowPulse() { flowPulseCount++; }

float readWaterDepthCm() {
  float samples[5];
  uint8_t valid = 0;
  for (uint8_t i = 0; i < 5; i++) {
    digitalWrite(PIN_TRIG, LOW);
    delayMicroseconds(4);
    digitalWrite(PIN_TRIG, HIGH);
    delayMicroseconds(12);
    digitalWrite(PIN_TRIG, LOW);

    uint32_t dur = pulseIn(PIN_ECHO, HIGH, 30000UL); // max ~5m timeout
    if (dur > 100 && dur < 28000) {
      float distCm = (dur * 0.0343f) * 0.5f;
      if (distCm >= 18.0f && distCm <= 450.0f) {
        samples[valid++] = distCm;
      }
    }
    delay(35);
  }
  if (valid == 0) return emaWater.value();

  // Median of valid pings
  for (uint8_t i = 1; i < valid; i++) {
    float k = samples[i];
    int8_t j = (int8_t)i - 1;
    while (j >= 0 && samples[j] > k) {
      samples[j + 1] = samples[j];
      j--;
    }
    samples[j + 1] = k;
  }
  float medDist = samples[valid / 2];
  return clampFloat(SENSOR_MOUNT_HEIGHT_CM - medDist, 0.0f, 120.0f);
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== ENVIGUARD NODE_01 (RIVER_01 / FLOOD) ===");

  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  digitalWrite(PIN_TRIG, LOW);

  if (USE_TIPPING_BUCKET) {
    pinMode(PIN_RAIN_PULSE, INPUT_PULLUP);
    attachInterrupt(digitalPinToInterrupt(PIN_RAIN_PULSE), onRainPulse, FALLING);
  }
  if (ENABLE_FLOW_SENSOR) {
    pinMode(PIN_FLOW_PULSE, INPUT_PULLUP);
    attachInterrupt(digitalPinToInterrupt(PIN_FLOW_PULSE), onFlowPulse, FALLING);
  }

  lastPulseWindowMs = millis();
  node.setSmsThresholds(65.0f, 52.0f, 600000UL);
  node.begin();
}

void loop() {
  node.waitNextFrameSlot(7000);

  uint32_t now = millis();
  float dtHours = fmaxf(0.001f, (float)(now - lastPulseWindowMs) / 3600000.0f);
  float dtSec = fmaxf(0.5f, (float)(now - lastPulseWindowMs) / 1000.0f);

  noInterrupts();
  uint32_t rPulses = rainPulseCount;
  rainPulseCount = 0;
  uint32_t fPulses = flowPulseCount;
  flowPulseCount = 0;
  interrupts();
  lastPulseWindowMs = now;

  // 1. Ultrasonic water depth
  float waterRaw = readWaterDepthCm();
  float waterCm = emaWater.update(waterRaw);

  // 2. Rainfall intensity (mm/hr)
  float rainRaw = 0.0f;
  if (USE_TIPPING_BUCKET) {
    // Typical tipping bucket = 0.2794 mm per tip -> scale to mm/hr
    rainRaw = clampFloat(((float)rPulses * 0.2794f) / dtHours, 0.0f, 150.0f);
  } else {
    float rainMv = readAdcMilliVoltsMedian(PIN_RAIN_ADC, 9);
    float wetRatio = (RAIN_DRY_MV - rainMv) / (RAIN_DRY_MV - RAIN_WET_MV);
    rainRaw = clampFloat(wetRatio * 90.0f, 0.0f, 120.0f);
  }
  float rainVal = emaRain.update(rainRaw);

  // 3. Bank saturation (%)
  float soilMv = readAdcMilliVoltsMedian(PIN_SOIL_ADC, 9);
  float soilRaw = clampFloat(((SOIL_DRY_MV - soilMv) / (SOIL_DRY_MV - SOIL_WET_MV)) * 100.0f, 0.0f, 100.0f);
  float soilPct = emaSoil.update(soilRaw);

  // 4. Optional flow rate (m/s or scaled flow index)
  float flowRate = ENABLE_FLOW_SENSOR
    ? clampFloat(((float)fPulses / dtSec) / 7.5f, 0.0f, 30.0f)
    : clampFloat((waterCm * 0.03f) + (rainVal * 0.02f), 0.0f, 12.0f);

  // Edge risk aligned with ENVIGUARD risk_engine.py (safe:20/5/30 -> danger:75/55/80)
  float wRisk = clampFloat(((waterCm - 20.0f) / 55.0f) * 100.0f, 0.0f, 100.0f);
  float rRisk = clampFloat(((rainVal - 5.0f) / 50.0f) * 100.0f, 0.0f, 100.0f);
  float sRisk = clampFloat(((soilPct - 30.0f) / 50.0f) * 100.0f, 0.0f, 100.0f);
  float edgeRisk = clampFloat(0.45f * wRisk + 0.30f * rRisk + 0.25f * sRisk, 0.0f, 100.0f);

  float riseBonus = clampFloat(emaWater.ratePerMin() * 5.0f, 0.0f, 25.0f);
  float predRisk = clampFloat(edgeRisk + riseBonus, 0.0f, 100.0f);

  char sensorsJson[160];
  snprintf(
    sensorsJson,
    sizeof(sensorsJson),
    "{\"water_level\":%.1f,\"rainfall\":%.1f,\"soil_moisture\":%.1f,\"flow_rate\":%.2f}",
    waterCm, rainVal, soilPct, flowRate
  );

  char smsText[160];
  snprintf(
    smsText,
    sizeof(smsText),
    "ENVIGUARD FLOOD ALERT (RIVER_01): Water %.1fcm (rate +%.1f/m), Rain %.1fmm/h, Soil %.0f%%. Risk %.0f%% Pred %.0f%%.",
    waterCm, emaWater.ratePerMin(), rainVal, soilPct, edgeRisk, predRisk
  );

  bool urgent = (waterCm >= 75.0f);
  node.publishTelemetry(sensorsJson, edgeRisk, predRisk, smsText, urgent);
}
