// ============================================================================
// ENVIGUARD NODE 07 — WATER QUALITY DETECTION (WATER_01 / hazard: "water_quality")
// ============================================================================
// Sensors (Low-Cost + High Sensitivity):
//   1. PH-4502C + E-201-C BNC Probe (ADC1 GPIO 34 via 10k/20k divider) -> ph
//   2. Analog TDS Meter v1.0 (ADC1 GPIO 35, 3.3V powered) -> tds (ppm)
//   3. Optical Turbidity Probe (ADC1 GPIO 32 via 10k/20k divider) -> turbidity (NTU)
//   4. DS18B20 Waterproof Temp Probe (OneWire GPIO 4 + 4.7k pullup) -> temperature (C)
// Comms: Ai-Thinker Ra-02 LoRa 433MHz (SPI) + SIM7600 4G LTE SMS (UART2)
// GPS  : u-blox NEO-6M GPS (UART1 RX=GPIO 13 <- NEO-6M TXD, 9600 baud)
// Libraries: LoRa, OneWire, DallasTemperature
// ============================================================================

#include <EnviguardNodeLib.h>
#include <OneWire.h>
#include <DallasTemperature.h>

using namespace enviguard;

// ---------------- NODE PINOUT ----------------
static const uint8_t PIN_PH_ADC = 34;     // PH-4502C PO via 10k/20k divider (ADC1)
static const uint8_t PIN_TDS_ADC = 35;    // Analog TDS v1.0 powered from 3.3V (ADC1)
static const uint8_t PIN_TURB_ADC = 32;   // Turbidity AO via 10k/20k divider (ADC1)
static const uint8_t PIN_DS18B20 = 4;     // Waterproof temperature probe (4.7k pullup to 3.3V)

// ---------------- CALIBRATION CONSTANTS ----------------
// Measure PH-4502C PO output (via divider) in pH 7.00 buffer, adjust neutral mV:
static const float PH_NEUTRAL_MV = 2500.0f; // Sensor output at pH 7.0 (on 5V module before divider)
static const float PH_MV_PER_UNIT = 167.0f; // Adjust slope after pH 4.01 & pH 7.00 buffer calibration
static const float TURB_CLEAR_MV = 4100.0f; // Voltage in clear distilled/tap water (mV)
static const float TURB_MUD_MV = 2400.0f;   // Voltage in heavy 100+ NTU water (mV)

const char *const ALERT_PHONES[] = {
  "+91XXXXXXXXXX",
};

EnviguardNode node(
  "WATER_01",
  "water_quality",
  6,
  ALERT_PHONES,
  sizeof(ALERT_PHONES) / sizeof(ALERT_PHONES[0]),
  10.62000,
  77.65000
);

OneWire oneWire(PIN_DS18B20);
DallasTemperature dsSensors(&oneWire);
AdaptiveEma emaPh, emaTds, emaTurb, emaTemp;

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== ENVIGUARD NODE_07 (WATER_01 / WATER QUALITY) ===");

  node.setSmsThresholds(62.0f, 52.0f, 600000UL);
  node.begin();
  dsSensors.begin();
}

void loop() {
  node.waitNextFrameSlot(7000);

  // 1. Water Temperature (DS18B20)
  dsSensors.requestTemperatures();
  float rawTemp = dsSensors.getTempCByIndex(0);
  if (rawTemp == DEVICE_DISCONNECTED_C || rawTemp < -5.0f || rawTemp > 85.0f) {
    rawTemp = emaTemp.value() > 1.0f ? emaTemp.value() : 25.0f;
  }
  float waterTemp = emaTemp.update(rawTemp);
  float tempComp = 1.0f + 0.02f * (waterTemp - 25.0f);

  // 2. pH Probe (PH-4502C)
  float phSensorMv = recoverDividedMilliVolts(readAdcMilliVoltsMedian(PIN_PH_ADC, 11));
  float phRaw = 7.0f + ((PH_NEUTRAL_MV - phSensorMv) / PH_MV_PER_UNIT);
  float phVal = emaPh.update(clampFloat(phRaw, 0.5f, 13.8f));

  // 3. Temperature-Compensated TDS (ppm) on 3.3V rail
  float tdsVolts = readAdcMilliVoltsMedian(PIN_TDS_ADC, 11) / 1000.0f;
  float compVolts = tdsVolts / fmaxf(0.5f, tempComp);
  float tdsRaw = (133.42f * powf(compVolts, 3.0f) - 255.86f * powf(compVolts, 2.0f) + 857.39f * compVolts) * 0.5f;
  float tdsVal = emaTds.update(clampFloat(tdsRaw, 0.0f, 3000.0f));

  // 4. Optical Turbidity (NTU proxy)
  float turbSensorMv = recoverDividedMilliVolts(readAdcMilliVoltsMedian(PIN_TURB_ADC, 11));
  float turbRatio = (TURB_CLEAR_MV - turbSensorMv) / (TURB_CLEAR_MV - TURB_MUD_MV);
  float turbRaw = clampFloat(turbRatio * 80.0f, 0.0f, 300.0f);
  float turbVal = emaTurb.update(turbRaw);

  // Edge risk aligned with risk_engine.py (neutral pH=7.0 -> alarm <5.0 or >9.0, turb:2->50, tds:200->1000)
  float phDevRisk = clampFloat((fabsf(phVal - 7.0f) / 3.0f) * 100.0f, 0.0f, 100.0f);
  float turbRisk = clampFloat(((turbVal - 2.0f) / 48.0f) * 100.0f, 0.0f, 100.0f);
  float tdsRisk = clampFloat(((tdsVal - 200.0f) / 800.0f) * 100.0f, 0.0f, 100.0f);
  float tempRisk = clampFloat(((waterTemp - 26.0f) / 14.0f) * 100.0f, 0.0f, 100.0f);
  float edgeRisk = clampFloat(0.35f * phDevRisk + 0.30f * turbRisk + 0.25f * tdsRisk + 0.10f * tempRisk, 0.0f, 100.0f);

  float contamSlope = clampFloat(
    fmaxf(emaTurb.ratePerMin() * 3.0f, emaTds.ratePerMin() * 0.15f),
    0.0f, 22.0f
  );
  float predRisk = clampFloat(edgeRisk + contamSlope, 0.0f, 100.0f);

  char sensorsJson[175];
  snprintf(
    sensorsJson,
    sizeof(sensorsJson),
    "{\"ph\":%.2f,\"turbidity\":%.1f,\"tds\":%.0f,\"temperature\":%.1f}",
    phVal, turbVal, tdsVal, waterTemp
  );

  char smsText[160];
  snprintf(
    smsText,
    sizeof(smsText),
    "ENVIGUARD WATER ALERT (WATER_01): pH %.2f, Turb %.1fNTU, TDS %.0fppm, Temp %.1fC. Risk %.0f%% Pred %.0f%%.",
    phVal, turbVal, tdsVal, waterTemp, edgeRisk, predRisk
  );

  bool urgent = (phVal <= 4.5f || phVal >= 9.5f || turbVal >= 55.0f || tdsVal >= 1100.0f);
  node.publishTelemetry(sensorsJson, edgeRisk, predRisk, smsText, urgent);
}
