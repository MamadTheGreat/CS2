/* MatchMind CS2 Personal Matches Archive & 6-Tab Match Detail Module (v2.0)
 * Routes: /matches and /matches/:id
 * Sub-tabs: Overview | CT/T | 2D Radar | Economy & Clutches | Weapons | Match Recap
 * Strictly isolated from friendly 5v5 lobby names/data. Drive tokens stay strictly in RAM.
 */
import { post } from '../core/api.js';
import {
  getActivePlayer,
  isAuthenticated,
  restoreSession,
  signInWithGoogle,
} from '../core/auth.js';
import {
  connectPersonalDrive,
  createNewDriveRootFolder,
  deletePersonalMatch,
  getDriveAccessToken,
  getDriveState,
  linkExistingDriveFolderWithPicker,
  loadMatchesIndex,
  readPersonalDemoFileJson,
  scoreForMatch,
  subscribeDriveState,
  updatePersonalMatch,
} from '../core/drive.js';
import { getState, removeMatch, subscribe, upsertMatch } from '../core/state.js';
import {
  esc,
  fmtDate,
  fmtDigits,
  fmtNum,
  fmtPct,
  getLocale,
  lockBodyScroll,
  renderEmptyState,
  t,
  toast,
  unlockBodyScroll,
} from '../core/ui.js';
import { openChatWithPrompt, setChatRadarFocus } from '../components/chat-widget.js';
import { attachDatePicker, parseIsoYmd, toIsoYmd } from '../components/date-picker.js';

const MAP_SLUGS = {
  mirage: 'mirage',
  de_mirage: 'mirage',
  inferno: 'inferno',
  de_inferno: 'inferno',
  dust2: 'dust2',
  'dust ii': 'dust2',
  de_dust2: 'dust2',
  nuke: 'nuke',
  de_nuke: 'nuke',
  ancient: 'ancient',
  de_ancient: 'ancient',
  anubis: 'anubis',
  de_anubis: 'anubis',
  overpass: 'overpass',
  de_overpass: 'overpass',
  train: 'train',
  de_train: 'train',
  vertigo: 'vertigo',
  de_vertigo: 'vertigo',
  cache: 'cache',
  de_cache: 'cache',
};

const VALID_MAP_FILES = new Set([
  'mirage',
  'inferno',
  'dust2',
  'nuke',
  'ancient',
  'anubis',
  'overpass',
  'train',
  'vertigo',
  'cache',
]);

const DETAIL_TABS = ['overview', 'sides', 'radar', 'economy', 'weapons', 'recap'];
const DRIVE_JSON_CACHE = new Map();
let radarScriptPromise = null;

function normalizeMapSlug(rawName) {
  const cleaned = String(rawName || '').trim().toLowerCase();
  if (!cleaned) return 'mirage';
  const bare = cleaned.split('/').pop().replace(/^de_/, '').replace(/[^a-z0-9]/g, '');
  if (bare === 'dustii' || bare === 'dust2') return 'dust2';
  return MAP_SLUGS[cleaned] || MAP_SLUGS[bare] || bare || 'mirage';
}

export function getMapThumbnailUrl(mapName) {
  const slug = normalizeMapSlug(mapName);
  return VALID_MAP_FILES.has(slug) ? `/assets/maps/${slug}.webp` : '/assets/maps/mirage.webp';
}

export function formatMapLabel(rawName) {
  const slug = normalizeMapSlug(rawName);
  const labels = {
    mirage: 'Mirage',
    inferno: 'Inferno',
    dust2: 'Dust II',
    nuke: 'Nuke',
    ancient: 'Ancient',
    anubis: 'Anubis',
    overpass: 'Overpass',
    train: 'Train',
    vertigo: 'Vertigo',
    cache: 'Cache',
  };
  if (labels[slug]) return labels[slug];
  return String(rawName || 'Unknown')
    .replace(/^de_/i, '')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function normalizeModeKey(rawMode) {
  const m = String(rawMode || '').trim().toLowerCase();
  if (m === 'premier') return 'premier';
  if (m === 'faceit') return 'faceit';
  if (m === 'competitive' || m === 'comp') return 'competitive';
  return m || 'premier';
}

function modeDisplayLabel(rawMode, locale) {
  const key = normalizeModeKey(rawMode);
  if (key === 'premier') return 'Premier';
  if (key === 'faceit') return 'FACEIT';
  if (key === 'competitive') return locale === 'fa' ? 'رقابتی' : 'Competitive';
  return rawMode || '—';
}

function resultClass(result) {
  const r = String(result || '').toUpperCase();
  if (r === 'W') return 'w';
  if (r === 'L') return 'l';
  return 't';
}

function resultText(result, locale) {
  const r = String(result || '').toUpperCase();
  if (r === 'W') return locale === 'fa' ? 'برد' : 'Win';
  if (r === 'L') return locale === 'fa' ? 'باخت' : 'Loss';
  return locale === 'fa' ? 'تساوی' : 'Draw';
}

function hasDemoArchive(match) {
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
  const focusTeam = teams.find((tm) => String(tm?.team_id || '') === focusTeamId) || teams[0] || null;
  const oppTeam = teams.find((tm) => tm !== focusTeam) || teams[1] || null;

  const sideCt = fp?.side_splits?.CT || null;
  const sideT = fp?.side_splits?.T || null;
  const teamCt = focusTeam?.side_splits?.CT || null;
  const teamT = focusTeam?.side_splits?.T || null;

  const weapons = Array.isArray(fp?.weapon_stats?.weapons) ? fp.weapon_stats.weapons : [];
  const utility = fp?.utility_summary || null;

  const teamTac = Array.isArray(overviewDoc?.tactical_metrics?.by_team)
    ? overviewDoc.tactical_metrics.by_team.find((x) => !focusTeamId || String(x.team_id || '') === focusTeamId) ||
      overviewDoc.tactical_metrics.by_team[0]
    : null;
  const clutches = fp?.tactical_metrics?.clutches || teamTac?.clutches || null;

  const teamEcon = Array.isArray(overviewDoc?.economy_breakdown?.by_team)
    ? overviewDoc.economy_breakdown.by_team.find((x) => !focusTeamId || String(x.team_id || '') === focusTeamId) ||
      overviewDoc.economy_breakdown.by_team[0]
    : null;

  const turningPoints = Array.isArray(overviewDoc?.tactical_metrics?.turning_points)
    ? overviewDoc.tactical_metrics.turning_points
    : [];
  const rounds = Array.isArray(overviewDoc?.rounds)
    ? overviewDoc.rounds.filter((r) => r && !r.is_knife_round)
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

function ensureRadarScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.CS2RadarMap) return Promise.resolve(window.CS2RadarMap);
  if (radarScriptPromise) return radarScriptPromise;

  radarScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-cs2-radar-script]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.CS2RadarMap || null), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load radar engine')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = '/radar-map.js';
    script.defer = true;
    script.setAttribute('data-cs2-radar-script', '1');
    script.onload = () => resolve(window.CS2RadarMap || null);
    script.onerror = () => {
      radarScriptPromise = null;
      reject(new Error('Failed to load radar engine'));
    };
    document.head.appendChild(script);
  });

  return radarScriptPromise;
}

