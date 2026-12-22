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

export function classifyHitgroupBucket(hitgroup) {
  const h = String(hitgroup || '').trim().toLowerCase();
  if (!h || h === 'generic' || h === 'gear') return null;
  if (h === 'head') return 'head';
  if (h === 'chest') return 'chest';
  if (h === 'stomach') return 'stomach';
  return 'limb';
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
      win_pct: numOrNull(b.win_pct),
    };
  };
  return {
    attempts: numOrNull(clutches.attempts),
    wins: numOrNull(clutches.wins),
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
