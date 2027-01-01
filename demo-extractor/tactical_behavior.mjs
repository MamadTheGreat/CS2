/**
 * MatchMind CS2 — v6.0 Phase 3 Tactical Behavior Analyzer (Step 3.2)
 *
 * Pure, deterministic, zero-AI-token module built on top of tactical_geometry.mjs.
 * Action 3.2.1: 5–8s post-land behavioral window analyzer for Smoke & Molotov/Inc
 *   - enemy_halted
 *   - enemy_retreated
 *   - enemy_rerouted
 *   - push_delayed_sec
 *   - pushed_through_smoke (smokegrenade only; null for molotov_inc)
 *   - entered_fire (molotov_inc only; null for smokegrenade)
 *
 * Strict null-safety: when positional snapshots are missing, deck z-levels are
 * unavailable on multi-level maps, or the utility popped midair without landing
 * evidence, behavioral booleans and push_delayed_sec remain explicitly null
 * with has_positional_evidence: false and confidence: 'none'.
 */

import { normalizeMapName, resolveAreaCallout } from './map_callouts.mjs';
import {
  DEFAULT_SMOKE_RADIUS_U,
  UNITS_PER_METER,
  computeSameDeckDistance,
  findNearestChokePoint,
  findNearestSameDeckTeammate,
  isSegmentBlockedByWall,
  isSegmentObscuredBySmoke,
  isSmokeBlockingSightline,
  loadMapTactics,
  toRadarPointWithLevel,
} from './tactical_geometry.mjs';
import {
  DEFAULT_COMBAT_SPEED_U_PER_S,
  DEFAULT_TRADE_PATH_MAX_M,
  DEFAULT_TRADE_TRAVEL_MAX_SEC,
  computeWalkablePath,
  hasNavGrid,
} from './tactical_nav.mjs';

export const DEFAULT_BEHAVIOR_WINDOW_SEC = 7.0;
export const MIN_BEHAVIOR_WINDOW_SEC = 5.0;
export const MAX_BEHAVIOR_WINDOW_SEC = 8.0;
export const DEFAULT_MOLOTOV_RADIUS_U = 150;
export const DEFAULT_NEARBY_RADIUS_M = 16.0;
export const DEFAULT_HALT_SPEED_U = 55.0;
export const DEFAULT_HALT_DURATION_SEC = 1.5;
export const DEFAULT_RETREAT_DELTA_M = 3.0;
export const DEFAULT_REROUTE_ANGLE_DEG = 50.0;
export const DEFAULT_REROUTE_MIN_MOVE_M = 3.5;
export const DEFAULT_MIN_SAMPLES_PER_ENEMY = 2;
export const DEFAULT_TRADEABLE_RADIUS_M = 12.0;
export const DEFAULT_CROSSFIRE_RADIUS_M = 20.0;
export const DEFAULT_CROSSFIRE_MIN_ANGLE_DEG = 25.0;
export const DEFAULT_DEATH_TICK_TOLERANCE_SEC = 1.5;
export const DEFAULT_C4_TIMER_SEC = 40.0;
export const DEFAULT_DEFUSE_WITH_KIT_SEC = 5.0;
export const DEFAULT_DEFUSE_NO_KIT_SEC = 10.0;
export const DEFAULT_ROTATE_MOVE_TRIGGER_M = 3.0;
export const DEFAULT_SITE_ARRIVAL_M = 12.0;
export const DEFAULT_ROTATE_OBSERVE_WINDOW_SEC = 18.0;
export const DEFAULT_CT_RUN_SPEED_U_PER_S = 240.0;

function finiteOrNull(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function roundTo(value, decimals = 2) {
  const n = finiteOrNull(value);
  if (n === null) return null;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

export function normalizeUtilityFamily(rawType) {
  const s = String(rawType || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'smokegrenade' || s === 'smoke' || s === 'weapon_smokegrenade') return 'smokegrenade';
  if (
    s === 'molotov_inc' ||
    s === 'molotov' ||
    s === 'incgrenade' ||
    s === 'incendiary' ||
    s === 'inferno' ||
    s === 'weapon_molotov' ||
    s === 'weapon_incgrenade'
  ) return 'molotov_inc';
  if (s === 'flashbang' || s === 'flash' || s === 'weapon_flashbang') return 'flashbang';
  if (s === 'hegrenade' || s === 'he' || s === 'weapon_hegrenade') return 'hegrenade';
  if (s === 'decoy' || s === 'weapon_decoy') return 'decoy';
  return null;
}

function clampWindowSec(raw) {
  const n = finiteOrNull(raw);
  if (n === null) return DEFAULT_BEHAVIOR_WINDOW_SEC;
  return Math.max(MIN_BEHAVIOR_WINDOW_SEC, Math.min(MAX_BEHAVIOR_WINDOW_SEC, n));
}

function normalizeSide(side) {
  const s = String(side || '').trim().toUpperCase();
  return (s === 'CT' || s === 'T') ? s : null;
}

function oppositeSide(side) {
  const norm = normalizeSide(side);
  if (norm === 'CT') return 'T';
  if (norm === 'T') return 'CT';
  return null;
}

function angleBetweenVectorsDeg(ax, ay, bx, by) {
  const lenA = Math.hypot(ax, ay);
  const lenB = Math.hypot(bx, by);
  if (lenA < 1e-6 || lenB < 1e-6) return null;
  const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (lenA * lenB)));
  return Math.acos(cos) * (180 / Math.PI);
}

/**
 * Normalizes flexible snapshot inputs into Map<playerId, Array<{ tick, side, alive, pos }>>
 * sorted ascending by tick. Supports:
 *   - snapshots: [{ tick, players: [{ player_id|steamid, side, alive, x, y, z }] }]
 *   - playerTicks: [{ tick, player_id|steamid, side, alive, x, y, z }]
 *   - snapshotsByPlayer: { [playerId]: [{ tick, side, alive, position|x,y,z }] } (deep.json format)
 */
export function buildPlayerTrackIndex({ snapshots = null, playerTicks = null, snapshotsByPlayer = null, playerSides = null } = {}) {
  const tracks = new Map();
  const sideLookup = playerSides instanceof Map
    ? playerSides
    : new Map(Object.entries(playerSides || {}));

  const pushSample = (rawPid, rawTick, sample) => {
    const pid = rawPid !== null && rawPid !== undefined && rawPid !== '' ? String(rawPid) : null;
    const tick = finiteOrNull(rawTick);
    if (!pid || tick === null) return;
    const pos = sample.position && typeof sample.position === 'object' ? sample.position : sample;
    const x = finiteOrNull(pos.x ?? pos.pos_x);
    const y = finiteOrNull(pos.y ?? pos.pos_y);
    const z = finiteOrNull(pos.z ?? pos.pos_z);
    if (x === null && y === null && finiteOrNull(pos.radar_x) === null) return;

    const entry = {
      tick,
      side: normalizeSide(sample.side ?? sideLookup.get(pid)),
      alive: sample.alive !== false && sample.is_alive !== false,
      x,
      y,
      z,
      radar_x: finiteOrNull(pos.radar_x),
      radar_y: finiteOrNull(pos.radar_y),
      level: pos.level ?? sample.level ?? null,
    };
    if (!tracks.has(pid)) tracks.set(pid, []);
    tracks.get(pid).push(entry);
  };

  if (Array.isArray(snapshots)) {
    for (const snap of snapshots) {
      if (!snap || typeof snap !== 'object') continue;
      const tick = snap.tick;
      for (const pl of (snap.players || [])) {
        if (!pl || typeof pl !== 'object') continue;
        pushSample(pl.player_id ?? pl.steamid ?? pl.id, pl.tick ?? tick, pl);
      }
    }
  }

  if (Array.isArray(playerTicks)) {
    for (const row of playerTicks) {
      if (!row || typeof row !== 'object') continue;
      pushSample(row.player_id ?? row.steamid ?? row.id, row.tick, row);
    }
  }

  if (snapshotsByPlayer && typeof snapshotsByPlayer === 'object' && !Array.isArray(snapshotsByPlayer)) {
    for (const [pid, rows] of Object.entries(snapshotsByPlayer)) {
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        pushSample(pid, row.tick, row);
      }
    }
  }

  for (const rows of tracks.values()) {
    rows.sort((a, b) => a.tick - b.tick);
  }
  return tracks;
}

/**
 * Checks whether two points lie on different map decks OR have a solid occlusion wall
 * between them (v7.0 Action 2.1.1 Wall/Same-Deck Gate).
 */
