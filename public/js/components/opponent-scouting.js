/* MatchMind CS2 Personal Opponent Scouting & Counter-Tactics (/public/js/components/opponent-scouting.js)
 * Strictly isolated personal-workspace analyzer computed ONLY from the user's own CS2 Data demo archives.
 * Null-safe when an opponent has fewer than 3 shared matches. Zero external scraping, zero browser storage,
 * and zero references to any shared 5v5 club entities.
 */
import {
  esc,
  fmtDigits,
  getLocale,
  renderEmptyState,
  t,
  toPersianDigits,
} from '../core/ui.js';
import { formatMapLabel, normalizeMapSlug } from '../core/maps-meta.js';
import {
  computeScoreboardRows,
  extractPlayerSteamId64,
  findDemoFocusPlayer,
} from '../pages/matches/matches-data.js';

export const MIN_SCOUT_GAMES = 3;

const STEAM_ID64_RE = /^7656119[0-9]{10}$/;

function getMapOrObjEntry(container, key) {
  if (!container || !key) return null;
  if (container instanceof Map) return container.get(key) || null;
  return typeof container === 'object' ? container[key] || null : null;
}

function normalizeEventPlayerId(raw) {
  const s = String(raw || '').replace(/^steam:/i, '').trim();
  return STEAM_ID64_RE.test(s) ? s : '';
}

function normalizeSide(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'CT' || s === '3') return 'CT';
  if (s === 'T' || s === '2') return 'T';
  return '';
}

function normalizeCallout(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '-' || s.toLowerCase() === 'unknown') return '';
  return s.slice(0, 60);
}

function roundNum(val, decimals = 1) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return null;
  const f = 10 ** decimals;
  return Math.round(Number(val) * f) / f;
}

function locDigits(val, locale) {
  const s = fmtDigits(val);
  return locale === 'fa' ? toPersianDigits(s) : s;
}

function locNum(val, decimals, locale) {
  const n = Number(val);
  if (val === null || val === undefined || !Number.isFinite(n)) return '—';
  const raw = decimals > 0 ? n.toFixed(decimals) : String(Math.round(n));
  return locale === 'fa' ? toPersianDigits(raw) : raw;
}

function locPct(val, decimals, locale) {
  const n = Number(val);
  if (val === null || val === undefined || !Number.isFinite(n)) return '—';
  const s = locNum(n, decimals, locale);
  return locale === 'fa' ? `${s}٪` : `${s}%`;
}

function trScout(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const full = `opponentScouting.${key}`;
    const resolved = t(full, vars || {}, '');
    if (resolved && resolved !== full) return resolved;
  }
  return fallback;
}

function resolveOpponentSideSplits(rawPlayer, rounds, teamId) {
  const out = { CT: null, T: null };
  const ps = rawPlayer?.side_splits && typeof rawPlayer.side_splits === 'object' ? rawPlayer.side_splits : null;
  for (const side of ['CT', 'T']) {
    const sObj = ps?.[side];
    if (sObj && typeof sObj === 'object') {
      const rp = Number(sObj.rounds_played ?? sObj.rounds ?? 0);
      const rw = Number(sObj.rounds_won ?? sObj.wins ?? NaN);
      const k = Number(sObj.kills ?? NaN);
      const d = Number(sObj.deaths ?? NaN);
      if (rp > 0 || Number.isFinite(k) || Number.isFinite(d)) {
        out[side] = {
          rounds_played: rp > 0 ? rp : 0,
          rounds_won: Number.isFinite(rw) && rw >= 0 ? rw : 0,
          kills: Number.isFinite(k) && k >= 0 ? k : 0,
          deaths: Number.isFinite(d) && d >= 0 ? d : 0,
        };
      }
    }
  }
  if ((!out.CT || !out.T) && Array.isArray(rounds) && rounds.length && teamId) {
    const acc = { CT: { rp: 0, rw: 0 }, T: { rp: 0, rw: 0 } };
    for (const r of rounds) {
      if (!r || r.is_knife_round) continue;
      const s = normalizeSide(r.side_by_team?.[teamId]);
      if (!s) continue;
      acc[s].rp += 1;
      if (String(r.winner_team_id || '') === String(teamId)) acc[s].rw += 1;
    }
    for (const side of ['CT', 'T']) {
      if (!out[side] && acc[side].rp > 0) {
        out[side] = { rounds_played: acc[side].rp, rounds_won: acc[side].rw, kills: 0, deaths: 0 };
      }
    }
  }
  return out;
}

function extractOpponentHotspotsFromDeep(deepDoc, enemySteamIds, enemyTeamBySteam, mapSlug) {
  const rounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : null;
  if (!rounds || !rounds.length || !enemySteamIds.size) return null;

  const killZonesByEnemy = new Map();
  const deathZonesByEnemy = new Map();
  let observedAnyEvent = false;

  const bumpZone = (outerMap, sid, side, callout) => {
    if (!callout) return;
    let perSid = outerMap.get(sid);
    if (!perSid) {
      perSid = new Map();
      outerMap.set(sid, perSid);
    }
    const key = `${side || 'ANY'}::${mapSlug}::${callout}`;
    const cur = perSid.get(key) || { map: mapSlug, side: side || 'ANY', callout, count: 0 };
    cur.count += 1;
    perSid.set(key, cur);
  };

  for (const r of rounds) {
    if (!r || r.is_knife_round) continue;
    const events = Array.isArray(r.events) ? r.events : [];
    const sideByTeam = r.side_by_team && typeof r.side_by_team === 'object' ? r.side_by_team : {};

    for (const ev of events) {
      if (String(ev?.type || '').toLowerCase() !== 'kill') continue;
      const attId = normalizeEventPlayerId(ev?.attacker_id);
      const vicId = normalizeEventPlayerId(ev?.victim_id);
      if (attId && enemySteamIds.has(attId)) {
        observedAnyEvent = true;
        const attSide =
          normalizeSide(ev?.data?.attacker_side || ev?.side) ||
          normalizeSide(sideByTeam[enemyTeamBySteam.get(attId) || '']) ||
          'ANY';
        const callout = normalizeCallout(ev?.attacker_area_callout || ev?.area_callout);
        bumpZone(killZonesByEnemy, attId, attSide, callout);
      }
      if (vicId && enemySteamIds.has(vicId)) {
        observedAnyEvent = true;
        const vicSide =
          normalizeSide(ev?.data?.victim_side) ||
          normalizeSide(sideByTeam[enemyTeamBySteam.get(vicId) || '']) ||
          'ANY';
        const callout = normalizeCallout(ev?.victim_area_callout || ev?.area_callout);
        bumpZone(deathZonesByEnemy, vicId, vicSide, callout);
      }
    }
  }

  if (!observedAnyEvent) return null;
  return { killZonesByEnemy, deathZonesByEnemy };
}

