import React, { useEffect, useMemo, useState } from "react";
import API from "./api";
import "./AnalystPage.css";
import {
  SEVEN_NODES,
  formatParameterUnit,
  getRiskColorClass,
  getSeverityFromRisk,
  normalizeHazard,
} from "./services/riskEngine";

const HAZARDS = Object.fromEntries(
  SEVEN_NODES.map((item) => [
    item.key,
    {
      name: item.name,
      node: item.node,
      icon: item.iconText,
      color: item.color,
      description: item.description,
      actions: [
        `Monitor ${item.name.toLowerCase()} hardware node (${item.node}) continuously`,
        "Track early-warning slope and predicted 5–30 min escalation",
        "Verify sensor diagnostics and local alert dissemination",
        "Notify local response team if risk breaches 60%",
      ],
    },
  ])
);

function formatName(value) {
  if (!value) return "Unknown";
  return String(value)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatSensorValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") {
    return Number.isInteger(value) ? value : Number(value).toFixed(2);
  }
  return String(value);
}

function getBadgeClass(risk, severity) {
  const cls = getRiskColorClass(risk);
  if (cls === "warning") return "medium";
  if (cls === "safe") return "low";
  if (severity === "CRITICAL") return "critical";
  if (severity === "HIGH") return "high";
  return cls;
}

