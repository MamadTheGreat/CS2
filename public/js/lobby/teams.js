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

  const getTeamThermalRole = (team) => {
    const raw = `${team?.id || ''} ${team?.tag || ''} ${team?.name || ''}`.toLowerCase();
    if (raw.includes('fartang') || raw.includes('فرتنگ')) return 'fartang';
    if (raw.includes('bahare') || raw.includes('بهاره')) return 'bahare';
    return '';
  };
  const roleA = getTeamThermalRole(h2h.teamA) || 'fartang';
  const roleB = getTeamThermalRole(h2h.teamB) || 'bahare';

  const renderThermalBarHtml = (winsA, winsB, opts = {}) => {
    const totalDecided = (Number(winsA) || 0) + (Number(winsB) || 0);
    if (totalDecided <= 0) {
      return `<div class="h2h-bar h2h-bar--neutral" aria-hidden="true"></div>`;
    }
    const pctA = Math.round(((Number(winsA) || 0) / totalDecided) * 100);
    const pctB = 100 - pctA;
    const isRtl = typeof document !== 'undefined'
      ? (document.documentElement?.getAttribute('dir') === 'rtl' || document.body?.dir === 'rtl')
      : (typeof window !== 'undefined' && window.CS2I18n?.getLocale?.() !== 'en');
    const colorA = roleA === 'bahare' ? '#B4F71E' : '#E52131';
    const colorB = roleB === 'fartang' ? '#E52131' : '#B4F71E';
    const leftPct = isRtl ? pctB : pctA;
    const leftColor = isRtl ? colorB : colorA;
    const rightColor = isRtl ? colorA : colorB;
    const gradient =
      leftPct <= 0
        ? rightColor
        : leftPct >= 100
          ? leftColor
          : `linear-gradient(90deg, ${leftColor} 0%, ${leftColor} ${Math.max(0, leftPct - 4)}%, ${rightColor} ${Math.min(100, leftPct + 4)}%, ${rightColor} 100%)`;
    const cls = opts.compact ? 'h2h-bar h2h-bar--thermal h2h-bar--compact' : 'h2h-bar h2h-bar--thermal';
    const ariaTitle = `${getLocalizedTeamName(h2h.teamA)} ${pctA}% — ${getLocalizedTeamName(h2h.teamB)} ${pctB}%`;
    return `
      <div class="${cls}" style="background:${gradient};" title="${esc(ariaTitle)}" aria-label="${esc(ariaTitle)}">
        <div class="h2h-bar__a h2h-bar__seg--${esc(roleA)}" style="width:${pctA}%"></div>
        <div class="h2h-bar__b h2h-bar__seg--${esc(roleB)}" style="width:${pctB}%"></div>
      </div>`;
  };

  const mapBreakdownHtml = h2h.byMap.length
    ? `
      <section class="stack stack--sm">
        <h2 class="lobby-section-title">${esc(pickLobbyText('Head-to-Head by Map', 'مقایسه رو در رو به تفکیک مپ'))}</h2>
        <div class="h2h-map-grid">
          ${h2h.byMap
            .map((mp) => {
              const tot = mp.winsA + mp.winsB;
              const wPctA = tot > 0 ? Math.round((mp.winsA / tot) * 100) : 0;
              const wPctB = tot > 0 ? 100 - wPctA : 0;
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
                      <span class="h2h-map-stat h2h-map-stat--${esc(roleA)}">${esc(formatLobbyCount(mp.winsA))}${tot > 0 ? ` <small>(${esc(fmtDigits(`${wPctA}%`))})</small>` : ''}</span>
                      <span class="text-muted">—</span>
                      <span class="h2h-map-stat h2h-map-stat--${esc(roleB)}">${esc(formatLobbyCount(mp.winsB))}${tot > 0 ? ` <small>(${esc(fmtDigits(`${wPctB}%`))})</small>` : ''}</span>
                    </div>
                    ${renderThermalBarHtml(mp.winsA, mp.winsB, { compact: true })}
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
      ${renderThermalBarHtml(h2h.winsA, h2h.winsB)}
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
