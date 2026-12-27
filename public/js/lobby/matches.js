/* CS2 Coach 5v5 Showcase Overview & Matches Archive (v2.0)
 * Handles both /lobby (overview) and /lobby/matches (filterable archive + expandable scoreboards).
 * Strictly read-only for guests and public_user accounts.
 */
import {
  computeStatKd,
  ensureLobbyData,
  formatLobbyCount,
  formatLobbyDate,
  formatLobbyTextWithTeamColorsHtml,
  getLobbyMapThumbUrl,
  getLocalizedTeamName,
  indexById,
  isLobbyReadOnly,
  normalizeLobbyData,
  pickLobbyText,
  renderLobbyBannerHtml,
  renderLobbyEmptyHtml,
  renderLobbyErrorHtml,
  renderTeamNameHtml,
  resolveMatchWinnerId,
} from './banner.js';
import { subscribe } from '../core/state.js';
import { esc, fmtDigits, renderSkeleton } from '../core/ui.js';

export function filterLobbyMatches(matches, { query = '', categoryId = '', mapId = '', winnerId = '' } = {}, lookups = {}) {
  const q = String(query || '').trim().toLowerCase();
  const teamMap = lookups.teamMap || new Map();
  const mapMap = lookups.mapMap || new Map();
  const catMap = lookups.catMap || new Map();
  const playerMap = lookups.playerMap || new Map();

  return (Array.isArray(matches) ? matches : [])
    .filter((m) => {
      if (!m) return false;
      if (categoryId && String(m.categoryId || '') !== categoryId) return false;
      if (mapId && String(m.mapId || '') !== mapId) return false;
      if (winnerId && resolveMatchWinnerId(m) !== winnerId) return false;
      if (!q) return true;
      const t1 = String(teamMap.get(String(m.team1Id))?.name || '').toLowerCase();
      const t2 = String(teamMap.get(String(m.team2Id))?.name || '').toLowerCase();
      const mp = String(mapMap.get(String(m.mapId))?.name || m.mapId || '').toLowerCase();
      const ct = String(catMap.get(String(m.categoryId))?.name || '').toLowerCase();
      const playerHit = Array.isArray(m.stats) && m.stats.some((s) => {
        const pn = String(playerMap.get(String(s.playerId))?.name || s.name || '').toLowerCase();
        return pn.includes(q);
      });
      return t1.includes(q) || t2.includes(q) || mp.includes(q) || ct.includes(q) || playerHit;
    })
    .slice()
    .sort((a, b) => {
      const dayKey = (m) => {
        const raw = String(m?.date || '').trim();
        const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
        if (iso) return iso[1];
        const fallback = new Date(m?.date || m?.createdAt || m?.uploadedAt || m?.updatedAt || 0);
        return Number.isNaN(fallback.getTime()) ? '' : fallback.toISOString().slice(0, 10);
      };
      const da = dayKey(a);
      const db = dayKey(b);
      if (db !== da) return db.localeCompare(da);
      const ta = new Date(a?.createdAt || a?.uploadedAt || a?.updatedAt || a?.date || 0).getTime() || 0;
      const tb = new Date(b?.createdAt || b?.uploadedAt || b?.updatedAt || b?.date || 0).getTime() || 0;
      if (tb !== ta) return tb - ta;
      return String(b?.id || '').localeCompare(String(a?.id || ''));
    });
}

