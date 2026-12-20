import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import {
  normalizeServerLocale,
  tServer,
  formatServerDateByLocale,
} from '../locales/registry.js';
import {
  clean,
  num,
  numOrNull,
  scoreForMatchServer,
  getServiceAccessToken,
  downloadDriveJsonFile,
  isValidDriveFileId,
  downloadPersonalDriveJsonFile,
} from './sheets-store.js';
import {
  normMatchToken,
  verifyAiPairConsistency,
  getDemoArchivesList,
} from './demo-pipeline.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const personalMapAdviceEngine = (() => {
  const code = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'personal-map-advice.js'), 'utf8');
  const box = { module: { exports: {} }, exports: {}, console, Intl };
  vm.runInNewContext(code, box, { filename: 'public/personal-map-advice.js' });
  return box.module.exports;
})();

const _insightsHandlers = {
  sanitizePlayerCalibrationContext: null,
  computeRankBenchmarkComparison: null,
};

export function configureDemoInsightsHandlers({
  sanitizePlayerCalibrationContext,
  computeRankBenchmarkComparison,
} = {}) {
  if (typeof sanitizePlayerCalibrationContext === 'function') {
    _insightsHandlers.sanitizePlayerCalibrationContext = sanitizePlayerCalibrationContext;
  }
  if (typeof computeRankBenchmarkComparison === 'function') {
    _insightsHandlers.computeRankBenchmarkComparison = computeRankBenchmarkComparison;
  }
}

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

