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

import { normalizeServerLocale, tServer } from '../../locales/registry.js';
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
export const DEFAULT_DIRECT_BUDGET_MS = 62000;
export const MAX_THINKING_SUMMARY_LEN = 2400;

export const DIRECT_SCENE_MODEL_ATTEMPTS = Object.freeze([
  Object.freeze({ model: 'gemini-helium', timeoutMs: 24000, delayMs: 0, thinkingLevel: 'low', reserveForNextMs: 18000 }),
  Object.freeze({ model: 'gemini-4-hydrogen', timeoutMs: 20000, delayMs: 120, thinkingLevel: 'low', reserveForNextMs: 12000 }),
  Object.freeze({ model: 'gemini-3.5-flash-lite', timeoutMs: 16000, delayMs: 120, thinkingLevel: null, reserveForNextMs: 0 }),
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
  'model_used',
  'modelUsed',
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
  if (reasonCode === 'quota_exceeded') {
    return tServer(locale, 'aiPatchQuotaExceeded');
  }
  if (reasonCode === 'missing_key') {
    return tServer(locale, 'aiPatchMissingKey');
  }
  if (reasonCode === 'timeout') {
    return tServer(locale, 'aiPatchTimeout');
  }
  return tServer(locale, 'aiPatchUnavailable');
}

function defaultMissingBeforeMessage(locale, errorCode) {
  if (errorCode === 'INCOMPLETE_SCENE_SNAPSHOT') {
    return tServer(locale, 'incompleteSceneSnapshot');
  }
  return tServer(locale, 'replayFramesRequired');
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

function extractThoughtTextFromSummaryNode(summary) {
  if (!summary) return '';
  if (typeof summary === 'string') return summary;
  if (Array.isArray(summary)) {
    return summary
      .map((part) => {
        if (!part) return '';
        if (typeof part === 'string') return part;
        if (typeof part.text === 'string') return part.text;
        return '';
      })
      .filter(Boolean)
      .join(' ');
  }
  if (typeof summary === 'object' && typeof summary.text === 'string') {
    return summary.text;
  }
  return '';
}

function extractThoughtSummaryFromInteraction(interaction) {
  const stepList = [
    ...(Array.isArray(interaction?.steps) ? interaction.steps : []),
    ...(Array.isArray(interaction?.outputs) ? interaction.outputs : []),
  ];
  const chunks = [];
  for (const step of stepList) {
    if (!step || step.type !== 'thought') continue;
    const txt = extractThoughtTextFromSummaryNode(step.summary || step.content || step.text);
    if (txt && txt.trim()) chunks.push(txt.trim());
  }
  if (!chunks.length && typeof interaction?.thought_summary === 'string' && interaction.thought_summary.trim()) {
    chunks.push(interaction.thought_summary.trim());
  }
  return chunks.join('\n').trim();
}

function cleanAndScrubThoughtText(rawText, { secretToRedact = '', scope = 'solo', dynamicClubTerms = [] } = {}) {
  if (typeof rawText !== 'string' || !rawText) return '';
  let text = redactApiKeySecrets(rawText, secretToRedact);
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/[<>]/g, '');
  if (scope === 'solo') {
    const scrubbed = scrubClubLeaksInValue({ thought: text }, {
      dynamicTerms: dynamicClubTerms,
      preserveKeys: [],
    });
    text = typeof scrubbed?.thought === 'string' ? scrubbed.thought : text;
  }
  return text.slice(0, MAX_THINKING_SUMMARY_LEN);
}

function isAsyncIterableValue(val) {
  return Boolean(val && (typeof val === 'object' || typeof val === 'function') && typeof val[Symbol.asyncIterator] === 'function');
}

async function runInteractionCapturingThoughts({
  aiClient,
  reqPayload,
  timeoutMs,
  timeoutMessage,
  wantStream = false,
  onThoughtDelta = null,
  onStreamUnsupported = null,
  secretToRedact = '',
  scope = 'solo',
  dynamicClubTerms = [],
}) {
  const sanitizeFn = (t) => cleanAndScrubThoughtText(t, { secretToRedact, scope, dynamicClubTerms });

  const consumeStream = async (streamOrObj) => {
    if (!isAsyncIterableValue(streamOrObj)) {
      const thoughtFull = sanitizeFn(extractThoughtSummaryFromInteraction(streamOrObj));
      if (thoughtFull && typeof onThoughtDelta === 'function') {
        onThoughtDelta(thoughtFull, thoughtFull);
      }
      return { interaction: streamOrObj, thoughtSummary: thoughtFull };
    }

    const steps = [];
    const activeStepsByIdx = new Map();
    const fnCallArgBuffers = new Map();
    let outputText = '';
    let thoughtAccum = '';
    let completedInteraction = null;

    const appendThought = (rawDelta) => {
      if (!rawDelta || typeof rawDelta !== 'string') return;
      const cleanDelta = sanitizeFn(rawDelta);
      if (!cleanDelta) return;
      const remaining = MAX_THINKING_SUMMARY_LEN - thoughtAccum.length;
      if (remaining <= 0) return;
      const piece = cleanDelta.slice(0, remaining);
      thoughtAccum += piece;
      if (typeof onThoughtDelta === 'function') {
        onThoughtDelta(piece, thoughtAccum);
      }
    };

    for await (const ev of streamOrObj) {
      if (!ev || typeof ev !== 'object') continue;
      const evType = String(ev.event_type || ev.type || '').trim();

      if (evType === 'error') {
        const errMsg = redactApiKeySecrets(
          String(ev.error?.message || ev.message || 'Interaction stream error'),
          secretToRedact
        );
        const streamErr = new Error(errMsg || 'Interaction stream error');
        streamErr.status = Number(ev.error?.code || ev.status || 500) || 500;
        throw streamErr;
      }

      if ((evType === 'step.start' || evType === 'content.start') && (ev.step || ev.content) && typeof (ev.step || ev.content) === 'object') {
        const idx = Number.isInteger(ev.index) ? ev.index : steps.length;
        const stepCopy = { ...(ev.step || ev.content) };
        activeStepsByIdx.set(idx, stepCopy);
        if (stepCopy.type === 'thought') {
          const initialThought = extractThoughtTextFromSummaryNode(stepCopy.summary || stepCopy.content || stepCopy.text);
          if (initialThought) appendThought(initialThought);
        }
        continue;
      }

      if ((evType === 'step.delta' || evType === 'content.delta') && ev.delta && typeof ev.delta === 'object') {
        const idx = Number.isInteger(ev.index) ? ev.index : Math.max(0, activeStepsByIdx.size - 1);
        const delta = ev.delta;
        const deltaType = String(delta.type || '').trim();
        if (deltaType === 'thought_summary' || deltaType === 'thought') {
          const chunk =
            extractThoughtTextFromSummaryNode(delta.summary) ||
            extractThoughtTextFromSummaryNode(delta.content) ||
            (typeof delta.text === 'string' ? delta.text : '') ||
            (typeof delta.thought === 'string' ? delta.thought : '');
          if (chunk) appendThought(chunk);
        } else if (deltaType === 'text' && typeof delta.text === 'string') {
          outputText += delta.text;
        } else if (deltaType === 'function_call') {
          const existing = activeStepsByIdx.get(idx) || { type: 'function_call' };
          if (delta.id && !existing.id) existing.id = delta.id;
          if (delta.name && !existing.name) existing.name = delta.name;
          if (delta.arguments && typeof delta.arguments === 'object') {
            existing.arguments = delta.arguments;
          } else if (typeof delta.arguments === 'string') {
            fnCallArgBuffers.set(idx, (fnCallArgBuffers.get(idx) || '') + delta.arguments);
          }
          activeStepsByIdx.set(idx, existing);
        } else if (typeof delta.text === 'string' && activeStepsByIdx.get(idx)?.type === 'thought') {
          appendThought(delta.text);
        }
        continue;
      }

      if (evType === 'step.stop' || evType === 'content.stop') {
        const idx = Number.isInteger(ev.index) ? ev.index : null;
        const rawStopped = ev.step || ev.content;
        const stepObj = rawStopped && typeof rawStopped === 'object'
          ? { ...(idx !== null ? activeStepsByIdx.get(idx) : null), ...rawStopped }
          : (idx !== null ? activeStepsByIdx.get(idx) : null);
        if (stepObj) {
          if (stepObj.type === 'function_call' && idx !== null && fnCallArgBuffers.has(idx) && !stepObj.arguments) {
            try {
              stepObj.arguments = JSON.parse(fnCallArgBuffers.get(idx));
            } catch {
              stepObj.arguments = fnCallArgBuffers.get(idx);
            }
          }
          if (stepObj.type === 'thought' && !thoughtAccum) {
            const stopThought = extractThoughtTextFromSummaryNode(stepObj.summary || stepObj.content || stepObj.text);
            if (stopThought) appendThought(stopThought);
          }
          steps.push(stepObj);
        }
        continue;
      }

      if ((evType === 'interaction.completed' || evType === 'interaction.complete') && ev.interaction && typeof ev.interaction === 'object') {
        completedInteraction = ev.interaction;
        if (!thoughtAccum) {
          const finalThought = extractThoughtSummaryFromInteraction(completedInteraction);
          if (finalThought) appendThought(finalThought);
        }
        continue;
      }

      // Direct non-standard fallback chunks carrying thought or output_text
      if (typeof ev.thought_summary === 'string' && !thoughtAccum) {
        appendThought(ev.thought_summary);
      }
      if (typeof ev.output_text === 'string' && !outputText) {
        outputText = ev.output_text;
      }
    }

    for (const [idx, stepObj] of activeStepsByIdx.entries()) {
      if (stepObj && stepObj.type === 'function_call' && fnCallArgBuffers.has(idx) && !stepObj.arguments) {
        try {
          stepObj.arguments = JSON.parse(fnCallArgBuffers.get(idx));
        } catch {
          stepObj.arguments = fnCallArgBuffers.get(idx);
        }
      }
    }

    const baseInteraction = completedInteraction && typeof completedInteraction === 'object'
      ? { ...completedInteraction }
      : {};
    if ((!Array.isArray(baseInteraction.steps) || baseInteraction.steps.length === 0) && Array.isArray(baseInteraction.outputs) && baseInteraction.outputs.length > 0) {
      baseInteraction.steps = baseInteraction.outputs;
    }
    if (!Array.isArray(baseInteraction.steps) || baseInteraction.steps.length === 0) {
      if (steps.length > 0) baseInteraction.steps = steps;
      else if (activeStepsByIdx.size > 0) baseInteraction.steps = Array.from(activeStepsByIdx.values());
    }
    if (!baseInteraction.output_text && outputText) {
      baseInteraction.output_text = outputText;
    }
    return {
      interaction: baseInteraction,
      thoughtSummary: sanitizeFn(thoughtAccum || extractThoughtSummaryFromInteraction(baseInteraction)),
    };
  };

  const runNonStreaming = async () => {
    const execCreate = (payload) => withTimeout(
      aiClient.interactions.create(payload),
      timeoutMs,
      timeoutMessage
    );
    try {
      const interaction = await execCreate(reqPayload);
      return consumeStream(interaction);
    } catch (err) {
      const info = extractGeminiErrorInfo(err, secretToRedact);
      const isAuthErr = info.status === 401 || info.status === 403 || /API_KEY_INVALID|invalid api key|PERMISSION_DENIED/i.test(info.combined);
      const isQuotaErr = Boolean(err?.fromKeyPoolCooldown) || info.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(info.combined);
      const isInvalidConfig = !isAuthErr && !isQuotaErr && reqPayload.generation_config && (info.status === 400 || /INVALID_ARGUMENT|thinking/i.test(info.combined));
      if (isInvalidConfig) {
        const { generation_config: _dropCfg, ...cleanPayload } = reqPayload;
        const retryInteraction = await execCreate(cleanPayload);
        return consumeStream(retryInteraction);
      }
      throw err;
    }
  };

  if (wantStream) {
    try {
      const streamRes = await withTimeout(
        (async () => {
          const created = await aiClient.interactions.create({ ...reqPayload, stream: true });
          return consumeStream(created);
        })(),
        timeoutMs,
        timeoutMessage
      );
      const hasAnyOutput =
        extractInteractionFunctionCalls(streamRes?.interaction).length > 0 ||
        Boolean(extractAllModelOutputText(streamRes?.interaction));
      if (hasAnyOutput) {
        return streamRes;
      }
      if (typeof onStreamUnsupported === 'function') {
        try { onStreamUnsupported(); } catch {}
      }
    } catch (streamErr) {
      const info = extractGeminiErrorInfo(streamErr, secretToRedact);
      const isAuthErr = info.status === 401 || info.status === 403 || /API_KEY_INVALID|invalid api key|PERMISSION_DENIED/i.test(info.combined);
      const isQuotaErr = Boolean(streamErr?.fromKeyPoolCooldown) || info.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(info.combined);
      const isTimeoutErr = /timed out|ETIMEDOUT|AbortError/i.test(String(streamErr?.message || '')) || info.status === 504;
      if (isAuthErr || isQuotaErr || isTimeoutErr) {
        throw streamErr;
      }
      if (typeof onStreamUnsupported === 'function') {
        try { onStreamUnsupported(); } catch {}
      }
    }
  }

  return runNonStreaming();
}

function extractAllModelOutputText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const nodes = [
    ...(Array.isArray(interaction?.steps) ? interaction.steps : []),
    ...(Array.isArray(interaction?.outputs) ? interaction.outputs : []),
  ];
  let combined = '';
  for (const step of nodes) {
    if (!step) continue;
    if (step.type === 'text' && typeof step.text === 'string') {
      combined += step.text;
      continue;
    }
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const c of step.content) {
        if (c && c.type === 'text' && typeof c.text === 'string') {
          combined += c.text;
        }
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
  streamThoughts = false,
  onEvent = null,
  nowIso = null,
} = {}) {
  const safeEmit = (eventName, data = {}) => {
    if (typeof onEvent !== 'function') return;
    try {
      onEvent(eventName, data);
    } catch {}
  };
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

  safeEmit('stage', {
    stage: 'grounding_scene',
    label: safeLocale === 'en' ? 'Reading frozen replay frame & player positions...' : 'خواندن فریم واقعی بازپخش و موقعیت بازیکنان...',
  });

  const groundedBefore = preResolve.groundedBefore;
  const locks = buildImmutableLocksSnapshot(groundedBefore);
  const resolvedTitle = title || `${(preResolve.mapInfo?.mapSlug || 'map').toUpperCase()} ${locks.friendly_side || 'T'} Frozen Scene`;
  const effectiveAnchor = preResolve.anchor || (Object.keys(reqSourceAnchor).length ? reqSourceAnchor : null);

  safeEmit('stage', {
    stage: 'locks_built',
    label: safeLocale === 'en' ? 'Applying 4 immutable reality locks (gear, utility, opponents, Nav-Grid)...' : 'اعمال ۴ قفل غیرقابل‌تغییر (موجودی، یوتیلیتی، حریفان، نقشه)...',
  });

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
  let finalThinkingSummary = '';
  let selfCorrectionsUsed = 0;
  let allowStreamForRun = Boolean(streamThoughts);

  for (let aIdx = 0; aIdx < attempts.length; aIdx += 1) {
    const att = attempts[aIdx];
    const hasNextAttempt = aIdx + 1 < attempts.length;
    const remainingBudget = budgetMs - (Date.now() - startTs);
    if (remainingBudget < 1500) {
      lastReasonCode = 'timeout';
      break;
    }
    if (att.delayMs > 0) {
      await sleepMs(Math.min(att.delayMs, 400));
    }

    const postDelayRemaining = budgetMs - (Date.now() - startTs);
    const reservedForNext =
      hasNextAttempt && budgetMs > 12000
        ? Math.min(Number(att.reserveForNextMs) || 0, Math.floor(postDelayRemaining * 0.45))
        : 0;
    const attemptTimeoutMs = Math.min(
      att.timeoutMs || 18000,
      Math.max(1500, postDelayRemaining - reservedForNext)
    );

    safeEmit('model', {
      model: att.model,
      attempt: aIdx + 1,
      totalAttempts: attempts.length,
      ...(aIdx > 0 ? { fallbackFrom: attempts[aIdx - 1].model, reason: lastReasonCode } : {}),
    });
    safeEmit('stage', {
      stage: aIdx > 0 ? 'model_fallback' : 'model_attempt',
      model: att.model,
      label: aIdx > 0
        ? (safeLocale === 'en'
            ? `Switching to lighter model (${att.model})...`
            : `سوییچ خودکار به مدل سبک‌تر (${att.model})...`)
        : (safeLocale === 'en'
            ? `Analyzing scene with ${att.model}...`
            : `در حال تحلیل صحنه با مدل ${att.model}...`),
    });

    const reqPayload = {
      model: att.model,
      input: initialInputText,
      system_instruction: systemInstruction,
      tools,
      store: false,
      ...(att.thinkingLevel ? { generation_config: { thinking_level: att.thinkingLevel } } : {}),
    };

    try {
      const turn1Res = await runInteractionCapturingThoughts({
        aiClient,
        reqPayload,
        timeoutMs: attemptTimeoutMs,
        timeoutMessage: 'Direct scene AI delta analysis timed out',
        wantStream: allowStreamForRun,
        onStreamUnsupported: () => {
          allowStreamForRun = false;
        },
        secretToRedact,
        scope: safeScope,
        dynamicClubTerms,
        onThoughtDelta: (delta, accumulated) => {
          safeEmit('thought', { delta, text: accumulated, model: att.model, phase: 'initial' });
        },
      });
      const interaction = turn1Res.interaction;
      let attemptThought = turn1Res.thoughtSummary || '';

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

      // Exact 1x Self-Correction loop on schema or 4-lock violation (isolated try/catch so valid Turn 1 is never discarded)
      if (hasHardIssue && selfCorrectionsUsed < maxCorrections) {
        const retryRemaining = budgetMs - (Date.now() - startTs);
        if (retryRemaining >= 2500) {
          selfCorrectionsUsed += 1;
          safeEmit('stage', {
            stage: 'self_correction',
            model: att.model,
            label: safeLocale === 'en'
              ? 'Refining proposal to strictly satisfy all 4 reality locks...'
              : 'در حال اصلاح خودکار پیشنهاد برای انطباق کامل با ۴ قفل واقعی...',
          });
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

          try {
            const retryRes = await runInteractionCapturingThoughts({
              aiClient,
              reqPayload: {
                ...reqPayload,
                input: retryInput,
              },
              timeoutMs: Math.min(att.timeoutMs || 18000, retryRemaining),
              timeoutMessage: 'Direct scene AI self-correction timed out',
              wantStream: allowStreamForRun,
              onStreamUnsupported: () => {
                allowStreamForRun = false;
              },
              secretToRedact,
              scope: safeScope,
              dynamicClubTerms,
              onThoughtDelta: (delta, accumulated) => {
                const combined = attemptThought
                  ? `${attemptThought}\n\n${accumulated}`.slice(0, MAX_THINKING_SUMMARY_LEN)
                  : accumulated;
                safeEmit('thought', { delta, text: combined, model: att.model, phase: 'self_correction' });
              },
            });
            if (retryRes.thoughtSummary) {
              attemptThought = attemptThought
                ? `${attemptThought}\n\n${retryRes.thoughtSummary}`.slice(0, MAX_THINKING_SUMMARY_LEN)
                : retryRes.thoughtSummary;
            }
            const retryExtracted = extractRawDeltaPayloadFromInteraction(retryRes.interaction);
            if (retryExtracted.source !== 'none' && retryExtracted.source !== 'invalid_json') {
              const retryRaw = parseRawIfString(retryExtracted.rawArgs);
              const retrySchema = validateProposeTacticalDeltaArgs(retryRaw, { groundedBefore });
              if (retrySchema.ok) {
                candidatePatch = retryRaw;
              }
            }
          } catch (retryErr) {
            const retryInfo = extractGeminiErrorInfo(retryErr, secretToRedact);
            console.warn(
              `[direct-scene-coach] self-correction skipped on ${att.model} status=${retryInfo.status || 0} msg=${String(retryInfo.googleMessage || retryErr?.message || '').slice(0, 120)}`
            );
            // If Turn 1 had NO schema-valid patch and we have a lighter fallback model, let the loop continue
            if (!candidatePatch && hasNextAttempt) {
              const isTimeout = /timed out|ETIMEDOUT|AbortError/i.test(String(retryErr?.message || '')) || retryInfo.status === 504;
              const isQuotaErr = retryInfo.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(retryInfo.combined);
              lastReasonCode = isTimeout ? 'timeout' : (isQuotaErr ? 'quota_exceeded' : 'upstream_error');
              lastUpstreamErr = retryErr;
              continue;
            }
          }
        }
      }

      finalDeltaPatch = candidatePatch;
      finalModelUsed = att.model;
      finalThinkingSummary = cleanAndScrubThoughtText(attemptThought, {
        secretToRedact,
        scope: safeScope,
        dynamicClubTerms,
      });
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
      console.warn(
        `[direct-scene-coach] attempt ${aIdx + 1}/${attempts.length} (${att.model}) failed reason=${lastReasonCode} status=${errInfo.status || 0} msg=${String(errInfo.googleMessage || err?.message || '').slice(0, 140)}`
      );
      if (isAuthErr) break;
      const canFallback = hasNextAttempt && (isModelFallbackEligibleError(err) || isRetryableGeminiError(err) || isTimeout || isQuotaErr);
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

  safeEmit('stage', {
    stage: 'compiling_delta',
    model: finalModelUsed,
    label: safeLocale === 'en'
      ? 'Validating A* paths & compiling the Strat Board...'
      : 'اعتبارسنجی مسیرهای A* و ساخت نهایی تخته تاکتیک...',
  });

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

  const safeModelUsed = typeof finalModelUsed === 'string' ? finalModelUsed.trim().slice(0, 64) : '';
  const mergedSummary =
    deltaRes.coachingSummary && typeof deltaRes.coachingSummary === 'object'
      ? {
          ...deltaRes.coachingSummary,
          ...(finalThinkingSummary ? { thinking_summary: finalThinkingSummary } : {}),
          ...(safeModelUsed ? { model_used: safeModelUsed } : {}),
        }
      : (finalThinkingSummary || safeModelUsed
          ? {
              ...(finalThinkingSummary ? { thinking_summary: finalThinkingSummary } : {}),
              ...(safeModelUsed ? { model_used: safeModelUsed } : {}),
            }
          : null);
  const compiledBoardDoc =
    deltaRes.compiledBoardDoc && typeof deltaRes.compiledBoardDoc === 'object'
      ? {
          ...deltaRes.compiledBoardDoc,
          ...(mergedSummary ? { coaching_summary: mergedSummary } : {}),
        }
      : deltaRes.compiledBoardDoc;

  const status = deltaRes.aiPatchStatus === 'unavailable' ? 'ai_patch_unavailable' : deltaRes.aiPatchStatus;
  const out = {
    ok: Boolean(compiledBoardDoc),
    beforeReady: true,
    aiPatchStatus: deltaRes.aiPatchStatus,
    status,
    strategyChoice: deltaRes.strategyChoice || null,
    compilerVersion: deltaRes.compilerVersion || STRAT_COMPILER_VERSION,
    directSceneCoachVersion: DIRECT_SCENE_COACH_VERSION,
    modelUsed: safeModelUsed || null,
    ...(finalThinkingSummary ? { thinkingSummary: finalThinkingSummary } : {}),
    selfCorrectionsUsed,
    groundingSource: groundedBefore?.grounding_fidelity || 'incident_frame',
    compiledBoardDoc,
    coachingSummary: mergedSummary,
    groundingReport: deltaRes.groundingReport,
    acceptedPatches: deltaRes.acceptedPatches || [],
    rejectedReasons: deltaRes.rejectedReasons || [],
    warnings: deltaRes.warnings || [],
  };

  return scrubResultIfSolo(out, safeScope, dynamicClubTerms);
}