export default function AnalystPage({
  nodes: sharedNodes,
  llmStatus: sharedLlmStatus,
  firebaseLive = false,
  wsConnected = false,
}) {
  const hasSharedNodes = Array.isArray(sharedNodes) && sharedNodes.length > 0;
  const [fallbackNodes, setFallbackNodes] = useState([]);
  const [selectedHazard, setSelectedHazard] = useState("forest_fire");
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(() => new Date());

  // LLM Reasoning state
  const [fetchedLlmStatus, setFetchedLlmStatus] = useState({
    llm_ready: false,
    provider: "ENVIGUARD Edge Reasoning",
    model: "enviguard-edge-reasoning",
  });
  const llmStatus = sharedLlmStatus || fetchedLlmStatus;
  const [nodeAnalysis, setNodeAnalysis] = useState(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);

  // 7-node Network Briefing state
  const [briefing, setBriefing] = useState(null);
  const [briefingLoading, setBriefingLoading] = useState(false);

  // Interactive LLM Copilot Chat state
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatMessages, setChatMessages] = useState([
    {
      role: "assistant",
      content:
        "ENVIGUARD AI Copilot is online and linked to all 7 live sensor nodes. Ask me about early disaster forecasts, sensor anomalies, cascading hazards, or response actions.",
    },
  ]);

  // Standalone fallback polling only if parent did not pass live nodes
  useEffect(() => {
    if (hasSharedNodes) {
      return undefined;
    }

    let cancelled = false;
    async function loadNodes() {
      try {
        const response = await fetch(`${API}/nodes`);
        if (!response.ok) throw new Error(`Backend returned ${response.status}`);
        const result = await response.json();
        if (!cancelled) {
          setError("");
          setFallbackNodes(Array.isArray(result.data) ? result.data : []);
          if (result.llm) setFetchedLlmStatus(result.llm);
          setLastUpdated(new Date());
        }
      } catch (err) {
        console.error("AI Analyst error:", err);
        if (!cancelled) setError("Unable to connect to ENVIGUARD backend.");
      }
    }

    loadNodes();
    const timer = setInterval(loadNodes, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hasSharedNodes]);

  const activeNodes = useMemo(() => {
    if (Array.isArray(sharedNodes) && sharedNodes.length > 0) return sharedNodes;
    return fallbackNodes;
  }, [sharedNodes, fallbackNodes]);

  const nodesByHazard = useMemo(() => {
    const map = {};
    for (const node of activeNodes) {
      const h = normalizeHazard(node.hazard);
      if (h) map[h] = node;
    }
    return map;
  }, [activeNodes]);

  const selectedNode = nodesByHazard[selectedHazard] || null;
  const hazardInfo = HAZARDS[selectedHazard] || {
    name: formatName(selectedHazard),
    node: selectedNode?.node_id || "NODE_01",
    icon: "⚠️",
    color: "#22d3ee",
    description: "Environmental risk analysis",
    actions: ["Continue monitoring"],
  };

  const targetNodeId = selectedNode?.node_id || hazardInfo.node;
  const risk = Number(selectedNode?.risk_score || 0);
  const predictedRisk = Number(selectedNode?.predicted_risk ?? risk);
  const predicted15m = Number(selectedNode?.predicted_risk_15m ?? predictedRisk);
  const predicted30m = Number(selectedNode?.predicted_risk_30m ?? predictedRisk);
  const ratePerMin = Number(selectedNode?.rate_per_minute || 0);
  const anomalyZ = Number(selectedNode?.anomaly_zscore || 0);
  const confidence = Number(selectedNode?.confidence || 0);
  const severity = selectedNode?.severity || getSeverityFromRisk(risk);
  const trend = selectedNode?.direction || selectedNode?.trend || "MONITORING";
  const prediction =
    selectedNode?.prediction || "Waiting for real-time telemetry from hardware node.";
  const earlyWarning = Boolean(selectedNode?.early_warning);
  const drivers = Array.isArray(selectedNode?.early_warning_drivers)
    ? selectedNode.early_warning_drivers
    : [];
  const ttcMinutes = selectedNode?.time_to_critical_minutes;
  const signalQuality = Number(selectedNode?.signal_quality || 0);
  const sensorReadings = selectedNode?.measurements || {};
  const sensorBreakdown = selectedNode?.sensor_breakdown || {};

  // Auto-load LLM node analysis when selected hazard/node changes
  const runNodeAnalysis = async (force = false) => {
    if (!targetNodeId) return;
    setAnalysisLoading(true);
    try {
      const resp = await fetch(
        `${API}/ai/analyze/${encodeURIComponent(targetNodeId)}?force=${force ? "true" : "false"}`,
        { method: "POST" }
      );
      if (resp.ok) {
        const data = await resp.json();
        if (data.analysis) setNodeAnalysis(data.analysis);
        if (data.llm) setFetchedLlmStatus(data.llm);
      }
    } catch (err) {
      console.error("LLM node analysis error:", err);
    } finally {
      setAnalysisLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    async function fetchInitialAnalysis() {
      if (!targetNodeId) return;
      try {
        const resp = await fetch(
          `${API}/ai/analyze/${encodeURIComponent(targetNodeId)}?force=false`,
          { method: "POST" }
        );
        if (!cancelled && resp.ok) {
          const data = await resp.json();
          if (data.analysis) setNodeAnalysis(data.analysis);
          if (data.llm) setFetchedLlmStatus(data.llm);
        }
      } catch (err) {
        console.error("LLM node analysis error:", err);
      }
    }
    fetchInitialAnalysis();
    return () => {
      cancelled = true;
    };
  }, [targetNodeId]);

  const runNetworkBriefing = async () => {
    setBriefingLoading(true);
    try {
      const resp = await fetch(`${API}/ai/briefing?force=true`);
      if (resp.ok) {
        const data = await resp.json();
        if (data.briefing) setBriefing(data.briefing);
        if (data.llm) setFetchedLlmStatus(data.llm);
      }
    } catch (err) {
      console.error("Network briefing error:", err);
    } finally {
      setBriefingLoading(false);
    }
  };

  const sendChatMessage = async (overrideText = null) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || chatLoading) return;

    const userMsg = { role: "user", content: text };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    if (!overrideText) setChatInput("");
    setChatLoading(true);

    try {
      const resp = await fetch(`${API}/ai/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          focus_node_id: targetNodeId,
          history: nextHistory.slice(-8),
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (data.llm) setFetchedLlmStatus(data.llm);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply || "No response returned.",
          engine: data.engine_mode,
        },
      ]);
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `Unable to reach ENVIGUARD LLM endpoint (${err.message}). Check backend connectivity.`,
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const recommendedActions =
    nodeAnalysis?.recommended_actions?.length > 0
      ? nodeAnalysis.recommended_actions
      : selectedNode?.recommended_actions?.length > 0
      ? selectedNode.recommended_actions
      : hazardInfo.actions;

  const badgeCls = getBadgeClass(risk, severity);

  return (
    <div className="analyst-page">
      {/* HEADER */}
      <section className="analyst-header">
        <div>
          <div className="eyebrow">
            ENVIGUARD • EARLY DISASTER PREDICTION & BUILT-IN LLM
          </div>
          <h1>AI Environmental Analyst</h1>
          <p>
            Real-time 7-node hardware telemetry fusion, sub-minute early
            warning slope forecasting, and built-in Gemini LLM decision support.
          </p>
        </div>

        <div className="analyst-status-group">
          <div className="analyst-status">
            <span className="status-dot"></span>
            {llmStatus?.llm_ready
              ? `LLM: ${String(llmStatus.model || "GEMINI").toUpperCase()}`
              : "EDGE REASONING + EARLY AI"}
          </div>
          <div className="analyst-stream-pill">
            {firebaseLive ? "FIREBASE LIVE" : "CLOUD SYNC"} •{" "}
            {wsConnected ? "WS REAL-TIME" : "POLL SYNC"}
          </div>
        </div>
      </section>

      {error && (
        <div className="analyst-error">
          <strong>Backend Connection Problem</strong>
          <span>{error}</span>
        </div>
      )}

      {/* 7-NODE SELECTOR */}
      <section className="hazard-selector">
        <div className="section-title-row">
          <div className="section-title">Select Hardware Node (7 Hazards)</div>
          <button
            className="briefing-btn"
            onClick={runNetworkBriefing}
            disabled={briefingLoading}
          >
            {briefingLoading
              ? "Synthesizing 7-Node Briefing..."
              : "Generate 7-Node LLM Briefing"}
          </button>
        </div>

        <div className="hazard-buttons">
          {SEVEN_NODES.map((cfg) => {
            const node = nodesByHazard[cfg.key];
            const nodeRisk = Number(node?.risk_score || 0);
            const nodePred = Number(node?.predicted_risk ?? nodeRisk);
            const isOnline = Boolean(node?.online);
            const isEarly = Boolean(node?.early_warning);

            return (
              <button
                key={cfg.key}
                className={`hazard-button ${
                  selectedHazard === cfg.key ? "selected" : ""
                }`}
                onClick={() => setSelectedHazard(cfg.key)}
                style={{ "--hazard-color": cfg.color }}
              >
                <div className="hazard-btn-top">
                  <span className="hazard-icon">{cfg.iconText}</span>
                  {isEarly && (
                    <span className="early-pill">EARLY</span>
                  )}
                </div>

                <span className="hazard-button-content">
                  <strong>{cfg.name}</strong>
                  <small>
                    {isOnline
                      ? `${nodeRisk.toFixed(0)}% → ${nodePred.toFixed(0)}%`
                      : "Waiting hardware"}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 7-NODE CROSS-HAZARD BRIEFING BANNER (WHEN REQUESTED) */}
      {briefing && (
        <section className="briefing-card">
          <div className="briefing-head">
            <div>
              <span className="eyebrow-small">
                MULTI-HAZARD COMMAND BRIEFING • {briefing.engine_mode}
              </span>
              <h3>
                Network Threat Level: {briefing.overall_threat_level}
              </h3>
            </div>
            <button
              className="briefing-close"
              onClick={() => setBriefing(null)}
            >
              Dismiss
            </button>
          </div>
          <p className="briefing-summary">{briefing.executive_summary}</p>
          <div className="briefing-cols">
            <div>
              <span className="eyebrow-small">CASCADING RISKS</span>
              <ul>
                {(briefing.cascading_risks || []).map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </div>
            <div>
              <span className="eyebrow-small">IMMEDIATE DIRECTIVES</span>
              <ul>
                {(briefing.immediate_directives || []).map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* MAIN ANALYSIS GRID */}
      <section className="analysis-grid">
        <div className="analysis-main">
          {/* NODE HEADER CARD */}
          <div
            className="threat-card"
            style={{ "--hazard-color": hazardInfo.color }}
          >
            <div className="threat-icon">{hazardInfo.icon}</div>

            <div className="threat-info">
              <span className="threat-label">
                {selectedNode?.online ? "LIVE TELEMETRY ACTIVE" : "STANDBY NODE"} •{" "}
                {String(selectedNode?.data_source || "waiting").toUpperCase()}
              </span>
              <h2>{hazardInfo.name}</h2>
              <p>{hazardInfo.description}</p>
              <div className="node-label">
                NODE • {targetNodeId} ({hazardInfo.alias || "EDGE"}) • SIGNAL{" "}
                {signalQuality.toFixed(0)}%
              </div>
            </div>

            <div className={`severity-badge ${badgeCls}`}>{severity}</div>
          </div>

          {/* EARLY DISASTER FORECAST STRIP */}
          <div className="forecast-strip">
            <div className="forecast-kpi">
              <span>CURRENT RISK</span>
              <strong className={`risk-number-sm ${badgeCls}`}>
                {risk.toFixed(1)}%
              </strong>
            </div>
            <div className="forecast-kpi">
              <span>PREDICTED (5–10M)</span>
              <strong className={`risk-number-sm ${getBadgeClass(predictedRisk, severity)}`}>
                {predictedRisk.toFixed(1)}%
              </strong>
            </div>
            <div className="forecast-kpi">
              <span>15M / 30M OUTLOOK</span>
              <strong>
                {predicted15m.toFixed(0)}% / {predicted30m.toFixed(0)}%
              </strong>
            </div>
            <div className="forecast-kpi">
              <span>SLOPE VELOCITY</span>
              <strong>
                {ratePerMin >= 0 ? `+${ratePerMin.toFixed(2)}` : ratePerMin.toFixed(2)}
                %/min
              </strong>
            </div>
            <div className="forecast-kpi">
              <span>TIME TO CRITICAL</span>
              <strong>
                {ttcMinutes != null ? `~${ttcMinutes} min` : "No breach"}
              </strong>
            </div>
            <div className="forecast-kpi">
              <span>ANOMALY Z-SCORE</span>
              <strong>{anomalyZ.toFixed(2)}σ</strong>
            </div>
          </div>

          {/* RISK PROGRESS BAR */}
          <div className="analysis-card">
            <div className="card-heading">
              <div>
                <span className="eyebrow-small">EARLY RISK ASSESSMENT</span>
                <h3>
                  {earlyWarning
                    ? "Early Warning Trajectory Active"
                    : "Current Environmental Risk"}
                </h3>
              </div>
              <div className={`risk-number ${badgeCls}`}>
                {risk.toFixed(1)}%
              </div>
            </div>

            <div className="risk-bar">
              <div
                className={`risk-fill ${badgeCls}`}
                style={{ width: `${Math.min(100, risk)}%` }}
              />
            </div>

            <div className="risk-scale">
              <span>SAFE (0–34)</span>
              <span>WARNING (35–59)</span>
              <span>HIGH (60–79)</span>
              <span>CRITICAL (80+)</span>
            </div>

            {drivers.length > 0 && (
              <div className="driver-chips">
                {drivers.map((drv, idx) => (
                  <span className="driver-chip" key={idx}>
                    ▲ {drv}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* LIVE SENSOR READINGS */}
          <div className="analysis-card">
            <div className="card-heading">
              <div>
                <span className="eyebrow-small">
                  CALIBRATED HARDWARE TELEMETRY
                </span>
                <h3>Live Sensor Measurements</h3>
              </div>
              <span className="live-indicator">
                <span></span>
                {selectedNode?.online ? "STREAMING" : "WAITING"}
              </span>
            </div>

            {Object.keys(sensorReadings).length > 0 ? (
              <div className="sensor-grid">
                {Object.entries(sensorReadings).map(([key, value]) => {
                  const unit = formatParameterUnit(key);
                  const sRisk = sensorBreakdown[key];
                  return (
                    <div className="sensor-card" key={key}>
                      <div className="sensor-card-top">
                        <span className="sensor-name">{formatName(key)}</span>
                        {sRisk !== undefined && (
                          <span className="sensor-contrib">
                            {Number(sRisk).toFixed(0)}%
                          </span>
                        )}
                      </div>
                      <strong className="sensor-value">
                        {formatSensorValue(value)}
                        {unit ? <small className="sensor-unit"> {unit}</small> : null}
                      </strong>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="no-data">
                No hardware sensor readings received for {targetNodeId} yet.
              </div>
            )}
          </div>

          {/* BUILT-IN LLM REASONING CARD */}
          <div
            className="prediction-card"
            style={{ "--hazard-color": hazardInfo.color }}
          >
            <div className="prediction-header">
              <div className="prediction-icon">🧠</div>
              <div>
                <span className="eyebrow-small">
                  BUILT-IN LLM INTELLIGENCE •{" "}
                  {String(nodeAnalysis?.engine_mode || llmStatus.model).toUpperCase()}
                </span>
                <h3>AI Disaster Reasoning & Early Forecast</h3>
              </div>
              <div className="prediction-actions">
                <button
                  className="llm-refresh-btn"
                  onClick={() => runNodeAnalysis(true)}
                  disabled={analysisLoading}
                >
                  {analysisLoading ? "Analyzing..." : "Run Deep LLM"}
                </button>
                <div className="confidence">
                  <span>CONFIDENCE</span>
                  <strong>{confidence.toFixed(0)}%</strong>
                </div>
              </div>
            </div>

            <div className="prediction-body">
              <div className="prediction-label">SITUATION & EARLY VERDICT</div>
              <p>
                {nodeAnalysis?.situation_summary || prediction}
              </p>

              {nodeAnalysis && (
                <div className="llm-details">
                  <div className="llm-detail-box">
                    <span>EARLY WARNING VERDICT</span>
                    <p>{nodeAnalysis.early_warning_verdict}</p>
                  </div>
                  <div className="llm-detail-box">
                    <span>PREDICTED PROGRESSION</span>
                    <p>{nodeAnalysis.predicted_progression}</p>
                  </div>
                  {Array.isArray(nodeAnalysis.root_cause_correlation) &&
                    nodeAnalysis.root_cause_correlation.length > 0 && (
                      <div className="llm-detail-box full">
                        <span>SENSOR ROOT-CAUSE CORRELATION</span>
                        <ul>
                          {nodeAnalysis.root_cause_correlation.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  {nodeAnalysis.hardware_diagnostics && (
                    <div className="llm-detail-box full">
                      <span>HARDWARE DIAGNOSTICS</span>
                      <p>{nodeAnalysis.hardware_diagnostics}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="prediction-footer">
              <div>
                <span>DIRECTION</span>
                <strong>{formatName(trend)}</strong>
              </div>
              <div>
                <span>URGENCY</span>
                <strong>
                  {formatName(nodeAnalysis?.urgency_level || severity)}
                </strong>
              </div>
              <div>
                <span>NODE</span>
                <strong>{targetNodeId}</strong>
              </div>
            </div>
          </div>

          {/* INTERACTIVE LLM COPILOT CHAT */}
          <div className="copilot-card">
            <div className="card-heading">
              <div>
                <span className="eyebrow-small">
                  INTERACTIVE LLM MODULE • GROUNDED IN 7 LIVE NODES
                </span>
                <h3>ENVIGUARD AI Disaster Copilot</h3>
              </div>
              <div className="copilot-chips">
                <button
                  onClick={() =>
                    sendChatMessage("Which of the 7 nodes has the highest risk or earliest warning right now?")
                  }
                >
                  Highest Risk?
                </button>
                <button
                  onClick={() =>
                    sendChatMessage(`Explain the live sensor readings and disaster risk for ${targetNodeId}.`)
                  }
                >
                  Analyze {targetNodeId}
                </button>
                <button
                  onClick={() =>
                    sendChatMessage("Are there any cross-hazard cascading risks across our 7 nodes?")
                  }
                >
                  Cascade Check
                </button>
              </div>
            </div>

            <div className="copilot-messages">
              {chatMessages.map((msg, idx) => (
                <div key={idx} className={`copilot-msg ${msg.role}`}>
                  <div className="copilot-role">
                    {msg.role === "user"
                      ? "OPERATOR"
                      : `ENVIGUARD AI${msg.engine ? ` • ${msg.engine}` : ""}`}
                  </div>
                  <div className="copilot-text">{msg.content}</div>
                </div>
              ))}
              {chatLoading && (
                <div className="copilot-msg assistant">
                  <div className="copilot-role">ENVIGUARD AI</div>
                  <div className="copilot-text">Analyzing live sensor telemetry...</div>
                </div>
              )}
            </div>

            <form
              className="copilot-form"
              onSubmit={(e) => {
                e.preventDefault();
                sendChatMessage();
              }}
            >
              <input
                type="text"
                placeholder={`Ask ENVIGUARD AI about ${targetNodeId} or any of the 7 hazards...`}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
              />
              <button type="submit" disabled={chatLoading || !chatInput.trim()}>
                {chatLoading ? "..." : "Ask AI"}
              </button>
            </form>
          </div>
        </div>

        {/* RIGHT SIDEBAR */}
        <aside className="analysis-side">
          <div className="side-card">
            <div className="side-card-title">
              <span>THREAT STATUS</span>
            </div>

            <div className={`big-status ${badgeCls}`}>
              {hazardInfo.icon}
              <strong>{severity}</strong>
            </div>

            <p>{prediction}</p>
          </div>

          <div className="side-card">
            <div className="side-card-title">
              <span>LLM RECOMMENDED ACTIONS</span>
            </div>

            <div className="action-list">
              {recommendedActions.map((action, index) => (
                <div className="action-item" key={index}>
                  <span className="action-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span>{action}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="side-card logic-card">
            <div className="side-card-title">
              <span>HYBRID EARLY-WARNING PIPELINE</span>
            </div>

            <div className="pipeline">
              <div className="pipeline-step active">
                <span>01</span>
                <strong>SENSE & CONDITION</strong>
                <small>Median de-glitch + EMA filter</small>
              </div>
              <div className="pipeline-line"></div>
              <div className="pipeline-step active">
                <span>02</span>
                <strong>HIGH-SENSITIVITY SCORE</strong>
                <small>Synergy + derivative dV/dt boost</small>
              </div>
              <div className="pipeline-line"></div>
              <div className="pipeline-step active">
                <span>03</span>
                <strong>EARLY FORECAST</strong>
                <small>Slope + Z-score + time-to-critical</small>
              </div>
              <div className="pipeline-line"></div>
              <div className="pipeline-step active">
                <span>04</span>
                <strong>LLM REASONING</strong>
                <small>{llmStatus.provider}</small>
              </div>
            </div>
          </div>

          <div className="last-update">
            <span className="update-dot"></span>
            <span>Last telemetry sync:</span>
            <strong>
              {lastUpdated ? lastUpdated.toLocaleTimeString() : "Connecting..."}
            </strong>
          </div>
        </aside>
      </section>

      <footer className="analyst-footer">
        <span>
          ENVIGUARD AI • 7-NODE HYBRID HARDWARE + LLM INTELLIGENCE
        </span>
        <span>
          Real-time WebSocket + Firebase RTDB Sync
        </span>
      </footer>
    </div>
  );
}
