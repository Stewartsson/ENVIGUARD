from datetime import datetime
import math
from statistics import mean, stdev
from typing import Any, Dict, List, Optional


# =========================================================
# ENVIGUARD EARLY DISASTER PREDICTION ENGINE (v3.0)
# =========================================================
# Combines:
#   1. Time-weighted linear regression on recent smoothed risk
#   2. Acceleration (2nd-order escalation velocity)
#   3. Baseline Z-score anomaly detection (catches abrupt jumps early)
#   4. Time-to-warning & time-to-critical countdown (minutes)
# =========================================================

WARNING_THRESHOLD = 35.0
CRITICAL_THRESHOLD = 80.0


def clamp(value: float, minimum: float = 0.0, maximum: float = 100.0) -> float:
    return max(minimum, min(maximum, value))


def _parse_ts(ts: Any) -> Optional[datetime]:
    if isinstance(ts, datetime):
        return ts
    if not ts:
        return None
    try:
        parsed = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
        if parsed.tzinfo is not None:
            parsed = parsed.replace(tzinfo=None)
        return parsed
    except Exception:
        return None


def predict_risk(
    current_risk: float,
    risk_history: Optional[List[Dict[str, Any]]] = None,
    early_warning_drivers: Optional[List[str]] = None,
    sensor_completeness: float = 100.0,
) -> Dict[str, Any]:
    """
    Predict near-term disaster risk (5-10m, 15m, 30m) and early-warning
    indicators from live time-series telemetry.
    """
    drivers = early_warning_drivers or []
    current_risk = float(current_risk or 0.0)

    points: List[tuple] = []
    if risk_history:
        for idx, item in enumerate(risk_history[-25:]):
            if not isinstance(item, dict) or "risk_score" not in item:
                continue
            try:
                score = float(item["risk_score"])
            except (TypeError, ValueError):
                continue
            ts = _parse_ts(item.get("timestamp"))
            points.append((idx, ts, score))

    if not points:
        early_warning = current_risk >= WARNING_THRESHOLD or len(drivers) > 0
        predicted = clamp(current_risk + (8.0 if drivers else 0.0))
        return {
            "current_risk": round(current_risk, 1),
            "previous_risk": None,
            "rate_of_change": 0.0,
            "rate_per_minute": 0.0,
            "acceleration": 0.0,
            "anomaly_zscore": 0.0,
            "predicted_risk": round(predicted, 1),
            "predicted_risk_15m": round(predicted, 1),
            "predicted_risk_30m": round(predicted, 1),
            "direction": "EARLY_RISING" if drivers else "MONITORING",
            "early_warning": early_warning,
            "prediction": (
                "Early upward sensor derivative detected on initial packet."
                if drivers
                else "Baseline initialized. Collecting consecutive readings for trend projection."
            ),
            "time_to_critical": None,
            "time_to_critical_minutes": None,
            "time_to_warning_minutes": None,
            "confidence": int(round(min(85, 50 + (sensor_completeness * 0.3)))),
        }

    scores = [p[2] for p in points]
    previous_risk = scores[-2] if len(scores) >= 2 and abs(scores[-1] - current_risk) < 0.05 else scores[-1]

    # Build time axis in minutes relative to first sample
    t0 = points[0][1]
    use_timestamps = t0 is not None and all(p[1] is not None for p in points)
    if use_timestamps:
        times_min = [max(0.0, (p[1] - t0).total_seconds() / 60.0) for p in points]
        # Guard against duplicate/identical timestamps (fall back to ~5s cadence)
        if times_min[-1] - times_min[0] < 0.05:
            use_timestamps = False

    if not use_timestamps:
        # Assume ~0.1 min (6 sec) monitoring interval when timestamps missing
        times_min = [i * 0.1 for i in range(len(points))]

    # Recent window (last 8 readings) for responsive weighted linear regression
    recent_t = times_min[-8:]
    recent_y = scores[-8:]
    n = len(recent_y)

    if n >= 2:
        weights = [0.6 + (0.4 * i / max(1, n - 1)) for i in range(n)]
        w_sum = sum(weights)
        t_mean = sum(w * t for w, t in zip(weights, recent_t)) / w_sum
        y_mean = sum(w * y for w, y in zip(weights, recent_y)) / w_sum

        denom = sum(w * ((t - t_mean) ** 2) for w, t in zip(weights, recent_t))
        if denom > 1e-6:
            slope_per_min = sum(
                w * (t - t_mean) * (y - y_mean) for w, t, y in zip(weights, recent_t, recent_y)
            ) / denom
        else:
            slope_per_min = 0.0

        # Cycle-over-cycle delta for UI parity
        cycle_rate = recent_y[-1] - recent_y[-2]
    else:
        slope_per_min = (current_risk - previous_risk) / 0.1
        cycle_rate = current_risk - previous_risk

    # Clamp unrealistically extreme instantaneous slope caused by tiny dt
    slope_per_min = max(-45.0, min(45.0, slope_per_min))

    # 2nd-order acceleration comparing recent half vs earlier half
    acceleration = 0.0
    if n >= 4:
        mid = n // 2
        dt1 = max(0.05, recent_t[mid] - recent_t[0])
        dt2 = max(0.05, recent_t[-1] - recent_t[mid])
        s1 = (recent_y[mid] - recent_y[0]) / dt1
        s2 = (recent_y[-1] - recent_y[mid]) / dt2
        acceleration = round(max(-20.0, min(20.0, (s2 - s1) / max(0.25, (dt1 + dt2) / 2.0))), 2)

    # Baseline Z-score anomaly against earlier readings
    anomaly_zscore = 0.0
    baseline = scores[:-1] if len(scores) >= 4 else []
    if len(baseline) >= 3:
        mu = mean(baseline)
        sigma = stdev(baseline)
        anomaly_zscore = (current_risk - mu) / max(3.5, sigma)
    elif n >= 2:
        anomaly_zscore = (current_risk - previous_risk) / 6.0

    # Multi-horizon projections (damped slightly so 30m doesn't linearly overshoot unrealistically)
    accel_term = 0.5 * acceleration * (2.0 ** 2) if acceleration > 0 else 0.0
    pred_5m = clamp(current_risk + (slope_per_min * 3.0) + (cycle_rate * 0.5) + (0.25 * accel_term))
    pred_15m = clamp(current_risk + (slope_per_min * 7.5) + (0.5 * accel_term))
    pred_30m = clamp(current_risk + (slope_per_min * 12.0) + (0.6 * accel_term))

    # Give immediate sensitivity bump if sensor rate-of-change drivers are firing
    if drivers and pred_5m <= current_risk + 2.0:
        pred_5m = clamp(current_risk + 6.5)
        pred_15m = clamp(max(pred_15m, pred_5m + 5.0))

    # Direction classification
    if slope_per_min >= 6.0 or cycle_rate >= 6.0:
        direction = "RAPIDLY_ESCALATING"
    elif slope_per_min >= 1.5 or cycle_rate >= 1.5:
        direction = "ESCALATING"
    elif (slope_per_min >= 0.4 or anomaly_zscore >= 1.8 or len(drivers) > 0) and current_risk < 60:
        direction = "EARLY_RISING"
    elif slope_per_min <= -6.0 or cycle_rate <= -6.0:
        direction = "RAPIDLY_IMPROVING"
    elif slope_per_min <= -1.5 or cycle_rate <= -1.5:
        direction = "IMPROVING"
    else:
        direction = "STABLE"

    # Time to critical / warning (in minutes + monitoring cycles)
    effective_rate_min = max(slope_per_min, cycle_rate * 3.0 if cycle_rate > 0 else 0.0)
    time_to_critical_minutes = None
    time_to_critical_cycles = None
    time_to_warning_minutes = None

    if effective_rate_min > 0.25:
        if current_risk < CRITICAL_THRESHOLD:
            rem_crit = CRITICAL_THRESHOLD - current_risk
            time_to_critical_minutes = round(rem_crit / effective_rate_min, 1)
            if cycle_rate > 0.2:
                time_to_critical_cycles = round(rem_crit / cycle_rate, 1)
            else:
                time_to_critical_cycles = round(time_to_critical_minutes * 6.0, 1)
        if current_risk < WARNING_THRESHOLD:
            rem_warn = WARNING_THRESHOLD - current_risk
            time_to_warning_minutes = round(rem_warn / effective_rate_min, 1)

    early_warning = bool(
        current_risk >= WARNING_THRESHOLD
        or pred_5m >= 42.0
        or slope_per_min >= 2.0
        or anomaly_zscore >= 1.8
        or len(drivers) > 0
    )

    # Human-readable predictive verdict
    if pred_5m >= 85 or current_risk >= 80:
        prediction = (
            "CRITICAL escalation imminent: current trajectory breaches emergency thresholds"
            + (f" in ~{time_to_critical_minutes} min." if time_to_critical_minutes else ".")
        )
    elif pred_5m >= 65:
        prediction = (
            "High disaster risk forecast in the next 5–15 minutes"
            + (f" (est. {time_to_critical_minutes} min to critical)." if time_to_critical_minutes else ".")
        )
    elif early_warning:
        driver_txt = f" Drivers: {', '.join(drivers[:2])}." if drivers else ""
        prediction = (
            f"EARLY WARNING: abnormal upward trend detected (projected {pred_5m:.1f}% risk).{driver_txt}"
        )
    elif direction in ("IMPROVING", "RAPIDLY_IMPROVING"):
        prediction = "Hazard pressure is receding toward safe operating baseline."
    else:
        prediction = "Current environmental trajectory remains stable within safe bounds."

    # Confidence calculation
    history_bonus = min(22, len(scores) * 2.5)
    completeness_bonus = (sensor_completeness / 100.0) * 18.0
    trend_bonus = 6.0 if abs(slope_per_min) >= 1.5 else 2.0
    confidence = int(round(min(97, 50 + history_bonus + completeness_bonus + trend_bonus)))

    return {
        "current_risk": round(current_risk, 1),
        "previous_risk": round(previous_risk, 1),
        "rate_of_change": round(cycle_rate, 2),
        "rate_per_minute": round(slope_per_min, 2),
        "acceleration": acceleration,
        "anomaly_zscore": round(anomaly_zscore, 2),
        "predicted_risk": round(pred_5m, 1),
        "predicted_risk_15m": round(pred_15m, 1),
        "predicted_risk_30m": round(pred_30m, 1),
        "direction": direction,
        "early_warning": early_warning,
        "prediction": prediction,
        "time_to_critical": time_to_critical_cycles,
        "time_to_critical_minutes": time_to_critical_minutes,
        "time_to_warning_minutes": time_to_warning_minutes,
        "confidence": confidence,
    }
