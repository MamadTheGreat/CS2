/* CS2 Coach Gemini Interactions Client, Timeouts, Error Mapping & Tool Bridge (/server/services/gemini.js)
 * Centralizes GoogleGenAI client creation, timeout wrappers, retry classification,
 * BYOK key verification, output_text extraction, and allowlisted coach tool wiring.
 */
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { normalizeServerLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { redactApiKeySecrets, maskGeminiApiKey, extractGeminiErrorInfo, mapByokUpstreamError } from './byok.js';
import {
  ALLOWLISTED_COACH_TOOLS,
  ALLOWLISTED_COACH_TOOL_NAMES,
  MAX_COACH_TOOL_CALLS_PER_TURN,
  isAllowlistedCoachTool,
  getCoachGeminiFunctionDeclarations,
  validateCoachToolCall,
  validateCoachToolCallsBatch,
} from './ai-tools/registry.js';
import {
  PERSONAL_STRAT_DRIVE_PATH,
  CLUB_STRAT_ENDPOINT,
  extractDynamicClubTerms,
  containsClubNameLeak,
  scrubClubLeakText,
  scrubClubLeaksInValue,
  resolveCoachSpacePolicy,
  buildAuthorizedCoachMatchCatalog,
  validateCoachActionOwnershipAndScope,
} from './ai-tools/ownership-guard.js';
import {
  listMapCalloutsForPrompt,
  suggestNearestCallouts,
} from './ai-tools/callout-catalog.js';
import { compileStratDiagramToolCall } from './ai-tools/strat-compiler.js';

export {
  ALLOWLISTED_COACH_TOOLS,
  ALLOWLISTED_COACH_TOOL_NAMES,
  MAX_COACH_TOOL_CALLS_PER_TURN,
  isAllowlistedCoachTool,
  getCoachGeminiFunctionDeclarations,
  validateCoachToolCall,
  validateCoachToolCallsBatch,
  PERSONAL_STRAT_DRIVE_PATH,
  CLUB_STRAT_ENDPOINT,
  extractDynamicClubTerms,
  containsClubNameLeak,
  scrubClubLeakText,
  scrubClubLeaksInValue,
  resolveCoachSpacePolicy,
  buildAuthorizedCoachMatchCatalog,
  validateCoachActionOwnershipAndScope,
};

export const MAX_STRAT_SELF_CORRECTIONS = 1;

export const HARD_STRAT_COMPILER_ERROR_CODES = new Set([
  'UTILITY_NOT_IN_INVENTORY',
  'UTILITY_INVENTORY_UNVERIFIED_BLOCKED',
  'OFF_MAP_VOID',
  'UNREACHABLE_PATH',
  'OUT_OF_MAP_BOUNDS',
  'CROSS_DECK_PATH_FORBIDDEN',
  'CROSS_DECK_LEVEL_MISMATCH',
  'MISSING_REQUIRED_FIELD',
  'DEAD_PLAYER',
  'UNKNOWN_CALLOUT',
  'MISSING_LOCATION',
  'ZERO_LENGTH_SIGHTLINE',
  'HOLD_ANGLE_TARGET_REQUIRED',
  'UNKNOWN_TARGET_ACTOR',
  'UNKNOWN_CHOKE_POINT',
  'HOLD_ANGLE_BLOCKED_BY_WALL',
  'BEFORE_ELEMENTS_FORBIDDEN_FOR_LLM',
]);

export const COACH_TOOL_DEFAULTS = Object.freeze({
  maxCallsPerTurn: MAX_COACH_TOOL_CALLS_PER_TURN,
  defaultStatus: 'proposal',
  defaultMode: 'proposal',
  maxStratCorrections: MAX_STRAT_SELF_CORRECTIONS,
});

const GEMINI_KEY_COOLDOWN_MAX_ENTRIES = 100;
const geminiKeyCooldownMap = new Map();

function parseGeminiKeyList(raw) {
  const out = [];
  for (const part of String(raw || '').split(/[,;\r\n]+/)) {
    const cleaned = part.trim().replace(/^['"]+|['"]+$/g, '').trim();
    if (cleaned) out.push(cleaned);
  }
  return out;
}

export function getConfiguredGeminiApiKeys() {
  const seen = new Set();
  const orderedSources = [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEYS,
  ];
  for (let i = 0; i <= 10; i++) {
    orderedSources.push(process.env[`GEMINI_API_KEY_${i}`]);
  }
  orderedSources.push(
    process.env.GOOGLE_API_KEY,
    process.env.GOOGLE_GENAI_API_KEY
  );
  for (const src of orderedSources) {
    for (const key of parseGeminiKeyList(src)) {
      if (!seen.has(key)) seen.add(key);
    }
  }
  return Array.from(seen);
}

export function hasConfiguredGeminiApiKey() {
  return getConfiguredGeminiApiKeys().length > 0;
}

export function redactAllGeminiEnvSecrets(text) {
  let out = redactApiKeySecrets(text);
  for (const key of getConfiguredGeminiApiKeys()) {
    out = redactApiKeySecrets(out, key);
  }
  return out;
}

function hashGeminiKey(key) {
  return crypto.createHash('sha256').update(String(key || '')).digest('hex').slice(0, 16);
}

function getGeminiKeyCooldown(key, model = '') {
  const now = Date.now();
  const keyHash = hashGeminiKey(key);
  const scopes = model ? [`${keyHash}:*`, `${keyHash}:${model}`] : [`${keyHash}:*`];
  for (const mapKey of scopes) {
    const entry = geminiKeyCooldownMap.get(mapKey);
    if (!entry) continue;
    if (now >= entry.untilMs) {
      geminiKeyCooldownMap.delete(mapKey);
      continue;
    }
    return entry;
  }
  return null;
}

function markGeminiKeyCooldown(key, modelScope, durationMs, status = 429, message = '') {
  if (geminiKeyCooldownMap.size >= GEMINI_KEY_COOLDOWN_MAX_ENTRIES) {
    const firstKey = geminiKeyCooldownMap.keys().next().value;
    if (firstKey) geminiKeyCooldownMap.delete(firstKey);
  }
  const keyHash = hashGeminiKey(key);
  const scope = String(modelScope || '*').trim() || '*';
  geminiKeyCooldownMap.set(`${keyHash}:${scope}`, {
    untilMs: Date.now() + Math.max(5_000, Number(durationMs) || 60_000),
    status,
    message: redactAllGeminiEnvSecrets(String(message || '')).slice(0, 180),
  });
}

export function resetGeminiKeyPoolForTest() {
  geminiKeyCooldownMap.clear();
}

function classifyKeyRotationError(err, key = '') {
  const info = extractGeminiErrorInfo(err, key);
  const isAuthOrKeyInvalid =
    /API_KEY_INVALID|API key not valid|invalid api key|PERMISSION_DENIED|FAILED_PRECONDITION|location is not supported/i.test(info.combined) ||
    info.status === 403;
  const isQuotaOrRateLimit =
    info.status === 429 ||
    /RESOURCE_EXHAUSTED|quota|rate limit/i.test(info.combined);
  return {
    rotate: isAuthOrKeyInvalid || isQuotaOrRateLimit,
    isAuthOrKeyInvalid,
    isQuotaOrRateLimit,
    info,
  };
}

export function getGeminiClient(locale = 'fa', apiKeyOverride = '', options = {}) {
  const createClient = typeof options?.createClient === 'function' ? options.createClient : null;
  const buildRawClient = (apiKey) =>
    createClient
      ? createClient(apiKey)
      : new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

  const override = String(apiKeyOverride || '').trim();
  if (override) {
    return buildRawClient(override);
  }

  const keys = getConfiguredGeminiApiKeys();
  if (!keys.length) {
    throw createError(tServer(locale, 'geminiKeyMissing'), 503);
  }
  if (keys.length === 1 && !createClient) {
    return buildRawClient(keys[0]);
  }

  const runWithKeyPool = async (model, execFn) => {
    const currentKeys = getConfiguredGeminiApiKeys();
    const candidateList = currentKeys.length ? currentKeys : keys;
    const activeKeys = [];
    let newestCooldownEntry = null;
    for (const k of candidateList) {
      const cd = getGeminiKeyCooldown(k, model);
      if (cd) {
        if (!newestCooldownEntry || cd.untilMs > newestCooldownEntry.untilMs) {
          newestCooldownEntry = cd;
        }
      } else {
        activeKeys.push(k);
      }
    }

    if (!activeKeys.length) {
      const cdStatus = newestCooldownEntry?.status || 429;
      const cdErr = createError(
        newestCooldownEntry?.message ||
          (cdStatus === 403
            ? 'PERMISSION_DENIED: All configured Gemini API keys failed authorization'
            : 'RESOURCE_EXHAUSTED: All configured Gemini API keys reached quota cooldown'),
        cdStatus
      );
      cdErr.fromKeyPoolCooldown = true;
      throw cdErr;
    }

    let lastErr = null;
    for (let idx = 0; idx < activeKeys.length; idx++) {
      const key = activeKeys[idx];
      const rawClient = buildRawClient(key);
      try {
        return await execFn(rawClient, key);
      } catch (err) {
        const classified = classifyKeyRotationError(err, key);
        if (!classified.rotate) {
          throw err;
        }
        lastErr = err;
        const isDailyQuota = /PerDay|FreeTier|retryDelay|GenerateRequestsPerDay/i.test(classified.info.combined);
        if (classified.isAuthOrKeyInvalid) {
          markGeminiKeyCooldown(key, '*', 30 * 60_000, classified.info.status || 403, classified.info.googleMessage);
        } else {
          markGeminiKeyCooldown(
            key,
            model || '*',
            isDailyQuota ? 15 * 60_000 : 65_000,
            classified.info.status || 429,
            classified.info.googleMessage
          );
        }
        const keyLabel = `${candidateList.indexOf(key) + 1}/${candidateList.length} (${maskGeminiApiKey(key)})`;
        console.warn(
          `[gemini/key-pool] key ${keyLabel} failed for model=${model || '*'} status=${classified.info.status || 0} gStatus=${classified.info.googleStatus || '-'}; ${idx + 1 < activeKeys.length ? 'rotating to next key' : 'no remaining active keys'}`
        );
      }
    }
    throw lastErr;
  };

  return {
    interactions: {
      create: (reqPayload, ...rest) =>
        runWithKeyPool(reqPayload?.model || '', (client) =>
          client.interactions.create(reqPayload, ...rest)
        ),
    },
    models: {
      generateContent: (reqPayload, ...rest) =>
        runWithKeyPool(reqPayload?.model || '', (client) =>
          client.models.generateContent(reqPayload, ...rest)
        ),
      embedContent: (reqPayload, ...rest) =>
        runWithKeyPool(reqPayload?.model || '', (client) =>
          client.models.embedContent(reqPayload, ...rest)
        ),
    },
  };
}

export function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(createError(label || 'Request timed out', 503));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

export async function verifyGeminiApiKeyLive(rawKey, locale = 'fa') {
  const ai = getGeminiClient(locale, rawKey);
  const timeoutLabel = normalizeServerLocale(locale) === 'en'
    ? 'Gemini key verification timed out.'
    : 'زمان تست کلید Gemini به پایان رسید.';
  const attempts = [
    { model: 'gemini-helium', timeoutMs: 20000, thinkingLevel: 'minimal' },
    { model: 'gemini-3.5-flash-lite', timeoutMs: 15000, thinkingLevel: null },
  ];
  let lastErr = null;
  for (let i = 0; i < attempts.length; i++) {
    const att = attempts[i];
    try {
      const req = {
        model: att.model,
        input: 'Reply with OK',
        store: false,
      };
      if (att.thinkingLevel) {
        req.generation_config = { thinking_level: att.thinkingLevel };
      }
      const interaction = await withTimeout(
        ai.interactions.create(req),
        att.timeoutMs,
        timeoutLabel
      );
      const ok = typeof interaction?.output_text === 'string' && interaction.output_text.trim().length > 0;
      return {
        ok: true,
        model: att.model,
        verifiedAt: new Date().toISOString(),
        hasOutput: ok,
      };
    } catch (err) {
      lastErr = err;
      const info = extractGeminiErrorInfo(err, rawKey);
      const isHardAuthOrRegion =
        /API_KEY_INVALID|API key not valid|invalid api key|PERMISSION_DENIED|FAILED_PRECONDITION|location is not supported/i.test(info.combined) ||
        info.status === 401 ||
        info.status === 403;
      console.warn(
        `[byok/verify] attempt ${i + 1}/${attempts.length} (${att.model}) failed status=${info.status || 0} gStatus=${info.googleStatus || '-'} reason=${info.googleReason || '-'} msg=${info.googleMessage.slice(0, 140)}`
      );
      if (isHardAuthOrRegion || i === attempts.length - 1) {
        throw mapByokUpstreamError(err, locale, rawKey);
      }
    }
  }
  throw mapByokUpstreamError(lastErr, locale, rawKey);
}

export function isModelFallbackEligibleError(err, secretToRedact = '') {
  const info = extractGeminiErrorInfo(err, secretToRedact);
  if (
    /API_KEY_INVALID|API key not valid|invalid api key|PERMISSION_DENIED|FAILED_PRECONDITION|location is not supported/i.test(info.combined) ||
    info.status === 403
  ) {
    return false;
  }
  if (isRetryableGeminiError(err, secretToRedact)) return true;
  return (
    info.status === 400 ||
    info.status === 404 ||
    /NOT_FOUND|INVALID_ARGUMENT|model.*not found/i.test(info.combined)
  );
}

export function isRetryableGeminiError(err, secretToRedact = '') {
  const info = extractGeminiErrorInfo(err, secretToRedact);
  const msg = info.combined;
  const status = info.status;
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|quota|rate limit|timeout|timed out|ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed/i.test(msg)
  );
}

export function mapGeminiError(err, locale = 'fa', secretToRedact = '') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const info = extractGeminiErrorInfo(err, secretToRedact);
  const safeGoogleMsg = redactAllGeminiEnvSecrets(info.googleMessage);
  const msg = info.combined;
  const status = info.status;
  let outErr;
  if (secretToRedact) {
    return mapByokUpstreamError(err, norm, secretToRedact);
  }
  console.warn(
    `[gemini] error status=${status || 0} gStatus=${info.googleStatus || '-'} reason=${info.googleReason || '-'} msg=${safeGoogleMsg.slice(0, 180)}`
  );
  if (/location is not supported|FAILED_PRECONDITION/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiRegion'), 403);
  } else if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiQuota'), 429);
  } else if (status === 503 || status === 504 || /UNAVAILABLE|high demand|overloaded|timed out|timeout|ETIMEDOUT|ECONNRESET|ENOTFOUND|fetch failed/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiBusy'), 503);
  } else if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID|API key not valid|invalid api key/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiAuth'), 403);
  } else if (status === 404 || /NOT_FOUND|model.*not found/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiModelUnavailable'), 404);
  } else if (status === 400 || /INVALID_ARGUMENT/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiInvalidRequest'), 400);
  } else {
    outErr = createError(tServer(norm, 'geminiGeneric'), status >= 400 && status < 600 ? status : 502);
  }
  outErr.isMappedGeminiError = true;
  return outErr;
}

