"""
ENVIGUARD Unified Telemetry Ingestion & Real-Time Broadcast Pipeline
======================================================================
Used identically by REST (`POST /api/sensor-data`) and Firebase RTDB Bridge
so every physical sensor packet gets signal conditioning, high-sensitivity risk
evaluation, early disaster prediction, event/alert generation, and WebSocket push.
"""

import asyncio
from datetime import datetime, timedelta
import threading
from typing import Any, Callable, Dict, List, Optional

from sqlalchemy import desc
from sqlalchemy.orm import Session

from .alert_engine import create_alert
from .models import Alert, EnvironmentalEvent, NodeState, SensorReading
from .prediction_engine import predict_risk
from .risk_engine import calculate_risk
from .signal_processor import (
    CANONICAL_NODES,
    normalize_hazard,
    normalize_node_id,
    safe_float,
    signal_conditioner,
)


METADATA_KEYS = {
    "node_id",
    "node",
    "hazard",
    "timestamp",
    "last_updated",
    "last_update",
    "created_at",
    "latitude",
    "longitude",
    "lat",
    "lng",
    "lon",
    "altitude",
    "gps_fix",
    "satellites",
    "rssi",
    "snr",
    "edge_risk",
    "predicted_risk",
    "location",
    "battery",
    "device",
    "device_status",
    "status",
    "severity",
    "risk",
    "active",
    "description",
    "source",
    "data_source",
    "name",
    "location_name",
    "measurements",
    "sensors",
    "sensor_readings",
    "updated_by",
}


class LiveBroadcastManager:
    """Thread-safe WebSocket connection manager for pushing real-time telemetry."""

    def __init__(self):
        self.clients: List[Any] = []
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._lock = threading.Lock()
        self._firebase_ai_writer: Optional[Callable[..., None]] = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def set_firebase_ai_writer(self, writer: Optional[Callable[..., None]]) -> None:
        self._firebase_ai_writer = writer

    async def connect(self, websocket: Any) -> None:
        await websocket.accept()
        with self._lock:
            self.clients.append(websocket)

    def disconnect(self, websocket: Any) -> None:
        with self._lock:
            if websocket in self.clients:
                self.clients.remove(websocket)

    async def broadcast(self, message: Dict[str, Any]) -> None:
        with self._lock:
            targets = list(self.clients)
        stale = []
        for ws in targets:
            try:
                await ws.send_json(message)
            except Exception:
                stale.append(ws)
        if stale:
            with self._lock:
                for ws in stale:
                    if ws in self.clients:
                        self.clients.remove(ws)

    def broadcast_sync(self, message: Dict[str, Any]) -> None:
        if self._loop and not self._loop.is_closed():
            try:
                asyncio.run_coroutine_threadsafe(self.broadcast(message), self._loop)
            except Exception:
                pass

    def sync_ai_to_firebase(
        self,
        node_id: str,
        node_dict: Dict[str, Any],
        event_dict: Optional[Dict[str, Any]] = None,
        alert_dict: Optional[Dict[str, Any]] = None,
    ) -> None:
        if self._firebase_ai_writer is not None:
            try:
                self._firebase_ai_writer(node_id, node_dict, event_dict, alert_dict)
            except Exception:
                pass


ws_manager = LiveBroadcastManager()


def safe_iso(value: Any) -> Optional[str]:
    if value is None:
        return None
    try:
        return value.isoformat()
    except Exception:
        return str(value)


def parse_timestamp(value: Any) -> datetime:
    if value is None:
        return datetime.utcnow()
    if isinstance(value, (int, float)):
        # Handle Firebase millisecond epochs (Date.now()) vs seconds
        ts_sec = float(value) / 1000.0 if float(value) > 1e11 else float(value)
        try:
            return datetime.utcfromtimestamp(ts_sec)
        except Exception:
            return datetime.utcnow()
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if parsed.tzinfo is not None:
            parsed = parsed.replace(tzinfo=None)
        return parsed
    except Exception:
        return datetime.utcnow()