async function copyTextSafe(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

export function renderArchiveHtml(localState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const matches = Array.isArray(localState.matches) ? localState.matches : [];
  const filters = localState.filters || { map: 'all', mode: 'all', query: '', sort: 'newest' };
  const filtered = filterAndSortMatches(matches, filters);

  const uniqueMaps = [...new Set(matches.map((m) => normalizeMapSlug(m?.mapName)).filter(Boolean))].sort();
  const totalCount = filtered.length;
  const wins = filtered.filter((m) => String(m.result || '').toUpperCase() === 'W').length;
  const winPct = totalCount ? (wins / totalCount) * 100 : 0;
  const sumK = filtered.reduce((acc, m) => acc + Number(m.stats?.kills || 0), 0);
  const sumD = filtered.reduce((acc, m) => acc + Number(m.stats?.deaths || 0), 0);
  const avgKd = totalCount ? sumK / Math.max(1, sumD) : 0;
  const avgAdr = totalCount
    ? filtered.reduce((acc, m) => acc + Number(m.stats?.adr || 0), 0) / totalCount
    : 0;

  const modes = [
    ['all', isFa ? 'همه' : 'All'],
    ['premier', 'Premier'],
    ['faceit', 'FACEIT'],
    ['competitive', isFa ? 'رقابتی' : 'Competitive'],
  ];

  const ds = getDriveState();
  const driveNotice =
    !localState.driveConnected && !matches.length
      ? `
        <div class="match-banner">
          <div class="match-banner__body">
            <strong class="text-sm">${esc(isFa ? 'برای بارگذاری آرشیو مسابقات گوگل درایو را وصل کنید' : 'Connect Google Drive to load your personal match archive')}</strong>
            <span class="text-xs text-secondary">${esc(isFa ? 'توکن Google Drive فقط در حافظهٔ موقت (RAM) نگه داشته می‌شود و اطلاعات در CS2 Data شما می‌ماند.' : 'Your Drive token stays strictly in RAM and all matches live inside your own CS2 Data folder.')}</span>
          </div>
          <button type="button" class="btn btn--primary btn--sm" data-matches-action="connect-drive">${esc(isFa ? 'اتصال Drive' : 'Connect Drive')}</button>
        </div>`
      : localState.driveConnected && !matches.length && (ds?.needsFolderLink || ds?.rootFolderMissing)
        ? `
        <div class="match-banner">
          <div class="match-banner__body">
            <strong class="text-sm">${esc(
              ds?.needsFolderLink
                ? isFa ? 'پوشهٔ قبلی CS2 Data نیاز به اتصال مجدد دارد' : 'Reconnect your existing CS2 Data folder'
                : isFa ? 'پوشهٔ CS2 Data هنوز متصل نشده است' : 'Link or create your CS2 Data folder'
            )}</strong>
            <span class="text-xs text-secondary">${esc(
              ds?.needsFolderLink
                ? isFa ? 'برای جلوگیری از ساخت پوشهٔ تکراری، پوشهٔ قبلی را از درایو انتخاب کنید.' : 'Pick your previous folder directly to restore matches without creating a duplicate.'
                : isFa ? 'اگر از قبل پوشه‌ای دارید آن را انتخاب کنید، وگرنه پوشهٔ جدید بسازید.' : 'Pick an existing folder from Google Drive or create a new one.'
            )}</span>
          </div>
          <div class="settings-row">
            <button type="button" class="btn btn--primary btn--sm" data-matches-action="pick-drive-folder">${esc(isFa ? 'انتخاب پوشهٔ قبلی' : 'Pick Folder')}</button>
            <button type="button" class="btn btn--outline btn--sm" data-matches-action="create-drive-folder">${esc(isFa ? 'ساخت پوشهٔ جدید' : 'Create Folder')}</button>
          </div>
        </div>`
        : '';

  const tableRows = filtered
    .map((m) => {
      const id = encodeURIComponent(String(m.id || ''));
      const mapLabel = formatMapLabel(m.mapName);
      const rc = resultClass(m.result);
      const k = Number(m.stats?.kills || 0);
      const d = Number(m.stats?.deaths || 0);
      const a = Number(m.stats?.assists || 0);
      const adr = Number(m.stats?.adr || 0);
      const hs = Number(m.stats?.hs || 0);
      const kd = k / Math.max(1, d);
      const demo = hasDemoArchive(m);
      const customTitle = String(m.title || '').trim();
      return `
        <tr class="matches-row" data-match-href="/matches/${id}" tabindex="0" role="link">
          <td>
            <div class="matches-map-cell">
              <img class="matches-map-thumb" src="${esc(getMapThumbnailUrl(m.mapName))}" alt="" width="52" height="29" loading="lazy">
              <div class="matches-map-meta">
                ${
                  customTitle
                    ? `<a class="matches-map-name" href="/matches/${id}" data-nav-link>${esc(customTitle)}</a>
                       <span class="matches-map-date"><span class="dir-ltr">${esc(mapLabel)}</span> · ${esc(m.date ? fmtDate(m.date) : '—')}</span>`
                    : `<a class="matches-map-name" href="/matches/${id}" data-nav-link><span class="dir-ltr">${esc(mapLabel)}</span></a>
                       <span class="matches-map-date">${esc(m.date ? fmtDate(m.date) : '—')}</span>`
                }
              </div>
            </div>
          </td>
          <td>${esc(modeDisplayLabel(m.mode, locale))}</td>
          <td><span class="matches-result-dot matches-result-dot--${rc}">${esc(resultText(m.result, locale))}</span></td>
          <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(`${m.team1Score ?? 0}:${m.team2Score ?? 0}`))}</span></td>
          <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(`${k}/${d}/${a}`))}</span></td>
          <td class="col-num">${esc(fmtNum(kd, 2))}</td>
          <td class="col-num">${esc(fmtNum(adr, 0))}</td>
          <td class="col-num">${esc(fmtPct(hs, 0))}</td>
          <td class="col-num"><span class="matches-demo-tag${demo ? '' : ' matches-demo-tag--none'}">${esc(demo ? 'DEMO' : '—')}</span></td>
        </tr>`;
    })
    .join('');

  const mobileCards = filtered
    .map((m) => {
      const id = encodeURIComponent(String(m.id || ''));
      const mapLabel = formatMapLabel(m.mapName);
      const rc = resultClass(m.result);
      const k = Number(m.stats?.kills || 0);
      const d = Number(m.stats?.deaths || 0);
      const a = Number(m.stats?.assists || 0);
      const adr = Number(m.stats?.adr || 0);
      const hs = Number(m.stats?.hs || 0);
      const kd = k / Math.max(1, d);
      const customTitle = String(m.title || '').trim();
      return `
        <a class="matches-mob-card" href="/matches/${id}" data-nav-link>
          <div class="matches-mob-card__top">
            <div class="matches-map-cell">
              <img class="matches-map-thumb" src="${esc(getMapThumbnailUrl(m.mapName))}" alt="" width="52" height="29" loading="lazy">
              <div class="matches-map-meta">
                <strong class="matches-map-name">${esc(customTitle || mapLabel)}</strong>
                <span class="matches-map-date">${customTitle ? `<span class="dir-ltr">${esc(mapLabel)}</span> · ` : ''}${esc(modeDisplayLabel(m.mode, locale))} · ${esc(m.date ? fmtDate(m.date) : '—')}</span>
              </div>
            </div>
            <span class="matches-result-dot matches-result-dot--${rc}"><span class="dir-ltr">${esc(fmtDigits(`${m.team1Score ?? 0}:${m.team2Score ?? 0}`))}</span></span>
          </div>
          <div class="matches-mob-card__stats">
            <div><span>K/D/A</span>${esc(fmtDigits(`${k}/${d}/${a}`))}</div>
            <div><span>K/D</span>${esc(fmtNum(kd, 2))}</div>
            <div><span>ADR</span>${esc(fmtNum(adr, 0))}</div>
            <div><span>HS%</span>${esc(fmtPct(hs, 0))}</div>
          </div>
        </a>`;
    })
    .join('');

  const emptyHtml = !matches.length
    ? renderEmptyState({
        title: isFa ? 'هنوز مسابقه‌ای ثبت نشده است' : 'No matches saved yet',
        description: isFa
          ? 'اولین فایل دمو (.dem یا .dem.bz2) را آپلود کنید تا رادار ۲بعدی، آمار CT/T و گزارش بازی فعال شوند.'
          : 'Upload your first .dem or .dem.bz2 replay to unlock the 2D radar, CT/T splits, and Discord match recaps.',
        ctaLabel: isFa ? 'آپلود دمو' : 'Upload Demo',
        ctaHref: '/upload',
        imgSrc: '/assets/personal-empty.webp',
      })
    : renderEmptyState({
        title: isFa ? 'مسابقه‌ای با این فیلتر پیدا نشد' : 'No matches match these filters',
        description: isFa
          ? 'فیلتر مپ، مود یا عبارت جستجو را تغییر دهید.'
          : 'Try clearing your map, mode, or search filter.',
        ctaLabel: isFa ? 'پاک‌کردن فیلترها' : 'Reset Filters',
        ctaAction: 'matches-reset-filters',
      });

  return `
    <div class="matches-page">
      <header class="matches-head">
        <div>
          <h1 class="matches-head__title">${esc(t('nav.matches', {}, isFa ? 'مسابقات' : 'Matches'))}</h1>
          <p class="matches-head__sub">${esc(isFa ? 'آرشیو شخصی بازی‌ها با فیلتر مپ و مود، تحلیل ۶ زیرتبی و رادار ۲بعدی.' : 'Your filterable personal match archive with 6-tab demo analysis and 2D radar.')}</p>
        </div>
        <div class="matches-head__actions">
          <a class="btn btn--primary btn--sm" href="/upload" data-nav-link>${esc(isFa ? 'آپلود دمو' : 'Upload Demo')}</a>
        </div>
      </header>

      ${driveNotice}

      <section class="matches-summary-strip" aria-label="${esc(isFa ? 'خلاصه مسابقات' : 'Archive summary')}">
        <div class="matches-stat-card">
          <span class="matches-stat-card__label">${esc(isFa ? 'تعداد بازی' : 'Matches')}</span>
          <strong class="matches-stat-card__value">${esc(fmtDigits(totalCount))}</strong>
        </div>
        <div class="matches-stat-card">
          <span class="matches-stat-card__label">${esc(isFa ? 'نرخ برد' : 'Win Rate')}</span>
          <strong class="matches-stat-card__value">${esc(totalCount ? fmtPct(winPct, 1) : '—')}</strong>
        </div>
        <div class="matches-stat-card">
          <span class="matches-stat-card__label">${esc(isFa ? 'میانگین K/D' : 'Avg K/D')}</span>
          <strong class="matches-stat-card__value">${esc(totalCount ? fmtNum(avgKd, 2) : '—')}</strong>
        </div>
        <div class="matches-stat-card">
          <span class="matches-stat-card__label">${esc(isFa ? 'میانگین ADR' : 'Avg ADR')}</span>
          <strong class="matches-stat-card__value">${esc(totalCount ? fmtNum(avgAdr, 1) : '—')}</strong>
        </div>
      </section>

      <section class="matches-filters" aria-label="${esc(isFa ? 'فیلتر مسابقات' : 'Match filters')}">
        <div class="matches-mode-seg" role="group" aria-label="${esc(isFa ? 'فیلتر مود' : 'Mode filter')}">
          ${modes
            .map(
              ([key, label]) =>
                `<button type="button" class="matches-mode-btn${filters.mode === key ? ' is-active' : ''}" data-filter-mode="${key}">${esc(label)}</button>`
            )
            .join('')}
        </div>
        <div class="matches-filter-controls">
          <select class="select" data-filter-map aria-label="${esc(isFa ? 'فیلتر مپ' : 'Map filter')}">
            <option value="all"${filters.map === 'all' ? ' selected' : ''}>${esc(isFa ? 'همهٔ مپ‌ها' : 'All Maps')}</option>
            ${uniqueMaps
              .map(
                (slug) =>
                  `<option value="${esc(slug)}"${filters.map === slug ? ' selected' : ''}>${esc(formatMapLabel(slug))}</option>`
              )
              .join('')}
          </select>
          <select class="select" data-filter-sort aria-label="${esc(isFa ? 'مرتب‌سازی' : 'Sort matches')}">
            <option value="newest"${filters.sort === 'newest' ? ' selected' : ''}>${esc(isFa ? 'جدیدترین' : 'Newest')}</option>
            <option value="oldest"${filters.sort === 'oldest' ? ' selected' : ''}>${esc(isFa ? 'قدیمی‌ترین' : 'Oldest')}</option>
            <option value="score"${filters.sort === 'score' ? ' selected' : ''}>${esc(isFa ? 'بالاترین نمره' : 'Best Score')}</option>
            <option value="adr"${filters.sort === 'adr' ? ' selected' : ''}>${esc(isFa ? 'بالاترین ADR' : 'Highest ADR')}</option>
            <option value="kd"${filters.sort === 'kd' ? ' selected' : ''}>${esc(isFa ? 'بالاترین K/D' : 'Highest K/D')}</option>
          </select>
          <input class="input matches-search" type="search" value="${esc(filters.query || '')}" data-filter-query placeholder="${esc(isFa ? 'جستجو مپ یا یادداشت...' : 'Search map or note...')}" aria-label="${esc(isFa ? 'جستجوی مسابقه' : 'Search matches')}">
        </div>
      </section>

      <div id="matches-history-box">
      ${
        filtered.length
          ? `
            <div class="matches-table-card">
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>${esc(isFa ? 'مپ' : 'Map')}</th>
                      <th>${esc(isFa ? 'مود' : 'Mode')}</th>
                      <th>${esc(isFa ? 'نتیجه' : 'Result')}</th>
                      <th class="col-num">${esc(isFa ? 'امتیاز' : 'Score')}</th>
                      <th class="col-num">K/D/A</th>
                      <th class="col-num">K/D</th>
                      <th class="col-num">ADR</th>
                      <th class="col-num">HS%</th>
                      <th class="col-num">Demo</th>
                    </tr>
                  </thead>
                  <tbody>${tableRows}</tbody>
                </table>
              </div>
            </div>
            <div class="matches-mobile-list">${mobileCards}</div>`
          : emptyHtml
      }
      </div>
    </div>`;
}

function renderSideMetricCard(title, sideData, accentCls, isFa) {
  if (!sideData) {
    return `
      <article class="match-side-card ${accentCls}">
        <div class="match-side-card__head">
          <h3 class="match-side-card__title">${esc(title)}</h3>
        </div>
        <p class="text-xs text-muted">${esc(isFa ? 'دادهٔ ساید در این فایل دمو موجود نیست.' : 'Side split data is unavailable for this match.')}</p>
      </article>`;
  }
  const roundsWon = sideData.rounds_won ?? sideData.roundsWon ?? 0;
  const roundsPlayed = sideData.rounds_played ?? sideData.rounds ?? 0;
  const winPct = sideData.win_pct ?? (roundsPlayed > 0 ? (roundsWon / roundsPlayed) * 100 : null);
  return `
    <article class="match-side-card ${accentCls}">
      <div class="match-side-card__head">
        <h3 class="match-side-card__title">${esc(title)}</h3>
        <span class="font-mono text-sm">${esc(fmtDigits(`${roundsWon}/${roundsPlayed}`))}</span>
      </div>
      <div class="match-kv-grid">
        <div class="match-kv"><span>${esc(isFa ? 'نرخ برد' : 'Win %')}</span><b>${esc(winPct == null ? '—' : fmtPct(winPct, 1))}</b></div>
        ${
          sideData.kills != null || sideData.deaths != null
            ? `<div class="match-kv"><span>K / D</span><b>${esc(fmtDigits(`${sideData.kills ?? 0} / ${sideData.deaths ?? 0}`))}</b></div>
               <div class="match-kv"><span>K/D Ratio</span><b>${esc(sideData.kd_ratio == null ? '—' : fmtNum(sideData.kd_ratio, 2))}</b></div>
               <div class="match-kv"><span>ADR</span><b>${esc(sideData.adr == null ? '—' : fmtNum(sideData.adr, 1))}</b></div>
               <div class="match-kv"><span>KAST</span><b>${esc(sideData.kast_pct == null ? '—' : fmtPct(sideData.kast_pct, 1))}</b></div>
               <div class="match-kv"><span>Opening</span><b>${esc(fmtDigits(`${sideData.opening_kills ?? 0} / ${sideData.opening_deaths ?? 0}`))}</b></div>`
            : `<div class="match-kv"><span>${esc(isFa ? 'ریتیک‌ها' : 'Retakes Won')}</span><b>${esc(fmtDigits(sideData.retakes_won ?? 0))}</b></div>
               <div class="match-kv"><span>${esc(isFa ? 'پست‌پلنت' : 'Post-Plant')}</span><b>${esc(fmtDigits(sideData.post_plant_rounds_won ?? 0))}</b></div>
               <div class="match-kv"><span>${esc(isFa ? 'راند آغازین' : 'Opening Won')}</span><b>${esc(fmtDigits(sideData.opening_rounds_won ?? 0))}</b></div>`
        }
      </div>
    </article>`;
}

function renderDetailTabBody(localState, match, metrics, locale) {
  const isFa = locale === 'fa';
  const tab = localState.activeTab || 'overview';
  const hasDemo = hasDemoArchive(match);

  if (tab === 'overview') {
    const tpByRound = new Map(metrics.turningPoints.map((tp) => [Number(tp.round_number), tp]));
    const roundsHtml = metrics.rounds.length
      ? `
        <section class="card stack stack--sm">
          <div class="cluster" style="justify-content:space-between;flex-wrap:wrap;gap:6px">
            <h2 class="text-sm">${esc(isFa ? 'روند راندها' : 'Round Timeline')}</h2>
            <span class="text-2xs text-muted">${esc(isFa ? 'آبی: CT · کهربایی: T · کادر سبز: نقطهٔ عطف (کلیک کنید)' : 'Sky: CT · Amber: T · Lime ring: Turning Point (click for details)')}</span>
          </div>
          <div class="match-rounds-strip">
            ${metrics.rounds
              .map((r) => {
                const rNum = Number(r.round_number);
                const side = String(r.winner_side || '').toLowerCase();
                const sideCls = side === 'ct' ? 'is-ct' : side === 't' ? 'is-t' : '';
                const tpObj = tpByRound.get(rNum) || (r.is_turning_point ? {
                  round_number: rNum,
                  winner_side: r.winner_side,
                  reason: r.turning_point_reason,
                  swing_score: r.turning_point_score,
                  bomb_plant_callout: r.bomb_plant_callout,
                } : null);
                if (tpObj) {
                  const reasonTip = formatTurningPointReason(tpObj.reason, locale);
                  return `<button type="button" class="match-rnd-cell ${sideCls} is-tp" data-tp-round="${rNum}" title="${esc(isFa ? `راند ${fmtDigits(rNum)} · ${reasonTip}` : `R${rNum} · ${reasonTip}`)}" aria-label="${esc(isFa ? `توضیح نقطه عطف راند ${fmtDigits(rNum)}` : `Turning point details for Round ${rNum}`)}">${esc(fmtDigits(rNum))}</button>`;
                }
                return `<div class="match-rnd-cell ${sideCls}" title="R${esc(r.round_number)} · ${esc(r.winner_side || '')}">${esc(fmtDigits(rNum))}</div>`;
              })
              .join('')}
          </div>
        </section>`
      : '';

    const sbSort = localState.sbSort || { key: 'score', dir: 'desc' };
    const sbData = computeScoreboardRows(metrics.scoreboard, metrics.focusPlayer, metrics.rounds?.length || 0);
    const sortedSb = sortScoreboardRows(sbData, sbSort);
    const sbCols = [
      { key: 'name', label: isFa ? 'بازیکن' : 'Player', isNum: false },
      { key: 'score', label: isFa ? 'نمره' : 'Score', isNum: true },
      { key: 'kills', label: 'K', isNum: true },
      { key: 'deaths', label: 'D', isNum: true },
      { key: 'assists', label: 'A', isNum: true },
      { key: 'adr', label: 'ADR', isNum: true },
      { key: 'hs', label: 'HS%', isNum: true },
    ];
    const sbRows = sortedSb.length
      ? `
        <section class="card stack stack--sm">
          <div class="sb-head-row">
            <h2 class="text-sm">${esc(isFa ? 'اسکوربورد کامل دمو' : 'Full Demo Scoreboard')}</h2>
            <span class="text-2xs text-muted">${esc(isFa ? 'برای مرتب‌سازی روی عنوان هر ستون کلیک کنید' : 'Click any column header to sort')}</span>
          </div>
          <div class="table-wrap">
            <table class="data-table data-table--sortable">
              <thead>
                <tr>
                  ${sbCols
                    .map((col) => {
                      const active = sbSort.key === col.key;
                      const ariaSort = active ? (sbSort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
                      const arrow = active ? (sbSort.dir === 'asc' ? '↑' : '↓') : '⇅';
                      return `<th class="${col.isNum ? 'col-num' : ''}" aria-sort="${ariaSort}">
                        <button type="button" class="sb-sort-btn${active ? ' is-active' : ''}" data-sb-sort="${col.key}">
                          <span>${esc(col.label)}</span>
                          <span class="sb-sort-arrow" aria-hidden="true">${arrow}</span>
                        </button>
                      </th>`;
                    })
                    .join('')}
                </tr>
              </thead>
              <tbody>
                ${sortedSb
                  .map(
                    (row) => `<tr class="${row.isFocus ? 'match-row--focus' : ''}">
                      <td><strong class="dir-ltr">${esc(row.name)}</strong></td>
                      <td class="col-num"><span class="dir-ltr sb-score-val">${esc(fmtNum(row.score, 1))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(row.kills))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(row.deaths))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(row.assists))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtNum(row.adr, 1))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtPct(row.hs, 0))}</span></td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>`
      : '';

    return `
      <section class="match-kpi-grid">
        <div class="match-kpi">
          <span class="match-kpi__label">K / D / A</span>
          <strong class="match-kpi__val dir-ltr">${esc(fmtDigits(`${metrics.kills}/${metrics.deaths}/${metrics.assists}`))}</strong>
          <span class="match-kpi__sub">K/D ${esc(fmtNum(metrics.kd, 2))}</span>
        </div>
        <div class="match-kpi">
          <span class="match-kpi__label">ADR</span>
          <strong class="match-kpi__val">${esc(fmtNum(metrics.adr, 1))}</strong>
          <span class="match-kpi__sub">${esc(isFa ? 'میانگین دمیج راند' : 'Avg damage / round')}</span>
        </div>
        <div class="match-kpi">
          <span class="match-kpi__label">HS%</span>
          <strong class="match-kpi__val">${esc(fmtPct(metrics.hs, 0))}</strong>
          <span class="match-kpi__sub">${esc(isFa ? 'درصد هدشات' : 'Headshot ratio')}</span>
        </div>
        <div class="match-kpi">
          <span class="match-kpi__label">${esc(isFa ? 'نمرهٔ کل' : 'Impact Score')}</span>
          <strong class="match-kpi__val">${esc(fmtNum(metrics.score10, 2))}</strong>
          <span class="match-kpi__sub">${esc(fmtDigits(`MVP ${metrics.mvp} · EF ${metrics.ef} · UD ${metrics.ud}`))}</span>
        </div>
      </section>
      ${match.note ? `<section class="card"><p class="text-sm text-secondary">${esc(match.note)}</p></section>` : ''}
      ${roundsHtml}
      ${sbRows}
    `;
  }

  if (tab === 'sides') {
    if (!localState.overviewDoc && !hasDemo) {
      return renderEmptyState({
        title: isFa ? 'تحلیل CT/T فقط برای بازی‌های دارای دمو است' : 'CT/T splits require a parsed demo',
        description: isFa
          ? 'برای مشاهدهٔ آمار مجزای دفاع و حمله، فایل دمو را از صفحهٔ آپلود وارد کنید.'
          : 'Upload a .dem or .dem.bz2 file to unlock per-side CT/T performance splits.',
        ctaLabel: isFa ? 'آپلود دمو' : 'Upload Demo',
        ctaHref: '/upload',
      });
    }
    return `
      <div class="match-two-col">
        ${renderSideMetricCard(isFa ? 'عملکرد فردی — CT' : 'Player — CT Side', metrics.sideCt, 'match-side-card--ct', isFa)}
        ${renderSideMetricCard(isFa ? 'عملکرد فردی — T' : 'Player — T Side', metrics.sideT, 'match-side-card--t', isFa)}
      </div>
      ${
        metrics.teamCt || metrics.teamT
          ? `<div class="match-two-col">
              ${renderSideMetricCard(isFa ? 'نتیجه تیم — CT' : 'Team — CT Side', metrics.teamCt, 'match-side-card--ct', isFa)}
              ${renderSideMetricCard(isFa ? 'نتیجه تیم — T' : 'Team — T Side', metrics.teamT, 'match-side-card--t', isFa)}
            </div>`
          : ''
      }
    `;
  }

  if (tab === 'radar') {
    if (!localState.overviewDoc && !localState.deepDoc) {
      return renderEmptyState({
        title: isFa ? 'رادار ۲بعدی در دسترس نیست' : '2D Radar data unavailable',
        description: hasDemo
          ? isFa
            ? 'برای بارگذاری نقاط رادار از CS2 Data، ابتدا Google Drive را وصل کنید.'
            : 'Connect Google Drive to load your demo coordinates from CS2 Data.'
          : isFa
            ? 'این مسابقه فقط با اسکوربورد ثبت شده و مختصات رادار ندارد.'
            : 'This match is scoreboard-only and has no demo radar coordinates.',
        ctaLabel: hasDemo ? (isFa ? 'اتصال Drive' : 'Connect Drive') : isFa ? 'آپلود دمو' : 'Upload Demo',
        ctaAction: hasDemo ? 'connect-drive' : undefined,
        ctaHref: hasDemo ? undefined : '/upload',
      });
    }
    return `
      <section class="card stack stack--sm">
        <div class="cluster" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div>
            <h2 class="text-sm">${esc(isFa ? 'رادار تاکتیکی ۲بعدی' : '2D Tactical Radar')}</h2>
            <p class="text-xs text-muted">${esc(isFa ? 'روی هر زون کلیک کنید تا آمار و دکمهٔ Ask Coach About Zone فعال شود.' : 'Select any callout zone to inspect stats and ask the AI Coach about that zone.')}</p>
          </div>
          <button type="button" class="btn btn--accent-outline btn--sm" data-matches-action="ask-selected-zone">${esc(isFa ? 'پرسش از مربی دربارهٔ زون' : 'Ask Coach About Zone')}</button>
        </div>
        <div id="match-radar-host">${localState.radarLoading ? `<div class="skeleton" style="height:360px;width:100%"></div>` : ''}</div>
      </section>
    `;
  }

  if (tab === 'economy') {
    const econCats = metrics.teamEcon?.categories || {};
    const buyRows = [
      ['pistol', isFa ? 'راند پیستول' : 'Pistol'],
      ['eco', isFa ? 'اکو' : 'Eco'],
      ['force', isFa ? 'فورس' : 'Force Buy'],
      ['half_buy', isFa ? 'نیمه‌بای' : 'Half Buy'],
      ['full_buy', isFa ? 'فول‌بای' : 'Full Buy'],
    ]
      .map(([k, lbl]) => {
        const c = econCats[k] || {};
        return `<tr>
          <td><strong>${esc(lbl)}</strong></td>
          <td class="col-num">${esc(fmtDigits(c.rounds ?? 0))}</td>
          <td class="col-num">${esc(fmtDigits(c.wins ?? 0))}</td>
          <td class="col-num">${esc(c.win_pct == null ? '—' : fmtPct(c.win_pct, 1))}</td>
          <td class="col-num"><span class="dir-ltr">${esc(c.avg_equipment_value == null ? '—' : `$${Number(c.avg_equipment_value).toLocaleString()}`)}</span></td>
        </tr>`;
      })
      .join('');

    const c1 = metrics.clutches?.['1v1'] || {};
    const c2 = metrics.clutches?.['1v2'] || {};
    const c3 = metrics.clutches?.['1v3_plus'] || {};

    const tpHtml = metrics.turningPoints.length
      ? metrics.turningPoints
          .map(
            (tp) => {
              const rObj = (metrics.rounds || []).find((r) => Number(r.round_number) === Number(tp.round_number)) || null;
              const safePlantCallout = tp.bomb_plant_callout && typeof window !== 'undefined' && window.CS2RadarMap?.resolveBombPlantCallout
                ? (window.CS2RadarMap.resolveBombPlantCallout(match?.mapName || '', {
                    ...(tp.bomb_plant_radar_position || rObj?.bomb_plant_radar_position || {}),
                    area_callout: tp.bomb_plant_callout,
                  }) || tp.bomb_plant_callout)
                : tp.bomb_plant_callout;
              return `
              <div class="match-tp-item">
                <div class="match-tp-item__body">
                  <strong class="text-sm">${esc(isFa ? `راند ${fmtDigits(tp.round_number)}` : `Round ${tp.round_number}`)}${tp.winner_side ? ` · ${esc(tp.winner_side)}` : ''}${safePlantCallout ? ` · ${esc(safePlantCallout)}` : ''}</strong>
                  <span class="text-xs text-secondary">${esc(formatTurningPointReason(tp.reason, locale))}</span>
                </div>
                ${tp.swing_score != null ? `<span class="match-tp-item__meta">${esc(isFa ? 'تأثیر' : 'Swing')} ${esc(fmtNum(tp.swing_score, 1))}</span>` : ''}
              </div>`;
            }
          )
          .join('')
      : `<p class="text-xs text-muted">${esc(isFa ? 'نقطهٔ عطفی برای این مسابقه ثبت نشده است.' : 'No turning points recorded for this match.')}</p>`;

    return `
      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'کلاچ‌ها' : 'Clutch Breakdown')}</h2>
        <div class="match-clutch-grid">
          <div class="match-kv"><span>1v1</span><b>${esc(fmtDigits(`${c1.wins ?? 0}/${c1.attempts ?? 0}`))}</b></div>
          <div class="match-kv"><span>1v2</span><b>${esc(fmtDigits(`${c2.wins ?? 0}/${c2.attempts ?? 0}`))}</b></div>
          <div class="match-kv"><span>1v3+</span><b>${esc(fmtDigits(`${c3.wins ?? 0}/${c3.attempts ?? 0}`))}</b></div>
        </div>
        ${
          metrics.clutches
            ? `<p class="text-xs text-secondary">${esc(isFa ? 'مجموع کلاچ‌ها:' : 'Total clutches:')} <strong class="font-mono">${esc(fmtDigits(`${metrics.clutches.wins ?? 0}/${metrics.clutches.attempts ?? 0}`))}</strong> (${esc(metrics.clutches.win_pct == null ? '—' : fmtPct(metrics.clutches.win_pct, 1))})</p>`
            : `<p class="text-xs text-muted">${esc(isFa ? 'آمار دقیق کلاچ برای این بازی موجود نیست.' : 'Detailed clutch stats are unavailable for this match.')}</p>`
        }
      </section>

      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'اکونومی بر اساس نوع خرید' : 'Economy by Buy Type')}</h2>
        ${
          metrics.teamEcon
            ? `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>${esc(isFa ? 'نوع خرید' : 'Buy Type')}</th>
                      <th class="col-num">${esc(isFa ? 'راند' : 'Rounds')}</th>
                      <th class="col-num">${esc(isFa ? 'برد' : 'Wins')}</th>
                      <th class="col-num">${esc(isFa ? 'نرخ برد' : 'Win %')}</th>
                      <th class="col-num">${esc(isFa ? 'ارزش میانگین' : 'Avg Equip')}</th>
                    </tr>
                  </thead>
                  <tbody>${buyRows}</tbody>
                </table>
              </div>`
            : `<p class="text-xs text-muted">${esc(isFa ? 'دادهٔ اکونومی راندبه‌راند برای این مسابقه استخراج نشده است.' : 'Round-by-round economy data is not available for this match.')}</p>`
        }
      </section>

      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'راندهای سرنوشت‌ساز' : 'Turning Points')}</h2>
        <div class="match-tp-list">${tpHtml}</div>
      </section>
    `;
  }

  if (tab === 'weapons') {
    const wepRows = metrics.weapons.length
      ? metrics.weapons
          .map(
            (w) => `<tr>
              <td><strong class="dir-ltr">${esc(w.display_name || w.weapon_id || '—')}</strong></td>
              <td class="col-num">${esc(fmtDigits(w.kills ?? 0))}</td>
              <td class="col-num">${esc(w.headshot_pct == null ? '—' : fmtPct(w.headshot_pct, 1))}</td>
              <td class="col-num">${esc(fmtDigits(w.damage_dealt ?? 0))}</td>
              <td class="col-num"><span class="dir-ltr">${esc(w.shots == null ? '—' : fmtDigits(isFa ? `${w.shots} / ${w.hits ?? 0}` : `${w.hits ?? 0} / ${w.shots}`))}</span></td>
              <td class="col-num">${esc(w.accuracy_proxy_pct == null ? '—' : fmtPct(w.accuracy_proxy_pct, 1))}</td>
            </tr>`
          )
          .join('')
      : '';

    const util = metrics.utility?.throws || {};
    const smokeThrows = util.smokegrenade ?? util.smoke ?? util.smokes ?? 0;
    const flashThrows = util.flashbang ?? util.flash ?? util.flashes ?? 0;
    const molotovThrows = util.molotov_inc ?? util.molotov ?? util.incendiary ?? util.fire ?? 0;
    const heThrows = util.hegrenade ?? util.he ?? 0;
    const enemyFlashed = metrics.ef || metrics.utility?.enemy_blinds || metrics.utility?.effective_blinds || 0;
    const utilDamage = metrics.ud || metrics.utility?.total_utility_damage || 0;

    return `
      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'تفکیک سلاح‌ها' : 'Weapons Breakdown')}</h2>
        ${
          wepRows
            ? `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>${esc(isFa ? 'سلاح' : 'Weapon')}</th>
                      <th class="col-num">${esc(isFa ? 'کیل' : 'Kills')}</th>
                      <th class="col-num">HS%</th>
                      <th class="col-num">${esc(isFa ? 'دمیج' : 'Damage')}</th>
                      <th class="col-num">${esc(isFa ? 'اصابت / شلیک' : 'Hits/Shots')}</th>
                      <th class="col-num">${esc(isFa ? 'دقت' : 'Accuracy')}</th>
                    </tr>
                  </thead>
                  <tbody>${wepRows}</tbody>
                </table>
              </div>`
            : `<p class="text-xs text-muted">${esc(isFa ? 'آمار تفکیکی سلاح در این دمو ثبت نشده است.' : 'Per-weapon stats are unavailable for this match.')}</p>`
        }
      </section>

      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'یوتیلیتی' : 'Utility Summary')}</h2>
        <div class="match-kv-grid">
          <div class="match-kv"><span>${esc(isFa ? 'اسموک' : 'Smokes')}</span><b>${esc(fmtDigits(smokeThrows))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'فلش' : 'Flashes')}</span><b>${esc(fmtDigits(flashThrows))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'مولوتف/آتش' : 'Molotov / Incendiary')}</span><b>${esc(fmtDigits(molotovThrows))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'نارنجک HE' : 'HE Grenades')}</span><b>${esc(fmtDigits(heThrows))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'دشمن فلش‌شده' : 'Enemies Flashed')}</span><b>${esc(fmtDigits(enemyFlashed))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'دمیج یوتیلیتی' : 'Utility Damage')}</span><b>${esc(fmtDigits(utilDamage))}</b></div>
        </div>
      </section>
    `;
  }

  // tab === 'recap'
  const recap = localState.recap || buildLocalFallbackRecap(match, locale);
  const tpList = Array.isArray(recap.turningPoints) ? recap.turningPoints : [];
  return `
    <section class="card stack stack--sm">
      <div class="cluster" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div>
          <h2 class="text-sm">${esc(isFa ? 'کارت خلاصه بازی و خروجی دیسکورد' : 'Match Recap & Discord Copy')}</h2>
          <p class="text-xs text-muted">${esc(isFa ? 'این متن با فرمت Markdown فقط برای کپی و ارسال دستی در دیسکورد است (جایی منتشر نمی‌شود و سهمیه AI مصرف نمی‌کند).' : 'Ready-to-paste Discord Markdown template (private until you copy it — zero Gemini quota used).')}</p>
        </div>
        <div class="cluster">
          <button type="button" class="btn btn--outline btn--sm" data-matches-action="refresh-recap" ${localState.recapLoading ? 'disabled' : ''}>${esc(isFa ? 'به‌روزرسانی' : 'Refresh')}</button>
          <button type="button" class="btn btn--primary btn--sm" data-matches-action="copy-discord">${esc(isFa ? 'کپی برای دیسکورد' : 'Copy for Discord')}</button>
        </div>
      </div>
      ${localState.recapLoading ? `<div class="skeleton" style="height:120px;width:100%"></div>` : `<pre class="match-recap-pre dir-auto" data-recap-text>${esc(recap.discordText || '')}</pre>`}
      ${
        tpList.length
          ? `<div class="match-tp-list">
              ${tpList
                .map(
                  (tp) => `<div class="match-tp-item">
                    <div class="match-tp-item__body">
                      <strong class="text-xs">${esc(isFa ? `راند ${fmtDigits(tp.roundNumber)}` : `R${tp.roundNumber}`)}${tp.winnerSide ? ` · ${esc(tp.winnerSide)}` : ''}${tp.callout ? ` · ${esc(tp.callout)}` : ''}</strong>
                      <span class="text-xs text-secondary">${esc(formatTurningPointReason(tp.reason, locale))}</span>
                    </div>
                  </div>`
                )
                .join('')}
            </div>`
          : ''
      }
    </section>
  `;
}

export function renderDetailHtml(localState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const match = localState.activeMatch;
  if (!match) {
    return renderEmptyState({
      title: isFa ? 'مسابقه پیدا نشد' : 'Match not found',
      description: isFa
        ? 'ممکن است این مسابقه حذف شده باشد یا نیاز به اتصال گوگل درایو داشته باشد.'
        : 'This match may have been deleted or Google Drive may need to be connected.',
      ctaLabel: isFa ? 'بازگشت به مسابقات' : 'Back to Matches',
      ctaHref: '/matches',
    });
  }

  const player = getActivePlayer();
  const metrics = extractMatchDetailMetrics(match, localState.overviewDoc, player);
  const mapLabel = formatMapLabel(match.mapName);
  const rc = resultClass(match.result);
  const hasDemo = hasDemoArchive(match);

  const tabLabels = {
    overview: isFa ? 'نمای کلی' : 'Overview',
    sides: 'CT / T',
    radar: isFa ? 'رادار ۲بعدی' : '2D Radar',
    economy: isFa ? 'اکونومی و کلاچ' : 'Economy & Clutches',
    weapons: isFa ? 'سلاح‌ها' : 'Weapons',
    recap: isFa ? 'خلاصه بازی' : 'Match Recap',
  };

  const driveBanner =
    hasDemo && !localState.driveConnected
      ? `
        <div class="match-banner">
          <div class="match-banner__body">
            <strong class="text-sm">${esc(isFa ? 'دادهٔ عمیق دمو روی گوگل درایو است' : 'Full demo telemetry lives in your Google Drive')}</strong>
            <span class="text-xs text-secondary">${esc(isFa ? 'برای مشاهدهٔ CT/T، رادار ۲بعدی، اکونومی و سلاح‌ها درایو را متصل کنید.' : 'Connect Google Drive to load CT/T splits, 2D radar coordinates, economy, and weapons.')}</span>
          </div>
          <button type="button" class="btn btn--primary btn--sm" data-matches-action="connect-drive">${esc(isFa ? 'اتصال Drive' : 'Connect Drive')}</button>
        </div>`
      : '';

  return `
    <div class="matches-page">
      <a class="match-back-link" href="/matches" data-nav-link>
        <span aria-hidden="true">${isFa ? '→' : '←'}</span>
        <span>${esc(isFa ? 'بازگشت به آرشیو مسابقات' : 'Back to Matches')}</span>
      </a>

      <section class="match-hero">
        <img class="match-hero__bg" src="${esc(getMapThumbnailUrl(match.mapName))}" alt="" width="960" height="540">
        <div class="match-hero__main">
          <div class="match-hero__title-row">
            ${
              match.title
                ? `<h1 class="match-hero__title">${esc(match.title)}</h1>`
                : `<h1 class="match-hero__title dir-ltr">${esc(mapLabel)}</h1>`
            }
            <span class="match-hero__score dir-ltr">${esc(fmtDigits(`${match.team1Score ?? 0}:${match.team2Score ?? 0}`))}</span>
            <span class="matches-result-dot matches-result-dot--${rc}">${esc(resultText(match.result, locale))}</span>
          </div>
          <div class="match-hero__meta">
            ${match.title ? `<span class="dir-ltr">${esc(mapLabel)}</span><span>·</span>` : ''}
            <span>${esc(modeDisplayLabel(match.mode, locale))}</span>
            <span>·</span>
            <span>${esc(match.date ? fmtDate(match.date) : '—')}</span>
            <span>·</span>
            <span class="matches-demo-tag${hasDemo ? '' : ' matches-demo-tag--none'}">${esc(hasDemo ? (isFa ? 'دمو کامل' : 'Demo Archive') : isFa ? 'اسکوربورد' : 'Scoreboard')}</span>
            ${localState.demoLoading ? `<span class="text-muted">${esc(isFa ? 'در حال خواندن دمو...' : 'Loading demo JSON...')}</span>` : ''}
          </div>
        </div>
        <div class="match-hero__actions">
          <button type="button" class="btn btn--accent-outline btn--sm" data-matches-action="ask-match-coach">${esc(isFa ? 'تحلیل با مربی AI' : 'Ask AI Coach')}</button>
          <button type="button" class="btn btn--outline btn--sm" data-matches-action="edit-match">${esc(isFa ? 'ویرایش' : 'Edit')}</button>
          <button type="button" class="btn btn--outline btn--sm" data-matches-action="delete-match">${esc(isFa ? 'حذف' : 'Delete')}</button>
        </div>
      </section>

      ${driveBanner}

      <nav class="match-tabs" role="tablist" aria-label="${esc(isFa ? 'بخش‌های جزئیات بازی' : 'Match detail tabs')}">
        ${DETAIL_TABS.map(
          (tabKey) => `
            <button
              type="button"
              class="match-tab${localState.activeTab === tabKey ? ' is-active' : ''}"
              role="tab"
              aria-selected="${localState.activeTab === tabKey ? 'true' : 'false'}"
              data-detail-tab="${tabKey}"
            >${esc(tabLabels[tabKey])}</button>`
        ).join('')}
      </nav>

      <div class="match-panel" role="tabpanel">
        ${renderDetailTabBody(localState, match, metrics, locale)}
      </div>
    </div>`;
}

export async function mount(ctx) {
  const container = ctx?.container;
  if (!container) return { unmount: () => {} };

  const matchId = ctx?.params?.matchId ? String(ctx.params.matchId) : '';
  const initialTab = DETAIL_TABS.includes(String(ctx?.query?.tab || ''))
    ? String(ctx.query.tab)
    : 'overview';

  let disposed = false;
  let lastRadarDataset = null;
  const radarViewState = {
    layers: { kills: true, deaths: true, bomb_plants: true, utility: false },
    levelFilter: 'all',
    selectedZone: '',
    hoveredZone: '',
    selectedEventType: 'all',
    focusScope: 'player',
  };

  const localState = {
    matches: Array.isArray(getState().matches) ? getState().matches : [],
    driveConnected: Boolean(getDriveAccessToken() || getDriveState().connected),
    filters: {
      map: String(ctx?.query?.map || 'all').toLowerCase(),
      mode: String(ctx?.query?.mode || 'all').toLowerCase(),
      query: '',
      sort: 'newest',
    },
    activeMatch: null,
    activeTab: initialTab,
    overviewDoc: null,
    deepDoc: null,
    reportDoc: null,
    demoLoading: false,
    radarLoading: false,
    recap: null,
    recapLoading: false,
    sbSort: { key: 'score', dir: 'desc' },
  };

  const syncActiveMatch = () => {
    if (!matchId) {
      localState.activeMatch = null;
      return;
    }
    localState.activeMatch =
      localState.matches.find((m) => String(m?.id || '') === matchId) || null;
  };

  const renderRadarIntoHost = async () => {
    if (disposed || localState.activeTab !== 'radar' || !localState.activeMatch) return;
    const host = container.querySelector('#match-radar-host');
    if (!host) return;
    if (!localState.overviewDoc && !localState.deepDoc) return;

    try {
      if (!window.CS2RadarMap) {
        localState.radarLoading = true;
        host.innerHTML = `<div class="skeleton" style="height:360px;width:100%"></div>`;
        await ensureRadarScript();
        localState.radarLoading = false;
      }
      if (disposed || !window.CS2RadarMap) return;
      const m = localState.activeMatch;
      const player = getActivePlayer();
      const dataset = window.CS2RadarMap.extractMatchRadarPoints({
        overview: localState.overviewDoc,
        deep: localState.deepDoc,
        mapName: m.mapName,
        focusSteamId: player?.steamId || m.steamId || '',
        focusPlayerName: m.steamPlayerName || player?.name || '',
        focusStats: m.stats || null,
        focusScope: radarViewState.focusScope,
      });
      lastRadarDataset = dataset;

      const locale = getLocale();
      host.innerHTML = window.CS2RadarMap.renderRadarComponentHtml(dataset, radarViewState, {
        radarId: `matchRadar_${m.id}`,
        mode: 'single',
      });

      window.CS2RadarMap.bindRadarInteractions(host, dataset, radarViewState, {
        mode: 'single',
        locale,
        onChange: () => {
          void renderRadarIntoHost();
        },
        onScopeChange: (nextScope) => {
          radarViewState.focusScope = nextScope === 'match' ? 'match' : 'player';
          void renderRadarIntoHost();
        },
        onAskCoach: (queryObj) => {
          if (!queryObj) return;
          setChatRadarFocus(queryObj.radarFocus);
          openChatWithPrompt({
            prompt: queryObj.prompt,
            radarFocus: queryObj.radarFocus,
            context: {
              dataSource: 'personal',
              scope: { mode: 'match', matchId: String(m.id || '') },
            },
          });
        },
      });
    } catch (err) {
      localState.radarLoading = false;
      host.innerHTML = `<p class="text-xs text-danger">${esc(err?.message || 'Failed to render 2D radar.')}</p>`;
    }
  };

  const render = () => {
    if (disposed) return;
    const locale = getLocale();
    if (!isAuthenticated()) {
      const isFa = locale === 'fa';
      container.innerHTML = `
        <div class="matches-page">
          ${renderEmptyState({
            title: isFa ? 'برای مشاهدهٔ مسابقات وارد شوید' : 'Sign in to view your matches',
            description: isFa
              ? 'آرشیو شخصی بازی‌ها، رادار ۲بعدی و گزارش دیسکورد در فضای اختصاصی شما نگه‌داری می‌شود.'
              : 'Your personal match archive, 2D radar, and Discord recaps live inside your account.',
            ctaLabel: isFa ? 'ورود با گوگل' : 'Sign in with Google',
            ctaAction: 'matches-sign-in',
          })}
        </div>`;
      return;
    }

    syncActiveMatch();
    container.innerHTML = matchId
      ? renderDetailHtml(localState, locale)
      : renderArchiveHtml(localState, locale);

    if (matchId && localState.activeTab === 'radar' && (localState.overviewDoc || localState.deepDoc)) {
      void renderRadarIntoHost();
    }
  };

  const loadDriveJsonCached = async (fileId) => {
    if (!fileId) return null;
    if (DRIVE_JSON_CACHE.has(fileId)) return DRIVE_JSON_CACHE.get(fileId);
    const data = await readPersonalDemoFileJson(fileId);
    if (data && typeof data === 'object') {
      DRIVE_JSON_CACHE.set(fileId, data);
    }
    return data;
  };

  const loadMatchDemoDocs = async () => {
    syncActiveMatch();
    const m = localState.activeMatch;
    if (!m || !hasDemoArchive(m) || !getDriveAccessToken()) return;
    if (localState.demoLoading) return;
    const da = m.demoArchive || {};
    localState.demoLoading = true;
    render();
    try {
      const [ov, dp, rp] = await Promise.all([
        da.overviewFileId ? loadDriveJsonCached(da.overviewFileId).catch(() => null) : Promise.resolve(null),
        da.deepFileId ? loadDriveJsonCached(da.deepFileId).catch(() => null) : Promise.resolve(null),
        da.reportFileId ? loadDriveJsonCached(da.reportFileId).catch(() => null) : Promise.resolve(null),
      ]);
      if (disposed) return;
      localState.overviewDoc = ov;
      localState.deepDoc = dp;
      localState.reportDoc = rp;
    } finally {
      localState.demoLoading = false;
      render();
    }
  };

  const loadRecap = async () => {
    syncActiveMatch();
    const m = localState.activeMatch;
    if (!m || localState.recapLoading) return;
    localState.recapLoading = true;
    render();
    try {
      const res = await post('/api/personal/match-recap', {
        match: m,
        primaryDoc: localState.overviewDoc || null,
        secondaryDoc: localState.deepDoc || null,
        reportDoc: localState.reportDoc || null,
        personalDriveToken: getDriveAccessToken() || '',
        locale: getLocale(),
      });
      if (!disposed && res?.recap) {
        localState.recap = res.recap;
      }
    } catch {
      if (!disposed) {
        localState.recap = buildLocalFallbackRecap(m, getLocale());
      }
    } finally {
      localState.recapLoading = false;
      render();
    }
  };

  const hydrateData = async () => {
    if (!isAuthenticated()) {
      await restoreSession().catch(() => {});
    }
    if (disposed) return;
    localState.matches = Array.isArray(getState().matches) ? getState().matches : [];
    localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
    render();

    if (isAuthenticated() && !localState.matches.length && getDriveAccessToken()) {
      try {
        const res = await loadMatchesIndex({ createIfMissing: false });
        if (!disposed && Array.isArray(res?.index?.matches)) {
          localState.matches = res.index.matches;
          localState.driveConnected = true;
        }
      } catch {}
    }
    if (disposed) return;
    syncActiveMatch();
    render();
    if (matchId && localState.activeMatch) {
      if (hasDemoArchive(localState.activeMatch) && getDriveAccessToken()) {
        await loadMatchDemoDocs();
      }
      if (localState.activeTab === 'recap' && !localState.recap) {
        void loadRecap();
      }
    }
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const modeBtn = target.closest('[data-filter-mode]');
    if (modeBtn) {
      localState.filters.mode = modeBtn.getAttribute('data-filter-mode') || 'all';
      render();
      return;
    }

    const sbSortBtn = target.closest('[data-sb-sort]');
    if (sbSortBtn) {
      const nextKey = sbSortBtn.getAttribute('data-sb-sort') || 'score';
      const cur = localState.sbSort || { key: 'score', dir: 'desc' };
      const nextDir = cur.key === nextKey ? (cur.dir === 'desc' ? 'asc' : 'desc') : nextKey === 'name' ? 'asc' : 'desc';
      localState.sbSort = { key: nextKey, dir: nextDir };
      render();
      return;
    }

    const tabBtn = target.closest('[data-detail-tab]');
    if (tabBtn) {
      const nextTab = tabBtn.getAttribute('data-detail-tab') || 'overview';
      if (DETAIL_TABS.includes(nextTab) && nextTab !== localState.activeTab) {
        localState.activeTab = nextTab;
        if (typeof window !== 'undefined' && window.history?.replaceState && matchId) {
          const nextUrl = `/matches/${encodeURIComponent(matchId)}?tab=${nextTab}`;
          try {
            window.history.replaceState({ path: nextUrl }, '', nextUrl);
          } catch {}
        }
        render();
        if (nextTab === 'recap' && !localState.recap) {
          void loadRecap();
        }
      }
      return;
    }

    const tpBtn = target.closest('[data-tp-round]');
    if (tpBtn && localState.activeMatch) {
      const roundNum = Number(tpBtn.getAttribute('data-tp-round'));
      if (Number.isFinite(roundNum) && roundNum > 0) {
        openTurningPointModal(roundNum, localState.activeMatch);
      }
      return;
    }

    const actionBtn = target.closest('[data-matches-action], [data-action]');
    if (actionBtn) {
      const act =
        actionBtn.getAttribute('data-matches-action') || actionBtn.getAttribute('data-action');
      if (act === 'matches-sign-in') {
        try {
          await signInWithGoogle();
          await hydrateData();
        } catch (err) {
          toast(err?.message || 'Sign-in failed', 'danger');
        }
        return;
      }
      if (act === 'connect-drive') {
        try {
          await connectPersonalDrive(false);
          localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
          const res = await loadMatchesIndex({ createIfMissing: false, forceReload: true });
          if (Array.isArray(res?.index?.matches)) localState.matches = res.index.matches;
          render();
          if (matchId) await loadMatchDemoDocs();
        } catch (err) {
          toast(err?.message || 'Could not connect Google Drive', 'danger');
        }
        return;
      }
      if (act === 'pick-drive-folder') {
        try {
          const res = await linkExistingDriveFolderWithPicker();
          if (res?.ok) {
            const loaded = await loadMatchesIndex({ createIfMissing: false, forceReload: false });
            if (Array.isArray(loaded?.index?.matches)) localState.matches = loaded.index.matches;
            toast(
              getLocale() === 'fa'
                ? `پوشه متصل شد (${fmtDigits(res.matchesCount || 0)} مسابقه بارگذاری شد).`
                : `Folder linked (${res.matchesCount || 0} matches loaded).`,
              'ok'
            );
            render();
          }
        } catch (err) {
          toast(err?.message || 'Could not link Drive folder', 'danger');
        }
        return;
      }
      if (act === 'create-drive-folder') {
        try {
          await createNewDriveRootFolder({ allowReplaceSaved: true });
          toast(getLocale() === 'fa' ? 'پوشهٔ CS2 Data ساخته و متصل شد.' : 'CS2 Data folder created.', 'ok');
          render();
        } catch (err) {
          toast(err?.message || 'Could not create Drive folder', 'danger');
        }
        return;
      }
      if (act === 'matches-reset-filters') {
        localState.filters = { map: 'all', mode: 'all', query: '', sort: 'newest' };
        render();
        return;
      }
      if (act === 'copy-discord') {
        const text =
          localState.recap?.discordText ||
          buildLocalFallbackRecap(localState.activeMatch, getLocale()).discordText;
        const ok = await copyTextSafe(text);
        toast(
          ok
            ? getLocale() === 'fa'
              ? 'خلاصه بازی برای دیسکورد کپی شد.'
              : 'Discord recap copied to clipboard.'
            : getLocale() === 'fa'
              ? 'کپی خودکار انجام نشد.'
              : 'Could not copy automatically.',
          ok ? 'success' : 'warn'
        );
        return;
      }
      if (act === 'refresh-recap') {
        void loadRecap();
        return;
      }
      if (act === 'ask-selected-zone' && localState.activeMatch) {
        const m = localState.activeMatch;
        const zone = radarViewState.selectedZone || radarViewState.hoveredZone || '';
        if (window.CS2RadarMap && lastRadarDataset && zone) {
          const queryObj = window.CS2RadarMap.buildRadarCoachQuery(lastRadarDataset, radarViewState, {
            zoneName: zone,
            eventFocus: radarViewState.selectedEventType || 'all',
            mode: 'single',
            locale: getLocale(),
          });
          if (queryObj) {
            setChatRadarFocus(queryObj.radarFocus);
            openChatWithPrompt({
              prompt: queryObj.prompt,
              radarFocus: queryObj.radarFocus,
              context: { dataSource: 'personal', scope: { mode: 'match', matchId: String(m.id || '') } },
            });
            return;
          }
        }
        const mapLabel = formatMapLabel(m.mapName);
        const prompt =
          getLocale() === 'fa'
            ? `مهم‌ترین زون‌های مرگ و درگیری من روی ${mapLabel} در بازی ${m.team1Score}:${m.team2Score} را تحلیل کن و یک تغییر تاکتیکی بده.`
            : `Analyze my key kill and death zones on ${mapLabel} (${m.team1Score}:${m.team2Score}) and give one tactical adjustment.`;
        openChatWithPrompt({
          prompt,
          context: { dataSource: 'personal', scope: { mode: 'match', matchId: String(m.id || '') } },
        });
        return;
      }
      if (act === 'ask-match-coach' && localState.activeMatch) {
        const m = localState.activeMatch;
        const mapLabel = formatMapLabel(m.mapName);
        const kda = `${m.stats?.kills ?? 0}/${m.stats?.deaths ?? 0}/${m.stats?.assists ?? 0}`;
        const prompt =
          getLocale() === 'fa'
            ? `این بازی روی ${mapLabel} با نتیجه ${m.team1Score}:${m.team2Score} و آمار ${kda} (ADR ${m.stats?.adr ?? 0}) را تحلیل کن و ۲ نکتهٔ عملی بده.`
            : `Analyze this ${mapLabel} match (${m.team1Score}:${m.team2Score}, ${kda}, ADR ${m.stats?.adr ?? 0}) and give 2 concrete adjustments.`;
        openChatWithPrompt({
          prompt,
          context: { dataSource: 'personal', scope: { mode: 'match', matchId: String(m.id || '') } },
        });
        return;
      }
      if (act === 'edit-match' && localState.activeMatch) {
        openEditMatchModal(localState.activeMatch);
        return;
      }
      if (act === 'delete-match' && localState.activeMatch) {
        try {
          const res = await deletePersonalMatch(localState.activeMatch.id, { requireConfirm: true });
          if (res?.deleted) {
            removeMatch(localState.activeMatch.id);
            toast(
              getLocale() === 'fa' ? 'مسابقه حذف شد.' : 'Match deleted.',
              'success'
            );
            if (ctx?.router?.navigate) {
              void ctx.router.navigate('/matches');
            }
          }
        } catch (err) {
          toast(err?.message || 'Could not delete match', 'danger');
        }
        return;
      }
    }

    const row = target.closest('.matches-row[data-match-href]');
    if (row && !target.closest('a')) {
      const href = row.getAttribute('data-match-href');
      if (href && ctx?.router?.navigate) {
        void ctx.router.navigate(href);
      }
    }
  };

  const onChange = (ev) => {
    const target = ev.target;
    if (!target) return;
    if (target.matches?.('[data-filter-map]')) {
      localState.filters.map = target.value || 'all';
      render();
    } else if (target.matches?.('[data-filter-sort]')) {
      localState.filters.sort = target.value || 'newest';
      render();
    }
  };

  const onInput = (ev) => {
    const target = ev.target;
    if (target?.matches?.('[data-filter-query]')) {
      localState.filters.query = target.value || '';
      const selStart = target.selectionStart;
      render();
      const nextInput = container.querySelector('[data-filter-query]');
      if (nextInput) {
        nextInput.focus();
        try {
          if (typeof selStart === 'number') nextInput.setSelectionRange(selStart, selStart);
        } catch {}
      }
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const row = ev.target?.closest?.('.matches-row[data-match-href]');
    if (row && !ev.target.closest('a')) {
      ev.preventDefault();
      const href = row.getAttribute('data-match-href');
      if (href && ctx?.router?.navigate) {
        void ctx.router.navigate(href);
      }
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  container.addEventListener('input', onInput);
  container.addEventListener('keydown', onKeyDown);

  const unsubStore = subscribe(() => {
    if (disposed) return;
    localState.matches = Array.isArray(getState().matches) ? getState().matches : [];
    render();
  }, ['matches', 'session']);

  const unsubDrive = subscribeDriveState(() => {
    if (disposed) return;
    localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
    render();
  });

  let activeEditCleanup = null;

  const openEditMatchModal = (match) => {
    if (!match || typeof document === 'undefined') return;
    if (activeEditCleanup) {
      activeEditCleanup();
      activeEditCleanup = null;
    }

    const locale = getLocale();
    const isFa = locale === 'fa';
    const parsedDate = parseIsoYmd(match.date || new Date().toISOString());
    let selectedIso = toIsoYmd(parsedDate.gy, parsedDate.gm, parsedDate.gd);
    let saving = false;

    const backdrop = document.createElement('div');
    backdrop.className = 'match-edit-backdrop';
    backdrop.setAttribute('role', 'presentation');
    backdrop.innerHTML = `
      <div class="match-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="match-edit-title" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-edit-head">
          <h2 id="match-edit-title">${esc(isFa ? 'ویرایش بازی' : 'Edit Match')}</h2>
          <button type="button" class="match-edit-close" data-edit-close aria-label="${esc(isFa ? 'بستن' : 'Close')}">✕</button>
        </div>
        <form class="match-edit-form" id="match-edit-form" autocomplete="off">
          <div class="field">
            <label class="field__label" for="match-edit-name">${esc(isFa ? 'عنوان بازی' : 'Match Title')}</label>
            <input class="input" id="match-edit-name" type="text" maxlength="120" value="${esc(match.title || '')}" placeholder="${esc(isFa ? `اختیاری — پیش‌فرض: ${formatMapLabel(match.mapName)}` : `Optional — defaults to ${formatMapLabel(match.mapName)}`)}">
          </div>
          <div class="field">
            <span class="field__label">${esc(isFa ? 'تاریخ بازی (شمسی)' : 'Match Date (Gregorian)')}</span>
            <div id="match-edit-date-host"></div>
          </div>
          <div class="match-edit-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-edit-close>${esc(isFa ? 'انصراف' : 'Cancel')}</button>
            <button type="submit" class="btn btn--primary btn--sm" id="match-edit-save">${esc(isFa ? 'ذخیره تغییرات' : 'Save Changes')}</button>
          </div>
        </form>
      </div>`;

    document.body.appendChild(backdrop);
    lockBodyScroll();

    const dateHost = backdrop.querySelector('#match-edit-date-host');
    const picker = attachDatePicker(dateHost, {
      value: selectedIso,
      locale,
      onSelect: (iso) => {
        selectedIso = iso;
      },
    });

    const closeModal = () => {
      picker.destroy();
      backdrop.remove();
      document.removeEventListener('keydown', onModalKey);
      unlockBodyScroll();
      if (activeEditCleanup === closeModal) activeEditCleanup = null;
    };
    activeEditCleanup = closeModal;

    const onModalKey = (ev) => {
      if (ev.key === 'Escape' && !ev.defaultPrevented && !backdrop.querySelector('.mm-cal-pop')) {
        closeModal();
      }
    };
    document.addEventListener('keydown', onModalKey);

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop || ev.target.closest?.('[data-edit-close]')) {
        if (!saving) closeModal();
      }
    });

    const form = backdrop.querySelector('#match-edit-form');
    const titleInput = backdrop.querySelector('#match-edit-name');
    const saveBtn = backdrop.querySelector('#match-edit-save');
    titleInput?.focus();

    form?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (saving) return;
      saving = true;
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = isFa ? 'در حال ذخیره...' : 'Saving...';
      }
      try {
        const nextTitle = String(titleInput?.value || '').trim();
        const nextDate = picker.getValue() || selectedIso;
        const res = await updatePersonalMatch(match.id, {
          title: nextTitle,
          date: nextDate,
        });
        if (res?.match) {
          upsertMatch(res.match);
          localState.activeMatch = res.match;
        }
        toast(isFa ? 'اطلاعات بازی به‌روزرسانی شد.' : 'Match updated.', 'success');
        closeModal();
        render();
      } catch (err) {
        toast(err?.message || (isFa ? 'ذخیره تغییرات ناموفق بود.' : 'Could not update match.'), 'danger');
        saving = false;
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = isFa ? 'ذخیره تغییرات' : 'Save Changes';
        }
      }
    });
  };

  let activeTpCleanup = null;

  const openTurningPointModal = (roundNum, match) => {
    if (!match || typeof document === 'undefined') return;
    if (activeTpCleanup) {
      activeTpCleanup();
      activeTpCleanup = null;
    }
    const locale = getLocale();
    const isFa = locale === 'fa';
    const player = getActivePlayer();
    const metrics = extractMatchDetailMetrics(match, localState.overviewDoc, player);
    const rObj = metrics.rounds.find((r) => Number(r.round_number) === roundNum) || null;
    const tpObj = metrics.turningPoints.find((tp) => Number(tp.round_number) === roundNum) || (rObj ? {
      round_number: roundNum,
      winner_side: rObj.winner_side,
      reason: rObj.turning_point_reason,
      swing_score: rObj.turning_point_score,
      bomb_plant_callout: rObj.bomb_plant_callout,
    } : null);
    if (!tpObj) return;

    const side = String(tpObj.winner_side || rObj?.winner_side || '').toUpperCase();
    const sideBadgeCls = side === 'CT' ? 'is-ct-ink' : side === 'T' ? 'is-t-ink' : '';
    const rawCallout = String(tpObj.bomb_plant_callout || rObj?.bomb_plant_callout || '').trim();
    const callout = rawCallout && typeof window !== 'undefined' && window.CS2RadarMap?.resolveBombPlantCallout
      ? (window.CS2RadarMap.resolveBombPlantCallout(match?.mapName || '', {
          ...(rObj?.bomb_plant_radar_position || {}),
          area_callout: rawCallout,
        }) || rawCallout)
      : rawCallout;
    const rawReason = String(tpObj.reason || rObj?.turning_point_reason || '').trim();
    const localizedClauses = rawReason
      ? rawReason.split(/\s*;\s*/).map((part) => formatTurningPointReason(part, locale)).filter(Boolean)
      : [formatTurningPointReason('', locale)];
    const swingVal = tpObj.swing_score ?? rObj?.turning_point_score;
    const scoreBefore = tpObj.score_before || rObj?.score_before || '';
    const scoreAfter = tpObj.score_after || rObj?.score_after || '';

    const backdrop = document.createElement('div');
    backdrop.className = 'match-edit-backdrop';
    backdrop.setAttribute('role', 'presentation');
    backdrop.innerHTML = `
      <div class="match-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="match-tp-title" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-edit-head">
          <h2 id="match-tp-title">${esc(isFa ? `نقطهٔ عطف راند ${fmtDigits(roundNum)}` : `Round ${roundNum} Turning Point`)}</h2>
          <button type="button" class="match-edit-close" data-tp-close aria-label="${esc(isFa ? 'بستن' : 'Close')}">✕</button>
        </div>
        <div class="match-tp-modal-body">
          <div class="match-kv-grid">
            ${side ? `<div class="match-kv"><span>${esc(isFa ? 'برنده راند' : 'Round Winner')}</span><b class="${sideBadgeCls}">${esc(side)}</b></div>` : ''}
            ${swingVal != null ? `<div class="match-kv"><span>${esc(isFa ? 'امتیاز تأثیر (Swing)' : 'Swing Impact')}</span><b>${esc(fmtNum(swingVal, 1))}</b></div>` : ''}
            ${callout ? `<div class="match-kv"><span>${esc(isFa ? 'محل کاشت بمب' : 'Bomb Plant')}</span><b class="dir-ltr">${esc(callout)}</b></div>` : ''}
            ${scoreBefore && scoreAfter ? `<div class="match-kv"><span>${esc(isFa ? 'تغییر امتیاز' : 'Score Shift')}</span><b class="dir-ltr">${esc(fmtDigits(`${scoreBefore} → ${scoreAfter}`))}</b></div>` : ''}
          </div>
          <div class="match-tp-modal-reasons">
            <strong class="text-xs">${esc(isFa ? 'چرا این راند نقطهٔ عطف بود؟' : 'Why was this round a turning point?')}</strong>
            <ul>
              ${localizedClauses.map((clause) => `<li>${esc(clause)}</li>`).join('')}
            </ul>
            <p class="text-xs text-muted">${esc(isFa ? 'راندهای نقطهٔ عطف معمولاً روند اکونومی حریف را می‌شکنند یا کفهٔ برتری روانی و امتیازی بازی را تغییر می‌دهند.' : 'Turning points shift the match economy, break momentum streaks, or swing high-leverage late rounds.')}</p>
          </div>
          <div class="match-edit-actions">
            <button type="button" class="btn btn--ghost btn--sm" data-tp-close>${esc(isFa ? 'بستن' : 'Close')}</button>
            <button type="button" class="btn btn--primary btn--sm" data-tp-ask>${esc(isFa ? 'تحلیل این راند با مربی AI' : 'Ask AI Coach about this round')}</button>
          </div>
        </div>
      </div>`;

    document.body.appendChild(backdrop);
    lockBodyScroll();

    const closeModal = () => {
      backdrop.remove();
      document.removeEventListener('keydown', onTpKey);
      unlockBodyScroll();
      if (activeTpCleanup === closeModal) activeTpCleanup = null;
    };
    activeTpCleanup = closeModal;

    const onTpKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeModal();
      }
    };
    document.addEventListener('keydown', onTpKey);

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop || ev.target.closest?.('[data-tp-close]')) {
        closeModal();
        return;
      }
      if (ev.target.closest?.('[data-tp-ask]')) {
        const mapLabel = formatMapLabel(match.mapName);
        const reasonSummary = localizedClauses.join('، ');
        const prompt = isFa
          ? `نقطهٔ عطف راند ${roundNum} در مپ ${mapLabel} (${match.team1Score}:${match.team2Score}${side ? `، برنده ${side}` : ''}${callout ? `، پلنت در ${callout}` : ''}) با دلیل «${reasonSummary}» را تحلیل کن و بگو در چنین راندی چه تصمیم تاکتیکی بهتر است؟`
          : `Analyze Round ${roundNum} turning point on ${mapLabel} (${match.team1Score}:${match.team2Score}${side ? `, ${side} win` : ''}${callout ? `, plant at ${callout}` : ''}) — reason: "${rawReason || reasonSummary}". What tactical decision matters most here?`;
        closeModal();
        openChatWithPrompt({
          prompt,
          context: { dataSource: 'personal', scope: { mode: 'match', matchId: String(match.id || '') } },
        });
      }
    });
  };

  render();
  void hydrateData();

  return {
    unmount: () => {
      disposed = true;
      if (activeEditCleanup) activeEditCleanup();
      if (activeTpCleanup) activeTpCleanup();
      container.removeEventListener('click', onClick);
      container.removeEventListener('change', onChange);
      container.removeEventListener('input', onInput);
      container.removeEventListener('keydown', onKeyDown);
      unsubStore();
      unsubDrive();
    },
  };
}
