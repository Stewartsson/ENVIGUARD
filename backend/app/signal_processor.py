"""
ENVIGUARD Hardware Signal Conditioning & Normalization Layer
=============================================================
Provides high-sensitivity, noise-resilient preprocessing for the 7 physical
hardware nodes (plus simulator compatibility):
  1. NODE_01 / RIVER_01     -> flood
  2. NODE_02 / FOREST_01    -> forest_fire
  3. NODE_03 / CITY_01      -> air_pollution
  4. NODE_04 / HEAT_01      -> extreme_heat
  5. NODE_05 / HILL_01      -> landslide
  6. NODE_06 / INDUSTRY_01  -> chemical_leak
  7. NODE_07 / WATER_01     -> water_quality
"""

from collections import defaultdict, deque
from datetime import datetime
import math
from statistics import median
from typing import Any, Dict, List, Optional, Tuple


CANONICAL_NODES: Dict[str, Dict[str, Any]] = {
    "RIVER_01": {
        "node_id": "RIVER_01",
        "alias_id": "NODE_01",
        "hazard": "flood",
        "name": "Flood Detection Node",
        "latitude": 11.0168,
        "longitude": 76.9558,
        "expected_sensors": ["water_level", "rainfall", "soil_moisture", "flow_rate", "temperature", "humidity"],
    },
    "FOREST_01": {
        "node_id": "FOREST_01",
        "alias_id": "NODE_02",
        "hazard": "forest_fire",
        "name": "Forest Fire Detection Node",
        "latitude": 11.4102,
        "longitude": 76.6950,
        "expected_sensors": ["temperature", "humidity", "smoke", "gas", "wind_speed"],
    },
    "CITY_01": {
        "node_id": "CITY_01",
        "alias_id": "NODE_03",
        "hazard": "air_pollution",
        "name": "Air Pollution Detection Node",
        "latitude": 13.0827,
        "longitude": 80.2707,
        "expected_sensors": ["pm25", "pm10", "co", "no2", "temperature"],
    },
    "HEAT_01": {
        "node_id": "HEAT_01",
        "alias_id": "NODE_04",
        "hazard": "extreme_heat",
        "name": "Extreme Heat Detection Node",
        "latitude": 12.9716,
        "longitude": 77.5946,
        "expected_sensors": ["temperature", "humidity", "heat_index", "solar_radiation"],
    },
    "HILL_01": {
        "node_id": "HILL_01",
        "alias_id": "NODE_05",
        "hazard": "landslide",
        "name": "Landslide Detection Node",
        "latitude": 11.7800,
        "longitude": 76.2200,
        "expected_sensors": ["soil_moisture", "rainfall", "vibration", "soil_tilt"],
    },
    "INDUSTRY_01": {
        "node_id": "INDUSTRY_01",
        "alias_id": "NODE_06",
        "hazard": "chemical_leak",
        "name": "Chemical Leak Detection Node",
        "latitude": 11.5800,
        "longitude": 79.5000,
        "expected_sensors": ["gas", "voc", "co", "temperature", "humidity"],
    },
    "WATER_01": {
        "node_id": "WATER_01",
        "alias_id": "NODE_07",
        "hazard": "water_quality",
        "name": "Water Quality Detection Node",
        "latitude": 10.6200,
        "longitude": 77.6500,
        "expected_sensors": ["ph", "turbidity", "tds", "temperature", "dissolved_oxygen"],
    },
}

NODE_ID_ALIASES: Dict[str, str] = {}
HAZARD_TO_NODE: Dict[str, str] = {}
for _cid, _meta in CANONICAL_NODES.items():
    NODE_ID_ALIASES[_cid] = _cid
    NODE_ID_ALIASES[_meta["alias_id"]] = _cid
    NODE_ID_ALIASES[_meta["hazard"].upper()] = _cid
    HAZARD_TO_NODE[_meta["hazard"]] = _cid

HAZARD_ALIASES: Dict[str, str] = {
    "flood": "flood",
    "river": "flood",
    "river_flood": "flood",
    "flash_flood": "flood",
    "forest_fire": "forest_fire",
    "fire": "forest_fire",
    "wildfire": "forest_fire",
    "smoke": "forest_fire",
    "air_pollution": "air_pollution",
    "air": "air_pollution",
    "aqi": "air_pollution",
    "pollution": "air_pollution",
    "extreme_heat": "extreme_heat",
    "heat": "extreme_heat",
    "heatwave": "extreme_heat",
    "landslide": "landslide",
    "slope": "landslide",
    "mudslide": "landslide",
    "chemical_leak": "chemical_leak",
    "chemical": "chemical_leak",
    "gas_leak": "chemical_leak",
    "toxic_gas": "chemical_leak",
    "water_quality": "water_quality",
    "water": "water_quality",
}

