/* Demo Insights — Dossier Lookup, Normalization & V2 Schema Helpers */
import { normalizeServerLocale } from '../../locales/registry.js';
import { clean, num, numOrNull } from '../sheets-store.js';
import { normMatchToken } from '../demo-pipeline.js';

export function buildDossierPlayerLookup(doc, dataPlayers = [], report = null) {
  const sitePlayerMap = new Map((dataPlayers || []).map((p) => [String(p.id), clean(p.name, 60)]));
  const reportPlayerMap = report?.site_player_map && typeof report.site_player_map === 'object' ? report.site_player_map : {};
  const reportNamesSeen = report?.results?.[0]?.web_preview?.names_seen_by_steamid || report?.web_preview?.names_seen_by_steamid || {};
  const bySteam = new Map();
  (doc?.players || doc?.player_index || []).forEach((p) => {
    const pid = String(p?.player_id || `steam:${p?.steamid || ''}`);
    const steamid = String(p?.steamid || pid.replace(/^steam:/, ''));
    const mappedSitePid = p?.site_player_id || reportPlayerMap[steamid] || null;
    const siteName = mappedSitePid ? sitePlayerMap.get(String(mappedSitePid)) : '';
    const namesSeen = Array.isArray(p?.names_seen)
      ? p.names_seen
      : (Array.isArray(reportNamesSeen[steamid]) ? reportNamesSeen[steamid] : [p?.display_name || steamid]);
    const entry = {
      playerId: pid,
      steamid,
      displayName: siteName || p?.display_name || namesSeen[0] || steamid,
      demoDisplayName: p?.display_name || '',
      sitePlayerId: mappedSitePid,
      namesSeen,
      teamId: p?.team_id || null,
    };
    if (steamid) bySteam.set(steamid, entry);
    bySteam.set(pid, entry);
  });
  return bySteam;
}

export function matchDossierPlayer(doc, playerQuery, dataPlayers = [], report = null) {
  const q = String(playerQuery || '').trim();
  if (!q) return null;
  const qNorm = normMatchToken(q);
  const lookup = buildDossierPlayerLookup(doc, dataPlayers, report);
  const players = Array.isArray(doc?.players) ? doc.players : (Array.isArray(doc?.player_index) ? doc.player_index : []);

  return (
    players.find((p) => {
      const pid = String(p?.player_id || `steam:${p?.steamid || ''}`);
      const info = lookup.get(pid) || {};
      return (
        String(info.sitePlayerId || p?.site_player_id || '') === q ||
        String(info.steamid || p?.steamid || '') === q ||
        pid === q
      );
    }) ||
    players.find((p) => {
      const pid = String(p?.player_id || `steam:${p?.steamid || ''}`);
      const info = lookup.get(pid) || {};
      const allNames = [info.displayName, p?.display_name, ...(info.namesSeen || [])].filter(Boolean);
      return allNames.some((n) => {
        const nn = normMatchToken(n);
        return nn && (nn === qNorm || (qNorm.length >= 3 && (nn.includes(qNorm) || qNorm.includes(nn))));
      });
    }) ||
    null
  );
}

export function resolveDossierActorLabel(idOrSteam, playerLookup) {
  if (!idOrSteam) return null;
  const entry = playerLookup.get(String(idOrSteam));
  return entry ? `${entry.displayName} (${entry.playerId})` : String(idOrSteam);
}

export const CS2_ROUND_END_REASON_LABELS = {
  1: 'انفجار بمب (Bomb Exploded)',
  7: 'خنثی‌سازی بمب (Bomb Defused)',
  8: 'حذف کامل تروریست‌ها (CT Elimination)',
  9: 'حذف کامل کانترها (T Elimination)',
  12: 'اتمام زمان راند (Target Saved)',
};

export const CS2_ROUND_END_REASON_LABELS_EN = {
  1: 'Bomb Exploded',
  7: 'Bomb Defused',
  8: 'Terrorists Eliminated (CT Win)',
  9: 'CTs Eliminated (T Win)',
  12: 'Target Saved (Time Expired)',
};

export function normalizeReasonLabel(reasonVal, locale = 'fa') {
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  const labels = isEn ? CS2_ROUND_END_REASON_LABELS_EN : CS2_ROUND_END_REASON_LABELS;
  if (reasonVal === null || reasonVal === undefined || reasonVal === '') return isEn ? 'Unknown' : 'نامشخص';
  const asNum = Number(reasonVal);
  if (Number.isFinite(asNum) && labels[asNum]) {
    return labels[asNum];
  }
  const s = String(reasonVal).trim().toLowerCase();
  if (s.includes('exploded') || s === 'bomb_exploded') return labels[1];
  if (s.includes('defus')) return labels[7];
  if (s.includes('ct_elim') || s.includes('terrorists_killed')) return labels[8];
  if (s.includes('t_elim') || s.includes('cts_killed')) return labels[9];
  if (s.includes('time') || s.includes('saved')) return labels[12];
  return String(reasonVal);
}

export function cleanWeaponSlug(weapon) {
  return String(weapon || 'unknown')
    .trim()
    .toLowerCase()
    .replace(/^weapon_/, '');
}

export function classifyUtilityWeapon(weapon) {
  const w = cleanWeaponSlug(weapon);
  if (w.includes('flash')) return 'flashbang';
  if (w.includes('smoke')) return 'smokegrenade';
  if (w.includes('hegrenade')) return 'hegrenade';
  if (w.includes('molotov') || w.includes('incgrenade')) return 'molotov_inc';
  if (w.includes('decoy')) return 'decoy';
  return null;
}

const NON_BALLISTIC_WEAPON_SLUGS = new Set([
  'unknown', 'world', 'worldspawn', 'trigger_hurt',
  'knife', 'knife_t', 'knife_ct', 'knife_css', 'knife_karambit', 'knife_m9_bayonet',
  'knife_butterfly', 'knife_flip', 'knife_gut', 'knife_falchion', 'knife_tactical',
  'knife_push', 'knife_bowie', 'knife_ursus', 'knife_gypsy_jackknife', 'knife_stiletto',
  'knife_widowmaker', 'knife_canis', 'knife_cord', 'knife_outdoor', 'knife_skeleton',
  'knife_kukri', 'bayonet', 'karambit', 'daggers', 'knifegg',
  'c4', 'planted_c4', 'hegrenade', 'flashbang', 'smokegrenade', 'molotov', 'incgrenade', 'decoy',
  'taser', 'zeus', 'fists', 'axe', 'hammer', 'spanner', 'breachcharge', 'bumpmine',
  'shield', 'tagrenade', 'snowball', 'healthshot', 'inferno',
]);

export function isBallisticWeaponSlug(weapon) {
  const w = cleanWeaponSlug(weapon).replace(/^item_/, '');
  if (!w || NON_BALLISTIC_WEAPON_SLUGS.has(w)) return false;
  if (w.includes('knife') || w.includes('bayonet') || w.includes('karambit') || w.includes('daggers')) return false;
  return true;
}

export function classifyHitgroupBucket(hitgroup) {
  if (hitgroup === null || hitgroup === undefined || hitgroup === '') return null;
  if (typeof hitgroup === 'number' || /^\d+$/.test(String(hitgroup).trim())) {
    const code = Math.round(Number(hitgroup));
    if (code === 1 || code === 8) return 'head';
    if (code === 2) return 'chest';
    if (code === 3) return 'stomach';
    if (code === 4 || code === 5 || code === 6 || code === 7) return 'limb';
    return null;
  }
  const h = String(hitgroup).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!h || h === 'generic' || h === 'gear' || h === 'other' || h === 'unknown') return null;
  if (h === 'head' || h === 'neck') return 'head';
  if (h === 'chest' || h === 'upperchest' || h === 'upper_chest') return 'chest';
  if (h === 'stomach') return 'stomach';
  if (
    h === 'limb' || h === 'limbs' ||
    h === 'arms' || h === 'arm' || h === 'leftarm' || h === 'rightarm' || h === 'left_arm' || h === 'right_arm' ||
    h === 'legs' || h === 'leg' || h === 'leftleg' || h === 'rightleg' || h === 'left_leg' || h === 'right_leg'
  ) {
    return 'limb';
  }
  return null;
}