export function occlusionWallsBlockSegment(mapName, pointA, pointB, options = {}) {
  const norm = normalizeMapName(mapName);
  if (!norm || !pointA || !pointB) return false;
  const allowRampDz = Boolean(options.allowRampDz);
  const sameDeck = computeSameDeckDistance(norm, pointA, pointB, { allowRampDz });
  if (!sameDeck.same_deck) return true;
  return isSegmentBlockedByWall(norm, pointA, pointB, {
    kind: options.kind || 'utility',
    space: options.space || 'auto',
    allowRampDz,
    level: options.level,
    maxDz: options.maxDz,
  });
}

function emptyInsufficientResult({ utilityType, windowSec, choke, blockedSightlines, reason }) {
  return {
    utility_type: utilityType,
    supported_for_window: utilityType === 'smokegrenade' || utilityType === 'molotov_inc',
    has_positional_evidence: false,
    insufficient_reason: reason,
    confidence: 'none',
    window_sec: windowSec,
    choke_id: choke?.id ?? null,
    choke_name: choke?.name ?? null,
    blocked_sightline_ids: blockedSightlines.map((s) => s.id),
    enemy_nearby_count: null,
    enemies_approaching_count: null,
    enemy_halted: null,
    enemy_retreated: null,
    enemy_rerouted: null,
    push_delayed_sec: null,
    pushed_through_smoke: null,
    entered_fire: null,
    is_post_wipe_noise: false,
    suppression_reason: null,
    enemy_ids_affected: [],
    sample_count: 0,
    per_enemy: [],
  };
}

function evaluateSingleEnemyTrack(mapName, centerPt, samples, context) {
  const {
    tickRate,
    detonateTick,
    effectRadiusM,
    nearbyRadiusM,
    haltSpeedU,
    haltDurationSec,
    retreatDeltaM,
    rerouteAngleDeg,
    rerouteMinMoveM,
    isSmoke,
    isMolotov,
    smokeRadiusU,
    moloRadiusU,
    allowRampDz,
  } = context;

  // Map every sample onto same-deck distance from utility center (preserving full radar & z/level coords)
  const mapped = [];
  for (const s of samples) {
    const d = computeSameDeckDistance(mapName, centerPt, s, { allowRampDz });
    if (!d.same_deck || d.distance_m === null) continue;
    const rp = toRadarPointWithLevel(mapName, s);
    if (!rp) continue;
    const wallBlocked = isSegmentBlockedByWall(mapName, centerPt, rp, {
      level: centerPt.level,
      kind: 'utility',
      space: 'radar',
      allowRampDz,
    });
    mapped.push({
      tick: s.tick,
      tSec: (s.tick - detonateTick) / tickRate,
      x: rp.x,
      y: rp.y,
      z: rp.z,
      radar_x: rp.radar_x,
      radar_y: rp.radar_y,
      level: rp.level,
      dist_m: d.distance_m,
      dist_u: d.distance_u,
      wall_blocked: wallBlocked,
    });
  }

  if (mapped.length < context.minSamplesPerEnemy) {
    return null;
  }

  const postSamples = mapped.filter((m) => m.tSec >= -0.25);
  if (postSamples.length < context.minSamplesPerEnemy) {
    return null;
  }

  const minPostDistM = Math.min(...postSamples.map((m) => m.dist_m));
  if (minPostDistM > nearbyRadiusM) {
    return null;
  }

  // Gate 1: Occlusion Wall + Same-Deck LOS check.
  // Exclude enemies completely behind solid walls during interaction, or walled-off at detonation
  // without ever moving into unblocked engagement distance.
  if (postSamples.every((s) => s.wall_blocked)) {
    return null;
  }
  const first = postSamples[0];
  const hadUnblockedEarly = !first.wall_blocked || postSamples.some(
    (s) => !s.wall_blocked && s.tSec <= 2.0 && s.dist_m <= effectRadiusM * 2.0
  );
  if (first.wall_blocked && !hadUnblockedEarly) {
    return null;
  }

  const last = postSamples[postSamples.length - 1];
  const maxPostDistM = Math.max(...postSamples.map((m) => m.dist_m));
  const netDeltaM = last.dist_m - first.dist_m;
  const maxRetreatFromMinM = maxPostDistM - first.dist_m;

  // Gate 2: Pre-detonation trajectory, directional approach & defender camper exclusion
  const preSamples = mapped.filter((m) => m.tSec <= 0.05);
  let preSpanSec = 0;
  let prePathU = 0;
  let preAvgSpeedU = null;
  let preApproachDropM = 0;
  let preAwayDeltaM = 0;
  if (preSamples.length >= 2) {
    const preFirst = preSamples[0];
    const preLast = preSamples[preSamples.length - 1];
    preSpanSec = Math.max(0, (preLast.tick - preFirst.tick) / tickRate);
    for (let i = 1; i < preSamples.length; i++) {
      prePathU += Math.hypot(preSamples[i].x - preSamples[i - 1].x, preSamples[i].y - preSamples[i - 1].y);
    }
    preAvgSpeedU = preSpanSec > 0 ? prePathU / preSpanSec : null;
    preApproachDropM = preFirst.dist_m - preLast.dist_m;
    preAwayDeltaM = preLast.dist_m - preFirst.dist_m;
  }

  // Defender holding/camping the same angle for 2-3s pre-detonation (preSpeed <= 45 u/s) must NOT
  // be credited as enemy_halted for the smoke/molotov.
  const wasPreCamping = Boolean(
    preSamples.length >= 2 && (
      (preSpanSec >= 2.0 && preAvgSpeedU !== null && preAvgSpeedU <= 45.0) ||
      (preSpanSec >= 0.9 && preAvgSpeedU !== null && preAvgSpeedU <= 30.0 && preApproachDropM < 0.5)
    )
  );

  // Enemy already rotating away toward another site before detonation should NOT count as retreated.
  const alreadyRotatingAwayPreDet = Boolean(
    preSpanSec >= 1.0 && preAwayDeltaM >= 1.5 && first.dist_m > effectRadiusM * 1.15
  );

  const preOrEarly = mapped.filter((m) => m.tSec >= -3.5 && m.tSec <= 1.5);
  let wasActivelyApproaching = preApproachDropM >= 0.8;
  if (!wasActivelyApproaching && preOrEarly.length >= 2) {
    const upToHalfSec = preOrEarly.filter((m) => m.tSec <= 0.5);
    const refTarget = upToHalfSec.length >= 2 ? upToHalfSec : preOrEarly;
    const minRefDist = Math.min(...refTarget.map((m) => m.dist_m));
    if (preOrEarly[0].dist_m - minRefDist >= 0.8 || preOrEarly[0].dist_m - preOrEarly[preOrEarly.length - 1].dist_m >= 0.8) {
      wasActivelyApproaching = true;
    }
  }
  const withinChokeEngagement = !first.wall_blocked && !alreadyRotatingAwayPreDet && first.dist_m <= effectRadiusM * 2.2;
  const wasApproaching = Boolean(!alreadyRotatingAwayPreDet && (wasActivelyApproaching || withinChokeEngagement));

  // Compute segment speeds and detect continuous UNBLOCKED halted duration near (but outside) hazard center
  let haltedDuration = 0;
  let maxHaltStartSec = null;
  let maxHaltEndSec = null;
  let curHaltStart = null;
  let totalPathM = 0;
  let minDistAfterFirst = first.dist_m;
  let enteredRadius = false;
  let firstEnterIdx = -1;
  const enterThresholdU = isSmoke ? smokeRadiusU * 0.92 : (isMolotov ? moloRadiusU * 0.92 : effectRadiusM * UNITS_PER_METER * 0.9);

  for (let i = 0; i < postSamples.length; i++) {
    const cur = postSamples[i];
    if (cur.dist_m < minDistAfterFirst) minDistAfterFirst = cur.dist_m;
    if (!cur.wall_blocked && cur.dist_u <= enterThresholdU) {
      if (!enteredRadius) firstEnterIdx = i;
      enteredRadius = true;
    }

    if (i === 0) continue;
    const prev = postSamples[i - 1];
    const dt = (cur.tick - prev.tick) / tickRate;
    if (dt <= 0) continue;
    const segDistU = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    totalPathM += segDistU / UNITS_PER_METER;
    const speedU = segDistU / dt;
    const midDistM = (cur.dist_m + prev.dist_m) / 2;

    if (!cur.wall_blocked && !prev.wall_blocked && speedU <= haltSpeedU && midDistM >= effectRadiusM * 0.65 && midDistM <= nearbyRadiusM) {
      if (curHaltStart === null) curHaltStart = Math.max(0, prev.tSec);
      const segDur = cur.tSec - curHaltStart;
      if (segDur > haltedDuration) {
        haltedDuration = segDur;
        maxHaltStartSec = curHaltStart;
        maxHaltEndSec = cur.tSec;
      }
    } else {
      curHaltStart = null;
    }
  }

  // Push-through check for smoke: entered inside radius AND exited opposite side (dot product < -0.2)
  // or moved substantially across the smoke interior.
  let pushedThroughSmoke = isSmoke ? false : null;
  if (isSmoke && enteredRadius && firstEnterIdx >= 0) {
    const entryRef = postSamples[Math.max(0, firstEnterIdx - 1)];
    const vxIn = entryRef.x - centerPt.x;
    const vyIn = entryRef.y - centerPt.y;
    for (let i = firstEnterIdx + 1; i < postSamples.length; i++) {
      const p = postSamples[i];
      const vxOut = p.x - centerPt.x;
      const vyOut = p.y - centerPt.y;
      const lenIn = Math.hypot(vxIn, vyIn);
      const lenOut = Math.hypot(vxOut, vyOut);
      if (lenIn >= 40 && lenOut >= smokeRadiusU * 0.65) {
        const dot = (vxIn * vxOut + vyIn * vyOut) / (lenIn * lenOut);
        if (dot <= -0.2) {
          pushedThroughSmoke = true;
          break;
        }
      }
    }
    if (!pushedThroughSmoke && last.tick > postSamples[firstEnterIdx].tick) {
      const travelAfterEnterU = Math.hypot(last.x - postSamples[firstEnterIdx].x, last.y - postSamples[firstEnterIdx].y);
      if (travelAfterEnterU >= smokeRadiusU * 1.15 && last.dist_u >= smokeRadiusU * 0.5) {
        pushedThroughSmoke = true;
      }
    }
  }

  const enteredFire = isMolotov ? enteredRadius : null;

  const engagedForRetreat = Boolean(
    hadUnblockedEarly &&
    !alreadyRotatingAwayPreDet &&
    (wasActivelyApproaching || first.dist_m <= effectRadiusM * 2.2)
  );
  const retreated = Boolean(
    !pushedThroughSmoke &&
    engagedForRetreat && (
      netDeltaM >= retreatDeltaM ||
      (maxRetreatFromMinM >= retreatDeltaM * 1.15 && last.dist_m > first.dist_m + 1.0)
    )
  );

  // Reroute check: enemy moved significantly while steering away (>= rerouteAngleDeg) from direct line to utility center
  // without retreating straight back and without pushing through the utility center.
  const moveVx = last.x - first.x;
  const moveVy = last.y - first.y;
  const netMoveM = Math.hypot(moveVx, moveVy) / UNITS_PER_METER;
  const toUtilVx = centerPt.x - first.x;
  const toUtilVy = centerPt.y - first.y;
  const steerAngle = angleBetweenVectorsDeg(moveVx, moveVy, toUtilVx, toUtilVy);
  const movedLaterally = steerAngle !== null && steerAngle >= rerouteAngleDeg && steerAngle <= 155;
  const rerouted = Boolean(
    !pushedThroughSmoke &&
    !enteredRadius &&
    !first.wall_blocked &&
    !alreadyRotatingAwayPreDet &&
    wasApproaching &&
    (netMoveM >= rerouteMinMoveM || totalPathM >= rerouteMinMoveM * 1.2) &&
    movedLaterally &&
    last.dist_m >= effectRadiusM * 0.9
  );

  const halted = Boolean(
    !pushedThroughSmoke &&
    !wasPreCamping &&
    !alreadyRotatingAwayPreDet &&
    wasApproaching &&
    haltedDuration >= haltDurationSec &&
    minPostDistM >= effectRadiusM * 0.55
  );

  let delaySec = null;
  const haltDelay = (halted && maxHaltEndSec !== null && maxHaltStartSec !== null)
    ? (maxHaltEndSec - maxHaltStartSec)
    : 0;
  const evadeDelay = (retreated || rerouted)
    ? Math.min(context.windowSec, Math.max(0, last.tSec - Math.max(0, first.tSec)))
    : 0;
  const bestDelay = Math.max(haltDelay, evadeDelay);
  if (bestDelay > 0) {
    delaySec = roundTo(bestDelay, 2);
  }

  return {
    was_approaching: wasApproaching,
    was_pre_camping: wasPreCamping,
    min_dist_m: roundTo(minPostDistM, 2),
    start_dist_m: roundTo(first.dist_m, 2),
    end_dist_m: roundTo(last.dist_m, 2),
    net_delta_m: roundTo(netDeltaM, 2),
    halted,
    retreated,
    rerouted,
    pushed_through_smoke: pushedThroughSmoke,
    entered_fire: enteredFire,
    delay_sec: delaySec,
    steer_angle_deg: steerAngle !== null ? roundTo(steerAngle, 1) : null,
    sample_count: postSamples.length,
    span_sec: roundTo(Math.max(0, last.tSec - Math.max(0, first.tSec)), 2),
  };
}

