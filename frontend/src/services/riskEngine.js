// ============================================================
// ENVIGUARD SHARED HAZARD & HARDWARE NODE REGISTRY (JS)
// ============================================================

export const SEVEN_NODES = [
  {
    key: "flood",
    node: "RIVER_01",
    alias: "NODE_01",
    name: "Flood",
    iconText: "🌊",
    color: "#22d3ee",
    latitude: 11.0168,
    longitude: 76.9558,
    description: "River water level, rainfall & soil saturation monitoring",
    parameters: ["water_level", "rainfall", "soil_moisture", "temperature", "humidity"],
  },
  {
    key: "forest_fire",
    node: "FOREST_01",
    alias: "NODE_02",
    name: "Forest Fire",
    iconText: "🔥",
    color: "#ff5b35",
    latitude: 11.4102,
    longitude: 76.695,
    description: "Forest temperature, smoke, flame & gas monitoring",
    parameters: ["temperature", "humidity", "smoke", "gas", "wind_speed"],
  },
  {
    key: "air_pollution",
    node: "CITY_01",
    alias: "NODE_03",
    name: "Air Pollution",
    iconText: "🌫️",
    color: "#facc15",
    latitude: 13.0827,
    longitude: 80.2707,
    description: "Urban particulate & toxic gas concentration monitoring",
    parameters: ["pm25", "pm10", "co", "no2", "temperature", "humidity"],
  },
  {
    key: "extreme_heat",
    node: "HEAT_01",
    alias: "NODE_04",
    name: "Extreme Heat",
    iconText: "🌡️",
    color: "#fb923c",
    latitude: 12.9716,
    longitude: 77.5946,
    description: "Thermal stress, heat index & solar radiation monitoring",
    parameters: ["temperature", "humidity", "heat_index", "solar_radiation"],
  },
  {
    key: "landslide",
    node: "HILL_01",
    alias: "NODE_05",
    name: "Landslide",
    iconText: "⛰️",
    color: "#a78bfa",
    latitude: 11.665,
    longitude: 76.625,
    description: "Slope saturation, vibration, ground tilt & rainfall monitoring",
    parameters: ["soil_moisture", "rainfall", "vibration", "soil_tilt", "temperature"],
  },
  {
    key: "chemical_leak",
    node: "INDUSTRY_01",
    alias: "NODE_06",
    name: "Chemical Leak",
    iconText: "☣️",
    color: "#d8b4fe",
    latitude: 11.58,
    longitude: 79.5,
    description: "Industrial hazardous gas, VOC & CO leak detection",
    parameters: ["gas", "voc", "co", "temperature", "humidity"],
  },
  {
    key: "water_quality",
    node: "WATER_01",
    alias: "NODE_07",
    name: "Water Quality",
    iconText: "💧",
    color: "#38bdf8",
    latitude: 10.98,
    longitude: 76.95,
    description: "pH, turbidity, TDS & dissolved oxygen water monitoring",
    parameters: ["ph", "turbidity", "tds", "temperature", "dissolved_oxygen"],
  },
];

const NODE_ALIAS_MAP = {
  NODE_01: "RIVER_01",
  RIVER_01: "RIVER_01",
  NODE_02: "FOREST_01",
  FOREST_01: "FOREST_01",
  NODE_03: "CITY_01",
  CITY_01: "CITY_01",
  NODE_04: "HEAT_01",
  HEAT_01: "HEAT_01",
  NODE_05: "HILL_01",
  HILL_01: "HILL_01",
  NODE_06: "INDUSTRY_01",
  INDUSTRY_01: "INDUSTRY_01",
  NODE_07: "WATER_01",
  WATER_01: "WATER_01",
};

const HAZARD_ALIAS_MAP = {
  flood: "flood",
  river: "flood",
  forest_fire: "forest_fire",
  fire: "forest_fire",
  wildfire: "forest_fire",
  air_pollution: "air_pollution",
  air: "air_pollution",
  extreme_heat: "extreme_heat",
  heat: "extreme_heat",
  landslide: "landslide",
  slope: "landslide",
  chemical_leak: "chemical_leak",
  chemical: "chemical_leak",
  gas_leak: "chemical_leak",
  water_quality: "water_quality",
  water: "water_quality",
};

export function normalizeNodeId(nodeId, hazard) {
  if (nodeId) {
    const clean = String(nodeId).trim().toUpperCase().replace(/[\s-]+/g, "_");
    if (NODE_ALIAS_MAP[clean]) return NODE_ALIAS_MAP[clean];
    return clean;
  }
  const h = normalizeHazard(hazard);
  const found = SEVEN_NODES.find((item) => item.key === h);
  return found ? found.node : "NODE_01";
}

export function normalizeHazard(value) {
  if (!value) return "";
  const clean = String(value).toLowerCase().trim().replace(/[\s-]+/g, "_");
  return HAZARD_ALIAS_MAP[clean] || clean;
}

export function getHazardMeta(keyOrNode) {
  const normNode = normalizeNodeId(keyOrNode, null);
  const byNode = SEVEN_NODES.find((h) => h.node === normNode);
  if (byNode) return byNode;
  const normHaz = normalizeHazard(keyOrNode);
  return SEVEN_NODES.find((h) => h.key === normHaz) || null;
}

export function getSeverityFromRisk(risk) {
  const val = Number(risk || 0);
  if (val >= 80) return "CRITICAL";
  if (val >= 60) return "HIGH";
  if (val >= 35) return "WARNING";
  return "SAFE";
}

export function getRiskColorClass(risk) {
  const val = Number(risk || 0);
  if (val >= 80) return "critical";
  if (val >= 60) return "high";
  if (val >= 35) return "warning";
  return "safe";
}

export function formatParameterUnit(name) {
  const units = {
    temperature: "°C",
    water_temperature: "°C",
    heat_index: "°C",
    humidity: "%",
    soil_moisture: "%",
    rainfall: "mm",
    water_level: "cm",
    smoke: "ppm",
    gas: "ppm",
    co: "ppm",
    no2: "ppb",
    voc: "ppb",
    pm25: "µg/m³",
    pm10: "µg/m³",
    wind_speed: "km/h",
    solar_radiation: "W/m²",
    vibration: "mm/s",
    soil_tilt: "°",
    ph: "pH",
    turbidity: "NTU",
    tds: "ppm",
    dissolved_oxygen: "mg/L",
  };
  return units[name] || "";
}