def extract_measurements(payload: Dict[str, Any]) -> Dict[str, Any]:
    measurements: Dict[str, Any] = {}
    for container_key in ("measurements", "sensors", "sensor_readings"):
        nested = payload.get(container_key)
        if isinstance(nested, dict):
            for k, v in nested.items():
                measurements.setdefault(k, v)

    # Also capture any numeric/bool top-level sensor keys sent directly by ESP/Arduino
    for key, val in payload.items():
        if key in METADATA_KEYS:
            continue
        if isinstance(val, (int, float, bool)):
            measurements[key] = val
        elif isinstance(val, str):
            num = safe_float(val)
            if num is not None:
                measurements[key] = num

    return measurements


def serialize_node_state(node: Optional[NodeState], canonical_id: str) -> Dict[str, Any]:
    meta = CANONICAL_NODES.get(canonical_id, {})
    now = datetime.utcnow()

    if node is None:
        return {
            "node_id": canonical_id,
            "alias_id": meta.get("alias_id", canonical_id),
            "hazard": meta.get("hazard", "unknown"),
            "name": meta.get("name", canonical_id),
            "latitude": meta.get("latitude"),
            "longitude": meta.get("longitude"),
            "battery": None,
            "device_status": "waiting",
            "data_source": "waiting",
            "online": False,
            "raw_measurements": {},
            "measurements": {},
            "sensor_breakdown": {},
            "early_warning_drivers": [],
            "recommended_actions": [],
            "risk_score": 0.0,
            "base_risk_score": 0.0,
            "predicted_risk": 0.0,
            "predicted_risk_15m": 0.0,
            "predicted_risk_30m": 0.0,
            "severity": "SAFE",
            "confidence": 0,
            "trend": "MONITORING",
            "direction": "MONITORING",
            "rate_per_minute": 0.0,
            "acceleration": 0.0,
            "anomaly_zscore": 0.0,
            "early_warning": False,
            "time_to_critical_minutes": None,
            "signal_quality": 0.0,
            "prediction": "Waiting for live sensor telemetry from hardware node.",
            "risk_history": [],
            "last_seen": None,
            "updated_at": None,
        }

    # Node is considered online if updated within last 5 minutes
    last_dt = node.updated_at or node.last_seen
    online = bool(last_dt and (now - last_dt) <= timedelta(minutes=5))

    return {
        "node_id": node.node_id,
        "alias_id": node.alias_id or meta.get("alias_id", node.node_id),
        "hazard": node.hazard,
        "name": node.name or meta.get("name", node.node_id),
        "latitude": node.latitude if node.latitude is not None else meta.get("latitude"),
        "longitude": node.longitude if node.longitude is not None else meta.get("longitude"),
        "battery": node.battery,
        "device_status": node.device_status or ("online" if online else "stale"),
        "data_source": node.data_source or "http_api",
        "online": online,
        "raw_measurements": node.raw_measurements if isinstance(node.raw_measurements, dict) else {},
        "measurements": node.measurements if isinstance(node.measurements, dict) else {},
        "sensor_breakdown": node.sensor_breakdown if isinstance(node.sensor_breakdown, dict) else {},
        "early_warning_drivers": node.early_warning_drivers if isinstance(node.early_warning_drivers, list) else [],
        "recommended_actions": node.recommended_actions if isinstance(node.recommended_actions, list) else [],
        "risk_score": float(node.risk_score or 0.0),
        "base_risk_score": float(node.base_risk_score or 0.0),
        "predicted_risk": float(node.predicted_risk or 0.0),
        "predicted_risk_15m": float(node.predicted_risk_15m or 0.0),
        "predicted_risk_30m": float(node.predicted_risk_30m or 0.0),
        "severity": node.severity or "SAFE",
        "confidence": float(node.confidence or 0.0),
        "trend": node.trend or "STABLE",
        "direction": node.direction or "MONITORING",
        "rate_per_minute": float(node.rate_per_minute or 0.0),
        "acceleration": float(node.acceleration or 0.0),
        "anomaly_zscore": float(node.anomaly_zscore or 0.0),
        "early_warning": bool(node.early_warning),
        "time_to_critical_minutes": node.time_to_critical_minutes,
        "signal_quality": float(node.signal_quality or 0.0),
        "prediction": node.prediction or "",
        "risk_history": node.risk_history if isinstance(node.risk_history, list) else [],
        "last_seen": safe_iso(node.last_seen),
        "updated_at": safe_iso(node.updated_at),
    }


