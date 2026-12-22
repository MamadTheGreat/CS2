/* CS2 Coach 5v5 Showcase Medals & Single-Match Records Hall (v2.0)
 * Strictly lazy-loads medal PNG artwork ONLY inside /lobby/medals (zero PNGs loaded elsewhere).
 */
import {
  computeDynamicGoldMedals,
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
  hall_of_fame_mvp: {
    tier: 'gold',
    tierRank: 0,
    en: 'Hall of Fame MVP',
    fa: 'MVP تالار افتخار',
    img: '/assets/aistudio/hall of fame MVP.png',
  },
  headshot_ace_gold: {
    tier: 'gold',
    tierRank: 0,
    en: 'Headshot Ace (Gold)',
    fa: 'هدشات ایس طلایی',
    img: '/assets/aistudio/headshot ace overall (gold).png',
  },
  kd_legend: {
    tier: 'gold',
    tierRank: 0,
    en: 'K/D Legend',
    fa: 'افسانهٔ K/D',
    img: '/assets/aistudio/k-d legend.png',
  },
  support_legend: {
    tier: 'gold',
    tierRank: 0,
    en: 'Support Legend',
    fa: 'افسانهٔ ساپورت',
    img: '/assets/aistudio/support legend.png',
  },
  fartang_weekly_mvp: {
    tier: 'silver',
    tierRank: 1,
    en: 'Fartang Weekly MVP',
    fa: 'MVP هفتگی فرتنگ',
    img: '/assets/aistudio/fartang weekly MVP.png',
  },
  bahare_weekly_mvp: {
    tier: 'silver',
    tierRank: 1,
    en: 'Bahare Weekly MVP',
    fa: 'MVP هفتگی بهاره',
    img: '/assets/aistudio/bahare weekly MVP.png',
  },
  kd_specialist: {
    tier: 'silver',
    tierRank: 1,
    en: 'K/D Specialist',
    fa: 'متخصص K/D',
    img: '/assets/aistudio/k-d specialist.png',
  },
  assist_leader: {
    tier: 'silver',
    tierRank: 1,
    en: 'Assist Leader',
    fa: 'پیشتاز اسیست',
    img: '/assets/aistudio/assist leader.png',
  },
  match_mvp: {
    tier: 'bronze',
    tierRank: 2,
    en: 'Match MVP',
    fa: 'MVP مسابقه',
    img: '/assets/aistudio/match MVP.png',
  },
  match_headshot_ace: {
    tier: 'bronze',
    tierRank: 2,
    en: 'Headshot Ace',
    fa: 'هدشات ایس',
    img: '/assets/aistudio/headshot ace.png',
  },
  utility_impact: {
    tier: 'bronze',
    tierRank: 2,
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

  const filtered = allMedals.filter((m) => {
    const scope = String(m.scope || '');
    if (activeMatchId) {
      return scope === 'match' && String(m.refId || '') === activeMatchId;
    }
    if (activeWeekId) {
      return scope === 'weekly' && String(m.refId || '') === activeWeekId;
    }
    if (scopeFilter === 'gold') return getMedalTierInfo(m.medalKey, scope).tier === 'gold';
    if (scopeFilter === 'silver') return getMedalTierInfo(m.medalKey, scope).tier === 'silver';
    if (scopeFilter === 'bronze') return getMedalTierInfo(m.medalKey, scope).tier === 'bronze';
    return scopeFilter === 'all' || scope === scopeFilter;
  });

  const catalogKeys = Object.keys(MEDAL_CATALOG);

  const awardsHtml = filtered.length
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
                <h3 class="medal-card__title">${esc(pickLobbyText(meta.en, meta.fa))}</h3>
                <a href="/lobby/players/${encodeURIComponent(String(m.playerId || ''))}" data-nav-link class="lobby-table__player-link">${esc(player?.name || m.playerId || 'Player')}</a>
                ${m.valueLabel ? `<span class="medal-card__value dir-ltr">${esc(m.valueLabel)}</span>` : ''}
                <span class="medal-card__meta">${esc(m.refLabel || '')}${m.refDate ? ` · ${esc(formatLobbyDate(m.refDate))}` : ''}</span>
              </article>`;
          })
          .join('')}
      </div>`
    : renderLobbyEmptyHtml(
        pickLobbyText('No medals match this filter', 'مدالی برای این فیلتر یافت نشد'),
        pickLobbyText('Medals and records appear automatically as 5v5 games and weeks are logged.', 'مدال‌ها و رکوردها پس از ثبت بازی‌ها و هفته‌های ۵v۵ به‌صورت خودکار صادر می‌شوند.')
      );

  const showcaseHtml = `
    <section class="stack stack--sm">
      <h2 class="lobby-section-title">${esc(pickLobbyText('Medal Catalog', 'فهرست مدال‌های لیگ'))}</h2>
      <div class="medal-grid">
        ${catalogKeys
          .map((k) => {
            const meta = MEDAL_CATALOG[k];
            const tierInfo = getMedalTierInfo(k);
            const count = allMedals.filter((m) => m.medalKey === k).length;
            return `
              <article class="medal-card medal-card--${esc(tierInfo.tier)}">
                <span class="medal-card__tier medal-card__tier--${esc(tierInfo.tier)}">${esc(tierInfo.label)}</span>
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
      <div class="lobby-medals-controls">
        <h2 class="lobby-section-title">${esc(pickLobbyText(`Hall of Medals (${filtered.length})`, `تالار مدال‌ها (${fmtDigits(filtered.length)})`))}</h2>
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
      ${awardsHtml}
      ${showcaseHtml}
    </div>`;
}

export async function mount(container) {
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
    container.removeEventListener('click', onClick);
    container.removeEventListener('change', onChange);
    unsub();
  };
}
