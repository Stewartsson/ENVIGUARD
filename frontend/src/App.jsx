import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Brain,
  CheckCircle2,
  ChevronRight,
  Droplets,
  Factory,
  FileText,
  Flame,
  Gauge,
  Globe2,
  Map,
  Mountain,
  RefreshCw,
  Shield,
  Thermometer,
  Waves,
  Wind,
  Zap,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import LiveMap from "./LiveMap";
import EventsPageLive from "./EventsPage";
import AnalystPageLive from "./AnalystPage";
import API from "./api";
import { useEnviguardRealtime } from "./services/realtimeClient";
import {
  SEVEN_NODES,
  formatParameterUnit,
  getRiskColorClass,
  getSeverityFromRisk,
} from "./services/riskEngine";
import "./App.css";

const ICON_BY_HAZARD = {
  flood: Droplets,
  forest_fire: Flame,
  air_pollution: Wind,
  extreme_heat: Thermometer,
  landslide: Mountain,
  chemical_leak: Factory,
  water_quality: Waves,
};

const HAZARDS = SEVEN_NODES.map((item) => ({
  ...item,
  icon: ICON_BY_HAZARD[item.key] || Activity,
}));

const formatName = (value) => {
  if (!value) return "--";
  return String(value)
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
};

const formatValue = (value) => {
  if (value === null || value === undefined || value === "") return "--";
  if (typeof value === "number") {
    return Number.isInteger(value) ? value : value.toFixed(1);
  }
  return value;
};

function App() {
  const [page, setPage] = useState("command");
  const [selectedHazard, setSelectedHazard] = useState(null);

  const {
    nodes,
    nodesById,
    events,
    alerts,
    sensorData,
    backendOnline,
    wsConnected,
    firebaseLive,
    llmStatus,
    loading,
    refreshAll,
  } = useEnviguardRealtime();

  const latestEvents = useMemo(() => {
    const result = {};
    for (const event of events) {
      const node = event.node_id;
      if (!node) continue;
      if (!result[node] || (event.last_updated || "") > (result[node].last_updated || "")) {
        result[node] = event;
      }
    }
    return result;
  }, [events]);

  const latestSensorByNode = useMemo(() => {
    const result = {};
    for (const reading of sensorData) {
      const node = reading?.node_id;
      if (!node) continue;
      const previous = result[node] || {};
      result[node] = {
        ...previous,
        ...reading,
        measurements: {
          ...(previous.measurements || {}),
          ...(reading.measurements || {}),
        },
      };
    }
    return result;
  }, [sensorData]);

  const openHazard = (hazard) => {
    setSelectedHazard(hazard);
    setPage("hazard");
  };

  const navigate = (target) => {
    setSelectedHazard(null);
    setPage(target);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand" onClick={() => navigate("command")}>
          <div className="brand-mark">
            <Shield size={23} />
          </div>

          <div>
            <div className="brand-name">
              ENVIGUARD <span>AI</span>
            </div>
            <div className="brand-subtitle">
              7-NODE HYBRID HARDWARE + LLM NETWORK
            </div>
          </div>
        </div>

        <nav className="nav">
          <button
            className={page === "command" ? "active" : ""}
            onClick={() => navigate("command")}
          >
            COMMAND
          </button>
          <button
            className={page === "map" ? "active" : ""}
            onClick={() => navigate("map")}
          >
            LIVE MAP
          </button>
          <button
            className={page === "nodes" ? "active" : ""}
            onClick={() => navigate("nodes")}
          >
            NODE NETWORK
          </button>
          <button
            className={page === "events" ? "active" : ""}
            onClick={() => navigate("events")}
          >
            EVENTS
          </button>
          <button
            className={page === "analyst" ? "active" : ""}
            onClick={() => navigate("analyst")}
          >
            AI ANALYST
          </button>
          <button
            className={page === "analytics" ? "active" : ""}
            onClick={() => navigate("analytics")}
          >
            ANALYTICS
          </button>
          <button
            className={page === "alerts" ? "active" : ""}
            onClick={() => navigate("alerts")}
          >
            ALERTS
          </button>
          <button
            className={page === "reports" ? "active" : ""}
            onClick={() => navigate("reports")}
          >
            REPORTS
          </button>
        </nav>

        <div
          className={`system-status ${
            backendOnline || firebaseLive ? "online" : "offline"
          }`}
        >
          <span className="status-dot"></span>
          {wsConnected
            ? "LIVE WS + AI"
            : firebaseLive
            ? "FIREBASE LIVE"
            : backendOnline
            ? "SYSTEM ONLINE"
            : "API OFFLINE"}
        </div>
      </header>

      <main>
        {page === "command" && (
          <CommandPage
            hazards={HAZARDS}
            nodesById={nodesById}
            latestEvents={latestEvents}
            events={events}
            alerts={alerts}
            backendOnline={backendOnline}
            wsConnected={wsConnected}
            firebaseLive={firebaseLive}
            llmStatus={llmStatus}
            loading={loading}
            onRefresh={refreshAll}
            onOpenHazard={openHazard}
            onNavigate={navigate}
          />
        )}

        {page === "hazard" && selectedHazard && (
          <HazardPage
            hazard={selectedHazard}
            nodeState={nodesById[selectedHazard.node]}
            event={latestEvents[selectedHazard.node]}
            sensorReading={latestSensorByNode[selectedHazard.node]}
            events={events}
            onBack={() => navigate("command")}
            onRefresh={refreshAll}
            onNavigate={navigate}
          />
        )}

        {page === "map" && (
          <LiveMap
            nodes={nodes}
            backendOnline={backendOnline}
            wsConnected={wsConnected}
            firebaseLive={firebaseLive}
          />
        )}

        {page === "nodes" && (
          <NodeNetworkPage
            hazards={HAZARDS}
            nodesById={nodesById}
            latestEvents={latestEvents}
            backendOnline={backendOnline}
            firebaseLive={firebaseLive}
            onOpenHazard={openHazard}
          />
        )}

        {page === "events" && <EventsPageLive />}

        {page === "analyst" && (
          <AnalystPageLive
            nodes={nodes}
            llmStatus={llmStatus}
            firebaseLive={firebaseLive}
            wsConnected={wsConnected}
          />
        )}

        {page === "analytics" && (
          <AnalyticsPage
            hazards={HAZARDS}
            nodesById={nodesById}
            latestEvents={latestEvents}
            events={events}
          />
        )}

        {page === "alerts" && (
          <AlertsPage alerts={alerts} onOpenHazard={openHazard} />
        )}

        {page === "reports" && (
          <ReportsPage
            nodesById={nodesById}
            events={events}
            alerts={alerts}
            hazards={HAZARDS}
          />
        )}
      </main>

      <footer>
        <span>ENVIGUARD AI</span>
        <span>•</span>
        <span>MULTI-HAZARD HARDWARE + LLM ENVIRONMENTAL NETWORK</span>
        <span>•</span>
        <span>
          {llmStatus?.llm_ready
            ? `GEMINI LLM (${llmStatus.model})`
            : "EDGE AI REASONING"}
        </span>
      </footer>
    </div>
  );
}

