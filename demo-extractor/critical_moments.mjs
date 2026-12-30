/**
 * MatchMind CS2 v6.0 / v7.0 — Action 3.5.1 & v7.0 Action 2.2.1
 * Pure, deterministic, zero-AI-token critical moments extractor.
 *
 * Extracts a compact, strictly null-safe array of high-signal
 * critical moments from `deep.rounds[]` during demo processing so
 * replay auto-pause and Coach Master Prompt can consume them with 0 tokens.
 *
 * Kinds: 'mistake' | 'swing' | 'utility_fail' | 'tactical_denial' | 'untraded_death' | 'clutch' | 'good_play'
 * Polarity: 'mistake' | 'good_play' | 'neutral_swing'
 * Scope: 'player' | 'team'
 * Confidence: 'high' | 'medium' | 'low'
 */

export const CRITICAL_MOMENTS_VERSION = '7.0.0';
export const MAX_CRITICAL_MOMENTS = 18;
export const MAX_MOMENTS_PER_ROUND = 3;
export const MIN_MOMENT_SPACING_SEC = 3;
export const TACTICAL_DENIAL_SCORE_CAP = 78;
export const TACTICAL_DENIAL_MIN_SCORE = 70;
export const CRITICAL_MOMENT_QUOTAS = Object.freeze({
  swing: 4,
  clutch: 3,
  mistake: 5,
  mistake_min: 3,
  good_play: 3,
  failure_pool: 3,
  tactical_denial: 3,
});
export const CRITICAL_MOMENT_KINDS = Object.freeze([
  'mistake',
  'swing',
  'utility_fail',
  'tactical_denial',
  'untraded_death',
  'clutch',
  'good_play',
]);
export const CRITICAL_MOMENT_POLARITIES = Object.freeze([
  'mistake',
  'good_play',
  'neutral_swing',
]);
export const CRITICAL_MOMENT_SCOPES = Object.freeze([
  'player',
  'team',
]);
export const CRITICAL_MOMENT_CONFIDENCES = Object.freeze([
  'high',
  'medium',
  'low',
]);

export const MIN_SWING_DELTA_PCT = 15;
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

function normalizeConfidence(val, fallback = 'medium') {
  if (val === 'high' || val === 'medium' || val === 'low') return val;
  return fallback;
}

function normalizeScope(val, fallback = 'player') {
  if (val === 'team' || val === 'player') return val;
  return fallback;
}

function normalizeLevel(val) {
  if (val === 'upper' || val === 'lower') return val;
  return null;
}

function normalizePolarity(val, kind, extra = null) {
  if (val === 'mistake' || val === 'good_play' || val === 'neutral_swing') return val;
  if (kind === 'mistake' || kind === 'utility_fail' || kind === 'untraded_death') return 'mistake';
  if (kind === 'good_play' || kind === 'tactical_denial') return 'good_play';
  if (kind === 'clutch') {
    return extra?.outcome === 'won' ? 'good_play' : 'neutral_swing';
  }
  return 'neutral_swing';
}

function indexByRound(input) {
  const map = new Map();
  if (!input) return map;
  if (input instanceof Map) {
    for (const [k, v] of input.entries()) {
      const rn = toFinite(k);
      if (rn === null || !Array.isArray(v)) continue;
      const list = map.get(rn) || [];
      list.push(...v);
      map.set(rn, list);
    }
    return map;
  }
  if (Array.isArray(input)) {
    for (const item of input) {
      if (!item || typeof item !== 'object') continue;
      const rn = toFinite(item.round_number ?? item.roundNumber);
      if (rn === null || rn < 1) continue;
      const list = map.get(rn) || [];
      list.push(item);
      map.set(rn, list);
    }
    return map;
  }
  if (typeof input === 'object') {
    for (const [k, v] of Object.entries(input)) {
      const rn = toFinite(k);
      if (rn === null || !Array.isArray(v)) continue;
      const list = map.get(rn) || [];
      list.push(...v);
      map.set(rn, list);
    }
  }
  return map;
}

function normalizeSideToken(val) {
  if (val === 'CT' || val === 'ct' || val === 3 || val === '3') return 'CT';
  if (val === 'T' || val === 't' || val === 2 || val === '2') return 'T';
  return null;
}

