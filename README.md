# SMART INDIA HACKATHON 2026

# Problem Statement ID – SIH26178

# Problem Statement Title- 
  A resilient, AI-powered environmental monitoring network
that provides early detection, localized intelligence, and
actionable alerts for floods, forest fires, pollution events,
and other environmental hazards common in India, enabling
authorities and communities to shift from reactive disaster
response to proactive risk prevention.

# Theme - Disaster Management

# PS Category - Hardware

# Team ID- 164865

# Team Name - IntelliX Titans 


# 🌍 ENVIGUARD AI

### Environmental Intelligence & Multi-Hazard Early Warning Platform

> **From Sensor Signals to Early Action.**

ENVIGUARD AI is a multi-hazard environmental intelligence platform designed to transform distributed environmental sensor data into real-time monitoring, risk analysis, event detection, visualization, and early-warning information.

The platform combines a web-based command center, environmental sensor network, backend APIs, live geospatial visualization, event and alert management, AI-assisted analysis, and a sensor-data simulator.

---

## 🚨 Problem Statement

Environmental hazards such as:

- Floods
- Forest fires
- Extreme heat
- Air pollution
- Water-quality degradation
- Chemical leaks
- Other environmental anomalies

can develop rapidly and affect communities, infrastructure, industries, and ecosystems.

Traditional monitoring systems may operate as separate systems for individual hazards. This can make it difficult to obtain a unified view of environmental conditions and respond quickly when multiple hazards occur simultaneously.

ENVIGUARD AI addresses this problem by creating a unified environmental intelligence layer that can collect, process, visualize, and analyze data from multiple environmental sensors.

---

# 💡 Our Solution

ENVIGUARD AI provides a centralized platform where environmental data can move through the following pipeline:

```text
Environmental Sensors
        ↓
Sensor Data
        ↓
ENVIGUARD FastAPI Backend
        ↓
Data Processing & Risk Analysis
        ↓
Event Detection
        ↓
Alert Generation
        ↓
React Command Center
        ↓
Live Map / Analytics / AI Analyst
        ↓
Early Warning & Decision Support
```

The goal is to convert raw environmental measurements into information that can support faster awareness and response.

---

# 🎯 Objectives

The major objectives of ENVIGUARD AI are:

1. Monitor environmental conditions continuously.
2. Support multiple environmental hazards through a single platform.
3. Collect and process distributed sensor information.
4. Detect abnormal environmental conditions.
5. Generate environmental events.
6. Identify high-risk and critical conditions.
7. Visualize sensor nodes geographically.
8. Provide real-time environmental information through a web dashboard.
9. Provide AI-assisted environmental analysis.
10. Provide alerts and decision-support information.
11. Support simulated sensor data for development and demonstration.
12. Create an extensible architecture for future IoT sensor integration.

---

# 🌐 Supported Environmental Hazards

ENVIGUARD is designed around a multi-hazard environmental monitoring architecture.

### 🌊 Flood Monitoring

Monitors environmental parameters that can indicate increasing flood risk.

Potential inputs include:

- Rainfall
- Water level
- Flow conditions
- Soil moisture
- Weather information

---

### 🔥 Forest Fire Monitoring

Supports monitoring of environmental conditions associated with wildfire risk.

Potential inputs include:

- Temperature
- Humidity
- Smoke
- Gas concentration
- Fire-related sensor signals

---

### 🌡️ Extreme Heat Monitoring

Monitors temperature-related environmental conditions.

Potential parameters include:

- Temperature
- Humidity
- Heat index
- Environmental trends

---

### 🌫️ Air Pollution Monitoring

Supports monitoring of air-quality parameters such as:

- PM2.5
- PM10
- CO
- CO₂
- NO₂
- Other pollutant measurements

---

### 💧 Water Quality Monitoring

Supports environmental monitoring of water conditions.

Potential parameters include:

