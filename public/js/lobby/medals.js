/* CS2 Coach 5v5 Showcase Medals & Single-Match Records Hall (v2.0)
 * Strictly lazy-loads medal PNG artwork ONLY inside /lobby/medals (zero PNGs loaded elsewhere).
 */
import {
  ensureLobbyData,
  formatLobbyDate,
  indexById,
  isLobbyReadOnly,
  normalizeLobbyData,
  pickLobbyText,
  renderLobbyBannerHtml,
  renderLobbyEmptyHtml,
  renderLobbyErrorHtml,
} from './banner.js';
import { subscribe } from '../core/state.js';
import { esc, fmtDigits, renderSkeleton } from '../core/ui.js';

export const MEDAL_CATALOG = {
  match_mvp: {
    en: 'Match MVP',
    fa: 'MVP مسابقه',
    img: '/assets/aistudio/match MVP.png',
  },
  match_headshot_ace: {
    en: 'Headshot Ace',
    fa: 'هدشات ایس',
    img: '/assets/aistudio/headshot ace.png',
  },
  utility_impact: {
    en: 'Utility Impact',
    fa: 'تأثیر یوتیلیتی',
    img: '/assets/aistudio/utility impact.png',
  },
  fartang_weekly_mvp: {
    en: 'Fartang Weekly MVP',
    fa: 'MVP هفتگی فرتنگ',
    img: '/assets/aistudio/fartang weekly MVP.png',
  },
  bahare_weekly_mvp: {
    en: 'Bahare Weekly MVP',
    fa: 'MVP هفتگی بهاره',
    img: '/assets/aistudio/bahare weekly MVP.png',
  },
  kd_specialist: {
    en: 'K/D Specialist',
    fa: 'متخصص K/D',
    img: '/assets/aistudio/k-d specialist.png',
  },
  assist_leader: {
    en: 'Assist Leader',
    fa: 'پیشتاز اسیست',
    img: '/assets/aistudio/assist leader.png',
  },
  hall_of_fame_mvp: {
    en: 'Hall of Fame MVP',
    fa: 'MVP تالار افتخار',
    img: '/assets/aistudio/hall of fame MVP.png',
  },
  headshot_ace_gold: {
    en: 'Headshot Ace (Gold)',
    fa: 'هدشات ایس طلایی',
    img: '/assets/aistudio/headshot ace overall (gold).png',
  },
  kd_legend: {
    en: 'K/D Legend',
    fa: 'افسانهٔ K/D',
    img: '/assets/aistudio/k-d legend.png',
  },
  support_legend: {
    en: 'Support Legend',
    fa: 'افسانهٔ ساپورت',
    img: '/assets/aistudio/support legend.png',
  },
};

export function getMedalMeta(medalKey) {
  const meta = MEDAL_CATALOG[String(medalKey || '')];
  if (meta) return meta;
  return {
    en: String(medalKey || 'Medal'),
    fa: String(medalKey || 'مدال'),
    img: '/assets/aistudio/hall of fame MVP.png',
  };
}

