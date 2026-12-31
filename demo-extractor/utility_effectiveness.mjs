/**
 * MatchMind CS2 — v6.0 Phase 3 Utility Effectiveness Engine (Model C — Hybrid)
 * Action 3.3.1
 *
 * Evaluates all 5 CS2 grenade types deterministically with ZERO AI tokens:
 *   - smokegrenade
 *   - molotov_inc
 *   - flashbang
 *   - hegrenade
 *   - decoy
 *
 * Output contract per throw:
 *   {
 *     utility_type,
 *     utility_impact_tier: 'direct_impact' | 'tactical_denial' | 'neutral_insufficient' | 'wasted_failed',
 *     utility_score: number (0..100) | null,   // ALWAYS null when tier === 'neutral_insufficient'
 *     utility_confidence: 'high' | 'medium' | 'low' | 'none',
 *     reason_tags: string[],
 *     legacy_failed: boolean | null,
 *     evidence: {
 *       choke_id, sightline_ids, window_sec, enemy_nearby_count, delay_sec,
 *       enemy_halted, enemy_retreated, enemy_rerouted, pushed_through_smoke,
 *       damage_dealt, enemy_blind_duration_sec, team_blind_duration_sec,
 *       self_blind_duration_sec, smoke_break, popped_midair
 *     }
 *   }
 */

import { normalizeMapName } from './map_callouts.mjs';
import {
  DEFAULT_BEHAVIOR_WINDOW_SEC,
  analyzeUtilityBehaviorWindow,
  buildPlayerTrackIndex,
  normalizeUtilityFamily,
} from './tactical_behavior.mjs';
import {
  findNearestBombsiteEntrance,
  findNearestChokePoint,
  isSmokeBlockingSightline,
  loadMapTactics,
  toRadarPointWithLevel,
} from './tactical_geometry.mjs';

export const UTILITY_MODEL_VERSION = 'model_c_2.0.0';
export const TACTICAL_DENIAL_SCORE_CAP = 78;

export const UTILITY_IMPACT_TIERS = Object.freeze([
  'direct_impact',
  'tactical_denial',
  'neutral_insufficient',
  'wasted_failed',
]);

export const UTILITY_CONFIDENCE_LEVELS = Object.freeze(['high', 'medium', 'low', 'none']);