SENSOR_FIELD_ALIASES: Dict[str, str] = {
    # Temperature & humidity
    "temp": "temperature",
    "temp_c": "temperature",
    "air_temp": "temperature",
    "ambient_temp": "temperature",
    "dht_temp": "temperature",
    "bme_temp": "temperature",
    "water_temp": "water_temperature",
    "ds18b20_temp": "water_temperature",
    "hum": "humidity",
    "rh": "humidity",
    "dht_humidity": "humidity",
    "relative_humidity": "humidity",
    # Flood
    "water": "water_level",
    "level": "water_level",
    "water_cm": "water_level",
    "water_depth": "water_level",
    "flood_level": "water_level",
    "rain": "rainfall",
    "rain_mm": "rainfall",
    "rain_rate": "rainfall",
    "rain_intensity": "rainfall",
    "flow": "flow_rate",
    "river_flow": "flow_rate",
    # Fire / gas / air
    "smoke_ppm": "smoke",
    "smoke_level": "smoke",
    "smoke_raw": "smoke",
    "mq2": "smoke",
    "mq2_ppm": "smoke",
    "gas_ppm": "gas",
    "gas_level": "gas",
    "gas_raw": "gas",
    "lpg": "gas",
    "lpg_ppm": "gas",
    "mq5": "gas",
    "mq6": "gas",
    "mq135": "gas",
    "flame_detected": "flame",
    "fire_detected": "flame",
    "ir_flame": "flame",
    "wind": "wind_speed",
    "anemometer": "wind_speed",
    "pm2_5": "pm25",
    "pm25_ugm3": "pm25",
    "pm_25": "pm25",
    "pm_10": "pm10",
    "pm10_ugm3": "pm10",
    "co_ppm": "co",
    "co_gas": "co",
    "mq7": "co",
    "no2_ppb": "no2",
    "no2_ppm": "no2",
    "tvoc": "voc",
    "voc_ppb": "voc",
    "voc_ppm": "voc",
    # Heat
    "hi": "heat_index",
    "feels_like": "heat_index",
    "solar": "solar_radiation",
    "irradiance": "solar_radiation",
    "uv_index": "solar_radiation",
    # Landslide
    "moisture": "soil_moisture",
    "soil": "soil_moisture",
    "soil_pct": "soil_moisture",
    "soil_raw": "soil_moisture",
    "vib": "vibration",
    "seismic": "vibration",
    "vibration_raw": "vibration",
    "accel_mag": "vibration",
    "tilt": "soil_tilt",
    "tilt_angle": "soil_tilt",
    "inclination": "soil_tilt",
    "pitch": "soil_tilt",
    # Water quality
    "ph_value": "ph",
    "ph_level": "ph",
    "turbidity_ntu": "turbidity",
    "tds_ppm": "tds",
    "ec": "tds",
    "do": "dissolved_oxygen",
    "oxygen": "dissolved_oxygen",
}

BINARY_FAST_SENSORS = {"flame", "ph_digital", "gas_alarm", "flood_switch"}

PLAUSIBLE_BOUNDS: Dict[str, Tuple[float, float]] = {
    "temperature": (-20.0, 120.0),
    "water_temperature": (-5.0, 90.0),
    "humidity": (0.0, 100.0),
    "water_level": (0.0, 500.0),
    "rainfall": (0.0, 500.0),
    "flow_rate": (0.0, 5000.0),
    "soil_moisture": (0.0, 100.0),
    "smoke": (0.0, 5000.0),
    "gas": (0.0, 5000.0),
    "wind_speed": (0.0, 250.0),
    "pm25": (0.0, 2000.0),
    "pm10": (0.0, 3000.0),
    "co": (0.0, 1000.0),
    "no2": (0.0, 1000.0),
    "voc": (0.0, 5000.0),
    "heat_index": (-20.0, 130.0),
    "solar_radiation": (0.0, 2000.0),
    "vibration": (0.0, 1000.0),
    "soil_tilt": (-90.0, 90.0),
    "ph": (0.0, 14.0),
    "turbidity": (0.0, 5000.0),
    "tds": (0.0, 10000.0),
    "dissolved_oxygen": (0.0, 25.0),
}


