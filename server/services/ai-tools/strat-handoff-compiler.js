/* MatchMind CS2 — Server-Side Deterministic Strat Handoff Compiler (v8.0+)
 * (/server/services/ai-tools/strat-handoff-compiler.js)
 *
 * Bridges direct UI triggers ("Open on Strat Board" from Round Review / Mistakes,
 * 2D Radar Events, and 2D Replay Critical Pause Card) through the exact v8.0
 * server compilation pipeline (`strat-compiler.js` + `spatial-validator.js` +
 * `scene-grounding.js` + `Nav-Grid` + `A*`) deterministically — with zero Gemini calls,
 * zero user quota usage, strict [0..1024] bounds, and solo/club isolation.
 */

import {
  computeWalkablePath,
  snapRadarPointToWalkable,
} from '../../../demo-extractor/tactical_nav.mjs';
import { resolveCalloutAnchor } from './callout-catalog.js';
import { scrubClubLeaksInValue } from './ownership-guard.js';
import {
  STRAT_COMPILER_VERSION,
  applyDeltaPatchToFrozenScene,
  compileStratDiagramToolCall,
  enrichCompiledSuggestedScene,
  resolveBeforeSceneForStrat,
} from './strat-compiler.js';

export const STRAT_HANDOFF_COMPILER_VERSION = '1.1.0';

const DEFAULT_FALLBACK_CALLOUTS = Object.freeze({
  mirage: 'Mid',
  inferno: 'Mid',
  dust2: 'Mid',
  nuke: 'Ramp',
  ancient: 'Mid',
  anubis: 'Mid',
  overpass: 'A Site',
  vertigo: 'A Ramp',
  train: 'A Site',
});

const CANDIDATE_ANGLES_DEG = [0, 45, -45, 90, -90, 135, -135, 180];

function clampRadar(val, fallback = 512) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(16, Math.min(1008, Math.round(n * 10) / 10));
}

function cleanStr(val, maxLen = 240) {
  if (typeof val !== 'string') return '';
  let out = '';
  for (let i = 0; i < val.length; i += 1) {
    const code = val.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) out += val[i];
  }
  return out.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function normalizeLevelStr(raw) {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return s === 'lower' ? 'lower' : 'upper';
}

function normalizeSideStr(raw, fallback = 'T') {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (s === 'CT') return 'CT';
  if (s === 'T') return 'T';
  return fallback === 'CT' ? 'CT' : 'T';
}

function snapWalkableSafe(mapName, x, y, level, maxRadiusPx = 120) {
  const cx = clampRadar(x);
  const cy = clampRadar(y);
  if (!mapName) return { x: cx, y: cy, level };
  const snapped = snapRadarPointToWalkable(
    mapName,
    { x: cx, y: cy, level },
    { maxRadiusPx }
  );
  if (snapped?.ok) {
    return {
      x: clampRadar(snapped.x),
      y: clampRadar(snapped.y),
      level: snapped.level || level,
    };
  }
  return null;
}

function pickWalkableTargetNear(mapName, originPt, prefDx, prefDy, level, radiusList = [90, 72, 110, 54]) {
  const len = Math.hypot(prefDx, prefDy);
  const baseAngle = len > 0.01 ? Math.atan2(prefDy, prefDx) : 0;

  for (const dist of radiusList) {
    for (const degOff of CANDIDATE_ANGLES_DEG) {
      const ang = baseAngle + (degOff * Math.PI) / 180;
      const candX = clampRadar(originPt.x + Math.cos(ang) * dist);
      const candY = clampRadar(originPt.y + Math.sin(ang) * dist);
      const snapped = snapWalkableSafe(mapName, candX, candY, level, 44);
      if (!snapped) continue;
      if (Math.hypot(snapped.x - originPt.x, snapped.y - originPt.y) < 28) continue;
      if (mapName) {
        const pathRes = computeWalkablePath(
          mapName,
          { x: originPt.x, y: originPt.y, level },
          { x: snapped.x, y: snapped.y, level: snapped.level || level },
          { maxExpansions: 8000 }
        );
        if (!pathRes || (pathRes.available && pathRes.reachable === false)) continue;
      }
      return snapped;
    }
  }
  return null;
}