- pH
- Turbidity
- Temperature
- Dissolved oxygen
- Conductivity
- Other water-quality measurements

---

### ☣️ Chemical Leak Monitoring

Supports detection of abnormal chemical or gas concentrations.

Potential parameters include:

- Gas concentration
- Toxic-gas sensors
- VOC measurements
- Chemical concentration

---

### 🌍 Multi-Hazard Environmental Monitoring

The architecture allows multiple hazard types to be monitored through a common platform instead of requiring separate dashboards for every hazard.

---

# 🧠 ENVIGUARD Intelligence Architecture

The system is divided into several major layers.

```text
┌──────────────────────────────────────────────┐
│              ENVIRONMENTAL WORLD             │
│                                              │
│  Flood • Fire • Heat • Air • Water • Gas     │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────┐
│             SENSOR / DATA LAYER              │
│                                              │
│ Environmental Sensor Nodes                   │
│ IoT Devices                                  │
│ Simulated Sensor Data                        │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────┐
│              BACKEND API LAYER               │
│                                              │
│ FastAPI                                      │
│ Data Processing                              │
│ Event Processing                             │
│ Alert Processing                             │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────┐
│              INTELLIGENCE LAYER              │
│                                              │
│ Risk Analysis                                │
│ Event Detection                              │
│ Hazard Classification                        │
│ AI-assisted Analysis                         │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────┐
│             VISUALIZATION LAYER              │
│                                              │
│ Command Center                               │
│ Live Environmental Map                       │
│ Events                                       │
│ Alerts                                       │
│ Analytics                                    │
│ AI Analyst                                   │
│ Reports                                      │
└──────────────────────────────────────────────┘
```

---

# 🖥️ Main Dashboard

The ENVIGUARD command center provides a centralized interface for environmental intelligence.

The dashboard is designed to provide:

- System status
- Environmental overview
- Sensor information
- Hazard information
- Event information
- Alert information
- Risk information
- Navigation to monitoring modules

---

# 🗺️ Live Environmental Map

The Live Map provides geographic visualization of environmental sensor nodes.

The map architecture is built using:

- React
- React Leaflet
- Leaflet
- OpenStreetMap map tiles

The map is intended to display:

- Sensor locations
- Hazard type
- Sensor status
- Risk level
- Environmental events
- Geographic distribution of monitored nodes

Conceptually:

```text
                    ENVIGUARD LIVE MAP

              ┌─────────────────────────┐
              │                         │
              │      🟢 Sensor Node     │
              │                         │
              │             🔴 High     │
              │              Risk       │
              │                         │
              │   🟡 Warning            │
              │                         │
              └─────────────────────────┘
```

---

# 📡 Sensor Network

ENVIGUARD is designed to support distributed environmental sensor nodes.

Each node can represent an environmental monitoring location.

A sensor node can contain information such as:

```text
Node ID
Location
Latitude
Longitude
Hazard Type
Sensor Values
Risk Level
Status
Timestamp
```

The architecture can be extended to physical IoT devices such as:

- ESP32
- ESP8266
- Arduino-based sensor nodes
- Environmental sensors
- Gas sensors
- Temperature/humidity sensors
- Water-quality sensors
- Rainfall sensors
- Air-quality sensors

---

# 📊 Event Intelligence

Environmental events represent detected environmental conditions that require attention.

Examples:

```text
Flood Risk Increased
Temperature Threshold Exceeded
Air Quality Degraded
Water Quality Anomaly
Chemical Concentration Increased
Forest Fire Risk Increased
```

The Events module provides a centralized view of detected environmental events.

Events can contain information such as:

- Event type
- Hazard
- Node
- Severity
- Risk
- Timestamp
- Status

---

# 🚨 Alert Management

ENVIGUARD can convert detected high-risk conditions into alerts.

The alert system is intended to help users identify:

- Critical environmental conditions
- High-risk nodes
- Newly detected events
- Environmental anomalies

