/* MatchMind CS2 — Direct Frozen Scene AI Delta Coach (v8.2 · Action 8.2.11)
 * (/server/services/ai-tools/direct-scene-coach.js)
 *
 * Orchestrates direct Gemini `ai.interactions.create` analysis using the structured
 * `propose_tactical_delta` tool over a frozen real `Before` scene + 4 immutable reality locks.
 *
 * Key guarantees:
 *   - Strict `isFrozenStrictMode`: missing real frames return `422 REPLAY_FRAMES_REQUIRED`
 *     (never fabricates a 1-player fallback or guessed movement arrow).
 *   - Exact 1x Self-Correction loop when a returned `deltaPatch` violates any of the 4 locks
 *     or fails strict schema validation.
 *   - Graceful `aiPatchStatus: 'unavailable'` return with the real frozen `Before` scene only
 *     when API key is missing, quota is exhausted, or upstream times out/errors.
 *   - Strict secret redaction and `solo` club-leak scrubbing across all outputs.
 *   - Zero circular dependencies.
 */

import { normalizeServerLocale } from '../../locales/registry.js';
import { redactApiKeySecrets, extractGeminiErrorInfo } from '../byok.js';
import {
  withTimeout,
  isRetryableGeminiError,
  isModelFallbackEligibleError,
  extractInteractionFunctionCalls,
  sanitizeSchemaForGemini,
} from '../gemini.js';
import {
  COACH_MASTER_PROMPT_VERSION,
  buildCoachMasterPromptBlock,
  wrapUntrustedData,
  sanitizeUntrustedPromptText,
  sanitizeUntrustedDataTree,
} from '../ai-context/coach-master-prompt.js';
import {
  PROPOSE_TACTICAL_DELTA_TOOL,
  getTacticalDeltaToolDeclaration,
  validateProposeTacticalDeltaArgs,
} from './registry.js';
import {
  buildImmutableLocksSnapshot,
  enforceDeltaPatchLocks,
  DELTA_LOCK_ERROR_CODES,
} from './delta-patch-validator.js';
import {
  STRAT_COMPILER_VERSION,
  applyDeltaPatchToFrozenScene,
  resolveBeforeSceneForStrat,
} from './strat-compiler.js';
import { scrubClubLeaksInValue } from './ownership-guard.js';
import { listMapCalloutsForPrompt } from './callout-catalog.js';

export const DIRECT_SCENE_COACH_VERSION = '1.0.0';
export const DEFAULT_DIRECT_SELF_CORRECTIONS = 1;
export const DEFAULT_DIRECT_BUDGET_MS = 32000;

export const DIRECT_SCENE_MODEL_ATTEMPTS = Object.freeze([
  Object.freeze({ model: 'gemini-helium', timeoutMs: 18000, delayMs: 0, thinkingLevel: 'low' }),
  Object.freeze({ model: 'gemini-4-hydrogen', timeoutMs: 18000, delayMs: 150, thinkingLevel: 'low' }),
  Object.freeze({ model: 'gemini-3.5-flash-lite', timeoutMs: 14000, delayMs: 150, thinkingLevel: null }),
]);

const SOLO_PRESERVE_KEYS = Object.freeze([
  'id',
  'scope',
  'schema_version',
  'slug',
  'map',
  'level',
  'side',
  'kind',
  'compare_mode',
  'grounding_mode',
  'inventory_check',
  'confidence',
  'source_page',
  'matchId',
  'criticalMomentId',
  'focusPlayerId',
  'error_code',
  'patch_source',
  'window_reason',
  'role_tag',
]);

function sleepMs(ms) {
  const safe = Math.max(0, Math.min(2000, Number(ms) || 0));
  if (safe <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, safe));
}

function cleanShort(val, maxLen = 180) {
  if (typeof val !== 'string') return '';
  return sanitizeUntrustedPromptText(val, { maxLen, stripNewlines: true });
}