function wasThrowerTeamWipedWithinSec(dr, ut, refTick, tickRate, windowSec = 3) {
  const snapAlive = toFinite(ut?.throw_snapshot?.thrower_alive_teammates);
  if (snapAlive === 0) return true;
  if (snapAlive === null || refTick === null || tickRate === null || tickRate <= 0) return false;
  const throwerTeam = nonEmptyStr(ut?.team_id);
  const throwerSide = normalizeSideToken(ut?.side);
  if (!throwerTeam && !throwerSide) return false;
  const events = Array.isArray(dr?.events) ? dr.events : [];
  const maxTick = refTick + Math.round(tickRate * windowSec);
  const deadVictims = new Set();
  for (const ev of events) {
    if (!ev || ev.type !== 'kill') continue;
    const evTick = sanitizeTick(ev.tick);
    if (evTick === null || evTick < refTick || evTick > maxTick) continue;
    const victimSide = normalizeSideToken(ev.data?.victim_side ?? ev.victim_side ?? ev.target_side);
    const victimTeam = nonEmptyStr(ev.data?.victim_team_id ?? ev.target_team_id);
    const sameTeam =
      (throwerTeam && victimTeam && victimTeam === throwerTeam) ||
      (throwerSide && victimSide && victimSide === throwerSide);
    if (!sameTeam) continue;
    const vid = nonEmptyStr(ev.target_ids?.[0] ?? ev.victim_id ?? ev.data?.victim_id ?? ev.event_id);
    if (vid) deadVictims.add(vid);
  }
  return deadVictims.size >= snapAlive;
}

function violatesRoundSpacing(list, cand, effectiveTickRate, minSpacingSec = MIN_MOMENT_SPACING_SEC) {
  if (!Array.isArray(list) || list.length === 0) return false;
  for (const prev of list) {
    if (prev.round_number !== cand.round_number) continue;
    if (prev.tick !== null && cand.tick !== null && effectiveTickRate !== null && effectiveTickRate > 0) {
      if (Math.abs(prev.tick - cand.tick) < effectiveTickRate * minSpacingSec) return true;
    } else if (prev.sec !== null && cand.sec !== null) {
      if (Math.abs(prev.sec - cand.sec) < minSpacingSec) return true;
    }
  }
  return false;
}

