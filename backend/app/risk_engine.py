from typing import Any, Dict, List, Optional


# ============================================================
# ENVIGUARD RISK ENGINE (v3.0 — High-Sensitivity Hardware + Early Warning)
# ============================================================
# Supports all 7 environmental monitoring nodes:
#   1. flood         (RIVER_01 / NODE_01)
#   2. forest_fire   (FOREST_01 / NODE_02)
#   3. air_pollution (CITY_01 / NODE_03)
#   4. extreme_heat  (HEAT_01 / NODE_04)
#   5. landslide     (HILL_01 / NODE_05)
#   6. chemical_leak (INDUSTRY_01 / NODE_06)
#   7. water_quality (WATER_01 / NODE_07)
# ============================================================

HAZARD_CONFIG: Dict[str, Dict[str, Any]] = {
    "flood": {
        "sensors": {
            "water_level": 0.45,
            "rainfall": 0.30,
            "soil_moisture": 0.25,
        },
        "safe": {
            "water_level": 20.0,
            "rainfall": 5.0,
            "soil_moisture": 30.0,
        },
        "danger": {
            "water_level": 75.0,
            "rainfall": 55.0,
            "soil_moisture": 80.0,
        },
        "rapid_rate_per_min": {
            "water_level": 4.0,
            "rainfall": 5.0,
            "soil_moisture": 4.0,
        },
        "actions": [
            "Monitor upstream water gauge and drainage overflow.",
            "Issue pre-flood community advisory for low-lying zones.",
            "Inspect sluice gates and storm drains.",
        ],
    },
    "forest_fire": {
        "sensors": {
            "temperature": 0.25,
            "humidity": 0.20,
            "smoke": 0.30,
            "gas": 0.15,
            "wind_speed": 0.10,
        },
        "safe": {
            "temperature": 25.0,
            "humidity": 65.0,
            "smoke": 5.0,
            "gas": 5.0,
            "wind_speed": 3.0,
        },
        "danger": {
            "temperature": 45.0,
            "humidity": 20.0,
            "smoke": 75.0,
            "gas": 60.0,
            "wind_speed": 15.0,
        },
        "rapid_rate_per_min": {
            "temperature": 1.2,
            "humidity": -3.0,
            "smoke": 6.0,
            "gas": 5.0,
        },
        "actions": [
            "Dispatch forest perimeter inspection team.",
            "Track smoke plume and wind vector escalation.",
            "Prepare wildfire containment and evacuation readiness.",
        ],
    },
    "air_pollution": {
        "sensors": {
            "pm25": 0.40,
            "pm10": 0.25,
            "co": 0.15,
            "no2": 0.15,
            "temperature": 0.05,
        },
        "safe": {
            "pm25": 10.0,
            "pm10": 20.0,
            "co": 0.3,
            "no2": 10.0,
            "temperature": 25.0,
        },
        "danger": {
            "pm25": 110.0,
            "pm10": 210.0,
            "co": 10.0,
            "no2": 160.0,
            "temperature": 45.0,
        },
        "rapid_rate_per_min": {
            "pm25": 10.0,
            "pm10": 18.0,
            "co": 1.0,
            "no2": 12.0,
        },
        "actions": [
            "Broadcast urban air-quality health advisory.",
            "Investigate upwind industrial or vehicular hotspots.",
            "Recommend masks and reduced outdoor exposure for sensitive groups.",
        ],
    },
    "extreme_heat": {
        "sensors": {
            "temperature": 0.40,
            "humidity": 0.15,
            "heat_index": 0.35,
            "solar_radiation": 0.10,
        },
        "safe": {
            "temperature": 26.0,
            "humidity": 65.0,
            "heat_index": 28.0,
            "solar_radiation": 300.0,
        },
        "danger": {
            "temperature": 45.0,
            "humidity": 20.0,
            "heat_index": 54.0,
            "solar_radiation": 1000.0,
        },
        "rapid_rate_per_min": {
            "temperature": 0.8,
            "heat_index": 1.0,
            "solar_radiation": 60.0,
        },
        "actions": [
            "Trigger heatwave cooling-center and hydration alerts.",
            "Restrict strenuous outdoor work during peak solar hours.",
            "Monitor vulnerable populations and grid load.",
        ],
    },
    "landslide": {
        "sensors": {
            "soil_moisture": 0.35,
            "rainfall": 0.25,
            "vibration": 0.25,
            "soil_tilt": 0.15,
        },
        "safe": {
            "soil_moisture": 30.0,
            "rainfall": 5.0,
            "vibration": 2.0,
            "soil_tilt": 0.2,
        },
        "danger": {
            "soil_moisture": 88.0,
            "rainfall": 75.0,
            "vibration": 30.0,
            "soil_tilt": 5.0,
        },
        "rapid_rate_per_min": {
            "soil_moisture": 3.0,
            "vibration": 4.0,
            "soil_tilt": 0.5,
        },
        "actions": [
            "Close downhill transport corridors near unstable slope.",
            "Verify ground vibration and tilt shift continuously.",
            "Prepare precautionary evacuation of hillside settlements.",
        ],
    },
    "chemical_leak": {
        "sensors": {
            "gas": 0.40,
            "voc": 0.30,
            "co": 0.15,
            "temperature": 0.10,
            "humidity": 0.05,
        },
        "safe": {
            "gas": 3.0,
            "voc": 5.0,
            "co": 0.5,
            "temperature": 25.0,
            "humidity": 55.0,
        },
        "danger": {
            "gas": 55.0,
            "voc": 95.0,
            "co": 10.0,
            "temperature": 50.0,
            "humidity": 90.0,
        },
        "rapid_rate_per_min": {
            "gas": 6.0,
            "voc": 8.0,
            "co": 1.2,
        },
        "actions": [
            "Isolate industrial valve/containment sector immediately.",
            "Deploy hazmat verification with respiratory PPE.",
            "Alert downwind communities if gas or VOC persists.",
        ],
    },
    "water_quality": {
        "sensors": {
            "ph": 0.30,
            "turbidity": 0.25,
            "tds": 0.20,
            "temperature": 0.10,
            "dissolved_oxygen": 0.15,
        },
        "safe": {
            "ph": 7.0,
            "turbidity": 2.0,
            "tds": 200.0,
            "temperature": 26.0,
            "dissolved_oxygen": 8.0,
        },
        "danger": {
            "ph": 4.0,
            "turbidity": 50.0,
            "tds": 1000.0,
            "temperature": 40.0,
            "dissolved_oxygen": 2.0,
        },
        "rapid_rate_per_min": {
            "turbidity": 4.0,
            "tds": 60.0,
            "dissolved_oxygen": -0.6,
        },
        "actions": [
            "Divert intake from contaminated supply point for lab test.",
            "Inspect upstream discharge or pipeline intrusion.",
            "Issue boil-water or non-potable advisory if anomaly persists.",
        ],
    },
}