function buildContextualSummaries({
  locale = 'fa',
  mistakeCode = '',
  criticalMomentKind = '',
  verdictPolarity = '',
  callout = '',
  mapSlug = 'mirage',
  side = 'T',
  title = '',
  problemSummary = '',
  correctionSummary = '',
  expectedOutcome = '',
}) {
  const isFa = locale === 'fa';
  const code = String(mistakeCode || '').trim().toUpperCase();
  const kind = String(criticalMomentKind || '').trim().toLowerCase();
  const isPositive = verdictPolarity === 'positive' || kind === 'good_play';
  const zoneTxt = callout || (isFa ? 'این ناحیه' : 'this zone');
  const mapTxt = mapSlug ? mapSlug.charAt(0).toUpperCase() + mapSlug.slice(1) : 'Map';

  let problem = cleanStr(problemSummary, 240);
  let correction = cleanStr(correctionSummary, 240);
  let outcome = cleanStr(expectedOutcome, 240);

  if (!problem) {
    if (isPositive) {
      problem = isFa
        ? `صحنهٔ موفق در ${zoneTxt} روی ${mapTxt} که باعث برتری راند شد.`
        : `Impactful play in ${zoneTxt} on ${mapTxt} that swung the round.`;
    } else if (code === 'FATAL_TEAM_FLASH') {
      problem = isFa
        ? `فلش انداخته‌شده در ${zoneTxt} روی خط دید هم‌تیمی افتاد و دید تیم را قطع کرد.`
        : `Flashbang in ${zoneTxt} blinded an advancing teammate's angle.`;
    } else if (code === 'UNTRADED_EARLY_DEATH' || code === 'UNTRADED_ISOLATED_DEATH') {
      problem = isFa
        ? `درگیری انفرادی در ${zoneTxt} بدون پوشش ترید هم‌تیمی منجر به حذف زودهنگام شد.`
        : `Isolated duel in ${zoneTxt} without teammate trade coverage led to an untraded death.`;
    } else if (code === 'MISSED_TRADE_OPPORTUNITY') {
      problem = isFa
        ? `فاصله یا زاویهٔ پوشش با هم‌تیمی در ${zoneTxt} برای ترید سریع کافی نبود.`
        : `Spacing and angle from ${zoneTxt} prevented an immediate trade refrag.`;
    } else if (code === 'EXPOSED_BOMB_PLANT') {
      problem = isFa
        ? `کاشت بمب در ${zoneTxt} بدون پوشش زاویهٔ باز یا اسموک محافظ انجام شد.`
        : `Bomb plant in ${zoneTxt} remained exposed without protective cover or smoke.`;
    } else if (code === 'WASTED_UTILITY_CLUSTER' || code === 'CAUGHT_WITH_UTILITY' || kind === 'utility_fail') {
      problem = isFa
        ? `یوتیلیتی در ${zoneTxt} بدون نتیجهٔ تاکتیکی یا زیر فشار دشمن مصرف/از دست رفت.`
        : `Utility in ${zoneTxt} was spent without impact or caught under enemy pressure.`;
    } else {
      problem = cleanStr(title, 180) || (isFa
        ? `جای‌گیری باز در ${zoneTxt} (${side}) روی ${mapTxt} ریسک حذف بدون ترید ایجاد کرد.`
        : `Exposed ${side} positioning near ${zoneTxt} on ${mapTxt} created an untraded duel risk.`);
    }
  }

  if (!correction) {
    if (isPositive) {
      correction = isFa
        ? `حفظ مسیر حرکت، تایمینگ کاور و زاویهٔ کنترل‌شده در ${zoneTxt} برای تکرار این اجرا.`
        : `Preserve the pathing, cover timing, and disciplined angle in ${zoneTxt} to replicate this play.`;
    } else if (code === 'FATAL_TEAM_FLASH') {
      correction = isFa
        ? `تغییر جای‌گیری به زاویهٔ امن و پرتاب پاپ‌فلش پشت سر هم‌تیمی پیش از پیک.`
        : `Step into cover first and pop-flash behind teammate's sightline before peeking ${zoneTxt}.`;
    } else {
      correction = isFa
        ? `عقب‌نشینی یک گام به کاور نزدیک، نگه داشتن آف‌انگل و هماهنگی با نزدیک‌ترین هم‌تیمی برای ترید.`
        : `Reposition one step into cover, hold a disciplined crossfire angle, and align teammate trade spacing.`;
    }
  }

  if (!outcome) {
    outcome = isPositive
      ? (isFa ? 'تکرار کنترل فضا و حفظ برتری عددی راند' : 'Repeatable space control and round advantage')
      : (isFa ? 'حذف مرگ بدون ترید و کنترل ایمن‌تر زاویهٔ درگیری' : 'Eliminate untraded deaths and secure safer duel control');
  }

  return { problemSummary: problem, correctionSummary: correction, expectedOutcome: outcome };
}

