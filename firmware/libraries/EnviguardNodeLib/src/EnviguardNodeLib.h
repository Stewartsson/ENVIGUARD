#pragma once

#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>
#include <LoRa.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <math.h>
#include <esp_task_wdt.h>
#include <esp_idf_version.h>

// ============================================================================
// ENVIGUARD DEFAULT HARDWARE PINOUT & RF CONFIGURATION (Overridable per node)
// ============================================================================
#ifndef LORA_SCK_PIN
  #define LORA_SCK_PIN 18
#endif
#ifndef LORA_MISO_PIN
  #define LORA_MISO_PIN 19
#endif
#ifndef LORA_MOSI_PIN
  #define LORA_MOSI_PIN 23
#endif
#ifndef LORA_SS_PIN
  #define LORA_SS_PIN 5
#endif
#ifndef LORA_RST_PIN
  #define LORA_RST_PIN 14
#endif
#ifndef LORA_DIO0_PIN
  #define LORA_DIO0_PIN 26
#endif

#ifndef LORA_FREQ_HZ
  #define LORA_FREQ_HZ 433E6
#endif
#ifndef LORA_SYNC_WORD
  #define LORA_SYNC_WORD 0xE7
#endif
#ifndef LORA_SF
  #define LORA_SF 9
#endif
#ifndef LORA_BW_HZ
  #define LORA_BW_HZ 125E3
#endif
#ifndef LORA_TX_POWER
  #define LORA_TX_POWER 17
#endif

#ifndef SIM_RX_PIN
  #define SIM_RX_PIN 16   // Connect to SIM7600 TXD
#endif
#ifndef SIM_TX_PIN
  #define SIM_TX_PIN 17   // Connect to SIM7600 RXD
#endif
#ifndef SIM_PWRKEY_PIN
  #define SIM_PWRKEY_PIN 27 // Optional; set -1 if hardware auto-boots
#endif

#ifndef I2C_SDA_PIN
  #define I2C_SDA_PIN 21
#endif
#ifndef I2C_SCL_PIN
  #define I2C_SCL_PIN 22
#endif
#ifndef STATUS_LED_PIN
  #define STATUS_LED_PIN 2
#endif

#ifndef ENABLE_DIRECT_WIFI_UPLOAD
  #define ENABLE_DIRECT_WIFI_UPLOAD false
#endif

#ifndef DIRECT_WIFI_SSID
  #define DIRECT_WIFI_SSID "YOUR_WIFI_SSID"
#endif
#ifndef DIRECT_WIFI_PASS
  #define DIRECT_WIFI_PASS "YOUR_WIFI_PASSWORD"
#endif
#ifndef FIREBASE_RTDB_URL
  #define FIREBASE_RTDB_URL "https://envi-guard-default-rtdb.asia-southeast1.firebasedatabase.app"
#endif
#ifndef BACKEND_SENSOR_URL
  #define BACKEND_SENSOR_URL "https://enviguard-backend.onrender.com/api/sensor-data"
#endif

