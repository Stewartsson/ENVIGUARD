// ============================================================
// ENVIGUARD AI - FIREBASE SERVICE
// Real-time Environmental Node Data Layer
// ============================================================

import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getDatabase,
  ref,
  set,
  get,
  push,
  onValue,
  off,
  update,
} from "firebase/database";
import { normalizeHazard, normalizeNodeId } from "./riskEngine";

// ============================================================
// FIREBASE CONFIGURATION
// ============================================================

const firebaseConfig = {
  apiKey: "AIzaSyBIb--09dPri9K10wcbnkqxe_UxA5IMg24",
  authDomain: "envi-guard.firebaseapp.com",
  databaseURL:
    "https://envi-guard-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "envi-guard",
  storageBucket: "envi-guard.firebasestorage.app",
  messagingSenderId: "314971404059",
  appId: "1:314971404059:web:7986021340fcbcb645c5be",
  measurementId: "G-WLLDQ3VBQM",
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const database = getDatabase(app);
export default app;

// ============================================================
// 7 ENVIGUARD NODES
// ============================================================

export const NODE_CONFIG = {
  NODE_01: { node_id: "NODE_01", hazard: "flood", name: "Flood", location_name: "RIVER_01" },
  NODE_02: { node_id: "NODE_02", hazard: "forest_fire", name: "Forest Fire", location_name: "FOREST_01" },
  NODE_03: { node_id: "NODE_03", hazard: "air_pollution", name: "Air Pollution", location_name: "CITY_01" },
  NODE_04: { node_id: "NODE_04", hazard: "extreme_heat", name: "Extreme Heat", location_name: "HEAT_01" },
  NODE_05: { node_id: "NODE_05", hazard: "landslide", name: "Landslide", location_name: "HILL_01" },
  NODE_06: { node_id: "NODE_06", hazard: "chemical_leak", name: "Chemical Leak", location_name: "INDUSTRY_01" },
  NODE_07: { node_id: "NODE_07", hazard: "water_quality", name: "Water Quality", location_name: "WATER_01" },
};

const RESERVED_KEYS = new Set([
  "node_id",
  "node",
  "hazard",
  "timestamp",
  "last_updated",
  "last_update",
  "created_at",
  "latitude",
  "longitude",
  "lat",
  "lng",
  "lon",
  "altitude",
  "gps_fix",
  "satellites",
  "rssi",
  "snr",
  "edge_risk",
  "predicted_risk",
  "location",
  "battery",
  "device",
  "device_status",
  "status",
  "name",
  "location_name",
  "measurements",
  "sensor_readings",
  "sensors",
  "risk",
  "severity",
  "active",
  "description",
  "updated_by",
]);

export function normalizeFirebaseNodeEntry(key, raw) {
  if (!raw || typeof raw !== "object") return null;

  const rawKey = raw.node_id || raw.node || key;
  const nodeId = normalizeNodeId(rawKey, raw.hazard || key);
  const hazard = normalizeHazard(
    raw.hazard ||
      (NODE_CONFIG[nodeId] && NODE_CONFIG[nodeId].hazard) ||
      (NODE_CONFIG[key] && NODE_CONFIG[key].hazard) ||
      ""
  );
  const measurements = {
    ...(typeof raw.measurements === "object" && raw.measurements ? raw.measurements : {}),
    ...(typeof raw.sensor_readings === "object" && raw.sensor_readings ? raw.sensor_readings : {}),
    ...(typeof raw.sensors === "object" && raw.sensors ? raw.sensors : {}),
  };

  for (const [k, v] of Object.entries(raw)) {
    if (RESERVED_KEYS.has(k)) continue;
    if (typeof v === "number" || typeof v === "boolean") {
      measurements[k] = typeof v === "boolean" ? (v ? 1 : 0) : v;
    } else if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) {
      measurements[k] = Number(v);
    }
  }

  const rawTimestamp = raw.last_updated || raw.last_update || raw.timestamp || null;

  return {
    node_id: nodeId,
    hazard,
    measurements,
    raw_measurements: measurements,
    latitude: raw.latitude ?? raw.lat ?? raw.location?.latitude ?? null,
    longitude: raw.longitude ?? raw.lng ?? raw.lon ?? raw.location?.longitude ?? null,
    gps_fix: Boolean(raw.gps_fix),
    satellites: raw.satellites ?? null,
    battery: raw.battery ?? raw.device?.battery ?? null,
    device_status: raw.device_status || raw.status || "online",
    raw_timestamp: rawTimestamp,
    last_updated: rawTimestamp || Date.now(),
    updated_by: raw.updated_by || null,
    data_source: "firebase_rtdb",
  };
}

