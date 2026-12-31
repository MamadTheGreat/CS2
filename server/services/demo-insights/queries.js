/* Demo Insights — Section Querying, Filtering & Raw Archive Pagination */
import { normalizeServerLocale } from '../../locales/registry.js';
import { clean, num, numOrNull } from '../sheets-store.js';
import { verifyAiPairConsistency } from '../demo-pipeline.js';
import {
  buildDossierPlayerLookup,
  matchDossierPlayer,
  resolveDossierActorLabel,
  normalizeReasonLabel,
  resolveDossierTeamRoster,
} from './normalizers.js';
import { computeDossierCoachingInsights } from './coaching.js';
import {
  normalizeMapName as normalizeCalloutMapName,
  resolveAreaCalloutDetailed,
  worldToRadarPoint,
} from '../../../demo-extractor/map_callouts.mjs';
import { resolveDeckLevel } from '../../../demo-extractor/tactical_geometry.mjs';

function resolveSnapshotDeckLevel(mapName, worldZ, fallbackLevel = null) {
  if (fallbackLevel === 'upper' || fallbackLevel === 'lower') return fallbackLevel;
  if (typeof resolveDeckLevel !== 'function' || !mapName) return null;
  const lvl = resolveDeckLevel(mapName, worldZ);
  return (lvl === 'upper' || lvl === 'lower') ? lvl : null;
}

