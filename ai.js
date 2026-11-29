/**
 * THE WATCHER — Multi-Model AI Telemetry Reasoning Agent
 * 
 * Modular client-side LLM connector supporting:
 * - Google Gemini (gemini-1.5-flash, gemini-1.5-pro, gemini-2.0-flash)
 * - Groq Cloud (llama-3.3-70b-versatile, llama-3.1-8b-instant, mixtral-8x7b-32768, gemma2-9b-it)
 * - OpenRouter (Claude 3.5 Sonnet, GPT-4o-mini, Gemini 2.0 Flash, Llama 3.3 70B, Mistral Large)
 * 
 * Includes deterministic local fallback mode when offline, rate-limited,
 * or running in local demo mode without an active API key.
 */

// ============================================================================
// AI CONFIGURATION (Easily configured or overridden via UI Settings)
// ============================================================================
const AI_CONFIG = {
  // Active provider: "gemini" | "groq" | "openrouter"
  PROVIDER: "groq",

  // Active model ID
  MODEL: "llama-3.3-70b-versatile",

  // PLACE YOUR TEMPORARY API KEY HERE (or enter it directly in the UI settings):
  API_KEY: "YOUR_API_KEY_HERE",

  // Model catalog
  CATALOG: {
    gemini: [
      { id: "gemini-1.5-flash", name: "Gemini 1.5 Flash (Ultra-Fast & Recommended)" },
      { id: "gemini-1.5-pro", name: "Gemini 1.5 Pro (Deep Complex Reasoning)" },
      { id: "gemini-2.0-flash", name: "Gemini 2.0 Flash (Next-Gen Realtime)" }
    ],
    groq: [
      { id: "llama-3.3-70b-versatile", name: "Llama 3.3 70B Versatile (Groq LPU - Recommended)" },
      { id: "llama-3.1-8b-instant", name: "Llama 3.1 8B Instant (Ultra-Low Latency)" },
      { id: "mixtral-8x7b-32768", name: "Mixtral 8x7B (MoE 32k Context)" },
      { id: "gemma2-9b-it", name: "Google Gemma 2 9B (Groq LPU)" }
    ],
    openrouter: [
      { id: "google/gemini-2.0-flash-001", name: "Gemini 2.0 Flash (via OpenRouter)" },
      { id: "anthropic/claude-3.5-sonnet", name: "Claude 3.5 Sonnet (Anthropic)" },
      { id: "openai/gpt-4o-mini", name: "GPT-4o Mini (OpenAI)" },
      { id: "meta-llama/llama-3.3-70b-instruct", name: "Llama 3.3 70B Instruct (Meta)" },
      { id: "mistralai/mistral-large-2411", name: "Mistral Large 2411 (Mistral AI)" }
    ]
  },

  // Base endpoints
  ENDPOINTS: {
    gemini: {
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/models"
    },
    groq: {
      url: "https://api.groq.com/openai/v1/chat/completions"
    },
    openrouter: {
      url: "https://openrouter.ai/api/v1/chat/completions"
    }
  }
};

