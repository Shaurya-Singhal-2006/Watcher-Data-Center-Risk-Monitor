const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const sensorEvents = [];
let sensorSequence = 0;
let sensorLastSeen = null;
let mqttState = 'disabled';
let snmpPollErrors = 0;

const root = __dirname;
const envPath = path.join(root, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1] in process.env) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}

const port = Number(process.env.WATCHER_API_PORT || 3001);
const distRoot = path.join(root, 'dist');
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2'
};

function reply(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function proxyGroq(request, response) {
  if (request.method !== 'POST') return reply(response, 405, { error: 'Use POST for AI analysis.' });
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key || key === 'your_groq_api_key_here') {
    return reply(response, 503, { error: 'GROQ_API_KEY is missing. Add it to the local .env file and restart the app.' });
  }

  try {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 1024 * 1024) return reply(response, 413, { error: 'AI request is too large.' });
    }
    const parsed = JSON.parse(body || '{}');
    const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: parsed.model,
        messages: parsed.messages,
        temperature: parsed.temperature ?? 0.1,
        response_format: parsed.response_format ?? { type: 'json_object' }
      }),
      signal: AbortSignal.timeout(45000)
    });
    const text = await upstream.text();
    response.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/json',
      'Cache-Control': 'no-store'
    });
    response.end(text);
  } catch (error) {
    reply(response, 502, { error: `Groq request failed: ${error.message}` });
  }
}

function xmlRecords(xml) {
  const blocks = [...xml.matchAll(/<(reading|record|sample)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((match) => match[2]);
  const sources = blocks.length ? blocks : [xml];
  return sources.map((block) => {
    const record = {};
    for (const match of block.matchAll(/<([\w:.-]+)(?:\s[^>]*)?>([^<]*)<\/\1>/g)) {
      const key = match[1].split(':').at(-1).replace(/[-_](.)/g, (_, letter) => letter.toUpperCase());
      record[key] = match[2].trim().replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'");
    }
    return record;
  }).filter((record) => Object.keys(record).length > 0);
}

let protobufType;
function getProtobufType() {
  if (protobufType) return protobufType;
  const schemaFile = process.env.PROTO_SCHEMA_FILE?.trim();
  const messageName = process.env.PROTO_MESSAGE_TYPE?.trim();
  if (!schemaFile || !messageName) throw new Error('Set PROTO_SCHEMA_FILE and PROTO_MESSAGE_TYPE in .env to decode Protobuf sensors.');
  const protobuf = require('protobufjs');
  const schemaPath = path.resolve(root, schemaFile);
  const rootType = protobuf.loadSync(schemaPath);
  protobufType = rootType.lookupType(messageName);
  return protobufType;
}

function decodeProtobuf(buffer) {
  const type = getProtobufType();
  return type.toObject(type.decode(buffer), { longs: Number, enums: String, bytes: Buffer, defaults: true });
}

function unpackPayload(body, contentType, forcedFormat) {
  const format = (forcedFormat || contentType || '').toLowerCase();
  if (format.includes('protobuf') || format.includes('x-proto')) return [decodeProtobuf(body)];
  const text = body.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (format.includes('xml') || text.startsWith('<')) return xmlRecords(text);
  const payload = JSON.parse(text);
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.readings)) return payload.readings;
  if (Array.isArray(payload.records)) return payload.records;
  if (Array.isArray(payload.data)) return payload.data;
  if (payload.data && typeof payload.data === 'object') return [payload.data];
  if (payload.telemetry && typeof payload.telemetry === 'object') return [payload.telemetry];
  return [payload];
}

