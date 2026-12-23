/* MatchMind CS2 Personal Matches — Data, Filtering, Metrics & Local Recap Helpers
 * Pure data layer extracted from /public/js/pages/matches.js (zero DOM rendering dependencies).
 */
import { scoreForMatch } from '../../core/drive.js';
import { fmtDate, fmtDigits } from '../../core/ui.js';
import { formatMapLabel, normalizeMapSlug } from '../../core/maps-meta.js';

export const DETAIL_TABS = ['overview', 'sides', 'radar', 'economy', 'weapons', 'recap'];

export function normalizeModeKey(rawMode) {
  const m = String(rawMode || '').trim().toLowerCase();
  if (m === 'premier') return 'premier';
  if (m === 'faceit') return 'faceit';
  if (m === 'competitive' || m === 'comp') return 'competitive';
  return m || 'premier';
}

export function modeDisplayLabel(rawMode, locale) {
  const key = normalizeModeKey(rawMode);
  if (key === 'premier') return 'Premier';
  if (key === 'faceit') return 'FACEIT';
  if (key === 'competitive') return locale === 'fa' ? 'رقابتی' : 'Competitive';
  return rawMode || '—';
}

export function resultClass(result) {
  const r = String(result || '').toUpperCase();
  if (r === 'W') return 'w';
  if (r === 'L') return 'l';
  return 't';
}

export function resultText(result, locale) {
  const r = String(result || '').toUpperCase();
  if (r === 'W') return locale === 'fa' ? 'برد' : 'Win';
  if (r === 'L') return locale === 'fa' ? 'باخت' : 'Loss';
  return locale === 'fa' ? 'تساوی' : 'Draw';
}

export function hasDemoArchive(match) {
  const da = match?.demoArchive;
  return Boolean(da && (da.overviewFileId || da.deepFileId || da.reportFileId));
}

export function formatTurningPointReason(reason, locale = 'en') {
  const raw = String(reason || '').trim();
  const isFa = String(locale || '').toLowerCase() === 'fa';
  if (!raw) return isFa ? 'راند سرنوشت‌ساز بازی' : 'Turning point round';
  if (!isFa) return raw;

  const translateClause = (clauseRaw) => {
    const c = String(clauseRaw || '').trim();
    if (!c) return '';
    if (c === 'Turning point round' || c === 'راند چرخشی') return 'راند سرنوشت‌ساز بازی';
    if (c === 'Eco win vs full buy') return 'برد راند اکو مقابل فول‌بای حریف';
    if (c === 'Eco win vs half buy') return 'برد راند اکو مقابل نیمه‌بای حریف';
    if (c === 'Force-buy win vs full buy') return 'برد راند فورس‌بای مقابل فول‌بای حریف';
    if (c === 'Force-buy win vs half buy') return 'برد راند فورس‌بای مقابل نیمه‌بای حریف';
    if (c === '1v3+ clutch won') return 'برد کلاچ ۱ به ۳+';
    if (c === '1v2 clutch won') return 'برد کلاچ ۱ به ۲';
    if (c === '1v1 clutch won') return 'برد کلاچ ۱ به ۱';
    if (c === 'Overcame 4v5 disadvantage') return 'جبران برتری عددی حریف (برد ۴ به ۵)';
    if (c === 'Converted bonus round') return 'برد راند بونوس و تثبیت برتری';
    if (c === 'Overtime round') return 'راند حساس اضافه‌وقت (Overtime)';
    if (c === 'Match-point pressure') return 'فشار راند امتیاز پایانی (Match Point)';
    if (c === 'Late tied round') return 'راند حساس در امتیاز مساوی اواخر بازی';

    const streakMatch = c.match(/^Ended\s+(\d+)-round win streak$/i);
    if (streakMatch) return `قطع نوار برد ${fmtDigits(streakMatch[1])} راندهٔ حریف`;

    const mkMatch = c.match(/^(\d+)K impact round$/i);
    if (mkMatch) return `راند تأثیرگذار با ${fmtDigits(mkMatch[1])} کیل در یک راند`;

    const pistolMatch = c.match(/^Half\s+(\d+)\s+pistol round$/i);
    if (pistolMatch) {
      const halfNum = pistolMatch[1];
      return halfNum === '2' ? 'برد راند پیستول نیمهٔ دوم' : halfNum === '1' ? 'برد راند پیستول نیمهٔ اول' : `برد راند پیستول نیمهٔ ${fmtDigits(halfNum)}`;
    }
    return c;
  };

  return raw
    .split(/\s*;\s*/)
    .map(translateClause)
    .filter(Boolean)
    .join(' · ');
}