export function buildPlayerCoachingSignals(pm, precomputedEntry = null, roundDataReliable = true) {
  if (!pm || typeof pm !== 'object') return null;
  const strengths = [];
  const weaknesses = [];
  const excluded = [];

  const recordExcluded = (metric, reason) => {
    if (excluded.length < 12) excluded.push({ metric, reason });
  };
  const pushStrength = (sig) => {
    if (sig.denominator == null || sig.denominator <= 0 || sig.value == null || !Number.isFinite(Number(sig.value))) {
      recordExcluded(sig.metric, 'zero_denominator_or_null');
      return;
    }
    strengths.push(sig);
  };
  const pushWeakness = (sig) => {
    if (sig.denominator == null || sig.denominator <= 0 || sig.value == null || !Number.isFinite(Number(sig.value))) {
      recordExcluded(sig.metric, 'zero_denominator_or_null');
      return;
    }
    weaknesses.push(sig);
  };

  // Respect precomputed coaching_metrics exclusions if available
  const preMetrics = Array.isArray(precomputedEntry?.metrics) ? precomputedEntry.metrics : [];
  preMetrics.forEach((m) => {
    if (!m || m.eligible_for_coaching !== false) return;
    const reason = m.denominator == null || m.denominator <= 0
      ? 'zero_denominator'
      : (m.status === 'unavailable' ? 'unavailable' : 'small_sample');
    recordExcluded(m.name, reason);
  });

  const rounds = numOrNull(pm.agg?.rounds_played);
  const deaths = numOrNull(pm.agg?.deaths);
  const kills = numOrNull(pm.agg?.kills);
  const adr = numOrNull(pm.agg?.adr);
  const kd = numOrNull(pm.agg?.kd);
  const kast = numOrNull(pm.agg?.kast_pct);

  // 1. Impact / ADR
  if (rounds != null && rounds >= 5 && adr != null) {
    const conf = rounds >= 18 ? 'high' : (rounds >= 10 ? 'moderate' : 'low');
    if (adr >= 85) {
      pushStrength({ metric: 'damage_per_round', side_scope: 'overall', value: adr, unit: 'per_round', numerator: Math.round(adr * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (adr - 75) / 10, label_fa: `اثرگذاری بالای دمیج (${adr} ADR در ${rounds} راند)` });
    } else if (adr <= 62) {
      pushWeakness({ metric: 'damage_per_round', side_scope: 'overall', value: adr, unit: 'per_round', numerator: Math.round(adr * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (75 - adr) / 10, label_fa: `دمیج پایین در راندها (${adr} ADR در ${rounds} راند)` });
    }
  } else {
    recordExcluded('damage_per_round', rounds == null || rounds <= 0 ? 'zero_denominator' : 'small_sample');
  }

  // 2. K/D ratio (strictly deaths > 0 && >= 3)
  if (deaths != null && deaths >= 3 && kills != null && kd != null) {
    const conf = deaths >= 12 ? 'high' : (deaths >= 8 ? 'moderate' : 'low');
    if (kd >= 1.25) {
      pushStrength({ metric: 'kd_ratio', side_scope: 'overall', value: kd, unit: 'ratio', numerator: kills, denominator: deaths, sample_size: deaths, confidence: conf, score: (kd - 1) * 3, label_fa: `نسبت K/D قوی (${kd} با ${kills}/${deaths})` });
    } else if (kd <= 0.80) {
      pushWeakness({ metric: 'kd_ratio', side_scope: 'overall', value: kd, unit: 'ratio', numerator: kills, denominator: deaths, sample_size: deaths, confidence: conf, score: (1 - kd) * 3.2, label_fa: `افت نسبت K/D (${kd} با ${kills}/${deaths})` });
    }
  } else if (deaths === 0 || deaths == null) {
    recordExcluded('kd_ratio', 'zero_denominator');
  } else {
    recordExcluded('kd_ratio', 'small_sample');
  }

  // 3. KAST%
  if (rounds != null && rounds >= 5 && kast != null) {
    const conf = rounds >= 18 ? 'high' : (rounds >= 10 ? 'moderate' : 'low');
    if (kast >= 76) {
      pushStrength({ metric: 'kast_pct', side_scope: 'overall', value: kast, unit: 'percent', numerator: Math.round((kast / 100) * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (kast - 70) / 8, label_fa: `ثبات بالای حضور در راند (${kast}% KAST)` });
    } else if (kast <= 60) {
      pushWeakness({ metric: 'kast_pct', side_scope: 'overall', value: kast, unit: 'percent', numerator: Math.round((kast / 100) * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (70 - kast) / 8, label_fa: `راندهای کم‌اثر زیاد (${kast}% KAST)` });
    }
  }

  // 4. CT vs T side imbalance (both sides require >= 4 rounds)
  const ctR = numOrNull(pm.ct?.rounds);
  const tR = numOrNull(pm.t?.rounds);
  const ctAdr = numOrNull(pm.ct?.adr);
  const tAdr = numOrNull(pm.t?.adr);
  if (ctR != null && tR != null && ctR >= 4 && tR >= 4 && ctAdr != null && tAdr != null) {
    const diff = Math.round((ctAdr - tAdr) * 10) / 10;
    const minSample = Math.min(ctR, tR);
    const conf = minSample >= 10 ? 'moderate' : 'low';
    if (Math.abs(diff) >= 18) {
      const strongSide = diff > 0 ? 'CT' : 'T';
      const weakSide = diff > 0 ? 'T' : 'CT';
      const strongAdr = diff > 0 ? ctAdr : tAdr;
      const weakAdr = diff > 0 ? tAdr : ctAdr;
      pushStrength({ metric: `side_adr_${strongSide.toLowerCase()}`, side_scope: strongSide, value: strongAdr, unit: 'per_round', numerator: Math.round(strongAdr * (diff > 0 ? ctR : tR)), denominator: diff > 0 ? ctR : tR, sample_size: diff > 0 ? ctR : tR, confidence: conf, score: Math.abs(diff) / 14, label_fa: `برتری محسوس در ساید ${strongSide} (${strongAdr} در برابر ${weakAdr} ADR)` });
      pushWeakness({ metric: `side_adr_${weakSide.toLowerCase()}`, side_scope: weakSide, value: weakAdr, unit: 'per_round', numerator: Math.round(weakAdr * (diff > 0 ? tR : ctR)), denominator: diff > 0 ? tR : ctR, sample_size: diff > 0 ? tR : ctR, confidence: conf, score: Math.abs(diff) / 12, label_fa: `افت محسوس در ساید ${weakSide} (${weakAdr} در برابر ${strongAdr} ADR)` });
    }
  } else if ((ctR != null && ctR > 0 && ctR < 4) || (tR != null && tR > 0 && tR < 4)) {
    recordExcluded('side_split_adr_gap', 'small_sample');
  }

  // 5. Opening duels
  const ok = numOrNull(pm.openingDuels?.kills);
  const od = numOrNull(pm.openingDuels?.deaths);
  const odTotal = ok != null && od != null ? ok + od : 0;
  if (roundDataReliable && odTotal >= 3) {
    const winPct = Math.round((ok / odTotal) * 100);
    const conf = odTotal >= 10 ? 'moderate' : 'low';
    if (winPct >= 60) {
      pushStrength({ metric: 'opening_duel_win_pct', side_scope: 'overall', value: winPct, unit: 'percent', numerator: ok, denominator: odTotal, sample_size: odTotal, confidence: conf, score: (winPct - 50) / 12, label_fa: `موفقیت خوب در دوئل اول (${ok}/${odTotal} — ${winPct}%)` });
    } else if (winPct <= 40) {
      pushWeakness({ metric: 'opening_duel_win_pct', side_scope: 'overall', value: winPct, unit: 'percent', numerator: ok, denominator: odTotal, sample_size: odTotal, confidence: conf, score: (50 - winPct) / 10, label_fa: `افت در دوئل اول (${ok}/${odTotal} — ${winPct}%)` });
    }
  } else if (!roundDataReliable) {
    recordExcluded('opening_duel_win_pct', 'unreliable_rounds');
  } else if (odTotal === 0) {
    recordExcluded('opening_duel_win_pct', 'zero_denominator');
  }

  // 6. Untraded deaths
  const trDenom = numOrNull(pm.trades?.deathsTotal);
  const utd = numOrNull(pm.trades?.untradedDeaths);
  if (roundDataReliable && trDenom != null && trDenom >= 4 && utd != null) {
    const utdPct = Math.round((utd / trDenom) * 100);
    const conf = trDenom >= 10 ? 'moderate' : 'low';
    if (utdPct >= 65) {
      pushWeakness({ metric: 'untraded_death_pct', side_scope: 'overall', value: utdPct, unit: 'percent', numerator: utd, denominator: trDenom, sample_size: trDenom, confidence: conf, score: (utdPct - 50) / 15, label_fa: `نرخ بالای مرگ بی‌ترید (${utd}/${trDenom} — ${utdPct}%)` });
    } else if (utdPct <= 35) {
      pushStrength({ metric: 'untraded_death_pct', side_scope: 'overall', value: utdPct, unit: 'percent', numerator: utd, denominator: trDenom, sample_size: trDenom, confidence: conf, score: (50 - utdPct) / 15, label_fa: `تریدپذیری خوب مرگ‌ها (فقط ${utdPct}% بی‌ترید)` });
    }
  } else if (trDenom === 0 || trDenom == null) {
    recordExcluded('untraded_death_pct', 'zero_denominator');
  }

  // 7. Clutches (Phase 1 v1.2.0)
  const tac = pm.tacticalMetrics;
  if (tac && tac.status !== 'unavailable' && tac.clutches) {
    const cAtt = numOrNull(tac.clutches.attempts);
    const cWin = numOrNull(tac.clutches.wins);
    if (cAtt != null && cAtt >= 2 && cWin != null) {
      const cPct = Math.round((cWin / cAtt) * 100);
      const conf = cAtt >= 6 ? 'moderate' : 'low';
      if (cPct >= 50) {
        pushStrength({ metric: 'clutch_win_pct', side_scope: 'overall', value: cPct, unit: 'percent', numerator: cWin, denominator: cAtt, sample_size: cAtt, confidence: conf, score: 1.4 + cWin * 0.4, label_fa: `خونسردی در کلاچ (${cWin}/${cAtt} — ${cPct}%)` });
      } else if (cWin === 0 && cAtt >= 3) {
        pushWeakness({ metric: 'clutch_win_pct', side_scope: 'overall', value: 0, unit: 'percent', numerator: 0, denominator: cAtt, sample_size: cAtt, confidence: conf, score: 1.2 + cAtt * 0.25, label_fa: `از دست رفتن موقعیت‌های کلاچ (۰/${cAtt})` });
      }
    } else if (cAtt === 0) {
      recordExcluded('clutch_win_pct', 'zero_denominator');
    }
  }

  // 8. Early deaths under 20s (Phase 1 v1.2.0)
  if (roundDataReliable && tac && tac.status !== 'unavailable' && tac.early_deaths_under_20s != null && deaths != null && deaths >= 4) {
    const ed = num(tac.early_deaths_under_20s);
    const edPct = Math.round((ed / deaths) * 100);
    if (edPct >= 30) {
      pushWeakness({ metric: 'early_death_pct', side_scope: 'overall', value: edPct, unit: 'percent', numerator: ed, denominator: deaths, sample_size: deaths, confidence: deaths >= 10 ? 'moderate' : 'low', score: edPct / 22, label_fa: `مرگ زودهنگام زیر ۲۰ ثانیه (${ed}/${deaths} — ${edPct}%)` });
    }
  }

  // 9. Flash discipline
  const eb = numOrNull(pm.flashAudit?.enemyBlinds) || 0;
  const tb = numOrNull(pm.flashAudit?.teamBlinds) || 0;
  const sb = numOrNull(pm.flashAudit?.selfBlinds) || 0;
  const totalBlinds = eb + tb + sb;
  if (totalBlinds >= 4) {
    const fPct = Math.round(((tb + sb) / totalBlinds) * 100);
    const conf = totalBlinds >= 10 ? 'moderate' : 'low';
    if (fPct >= 40) {
      pushWeakness({ metric: 'friendly_blind_pct', side_scope: 'overall', value: fPct, unit: 'percent', numerator: tb + sb, denominator: totalBlinds, sample_size: totalBlinds, confidence: conf, score: fPct / 25, label_fa: `نسبت بالای فلش روی خودی/هم‌تیمی (${tb + sb}/${totalBlinds} — ${fPct}%)` });
    } else if (fPct <= 10 && eb >= 4) {
      pushStrength({ metric: 'friendly_blind_pct', side_scope: 'overall', value: fPct, unit: 'percent', numerator: tb + sb, denominator: totalBlinds, sample_size: totalBlinds, confidence: conf, score: 1.0, label_fa: `فلش‌های تمیز و مؤثر (${eb} دشمن، فقط ${fPct}% خودی)` });
    }
  }

  // 10. Unused utility on death (Phase 1 v1.2.0)
  const unused = pm.utilityAudit?.unusedOnDeath;
  if (unused && unused.status !== 'unavailable' && unused.deaths_checked != null && unused.deaths_checked >= 4 && unused.total_unused_count != null) {
    const avgUnused = Math.round((unused.total_unused_count / unused.deaths_checked) * 100) / 100;
    if (avgUnused >= 1.5) {
      pushWeakness({ metric: 'unused_utility_per_death', side_scope: 'overall', value: avgUnused, unit: 'per_death', numerator: unused.total_unused_count, denominator: unused.deaths_checked, sample_size: unused.deaths_checked, confidence: unused.deaths_checked >= 10 ? 'moderate' : 'low', score: avgUnused * 0.9, label_fa: `مردن با نارنجک مصرف‌نشده (میانگین ${avgUnused} در هر مرگ)` });
    }
  }

  // 11. Utility damage per round
  const uDmg = numOrNull(pm.agg?.utility_damage);
  if (pm.utilityAudit?.utilityStatus !== 'unavailable' && rounds != null && rounds >= 5 && uDmg != null) {
    const uDmgPr = Math.round((uDmg / rounds) * 10) / 10;
    if (uDmgPr >= 8.0) {
      pushStrength({ metric: 'utility_damage_per_round', side_scope: 'overall', value: uDmgPr, unit: 'damage_per_round', numerator: uDmg, denominator: rounds, sample_size: rounds, confidence: rounds >= 15 ? 'moderate' : 'low', score: uDmgPr / 6, label_fa: `دمیج یوتیلیتی مؤثر (${uDmg} دمیج — ${uDmgPr}/راند)` });
    }
  }

  // 12. Primary weapon precision (Phase 1 v1.2.0)
  const topRifle = (pm.weaponStats?.weapons || []).find((w) => ['rifle', 'pistol'].includes(w.category) && w.kills >= 4 && w.headshot_pct != null);
  if (topRifle && topRifle.headshot_pct >= 55) {
    pushStrength({ metric: `weapon_hs_${topRifle.weapon_id}`, side_scope: 'overall', value: topRifle.headshot_pct, unit: 'percent', numerator: topRifle.headshot_kills, denominator: topRifle.kills, sample_size: topRifle.kills, confidence: topRifle.kills >= 10 ? 'moderate' : 'low', score: (topRifle.headshot_pct - 40) / 20, label_fa: `دقت هدشات بالا با ${topRifle.display_name} (${topRifle.headshot_pct}% از ${topRifle.kills} کیل)` });
  }

  const cleanOut = (arr) => arr
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ score, ...rest }) => rest);
  const topStrengths = cleanOut(strengths);
  const topWeaknesses = cleanOut(weaknesses);
  const evidenceQuality = !roundDataReliable || (rounds != null && rounds < 6)
    ? 'low'
    : (rounds != null && rounds >= 18 ? 'high' : 'moderate');

  return {
    top_strengths: topStrengths,
    top_weaknesses: topWeaknesses,
    excluded_unavailable_or_zero_denom: excluded,
    evidence_quality: evidenceQuality,
    sample_rounds: rounds != null ? Math.floor(rounds) : 0,
  };
}

export function computeDossierCoachingInsights(primaryDoc, dataPlayers = [], dataMatches = [], targetPlayerQuery = '', deepDoc = null, reportDoc = null, locale = 'fa') {
  if (!primaryDoc) return null;
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  const isOverview = primaryDoc.contract === 'cs2-ai-overview';
  const lookup = buildDossierPlayerLookup(primaryDoc, dataPlayers, reportDoc);
  const roster = resolveDossierTeamRoster(primaryDoc, dataPlayers, dataMatches, reportDoc, locale);
  const players = Array.isArray(primaryDoc.players) ? primaryDoc.players : [];
  const tickRate = Math.max(32, Math.round(num(primaryDoc.match?.tick_rate) || 64));
  const tradeWindowTicks = tickRate * 5;

  const teamBuckets = new Map();
  roster.teams.forEach((t) => {
    teamBuckets.set(t.teamId, {
      teamId: t.teamId,
      teamName: t.teamName,
      officialScore: t.officialScore,
      roundsWon: 0,
      ctPlayed: 0,
      ctWon: 0,
      tPlayed: 0,
      tWon: 0,
      pistolPlayed: 0,
      pistolWon: 0,
      otPlayed: 0,
      otWon: 0,
      bombPlants: 0,
      postPlantWins: 0,
      enemyPlantedAgainstCT: 0,
      ctRetakeWins: 0,
      ctDefuses: 0,
      openingKills: 0,
      openingKillRoundWins: 0,
      enemyBlinds: 0,
      teamBlinds: 0,
      selfBlinds: 0,
      utilityThrown: { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0 },
      utilityDamage: 0,
      winReasons: { bomb_exploded: 0, bomb_defused: 0, ct_elim: 0, t_elim: 0, time_expired: 0 },
      maxLossStreakCT: 0,
      maxLossStreakT: 0,
      _curLossCT: 0,
      _curLossT: 0,
      rosterNames: [],
    });
  });

  players.forEach((p) => {
    const tid = roster.playerTeamById.get(String(p.player_id));
    const pName = (lookup.get(String(p.player_id)) || {}).displayName || p.display_name;
    if (tid && teamBuckets.has(tid)) {
      teamBuckets.get(tid).rosterNames.push(pName);
    }
  });

  if (isOverview) {
    const pairCheck = deepDoc ? verifyAiPairConsistency(primaryDoc, deepDoc) : { ok: true, unverified: true };
    if (!pairCheck.ok) {
      return {
        pair_verified: false,
        error: pairCheck.error,
        map_name: primaryDoc.match?.map_name || null,
        quality_status: 'invalid',
        quality_warnings: [pairCheck.error],
      };
    }

    const reportResult = Array.isArray(reportDoc?.results) && reportDoc.results[0] ? reportDoc.results[0] : (reportDoc || {});
    const mvpsBySid = reportResult?.web_preview?.mvps_by_steamid || reportDoc?.web_preview?.mvps_by_steamid || {};
    const scoreboardBySid = reportResult?.web_preview?.scoreboard_by_steamid || reportDoc?.web_preview?.scoreboard_by_steamid || {};

    const deepRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
    const deepRoundByNum = new Map(deepRounds.map((r) => [Number(r.round_number), r]));
    const ovRounds = Array.isArray(primaryDoc.rounds) ? primaryDoc.rounds : [];
    const ovRoundByNum = new Map(ovRounds.map((r) => [Number(r.round_number), r]));
    const allRoundSource = deepRounds.length ? deepRounds : ovRounds;
    const hasNumberedHalf = allRoundSource.some((r) => r?.half != null && Number(r.half) >= 1);
    const isKnifeRoundEntry = (r) => r?.phase === 'knife' || (!deepRounds.length && hasNumberedHalf && r?.half === null);
    const nonKnifeRounds = allRoundSource.filter((r) => !isKnifeRoundEntry(r));
    const roundMetricsReliable = nonKnifeRounds.length > 0 && nonKnifeRounds.every((r) => {
      const dr = deepRoundByNum.get(Number(r.round_number));
      const ovr = ovRoundByNum.get(Number(r.round_number));
      const roundStatus = ovr?.quality_status || r.quality_status || dr?.boundaries?.status || 'unknown';
      return roundStatus === 'valid' && (!dr || dr.boundaries?.status === 'valid');
    });

    const [teamAId, teamBId] = roster.teams.map((t) => t.teamId);
    const rawIdToTeamId = new Map();
    roster.teams.forEach((t) => {
      rawIdToTeamId.set(t.teamId, t.teamId);
      if (t.rawDemoTeamId) rawIdToTeamId.set(t.rawDemoTeamId, t.teamId);
    });
    const mapTeamId = (rawTid) => (rawTid ? (rawIdToTeamId.get(String(rawTid)) || String(rawTid)) : null);

    // Phase 1 v1.2.0 team-level authoritative summaries (absent/null on v1.1.0 documents)
    const teamUtilOverview = primaryDoc.summary?.utility_summary || null;
    const teamUtilV2ByTeamId = new Map();
    if (Array.isArray(teamUtilOverview?.by_team)) {
      teamUtilOverview.by_team.forEach((entry) => {
        const tid = mapTeamId(entry?.team_id);
        if (tid) teamUtilV2ByTeamId.set(tid, entry);
      });
    }
    const matchTacticalV2 = primaryDoc.tactical_metrics || null;
    const teamTacticalV2ByTeamId = new Map();
    if (Array.isArray(matchTacticalV2?.by_team)) {
      matchTacticalV2.by_team.forEach((entry) => {
        const tid = mapTeamId(entry?.team_id);
        if (tid) teamTacticalV2ByTeamId.set(tid, entry);
      });
    }
    const matchEconV2 = primaryDoc.economy_breakdown || null;
    const teamEconV2ByTeamId = new Map();
    if (Array.isArray(matchEconV2?.by_team)) {
      matchEconV2.by_team.forEach((entry) => {
        const tid = mapTeamId(entry?.team_id);
        if (tid) teamEconV2ByTeamId.set(tid, entry);
      });
    }
    const teamSideSplitsV2ByTeamId = new Map();
    if (Array.isArray(primaryDoc.teams)) {
      primaryDoc.teams.forEach((tEntry) => {
        const tid = mapTeamId(tEntry?.team_id);
        if (tid && tEntry?.side_splits && typeof tEntry.side_splits === 'object') {
          teamSideSplitsV2ByTeamId.set(tid, tEntry.side_splits);
        }
      });
    }
    const hasAuthoritativeTeamUtilV2 = Boolean(teamUtilOverview && teamUtilOverview.status !== 'unavailable' && teamUtilV2ByTeamId.size > 0);
    const hasV12UtilitySummary = Boolean(
      (teamUtilOverview && teamUtilOverview.status !== 'unavailable') ||
      players.some((p) => p?.utility_summary && p.utility_summary.status !== 'unavailable')
    );
    const hasV12TacticalMetrics = Boolean(
      (matchTacticalV2 && matchTacticalV2.status !== 'unavailable') ||
      players.some((p) => p?.tactical_metrics && p.tactical_metrics.status !== 'unavailable')
    );
    const hasV12SideSplits = Boolean(
      teamSideSplitsV2ByTeamId.size > 0 ||
      players.some((p) => p?.side_splits && (p.side_splits.CT || p.side_splits.T))
    );
    const hasV12EconomyBreakdown = Boolean(matchEconV2 && matchEconV2.status !== 'unavailable');
    const hasV12WeaponStats = players.some((p) => p?.weapon_stats && p.weapon_stats.status !== 'unavailable');
    const covCalloutsStatus = primaryDoc.coverage?.map_callouts?.status || 'unavailable';
    const hasV12MapCallouts = Boolean(
      covCalloutsStatus === 'available' ||
      covCalloutsStatus === 'partial' ||
      ovRounds.some((r) => Boolean(r?.bomb_plant_callout)) ||
      players.some((p) => (p?.tactical_metrics?.hotspot_kill_callouts?.length || 0) > 0 || (p?.tactical_metrics?.hotspot_death_callouts?.length || 0) > 0)
    );
    const hasKnifePrefix = allRoundSource.some((r) => isKnifeRoundEntry(r));
    const pistolRoundNumbers = [];

    const roundInfoMap = new Map();
    const eventsByRound = new Map();
    const perPlayerRoundMap = new Map(); // pid -> Map(rn -> stats)
    players.forEach((p) => perPlayerRoundMap.set(String(p.player_id), new Map()));
    const tradedVictimEvents = new Set();

    let liveRoundOrdinal = 0;
    nonKnifeRounds.forEach((r) => {
      liveRoundOrdinal += 1;
      const rn = Number(r.round_number);
      const dr = deepRoundByNum.get(rn) || r;
      const ovr = ovRoundByNum.get(rn) || null;
      const sideByTeam = {};
      if (dr.side_by_team && typeof dr.side_by_team === 'object') {
        for (const [k, v] of Object.entries(dr.side_by_team)) {
          const mappedTid = mapTeamId(k);
          if (v === 'CT' || v === 'T') sideByTeam[mappedTid] = v;
        }
      }
      const ctTeamId = Object.keys(sideByTeam).find((k) => sideByTeam[k] === 'CT') || teamAId;
      const tTeamId = Object.keys(sideByTeam).find((k) => sideByTeam[k] === 'T') || (ctTeamId === teamAId ? teamBId : teamAId);
      const wSide = dr?.outcome?.winner_side || ovr?.winner_side || r?.winner_side || null;
      const rawWinnerTid = dr?.outcome?.winner_team_id || ovr?.winner_team_id || r?.winner_team_id || null;
      const winnerTeamId = rawWinnerTid ? mapTeamId(rawWinnerTid) : (wSide === 'CT' ? ctTeamId : wSide === 'T' ? tTeamId : null);
      const reasonRaw = dr?.outcome?.reason || '';
      const reasonLabel = normalizeReasonLabel(reasonRaw, locale);
      const rEvs = Array.isArray(dr.events) ? [...dr.events].sort((a, b) => num(a.tick) - num(b.tick)) : [];
      eventsByRound.set(rn, rEvs);

      const killsInRound = rEvs.filter((e) => e.type === 'kill' && e.data?.credits_player_kill_stat !== false);
      const bombPlanted = rEvs.some((e) => e.type === 'bomb' && (e.data?.event === 'planted' || e.data?.action === 'planted')) || Boolean(ovr?.bomb_plant_callout);
      const bombDefused = rEvs.some((e) => e.type === 'bomb' && (e.data?.event === 'defused' || e.data?.action === 'defused'));
      const firstKill = killsInRound[0] || null;
      const specialTags = Array.isArray(ovr?.economy_special_tags)
        ? ovr.economy_special_tags
        : (Array.isArray(dr?.economy?.special_tags) ? dr.economy.special_tags : []);
      const isPistol = specialTags.includes('pistol_round')
        ? true
        : (specialTags.length > 0 && ovr?.economy_tag_by_team
            ? Object.values(ovr.economy_tag_by_team).includes('pistol')
            : (hasKnifePrefix ? (liveRoundOrdinal === 1 || liveRoundOrdinal === 13) : (rn === 1 || rn === 13)));
      if (isPistol) pistolRoundNumbers.push(rn);
      const isOT = dr.phase === 'overtime' || (ovr?.half != null && ovr.half >= 3) || liveRoundOrdinal >= 25;

      roundInfoMap.set(rn, {
        roundNumber: rn,
        ctTeamId,
        tTeamId,
        sideByTeam,
        wSide,
        winnerTeamId,
        reasonRaw,
        reasonLabel,
        bombPlanted,
        bombDefused,
        isPistol,
        isOT,
        bombPlantCallout: ovr?.bomb_plant_callout || dr?.tactical_summary?.bomb_plant_callout || null,
        economySpecialTags: specialTags,
        clutchSummary: ovr?.clutch_summary || null,
        isTurningPoint: Boolean(ovr?.is_turning_point),
        turningPointReason: ovr?.turning_point_reason || null,
        turningPointScore: numOrNull(ovr?.turning_point_score),
        qualityStatus: ovr?.quality_status || r.quality_status || dr.boundaries?.status || 'valid',
      });

      const ctBucket = teamBuckets.get(ctTeamId);
      const tBucket = teamBuckets.get(tTeamId);
      if (ctBucket && tBucket) {
        ctBucket.ctPlayed += 1;
        tBucket.tPlayed += 1;
        if (isPistol) {
          ctBucket.pistolPlayed += 1;
          tBucket.pistolPlayed += 1;
        }
        if (isOT) {
          ctBucket.otPlayed += 1;
          tBucket.otPlayed += 1;
        }
        if (bombPlanted) {
          tBucket.bombPlants += 1;
          ctBucket.enemyPlantedAgainstCT += 1;
          if (wSide === 'T') tBucket.postPlantWins += 1;
          if (wSide === 'CT') ctBucket.ctRetakeWins += 1;
        }
        if (bombDefused) ctBucket.ctDefuses += 1;

        if (firstKill?.actor_id) {
          const fkTeam = roster.playerTeamById.get(String(firstKill.actor_id));
          if (fkTeam && teamBuckets.has(fkTeam)) {
            const fb = teamBuckets.get(fkTeam);
            fb.openingKills += 1;
            if (fkTeam === winnerTeamId) fb.openingKillRoundWins += 1;
          }
        }

        if (wSide === 'CT') {
          ctBucket.roundsWon += 1;
          ctBucket.ctWon += 1;
          if (isPistol) ctBucket.pistolWon += 1;
          if (isOT) ctBucket.otWon += 1;
          ctBucket._curLossCT = 0;
          tBucket._curLossT += 1;
          tBucket.maxLossStreakT = Math.max(tBucket.maxLossStreakT, tBucket._curLossT);
          if (String(reasonRaw).includes('defus') || Number(reasonRaw) === 7) ctBucket.winReasons.bomb_defused += 1;
          else if (String(reasonRaw).includes('time') || String(reasonRaw).includes('saved') || Number(reasonRaw) === 12) ctBucket.winReasons.time_expired += 1;
          else ctBucket.winReasons.ct_elim += 1;
        } else if (wSide === 'T') {
          tBucket.roundsWon += 1;
          tBucket.tWon += 1;
          if (isPistol) tBucket.pistolWon += 1;
          if (isOT) tBucket.otWon += 1;
          tBucket._curLossT = 0;
          ctBucket._curLossCT += 1;
          ctBucket.maxLossStreakCT = Math.max(ctBucket.maxLossStreakCT, ctBucket._curLossCT);
          if (String(reasonRaw).includes('exploded') || Number(reasonRaw) === 1) tBucket.winReasons.bomb_exploded += 1;
          else tBucket.winReasons.t_elim += 1;
        }
      }

      // Compute per-player round contributions & trade links from the single canonical event stream
      const ensurePR = (pid) => {
        if (!pid || !perPlayerRoundMap.has(pid)) return null;
        const m = perPlayerRoundMap.get(pid);
        if (!m.has(rn)) {
          const tid = roster.playerTeamById.get(pid);
          const inferredSide = tid && sideByTeam[tid] ? sideByTeam[tid] : null;
          m.set(rn, {
            side: inferredSide,
            kills: 0,
            deaths: 0,
            assists: 0,
            hs: 0,
            dmg: 0,
            dmgRecv: 0,
            ok: 0,
            od: 0,
            tk: 0,
            utilThrown: { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 },
            knifeShots: 0,
          });
        }
        return m.get(rn);
      };

      for (let i = 0; i < killsInRound.length; i++) {
        const k1 = killsInRound[i];
        const v1 = Array.isArray(k1.target_ids) ? k1.target_ids[0] : null;
        for (let j = i + 1; j < killsInRound.length; j++) {
          const k2 = killsInRound[j];
          if (num(k2.tick) - num(k1.tick) > tradeWindowTicks) break;
          const v2 = Array.isArray(k2.target_ids) ? k2.target_ids[0] : null;
          if (v2 && v2 === k1.actor_id && k2.side && k2.side === k1.data?.victim_side) {
            tradedVictimEvents.add(k1);
            const tEntry = ensurePR(String(k2.actor_id));
            if (tEntry) tEntry.tk += 1;
            break;
          }
        }
      }

      rEvs.forEach((ev) => {
        const aPid = ev.actor_id ? String(ev.actor_id) : '';
        const tPids = Array.isArray(ev.target_ids) ? ev.target_ids.map(String) : [];
        if (ev.type === 'kill' && ev.data?.credits_player_kill_stat !== false) {
          const vPid = tPids[0] || '';
          const assPid = ev.data?.assister_id ? String(ev.data.assister_id) : (tPids[1] || '');
          if (aPid && aPid !== vPid) {
            const ae = ensurePR(aPid);
            if (ae) {
              ae.kills += 1;
              if (ev.data?.headshot) ae.hs += 1;
              if (!ae.side && (ev.side === 'CT' || ev.side === 'T')) ae.side = ev.side;
              if (ev === firstKill) ae.ok += 1;
            }
          }
          if (vPid && vPid !== aPid) {
            const ve = ensurePR(vPid);
            if (ve) {
              ve.deaths += 1;
              if (!ve.side && (ev.data?.victim_side === 'CT' || ev.data?.victim_side === 'T')) ve.side = ev.data.victim_side;
              if (ev === firstKill) ve.od += 1;
            }
          }
          if (assPid && assPid !== aPid && assPid !== vPid) {
            const ase = ensurePR(assPid);
            if (ase) ase.assists += 1;
          }
        } else if (ev.type === 'damage') {
          const vPid = tPids[0] || '';
          const aSide = ev.side;
          const vSide = ev.data?.victim_side;
          if (aPid && aPid !== vPid && (!aSide || !vSide || aSide !== vSide)) {
            const dmgVal = num(ev.data?.damage_health ?? ev.data?.damage);
            const ae = ensurePR(aPid);
            if (ae) {
              ae.dmg += dmgVal;
              if (!ae.side && (aSide === 'CT' || aSide === 'T')) ae.side = aSide;
            }
            const ve = ensurePR(vPid);
            if (ve) ve.dmgRecv += dmgVal;
          }
        } else if (ev.type === 'grenade_throw') {
          const uType = classifyUtilityWeapon(ev.weapon_id);
          if (aPid && uType) {
            const ae = ensurePR(aPid);
            if (ae) ae.utilThrown[uType] += 1;
          }
        } else if (ev.type === 'shot' && aPid) {
          const slug = cleanWeaponSlug(ev.weapon_id);
          if (slug.includes('knife') || slug.includes('bayonet') || slug.includes('karambit')) {
            const ae = ensurePR(aPid);
            if (ae) ae.knifeShots += 1;
          }
        }
      });

      // If no shot-level knife or grenade_throw events matched a throw record, count utility_throws without double counting grenade_throw
      if (!rEvs.some((e) => e.type === 'grenade_throw') && Array.isArray(dr.utility_throws)) {
        dr.utility_throws.forEach((ut) => {
          const aPid = ut.player_id ? String(ut.player_id) : '';
          const uType = classifyUtilityWeapon(ut.utility_type);
          if (aPid && uType) {
            const ae = ensurePR(aPid);
            if (ae) ae.utilThrown[uType] += 1;
          }
        });
      }
    });

    const playerMetrics = players.map((p) => {
      const pid = String(p.player_id);
      const info = lookup.get(pid) || {};
      const sid = info.steamid || pid.replace(/^steam:/, '');
      const displayName = info.displayName || p.display_name;
      const teamId = roster.playerTeamById.get(pid) || null;
      const teamName = teamId ? roster.teamNameById.get(teamId) || teamId : (isEn ? 'Unknown' : 'نامشخص');
      const st = p.stats || {};
      const sb = scoreboardBySid[sid] || {};

      const ct = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
      const t = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
      const pistol = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
      const ot = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
      const multikills = { k2: 0, k3: 0, k4: 0, k5: 0 };
      const utilThrown = { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 };
      let zeroUtilRounds = 0;
      let knifeShots = 0;
      let openKillTeamWins = 0;
      let openKillTotal = 0;
      let openDeathTeamWins = 0;
      let openDeathTotal = 0;
      const roundDigests = [];
      const pRoundMap = perPlayerRoundMap.get(pid) || new Map();

      nonKnifeRounds.forEach((r) => {
        const rn = Number(r.round_number);
        const rInfo = roundInfoMap.get(rn);
        if (!rInfo) return;
        const pr = pRoundMap.get(rn) || {
          side: teamId && rInfo.sideByTeam[teamId] ? rInfo.sideByTeam[teamId] : null,
          kills: 0, deaths: 0, assists: 0, hs: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, tk: 0,
          utilThrown: { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 },
          knifeShots: 0,
        };
        const side = pr.side === 'CT' || pr.side === 'T' ? pr.side : null;
        const sideBucket = side === 'CT' ? ct : side === 'T' ? t : null;
        if (sideBucket) {
          sideBucket.rounds += 1;
          sideBucket.kills += pr.kills;
          sideBucket.deaths += pr.deaths;
          sideBucket.assists += pr.assists;
          sideBucket.dmg += pr.dmg;
          sideBucket.dmgRecv += pr.dmgRecv;
          sideBucket.ok += pr.ok;
          sideBucket.od += pr.od;
          sideBucket.hs += pr.hs;
          sideBucket.tk += pr.tk;
        }
        if (rInfo.isPistol) {
          pistol.rounds += 1;
          pistol.kills += pr.kills;
          pistol.deaths += pr.deaths;
          pistol.dmg += pr.dmg;
        }
        if (rInfo.isOT) {
          ot.rounds += 1;
          ot.kills += pr.kills;
          ot.deaths += pr.deaths;
          ot.dmg += pr.dmg;
        }
        if (pr.kills === 2) multikills.k2 += 1;
        else if (pr.kills === 3) multikills.k3 += 1;
        else if (pr.kills === 4) multikills.k4 += 1;
        else if (pr.kills >= 5) multikills.k5 += 1;

        if (pr.ok > 0) {
          openKillTotal += 1;
          if (teamId && rInfo.winnerTeamId === teamId) openKillTeamWins += 1;
        }
        if (pr.od > 0) {
          openDeathTotal += 1;
          if (teamId && rInfo.winnerTeamId === teamId) openDeathTeamWins += 1;
        }

        let roundUtilCount = 0;
        Object.entries(pr.utilThrown).forEach(([uKey, uVal]) => {
          utilThrown[uKey] += uVal;
          if (uKey !== 'decoy') {
            roundUtilCount += uVal;
            if (!hasAuthoritativeTeamUtilV2 && teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).utilityThrown[uKey] += uVal;
          }
        });
        if (roundUtilCount === 0) zeroUtilRounds += 1;
        knifeShots += pr.knifeShots;

        roundDigests.push({
          roundNumber: rn,
          side: side || '?',
          wonRound: Boolean(teamId && rInfo.winnerTeamId === teamId),
          kills: pr.kills,
          deaths: pr.deaths,
          damage: pr.dmg,
          openingKill: pr.ok,
          openingDeath: pr.od,
          utilThrown: roundUtilCount,
          reasonLabel: rInfo.reasonLabel,
          impactScore: pr.kills * 2 + (pr.ok ? 1.5 : 0) + pr.tk * 0.8 + pr.dmg / 100 - pr.deaths * 1.1 - pr.od * 1.5,
        });
      });

      const killWeapons = {};
      const killHsWeapons = {};
      const killedByWeapons = {};
      const killedByPlayers = {};
      const hitgroups = { head: 0, chest: 0, stomach: 0, limb: 0 };
      let hitgroupDmgTotal = 0;
      let heDamage = 0;
      let molotovDamage = 0;
      let deathsTotal = 0;
      let deathsTraded = 0;
      let enemyBlinds = 0;
      let effectiveEnemyBlinds = 0;
      let enemyBlindDurSum = 0;
      let teamBlinds = 0;
      let selfBlinds = 0;
      const teamBlindRounds = {};

      for (const [rn, rEvs] of eventsByRound.entries()) {
        if (!roundInfoMap.has(rn)) continue;
        rEvs.forEach((ev) => {
          const aPid = ev.actor_id ? String(ev.actor_id) : '';
          const vPid = Array.isArray(ev.target_ids) ? String(ev.target_ids[0] || '') : '';
          if (ev.type === 'kill' && ev.data?.credits_player_kill_stat !== false) {
            if (aPid === pid) {
              const w = cleanWeaponSlug(ev.weapon_id);
              killWeapons[w] = (killWeapons[w] || 0) + 1;
              if (ev.data?.headshot) killHsWeapons[w] = (killHsWeapons[w] || 0) + 1;
            }
            if (vPid === pid) {
              deathsTotal += 1;
              if (tradedVictimEvents.has(ev)) deathsTraded += 1;
              const kw = cleanWeaponSlug(ev.weapon_id);
              killedByWeapons[kw] = (killedByWeapons[kw] || 0) + 1;
              const killerName = resolveDossierActorLabel(aPid, lookup) || aPid;
              if (killerName) killedByPlayers[killerName] = (killedByPlayers[killerName] || 0) + 1;
            }
          } else if (ev.type === 'damage' && aPid === pid && ev.side !== ev.data?.victim_side) {
            const dmgH = num(ev.data?.damage_health ?? ev.data?.damage);
            const w = cleanWeaponSlug(ev.weapon_id);
            if (w.includes('hegrenade')) heDamage += dmgH;
            else if (w.includes('inferno') || w.includes('molotov') || w.includes('incgrenade')) molotovDamage += dmgH;
            const hg = classifyHitgroupBucket(ev.data?.hitgroup);
            if (hg && dmgH > 0) {
              hitgroups[hg] += dmgH;
              hitgroupDmgTotal += dmgH;
            }
          } else if (ev.type === 'blind' && aPid === pid) {
            const dur = num(ev.data?.duration_seconds ?? ev.data?.duration);
            if (vPid === pid) {
              selfBlinds += 1;
              if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).selfBlinds += 1;
            } else if (ev.side && ev.side === ev.data?.victim_side) {
              teamBlinds += 1;
              teamBlindRounds[rn] = (teamBlindRounds[rn] || 0) + 1;
              if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).teamBlinds += 1;
            } else {
              enemyBlinds += 1;
              enemyBlindDurSum += dur;
              if (dur >= 1.2) effectiveEnemyBlinds += 1;
              if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).enemyBlinds += 1;
            }
          }
        });
      }

      // Phase 1 v1.2.0 per-player authoritative blocks (null/undefined on v1.1.0 documents)
      const pUtilV2 = p.utility_summary && p.utility_summary.status !== 'unavailable' ? p.utility_summary : null;
      const pTacV2 = p.tactical_metrics && typeof p.tactical_metrics === 'object' ? p.tactical_metrics : null;
      const pSideSplitsRaw = p.side_splits && typeof p.side_splits === 'object' ? p.side_splits : null;
      const pSideSplitsV2 = pSideSplitsRaw
        ? {
            CT: normalizePlayerSideStatsV2(pSideSplitsRaw.CT),
            T: normalizePlayerSideStatsV2(pSideSplitsRaw.T),
          }
        : null;
      const pWeaponStatsV2 = normalizePlayerWeaponStatsV2(p.weapon_stats);
      const killHotspots = normalizeCalloutHotspots(pTacV2?.hotspot_kill_callouts, 3);
      const deathHotspots = normalizeCalloutHotspots(pTacV2?.hotspot_death_callouts, 3);

      const effUtilThrown = pUtilV2?.throws
        ? {
            flashbang: pUtilV2.throws.flashbang != null ? num(pUtilV2.throws.flashbang) : utilThrown.flashbang,
            smokegrenade: pUtilV2.throws.smokegrenade != null ? num(pUtilV2.throws.smokegrenade) : utilThrown.smokegrenade,
            hegrenade: pUtilV2.throws.hegrenade != null ? num(pUtilV2.throws.hegrenade) : utilThrown.hegrenade,
            molotov_inc: pUtilV2.throws.molotov_inc != null ? num(pUtilV2.throws.molotov_inc) : utilThrown.molotov_inc,
            decoy: pUtilV2.throws.decoy != null ? num(pUtilV2.throws.decoy) : utilThrown.decoy,
          }
        : utilThrown;
      const effHeDamage = pUtilV2?.he_damage != null ? num(pUtilV2.he_damage) : heDamage;
      const effMolotovDamage = pUtilV2?.molotov_damage != null ? num(pUtilV2.molotov_damage) : molotovDamage;
      const effTotalUtilDamage = pUtilV2?.total_utility_damage != null
        ? num(pUtilV2.total_utility_damage)
        : (st.utility_damage != null ? num(st.utility_damage) : (effHeDamage + effMolotovDamage));

      if (!hasAuthoritativeTeamUtilV2 && teamId && teamBuckets.has(teamId)) {
        teamBuckets.get(teamId).utilityDamage += effTotalUtilDamage;
      }

      const roundsPlayed = Math.max(1, num(st.rounds_played) || nonKnifeRounds.length);
      const totalKills = st.kills != null ? num(st.kills) : (ct.kills + t.kills);
      const totalDeaths = st.deaths != null ? num(st.deaths) : (ct.deaths + t.deaths);
      const totalHsKills = st.headshot_kills != null ? num(st.headshot_kills) : (ct.hs + t.hs);

      const effEnemyBlindsOut = pUtilV2?.enemy_blinds != null
        ? num(pUtilV2.enemy_blinds)
        : (st.enemy_blinds != null && !deepRounds.length ? num(st.enemy_blinds) : enemyBlinds);
      const effTeamBlindsOut = pUtilV2?.team_blinds != null
        ? num(pUtilV2.team_blinds)
        : (st.team_blinds != null && !deepRounds.length ? num(st.team_blinds) : teamBlinds);
      const effSelfBlindsOut = pUtilV2?.self_blinds != null
        ? num(pUtilV2.self_blinds)
        : (st.self_blinds != null && !deepRounds.length ? num(st.self_blinds) : selfBlinds);
      const effEffectiveBlindsOut = pUtilV2?.effective_blinds != null ? num(pUtilV2.effective_blinds) : effectiveEnemyBlinds;
      const effEnemyBlindDurTotal = pUtilV2?.enemy_blind_duration_seconds != null ? num(pUtilV2.enemy_blind_duration_seconds) : enemyBlindDurSum;
      const effTeamBlindDurTotal = pUtilV2?.team_blind_duration_seconds != null ? num(pUtilV2.team_blind_duration_seconds) : null;
      const effFlashAssists = pUtilV2?.flash_assists != null
        ? num(pUtilV2.flash_assists)
        : (sb.flash_assists != null ? num(sb.flash_assists) : null);

      const totalBlinds = effEnemyBlindsOut + effTeamBlindsOut + effSelfBlindsOut;
      const totalUtilCount = effUtilThrown.flashbang + effUtilThrown.smokegrenade + effUtilThrown.hegrenade + effUtilThrown.molotov_inc;
      const okTotal = st.opening_kills != null ? num(st.opening_kills) : (ct.ok + t.ok);
      const odTotal = st.opening_deaths != null ? num(st.opening_deaths) : (ct.od + t.od);
      const tkTotal = st.trade_kills != null ? num(st.trade_kills) : (ct.tk + t.tk);
      const utdTotal = st.untraded_deaths != null ? num(st.untraded_deaths) : Math.max(0, deathsTotal - deathsTraded);
      const deathsDenom = deathsTotal || totalDeaths;

      const formatSide = (b, v2) => {
        // When deep event timeline is absent (overview-only v1.2.0 read), hydrate CT/T from authoritative side_splits
        const useV2 = Boolean(v2 && v2.rounds_played != null && (!deepRounds.length || b.rounds === 0));
        if (useV2) {
          const rPlayed = num(v2.rounds_played);
          const killsV = num(v2.kills);
          const deathsV = num(v2.deaths);
          const okV = num(v2.opening_kills);
          const odV = num(v2.opening_deaths);
          const hsV = num(v2.headshot_kills);
          return {
            rounds: rPlayed,
            roundsWon: numOrNull(v2.rounds_won),
            kills: killsV,
            deaths: deathsV,
            assists: num(v2.assists),
            kd: v2.kd_ratio != null ? Math.round(num(v2.kd_ratio) * 100) / 100 : (deathsV ? Math.round((killsV / deathsV) * 100) / 100 : null),
            adr: v2.adr != null ? Math.round(num(v2.adr) * 10) / 10 : null,
            hsPct: killsV > 0 && v2.headshot_kills != null ? Math.round((hsV / killsV) * 100) : null,
            kastPct: numOrNull(v2.kast_pct),
            openingKills: v2.opening_kills != null ? okV : null,
            openingDeaths: v2.opening_deaths != null ? odV : null,
            openingWinPct: v2.opening_kills != null && v2.opening_deaths != null && okV + odV > 0 ? Math.round((okV / (okV + odV)) * 100) : null,
            tradeKills: numOrNull(v2.trade_kills),
            untradedDeaths: numOrNull(v2.untraded_deaths),
            utilityDamage: numOrNull(v2.utility_damage),
            clutchesWon: numOrNull(v2.clutches_won),
            damageReceivedPerRound: b.rounds ? Math.round((b.dmgRecv / b.rounds) * 10) / 10 : null,
            source: 'side_splits_v2',
          };
        }
        return {
          rounds: b.rounds,
          roundsWon: v2 ? numOrNull(v2.rounds_won) : null,
          kills: b.kills,
          deaths: b.deaths,
          assists: b.assists,
          kd: Math.round((b.deaths ? b.kills / b.deaths : b.kills) * 100) / 100,
          adr: b.rounds ? Math.round((b.dmg / b.rounds) * 10) / 10 : 0,
          hsPct: b.kills ? Math.round((b.hs / b.kills) * 100) : 0,
          kastPct: v2 ? numOrNull(v2.kast_pct) : null,
          openingKills: b.ok,
          openingDeaths: b.od,
          openingWinPct: b.ok + b.od > 0 ? Math.round((b.ok / (b.ok + b.od)) * 100) : null,
          tradeKills: b.tk,
          untradedDeaths: v2 ? numOrNull(v2.untraded_deaths) : null,
          utilityDamage: v2 ? numOrNull(v2.utility_damage) : null,
          clutchesWon: v2 ? numOrNull(v2.clutches_won) : null,
          damageReceivedPerRound: b.rounds ? Math.round((b.dmgRecv / b.rounds) * 10) / 10 : 0,
        };
      };

      const v2Multikills = pTacV2 && pTacV2.status !== 'unavailable' ? normalizeMultiKillRoundsV2(pTacV2.multi_kill_rounds) : null;
      const effMultikills = v2Multikills && v2Multikills['2k'] != null
        ? {
            k2: num(v2Multikills['2k']),
            k3: num(v2Multikills['3k']),
            k4: num(v2Multikills['4k']),
            k5: num(v2Multikills['5k']),
          }
        : multikills;

      const sortedRounds = [...roundDigests].sort((a, b) => b.impactScore - a.impactScore);
      const bestRounds = sortedRounds.slice(0, 3).map((r) => ({
        roundNumber: r.roundNumber,
        side: r.side,
        wonRound: r.wonRound,
        kills: r.kills,
        deaths: r.deaths,
        damage: r.damage,
        openingKill: r.openingKill,
      }));
      const costlyRounds = [...roundDigests]
        .sort((a, b) => {
          const aCost = (a.openingDeath ? 3 : 0) + (teamBlindRounds[a.roundNumber] || 0) * 1.4 + (a.deaths && !a.kills ? 1.5 : 0) - a.kills;
          const bCost = (b.openingDeath ? 3 : 0) + (teamBlindRounds[b.roundNumber] || 0) * 1.4 + (b.deaths && !b.kills ? 1.5 : 0) - b.kills;
          return bCost - aCost || a.impactScore - b.impactScore;
        })
        .slice(0, 3)
        .map((r) => ({
          roundNumber: r.roundNumber,
          side: r.side,
          wonRound: r.wonRound,
          kills: r.kills,
          deaths: r.deaths,
          openingDeath: r.openingDeath,
          teamBlindsInRound: teamBlindRounds[r.roundNumber] || 0,
          utilThrown: r.utilThrown,
          reasonLabel: r.reasonLabel,
        }));

      const topKillWeaponsFromEvents = Object.entries(killWeapons)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([weapon, kills]) => ({
          weapon,
          kills,
          hsPct: kills ? Math.round(((killHsWeapons[weapon] || 0) / kills) * 100) : 0,
        }));
      const topKillWeaponsV2 = pWeaponStatsV2?.weapons
        ?.filter((w) => w.kills > 0)
        .sort((a, b) => b.kills - a.kills || (b.damage_dealt || 0) - (a.damage_dealt || 0))
        .slice(0, 5)
        .map((w) => ({
          weapon: w.display_name || w.weapon_id,
          weapon_id: w.weapon_id,
          category: w.category,
          kills: w.kills,
          hsPct: w.headshot_pct,
          damage: w.damage_dealt,
          shots: w.shots,
          accuracyProxyPct: w.accuracy_proxy_pct,
        })) || [];
      const topKillWeaponsOut = topKillWeaponsV2.length > 0 ? topKillWeaponsV2 : topKillWeaponsFromEvents;
      const clutchesNormV2 = pTacV2 && pTacV2.status !== 'unavailable' ? normalizeClutchSummaryV2(pTacV2.clutches) : null;

      return {
        player_id: pid,
        steamid: sid,
        site_player_id: info.sitePlayerId || null,
        name: displayName,
        teamId,
        teamName,
        agg: {
          rounds_played: roundsPlayed,
          kills: totalKills,
          deaths: totalDeaths,
          assists: st.assists != null ? num(st.assists) : (ct.assists + t.assists),
          kd: Math.round((totalDeaths ? totalKills / totalDeaths : totalKills) * 100) / 100,
          adr: st.adr != null ? Math.round(num(st.adr) * 10) / 10 : Math.round(((ct.dmg + t.dmg) / roundsPlayed) * 10) / 10,
          hs_percent: totalKills > 0 ? Math.min(100, Math.round((totalHsKills / totalKills) * 100)) : 0,
          kast_pct: st.kast_pct != null ? Math.round(num(st.kast_pct)) : null,
          mvps: mvpsBySid[sid] != null ? num(mvpsBySid[sid]) : num(sb.mvps),
          clutches_won: clutchesNormV2?.wins != null ? clutchesNormV2.wins : (sb.clutches_won != null ? num(sb.clutches_won) : null),
          utility_damage: effTotalUtilDamage,
          flash_assists: effFlashAssists,
        },
        ct: formatSide(ct, pSideSplitsV2?.CT),
        t: formatSide(t, pSideSplitsV2?.T),
        openingDuels: {
          kills: okTotal,
          deaths: odTotal,
          diff: okTotal - odTotal,
          winPct: okTotal + odTotal > 0 ? Math.round((okTotal / (okTotal + odTotal)) * 100) : null,
          teamWinPctOnOpeningKill: openKillTotal ? Math.round((openKillTeamWins / openKillTotal) * 100) : null,
          teamWinPctOnOpeningDeath: openDeathTotal ? Math.round((openDeathTeamWins / openDeathTotal) * 100) : null,
        },
        trades: {
          tradeKills: tkTotal,
          deathsTotal: deathsDenom,
          deathsTraded: Math.max(0, deathsDenom - utdTotal),
          untradedDeaths: utdTotal,
          untradedDeathPct: deathsDenom ? Math.round((utdTotal / deathsDenom) * 100) : 0,
        },
        flashAudit: {
          flashesThrown: effUtilThrown.flashbang,
          enemyBlinds: effEnemyBlindsOut,
          effectiveEnemyBlinds: effEffectiveBlindsOut,
          enemyBlindDurationSec: effEnemyBlindsOut > 0 || pUtilV2?.enemy_blind_duration_seconds != null ? Math.round(effEnemyBlindDurTotal * 100) / 100 : null,
          avgEnemyBlindSec: effEnemyBlindsOut > 0 ? Math.round((effEnemyBlindDurTotal / effEnemyBlindsOut) * 100) / 100 : null,
          teamBlinds: effTeamBlindsOut,
          teamBlindDurationSec: effTeamBlindDurTotal != null ? Math.round(effTeamBlindDurTotal * 100) / 100 : null,
          selfBlinds: effSelfBlindsOut,
          friendlyBlindPct: totalBlinds ? Math.round(((effTeamBlindsOut + effSelfBlindsOut) / totalBlinds) * 100) : 0,
          flashAssists: effFlashAssists,
        },
        utilityAudit: {
          ...effUtilThrown,
          totalUtilThrown: totalUtilCount,
          utilPer10Rounds: Math.round((totalUtilCount / roundsPlayed) * 100) / 10,
          zeroUtilRounds,
          zeroUtilRoundsPct: Math.round((zeroUtilRounds / roundsPlayed) * 100),
          heDamage: effHeDamage,
          molotovDamage: effMolotovDamage,
          teamUtilityDamage: numOrNull(pUtilV2?.team_utility_damage),
          unusedOnDeath: pUtilV2?.unused_utility_on_death || null,
          deduplicationMethod: pUtilV2?.deduplication_method || null,
          utilityStatus: p.utility_summary?.status || (deepRounds.length ? 'limited' : 'unavailable'),
          knifeShots,
        },
        aimAndWeapons: {
          hitgroupDamagePct: hitgroupDmgTotal
            ? {
                head: Math.round((hitgroups.head / hitgroupDmgTotal) * 100),
                chest: Math.round((hitgroups.chest / hitgroupDmgTotal) * 100),
                stomach: Math.round((hitgroups.stomach / hitgroupDmgTotal) * 100),
                limb: Math.round((hitgroups.limb / hitgroupDmgTotal) * 100),
              }
            : null,
          topKillWeapons: topKillWeaponsOut,
          killedByWeapons: Object.entries(killedByWeapons)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([weapon, count]) => ({ weapon, count })),
          mostKilledByOpponent: Object.entries(killedByPlayers)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([opponent, count]) => ({ opponent, count })),
          weaponStatsStatus: pWeaponStatsV2?.status || 'unavailable',
          shotsAvailable: Boolean(pWeaponStatsV2?.shots_available),
        },
        phases: {
          pistol: {
            rounds: pistol.rounds,
            kills: pistol.kills,
            deaths: pistol.deaths,
            adr: pistol.rounds ? Math.round((pistol.dmg / pistol.rounds) * 10) / 10 : 0,
          },
          overtime: ot.rounds
            ? {
                rounds: ot.rounds,
                kills: ot.kills,
                deaths: ot.deaths,
                adr: Math.round((ot.dmg / ot.rounds) * 10) / 10,
              }
            : null,
          multikills: effMultikills,
        },
        notableRounds: { bestRounds, costlyRounds },
        // Phase 1 v1.2.0 structured sections (null when absent on v1.1.0)
        utilitySummaryV2: p.utility_summary || null,
        tacticalMetrics: pTacV2
          ? {
              status: pTacV2.status || 'unavailable',
              clutches: clutchesNormV2,
              multi_kill_rounds: v2Multikills,
              early_deaths_under_20s: numOrNull(pTacV2.early_deaths_under_20s),
              early_death_pct: numOrNull(pTacV2.early_death_pct),
              post_plant_kills: numOrNull(pTacV2.post_plant_kills),
              post_plant_deaths: numOrNull(pTacV2.post_plant_deaths),
              hotspot_kill_callouts: killHotspots,
              hotspot_death_callouts: deathHotspots,
              limitation: pTacV2.limitation || null,
            }
          : null,
        sideSplits: pSideSplitsV2,
        weaponStats: pWeaponStatsV2,
        callouts: (killHotspots.length || deathHotspots.length)
          ? { killHotspots, deathHotspots }
          : null,
      };
    });

    const teamsReport = Array.from(teamBuckets.values()).map((tb) => {
      const tUtilV2 = teamUtilV2ByTeamId.get(tb.teamId) || null;
      const tTacV2 = teamTacticalV2ByTeamId.get(tb.teamId) || null;
      const tEconV2 = teamEconV2ByTeamId.get(tb.teamId) || null;
      const tSideV2 = teamSideSplitsV2ByTeamId.get(tb.teamId) || null;
      const ctSplit = tSideV2?.CT || null;
      const tSplit = tSideV2?.T || null;

      const useTeamSideV2CT = Boolean(ctSplit && ctSplit.rounds_played != null && (!deepRounds.length || tb.ctPlayed === 0));
      const useTeamSideV2T = Boolean(tSplit && tSplit.rounds_played != null && (!deepRounds.length || tb.tPlayed === 0));

      const ctPlayedOut = useTeamSideV2CT ? num(ctSplit.rounds_played) : tb.ctPlayed;
      const ctWonOut = useTeamSideV2CT ? num(ctSplit.rounds_won) : tb.ctWon;
      const tPlayedOut = useTeamSideV2T ? num(tSplit.rounds_played) : tb.tPlayed;
      const tWonOut = useTeamSideV2T ? num(tSplit.rounds_won) : tb.tWon;

      const postPlantObj = tTacV2?.post_plant || null;
      const tPlantsOut = postPlantObj?.t_plants != null ? num(postPlantObj.t_plants) : tb.bombPlants;
      const tPostWinsOut = postPlantObj?.t_post_plant_wins != null ? num(postPlantObj.t_post_plant_wins) : (useTeamSideV2T && tSplit.post_plant_rounds_won != null ? num(tSplit.post_plant_rounds_won) : tb.postPlantWins);
      const tPostWinPctOut = postPlantObj?.t_post_plant_win_pct != null ? num(postPlantObj.t_post_plant_win_pct) : (tPlantsOut ? Math.round((tPostWinsOut / tPlantsOut) * 100) : null);
      const ctRetakeAttOut = postPlantObj?.ct_retake_attempts != null ? num(postPlantObj.ct_retake_attempts) : tb.enemyPlantedAgainstCT;
      const ctRetakeWinsOut = postPlantObj?.ct_retake_wins != null ? num(postPlantObj.ct_retake_wins) : (useTeamSideV2CT && ctSplit.retakes_won != null ? num(ctSplit.retakes_won) : tb.ctRetakeWins);
      const ctRetakeWinPctOut = postPlantObj?.ct_retake_win_pct != null ? num(postPlantObj.ct_retake_win_pct) : (ctRetakeAttOut ? Math.round((ctRetakeWinsOut / ctRetakeAttOut) * 100) : null);

      const utilOut = tUtilV2 && tUtilV2.throws
        ? {
            flashbang: tUtilV2.throws.flashbang != null ? num(tUtilV2.throws.flashbang) : tb.utilityThrown.flashbang,
            smokegrenade: tUtilV2.throws.smokegrenade != null ? num(tUtilV2.throws.smokegrenade) : tb.utilityThrown.smokegrenade,
            hegrenade: tUtilV2.throws.hegrenade != null ? num(tUtilV2.throws.hegrenade) : tb.utilityThrown.hegrenade,
            molotov_inc: tUtilV2.throws.molotov_inc != null ? num(tUtilV2.throws.molotov_inc) : tb.utilityThrown.molotov_inc,
            decoy: numOrNull(tUtilV2.throws.decoy),
            total: numOrNull(tUtilV2.throws.total),
            utilityDamage: tUtilV2.total_utility_damage != null ? num(tUtilV2.total_utility_damage) : tb.utilityDamage,
            heDamage: numOrNull(tUtilV2.he_damage),
            molotovDamage: numOrNull(tUtilV2.molotov_damage),
            flashAssists: numOrNull(tUtilV2.flash_assists),
            effectiveBlinds: numOrNull(tUtilV2.effective_blinds),
            enemyBlinds: tUtilV2.enemy_blinds != null ? num(tUtilV2.enemy_blinds) : tb.enemyBlinds,
            teamBlinds: tUtilV2.team_blinds != null ? num(tUtilV2.team_blinds) : tb.teamBlinds,
            selfBlinds: tb.selfBlinds,
            unusedOnDeath: numOrNull(tUtilV2.total_unused_on_death),
            friendlyBlindPct: (() => {
              const eb = tUtilV2.enemy_blinds != null ? num(tUtilV2.enemy_blinds) : tb.enemyBlinds;
              const tmb = tUtilV2.team_blinds != null ? num(tUtilV2.team_blinds) : tb.teamBlinds;
              const sb2 = tb.selfBlinds;
              return eb + tmb + sb2 > 0 ? Math.round(((tmb + sb2) / (eb + tmb + sb2)) * 100) : null;
            })(),
            status: teamUtilOverview?.status || 'available',
          }
        : {
            ...tb.utilityThrown,
            utilityDamage: tb.utilityDamage,
            enemyBlinds: tb.enemyBlinds,
            teamBlinds: tb.teamBlinds,
            selfBlinds: tb.selfBlinds,
            friendlyBlindPct:
              tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds > 0
                ? Math.round(((tb.teamBlinds + tb.selfBlinds) / (tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds)) * 100)
                : 0,
          };

      return {
        teamId: tb.teamId,
        teamName: tb.teamName,
        officialScore: tb.officialScore,
        roundsWonFromEvents: tb.roundsWon,
        roster: tb.rosterNames,
        ctSide: {
          played: ctPlayedOut,
          won: ctWonOut,
          winPct: ctPlayedOut ? Math.round((ctWonOut / ctPlayedOut) * 100) : (useTeamSideV2CT ? numOrNull(ctSplit.win_pct) : 0),
          maxLossStreak: tb.maxLossStreakCT,
          enemyPlantsFaced: ctRetakeAttOut,
          retakeWins: ctRetakeWinsOut,
          retakeWinPct: ctRetakeWinPctOut,
          defuses: tb.ctDefuses,
        },
        tSide: {
          played: tPlayedOut,
          won: tWonOut,
          winPct: tPlayedOut ? Math.round((tWonOut / tPlayedOut) * 100) : (useTeamSideV2T ? numOrNull(tSplit.win_pct) : 0),
          maxLossStreak: tb.maxLossStreakT,
          bombPlants: tPlantsOut,
          postPlantWins: tPostWinsOut,
          postPlantWinPct: tPostWinPctOut,
        },
        pistolRounds: { played: tb.pistolPlayed, won: tb.pistolWon },
        overtimeRounds: tb.otPlayed ? { played: tb.otPlayed, won: tb.otWon } : null,
        openingKillConversion: {
          openingKills: tb.openingKills,
          roundsWonAfterOpeningKill: tb.openingKillRoundWins,
          conversionPct: tb.openingKills ? Math.round((tb.openingKillRoundWins / tb.openingKills) * 100) : null,
        },
        utilitySummary: utilOut,
        winReasons: tb.winReasons,
        // Phase 1 v1.2.0 team tactical, economy & side split summaries (null when absent on v1.1.0)
        sideSplitsV2: tSideV2 || null,
        tacticalSummary: tTacV2
          ? {
              clutches: normalizeClutchSummaryV2(tTacV2.clutches),
              man_advantage: tTacV2.man_advantage || null,
              man_disadvantage: tTacV2.man_disadvantage || null,
              multi_kill_rounds: normalizeMultiKillRoundsV2(tTacV2.multi_kill_rounds),
              early_deaths_under_20s: numOrNull(tTacV2.early_deaths_under_20s),
              post_plant: tTacV2.post_plant || null,
            }
          : null,
        economySummary: normalizeTeamEconomySummaryV2(tEconV2),
      };
    });

    const resolveTeamName = (rawTid) => {
      const tid = mapTeamId(rawTid);
      return tid ? (roster.teamNameById.get(tid) || roster.teamNameById.get(String(rawTid)) || tid) : null;
    };

    const turningPointsRaw = Array.isArray(matchTacticalV2?.turning_points) && matchTacticalV2.turning_points.length
      ? matchTacticalV2.turning_points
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
    const turningPointsOut = turningPointsRaw.map((tp) => {
      const ovr = ovRoundByNum.get(Number(tp.round_number));
      return {
        round_id: tp.round_id || ovr?.round_id || null,
        round_number: Number(tp.round_number),
        winner_team_id: mapTeamId(tp.winner_team_id),
        winner_team_name: resolveTeamName(tp.winner_team_id),
        winner_side: tp.winner_side || null,
        reason: tp.reason,
        tags: Array.isArray(tp.tags) ? tp.tags : [],
        swing_score: numOrNull(tp.swing_score),
        bomb_plant_callout: ovr?.bomb_plant_callout || null,
        key_event_ids: Array.isArray(tp.key_event_ids) ? tp.key_event_ids : [],
      };
    });

    const economyOverviewOut = matchEconV2
      ? {
          status: matchEconV2.status || 'unavailable',
          key_economy_rounds: Array.isArray(matchEconV2.key_economy_rounds)
            ? matchEconV2.key_economy_rounds.map((kr) => ({
                round_id: kr.round_id,
                round_number: Number(kr.round_number),
                tag: kr.tag,
                team_id: mapTeamId(kr.team_id),
                team_name: resolveTeamName(kr.team_id),
                winner_team_id: mapTeamId(kr.winner_team_id),
                winner_team_name: resolveTeamName(kr.winner_team_id),
                team_equipment_values: kr.team_equipment_values || null,
              }))
            : [],
          limitation: matchEconV2.limitation || null,
        }
      : null;

    const utilityOverviewOut = teamUtilOverview
      ? {
          status: teamUtilOverview.status || 'unavailable',
          total_throws: teamUtilOverview.total_throws || null,
          deduplication_method: teamUtilOverview.deduplication_method || null,
          limitation: teamUtilOverview.limitation || null,
        }
      : null;

    const tacticalOverviewOut = matchTacticalV2
      ? {
          status: matchTacticalV2.status || 'unavailable',
          turning_points: turningPointsOut,
          limitation: matchTacticalV2.limitation || null,
        }
      : (turningPointsOut.length ? { status: 'available', turning_points: turningPointsOut, limitation: null } : null);

    const bombPlantCalloutsByRound = ovRounds
      .filter((r) => Boolean(r?.bomb_plant_callout))
      .map((r) => ({ round_number: Number(r.round_number), area_callout: r.bomb_plant_callout }));
    const mapCalloutsOverviewOut = {
      status: hasV12MapCallouts ? (covCalloutsStatus !== 'unavailable' ? covCalloutsStatus : 'partial') : 'unavailable',
      callout_mapping_version: deepDoc?.coordinate_system?.callout_mapping_version || null,
      bomb_plant_callouts_by_round: bombPlantCalloutsByRound,
      top_match_kill_areas: aggregateCalloutHotspots(players, 'hotspot_kill_callouts', 5),
      top_match_death_areas: aggregateCalloutHotspots(players, 'hotspot_death_callouts', 5),
    };

    const targetObj = targetPlayerQuery ? matchDossierPlayer(primaryDoc, targetPlayerQuery, dataPlayers, reportDoc) : null;
    const precomputedByPid = new Map();
    if (primaryDoc.coaching_metrics && Array.isArray(primaryDoc.coaching_metrics.player_metrics)) {
      primaryDoc.coaching_metrics.player_metrics.forEach((entry) => {
        if (entry?.player_id) precomputedByPid.set(String(entry.player_id), entry);
      });
    }
    const enrichedPlayerMetrics = playerMetrics.map((m) => ({
      ...m,
      coachingSignals: buildPlayerCoachingSignals(m, precomputedByPid.get(String(m.player_id)) || null, roundMetricsReliable),
    }));
    const targetMetrics = targetObj ? enrichedPlayerMetrics.find((m) => m.player_id === String(targetObj.player_id)) || null : null;
    const persistedCoachingMetrics = primaryDoc.coaching_metrics && Array.isArray(primaryDoc.coaching_metrics.player_metrics)
      ? {
          schema_version: primaryDoc.coaching_metrics.schema_version || null,
          calculator_version: primaryDoc.coaching_metrics.calculator_version || null,
          player_metrics: primaryDoc.coaching_metrics.player_metrics.filter((entry) =>
            !targetObj || String(entry.player_id) === String(targetObj.player_id)
          ),
        }
      : null;
    const cov = primaryDoc.coverage || {};
    const qStatus = primaryDoc.quality?.status || 'valid';
    const qWarnings = Array.isArray(primaryDoc.quality?.warnings) ? primaryDoc.quality.warnings : [];
    const failedChecks = (Array.isArray(primaryDoc.quality?.checks) ? primaryDoc.quality.checks : []).filter((c) => c.status === 'failed' || c.status === 'warning');
    const unavailableList = [isEn ? 'Team voice communications (Voice Comms)' : 'صدای تیمی و ارتباطات صوتی (Voice Comms)'];
    if (cov.player_positions?.status !== 'available') {
      unavailableList.push(isEn ? 'Exact tick-by-tick player positions & crosshair/POV angles (POV / Snapshots unavailable)' : 'مختصات دقیق لحظه‌به‌لحظه و زاویه دید/کراس‌هیر بازیکن (POV / Snapshots unavailable)');
    } else {
      unavailableList.push(isEn ? 'Exact real-time crosshair placement and player intent cannot be inferred conclusively from snapshots' : 'کراس‌هیر دقیق لحظه‌ای و دلیل نیت بازیکن قابل استنباط قطعی از اسنپ‌شات نیست');
    }
    if (cov.economy?.status === 'unavailable' || cov.economy?.status === 'not_requested') {
      unavailableList.push(isEn ? 'Round economy values & buy data were not extracted in this demo (null does not mean zero)' : 'ارزش اکونومی و خریدهای راند در این دمو استخراج نشده است (null به معنی صفر نیست)');
    }
    if (cov.utility_paths?.status === 'unavailable' || cov.utility_paths?.status === 'not_requested') {
      unavailableList.push(isEn ? 'Grenade trajectory paths (utility_paths) are not recorded in this demo' : 'مسیر حرکتی نارنجک‌ها (utility_paths) در این دمو ثبت نشده است');
    }
    if (cov.grenade_throws?.status !== 'available' && cov.grenade_throws?.status !== 'complete') {
      unavailableList.push(isEn ? 'Total grenade throw counts (grenade_throws) cannot be used definitively without full projectile deduplication' : 'تعداد کل پرتاب نارنجک‌ها (grenade_throws) بدون یکتاسازی کامل قابل استناد قطعی نیست');
    }
    if (!hasV12MapCallouts) {
      unavailableList.push(isEn ? 'Map callout zone names (area_callout) are unavailable in this demo' : 'نام مناطق مپ (area_callout) در این دمو در دسترس نیست');
    }

    return {
      contract_version: primaryDoc.contract_version || null,
      pair_verified: deepDoc ? true : null,
      quality_status: qStatus,
      quality_warnings: qWarnings,
      failed_checks: failedChecks,
      coverage: cov,
      map_name: primaryDoc.match?.map_name || null,
      site_match_id: primaryDoc.match?.site_match_id || null,
      round_count: nonKnifeRounds.length,
      pistol_round_numbers: pistolRoundNumbers,
      round_derived_metrics_reliable: roundMetricsReliable,
      team_score: primaryDoc.match?.team_score || null,
      data_coverage_and_limits: {
        non_knife_rounds_analyzed: nonKnifeRounds.length,
        tick_rate: tickRate,
        deep_loaded: Boolean(deepDoc),
        economy_status: cov.economy?.status || 'unavailable',
        economy_breakdown_status: matchEconV2?.status || 'unavailable',
        snapshots_status: cov.player_positions?.status || 'unavailable',
        shots_status: cov.shots?.status || 'unavailable',
        utility_paths_status: cov.utility_paths?.status || 'unavailable',
        grenade_throws_status: cov.grenade_throws?.status || 'unavailable',
        map_callouts_status: mapCalloutsOverviewOut.status,
        has_v12_utility_summary: hasV12UtilitySummary,
        has_v12_tactical_metrics: hasV12TacticalMetrics,
        has_v12_side_splits: hasV12SideSplits,
        has_v12_economy_breakdown: hasV12EconomyBreakdown,
        has_v12_weapon_stats: hasV12WeaponStats,
        has_v12_map_callouts: hasV12MapCallouts,
        unavailable_in_demo: unavailableList,
      },
      teams_tactical_report: teamsReport,
      utility_overview: utilityOverviewOut,
      tactical_overview: tacticalOverviewOut,
      economy_overview: economyOverviewOut,
      turning_points: turningPointsOut,
      map_callouts_overview: mapCalloutsOverviewOut,
      ...(persistedCoachingMetrics ? { precomputed_coaching_metrics: persistedCoachingMetrics } : {}),
      ...(targetMetrics
        ? {
            focused_player_coaching: targetMetrics,
            all_players_compact: enrichedPlayerMetrics.map((m) => ({
              name: m.name,
              teamName: m.teamName,
              kd: m.agg.kd,
              adr: m.agg.adr,
              kast_pct: m.agg.kast_pct,
              ct_kd: m.ct.kd,
              ct_adr: m.ct.adr,
              t_kd: m.t.kd,
              t_adr: m.t.adr,
              ok_od: `${m.openingDuels.kills}/${m.openingDuels.deaths}`,
              untraded_death_pct: m.trades.untradedDeathPct,
              flashes_e_t_s: `${m.flashAudit.enemyBlinds}/${m.flashAudit.teamBlinds}/${m.flashAudit.selfBlinds}`,
              util_total: m.utilityAudit.totalUtilThrown,
              ...(m.tacticalMetrics?.clutches?.wins != null ? { clutches_won: m.tacticalMetrics.clutches.wins } : {}),
              ...(m.tacticalMetrics?.early_deaths_under_20s != null ? { early_deaths: m.tacticalMetrics.early_deaths_under_20s } : {}),
              ...(m.utilityAudit.unusedOnDeath?.total_unused_count != null ? { unused_util_on_death: m.utilityAudit.unusedOnDeath.total_unused_count } : {}),
              ...(m.callouts?.killHotspots?.[0] ? { top_kill_area: m.callouts.killHotspots[0].area_callout } : {}),
              ...(m.callouts?.deathHotspots?.[0] ? { top_death_area: m.callouts.deathHotspots[0].area_callout } : {}),
              ...(m.aimAndWeapons.topKillWeapons?.[0] ? { top_weapon: m.aimAndWeapons.topKillWeapons[0].weapon } : {}),
              ...(m.coachingSignals?.top_strengths?.[0] ? { top_strength: m.coachingSignals.top_strengths[0].metric } : {}),
              ...(m.coachingSignals?.top_weaknesses?.[0] ? { top_weakness: m.coachingSignals.top_weaknesses[0].metric } : {}),
            })),
          }
        : {
            players_coaching_profiles: enrichedPlayerMetrics,
          }),
    };
  }

  // Legacy cs2-match-dossier path
  const dossier = primaryDoc;
  const rounds = (Array.isArray(dossier.rounds) ? dossier.rounds : []).filter((r) => !r?.result?.is_knife_round);
  const timeline = Array.isArray(dossier.event_timeline) ? dossier.event_timeline : [];
  const roundInfoMap = new Map();
  const eventsByRound = new Map();
  timeline.forEach((ev) => {
    const rn = Number(ev?.round_number);
    if (!Number.isFinite(rn) || rn <= 0) return;
    if (!eventsByRound.has(rn)) eventsByRound.set(rn, []);
    eventsByRound.get(rn).push(ev);
  });

  const [teamAId, teamBId] = roster.teams.map((t) => t.teamId);
  rounds.forEach((r) => {
    const rn = Number(r.round_number);
    const votes = { [teamAId]: { CT: 0, T: 0 }, [teamBId]: { CT: 0, T: 0 } };
    (r.players || []).forEach((rp) => {
      const tid = roster.playerTeamById.get(String(rp.player_id));
      if (tid && votes[tid] && (rp.side === 'CT' || rp.side === 'T')) {
        votes[tid][rp.side] += 1;
      }
    });
    const ctTeamId = votes[teamAId].CT + votes[teamBId].T >= votes[teamBId].CT + votes[teamAId].T ? teamAId : teamBId;
    const tTeamId = ctTeamId === teamAId ? teamBId : teamAId;
    const wSide = r?.result?.winner_side === 'CT' || r?.result?.winner_side === 'T' ? r.result.winner_side : null;
    const winnerTeamId = wSide === 'CT' ? ctTeamId : wSide === 'T' ? tTeamId : null;
    const reasonCode = Number(r?.result?.reason || 0);
    const rEvs = eventsByRound.get(rn) || [];
    const bombPlanted = rEvs.some((e) => e.type === 'bomb' && e.event === 'planted');
    const bombDefused = rEvs.some((e) => e.type === 'bomb' && e.event === 'defused');
    const firstKill = rEvs.find((e) => e.type === 'kill' && e.credits_player_kill_stat !== false);
    const isPistol = rn === 1 || rn === 13;
    const isOT = rn >= 25;

    roundInfoMap.set(rn, {
      roundNumber: rn,
      ctTeamId,
      tTeamId,
      wSide,
      winnerTeamId,
      reasonCode,
      reasonLabel: CS2_ROUND_END_REASON_LABELS[reasonCode] || `کد ${reasonCode || 'نامشخص'}`,
      bombPlanted,
      bombDefused,
      isPistol,
      isOT,
    });

    const ctBucket = teamBuckets.get(ctTeamId);
    const tBucket = teamBuckets.get(tTeamId);
    if (ctBucket && tBucket) {
      ctBucket.ctPlayed += 1;
      tBucket.tPlayed += 1;
      if (isPistol) { ctBucket.pistolPlayed += 1; tBucket.pistolPlayed += 1; }
      if (isOT) { ctBucket.otPlayed += 1; tBucket.otPlayed += 1; }
      if (bombPlanted) {
        tBucket.bombPlants += 1;
        ctBucket.enemyPlantedAgainstCT += 1;
        if (wSide === 'T') tBucket.postPlantWins += 1;
        if (wSide === 'CT') ctBucket.ctRetakeWins += 1;
      }
      if (bombDefused) ctBucket.ctDefuses += 1;
      if (firstKill?.attacker_id) {
        const fkTeam = roster.playerTeamById.get(String(firstKill.attacker_id));
        if (fkTeam && teamBuckets.has(fkTeam)) {
          const fb = teamBuckets.get(fkTeam);
          fb.openingKills += 1;
          if (fkTeam === winnerTeamId) fb.openingKillRoundWins += 1;
        }
      }
      if (wSide === 'CT') {
        ctBucket.roundsWon += 1; ctBucket.ctWon += 1;
        if (isPistol) ctBucket.pistolWon += 1;
        if (isOT) ctBucket.otWon += 1;
        ctBucket._curLossCT = 0; tBucket._curLossT += 1;
        tBucket.maxLossStreakT = Math.max(tBucket.maxLossStreakT, tBucket._curLossT);
        if (reasonCode === 7) ctBucket.winReasons.bomb_defused += 1;
        else if (reasonCode === 12) ctBucket.winReasons.time_expired += 1;
        else ctBucket.winReasons.ct_elim += 1;
      } else if (wSide === 'T') {
        tBucket.roundsWon += 1; tBucket.tWon += 1;
        if (isPistol) tBucket.pistolWon += 1;
        if (isOT) tBucket.otWon += 1;
        tBucket._curLossT = 0; ctBucket._curLossCT += 1;
        ctBucket.maxLossStreakCT = Math.max(ctBucket.maxLossStreakCT, ctBucket._curLossCT);
        if (reasonCode === 1) tBucket.winReasons.bomb_exploded += 1;
        else tBucket.winReasons.t_elim += 1;
      }
    }
  });

  const tradedVictimEvents = new Set();
  for (const [rn, rEvs] of eventsByRound.entries()) {
    if (!roundInfoMap.has(rn)) continue;
    const kills = rEvs.filter((e) => e.type === 'kill' && e.credits_player_kill_stat !== false).sort((a, b) => num(a.tick) - num(b.tick));
    for (let i = 0; i < kills.length; i++) {
      const k1 = kills[i];
      for (let j = i + 1; j < kills.length; j++) {
        const k2 = kills[j];
        if (num(k2.tick) - num(k1.tick) > tradeWindowTicks) break;
        if (k2.victim_id === k1.attacker_id && k2.attacker_side && k2.attacker_side === k1.victim_side) {
          tradedVictimEvents.add(k1);
          break;
        }
      }
    }
  }

  const playerMetrics = players.map((p) => {
    const pid = String(p.player_id);
    const info = lookup.get(String(p.steamid)) || {};
    const displayName = info.displayName || p.display_name;
    const teamId = roster.playerTeamById.get(pid) || null;
    const teamName = teamId ? roster.teamNameById.get(teamId) || teamId : 'نامشخص';
    const agg = p.match_aggregate_from_decoder || {};

    const ct = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
    const t = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
    const pistol = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
    const ot = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
    const multikills = { k2: 0, k3: 0, k4: 0, k5: 0 };
    const utilThrown = { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 };
    let zeroUtilRounds = 0;
    let knifeShots = 0;
    let openKillTeamWins = 0;
    let openKillTotal = 0;
    let openDeathTeamWins = 0;
    let openDeathTotal = 0;
    const roundDigests = [];

    (p.rounds || []).forEach((pr) => {
      const rn = Number(pr.round_number);
      const rInfo = roundInfoMap.get(rn);
      if (!rInfo) return;
      const st = pr.stats || {};
      const side = pr.side === 'CT' || pr.side === 'T' ? pr.side : null;
      const sideBucket = side === 'CT' ? ct : side === 'T' ? t : null;

      const rk = num(st.kills), rd = num(st.deaths), ra = num(st.assists), rdmg = num(st.damage_dealt);
      const rrecv = num(st.damage_received), rok = num(st.opening_kills), rod = num(st.opening_deaths), rhs = num(st.headshot_kills), rtk = num(st.trade_kills);
      if (sideBucket) {
        sideBucket.rounds += 1; sideBucket.kills += rk; sideBucket.deaths += rd; sideBucket.assists += ra;
        sideBucket.dmg += rdmg; sideBucket.dmgRecv += rrecv; sideBucket.ok += rok; sideBucket.od += rod; sideBucket.hs += rhs; sideBucket.tk += rtk;
      }
      if (rInfo.isPistol) { pistol.rounds += 1; pistol.kills += rk; pistol.deaths += rd; pistol.dmg += rdmg; }
      if (rInfo.isOT) { ot.rounds += 1; ot.kills += rk; ot.deaths += rd; ot.dmg += rdmg; }
      multikills.k2 += num(st['2k_rounds']); multikills.k3 += num(st['3k_rounds']); multikills.k4 += num(st['4k_rounds']); multikills.k5 += num(st['5k_rounds']);
      if (rok > 0) { openKillTotal += 1; if (teamId && rInfo.winnerTeamId === teamId) openKillTeamWins += 1; }
      if (rod > 0) { openDeathTotal += 1; if (teamId && rInfo.winnerTeamId === teamId) openDeathTeamWins += 1; }

      let roundUtilCount = 0;
      const sbw = st.shots_by_weapon || {};
      Object.entries(sbw).forEach(([wName, cnt]) => {
        const c = num(cnt);
        if (!c) return;
        const slug = cleanWeaponSlug(wName);
        if (slug.includes('knife') || slug.includes('bayonet') || slug.includes('karambit')) knifeShots += c;
        const uType = classifyUtilityWeapon(wName);
        if (uType) { utilThrown[uType] += c; if (uType !== 'decoy') roundUtilCount += c; }
      });
      if (roundUtilCount === 0) zeroUtilRounds += 1;
      if (teamId && teamBuckets.has(teamId)) {
        const tb = teamBuckets.get(teamId);
        Object.entries(sbw).forEach(([wName, cnt]) => {
          const uType = classifyUtilityWeapon(wName);
          if (uType && uType !== 'decoy') tb.utilityThrown[uType] += num(cnt);
        });
      }

      roundDigests.push({
        roundNumber: rn,
        side: side || '?',
        wonRound: Boolean(teamId && rInfo.winnerTeamId === teamId),
        kills: rk, deaths: rd, damage: rdmg, openingKill: rok, openingDeath: rod, utilThrown: roundUtilCount,
        reasonLabel: rInfo.reasonLabel,
        impactScore: rk * 2 + (rok ? 1.5 : 0) + rtk * 0.8 + rdmg / 100 - rd * 1.1 - rod * 1.5,
      });
    });

    const killWeapons = {}, killHsWeapons = {}, killedByWeapons = {}, killedByPlayers = {};
    const hitgroups = { head: 0, chest: 0, stomach: 0, limb: 0 };
    let hitgroupDmgTotal = 0, heDamage = 0, molotovDamage = 0, deathsTotal = 0, deathsTraded = 0;
    let enemyBlinds = 0, effectiveEnemyBlinds = 0, enemyBlindDurSum = 0, teamBlinds = 0, selfBlinds = 0;
    const teamBlindRounds = {};

    timeline.forEach((ev) => {
      if (!roundInfoMap.has(Number(ev?.round_number))) return;
      if (ev.type === 'kill' && ev.credits_player_kill_stat !== false) {
        if (ev.attacker_id === pid) {
          const w = cleanWeaponSlug(ev.weapon);
          killWeapons[w] = (killWeapons[w] || 0) + 1;
          if (ev.headshot) killHsWeapons[w] = (killHsWeapons[w] || 0) + 1;
        }
        if (ev.victim_id === pid) {
          deathsTotal += 1;
          if (tradedVictimEvents.has(ev)) deathsTraded += 1;
          const kw = cleanWeaponSlug(ev.weapon);
          killedByWeapons[kw] = (killedByWeapons[kw] || 0) + 1;
          const killerName = resolveDossierActorLabel(ev.attacker_id, lookup) || ev.attacker_id;
          if (killerName) killedByPlayers[killerName] = (killedByPlayers[killerName] || 0) + 1;
        }
      } else if (ev.type === 'damage' && ev.attacker_id === pid && ev.attacker_side !== ev.victim_side) {
        const dmgH = num(ev.damage_health);
        const w = cleanWeaponSlug(ev.weapon);
        if (w.includes('hegrenade')) heDamage += dmgH;
        else if (w.includes('inferno') || w.includes('molotov') || w.includes('incgrenade')) molotovDamage += dmgH;
        const hg = classifyHitgroupBucket(ev.hitgroup);
        if (hg && dmgH > 0) { hitgroups[hg] += dmgH; hitgroupDmgTotal += dmgH; }
      } else if (ev.type === 'blind' && ev.attacker_id === pid) {
        const dur = num(ev.duration_seconds);
        if (ev.victim_id === pid) {
          selfBlinds += 1;
          if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).selfBlinds += 1;
        } else if (ev.attacker_side && ev.attacker_side === ev.victim_side) {
          teamBlinds += 1;
          const rn = Number(ev.round_number);
          teamBlindRounds[rn] = (teamBlindRounds[rn] || 0) + 1;
          if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).teamBlinds += 1;
        } else {
          enemyBlinds += 1; enemyBlindDurSum += dur;
          if (dur >= 1.2) effectiveEnemyBlinds += 1;
          if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).enemyBlinds += 1;
        }
      }
    });

    if (teamId && teamBuckets.has(teamId)) {
      teamBuckets.get(teamId).utilityDamage += num(agg.utility_damage) || (heDamage + molotovDamage);
    }

    const roundsPlayed = Math.max(1, rounds.length || num(agg.rounds_played));
    const totalKills = num(agg.kills), totalDeaths = num(agg.deaths);
    const totalBlinds = enemyBlinds + teamBlinds + selfBlinds;
    const totalUtilCount = utilThrown.flashbang + utilThrown.smokegrenade + utilThrown.hegrenade + utilThrown.molotov_inc;
    const formatSide = (b) => ({
      rounds: b.rounds, kills: b.kills, deaths: b.deaths, assists: b.assists,
      kd: Math.round((b.deaths ? b.kills / b.deaths : b.kills) * 100) / 100,
      adr: b.rounds ? Math.round((b.dmg / b.rounds) * 10) / 10 : 0,
      hsPct: b.kills ? Math.round((b.hs / b.kills) * 100) : 0,
      openingKills: b.ok, openingDeaths: b.od,
      openingWinPct: b.ok + b.od > 0 ? Math.round((b.ok / (b.ok + b.od)) * 100) : null,
      tradeKills: b.tk,
      damageReceivedPerRound: b.rounds ? Math.round((b.dmgRecv / b.rounds) * 10) / 10 : 0,
    });

    const sortedRounds = [...roundDigests].sort((a, b) => b.impactScore - a.impactScore);
    const bestRounds = sortedRounds.slice(0, 3).map((r) => ({
      roundNumber: r.roundNumber, side: r.side, wonRound: r.wonRound, kills: r.kills, deaths: r.deaths, damage: r.damage, openingKill: r.openingKill,
    }));
    const costlyRounds = [...roundDigests]
      .sort((a, b) => {
        const aCost = (a.openingDeath ? 3 : 0) + (teamBlindRounds[a.roundNumber] || 0) * 1.4 + (a.deaths && !a.kills ? 1.5 : 0) - a.kills;
        const bCost = (b.openingDeath ? 3 : 0) + (teamBlindRounds[b.roundNumber] || 0) * 1.4 + (b.deaths && !b.kills ? 1.5 : 0) - b.kills;
        return bCost - aCost || a.impactScore - b.impactScore;
      })
      .slice(0, 3)
      .map((r) => ({
        roundNumber: r.roundNumber, side: r.side, wonRound: r.wonRound, kills: r.kills, deaths: r.deaths,
        openingDeath: r.openingDeath, teamBlindsInRound: teamBlindRounds[r.roundNumber] || 0, utilThrown: r.utilThrown, reasonLabel: r.reasonLabel,
      }));

    return {
      player_id: pid, steamid: String(p.steamid || ''), site_player_id: p.site_player_id || null,
      name: displayName, teamId, teamName,
      agg: {
        rounds_played: roundsPlayed, kills: totalKills, deaths: totalDeaths, assists: num(agg.assists),
        kd: Math.round((totalDeaths ? totalKills / totalDeaths : totalKills) * 100) / 100,
        adr: Math.round(num(agg.adr) * 10) / 10, hs_percent: Math.round(num(agg.hs_percent)),
        kast_pct: agg.kast != null ? Math.round(num(agg.kast) <= 1 ? num(agg.kast) * 100 : num(agg.kast)) : null,
        mvps: num(agg.mvps), clutches_won: num(agg.clutches_won), utility_damage: num(agg.utility_damage), flash_assists: num(agg.flash_assists),
      },
      ct: formatSide(ct), t: formatSide(t),
      openingDuels: {
        kills: ct.ok + t.ok, deaths: ct.od + t.od, diff: ct.ok + t.ok - (ct.od + t.od),
        winPct: ct.ok + t.ok + ct.od + t.od > 0 ? Math.round(((ct.ok + t.ok) / (ct.ok + t.ok + ct.od + t.od)) * 100) : null,
        teamWinPctOnOpeningKill: openKillTotal ? Math.round((openKillTeamWins / openKillTotal) * 100) : null,
        teamWinPctOnOpeningDeath: openDeathTotal ? Math.round((openDeathTeamWins / openDeathTotal) * 100) : null,
      },
      trades: {
        tradeKills: ct.tk + t.tk, deathsTotal, deathsTraded,
        untradedDeaths: Math.max(0, deathsTotal - deathsTraded),
        untradedDeathPct: deathsTotal ? Math.round(((deathsTotal - deathsTraded) / deathsTotal) * 100) : 0,
      },
      flashAudit: {
        flashesThrown: utilThrown.flashbang, enemyBlinds, effectiveEnemyBlinds,
        avgEnemyBlindSec: enemyBlinds ? Math.round((enemyBlindDurSum / enemyBlinds) * 100) / 100 : 0,
        teamBlinds, selfBlinds,
        friendlyBlindPct: totalBlinds ? Math.round(((teamBlinds + selfBlinds) / totalBlinds) * 100) : 0,
        flashAssists: num(agg.flash_assists),
      },
      utilityAudit: {
        ...utilThrown, totalUtilThrown: totalUtilCount,
        utilPer10Rounds: Math.round((totalUtilCount / roundsPlayed) * 100) / 10,
        zeroUtilRounds, zeroUtilRoundsPct: Math.round((zeroUtilRounds / roundsPlayed) * 100),
        heDamage, molotovDamage, knifeShots,
      },
      aimAndWeapons: {
        hitgroupDamagePct: hitgroupDmgTotal
          ? { head: Math.round((hitgroups.head / hitgroupDmgTotal) * 100), chest: Math.round((hitgroups.chest / hitgroupDmgTotal) * 100), stomach: Math.round((hitgroups.stomach / hitgroupDmgTotal) * 100), limb: Math.round((hitgroups.limb / hitgroupDmgTotal) * 100) }
          : null,
        topKillWeapons: Object.entries(killWeapons).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([weapon, kills]) => ({ weapon, kills, hsPct: kills ? Math.round(((killHsWeapons[weapon] || 0) / kills) * 100) : 0 })),
        killedByWeapons: Object.entries(killedByWeapons).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([weapon, count]) => ({ weapon, count })),
        mostKilledByOpponent: Object.entries(killedByPlayers).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([opponent, count]) => ({ opponent, count })),
      },
      phases: {
        pistol: { rounds: pistol.rounds, kills: pistol.kills, deaths: pistol.deaths, adr: pistol.rounds ? Math.round((pistol.dmg / pistol.rounds) * 10) / 10 : 0 },
        overtime: ot.rounds ? { rounds: ot.rounds, kills: ot.kills, deaths: ot.deaths, adr: Math.round((ot.dmg / ot.rounds) * 10) / 10 } : null,
        multikills,
      },
      notableRounds: { bestRounds, costlyRounds },
    };
  });

  const teamsReport = Array.from(teamBuckets.values()).map((tb) => ({
    teamId: tb.teamId, teamName: tb.teamName, officialScore: tb.officialScore, roundsWonFromEvents: tb.roundsWon, roster: tb.rosterNames,
    ctSide: { played: tb.ctPlayed, won: tb.ctWon, winPct: tb.ctPlayed ? Math.round((tb.ctWon / tb.ctPlayed) * 100) : 0, maxLossStreak: tb.maxLossStreakCT, enemyPlantsFaced: tb.enemyPlantedAgainstCT, retakeWins: tb.ctRetakeWins, retakeWinPct: tb.enemyPlantedAgainstCT ? Math.round((tb.ctRetakeWins / tb.enemyPlantedAgainstCT) * 100) : null, defuses: tb.ctDefuses },
    tSide: { played: tb.tPlayed, won: tb.tWon, winPct: tb.tPlayed ? Math.round((tb.tWon / tb.tPlayed) * 100) : 0, maxLossStreak: tb.maxLossStreakT, bombPlants: tb.bombPlants, postPlantWins: tb.postPlantWins, postPlantWinPct: tb.bombPlants ? Math.round((tb.postPlantWins / tb.bombPlants) * 100) : null },
    pistolRounds: { played: tb.pistolPlayed, won: tb.pistolWon },
    overtimeRounds: tb.otPlayed ? { played: tb.otPlayed, won: tb.otWon } : null,
    openingKillConversion: { openingKills: tb.openingKills, roundsWonAfterOpeningKill: tb.openingKillRoundWins, conversionPct: tb.openingKills ? Math.round((tb.openingKillRoundWins / tb.openingKills) * 100) : null },
    utilitySummary: { ...tb.utilityThrown, utilityDamage: tb.utilityDamage, enemyBlinds: tb.enemyBlinds, teamBlinds: tb.teamBlinds, selfBlinds: tb.selfBlinds, friendlyBlindPct: tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds > 0 ? Math.round(((tb.teamBlinds + tb.selfBlinds) / (tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds)) * 100) : 0 },
    winReasons: tb.winReasons,
  }));

  const legacyWarnings = Array.isArray(dossier.coverage?.warnings) ? dossier.coverage.warnings : [];
  const enrichedLegacyMetrics = playerMetrics.map((m) => ({
    ...m,
    coachingSignals: buildPlayerCoachingSignals(m, null, legacyWarnings.length === 0),
  }));
  const targetObj = targetPlayerQuery ? matchDossierPlayer(dossier, targetPlayerQuery, dataPlayers) : null;
  const targetMetrics = targetObj ? enrichedLegacyMetrics.find((m) => m.player_id === String(targetObj.player_id)) || null : null;
  const hasEconomy = rounds.some((r) => Array.isArray(r.economy_by_side) && r.economy_by_side.length > 0);
  const hasDurations = rounds.some((r) => num(r.duration_seconds_live) > 0);

  return {
    contract_version: dossier.contract_version || dossier.schema_version || null,
    pair_verified: null,
    quality_status: legacyWarnings.length ? 'degraded' : 'valid',
    quality_warnings: legacyWarnings,
    map_name: dossier.match?.map_name || null,
    site_match_id: dossier.match?.site_match_id || null,
    round_count: rounds.length,
    score_by_side_total: dossier.summary?.score_by_side || dossier.match?.rounds_won_by_round_end_side || null,
    team_score: dossier.match?.team_score || null,
    data_coverage_and_limits: {
      non_knife_rounds_analyzed: rounds.length,
      tick_rate: tickRate,
      has_economy_by_side: hasEconomy,
      has_round_live_durations: hasDurations,
      has_raw_grenade_coords_ref: Boolean(dossier.raw_archive_reference),
      has_v12_utility_summary: false,
      has_v12_tactical_metrics: false,
      has_v12_side_splits: false,
      has_v12_economy_breakdown: false,
      has_v12_weapon_stats: false,
      has_v12_map_callouts: false,
      unavailable_in_dossier: isEn
        ? [
            'Team voice communications (Voice Comms)',
            'Exact tick-by-tick player positions & crosshair/POV angles',
            ...(hasEconomy ? [] : ['Round economy/buy values in economy_by_side are empty in this file (purchases can only be inspected from raw)']),
          ]
        : [
            'صدای تیمی و ارتباطات صوتی (Voice Comms)',
            'مختصات دقیق لحظه‌به‌لحظه و زاویه دید/کراس‌هیر بازیکن (POV / Crosshair placement)',
            ...(hasEconomy ? [] : ['جزئیات ارزش اکونومی/خرید هر راند در economy_by_side این فایل خالی است (برای خریدها فقط می‌توان از raw بررسی کرد)']),
          ],
    },
    teams_tactical_report: teamsReport,
    utility_overview: null,
    tactical_overview: null,
    economy_overview: null,
    turning_points: [],
    map_callouts_overview: null,
    ...(targetMetrics
      ? {
          focused_player_coaching: targetMetrics,
          all_players_compact: enrichedLegacyMetrics.map((m) => ({
            name: m.name, teamName: m.teamName, kd: m.agg.kd, adr: m.agg.adr, kast_pct: m.agg.kast_pct,
            ct_kd: m.ct.kd, ct_adr: m.ct.adr, t_kd: m.t.kd, t_adr: m.t.adr,
            ok_od: `${m.openingDuels.kills}/${m.openingDuels.deaths}`, untraded_death_pct: m.trades.untradedDeathPct,
            flashes_e_t_s: `${m.flashAudit.enemyBlinds}/${m.flashAudit.teamBlinds}/${m.flashAudit.selfBlinds}`, util_total: m.utilityAudit.totalUtilThrown,
            ...(m.coachingSignals?.top_strengths?.[0] ? { top_strength: m.coachingSignals.top_strengths[0].metric } : {}),
            ...(m.coachingSignals?.top_weaknesses?.[0] ? { top_weakness: m.coachingSignals.top_weaknesses[0].metric } : {}),
          })),
        }
      : {
          players_coaching_profiles: enrichedLegacyMetrics,
        }),
  };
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
      scopedRounds.forEach((r) => {
        (r.utility_throws || []).forEach((ut) => {
          if (targetPid && ut.player_id !== targetPid) return;
          if (tickMin != null && ut.throw_tick != null && Number(ut.throw_tick) < tickMin) return;
          if (tickMax != null && ut.throw_tick != null && Number(ut.throw_tick) > tickMax) return;
          items.push({
            round_number: r.round_number,
            round_id: r.round_id,
            throw_id: ut.throw_id,
            player_id: ut.player_id,
            player_label: resolveDossierActorLabel(ut.player_id, lookup),
            utility_type: ut.utility_type,
            throw_tick: ut.throw_tick,
            detonate_tick: ut.detonate_tick,
            start_position: ut.start_position,
            end_position: ut.end_position,
            trajectory_points_count: 1 + (Array.isArray(ut.trajectory?.deltas) ? ut.trajectory.deltas.length : 0),
          });
        });
      });
      const page = items.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < items.length;
      return { ...baseMeta, view, total_count: items.length, returned_count: page.length, has_more: hasMore, next_cursor: hasMore ? cursor + page.length : null, records: page };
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
      scopedRounds.forEach((r) => {
        (r.snapshots_by_player || []).forEach((ps) => {
          if (targetPid && ps.player_id !== targetPid) return;
          const label = resolveDossierActorLabel(ps.player_id, lookup);
          (ps.rows || []).forEach((row) => {
            const tk = Number(row[0]);
            if (tickMin != null && tk < tickMin) return;
            if (tickMax != null && tk > tickMax) return;
            items.push({
              round_number: r.round_number,
              player_id: ps.player_id,
              player_label: label,
              tick: tk,
              x: row[1] != null ? Math.round(row[1] * quant * 10) / 10 : null,
              y: row[2] != null ? Math.round(row[2] * quant * 10) / 10 : null,
              z: row[3] != null ? Math.round(row[3] * quant * 10) / 10 : null,
              yaw_deg: row[4] != null ? Math.round((row[4] / 10) * 10) / 10 : null,
              pitch_deg: row[5] != null ? Math.round((row[5] / 10) * 10) / 10 : null,
              health: row[6],
              armor: row[7],
              alive: row[8],
              active_weapon: row[9],
              money: row[10],
              equipment_value: row[11],
            });
          });
        });
      });
      const page = items.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < items.length;
      return { ...baseMeta, view, total_count: items.length, returned_count: page.length, has_more: hasMore, next_cursor: hasMore ? cursor + page.length : null, records: page };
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