/**
 * Analyzes the 5–8s post-detonation behavioral window for a single Smoke or Molotov/Inc throw.
 */
export function analyzeUtilityBehaviorWindow({
  mapName,
  utilityThrow,
  snapshots = null,
  playerTicks = null,
  snapshotsByPlayer = null,
  trackIndex = null,
  playerSides = null,
  tickRate = 64,
  windowSec = DEFAULT_BEHAVIOR_WINDOW_SEC,
  options = {},
} = {}) {
  const normMap = normalizeMapName(mapName);
  const clampedWindow = clampWindowSec(windowSec);
  const utilityType = normalizeUtilityFamily(
    utilityThrow?.utility_type ?? utilityThrow?.weapon ?? utilityThrow?.type
  );
  const isSmoke = utilityType === 'smokegrenade';
  const isMolotov = utilityType === 'molotov_inc';

  const landPos =
    utilityThrow?.end_position ||
    utilityThrow?.detonate_position ||
    utilityThrow?.landing_position ||
    utilityThrow?.position ||
    null;

  const centerPt = (normMap && landPos)
    ? toRadarPointWithLevel(normMap, landPos, { space: options.space || 'auto' })
    : null;

  const tactics = normMap ? loadMapTactics(normMap) : null;
  const choke = (normMap && centerPt && tactics)
    ? findNearestChokePoint(normMap, centerPt, { space: 'radar', tactics, maxExtraPx: 14 })
    : null;
  const blockedSightlines = (normMap && centerPt && tactics && isSmoke)
    ? isSmokeBlockingSightline(normMap, centerPt, { space: 'radar', tactics })
    : [];

  if (!isSmoke && !isMolotov) {
    return emptyInsufficientResult({ utilityType, windowSec: clampedWindow, choke, blockedSightlines, reason: 'unsupported_utility_type' });
  }
  if (!normMap || !centerPt) {
    return emptyInsufficientResult({ utilityType, windowSec: clampedWindow, choke, blockedSightlines, reason: 'missing_landing_position' });
  }
  if (utilityThrow?.popped_midair === true) {
    return emptyInsufficientResult({ utilityType, windowSec: clampedWindow, choke, blockedSightlines, reason: 'popped_midair' });
  }
  if (centerPt.level === null) {
    return emptyInsufficientResult({ utilityType, windowSec: clampedWindow, choke, blockedSightlines, reason: 'missing_z_level' });
  }

  const rate = finiteOrNull(tickRate);
  if (rate === null || rate <= 0) {
    return emptyInsufficientResult({ utilityType, windowSec: clampedWindow, choke, blockedSightlines, reason: 'invalid_tick_rate' });
  }

  const detonateTick = finiteOrNull(
    utilityThrow?.bloom_tick ?? utilityThrow?.detonate_tick ?? utilityThrow?.end_tick ?? utilityThrow?.start_tick
  );
  if (detonateTick === null) {
    return emptyInsufficientResult({ utilityType, windowSec: clampedWindow, choke, blockedSightlines, reason: 'missing_detonate_tick' });
  }

  const tracks = trackIndex instanceof Map
    ? trackIndex
    : buildPlayerTrackIndex({ snapshots, playerTicks, snapshotsByPlayer, playerSides });

  if (tracks.size === 0) {
    return emptyInsufficientResult({ utilityType, windowSec: clampedWindow, choke, blockedSightlines, reason: 'no_snapshots' });
  }

  const throwerId = utilityThrow?.player_id ?? utilityThrow?.thrower_id ?? utilityThrow?.steamid ?? null;
  const throwerSide = normalizeSide(
    utilityThrow?.side ?? utilityThrow?.team ?? utilityThrow?.thrower_side ??
    (throwerId !== null ? playerSides?.get?.(String(throwerId)) ?? playerSides?.[String(throwerId)] : null)
  );
  const enemySide = oppositeSide(throwerSide);
  if (!enemySide) {
    return emptyInsufficientResult({ utilityType, windowSec: clampedWindow, choke, blockedSightlines, reason: 'missing_thrower_side' });
  }

  const preBehaviorStartTick = detonateTick - Math.round(3.5 * rate);
  const corePreStartTick = detonateTick - Math.round(1.0 * rate);
  const windowEndTick = detonateTick + Math.round(clampedWindow * rate);
  const postWipeEndTick = detonateTick + Math.round(4.0 * rate);
  const smokeRadiusU = finiteOrNull(options.smokeRadiusU ?? utilityThrow?.radius_u) ?? DEFAULT_SMOKE_RADIUS_U;
  const moloRadiusU = finiteOrNull(options.moloRadiusU ?? utilityThrow?.radius_u) ?? DEFAULT_MOLOTOV_RADIUS_U;
  const effectRadiusM = (isSmoke ? smokeRadiusU : moloRadiusU) / UNITS_PER_METER;
  const nearbyRadiusM = finiteOrNull(options.nearbyRadiusM) ?? DEFAULT_NEARBY_RADIUS_M;
  const allowRampDz = Boolean(options.allowRampDz);

  const evalContext = {
    tickRate: rate,
    detonateTick,
    windowSec: clampedWindow,
    effectRadiusM,
    nearbyRadiusM,
    haltSpeedU: finiteOrNull(options.haltSpeedU) ?? DEFAULT_HALT_SPEED_U,
    haltDurationSec: finiteOrNull(options.haltDurationSec) ?? DEFAULT_HALT_DURATION_SEC,
    retreatDeltaM: finiteOrNull(options.retreatDeltaM) ?? DEFAULT_RETREAT_DELTA_M,
    rerouteAngleDeg: finiteOrNull(options.rerouteAngleDeg) ?? DEFAULT_REROUTE_ANGLE_DEG,
    rerouteMinMoveM: finiteOrNull(options.rerouteMinMoveM) ?? DEFAULT_REROUTE_MIN_MOVE_M,
    minSamplesPerEnemy: Math.max(2, Math.floor(finiteOrNull(options.minSamplesPerEnemy) ?? DEFAULT_MIN_SAMPLES_PER_ENEMY)),
    isSmoke,
    isMolotov,
    smokeRadiusU,
    moloRadiusU,
    allowRampDz,
  };

  let totalWindowSamples = 0;
  let maxSpanSec = 0;
  const perEnemy = [];
  const enemyTicksSet = new Set();

  // Thrower-side wipe & zone-loss tracking inside [detonateTick - 0.5s, detonateTick + 4s]
  let throwerObservedCount = 0;
  let throwerKilledInWindow = 0;
  let throwerZoneDefendersKilled = 0;
  let throwerAlivePost4s = 0;
  let throwerZoneAlivePost4s = 0;
  let enemyAlivePost4s = 0;

  for (const [pid, rows] of tracks.entries()) {
    const winRows = [];
    const throwerRows = [];
    let isEnemy = false;
    let isThrowerAlly = false;
    for (const r of rows) {
      if (r.tick < preBehaviorStartTick || r.tick > windowEndTick) continue;
      if (r.side === enemySide) {
        isEnemy = true;
        if (r.alive) {
          winRows.push(r);
          if (r.tick >= corePreStartTick) {
            enemyTicksSet.add(r.tick);
          }
        }
      } else if (r.side === throwerSide && r.tick >= detonateTick - Math.round(0.5 * rate) && r.tick <= postWipeEndTick) {
        isThrowerAlly = true;
        throwerRows.push(r);
      }
    }

    if (isThrowerAlly && throwerRows.length > 0) {
      throwerObservedCount += 1;
      const nearDet = throwerRows.filter((r) => r.tick <= detonateTick + Math.round(0.5 * rate));
      const laterWindow = throwerRows.filter((r) => r.tick > detonateTick);
      const tailWindow = throwerRows.filter((r) => r.tick >= detonateTick + Math.round(2.0 * rate));
      const wasAliveAtDet = nearDet.some((r) => r.alive);
      const deadRow = laterWindow.find((r) => r.alive === false);
      if (deadRow && wasAliveAtDet) {
        throwerKilledInWindow += 1;
        const zoneAnchor = nearDet.find((r) => r.alive) || deadRow;
        const dZone = computeSameDeckDistance(normMap, centerPt, zoneAnchor, { allowRampDz });
        if (dZone.same_deck && dZone.distance_m !== null && dZone.distance_m <= nearbyRadiusM) {
          throwerZoneDefendersKilled += 1;
        }
      }
      const tailRef = tailWindow.length > 0 ? tailWindow[tailWindow.length - 1] : throwerRows[throwerRows.length - 1];
      if (tailRef && tailRef.alive) {
        throwerAlivePost4s += 1;
        const dTail = computeSameDeckDistance(normMap, centerPt, tailRef, { allowRampDz });
        if (dTail.same_deck && dTail.distance_m !== null && dTail.distance_m <= nearbyRadiusM) {
          throwerZoneAlivePost4s += 1;
        }
      }
    }

    if (!isEnemy || winRows.length === 0) continue;
    const enemyTail = winRows.find((r) => r.tick >= detonateTick + Math.round(1.5 * rate) && r.tick <= postWipeEndTick);
    if (enemyTail) enemyAlivePost4s += 1;

    totalWindowSamples += winRows.filter((r) => r.tick >= corePreStartTick).length;
    const outcome = evaluateSingleEnemyTrack(normMap, centerPt, winRows, evalContext);
    if (!outcome) continue;
    if (outcome.span_sec > maxSpanSec) maxSpanSec = outcome.span_sec;
    perEnemy.push({ player_id: pid, ...outcome });
  }

  // Also check if we have ANY enemy samples across the window (even far away) to distinguish
  // "genuinely empty area" vs "missing snapshot coverage altogether".
  if (enemyTicksSet.size < evalContext.minSamplesPerEnemy) {
    return emptyInsufficientResult({ utilityType, windowSec: clampedWindow, choke, blockedSightlines, reason: 'insufficient_window_samples' });
  }

  const explicitPostWipeNoise = utilityThrow?.throw_snapshot?.is_post_wipe_noise === true
    || utilityThrow?.is_post_wipe_noise === true;
  const anyEnemyOverrun = perEnemy.some((e) => e.pushed_through_smoke === true || e.min_dist_m <= effectRadiusM * 1.5);
  const trackPostWipeOverrun = Boolean(
    throwerObservedCount >= 2 && (
      (throwerKilledInWindow >= 2 && throwerAlivePost4s <= 1 && enemyAlivePost4s >= 2) ||
      (throwerZoneDefendersKilled >= 2 && throwerZoneAlivePost4s === 0 && anyEnemyOverrun)
    )
  );
  const postWipeSuppressed = explicitPostWipeNoise || trackPostWipeOverrun;

  if (postWipeSuppressed) {
    for (const e of perEnemy) {
      e.halted = false;
      e.retreated = false;
      e.rerouted = false;
      e.delay_sec = null;
    }
  }

  const enemyHalted = !postWipeSuppressed && perEnemy.some((e) => e.halted);
  const enemyRetreated = !postWipeSuppressed && perEnemy.some((e) => e.retreated);
  const enemyRerouted = !postWipeSuppressed && perEnemy.some((e) => e.rerouted);
  const pushedThroughSmoke = isSmoke ? perEnemy.some((e) => e.pushed_through_smoke === true) : null;
  const enteredFire = isMolotov ? perEnemy.some((e) => e.entered_fire === true) : null;

  const affected = perEnemy.filter(
    (e) => e.halted || e.retreated || e.rerouted || e.pushed_through_smoke === true || e.entered_fire === true
  );
  const delays = postWipeSuppressed ? [] : perEnemy.map((e) => e.delay_sec).filter((v) => v !== null && v > 0);
  const pushDelayedSec = delays.length > 0 ? roundTo(Math.max(...delays), 2) : null;

  let confidence = 'low';
  if (!postWipeSuppressed) {
    if (enemyTicksSet.size >= 4 && (maxSpanSec >= 4.0 || perEnemy.length === 0)) {
      confidence = 'high';
    } else if (enemyTicksSet.size >= 2 && (maxSpanSec >= 2.0 || perEnemy.length === 0)) {
      confidence = 'medium';
    }
  }

  return {
    utility_type: utilityType,
    supported_for_window: true,
    has_positional_evidence: true,
    insufficient_reason: null,
    confidence,
    window_sec: clampedWindow,
    choke_id: choke?.id ?? null,
    choke_name: choke?.name ?? null,
    blocked_sightline_ids: blockedSightlines.map((s) => s.id),
    enemy_nearby_count: perEnemy.length,
    enemies_approaching_count: perEnemy.filter((e) => e.was_approaching).length,
    enemy_halted: enemyHalted,
    enemy_retreated: enemyRetreated,
    enemy_rerouted: enemyRerouted,
    push_delayed_sec: pushDelayedSec,
    pushed_through_smoke: pushedThroughSmoke,
    entered_fire: enteredFire,
    is_post_wipe_noise: postWipeSuppressed,
    suppression_reason: postWipeSuppressed ? 'post_wipe_noise' : null,
    enemy_ids_affected: affected.map((e) => e.player_id),
    sample_count: totalWindowSamples,
    per_enemy: perEnemy,
  };
}

