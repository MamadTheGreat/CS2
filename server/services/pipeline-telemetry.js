/* MatchMind CS2 — In-Memory Admin Pipeline & Queue Telemetry Collector
 * (/server/services/pipeline-telemetry.js)
 *
 * Strictly zero-dependency, bounded rolling-window aggregator for the
 * admin-only "Pipeline & Queue Health" panel (/admin -> /api/admin/pipeline-health).
 *
 * Privacy & Zero-Secrets invariants:
 *   - Never records user IDs, emails, SteamIDs, demo filenames, URLs, or secrets.
 *   - Returns strictly `null` for averages/ratios when sample count is 0 (null-safe).
 */

export const MAX_PARSE_DURATION_SAMPLES = 200;
export const MAX_REPLAY_SIZE_SAMPLES = 200;
const MAX_ERROR_CODES_TRACKED = 24;
const MAX_PROVIDER_ERROR_ENTRIES = 12;

const ALLOWED_PROVIDER_ERROR_KEYS = new Set([
  'steam',
  'faceit',
  'esea',
  'renown',
  'gamersclub',
  'esportal',
]);

let totalCompletedJobs = 0;
let totalFailedJobs = 0;
let totalDedupeHits = 0;
let demoExpiredCount = 0;
let parseDurationSamplesMs = [];
let replaySizeSamplesBytes = [];
const errorsByCode = new Map();
const providerErrors = new Map();
let lastCompletedAt = null;
let lastFailedAt = null;

function sanitizeCode(raw, fallback = 'UNKNOWN') {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function pushBounded(arr, value, maxLen) {
  arr.push(value);
  if (arr.length > maxLen) {
    arr.splice(0, arr.length - maxLen);
  }
}

export function recordPipelineJobCompleted({
  durationMs = null,
  replaySizeBytes = null,
  dedupeHit = false,
} = {}) {
  totalCompletedJobs += 1;
  lastCompletedAt = new Date().toISOString();
  if (dedupeHit) {
    totalDedupeHits += 1;
  } else if (Number.isFinite(Number(durationMs)) && Number(durationMs) >= 0) {
    pushBounded(
      parseDurationSamplesMs,
      Math.round(Number(durationMs)),
      MAX_PARSE_DURATION_SAMPLES
    );
  }
  const replayBytes = Number(replaySizeBytes);
  if (Number.isFinite(replayBytes) && replayBytes > 0) {
    pushBounded(
      replaySizeSamplesBytes,
      Math.round(replayBytes),
      MAX_REPLAY_SIZE_SAMPLES
    );
  }
}

export function recordPipelineJobError({
  errorCode = '',
  syncStatus = '',
  providerId = '',
} = {}) {
  totalFailedJobs += 1;
  lastFailedAt = new Date().toISOString();

  const normalizedSync = String(syncStatus || '').trim().toLowerCase();
  const safeCode = sanitizeCode(errorCode, normalizedSync === 'demo_expired' ? 'DEMO_EXPIRED' : 'PIPELINE_ERROR');

  if (normalizedSync === 'demo_expired' || safeCode === 'DEMO_EXPIRED') {
    demoExpiredCount += 1;
  }

  if (errorsByCode.has(safeCode)) {
    errorsByCode.set(safeCode, (errorsByCode.get(safeCode) || 0) + 1);
  } else if (errorsByCode.size < MAX_ERROR_CODES_TRACKED) {
    errorsByCode.set(safeCode, 1);
  } else {
    errorsByCode.set('OTHER', (errorsByCode.get('OTHER') || 0) + 1);
  }

  const pid = String(providerId || '').trim().toLowerCase();
  if (pid && ALLOWED_PROVIDER_ERROR_KEYS.has(pid)) {
    recordProviderAdapterError({ providerId: pid, code: safeCode });
  }
}

export function recordProviderAdapterError({ providerId = '', code = 'ERROR' } = {}) {
  const pid = String(providerId || '').trim().toLowerCase();
  if (!pid || !ALLOWED_PROVIDER_ERROR_KEYS.has(pid)) return;
  const safeCode = sanitizeCode(code, 'ERROR');
  const existing = providerErrors.get(pid);
  if (!existing && providerErrors.size >= MAX_PROVIDER_ERROR_ENTRIES) return;
  providerErrors.set(pid, {
    providerId: pid,
    errorCount: (existing?.errorCount || 0) + 1,
    lastCode: safeCode,
    lastAt: new Date().toISOString(),
  });
}

export function getPipelineTelemetrySnapshot() {
  const totalFinished = totalCompletedJobs + totalFailedJobs;

  const parseCount = parseDurationSamplesMs.length;
  const avgParseDurationMs = parseCount > 0
    ? Math.round(parseDurationSamplesMs.reduce((s, v) => s + v, 0) / parseCount)
    : null;
  const maxParseDurationMs = parseCount > 0
    ? Math.max(...parseDurationSamplesMs)
    : null;

  const replayCount = replaySizeSamplesBytes.length;
  const avgReplaySizeBytes = replayCount > 0
    ? Math.round(replaySizeSamplesBytes.reduce((s, v) => s + v, 0) / replayCount)
    : null;

  const demoExpiredRatePct = totalFinished > 0
    ? Number(((demoExpiredCount / totalFinished) * 100).toFixed(1))
    : null;

  const dedupeHitRatePct = totalCompletedJobs > 0
    ? Number(((totalDedupeHits / totalCompletedJobs) * 100).toFixed(1))
    : null;

  const recentErrorsByCode = Array.from(errorsByCode.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([code, count]) => ({ code, count }));

  const providerErrorsObj = {};
  for (const [pid, info] of providerErrors.entries()) {
    providerErrorsObj[pid] = {
      errorCount: info.errorCount,
      lastCode: info.lastCode,
      lastAt: info.lastAt,
    };
  }

  return {
    totalCompletedJobs,
    totalFailedJobs,
    totalDedupeHits,
    dedupeHitRatePct,
    demoExpiredCount,
    demoExpiredRatePct,
    avgParseDurationMs,
    maxParseDurationMs,
    parseSampleCount: parseCount,
    avgReplaySizeBytes,
    replaySampleCount: replayCount,
    lastCompletedAt,
    lastFailedAt,
    recentErrorsByCode,
    providerErrors: providerErrorsObj,
  };
}

export function resetPipelineTelemetryForTest() {
  totalCompletedJobs = 0;
  totalFailedJobs = 0;
  totalDedupeHits = 0;
  demoExpiredCount = 0;
  parseDurationSamplesMs = [];
  replaySizeSamplesBytes = [];
  errorsByCode.clear();
  providerErrors.clear();
  lastCompletedAt = null;
  lastFailedAt = null;
}