export async function extractDemoTacticalSummaryForPlayer(data, playerId, scopedMatches, locale = 'fa') {
  try {
    const archives = await getDemoArchivesList(data);
    if (!archives.length || !scopedMatches.length) return null;
    const token = await getServiceAccessToken();
    const scopedById = new Map(scopedMatches.map((m) => [String(m.id), m]));
    const matchingArchives = archives
      .filter((a) => a.siteMatchId && scopedById.has(String(a.siteMatchId)) && a.matchFileId)
      .slice(-6);

    if (!matchingArchives.length) return null;

    const ctAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
    const tAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
    const extras = {
      openingKills: 0, openingDeaths: 0, tradeKills: 0, deathsTotal: 0, deathsTraded: 0,
      flashAssists: 0, clutchesWon: 0, kastSum: 0, kastCount: 0,
      k2: 0, k3: 0, k4: 0, k5: 0,
      flashesThrown: 0, smokesThrown: 0, heThrown: 0, molotovsThrown: 0, zeroUtilRounds: 0, totalRounds: 0,
      enemyBlinds: 0, effectiveEnemyBlinds: 0, teamBlinds: 0, selfBlinds: 0, heDamage: 0, molotovDamage: 0,
      pistolRounds: 0, pistolKills: 0, pistolDeaths: 0, otRounds: 0, otKills: 0, otDeaths: 0,
    };
    const hitgroupAgg = { head: 0, chest: 0, stomach: 0, limb: 0, count: 0 };
    const weaponKills = {};
    const killedByWeapons = {};
    const perDemoHighlights = [];
    const demoTrendRecords = [];
    const precomputedMetricsByDemo = [];
    const qualityAlerts = [];
    let demosCount = 0;

    for (const arch of matchingArchives) {
      const primaryDoc = await downloadDriveJsonFile(token, arch.matchFileId).catch(() => null);
      if (!primaryDoc) continue;

      const isOv = primaryDoc.contract === 'cs2-ai-overview';
      const [secondaryDoc, reportDoc] = await Promise.all([
        isOv && arch.rawFileId ? downloadDriveJsonFile(token, arch.rawFileId).catch(() => null) : Promise.resolve(null),
        arch.reportFileId ? downloadDriveJsonFile(token, arch.reportFileId).catch(() => null) : Promise.resolve(null),
      ]);

      if (isOv && secondaryDoc) {
        const pairCheck = verifyAiPairConsistency(primaryDoc, secondaryDoc);
        if (!pairCheck.ok) {
          qualityAlerts.push(`${arch.folderName}: ${pairCheck.error}`);
          continue;
        }
      }

      const playerQuery =
        matchDossierPlayer(primaryDoc, playerId, data.players, reportDoc)?.player_id ||
        matchDossierPlayer(primaryDoc, data.players?.find((x) => String(x.id) === String(playerId))?.name, data.players, reportDoc)?.player_id;
      if (!playerQuery) continue;

      const insights = computeDossierCoachingInsights(primaryDoc, data.players || [], data.matches || [], playerQuery, secondaryDoc, reportDoc, locale);
      const pm = insights?.focused_player_coaching;
      if (!pm) continue;

      const storedMetricEntry = (insights.precomputed_coaching_metrics?.player_metrics || [])
        .find((entry) => String(entry.player_id) === String(playerQuery));
      if (storedMetricEntry) {
        precomputedMetricsByDemo.push({
          mapName: arch.mapName || insights.map_name,
          scoreSummary: arch.scoreSummary,
          roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
          metrics: storedMetricEntry.metrics,
        });
      }

      demosCount += 1;
      if (insights.quality_status && insights.quality_status !== 'valid') {
        qualityAlerts.push(`${arch.folderName}: quality=${insights.quality_status}`);
      }
      extras.totalRounds += num(pm.agg.rounds_played);
      if (pm.agg.clutches_won != null) extras.clutchesWon += num(pm.agg.clutches_won);
      if (pm.agg.kast_pct != null) {
        extras.kastSum += num(pm.agg.kast_pct);
        extras.kastCount += 1;
      }

      ctAgg.rounds += pm.ct.rounds; ctAgg.kills += pm.ct.kills; ctAgg.deaths += pm.ct.deaths;
      ctAgg.assists += pm.ct.assists; ctAgg.dmg += Math.round(pm.ct.adr * pm.ct.rounds);
      ctAgg.openKills += pm.ct.openingKills; ctAgg.openDeaths += pm.ct.openingDeaths;

      tAgg.rounds += pm.t.rounds; tAgg.kills += pm.t.kills; tAgg.deaths += pm.t.deaths;
      tAgg.assists += pm.t.assists; tAgg.dmg += Math.round(pm.t.adr * pm.t.rounds);
      tAgg.openKills += pm.t.openingKills; tAgg.openDeaths += pm.t.openingDeaths;

      extras.openingKills += pm.openingDuels.kills;
      extras.openingDeaths += pm.openingDuels.deaths;
      extras.tradeKills += pm.trades.tradeKills;
      extras.deathsTotal += pm.trades.deathsTotal;
      extras.deathsTraded += pm.trades.deathsTraded;
      if (pm.flashAudit.flashAssists != null) extras.flashAssists += pm.flashAudit.flashAssists;

      extras.k2 += pm.phases.multikills.k2; extras.k3 += pm.phases.multikills.k3;
      extras.k4 += pm.phases.multikills.k4; extras.k5 += pm.phases.multikills.k5;

      extras.flashesThrown += pm.utilityAudit.flashbang; extras.smokesThrown += pm.utilityAudit.smokegrenade;
      extras.heThrown += pm.utilityAudit.hegrenade; extras.molotovsThrown += pm.utilityAudit.molotov_inc;
      extras.zeroUtilRounds += pm.utilityAudit.zeroUtilRounds;
      extras.heDamage += pm.utilityAudit.heDamage; extras.molotovDamage += pm.utilityAudit.molotovDamage;

      extras.enemyBlinds += pm.flashAudit.enemyBlinds;
      extras.effectiveEnemyBlinds += pm.flashAudit.effectiveEnemyBlinds;
      extras.teamBlinds += pm.flashAudit.teamBlinds;
      extras.selfBlinds += pm.flashAudit.selfBlinds;

      extras.pistolRounds += pm.phases.pistol.rounds; extras.pistolKills += pm.phases.pistol.kills; extras.pistolDeaths += pm.phases.pistol.deaths;
      if (pm.phases.overtime) {
        extras.otRounds += pm.phases.overtime.rounds;
        extras.otKills += pm.phases.overtime.kills;
        extras.otDeaths += pm.phases.overtime.deaths;
      }

      if (pm.aimAndWeapons.hitgroupDamagePct) {
        hitgroupAgg.head += pm.aimAndWeapons.hitgroupDamagePct.head;
        hitgroupAgg.chest += pm.aimAndWeapons.hitgroupDamagePct.chest;
        hitgroupAgg.stomach += pm.aimAndWeapons.hitgroupDamagePct.stomach;
        hitgroupAgg.limb += pm.aimAndWeapons.hitgroupDamagePct.limb;
        hitgroupAgg.count += 1;
      }
      (pm.aimAndWeapons.topKillWeapons || []).forEach((w) => { weaponKills[w.weapon] = (weaponKills[w.weapon] || 0) + w.kills; });
      (pm.aimAndWeapons.killedByWeapons || []).forEach((w) => { killedByWeapons[w.weapon] = (killedByWeapons[w.weapon] || 0) + w.count; });

      const myTeamReport = (insights.teams_tactical_report || []).find((tr) => tr.teamId === pm.teamId) || null;
      const matchDateRef = scopedById.get(String(arch.siteMatchId))?.date || arch.createdAt || '';
      demoTrendRecords.push({
        date: matchDateRef,
        roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
        openingKills: pm.openingDuels?.kills ?? null,
        openingDeaths: pm.openingDuels?.deaths ?? null,
        untradedDeaths: pm.trades?.untradedDeaths ?? null,
        deathsTotal: pm.trades?.deathsTotal ?? null,
        utilityStatus: pm.utilityAudit?.utilityStatus || 'unavailable',
        utilDamage: pm.agg?.utility_damage ?? null,
        rounds: num(pm.agg?.rounds_played),
        enemyBlinds: pm.flashAudit?.enemyBlinds ?? null,
        teamBlinds: pm.flashAudit?.teamBlinds ?? null,
        selfBlinds: pm.flashAudit?.selfBlinds ?? null,
      });
      perDemoHighlights.push({
        folderName: arch.folderName,
        mapName: arch.mapName || insights.map_name,
        scoreSummary: arch.scoreSummary,
        qualityStatus: insights.quality_status,
        roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
        teamCTWinPct: myTeamReport?.ctSide?.winPct ?? null,
        teamTWinPct: myTeamReport?.tSide?.winPct ?? null,
        bestRound: pm.notableRounds?.bestRounds?.[0] || null,
        costlyRound: pm.notableRounds?.costlyRounds?.[0] || null,
      });
    }

    if (!demosCount) return null;
    const topWeapons = Object.entries(weaponKills).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([weapon, kills]) => ({ weapon, kills }));
    const nemesisWeapons = Object.entries(killedByWeapons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([weapon, count]) => ({ weapon, count }));
    const totalBlinds = extras.enemyBlinds + extras.teamBlinds + extras.selfBlinds;

    return {
      demosAnalyzedCount: demosCount,
      totalDemoRounds: extras.totalRounds,
      ...(precomputedMetricsByDemo.length ? { precomputedMetricsByDemo } : {}),
      ...(qualityAlerts.length ? { qualityAlerts } : {}),
      ctSide: {
        ...ctAgg,
        adr: ctAgg.rounds ? Math.round((ctAgg.dmg / ctAgg.rounds) * 10) / 10 : 0,
        kd: ctAgg.deaths ? Math.round((ctAgg.kills / ctAgg.deaths) * 100) / 100 : ctAgg.kills,
        openingWinPct: ctAgg.openKills + ctAgg.openDeaths > 0 ? Math.round((ctAgg.openKills / (ctAgg.openKills + ctAgg.openDeaths)) * 100) : null,
      },
      tSide: {
        ...tAgg,
        adr: tAgg.rounds ? Math.round((tAgg.dmg / tAgg.rounds) * 10) / 10 : 0,
        kd: tAgg.deaths ? Math.round((tAgg.kills / tAgg.deaths) * 100) / 100 : tAgg.kills,
        openingWinPct: tAgg.openKills + tAgg.openDeaths > 0 ? Math.round((tAgg.openKills / (tAgg.openKills + tAgg.openDeaths)) * 100) : null,
      },
      openingKills: extras.openingKills,
      openingDeaths: extras.openingDeaths,
      openingWinPct: extras.openingKills + extras.openingDeaths > 0 ? Math.round((extras.openingKills / (extras.openingKills + extras.openingDeaths)) * 100) : null,
      tradeKills: extras.tradeKills,
      untradedDeathPct: extras.deathsTotal ? Math.round(((extras.deathsTotal - extras.deathsTraded) / extras.deathsTotal) * 100) : 0,
      flashAssists: extras.flashAssists,
      flashDiscipline: {
        flashesThrown: extras.flashesThrown,
        enemyBlinds: extras.enemyBlinds,
        effectiveEnemyBlinds: extras.effectiveEnemyBlinds,
        teamBlinds: extras.teamBlinds,
        selfBlinds: extras.selfBlinds,
        friendlyBlindPct: totalBlinds ? Math.round(((extras.teamBlinds + extras.selfBlinds) / totalBlinds) * 100) : 0,
      },
      utilityDiscipline: {
        flashes: extras.flashesThrown,
        smokes: extras.smokesThrown,
        he: extras.heThrown,
        molotovs: extras.molotovsThrown,
        utilPer10Rounds: extras.totalRounds ? Math.round(((extras.flashesThrown + extras.smokesThrown + extras.heThrown + extras.molotovsThrown) / extras.totalRounds) * 100) / 10 : 0,
        zeroUtilRoundsPct: extras.totalRounds ? Math.round((extras.zeroUtilRounds / extras.totalRounds) * 100) : 0,
        heDamage: extras.heDamage,
        molotovDamage: extras.molotovDamage,
      },
      hitgroupDamagePct: hitgroupAgg.count
        ? { head: Math.round(hitgroupAgg.head / hitgroupAgg.count), chest: Math.round(hitgroupAgg.chest / hitgroupAgg.count), stomach: Math.round(hitgroupAgg.stomach / hitgroupAgg.count), limb: Math.round(hitgroupAgg.limb / hitgroupAgg.count) }
        : null,
      pistolPhase: {
        rounds: extras.pistolRounds, kills: extras.pistolKills, deaths: extras.pistolDeaths,
        kd: extras.pistolDeaths ? Math.round((extras.pistolKills / extras.pistolDeaths) * 100) / 100 : extras.pistolKills,
      },
      overtimePhase: extras.otRounds ? { rounds: extras.otRounds, kills: extras.otKills, deaths: extras.otDeaths } : null,
      clutchesWon: extras.clutchesWon,
      avgKastPct: extras.kastCount ? Math.round(extras.kastSum / extras.kastCount) : null,
      multikills: { k2: extras.k2, k3: extras.k3, k4: extras.k4, k5: extras.k5 },
      topWeapons,
      nemesisWeapons,
      recentDemoHighlights: perDemoHighlights.slice(-3),
      ...(demoTrendRecords.length ? { demoTrendRecords } : {}),
    };
  } catch {
    return null;
  }
}