/**
 * Batch analyzes all Smoke and Molotov/Inc throws in a round sharing a single indexed snapshot map.
 */
export function analyzeRoundUtilityWindows({
  mapName,
  utilityThrows = [],
  snapshots = null,
  playerTicks = null,
  snapshotsByPlayer = null,
  playerSides = null,
  tickRate = 64,
  windowSec = DEFAULT_BEHAVIOR_WINDOW_SEC,
  options = {},
} = {}) {
  const trackIndex = buildPlayerTrackIndex({ snapshots, playerTicks, snapshotsByPlayer, playerSides });
  const results = new Map();
  for (const ut of (utilityThrows || [])) {
    if (!ut || typeof ut !== 'object') continue;
    const family = normalizeUtilityFamily(ut.utility_type ?? ut.weapon ?? ut.type);
    if (family !== 'smokegrenade' && family !== 'molotov_inc') continue;
    const id = ut.throw_id ?? ut.id ?? `${family}:${ut.detonate_tick ?? ut.throw_tick ?? results.size}`;
    results.set(String(id), analyzeUtilityBehaviorWindow({
      mapName,
      utilityThrow: ut,
      trackIndex,
      playerSides,
      tickRate,
      windowSec,
      options,
    }));
  }
  return results;
}

// ---------------------------------------------------------------------------
// Action 3.2.2 — Death Teammate Support Context
// ---------------------------------------------------------------------------