export function resolveDossierTeamRoster(doc, dataPlayers = [], dataMatches = [], report = null, locale = 'fa') {
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  const defaultTeam1Name = isEn ? 'Team 1' : 'تیم ۱';
  const defaultTeam2Name = isEn ? 'Team 2' : 'تیم ۲';
  const isOverview = doc?.contract === 'cs2-ai-overview';
  const lookup = buildDossierPlayerLookup(doc, dataPlayers, report);
  const players = Array.isArray(doc?.players) ? doc.players : [];
  const rounds = Array.isArray(doc?.rounds) ? doc.rounds : [];
  const ts = doc?.match?.team_score || {};
  const siteMatchId = doc?.match?.site_match_id ? String(doc.match.site_match_id) : '';
  const siteMatch = siteMatchId ? (dataMatches || []).find((m) => String(m.id) === siteMatchId) : null;

  if (isOverview) {
    const ovTeams = Array.isArray(doc?.teams) ? doc.teams : [];
    const team1 = ovTeams[0] || { team_id: 'team1', display_name: defaultTeam1Name, score: null };
    const team2 = ovTeams[1] || { team_id: 'team2', display_name: defaultTeam2Name, score: null };
    const team1Id = clean(siteMatch?.team1Id || team1.team_id || 'team1', 60) || 'team1';
    const team2Id = clean(siteMatch?.team2Id || team2.team_id || 'team2', 60) || 'team2';
    const team1Name = clean(siteMatch?.team1Name || team1.display_name || team1Id, 60) || defaultTeam1Name;
    const team2Name = clean(siteMatch?.team2Name || team2.display_name || team2Id, 60) || defaultTeam2Name;

    const playerTeamById = new Map();
    const siteTeamByPlayerId = new Map();
    if (siteMatch && Array.isArray(siteMatch.stats)) {
      siteMatch.stats.forEach((s) => {
        if (s?.playerId && s?.teamId) siteTeamByPlayerId.set(String(s.playerId), String(s.teamId));
      });
    }
    const idMap = new Map();
    if (team1.team_id && team1.team_id !== team1Id && ts[team1Id] != null) idMap.set(team1.team_id, team1Id);
    if (team2.team_id && team2.team_id !== team2Id && ts[team2Id] != null) idMap.set(team2.team_id, team2Id);

    players.forEach((p) => {
      const pid = String(p.player_id);
      const info = lookup.get(pid) || {};
      const stid = info.sitePlayerId ? siteTeamByPlayerId.get(String(info.sitePlayerId)) : null;
      const resolvedTid = stid || idMap.get(p.team_id) || p.team_id || null;
      if (resolvedTid) playerTeamById.set(pid, String(resolvedTid));
    });

    const t1Official = ts[team1Id] != null ? num(ts[team1Id]) : (team1.score != null ? num(team1.score) : null);
    const t2Official = ts[team2Id] != null ? num(ts[team2Id]) : (team2.score != null ? num(team2.score) : null);
    return {
      teams: [
        { teamId: team1Id, teamName: team1Name, officialScore: t1Official, rawDemoTeamId: String(team1.team_id || team1Id) },
        { teamId: team2Id, teamName: team2Name, officialScore: t2Official, rawDemoTeamId: String(team2.team_id || team2Id) },
      ],
      playerTeamById,
      teamNameById: new Map([
        [team1Id, team1Name],
        [team2Id, team2Name],
        ...(team1.team_id ? [[String(team1.team_id), team1Name]] : []),
        ...(team2.team_id ? [[String(team2.team_id), team2Name]] : []),
      ]),
    };
  }

  const team1Id = clean(siteMatch?.team1Id || ts.team1_id || 'team1', 60) || 'team1';
  const team2Id = clean(siteMatch?.team2Id || ts.team2_id || 'team2', 60) || 'team2';
  const team1Name = clean(siteMatch?.team1Name || ts.team1_name || defaultTeam1Name, 60) || defaultTeam1Name;
  const team2Name = clean(siteMatch?.team2Name || ts.team2_name || defaultTeam2Name, 60) || defaultTeam2Name;

  const playerTeamById = new Map();
  if (siteMatch && Array.isArray(siteMatch.stats)) {
    const siteTeamByPlayerId = new Map();
    siteMatch.stats.forEach((s) => {
      if (s?.playerId && s?.teamId) siteTeamByPlayerId.set(String(s.playerId), String(s.teamId));
    });
    players.forEach((p) => {
      const tid = p?.site_player_id ? siteTeamByPlayerId.get(String(p.site_player_id)) : null;
      if (tid) playerTeamById.set(String(p.player_id), tid);
    });
  }

  if (playerTeamById.size < players.length) {
    const firstValidRound = rounds.find((r) => !r?.result?.is_knife_round && Array.isArray(r.players) && r.players.length >= 2) || rounds[0];
    const startCT = new Set();
    const startT = new Set();
    (firstValidRound?.players || []).forEach((rp) => {
      if (rp.side === 'CT') startCT.add(String(rp.player_id));
      else if (rp.side === 'T') startT.add(String(rp.player_id));
    });

    let ctWinsAsStartSquad = 0;
    let tWinsAsStartSquad = 0;
    rounds.forEach((r) => {
      if (r?.result?.is_knife_round) return;
      const wSide = r?.result?.winner_side;
      if (wSide !== 'CT' && wSide !== 'T') return;
      let ctVotesA = 0;
      let tVotesA = 0;
      (r.players || []).forEach((rp) => {
        if (startCT.has(String(rp.player_id))) {
          if (rp.side === 'CT') ctVotesA += 1;
          else if (rp.side === 'T') tVotesA += 1;
        }
      });
      const squadASide = ctVotesA >= tVotesA ? 'CT' : 'T';
      if (wSide === squadASide) ctWinsAsStartSquad += 1;
      else tWinsAsStartSquad += 1;
    });

    let squadATeamId = team1Id;
    let squadBTeamId = team2Id;
    const knownVotesForA = {};
    startCT.forEach((pid) => {
      const tid = playerTeamById.get(pid);
      if (tid) knownVotesForA[tid] = (knownVotesForA[tid] || 0) + 1;
    });
    if ((knownVotesForA[team2Id] || 0) > (knownVotesForA[team1Id] || 0)) {
      squadATeamId = team2Id;
      squadBTeamId = team1Id;
    } else if (!Object.keys(knownVotesForA).length && ts[team1Id] != null && ts[team2Id] != null) {
      const s1 = Number(ts[team1Id]);
      const s2 = Number(ts[team2Id]);
      if (s1 !== s2 && ctWinsAsStartSquad === s2 && tWinsAsStartSquad === s1) {
        squadATeamId = team2Id;
        squadBTeamId = team1Id;
      }
    }

    const squadMap = new Map();
    startCT.forEach((pid) => squadMap.set(pid, squadATeamId));
    startT.forEach((pid) => squadMap.set(pid, squadBTeamId));
    rounds.forEach((r) => {
      if (r?.result?.is_knife_round) return;
      let ctScoreA = 0;
      let ctScoreB = 0;
      (r.players || []).forEach((rp) => {
        const assigned = squadMap.get(String(rp.player_id));
        if (!assigned) return;
        if (rp.side === 'CT') {
          if (assigned === squadATeamId) ctScoreA += 1;
          else ctScoreB += 1;
        } else if (rp.side === 'T') {
          if (assigned === squadATeamId) ctScoreB += 1;
          else ctScoreA += 1;
        }
      });
      const ctTeam = ctScoreA >= ctScoreB ? squadATeamId : squadBTeamId;
      const tTeam = ctTeam === squadATeamId ? squadBTeamId : squadATeamId;
      (r.players || []).forEach((rp) => {
        const pid = String(rp.player_id);
        if (!squadMap.has(pid) && (rp.side === 'CT' || rp.side === 'T')) {
          squadMap.set(pid, rp.side === 'CT' ? ctTeam : tTeam);
        }
      });
    });

    players.forEach((p) => {
      const pid = String(p.player_id);
      if (!playerTeamById.has(pid) && squadMap.has(pid)) {
        playerTeamById.set(pid, squadMap.get(pid));
      }
    });
  }

  return {
    teams: [
      { teamId: team1Id, teamName: team1Name, officialScore: ts[team1Id] != null ? num(ts[team1Id]) : null },
      { teamId: team2Id, teamName: team2Name, officialScore: ts[team2Id] != null ? num(ts[team2Id]) : null },
    ],
    playerTeamById,
    teamNameById: new Map([
      [team1Id, team1Name],
      [team2Id, team2Name],
    ]),
  };
}