export function renderLobbyMedalsPageHtml({
  data = null,
  scopeFilter = 'all',
  readOnly = isLobbyReadOnly(),
  error = '',
} = {}) {
  const safe = normalizeLobbyData(data);
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: 'medals', readOnly });

  if (error) {
    return `<div class="container lobby-page">${bannerHtml}${renderLobbyErrorHtml(error)}</div>`;
  }

  const playerMap = indexById(safe.players);
  const filtered = safe.medals
    .filter((m) => scopeFilter === 'all' || String(m.scope || '') === scopeFilter)
    .slice()
    .sort((a, b) => String(b.refDate || b.awardedAt || '').localeCompare(String(a.refDate || a.awardedAt || '')));

  const catalogKeys = Object.keys(MEDAL_CATALOG);

  const awardsHtml = filtered.length
    ? `
      <div class="medal-grid">
        ${filtered
          .map((m) => {
            const meta = getMedalMeta(m.medalKey);
            const player = playerMap.get(String(m.playerId));
            return `
              <article class="medal-card">
                <img class="medal-card__img" src="${esc(encodeURI(meta.img))}" alt="${esc(pickLobbyText(meta.en, meta.fa))}" loading="lazy">
                <h3 class="medal-card__title">${esc(pickLobbyText(meta.en, meta.fa))}</h3>
                <a href="/lobby/players/${encodeURIComponent(String(m.playerId || ''))}" data-nav-link class="lobby-table__player-link">${esc(player?.name || m.playerId || 'Player')}</a>
                ${m.valueLabel ? `<span class="medal-card__value dir-ltr">${esc(m.valueLabel)}</span>` : ''}
                <span class="medal-card__meta">${esc(m.refLabel || '')}${m.refDate ? ` · ${esc(formatLobbyDate(m.refDate))}` : ''}</span>
              </article>`;
          })
          .join('')}
      </div>`
    : renderLobbyEmptyHtml(
        pickLobbyText('No medals awarded yet', 'هنوز مدالی ثبت نشده است'),
        pickLobbyText('Medals and single-match records appear automatically as 5v5 games are logged.', 'مدال‌ها و رکوردهای تک‌مسابقه پس از ثبت بازی‌های ۵v۵ به‌صورت خودکار صادر می‌شوند.')
      );

  const showcaseHtml = `
    <section class="stack stack--sm">
      <h2 class="lobby-section-title">${esc(pickLobbyText('Medal Catalog', 'فهرست مدال‌های لیگ'))}</h2>
      <div class="medal-grid">
        ${catalogKeys
          .map((k) => {
            const meta = MEDAL_CATALOG[k];
            const count = safe.medals.filter((m) => m.medalKey === k).length;
            return `
              <article class="medal-card">
                <img class="medal-card__img" src="${esc(encodeURI(meta.img))}" alt="${esc(pickLobbyText(meta.en, meta.fa))}" loading="lazy">
                <h3 class="medal-card__title">${esc(pickLobbyText(meta.en, meta.fa))}</h3>
                <span class="medal-card__meta">${esc(pickLobbyText(`${count} awarded`, `${fmtDigits(count)} بار اهدا شده`))}</span>
              </article>`;
          })
          .join('')}
      </div>
    </section>`;

  return `
    <div class="container lobby-page">
      ${bannerHtml}
      <div class="lobby-section-head">
        <h2 class="lobby-section-title">${esc(pickLobbyText(`Hall of Medals (${filtered.length})`, `تالار مدال‌ها (${fmtDigits(filtered.length)})`))}</h2>
        <div class="segmented" role="group">
          <button type="button" class="filter-btn${scopeFilter === 'all' ? ' is-active' : ''}" data-medal-scope="all">${esc(pickLobbyText('All', 'همه'))}</button>
          <button type="button" class="filter-btn${scopeFilter === 'match' ? ' is-active' : ''}" data-medal-scope="match">${esc(pickLobbyText('Match', 'مسابقه'))}</button>
          <button type="button" class="filter-btn${scopeFilter === 'weekly' ? ' is-active' : ''}" data-medal-scope="weekly">${esc(pickLobbyText('Weekly', 'هفتگی'))}</button>
        </div>
      </div>
      ${awardsHtml}
      ${showcaseHtml}
    </div>`;
}

export async function mount(container) {
  if (!container) return () => {};
  let data = null;
  let error = '';
  let scopeFilter = 'all';
  let destroyed = false;

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderLobbyMedalsPageHtml({
      data,
      scopeFilter,
      readOnly: isLobbyReadOnly(),
      error,
    });
  };

  const load = async (force = false) => {
    error = '';
    container.innerHTML = `<div class="container lobby-page">${renderLobbyBannerHtml({ activeSubKey: 'medals' })}${renderSkeleton('cards', 4)}</div>`;
    try {
      data = await ensureLobbyData({ force });
    } catch (err) {
      error = err?.message || 'Failed to load medals.';
    }
    paint();
  };

  const onClick = (ev) => {
    if (ev.target?.closest?.('[data-lobby-retry]')) {
      void load(true);
      return;
    }
    const scopeBtn = ev.target?.closest?.('[data-medal-scope]');
    if (scopeBtn) {
      scopeFilter = String(scopeBtn.getAttribute('data-medal-scope') || 'all');
      paint();
    }
  };

  container.addEventListener('click', onClick);
  const unsub = subscribe(() => paint(), ['session', 'ui']);

  await load(false);

  return () => {
    destroyed = true;
    container.removeEventListener('click', onClick);
    unsub();
  };
}