export function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const parts = [];
  const entries = Array.isArray(interaction?.steps) && interaction.steps.length > 0
    ? interaction.steps
    : (Array.isArray(interaction?.outputs) ? interaction.outputs : []);
  for (const step of entries) {
    if (!step) continue;
    if (step.type === 'text' && typeof step.text === 'string') {
      parts.push(step.text);
      continue;
    }
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          parts.push(block.text);
        }
      }
    }
  }
  return parts.join('\n').trim();
}

const GEMINI_UNSUPPORTED_SCHEMA_KEYS = new Set([
  'additionalProperties',
  'minLength',
  'maxLength',
  'minProperties',
  'maxProperties',
  'uniqueItems',
  'contains',
  'minContains',
  'maxContains',
]);

export function sanitizeSchemaForGemini(node) {
  if (Array.isArray(node)) {
    return node.map((item) => sanitizeSchemaForGemini(item));
  }
  if (!node || typeof node !== 'object') {
    return node;
  }
  const clean = {};
  for (const [k, v] of Object.entries(node)) {
    if (GEMINI_UNSUPPORTED_SCHEMA_KEYS.has(k)) continue;
    if (k === 'properties' && v && typeof v === 'object' && !Array.isArray(v)) {
      const nextProps = {};
      for (const [pk, pv] of Object.entries(v)) {
        nextProps[pk] = sanitizeSchemaForGemini(pv);
      }
      clean.properties = nextProps;
    } else {
      clean[k] = sanitizeSchemaForGemini(v);
    }
  }
  return clean;
}