const AIWatcher = (function () {
  const SYSTEM_INSTRUCTION = `You are THE WATCHER, an AI data-center monitoring agent.

Analyze the supplied data-center telemetry.

Consider:
- current values
- threshold violations
- historical trends
- rate of change
- correlated anomalies
- affected server
- severity
- urgency

Classify the incident as:
LOW
MEDIUM
HIGH
CRITICAL

LOW: Normal or slightly abnormal behavior.
MEDIUM: Abnormal behavior requiring attention.
HIGH: Significant infrastructure risk requiring rapid investigation.
CRITICAL: Immediate or rapidly escalating infrastructure risk.

For every assessment, provide exactly THREE distinct response options for the detected failure:
1. Immediate containment to limit service impact.
2. A diagnostic path to verify the cause.
3. A safe recovery or prevention path.

Make each option specific to the supplied metrics, trends, and correlations. Include practical steps, expected outcome, and trade-off. Do not repeat the same action with different wording. Prefer reversible actions, state when operator approval is needed, and never claim to have executed an action. Also return two or three checks an operator can use to verify the issue and recovery.

Return ONLY JSON:
{
  "severity": "LOW | MEDIUM | HIGH | CRITICAL",
  "urgency": 1,
  "reason": "short explanation",
  "recommendedAction": "specific operator action",
  "confidence": 0.0,
  "solutions": [
    { "title": "Contain impact", "action": "specific steps", "expectedOutcome": "what should improve", "tradeoff": "cost or risk to consider" },
    { "title": "Diagnose the cause", "action": "specific checks", "expectedOutcome": "what should be confirmed", "tradeoff": "cost or risk to consider" },
    { "title": "Recover and prevent", "action": "safe recovery or prevention steps", "expectedOutcome": "how recurrence is reduced", "tradeoff": "cost or risk to consider" }
  ],
  "verificationSteps": ["check 1", "check 2"]
}

Do not invent values.
Do not modify telemetry.
Do not return markdown.
Do not return text outside JSON.`;

  /**
   * API keys stay in session storage so closing the browser clears them.
   */
  function getActiveApiKey() {
    const storedKey = sessionStorage.getItem('watcher_api_key');
    if (storedKey && storedKey.trim() !== '') {
      return storedKey.trim();
    }
    return AI_CONFIG.API_KEY;
  }

  function getActiveProvider() {
    const storedProvider = localStorage.getItem('watcher_ai_provider');
    if (storedProvider && storedProvider.trim() !== '') {
      return storedProvider.trim();
    }
    return AI_CONFIG.PROVIDER;
  }

  function getActiveModel() {
    const storedModel = localStorage.getItem('watcher_ai_model');
    if (storedModel && storedModel.trim() !== '') {
      return storedModel.trim();
    }
    const provider = getActiveProvider();
    const defaultCatalog = AI_CONFIG.CATALOG[provider];
    return defaultCatalog ? defaultCatalog[0].id : AI_CONFIG.MODEL;
  }

  /**
   * Construct compact, structured AI Prompt Payload from server diagnostics
   */
  function buildTelemetryPrompt(serverData) {
    const { serverId, latest, violations, trends, recentReadings, correlation } = serverData;

    let payload = `SERVER: ${serverId}\n\n`;

    payload += `LATEST:\n`;
    payload += `CPU: ${latest.cpu}%\n`;
    payload += `Memory: ${latest.memory}%\n`;
    payload += `Temperature: ${latest.temperature}°C\n`;
    payload += `Latency: ${latest.latency}ms\n`;
    payload += `Fan: ${latest.fanSpeed} RPM\n`;
    payload += `Disk: ${latest.disk}%\n`;
    payload += `Power: ${latest.power}%\n\n`;

    payload += `THRESHOLD VIOLATIONS:\n`;
    if (violations && violations.length > 0) {
      violations.forEach((v) => {
        payload += `- ${v.metric.toUpperCase()}: ${v.value} (Level: ${v.level}, Threshold: ${v.threshold})\n`;
      });
    } else {
      payload += `None detected.\n`;
    }
    payload += `\n`;

    payload += `TREND & RATE OF CHANGE:\n`;
    if (trends) {
      Object.keys(trends).forEach((k) => {
        payload += `- ${k.toUpperCase()}: ${trends[k].label}\n`;
      });
    }
    payload += `\n`;

    if (correlation && correlation.activeCorrelations && correlation.activeCorrelations.length > 0) {
      payload += `CORRELATED ANOMALIES:\n`;
      correlation.activeCorrelations.forEach((c) => {
        payload += `- ${c}\n`;
      });
      payload += `\n`;
    }

    if (recentReadings && recentReadings.length > 0) {
      payload += `RECENT TEMPERATURE READINGS:\n`;
      payload += `${recentReadings.join('°C, ')}°C\n\n`;
    }

    payload += `Analyze this situation and provide risk classification JSON.`;
    return payload;
  }

  /**
   * Call Google Gemini API (supports gemini-1.5-flash, gemini-1.5-pro, gemini-2.0-flash)
   */
  async function callGemini(apiKey, promptText, modelId) {
    const selectedModel = modelId || getActiveModel() || "gemini-1.5-flash";
    const endpoint = `${AI_CONFIG.ENDPOINTS.gemini.baseUrl}/${selectedModel}:generateContent?key=${apiKey}`;

    const requestBody = {
      contents: [
        {
          role: "user",
          parts: [{ text: `${SYSTEM_INSTRUCTION}\n\n${promptText}` }]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json"
      }
    };

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Gemini (${selectedModel}) API Error (${response.status}): ${errText}`);
    }

    const data = await response.json();
    const candidate = data.candidates && data.candidates[0];
    const text = candidate?.content?.parts?.[0]?.text;

    if (!text) {
      throw new Error(`Gemini (${selectedModel}) returned an empty response.`);
    }

    return parseCleanJSON(text);
  }

  /**
   * Call Groq OpenAI-compatible API
   */
  async function callGroq(apiKey, promptText, modelId) {
    const selectedModel = modelId || getActiveModel() || "llama-3.3-70b-versatile";
    const useLocalKeyProxy = !apiKey || apiKey === 'YOUR_API_KEY_HERE' || apiKey.length < 5;
    const endpoint = useLocalKeyProxy ? '/api/ai/groq' : AI_CONFIG.ENDPOINTS.groq.url;

    const requestBody = {
      model: selectedModel,
      messages: [
        { role: "system", content: SYSTEM_INSTRUCTION },
        { role: "user", content: promptText }
      ],
      temperature: 0.1,
      response_format: { type: "json_object" }
    };

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(useLocalKeyProxy ? {} : { 'Authorization': `Bearer ${apiKey}` })
      },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Groq (${selectedModel}) API Error (${response.status}): ${errText}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    return parseCleanJSON(content);
  }

  /**
   * Call OpenRouter API
   */
  async function callOpenRouter(apiKey, promptText, modelId) {
    const selectedModel = modelId || getActiveModel() || "google/gemini-2.0-flash-001";
    const endpoint = AI_CONFIG.ENDPOINTS.openrouter.url;

    const requestBody = {
      model: selectedModel,
      messages: [
        { role: "system", content: SYSTEM_INSTRUCTION },
        { role: "user", content: promptText }
      ],
      temperature: 0.1
    };

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'HTTP-Referer': window.location.href,
        'X-Title': 'The Watcher Data Center Risk Monitor'
      },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`OpenRouter (${selectedModel}) API Error (${response.status}): ${errText}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    return parseCleanJSON(content);
  }

  /**
   * Robust JSON extractor that strips accidental markdown code blocks
   */
  function parseCleanJSON(raw) {
    if (!raw) throw new Error('Null or empty AI response string.');
    let clean = raw.trim();

    // Remove markdown code fences if present
    if (clean.startsWith('```json')) {
      clean = clean.replace(/^```json\s*/i, '').replace(/```\s*$/, '');
    } else if (clean.startsWith('```')) {
      clean = clean.replace(/^```\s*/, '').replace(/```\s*$/, '');
    }

    // Isolate first { and last }
    const firstBrace = clean.indexOf('{');
    const lastBrace = clean.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1) {
      clean = clean.substring(firstBrace, lastBrace + 1);
    }

    const parsed = JSON.parse(clean);

    // Validate required schema
    if (!parsed.severity || !['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(parsed.severity.toUpperCase())) {
      parsed.severity = 'MEDIUM';
    } else {
      parsed.severity = parsed.severity.toUpperCase();
    }

    parsed.urgency = Math.max(1, Math.min(10, parseInt(parsed.urgency) || 5));
    parsed.reason = parsed.reason || 'Operational variance identified in telemetry stream.';
    parsed.recommendedAction = parsed.recommendedAction || 'Inspect server workload and thermal dissipation.';
    parsed.confidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0.85;

    return parsed;
  }

  function normalizeSolutions(items) {
    if (!Array.isArray(items)) return [];
    const seen = new Set();
    return items.map((item, index) => {
      const value = typeof item === 'string' ? { action: item } : item || {};
      const actionValue = value.action || value.steps || value.description || value.plan;
      const action = Array.isArray(actionValue) ? actionValue.filter(Boolean).join(' ') : String(actionValue || '').trim();
      const key = action.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (!action || seen.has(key)) return null;
      seen.add(key);
      return {
        title: String(value.title || value.approach || `Response option ${index + 1}`).trim(),
        action,
        expectedOutcome: String(value.expectedOutcome || value.outcome || '').trim(),
        tradeoff: String(value.tradeoff || value.consideration || '').trim()
      };
    }).filter(Boolean).slice(0, 3);
  }

  function generateFallbackSolutions(serverData) {
    const { serverId, latest = {}, violations = [] } = serverData;
    const ranked = [...violations].sort((a, b) => ({ CRITICAL: 2, WARNING: 1 }[b.level] || 0) - ({ CRITICAL: 2, WARNING: 1 }[a.level] || 0));
    const metric = String(ranked[0]?.metric || '').toLowerCase().replaceAll('-', '_');
    const related = [...new Set(violations.map((item) => String(item.metric).replaceAll('_', ' ')))];
    const signals = related.length ? related.join(', ') : 'the reported telemetry';
    const hasSignal = violations.length > 0 || Object.values(serverData.trends || {}).some((trend) => trend.direction && trend.direction !== 'STABLE') || (serverData.correlation?.activeCorrelations || []).length > 0;
    const serviceRisk = !hasSignal
      ? `No containment is indicated by the current readings. Keep ${serverId} on its normal workload and monitoring schedule; avoid disruptive changes without a confirmed fault.`
      : ranked.some((item) => item.level === 'CRITICAL')
      ? 'If redundancy is available, move non-critical work away from the affected host and protect customer-facing capacity; avoid an abrupt shutdown unless the site runbook requires it.'
      : 'Reduce or redistribute non-critical work on the affected host while preserving service capacity.';
    const playbooks = {
      cpu: [
        serviceRisk,
        `Check per-process CPU, queue depth, recent deployments, and throttling on ${serverId}; compare the host with neighboring servers to separate a workload spike from a host fault.`,
        `Once CPU and service latency return to baseline, restore workloads gradually. Add capacity or load-shedding thresholds so the same workload spike is contained earlier.`
      ],
      memory: [
        `Protect the host from memory exhaustion by moving safe-to-restart or non-critical jobs off ${serverId}; preserve critical workloads and avoid terminating processes before identifying their role.`,
        `Inspect process-level memory growth, container limits, swap pressure, and recent releases on ${serverId}; compare repeated samples to distinguish a leak from a temporary cache increase.`,
        `After memory stabilizes, return workloads in stages. Profile the growing process, correct the leak or sizing issue, and alert on sustained memory growth rather than a single spike.`
      ],
      temperature: [
        `Reduce load on ${serverId} and shift work to healthy capacity while temperatures are elevated; keep cooling and power safeguards enabled.`,
        `Verify the temperature reading with an independent sensor, then inspect inlet and exhaust airflow, fan readings, and nearby rack temperatures for a cooling-path issue.`,
        `Keep load redistributed until temperature readings stabilize. Correct airflow or cooling faults, then restore work gradually and add an early thermal warning.`
      ],
      fan_speed: [
        `Reduce compute load on ${serverId} and use redundant capacity while cooling is uncertain; do not disable thermal protection.`,
        `Confirm fan RPM with the BMC or a second sensor. Check fan power, obstruction, module health, and temperature trend to distinguish a real fan fault from a bad reading.`,
        `Replace or service a confirmed failed fan under the site maintenance procedure. Restore workload only after fan telemetry and temperature remain stable.`
      ],
      disk: [
        `Protect write capacity on ${serverId}: pause non-essential data generation or move safe workloads while preserving application and system data.`,
        `Identify the largest directories, logs, snapshots, and retention queues; confirm which data is safe to remove before deleting or rotating anything.`,
        `After space recovers, restore writes gradually. Apply approved retention or capacity changes and alert on sustained disk growth.`
      ],
      latency: [
        `Shift latency-sensitive traffic from ${serverId} to healthy capacity if available, and keep any traffic reduction within the service runbook.`,
        `Measure latency at the host and service boundary; inspect queue depth, retries, dependency timings, and recent changes to locate where delay begins.`,
        `Restore traffic gradually when latency is stable. Address the confirmed bottleneck and add a latency trend alert with a service-level context.`
      ],
      network: [
        `If traffic is saturating ${serverId}, use the approved traffic-shaping or upstream mitigation policy and preserve essential service routes.`,
        `Check interface errors, drops, bandwidth, queue depth, and routing on ${serverId}; compare switch and host counters to isolate the congested segment.`,
        `Restore normal routing gradually after counters settle. Resolve the constrained link or workload and add capacity or congestion alerts.`
      ],
      power: [
        `Reduce non-essential load on ${serverId} and rely on verified redundant capacity; avoid power cycling until the electrical condition is understood.`,
        `Cross-check the power reading with the PDU or BMC, then inspect feed balance, PSU status, and recent electrical or workload changes.`,
        `Restore load only after the feed and redundant supply are stable. Correct the confirmed power issue and review rack-level capacity and alert thresholds.`
      ]
    };
    const actions = !hasSignal ? [
      serviceRisk,
      `Review the current ${signals} against the normal baseline and confirm that sensor timestamps and units are correct.`,
      `Continue standard monitoring on ${serverId}; keep existing alert thresholds and investigate only if the trend changes.`
    ] : playbooks[metric] || [
      serviceRisk,
      `Recheck ${signals} against an independent source and inspect the affected host and related telemetry before changing configuration.`,
      `After readings stabilize, restore normal workload gradually and add a targeted alert or runbook step for ${signals}.`
    ];
    const focus = metric ? metric.replaceAll('_', ' ') : hasSignal ? 'current telemetry' : 'baseline health';
    return [
      { title: `Contain ${focus}`, action: actions[0], expectedOutcome: 'Limits further impact while operators investigate.', tradeoff: 'Uses available headroom and may reduce throughput temporarily.' },
      { title: `Diagnose ${focus}`, action: actions[1], expectedOutcome: 'Confirms whether the signal reflects a host fault, workload, or sensor issue.', tradeoff: 'Requires time to compare independent readings and related systems.' },
      { title: 'Recover and prevent recurrence', action: actions[2], expectedOutcome: 'Restores service in a controlled way and reduces repeat incidents.', tradeoff: 'May require maintenance time or additional capacity.' }
    ];
  }

  function completeDiagnosis(diagnosis, serverData) {
    const fallbackSolutions = generateFallbackSolutions(serverData);
    const solutions = normalizeSolutions(diagnosis.solutions);
    const usedActions = new Set(solutions.map((item) => item.action.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()));
    fallbackSolutions.forEach((item) => {
      const key = item.action.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (solutions.length < 3 && !usedActions.has(key)) { solutions.push(item); usedActions.add(key); }
    });
    const verificationSteps = Array.isArray(diagnosis.verificationSteps)
      ? diagnosis.verificationSteps.map((step) => String(step).trim()).filter(Boolean).slice(0, 4)
      : [];
    return {
      ...diagnosis,
      solutions: solutions.slice(0, 3),
      verificationSteps: verificationSteps.length >= 2 ? verificationSteps : [
        `Confirm ${serverData.serverId}'s key readings with the host or an independent sensor.`,
        'Watch the next telemetry samples and related service signals before closing the incident.'
      ]
    };
  }

  /**
   * Deterministic Fallback Classifier
   * Ensures the system NEVER fails during demonstrations even without internet/API keys.
   */
  function generateFallbackDiagnosis(serverData) {
    const { serverId, latest, violations = [], correlation = {}, trends = {} } = serverData;

    let severity = 'LOW';
    let urgency = 2;
    let reason = `${serverId} operational metrics are within standard operating baselines.`;
    let recommendedAction = 'Maintain standard continuous monitoring schedule.';
    let confidence = 0.94;

    const hasCritViolation = violations.some((v) => v.level === 'CRITICAL');
    const hasWarnViolation = violations.length > 0;
    const isCorrelated = correlation.activeCorrelations && correlation.activeCorrelations.length > 0;

    if (hasCritViolation || (latest.temperature >= 80 && latest.cpu >= 85)) {
      severity = 'CRITICAL';
      urgency = 9;
      const criticalSignals = violations.filter((violation) => violation.level === 'CRITICAL').map((violation) => `${violation.metric.replaceAll('_', ' ')} ${violation.value}${violation.threshold !== undefined ? ` (threshold ${violation.threshold})` : ''}`);
      reason = `${serverId} has critical telemetry${criticalSignals.length ? `: ${criticalSignals.join('; ')}` : ' across thermal and workload signals'}. Treat the condition as an active infrastructure risk and confirm it against the source sensors.`;
      recommendedAction = generateFallbackSolutions(serverData)[0].action;
      confidence = 0.97;
    } else if (isCorrelated || latest.temperature >= 70 || latest.cpu >= 75 || latest.latency >= 100) {
      severity = 'HIGH';
      urgency = 7;
      reason = `${serverId} exhibits compound anomaly indicators: ${correlation.narrative || 'Thresholds exceeded across compute and cooling layers.'}`;
      recommendedAction = generateFallbackSolutions(serverData)[0].action;
      confidence = 0.92;
    } else if (hasWarnViolation || (trends.temperature && trends.temperature.direction.includes('INCREASING'))) {
      severity = 'MEDIUM';
      urgency = 5;
      reason = `${serverId} telemetry shows emerging metric escalation. Trends indicate steady rise towards warning barriers.`;
      recommendedAction = generateFallbackSolutions(serverData)[0].action;
      confidence = 0.88;
    }

    return {
      severity,
      urgency,
      reason,
      recommendedAction,
      solutions: generateFallbackSolutions(serverData),
      verificationSteps: [
        `Confirm ${serverId}'s key readings with the host or an independent sensor.`,
        'Watch the next telemetry samples and related service signals before closing the incident.'
      ],
      confidence,
      isFallback: true
    };
  }

  /**
   * Main Dispatcher: Analyzes telemetry via chosen AI API or Fallback
   */
  async function analyzeTelemetry(serverData) {
    const apiKey = getActiveApiKey();
    const provider = getActiveProvider();
    const model = getActiveModel();
    const promptText = buildTelemetryPrompt(serverData);

    // If key is default placeholder or empty, seamlessly use fallback without throwing
    const useGroqEnvKey = provider === 'groq' && (!apiKey || apiKey === 'YOUR_API_KEY_HERE' || apiKey.length < 5);
    if ((!apiKey || apiKey === 'YOUR_API_KEY_HERE' || apiKey.length < 5) && !useGroqEnvKey) {
      return {
        ...completeDiagnosis(generateFallbackDiagnosis(serverData), serverData),
        usedFallback: true,
        provider: provider,
        model: model,
        fallbackNotice: 'Watcher AI offline / no key — using deterministic fallback.'
      };
    }

    try {
      let result;
      if (provider === 'gemini') {
        result = await callGemini(apiKey, promptText, model);
      } else if (provider === 'groq') {
        result = await callGroq(apiKey, promptText, model);
      } else if (provider === 'openrouter') {
        result = await callOpenRouter(apiKey, promptText, model);
      } else {
        throw new Error(`Unknown provider: ${provider}`);
      }

      return {
        ...completeDiagnosis(result, serverData),
        usedFallback: false,
        provider: provider,
        model: model
      };
    } catch (err) {
      console.warn('AI API Call failed, falling back gracefully:', err.message);
      return {
        ...completeDiagnosis(generateFallbackDiagnosis(serverData), serverData),
        usedFallback: true,
        provider: provider,
        model: model,
        fallbackNotice: `Watcher AI temporarily unavailable (${err.message}) — using demo fallback.`
      };
    }
  }

  return {
    AI_CONFIG,
    getActiveApiKey,
    getActiveProvider,
    getActiveModel,
    buildTelemetryPrompt,
    analyzeTelemetry,
    generateFallbackDiagnosis
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = AIWatcher;
}

export default AIWatcher;
