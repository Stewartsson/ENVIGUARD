// ============================================================================
// ENVIGUARD NODE 05 — LANDSLIDE DETECTION (HILL_01 / hazard: "landslide")
// ============================================================================
// Sensors (Low-Cost + High Sensitivity):
//   1. MPU6050 (I2C SDA=21, SCL=22) -> soil_tilt (deg drift) + RMS vibration
//   2. Capacitive Soil Moisture v1.2/v2.0 (ADC1 GPIO 35, 3.3V) -> soil_moisture (%)
//   3. YL-83 Rain Sensor (ADC1 GPIO 34) + optional SW-420 Piezo (DO GPIO 25) -> rainfall, vibration
// Comms: Ai-Thinker Ra-02 LoRa 433MHz (SPI) + SIM7600 4G LTE SMS (UART2)
// GPS  : u-blox NEO-6M GPS (UART1 RX=GPIO 13 <- NEO-6M TXD, 9600 baud)
// ============================================================================

#include <EnviguardNodeLib.h>

using namespace enviguard;

// ---------------- NODE PINOUT ----------------
static const uint8_t PIN_RAIN_ADC = 34;     // YL-83 AO (ADC1)
static const uint8_t PIN_SOIL_ADC = 35;     // Capacitive Soil AO (ADC1, 3.3V)
static const uint8_t PIN_VIB_SW420 = 25;    // Optional SW-420 vibration pulse pin

// ---------------- CALIBRATION ----------------
static const float SOIL_DRY_MV = 2850.0f;
static const float SOIL_WET_MV = 1250.0f;
static const float RAIN_DRY_MV = 3200.0f;
static const float RAIN_WET_MV = 900.0f;

const char *const ALERT_PHONES[] = {
  "+91XXXXXXXXXX",
};

EnviguardNode node(
  "HILL_01",
  "landslide",
  4,
  ALERT_PHONES,
  sizeof(ALERT_PHONES) / sizeof(ALERT_PHONES[0]),
  11.78000,
  76.22000
);

AdaptiveEma emaSoil, emaRain, emaVib, emaTilt;
volatile uint32_t vibPulseCount = 0;
float basePitchDeg = 0.0f;
float baseRollDeg = 0.0f;
bool mpuReady = false;

void IRAM_ATTR onVibPulse() { vibPulseCount++; }

void calibrateSlopeBaseline() {
  if (!initMPU6050(0x68)) {
    Serial.println("[MPU6050] Not detected at 0x68 — check I2C wiring");
    return;
  }
  mpuReady = true;
  float sumP = 0.0f, sumR = 0.0f, dummyV = 0.0f;
  uint8_t ok = 0;
  for (uint8_t i = 0; i < 8; i++) {
    float p = 0.0f, r = 0.0f;
    if (sampleMPU6050(p, r, dummyV, 10, 0x68)) {
      sumP += p;
      sumR += r;
      ok++;
    }
    delay(25);
  }
  if (ok > 0) {
    basePitchDeg = sumP / ok;
    baseRollDeg = sumR / ok;
    Serial.printf("[MPU6050] Zeroed slope baseline: pitch=%.2f roll=%.2f\n",
                  basePitchDeg, baseRollDeg);
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== ENVIGUARD NODE_05 (HILL_01 / LANDSLIDE) ===");

  pinMode(PIN_VIB_SW420, INPUT);
  attachInterrupt(digitalPinToInterrupt(PIN_VIB_SW420), onVibPulse, RISING);

  node.setSmsThresholds(62.0f, 50.0f, 600000UL);
  node.begin();
  calibrateSlopeBaseline();
}

void loop() {
  node.waitNextFrameSlot(7000);

  // 1. Soil Pore-Water Saturation (%)
  float soilMv = readAdcMilliVoltsMedian(PIN_SOIL_ADC, 9);
  float soilRaw = clampFloat(((SOIL_DRY_MV - soilMv) / (SOIL_DRY_MV - SOIL_WET_MV)) * 100.0f, 0.0f, 100.0f);
  float soilPct = emaSoil.update(soilRaw);

  // 2. Slope Rainfall Intensity (mm/hr proxy)
  float rainMv = readAdcMilliVoltsMedian(PIN_RAIN_ADC, 9);
  float rainRaw = clampFloat(((RAIN_DRY_MV - rainMv) / (RAIN_DRY_MV - RAIN_WET_MV)) * 90.0f, 0.0f, 120.0f);
  float rainVal = emaRain.update(rainRaw);

  // 3. Slope Tilt (deg from boot rest angle) & Micro-Vibration (MPU6050 + SW-420)
  float pDeg = basePitchDeg, rDeg = baseRollDeg, mpuVib = 0.0f;
  if (!mpuReady) {
    calibrateSlopeBaseline();
  }
  if (mpuReady && sampleMPU6050(pDeg, rDeg, mpuVib, 25, 0x68)) {
    // Valid sample
  }

  noInterrupts();
  uint32_t swPulses = vibPulseCount;
  vibPulseCount = 0;
  interrupts();

  float tiltDelta = sqrtf(powf(pDeg - basePitchDeg, 2.0f) + powf(rDeg - baseRollDeg, 2.0f));
  float soilTilt = emaTilt.update(clampFloat(tiltDelta, 0.0f, 45.0f));
  float vibCombined = clampFloat(mpuVib + fminf((float)swPulses * 0.6f, 20.0f), 0.0f, 60.0f);
  float vibration = emaVib.update(vibCombined);

  // Edge risk aligned with risk_engine.py (soil:30->88, rain:5->75, vib:2->30, tilt:0.2->5.0)
  float rSoil = clampFloat(((soilPct - 30.0f) / 58.0f) * 100.0f, 0.0f, 100.0f);
  float rRain = clampFloat(((rainVal - 5.0f) / 70.0f) * 100.0f, 0.0f, 100.0f);
  float rVib = clampFloat(((vibration - 2.0f) / 28.0f) * 100.0f, 0.0f, 100.0f);
  float rTilt = clampFloat(((soilTilt - 0.2f) / 4.8f) * 100.0f, 0.0f, 100.0f);
  float edgeRisk = clampFloat(0.35f * rSoil + 0.25f * rRain + 0.25f * rVib + 0.15f * rTilt, 0.0f, 100.0f);

  float slopeBonus = clampFloat(emaTilt.ratePerMin() * 14.0f + emaSoil.ratePerMin() * 2.5f, 0.0f, 25.0f);
  float predRisk = clampFloat(edgeRisk + slopeBonus, 0.0f, 100.0f);

  char sensorsJson[175];
  snprintf(
    sensorsJson,
    sizeof(sensorsJson),
    "{\"soil_moisture\":%.1f,\"rainfall\":%.1f,\"vibration\":%.1f,\"soil_tilt\":%.2f}",
    soilPct, rainVal, vibration, soilTilt
  );

  char smsText[160];
  snprintf(
    smsText,
    sizeof(smsText),
    "ENVIGUARD LANDSLIDE ALERT (HILL_01): Tilt %.2fdeg, Vib %.1f, Soil %.0f%%, Rain %.0f. Risk %.0f%% Pred %.0f%%.",
    soilTilt, vibration, soilPct, rainVal, edgeRisk, predRisk
  );

  bool urgent = (soilTilt >= 3.5f || (vibration >= 22.0f && soilPct >= 75.0f));
  node.publishTelemetry(sensorsJson, edgeRisk, predRisk, smsText, urgent);
}