function mergeZoneMaps(target, src) {
  if (!src) return;
  for (const [k, v] of src.entries()) {
    const cur = target.get(k);
    if (cur) {
      cur.count += v.count;
    } else {
      target.set(k, { ...v });
    }
  }
}

function rankTopZones(zoneMap, sideFilter = null, limit = 3) {
  if (!zoneMap || !zoneMap.size) return [];
  const list = Array.from(zoneMap.values()).filter((z) => !sideFilter || z.side === sideFilter);
  list.sort((a, b) => b.count - a.count || a.callout.localeCompare(b.callout));
  return list.slice(0, limit).map((z) => ({
    map: z.map,
    map_label: formatMapLabel(z.map),
    side: z.side,
    callout: z.callout,
    count: z.count,
  }));
}

function buildPersonalCounterTactics(entry) {
  const tactics = [];

  // 1) Exploit statistically weaker side split (>= 10 pp gap and >= 12 rounds each side)
  const ct = entry.side_tendencies?.CT;
  const tt = entry.side_tendencies?.T;
  if (
    ct && tt &&
    ct.win_pct !== null && tt.win_pct !== null &&
    ct.rounds_played >= 12 && tt.rounds_played >= 12
  ) {
    const gap = roundNum(ct.win_pct - tt.win_pct, 1);
    if (Math.abs(gap) >= 10) {
      const weakSide = gap > 0 ? 'T' : 'CT';
      const strongSide = gap > 0 ? 'CT' : 'T';
      const weakWr = weakSide === 'CT' ? ct.win_pct : tt.win_pct;
      const strongWr = strongSide === 'CT' ? ct.win_pct : tt.win_pct;
      tactics.push({
        code: weakSide === 'T' ? 'PRESSURE_WEAK_T_SIDE' : 'EXPLOIT_WEAK_CT_SIDE',
        side: weakSide,
        map: entry.favorite_maps?.[0]?.map || null,
        metric: `${weakSide}_win_pct`,
        evidence: { weakSide, weakWr, strongSide, strongWr, gap: Math.abs(gap) },
        textFa:
          weakSide === 'T'
            ? `روی حمله (T) ضعیف‌ترند (${toPersianDigits(weakWr)}٪ برد در برابر ${toPersianDigits(strongWr)}٪ روی CT). از کنترل تهاجمی میدراند و یوتیلیتی دفاعی زودهنگام برای گرفتن راندها استفاده کنید.`
            : `روی دفاع (CT) آسیب‌پذیرترند (${toPersianDigits(weakWr)}٪ برد در برابر ${toPersianDigits(strongWr)}٪ روی T). روی ساید CT آن‌ها فشار با تغییر تمپو و اسپلیت را افزایش دهید.`,
        textEn:
          weakSide === 'T'
            ? `Noticeably weaker on T side (${weakWr}% win rate vs ${strongWr}% on CT). Contest early map control and layer defensive utility to stall their defaults.`
            : `Noticeably weaker on CT side (${weakWr}% win rate vs ${strongWr}% on T). Vary execute tempo and run splits to stretch their defensive rotations.`,
      });
    }
  }

  // 2) Recurring kill / death hotspot from deep.json
  const topKillZone = entry.hotspots?.top_kill_zones?.[0] || null;
  const topDeathZone = entry.hotspots?.top_death_zones?.[0] || null;
  if (topDeathZone && topDeathZone.count >= 3 && tactics.length < 2) {
    const sideLabelFa = topDeathZone.side === 'CT' ? 'دفاع (CT)' : topDeathZone.side === 'T' ? 'حمله (T)' : 'هر دو ساید';
    const sideLabelEn = topDeathZone.side === 'CT' ? 'CT side' : topDeathZone.side === 'T' ? 'T side' : 'both sides';
    tactics.push({
      code: 'TARGET_REPEATED_DEATH_ZONE',
      side: topDeathZone.side !== 'ANY' ? topDeathZone.side : null,
      map: topDeathZone.map,
      metric: 'zone_deaths',
      evidence: { callout: topDeathZone.callout, map: topDeathZone.map, count: topDeathZone.count },
      textFa: `بیشترین مرگ این حریف در ${topDeathZone.callout} (${topDeathZone.map_label} · ${sideLabelFa}، ${toPersianDigits(topDeathZone.count)} بار) ثبت شده است؛ این ناحیه را با فلش پاپ و فشار مشترک هدف بگیرید.`,
      textEn: `Most repeated deaths occur at ${topDeathZone.callout} (${topDeathZone.map_label} · ${sideLabelEn}, ${topDeathZone.count}x). Pre-flash and double-peek this position to force favorable trades.`,
    });
  } else if (topKillZone && topKillZone.count >= 3 && tactics.length < 2) {
    const sideLabelFa = topKillZone.side === 'CT' ? 'دفاع (CT)' : topKillZone.side === 'T' ? 'حمله (T)' : 'هر دو ساید';
    const sideLabelEn = topKillZone.side === 'CT' ? 'CT side' : topKillZone.side === 'T' ? 'T side' : 'both sides';
    tactics.push({
      code: 'DENY_POWER_ZONE',
      side: topKillZone.side !== 'ANY' ? topKillZone.side : null,
      map: topKillZone.map,
      metric: 'zone_kills',
      evidence: { callout: topKillZone.callout, map: topKillZone.map, count: topKillZone.count },
      textFa: `نقطهٔ خطر اصلی این حریف در ${topKillZone.callout} (${topKillZone.map_label} · ${sideLabelFa}، ${toPersianDigits(topKillZone.count)} کیل) است؛ از دوئل خشک در این زاویه بپرهیزید و با اسموک/مولوتف آن را ببندید.`,
      textEn: `Primary danger spot is ${topKillZone.callout} (${topKillZone.map_label} · ${sideLabelEn}, ${topKillZone.count} kills). Avoid dry-peeking this angle—smoke or molotov it off before entering.`,
    });
  }

  // 3) Map-level veto/pick or high-ADR threat focus fallback (max 2 tactics)
  if (tactics.length < 2 && Array.isArray(entry.favorite_maps) && entry.favorite_maps.length >= 1) {
    const topMap = entry.favorite_maps[0];
    if (topMap.games >= 2 && topMap.your_win_rate_pct !== null && topMap.your_win_rate_pct <= 40) {
      tactics.push({
        code: 'AVOID_FAVORITE_MAP',
        side: null,
        map: topMap.map,
        metric: 'map_win_rate',
        evidence: { map: topMap.map, games: topMap.games, yourWinRate: topMap.your_win_rate_pct },
        textFa: `روی ${topMap.map_label} در ${toPersianDigits(topMap.games)} تقابل، نرخ برد شما فقط ${toPersianDigits(topMap.your_win_rate_pct)}٪ بوده است؛ در صورت امکان این مپ را با احتیاط انتخاب یا بن کنید.`,
        textEn: `Across ${topMap.games} matches on ${topMap.map_label}, your win rate is ${topMap.your_win_rate_pct}%. Consider banning or avoiding it in veto when facing this opponent.`,
      });
    } else if (entry.avg_adr !== null && entry.avg_adr >= 85) {
      tactics.push({
        code: 'NEUTRALIZE_HIGH_ADR_OPPONENT',
        side: null,
        map: topMap.map,
        metric: 'avg_adr',
        evidence: { avgAdr: entry.avg_adr, avgKd: entry.avg_kd },
        textFa: `میانگین ADR این حریف مقابل شما ${toPersianDigits(entry.avg_adr)} است؛ روی فاصلهٔ ترید کوتاه و یوتیلیتی ضد‌انتری تمرکز کنید تا کیل اول رایگان ندهید.`,
        textEn: `This opponent averages ${entry.avg_adr} ADR against you. Play tighter trade spacing and save counter-utility to shut down solo peeks.`,
      });
    }
  }

  return tactics.slice(0, 2);
}

