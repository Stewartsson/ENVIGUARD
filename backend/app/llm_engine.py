"""
ENVIGUARD Built-in LLM Environmental Intelligence Engine
========================================================
Uses Google Gemini API (`google-genai` SDK with `gemini-4-hydrogen`)
for real-time multi-hazard reasoning, early disaster assessment,
cross-node cascade detection, and interactive operator chat.

Includes an automatic deterministic multi-factor fallback engine so all
AI Analyst and Copilot modules stay 100% functional even without an
external API key or during offline/edge outages.
"""

from datetime import datetime
import json
import os
import threading
import time
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

try:
    from google import genai
except Exception:  # pragma: no cover - optional runtime guard
    genai = None


PRIMARY_LLM_MODEL = os.environ.get("GEMINI_MODEL", "gemini-4-hydrogen")
FALLBACK_MODE_NAME = "enviguard-edge-reasoning"


class DisasterAssessment(BaseModel):
    situation_summary: str = Field(
        description="Concise 1-2 sentence synthesis of current hardware telemetry and hazard condition."
    )
    early_warning_verdict: str = Field(
        description="Assessment of early escalation signs, derivative spikes, or stability."
    )
    predicted_progression: str = Field(
        description="Short-term 5-30 minute outlook based on trajectory and sensor slopes."
    )
    root_cause_correlation: List[str] = Field(
        description="Sensor correlations explaining why risk is at its current level."
    )
    recommended_actions: List[str] = Field(
        description="3-4 concrete, prioritized actions for local authorities and community safety."
    )
    hardware_diagnostics: str = Field(
        description="Note on sensor completeness, signal quality, and hardware reliability."
    )
    urgency_level: str = Field(
        description="One of: NORMAL, WATCH, EARLY_WARNING, HIGH_ALERT, CRITICAL_EMERGENCY."
    )


class NetworkBriefing(BaseModel):
    overall_threat_level: str = Field(
        description="One of: SAFE, GUARDED, ELEVATED, HIGH, CRITICAL."
    )
    executive_summary: str = Field(
        description="2-3 sentence summary across all 7 disaster monitoring nodes."
    )
    cascading_risks: List[str] = Field(
        description="Cross-hazard linkages detected (e.g. heavy rain elevating both Flood and Landslide nodes)."
    )
    priority_nodes: List[str] = Field(
        description="Ordered list of node IDs requiring immediate attention."
    )
    immediate_directives: List[str] = Field(
        description="Top 3-4 network-wide operational directives."
    )


_cache_lock = threading.Lock()
_node_cache: Dict[str, Dict[str, Any]] = {}
_briefing_cache: Dict[str, Any] = {"ts": 0.0, "data": None}


def _get_api_key() -> Optional[str]:
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if key and key.strip():
        return key.strip()
    return None


def _get_client():
    if genai is None:
        return None
    key = _get_api_key()
    if not key:
        return None
    try:
        return genai.Client(api_key=key)
    except Exception:
        return None


def get_llm_status() -> Dict[str, Any]:
    key_present = bool(_get_api_key())
    sdk_ready = genai is not None
    live_ready = key_present and sdk_ready
    return {
        "llm_ready": live_ready,
        "provider": "Google Gemini API" if live_ready else "ENVIGUARD Edge Reasoning",
        "model": PRIMARY_LLM_MODEL if live_ready else FALLBACK_MODE_NAME,
        "fallback_available": True,
        "key_configured": key_present,
    }


def _format_node_snapshot(node: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "node_id": node.get("node_id"),
        "hazard": node.get("hazard"),
        "risk_score": node.get("risk_score", 0),
        "predicted_risk": node.get("predicted_risk", node.get("risk_score", 0)),
        "predicted_risk_15m": node.get("predicted_risk_15m"),
        "severity": node.get("severity", "SAFE"),
        "trend": node.get("trend", "STABLE"),
        "early_warning": bool(node.get("early_warning", False)),
        "rate_per_minute": node.get("rate_per_minute", 0),
        "time_to_critical_minutes": node.get("time_to_critical_minutes"),
        "anomaly_zscore": node.get("anomaly_zscore", 0),
        "signal_quality": node.get("signal_quality", 100),
        "data_source": node.get("data_source", "unknown"),
        "measurements": node.get("measurements", {}),
        "sensor_breakdown": node.get("sensor_breakdown", {}),
        "early_warning_drivers": node.get("early_warning_drivers", []),
        "last_seen": node.get("last_seen"),
    }


