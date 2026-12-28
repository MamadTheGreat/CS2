/* Demo Insights — Deterministic 8-Category Mistake Finder (v4.0 Phase 2 · Action 2.1.2)
 * Zero-AI, null-safe, schema-strict detector producing mistakeRecord objects matching
 * cs2-ai-overview.schema.json and cs2-ai-deep.schema.json (additionalProperties: false).
 *
 * Strictly zero imports so this module creates zero dependency cycles and can run in
 * both server routes and standalone demo-extractor contract tests.
 */

export const MISTAKE_CODES = Object.freeze([
  'CAUGHT_WITH_UTILITY',
  'FATAL_TEAM_FLASH',
  'UNTRADED_EARLY_DEATH',
  'WASTED_UTILITY_CLUSTER',
  'TEAM_DAMAGE_EXCESS',
  'EXPOSED_BOMB_PLANT',
  'LATE_RETAKE_NO_TIME',
  'REPEATED_ZONE_DEATH',
]);

export const MISTAKE_DEFINITIONS = Object.freeze({
  CAUGHT_WITH_UTILITY: Object.freeze({
    severity: 'high',
    category: 'positioning',
    suggestion_key: 'mistakeSuggestCaughtWithUtility',
  }),
  FATAL_TEAM_FLASH: Object.freeze({
    severity: 'high',
    category: 'utility',
    suggestion_key: 'mistakeSuggestFatalTeamFlash',
  }),
  UNTRADED_EARLY_DEATH: Object.freeze({
    severity: 'high',
    category: 'positioning',
    suggestion_key: 'mistakeSuggestUntradedEarlyDeath',
  }),
  WASTED_UTILITY_CLUSTER: Object.freeze({
    severity: 'medium',
    category: 'utility',
    suggestion_key: 'mistakeSuggestWastedUtilityCluster',
  }),
  TEAM_DAMAGE_EXCESS: Object.freeze({
    severity: 'medium',
    category: 'discipline',
    suggestion_key: 'mistakeSuggestTeamDamageExcess',
  }),
  EXPOSED_BOMB_PLANT: Object.freeze({
    severity: 'medium',
    category: 'objective',
    suggestion_key: 'mistakeSuggestExposedBombPlant',
  }),
  LATE_RETAKE_NO_TIME: Object.freeze({
    severity: 'low',
    category: 'timing',
    suggestion_key: 'mistakeSuggestLateRetakeNoTime',
  }),
  REPEATED_ZONE_DEATH: Object.freeze({
    severity: 'medium',
    category: 'positioning',
    suggestion_key: 'mistakeSuggestRepeatedZoneDeath',
  }),
});

export const MISTAKE_THRESHOLDS = Object.freeze({
  caughtUtilityMaxTicks: 32,
  fatalTeamFlashMinSec: 1.5,
  fatalTeamFlashDeathWindowSec: 4.0,
  earlyDeathMaxSec: 20.0,
  tradeWindowSec: 5.0,
  wastedMidairMolotovCount: 2,
  wastedHeOrFlashCount: 3,
  smokeRadiusUnits: 144,
  smokeDurationSec: 18.0,
  exposedPlantSmokeRadiusUnits: 190,
  exposedPlantDeathWindowSec: 2.0,
  teamDamageRoundThreshold: 40,
  teamDamageMatchThreshold: 80,
  bombTimerSec: 40.0,
  defuseKitSec: 5.0,
  defuseNoKitSec: 10.0,
  lateRetakeQuietWindowSec: 5.0,
  repeatedZoneMinDeaths: 3,
  repeatedZoneMaxWinPct: 25,
});

const SEVERITY_ORDER = Object.freeze({ high: 0, medium: 1, low: 2 });

const UTILITY_OR_KNIFE_TOKENS = Object.freeze([
  'knife',
  'bayonet',
  'karambit',
  'daggers',
  'fists',
  'melee',
  'flashbang',
  'smokegrenade',
  'smoke',
  'hegrenade',
  'molotov',
  'incgrenade',
  'incendiary',
  'decoy',
]);

const VALID_CODES_SET = new Set(MISTAKE_CODES);

function finiteNum(val) {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

function normalizeToken(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^weapon_/, '');
}

function isUtilityOrKnifeWeapon(rawWeapon) {
  const token = normalizeToken(rawWeapon);
  if (!token) return false;
  if (UTILITY_OR_KNIFE_TOKENS.includes(token)) return true;
  if (token.startsWith('knife_')) return true;
  if (token.includes('knife') || token.includes('bayonet') || token.includes('karambit')) return true;
  return false;
}

function isMolotovOrInc(rawType) {
  const t = normalizeToken(rawType);
  return t === 'molotov' || t === 'incgrenade' || t === 'incendiary' || t === 'inferno';
}

function isSmokeType(rawType) {
  const t = normalizeToken(rawType);
  return t === 'smokegrenade' || t === 'smoke';
}

function isHeOrFlashType(rawType) {
  const t = normalizeToken(rawType);
  return t === 'hegrenade' || t === 'flashbang';
}

function normalizePlayerId(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  if (!s) return null;
  return s.startsWith('steam:') ? s : `steam:${s}`;
}

function normalizeSide(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toUpperCase();
  if (s === 'CT' || s === '3' || s === 'COUNTERTERRORIST' || s === 'COUNTER-TERRORIST') return 'CT';
  if (s === 'T' || s === '2' || s === 'TERRORIST') return 'T';
  return null;
}

function normalizeCallout(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'unknown') return null;
  return trimmed;
}

function sanitizeRadarPos(pos) {
  if (!pos || typeof pos !== 'object') return null;
  const x = finiteNum(pos.x);
  const y = finiteNum(pos.y);
  if (x == null || y == null) return null;
  const out = { x: round1(x), y: round1(y) };
  if (pos.layer === 'upper' || pos.layer === 'lower' || pos.layer === null) {
    out.layer = pos.layer;
  }
  return out;
}

function worldDist2D(a, b) {
  if (!a || !b) return null;
  const ax = finiteNum(a.x);
  const ay = finiteNum(a.y);
  const bx = finiteNum(b.x);
  const by = finiteNum(b.y);
  if (ax == null || ay == null || bx == null || by == null) return null;
  return Math.hypot(ax - bx, ay - by);
}