/**
 * Pure personal-workspace Opponent Scouting aggregator.
 * Strictly isolated from any 5v5 club data and strictly null-safe when games_against < minGames (default 3).
 */
export function computePersonalOpponentScouting(
  matches = [],
  {
    overviewsByMatchId = {},
    deepsByMatchId = {},
    focusPlayer = null,
    targetSteamId = '',
    targetQuery = '',
    minGames = MIN_SCOUT_GAMES,
  } = {}
) {
  const safeMinGames = Math.max(MIN_SCOUT_GAMES, Math.floor(Number(minGames) || MIN_SCOUT_GAMES));
  const list = Array.isArray(matches) ? matches : [];
  const totalMatches = list.length;

  const focusSteamRaw = String(focusPlayer?.steamId || focusPlayer?.steamId64 || '')
    .replace(/^steam:/i, '')
    .trim();
  const focusSteamId = STEAM_ID64_RE.test(focusSteamRaw) ? focusSteamRaw : '';
  const focusNameLower = String(focusPlayer?.name || focusPlayer?.displayName || '').trim().toLowerCase();

  const cleanTargetSid = String(targetSteamId || '').replace(/^steam:/i, '').trim();
  const validTargetSid = STEAM_ID64_RE.test(cleanTargetSid) ? cleanTargetSid : '';
  const cleanQuery = String(targetQuery || '').trim().toLowerCase();

  const buckets = new Map();
  let scannedMatches = 0;
  let deepMatches = 0;

  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const mid = String(m.id || '').trim();
    const overview = mid ? getMapOrObjEntry(overviewsByMatchId, mid) : null;
    if (!overview || !Array.isArray(overview.players) || !overview.players.length) continue;

    const focus = findDemoFocusPlayer(overview, m, focusPlayer);
    if (!focus) continue;
    const focusRowSteam = extractPlayerSteamId64(focus) || focusSteamId;
    const rows = computeScoreboardRows(overview.players, focus, 0);
    const selfRow = rows.find((r) => r.relation === 'self') || null;
    if (!selfRow) continue;

    scannedMatches += 1;
    const mapSlug = normalizeMapSlug(m.mapName || overview.map_name || overview.metadata?.map_name || '');
    const res = String(m.result || '').toUpperCase();
    const isWin = res === 'W';
    const isLoss = res === 'L';
    const isTie = !isWin && !isLoss && res !== '';
    const dateStr = String(m.date || m.createdAt || '');
    const dateMs = dateStr ? new Date(dateStr).getTime() || 0 : 0;
    const rounds = Array.isArray(overview.rounds) ? overview.rounds : [];

    const enemyRows = [];
    const seenKeys = new Set();
    const enemySteamIds = new Set();
    const enemyTeamBySteam = new Map();

    for (const row of rows) {
      if (row.relation !== 'enemy') continue;
      if (row.isFocus) continue;
      if (focusRowSteam && row.steamId64 && row.steamId64 === focusRowSteam) continue;
      if (focusSteamId && row.steamId64 && row.steamId64 === focusSteamId) continue;
      const nameLower = String(row.name || '').trim().toLowerCase();
      if (!row.steamId64 && focusNameLower && nameLower === focusNameLower) continue;

      const key = row.steamId64 || `name:${nameLower}`;
      if (!key || key === 'name:' || seenKeys.has(key)) continue;
      seenKeys.add(key);
      if (row.steamId64) {
        enemySteamIds.add(row.steamId64);
        enemyTeamBySteam.set(row.steamId64, String(row.raw?.team_id || row.teamKey || ''));
      }
      enemyRows.push({ key, row });
    }

    const deepDoc = mid ? getMapOrObjEntry(deepsByMatchId, mid) : null;
    const deepHotspots = deepDoc
      ? extractOpponentHotspotsFromDeep(deepDoc, enemySteamIds, enemyTeamBySteam, mapSlug || 'unknown')
      : null;
    if (deepHotspots) deepMatches += 1;

    for (const { key, row } of enemyRows) {
      let b = buckets.get(key);
      if (!b) {
        b = {
          key,
          steamId64: row.steamId64 || '',
          name: row.name || 'Player',
          games: 0,
          winsVs: 0,
          lossesVs: 0,
          tiesVs: 0,
          decidedVs: 0,
          oppKills: 0,
          oppDeaths: 0,
          oppAdrSum: 0,
          oppAdrCount: 0,
          yourKills: 0,
          yourDeaths: 0,
          yourAdrSum: 0,
          yourAdrCount: 0,
          byMap: new Map(),
          sideSplits: {
            CT: { rounds_played: 0, rounds_won: 0, kills: 0, deaths: 0 },
            T: { rounds_played: 0, rounds_won: 0, kills: 0, deaths: 0 },
          },
          hasSideSplits: false,
          deepGames: 0,
          killZones: new Map(),
          deathZones: new Map(),
          lastDateMs: -1,
          lastDateStr: '',
          matchIds: [],
        };
        buckets.set(key, b);
      }

      b.games += 1;
      if (mid) b.matchIds.push(mid);
      if (dateMs >= b.lastDateMs) {
        b.lastDateMs = dateMs;
        b.lastDateStr = dateStr;
        if (row.name) b.name = row.name;
      }
      if (isWin) b.winsVs += 1;
      else if (isLoss) b.lossesVs += 1;
      else if (isTie) b.tiesVs += 1;
      if (isWin || isLoss || isTie) b.decidedVs += 1;

      b.oppKills += Number(row.kills || 0);
      b.oppDeaths += Number(row.deaths || 0);
      if (Number(row.adr) > 0) {
        b.oppAdrSum += Number(row.adr);
        b.oppAdrCount += 1;
      }
      b.yourKills += Number(selfRow.kills || 0);
      b.yourDeaths += Number(selfRow.deaths || 0);
      if (Number(selfRow.adr) > 0) {
        b.yourAdrSum += Number(selfRow.adr);
        b.yourAdrCount += 1;
      }

      if (mapSlug) {
        const mp = b.byMap.get(mapSlug) || { map: mapSlug, games: 0, winsVs: 0, decidedVs: 0, adrSum: 0, adrCount: 0 };
        mp.games += 1;
        if (isWin || isLoss || isTie) mp.decidedVs += 1;
        if (isWin) mp.winsVs += 1;
        if (Number(row.adr) > 0) {
          mp.adrSum += Number(row.adr);
          mp.adrCount += 1;
        }
        b.byMap.set(mapSlug, mp);
      }

      const rawTeamId = String(row.raw?.team_id || row.teamKey || '');
      const splits = resolveOpponentSideSplits(row.raw, rounds, rawTeamId);
      for (const side of ['CT', 'T']) {
        if (splits[side]) {
          b.hasSideSplits = true;
          b.sideSplits[side].rounds_played += splits[side].rounds_played;
          b.sideSplits[side].rounds_won += splits[side].rounds_won;
          b.sideSplits[side].kills += splits[side].kills;
          b.sideSplits[side].deaths += splits[side].deaths;
        }
      }

      if (deepHotspots && row.steamId64 && enemySteamIds.has(row.steamId64)) {
        b.deepGames += 1;
        mergeZoneMaps(b.killZones, deepHotspots.killZonesByEnemy.get(row.steamId64));
        mergeZoneMaps(b.deathZones, deepHotspots.deathZonesByEnemy.get(row.steamId64));
      }
    }
  }

  const allEntries = [];
  for (const b of buckets.values()) {
    const sufficient = b.games >= safeMinGames;
    if (!sufficient) {
      allEntries.push({
        key: b.key,
        steamId64: b.steamId64,
        name: b.name,
        status: 'insufficient_sample',
        min_games: safeMinGames,
        games_against: b.games,
        wins_vs: null,
        losses_vs: null,
        ties_vs: null,
        win_rate_against_pct: null,
        avg_adr: null,
        avg_kd: null,
        your_avg_adr: null,
        your_avg_kd: null,
        favorite_maps: null,
        side_tendencies: null,
        deep_games_against: b.deepGames,
        hotspots: null,
        counter_tactics: [],
        last_played_at: b.lastDateStr,
        match_ids: b.matchIds,
      });
      continue;
    }

    const winRateAgainst = b.decidedVs > 0 ? roundNum((b.winsVs / b.decidedVs) * 100, 1) : null;
    const avgAdr = b.oppAdrCount > 0 ? roundNum(b.oppAdrSum / b.oppAdrCount, 1) : null;
    const avgKd = b.oppDeaths > 0 ? roundNum(b.oppKills / b.oppDeaths, 2) : (b.oppKills > 0 ? b.oppKills : null);
    const yourAvgAdr = b.yourAdrCount > 0 ? roundNum(b.yourAdrSum / b.yourAdrCount, 1) : null;
    const yourAvgKd = b.yourDeaths > 0 ? roundNum(b.yourKills / b.yourDeaths, 2) : (b.yourKills > 0 ? b.yourKills : null);

    const favoriteMaps = Array.from(b.byMap.values())
      .map((mp) => ({
        map: mp.map,
        map_label: formatMapLabel(mp.map),
        games: mp.games,
        your_win_rate_pct: mp.decidedVs > 0 ? roundNum((mp.winsVs / mp.decidedVs) * 100, 1) : null,
        avg_adr: mp.adrCount > 0 ? roundNum(mp.adrSum / mp.adrCount, 1) : null,
      }))
      .sort((a, z) => z.games - a.games || (z.avg_adr ?? -1) - (a.avg_adr ?? -1));

    const buildSideObj = (sKey) => {
      const s = b.sideSplits[sKey];
      if (!s || (s.rounds_played <= 0 && s.kills <= 0 && s.deaths <= 0)) return null;
      return {
        rounds_played: s.rounds_played,
        rounds_won: s.rounds_won,
        win_pct: s.rounds_played > 0 ? roundNum((s.rounds_won / s.rounds_played) * 100, 1) : null,
        kills: s.kills || null,
        deaths: s.deaths || null,
        kd: s.deaths > 0 ? roundNum(s.kills / s.deaths, 2) : null,
      };
    };
    const sideTendencies = b.hasSideSplits
      ? { CT: buildSideObj('CT'), T: buildSideObj('T') }
      : null;

    const hasHotspots = b.deepGames > 0 && (b.killZones.size > 0 || b.deathZones.size > 0);
    const hotspots = hasHotspots
      ? {
          top_kill_zones: rankTopZones(b.killZones, null, 3),
          top_death_zones: rankTopZones(b.deathZones, null, 3),
          attack_t_zones: rankTopZones(b.killZones, 'T', 2),
          defense_ct_zones: rankTopZones(b.killZones, 'CT', 2),
        }
      : null;

    const entry = {
      key: b.key,
      steamId64: b.steamId64,
      name: b.name,
      status: 'ready',
      min_games: safeMinGames,
      games_against: b.games,
      wins_vs: b.winsVs,
      losses_vs: b.lossesVs,
      ties_vs: b.tiesVs,
      win_rate_against_pct: winRateAgainst,
      avg_adr: avgAdr,
      avg_kd: avgKd,
      your_avg_adr: yourAvgAdr,
      your_avg_kd: yourAvgKd,
      favorite_maps: favoriteMaps.length ? favoriteMaps : null,
      side_tendencies: sideTendencies,
      deep_games_against: b.deepGames,
      hotspots,
      counter_tactics: [],
      last_played_at: b.lastDateStr,
      match_ids: b.matchIds,
    };
    entry.counter_tactics = buildPersonalCounterTactics(entry);
    allEntries.push(entry);
  }

  allEntries.sort((a, b) => {
    if (b.games_against !== a.games_against) return b.games_against - a.games_against;
    const aAdr = a.avg_adr ?? -1;
    const bAdr = b.avg_adr ?? -1;
    if (bAdr !== aAdr) return bAdr - aAdr;
    return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
  });

  const qualified = allEntries.filter((e) => e.status === 'ready');
  const insufficient = allEntries.filter((e) => e.status === 'insufficient_sample');

  const matchesSearch = (e) => {
    if (validTargetSid && e.steamId64 !== validTargetSid) return false;
    if (cleanQuery) {
      const hay = `${e.name || ''} ${e.steamId64 || ''}`.toLowerCase();
      if (!hay.includes(cleanQuery)) return false;
    }
    return true;
  };

  const matchedQualified = (validTargetSid || cleanQuery) ? qualified.filter(matchesSearch) : qualified;
  const matchedInsufficient = (validTargetSid || cleanQuery) ? insufficient.filter(matchesSearch) : [];

  return {
    workspace: 'personal',
    minGames: safeMinGames,
    totalMatches,
    scannedMatches,
    deepMatches,
    totalUniqueOpponents: allEntries.length,
    qualifiedCount: qualified.length,
    insufficientCount: insufficient.length,
    opponents: matchedQualified,
    insufficientMatches: matchedInsufficient,
    targetSteamId: validTargetSid || '',
    targetQuery: cleanQuery,
  };
}

