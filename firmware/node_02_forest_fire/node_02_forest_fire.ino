// ============================================================================
// ENVIGUARD NODE 02 — FOREST FIRE DETECTION (FOREST_01 / hazard: "forest_fire")
// ============================================================================
// Sensors (Low-Cost + High Sensitivity):
//   1. SHT31 (I2C SDA=21, SCL=22) -> temperature (C), humidity (%)
//   2. MQ-2 Gas & Smoke (ADC1 GPIO 34 via 10k/20k 5V divider) -> smoke, gas
//   3. IR Flame Sensor YG1006 (DO GPIO 25 active-LOW, AO GPIO 35) -> flame (0/1)
// Comms: Ai-Thinker Ra-02 LoRa 433MHz (SPI) + SIM7600 4G LTE SMS (UART2)
// GPS  : u-blox NEO-6M GPS (UART1 RX=GPIO 13 <- NEO-6M TXD, 9600 baud)
// ============================================================================

#include <EnviguardNodeLib.h>

using namespace enviguard;

// ---------------- NODE PINOUT ----------------
static const uint8_t PIN_MQ2_ADC = 34;     // MQ-2 AO via 10k/20k voltage divider (ADC1)
static const uint8_t PIN_FLAME_DO = 25;    // IR Flame DO (LOW = flame detected on LM393 board)
static const uint8_t PIN_FLAME_AO = 35;    // Optional IR Flame AO (ADC1)

// ---------------- MQ-2 CALIBRATION ----------------
static const float MQ2_VCC_MV = 5000.0f;
static const float MQ2_RL_KOHM = 5.0f;     // Load resistor on module (typically 5k or 1k)
static const float MQ2_R0_KOHM = 9.8f;     // Clean air R0 baseline (adjust after 24h burn-in)

const char *const ALERT_PHONES[] = {
  "+91XXXXXXXXXX",
};

EnviguardNode node(
  "FOREST_01",
  "forest_fire",
  1,
  ALERT_PHONES,
  sizeof(ALERT_PHONES) / sizeof(ALERT_PHONES[0]),
  11.41020,
  76.69500
);

AdaptiveEma emaTemp, emaHum, emaSmoke, emaGas;

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== ENVIGUARD NODE_02 (FOREST_01 / FOREST FIRE) ===");

  pinMode(PIN_FLAME_DO, INPUT);
  node.setSmsThresholds(60.0f, 50.0f, 600000UL);
  node.begin();
}

void loop() {
  node.waitNextFrameSlot(7000);

  // 1. Precision Temp & Humidity (SHT31 I2C)
  float tRaw = 28.0f, hRaw = 55.0f;
  if (!readSHT31(tRaw, hRaw)) {
    Serial.println("[SHT31] Sensor read failed — check SDA=21 SCL=22");
    tRaw = emaTemp.value() > 1.0f ? emaTemp.value() : 28.0f;
    hRaw = emaHum.value() > 1.0f ? emaHum.value() : 55.0f;
  }
  float tempC = emaTemp.update(tRaw);
  float humPct = emaHum.update(hRaw);

  // 2. MQ-2 Smoke & Combustible Volatiles (recover 5V sensor voltage from divider)
  float mqPinMv = readAdcMilliVoltsMedian(PIN_MQ2_ADC, 9);
  float mqSensorMv = recoverDividedMilliVolts(mqPinMv, 10000.0f, 20000.0f);
  float smokePpm = estimateMQPpm(mqSensorMv, MQ2_VCC_MV, MQ2_RL_KOHM, MQ2_R0_KOHM, 574.25f, -2.222f);
  float smokeIndex = emaSmoke.update(clampFloat(smokePpm * 0.25f, 0.0f, 150.0f));
  float gasIndex = emaGas.update(clampFloat(smokePpm * 0.20f, 0.0f, 150.0f));

  // 3. IR Flame Detector (confirmed via digital pin + analog confirmation)
  float flameAoMv = readAdcMilliVoltsMedian(PIN_FLAME_AO, 5);
  bool flameDigital = (digitalRead(PIN_FLAME_DO) == LOW);
  int flameFlag = (flameDigital || flameAoMv < 1100.0f) ? 1 : 0;

  // Edge risk aligned with risk_engine.py (temp:25->45, hum:65->20, smoke:5->75, gas:5->60)
  float tRisk = clampFloat(((tempC - 25.0f) / 20.0f) * 100.0f, 0.0f, 100.0f);
  float hRisk = clampFloat(((65.0f - humPct) / 45.0f) * 100.0f, 0.0f, 100.0f);
  float sRisk = clampFloat(((smokeIndex - 5.0f) / 70.0f) * 100.0f, 0.0f, 100.0f);
  float gRisk = clampFloat(((gasIndex - 5.0f) / 55.0f) * 100.0f, 0.0f, 100.0f);
  float edgeRisk = clampFloat(0.28f * tRisk + 0.22f * hRisk + 0.35f * sRisk + 0.15f * gRisk, 0.0f, 100.0f);

  if (flameFlag == 1) {
    edgeRisk = fmaxf(edgeRisk, 88.0f);
  }

  float smokeSlopeBonus = clampFloat(emaSmoke.ratePerMin() * 2.5f, 0.0f, 25.0f);
  float predRisk = clampFloat(edgeRisk + smokeSlopeBonus, 0.0f, 100.0f);

  char sensorsJson[170];
  snprintf(
    sensorsJson,
    sizeof(sensorsJson),
    "{\"temperature\":%.1f,\"humidity\":%.1f,\"smoke\":%.1f,\"gas\":%.1f,\"flame\":%d}",
    tempC, humPct, smokeIndex, gasIndex, flameFlag
  );

  char smsText[160];
  snprintf(
    smsText,
    sizeof(smsText),
    "ENVIGUARD WILDFIRE ALERT (FOREST_01): Temp %.1fC, RH %.0f%%, Smoke %.1f, Flame=%d. Risk %.0f%% Pred %.0f%%.",
    tempC, humPct, smokeIndex, flameFlag, edgeRisk, predRisk
  );

  bool urgent = (flameFlag == 1 || smokeIndex >= 65.0f);
  node.publishTelemetry(sensorsJson, edgeRisk, predRisk, smsText, urgent);
}