export function buildCoachToolDeclarations({
  includeDemoTools = [],
  allowMutatingProposals = true,
  includeCoachActions = true,
  allowStratDiagram = true,
} = {}) {
  const seen = new Set();
  const tools = [];
  const demoToolNames = [];
  const coachToolNames = [];

  for (const decl of Array.isArray(includeDemoTools) ? includeDemoTools : []) {
    if (!decl || typeof decl !== 'object' || typeof decl.name !== 'string') continue;
    const name = decl.name.trim();
    if (!name || seen.has(name) || isAllowlistedCoachTool(name)) continue;
    seen.add(name);
    demoToolNames.push(name);
    tools.push({
      type: 'function',
      name,
      description: String(decl.description || ''),
      parameters: decl.parameters && typeof decl.parameters === 'object'
        ? sanitizeSchemaForGemini(decl.parameters)
        : { type: 'object', properties: {} },
    });
  }

  if (includeCoachActions) {
    const coachDecls = getCoachGeminiFunctionDeclarations({ allowMutatingProposals });
    for (const decl of coachDecls) {
      if (!decl || typeof decl !== 'object' || typeof decl.name !== 'string') continue;
      if (!allowStratDiagram && decl.name === 'draw_strat_diagram') continue;
      if (seen.has(decl.name)) continue;
      seen.add(decl.name);
      coachToolNames.push(decl.name);
      tools.push({
        ...decl,
        ...(decl.parameters && typeof decl.parameters === 'object'
          ? { parameters: sanitizeSchemaForGemini(decl.parameters) }
          : {}),
      });
    }
  }

  return { tools, demoToolNames, coachToolNames };
}