export function sortPersonalScoutingOpponents(opponents = [], sortKey = 'games') {
  const list = Array.isArray(opponents) ? opponents.slice() : [];
  const key = String(sortKey || 'games');
  const numDesc = (a, b) => {
    const av = a === null || a === undefined || !Number.isFinite(Number(a)) ? -Infinity : Number(a);
    const bv = b === null || b === undefined || !Number.isFinite(Number(b)) ? -Infinity : Number(b);
    return bv - av;
  };
  return list.sort((a, b) => {
    if (key === 'adr') {
      const d = numDesc(a?.avg_adr, b?.avg_adr);
      if (d !== 0) return d;
    } else if (key === 'kd') {
      const d = numDesc(a?.avg_kd, b?.avg_kd);
      if (d !== 0) return d;
    } else if (key === 'winrate') {
      const d = numDesc(a?.win_rate_against_pct, b?.win_rate_against_pct);
      if (d !== 0) return d;
    } else {
      const g = Number(b?.games_against || 0) - Number(a?.games_against || 0);
      if (g !== 0) return g;
    }
    const g2 = Number(b?.games_against || 0) - Number(a?.games_against || 0);
    if (g2 !== 0) return g2;
    return String(a?.name || '').localeCompare(String(b?.name || ''), undefined, { sensitivity: 'base' });
  });
}

