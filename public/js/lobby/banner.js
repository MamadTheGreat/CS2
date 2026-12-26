/* CS2 Coach 5v5 Showcase Banner, Sub-Nav & Shared Data Loader (v2.0)
 * Strictly lazy-loaded on /lobby/* routes. Enforces Read-Only Showcase framing
 * for guests and public_user accounts while unlocking member/admin badges when authorized.
 */
import { rpc } from '../core/api.js';
import { canMutateLobby, isAdminSession, isLobbyMemberSession } from '../core/auth.js';
import { getState, setLobbyData } from '../core/state.js';
import { esc, fmtDate, fmtDigits, getLocale, t } from '../core/ui.js';
import { normalizeMapSlug, VALID_MAP_FILES } from '../core/maps-meta.js';

export const LOBBY_SUBNAV_ITEMS = [
  { key: 'overview', href: '/lobby', en: 'Overview', fa: 'نمای کلی', icon: '📊' },
  { key: 'matches', href: '/lobby/matches', en: 'Matches', fa: 'مسابقات', icon: '🎯' },
  { key: 'series', href: '/lobby/series', en: 'Series', fa: 'دسته‌ها/هفته‌ها', icon: '🗂️' },
  { key: 'draft', href: '/lobby/draft', en: 'Map Draft', fa: 'درفت مپ', icon: '🗺️' },
  { key: 'balancer', href: '/lobby/balancer', en: 'Team Balancer', fa: 'تیم‌ساز', icon: '⚖️' },
  { key: 'players', href: '/lobby/players', en: 'Players', fa: 'بازیکنان', icon: '👥' },
  { key: 'medals', href: '/lobby/medals', en: 'Medals', fa: 'مدال‌ها', icon: '🏅' },
  { key: 'teams', href: '/lobby/teams', en: 'Teams', fa: 'تیم‌ها', icon: '🛡️' },
  { key: 'strats', href: '/lobby/strats', en: 'Club Strats', fa: 'تختهٔ تاکتیک کلاب', icon: '🧭', memberOnly: true },
];

let inflightPromise = null;

export function pickLobbyText(en, fa) {
  return getLocale() === 'fa' ? fa : en;
}

export function isLobbyReadOnly() {
  return !canMutateLobby();
}

export function getMapSlug(mapOrName) {
  const raw = typeof mapOrName === 'object' ? String(mapOrName?.name || mapOrName?.id || '') : String(mapOrName || '');
  const slug = normalizeMapSlug(raw);
  return VALID_MAP_FILES.has(slug) ? slug : 'mirage';
}

export const TEAM_LOGO_PATHS = {
  bahare: '/assets/aistudio/Bahare_logo_62e57989.png',
  fartang: '/assets/aistudio/Fartang_logo_899dda60.png',
};

export const GOLD_MEDAL_IMAGES = {
  hall_of_fame_mvp: '/assets/aistudio/hall of fame MVP.png',
  headshot_ace_gold: '/assets/aistudio/headshot ace overall (gold).png',
  kd_legend: '/assets/aistudio/k-d legend.png',
  support_legend: '/assets/aistudio/support legend.png',
};