function defaultUnavailableMessage(locale, reasonCode) {
  const isEn = normalizeServerLocale(locale) === 'en';
  if (reasonCode === 'quota_exceeded') {
    return isEn
      ? 'Daily AI quota reached. Showing the real frozen Before scene without guessed arrows.'
      : 'سهمیهٔ روزانهٔ هوش مصنوعی به پایان رسیده است. صحنهٔ واقعی فریز‌شده بدون حرکت حدسی نمایش داده می‌شود.';
  }
  if (reasonCode === 'missing_key') {
    return isEn
      ? 'AI service is currently unconfigured. Showing the real frozen Before scene only.'
      : 'سرویس هوش مصنوعی در دسترس نیست. فقط صحنهٔ واقعی فریز‌شده نمایش داده می‌شود.';
  }
  if (reasonCode === 'timeout') {
    return isEn
      ? 'AI analysis timed out. Showing the real frozen Before scene; please retry or edit manually.'
      : 'زمان تحلیل هوش مصنوعی به پایان رسید. صحنهٔ واقعی فریز‌شده باز شد؛ می‌توانید دوباره تلاش کنید یا دستی اصلاح کنید.';
  }
  return isEn
    ? 'AI tactical patch is temporarily unavailable. Showing the real frozen Before scene without guessed moves.'
    : 'پیشنهاد هوش مصنوعی موقتاً در دسترس نیست. فقط صحنهٔ واقعی فریز‌شده بدون فلش حدسی نمایش داده می‌شود.';
}

function defaultMissingBeforeMessage(locale, errorCode) {
  const isEn = normalizeServerLocale(locale) === 'en';
  if (errorCode === 'INCOMPLETE_SCENE_SNAPSHOT') {
    return isEn
      ? 'Incomplete player telemetry for this team/duel moment. Re-hydrate replay frames or re-upload the demo.'
      : 'اطلاعات بازیکنان درگیر برای این خطای تیمی/دوئلی کامل نیست. بازپخش را بارگذاری کنید یا دمو را دوباره آپلود نمایید.';
  }
  return isEn
    ? 'Real replay frames are required to freeze this scene accurately. Please re-upload this demo.'
    : 'برای فریزکردن دقیق این صحنه به فریم‌های واقعی بازپخش نیاز است. لطفاً این دمو را دوباره آپلود کنید.';
}

function sanitizeRoundEvidence(rawEvidence) {
  if (!rawEvidence || typeof rawEvidence !== 'object' || Array.isArray(rawEvidence)) {
    return null;
  }
  try {
    const cleanTree = sanitizeUntrustedDataTree(rawEvidence, { maxDepth: 4, maxStringLen: 240 });
    if (!cleanTree || typeof cleanTree !== 'object') return null;
    const rawStr = JSON.stringify(cleanTree);
    if (rawStr.length > 6000) return null;
    return cleanTree;
  } catch {
    return null;
  }
}

function extractAllModelOutputText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  let combined = '';
  for (const step of steps) {
    if (!step || step.type !== 'model_output' || !Array.isArray(step.content)) continue;
    for (const c of step.content) {
      if (c && c.type === 'text' && typeof c.text === 'string') {
        combined += c.text;
      }
    }
  }
  return combined.trim();
}

function extractRawDeltaPayloadFromInteraction(interaction) {
  const fnCalls = extractInteractionFunctionCalls(interaction);
  const deltaCall = fnCalls.find((c) => c.name === PROPOSE_TACTICAL_DELTA_TOOL.name);
  if (deltaCall) {
    return {
      source: 'function_call',
      callId: deltaCall.id || 'call_delta_1',
      rawArgs: deltaCall.arguments,
    };
  }

  const txt = extractAllModelOutputText(interaction);
  if (!txt) {
    return { source: 'none', callId: null, rawArgs: null };
  }
  const fenceMatch = txt.match(/```json\s*([\s\S]*?)\s*```/i);
  const candidate = fenceMatch ? fenceMatch[1] : (txt.match(/\{[\s\S]*\}/) || [null])[0];
  if (!candidate) {
    return { source: 'none', callId: null, rawArgs: null };
  }
  try {
    return {
      source: 'json_text',
      callId: null,
      rawArgs: JSON.parse(candidate),
    };
  } catch {
    return { source: 'invalid_json', callId: null, rawArgs: candidate };
  }
}