def _detect_cross_hazard_cascades(nodes: List[Dict[str, Any]]) -> List[str]:
    by_hazard = {str(n.get("hazard", "")).lower(): n for n in nodes}
    cascades: List[str] = []

    flood_r = float(by_hazard.get("flood", {}).get("risk_score") or 0)
    landslide_r = float(by_hazard.get("landslide", {}).get("risk_score") or 0)
    if flood_r >= 35 and landslide_r >= 35:
        cascades.append(
            f"Hydro-geological cascade: Flood ({flood_r:.0f}%) and Landslide ({landslide_r:.0f}%) "
            "are simultaneously elevated, indicating sustained rainfall saturation."
        )

    fire_r = float(by_hazard.get("forest_fire", {}).get("risk_score") or 0)
    heat_r = float(by_hazard.get("extreme_heat", {}).get("risk_score") or 0)
    air_r = float(by_hazard.get("air_pollution", {}).get("risk_score") or 0)
    if (fire_r >= 35 and heat_r >= 35) or (fire_r >= 40 and air_r >= 40):
        cascades.append(
            f"Thermal/Smoke cascade: Forest Fire ({fire_r:.0f}%), Extreme Heat ({heat_r:.0f}%), "
            f"and Air Pollution ({air_r:.0f}%) show coupled thermal-smoke escalation."
        )

    chem_r = float(by_hazard.get("chemical_leak", {}).get("risk_score") or 0)
    water_r = float(by_hazard.get("water_quality", {}).get("risk_score") or 0)
    if chem_r >= 40 and water_r >= 35:
        cascades.append(
            f"Contamination cascade: Chemical Leak ({chem_r:.0f}%) alongside Water Quality degradation "
            f"({water_r:.0f}%) suggests potential runoff or effluent impact."
        )

    return cascades


def _heuristic_node_analysis(node: Dict[str, Any], all_nodes: List[Dict[str, Any]]) -> Dict[str, Any]:
    hazard = str(node.get("hazard") or "unknown").replace("_", " ").title()
    node_id = node.get("node_id", "UNKNOWN")
    risk = float(node.get("risk_score") or 0)
    pred = float(node.get("predicted_risk") or risk)
    rate_min = float(node.get("rate_per_minute") or 0)
    ttc = node.get("time_to_critical_minutes")
    early = bool(node.get("early_warning", False))
    drivers = node.get("early_warning_drivers") or []
    breakdown = node.get("sensor_breakdown") or {}
    measurements = node.get("measurements") or {}
    sq = float(node.get("signal_quality") or 0)
    source = node.get("data_source") or "telemetry"

    top_sensors = sorted(breakdown.items(), key=lambda kv: kv[1], reverse=True)[:3]
    correlations = [
        f"{k.replace('_', ' ').title()} measured at {measurements.get(k, '--')} ({v:.0f}% individual hazard contribution)"
        for k, v in top_sensors
    ]
    if drivers:
        correlations.append(f"Rapid sensor velocity triggers: {', '.join(drivers)}")
    if not correlations:
        correlations.append(f"Telemetry received from {source}; waiting for full sensor channel coverage.")

    cascades = _detect_cross_hazard_cascades(all_nodes)
    correlations.extend(cascades[:1])

    if risk >= 80:
        urgency = "CRITICAL_EMERGENCY"
        summary = f"{node_id} ({hazard}) is in CRITICAL state at {risk:.1f}% risk based on live {source} sensor fusion."
    elif risk >= 60:
        urgency = "HIGH_ALERT"
        summary = f"{node_id} ({hazard}) shows HIGH hazard risk ({risk:.1f}%, projected {pred:.1f}%)."
    elif early or risk >= 35:
        urgency = "EARLY_WARNING" if (drivers or rate_min > 1.0) else "WATCH"
        summary = f"{node_id} ({hazard}) triggered early-warning monitoring at {risk:.1f}% current risk (projected {pred:.1f}%)."
    else:
        urgency = "NORMAL"
        summary = f"{node_id} ({hazard}) is operating normally at {risk:.1f}% risk with clean baseline readings."

    if rate_min >= 2.0:
        early_verdict = (
            f"Escalating at +{rate_min:.2f}%/min"
            + (f" — estimated {ttc:.1f} minutes until critical (80%) threshold." if ttc else ".")
        )
    elif drivers:
        early_verdict = f"Early sensor slope anomaly detected ({', '.join(drivers[:2])}) before critical thresholds."
    elif rate_min <= -1.5:
        early_verdict = f"De-escalating at {rate_min:.2f}%/min; hazard pressure is recovering."
    else:
        early_verdict = "No abnormal short-term acceleration detected across monitored channels."

    if pred >= 80:
        progression = f"Projected to reach {pred:.1f}% in the near term; immediate emergency preparedness advised."
    elif pred > risk + 3:
        progression = f"Upward trajectory toward {pred:.1f}% over the next 5–15 minutes if environmental forcing continues."
    else:
        progression = f"Expected to remain near {pred:.1f}% over the next 15–30 minutes."

    base_actions = list(node.get("recommended_actions") or [])
    if not base_actions:
        base_actions = [
            f"Verify live {hazard.lower()} hardware readings at {node_id}.",
            "Keep continuous real-time alert monitoring enabled.",
            "Notify local response coordinator if upward trend persists.",
        ]

    hw_diag = (
        f"Signal quality {sq:.0f}% via {source}; {len(measurements)} parameter(s) streaming."
        if measurements
        else "No live hardware measurements received for this node yet."
    )

    return {
        "situation_summary": summary,
        "early_warning_verdict": early_verdict,
        "predicted_progression": progression,
        "root_cause_correlation": correlations,
        "recommended_actions": base_actions[:4],
        "hardware_diagnostics": hw_diag,
        "urgency_level": urgency,
        "engine_mode": FALLBACK_MODE_NAME,
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "cached": False,
    }


