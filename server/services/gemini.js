/* CS2 Coach Gemini Interactions Client, Timeouts, Error Mapping & Tool Bridge (/server/services/gemini.js)
 * Centralizes GoogleGenAI client creation, timeout wrappers, retry classification,
 * BYOK key verification, output_text extraction, and allowlisted coach tool wiring.
 */
import { GoogleGenAI } from '@google/genai';
import { normalizeServerLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { redactApiKeySecrets, extractGeminiErrorInfo, mapByokUpstreamError } from './byok.js';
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

export const COACH_TOOL_DEFAULTS = Object.freeze({
  maxCallsPerTurn: MAX_COACH_TOOL_CALLS_PER_TURN,
  defaultStatus: 'proposal',
  defaultMode: 'proposal',
});

export function getGeminiClient(locale = 'fa', apiKeyOverride = '') {
  const apiKey = String(apiKeyOverride || '').trim() || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw createError(tServer(locale, 'geminiKeyMissing'), 503);
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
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
        /API_KEY_INVALID|API key not valid|invalid api key|PERMISSION_DENIED|FAILED_PRECONDITION|location is not supported|RESOURCE_EXHAUSTED|quota/i.test(info.combined) ||
        info.status === 403 ||
        info.status === 429;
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
  const msg = info.combined;
  const status = info.status;
  let outErr;
  if (secretToRedact) {
    return mapByokUpstreamError(err, norm, secretToRedact);
  }
  console.warn(
    `[gemini] error status=${status || 0} gStatus=${info.googleStatus || '-'} reason=${info.googleReason || '-'} msg=${info.googleMessage.slice(0, 180)}`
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
  for (const step of interaction?.steps || []) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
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
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (!step || step.type !== 'function_call') continue;
    const name = typeof step.name === 'string' ? step.name.trim() : '';
    if (!name) continue;
    out.push({
      id: typeof step.id === 'string' && step.id.trim() ? step.id.trim().slice(0, 80) : `call_${i + 1}`,
      name,
      arguments: step.arguments !== undefined ? step.arguments : step.args,
      rawStep: step,
    });
  }
  return out;
}

export function buildProposedActionRecord(
  validatedCall,
  index = 0,
  { dataSource = 'personal', coachingMode = 'solo_pro', storageMeta = null } = {}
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
  } = {}
) {
  const internalSet = new Set(Array.isArray(internalToolNames) ? internalToolNames.map((n) => String(n || '').trim()) : []);
  const list = Array.isArray(fnCalls) ? fnCalls : [];
  const cap = Number.isInteger(maxCoachCalls) && maxCoachCalls > 0
    ? Math.min(MAX_COACH_TOOL_CALLS_PER_TURN, maxCoachCalls)
    : MAX_COACH_TOOL_CALLS_PER_TURN;
  const usedSoFar = Math.max(0, Math.floor(Number(existingProposedCount) || 0));
  const remainingBudget = Math.max(0, cap - usedSoFar);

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

  if (coachCandidates.length > 0) {
    for (let j = 0; j < coachCandidates.length; j++) {
      const origIdx = coachCandidateOriginalIndices[j];
      const rawCandidate = coachCandidates[j];
      const validated = validateCoachToolCall(rawCandidate);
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

      const actionRecord = buildProposedActionRecord(validated, usedSoFar + proposedActions.length, {
        dataSource,
        coachingMode,
        storageMeta: guardCheck.storageMeta || null,
      });
      proposedActions.push(actionRecord);
      outcomesByCallIndex.set(origIdx, { ok: true, validated, proposedAction: actionRecord });
    }
  }

  return {
    internalCalls,
    proposedActions,
    rejectedCalls,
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
  return {
    type: 'function_result',
    call_id: callId,
    name: callName,
    result: JSON.stringify({
      status: 'rejected',
      errorCode: String(rej.errorCode || 'INVALID_TOOL_CALL'),
      reason: redactApiKeySecrets(String(rej.reason || 'Tool call rejected by allowlist validator'), secretToRedact),
      autoExecuted: false,
      persisted: false,
    }),
  };
}
