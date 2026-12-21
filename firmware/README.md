# ENVIGUARD AI — 7-Node ESP32 Hardware Firmware (LoRa Ra-02 + SIM7600 4G SMS + NEO-6M GPS)

Complete Arduino/ESP32 firmware for all **7 multi-hazard sensing nodes** and **1 central LoRa-to-Firebase gateway**, tuned for high sensitivity, signal smoothing (eFuse ADC1 median + adaptive EMA + slope forecast), **u-blox NEO-6M GPS live positioning**, long-range 433 MHz LoRa telemetry, and automatic **SIM7600 4G LTE SMS** alerts with Google Maps coordinates.

---

## 1. Architecture Overview

```
[7 Field Nodes: ESP32 + 2-3 Sensors + SIM7600 4G SMS + Ai-Thinker Ra-02]
       │                                      │
       │ (On high risk / rising trend)        │ (Every ~7s staggered slot over 433 MHz LoRa)
       ▼                                      ▼
 [Direct 4G SMS Alerts]            [Central Gateway: ESP32 + Ra-02 on Wi-Fi]
  to local responders                         │
                                              ├──> Firebase RTDB (/hazards/{hazard_key} & /system)
                                              └──> FastAPI Backend (/api/sensor-data) -> AI + Dashboard
```

- **Why a Central LoRa Gateway + Field SIM7600**: Field nodes sit far from Wi-Fi (forests, rivers, hillsides). High-frequency telemetry travels free over **433 MHz LoRa (`Ai-Thinker Ra-02`)**, while each node keeps its **SIM7600 4G** modem ready for direct local SMS alerts (and any field node can also set `ENABLE_DIRECT_WIFI_UPLOAD true` for single-node Wi-Fi bench testing).

---

## 2. Firmware Directory Layout

| Folder | Target Node / Hazard | Canonical ID |
| :--- | :--- | :--- |
| [`libraries/EnviguardNodeLib`](libraries/EnviguardNodeLib/src/EnviguardNodeLib.h) | Shared LoRa Ra-02, SIM7600 SMS, NEO-6M GPS (`$GPRMC`/`$GPGGA`), ADC median, EMA, I2C drivers | *(Shared Library)* |
| [`node_01_flood`](node_01_flood/node_01_flood.ino) | Flood Detection (`JSN-SR04T`, `YL-83`/Tipping Bucket, `Capacitive Soil`) | `RIVER_01` (`flood`) |
| [`node_02_forest_fire`](node_02_forest_fire/node_02_forest_fire.ino) | Forest Fire (`SHT31`, `MQ-2`, `IR Flame`) | `FOREST_01` (`forest_fire`) |
| [`node_03_air_pollution`](node_03_air_pollution/node_03_air_pollution.ino) | Air Pollution (`PMS5003`, `MQ-7`, `MQ-135`, optional `SHT31`) | `CITY_01` (`air_pollution`) |
| [`node_04_extreme_heat`](node_04_extreme_heat/node_04_extreme_heat.ino) | Extreme Heat (`SHT31`, `BH1750` / `GUVA`, `DS18B20` globe) | `HEAT_01` (`extreme_heat`) |
| [`node_05_landslide`](node_05_landslide/node_05_landslide.ino) | Landslide (`MPU6050` tilt+vib, `Capacitive Soil`, `YL-83`, optional `SW-420`) | `HILL_01` (`landslide`) |
| [`node_06_chemical_leak`](node_06_chemical_leak/node_06_chemical_leak.ino) | Chemical Leak (`MQ-5/6`, `MQ-138` VOC, `MQ-7`, optional `SHT31`) | `INDUSTRY_01` (`chemical_leak`) |
| [`node_07_water_quality`](node_07_water_quality/node_07_water_quality.ino) | Water Quality (`PH-4502C`, `TDS v1.0`, `Turbidity`, `DS18B20`) | `WATER_01` (`water_quality`) |
| [`gateway_lora_firebase`](gateway_lora_firebase/gateway_lora_firebase.ino) | Central LoRa Ra-02 -> Wi-Fi -> Firebase RTDB & FastAPI Gateway | *(Base Station)* |

---

## 3. Common Wiring & Critical Hardware Rules

### A. Shared Comms Pinout (All Nodes & Gateway)
| Module | Pin / Signal | ESP32 GPIO | Notes |
| :--- | :--- | :--- | :--- |
| **Ai-Thinker Ra-02 (433MHz)** | `VCC` | **3.3V** | **NEVER connect 5V!** Always connect 433MHz antenna before powering on. |
| **Ai-Thinker Ra-02** | `GND` | `GND` | Common ground with battery & ESP32 |
| **Ai-Thinker Ra-02** | `SCK` / `MISO` / `MOSI` | `18` / `19` / `23` | VSPI bus |
| **Ai-Thinker Ra-02** | `NSS` / `RST` / `DIO0` | `5` / `14` / `26` | Chip select, reset, interrupt |
| **SIM7600 4G LTE** | `VCC` / `GND` | **3.7V–4.2V (2A)** | Power from battery/buck + **`1000µF` capacitor** (NOT ESP32 3.3V pin!) |
| **SIM7600 4G LTE** | `TXD` / `RXD` | `GPIO 16` / `GPIO 17` | ESP32 `RX2=16`, `TX2=17` (check logic level shifter if 1.8V-only breakout; 3.3V-tolerant boards wire direct) |
| **SIM7600 4G LTE** | `PWRKEY` | `GPIO 27` | Optional auto-power pulse (`SIM_PWRKEY_PIN -1` if self-booting) |
| **u-blox NEO-6M GPS** | `VCC` / `GND` | **3.3V** (or 5V Vin) / `GND` | Attach ceramic GPS patch antenna & test near window/outdoors for satellite fix |
| **u-blox NEO-6M GPS** | `TXD` | **GPIO 13** *(All 7 nodes)* | Hardware `UART1` on Nodes 1,2,4,5,6,7; soft-RX timing window on Node 3 (`PMS5003` keeps `UART1` `32/33`) |
| **u-blox NEO-6M GPS** | `RXD` | *(Unconnected)* | Optional (`GPS_TX_PIN -1`; NEO-6M streams 9600 baud NMEA automatically on boot) |
| **I2C Bus (`SHT31`/`BH1750`/`MPU6050`)** | `SDA` / `SCL` | `GPIO 21` / `GPIO 22` | `3.3V` power |