def analyze_node_with_llm(
    node: Dict[str, Any],
    all_nodes: List[Dict[str, Any]],
    force: bool = False,
) -> Dict[str, Any]:
    node_id = str(node.get("node_id") or "NODE_01")
    risk = float(node.get("risk_score") or 0)
    severity = str(node.get("severity") or "SAFE")

    with _cache_lock:
        cached = _node_cache.get(node_id)
        if not force and cached:
            age = time.time() - cached["ts"]
            risk_diff = abs(risk - cached["risk"])
            if age < 60.0 and risk_diff < 6.0 and severity == cached["severity"]:
                out = dict(cached["data"])
                out["cached"] = True
                return out

    client = _get_client()
    if client is None:
        result = _heuristic_node_analysis(node, all_nodes)
        with _cache_lock:
            _node_cache[node_id] = {"ts": time.time(), "risk": risk, "severity": severity, "data": result}
        return result

    snapshot = _format_node_snapshot(node)
    peer_summary = [
        {
            "node_id": n.get("node_id"),
            "hazard": n.get("hazard"),
            "risk_score": n.get("risk_score"),
            "severity": n.get("severity"),
            "early_warning": n.get("early_warning"),
        }
        for n in all_nodes
    ]

    prompt = (
        "Analyze this live environmental monitoring node and produce an early-warning disaster intelligence report.\n\n"
        f"TARGET NODE LIVE TELEMETRY:\n{json.dumps(snapshot, indent=2)}\n\n"
        f"ALL 7 NETWORK NODES CONTEXT:\n{json.dumps(peer_summary, indent=2)}"
    )

    try:
        interaction = client.interactions.create(
            model=PRIMARY_LLM_MODEL,
            system_instruction=(
                "You are ENVIGUARD AI, an operational disaster early-warning intelligence analyst for India's "
                "7-node environmental sensor network (Flood, Forest Fire, Air Pollution, Extreme Heat, "
                "Landslide, Chemical Leak, Water Quality). Be concise, accurate, grounded ONLY in provided sensor "
                "numbers, prioritize early detection before disasters escalate, and check cross-node cascades."
            ),
            input=prompt,
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": DisasterAssessment.model_json_schema(),
            },
        )
        parsed = DisasterAssessment.model_validate_json(interaction.output_text)
        result = parsed.model_dump()
        result["engine_mode"] = PRIMARY_LLM_MODEL
        result["generated_at"] = datetime.utcnow().isoformat() + "Z"
        result["cached"] = False
    except Exception as exc:
        result = _heuristic_node_analysis(node, all_nodes)
        result["llm_fallback_reason"] = str(exc)[:160]

    with _cache_lock:
        _node_cache[node_id] = {"ts": time.time(), "risk": risk, "severity": severity, "data": result}
    return result