function normalizedSensorRecord(raw) {
  const metrics = raw.metrics && typeof raw.metrics === 'object' ? { ...raw, ...raw.metrics } : raw;
  const pick = (...keys) => { for (const key of keys) if (metrics[key] !== undefined && metrics[key] !== null && metrics[key] !== '') return metrics[key]; return undefined; };
  const serverId = String(pick('serverId', 'server_id', 'server', 'hostname', 'host', 'deviceId', 'device_id', 'name') || '').trim();
  if (!serverId) throw new Error('Every sensor record needs serverId/server_id, hostname, host, or deviceId.');
  const timestampRaw = pick('timestamp', 'time', 'observedAt', 'observed_at');
  const parsedTime = timestampRaw ? new Date(timestampRaw) : new Date();
  const timestamp = Number.isNaN(parsedTime.getTime()) ? new Date().toISOString() : parsedTime.toISOString();
  const aliases = {
    cpu: ['cpu', 'cpuUsage', 'cpu_usage', 'processor'],
    memory: ['memory', 'memoryUsage', 'memory_usage', 'mem', 'ram'],
    temperature: ['temperature', 'temp', 'temperatureC', 'temperature_c', 'inletTemp'],
    disk: ['disk', 'diskUsage', 'disk_usage', 'storage'],
    network: ['network', 'networkMbps', 'network_mbps', 'throughput'],
    latency: ['latency', 'latencyMs', 'latency_ms', 'responseTime'],
    fanSpeed: ['fanSpeed', 'fan_speed', 'fanRpm', 'fan_rpm'],
    power: ['power', 'powerUsage', 'power_usage', 'powerPercent']
  };
  const previous = [...sensorEvents].reverse().find((event) => event.serverId === serverId);
  const defaults = previous || { cpu: 0, memory: 0, temperature: 0, disk: 0, network: 0, latency: 0, fanSpeed: 0, power: 0 };
  const values = {};
  for (const [key, names] of Object.entries(aliases)) {
    const value = pick(...names);
    const number = value === undefined ? Number(defaults[key]) : Number(value);
    if (!Number.isFinite(number)) throw new Error(`Sensor metric ${key} must be a number.`);
    values[key] = number;
  }
  return {
    id: sensorSequence + 1,
    sequence: sensorSequence + 1,
    timestamp,
    serverId,
    server_id: serverId,
    ...values,
    fan_speed: values.fanSpeed,
    source: String(pick('source', 'sensor', 'origin') || 'REAL SENSOR')
  };
}

function storeSensorPayload(body, contentType, forcedFormat) {
  const records = unpackPayload(body, contentType, forcedFormat);
  if (!records.length) throw new Error('The sensor message contained no readings.');
  const normalized = records.map(normalizedSensorRecord);
  for (const row of normalized) {
    sensorSequence += 1;
    row.id = sensorSequence;
    row.sequence = sensorSequence;
    sensorEvents.push(row);
  }
  if (sensorEvents.length > 10000) sensorEvents.splice(0, sensorEvents.length - 10000);
  sensorLastSeen = new Date().toISOString();
  return normalized.length;
}

function isAuthorized(request) {
  const token = process.env.WATCHER_INGEST_TOKEN?.trim();
  if (!token) {
    const host = process.env.SENSOR_BRIDGE_HOST || '127.0.0.1';
    return host === 'localhost' || host === '::1' || (net.isIP(host) === 4 && host.startsWith('127.'));
  }
  const supplied = (request.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const expectedBytes = Buffer.from(token);
  const suppliedBytes = Buffer.from(supplied);
  return suppliedBytes.length === expectedBytes.length && crypto.timingSafeEqual(suppliedBytes, expectedBytes);
}

async function ingestHttp(request, response) {
  if (request.method !== 'POST') return reply(response, 405, { error: 'POST telemetry sensor readings here.' });
  if (!isAuthorized(request)) return reply(response, 401, { error: 'Invalid sensor ingest token.' });
  try {
    const contentType = request.headers['content-type'] || 'application/json';
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) return reply(response, 413, { error: 'Sensor payload exceeds 2 MB.' });
      chunks.push(chunk);
    }
    const count = storeSensorPayload(Buffer.concat(chunks), contentType);
    return reply(response, 202, { accepted: count, cursor: sensorSequence, receivedAt: sensorLastSeen });
  } catch (error) { return reply(response, 400, { error: error.message }); }
}

function startSensorBridge() {
  const host = process.env.SENSOR_BRIDGE_HOST || '127.0.0.1';
  const port = Number(process.env.SENSOR_BRIDGE_PORT || 3002);
  const bridge = http.createServer((request, response) => {
    if (request.url !== '/telemetry' && request.url !== '/ingest') return reply(response, 404, { error: 'POST to /telemetry or /ingest.' });
    void ingestHttp(request, response);
  });
  bridge.listen(port, host, () => console.log(`Sensor ingest bridge ready at http://${host}:${port}/telemetry`));
  bridge.on('error', (error) => console.error(`Sensor bridge error: ${error.message}`));
}

function startMqtt() {
  const url = process.env.MQTT_URL?.trim();
  const topic = process.env.MQTT_TOPIC?.trim();
  if (!url || !topic) return;
  try {
    const mqtt = require('mqtt');
    const client = mqtt.connect(url, {
      username: process.env.MQTT_USERNAME || undefined,
      password: process.env.MQTT_PASSWORD || undefined,
      reconnectPeriod: 3000,
      connectTimeout: 10000
    });
    client.on('connect', () => { mqttState = 'connected'; client.subscribe(topic, { qos: 0 }, (error) => { if (error) console.error(`MQTT subscribe error: ${error.message}`); }); });
    client.on('reconnect', () => { mqttState = 'reconnecting'; });
    client.on('offline', () => { mqttState = 'offline'; });
    client.on('error', (error) => { mqttState = 'error'; console.error(`MQTT error: ${error.message}`); });
    client.on('message', (receivedTopic, message) => {
      try { storeSensorPayload(message, process.env.MQTT_FORMAT || 'json', process.env.MQTT_FORMAT || 'json'); }
      catch (error) { console.error(`Ignored MQTT message on ${receivedTopic}: ${error.message}`); }
    });
  } catch (error) { mqttState = 'error'; console.error(`Could not start MQTT client: ${error.message}`); }
}