function resolveUtilityToThrow(focusInventory, mistakeCode, criticalMomentKind) {
  const code = String(mistakeCode || '').trim().toUpperCase();
  const kind = String(criticalMomentKind || '').trim().toLowerCase();
  const inv = focusInventory && typeof focusInventory === 'object' ? focusInventory : null;
  if (!inv || (inv.source !== 'snapshot' && inv.source !== 'kill_snapshot')) return null;

  const canSmoke = Boolean(inv.has_smoke);
  const canFlash = Number(inv.has_flash || 0) > 0;
  const canMolotov = Boolean(inv.has_molotov);

  if (code === 'FATAL_TEAM_FLASH' && canFlash) return 'flash';
  if (kind === 'utility_fail') {
    if (canSmoke) return 'smoke';
    if (canFlash) return 'flash';
    if (canMolotov) return 'molotov';
    return null;
  }
  if (canSmoke) return 'smoke';
  if (canFlash) return 'flash';
  if (canMolotov) return 'molotov';
  return null;
}

export function synthesizeSemanticActionsFromScene({
  mapInfo,
  groundedBefore,
  effectiveLevel,
  side,
  mistakeCode = '',
  criticalMomentKind = '',
  callout = '',
  locale = 'fa',
}) {
  const isFa = locale === 'fa';
  const mapName = mapInfo?.mapName || null;
  const mapSlug = mapInfo?.mapSlug || 'mirage';
  const players = Array.isArray(groundedBefore?.players) ? groundedBefore.players : [];
  const oppSide = side === 'CT' ? 'T' : 'CT';

  const focusPlayer =
    (groundedBefore?.focusPlayer && groundedBefore.focusPlayer.side === side
      ? groundedBefore.focusPlayer
      : null) ||
    players.find((p) => p.isFocus) ||
    players.find((p) => p.side === side) ||
    players[0] ||
    null;

  const focusSlot = focusPlayer?.slotLabel || `${side}1`;
  const focusSide = normalizeSideStr(focusPlayer?.side || side, side);
  const enemySide = focusSide === 'CT' ? 'T' : 'CT';

  const calloutAnchor =
    (callout ? resolveCalloutAnchor(mapSlug, callout, effectiveLevel) : null) ||
    (focusPlayer?.callout ? resolveCalloutAnchor(mapSlug, focusPlayer.callout, effectiveLevel) : null) ||
    resolveCalloutAnchor(mapSlug, DEFAULT_FALLBACK_CALLOUTS[mapSlug] || 'Mid', effectiveLevel) ||
    null;

  const rawStartX = focusPlayer?.radarX ?? calloutAnchor?.radarX ?? 512;
  const rawStartY = focusPlayer?.radarY ?? calloutAnchor?.radarY ?? 512;
  const rawStartLvl = normalizeLevelStr(focusPlayer?.level || effectiveLevel);
  const snappedStart = snapWalkableSafe(mapName, rawStartX, rawStartY, rawStartLvl, 160) || {
    x: clampRadar(rawStartX),
    y: clampRadar(rawStartY),
    level: rawStartLvl,
  };

  // Nearest teammate on same side & nearest opponent
  let nearestMate = null;
  let nearestMateDist = Infinity;
  let nearestEnemy = null;
  let nearestEnemyDist = Infinity;
  for (const p of players) {
    if (!p || p === focusPlayer) continue;
    if (normalizeLevelStr(p.level) !== snappedStart.level) continue;
    const d = Math.hypot(p.radarX - snappedStart.x, p.radarY - snappedStart.y);
    if (p.side === focusSide && d > 10 && d < nearestMateDist) {
      nearestMateDist = d;
      nearestMate = p;
    } else if (p.side === enemySide && d > 10 && d < nearestEnemyDist) {
      nearestEnemyDist = d;
      nearestEnemy = p;
    }
  }

  // v8.2 Action 8.2.9 — Never invent blind center-of-map movement or aim vectors
  // when a grounded scene has no known opponent threat (nearestEnemy === null).
  if (groundedBefore?.available && !nearestEnemy) {
    return [];
  }

  let prefDx = null;
  let prefDy = null;
  if (nearestEnemy && nearestEnemyDist >= 16) {
    prefDx = (snappedStart.x - nearestEnemy.radarX) / nearestEnemyDist;
    prefDy = (snappedStart.y - nearestEnemy.radarY) / nearestEnemyDist;
    if (nearestMate && nearestMateDist >= 20) {
      prefDx = prefDx * 0.7 + ((nearestMate.radarX - snappedStart.x) / nearestMateDist) * 0.3;
      prefDy = prefDy * 0.7 + ((nearestMate.radarY - snappedStart.y) / nearestMateDist) * 0.3;
    }
  } else if (nearestMate && nearestMateDist >= 20) {
    prefDx = (nearestMate.radarX - snappedStart.x) / nearestMateDist;
    prefDy = (nearestMate.radarY - snappedStart.y) / nearestMateDist;
  }

  if (prefDx === null || prefDy === null) {
    return [];
  }

  const moveTarget = pickWalkableTargetNear(mapName, snappedStart, prefDx, prefDy, snappedStart.level);
  const holdOrigin = moveTarget || snappedStart;

  // Determine aim target for hold_angle (at least 36px away from holdOrigin)
  let aimX = null;
  let aimY = null;
  if (nearestEnemy && Math.hypot(nearestEnemy.radarX - holdOrigin.x, nearestEnemy.radarY - holdOrigin.y) >= 36) {
    aimX = clampRadar(nearestEnemy.radarX);
    aimY = clampRadar(nearestEnemy.radarY);
  } else if (
    calloutAnchor &&
    Math.hypot(calloutAnchor.radarX - holdOrigin.x, calloutAnchor.radarY - holdOrigin.y) >= 36
  ) {
    aimX = clampRadar(calloutAnchor.radarX);
    aimY = clampRadar(calloutAnchor.radarY);
  } else if (moveTarget && Math.hypot(snappedStart.x - holdOrigin.x, snappedStart.y - holdOrigin.y) >= 28) {
    aimX = clampRadar(snappedStart.x - prefDx * 60);
    aimY = clampRadar(snappedStart.y - prefDy * 60);
  }

  const code = String(mistakeCode || '').trim().toUpperCase();
  const actions = [];
  let stepCounter = 1;

  if (moveTarget) {
    actions.push({
      step: stepCounter++,
      kind: 'move_player',
      side: focusSide,
      actorLabel: focusSlot,
      fromX: snappedStart.x,
      fromY: snappedStart.y,
      toX: moveTarget.x,
      toY: moveTarget.y,
      level: snappedStart.level,
      phase: 'phase_1',
      reason: isFa
        ? (code === 'FATAL_TEAM_FLASH'
          ? `تغییر جای‌گیری ${focusSlot} به کاور ایمن پیش از فلش و پیک`
          : `حرکت اصلاحی ${focusSlot} به کاور ایمن‌تر و خروج از زاویهٔ باز`)
        : (code === 'FATAL_TEAM_FLASH'
          ? `Reposition ${focusSlot} to safe cover before flashing and peeking`
          : `Corrective move for ${focusSlot} to tighter cover off the exposed angle`),
    });
  }

  const hasValidAim = aimX !== null && aimY !== null && Math.hypot(aimX - holdOrigin.x, aimY - holdOrigin.y) >= 20;
  if (hasValidAim) {
    const holdAction = {
      step: stepCounter++,
      kind: 'hold_angle',
      side: focusSide,
      actorLabel: focusSlot,
      atX: holdOrigin.x,
      atY: holdOrigin.y,
      aimAtX: aimX,
      aimAtY: aimY,
      fovDeg: 45,
      level: holdOrigin.level || snappedStart.level,
      phase: moveTarget ? 'phase_2' : 'phase_1',
      reason: isFa
        ? `نگه‌داشتن آف‌انگل منظم روی مسیر درگیری برای جلوگیری از پیک بدون کاور`
        : `Hold disciplined off-angle over the threat lane instead of dry-peeking`,
    };
    if (nearestEnemy && (nearestEnemy.slotLabel || nearestEnemy.playerId)) {
      holdAction.targetActorId = String(nearestEnemy.slotLabel || nearestEnemy.playerId);
    }
    actions.push(holdAction);
  }

  const utilKind = resolveUtilityToThrow(groundedBefore?.focusInventory || null, code, criticalMomentKind);
  if (utilKind && hasValidAim) {
    let utilToX = clampRadar((holdOrigin.x + aimX) * 0.5);
    let utilToY = clampRadar((holdOrigin.y + aimY) * 0.5);
    if (utilKind === 'flash') {
      const dx = aimX - holdOrigin.x;
      const dy = aimY - holdOrigin.y;
      const d = Math.hypot(dx, dy) || 1;
      utilToX = clampRadar(holdOrigin.x + (dx / d) * 65 - (dy / d) * 35);
      utilToY = clampRadar(holdOrigin.y + (dy / d) * 65 + (dx / d) * 35);
    } else if (utilKind === 'smoke' && mapName) {
      const snappedUtil = snapWalkableSafe(mapName, utilToX, utilToY, holdOrigin.level || snappedStart.level, 80);
      if (snappedUtil) {
        utilToX = snappedUtil.x;
        utilToY = snappedUtil.y;
      }
    }
    if (Math.hypot(utilToX - holdOrigin.x, utilToY - holdOrigin.y) >= 20) {
      actions.push({
        step: stepCounter++,
        kind: 'throw_utility',
        side: focusSide,
        actorLabel: focusSlot,
        grenade: utilKind,
        throwStyle: 'standard',
        fromX: holdOrigin.x,
        fromY: holdOrigin.y,
        toX: utilToX,
        toY: utilToY,
        level: holdOrigin.level || snappedStart.level,
        phase: 'phase_2',
        reason: isFa
          ? (utilKind === 'flash'
            ? `پاپ‌فلش ایمن بدون کور کردن هم‌تیمی برای ایجاد برتری دوئل`
            : utilKind === 'molotov'
              ? `مولوتف کنترلی برای کند کردن فشار حریف و خرید زمان`
              : `اسموک کاور برای بستن خط دید خطرناک و ایمن‌سازی پوزیشن`)
          : (utilKind === 'flash'
            ? `Pop-flash off-angle without blinding teammates to win the duel`
            : utilKind === 'molotov'
              ? `Delaying molotov to slow enemy push and stabilize timing`
              : `Cover smoke to block the exposed sightline and secure position`),
      });
    }
  }

  // Optional teammate trade/crossfire adjustment if nearby teammate is present
  if (nearestMate && nearestMateDist >= 30 && nearestMateDist <= 340) {
    const snappedMate = snapWalkableSafe(mapName, nearestMate.radarX, nearestMate.radarY, snappedStart.level, 80);
    const mateOrigin = snappedMate || { x: clampRadar(nearestMate.radarX), y: clampRadar(nearestMate.radarY), level: snappedStart.level };
    const mateTarget = pickWalkableTargetNear(
      mapName,
      mateOrigin,
      holdOrigin.x - mateOrigin.x,
      holdOrigin.y - mateOrigin.y,
      snappedStart.level,
      [76, 56]
    );
    if (mateTarget) {
      actions.push({
        step: stepCounter++,
        kind: 'move_player',
        side: focusSide,
        actorLabel: nearestMate.slotLabel,
        fromX: mateOrigin.x,
        fromY: mateOrigin.y,
        toX: mateTarget.x,
        toY: mateTarget.y,
        level: snappedStart.level,
        phase: 'phase_3',
        reason: isFa
          ? `تنظیم زاویهٔ ${nearestMate.slotLabel} برای ترید فوری و کراس‌فایر دوطرفه`
          : `Step ${nearestMate.slotLabel} into trade distance for immediate crossfire support`,
      });
    }
  }

  return actions;
}

