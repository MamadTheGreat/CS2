/* CS2 Coach 5v5 Showcase Medals & Single-Match Records Hall (v2.0)
 * Strictly lazy-loads medal PNG artwork inside /lobby/medals (and Gold badges on leaderboard).
 * Default view shows each unique medal once; clicking any medal opens its winners/history modal.
 */
import {
  computeDynamicGoldMedals,
  computeDynamicGoldMedalsHistory,
  ensureLobbyData,
  formatLobbyDate,
  formatLobbyTextWithTeamColorsHtml,
  indexById,
  isLobbyReadOnly,
  normalizeLobbyData,
  pickLobbyText,
  renderLobbyBannerHtml,
  renderLobbyEmptyHtml,
  renderLobbyErrorHtml,
} from './banner.js';
import { subscribe } from '../core/state.js';
import {
  closeModal,
  esc,
  fmtDigits,
  lockBodyScroll,
  renderSkeleton,
  unlockBodyScroll,
} from '../core/ui.js';

export const MEDAL_CATALOG = {
  hall_of_fame_mvp: {
    tier: 'gold',
    tierRank: 0,
    scope: 'overall',
    en: 'Hall of Fame MVP',
    fa: 'MVP تالار افتخار',
    img: '/assets/aistudio/hall of fame MVP.png',
  },
  headshot_ace_gold: {
    tier: 'gold',
    tierRank: 0,
    scope: 'overall',
    en: 'Headshot Ace (Gold)',
    fa: 'هدشات ایس طلایی',
    img: '/assets/aistudio/headshot ace overall (gold).png',
  },
  kd_legend: {
    tier: 'gold',
    tierRank: 0,
    scope: 'overall',
    en: 'K/D Legend',
    fa: 'افسانهٔ K/D',
    img: '/assets/aistudio/k-d legend.png',
  },
  support_legend: {
    tier: 'gold',
    tierRank: 0,
    scope: 'overall',
    en: 'Support Legend',
    fa: 'افسانهٔ ساپورت',
    img: '/assets/aistudio/support legend.png',
  },
  fartang_weekly_mvp: {
    tier: 'silver',
    tierRank: 1,
    scope: 'weekly',
    en: 'Fartang Weekly MVP',
    fa: 'MVP هفتگی فرتنگ',
    img: '/assets/aistudio/fartang weekly MVP.png',
  },
  bahare_weekly_mvp: {
    tier: 'silver',
    tierRank: 1,
    scope: 'weekly',
    en: 'Bahare Weekly MVP',
    fa: 'MVP هفتگی بهاره',
    img: '/assets/aistudio/bahare weekly MVP.png',
  },
  kd_specialist: {
    tier: 'silver',
    tierRank: 1,
    scope: 'weekly',
    en: 'K/D Specialist',
    fa: 'متخصص K/D',
    img: '/assets/aistudio/k-d specialist.png',
  },
  assist_leader: {
    tier: 'silver',
    tierRank: 1,
    scope: 'weekly',
    en: 'Assist Leader',
    fa: 'پیشتاز اسیست',
    img: '/assets/aistudio/assist leader.png',
  },
  match_mvp: {
    tier: 'bronze',
    tierRank: 2,
    scope: 'match',
    en: 'Match MVP',
    fa: 'MVP مسابقه',
    img: '/assets/aistudio/match MVP.png',
  },
  match_headshot_ace: {
    tier: 'bronze',
    tierRank: 2,
    scope: 'match',
    en: 'Headshot Ace',
    fa: 'هدشات ایس',
    img: '/assets/aistudio/headshot ace.png',
  },
  utility_impact: {
    tier: 'bronze',
    tierRank: 2,
    scope: 'match',
    en: 'Utility Impact',
    fa: 'تأثیر یوتیلیتی',
    img: '/assets/aistudio/utility impact.png',
  },
};