function isSameTeamByLookup(pidA, sideA, pidB, sideB, playerTeamMap) {
  if (!pidA || !pidB) return false;
  if (pidA === pidB) return false;
  const tA = playerTeamMap.get(pidA) || null;
  const tB = playerTeamMap.get(pidB) || null;
  if (tA && tB) return tA === tB;
  const sA = normalizeSide(sideA);
  const sB = normalizeSide(sideB);
  return Boolean(sA && sB && sA === sB);
}

function isKnifeOrWarmupRound(dr) {
  if (!dr || typeof dr !== 'object') return true;
  if (dr.phase === 'knife' || dr.phase === 'warmup') return true;
  if (dr.is_knife_round === true || dr.is_warmup === true) return true;
  return false;
}

function resolveSnapshotActiveWeaponNearTick(dr, playerId, targetTick, maxTicks) {
  const snaps = dr?.snapshots_by_player;
  if (!snaps || typeof snaps !== 'object' || targetTick == null) return null;
  const rawPid = String(playerId || '').trim();
  const barePid = rawPid.replace(/^steam:/i, '');
  let playerData = null;
  if (Array.isArray(snaps)) {
    playerData = snaps.find((ps) => {
      if (!ps || typeof ps !== 'object') return false;
      const pid = String(ps.player_id || ps.steam_id || '').trim();
      return pid === rawPid || pid === barePid || pid.replace(/^steam:/i, '') === barePid;
    }) || null;
  } else {
    playerData = snaps[rawPid] || snaps[barePid] || null;
  }
  if (!playerData) return null;
  const cols = Array.isArray(playerData.columns)
    ? playerData.columns
    : (Array.isArray(dr.snapshot_columns) ? dr.snapshot_columns : null);
  const rows = Array.isArray(playerData.rows)
    ? playerData.rows
    : (Array.isArray(playerData) ? playerData : null);
  if (!rows || !rows.length || !cols || !cols.length) return null;
  const tickIdx = cols.indexOf('tick');
  const weaponIdx = cols.indexOf('active_weapon');
  const aliveIdx = cols.indexOf('alive');
  if (tickIdx < 0 || weaponIdx < 0) return null;

  let bestRow = null;
  let bestDelta = Infinity;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const rt = finiteNum(row[tickIdx]);
    if (rt == null) continue;
    const delta = targetTick - rt;
    if (delta < 0 || delta > maxTicks) continue;
    if (aliveIdx >= 0 && Number(row[aliveIdx]) === 0) continue;
    if (delta < bestDelta) {
      bestDelta = delta;
      bestRow = row;
    }
  }
  if (!bestRow) return null;
  const w = bestRow[weaponIdx];
  return (typeof w === 'string' && w.trim()) ? w.trim() : null;
}

function isVictimTeamEcoOrSave(dr, victimTeamId) {
  if (!dr?.economy || !victimTeamId) return false;
  const buyCats = dr.economy.team_buy_categories;
  if (!buyCats || typeof buyCats !== 'object') return false;
  const cat = String(buyCats[victimTeamId] || '').toLowerCase();
  return cat === 'eco' || cat === 'pistol';
}

function createMistakeId(code, roundNumber, playerId, index) {
  const rPart = roundNumber != null ? `r${roundNumber}` : 'match';
  const pPart = playerId ? String(playerId).replace(/[^a-zA-Z0-9_-]/g, '') : 'unknown';
  return `mst_${rPart}_${pPart}_${code.toLowerCase()}_${index}`;
}

export function createMistakeRecord(input = {}, fallbackIndex = 1) {
  const code = String(input.code || '').trim().toUpperCase();
  if (!VALID_CODES_SET.has(code)) {
    throw new Error(`Invalid mistake code: ${code}`);
  }
  const def = MISTAKE_DEFINITIONS[code];
  const severity = (input.severity === 'high' || input.severity === 'medium' || input.severity === 'low')
    ? input.severity
    : def.severity;
  const rawRoundNum = finiteNum(input.round_number);
  const roundNumber = rawRoundNum != null && rawRoundNum >= 1 ? Math.round(rawRoundNum) : null;
  const tickVal = finiteNum(input.tick);
  const tick = tickVal != null && tickVal >= 0 ? Math.round(tickVal) : null;
  const eventIds = Array.from(
    new Set(
      (Array.isArray(input.event_ids) ? input.event_ids : [])
        .map((id) => (id == null ? '' : String(id).trim()))
        .filter(Boolean)
    )
  );
  const playerId = input.player_id ? normalizePlayerId(input.player_id) : null;
  const metricVal = finiteNum(input.metric_value);
  const record = {
    mistake_id: input.mistake_id ? String(input.mistake_id) : createMistakeId(code, roundNumber, playerId, fallbackIndex),
    player_id: playerId,
    team_id: input.team_id ? String(input.team_id) : null,
    side: normalizeSide(input.side),
    round_id: input.round_id ? String(input.round_id) : null,
    round_number: roundNumber,
    code,
    category: input.category ? String(input.category) : def.category,
    severity,
    area_callout: normalizeCallout(input.area_callout),
    radar_position: sanitizeRadarPos(input.radar_position),
    tick,
    event_ids: eventIds,
    weapon_id: input.weapon_id ? String(input.weapon_id) : null,
    metric_value: metricVal != null ? round2(metricVal) : null,
    suggestion_key: input.suggestion_key ? String(input.suggestion_key) : def.suggestion_key,
    detail: input.detail ? String(input.detail) : null,
  };
  return record;
}

export function summarizeMistakes(mistakes = [], options = {}) {
  const list = Array.isArray(mistakes) ? mistakes : [];
  const status = options.status || 'available';
  const limitation = options.limitation ?? null;
  if (status === 'unavailable') {
    return {
      status: 'unavailable',
      total: null,
      high: null,
      medium: null,
      low: null,
      by_code: {},
      limitation: limitation || 'Required round event streams are unavailable for mistake analysis.',
    };
  }
  let high = 0;
  let medium = 0;
  let low = 0;
  const byCode = {};
  for (const m of list) {
    if (!m || !VALID_CODES_SET.has(m.code)) continue;
    if (m.severity === 'high') high += 1;
    else if (m.severity === 'medium') medium += 1;
    else low += 1;
    byCode[m.code] = (byCode[m.code] || 0) + 1;
  }
  return {
    status,
    total: high + medium + low,
    high,
    medium,
    low,
    by_code: byCode,
    limitation,
  };
}