INVERSE_SENSORS = {
    ("forest_fire", "humidity"),
    ("extreme_heat", "humidity"),
    ("water_quality", "dissolved_oxygen"),
}


def clamp(value: float, minimum: float = 0.0, maximum: float = 100.0) -> float:
    return max(minimum, min(maximum, value))


def calculate_sensor_risk(value: float, safe_value: float, danger_value: float) -> float:
    if danger_value == safe_value:
        return 0.0
    risk = ((value - safe_value) / (danger_value - safe_value)) * 100.0
    return clamp(risk)


def calculate_inverse_sensor_risk(value: float, safe_value: float, danger_value: float) -> float:
    if safe_value == danger_value:
        return 0.0
    risk = ((safe_value - value) / (safe_value - danger_value)) * 100.0
    return clamp(risk)


def calculate_ph_risk(ph_value: float) -> float:
    deviation = abs(ph_value - 7.0)
    # 0.5 tolerance band is nearly neutral; 2.8+ deviation approaches critical
    if deviation <= 0.35:
        return round(deviation * 15.0, 1)
    return clamp((deviation / 2.8) * 100.0)


def get_sensor_risk(hazard: str, sensor: str, value: float, config: Dict[str, Any]) -> float:
    safe_value = float(config["safe"][sensor])
    danger_value = float(config["danger"][sensor])

    if hazard == "water_quality" and sensor == "ph":
        return calculate_ph_risk(value)

    if hazard == "landslide" and sensor == "soil_tilt":
        value = abs(value)

    if (hazard, sensor) in INVERSE_SENSORS:
        return calculate_inverse_sensor_risk(value, safe_value, danger_value)

    return calculate_sensor_risk(value, safe_value, danger_value)