namespace enviguard {

inline void feedWatchdog() {
  esp_task_wdt_reset();
}

inline void initWatchdog(uint32_t timeoutSec = 45) {
#if ESP_IDF_VERSION_MAJOR >= 5
  esp_task_wdt_config_t wdtCfg = {
    .timeout_ms = timeoutSec * 1000U,
    .idle_core_mask = 0,
    .trigger_panic = true
  };
  esp_task_wdt_reconfigure(&wdtCfg);
#else
  esp_task_wdt_init(timeoutSec, true);
#endif
  esp_task_wdt_add(NULL);
}

// ============================================================================
// PRECISION SIGNAL CONDITIONING (eFuse ADC1 Median + Divider + MQ Log Curve)
// ============================================================================
inline float clampFloat(float v, float lo, float hi) {
  if (isnan(v) || isinf(v)) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

inline float readAdcMilliVoltsMedian(uint8_t pin, uint8_t samples = 9) {
  if (samples < 1) samples = 1;
  if (samples > 21) samples = 21;
  analogSetPinAttenuation(pin, ADC_11db);

  uint32_t buf[21];
  for (uint8_t i = 0; i < samples; i++) {
    buf[i] = analogReadMilliVolts(pin);
    delay(4);
  }
  for (uint8_t i = 1; i < samples; i++) {
    uint32_t key = buf[i];
    int8_t j = (int8_t)i - 1;
    while (j >= 0 && buf[j] > key) {
      buf[j + 1] = buf[j];
      j--;
    }
    buf[j + 1] = key;
  }
  return (float)buf[samples / 2];
}

// Recover 0..5V sensor output from an ESP32 pin after a rTop / rBottom divider.
// Set rTopOhm = 0.0f if sensor feeds 0..3.3V directly into ESP32 ADC1.
inline float recoverDividedMilliVolts(
  float pinMilliVolts,
  float rTopOhm = 10000.0f,
  float rBottomOhm = 20000.0f
) {
  if (rTopOhm <= 0.0f || rBottomOhm <= 0.0f) return pinMilliVolts;
  return pinMilliVolts * ((rTopOhm + rBottomOhm) / rBottomOhm);
}

// Estimate gas concentration (ppm) using MQ series Rs/R0 power-law curve
inline float estimateMQPpm(
  float sensorMv,
  float vccMv,
  float rlKohm,
  float r0Kohm,
  float curveA,
  float curveB
) {
  float clampedMv = clampFloat(sensorMv, 25.0f, vccMv - 25.0f);
  float rs = ((vccMv - clampedMv) / clampedMv) * rlKohm;
  float ratio = rs / (r0Kohm > 0.01f ? r0Kohm : 10.0f);
  ratio = clampFloat(ratio, 0.02f, 25.0f);
  float ppm = curveA * powf(ratio, curveB);
  return clampFloat(ppm, 0.0f, 10000.0f);
}

class AdaptiveEma {
 public:
  void reset() {
    initialized_ = false;
    prevVal_ = 0.0f;
    ema_ = 0.0f;
    lastMs_ = 0;
    ratePerMin_ = 0.0f;
  }

  float update(float raw) {
    uint32_t now = millis();
    if (!initialized_) {
      initialized_ = true;
      ema_ = raw;
      prevVal_ = raw;
      lastMs_ = now;
      ratePerMin_ = 0.0f;
      return ema_;
    }

    float relDelta = fabsf(raw - ema_) / fmaxf(1.0f, fabsf(ema_));
    float alpha = (relDelta > 0.18f) ? 0.65f : 0.40f;
    float nextEma = alpha * raw + (1.0f - alpha) * ema_;

    float dtMin = (float)(now - lastMs_) / 60000.0f;
    if (dtMin > 0.01f) {
      ratePerMin_ = (nextEma - ema_) / dtMin;
    }
    prevVal_ = ema_;
    ema_ = nextEma;
    lastMs_ = now;
    return ema_;
  }

  float value() const { return ema_; }
  float ratePerMin() const { return ratePerMin_; }

 private:
  bool initialized_ = false;
  float prevVal_ = 0.0f;
  float ema_ = 0.0f;
  uint32_t lastMs_ = 0;
  float ratePerMin_ = 0.0f;
};

// NOAA Steadman/Rothfusz Heat Index in Celsius
inline float computeHeatIndexC(float tempC, float rh) {
  if (tempC < 26.0f) return tempC;
  float tempF = tempC * 1.8f + 32.0f;
  float hiF = -42.379f + 2.04901523f * tempF + 10.14333127f * rh
              - 0.22475541f * tempF * rh - 0.00683783f * tempF * tempF
              - 0.05481717f * rh * rh + 0.00122874f * tempF * tempF * rh
              + 0.00085282f * tempF * rh * rh - 0.00000199f * tempF * tempF * rh * rh;
  float hiC = (hiF - 32.0f) * 5.0f / 9.0f;
  return fmaxf(tempC, hiC);
}

// ============================================================================
// STANDALONE I2C SENSOR DRIVERS (SHT31, BH1750, MPU6050)
// ============================================================================
inline uint8_t sensirionCrc8(const uint8_t *data, size_t len) {
  uint8_t crc = 0xFF;
  for (size_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (uint8_t b = 0; b < 8; b++) {
      crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x31) : (uint8_t)(crc << 1);
    }
  }
  return crc;
}

inline bool readSHT31(float &tempC, float &humidity) {
  const uint8_t addrs[2] = {0x44, 0x45};
  for (uint8_t a = 0; a < 2; a++) {
    Wire.beginTransmission(addrs[a]);
    Wire.write(0x24);
    Wire.write(0x00); // High repeatability, clock stretching disabled
    if (Wire.endTransmission() != 0) continue;

    delay(18);
    if (Wire.requestFrom((int)addrs[a], 6) != 6) continue;
    uint8_t buf[6];
    for (uint8_t i = 0; i < 6; i++) buf[i] = Wire.read();

    if (sensirionCrc8(buf, 2) != buf[2]) continue;
    if (sensirionCrc8(buf + 3, 2) != buf[5]) continue;

    uint16_t rawT = ((uint16_t)buf[0] << 8) | buf[1];
    uint16_t rawH = ((uint16_t)buf[3] << 8) | buf[4];
    tempC = -45.0f + 175.0f * ((float)rawT / 65535.0f);
    humidity = clampFloat(100.0f * ((float)rawH / 65535.0f), 0.0f, 100.0f);
    return true;
  }
  return false;
}

inline bool initBH1750(uint8_t addr = 0x23) {
  Wire.beginTransmission(addr);
  Wire.write(0x01); // Power on
  if (Wire.endTransmission() != 0) return false;
  delay(10);
  Wire.beginTransmission(addr);
  Wire.write(0x10); // Continuous High-Res Mode (1 lx)
  return Wire.endTransmission() == 0;
}

inline bool readBH1750Lux(float &luxOut, uint8_t addr = 0x23) {
  if (Wire.requestFrom((int)addr, 2) != 2) return false;
  uint16_t raw = ((uint16_t)Wire.read() << 8) | Wire.read();
  luxOut = (float)raw / 1.2f;
  return true;
}

inline bool initMPU6050(uint8_t addr = 0x68) {
  Wire.beginTransmission(addr);
  Wire.write(0x6B); // PWR_MGMT_1
  Wire.write(0x00); // Wake up
  if (Wire.endTransmission() != 0) return false;
  delay(30);
  Wire.beginTransmission(addr);
  Wire.write(0x1C); // ACCEL_CONFIG
  Wire.write(0x00); // +-2g for max tilt & tremor sensitivity
  return Wire.endTransmission() == 0;
}

inline bool sampleMPU6050(
  float &pitchDeg,
  float &rollDeg,
  float &vibScore,
  uint8_t samples = 25,
  uint8_t addr = 0x68
) {
  float sumAx = 0.0f, sumAy = 0.0f, sumAz = 0.0f;
  float mags[30];
  if (samples > 30) samples = 30;
  if (samples < 5) samples = 5;

  float sumMag = 0.0f;
  uint8_t okCount = 0;

  for (uint8_t i = 0; i < samples; i++) {
    Wire.beginTransmission(addr);
    Wire.write(0x3B);
    if (Wire.endTransmission(false) != 0) continue;
    if (Wire.requestFrom((int)addr, 6) != 6) continue;

    int16_t rawX = (Wire.read() << 8) | Wire.read();
    int16_t rawY = (Wire.read() << 8) | Wire.read();
    int16_t rawZ = (Wire.read() << 8) | Wire.read();

    float ax = (float)rawX / 16384.0f;
    float ay = (float)rawY / 16384.0f;
    float az = (float)rawZ / 16384.0f;
    float m = sqrtf(ax * ax + ay * ay + az * az);

    sumAx += ax;
    sumAy += ay;
    sumAz += az;
    mags[okCount++] = m;
    sumMag += m;
    delay(8);
  }

  if (okCount < 3) return false;
  float meanAx = sumAx / okCount;
  float meanAy = sumAy / okCount;
  float meanAz = sumAz / okCount;
  float meanMag = sumMag / okCount;

  pitchDeg = atan2f(-meanAx, sqrtf(meanAy * meanAy + meanAz * meanAz)) * 57.29578f;
  rollDeg = atan2f(meanAy, meanAz) * 57.29578f;

  float var = 0.0f;
  for (uint8_t i = 0; i < okCount; i++) {
    float diff = mags[i] - meanMag;
    var += diff * diff;
  }
  float rmsG = sqrtf(var / okCount);
  // Remove static ~0.005g MPU noise floor and scale into ENVIGUARD 0..40 range
  float cleanG = fmaxf(0.0f, rmsG - 0.006f);
  vibScore = clampFloat(cleanG * 180.0f, 0.0f, 50.0f);
  return true;
}

// ============================================================================
// SIM7600 4G LTE SMS ENGINE (UART2 + Auto-Baud + Non-Blocking Cooldown)
// ============================================================================
class Sim7600Sms {
 public:
  bool begin() {
    if (SIM_PWRKEY_PIN >= 0) {
      pinMode(SIM_PWRKEY_PIN, OUTPUT);
      digitalWrite(SIM_PWRKEY_PIN, LOW);
      delay(50);
    }

    const uint32_t bauds[2] = {115200, 9600};
    for (uint8_t b = 0; b < 2; b++) {
      simSerial_.begin(bauds[b], SERIAL_8N1, SIM_RX_PIN, SIM_TX_PIN);
      delay(200);
      if (sendAT("AT", "OK", 1000)) {
        ready_ = true;
        Serial.printf("[SIM7600] Modem linked at %lu baud\n", (unsigned long)bauds[b]);
        break;
      }
    }

    if (!ready_ && SIM_PWRKEY_PIN >= 0) {
      Serial.println("[SIM7600] Pulsing PWRKEY...");
      digitalWrite(SIM_PWRKEY_PIN, HIGH);
      delay(600);
      digitalWrite(SIM_PWRKEY_PIN, LOW);
      delay(2500);
      simSerial_.begin(115200, SERIAL_8N1, SIM_RX_PIN, SIM_TX_PIN);
      if (sendAT("AT", "OK", 1500)) {
        ready_ = true;
      }
    }

    if (!ready_) {
      Serial.println("[SIM7600] Modem not detected yet — will retry on alerts.");
      return false;
    }

    sendAT("ATE0", "OK", 800);
    sendAT("AT+CPIN?", "READY", 1500);
    sendAT("AT+CREG?", "0,", 1500);
    sendAT("AT+CMGF=1", "OK", 1000);
    sendAT("AT+CSCS=\"GSM\"", "OK", 1000);
    return true;
  }

