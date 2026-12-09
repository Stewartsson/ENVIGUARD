// ============================================================================
// ENVIGUARD NODE 04 — EXTREME HEAT DETECTION (HEAT_01 / hazard: "extreme_heat")
// ============================================================================
// Sensors (Low-Cost + High Sensitivity):
//   1. SHT31 (I2C SDA=21, SCL=22) -> temperature (C), humidity (%), heat_index
//   2. BH1750 (I2C 0x23) or GUVA-S12SD UV (ADC GPIO 34) -> solar_radiation (W/m2)
//   3. DS18B20 Globe Temp Probe (OneWire GPIO 4 + 4.7k pullup) -> radiant thermal load
// Comms: Ai-Thinker Ra-02 LoRa 433MHz (SPI) + SIM7600 4G LTE SMS (UART2)
// GPS  : u-blox NEO-6M GPS (UART1 RX=GPIO 13 <- NEO-6M TXD, 9600 baud)
// Libraries: LoRa, OneWire, DallasTemperature
// ============================================================================

#include <EnviguardNodeLib.h>
#include <OneWire.h>
#include <DallasTemperature.h>

using namespace enviguard;

// ---------------- NODE PINOUT ----------------
static const uint8_t PIN_DS18B20 = 4;    // Black-globe radiant probe (with 4.7k pull-up to 3.3V)
static const uint8_t PIN_UV_ADC = 34;    // Optional GUVA-S12SD UV analog sensor (3.3V)

const char *const ALERT_PHONES[] = {
  "+91XXXXXXXXXX",
};

EnviguardNode node(
  "HEAT_01",
  "extreme_heat",
  3,
  ALERT_PHONES,
  sizeof(ALERT_PHONES) / sizeof(ALERT_PHONES[0]),
  12.97160,
  77.59460
);

OneWire oneWire(PIN_DS18B20);
DallasTemperature dsSensors(&oneWire);
bool bhReady = false;
AdaptiveEma emaTemp, emaHum, emaSolar;

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== ENVIGUARD NODE_04 (HEAT_01 / EXTREME HEAT) ===");

  node.setSmsThresholds(68.0f, 58.0f, 600000UL);
  node.begin();
  bhReady = initBH1750(0x23);
  dsSensors.begin();
}

void loop() {
  node.waitNextFrameSlot(7000);

  // 1. Air Temperature & Relative Humidity (SHT31)
  float airTemp = 30.0f, humPct = 50.0f;
  bool shtOk = readSHT31(airTemp, humPct);

  // 2. Radiant Black-Globe Temp (DS18B20)
  dsSensors.requestTemperatures();
  float globeTemp = dsSensors.getTempCByIndex(0);
  if (globeTemp != DEVICE_DISCONNECTED_C && globeTemp > -20.0f && globeTemp < 85.0f) {
    // Combine dry air + globe radiant warmth when globe probe is present
    airTemp = shtOk ? (0.65f * airTemp + 0.35f * globeTemp) : globeTemp;
  } else if (!shtOk) {
    airTemp = emaTemp.value() > 1.0f ? emaTemp.value() : 30.0f;
  }

  float tempC = emaTemp.update(airTemp);
  float hum = emaHum.update(humPct);
  float heatIdx = computeHeatIndexC(tempC, hum);

  // 3. Solar Irradiance W/m2 (BH1750 lux * 0.0079 + optional GUVA UV check)
  float solarWm2 = 250.0f;
  float lux = 0.0f;
  if (bhReady && readBH1750Lux(lux)) {
    solarWm2 = clampFloat(lux * 0.0079f, 0.0f, 1300.0f);
  } else {
    bhReady = initBH1750(0x23);
    float uvMv = readAdcMilliVoltsMedian(PIN_UV_ADC, 7);
    if (uvMv > 150.0f && uvMv < 2500.0f) {
      solarWm2 = clampFloat((uvMv - 100.0f) * 0.7f, 0.0f, 1200.0f);
    }
  }
  float solar = emaSolar.update(solarWm2);

  // Edge risk aligned with risk_engine.py (temp:26->45, hum:65->20, hi:28->54, solar:300->1000)
  float rT = clampFloat(((tempC - 26.0f) / 19.0f) * 100.0f, 0.0f, 100.0f);
  float rH = clampFloat(((65.0f - hum) / 45.0f) * 100.0f, 0.0f, 100.0f);
  float rHi = clampFloat(((heatIdx - 28.0f) / 26.0f) * 100.0f, 0.0f, 100.0f);
  float rSol = clampFloat(((solar - 300.0f) / 700.0f) * 100.0f, 0.0f, 100.0f);
  float edgeRisk = clampFloat(0.40f * rT + 0.15f * rH + 0.35f * rHi + 0.10f * rSol, 0.0f, 100.0f);

  float predRisk = clampFloat(edgeRisk + clampFloat(emaTemp.ratePerMin() * 6.0f, 0.0f, 20.0f), 0.0f, 100.0f);

  char sensorsJson[175];
  snprintf(
    sensorsJson,
    sizeof(sensorsJson),
    "{\"temperature\":%.1f,\"humidity\":%.1f,\"heat_index\":%.1f,\"solar_radiation\":%.0f}",
    tempC, hum, heatIdx, solar
  );

  char smsText[160];
  snprintf(
    smsText,
    sizeof(smsText),
    "ENVIGUARD HEATWAVE ALERT (HEAT_01): Temp %.1fC, HeatIdx %.1fC, RH %.0f%%, Solar %.0fW/m2. Risk %.0f%% Pred %.0f%%.",
    tempC, heatIdx, hum, solar, edgeRisk, predRisk
  );

  node.publishTelemetry(sensorsJson, edgeRisk, predRisk, smsText, heatIdx >= 48.0f);
}