Typical severity categories include:

```text
LOW
MEDIUM
HIGH
CRITICAL
```

This allows operators to quickly identify situations that require attention.

---

# 🤖 AI Analyst

The AI Analyst module provides an intelligence layer over environmental data.

The purpose of the AI Analyst is to help transform environmental observations into understandable information.

Possible analysis includes:

- Current environmental condition
- Detected anomalies
- Risk interpretation
- Hazard identification
- Trend analysis
- Recommended monitoring actions

The AI layer is designed to become more advanced as additional historical sensor data and trained models are integrated.

---

# 📈 Analytics

The Analytics module provides a higher-level view of environmental information.

Potential analytical outputs include:

- Sensor trends
- Hazard distribution
- Risk trends
- Event frequency
- Environmental measurements
- Historical comparisons
- Node-level analysis

Analytics can help identify patterns that are difficult to see from individual sensor readings.

---

# 🧪 Sensor Simulator

ENVIGUARD includes a simulator for generating environmental sensor data during development and demonstration.

The simulator allows the system to be tested without requiring every physical sensor to be connected.

The simulator can be used to reproduce conditions such as:

```text
Normal Condition
       ↓
Environmental Change
       ↓
Threshold Crossing
       ↓
Risk Increase
       ↓
Event Generation
       ↓
Alert
```

This is useful for:

- Development
- Testing
- Demonstrations
- UI validation
- Backend testing
- Hackathon presentations
- Future model testing

---

# ⚙️ Technology Stack

## Frontend

The ENVIGUARD frontend is built using:

- React
- Vite
- JavaScript / JSX
- CSS
- React Leaflet
- Leaflet
- Axios/API communication

---

## Backend

The backend architecture uses:

- Python
- FastAPI
- REST APIs
- JSON-based data exchange

The backend acts as the communication layer between sensor/data sources and the frontend.

---

## Mapping

The geospatial visualization layer uses:

- Leaflet
- React Leaflet
- OpenStreetMap

---

## Simulator

The development simulator uses:

- Python

It is used to generate environmental sensor information for testing and demonstration.

---

# 📁 Project Structure

The current project is organized approximately as follows:

```text
ENVIGUARD/
│
├── backend/
│   └── FastAPI backend files
│
├── frontend/
│   ├── public/
│   │
│   ├── src/
│   │   ├── assets/
│   │   ├── services/
│   │   │
│   │   ├── AnalystPage.jsx
│   │   ├── AnalystPage.css
│   │   ├── App.jsx
│   │   ├── App.css
│   │   ├── EventsPage.jsx
│   │   ├── EventsPage.css
│   │   ├── LiveMap.jsx
│   │   ├── LiveMap.css
│   │   ├── api.js
│   │   ├── index.css
│   │   └── main.jsx
│   │
│   ├── package.json
│   ├── vite.config.js
│   └── index.html
│
├── simulator/
│   └── simulator.py
│
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

---

# 🔄 Data Flow

The overall ENVIGUARD data flow is:

```text
Environmental Sensors
        │
        ▼
   Sensor Readings
        │
        ▼
     Backend API
        │
        ├──────────────► Event Detection
        │
        ├──────────────► Risk Analysis
        │
        ├──────────────► Alert Generation
        │
        └──────────────► Sensor Status
                              │
                              ▼
                       React Frontend
                              │
          ┌───────────────────┼───────────────────┐
          ▼                   ▼                   ▼
      Live Map             Events              Alerts
          │                   │                   │
          └───────────────────┼───────────────────┘
                              ▼
                        AI Analyst
                              │
                              ▼
                         Analytics