export function filterAndSortMatches(
  matches = [],
  { map = 'all', mode = 'all', query = '', sort = 'newest' } = {}
) {
  const list = Array.isArray(matches) ? matches.slice() : [];
  const normMap = String(map || 'all').toLowerCase();
  const normMode = String(mode || 'all').toLowerCase();
  const q = String(query || '').trim().toLowerCase();

  const filtered = list.filter((m) => {
    if (!m) return false;
    if (normMap !== 'all' && normalizeMapSlug(m.mapName) !== normMap) return false;
    if (normMode !== 'all' && normalizeModeKey(m.mode) !== normMode) return false;
    if (q) {
      const hay = [
        m.title,
        m.mapName,
        formatMapLabel(m.mapName),
        m.mode,
        m.result,
        m.note,
        m.notes,
        m.steamPlayerName,
        `${m.team1Score}:${m.team2Score}`,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === 'oldest') {
      return new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime();
    }
    if (sort === 'score') {
      return scoreForMatch(b.stats) - scoreForMatch(a.stats);
    }
    if (sort === 'adr') {
      return Number(b.stats?.adr || 0) - Number(a.stats?.adr || 0);
    }
    if (sort === 'kd') {
      const kdA = Number(a.stats?.kills || 0) / Math.max(1, Number(a.stats?.deaths || 0));
      const kdB = Number(b.stats?.kills || 0) / Math.max(1, Number(b.stats?.deaths || 0));
      return kdB - kdA;
    }
    return new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime();
  });

  return filtered;
}

export function findDemoFocusPlayer(overviewDoc, match = {}, player = null) {
  const players = Array.isArray(overviewDoc?.players) ? overviewDoc.players : [];
  if (!players.length) return null;

  const steamId = String(player?.steamId || match?.steamId || '').replace(/^steam:/i, '').trim();
  if (steamId) {
    const bySteam = players.find((p) => {
      const pid = String(p?.player_id || '').replace(/^steam:/i, '').trim();
      const sid = String(p?.steam_id || p?.steamid || '').replace(/^steam:/i, '').trim();
      return pid === steamId || sid === steamId;
    });
    if (bySteam) return bySteam;
  }

  const targetName = String(match?.steamPlayerName || player?.name || '').trim().toLowerCase();
  if (targetName) {
    const byName = players.find(
      (p) => String(p?.display_name || p?.name || '').trim().toLowerCase() === targetName
    );
    if (byName) return byName;
  }

  const mk = Number(match?.stats?.kills);
  const md = Number(match?.stats?.deaths);
  if (Number.isFinite(mk) && Number.isFinite(md)) {
    const scored = players
      .map((p) => {
        const ps = p?.stats || {};
        const pk = Number(ps.kills);
        const pd = Number(ps.deaths);
        if (!Number.isFinite(pk) || !Number.isFinite(pd)) return null;
        return { p, diff: Math.abs(pk - mk) + Math.abs(pd - md) };
      })
      .filter(Boolean)
      .sort((a, b) => a.diff - b.diff);
    if (scored.length && scored[0].diff <= 1) return scored[0].p;
  }
  return players[0];
}

export function computePlayerHsPct(stats = {}) {
  const explicit = stats.hs_pct ?? stats.hs_percent ?? stats.headshot_pct ?? stats.hsPct;
  if (explicit !== undefined && explicit !== null && explicit !== '' && Number.isFinite(Number(explicit))) {
    return Math.max(0, Math.min(100, Number(explicit)));
  }
  const kills = Number(stats.kills ?? 0);
  const hsKills = Number(stats.headshot_kills ?? stats.headshots ?? stats.hs_kills ?? NaN);
  if (Number.isFinite(kills) && kills > 0 && Number.isFinite(hsKills) && hsKills >= 0) {
    return Math.max(0, Math.min(100, (hsKills / kills) * 100));
  }
  return 0;
}

export function computeScoreboardRows(scoreboard = [], focusPlayer = null, roundCount = 0) {
  if (!Array.isArray(scoreboard)) return [];
  return scoreboard.map((p) => {
    const ps = p?.stats || {};
    const kills = Math.max(0, Number(ps.kills ?? 0) || 0);
    const deaths = Math.max(0, Number(ps.deaths ?? 0) || 0);
    const assists = Math.max(0, Number(ps.assists ?? 0) || 0);
    const adr = Math.max(0, Number(ps.adr ?? 0) || 0);
    const hs = computePlayerHsPct(ps);
    const rawDamage = Number(ps.damage_dealt ?? ps.damage ?? NaN);
    const damage =
      Number.isFinite(rawDamage) && rawDamage >= 0
        ? rawDamage
        : adr > 0 && roundCount > 0
          ? adr * roundCount
          : 0;
    const ud = Math.max(0, Number(ps.utility_damage ?? ps.ud ?? 0) || 0);
    const mvp = Math.max(0, Number(ps.mvps ?? ps.mvp ?? 0) || 0);
    const score = scoreForMatch({ kills, deaths, assists, damage, hs, adr, ud, mvp });
    return {
      raw: p,
      name: String(p?.display_name || p?.name || 'Player'),
      kills,
      deaths,
      assists,
      adr,
      hs,
      score,
      isFocus: Boolean(focusPlayer && p === focusPlayer),
    };
  });
}

export function sortScoreboardRows(rows = [], sortState = { key: 'score', dir: 'desc' }) {
  const key = String(sortState?.key || 'score');
  const dir = sortState?.dir === 'asc' ? 1 : -1;
  return rows.slice().sort((a, b) => {
    if (key === 'name') {
      const cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      if (cmp !== 0) return cmp * dir;
    } else {
      const av = Number(a?.[key] ?? 0);
      const bv = Number(b?.[key] ?? 0);
      if (av !== bv) return (av - bv) * dir;
    }
    if (b.score !== a.score) return b.score - a.score;
    return b.kills - a.kills;
  });
}

const SILENCED_WEAPON_PAIRS = [
  ['m4a1', 'm4a1_silencer'],
  ['hkp2000', 'usp_silencer'],
];

export function reconcileSilencedWeaponStats(weaponsInput = []) {
  if (!Array.isArray(weaponsInput) || !weaponsInput.length) return [];
  const list = weaponsInput.map((w) => ({ ...w }));
  const byId = new Map(list.map((w) => [String(w.weapon_id || '').toLowerCase(), w]));
  const dropIds = new Set();

  for (const [baseId, silId] of SILENCED_WEAPON_PAIRS) {
    const base = byId.get(baseId);
    const sil = byId.get(silId);
    if (!base || !sil) continue;
    const baseKills = Number(base.kills || 0);
    const silKills = Number(sil.kills || 0);
    const baseDmg = Number(base.damage_dealt || 0);
    const silDmg = Number(sil.damage_dealt || 0);
    const baseHits = Number(base.hits || 0);
    const silHits = Number(sil.hits || 0);

    // CS2 Source 2 reports player_hurt with the base class (m4a1 / hkp2000) for silenced kills.
    if (silKills > 0 && silDmg === 0 && silHits === 0 && baseKills === 0 && (baseDmg > 0 || baseHits > 0)) {
      sil.damage_dealt = Math.round((silDmg + baseDmg) * 10) / 10;
      if (base.hits != null) sil.hits = silHits + baseHits;
      if (sil.shots == null && base.shots != null) sil.shots = Number(base.shots || 0);
      else if (base.shots != null && Number(sil.shots || 0) === 0) sil.shots = Number(base.shots || 0);
      const sShots = Number(sil.shots ?? 0);
      const sHits = Number(sil.hits ?? 0);
      if (sShots > 0) {
        sil.accuracy_proxy_pct = Math.min(100, Math.round((sHits / sShots) * 1000) / 10);
      }
      dropIds.add(baseId);
    }
  }

  return list
    .filter((w) => !dropIds.has(String(w.weapon_id || '').toLowerCase()))
    .sort((a, b) => (Number(b.kills || 0) - Number(a.kills || 0)) || (Number(b.damage_dealt || 0) - Number(a.damage_dealt || 0)));
}

function deriveTeamSideSplitsFromRounds(rounds = [], teamId = '') {
  if (!Array.isArray(rounds) || !rounds.length || !teamId) return { CT: null, T: null };
  const acc = {
    CT: { rounds_played: 0, rounds_won: 0 },
    T: { rounds_played: 0, rounds_won: 0 },
  };
  for (const r of rounds) {
    if (!r || r.is_knife_round) continue;
    const s = String(r.side_by_team?.[teamId] || '').toUpperCase();
    if (s !== 'CT' && s !== 'T') continue;
    acc[s].rounds_played += 1;
    if (String(r.winner_team_id || '') === teamId) {
      acc[s].rounds_won += 1;
    }
  }
  const makeSide = (k) => {
    const a = acc[k];
    if (!a.rounds_played) return null;
    return {
      rounds_played: a.rounds_played,
      rounds_won: a.rounds_won,
      win_pct: Math.round((a.rounds_won / a.rounds_played) * 1000) / 10,
      status: 'limited',
    };
  };
  return { CT: makeSide('CT'), T: makeSide('T') };
}

export function extractMatchDetailMetrics(match, overviewDoc = null, player = null) {
  const st = match?.stats || {};
  const kills = Number(st.kills || 0);
  const deaths = Number(st.deaths || 0);
  const assists = Number(st.assists || 0);
  const adr = Number(st.adr || 0);
  const hs = Number(st.hs || 0);
  const ef = Number(st.ef || 0);
  const ud = Number(st.ud || 0);
  const mvp = Number(st.mvp || 0);
  const kd = deaths > 0 ? kills / deaths : kills;
  const score10 = scoreForMatch(st);

  const fp = findDemoFocusPlayer(overviewDoc, match, player);
  const teams = Array.isArray(overviewDoc?.teams) ? overviewDoc.teams : [];
  const focusTeamId = fp?.team_id ? String(fp.team_id) : '';
  const focusTeam = teams.find((tm) => focusTeamId && String(tm?.team_id || '') === focusTeamId) || teams[0] || null;
  const resolvedTeamId = focusTeam?.team_id ? String(focusTeam.team_id) : focusTeamId;
  const oppTeam = teams.find((tm) => tm !== focusTeam) || teams[1] || null;

  const rounds = Array.isArray(overviewDoc?.rounds)
    ? overviewDoc.rounds.filter((r) => r && !r.is_knife_round)
    : [];

  const sideCt = fp?.side_splits?.CT || null;
  const sideT = fp?.side_splits?.T || null;
  let teamCt = focusTeam?.side_splits?.CT || null;
  let teamT = focusTeam?.side_splits?.T || null;
  const teamCtPlayed = Number(teamCt?.rounds_played ?? 0);
  const teamTPlayed = Number(teamT?.rounds_played ?? 0);
  if ((!teamCt || !teamT || (teamCtPlayed === 0 && teamTPlayed === 0)) && rounds.length && resolvedTeamId) {
    const derived = deriveTeamSideSplitsFromRounds(rounds, resolvedTeamId);
    if (!teamCt || teamCtPlayed === 0) teamCt = derived.CT || teamCt;
    if (!teamT || teamTPlayed === 0) teamT = derived.T || teamT;
  }

  const rawWeapons = Array.isArray(fp?.weapon_stats?.weapons) ? fp.weapon_stats.weapons : [];
  const weapons = reconcileSilencedWeaponStats(rawWeapons);
  const utility = fp?.utility_summary || null;

  const teamTac = Array.isArray(overviewDoc?.tactical_metrics?.by_team)
    ? overviewDoc.tactical_metrics.by_team.find((x) => !resolvedTeamId || String(x.team_id || '') === resolvedTeamId) ||
      overviewDoc.tactical_metrics.by_team[0]
    : null;
  const clutches = fp?.tactical_metrics?.clutches || teamTac?.clutches || null;

  const teamEcon = Array.isArray(overviewDoc?.economy_breakdown?.by_team)
    ? overviewDoc.economy_breakdown.by_team.find((x) => !resolvedTeamId || String(x.team_id || '') === resolvedTeamId) ||
      overviewDoc.economy_breakdown.by_team[0]
    : null;

  const turningPoints = Array.isArray(overviewDoc?.tactical_metrics?.turning_points)
    ? overviewDoc.tactical_metrics.turning_points
    : [];
  const scoreboard = Array.isArray(overviewDoc?.players) ? overviewDoc.players : [];

  return {
    kills,
    deaths,
    assists,
    adr,
    hs,
    ef,
    ud,
    mvp,
    kd,
    score10,
    focusPlayer: fp,
    focusTeam,
    oppTeam,
    sideCt,
    sideT,
    teamCt,
    teamT,
    weapons,
    utility,
    clutches,
    teamEcon,
    turningPoints,
    rounds,
    scoreboard,
  };
}

export function buildLocalFallbackRecap(match, locale = 'en') {
  const isFa = locale === 'fa';
  const st = match?.stats || {};
  const k = Number(st.kills || 0);
  const d = Number(st.deaths || 0);
  const a = Number(st.assists || 0);
  const kd = d > 0 ? (k / d).toFixed(2) : k.toFixed(2);
  const adr = Number(st.adr || 0);
  const hs = Number(st.hs || 0);
  const ef = Number(st.ef || 0);
  const ud = Number(st.ud || 0);
  const mvp = Number(st.mvp || 0);
  const score10 = scoreForMatch(st).toFixed(2);
  const mapLabel = formatMapLabel(match?.mapName);
  const resLabel = resultText(match?.result, locale);
  const s1 = match?.team1Score ?? 0;
  const s2 = match?.team2Score ?? 0;
  const mode = String(match?.mode || 'premier').toUpperCase();
  const dateLabel = match?.date ? fmtDate(match.date) : '';

  const lines = isFa
    ? [
        `**MatchMind CS2 — گزارش بازی | ${mapLabel}**`,
        `${resLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode}`,
        '',
        `اسکوربورد: **${k}/${d}/${a}** (K/D ${kd}) | ADR **${adr}** | HS **${hs}%** | نمره **${score10}/10**`,
        `یوتیلیتی: **${ef} EF** · **${ud} UD** · MVP **${mvp}**`,
      ]
    : [
        `**MatchMind CS2 — Match Recap | ${mapLabel}**`,
        `${resLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode}`,
        '',
        `Scoreboard: **${k}/${d}/${a}** (K/D ${kd}) | ADR **${adr}** | HS **${hs}%** | Score **${score10}/10**`,
        `Utility: **${ef} EF** · **${ud} UD** · MVP **${mvp}**`,
      ];

  return {
    mapLabel,
    resultLabel: resLabel,
    team1Score: s1,
    team2Score: s2,
    discordText: lines.join('\n'),
    turningPoints: [],
    hasDemo: hasDemoArchive(match),
  };
}