def generate_network_briefing(
    nodes: List[Dict[str, Any]],
    alerts: List[Dict[str, Any]],
    force: bool = False,
) -> Dict[str, Any]:
    with _cache_lock:
        if not force and _briefing_cache["data"] and (time.time() - _briefing_cache["ts"] < 45.0):
            cached = dict(_briefing_cache["data"])
            cached["cached"] = True
            return cached

    sorted_nodes = sorted(nodes, key=lambda n: float(n.get("risk_score") or 0), reverse=True)
    cascades = _detect_cross_hazard_cascades(nodes)
    max_risk = max([float(n.get("risk_score") or 0) for n in nodes], default=0.0)
    early_nodes = [n.get("node_id") for n in sorted_nodes if n.get("early_warning")]

    def _fallback() -> Dict[str, Any]:
        if max_risk >= 80:
            overall = "CRITICAL"
        elif max_risk >= 60:
            overall = "HIGH"
        elif max_risk >= 35 or early_nodes:
            overall = "ELEVATED"
        elif any(n.get("online") for n in nodes):
            overall = "SAFE"
        else:
            overall = "GUARDED"

        active_count = sum(1 for n in nodes if n.get("online"))
        priority = [str(n.get("node_id")) for n in sorted_nodes[:3] if float(n.get("risk_score") or 0) > 0]
        if not priority:
            priority = [str(n.get("node_id")) for n in sorted_nodes[:2]]

        top = sorted_nodes[0] if sorted_nodes else {}
        summary = (
            f"{active_count}/7 nodes actively streaming telemetry. "
            f"Peak risk is {float(top.get('risk_score') or 0):.1f}% on {top.get('node_id', 'N/A')} "
            f"({str(top.get('hazard', '')).replace('_', ' ')}). "
            + (f"{len(early_nodes)} node(s) have active early-warning flags." if early_nodes else "No active early-warning escalations.")
        )
        directives = [
            f"Prioritize continuous monitoring on {', '.join(priority)}." if priority else "Verify node connectivity.",
            "Keep Firebase RTDB and WebSocket hardware stream active for sub-5s anomaly detection.",
            "Pre-stage local community advisories for any node exceeding 60% predicted risk.",
        ]
        if cascades:
            directives.insert(0, "Monitor correlated multi-hazard cascade zones closely.")

        return {
            "overall_threat_level": overall,
            "executive_summary": summary,
            "cascading_risks": cascades or ["No cross-hazard cascading patterns detected currently."],
            "priority_nodes": priority,
            "immediate_directives": directives,
            "engine_mode": FALLBACK_MODE_NAME,
            "generated_at": datetime.utcnow().isoformat() + "Z",
            "cached": False,
        }

    client = _get_client()
    if client is None:
        result = _fallback()
        with _cache_lock:
            _briefing_cache["ts"] = time.time()
            _briefing_cache["data"] = result
        return result

    snapshots = [_format_node_snapshot(n) for n in sorted_nodes]
    recent_alerts = [
        {
            "node_id": a.get("node_id"),
            "hazard": a.get("hazard"),
            "level": a.get("level"),
            "risk_score": a.get("risk_score"),
            "message": a.get("message"),
        }
        for a in alerts[:10]
    ]

    try:
        interaction = client.interactions.create(
            model=PRIMARY_LLM_MODEL,
            system_instruction=(
                "You are the ENVIGUARD Central Command AI Coordinator summarizing a 7-node multi-hazard "
                "environmental telemetry network (Flood, Forest Fire, Air Pollution, Extreme Heat, Landslide, "
                "Chemical Leak, Water Quality). Highlight early-warning trajectories and cascading hazards concisely."
            ),
            input=(
                f"LIVE 7-NODE TELEMETRY:\n{json.dumps(snapshots, indent=2)}\n\n"
                f"RECENT ALERTS:\n{json.dumps(recent_alerts, indent=2)}"
            ),
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": NetworkBriefing.model_json_schema(),
            },
        )
        parsed = NetworkBriefing.model_validate_json(interaction.output_text)
        result = parsed.model_dump()
        result["engine_mode"] = PRIMARY_LLM_MODEL
        result["generated_at"] = datetime.utcnow().isoformat() + "Z"
        result["cached"] = False
    except Exception as exc:
        result = _fallback()
        result["llm_fallback_reason"] = str(exc)[:160]

    with _cache_lock:
        _briefing_cache["ts"] = time.time()
        _briefing_cache["data"] = result
    return result


