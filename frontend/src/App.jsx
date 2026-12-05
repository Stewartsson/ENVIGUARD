import { useEffect, useMemo, useState } from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import axios from "axios";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Brain,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Droplets,
  Factory,
  FileText,
  Flame,
  Gauge,
  LayoutDashboard,
  Map as MapIcon,
  Menu,
  Mountain,
  RefreshCw,
  Shield,
  Thermometer,
  Waves,
  Wind,
  X,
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
import {
  Circle as LeafletCircle,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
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
  normalizeNodeId,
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

const ROUTE_META = {
  "/": { kicker: "OPERATIONS", title: "Command Deck" },
  "/map": { kicker: "GEOSPATIAL HUD", title: "Tactical Live Map" },
  "/nodes": { kicker: "HARDWARE MATRIX", title: "7-Node Sensor Network" },
  "/events": { kicker: "INCIDENT STREAM", title: "Environmental Events" },
  "/analyst": { kicker: "LLM INTELLIGENCE", title: "AI Analyst & Copilot" },
  "/analytics": { kicker: "TELEMETRY TRENDS", title: "Threat Analytics" },
  "/alerts": { kicker: "DISPATCH CENTER", title: "Active Alerts" },
  "/reports": { kicker: "DOCUMENTATION", title: "Intelligence Reports" },
};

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

function getNodeStatusColor(risk, online) {
  if (!online) return "#526884";
  if (risk >= 80) return "#f43f5e";
  if (risk >= 60) return "#f59e0b";
  if (risk >= 35) return "#eab308";
  return "#10b981";
}

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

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

  const goTo = (path) => {
    setSidebarOpen(false);
    if (location.pathname !== path) {
      navigate(path);
    }
  };

  const openHazard = (hazardOrNodeId) => {
    const nodeId =
      typeof hazardOrNodeId === "string"
        ? normalizeNodeId(hazardOrNodeId)
        : hazardOrNodeId?.node || "RIVER_01";
    setSidebarOpen(false);
    navigate(`/hazard/${nodeId}`);
  };

  const goBackSafe = () => {
    // React Router sets location.key !== "default" whenever user navigated inside the app
    if (location.key !== "default") {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  const onlineNodeCount = HAZARDS.filter((h) => nodesById[h.node]?.online).length;
  const maxRisk = Math.max(
    ...HAZARDS.map((h) => Number(nodesById[h.node]?.risk_score || 0)),
    0
  );
  const earlyWarningCount = HAZARDS.filter((h) => nodesById[h.node]?.early_warning).length;

  const postureLabel =
    maxRisk >= 80
      ? "CRITICAL ALERT"
      : maxRisk >= 60
      ? "HIGH RISK"
      : earlyWarningCount > 0 || maxRisk >= 35
      ? "EARLY WATCH"
      : "POSTURE NOMINAL";
  const postureClass =
    maxRisk >= 80
      ? "critical"
      : maxRisk >= 60 || earlyWarningCount > 0 || maxRisk >= 35
      ? "elevated"
      : "";

  const isHazardRoute = location.pathname.startsWith("/hazard/");
  const pageMeta = isHazardRoute
    ? { kicker: "NODE INVESTIGATION", title: location.pathname.replace("/hazard/", "") }
    : ROUTE_META[location.pathname] || ROUTE_META["/"];

  const navGroups = [
    {
      label: "OPERATIONS",
      items: [
        { path: "/", label: "Command Deck", icon: LayoutDashboard },
        { path: "/map", label: "Tactical Map", icon: MapIcon },
        { path: "/nodes", label: "7-Node Matrix", icon: Cpu },
      ],
    },
    {
      label: "INTELLIGENCE",
      items: [
        { path: "/analyst", label: "AI Analyst & LLM", icon: Brain },
        { path: "/analytics", label: "Threat Analytics", icon: BarChart3 },
      ],
    },
    {
      label: "RESPONSE",
      items: [
        { path: "/events", label: "Event Log", icon: Activity },
        {
          path: "/alerts",
          label: "Alert Dispatch",
          icon: Bell,
          badge: alerts.length > 0 ? alerts.length : null,
        },
        { path: "/reports", label: "Reports", icon: FileText },
      ],
    },
  ];

  return (
    <div className="shell">
      <div
        className={`sidebar-backdrop ${sidebarOpen ? "open" : ""}`}
        onClick={() => setSidebarOpen(false)}
      />

      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="brand" onClick={() => goTo("/")}>
          <div className="brand-mark">
            <Shield size={21} />
          </div>
          <div>
            <div className="brand-name">
              ENVIGUARD <span>AI</span>
            </div>
            <div className="brand-subtitle">7-NODE MISSION OPS</div>
          </div>
        </div>

        <div className="sidebar-nav">
          {navGroups.map((group) => (
            <div key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              <div className="nav-items">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname === item.path;
                  return (
                    <button
                      key={item.path}
                      className={`nav-item ${active ? "active" : ""}`}
                      onClick={() => goTo(item.path)}
                    >
                      <Icon size={16} />
                      <span>{item.label}</span>
                      {item.badge != null && (
                        <span className="nav-badge">{item.badge}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="sidebar-nodes">
          <div className="nav-group-label">LIVE NODES ({onlineNodeCount}/7)</div>
          <div className="mini-node-list">
            {HAZARDS.map((h) => {
              const nodeState = nodesById[h.node];
              const r = Number(nodeState?.risk_score || 0);
              const isOn = Boolean(nodeState?.online);
              return (
                <button
                  key={h.node}
                  className="mini-node-btn"
                  onClick={() => openHazard(h)}
                >
                  <span
                    className="mini-node-dot"
                    style={{ background: getNodeStatusColor(r, isOn) }}
                  />
                  <span className="mini-node-name">{h.name}</span>
                  <span className="mini-node-risk">
                    {isOn ? `${r.toFixed(0)}%` : "--"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="sidebar-footer">
          <div className="pipeline-box">
            <div className="pipeline-row">
              <span>WebSocket</span>
              <strong className={wsConnected ? "" : "off"}>
                {wsConnected ? "LIVE" : "POLL"}
              </strong>
            </div>
            <div className="pipeline-row">
              <span>Firebase RTDB</span>
              <strong className={firebaseLive ? "" : "off"}>
                {firebaseLive ? "SYNCED" : "BRIDGE"}
              </strong>
            </div>
            <div className="pipeline-row">
              <span>AI Engine</span>
              <strong>{llmStatus?.llm_ready ? "GEMINI 4" : "EDGE AI"}</strong>
            </div>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle Navigation"
            >
              {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
            </button>

            {location.pathname !== "/" && (
              <button className="nav-back-btn" onClick={goBackSafe}>
                <ArrowLeft size={14} />
                Back
              </button>
            )}

            <div className="breadcrumb">
              <span className="breadcrumb-kicker">{pageMeta.kicker}</span>
              <span className="breadcrumb-title">{pageMeta.title}</span>
            </div>
          </div>

          <div className="topbar-right">
            <span className={`posture-pill ${postureClass}`}>{postureLabel}</span>

            <div
              className={`system-status ${
                backendOnline || firebaseLive ? "online" : "offline"
              }`}
            >
              <span className="status-dot"></span>
              {wsConnected
                ? "WS LIVE"
                : firebaseLive
                ? "FIREBASE"
                : backendOnline
                ? "ONLINE"
                : "OFFLINE"}
            </div>
          </div>
        </header>

        <main>
          <Routes>
            <Route
              path="/"
              element={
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
                  onNavigate={goTo}
                />
              }
            />

            <Route
              path="/map"
              element={
                <LiveMap
                  nodes={nodes}
                  backendOnline={backendOnline}
                  wsConnected={wsConnected}
                  firebaseLive={firebaseLive}
                  onInvestigate={openHazard}
                />
              }
            />

            <Route
              path="/nodes"
              element={
                <NodeNetworkPage
                  hazards={HAZARDS}
                  nodesById={nodesById}
                  latestEvents={latestEvents}
                  backendOnline={backendOnline}
                  firebaseLive={firebaseLive}
                  onOpenHazard={openHazard}
                />
              }
            />

            <Route
              path="/events"
              element={<EventsPageLive onInvestigate={openHazard} />}
            />

            <Route
              path="/analyst"
              element={
                <AnalystPageLive
                  nodes={nodes}
                  llmStatus={llmStatus}
                  firebaseLive={firebaseLive}
                  wsConnected={wsConnected}
                />
              }
            />

            <Route
              path="/analytics"
              element={
                <AnalyticsPage
                  hazards={HAZARDS}
                  nodesById={nodesById}
                  latestEvents={latestEvents}
                  events={events}
                />
              }
            />

            <Route
              path="/alerts"
              element={<AlertsPage alerts={alerts} onOpenHazard={openHazard} />}
            />

            <Route
              path="/reports"
              element={
                <ReportsPage
                  nodesById={nodesById}
                  events={events}
                  alerts={alerts}
                  hazards={HAZARDS}
                />
              }
            />

            <Route
              path="/hazard/:nodeId"
              element={
                <HazardRouteWrapper
                  nodesById={nodesById}
                  latestEvents={latestEvents}
                  latestSensorByNode={latestSensorByNode}
                  events={events}
                  onBack={goBackSafe}
                  onRefresh={refreshAll}
                  onNavigate={goTo}
                />
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>

        <footer>
          <span>ENVIGUARD AI</span>
          <span>•</span>
          <span>SIH 26178 • MULTI-HAZARD HARDWARE + LLM EARLY WARNING</span>
          <span>•</span>
          <span>
            {llmStatus?.llm_ready
              ? `GEMINI LLM (${llmStatus.model})`
              : "EDGE REASONING ACTIVE"}
          </span>
        </footer>
      </div>
    </div>
  );
}

function HazardRouteWrapper({
  nodesById,
  latestEvents,
  latestSensorByNode,
  events,
  onBack,
  onRefresh,
  onNavigate,
}) {
  const { nodeId } = useParams();
  const canonId = normalizeNodeId(nodeId);
  const hazard = HAZARDS.find((h) => h.node === canonId) || HAZARDS[0];

  return (
    <HazardPage
      hazard={hazard}
      nodeState={nodesById[hazard.node]}
      event={latestEvents[hazard.node]}
      sensorReading={latestSensorByNode[hazard.node]}
      events={events}
      onBack={onBack}
      onRefresh={onRefresh}
      onNavigate={onNavigate}
    />
  );
}

/* =========================================================
   COMMAND DECK (BENTO LAYOUT)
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
    (h) =>
      Number(
        nodesById[h.node]?.risk_score ?? latestEvents[h.node]?.risk_score ?? 0
      ) >= 80
  ).length;
  const highRiskCount = hazards.filter(
    (h) =>
      Number(
        nodesById[h.node]?.risk_score ?? latestEvents[h.node]?.risk_score ?? 0
      ) >= 60
  ).length;

  return (
    <div className="page">
      <section className="command-banner-grid">
        <div className="command-hero-card">
          <div>
            <div className="eyebrow">
              <span></span>
              MISSION CONTROL • 7 DISASTER SENSOR NODES
            </div>

            <h1>
              Real-Time Hardware Telemetry &{" "}
              <strong>Early LLM Prediction.</strong>
            </h1>

            <p>
              Streaming calibrated sensor values across Flood, Forest Fire, Air
              Pollution, Extreme Heat, Landslide, Chemical Leak, and Water
              Quality nodes via Firebase RTDB and WebSockets.
            </p>
          </div>

          <div className="hero-actions">
            <button
              className="primary-btn"
              onClick={() => onNavigate("/map")}
            >
              <MapIcon size={16} />
              Open Tactical Map
            </button>

            <button
              className="secondary-btn"
              onClick={() => onNavigate("/analyst")}
            >
              <Brain size={16} />
              AI Analyst & LLM Copilot
            </button>

            <button className="refresh-btn" onClick={onRefresh}>
              <RefreshCw size={15} className={loading ? "spin" : ""} />
              Sync All
            </button>
          </div>
        </div>

        <div className="radar-hud-card">
          <div className="radar-hud-head">
            <strong>7-Node Live Matrix</strong>
            <span>{onlineNodeCount}/7 ACTIVE</span>
          </div>

          <div className="radar-ring-grid">
            {hazards.map((hazard) => {
              const nodeState = nodesById[hazard.node];
              const event = latestEvents[hazard.node];
              const liveRisk = Number(nodeState?.risk_score ?? event?.risk_score ?? 0);
              const isLive = Boolean(nodeState?.online || event);
              return (
                <button
                  key={hazard.node}
                  className="radar-node-chip"
                  style={{ "--hazard-color": hazard.color }}
                  onClick={() => onOpenHazard(hazard)}
                >
                  <div className="radar-chip-left">
                    <span className="radar-chip-dot" />
                    <span>{hazard.name}</span>
                  </div>
                  <strong>{isLive ? `${liveRisk.toFixed(0)}%` : "--"}</strong>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="stats-strip">
        <Stat
          icon={<Activity />}
          label="LIVE HARDWARE NODES"
          value={`${onlineNodeCount}/7`}
        />
        <Stat
          icon={<Gauge />}
          label="EARLY WARNINGS"
          value={earlyWarningCount}
        />
        <Stat
          icon={<AlertTriangle />}
          label="HIGH / CRITICAL"
          value={`${highRiskCount} / ${criticalCount}`}
          danger
        />
        <Stat
          icon={<Shield />}
          label="EVENTS / ALERTS"
          value={`${events.length} / ${alerts.length}`}
        />
      </section>

      <section className="section">
        <SectionHeading
          eyebrow="SENSOR TELEMETRY DECK"
          title="Seven Environmental Monitoring Nodes"
          subtitle="Live hardware measurements, current vs predicted risk, and early-warning status."
        />

        <div className="hazard-grid">
          {hazards.map((hazard) => {
            const nodeState = nodesById[hazard.node];
            const event = latestEvents[hazard.node];
            const measurements =
              nodeState?.measurements && Object.keys(nodeState.measurements).length > 0
                ? nodeState.measurements
                : event?.sensor_readings || {};
            const hasData = Boolean(
              nodeState?.online || Object.keys(measurements).length > 0 || event
            );
            const risk = Number(nodeState?.risk_score ?? event?.risk_score ?? 0);
            const predRisk = Number(nodeState?.predicted_risk ?? risk);
            const severity = hasData
              ? nodeState?.severity || event?.severity || getSeverityFromRisk(risk)
              : "WAITING";
            const Icon = hazard.icon;
            const topReadings = Object.entries(measurements).slice(0, 3);

            return (
              <button
                className="hazard-card"
                key={hazard.key}
                onClick={() => onOpenHazard(hazard)}
                style={{ "--hazard-color": hazard.color }}
              >
                <div className="card-top">
                  <div className="hazard-icon">
                    <Icon size={22} />
                  </div>

                  <span className={`card-live-tag ${hasData ? "on" : ""}`}>
                    {hasData
                      ? String(nodeState?.data_source || "LIVE").toUpperCase()
                      : "WAITING"}
                  </span>
                </div>

                <div className="hazard-name">{hazard.name}</div>

                <div className="hazard-node">
                  {hazard.node} • {hazard.alias}
                </div>

                <p>{hazard.description}</p>

                {topReadings.length > 0 && (
                  <div className="card-telemetry-pills">
                    {topReadings.map(([k, v]) => (
                      <span className="telemetry-pill" key={k}>
                        {formatName(k)}: {formatValue(v)}
                        {formatParameterUnit(k)}
                      </span>
                    ))}
                  </div>
                )}

                <div className="risk-row">
                  <div>
                    <small>
                      {hasData ? `PREDICTED: ${predRisk.toFixed(1)}%` : "RISK"}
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
            eyebrow="FORECAST SNAPSHOT"
            title="Current vs Predicted Risk"
            subtitle="Live score and short-term projected escalation across all 7 nodes."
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
                      {hasData ? `${risk.toFixed(1)}% → ${pred.toFixed(1)}%` : "--"}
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
            title="Alert Dispatch"
            subtitle="Recent high-priority and early-warning alerts."
            right={
              <button className="text-btn" onClick={() => onNavigate("/alerts")}>
                VIEW ALL →
              </button>
            }
          />

          {alerts.length === 0 ? (
            <EmptyState icon={<CheckCircle2 />} text="No active alerts." />
          ) : (
            <div className="alert-preview">
              {alerts.slice(0, 5).map((alert, index) => (
                <div
                  className="alert-row"
                  key={alert.id || index}
                  onClick={() => alert.node_id && onOpenHazard(alert.node_id)}
                  style={{ cursor: alert.node_id ? "pointer" : "default" }}
                >
                  <AlertTriangle size={17} />
                  <div>
                    <strong>{formatName(alert.hazard)}</strong>
                    <span>
                      {alert.message || "Environmental alert detected"}
                    </span>
                  </div>
                  <ChevronRight size={15} />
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
            ? `Streaming ${onlineNodeCount}/7 active nodes. LLM: ${llmStatus.provider}. Firebase: ${
                firebaseLive ? "Connected" : "Server Bridge"
              }.`
            : "Backend unavailable. Check API connection."}
        </p>
      </div>
    </div>
  );
}

/* =========================================================
   7-NODE MATRIX PAGE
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
        title="7-Node Sensor Network Matrix"
        subtitle="Real-time hardware calibration, signal quality, Firebase RTDB telemetry, and early disaster predictions."
      />

      <section className="stats-strip">
        <Stat icon={<Cpu />} label="TOTAL NODES" value="07" />
        <Stat
          icon={<Activity />}
          label="LIVE STREAMING"
          value={`${onlineNodes}/7`}
        />
        <Stat
          icon={<AlertTriangle />}
          label="EARLY / HIGH RISK"
          value={`${earlyNodes} / ${highRiskNodes}`}
          danger
        />
        <Stat
          icon={<Shield />}
          label="HYBRID SYNC"
          value={firebaseLive ? "FIREBASE + API" : backendOnline ? "API LIVE" : "STANDBY"}
        />
      </section>

      <section className="section">
        <div className="hazard-grid">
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
                className="hazard-card"
                onClick={() => onOpenHazard(hazard)}
                style={{ "--hazard-color": hazard.color }}
              >
                <div className="card-top">
                  <div className="hazard-icon">
                    <Icon size={22} />
                  </div>
                  <span className={`card-live-tag ${active ? "on" : ""}`}>
                    {active ? `● ${sourceLabel}` : "○ WAITING"}
                  </span>
                </div>

                <div className="hazard-name">{hazard.name}</div>
                <div className="hazard-node">
                  NODE {String(index + 1).padStart(2, "0")} • {hazard.node} ({hazard.alias})
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 1fr",
                    gap: "10px",
                    marginTop: "16px",
                    marginBottom: "10px",
                  }}
                >
                  <div>
                    <small style={{ color: "var(--muted)", fontSize: "9.5px" }}>RISK</small>
                    <div style={{ fontSize: "20px", fontWeight: 800 }}>
                      {active ? `${risk.toFixed(1)}%` : "--"}
                    </div>
                  </div>
                  <div>
                    <small style={{ color: "var(--muted)", fontSize: "9.5px" }}>PREDICTED</small>
                    <div style={{ fontSize: "20px", fontWeight: 800, color: "#38bdf8" }}>
                      {active ? `${predRisk.toFixed(1)}%` : "--"}
                    </div>
                  </div>
                  <div>
                    <small style={{ color: "var(--muted)", fontSize: "9.5px" }}>STATUS</small>
                    <div style={{ fontSize: "13px", fontWeight: 800, marginTop: "4px" }}>
                      {active
                        ? nodeState?.early_warning && severity === "SAFE"
                          ? "EARLY"
                          : severity
                        : "WAITING"}
                    </div>
                  </div>
                </div>

                <div className="risk-line">
                  <span style={{ width: `${Math.min(risk, 100)}%` }}></span>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginTop: "12px",
                    fontSize: "11px",
                    color: "var(--muted)",
                  }}
                >
                  <span>Signal Quality: {active ? `${signalQ.toFixed(0)}%` : "--"}</span>
                  <span style={{ color: hazard.color, fontWeight: 700 }}>Investigate →</span>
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
   HAZARD INVESTIGATION PAGE (REAL LEAFLET MINI-MAP + LLM)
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
        // Fallback to live nodeState values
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
          <ArrowLeft size={16} />
          Back to Previous Page
        </button>

        <button className="refresh-btn" onClick={onRefresh}>
          <RefreshCw size={15} />
          Refresh Node
        </button>
      </div>

      <section className="hazard-header">
        <div
          className="large-hazard-icon"
          style={{ "--hazard-color": hazard.color }}
        >
          <Icon size={36} />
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
        <div className="panel">
          <SectionHeading
            eyebrow="GEOSPATIAL HUD"
            title="Live Tactical Node Location"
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
                    <linearGradient id="riskGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={hazard.color} stopOpacity={0.5} />
                      <stop offset="100%" stopColor={hazard.color} stopOpacity={0} />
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
            title="AI Analyst Diagnosis"
            subtitle={
              llmDetail?.engine_mode
                ? `Engine: ${llmDetail.engine_mode}`
                : "Early-warning intelligence & LLM guidance."
            }
          />

          <div className="ai-box">
            <div className="ai-icon">
              <Brain size={23} />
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
                  onClick={() => onNavigate("/analyst")}
                >
                  <Brain size={16} />
                  Open Full AI Analyst & Copilot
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
   REAL INTERACTIVE LEAFLET MINI-MAP IN HAZARD PAGE
========================================================= */

function EnvironmentalMap({ hazard, nodeState, event }) {
  const [layer, setLayer] = useState("dark");
  const risk = Number(nodeState?.risk_score ?? event?.risk_score ?? 0);
  const lat = Number(nodeState?.latitude ?? event?.latitude ?? hazard.latitude);
  const lng = Number(nodeState?.longitude ?? event?.longitude ?? hazard.longitude);
  const pos = [lat, lng];

  const beaconIcon = useMemo(
    () =>
      L.divIcon({
        className: "enviguard-marker-wrapper",
        html: `
          <div style="
            width:42px;height:42px;border-radius:50%;
            display:grid;place-items:center;font-size:20px;
            background:rgba(6,10,18,0.94);
            border:2px solid ${hazard.color};
            box-shadow:0 0 0 6px ${hazard.color}25, 0 0 24px ${hazard.color};
            transform:translate(-50%,-50%);
          ">${hazard.iconText}</div>
        `,
        iconSize: [42, 42],
        iconAnchor: [21, 21],
      }),
    [hazard.color, hazard.iconText]
  );

  const tileUrl =
    layer === "satellite"
      ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
      : "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

  return (
    <div className="mini-leaflet-wrap">
      <div className="mini-map-toggle">
        <button
          className={layer === "dark" ? "active" : ""}
          onClick={() => setLayer("dark")}
        >
          Tactical
        </button>
        <button
          className={layer === "satellite" ? "active" : ""}
          onClick={() => setLayer("satellite")}
        >
          Satellite
        </button>
        <button
          className={layer === "street" ? "active" : ""}
          onClick={() => setLayer("street")}
        >
          Street
        </button>
      </div>

      <MapContainer
        center={pos}
        zoom={12}
        scrollWheelZoom={false}
        className="mini-leaflet-map"
      >
        <TileLayer
          key={layer}
          url={tileUrl}
          className={layer === "dark" ? "tactical-dark-tiles" : ""}
          attribution={
            layer === "satellite"
              ? "Esri World Imagery"
              : "&copy; OpenStreetMap contributors"
          }
        />
        <Marker position={pos} icon={beaconIcon}>
          <Popup>
            <strong>{hazard.name}</strong> ({hazard.node})
            <br />
            Risk: {risk.toFixed(1)}%
          </Popup>
        </Marker>
        <LeafletCircle
          center={pos}
          radius={900 + risk * 20}
          pathOptions={{
            color: hazard.color,
            fillColor: hazard.color,
            fillOpacity: 0.14,
            weight: 2,
          }}
        />
      </MapContainer>

      <div className="mini-map-hud">
        GPS {lat.toFixed(4)}, {lng.toFixed(4)} • {risk.toFixed(1)}% RISK
      </div>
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
        title="Threat Analytics"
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
                <XAxis dataKey="hazard" stroke="#55718c" tick={{ fontSize: 10 }} />
                <YAxis domain={[0, 100]} stroke="#55718c" />
                <Tooltip
                  contentStyle={{
                    background: "#07111e",
                    border: "1px solid #203750",
                    borderRadius: "8px",
                  }}
                />
                <Bar dataKey="risk" fill="#14b8a6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="predicted" fill="#f59e0b" radius={[4, 4, 0, 0]} />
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
                <XAxis dataKey="hazard" stroke="#55718c" tick={{ fontSize: 10 }} />
                <YAxis stroke="#55718c" />
                <Tooltip
                  contentStyle={{
                    background: "#07111e",
                    border: "1px solid #203750",
                    borderRadius: "8px",
                  }}
                />
                <Bar dataKey="events" fill="#38bdf8" radius={[4, 4, 0, 0]} />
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
        title="Environmental Alerts"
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

                  <p>{alert.message || "Environmental threshold exceeded."}</p>
                </div>

                {hazard && (
                  <button
                    className="secondary-btn"
                    onClick={() => onOpenHazard(hazard)}
                  >
                    Investigate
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
        title="Report Center"
        subtitle="Generate a snapshot of current ENVIGUARD 7-node live telemetry, forecasts, and alerts."
      />

      <div className="report-grid">
        <div className="report-card">
          <FileText size={28} />
          <h3>Environmental Report</h3>
          <p>
            Download a text report containing live seven-hazard risk scores,
            predicted escalation, event counts, and alert summary.
          </p>
          <button className="primary-btn" onClick={generateReport}>
            <FileText size={16} />
            Generate Report
          </button>
        </div>

        <div className="report-card">
          <Activity size={28} />
          <h3>Network Statistics</h3>
          <div className="report-number">{events.length}</div>
          <span>TOTAL EVENTS DETECTED</span>
        </div>

        <div className="report-card">
          <Bell size={28} />
          <h3>Alert Statistics</h3>
          <div className="report-number">{alerts.length}</div>
          <span>TOTAL ALERTS GENERATED</span>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   SHARED UI ATOMS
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
        {color === "orange" && <Zap size={19} />}
        {color === "red" && <Gauge size={19} />}
        {color === "green" && <Shield size={19} />}
        {color === "cyan" && <Activity size={19} />}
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

export default App;