function renderScoreboardTableHtml(rows, teamOrName, playerMap) {
  if (!rows.length) return '';
  const sorted = rows
    .slice()
    .sort((a, b) => (Number(b.adr || 0) - Number(a.adr || 0)) || (Number(b.k ?? b.kills ?? 0) - Number(a.k ?? a.kills ?? 0)));
  const teamHeadingHtml =
    teamOrName && typeof teamOrName === 'object'
      ? renderTeamNameHtml(teamOrName)
      : formatLobbyTextWithTeamColorsHtml(teamOrName);

  const hasDamage = sorted.some((s) => Number(s.damage ?? s.dmg ?? 0) > 0);
  const hasEf = sorted.some((s) => Number(s.ef ?? s.enemiesFlashed ?? 0) > 0);
  const hasUd = sorted.some((s) => Number(s.ud ?? s.utilityDamage ?? 0) > 0);
  return `
    <div class="lobby-scoreboard-wrap">
      <div class="text-xs text-muted" style="margin-bottom:6px;font-weight:600;">${teamHeadingHtml}</div>
      <table class="lobby-table">
        <thead>
          <tr>
            <th>${esc(pickLobbyText('Player', 'بازیکن'))}</th>
            <th class="num">K / D / A</th>
            <th class="num">K/D</th>
            ${hasDamage ? '<th class="num">DMG</th>' : ''}
            <th class="num">ADR</th>
            <th class="num">HS%</th>
            ${hasEf ? '<th class="num">EF</th>' : ''}
            ${hasUd ? '<th class="num">UD</th>' : ''}
            <th class="num">MVP</th>
          </tr>
        </thead>
        <tbody>
          ${sorted
            .map((s) => {
              const pObj = playerMap.get(String(s.playerId));
              const name = String(pObj?.name || s.name || s.playerId || 'Player');
              const k = Number(s.k ?? s.kills ?? 0) || 0;
              const d = Number(s.d ?? s.deaths ?? 0) || 0;
              const a = Number(s.a ?? s.assists ?? 0) || 0;
              const dmgVal = Number(s.damage ?? s.dmg ?? 0) || 0;
              const adr = s.adr !== undefined && s.adr !== null && s.adr !== '' ? Number(s.adr).toFixed(0) : '—';
              const hs = s.hs !== undefined && s.hs !== null && s.hs !== '' ? `${Number(s.hs).toFixed(0)}%` : '—';
              const efVal = Number(s.ef ?? s.enemiesFlashed ?? 0) || 0;
              const udVal = Number(s.ud ?? s.utilityDamage ?? 0) || 0;
              const mvps = Number(s.mvps ?? s.mvp ?? 0) || 0;
              const linkHtml = pObj?.id
                ? `<a href="/lobby/players/${encodeURIComponent(String(pObj.id))}" data-nav-link class="lobby-table__player-link">${esc(name)}</a>`
                : `<span>${esc(name)}</span>`;
              return `
                <tr>
                  <td>${linkHtml}</td>
                  <td class="num"><span class="dir-ltr">${esc(fmtDigits(`${k} / ${d} / ${a}`))}</span></td>
                  <td class="num"><span class="dir-ltr">${esc(fmtDigits(computeStatKd(s)))}</span></td>
                  ${hasDamage ? `<td class="num"><span class="dir-ltr">${esc(fmtDigits(dmgVal))}</span></td>` : ''}
                  <td class="num"><span class="dir-ltr">${esc(fmtDigits(adr))}</span></td>
                  <td class="num"><span class="dir-ltr">${esc(fmtDigits(hs))}</span></td>
                  ${hasEf ? `<td class="num"><span class="dir-ltr">${esc(fmtDigits(efVal))}</span></td>` : ''}
                  ${hasUd ? `<td class="num"><span class="dir-ltr">${esc(fmtDigits(udVal))}</span></td>` : ''}
                  <td class="num"><span class="dir-ltr">${esc(fmtDigits(mvps))}</span></td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

export function renderMatchCardHtml(match, lookups, { expanded = false } = {}) {
  const { teamMap, mapMap, catMap, playerMap } = lookups;
  const mapObj = mapMap.get(String(match.mapId)) || { name: match.mapId || 'Mirage' };
  const t1 = teamMap.get(String(match.team1Id)) || { id: match.team1Id, name: pickLobbyText('Team A', 'تیم الف') };
  const t2 = teamMap.get(String(match.team2Id)) || { id: match.team2Id, name: pickLobbyText('Team B', 'تیم ب') };
  const t1Name = getLocalizedTeamName(t1);
  const t2Name = getLocalizedTeamName(t2);
  const cat = catMap.get(String(match.categoryId));
  const wId = resolveMatchWinnerId(match);
  const s1 = Number(match.score1 ?? 0) || 0;
  const s2 = Number(match.score2 ?? 0) || 0;
  const thumbUrl = getLobbyMapThumbUrl(mapObj);
  const stats = Array.isArray(match.stats) ? match.stats : [];
  const t1Rows = stats.filter((s) => String(s.teamId || '') === String(match.team1Id));
  const t2Rows = stats.filter((s) => String(s.teamId || '') === String(match.team2Id));
  const unassigned = stats.filter(
    (s) => String(s.teamId || '') !== String(match.team1Id) && String(s.teamId || '') !== String(match.team2Id)
  );

  const bodyHtml = expanded
    ? `
      <div class="lobby-match-card__body">
        ${
          stats.length
            ? `
              ${renderScoreboardTableHtml(t1Rows, t1, playerMap)}
              ${renderScoreboardTableHtml(t2Rows, t2, playerMap)}
              ${renderScoreboardTableHtml(unassigned, pickLobbyText('Players', 'بازیکنان'), playerMap)}
            `
            : `<p class="text-xs text-muted" style="margin:12px 0 0;">${esc(pickLobbyText('Detailed scoreboard rows are not attached for this match.', 'جدول امتیاز بازیکنان برای این مسابقه ثبت نشده است.'))}</p>`
        }
      </div>`
    : '';

  return `
    <article class="lobby-match-card${expanded ? ' is-open' : ''}" data-match-card="${esc(match.id)}">
      <button
        type="button"
        class="lobby-match-card__summary"
        data-toggle-lobby-match="${esc(match.id)}"
        aria-expanded="${expanded ? 'true' : 'false'}"
      >
        <img class="lobby-match-card__thumb" src="${esc(thumbUrl)}" alt="${esc(mapObj.name || 'Map')}" loading="lazy">
        <div class="lobby-match-card__teams">
          <div class="lobby-match-card__matchup">
            <span class="${wId && wId === String(match.team1Id) ? 'lobby-match-card__winner' : ''}">${renderTeamNameHtml(t1)}</span>
            <span class="text-muted">${esc(pickLobbyText('vs', 'مقابل'))}</span>
            <span class="${wId && wId === String(match.team2Id) ? 'lobby-match-card__winner' : ''}">${renderTeamNameHtml(t2)}</span>
          </div>
          <div class="lobby-match-card__meta">
            <span class="dir-ltr">${esc(mapObj.name || '—')}</span>
            <span>·</span>
            <span>${esc(formatLobbyDate(match.date))}</span>
          </div>
        </div>
        <div class="lobby-match-card__score">
          <span>${esc(fmtDigits(s1))}</span>
          <span class="lobby-match-card__score-sep">:</span>
          <span>${esc(fmtDigits(s2))}</span>
        </div>
        <span class="lobby-match-card__tag">${formatLobbyTextWithTeamColorsHtml(cat?.name || pickLobbyText('Friendly 5v5', 'دوستانه ۵v۵'))}</span>
        <span class="lobby-match-card__chev" aria-hidden="true">▾</span>
      </button>
      ${bodyHtml}
    </article>`;
}

export function renderLobbyMatchesPageHtml({
  data = null,
  isOverview = false,
  filters = {},
  expandedIds = new Set(),
  readOnly = isLobbyReadOnly(),
  error = '',
} = {}) {
  const safe = normalizeLobbyData(data);
  const subKey = isOverview ? 'overview' : 'matches';
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: subKey, readOnly });

  if (error) {
    return `<div class="container lobby-page">${bannerHtml}${renderLobbyErrorHtml(error)}</div>`;
  }

  const lookups = {
    teamMap: indexById(safe.teams),
    mapMap: indexById(safe.maps),
    catMap: indexById(safe.categories),
    playerMap: indexById(safe.players),
  };

  const filtered = filterLobbyMatches(safe.matches, filters, lookups);
  const displayMatches = isOverview ? filtered.slice(0, 6) : filtered;

  const overviewStripHtml = isOverview
    ? `
      <section class="lobby-kpi-grid" aria-label="${esc(pickLobbyText('League summary', 'خلاصه لیگ'))}">
        <div class="lobby-kpi">
          <div class="lobby-kpi__label">${esc(pickLobbyText('Matches', 'مسابقات'))}</div>
          <div class="lobby-kpi__value">${esc(formatLobbyCount(safe.matches.length))}</div>
        </div>
        <div class="lobby-kpi">
          <div class="lobby-kpi__label">${esc(pickLobbyText('Series', 'دسته‌ها/هفته‌ها'))}</div>
          <div class="lobby-kpi__value">${esc(formatLobbyCount(safe.categories.length))}</div>
        </div>
        <div class="lobby-kpi">
          <div class="lobby-kpi__label">${esc(pickLobbyText('Players', 'بازیکنان'))}</div>
          <div class="lobby-kpi__value">${esc(formatLobbyCount(safe.players.length))}</div>
        </div>
        <div class="lobby-kpi">
          <div class="lobby-kpi__label">${esc(pickLobbyText('Active Maps', 'مپ‌های فعال'))}</div>
          <div class="lobby-kpi__value">${esc(formatLobbyCount(safe.maps.filter((m) => m.active !== false).length))}</div>
        </div>
      </section>
      <section class="lobby-quick-grid" aria-label="${esc(pickLobbyText('Showcase sections', 'بخش‌های ویترین'))}">
        <a href="/lobby/series" data-nav-link class="lobby-quick-card">
          <span class="lobby-quick-card__title">${esc(pickLobbyText('Series Gallery →', 'دسته‌ها/هفته‌ها ←'))}</span>
          <span class="lobby-quick-card__desc">${esc(pickLobbyText('Multi-map events, winners, and series MVPs.', 'مجموعه رویدادها، برنده‌ها و برترین بازیکنان هر دسته و هفته.'))}</span>
        </a>
        <a href="/lobby/draft" data-nav-link class="lobby-quick-card">
          <span class="lobby-quick-card__title">${esc(pickLobbyText('Map Draft Room →', 'اتاق درفت مپ ←'))}</span>
          <span class="lobby-quick-card__desc">${esc(pickLobbyText('BO3 / BO5 veto board and map pool preview.', 'تخته پیک و بن BO3/BO5 و مشاور مپ.'))}</span>
        </a>
        <a href="/lobby/balancer" data-nav-link class="lobby-quick-card">
          <span class="lobby-quick-card__title">${esc(pickLobbyText('5v5 Team Balancer →', 'تیم‌ساز ۵v۵ ←'))}</span>
          <span class="lobby-quick-card__desc">${esc(pickLobbyText('Generate fair 5v5 lineups and copy drafts.', 'ساخت ترکیب متعادل ۵v۵ با پیش‌نمایش محلی.'))}</span>
        </a>
      </section>`
    : '';

  const filtersHtml = !isOverview
    ? `
      <div class="lobby-filters" role="search">
        <input
          class="input"
          type="search"
          data-lobby-filter="query"
          value="${esc(filters.query || '')}"
          placeholder="${esc(pickLobbyText('Search team, map, or player...', 'جستجوی تیم، مپ یا بازیکن...'))}"
        >
        <select class="input" data-lobby-filter="categoryId" aria-label="${esc(pickLobbyText('Filter by series', 'فیلتر دسته/هفته'))}">
          <option value="">${esc(pickLobbyText('All Series', 'همه دسته‌ها/هفته‌ها'))}</option>
          ${safe.categories
            .map((c) => `<option value="${esc(c.id)}"${String(filters.categoryId || '') === String(c.id) ? ' selected' : ''}>${esc(c.name || c.id)}</option>`)
            .join('')}
        </select>
        <select class="input" data-lobby-filter="mapId" aria-label="${esc(pickLobbyText('Filter by map', 'فیلتر مپ'))}">
          <option value="">${esc(pickLobbyText('All Maps', 'همه مپ‌ها'))}</option>
          ${safe.maps
            .map((m) => `<option value="${esc(m.id)}"${String(filters.mapId || '') === String(m.id) ? ' selected' : ''}>${esc(m.name || m.id)}</option>`)
            .join('')}
        </select>
        <select class="input" data-lobby-filter="winnerId" aria-label="${esc(pickLobbyText('Filter by winner', 'فیلتر برنده'))}">
          <option value="">${esc(pickLobbyText('All Winners', 'همه برنده‌ها'))}</option>
          ${safe.teams
            .map((tm) => `<option value="${esc(tm.id)}"${String(filters.winnerId || '') === String(tm.id) ? ' selected' : ''}>${esc(getLocalizedTeamName(tm))}</option>`)
            .join('')}
        </select>
        <button type="button" class="btn btn--ghost btn--sm" data-lobby-clear-filters>
          ${esc(pickLobbyText('Clear', 'پاک کردن'))}
        </button>
      </div>`
    : '';

  const listHtml = displayMatches.length
    ? `<div class="lobby-match-list">${displayMatches
        .map((m) => renderMatchCardHtml(m, lookups, { expanded: expandedIds.has(String(m.id)) }))
        .join('')}</div>`
    : renderLobbyEmptyHtml(
        pickLobbyText('No matches recorded yet', 'هنوز مسابقه‌ای ثبت نشده است'),
        pickLobbyText(
          'Recorded 5v5 lobby games and full scoreboards will appear here automatically.',
          'مسابقات ثبت‌شدهٔ لیگ ۵v۵ و جدول امتیاز بازیکنان به‌صورت خودکار در این بخش نمایش داده می‌شوند.'
        )
      );

  const sectionTitle = isOverview
    ? pickLobbyText('Recent 5v5 Matches', 'آخرین مسابقات ۵v۵')
    : pickLobbyText(`Match History (${filtered.length})`, `آرشیو مسابقات (${fmtDigits(filtered.length)})`);

  const moreLinkHtml =
    isOverview && safe.matches.length > 6
      ? `<a href="/lobby/matches" data-nav-link class="btn btn--outline btn--sm">${esc(pickLobbyText('View All Matches', 'مشاهده همه مسابقات'))}</a>`
      : '';

  return `
    <div class="container lobby-page">
      ${bannerHtml}
      ${overviewStripHtml}
      <section class="stack stack--sm">
        <div class="lobby-section-head">
          <h2 class="lobby-section-title">${esc(sectionTitle)}</h2>
          ${moreLinkHtml}
        </div>
        ${filtersHtml}
        ${listHtml}
      </section>
    </div>`;
}