export function normalizeCalloutHotspots(list, limit = 3) {
  if (!Array.isArray(list) || !list.length) return [];
  return list
    .filter((item) => item && typeof item.area_callout === 'string' && item.area_callout.trim() && Number(item.count) > 0)
    .slice(0, limit)
    .map((item) => ({
      area_callout: item.area_callout.trim(),
      count: Math.round(Number(item.count)),
      pct: numOrNull(item.pct),
      side: item.side === 'CT' || item.side === 'T' ? item.side : null,
    }));
}

export function aggregateCalloutHotspots(playersList, fieldName, limit = 5) {
  const counts = new Map();
  (playersList || []).forEach((p) => {
    const arr = p?.tactical_metrics?.[fieldName];
    if (!Array.isArray(arr)) return;
    arr.forEach((h) => {
      const area = typeof h?.area_callout === 'string' ? h.area_callout.trim() : '';
      const cnt = Number(h?.count);
      if (!area || !Number.isFinite(cnt) || cnt <= 0) return;
      counts.set(area, (counts.get(area) || 0) + Math.round(cnt));
    });
  });
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([area_callout, count]) => ({ area_callout, count }));
}

export function normalizeClutchSummaryV2(clutches) {
  if (!clutches || typeof clutches !== 'object') return null;
  const normBracket = (b) => {
    if (!b || typeof b !== 'object') return null;
    return {
      attempts: numOrNull(b.attempts),
      wins: numOrNull(b.wins),
      saves: numOrNull(b.saves),
      losses: numOrNull(b.losses),
      win_pct: numOrNull(b.win_pct),
    };
  };
  return {
    attempts: numOrNull(clutches.attempts),
    wins: numOrNull(clutches.wins),
    saves: numOrNull(clutches.saves),
    losses: numOrNull(clutches.losses),
    win_pct: numOrNull(clutches.win_pct),
    '1v1': normBracket(clutches['1v1']),
    '1v2': normBracket(clutches['1v2']),
    '1v3_plus': normBracket(clutches['1v3_plus']),
  };
}

export function normalizeMultiKillRoundsV2(mk) {
  if (!mk || typeof mk !== 'object') return null;
  return {
    '2k': numOrNull(mk['2k']),
    '3k': numOrNull(mk['3k']),
    '4k': numOrNull(mk['4k']),
    '5k': numOrNull(mk['5k']),
    total_multi_kill_rounds: numOrNull(mk.total_multi_kill_rounds),
  };
}

export function normalizePlayerSideStatsV2(s) {
  if (!s || typeof s !== 'object') return null;
  return {
    rounds_played: numOrNull(s.rounds_played),
    rounds_won: numOrNull(s.rounds_won),
    kills: numOrNull(s.kills),
    deaths: numOrNull(s.deaths),
    assists: numOrNull(s.assists),
    headshot_kills: numOrNull(s.headshot_kills),
    damage_dealt: numOrNull(s.damage_dealt),
    adr: numOrNull(s.adr),
    kd_ratio: numOrNull(s.kd_ratio),
    kast_pct: numOrNull(s.kast_pct),
    opening_kills: numOrNull(s.opening_kills),
    opening_deaths: numOrNull(s.opening_deaths),
    trade_kills: numOrNull(s.trade_kills),
    untraded_deaths: numOrNull(s.untraded_deaths),
    utility_damage: numOrNull(s.utility_damage),
    clutches_won: numOrNull(s.clutches_won),
    status: s.status || 'available',
    limitation: s.limitation || null,
  };
}

export function normalizePlayerWeaponStatsV2(ws) {
  if (!ws || typeof ws !== 'object') return null;
  const weapons = Array.isArray(ws.weapons)
    ? ws.weapons
        .filter((w) => w && typeof w.weapon_id === 'string' && w.weapon_id.trim())
        .map((w) => ({
          weapon_id: w.weapon_id,
          display_name: w.display_name || w.weapon_id,
          category: w.category || null,
          kills: num(w.kills),
          headshot_kills: numOrNull(w.headshot_kills),
          headshot_pct: numOrNull(w.headshot_pct),
          damage_dealt: numOrNull(w.damage_dealt),
          hits: numOrNull(w.hits),
          shots: numOrNull(w.shots),
          accuracy_proxy_pct: numOrNull(w.accuracy_proxy_pct),
        }))
    : [];
  return {
    status: ws.status || 'unavailable',
    total_weapon_kills: numOrNull(ws.total_weapon_kills),
    shots_available: Boolean(ws.shots_available),
    weapons: weapons.slice(0, 10),
    limitation: ws.limitation || null,
  };
}

export function normalizeTeamEconomySummaryV2(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const cats = entry.categories && typeof entry.categories === 'object' ? entry.categories : {};
  const normCat = (c) => (c && typeof c === 'object'
    ? {
        rounds: numOrNull(c.rounds),
        wins: numOrNull(c.wins),
        win_pct: numOrNull(c.win_pct),
        avg_equipment_value: numOrNull(c.avg_equipment_value),
      }
    : null);
  return {
    categories: {
      pistol: normCat(cats.pistol),
      eco: normCat(cats.eco),
      force: normCat(cats.force),
      half_buy: normCat(cats.half_buy),
      full_buy: normCat(cats.full_buy),
    },
    eco_wins: numOrNull(entry.eco_wins),
    anti_eco_losses: numOrNull(entry.anti_eco_losses),
    bonus_round_attempts: numOrNull(entry.bonus_round_attempts),
    bonus_round_wins: numOrNull(entry.bonus_round_wins),
  };
}

const HITGROUP_KEYS_V4 = ['head', 'chest', 'stomach', 'arms', 'legs', 'other'];

export function normalizeHitgroupBreakdownV4(rawHg) {
  if (!rawHg || typeof rawHg !== 'object') return null;
  const countsRaw = rawHg.counts && typeof rawHg.counts === 'object' ? rawHg.counts : rawHg;
  const dmgRaw = rawHg.damage_by_hitgroup && typeof rawHg.damage_by_hitgroup === 'object' ? rawHg.damage_by_hitgroup : null;
  const pctRaw = rawHg.pct_by_hitgroup && typeof rawHg.pct_by_hitgroup === 'object' ? rawHg.pct_by_hitgroup : null;

  const toCountOrNull = (v) => {
    const n = numOrNull(v);
    return n != null && n >= 0 ? Math.round(n) : null;
  };
  const toDmgOrNull = (v) => {
    const n = numOrNull(v);
    return n != null && n >= 0 ? Math.round(n * 10) / 10 : null;
  };
  const toPctOrNull = (v) => {
    const n = numOrNull(v);
    return n != null && n >= 0 && n <= 100 ? Math.round(n * 10) / 10 : null;
  };

  const counts = {};
  HITGROUP_KEYS_V4.forEach((k) => { counts[k] = toCountOrNull(countsRaw[k]); });
  const hasAnyCount = HITGROUP_KEYS_V4.some((k) => counts[k] != null);
  const sumCounts = HITGROUP_KEYS_V4.reduce((acc, k) => acc + (counts[k] || 0), 0);
  const totalHitsRaw = toCountOrNull(rawHg.total_hits ?? rawHg.hits_total);
  const totalHitsWasStale = Boolean(hasAnyCount && sumCounts > 0 && totalHitsRaw != null && totalHitsRaw < sumCounts);
  const totalHits = hasAnyCount && sumCounts > 0
    ? Math.max(totalHitsRaw || 0, sumCounts)
    : (totalHitsRaw != null ? totalHitsRaw : (hasAnyCount ? sumCounts : null));

  let damageByHitgroup = null;
  if (dmgRaw) {
    const dmgObj = {};
    HITGROUP_KEYS_V4.forEach((k) => { dmgObj[k] = toDmgOrNull(dmgRaw[k]); });
    if (HITGROUP_KEYS_V4.some((k) => dmgObj[k] != null)) {
      const dmgSum = Math.round(HITGROUP_KEYS_V4.reduce((acc, k) => acc + (dmgObj[k] || 0), 0) * 10) / 10;
      const totalDmgRaw = toDmgOrNull(dmgRaw.total_damage);
      dmgObj.total_damage = totalDmgRaw != null && totalDmgRaw >= dmgSum - 0.6 ? totalDmgRaw : dmgSum;
      damageByHitgroup = dmgObj;
    }
  }

  let pctByHitgroup = null;
  if (pctRaw && !totalHitsWasStale) {
    const pctObj = {};
    HITGROUP_KEYS_V4.forEach((k) => { pctObj[k] = toPctOrNull(pctRaw[k]); });
    if (HITGROUP_KEYS_V4.some((k) => pctObj[k] != null)) {
      pctByHitgroup = pctObj;
    }
  }
  if (!pctByHitgroup && totalHits != null && totalHits > 0 && hasAnyCount) {
    pctByHitgroup = {};
    HITGROUP_KEYS_V4.forEach((k) => {
      pctByHitgroup[k] = counts[k] != null ? Math.round((counts[k] / totalHits) * 1000) / 10 : null;
    });
  }

  const allowedStatus = new Set(['available', 'limited', 'partial', 'unavailable']);
  const rawStatus = allowedStatus.has(rawHg.status) ? rawHg.status : null;
  const status = rawStatus === 'unavailable'
    ? 'unavailable'
    : (totalHits != null && totalHits > 0
      ? (rawStatus || 'available')
      : 'unavailable');

  return {
    status,
    total_hits: totalHits,
    counts: hasAnyCount ? counts : null,
    damage_by_hitgroup: damageByHitgroup,
    pct_by_hitgroup: pctByHitgroup,
    limitation: rawHg.limitation || null,
  };
}

