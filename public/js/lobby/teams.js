/* CS2 Coach 5v5 Showcase Teams Head-to-Head Comparison (v2.0)
 * Compares the two friendly lobby teams across wins, total rounds, map breakdown, and recent clashes.
 */
import {
  ensureLobbyData,
  formatLobbyCount,
  formatLobbyDate,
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
  resolveTeamLogoUrl,
} from './banner.js';
import { subscribe } from '../core/state.js';
import { esc, fmtDigits, renderSkeleton } from '../core/ui.js';

export function computeTeamsHeadToHead(data) {
  const safe = normalizeLobbyData(data);
  const teamA = safe.teams[0] || { id: 'team-a', name: pickLobbyText('Team A', 'تیم A') };
  const teamB = safe.teams[1] || { id: 'team-b', name: pickLobbyText('Team B', 'تیم B') };
  const mapMap = indexById(safe.maps);

  let winsA = 0;
  let winsB = 0;
  let ties = 0;
  let roundsA = 0;
  let roundsB = 0;
  const byMap = new Map();
  const clashes = [];

  for (const m of safe.matches) {
    const t1 = String(m.team1Id || '');
    const t2 = String(m.team2Id || '');
    const matchesPair =
      (t1 === String(teamA.id) && t2 === String(teamB.id)) ||
      (t1 === String(teamB.id) && t2 === String(teamA.id));
    if (!matchesPair) continue;

    const aIsFirst = t1 === String(teamA.id);
    const sA = Number(aIsFirst ? m.score1 : m.score2) || 0;
    const sB = Number(aIsFirst ? m.score2 : m.score1) || 0;
    roundsA += sA;
    roundsB += sB;

    const wId = resolveMatchWinnerId(m);
    if (wId === String(teamA.id)) winsA += 1;
    else if (wId === String(teamB.id)) winsB += 1;
    else ties += 1;

    const mKey = String(m.mapId || 'unknown');
    const mp = byMap.get(mKey) || {
      mapId: mKey,
      mapObj: mapMap.get(mKey) || { id: mKey, name: mKey },
      name: String(mapMap.get(mKey)?.name || mKey),
      games: 0,
      winsA: 0,
      winsB: 0,
      ties: 0,
    };
    mp.games += 1;
    if (wId === String(teamA.id)) mp.winsA += 1;
    else if (wId === String(teamB.id)) mp.winsB += 1;
    else mp.ties += 1;
    byMap.set(mKey, mp);

    clashes.push({
      id: m.id,
      date: m.date,
      mapName: String(mapMap.get(mKey)?.name || mKey),
      scoreA: sA,
      scoreB: sB,
      winnerId: wId,
    });
  }

  clashes.sort((a, b) => String(b.date || b.id).localeCompare(String(a.date || a.id)));
  const totalDecided = winsA + winsB;
  const pctA = totalDecided > 0 ? Math.round((winsA / totalDecided) * 100) : 50;
  const pctB = 100 - pctA;

  return {
    teamA,
    teamB,
    winsA,
    winsB,
    ties,
    roundsA,
    roundsB,
    totalMatches: clashes.length,
    pctA,
    pctB,
    byMap: Array.from(byMap.values()).sort((a, b) => b.games - a.games),
    clashes,
  };
}