/* =========================================================
   COMMAND PAGE
========================================================= */

function CommandPage({
  hazards,
  nodesById,
  latestEvents,
  events,
  alerts,
  backendOnline,
  wsConnected,
  firebaseLive,
  llmStatus,
  loading,
  onRefresh,
  onOpenHazard,
  onNavigate,
}) {
  const onlineNodeCount = hazards.filter((h) => nodesById[h.node]?.online).length;
  const earlyWarningCount = hazards.filter(
    (h) => nodesById[h.node]?.early_warning
  ).length;
  const criticalCount = hazards.filter(
    (h) => Number(nodesById[h.node]?.risk_score || latestEvents[h.node]?.risk_score || 0) >= 80
  ).length;
  const highRiskCount = hazards.filter(
    (h) => Number(nodesById[h.node]?.risk_score || latestEvents[h.node]?.risk_score || 0) >= 60
  ).length;

  return (
    <div className="page">
      <section className="hero">
        <div className="hero-content">
          <div className="eyebrow">
            <span></span>
            REAL-TIME HARDWARE + BUILT-IN LLM EARLY WARNING
          </div>

          <h1>
            FROM SENSOR
            <br />
            SIGNALS TO
            <br />
            <strong>EARLY ACTION.</strong>
          </h1>

          <p>
            ENVIGUARD streams live telemetry from 7 physical disaster nodes via
            Firebase RTDB and FastAPI WebSockets, running high-sensitivity
            slope forecasting and Gemini LLM reasoning to predict threats early.
          </p>

          <div className="hero-actions">
            <button
              className="primary-btn"
              onClick={() => onNavigate("map")}
            >
              <Map size={17} />
              OPEN LIVE MAP
            </button>

            <button
              className="secondary-btn"
              onClick={() => onNavigate("analyst")}
            >
              <Brain size={17} />
              AI ANALYST & LLM
            </button>
          </div>
        </div>

        <div className="hero-visual">
          <div className="orbit orbit-one"></div>
          <div className="orbit orbit-two"></div>

          <div className="planet">
            <Globe2 size={150} strokeWidth={0.6} />
          </div>

          {hazards.map((hazard, index) => {
            const nodeState = nodesById[hazard.node];
            const event = latestEvents[hazard.node];
            const liveRisk = Number(nodeState?.risk_score ?? event?.risk_score ?? 0);
            const hasLive = Boolean(nodeState?.online || event);

            return (
              <div
                key={hazard.key}
                className={`sensor-pulse pulse-${index + 1}`}
                style={{ "--hazard-color": hazard.color }}
              >
                <span></span>
                <label>
                  {hazard.name.toUpperCase()}
                  <small>
                    {hasLive
                      ? `${liveRisk.toFixed(0)}% RISK${
                          nodeState?.early_warning ? " • EARLY" : ""
                        }`
                      : "WAITING"}
                  </small>
                </label>
              </div>
            );
          })}

          <div className="hero-grid"></div>
        </div>
      </section>

      <section className="stats-strip">
        <Stat
          icon={<Activity />}
          label="LIVE HARDWARE NODES"
          value={`${onlineNodeCount}/7`}
        />
        <Stat
          icon={<AlertTriangle />}
          label="CRITICAL NODES"
          value={criticalCount}
          danger
        />
        <Stat
          icon={<Gauge />}
          label="EARLY WARNINGS"
          value={earlyWarningCount}
        />
        <Stat
          icon={<Shield />}
          label="HIGH RISK / EVENTS"
          value={`${highRiskCount} / ${events.length}`}
        />
      </section>

      <section className="section">
        <SectionHeading
          eyebrow="HAZARD NETWORK"
          title="Seven Environmental Threats."
          subtitle="Continuous high-sensitivity monitoring across all 7 physical sensor nodes."
          right={
            <button className="refresh-btn" onClick={onRefresh}>
              <RefreshCw size={16} className={loading ? "spin" : ""} />
              REFRESH
            </button>
          }
        />

        <div className="hazard-grid">
          {hazards.map((hazard) => {
            const nodeState = nodesById[hazard.node];
            const event = latestEvents[hazard.node];
            const hasData = Boolean(
              nodeState?.online ||
                Object.keys(nodeState?.measurements || {}).length > 0 ||
                event
            );
            const risk = Number(nodeState?.risk_score ?? event?.risk_score ?? 0);
            const predRisk = Number(nodeState?.predicted_risk ?? risk);
            const severity = hasData
              ? nodeState?.severity || event?.severity || getSeverityFromRisk(risk)
              : "WAITING";
            const Icon = hazard.icon;

            return (
              <button
                className="hazard-card"
                key={hazard.key}
                onClick={() => onOpenHazard(hazard)}
                style={{ "--hazard-color": hazard.color }}
              >
                <div className="card-top">
                  <div className="hazard-icon">
                    <Icon size={25} />
                  </div>

                  <span className="card-arrow">
                    <ChevronRight size={18} />
                  </span>
                </div>

                <div className="hazard-name">{hazard.name}</div>

                <div className="hazard-node">
                  {hazard.node} • {hazard.alias}
                  {nodeState?.online ? " • LIVE" : ""}
                </div>

                <p>{hazard.description}</p>

                <div className="risk-row">
                  <div>
                    <small>
                      {hasData
                        ? `PREDICTED: ${predRisk.toFixed(1)}%`
                        : "RISK"}
                    </small>
                    <strong>{hasData ? `${risk.toFixed(1)}%` : "--"}</strong>
                  </div>

                  <span className={`severity-dot ${getRiskColorClass(risk)}`}>
                    {nodeState?.early_warning && severity === "SAFE"
                      ? "EARLY WATCH"
                      : severity}
                  </span>
                </div>

                <div className="risk-line">
                  <span style={{ width: `${Math.min(risk, 100)}%` }}></span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="two-column">
        <div className="panel">
          <SectionHeading
            eyebrow="THREAT ANALYSIS"
            title="Live & Predicted Risk Overview"
            subtitle="Real-time risk vs near-term predicted escalation across all 7 nodes."
          />

          <div className="risk-list">
            {hazards.map((hazard) => {
              const nodeState = nodesById[hazard.node];
              const event = latestEvents[hazard.node];
              const hasData = Boolean(nodeState?.online || event);
              const risk = Number(nodeState?.risk_score ?? event?.risk_score ?? 0);
              const pred = Number(nodeState?.predicted_risk ?? risk);

              return (
                <div className="risk-item" key={hazard.key}>
                  <div className="risk-label">
                    <span>{hazard.name}</span>
                    <strong>
                      {hasData
                        ? `${risk.toFixed(1)}% → ${pred.toFixed(1)}%`
                        : "--"}
                    </strong>
                  </div>

                  <div className="risk-track">
                    <span
                      style={{
                        width: `${Math.min(risk, 100)}%`,
                        background: hazard.color,
                      }}
                    ></span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="panel">
          <SectionHeading
            eyebrow="LIVE WARNINGS"
            title="Active Alerts"
            subtitle="Latest early-warning and critical alerts."
            right={
              <button
                className="text-btn"
                onClick={() => onNavigate("alerts")}
              >
                VIEW ALL
              </button>
            }
          />

          {alerts.length === 0 ? (
            <EmptyState icon={<CheckCircle2 />} text="No active alerts." />
          ) : (
            <div className="alert-preview">
              {alerts.slice(0, 5).map((alert, index) => (
                <div className="alert-row" key={alert.id || index}>
                  <AlertTriangle size={18} />
                  <div>
                    <strong>{formatName(alert.hazard)}</strong>
                    <span>
                      {alert.message || "Environmental alert detected"}
                    </span>
                  </div>
                  <ChevronRight size={16} />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="system-banner">
        <div>
          <span className="live-dot"></span>
          {wsConnected
            ? "REAL-TIME WEBSOCKET + FIREBASE HYBRID ACTIVE"
            : backendOnline
            ? "SYSTEM ONLINE"
            : "BACKEND OFFLINE"}
        </div>

        <p>
          {backendOnline
            ? `Streaming 7-node hardware telemetry (${onlineNodeCount}/7 active). LLM Engine: ${llmStatus.provider}. Firebase: ${
                firebaseLive ? "Connected" : "Server Bridge"
              }.`
            : "Backend unavailable. Start the FastAPI server."}
        </p>
      </div>
    </div>
  );
}

/* =========================================================
   7-NODE EDGE AI NETWORK
========================================================= */

function NodeNetworkPage({
  hazards,
  nodesById,
  latestEvents,
  backendOnline,
  firebaseLive,
  onOpenHazard,
}) {
  const onlineNodes = hazards.filter(
    (hazard) => Boolean(nodesById[hazard.node]?.online || latestEvents[hazard.node])
  ).length;

  const highRiskNodes = hazards.filter((hazard) => {
    const risk = Number(
      nodesById[hazard.node]?.risk_score ?? latestEvents[hazard.node]?.risk_score ?? 0
    );
    return risk >= 60;
  }).length;

  const earlyNodes = hazards.filter((h) => nodesById[h.node]?.early_warning).length;

  return (
    <div className="page">
      <PageTitle
        eyebrow="DISTRIBUTED HARDWARE + EDGE INTELLIGENCE"
        title="7-NODE ENVIGUARD NETWORK"
        subtitle="Real-time status, signal quality, Firebase telemetry source, and early disaster prediction for each hardware node."
      />

      <section
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: "14px",
          marginBottom: "28px",
        }}
      >
        <div className="panel" style={{ padding: "18px" }}>
          <div className="mini-eyebrow">TOTAL NODES</div>
          <strong style={{ fontSize: "30px" }}>07</strong>
          <p style={{ margin: "6px 0 0" }}>Physical disaster nodes</p>
        </div>

        <div className="panel" style={{ padding: "18px" }}>
          <div className="mini-eyebrow">LIVE STREAMING</div>
          <strong style={{ fontSize: "30px" }}>{onlineNodes}/7</strong>
          <p style={{ margin: "6px 0 0" }}>
            {firebaseLive ? "Firebase RTDB + API live" : "Telemetry reporting"}
          </p>
        </div>

        <div className="panel" style={{ padding: "18px" }}>
          <div className="mini-eyebrow">EARLY / HIGH RISK</div>
          <strong style={{ fontSize: "30px" }}>
            {earlyNodes} / {highRiskNodes}
          </strong>
          <p style={{ margin: "6px 0 0" }}>Early warnings / High risk</p>
        </div>

        <div className="panel" style={{ padding: "18px" }}>
          <div className="mini-eyebrow">HYBRID SYNC</div>
          <strong style={{ fontSize: "18px" }}>
            {backendOnline ? "CONNECTED" : "LOCAL READY"}
          </strong>
          <p style={{ margin: "6px 0 0" }}>Sensitivity conditioning active</p>
        </div>
      </section>

      <section className="section">
        <SectionHeading
          eyebrow="NODE-BY-NODE TELEMETRY"
          title="Live Hardware Monitoring Units"
          subtitle="Click any node to inspect raw & smoothed sensor channels, slope prediction, and LLM analysis."
        />

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: "16px",
          }}
        >
          {hazards.map((hazard, index) => {
            const nodeState = nodesById[hazard.node];
            const event = latestEvents[hazard.node];
            const active = Boolean(
              nodeState?.online ||
                Object.keys(nodeState?.measurements || {}).length > 0 ||
                event
            );
            const risk = Number(nodeState?.risk_score ?? event?.risk_score ?? 0);
            const predRisk = Number(nodeState?.predicted_risk ?? risk);
            const severity = nodeState?.severity || getSeverityFromRisk(risk);
            const signalQ = Number(nodeState?.signal_quality || 0);
            const sourceLabel = String(
              nodeState?.data_source || (active ? "api" : "waiting")
            ).toUpperCase();
            const Icon = hazard.icon;

            return (
              <button
                key={hazard.node}
                onClick={() => onOpenHazard(hazard)}
                style={{
                  textAlign: "left",
                  border: `1px solid ${hazard.color}55`,
                  borderRadius: "14px",
                  padding: "20px",
                  background: "rgba(7,17,30,0.88)",
                  color: "inherit",
                  cursor: "pointer",
                  minHeight: "245px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "14px",
                  }}
                >
                  <div
                    style={{
                      width: "46px",
                      height: "46px",
                      borderRadius: "12px",
                      display: "grid",
                      placeItems: "center",
                      background: `${hazard.color}18`,
                      color: hazard.color,
                    }}
                  >
                    <Icon size={23} />
                  </div>

                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      letterSpacing: "0.08em",
                      padding: "6px 9px",
                      borderRadius: "999px",
                      background: active ? "#12351f" : "#252b33",
                      color: active ? "#6ee7a0" : "#aeb9c7",
                    }}
                  >
                    {active ? `● ${sourceLabel}` : "○ WAITING"}
                  </span>
                </div>

                <div style={{ fontSize: "19px", fontWeight: 800 }}>
                  {hazard.name}
                </div>

                <div
                  style={{
                    marginTop: "3px",
                    fontSize: "12px",
                    letterSpacing: "0.1em",
                    opacity: 0.7,
                  }}
                >
                  NODE {String(index + 1).padStart(2, "0")} • {hazard.node} ({hazard.alias})
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 1fr",
                    gap: "10px",
                    marginTop: "16px",
                  }}
                >
                  <div>
                    <small>RISK</small>
                    <div style={{ fontSize: "20px", fontWeight: 800 }}>
                      {active ? `${risk.toFixed(1)}%` : "--"}
                    </div>
                  </div>

                  <div>
                    <small>PREDICTED</small>
                    <div style={{ fontSize: "20px", fontWeight: 800, color: "#38bdf8" }}>
                      {active ? `${predRisk.toFixed(1)}%` : "--"}
                    </div>
                  </div>

                  <div>
                    <small>STATUS</small>
                    <div style={{ fontSize: "14px", fontWeight: 800 }}>
                      {active
                        ? nodeState?.early_warning && severity === "SAFE"
                          ? "EARLY"
                          : severity
                        : "WAITING"}
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: "14px" }}>
                  <div
                    style={{
                      height: "5px",
                      background: "#172536",
                      borderRadius: "999px",
                      overflow: "hidden",
                    }}
                  >
                    <span
                      style={{
                        display: "block",
                        height: "100%",
                        width: `${Math.min(risk, 100)}%`,
                        background: hazard.color,
                      }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginTop: "13px",
                    fontSize: "11px",
                    opacity: 0.75,
                  }}
                >
                  <span>
                    SIGNAL: {active ? `${signalQ.toFixed(0)}%` : "STANDBY"}
                  </span>
                  <span>INVESTIGATE →</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* =========================================================
   HAZARD INVESTIGATION PAGE (Live Hardware + Prediction + LLM)
========================================================= */

function HazardPage({
  hazard,
  nodeState,
  event,
  sensorReading,
  events,
  onBack,
  onRefresh,
  onNavigate,
}) {
  const [prediction, setPrediction] = useState(null);
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [llmDetail, setLlmDetail] = useState(null);
  const [llmLoading, setLlmLoading] = useState(false);

  const Icon = hazard.icon;
  const risk = Number(nodeState?.risk_score ?? event?.risk_score ?? 0);

  const rawSensorData =
    nodeState?.measurements && Object.keys(nodeState.measurements).length > 0
      ? nodeState.measurements
      : sensorReading?.measurements || event?.sensor_readings || {};

  const sensorData = {
    ...rawSensorData,
    turbidity: rawSensorData.turbidity ?? rawSensorData.turbidity_raw ?? null,
    ph: rawSensorData.ph ?? rawSensorData.ph_value ?? null,
  };

  useEffect(() => {
    let cancelled = false;
    async function loadPredictionAndLlm() {
      setPredictionLoading(true);
      try {
        const url = event?.id
          ? `${API}/prediction/${event.id}`
          : `${API}/prediction/node/${hazard.node}`;
        const response = await axios.get(url);
        if (!cancelled && response.data) {
          setPrediction(response.data);
        }
      } catch {
        // NodeState already provides live predicted_risk if no prediction endpoint row exists yet
      } finally {
        if (!cancelled) setPredictionLoading(false);
      }

      setLlmLoading(true);
      try {
        const aiRes = await axios.post(`${API}/ai/analyze/${hazard.node}`);
        if (!cancelled && aiRes.data?.analysis) {
          setLlmDetail(aiRes.data.analysis);
        }
      } catch {
        // Optional
      } finally {
        if (!cancelled) setLlmLoading(false);
      }
    }

    loadPredictionAndLlm();
    return () => {
      cancelled = true;
    };
  }, [hazard.node, event?.id]);

  const predictedRiskVal =
    prediction?.predicted_risk ?? nodeState?.predicted_risk ?? risk;
  const confidenceVal =
    prediction?.confidence ?? nodeState?.confidence ?? event?.confidence ?? 0;
  const trendVal =
    prediction?.direction ||
    nodeState?.direction ||
    nodeState?.trend ||
    event?.trend ||
    "MONITORING";
  const predictionText =
    llmDetail?.situation_summary ||
    prediction?.prediction ||
    nodeState?.prediction ||
    event?.prediction ||
    "Monitoring current sensor trends for emerging disaster risk.";
  const ttcMin =
    prediction?.time_to_critical_minutes ?? nodeState?.time_to_critical_minutes;

  const history = useMemo(() => {
    const nodeHist = Array.isArray(nodeState?.risk_history)
      ? nodeState.risk_history
      : [];
    if (nodeHist.length > 0) {
      return nodeHist.slice(-15).map((item, idx) => ({
        name: idx + 1,
        risk: Number(item.risk_score || 0),
      }));
    }
    return events
      .filter((item) => item.node_id === hazard.node)
      .slice(-12)
      .map((item, index) => ({
        name: index + 1,
        risk: Number(item.risk_score || 0),
      }));
  }, [nodeState, events, hazard.node]);

  const extraParams = Object.keys(sensorData).filter(
    (k) => !hazard.parameters.includes(k)
  );
  const displayParams = [...hazard.parameters, ...extraParams.slice(0, 4)];

  return (
    <div className="page">
      <div className="detail-top">
        <button className="back-btn" onClick={onBack}>
          <ArrowLeft size={17} />
          BACK TO COMMAND
        </button>

        <button className="refresh-btn" onClick={onRefresh}>
          <RefreshCw size={16} />
          REFRESH
        </button>
      </div>

      <section className="hazard-header">
        <div
          className="large-hazard-icon"
          style={{ "--hazard-color": hazard.color }}
        >
          <Icon size={42} />
        </div>

        <div>
          <div className="eyebrow">
            <span></span>
            REAL-TIME HARDWARE TELEMETRY & EARLY FORECAST
          </div>

          <h1>{hazard.name}</h1>

          <p>
            Node: <strong>{hazard.node}</strong> ({hazard.alias}) {" • "}
            Source:{" "}
            <strong>
              {String(nodeState?.data_source || "waiting").toUpperCase()}
            </strong>{" "}
            {" • "} Signal Quality:{" "}
            <strong>{Number(nodeState?.signal_quality || 0).toFixed(0)}%</strong>
          </p>
        </div>
      </section>

      <section className="detail-stats">
        <DetailStat
          label="CURRENT RISK"
          value={`${risk.toFixed(1)}%`}
          color="orange"
        />

        <DetailStat
          label="PREDICTED RISK"
          value={`${Number(predictedRiskVal).toFixed(1)}%`}
          color="red"
        />

        <DetailStat
          label="CONFIDENCE"
          value={`${Number(confidenceVal).toFixed(0)}%`}
          color="green"
        />

        <DetailStat
          label={ttcMin != null ? "TIME TO CRITICAL" : "TREND"}
          value={ttcMin != null ? `~${ttcMin} min` : trendVal}
          color="cyan"
        />
      </section>

      <section className="detail-layout">
        <div className="panel map-panel">
          <SectionHeading
            eyebrow="GEOSPATIAL INTELLIGENCE"
            title="Sensor Location"
            subtitle={`${nodeState?.latitude ?? hazard.latitude}, ${
              nodeState?.longitude ?? hazard.longitude
            }`}
          />

          <EnvironmentalMap
            hazard={hazard}
            nodeState={nodeState}
            event={event}
          />
        </div>

        <div className="panel">
          <SectionHeading
            eyebrow="CONDITIONED HARDWARE TELEMETRY"
            title="Live Sensor Parameters"
            subtitle={`Smoothed calibrated readings from ${hazard.node}`}
          />

          <div className="parameter-grid">
            {displayParams.map((parameter) => (
              <ParameterCard
                key={parameter}
                name={parameter}
                value={sensorData[parameter]}
              />
            ))}
          </div>
        </div>
      </section>

      <section className="two-column">
        <div className="panel">
          <SectionHeading
            eyebrow="TEMPORAL ANALYSIS"
            title="Risk Trajectory"
            subtitle="Live risk score progression from sensor stream."
          />

          <div className="chart-container">
            {history.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history}>
                  <defs>
                    <linearGradient
                      id="riskGradient"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor={hazard.color}
                        stopOpacity={0.5}
                      />
                      <stop
                        offset="100%"
                        stopColor={hazard.color}
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>

                  <CartesianGrid stroke="#1d3045" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="#55718c" />
                  <YAxis domain={[0, 100]} stroke="#55718c" />
                  <Tooltip
                    contentStyle={{
                      background: "#07111e",
                      border: "1px solid #203750",
                      borderRadius: "8px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="risk"
                    stroke={hazard.color}
                    fill="url(#riskGradient)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                icon={<Activity />}
                text="Waiting for historical sensor data."
              />
            )}
          </div>
        </div>

        <div className="panel">
          <SectionHeading
            eyebrow="BUILT-IN LLM REASONING"
            title="AI Analyst"
            subtitle={
              llmDetail?.engine_mode
                ? `Engine: ${llmDetail.engine_mode}`
                : "Early-warning intelligence & LLM guidance."
            }
          />

          <div className="ai-box">
            <div className="ai-icon">
              <Brain size={25} />
            </div>

            {predictionLoading && llmLoading ? (
              <p>Analyzing live sensor telemetry...</p>
            ) : (
              <>
                <h3>{predictionText}</h3>

                <p>
                  {llmDetail?.early_warning_verdict ||
                    `Current trajectory: ${trendVal}. Rate: ${Number(
                      nodeState?.rate_per_minute || 0
                    ).toFixed(2)}%/min.`}
                </p>

                <div className="ai-metrics">
                  <div>
                    <span>PREDICTED (5–10M)</span>
                    <strong>{Number(predictedRiskVal).toFixed(1)}%</strong>
                  </div>

                  <div>
                    <span>CONFIDENCE</span>
                    <strong>{Number(confidenceVal).toFixed(0)}%</strong>
                  </div>
                </div>

                <button
                  className="primary-btn full"
                  onClick={() => onNavigate("analyst")}
                >
                  <Brain size={16} />
                  OPEN FULL AI ANALYST & COPILOT
                </button>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

/* =========================================================
   ANALYTICS
========================================================= */

function AnalyticsPage({ hazards, nodesById, latestEvents, events }) {
  const chartData = hazards.map((hazard) => ({
    hazard: hazard.name,
    risk: Number(
      nodesById[hazard.node]?.risk_score ?? latestEvents[hazard.node]?.risk_score ?? 0
    ),
    predicted: Number(
      nodesById[hazard.node]?.predicted_risk ??
        nodesById[hazard.node]?.risk_score ??
        latestEvents[hazard.node]?.risk_score ??
        0
    ),
  }));

  const eventFrequency = hazards.map((hazard) => ({
    hazard: hazard.name,
    events: events.filter((event) => event.node_id === hazard.node).length,
  }));

  return (
    <div className="page">
      <PageTitle
        eyebrow="ENVIRONMENTAL DATA ANALYTICS"
        title="THREAT ANALYTICS"
        subtitle="Cross-hazard current vs predicted risk comparison and event distribution."
      />

      <div className="two-column">
        <div className="panel chart-panel">
          <SectionHeading
            eyebrow="RISK & FORECAST DISTRIBUTION"
            title="Current vs Predicted Risk"
            subtitle="Live and near-term forecast risk for each of the 7 nodes."
          />

          <div className="chart-container large">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid stroke="#1d3045" strokeDasharray="3 3" />
                <XAxis
                  dataKey="hazard"
                  stroke="#55718c"
                  tick={{ fontSize: 10 }}
                />
                <YAxis domain={[0, 100]} stroke="#55718c" />
                <Tooltip
                  contentStyle={{
                    background: "#07111e",
                    border: "1px solid #203750",
                    borderRadius: "8px",
                  }}
                />
                <Bar dataKey="risk" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                <Bar dataKey="predicted" fill="#fb923c" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel chart-panel">
          <SectionHeading
            eyebrow="EVENT DISTRIBUTION"
            title="Event Frequency"
            subtitle="Detected threshold & early-warning events per node."
          />

          <div className="chart-container large">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={eventFrequency}>
                <CartesianGrid stroke="#1d3045" strokeDasharray="3 3" />
                <XAxis
                  dataKey="hazard"
                  stroke="#55718c"
                  tick={{ fontSize: 10 }}
                />
                <YAxis stroke="#55718c" />
                <Tooltip
                  contentStyle={{
                    background: "#07111e",
                    border: "1px solid #203750",
                    borderRadius: "8px",
                  }}
                />
                <Bar dataKey="events" fill="#a78bfa" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   ALERTS
========================================================= */

function AlertsPage({ alerts, onOpenHazard }) {
  return (
    <div className="page">
      <PageTitle
        eyebrow="THREAT NOTIFICATION CENTER"
        title="ENVIRONMENTAL ALERTS"
        subtitle="Early-warning, high-priority, and critical environmental alerts."
      />

      <div className="alert-list-page">
        {alerts.length === 0 ? (
          <div className="panel">
            <EmptyState
              icon={<CheckCircle2 />}
              text="No active environmental alerts."
            />
          </div>
        ) : (
          alerts.map((alert, index) => {
            const hazard = HAZARDS.find((item) => item.node === alert.node_id);

            return (
              <div className="big-alert" key={alert.id || index}>
                <div className="big-alert-icon">
                  <AlertTriangle />
                </div>

                <div className="big-alert-content">
                  <div className="alert-meta">
                    {alert.level || alert.severity || "ALERT"}
                    {" • "}
                    {alert.node_id || "UNKNOWN NODE"}
                  </div>

                  <h3>{formatName(alert.hazard)}</h3>

                  <p>
                    {alert.message || "Environmental threshold exceeded."}
                  </p>
                </div>

                {hazard && (
                  <button
                    className="secondary-btn"
                    onClick={() => onOpenHazard(hazard)}
                  >
                    INVESTIGATE
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/* =========================================================
   REPORTS
========================================================= */

function ReportsPage({ nodesById, events, alerts, hazards }) {
  const generateReport = () => {
    const lines = [
      "ENVIGUARD AI",
      "MULTI-HAZARD ENVIRONMENTAL INTELLIGENCE REPORT",
      "",
      `Generated: ${new Date().toLocaleString()}`,
      "",
      `Total Events: ${events.length}`,
      `Total Alerts: ${alerts.length}`,
      "",
      "7-NODE LIVE TELEMETRY & FORECAST SUMMARY",
      "----------------------------------------",
    ];

    hazards.forEach((hazard) => {
      const node = nodesById[hazard.node];
      const risk = Number(node?.risk_score || 0);
      const pred = Number(node?.predicted_risk ?? risk);
      lines.push(
        `${hazard.name} (${hazard.node} / ${hazard.alias}) - ${
          node?.online
            ? `${risk.toFixed(1)}% current | ${pred.toFixed(1)}% predicted | ${node.severity}`
            : "Waiting for telemetry"
        }`
      );
    });

    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "enviguard-environmental-report.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page">
      <PageTitle
        eyebrow="ENVIRONMENTAL INTELLIGENCE REPORTING"
        title="REPORT CENTER"
        subtitle="Generate a snapshot of current ENVIGUARD 7-node live telemetry, forecasts, and alerts."
      />

      <div className="report-grid">
        <div className="report-card">
          <FileText size={30} />
          <h3>Environmental Report</h3>
          <p>
            Download a text report containing live seven-hazard risk scores,
            predicted escalation, event counts, and alert summary.
          </p>
          <button className="primary-btn" onClick={generateReport}>
            <FileText size={16} />
            GENERATE REPORT
          </button>
        </div>

        <div className="report-card">
          <Activity size={30} />
          <h3>Network Statistics</h3>
          <div className="report-number">{events.length}</div>
          <span>TOTAL EVENTS DETECTED</span>
        </div>

        <div className="report-card">
          <Bell size={30} />
          <h3>Alert Statistics</h3>
          <div className="report-number">{alerts.length}</div>
          <span>TOTAL ALERTS GENERATED</span>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   COMPONENTS
========================================================= */

function Stat({ icon, label, value, danger }) {
  return (
    <div className={`stat ${danger ? "danger" : ""}`}>
      <div className="stat-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  );
}

function DetailStat({ label, value, color }) {
  return (
    <div className="detail-stat">
      <div className={`detail-stat-icon ${color}`}>
        {color === "orange" && <Zap size={20} />}
        {color === "red" && <Gauge size={20} />}
        {color === "green" && <Shield size={20} />}
        {color === "cyan" && <Activity size={20} />}
      </div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  );
}

function ParameterCard({ name, value }) {
  return (
    <div className="parameter-card">
      <span>{formatName(name)}</span>
      <strong>{formatValue(value)}</strong>
      <small>{formatParameterUnit(name)}</small>
    </div>
  );
}

function SectionHeading({ eyebrow, title, subtitle, right }) {
  return (
    <div className="section-heading">
      <div>
        <div className="mini-eyebrow">{eyebrow}</div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

function PageTitle({ eyebrow, title, subtitle }) {
  return (
    <div className="page-title">
      <div className="eyebrow">
        <span></span>
        {eyebrow}
      </div>
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  );
}

function EmptyState({ icon, text }) {
  return (
    <div className="empty-state">
      {icon}
      <span>{text}</span>
    </div>
  );
}

function EnvironmentalMap({ hazard, nodeState, event }) {
  const risk = Number(nodeState?.risk_score ?? event?.risk_score ?? 0);
  const lat = nodeState?.latitude ?? event?.latitude ?? hazard.latitude;
  const lng = nodeState?.longitude ?? event?.longitude ?? hazard.longitude;

  return (
    <div className="environment-map">
      <div className="map-grid"></div>
      <div className="map-road road-one"></div>
      <div className="map-road road-two"></div>
      <div className="map-road road-three"></div>

      <div
        className="location-marker"
        style={{ "--hazard-color": hazard.color }}
      >
        <span></span>
        <div className="location-label">
          <strong>{hazard.name}</strong>
          <small>{hazard.node}</small>
          <em>{risk.toFixed(1)}% RISK</em>
        </div>
      </div>

      <div className="map-coordinate">
        LAT {lat}
        <br />
        LNG {lng}
      </div>

      <div className="map-corner">
        LIVE SENSOR
        <br />
        NETWORK
      </div>
    </div>
  );
}

export default App;
