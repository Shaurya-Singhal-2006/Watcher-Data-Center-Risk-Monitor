/**
 * THE WATCHER — Risk Engine & Algorithmic Diagnostics
 * 
 * Implements:
 * 1. Threshold Breach Evaluation
 * 2. Multi-Metric Historical Trend & Rate-of-Change Analysis
 * 3. Correlated Multi-Vector Anomaly Detection
 * 4. TIME BOMB: Time-to-Critical Estimation Engine
 * 5. Composite Risk Calculation (0.40 Sev + 0.20 Thresh + 0.20 Trend + 0.10 Time + 0.10 Corr)
 * 6. SORT FIRST: Priority Queue Sorter (Severity -> Urgency -> Recency)
 */

const RiskEngine = (function () {
  // Configurable Metric Thresholds
  const THRESHOLDS = {
    cpu: { warning: 75, critical: 90, unit: '%', type: 'above' },
    memory: { warning: 75, critical: 90, unit: '%', type: 'above' },
    temperature: { warning: 70, critical: 80, unit: '°C', type: 'above' },
    disk: { warning: 75, critical: 90, unit: '%', type: 'above' },
    latency: { warning: 100, critical: 200, unit: 'ms', type: 'above' },
    fan_speed: { warning: 1500, critical: 1000, unit: 'RPM', type: 'below' },
    power: { warning: 80, critical: 95, unit: '%', type: 'above' }
  };

  const SEVERITY_SCORES = {
    LOW: 20,
    MEDIUM: 45,
    HIGH: 70,
    CRITICAL: 95
  };

  const SEVERITY_WEIGHTS = {
    CRITICAL: 4,
    HIGH: 3,
    MEDIUM: 2,
    LOW: 1
  };

  /**
   * Check threshold status of an individual metric
   */
  function checkMetricThreshold(metric, value) {
    const cfg = THRESHOLDS[metric];
    if (!cfg) return { status: 'NORMAL', level: 0 };

    if (cfg.type === 'above') {
      if (value >= cfg.critical) return { status: 'CRITICAL', level: 2, threshold: cfg.critical };
      if (value >= cfg.warning) return { status: 'WARNING', level: 1, threshold: cfg.warning };
      return { status: 'NORMAL', level: 0 };
    } else {
      // Inverted (e.g. fan speed below threshold is dangerous)
      if (value <= cfg.critical) return { status: 'CRITICAL', level: 2, threshold: cfg.critical };
      if (value <= cfg.warning) return { status: 'WARNING', level: 1, threshold: cfg.warning };
      return { status: 'NORMAL', level: 0 };
    }
  }

  /**
   * Analyze linear trend and rate of change for a time-series metric array
   * Returns: { direction: 'RAPIDLY INCREASING' | 'INCREASING' | 'STABLE' | 'DECREASING', rate: number, label: string }
   */
  function calculateMetricTrend(values, metricName) {
    if (!values || values.length < 2) {
      return { direction: 'STABLE', rate: 0, label: 'Stable', symbol: '→' };
    }

    const n = values.length;
    // Calculate simple delta between recent points and overall slope
    const first = values[0];
    const last = values[n - 1];
    const delta = last - first;
    const ratePerStep = delta / (n - 1);

    // Heuristics for rate severity based on metric
    const absRate = Math.abs(ratePerStep);
    let direction = 'STABLE';
    let symbol = '→';

    if (delta > 0) {
      if (metricName === 'temperature' && ratePerStep >= 2.0) {
        direction = 'RAPIDLY INCREASING';
        symbol = '↑↑';
      } else if (metricName === 'cpu' && ratePerStep >= 5.0) {
        direction = 'RAPIDLY INCREASING';
        symbol = '↑↑';
      } else if (absRate > 0.5) {
        direction = 'INCREASING';
        symbol = '↑';
      }
    } else if (delta < 0) {
      if (metricName === 'fan_speed' && ratePerStep <= -100) {
        direction = 'RAPIDLY DECREASING';
        symbol = '↓↓';
      } else if (absRate > 0.5) {
        direction = 'DECREASING';
        symbol = '↓';
      }
    }

    const sign = ratePerStep >= 0 ? '+' : '';
    const unit = THRESHOLDS[metricName] ? THRESHOLDS[metricName].unit : '';
    const label = `${direction} (${sign}${ratePerStep.toFixed(1)}${unit}/min)`;

    return {
      direction,
      rate: ratePerStep,
      delta,
      label,
      symbol
    };
  }

  /**
   * Calculate Time Bomb metric: Estimated Time until a trending metric reaches critical threshold
   * Formula: timeRemaining = (criticalThreshold - currentValue) / rateOfChange
   */
  function estimateTimeToCritical(serverHistory) {
    if (!serverHistory || serverHistory.length < 3) {
      return {
        hasEstimate: false,
        formattedTime: 'Insufficient historical data',
        secondsRemaining: null,
        metric: null,
        message: 'Insufficient historical data to project trajectory.'
      };
    }

    const latest = serverHistory[serverHistory.length - 1];
    let shortestSeconds = Infinity;
    let criticalMetric = null;

    // Check each metric with critical threshold
    const testMetrics = ['temperature', 'cpu', 'memory', 'latency', 'fan_speed'];

    testMetrics.forEach((m) => {
      const values = serverHistory.map((row) => (m === 'fan_speed' ? row.fanSpeed : row[m]));
      const trend = calculateMetricTrend(values, m);
      const curr = m === 'fan_speed' ? latest.fanSpeed : latest[m];
      const cfg = THRESHOLDS[m];

      if (!cfg) return;

      if (cfg.type === 'above') {
        // If already critical
        if (curr >= cfg.critical) {
          shortestSeconds = 0;
          criticalMetric = m;
        } else if (trend.rate > 0) {
          const deltaNeeded = cfg.critical - curr;
          const minutesNeeded = deltaNeeded / trend.rate;
          const seconds = minutesNeeded * 60;
          if (seconds > 0 && seconds < shortestSeconds) {
            shortestSeconds = seconds;
            criticalMetric = m;
          }
        }
      } else {
        // Fan speed decreasing towards critical
        if (curr <= cfg.critical) {
          shortestSeconds = 0;
          criticalMetric = m;
        } else if (trend.rate < 0) {
          const deltaNeeded = curr - cfg.critical;
          const minutesNeeded = deltaNeeded / Math.abs(trend.rate);
          const seconds = minutesNeeded * 60;
          if (seconds > 0 && seconds < shortestSeconds) {
            shortestSeconds = seconds;
            criticalMetric = m;
          }
        }
      }
    });

    if (shortestSeconds === Infinity) {
      return {
        hasEstimate: false,
        formattedTime: 'NOMINAL (No critical trend)',
        secondsRemaining: null,
        metric: null,
        message: 'No metric currently tracking towards critical breach.'
      };
    }

    if (shortestSeconds === 0) {
      return {
        hasEstimate: true,
        formattedTime: '00:00 (BREACHED)',
        secondsRemaining: 0,
        metric: criticalMetric,
        message: `Critical threshold breached for ${criticalMetric}. Immediate action required!`
      };
    }

    const mins = Math.floor(shortestSeconds / 60);
    const secs = Math.floor(shortestSeconds % 60);
    const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    return {
      hasEstimate: true,
      formattedTime: formatted,
      secondsRemaining: shortestSeconds,
      metric: criticalMetric,
      message: `Estimated ${formatted} until ${criticalMetric} breaches critical threshold.`
    };
  }

  /**
   * Correlated Anomaly Detection
   * Evaluates combinations of abnormal signals occurring simultaneously on the same server.
   */
  function detectCorrelatedAnomalies(serverHistory) {
    if (!serverHistory || serverHistory.length === 0) return null;

    const latest = serverHistory[serverHistory.length - 1];
    const violations = [];
    const trends = {};

    const metrics = ['cpu', 'memory', 'temperature', 'latency', 'fan_speed', 'disk', 'power'];
    metrics.forEach((m) => {
      const val = m === 'fan_speed' ? latest.fanSpeed : latest[m];
      const check = checkMetricThreshold(m, val);
      if (check.level > 0) {
        violations.push({ metric: m, level: check.status, value: val, threshold: check.threshold });
      }

      if (serverHistory.length >= 2) {
        const historyVals = serverHistory.map((r) => (m === 'fan_speed' ? r.fanSpeed : r[m]));
        trends[m] = calculateMetricTrend(historyVals, m);
      }
    });

    // Check for high-impact multi-vector pattern:
    // CPU high/increasing + Temperature high/increasing + Fan dropping + Latency climbing
    const cpuHot = (latest.cpu > 70) || (trends.cpu && trends.cpu.direction.includes('INCREASING'));
    const tempHot = (latest.temperature > 65) || (trends.temperature && trends.temperature.direction.includes('INCREASING'));
    const fanFailing = (latest.fanSpeed < 1800) || (trends.fan_speed && trends.fan_speed.direction.includes('DECREASING'));
    const latencyLag = (latest.latency > 80) || (trends.latency && trends.latency.direction.includes('INCREASING'));

    const activeCorrelations = [];
    let severity = 'LOW';
    let correlationScore = 10;

    if (cpuHot && tempHot && fanFailing) {
      activeCorrelations.push('Thermal-Workload Coupling (CPU + Temp rising while Fan declining)');
      severity = 'CRITICAL';
      correlationScore = 95;
    } else if (cpuHot && tempHot) {
      activeCorrelations.push('High Thermal Load (CPU & Temp co-escalation)');
      severity = 'HIGH';
      correlationScore = 75;
    } else if (latencyLag && cpuHot) {
      activeCorrelations.push('Resource Saturation (CPU + Latency bottleneck)');
      severity = 'HIGH';
      correlationScore = 70;
    } else if (violations.length >= 3) {
      activeCorrelations.push('Multi-Threshold Compound Warning (>= 3 anomalous metrics)');
      severity = 'HIGH';
      correlationScore = 65;
    } else if (violations.length >= 1) {
      activeCorrelations.push('Isolated Threshold Warning');
      severity = violations.some((v) => v.level === 'CRITICAL') ? 'HIGH' : 'MEDIUM';
      correlationScore = 40;
    }

    const narrative = activeCorrelations.length > 0
      ? `${latest.serverId} exhibits ${activeCorrelations.join(' & ')}.`
      : `${latest.serverId} shows balanced operational metrics.`;

    return {
      serverId: latest.serverId,
      violations,
      trends,
      activeCorrelations,
      severity,
      correlationScore,
      narrative
    };
  }

  /**
   * Calculate Server Health Status
   */
  function evaluateServerHealth(latestRow) {
    if (!latestRow) return { status: 'HEALTHY', badgeClass: 'status-healthy', violations: [] };

    const violations = [];
    let hasCritical = false;
    let hasWarning = false;

    const check = (m, val) => {
      const res = checkMetricThreshold(m, val);
      if (res.level === 2) {
        hasCritical = true;
        violations.push(`${m} (${val}) >= ${res.threshold}`);
      } else if (res.level === 1) {
        hasWarning = true;
        violations.push(`${m} (${val}) >= ${res.threshold}`);
      }
    };

    check('cpu', latestRow.cpu);
    check('memory', latestRow.memory);
    check('temperature', latestRow.temperature);
    check('disk', latestRow.disk);
    check('latency', latestRow.latency);
    check('fan_speed', latestRow.fanSpeed);
    check('power', latestRow.power);

    if (hasCritical) {
      return { status: 'CRITICAL', badgeClass: 'status-critical', icon: '🔴', violations };
    }
    if (hasWarning) {
      return { status: 'WARNING', badgeClass: 'status-warning', icon: '🟡', violations };
    }
    return { status: 'HEALTHY', badgeClass: 'status-healthy', icon: '🟢', violations };
  }

  /**
   * Risk Engine Master Formula
   * 
   * Weights:
   * 40% Severity Score (LOW=20, MEDIUM=45, HIGH=70, CRITICAL=95)
   * 20% Threshold Score (proportion of breached metrics)
   * 20% Trend Escalation Score (number of rapidly increasing metrics)
   * 10% Time Pressure Score (urgency based on time-to-critical)
   * 10% Correlated Anomalies Score
   * 
   * Formula:
   * riskScore = 0.40 * severityScore + 0.20 * thresholdScore + 0.20 * trendScore + 0.10 * timePressure + 0.10 * correlationScore
   */
  function calculateCompositeRisk(diagnostics) {
    const {
      highestSeverity = 'LOW',
      thresholdScore = 0,
      trendScore = 0,
      timePressureScore = 0,
      correlationScore = 0
    } = diagnostics;

    const severityScore = SEVERITY_SCORES[highestSeverity] || SEVERITY_SCORES.LOW;

    // Calculate individual weighted components
    const severityContrib = 0.40 * severityScore;
    const thresholdContrib = 0.20 * Math.min(100, Math.max(0, thresholdScore));
    const trendContrib = 0.20 * Math.min(100, Math.max(0, trendScore));
    const timePressureContrib = 0.10 * Math.min(100, Math.max(0, timePressureScore));
    const correlationContrib = 0.10 * Math.min(100, Math.max(0, correlationScore));

    const rawTotal = severityContrib + thresholdContrib + trendContrib + timePressureContrib + correlationContrib;
    const clampedTotal = Math.min(100, Math.max(0, Math.round(rawTotal * 10) / 10));

    // Determine Risk Level Range
    // 0–29: LOW, 30–49: MEDIUM, 50–74: HIGH, 75–100: CRITICAL
    let level = 'LOW';
    let levelClass = 'level-low';

    if (clampedTotal >= 75) {
      level = 'CRITICAL';
      levelClass = 'level-critical';
    } else if (clampedTotal >= 50) {
      level = 'HIGH';
      levelClass = 'level-high';
    } else if (clampedTotal >= 30) {
      level = 'MEDIUM';
      levelClass = 'level-medium';
    }

    return {
      score: clampedTotal,
      level,
      levelClass,
      breakdown: {
        severityScore,
        severityContrib: Math.round(severityContrib * 10) / 10,
        thresholdScore,
        thresholdContrib: Math.round(thresholdContrib * 10) / 10,
        trendScore,
        trendContrib: Math.round(trendContrib * 10) / 10,
        timePressureScore,
        timePressureContrib: Math.round(timePressureContrib * 10) / 10,
        correlationScore,
        correlationContrib: Math.round(correlationContrib * 10) / 10
      }
    };
  }

  /**
   * SORT FIRST: Priority Queue Sorter (Mandatory Requirement)
   * Sort by:
   * 1. Severity (CRITICAL=4, HIGH=3, MEDIUM=2, LOW=1)
   * 2. Urgency (higher first)
   * 3. Recency (newer timestamp first)
   */
  function sortFirstPriorityQueue(incidents) {
    if (!incidents || !Array.isArray(incidents)) return [];

    return [...incidents].sort((a, b) => {
      // 1. Severity weight
      const weightA = SEVERITY_WEIGHTS[a.severity] || 0;
      const weightB = SEVERITY_WEIGHTS[b.severity] || 0;
      if (weightB !== weightA) {
        return weightB - weightA; // Highest severity first
      }

      // 2. Urgency score (1-10)
      const urgencyA = a.urgency || 0;
      const urgencyB = b.urgency || 0;
      if (urgencyB !== urgencyA) {
        return urgencyB - urgencyA; // Higher urgency first
      }

      // 3. Recency (newest timestamp first)
      const timeA = a.timestamp || '';
      const timeB = b.timestamp || '';
      return timeB.localeCompare(timeA);
    });
  }

  return {
    THRESHOLDS,
    SEVERITY_SCORES,
    SEVERITY_WEIGHTS,
    checkMetricThreshold,
    calculateMetricTrend,
    estimateTimeToCritical,
    detectCorrelatedAnomalies,
    evaluateServerHealth,
    calculateCompositeRisk,
    sortFirstPriorityQueue
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = RiskEngine;
}

export default RiskEngine;