export async function mount(container, { route } = {}) {
  if (!container) return () => {};
  const isOverview = route?.subKey === 'overview' || route?.name === 'lobby';
  let data = null;
  let error = '';
  let destroyed = false;
  const filters = { query: '', categoryId: '', mapId: '', winnerId: '' };
  const expandedIds = new Set();

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderLobbyMatchesPageHtml({
      data,
      isOverview,
      filters,
      expandedIds,
      readOnly: isLobbyReadOnly(),
      error,
    });
  };

  const load = async (force = false) => {
    error = '';
    container.innerHTML = `<div class="container lobby-page">${renderLobbyBannerHtml({ activeSubKey: isOverview ? 'overview' : 'matches' })}${renderSkeleton('cards', 4)}</div>`;
    try {
      data = await ensureLobbyData({ force });
    } catch (err) {
      error = err?.message || 'Failed to load showcase data.';
    }
    paint();
  };

  const onClick = (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    if (target.closest('[data-lobby-retry]')) {
      void load(true);
      return;
    }

    if (target.closest('[data-lobby-clear-filters]')) {
      filters.query = '';
      filters.categoryId = '';
      filters.mapId = '';
      filters.winnerId = '';
      paint();
      return;
    }

    const toggleBtn = target.closest('[data-toggle-lobby-match]');
    if (toggleBtn) {
      const id = String(toggleBtn.getAttribute('data-toggle-lobby-match') || '');
      if (expandedIds.has(id)) expandedIds.delete(id);
      else expandedIds.add(id);
      paint();
    }
  };

  const onChange = (ev) => {
    const el = ev.target;
    if (!el || !el.getAttribute) return;
    const key = el.getAttribute('data-lobby-filter');
    if (key && key !== 'query' && Object.prototype.hasOwnProperty.call(filters, key)) {
      filters[key] = String(el.value || '');
      paint();
    }
  };

  const onInput = (ev) => {
    const el = ev.target;
    if (!el || !el.getAttribute) return;
    if (el.getAttribute('data-lobby-filter') === 'query') {
      filters.query = String(el.value || '');
      const pos = el.selectionStart;
      paint();
      const nextEl = container.querySelector('[data-lobby-filter="query"]');
      if (nextEl && typeof nextEl.focus === 'function') {
        nextEl.focus();
        try {
          if (typeof pos === 'number') nextEl.setSelectionRange(pos, pos);
        } catch {}
      }
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  container.addEventListener('input', onInput);
  const unsub = subscribe(() => paint(), ['session', 'ui']);

  await load(false);

  return () => {
    destroyed = true;
    container.removeEventListener('click', onClick);
    container.removeEventListener('change', onChange);
    container.removeEventListener('input', onInput);
    unsub();
  };
}