```

---

# 🔌 API Communication

The frontend communicates with the ENVIGUARD backend through HTTP API requests.

The frontend contains a centralized API configuration:

```text
frontend/src/api.js
```

This allows frontend components to communicate with the backend without hardcoding the backend address throughout the application.

Typical data requests include:

```text
/sensor-data
/events
/alerts
```

The exact API routes can be extended as the backend evolves.

---

# 🌱 Environment Configuration

The frontend can use environment variables for the backend URL.

Example:

```env
VITE_API_BASE_URL=https://your-backend-url
```

For local development, the backend may run on a local address such as:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000
```

For production deployment, replace this with the deployed FastAPI backend URL.

> Never commit private API keys, passwords, tokens, database credentials, or other secrets to GitHub.

---

# 🚀 Installation

## 1. Clone the Repository

```bash
git clone https://github.com/Stewartsson/ENVIGUARD.git
```

Move into the project:

```bash
cd ENVIGUARD
```

---

# 💻 Frontend Setup

Move into the frontend:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

The Vite development server will display the local URL in the terminal.

---

# 🏗️ Frontend Production Build

From the frontend directory:

```bash
npm run build
```

A successful build produces the production files inside:

```text
frontend/dist/
```

To preview the production build locally:

```bash
npm run preview
```

---

# 🐍 Backend Setup

Move into the backend directory:

```bash
cd backend
```

Create a Python virtual environment:

```bash
python -m venv venv
```

Activate it on Windows:

```bash
venv\Scripts\activate
```

Activate it on Linux/macOS:

```bash
source venv/bin/activate
```

Install the backend dependencies according to the backend dependency file included in the project.

Then start the FastAPI application using the project's configured entry point.

A typical FastAPI development command is:

```bash
uvicorn main:app --reload
```

The exact command should match the backend entry file used in the deployment configuration.

---

# 🧪 Running the Simulator

Move into the simulator directory:

```bash
cd simulator
```

Run:

```bash
python simulator.py
```

The simulator can be used to generate environmental data for testing the ENVIGUARD pipeline.

---

# 🔧 Development Workflow

A typical development workflow is:

```text
1. Start FastAPI backend
        ↓
2. Start sensor simulator
        ↓
3. Start React frontend
        ↓
4. Open ENVIGUARD dashboard
        ↓
5. Verify API communication
        ↓
6. Verify sensor data
        ↓
7. Verify Live Map
        ↓
8. Verify Events
        ↓
9. Verify Alerts
        ↓
10. Verify AI Analyst / Analytics
```

---

# 🧭 Main Application Modules

| Module | Purpose |
|---|---|
| Command Center | Central environmental overview |
| Live Map | Geographic sensor visualization |
| Node Network | Environmental node monitoring |
| Events | Environmental event management |
| AI Analyst | AI-assisted environmental analysis |
| Analytics | Environmental data analysis |
| Alerts | Risk and warning information |
| Reports | Environmental reporting |

---

# 🛡️ Safety & Security

ENVIGUARD is designed with a security-aware architecture.

Important practices include:

- Do not commit `.env` files containing secrets.
- Do not expose API keys in frontend source code.
- Use environment variables for deployment configuration.
- Validate incoming sensor data.
- Validate API inputs.
- Apply authentication and authorization before production deployment where required.
- Use HTTPS for production services.
- Protect backend endpoints from unauthorized access.
- Avoid storing sensitive credentials in Git.

---

# 📡 Future Hardware Integration

ENVIGUARD can be extended from simulated data to real IoT sensor networks.

A possible deployment architecture is:

```text
Environmental Sensor
        ↓
ESP32 / IoT Node
        ↓
Wi-Fi / LoRa / Cellular
        ↓
Internet / IoT Gateway
        ↓
ENVIGUARD Backend
        ↓
Risk & Event Engine
        ↓
ENVIGUARD Dashboard
```

Possible future sensors include:

- Temperature sensors
- Humidity sensors
- Rain sensors
- Water-level sensors
- Gas sensors
- Smoke sensors
- Air-quality sensors
- Soil-moisture sensors
- Water-quality sensors

---

# 🧠 Future AI Capabilities

