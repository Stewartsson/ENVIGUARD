import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import API, { WS_URL } from "../api";
import {
  normalizeFirebaseNodeEntry,
  subscribeToAIPredictions,
  subscribeToAllNodes,
  subscribeToEnviguardSensors,
  subscribeToHazards,
  subscribeToSensorsRoot,
} from "./firebase";
import { SEVEN_NODES, normalizeHazard, normalizeNodeId } from "./riskEngine";

function createInitialNodeMap() {
  const map = {};
  for (const item of SEVEN_NODES) {
    map[item.node] = {
      node_id: item.node,
      alias_id: item.alias,
      hazard: item.key,
      name: `${item.name} Detection Node`,
      latitude: item.latitude,
      longitude: item.longitude,
      online: false,
      device_status: "waiting",
      data_source: "waiting",
      measurements: {},
      raw_measurements: {},
      sensor_breakdown: {},
      early_warning_drivers: [],
      recommended_actions: [],
      risk_score: 0,
      predicted_risk: 0,
      predicted_risk_15m: 0,
      predicted_risk_30m: 0,
      severity: "SAFE",
      confidence: 0,
      trend: "MONITORING",
      direction: "MONITORING",
      rate_per_minute: 0,
      acceleration: 0,
      anomaly_zscore: 0,
      early_warning: false,
      time_to_critical_minutes: null,
      signal_quality: 0,
      prediction: "Waiting for live sensor telemetry from hardware node.",
      risk_history: [],
      last_seen: null,
      updated_at: null,
    };
  }
  return map;
}

/**
 * Shared real-time telemetry hook combining:
 *  1. FastAPI WebSocket `/ws/live` for sub-second AI updates
 *  2. Firebase RTDB `onValue` listeners (`/nodes`, `/enviguard/sensors`, `/sensors`)
 *  3. Fast REST polling fallback (`/api/nodes`, `/api/events`, `/api/alerts`, `/api/sensor-data`)
 */