> [!NOTE]
> - **NEO-6M GPS Positioning & Indoors Fallback**: While searching for satellites indoors (`gps_fix: false`), each node preserves its registered site coordinates on the Tactical Map and sends `"Base"` site coordinates in SMS alerts. Once locked outdoors (`gps_fix: true`), live `latitude`/`longitude` and satellite counts (`sv`) update the Firebase RTDB, Live Map, and SMS `https://maps.google.com/?q=lat,lng` links automatically.
> - **Node 1 Optional Rain Pulse**: Moved from `GPIO 13` to **`GPIO 32`** so **`GPIO 13`** is cleanly reserved for NEO-6M `TXD` across all 7 nodes.

### B. 5V Analog Sensor Divider (CRITICAL for ESP32!)
ESP32 GPIOs are **3.3V maximum**. For `MQ-2`, `MQ-5/6`, `MQ-7`, `MQ-135`, `MQ-138`, `PH-4502C`, `Turbidity`, and `5V JSN-SR04T ECHO`:

```
5V Sensor AO ──[ 10 kΩ ]──┬──> ESP32 ADC1 Pin (max 3.33V)
                          │
                       [20 kΩ]
                          │
                         GND
```

- **Always use ADC1 pins (`GPIO 32, 33, 34, 35, 36, 39`)** — ADC2 pins cannot read analog inputs reliably when Wi-Fi is active.
- **`Capacitive Soil Moisture v1.2/v2.0`** and **`Analog TDS v1.0`** run safely at **3.3V** directly with no divider needed.
- **`DS18B20`** (`GPIO 4`, Nodes 4 & 7) needs a **`4.7 kΩ` pull-up resistor** from Data (`GPIO 4`) to `3.3V`.

### C. Battery & Solar Power Architecture
- `2× 18650 Li-ion` (`3.7V` parallel) + **`TP4056`** (or solar **`CN3791` MPPT** + `6V 5W` solar panel for remote nodes).
- Run `3.7V–4.2V` + **`1000µF` cap** directly to **SIM7600**, a **`5V` boost (`MT3608`)** for MQ heaters / ultrasonic / pH / turbidity probes, and a clean **`3.3V` regulator (`HT7333` / `AMS1117-3.3`)** to ESP32 + Ra-02.

---

## 4. Flashing via VS Code + PlatformIO (Recommended)

The repository root includes [`platformio.ini`](../platformio.ini), [`pio_select_sketch.py`](pio_select_sketch.py), and preconfigured VS Code tasks in [`.vscode/tasks.json`](../.vscode/tasks.json) so all 8 ESP32 builds share libraries without touching sketch files.

1. Open the `ENVIGUARD` repository root in **VS Code** (with the **PlatformIO IDE** extension).
2. Edit configuration before uploading:
   - In [`gateway_lora_firebase.ino`](gateway_lora_firebase/gateway_lora_firebase.ino): set `WIFI_SSID` and `WIFI_PASS`.
   - In each node sketch: replace `"+91XXXXXXXXXX"` in `ALERT_PHONES[]` with real phone number(s).
3. Plug in an ESP32 via USB and flash from **Terminal -> Run Task...**:
   - `ESP32: List USB Serial Ports` (`pio device list`)
   - `ESP32: Build All 8 Firmwares` (`pio run`)
   - `ESP32: Upload Gateway (LoRa -> Firebase)` (`pio run -e gateway_lora_firebase -t upload`)
   - `ESP32: Upload Node 01 (Flood)` ... `ESP32: Upload Node 07 (Water Quality)`
   - `ESP32: Serial Monitor (115200)` (`pio device monitor -b 115200`)

---

## 5. Alternative: How to Flash in Arduino IDE

1. Install **ESP32 Board Support** (`esp32` by Espressif Systems in Boards Manager).
2. Install required libraries via **Library Manager**:
   - **`LoRa`** by Sandeep Mistry *(all nodes & gateway)*
   - **`OneWire`** + **`DallasTemperature`** *(only needed for Node 4 Heat & Node 7 Water Quality)*
3. Install **`EnviguardNodeLib`**:
   - Copy `firmware/libraries/EnviguardNodeLib` into your `Documents/Arduino/libraries/` folder (or use **Sketch -> Include Library -> Add .ZIP Library**).
4. Edit before flashing:
   - In **`gateway_lora_firebase.ino`**: fill in `WIFI_SSID` and `WIFI_PASS`.
   - In each **Node sketch**: replace `"+91XXXXXXXXXX"` in `ALERT_PHONES[]` with real phone number(s).
5. Flash Gateway to 1 ESP32 + Ra-02, flash each of the 7 node sketches to its corresponding ESP32 node, and open **Serial Monitor at `115200` baud** to confirm LoRa TX/RX and Firebase HTTP `200` responses.