export function normalizeAimMechanicsV4(rawAm, fallbackHitgroup = null) {
  if (!rawAm || typeof rawAm !== 'object') return null;
  const roundDec = (v, d = 1) => {
    const n = numOrNull(v);
    if (n == null) return null;
    const f = Math.pow(10, d);
    const out = Math.round(n * f) / f;
    return Object.is(out, -0) ? 0 : out;
  };
  const intOrNull = (v) => {
    const n = numOrNull(v);
    return n != null && n >= 0 ? Math.round(n) : null;
  };

  const roundDecInRange = (v, d = 1, min = -Infinity, max = Infinity) => {
    const out = roundDec(v, d);
    if (out == null || out < min || out > max) return null;
    return out;
  };

  const hitgroup = normalizeHitgroupBreakdownV4(rawAm.hitgroup_breakdown || rawAm.hitgroups) || fallbackHitgroup || null;
  const aimRating = roundDecInRange(rawAm.aim_rating, 1, 0, 100);
  const allowedTtdConfidence = new Set(['high', 'medium', 'low', 'unavailable']);
  const rawTtdConf = String(rawAm.ttd_confidence || '').trim().toLowerCase();
  const ttdConfidence = allowedTtdConfidence.has(rawTtdConf) ? rawTtdConf : null;
  const rawTtdMs = roundDec(rawAm.time_to_damage_ms, 0);
  const timeToDamageMs = ttdConfidence === 'unavailable' ? null : rawTtdMs;
  const rawTtfs = roundDec(rawAm.time_to_first_shot_ms, 0);
  const timeToFirstShotMs = ttdConfidence === 'unavailable' ? null : (rawTtfs != null && rawTtfs >= 0 ? rawTtfs : null);
  const rawBreakdown = rawAm.ttd_source_breakdown && typeof rawAm.ttd_source_breakdown === 'object'
    ? rawAm.ttd_source_breakdown
    : null;
  const normBreakdown = rawBreakdown
    ? {
        spotted_by: intOrNull(rawBreakdown.spotted_by),
        geometry_fallback: intOrNull(rawBreakdown.geometry_fallback),
        filtered_smoke: intOrNull(rawBreakdown.filtered_smoke),
        filtered_wallbang: intOrNull(rawBreakdown.filtered_wallbang),
        filtered_blind: intOrNull(rawBreakdown.filtered_blind),
        filtered_z_band: intOrNull(rawBreakdown.filtered_z_band),
      }
    : null;
  const ttdSourceBreakdown = normBreakdown && Object.values(normBreakdown).some((v) => v != null)
    ? normBreakdown
    : null;
  const sampleDuels = intOrNull(rawAm.sample_duels);
  const sampleTtdDuels = intOrNull(rawAm.sample_ttd_duels);
  const csShots = intOrNull(rawAm.counter_strafe_shots);
  const csGoodShots = intOrNull(rawAm.counter_strafe_good_shots);
  const spottedShots = intOrNull(rawAm.spotted_shots);
  const spottedHits = intOrNull(rawAm.spotted_hits);
  const firstShotAttempts = intOrNull(rawAm.first_shot_attempts);
  const firstShotHits = intOrNull(rawAm.first_shot_hits);
  const sprayBursts = intOrNull(rawAm.spray_bursts);

  const crosshairDeg = sampleDuels === 0 ? null : roundDecInRange(rawAm.crosshair_placement_deg, 1, 0, 180);
  const counterStrafePct = csShots === 0 ? null : roundDecInRange(rawAm.counter_strafe_pct, 1, 0, 100);
  const spottedAccPct = spottedShots === 0 ? null : roundDecInRange(rawAm.spotted_accuracy_pct, 1, 0, 100);
  const firstShotAccPct = firstShotAttempts === 0 ? null : roundDecInRange(rawAm.first_shot_accuracy_pct, 1, 0, 100);
  const sprayControlScore = sprayBursts === 0 ? null : roundDecInRange(rawAm.spray_control_score, 1, 0, 100);

  const hasAnyMetric = [
    aimRating,
    timeToDamageMs,
    timeToFirstShotMs,
    crosshairDeg,
    counterStrafePct,
    spottedAccPct,
    firstShotAccPct,
    sprayControlScore,
  ].some((v) => v != null);

  const allowedStatus = new Set(['available', 'limited', 'partial', 'unavailable']);
  let status = allowedStatus.has(rawAm.status) ? rawAm.status : '';
  if (!hasAnyMetric && status === 'available') {
    status = 'unavailable';
  }
  if (!status) {
    if (!hasAnyMetric) status = 'unavailable';
    else if (aimRating != null && counterStrafePct != null && crosshairDeg != null && timeToDamageMs != null) status = 'available';
    else status = 'limited';
  }

  return {
    status,
    aim_rating: aimRating,
    time_to_damage_ms: timeToDamageMs,
    time_to_first_shot_ms: timeToFirstShotMs,
    ttd_confidence: ttdConfidence,
    ttd_source_breakdown: ttdSourceBreakdown,
    crosshair_placement_deg: crosshairDeg,
    crosshair_offset_yaw_deg: roundDec(rawAm.crosshair_offset_yaw_deg, 2),
    crosshair_offset_pitch_deg: roundDec(rawAm.crosshair_offset_pitch_deg, 2),
    crosshair_abs_yaw_deg: roundDec(rawAm.crosshair_abs_yaw_deg, 2),
    crosshair_abs_pitch_deg: roundDec(rawAm.crosshair_abs_pitch_deg, 2),
    crosshair_avg_distance_u: roundDec(rawAm.crosshair_avg_distance_u, 1),
    crosshair_offset_samples: intOrNull(rawAm.crosshair_offset_samples),
    counter_strafe_pct: counterStrafePct,
    counter_strafe_shots: csShots,
    counter_strafe_good_shots: csGoodShots,
    spotted_accuracy_pct: spottedAccPct,
    spotted_shots: spottedShots,
    spotted_hits: spottedHits,
    first_shot_accuracy_pct: firstShotAccPct,
    first_shot_attempts: firstShotAttempts,
    first_shot_hits: firstShotHits,
    spray_control_score: sprayControlScore,
    spray_bursts: sprayBursts,
    sample_duels: sampleDuels,
    sample_ttd_duels: sampleTtdDuels,
    hitgroup_breakdown: hitgroup,
    limitation: rawAm.limitation || null,
  };
}