function buildCompactFrozenPromptContext({
  groundedBefore,
  locks,
  incidentFrame,
  roundEvidence,
  mistakeCode,
  criticalMomentKind,
  callout,
  mapInfo,
  effectiveLevel,
  scope,
  dynamicClubTerms,
}) {
  const players = Array.isArray(groundedBefore?.players) ? groundedBefore.players : [];
  const friendlyKeySet = new Set((locks.friendly_player_ids || []).map((id) => String(id).trim().replace(/^steam:/i, '').toLowerCase()));
  const friendlyPlayers = [];
  for (const p of players) {
    if (!p || typeof p !== 'object') continue;
    const pid = String(p.playerId ?? p.player_id ?? '').trim();
    const key = pid.replace(/^steam:/i, '').toLowerCase();
    const isFriendly = friendlyKeySet.has(key) || (locks.friendly_side && String(p.side || '').toUpperCase() === locks.friendly_side);
    if (!isFriendly) continue;
    const inv = locks.lockedInventoriesByPlayerId?.[key] || null;
    friendlyPlayers.push({
      player_id: pid,
      display_name: p.displayName || p.display_name || p.slotLabel || pid,
      side: p.side || locks.friendly_side,
      role_tag: p.roleTag || p.role_tag || 'involved_ally',
      radar_x: p.radarX ?? p.radar_x ?? p.x ?? null,
      radar_y: p.radarY ?? p.radar_y ?? p.y ?? null,
      yaw_deg: p.yawDeg ?? p.yaw_deg ?? null,
      hp: p.hp ?? null,
      level: p.level || effectiveLevel,
      inventory: inv
        ? {
            verified: inv.verified,
            has_smoke: inv.has_smoke,
            has_flash: inv.has_flash,
            has_molotov: inv.has_molotov,
            has_he: inv.has_he,
            has_decoy: inv.has_decoy,
          }
        : { verified: false },
    });
  }

  let callouts = [];
  try {
    const listed = listMapCalloutsForPrompt(mapInfo?.mapName || groundedBefore?.mapName || '');
    callouts = Array.isArray(listed?.callouts) ? listed.callouts.slice(0, 28) : [];
  } catch {
    callouts = [];
  }

  const windowMeta = incidentFrame && typeof incidentFrame === 'object'
    ? {
        schema_version: incidentFrame.schema_version || 'incident_frame_v2',
        anchor_tick: incidentFrame.anchorTick ?? groundedBefore?.tick ?? null,
        window_start_tick: incidentFrame.windowStartTick ?? null,
        window_end_tick: incidentFrame.windowEndTick ?? null,
        window_reason: incidentFrame.window_reason || null,
        window_before_sec: incidentFrame.window_before_sec ?? null,
        window_after_sec: incidentFrame.window_after_sec ?? null,
        causal_events: Array.isArray(incidentFrame.causal_events) ? incidentFrame.causal_events.slice(0, 12) : [],
      }
    : null;

  const payload = {
    map_name: mapInfo?.mapName || groundedBefore?.mapName || null,
    map_slug: mapInfo?.mapSlug || groundedBefore?.mapSlug || null,
    level: effectiveLevel,
    round_number: groundedBefore?.roundNumber ?? incidentFrame?.roundNumber ?? null,
    anchor_tick: groundedBefore?.tick ?? incidentFrame?.anchorTick ?? null,
    mistake_code: mistakeCode || null,
    critical_moment_kind: criticalMomentKind || null,
    callout: callout || groundedBefore?.focusPlayer?.callout || null,
    friendly_side: locks.friendly_side,
    friendly_players: friendlyPlayers,
    locked_opponents: locks.lockedOpponents.map((o) => ({
      player_id: o.player_id,
      display_name: o.display_name,
      side: o.side,
      role_tag: o.role_tag,
      radar_x: o.radar_x,
      radar_y: o.radar_y,
      yaw_deg: o.yaw_deg,
      level: o.level,
      locked: true,
    })),
    locked_active_world_elements: locks.lockedActiveWorldElements.map((w) => ({
      id: w.id,
      kind: w.kind,
      radar_x: w.radar_x,
      radar_y: w.radar_y,
      level: w.level,
      radius_px: w.radius_px,
      state: w.state || null,
      locked: true,
    })),
    map_geometry: locks.mapGeometryMeta,
    ...(windowMeta ? { adaptive_window: windowMeta } : {}),
    ...(roundEvidence ? { round_evidence: roundEvidence } : {}),
    ...(callouts.length > 0 ? { map_callouts: callouts } : {}),
  };

  if (scope === 'solo') {
    return scrubClubLeaksInValue(payload, {
      dynamicClubTerms,
      includeClubCopy: true,
      preserveKeys: SOLO_PRESERVE_KEYS,
    });
  }
  return payload;
}

