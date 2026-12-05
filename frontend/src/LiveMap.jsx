import { useEffect, useMemo, useState } from "react";
import {
  Circle,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./LiveMap.css";

import API from "./api";
import { SEVEN_NODES, getSeverityFromRisk, normalizeHazard } from "./services/riskEngine";

/* =========================================================
   ENVIGUARD LEAFLET ICON FIX
========================================================= */

delete L.Icon.Default.prototype._getIconUrl;

L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png",
  iconUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png",
  shadowUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png",
});

const HAZARDS = Object.fromEntries(
  SEVEN_NODES.map((n) => [
    n.key,
    {
      name: n.name,
      node: n.node,
      icon: n.iconText,
      description: n.description,
    },
  ])
);

const NODE_LOCATIONS = Object.fromEntries(
  SEVEN_NODES.map((n) => [n.node, [n.latitude, n.longitude]])
);

function getRiskValue(item) {
  const value = Number(item?.risk_score);
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function getRiskColor(risk) {
  const value = Number(risk || 0);
  if (value >= 80) return "#ff3b4d";
  if (value >= 60) return "#ff9f1c";
  if (value >= 35) return "#ffd166";
  return "#22c55e";
}

function getHazardConfig(hazard) {
  const key = normalizeHazard(hazard);
  return (
    HAZARDS[key] || {
      name: hazard || "Unknown Hazard",
      icon: "⚠️",
      description: "Environmental monitoring node",
    }
  );
}

function getCoordinates(item) {
  const nodeId = item?.node_id;
  const fallback = NODE_LOCATIONS[nodeId];

  const latitude =
    item?.location?.latitude ??
    item?.location?.lat ??
    item?.latitude ??
    item?.lat ??
    fallback?.[0];

  const longitude =
    item?.location?.longitude ??
    item?.location?.lng ??
    item?.longitude ??
    item?.lng ??
    fallback?.[1];

  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined
  ) {
    return null;
  }

  const lat = Number(latitude);
  const lng = Number(longitude);
  if (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  return [lat, lng];
}

function createHazardIcon(hazard, risk) {
  const config = getHazardConfig(hazard);
  const color = getRiskColor(risk);

  return L.divIcon({
    className: "enviguard-marker-wrapper",
    html: `
      <div
        class="enviguard-marker"
        style="
          --marker-color: ${color};
          border-color: ${color};
          box-shadow:
            0 0 0 5px ${color}22,
            0 0 25px ${color}88;
        "
      >
        <span>${config.icon}</span>
      </div>
    `,
    iconSize: [48, 48],
    iconAnchor: [24, 24],
    popupAnchor: [0, -24],
  });
}

function MapViewUpdater({ items }) {
  const map = useMap();

  useEffect(() => {
    const points = items.map((item) => getCoordinates(item)).filter(Boolean);
    if (!points.length) return;
    if (points.length === 1) {
      map.setView(points[0], 12, { animate: true });
      return;
    }
    map.fitBounds(points, { padding: [50, 50], maxZoom: 13, animate: true });
  }, [items, map]);

  return null;
}

export default function LiveMap({
  nodes: sharedNodes,
  backendOnline = true,
  wsConnected = false,
  firebaseLive = false,
}) {
  const hasSharedNodes = Array.isArray(sharedNodes) && sharedNodes.length > 0;
  const [fallbackNodes, setFallbackNodes] = useState([]);
  const [loading, setLoading] = useState(!hasSharedNodes);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(() => new Date());
  const [selectedNode, setSelectedNode] = useState(null);

  const fetchNodes = async () => {
    try {
      setError("");
      const baseURL = String(API || "").replace(/\/+$/, "");
      const response = await fetch(`${baseURL}/nodes?_t=${Date.now()}`, {
        method: "GET",
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      });
      if (!response.ok) throw new Error(`Backend returned HTTP ${response.status}`);
      const result = await response.json();
      if (Array.isArray(result?.data)) {
        setFallbackNodes(result.data);
      }
      setLastUpdated(new Date());
    } catch (err) {
      console.error("ENVIGUARD LiveMap API error:", err);
      setError("Unable to connect to the ENVIGUARD backend.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (hasSharedNodes) {
      return undefined;
    }

    let cancelled = false;
    async function init() {
      if (!cancelled) await fetchNodes();
    }
    init();
    const interval = setInterval(fetchNodes, 4000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [hasSharedNodes]);

  const effectiveLoading = hasSharedNodes ? false : loading;
  const effectiveError = hasSharedNodes ? "" : error;

  const mapItems = useMemo(() => {
    const list =
      Array.isArray(sharedNodes) && sharedNodes.length > 0
        ? sharedNodes
        : fallbackNodes;
    return list;
  }, [sharedNodes, fallbackNodes]);

  const onlineItems = useMemo(
    () => mapItems.filter((n) => n.online || Object.keys(n.measurements || {}).length > 0),
    [mapItems]
  );

  const criticalCount = useMemo(
    () =>
      mapItems.filter(
        (n) => String(n?.severity || "").toUpperCase() === "CRITICAL" || getRiskValue(n) >= 80
      ).length,
    [mapItems]
  );

  const highCount = useMemo(
    () =>
      mapItems.filter((n) => {
        const r = getRiskValue(n);
        return r >= 60 && r < 80;
      }).length,
    [mapItems]
  );

  const center = [11.0168, 76.9558];
  const isOffline = Boolean(effectiveError) && !backendOnline && !firebaseLive;

  return (
    <div className="live-map-page">
      <div className="live-map-header">
        <div>
          <div className="live-map-eyebrow">ENVIRONMENTAL INTELLIGENCE</div>
          <h1>Live Environmental Map</h1>
          <p>
            Real-time geographic telemetry and early-warning forecasts across
            all 7 ENVIGUARD hardware sensor nodes.
          </p>
        </div>

        <div className={`map-status ${isOffline ? "offline" : "online"}`}>
          <span className="status-dot"></span>
          {isOffline
            ? "BACKEND OFFLINE"
            : wsConnected
            ? "LIVE WS + FIREBASE"
            : firebaseLive
            ? "FIREBASE LIVE"
            : "LIVE NETWORK"}
        </div>
      </div>

      <div className="map-stat-grid">
        <div className="map-stat-card">
          <span className="map-stat-label">ACTIVE NODES</span>
          <strong>{onlineItems.length}</strong>
          <small>{mapItems.length}/7 hazards mapped</small>
        </div>

        <div className="map-stat-card">
          <span className="map-stat-label">CRITICAL</span>
          <strong className="critical-value">{criticalCount}</strong>
          <small>Immediate attention required</small>
        </div>

        <div className="map-stat-card">
          <span className="map-stat-label">HIGH RISK</span>
          <strong className="high-value">{highCount}</strong>
          <small>Elevated environmental risk</small>
        </div>

        <div className="map-stat-card">
          <span className="map-stat-label">LAST UPDATE</span>
          <strong>{lastUpdated ? lastUpdated.toLocaleTimeString() : "--:--:--"}</strong>
          <small>{isOffline ? "Backend unavailable" : "Live sensor stream"}</small>
        </div>
      </div>

      <div className="map-layout">
        <div className="map-card">
          <div className="map-card-header">
            <div>
              <h2>Environmental Sensor Network</h2>
              <p>Live geographic distribution & early risk predictions</p>
            </div>
            <button className="map-refresh" onClick={fetchNodes} disabled={effectiveLoading}>
              ↻ Refresh
            </button>
          </div>

          <div className="map-container">
            <MapContainer
              center={center}
              zoom={7}
              minZoom={4}
              maxZoom={18}
              scrollWheelZoom={true}
              className="leaflet-map"
            >
              <TileLayer
                attribution="&copy; OpenStreetMap contributors"
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              <MapViewUpdater items={mapItems} />

              {mapItems.map((node, index) => {
                const coordinates = getCoordinates(node);
                if (!coordinates) return null;

                const config = getHazardConfig(node?.hazard);
                const risk = getRiskValue(node);
                const predicted = Number(node?.predicted_risk ?? risk);
                const riskLevel = node?.severity || getSeverityFromRisk(risk);
                const markerKey = node?.node_id || `node-${index}`;

                return (
                  <div key={markerKey}>
                    <Marker
                      position={coordinates}
                      icon={createHazardIcon(node?.hazard, risk)}
                      eventHandlers={{
                        click: () => setSelectedNode(node),
                      }}
                    >
                      <Popup>
                        <div className="hazard-popup">
                          <div className="popup-icon">{config.icon}</div>
                          <h3>{config.name}</h3>
                          <p className="popup-node">
                            Node: <strong>{node?.node_id || "--"}</strong>
                          </p>
                          <p className="popup-description">{config.description}</p>

                          <div className="popup-risk">
                            <span>CURRENT → PREDICTED</span>
                            <strong style={{ color: getRiskColor(risk) }}>
                              {risk.toFixed(1)}% → {predicted.toFixed(1)}%
                            </strong>
                          </div>

                          <div className="popup-row">
                            <span>Severity</span>
                            <strong>{riskLevel}</strong>
                          </div>

                          <div className="popup-row">
                            <span>Source</span>
                            <strong>
                              {String(node?.data_source || "waiting").toUpperCase()}
                            </strong>
                          </div>

                          <div className="popup-row">
                            <span>Trend</span>
                            <strong>{node?.direction || node?.trend || "Monitoring"}</strong>
                          </div>

                          {node?.prediction && (
                            <div className="popup-prediction">
                              <span>🤖 AI PREDICTION</span>
                              <p>{node.prediction}</p>
                            </div>
                          )}

                          <div className="popup-row">
                            <span>Location</span>
                            <strong>
                              {coordinates[0].toFixed(4)}, {coordinates[1].toFixed(4)}
                            </strong>
                          </div>
                        </div>
                      </Popup>
                    </Marker>

                    <Circle
                      center={coordinates}
                      radius={1200 + risk * 25}
                      pathOptions={{
                        color: getRiskColor(risk),
                        fillColor: getRiskColor(risk),
                        fillOpacity: 0.1,
                        weight: 2,
                      }}
                    />
                  </div>
                );
              })}
            </MapContainer>

            <div className="map-legend">
              <div className="legend-title">RISK LEVEL</div>
              <div><span className="legend-dot critical"></span>Critical ≥ 80%</div>
              <div><span className="legend-dot high"></span>High ≥ 60%</div>
              <div><span className="legend-dot medium"></span>Warning ≥ 35%</div>
              <div><span className="legend-dot low"></span>Safe &lt; 35%</div>
            </div>
          </div>
        </div>

        <div className="node-panel">
          <div className="panel-heading">
            <div>
              <h2>7 Sensor Nodes</h2>
              <small>Hardware + Firebase + AI Stream</small>
            </div>
            <span>{onlineItems.length}/7 LIVE</span>
          </div>

          <div className="node-list">
            {effectiveLoading && (
              <div className="empty-node">
                <strong>Loading sensor network...</strong>
                <span>Connecting to ENVIGUARD backend</span>
              </div>
            )}

            {!effectiveLoading && isOffline && (
              <div className="empty-node">
                <strong>⚠️ Backend unavailable</strong>
                <span>Waiting for the production API.</span>
                <button className="map-refresh" onClick={fetchNodes}>
                  Try Again
                </button>
              </div>
            )}

            {mapItems.map((node, index) => {
              const config = getHazardConfig(node?.hazard);
              const risk = getRiskValue(node);
              const pred = Number(node?.predicted_risk ?? risk);
              const riskLevel = node?.severity || getSeverityFromRisk(risk);
              const isSelected = selectedNode?.node_id === node?.node_id;

              return (
                <div
                  className={`node-item ${isSelected ? "node-item-selected" : ""}`}
                  key={node?.node_id || `node-${index}`}
                  onClick={() => setSelectedNode(node)}
                >
                  <div
                    className="node-icon"
                    style={{
                      borderColor: getRiskColor(risk),
                      boxShadow: `0 0 12px ${getRiskColor(risk)}55`,
                    }}
                  >
                    {config.icon}
                  </div>

                  <div className="node-info">
                    <strong>{config.name}</strong>
                    <span>
                      {node?.node_id || "--"} • {node?.online ? "LIVE" : "STANDBY"}
                    </span>
                  </div>

                  <div className="node-risk">
                    <strong style={{ color: getRiskColor(risk) }}>
                      {node?.online ? `${risk.toFixed(1)}%` : "--"}
                    </strong>
                    <span>
                      {node?.online
                        ? `→ ${pred.toFixed(0)}% ${riskLevel}`
                        : "WAITING"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {selectedNode && (
        <div className="selected-node-card">
          <div>
            <span className="live-map-eyebrow">SELECTED NODE TELEMETRY</span>
            <h2>
              {getHazardConfig(selectedNode.hazard).icon}{" "}
              {getHazardConfig(selectedNode.hazard).name}
            </h2>
            <p>
              Node <strong>{selectedNode.node_id}</strong> {" • "} Current Risk{" "}
              <strong>{getRiskValue(selectedNode).toFixed(1)}%</strong> {" • "}
              Predicted{" "}
              <strong>
                {Number(selectedNode.predicted_risk ?? getRiskValue(selectedNode)).toFixed(1)}%
              </strong>
            </p>
          </div>

          <div className="selected-node-metrics">
            <div>
              <span>SEVERITY</span>
              <strong>
                {selectedNode.severity || getSeverityFromRisk(selectedNode.risk_score)}
              </strong>
            </div>
            <div>
              <span>CONFIDENCE</span>
              <strong>
                {selectedNode.confidence != null ? `${selectedNode.confidence}%` : "--"}
              </strong>
            </div>
            <div>
              <span>DIRECTION</span>
              <strong>{selectedNode.direction || selectedNode.trend || "--"}</strong>
            </div>
            <div>
              <span>SOURCE</span>
              <strong>
                {String(selectedNode.data_source || "waiting").toUpperCase()}
              </strong>
            </div>
          </div>
        </div>
      )}

      <div className="live-map-footer">
        <div>
          <span className="footer-pulse"></span>
          <strong>
            ENVIGUARD SENSOR NETWORK {isOffline ? "OFFLINE" : "ONLINE"}
          </strong>
        </div>
        <span>Real-time WebSocket + Firebase RTDB sync</span>
      </div>
    </div>
  );
}
