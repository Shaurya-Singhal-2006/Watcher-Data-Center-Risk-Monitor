import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import Chart from 'chart.js/auto';
import CSVManager from '../csvManager.js';
import RiskEngine from '../riskEngine.js';
import AIWatcher from '../ai.js';

const SEVERITY_ORDER = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
const METRICS = [
  { key: 'cpu', label: 'CPU', unit: '%', color: '#62d4e5' },
  { key: 'memory', label: 'Memory', unit: '%', color: '#b69af7' },
  { key: 'temperature', label: 'Temperature', unit: '°C', color: '#f0a84f' },
  { key: 'latency', label: 'Latency', unit: 'ms', color: '#f07179' }
];
const INITIAL_SERVERS = Array.from({ length: 24 }, (_, index) => `SERVER-${String(index + 1).padStart(2, '0')}`);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const sortServerIds = (ids) => [...ids].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

function withLayoutTransition(update) {
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!reducedMotion && document.startViewTransition) {
    document.startViewTransition(() => flushSync(update));
  } else update();
}

function AmbientEffects() {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !context) return undefined;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const shell = document.querySelector('.app-shell');
    const pointer = { x: -1000, y: -1000, tx: -1000, ty: -1000 };
    let width = 0;
    let height = 0;
    let nodes = [];
    let frame = 0;
    let pointerFrame = 0;
    let lastFrame = 0;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = clamp(Math.round((width * height) / 36000), 24, 68);
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        phase: Math.random() * Math.PI * 2,
        drift: 4 + Math.random() * 13,
        radius: .7 + Math.random() * .65
      }));
      draw(0);
    };

    const draw = (time) => {
      if (document.visibilityState === 'hidden') return;
      if (!reducedMotion && time - lastFrame < 32) { frame = requestAnimationFrame(draw); return; }
      lastFrame = time;
      context.clearRect(0, 0, width, height);
      pointer.x += (pointer.tx - pointer.x) * (reducedMotion ? 1 : .055);
      pointer.y += (pointer.ty - pointer.y) * (reducedMotion ? 1 : .055);
      const positions = nodes.map((node) => {
        const wave = reducedMotion ? 0 : Math.sin(time * .00018 + node.phase) * node.drift;
        let x = node.x + wave;
        let y = node.y + Math.cos(time * .00014 + node.phase) * node.drift;
        if (!reducedMotion) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const distance = Math.hypot(dx, dy);
          if (distance < 170 && distance > 0) {
            const influence = (170 - distance) / 170;
            x += (dx / distance) * influence * 13;
            y += (dy / distance) * influence * 13;
          }
        }
        return { ...node, x, y };
      });

      for (let i = 0; i < positions.length; i += 1) {
        for (let j = i + 1; j < positions.length; j += 1) {
          const a = positions[i];
          const b = positions[j];
          const distance = Math.hypot(a.x - b.x, a.y - b.y);
          if (distance > 142) continue;
          context.strokeStyle = `rgba(104, 198, 218, ${(1 - distance / 142) * .095})`;
          context.lineWidth = .7;
          context.beginPath();
          context.moveTo(a.x, a.y);
          context.lineTo(b.x, b.y);
          context.stroke();
        }
      }
      for (const node of positions) {
        context.fillStyle = 'rgba(132, 218, 231, .28)';
        context.beginPath();
        context.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        context.fill();
      }
      if (!reducedMotion) frame = requestAnimationFrame(draw);
    };

    const onPointerMove = (event) => {
      pointer.tx = event.clientX;
      pointer.ty = event.clientY;
      if (reducedMotion || !shell || pointerFrame) return;
      pointerFrame = requestAnimationFrame(() => {
        shell.style.setProperty('--pointer-x', `${pointer.tx}px`);
        shell.style.setProperty('--pointer-y', `${pointer.ty}px`);
        pointerFrame = 0;
      });
      if (event.pointerType !== 'mouse') return;
      const card = event.target.closest?.('.metric-card, .node-card, .incident-card, .scenario-card');
      if (!card) return;
      const box = card.getBoundingClientRect();
      const nx = (event.clientX - box.left) / box.width - .5;
      const ny = (event.clientY - box.top) / box.height - .5;
      card.style.setProperty('--tilt-x', `${clamp(-ny * 2.4, -1.4, 1.4)}deg`);
      card.style.setProperty('--tilt-y', `${clamp(nx * 2.4, -1.4, 1.4)}deg`);
      card.classList.add('is-tilting');
    };

    const resetTilt = (event) => {
      const card = event.target.closest?.('.metric-card, .node-card, .incident-card, .scenario-card');
      if (!card || card.contains(event.relatedTarget)) return;
      card.style.setProperty('--tilt-x', '0deg');
      card.style.setProperty('--tilt-y', '0deg');
      card.classList.remove('is-tilting');
    };

    const onPointerDown = (event) => {
      if (event.button !== 0 || reducedMotion) return;
      const target = event.target.closest?.('button:not(:disabled), [role="button"]');
      if (!target) return;
      const box = target.getBoundingClientRect();
      const ripple = document.createElement('span');
      ripple.className = 'interaction-ripple';
      ripple.style.left = `${event.clientX - box.left}px`;
      ripple.style.top = `${event.clientY - box.top}px`;
      target.appendChild(ripple);
      window.setTimeout(() => ripple.remove(), 620);
    };

    const onVisibility = () => {
      cancelAnimationFrame(frame);
      if (document.visibilityState === 'visible' && !reducedMotion) frame = requestAnimationFrame(draw);
    };

    resize();
    if (!reducedMotion) frame = requestAnimationFrame(draw);
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerout', resetTilt, { passive: true });
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(pointerFrame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerout', resetTilt);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    const selector = '.page-title, .live-toolbar, .sensor-toolbar, .replay-toolbar, .metric-card, .dashboard-column > .panel, .welcome-copy, .ingest-card, .welcome-footer';
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let observer;
    const reveal = (element) => {
      if (!(element instanceof Element)) return;
      const targets = element.matches(selector) ? [element] : [...element.querySelectorAll(selector)];
      targets.forEach((target, index) => {
        if (target.dataset.scrollReveal) return;
        target.dataset.scrollReveal = 'true';
        target.style.setProperty('--reveal-delay', `${Math.min(index * 45, 225)}ms`);
        if (reducedMotion || !observer) target.classList.add('is-visible');
        else observer.observe(target);
      });
    };
    if ('IntersectionObserver' in window) observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    }), { threshold: .08, rootMargin: '0px 0px -28px 0px' });
    reveal(document.body);
    const mutations = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach(reveal)));
    mutations.observe(document.body, { childList: true, subtree: true });
    return () => { observer?.disconnect(); mutations.disconnect(); };
  }, []);

  return <canvas ref={canvasRef} className="ambient-canvas" aria-hidden="true" />;
}

function analyzeRows(rows) {
  if (!rows.length) return { servers: [], risk: RiskEngine.calculateCompositeRisk({}), alerts: [], critical: 0, timeToCritical: null, timestamp: '—' };
  const ordered = [...rows].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const histories = CSVManager.groupTelemetryByServer(ordered);
  const servers = Object.entries(histories).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([serverId, history]) => {
    const latest = history[history.length - 1];
    const health = RiskEngine.evaluateServerHealth(latest);
    const correlation = RiskEngine.detectCorrelatedAnomalies(history);
    const timeToCritical = RiskEngine.estimateTimeToCritical(history);
    return { serverId, history, latest, health, correlation, timeToCritical };
  });

  let highestSeverity = 'LOW';
  let totalBreaches = 0;
  let critical = 0;
  let maxTrendRate = 0;
  let shortest = null;
  let worstCorrelation = null;
  const alerts = [];
  for (const server of servers) {
    const { health, correlation, timeToCritical, serverId, latest } = server;
    totalBreaches += correlation.violations.length;
    if (health.status === 'CRITICAL') critical++;
    if (SEVERITY_ORDER[correlation.severity] > SEVERITY_ORDER[highestSeverity]) highestSeverity = correlation.severity;
    if (!worstCorrelation || correlation.correlationScore > worstCorrelation.correlationScore) worstCorrelation = correlation;
    Object.values(correlation.trends || {}).forEach((trend) => { maxTrendRate = Math.max(maxTrendRate, Math.abs(trend.rate || 0)); });
    if (timeToCritical.hasEstimate && (!shortest || timeToCritical.secondsRemaining < shortest.secondsRemaining)) shortest = { ...timeToCritical, serverId };
    if (health.status !== 'HEALTHY') alerts.push({
      serverId,
      severity: correlation.severity,
      urgency: correlation.severity === 'CRITICAL' ? 9 : correlation.severity === 'HIGH' ? 7 : 4,
      timestamp: latest.timestamp,
      summary: correlation.narrative,
      signals: correlation.violations.map((violation) => violation.metric.replace('_', ' '))
    });
  }
  const thresholdScore = Math.min(100, Math.round((totalBreaches / Math.max(1, servers.length * 7)) * 250));
  const trendScore = Math.min(100, Math.round(maxTrendRate * 12));
  const timePressureScore = shortest
    ? shortest.secondsRemaining === 0 ? 100 : clamp(Math.round(100 - shortest.secondsRemaining / 6), 0, 100)
    : 0;
  const risk = RiskEngine.calculateCompositeRisk({
    highestSeverity,
    thresholdScore,
    trendScore,
    timePressureScore,
    correlationScore: worstCorrelation?.correlationScore || 10
  });
  alerts.sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity] || b.urgency - a.urgency || b.timestamp.localeCompare(a.timestamp));
  return { servers, risk, alerts, critical, totalBreaches, timeToCritical: shortest, timestamp: ordered[ordered.length - 1].timestamp };
}

