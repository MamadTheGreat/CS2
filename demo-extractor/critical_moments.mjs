/**
 * MatchMind CS2 v6.0 — Action 3.5.1
 * Pure, deterministic, zero-AI-token critical moments extractor.
 *
 * Extracts a compact, strictly null-safe array of up to 15 high-signal
 * critical moments from `deep.rounds[]` during demo processing so Phase 4
 * replay auto-pause and Coach Master Prompt can consume them with 0 tokens.
 *
 * Kinds: 'mistake' | 'swing' | 'utility_fail' | 'tactical_denial' | 'untraded_death' | 'clutch'
 */

export const CRITICAL_MOMENTS_VERSION = '6.0.0';
export const MAX_CRITICAL_MOMENTS = 15;
export const MAX_MOMENTS_PER_ROUND = 3;
export const CRITICAL_MOMENT_KINDS = Object.freeze([
  'mistake',
  'swing',
  'utility_fail',
  'tactical_denial',
  'untraded_death',
  'clutch',
]);

export const MIN_SWING_DELTA_PCT = 18;
export const HIGH_SWING_DELTA_PCT = 28;
export const EARLY_DEATH_WINDOW_SEC = 25;

function toFinite(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function round1(val) {
  const n = toFinite(val);
  return n === null ? null : Math.round(n * 10) / 10;
}

function round2(val) {
  const n = toFinite(val);
  return n === null ? null : Math.round(n * 100) / 100;
}

function nonEmptyStr(val) {
  if (typeof val !== 'string') return null;
  const s = val.trim();
  return s.length > 0 ? s : null;
}

function sanitizeTick(val) {
  const n = toFinite(val);
  if (n === null || n < 0) return null;
  return Math.round(n);
}

function computeElapsedSec(tick, boundaries, tickRate) {
  const t = sanitizeTick(tick);
  const rate = toFinite(tickRate);
  if (t === null || rate === null || rate <= 0) return null;
  const ref =
    sanitizeTick(boundaries?.freeze_end_tick) ??
    sanitizeTick(boundaries?.live_start_tick) ??
    sanitizeTick(boundaries?.start_tick);
  if (ref === null) return null;
  const sec = (t - ref) / rate;
  return sec >= 0 ? round1(sec) : 0;
}

function clampScore(val) {
  const n = toFinite(val);
  if (n === null) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

function severityFromScore(score) {
  if (score >= 76) return 'high';
  if (score >= 52) return 'medium';
  return 'low';
}

function extractDelaySecFromTags(tags) {
  if (!Array.isArray(tags)) return null;
  for (const tag of tags) {
    const m = /^rush_delayed_(\d+)s$/i.exec(String(tag || '').trim());
    if (m) return Number(m[1]);
  }
  return null;
}

function sanitizeScalarParams(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 64);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = round2(v);
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function normalizeFamily(rawType) {
  const t = String(rawType || '').toLowerCase();
  if (t.includes('molotov') || t.includes('inc') || t.includes('fire')) return 'molotov_inc';
  if (t.includes('smoke')) return 'smokegrenade';
  if (t.includes('flash')) return 'flashbang';
  if (t.includes('he')) return 'hegrenade';
  if (t.includes('decoy')) return 'decoy';
  return 'utility';
}

function buildClutchCandidates(dr, boundaries, tickRate, roundOutcomeReason) {
  const out = [];
  const rn = dr.round_number;
  const clutches = Array.isArray(dr.tactical_summary?.clutch_events)
    ? dr.tactical_summary.clutch_events
    : [];

  for (const ce of clutches) {
    if (!ce || typeof ce !== 'object') continue;
    const sit = nonEmptyStr(ce.situation) || '1v1';
    const enemiesMatch = /^1v(\d+)$/i.exec(sit);
    const enemyCount = enemiesMatch ? Math.max(1, Number(enemiesMatch[1])) : 1;
    const outcome = ce.outcome === 'won' || ce.won ? 'won' : (ce.outcome === 'saved' ? 'saved' : 'lost');
    const tick = sanitizeTick(ce.start_tick);
    const sec = computeElapsedSec(tick, boundaries, tickRate);
    const eventId = Array.isArray(ce.event_ids) && ce.event_ids.length > 0 ? nonEmptyStr(ce.event_ids[0]) : null;

    // Prioritize won clutches, especially 1v2 / 1v3+; include lost/saved 1v2+ at lower weight.
    let score = 0;
    if (outcome === 'won') {
      score = enemyCount >= 3 ? 96 : enemyCount === 2 ? 86 : 74;
    } else if (outcome === 'saved') {
      score = enemyCount >= 3 ? 52 : 42;
    } else {
      score = enemyCount >= 3 ? 56 : 44;
    }
    if (enemyCount === 1 && outcome !== 'won') continue;

    out.push({
      round_number: rn,
      tick,
      sec,
      kind: 'clutch',
      severity: severityFromScore(score),
      callout: nonEmptyStr(ce.area_callout) || nonEmptyStr(dr.tactical_summary?.bomb_plant_callout) || null,
      player_id: nonEmptyStr(ce.player_id),
      team_id: nonEmptyStr(ce.team_id),
      side: ce.side === 'CT' || ce.side === 'T' ? ce.side : null,
      summary_key: outcome === 'won'
        ? 'criticalMoments.clutch_won'
        : outcome === 'saved'
          ? 'criticalMoments.clutch_saved'
          : 'criticalMoments.clutch_lost',
      summary_params: sanitizeScalarParams({
        situation: sit,
        outcome,
        enemy_count: enemyCount,
      }),
      confidence: 'high',
      score: clampScore(score),
      evidence_refs: {
        ...(eventId ? { event_id: eventId } : {}),
        ...(nonEmptyStr(ce.player_id) ? { actor_id: nonEmptyStr(ce.player_id) } : {}),
        situation: sit,
        outcome,
        ...(roundOutcomeReason ? { round_outcome_reason: roundOutcomeReason } : {}),
      },
    });
  }
  return out;
}

function buildSwingCandidates(dr, boundaries, tickRate, roundOutcomeReason, eventById) {
  const out = [];
  const rn = dr.round_number;
  const keyEvents = Array.isArray(dr.round_swing?.key_events) ? dr.round_swing.key_events : [];

  for (const ke of keyEvents) {
    if (!ke || typeof ke !== 'object') continue;
    const rawDelta =
      toFinite(ke.delta_actor_pct) ??
      toFinite(ke.delta_ct_pct) ??
      (toFinite(ke.prob_after_pct) !== null && toFinite(ke.prob_before_pct) !== null
        ? ke.prob_after_pct - ke.prob_before_pct
        : null);
    if (rawDelta === null) continue;
    const absDelta = Math.abs(rawDelta);
    if (absDelta < MIN_SWING_DELTA_PCT) continue;

    const eventId = nonEmptyStr(ke.event_id);
    const linkedEv = eventId ? eventById.get(eventId) : null;
    const tick = sanitizeTick(ke.tick ?? linkedEv?.tick);
    const sec = computeElapsedSec(tick, boundaries, tickRate);
    const callout = nonEmptyStr(ke.area_callout) || nonEmptyStr(linkedEv?.area_callout) || null;
    const side = ke.side === 'CT' || ke.side === 'T' ? ke.side : (linkedEv?.side === 'CT' || linkedEv?.side === 'T' ? linkedEv.side : null);
    const evType = nonEmptyStr(ke.event_type) || nonEmptyStr(linkedEv?.type) || 'event';

    const score = Math.min(95, 48 + absDelta * 1.15);
    const summaryKey = absDelta >= HIGH_SWING_DELTA_PCT
      ? 'criticalMoments.swing_major'
      : 'criticalMoments.swing_shift';

    out.push({
      round_number: rn,
      tick,
      sec,
      kind: 'swing',
      severity: absDelta >= HIGH_SWING_DELTA_PCT ? 'high' : 'medium',
      callout,
      player_id: nonEmptyStr(ke.actor_id ?? linkedEv?.actor_id),
      team_id: nonEmptyStr(ke.team_id ?? linkedEv?.team_id),
      side,
      summary_key: summaryKey,
      summary_params: sanitizeScalarParams({
        delta_pct: round1(rawDelta),
        abs_delta_pct: round1(absDelta),
        event_type: evType,
        ...(toFinite(ke.prob_before_pct) !== null ? { prob_before_pct: round1(ke.prob_before_pct) } : {}),
        ...(toFinite(ke.prob_after_pct) !== null ? { prob_after_pct: round1(ke.prob_after_pct) } : {}),
      }),
      confidence: ke.factors && typeof ke.factors === 'object' ? 'high' : 'medium',
      score: clampScore(score),
      evidence_refs: {
        ...(eventId ? { event_id: eventId } : {}),
        ...(nonEmptyStr(ke.actor_id ?? linkedEv?.actor_id) ? { actor_id: nonEmptyStr(ke.actor_id ?? linkedEv?.actor_id) } : {}),
        ...(nonEmptyStr(linkedEv?.target_ids?.[0] ?? linkedEv?.victim_id) ? { victim_id: nonEmptyStr(linkedEv?.target_ids?.[0] ?? linkedEv?.victim_id) } : {}),
        win_prob_delta_pct: round1(rawDelta),
        ...(roundOutcomeReason ? { round_outcome_reason: roundOutcomeReason } : {}),
      },
    });
  }
  return out;
}

function buildUtilityCandidates(dr, boundaries, tickRate, roundOutcomeReason) {
  const out = [];
  const rn = dr.round_number;
  const throws = Array.isArray(dr.utility_throws) ? dr.utility_throws : [];

  for (let i = 0; i < throws.length; i += 1) {
    const ut = throws[i];
    if (!ut || typeof ut !== 'object') continue;
    const tier = nonEmptyStr(ut.utility_impact_tier);
    if (tier !== 'tactical_denial' && tier !== 'wasted_failed') continue;

    const tick = sanitizeTick(ut.detonate_tick ?? ut.throw_tick ?? ut.start_tick ?? ut.tick);
    const sec = computeElapsedSec(tick, boundaries, tickRate);
    const family = normalizeFamily(ut.utility_type || ut.grenade_type || ut.type);
    const utilScore = toFinite(ut.utility_score);
    const reasonTags = Array.isArray(ut.reason_tags)
      ? ut.reason_tags.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean).slice(0, 4)
      : [];
    const delaySec = toFinite(ut.evidence?.delay_sec) ?? extractDelaySecFromTags(reasonTags);
    const confRaw = nonEmptyStr(ut.utility_confidence);
    const confidence = confRaw === 'high' || confRaw === 'medium' || confRaw === 'low' ? confRaw : 'medium';
    const throwId = nonEmptyStr(ut.throw_id) || `r${rn}_ut_${i}`;
    const callout = nonEmptyStr(ut.end_area_callout) || nonEmptyStr(ut.start_area_callout) || null;
    const side = ut.side === 'CT' || ut.side === 'T' ? ut.side : null;

    if (tier === 'tactical_denial') {
      if (
        confidence === 'low' ||
        reasonTags.includes('preventive_cover') ||
        reasonTags.includes('redundant_smoke') ||
        reasonTags.includes('nuke_door_break') ||
        reasonTags.includes('no_followup_dmg')
      ) continue;
      const hasDelay = delaySec !== null && delaySec >= 3;
      const hasReaction =
        reasonTags.includes('enemy_retreated') ||
        reasonTags.includes('enemy_halted') ||
        reasonTags.includes('enemy_rerouted');
      // Only elevate tactical denials with verified enemy reaction or measurable delay (avoid passive smokes).
      if (!hasDelay && !hasReaction) continue;
      let score = utilScore !== null ? Math.max(58, Math.min(90, utilScore)) : 62;
      if (hasDelay && delaySec >= 5) score = Math.min(90, score + 8);

      out.push({
        round_number: rn,
        tick,
        sec,
        kind: 'tactical_denial',
        severity: score >= 76 ? 'high' : 'medium',
        callout,
        player_id: nonEmptyStr(ut.player_id),
        team_id: nonEmptyStr(ut.team_id),
        side,
        summary_key: hasDelay
          ? 'criticalMoments.utility_denial_delay'
          : 'criticalMoments.utility_denial',
        summary_params: sanitizeScalarParams({
          utility_type: family,
          ...(delaySec !== null ? { delay_sec: round1(delaySec) } : {}),
          ...(utilScore !== null ? { utility_score: Math.round(utilScore) } : {}),
          ...(nonEmptyStr(ut.good_play_reason) ? { good_play_reason: nonEmptyStr(ut.good_play_reason) } : {}),
        }),
        confidence,
        score: clampScore(score),
        evidence_refs: {
          throw_id: throwId,
          ...(nonEmptyStr(ut.good_play_reason) ? { good_play_reason: nonEmptyStr(ut.good_play_reason) } : {}),
          ...(nonEmptyStr(ut.player_id) ? { actor_id: nonEmptyStr(ut.player_id) } : {}),
          ...(Array.isArray(ut.affected_player_ids) && ut.affected_player_ids.length
            ? { affected_player_ids: ut.affected_player_ids.map((id) => nonEmptyStr(id)).filter(Boolean).slice(0, 10) }
            : {}),
          ...(Array.isArray(ut.affected_team_ids) && ut.affected_team_ids.length
            ? { affected_team_ids: ut.affected_team_ids.map((id) => nonEmptyStr(id)).filter(Boolean).slice(0, 4) }
            : {}),
          utility_impact_tier: tier,
          ...(utilScore !== null ? { utility_score: round1(utilScore) } : {}),
          ...(reasonTags.length ? { reason_tags: reasonTags } : {}),
          ...(roundOutcomeReason ? { round_outcome_reason: roundOutcomeReason } : {}),
        },
      });
    } else {
      const isMidair = Boolean(ut.popped_midair || reasonTags.includes('midair_pop'));
      const isTeamFlash = reasonTags.includes('team_flash_penalty') || reasonTags.includes('team_flash') || (toFinite(ut.teammates_blinded) ?? 0) > 0;
      const isSelfFlash = reasonTags.includes('self_flash');
      const isEmpty = reasonTags.includes('empty_zone') || reasonTags.includes('missed_target');
      // Skip minor low-confidence fails to keep critical_moments crisp and high-signal.
      if (!isMidair && !isTeamFlash && !isSelfFlash && !isEmpty && confidence === 'low') continue;

      let score = 46;
      let summaryKey = 'criticalMoments.utility_fail';
      if (isTeamFlash) {
        score = 68;
        summaryKey = 'criticalMoments.utility_fail_team_flash';
      } else if (isMidair) {
        score = 64;
        summaryKey = 'criticalMoments.utility_fail_midair';
      } else if (isSelfFlash) {
        score = 54;
        summaryKey = 'criticalMoments.utility_fail_self_flash';
      } else if (isEmpty) {
        score = 50;
        summaryKey = 'criticalMoments.utility_fail_empty';
      }
      if (utilScore !== null && utilScore <= 15) score = Math.min(75, score + 6);

      out.push({
        round_number: rn,
        tick,
        sec,
        kind: 'utility_fail',
        severity: score >= 68 ? 'high' : score >= 52 ? 'medium' : 'low',
        callout,
        player_id: nonEmptyStr(ut.player_id),
        team_id: nonEmptyStr(ut.team_id),
        side,
        summary_key: summaryKey,
        summary_params: sanitizeScalarParams({
          utility_type: family,
          ...(utilScore !== null ? { utility_score: Math.round(utilScore) } : {}),
        }),
        confidence,
        score: clampScore(score),
        evidence_refs: {
          throw_id: throwId,
          ...(nonEmptyStr(ut.player_id) ? { actor_id: nonEmptyStr(ut.player_id) } : {}),
          ...(Array.isArray(ut.affected_player_ids) && ut.affected_player_ids.length
            ? { affected_player_ids: ut.affected_player_ids.map((id) => nonEmptyStr(id)).filter(Boolean).slice(0, 10) }
            : {}),
          utility_impact_tier: tier,
          ...(utilScore !== null ? { utility_score: round1(utilScore) } : {}),
          ...(reasonTags.length ? { reason_tags: reasonTags } : {}),
          ...(roundOutcomeReason ? { round_outcome_reason: roundOutcomeReason } : {}),
        },
      });
    }
  }
  return out;
}

function buildUntradedAndMistakeCandidates(dr, boundaries, tickRate, roundOutcomeReason, eventById) {
  const out = [];
  const rn = dr.round_number;
  const usedEventIds = new Set();

  // 1. Explicit round mistakes if present (e.g. from server/services/demo-insights/mistakes.js)
  const explicitMistakes = Array.isArray(dr.mistakes) ? dr.mistakes : [];
  for (const m of explicitMistakes) {
    if (!m || typeof m !== 'object') continue;
    const code = nonEmptyStr(m.code || m.type) || 'GENERIC_MISTAKE';
    const eventId = nonEmptyStr(m.event_id);
    if (eventId) usedEventIds.add(eventId);
    const linkedEv = eventId ? eventById.get(eventId) : null;
    const tick = sanitizeTick(m.tick ?? linkedEv?.tick);
    const sec = computeElapsedSec(tick, boundaries, tickRate);
    const sev = m.severity === 'high' || m.severity === 'medium' || m.severity === 'low' ? m.severity : 'medium';
    const score = sev === 'high' ? 78 : sev === 'medium' ? 60 : 45;

    out.push({
      round_number: rn,
      tick,
      sec,
      kind: 'mistake',
      severity: sev,
      callout: nonEmptyStr(m.callout || m.area_callout || linkedEv?.area_callout),
      player_id: nonEmptyStr(m.player_id || linkedEv?.target_ids?.[0] || linkedEv?.actor_id),
      team_id: nonEmptyStr(m.team_id || linkedEv?.team_id),
      side: m.side === 'CT' || m.side === 'T' ? m.side : null,
      summary_key: `criticalMoments.mistake_${code.toLowerCase()}`,
      summary_params: sanitizeScalarParams({
        code,
        ...(sec !== null ? { elapsed_sec: sec } : {}),
      }),
      confidence: m.confidence === 'high' || m.confidence === 'medium' || m.confidence === 'low' ? m.confidence : 'medium',
      score: clampScore(score),
      evidence_refs: {
        ...(eventId ? { event_id: eventId } : {}),
        mistake_code: code,
        ...(roundOutcomeReason ? { round_outcome_reason: roundOutcomeReason } : {}),
      },
    });
  }

  // 2. Early deaths (<20s) from tactical_summary.early_deaths_under_20s
  const earlyDeaths = Array.isArray(dr.tactical_summary?.early_deaths_under_20s)
    ? dr.tactical_summary.early_deaths_under_20s
    : [];
  const firstKillId = nonEmptyStr(dr.tactical_summary?.first_kill_event_id);

  for (const ed of earlyDeaths) {
    if (!ed || typeof ed !== 'object') continue;
    const eventId = nonEmptyStr(ed.event_id);
    if (eventId && usedEventIds.has(eventId)) continue;
    const linkedEv = eventId ? eventById.get(eventId) : null;
    const isTraded = Boolean(linkedEv?.is_traded || linkedEv?.data?.is_traded || ed.is_traded);
    if (isTraded) continue;

    const tick = sanitizeTick(linkedEv?.tick ?? ed.tick);
    const elapsed = toFinite(ed.elapsed_seconds) ?? computeElapsedSec(tick, boundaries, tickRate);
    if (elapsed !== null && elapsed > EARLY_DEATH_WINDOW_SEC) continue;
    const isOpening = Boolean(eventId && firstKillId && eventId === firstKillId);
    const tradeableWindow =
      typeof ed.tradeable_window === 'boolean'
        ? ed.tradeable_window
        : (typeof linkedEv?.tradeable_window === 'boolean' ? linkedEv.tradeable_window : null);

    if (eventId) usedEventIds.add(eventId);
    const score = isOpening
      ? (tradeableWindow === false ? 77 : 70)
      : (tradeableWindow === false ? 64 : 56);

    out.push({
      round_number: rn,
      tick,
      sec: elapsed !== null ? round1(elapsed) : null,
      kind: 'untraded_death',
      severity: score >= 76 ? 'high' : 'medium',
      callout: nonEmptyStr(ed.area_callout || linkedEv?.target_area_callout || linkedEv?.area_callout),
      player_id: nonEmptyStr(ed.player_id || linkedEv?.target_ids?.[0]),
      team_id: nonEmptyStr(ed.team_id),
      side: ed.side === 'CT' || ed.side === 'T' ? ed.side : null,
      summary_key: isOpening
        ? 'criticalMoments.untraded_opening'
        : 'criticalMoments.untraded_death',
      summary_params: sanitizeScalarParams({
        ...(elapsed !== null ? { elapsed_sec: round1(elapsed) } : {}),
        is_opening: isOpening,
        ...(tradeableWindow !== null ? { tradeable_window: tradeableWindow } : {}),
      }),
      confidence: tradeableWindow !== null ? 'high' : 'medium',
      score: clampScore(score),
      evidence_refs: {
        ...(eventId ? { event_id: eventId } : {}),
        ...(nonEmptyStr(linkedEv?.actor_id) ? { actor_id: nonEmptyStr(linkedEv.actor_id) } : {}),
        ...(nonEmptyStr(ed.player_id || linkedEv?.target_ids?.[0]) ? { victim_id: nonEmptyStr(ed.player_id || linkedEv?.target_ids?.[0]) } : {}),
        ...(tradeableWindow !== null ? { tradeable_window: tradeableWindow } : {}),
        ...(roundOutcomeReason ? { round_outcome_reason: roundOutcomeReason } : {}),
      },
    });
  }

  return out;
}

/**
 * Pure extractor producing a compact, deduplicated, chronologically sorted
 * array of critical moments from `deep.rounds[]` (0 AI tokens).
 *
 * @param {object} params
 * @param {Array<object>} params.rounds - deepRounds array from node_pipeline or deep.json
 * @param {number|null} [params.tickRate=64] - Demo tick rate for elapsed seconds
 * @param {number} [params.maxMoments=15] - Hard cap (clamped 1..15)
 * @param {number} [params.maxPerRound=3] - Per-round diversity cap (clamped 1..6)
 * @returns {Array<object>}
 */
export function extractCriticalMoments({
  rounds = [],
  tickRate = 64,
  maxMoments = MAX_CRITICAL_MOMENTS,
  maxPerRound = MAX_MOMENTS_PER_ROUND,
} = {}) {
  if (!Array.isArray(rounds) || rounds.length === 0) return [];
  const capTotal = Math.max(1, Math.min(MAX_CRITICAL_MOMENTS, Math.round(Number(maxMoments) || MAX_CRITICAL_MOMENTS)));
  const capPerRound = Math.max(1, Math.min(6, Math.round(Number(maxPerRound) || MAX_MOMENTS_PER_ROUND)));
  const effectiveTickRate = toFinite(tickRate) && toFinite(tickRate) > 0 ? toFinite(tickRate) : null;

  const candidates = [];

  for (const dr of rounds) {
    if (!dr || typeof dr !== 'object') continue;
    if (dr.phase === 'knife' || dr.is_knife_round) continue;
    const rn = toFinite(dr.round_number);
    if (rn === null || rn < 1) continue;
    if (dr.boundaries?.status === 'invalid') continue;

    const boundaries = dr.boundaries || null;
    const roundOutcomeReason = nonEmptyStr(dr.outcome?.round_outcome_reason);
    const events = Array.isArray(dr.events) ? dr.events : [];
    const eventById = new Map();
    for (const ev of events) {
      if (ev && typeof ev === 'object' && ev.event_id) {
        eventById.set(String(ev.event_id), ev);
      }
    }

    candidates.push(
      ...buildClutchCandidates(dr, boundaries, effectiveTickRate, roundOutcomeReason),
      ...buildSwingCandidates(dr, boundaries, effectiveTickRate, roundOutcomeReason, eventById),
      ...buildUtilityCandidates(dr, boundaries, effectiveTickRate, roundOutcomeReason),
      ...buildUntradedAndMistakeCandidates(dr, boundaries, effectiveTickRate, roundOutcomeReason, eventById)
    );
  }

  if (candidates.length === 0) return [];

  // Deduplicate exact (round, kind, refId) and near-duplicate (round, kind, player_id, <= 2s) keeping highest score.
  const deduped = [];
  const byRefKey = new Map();
  const sortedByScore = candidates.slice().sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.round_number !== b.round_number) return a.round_number - b.round_number;
    return (a.tick ?? 0) - (b.tick ?? 0);
  });

  for (const cand of sortedByScore) {
    const refId = cand.evidence_refs?.event_id || cand.evidence_refs?.throw_id || null;
    if (refId) {
      const refKey = `${cand.round_number}|${cand.kind}|${refId}`;
      if (byRefKey.has(refKey)) continue;
      byRefKey.set(refKey, true);
    }
    const isNearDup = deduped.some(
      (prev) =>
        prev.round_number === cand.round_number &&
        prev.kind === cand.kind &&
        prev.player_id &&
        prev.player_id === cand.player_id &&
        prev.tick !== null &&
        cand.tick !== null &&
        effectiveTickRate !== null &&
        Math.abs(prev.tick - cand.tick) <= effectiveTickRate * 2
    );
    if (isNearDup) continue;
    deduped.push(cand);
  }

  // Enforce per-round diversity cap and global cap using highest-score first.
  const countByRound = new Map();
  const selected = [];
  for (const cand of deduped) {
    if (selected.length >= capTotal) break;
    const rc = countByRound.get(cand.round_number) || 0;
    if (rc >= capPerRound) continue;
    countByRound.set(cand.round_number, rc + 1);
    selected.push(cand);
  }

  // Sort chronologically for replay timeline markers & deterministic IDs.
  selected.sort((a, b) => {
    if (a.round_number !== b.round_number) return a.round_number - b.round_number;
    const ta = a.tick ?? Number.MAX_SAFE_INTEGER;
    const tb = b.tick ?? Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return a.kind.localeCompare(b.kind);
  });

  return selected.map((item, idx) => ({
    id: `cm_r${item.round_number}_${item.kind}_${item.tick ?? 'na'}_${idx + 1}`,
    round_number: item.round_number,
    tick: item.tick,
    sec: item.sec,
    kind: item.kind,
    severity: item.severity,
    callout: item.callout,
    player_id: item.player_id,
    team_id: item.team_id,
    side: item.side,
    summary_key: item.summary_key,
    summary_params: item.summary_params,
    confidence: item.confidence,
    score: item.score,
    evidence_refs: item.evidence_refs,
  }));
}