  bool isReady() const { return ready_; }

  bool sendSms(const char *phoneNumber, const char *message) {
    if (!phoneNumber || strlen(phoneNumber) < 8 || strchr(phoneNumber, 'X') != nullptr) {
      Serial.println("[SIM7600] Skipping SMS — configure real ALERT_PHONES first.");
      return false;
    }
    if (!ready_ && !begin()) {
      return false;
    }

    sendAT("AT+CMGF=1", "OK", 800);
    while (simSerial_.available()) simSerial_.read();

    simSerial_.print("AT+CMGS=\"");
    simSerial_.print(phoneNumber);
    simSerial_.println("\"");

    if (!waitForToken(">", 4000)) {
      Serial.println("[SIM7600] Did not receive SMS prompt '>'");
      simSerial_.write(27); // ESC abort
      return false;
    }

    simSerial_.print(message);
    delay(100);
    simSerial_.write(26); // CTRL+Z send

    bool ok = waitForToken("+CMGS:", 12000);
    Serial.printf("[SIM7600] SMS -> %s : %s\n", phoneNumber, ok ? "SENT" : "FAILED");
    return ok;
  }

  uint8_t sendSmsBatch(const char *const phones[], size_t count, const char *message) {
    uint8_t sent = 0;
    for (size_t i = 0; i < count; i++) {
      feedWatchdog();
      if (sendSms(phones[i], message)) {
        sent++;
      }
      delay(400);
    }
    return sent;
  }