function RiskGauge({ score, level }) {
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);
  useEffect(() => {
    let frame = 0;
    const from = shownRef.current;
    const to = clamp(Number(score) || 0, 0, 100);
    const started = performance.now();
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const draw = (now) => {
      const progress = reduceMotion ? 1 : Math.min(1, (now - started) / 550);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + (to - from) * eased;
      shownRef.current = next;
      setShown(next);
      if (progress < 1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [score]);

  const circumference = 2 * Math.PI * 120;
  const offset = circumference * (1 - clamp(shown, 0, 100) / 100);
  const color = level === 'CRITICAL' ? '#f07179' : level === 'HIGH' ? '#f0a84f' : level === 'MEDIUM' ? '#e8c65b' : '#4bd4a2';
  return <div className={`risk-gauge risk-${level.toLowerCase()}`} role="img" aria-label={`Overall risk ${Math.round(score)} percent, ${level}`}>
    <svg viewBox="0 0 320 320" aria-hidden="true">
      <circle className="gauge-orbit" cx="160" cy="160" r="142" />
      <circle className="gauge-track" cx="160" cy="160" r="120" />
      <circle className="gauge-progress" cx="160" cy="160" r="120" stroke={color} strokeDasharray={circumference} strokeDashoffset={offset} />
    </svg>
    <div className="gauge-copy">
      <span className="gauge-eyebrow">COMPOSITE RISK</span>
      <div className="gauge-number"><strong>{Math.round(clamp(shown, 0, 100))}</strong><span>%</span></div>
      <span className={`severity-chip severity-${level.toLowerCase()}`}>{level}</span>
      <span className="gauge-caption">{level === 'LOW' ? 'ALL INFRASTRUCTURE NOMINAL' : level === 'MEDIUM' ? 'TELEMETRY ESCALATION DETECTED' : level === 'HIGH' ? 'MULTI-VECTOR ANOMALIES ACTIVE' : 'ESCALATING INCIDENT DETECTED'}</span>
    </div>
  </div>;
}

function MetricCard({ label, value, note, tone = '' }) {
  return <article className="metric-card"><span className="metric-label">{label}</span><strong className={`metric-value ${tone}`}>{value}</strong><span className="metric-note">{note}</span></article>;
}

function TrendChart({ server, servers, fleet, onServerChange }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const [chartScope, setChartScope] = useState(server?.serverId || 'ALL');
  const [fleetMetric, setFleetMetric] = useState('cpu');
  useEffect(() => { if (server?.serverId && chartScope !== 'ALL') setChartScope(server.serverId); }, [server?.serverId]);
  const points = useMemo(() => (fleet.find((item) => item.serverId === chartScope)?.history || server?.history || []).slice(-48), [fleet, chartScope, server]);
  const chartData = useMemo(() => {
    if (chartScope !== 'ALL') return {
      labels: points.map((row) => row.timestamp),
      datasets: METRICS.map((metric) => ({
        label: `${metric.label}${metric.unit ? ` (${metric.unit})` : ''}`,
        data: points.map((row) => Number(row[metric.key]) || 0),
        borderColor: metric.color,
        backgroundColor: `${metric.color}1c`,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0.34,
        yAxisID: metric.key === 'temperature' ? 'y1' : metric.key === 'latency' ? 'y2' : 'y'
      }))
    };
    const serverHistories = fleet.map((item) => ({ ...item, history: item.history.slice(-48) }));
    const labels = [...new Set(serverHistories.flatMap((item) => item.history.map((row) => row.timestamp)))].sort().slice(-48);
    const hueStep = 137.508;
    return {
      labels,
      datasets: serverHistories.map((item, index) => {
        const color = `hsl(${Math.round((index * hueStep + 188) % 360)} 72% 66%)`;
        const values = new Map(item.history.map((row) => [row.timestamp, Number(row[fleetMetric]) || 0]));
        return {
          label: item.serverId,
          data: labels.map((timestamp) => values.get(timestamp) ?? null),
          borderColor: color,
          backgroundColor: color,
          borderWidth: 1.6,
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.32,
          spanGaps: true,
          yAxisID: 'y'
        };
      })
    };
  }, [chartScope, fleet, fleetMetric, points]);
  const isFleet = chartScope === 'ALL';
  useEffect(() => {
    if (!canvasRef.current) return undefined;
    const chart = new Chart(canvasRef.current, {
      type: 'line',
      data: { labels: [], datasets: [] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        transitions: { active: { animation: { duration: 0 } } },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: true, labels: { color: '#b0c1cd', usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 16, font: { size: 11 } } },
          tooltip: { backgroundColor: '#142230', borderColor: 'rgba(160,183,203,.2)', borderWidth: 1, titleColor: '#edf3f7', bodyColor: '#c1ced8', padding: 10, displayColors: true }
        },
        scales: {
          x: { ticks: { color: '#91a5b4', maxTicksLimit: 7, maxRotation: 0, font: { size: 10 } }, grid: { display: true, drawTicks: true, color: 'rgba(159,183,202,.14)', lineWidth: 1 }, border: { color: 'rgba(159,183,202,.28)' } },
          y: { min: 0, max: 100, position: 'left', title: { display: false }, ticks: { color: '#91a5b4', maxTicksLimit: 6, font: { size: 10 } }, grid: { display: true, color: 'rgba(159,183,202,.14)', lineWidth: 1 }, border: { color: 'rgba(159,183,202,.28)' } },
          y1: { min: 0, max: 120, display: true, position: 'right', ticks: { color: '#91a5b4', maxTicksLimit: 6, font: { size: 10 } }, grid: { drawOnChartArea: false }, border: { color: 'rgba(159,183,202,.28)' } },
          y2: { min: 0, max: 500, display: false, position: 'right', grid: { drawOnChartArea: false } }
        }
      }
    });
    chartRef.current = chart;
    return () => { chart.destroy(); chartRef.current = null; };
  }, []);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.data.labels = chartData.labels;
    chart.data.datasets = chartData.datasets;
    chart.options.plugins.legend.display = !isFleet;
    chart.options.scales.y.max = isFleet ? fleetMetric === 'temperature' ? 120 : fleetMetric === 'latency' ? 500 : 100 : 100;
    chart.options.scales.y1.display = !isFleet;
    chart.update('none');
  }, [chartData, isFleet, fleetMetric]);
  return <section className="panel chart-panel">
    <div className="chart-heading"><div className="chart-title"><span className="eyebrow">{isFleet ? 'FLEET TELEMETRY' : 'TELEMETRY HISTORY'}</span><h2>{isFleet ? `All servers · ${fleetMetric.toUpperCase()}` : chartScope || 'No server selected'}</h2><p>{isFleet ? 'Compare every server on one shared timeline' : 'Live readings across the selected node'}</p></div>
      <div className="chart-controls"><label><span>Scope</span><select value={chartScope} onChange={(event) => { const value = event.target.value; setChartScope(value); if (value !== 'ALL') onServerChange(value); }} aria-label="Chart server scope"><option value="ALL">All servers · {fleet.length}</option>{servers.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>{isFleet && <label><span>Metric</span><select value={fleetMetric} onChange={(event) => setFleetMetric(event.target.value)} aria-label="Fleet chart metric">{METRICS.map((metric) => <option key={metric.key} value={metric.key}>{metric.label}</option>)}</select></label>}</div>
    </div>
    <div className="chart-wrap chart-canvas-wrap"><canvas ref={canvasRef} role="img" aria-label={isFleet ? `${fleetMetric} trend for all ${fleet.length} servers` : `CPU, memory, temperature and latency trends for ${chartScope}`} />{points.length < 2 && <div className="chart-empty chart-empty-overlay">Waiting for a second reading…</div>}</div>
    <div className="chart-footnote"><span>{isFleet ? `${fleet.length} server traces · ${chartData.labels.length} intervals · hover a line for its ID` : `${points.length} recent readings`}</span><span>{chartData.labels[0] || '—'} <i>→</i> {chartData.labels.at(-1) || '—'}</span></div>
  </section>;
}