export function resolvePersonalMetricsFromInsights(insights, primaryDoc, player, personalMatch, reportDoc = null) {
  if (!insights) return null;
  if (insights.focused_player_coaching) return insights.focused_player_coaching;
  const list = Array.isArray(insights.players_coaching_profiles) ? insights.players_coaching_profiles : [];
  if (!list.length) return null;

  const explicitSid = String(player?.steamId || player?.steamId64 || personalMatch?.steamId || '').trim();
  if (/^7656119[0-9]{10}$/.test(explicitSid)) {
    const byExplicitSid = list.find(
      (m) => String(m.steamid || '').trim() === explicitSid || String(m.player_id || '').replace(/^steam:/, '').trim() === explicitSid
    );
    if (byExplicitSid) return byExplicitSid;
  }

  const queries = [player?.steamPlayerName, personalMatch?.steamPlayerName, player?.id, player?.name, player?.username].filter(Boolean);
  for (const q of queries) {
    const matched = matchDossierPlayer(primaryDoc, String(q), [player], reportDoc);
    if (matched) {
      const found = list.find((m) => String(m.player_id) === String(matched.player_id));
      if (found) return found;
    }
  }

  // Fallback for Steam personal demos where Steam nickname differs from site name: match by recorded kills/deaths
  const st = personalMatch?.stats;
  if (st && (num(st.kills) > 0 || num(st.deaths) > 0)) {
    const targetK = num(st.kills);
    const targetD = num(st.deaths);
    const targetA = num(st.assists);
    let best = null;
    let bestScore = Infinity;
    for (const pm of list) {
      const mk = num(pm.agg?.kills);
      const md = num(pm.agg?.deaths);
      const ma = num(pm.agg?.assists);
      const diff = Math.abs(mk - targetK) * 3 + Math.abs(md - targetD) * 3 + Math.abs(ma - targetA);
      if (diff < bestScore) {
        bestScore = diff;
        best = pm;
      }
    }
    if (best && bestScore <= 6) return best;
  }
  return null;
}