function buildPlayerTeamLookup(deepDoc, overviewDoc) {
  const map = new Map();
  const sources = [
    ...(Array.isArray(overviewDoc?.players) ? overviewDoc.players : []),
    ...(Array.isArray(deepDoc?.players) ? deepDoc.players : []),
    ...(Array.isArray(deepDoc?.player_index) ? deepDoc.player_index : []),
  ];
  for (const p of sources) {
    const pid = normalizePlayerId(p?.player_id || p?.steamid);
    if (pid && p?.team_id && !map.has(pid)) {
      map.set(pid, String(p.team_id));
    }
  }
  return map;
}

function resolveSideForPlayerInRound(dr, pid, fallbackSide, playerTeamMap) {
  const explicit = normalizeSide(fallbackSide);
  if (explicit) return explicit;
  const tid = pid ? playerTeamMap.get(pid) : null;
  if (tid && dr?.side_by_team?.[tid]) {
    return normalizeSide(dr.side_by_team[tid]);
  }
  return null;
}

function resolveTickRate(deepDoc, overviewDoc) {
  const tr = finiteNum(
    deepDoc?.tick_rate
    ?? deepDoc?.match?.tick_rate
    ?? overviewDoc?.match?.tick_rate
    ?? overviewDoc?.source?.tick_rate
  );
  return tr != null && tr > 0 ? tr : 64;
}

function sortMistakes(list) {
  return [...list].sort((a, b) => {
    const ra = a.round_number != null ? a.round_number : 9999;
    const rb = b.round_number != null ? b.round_number : 9999;
    if (ra !== rb) return ra - rb;
    const sa = SEVERITY_ORDER[a.severity] ?? 9;
    const sb = SEVERITY_ORDER[b.severity] ?? 9;
    if (sa !== sb) return sa - sb;
    const ta = a.tick != null ? a.tick : Number.MAX_SAFE_INTEGER;
    const tb = b.tick != null ? b.tick : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return String(a.code).localeCompare(String(b.code));
  });
}

function getEventVictimId(ev) {
  if (Array.isArray(ev?.target_ids) && ev.target_ids.length > 0) {
    return normalizePlayerId(ev.target_ids[0]);
  }
  return normalizePlayerId(ev?.data?.victim_steamid || ev?.data?.userid_steamid || ev?.victim_id);
}

function getEventActorId(ev) {
  return normalizePlayerId(ev?.actor_id || ev?.data?.attacker_steamid || ev?.data?.player_steamid);
}

function getEventWorldPos(ev) {
  if (ev?.position && finiteNum(ev.position.x) != null && finiteNum(ev.position.y) != null) {
    return ev.position;
  }
  if (finiteNum(ev?.data?.x) != null && finiteNum(ev?.data?.y) != null) {
    return { x: Number(ev.data.x), y: Number(ev.data.y) };
  }
  return null;
}

function resolveBombPosition(bombEv) {
  return getEventWorldPos(bombEv) || bombEv?.radar_position || null;
}

function hasActiveFriendlySmokeNearPlant(activeSmokes, plantPos, plantTick, tickRate) {
  if (!plantPos || !activeSmokes.length) return false;
  const maxAgeTicks = Math.round(MISTAKE_THRESHOLDS.smokeDurationSec * tickRate);
  for (const sm of activeSmokes) {
    if (sm.detTick == null || plantTick < sm.detTick || plantTick > sm.detTick + maxAgeTicks) continue;
    const dist = worldDist2D(sm.pos, plantPos);
    if (dist != null && dist <= MISTAKE_THRESHOLDS.exposedPlantSmokeRadiusUnits) {
      return true;
    }
  }
  return false;
}