function pickNearestTrackSample(rows, targetTick, maxDeltaTicks) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  let best = null;
  let bestDelta = Infinity;
  for (const r of rows) {
    const delta = Math.abs(r.tick - targetTick);
    if (delta <= maxDeltaTicks && delta < bestDelta) {
      best = r;
      bestDelta = delta;
    }
  }
  return best;
}

function emptyDeathSupportResult(reason, { isTraded = false, aliveTeammatesCount = null } = {}) {
  const forcedSolo = aliveTeammatesCount === 0;
  return {
    has_positional_evidence: false,
    insufficient_reason: reason,
    confidence: 'none',
    alive_teammates_count: aliveTeammatesCount,
    same_deck_teammates_count: null,
    teammate_nearest_id: null,
    teammate_nearest_m: null,
    teammate_nearest_callout: null,
    teammate_nearest_path_m: null,
    teammate_trade_travel_sec: null,
    teammates_within_trade_m: null,
    tradeable_window: forcedSolo ? false : null,
    crossfire_support: forcedSolo ? false : null,
    crossfire_teammate_ids: [],
    nearby_teammate_ids: [],
    support_teammate_context: [],
    smoke_blocked_support: false,
    wall_blocked_support: false,
    path_blocked_support: false,
    is_clutch_forced_solo: forcedSolo,
    support_classification: isTraded ? 'traded' : (forcedSolo ? 'clutch_solo' : 'unknown'),
  };
}

/**
 * Computes teammate spacing, tradeable window and crossfire support at the moment of a death.
 * Strictly deck-aware: teammates directly above/below on Nuke/Train/Vertigo are NEVER treated
 * as close/tradeable support. Missing positional data stays explicitly null.
 */