export function aggregateHitgroupBreakdownV4(entries = []) {
  const list = (Array.isArray(entries) ? entries : [])
    .map((e) => normalizeHitgroupBreakdownV4(e))
    .filter((e) => e && e.status !== 'unavailable' && e.total_hits != null && e.total_hits > 0 && (e.counts || e.pct_by_hitgroup));
  if (!list.length) return null;

  const summedCounts = { head: 0, chest: 0, stomach: 0, arms: 0, legs: 0, other: 0 };
  const summedDamage = { head: 0, chest: 0, stomach: 0, arms: 0, legs: 0, other: 0 };
  let totalHits = 0;
  let demosWithCounts = 0;
  let demosWithDamage = 0;

  for (const item of list) {
    if (item.counts && HITGROUP_KEYS_V4.some((k) => item.counts[k] != null)) {
      demosWithCounts += 1;
      const sumItemCounts = HITGROUP_KEYS_V4.reduce((acc, k) => acc + (item.counts[k] || 0), 0);
      const itemTotal = Math.max(item.total_hits || 0, sumItemCounts);
      totalHits += itemTotal;
      HITGROUP_KEYS_V4.forEach((k) => { summedCounts[k] += item.counts[k] || 0; });
    }
    if (item.damage_by_hitgroup && HITGROUP_KEYS_V4.some((k) => item.damage_by_hitgroup[k] != null)) {
      demosWithDamage += 1;
      HITGROUP_KEYS_V4.forEach((k) => { summedDamage[k] += item.damage_by_hitgroup[k] || 0; });
    }
  }

  let pctByHitgroup = null;
  if (demosWithCounts > 0 && totalHits > 0) {
    pctByHitgroup = {};
    HITGROUP_KEYS_V4.forEach((k) => {
      pctByHitgroup[k] = Math.round((summedCounts[k] / totalHits) * 1000) / 10;
    });
  } else {
    // Fallback if only percentages existed without counts
    const pctWeighted = { head: 0, chest: 0, stomach: 0, arms: 0, legs: 0, other: 0 };
    let weightSum = 0;
    let pctHitsSum = 0;
    for (const item of list) {
      if (!item.pct_by_hitgroup) continue;
      const w = item.total_hits > 0 ? item.total_hits : 1;
      weightSum += w;
      pctHitsSum += item.total_hits > 0 ? item.total_hits : 0;
      HITGROUP_KEYS_V4.forEach((k) => { pctWeighted[k] += (item.pct_by_hitgroup[k] || 0) * w; });
    }
    if (weightSum > 0) {
      totalHits = pctHitsSum;
      pctByHitgroup = {};
      HITGROUP_KEYS_V4.forEach((k) => {
        pctByHitgroup[k] = Math.round((pctWeighted[k] / weightSum) * 10) / 10;
      });
    }
  }

  if (!pctByHitgroup && totalHits <= 0) return null;

  let damageOut = null;
  if (demosWithDamage > 0) {
    damageOut = {};
    HITGROUP_KEYS_V4.forEach((k) => { damageOut[k] = Math.round(summedDamage[k] * 10) / 10; });
    damageOut.total_damage = Math.round(HITGROUP_KEYS_V4.reduce((acc, k) => acc + damageOut[k], 0) * 10) / 10;
  }

  return {
    status: 'available',
    demos_count: list.length,
    total_hits: totalHits,
    counts: demosWithCounts > 0 ? summedCounts : null,
    damage_by_hitgroup: damageOut,
    pct_by_hitgroup: pctByHitgroup,
    limitation: null,
  };
}

export function aggregateAimMechanicsMultiMatch(entries = []) {
  const normalizedList = (Array.isArray(entries) ? entries : [])
    .map((e) => normalizeAimMechanicsV4(e))
    .filter(Boolean);
  if (!normalizedList.length) return null;

  const roundDec = (v, d = 1) => {
    const f = Math.pow(10, d);
    const out = Math.round(v * f) / f;
    return Object.is(out, -0) ? 0 : out;
  };

  // Weighted average over non-null items only (strict null-skipping: legacy/partial nulls never dilute)
  const weightedAvg = (items, valueSelector, weightSelector, decimals = 1) => {
    let sum = 0;
    let wSum = 0;
    let count = 0;
    for (const item of items) {
      const val = valueSelector(item);
      if (val == null || !Number.isFinite(val)) continue;
      const rawW = weightSelector ? weightSelector(item) : 1;
      const w = rawW != null && Number.isFinite(rawW) && rawW > 0 ? rawW : 1;
      sum += val * w;
      wSum += w;
      count += 1;
    }
    return count > 0 && wSum > 0 ? { value: roundDec(sum / wSum, decimals), count, weight: Math.round(wSum) } : { value: null, count: 0, weight: 0 };
  };

  // Pooled exact numerator/denominator ratio when counts exist, else weighted pct average
  const pooledPct = (items, pctKey, hitsKey, shotsKey) => {
    let numSum = 0;
    let denSum = 0;
    let fallbackSum = 0;
    let fallbackWeight = 0;
    let count = 0;
    for (const item of items) {
      const pct = item[pctKey];
      if (pct == null || !Number.isFinite(pct)) continue;
      count += 1;
      const den = item[shotsKey];
      const numer = item[hitsKey];
      if (den != null && den > 0) {
        denSum += den;
        numSum += numer != null ? numer : (pct / 100) * den;
      } else {
        fallbackSum += pct;
        fallbackWeight += 1;
      }
    }
    if (count === 0) return { value: null, shots: 0, hits: 0, count: 0 };
    if (denSum > 0 && fallbackWeight === 0) {
      return {
        value: roundDec(Math.min(100, Math.max(0, (numSum / denSum) * 100)), 1),
        shots: Math.round(denSum),
        hits: Math.round(numSum),
        count,
      };
    }
    // Mixed counts + count-less entries: fall back cleanly preserving available shots sum
    const totalW = (denSum > 0 ? denSum : 0) + fallbackWeight;
    const avg = weightedAvg(items, (it) => it[pctKey], (it) => (it[shotsKey] > 0 ? it[shotsKey] : 1), 1);
    return {
      value: avg.value,
      shots: denSum > 0 ? Math.round(denSum) : 0,
      hits: numSum > 0 ? Math.round(numSum) : 0,
      count: totalW > 0 ? count : 0,
    };
  };

  const validMetricEntries = normalizedList.filter((e) => (
    e.aim_rating != null
    || e.time_to_damage_ms != null
    || e.time_to_first_shot_ms != null
    || e.crosshair_placement_deg != null
    || e.counter_strafe_pct != null
    || e.spotted_accuracy_pct != null
    || e.first_shot_accuracy_pct != null
    || e.spray_control_score != null
  ));

  const hitgroupOut = aggregateHitgroupBreakdownV4(normalizedList.map((e) => e.hitgroup_breakdown).filter(Boolean));
  if (!validMetricEntries.length && !hitgroupOut) return null;

  const ratingRes = weightedAvg(validMetricEntries, (e) => e.aim_rating, (e) => (e.sample_duels > 0 ? e.sample_duels : 1), 1);
  const ttdRes = weightedAvg(validMetricEntries, (e) => e.time_to_damage_ms, (e) => (e.sample_ttd_duels > 0 ? e.sample_ttd_duels : (e.sample_duels > 0 ? e.sample_duels : 1)), 0);
  const ttfsRes = weightedAvg(validMetricEntries, (e) => e.time_to_first_shot_ms, (e) => (e.sample_ttd_duels > 0 ? e.sample_ttd_duels : (e.sample_duels > 0 ? e.sample_duels : 1)), 0);
  const chRes = weightedAvg(validMetricEntries, (e) => e.crosshair_placement_deg, (e) => (e.sample_duels > 0 ? e.sample_duels : 1), 1);
  const csRes = pooledPct(validMetricEntries, 'counter_strafe_pct', 'counter_strafe_good_shots', 'counter_strafe_shots');
  const spotRes = pooledPct(validMetricEntries, 'spotted_accuracy_pct', 'spotted_hits', 'spotted_shots');
  const fsRes = pooledPct(validMetricEntries, 'first_shot_accuracy_pct', 'first_shot_hits', 'first_shot_attempts');
  const sprayRes = weightedAvg(validMetricEntries, (e) => e.spray_control_score, (e) => (e.spray_bursts > 0 ? e.spray_bursts : 1), 1);

  const sumIntField = (key) => {
    let total = 0;
    let seen = false;
    for (const item of validMetricEntries) {
      if (item[key] != null && Number.isFinite(item[key])) {
        total += Math.round(item[key]);
        seen = true;
      }
    }
    return seen ? total : null;
  };

  const breakdownKeys = [
    'spotted_by',
    'geometry_fallback',
    'filtered_smoke',
    'filtered_wallbang',
    'filtered_blind',
    'filtered_z_band',
  ];
  let aggTtdBreakdown = null;
  for (const item of normalizedList) {
    const bd = item.ttd_source_breakdown;
    if (!bd || typeof bd !== 'object') continue;
    if (!aggTtdBreakdown) {
      aggTtdBreakdown = {
        spotted_by: 0,
        geometry_fallback: 0,
        filtered_smoke: 0,
        filtered_wallbang: 0,
        filtered_blind: 0,
        filtered_z_band: 0,
      };
    }
    for (const bk of breakdownKeys) {
      if (bd[bk] != null && Number.isFinite(bd[bk])) {
        aggTtdBreakdown[bk] += Math.max(0, Math.round(bd[bk]));
      }
    }
  }

  const confEntries = normalizedList.filter((e) => e.ttd_confidence != null);
  let aggTtdConfidence = null;
  if (confEntries.length > 0) {
    const validTtdConfEntries = confEntries.filter((e) => e.time_to_damage_ms != null && e.ttd_confidence !== 'unavailable');
    if (ttdRes.value == null || validTtdConfEntries.length === 0) {
      aggTtdConfidence = 'unavailable';
    } else if (confEntries.length === 1) {
      aggTtdConfidence = confEntries[0].ttd_confidence;
    } else {
      const spottedTotal = aggTtdBreakdown ? Number(aggTtdBreakdown.spotted_by || 0) : 0;
      const geomTotal = aggTtdBreakdown ? Number(aggTtdBreakdown.geometry_fallback || 0) : 0;
      const validSourceTotal = spottedTotal + geomTotal;
      let totalTtdDuels = 0;
      let highWeight = 0;
      let totalWeight = 0;
      for (const item of validTtdConfEntries) {
        const w = item.sample_ttd_duels > 0 ? item.sample_ttd_duels : (item.sample_duels > 0 ? item.sample_duels : 1);
        totalWeight += w;
        if (item.ttd_confidence === 'high') highWeight += w;
        if (item.sample_ttd_duels != null && item.sample_ttd_duels > 0) {
          totalTtdDuels += item.sample_ttd_duels;
        }
      }
      if (validSourceTotal > 0 ? ((spottedTotal / validSourceTotal) >= 0.6) : (totalWeight > 0 && (highWeight / totalWeight) >= 0.6)) {
        aggTtdConfidence = 'high';
      } else if (totalTtdDuels >= 8 || (totalTtdDuels === 0 && validTtdConfEntries.some((e) => e.ttd_confidence === 'medium' || e.ttd_confidence === 'high'))) {
        aggTtdConfidence = 'medium';
      } else if (totalTtdDuels >= 5 || (totalTtdDuels === 0 && validTtdConfEntries.length > 0)) {
        aggTtdConfidence = 'low';
      } else {
        aggTtdConfidence = 'unavailable';
      }
    }
  }

  const finalTtdMs = aggTtdConfidence === 'unavailable' ? null : ttdRes.value;
  const finalTtfsMs = aggTtdConfidence === 'unavailable' ? null : ttfsRes.value;

  let status = 'unavailable';
  if (ratingRes.value != null && csRes.value != null && chRes.value != null && finalTtdMs != null) {
    status = 'available';
  } else if (validMetricEntries.length > 0) {
    status = 'limited';
  }

  return {
    status,
    demos_with_aim_count: validMetricEntries.length,
    demos_with_rating_count: ratingRes.count,
    aim_rating: ratingRes.value,
    time_to_damage_ms: finalTtdMs,
    time_to_first_shot_ms: finalTtfsMs,
    ttd_confidence: aggTtdConfidence,
    ttd_source_breakdown: aggTtdBreakdown,
    crosshair_placement_deg: chRes.value,
    counter_strafe_pct: csRes.value,
    counter_strafe_shots: csRes.shots > 0 ? csRes.shots : sumIntField('counter_strafe_shots'),
    counter_strafe_good_shots: csRes.hits > 0 ? csRes.hits : sumIntField('counter_strafe_good_shots'),
    spotted_accuracy_pct: spotRes.value,
    spotted_shots: spotRes.shots > 0 ? spotRes.shots : sumIntField('spotted_shots'),
    spotted_hits: spotRes.hits > 0 ? spotRes.hits : sumIntField('spotted_hits'),
    first_shot_accuracy_pct: fsRes.value,
    first_shot_attempts: fsRes.shots > 0 ? fsRes.shots : sumIntField('first_shot_attempts'),
    first_shot_hits: fsRes.hits > 0 ? fsRes.hits : sumIntField('first_shot_hits'),
    spray_control_score: sprayRes.value,
    spray_bursts: sumIntField('spray_bursts'),
    sample_duels: sumIntField('sample_duels'),
    sample_ttd_duels: sumIntField('sample_ttd_duels'),
    hitgroup_breakdown: hitgroupOut,
    limitation: null,
  };
}