function AIResponsePlan({ diagnosis }) {
  const solutions = Array.isArray(diagnosis.solutions) ? diagnosis.solutions : [];
  const verificationSteps = Array.isArray(diagnosis.verificationSteps) ? diagnosis.verificationSteps : [];
  if (!solutions.length) return null;
  return <section className="ai-response-plan" aria-label="AI response options">
    <div className="ai-response-heading"><span className="eyebrow">RESPONSE OPTIONS</span><span>{diagnosis.usedFallback ? 'LOCAL PLAN' : 'AI-GENERATED'}</span></div>
    <p className="ai-response-note">Three distinct paths for this failure. Verify against your site runbook before acting.</p>
    <div className="ai-solution-list">{solutions.map((solution, index) => <article className="ai-solution-card" key={`${solution.title}-${index}`}>
      <div className="ai-solution-title"><span>{String(index + 1).padStart(2, '0')}</span><h3>{solution.title}</h3></div>
      <p>{solution.action}</p>
      {(solution.expectedOutcome || solution.tradeoff) && <div className="ai-solution-details">
        {solution.expectedOutcome && <div><span>EXPECTED OUTCOME</span><p>{solution.expectedOutcome}</p></div>}
        {solution.tradeoff && <div><span>TRADE-OFF</span><p>{solution.tradeoff}</p></div>}
      </div>}
    </article>)}</div>
    {verificationSteps.length > 0 && <details className="ai-verification"><summary>Verification checklist <span>{verificationSteps.length} checks</span></summary><ol>{verificationSteps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}</ol></details>}
  </section>;
}