export function extractInteractionFunctionCalls(interaction) {
  const out = [];
  const collectFromList = (list) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const step = list[i];
      if (!step || step.type !== 'function_call') continue;
      const name = typeof step.name === 'string' ? step.name.trim() : '';
      if (!name) continue;
      out.push({
        id: typeof step.id === 'string' && step.id.trim() ? step.id.trim().slice(0, 80) : `call_${out.length + 1}`,
        name,
        arguments: step.arguments !== undefined ? step.arguments : step.args,
        rawStep: step,
      });
    }
  };
  collectFromList(interaction?.steps);
  if (out.length === 0) {
    collectFromList(interaction?.outputs);
  }
  return out;
}

function extractPointFromRejectionReason(reason) {
  const m = /\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/.exec(String(reason || ''));
  if (!m) return null;
  const x = Number(m[1]);
  const y = Number(m[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

function extractQuotedCalloutFromReason(reason) {
  const m = /Callout\s+"([^"]+)"/i.exec(String(reason || ''));
  return m ? m[1].trim() : '';
}

export function evaluateCompiledStratHardErrors(compiled) {
  const doc = compiled?.compiledBoardDoc || null;
  const layers = doc?.layers || {};
  const compiledAfterCount =
    (Array.isArray(layers.suggested) ? layers.suggested.length : 0) +
    (Array.isArray(layers.utility) ? layers.utility.length : 0) +
    (Array.isArray(layers.sightlines) ? layers.sightlines.length : 0) +
    (Array.isArray(layers.timing) ? layers.timing.length : 0);
  const allActionsRejected = !doc || compiledAfterCount === 0;
  const rejectedReasons = Array.isArray(compiled?.rejectedReasons) ? compiled.rejectedReasons : [];
  const hardReasons = rejectedReasons.filter((r) =>
    HARD_STRAT_COMPILER_ERROR_CODES.has(String(r?.errorCode || ''))
  );
  return {
    allActionsRejected,
    compiledAfterCount,
    hardReasons,
    hasHardError: allActionsRejected || hardReasons.length > 0,
  };
}

function buildStratCorrectionPayload(validated, compiled) {
  const doc = compiled?.compiledBoardDoc || null;
  const mapSlug = doc?.slug || compiled?.groundedBefore?.mapSlug || validated?.args?.mapSlug || '';
  const level = doc?.level || compiled?.groundedBefore?.level || validated?.args?.sourceAnchor?.level || null;
  const rejectedReasons = Array.isArray(compiled?.rejectedReasons) ? compiled.rejectedReasons : [];

  const rejectedItems = rejectedReasons.slice(0, 8).map((r) => {
    const pt = extractPointFromRejectionReason(r?.reason);
    const badCallout = extractQuotedCalloutFromReason(r?.reason);
    const nearest = mapSlug
      ? suggestNearestCallouts(mapSlug, pt || badCallout || null, { level, limit: 4 })
      : [];
    return {
      id: String(r?.id || 'item'),
      step: Number.isInteger(r?.step) ? r.step : null,
      kind: String(r?.kind || 'unknown'),
      errorCode: String(r?.errorCode || 'SPATIAL_REJECTED'),
      reason: String(r?.reason || 'Action rejected by server strat compiler'),
      ...(r?.field ? { field: String(r.field) } : {}),
      ...(nearest.length ? { suggestedCallouts: nearest } : {}),
    };
  });

  if (rejectedItems.length === 0) {
    rejectedItems.push({
      id: 'actions',
      step: null,
      kind: 'actions',
      errorCode: 'MISSING_REQUIRED_FIELD',
      reason: 'All actions were rejected or missing; provide 2-6 valid actions using canonical map callouts.',
      ...(mapSlug ? { suggestedCallouts: suggestNearestCallouts(mapSlug, null, { level, limit: 5 }) } : {}),
    });
  }

  const focusInventory = compiled?.groundedBefore?.focusInventory ?? null;
  const suggestedCallouts = mapSlug ? suggestNearestCallouts(mapSlug, null, { level, limit: 8 }) : [];
  const calloutListText = mapSlug ? listMapCalloutsForPrompt(mapSlug, level) : '';
  const summaryReason = rejectedItems
    .slice(0, 3)
    .map((it) => `${it.errorCode}: ${it.reason}`)
    .join('; ');

  return {
    rejectedItems,
    focusInventory,
    suggestedCallouts,
    calloutListText,
    summaryReason: summaryReason || 'Strat diagram failed server grounding/inventory checks.',
  };
}

export function buildProposedActionRecord(
  validatedCall,
  index = 0,
  {
    dataSource = 'personal',
    coachingMode = 'solo_pro',
    storageMeta = null,
    compiledStrat = null,
    groundingNotice = '',
  } = {}
) {
  const scope = coachingMode === 'solo_pro'
    ? 'personal'
    : dataSource === 'group'
      ? 'group'
      : 'personal';
  const defaultStratMeta = validatedCall?.toolName === 'draw_strat_diagram'
    ? (scope === 'group'
        ? {
            storageTarget: 'club_lobby',
            endpoint: CLUB_STRAT_ENDPOINT,
            drivePath: null,
            requiresLobbyMember: true,
            allowPublicUser: false,
            clubAccessAllowed: true,
          }
        : {
            storageTarget: 'personal_drive',
            endpoint: null,
            drivePath: PERSONAL_STRAT_DRIVE_PATH,
            requiresLobbyMember: false,
            allowPublicUser: false,
            clubAccessAllowed: false,
          })
    : {};
  return {
    id: validatedCall?.callId || `coach_action_${index + 1}`,
    toolName: validatedCall.toolName,
    kind: validatedCall.kind,
    status: COACH_TOOL_DEFAULTS.defaultStatus,
    mode: COACH_TOOL_DEFAULTS.defaultMode,
    executionMode: validatedCall.executionMode,
    requiresConfirmation: Boolean(validatedCall.requiresConfirmation),
    mutating: Boolean(validatedCall.mutating),
    previewImmediately: Boolean(validatedCall.previewImmediately),
    autoExecuted: false,
    persisted: false,
    scope,
    allowPublicUser: false,
    ...defaultStratMeta,
    ...(storageMeta && typeof storageMeta === 'object' ? storageMeta : {}),
    args: validatedCall.args,
    ...(compiledStrat?.compiledBoardDoc ? { compiledBoardDoc: compiledStrat.compiledBoardDoc } : {}),
    ...(compiledStrat?.groundingReport ? { grounding_report: compiledStrat.groundingReport } : {}),
    ...(compiledStrat?.coachingSummary ? { coaching_summary: compiledStrat.coachingSummary } : {}),
    ...(Array.isArray(compiledStrat?.warnings) && compiledStrat.warnings.length > 0
      ? { compilerWarnings: compiledStrat.warnings }
      : {}),
    ...(groundingNotice ? { groundingNotice } : {}),
  };
}

export function processCoachToolCallBatch(
  fnCalls,
  {
    internalToolNames = [],
    existingProposedCount = 0,
    maxCoachCalls = MAX_COACH_TOOL_CALLS_PER_TURN,
    dataSource = 'personal',
    coachingMode = 'solo_pro',
    spacePolicy = null,
    matchCatalog = null,
    forbiddenClubMatchIds = null,
    dynamicClubTerms = [],
    coachSceneContext = null,
    incidentFrame = null,
    deepDoc = null,
    overviewDoc = null,
    resolveDocsForMatch = null,
    stratCorrectionCount = 0,
    maxStratCorrections = MAX_STRAT_SELF_CORRECTIONS,
    allowedVisualMode = null,
    requireNextRoundTemplate = false,
    templateDisclaimer = '',
    locale = 'fa',
  } = {}
) {
  const internalSet = new Set(Array.isArray(internalToolNames) ? internalToolNames.map((n) => String(n || '').trim()) : []);
  const list = Array.isArray(fnCalls) ? fnCalls : [];
  const cap = Number.isInteger(maxCoachCalls) && maxCoachCalls > 0
    ? Math.min(MAX_COACH_TOOL_CALLS_PER_TURN, maxCoachCalls)
    : MAX_COACH_TOOL_CALLS_PER_TURN;
  const usedSoFar = Math.max(0, Math.floor(Number(existingProposedCount) || 0));
  const remainingBudget = Math.max(0, cap - usedSoFar);
  const corrBudget = Math.max(0, Math.floor(Number(maxStratCorrections) ?? MAX_STRAT_SELF_CORRECTIONS));
  const priorCorrUsed = Math.max(0, Math.floor(Number(stratCorrectionCount) || 0));

  const internalCalls = [];
  const coachCandidates = [];
  const coachCandidateOriginalIndices = [];

  for (let i = 0; i < list.length; i++) {
    const call = list[i];
    if (!call || typeof call !== 'object') continue;
    const fnName = typeof call.name === 'string' ? call.name.trim() : '';
    if (fnName && internalSet.has(fnName)) {
      internalCalls.push({ callIndex: i, call });
    } else {
      coachCandidates.push(call);
      coachCandidateOriginalIndices.push(i);
    }
  }

  const outcomesByCallIndex = new Map();
  const proposedActions = [];
  const rejectedCalls = [];
  const needsCorrectionCalls = [];
  let stratCorrectionRequestedCount = 0;

  if (coachCandidates.length > 0) {
    for (let j = 0; j < coachCandidates.length; j++) {
      const origIdx = coachCandidateOriginalIndices[j];
      const rawCandidate = coachCandidates[j];
      const validated = validateCoachToolCall(rawCandidate, { fromLlm: true });
      if (!validated.ok) {
        const rej = { index: j, ...validated };
        rejectedCalls.push(rej);
        outcomesByCallIndex.set(origIdx, { ok: false, rejected: rej });
        continue;
      }

      const guardCheck = validateCoachActionOwnershipAndScope(validated, {
        spacePolicy: spacePolicy || {
          isLobbyMember: coachingMode !== 'solo_pro',
          isPublicUser: coachingMode === 'solo_pro',
          allowPublicUser: false,
          coachingMode,
          dataSource,
          allowClubStrats: coachingMode === 'lobby_5v5' && dataSource === 'group',
        },
        matchCatalog,
        forbiddenClubMatchIds,
        dynamicClubTerms,
      });
      if (!guardCheck.ok) {
        const rej = { index: j, ...guardCheck };
        rejectedCalls.push(rej);
        outcomesByCallIndex.set(origIdx, { ok: false, rejected: rej });
        continue;
      }

      if (proposedActions.length >= remainingBudget) {
        const rej = {
          index: j,
          ok: false,
          errorCode: 'TOOL_CALL_LIMIT_EXCEEDED',
          reason: `Exceeded max ${cap} tool calls per turn`,
          toolName: validated.toolName,
        };
        rejectedCalls.push(rej);
        outcomesByCallIndex.set(origIdx, { ok: false, rejected: rej });
        continue;
      }

      let compiledStrat = null;
      let effectiveValidated = validated;
      let groundingNotice = '';
      if (validated.toolName === 'draw_strat_diagram') {
        const rawToolArgs = rawCandidate?.arguments && typeof rawCandidate.arguments === 'object' ? rawCandidate.arguments : rawCandidate?.args;
        if (rawToolArgs && typeof rawToolArgs === 'object' && Object.prototype.hasOwnProperty.call(rawToolArgs, 'beforeElements')) {
          const rej = {
            index: j,
            ok: false,
            needsCorrection: true,
            errorCode: 'BEFORE_ELEMENTS_FORBIDDEN_FOR_LLM',
            reason: 'LLM must not supply beforeElements; send semantic actions[] only and let the server inject the verified Before scene.',
            toolName: validated.toolName,
          };
          rejectedCalls.push(rej);
          outcomesByCallIndex.set(origIdx, { ok: false, rejected: rej });
          continue;
        }
        if (allowedVisualMode === 'text_only') {
          const rej = {
            index: j,
            ok: false,
            needsCorrection: false,
            errorCode: 'VISUAL_MODE_TEXT_ONLY',
            reason: 'draw_strat_diagram is disabled when allowed_visual_mode is text_only (no verified map/demo context).',
            toolName: validated.toolName,
          };
          rejectedCalls.push(rej);
          outcomesByCallIndex.set(origIdx, { ok: false, rejected: rej });
          continue;
        }

        if (requireNextRoundTemplate) {
          const noticeText = String(templateDisclaimer || '').trim();
          const forcedArgs = {
            ...validated.args,
            mode: 'next_round_template',
          };
          effectiveValidated = { ...validated, args: forcedArgs };
          groundingNotice = noticeText;
        }

        const anchorMatchId =
          effectiveValidated.args?.sourceAnchor?.matchId ||
          effectiveValidated.args?.sourceContext?.matchId ||
          '';
        const resolvedDocs = typeof resolveDocsForMatch === 'function'
          ? (resolveDocsForMatch({ matchId: anchorMatchId }) || {})
          : {};
        compiledStrat = compileStratDiagramToolCall({
          toolArgs: effectiveValidated.args,
          deepDoc: resolvedDocs.deepDoc ?? deepDoc ?? null,
          overviewDoc: resolvedDocs.overviewDoc ?? overviewDoc ?? null,
          coachSceneContext,
          incidentFrame,
          scope: coachingMode === 'lobby_5v5' && dataSource === 'group' ? 'club' : 'solo',
          locale,
        });

        if (requireNextRoundTemplate && compiledStrat?.compiledBoardDoc && groundingNotice) {
          const prevNotes = String(compiledStrat.compiledBoardDoc.notes || '').trim();
          if (!prevNotes.includes(groundingNotice)) {
            const combined = prevNotes ? `${groundingNotice} — ${prevNotes}` : groundingNotice;
            compiledStrat.compiledBoardDoc.notes = combined.slice(0, 600);
          }
        }

        const hardEval = evaluateCompiledStratHardErrors(compiledStrat);
        if (hardEval.hasHardError) {
          const corrDetails = buildStratCorrectionPayload(effectiveValidated, compiledStrat);
          const corrUsedSoFar = priorCorrUsed + stratCorrectionRequestedCount;
          if (corrUsedSoFar < corrBudget) {
            stratCorrectionRequestedCount += 1;
            const rej = {
              index: j,
              ok: false,
              needsCorrection: true,
              errorCode: 'STRAT_NEEDS_CORRECTION',
              reason: corrDetails.summaryReason,
              toolName: effectiveValidated.toolName,
              rejectedItems: corrDetails.rejectedItems,
              focusInventory: corrDetails.focusInventory,
              suggestedCallouts: corrDetails.suggestedCallouts,
              calloutListText: corrDetails.calloutListText,
              retriesRemaining: Math.max(0, corrBudget - corrUsedSoFar - 1),
            };
            rejectedCalls.push(rej);
            needsCorrectionCalls.push(rej);
            outcomesByCallIndex.set(origIdx, { ok: false, rejected: rej });
            continue;
          }

          const rej = {
            index: j,
            ok: false,
            needsCorrection: false,
            errorCode: 'STRAT_CORRECTION_EXHAUSTED',
            reason: corrDetails.summaryReason,
            toolName: effectiveValidated.toolName,
            rejectedItems: corrDetails.rejectedItems,
            focusInventory: corrDetails.focusInventory,
            retriesRemaining: 0,
          };
          rejectedCalls.push(rej);
          outcomesByCallIndex.set(origIdx, { ok: false, rejected: rej });
          continue;
        }
      }

      const actionRecord = buildProposedActionRecord(effectiveValidated, usedSoFar + proposedActions.length, {
        dataSource,
        coachingMode,
        storageMeta: guardCheck.storageMeta || null,
        compiledStrat,
        groundingNotice,
      });
      proposedActions.push(actionRecord);
      outcomesByCallIndex.set(origIdx, { ok: true, validated: effectiveValidated, proposedAction: actionRecord });
    }
  }

  return {
    internalCalls,
    proposedActions,
    rejectedCalls,
    needsCorrectionCalls,
    stratCorrectionRequestedCount,
    outcomesByCallIndex,
    maxCalls: cap,
    remainingBudget: Math.max(0, remainingBudget - proposedActions.length),
  };
}

export function buildCoachProposalFunctionResult(outcome, rawCall = null, secretToRedact = '') {
  const callId = rawCall?.id || outcome?.proposedAction?.id || 'call_unknown';
  const callName = rawCall?.name || outcome?.proposedAction?.toolName || outcome?.rejected?.toolName || 'unknown_tool';
  if (outcome?.ok && outcome.proposedAction) {
    const act = outcome.proposedAction;
    return {
      type: 'function_result',
      call_id: callId,
      name: callName,
      result: JSON.stringify({
        status: 'proposal_queued',
        mode: act.mode,
        actionId: act.id,
        toolName: act.toolName,
        requiresConfirmation: act.requiresConfirmation,
        autoExecuted: false,
        persisted: false,
      }),
    };
  }
  const rej = outcome?.rejected || {};
  if (rej.needsCorrection === true) {
    return {
      type: 'function_result',
      call_id: callId,
      name: callName,
      result: JSON.stringify({
        status: 'needs_correction',
        errorCode: String(rej.errorCode || 'STRAT_NEEDS_CORRECTION'),
        reason: redactApiKeySecrets(String(rej.reason || 'Strat diagram failed server validation; fix rejectedItems and retry once.'), secretToRedact),
        rejectedItems: Array.isArray(rej.rejectedItems) ? rej.rejectedItems : [],
        focusInventory: rej.focusInventory ?? null,
        suggestedCallouts: Array.isArray(rej.suggestedCallouts) ? rej.suggestedCallouts : [],
        ...(rej.calloutListText ? { calloutCatalogHint: rej.calloutListText } : {}),
        retriesRemaining: Number.isInteger(rej.retriesRemaining) ? rej.retriesRemaining : 0,
        autoExecuted: false,
        persisted: false,
      }),
    };
  }
  return {
    type: 'function_result',
    call_id: callId,
    name: callName,
    result: JSON.stringify({
      status: 'rejected',
      errorCode: String(rej.errorCode || 'INVALID_TOOL_CALL'),
      reason: redactApiKeySecrets(String(rej.reason || 'Tool call rejected by allowlist validator'), secretToRedact),
      ...(Array.isArray(rej.rejectedItems) && rej.rejectedItems.length > 0 ? { rejectedItems: rej.rejectedItems } : {}),
      ...(rej.errorCode === 'STRAT_CORRECTION_EXHAUSTED' ? { retriesRemaining: 0 } : {}),
      autoExecuted: false,
      persisted: false,
    }),
  };
}

const SCOREBOARD_PLAYER_ROW_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    kills: { type: 'integer' },
    deaths: { type: 'integer' },
    assists: { type: 'integer' },
    hs: { type: 'integer' },
    damage: { type: 'integer' },
    adr: { type: 'number' },
    ef: { type: 'integer' },
    ud: { type: 'integer' },
    mvp: { type: 'integer' },
  },
  required: ['name', 'kills', 'deaths', 'assists', 'hs', 'damage', 'adr', 'ef', 'ud', 'mvp'],
};