const MATCH_RATING_COMPONENT_KEYS = ['impact', 'damage', 'kast_survival', 'kills', 'support'];
const ALLOWED_MATCH_RATING_CONFIDENCE = new Set(['high', 'medium', 'low', 'unavailable']);

export function normalizeMatchRatingV5(rawMr) {
  if (!rawMr || typeof rawMr !== 'object') return null;
  const roundDec = (v, d = 2) => {
    const n = numOrNull(v);
    if (n == null) return null;
    const f = Math.pow(10, d);
    const out = Math.round(n * f) / f;
    return Object.is(out, -0) ? 0 : out;
  };
  const ratingOrNull = (v) => {
    const r = roundDec(v, 2);
    return r != null && r >= 0 && r <= 3.5 ? r : null;
  };

  const overall = ratingOrNull(rawMr.overall);
  const ctRating = ratingOrNull(rawMr.ct_rating);
  const tRating = ratingOrNull(rawMr.t_rating);
  const swingAvg = roundDec(rawMr.win_prob_swing_avg, 2);
  const swingTotal = roundDec(rawMr.win_prob_swing_total, 1);

  const rawComp = rawMr.components && typeof rawMr.components === 'object' ? rawMr.components : null;
  let components = null;
  if (rawComp) {
    const parsedComp = {};
    let hasAnyComp = false;
    for (const k of MATCH_RATING_COMPONENT_KEYS) {
      const val = ratingOrNull(rawComp[k]);
      parsedComp[k] = val;
      if (val != null) hasAnyComp = true;
    }
    if (hasAnyComp) components = parsedComp;
  }

  const rawConf = String(rawMr.confidence || '').trim().toLowerCase();
  const hasExplicitConf = ALLOWED_MATCH_RATING_CONFIDENCE.has(rawConf);
  const hasAnyMetric = (
    overall != null
    || ctRating != null
    || tRating != null
    || swingAvg != null
    || swingTotal != null
    || components != null
  );
  if (!hasAnyMetric && !hasExplicitConf) return null;

  const isUnavailable = overall == null || rawConf === 'unavailable';
  const confidence = hasExplicitConf
    ? rawConf
    : (isUnavailable ? 'unavailable' : 'medium');

  const safeOverall = isUnavailable && rawConf === 'unavailable' ? null : overall;
  const safeCt = isUnavailable && rawConf === 'unavailable' ? null : ctRating;
  const safeT = isUnavailable && rawConf === 'unavailable' ? null : tRating;
  const safeComponents = isUnavailable && rawConf === 'unavailable' ? null : components;

  return {
    version: typeof rawMr.version === 'string' && rawMr.version.trim() ? clean(rawMr.version.trim(), 16) : '1.0',
    overall: safeOverall,
    ct_rating: safeCt,
    t_rating: safeT,
    win_prob_swing_avg: swingAvg,
    win_prob_swing_total: swingTotal,
    components: safeComponents,
    confidence,
    limitation: rawMr.limitation ? clean(String(rawMr.limitation), 240) : null,
  };
}