def get_severity(risk_score: float) -> str:
    if risk_score >= 80:
        return "CRITICAL"
    if risk_score >= 60:
        return "HIGH"
    if risk_score >= 35:
        return "WARNING"
    return "SAFE"


def calculate_risk(
    hazard: str,
    measurements: Dict[str, Any],
    sensor_rates_per_min: Optional[Dict[str, float]] = None,
) -> Dict[str, Any]:
    """
    Compute high-sensitivity normalized risk score (0-100) using:
      1. Continuous safe->danger calibration across hazard sensors
      2. Multi-sensor synergy amplification when >= 2 sensors escalate together
      3. Derivative early-warning boost for rapid upward sensor slopes
      4. Instant hardware safety overrides (e.g. flame=1, ph_alarm=1)
    """
    hazard_key = str(hazard or "").lower().strip()
    if not isinstance(measurements, dict):
        measurements = {}

    if hazard_key not in HAZARD_CONFIG:
        return {
            "hazard": hazard_key,
            "risk_score": 0.0,
            "base_risk_score": 0.0,
            "severity": "UNKNOWN",
            "confidence": 0,
            "trend": "UNKNOWN",
            "prediction": "Unsupported hazard type.",
            "contributing_sensors": 0,
            "findings": ["Unsupported hazard channel."],
            "recommended_actions": ["Verify node hazard configuration."],
            "early_warning_drivers": [],
            "sensor_breakdown": {},
        }

    config = HAZARD_CONFIG[hazard_key]
    rates = sensor_rates_per_min or {}

    weighted_risk = 0.0
    available_weight = 0.0
    contributing_sensors = 0
    moderate_sensors = 0
    peak_single_sensor_risk = 0.0
    sensor_breakdown: Dict[str, float] = {}
    findings: List[str] = []
    early_warning_drivers: List[str] = []

    for sensor, weight in config["sensors"].items():
        if sensor not in measurements or measurements[sensor] is None:
            continue
        try:
            value = float(measurements[sensor])
        except (TypeError, ValueError):
            continue

        s_risk = round(get_sensor_risk(hazard_key, sensor, value, config), 1)
        sensor_breakdown[sensor] = s_risk
        weighted_risk += s_risk * weight
        available_weight += weight
        peak_single_sensor_risk = max(peak_single_sensor_risk, s_risk)

        if s_risk >= 60:
            contributing_sensors += 1
            findings.append(f"Elevated {sensor.replace('_', ' ')} ({value:.1f}, {s_risk:.0f}% risk).")
        elif s_risk >= 40:
            moderate_sensors += 1

    # Hardware instant safety overrides
    if hazard_key == "forest_fire" and float(measurements.get("flame", 0) or 0) >= 1.0:
        findings.insert(0, "Optical flame sensor triggered on hardware node.")
        peak_single_sensor_risk = max(peak_single_sensor_risk, 92.0)

    if hazard_key == "water_quality" and float(measurements.get("ph_alarm", 0) or 0) >= 1.0:
        findings.insert(0, "Digital pH anomaly threshold triggered on water node.")
        peak_single_sensor_risk = max(peak_single_sensor_risk, 75.0)

    if available_weight <= 0:
        return {
            "hazard": hazard_key,
            "risk_score": 0.0,
            "base_risk_score": 0.0,
            "severity": "UNKNOWN",
            "confidence": 0,
            "trend": "INSUFFICIENT_DATA",
            "prediction": "Insufficient sensor data",
            "contributing_sensors": 0,
            "findings": ["Awaiting valid numeric measurements from hardware node."],
            "recommended_actions": config["actions"],
            "early_warning_drivers": [],
            "sensor_breakdown": {},
        }

    base_risk = weighted_risk / available_weight

    # If a primary sensor hits acute danger (>85%), prevent dilution by secondary sensors
    if peak_single_sensor_risk >= 85.0:
        base_risk = max(base_risk, 0.70 * peak_single_sensor_risk + 0.30 * base_risk)

    # Multi-sensor synergy boost for high sensitivity when correlated sensors climb together
    synergy_boost = 0.0
    elevated_count = contributing_sensors + moderate_sensors
    if elevated_count >= 3:
        synergy_boost = 10.0
        findings.append("Correlated multi-sensor escalation across 3+ parameters.")
    elif elevated_count == 2:
        synergy_boost = 5.5

    # Derivative early-warning sensitivity boost
    rate_boost = 0.0
    rapid_cfg = config.get("rapid_rate_per_min", {})
    for sensor, threshold_rate in rapid_cfg.items():
        if sensor not in rates:
            continue
        r = float(rates[sensor])
        if threshold_rate > 0 and r >= threshold_rate:
            ratio = min(2.0, r / threshold_rate)
            rate_boost = max(rate_boost, 6.0 * ratio)
            early_warning_drivers.append(f"{sensor} rising (+{r:.2f}/min)")
        elif threshold_rate < 0 and r <= threshold_rate:
            ratio = min(2.0, abs(r) / abs(threshold_rate))
            rate_boost = max(rate_boost, 6.0 * ratio)
            early_warning_drivers.append(f"{sensor} dropping ({r:.2f}/min)")

    risk_score = round(clamp(base_risk + synergy_boost + rate_boost), 1)
    severity = get_severity(risk_score)

    # Confidence scaled by sensor completeness
    total_sensors = len(config["sensors"])
    completeness = len(sensor_breakdown) / total_sensors if total_sensors else 0.0
    confidence = int(round(min(98, 60 + completeness * 38)))

    if rate_boost >= 6.0 or risk_score >= 70:
        trend = "ESCALATING"
    elif risk_score >= 35:
        trend = "DEVELOPING"
    else:
        trend = "STABLE"

    if risk_score >= 80:
        prediction = "Critical hazard threshold breached. Immediate action and warning dissemination required."
    elif risk_score >= 60:
        prediction = "High risk detected with active upward drivers. Escalation to critical likely if unchecked."
    elif risk_score >= 35 or early_warning_drivers:
        prediction = "Early warning indicators detected. Pre-disaster slope is developing."
    else:
        prediction = "Environmental telemetry remains within safe baseline operating bounds."

    if not findings:
        findings.append("All monitored sensors within baseline operating margins.")

    return {
        "hazard": hazard_key,
        "risk_score": risk_score,
        "base_risk_score": round(clamp(base_risk), 1),
        "severity": severity,
        "confidence": confidence,
        "trend": trend,
        "prediction": prediction,
        "contributing_sensors": contributing_sensors,
        "findings": findings,
        "recommended_actions": config["actions"],
        "early_warning_drivers": early_warning_drivers,
        "sensor_breakdown": sensor_breakdown,
    }


def calculateRisk(hazard: str, measurements: Dict[str, Any]) -> Dict[str, Any]:
    return calculate_risk(hazard, measurements)