def get_all_canonical_nodes(db: Session) -> List[Dict[str, Any]]:
    rows = db.query(NodeState).all()
    by_id = {row.node_id: row for row in rows}
    result: List[Dict[str, Any]] = []

    for cid, meta in CANONICAL_NODES.items():
        row = by_id.get(cid)
        if row is not None:
            result.append(serialize_node_state(row, cid))
            continue

        # Backfill cleanly from existing EnvironmentalEvent or SensorReading if NodeState is empty
        alias = meta.get("alias_id", cid)
        last_ev = (
            db.query(EnvironmentalEvent)
            .filter(EnvironmentalEvent.node_id.in_([cid, alias]))
            .order_by(desc(EnvironmentalEvent.last_updated), desc(EnvironmentalEvent.start_time))
            .first()
        )
        last_rd = (
            db.query(SensorReading)
            .filter(SensorReading.node_id.in_([cid, alias]))
            .order_by(desc(SensorReading.timestamp))
            .first()
        )

        entry = serialize_node_state(None, cid)
        if last_ev is not None:
            entry.update({
                "online": True,
                "device_status": "historical_sync",
                "data_source": "event_archive",
                "risk_score": float(last_ev.risk_score or 0.0),
                "predicted_risk": float(last_ev.risk_score or 0.0),
                "severity": last_ev.severity or "SAFE",
                "confidence": float(last_ev.confidence or 0.0),
                "trend": last_ev.trend or "STABLE",
                "direction": last_ev.trend or "STABLE",
                "prediction": last_ev.prediction or entry["prediction"],
                "measurements": last_ev.sensor_readings if isinstance(last_ev.sensor_readings, dict) else {},
                "risk_history": last_ev.risk_history if isinstance(last_ev.risk_history, list) else [],
                "latitude": last_ev.latitude if last_ev.latitude is not None else entry["latitude"],
                "longitude": last_ev.longitude if last_ev.longitude is not None else entry["longitude"],
                "last_seen": safe_iso(last_ev.last_updated or last_ev.start_time),
            })
        elif last_rd is not None:
            entry.update({
                "online": True,
                "device_status": last_rd.device_status or "online",
                "data_source": "sensor_archive",
                "measurements": last_rd.measurements if isinstance(last_rd.measurements, dict) else {},
                "latitude": last_rd.latitude if last_rd.latitude is not None else entry["latitude"],
                "longitude": last_rd.longitude if last_rd.longitude is not None else entry["longitude"],
                "last_seen": safe_iso(last_rd.timestamp),
            })
        result.append(entry)

    # Include any extra custom nodes beyond the 7 canonical ones
    for row in rows:
        if row.node_id not in CANONICAL_NODES:
            result.append(serialize_node_state(row, row.node_id))

    return result


