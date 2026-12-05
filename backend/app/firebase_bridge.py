"""
ENVIGUARD Persistent Firebase Realtime Database Storage & Bridge
=================================================================
Supports full two-way synchronization with Firebase RTDB:
  1. Listens/syncs hardware telemetry from /hazards, /nodes, /enviguard/sensors, /sensors
  2. Persists live 7-node states (/nodes), time-series sensor logs (/sensor_history),
     incidents (/events), alerts (/alerts), forecasts & LLM output (/ai_predictions),
     saved reports (/reports), and /system metadata
  3. Hydrates backend SQLite state from Firebase RTDB on startup so Render restarts
     never wipe monitoring history or saved reports
  4. Works via Firebase Admin SDK (if credentials set) OR RTDB HTTPS REST API
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import hashlib
import json
import os
import threading
import time
from typing import Any, Dict, List, Optional

try:
    import firebase_admin
    from firebase_admin import credentials, db as rtdb
except Exception:  # pragma: no cover
    firebase_admin = None
    credentials = None
    rtdb = None

import requests

from .database import SessionLocal
from .ingestion import extract_measurements, ingest_sensor_payload, parse_timestamp, ws_manager
from .models import Alert, EnvironmentalEvent, NodeState, ReportRecord
from .signal_processor import CANONICAL_NODES, normalize_hazard, normalize_node_id


DEFAULT_FIREBASE_URL = "https://envi-guard-default-rtdb.asia-southeast1.firebasedatabase.app"
FIREBASE_CREDENTIALS_FILE = os.environ.get("FIREBASE_CREDENTIALS", "firebase-credentials.json")
FIREBASE_CREDENTIALS_JSON = os.environ.get("FIREBASE_CREDENTIALS_JSON", "")
FIREBASE_DATABASE_URL = os.environ.get("FIREBASE_DATABASE_URL", DEFAULT_FIREBASE_URL).rstrip("/")
FIREBASE_DB_SECRET = os.environ.get("FIREBASE_DB_SECRET", "").strip()

WATCH_PATHS = ["/hazards", "/enviguard/sensors", "/nodes", "/sensors"]
MAX_HISTORY_PER_NODE = 180

_state_lock = threading.Lock()
_seen_hashes: Dict[str, str] = {}
_history_counts: Dict[str, int] = {}
_write_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="fb-store")

_bridge_status: Dict[str, Any] = {
    "connected": False,
    "mode": "initializing",
    "database_url": FIREBASE_DATABASE_URL,
    "last_packet_at": None,
    "packets_ingested": 0,
    "writes_persisted": 0,
    "last_error": None,
}
_admin_initialized = False


def get_firebase_status() -> Dict[str, Any]:
    with _state_lock:
        return dict(_bridge_status)


# ============================================================
# LOW-LEVEL RTDB TRANSPORT (Admin SDK OR HTTPS REST)
# ============================================================

def _rest_url(path: str) -> str:
    clean = "/" + path.strip("/")
    if clean == "/":
        clean = ""
    url = f"{FIREBASE_DATABASE_URL}{clean}.json"
    if FIREBASE_DB_SECRET:
        url += f"?auth={FIREBASE_DB_SECRET}"
    return url


def rtdb_get(path: str) -> Any:
    if _admin_initialized and rtdb is not None:
        try:
            return rtdb.reference(path).get()
        except Exception:
            pass
    try:
        resp = requests.get(_rest_url(path), timeout=6)
        if resp.status_code == 200:
            return resp.json()
    except Exception:
        pass
    return None


def rtdb_put(path: str, data: Any) -> bool:
    if _admin_initialized and rtdb is not None:
        try:
            rtdb.reference(path).set(data)
            return True
        except Exception:
            pass
    try:
        resp = requests.put(_rest_url(path), json=data, timeout=6)
        return resp.status_code in (200, 204)
    except Exception:
        return False


def rtdb_patch(path: str, data: Dict[str, Any]) -> bool:
    if _admin_initialized and rtdb is not None:
        try:
            rtdb.reference(path).update(data)
            return True
        except Exception:
            pass
    try:
        resp = requests.patch(_rest_url(path), json=data, timeout=6)
        return resp.status_code in (200, 204)
    except Exception:
        return False


def rtdb_post(path: str, data: Any) -> Optional[str]:
    if _admin_initialized and rtdb is not None:
        try:
            ref = rtdb.reference(path).push(data)
            return ref.key
        except Exception:
            pass
    try:
        resp = requests.post(_rest_url(path), json=data, timeout=6)
        if resp.status_code == 200:
            body = resp.json()
            if isinstance(body, dict):
                return body.get("name")
    except Exception:
        pass
    return None


def rtdb_delete(path: str) -> bool:
    if _admin_initialized and rtdb is not None:
        try:
            rtdb.reference(path).delete()
            return True
        except Exception:
            pass
    try:
        resp = requests.delete(_rest_url(path), timeout=6)
        return resp.status_code in (200, 204)
    except Exception:
        return False


# ============================================================
# HARDWARE PACKET DETECTION & DEDUPLICATION
# ============================================================

def _looks_like_sensor_packet(obj: Any) -> bool:
    if not isinstance(obj, dict):
        return False
    if "measurements" in obj or "sensors" in obj or "sensor_readings" in obj:
        return True
    if "node_id" in obj or "node" in obj or "hazard" in obj:
        return any(
            isinstance(v, (int, float))
            for k, v in obj.items()
            if k not in ("last_updated", "last_update", "timestamp", "risk")
        )
    sensor_hints = {
        "temperature", "temp", "humidity", "hum", "water_level", "rainfall",
        "flow_rate", "soil_moisture", "smoke", "gas", "pm25", "pm10", "co",
        "no2", "voc", "vibration", "soil_tilt", "tilt", "ph", "ph_digital",
        "turbidity", "turbidity_raw", "tds", "dissolved_oxygen", "flame",
        "heat_index", "solar_radiation",
    }
    return any(k.lower() in sensor_hints for k in obj.keys())


def _infer_from_path(root_path: str, sub_path: str) -> tuple[Optional[str], Optional[str]]:
    joined = f"{root_path}/{sub_path}".strip("/")
    parts = [p for p in joined.split("/") if p]
    inferred_node = None
    inferred_hazard = None

    known_hazards = {
        "flood", "forest_fire", "air_pollution", "extreme_heat",
        "landslide", "chemical_leak", "water_quality",
    }
    known_nodes = {
        "RIVER_01", "FOREST_01", "CITY_01", "HEAT_01",
        "HILL_01", "INDUSTRY_01", "WATER_01",
    }

    for p in reversed(parts):
        low = p.lower()
        up = p.upper()
        if not inferred_hazard and low in known_hazards:
            inferred_hazard = low
        if not inferred_node and (up.startswith("NODE_") or up in known_nodes):
            inferred_node = up

    return inferred_node, inferred_hazard


def _sensor_fingerprint(node_key: str, hazard_key: str, packet: Dict[str, Any]) -> str:
    meas = extract_measurements(packet)
    ts = packet.get("timestamp") or packet.get("last_updated") or packet.get("last_update") or ""
    canonical = json.dumps({"m": meas, "ts": ts}, sort_keys=True, default=str)
    return hashlib.sha256(f"{node_key}:{hazard_key}:{canonical}".encode("utf-8")).hexdigest()


def _process_packet(
    packet: Dict[str, Any],
    inferred_node: Optional[str] = None,
    inferred_hazard: Optional[str] = None,
) -> None:
    # Skip echoes of our own backend persistence writes to /nodes
    if packet.get("updated_by") == "enviguard_backend":
        return

    payload = dict(packet)
    if not payload.get("node_id"):
        payload["node_id"] = payload.get("node") or inferred_node
    if not payload.get("hazard") and inferred_hazard:
        payload["hazard"] = inferred_hazard

    canon_node = normalize_node_id(payload.get("node_id"), payload.get("hazard"))
    canon_hazard = normalize_hazard(payload.get("hazard"), canon_node)
    digest = _sensor_fingerprint(canon_node, canon_hazard, payload)

    with _state_lock:
        if _seen_hashes.get(canon_node) == digest:
            return
        _seen_hashes[canon_node] = digest

    session = SessionLocal()
    try:
        ingest_sensor_payload(payload, session, source="firebase_rtdb")
        with _state_lock:
            _bridge_status["packets_ingested"] += 1
            _bridge_status["last_packet_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            _bridge_status["last_error"] = None
    except Exception as exc:
        with _state_lock:
            _bridge_status["last_error"] = str(exc)[:180]
    finally:
        session.close()


def _dispatch_snapshot(data: Any, root_path: str, sub_path: str = "") -> None:
    if not data or not isinstance(data, dict):
        return

    if _looks_like_sensor_packet(data):
        inf_node, inf_haz = _infer_from_path(root_path, sub_path)
        _process_packet(data, inferred_node=inf_node, inferred_hazard=inf_haz)
        return

    for key, val in data.items():
        if isinstance(val, dict):
            next_sub = f"{sub_path}/{key}".strip("/")
            if _looks_like_sensor_packet(val):
                inf_node, inf_haz = _infer_from_path(root_path, next_sub)
                _process_packet(val, inferred_node=inf_node, inferred_hazard=inf_haz)


# ============================================================
# PERSISTENT CLOUD DATABASE WRITES TO FIREBASE RTDB
# ============================================================

def _trim_node_history_if_needed(node_id: str) -> None:
    count = _history_counts.get(node_id, 0) + 1
    _history_counts[node_id] = count
    if count % 25 != 0:
        return
    hist = rtdb_get(f"/sensor_history/{node_id}")
    if isinstance(hist, dict) and len(hist) > MAX_HISTORY_PER_NODE:
        sorted_keys = sorted(hist.keys())
        excess = len(sorted_keys) - MAX_HISTORY_PER_NODE
        for old_k in sorted_keys[:excess]:
            rtdb_delete(f"/sensor_history/{node_id}/{old_k}")


def _persist_worker(
    node_id: str,
    node_dict: Dict[str, Any],
    event_dict: Optional[Dict[str, Any]],
    alert_dict: Optional[Dict[str, Any]],
) -> None:
    try:
        hazard = str(node_dict.get("hazard") or "unknown")
        now_iso = datetime.utcnow().isoformat() + "Z"

        # 1. Canonical live node state (/nodes/{node_id})
        node_payload = dict(node_dict)
        node_payload.pop("risk_history", None)  # Keep /nodes lean; full series lives in /sensor_history
        node_payload["updated_by"] = "enviguard_backend"
        ok = rtdb_put(f"/nodes/{node_id}", node_payload)

        # 2. Time-series sensor reading archive (/sensor_history/{node_id})
        rtdb_post(
            f"/sensor_history/{node_id}",
            {
                "node_id": node_id,
                "hazard": hazard,
                "timestamp": node_dict.get("last_seen") or now_iso,
                "measurements": node_dict.get("measurements") or {},
                "raw_measurements": node_dict.get("raw_measurements") or {},
                "risk_score": node_dict.get("risk_score", 0),
                "predicted_risk": node_dict.get("predicted_risk", 0),
                "severity": node_dict.get("severity", "SAFE"),
                "early_warning": bool(node_dict.get("early_warning")),
                "data_source": node_dict.get("data_source", "http_api"),
            },
        )
        _trim_node_history_if_needed(node_id)

        # 3. AI predictions & early warning forecast (/ai_predictions/{node_id})
        rtdb_put(
            f"/ai_predictions/{node_id}",
            {
                "node_id": node_id,
                "hazard": hazard,
                "risk_score": node_dict.get("risk_score"),
                "predicted_risk": node_dict.get("predicted_risk"),
                "predicted_risk_15m": node_dict.get("predicted_risk_15m"),
                "predicted_risk_30m": node_dict.get("predicted_risk_30m"),
                "severity": node_dict.get("severity"),
                "early_warning": node_dict.get("early_warning"),
                "direction": node_dict.get("direction"),
                "rate_per_minute": node_dict.get("rate_per_minute"),
                "time_to_critical_minutes": node_dict.get("time_to_critical_minutes"),
                "prediction": node_dict.get("prediction"),
                "updated_at": node_dict.get("updated_at") or now_iso,
            },
        )

        # 4. Update /hazards/{hazard} risk & status metadata without modifying /sensors
        if hazard in CANONICAL_NODES.get(node_id, {}).get("hazard", hazard):
            rtdb_patch(
                f"/hazards/{hazard}",
                {
                    "node": node_id,
                    "risk": node_dict.get("risk_score", 0),
                    "predicted_risk": node_dict.get("predicted_risk", 0),
                    "status": node_dict.get("severity", "SAFE"),
                    "early_warning": bool(node_dict.get("early_warning")),
                    "last_update": now_iso,
                },
            )

        # 5. Persist environmental event & alert if created/updated
        if event_dict and event_dict.get("id") is not None:
            rtdb_put(f"/events/event_{event_dict['id']}", event_dict)

        if alert_dict and alert_dict.get("id") is not None:
            rtdb_put(f"/alerts/alert_{int(alert_dict['id']):04d}", alert_dict)

        # 6. Update /system heartbeat
        rtdb_patch(
            "/system",
            {
                "status": "ONLINE",
                "monitoring": True,
                "last_update": now_iso,
                "database_storage": "firebase_rtdb_persistent",
            },
        )

        if ok:
            with _state_lock:
                _bridge_status["writes_persisted"] += 1
    except Exception as exc:
        with _state_lock:
            _bridge_status["last_error"] = f"RTDB write error: {str(exc)[:140]}"


def persist_telemetry_to_firebase(
    node_id: str,
    node_dict: Dict[str, Any],
    event_dict: Optional[Dict[str, Any]] = None,
    alert_dict: Optional[Dict[str, Any]] = None,
) -> None:
    """Queue asynchronous Firebase RTDB persistence without blocking FastAPI responses."""
    try:
        _write_executor.submit(_persist_worker, node_id, node_dict, event_dict, alert_dict)
    except Exception:
        pass


def save_report_to_firebase(report_dict: Dict[str, Any]) -> bool:
    key = report_dict.get("report_key")
    if not key:
        return False
    return rtdb_put(f"/reports/{key}", report_dict)


def fetch_reports_from_firebase() -> List[Dict[str, Any]]:
    raw = rtdb_get("/reports")
    if not isinstance(raw, dict):
        return []
    items = [v for v in raw.values() if isinstance(v, dict)]
    items.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return items[:50]


# ============================================================
# STARTUP HYDRATION FROM FIREBASE RTDB -> SQLITE CACHE
# ============================================================

def hydrate_from_firebase_on_startup() -> None:
    """
    Restores /nodes, /events, /alerts, and /reports from Firebase RTDB into local
    SQLite whenever the server boots cleanly (prevents data loss on Render restarts).
    """
    session = SessionLocal()
    try:
        # 1. Hydrate NodeState from /nodes or /hazards
        existing_nodes = session.query(NodeState).count()
        if existing_nodes == 0:
            fb_nodes = rtdb_get("/nodes")
            if isinstance(fb_nodes, dict):
                for key, item in fb_nodes.items():
                    if not isinstance(item, dict):
                        continue
                    cid = normalize_node_id(item.get("node_id") or key, item.get("hazard"))
                    if cid not in CANONICAL_NODES:
                        continue
                    meta = CANONICAL_NODES[cid]
                    ts = parse_timestamp(item.get("last_seen") or item.get("updated_at"))
                    session.add(
                        NodeState(
                            node_id=cid,
                            alias_id=meta["alias_id"],
                            hazard=item.get("hazard") or meta["hazard"],
                            name=item.get("name") or meta["name"],
                            latitude=item.get("latitude", meta["latitude"]),
                            longitude=item.get("longitude", meta["longitude"]),
                            battery=item.get("battery"),
                            device_status=item.get("device_status", "online"),
                            data_source=item.get("data_source", "firebase_rtdb"),
                            raw_measurements=item.get("raw_measurements") or item.get("measurements") or {},
                            measurements=item.get("measurements") or {},
                            sensor_breakdown=item.get("sensor_breakdown") or {},
                            early_warning_drivers=item.get("early_warning_drivers") or [],
                            recommended_actions=item.get("recommended_actions") or [],
                            risk_score=float(item.get("risk_score") or 0.0),
                            base_risk_score=float(item.get("base_risk_score") or item.get("risk_score") or 0.0),
                            predicted_risk=float(item.get("predicted_risk") or item.get("risk_score") or 0.0),
                            predicted_risk_15m=float(item.get("predicted_risk_15m") or item.get("risk_score") or 0.0),
                            predicted_risk_30m=float(item.get("predicted_risk_30m") or item.get("risk_score") or 0.0),
                            severity=item.get("severity", "SAFE"),
                            confidence=float(item.get("confidence") or 0.0),
                            trend=item.get("trend", "STABLE"),
                            direction=item.get("direction", "MONITORING"),
                            rate_per_minute=float(item.get("rate_per_minute") or 0.0),
                            acceleration=float(item.get("acceleration") or 0.0),
                            anomaly_zscore=float(item.get("anomaly_zscore") or 0.0),
                            early_warning=1 if item.get("early_warning") else 0,
                            time_to_critical_minutes=item.get("time_to_critical_minutes"),
                            signal_quality=float(item.get("signal_quality") or 0.0),
                            prediction=item.get("prediction", ""),
                            risk_history=[],
                            last_seen=ts,
                            updated_at=ts,
                        )
                    )
                session.commit()

        # 2. Ensure all 7 canonical /nodes entries exist in Firebase RTDB if missing
        fb_nodes_check = rtdb_get("/nodes")
        if not isinstance(fb_nodes_check, dict) or len(fb_nodes_check) < len(CANONICAL_NODES):
            now_iso = datetime.utcnow().isoformat() + "Z"
            for cid, meta in CANONICAL_NODES.items():
                if not isinstance(fb_nodes_check, dict) or cid not in fb_nodes_check:
                    rtdb_put(
                        f"/nodes/{cid}",
                        {
                            "node_id": cid,
                            "alias_id": meta["alias_id"],
                            "hazard": meta["hazard"],
                            "name": meta["name"],
                            "latitude": meta["latitude"],
                            "longitude": meta["longitude"],
                            "risk_score": 0.0,
                            "predicted_risk": 0.0,
                            "severity": "SAFE",
                            "early_warning": False,
                            "device_status": "waiting",
                            "data_source": "firebase_rtdb",
                            "measurements": {},
                            "updated_at": now_iso,
                            "updated_by": "enviguard_backend",
                        },
                    )

        # 3. Hydrate Events
        if session.query(EnvironmentalEvent).count() == 0:
            fb_events = rtdb_get("/events")
            if isinstance(fb_events, dict):
                for ev in fb_events.values():
                    if not isinstance(ev, dict):
                        continue
                    session.add(
                        EnvironmentalEvent(
                            node_id=normalize_node_id(ev.get("node_id") or ev.get("node"), ev.get("hazard")),
                            hazard=normalize_hazard(ev.get("hazard")),
                            severity=ev.get("severity", "WARNING"),
                            risk_score=float(ev.get("risk_score") or 0.0),
                            peak_risk_score=float(ev.get("peak_risk_score") or ev.get("risk_score") or 0.0),
                            confidence=float(ev.get("confidence") or 75.0),
                            trend=ev.get("trend", "STABLE"),
                            latitude=ev.get("latitude"),
                            longitude=ev.get("longitude"),
                            start_time=parse_timestamp(ev.get("start_time") or ev.get("created_at")),
                            last_updated=parse_timestamp(ev.get("last_updated") or ev.get("start_time")),
                            status=ev.get("status", "active"),
                            prediction=ev.get("prediction", ""),
                            sensor_readings=ev.get("sensor_readings") or {},
                            risk_history=ev.get("risk_history") or [],
                        )
                    )
                session.commit()

        # 4. Hydrate Alerts
        if session.query(Alert).count() == 0:
            fb_alerts = rtdb_get("/alerts")
            if isinstance(fb_alerts, dict):
                for al in fb_alerts.values():
                    if not isinstance(al, dict):
                        continue
                    cid = normalize_node_id(al.get("node_id") or al.get("node"), al.get("hazard"))
                    lvl = str(al.get("level") or al.get("severity") or "HIGH").upper()
                    session.add(
                        Alert(
                            node_id=cid,
                            hazard=normalize_hazard(al.get("hazard"), cid),
                            level=lvl,
                            priority=al.get("priority") or ("URGENT" if lvl == "CRITICAL" else "HIGH"),
                            risk_score=float(al.get("risk_score") or al.get("risk") or 0.0),
                            confidence=float(al.get("confidence") or 80.0),
                            trend=al.get("trend", "STABLE"),
                            message=al.get("message", "Environmental alert recorded"),
                            prediction=al.get("prediction", ""),
                            sensor_readings=al.get("sensor_readings") or {},
                            latitude=al.get("latitude"),
                            longitude=al.get("longitude"),
                            created_at=parse_timestamp(al.get("created_at") or al.get("timestamp")),
                            status="active" if al.get("active", True) else str(al.get("status", "resolved")),
                        )
                    )
                session.commit()

        # 5. Hydrate Saved Reports
        if session.query(ReportRecord).count() == 0:
            for rep in fetch_reports_from_firebase():
                if not rep.get("report_key"):
                    continue
                session.add(
                    ReportRecord(
                        report_key=rep["report_key"],
                        title=rep.get("title", "ENVIGUARD Report"),
                        overall_threat_level=rep.get("overall_threat_level", "SAFE"),
                        total_events=int(rep.get("total_events") or 0),
                        total_alerts=int(rep.get("total_alerts") or 0),
                        online_nodes=int(rep.get("online_nodes") or 0),
                        summary=rep.get("summary", ""),
                        content_text=rep.get("content_text", ""),
                        snapshot=rep.get("snapshot") or {},
                        created_at=parse_timestamp(rep.get("created_at")),
                    )
                )
            session.commit()
    except Exception as exc:
        with _state_lock:
            _bridge_status["last_error"] = f"Hydration warning: {str(exc)[:140]}"
    finally:
        session.close()


# ============================================================
# INITIALIZATION & REAL-TIME LISTENERS
# ============================================================

def _load_credentials() -> Optional[Any]:
    if credentials is None:
        return None
    if FIREBASE_CREDENTIALS_JSON.strip():
        try:
            cert_dict = json.loads(FIREBASE_CREDENTIALS_JSON)
            return credentials.Certificate(cert_dict)
        except Exception as exc:
            with _state_lock:
                _bridge_status["last_error"] = f"Invalid FIREBASE_CREDENTIALS_JSON: {exc}"
            return None

    candidate_paths = [
        FIREBASE_CREDENTIALS_FILE,
        os.path.join(os.path.dirname(os.path.dirname(__file__)), "firebase-credentials.json"),
    ]
    for path in candidate_paths:
        if path and os.path.exists(path):
            try:
                return credentials.Certificate(path)
            except Exception as exc:
                with _state_lock:
                    _bridge_status["last_error"] = f"Invalid credentials file {path}: {exc}"
                return None
    return None


def _start_rest_poller() -> None:
    with _state_lock:
        _bridge_status["mode"] = "rtdb_rest_persistent"

    denied_paths = set()
    while True:
        if len(denied_paths) == len(WATCH_PATHS):
            with _state_lock:
                _bridge_status["connected"] = False
                _bridge_status["mode"] = "credentials_required"
            return

        any_ok = False
        for path in WATCH_PATHS:
            if path in denied_paths:
                continue
            try:
                resp = requests.get(_rest_url(path), timeout=5)
                if resp.status_code in (401, 403):
                    denied_paths.add(path)
                    with _state_lock:
                        _bridge_status["last_error"] = "Firebase RTDB rules deny read access."
                    continue
                if resp.status_code == 200:
                    any_ok = True
                    payload = resp.json()
                    _dispatch_snapshot(payload, path)
            except Exception as exc:
                with _state_lock:
                    _bridge_status["last_error"] = str(exc)[:160]

        with _state_lock:
            _bridge_status["connected"] = any_ok
        time.sleep(3)


def _start_listener() -> None:
    global _admin_initialized

    cred = _load_credentials()
    if cred is not None and firebase_admin is not None and rtdb is not None:
        try:
            try:
                firebase_admin.get_app()
            except ValueError:
                firebase_admin.initialize_app(cred, {"databaseURL": FIREBASE_DATABASE_URL})
            _admin_initialized = True
        except Exception as exc:
            with _state_lock:
                _bridge_status["last_error"] = str(exc)[:180]

    # Always register persistent RTDB writer (uses Admin SDK when present, else HTTPS REST)
    ws_manager.set_firebase_ai_writer(persist_telemetry_to_firebase)

    # Hydrate SQLite from Firebase RTDB immediately on startup
    hydrate_from_firebase_on_startup()

    if _admin_initialized and rtdb is not None:
        with _state_lock:
            _bridge_status["connected"] = True
            _bridge_status["mode"] = "firebase_admin_realtime"
            _bridge_status["last_error"] = None

        def _make_handler(root_path: str):
            def _handler(event):
                _dispatch_snapshot(event.data, root_path, event.path or "")
            return _handler

        for path in WATCH_PATHS:
            rtdb.reference(path).listen(_make_handler(path))
    else:
        _start_rest_poller()


def start_firebase_bridge() -> None:
    """Start Firebase RTDB storage sync, hydration, and listeners in a background thread."""
    thread = threading.Thread(target=_start_listener, daemon=True)
    thread.start()