export function analyzeDeathSupportContext({
  mapName,
  deathEvent,
  teammates = null,
  activeSmokes = [],
  snapshots = null,
  playerTicks = null,
  snapshotsByPlayer = null,
  trackIndex = null,
  playerSides = null,
  tickRate = 64,
  options = {},
} = {}) {
  const isTraded = Boolean(deathEvent?.is_traded ?? deathEvent?.traded);
  const normMap = normalizeMapName(mapName);
  if (!normMap) {
    return emptyDeathSupportResult('unsupported_map', { isTraded });
  }

  const victimId = deathEvent?.victim_id ?? deathEvent?.victim_steamid ?? deathEvent?.player_id ?? null;
  const victimSide = normalizeSide(
    deathEvent?.victim_side ?? deathEvent?.side ??
    (victimId !== null ? playerSides?.get?.(String(victimId)) ?? playerSides?.[String(victimId)] : null)
  );
  const victimRawPos = deathEvent?.victim_position || deathEvent?.position || null;
  const attackerRawPos = deathEvent?.attacker_position || null;
  const rate = finiteOrNull(tickRate) ?? 64;
  const deathTick = finiteOrNull(deathEvent?.tick);
  const maxDeltaTicks = Math.max(0, Math.round((finiteOrNull(options.maxTickDeltaSec) ?? DEFAULT_DEATH_TICK_TOLERANCE_SEC) * rate));

  const tradeRadiusM = finiteOrNull(options.tradeableRadiusM) ?? DEFAULT_TRADEABLE_RADIUS_M;
  const crossfireRadiusM = finiteOrNull(options.crossfireRadiusM) ?? DEFAULT_CROSSFIRE_RADIUS_M;
  const supportRadiusM = finiteOrNull(options.supportRadiusM) ?? 25.0;
  const crossfireMinAngleDeg = finiteOrNull(options.crossfireMinAngleDeg) ?? DEFAULT_CROSSFIRE_MIN_ANGLE_DEG;
  const allowRampDz = Boolean(options.allowRampDz);

  // Build candidate teammate list either from explicit teammates array or track index
  let mateCandidates = null;
  if (Array.isArray(teammates)) {
    mateCandidates = teammates.filter((m) => {
      if (!m || typeof m !== 'object') return false;
      const mid = m.player_id ?? m.steamid ?? m.id ?? null;
      if (victimId !== null && mid !== null && String(mid) === String(victimId)) return false;
      if (m.alive === false || m.is_alive === false) return false;
      const mSide = normalizeSide(m.side);
      if (victimSide && mSide && mSide !== victimSide) return false;
      return true;
    });
  } else {
    const tracks = trackIndex instanceof Map
      ? trackIndex
      : buildPlayerTrackIndex({ snapshots, playerTicks, snapshotsByPlayer, playerSides });
    if (tracks.size > 0 && deathTick !== null && victimSide) {
      mateCandidates = [];
      for (const [pid, rows] of tracks.entries()) {
        if (victimId !== null && String(pid) === String(victimId)) continue;
        const near = pickNearestTrackSample(rows, deathTick, maxDeltaTicks);
        if (!near || !near.alive) continue;
        if (near.side !== victimSide) continue;
        mateCandidates.push({
          player_id: pid,
          side: near.side,
          alive: true,
          x: near.x,
          y: near.y,
          z: near.z,
          radar_x: near.radar_x,
          radar_y: near.radar_y,
          level: near.level,
        });
      }
    }
  }

  // Explicit forced-solo (clutch 1vX with 0 alive teammates) even if victim coords are sparse
  const declaredAliveTeammates = finiteOrNull(deathEvent?.alive_teammates_count);
  const aliveTeammatesCount = mateCandidates !== null
    ? mateCandidates.length
    : (declaredAliveTeammates !== null ? Math.max(0, Math.floor(declaredAliveTeammates)) : null);

  if (aliveTeammatesCount === 0) {
    return emptyDeathSupportResult(null, { isTraded, aliveTeammatesCount: 0 });
  }

  const victimPt = victimRawPos ? toRadarPointWithLevel(normMap, victimRawPos, { space: options.space || 'auto' }) : null;
  if (!victimPt) {
    return emptyDeathSupportResult('missing_victim_position', { isTraded, aliveTeammatesCount });
  }
  if (victimPt.level === null) {
    return emptyDeathSupportResult('missing_z_level', { isTraded, aliveTeammatesCount });
  }
  if (mateCandidates === null) {
    return emptyDeathSupportResult('no_teammate_snapshots', { isTraded, aliveTeammatesCount });
  }

  const attackerPt = attackerRawPos ? toRadarPointWithLevel(normMap, attackerRawPos, { space: options.space || 'auto' }) : null;
  const smokes = Array.isArray(activeSmokes) ? activeSmokes : [];

  const nearestMate = findNearestSameDeckTeammate(normMap, victimPt, mateCandidates, {
    requireAlive: true,
    allowRampDz,
  });

  const navAvailable = hasNavGrid(normMap);
  const tradePathMaxM = finiteOrNull(options.tradePathMaxM) ?? DEFAULT_TRADE_PATH_MAX_M;
  const tradeTravelMaxSec = finiteOrNull(options.tradeTravelMaxSec) ?? DEFAULT_TRADE_TRAVEL_MAX_SEC;
  const combatSpeedUPerS = finiteOrNull(options.combatSpeedUPerS) ?? DEFAULT_COMBAT_SPEED_U_PER_S;

  let nearestMatePt = null;
  let nearestMateCallout = null;
  let nearestMateNav = null;
  if (nearestMate?.teammate) {
    nearestMatePt = toRadarPointWithLevel(normMap, nearestMate.teammate, { space: options.space || 'auto' });
    if (nearestMatePt && Number.isFinite(nearestMatePt.x) && Number.isFinite(nearestMatePt.y)) {
      nearestMateCallout = resolveAreaCallout(normMap, nearestMatePt.x, nearestMatePt.y, nearestMatePt.z) || null;
    }
    if (navAvailable && nearestMatePt && nearestMatePt.level !== null) {
      nearestMateNav = computeWalkablePath(normMap, nearestMatePt, victimPt, {
        space: 'radar',
        speedUPerS: combatSpeedUPerS,
        maxExpansions: options.maxNavExpansions,
      });
    }
  }

  let sameDeckCount = 0;
  let tradeableCount = 0;
  let smokeBlockedSupport = false;
  let wallBlockedSupport = false;
  let pathBlockedSupport = false;
  const crossfireMateIds = [];
  const nearbyMates = [];
  const supportMateEntries = [];

  for (const mate of mateCandidates) {
    const dVictim = computeSameDeckDistance(normMap, victimPt, mate, { allowRampDz });
    if (!dVictim.same_deck || dVictim.distance_m === null) continue;
    sameDeckCount += 1;

    const matePt = toRadarPointWithLevel(normMap, mate, { space: options.space || 'auto' });
    const mateIdStr = String(mate.player_id ?? mate.steamid ?? mate.id ?? '');
    const isNearestObj = Boolean(nearestMate?.teammate && (
      mate === nearestMate.teammate ||
      (mate.player_id != null && String(mate.player_id) === String(nearestMate.player_id))
    ));
    let mateNavForEntry = isNearestObj ? nearestMateNav : null;
    const wallBlockedVictim = Boolean(matePt && isSegmentBlockedByWall(normMap, matePt, victimPt, {
      level: victimPt.level,
      kind: 'sight',
      space: 'auto',
    }));

    if (dVictim.distance_m <= tradeRadiusM) {
      if (wallBlockedVictim) {
        wallBlockedSupport = true;
      } else if (navAvailable && matePt && matePt.level !== null) {
        const mateNav = (isNearestObj && nearestMateNav)
          ? nearestMateNav
          : computeWalkablePath(normMap, matePt, victimPt, {
            space: 'radar',
            speedUPerS: combatSpeedUPerS,
            maxExpansions: options.maxNavExpansions,
          });
        mateNavForEntry = mateNav;
        const pathFeasible = !mateNav.available
          || (
            mateNav.reachable === true
            && mateNav.path_m !== null
            && mateNav.path_m <= tradePathMaxM
            && (mateNav.travel_sec === null || mateNav.travel_sec <= tradeTravelMaxSec)
          );
        if (!pathFeasible) {
          pathBlockedSupport = true;
        } else {
          tradeableCount += 1;
        }
      } else {
        tradeableCount += 1;
      }
    }
    if (dVictim.distance_m <= supportRadiusM && mateIdStr) {
      nearbyMates.push({ id: mateIdStr, distance_m: dVictim.distance_m });
      const entryCallout = isNearestObj
        ? nearestMateCallout
        : (matePt && Number.isFinite(matePt.x) && Number.isFinite(matePt.y)
          ? (resolveAreaCallout(normMap, matePt.x, matePt.y, matePt.z) || null)
          : null);
      const entryPathM = (mateNavForEntry?.available && mateNavForEntry.reachable)
        ? mateNavForEntry.path_m
        : null;
      const entryTravelSec = (mateNavForEntry?.available && mateNavForEntry.reachable)
        ? mateNavForEntry.travel_sec
        : null;
      supportMateEntries.push({
        player_id: mateIdStr,
        distance_m: dVictim.distance_m,
        path_m: entryPathM,
        travel_sec: entryTravelSec,
        level: matePt?.level ?? victimPt.level ?? null,
        callout: entryCallout,
      });
    }

    if (!attackerPt || attackerPt.level === null) continue;
    const dAttacker = computeSameDeckDistance(normMap, attackerPt, mate, { allowRampDz });
    if (!dAttacker.same_deck || dAttacker.distance_m === null || dAttacker.distance_m > crossfireRadiusM) {
      continue;
    }

    if (!matePt) continue;

    // Crossfire geometry: teammate either forms a genuine angle (>=25 deg) onto the attacker
    // OR is closely stacked behind/beside the victim (<=7m) for an instant trade shot.
    const avx = victimPt.x - attackerPt.x;
    const avy = victimPt.y - attackerPt.y;
    const amx = matePt.x - attackerPt.x;
    const amy = matePt.y - attackerPt.y;
    const sepAngle = angleBetweenVectorsDeg(avx, avy, amx, amy);
    const hasAngleOrStack = (sepAngle !== null && sepAngle >= crossfireMinAngleDeg) || dVictim.distance_m <= 7.0;
    if (!hasAngleOrStack) continue;

    const wallBlocked = isSegmentBlockedByWall(normMap, matePt, attackerPt, {
      level: victimPt.level,
      kind: 'sight',
      space: 'auto',
    });
    const smokeBlocked = smokes.some((sm) => {
      const smCenter = sm?.center || sm?.position || sm;
      return isSegmentObscuredBySmoke(normMap, matePt, attackerPt, smCenter, {
        allowRampDz,
        smokeSpace: options.smokeSpace || options.space || 'auto',
      });
    });

    if (wallBlocked) {
      wallBlockedSupport = true;
    } else if (smokeBlocked) {
      smokeBlockedSupport = true;
    } else {
      crossfireMateIds.push(String(mate.player_id ?? mate.steamid ?? mate.id ?? crossfireMateIds.length));
    }
  }

  const nearbyTeammateIds = nearbyMates
    .sort((a, b) => a.distance_m - b.distance_m)
    .slice(0, 4)
    .map((m) => m.id);
  const supportTeammateContext = supportMateEntries
    .sort((a, b) => a.distance_m - b.distance_m)
    .slice(0, 4);

  const tradeableWindow = tradeableCount > 0;
  const crossfireSupport = (attackerPt && attackerPt.level !== null)
    ? crossfireMateIds.length > 0
    : null;

  let classification = 'isolated_untradeable';
  if (isTraded) classification = 'traded';
  else if (crossfireSupport === true) classification = 'crossfire_supported';
  else if (tradeableWindow) classification = 'tradeable';

  const confidence = (attackerPt && attackerPt.level !== null && sameDeckCount === mateCandidates.length)
    ? 'high'
    : 'medium';

  const nearestMatePathM = (nearestMateNav?.available && nearestMateNav.reachable)
    ? nearestMateNav.path_m
    : null;
  const nearestMateTravelSec = (nearestMateNav?.available && nearestMateNav.reachable)
    ? nearestMateNav.travel_sec
    : null;

  return {
    has_positional_evidence: true,
    insufficient_reason: null,
    confidence,
    alive_teammates_count: mateCandidates.length,
    same_deck_teammates_count: sameDeckCount,
    teammate_nearest_id: nearestMate?.player_id != null ? String(nearestMate.player_id) : null,
    teammate_nearest_m: nearestMate?.distance_m ?? null,
    teammate_nearest_callout: nearestMateCallout,
    teammate_nearest_path_m: nearestMatePathM,
    teammate_trade_travel_sec: nearestMateTravelSec,
    teammates_within_trade_m: tradeableCount,
    tradeable_window: tradeableWindow,
    crossfire_support: crossfireSupport,
    crossfire_teammate_ids: crossfireMateIds,
    nearby_teammate_ids: nearbyTeammateIds,
    support_teammate_context: supportTeammateContext,
    smoke_blocked_support: smokeBlockedSupport,
    wall_blocked_support: wallBlockedSupport,
    path_blocked_support: pathBlockedSupport,
    is_clutch_forced_solo: false,
    support_classification: classification,
  };
}