def ingest_sensor_payload(
    payload: Dict[str, Any],
    db: Session,
    source: str = "http_api",
) -> Dict[str, Any]:
    """
    Process one sensor telemetry packet end-to-end:
      normalize -> filter/condition -> score risk -> predict disaster ->
      persist NodeState/SensorReading/Event/Alert -> broadcast WebSocket.
    """
    if not isinstance(payload, dict):
        payload = {}

    raw_node_id = payload.get("node_id") or payload.get("node")
    raw_hazard = payload.get("hazard")
    node_id = normalize_node_id(raw_node_id, raw_hazard)
    hazard = normalize_hazard(raw_hazard, node_id)
    meta = CANONICAL_NODES.get(node_id, {})

    raw_measurements = extract_measurements(payload)
    timestamp = parse_timestamp(payload.get("timestamp") or payload.get("last_updated"))
    now = datetime.utcnow()

    loc_obj = payload.get("location") if isinstance(payload.get("location"), dict) else {}
    latitude = safe_float(
        payload.get("latitude")
        or payload.get("lat")
        or loc_obj.get("latitude")
        or loc_obj.get("lat")
        or meta.get("latitude")
    )
    longitude = safe_float(
        payload.get("longitude")
        or payload.get("lng")
        or payload.get("lon")
        or loc_obj.get("longitude")
        or loc_obj.get("lng")
        or meta.get("longitude")
    )

    device_obj = payload.get("device") if isinstance(payload.get("device"), dict) else {}
    battery = safe_float(payload.get("battery") or device_obj.get("battery"))
    device_status = str(
        payload.get("device_status")
        or device_obj.get("status")
        or payload.get("status")
        or "online"
    )
    resolved_source = str(payload.get("data_source") or payload.get("source") or source)

    # 1. Hardware Signal Conditioning (de-glitching, EMA, aliases, dV/dt)
    conditioned = signal_conditioner.process(
        node_id=node_id,
        hazard=hazard,
        raw_measurements=raw_measurements,
        timestamp=timestamp,
    )
    smoothed_measurements = conditioned["smoothed_measurements"]
    raw_calibrated = conditioned["raw_measurements"]
    rates_per_min = conditioned["sensor_rates_per_min"]
    signal_quality = conditioned["signal_quality"]
    completeness = conditioned["sensor_completeness"]

    # 2. High-Sensitivity Risk Scoring
    risk_result = calculate_risk(
        hazard=hazard,
        measurements=smoothed_measurements,
        sensor_rates_per_min=rates_per_min,
    )
    current_risk = float(risk_result["risk_score"])

    # 3. Persist raw + smoothed SensorReading
    reading = SensorReading(
        node_id=node_id,
        hazard=hazard,
        timestamp=timestamp,
        latitude=latitude,
        longitude=longitude,
        measurements=smoothed_measurements,
        battery=battery,
        device_status=device_status,
    )
    db.add(reading)
    db.commit()
    db.refresh(reading)

    # 4. Update Live NodeState & Run Early Disaster Prediction
    node_state = db.query(NodeState).filter(NodeState.node_id == node_id).first()
    existing_history: List[Dict[str, Any]] = []
    if node_state and isinstance(node_state.risk_history, list):
        existing_history = list(node_state.risk_history)

    existing_history.append({
        "timestamp": timestamp.isoformat(),
        "risk_score": current_risk,
        "severity": risk_result["severity"],
    })
    trimmed_history = existing_history[-30:]

    pred_result = predict_risk(
        current_risk=current_risk,
        risk_history=trimmed_history,
        early_warning_drivers=risk_result.get("early_warning_drivers"),
        sensor_completeness=completeness,
    )

    combined_confidence = round((0.5 * risk_result["confidence"]) + (0.5 * pred_result["confidence"]), 1)
    final_prediction_text = pred_result["prediction"] or risk_result["prediction"]
    final_trend = pred_result["direction"] if pred_result["direction"] != "MONITORING" else risk_result["trend"]

    if node_state is None:
        node_state = NodeState(
            node_id=node_id,
            alias_id=meta.get("alias_id", node_id),
            hazard=hazard,
            name=meta.get("name", node_id),
        )
        db.add(node_state)

    node_state.alias_id = meta.get("alias_id", node_id)
    node_state.hazard = hazard
    node_state.name = meta.get("name", node_id)
    node_state.latitude = latitude
    node_state.longitude = longitude
    node_state.battery = battery
    node_state.device_status = device_status
    node_state.data_source = resolved_source
    node_state.raw_measurements = raw_calibrated
    node_state.measurements = smoothed_measurements
    node_state.sensor_breakdown = risk_result.get("sensor_breakdown", {})
    node_state.early_warning_drivers = risk_result.get("early_warning_drivers", [])
    node_state.recommended_actions = risk_result.get("recommended_actions", [])
    node_state.risk_score = current_risk
    node_state.base_risk_score = float(risk_result.get("base_risk_score", current_risk))
    node_state.predicted_risk = float(pred_result["predicted_risk"])
    node_state.predicted_risk_15m = float(pred_result["predicted_risk_15m"])
    node_state.predicted_risk_30m = float(pred_result["predicted_risk_30m"])
    node_state.severity = risk_result["severity"]
    node_state.confidence = combined_confidence
    node_state.trend = final_trend
    node_state.direction = pred_result["direction"]
    node_state.rate_per_minute = float(pred_result["rate_per_minute"])
    node_state.acceleration = float(pred_result["acceleration"])
    node_state.anomaly_zscore = float(pred_result["anomaly_zscore"])
    node_state.early_warning = 1 if pred_result["early_warning"] else 0
    node_state.time_to_critical_minutes = pred_result["time_to_critical_minutes"]
    node_state.signal_quality = signal_quality
    node_state.prediction = final_prediction_text
    node_state.risk_history = trimmed_history
    node_state.last_seen = timestamp
    node_state.updated_at = now
    db.commit()
    db.refresh(node_state)

    # 5. Environmental Event Lifecycle (triggers early when risk >= 35 or early_warning + pred >= 42)
    event = (
        db.query(EnvironmentalEvent)
        .filter(
            EnvironmentalEvent.node_id == node_id,
            EnvironmentalEvent.hazard == hazard,
            EnvironmentalEvent.status == "active",
        )
        .order_by(desc(EnvironmentalEvent.last_updated))
        .first()
    )

    event_id: Optional[int] = None
    should_track_event = current_risk >= 35.0 or (pred_result["early_warning"] and pred_result["predicted_risk"] >= 42.0)

    if should_track_event:
        if event is None:
            event = EnvironmentalEvent(
                node_id=node_id,
                hazard=hazard,
                severity=risk_result["severity"],
                risk_score=current_risk,
                peak_risk_score=current_risk,
                confidence=combined_confidence,
                trend=final_trend,
                latitude=latitude,
                longitude=longitude,
                start_time=timestamp,
                last_updated=now,
                status="active",
                prediction=final_prediction_text,
                sensor_readings=smoothed_measurements,
                risk_history=trimmed_history[-20:],
            )
            db.add(event)
            db.commit()
            db.refresh(event)
        else:
            event.risk_score = current_risk
            event.peak_risk_score = max(float(event.peak_risk_score or 0.0), current_risk)
            event.severity = risk_result["severity"]
            event.confidence = combined_confidence
            event.trend = final_trend
            event.latitude = latitude
            event.longitude = longitude
            event.last_updated = now
            event.prediction = final_prediction_text
            event.sensor_readings = smoothed_measurements
            event.risk_history = trimmed_history[-30:]
            db.commit()
        event_id = event.id
    elif event is not None and current_risk < 25.0:
        # Mark recovered event resolved cleanly once risk returns to baseline
        event.risk_score = current_risk
        event.severity = "SAFE"
        event.trend = "IMPROVING"
        event.status = "resolved"
        event.resolved_time = now
        event.last_updated = now
        event.prediction = final_prediction_text
        event.sensor_readings = smoothed_measurements
        db.commit()

    # 6. Early-Warning & Critical Alert Generation (with escalation-aware cooldown)
    alert_obj: Optional[Alert] = None
    should_alert = current_risk >= 55.0 or (pred_result["early_warning"] and pred_result["predicted_risk"] >= 65.0)
    if should_alert:
        alert_payload = create_alert(
            hazard=hazard,
            node_id=node_id,
            risk_result={
                "risk_score": current_risk,
                "confidence": combined_confidence,
                "trend": final_trend,
                "prediction": final_prediction_text,
            },
            measurements=smoothed_measurements,
        )
        level = alert_payload["level"]
        priority = "URGENT" if current_risk >= 80 else ("HIGH" if current_risk >= 60 else "EARLY_WARNING")
        if level == "SAFE" and pred_result["early_warning"]:
            level = "EARLY_WARNING"
            alert_payload["message"] = (
                f"EARLY WARNING {hazard.replace('_', ' ').upper()} at {node_id}: "
                f"current risk {current_risk:.1f}%, projected {pred_result['predicted_risk']:.1f}%."
            )

        recent_same = (
            db.query(Alert)
            .filter(Alert.node_id == node_id, Alert.level == level)
            .order_by(desc(Alert.created_at))
            .first()
        )
        cooldown_ok = (
            recent_same is None
            or recent_same.created_at is None
            or (now - recent_same.created_at) >= timedelta(seconds=25)
        )

        if cooldown_ok:
            alert_obj = Alert(
                event_id=event_id,
                node_id=node_id,
                hazard=hazard,
                level=level,
                priority=priority,
                risk_score=current_risk,
                confidence=combined_confidence,
                trend=final_trend,
                message=alert_payload["message"],
                prediction=final_prediction_text,
                sensor_readings=smoothed_measurements,
                latitude=latitude,
                longitude=longitude,
                created_at=now,
                status="active",
            )
            db.add(alert_obj)
            db.commit()
            db.refresh(alert_obj)

    serialized_node = serialize_node_state(node_state, node_id)

    event_sync_dict = None
    if event is not None:
        event_sync_dict = {
            "id": event.id,
            "node_id": event.node_id,
            "hazard": event.hazard,
            "severity": event.severity,
            "risk_score": event.risk_score,
            "peak_risk_score": event.peak_risk_score,
            "confidence": event.confidence,
            "trend": event.trend,
            "status": event.status,
            "prediction": event.prediction,
            "latitude": event.latitude,
            "longitude": event.longitude,
            "start_time": safe_iso(event.start_time),
            "last_updated": safe_iso(event.last_updated),
            "sensor_readings": event.sensor_readings,
        }

    alert_sync_dict = None
    if alert_obj is not None:
        alert_sync_dict = {
            "id": alert_obj.id,
            "event_id": alert_obj.event_id,
            "node_id": alert_obj.node_id,
            "node": alert_obj.node_id,
            "hazard": alert_obj.hazard,
            "level": alert_obj.level,
            "severity": alert_obj.level,
            "priority": alert_obj.priority,
            "risk_score": alert_obj.risk_score,
            "risk": alert_obj.risk_score,
            "message": alert_obj.message,
            "active": True,
            "timestamp": safe_iso(alert_obj.created_at),
            "created_at": safe_iso(alert_obj.created_at),
        }

    # 7. Push real-time WebSocket update & persist to Firebase RTDB storage
    ws_manager.broadcast_sync({
        "type": "node_update",
        "node": serialized_node,
        "event_id": event_id,
        "alert_created": alert_obj is not None,
    })
    ws_manager.sync_ai_to_firebase(node_id, serialized_node, event_sync_dict, alert_sync_dict)

    return {
        "status": "success",
        "message": "Sensor data processed",
        "sensor_id": reading.id,
        "event_id": event_id,
        "alert_id": alert_obj.id if alert_obj else None,
        "hazard": hazard,
        "node_id": node_id,
        "data_source": resolved_source,
        "risk_score": current_risk,
        "risk_level": risk_result["severity"],
        "predicted_risk": pred_result["predicted_risk"],
        "predicted_risk_15m": pred_result["predicted_risk_15m"],
        "predicted_risk_30m": pred_result["predicted_risk_30m"],
        "early_warning": pred_result["early_warning"],
        "rate_per_minute": pred_result["rate_per_minute"],
        "time_to_critical_minutes": pred_result["time_to_critical_minutes"],
        "confidence": combined_confidence,
        "trend": final_trend,
        "direction": pred_result["direction"],
        "signal_quality": signal_quality,
        "prediction": final_prediction_text,
        "measurements": smoothed_measurements,
        "sensor_breakdown": risk_result.get("sensor_breakdown", {}),
    }