export function aggregateMatchRatingMultiMatch(entries = []) {
  const inputList = Array.isArray(entries) ? entries : [];
  if (!inputList.length) return null;

  const roundDec = (v, d = 2) => {
    const f = Math.pow(10, d);
    const out = Math.round(v * f) / f;
    return Object.is(out, -0) ? 0 : out;
  };
  const posNumOrZero = (v) => {
    const n = numOrNull(v);
    return n != null && n > 0 ? n : 0;
  };

  const parsedEntries = inputList.map((entry) => {
    if (!entry || typeof entry !== 'object') {
      return { mr: null, rounds: 0, ctRounds: 0, tRounds: 0, swingRounds: 0 };
    }
    const rawMr = 'match_rating' in entry ? entry.match_rating : entry;
    const mr = normalizeMatchRatingV5(rawMr);
    const rounds = posNumOrZero(entry.rounds_played ?? entry.rounds);
    const ctRounds = posNumOrZero(entry.ct_rounds);
    const tRounds = posNumOrZero(entry.t_rounds);
    const swingRounds = posNumOrZero(entry.swing_rounds) || rounds;
    return { mr, rounds, ctRounds, tRounds, swingRounds };
  });

  const weightedAvg = (items, valSel, weightSel, decimals = 2) => {
    let sum = 0;
    let wSum = 0;
    let count = 0;
    for (const item of items) {
      const v = valSel(item);
      if (v == null || !Number.isFinite(v)) continue;
      const rw = weightSel ? weightSel(item) : 1;
      const w = rw != null && Number.isFinite(rw) && rw > 0 ? rw : 1;
      sum += v * w;
      wSum += w;
      count += 1;
    }
    return count > 0 && wSum > 0 ? { value: roundDec(sum / wSum, decimals), count, weight: wSum } : { value: null, count: 0, weight: 0 };
  };

  const validOverallEntries = parsedEntries.filter((e) => e.mr && e.mr.overall != null);
  const validSwingAvgEntries = parsedEntries.filter((e) => e.mr && e.mr.win_prob_swing_avg != null);
  const validSwingTotalEntries = parsedEntries.filter((e) => e.mr && e.mr.win_prob_swing_total != null);

  if (!validOverallEntries.length && !validSwingAvgEntries.length && !validSwingTotalEntries.length) {
    return null;
  }

  const overallRes = weightedAvg(
    validOverallEntries,
    (e) => e.mr.overall,
    (e) => (e.rounds > 0 ? e.rounds : 1),
    2
  );
  const ctRes = weightedAvg(
    validOverallEntries,
    (e) => e.mr.ct_rating,
    (e) => (e.ctRounds > 0 ? e.ctRounds : (e.rounds > 0 ? e.rounds * 0.5 : 1)),
    2
  );
  const tRes = weightedAvg(
    validOverallEntries,
    (e) => e.mr.t_rating,
    (e) => (e.tRounds > 0 ? e.tRounds : (e.rounds > 0 ? e.rounds * 0.5 : 1)),
    2
  );

  let swingTotalOut = null;
  if (validSwingTotalEntries.length > 0) {
    let totalSwing = 0;
    for (const e of validSwingTotalEntries) totalSwing += e.mr.win_prob_swing_total;
    swingTotalOut = roundDec(totalSwing, 1);
  }

  let swingAvgOut = null;
  if (validSwingAvgEntries.length > 0) {
    const swAvgRes = weightedAvg(
      validSwingAvgEntries,
      (e) => e.mr.win_prob_swing_avg,
      (e) => (e.swingRounds > 0 ? e.swingRounds : 1),
      2
    );
    swingAvgOut = swAvgRes.value;
  }

  let componentsOut = null;
  if (validOverallEntries.length > 0) {
    const compObj = {};
    let hasAnyComp = false;
    for (const k of MATCH_RATING_COMPONENT_KEYS) {
      const res = weightedAvg(
        validOverallEntries,
        (e) => e.mr.components?.[k] ?? null,
        (e) => (e.rounds > 0 ? e.rounds : 1),
        2
      );
      compObj[k] = res.value;
      if (res.value != null) hasAnyComp = true;
    }
    if (hasAnyComp) componentsOut = compObj;
  }

  let confidenceOut = 'unavailable';
  if (overallRes.value != null) {
    let ratedRoundsKnown = 0;
    let highWeight = 0;
    let totalWeight = 0;
    for (const e of validOverallEntries) {
      const w = e.rounds > 0 ? e.rounds : 1;
      ratedRoundsKnown += e.rounds;
      totalWeight += w;
      if (e.mr.confidence === 'high') highWeight += w;
    }
    const allHighOrMed = validOverallEntries.every((e) => e.mr.confidence === 'high' || e.mr.confidence === 'medium');
    if ((totalWeight > 0 && (highWeight / totalWeight) >= 0.5) && (ratedRoundsKnown === 0 || ratedRoundsKnown >= 8)) {
      confidenceOut = 'high';
    } else if (ratedRoundsKnown >= 4 || (ratedRoundsKnown === 0 && allHighOrMed)) {
      confidenceOut = 'medium';
    } else {
      confidenceOut = 'low';
    }
  }

  const demosTotalCount = parsedEntries.length;
  const demosWithRatingCount = validOverallEntries.length;
  const demosWithSwingCount = Math.max(validSwingAvgEntries.length, validSwingTotalEntries.length);

  let status = 'unavailable';
  if (overallRes.value != null) {
    status = demosWithRatingCount >= demosTotalCount && componentsOut?.support != null && swingAvgOut != null
      ? 'available'
      : 'limited';
  } else if (swingAvgOut != null || swingTotalOut != null) {
    status = 'limited';
  }

  const limitations = [];
  if (demosWithRatingCount > 0 && demosWithRatingCount < demosTotalCount) {
    limitations.push(`Partial MatchMind Rating coverage (${demosWithRatingCount}/${demosTotalCount} demos; legacy demos skipped).`);
  }
  if (componentsOut && componentsOut.support == null) {
    limitations.push('Support pillar omitted across checked demos; remaining weights re-normalized.');
  }
  if (overallRes.value != null && swingAvgOut == null) {
    limitations.push('Round-level Win-Probability Swing was unavailable.');
  }

  return {
    version: '1.0',
    status,
    demos_total_count: demosTotalCount,
    demos_with_rating_count: demosWithRatingCount,
    demos_with_swing_count: demosWithSwingCount,
    overall: overallRes.value,
    ct_rating: ctRes.value,
    t_rating: tRes.value,
    win_prob_swing_avg: swingAvgOut,
    win_prob_swing_total: swingTotalOut,
    components: componentsOut,
    confidence: confidenceOut,
    limitation: limitations.length ? limitations.join(' ') : null,
  };
}

export function calcHsPercentNullSafe(hsKills, kills) {
  if (kills == null || kills === '' || !Number.isFinite(Number(kills)) || Number(kills) <= 0) {
    return null;
  }
  if (hsKills == null || hsKills === '' || !Number.isFinite(Number(hsKills)) || Number(hsKills) < 0) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round((Number(hsKills) / Number(kills)) * 100)));
}

export function calcAdrNullSafe(damage, rounds) {
  if (rounds == null || rounds === '' || !Number.isFinite(Number(rounds)) || Number(rounds) <= 0) {
    return null;
  }
  if (damage == null || damage === '' || !Number.isFinite(Number(damage))) {
    return null;
  }
  return Math.max(0, Math.round((Number(damage) / Number(rounds)) * 10) / 10);
}

export function calcKdNullSafe(kills, deaths, { allowZeroDeathsAsKills = false } = {}) {
  if (kills == null || kills === '' || !Number.isFinite(Number(kills))) {
    return null;
  }
  if (deaths == null || deaths === '' || !Number.isFinite(Number(deaths)) || Number(deaths) < 0) {
    return null;
  }
  const k = Math.max(0, Number(kills));
  const d = Number(deaths);
  if (d === 0) {
    return allowZeroDeathsAsKills ? Math.round(k * 100) / 100 : null;
  }
  return Math.round((k / d) * 100) / 100;
}

export function normalizeMultiKillCounts(rawMk = null) {
  if (!rawMk || typeof rawMk !== 'object') {
    return { k2: 0, k3: 0, k4: 0, k5: 0, total: 0 };
  }
  const readCount = (val) => (val != null && val !== '' && Number.isFinite(Number(val)) ? Math.max(0, Math.round(Number(val))) : 0);
  const k2 = readCount(rawMk.k2 ?? rawMk['2k']);
  const k3 = readCount(rawMk.k3 ?? rawMk['3k']);
  const k4 = readCount(rawMk.k4 ?? rawMk['4k']);
  const k5 = readCount(rawMk.k5 ?? rawMk['5k']);
  return { k2, k3, k4, k5, total: k2 + k3 + k4 + k5 };
}

export const DEFAULT_TRADE_WINDOW_SECONDS = 5;

export function calcKastPercentNullSafe(kastRounds, roundsPlayed, { decimals = 1 } = {}) {
  if (roundsPlayed == null || roundsPlayed === '' || !Number.isFinite(Number(roundsPlayed)) || Number(roundsPlayed) <= 0) {
    return null;
  }
  if (kastRounds == null || kastRounds === '' || !Number.isFinite(Number(kastRounds)) || Number(kastRounds) < 0) {
    return null;
  }
  const rawPct = (Number(kastRounds) / Number(roundsPlayed)) * 100;
  const clamped = Math.min(100, Math.max(0, rawPct));
  const factor = Math.pow(10, Math.max(0, Math.round(decimals)));
  return Math.round(clamped * factor) / factor;
}