export function getMedalMeta(medalKey) {
  const meta = MEDAL_CATALOG[String(medalKey || '')];
  if (meta) return meta;
  return {
    tier: 'bronze',
    tierRank: 2,
    scope: 'match',
    en: String(medalKey || 'Medal'),
    fa: String(medalKey || 'مدال'),
    img: '/assets/aistudio/hall of fame MVP.png',
  };
}

export function getMedalTierInfo(medalKey, scope = '') {
  const meta = MEDAL_CATALOG[String(medalKey || '')];
  const tier = meta?.tier || (scope === 'overall' ? 'gold' : scope === 'weekly' ? 'silver' : 'bronze');
  const tierRank = tier === 'gold' ? 0 : tier === 'silver' ? 1 : 2;
  const label = tier === 'gold'
    ? pickLobbyText('Gold', 'طلایی')
    : tier === 'silver'
      ? pickLobbyText('Silver', 'نقره‌ای')
      : pickLobbyText('Bronze', 'برنزی');
  return { tier, tierRank, label };
}

export function buildMergedMedalsList(data) {
  const safe = normalizeLobbyData(data);
  const dynamicGold = computeDynamicGoldMedals(safe);
  const goldKeys = new Set(dynamicGold.map((m) => String(m.medalKey || '')));
  const stored = safe.medals.filter(
    (m) => !(String(m?.scope || '') === 'overall' && goldKeys.has(String(m?.medalKey || '')))
  );
  const combined = [...dynamicGold, ...stored];
  const catalogOrder = Object.keys(MEDAL_CATALOG);

  return combined.slice().sort((a, b) => {
    const ta = getMedalTierInfo(a.medalKey, a.scope).tierRank;
    const tb = getMedalTierInfo(b.medalKey, b.scope).tierRank;
    if (ta !== tb) return ta - tb;
    const dateDiff = String(b.refDate || b.awardedAt || '').localeCompare(String(a.refDate || a.awardedAt || ''));
    if (dateDiff !== 0) return dateDiff;
    const ia = catalogOrder.indexOf(String(a.medalKey || ''));
    const ib = catalogOrder.indexOf(String(b.medalKey || ''));
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

export function buildUniqueMedalCards(data, scopeFilter = 'all') {
  const safe = normalizeLobbyData(data);
  const allMedals = buildMergedMedalsList(safe);
  const goldHistory = computeDynamicGoldMedalsHistory(safe);
  const dynamicGold = computeDynamicGoldMedals(safe);
  const dynamicByKey = new Map(dynamicGold.map((g) => [String(g.medalKey || ''), g]));

  const keys = [...Object.keys(MEDAL_CATALOG)];
  for (const m of allMedals) {
    const k = String(m?.medalKey || '');
    if (k && !keys.includes(k)) keys.push(k);
  }

  return keys
    .map((k) => {
      const meta = getMedalMeta(k);
      const tierInfo = getMedalTierInfo(k, meta.scope);
      const matchingAwards = allMedals.filter((m) => String(m.medalKey || '') === k);
      const goldCurrent = dynamicByKey.get(k) || matchingAwards[0] || null;
      const historyList = Array.isArray(goldHistory[k]) ? goldHistory[k] : [];
      const derivedScope = meta.scope || (tierInfo.tier === 'gold' ? 'overall' : tierInfo.tier === 'silver' ? 'weekly' : 'match');
      return {
        medalKey: k,
        meta,
        tierInfo,
        scope: derivedScope,
        awards: matchingAwards,
        awardCount: matchingAwards.length,
        currentAward: tierInfo.tier === 'gold' ? goldCurrent : null,
        historyCount: historyList.length,
      };
    })
    .filter((entry) => {
      if (scopeFilter === 'gold') return entry.tierInfo.tier === 'gold';
      if (scopeFilter === 'silver') return entry.tierInfo.tier === 'silver';
      if (scopeFilter === 'bronze') return entry.tierInfo.tier === 'bronze';
      if (scopeFilter === 'weekly' || scopeFilter === 'match' || scopeFilter === 'overall') {
        return entry.scope === scopeFilter;
      }
      return true;
    })
    .sort((a, b) => a.tierInfo.tierRank - b.tierInfo.tierRank);
}

export function renderMedalDetailBodyHtml(medalKey, data) {
  const safe = normalizeLobbyData(data);
  const meta = getMedalMeta(medalKey);
  const tierInfo = getMedalTierInfo(medalKey, meta.scope);
  const playerMap = indexById(safe.players);
  const matchMap = indexById(safe.matches);
  const catMap = indexById(safe.categories);
  const mapMap = indexById(safe.maps);

  const headHtml = `
    <div class="medal-modal__hero">
      <img class="medal-modal__img" src="${esc(encodeURI(meta.img))}" alt="${esc(pickLobbyText(meta.en, meta.fa))}">
      <div>
        <span class="medal-card__tier medal-card__tier--${esc(tierInfo.tier)}">${esc(tierInfo.label)}</span>
        <h3 class="medal-modal__name">${formatLobbyTextWithTeamColorsHtml(pickLobbyText(meta.en, meta.fa))}</h3>
        <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(
          tierInfo.tier === 'gold'
            ? pickLobbyText('Chronological Gold Medal Holders (Current & Previous)', 'فهرست دارندگان فعلی و قبلی به ترتیب دریافت مدال')
            : pickLobbyText('All Medal Winners by Match & Week/Category', 'گزارش برندگان این مدال به تفکیک مسابقه و هفته/دسته')
        )}</p>
      </div>
    </div>`;

  if (tierInfo.tier === 'gold') {
    const historyMap = computeDynamicGoldMedalsHistory(safe);
    const entries = Array.isArray(historyMap[medalKey]) ? historyMap[medalKey] : [];
    if (!entries.length) {
      return `${headHtml}<p class="text-sm text-muted">${esc(pickLobbyText('No holder recorded yet for this Gold medal.', 'هنوز دارنده‌ای برای این مدال طلایی ثبت نشده است.'))}</p>`;
    }

    const listHtml = entries
      .map((item, idx) => {
        const pObj = playerMap.get(String(item.playerId));
        const pName = String(pObj?.name || item.playerId || 'Player');
        const dateLabel = item.acquiredAt ? formatLobbyDate(item.acquiredAt) : '—';
        const statusText = item.isCurrent
          ? pickLobbyText('Current Holder', 'دارنده فعلی')
          : pickLobbyText('Previous Holder', 'دارنده قبلی');
        const statusCls = item.isCurrent ? 'medal-history-row__badge--current' : 'medal-history-row__badge--prev';
        const matchCtx = item.matchLabel ? ` · ${item.matchLabel}` : '';
        return `
          <div class="medal-history-row${item.isCurrent ? ' is-current' : ''}">
            <div class="medal-history-row__order num dir-ltr">#${esc(fmtDigits(idx + 1))}</div>
            <div class="medal-history-row__main">
              <div class="medal-history-row__top">
                <a href="/lobby/players/${encodeURIComponent(String(item.playerId))}" data-nav-link class="lobby-table__player-link">${esc(pName)}</a>
                <span class="medal-history-row__badge ${statusCls}">${esc(statusText)}</span>
              </div>
              <div class="medal-history-row__sub">
                <span>${esc(pickLobbyText('Earned:', 'دریافت:'))} ${esc(dateLabel)}${esc(matchCtx)}</span>
                ${item.latestValueLabel ? `<span class="dir-ltr text-accent">${esc(item.latestValueLabel)}</span>` : ''}
              </div>
            </div>
          </div>`;
      })
      .join('');

    return `${headHtml}<div class="medal-history-list">${listHtml}</div>`;
  }

  const allMedals = buildMergedMedalsList(safe).filter((m) => String(m.medalKey || '') === String(medalKey));
  if (!allMedals.length) {
    return `${headHtml}<p class="text-sm text-muted">${esc(pickLobbyText('No winners have been awarded this medal yet.', 'هنوز برنده‌ای برای این مدال ثبت نشده است.'))}</p>`;
  }

  const rowsHtml = allMedals
    .map((m) => {
      const pObj = playerMap.get(String(m.playerId));
      const pName = String(pObj?.name || m.playerId || 'Player');
      const scope = String(m.scope || meta.scope || '');
      let weekLabel = '—';
      let matchLabel = '—';

      if (scope === 'match') {
        const mt = matchMap.get(String(m.refId || ''));
        if (mt) {
          const mapName = String(mapMap.get(String(mt.mapId))?.name || mt.mapName || mt.mapId || 'Match');
          const s1 = Number(mt.score1 ?? 0) || 0;
          const s2 = Number(mt.score2 ?? 0) || 0;
          matchLabel = `${mapName} (${fmtDigits(s1)}:${fmtDigits(s2)})`;
          const cat = catMap.get(String(mt.categoryId || ''));
          weekLabel = cat?.name ? String(cat.name) : pickLobbyText('Friendly 5v5', 'دوستانه ۵v۵');
        } else {
          matchLabel = String(m.refLabel || m.refId || '—');
        }
      } else if (scope === 'weekly') {
        const cat = catMap.get(String(m.refId || ''));
        weekLabel = cat?.name ? String(cat.name) : String(m.refLabel || m.refId || '—');
        matchLabel = pickLobbyText('Weekly Summary', 'جمع‌بندی هفته/دسته');
      } else {
        weekLabel = String(m.refLabel || '—');
      }

      return `
        <tr>
          <td><a href="/lobby/players/${encodeURIComponent(String(m.playerId || ''))}" data-nav-link class="lobby-table__player-link">${esc(pName)}</a></td>
          <td>${esc(weekLabel)}</td>
          <td>${esc(matchLabel)}</td>
          <td class="num"><span dir="auto">${esc(m.valueLabel || '—')}</span></td>
          <td>${esc(m.refDate || m.awardedAt ? formatLobbyDate(m.refDate || m.awardedAt) : '—')}</td>
        </tr>`;
    })
    .join('');

  return `
    ${headHtml}
    <div class="lobby-scoreboard-wrap">
      <table class="lobby-table">
        <thead>
          <tr>
            <th>${esc(pickLobbyText('Winner', 'برنده'))}</th>
            <th>${esc(pickLobbyText('Week / Category', 'دسته / هفته'))}</th>
            <th>${esc(pickLobbyText('Match', 'مسابقه'))}</th>
            <th class="num">${esc(pickLobbyText('Score / Stat', 'امتیاز / آمار'))}</th>
            <th>${esc(pickLobbyText('Date', 'تاریخ'))}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;
}

export function showMedalDetailModal(medalKey, data, { onNavigate } = {}) {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('modal-root');
  if (!root) return;
  closeModal();

  const meta = getMedalMeta(medalKey);
  const title = pickLobbyText(meta.en, meta.fa);
  const closeLabel = pickLobbyText('Close', 'بستن');
  const bodyHtml = renderMedalDetailBodyHtml(medalKey, data);

  const prevFocused = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop is-open';
  backdrop.innerHTML = `
    <div class="modal modal--lg" role="dialog" aria-modal="true" aria-labelledby="cs2-medal-modal-title">
      <div class="modal__head">
        <h2 class="modal__title" id="cs2-medal-modal-title">${formatLobbyTextWithTeamColorsHtml(title)}</h2>
        <button type="button" class="modal__close" data-medal-modal-close aria-label="${esc(closeLabel)}">✕</button>
      </div>
      <div class="modal__body">
        ${bodyHtml}
      </div>
    </div>`;

  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    unlockBodyScroll();
    if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    if (prevFocused && typeof prevFocused.focus === 'function') {
      try {
        prevFocused.focus();
      } catch {}
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      finish();
    }
  };

  lockBodyScroll();
  document.addEventListener('keydown', onKeyDown);

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop || ev.target?.closest?.('[data-medal-modal-close]')) {
      finish();
      return;
    }
    const navLink = ev.target?.closest?.('a[data-nav-link]');
    if (navLink) {
      finish();
      if (typeof onNavigate === 'function') {
        const href = navLink.getAttribute('href');
        if (href) onNavigate(href);
      }
    }
  });

  root.appendChild(backdrop);
  const closeBtn = backdrop.querySelector('[data-medal-modal-close]');
  if (closeBtn && typeof closeBtn.focus === 'function') closeBtn.focus();
}

export function renderLobbyMedalsPageHtml({
  data = null,
  scopeFilter = 'all',
  weeklyFilter = '',
  matchFilter = '',
  readOnly = isLobbyReadOnly(),
  error = '',
} = {}) {
  const safe = normalizeLobbyData(data);
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: 'medals', readOnly });

  if (error) {
    return `<div class="container lobby-page">${bannerHtml}${renderLobbyErrorHtml(error)}</div>`;
  }

  const playerMap = indexById(safe.players);
  const mapMap = indexById(safe.maps);
  const allMedals = buildMergedMedalsList(safe);

  // Build selectable Week/Category options and Match options
  const weekOptionsMap = new Map();
  for (const cat of safe.categories) {
    if (cat?.id) weekOptionsMap.set(String(cat.id), String(cat.name || cat.id));
  }
  for (const md of allMedals) {
    if (String(md.scope || '') === 'weekly' && md.refId && !weekOptionsMap.has(String(md.refId))) {
      weekOptionsMap.set(String(md.refId), String(md.refLabel || md.refId));
    }
  }
  const weekOptions = Array.from(weekOptionsMap.entries());

  const matchOptionsMap = new Map();
  const sortedMatches = safe.matches
    .slice()
    .sort((a, b) => String(b.date || b.id || '').localeCompare(String(a.date || a.id || '')));
  for (const mt of sortedMatches) {
    if (!mt?.id) continue;
    const mapName = String(mapMap.get(String(mt.mapId))?.name || mt.mapId || 'Match');
    const s1 = Number(mt.score1 ?? 0) || 0;
    const s2 = Number(mt.score2 ?? 0) || 0;
    const dStr = mt.date ? ` · ${formatLobbyDate(mt.date)}` : '';
    matchOptionsMap.set(String(mt.id), `${mapName} (${s1}:${s2})${dStr}`);
  }
  for (const md of allMedals) {
    if (String(md.scope || '') === 'match' && md.refId && !matchOptionsMap.has(String(md.refId))) {
      matchOptionsMap.set(String(md.refId), String(md.refLabel || md.refId));
    }
  }
  const matchOptions = Array.from(matchOptionsMap.entries());

  const activeWeekId = String(weeklyFilter || '').trim();
  const activeMatchId = String(matchFilter || '').trim();
  const isScopedFilter = Boolean(activeWeekId || activeMatchId);

  let contentHtml = '';
  let countHeading = 0;

  if (isScopedFilter) {
    const filtered = allMedals.filter((m) => {
      const scope = String(m.scope || '');
      if (activeMatchId) return scope === 'match' && String(m.refId || '') === activeMatchId;
      return scope === 'weekly' && String(m.refId || '') === activeWeekId;
    });
    countHeading = filtered.length;
    contentHtml = filtered.length
      ? `
        <div class="medal-grid">
          ${filtered
            .map((m) => {
              const meta = getMedalMeta(m.medalKey);
              const tierInfo = getMedalTierInfo(m.medalKey, m.scope);
              const player = playerMap.get(String(m.playerId));
              return `
                <article class="medal-card medal-card--${esc(tierInfo.tier)}">
                  <span class="medal-card__tier medal-card__tier--${esc(tierInfo.tier)}">${esc(tierInfo.label)}</span>
                  <img class="medal-card__img" src="${esc(encodeURI(meta.img))}" alt="${esc(pickLobbyText(meta.en, meta.fa))}" loading="lazy">
                  <h3 class="medal-card__title">${formatLobbyTextWithTeamColorsHtml(pickLobbyText(meta.en, meta.fa))}</h3>
                  <a href="/lobby/players/${encodeURIComponent(String(m.playerId || ''))}" data-nav-link class="lobby-table__player-link">${esc(player?.name || m.playerId || 'Player')}</a>
                  ${m.valueLabel ? `<span class="medal-card__value" dir="auto">${esc(m.valueLabel)}</span>` : ''}
                  <span class="medal-card__meta">${formatLobbyTextWithTeamColorsHtml(m.refLabel || '')}${m.refDate ? ` · ${esc(formatLobbyDate(m.refDate))}` : ''}</span>
                  <button type="button" class="btn btn--ghost btn--xs" data-open-medal="${esc(m.medalKey)}">${esc(pickLobbyText('View History', 'جزئیات و تاریخچه'))}</button>
                </article>`;
            })
            .join('')}
        </div>`
      : renderLobbyEmptyHtml(
          pickLobbyText('No medals match this filter', 'مدالی برای این فیلتر یافت نشد'),
          pickLobbyText('Medals and records appear automatically as 5v5 games and weeks are logged.', 'مدال‌ها و رکوردها پس از ثبت بازی‌ها و هفته‌های ۵v۵ به‌صورت خودکار صادر می‌شوند.')
        );
  } else {
    const uniqueCards = buildUniqueMedalCards(safe, scopeFilter);
    countHeading = uniqueCards.length;
    contentHtml = uniqueCards.length
      ? `
        <div class="medal-grid">
          ${uniqueCards
            .map((entry) => {
              const { medalKey, meta, tierInfo, awardCount, currentAward } = entry;
              const isGold = tierInfo.tier === 'gold';
              const holderName = currentAward
                ? String(playerMap.get(String(currentAward.playerId))?.name || currentAward.playerId || '—')
                : pickLobbyText('No holder yet', 'بدون دارنده');
              return `
                <button
                  type="button"
                  class="medal-card medal-card--interactive medal-card--${esc(tierInfo.tier)}"
                  data-open-medal="${esc(medalKey)}"
                >
                  <span class="medal-card__tier medal-card__tier--${esc(tierInfo.tier)}">${esc(tierInfo.label)}</span>
                  <img class="medal-card__img" src="${esc(encodeURI(meta.img))}" alt="${esc(pickLobbyText(meta.en, meta.fa))}" loading="lazy">
                  <h3 class="medal-card__title">${formatLobbyTextWithTeamColorsHtml(pickLobbyText(meta.en, meta.fa))}</h3>
                  ${
                    isGold
                      ? `<span class="medal-card__holder">${esc(holderName)}</span>
                         ${currentAward?.valueLabel ? `<span class="medal-card__value" dir="auto">${esc(currentAward.valueLabel)}</span>` : ''}
                         <span class="medal-card__meta">${esc(pickLobbyText('Click for current & previous holders', 'مشاهده دارندگان فعلی و قبلی'))}</span>`
                      : `<span class="medal-card__meta">${esc(pickLobbyText(`${awardCount} awarded`, `${fmtDigits(awardCount)} بار اهدا شده`))}</span>
                         <span class="medal-card__hint">${esc(pickLobbyText('Click for winners list', 'مشاهده برندگان'))}</span>`
                  }
                </button>`;
            })
            .join('')}
        </div>`
      : renderLobbyEmptyHtml(
          pickLobbyText('No medals match this filter', 'مدالی برای این فیلتر یافت نشد'),
          pickLobbyText('Medals and records appear automatically as 5v5 games and weeks are logged.', 'مدال‌ها و رکوردها پس از ثبت بازی‌ها و هفته‌های ۵v۵ به‌صورت خودکار صادر می‌شوند.')
        );
  }

  return `
    <div class="container lobby-page">
      ${bannerHtml}
      <div class="lobby-medals-controls">
        <h2 class="lobby-section-title">${esc(pickLobbyText(`Hall of Medals (${countHeading})`, `تالار مدال‌ها (${fmtDigits(countHeading)})`))}</h2>
        <div class="lobby-medals-filters">
          <div class="segmented" role="group">
            <button type="button" class="filter-btn${!activeWeekId && !activeMatchId && scopeFilter === 'all' ? ' is-active' : ''}" data-medal-scope="all">${esc(pickLobbyText('All', 'همه'))}</button>
            <button type="button" class="filter-btn${!activeWeekId && !activeMatchId && scopeFilter === 'gold' ? ' is-active' : ''}" data-medal-scope="gold">${esc(pickLobbyText('Gold', 'طلایی'))}</button>
            <button type="button" class="filter-btn${!activeWeekId && !activeMatchId && scopeFilter === 'weekly' ? ' is-active' : ''}" data-medal-scope="weekly">${esc(pickLobbyText('Weekly', 'هفتگی'))}</button>
            <button type="button" class="filter-btn${!activeWeekId && !activeMatchId && scopeFilter === 'match' ? ' is-active' : ''}" data-medal-scope="match">${esc(pickLobbyText('Match', 'مسابقه'))}</button>
          </div>
          <select class="input" data-medal-week-filter aria-label="${esc(pickLobbyText('Filter by week', 'فیلتر بر اساس هفته'))}">
            <option value="">${esc(pickLobbyText('All Weeks', 'همهٔ هفته‌ها'))}</option>
            ${weekOptions
              .map(([id, label]) => `<option value="${esc(id)}"${activeWeekId === id ? ' selected' : ''}>${esc(label)}</option>`)
              .join('')}
          </select>
          <select class="input" data-medal-match-filter aria-label="${esc(pickLobbyText('Filter by match', 'فیلتر بر اساس مسابقه'))}">
            <option value="">${esc(pickLobbyText('All Matches', 'همهٔ مسابقات'))}</option>
            ${matchOptions
              .map(([id, label]) => `<option value="${esc(id)}"${activeMatchId === id ? ' selected' : ''}>${esc(label)}</option>`)
              .join('')}
          </select>
        </div>
      </div>
      ${contentHtml}
    </div>`;
}

export async function mount(container, { router } = {}) {
  if (!container) return () => {};
  let data = null;
  let error = '';
  let scopeFilter = 'all';
  let weeklyFilter = '';
  let matchFilter = '';
  let destroyed = false;

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderLobbyMedalsPageHtml({
      data,
      scopeFilter,
      weeklyFilter,
      matchFilter,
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
      weeklyFilter = '';
      matchFilter = '';
      paint();
      return;
    }
    const openMedalBtn = ev.target?.closest?.('[data-open-medal]');
    if (openMedalBtn && data) {
      const mKey = String(openMedalBtn.getAttribute('data-open-medal') || '');
      if (mKey) {
        showMedalDetailModal(mKey, data, {
          onNavigate: (href) => {
            if (router && typeof router.navigate === 'function') void router.navigate(href);
          },
        });
      }
    }
  };

  const onChange = (ev) => {
    const el = ev.target;
    if (!el) return;
    if (el.hasAttribute?.('data-medal-week-filter')) {
      weeklyFilter = String(el.value || '');
      if (weeklyFilter) {
        matchFilter = '';
        scopeFilter = 'weekly';
      } else if (!matchFilter) {
        scopeFilter = 'all';
      }
      paint();
      return;
    }
    if (el.hasAttribute?.('data-medal-match-filter')) {
      matchFilter = String(el.value || '');
      if (matchFilter) {
        weeklyFilter = '';
        scopeFilter = 'match';
      } else if (!weeklyFilter) {
        scopeFilter = 'all';
      }
      paint();
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  const unsub = subscribe(() => paint(), ['session', 'ui']);

  await load(false);

  return () => {
    destroyed = true;
    closeModal();
    container.removeEventListener('click', onClick);
    container.removeEventListener('change', onChange);
    unsub();
  };
}