function buildDirectSystemInstruction({ locale, coachingMode, mistakeCode }) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const baseMaster = buildCoachMasterPromptBlock({
    locale: isEn ? 'en' : 'fa',
    coachingMode,
    routeKind: 'chat',
    responseStyle: 'concise',
  });
  const isMissedTrade = String(mistakeCode || '').trim().toUpperCase() === 'MISSED_TRADE_OPPORTUNITY';

  const addendum = isEn
    ? [
        '',
        `[DIRECT SCENE DELTA MODE — ${COACH_MASTER_PROMPT_VERSION}]`,
        '- You MUST invoke the `propose_tactical_delta` tool EXACTLY ONCE with a minimal friendly-side Delta Patch.',
        '- NEVER emit `beforeElements`, `layers`, `actual`, `suggested`, or edits to any `locked_opponents` or `locked_active_world_elements`.',
        '- Only propose `use_owned_utility` when `inventory.verified === true` AND that grenade is strictly available for that player.',
        '- Keep all coordinates within [0..1024] walkable space on the player level.',
        '- Use real `display_name` values (never `T1`/`CT1`) in `summary_reason` and every patch `reason`, written strictly in English with zero internal engine codes.',
        isMissedTrade
          ? '- Because this is `MISSED_TRADE_OPPORTUNITY`, choose `strategy_choice` from `prevent_victim_death`, `improve_trader_path`, or `combined_friendly_fix` using the adaptive causal window.'
          : '- Choose the most accurate `strategy_choice` (`prevent_victim_death`, `improve_trader_path`, `combined_friendly_fix`, or `general_friendly_fix`).',
      ].join('\n')
    : [
        '',
        `[حالت تحلیل مستقیم صحنهٔ فریز‌شده — ${COACH_MASTER_PROMPT_VERSION}]`,
        '- فقط و فقط یک‌بار ابزار `propose_tactical_delta` را با حداقل تغییر روی تیم خودی فراخوانی کن.',
        '- هرگز `beforeElements`، `layers`، `actual`، `suggested` یا هیچ تغییری روی `locked_opponents` و `locked_active_world_elements` نفرست.',
        '- `use_owned_utility` فقط زمانی مجاز است که `inventory.verified === true` و آن نارنجک واقعاً در دست همان بازیکن باشد.',
        '- مختصات را در محدودهٔ پیاده‌رو `[0..1024]` و روی طبقهٔ درست نگه دار.',
        '- در `summary_reason` و `reason` هر پچ فقط از **نام واقعی بازیکن (`display_name`)** استفاده کن (نه `T1`/`CT1`) و هیچ کد داخلی موتور چاپ نکن.',
        isMissedTrade
          ? '- برای `MISSED_TRADE_OPPORTUNITY` بر اساس پنجرهٔ علّی تطبیقی، بهترین گزینه را از بین `prevent_victim_death`، `improve_trader_path` یا `combined_friendly_fix` انتخاب کن.'
          : '- مناسب‌ترین مقدار `strategy_choice` را برگزین.',
      ].join('\n');

  return `${baseMaster}\n${addendum}`;
}

function buildCorrectionFeedback({ errors = [], rejectedPatches = [], locks, secretToRedact = '' }) {
  const safeErrors = errors.slice(0, 8).map((e) => ({
    code: String(e.code || e.errorCode || 'INVALID_DELTA_PATCH_SCHEMA'),
    op: e.op || null,
    player_id: e.player_id || null,
    message: redactApiKeySecrets(String(e.message || e.reason || 'Rejected by reality lock'), secretToRedact).slice(0, 180),
  }));
  const safeRejected = rejectedPatches.slice(0, 6).map((r) => ({
    op: r.op || null,
    player_id: r.player_id || null,
    code: r.code || 'REJECTED',
    message: redactApiKeySecrets(String(r.message || ''), secretToRedact).slice(0, 180),
  }));
  return {
    status: 'needs_correction',
    instruction: 'Fix all lock/schema violations and call propose_tactical_delta again once with ONLY valid minimal friendly patches.',
    errors: safeErrors,
    rejected_patches: safeRejected,
    locked_opponent_ids: (locks?.lockedOpponents || []).map((o) => o.player_id).filter(Boolean),
    friendly_inventories: Object.values(locks?.lockedInventoriesByPlayerId || {})
      .filter((inv) => inv && !(locks?.lockedOpponents || []).some((o) => o.player_id === inv.player_id))
      .map((inv) => ({
        player_id: inv.player_id,
        display_name: inv.display_name,
        verified: inv.verified,
        has_smoke: inv.has_smoke,
        has_flash: inv.has_flash,
        has_molotov: inv.has_molotov,
        has_he: inv.has_he,
        has_decoy: inv.has_decoy,
      })),
  };
}