function startSnmp() {
  let targets;
  try { targets = JSON.parse(process.env.SNMP_TARGETS_JSON || '[]'); }
  catch (error) { console.error(`SNMP_TARGETS_JSON is invalid JSON: ${error.message}`); return; }
  if (!Array.isArray(targets) || !targets.length) return;
  const snmp = require('net-snmp');
  for (const target of targets) {
    const oids = target.oids && typeof target.oids === 'object' ? target.oids : {};
    const pairs = Object.entries(oids);
    if (!target.host || !target.serverId || !pairs.length) { console.error('Ignored SNMP target: host, serverId and an OID map are required.'); continue; }
    const session = snmp.createSession(target.host, target.community || 'public', {
      version: target.version === '1' ? snmp.Version1 : snmp.Version2c,
      timeout: Number(target.timeoutMs || 900), retries: 0
    });
    setInterval(() => {
      session.get(pairs.map(([, oid]) => String(oid)), (error, varbinds) => {
        if (error) { snmpPollErrors += 1; return; }
        const record = { serverId: target.serverId, timestamp: new Date().toISOString(), source: `SNMP ${target.host}` };
        varbinds.forEach((binding, index) => {
          if (snmp.isVarbindError(binding)) return;
          const raw = Buffer.isBuffer(binding.value) ? binding.value.toString() : binding.value;
          record[pairs[index][0]] = Number(raw);
        });
        try { storeSensorPayload(Buffer.from(JSON.stringify(record)), 'application/json'); }
        catch (pollError) { snmpPollErrors += 1; console.error(`SNMP reading rejected for ${target.serverId}: ${pollError.message}`); }
      });
    }, Math.max(1000, Number(target.intervalMs || 1000)));
  }
}

async function serveProductionFile(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return reply(response, 405, { error: 'Method not allowed.' });
  let requestedPath;
  try { requestedPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
  catch { return reply(response, 400, { error: 'Invalid URL.' }); }
  const relative = requestedPath === '/' ? 'index.html' : requestedPath.replace(/^\/+/, '');
  let file = path.resolve(distRoot, relative);
  if (!file.startsWith(`${distRoot}${path.sep}`) && file !== path.join(distRoot, 'index.html')) {
    return reply(response, 403, { error: 'Forbidden.' });
  }
  try {
    const stat = await fs.promises.stat(file);
    if (stat.isDirectory()) file = path.join(file, 'index.html');
  } catch {
    file = path.join(distRoot, 'index.html');
  }
  try {
    const data = await fs.promises.readFile(file);
    response.writeHead(200, { 'Content-Type': contentTypes[path.extname(file)] || 'application/octet-stream' });
    if (request.method === 'HEAD') response.end();
    else response.end(data);
  } catch {
    response.writeHead(404);
    response.end('Build the frontend first with npm run build.');
  }
}

const server = http.createServer(async (request, response) => {
  if (request.url === '/api/ai/groq') return proxyGroq(request, response);
  if (request.url?.startsWith('/api/sensors/status')) {
    let snmpCount = 0;
    try { snmpCount = JSON.parse(process.env.SNMP_TARGETS_JSON || '[]').length; } catch { /* Invalid configuration is reported in the server console. */ }
    return reply(response, 200, { mqtt: mqttState, snmpTargets: snmpCount, snmpPollErrors, lastSeen: sensorLastSeen, totalReadings: sensorSequence, bridgeHost: process.env.SENSOR_BRIDGE_HOST || '127.0.0.1', bridgePort: Number(process.env.SENSOR_BRIDGE_PORT || 3002) });
  }
  if (request.url?.startsWith('/api/sensors/readings')) {
    const after = Number(new URL(request.url, 'http://localhost').searchParams.get('after') || 0);
    const events = sensorEvents.filter((event) => event.sequence > after);
    return reply(response, 200, { readings: events, cursor: sensorSequence, lastSeen: sensorLastSeen });
  }
  if (process.env.WATCHER_API_ONLY === 'true') return reply(response, 404, { error: 'Not found.' });
  return serveProductionFile(request, response);
});

startSensorBridge();
startMqtt();
startSnmp();

server.listen(port, '127.0.0.1', () => {
  console.log(`Watcher API ready at http://127.0.0.1:${port}`);
  if (process.env.WATCHER_API_ONLY !== 'true') console.log(`Serving production build at http://127.0.0.1:${port}`);
});
