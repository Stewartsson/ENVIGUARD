from datetime import datetime
import asyncio
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from .database import Base, engine, get_db
from .firebase_bridge import (
    fetch_reports_from_firebase,
    get_firebase_status,
    save_report_to_firebase,
    start_firebase_bridge,
)
from .ingestion import (
    get_all_canonical_nodes,
    ingest_sensor_payload,
    safe_iso,
    ws_manager,
)
from .llm_engine import (
    analyze_node_with_llm,
    chat_with_analyst,
    generate_network_briefing,
    get_llm_status,
)
from .models import Alert, EnvironmentalEvent, NodeState, ReportRecord, SensorReading
from .prediction_engine import predict_risk
from .signal_processor import normalize_node_id


# ============================================================
# APPLICATION
# ============================================================

app = FastAPI(
    title="ENVIGUARD AI API",
    version="3.0.0",
    description="Multi-Hazard Real-Time Environmental Intelligence, Early Prediction & LLM Network",
)


# ============================================================
# CORS
# ============================================================

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "https://enviguard-frontend.onrender.com",
    ],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|.*\.(onrender\.com|vercel\.app))(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ============================================================
# DATABASE & STARTUP
# ============================================================

Base.metadata.create_all(bind=engine)


@app.on_event("startup")
async def startup_event():
    ws_manager.set_loop(asyncio.get_running_loop())
    start_firebase_bridge()


# ============================================================
# SCHEMAS FOR AI ENDPOINTS
# ============================================================

class ChatTurn(BaseModel):
    role: str
    content: str


class AIChatRequest(BaseModel):
    message: str
    focus_node_id: Optional[str] = None
    history: List[ChatTurn] = Field(default_factory=list)


# ============================================================
# ROOT & HEALTH
# ============================================================

@app.get("/")
def root():
    return {
        "status": "online",
        "service": "ENVIGUARD AI Backend",
        "version": "3.0.0",
        "llm": get_llm_status(),
        "firebase": get_firebase_status(),
    }


@app.get("/api/cors-test")
def cors_test():
    return {"status": "ok", "cors": "enabled"}


@app.get("/api/health")
def health():
    return {
        "status": "healthy",
        "service": "ENVIGUARD AI Backend",
        "version": "3.0.0",
        "llm": get_llm_status(),
        "firebase": get_firebase_status(),
    }


# ============================================================
# LIVE 7-NODE TELEMETRY (Always reflects real-time state, SAFE -> CRITICAL)
# ============================================================

@app.get("/api/nodes")
def get_nodes(db: Session = Depends(get_db)):
    nodes = get_all_canonical_nodes(db)
    online_count = sum(1 for n in nodes if n.get("online"))
    early_warning_count = sum(1 for n in nodes if n.get("early_warning"))
    return {
        "count": len(nodes),
        "online_count": online_count,
        "early_warning_count": early_warning_count,
        "firebase": get_firebase_status(),
        "llm": get_llm_status(),
        "data": nodes,
    }


# ============================================================
# SENSOR DATA INGESTION & HISTORY
# ============================================================

@app.get("/api/sensor-data")
def get_sensor_data(db: Session = Depends(get_db)):
    readings = (
        db.query(SensorReading)
        .order_by(desc(SensorReading.timestamp))
        .limit(200)
        .all()
    )

    result = []
    for item in readings:
        measurements = item.measurements if isinstance(item.measurements, dict) else {}
        result.append({
            "id": item.id,
            "node_id": item.node_id,
            "hazard": item.hazard,
            "timestamp": safe_iso(item.timestamp),
            "latitude": item.latitude,
            "longitude": item.longitude,
            "battery": item.battery,
            "device_status": item.device_status,
            "measurements": measurements,
        })

    return {"count": len(result), "data": result}


@app.post("/api/sensor-data")
def receive_sensor_data(payload: Dict[str, Any], db: Session = Depends(get_db)):
    return ingest_sensor_payload(payload, db, source="http_api")


# ============================================================
# EVENTS & ALERTS
# ============================================================

@app.get("/api/events")
def get_events(db: Session = Depends(get_db)):
    events = (
        db.query(EnvironmentalEvent)
        .order_by(desc(EnvironmentalEvent.last_updated), desc(EnvironmentalEvent.start_time))
        .limit(200)
        .all()
    )

    result = []
    for event in events:
        result.append({
            "id": event.id,
            "node_id": event.node_id,
            "hazard": event.hazard,
            "severity": event.severity,
            "risk_score": event.risk_score,
            "peak_risk_score": event.peak_risk_score,
            "confidence": event.confidence,
            "trend": event.trend,
            "latitude": event.latitude,
            "longitude": event.longitude,
            "start_time": safe_iso(event.start_time),
            "last_updated": safe_iso(event.last_updated),
            "resolved_time": safe_iso(event.resolved_time),
            "status": event.status,
            "prediction": event.prediction,
            "sensor_readings": event.sensor_readings if isinstance(event.sensor_readings, dict) else {},
            "risk_history": event.risk_history if isinstance(event.risk_history, list) else [],
        })

    return {"count": len(result), "data": result}


@app.get("/api/alerts")
def get_alerts(db: Session = Depends(get_db)):
    alerts = (
        db.query(Alert)
        .order_by(desc(Alert.created_at))
        .limit(200)
        .all()
    )

    result = []
    for alert in alerts:
        result.append({
            "id": alert.id,
            "event_id": alert.event_id,
            "node_id": alert.node_id,
            "hazard": alert.hazard,
            "severity": alert.level,
            "level": alert.level,
            "priority": alert.priority,
            "risk_score": alert.risk_score,
            "confidence": alert.confidence,
            "trend": alert.trend,
            "message": alert.message,
            "prediction": alert.prediction,
            "sensor_readings": alert.sensor_readings if isinstance(alert.sensor_readings, dict) else {},
            "latitude": alert.latitude,
            "longitude": alert.longitude,
            "created_at": safe_iso(alert.created_at),
            "status": alert.status,
        })

    return {"count": len(result), "data": result}


# ============================================================
# PREDICTIONS (Event-based & Live Node-based)
# ============================================================

@app.get("/api/prediction/node/{node_id}")
def get_node_prediction(node_id: str, db: Session = Depends(get_db)):
    canon_id = normalize_node_id(node_id)
    node = db.query(NodeState).filter(NodeState.node_id == canon_id).first()
    if not node:
        raise HTTPException(status_code=404, detail=f"No telemetry recorded yet for {canon_id}")

    history = node.risk_history if isinstance(node.risk_history, list) else []
    pred = predict_risk(
        current_risk=float(node.risk_score or 0.0),
        risk_history=history,
        early_warning_drivers=node.early_warning_drivers if isinstance(node.early_warning_drivers, list) else [],
    )
    return {
        "node_id": node.node_id,
        "hazard": node.hazard,
        "current_severity": node.severity,
        **pred,
    }


@app.get("/api/prediction/{event_id}")
def get_prediction(event_id: int, db: Session = Depends(get_db)):
    event = db.query(EnvironmentalEvent).filter(EnvironmentalEvent.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    history = event.risk_history if isinstance(event.risk_history, list) else []
    pred = predict_risk(
        current_risk=float(event.risk_score or 0.0),
        risk_history=history,
    )

    return {
        "event_id": event.id,
        "node_id": event.node_id,
        "hazard": event.hazard,
        "current_severity": event.severity,
        "risk_score": event.risk_score,
        "confidence": pred["confidence"] if history else event.confidence,
        "trend": event.trend,
        "direction": pred["direction"],
        "early_warning": pred["early_warning"],
        "rate_per_minute": pred["rate_per_minute"],
        "time_to_critical_minutes": pred["time_to_critical_minutes"],
        "prediction": pred["prediction"] if history else event.prediction,
        "predicted_risk": pred["predicted_risk"],
        "predicted_risk_15m": pred["predicted_risk_15m"],
        "predicted_risk_30m": pred["predicted_risk_30m"],
    }


# ============================================================
# BUILT-IN LLM AI MODULES (Gemini 4 Hydrogen + Edge Reasoning)
# ============================================================

@app.get("/api/ai/status")
def ai_status():
    return {
        "llm": get_llm_status(),
        "firebase": get_firebase_status(),
    }


@app.post("/api/ai/analyze/{node_id}")
def ai_analyze_node(node_id: str, force: bool = False, db: Session = Depends(get_db)):
    canon_id = normalize_node_id(node_id)
    nodes = get_all_canonical_nodes(db)
    target = next((n for n in nodes if n["node_id"] == canon_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail=f"Unknown node: {node_id}")
    analysis = analyze_node_with_llm(target, nodes, force=force)
    return {
        "node": target,
        "analysis": analysis,
        "llm": get_llm_status(),
    }


@app.get("/api/ai/briefing")
def ai_network_briefing(force: bool = False, db: Session = Depends(get_db)):
    nodes = get_all_canonical_nodes(db)
    alerts = (
        db.query(Alert)
        .order_by(desc(Alert.created_at))
        .limit(20)
        .all()
    )
    alert_dicts = [
        {
            "id": a.id,
            "node_id": a.node_id,
            "hazard": a.hazard,
            "level": a.level,
            "risk_score": a.risk_score,
            "message": a.message,
            "created_at": safe_iso(a.created_at),
        }
        for a in alerts
    ]
    briefing = generate_network_briefing(nodes, alert_dicts, force=force)
    return {
        "briefing": briefing,
        "llm": get_llm_status(),
    }


@app.post("/api/ai/chat")
def ai_chat(body: AIChatRequest, db: Session = Depends(get_db)):
    if not body.message or not body.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    nodes = get_all_canonical_nodes(db)
    alerts = (
        db.query(Alert)
        .order_by(desc(Alert.created_at))
        .limit(20)
        .all()
    )
    alert_dicts = [
        {
            "node_id": a.node_id,
            "hazard": a.hazard,
            "level": a.level,
            "risk_score": a.risk_score,
            "message": a.message,
            "created_at": safe_iso(a.created_at),
        }
        for a in alerts
    ]
    history = [{"role": h.role, "content": h.content} for h in body.history]
    focus = normalize_node_id(body.focus_node_id) if body.focus_node_id else None
    result = chat_with_analyst(
        message=body.message.strip(),
        nodes=nodes,
        alerts=alert_dicts,
        history=history,
        focus_node_id=focus,
    )
    return {
        **result,
        "llm": get_llm_status(),
    }


# ============================================================
# PERSISTENT CLOUD REPORTS & DATABASE STORAGE STATUS
# ============================================================

@app.get("/api/storage/status")
def storage_status(db: Session = Depends(get_db)):
    return {
        "firebase": get_firebase_status(),
        "counts": {
            "nodes": db.query(NodeState).count(),
            "sensor_readings": db.query(SensorReading).count(),
            "events": db.query(EnvironmentalEvent).count(),
            "alerts": db.query(Alert).count(),
            "reports": db.query(ReportRecord).count(),
        },
    }


@app.get("/api/reports")
def list_reports(db: Session = Depends(get_db)):
    rows = (
        db.query(ReportRecord)
        .order_by(desc(ReportRecord.created_at))
        .limit(50)
        .all()
    )
    if not rows:
        fb_items = fetch_reports_from_firebase()
        return {"count": len(fb_items), "data": fb_items}

    data = [
        {
            "id": r.id,
            "report_key": r.report_key,
            "title": r.title,
            "overall_threat_level": r.overall_threat_level,
            "total_events": r.total_events,
            "total_alerts": r.total_alerts,
            "online_nodes": r.online_nodes,
            "summary": r.summary,
            "content_text": r.content_text,
            "snapshot": r.snapshot if isinstance(r.snapshot, dict) else {},
            "created_at": safe_iso(r.created_at),
        }
        for r in rows
    ]
    return {"count": len(data), "data": data}


@app.post("/api/reports")
def create_report(db: Session = Depends(get_db)):
    now = datetime.utcnow()
    nodes = get_all_canonical_nodes(db)
    events_count = db.query(EnvironmentalEvent).count()
    alerts_rows = db.query(Alert).order_by(desc(Alert.created_at)).limit(20).all()
    alerts_count = db.query(Alert).count()
    online_count = sum(1 for n in nodes if n.get("online"))

    alert_dicts = [
        {
            "node_id": a.node_id,
            "hazard": a.hazard,
            "level": a.level,
            "risk_score": a.risk_score,
            "message": a.message,
        }
        for a in alerts_rows
    ]
    briefing = generate_network_briefing(nodes, alert_dicts, force=False)
    threat_level = briefing.get("overall_threat_level", "SAFE")

    lines = [
        "ENVIGUARD AI — ENVIRONMENTAL INTELLIGENCE REPORT",
        f"Generated UTC: {now.isoformat()}Z",
        f"Threat Level : {threat_level}",
        f"Online Nodes : {online_count}/7",
        f"Total Events : {events_count}",
        f"Total Alerts : {alerts_count}",
        "",
        "EXECUTIVE AI SUMMARY",
        "--------------------",
        briefing.get("executive_summary", ""),
        "",
        "7-NODE TELEMETRY SNAPSHOT",
        "-------------------------",
    ]
    for n in nodes:
        lines.append(
            f"{n.get('name')} ({n.get('node_id')}) — "
            f"Risk: {float(n.get('risk_score') or 0):.1f}% | "
            f"Predicted: {float(n.get('predicted_risk') or 0):.1f}% | "
            f"Severity: {n.get('severity')} | Source: {n.get('data_source')}"
        )

    content_text = "\n".join(lines)
    report_key = f"report_{now.strftime('%Y%m%d_%H%M%S_%f')}"
    title = f"ENVIGUARD Snapshot — {threat_level} ({online_count}/7 Live)"
    snapshot = {
        "nodes": [
            {
                "node_id": n.get("node_id"),
                "hazard": n.get("hazard"),
                "risk_score": n.get("risk_score"),
                "predicted_risk": n.get("predicted_risk"),
                "severity": n.get("severity"),
                "measurements": n.get("measurements"),
            }
            for n in nodes
        ],
        "briefing": briefing,
    }

    record = ReportRecord(
        report_key=report_key,
        title=title,
        overall_threat_level=threat_level,
        total_events=events_count,
        total_alerts=alerts_count,
        online_nodes=online_count,
        summary=briefing.get("executive_summary", ""),
        content_text=content_text,
        snapshot=snapshot,
        created_at=now,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    out = {
        "id": record.id,
        "report_key": report_key,
        "title": title,
        "overall_threat_level": threat_level,
        "total_events": events_count,
        "total_alerts": alerts_count,
        "online_nodes": online_count,
        "summary": record.summary,
        "content_text": content_text,
        "snapshot": snapshot,
        "created_at": safe_iso(record.created_at),
    }
    save_report_to_firebase(out)
    return {"status": "saved", "report": out}


# ============================================================
# REAL-TIME WEBSOCKET STREAM
# ============================================================

@app.websocket("/ws/live")
async def websocket_live(websocket: WebSocket, db: Session = Depends(get_db)):
    await ws_manager.connect(websocket)
    try:
        nodes = get_all_canonical_nodes(db)
        await websocket.send_json({
            "type": "snapshot",
            "nodes": nodes,
            "llm": get_llm_status(),
            "firebase": get_firebase_status(),
        })
        while True:
            # Keep connection alive; ignore optional ping frames from clients
            try:
                await asyncio.wait_for(websocket.receive_text(), timeout=25.0)
            except asyncio.TimeoutError:
                await websocket.send_json({"type": "heartbeat"})
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception:
        ws_manager.disconnect(websocket)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