function selectCriticalMomentsWithQuotas(deduped, { capTotal, capPerRound, effectiveTickRate }) {
  const selected = [];
  const selectedSet = new Set();
  const countByRound = new Map();
  let tacticalDenialCount = 0;

  const canPlace = (cand, { enforceAllSpacing = false, enforceSameKindSpacing = true } = {}) => {
    if (selectedSet.has(cand)) return false;
    if (selected.length >= capTotal) return false;
    const rc = countByRound.get(cand.round_number) || 0;
    if (rc >= capPerRound) return false;
    if (cand.kind === 'tactical_denial' && tacticalDenialCount >= CRITICAL_MOMENT_QUOTAS.tactical_denial) {
      return false;
    }
    if (enforceAllSpacing && violatesRoundSpacing(selected, cand, effectiveTickRate, MIN_MOMENT_SPACING_SEC)) {
      return false;
    }
    if (!enforceAllSpacing && enforceSameKindSpacing) {
      const sameGroup = selected.filter((prev) => prev.kind === cand.kind);
      if (violatesRoundSpacing(sameGroup, cand, effectiveTickRate, MIN_MOMENT_SPACING_SEC)) return false;
    }
    return true;
  };

  const commit = (cand) => {
    selectedSet.add(cand);
    selected.push(cand);
    countByRound.set(cand.round_number, (countByRound.get(cand.round_number) || 0) + 1);
    if (cand.kind === 'tactical_denial') tacticalDenialCount += 1;
  };

  const pickQuota = (pool, limit, sortFn) => {
    let picked = 0;
    const ordered = sortFn ? pool.slice().sort(sortFn) : pool;
    for (const cand of ordered) {
      if (picked >= limit || selected.length >= capTotal) break;
      if (!canPlace(cand, { enforceAllSpacing: false, enforceSameKindSpacing: true })) continue;
      commit(cand);
      picked += 1;
    }
    return picked;
  };

  const byScoreDesc = (a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.round_number !== b.round_number) return a.round_number - b.round_number;
    return (a.tick ?? 0) - (b.tick ?? 0);
  };

  // Stage 1: Deterministic Category-Quota Selection (in spec priority order).
  // 1. swing (up to 4, highest |win_prob_delta_pct| >= 15%)
  pickQuota(
    deduped.filter((c) => c.kind === 'swing' && Math.abs(toFinite(c.evidence_refs?.win_prob_delta_pct) ?? 0) >= MIN_SWING_DELTA_PCT),
    CRITICAL_MOMENT_QUOTAS.swing,
    (a, b) => {
      const da = Math.abs(toFinite(a.evidence_refs?.win_prob_delta_pct) ?? 0);
      const db = Math.abs(toFinite(b.evidence_refs?.win_prob_delta_pct) ?? 0);
      if (db !== da) return db - da;
      return byScoreDesc(a, b);
    }
  );

  // 2. clutch (up to 3, won clutches prioritized, plus close lost 1v1/1v2)
  pickQuota(
    deduped.filter((c) => c.kind === 'clutch'),
    CRITICAL_MOMENT_QUOTAS.clutch,
    (a, b) => {
      const wa = a.evidence_refs?.outcome === 'won' ? 1 : 0;
      const wb = b.evidence_refs?.outcome === 'won' ? 1 : 0;
      if (wb !== wa) return wb - wa;
      return byScoreDesc(a, b);
    }
  );

  // 3. mistake (up to 5, confidence === 'high')
  pickQuota(
    deduped.filter((c) => c.kind === 'mistake' && c.confidence === 'high'),
    CRITICAL_MOMENT_QUOTAS.mistake,
    byScoreDesc
  );

  // 4. good_play (up to 3, high confidence prioritized)
  pickQuota(
    deduped.filter((c) => c.kind === 'good_play'),
    CRITICAL_MOMENT_QUOTAS.good_play,
    (a, b) => {
      const ha = a.confidence === 'high' ? 1 : 0;
      const hb = b.confidence === 'high' ? 1 : 0;
      if (hb !== ha) return hb - ha;
      return byScoreDesc(a, b);
    }
  );

  // 5. untraded_death / utility_fail combined pool (up to 3, high-signal score >= 50)
  pickQuota(
    deduped.filter((c) => (c.kind === 'untraded_death' || c.kind === 'utility_fail') && c.score >= 50),
    CRITICAL_MOMENT_QUOTAS.failure_pool,
    byScoreDesc
  );

  // 6. tactical_denial (hard-capped 2-3 max match-wide, high confidence & utility_score >= 70)
  pickQuota(
    deduped.filter((c) => c.kind === 'tactical_denial' && c.confidence === 'high' && (toFinite(c.evidence_refs?.utility_score) ?? 0) >= TACTICAL_DENIAL_MIN_SCORE),
    CRITICAL_MOMENT_QUOTAS.tactical_denial,
    byScoreDesc
  );

  // Stage 2: Backfill remaining slots up to capTotal with round diversity & >= 3s per-round spacing.
  const remaining = deduped.filter((c) => !selectedSet.has(c));
  while (selected.length < capTotal && remaining.length > 0) {
    remaining.sort((a, b) => {
      const ca = countByRound.get(a.round_number) || 0;
      const cb = countByRound.get(b.round_number) || 0;
      if (ca !== cb) return ca - cb;
      return byScoreDesc(a, b);
    });
    let placedAny = false;
    for (let i = 0; i < remaining.length; i += 1) {
      const cand = remaining[i];
      if (!canPlace(cand, { enforceAllSpacing: true })) continue;
      commit(cand);
      remaining.splice(i, 1);
      placedAny = true;
      break;
    }
    if (!placedAny) break;
  }

  return selected;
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

    // Prioritize won clutches, especially 1v2 / 1v3+; also retain close lost 1v1 / 1v2 clutches.
    let score = 0;
    if (outcome === 'won') {
      score = enemyCount >= 3 ? 96 : enemyCount === 2 ? 86 : 74;
    } else if (outcome === 'saved') {
      score = enemyCount >= 3 ? 52 : 42;
    } else {
      score = enemyCount === 2 ? 58 : enemyCount === 1 ? 54 : 56;
    }
    if (enemyCount === 1 && outcome === 'saved') continue;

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
      level: normalizeLevel(ce.level ?? ce.radar_position?.level),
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
      confidence: normalizeConfidence(ce.confidence, 'high'),
      polarity: normalizePolarity(ce.polarity, 'clutch', { outcome }),
      scope: normalizeScope(ce.scope, 'player'),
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
      level: normalizeLevel(ke.level ?? ke.radar_position?.level ?? linkedEv?.radar_position?.level ?? linkedEv?.level),
      summary_key: summaryKey,
      summary_params: sanitizeScalarParams({
        delta_pct: round1(rawDelta),
        abs_delta_pct: round1(absDelta),
        event_type: evType,
        ...(toFinite(ke.prob_before_pct) !== null ? { prob_before_pct: round1(ke.prob_before_pct) } : {}),
        ...(toFinite(ke.prob_after_pct) !== null ? { prob_after_pct: round1(ke.prob_after_pct) } : {}),
      }),
      confidence: normalizeConfidence(ke.confidence, ke.factors && typeof ke.factors === 'object' ? 'high' : 'medium'),
      polarity: normalizePolarity(ke.polarity, 'swing'),
      scope: normalizeScope(ke.scope, nonEmptyStr(ke.actor_id ?? linkedEv?.actor_id) ? 'player' : 'team'),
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
    if (tier !== 'tactical_denial' && tier !== 'wasted_failed' && tier !== 'direct_impact') continue;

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
    const level = normalizeLevel(ut.level ?? ut.end_radar_position?.level ?? ut.start_radar_position?.level ?? ut.radar_position?.level);

    if (tier === 'tactical_denial') {
      if (
        confidence !== 'high' ||
        utilScore === null ||
        utilScore < TACTICAL_DENIAL_MIN_SCORE ||
        ut.throw_snapshot?.is_post_wipe_noise === true ||
        reasonTags.includes('preventive_cover') ||
        reasonTags.includes('redundant_smoke') ||
        reasonTags.includes('nuke_door_break') ||
        reasonTags.includes('no_followup_dmg') ||
        reasonTags.includes('post_wipe_noise') ||
        reasonTags.includes('smoke_pushed_uncontested') ||
        wasThrowerTeamWipedWithinSec(dr, ut, tick, tickRate, 3)
      ) continue;
      const hasDelay = delaySec !== null && delaySec >= 3;
      const hasReaction =
        reasonTags.includes('enemy_retreated') ||
        reasonTags.includes('enemy_halted') ||
        reasonTags.includes('enemy_rerouted');
      // Only elevate tactical denials with verified enemy reaction or measurable delay (avoid passive smokes).
      if (!hasDelay && !hasReaction) continue;
      let score = Math.max(TACTICAL_DENIAL_MIN_SCORE, Math.min(TACTICAL_DENIAL_SCORE_CAP, utilScore));
      if (hasDelay && delaySec >= 5) score = Math.min(TACTICAL_DENIAL_SCORE_CAP, score + 4);

      out.push({
        round_number: rn,
        tick,
        sec,
        kind: 'tactical_denial',
        severity: score >= 75 ? 'high' : 'medium',
        callout,
        player_id: nonEmptyStr(ut.player_id),
        team_id: nonEmptyStr(ut.team_id),
        side,
        level,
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
        polarity: 'good_play',
        scope: normalizeScope(
          ut.scope,
          reasonTags.includes('coordinated_he_exec') || reasonTags.includes('yard_wall_chain') ? 'team' : 'player'
        ),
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
    } else if (tier === 'direct_impact') {
      const goodPlayReason = nonEmptyStr(ut.good_play_reason);
      if (!goodPlayReason || confidence === 'low' || utilScore === null || utilScore < 75) continue;
      if (ut.throw_snapshot?.is_post_wipe_noise === true) continue;
      const score = Math.max(75, Math.min(95, utilScore));
      const isTeamScope =
        ut.scope === 'team' ||
        reasonTags.includes('coordinated_he_exec') ||
        reasonTags.includes('yard_wall_chain');

      out.push({
        round_number: rn,
        tick,
        sec,
        kind: 'good_play',
        severity: score >= 82 ? 'high' : 'medium',
        callout,
        player_id: nonEmptyStr(ut.player_id),
        team_id: nonEmptyStr(ut.team_id),
        side,
        level,
        summary_key: 'criticalMoments.good_play_utility',
        summary_params: sanitizeScalarParams({
          utility_type: family,
          good_play_reason: goodPlayReason,
          utility_score: Math.round(utilScore),
        }),
        confidence,
        polarity: 'good_play',
        scope: isTeamScope ? 'team' : 'player',
        score: clampScore(score),
        evidence_refs: {
          throw_id: throwId,
          good_play_reason: goodPlayReason,
          good_play_code: 'HIGH_IMPACT_UTILITY_PLAY',
          ...(nonEmptyStr(ut.player_id) ? { actor_id: nonEmptyStr(ut.player_id) } : {}),
          ...(Array.isArray(ut.affected_player_ids) && ut.affected_player_ids.length
            ? { affected_player_ids: ut.affected_player_ids.map((id) => nonEmptyStr(id)).filter(Boolean).slice(0, 10) }
            : {}),
          ...(Array.isArray(ut.affected_team_ids) && ut.affected_team_ids.length
            ? { affected_team_ids: ut.affected_team_ids.map((id) => nonEmptyStr(id)).filter(Boolean).slice(0, 4) }
            : {}),
          utility_impact_tier: tier,
          utility_score: round1(utilScore),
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
        level,
        summary_key: summaryKey,
        summary_params: sanitizeScalarParams({
          utility_type: family,
          ...(utilScore !== null ? { utility_score: Math.round(utilScore) } : {}),
        }),
        confidence,
        polarity: 'mistake',
        scope: normalizeScope(ut.scope, 'player'),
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

function buildUntradedAndMistakeCandidates(dr, boundaries, tickRate, roundOutcomeReason, eventById, injectedMistakes = []) {
  const out = [];
  const rn = dr.round_number;
  const usedEventIds = new Set();

  // 1. Explicit round mistakes if present (from round.mistakes, round.round_mistakes, or injected verdicts)
  const explicitMistakes = [
    ...(Array.isArray(dr.mistakes) ? dr.mistakes : []),
    ...(Array.isArray(dr.round_mistakes) ? dr.round_mistakes : []),
    ...(Array.isArray(injectedMistakes) ? injectedMistakes : []),
  ];
  for (const m of explicitMistakes) {
    if (!m || typeof m !== 'object') continue;
    const code = nonEmptyStr(m.code || m.type) || 'GENERIC_MISTAKE';
    const eventId = nonEmptyStr(m.event_id) || (Array.isArray(m.event_ids) && m.event_ids.length > 0 ? nonEmptyStr(m.event_ids[0]) : null);
    const verdictId = nonEmptyStr(m.id || m.verdict_id || m.mistake_id);
    if (eventId) usedEventIds.add(eventId);
    const linkedEv = eventId ? eventById.get(eventId) : null;
    const tick = sanitizeTick(m.tick ?? linkedEv?.tick);
    const sec = toFinite(m.round_elapsed_sec) !== null ? round1(m.round_elapsed_sec) : computeElapsedSec(tick, boundaries, tickRate);
    const sev = m.severity === 'high' || m.severity === 'medium' || m.severity === 'low' ? m.severity : 'medium';
    const impactScore = toFinite(m.impact_score);
    const score = impactScore !== null ? clampScore(impactScore) : (sev === 'high' ? 78 : sev === 'medium' ? 60 : 45);
    const scope = normalizeScope(m.scope, nonEmptyStr(m.player_id || linkedEv?.target_ids?.[0] || linkedEv?.actor_id) ? 'player' : 'team');
    const confidence = normalizeConfidence(m.confidence, 'medium');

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
      level: normalizeLevel(m.level ?? m.evidence?.level ?? m.radar_position?.level ?? linkedEv?.radar_position?.level ?? linkedEv?.level),
      summary_key: `criticalMoments.mistake_${code.toLowerCase()}`,
      summary_params: sanitizeScalarParams({
        code,
        ...(sec !== null ? { elapsed_sec: sec } : {}),
      }),
      confidence,
      polarity: 'mistake',
      scope,
      score: clampScore(score),
      evidence_refs: {
        ...(eventId ? { event_id: eventId } : {}),
        ...(verdictId ? { verdict_id: verdictId } : {}),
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
      level: normalizeLevel(ed.level ?? ed.radar_position?.level ?? linkedEv?.target_radar_position?.level ?? linkedEv?.radar_position?.level),
      summary_key: isOpening
        ? 'criticalMoments.untraded_opening'
        : 'criticalMoments.untraded_death',
      summary_params: sanitizeScalarParams({
        ...(elapsed !== null ? { elapsed_sec: round1(elapsed) } : {}),
        is_opening: isOpening,
        ...(tradeableWindow !== null ? { tradeable_window: tradeableWindow } : {}),
      }),
      confidence: normalizeConfidence(ed.confidence, tradeableWindow !== null ? 'high' : 'medium'),
      polarity: 'mistake',
      scope: normalizeScope(ed.scope, 'player'),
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

function buildGoodPlayCandidates(dr, boundaries, tickRate, roundOutcomeReason, eventById, injectedGoodPlays = []) {
  const out = [];
  const rn = dr.round_number;
  const explicitGoodPlays = [
    ...(Array.isArray(dr.good_plays) ? dr.good_plays : []),
    ...(Array.isArray(dr.round_good_plays) ? dr.round_good_plays : []),
    ...(Array.isArray(injectedGoodPlays) ? injectedGoodPlays : []),
  ];

  for (const gp of explicitGoodPlays) {
    if (!gp || typeof gp !== 'object') continue;
    const code = nonEmptyStr(gp.code || gp.type) || 'GENERIC_GOOD_PLAY';
    const eventId = nonEmptyStr(gp.event_id) || (Array.isArray(gp.event_ids) && gp.event_ids.length > 0 ? nonEmptyStr(gp.event_ids[0]) : null);
    const throwId = nonEmptyStr(gp.throw_id || gp.evidence?.throw_id);
    const verdictId = nonEmptyStr(gp.id || gp.verdict_id);
    const linkedEv = eventId ? eventById.get(eventId) : null;
    const tick = sanitizeTick(gp.tick ?? linkedEv?.tick);
    const sec = toFinite(gp.round_elapsed_sec) !== null ? round1(gp.round_elapsed_sec) : computeElapsedSec(tick, boundaries, tickRate);
    const sev = gp.severity === 'high' || gp.severity === 'medium' || gp.severity === 'low' ? gp.severity : 'medium';
    const impactScore = toFinite(gp.impact_score);
    const score = impactScore !== null ? clampScore(impactScore) : (sev === 'high' ? 82 : sev === 'medium' ? 68 : 52);
    const goodPlayReason = nonEmptyStr(gp.good_play_reason || gp.evidence?.good_play_reason);
    const scope = normalizeScope(gp.scope, nonEmptyStr(gp.player_id || linkedEv?.actor_id) ? 'player' : 'team');
    const confidence = normalizeConfidence(gp.confidence, 'high');

    out.push({
      round_number: rn,
      tick,
      sec,
      kind: 'good_play',
      severity: sev,
      callout: nonEmptyStr(gp.callout || gp.area_callout || linkedEv?.area_callout),
      player_id: nonEmptyStr(gp.player_id || linkedEv?.actor_id),
      team_id: nonEmptyStr(gp.team_id || linkedEv?.team_id),
      side: gp.side === 'CT' || gp.side === 'T' ? gp.side : (linkedEv?.side === 'CT' || linkedEv?.side === 'T' ? linkedEv.side : null),
      level: normalizeLevel(gp.level ?? gp.evidence?.level ?? gp.radar_position?.level ?? linkedEv?.radar_position?.level ?? linkedEv?.level),
      summary_key: `criticalMoments.good_play_${code.toLowerCase()}`,
      summary_params: sanitizeScalarParams({
        code,
        ...(sec !== null ? { elapsed_sec: sec } : {}),
        ...(goodPlayReason ? { good_play_reason: goodPlayReason } : {}),
      }),
      confidence,
      polarity: 'good_play',
      scope,
      score: clampScore(score),
      evidence_refs: {
        ...(eventId ? { event_id: eventId } : {}),
        ...(throwId ? { throw_id: throwId } : {}),
        ...(verdictId ? { verdict_id: verdictId } : {}),
        good_play_code: code,
        ...(goodPlayReason ? { good_play_reason: goodPlayReason } : {}),
        ...(nonEmptyStr(gp.player_id || linkedEv?.actor_id) ? { actor_id: nonEmptyStr(gp.player_id || linkedEv?.actor_id) } : {}),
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
 * @param {Array<object>|Map|object|null} [params.roundMistakes=null] - Optional precomputed mistake verdicts
 * @param {Array<object>|Map|object|null} [params.roundGoodPlays=null] - Optional precomputed good_play verdicts
 * @param {Array<object>|null} [params.verdicts=null] - Optional unified verdict records split by polarity
 * @returns {Array<object>}
 */
export function extractCriticalMoments({
  rounds = [],
  tickRate = 64,
  maxMoments = MAX_CRITICAL_MOMENTS,
  maxPerRound = MAX_MOMENTS_PER_ROUND,
  roundMistakes = null,
  roundGoodPlays = null,
  verdicts = null,
} = {}) {
  if (!Array.isArray(rounds) || rounds.length === 0) return [];
  const capTotal = Math.max(1, Math.min(MAX_CRITICAL_MOMENTS, Math.round(Number(maxMoments) || MAX_CRITICAL_MOMENTS)));
  const capPerRound = Math.max(1, Math.min(6, Math.round(Number(maxPerRound) || MAX_MOMENTS_PER_ROUND)));
  const effectiveTickRate = toFinite(tickRate) && toFinite(tickRate) > 0 ? toFinite(tickRate) : null;

  const mistakesByRound = indexByRound(roundMistakes);
  const goodPlaysByRound = indexByRound(roundGoodPlays);
  if (Array.isArray(verdicts)) {
    for (const v of verdicts) {
      if (!v || typeof v !== 'object') continue;
      const rn = toFinite(v.round_number ?? v.roundNumber);
      if (rn === null || rn < 1) continue;
      if (v.polarity === 'good_play') {
        const list = goodPlaysByRound.get(rn) || [];
        list.push(v);
        goodPlaysByRound.set(rn, list);
      } else if (v.polarity === 'mistake') {
        const list = mistakesByRound.get(rn) || [];
        list.push(v);
        mistakesByRound.set(rn, list);
      }
    }
  }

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

    const roundVerdicts = Array.isArray(dr.verdicts) ? dr.verdicts : [];
    const localMistakes = [
      ...(mistakesByRound.get(rn) || []),
      ...roundVerdicts.filter((v) => v && typeof v === 'object' && v.polarity === 'mistake'),
    ];
    const localGoodPlays = [
      ...(goodPlaysByRound.get(rn) || []),
      ...roundVerdicts.filter((v) => v && typeof v === 'object' && v.polarity === 'good_play'),
    ];

    candidates.push(
      ...buildClutchCandidates(dr, boundaries, effectiveTickRate, roundOutcomeReason),
      ...buildSwingCandidates(dr, boundaries, effectiveTickRate, roundOutcomeReason, eventById),
      ...buildUtilityCandidates(dr, boundaries, effectiveTickRate, roundOutcomeReason),
      ...buildUntradedAndMistakeCandidates(dr, boundaries, effectiveTickRate, roundOutcomeReason, eventById, localMistakes),
      ...buildGoodPlayCandidates(dr, boundaries, effectiveTickRate, roundOutcomeReason, eventById, localGoodPlays)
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
    const refId = cand.evidence_refs?.event_id || cand.evidence_refs?.throw_id || cand.evidence_refs?.verdict_id || null;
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

  // Two-stage deterministic Category-Quota Selection with round diversity & 3s spacing (v7.0 Action 2.2.2).
  const selected = selectCriticalMomentsWithQuotas(deduped, {
    capTotal,
    capPerRound,
    effectiveTickRate,
  });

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
    ...(normalizeLevel(item.level) ? { level: normalizeLevel(item.level) } : {}),
    summary_key: item.summary_key,
    summary_params: item.summary_params,
    confidence: normalizeConfidence(item.confidence, 'medium'),
    polarity: normalizePolarity(item.polarity, item.kind, item.evidence_refs),
    scope: normalizeScope(item.scope, 'player'),
    score: item.score,
    evidence_refs: item.evidence_refs,
  }));
}