function App() {
  const [rows, setRows] = useState([]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [dashboardStarted, setDashboardStarted] = useState(false);
  const [stagedData, setStagedData] = useState(null);
  const csvSnapshot = useRef(null);
  const [servers, setServers] = useState(INITIAL_SERVERS);
  const [fileInfo, setFileInfo] = useState(null);
  const [mode, setMode] = useState('csv');
  const [playing, setPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [liveActive, setLiveActive] = useState(true);
  const [step, setStep] = useState(0);
  const [selectedServer, setSelectedServer] = useState('SERVER-04');
  const [metricKey, setMetricKey] = useState('temperature');
  const [search, setSearch] = useState('');
  const [serverFilter, setServerFilter] = useState('ALL');
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [sort, setSort] = useState({ key: 'timestamp', direction: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [aiLoopActive, setAiLoopActive] = useState(true);
  const [aiIntervalSec, setAiIntervalSec] = useState(10);
  const [aiRemaining, setAiRemaining] = useState(10);
  const [aiStrategy, setAiStrategy] = useState('ANOMALY_PRIORITY');
  const [aiHistory, setAiHistory] = useState([]);
  const [sensorActive, setSensorActive] = useState(true);
  const [sensorStatus, setSensorStatus] = useState({ mqtt: 'disabled', snmpTargets: 0, snmpPollErrors: 0, lastSeen: null, totalReadings: 0, bridgeHost: '127.0.0.1', bridgePort: 3002 });
  const [notice, setNotice] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [showPacket, setShowPacket] = useState(false);
  const [showSensors, setShowSensors] = useState(false);
  const [packet, setPacket] = useState({ server: 'SERVER-04', cpu: 94, memory: 92, temperature: 86, latency: 240, fanSpeed: 850, power: 92 });
  const [provider, setProvider] = useState(() => localStorage.getItem('watcher_ai_provider') || 'groq');
  const [model, setModel] = useState(() => localStorage.getItem('watcher_ai_model') || 'llama-3.3-70b-versatile');
  const [apiKey, setApiKey] = useState(() => AIWatcher.getActiveApiKey() === 'YOUR_API_KEY_HERE' ? '' : AIWatcher.getActiveApiKey());
  const [diagnosis, setDiagnosis] = useState(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [anomaly, setAnomaly] = useState('');
  const [intervalMs, setIntervalMs] = useState(1500);
  const fileRef = useRef(null);
  const simRef = useRef({});
  const anomaliesRef = useRef({});
  const messageTimer = useRef(0);
  const aiSummaryRef = useRef(null);
  const aiRunRef = useRef(null);
  const rotationRef = useRef(0);
  const audioRef = useRef(null);
  const previousRiskRef = useRef('LOW');
  const sensorCursor = useRef(0);

  const timestamps = useMemo(() => [...new Set(rows.map((row) => row.timestamp))].sort(), [rows]);
  const currentTimestamp = mode === 'csv' && fileInfo ? timestamps[Math.min(step, Math.max(0, timestamps.length - 1))] : null;
  const visibleRows = useMemo(() => currentTimestamp ? rows.filter((row) => row.timestamp <= currentTimestamp) : rows, [rows, currentTimestamp]);
  const summary = useMemo(() => analyzeRows(visibleRows), [visibleRows]);
  aiSummaryRef.current = summary;
  const activeServer = summary.servers.find((server) => server.serverId === selectedServer) || summary.servers[0];
  const fleetHealth = useMemo(() => summary.servers.reduce((counts, item) => {
    const key = item.health.status === 'HEALTHY' ? 'healthy' : item.health.status === 'CRITICAL' ? 'critical' : 'warning';
    counts[key] += 1;
    return counts;
  }, { healthy: 0, warning: 0, critical: 0 }), [summary.servers]);
  const filteredRows = useMemo(() => {
    const filter = search.toLowerCase();
    const filtered = [...visibleRows].filter((row) => {
      const health = RiskEngine.evaluateServerHealth(row);
      return (serverFilter === 'ALL' || row.serverId === serverFilter) &&
        (severityFilter === 'ALL' || health.status === severityFilter) &&
        (!filter || row.serverId.toLowerCase().includes(filter) || row.timestamp.toLowerCase().includes(filter) || String(row.status || '').toLowerCase().includes(filter));
    });
    const direction = sort.direction === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      const left = sort.key === 'serverId' ? a.serverId : sort.key === 'status' ? RiskEngine.evaluateServerHealth(a).status : Number(a[sort.key]) || 0;
      const right = sort.key === 'serverId' ? b.serverId : sort.key === 'status' ? RiskEngine.evaluateServerHealth(b).status : Number(b[sort.key]) || 0;
      if (typeof left === 'string') return left.localeCompare(right) * direction;
      if (sort.key === 'timestamp') return String(a.timestamp).localeCompare(String(b.timestamp)) * direction;
      return (left - right) * direction;
    });
    return filtered;
  }, [visibleRows, search, serverFilter, severityFilter, sort]);
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const pageRows = filteredRows.slice((page - 1) * pageSize, page * pageSize);
  const timelineRows = useMemo(() => visibleRows.filter((row) => RiskEngine.evaluateServerHealth(row).status !== 'HEALTHY').slice(-8).reverse(), [visibleRows]);
  useEffect(() => setPage(1), [search, serverFilter, severityFilter, pageSize]);

  useEffect(() => {
    if (!showSensors) return undefined;
    let active = true;
    fetch('/api/sensors/status').then((response) => response.json()).then((status) => { if (active) setSensorStatus(status); }).catch(() => {});
    return () => { active = false; };
  }, [showSensors]);

  const toast = useCallback((message) => {
    setNotice(message);
    clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setNotice(''), 5000);
  }, []);

  const ingest = useCallback(async (text, name) => {
    try {
      const parsed = await CSVManager.parseCSV(text);
      const report = CSVManager.validateDataset(parsed.data);
      if (!report.isValid) {
        setFileInfo(null);
        toast(report.statusMessage || 'The CSV file does not match the expected telemetry schema.');
        return false;
      }
      const normalized = CSVManager.normalizeData(parsed.data);
      if (!normalized.length) {
        setFileInfo(null);
        toast('No complete telemetry rows were found in that file.');
        return false;
      }
      const nextServers = Array.from(new Set(normalized.map((row) => row.serverId))).sort();
      const preview = { rows: normalized, servers: nextServers, name, report };
      setStagedData(preview);
      setDashboardStarted(false);
      setMode('csv');
      setPlaying(false);
      toast(`${normalized.length.toLocaleString()} valid readings ready to preview.`);
      return true;
    } catch (error) {
      setFileInfo(null);
      toast(`Could not read CSV: ${error.message}`);
      return false;
    }
  }, [toast]);

  const useSample = () => ingest(CSVManager.getSampleCSV(), 'Demo scenario · 240 readings');
  const useEnterprise = async () => {
    toast('Preparing the enterprise dataset…');
    try {
      await ingest(await CSVManager.loadEnterpriseLargeDataset(), 'Enterprise dataset · 7,200 readings');
    } catch (error) { toast(`Could not load the dataset: ${error.message}`); }
  };
  const handleFile = async (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) { toast('Choose a .csv telemetry file.'); return; }
    await ingest(await file.text(), file.name);
  };

  const launchDataset = (dataset = stagedData) => {
    if (!dataset) return;
    csvSnapshot.current = dataset;
    withLayoutTransition(() => {
      setRows(dataset.rows);
      setServers(sortServerIds(dataset.servers));
      setSelectedServer(dataset.servers.includes('SERVER-04') ? 'SERVER-04' : dataset.servers[0]);
      setStep(0);
      setMode('csv');
      setPlaying(false);
      setFileInfo({ name: dataset.name, report: dataset.report, rows: dataset.rows.length });
      setDashboardStarted(true);
      setStagedData(null);
      setAiRemaining(aiIntervalSec);
    });
    toast('Telemetry dashboard launched.');
  };

  const launchLive = () => {
    const initial = createRecoveredSimulation();
    simRef.current = initial;
    anomaliesRef.current = {};
    withLayoutTransition(() => {
      setServers(INITIAL_SERVERS);
      setRows([]);
      setFileInfo(null);
      setStagedData(null);
      setDashboardStarted(true);
      setSelectedServer('SERVER-04');
      setMode('live');
      setLiveActive(true);
      setPlaying(false);
      setAnomaly('');
      setDiagnosis(null);
      setAiHistory([]);
      previousRiskRef.current = 'LOW';
      setRows(generateLiveSlice(initial, {}, []));
      setAiRemaining(aiIntervalSec);
    });
    toast('Live telemetry simulation started.');
  };

  const launchSensors = () => {
    withLayoutTransition(() => {
      setRows([]);
      rowsRef.current = [];
      sensorCursor.current = 0;
      setServers([]);
      setFileInfo(null);
      setStagedData(null);
      setMode('sensor');
      setSensorActive(true);
      setDashboardStarted(true);
      setPlaying(false);
      setSelectedServer('');
      setShowSensors(false);
      setAiRemaining(aiIntervalSec);
    });
    toast('Real sensor feed connected. Waiting for telemetry…');
  };

  useEffect(() => {
    if (mode !== 'live' || !liveActive) return undefined;
    const timer = setInterval(() => {
      setRows((previous) => {
        const nextRows = generateLiveSlice(simRef.current, anomaliesRef.current, previous);
        return nextRows;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [mode, liveActive, intervalMs]);

  useEffect(() => {
    if (mode !== 'csv' || !playing) return undefined;
    const timer = setInterval(() => setStep((current) => Math.min(current + 1, timestamps.length - 1)), 900 / replaySpeed);
    return () => clearInterval(timer);
  }, [mode, playing, timestamps.length, replaySpeed]);

  useEffect(() => {
    if (mode === 'csv' && playing && step >= timestamps.length - 1) setPlaying(false);
  }, [mode, playing, step, timestamps.length]);

  useEffect(() => {
    if (mode !== 'sensor' || !sensorActive) return undefined;
    let reading = false;
    const poll = async () => {
      if (reading) return;
      reading = true;
      try {
        const [readingsResponse, statusResponse] = await Promise.all([
          fetch(`/api/sensors/readings?after=${sensorCursor.current}`),
          fetch('/api/sensors/status')
        ]);
        if (!readingsResponse.ok || !statusResponse.ok) throw new Error('Sensor gateway is unavailable.');
        const payload = await readingsResponse.json();
        setSensorStatus(await statusResponse.json());
        if (Array.isArray(payload.readings) && payload.readings.length) {
          const incoming = payload.readings.map((row) => ({ ...row, timestamp: row.timestamp || new Date().toISOString() }));
          sensorCursor.current = payload.cursor || incoming.at(-1).sequence || sensorCursor.current;
          setRows((previous) => [...previous, ...incoming].slice(-10000));
          setServers(sortServerIds([...new Set([...previous.filter((server) => !INITIAL_SERVERS.includes(server)), ...incoming.map((row) => row.serverId)])]));
          if (rowsRef.current.length === 0) setSelectedServer(incoming[0].serverId);
        } else sensorCursor.current = payload.cursor || sensorCursor.current;
      } catch {
        setSensorStatus((current) => ({ ...current, mqtt: current.mqtt === 'connected' ? current.mqtt : 'gateway unavailable' }));
      } finally { reading = false; }
    };
    void poll();
    const timer = setInterval(poll, 1000);
    return () => clearInterval(timer);
  }, [mode, sensorActive]);

  const getNextAIServer = useCallback(() => {
    const current = aiSummaryRef.current?.servers || [];
    if (!current.length) return null;
    if (aiStrategy === 'LOCKED') return current.find((server) => server.serverId === selectedServer) || current[0];
    if (aiStrategy === 'ROUND_ROBIN') {
      const next = current[rotationRef.current % current.length];
      rotationRef.current += 1;
      return next;
    }
    return [...current].sort((a, b) => (SEVERITY_ORDER[b.correlation.severity] || 0) - (SEVERITY_ORDER[a.correlation.severity] || 0) || b.correlation.correlationScore - a.correlation.correlationScore)[0];
  }, [aiStrategy, selectedServer]);

  const analyzeServer = useCallback(async (server, source = 'MANUAL') => {
    if (!server) return null;
    setDiagnosing(true);
    const correlation = server.correlation;
    const payload = {
      serverId: server.serverId,
      latest: server.latest,
      violations: correlation.violations,
      trends: correlation.trends,
      recentReadings: server.history.slice(-5).map((row) => row.temperature),
      correlation
    };
    try {
      const result = { ...await AIWatcher.analyzeTelemetry(payload), serverId: server.serverId, assessedAt: new Date().toLocaleTimeString('en-GB', { hour12: false }) };
      setDiagnosis(result);
      setAiHistory((history) => [{ ...result, source }, ...history].slice(0, 20));
      return result;
    } catch (error) {
      toast(`AI assessment failed: ${error.message}`);
      return null;
    } finally { setDiagnosing(false); }
  }, [toast]);

  const runAutoAI = useCallback(() => {
    const target = getNextAIServer();
    if (!target) return;
    void analyzeServer(target, 'AUTO');
  }, [analyzeServer, getNextAIServer]);
  aiRunRef.current = runAutoAI;

  useEffect(() => {
    if (!dashboardStarted || !aiLoopActive) return undefined;
    setAiRemaining(aiIntervalSec);
    const ticker = setInterval(() => {
      setAiRemaining((remaining) => {
        if (remaining <= 1) {
          aiRunRef.current?.();
          return aiIntervalSec;
        }
        return remaining - 1;
      });
    }, 1000);
    return () => clearInterval(ticker);
  }, [dashboardStarted, aiLoopActive, aiIntervalSec]);

  useEffect(() => {
    const previous = previousRiskRef.current;
    if (audioEnabled && dashboardStarted && SEVERITY_ORDER[summary.risk.level] > SEVERITY_ORDER[previous]) {
      try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
          audioRef.current ||= new AudioContextClass();
          const context = audioRef.current;
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          oscillator.frequency.value = summary.risk.level === 'CRITICAL' ? 880 : 620;
          gain.gain.setValueAtTime(.045, context.currentTime);
          gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .2);
          oscillator.connect(gain); gain.connect(context.destination);
          oscillator.start(); oscillator.stop(context.currentTime + .2);
        }
      } catch { /* Audio may be unavailable until the user interacts. */ }
    }
    previousRiskRef.current = summary.risk.level;
  }, [summary.risk.level, audioEnabled, dashboardStarted]);

  const injectAnomaly = (kind) => {
    if (kind === 'RECOVER_NOMINAL') {
      anomaliesRef.current = {};
      simRef.current = createRecoveredSimulation();
      setRows(generateLiveSlice(simRef.current, {}, []));
      setAnomaly('');
      setDiagnosis(null);
      setAiHistory([]);
      previousRiskRef.current = 'LOW';
      toast('Simulated nodes are returning to nominal readings.');
      return;
    }
    const targets = {
      THERMAL_FAILURE: 'SERVER-04', DDOS_SURGE: 'SERVER-07', MEMORY_LEAK: 'SERVER-03',
      CPU_SATURATION: 'SERVER-11', POWER_SURGE: 'SERVER-02', STORAGE_PRESSURE: 'SERVER-09',
      NETWORK_CONGESTION: 'SERVER-10', FAN_FAILURE: 'SERVER-05'
    };
    const target = targets[kind];
    if (!target) return;
    anomaliesRef.current = { ...anomaliesRef.current, [target]: kind };
    setAnomaly(kind);
    setSelectedServer(target);
    toast(`${kind.replaceAll('_', ' ')} injected on ${target}.`);
  };

  const saveConfig = () => {
    sessionStorage.setItem('watcher_api_key', provider === 'groq' ? '' : apiKey.trim());
    localStorage.removeItem('watcher_api_key');
    localStorage.setItem('watcher_ai_provider', provider);
    localStorage.setItem('watcher_ai_model', model);
    setShowConfig(false);
    toast('AI settings saved for this session.');
  };

  const transmitPacket = (event) => {
    event.preventDefault();
    const current = simRef.current[packet.server] || { cpu: 50, memory: 50, temperature: 50, disk: 55, network: 400, latency: 35, fanSpeed: 2200, power: 50 };
    const values = Object.fromEntries(['cpu', 'memory', 'temperature', 'latency', 'fanSpeed', 'power'].map((key) => [key, Number(packet[key])]));
    if (Object.values(values).some((value) => !Number.isFinite(value))) return;
    simRef.current[packet.server] = { ...current, ...values };
    const row = {
      id: rowsRef.current.length + 1,
      timestamp: new Date().toLocaleTimeString('en-GB', { hour12: false }),
      serverId: packet.server,
      server_id: packet.server,
      ...values,
      fan_speed: values.fanSpeed
    };
    setRows((previous) => [...previous, row].slice(-1000));
    setSelectedServer(packet.server);
    setShowPacket(false);
    toast(`Manual telemetry reading added for ${packet.server}.`);
  };

  const jumpToCritical = () => {
    let worst = { index: 0, score: -1 };
    timestamps.forEach((timestamp, index) => {
      const diagnostics = analyzeRows(rows.filter((row) => row.timestamp <= timestamp));
      if (diagnostics.risk.score > worst.score) worst = { index, score: diagnostics.risk.score };
    });
    setStep(worst.index);
    setPlaying(false);
  };

  const toggleMode = (nextMode) => {
    if (nextMode === mode) return;
    if (nextMode === 'csv') {
      if (mode === 'live' && rowsRef.current.length && !csvSnapshot.current) {
        const liveRows = rowsRef.current;
        const liveServers = [...new Set(liveRows.map((row) => row.serverId))].sort();
        csvSnapshot.current = { rows: liveRows, servers: liveServers, name: 'Live telemetry snapshot', report: null };
      }
      if (csvSnapshot.current) {
        withLayoutTransition(() => {
          setStagedData(null);
          setRows(csvSnapshot.current.rows);
          setServers(csvSnapshot.current.servers);
          setSelectedServer(csvSnapshot.current.servers[0]);
          setFileInfo({ name: csvSnapshot.current.name, report: csvSnapshot.current.report, rows: csvSnapshot.current.rows.length });
          setMode('csv'); setPlaying(false); setDashboardStarted(true); setStep(0);
        });
      } else {
        withLayoutTransition(() => { setMode('csv'); setDashboardStarted(false); setRows([]); setFileInfo(null); });
      }
      return;
    }
    launchLive();
  };

  return <div className="app-shell">
    <div className="ambient-grid" aria-hidden="true" />
    <AmbientEffects />
    {notice && <div className="toast" role="status"><span className="toast-dot" />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">×</button></div>}
    <header className="topbar">
      <a className="brand" href="#top" aria-label="Watcher home"><span className="brand-mark">◉</span><span><strong>WATCHER</strong><small>INFRASTRUCTURE OBSERVABILITY</small></span></a>
      <div className="topbar-actions">
        <span className={`connection-pill ${mode === 'live' && liveActive || mode === 'sensor' && sensorActive ? 'is-live' : ''}`}><i />{mode === 'sensor' ? (sensorActive ? 'REAL SENSOR FEED' : 'SENSOR FEED PAUSED') : mode === 'live' && liveActive ? 'LIVE SIMULATION' : mode === 'live' ? 'STREAM PAUSED' : 'DATASET REPLAY'}</span>
        <button className="button button-quiet sensor-setup-button" onClick={() => setShowSensors(true)}>⌁ <span>Sensor setup</span></button>
        <button className="button button-quiet" onClick={() => setShowConfig(true)}>⚙ <span>AI settings</span></button>
        {dashboardStarted && <><div className="mode-switch" role="group" aria-label="Data mode"><button className={mode === 'live' ? 'is-active' : ''} onClick={() => toggleMode('live')}>LIVE</button><button className={mode === 'csv' ? 'is-active' : ''} onClick={() => toggleMode('csv')}>CSV</button><button className={mode === 'sensor' ? 'is-active' : ''} onClick={() => mode === 'sensor' ? setShowSensors(true) : launchSensors()}>SENSORS</button></div><button className="button button-quiet audio-toggle" aria-pressed={!audioEnabled} onClick={() => setAudioEnabled((enabled) => !enabled)}>{audioEnabled ? '♫ Audio on' : '♫ Audio off'}</button></>}
        {dashboardStarted && <button className="button button-quiet" onClick={() => withLayoutTransition(() => { setRows([]); setFileInfo(null); setStagedData(null); csvSnapshot.current = null; setDashboardStarted(false); setMode('csv'); setPlaying(false); setAiHistory([]); setDiagnosis(null); })}>New session</button>}
      </div>
    </header>

    {!dashboardStarted && mode !== 'live' ? <main id="top" className="welcome-page">
      <div className="welcome-copy"><span className="eyebrow"><span className="eyebrow-mark" />EARLY WARNING FOR CRITICAL INFRASTRUCTURE</span>
        <h1>Know the risk<br /><em>before downtime.</em></h1>
        <p>Explore historical telemetry or run a live simulation. The Watcher ranks incidents, explains each risk score, and tracks the path to critical thresholds.</p>
        <button className="button button-primary" onClick={launchLive}><span className="live-pip" />Launch live simulation <span aria-hidden="true">↗</span></button>
        <button className="button button-sensor" onClick={() => setShowSensors(true)}>⌁ Connect real sensors</button>
        <div className="welcome-proof"><span>LOCAL RISK ENGINE</span><span>·</span><span>10 SECOND AI WATCH</span></div>
      </div>
      <section className={`ingest-card ${isDragging ? 'is-dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)} onDrop={(event) => { event.preventDefault(); setIsDragging(false); handleFile(event.dataTransfer.files[0]); }}>
        {stagedData ? <>
          <div className="ingest-heading"><span className="eyebrow">DATASET VALIDATED</span><h2>Preview before launch</h2></div>
          <div className="preview-summary"><div><span>FILE</span><strong>{stagedData.name}</strong></div><div><span>READINGS</span><strong>{stagedData.rows.length.toLocaleString()}</strong></div><div><span>SERVERS</span><strong>{stagedData.servers.length}</strong></div><div><span>STATUS</span><strong className="tone-low">READY</strong></div></div>
          <div className="table-scroll preview-scroll"><table><thead><tr><th>Timestamp</th><th>Server</th><th>CPU</th><th>Memory</th><th>Temp</th><th>Disk</th><th>Network</th><th>Latency</th><th>Fan</th><th>Power</th></tr></thead><tbody>{stagedData.rows.slice(0, 6).map((row, index) => <tr key={`${row.timestamp}-${row.serverId}-${index}`}><td>{row.timestamp}</td><td>{row.serverId}</td><td>{row.cpu}%</td><td>{row.memory}%</td><td>{row.temperature}°C</td><td>{row.disk}%</td><td>{row.network}</td><td>{row.latency}ms</td><td>{row.fanSpeed ?? row.fan_speed}</td><td>{row.power}%</td></tr>)}</tbody></table></div>
          <div className="preview-actions"><button className="button button-quiet" onClick={() => setStagedData(null)}>Choose another file</button><button className="button button-primary" onClick={() => launchDataset()}>Launch telemetry dashboard <span>↗</span></button></div>
        </> : <>
        <div className="ingest-heading"><span className="eyebrow">START WITH YOUR TELEMETRY</span><h2>Choose a data source</h2></div>
        <input ref={fileRef} className="visually-hidden" type="file" accept=".csv,text/csv" onChange={(event) => { handleFile(event.target.files?.[0]); event.target.value = ''; }} />
        <button className="upload-target" onClick={() => fileRef.current?.click()}><span className="upload-icon">↑</span><span><strong>Drop a CSV here or browse files</strong><small>Required fields: timestamp, server_id, cpu, memory, temperature, disk, network, latency, fan_speed, power</small></span><span className="upload-arrow">↗</span></button>
        <div className="ingest-divider"><span>OR TRY A SCENARIO</span></div>
        <div className="scenario-grid"><button className="scenario-card" onClick={useSample}><span className="scenario-icon cyan">◷</span><strong>Demo scenario</strong><small>240 readings · 12 servers</small><span className="scenario-action">Load sample →</span></button><button className="scenario-card" onClick={useEnterprise}><span className="scenario-icon violet">▦</span><strong>Enterprise dataset</strong><small>7,200 readings · 24 servers</small><span className="scenario-action">Load dataset →</span></button></div>
        </>}
      </section>
      <footer className="welcome-footer"><span>WATCHER <b>·</b> RISK ENGINE</span><span>CSV REPLAY <b>·</b> LIVE SIMULATION <b>·</b> INCIDENT TRIAGE</span></footer>
    </main> : <main id="top" className="dashboard-page">
      <div className="page-title"><div><span className="eyebrow">COMMAND CENTER <span className="eyebrow-separator">/</span> {mode === 'sensor' ? 'REAL SENSOR FEED' : mode === 'live' ? 'LIVE TELEMETRY' : 'DATASET REPLAY'}</span><h1>Infrastructure overview</h1><p>{fileInfo ? fileInfo.name : mode === 'sensor' ? `${sensorStatus.totalReadings.toLocaleString()} sensor readings received` : 'Synthetic telemetry stream'} <span>·</span> Last reading {summary.timestamp}</p></div><div className="page-title-right"><span className="server-count"><strong>{summary.servers.length}</strong> nodes monitored</span><span className="last-update"><i />{mode === 'sensor' ? (sensorStatus.lastSeen ? 'SENSORS ONLINE' : 'WAITING FOR SENSORS') : 'UPDATING'}</span></div></div>
      <section className="metrics-grid" aria-label="Infrastructure summary">
        <MetricCard label="OVERALL RISK" value={`${summary.risk.score}%`} tone={`tone-${summary.risk.level.toLowerCase()}`} note={`Composite score · ${summary.risk.level.toLowerCase()} risk`} />
        <MetricCard label="ACTIVE SIGNALS" value={summary.totalBreaches} tone={summary.totalBreaches ? 'tone-warn' : ''} note="Threshold violations detected" />
        <MetricCard label="CRITICAL NODES" value={summary.critical} tone={summary.critical ? 'tone-critical' : ''} note="Immediate attention" />
        <MetricCard label="MONITORED SERVERS" value={summary.servers.length} note="Active telemetry sources" />
        <MetricCard label="TIME TO CRITICAL" value={summary.timeToCritical?.formattedTime || '—'} tone={summary.timeToCritical?.secondsRemaining < 120 ? 'tone-critical' : ''} note={summary.timeToCritical ? `${summary.timeToCritical.serverId} · ${summary.timeToCritical.metric}` : 'No active trajectory'} />
      </section>

      {mode === 'sensor' ? <section className="sensor-toolbar"><div className="toolbar-title"><span className={`live-pip ${sensorStatus.lastSeen ? '' : 'is-waiting'}`} /><div><strong>REAL DATA CENTER SENSORS</strong><small>Gateway polls new readings every second.</small></div></div><div className="sensor-connection-chips"><span>MQTT <b>{sensorStatus.mqtt}</b></span><span>SNMP <b>{sensorStatus.snmpTargets} targets</b></span><span>HTTP <b>{sensorStatus.totalReadings.toLocaleString()} received</b></span></div><button className="button button-quiet" onClick={() => setSensorActive((active) => !active)}>{sensorActive ? 'Ⅱ Pause dashboard' : '▶ Resume dashboard'}</button><button className="button button-quiet" onClick={() => setShowSensors(true)}>Gateway details</button></section> : mode === 'live' ? <section className="live-toolbar">
        <div className="live-toolbar-header">
          <div className="toolbar-title"><span className="live-pip" /><div><strong>LIVE SENSOR SIMULATION</strong><small>Starts recovered. Inject one or more faults to watch risk evolve.</small></div></div>
          <div className="stream-actions"><button className="button button-quiet stream-control" onClick={() => setLiveActive((active) => !active)}>{liveActive ? 'Ⅱ Pause stream' : '▶ Resume stream'}</button><label className="interval-control"><span>Interval</span><select value={intervalMs} onChange={(event) => setIntervalMs(Number(event.target.value))} aria-label="Telemetry interval"><option value="1000">1 sec</option><option value="1500">1.5 sec</option><option value="3000">3 sec</option><option value="10000">10 sec</option></select></label></div>
        </div>
        <div className="anomaly-actions"><button className="button button-danger" onClick={() => injectAnomaly('THERMAL_FAILURE')}>Thermal failure <kbd>S-04</kbd></button><button className="button button-warning" onClick={() => injectAnomaly('DDOS_SURGE')}>DDoS surge <kbd>S-07</kbd></button><button className="button button-warning" onClick={() => injectAnomaly('MEMORY_LEAK')}>Memory leak <kbd>S-03</kbd></button><button className="button button-danger" onClick={() => injectAnomaly('CPU_SATURATION')}>CPU saturation <kbd>S-11</kbd></button><button className="button button-warning" onClick={() => injectAnomaly('POWER_SURGE')}>Power surge <kbd>S-02</kbd></button><button className="button button-warning" onClick={() => injectAnomaly('STORAGE_PRESSURE')}>Disk pressure <kbd>S-09</kbd></button><button className="button button-warning" onClick={() => injectAnomaly('NETWORK_CONGESTION')}>Network congestion <kbd>S-10</kbd></button><button className="button button-danger" onClick={() => injectAnomaly('FAN_FAILURE')}>Fan failure <kbd>S-05</kbd></button><button className="button button-quiet" onClick={() => injectAnomaly('RECOVER_NOMINAL')}>↻ Recover</button><button className="button button-quiet" onClick={() => setShowPacket(true)}>＋ Manual packet</button></div>
      </section> : fileInfo && <section className="replay-toolbar"><div className="replay-readout"><span className="eyebrow">REPLAY POSITION</span><strong>{currentTimestamp || '—'} <small>/ {timestamps.at(-1)}</small></strong></div><div className="replay-progress"><div style={{ width: `${timestamps.length ? ((step + 1) / timestamps.length) * 100 : 0}%` }} /></div><div className="replay-actions"><button className="button button-quiet" onClick={() => { setStep(0); setPlaying(false); }}>↺ Reset</button><button className="button button-primary button-small" onClick={() => setPlaying((value) => !value)}>{playing ? 'Ⅱ Pause' : '▶ Play'}</button><button className="button button-quiet" onClick={jumpToCritical}>Jump to peak risk ↗</button><select value={replaySpeed} onChange={(event) => setReplaySpeed(Number(event.target.value))} aria-label="Replay speed"><option value="0.5">0.5× speed</option><option value="1">1× speed</option><option value="2">2× speed</option><option value="5">5× speed</option></select></div></section>}
      <section className="dashboard-grid">
        <div className="dashboard-column">
          <section className="panel risk-panel"><div className="panel-heading"><div><span className="eyebrow">RISK ENGINE</span><h2>Current data center risk</h2><p>Explainable composite threat score</p></div><span className="live-engine"><i />LIVE ENGINE</span></div>
            <RiskGauge score={summary.risk.score} level={summary.risk.level} />
            <div className="risk-legend"><span><i className="legend-low" />0–29 Low</span><span><i className="legend-medium" />30–49 Medium</span><span><i className="legend-high" />50–74 High</span><span><i className="legend-critical" />75–100 Critical</span></div>
            <button className="breakdown-trigger" onClick={() => setShowBreakdown((value) => !value)} aria-expanded={showBreakdown}><span>◉ &nbsp; WHY THIS SCORE? <small>Explainable risk engine</small></span><span className={`chevron ${showBreakdown ? 'is-open' : ''}`}>⌄</span></button>
            {showBreakdown && <div className="breakdown-content"><p>Risk combines server severity, threshold breaches, recent trends, time pressure, and correlated signals.</p>{[['Severity · 40%', summary.risk.breakdown.severityContrib], ['Thresholds · 20%', summary.risk.breakdown.thresholdContrib], ['Trend · 20%', summary.risk.breakdown.trendContrib], ['Time pressure · 10%', summary.risk.breakdown.timePressureContrib], ['Correlation · 10%', summary.risk.breakdown.correlationContrib]].map(([label, value]) => <div className="breakdown-row" key={label}><span>{label}</span><strong>{value}</strong></div>)}<div className="breakdown-total"><span>Composite score</span><strong>{summary.risk.score}%</strong></div></div>}
          </section>
          <section className="panel timebomb-panel"><div className="panel-heading"><div><span className="eyebrow">PREDICTIVE WARNING</span><h2>Time to critical</h2></div><span className="timebomb-icon">⌛</span></div><div className="timebomb-readout"><strong className={summary.timeToCritical?.secondsRemaining < 120 ? 'tone-critical' : 'tone-medium'}>{summary.timeToCritical?.formattedTime || 'NO ESTIMATE'}</strong><span>{summary.timeToCritical ? `${summary.timeToCritical.serverId} · ${summary.timeToCritical.metric}` : 'No rising critical trajectory detected'}</span></div><div className="timebomb-track"><span style={{ width: `${summary.timeToCritical ? clamp(100 - summary.timeToCritical.secondsRemaining / 60, 6, 100) : 0}%` }} /></div><p>Based on recent telemetry trend and rate of change.</p></section>
          <section className="panel ai-panel"><div className="panel-heading"><div><span className="eyebrow">THE WATCHER</span><h2>AI intelligence loop</h2><p>Autonomous, explainable node assessments</p></div><span className="ai-badge">{diagnosis?.usedFallback ? 'LOCAL HEURISTIC' : provider.toUpperCase()}</span></div>
            <div className={`ai-loop-status ${aiLoopActive ? 'is-running' : ''}`}><span className="live-pip"/><span>{aiLoopActive ? 'AUTONOMOUS WATCH ACTIVE' : 'AUTONOMOUS WATCH PAUSED'}</span><strong>{aiLoopActive ? `NEXT IN 00:${String(aiRemaining).padStart(2, '0')}` : 'PAUSED'}</strong></div>
            <div className="ai-controls"><label>Interval<select value={aiIntervalSec} onChange={(event) => { setAiIntervalSec(Number(event.target.value)); setAiRemaining(Number(event.target.value)); }}><option value="10">10 seconds</option><option value="30">30 seconds</option><option value="60">1 minute</option><option value="300">5 minutes</option></select></label><label>Target strategy<select value={aiStrategy} onChange={(event) => setAiStrategy(event.target.value)}><option value="ANOMALY_PRIORITY">Anomaly priority</option><option value="ROUND_ROBIN">Round robin</option><option value="LOCKED">Selected node</option></select></label></div>
            {diagnosis ? <><div className="assessment-head"><span className={`severity-chip severity-${diagnosis.severity.toLowerCase()}`}>{diagnosis.severity}</span><span>{diagnosis.serverId} · {diagnosis.confidence ? `${Math.round(diagnosis.confidence * 100)}% confidence` : 'local analysis'} · {diagnosis.assessedAt || 'latest assessment'}</span></div><p className="assessment-reason">{diagnosis.reason}</p><div className="assessment-action"><span className="eyebrow">FIRST RECOMMENDATION</span><p>{diagnosis.recommendedAction}</p></div><AIResponsePlan diagnosis={diagnosis} /></> : <div className="assessment-placeholder">The watcher will assess telemetry automatically on the selected interval.</div>}
            <div className="ai-action-row"><button className="button button-quiet" onClick={() => setAiLoopActive((active) => !active)}>{aiLoopActive ? 'Ⅱ Pause watch' : '▶ Resume watch'}</button><button className="button button-primary" disabled={!summary.servers.length || diagnosing} onClick={() => { const target = getNextAIServer(); if (target) void analyzeServer(target, 'MANUAL'); }}>{diagnosing ? 'Analyzing…' : '✦ Assess now'}</button></div>
            <details className="audit-log"><summary>Assessment audit log <span>{aiHistory.length} entries</span></summary>{aiHistory.length ? <div className="audit-entries">{aiHistory.map((entry, index) => <button type="button" className="audit-entry" key={`${entry.assessedAt}-${index}`} onClick={() => setSelectedServer(entry.serverId)}><time>{entry.assessedAt}</time><strong>{entry.serverId}</strong><span className={`severity-text-${entry.severity.toLowerCase()}`}>{entry.severity}</span><small>{entry.source} · {entry.model || 'heuristic'}</small></button>)}</div> : <p className="audit-empty">Assessments will appear here as the autonomous loop runs.</p>}</details>
          </section>
        </div>
        <div className="dashboard-column dashboard-main-column">
          <TrendChart server={activeServer} servers={sortServerIds(servers)} fleet={summary.servers} onServerChange={setSelectedServer} />
          <section className="panel nodes-panel"><div className="panel-heading"><div><span className="eyebrow">FLEET HEALTH</span><h2>Monitored nodes</h2></div><span className="panel-count">{summary.servers.length} servers</span></div>
            <div className="fleet-summary"><span><i className="fleet-dot fleet-dot-healthy"/><strong>{fleetHealth.healthy}</strong> healthy</span><span><i className="fleet-dot fleet-dot-warning"/><strong>{fleetHealth.warning}</strong> attention</span><span><i className="fleet-dot fleet-dot-critical"/><strong>{fleetHealth.critical}</strong> critical</span><small>Sorted by server ID</small></div>
            <div className="nodes-grid">{summary.servers.map((server) => <button type="button" className={`node-card ${server.serverId === activeServer?.serverId ? 'is-selected' : ''}`} key={server.serverId} onClick={() => setSelectedServer(server.serverId)} aria-pressed={server.serverId === activeServer?.serverId}>
              <div className="node-heading"><strong>{server.serverId}</strong><span className={`node-status status-${server.health.status.toLowerCase()}`}><i />{server.health.status}</span></div>
              <div className="node-stats"><span>CPU <b>{server.latest.cpu}%</b></span><span>MEM <b>{server.latest.memory}%</b></span><span>TEMP <b>{server.latest.temperature}°</b></span><span>LATENCY <b>{server.latest.latency}ms</b></span></div>
            </button>)}</div>
          </section>
          <section className="panel incidents-panel"><div className="panel-heading"><div><span className="eyebrow">INCIDENT RESPONSE</span><h2>Active incidents</h2></div><span className="panel-count">{summary.alerts.filter((item) => item.severity === 'HIGH' || item.severity === 'CRITICAL').length} open</span></div>{summary.alerts.filter((item) => item.severity === 'HIGH' || item.severity === 'CRITICAL').length ? <div className="incident-grid">{summary.alerts.filter((item) => item.severity === 'HIGH' || item.severity === 'CRITICAL').slice(0, 4).map((incident) => <button className="incident-card" key={`${incident.serverId}-${incident.timestamp}`} onClick={() => setSelectedServer(incident.serverId)}><span className={`severity-chip severity-${incident.severity.toLowerCase()}`}>{incident.severity}</span><strong>{incident.serverId}</strong><p>{incident.summary}</p><small>{incident.signals.join(' · ')}</small></button>)}</div> : <div className="empty-state compact-empty"><span>✓</span><strong>No high-priority incidents</strong></div>}</section>
          <section className="panel alerts-panel"><div className="panel-heading"><div><span className="eyebrow">SORT FIRST</span><h2>Priority queue</h2></div><span className="panel-count">{summary.alerts.length} alerts</span></div>
            {summary.alerts.length ? <div className="alert-list">{summary.alerts.slice(0, 8).map((alert) => <button key={`${alert.serverId}-${alert.timestamp}`} className="alert-row" onClick={() => setSelectedServer(alert.serverId)}><span className={`alert-severity severity-${alert.severity.toLowerCase()}`}>{alert.severity}</span><strong>{alert.serverId}</strong><span className="alert-summary">{alert.summary}</span><time>{alert.timestamp}</time><span className="alert-arrow">↗</span></button>)}</div> : <div className="empty-state"><span>✓</span><strong>All clear</strong><p>Every monitored node is within its current operating baseline.</p></div>}
          </section>
          <section className="panel timeline-panel"><div className="panel-heading"><div><span className="eyebrow">RECENT ACTIVITY</span><h2>Incident timeline</h2></div><span className="panel-count">{visibleRows.length.toLocaleString()} readings</span></div>{timelineRows.length ? <div className="timeline-list">{timelineRows.map((row, index) => { const health = RiskEngine.evaluateServerHealth(row); return <button className="timeline-item" key={`${row.timestamp}-${row.serverId}-${index}`} onClick={() => setSelectedServer(row.serverId)}><span className={`timeline-marker status-${health.status.toLowerCase()}`} /><time>{row.timestamp}</time><strong>{row.serverId}</strong><span>{health.status} telemetry threshold</span></button>; })}</div> : <div className="audit-empty">No incident activity in the current time window.</div>}</section>
          <section className="panel table-panel"><div className="panel-heading"><div><span className="eyebrow">TELEMETRY LOG</span><h2>Readings</h2></div><span className="panel-count">{visibleRows.length.toLocaleString()} rows</span></div>
            <div className="table-tools"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search node or timestamp" aria-label="Search telemetry"/><select value={serverFilter} onChange={(event) => setServerFilter(event.target.value)} aria-label="Filter by node"><option value="ALL">All nodes</option>{servers.map((server) => <option key={server}>{server}</option>)}</select><select value={severityFilter} onChange={(event) => setSeverityFilter(event.target.value)} aria-label="Filter by status"><option value="ALL">All statuses</option><option>HEALTHY</option><option>WARNING</option><option>CRITICAL</option></select></div>
            <div className="table-scroll"><table><thead><tr>{[['timestamp','Timestamp'],['serverId','Node'],['cpu','CPU'],['memory','Memory'],['temperature','Temp'],['disk','Disk'],['network','Network'],['latency','Latency'],['fanSpeed','Fan RPM'],['power','Power'],['status','Status']].map(([key,label]) => <th key={key}><button className="sort-button" onClick={() => setSort((current) => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }))}>{label}{sort.key === key ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : ''}</button></th>)}</tr></thead><tbody>{pageRows.map((row, index) => { const health = RiskEngine.evaluateServerHealth(row); return <tr key={`${row.timestamp}-${row.serverId}-${index}`}><td>{row.timestamp}</td><td>{row.serverId}</td><td>{row.cpu}%</td><td>{row.memory}%</td><td>{row.temperature}°C</td><td>{row.disk}%</td><td>{row.network}</td><td>{row.latency}ms</td><td>{row.fanSpeed ?? row.fan_speed}</td><td>{row.power}%</td><td><span className={`table-status status-${health.status.toLowerCase()}`}>{health.status}</span></td></tr>; })}</tbody></table>{filteredRows.length === 0 && <div className="table-empty">No readings match those filters.</div>}</div>
            <div className="table-pagination"><span>{filteredRows.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredRows.length)} of ${filteredRows.length}` : '0 readings'}</span><label>Rows<select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}><option value="10">10</option><option value="25">25</option><option value="50">50</option></select></label><div><button className="button button-quiet" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>← Previous</button><span>Page {page} / {pageCount}</span><button className="button button-quiet" disabled={page >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>Next →</button></div></div>
          </section>
        </div>
      </section>
    </main>}

    {showSensors && <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowSensors(false); }}>
      <section className="settings-modal sensor-modal" role="dialog" aria-modal="true" aria-labelledby="sensor-title"><div className="panel-heading"><div><span className="eyebrow">REAL TELEMETRY CONNECTOR</span><h2 id="sensor-title">Connect data center sensors</h2></div><button className="icon-button" onClick={() => setShowSensors(false)} aria-label="Close sensor setup">×</button></div>
        <p className="sensor-intro">Start this feed and the dashboard checks for readings every second. Send records from your collector or configure the native MQTT/SNMP connectors in <code>.env</code>.</p>
        <div className="sensor-endpoint"><span>HTTP / JSON / XML INGEST ENDPOINT</span><code>http://&lt;this-computer&gt;:{sensorStatus.bridgePort}/telemetry</code><small>On this computer: http://127.0.0.1:{sensorStatus.bridgePort}/telemetry</small></div>
        <pre className="sensor-example">{`{
  "serverId": "RACK-01-SERVER-01",
  "timestamp": "${new Date().toISOString()}",
  "cpu": 54, "memory": 62, "temperature": 47,
  "disk": 71, "network": 680, "latency": 12,
  "fanSpeed": 2400, "power": 68
}`}</pre>
        <div className="sensor-status-grid"><span>MQTT<strong>{sensorStatus.mqtt}</strong></span><span>SNMP TARGETS<strong>{sensorStatus.snmpTargets}</strong></span><span>READINGS<strong>{sensorStatus.totalReadings.toLocaleString()}</strong></span></div>
        <div className="sensor-format-note"><strong>Protocols and formats</strong><p>MQTT subscribes to the configured broker topic. SNMP polls configured host/OID maps. The bridge accepts JSON and XML directly; Protobuf uses your .proto schema and message type. See the README for ready-to-edit .env examples and the token-protected remote setup.</p></div>
        <div className="modal-actions"><button className="button button-quiet" onClick={() => setShowSensors(false)}>Cancel</button><button className="button button-primary" onClick={launchSensors}>Open real sensor dashboard</button></div>
      </section>
    </div>}
    {showConfig && <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowConfig(false); }} onKeyDown={(event) => { if (event.key === 'Escape') setShowConfig(false); }}>
      <section className="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title"><div className="panel-heading"><div><span className="eyebrow">REASONING ENGINE</span><h2 id="settings-title">AI settings</h2></div><button className="icon-button" onClick={() => setShowConfig(false)} aria-label="Close settings">×</button></div>
        <label>Provider<select value={provider} onChange={(event) => { setProvider(event.target.value); setModel(AIWatcher.AI_CONFIG.CATALOG[event.target.value][0].id); }}>{Object.keys(AIWatcher.AI_CONFIG.CATALOG).map((key) => <option key={key} value={key}>{key === 'gemini' ? 'Google Gemini' : key === 'groq' ? 'Groq' : 'OpenRouter'}</option>)}</select></label>
        <label>Model<select value={model} onChange={(event) => setModel(event.target.value)}>{(AIWatcher.AI_CONFIG.CATALOG[provider] || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {provider !== 'groq' && <label>API key<input type="password" autoComplete="off" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="Optional · kept in this tab session" /></label>}
        <p className="settings-note">{provider === 'groq' ? 'Groq uses GROQ_API_KEY from the project .env file through the local server. Save this model and restart the app after adding your key. Without a key, the local risk heuristic stays active.' : 'Provider keys stay in this browser tab session. Without a key, the local risk heuristic provides a deterministic assessment.'}</p>
        <div className="modal-actions"><button className="button button-quiet" onClick={() => setShowConfig(false)}>Cancel</button><button className="button button-primary" onClick={saveConfig}>Save settings</button></div>
      </section>
    </div>}
    {showPacket && <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowPacket(false); }} onKeyDown={(event) => { if (event.key === 'Escape') setShowPacket(false); }}>
      <form className="settings-modal packet-modal" onSubmit={transmitPacket}><div className="panel-heading"><div><span className="eyebrow">LIVE TELEMETRY</span><h2>Transmit manual reading</h2></div><button type="button" className="icon-button" onClick={() => setShowPacket(false)} aria-label="Close packet form">×</button></div>
        <label>Target node<select value={packet.server} onChange={(event) => setPacket((values) => ({ ...values, server: event.target.value }))}>{servers.map((server) => <option key={server}>{server}</option>)}</select></label>
        <div className="packet-fields">{[['cpu', 'CPU %', 0, 100], ['memory', 'Memory %', 0, 100], ['temperature', 'Temperature °C', 20, 120], ['latency', 'Latency ms', 0, 1000], ['fanSpeed', 'Fan speed RPM', 0, 4000], ['power', 'Power %', 0, 100]].map(([key, label, min, max]) => <label key={key}>{label}<input type="number" min={min} max={max} required value={packet[key]} onChange={(event) => setPacket((values) => ({ ...values, [key]: event.target.value }))} /></label>)}</div>
        <p className="settings-note">This reading updates the selected node and immediately recalculates its health and risk score.</p><div className="modal-actions"><button type="button" className="button button-quiet" onClick={() => setShowPacket(false)}>Cancel</button><button className="button button-primary" type="submit">Transmit reading</button></div>
      </form>
    </div>}
  </div>;
}