export const SCOREBOARD_OCR_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    mapName: { type: 'string' },
    team1Score: { type: 'integer' },
    team2Score: { type: 'integer' },
    team1Label: { type: 'string' },
    team2Label: { type: 'string' },
    detectedStandardPage: { type: 'boolean' },
    detectedCycleStatsPage: { type: 'boolean' },
    team1Players: { type: 'array', items: SCOREBOARD_PLAYER_ROW_SCHEMA },
    team2Players: { type: 'array', items: SCOREBOARD_PLAYER_ROW_SCHEMA },
    warnings: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'mapName',
    'team1Score',
    'team2Score',
    'detectedStandardPage',
    'detectedCycleStatsPage',
    'team1Players',
    'team2Players',
    'warnings',
  ],
};

export const SCOREBOARD_OCR_MODEL_ATTEMPTS = Object.freeze([
  Object.freeze({ model: 'gemini-4-hydrogen', timeoutMs: 45000, delayMs: 0, thinkingLevel: 'low' }),
  Object.freeze({ model: 'gemini-helium', timeoutMs: 35000, delayMs: 120, thinkingLevel: 'minimal' }),
  Object.freeze({ model: 'gemini-3.5-flash-lite', timeoutMs: 30000, delayMs: 200, thinkingLevel: null }),
]);