function scrubResultIfSolo(resultObj, scope, dynamicClubTerms) {
  if (scope !== 'solo') return resultObj;
  return scrubClubLeaksInValue(resultObj, {
    dynamicClubTerms,
    includeClubCopy: true,
    preserveKeys: SOLO_PRESERVE_KEYS,
  });
}

function buildFrozenUnavailableResult({
  groundedBefore,
  mapInfo,
  effectiveLevel,
  anchor,
  scope,
  locale,
  title,
  problemSummary,
  expectedOutcome,
  dynamicClubTerms,
  unavailableReason,
  unavailableMessage,
  upstreamError = null,
  selfCorrectionsUsed = 0,
  nowIso = null,
}) {
  const frozenRes = applyDeltaPatchToFrozenScene({
    groundedBefore,
    deltaPatch: null,
    mapInfo,
    effectiveLevel,
    anchor,
    scope,
    locale,
    title,
    problemSummary,
    expectedOutcome,
    nowIso,
  });

  const out = {
    ok: Boolean(frozenRes.compiledBoardDoc),
    beforeReady: true,
    aiPatchStatus: 'unavailable',
    status: 'ai_patch_unavailable',
    unavailableReason: unavailableReason || 'ai_unavailable',
    message: unavailableMessage || defaultUnavailableMessage(locale, unavailableReason),
    strategyChoice: null,
    compilerVersion: frozenRes.compilerVersion || STRAT_COMPILER_VERSION,
    directSceneCoachVersion: DIRECT_SCENE_COACH_VERSION,
    groundingSource: groundedBefore?.grounding_fidelity || 'incident_frame',
    compiledBoardDoc: frozenRes.compiledBoardDoc,
    coachingSummary: frozenRes.coachingSummary,
    groundingReport: frozenRes.groundingReport,
    acceptedPatches: [],
    rejectedReasons: frozenRes.rejectedReasons || [],
    warnings: frozenRes.warnings || [],
    selfCorrectionsUsed,
    ...(upstreamError ? { upstreamError } : {}),
  };

  return scrubResultIfSolo(out, scope, dynamicClubTerms);
}

/**
 * Runs direct Gemini `propose_tactical_delta` analysis on a frozen real CS2 `Before` scene
 * with strict 4-lock enforcement, exact 1x Self-Correction loop, and zero-guess fallback.
 */