export function resolveTeamLogoUrl(teamOrId) {
  if (!teamOrId) return '';
  if (typeof teamOrId === 'object') {
    const custom = String(teamOrId.image || '').trim();
    if (custom && (/^\/assets\//i.test(custom) || /^https?:\/\//i.test(custom) || /^data:image\//i.test(custom))) {
      return custom;
    }
  }
  const haystack =
    typeof teamOrId === 'object'
      ? `${teamOrId.id || ''} ${teamOrId.tag || ''} ${teamOrId.name || ''}`.toLowerCase()
      : String(teamOrId || '').toLowerCase();
  if (haystack.includes('bahare') || haystack.includes('بهاره')) return TEAM_LOGO_PATHS.bahare;
  if (haystack.includes('fartang') || haystack.includes('فرتنگ')) return TEAM_LOGO_PATHS.fartang;
  return '';
}

export function getLocalizedTeamName(teamOrId, fallback = '') {
  const isFa = getLocale() === 'fa';
  if (!teamOrId) return String(fallback || '');
  const id = typeof teamOrId === 'object' ? String(teamOrId.id || '') : String(teamOrId || '');
  const rawName = typeof teamOrId === 'object' ? String(teamOrId.name || '').trim() : String(teamOrId || '').trim();
  const tag = typeof teamOrId === 'object' ? String(teamOrId.tag || '').trim() : '';
  const hay = `${id} ${tag} ${rawName}`.toLowerCase();

  if (hay.includes('bahare') || hay.includes('بهاره')) {
    return isFa ? 'بهاره' : 'Bahare';
  }
  if (hay.includes('fartang') || hay.includes('فرتنگ')) {
    return isFa ? 'فرتنگ' : 'Fartang';
  }

  if (rawName.includes('/')) {
    const parts = rawName.split('/').map((s) => s.trim()).filter(Boolean);
    const faPart = parts.find((p) => /[\u0600-\u06FF]/.test(p));
    const enPart = parts.find((p) => /[A-Za-z]/.test(p) && !/[\u0600-\u06FF]/.test(p));
    if (isFa && faPart) return faPart;
    if (!isFa && enPart) return enPart;
  }

  if (!isFa && tag && /[\u0600-\u06FF]/.test(rawName) && !/[\u0600-\u06FF]/.test(tag)) {
    return tag;
  }
  return rawName || tag || String(fallback || id || '');
}

export function resolveTeamBrandKey(teamOrId) {
  if (!teamOrId) return '';
  const hay =
    typeof teamOrId === 'object'
      ? `${teamOrId.id || ''} ${teamOrId.tag || ''} ${teamOrId.name || ''}`.toLowerCase()
      : String(teamOrId || '').toLowerCase();
  if (hay.includes('bahare') || hay.includes('بهاره')) return 'bahare';
  if (hay.includes('fartang') || hay.includes('فرتنگ')) return 'fartang';
  return '';
}

export function renderTeamNameHtml(teamOrId, fallback = '') {
  const label = getLocalizedTeamName(teamOrId, fallback);
  const brand = resolveTeamBrandKey(teamOrId) || resolveTeamBrandKey(label);
  if (brand === 'bahare') {
    return `<span class="lobby-team-name lobby-team-name--bahare">${esc(label)}</span>`;
  }
  if (brand === 'fartang') {
    return `<span class="lobby-team-name lobby-team-name--fartang">${esc(label)}</span>`;
  }
  return `<span>${esc(label)}</span>`;
}

export function formatLobbyTextWithTeamColorsHtml(text) {
  const raw = String(text ?? '');
  if (!raw) return '';
  const tokenRe = /(Bahare|بهاره|Fartang|فرتنگ)/gi;
  let out = '';
  let lastIdx = 0;
  for (const match of raw.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIdx) out += esc(raw.slice(lastIdx, idx));
    const token = match[0];
    const lower = token.toLowerCase();
    const cls =
      lower === 'bahare' || token === 'بهاره'
        ? 'lobby-team-name lobby-team-name--bahare'
        : 'lobby-team-name lobby-team-name--fartang';
    out += `<span class="${cls}">${esc(token)}</span>`;
    lastIdx = idx + token.length;
  }
  if (lastIdx < raw.length) out += esc(raw.slice(lastIdx));
  return out;
}

