// ============================================================================
// ENVIGUARD NODE 06 — CHEMICAL LEAK DETECTION (INDUSTRY_01 / hazard: "chemical_leak")
// ============================================================================
// Sensors (Low-Cost + High Sensitivity):
//   1. MQ-5 or MQ-6 LPG/Combustible Gas (ADC1 GPIO 34 via 10k/20k 5V divider) -> gas
//   2. MQ-138 Formaldehyde/VOC/Solvent (ADC1 GPIO 35 via 10k/20k divider) -> voc
//   3. MQ-7 Carbon Monoxide (ADC1 GPIO 32 via 10k/20k divider) + SHT31 (I2C) -> co, temp, humidity
// Comms: Ai-Thinker Ra-02 LoRa 433MHz (SPI) + SIM7600 4G LTE SMS (UART2)
// GPS  : u-blox NEO-6M GPS (UART1 RX=GPIO 13 <- NEO-6M TXD, 9600 baud)
// ============================================================================

#include <EnviguardNodeLib.h>

using namespace enviguard;

// ---------------- NODE PINOUT ----------------
static const uint8_t PIN_MQ6_ADC = 34;    // MQ-5 / MQ-6 via 10k/20k voltage divider
static const uint8_t PIN_MQ138_ADC = 35;  // MQ-138 VOC via 10k/20k voltage divider
static const uint8_t PIN_MQ7_ADC = 32;    // MQ-7 CO via 10k/20k voltage divider

// ---------------- CALIBRATION ----------------
static const float MQ_VCC_MV = 5000.0f;
static const float MQ6_R0_KOHM = 10.0f;
static const float MQ138_R0_KOHM = 20.0f;
static const float MQ7_R0_KOHM = 10.0f;

const char *const ALERT_PHONES[] = {
  "+91XXXXXXXXXX",
};

EnviguardNode node(
  "INDUSTRY_01",
  "chemical_leak",
  5,
  ALERT_PHONES,
  sizeof(ALERT_PHONES) / sizeof(ALERT_PHONES[0]),
  11.58000,
  79.50000
);

AdaptiveEma emaGas, emaVoc, emaCo, emaTemp, emaHum;

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== ENVIGUARD NODE_06 (INDUSTRY_01 / CHEMICAL LEAK) ===");

  node.setSmsThresholds(58.0f, 48.0f, 600000UL);
  node.begin();
}

void loop() {
  node.waitNextFrameSlot(7000);

  // 1. Combustible / LPG Leak Gas (MQ-5/MQ-6)
  float mq6Mv = recoverDividedMilliVolts(readAdcMilliVoltsMedian(PIN_MQ6_ADC, 9));
  float gasPpm = estimateMQPpm(mq6Mv, MQ_VCC_MV, 10.0f, MQ6_R0_KOHM, 1009.2f, -2.35f);
  float gasScaled = emaGas.update(clampFloat(gasPpm * 0.12f, 0.0f, 300.0f));

  // 2. Industrial Solvents / VOC (MQ-138)
  float mq138Mv = recoverDividedMilliVolts(readAdcMilliVoltsMedian(PIN_MQ138_ADC, 9));
  float vocPpm = estimateMQPpm(mq138Mv, MQ_VCC_MV, 10.0f, MQ138_R0_KOHM, 110.47f, -2.06f);
  float vocScaled = emaVoc.update(clampFloat(vocPpm * 0.35f, 0.0f, 400.0f));

  // 3. Carbon Monoxide (MQ-7) + SHT31 Temp/Humidity compensation
  float mq7Mv = recoverDividedMilliVolts(readAdcMilliVoltsMedian(PIN_MQ7_ADC, 9));
  float coPpm = emaCo.update(clampFloat(
    estimateMQPpm(mq7Mv, MQ_VCC_MV, 10.0f, MQ7_R0_KOHM, 99.04f, -1.518f) * 0.25f,
    0.1f, 80.0f
  ));

  float tRaw = 28.0f, hRaw = 52.0f;
  readSHT31(tRaw, hRaw);
  float tempC = emaTemp.update(tRaw);
  float humPct = emaHum.update(hRaw);

  // Edge risk aligned with risk_engine.py (gas:3->55, voc:5->95, co:0.5->10)
  float rGas = clampFloat(((gasScaled - 3.0f) / 52.0f) * 100.0f, 0.0f, 100.0f);
  float rVoc = clampFloat(((vocScaled - 5.0f) / 90.0f) * 100.0f, 0.0f, 100.0f);
  float rCo = clampFloat(((coPpm - 0.5f) / 9.5f) * 100.0f, 0.0f, 100.0f);
  float edgeRisk = clampFloat(0.45f * rGas + 0.35f * rVoc + 0.20f * rCo, 0.0f, 100.0f);

  float leakSlope = clampFloat(
    fmaxf(emaGas.ratePerMin() * 2.5f, emaVoc.ratePerMin() * 1.8f),
    0.0f, 25.0f
  );
  float predRisk = clampFloat(edgeRisk + leakSlope, 0.0f, 100.0f);

  char sensorsJson[175];
  snprintf(
    sensorsJson,
    sizeof(sensorsJson),
    "{\"gas\":%.1f,\"voc\":%.1f,\"co\":%.2f,\"temperature\":%.1f,\"humidity\":%.1f}",
    gasScaled, vocScaled, coPpm, tempC, humPct
  );

  char smsText[160];
  snprintf(
    smsText,
    sizeof(smsText),
    "ENVIGUARD CHEMICAL LEAK (INDUSTRY_01): Gas %.1f, VOC %.1f, CO %.1fppm. Risk %.0f%% Pred %.0f%%.",
    gasScaled, vocScaled, coPpm, edgeRisk, predRisk
  );

  bool urgent = (gasScaled >= 55.0f || vocScaled >= 95.0f || coPpm >= 10.0f);
  node.publishTelemetry(sensorsJson, edgeRisk, predRisk, smsText, urgent);
}
