"""
ENVIGUARD Hybrid Firebase Realtime Database Bridge
===================================================
Connects Firebase RTDB (used by physical ESP32/ESP8266 hardware nodes)
directly into the in-process FastAPI ingestion + AI prediction pipeline.

Supports:
  - Firebase Admin SDK real-time listeners on /enviguard/sensors, /nodes, /sensors
  - Credentials via FIREBASE_CREDENTIALS_JSON env var OR firebase-credentials.json
  - Graceful REST polling fallback if service-account credentials are not yet mounted
  - Enriched AI risk/prediction writeback to /ai_predictions/{node_id}
"""

import hashlib
import json
import os
import threading
import time
from typing import Any, Dict, Optional

try:
    import firebase_admin
    from firebase_admin import credentials, db as rtdb
except Exception:  # pragma: no cover - optional if firebase-admin not installed locally
    firebase_admin = None
    credentials = None
    rtdb = None

import requests

from .database import SessionLocal
from .ingestion import ingest_sensor_payload, ws_manager


DEFAULT_FIREBASE_URL = "https://envi-guard-default-rtdb.asia-southeast1.firebasedatabase.app"
FIREBASE_CREDENTIALS_FILE = os.environ.get("FIREBASE_CREDENTIALS", "firebase-credentials.json")
FIREBASE_CREDENTIALS_JSON = os.environ.get("FIREBASE_CREDENTIALS_JSON", "")
FIREBASE_DATABASE_URL = os.environ.get("FIREBASE_DATABASE_URL", DEFAULT_FIREBASE_URL).rstrip("/")

WATCH_PATHS = ["/enviguard/sensors", "/nodes", "/sensors"]

_state_lock = threading.Lock()
_seen_hashes: Dict[str, str] = {}
_bridge_status: Dict[str, Any] = {
    "connected": False,
    "mode": "initializing",
    "database_url": FIREBASE_DATABASE_URL,
    "last_packet_at": None,
    "packets_ingested": 0,
    "last_error": None,
}
_admin_initialized = False


def get_firebase_status() -> Dict[str, Any]:
    with _state_lock:
        return dict(_bridge_status)


def _looks_like_sensor_packet(obj: Any) -> bool:
    if not isinstance(obj, dict):
        return False
    if "measurements" in obj or "sensor_readings" in obj:
        return True
    if "node_id" in obj or "hazard" in obj:
        return any(isinstance(v, (int, float)) for k, v in obj.items() if k not in ("last_updated", "timestamp"))
    # Raw sensor keys directly inside a node object (e.g. nodes/NODE_07)
    sensor_hints = {
        "temperature", "temp", "humidity", "hum", "water_level", "rainfall",
        "soil_moisture", "smoke", "gas", "pm25", "pm10", "co", "no2", "voc",
        "vibration", "soil_tilt", "tilt", "ph", "ph_digital", "turbidity",
        "turbidity_raw", "tds", "dissolved_oxygen", "flame", "heat_index",
    }
    return any(k.lower() in sensor_hints for k in obj.keys())


def _infer_node_from_path(root_path: str, sub_path: str) -> Optional[str]:
    joined = f"{root_path}/{sub_path}".strip("/")
    parts = [p for p in joined.split("/") if p]
    for p in reversed(parts):
        up = p.upper()
        if up.startswith("NODE_") or up in {
            "RIVER_01", "FOREST_01", "CITY_01", "HEAT_01", "HILL_01", "INDUSTRY_01", "WATER_01"
        }:
            return up
    return None


def _packet_hash(node_key: str, packet: Dict[str, Any]) -> str:
    # Include measurements + timestamps so identical replayed snapshots are skipped
    canonical = json.dumps(packet, sort_keys=True, default=str)
    return hashlib.sha256(f"{node_key}:{canonical}".encode("utf-8")).hexdigest()