export function parseScoreboardJsonPayload(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return null;
  const tryParse = (s) => {
    try {
      const obj = JSON.parse(s);
      if (obj && typeof obj === 'object' && !Array.isArray(obj) && ('team1Players' in obj || 'team2Players' in obj)) {
        return obj;
      }
    } catch {}
    return null;
  };
  let parsed = tryParse(txt);
  if (parsed) return parsed;
  const fenced = txt.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  parsed = tryParse(fenced);
  if (parsed) return parsed;
  const start = fenced.indexOf('{');
  const end = fenced.lastIndexOf('}');
  if (start >= 0 && end > start) {
    parsed = tryParse(fenced.slice(start, end + 1));
    if (parsed) return parsed;
  }
  return null;
}

export async function extractScoreboardWithFallback({
  images = [],
  promptText = '',
  locale = 'fa',
  aiClient = null,
  attempts = SCOREBOARD_OCR_MODEL_ATTEMPTS,
} = {}) {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const ai = aiClient || getGeminiClient(normLocale);
  const inputBlocks = [
    ...(Array.isArray(images) ? images : []).map((img) => ({
      type: 'image',
      mime_type: String(img?.mimeType || 'image/png'),
      data: String(img?.base64Data || ''),
    })),
    {
      type: 'text',
      text: String(promptText || ''),
    },
  ];

  const attemptList = Array.isArray(attempts) && attempts.length
    ? attempts
    : SCOREBOARD_OCR_MODEL_ATTEMPTS;

  const buildReq = (att, includeResponseFormat = true) => {
    const reqPayload = {
      model: att.model,
      input: inputBlocks,
      store: false,
    };
    if (includeResponseFormat) {
      reqPayload.response_format = {
        type: 'text',
        mime_type: 'application/json',
        schema: SCOREBOARD_OCR_RESPONSE_SCHEMA,
      };
    }
    if (att.thinkingLevel) {
      reqPayload.generation_config = { thinking_level: att.thinkingLevel };
    }
    return reqPayload;
  };

  let lastErr = null;
  const timeoutMsg = normLocale === 'en'
    ? 'Scoreboard OCR request timed out'
    : 'زمان پردازش تصویر اسکوربورد به پایان رسید.';

  for (let i = 0; i < attemptList.length; i++) {
    const att = attemptList[i];
    if (att.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, att.delayMs));
    }
    try {
      let interaction;
      try {
        interaction = await withTimeout(
          ai.interactions.create(buildReq(att, true)),
          att.timeoutMs || 35000,
          timeoutMsg
        );
      } catch (reqErr) {
        const reqInfo = extractGeminiErrorInfo(reqErr);
        const isInvalidKey = /API_KEY_INVALID|API key not valid|invalid api key/i.test(reqInfo.combined);
        const isBadArg = !isInvalidKey && (reqInfo.status === 400 || /INVALID_ARGUMENT/i.test(reqInfo.combined));
        if (isBadArg) {
          console.warn(
            `[ocr/scoreboard] ${att.model} rejected response_format (status=${reqInfo.status || 0} gStatus=${reqInfo.googleStatus || '-'}); retrying without response_format`
          );
          interaction = await withTimeout(
            ai.interactions.create({ model: att.model, input: inputBlocks, store: false }),
            att.timeoutMs || 35000,
            timeoutMsg
          );
        } else {
          throw reqErr;
        }
      }

      const rawText = extractInteractionText(interaction);
      const parsed = parseScoreboardJsonPayload(rawText);
      if (!parsed) {
        const parseErr = createError(
          normLocale === 'en'
            ? 'Failed to extract scoreboard structure from these images.'
            : 'تشخیص ساختار اسکوربورد از این تصاویر ناموفق بود.',
          422
        );
        parseErr.retryableParse = true;
        throw parseErr;
      }
      return { parsed, modelUsed: att.model };
    } catch (err) {
      lastErr = err;
      const info = extractGeminiErrorInfo(err);
      const canFallback = Boolean(err?.retryableParse) || isModelFallbackEligibleError(err);
      console.warn(
        `[ocr/scoreboard] attempt ${i + 1}/${attemptList.length} (${att.model}) failed status=${info.status || 0} gStatus=${info.googleStatus || '-'} reason=${info.googleReason || '-'} msg=${info.googleMessage.slice(0, 140)}`
      );
      if (!canFallback) {
        throw mapGeminiError(err, normLocale);
      }
    }
  }

  if (lastErr?.retryableParse) {
    throw createError(
      normLocale === 'en'
        ? 'Failed to extract scoreboard structure from these images.'
        : 'تشخیص ساختار اسکوربورد از این تصاویر ناموفق بود.',
      422
    );
  }
  throw mapGeminiError(lastErr, normLocale);
}