export function renderPersonalOpponentScoutingHtml(scState = null, locale = getLocale()) {
  const isFa = locale === 'fa';
  const state = scState && typeof scState === 'object' ? scState : {};
  const status = String(state.status || 'idle');
  const sortKey = String(state.sort || 'games');
  const query = String(state.query || '');
  const progress = state.progress && typeof state.progress === 'object' ? state.progress : { done: 0, total: 0 };
  const rawReport = state.report && typeof state.report === 'object' ? state.report : null;
  const minGames = Math.max(MIN_SCOUT_GAMES, Number(rawReport?.minGames || MIN_SCOUT_GAMES));

  const title = trScout(locale, 'title', null, isFa ? 'اسکاوتینگ حریف و ضد‌تاکتیک' : 'Opponent Scouting & Counter-Tactics');
  const subtitle = trScout(
    locale,
    'subtitle',
    null,
    isFa
      ? 'بررسی کاملاً شخصی روی دموهای CS2 Data خود شما برای حریفانی با حداقل ۳ بازی مشترک (بدون اسکرپینگ).'
      : 'Computed strictly from your personal CS2 Data demos for recurring opponents (3+ shared matches, zero scraping).'
  );

  const headHtml = `
    <div class="tm-head">
      <div>
        <h2 class="tm-head__title">${esc(title)}</h2>
        <p class="tm-head__sub">${esc(subtitle)}</p>
      </div>
      ${
        status === 'ready' && rawReport
          ? `<div class="tm-meta num">
              <span>${esc(trScout(locale, 'metaScanned', { count: locDigits(rawReport.scannedMatches || 0, locale) }, isFa ? `${locDigits(rawReport.scannedMatches || 0, locale)} دمو بررسی‌شده` : `${rawReport.scannedMatches || 0} demos scanned`))}</span>
              <span aria-hidden="true">·</span>
              <span>${esc(trScout(locale, 'metaQualified', { count: locDigits(rawReport.qualifiedCount || 0, locale) }, isFa ? `${locDigits(rawReport.qualifiedCount || 0, locale)} حریف واجد شرایط (۳+)` : `${rawReport.qualifiedCount || 0} qualified (3+)`))}</span>
            </div>`
          : ''
      }
    </div>`;

  const toolbarHtml = `
    <div class="tm-toolbar scout-toolbar">
      <div class="scout-search-wrap">
        <input
          type="search"
          class="input scout-search-input"
          data-scout-query
          value="${esc(query)}"
          placeholder="${esc(trScout(locale, 'searchPlaceholder', null, isFa ? 'جستجو با نام یا SteamID64…' : 'Search name or SteamID64…'))}"
          aria-label="${esc(trScout(locale, 'searchAria', null, isFa ? 'جستجوی حریف' : 'Search opponent'))}"
        />
      </div>
      <div class="tm-toolbar__actions">
        <select class="select" data-scout-sort aria-label="${esc(trScout(locale, 'sortAria', null, isFa ? 'مرتب‌سازی حریف‌ها' : 'Sort opponents'))}">
          <option value="games"${sortKey === 'games' ? ' selected' : ''}>${esc(trScout(locale, 'sortGames', null, isFa ? 'بیشترین تقابل' : 'Most Games Faced'))}</option>
          <option value="adr"${sortKey === 'adr' ? ' selected' : ''}>${esc(trScout(locale, 'sortAdr', null, isFa ? 'بالاترین ADR حریف' : 'Highest Threat ADR'))}</option>
          <option value="kd"${sortKey === 'kd' ? ' selected' : ''}>${esc(trScout(locale, 'sortKd', null, isFa ? 'بالاترین K/D حریف' : 'Highest Threat K/D'))}</option>
          <option value="winrate"${sortKey === 'winrate' ? ' selected' : ''}>${esc(trScout(locale, 'sortWinrate', null, isFa ? 'بهترین نرخ برد شما' : 'Highest Win Rate vs'))}</option>
        </select>
        <button type="button" class="btn btn--outline btn--sm" data-scout-action="scan"${status === 'loading' ? ' disabled' : ''}>${esc(status === 'loading' ? trScout(locale, 'scanningBtn', null, isFa ? 'در حال بررسی…' : 'Scanning…') : trScout(locale, 'scanBtn', null, isFa ? 'به‌روزرسانی از Drive' : 'Scan Demos'))}</button>
        ${status === 'ready' && (rawReport?.qualifiedCount || 0) > 0 ? `<button type="button" class="btn btn--primary btn--sm" data-scout-action="ask-coach">${esc(trScout(locale, 'askCoachBtn', null, isFa ? 'تحلیل ضد‌تاکتیک با مربی' : 'Ask Coach'))}</button>` : ''}
      </div>
    </div>`;

  if (status === 'loading') {
    const doneStr = locDigits(progress.done || 0, locale);
    const totalStr = locDigits(progress.total || 0, locale);
    return `
      <section class="tm-section scout-section" data-scouting-state="loading" aria-busy="true" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${toolbarHtml}
        <p class="tm-progress num">${esc(
          progress.total > 0
            ? trScout(locale, 'progressReading', { done: doneStr, total: totalStr }, isFa ? `در حال بررسی حریف‌ها در دموها: ${doneStr} از ${totalStr}…` : `Scanning opponent histories: ${doneStr} of ${totalStr}…`)
            : trScout(locale, 'progressPreparing', null, isFa ? 'در حال آماده‌سازی اسکاوتینگ…' : 'Preparing opponent scouting…')
        )}</p>
        <div class="tm-skeleton">
          <div class="skeleton" style="height:40px;width:100%"></div>
          <div class="skeleton" style="height:40px;width:100%"></div>
        </div>
      </section>`;
  }

  if (status === 'drive_disconnected') {
    return `
      <section class="tm-section scout-section" data-scouting-state="drive_disconnected" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${renderEmptyState({
          title: trScout(locale, 'driveTitle', null, isFa ? 'برای اسکاوتینگ حریف Google Drive را متصل کنید' : 'Connect Google Drive to scout recurring opponents'),
          description: trScout(
            locale,
            'driveDesc',
            null,
            isFa
              ? 'داده‌های حریف صرفاً از پوشهٔ شخصی CS2 Data شما و در حافظهٔ موقت RAM خوانده می‌شود.'
              : 'Opponent tendencies are computed strictly in RAM from your personal CS2 Data demos.'
          ),
          ctaLabel: trScout(locale, 'connectDrive', null, isFa ? 'اتصال Drive' : 'Connect Drive'),
          ctaAction: 'connect-drive',
        })}
      </section>`;
  }

  if (status === 'no_demos') {
    return `
      <section class="tm-section scout-section" data-scouting-state="no_demos" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${renderEmptyState({
          title: trScout(locale, 'noDemosTitle', null, isFa ? 'هنوز دمویی برای اسکاوتینگ موجود نیست' : 'No parsed demos available yet'),
          description: trScout(
            locale,
            'noDemosDesc',
            null,
            isFa
              ? 'برای تحلیل الگوی حریف‌های تکراری، حداقل ۳ فایل دمو (.dem یا .dem.bz2) آپلود یا همگام‌سازی کنید.'
              : 'Upload or sync at least 3 parsed demos to unlock recurring opponent scouting.'
          ),
          ctaLabel: trScout(locale, 'uploadDemo', null, isFa ? 'آپلود دمو' : 'Upload Demo'),
          ctaHref: '/upload',
        })}
      </section>`;
  }

  if (status === 'error') {
    return `
      <section class="tm-section scout-section" data-scouting-state="error" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${toolbarHtml}
        ${renderEmptyState({
          title: trScout(locale, 'errorTitle', null, isFa ? 'بررسی اسکاوتینگ کامل نشد' : 'Could not complete opponent scouting'),
          description: state.message
            ? String(state.message)
            : trScout(locale, 'errorDesc', null, isFa ? 'اتصال Google Drive را بررسی کرده و دوباره تلاش کنید.' : 'Check your Google Drive connection and try scanning again.'),
          ctaLabel: trScout(locale, 'retryBtn', null, isFa ? 'تلاش مجدد' : 'Retry Scan'),
          ctaAction: 'scout-scan',
        })}
      </section>`;
  }

  if (status === 'idle') {
    return `
      <section class="tm-section scout-section" data-scouting-state="idle" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${toolbarHtml}
        ${renderEmptyState({
          title: trScout(locale, 'idleTitle', null, isFa ? 'آمادهٔ اسکاوتینگ حریف‌های تکراری شما' : 'Ready to scout recurring opponents'),
          description: trScout(
            locale,
            'idleDesc',
            null,
            isFa
              ? 'با یک کلیک، مپ‌های محبوب، تمایل حمله/دفاع و نقاط تکراری حریف‌هایی که حداقل ۳ بار مقابل آن‌ها بازی کرده‌اید بررسی می‌شود.'
              : 'Scan your personal demos to uncover favorite maps, CT/T splits, repeated zones, and counter-tactics for opponents faced 3+ times.'
          ),
          ctaLabel: trScout(locale, 'idleCta', null, isFa ? 'شروع اسکاوتینگ' : 'Scan Opponents'),
          ctaAction: 'scout-scan',
        })}
      </section>`;
  }

  const allQualified = Array.isArray(rawReport?.opponents) ? rawReport.opponents : [];
  const allInsufficient = Array.isArray(rawReport?.insufficientMatches) ? rawReport.insufficientMatches : [];
  const qNorm = query.trim().toLowerCase();
  const qDigits = qNorm.replace(/^steam:/i, '').trim();
  const filteredQualified = qNorm
    ? allQualified.filter((op) => {
        const hay = `${op.name || ''} ${op.steamId64 || ''}`.toLowerCase();
        return hay.includes(qNorm) || (qDigits && String(op.steamId64 || '').includes(qDigits));
      })
    : allQualified;
  const filteredInsufficient = qNorm
    ? allInsufficient.filter((op) => {
        const hay = `${op.name || ''} ${op.steamId64 || ''}`.toLowerCase();
        return hay.includes(qNorm) || (qDigits && String(op.steamId64 || '').includes(qDigits));
      })
    : [];

  const sorted = sortPersonalScoutingOpponents(filteredQualified, sortKey);

  if (!sorted.length && !filteredInsufficient.length) {
    return `
      <section class="tm-section scout-section" data-scouting-state="empty" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${toolbarHtml}
        ${renderEmptyState({
          title: trScout(
            locale,
            'emptyTitle',
            { min: locDigits(minGames, locale) },
            isFa
              ? `حریفی با حداقل ${locDigits(minGames, locale)} بازی مشترک پیدا نشد`
              : `No recurring opponents with ${minGames}+ shared demos found`
          ),
          description: trScout(
            locale,
            'emptyDesc',
            { min: locDigits(minGames, locale) },
            isFa
              ? `برای جلوگیری از حدس و دادهٔ ناکافی، اسکاوتینگ فقط برای حریف‌های با حداقل ${locDigits(minGames, locale)} تقابل نمایش داده می‌شود.`
              : `To avoid guesswork on tiny samples, scouting outputs stay blank until an opponent reaches ${minGames}+ shared matches.`
          ),
          ctaLabel: qNorm ? trScout(locale, 'clearSearch', null, isFa ? 'پاک کردن جستجو' : 'Clear Search') : trScout(locale, 'uploadDemo', null, isFa ? 'آپلود دمو' : 'Upload Demo'),
          ...(qNorm ? { ctaAction: 'scout-clear-query' } : { ctaHref: '/upload' }),
        })}
      </section>`;
  }

  const insufficientHtml = filteredInsufficient.length
    ? `
      <div class="scout-insufficient-list" data-scout-insufficient-count="${filteredInsufficient.length}">
        ${filteredInsufficient
          .slice(0, 5)
          .map((op) => {
            const idTail = op.steamId64 ? `…${String(op.steamId64).slice(-4)}` : '';
            return `
              <article class="scout-card scout-card--insufficient" data-scout-status="insufficient_sample">
                <div class="scout-card__head">
                  <div class="scout-card__identity">
                    <strong class="tm-name dir-auto">${esc(op.name || (isFa ? 'بازیکن' : 'Player'))}</strong>
                    ${idTail ? `<span class="tm-id num dir-ltr">${esc(idTail)}</span>` : ''}
                  </div>
                  <span class="scout-badge scout-badge--muted num">${esc(trScout(locale, 'insufficientBadge', { count: locDigits(op.games_against, locale), min: locDigits(minGames, locale) }, isFa ? `${locDigits(op.games_against, locale)} از ${locDigits(minGames, locale)} بازی` : `${op.games_against}/${minGames} games`))}</span>
                </div>
                <p class="scout-card__note">${esc(
                  trScout(
                    locale,
                    'insufficientNote',
                    { min: locDigits(minGames, locale) },
                    isFa
                      ? `نمونهٔ تقابل کمتر از ${locDigits(minGames, locale)} بازی است؛ مپ‌های محبوب، نقاط تکراری و ضد‌تاکتیک‌ها عمداً خالی (—) مانده‌اند تا آماری جعل نشود.`
                      : `Fewer than ${minGames} shared matches — favorite maps, side tendencies, hotspots, and counter-tactics remain null (—) instead of guessing.`
                  )
                )}</p>
              </article>`;
          })
          .join('')}
      </div>`
    : '';

  const cardsHtml = sorted
    .map((op) => {
      const idTail = op.steamId64 ? `…${String(op.steamId64).slice(-4)}` : '';
      const wrText = op.win_rate_against_pct !== null ? locPct(op.win_rate_against_pct, 1, locale) : '—';
      const adrText = op.avg_adr !== null ? locNum(op.avg_adr, 1, locale) : '—';
      const kdText = op.avg_kd !== null ? locNum(op.avg_kd, 2, locale) : '—';
      const ctObj = op.side_tendencies?.CT || null;
      const tObj = op.side_tendencies?.T || null;
      const mapsHtml = Array.isArray(op.favorite_maps) && op.favorite_maps.length
        ? op.favorite_maps
            .slice(0, 3)
            .map(
              (mp) =>
                `<li class="scout-map-row num">
                  <span class="dir-ltr">${esc(mp.map_label || formatMapLabel(mp.map))}</span>
                  <span class="text-muted">${esc(locDigits(mp.games, locale))}× · ${esc(mp.your_win_rate_pct !== null ? locPct(mp.your_win_rate_pct, 0, locale) : '—')}</span>
                </li>`
            )
            .join('')
        : `<li class="scout-null-row">—</li>`;

      const zones = [
        ...(op.hotspots?.top_kill_zones?.slice(0, 2).map((z) => ({ ...z, kind: 'kill' })) || []),
        ...(op.hotspots?.top_death_zones?.slice(0, 1).map((z) => ({ ...z, kind: 'death' })) || []),
      ];
      const zonesHtml = zones.length
        ? zones
            .map((z) => {
              const kindLbl = z.kind === 'kill' ? (isFa ? 'خطر' : 'Kill') : (isFa ? 'آسیب‌پذیر' : 'Death');
              return `<li class="scout-zone-row num">
                <span class="scout-zone-tag is-${z.kind}">${esc(kindLbl)}</span>
                <span class="dir-auto">${esc(z.callout)}</span>
                <span class="text-muted dir-ltr">${esc(z.map_label)} (${esc(locDigits(z.count, locale))})</span>
              </li>`;
            })
            .join('')
        : `<li class="scout-null-row">${esc(trScout(locale, 'zonesUnavailable', null, isFa ? 'نیازمند رویدادهای deep.json (—)' : 'Requires deep.json events (—)'))}</li>`;

      const tacticsHtml = Array.isArray(op.counter_tactics) && op.counter_tactics.length
        ? op.counter_tactics
            .map((tc) => `<li class="scout-tactic-item">${esc(isFa ? tc.textFa : tc.textEn)}</li>`)
            .join('')
        : `<li class="scout-tactic-item is-muted">${esc(trScout(locale, 'noStrongEdge', null, isFa ? 'برتری آماری واضحی هنوز ثبت نشده است؛ روی اجرای استاندارد و تریدهای منظم تمرکز کنید.' : 'No strong statistical skew yet — stick to disciplined defaults and trade spacing.'))}</li>`;

      return `
        <article class="scout-card" data-scout-key="${esc(op.key || '')}" data-scout-status="ready">
          <div class="scout-card__head">
            <div class="scout-card__identity">
              <strong class="tm-name dir-auto">${esc(op.name || (isFa ? 'بازیکن' : 'Player'))}</strong>
              ${idTail ? `<span class="tm-id num dir-ltr">${esc(idTail)}</span>` : ''}
            </div>
            <span class="scout-badge num">${esc(trScout(locale, 'gamesBadge', { count: locDigits(op.games_against, locale) }, isFa ? `${locDigits(op.games_against, locale)} تقابل` : `${op.games_against} games`))}</span>
          </div>

          <div class="scout-kpis num">
            <div class="scout-kpi">
              <span>${esc(trScout(locale, 'kpiYourWr', null, isFa ? 'نرخ برد شما' : 'Your WR vs'))}</span>
              <strong>${esc(wrText)}</strong>
            </div>
            <div class="scout-kpi">
              <span>${esc(trScout(locale, 'kpiOppAdr', null, isFa ? 'ADR حریف' : 'Opp ADR'))}</span>
              <strong>${esc(adrText)}</strong>
            </div>
            <div class="scout-kpi">
              <span>${esc(trScout(locale, 'kpiOppKd', null, isFa ? 'K/D حریف' : 'Opp K/D'))}</span>
              <strong>${esc(kdText)}</strong>
            </div>
            <div class="scout-kpi">
              <span>${esc(trScout(locale, 'kpiSides', null, isFa ? 'برد CT / T حریف' : 'Opp CT / T'))}</span>
              <strong class="dir-ltr">${esc(ctObj?.win_pct != null ? `${locPct(ctObj.win_pct, 0, locale)}` : '—')} / ${esc(tObj?.win_pct != null ? `${locPct(tObj.win_pct, 0, locale)}` : '—')}</strong>
            </div>
          </div>

          <div class="scout-detail-grid">
            <div class="scout-block">
              <h3 class="scout-block__title">${esc(trScout(locale, 'favMapsTitle', null, isFa ? 'مپ‌های پرتکرار' : 'Top Maps'))}</h3>
              <ul class="scout-list">${mapsHtml}</ul>
            </div>
            <div class="scout-block">
              <h3 class="scout-block__title">${esc(trScout(locale, 'zonesTitle', null, isFa ? 'نقاط تکراری حمله/دفاع' : 'Recurring Zones'))}</h3>
              <ul class="scout-list">${zonesHtml}</ul>
            </div>
          </div>

          <div class="scout-tactics">
            <h3 class="scout-block__title">${esc(trScout(locale, 'tacticsTitle', null, isFa ? 'پیشنهادهای ضد‌تاکتیک' : 'Counter-Tactics'))}</h3>
            <ul class="scout-tactic-list">${tacticsHtml}</ul>
          </div>
        </article>`;
    })
    .join('');

  return `
    <section class="tm-section scout-section" data-scouting-state="ready" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(title)}">
      ${headHtml}
      ${toolbarHtml}
      ${insufficientHtml}
      <div class="scout-grid">${cardsHtml}</div>
    </section>`;
}
