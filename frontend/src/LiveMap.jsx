import { useEffect, useMemo, useState } from "react";
import {
  Circle,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./LiveMap.css";

import API from "./api";
import {
  SEVEN_NODES,
  formatParameterUnit,
  getSeverityFromRisk,
  normalizeHazard,
} from "./services/riskEngine";

delete L.Icon.Default.prototype._getIconUrl;

L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png",
  iconUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png",
  shadowUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png",
});

const MAP_LAYERS = {
  tactical: {
    label: "Tactical Dark",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
    className: "tactical-dark-tiles",
  },
  satellite: {
    label: "Satellite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri World Imagery",
    className: "",
  },
  street: {
    label: "Street",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
    className: "",
  },
};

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
  if (value >= 80) return "#f43f5e";
  if (value >= 60) return "#f59e0b";
  if (value >= 35) return "#eab308";
  return "#10b981";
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

function createRadarBeaconIcon(node, risk) {
  const config = getHazardConfig(node?.hazard);
  const color = getRiskColor(risk);
  const hasTelemetry = Boolean(
    node?.online ||
      Object.keys(node?.measurements || {}).length > 0 ||
      Number(node?.risk_score || 0) > 0
  );
  const badgeText = hasTelemetry ? `${risk.toFixed(0)}%` : "WAIT";
  const pulseClass = risk >= 60 || node?.early_warning ? "beacon-alert" : "";

  return L.divIcon({
    className: "enviguard-marker-wrapper",
    html: `
      <div class="radar-beacon ${pulseClass}" style="--marker-color: ${color};">
        <div class="beacon-pulse"></div>
        <div class="beacon-core">
          <span>${config.icon}</span>
        </div>
        <div class="beacon-tag">
          <strong>${node?.node_id || "NODE"}</strong>
          <em>${badgeText}</em>
        </div>
      </div>
    `,
    iconSize: [110, 66],
    iconAnchor: [55, 24],
    popupAnchor: [0, -24],
  });
}

function createHubIcon() {
  return L.divIcon({
    className: "enviguard-marker-wrapper",
    html: `
      <div class="hub-beacon">
        <span>🛡️</span>
        <small>HUB</small>
      </div>
    `,
    iconSize: [52, 42],
    iconAnchor: [26, 21],
  });
}

function MapViewUpdater({ items, selectedNode }) {
  const map = useMap();

  useEffect(() => {
    if (selectedNode) {
      const coords = getCoordinates(selectedNode);
      if (coords) {
        map.flyTo(coords, Math.max(map.getZoom(), 9), { duration: 0.7 });
      }
      return;
    }

    const points = items.map((item) => getCoordinates(item)).filter(Boolean);
    if (!points.length) return;
    if (points.length === 1) {
      map.setView(points[0], 12, { animate: true });
      return;
    }
    map.fitBounds(points, { padding: [55, 55], maxZoom: 12, animate: true });
  }, [items, selectedNode, map]);

  return null;
}

