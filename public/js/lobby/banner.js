/* CS2 Coach 5v5 Showcase Banner, Sub-Nav & Shared Data Loader (v2.0)
 * Strictly lazy-loaded on /lobby/* routes. Enforces Read-Only Showcase framing
 * for guests and public_user accounts while unlocking member/admin badges when authorized.
 */
import { rpc } from '../core/api.js';
import { canMutateLobby, isAdminSession, isLobbyMemberSession } from '../core/auth.js';
import { getState, setLobbyData } from '../core/state.js';
import { esc, fmtDate, fmtDigits, getLocale, t } from '../core/ui.js';

export const LOBBY_SUBNAV_ITEMS = [
  { key: 'overview', href: '/lobby', en: 'Overview', fa: 'نمای کلی', icon: '📊' },
  { key: 'matches', href: '/lobby/matches', en: 'Matches', fa: 'مسابقات', icon: '🎯' },
  { key: 'series', href: '/lobby/series', en: 'Series', fa: 'سریزها', icon: '🗂️' },
  { key: 'draft', href: '/lobby/draft', en: 'Map Draft', fa: 'درفت مپ', icon: '🗺️' },
  { key: 'balancer', href: '/lobby/balancer', en: 'Team Balancer', fa: 'تیم‌ساز', icon: '⚖️' },
  { key: 'players', href: '/lobby/players', en: 'Players', fa: 'بازیکنان', icon: '👥' },
  { key: 'medals', href: '/lobby/medals', en: 'Medals', fa: 'مدال‌ها', icon: '🏅' },
  { key: 'teams', href: '/lobby/teams', en: 'Teams', fa: 'تیم‌ها', icon: '🛡️' },
];

const MAP_SLUG_ALIASES = {
  'dust ii': 'dust2',
  'dust 2': 'dust2',
  dust2: 'dust2',
  de_dust2: 'dust2',
  mirage: 'mirage',
  de_mirage: 'mirage',
  inferno: 'inferno',
  de_inferno: 'inferno',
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
};

let inflightPromise = null;

export function pickLobbyText(en, fa) {
  return getLocale() === 'fa' ? fa : en;
}

export function isLobbyReadOnly() {
  return !canMutateLobby();
}

export function getMapSlug(mapOrName) {
  const raw = typeof mapOrName === 'object' ? String(mapOrName?.name || mapOrName?.id || '') : String(mapOrName || '');
  const clean = raw.toLowerCase().replace(/^map-/, '').replace(/-/g, ' ').trim();
  if (MAP_SLUG_ALIASES[clean]) return MAP_SLUG_ALIASES[clean];
  const compact = clean.replace(/\s+/g, '');
  if (MAP_SLUG_ALIASES[compact]) return MAP_SLUG_ALIASES[compact];
  return 'mirage';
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

export function normalizeLobbyData(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    players: Array.isArray(src.players) ? src.players : [],
    teams: Array.isArray(src.teams) ? src.teams : [],
    maps: Array.isArray(src.maps) ? src.maps : [],
    categories: Array.isArray(src.categories) ? src.categories : [],
    matches: Array.isArray(src.matches) ? src.matches : [],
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
  const isMember = isLobbyMemberSession();
  const badgeHtml = isAdmin
    ? `<span class="lobby-badge lobby-badge--member">${esc(pickLobbyText('Admin Access', 'دسترسی ادمین'))}</span>`
    : !readOnly && isMember
      ? `<span class="lobby-badge lobby-badge--member">${esc(pickLobbyText('Lobby Member', 'عضو لابی'))}</span>`
      : `<span class="lobby-badge lobby-badge--readonly">${esc(pickLobbyText('Read-Only Showcase', 'ویترین فقط‌خواندنی'))}</span>`;

  const subnavHtml = LOBBY_SUBNAV_ITEMS.map((item) => {
    const active = item.key === activeSubKey;
    return `
      <a
        href="${esc(item.href)}"
        data-nav-link
        class="lobby-subnav__link${active ? ' is-active' : ''}"
        ${active ? 'aria-current="page"' : ''}
      >
        <span aria-hidden="true">${item.icon}</span>
        <span>${esc(pickLobbyText(item.en, item.fa))}</span>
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
                  'نمای عمومی و فقط‌خواندنی تاریخچه مسابقات، سریزها، درفت مپ و جدول بازیکنان. دموهای شخصی و گوگل درایو شما کاملاً خصوصی و جدا هستند.'
                )
              : pickLobbyText(
                  'Interactive community 5v5 league hub. Personal Google Drive matches remain separate from shared lobby records.',
                  'مرکز تعاملی لیگ ۵v۵ دوستانه. مسابقات گوگل درایو شخصی شما از رکوردهای لابی جدا باقی می‌مانند.'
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