export function renderLobbyTeamsPageHtml({
  data = null,
  readOnly = isLobbyReadOnly(),
  error = '',
} = {}) {
  const safe = normalizeLobbyData(data);
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: 'teams', readOnly });

  if (error) {
    return `<div class="container lobby-page">${bannerHtml}${renderLobbyErrorHtml(error)}</div>`;
  }

  const h2h = computeTeamsHeadToHead(safe);

  const mapBreakdownHtml = h2h.byMap.length
    ? `
      <section class="stack stack--sm">
        <h2 class="lobby-section-title">${esc(pickLobbyText('Head-to-Head by Map', 'مقایسه رو در رو به تفکیک مپ'))}</h2>
        <div class="h2h-map-grid">
          ${h2h.byMap
            .map((mp) => {
              const tot = Math.max(1, mp.winsA + mp.winsB);
              const wPctA = Math.round((mp.winsA / tot) * 100);
              const mapBgUrl = getLobbyMapThumbUrl(mp.mapObj || { id: mp.mapId, name: mp.name });
              return `
                <article class="h2h-map-card">
                  <img class="h2h-map-card__bg" src="${esc(mapBgUrl)}" alt="" loading="lazy" aria-hidden="true">
                  <div class="h2h-map-card__scrim" aria-hidden="true"></div>
                  <div class="h2h-map-card__body">
                    <div class="lobby-section-head">
                      <strong class="dir-ltr">${esc(mp.name)}</strong>
                      <span class="text-xs text-muted">${esc(pickLobbyText(`${mp.games} games`, `${fmtDigits(mp.games)} بازی`))}</span>
                    </div>
                    <div class="lobby-section-head text-sm num">
                      <span>${esc(formatLobbyCount(mp.winsA))}</span>
                      <span class="text-muted">—</span>
                      <span>${esc(formatLobbyCount(mp.winsB))}</span>
                    </div>
                    <div class="h2h-bar" aria-hidden="true">
                      <div class="h2h-bar__a" style="width:${wPctA}%"></div>
                      <div class="h2h-bar__b" style="width:${100 - wPctA}%"></div>
                    </div>
                  </div>
                </article>`;
            })
            .join('')}
        </div>
      </section>`
    : '';

  const clashesHtml = h2h.clashes.length
    ? `
      <section class="lobby-series-detail">
        <h2 class="lobby-section-title">${esc(pickLobbyText('Recent Clashes', 'آخرین تقابل‌ها'))}</h2>
        <div class="lobby-scoreboard-wrap">
          <table class="lobby-table">
            <thead>
              <tr>
                <th>${esc(pickLobbyText('Map', 'مپ'))}</th>
                <th>${esc(pickLobbyText('Date', 'تاریخ'))}</th>
                <th class="num">${renderTeamNameHtml(h2h.teamA)}</th>
                <th class="num">${renderTeamNameHtml(h2h.teamB)}</th>
              </tr>
            </thead>
            <tbody>
              ${h2h.clashes
                .slice(0, 12)
                .map(
                  (c) => `
                    <tr>
                      <td><span class="dir-ltr">${esc(c.mapName)}</span></td>
                      <td>${esc(formatLobbyDate(c.date))}</td>
                      <td class="num${c.winnerId === String(h2h.teamA.id) ? ' text-accent' : ''}"><span class="dir-ltr">${esc(formatLobbyCount(c.scoreA))}</span></td>
                      <td class="num${c.winnerId === String(h2h.teamB.id) ? ' text-accent' : ''}"><span class="dir-ltr">${esc(formatLobbyCount(c.scoreB))}</span></td>
                    </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>`
    : renderLobbyEmptyHtml(
        pickLobbyText('No head-to-head matches yet', 'هنوز تقابلی بین دو تیم ثبت نشده است'),
        pickLobbyText('Head-to-head stats and map breakdowns will appear once friendly matches are logged.', 'پس از ثبت مسابقات دوستانه، آمار رو در رو و تفکیک مپ‌ها اینجا نمایش داده می‌شود.')
      );

  const logoA = resolveTeamLogoUrl(h2h.teamA);
  const logoB = resolveTeamLogoUrl(h2h.teamB);
  const teamAName = getLocalizedTeamName(h2h.teamA);
  const teamBName = getLocalizedTeamName(h2h.teamB);

  return `
    <div class="container lobby-page">
      ${bannerHtml}
      <section class="h2h-banner" aria-label="${esc(pickLobbyText('Team head-to-head summary', 'خلاصه تقابل دو تیم'))}">
        <div class="h2h-team">
          ${logoA ? `<img class="h2h-team__bg-logo" src="${esc(logoA)}" alt="" aria-hidden="true" loading="lazy">` : ''}
          <div class="h2h-team__content">
            <h2 class="h2h-team__name">${esc(teamAName)}</h2>
            <span class="text-xs text-muted">${esc(pickLobbyText(`${h2h.roundsA} total rounds`, `${fmtDigits(h2h.roundsA)} راند مجموع`))}</span>
          </div>
        </div>
        <div class="h2h-score">
          <span>${esc(formatLobbyCount(h2h.winsA))}</span>
          <span class="text-muted">:</span>
          <span>${esc(formatLobbyCount(h2h.winsB))}</span>
        </div>
        <div class="h2h-team">
          ${logoB ? `<img class="h2h-team__bg-logo" src="${esc(logoB)}" alt="" aria-hidden="true" loading="lazy">` : ''}
          <div class="h2h-team__content">
            <h2 class="h2h-team__name">${esc(teamBName)}</h2>
            <span class="text-xs text-muted">${esc(pickLobbyText(`${h2h.roundsB} total rounds`, `${fmtDigits(h2h.roundsB)} راند مجموع`))}</span>
          </div>
        </div>
      </section>
      <div class="h2h-bar" aria-hidden="true">
        <div class="h2h-bar__a" style="width:${h2h.pctA}%"></div>
        <div class="h2h-bar__b" style="width:${h2h.pctB}%"></div>
      </div>
      ${mapBreakdownHtml}
      ${clashesHtml}
    </div>`;
}

export async function mount(container) {
  if (!container) return () => {};
  let data = null;
  let error = '';
  let destroyed = false;

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderLobbyTeamsPageHtml({
      data,
      readOnly: isLobbyReadOnly(),
      error,
    });
  };

  const load = async (force = false) => {
    error = '';
    container.innerHTML = `<div class="container lobby-page">${renderLobbyBannerHtml({ activeSubKey: 'teams' })}${renderSkeleton('cards', 3)}</div>`;
    try {
      data = await ensureLobbyData({ force });
    } catch (err) {
      error = err?.message || 'Failed to load teams comparison.';
    }
    paint();
  };

  const onClick = (ev) => {
    if (ev.target?.closest?.('[data-lobby-retry]')) void load(true);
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