function finiteOrNull(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function clampScore(value) {
  const n = finiteOrNull(value);
  if (n === null) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function pushUnique(arr, tag) {
  if (tag && !arr.includes(tag)) arr.push(tag);
}

function formatDelayTag(delaySec) {
  const d = finiteOrNull(delaySec);
  if (d === null || d <= 0) return null;
  return `rush_delayed_${Math.max(1, Math.round(d))}s`;
}

function buildEvidenceSnapshot({
  behavior = null,
  chokeId = null,
  sightlineIds = [],
  damageDealt = null,
  enemyBlindSec = null,
  teamBlindSec = null,
  selfBlindSec = null,
  smokeBreak = null,
  poppedMidair = null,
} = {}) {
  return {
    choke_id: behavior?.choke_id ?? chokeId ?? null,
    sightline_ids: Array.isArray(behavior?.blocked_sightline_ids) && behavior.blocked_sightline_ids.length > 0
      ? [...behavior.blocked_sightline_ids]
      : [...(sightlineIds || [])],
    window_sec: behavior?.window_sec ?? null,
    enemy_nearby_count: behavior?.enemy_nearby_count ?? null,
    delay_sec: behavior?.push_delayed_sec ?? null,
    enemy_halted: behavior?.enemy_halted ?? null,
    enemy_retreated: behavior?.enemy_retreated ?? null,
    enemy_rerouted: behavior?.enemy_rerouted ?? null,
    pushed_through_smoke: behavior?.pushed_through_smoke ?? null,
    damage_dealt: damageDealt,
    enemy_blind_duration_sec: enemyBlindSec,
    team_blind_duration_sec: teamBlindSec,
    self_blind_duration_sec: selfBlindSec,
    smoke_break: smokeBreak,
    popped_midair: poppedMidair,
  };
}

function makeResult({
  utilityType,
  tier,
  score,
  confidence,
  reasonTags,
  goodPlayReason = null,
  legacyFailed,
  evidence,
}) {
  const finalTier = UTILITY_IMPACT_TIERS.includes(tier) ? tier : 'neutral_insufficient';
  const rawScore = finalTier === 'neutral_insufficient' ? null : clampScore(score);
  const finalScore = (finalTier === 'tactical_denial' && rawScore !== null)
    ? Math.min(TACTICAL_DENIAL_SCORE_CAP, rawScore)
    : rawScore;
  const finalConfidence = UTILITY_CONFIDENCE_LEVELS.includes(confidence) ? confidence : 'none';
  const finalGoodPlay = (finalScore !== null && finalScore >= 75 && (finalTier === 'direct_impact' || finalTier === 'tactical_denial') && finalConfidence !== 'low' && finalConfidence !== 'none')
    ? (goodPlayReason ?? null)
    : null;
  return {
    model_version: UTILITY_MODEL_VERSION,
    utility_type: utilityType,
    utility_impact_tier: finalTier,
    utility_score: finalScore,
    utility_confidence: finalConfidence,
    reason_tags: reasonTags,
    good_play_reason: finalGoodPlay,
    legacy_failed: legacyFailed ?? null,
    evidence,
  };
}

function evaluateMolotov(throwObj, behavior, spatial, legacyFailed) {
  const dmg = finiteOrNull(throwObj?.damage_dealt);
  const kills = finiteOrNull(throwObj?.kills ?? throwObj?.kill_count) ?? 0;
  const poppedMidair = throwObj?.popped_midair === true;
  const tags = [];
  const evidence = buildEvidenceSnapshot({
    behavior,
    chokeId: spatial.choke?.id ?? null,
    sightlineIds: [],
    damageDealt: dmg,
    poppedMidair: throwObj?.popped_midair ?? null,
  });

  if (poppedMidair) {
    pushUnique(tags, 'midair_pop');
    return makeResult({
      utilityType: 'molotov_inc',
      tier: 'wasted_failed',
      score: 8,
      confidence: 'high',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  const hasPos = behavior?.has_positional_evidence === true;
  const nearby = behavior?.enemy_nearby_count ?? 0;
  const halted = behavior?.enemy_halted === true;
  const retreated = behavior?.enemy_retreated === true;
  const rerouted = behavior?.enemy_rerouted === true;
  const delaySec = finiteOrNull(behavior?.push_delayed_sec) ?? 0;
  const isPostWipeNoise = behavior?.is_post_wipe_noise === true
    || throwObj?.throw_snapshot?.is_post_wipe_noise === true
    || throwObj?.is_post_wipe_noise === true;
  const nearestEnemyM = finiteOrNull(throwObj?.throw_snapshot?.nearest_enemy_at_detonate_m);
  const emptyFarFromAll = nearestEnemyM !== null && nearestEnemyM > 30.48; // > 1200u

  if (kills >= 1 || (dmg !== null && dmg >= 25)) {
    if (kills >= 1) pushUnique(tags, 'burn_kill');
    if (dmg !== null && dmg >= 25) pushUnique(tags, 'direct_burn_dmg');
    if (spatial.choke) pushUnique(tags, 'choke_denied');
    if (halted) pushUnique(tags, 'enemy_halted');
    if (retreated) pushUnique(tags, 'enemy_retreated');
    const delayTag = formatDelayTag(delaySec);
    if (delayTag) pushUnique(tags, delayTag);

    const score = 70 + Math.min(20, (dmg ?? 0) * 0.35) + (kills >= 1 ? 10 : 0) + (halted || retreated ? 6 : 0);
    const goodPlayReason = score >= 75
      ? (kills >= 1 ? 'molotov_elimination' : (dmg !== null && dmg >= 40 ? 'molotov_heavy_burn' : null))
      : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'molotov_inc',
      tier: 'direct_impact',
      score,
      confidence: hasPos ? 'high' : 'medium',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  if (!isPostWipeNoise && (halted || retreated || rerouted || delaySec >= 2.0)) {
    if (spatial.choke) pushUnique(tags, 'choke_denied');
    if (halted) pushUnique(tags, 'enemy_halted');
    if (retreated) pushUnique(tags, 'enemy_retreated');
    if (rerouted) pushUnique(tags, 'enemy_rerouted');
    const delayTag = formatDelayTag(delaySec);
    if (delayTag) pushUnique(tags, delayTag);
    if (dmg === 0 || dmg === null) pushUnique(tags, 'zero_direct_dmg');

    const bonusNearby = Math.min(6, Math.max(0, nearby - 1) * 3);
    const bonusDelay = Math.min(12, delaySec * 1.8);
    const score = 60 + bonusDelay + bonusNearby + (dmg !== null && dmg > 0 ? 4 : 0);
    const cappedScore = Math.min(76, clampScore(score));
    const goodPlayReason = (cappedScore >= 75 && (halted || retreated) && (delaySec >= 4.0 || nearby >= 2))
      ? 'anti_rush_choke_halt'
      : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'molotov_inc',
      tier: 'tactical_denial',
      score: cappedScore,
      confidence: behavior?.confidence === 'high' ? 'high' : 'medium',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  if (dmg !== null && dmg >= 10) {
    pushUnique(tags, 'burn_chip_dmg');
    if (spatial.choke) pushUnique(tags, 'choke_pressure');
    return makeResult({
      utilityType: 'molotov_inc',
      tier: 'tactical_denial',
      score: 48 + Math.min(14, (dmg - 10) * 0.9),
      confidence: hasPos ? 'medium' : 'low',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (isPostWipeNoise) {
    pushUnique(tags, 'post_wipe_noise');
    if (behavior?.entered_fire === true) pushUnique(tags, 'enemy_pushed_fire');
    return makeResult({
      utilityType: 'molotov_inc',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'low',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (hasPos && nearby > 0) {
    if (behavior?.entered_fire === true && (dmg === 0 || dmg === null) && !spatial.choke && !spatial.entrance) {
      pushUnique(tags, 'enemy_pushed_fire');
      pushUnique(tags, 'zero_direct_dmg');
      return makeResult({
        utilityType: 'molotov_inc',
        tier: 'wasted_failed',
        score: 24,
        confidence: 'medium',
        reasonTags: tags,
        legacyFailed,
        evidence,
      });
    }
    pushUnique(tags, 'area_contested');
    if (spatial.choke) pushUnique(tags, 'choke_pressure');
    if (behavior?.entered_fire === true) pushUnique(tags, 'enemy_pushed_fire');
    if (dmg === 0 || dmg === null) pushUnique(tags, 'zero_direct_dmg');
    return makeResult({
      utilityType: 'molotov_inc',
      tier: 'tactical_denial',
      score: behavior?.entered_fire === true ? 48 : 50 + Math.min(10, nearby * 3),
      confidence: behavior?.confidence === 'high' ? 'medium' : (behavior?.confidence || 'low'),
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (!hasPos) {
    pushUnique(tags, 'insufficient_evidence');
    if (dmg === 0) pushUnique(tags, 'zero_direct_dmg');
    return makeResult({
      utilityType: 'molotov_inc',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'none',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  // Far from every live enemy (>1200u) in empty zone without enemy pressure -> wasted_failed
  if ((spatial.choke || spatial.entrance) && !emptyFarFromAll) {
    pushUnique(tags, 'choke_preventive');
    pushUnique(tags, 'no_enemy_pressure');
    return makeResult({
      utilityType: 'molotov_inc',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'low',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  pushUnique(tags, 'empty_zone');
  if (dmg === 0 || dmg === null) pushUnique(tags, 'zero_direct_dmg');
  return makeResult({
    utilityType: 'molotov_inc',
    tier: 'wasted_failed',
    score: emptyFarFromAll ? 22 : 20,
    confidence: behavior?.confidence === 'high' ? 'high' : 'medium',
    reasonTags: tags,
    legacyFailed,
    evidence,
  });
}

function evaluateSmoke(throwObj, behavior, spatial, legacyFailed) {
  const poppedMidair = throwObj?.popped_midair === true;
  const tags = [];
  const sightlineIds = (behavior?.blocked_sightline_ids?.length > 0)
    ? behavior.blocked_sightline_ids
    : spatial.blockedSightlines.map((s) => s.id);
  const evidence = buildEvidenceSnapshot({
    behavior,
    chokeId: spatial.choke?.id ?? null,
    sightlineIds,
    poppedMidair: throwObj?.popped_midair ?? null,
  });

  if (poppedMidair) {
    pushUnique(tags, 'midair_pop');
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'wasted_failed',
      score: 10,
      confidence: 'high',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (throwObj?.redundant_smoke === true) {
    pushUnique(tags, 'redundant_smoke');
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'wasted_failed',
      score: 22,
      confidence: throwObj?.end_position ? 'high' : 'medium',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  const hasPos = behavior?.has_positional_evidence === true;
  const nearby = behavior?.enemy_nearby_count ?? 0;
  const halted = behavior?.enemy_halted === true;
  const retreated = behavior?.enemy_retreated === true;
  const rerouted = behavior?.enemy_rerouted === true;
  const pushedThrough = behavior?.pushed_through_smoke === true;
  const delaySec = finiteOrNull(behavior?.push_delayed_sec) ?? 0;
  const onChokeOrEntry = Boolean(spatial.choke || spatial.entrance);
  const blocksSightline = sightlineIds.length > 0;
  const isPostWipeNoise = behavior?.is_post_wipe_noise === true
    || throwObj?.throw_snapshot?.is_post_wipe_noise === true
    || throwObj?.is_post_wipe_noise === true;
  const nearestEnemyM = finiteOrNull(throwObj?.throw_snapshot?.nearest_enemy_at_detonate_m);
  const snapUnblockedNear = nearestEnemyM !== null && nearestEnemyM <= 21.6
    && throwObj?.throw_snapshot?.los_blocked_by_wall === false;
  const isNukeYardWall = spatial.choke?.id === 'nuke_upper_yard' || sightlineIds.includes('nuke_sl_outside_yard');
  const isNukeYardChain = Boolean(isNukeYardWall && throwObj?.nuke_yard_chain === true);

  // Rule 3 / 2.1.1 Gate 3: Post-wipe throw suppression (never tactical_denial > 60 or high confidence)
  if (isPostWipeNoise) {
    pushUnique(tags, 'post_wipe_noise');
    if (pushedThrough) pushUnique(tags, 'pushed_through_smoke');
    if (pushedThrough) {
      pushUnique(tags, 'smoke_pushed_uncontested');
      return makeResult({
        utilityType: 'smokegrenade',
        tier: 'wasted_failed',
        score: 24,
        confidence: 'low',
        reasonTags: tags,
        legacyFailed,
        evidence,
      });
    }
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'low',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  // Rule 1(b): Confirmed choke/lane denial (halted/retreated/rerouted or >= 2s delay)
  if (halted || retreated || rerouted || delaySec >= 2.0) {
    const pushedThroughBriefly = pushedThrough && !retreated && !rerouted && delaySec < 2.0;
    if (onChokeOrEntry) pushUnique(tags, 'choke_denied');
    if (blocksSightline) pushUnique(tags, 'sightline_blocked');
    if (isNukeYardChain) pushUnique(tags, 'yard_wall_chain');
    if (pushedThroughBriefly) pushUnique(tags, 'pushed_through_smoke');
    if (halted) pushUnique(tags, 'enemy_halted');
    if (retreated) pushUnique(tags, 'enemy_retreated');
    if (rerouted) pushUnique(tags, 'enemy_rerouted');
    const delayTag = formatDelayTag(delaySec);
    if (delayTag) pushUnique(tags, delayTag);

    const rawScore = 62 + Math.min(10, delaySec * 1.6) + (blocksSightline ? 5 : 0) + Math.min(5, nearby * 1.5);
    const score = pushedThroughBriefly ? Math.min(58, rawScore - 10) : rawScore;
    const cappedScore = Math.min(TACTICAL_DENIAL_SCORE_CAP, clampScore(score));
    const goodPlayReason = (!pushedThroughBriefly && cappedScore >= 75)
      ? (throwObj?.post_plant === true
        ? 'post_plant_retake_smoke'
        : (isNukeYardChain
          ? 'yard_wall_chain_smoke'
          : (blocksSightline && nearby >= 2
            ? 'multi_enemy_sightline_block'
            : (delaySec >= 4.0 || halted || retreated
              ? 'deep_choke_denial'
              : 'effective_tactical_smoke'))))
      : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'tactical_denial',
      score,
      confidence: (!pushedThroughBriefly && behavior?.confidence === 'high') ? 'high' : 'medium',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  // Uncontested enemy push through smoke without halting, retreating, or rerouting -> wasted_failed
  if (hasPos && pushedThrough) {
    pushUnique(tags, 'pushed_through_smoke');
    pushUnique(tags, 'smoke_pushed_uncontested');
    if (blocksSightline) pushUnique(tags, 'sightline_blocked');
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'wasted_failed',
      score: (onChokeOrEntry || blocksSightline) ? 28 : 22,
      confidence: behavior?.confidence === 'high' ? 'high' : 'medium',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  // Rule 1(a) & 1(d): Real sightline occlusion with confirmed active unblocked enemy OR Nuke Yard wall chain with active enemies
  if (blocksSightline && ((hasPos && nearby > 0) || snapUnblockedNear)) {
    const snapLosBlocked = throwObj?.throw_snapshot?.los_blocked_by_wall === true;
    const farAtDetonate = nearestEnemyM !== null && nearestEnemyM > 12.0;
    const weakSightlineOnly = !isNukeYardChain && (snapLosBlocked || farAtDetonate);
    pushUnique(tags, 'sightline_blocked');
    if (onChokeOrEntry) pushUnique(tags, weakSightlineOnly ? 'choke_smoke' : 'choke_denied');
    if (isNukeYardChain) pushUnique(tags, 'yard_wall_chain');
    if (weakSightlineOnly) {
      pushUnique(tags, 'preventive_cover');
      return makeResult({
        utilityType: 'smokegrenade',
        tier: 'tactical_denial',
        score: 56,
        confidence: 'low',
        reasonTags: tags,
        legacyFailed,
        evidence,
      });
    }
    const enemyCountBonus = Math.min(8, Math.max(1, nearby) * 3);
    const yardBonus = isNukeYardChain ? 4 : 0;
    const score = 62 + enemyCountBonus + (onChokeOrEntry ? 4 : 0) + yardBonus;
    const cappedScore = Math.min(TACTICAL_DENIAL_SCORE_CAP, clampScore(score));
    const goodPlayReason = cappedScore >= 75
      ? (isNukeYardChain
        ? 'yard_wall_chain_smoke'
        : (nearby >= 2 ? 'multi_enemy_sightline_block' : 'deep_choke_denial'))
      : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'tactical_denial',
      score,
      confidence: (hasPos && nearby > 0 && !farAtDetonate && behavior?.confidence === 'high') ? 'high' : 'medium',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  // Rule 1(c): Real post-plant cover on retake entry with >=1 CT defender alive
  const enemyAliveCount = finiteOrNull(throwObj?.throw_snapshot?.enemy_alive_count);
  if (throwObj?.post_plant === true && (onChokeOrEntry || blocksSightline) && (enemyAliveCount === null || enemyAliveCount >= 1)) {
    pushUnique(tags, 'post_plant_cover');
    if (blocksSightline) pushUnique(tags, 'sightline_blocked');
    if (onChokeOrEntry) pushUnique(tags, 'choke_smoke');
    const score = (hasPos && nearby > 0) ? 76 : 60;
    const goodPlayReason = score >= 75 ? 'post_plant_retake_smoke' : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'tactical_denial',
      score,
      confidence: (hasPos && nearby > 0 && behavior?.confidence === 'high') ? 'high' : 'medium',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  // Choke smoke with confirmed enemy nearby (non-pushed-through)
  if (hasPos && nearby > 0 && onChokeOrEntry) {
    pushUnique(tags, 'choke_denied');
    pushUnique(tags, 'choke_smoke');
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'tactical_denial',
      score: 58 + Math.min(8, nearby * 3),
      confidence: behavior?.confidence === 'high' ? 'medium' : (behavior?.confidence || 'low'),
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (!hasPos) {
    if (onChokeOrEntry || blocksSightline) {
      if (onChokeOrEntry) pushUnique(tags, 'choke_smoke_unverified');
      if (blocksSightline) pushUnique(tags, 'sightline_blocked');
    }
    pushUnique(tags, 'insufficient_evidence');
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'none',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  // Preventive sightline smoke WITHOUT confirmed active enemy pressure -> max low-confidence tactical_denial (54..58, never high)
  if (blocksSightline) {
    pushUnique(tags, 'sightline_blocked');
    if (onChokeOrEntry) pushUnique(tags, 'choke_smoke');
    if (isNukeYardChain) pushUnique(tags, 'yard_wall_chain');
    pushUnique(tags, 'preventive_cover');
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'tactical_denial',
      score: isNukeYardChain ? 58 : 56,
      confidence: 'low',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  // Preventive choke smoke without any blocked sightline and 0 enemy pressure -> neutral_insufficient (prevents false denial storm)
  if (onChokeOrEntry) {
    pushUnique(tags, 'choke_smoke');
    pushUnique(tags, 'preventive_cover');
    pushUnique(tags, 'no_enemy_pressure');
    return makeResult({
      utilityType: 'smokegrenade',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'low',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  pushUnique(tags, nearby > 0 ? 'enemy_unaffected' : 'empty_zone');
  pushUnique(tags, 'no_sightline_blocked');
  return makeResult({
    utilityType: 'smokegrenade',
    tier: 'wasted_failed',
    score: 18,
    confidence: behavior?.confidence === 'high' ? 'high' : 'medium',
    reasonTags: tags,
    legacyFailed,
    evidence,
  });
}

function evaluateFlashbang(throwObj, spatial, legacyFailed) {
  const enemyBlindSec = finiteOrNull(throwObj?.enemy_blind_duration_sec);
  const teamBlindSec = finiteOrNull(throwObj?.team_blind_duration_sec);
  const selfBlindSec = finiteOrNull(throwObj?.self_blind_duration_sec);
  const enemiesBlinded = finiteOrNull(throwObj?.enemies_blinded);
  const flashAssists = finiteOrNull(throwObj?.flash_assists ?? throwObj?.assisted_kills) ?? 0;
  const killsAfterFlash = finiteOrNull(throwObj?.kills_after_flash) ?? 0;
  const tags = [];

  const evidence = buildEvidenceSnapshot({
    chokeId: spatial.choke?.id ?? null,
    enemyBlindSec,
    teamBlindSec,
    selfBlindSec,
    poppedMidair: throwObj?.popped_midair ?? null,
  });

  const hasBlindData = enemyBlindSec !== null || enemiesBlinded !== null || teamBlindSec !== null || selfBlindSec !== null || flashAssists > 0 || killsAfterFlash > 0;
  if (!hasBlindData) {
    pushUnique(tags, 'insufficient_evidence');
    return makeResult({
      utilityType: 'flashbang',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'none',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  const eSec = enemyBlindSec ?? 0;
  const tSec = teamBlindSec ?? 0;
  const sSec = selfBlindSec ?? 0;
  const heavyTeamBlind = tSec >= 1.8 && tSec > eSec;
  const friendlyPenalty = Math.min(28, Math.max(0, (tSec >= 0.8 ? (tSec - 0.5) * 9 : 0) + (sSec >= 1.2 ? 6 : 0)));

  if (flashAssists >= 1 || killsAfterFlash >= 1) {
    pushUnique(tags, flashAssists >= 1 ? 'flash_assist' : 'flash_kill_followup');
    if (eSec >= 1.5) pushUnique(tags, 'enemy_blinded_full');
    if (tSec >= 1.0) pushUnique(tags, 'team_flash_penalty');
    if (heavyTeamBlind) pushUnique(tags, 'team_blind_heavy');
    const score = 82 + Math.min(16, eSec * 4.5 + (flashAssists + killsAfterFlash) * 4) - friendlyPenalty * 0.5;
    const goodPlayReason = score >= 75
      ? (flashAssists >= 1 ? 'flash_assist_entry' : 'flash_kill_followup')
      : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'flashbang',
      tier: 'direct_impact',
      score,
      confidence: 'high',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  if (eSec >= 1.5) {
    pushUnique(tags, 'enemy_blinded_full');
    if ((enemiesBlinded ?? 0) >= 2) pushUnique(tags, 'multi_enemy_flash');
    if (tSec >= 1.0) pushUnique(tags, 'team_flash_penalty');
    if (heavyTeamBlind) pushUnique(tags, 'team_blind_heavy');
    const score = 70 + Math.min(22, (eSec - 1.5) * 6 + Math.max(0, (enemiesBlinded ?? 1) - 1) * 6) - friendlyPenalty;
    const goodPlayReason = score >= 75
      ? (((enemiesBlinded ?? 0) >= 2 || tags.includes('multi_enemy_flash')) ? 'multi_enemy_full_blind' : 'deep_entry_flash')
      : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'flashbang',
      tier: 'direct_impact',
      score: Math.max(55, score),
      confidence: 'high',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  if (eSec >= 0.8) {
    pushUnique(tags, 'enemy_blinded_brief');
    if (tSec >= 1.0) pushUnique(tags, 'team_flash_penalty');
    if (heavyTeamBlind) {
      pushUnique(tags, 'team_blind_heavy');
      return makeResult({
        utilityType: 'flashbang',
        tier: 'wasted_failed',
        score: Math.max(12, 28 - Math.round((tSec - eSec) * 6)),
        confidence: 'medium',
        reasonTags: tags,
        legacyFailed,
        evidence,
      });
    }
    return makeResult({
      utilityType: 'flashbang',
      tier: 'tactical_denial',
      score: Math.max(40, 48 + (eSec - 0.8) * 28 - friendlyPenalty * 0.6),
      confidence: 'medium',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  // Brief blind (< 0.8s): separate self/team-heavy flashes from weak grazes (e.g. NU13 0.47s empty / NU50 0.59s vs 0.62s team)
  if ((tSec >= 0.8 || sSec >= 1.0) || (tSec >= 0.55 && tSec > eSec)) {
    pushUnique(tags, 'team_flash');
    if (sSec >= 1.0) pushUnique(tags, 'self_flash');
    if (heavyTeamBlind) pushUnique(tags, 'team_blind_heavy');
    pushUnique(tags, eSec > 0 ? 'minimal_enemy_blind' : 'zero_enemy_blind');
    return makeResult({
      utilityType: 'flashbang',
      tier: 'wasted_failed',
      score: Math.max(5, 22 - Math.round((tSec + sSec) * 4)),
      confidence: 'high',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (eSec >= 0.4) {
    pushUnique(tags, 'enemy_blinded_brief');
    pushUnique(tags, 'insufficient_flash_blind');
    return makeResult({
      utilityType: 'flashbang',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'low',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (eSec > 0 && eSec < 0.4) {
    pushUnique(tags, 'minimal_enemy_blind');
    return makeResult({
      utilityType: 'flashbang',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'low',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  pushUnique(tags, 'zero_enemy_blind');
  return makeResult({
    utilityType: 'flashbang',
    tier: 'wasted_failed',
    score: 16,
    confidence: 'medium',
    reasonTags: tags,
    legacyFailed,
    evidence,
  });
}

function evaluateHeGrenade(throwObj, behavior, spatial, legacyFailed) {
  const dmg = finiteOrNull(throwObj?.damage_dealt);
  const kills = finiteOrNull(throwObj?.kills ?? throwObj?.kill_count) ?? 0;
  const smokeBreak = Boolean(throwObj?.smoke_break ?? throwObj?.he_smoke_break);
  const tags = [];
  const evidence = buildEvidenceSnapshot({
    behavior,
    chokeId: spatial.choke?.id ?? null,
    damageDealt: dmg,
    smokeBreak,
    poppedMidair: throwObj?.popped_midair ?? null,
  });

  if (throwObj?.nuke_door_break === true && (dmg === null || dmg <= 0) && kills === 0 && !smokeBreak) {
    pushUnique(tags, 'nuke_door_break');
    return makeResult({
      utilityType: 'hegrenade',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'high',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (smokeBreak) {
    pushUnique(tags, 'he_smoke_break');
    if (dmg !== null && dmg >= 25) pushUnique(tags, 'he_high_dmg');
    if (kills >= 1) pushUnique(tags, 'he_kill');
    if (throwObj?.smoke_break_followup === false && (dmg === null || dmg < 25) && kills === 0) {
      pushUnique(tags, 'no_followup_dmg');
      return makeResult({
        utilityType: 'hegrenade',
        tier: 'tactical_denial',
        score: 52 + Math.min(10, (dmg ?? 0) * 0.4),
        confidence: 'medium',
        reasonTags: tags,
        legacyFailed,
        evidence,
      });
    }
    const score = 74 + Math.min(24, (dmg ?? 0) * 0.35 + (kills >= 1 ? 10 : 0));
    const goodPlayReason = score >= 75
      ? (kills >= 1
        ? 'smoke_break_kill'
        : ((dmg !== null && dmg >= 25) || throwObj?.smoke_break_followup === true
          ? 'smoke_break_followup'
          : (throwObj?.coordinated_he_exec === true && (dmg ?? 0) >= 20
            ? 'coordinated_exec_damage'
            : null)))
      : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'hegrenade',
      tier: 'direct_impact',
      score,
      confidence: 'high',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  if (kills >= 1 || (dmg !== null && dmg >= 25)) {
    if (kills >= 1) pushUnique(tags, 'he_kill');
    if (dmg !== null && dmg >= 25) pushUnique(tags, 'he_high_dmg');
    if (throwObj?.coordinated_he_exec === true) pushUnique(tags, 'coordinated_he_exec');
    const score = 70 + Math.min(28, (dmg ?? 0) * 0.32 + (kills >= 1 ? 12 : 0));
    const goodPlayReason = score >= 75
      ? (throwObj?.coordinated_he_exec === true && ((dmg ?? 0) >= 20 || kills >= 1)
        ? 'coordinated_exec_damage'
        : (kills >= 1
          ? 'he_elimination'
          : ((dmg ?? 0) >= 40 ? 'he_heavy_damage' : null)))
      : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'hegrenade',
      tier: 'direct_impact',
      score,
      confidence: 'high',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  if (dmg === null) {
    pushUnique(tags, 'insufficient_evidence');
    return makeResult({
      utilityType: 'hegrenade',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'none',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (throwObj?.coordinated_he_exec === true && dmg < 10 && kills === 0 && !smokeBreak) {
    pushUnique(tags, 'coordinated_he_exec');
    return makeResult({
      utilityType: 'hegrenade',
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'medium',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  if (dmg >= 10) {
    pushUnique(tags, 'he_chip_dmg');
    if (throwObj?.coordinated_he_exec === true) pushUnique(tags, 'coordinated_he_exec');
    return makeResult({
      utilityType: 'hegrenade',
      tier: 'tactical_denial',
      score: 48 + Math.min(16, (dmg - 10) * 1.1),
      confidence: 'high',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  const nearestEnemyM = finiteOrNull(throwObj?.throw_snapshot?.nearest_enemy_at_detonate_m);
  const closeToBlast = nearestEnemyM !== null && nearestEnemyM <= 8.5;
  if ((dmg > 0 || closeToBlast) && behavior?.has_positional_evidence === true && (behavior.enemy_nearby_count ?? 0) > 0) {
    pushUnique(tags, 'area_pressure');
    pushUnique(tags, dmg > 0 ? 'low_direct_dmg' : 'zero_direct_dmg');
    return makeResult({
      utilityType: 'hegrenade',
      tier: 'tactical_denial',
      score: 44,
      confidence: 'medium',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  pushUnique(tags, 'zero_direct_dmg');
  pushUnique(tags, 'missed_target');
  return makeResult({
    utilityType: 'hegrenade',
    tier: 'wasted_failed',
    score: dmg > 0 ? 26 : 16,
    confidence: behavior?.has_positional_evidence ? 'high' : 'medium',
    reasonTags: tags,
    legacyFailed,
    evidence,
  });
}

function evaluateDecoy(throwObj, spatial, legacyFailed) {
  const dmg = finiteOrNull(throwObj?.damage_dealt);
  const baitConfirmed = throwObj?.fake_exec_bait === true || throwObj?.enemy_distracted === true;
  const tags = [];
  const evidence = buildEvidenceSnapshot({
    chokeId: spatial.choke?.id ?? null,
    damageDealt: dmg,
    poppedMidair: throwObj?.popped_midair ?? null,
  });

  if (dmg !== null && dmg >= 1) {
    pushUnique(tags, 'decoy_dmg');
    const score = 60 + Math.min(20, dmg * 2);
    const goodPlayReason = score >= 75 ? 'decoy_impact_damage' : null;
    if (goodPlayReason) pushUnique(tags, goodPlayReason);
    return makeResult({
      utilityType: 'decoy',
      tier: 'direct_impact',
      score,
      confidence: 'high',
      reasonTags: tags,
      goodPlayReason,
      legacyFailed,
      evidence,
    });
  }

  if (baitConfirmed) {
    pushUnique(tags, 'decoy_bait');
    return makeResult({
      utilityType: 'decoy',
      tier: 'tactical_denial',
      score: 52,
      confidence: 'medium',
      reasonTags: tags,
      legacyFailed,
      evidence,
    });
  }

  pushUnique(tags, 'decoy_unverifiable');
  return makeResult({
    utilityType: 'decoy',
    tier: 'neutral_insufficient',
    score: null,
    confidence: 'none',
    reasonTags: tags,
    legacyFailed,
    evidence,
  });
}

function resolveSpatialContext(mapName, utilityThrow, options = {}) {
  const normMap = normalizeMapName(mapName);
  const landPos =
    utilityThrow?.end_position ||
    utilityThrow?.detonate_position ||
    utilityThrow?.landing_position ||
    utilityThrow?.position ||
    null;
  if (!normMap || !landPos) {
    return { choke: null, entrance: null, blockedSightlines: [] };
  }
  const tactics = loadMapTactics(normMap);
  const pt = toRadarPointWithLevel(normMap, landPos, { space: options.space || 'auto' });
  if (!tactics || !pt) {
    return { choke: null, entrance: null, blockedSightlines: [] };
  }
  const choke = findNearestChokePoint(normMap, pt, { space: 'radar', tactics, maxExtraPx: 14 });
  const entrance = findNearestBombsiteEntrance(normMap, pt, { space: 'radar', tactics, maxDistancePx: 54 });
  const blockedSightlines = isSmokeBlockingSightline(normMap, pt, { space: 'radar', tactics });
  return { choke, entrance, blockedSightlines };
}

/**
 * Evaluates a single grenade throw using Model C (Hybrid).
 */
export function evaluateUtilityThrow({
  mapName = null,
  utilityThrow,
  behaviorWindow = null,
  snapshots = null,
  playerTicks = null,
  snapshotsByPlayer = null,
  trackIndex = null,
  playerSides = null,
  tickRate = 64,
  windowSec = DEFAULT_BEHAVIOR_WINDOW_SEC,
  options = {},
} = {}) {
  const utilityType = normalizeUtilityFamily(
    utilityThrow?.utility_type ?? utilityThrow?.weapon ?? utilityThrow?.type
  );
  const legacyFailed = typeof utilityThrow?.failed === 'boolean' ? utilityThrow.failed : null;

  if (!utilityType) {
    return makeResult({
      utilityType: null,
      tier: 'neutral_insufficient',
      score: null,
      confidence: 'none',
      reasonTags: ['unsupported_utility_type'],
      legacyFailed,
      evidence: buildEvidenceSnapshot(),
    });
  }

  const spatial = resolveSpatialContext(mapName, utilityThrow, options);

  let behavior = behaviorWindow;
  if (
    !behavior &&
    (utilityType === 'smokegrenade' || utilityType === 'molotov_inc') &&
    (trackIndex instanceof Map || snapshots || playerTicks || snapshotsByPlayer)
  ) {
    behavior = analyzeUtilityBehaviorWindow({
      mapName,
      utilityThrow,
      snapshots,
      playerTicks,
      snapshotsByPlayer,
      trackIndex,
      playerSides,
      tickRate,
      windowSec,
      options,
    });
  }

  switch (utilityType) {
    case 'molotov_inc':
      return evaluateMolotov(utilityThrow, behavior, spatial, legacyFailed);
    case 'smokegrenade':
      return evaluateSmoke(utilityThrow, behavior, spatial, legacyFailed);
    case 'flashbang':
      return evaluateFlashbang(utilityThrow, spatial, legacyFailed);
    case 'hegrenade':
      return evaluateHeGrenade(utilityThrow, behavior, spatial, legacyFailed);
    case 'decoy':
      return evaluateDecoy(utilityThrow, spatial, legacyFailed);
    default:
      return makeResult({
        utilityType,
        tier: 'neutral_insufficient',
        score: null,
        confidence: 'none',
        reasonTags: ['unsupported_utility_type'],
        legacyFailed,
        evidence: buildEvidenceSnapshot(),
      });
  }
}

/**
 * Batch evaluates all utility throws in a round and returns a Map keyed by throw_id
 * plus tier distribution summary counts.
 */
export function evaluateRoundUtilityEffectiveness({
  mapName = null,
  utilityThrows = [],
  behaviorWindows = null,
  snapshots = null,
  playerTicks = null,
  snapshotsByPlayer = null,
  playerSides = null,
  tickRate = 64,
  windowSec = DEFAULT_BEHAVIOR_WINDOW_SEC,
  options = {},
} = {}) {
  const trackIndex = (snapshots || playerTicks || snapshotsByPlayer)
    ? buildPlayerTrackIndex({ snapshots, playerTicks, snapshotsByPlayer, playerSides })
    : null;
  const normMap = normalizeMapName(mapName);
  const yardChainIndices = new Set();
  if (normMap === 'de_nuke' && Array.isArray(utilityThrows) && utilityThrows.length >= 2) {
    const yardSmokeMeta = [];
    const lifetimeTicks = Math.round((finiteOrNull(tickRate) || 64) * 18);
    for (let i = 0; i < utilityThrows.length; i++) {
      const ut = utilityThrows[i];
      if (!ut || normalizeUtilityFamily(ut.utility_type ?? ut.weapon ?? ut.type) !== 'smokegrenade') continue;
      if (ut.popped_midair === true) continue;
      const spatial = resolveSpatialContext(normMap, ut, options);
      const inYard = spatial.choke?.id === 'nuke_upper_yard'
        || spatial.blockedSightlines.some((s) => s.id === 'nuke_sl_outside_yard');
      if (!inYard) continue;
      const dt = finiteOrNull(ut.bloom_tick ?? ut.detonate_tick ?? ut.end_tick ?? ut.throw_tick ?? ut.start_tick);
      const sd = ut.side || ut.team || (ut.player_id && playerSides?.[ut.player_id]) || null;
      yardSmokeMeta.push({ idx: i, side: sd, detTick: dt });
    }
    for (let a = 0; a < yardSmokeMeta.length; a++) {
      for (let b = a + 1; b < yardSmokeMeta.length; b++) {
        const ma = yardSmokeMeta[a];
        const mb = yardSmokeMeta[b];
        if (ma.side && mb.side && ma.side !== mb.side) continue;
        if (ma.detTick !== null && mb.detTick !== null && Math.abs(ma.detTick - mb.detTick) > lifetimeTicks) continue;
        yardChainIndices.add(ma.idx);
        yardChainIndices.add(mb.idx);
      }
    }
  }

  const byThrowId = new Map();
  const tierCounts = {
    direct_impact: 0,
    tactical_denial: 0,
    neutral_insufficient: 0,
    wasted_failed: 0,
  };
  let scoredSum = 0;
  let scoredCount = 0;

  for (let i = 0; i < (utilityThrows || []).length; i++) {
    const rawUt = utilityThrows[i];
    if (!rawUt || typeof rawUt !== 'object') continue;
    const ut = yardChainIndices.has(i) ? { ...rawUt, nuke_yard_chain: true } : rawUt;
    const id = String(ut.throw_id ?? ut.id ?? `ut_${i}`);
    const preBehavior = behaviorWindows instanceof Map
      ? (behaviorWindows.get(id) ?? null)
      : (behaviorWindows?.[id] ?? null);

    const res = evaluateUtilityThrow({
      mapName,
      utilityThrow: ut,
      behaviorWindow: preBehavior,
      trackIndex,
      playerSides,
      tickRate,
      windowSec,
      options,
    });
    byThrowId.set(id, res);
    tierCounts[res.utility_impact_tier] = (tierCounts[res.utility_impact_tier] || 0) + 1;
    if (res.utility_score !== null) {
      scoredSum += res.utility_score;
      scoredCount += 1;
    }
  }

  return {
    model_version: UTILITY_MODEL_VERSION,
    total_evaluated: byThrowId.size,
    tier_counts: tierCounts,
    avg_utility_score: scoredCount > 0 ? Math.round((scoredSum / scoredCount) * 10) / 10 : null,
    by_throw_id: byThrowId,
  };
}