export function getLobbyMapThumbUrl(mapObj) {
  const custom = typeof mapObj === 'object' ? String(mapObj?.image || '').trim() : '';
  if (custom && (/^\/assets\//i.test(custom) || /^https?:\/\//i.test(custom))) return custom;
  return `/assets/maps/${getMapSlug(mapObj)}.webp`;
}

export function indexById(list) {
  const map = new Map();
  if (Array.isArray(list)) {
    for (const item of list) {
      if (item && item.id !== undefined && item.id !== null) {
        map.set(String(item.id), item);
      }
    }
  }
  return map;
}

export function resolveMatchWinnerId(match) {
  if (!match || typeof match !== 'object') return '';
  const explicit = String(match.winnerTeamId || match.winnerId || '').trim();
  if (explicit) return explicit;
  const s1 = Number(match.score1);
  const s2 = Number(match.score2);
  if (Number.isFinite(s1) && Number.isFinite(s2)) {
    if (s1 > s2) return String(match.team1Id || '').trim();
    if (s2 > s1) return String(match.team2Id || '').trim();
  }
  return '';
}

export function normalizeLobbyData(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const matches = (Array.isArray(src.matches) ? src.matches : []).map((m) => {
    if (!m || typeof m !== 'object') return m;
    const wId = resolveMatchWinnerId(m);
    return { ...m, winnerTeamId: wId, winnerId: wId };
  });
  return {
    players: Array.isArray(src.players) ? src.players : [],
    teams: Array.isArray(src.teams) ? src.teams : [],
    maps: Array.isArray(src.maps) ? src.maps : [],
    categories: Array.isArray(src.categories) ? src.categories : [],
    matches,
    rounds: Array.isArray(src.rounds) ? src.rounds : [],
    medals: Array.isArray(src.medals) ? src.medals : [],
    demoArchives: Array.isArray(src.demoArchives) ? src.demoArchives : [],
    lobbyState: src.lobbyState && typeof src.lobbyState === 'object' ? src.lobbyState : {},
  };
}

export async function ensureLobbyData({ force = false } = {}) {
  const existing = getState().lobby;
  if (!force && existing?.loaded && existing?.data) {
    return normalizeLobbyData(existing.data);
  }
  if (!force && inflightPromise) return inflightPromise;

  setLobbyData(existing?.data || null, { loading: true, loaded: Boolean(existing?.loaded) });
  inflightPromise = rpc('getAppData')
    .then((raw) => {
      const normalized = normalizeLobbyData(raw);
      setLobbyData(normalized, { loading: false, loaded: true });
      return normalized;
    })
    .catch((err) => {
      setLobbyData(existing?.data || null, { loading: false, loaded: Boolean(existing?.loaded) });
      throw err;
    })
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

export function formatLobbyDate(value) {
  if (!value) return '—';
  return fmtDate(value, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function computeStatKd(stat) {
  const k = Number(stat?.k ?? stat?.kills ?? 0) || 0;
  const d = Number(stat?.d ?? stat?.deaths ?? 0) || 0;
  if (d <= 0) return k.toFixed(2);
  return (k / d).toFixed(2);
}

export function renderLobbyBannerHtml({ activeSubKey = 'overview', readOnly = isLobbyReadOnly() } = {}) {
  const isAdmin = isAdminSession();
  const badgeHtml = isAdmin
    ? `<span class="lobby-badge lobby-badge--member">${esc(pickLobbyText('Admin Access', 'دسترسی ادمین'))}</span>`
    : readOnly
      ? `<span class="lobby-badge lobby-badge--readonly">${esc(pickLobbyText('Read-Only Showcase', 'ویترین فقط‌خواندنی'))}</span>`
      : '';

  const visibleNavItems = LOBBY_SUBNAV_ITEMS.filter((item) => !(item.memberOnly && readOnly));
  const subnavHtml = visibleNavItems.map((item) => {
    const active = item.key === activeSubKey;
    return `
      <a
        href="${esc(item.href)}"
        data-nav-link
        class="lobby-subnav__link${active ? ' is-active' : ''}"
        ${active ? 'aria-current="page"' : ''}
      >
        <span aria-hidden="true">${item.icon}</span>
        <span>${esc(item.key === 'strats' ? t('stratBoard.clubSubnavLabel', {}, pickLobbyText(item.en, item.fa)) : pickLobbyText(item.en, item.fa))}</span>
      </a>`;
  }).join('');

  return `
    <header class="lobby-banner">
      <div class="lobby-banner__top">
        <div>
          <div class="lobby-banner__kicker">
            <span aria-hidden="true">⚔️</span>
            <span>${esc(t('nav.lobbyShowcase', {}, pickLobbyText('5v5 Showcase', 'ویترین ۵v۵')))}</span>
          </div>
          <h1 class="lobby-banner__title">${esc(pickLobbyText('Friendly 5v5 League Showcase', 'ویترین زندهٔ لیگ ۵v۵ دوستانه'))}</h1>
          <p class="lobby-banner__desc">${esc(
            readOnly
              ? pickLobbyText(
                  'Public read-only view of match history, series, map drafts, and leaderboards. Your personal demos and Google Drive remain completely private.',
                  'نمای عمومی و فقط‌خواندنی تاریخچه مسابقات، دسته‌ها/هفته‌ها، درفت مپ و جدول بازیکنان. دموهای شخصی و گوگل درایو شما کاملاً خصوصی و جدا هستند.'
                )
              : pickLobbyText(
                  'Interactive community 5v5 league hub. Personal Google Drive matches remain separate from shared club records.',
                  'مرکز تعاملی لیگ ۵v۵ دوستانه. مسابقات گوگل درایو شخصی شما از رکوردهای کلاب جدا باقی می‌مانند.'
                )
          )}</p>
        </div>
        <div class="lobby-banner__badges">
          ${badgeHtml}
          <a href="/dashboard" data-nav-link class="btn btn--ghost btn--sm">
            ${esc(pickLobbyText('← Personal Workspace', 'بازگشت به فضای شخصی ←'))}
          </a>
        </div>
      </div>
      <nav class="lobby-subnav" aria-label="${esc(pickLobbyText('5v5 Showcase navigation', 'زیرناوبری ویترین ۵v۵'))}">
        ${subnavHtml}
      </nav>
    </header>`;
}

export function renderLobbyEmptyHtml(title, desc) {
  return `
    <div class="lobby-empty" role="status">
      <h2 class="lobby-empty__title">${esc(title)}</h2>
      <p class="lobby-empty__desc">${esc(desc)}</p>
    </div>`;
}

export function renderLobbyErrorHtml(message) {
  return `
    <div class="lobby-empty" role="alert">
      <h2 class="lobby-empty__title">${esc(pickLobbyText('Could not load showcase data', 'بارگذاری داده‌های ویترین ناموفق بود'))}</h2>
      <p class="lobby-empty__desc">${esc(message || pickLobbyText('Please try refreshing the page.', 'لطفاً دوباره تلاش کنید.'))}</p>
      <div style="margin-top:16px;">
        <button type="button" class="btn btn--outline btn--sm" data-lobby-retry>
          ${esc(pickLobbyText('Retry', 'تلاش مجدد'))}
        </button>
      </div>
    </div>`;
}

export function formatLobbyCount(n) {
  return fmtDigits(Number(n) || 0);
}

export function computeLobbyMatchScore(stat) {
  if (!stat || typeof stat !== 'object') return 0;
  const kills = Number(stat.k ?? stat.kills ?? 0) || 0;
  const deaths = Number(stat.d ?? stat.deaths ?? 0) || 0;
  const kd = deaths > 0 ? kills / deaths : kills;
  const hsPct = Math.min(100, Math.max(0, Number(stat.hs ?? 0) || 0));
  const assists = Number(stat.a ?? stat.assists ?? 0) || 0;
  const damage = Number(stat.damage ?? 0) || 0;
  const adr = Number(stat.adr ?? 0) || 0;
  const ud = Number(stat.ud ?? 0) || 0;
  const rawMvp = stat.mvp ?? stat.mvps ?? 0;
  const mvp = typeof rawMvp === 'boolean' ? (rawMvp ? 1 : 0) : (Number(rawMvp) || 0);
  const score =
    Math.min(kd / 2, 1) * 3 +
    Math.min(damage / 3000, 1) * 2.2 +
    Math.min(mvp / 5, 1) * 1.5 +
    Math.min(adr / 150, 1) * 1.2 +
    Math.min(assists / 10, 1) * 0.8 +
    Math.min(ud / 350, 1) * 0.8 +
    (hsPct / 100) * 0.5;
  return Math.round(score * 10) / 10;
}

export const GOLD_MEDAL_LABELS = {
  hall_of_fame_mvp: { en: 'Hall of Fame MVP', fa: 'MVP تالار افتخار' },
  headshot_ace_gold: { en: 'Headshot Ace (Gold)', fa: 'هدشات ایس طلایی' },
  kd_legend: { en: 'K/D Legend', fa: 'افسانهٔ K/D' },
  support_legend: { en: 'Support Legend', fa: 'افسانهٔ ساپورت' },
};

function initGoldStatsMap(players) {
  const byId = new Map();
  for (const p of Array.isArray(players) ? players : []) {
    const id = String(p?.id || '');
    if (!id) continue;
    byId.set(id, {
      id,
      games: 0,
      wins: 0,
      k: 0,
      d: 0,
      a: 0,
      ef: 0,
      ud: 0,
      hsSum: 0,
      hsCount: 0,
      adrSum: 0,
      adrCount: 0,
      scoreSum: 0,
    });
  }
  return byId;
}

function accumulateGoldStatsMatch(byId, match) {
  const wId = resolveMatchWinnerId(match);
  const stats = Array.isArray(match?.stats) ? match.stats : [];
  for (const s of stats) {
    const pid = String(s?.playerId || '');
    if (!pid || !byId.has(pid)) continue;
    const r = byId.get(pid);
    r.games += 1;
    if (wId && String(s.teamId || '') === wId) r.wins += 1;
    r.k += Number(s.k ?? s.kills ?? 0) || 0;
    r.d += Number(s.d ?? s.deaths ?? 0) || 0;
    r.a += Number(s.a ?? s.assists ?? 0) || 0;
    r.ef += Number(s.ef ?? 0) || 0;
    r.ud += Number(s.ud ?? 0) || 0;
    if (s.hs !== undefined && s.hs !== null && s.hs !== '') {
      r.hsSum += Number(s.hs) || 0;
      r.hsCount += 1;
    }
    if (s.adr !== undefined && s.adr !== null && s.adr !== '') {
      r.adrSum += Number(s.adr) || 0;
      r.adrCount += 1;
    }
    r.scoreSum += computeLobbyMatchScore(s);
  }
}

export const BAYES_PRIOR_OVERALL_GAMES = 3;

export function computeDynamicBayesPrior(totalClubMatches) {
  const count = Math.max(0, Math.floor(Number(totalClubMatches) || 0));
  if (count <= 0) return 0;
  // Smooth monotonic ramp: 1–4 games -> 1, 5–6 -> 1.5, 7–8 -> 2, 12 -> 3, 16 -> 4, 20+ -> 5
  return Math.round(Math.max(1, Math.min(5, count * 0.25)) * 2) / 2;
}

export function bayesianShrink(valueSum, games, baselineAvg, priorGames = BAYES_PRIOR_OVERALL_GAMES) {
  const n = Math.max(0, Number(games) || 0);
  const m = Math.max(0, Number(priorGames) || 0);
  if (n <= 0) return 0;
  const base = Number.isFinite(Number(baselineAvg)) ? Number(baselineAvg) : 0;
  if (m <= 0) return (Number(valueSum) || 0) / n;
  return ((Number(valueSum) || 0) + m * base) / (n + m);
}

export function bayesianRatio(numSum, denSum, games, baselineNumPerGame, baselineDenPerGame, priorGames = BAYES_PRIOR_OVERALL_GAMES) {
  const n = Math.max(0, Number(games) || 0);
  const m = Math.max(0, Number(priorGames) || 0);
  if (n <= 0) return 0;
  const adjNum = (Number(numSum) || 0) + m * Math.max(0, Number(baselineNumPerGame) || 0);
  const adjDen = (Number(denSum) || 0) + m * Math.max(0, Number(baselineDenPerGame) || 0);
  return adjDen > 0 ? adjNum / adjDen : adjNum;
}

function evaluateGoldWinnersFromStatsMap(byId, latestDate = '', totalClubMatches = null) {
  const rawActive = Array.from(byId.values()).filter((r) => r.games > 0);
  if (!rawActive.length) return [];

  let totalGames = 0;
  let totalScore = 0;
  let totalK = 0;
  let totalD = 0;
  let totalHsSum = 0;
  let totalHsCount = 0;
  let totalAdrSum = 0;
  let totalAdrCount = 0;
  let totalSupport = 0;

  for (const r of rawActive) {
    totalGames += r.games;
    totalScore += r.scoreSum;
    totalK += r.k;
    totalD += r.d;
    totalHsSum += r.hsSum;
    totalHsCount += r.hsCount;
    totalAdrSum += r.adrSum;
    totalAdrCount += r.adrCount;
    totalSupport += r.a + r.ef * 0.5 + r.ud * 0.05;
  }

  const m = totalClubMatches != null && Number(totalClubMatches) > 0
    ? computeDynamicBayesPrior(totalClubMatches)
    : BAYES_PRIOR_OVERALL_GAMES;
  const muScore = totalGames > 0 ? totalScore / totalGames : 0;
  const muK = totalGames > 0 ? totalK / totalGames : 0;
  const muD = totalGames > 0 ? totalD / totalGames : 0;
  const muHs = totalHsCount > 0 ? totalHsSum / totalHsCount : 0;
  const muAdr = totalAdrCount > 0 ? totalAdrSum / totalAdrCount : 0;
  const muSupportPerGame = totalGames > 0 ? totalSupport / totalGames : 0;

  const active = rawActive.map((r) => {
    const supportScore = r.a + r.ef * 0.5 + r.ud * 0.05;
    const supportPerGame = r.games > 0 ? supportScore / r.games : 0;
    const kd = r.d > 0 ? r.k / r.d : r.k;
    const avgHs = r.hsCount > 0 ? r.hsSum / r.hsCount : 0;
    const avgAdr = r.adrCount > 0 ? r.adrSum / r.adrCount : 0;
    const overallScore = r.games > 0 ? r.scoreSum / r.games : 0;
    return {
      ...r,
      kd,
      avgHs,
      avgAdr,
      overallScore,
      supportScore,
      supportPerGame,
      fairScore: bayesianShrink(r.scoreSum, r.games, muScore, m),
      fairKd: bayesianRatio(r.k, r.d, r.games, muK, muD, m),
      fairHs: r.hsCount > 0 ? bayesianShrink(r.hsSum, r.hsCount, muHs, m) : 0,
      fairAdr: r.adrCount > 0 ? bayesianShrink(r.adrSum, r.adrCount, muAdr, m) : 0,
      fairSupportPerGame: bayesianShrink(supportScore, r.games, muSupportPerGame, m),
    };
  });

  const mkGold = (medalKey, row, valueLabel) => ({
    id: `overall:${medalKey}`,
    medalKey,
    scope: 'overall',
    tier: 'gold',
    playerId: row.id,
    refId: 'overall',
    refLabel: pickLobbyText('Overall Hall of Fame', 'تالار افتخار کلی لیگ'),
    refDate: latestDate,
    awardedAt: latestDate,
    valueLabel,
    dynamic: true,
  });

  const out = [];
  const mvp = [...active].sort(
    (a, b) =>
      b.fairScore - a.fairScore ||
      b.overallScore - a.overallScore ||
      b.wins - a.wins ||
      b.fairKd - a.fairKd ||
      b.fairAdr - a.fairAdr ||
      b.games - a.games ||
      a.id.localeCompare(b.id)
  )[0];
  if (mvp && mvp.overallScore > 0) {
    out.push(
      mkGold(
        'hall_of_fame_mvp',
        mvp,
        pickLobbyText(
          `${mvp.fairScore.toFixed(1)}/10 (raw ${mvp.overallScore.toFixed(1)} · ${mvp.games}G)`,
          `${mvp.fairScore.toFixed(1)}/10 (خام ${mvp.overallScore.toFixed(1)} · ${mvp.games} بازی)`
        )
      )
    );
  }

  const hsWinner = [...active]
    .filter((r) => r.hsCount > 0 && r.avgHs > 0)
    .sort(
      (a, b) =>
        b.fairHs - a.fairHs ||
        b.avgHs - a.avgHs ||
        b.k - a.k ||
        b.fairScore - a.fairScore ||
        b.games - a.games ||
        a.id.localeCompare(b.id)
    )[0];
  if (hsWinner) {
    out.push(
      mkGold(
        'headshot_ace_gold',
        hsWinner,
        pickLobbyText(
          `${Math.round(hsWinner.fairHs)}% HS (raw ${Math.round(hsWinner.avgHs)}% · ${hsWinner.games}G)`,
          `${Math.round(hsWinner.fairHs)}% HS (خام ${Math.round(hsWinner.avgHs)}% · ${hsWinner.games} بازی)`
        )
      )
    );
  }

  const kdWinner = [...active]
    .filter((r) => r.k > 0)
    .sort(
      (a, b) =>
        b.fairKd - a.fairKd ||
        b.kd - a.kd ||
        b.k - a.k ||
        b.fairScore - a.fairScore ||
        b.games - a.games ||
        a.id.localeCompare(b.id)
    )[0];
  if (kdWinner) {
    out.push(
      mkGold(
        'kd_legend',
        kdWinner,
        pickLobbyText(
          `K/D ${kdWinner.fairKd.toFixed(2)} (raw ${kdWinner.kd.toFixed(2)} · ${kdWinner.games}G)`,
          `K/D ${kdWinner.fairKd.toFixed(2)} (خام ${kdWinner.kd.toFixed(2)} · ${kdWinner.games} بازی)`
        )
      )
    );
  }

  const supWinner = [...active]
    .filter((r) => r.supportScore > 0)
    .sort(
      (a, b) =>
        b.fairSupportPerGame - a.fairSupportPerGame ||
        b.supportPerGame - a.supportPerGame ||
        b.a - a.a ||
        b.ef + b.ud - (a.ef + a.ud) ||
        b.fairScore - a.fairScore ||
        b.games - a.games ||
        a.id.localeCompare(b.id)
    )[0];
  if (supWinner) {
    const valLbl = pickLobbyText(
      `${supWinner.fairSupportPerGame.toFixed(1)}/G (${supWinner.a} AST · ${supWinner.games}G)`,
      `${supWinner.fairSupportPerGame.toFixed(1)}/بازی (${supWinner.a} اسیست · ${supWinner.games} بازی)`
    );
    out.push(mkGold('support_legend', supWinner, valLbl));
  }

  return out;
}

export function computeDynamicGoldMedals(data) {
  const safe = normalizeLobbyData(data);
  const byId = initGoldStatsMap(safe.players);
  let latestDate = '';
  for (const m of safe.matches) {
    const dStr = String(m?.date || '');
    if (dStr && dStr > latestDate) latestDate = dStr;
    accumulateGoldStatsMatch(byId, m);
  }
  return evaluateGoldWinnersFromStatsMap(byId, latestDate, safe.matches.length);
}

export function computeDynamicGoldMedalsHistory(data) {
  const safe = normalizeLobbyData(data);
  const mapMap = indexById(safe.maps);
  const byId = initGoldStatsMap(safe.players);
  const history = {
    hall_of_fame_mvp: [],
    headshot_ace_gold: [],
    kd_legend: [],
    support_legend: [],
  };

  const chronological = safe.matches
    .slice()
    .sort((a, b) => String(a?.date || a?.createdAt || a?.id || '').localeCompare(String(b?.date || b?.createdAt || b?.id || '')));

  for (let i = 0; i < chronological.length; i += 1) {
    const m = chronological[i];
    const mDate = String(m?.date || m?.createdAt || '');
    const mapName = String(mapMap.get(String(m?.mapId))?.name || m?.mapName || m?.mapId || '');
    accumulateGoldStatsMatch(byId, m);
    const holders = evaluateGoldWinnersFromStatsMap(byId, mDate, i + 1);
    for (const h of holders) {
      const list = history[h.medalKey];
      if (!list) continue;
      const prev = list.length ? list[list.length - 1] : null;
      if (!prev || prev.playerId !== h.playerId) {
        list.push({
          medalKey: h.medalKey,
          playerId: h.playerId,
          acquiredAt: mDate,
          retainedUntil: mDate,
          matchId: String(m?.id || ''),
          matchLabel: mapName,
          valueLabel: h.valueLabel,
          latestValueLabel: h.valueLabel,
          isCurrent: false,
        });
      } else {
        prev.retainedUntil = mDate || prev.retainedUntil;
        prev.latestValueLabel = h.valueLabel;
      }
    }
  }

  for (const key of Object.keys(history)) {
    const arr = history[key];
    if (arr.length) arr[arr.length - 1].isCurrent = true;
  }

  return history;
}