def chat_with_analyst(
    message: str,
    nodes: List[Dict[str, Any]],
    alerts: List[Dict[str, Any]],
    history: Optional[List[Dict[str, str]]] = None,
    focus_node_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Interactive LLM Copilot grounded in real-time hardware sensor readings,
    risk trajectories, and alerts across all 7 nodes.
    """
    client = _get_client()
    snapshots = [_format_node_snapshot(n) for n in nodes]

    if client is not None:
        try:
            conv_lines = []
            for turn in (history or [])[-8:]:
                role = str(turn.get("role", "user")).upper()
                text = str(turn.get("content", "")).strip()
                if text:
                    conv_lines.append(f"{role}: {text}")
            conv_block = "\n".join(conv_lines)
            focus_note = f"\nCurrently focused node in UI: {focus_node_id}\n" if focus_node_id else ""

            prompt = (
                f"{focus_note}"
                + (f"CONVERSATION HISTORY:\n{conv_block}\n\n" if conv_block else "")
                + f"OPERATOR QUESTION:\n{message}"
            )

            interaction = client.interactions.create(
                model=PRIMARY_LLM_MODEL,
                system_instruction=(
                    "You are ENVIGUARD AI Copilot, embedded inside an environmental disaster monitoring command center. "
                    "Answer using ONLY the live sensor values, risk percentages, predictions, and alerts provided below. "
                    "Be crisp, practical, and explicit about early-warning signs and sensor units.\n\n"
                    f"LIVE 7-NODE TELEMETRY:\n{json.dumps(snapshots, indent=2)}\n\n"
                    f"RECENT ALERTS ({len(alerts)}):\n{json.dumps(alerts[:8], indent=2, default=str)}"
                ),
                input=prompt,
            )
            return {
                "reply": interaction.output_text.strip(),
                "engine_mode": PRIMARY_LLM_MODEL,
                "timestamp": datetime.utcnow().isoformat() + "Z",
            }
        except Exception as exc:
            fallback_reason = str(exc)[:140]
    else:
        fallback_reason = "GEMINI_API_KEY not configured; using built-in ENVIGUARD edge reasoning."

    # Deterministic live-data grounded QA fallback
    q = (message or "").lower()
    sorted_nodes = sorted(nodes, key=lambda n: float(n.get("risk_score") or 0), reverse=True)
    matched = None
    for n in nodes:
        nid = str(n.get("node_id") or "").lower()
        haz = str(n.get("hazard") or "").lower()
        if nid in q or haz.replace("_", " ") in q or haz in q:
            matched = n
            break
    if matched is None and focus_node_id:
        matched = next((n for n in nodes if n.get("node_id") == focus_node_id), None)

    if matched and any(k in q for k in ("sensor", "reading", "why", "detail", "status", "action", "predict", "tell", "check")):
        m = matched.get("measurements") or {}
        m_str = ", ".join(f"{k}={v}" for k, v in m.items()) if m else "no readings yet"
        actions = matched.get("recommended_actions") or []
        ttc = matched.get("time_to_critical_minutes")
        ttc_str = f" Estimated time to critical (80%): ~{ttc:.1f} min." if ttc else ""
        reply = (
            f"**{matched.get('node_id')} ({str(matched.get('hazard', '')).replace('_', ' ').title()})**\n"
            f"- Current Risk: **{float(matched.get('risk_score') or 0):.1f}%** ({matched.get('severity')}) | "
            f"Predicted: **{float(matched.get('predicted_risk') or 0):.1f}%** | Trend: **{matched.get('trend')}**\n"
            f"- Live Sensors: {m_str}.{ttc_str}\n"
            f"- Forecast: {matched.get('prediction')}\n"
            + (f"- Priority Action: {actions[0]}" if actions else "")
        )
    else:
        top = sorted_nodes[0] if sorted_nodes else None
        early_list = [n for n in sorted_nodes if n.get("early_warning")]
        cascades = _detect_cross_hazard_cascades(nodes)
        lines = []
        if top:
            lines.append(
                f"Highest current threat is **{top.get('node_id')} ({str(top.get('hazard', '')).replace('_', ' ').title()})** "
                f"at **{float(top.get('risk_score') or 0):.1f}%** (predicted **{float(top.get('predicted_risk') or 0):.1f}%**, {top.get('severity')})."
            )
        if early_list:
            names = ", ".join(f"{n.get('node_id')} ({float(n.get('risk_score') or 0):.0f}%)" for n in early_list[:4])
            lines.append(f"Early-warning nodes: {names}.")
        else:
            lines.append("All reporting nodes are currently below early-warning escalation thresholds.")
        if cascades:
            lines.append(cascades[0])
        online_n = sum(1 for n in nodes if n.get("online"))
        lines.append(f"Network status: {online_n}/7 nodes actively reporting, {len(alerts)} alert(s) logged.")
        reply = "\n".join(lines)

    return {
        "reply": reply,
        "engine_mode": FALLBACK_MODE_NAME,
        "note": fallback_reason,
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }
