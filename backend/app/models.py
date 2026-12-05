from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    DateTime,
    JSON
)

from .database import Base


# ============================================================
# SENSOR READINGS
# ============================================================

class SensorReading(Base):

    __tablename__ = "sensor_readings"

    id = Column(Integer, primary_key=True, index=True)
    node_id = Column(String, index=True)
    hazard = Column(String, index=True)
    timestamp = Column(DateTime)
    latitude = Column(Float)
    longitude = Column(Float)
    measurements = Column(JSON)
    battery = Column(Float)
    device_status = Column(String, default="online")


# ============================================================
# ALERTS
# ============================================================

class Alert(Base):

    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(Integer, nullable=True, index=True)
    node_id = Column(String, index=True)
    hazard = Column(String, index=True)
    level = Column(String, index=True)
    priority = Column(String)
    risk_score = Column(Float)
    confidence = Column(Float)
    trend = Column(String)
    message = Column(String)
    prediction = Column(String)
    sensor_readings = Column(JSON)
    latitude = Column(Float)
    longitude = Column(Float)
    created_at = Column(DateTime)
    status = Column(String, default="active")


# ============================================================
# ENVIRONMENTAL EVENTS
# ============================================================

class EnvironmentalEvent(Base):

    __tablename__ = "environmental_events"

    id = Column(Integer, primary_key=True, index=True)
    node_id = Column(String, index=True)
    hazard = Column(String, index=True)
    severity = Column(String, index=True)
    risk_score = Column(Float)
    peak_risk_score = Column(Float)
    confidence = Column(Float)
    trend = Column(String)
    latitude = Column(Float)
    longitude = Column(Float)
    start_time = Column(DateTime)
    last_updated = Column(DateTime)
    resolved_time = Column(DateTime, nullable=True)
    status = Column(String, default="active")
    prediction = Column(String)
    sensor_readings = Column(JSON)
    risk_history = Column(JSON)


# ============================================================
# LIVE NODE STATE (All 7 nodes — SAFE through CRITICAL)
# ============================================================

class NodeState(Base):

    __tablename__ = "node_states"

    id = Column(Integer, primary_key=True, index=True)
    node_id = Column(String, unique=True, index=True)
    alias_id = Column(String, index=True)
    hazard = Column(String, index=True)
    name = Column(String)
    latitude = Column(Float)
    longitude = Column(Float)
    battery = Column(Float, nullable=True)
    device_status = Column(String, default="online")
    data_source = Column(String, default="http_api")

    raw_measurements = Column(JSON)
    measurements = Column(JSON)
    sensor_breakdown = Column(JSON)
    early_warning_drivers = Column(JSON)
    recommended_actions = Column(JSON)

    risk_score = Column(Float, default=0.0)
    base_risk_score = Column(Float, default=0.0)
    predicted_risk = Column(Float, default=0.0)
    predicted_risk_15m = Column(Float, default=0.0)
    predicted_risk_30m = Column(Float, default=0.0)

    severity = Column(String, default="SAFE")
    confidence = Column(Float, default=0.0)
    trend = Column(String, default="STABLE")
    direction = Column(String, default="MONITORING")

    rate_per_minute = Column(Float, default=0.0)
    acceleration = Column(Float, default=0.0)
    anomaly_zscore = Column(Float, default=0.0)
    early_warning = Column(Integer, default=0)
    time_to_critical_minutes = Column(Float, nullable=True)
    signal_quality = Column(Float, default=100.0)

    prediction = Column(String)
    risk_history = Column(JSON)

    last_seen = Column(DateTime)
    updated_at = Column(DateTime)


# ============================================================
# CLOUD INTELLIGENCE REPORTS (SQLite + Firebase RTDB /reports)
# ============================================================

class ReportRecord(Base):

    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, index=True)
    report_key = Column(String, unique=True, index=True)
    title = Column(String)
    overall_threat_level = Column(String)
    total_events = Column(Integer, default=0)
    total_alerts = Column(Integer, default=0)
    online_nodes = Column(Integer, default=0)
    summary = Column(String)
    content_text = Column(String)
    snapshot = Column(JSON)
    created_at = Column(DateTime)