def safe_float(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        if isinstance(value, bool):
            return 1.0 if value else 0.0
        return None
    try:
        num = float(value)
        if math.isnan(num) or math.isinf(num):
            return None
        return num
    except (TypeError, ValueError):
        return None


def normalize_hazard(hazard: Optional[str], node_id: Optional[str] = None) -> str:
    if hazard:
        key = str(hazard).lower().strip().replace(" ", "_").replace("-", "_")
        if key in HAZARD_ALIASES:
            return HAZARD_ALIASES[key]
    if node_id:
        canon_id = normalize_node_id(node_id, hazard=None)
        if canon_id in CANONICAL_NODES:
            return CANONICAL_NODES[canon_id]["hazard"]
    return (str(hazard).lower().strip().replace(" ", "_") if hazard else "unknown")


def normalize_node_id(node_id: Optional[str], hazard: Optional[str] = None) -> str:
    if node_id:
        cleaned = str(node_id).strip().upper().replace(" ", "_").replace("-", "_")
        if cleaned in NODE_ID_ALIASES:
            return NODE_ID_ALIASES[cleaned]
        return cleaned
    if hazard:
        norm_haz = normalize_hazard(hazard, None)
        if norm_haz in HAZARD_TO_NODE:
            return HAZARD_TO_NODE[norm_haz]
    return "NODE_01"


def compute_heat_index_c(temp_c: float, humidity: float) -> float:
    """Compute NOAA heat index in Celsius when temperature >= 26C."""
    if temp_c < 26.0:
        return round(temp_c, 2)
    t_f = (temp_c * 9.0 / 5.0) + 32.0
    rh = max(0.0, min(100.0, humidity))
    hi_f = (
        -42.379
        + 2.04901523 * t_f
        + 10.14333127 * rh
        - 0.22475541 * t_f * rh
        - 0.00683783 * t_f * t_f
        - 0.05481717 * rh * rh
        + 0.00122874 * t_f * t_f * rh
        + 0.00085282 * t_f * rh * rh
        - 0.00000199 * t_f * t_f * rh * rh
    )
    hi_c = (hi_f - 32.0) * 5.0 / 9.0
    return round(max(temp_c, hi_c), 2)


def _calibrate_hardware_aliases(raw: Dict[str, Any], hazard: str) -> Dict[str, float]:
    """
    Preserve exact readings while mapping hardware-specific aliases
    (e.g., turbidity_raw, ph_digital, mq2, flame, temp, hum) to canonical units.
    """
    normalized: Dict[str, float] = {}

    for key, val in raw.items():
        num = safe_float(val)
        if num is None:
            continue
        k_lower = str(key).lower().strip()
        canonical = SENSOR_FIELD_ALIASES.get(k_lower, k_lower)

        # Avoid overwriting an already calibrated canonical field with a fallback alias
        if k_lower == canonical or canonical not in normalized:
            normalized[canonical] = num

        # Always retain raw hardware diagnostic key if distinct
        if k_lower != canonical:
            normalized[k_lower] = num

    # Special handling for ESP8266/ESP32 water node (turbidity_raw + ph_digital)
    if "turbidity" not in normalized and "turbidity_raw" in normalized:
        t_raw = normalized["turbidity_raw"]
        if t_raw > 100.0:
            # 10-bit (0-1023) or 12-bit (0-4095) raw ADC scaling to 0-100 NTU proxy
            scale_max = 4095.0 if t_raw > 1023.0 else 1023.0
            normalized["turbidity"] = round((t_raw / scale_max) * 100.0, 2)
        else:
            normalized["turbidity"] = round(max(0.0, t_raw), 2)

    if "ph" not in normalized and "ph_digital" in normalized:
        phd = normalized["ph_digital"]
        if phd in (0.0, 1.0):
            # Digital threshold pin: 1 means abnormal pH alarm, 0 means normal
            normalized["ph_alarm"] = phd
            normalized["ph"] = 4.8 if phd == 1.0 else 7.1
        elif 0.0 <= phd <= 14.0:
            normalized["ph"] = round(phd, 2)

    # Water quality node sometimes reports water_temperature instead of temperature
    if hazard == "water_quality" and "temperature" not in normalized and "water_temperature" in normalized:
        normalized["temperature"] = normalized["water_temperature"]

    # Auto-derive NOAA heat_index if sensor provides temperature + humidity
    if "heat_index" not in normalized and "temperature" in normalized and "humidity" in normalized:
        normalized["heat_index"] = compute_heat_index_c(
            normalized["temperature"],
            normalized["humidity"],
        )

    # Flame digital trigger boost if sensor only sends flame=1 without smoke
    if hazard == "forest_fire" and "flame" in normalized and normalized["flame"] >= 1.0:
        normalized["smoke"] = max(normalized.get("smoke", 0.0), 85.0)

    return normalized


class SignalConditioner:
    """
    Stateful per-node signal conditioning engine:
      - Median-of-3 spike rejection (rejects single-packet ADC glitches)
      - Adaptive EMA smoothing (responsive on sustained ramps, calm on noise)
      - Rate-of-change calculation (units per minute) for early disaster detection
      - Signal quality estimation (0..100%)
    """

    def __init__(self, window_size: int = 16):
        self.window_size = window_size
        self._history: Dict[str, Dict[str, deque]] = defaultdict(
            lambda: defaultdict(lambda: deque(maxlen=self.window_size))
        )
        self._ema: Dict[str, Dict[str, float]] = defaultdict(dict)
        self._last_ts: Dict[str, datetime] = {}

    def process(
        self,
        node_id: str,
        hazard: str,
        raw_measurements: Dict[str, Any],
        timestamp: datetime,
    ) -> Dict[str, Any]:
        calibrated = _calibrate_hardware_aliases(raw_measurements or {}, hazard)

        prev_ts = self._last_ts.get(node_id)
        dt_minutes = 0.0
        if prev_ts is not None:
            dt_seconds = max(0.5, (timestamp - prev_ts).total_seconds())
            dt_minutes = dt_seconds / 60.0
        self._last_ts[node_id] = timestamp

        smoothed: Dict[str, float] = {}
        rates_per_min: Dict[str, float] = {}
        plausible_count = 0
        checked_count = 0

        for sensor, value in calibrated.items():
            # Plausibility check for physical hardware fault detection
            if sensor in PLAUSIBLE_BOUNDS:
                checked_count += 1
                low, high = PLAUSIBLE_BOUNDS[sensor]
                if low <= value <= high:
                    plausible_count += 1

            if sensor in BINARY_FAST_SENSORS or sensor.endswith("_raw") or sensor.endswith("_alarm"):
                smoothed[sensor] = round(value, 3)
                continue

            buf = self._history[node_id][sensor]
            buf.append(value)

            # Median-of-3 de-glitching once we have >= 3 samples
            if len(buf) >= 3:
                recent3 = [buf[-3], buf[-2], buf[-1]]
                deglitched = float(median(recent3))
            else:
                deglitched = value

            prev_ema = self._ema[node_id].get(sensor)
            if prev_ema is None:
                ema_val = deglitched
            else:
                # Adaptive alpha: faster tracking when movement is consistent/significant
                rel_delta = abs(value - prev_ema) / max(1.0, abs(prev_ema))
                if len(buf) >= 3 and (
                    (buf[-1] > buf[-2] > buf[-3]) or (buf[-1] < buf[-2] < buf[-3])
                ):
                    alpha = 0.78  # Rapid sustained trend -> minimal lag for early warning
                elif rel_delta > 0.25:
                    alpha = 0.65  # Real step jump
                else:
                    alpha = 0.45  # Steady noise smoothing
                ema_val = alpha * deglitched + (1.0 - alpha) * prev_ema

            self._ema[node_id][sensor] = ema_val
            smoothed[sensor] = round(ema_val, 3)

            if prev_ema is not None and dt_minutes > 0:
                rate = (ema_val - prev_ema) / dt_minutes
                rates_per_min[sensor] = round(rate, 3)
            elif len(buf) >= 2:
                rates_per_min[sensor] = round(buf[-1] - buf[-2], 3)

        meta = CANONICAL_NODES.get(node_id)
        expected = meta["expected_sensors"] if meta else []
        available_expected = len([s for s in expected if s in smoothed])
        completeness = (available_expected / len(expected)) if expected else (1.0 if smoothed else 0.0)
        plausibility = (plausible_count / checked_count) if checked_count else 1.0
        signal_quality = round((0.65 * completeness + 0.35 * plausibility) * 100.0, 1)

        return {
            "node_id": node_id,
            "hazard": hazard,
            "raw_measurements": calibrated,
            "smoothed_measurements": smoothed,
            "sensor_rates_per_min": rates_per_min,
            "signal_quality": signal_quality,
            "sensor_completeness": round(completeness * 100.0, 1),
        }


signal_conditioner = SignalConditioner()