/**
 * Batch analyzes death support context across all kill/death events in a round.
 */
export function analyzeRoundDeathContexts({
  mapName,
  deaths = [],
  activeSmokes = [],
  snapshots = null,
  playerTicks = null,
  snapshotsByPlayer = null,
  playerSides = null,
  tickRate = 64,
  options = {},
} = {}) {
  const trackIndex = buildPlayerTrackIndex({ snapshots, playerTicks, snapshotsByPlayer, playerSides });
  const results = [];
  for (const d of (deaths || [])) {
    if (!d || typeof d !== 'object') continue;
    const deathTick = finiteOrNull(d.tick) ?? 0;
    const liveSmokes = (activeSmokes || []).filter((sm) => {
      if (!sm || typeof sm !== 'object') return false;
      const startT = finiteOrNull(sm.bloom_tick ?? sm.detonate_tick ?? sm.start_tick);
      const endT = finiteOrNull(sm.end_tick ?? sm.expire_tick);
      if (startT !== null && deathTick < startT) return false;
      if (endT !== null && deathTick > endT) return false;
      return true;
    });
    results.push({
      death_id: d.event_id ?? d.id ?? `${d.victim_id ?? d.victim_steamid ?? 'v'}:${deathTick}`,
      tick: deathTick,
      victim_id: d.victim_id ?? d.victim_steamid ?? null,
      ...analyzeDeathSupportContext({
        mapName,
        deathEvent: d,
        activeSmokes: liveSmokes,
        trackIndex,
        playerSides,
        tickRate,
        options,
      }),
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Action 3.2.3 — Rotation Lag & Retake Timing vs C4 Timer
// ---------------------------------------------------------------------------

function normalizeSite(rawSite) {
  if (rawSite === null || rawSite === undefined) return null;
  const s = String(rawSite).trim().toUpperCase();
  if (s === 'A' || s === 'A SITE' || s === 'BOMBSITE_A' || s === 'BOMBSITE A' || s === 'SITE A') return 'A';
  if (s === 'B' || s === 'B SITE' || s === 'BOMBSITE_B' || s === 'BOMBSITE B' || s === 'SITE B') return 'B';
  return null;
}

function resolveDefaultSitePoint(tactics, site) {
  if (!tactics || !site) return null;
  const lane = (tactics.retake_lanes || []).find((l) => l.site === site && Array.isArray(l.waypoints) && l.waypoints.length > 0);
  if (lane) {
    const wp = lane.waypoints[lane.waypoints.length - 1];
    return { radar_x: wp.x, radar_y: wp.y, level: lane.level };
  }
  const ent = (tactics.bombsite_entrances || []).find((e) => e.site === site && e.entry_point);
  if (ent) {
    return { radar_x: ent.entry_point.x, radar_y: ent.entry_point.y, level: ent.level };
  }
  return null;
}

function matchNearestRetakeLane(tactics, mapName, startPt, site) {
  if (!tactics || !startPt || !site) return null;
  let best = null;
  let bestPx = Infinity;
  for (const lane of (tactics.retake_lanes || [])) {
    if (lane.site !== site || !Array.isArray(lane.waypoints) || lane.waypoints.length === 0) continue;
    if (lane.level !== 'shared' && startPt.level !== null && lane.level !== startPt.level) continue;
    const wp0 = lane.waypoints[0];
    const distPx = Math.hypot(startPt.radar_x - wp0.x, startPt.radar_y - wp0.y);
    if (distPx < bestPx) {
      bestPx = distPx;
      best = lane;
    }
  }
  return best && bestPx <= 180 ? best : null;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function emptyRotationResult(reason, { targetSite = null, triggerKind = 'plant', triggerTick = null, plantTick = null, c4TimerSec = DEFAULT_C4_TIMER_SEC } = {}) {
  return {
    has_positional_evidence: false,
    insufficient_reason: reason,
    confidence: 'none',
    target_site: targetSite,
    trigger_kind: triggerKind,
    trigger_tick: triggerTick,
    plant_tick: plantTick,
    c4_timer_sec: c4TimerSec,
    defenders_tracked: 0,
    already_on_site_count: 0,
    off_site_defenders_count: 0,
    rotators_count: 0,
    non_rotators_count: 0,
    rotation_lag_sec: null,
    min_rotation_lag_sec: null,
    avg_rotation_lag_sec: null,
    retake_arrival_sec: null,
    c4_remaining_at_arrival_sec: null,
    defuse_feasible_at_arrival: null,
    retake_timing_label: 'unknown',
    per_defender: [],
  };
}

/**
 * Analyzes defender rotation lag (rotation_lag_sec) and retake arrival timing
 * relative to the CS2 C4 timer after bomb plant or bomb-spotted trigger.
 */
export function analyzeRotationAndRetakeTiming({
  mapName,
  triggerTick = null,
  plantTick = null,
  bombSpottedTick = null,
  targetSite = null,
  targetPosition = null,
  defendingSide = 'CT',
  c4TimerSec = DEFAULT_C4_TIMER_SEC,
  ctHasKit = null,
  snapshots = null,
  playerTicks = null,
  snapshotsByPlayer = null,
  trackIndex = null,
  playerSides = null,
  tickRate = 64,
  options = {},
} = {}) {
  const normMap = normalizeMapName(mapName);
  const timerSec = finiteOrNull(c4TimerSec) ?? DEFAULT_C4_TIMER_SEC;
  const site = normalizeSite(targetSite);
  const rawPlantTick = finiteOrNull(plantTick);
  const rawSpottedTick = finiteOrNull(bombSpottedTick);
  const effTriggerTick = finiteOrNull(triggerTick) ?? rawSpottedTick ?? rawPlantTick;
  const triggerKind = (rawSpottedTick !== null && effTriggerTick === rawSpottedTick && rawSpottedTick !== rawPlantTick)
    ? 'bomb_spotted'
    : 'plant';
  const effPlantTick = rawPlantTick ?? (triggerKind === 'plant' ? effTriggerTick : null);

  if (!normMap) {
    return emptyRotationResult('unsupported_map', { targetSite: site, triggerKind, triggerTick: effTriggerTick, plantTick: effPlantTick, c4TimerSec: timerSec });
  }
  const rate = finiteOrNull(tickRate);
  if (rate === null || rate <= 0) {
    return emptyRotationResult('invalid_tick_rate', { targetSite: site, triggerKind, triggerTick: effTriggerTick, plantTick: effPlantTick, c4TimerSec: timerSec });
  }
  if (effTriggerTick === null) {
    return emptyRotationResult('missing_trigger_tick', { targetSite: site, triggerKind, triggerTick: null, plantTick: effPlantTick, c4TimerSec: timerSec });
  }

  const tactics = loadMapTactics(normMap);
  const targetPt = targetPosition
    ? toRadarPointWithLevel(normMap, targetPosition, { space: options.space || 'auto' })
    : (resolveDefaultSitePoint(tactics, site)
      ? toRadarPointWithLevel(normMap, resolveDefaultSitePoint(tactics, site), { space: 'radar' })
      : null);

  if (!targetPt) {
    return emptyRotationResult('missing_target_position', { targetSite: site, triggerKind, triggerTick: effTriggerTick, plantTick: effPlantTick, c4TimerSec: timerSec });
  }
  if (targetPt.level === null) {
    return emptyRotationResult('missing_z_level', { targetSite: site, triggerKind, triggerTick: effTriggerTick, plantTick: effPlantTick, c4TimerSec: timerSec });
  }

  const tracks = trackIndex instanceof Map
    ? trackIndex
    : buildPlayerTrackIndex({ snapshots, playerTicks, snapshotsByPlayer, playerSides });
  if (tracks.size === 0) {
    return emptyRotationResult('no_snapshots', { targetSite: site, triggerKind, triggerTick: effTriggerTick, plantTick: effPlantTick, c4TimerSec: timerSec });
  }

  const defSide = normalizeSide(defendingSide) || 'CT';
  const observeSec = finiteOrNull(options.observeWindowSec) ?? DEFAULT_ROTATE_OBSERVE_WINDOW_SEC;
  const moveTriggerM = finiteOrNull(options.rotateMoveTriggerM) ?? DEFAULT_ROTATE_MOVE_TRIGGER_M;
  const arrivalM = finiteOrNull(options.siteArrivalM) ?? DEFAULT_SITE_ARRIVAL_M;
  const runSpeedU = finiteOrNull(options.runSpeedUPerS) ?? DEFAULT_CT_RUN_SPEED_U_PER_S;
  const allowRampDz = Boolean(options.allowRampDz);
  const windowEndTick = effTriggerTick + Math.round(observeSec * rate);
  const preGraceTicks = Math.round(1.0 * rate);
  const defuseReqSec = ctHasKit === true
    ? DEFAULT_DEFUSE_WITH_KIT_SEC
    : (ctHasKit === false ? DEFAULT_DEFUSE_NO_KIT_SEC : DEFAULT_DEFUSE_NO_KIT_SEC);

  const perDefender = [];
  let alreadyOnSite = 0;
  let offSiteCount = 0;
  const lagValues = [];
  const arrivalTimes = [];
  const etaRemainingList = [];

  for (const [pid, rows] of tracks.entries()) {
    const winRows = rows.filter(
      (r) => r.side === defSide && r.alive && r.tick >= effTriggerTick - preGraceTicks && r.tick <= windowEndTick
    );
    if (winRows.length === 0) continue;

    // Pick baseline closest to triggerTick (preferring tick >= effTriggerTick - 0.5s)
    let baseIdx = 0;
    let bestBaseDelta = Infinity;
    for (let i = 0; i < winRows.length; i++) {
      const delta = Math.abs(winRows[i].tick - effTriggerTick);
      if (delta < bestBaseDelta) {
        bestBaseDelta = delta;
        baseIdx = i;
      }
    }
    const baseRow = winRows[baseIdx];
    const basePt = toRadarPointWithLevel(normMap, baseRow);
    if (!basePt) continue;

    const baseDist = computeSameDeckDistance(normMap, targetPt, baseRow, { allowRampDz });
    const startDistM = baseDist.same_deck
      ? baseDist.distance_m
      : (baseDist.dz_u !== null
        ? roundTo(Math.hypot(basePt.x - targetPt.x, basePt.y - targetPt.y) / UNITS_PER_METER, 2)
        : null);
    if (startDistM === null) continue;

    const isOnSite = baseDist.same_deck && baseDist.distance_m <= arrivalM;
    const matchedLane = matchNearestRetakeLane(tactics, normMap, basePt, site);

    if (isOnSite) {
      alreadyOnSite += 1;
      perDefender.push({
        player_id: pid,
        start_dist_m: startDistM,
        already_on_site: true,
        started_rotating: false,
        rotation_lag_sec: 0,
        arrived: true,
        arrival_sec: 0,
        estimated_eta_sec: 0,
        c4_remaining_at_eta_sec: effPlantTick !== null ? roundTo(timerSec - (effTriggerTick - effPlantTick) / rate, 2) : null,
        matched_lane_id: matchedLane?.id ?? null,
      });
      continue;
    }

    offSiteCount += 1;
    const postRows = winRows.slice(baseIdx + 1);
    let startedRotating = false;
    let rotationLagSec = null;
    let arrived = false;
    let arrivalSec = null;
    let minPostDistM = startDistM;

    for (const r of postRows) {
      const d = computeSameDeckDistance(normMap, targetPt, r, { allowRampDz });
      const rp = toRadarPointWithLevel(normMap, r);
      if (!rp) continue;
      const curDistM = d.same_deck
        ? d.distance_m
        : roundTo(Math.hypot(rp.x - targetPt.x, rp.y - targetPt.y) / UNITS_PER_METER, 2);
      if (curDistM !== null && curDistM < minPostDistM) minPostDistM = curDistM;

      const tSinceTrigger = Math.max(0, (r.tick - effTriggerTick) / rate);
      if (!startedRotating && curDistM !== null && startDistM - curDistM >= moveTriggerM) {
        startedRotating = true;
        rotationLagSec = roundTo(tSinceTrigger, 2);
      }
      if (!arrived && d.same_deck && d.distance_m !== null && d.distance_m <= arrivalM) {
        arrived = true;
        arrivalSec = roundTo(tSinceTrigger, 2);
        if (!startedRotating) {
          startedRotating = true;
          rotationLagSec = roundTo(tSinceTrigger, 2);
        }
      }
    }

    // Estimate ETA from lane travel time if matched, otherwise straight-line run speed
    const distU = Math.max(0, startDistM * UNITS_PER_METER - arrivalM * UNITS_PER_METER);
    const estEtaSec = roundTo(
      matchedLane?.avg_travel_sec != null
        ? Number(matchedLane.avg_travel_sec)
        : (runSpeedU > 0 ? distU / runSpeedU : 0),
      2
    );
    const elapsedAtTrigger = effPlantTick !== null ? Math.max(0, (effTriggerTick - effPlantTick) / rate) : null;
    const c4AtEta = (elapsedAtTrigger !== null && estEtaSec !== null)
      ? roundTo(timerSec - elapsedAtTrigger - estEtaSec - (rotationLagSec ?? 0), 2)
      : null;

    if (startedRotating && rotationLagSec !== null) lagValues.push(rotationLagSec);
    if (arrived && arrivalSec !== null) arrivalTimes.push(arrivalSec);
    if (c4AtEta !== null) etaRemainingList.push(c4AtEta);

    perDefender.push({
      player_id: pid,
      start_dist_m: startDistM,
      already_on_site: false,
      started_rotating: startedRotating,
      rotation_lag_sec: rotationLagSec,
      arrived,
      arrival_sec: arrivalSec,
      estimated_eta_sec: estEtaSec,
      c4_remaining_at_eta_sec: c4AtEta,
      matched_lane_id: matchedLane?.id ?? null,
    });
  }

  if (perDefender.length === 0) {
    return emptyRotationResult('no_defenders_found', { targetSite: site, triggerKind, triggerTick: effTriggerTick, plantTick: effPlantTick, c4TimerSec: timerSec });
  }

  const rotatorsCount = lagValues.length;
  const nonRotatorsCount = Math.max(0, offSiteCount - rotatorsCount);
  const medLag = lagValues.length > 0 ? roundTo(median(lagValues), 2) : null;
  const minLag = lagValues.length > 0 ? roundTo(Math.min(...lagValues), 2) : null;
  const avgLag = lagValues.length > 0 ? roundTo(lagValues.reduce((a, b) => a + b, 0) / lagValues.length, 2) : null;
  const earliestArrival = arrivalTimes.length > 0 ? roundTo(Math.min(...arrivalTimes), 2) : null;

  let c4RemainingAtArrival = null;
  if (effPlantTick !== null && earliestArrival !== null) {
    const arrivalTick = effTriggerTick + earliestArrival * rate;
    c4RemainingAtArrival = roundTo(timerSec - (arrivalTick - effPlantTick) / rate, 2);
  } else if (etaRemainingList.length > 0 && rotatorsCount > 0) {
    c4RemainingAtArrival = roundTo(Math.max(...etaRemainingList), 2);
  }

  const defuseFeasible = c4RemainingAtArrival !== null
    ? c4RemainingAtArrival >= defuseReqSec
    : null;

  let timingLabel = 'on_time_retake';
  if (offSiteCount === 0 && alreadyOnSite > 0) {
    timingLabel = 'already_on_site';
  } else if (rotatorsCount === 0) {
    timingLabel = 'no_rotation_save';
  } else if (c4RemainingAtArrival !== null && c4RemainingAtArrival < defuseReqSec) {
    timingLabel = 'impossible_c4_window';
  } else if (minLag !== null && minLag <= 2.5 && (defuseFeasible === true || defuseFeasible === null)) {
    timingLabel = 'fast_retake';
  } else if (medLag !== null && medLag > 5.0) {
    timingLabel = 'late_retake';
  }

  const confidence = perDefender.length >= 2 && (earliestArrival !== null || rotatorsCount > 0 || offSiteCount > 0)
    ? 'high'
    : 'medium';

  return {
    has_positional_evidence: true,
    insufficient_reason: null,
    confidence,
    target_site: site,
    trigger_kind: triggerKind,
    trigger_tick: effTriggerTick,
    plant_tick: effPlantTick,
    c4_timer_sec: timerSec,
    defenders_tracked: perDefender.length,
    already_on_site_count: alreadyOnSite,
    off_site_defenders_count: offSiteCount,
    rotators_count: rotatorsCount,
    non_rotators_count: nonRotatorsCount,
    rotation_lag_sec: medLag,
    min_rotation_lag_sec: minLag,
    avg_rotation_lag_sec: avgLag,
    retake_arrival_sec: earliestArrival,
    c4_remaining_at_arrival_sec: c4RemainingAtArrival,
    defuse_feasible_at_arrival: defuseFeasible,
    retake_timing_label: timingLabel,
    per_defender: perDefender,
  };
}