export default function LiveMap({
  nodes: sharedNodes,
  backendOnline = true,
  wsConnected = false,
  firebaseLive = false,
  onInvestigate,
}) {
  const hasSharedNodes = Array.isArray(sharedNodes) && sharedNodes.length > 0;
  const [fallbackNodes, setFallbackNodes] = useState([]);
  const [loading, setLoading] = useState(!hasSharedNodes);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(() => new Date());
  const [selectedNode, setSelectedNode] = useState(null);

  // Map design controls
  const [mapStyle, setMapStyle] = useState("tactical");
  const [showMesh, setShowMesh] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [nodeFilter, setNodeFilter] = useState("ALL");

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

  const mapItems = useMemo(
    () => (hasSharedNodes ? sharedNodes : fallbackNodes),
    [hasSharedNodes, sharedNodes, fallbackNodes]
  );

  const filteredItems = useMemo(() => {
    if (nodeFilter === "ALERT") {
      return mapItems.filter((n) => getRiskValue(n) >= 60);
    }
    if (nodeFilter === "EARLY") {
      return mapItems.filter((n) => Boolean(n.early_warning));
    }
    if (nodeFilter === "ONLINE") {
      return mapItems.filter((n) => Boolean(n.online));
    }
    return mapItems;
  }, [mapItems, nodeFilter]);

  const hubCoordinates = useMemo(() => {
    const pts = mapItems.map((n) => getCoordinates(n)).filter(Boolean);
    if (!pts.length) return [11.6, 77.5];
    const lat = pts.reduce((acc, p) => acc + p[0], 0) / pts.length;
    const lng = pts.reduce((acc, p) => acc + p[1], 0) / pts.length;
    return [lat, lng];
  }, [mapItems]);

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

  const isOffline = Boolean(effectiveError) && !backendOnline && !firebaseLive;
  const layerCfg = MAP_LAYERS[mapStyle] || MAP_LAYERS.tactical;

  return (
    <div className="live-map-page">
      <div className="live-map-header">
        <div>
          <div className="live-map-eyebrow">GEOSPATIAL SENSOR RADAR</div>
          <h1>Tactical Live Map</h1>
          <p>
            Multi-layer regional surveillance across all 7 hardware sensor
            nodes with live mesh links, risk perimeters, and early-warning beacons.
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
          <span className="map-stat-label">LAST SYNC</span>
          <strong>{lastUpdated ? lastUpdated.toLocaleTimeString() : "--:--:--"}</strong>
          <small>{isOffline ? "Backend unavailable" : "Real-time stream"}</small>
        </div>
      </div>

      <div className="map-layout">
        <div className="map-card">
          <div className="map-card-header">
            <div className="map-layer-bar">
              {Object.entries(MAP_LAYERS).map(([key, item]) => (
                <button
                  key={key}
                  className={`layer-pill ${mapStyle === key ? "active" : ""}`}
                  onClick={() => setMapStyle(key)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="map-toggle-bar">
              <button
                className={`layer-pill ${showMesh ? "active" : ""}`}
                onClick={() => setShowMesh((v) => !v)}
              >
                Mesh Links
              </button>
              <button
                className={`layer-pill ${showZones ? "active" : ""}`}
                onClick={() => setShowZones((v) => !v)}
              >
                Risk Zones
              </button>
              {selectedNode && (
                <button
                  className="layer-pill"
                  onClick={() => setSelectedNode(null)}
                >
                  Fit All 7
                </button>
              )}
              <button
                className="map-refresh"
                onClick={fetchNodes}
                disabled={effectiveLoading}
              >
                ↻ Sync
              </button>
            </div>
          </div>

          <div className="map-container">
            <MapContainer
              center={hubCoordinates}
              zoom={7}
              minZoom={4}
              maxZoom={18}
              scrollWheelZoom={true}
              className="leaflet-map"
            >
              <TileLayer
                key={mapStyle}
                attribution={layerCfg.attribution}
                url={layerCfg.url}
                className={layerCfg.className}
              />

              <MapViewUpdater items={filteredItems} selectedNode={selectedNode} />

              {/* CENTRAL REGIONAL HUB MARKER */}
              {showMesh && (
                <Marker position={hubCoordinates} icon={createHubIcon()}>
                  <Popup>
                    <div className="hazard-popup">
                      <h3>ENVIGUARD Command Hub</h3>
                      <p className="popup-description">
                        Central AI & Firebase RTDB Telemetry Aggregator
                      </p>
                      <div className="popup-row">
                        <span>Connected Nodes</span>
                        <strong>{onlineItems.length} / 7</strong>
                      </div>
                    </div>
                  </Popup>
                </Marker>
              )}

              {filteredItems.map((node, index) => {
                const coordinates = getCoordinates(node);
                if (!coordinates) return null;

                const config = getHazardConfig(node?.hazard);
                const risk = getRiskValue(node);
                const predicted = Number(node?.predicted_risk ?? risk);
                const riskLevel = node?.severity || getSeverityFromRisk(risk);
                const markerKey = node?.node_id || `node-${index}`;
                const color = getRiskColor(risk);
                const topSensors = Object.entries(node?.measurements || {}).slice(0, 3);

                return (
                  <div key={markerKey}>
                    {showMesh && (
                      <Polyline
                        positions={[hubCoordinates, coordinates]}
                        pathOptions={{
                          color,
                          weight: risk >= 60 ? 2.5 : 1.5,
                          opacity: 0.55,
                          dashArray: "6 6",
                        }}
                      />
                    )}

                    <Marker
                      position={coordinates}
                      icon={createRadarBeaconIcon(node, risk)}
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
                            <strong style={{ color }}>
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

                          {topSensors.map(([k, v]) => (
                            <div className="popup-row" key={k}>
                              <span>{k.replaceAll("_", " ")}</span>
                              <strong>
                                {typeof v === "number" ? v.toFixed(1) : v}
                                {formatParameterUnit(k)}
                              </strong>
                            </div>
                          ))}

                          {node?.prediction && (
                            <div className="popup-prediction">
                              <span>🤖 AI FORECAST</span>
                              <p>{node.prediction}</p>
                            </div>
                          )}

                          {onInvestigate && node?.node_id && (
                            <button
                              className="popup-investigate-btn"
                              onClick={() => onInvestigate(node.node_id)}
                            >
                              Investigate Full Telemetry →
                            </button>
                          )}
                        </div>
                      </Popup>
                    </Marker>

                    {showZones && (
                      <>
                        <Circle
                          center={coordinates}
                          radius={1800 + risk * 45}
                          pathOptions={{
                            color,
                            fillColor: color,
                            fillOpacity: 0.09,
                            weight: 1.5,
                          }}
                        />
                        <Circle
                          center={coordinates}
                          radius={650 + risk * 18}
                          pathOptions={{
                            color,
                            fillColor: color,
                            fillOpacity: 0.18,
                            weight: 1,
                          }}
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </MapContainer>

            <div className="map-legend">
              <div className="legend-title">RADAR LEGEND</div>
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
              <h2>Sensor Nodes</h2>
              <small>Click node to fly & inspect</small>
            </div>
            <span>{onlineItems.length}/7 LIVE</span>
          </div>

          <div className="node-filter-strip">
            {["ALL", "ONLINE", "EARLY", "ALERT"].map((flt) => (
              <button
                key={flt}
                className={nodeFilter === flt ? "active" : ""}
                onClick={() => setNodeFilter(flt)}
              >
                {flt}
              </button>
            ))}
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

            {filteredItems.map((node, index) => {
              const config = getHazardConfig(node?.hazard);
              const risk = getRiskValue(node);
              const pred = Number(node?.predicted_risk ?? risk);
              const riskLevel = node?.severity || getSeverityFromRisk(risk);
              const isSelected = selectedNode?.node_id === node?.node_id;
              const sensors = Object.entries(node?.measurements || {}).slice(0, 2);
              const hasTelemetry = Boolean(
                node?.online ||
                  sensors.length > 0 ||
                  Number(node?.risk_score || 0) > 0
              );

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
                      boxShadow: `0 0 12px ${getRiskColor(risk)}44`,
                    }}
                  >
                    {config.icon}
                  </div>

                  <div className="node-info">
                    <strong>{config.name}</strong>
                    <span>
                      {node?.node_id || "--"} •{" "}
                      {node?.online ? "LIVE" : hasTelemetry ? "SYNCED" : "STANDBY"}
                    </span>
                    {sensors.length > 0 && (
                      <small className="node-sensor-mini">
                        {sensors
                          .map(
                            ([k, v]) =>
                              `${k.replaceAll("_", " ")}: ${
                                typeof v === "number" ? v.toFixed(1) : v
                              }`
                          )
                          .join(" • ")}
                      </small>
                    )}
                  </div>

                  <div className="node-risk">
                    <strong style={{ color: getRiskColor(risk) }}>
                      {hasTelemetry ? `${risk.toFixed(1)}%` : "--"}
                    </strong>
                    <span>
                      {hasTelemetry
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
            <span className="live-map-eyebrow">SELECTED RADAR BEACON</span>
            <h2>
              {getHazardConfig(selectedNode.hazard).icon}{" "}
              {getHazardConfig(selectedNode.hazard).name}
            </h2>
            <p>
              Node <strong>{selectedNode.node_id}</strong> {" • "} Current{" "}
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
              <span>ACTION</span>
              {onInvestigate ? (
                <button
                  className="selected-investigate-btn"
                  onClick={() => onInvestigate(selectedNode.node_id)}
                >
                  Investigate →
                </button>
              ) : (
                <strong>
                  {String(selectedNode.data_source || "waiting").toUpperCase()}
                </strong>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="live-map-footer">
        <div>
          <span className="footer-pulse"></span>
          <strong>
            ENVIGUARD TACTICAL MAP {isOffline ? "OFFLINE" : "ONLINE"}
          </strong>
        </div>
        <span>Dark Tactical + Satellite Layers • Real-time WebSocket + Firebase</span>
      </div>
    </div>
  );
}