 private:
  HardwareSerial simSerial_{2};
  bool ready_ = false;

  bool waitForToken(const char *token, uint32_t timeoutMs) {
    uint32_t start = millis();
    String resp;
    while (millis() - start < timeoutMs) {
      feedWatchdog();
      while (simSerial_.available()) {
        resp += (char)simSerial_.read();
        if (resp.indexOf(token) >= 0) return true;
        if (resp.indexOf("ERROR") >= 0) return false;
      }
      delay(15);
    }
    return false;
  }

  bool sendAT(const char *cmd, const char *expected, uint32_t timeoutMs) {
    while (simSerial_.available()) simSerial_.read();
    simSerial_.println(cmd);
    return waitForToken(expected, timeoutMs);
  }
};

// ============================================================================
// MAIN ENVIGUARD NODE RUNTIME (LoRa Ra-02 + SIM7600 SMS + Optional Wi-Fi Sync)
// ============================================================================
class EnviguardNode {
 public:
  EnviguardNode(
    const char *nodeId,
    const char *hazardKey,
    uint8_t slotIndex,
    const char *const *alertPhones,
    size_t phoneCount
  )
    : nodeId_(nodeId),
      hazardKey_(hazardKey),
      slotIndex_(slotIndex),
      alertPhones_(alertPhones),
      phoneCount_(phoneCount) {}