export async function runDirectSceneDeltaAnalysis({
  payload = {},
  coachSceneContext = null,
  incidentFrame = null,
  deepDoc = null,
  overviewDoc = null,
  scope = 'solo',
  locale = 'fa',
  dynamicClubTerms = [],
  aiClient = null,
  secretToRedact = '',
  unavailableReason = null,
  unavailableMessage = null,
  modelAttempts = DIRECT_SCENE_MODEL_ATTEMPTS,
  maxSelfCorrections = DEFAULT_DIRECT_SELF_CORRECTIONS,
  budgetMs = DEFAULT_DIRECT_BUDGET_MS,
  nowIso = null,
} = {}) {
  const safePayload = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const safeScope = scope === 'club' ? 'club' : 'solo';
  const safeLocale = normalizeServerLocale(locale) || 'fa';
  const isFrozenStrictMode = true;

  const reqMap = cleanShort(safePayload.mapSlug || safePayload.map || safePayload.mapName || coachSceneContext?.mapName || incidentFrame?.mapName || '', 48);
  const reqLevel = safePayload.level || safePayload.sourceAnchor?.level || coachSceneContext?.level || null;
  const mistakeCode = cleanShort(safePayload.mistakeCode || coachSceneContext?.mistakeCode || '', 64);
  const criticalMomentKind = cleanShort(safePayload.criticalMomentKind || '', 48);
  const callout = cleanShort(safePayload.callout || safePayload.sourceAnchor?.callout || coachSceneContext?.callout || '', 60);
  const title = cleanShort(safePayload.title || '', 96);
  const problemSummary = cleanShort(safePayload.problemSummary || '', 240);
  const expectedOutcome = cleanShort(safePayload.expectedOutcome || '', 240);

  const reqSourceAnchor =
    safePayload.sourceAnchor && typeof safePayload.sourceAnchor === 'object' && !Array.isArray(safePayload.sourceAnchor)
      ? { ...safePayload.sourceAnchor }
      : {
          ...(coachSceneContext?.matchId ? { matchId: coachSceneContext.matchId } : {}),
          ...(coachSceneContext?.roundNumber != null ? { roundNumber: coachSceneContext.roundNumber } : {}),
          ...(coachSceneContext?.tick != null ? { tick: coachSceneContext.tick } : {}),
          ...(incidentFrame?.anchorTick != null ? { tick: incidentFrame.anchorTick } : {}),
          ...(incidentFrame?.roundNumber != null ? { roundNumber: incidentFrame.roundNumber } : {}),
          ...(coachSceneContext?.sec != null ? { sec: coachSceneContext.sec } : {}),
          ...(coachSceneContext?.criticalMomentId ? { criticalMomentId: coachSceneContext.criticalMomentId } : {}),
          ...(coachSceneContext?.focusPlayerId ? { focusPlayerId: coachSceneContext.focusPlayerId } : {}),
          ...(callout ? { callout } : {}),
          ...(reqLevel ? { level: reqLevel } : {}),
        };

  const preResolve = resolveBeforeSceneForStrat({
    toolArgs: {
      mapSlug: reqMap || undefined,
      level: reqLevel || undefined,
      sourceAnchor: Object.keys(reqSourceAnchor).length ? reqSourceAnchor : undefined,
    },
    deepDoc,
    overviewDoc,
    coachSceneContext,
    incidentFrame,
    locale: safeLocale,
    isFrozenStrictMode,
    mistakeCode: mistakeCode || null,
  });

  if (!preResolve.groundedBefore || preResolve.groundedBefore.available !== true) {
    const errCode = preResolve.groundedBefore?.error_code || 'REPLAY_FRAMES_REQUIRED';
    const httpStatus = Number.isInteger(preResolve.groundedBefore?.http_status)
      ? preResolve.groundedBefore.http_status
      : 422;
    return scrubResultIfSolo({
      ok: false,
      beforeReady: false,
      aiPatchStatus: 'unavailable',
      status: 'before_unavailable',
      httpStatus,
      errorCode: errCode,
      error: defaultMissingBeforeMessage(safeLocale, errCode),
      compilerVersion: STRAT_COMPILER_VERSION,
      directSceneCoachVersion: DIRECT_SCENE_COACH_VERSION,
      compiledBoardDoc: null,
      acceptedPatches: [],
      rejectedReasons: [],
      warnings: Array.isArray(preResolve.groundedBefore?.warnings) ? preResolve.groundedBefore.warnings : [errCode],
      selfCorrectionsUsed: 0,
    }, safeScope, dynamicClubTerms);
  }

  const groundedBefore = preResolve.groundedBefore;
  const locks = buildImmutableLocksSnapshot(groundedBefore);
  const resolvedTitle = title || `${(preResolve.mapInfo?.mapSlug || 'map').toUpperCase()} ${locks.friendly_side || 'T'} Frozen Scene`;
  const effectiveAnchor = preResolve.anchor || (Object.keys(reqSourceAnchor).length ? reqSourceAnchor : null);

  if (!aiClient || typeof aiClient?.interactions?.create !== 'function') {
    return buildFrozenUnavailableResult({
      groundedBefore,
      mapInfo: preResolve.mapInfo,
      effectiveLevel: preResolve.effectiveLevel,
      anchor: effectiveAnchor,
      scope: safeScope,
      locale: safeLocale,
      title: resolvedTitle,
      problemSummary,
      expectedOutcome,
      dynamicClubTerms,
      unavailableReason: unavailableReason || 'missing_key',
      unavailableMessage,
      selfCorrectionsUsed: 0,
      nowIso,
    });
  }

  const coachingMode = safeScope === 'club' ? 'lobby_5v5' : 'solo_pro';
  const systemInstruction = buildDirectSystemInstruction({
    locale: safeLocale,
    coachingMode,
    mistakeCode,
  });
  const roundEvidence = sanitizeRoundEvidence(safePayload.roundEvidence);
  const promptContext = buildCompactFrozenPromptContext({
    groundedBefore,
    locks,
    incidentFrame,
    roundEvidence,
    mistakeCode,
    criticalMomentKind,
    callout,
    mapInfo: preResolve.mapInfo,
    effectiveLevel: preResolve.effectiveLevel,
    scope: safeScope,
    dynamicClubTerms,
  });

  const deltaDecl = getTacticalDeltaToolDeclaration();
  const tools = [{
    ...deltaDecl,
    parameters: sanitizeSchemaForGemini(deltaDecl.parameters),
  }];

  const baseUserPrompt = safeLocale === 'en'
    ? 'Analyze this frozen CS2 scene and call `propose_tactical_delta` with the smallest valid friendly-side fix obeying all 4 immutable reality locks.'
    : 'این صحنهٔ واقعی فریز‌شدهٔ CS2 را تحلیل کن و با رعایت ۴ قفل غیرقابل‌تغییر، ابزار `propose_tactical_delta` را با حداقل تغییر تیم خودی فراخوانی کن.';

  const initialInputText = `${baseUserPrompt}\n\n${wrapUntrustedData(promptContext, { label: 'frozen_scene', maxLen: 80000 })}`;
  const attempts = Array.isArray(modelAttempts) && modelAttempts.length > 0 ? modelAttempts : DIRECT_SCENE_MODEL_ATTEMPTS;
  const maxCorrections = Math.max(0, Math.min(1, Number(maxSelfCorrections) || 0));
  const startTs = Date.now();

  let lastUpstreamErr = null;
  let lastReasonCode = 'upstream_error';
  let finalDeltaPatch = null;
  let finalModelUsed = null;
  let selfCorrectionsUsed = 0;

  for (let aIdx = 0; aIdx < attempts.length; aIdx += 1) {
    const att = attempts[aIdx];
    const remainingBudget = budgetMs - (Date.now() - startTs);
    if (remainingBudget < 2000) {
      lastReasonCode = 'timeout';
      break;
    }
    if (att.delayMs > 0) {
      await sleepMs(Math.min(att.delayMs, 400));
    }

    const reqPayload = {
      model: att.model,
      input: initialInputText,
      system_instruction: systemInstruction,
      tools,
      store: false,
      ...(att.thinkingLevel ? { generation_config: { thinking_level: att.thinkingLevel } } : {}),
    };

    try {
      const interaction = await withTimeout(
        aiClient.interactions.create(reqPayload),
        Math.min(att.timeoutMs || 18000, remainingBudget),
        'Direct scene AI delta analysis timed out'
      );

      const extracted = extractRawDeltaPayloadFromInteraction(interaction);
      const parseRawIfString = (raw) => {
        if (typeof raw !== 'string') return raw;
        try {
          return JSON.parse(raw);
        } catch {
          return raw;
        }
      };
      const rawCandidate = parseRawIfString(extracted.rawArgs);
      let schemaRes = extracted.source === 'none' || extracted.source === 'invalid_json'
        ? {
            ok: false,
            errorCode: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA,
            reason: extracted.source === 'invalid_json'
              ? 'Model returned invalid JSON instead of propose_tactical_delta.'
              : 'Model did not invoke propose_tactical_delta.',
            errors: [{ code: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA, message: 'Call propose_tactical_delta with a valid Delta Patch.' }],
            rejectedPatches: [],
          }
        : validateProposeTacticalDeltaArgs(rawCandidate, { groundedBefore });

      let enforcement = schemaRes.ok
        ? enforceDeltaPatchLocks(rawCandidate, {
            groundedBefore,
            locks,
            mapName: preResolve.mapInfo?.mapName || groundedBefore.mapName,
          })
        : null;

      let candidatePatch = schemaRes.ok ? rawCandidate : null;
      const hasHardIssue = !schemaRes.ok || (enforcement && enforcement.errors.length > 0);

      // Exact 1x Self-Correction loop on schema or 4-lock violation
      if (hasHardIssue && selfCorrectionsUsed < maxCorrections) {
        const retryRemaining = budgetMs - (Date.now() - startTs);
        if (retryRemaining >= 2500) {
          selfCorrectionsUsed += 1;
          const feedbackObj = buildCorrectionFeedback({
            errors: schemaRes.ok ? (enforcement?.errors || []) : (schemaRes.errors || [{ code: schemaRes.errorCode, message: schemaRes.reason }]),
            rejectedPatches: schemaRes.ok ? (enforcement?.rejectedPatches || []) : (schemaRes.rejectedPatches || []),
            locks,
            secretToRedact,
          });
          const retryInput = extracted.source === 'function_call' && extracted.callId
            ? [
                { type: 'user_input', content: [{ type: 'text', text: initialInputText }] },
                ...(Array.isArray(interaction?.steps) ? interaction.steps : []),
                {
                  type: 'function_result',
                  call_id: extracted.callId,
                  name: PROPOSE_TACTICAL_DELTA_TOOL.name,
                  result: JSON.stringify(feedbackObj),
                },
              ]
            : `${initialInputText}\n\n${wrapUntrustedData(feedbackObj, { label: 'correction_feedback', maxLen: 16000 })}`;

          const retryInteraction = await withTimeout(
            aiClient.interactions.create({
              ...reqPayload,
              input: retryInput,
            }),
            Math.min(att.timeoutMs || 18000, retryRemaining),
            'Direct scene AI self-correction timed out'
          );

          const retryExtracted = extractRawDeltaPayloadFromInteraction(retryInteraction);
          if (retryExtracted.source !== 'none' && retryExtracted.source !== 'invalid_json') {
            const retryRaw = parseRawIfString(retryExtracted.rawArgs);
            const retrySchema = validateProposeTacticalDeltaArgs(retryRaw, { groundedBefore });
            if (retrySchema.ok) {
              candidatePatch = retryRaw;
            }
          }
        }
      }

      finalDeltaPatch = candidatePatch;
      finalModelUsed = att.model;
      lastUpstreamErr = null;
      break;
    } catch (err) {
      lastUpstreamErr = err;
      finalModelUsed = null;
      const errInfo = extractGeminiErrorInfo(err, secretToRedact);
      const isTimeout = /timed out|ETIMEDOUT|AbortError/i.test(String(err?.message || '')) || errInfo.status === 504;
      const isAuthErr = errInfo.status === 401 || errInfo.status === 403 || /API_KEY_INVALID|invalid api key|PERMISSION_DENIED/i.test(errInfo.combined);
      const isQuotaErr = errInfo.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(errInfo.combined);

      lastReasonCode = isTimeout ? 'timeout' : (isQuotaErr ? 'quota_exceeded' : (isAuthErr ? 'invalid_key' : 'upstream_error'));
      if (isAuthErr) break;
      const canFallback = aIdx + 1 < attempts.length && (isModelFallbackEligibleError(err) || isRetryableGeminiError(err) || isTimeout);
      if (!canFallback) break;
    }
  }

  if (lastUpstreamErr && !finalModelUsed) {
    const safeErrText = redactApiKeySecrets(String(lastUpstreamErr?.message || 'Upstream AI error'), secretToRedact).slice(0, 180);
    return buildFrozenUnavailableResult({
      groundedBefore,
      mapInfo: preResolve.mapInfo,
      effectiveLevel: preResolve.effectiveLevel,
      anchor: effectiveAnchor,
      scope: safeScope,
      locale: safeLocale,
      title: resolvedTitle,
      problemSummary,
      expectedOutcome,
      dynamicClubTerms,
      unavailableReason: lastReasonCode,
      unavailableMessage: defaultUnavailableMessage(safeLocale, lastReasonCode),
      upstreamError: { code: lastReasonCode, message: safeErrText },
      selfCorrectionsUsed,
      nowIso,
    });
  }

  const deltaRes = applyDeltaPatchToFrozenScene({
    groundedBefore,
    deltaPatch: finalDeltaPatch,
    mapInfo: preResolve.mapInfo,
    effectiveLevel: preResolve.effectiveLevel,
    anchor: effectiveAnchor,
    scope: safeScope,
    locale: safeLocale,
    title: resolvedTitle,
    problemSummary,
    expectedOutcome,
    nowIso,
  });

  const status = deltaRes.aiPatchStatus === 'unavailable' ? 'ai_patch_unavailable' : deltaRes.aiPatchStatus;
  const out = {
    ok: Boolean(deltaRes.compiledBoardDoc),
    beforeReady: true,
    aiPatchStatus: deltaRes.aiPatchStatus,
    status,
    strategyChoice: deltaRes.strategyChoice || null,
    compilerVersion: deltaRes.compilerVersion || STRAT_COMPILER_VERSION,
    directSceneCoachVersion: DIRECT_SCENE_COACH_VERSION,
    modelUsed: finalModelUsed,
    selfCorrectionsUsed,
    groundingSource: groundedBefore?.grounding_fidelity || 'incident_frame',
    compiledBoardDoc: deltaRes.compiledBoardDoc,
    coachingSummary: deltaRes.coachingSummary,
    groundingReport: deltaRes.groundingReport,
    acceptedPatches: deltaRes.acceptedPatches || [],
    rejectedReasons: deltaRes.rejectedReasons || [],
    warnings: deltaRes.warnings || [],
  };

  return scrubResultIfSolo(out, safeScope, dynamicClubTerms);
}