export function createRadarHotspotsAccumulator() {
  return {
    demosWithHotspotsCount: 0,
    deaths: new Map(),
    kills: new Map(),
    plants: new Map(),
    byMap: new Map(),
  };
}

export function collectPlayerRadarHotspotsIntoAcc(acc, { primaryDoc = null, ovPlayer = null, pm = null, mapName = '' } = {}) {
  if (!acc) return false;
  const rawMap = String(mapName || primaryDoc?.match?.map_name || '').replace(/^de_/i, '').trim();
  const mapLabel = clean(rawMap || 'Unknown', 40) || 'Unknown';
  const rh = ovPlayer?.tactical_metrics?.radar_hotspots || null;

  const deathEntries = Array.isArray(rh?.deaths) && rh.deaths.length
    ? rh.deaths
    : (Array.isArray(pm?.callouts?.deathHotspots) ? pm.callouts.deathHotspots : []);
  const killEntries = Array.isArray(rh?.kills) && rh.kills.length
    ? rh.kills
    : (Array.isArray(pm?.callouts?.killHotspots) ? pm.callouts.killHotspots : []);
  const plantEntries = Array.isArray(rh?.bomb_plants) && rh.bomb_plants.length
    ? rh.bomb_plants
    : [];

  if (!deathEntries.length && !killEntries.length && !plantEntries.length) return false;

  acc.demosWithHotspotsCount += 1;
  const mapBucket = acc.byMap.get(mapLabel) || {
    demosCount: 0,
    deaths: new Map(),
    kills: new Map(),
    plants: new Map(),
  };
  mapBucket.demosCount += 1;

  const addZoneItems = (targetMap, perMapTarget, items) => {
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const zone = clean(item.area_callout || item.zone || '', 48);
      const count = Math.max(0, Math.round(num(item.count) || (item.radar_x != null ? 1 : 0)));
      if (!zone || !count) continue;
      const side = item.side === 'CT' || item.side === 'T' ? item.side : '';
      const rx = Number(item.radar_x);
      const ry = Number(item.radar_y);
      const hasCoords = Number.isFinite(rx) && Number.isFinite(ry);

      const gKey = `${mapLabel}::${zone}`;
      const gCur = targetMap.get(gKey) || { zone, mapName: mapLabel, count: 0, ctCount: 0, tCount: 0, sumX: 0, sumY: 0, coordWeight: 0 };
      gCur.count += count;
      if (side === 'CT') gCur.ctCount += count;
      else if (side === 'T') gCur.tCount += count;
      if (hasCoords) {
        gCur.sumX += rx * count;
        gCur.sumY += ry * count;
        gCur.coordWeight += count;
      }
      targetMap.set(gKey, gCur);

      const mCur = perMapTarget.get(zone) || { zone, mapName: mapLabel, count: 0, ctCount: 0, tCount: 0, sumX: 0, sumY: 0, coordWeight: 0 };
      mCur.count += count;
      if (side === 'CT') mCur.ctCount += count;
      else if (side === 'T') mCur.tCount += count;
      if (hasCoords) {
        mCur.sumX += rx * count;
        mCur.sumY += ry * count;
        mCur.coordWeight += count;
      }
      perMapTarget.set(zone, mCur);
    }
  };

  addZoneItems(acc.deaths, mapBucket.deaths, deathEntries);
  addZoneItems(acc.kills, mapBucket.kills, killEntries);
  addZoneItems(acc.plants, mapBucket.plants, plantEntries);
  acc.byMap.set(mapLabel, mapBucket);
  return true;
}