  void begin() {
    pinMode(STATUS_LED_PIN, OUTPUT);
    digitalWrite(STATUS_LED_PIN, LOW);

    Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
    Wire.setClock(100000);

    SPI.begin(LORA_SCK_PIN, LORA_MISO_PIN, LORA_MOSI_PIN, LORA_SS_PIN);
    LoRa.setPins(LORA_SS_PIN, LORA_RST_PIN, LORA_DIO0_PIN);

    if (LoRa.begin((long)LORA_FREQ_HZ)) {
      LoRa.setSpreadingFactor(LORA_SF);
      LoRa.setSignalBandwidth((long)LORA_BW_HZ);
      LoRa.setCodingRate4(5);
      LoRa.setSyncWord(LORA_SYNC_WORD);
      LoRa.setTxPower(LORA_TX_POWER);
      LoRa.enableCrc();
      loraReady_ = true;
      Serial.printf("[LoRa Ra-02] Ready at 433MHz (Sync=0x%02X, Slot=%u)\n",
                    LORA_SYNC_WORD, slotIndex_);
    } else {
      Serial.println("[LoRa Ra-02] Init FAILED — verify 3.3V, SPI pins, and antenna.");
    }

    sms_.begin();

    if (ENABLE_DIRECT_WIFI_UPLOAD) {
      connectWifiIfNeeded();
    }

    initWatchdog(45);
  }

  // Stagger field nodes cleanly across a 7-second cycle to avoid 433 MHz collisions
  void waitNextFrameSlot(uint32_t frameMs = 7000) {
    uint32_t waitMs = frameMs;
    if (!firstSlotDone_) {
      firstSlotDone_ = true;
      waitMs = 400U + (uint32_t)(slotIndex_ % 7) * 900U;
    } else {
      uint32_t elapsed = millis() - lastFrameStart_;
      waitMs = (frameMs > elapsed) ? (frameMs - elapsed) : 100U;
    }

    uint32_t stepStart = millis();
    while (millis() - stepStart < waitMs) {
      feedWatchdog();
      delay(50);
    }
    lastFrameStart_ = millis();
  }

  bool publishTelemetry(
    const char *sensorsJsonObj,
    float edgeRisk,
    float predRisk,
    const char *smsMessage,
    bool immediateSmsOverride = false
  ) {
    feedWatchdog();
    seq_++;

    // Compact JSON payload compatible with Gateway LoRa parser (max ~240 bytes)
    char loraPayload[250];
    int len = snprintf(
      loraPayload,
      sizeof(loraPayload),
      "{\"k\":\"%s\",\"n\":\"%s\",\"q\":%lu,\"r\":%.1f,\"p\":%.1f,\"s\":%s}",
      hazardKey_,
      nodeId_,
      (unsigned long)seq_,
      edgeRisk,
      predRisk,
      sensorsJsonObj
    );

    bool ok = false;
    if (loraReady_ && len > 0 && len < (int)sizeof(loraPayload)) {
      digitalWrite(STATUS_LED_PIN, HIGH);
      LoRa.beginPacket();
      LoRa.print(loraPayload);
      ok = (LoRa.endPacket() == 1);
      digitalWrite(STATUS_LED_PIN, LOW);
      Serial.printf("[%s] LoRa TX #%lu (%d bytes) -> %s | Risk=%.1f%% Pred=%.1f%%\n",
                    nodeId_, (unsigned long)seq_, len, ok ? "OK" : "ERR", edgeRisk, predRisk);
    } else {
      Serial.printf("[%s] Payload skipped/oversized (%d bytes), LoRa=%d\n",
                    nodeId_, len, (int)loraReady_);
    }

    // Edge Early-Warning & Debounced SIM7600 4G SMS Trigger
    if (immediateSmsOverride || edgeRisk >= smsAlertRisk_ || predRisk >= smsEarlyRisk_) {
      consecDanger_++;
    } else {
      consecDanger_ = 0;
    }

    bool shouldSendSms =
      (immediateSmsOverride && (millis() - lastSmsMs_ > smsCooldownMs_ || lastSmsMs_ == 0)) ||
      (consecDanger_ >= 2 && (millis() - lastSmsMs_ > smsCooldownMs_ || lastSmsMs_ == 0));

    if (shouldSendSms && smsMessage && phoneCount_ > 0) {
      Serial.printf("[%s] Triggering SIM7600 4G SMS alert...\n", nodeId_);
      uint8_t sent = sms_.sendSmsBatch(alertPhones_, phoneCount_, smsMessage);
      if (sent > 0) {
        lastSmsMs_ = millis();
      }
    }

    // Optional Wi-Fi direct cloud push if tested without central LoRa Gateway
    if (ENABLE_DIRECT_WIFI_UPLOAD) {
      pushDirectWifi(sensorsJsonObj, edgeRisk, predRisk);
    }

    return ok;
  }