Future versions of ENVIGUARD can integrate trained machine-learning models for:

### Predictive Risk Analysis

Predict the probability of an environmental hazard based on:

- Historical sensor readings
- Weather conditions
- Geographic information
- Time-series trends

### Anomaly Detection

Identify unusual sensor behavior automatically.

### Hazard Forecasting

Predict the possibility of:

- Flood events
- Fire risk
- Heat events
- Air-quality deterioration
- Water-quality anomalies
- Chemical leak conditions

### Multi-Hazard Correlation

Combine multiple environmental signals to identify complex environmental situations.

For example:

```text
High Temperature
       +
Low Humidity
       +
Smoke Increase
       +
Wind Increase
       ↓
Elevated Fire Risk
```

---

# 🌍 Real-World Applications

ENVIGUARD can be adapted for:

- Smart cities
- Disaster management
- Industrial safety
- Environmental monitoring
- Forest monitoring
- Water-resource management
- Pollution monitoring
- Industrial zones
- Coastal monitoring
- Agricultural regions
- Infrastructure monitoring
- Emergency response systems

---

# 🏭 Industrial Applications

The platform can support industrial environments by monitoring:

- Gas leakage
- Air quality
- Temperature
- Chemical exposure
- Water contamination
- Fire risk
- Environmental compliance indicators

The system can provide a centralized environmental view for industrial operators.

---

# 🏙️ Smart City Applications

A city-scale deployment can use distributed sensor nodes across:

```text
Residential Areas
       +
Industrial Areas
       +
Water Bodies
       +
Road Networks
       +
Forest / Green Zones
       +
Flood-Prone Areas
       ↓
ENVIGUARD
```

This creates a centralized environmental intelligence network.

---

# 🌐 Deployment Architecture

A production deployment can follow this architecture:

```text
                  INTERNET
                     │
          ┌──────────┴──────────┐
          │                     │
          ▼                     ▼
      IoT Sensors          Web Browser
          │                     │
          ▼                     │
      IoT Gateway               │
          │                     │
          └──────────┬──────────┘
                     ▼
              FastAPI Backend
                     │
          ┌──────────┼──────────┐
          ▼          ▼          ▼
       Sensors     Events      Alerts
          │          │          │
          └──────────┼──────────┘
                     ▼
             Intelligence Layer
                     │
                     ▼
              React Frontend
                     │
        ┌────────────┼────────────┐
        ▼            ▼            ▼
     Live Map     Analytics    AI Analyst
```

---

# ☁️ Deployment

The frontend can be deployed using a static web hosting platform such as Render.

Example production frontend:

```text
https://enviguard-frontend.onrender.com
```

The backend should be deployed separately as a FastAPI service.

The production frontend must point to the deployed backend using:

```env
VITE_API_BASE_URL=<YOUR_DEPLOYED_BACKEND_URL>
```

After changing Vite environment variables, rebuild the frontend:

```bash
npm run build
```

---

# 🧰 Development Tools

Recommended tools:

- Visual Studio Code
- Git
- GitHub
- Node.js
- npm
- Python
- FastAPI
- Vite
- React
- Leaflet
- React Leaflet

---

# 🧑‍💻 Git Workflow

After making changes:

```bash
git status
```

Add the required files:

```bash
git add .
```

Commit:

```bash
git commit -m "Update ENVIGUARD"
```

Push:

```bash
git push origin main
```

Check the remote repository:

```bash
git status
```

---

# 🧪 Testing Checklist

Before deployment, verify:

### Frontend

- [ ] Dashboard loads
- [ ] Navigation works
- [ ] Live Map loads
- [ ] Map tiles display correctly
- [ ] Events page loads
- [ ] AI Analyst loads
- [ ] Analytics loads
- [ ] Alerts loads
- [ ] Reports loads

### Backend