export function finalizeRadarHotspotsSummary(acc) {
  if (!acc || acc.demosWithHotspotsCount === 0) return null;
  const formatList = (mapObj, limit = 6, includeCoords = true) =>
    Array.from(mapObj.values())
      .sort((a, b) => b.count - a.count || a.zone.localeCompare(b.zone))
      .slice(0, limit)
      .map((item) => {
        const dominantSide = item.ctCount > item.tCount ? 'CT' : item.tCount > item.ctCount ? 'T' : (item.ctCount > 0 && item.tCount > 0 ? 'both' : '');
        return {
          zone: item.zone,
          mapName: item.mapName,
          count: item.count,
          ...(dominantSide ? { side: dominantSide } : {}),
          ...(includeCoords && item.coordWeight > 0 ? {
            avgRadarX: Math.round(item.sumX / item.coordWeight),
            avgRadarY: Math.round(item.sumY / item.coordWeight),
          } : {}),
        };
      });

  const topDeathZones = formatList(acc.deaths, 6, true);
  const topKillZones = formatList(acc.kills, 6, true);
  const topPlantZones = formatList(acc.plants, 4, false).map(({ zone, mapName, count }) => ({ zone, mapName, count }));

  if (!topDeathZones.length && !topKillZones.length && !topPlantZones.length) return null;

  const byMap = {};
  acc.byMap.forEach((mb, mLabel) => {
    const deathZones = formatList(mb.deaths, 4, false).map(({ zone, count, side }) => ({ zone, count, ...(side ? { side } : {}) }));
    const killZones = formatList(mb.kills, 4, false).map(({ zone, count, side }) => ({ zone, count, ...(side ? { side } : {}) }));
    const plantZones = formatList(mb.plants, 3, false).map(({ zone, count }) => ({ zone, count }));
    if (deathZones.length || killZones.length || plantZones.length) {
      byMap[mLabel] = {
        demosCount: mb.demosCount,
        deathZones,
        killZones,
        ...(plantZones.length ? { plantZones } : {}),
      };
    }
  });

  return {
    status: 'available',
    demosWithHotspotsCount: acc.demosWithHotspotsCount,
    mapsCovered: Object.keys(byMap),
    topDeathZones,
    topKillZones,
    ...(topPlantZones.length ? { topPlantZones } : {}),
    byMap,
  };
}

export async function extractPersonalDemoTacticalSummary(player, personalMatches = [], personalDriveToken = '', requestCacheMap = null, locale = 'fa', opts = {}) {
  if (!personalDriveToken || !Array.isArray(personalMatches) || !personalMatches.length) return null;
  const maxDemos = Math.max(1, Math.min(8, Math.round(Number(opts?.maxDemos) || 6)));
  const matchingDemos = personalMatches
    .filter((m) => m?.demoArchive && isValidDriveFileId(m.demoArchive.overviewFileId))
    .slice(-maxDemos);
  if (!matchingDemos.length) return null;

  const ctAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
  const tAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
  const extras = {
    openingKills: 0, openingDeaths: 0, tradeKills: 0, deathsTotal: 0, deathsTraded: 0,
    flashAssists: 0, clutchesWon: 0, clutchesFaced: 0, kastSum: 0, kastCount: 0,
    kastWeightedSum: 0, kastWeightedRounds: 0, validRoundDemosCount: 0,
    reliableOpeningKills: 0, reliableOpeningDeaths: 0,
    reliableDeathsTotal: 0, reliableDeathsTraded: 0,
    earlyDeathsUnder20s: 0, earlyDeathDeathsTotal: 0,
    k2: 0, k3: 0, k4: 0, k5: 0,
    flashesThrown: 0, smokesThrown: 0, heThrown: 0, molotovsThrown: 0, zeroUtilRounds: 0, totalRounds: 0,
    enemyBlinds: 0, effectiveEnemyBlinds: 0, teamBlinds: 0, selfBlinds: 0, heDamage: 0, molotovDamage: 0,
    pistolRounds: 0, pistolKills: 0, pistolDeaths: 0, otRounds: 0, otKills: 0, otDeaths: 0,
  };
  const hitgroupAgg = { head: 0, chest: 0, stomach: 0, limb: 0, count: 0 };
  const weaponKills = {};
  const killedByWeapons = {};
  const perDemoHighlights = [];
  const demoTrendRecords = [];
  const precomputedMetricsByDemo = [];
  const sideSplitsAccByMap = new Map();
  const radarHotspotsAcc = createRadarHotspotsAccumulator();
  const qualityAlerts = [];
  let demosCount = 0;

  for (const pmMatch of matchingDemos) {
    const arch = pmMatch.demoArchive;
    let primaryDoc = null;
    try {
      primaryDoc = await downloadPersonalDriveJsonFile(personalDriveToken, arch.overviewFileId, requestCacheMap);
    } catch (dlErr) {
      if (dlErr?.status === 401 || dlErr?.status === 403) {
        qualityAlerts.push(tServer(locale, 'personalDriveTokenExpiredNote'));
        break;
      }
      continue;
    }
    if (!primaryDoc) continue;

    const isOv = primaryDoc.contract === 'cs2-ai-overview';
    const [secondaryDoc, reportDoc] = await Promise.all([
      isOv && arch.deepFileId ? downloadPersonalDriveJsonFile(personalDriveToken, arch.deepFileId, requestCacheMap).catch(() => null) : Promise.resolve(null),
      arch.reportFileId ? downloadPersonalDriveJsonFile(personalDriveToken, arch.reportFileId, requestCacheMap).catch(() => null) : Promise.resolve(null),
    ]);

    if (isOv && secondaryDoc) {
      const pairCheck = verifyAiPairConsistency(primaryDoc, secondaryDoc);
      if (!pairCheck.ok) {
        qualityAlerts.push(`${arch.folderName || pmMatch.mapName}: ${pairCheck.error}`);
        continue;
      }
    }

    const insights = computeDossierCoachingInsights(primaryDoc, [player], [], '', secondaryDoc, reportDoc, locale);
    const pm = resolvePersonalMetricsFromInsights(insights, primaryDoc, player, pmMatch, reportDoc);
    if (!pm) continue;

    const ovPlayersList = Array.isArray(primaryDoc.players) ? primaryDoc.players : [];
    const matchedOvPlayer = ovPlayersList.find((p) => String(p.player_id) === String(pm.player_id)) || null;
    collectPlayerRadarHotspotsIntoAcc(radarHotspotsAcc, {
      primaryDoc,
      ovPlayer: matchedOvPlayer,
      pm,
      mapName: pmMatch.mapName || insights.map_name || primaryDoc?.match?.map_name || '',
    });

    const selfDossierPlayer = matchDossierPlayer(primaryDoc, player.id, [player], reportDoc);
    const storedMetricEntry = (insights.precomputed_coaching_metrics?.player_metrics || [])
      .find((entry) => String(entry.player_id) === String(selfDossierPlayer?.player_id));
    if (storedMetricEntry) {
      precomputedMetricsByDemo.push({
        mapName: pmMatch.mapName || insights.map_name,
        mode: pmMatch.mode,
        scoreSummary: `${pmMatch.team1Score}:${pmMatch.team2Score} (${pmMatch.result})`,
        roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
        metrics: storedMetricEntry.metrics,
      });
    }

    demosCount += 1;
    if (insights.quality_status && insights.quality_status !== 'valid') {
      qualityAlerts.push(`${arch.folderName || pmMatch.mapName}: quality=${insights.quality_status}`);
    }
    const pmRoundsPlayed = num(pm.agg.rounds_played);
    extras.totalRounds += pmRoundsPlayed;
    if (pm.agg.clutches_won != null) extras.clutchesWon += num(pm.agg.clutches_won);
    if (pm.agg.kast_pct != null) {
      extras.kastSum += num(pm.agg.kast_pct);
      extras.kastCount += 1;
    }

    const demoRoundValid = Boolean(insights.round_derived_metrics_reliable === true && (!insights.quality_status || insights.quality_status === 'valid'));
    if (demoRoundValid) {
      extras.validRoundDemosCount += 1;
      if (pm.agg.kast_pct != null && pmRoundsPlayed > 0) {
        extras.kastWeightedSum += num(pm.agg.kast_pct) * pmRoundsPlayed;
        extras.kastWeightedRounds += pmRoundsPlayed;
      }
      extras.reliableOpeningKills += num(pm.openingDuels?.kills);
      extras.reliableOpeningDeaths += num(pm.openingDuels?.deaths);
      extras.reliableDeathsTotal += num(pm.trades?.deathsTotal);
      extras.reliableDeathsTraded += num(pm.trades?.deathsTraded);

      const pmClutchFaced = pm.tacticalMetrics?.clutches?.faced ?? pm.agg?.clutches_faced;
      if (pmClutchFaced != null) {
        extras.clutchesFaced += Math.max(0, num(pmClutchFaced));
      }

      const pmDeathsForEarly = pm.agg?.deaths != null ? num(pm.agg.deaths) : num(pm.trades?.deathsTotal);
      if (pmDeathsForEarly > 0 && (pm.tacticalMetrics?.early_deaths_under_20s != null || pm.tacticalMetrics?.early_death_pct != null)) {
        const earlyDeathsVal = pm.tacticalMetrics.early_deaths_under_20s != null
          ? Math.max(0, num(pm.tacticalMetrics.early_deaths_under_20s))
          : Math.max(0, Math.round((num(pm.tacticalMetrics.early_death_pct) / 100) * pmDeathsForEarly));
        extras.earlyDeathsUnder20s += Math.min(pmDeathsForEarly, earlyDeathsVal);
        extras.earlyDeathDeathsTotal += pmDeathsForEarly;
      }
    }

    ctAgg.rounds += pm.ct.rounds; ctAgg.kills += pm.ct.kills; ctAgg.deaths += pm.ct.deaths;
    ctAgg.assists += pm.ct.assists; ctAgg.dmg += Math.round(pm.ct.adr * pm.ct.rounds);
    ctAgg.openKills += pm.ct.openingKills; ctAgg.openDeaths += pm.ct.openingDeaths;

    tAgg.rounds += pm.t.rounds; tAgg.kills += pm.t.kills; tAgg.deaths += pm.t.deaths;
    tAgg.assists += pm.t.assists; tAgg.dmg += Math.round(pm.t.adr * pm.t.rounds);
    tAgg.openKills += pm.t.openingKills; tAgg.openDeaths += pm.t.openingDeaths;

    extras.openingKills += pm.openingDuels.kills;
    extras.openingDeaths += pm.openingDuels.deaths;
    extras.tradeKills += pm.trades.tradeKills;
    extras.deathsTotal += pm.trades.deathsTotal;
    extras.deathsTraded += pm.trades.deathsTraded;
    if (pm.flashAudit.flashAssists != null) extras.flashAssists += pm.flashAudit.flashAssists;

    extras.k2 += pm.phases.multikills.k2; extras.k3 += pm.phases.multikills.k3;
    extras.k4 += pm.phases.multikills.k4; extras.k5 += pm.phases.multikills.k5;

    extras.flashesThrown += pm.utilityAudit.flashbang; extras.smokesThrown += pm.utilityAudit.smokegrenade;
    extras.heThrown += pm.utilityAudit.hegrenade; extras.molotovsThrown += pm.utilityAudit.molotov_inc;
    extras.zeroUtilRounds += pm.utilityAudit.zeroUtilRounds;
    extras.heDamage += pm.utilityAudit.heDamage; extras.molotovDamage += pm.utilityAudit.molotovDamage;

    extras.enemyBlinds += pm.flashAudit.enemyBlinds;
    extras.effectiveEnemyBlinds += pm.flashAudit.effectiveEnemyBlinds;
    extras.teamBlinds += pm.flashAudit.teamBlinds;
    extras.selfBlinds += pm.flashAudit.selfBlinds;

    extras.pistolRounds += pm.phases.pistol.rounds; extras.pistolKills += pm.phases.pistol.kills; extras.pistolDeaths += pm.phases.pistol.deaths;
    if (pm.phases.overtime) {
      extras.otRounds += pm.phases.overtime.rounds;
      extras.otKills += pm.phases.overtime.kills;
      extras.otDeaths += pm.phases.overtime.deaths;
    }

    if (pm.aimAndWeapons.hitgroupDamagePct) {
      hitgroupAgg.head += pm.aimAndWeapons.hitgroupDamagePct.head;
      hitgroupAgg.chest += pm.aimAndWeapons.hitgroupDamagePct.chest;
      hitgroupAgg.stomach += pm.aimAndWeapons.hitgroupDamagePct.stomach;
      hitgroupAgg.limb += pm.aimAndWeapons.hitgroupDamagePct.limb;
      hitgroupAgg.count += 1;
    }
    (pm.aimAndWeapons.topKillWeapons || []).forEach((w) => { weaponKills[w.weapon] = (weaponKills[w.weapon] || 0) + w.kills; });
    (pm.aimAndWeapons.killedByWeapons || []).forEach((w) => { killedByWeapons[w.weapon] = (killedByWeapons[w.weapon] || 0) + w.count; });

    const myTeamReport = (insights.teams_tactical_report || []).find((tr) => tr.teamId === pm.teamId) || null;
    demoTrendRecords.push({
      date: pmMatch.date || arch.createdAt || '',
      roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
      openingKills: pm.openingDuels?.kills ?? null,
      openingDeaths: pm.openingDuels?.deaths ?? null,
      untradedDeaths: pm.trades?.untradedDeaths ?? null,
      deathsTotal: pm.trades?.deathsTotal ?? null,
      utilityStatus: pm.utilityAudit?.utilityStatus || 'unavailable',
      utilDamage: pm.agg?.utility_damage ?? null,
      rounds: num(pm.agg?.rounds_played),
      enemyBlinds: pm.flashAudit?.enemyBlinds ?? null,
      teamBlinds: pm.flashAudit?.teamBlinds ?? null,
      selfBlinds: pm.flashAudit?.selfBlinds ?? null,
    });
    perDemoHighlights.push({
      folderName: arch.folderName || pmMatch.mapName,
      mapName: pmMatch.mapName || insights.map_name,
      mode: pmMatch.mode,
      scoreSummary: `${pmMatch.team1Score}:${pmMatch.team2Score} (${pmMatch.result})`,
      qualityStatus: insights.quality_status,
      roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
      teamCTWinPct: myTeamReport?.ctSide?.winPct ?? null,
      teamTWinPct: myTeamReport?.tSide?.winPct ?? null,
      bestRound: pm.notableRounds?.bestRounds?.[0] || null,
      costlyRound: pm.notableRounds?.costlyRounds?.[0] || null,
    });

    if (demoRoundValid && typeof personalMapAdviceEngine !== 'undefined' && personalMapAdviceEngine?.normalizeMapInfo) {
      const mapInfo = personalMapAdviceEngine.normalizeMapInfo(pmMatch.mapName || insights.map_name);
      if (mapInfo && mapInfo.key && mapInfo.key !== 'unknown') {
        let exSplit = isOv && personalMapAdviceEngine.extractMapSideSplitFromOverview
          ? personalMapAdviceEngine.extractMapSideSplitFromOverview(primaryDoc, {
              steamId: player.steamId || player.steamId64,
              playerName: player.name,
              stats: pmMatch.stats,
            })
          : null;
        if (!exSplit && (pm.ct?.rounds > 0 || pm.t?.rounds > 0)) {
          const ctR = Math.max(0, Math.round(num(pm.ct?.rounds)));
          const tR = Math.max(0, Math.round(num(pm.t?.rounds)));
          exSplit = {
            demosCount: 1,
            ctRounds: ctR,
            ctWins: myTeamReport?.ctSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.ctSide.won))) : null,
            ctKills: Math.max(0, num(pm.ct?.kills)),
            ctDeaths: Math.max(0, num(pm.ct?.deaths)),
            ctDmg: Math.round(num(pm.ct?.adr) * ctR),
            tRounds: tR,
            tWins: myTeamReport?.tSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.tSide.won))) : null,
            tKills: Math.max(0, num(pm.t?.kills)),
            tDeaths: Math.max(0, num(pm.t?.deaths)),
            tDmg: Math.round(num(pm.t?.adr) * tR),
          };
        }
        if (exSplit) {
          const acc = sideSplitsAccByMap.get(mapInfo.key) || {
            demosCount: 0,
            ctRounds: 0, ctWins: 0, hasCtWins: false, ctKills: 0, ctDeaths: 0, ctDmg: 0,
            tRounds: 0, tWins: 0, hasTWins: false, tKills: 0, tDeaths: 0, tDmg: 0,
          };
          acc.demosCount += 1;
          acc.ctRounds += exSplit.ctRounds;
          if (exSplit.ctWins !== null) {
            acc.ctWins += exSplit.ctWins;
            acc.hasCtWins = true;
          }
          acc.ctKills += exSplit.ctKills;
          acc.ctDeaths += exSplit.ctDeaths;
          acc.ctDmg += exSplit.ctDmg;
          acc.tRounds += exSplit.tRounds;
          if (exSplit.tWins !== null) {
            acc.tWins += exSplit.tWins;
            acc.hasTWins = true;
          }
          acc.tKills += exSplit.tKills;
          acc.tDeaths += exSplit.tDeaths;
          acc.tDmg += exSplit.tDmg;
          sideSplitsAccByMap.set(mapInfo.key, acc);
        }
      }
    }
  }

  if (!demosCount) return null;
  const sideSplitsByMap = {};
  sideSplitsAccByMap.forEach((acc, mKey) => {
    sideSplitsByMap[mKey] = {
      demosCount: acc.demosCount,
      ctRounds: acc.ctRounds,
      ctWins: acc.hasCtWins ? acc.ctWins : null,
      ctKills: acc.ctKills,
      ctDeaths: acc.ctDeaths,
      ctDmg: acc.ctDmg,
      tRounds: acc.tRounds,
      tWins: acc.hasTWins ? acc.tWins : null,
      tKills: acc.tKills,
      tDeaths: acc.tDeaths,
      tDmg: acc.tDmg,
    };
  });
  const topWeapons = Object.entries(weaponKills).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([weapon, kills]) => ({ weapon, kills }));
  const nemesisWeapons = Object.entries(killedByWeapons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([weapon, count]) => ({ weapon, count }));
  const totalBlinds = extras.enemyBlinds + extras.teamBlinds + extras.selfBlinds;
  const radarHotspotsSummary = finalizeRadarHotspotsSummary(radarHotspotsAcc);

  return {
    source: 'personal-steam-drive',
    demosAnalyzedCount: demosCount,
    totalDemoRounds: extras.totalRounds,
    ...(precomputedMetricsByDemo.length ? { precomputedMetricsByDemo } : {}),
    ...(Object.keys(sideSplitsByMap).length ? { sideSplitsByMap } : {}),
    ...(radarHotspotsSummary ? { radarHotspots: radarHotspotsSummary } : {}),
    ...(qualityAlerts.length ? { qualityAlerts } : {}),
    ctSide: {
      ...ctAgg,
      adr: ctAgg.rounds ? Math.round((ctAgg.dmg / ctAgg.rounds) * 10) / 10 : 0,
      kd: ctAgg.deaths ? Math.round((ctAgg.kills / ctAgg.deaths) * 100) / 100 : ctAgg.kills,
      openingWinPct: ctAgg.openKills + ctAgg.openDeaths > 0 ? Math.round((ctAgg.openKills / (ctAgg.openKills + ctAgg.openDeaths)) * 100) : null,
    },
    tSide: {
      ...tAgg,
      adr: tAgg.rounds ? Math.round((tAgg.dmg / tAgg.rounds) * 10) / 10 : 0,
      kd: tAgg.deaths ? Math.round((tAgg.kills / tAgg.deaths) * 100) / 100 : tAgg.kills,
      openingWinPct: tAgg.openKills + tAgg.openDeaths > 0 ? Math.round((tAgg.openKills / (tAgg.openKills + tAgg.openDeaths)) * 100) : null,
    },
    openingKills: extras.openingKills,
    openingDeaths: extras.openingDeaths,
    openingWinPct: extras.openingKills + extras.openingDeaths > 0 ? Math.round((extras.openingKills / (extras.openingKills + extras.openingDeaths)) * 100) : null,
    tradeKills: extras.tradeKills,
    untradedDeathPct: extras.deathsTotal ? Math.round(((extras.deathsTotal - extras.deathsTraded) / extras.deathsTotal) * 100) : 0,
    flashAssists: extras.flashAssists,
    flashDiscipline: {
      flashesThrown: extras.flashesThrown,
      enemyBlinds: extras.enemyBlinds,
      effectiveEnemyBlinds: extras.effectiveEnemyBlinds,
      teamBlinds: extras.teamBlinds,
      selfBlinds: extras.selfBlinds,
      friendlyBlindPct: totalBlinds ? Math.round(((extras.teamBlinds + extras.selfBlinds) / totalBlinds) * 100) : 0,
    },
    utilityDiscipline: {
      flashes: extras.flashesThrown,
      smokes: extras.smokesThrown,
      he: extras.heThrown,
      molotovs: extras.molotovsThrown,
      utilPer10Rounds: extras.totalRounds ? Math.round(((extras.flashesThrown + extras.smokesThrown + extras.heThrown + extras.molotovsThrown) / extras.totalRounds) * 100) / 10 : 0,
      zeroUtilRoundsPct: extras.totalRounds ? Math.round((extras.zeroUtilRounds / extras.totalRounds) * 100) : 0,
      heDamage: extras.heDamage,
      molotovDamage: extras.molotovDamage,
    },
    hitgroupDamagePct: hitgroupAgg.count
      ? { head: Math.round(hitgroupAgg.head / hitgroupAgg.count), chest: Math.round(hitgroupAgg.chest / hitgroupAgg.count), stomach: Math.round(hitgroupAgg.stomach / hitgroupAgg.count), limb: Math.round(hitgroupAgg.limb / hitgroupAgg.count) }
      : null,
    pistolPhase: {
      rounds: extras.pistolRounds, kills: extras.pistolKills, deaths: extras.pistolDeaths,
      kd: extras.pistolDeaths ? Math.round((extras.pistolKills / extras.pistolDeaths) * 100) / 100 : extras.pistolKills,
    },
    overtimePhase: extras.otRounds ? { rounds: extras.otRounds, kills: extras.otKills, deaths: extras.otDeaths } : null,
    clutchesWon: extras.clutchesWon,
    clutchesFaced: extras.clutchesFaced,
    avgKastPct: extras.kastCount ? Math.round(extras.kastSum / extras.kastCount) : null,
    benchmarkDemoStats: {
      validDemoMatches: extras.validRoundDemosCount,
      totalDemoMatches: demosCount,
      kastPct: extras.kastWeightedRounds > 0
        ? Math.round((extras.kastWeightedSum / extras.kastWeightedRounds) * 10) / 10
        : null,
      openingKills: extras.reliableOpeningKills,
      openingDeaths: extras.reliableOpeningDeaths,
      openingAttempts: extras.reliableOpeningKills + extras.reliableOpeningDeaths,
      openingWinPct: (extras.reliableOpeningKills + extras.reliableOpeningDeaths) > 0
        ? Math.round((extras.reliableOpeningKills / (extras.reliableOpeningKills + extras.reliableOpeningDeaths)) * 1000) / 10
        : null,
      earlyDeathsUnder20s: extras.earlyDeathsUnder20s,
      earlyDeathDeathsTotal: extras.earlyDeathDeathsTotal,
      earlyDeathPct: extras.earlyDeathDeathsTotal > 0
        ? Math.round((extras.earlyDeathsUnder20s / extras.earlyDeathDeathsTotal) * 1000) / 10
        : null,
      deathsTotal: extras.reliableDeathsTotal,
      deathsTraded: extras.reliableDeathsTraded,
      untradedDeaths: Math.max(0, extras.reliableDeathsTotal - extras.reliableDeathsTraded),
      untradedDeathPct: extras.reliableDeathsTotal > 0
        ? Math.round((Math.max(0, extras.reliableDeathsTotal - extras.reliableDeathsTraded) / extras.reliableDeathsTotal) * 1000) / 10
        : null,
      clutchesWon: extras.clutchesWon,
      clutchesFaced: extras.clutchesFaced,
      clutchWinPct: extras.clutchesFaced > 0
        ? Math.round((extras.clutchesWon / extras.clutchesFaced) * 1000) / 10
        : null,
    },
    multikills: { k2: extras.k2, k3: extras.k3, k4: extras.k4, k5: extras.k5 },
    topWeapons,
    nemesisWeapons,
    recentDemoHighlights: perDemoHighlights.slice(-3),
    ...(demoTrendRecords.length ? { demoTrendRecords } : {}),
  };
}