function generateLiveSlice(simulation, activeAnomalies, previousRows) {
  const timestamp = new Date().toLocaleTimeString('en-GB', { hour12: false });
  const next = Object.entries(simulation).map(([serverId, metrics], index) => {
    const sim = metrics;
    const anomaly = activeAnomalies[serverId];
    if (anomaly === 'THERMAL_FAILURE') {
      sim.cpu = Math.min(99, sim.cpu + Math.random() * 3 + 1);
      sim.temperature = Math.min(98, sim.temperature + Math.random() * 3 + 1);
      sim.fanSpeed = Math.max(450, sim.fanSpeed - Math.random() * 120 - 80);
      sim.latency = Math.min(380, sim.latency + Math.random() * 24 + 10);
      sim.power = Math.min(100, sim.power + 2);
    } else if (anomaly === 'DDOS_SURGE') {
      sim.network = Math.min(1800, sim.network + Math.random() * 140 + 80);
      sim.latency = Math.min(420, sim.latency + Math.random() * 30 + 15);
      sim.cpu = Math.min(96, sim.cpu + Math.random() * 4 + 2);
    } else if (anomaly === 'MEMORY_LEAK') {
      sim.memory = Math.min(99, sim.memory + Math.random() * 3 + 1);
      sim.disk = Math.min(92, sim.disk + .8);
    } else if (anomaly === 'CPU_SATURATION') {
      sim.cpu = Math.min(99, sim.cpu + Math.random() * 4 + 2);
      sim.temperature = Math.min(92, sim.temperature + Math.random() * 1.4 + .5);
      sim.power = Math.min(96, sim.power + Math.random() * 2 + .5);
    } else if (anomaly === 'POWER_SURGE') {
      sim.power = Math.min(100, sim.power + Math.random() * 4 + 2);
      sim.temperature = Math.min(92, sim.temperature + Math.random() * 1.5 + .5);
      sim.cpu = Math.min(92, sim.cpu + Math.random() * 2 + .5);
    } else if (anomaly === 'STORAGE_PRESSURE') {
      sim.disk = Math.min(100, sim.disk + Math.random() * 3 + 1.5);
      sim.memory = Math.min(98, sim.memory + Math.random() * 1.8 + .6);
    } else if (anomaly === 'NETWORK_CONGESTION') {
      sim.network = Math.min(2200, sim.network + Math.random() * 130 + 70);
      sim.latency = Math.min(480, sim.latency + Math.random() * 22 + 12);
      sim.cpu = Math.min(98, sim.cpu + Math.random() * 2.5 + 1);
    } else if (anomaly === 'FAN_FAILURE') {
      sim.fanSpeed = Math.max(300, sim.fanSpeed - Math.random() * 170 - 100);
      sim.temperature = Math.min(99, sim.temperature + Math.random() * 2.4 + 1);
      sim.cpu = Math.min(92, sim.cpu + Math.random() * 2 + .5);
    } else {
      sim.cpu = clamp(sim.cpu + Math.random() * 4 - 2, 30, 65);
      sim.memory = clamp(sim.memory + Math.random() * 2 - 1, 35, 65);
      sim.temperature = clamp(sim.temperature + Math.random() * 1.5 - .8, 45, 62);
      sim.latency = clamp(sim.latency + Math.random() * 4 - 2, 25, 55);
      sim.fanSpeed = clamp(sim.fanSpeed + Math.random() * 40 - 20, 2100, 2450);
      sim.power = clamp(sim.power + Math.random() * 2 - 1, 42, 60);
      sim.network = clamp(sim.network + Math.random() * 30 - 15, 280, 450);
    }
    return { id: previousRows.length + index + 1, timestamp, serverId, server_id: serverId, ...Object.fromEntries(Object.entries(sim).map(([key, value]) => [key, Math.round(value)])), fan_speed: Math.round(sim.fanSpeed) };
  });
  return [...previousRows, ...next].slice(-1000);
}

function createRecoveredSimulation() {
  return Object.fromEntries(INITIAL_SERVERS.map((serverId, index) => [serverId, {
    cpu: 32 + ((index * 5) % 20),
    memory: 42 + ((index * 3) % 16),
    temperature: 43 + ((index * 2) % 10),
    disk: 45 + ((index * 3) % 18),
    network: 280 + ((index * 29) % 150),
    latency: 22 + ((index * 3) % 16),
    fanSpeed: 2250 + ((index * 23) % 220),
    power: 42 + ((index * 2) % 15)
  }]));
}

export default App;