- [ ] FastAPI starts successfully
- [ ] API is reachable
- [ ] Sensor data endpoint works
- [ ] Events endpoint works
- [ ] Alerts endpoint works
- [ ] CORS is configured correctly
- [ ] Production URL is accessible

### Integration

- [ ] Frontend can reach backend
- [ ] Sensor data appears
- [ ] Events appear
- [ ] Alerts appear
- [ ] Map receives node information
- [ ] Simulator can generate test data

---

# ⚠️ Troubleshooting

## Frontend shows "API Offline"

Check:

```text
1. Is the backend running?
2. Is VITE_API_BASE_URL correct?
3. Is the backend URL publicly accessible?
4. Is CORS configured?
5. Are the API endpoints correct?
6. Check browser DevTools → Network.
```

---

## API requests return 404

A `404` means the frontend is requesting a route that the backend does not expose at that URL.

Check the browser Network tab.

For example:

```text
/sensor-data
/events
/alerts
```

Verify that these routes exist in the deployed FastAPI backend.

---

## Map does not load

Check:

```text
1. Leaflet is installed.
2. React Leaflet is installed.
3. Leaflet CSS is imported.
4. The map container has a defined height.
5. The tile URL is reachable.
6. Browser console has no Leaflet errors.
```

---

## Production frontend cannot connect to local backend

A deployed frontend cannot normally access:

```text
http://127.0.0.1:8000
```

because `127.0.0.1` refers to the user's own computer.

Production deployment should use a publicly accessible backend URL.

---

# 📊 Example Environmental Intelligence Flow

Example:

```text
Temperature Sensor
        │
        ▼
38°C
        │
        ▼
Backend receives reading
        │
        ▼
Risk engine evaluates condition
        │
        ▼
Risk level increases
        │
        ▼
Environmental event generated
        │
        ▼
Alert generated
        │
        ▼
Dashboard updated
        │
        ▼
Operator receives early warning
```

This same architecture can be extended to multiple environmental hazards.

---

# 🔮 Roadmap

Future development can include:

- [ ] Real ESP32 sensor integration
- [ ] LoRa-based sensor communication
- [ ] MQTT integration
- [ ] Real-time WebSocket updates
- [ ] Historical database
- [ ] Advanced anomaly detection
- [ ] Machine-learning prediction models
- [ ] Automated hazard forecasting
- [ ] Satellite/weather data integration
- [ ] Advanced geospatial risk layers
- [ ] Mobile application
- [ ] SMS alerts
- [ ] Email alerts
- [ ] WhatsApp/notification integration
- [ ] Role-based access control
- [ ] Advanced reporting
- [ ] Cloud-scale deployment

---

# 📜 Project Status

ENVIGUARD is an actively developed prototype for multi-hazard environmental intelligence and early-warning applications.

The architecture is designed to evolve from:

```text
Prototype
   ↓
Sensor Simulation
   ↓
IoT Integration
   ↓
Real-Time Monitoring
   ↓
AI-Based Prediction
   ↓
Large-Scale Environmental Intelligence Platform
```

---

# 🤝 Contribution

Contributions and improvements are welcome.

General workflow:

```bash
git clone https://github.com/Stewartsson/ENVIGUARD.git
cd ENVIGUARD
```

Create a new branch:

```bash
git checkout -b feature/new-feature
```

Make your changes, test them, and commit:

```bash
git add .
git commit -m "Add new feature"
```

Push the branch:

```bash
git push origin feature/new-feature
```

Then create a Pull Request on GitHub.

---

ENVIGUARD AI — Environmental Intelligence Platform

---

# 📄 License

This project is currently maintained as a project/prototype repository.

If a specific open-source license is added to the repository, this section should be updated accordingly.

---

# 🌍 ENVIGUARD AI

### From Sensor Signals to Early Action.

```text
SENSE → ANALYZE → PREDICT → ALERT → ACT
```

ENVIGUARD aims to transform environmental sensing into actionable intelligence for safer communities, industries, infrastructure, and ecosystems.