export function calcOpeningDuelSummaryNullSafe(openingKills, openingDeaths) {
  const hasOk = openingKills != null && openingKills !== '' && Number.isFinite(Number(openingKills));
  const hasOd = openingDeaths != null && openingDeaths !== '' && Number.isFinite(Number(openingDeaths));
  if (!hasOk && !hasOd) {
    return { kills: null, deaths: null, total: null, diff: null, winPct: null };
  }
  const ok = hasOk ? Math.max(0, Math.round(Number(openingKills))) : 0;
  const od = hasOd ? Math.max(0, Math.round(Number(openingDeaths))) : 0;
  const total = ok + od;
  return {
    kills: hasOk ? ok : null,
    deaths: hasOd ? od : null,
    total: hasOk && hasOd ? total : null,
    diff: hasOk && hasOd ? ok - od : null,
    winPct: hasOk && hasOd && total > 0 ? Math.round((ok / total) * 100) : null,
  };
}

export function isValidOpeningKillEvent(ev, { resolveTeam = null } = {}) {
  if (!ev || typeof ev !== 'object') return false;
  if (ev.type != null && ev.type !== 'kill') return false;
  const data = ev.data && typeof ev.data === 'object' ? ev.data : ev;
  if (data.credits_player_kill_stat === false || ev.credits_player_kill_stat === false) return false;
  if (data.teamkill === true || ev.teamkill === true) return false;
  const aId = String(ev.actor_id ?? ev.attacker_id ?? ev.attacker_steamid ?? '').trim();
  const vId = String(
    (Array.isArray(ev.target_ids) && ev.target_ids[0]) ||
    ev.victim_id ||
    ev.victim_steamid ||
    ''
  ).trim();
  if (!aId) return false; // World/fall/C4/unattributed death cannot be an opening duel
  if (vId && aId === vId) return false; // Self-kill / suicide
  const aTeam = typeof resolveTeam === 'function' ? resolveTeam(aId) : null;
  const vTeam = vId && typeof resolveTeam === 'function' ? resolveTeam(vId) : null;
  if (aTeam && vTeam && aTeam === vTeam) return false;
  const aSide = String(ev.side ?? data.attacker_side ?? ev.attacker_side ?? '').trim().toUpperCase();
  const vSide = String(data.victim_side ?? ev.victim_side ?? '').trim().toUpperCase();
  if ((!aTeam || !vTeam) && (aSide === 'CT' || aSide === 'T') && aSide === vSide) return false;
  return true;
}

export function calcTradeSummaryNullSafe(tradeKills, deathsTotal, untradedDeaths) {
  const hasTk = tradeKills != null && tradeKills !== '' && Number.isFinite(Number(tradeKills));
  const hasDeaths = deathsTotal != null && deathsTotal !== '' && Number.isFinite(Number(deathsTotal)) && Number(deathsTotal) >= 0;
  const hasUtd = untradedDeaths != null && untradedDeaths !== '' && Number.isFinite(Number(untradedDeaths)) && Number(untradedDeaths) >= 0;
  const deaths = hasDeaths ? Math.round(Number(deathsTotal)) : null;
  const tk = hasTk ? Math.max(0, Math.round(Number(tradeKills))) : null;
  if (deaths == null || deaths === 0) {
    return {
      tradeKills: tk,
      deathsTotal: deaths,
      deathsTraded: deaths === 0 ? 0 : null,
      untradedDeaths: deaths === 0 ? 0 : (hasUtd ? Math.max(0, Math.round(Number(untradedDeaths))) : null),
      untradedDeathPct: null,
    };
  }
  const untraded = hasUtd ? Math.min(deaths, Math.max(0, Math.round(Number(untradedDeaths)))) : null;
  const traded = untraded != null ? Math.max(0, deaths - untraded) : null;
  return {
    tradeKills: tk,
    deathsTotal: deaths,
    deathsTraded: traded,
    untradedDeaths: untraded,
    untradedDeathPct: untraded != null ? Math.min(100, Math.round((untraded / deaths) * 100)) : null,
  };
}

export function classifyClutchOutcome(won, survivedRoundEnd) {
  if (won === true) return 'won';
  if (survivedRoundEnd === true) return 'saved';
  return 'lost';
}

export function normalizeVerdictsSummaryV7(raw, fallbackMapName = '') {
  if (!raw || typeof raw !== 'object') return null;
  const srcSummary = raw.summary && typeof raw.summary === 'object' ? raw.summary : raw;
  const mapLabel = clean(fallbackMapName || '', 40);
  const statusRaw = clean(srcSummary.status || raw.status || '', 24).toLowerCase();
  if (statusRaw === 'unavailable') return null;

  const toCount = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : null);

  const rawByScope = srcSummary.by_scope && typeof srcSummary.by_scope === 'object' ? srcSummary.by_scope : null;
  const rawByConf = srcSummary.by_confidence && typeof srcSummary.by_confidence === 'object' ? srcSummary.by_confidence : null;

  let byScope = rawByScope
    ? { player: toCount(rawByScope.player) ?? 0, team: toCount(rawByScope.team) ?? 0 }
    : null;
  let byConfidence = rawByConf
    ? { high: toCount(rawByConf.high) ?? 0, medium: toCount(rawByConf.medium) ?? 0, low: toCount(rawByConf.low) ?? 0 }
    : null;

  const verdictsList = Array.isArray(raw.verdicts) ? raw.verdicts : [];
  const rawMistakesList = Array.isArray(raw.mistakes)
    ? raw.mistakes
    : verdictsList.filter((v) => v && v.polarity === 'mistake');
  if (!byScope && rawMistakesList.length > 0) {
    let sp = 0;
    let st = 0;
    for (const mk of rawMistakesList) {
      if (mk?.scope === 'team') st += 1;
      else sp += 1;
    }
    byScope = { player: sp, team: st };
  }
  if (!byConfidence && rawMistakesList.length > 0) {
    let ch = 0;
    let cm = 0;
    let cl = 0;
    for (const mk of rawMistakesList) {
      const c = String(mk?.confidence || '').toLowerCase();
      if (c === 'high') ch += 1;
      else if (c === 'low') cl += 1;
      else cm += 1;
    }
    byConfidence = { high: ch, medium: cm, low: cl };
  }

  const rawGoodPlays = Array.isArray(raw.topGoodPlays)
    ? raw.topGoodPlays
    : (Array.isArray(raw.good_plays)
        ? raw.good_plays
        : verdictsList.filter((v) => v && v.polarity === 'good_play'));
  const goodPlaysTotal = toCount(srcSummary.good_plays_total ?? raw.good_plays_total) ?? (rawGoodPlays.length > 0 ? rawGoodPlays.length : 0);

  const confOrder = { high: 3, medium: 2, low: 1 };
  const topGoodPlays = rawGoodPlays
    .filter((gp) => gp && typeof gp === 'object' && clean(gp.code || '', 48))
    .slice()
    .sort((a, b) => (confOrder[String(b.confidence || '').toLowerCase()] || 0) - (confOrder[String(a.confidence || '').toLowerCase()] || 0) || (num(b.impact_score) - num(a.impact_score)))
    .slice(0, 4)
    .map((gp) => ({
      code: clean(gp.code, 48),
      scope: gp.scope === 'team' ? 'team' : 'player',
      confidence: ['high', 'medium', 'low'].includes(String(gp.confidence || '').toLowerCase()) ? String(gp.confidence).toLowerCase() : 'medium',
      round: toCount(gp.round ?? gp.round_number),
      callout: clean(gp.callout || gp.area_callout || '', 48) || null,
      mapName: clean(gp.mapName || mapLabel || '', 40) || null,
    }));

  return {
    verdict_engine_version: clean(raw.verdict_engine_version || srcSummary.verdict_engine_version || '', 24) || null,
    is_legacy_demo: typeof raw.is_legacy_demo === 'boolean' ? raw.is_legacy_demo : null,
    recommend_reupload: typeof raw.recommend_reupload === 'boolean' ? raw.recommend_reupload : null,
    by_scope: byScope,
    by_confidence: byConfidence,
    good_plays_total: goodPlaysTotal,
    topGoodPlays,
  };
}


