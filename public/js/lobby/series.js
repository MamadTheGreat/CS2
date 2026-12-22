/* CS2 Coach 5v5 Showcase Series Gallery & Detail Module (v2.0)
 * Groups friendly 5v5 matches by category/series, shows series winners,
 * map chips, participating matches, and top series performers strictly from real data.
 */
import {
  computeLobbyMatchScore,
  ensureLobbyData,
  formatLobbyCount,
  formatLobbyDate,
  formatLobbyTextWithTeamColorsHtml,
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
import { renderMatchCardHtml } from './matches.js';
import { subscribe } from '../core/state.js';
import { esc, fmtDigits, renderSkeleton } from '../core/ui.js';

export function buildSeriesSummaries(data) {
  const safe = normalizeLobbyData(data);
  const teamMap = indexById(safe.teams);
  const mapMap = indexById(safe.maps);
  const playerMap = indexById(safe.players);

  const byCat = new Map();
  for (const cat of safe.categories) {
    byCat.set(String(cat.id), {
      id: String(cat.id),
      name: String(cat.name || cat.id),
      date: String(cat.date || ''),
      matches: [],
    });
  }

  for (const m of safe.matches) {
    const cid = String(m.categoryId || '');
    const bucketKey = cid && byCat.has(cid) ? cid : '__uncategorized__';
    if (!byCat.has(bucketKey)) {
      byCat.set(bucketKey, {
        id: bucketKey,
        name: pickLobbyText('General Friendly Matches', 'مسابقات عمومی دوستانه'),
        date: String(m.date || ''),
        matches: [],
      });
    }
    byCat.get(bucketKey).matches.push(m);
  }

  return Array.from(byCat.values())
    .filter((s) => s.matches.length > 0 || s.id !== '__uncategorized__')
    .map((s) => {
      const sortedMatches = s.matches
        .slice()
        .sort((a, b) => String(b.date || b.id || '').localeCompare(String(a.date || a.id || '')));
      const latestDate = s.date || sortedMatches[0]?.date || '';

      const winsByTeam = new Map();
      const mapNames = new Set();
      const playerTotals = new Map();

      for (const m of sortedMatches) {
        const wId = resolveMatchWinnerId(m);
        if (wId) winsByTeam.set(wId, (winsByTeam.get(wId) || 0) + 1);
        const mp = mapMap.get(String(m.mapId));
        if (mp?.name) mapNames.add(String(mp.name));
        else if (m.mapId) mapNames.add(String(m.mapId));

        if (Array.isArray(m.stats)) {
          for (const st of m.stats) {
            const pid = String(st.playerId || st.name || '');
            if (!pid) continue;
            const prev = playerTotals.get(pid) || {
              id: pid,
              name: String(playerMap.get(pid)?.name || st.name || pid),
              k: 0,
              d: 0,
              adrSum: 0,
              adrCount: 0,
              scoreSum: 0,
              games: 0,
            };
            prev.k += Number(st.k ?? st.kills ?? 0) || 0;
            prev.d += Number(st.d ?? st.deaths ?? 0) || 0;
            if (st.adr !== undefined && st.adr !== null && st.adr !== '') {
              prev.adrSum += Number(st.adr) || 0;
              prev.adrCount += 1;
            }
            prev.scoreSum += computeLobbyMatchScore(st);
            prev.games += 1;
            playerTotals.set(pid, prev);
          }
        }
      }

      const standings = Array.from(winsByTeam.entries())
        .map(([teamId, wins]) => {
          const teamObj = teamMap.get(teamId) || teamId;
          return { teamId, teamObj, name: getLocalizedTeamName(teamObj), wins };
        })
        .sort((a, b) => b.wins - a.wins);

      const leaderTeamObj =
        standings.length && !(standings.length > 1 && standings[0].wins === standings[1].wins)
          ? standings[0].teamObj
          : null;

      const leader = standings.length
        ? standings.length > 1 && standings[0].wins === standings[1].wins
          ? pickLobbyText('Tied Series', 'دسته برابر')
          : standings[0].name
        : pickLobbyText('No Winner Yet', 'بدون برنده');

      const topPlayers = Array.from(playerTotals.values())
        .map((p) => ({
          ...p,
          kd: p.d > 0 ? p.k / p.d : p.k,
          avgAdr: p.adrCount > 0 ? p.adrSum / p.adrCount : null,
          overallScore: p.games > 0 ? Math.round((p.scoreSum / p.games) * 10) / 10 : 0,
        }))
        .sort((a, b) => b.overallScore - a.overallScore || (b.avgAdr ?? -1) - (a.avgAdr ?? -1) || b.kd - a.kd)
        .slice(0, 5);

      return {
        id: s.id,
        name: s.name,
        date: latestDate,
        matches: sortedMatches,
        standings,
        leader,
        leaderTeamObj,
        mapNames: Array.from(mapNames),
        topPlayers,
      };
    })
    .sort((a, b) => String(b.date || b.id).localeCompare(String(a.date || a.id)));
}

export function renderLobbySeriesPageHtml({
  data = null,
  selectedSeriesId = '',
  expandedMatchIds = new Set(),
  readOnly = isLobbyReadOnly(),
  error = '',
} = {}) {
  const safe = normalizeLobbyData(data);
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: 'series', readOnly });

  if (error) {
    return `<div class="container lobby-page">${bannerHtml}${renderLobbyErrorHtml(error)}</div>`;
  }

  const seriesList = buildSeriesSummaries(safe);
  if (!seriesList.length) {
    return `
      <div class="container lobby-page">
        ${bannerHtml}
        ${renderLobbyEmptyHtml(
          pickLobbyText('No series published yet', 'هنوز دسته یا هفته‌ای ثبت نشده است'),
          pickLobbyText(
            'When 5v5 lobby series and match nights are added, their full recap cards and top performers will appear here.',
            'پس از ثبت شب‌های مسابقه و دسته‌ها/هفته‌های لیگ ۵v۵، کارت‌های خلاصه و برترین بازیکنان هر هفته اینجا نمایش داده می‌شوند.'
          )
        )}
      </div>`;
  }

  const activeSeries = seriesList.find((s) => s.id === selectedSeriesId) || seriesList[0];
  const lookups = {
    teamMap: indexById(safe.teams),
    mapMap: indexById(safe.maps),
    catMap: indexById(safe.categories),
    playerMap: indexById(safe.players),
  };

  const gridHtml = seriesList
    .map((s) => {
      const isActive = s.id === activeSeries.id;
      const leaderHtml = s.leaderTeamObj ? renderTeamNameHtml(s.leaderTeamObj) : esc(s.leader);
      const mapsHtml = s.mapNames
        .slice(0, 4)
        .map((mn) => `<span class="lobby-chip dir-ltr">${esc(mn)}</span>`)
        .join('');
      return `
        <button
          type="button"
          class="lobby-series-card${isActive ? ' is-active' : ''}"
          data-select-series="${esc(s.id)}"
          aria-pressed="${isActive ? 'true' : 'false'}"
        >
          <div class="lobby-series-card__head">
            <div>
              <h2 class="lobby-series-card__title">${formatLobbyTextWithTeamColorsHtml(s.name)}</h2>
              <div class="lobby-series-card__date">${esc(formatLobbyDate(s.date))}</div>
            </div>
            <span class="lobby-chip">${esc(pickLobbyText(`${s.matches.length} games`, `${fmtDigits(s.matches.length)} بازی`))}</span>
          </div>
          <div class="lobby-series-card__score">
            <span class="text-muted">${esc(pickLobbyText('Series Leader', 'پیشتاز دسته/هفته'))}</span>
            <strong class="text-accent">${leaderHtml}</strong>
          </div>
          ${mapsHtml ? `<div class="lobby-series-card__chips">${mapsHtml}</div>` : ''}
        </button>`;
    })
    .join('');

  const topPlayersHtml = activeSeries.topPlayers.length
    ? `
      <div class="lobby-scoreboard-wrap">
        <table class="lobby-table">
          <thead>
            <tr>
              <th>${esc(pickLobbyText('Top Performer', 'برترین بازیکن'))}</th>
              <th class="num">${esc(pickLobbyText('Overall Score', 'امتیاز کلی'))}</th>
              <th class="num">${esc(pickLobbyText('Games', 'بازی'))}</th>
              <th class="num">K / D</th>
              <th class="num">K/D</th>
              <th class="num">ADR</th>
            </tr>
          </thead>
          <tbody>
            ${activeSeries.topPlayers
              .map(
                (p) => `
                  <tr>
                    <td><a href="/lobby/players/${encodeURIComponent(p.id)}" data-nav-link class="lobby-table__player-link">${esc(p.name)}</a></td>
                    <td class="num"><span class="lobby-score-pill dir-ltr">${esc(fmtDigits(p.overallScore.toFixed(1)))}</span></td>
                    <td class="num"><span class="dir-ltr">${esc(formatLobbyCount(p.games))}</span></td>
                    <td class="num"><span class="dir-ltr">${esc(fmtDigits(`${p.k} / ${p.d}`))}</span></td>
                    <td class="num"><span class="dir-ltr">${esc(fmtDigits(p.kd.toFixed(2)))}</span></td>
                    <td class="num"><span class="dir-ltr">${esc(p.avgAdr !== null ? fmtDigits(p.avgAdr.toFixed(0)) : '—')}</span></td>
                  </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`
    : '';

  const detailMatchesHtml = activeSeries.matches.length
    ? `<div class="lobby-match-list">${activeSeries.matches
        .map((m) => renderMatchCardHtml(m, lookups, { expanded: expandedMatchIds.has(String(m.id)) }))
        .join('')}</div>`
    : `<p class="text-sm text-muted">${esc(pickLobbyText('No matches recorded inside this series yet.', 'هنوز مسابقه‌ای در این دسته/هفته ثبت نشده است.'))}</p>`;

  return `
    <div class="container lobby-page">
      ${bannerHtml}
      <section class="stack stack--sm">
        <div class="lobby-section-head">
          <h2 class="lobby-section-title">${esc(pickLobbyText(`Series Gallery (${seriesList.length})`, `دسته‌ها/هفته‌ها (${fmtDigits(seriesList.length)})`))}</h2>
        </div>
        <div class="lobby-series-grid">${gridHtml}</div>
      </section>

      <section class="lobby-series-detail" aria-label="${esc(activeSeries.name)}">
        <div class="lobby-section-head">
          <div>
            <h2 class="lobby-section-title">${formatLobbyTextWithTeamColorsHtml(activeSeries.name)}</h2>
            <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(formatLobbyDate(activeSeries.date))} · ${activeSeries.leaderTeamObj ? renderTeamNameHtml(activeSeries.leaderTeamObj) : esc(activeSeries.leader)}</p>
          </div>
          <span class="lobby-badge">${esc(pickLobbyText(`${activeSeries.matches.length} Matches`, `${fmtDigits(activeSeries.matches.length)} مسابقه`))}</span>
        </div>
        ${topPlayersHtml}
        ${detailMatchesHtml}
      </section>
    </div>`;
}

export async function mount(container) {
  if (!container) return () => {};
  let data = null;
  let error = '';
  let selectedSeriesId = '';
  let destroyed = false;
  const expandedMatchIds = new Set();

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderLobbySeriesPageHtml({
      data,
      selectedSeriesId,
      expandedMatchIds,
      readOnly: isLobbyReadOnly(),
      error,
    });
  };

  const load = async (force = false) => {
    error = '';
    container.innerHTML = `<div class="container lobby-page">${renderLobbyBannerHtml({ activeSubKey: 'series' })}${renderSkeleton('cards', 3)}</div>`;
    try {
      data = await ensureLobbyData({ force });
    } catch (err) {
      error = err?.message || 'Failed to load series data.';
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

    const selBtn = target.closest('[data-select-series]');
    if (selBtn) {
      selectedSeriesId = String(selBtn.getAttribute('data-select-series') || '');
      paint();
      return;
    }

    const toggleBtn = target.closest('[data-toggle-lobby-match]');
    if (toggleBtn) {
      const id = String(toggleBtn.getAttribute('data-toggle-lobby-match') || '');
      if (expandedMatchIds.has(id)) expandedMatchIds.delete(id);
      else expandedMatchIds.add(id);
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
