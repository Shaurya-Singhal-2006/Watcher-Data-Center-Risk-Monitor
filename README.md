# Watcher

**Data-center infrastructure monitoring with explainable risk scoring.**

Watcher brings historical telemetry, a live fleet simulation, and real sensor feeds into one operational dashboard. It highlights emerging conditions, tracks server health, visualizes fleet trends, and provides AI-assisted assessments with a local heuristic fallback.

## Contents

- [Capabilities](#capabilities)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Production build](#run-a-production-build)
- [Dashboard guide](#use-the-dashboard)
- [CSV format](#csv-format)
- [Real sensor integrations](#connect-real-sensors)
- [Configuration](#configuration)
- [AI providers](#ai-providers)
- [Architecture](#architecture)
- [Data handling](#data-handling)
- [Troubleshooting](#troubleshooting)

## Capabilities

- Monitor a 24-server live simulation, starting in a recovered state, and inject faults to explore how risk changes.
- Load the included 240-reading demo or 7,200-reading enterprise dataset, upload a CSV, and replay readings over time.
- Connect sensor data through HTTP, MQTT, or SNMP using JSON, XML, or Protobuf payloads.
- Compare all servers on a shared chart, or inspect an individual server and its CPU, memory, temperature, and latency history.
- Review a composite risk score, explainable score breakdown, health status, active incidents, priority queue, and time-to-critical estimate.
- Run AI assessments on a schedule or on demand. Each assessment presents three distinct response paths—containment, diagnosis, and recovery/prevention—plus verification checks. When a provider key is unavailable, the local risk heuristic provides the same plan structure.
- Search, filter, sort, and paginate telemetry readings.

## Requirements

- Node.js 18 or newer
- npm

## Quick start

Run these commands from the project directory.

### Windows PowerShell

```powershell
npm.cmd install
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd run dev
```

### macOS or Linux

```bash
npm install
[ -f .env ] || cp .env.example .env
npm run dev
```

Open the Vite URL printed in the terminal. It is usually `http://127.0.0.1:5173`. The development command starts both the React frontend and the local Node.js service. By default, the service listens on port `3001` and the sensor gateway listens on port `3002`.

The `.env` file is optional for the simulation and local risk engine. Add credentials or sensor connector settings there when needed. Keep `.env` private; it is excluded from Git.

## Run a production build

```bash
npm run build
npm start
```

Open `http://127.0.0.1:3001`. `npm start` serves the built frontend and starts the local API and sensor gateway. Build output is written to `dist/`.

## Available commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite development server and local API/sensor services. |
| `npm run build` | Create the optimized production frontend in `dist/`. |
| `npm start` | Serve the production build and run the local services. Run `npm run build` first. |
| `npm run preview` | Preview the built frontend with Vite. Use `npm start` when the API and sensor gateway are also needed. |

## Use the dashboard

1. Choose **Launch live simulation**, upload a CSV, or load one of the included datasets.
2. In live simulation, use the scenario controls to inject a fault or return the fleet to a recovered state. Adjust the telemetry interval or pause the stream from the toolbar.
3. In the graph, choose **All servers** to compare a selected metric across the fleet, or select a server to inspect its metric history.
4. Select a server card, incident, or timeline entry to focus the dashboard on that node.
5. Configure the AI provider and assessment interval from **AI settings**. Assessments can also be started manually.

The 10-second AI assessment interval is the default and can be changed in the dashboard. Live simulation updates are controlled separately by the interval selector.

## CSV format

CSV files should include a timestamp, a server identifier, and telemetry columns. The dashboard’s upload prompt lists the expected headers:

```csv
timestamp,server_id,cpu,memory,temperature,disk,network,latency,fan_speed,power
2026-09-26T10:30:00Z,RACK-01-SERVER-01,54,62,47,71,680,12,2400,68
```

Use consistent units for each metric across your data source. CPU, memory, disk, and power are percentages; temperature is in °C, latency in milliseconds, and fan speed in RPM. Network values should use one consistent unit throughout a dataset.

## Connect real sensors

Start the app, open **Sensor setup**, then choose **Open real sensor dashboard**. The frontend polls the local gateway every second and sends incoming readings through the same dashboard views and risk engine as simulation data.

### HTTP gateway

The gateway accepts `POST` requests at `http://127.0.0.1:3002/telemetry` (the `/ingest` path is also supported). Send one JSON record or an array of records:

```json
{
  "serverId": "RACK-01-SERVER-01",
  "timestamp": "2026-09-26T10:30:00Z",
  "cpu": 54,
  "memory": 62,
  "temperature": 47,
  "disk": 71,
  "network": 680,
  "latency": 12,
  "fanSpeed": 2400,
  "power": 68
}
```

Example with `curl`:

```bash
curl -X POST http://127.0.0.1:3002/telemetry \
  -H "Content-Type: application/json" \
  --data '{"serverId":"RACK-01-SERVER-01","cpu":54,"memory":62,"temperature":47,"latency":12}'
```

Each record must identify its server with `serverId`, `server_id`, `server`, `hostname`, `host`, `deviceId`, `device_id`, or `name`. Timestamps are optional; the gateway uses the current time when one is omitted. Missing metrics retain that server’s previous reading, or start at zero if the server is new.

The gateway accepts common aliases, including `cpu_usage`, `memory_usage`, `temp`, `temperature_c`, `disk_usage`, `latency_ms`, `fan_speed`, and `power_usage`. A nested `metrics` object is supported. JSON payloads can be a record array or use a `readings`, `records`, or `data` array, or wrap one record in a `data` or `telemetry` object.

Supported HTTP content types:

| Format | Content type |
| --- | --- |
| JSON | `application/json` |
| XML | `application/xml` |
| Protobuf | `application/x-protobuf` |

The gateway returns HTTP `202` with the number of accepted readings. Malformed payloads and records without a server identifier return an error response.

### MQTT

Set `MQTT_URL` and `MQTT_TOPIC` in `.env` to enable the subscriber. Optional broker credentials use `MQTT_USERNAME` and `MQTT_PASSWORD`. Set `MQTT_FORMAT` to `json`, `xml`, or `protobuf`. Readings received from the configured topic enter the same sensor pipeline as HTTP data.

### SNMP

Set `SNMP_TARGETS_JSON` to an array of polling targets. Each target needs a host, server ID, and an OID map for the telemetry values available on that device:

```env
SNMP_TARGETS_JSON=[{"host":"10.0.1.24","serverId":"RACK-01-SERVER-01","community":"monitor","version":"2c","intervalMs":1000,"oids":{"cpu":"1.3.6.1.4.1.99999.1.1","temperature":"1.3.6.1.4.1.99999.1.2","fanSpeed":"1.3.6.1.4.1.99999.1.3"}}]
```

The example OIDs are placeholders. Replace them with OIDs from the device or BMC vendor’s MIB. Polling is limited to intervals of one second or longer. Watcher supports SNMP v1 and v2c; use an isolated, trusted network for these community-based protocols.

### Protobuf

Set `PROTO_SCHEMA_FILE` and `PROTO_MESSAGE_TYPE` in `.env` to point to the schema and message type used by your payload. Schema paths are resolved relative to the project directory. Protobuf messages should use the same server and metric field names, or supported aliases, as the JSON example.

## Configuration

Copy `.env.example` to `.env` if you do not already have a local environment file. Restart `npm run dev` or `npm start` after changing server-side settings.

| Variable | Default | Description |
| --- | --- | --- |
| `GROQ_API_KEY` | Empty | Groq key used by the server-side AI proxy. |
| `WATCHER_API_PORT` | `3001` | Local API and production web server port. |
| `SENSOR_BRIDGE_HOST` | `127.0.0.1` | Network interface used by the sensor gateway. |
| `SENSOR_BRIDGE_PORT` | `3002` | HTTP sensor ingest port. |
| `WATCHER_INGEST_TOKEN` | Empty | Optional bearer token required for sensor ingestion. Set this before exposing the gateway to another machine. |
| `MQTT_URL` | Empty | MQTT broker URL. Leave empty to disable MQTT. |
| `MQTT_TOPIC` | `datacenter/+/telemetry` | MQTT topic to subscribe to. |
| `MQTT_USERNAME` / `MQTT_PASSWORD` | Empty | Optional MQTT credentials. |
| `MQTT_FORMAT` | `json` | MQTT payload format: `json`, `xml`, or `protobuf`. |
| `SNMP_TARGETS_JSON` | `[]` | JSON array of SNMP targets and metric OIDs. |
| `PROTO_SCHEMA_FILE` | Empty | Project-relative Protobuf schema path. |
| `PROTO_MESSAGE_TYPE` | Empty | Protobuf message type to decode. |

### Remote sensor networks

The gateway binds to localhost by default. To accept pushes from another machine, configure `SENSOR_BRIDGE_HOST=0.0.0.0`, set a strong `WATCHER_INGEST_TOKEN`, and allow the configured gateway port through the host firewall only for the sensor network. Send the token as `Authorization: Bearer <token>`. Do not expose the gateway without a token.

## AI providers

- **Groq:** Put `GROQ_API_KEY` in `.env`. Watcher sends requests through its local proxy, so the key is not included in the frontend bundle. Restart the app after changing the key.
- **Gemini and OpenRouter:** Enter the provider key in **AI settings**. These keys are kept in the current browser tab’s session storage.
- **Local fallback:** If a provider key is unavailable or an AI request fails, Watcher can still provide assessments using its local risk heuristic.

Provider and model preferences are saved in the browser. The assessment interval and targeting strategy are configurable in the dashboard. Each result includes a severity, confidence, first recommendation, three response options with expected outcomes and trade-offs, and a verification checklist. Treat generated actions as suggestions and validate them against current telemetry and your site runbooks before applying changes.

## Architecture

| Path | Responsibility |
| --- | --- |
| `src/App.jsx` | React dashboard, interactions, visualizations, and telemetry views. |
| `src/styles.css` | Layout, responsive styling, colors, and motion effects. |
| `server.cjs` | Local API, Groq proxy, HTTP sensor gateway, MQTT subscriber, and SNMP polling. |
| `ai.js` | AI provider integrations, structured response plans, and local assessment fallback. |
| `riskEngine.js` | Health evaluation, anomaly analysis, risk scoring, and predictive estimates. |
| `csvManager.js` | CSV validation, normalization, sample data, and dataset loading. |
| `dev.mjs` | Starts the frontend and local services together for development. |

## Data handling

Sensor readings are held in memory by the running server. The gateway keeps up to 10,000 recent sensor events; restarting the server clears this buffer. Uploaded CSV data is processed in the browser for the active session. Watcher does not provide a persistent database.

## Troubleshooting

- **The page does not open:** Check the Vite URL printed by `npm run dev`; if port `5173` is occupied, Vite may choose another port.
- **The frontend cannot reach the local API:** Ensure the API service started and port `3001` is available. During development, Vite’s API proxy also targets port `3001`; if you change `WATCHER_API_PORT`, update the proxy target in `vite.config.js` to match.
- **A sensor push is rejected:** Verify the HTTP method, gateway URL, content type, server identifier, numeric metric values, and bearer token if configured.
- **No real readings appear:** Confirm that the sensor feed is active in the dashboard and that the gateway, MQTT broker, or SNMP target is reachable.
- **AI uses the local fallback:** Add a valid provider key and confirm network access. For Groq, restart the app after editing `.env`.
