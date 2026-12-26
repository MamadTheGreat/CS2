/* CS2 Coach Personal Map Analyzer & Lobby Draft Advice Service (/server/services/map-advice.js)
 * Server VM wrapper around public/personal-map-advice.js plus 5v5 lobby tactical map/role analysis
 * and BO3/BO5 draft map pick/ban recommendation helpers.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { normalizeServerLocale } from '../locales/registry.js';
import { BO3_MAP_NAMES, clean, num, mvpVal, scoreForMatchServer } from './sheets-store.js';
import { normalizeDemoMapName } from './demo-pipeline.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const personalMapAdviceEngine = (() => {
  const code = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'personal-map-advice.js'), 'utf8');
  const box = { module: { exports: {} }, exports: {}, console, Intl };
  vm.runInNewContext(code, box, { filename: 'public/personal-map-advice.js' });
  return box.module.exports;
})();

export function normalizeModeFilter(mode) {
  return personalMapAdviceEngine.normalizeModeFilter(mode);
}

export function normalizeMapInfo(mapName) {
  return personalMapAdviceEngine.normalizeMapInfo(mapName);
}

export function computePersonalMapPickBanAdvice(options) {
  return personalMapAdviceEngine.computePersonalMapPickBanAdvice(options);
}

export function extractMapSideSplitFromOverview(overview, playerIdentity) {
  return personalMapAdviceEngine.extractMapSideSplitFromOverview(overview, playerIdentity);
}

export function sanitizeSideSplitsByMapInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  const entries = Object.entries(raw).slice(0, 16);
  for (const [k, v] of entries) {
    if (!v || typeof v !== 'object') continue;
    const cleanKey = clean(k, 40);
    if (!cleanKey) continue;
    const demosCount = Math.max(0, Math.min(500, Math.round(Number(v.demosCount) || 0)));
    if (demosCount <= 0) continue;
    const capInt = (x, max = 50000) => Math.max(0, Math.min(max, Math.round(Number(x) || 0)));
    const optCapInt = (x, max = 50000) => (
      x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x))
        ? Math.max(0, Math.min(max, Math.round(Number(x))))
        : null
    );
    out[cleanKey] = {
      demosCount,
      ctRounds: capInt(v.ctRounds),
      ctWins: optCapInt(v.ctWins),
      ctKills: capInt(v.ctKills),
      ctDeaths: capInt(v.ctDeaths),
      ctDmg: capInt(v.ctDmg, 2000000),
      tRounds: capInt(v.tRounds),
      tWins: optCapInt(v.tWins),
      tKills: capInt(v.tKills),
      tDeaths: capInt(v.tDeaths),
      tDmg: capInt(v.tDmg, 2000000),
    };
  }
  return Object.keys(out).length ? out : null;
}

export function roundTrendValue(val, decimals = 2) {
  if (val == null || !Number.isFinite(Number(val))) return null;
  const f = 10 ** decimals;
  return Math.round(Number(val) * f) / f;
}

export function classifySampleConfidence(games, { high = 6, medium = 3, min = 1 } = {}) {
  const g = num(games);
  if (g >= high) return 'high';
  if (g >= medium) return 'medium';
  if (g >= min) return 'low';
  return 'none';
}

export function smoothedWinRatePct(wins, decided, priorWeight = 2) {
  const d = num(decided);
  if (d <= 0) return null;
  const w = Math.min(d, Math.max(0, Number(wins) || 0));
  return roundTrendValue(((w + 0.5 * priorWeight) / (d + priorWeight)) * 100, 1);
}

export const LOBBY_ROLE_LABELS_FA = {
  entry: 'انتری / Entry Fragger',
  lurker: 'لورکر / Closer',
  support: 'ساپورت / Support',
  anchor: 'انکر / Anchor',
  flex: 'فلکس / All-Rounder',
  insufficient_data: 'داده ناکافی',
};

export const LOBBY_ROLE_LABELS_EN = {
  entry: 'Entry Fragger',
  lurker: 'Lurker / Closer',
  support: 'Support',
  anchor: 'Anchor',
  flex: 'Flex / All-Rounder',
  insufficient_data: 'Insufficient Data',
};

export function classifyPlayerRoleFromStats(stats, lobbyAvg, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const roleLabels = isEn ? LOBBY_ROLE_LABELS_EN : LOBBY_ROLE_LABELS_FA;
  const games = num(stats?.games);
  if (games < 2 || !lobbyAvg || num(lobbyAvg.games) < 1) {
    const insReason = isEn
      ? (games === 0 ? 'No group matches recorded to determine role.' : `At least 2 matches are required for confident role classification (currently ${games}).`)
      : (games === 0 ? 'هیچ مسابقهٔ گروهی برای تعیین نقش ثبت نشده است.' : `برای تعیین نقش مطمئن حداقل ۲ بازی لازم است (فعلاً ${games} بازی).`);
    return {
      role: 'insufficient_data',
      role_label: roleLabels.insufficient_data,
      role_fa: roleLabels.insufficient_data,
      secondary_role: null,
      secondary_role_label: null,
      secondary_role_fa: null,
      confidence: 'none',
      reason: insReason,
      reason_fa: insReason,
    };
  }

  const adrRatio = lobbyAvg.adrAvg > 0 && stats.adrAvg != null ? stats.adrAvg / lobbyAvg.adrAvg : 1;
  const kdRatio = lobbyAvg.kd > 0 && stats.kd != null ? stats.kd / lobbyAvg.kd : 1;
  const kpgRatio = lobbyAvg.killsPerGame > 0 ? stats.killsPerGame / lobbyAvg.killsPerGame : 1;
  const survRatio = lobbyAvg.deathsPerGame > 0 ? lobbyAvg.deathsPerGame / Math.max(1, stats.deathsPerGame) : 1;
  const hasAst = lobbyAvg.assistsPerGame > 0;
  const hasEf = lobbyAvg.efPerGame > 0;
  const hasUd = lobbyAvg.udPerGame > 0;
  const astRatio = hasAst ? stats.assistsPerGame / lobbyAvg.assistsPerGame : 1;
  const efRatio = hasEf ? stats.efPerGame / lobbyAvg.efPerGame : 1;
  const udRatio = hasUd ? stats.udPerGame / lobbyAvg.udPerGame : 1;
  const mvpRatio = lobbyAvg.mvpPerGame > 0 ? stats.mvpPerGame / lobbyAvg.mvpPerGame : 1;

  const supportParts = [];
  if (hasAst) supportParts.push(astRatio - 1);
  if (hasEf) supportParts.push(efRatio - 1);
  if (hasUd) supportParts.push(udRatio - 1);
  const supportScore = supportParts.length
    ? supportParts.reduce((a, b) => a + b, 0) / supportParts.length
    : -0.5;

  const scores = {
    entry: 0.40 * (adrRatio - 1) + 0.30 * (kpgRatio - 1) + 0.20 * (kdRatio - 1) - 0.15 * (survRatio - 1),
    lurker: 0.35 * (kdRatio - 1) + 0.30 * (survRatio - 1) + 0.25 * (mvpRatio - 1) + 0.10 * (adrRatio - 1),
    support: supportScore,
    anchor: 0.45 * (survRatio - 1) + 0.30 * (hasUd ? udRatio - 1 : 0) + 0.15 * (kdRatio - 1) - 0.10 * Math.max(0, kpgRatio - 1.1),
  };

  const spreadRatios = [adrRatio, kdRatio, kpgRatio, survRatio];
  if (hasAst) spreadRatios.push(astRatio);
  if (hasEf) spreadRatios.push(efRatio);
  if (hasUd) spreadRatios.push(udRatio);
  const spread = Math.max(...spreadRatios) - Math.min(...spreadRatios);
  scores.flex = spread < 0.28 ? 0.14 : Math.max(-0.2, 0.08 - (spread - 0.28) * 0.25);

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const primary = ranked[0][0];
  const secondary = ranked[1] && ranked[1][1] > 0.04 ? ranked[1][0] : null;
  const confidence = classifySampleConfidence(games, { high: 8, medium: 4, min: 2 });

  let reasonText = '';
  if (isEn) {
    if (primary === 'entry') {
      reasonText = `Higher aggressive output than lobby average (ADR ${stats.adrAvg ?? '—'} vs ${lobbyAvg.adrAvg}, ${stats.killsPerGame} kills/match).`;
    } else if (primary === 'lurker') {
      reasonText = `Strong survival and round-closing impact (K/D ${stats.kd ?? '—'}, ${stats.deathsPerGame} deaths/match, ${stats.mvpPerGame} MVPs/match).`;
    } else if (primary === 'support') {
      reasonText = `High utility and assist contribution (AST ${stats.assistsPerGame}${hasEf ? `, EF ${stats.efPerGame}` : ''}${hasUd ? `, UD ${stats.udPerGame}` : ''}).`;
    } else if (primary === 'anchor') {
      reasonText = `Consistent survival below lobby deaths average (${stats.deathsPerGame} vs ${lobbyAvg.deathsPerGame} deaths/match${hasUd ? `, UD ${stats.udPerGame}` : ''}).`;
    } else {
      reasonText = 'Combat, survival, and utility metrics are well-balanced near lobby average.';
    }
  } else {
    if (primary === 'entry') {
      reasonText = `فشار تهاجمی بالاتر از میانگین کلاب (ADR ${stats.adrAvg ?? '—'} در برابر ${lobbyAvg.adrAvg}، کیل/بازی ${stats.killsPerGame}).`;
    } else if (primary === 'lurker') {
      reasonText = `بقا و بستن راند مؤثر (K/D ${stats.kd ?? '—'}، مرگ/بازی ${stats.deathsPerGame}، MVP/بازی ${stats.mvpPerGame}).`;
    } else if (primary === 'support') {
      reasonText = `مشارکت بالا در یوتیلیتی و اسیست (AST ${stats.assistsPerGame}${hasEf ? `، EF ${stats.efPerGame}` : ''}${hasUd ? `، UD ${stats.udPerGame}` : ''}).`;
    } else if (primary === 'anchor') {
      reasonText = `ثبات و مرگ پایین‌تر از میانگین کلاب (مرگ/بازی ${stats.deathsPerGame} در برابر ${lobbyAvg.deathsPerGame}${hasUd ? `، UD ${stats.udPerGame}` : ''}).`;
    } else {
      reasonText = 'شاخص‌های درگیری، بقا و یوتیلیتی متعادل و نزدیک به میانگین کلاب است.';
    }
  }

  return {
    role: primary,
    role_label: roleLabels[primary] || primary,
    role_fa: roleLabels[primary] || primary,
    secondary_role: secondary,
    secondary_role_label: secondary ? (roleLabels[secondary] || secondary) : null,
    secondary_role_fa: secondary ? (roleLabels[secondary] || secondary) : null,
    confidence,
    reason: reasonText,
    reason_fa: reasonText,
  };
}

export function computeLobbyTacticalAnalysis(data = {}, options = {}) {
  const locale = normalizeServerLocale(options.locale) || 'fa';
  const isEn = locale === 'en';
  const roleLabels = isEn ? LOBBY_ROLE_LABELS_EN : LOBBY_ROLE_LABELS_FA;
  const teams = Array.isArray(data.teams) ? data.teams : [];
  const players = Array.isArray(data.players) ? data.players : [];
  const mapsList = Array.isArray(data.maps) ? data.maps : [];
  const matches = Array.isArray(options.matches)
    ? options.matches
    : (Array.isArray(data.matches) ? data.matches : []);
  const lobbyState = options.lobbyState || data.lobbyState || {};

  const playerById = new Map(players.map((p) => [String(p.id), p]));
  const resolvePlayerName = (pid) => clean(playerById.get(String(pid))?.name || pid, 60);

  const localizeClubTeam = (tObj, fallbackId) => {
    const hay = `${tObj?.id || fallbackId || ''} ${tObj?.name || ''} ${tObj?.tag || ''}`.toLowerCase();
    if (hay.includes('bahare') || hay.includes('بهاره')) return isEn ? 'Bahare' : 'بهاره';
    if (hay.includes('fartang') || hay.includes('فرتنگ')) return isEn ? 'Fartang' : 'فرتنگ';
    return clean(tObj?.name, 60) || clean(tObj?.tag, 40) || '';
  };

  const teamAObj = teams.find((t) => String(t.id) === 'team-fartang')
    || teams.find((t) => /fartang|فرتنگ/i.test(`${t.name || ''} ${t.tag || ''}`))
    || teams[0]
    || { id: 'team-fartang', name: isEn ? 'Fartang' : 'فرتنگ', tag: 'Fartang' };
  const teamBObj = teams.find((t) => String(t.id) === 'team-bahare' && String(t.id) !== String(teamAObj.id))
    || teams.find((t) => String(t.id) !== String(teamAObj.id) && /bahare|بهاره/i.test(`${t.name || ''} ${t.tag || ''}`))
    || teams.find((t) => String(t.id) !== String(teamAObj.id))
    || { id: 'team-bahare', name: isEn ? 'Bahare' : 'بهاره', tag: 'Bahare' };

  const teamAId = String(teamAObj.id);
  const teamBId = String(teamBObj.id);
  const teamAName = localizeClubTeam(teamAObj, teamAId) || (isEn ? 'Fartang' : 'فرتنگ');
  const teamBName = localizeClubTeam(teamBObj, teamBId) || (isEn ? 'Bahare' : 'بهاره');

  const assignedA = Array.isArray(lobbyState?.teamAssignment?.teamA)
    ? lobbyState.teamAssignment.teamA.map(String).filter((id) => playerById.has(id))
    : [];
  const assignedB = Array.isArray(lobbyState?.teamAssignment?.teamB)
    ? lobbyState.teamAssignment.teamB.map(String).filter((id) => playerById.has(id))
    : [];

  let rosterSource = 'lobby_assignment';
  let rosterA = [...new Set(assignedA)];
  let rosterB = [...new Set(assignedB)].filter((id) => !rosterA.includes(id));

  if (!rosterA.length && !rosterB.length) {
    rosterSource = 'default_teams';
    rosterA = players.filter((p) => String(p.teamId || '') === teamAId).map((p) => String(p.id));
    rosterB = players.filter((p) => String(p.teamId || '') === teamBId).map((p) => String(p.id));
  }

  const rosterASet = new Set(rosterA);
  const rosterBSet = new Set(rosterB);

  if (!matches.length || (!rosterA.length && !rosterB.length)) {
    const insLobbyReason = isEn
      ? (!matches.length
          ? 'At least one recorded 5v5 group match is required for lobby analysis.'
          : 'Player rosters for both teams are not defined.')
      : (!matches.length
          ? 'برای تحلیل کلاب ۵v۵ حداقل یک مسابقهٔ گروهی ثبت‌شده لازم است.'
          : 'ترکیب بازیکنان حاضر در دو تیم مشخص نیست.');
    return {
      status: 'insufficient_data',
      locale,
      roster_source: rosterSource,
      matches_analyzed: matches.length,
      teams: {
        team_a: { id: teamAId, name: teamAName, roster_count: rosterA.length, roster: rosterA.map(resolvePlayerName) },
        team_b: { id: teamBId, name: teamBName, roster_count: rosterB.length, roster: rosterB.map(resolvePlayerName) },
      },
      reason: insLobbyReason,
      reason_fa: insLobbyReason,
      pick_ban_recommendations: null,
      roles_by_team: { team_a: [], team_b: [] },
      team_role_coverage: null,
      team_h2h: null,
      synergy: { team_a: { strongest_duos: [], weakest_duos: [] }, team_b: { strongest_duos: [], weakest_duos: [] } },
      head_to_head_duels: { total_pairs_observed: 0, note: '', note_fa: '', top_matchups: [] },
    };
  }

  const bo3NormSet = new Set(BO3_MAP_NAMES.map((n) => normalizeDemoMapName(n).toLowerCase()));
  const mapCatalog = new Map();
  mapsList.filter((m) => m && m.active !== false).forEach((m) => {
    const label = normalizeDemoMapName(m.name || m.id || 'Unknown');
    const key = label.toLowerCase();
    if (!mapCatalog.has(key)) {
      mapCatalog.set(key, {
        map_id: String(m.id || ''),
        map_name: label,
        in_bo3_pool: bo3NormSet.has(key),
      });
    }
  });
  matches.forEach((m) => {
    const label = normalizeDemoMapName(m?.mapName || m?.mapId || '');
    if (!label) return;
    const key = label.toLowerCase();
    if (!mapCatalog.has(key)) {
      mapCatalog.set(key, {
        map_id: String(m?.mapId || ''),
        map_name: label,
        in_bo3_pool: bo3NormSet.has(key),
      });
    }
  });

  const lobbyTot = {
    games: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    adrSum: 0,
    adrCount: 0,
    hsSum: 0,
    hsCount: 0,
    ef: 0,
    ud: 0,
    mvp: 0,
    scoreSum: 0,
  };
  const playerAggMap = new Map();
  const getPlayerAgg = (pid) => {
    if (!playerAggMap.has(pid)) {
      playerAggMap.set(pid, {
        id: pid,
        name: resolvePlayerName(pid),
        games: 0,
        wins: 0,
        decided: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        adrSum: 0,
        adrCount: 0,
        hsSum: 0,
        hsCount: 0,
        ef: 0,
        ud: 0,
        mvp: 0,
        scoreSum: 0,
        byMap: new Map(),
      });
    }
    return playerAggMap.get(pid);
  };

  const mapStatsAcc = new Map();
  const getMapAcc = (mapKey) => {
    if (!mapStatsAcc.has(mapKey)) {
      const mkSide = () => ({
        unique_matches: 0,
        unique_decided_matches: 0,
        match_win_fraction_sum: 0,
        player_games: 0,
        player_decided: 0,
        player_wins: 0,
        kills: 0,
        deaths: 0,
        adrSum: 0,
        adrCount: 0,
        ratingSum: 0,
      });
      mapStatsAcc.set(mapKey, {
        team_a: mkSide(),
        team_b: mkSide(),
        h2h: { matches: 0, team_a_wins: 0, team_b_wins: 0, ties: 0 },
      });
    }
    return mapStatsAcc.get(mapKey);
  };

  const teamH2h = {
    matches_played: 0,
    team_a_wins: 0,
    team_b_wins: 0,
    ties: 0,
    scoreASum: 0,
    scoreBSum: 0,
    recent: [],
  };

  const synergyAcc = {
    team_a: new Map(),
    team_b: new Map(),
  };
  const h2hDuelAcc = new Map();

  const sortedMatches = matches
    .map((m, idx) => ({ m, idx, ts: m?.date ? new Date(m.date).getTime() : NaN }))
    .sort((a, b) => {
      const aV = Number.isFinite(a.ts);
      const bV = Number.isFinite(b.ts);
      if (aV && bV && a.ts !== b.ts) return a.ts - b.ts;
      return a.idx - b.idx;
    })
    .map((x) => x.m);

  const pairKey = (id1, id2) => (id1 < id2 ? `${id1}::${id2}` : `${id2}::${id1}`);

  sortedMatches.forEach((m) => {
    if (!m) return;
    const stats = (Array.isArray(m.stats) ? m.stats : []).filter((s) => s && s.playerId);
    const mapLabel = normalizeDemoMapName(m.mapName || m.mapId || 'Unknown');
    const mapKey = mapLabel.toLowerCase();
    const mapAcc = getMapAcc(mapKey);
    const winnerId = m.winnerId ? String(m.winnerId) : '';
    const t1Id = String(m.team1Id || '');
    const t2Id = String(m.team2Id || '');

    const isDirectH2h = (t1Id === teamAId && t2Id === teamBId) || (t1Id === teamBId && t2Id === teamAId);
    if (isDirectH2h) {
      const sA = t1Id === teamAId ? num(m.score1) : num(m.score2);
      const sB = t1Id === teamAId ? num(m.score2) : num(m.score1);
      teamH2h.matches_played += 1;
      teamH2h.scoreASum += sA;
      teamH2h.scoreBSum += sB;
      mapAcc.h2h.matches += 1;
      let resChar = 'T';
      if (winnerId === teamAId) {
        teamH2h.team_a_wins += 1;
        mapAcc.h2h.team_a_wins += 1;
        resChar = 'A';
      } else if (winnerId === teamBId) {
        teamH2h.team_b_wins += 1;
        mapAcc.h2h.team_b_wins += 1;
        resChar = 'B';
      } else {
        teamH2h.ties += 1;
        mapAcc.h2h.ties += 1;
      }
      teamH2h.recent.push({
        date: String(m.date || '').slice(0, 10),
        map: mapLabel,
        score_a: sA,
        score_b: sB,
        winner: resChar === 'A' ? 'team_a' : resChar === 'B' ? 'team_b' : 'tie',
      });
    }

    const sideMatchBuf = {
      team_a: { count: 0, decided: 0, wins: 0 },
      team_b: { count: 0, decided: 0, wins: 0 },
    };

    const presentAInMatch = [];
    const presentBInMatch = [];

    stats.forEach((s) => {
      const pid = String(s.playerId);
      const tid = String(s.teamId || '');
      const k = num(s.kills);
      const d = num(s.deaths);
      const a = num(s.assists);
      const hasAdr = s.adr != null && Number.isFinite(Number(s.adr)) && Number(s.adr) > 0;
      const adrVal = hasAdr ? Number(s.adr) : 0;
      const hasHs = s.hs != null && Number.isFinite(Number(s.hs)) && Number(s.hs) >= 0;
      const hsVal = hasHs ? Math.min(100, Number(s.hs)) : 0;
      const ef = num(s.ef);
      const ud = num(s.ud);
      const mvp = mvpVal(s.mvp);
      const rating = scoreForMatchServer(s);
      const won = winnerId && tid ? winnerId === tid : null;

      lobbyTot.games += 1;
      lobbyTot.kills += k;
      lobbyTot.deaths += d;
      lobbyTot.assists += a;
      if (hasAdr) {
        lobbyTot.adrSum += adrVal;
        lobbyTot.adrCount += 1;
      }
      if (hasHs) {
        lobbyTot.hsSum += hsVal;
        lobbyTot.hsCount += 1;
      }
      lobbyTot.ef += ef;
      lobbyTot.ud += ud;
      lobbyTot.mvp += mvp;
      lobbyTot.scoreSum += rating;

      const pa = getPlayerAgg(pid);
      pa.games += 1;
      if (won !== null) {
        pa.decided += 1;
        if (won) pa.wins += 1;
      }
      pa.kills += k;
      pa.deaths += d;
      pa.assists += a;
      if (hasAdr) {
        pa.adrSum += adrVal;
        pa.adrCount += 1;
      }
      if (hasHs) {
        pa.hsSum += hsVal;
        pa.hsCount += 1;
      }
      pa.ef += ef;
      pa.ud += ud;
      pa.mvp += mvp;
      pa.scoreSum += rating;

      const pm = pa.byMap.get(mapLabel) || { map: mapLabel, games: 0, wins: 0, decided: 0, k: 0, d: 0, ratingSum: 0 };
      pm.games += 1;
      if (won !== null) {
        pm.decided += 1;
        if (won) pm.wins += 1;
      }
      pm.k += k;
      pm.d += d;
      pm.ratingSum += rating;
      pa.byMap.set(mapLabel, pm);

      const row = { pid, tid, k, d, a, adrVal, hasAdr, rating, won };

      if (rosterASet.has(pid)) {
        presentAInMatch.push(row);
        const sa = mapAcc.team_a;
        sa.player_games += 1;
        sa.kills += k;
        sa.deaths += d;
        sa.ratingSum += rating;
        if (hasAdr) {
          sa.adrSum += adrVal;
          sa.adrCount += 1;
        }
        sideMatchBuf.team_a.count += 1;
        if (won !== null) {
          sa.player_decided += 1;
          if (won) sa.player_wins += 1;
          sideMatchBuf.team_a.decided += 1;
          if (won) sideMatchBuf.team_a.wins += 1;
        }
      }
      if (rosterBSet.has(pid)) {
        presentBInMatch.push(row);
        const sb = mapAcc.team_b;
        sb.player_games += 1;
        sb.kills += k;
        sb.deaths += d;
        sb.ratingSum += rating;
        if (hasAdr) {
          sb.adrSum += adrVal;
          sb.adrCount += 1;
        }
        sideMatchBuf.team_b.count += 1;
        if (won !== null) {
          sb.player_decided += 1;
          if (won) sb.player_wins += 1;
          sideMatchBuf.team_b.decided += 1;
          if (won) sideMatchBuf.team_b.wins += 1;
        }
      }
    });

    ['team_a', 'team_b'].forEach((sk) => {
      if (sideMatchBuf[sk].count > 0) {
        mapAcc[sk].unique_matches += 1;
        if (sideMatchBuf[sk].decided > 0) {
          mapAcc[sk].unique_decided_matches += 1;
          mapAcc[sk].match_win_fraction_sum += sideMatchBuf[sk].wins / sideMatchBuf[sk].decided;
        }
      }
    });

    const addSynergyForSide = (sideKey, list) => {
      const store = synergyAcc[sideKey];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const p1 = list[i];
          const p2 = list[j];
          if (!p1.tid || p1.tid !== p2.tid) continue;
          const k = pairKey(p1.pid, p2.pid);
          const idLow = p1.pid < p2.pid ? p1.pid : p2.pid;
          const idHigh = p1.pid < p2.pid ? p2.pid : p1.pid;
          const cur = store.get(k) || {
            p1: idLow,
            p2: idHigh,
            games: 0,
            decided: 0,
            wins: 0,
            kills: 0,
            deaths: 0,
            adrSum: 0,
            adrCount: 0,
            ratingSum: 0,
          };
          cur.games += 1;
          if (p1.won !== null) {
            cur.decided += 1;
            if (p1.won) cur.wins += 1;
          }
          cur.kills += p1.k + p2.k;
          cur.deaths += p1.d + p2.d;
          if (p1.hasAdr) { cur.adrSum += p1.adrVal; cur.adrCount += 1; }
          if (p2.hasAdr) { cur.adrSum += p2.adrVal; cur.adrCount += 1; }
          cur.ratingSum += (p1.rating + p2.rating) / 2;
          store.set(k, cur);
        }
      }
    };
    addSynergyForSide('team_a', presentAInMatch);
    addSynergyForSide('team_b', presentBInMatch);

    for (const pA of presentAInMatch) {
      for (const pB of presentBInMatch) {
        if (!pA.tid || !pB.tid || pA.tid === pB.tid) continue;
        const dk = `${pA.pid}::vs::${pB.pid}`;
        const cur = h2hDuelAcc.get(dk) || {
          pA: pA.pid,
          pB: pB.pid,
          matches: 0,
          winsA: 0,
          winsB: 0,
          ties: 0,
          kA: 0, dA: 0, adrASum: 0, adrACount: 0, ratingASum: 0,
          kB: 0, dB: 0, adrBSum: 0, adrBCount: 0, ratingBSum: 0,
          edgeA: 0, edgeB: 0,
        };
        cur.matches += 1;
        if (pA.won === true) cur.winsA += 1;
        else if (pB.won === true) cur.winsB += 1;
        else cur.ties += 1;
        cur.kA += pA.k; cur.dA += pA.d; cur.ratingASum += pA.rating;
        if (pA.hasAdr) { cur.adrASum += pA.adrVal; cur.adrACount += 1; }
        cur.kB += pB.k; cur.dB += pB.d; cur.ratingBSum += pB.rating;
        if (pB.hasAdr) { cur.adrBSum += pB.adrVal; cur.adrBCount += 1; }
        if (pA.rating > pB.rating + 0.15) cur.edgeA += 1;
        else if (pB.rating > pA.rating + 0.15) cur.edgeB += 1;
        h2hDuelAcc.set(dk, cur);
      }
    }
  });

  const lobbyAvg = {
    games: lobbyTot.games,
    killsPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.kills / lobbyTot.games, 1) : 0,
    deathsPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.deaths / lobbyTot.games, 1) : 0,
    kd: lobbyTot.deaths > 0 ? roundTrendValue(lobbyTot.kills / lobbyTot.deaths, 2) : null,
    adrAvg: lobbyTot.adrCount > 0 ? roundTrendValue(lobbyTot.adrSum / lobbyTot.adrCount, 1) : 0,
    hsPct: lobbyTot.hsCount > 0 ? roundTrendValue(lobbyTot.hsSum / lobbyTot.hsCount, 1) : 0,
    assistsPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.assists / lobbyTot.games, 1) : 0,
    efPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.ef / lobbyTot.games, 1) : 0,
    udPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.ud / lobbyTot.games, 1) : 0,
    mvpPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.mvp / lobbyTot.games, 2) : 0,
    avgScore: lobbyTot.games ? roundTrendValue(lobbyTot.scoreSum / lobbyTot.games, 1) : 0,
  };

  const formatMapSide = (s) => {
    const rawWinRate = s.unique_decided_matches > 0
      ? roundTrendValue((s.match_win_fraction_sum / s.unique_decided_matches) * 100, 1)
      : null;
    const smoothedWr = s.unique_decided_matches > 0
      ? smoothedWinRatePct(s.match_win_fraction_sum, s.unique_decided_matches, 2)
      : null;
    return {
      unique_matches: s.unique_matches,
      player_games: s.player_games,
      win_rate_pct: rawWinRate,
      smoothed_win_rate_pct: smoothedWr,
      kd: s.deaths > 0 ? roundTrendValue(s.kills / s.deaths, 2) : null,
      adr_avg: s.adrCount > 0 ? roundTrendValue(s.adrSum / s.adrCount, 1) : null,
      avg_rating: s.player_games > 0 ? roundTrendValue(s.ratingSum / s.player_games, 1) : null,
      confidence: classifySampleConfidence(s.unique_matches, { high: 6, medium: 3, min: 1 }),
    };
  };

  const perMapBreakdown = Array.from(mapCatalog.entries()).map(([mapKey, meta]) => {
    const acc = mapStatsAcc.get(mapKey);
    const teamA = acc ? formatMapSide(acc.team_a) : {
      unique_matches: 0, player_games: 0, win_rate_pct: null, smoothed_win_rate_pct: null,
      kd: null, adr_avg: null, avg_rating: null, confidence: 'none',
    };
    const teamB = acc ? formatMapSide(acc.team_b) : {
      unique_matches: 0, player_games: 0, win_rate_pct: null, smoothed_win_rate_pct: null,
      kd: null, adr_avg: null, avg_rating: null, confidence: 'none',
    };
    const h2hOnMap = acc ? { ...acc.h2h } : { matches: 0, team_a_wins: 0, team_b_wins: 0, ties: 0 };
    const totalSamples = teamA.unique_matches + teamB.unique_matches;
    const minSideSamples = Math.min(teamA.unique_matches, teamB.unique_matches);
    const comparisonConfidence = totalSamples === 0
      ? 'none'
      : minSideSamples === 0
        ? 'low'
        : classifySampleConfidence(minSideSamples, { high: 5, medium: 3, min: 1 });

    let edgeAPct = null;
    let favoredTeam = null;
    if (teamA.smoothed_win_rate_pct !== null || teamB.smoothed_win_rate_pct !== null) {
      const sA = teamA.smoothed_win_rate_pct !== null ? teamA.smoothed_win_rate_pct : 50;
      const sB = teamB.smoothed_win_rate_pct !== null ? teamB.smoothed_win_rate_pct : 50;
      edgeAPct = roundTrendValue(sA - sB, 1);
      favoredTeam = Math.abs(edgeAPct) < 4 ? 'even' : (edgeAPct > 0 ? 'team_a' : 'team_b');
    }

    return {
      map_id: meta.map_id,
      map_name: meta.map_name,
      in_bo3_pool: meta.in_bo3_pool,
      team_a: teamA,
      team_b: teamB,
      h2h_on_map: h2hOnMap,
      edge_a_minus_b_pct: edgeAPct,
      favored_team: favoredTeam,
      comparison_confidence: comparisonConfidence,
    };
  }).sort((a, b) => (b.team_a.unique_matches + b.team_b.unique_matches) - (a.team_a.unique_matches + a.team_b.unique_matches));

  const buildSidePickBan = (sideKey, oppKey, sideName) => {
    const played = perMapBreakdown.filter((m) => m[sideKey].unique_matches > 0);
    const unplayed = perMapBreakdown.filter((m) => m[sideKey].unique_matches === 0).map((m) => m.map_name);

    const scoreForPick = (m) => {
      const sWr = m[sideKey].smoothed_win_rate_pct ?? 50;
      const edge = m.edge_a_minus_b_pct !== null
        ? (sideKey === 'team_a' ? m.edge_a_minus_b_pct : -m.edge_a_minus_b_pct)
        : 0;
      const ratingBonus = m[sideKey].avg_rating !== null && lobbyAvg.avgScore > 0
        ? (m[sideKey].avg_rating - lobbyAvg.avgScore) * 3
        : 0;
      return sWr + edge * 0.45 + ratingBonus;
    };

    const formatConfidenceLabel = (conf) => {
      if (isEn) return conf === 'high' ? 'high' : conf === 'medium' ? 'medium' : 'low';
      return conf === 'high' ? 'بالا' : conf === 'medium' ? 'متوسط' : 'پایین';
    };

    const pickRanked = [...played].sort((a, b) => scoreForPick(b) - scoreForPick(a) || b[sideKey].unique_matches - a[sideKey].unique_matches);
    const picks = pickRanked.slice(0, 3).map((m) => {
      const own = m[sideKey];
      const opp = m[oppKey];
      const pickReason = isEn
        ? `In ${own.unique_matches} ${sideName} match(es) on ${m.map_name} (${own.win_rate_pct ?? '—'}% win rate, confidence: ${formatConfidenceLabel(own.confidence)})${opp.unique_matches === 0 ? ' — opponent has no recorded history on this map.' : ''}`
        : `در ${own.unique_matches} بازی ${sideName} روی ${m.map_name} (نرخ برد ${own.win_rate_pct ?? '—'}%، اطمینان: ${formatConfidenceLabel(own.confidence)})${opp.unique_matches === 0 ? ' — حریف روی این مپ سابقه‌ای ندارد.' : ''}`;
      return {
        map_name: m.map_name,
        in_bo3_pool: m.in_bo3_pool,
        games: own.unique_matches,
        opponent_games: opp.unique_matches,
        win_rate_pct: own.win_rate_pct,
        smoothed_win_rate_pct: own.smoothed_win_rate_pct,
        avg_rating: own.avg_rating,
        confidence: own.confidence,
        reason: pickReason,
        reason_fa: pickReason,
      };
    });

    const pickNames = new Set(played.length >= 4 ? picks.slice(0, 2).map((p) => p.map_name) : []);
    const banPool = played.filter((m) => !pickNames.has(m.map_name));
    const banRanked = [...banPool].sort((a, b) => scoreForPick(a) - scoreForPick(b) || b[sideKey].unique_matches - a[sideKey].unique_matches);
    const bans = banRanked.slice(0, 3).map((m) => {
      const own = m[sideKey];
      const opp = m[oppKey];
      const banReason = isEn
        ? `Weakest recorded stats for ${sideName} across ${own.unique_matches} match(es) (${own.win_rate_pct ?? '—'}% win rate, confidence: ${formatConfidenceLabel(own.confidence)})${opp.win_rate_pct !== null && opp.unique_matches >= 2 ? ` — opponent holds a ${opp.win_rate_pct}% win rate across ${opp.unique_matches} matches.` : ''}`
        : `ضعیف‌ترین آمار ثبت‌شده برای ${sideName} در ${own.unique_matches} بازی (نرخ برد ${own.win_rate_pct ?? '—'}%، اطمینان: ${formatConfidenceLabel(own.confidence)})${opp.win_rate_pct !== null && opp.unique_matches >= 2 ? ` — حریف ${opp.win_rate_pct}% برد در ${opp.unique_matches} بازی دارد.` : ''}`;
      return {
        map_name: m.map_name,
        in_bo3_pool: m.in_bo3_pool,
        games: own.unique_matches,
        opponent_games: opp.unique_matches,
        win_rate_pct: own.win_rate_pct,
        smoothed_win_rate_pct: own.smoothed_win_rate_pct,
        avg_rating: own.avg_rating,
        confidence: own.confidence,
        reason: banReason,
        reason_fa: banReason,
      };
    });

    return { suggested_picks: picks, suggested_bans: bans, unplayed_maps: unplayed };
  };

  const buildPlayerRoleRow = (pid) => {
    const agg = playerAggMap.get(pid);
    if (!agg || agg.games === 0) {
      const noGamesReason = isEn
        ? 'No group matches recorded for this player.'
        : 'هیچ بازی گروهی برای این بازیکن ثبت نشده است.';
      return {
        player_id: pid,
        name: resolvePlayerName(pid),
        games: 0,
        role: 'insufficient_data',
        role_label: roleLabels.insufficient_data,
        role_fa: roleLabels.insufficient_data,
        secondary_role: null,
        secondary_role_label: null,
        secondary_role_fa: null,
        confidence: 'none',
        reason: noGamesReason,
        reason_fa: noGamesReason,
        basis_metrics: null,
        best_map: null,
        worst_map: null,
      };
    }

    const stats = {
      games: agg.games,
      kd: agg.deaths > 0 ? roundTrendValue(agg.kills / agg.deaths, 2) : null,
      adrAvg: agg.adrCount > 0 ? roundTrendValue(agg.adrSum / agg.adrCount, 1) : null,
      hsPct: agg.hsCount > 0 ? roundTrendValue(agg.hsSum / agg.hsCount, 1) : null,
      killsPerGame: roundTrendValue(agg.kills / agg.games, 1),
      deathsPerGame: roundTrendValue(agg.deaths / agg.games, 1),
      assistsPerGame: roundTrendValue(agg.assists / agg.games, 1),
      efPerGame: roundTrendValue(agg.ef / agg.games, 1),
      udPerGame: roundTrendValue(agg.ud / agg.games, 1),
      mvpPerGame: roundTrendValue(agg.mvp / agg.games, 2),
      avgRating: roundTrendValue(agg.scoreSum / agg.games, 1),
      winRatePct: agg.decided > 0 ? roundTrendValue((agg.wins / agg.decided) * 100, 1) : null,
    };

    const roleInfo = classifyPlayerRoleFromStats(stats, lobbyAvg, locale);
    const mapArr = Array.from(agg.byMap.values())
      .map((x) => ({
        map: x.map,
        games: x.games,
        win_rate_pct: x.decided > 0 ? roundTrendValue((x.wins / x.decided) * 100, 1) : null,
        avg_rating: x.games > 0 ? roundTrendValue(x.ratingSum / x.games, 1) : null,
      }))
      .sort((a, b) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0) || b.games - a.games);

    const bestMap = mapArr.length ? mapArr[0] : null;
    const worstMap = mapArr.length >= 2 ? mapArr[mapArr.length - 1] : null;

    return {
      player_id: pid,
      name: agg.name,
      games: agg.games,
      ...roleInfo,
      basis_metrics: stats,
      best_map: bestMap,
      worst_map: worstMap,
    };
  };

  const rolesA = rosterA.map(buildPlayerRoleRow);
  const rolesB = rosterB.map(buildPlayerRoleRow);

  const summarizeRoleCoverage = (roleRows) => {
    const counts = {};
    const validRows = roleRows.filter((r) => r.role && r.role !== 'insufficient_data');
    validRows.forEach((r) => {
      counts[r.role] = (counts[r.role] || 0) + 1;
    });
    const coreRoles = ['entry', 'support', 'anchor', 'lurker'];
    const missing = coreRoles.filter((rk) => !counts[rk]);
    const missingLabels = missing.map((rk) => roleLabels[rk] || rk);
    return {
      classified_players: validRows.length,
      role_counts: counts,
      missing_core_roles: missing,
      missing_core_roles_labels: missingLabels,
      missing_core_roles_fa: missingLabels,
    };
  };

  const formatSynergy = (sideKey) => {
    const entries = Array.from(synergyAcc[sideKey].values()).map((d) => {
      const p1Agg = playerAggMap.get(d.p1);
      const p2Agg = playerAggMap.get(d.p2);
      const wr = d.decided > 0 ? roundTrendValue((d.wins / d.decided) * 100, 1) : null;
      let synergyDeltaWinPct = null;
      if (d.decided >= 2 && wr !== null && p1Agg?.decided > 0 && p2Agg?.decided > 0) {
        const baselineWr = (((p1Agg.wins / p1Agg.decided) + (p2Agg.wins / p2Agg.decided)) / 2) * 100;
        synergyDeltaWinPct = roundTrendValue(wr - baselineWr, 1);
      }
      return {
        player_1: resolvePlayerName(d.p1),
        player_2: resolvePlayerName(d.p2),
        games_together: d.games,
        wins_together: d.wins,
        win_rate_pct: wr,
        combined_kd: d.deaths > 0 ? roundTrendValue(d.kills / d.deaths, 2) : null,
        combined_adr_avg: d.adrCount > 0 ? roundTrendValue(d.adrSum / d.adrCount, 1) : null,
        combined_rating_avg: d.games > 0 ? roundTrendValue(d.ratingSum / d.games, 1) : null,
        synergy_delta_win_pct: synergyDeltaWinPct,
        confidence: classifySampleConfidence(d.games, { high: 5, medium: 3, min: 1 }),
      };
    });

    const strongPool = [...entries].sort((a, b) => {
      const aOk = a.games_together >= 2 ? 1 : 0;
      const bOk = b.games_together >= 2 ? 1 : 0;
      if (aOk !== bOk) return bOk - aOk;
      if ((b.synergy_delta_win_pct ?? -999) !== (a.synergy_delta_win_pct ?? -999)) {
        return (b.synergy_delta_win_pct ?? -999) - (a.synergy_delta_win_pct ?? -999);
      }
      return (b.win_rate_pct ?? -1) - (a.win_rate_pct ?? -1) || b.games_together - a.games_together;
    });
    const strongest = strongPool.slice(0, 4);
    const strongKeys = new Set(strongest.slice(0, 2).map((x) => `${x.player_1}::${x.player_2}`));

    const weakPool = entries
      .filter((e) => e.games_together >= 2 && !strongKeys.has(`${e.player_1}::${e.player_2}`))
      .sort((a, b) => {
        if ((a.synergy_delta_win_pct ?? 999) !== (b.synergy_delta_win_pct ?? 999)) {
          return (a.synergy_delta_win_pct ?? 999) - (b.synergy_delta_win_pct ?? 999);
        }
        return (a.win_rate_pct ?? 101) - (b.win_rate_pct ?? 101) || b.games_together - a.games_together;
      });

    return {
      total_pairs_observed: entries.length,
      strongest_duos: strongest,
      weakest_duos: weakPool.slice(0, 3),
    };
  };

  const allMatchups = Array.from(h2hDuelAcc.values()).map((d) => {
    const rA = roundTrendValue(d.ratingASum / d.matches, 1);
    const rB = roundTrendValue(d.ratingBSum / d.matches, 1);
    const diff = roundTrendValue(rA - rB, 1);
    const edgeHolder = d.matches < 2
      ? null
      : (Math.abs(diff) < 0.3 ? 'even' : (diff > 0 ? 'team_a' : 'team_b'));
    return {
      player_a: resolvePlayerName(d.pA),
      player_b: resolvePlayerName(d.pB),
      matches_against: d.matches,
      player_a_team_wins: d.winsA,
      player_b_team_wins: d.winsB,
      ties: d.ties,
      player_a_avg_rating: rA,
      player_b_avg_rating: rB,
      rating_diff_a_minus_b: diff,
      player_a_kd_vs: d.dA > 0 ? roundTrendValue(d.kA / d.dA, 2) : null,
      player_b_kd_vs: d.dB > 0 ? roundTrendValue(d.kB / d.dB, 2) : null,
      player_a_adr_vs: d.adrACount > 0 ? roundTrendValue(d.adrASum / d.adrACount, 1) : null,
      player_b_adr_vs: d.adrBCount > 0 ? roundTrendValue(d.adrBSum / d.adrBCount, 1) : null,
      player_a_rating_edge_count: d.edgeA,
      player_b_rating_edge_count: d.edgeB,
      edge_holder: edgeHolder,
      confidence: classifySampleConfidence(d.matches, { high: 5, medium: 3, min: 1 }),
    };
  }).sort((a, b) => b.matches_against - a.matches_against || Math.abs(b.rating_diff_a_minus_b) - Math.abs(a.rating_diff_a_minus_b));

  const teamH2hDecided = teamH2h.team_a_wins + teamH2h.team_b_wins;

  const h2hNote = isEn
    ? 'These stats reflect individual match performance when two players faced each other on opposing teams (not direct 1v1 duels, which require demo files).'
    : 'این آمار عملکرد فردی دو بازیکن هنگام بازی در تیم‌های مقابل هم است (نه دوئل مستقیم ۱v۱ که نیازمند فایل دمو است).';
  return {
    status: matches.length >= 3 ? 'available' : 'limited',
    locale,
    roster_source: rosterSource,
    matches_analyzed: matches.length,
    lobby_baseline_averages: lobbyAvg,
    teams: {
      team_a: { id: teamAId, name: teamAName, roster_count: rosterA.length, roster: rosterA.map(resolvePlayerName) },
      team_b: { id: teamBId, name: teamBName, roster_count: rosterB.length, roster: rosterB.map(resolvePlayerName) },
    },
    pick_ban_recommendations: {
      team_a: buildSidePickBan('team_a', 'team_b', teamAName),
      team_b: buildSidePickBan('team_b', 'team_a', teamBName),
      per_map_breakdown: perMapBreakdown,
    },
    roles_by_team: {
      team_a: rolesA,
      team_b: rolesB,
    },
    team_role_coverage: {
      team_a: summarizeRoleCoverage(rolesA),
      team_b: summarizeRoleCoverage(rolesB),
    },
    team_h2h: {
      matches_played: teamH2h.matches_played,
      team_a_wins: teamH2h.team_a_wins,
      team_b_wins: teamH2h.team_b_wins,
      ties: teamH2h.ties,
      team_a_win_rate_pct: teamH2hDecided > 0 ? roundTrendValue((teamH2h.team_a_wins / teamH2hDecided) * 100, 1) : null,
      avg_score_a: teamH2h.matches_played > 0 ? roundTrendValue(teamH2h.scoreASum / teamH2h.matches_played, 1) : null,
      avg_score_b: teamH2h.matches_played > 0 ? roundTrendValue(teamH2h.scoreBSum / teamH2h.matches_played, 1) : null,
      confidence: classifySampleConfidence(teamH2h.matches_played, { high: 6, medium: 3, min: 1 }),
      recent_5: teamH2h.recent.slice(-5),
    },
    synergy: {
      team_a: formatSynergy('team_a'),
      team_b: formatSynergy('team_b'),
    },
    head_to_head_duels: {
      total_pairs_observed: allMatchups.length,
      note: h2hNote,
      note_fa: h2hNote,
      top_matchups: allMatchups.slice(0, 8),
    },
  };
}

export function buildLobbyDraftMapAdvice(data, { body = {}, locale = 'fa' } = {}) {
  const mode = body?.mode === 'bo3' ? 'bo3' : 'bo5';
  const rawAssign = body?.teamAssignment && typeof body.teamAssignment === 'object' ? body.teamAssignment : null;
  const teamAssignment = rawAssign && Array.isArray(rawAssign.teamA) && Array.isArray(rawAssign.teamB) && (rawAssign.teamA.length || rawAssign.teamB.length)
    ? {
        teamA: rawAssign.teamA.map((id) => clean(id, 80)).filter(Boolean).slice(0, 12),
        teamB: rawAssign.teamB.map((id) => clean(id, 80)).filter(Boolean).slice(0, 12),
      }
    : null;

  const analysis = computeLobbyTacticalAnalysis(data, {
    lobbyState: teamAssignment ? { teamAssignment } : (data?.lobbyState || {}),
    locale,
  });

  const filterForMode = (list) => (Array.isArray(list) ? list : [])
    .filter((item) => mode !== 'bo3' || item.in_bo3_pool !== false)
    .slice(0, 3);

  const pickSide = (side) => ({
    suggested_picks: filterForMode(side?.suggested_picks),
    suggested_bans: filterForMode(side?.suggested_bans),
    unplayed_maps: (Array.isArray(side?.unplayed_maps) ? side.unplayed_maps : []).slice(0, 5),
  });

  return {
    ok: true,
    locale,
    mode,
    status: analysis?.status || 'insufficient_data',
    rosterSource: analysis?.roster_source || 'default',
    matchesAnalyzed: num(analysis?.matches_analyzed),
    teams: analysis?.teams || null,
    recommendations: {
      team_a: pickSide(analysis?.pick_ban_recommendations?.team_a),
      team_b: pickSide(analysis?.pick_ban_recommendations?.team_b),
    },
  };
}