  void setSmsThresholds(float alertRisk, float earlyRisk, uint32_t cooldownMs = 600000UL) {
    smsAlertRisk_ = alertRisk;
    smsEarlyRisk_ = earlyRisk;
    smsCooldownMs_ = cooldownMs;
  }

 private:
  const char *nodeId_;
  const char *hazardKey_;
  uint8_t slotIndex_;
  const char *const *alertPhones_;
  size_t phoneCount_;

  Sim7600Sms sms_;
  bool loraReady_ = false;
  bool firstSlotDone_ = false;
  uint32_t seq_ = 0;
  uint32_t lastFrameStart_ = 0;
  uint8_t consecDanger_ = 0;
  uint32_t lastSmsMs_ = 0;
  float smsAlertRisk_ = 65.0f;
  float smsEarlyRisk_ = 55.0f;
  uint32_t smsCooldownMs_ = 600000UL;

  void connectWifiIfNeeded() {
    if (WiFi.status() == WL_CONNECTED) return;
    WiFi.mode(WIFI_STA);
    WiFi.begin(DIRECT_WIFI_SSID, DIRECT_WIFI_PASS);
    uint32_t start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < 8000) {
      feedWatchdog();
      delay(250);
    }
  }

  void pushDirectWifi(const char *sensorsJsonObj, float edgeRisk, float predRisk) {
    connectWifiIfNeeded();
    if (WiFi.status() != WL_CONNECTED) return;

    WiFiClientSecure client;
    client.setInsecure();
    HTTPClient http;

    // 1. Update Firebase RTDB /hazards/{hazardKey}
    String rtdbUrl = String(FIREBASE_RTDB_URL) + "/hazards/" + hazardKey_ + ".json";
    if (http.begin(client, rtdbUrl)) {
      http.addHeader("Content-Type", "application/json");
      char body[420];
      const char *sev = (edgeRisk >= 80.0f) ? "CRITICAL" :
                        (edgeRisk >= 60.0f) ? "HIGH" :
                        (edgeRisk >= 35.0f) ? "WARNING" : "SAFE";
      snprintf(
        body,
        sizeof(body),
        "{\"node\":\"%s\",\"hazard\":\"%s\",\"risk\":%.1f,\"predicted_risk\":%.1f,\"severity\":\"%s\",\"status\":\"LIVE\",\"sensors\":%s}",
        nodeId_, hazardKey_, edgeRisk, predRisk, sev, sensorsJsonObj
      );
      http.PATCH((uint8_t *)body, strlen(body));
      http.end();
    }

    // 2. Also post directly to FastAPI ingestion endpoint
    if (http.begin(client, BACKEND_SENSOR_URL)) {
      http.addHeader("Content-Type", "application/json");
      char apiBody[420];
      snprintf(
        apiBody,
        sizeof(apiBody),
        "{\"node\":\"%s\",\"hazard\":\"%s\",\"data_source\":\"esp32_direct\",\"sensors\":%s}",
        nodeId_, hazardKey_, sensorsJsonObj
      );
      http.POST((uint8_t *)apiBody, strlen(apiBody));
      http.end();
    }
  }
};

} // namespace enviguard