export function buildPersonalMatchRecap({
  match = null,
  primaryDoc = null,
  secondaryDoc = null,
  reportDoc = null,
  player = null,
  locale = 'fa',
} = {}) {
  const loc = normalizeServerLocale(locale);
  const isEn = loc === 'en';
  const m = match && typeof match === 'object' ? match : {};
  const rawStats = m.stats && typeof m.stats === 'object' ? m.stats : {};
  const cleanSid = clean(m.steamId || player?.steamId64 || player?.steamId || '', 40);
  const cleanSteamName = clean(m.steamPlayerName || player?.name || '', 60);

  let insights = null;
  let pm = null;
  const hasDemo = Boolean(primaryDoc && typeof primaryDoc === 'object');
  if (hasDemo) {
    try {
      const targetQuery = cleanSid || cleanSteamName || '';
      insights = computeDossierCoachingInsights(primaryDoc, [player].filter(Boolean), [], targetQuery, secondaryDoc, reportDoc, loc);
      pm = resolvePersonalMetricsFromInsights(
        insights,
        primaryDoc,
        { ...(player || {}), steamId: cleanSid, steamPlayerName: cleanSteamName },
        { ...m, steamId: cleanSid, steamPlayerName: cleanSteamName, stats: rawStats },
        reportDoc
      );
    } catch {
      insights = null;
      pm = null;
    }
  }

  const ovPlayers = hasDemo && Array.isArray(primaryDoc.players) ? primaryDoc.players : [];
  const ovPlayer = ovPlayers.find((p) => {
    if (pm && p.player_id != null && String(p.player_id) === String(pm.player_id)) return true;
    if (cleanSid && (String(p.steamid || '').trim() === cleanSid || String(p.player_id || '').replace(/^steam:/, '') === cleanSid)) return true;
    if (cleanSteamName && String(p.display_name || '').toLowerCase() === cleanSteamName.toLowerCase()) return true;
    return false;
  }) || null;
  const ovStats = ovPlayer?.stats || ovPlayer?.aggregates || null;
  const ovHsPct = ovStats?.hs_percent != null
    ? Number(ovStats.hs_percent)
    : (num(ovStats?.kills) > 0 && ovStats?.headshot_kills != null
        ? Math.round((num(ovStats.headshot_kills) / num(ovStats.kills)) * 100)
        : 0);

  const kills = rawStats.kills != null ? Math.max(0, Math.round(num(rawStats.kills))) : Math.max(0, Math.round(num(pm?.agg?.kills ?? ovStats?.kills)));
  const deaths = rawStats.deaths != null ? Math.max(0, Math.round(num(rawStats.deaths))) : Math.max(0, Math.round(num(pm?.agg?.deaths ?? ovStats?.deaths)));
  const assists = rawStats.assists != null ? Math.max(0, Math.round(num(rawStats.assists))) : Math.max(0, Math.round(num(pm?.agg?.assists ?? ovStats?.assists)));
  const damage = rawStats.damage != null ? Math.max(0, Math.round(num(rawStats.damage))) : Math.max(0, Math.round(num(pm?.agg?.damage ?? ovStats?.total_damage ?? ovStats?.damage)));
  const adr = Math.round((rawStats.adr != null ? num(rawStats.adr) : num(pm?.agg?.adr ?? ovStats?.adr)) * 10) / 10;
  const hs = Math.min(100, Math.max(0, Math.round(rawStats.hs != null ? num(rawStats.hs) : num(pm?.agg?.hs_percent ?? ovHsPct))));
  const ef = rawStats.ef != null ? Math.max(0, Math.round(num(rawStats.ef))) : Math.max(0, Math.round(num(pm?.flashAudit?.enemyBlinds ?? ovStats?.enemy_blinds ?? ovStats?.enemies_flashed)));
  const ud = rawStats.ud != null ? Math.max(0, Math.round(num(rawStats.ud))) : Math.max(0, Math.round(num(pm?.agg?.utility_damage ?? ovStats?.utility_damage)));
  const mvp = rawStats.mvp != null ? Math.max(0, Math.round(num(rawStats.mvp))) : Math.max(0, Math.round(num(pm?.agg?.mvps ?? ovStats?.mvps)));
  const kd = Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;
  const score10 = rawStats.score10 != null && Number.isFinite(Number(rawStats.score10))
    ? Math.round(Number(rawStats.score10) * 100) / 100
    : (m.score10 != null && Number.isFinite(Number(m.score10))
        ? Math.round(Number(m.score10) * 100) / 100
        : scoreForMatchServer({ kills, deaths, assists, damage, adr, hs, ef, ud, mvp }));

  const s1 = Math.max(0, Math.round(num(m.team1Score)));
  const s2 = Math.max(0, Math.round(num(m.team2Score)));
  const rawRes = String(m.result || (s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T')).toUpperCase();
  const result = rawRes === 'W' || rawRes === 'L' || rawRes === 'T' ? rawRes : (s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T');
  const mapNameRaw = clean(m.mapName || insights?.map_name || primaryDoc?.match?.map_name || primaryDoc?.map_name || 'CS2', 60);
  const mapLabel = mapNameRaw.replace(/^de_/, '') || 'CS2';
  const mode = clean(m.mode || 'premier', 30);
  const source = clean(m.source || (hasDemo ? 'demo' : 'manual'), 30);
  const dateIso = m.date ? String(m.date) : '';
  const dateLabel = formatServerDateByLocale(dateIso, loc);

  const demoReliable = hasDemo && Boolean(
    insights?.round_derived_metrics_reliable === true
    || insights?.quality_status === 'valid'
    || primaryDoc?.quality?.round_derived_metrics_reliable === true
  );

  const rawTurningPoints = hasDemo
    ? (Array.isArray(insights?.turning_points) && insights.turning_points.length
        ? insights.turning_points
        : (Array.isArray(primaryDoc?.tactical_metrics?.turning_points) && primaryDoc.tactical_metrics.turning_points.length
            ? primaryDoc.tactical_metrics.turning_points
            : (Array.isArray(primaryDoc?.turning_points) ? primaryDoc.turning_points : [])))
    : [];

  const localizeTpReason = (rawText) => {
    const raw = String(rawText || '').trim();
    if (!raw || raw === 'راند چرخشی' || raw === 'Turning point round') {
      return tServer(loc, 'turningPointFallback');
    }
    if (isEn) return raw;
    const translateClause = (clauseRaw) => {
      const c = String(clauseRaw || '').trim();
      if (!c) return '';
      if (c === 'Eco win vs full buy') return 'برد اکو مقابل فول‌بای حریف';
      if (c === 'Eco win vs half buy') return 'برد اکو مقابل نیمه‌بای حریف';
      if (c === 'Force-buy win vs full buy') return 'برد فورس‌بای مقابل فول‌بای حریف';
      if (c === 'Force-buy win vs half buy') return 'برد فورس‌بای مقابل نیمه‌بای حریف';
      if (c === '1v3+ clutch won') return 'برد کلاچ ۱ به ۳+';
      if (c === '1v2 clutch won') return 'برد کلاچ ۱ به ۲';
      if (c === '1v1 clutch won') return 'برد کلاچ ۱ به ۱';
      if (c === 'Overcame 4v5 disadvantage') return 'جبران برتری عددی حریف (۴ به ۵)';
      if (c === 'Converted bonus round') return 'برد راند بونوس';
      if (c === 'Overtime round') return 'راند اضافه‌وقت (Overtime)';
      if (c === 'Match-point pressure') return 'فشار راند امتیاز پایانی';
      if (c === 'Late tied round') return 'راند حساس در امتیاز مساوی';
      const streakMatch = c.match(/^Ended\s+(\d+)-round win streak$/i);
      if (streakMatch) return `قطع نوار برد ${streakMatch[1]} رانده حریف`;
      const mkMatch = c.match(/^(\d+)K impact round$/i);
      if (mkMatch) return `راند تأثیرگذار ${mkMatch[1]} کیل`;
      const pistolMatch = c.match(/^Half\s+(\d+)\s+pistol round$/i);
      if (pistolMatch) {
        return pistolMatch[1] === '2' ? 'راند پیستول نیمه دوم' : pistolMatch[1] === '1' ? 'راند پیستول نیمه اول' : `راند پیستول نیمه ${pistolMatch[1]}`;
      }
      return c;
    };
    return raw.split(/\s*;\s*/).map(translateClause).filter(Boolean).join(' · ');
  };

  const turningPoints = rawTurningPoints
    .filter((tp) => tp && num(tp.round_number ?? tp.roundNumber) > 0)
    .sort((a, b) => (num(b.swing_score ?? b.swingScore) - num(a.swing_score ?? a.swingScore)) || (num(a.round_number ?? a.roundNumber) - num(b.round_number ?? b.roundNumber)))
    .slice(0, 3)
    .map((tp) => {
      const rawReason = String(tp.reason || (Array.isArray(tp.reasons) ? tp.reasons[0] : '') || '').trim();
      const resolvedReason = localizeTpReason(rawReason);
      const sideRaw = String(tp.winner_side || tp.winnerSide || '').toUpperCase();
      const winnerSide = sideRaw === 'CT' || sideRaw === 'T' ? sideRaw : null;
      const calloutRaw = tp.bomb_plant_callout || tp.callout || '';
      const scoreTransition = tp.score_before && tp.score_after
        ? `${clean(tp.score_before, 20)}→${clean(tp.score_after, 20)}`
        : null;
      return {
        roundNumber: Math.round(num(tp.round_number ?? tp.roundNumber)),
        winnerSide,
        reason: clean(resolvedReason, 180),
        swingScore: numOrNull(tp.swing_score ?? tp.swingScore),
        callout: calloutRaw ? clean(calloutRaw, 80) : null,
        scoreTransition,
      };
    });

  const buildSideSummary = (rawSide) => {
    if (!rawSide || typeof rawSide !== 'object') return null;
    const rounds = Math.round(num(rawSide.rounds ?? rawSide.rounds_played));
    if (rounds <= 0) return null;
    const roundsWon = rawSide.roundsWon != null
      ? Math.round(num(rawSide.roundsWon))
      : (rawSide.rounds_won != null ? Math.round(num(rawSide.rounds_won)) : null);
    const sideAdr = rawSide.adr != null && Number.isFinite(Number(rawSide.adr)) ? Math.round(Number(rawSide.adr) * 10) / 10 : null;
    const sideKills = rawSide.kills != null ? Math.round(num(rawSide.kills)) : null;
    const sideDeaths = rawSide.deaths != null ? Math.round(num(rawSide.deaths)) : null;
    const sideKd = rawSide.kd != null && Number.isFinite(Number(rawSide.kd))
      ? Math.round(Number(rawSide.kd) * 100) / 100
      : (sideKills != null && sideDeaths != null ? Math.round((sideDeaths > 0 ? sideKills / sideDeaths : sideKills) * 100) / 100 : null);
    const winPct = roundsWon != null ? Math.round((roundsWon / rounds) * 100) : null;
    return { rounds, roundsWon, adr: sideAdr, kills: sideKills, deaths: sideDeaths, kd: sideKd, winPct };
  };

  const ctSplit = hasDemo ? buildSideSummary(pm?.ct || ovPlayer?.side_splits?.CT || null) : null;
  const tSplit = hasDemo ? buildSideSummary(pm?.t || ovPlayer?.side_splits?.T || null) : null;
  const sideSplits = (ctSplit || tSplit) ? { ct: ctSplit, t: tSplit, reliable: demoReliable } : null;

  const topWeaponRaw = hasDemo && Array.isArray(pm?.aimAndWeapons?.topKillWeapons) ? pm.aimAndWeapons.topKillWeapons[0] : null;
  const topWeapon = topWeaponRaw && (topWeaponRaw.weapon || topWeaponRaw.name)
    ? {
        name: clean(topWeaponRaw.weapon || topWeaponRaw.name, 40),
        kills: Math.round(num(topWeaponRaw.kills ?? topWeaponRaw.count)),
        hsPct: topWeaponRaw.hsPct != null ? Math.round(num(topWeaponRaw.hsPct)) : (topWeaponRaw.hs_percent != null ? Math.round(num(topWeaponRaw.hs_percent)) : null),
      }
    : null;

  const pickTopHotspot = (arr) => {
    if (!Array.isArray(arr) || !arr.length) return null;
    const sorted = arr
      .map((item) => ({
        zone: clean(item?.display_zone || item?.zone || item?.callout || item?.area || '', 60),
        count: Math.round(num(item?.count ?? item?.value ?? item?.kills ?? item?.deaths)),
      }))
      .filter((item) => item.zone && item.count > 0)
      .sort((a, b) => b.count - a.count);
    return sorted[0] || null;
  };
  const hotspotContainer = ovPlayer?.tactical_metrics?.radar_hotspots || pm?.tactical_metrics?.radar_hotspots || null;
  const deathHotspot = hasDemo ? pickTopHotspot(hotspotContainer?.deaths) : null;
  const killHotspot = hasDemo ? pickTopHotspot(hotspotContainer?.kills) : null;

  const openingKills = hasDemo ? numOrNull(pm?.openingDuels?.kills ?? ovStats?.opening_kills ?? ovPlayer?.tactical_metrics?.opening_kills) : null;
  const openingDeaths = hasDemo ? numOrNull(pm?.openingDuels?.deaths ?? ovStats?.opening_deaths ?? ovPlayer?.tactical_metrics?.opening_deaths) : null;
  const openingDuels = (openingKills != null && openingDeaths != null && (openingKills + openingDeaths) > 0)
    ? {
        kills: Math.round(openingKills),
        deaths: Math.round(openingDeaths),
        winPct: Math.round((openingKills / (openingKills + openingDeaths)) * 100),
      }
    : null;

  const resultLabel = isEn
    ? (result === 'W' ? 'Win' : result === 'L' ? 'Loss' : 'Draw')
    : (result === 'W' ? 'برد' : result === 'L' ? 'باخت' : 'تساوی');

  const discordLines = isEn
    ? [
        `**MatchMind CS2 — Match Recap | ${mapLabel}**`,
        `${resultLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode.toUpperCase()}`,
        '',
        `Scoreboard: **${kills}/${deaths}/${assists}** (K/D ${kd.toFixed(2)}) | ADR **${adr}** | HS **${hs}%** | Score **${score10.toFixed(2)}/10**`,
        `Utility: **${ef} EF** · **${ud} UD** · MVP **${mvp}**`,
      ]
    : [
        `**MatchMind CS2 — گزارش بازی | ${mapLabel}**`,
        `${resultLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode.toUpperCase()}`,
        '',
        `اسکوربورد: **${kills}/${deaths}/${assists}** (K/D ${kd.toFixed(2)}) | ADR **${adr}** | HS **${hs}%** | نمره **${score10.toFixed(2)}/10**`,
        `یوتیلیتی: **${ef} EF** · **${ud} UD** · MVP **${mvp}**`,
      ];

  if (sideSplits && (sideSplits.ct || sideSplits.t)) {
    const parts = [];
    if (sideSplits.ct) {
      parts.push(`CT: ${sideSplits.ct.roundsWon ?? '—'}/${sideSplits.ct.rounds}${sideSplits.ct.adr != null ? ` (ADR ${sideSplits.ct.adr})` : ''}`);
    }
    if (sideSplits.t) {
      parts.push(`T: ${sideSplits.t.roundsWon ?? '—'}/${sideSplits.t.rounds}${sideSplits.t.adr != null ? ` (ADR ${sideSplits.t.adr})` : ''}`);
    }
    discordLines.push(`${isEn ? 'Side Split' : 'عملکرد سایدها'}: ${parts.join(' | ')}`);
  }

  const extraBits = [];
  if (topWeapon) extraBits.push(`${isEn ? 'Top Weapon' : 'سلاح برتر'}: ${topWeapon.name} (${topWeapon.kills}K)`);
  if (deathHotspot) extraBits.push(`${isEn ? 'Top Death Zone' : 'بیشترین مرگ'}: ${deathHotspot.zone} (${deathHotspot.count}×)`);
  if (killHotspot) extraBits.push(`${isEn ? 'Top Kill Zone' : 'بیشترین کیل'}: ${killHotspot.zone} (${killHotspot.count}×)`);
  if (extraBits.length) discordLines.push(extraBits.join(' · '));

  if (turningPoints.length) {
    discordLines.push('', isEn ? '**Turning Points:**' : '**راندهای سرنوشت‌ساز:**');
    turningPoints.forEach((tp) => {
      const sideTag = tp.winnerSide ? ` (${tp.winnerSide})` : '';
      const zoneTag = tp.callout ? ` [${tp.callout}]` : '';
      discordLines.push(isEn
        ? `- R${tp.roundNumber}${sideTag}${zoneTag}: ${tp.reason}`
        : `- راند ${tp.roundNumber}${sideTag}${zoneTag}: ${tp.reason}`);
    });
  } else if (!hasDemo) {
    discordLines.push('', isEn ? '_Scoreboard-only recap (no demo archive linked)._' : '_خلاصه بر پایهٔ اسکوربورد (دمویی لینک نشده است)._');
  }

  return {
    matchId: String(m.id || ''),
    mapLabel,
    mode,
    source,
    result,
    resultLabel,
    team1Score: s1,
    team2Score: s2,
    date: dateIso,
    dateLabel,
    hasDemo,
    demoReliable,
    stats: { kills, deaths, assists, damage, adr, hs, ef, ud, mvp, kd, score10 },
    sideSplits,
    turningPoints,
    topWeapon,
    deathHotspot,
    killHotspot,
    openingDuels,
    discordText: discordLines.join('\n'),
  };
}

export function buildInstantDemoCoachReport({
  primaryDoc = null,
  secondaryDoc = null,
  reportDoc = null,
  match = null,
  player = null,
  calibration = null,
  steamId = '',
  steamPlayerName = '',
  goalEvaluation = null,
  locale = 'fa',
} = {}) {
  const loc = normalizeServerLocale(locale);
  const isEn = loc === 'en';
  const m = match && typeof match === 'object' ? match : {};
  const stats = m.stats && typeof m.stats === 'object' ? m.stats : {};
  const cleanSid = clean(steamId || m.steamId || player?.steamId64 || '', 40);
  const cleanSteamName = clean(steamPlayerName || m.steamPlayerName || player?.name || '', 60);

  let insights = null;
  let pm = null;
  if (primaryDoc && typeof primaryDoc === 'object') {
    try {
      const targetQuery = cleanSid || cleanSteamName || '';
      insights = computeDossierCoachingInsights(primaryDoc, [player].filter(Boolean), [], targetQuery, secondaryDoc, reportDoc, loc);
      pm = resolvePersonalMetricsFromInsights(
        insights,
        primaryDoc,
        { ...(player || {}), steamId: cleanSid, steamPlayerName: cleanSteamName },
        { ...m, steamId: cleanSid, steamPlayerName: cleanSteamName, stats },
        reportDoc
      );
    } catch {
      insights = null;
      pm = null;
    }
  }

  const ovPlayer = primaryDoc && Array.isArray(primaryDoc.players)
    ? primaryDoc.players.find((p) => {
        if (pm && String(p.player_id) === String(pm.player_id)) return true;
        if (cleanSid && (String(p.steamid || '').trim() === cleanSid || String(p.player_id || '').replace(/^steam:/, '') === cleanSid)) return true;
        return cleanSteamName && String(p.display_name || '').toLowerCase() === cleanSteamName.toLowerCase();
      }) || null
    : null;
  const ovStats = ovPlayer?.stats || ovPlayer?.aggregates || null;
  const ovHsPct = ovStats?.hs_percent != null
    ? Number(ovStats.hs_percent)
    : (num(ovStats?.kills) > 0 && ovStats?.headshot_kills != null
        ? Math.round((num(ovStats.headshot_kills) / num(ovStats.kills)) * 100)
        : 0);

  const kills = stats.kills != null ? num(stats.kills) : num(pm?.agg?.kills ?? ovStats?.kills);
  const deaths = stats.deaths != null ? num(stats.deaths) : num(pm?.agg?.deaths ?? ovStats?.deaths);
  const assists = stats.assists != null ? num(stats.assists) : num(pm?.agg?.assists ?? ovStats?.assists);
  const adr = Math.round((stats.adr != null ? num(stats.adr) : num(pm?.agg?.adr ?? ovStats?.adr)) * 10) / 10;
  const hsPct = Math.round(stats.hs != null ? num(stats.hs) : num(pm?.agg?.hs_percent ?? ovHsPct));
  const utilityDamage = Math.round(stats.ud != null ? num(stats.ud) : num(pm?.agg?.utility_damage ?? ovStats?.utility_damage));
  const enemiesFlashed = Math.round(stats.ef != null ? num(stats.ef) : num(pm?.flashAudit?.enemyBlinds ?? ovStats?.enemy_blinds ?? ovStats?.enemies_flashed));
  const mvps = Math.round(stats.mvp != null ? num(stats.mvp) : num(pm?.agg?.mvps ?? ovStats?.mvps));
  const kd = Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;

  const s1 = Math.max(0, Math.round(num(m.team1Score)));
  const s2 = Math.max(0, Math.round(num(m.team2Score)));
  const resultCode = String(m.result || (s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T')).toUpperCase();
  const mapLabel = clean(m.mapName || insights?.map_name || primaryDoc?.match?.map_name || 'Mirage', 40).replace(/^de_/, '');

  const kastRaw = pm?.agg?.kast_pct ?? ovStats?.kast_pct ?? ovPlayer?.tactical_metrics?.kast_pct ?? null;
  const kastPct = kastRaw != null && Number.isFinite(Number(kastRaw)) ? Math.round(Number(kastRaw) * 10) / 10 : null;
  const openingKills = pm?.openingDuels?.kills ?? ovStats?.opening_kills ?? ovPlayer?.tactical_metrics?.opening_kills ?? null;
  const openingDeaths = pm?.openingDuels?.deaths ?? ovStats?.opening_deaths ?? ovPlayer?.tactical_metrics?.opening_deaths ?? null;
  const openingWinPct = (openingKills != null && openingDeaths != null && (openingKills + openingDeaths) > 0)
    ? Math.round((openingKills / (openingKills + openingDeaths)) * 100)
    : null;
  const clutchesWon = pm?.agg?.clutches_won ?? ovPlayer?.tactical_metrics?.clutches?.wins ?? ovPlayer?.tactical_metrics?.clutches_won ?? null;
  const clutchesFaced = ovPlayer?.tactical_metrics?.clutches?.attempts ?? ovPlayer?.tactical_metrics?.clutches_faced ?? null;
  const earlyDeathsUnder20s = ovPlayer?.tactical_metrics?.early_deaths_under_20s ?? null;
  const untradedDeathPct = pm?.trades?.untradedDeathPct ?? null;

  const ctRaw = pm?.ct || null;
  const tRaw = pm?.t || null;
  const ctSplit = ctRaw && Number(ctRaw.rounds) > 0
    ? { rounds: Number(ctRaw.rounds), wins: ctRaw.roundsWon ?? null, adr: ctRaw.adr ?? null, kd: ctRaw.kd ?? null, winPct: (ctRaw.roundsWon != null && ctRaw.rounds > 0) ? Math.round((ctRaw.roundsWon / ctRaw.rounds) * 100) : null }
    : null;
  const tSplit = tRaw && Number(tRaw.rounds) > 0
    ? { rounds: Number(tRaw.rounds), wins: tRaw.roundsWon ?? null, adr: tRaw.adr ?? null, kd: tRaw.kd ?? null, winPct: (tRaw.roundsWon != null && tRaw.rounds > 0) ? Math.round((tRaw.roundsWon / tRaw.rounds) * 100) : null }
    : null;

  const topWeaponObj = Array.isArray(pm?.aimAndWeapons?.topKillWeapons) && pm.aimAndWeapons.topKillWeapons[0]
    ? pm.aimAndWeapons.topKillWeapons[0]
    : null;
  const deathHotspotArr = Array.isArray(ovPlayer?.tactical_metrics?.radar_hotspots?.deaths)
    ? ovPlayer.tactical_metrics.radar_hotspots.deaths
    : [];
  const topDeathZone = deathHotspotArr.length
    ? [...deathHotspotArr].sort((a, b) => num(b.count) - num(a.count))[0]
    : null;
  const turningPointsRaw = Array.isArray(primaryDoc?.tactical_metrics?.turning_points) && primaryDoc.tactical_metrics.turning_points.length
    ? primaryDoc.tactical_metrics.turning_points
    : (Array.isArray(primaryDoc?.turning_points) && primaryDoc.turning_points.length
        ? primaryDoc.turning_points
        : (Array.isArray(insights?.turning_points) ? insights.turning_points : []));
  const turningPoints = turningPointsRaw.slice(0, 2).map((tp) => ({
    round: Number(tp.round_number || tp.roundNumber || 0),
    reasons: Array.isArray(tp.reasons) ? tp.reasons.slice(0, 2) : (tp.reason ? [clean(tp.reason, 120)] : []),
    deltaScore: tp.score_after && tp.score_before
      ? `${tp.score_before}->${tp.score_after}`
      : (tp.winner_side ? `${tp.winner_side}${tp.reason ? ` · ${clean(tp.reason, 60)}` : ''}` : clean(tp.reason || '', 80)),
  }));

  const _sanitizeCalibFn =
    typeof _insightsHandlers !== 'undefined' && typeof _insightsHandlers.sanitizePlayerCalibrationContext === 'function'
      ? _insightsHandlers.sanitizePlayerCalibrationContext
      : (typeof sanitizePlayerCalibrationContext === 'function' ? sanitizePlayerCalibrationContext : null);
  const _computeBenchFn =
    typeof _insightsHandlers !== 'undefined' && typeof _insightsHandlers.computeRankBenchmarkComparison === 'function'
      ? _insightsHandlers.computeRankBenchmarkComparison
      : (typeof computeRankBenchmarkComparison === 'function' ? computeRankBenchmarkComparison : null);

  const safeCalib = calibration ? ((_sanitizeCalibFn ? _sanitizeCalibFn(calibration) : null) || calibration) : null;
  const bench = _computeBenchFn
    ? _computeBenchFn({
        calibration: safeCalib,
        personalMatches: [{ ...m, mapName: mapLabel, stats: { kills, deaths, assists, adr, hs: hsPct, ud: utilityDamage, ef: enemiesFlashed, mvp: mvps } }],
        statsSummary: { games: 1, adrAvg: adr, kd, hsPct, udPerGame: utilityDamage },
        locale: loc,
      })
    : null;
  const rankKeys = new Set(['adr', 'kd_ratio', 'headshot_pct', 'utility_dmg_per_game']);
  const rankMetrics = (bench?.metrics || [])
    .filter((item) => rankKeys.has(item.key) && item.status !== 'insufficient_data')
    .map((item) => ({
      key: item.key,
      playerValue: item.playerValue,
      currentTierTarget: item.currentTierTarget,
      nextTierTarget: item.nextTierTarget,
      deltaCurrent: item.deltaCurrent,
      deltaNext: item.deltaNext,
      status: item.status,
      unit: item.unit,
    }));

  const strengths = [];
  const fixes = [];

  const adrBench = rankMetrics.find((x) => x.key === 'adr');
  const kdBench = rankMetrics.find((x) => x.key === 'kd_ratio');
  const udBench = rankMetrics.find((x) => x.key === 'utility_dmg_per_game');

  if (adrBench && (adrBench.status === 'above_next_tier' || adrBench.status === 'above_tier')) {
    strengths.push(isEn
      ? `Strong damage output (${adr} ADR, above your ${bench.currentTierLabel} target of ${adrBench.currentTierTarget}).`
      : `تأثیرگذاری بالای دمیج (${adr} ADR؛ بالاتر از معیار ${bench.currentTierLabel} یعنی ${adrBench.currentTierTarget}).`);
  } else if (adrBench && adrBench.status === 'below_tier') {
    fixes.push(isEn
      ? `Raise fight involvement: ${adr} ADR trailed your ${bench.currentTierLabel} target (${adrBench.currentTierTarget}) by ${Math.abs(adrBench.deltaCurrent)}.`
      : `درگیری و دمیج بیشتری بگیرید: ADR شما (${adr}) به اندازهٔ ${Math.abs(adrBench.deltaCurrent)} پایین‌تر از معیار ${bench.currentTierLabel} (${adrBench.currentTierTarget}) بود.`);
  }

  if (kdBench && (kdBench.status === 'above_next_tier' || kdBench.status === 'above_tier')) {
    strengths.push(isEn
      ? `Positive duel conversion (${kills}/${deaths}, ${kd.toFixed(2)} K/D).`
      : `تبادل دوئل مثبت در طول مسابقه (${kills}/${deaths} با K/D برابر ${kd.toFixed(2)}).`);
  } else if (kdBench && kdBench.status === 'below_tier' && deaths > kills) {
    fixes.push(isEn
      ? `Cut isolated deaths (${kills}/${deaths}, ${kd.toFixed(2)} K/D vs ${kdBench.currentTierTarget} rank target).`
      : `کاهش مرگ‌های بدون جبران: نسبت ${kd.toFixed(2)} K/D (${kills}/${deaths}) پایین‌تر از هدف رنک (${kdBench.currentTierTarget}) بود.`);
  }

  if (kastPct !== null && kastPct >= 74) {
    strengths.push(isEn
      ? `Consistent round impact with ${kastPct}% KAST.`
      : `پایداری بالا در راندها با ثبت ${kastPct}% KAST.`);
  }
  if (openingKills !== null && openingDeaths !== null && openingKills >= 3 && (openingWinPct === null || openingWinPct >= 55)) {
    strengths.push(isEn
      ? `Impactful entry duels (${openingKills} opening kills${openingWinPct !== null ? `, ${openingWinPct}% win rate` : ''}).`
      : `شروع تهاجمی و موفق راندها (${openingKills} اوپنینگ کیل${openingWinPct !== null ? ` با نرخ برد ${openingWinPct}%` : ''}).`);
  }

  if (earlyDeathsUnder20s !== null && earlyDeathsUnder20s >= 2) {
    fixes.push(isEn
      ? `Avoid predictable early peeks: ${earlyDeathsUnder20s} deaths happened in the first 20s of rounds.`
      : `جلوگیری از پیک‌های تکراری اول راند: ${earlyDeathsUnder20s} مرگ در ۲۰ ثانیهٔ نخست راند ثبت شد.`);
  }
  if (topDeathZone && num(topDeathZone.count) >= 2 && (topDeathZone.area_callout || topDeathZone.zone)) {
    const zName = String(topDeathZone.area_callout || topDeathZone.zone);
    fixes.push(isEn
      ? `Review positioning at ${zName}: ${topDeathZone.count} deaths clustered in this zone (check 2D Radar below).`
      : `بازبینی پوزیشن در ${zName}: ${topDeathZone.count} مرگ شما در این زون تکرار شده است (روی رادار زیر کلیک کنید).`);
  }
  if (udBench && udBench.status === 'below_tier') {
    fixes.push(isEn
      ? `Boost utility impact: ${utilityDamage} UD vs ${udBench.currentTierTarget} expected at your rank.`
      : `استفادهٔ هدفمندتر از نارنجک و مولوتوف: دمیج یوتیلیتی ${utilityDamage} پایین‌تر از معیار رنک (${udBench.currentTierTarget}) بود.`);
  } else if (untradedDeathPct !== null && untradedDeathPct >= 58) {
    fixes.push(isEn
      ? `Play closer to teammates for refrags (${untradedDeathPct}% of deaths went untraded).`
      : `هماهنگی نزدیک‌تر با هم‌تیمی برای ترید کیل (${untradedDeathPct}% از مرگ‌ها بدون ترید ماند).`);
  }
  if (ctSplit && tSplit && Math.abs(ctSplit.adr - tSplit.adr) >= 22) {
    const weakerSide = ctSplit.adr < tSplit.adr ? 'CT' : 'T';
    const weakAdr = weakerSide === 'CT' ? ctSplit.adr : tSplit.adr;
    const strongAdr = weakerSide === 'CT' ? tSplit.adr : ctSplit.adr;
    fixes.push(isEn
      ? `Balance ${weakerSide}-side impact (${weakAdr} ADR vs ${strongAdr} on ${weakerSide === 'CT' ? 'T' : 'CT'}).`
      : `تقویت عملکرد در سمت ${weakerSide} (${weakAdr} ADR در برابر ${strongAdr} در سمت مقابل).`);
  }

  if (!strengths.length) {
    strengths.push(isEn
      ? `Match telemetry (${kills}/${deaths}/${assists}, ${adr} ADR) archived cleanly to Google Drive.`
      : `آمار کامل مسابقه (${kills}/${deaths}/${assists} و ${adr} ADR) با موفقیت در گوگل درایو ثبت شد.`);
  }
  if (!fixes.length) {
    fixes.push(isEn
      ? `Focus on raising consistency toward ${bench?.nextTierLabel || 'next tier'} targets across your next 3 matches.`
      : `تمرکز روی تثبیت آمار در سطح ${bench?.nextTierLabel || 'رنک بالاتر'} در ۳ بازی آینده.`);
  }

  let suggestedGoal = null;
  if (earlyDeathsUnder20s !== null && earlyDeathsUnder20s >= 2) {
    suggestedGoal = {
      metricKey: 'deaths',
      targetValue: Math.max(8, deaths - 2),
      text: isEn
        ? `Cut early peeks on ${mapLabel} and finish under ${Math.max(8, deaths - 2)} deaths`
        : `حذف پیک‌های ۲۰ ثانیهٔ اول در ${mapLabel} و پایان بازی با کمتر از ${Math.max(8, deaths - 2)} مرگ`,
    };
  } else if (udBench && udBench.status === 'below_tier') {
    suggestedGoal = {
      metricKey: 'ud',
      targetValue: Math.round(udBench.currentTierTarget),
      text: isEn
        ? `Hit at least ${Math.round(udBench.currentTierTarget)} Utility Damage in next match`
        : `رسیدن به حداقل ${Math.round(udBench.currentTierTarget)} دمیج یوتیلیتی در بازی بعدی`,
    };
  } else if (adrBench && adrBench.status === 'below_tier') {
    suggestedGoal = {
      metricKey: 'adr',
      targetValue: Math.round(adrBench.currentTierTarget),
      text: isEn
        ? `Reach ${Math.round(adrBench.currentTierTarget)}+ ADR on ${mapLabel} / next match`
        : `ثبت حداقل ${Math.round(adrBench.currentTierTarget)} ADR در بازی بعدی`,
    };
  } else {
    const nextAdr = Math.max(Math.round(adr + 5), Math.round(adrBench?.nextTierTarget || 85));
    suggestedGoal = {
      metricKey: 'adr',
      targetValue: nextAdr,
      text: isEn
        ? `Push pace toward ${nextAdr} ADR for ${bench?.nextTierLabel || 'higher rank'}`
        : `هدف‌گذاری ${nextAdr} ADR برای نزدیک‌شدن به سطح ${bench?.nextTierLabel || 'رنک بالاتر'}`,
    };
  }

  const verdictHeadline = resultCode === 'W'
    ? (isEn ? `Victory on ${mapLabel} (${s1}:${s2})` : `برد در ${mapLabel} (${s1} : ${s2})`)
    : resultCode === 'L'
      ? (isEn ? `Loss on ${mapLabel} (${s1}:${s2})` : `باخت در ${mapLabel} (${s1} : ${s2})`)
      : (isEn ? `Draw on ${mapLabel} (${s1}:${s2})` : `تساوی در ${mapLabel} (${s1} : ${s2})`);

  const verdictSummary = isEn
    ? `You posted ${kills}/${deaths}/${assists} (${kd.toFixed(2)} K/D, ${adr} ADR${kastPct !== null ? `, ${kastPct}% KAST` : ''}) benchmarked against ${bench?.currentTierLabel || 'your rank'}.`
    : `عملکرد شما با ${kills}/${deaths}/${assists} (${kd.toFixed(2)} K/D و ${adr} ADR${kastPct !== null ? ` و ${kastPct}% KAST` : ''}) در برابر معیار ${bench?.currentTierLabel || 'رنک فعلی'} بررسی شد.`;

  const rawBestRound = pm?.notableRounds?.bestRounds?.[0] || null;
  const rawCostlyRound = pm?.notableRounds?.costlyRounds?.[0] || null;
  const bestRoundOut = rawBestRound
    ? {
        round: Number(rawBestRound.roundNumber ?? rawBestRound.round ?? 0),
        side: rawBestRound.side || '',
        kills: num(rawBestRound.kills),
        damage: num(rawBestRound.damage),
      }
    : null;
  const costlyRoundOut = rawCostlyRound
    ? {
        round: Number(rawCostlyRound.roundNumber ?? rawCostlyRound.round ?? 0),
        side: rawCostlyRound.side || '',
        summary: rawCostlyRound.summary || (
          rawCostlyRound.openingDeath
            ? (isEn ? 'Opening death without impact' : 'مرگ اوپنینگ بدون جبران')
            : (num(rawCostlyRound.teamBlindsInRound) > 0
                ? (isEn ? `Team blind (${rawCostlyRound.teamBlindsInRound})` : `فلش هم‌تیمی (${rawCostlyRound.teamBlindsInRound})`)
                : `${num(rawCostlyRound.kills)}K / ${num(rawCostlyRound.deaths)}D`)
        ),
      }
    : null;

  return {
    locale: loc,
    geminiCallsUsed: 0,
    mapName: mapLabel,
    result: resultCode,
    score1: s1,
    score2: s2,
    verdictHeadline,
    verdictSummary,
    kpis: {
      kills,
      deaths,
      assists,
      kd,
      adr,
      hsPct,
      utilityDamage,
      enemiesFlashed,
      mvps,
      kastPct,
      openingKills,
      openingDeaths,
      openingWinPct,
      clutchesWon,
      clutchesFaced,
      earlyDeathsUnder20s,
      untradedDeathPct,
    },
    sideSplits: { ct: ctSplit, t: tSplit },
    rankSnapshot: {
      currentTierLabel: bench?.currentTierLabel || '',
      nextTierLabel: bench?.nextTierLabel || '',
      isTopTier: Boolean(bench?.isTopTier),
      metrics: rankMetrics,
    },
    strengths: strengths.slice(0, 3),
    fixes: fixes.slice(0, 3),
    highlights: {
      topWeapon: topWeaponObj ? { weapon: topWeaponObj.weapon, kills: topWeaponObj.kills, hsPct: topWeaponObj.hsPct } : null,
      deathHotspot: topDeathZone ? { zone: String(topDeathZone.area_callout || topDeathZone.zone || ''), count: num(topDeathZone.count) } : null,
      bestRound: bestRoundOut && bestRoundOut.round > 0 ? bestRoundOut : null,
      costlyRound: costlyRoundOut && costlyRoundOut.round > 0 ? costlyRoundOut : null,
      turningPoints,
    },
    suggestedGoal,
    goalEvaluation: goalEvaluation || null,
  };
}