// ============================================================
// WRITE HELPERS
// ============================================================

export const saveNodeData = async (nodeId, data) => {
  try {
    const nodeRef = ref(database, `nodes/${nodeId}`);
    await set(nodeRef, {
      ...data,
      node_id: nodeId,
      last_updated: Date.now(),
      device_status: data.device_status || "online",
    });
    return true;
  } catch (error) {
    console.error(`Failed to save ${nodeId}:`, error);
    return false;
  }
};

export const saveSensorHistory = async (nodeId, data) => {
  try {
    const historyRef = ref(database, `sensor_history/${nodeId}`);
    const newReadingRef = push(historyRef);
    await set(newReadingRef, {
      ...data,
      timestamp: data.timestamp || Date.now(),
    });
    return true;
  } catch (error) {
    console.error("History save failed:", error);
    return false;
  }
};

export const saveAlert = async (alertData) => {
  try {
    const alertsRef = ref(database, "alerts");
    const newAlertRef = push(alertsRef);
    await set(newAlertRef, {
      ...alertData,
      created_at: alertData.created_at || Date.now(),
      status: alertData.status || "active",
    });
    return newAlertRef.key;
  } catch (error) {
    console.error("Alert save failed:", error);
    return null;
  }
};

export const saveEvent = async (eventData) => {
  try {
    const eventsRef = ref(database, "events");
    const newEventRef = push(eventsRef);
    await set(newEventRef, {
      ...eventData,
      created_at: eventData.created_at || Date.now(),
      status: eventData.status || "active",
    });
    return newEventRef.key;
  } catch (error) {
    console.error("Event save failed:", error);
    return null;
  }
};

export const getNodeData = async (nodeId) => {
  try {
    const snapshot = await get(ref(database, `nodes/${nodeId}`));
    return snapshot.exists() ? snapshot.val() : null;
  } catch (error) {
    console.error("Node read failed:", error);
    return null;
  }
};

export const getAllNodes = async () => {
  try {
    const snapshot = await get(ref(database, "nodes"));
    return snapshot.exists() ? snapshot.val() : {};
  } catch (error) {
    console.error("Nodes read failed:", error);
    return {};
  }
};

// ============================================================
// REAL-TIME SUBSCRIPTIONS
// ============================================================

function _subscribePath(path, callback, fallbackVal = {}, onError = null) {
  const targetRef = ref(database, path);
  const listener = (snapshot) => {
    callback(snapshot.exists() ? snapshot.val() : fallbackVal);
  };
  const errHandler = (err) => {
    if (onError) onError(err);
  };
  onValue(targetRef, listener, errHandler);
  return () => {
    off(targetRef, "value", listener);
  };
}

export const subscribeToNode = (nodeId, callback) =>
  _subscribePath(`nodes/${nodeId}`, callback, null);

export const subscribeToAllNodes = (callback, onError = null) =>
  _subscribePath("nodes", callback, {}, onError);

export const subscribeToEnviguardSensors = (callback, onError = null) =>
  _subscribePath("enviguard/sensors", callback, {}, onError);

export const subscribeToSensorsRoot = (callback, onError = null) =>
  _subscribePath("sensors", callback, {}, onError);

export const subscribeToHazards = (callback, onError = null) =>
  _subscribePath("hazards", callback, {}, onError);

export const subscribeToAIPredictions = (callback, onError = null) =>
  _subscribePath("ai_predictions", callback, {}, onError);

export const subscribeToAlerts = (callback) =>
  _subscribePath("alerts", callback, {});

export const subscribeToEvents = (callback) =>
  _subscribePath("events", callback, {});

export const subscribeToReports = (callback, onError = null) =>
  _subscribePath("reports", callback, {}, onError);

export const subscribeToSensorHistory = (nodeId, callback, onError = null) => {
  if (!nodeId) return () => {};
  return _subscribePath(`sensor_history/${nodeId}`, callback, {}, onError);
};

export const updateNodeStatus = async (nodeId, status) => {
  try {
    await update(ref(database, `nodes/${nodeId}`), {
      device_status: status,
      last_updated: Date.now(),
    });
    return true;
  } catch (error) {
    console.error("Status update failed:", error);
    return false;
  }
};

export const testFirebaseConnection = async () => {
  try {
    const testRef = ref(database, "system/test");
    await set(testRef, {
      message: "ENVI-GUARD Firebase Connected",
      status: "online",
      timestamp: Date.now(),
    });
    await get(testRef);
    return true;
  } catch (error) {
    console.error("Firebase connection error:", error);
    return false;
  }
};