/**
 * Deterministically compiles any direct Strat Board handoff request through
 * the full v8.0 strat-compiler pipeline (`Before`/`After`, `Nav-Grid`, `A*`,
 * `coaching_summary`, `grounding_report`, strict solo/club isolation).
 */
export function synthesizeAndCompileStratHandoff({
  payload = {},
  coachSceneContext = null,
  deepDoc = null,
  overviewDoc = null,
  incidentFrame = null,
  deltaPatch = null,
  frozenOnlyWhenNoPatch = false,
  scope = 'solo',
  locale = 'fa',
  dynamicClubTerms = [],
  nowIso = null,
} = {}) {
  const safePayload = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const safeScope = scope === 'club' ? 'club' : 'solo';
  const safeLocale = locale === 'en' ? 'en' : 'fa';

  const reqMap = cleanStr(safePayload.mapSlug || safePayload.map || safePayload.mapName || coachSceneContext?.mapName || '', 48);
  const reqLevel = safePayload.level || safePayload.sourceAnchor?.level || coachSceneContext?.level || null;
  const reqSourceAnchor =
    safePayload.sourceAnchor && typeof safePayload.sourceAnchor === 'object'
      ? { ...safePayload.sourceAnchor }
      : {
          ...(coachSceneContext?.matchId ? { matchId: coachSceneContext.matchId } : {}),
          ...(coachSceneContext?.roundNumber != null ? { roundNumber: coachSceneContext.roundNumber } : {}),
          ...(coachSceneContext?.tick != null ? { tick: coachSceneContext.tick } : {}),
          ...(coachSceneContext?.sec != null ? { sec: coachSceneContext.sec } : {}),
          ...(coachSceneContext?.criticalMomentId ? { criticalMomentId: coachSceneContext.criticalMomentId } : {}),
          ...(coachSceneContext?.focusPlayerId ? { focusPlayerId: coachSceneContext.focusPlayerId } : {}),
          ...(coachSceneContext?.callout ? { callout: coachSceneContext.callout } : {}),
          ...(coachSceneContext?.source_page ? { source_page: coachSceneContext.source_page } : {}),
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
  });

  const resolvedSide = normalizeSideStr(
    safePayload.side ||
      preResolve.groundedBefore?.focusPlayer?.side ||
      coachSceneContext?.sceneSnapshot?.focusPlayer?.side ||
      'T',
    'T'
  );
  const resolvedCallout = cleanStr(
    safePayload.callout || reqSourceAnchor.callout || coachSceneContext?.callout || preResolve.groundedBefore?.focusPlayer?.callout || '',
    60
  );
  const mistakeCode = cleanStr(safePayload.mistakeCode || coachSceneContext?.mistakeCode || '', 64);
  const criticalMomentKind = cleanStr(safePayload.criticalMomentKind || '', 48);
  const verdictPolarity = cleanStr(safePayload.verdictPolarity || coachSceneContext?.verdictPolarity || '', 24);
  const title = cleanStr(safePayload.title || '', 96);
  const notes = cleanStr(safePayload.notes || '', 580);

  const summaries = buildContextualSummaries({
    locale: safeLocale,
    mistakeCode,
    criticalMomentKind,
    verdictPolarity,
    callout: resolvedCallout,
    mapSlug: preResolve.mapInfo?.mapSlug || 'mirage',
    side: resolvedSide,
    title,
    problemSummary: safePayload.problemSummary,
    correctionSummary: safePayload.correctionSummary,
    expectedOutcome: safePayload.expectedOutcome,
  });

  const explicitActions = Array.isArray(safePayload.actions) && safePayload.actions.length > 0
    ? safePayload.actions.slice(0, 12)
    : null;
  const effectiveDeltaPatch = deltaPatch && typeof deltaPatch === 'object'
    ? deltaPatch
    : (safePayload.deltaPatch && typeof safePayload.deltaPatch === 'object' ? safePayload.deltaPatch : null);

  const soloPreserveKeys = [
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
  ];

  // v8.2 Action 8.2.9 — Direct Delta Patch path (or explicit frozen-only fallback without AI patch)
  if (effectiveDeltaPatch || (frozenOnlyWhenNoPatch && !explicitActions)) {
    const deltaRes = applyDeltaPatchToFrozenScene({
      groundedBefore: preResolve.groundedBefore,
      deltaPatch: effectiveDeltaPatch,
      mapInfo: preResolve.mapInfo,
      effectiveLevel: preResolve.effectiveLevel,
      anchor: preResolve.anchor || (Object.keys(reqSourceAnchor).length ? reqSourceAnchor : null),
      scope: safeScope,
      locale: safeLocale,
      title: title || `${(preResolve.mapInfo?.mapSlug || 'mirage').toUpperCase()} ${resolvedSide} Frozen Scene`,
      problemSummary: summaries.problemSummary,
      expectedOutcome: summaries.expectedOutcome,
      nowIso,
    });
    let deltaDoc = deltaRes.compiledBoardDoc || null;
    let deltaSummary = deltaRes.coachingSummary || null;
    let deltaReport = deltaRes.groundingReport || null;
    if (safeScope === 'solo') {
      if (deltaDoc) {
        deltaDoc = scrubClubLeaksInValue(deltaDoc, { dynamicClubTerms, includeClubCopy: true, preserveKeys: soloPreserveKeys });
      }
      if (deltaSummary) {
        deltaSummary = scrubClubLeaksInValue(deltaSummary, { dynamicClubTerms, includeClubCopy: true, preserveKeys: soloPreserveKeys });
      }
      if (deltaReport) {
        deltaReport = scrubClubLeaksInValue(deltaReport, { dynamicClubTerms, includeClubCopy: true, preserveKeys: soloPreserveKeys });
      }
    }
    const status = deltaRes.aiPatchStatus === 'unavailable' ? 'ai_patch_unavailable' : deltaRes.aiPatchStatus;
    return {
      ok: Boolean(deltaDoc),
      beforeReady: Boolean(preResolve.groundedBefore?.available),
      aiPatchStatus: deltaRes.aiPatchStatus,
      status,
      strategyChoice: deltaRes.strategyChoice || null,
      compilerVersion: deltaRes.compilerVersion || STRAT_COMPILER_VERSION,
      handoffCompilerVersion: STRAT_HANDOFF_COMPILER_VERSION,
      groundingSource: preResolve.groundedBefore?.grounding_fidelity || 'none',
      compiledBoardDoc: deltaDoc,
      coachingSummary: deltaSummary,
      groundingReport: deltaReport,
      acceptedPatches: deltaRes.acceptedPatches || [],
      warnings: deltaRes.warnings || [],
      rejectedReasons: deltaRes.rejectedReasons || [],
    };
  }

  let actions = explicitActions || synthesizeSemanticActionsFromScene({
    mapInfo: preResolve.mapInfo,
    groundedBefore: preResolve.groundedBefore,
    effectiveLevel: preResolve.effectiveLevel,
    side: resolvedSide,
    mistakeCode,
    criticalMomentKind,
    callout: resolvedCallout,
    locale: safeLocale,
  });

  // v8.2 Action 8.2.9 — If no AI delta patch or explicit actions exist and the grounded
  // scene cannot produce a threat-anchored fix (e.g. nearestEnemy === null), return the
  // frozen Before scene verbatim with status `ai_patch_unavailable` (zero guessed arrows).
  if (!explicitActions && actions.length === 0 && preResolve.groundedBefore?.available) {
    const frozenRes = applyDeltaPatchToFrozenScene({
      groundedBefore: preResolve.groundedBefore,
      deltaPatch: null,
      mapInfo: preResolve.mapInfo,
      effectiveLevel: preResolve.effectiveLevel,
      anchor: preResolve.anchor || (Object.keys(reqSourceAnchor).length ? reqSourceAnchor : null),
      scope: safeScope,
      locale: safeLocale,
      title: title || `${(preResolve.mapInfo?.mapSlug || 'mirage').toUpperCase()} ${resolvedSide} Frozen Scene`,
      problemSummary: summaries.problemSummary,
      expectedOutcome: summaries.expectedOutcome,
      nowIso,
    });
    let frozenDoc = frozenRes.compiledBoardDoc || null;
    let frozenSummary = frozenRes.coachingSummary || null;
    let frozenReport = frozenRes.groundingReport || null;
    if (safeScope === 'solo') {
      if (frozenDoc) {
        frozenDoc = scrubClubLeaksInValue(frozenDoc, { dynamicClubTerms, includeClubCopy: true, preserveKeys: soloPreserveKeys });
      }
      if (frozenSummary) {
        frozenSummary = scrubClubLeaksInValue(frozenSummary, { dynamicClubTerms, includeClubCopy: true, preserveKeys: soloPreserveKeys });
      }
      if (frozenReport) {
        frozenReport = scrubClubLeaksInValue(frozenReport, { dynamicClubTerms, includeClubCopy: true, preserveKeys: soloPreserveKeys });
      }
    }
    return {
      ok: Boolean(frozenDoc),
      beforeReady: true,
      aiPatchStatus: 'unavailable',
      status: 'ai_patch_unavailable',
      strategyChoice: null,
      compilerVersion: frozenRes.compilerVersion || STRAT_COMPILER_VERSION,
      handoffCompilerVersion: STRAT_HANDOFF_COMPILER_VERSION,
      groundingSource: preResolve.groundedBefore?.grounding_fidelity || 'none',
      compiledBoardDoc: frozenDoc,
      coachingSummary: frozenSummary,
      groundingReport: frozenReport,
      acceptedPatches: [],
      warnings: frozenRes.warnings || [],
      rejectedReasons: frozenRes.rejectedReasons || [],
    };
  }

  const compileMode =
    safePayload.mode === 'next_round_template'
      ? 'next_round_template'
      : preResolve.groundedBefore?.available
        ? 'live_snapshot'
        : 'next_round_template';

  const baseToolArgs = {
    mapSlug: preResolve.mapInfo?.mapSlug || reqMap || 'mirage',
    side: resolvedSide,
    level: preResolve.effectiveLevel,
    mode: compileMode,
    title: title || `${(preResolve.mapInfo?.mapSlug || 'mirage').toUpperCase()} ${resolvedSide} Tactical Fix`,
    ...(notes ? { notes } : {}),
    problemSummary: summaries.problemSummary,
    correctionSummary: summaries.correctionSummary,
    expectedOutcome: summaries.expectedOutcome,
    ...(Object.keys(reqSourceAnchor).length ? { sourceAnchor: reqSourceAnchor } : {}),
  };

  let compiled = compileStratDiagramToolCall({
    toolArgs: { ...baseToolArgs, actions },
    deepDoc,
    overviewDoc,
    coachSceneContext,
    scope: safeScope,
    nowIso,
  });

  // Self-heal deterministically if any secondary action was rejected (e.g. inventory mismatch or unreachable move)
  if ((!compiled.ok || !compiled.compiledBoardDoc) && Array.isArray(compiled.rejectedReasons) && compiled.rejectedReasons.length > 0) {
    const failedSteps = new Set(
      compiled.rejectedReasons
        .map((r) => Number(r?.step))
        .filter((n) => Number.isInteger(n) && n > 0)
    );
    const failedIds = new Set(compiled.rejectedReasons.map((r) => String(r?.id || '')).filter(Boolean));
    const filteredActions = actions.filter((a, idx) => {
      const s = Number.isInteger(a.step) ? a.step : idx + 1;
      if (failedSteps.has(s)) return false;
      if (failedIds.has(`act_move_${s}_${idx + 1}`) || failedIds.has(`act_util_${s}_${idx + 1}`) || failedIds.has(`act_hold_${s}_${idx + 1}`)) {
        return false;
      }
      return true;
    });
    const retryActions = filteredActions.length > 0
      ? filteredActions
      : actions.filter((a) => a.kind === 'hold_angle');
    if (retryActions.length > 0) {
      compiled = compileStratDiagramToolCall({
        toolArgs: { ...baseToolArgs, actions: retryActions },
        deepDoc,
        overviewDoc,
        coachSceneContext,
        scope: safeScope,
        nowIso,
      });
    }
  }

  let compiledBoardDoc = compiled.compiledBoardDoc || null;
  let coachingSummary = compiled.coachingSummary || null;
  let groundingReport = compiled.groundingReport || null;

  if (compiledBoardDoc && compiledBoardDoc.layers && Array.isArray(compiledBoardDoc.layers.actual)) {
    compiledBoardDoc = enrichCompiledSuggestedScene(compiledBoardDoc, actions, {
      criticalMomentKind,
    });
  }

  if (safeScope === 'solo') {
    const preserveKeys = [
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
    ];
    if (compiledBoardDoc) {
      compiledBoardDoc = scrubClubLeaksInValue(compiledBoardDoc, {
        dynamicClubTerms,
        includeClubCopy: true,
        preserveKeys,
      });
    }
    if (coachingSummary) {
      coachingSummary = scrubClubLeaksInValue(coachingSummary, {
        dynamicClubTerms,
        includeClubCopy: true,
        preserveKeys,
      });
    }
    if (groundingReport) {
      groundingReport = scrubClubLeaksInValue(groundingReport, {
        dynamicClubTerms,
        includeClubCopy: true,
        preserveKeys,
      });
    }
  }

  return {
    ok: Boolean(compiledBoardDoc),
    status: compiled.status,
    compilerVersion: compiled.compilerVersion || STRAT_COMPILER_VERSION,
    handoffCompilerVersion: STRAT_HANDOFF_COMPILER_VERSION,
    groundingSource: preResolve.groundedBefore?.grounding_fidelity || 'none',
    compiledBoardDoc,
    coachingSummary,
    groundingReport,
    warnings: compiled.warnings || [],
    rejectedReasons: compiled.rejectedReasons || [],
  };
}