def _process_packet(packet: Dict[str, Any], inferred_node: Optional[str] = None) -> None:
    payload = dict(packet)
    if not payload.get("node_id") and inferred_node:
        payload["node_id"] = inferred_node

    node_key = str(payload.get("node_id") or inferred_node or "UNKNOWN")
    digest = _packet_hash(node_key, payload)

    with _state_lock:
        if _seen_hashes.get(node_key) == digest:
            return
        _seen_hashes[node_key] = digest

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
        inferred = _infer_node_from_path(root_path, sub_path)
        _process_packet(data, inferred_node=inferred)
        return

    # Nested dict of node entries or push IDs
    for key, val in data.items():
        if isinstance(val, dict):
            next_sub = f"{sub_path}/{key}".strip("/")
            if _looks_like_sensor_packet(val):
                inferred = _infer_node_from_path(root_path, next_sub)
                _process_packet(val, inferred_node=inferred)


def _write_ai_state_to_firebase(node_id: str, node_dict: Dict[str, Any]) -> None:
    if not _admin_initialized or rtdb is None:
        return
    try:
        ref = rtdb.reference(f"/ai_predictions/{node_id}")
        ref.set({
            "node_id": node_id,
            "hazard": node_dict.get("hazard"),
            "risk_score": node_dict.get("risk_score"),
            "predicted_risk": node_dict.get("predicted_risk"),
            "predicted_risk_15m": node_dict.get("predicted_risk_15m"),
            "severity": node_dict.get("severity"),
            "early_warning": node_dict.get("early_warning"),
            "direction": node_dict.get("direction"),
            "time_to_critical_minutes": node_dict.get("time_to_critical_minutes"),
            "prediction": node_dict.get("prediction"),
            "updated_at": node_dict.get("updated_at"),
        })
    except Exception:
        pass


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


def _start_rest_fallback_poller() -> None:
    """
    Lightweight fallback if service-account credentials are not mounted yet.
    Polls public RTDB JSON endpoints safely; stops gracefully if RTDB denies public reads.
    """
    with _state_lock:
        _bridge_status["mode"] = "rest_polling_fallback"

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
            url = f"{FIREBASE_DATABASE_URL}{path}.json"
            try:
                resp = requests.get(url, timeout=4)
                if resp.status_code in (401, 403):
                    denied_paths.add(path)
                    with _state_lock:
                        _bridge_status["last_error"] = "Firebase RTDB requires service account credentials."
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
    if cred is None or firebase_admin is None or rtdb is None:
        print("[Firebase] Admin SDK/credentials unavailable; trying RTDB REST fallback...")
        _start_rest_fallback_poller()
        return

    try:
        try:
            firebase_admin.get_app()
        except ValueError:
            firebase_admin.initialize_app(cred, {"databaseURL": FIREBASE_DATABASE_URL})

        _admin_initialized = True
        ws_manager.set_firebase_ai_writer(_write_ai_state_to_firebase)

        with _state_lock:
            _bridge_status["connected"] = True
            _bridge_status["mode"] = "firebase_admin_realtime"
            _bridge_status["last_error"] = None

        print(f"[Firebase] Connected to RTDB: {FIREBASE_DATABASE_URL}")

        def _make_handler(root_path: str):
            def _handler(event):
                _dispatch_snapshot(event.data, root_path, event.path or "")
            return _handler

        for path in WATCH_PATHS:
            rtdb.reference(path).listen(_make_handler(path))
            print(f"[Firebase] Listening on {path}")

    except Exception as exc:
        with _state_lock:
            _bridge_status["connected"] = False
            _bridge_status["mode"] = "error"
            _bridge_status["last_error"] = str(exc)[:180]
        print(f"[Firebase] Listener failed: {exc}")


def start_firebase_bridge() -> None:
    """Start the Firebase RTDB bridge in a daemon background thread."""
    thread = threading.Thread(target=_start_listener, daemon=True)
    thread.start()
