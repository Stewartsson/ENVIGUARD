// ============================================================================
// ENVIGUARD NODE 03 — AIR POLLUTION DETECTION (CITY_01 / hazard: "air_pollution")
// ============================================================================
// Sensors (Low-Cost + High Sensitivity):
//   1. PMS5003 Laser Dust Sensor (UART1 RX=32, TX=33, 9600bps) -> pm25, pm10
//   2. MQ-7 Carbon Monoxide (ADC1 GPIO 34 via 10k/20k divider) -> co (ppm)
//   3. MQ-135 Air Quality / NOx (ADC1 GPIO 35 via 10k/20k) + SHT31 (I2C) -> no2, temperature
// Comms: Ai-Thinker Ra-02 LoRa 433MHz (SPI) + SIM7600 4G LTE SMS (UART2)
// GPS  : u-blox NEO-6M GPS (Soft-RX GPIO 13 <- NEO-6M TXD; keeps UART1 on PMS5003)
// ============================================================================

#define USE_SOFT_GPS_SERIAL true
#include <EnviguardNodeLib.h>

using namespace enviguard;

// ---------------- NODE PINOUT ----------------
static const uint8_t PIN_PMS_RX = 32;  // Connect to PMS5003 TXD
static const uint8_t PIN_PMS_TX = 33;  // Connect to PMS5003 RXD
static const uint8_t PIN_MQ7_ADC = 34; // MQ-7 CO via 10k/20k divider
static const uint8_t PIN_MQ135_ADC = 35; // MQ-135 Air Quality via 10k/20k divider

// ---------------- CALIBRATION ----------------
static const float MQ_VCC_MV = 5000.0f;
static const float MQ7_R0_KOHM = 10.0f;
static const float MQ135_R0_KOHM = 76.63f;

const char *const ALERT_PHONES[] = {
  "+91XXXXXXXXXX",
};

EnviguardNode node(
  "CITY_01",
  "air_pollution",
  2,
  ALERT_PHONES,
  sizeof(ALERT_PHONES) / sizeof(ALERT_PHONES[0]),
  13.08270,
  80.27070
);

HardwareSerial pmsSerial(1);
AdaptiveEma emaPm25, emaPm10, emaCo, emaNo2, emaTemp;

bool readPMS5003(float &pm25Out, float &pm10Out) {
  // Drain stale bytes up to frame header 0x42 0x4D
  uint32_t start = millis();
  while (millis() - start < 1400) {
    feedWatchdog();
    if (pmsSerial.available() >= 32) {
      if (pmsSerial.peek() != 0x42) {
        pmsSerial.read();
        continue;
      }
      uint8_t frame[32];
      pmsSerial.readBytes(frame, 32);
      if (frame[0] != 0x42 || frame[1] != 0x4D) continue;

      uint16_t checksum = 0;
      for (uint8_t i = 0; i < 30; i++) checksum += frame[i];
      uint16_t expected = ((uint16_t)frame[30] << 8) | frame[31];
      if (checksum != expected) continue;

      // Bytes 12..13 = PM2.5 atmospheric, Bytes 14..15 = PM10 atmospheric
      pm25Out = (float)(((uint16_t)frame[12] << 8) | frame[13]);
      pm10Out = (float)(((uint16_t)frame[14] << 8) | frame[15]);
      return true;
    }
    delay(20);
  }
  return false;
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== ENVIGUARD NODE_03 (CITY_01 / AIR POLLUTION) ===");

  pmsSerial.begin(9600, SERIAL_8N1, PIN_PMS_RX, PIN_PMS_TX);
  node.setSmsThresholds(70.0f, 60.0f, 600000UL);
  node.begin();
}

void loop() {
  node.waitNextFrameSlot(7000);

  // 1. Laser PM2.5 & PM10
  float pm25Raw = emaPm25.value(), pm10Raw = emaPm10.value();
  if (!readPMS5003(pm25Raw, pm10Raw)) {
    Serial.println("[PMS5003] Frame timeout — using last EMA");
  }
  float pm25 = emaPm25.update(clampFloat(pm25Raw, 0.0f, 999.0f));
  float pm10 = emaPm10.update(clampFloat(pm10Raw, 0.0f, 999.0f));

  // 2. MQ-7 Carbon Monoxide (ppm)
  float mq7Mv = recoverDividedMilliVolts(readAdcMilliVoltsMedian(PIN_MQ7_ADC, 9));
  float coPpm = emaCo.update(clampFloat(
    estimateMQPpm(mq7Mv, MQ_VCC_MV, 10.0f, MQ7_R0_KOHM, 99.04f, -1.518f) * 0.25f,
    0.1f, 50.0f
  ));

  // 3. MQ-135 Toxic Gas / NO2 equivalent (ug/m3 proxy) + optional SHT31 Temp
  float mq135Mv = recoverDividedMilliVolts(readAdcMilliVoltsMedian(PIN_MQ135_ADC, 9));
  float no2Eq = emaNo2.update(clampFloat(
    estimateMQPpm(mq135Mv, MQ_VCC_MV, 10.0f, MQ135_R0_KOHM, 116.6f, -2.769f) * 0.6f,
    5.0f, 400.0f
  ));

  float tRaw = 29.0f, hRaw = 50.0f;
  readSHT31(tRaw, hRaw); // Falls back cleanly if SHT31 omitted
  float tempC = emaTemp.update(tRaw);

  // Edge risk aligned with risk_engine.py (pm25:10->110, pm10:20->210, co:0.3->10, no2:10->160)
  float rPm25 = clampFloat(((pm25 - 10.0f) / 100.0f) * 100.0f, 0.0f, 100.0f);
  float rPm10 = clampFloat(((pm10 - 20.0f) / 190.0f) * 100.0f, 0.0f, 100.0f);
  float rCo = clampFloat(((coPpm - 0.3f) / 9.7f) * 100.0f, 0.0f, 100.0f);
  float rNo2 = clampFloat(((no2Eq - 10.0f) / 150.0f) * 100.0f, 0.0f, 100.0f);
  float edgeRisk = clampFloat(0.42f * rPm25 + 0.26f * rPm10 + 0.16f * rCo + 0.16f * rNo2, 0.0f, 100.0f);

  float predRisk = clampFloat(edgeRisk + clampFloat(emaPm25.ratePerMin() * 2.0f, 0.0f, 22.0f), 0.0f, 100.0f);

  char sensorsJson[175];
  snprintf(
    sensorsJson,
    sizeof(sensorsJson),
    "{\"pm25\":%.1f,\"pm10\":%.1f,\"co\":%.2f,\"no2\":%.1f,\"temperature\":%.1f}",
    pm25, pm10, coPpm, no2Eq, tempC
  );

  char smsText[160];
  snprintf(
    smsText,
    sizeof(smsText),
    "ENVIGUARD AIR ALERT (CITY_01): PM2.5 %.0f, PM10 %.0f, CO %.1fppm, NO2 %.0f. Risk %.0f%% Pred %.0f%%.",
    pm25, pm10, coPpm, no2Eq, edgeRisk, predRisk
  );

  node.publishTelemetry(sensorsJson, edgeRisk, predRisk, smsText, pm25 >= 150.0f);
}