export function detectMatchMistakes(deepDoc, overviewDoc = null, options = {}) {
  const allRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
  if (!deepDoc || !allRounds.length) {
    const emptySummary = summarizeMistakes([], {
      status: 'unavailable',
      limitation: 'No deep round event stream is available for deterministic mistake detection.',
    });
    return {
      status: 'unavailable',
      mistakes: [],
      summary: emptySummary,
      by_player: {},
      by_round: {},
      evaluations: Object.fromEntries(MISTAKE_CODES.map((c) => [c, { available: false, reason: 'missing_deep_rounds' }])),
    };
  }

  const tickRate = finiteNum(options.tickRate) > 0 ? Number(options.tickRate) : resolveTickRate(deepDoc, overviewDoc);
  const playerTeamMap = buildPlayerTeamLookup(deepDoc, overviewDoc);
  const liveRounds = allRounds.filter((dr) => !isKnifeOrWarmupRound(dr));

  if (!liveRounds.length) {
    const emptySummary = summarizeMistakes([], {
      status: 'unavailable',
      limitation: 'Only knife/warmup rounds were found.',
    });
    return {
      status: 'unavailable',
      mistakes: [],
      summary: emptySummary,
      by_player: {},
      by_round: {},
      evaluations: Object.fromEntries(MISTAKE_CODES.map((c) => [c, { available: false, reason: 'no_live_rounds' }])),
    };
  }

  let hasAnyKills = false;
  let hasAnyBlinds = false;
  let hasAnyDamages = false;
  let hasAnyThrows = false;
  let hasAnyBombEvents = false;
  let hasAnyWeaponDeathData = false;
  let hasValidLiveStart = false;
  let hasAnyCalloutDeaths = false;

  const teamDamageTotalByPlayer = new Map(); // pid -> { dmg, eventIds, teamId, side }
  const wastedMidairMolotovs = new Map(); // pid -> [{ roundNumber, roundId, tick, throwId, callout, radarPos, teamId, side }]
  const wastedHeFlashes = new Map(); // pid -> [{ ... }]
  const molotovInSmokeByPlayer = new Map(); // pid -> [{ ... }]
  const zoneStatsByPlayer = new Map(); // `${pid}||${calloutKey}` -> { pid, callout, kills, deaths, deathEventIds, teamId, side, radarPos, lastRoundNumber, lastRoundId, lastTick }

  const rawMistakes = [];
  let seq = 1;
  const pushMistake = (fields) => {
    rawMistakes.push(createMistakeRecord(fields, seq++));
  };

  const tradeWindowTicks = Math.round(MISTAKE_THRESHOLDS.tradeWindowSec * tickRate);
  const earlyDeathMaxTicks = Math.round(MISTAKE_THRESHOLDS.earlyDeathMaxSec * tickRate);
  const fatalFlashWindowTicks = Math.round(MISTAKE_THRESHOLDS.fatalTeamFlashDeathWindowSec * tickRate);
  const exposedPlantWindowTicks = Math.round(MISTAKE_THRESHOLDS.exposedPlantDeathWindowSec * tickRate);
  const quietWindowTicks = Math.round(MISTAKE_THRESHOLDS.lateRetakeQuietWindowSec * tickRate);
  const smokeDurationTicks = Math.round(MISTAKE_THRESHOLDS.smokeDurationSec * tickRate);

  for (const dr of liveRounds) {
    const events = Array.isArray(dr.events) ? dr.events : [];
    const throws = Array.isArray(dr.utility_throws) ? dr.utility_throws : [];
    const rn = finiteNum(dr.round_number) != null ? Math.round(Number(dr.round_number)) : null;
    const rid = dr.round_id || null;
    const liveStartTick = finiteNum(dr.boundaries?.live_start_tick);
    const roundEndTick = finiteNum(dr.boundaries?.end_tick);
    if (liveStartTick != null) hasValidLiveStart = true;

    const killEvents = [];
    const blindEvents = [];
    const damageEvents = [];
    const bombPlantedEvents = [];
    const bombDefuseStartEvents = [];
    const bombExplodedEvents = [];
    const activeSmokes = [];

    for (const ev of events) {
      if (!ev || !ev.type) continue;
      if (ev.type === 'kill') killEvents.push(ev);
      else if (ev.type === 'blind') blindEvents.push(ev);
      else if (ev.type === 'damage') damageEvents.push(ev);
      else if (ev.type === 'bomb_planted') bombPlantedEvents.push(ev);
      else if (ev.type === 'bomb_defuse_start' || ev.type === 'bomb_begindefuse') bombDefuseStartEvents.push(ev);
      else if (ev.type === 'bomb_exploded') bombExplodedEvents.push(ev);
      else if (ev.type === 'bomb') {
        const bAct = String(ev.data?.event || ev.data?.action || ev.event || '').toLowerCase();
        if (bAct.includes('plant') && !bAct.includes('begin') && !bAct.includes('abort')) bombPlantedEvents.push(ev);
        else if (bAct.includes('begindefuse') || bAct.includes('defuse_start')) bombDefuseStartEvents.push(ev);
        else if (bAct.includes('explod')) bombExplodedEvents.push(ev);
      }
      else if (ev.type === 'smoke') {
        const dt = finiteNum(ev.tick);
        const pos = getEventWorldPos(ev) || ev.radar_position;
        if (dt != null && pos) activeSmokes.push({ detTick: dt, pos, actorId: getEventActorId(ev), eventId: ev.event_id || null });
      }
    }

    for (const ut of throws) {
      if (!ut) continue;
      if (isSmokeType(ut.utility_type)) {
        const dt = finiteNum(ut.detonate_tick ?? ut.throw_tick);
        const pos = ut.end_position || ut.end_radar_position || null;
        if (dt != null && pos) {
          activeSmokes.push({
            detTick: dt,
            pos,
            actorId: normalizePlayerId(ut.player_id),
            eventId: ut.throw_id || null,
          });
        }
      }
    }

    if (killEvents.length) hasAnyKills = true;
    if (blindEvents.length) hasAnyBlinds = true;
    if (damageEvents.length) hasAnyDamages = true;
    if (throws.length) hasAnyThrows = true;
    if (bombPlantedEvents.length || bombExplodedEvents.length) hasAnyBombEvents = true;

    const deadInRound = new Set();
    const roundTeamDamageByPlayer = new Map();

    // Index kills by tick for quick trade lookup
    for (const kEv of killEvents) {
      const kTick = finiteNum(kEv.tick);
      const victimId = getEventVictimId(kEv);
      const killerId = getEventActorId(kEv);
      if (victimId) deadInRound.add(victimId);
      const vicTeamId = victimId ? (playerTeamMap.get(victimId) || null) : null;
      const vicSide = resolveSideForPlayerInRound(dr, victimId, kEv.data?.victim_side, playerTeamMap);
      const callout = normalizeCallout(kEv.victim_area_callout || kEv.area_callout);
      const radarPos = kEv.victim_radar_position || kEv.radar_position || null;
      const kEventId = kEv.event_id ? String(kEv.event_id) : null;

      // Zone stats for REPEATED_ZONE_DEATH
      if (victimId && callout) {
        hasAnyCalloutDeaths = true;
        const zKey = `${victimId}||${callout.toLowerCase()}`;
        let zRec = zoneStatsByPlayer.get(zKey);
        if (!zRec) {
          zRec = {
            pid: victimId,
            callout,
            kills: 0,
            deaths: 0,
            deathEventIds: [],
            teamId: vicTeamId,
            side: vicSide,
            radarPos,
            lastRoundNumber: rn,
            lastRoundId: rid,
            lastTick: kTick,
          };
          zoneStatsByPlayer.set(zKey, zRec);
        }
        zRec.deaths += 1;
        if (kEventId) zRec.deathEventIds.push(kEventId);
        if (rn != null) zRec.lastRoundNumber = rn;
        if (rid) zRec.lastRoundId = rid;
        if (kTick != null) zRec.lastTick = kTick;
        if (radarPos && !zRec.radarPos) zRec.radarPos = radarPos;
      }
      if (killerId && killerId !== victimId) {
        const killerCallout = normalizeCallout(kEv.attacker_area_callout || kEv.area_callout);
        if (killerCallout) {
          const zkKey = `${killerId}||${killerCallout.toLowerCase()}`;
          let zkRec = zoneStatsByPlayer.get(zkKey);
          if (!zkRec) {
            zkRec = {
              pid: killerId,
              callout: killerCallout,
              kills: 0,
              deaths: 0,
              deathEventIds: [],
              teamId: playerTeamMap.get(killerId) || null,
              side: resolveSideForPlayerInRound(dr, killerId, kEv.data?.attacker_side || kEv.side, playerTeamMap),
              radarPos: kEv.attacker_radar_position || kEv.radar_position || null,
              lastRoundNumber: rn,
              lastRoundId: rid,
              lastTick: kTick,
            };
            zoneStatsByPlayer.set(zkKey, zkRec);
          }
          zkRec.kills += 1;
        }
      }

      // Skip post-round deaths (after official/live round end) for positioning/utility mistakes
      const isPostRound = roundEndTick != null && kTick != null && kTick > roundEndTick;
      if (!victimId || isPostRound) continue;

      // 1) CAUGHT_WITH_UTILITY
      const explicitVictimWeapon = kEv.data?.victim_active_weapon
        ?? kEv.data?.victim_weapon
        ?? kEv.victim_active_weapon
        ?? null;
      const snapWeapon = explicitVictimWeapon
        ? null
        : resolveSnapshotActiveWeaponNearTick(dr, victimId, kTick, MISTAKE_THRESHOLDS.caughtUtilityMaxTicks);
      const victimActiveWeapon = explicitVictimWeapon || snapWeapon;
      const victimAmmoEmpty = kEv.data?.victim_ammo_empty === true || kEv.data?.ammo === 0;
      const isEcoSave = isVictimTeamEcoOrSave(dr, vicTeamId);
      if (victimActiveWeapon) {
        hasAnyWeaponDeathData = true;
        if (isUtilityOrKnifeWeapon(victimActiveWeapon) && !victimAmmoEmpty && !isEcoSave) {
          pushMistake({
            code: 'CAUGHT_WITH_UTILITY',
            player_id: victimId,
            team_id: vicTeamId,
            side: vicSide,
            round_id: rid,
            round_number: rn,
            area_callout: callout,
            radar_position: radarPos,
            tick: kTick,
            event_ids: kEventId ? [kEventId] : [],
            weapon_id: normalizeToken(victimActiveWeapon),
            metric_value: 1,
            detail: `Died holding ${normalizeToken(victimActiveWeapon)} in active play.`,
          });
        }
      }

      // 3) UNTRADED_EARLY_DEATH
      const isFriendlyKill = killerId && isSameTeamByLookup(killerId, kEv.data?.attacker_side || kEv.side, victimId, vicSide, playerTeamMap);
      if (!isFriendlyKill && liveStartTick != null && kTick != null) {
        const elapsedTicks = kTick - liveStartTick;
        if (elapsedTicks >= 0 && elapsedTicks < earlyDeathMaxTicks) {
          let wasTraded = kEv.data?.is_trade === true || kEv.is_trade === true;
          if (!wasTraded && killerId) {
            for (const otherKill of killEvents) {
              const oTick = finiteNum(otherKill.tick);
              if (oTick == null || oTick < kTick || oTick > kTick + tradeWindowTicks) continue;
              if (getEventVictimId(otherKill) !== killerId) continue;
              const traderId = getEventActorId(otherKill);
              if (!traderId || traderId === victimId) continue;
              if (isSameTeamByLookup(traderId, otherKill.data?.attacker_side || otherKill.side, victimId, vicSide, playerTeamMap)) {
                wasTraded = true;
                break;
              }
            }
          }
          if (!wasTraded) {
            pushMistake({
              code: 'UNTRADED_EARLY_DEATH',
              player_id: victimId,
              team_id: vicTeamId,
              side: vicSide,
              round_id: rid,
              round_number: rn,
              area_callout: callout,
              radar_position: radarPos,
              tick: kTick,
              event_ids: kEventId ? [kEventId] : [],
              weapon_id: kEv.weapon_id || null,
              metric_value: round2(elapsedTicks / tickRate),
              detail: `Died ${round1(elapsedTicks / tickRate)}s into the round without a trade within 5s.`,
            });
          }
        }
      }
    }

    // 2) FATAL_TEAM_FLASH
    const fatalFlashSeen = new Set(); // prevent duplicate per (actor, victim, death)
    for (const bEv of blindEvents) {
      const actorId = getEventActorId(bEv);
      const victimId = getEventVictimId(bEv);
      const bTick = finiteNum(bEv.tick);
      const duration = finiteNum(bEv.data?.duration ?? bEv.duration);
      if (!actorId || !victimId || actorId === victimId || bTick == null || duration == null) continue;
      if (duration <= MISTAKE_THRESHOLDS.fatalTeamFlashMinSec) continue;
      const actorSide = resolveSideForPlayerInRound(dr, actorId, bEv.data?.attacker_side || bEv.side, playerTeamMap);
      const victimSide = resolveSideForPlayerInRound(dr, victimId, bEv.data?.victim_side, playerTeamMap);
      if (!isSameTeamByLookup(actorId, actorSide, victimId, victimSide, playerTeamMap)) continue;

      for (const kEv of killEvents) {
        const kTick = finiteNum(kEv.tick);
        if (kTick == null || kTick < bTick || kTick > bTick + fatalFlashWindowTicks) continue;
        if (getEventVictimId(kEv) !== victimId) continue;
        const killerId = getEventActorId(kEv);
        if (killerId === victimId) continue;
        const dedupKey = `${actorId}|${victimId}|${kEv.event_id || kTick}`;
        if (fatalFlashSeen.has(dedupKey)) break;
        fatalFlashSeen.add(dedupKey);
        pushMistake({
          code: 'FATAL_TEAM_FLASH',
          player_id: actorId,
          team_id: playerTeamMap.get(actorId) || null,
          side: actorSide,
          round_id: rid,
          round_number: rn,
          area_callout: normalizeCallout(kEv.victim_area_callout || bEv.area_callout || kEv.area_callout),
          radar_position: kEv.victim_radar_position || bEv.radar_position || null,
          tick: bTick,
          event_ids: [bEv.event_id, kEv.event_id].filter(Boolean),
          weapon_id: 'flashbang',
          metric_value: round2(duration),
          detail: `Team flash (${round2(duration)}s) preceded teammate's death within ${round1((kTick - bTick) / tickRate)}s.`,
        });
        break;
      }
    }

    // 5) TEAM_DAMAGE_EXCESS (per-round accumulation)
    for (const dEv of damageEvents) {
      const actorId = getEventActorId(dEv);
      const victimId = getEventVictimId(dEv);
      const dmg = finiteNum(dEv.data?.dmg_health ?? dEv.dmg_health);
      if (!actorId || !victimId || actorId === victimId || dmg == null || dmg <= 0) continue;
      const actorSide = resolveSideForPlayerInRound(dr, actorId, dEv.data?.attacker_side || dEv.side, playerTeamMap);
      const victimSide = resolveSideForPlayerInRound(dr, victimId, dEv.data?.victim_side, playerTeamMap);
      if (!isSameTeamByLookup(actorId, actorSide, victimId, victimSide, playerTeamMap)) continue;

      let rBucket = roundTeamDamageByPlayer.get(actorId);
      if (!rBucket) {
        rBucket = {
          dmg: 0,
          eventIds: [],
          teamId: playerTeamMap.get(actorId) || null,
          side: actorSide,
          lastTick: finiteNum(dEv.tick),
          lastCallout: null,
          lastRadarPos: null,
          lastWeapon: dEv.weapon_id || null,
        };
        roundTeamDamageByPlayer.set(actorId, rBucket);
      }
      rBucket.dmg += dmg;
      if (dEv.event_id) rBucket.eventIds.push(String(dEv.event_id));
      const dTick = finiteNum(dEv.tick);
      if (dTick != null) rBucket.lastTick = dTick;
      const c = normalizeCallout(dEv.victim_area_callout || dEv.area_callout);
      if (c) rBucket.lastCallout = c;
      const rp = dEv.victim_radar_position || dEv.radar_position || null;
      if (rp) rBucket.lastRadarPos = rp;
      if (dEv.weapon_id) rBucket.lastWeapon = String(dEv.weapon_id);

      let mBucket = teamDamageTotalByPlayer.get(actorId);
      if (!mBucket) {
        mBucket = { dmg: 0, eventIds: [], teamId: playerTeamMap.get(actorId) || null, side: actorSide, alreadyFlaggedRound: false };
        teamDamageTotalByPlayer.set(actorId, mBucket);
      }
      mBucket.dmg += dmg;
      if (dEv.event_id) mBucket.eventIds.push(String(dEv.event_id));
    }

    for (const [actorId, rBucket] of roundTeamDamageByPlayer.entries()) {
      if (rBucket.dmg >= MISTAKE_THRESHOLDS.teamDamageRoundThreshold) {
        const mBucket = teamDamageTotalByPlayer.get(actorId);
        if (mBucket) mBucket.alreadyFlaggedRound = true;
        pushMistake({
          code: 'TEAM_DAMAGE_EXCESS',
          player_id: actorId,
          team_id: rBucket.teamId,
          side: rBucket.side,
          round_id: rid,
          round_number: rn,
          area_callout: rBucket.lastCallout,
          radar_position: rBucket.lastRadarPos,
          tick: rBucket.lastTick,
          event_ids: rBucket.eventIds,
          weapon_id: rBucket.lastWeapon,
          metric_value: round1(rBucket.dmg),
          detail: `Dealt ${round1(rBucket.dmg)} team damage in round ${rn ?? '?'}.`,
        });
      }
    }

    // 4) Collect wasted utility throw records for match-level WASTED_UTILITY_CLUSTER
    for (const ut of throws) {
      const pid = normalizePlayerId(ut?.player_id);
      if (!pid) continue;
      const uType = normalizeToken(ut.utility_type);
      const item = {
        roundNumber: rn,
        roundId: rid,
        tick: finiteNum(ut.detonate_tick ?? ut.throw_tick),
        throwId: ut.throw_id ? String(ut.throw_id) : null,
        callout: normalizeCallout(ut.end_area_callout || ut.start_area_callout),
        radarPos: ut.end_radar_position || ut.start_radar_position || null,
        teamId: playerTeamMap.get(pid) || null,
        side: resolveSideForPlayerInRound(dr, pid, ut.side, playerTeamMap),
        weaponId: uType || null,
      };
      if (isMolotovOrInc(uType)) {
        if (ut.popped_midair === true) {
          if (!wastedMidairMolotovs.has(pid)) wastedMidairMolotovs.set(pid, []);
          wastedMidairMolotovs.get(pid).push(item);
        }
        const mPos = ut.end_position || ut.end_radar_position || null;
        const mTick = finiteNum(ut.detonate_tick ?? ut.throw_tick);
        if (mPos && mTick != null && activeSmokes.length) {
          const hitSmoke = activeSmokes.find((sm) => {
            if (mTick < sm.detTick || mTick > sm.detTick + smokeDurationTicks) return false;
            const d = worldDist2D(mPos, sm.pos);
            return d != null && d <= MISTAKE_THRESHOLDS.smokeRadiusUnits;
          });
          if (hitSmoke) {
            if (!molotovInSmokeByPlayer.has(pid)) molotovInSmokeByPlayer.set(pid, []);
            molotovInSmokeByPlayer.get(pid).push({ ...item, smokeEventId: hitSmoke.eventId || null });
          }
        }
      } else if (isHeOrFlashType(uType) && ut.failed === true) {
        if (!wastedHeFlashes.has(pid)) wastedHeFlashes.set(pid, []);
        wastedHeFlashes.get(pid).push(item);
      }
    }

    // 6) EXPOSED_BOMB_PLANT
    for (const bpEv of bombPlantedEvents) {
      const planterId = getEventActorId(bpEv);
      const bpTick = finiteNum(bpEv.tick);
      if (!planterId || bpTick == null) continue;
      const bpPos = resolveBombPosition(bpEv);
      const hasCoverSmoke = hasActiveFriendlySmokeNearPlant(activeSmokes, bpPos, bpTick, tickRate);
      if (hasCoverSmoke) continue;

      const plantDeath = killEvents.find((kEv) => {
        const kTick = finiteNum(kEv.tick);
        if (kTick == null) return false;
        if (getEventVictimId(kEv) !== planterId) return false;
        return kTick >= bpTick - Math.round(0.5 * tickRate) && kTick <= bpTick + exposedPlantWindowTicks;
      });
      if (plantDeath) {
        const planterSide = resolveSideForPlayerInRound(dr, planterId, bpEv.data?.attacker_side || bpEv.side || 'T', playerTeamMap);
        pushMistake({
          code: 'EXPOSED_BOMB_PLANT',
          player_id: planterId,
          team_id: playerTeamMap.get(planterId) || null,
          side: planterSide,
          round_id: rid,
          round_number: rn,
          area_callout: normalizeCallout(bpEv.area_callout || plantDeath.victim_area_callout),
          radar_position: bpEv.radar_position || plantDeath.victim_radar_position || null,
          tick: finiteNum(plantDeath.tick) ?? bpTick,
          event_ids: [bpEv.event_id, plantDeath.event_id].filter(Boolean),
          weapon_id: 'c4',
          metric_value: round2(Math.max(0, ((finiteNum(plantDeath.tick) ?? bpTick) - bpTick) / tickRate)),
          detail: 'Planter was killed during or within 2s after planting with no smoke cover.',
        });
      }
    }

    // 7) LATE_RETAKE_NO_TIME
    if (bombPlantedEvents.length && bombExplodedEvents.length) {
      const plantEv = bombPlantedEvents[0];
      const explodeEv = bombExplodedEvents[0];
      const plantTick = finiteNum(plantEv.tick);
      const explodeTick = finiteNum(explodeEv.tick);
      if (plantTick != null && explodeTick != null && explodeTick >= plantTick) {
        const defusers = new Set(bombDefuseStartEvents.map((e) => getEventActorId(e)).filter(Boolean));
        // Build CT candidate list from explicit surviving CT roster if available
        const ctCandidates = new Set();
        if (Array.isArray(dr.surviving_ct_player_ids)) {
          for (const id of dr.surviving_ct_player_ids) {
            const np = normalizePlayerId(id);
            if (np) ctCandidates.add(np);
          }
        } else {
          for (const [pid, tid] of playerTeamMap.entries()) {
            const side = normalizeSide(dr.side_by_team?.[tid]);
            if (side === 'CT' && !deadInRound.has(pid)) ctCandidates.add(pid);
          }
        }
        // Check explicit late-retake tick if provided, otherwise remaining time at decision point <= 0
        const bombTimerTicks = Math.round(MISTAKE_THRESHOLDS.bombTimerSec * tickRate);
        const deadlineTick = plantTick + bombTimerTicks;
        for (const ctPid of ctCandidates) {
          if (defusers.has(ctPid)) continue;
          const playerKitHint = dr.defuse_kits_by_player?.[ctPid]
            ?? dr.defuse_kits_by_player?.[ctPid.replace(/^steam:/, '')]
            ?? null;
          const minNeededSec = playerKitHint === false
            ? MISTAKE_THRESHOLDS.defuseNoKitSec
            : MISTAKE_THRESHOLDS.defuseKitSec;
          const remainingAtCheck = finiteNum(dr.late_retake_remaining_sec_by_player?.[ctPid]);
          const effectiveRemainingSec = remainingAtCheck != null
            ? remainingAtCheck
            : Math.max(0, (deadlineTick - explodeTick) / tickRate);
          if (effectiveRemainingSec >= minNeededSec) continue;
          const tookFinalDamage = damageEvents.some((dEv) => {
            const dt = finiteNum(dEv.tick);
            if (dt == null || dt < explodeTick - quietWindowTicks || dt > explodeTick) return false;
            return getEventVictimId(dEv) === ctPid && numPositive(dEv.data?.dmg_health ?? dEv.dmg_health);
          });
          if (tookFinalDamage) continue;
          pushMistake({
            code: 'LATE_RETAKE_NO_TIME',
            player_id: ctPid,
            team_id: playerTeamMap.get(ctPid) || null,
            side: 'CT',
            round_id: rid,
            round_number: rn,
            area_callout: normalizeCallout(plantEv.area_callout || explodeEv.area_callout),
            radar_position: plantEv.radar_position || explodeEv.radar_position || null,
            tick: explodeTick,
            event_ids: [plantEv.event_id, explodeEv.event_id].filter(Boolean),
            weapon_id: 'c4',
            metric_value: round2(effectiveRemainingSec),
            detail: `Survived explosion without attempting defuse with < ${minNeededSec}s remaining.`,
          });
        }
      }
    }
  }

  // Match-level 4) WASTED_UTILITY_CLUSTER
  const wastedPlayers = new Set([
    ...wastedMidairMolotovs.keys(),
    ...wastedHeFlashes.keys(),
    ...molotovInSmokeByPlayer.keys(),
  ]);
  for (const pid of wastedPlayers) {
    const midairList = wastedMidairMolotovs.get(pid) || [];
    const heFlashList = wastedHeFlashes.get(pid) || [];
    const smokeList = molotovInSmokeByPlayer.get(pid) || [];
    const hitMidair = midairList.length >= MISTAKE_THRESHOLDS.wastedMidairMolotovCount;
    const hitHeFlash = heFlashList.length >= MISTAKE_THRESHOLDS.wastedHeOrFlashCount;
    const hitSmoke = smokeList.length >= 1;
    if (!hitMidair && !hitHeFlash && !hitSmoke) continue;
    const chosen = hitMidair ? midairList : (hitHeFlash ? heFlashList : smokeList);
    const first = chosen[0];
    const allEvIds = [
      ...midairList.map((i) => i.throwId),
      ...heFlashList.map((i) => i.throwId),
      ...smokeList.map((i) => i.throwId),
      ...smokeList.map((i) => i.smokeEventId),
    ].filter(Boolean);
    const parts = [];
    if (hitMidair) parts.push(`${midairList.length} mid-air molotovs`);
    if (hitHeFlash) parts.push(`${heFlashList.length} ineffective HE/flashes`);
    if (hitSmoke) parts.push(`${smokeList.length} molotov(s) thrown into active smoke`);
    pushMistake({
      code: 'WASTED_UTILITY_CLUSTER',
      player_id: pid,
      team_id: first.teamId,
      side: first.side,
      round_id: first.roundId,
      round_number: first.roundNumber,
      area_callout: first.callout,
      radar_position: first.radarPos,
      tick: first.tick,
      event_ids: allEvIds,
      weapon_id: first.weaponId,
      metric_value: (hitMidair ? midairList.length : 0) + (hitHeFlash ? heFlashList.length : 0) + (hitSmoke ? smokeList.length : 0),
      detail: `Wasted utility cluster: ${parts.join(', ')}.`,
    });
  }

  // Match-level 5) TEAM_DAMAGE_EXCESS (total >= 80 without an existing single-round flag)
  for (const [actorId, mBucket] of teamDamageTotalByPlayer.entries()) {
    if (mBucket.alreadyFlaggedRound) continue;
    if (mBucket.dmg < MISTAKE_THRESHOLDS.teamDamageMatchThreshold) continue;
    pushMistake({
      code: 'TEAM_DAMAGE_EXCESS',
      player_id: actorId,
      team_id: mBucket.teamId,
      side: mBucket.side,
      round_id: null,
      round_number: null,
      area_callout: null,
      radar_position: null,
      tick: null,
      event_ids: mBucket.eventIds,
      weapon_id: null,
      metric_value: round1(mBucket.dmg),
      detail: `Dealt ${round1(mBucket.dmg)} cumulative team damage across the match.`,
    });
  }

  // Match-level 8) REPEATED_ZONE_DEATH
  for (const zRec of zoneStatsByPlayer.values()) {
    if (zRec.deaths < MISTAKE_THRESHOLDS.repeatedZoneMinDeaths) continue;
    const duels = zRec.kills + zRec.deaths;
    const winPct = duels > 0 ? (zRec.kills / duels) * 100 : 0;
    if (winPct >= MISTAKE_THRESHOLDS.repeatedZoneMaxWinPct) continue;
    pushMistake({
      code: 'REPEATED_ZONE_DEATH',
      player_id: zRec.pid,
      team_id: zRec.teamId,
      side: zRec.side,
      round_id: zRec.lastRoundId,
      round_number: zRec.lastRoundNumber,
      area_callout: zRec.callout,
      radar_position: zRec.radarPos,
      tick: zRec.lastTick,
      event_ids: zRec.deathEventIds,
      weapon_id: null,
      metric_value: zRec.deaths,
      detail: `Died ${zRec.deaths} times at ${zRec.callout} (${round1(winPct)}% duel win rate).`,
    });
  }

  const evaluations = {
    CAUGHT_WITH_UTILITY: { available: hasAnyKills && hasAnyWeaponDeathData, reason: (hasAnyKills && hasAnyWeaponDeathData) ? null : 'missing_active_weapon_at_death' },
    FATAL_TEAM_FLASH: { available: hasAnyKills && hasAnyBlinds, reason: (hasAnyKills && hasAnyBlinds) ? null : 'missing_blind_or_kill_events' },
    UNTRADED_EARLY_DEATH: { available: hasAnyKills && hasValidLiveStart, reason: (hasAnyKills && hasValidLiveStart) ? null : 'missing_live_start_tick_or_kills' },
    WASTED_UTILITY_CLUSTER: { available: hasAnyThrows, reason: hasAnyThrows ? null : 'missing_utility_throws' },
    TEAM_DAMAGE_EXCESS: { available: hasAnyDamages, reason: hasAnyDamages ? null : 'missing_damage_events' },
    EXPOSED_BOMB_PLANT: { available: hasAnyBombEvents && hasAnyKills, reason: (hasAnyBombEvents && hasAnyKills) ? null : 'missing_bomb_events' },
    LATE_RETAKE_NO_TIME: { available: hasAnyBombEvents && playerTeamMap.size > 0, reason: (hasAnyBombEvents && playerTeamMap.size > 0) ? null : 'missing_bomb_or_roster' },
    REPEATED_ZONE_DEATH: { available: hasAnyCalloutDeaths, reason: hasAnyCalloutDeaths ? null : 'missing_callout_deaths' },
  };

  const availableCount = Object.values(evaluations).filter((e) => e.available).length;
  const status = availableCount === 0 ? 'unavailable' : (availableCount === MISTAKE_CODES.length ? 'available' : 'limited');
  const sorted = sortMistakes(rawMistakes);
  const byPlayer = {};
  const byRound = {};

  for (const m of sorted) {
    if (m.player_id) {
      if (!byPlayer[m.player_id]) byPlayer[m.player_id] = [];
      byPlayer[m.player_id].push(m);
    }
    if (m.round_number != null) {
      if (!byRound[m.round_number]) byRound[m.round_number] = [];
      byRound[m.round_number].push(m);
    }
  }

  const byPlayerOut = {};
  for (const [pid, list] of Object.entries(byPlayer)) {
    byPlayerOut[pid] = {
      mistakes: list,
      summary: summarizeMistakes(list, { status }),
    };
  }

  const missingList = Object.entries(evaluations).filter(([, v]) => !v.available).map(([k]) => k);
  const limitation = status === 'available'
    ? null
    : (status === 'unavailable'
      ? 'No mistake detection inputs were available in this match.'
      : `Partial rule coverage; unavailable inputs for: ${missingList.join(', ')}.`);

  return {
    status,
    mistakes: sorted,
    summary: summarizeMistakes(sorted, { status, limitation }),
    by_player: byPlayerOut,
    by_round: byRound,
    evaluations,
  };
}