export function useEnviguardRealtime() {
  const [nodesById, setNodesById] = useState(createInitialNodeMap);
  const [events, setEvents] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [sensorData, setSensorData] = useState([]);
  const [backendOnline, setBackendOnline] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [firebaseLive, setFirebaseLive] = useState(false);
  const [llmStatus, setLlmStatus] = useState({
    llm_ready: false,
    provider: "ENVIGUARD Edge Reasoning",
    model: "enviguard-edge-reasoning",
  });
  const [firebaseStatus, setFirebaseStatus] = useState({});
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  const forwardSeenRef = useRef({});

  const mergeServerNodes = useCallback((nodeList) => {
    if (!Array.isArray(nodeList) || nodeList.length === 0) return;
    setNodesById((prev) => {
      const next = { ...prev };
      for (const incoming of nodeList) {
        if (!incoming?.node_id) continue;
        const cid = normalizeNodeId(incoming.node_id, incoming.hazard);
        const existing = next[cid] || {};
        next[cid] = {
          ...existing,
          ...incoming,
          node_id: cid,
          measurements: {
            ...(existing.measurements || {}),
            ...(incoming.measurements || {}),
          },
          raw_measurements: {
            ...(existing.raw_measurements || {}),
            ...(incoming.raw_measurements || {}),
          },
        };
      }
      return next;
    });
  }, []);

  const mergeFirebaseSnapshot = useCallback((rawObj) => {
    if (!rawObj || typeof rawObj !== "object") return;
    setFirebaseLive(true);

    const parsedEntries = [];
    for (const [key, val] of Object.entries(rawObj)) {
      if (!val || typeof val !== "object") continue;
      const entry = normalizeFirebaseNodeEntry(key, val);
      if (entry && Object.keys(entry.measurements).length > 0) {
        parsedEntries.push(entry);
      }
    }

    if (parsedEntries.length === 0) return;

    setNodesById((prev) => {
      const next = { ...prev };
      for (const entry of parsedEntries) {
        const cid = entry.node_id;
        const existing = next[cid] || {};
        const incomingTs = entry.raw_timestamp ? new Date(entry.raw_timestamp).getTime() : 0;
        const existingTs = existing.last_seen ? new Date(existing.last_seen).getTime() : 0;
        if (
          existing.online &&
          existingTs &&
          incomingTs &&
          !Number.isNaN(incomingTs) &&
          !Number.isNaN(existingTs) &&
          incomingTs < existingTs
        ) {
          continue;
        }
        next[cid] = {
          ...existing,
          node_id: cid,
          hazard: entry.hazard || existing.hazard,
          latitude:
            typeof entry.latitude === "number" && Number.isFinite(entry.latitude)
              ? entry.latitude
              : existing.latitude,
          longitude:
            typeof entry.longitude === "number" && Number.isFinite(entry.longitude)
              ? entry.longitude
              : existing.longitude,
          gps_fix: entry.gps_fix ?? existing.gps_fix,
          satellites: entry.satellites ?? existing.satellites,
          online: true,
          device_status: entry.device_status || "online",
          data_source: "firebase_rtdb",
          measurements: {
            ...(existing.measurements || {}),
            ...entry.measurements,
          },
          raw_measurements: {
            ...(existing.raw_measurements || {}),
            ...entry.raw_measurements,
          },
          last_seen: new Date(entry.last_updated || Date.now()).toISOString(),
        };
      }
      return next;
    });

    // Forward changed hardware Firebase packets to FastAPI AI engine, skipping
    // backend-authored snapshots (updated_by === "enviguard_backend") to prevent echo loops.
    for (const entry of parsedEntries) {
      if (entry.updated_by === "enviguard_backend") continue;
      const sig = JSON.stringify(entry.measurements) + String(entry.raw_timestamp || "");
      if (forwardSeenRef.current[entry.node_id] === sig) continue;
      forwardSeenRef.current[entry.node_id] = sig;
      axios
        .post(`${API}/sensor-data`, {
          node_id: entry.node_id,
          hazard: entry.hazard,
          measurements: entry.measurements,
          latitude: entry.latitude,
          longitude: entry.longitude,
          battery: entry.battery,
          device_status: entry.device_status,
          data_source: "firebase_rtdb",
        })
        .catch(() => {
          // Non-fatal; backend Firebase Admin bridge handles it directly when configured
        });
    }
    setLastUpdated(new Date());
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    let reachable = false;

    const [nodesRes, sensorRes, eventsRes, alertsRes] = await Promise.allSettled([
      axios.get(`${API}/nodes`, { timeout: 6000, params: { _t: Date.now() } }),
      axios.get(`${API}/sensor-data`, { timeout: 5000, params: { _t: Date.now() } }),
      axios.get(`${API}/events`, { timeout: 5000, params: { _t: Date.now() } }),
      axios.get(`${API}/alerts`, { timeout: 5000, params: { _t: Date.now() } }),
    ]);

    if (nodesRes.status === "fulfilled" && nodesRes.value?.data) {
      reachable = true;
      const d = nodesRes.value.data;
      if (Array.isArray(d.data)) mergeServerNodes(d.data);
      if (d.llm) setLlmStatus(d.llm);
      if (d.firebase) setFirebaseStatus(d.firebase);
    }

    if (sensorRes.status === "fulfilled" && Array.isArray(sensorRes.value?.data?.data)) {
      reachable = true;
      setSensorData(sensorRes.value.data.data);
    }

    if (eventsRes.status === "fulfilled" && Array.isArray(eventsRes.value?.data?.data)) {
      reachable = true;
      setEvents(eventsRes.value.data.data);
    }

    if (alertsRes.status === "fulfilled" && Array.isArray(alertsRes.value?.data?.data)) {
      reachable = true;
      setAlerts(alertsRes.value.data.data);
    }

    setBackendOnline(reachable);
    if (reachable) setLastUpdated(new Date());
    setLoading(false);
  }, [mergeServerNodes]);

  // 1. Initial REST fetch + resilient 4s polling fallback
  useEffect(() => {
    const initialTimer = setTimeout(() => {
      refreshAll();
    }, 0);
    const timer = setInterval(refreshAll, 4000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [refreshAll]);

  // 2. FastAPI WebSocket real-time stream
  useEffect(() => {
    let ws = null;
    let reconnectTimer = null;
    let closed = false;
    let backoffMs = 1500;

    function connect() {
      if (closed) return;
      try {
        ws = new WebSocket(WS_URL);
        ws.onopen = () => {
          setWsConnected(true);
          setBackendOnline(true);
          backoffMs = 1500;
        };
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg.type === "snapshot") {
              if (Array.isArray(msg.nodes)) mergeServerNodes(msg.nodes);
              if (msg.llm) setLlmStatus(msg.llm);
              if (msg.firebase) setFirebaseStatus(msg.firebase);
              setLastUpdated(new Date());
            } else if (msg.type === "node_update" && msg.node) {
              mergeServerNodes([msg.node]);
              setLastUpdated(new Date());
              if (msg.event_id || msg.alert_created) {
                refreshAll();
              }
            }
          } catch {
            // Ignore malformed keepalive frames
          }
        };
        ws.onclose = () => {
          setWsConnected(false);
          if (!closed) {
            reconnectTimer = setTimeout(connect, backoffMs);
            backoffMs = Math.min(12000, backoffMs * 1.5);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        reconnectTimer = setTimeout(connect, backoffMs);
      }
    }

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [mergeServerNodes, refreshAll]);

  // 3. Firebase RTDB live hardware listeners (/hazards, /nodes, /enviguard/sensors, /sensors, /ai_predictions)
  useEffect(() => {
    const unsubs = [
      subscribeToAllNodes(mergeFirebaseSnapshot, () => setFirebaseLive(false)),
      subscribeToHazards(mergeFirebaseSnapshot, () => {}),
      subscribeToEnviguardSensors(mergeFirebaseSnapshot, () => {}),
      subscribeToSensorsRoot(mergeFirebaseSnapshot, () => {}),
      subscribeToAIPredictions((preds) => {
        if (!preds || typeof preds !== "object") return;
        const list = Object.entries(preds)
          .filter(([, v]) => v && typeof v === "object")
          .map(([k, v]) => ({
            ...v,
            node_id: normalizeNodeId(v.node_id || k, v.hazard),
            hazard: normalizeHazard(v.hazard),
          }));
        mergeServerNodes(list);
      }, () => {}),
    ];
    return () => {
      unsubs.forEach((unsub) => {
        if (typeof unsub === "function") unsub();
      });
    };
  }, [mergeFirebaseSnapshot, mergeServerNodes]);

  const nodes = SEVEN_NODES.map((cfg) => nodesById[cfg.node]).filter(Boolean);

  return {
    nodes,
    nodesById,
    events,
    alerts,
    sensorData,
    backendOnline,
    wsConnected,
    firebaseLive,
    llmStatus,
    firebaseStatus,
    loading,
    lastUpdated,
    refreshAll,
  };
}