function toFiniteUtilityCoord(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function normalizeUtilityWorldPosition(pos) {
  if (!pos || typeof pos !== 'object') return null;
  const x = toFiniteUtilityCoord(pos.x);
  const y = toFiniteUtilityCoord(pos.y);
  const z = toFiniteUtilityCoord(pos.z);
  if (x === null && y === null && z === null) return null;
  return {
    x: x !== null ? Math.round(x * 10) / 10 : null,
    y: y !== null ? Math.round(y * 10) / 10 : null,
    z: z !== null ? Math.round(z * 10) / 10 : null,
  };
}

function resolveUtilityRadarPoint(mapName, rawWorldPos, precomputedRadarPos) {
  if (rawWorldPos != null && typeof rawWorldPos === 'object') {
    const wx = toFiniteUtilityCoord(rawWorldPos.x);
    const wy = toFiniteUtilityCoord(rawWorldPos.y);
    const wz = toFiniteUtilityCoord(rawWorldPos.z);
    if (wx === null || wy === null) return null;
    if (typeof worldToRadarPoint !== 'function' || !mapName) return null;
    const radarPt = worldToRadarPoint(mapName, wx, wy, wz);
    if (!radarPt) return null;
    const rx = toFiniteUtilityCoord(radarPt.radar_x);
    const ry = toFiniteUtilityCoord(radarPt.radar_y);
    if (rx === null || ry === null || rx < 0 || rx > 1024 || ry < 0 || ry > 1024) return null;
    const preLevel = (precomputedRadarPos?.level === 'upper' || precomputedRadarPos?.level === 'lower')
      ? precomputedRadarPos.level
      : null;
    return {
      x: Math.round(rx * 10) / 10,
      y: Math.round(ry * 10) / 10,
      level: resolveSnapshotDeckLevel(mapName, wz, radarPt.level || preLevel),
    };
  }

  if (precomputedRadarPos != null && typeof precomputedRadarPos === 'object') {
    const rx = toFiniteUtilityCoord(precomputedRadarPos.radar_x ?? precomputedRadarPos.x);
    const ry = toFiniteUtilityCoord(precomputedRadarPos.radar_y ?? precomputedRadarPos.y);
    if (rx === null || ry === null || rx < 0 || rx > 1024 || ry < 0 || ry > 1024) return null;
    const preLevel = (precomputedRadarPos.level === 'upper' || precomputedRadarPos.level === 'lower')
      ? precomputedRadarPos.level
      : null;
    return {
      x: Math.round(rx * 10) / 10,
      y: Math.round(ry * 10) / 10,
      level: preLevel,
    };
  }

  return null;
}

function classifyGrenadeBucket(itemName) {
  const s = String(itemName || '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('smoke')) return 'smoke';
  if (s.includes('flash')) return 'flash';
  if (s.includes('molotov') || s.includes('incgrenade') || s.includes('incendiary')) return 'molotov';
  if (s === 'he' || s.includes('hegrenade')) return 'he';
  if (s.includes('decoy')) return 'decoy';
  if (s.includes('defuser') || s.includes('defuse')) return 'defuser';
  if (s === 'c4' || s.includes('weapon_c4') || s.includes('planted_c4')) return 'c4';
  return null;
}

function buildNormalizedSnapshotInventory(rawInventory, opts = {}) {
  if (rawInventory == null) return null;
  const source = opts.source === 'kill_snapshot' ? 'kill_snapshot' : 'snapshot';
  const activeWeaponLower = String(opts.activeWeapon || '').trim().toLowerCase();

  let smokeCount = 0;
  let flashCount = 0;
  let molotovCount = 0;
  let heCount = 0;
  let decoyCount = 0;
  let foundDefuserInItems = false;
  let foundC4InItems = false;

  const consumeItemsArray = (arr) => {
    for (const rawItem of arr) {
      const bucket = classifyGrenadeBucket(
        typeof rawItem === 'object' && rawItem !== null
          ? (rawItem.name || rawItem.weapon || rawItem.item_name || rawItem.id)
          : rawItem
      );
      if (bucket === 'smoke') smokeCount += 1;
      else if (bucket === 'flash') flashCount += 1;
      else if (bucket === 'molotov') molotovCount += 1;
      else if (bucket === 'he') heCount += 1;
      else if (bucket === 'decoy') decoyCount += 1;
      else if (bucket === 'defuser') foundDefuserInItems = true;
      else if (bucket === 'c4') foundC4InItems = true;
    }
  };

  if (Array.isArray(rawInventory)) {
    consumeItemsArray(rawInventory);
    const hasDefuser = typeof opts.hasDefuser === 'boolean'
      ? opts.hasDefuser
      : (foundDefuserInItems ? true : null);
    const isBombCarrier = typeof opts.isBombCarrier === 'boolean'
      ? opts.isBombCarrier
      : ((activeWeaponLower === 'c4' || foundC4InItems) ? true : null);
    return {
      has_smoke: smokeCount > 0,
      has_flash: flashCount,
      has_molotov: molotovCount > 0,
      has_he: heCount > 0,
      has_defuser: hasDefuser,
      is_bomb_carrier: isBombCarrier,
      grenade_count: smokeCount + flashCount + molotovCount + heCount + decoyCount,
      source,
    };
  }

  if (typeof rawInventory === 'object') {
    if (Array.isArray(rawInventory.items)) {
      return buildNormalizedSnapshotInventory(rawInventory.items, {
        source,
        activeWeapon: opts.activeWeapon,
        hasDefuser: typeof opts.hasDefuser === 'boolean' ? opts.hasDefuser : rawInventory.has_defuser,
        isBombCarrier: typeof opts.isBombCarrier === 'boolean' ? opts.isBombCarrier : rawInventory.is_bomb_carrier,
      });
    }
    const smokeVal = rawInventory.has_smoke ?? rawInventory.smoke ?? rawInventory.smokegrenade;
    const flashVal = rawInventory.has_flash ?? rawInventory.flash ?? rawInventory.flashbang;
    const moloVal = rawInventory.has_molotov ?? rawInventory.molotov ?? rawInventory.molotov_inc ?? rawInventory.incgrenade;
    const heVal = rawInventory.has_he ?? rawInventory.he ?? rawInventory.hegrenade;
    const decoyVal = rawInventory.decoy ?? 0;

    if (smokeVal === undefined && flashVal === undefined && moloVal === undefined && heVal === undefined) {
      return null;
    }
    const toCount = (v) => {
      if (typeof v === 'boolean') return v ? 1 : 0;
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
    };
    smokeCount = toCount(smokeVal);
    flashCount = toCount(flashVal);
    molotovCount = toCount(moloVal);
    heCount = toCount(heVal);
    decoyCount = toCount(decoyVal);

    const defuserRaw = opts.hasDefuser ?? rawInventory.has_defuser ?? rawInventory.defuser;
    const bombRaw = opts.isBombCarrier ?? rawInventory.is_bomb_carrier ?? rawInventory.bomb_carrier;
    const hasDefuser = typeof defuserRaw === 'boolean' ? defuserRaw : null;
    const isBombCarrier = typeof bombRaw === 'boolean'
      ? bombRaw
      : (activeWeaponLower === 'c4' ? true : null);
    const totalCount = Number.isFinite(Number(rawInventory.grenade_count)) && Number(rawInventory.grenade_count) >= 0
      ? Math.round(Number(rawInventory.grenade_count))
      : (smokeCount + flashCount + molotovCount + heCount + decoyCount);

    return {
      has_smoke: smokeCount > 0,
      has_flash: flashCount,
      has_molotov: molotovCount > 0,
      has_he: heCount > 0,
      has_defuser: hasDefuser,
      is_bomb_carrier: isBombCarrier,
      grenade_count: totalCount,
      source: rawInventory.source === 'kill_snapshot' ? 'kill_snapshot' : source,
    };
  }

  return null;
}

function buildRoundKillInventoryIndex(roundObj) {
  const byVictim = new Map();
  const events = Array.isArray(roundObj?.events) ? roundObj.events : [];
  for (const ev of events) {
    if (!ev || ev.type !== 'kill') continue;
    const tk = Number(ev.tick);
    if (!Number.isFinite(tk)) continue;
    const victimId = (Array.isArray(ev.target_ids) && ev.target_ids[0]) || ev.victim_id || null;
    if (!victimId) continue;
    const d = ev.data && typeof ev.data === 'object' ? ev.data : null;
    if (!d) continue;
    const rawDeathInv = d.death_inventory !== undefined
      ? d.death_inventory
      : (Array.isArray(d.victim_utility_items) ? d.victim_utility_items : null);
    if (rawDeathInv == null) continue;
    const key = String(victimId);
    let list = byVictim.get(key);
    if (!list) {
      list = [];
      byVictim.set(key, list);
    }
    list.push({ tick: tk, rawDeathInv, data: d });
  }
  return byVictim;
}

function resolveSnapshotRowInventory(roundObj, ps, row, tick, killIndex, maxKillWindowTicks) {
  const frameInv = (row && row.length > 12 && row[12] != null)
    ? row[12]
    : (ps?.inventory_by_tick?.[String(tick)] ?? roundObj?.snapshot_inventories?.[String(ps?.player_id)]?.[String(tick)] ?? null);
  if (frameInv != null) {
    const built = buildNormalizedSnapshotInventory(frameInv, {
      source: 'snapshot',
      activeWeapon: row[9],
      hasDefuser: row[13],
      isBombCarrier: row[14],
    });
    if (built) return built;
  }

  const pidKey = ps?.player_id != null ? String(ps.player_id) : '';
  const killCandidates = pidKey ? killIndex.get(pidKey) : null;
  if (Array.isArray(killCandidates) && killCandidates.length > 0) {
    let best = null;
    let bestDiff = Infinity;
    for (const cand of killCandidates) {
      const diff = Math.abs(tick - cand.tick);
      if (diff <= maxKillWindowTicks && (diff < bestDiff || (diff === bestDiff && tick <= cand.tick))) {
        bestDiff = diff;
        best = cand;
      }
    }
    if (best) {
      const builtKill = buildNormalizedSnapshotInventory(best.rawDeathInv, {
        source: 'kill_snapshot',
        activeWeapon: row[9] ?? best.data?.victim_active_weapon,
        hasDefuser: best.data?.victim_has_defuser ?? best.data?.death_inventory?.has_defuser,
        isBombCarrier: best.data?.victim_is_bomb_carrier ?? best.data?.death_inventory?.is_bomb_carrier,
      });
      if (builtKill) return builtKill;
    }
  }
  return null;
}

export function normalizeSideFilter(val) {
  const s = String(val || '').trim().toUpperCase();
  if (s === 'CT' || s === 'T') return s;
  return null;
}

export function normalizeEconomyFilter(val) {
  const s = String(val || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!s) return null;
  const aliases = {
    fullbuy: 'full_buy',
    halfbuy: 'half_buy',
    forcebuy: 'force',
    force_buy: 'force',
    antieco: 'anti_eco_loss',
    anti_eco: 'anti_eco_loss',
    ecowin: 'eco_win',
    forcewin: 'force_win',
    bonus: 'bonus_round',
    pistolround: 'pistol_round',
  };
  return aliases[s] || s;
}

export function doesAreaCalloutMatch(candidate, areaFilterLower) {
  if (!areaFilterLower) return true;
  if (!candidate || typeof candidate !== 'string') return false;
  return candidate.trim().toLowerCase().includes(areaFilterLower);
}

export function eventMatchesAreaCallout(ev, areaFilterLower) {
  if (!areaFilterLower) return true;
  const d = ev?.data || {};
  return (
    doesAreaCalloutMatch(ev?.area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(ev?.target_area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(d.area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(d.target_area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(d.start_area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(d.end_area_callout, areaFilterLower)
  );
}

export function queryMatchDossierSection(primaryDoc, args = {}, dataPlayers = [], dataMatches = [], deepDoc = null, reportDoc = null, locale = 'fa') {
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  if (!primaryDoc) return { error: isEn ? 'Overview/match file not found for this demo.' : 'فایل overview/match برای این دمو یافت نشد.' };
  const section = String(args.section || 'overview').toLowerCase();
  const isOverview = primaryDoc.contract === 'cs2-ai-overview';
  const lookup = buildDossierPlayerLookup(primaryDoc, dataPlayers, reportDoc);

  if (isOverview && deepDoc) {
    const pairCheck = verifyAiPairConsistency(primaryDoc, deepDoc);
    if (!pairCheck.ok) {
      return { pair_verified: false, error: pairCheck.error };
    }
  }

  if (section === 'coaching' || section === 'team') {
    const insights = computeDossierCoachingInsights(primaryDoc, dataPlayers, dataMatches, args.playerQuery || '', deepDoc, reportDoc, locale);
    return {
      contract: primaryDoc.contract,
      contract_version: primaryDoc.contract_version,
      ...insights,
    };
  }

  if (section === 'overview') {
    if (isOverview) {
      return {
        contract: primaryDoc.contract,
        contract_version: primaryDoc.contract_version,
        pair_verified: deepDoc ? true : null,
        provenance: primaryDoc.provenance,
        match: primaryDoc.match,
        teams: primaryDoc.teams,
        players: (primaryDoc.players || []).map((p) => {
          const info = lookup.get(String(p.player_id)) || {};
          return {
            player_id: p.player_id,
            steamid: info.steamid,
            site_player_id: info.sitePlayerId || null,
            display_name: info.displayName || p.display_name,
            team_id: info.teamId || p.team_id,
            stats: p.stats,
          };
        }),
        summary: primaryDoc.summary,
        ...(primaryDoc.coaching_metrics ? { coaching_metrics: primaryDoc.coaching_metrics } : {}),
        rounds: primaryDoc.rounds,
        key_moments: primaryDoc.key_moments,
        coverage: primaryDoc.coverage,
        quality: primaryDoc.quality,
      };
    }

    const dossier = primaryDoc;
    const playersCompact = (dossier.players || []).map((p) => {
      const info = lookup.get(String(p.steamid)) || {};
      return {
        player_id: p.player_id, steamid: p.steamid, site_player_id: p.site_player_id || null,
        site_name: info.displayName || p.display_name, demo_display_name: p.display_name,
        names_seen: p.names_seen, sides_seen: p.sides_seen, identity_match_status: p.identity_match_status,
        rounds_played_from_decoder: p.rounds_played_from_decoder, match_aggregate_from_decoder: p.match_aggregate_from_decoder || null,
      };
    });
    const roundsSummary = (dossier.rounds || []).map((r) => ({
      round_number: r.round_number, duration_seconds_live: r.duration_seconds_live, result: r.result, economy_by_side: r.economy_by_side,
      kill_count: (r.timeline || []).filter((e) => e.type === 'kill').length,
      bomb_events: (r.timeline || []).filter((e) => e.type === 'bomb').map((e) => ({
        event: e.event, bombsite: e.bombsite, player: resolveDossierActorLabel(e.player_id, lookup),
      })),
    }));
    return {
      contract: dossier.contract, contract_version: dossier.contract_version, provenance: dossier.provenance,
      match: dossier.match, summary: dossier.summary, teams: dossier.teams, players: playersCompact,
      rounds_summary: roundsSummary, coverage: dossier.coverage, raw_archive_reference: dossier.raw_archive_reference,
    };
  }

  if (section === 'round') {
    const rn = Math.round(num(args.roundNumber));
    if (isOverview) {
      if (!deepDoc) return { error: isEn ? 'Deep file is not available for round details.' : 'فایل deep برای مشاهده جزئیات راند موجود نیست.' };
      return queryRawArchiveSection(deepDoc, primaryDoc, { ...args, view: 'round_detail', roundNumber: rn }, dataPlayers, dataMatches, reportDoc, locale);
    }
    const roundObj = (primaryDoc.rounds || []).find((r) => Number(r.round_number) === rn);
    if (!roundObj) {
      return { error: isEn ? `Round ${rn} was not found.` : `راند شماره ${rn} یافت نشد.`, available_rounds: (primaryDoc.rounds || []).map((r) => r.round_number) };
    }
    return {
      contract_version: primaryDoc.contract_version,
      map_name: primaryDoc.match?.map_name || null,
      round: {
        ...roundObj,
        players: (roundObj.players || []).map((rp) => ({ ...rp, resolved_name: (lookup.get(String(rp.steamid)) || {}).displayName || rp.name })),
        timeline: (roundObj.timeline || []).slice(0, 120).map((ev) => ({
          ...ev,
          attacker_label: resolveDossierActorLabel(ev.attacker_id, lookup),
          victim_label: resolveDossierActorLabel(ev.victim_id, lookup),
          assister_label: resolveDossierActorLabel(ev.assister_id, lookup),
          player_label: resolveDossierActorLabel(ev.player_id, lookup),
        })),
      },
    };
  }

  if (section === 'player') {
    const playerObj = matchDossierPlayer(primaryDoc, args.playerQuery, dataPlayers, reportDoc);
    if (!playerObj) {
      return {
        error: isEn ? `Player "${clean(args.playerQuery, 60)}" was not found in this demo.` : `بازیکن «${clean(args.playerQuery, 60)}» در این دمو یافت نشد.`,
        available_players: Array.from(lookup.values()).filter((v, i, a) => a.findIndex((x) => x.steamid === v.steamid) === i),
      };
    }
    const insights = computeDossierCoachingInsights(primaryDoc, dataPlayers, dataMatches, playerObj.player_id, deepDoc, reportDoc, locale);
    const info = lookup.get(String(playerObj.player_id)) || {};
    return {
      contract_version: primaryDoc.contract_version,
      pair_verified: insights?.pair_verified ?? null,
      quality_status: insights?.quality_status || 'valid',
      map_name: primaryDoc.match?.map_name || null,
      team_score: primaryDoc.match?.team_score || null,
      player_coaching_profile: insights?.focused_player_coaching || null,
      ...(insights?.precomputed_coaching_metrics ? { precomputed_coaching_metrics: insights.precomputed_coaching_metrics } : {}),
      player_raw_rounds: isOverview
        ? {
            player_id: playerObj.player_id,
            steamid: info.steamid,
            site_player_id: info.sitePlayerId || null,
            resolved_name: info.displayName || playerObj.display_name,
            stats: playerObj.stats,
          }
        : {
            player_id: playerObj.player_id,
            steamid: playerObj.steamid,
            site_player_id: playerObj.site_player_id || null,
            resolved_name: info.displayName || playerObj.display_name,
            demo_display_name: playerObj.display_name,
            match_aggregate_from_decoder: playerObj.match_aggregate_from_decoder,
            rounds: playerObj.rounds,
          },
    };
  }

  if (section === 'turning_points' || section === 'turning-points') {
    const limit = Math.min(50, Math.max(1, Math.round(num(args.limit) || 15)));
    const cursor = Math.max(0, Math.round(num(args.cursor) || 0));
    const sideFilter = normalizeSideFilter(args.side);
    const econFilter = normalizeEconomyFilter(args.economyTag);
    const areaFilter = clean(args.areaCallout, 80).toLowerCase();

    if (!isOverview) {
      return {
        contract: primaryDoc.contract,
        contract_version: primaryDoc.contract_version || null,
        status: 'unavailable',
        total_count: 0,
        returned_count: 0,
        has_more: false,
        next_cursor: null,
        turning_points: [],
        key_economy_rounds: [],
        note: isEn
          ? 'Turning points list is only available in the overview v1.2.0 contract.'
          : 'لیست نقاط عطف بازی فقط در قرارداد جدید overview v1.2.0 در دسترس است.',
      };
    }

    const roster = resolveDossierTeamRoster(primaryDoc, dataPlayers, dataMatches, reportDoc, locale);
    const rawIdToTeamId = new Map();
    roster.teams.forEach((t) => {
      rawIdToTeamId.set(t.teamId, t.teamId);
      if (t.rawDemoTeamId) rawIdToTeamId.set(t.rawDemoTeamId, t.teamId);
    });
    const resolveTeamName = (rawTid) => {
      if (!rawTid) return null;
      const tid = rawIdToTeamId.get(String(rawTid)) || String(rawTid);
      return roster.teamNameById.get(tid) || roster.teamNameById.get(String(rawTid)) || tid;
    };

    const ovRounds = Array.isArray(primaryDoc.rounds) ? primaryDoc.rounds : [];
    const ovRoundByNum = new Map(ovRounds.map((r) => [Number(r.round_number), r]));
    const tpSource = Array.isArray(primaryDoc.tactical_metrics?.turning_points) && primaryDoc.tactical_metrics.turning_points.length
      ? primaryDoc.tactical_metrics.turning_points
      : ovRounds
          .filter((r) => Boolean(r?.is_turning_point))
          .sort((a, b) => num(b.turning_point_score) - num(a.turning_point_score) || num(a.round_number) - num(b.round_number))
          .map((r) => ({
            round_id: r.round_id,
            round_number: r.round_number,
            winner_team_id: r.winner_team_id,
            winner_side: r.winner_side,
            reason: r.turning_point_reason || (isEn ? 'Turning point round' : 'راند چرخشی'),
            tags: [],
            swing_score: r.turning_point_score,
            key_event_ids: r.key_event_ids || [],
          }));

    let items = tpSource.map((tp) => {
      const ovr = ovRoundByNum.get(Number(tp.round_number)) || null;
      return {
        round_id: tp.round_id || ovr?.round_id || null,
        round_number: Number(tp.round_number),
        winner_team_id: tp.winner_team_id ? (rawIdToTeamId.get(String(tp.winner_team_id)) || String(tp.winner_team_id)) : null,
        winner_team_name: resolveTeamName(tp.winner_team_id),
        winner_side: tp.winner_side || ovr?.winner_side || null,
        reason: tp.reason,
        tags: Array.isArray(tp.tags) ? tp.tags : [],
        swing_score: numOrNull(tp.swing_score),
        bomb_plant_callout: ovr?.bomb_plant_callout || null,
        economy_tag_by_team: ovr?.economy_tag_by_team || null,
        economy_special_tags: Array.isArray(ovr?.economy_special_tags) ? ovr.economy_special_tags : [],
        clutch_summary: ovr?.clutch_summary || null,
        key_event_ids: Array.isArray(tp.key_event_ids) ? tp.key_event_ids : [],
      };
    });

    if (sideFilter) items = items.filter((tp) => tp.winner_side === sideFilter);
    if (areaFilter) items = items.filter((tp) => doesAreaCalloutMatch(tp.bomb_plant_callout, areaFilter));
    if (econFilter) {
      items = items.filter((tp) => {
        const tagHit = tp.economy_special_tags.map((t) => String(t).toLowerCase()).includes(econFilter);
        const catHit = tp.economy_tag_by_team && Object.values(tp.economy_tag_by_team).map((v) => String(v || '').toLowerCase()).includes(econFilter);
        return tagHit || catHit;
      });
    }

    const page = items.slice(cursor, cursor + limit);
    const hasMore = cursor + page.length < items.length;
    const keyEconRounds = Array.isArray(primaryDoc.economy_breakdown?.key_economy_rounds)
      ? primaryDoc.economy_breakdown.key_economy_rounds
          .filter((kr) => !econFilter || String(kr.tag || '').toLowerCase() === econFilter)
          .slice(0, 20)
          .map((kr) => ({
            round_number: Number(kr.round_number),
            tag: kr.tag,
            team_name: resolveTeamName(kr.team_id),
            winner_team_name: resolveTeamName(kr.winner_team_id),
          }))
      : [];

    return {
      contract: primaryDoc.contract,
      contract_version: primaryDoc.contract_version,
      pair_verified: deepDoc ? true : null,
      map_name: primaryDoc.match?.map_name || null,
      status: primaryDoc.tactical_metrics?.status || (tpSource.length ? 'available' : 'unavailable'),
      total_count: items.length,
      returned_count: page.length,
      has_more: hasMore,
      next_cursor: hasMore ? cursor + page.length : null,
      turning_points: page,
      key_economy_rounds: keyEconRounds,
    };
  }

  if (section === 'rounds') {
    const limit = Math.min(50, Math.max(1, Math.round(num(args.limit) || 25)));
    const cursor = Math.max(0, Math.round(num(args.cursor) || 0));
    const rnFilter = args.roundNumber != null && args.roundNumber !== '' ? Math.round(num(args.roundNumber)) : null;
    const econFilter = normalizeEconomyFilter(args.economyTag);
    const clutchOnly = args.clutchOnly === true || String(args.clutchOnly || '').toLowerCase() === 'true';
    const turningPointsOnly = args.turningPointsOnly === true || String(args.turningPointsOnly || '').toLowerCase() === 'true';
    const sideFilter = normalizeSideFilter(args.side);
    const winnerSideFilter = normalizeSideFilter(args.winnerSide);
    const areaFilter = clean(args.areaCallout, 80).toLowerCase();
    const playerObj = args.playerQuery ? matchDossierPlayer(primaryDoc, args.playerQuery, dataPlayers, reportDoc) : null;
    const filterNotes = [];

    if (!isOverview) {
      const rounds = Array.isArray(primaryDoc.rounds) ? primaryDoc.rounds : [];
      if (econFilter) filterNotes.push(isEn ? 'Economy filter (eco/force/...) is not available for legacy files.' : 'فیلتر اکونومی (eco/force/...) در فایل legacy در دسترس نیست.');
      if (clutchOnly) filterNotes.push(isEn ? 'Clutch filter is not available for legacy files.' : 'فیلتر کلاچ در فایل legacy در دسترس نیست.');
      if (turningPointsOnly) filterNotes.push(isEn ? 'Turning-points filter is not available for legacy files.' : 'فیلتر نقاط عطف در فایل legacy در دسترس نیست.');
      if (areaFilter) filterNotes.push(isEn ? 'Map callout filter (area_callout) is not available for legacy files.' : 'فیلتر منطقهٔ نقشه (area_callout) در فایل legacy در دسترس نیست.');

      let items = rounds.filter((r) => !r?.result?.is_knife_round);
      if (rnFilter != null && rnFilter > 0) items = items.filter((r) => Number(r.round_number) === rnFilter);
      if (winnerSideFilter) items = items.filter((r) => r?.result?.winner_side === winnerSideFilter);
      if (sideFilter) {
        items = items.filter((r) => {
          if (playerObj) {
            const rp = (r.players || []).find((p) => String(p.player_id) === String(playerObj.player_id));
            return rp?.side === sideFilter;
          }
          return r?.result?.winner_side === sideFilter;
        });
      }
      if (econFilter || clutchOnly || turningPointsOnly || areaFilter) items = [];

      const page = items.slice(cursor, cursor + limit).map((r) => ({
        round_number: Number(r.round_number),
        winner_side: r?.result?.winner_side || null,
        reason: normalizeReasonLabel(r?.result?.reason, locale),
        duration_seconds_live: numOrNull(r.duration_seconds_live),
        kill_count: (r.timeline || []).filter((e) => e.type === 'kill').length,
      }));
      const hasMore = cursor + page.length < items.length;
      return {
        contract: primaryDoc.contract,
        contract_version: primaryDoc.contract_version || null,
        total_count: items.length,
        returned_count: page.length,
        has_more: hasMore,
        next_cursor: hasMore ? cursor + page.length : null,
        side_filter_mode: sideFilter ? (playerObj ? 'player_side' : 'winner_side') : null,
        filter_notes: filterNotes,
        records: page,
      };
    }

    const roster = resolveDossierTeamRoster(primaryDoc, dataPlayers, dataMatches, reportDoc, locale);
    const rawIdToTeamId = new Map();
    roster.teams.forEach((t) => {
      rawIdToTeamId.set(t.teamId, t.teamId);
      if (t.rawDemoTeamId) rawIdToTeamId.set(t.rawDemoTeamId, t.teamId);
    });
    const mapTeamId = (rawTid) => (rawTid ? (rawIdToTeamId.get(String(rawTid)) || String(rawTid)) : null);
    const resolveTeamName = (rawTid) => {
      const tid = mapTeamId(rawTid);
      return tid ? (roster.teamNameById.get(tid) || roster.teamNameById.get(String(rawTid)) || tid) : null;
    };
    const playerTeamId = playerObj ? roster.playerTeamById.get(String(playerObj.player_id)) || null : null;

    const ovRounds = Array.isArray(primaryDoc.rounds) ? primaryDoc.rounds : [];
    const deepRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
    const deepRoundByNum = new Map(deepRounds.map((r) => [Number(r.round_number), r]));
    const hasNumberedHalf = ovRounds.some((r) => r?.half != null && Number(r.half) >= 1);
    const tpRoundNums = new Set(
      Array.isArray(primaryDoc.tactical_metrics?.turning_points)
        ? primaryDoc.tactical_metrics.turning_points.map((tp) => Number(tp.round_number))
        : []
    );

    const hasEconData = primaryDoc.economy_breakdown?.status !== 'unavailable' &&
      ovRounds.some((r) => (r?.economy_tag_by_team && Object.keys(r.economy_tag_by_team).length > 0) || (Array.isArray(r?.economy_special_tags) && r.economy_special_tags.length > 0));
    const hasClutchData = ovRounds.some((r) => r?.clutch_summary !== undefined) ||
      deepRounds.some((r) => Array.isArray(r?.tactical_summary?.clutch_events));
    const hasTurningPointsData = tpRoundNums.size > 0 || ovRounds.some((r) => r?.is_turning_point !== undefined);
    const hasCalloutData = primaryDoc.coverage?.map_callouts?.status === 'available' ||
      primaryDoc.coverage?.map_callouts?.status === 'partial' ||
      ovRounds.some((r) => Boolean(r?.bomb_plant_callout));

    if (econFilter && !hasEconData) filterNotes.push(isEn ? 'Economy category data (economy_breakdown) is not available in this demo.' : 'اطلاعات دسته‌بندی اکونومی (economy_breakdown) در این دمو در دسترس نیست.');
    if (clutchOnly && !hasClutchData) filterNotes.push(isEn ? 'Round clutch data is not available in this demo.' : 'اطلاعات کلاچ راندها در این دمو در دسترس نیست.');
    if (turningPointsOnly && !hasTurningPointsData) filterNotes.push(isEn ? 'Turning-point flags (turning_points) are not recorded in this demo.' : 'پرچم نقاط عطف (turning_points) در این دمو ثبت نشده است.');
    if (areaFilter && !hasCalloutData) filterNotes.push(isEn ? 'Map callout names (area_callout) are not available in this demo.' : 'نام مناطق نقشه (area_callout) در این دمو در دسترس نیست.');
    if (areaFilter && !deepDoc) filterNotes.push(isEn ? 'Without the deep file, area filtering only inspects bomb_plant_callout.' : 'بدون فایل deep، فیلتر منطقه فقط روی bomb_plant_callout بررسی می‌شود.');

    let items = ovRounds
      .filter((r) => {
        const dr = deepRoundByNum.get(Number(r.round_number));
        if (dr?.phase === 'knife') return false;
        if (!dr && hasNumberedHalf && r?.half === null) return false;
        return true;
      })
      .map((r) => {
        const rn = Number(r.round_number);
        const dr = deepRoundByNum.get(rn) || null;
        const econTagsByTeam = {};
        const rawTagMap = r.economy_tag_by_team || dr?.economy?.team_buy_categories || null;
        if (rawTagMap && typeof rawTagMap === 'object') {
          for (const [tid, cat] of Object.entries(rawTagMap)) {
            econTagsByTeam[resolveTeamName(tid) || tid] = cat;
          }
        }
        const specialTags = Array.isArray(r.economy_special_tags)
          ? r.economy_special_tags
          : (Array.isArray(dr?.economy?.special_tags) ? dr.economy.special_tags : []);
        const clutchEvents = Array.isArray(dr?.tactical_summary?.clutch_events) ? dr.tactical_summary.clutch_events : [];
        const hasClutch = Boolean(r.clutch_summary || clutchEvents.length > 0);
        const isTp = Boolean(r.is_turning_point || tpRoundNums.has(rn));
        const bombPlantCallout = r.bomb_plant_callout || dr?.tactical_summary?.bomb_plant_callout || null;
        const sideByTeamMapped = {};
        if (dr?.side_by_team && typeof dr.side_by_team === 'object') {
          for (const [k, v] of Object.entries(dr.side_by_team)) {
            sideByTeamMapped[mapTeamId(k)] = v;
          }
        }
        const playerSide = playerTeamId && sideByTeamMapped[playerTeamId] ? sideByTeamMapped[playerTeamId] : null;
        const matchedEventCallouts = [];
        if (areaFilter && Array.isArray(dr?.events)) {
          const seenAreas = new Set();
          dr.events.forEach((ev) => {
            if (!eventMatchesAreaCallout(ev, areaFilter)) return;
            const label = `${ev.type}:${ev.data?.area_callout || ev.data?.target_area_callout || ev.data?.start_area_callout || ''}`;
            if (!seenAreas.has(label) && matchedEventCallouts.length < 5) {
              seenAreas.add(label);
              matchedEventCallouts.push(label);
            }
          });
        }
        return {
          round_id: r.round_id,
          round_number: rn,
          half: r.half ?? null,
          winner_team_name: resolveTeamName(r.winner_team_id || dr?.outcome?.winner_team_id),
          winner_side: r.winner_side || dr?.outcome?.winner_side || null,
          duration_seconds: numOrNull(r.duration_seconds),
          economy_status: r.economy_status || 'unavailable',
          economy_tag_by_team: Object.keys(econTagsByTeam).length ? econTagsByTeam : null,
          economy_special_tags: specialTags,
          clutch_summary: r.clutch_summary || (clutchEvents[0] || null),
          has_clutch: hasClutch,
          bomb_plant_callout: bombPlantCallout,
          is_turning_point: isTp,
          turning_point_reason: r.turning_point_reason || null,
          turning_point_score: numOrNull(r.turning_point_score),
          quality_status: r.quality_status || dr?.boundaries?.status || 'valid',
          ...(r.round_summary ? { round_summary: String(r.round_summary).slice(0, 180) } : {}),
          _playerSide: playerSide,
          _matchedEventCallouts: matchedEventCallouts,
          _rawEconValues: rawTagMap && typeof rawTagMap === 'object' ? Object.values(rawTagMap).map((v) => String(v || '').toLowerCase()) : [],
        };
      });

    if (rnFilter != null && rnFilter > 0) items = items.filter((r) => r.round_number === rnFilter);
    if (winnerSideFilter) items = items.filter((r) => r.winner_side === winnerSideFilter);
    if (sideFilter) {
      items = items.filter((r) => (playerObj && r._playerSide ? r._playerSide === sideFilter : r.winner_side === sideFilter));
    }
    if (clutchOnly) items = items.filter((r) => r.has_clutch);
    if (turningPointsOnly) items = items.filter((r) => r.is_turning_point);
    if (econFilter) {
      items = items.filter((r) =>
        r.economy_special_tags.map((t) => String(t).toLowerCase()).includes(econFilter) ||
        r._rawEconValues.includes(econFilter)
      );
    }
    if (areaFilter) {
      items = items.filter((r) => doesAreaCalloutMatch(r.bomb_plant_callout, areaFilter) || r._matchedEventCallouts.length > 0);
    }

    const page = items.slice(cursor, cursor + limit).map(({ _playerSide, _matchedEventCallouts, _rawEconValues, has_clutch, ...rest }) => ({
      ...rest,
      ...(areaFilter && _matchedEventCallouts.length ? { matched_event_callouts: _matchedEventCallouts } : {}),
    }));
    const hasMore = cursor + page.length < items.length;

    return {
      contract: primaryDoc.contract,
      contract_version: primaryDoc.contract_version,
      pair_verified: deepDoc ? true : null,
      map_name: primaryDoc.match?.map_name || null,
      applied_filters: {
        ...(rnFilter != null && rnFilter > 0 ? { roundNumber: rnFilter } : {}),
        ...(econFilter ? { economyTag: econFilter } : {}),
        ...(clutchOnly ? { clutchOnly: true } : {}),
        ...(turningPointsOnly ? { turningPointsOnly: true } : {}),
        ...(sideFilter ? { side: sideFilter, side_filter_mode: playerObj ? 'player_side' : 'winner_side' } : {}),
        ...(winnerSideFilter ? { winnerSide: winnerSideFilter } : {}),
        ...(areaFilter ? { areaCallout: areaFilter } : {}),
        ...(playerObj ? { player: (lookup.get(String(playerObj.player_id)) || {}).displayName || playerObj.display_name } : {}),
      },
      filter_notes: filterNotes,
      total_count: items.length,
      returned_count: page.length,
      has_more: hasMore,
      next_cursor: hasMore ? cursor + page.length : null,
      records: page,
    };
  }

  if (section === 'events') {
    if (isOverview) {
      if (!deepDoc) return { error: isEn ? 'Deep file is not available for event search.' : 'فایل deep برای جستجوی رویدادها موجود نیست.' };
      return queryRawArchiveSection(deepDoc, primaryDoc, { ...args, view: 'events' }, dataPlayers, dataMatches, reportDoc, locale);
    }
    const evType = clean(args.eventType, 30).toLowerCase();
    const rn = args.roundNumber != null ? Math.round(num(args.roundNumber)) : null;
    const sideFilter = normalizeSideFilter(args.side);
    const areaFilter = clean(args.areaCallout, 80).toLowerCase();
    const playerObj = args.playerQuery ? matchDossierPlayer(primaryDoc, args.playerQuery, dataPlayers, reportDoc) : null;
    const limit = Math.min(100, Math.max(1, Math.round(num(args.limit) || 50)));
    const cursor = Math.max(0, Math.round(num(args.cursor) || 0));

    let items = Array.isArray(primaryDoc.event_timeline) ? primaryDoc.event_timeline : [];
    if (evType) items = items.filter((e) => String(e.type || '').toLowerCase() === evType);
    if (rn != null && rn > 0) items = items.filter((e) => Number(e.round_number) === rn);
    if (sideFilter) {
      items = items.filter((e) => e.attacker_side === sideFilter || e.victim_side === sideFilter || e.side === sideFilter);
    }
    if (areaFilter) {
      items = items.filter((e) => eventMatchesAreaCallout(e, areaFilter));
    }
    if (playerObj) {
      items = items.filter((e) => e.attacker_id === playerObj.player_id || e.victim_id === playerObj.player_id || e.assister_id === playerObj.player_id || e.player_id === playerObj.player_id);
    }
    const page = items.slice(cursor, cursor + limit);
    const hasMore = cursor + page.length < items.length;
    return {
      total_count: items.length,
      returned_count: page.length,
      has_more: hasMore,
      next_cursor: hasMore ? cursor + page.length : null,
      records: page.map((ev) => ({
        ...ev,
        attacker_label: resolveDossierActorLabel(ev.attacker_id, lookup),
        victim_label: resolveDossierActorLabel(ev.victim_id, lookup),
        assister_label: resolveDossierActorLabel(ev.assister_id, lookup),
        player_label: resolveDossierActorLabel(ev.player_id, lookup),
      })),
    };
  }

  return { error: isEn ? 'Invalid section requested (coaching | overview | rounds | turning_points | round | player | events).' : 'بخش درخواستی معتبر نیست (coaching | overview | rounds | turning_points | round | player | events).' };
}

export function queryRawArchiveSection(deepOrRaw, overviewOrDossier, args = {}, dataPlayers = [], dataMatches = [], reportDoc = null, locale = 'fa') {
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  if (!deepOrRaw) return { error: isEn ? 'Deep/raw file was not found for this demo.' : 'فایل deep/raw برای این دمو یافت نشد.' };

  if (deepOrRaw.contract === 'cs2-ai-deep') {
    const deep = deepOrRaw;
    const overview = overviewOrDossier?.contract === 'cs2-ai-overview' ? overviewOrDossier : null;
    const pairCheck = overview ? verifyAiPairConsistency(overview, deep) : { ok: true };
    if (!pairCheck.ok) {
      return {
        contract: deep.contract,
        contract_version: deep.contract_version,
        pair_verified: false,
        quality_status: 'invalid',
        quality_warnings: [pairCheck.error],
        error: pairCheck.error,
      };
    }

    const docForLookup = overview || deep;
    const lookup = buildDossierPlayerLookup(docForLookup, dataPlayers, reportDoc);
    const roster = overview ? resolveDossierTeamRoster(overview, dataPlayers, dataMatches, reportDoc, locale) : { teamNameById: new Map() };
    const matchedPlayer = args.playerQuery ? matchDossierPlayer(docForLookup, args.playerQuery, dataPlayers, reportDoc) : null;
    const targetPid = matchedPlayer ? String(matchedPlayer.player_id) : (args.playerQuery ? clean(args.playerQuery, 80) : null);

    const view = clean(args.view, 40).toLowerCase() || (
      args.roundNumber != null || args.eventType || args.playerQuery || args.tickMin != null || args.tickMax != null
        ? 'events'
        : 'inventory'
    );
    const rn = args.roundNumber != null ? Math.round(num(args.roundNumber)) : null;
    const evType = clean(args.eventType, 40).toLowerCase();
    const sideFilter = normalizeSideFilter(args.side);
    const areaFilter = clean(args.areaCallout, 80).toLowerCase();
    const econFilter = normalizeEconomyFilter(args.economyTag);
    const clutchOnly = args.clutchOnly === true || String(args.clutchOnly || '').toLowerCase() === 'true';
    const turningPointsOnly = args.turningPointsOnly === true || String(args.turningPointsOnly || '').toLowerCase() === 'true';
    const tickMin = args.tickMin != null ? Number(args.tickMin) : null;
    const tickMax = args.tickMax != null ? Number(args.tickMax) : null;
    const cursor = Math.max(0, Math.round(num(args.cursor) || 0));
    const limit = Math.min(100, Math.max(1, Math.round(num(args.limit) || 50)));

    const qStatus = deep.quality?.status || 'valid';
    const qWarnings = Array.isArray(deep.quality?.warnings) ? deep.quality.warnings : [];
    const baseMeta = {
      contract: deep.contract,
      contract_version: deep.contract_version,
      pair_verified: overview ? true : null,
      quality_status: qStatus,
      quality_warnings: qWarnings,
      coverage: deep.coverage,
      ...(qStatus !== 'valid'
        ? {
            warning: isEn
              ? `Data quality status for this file is "${qStatus}"; check round quality and warnings carefully.`
              : `کیفیت داده در این فایل ${qStatus} است؛ به کیفیت راندها و هشدارها دقت کنید.`,
          }
        : {}),
    };

    const expandEvent = (ev, roundObj) => ({
      round_number: roundObj.round_number,
      round_id: roundObj.round_id,
      phase: roundObj.phase,
      event_id: ev.event_id,
      tick: ev.tick,
      elapsed_seconds: ev.elapsed_seconds,
      type: ev.type,
      actor_id: ev.actor_id,
      actor_label: resolveDossierActorLabel(ev.actor_id, lookup),
      target_ids: ev.target_ids,
      target_labels: (ev.target_ids || []).map((id) => resolveDossierActorLabel(id, lookup)),
      team_id: ev.team_id,
      team_name: ev.team_id ? (roster.teamNameById.get(String(ev.team_id)) || ev.team_id) : null,
      side: ev.side,
      weapon_id: ev.weapon_id,
      position: ev.position,
      ...(ev.data?.area_callout ? { area_callout: ev.data.area_callout } : {}),
      ...(ev.data?.target_area_callout ? { target_area_callout: ev.data.target_area_callout } : {}),
      data_source: ev.data_source,
      data: ev.data || {},
    });

    const rounds = Array.isArray(deep.rounds) ? deep.rounds : [];
    const ovRoundByNum = overview && Array.isArray(overview.rounds)
      ? new Map(overview.rounds.map((r) => [Number(r.round_number), r]))
      : new Map();
    const tpRoundNums = new Set(
      Array.isArray(overview?.tactical_metrics?.turning_points)
        ? overview.tactical_metrics.turning_points.map((tp) => Number(tp.round_number))
        : []
    );
    let scopedRounds = rn != null && rn > 0 ? rounds.filter((r) => Number(r.round_number) === rn) : rounds;
    if (econFilter) {
      scopedRounds = scopedRounds.filter((r) => {
        const ovr = ovRoundByNum.get(Number(r.round_number));
        const spTags = [...(Array.isArray(ovr?.economy_special_tags) ? ovr.economy_special_tags : []), ...(Array.isArray(r.economy?.special_tags) ? r.economy.special_tags : [])];
        const catMap = ovr?.economy_tag_by_team || r.economy?.team_buy_categories || {};
        return spTags.map((t) => String(t).toLowerCase()).includes(econFilter) ||
          Object.values(catMap).map((v) => String(v || '').toLowerCase()).includes(econFilter);
      });
    }
    if (clutchOnly) {
      scopedRounds = scopedRounds.filter((r) => {
        const ovr = ovRoundByNum.get(Number(r.round_number));
        return Boolean(ovr?.clutch_summary || (Array.isArray(r.tactical_summary?.clutch_events) && r.tactical_summary.clutch_events.length > 0));
      });
    }
    if (turningPointsOnly) {
      scopedRounds = scopedRounds.filter((r) => {
        const ovr = ovRoundByNum.get(Number(r.round_number));
        return Boolean(ovr?.is_turning_point || tpRoundNums.has(Number(r.round_number)));
      });
    }

    if (view === 'inventory') {
      return {
        ...baseMeta,
        provenance: deep.provenance,
        coordinate_system: deep.coordinate_system,
        players: Array.from(lookup.values()).filter((v, i, a) => a.findIndex((x) => x.playerId === v.playerId) === i),
        rounds_index: rounds.map((r) => ({
          round_id: r.round_id,
          round_number: r.round_number,
          half: r.half,
          phase: r.phase,
          side_by_team: r.side_by_team,
          outcome: r.outcome,
          boundaries_status: r.boundaries?.status,
          events_count: Array.isArray(r.events) ? r.events.length : 0,
          utility_throws_count: Array.isArray(r.utility_throws) ? r.utility_throws.length : 0,
          purchases_count: Array.isArray(r.economy?.purchases) ? r.economy.purchases.length : 0,
          snapshots_players: Array.isArray(r.snapshots_by_player) ? r.snapshots_by_player.length : 0,
        })),
      };
    }

    if (view === 'round_detail') {
      const roundObj = scopedRounds[0];
      if (!roundObj) {
        return { ...baseMeta, error: isEn ? `Round ${rn} was not found.` : `راند شماره ${rn} یافت نشد.`, available_rounds: rounds.map((r) => r.round_number) };
      }
      const allEvs = (Array.isArray(roundObj.events) ? roundObj.events : []).map((ev) => expandEvent(ev, roundObj));
      const page = allEvs.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < allEvs.length;
      return {
        ...baseMeta,
        round_id: roundObj.round_id,
        round_number: roundObj.round_number,
        half: roundObj.half,
        phase: roundObj.phase,
        side_by_team: roundObj.side_by_team,
        boundaries: roundObj.boundaries,
        outcome: roundObj.outcome,
        economy: roundObj.economy,
        utility_throws_count: Array.isArray(roundObj.utility_throws) ? roundObj.utility_throws.length : 0,
        snapshots_players_count: Array.isArray(roundObj.snapshots_by_player) ? roundObj.snapshots_by_player.length : 0,
        total_count: allEvs.length,
        returned_count: page.length,
        has_more: hasMore,
        next_cursor: hasMore ? cursor + page.length : null,
        records: page,
      };
    }

    if (view === 'utility_throws') {
      const items = [];
      const rawMapName = deep.coordinate_system?.map_name || overview?.match?.map_name || overview?.map_name || null;
      const normMapName = (typeof normalizeCalloutMapName === 'function' && rawMapName)
        ? (normalizeCalloutMapName(rawMapName) || rawMapName)
        : rawMapName;
      const resolveUtilityCallout = (storedCallout, rawPos, worldPos, radarPt) => {
        if (rawPos != null && radarPt === null) return null;
        const stored = typeof storedCallout === 'string' ? clean(storedCallout, 80) : '';
        if (stored) return stored;
        if (normMapName && worldPos && worldPos.x !== null && worldPos.y !== null && typeof resolveAreaCalloutDetailed === 'function') {
          return resolveAreaCalloutDetailed(normMapName, worldPos.x, worldPos.y, worldPos.z)?.area_callout || null;
        }
        return null;
      };

      scopedRounds.forEach((r) => {
        (r.utility_throws || []).forEach((ut) => {
          if (targetPid && ut.player_id !== targetPid) return;
          if (tickMin != null && ut.throw_tick != null && Number(ut.throw_tick) < tickMin) return;
          if (tickMax != null && ut.throw_tick != null && Number(ut.throw_tick) > tickMax) return;

          const worldStart = normalizeUtilityWorldPosition(ut.start_position);
          const worldEnd = normalizeUtilityWorldPosition(ut.end_position);
          const startRadar = resolveUtilityRadarPoint(normMapName, ut.start_position, ut.start_radar_position);
          const endRadar = resolveUtilityRadarPoint(normMapName, ut.end_position, ut.end_radar_position);
          const throwCallout = resolveUtilityCallout(ut.start_area_callout, ut.start_position, worldStart, startRadar);
          const detonateCallout = resolveUtilityCallout(ut.end_area_callout, ut.end_position, worldEnd, endRadar);
          const playerTeamId = lookup.get(String(ut.player_id))?.teamId;
          const throwerSide = normalizeSideFilter(ut.side)
            || (playerTeamId ? normalizeSideFilter(r.side_by_team?.[playerTeamId]) : null)
            || null;

          items.push({
            round_number: r.round_number,
            round_id: r.round_id,
            throw_id: ut.throw_id,
            player_id: ut.player_id,
            player_label: resolveDossierActorLabel(ut.player_id, lookup),
            thrower_side: throwerSide,
            utility_type: ut.utility_type,
            utility_impact_tier: ut.utility_impact_tier ?? null,
            throw_tick: ut.throw_tick,
            detonate_tick: ut.detonate_tick,
            start_radar: startRadar,
            end_radar: endRadar,
            throw_callout: throwCallout,
            detonate_callout: detonateCallout,
            world_start_position: worldStart,
            world_end_position: worldEnd,
            trajectory_points_count: 1 + (Array.isArray(ut.trajectory?.deltas) ? ut.trajectory.deltas.length : 0),
          });
        });
      });
      const page = items.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < items.length;
      return {
        ...baseMeta,
        view,
        map_name: normMapName || null,
        coordinate_space: 'radar_1024',
        total_count: items.length,
        returned_count: page.length,
        has_more: hasMore,
        next_cursor: hasMore ? cursor + page.length : null,
        records: page,
      };
    }

    if (view === 'purchases') {
      const items = [];
      scopedRounds.forEach((r) => {
        (r.economy?.purchases || []).forEach((pu) => {
          if (targetPid && pu.player_id !== targetPid) return;
          if (tickMin != null && Number(pu.tick) < tickMin) return;
          if (tickMax != null && Number(pu.tick) > tickMax) return;
          items.push({
            round_number: r.round_number,
            round_id: r.round_id,
            tick: pu.tick,
            player_id: pu.player_id,
            player_label: resolveDossierActorLabel(pu.player_id, lookup),
            item_id: pu.item_id,
            price: pu.price,
          });
        });
      });
      const page = items.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < items.length;
      return { ...baseMeta, view, total_count: items.length, returned_count: page.length, has_more: hasMore, next_cursor: hasMore ? cursor + page.length : null, records: page };
    }

    if (view === 'snapshots') {
      const items = [];
      const quant = Number(deep.coordinate_system?.quantization_game_units) || 1;
      const rawMapName = deep.coordinate_system?.map_name || overview?.match?.map_name || overview?.map_name || null;
      const normMapName = (typeof normalizeCalloutMapName === 'function' && rawMapName)
        ? (normalizeCalloutMapName(rawMapName) || rawMapName)
        : rawMapName;
      const deepTickrate = Number(deep.replay_asset?.tickrate);
      const ovTickrate = Number(overview?.match?.tickrate);
      const tickRate = (Number.isFinite(deepTickrate) && deepTickrate > 0)
        ? deepTickrate
        : ((Number.isFinite(ovTickrate) && ovTickrate > 0) ? ovTickrate : 64);
      const maxKillWindowTicks = Math.max(1, Math.round(tickRate * 0.5));

      scopedRounds.forEach((r) => {
        const killIndex = buildRoundKillInventoryIndex(r);
        (r.snapshots_by_player || []).forEach((ps) => {
          if (targetPid && ps.player_id !== targetPid) return;
          const label = resolveDossierActorLabel(ps.player_id, lookup);
          (ps.rows || []).forEach((row) => {
            const tk = Number(row[0]);
            if (tickMin != null && tk < tickMin) return;
            if (tickMax != null && tk > tickMax) return;
            const worldX = row[1] != null && Number.isFinite(Number(row[1]))
              ? Math.round(Number(row[1]) * quant * 10) / 10
              : null;
            const worldY = row[2] != null && Number.isFinite(Number(row[2]))
              ? Math.round(Number(row[2]) * quant * 10) / 10
              : null;
            const worldZ = row[3] != null && Number.isFinite(Number(row[3]))
              ? Math.round(Number(row[3]) * quant * 10) / 10
              : null;

            const radarPt = (typeof worldToRadarPoint === 'function' && normMapName && worldX != null && worldY != null)
              ? worldToRadarPoint(normMapName, worldX, worldY, worldZ)
              : null;
            const level = resolveSnapshotDeckLevel(normMapName, worldZ, radarPt?.level || null);
            const calloutRes = (typeof resolveAreaCalloutDetailed === 'function' && normMapName && worldX != null && worldY != null)
              ? resolveAreaCalloutDetailed(normMapName, worldX, worldY, worldZ)
              : null;
            const inventory = resolveSnapshotRowInventory(r, ps, row, tk, killIndex, maxKillWindowTicks);

            items.push({
              round_number: r.round_number,
              player_id: ps.player_id,
              player_label: label,
              tick: tk,
              radar_x: radarPt ? radarPt.radar_x : null,
              radar_y: radarPt ? radarPt.radar_y : null,
              level,
              callout: calloutRes?.area_callout || null,
              world_x: worldX,
              world_y: worldY,
              world_z: worldZ,
              yaw_deg: row[4] != null ? Math.round((row[4] / 10) * 10) / 10 : null,
              pitch_deg: row[5] != null ? Math.round((row[5] / 10) * 10) / 10 : null,
              health: row[6],
              armor: row[7],
              alive: row[8],
              active_weapon: row[9],
              money: row[10],
              equipment_value: row[11],
              inventory,
            });
          });
        });
      });
      const page = items.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < items.length;
      return {
        ...baseMeta,
        view,
        map_name: normMapName || null,
        coordinate_space: 'radar_1024',
        total_count: items.length,
        returned_count: page.length,
        has_more: hasMore,
        next_cursor: hasMore ? cursor + page.length : null,
        records: page,
      };
    }

    // Default: filtered canonical events
    const matched = [];
    scopedRounds.forEach((r) => {
      (r.events || []).forEach((ev) => {
        if (evType && String(ev.type || '').toLowerCase() !== evType) return;
        if (sideFilter && ev.side !== sideFilter && ev.data?.victim_side !== sideFilter) return;
        if (areaFilter && !eventMatchesAreaCallout(ev, areaFilter)) return;
        if (tickMin != null && Number(ev.tick) < tickMin) return;
        if (tickMax != null && Number(ev.tick) > tickMax) return;
        if (targetPid) {
          const hit = ev.actor_id === targetPid ||
            (Array.isArray(ev.target_ids) && ev.target_ids.includes(targetPid)) ||
            ev.data?.assister_id === targetPid;
          if (!hit) return;
        }
        matched.push(expandEvent(ev, r));
      });
    });
    const page = matched.slice(cursor, cursor + limit);
    const hasMore = cursor + page.length < matched.length;
    return {
      ...baseMeta,
      view: 'events',
      total_count: matched.length,
      returned_count: page.length,
      has_more: hasMore,
      next_cursor: hasMore ? cursor + page.length : null,
      records: page,
    };
  }

  // Legacy raw.json fallback
  const raw = deepOrRaw;
  const dossier = overviewOrDossier;
  const datasets = raw.demo?.datasets || {};
  const eventsTables = raw.demo?.events?.tables || {};
  const datasetName = clean(args.datasetName, 60);
  const eventName = clean(args.eventName, 60);
  const rn = args.roundNumber != null ? Math.round(num(args.roundNumber)) : null;
  const playerQuery = String(args.playerQuery || '').trim().toLowerCase();
  const cursor = Math.max(0, Math.round(num(args.cursor) || 0));
  const limit = Math.min(100, Math.max(1, Math.round(num(args.limit) || 50)));

  let provenanceMatch = null;
  if (dossier?.raw_archive_reference) {
    provenanceMatch = {
      dossier_ref_file: dossier.raw_archive_reference.file_name,
      dossier_ref_sha256: dossier.raw_archive_reference.sha256,
      raw_source_files: raw.extraction?.source_files || [],
    };
  }

  if (!datasetName && !eventName) {
    return {
      contract: raw.contract,
      contract_version: raw.contract_version,
      provenance_check: provenanceMatch,
      dataset_categories: raw.demo?.dataset_categories || {},
      dataset_counts: Object.fromEntries(Object.entries(datasets).map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v])),
      event_counts: raw.demo?.events?.counts || {},
      snapshots_present: Boolean(raw.demo?.snapshots),
      warnings: raw.extraction?.warnings || [],
    };
  }

  let rows = null;
  let sourceKind = '';
  let sourceKey = '';
  if (datasetName && Array.isArray(datasets[datasetName])) {
    rows = datasets[datasetName];
    sourceKind = 'dataset';
    sourceKey = datasetName;
  } else if (eventName && Array.isArray(eventsTables[eventName])) {
    rows = eventsTables[eventName];
    sourceKind = 'event_table';
    sourceKey = eventName;
  } else {
    return {
      error: isEn ? `Table "${datasetName || eventName}" was not found in raw.json.` : `جدول «${datasetName || eventName}» در raw.json موجود نیست.`,
      available_datasets: Object.keys(datasets),
      available_event_tables: Object.keys(eventsTables),
    };
  }

  let filtered = rows;
  if (rn != null && rn > 0) {
    const rounds = Array.isArray(datasets.rounds) ? [...datasets.rounds].sort((a, b) => num(a.round_num) - num(b.round_num)) : [];
    const targetRound = rounds.find((r) => Number(r.round_num) === rn);
    const nextRound = rounds.find((r) => Number(r.round_num) > rn);
    const lo = targetRound ? num(targetRound.start_tick ?? targetRound.freeze_end_tick) : null;
    const hi = nextRound ? num(nextRound.start_tick ?? nextRound.freeze_end_tick) : (targetRound ? num(targetRound.official_end_tick ?? targetRound.end_tick) : null);

    filtered = filtered.filter((row) => {
      if (row?.round_num != null) return Number(row.round_num) === rn;
      const tick = row?.tick ?? row?.start_tick;
      if (tick != null && lo != null && hi != null && hi >= lo) {
        const t = num(tick);
        return nextRound ? t >= lo && t < hi : t >= lo && t <= hi;
      }
      return false;
    });
  }

  if (playerQuery) {
    filtered = filtered.filter((row) => JSON.stringify(row).toLowerCase().includes(playerQuery));
  }

  const page = filtered.slice(cursor, cursor + limit);
  const hasMore = cursor + page.length < filtered.length;
  return {
    source_kind: sourceKind,
    source_name: sourceKey,
    provenance_check: provenanceMatch,
    total_count: filtered.length,
    returned_count: page.length,
    has_more: hasMore,
    next_cursor: hasMore ? cursor + page.length : null,
    records: page,
  };
}