function numPositive(val) {
  const n = finiteNum(val);
  return n != null && n > 0;
}

export function detectPlayerMistakes(deepDoc, overviewDoc = null, playerId = null, options = {}) {
  const full = detectMatchMistakes(deepDoc, overviewDoc, options);
  const pid = normalizePlayerId(playerId);
  if (!pid) return full;
  const list = full.by_player[pid]?.mistakes || [];
  return {
    status: full.status,
    mistakes: list,
    summary: summarizeMistakes(list, { status: full.status, limitation: full.summary.limitation }),
    evaluations: full.evaluations,
  };
}

export function aggregateMistakeSummaries(summaries = []) {
  const valid = (Array.isArray(summaries) ? summaries : []).filter((s) => s && s.status !== 'unavailable' && s.total != null);
  if (!valid.length) {
    return summarizeMistakes([], { status: 'unavailable', limitation: 'No matches with mistake telemetry.' });
  }
  let high = 0;
  let medium = 0;
  let low = 0;
  const byCode = {};
  for (const s of valid) {
    high += Math.max(0, Math.round(Number(s.high) || 0));
    medium += Math.max(0, Math.round(Number(s.medium) || 0));
    low += Math.max(0, Math.round(Number(s.low) || 0));
    for (const [k, v] of Object.entries(s.by_code || {})) {
      if (!VALID_CODES_SET.has(k)) continue;
      byCode[k] = (byCode[k] || 0) + Math.max(0, Math.round(Number(v) || 0));
    }
  }
  return {
    status: valid.length === summaries.length ? 'available' : 'limited',
    total: high + medium + low,
    high,
    medium,
    low,
    by_code: byCode,
    limitation: null,
  };
}
