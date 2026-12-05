# ENVIGUARD Firebase Integration & Persistent RTDB Storage

ENVIGUARD uses Firebase Realtime Database (`https://envi-guard-default-rtdb.asia-southeast1.firebasedatabase.app`) as its **real-time telemetry bus and persistent cloud database/report store** (fully compatible with the Firebase **Spark** plan without requiring Cloud Storage billing upgrades).

## 1. Realtime Database Architecture (8 Collections)

1. **`/hazards/{hazard_key}`** (`flood`, `forest_fire`, `air_pollution`, `extreme_heat`, `landslide`, `chemical_leak`, `water_quality`)
   - Live sensor packets from ESP32 hardware nodes (`sensors: { ... }`, `node: "RIVER_01"`, `last_update`).
   - Backend patches metadata only (`risk`, `severity`, `status`, `last_update`) so raw hardware `sensors` telemetry is preserved without echo loops.
2. **`/nodes/{node_id}`** (`RIVER_01`, `FOREST_01`, `CITY_01`, `HEAT_01`, `HILL_01`, `INDUSTRY_01`, `WATER_01`)
   - Canonical node state synced from backend (`updated_by: "enviguard_backend"`), surviving server restarts via `hydrate_from_firebase_on_startup()`.
3. **`/sensor_history/{node_id}/{push_key}`**
   - Append-only time-series telemetry history for charting and forecast trend persistence (automatically pruned to the latest 180 records per node).
4. **`/ai_predictions/{node_id}`**
   - AI risk score (`risk_score`), predicted 2h risk (`predicted_risk`), trend, contributing factors, and LLM/rule-based assessment.
5. **`/events/{event_key}`**
   - Detected warning/high/critical environmental hazard events persisted across deploys.
6. **`/alerts/{alert_key}`**
   - Generated early-warning and critical alerts persisted and hydrated on boot.
7. **`/reports/{report_key}`**
   - Generated multi-hazard environmental snapshot reports saved via `POST /api/reports` and retrieved via `GET /api/reports` + real-time frontend RTDB listener.
8. **`/system`**
   - Live platform heartbeat (`monitoring`, `status`, `last_update`, `storage_mode`).

## 2. Database Rules & Indexes (`database.rules.json`)

The project includes [`firebase.json`](../firebase.json) and [`database.rules.json`](../database.rules.json) defining `.indexOn` rules for `hazards`, `nodes`, `sensor_history/$node_id`, `events`, `alerts`, `ai_predictions`, and `reports`.

To apply rules via Firebase CLI:

```bash
firebase deploy --only database
```

Or copy the contents of [`database.rules.json`](../database.rules.json) directly into **Firebase Console -> Realtime Database -> Rules -> Publish**. Before production rollout with untrusted clients, replace open `.read`/`.write` rules with authenticated UID/device-token checks.

## 3. Backend Environment Variables (Render / Local)

- `FIREBASE_RTDB_URL` — Defaults to `https://envi-guard-default-rtdb.asia-southeast1.firebasedatabase.app`.
- `FIREBASE_CREDENTIALS_JSON` — Optional Firebase Admin SDK service-account JSON string (recommended for secure authenticated rules and SSE streaming; when omitted, ENVIGUARD uses the RTDB REST bridge automatically).
- `GEMINI_API_KEY` — Optional Gemini API key for LLM risk reasoning (`gemini_service.py` falls back cleanly to deterministic multi-hazard diagnostics when absent).
