# ENVIGUARD Hybrid Cloud, Firebase & LLM Integration

ENVIGUARD supports **real-time hybrid telemetry** across all 7 physical disaster nodes (`RIVER_01`/`NODE_01` Flood, `FOREST_01`/`NODE_02` Forest Fire, `CITY_01`/`NODE_03` Air Pollution, `HEAT_01`/`NODE_04` Extreme Heat, `HILL_01`/`NODE_05` Landslide, `INDUSTRY_01`/`NODE_06` Chemical Leak, `WATER_01`/`NODE_07` Water Quality).

## 1. Environment Variables (Render / Local `.env`)

Set these environment variables on your Render backend service:

- **Built-in LLM (Google Gemini 4 Hydrogen):**
  - `GEMINI_API_KEY` = your Google AI Studio Gemini API key
  - Optional: `GEMINI_MODEL` (defaults to `gemini-4-hydrogen`)
  - Note: If `GEMINI_API_KEY` is omitted, ENVIGUARD automatically falls back to its built-in deterministic multi-hazard edge reasoning engine.

- **Firebase Realtime Database Bridge:**
  - `FIREBASE_DATABASE_URL` = `https://envi-guard-default-rtdb.asia-southeast1.firebasedatabase.app`
  - `FIREBASE_CREDENTIALS_JSON` = full JSON string of your Firebase Service Account key (recommended on Render), **OR** place `firebase-credentials.json` inside `backend/`.

## 2. Supported Firebase RTDB Paths

The backend bridge listens simultaneously on:
- `/enviguard/sensors`
- `/nodes` (e.g. `/nodes/NODE_01` through `/nodes/NODE_07` or `RIVER_01`..`WATER_01`)
- `/sensors`

Hardware nodes can send nested `measurements: {...}` or flat sensor keys directly under the node object. Processed AI risk scores and early-warning predictions are synced back to `/ai_predictions/{node_id}` and broadcast live to the frontend via WebSocket (`/ws/live`).

## 3. Important Note
Never commit real `firebase-credentials.json` or `GEMINI_API_KEY` secrets to GitHub!
