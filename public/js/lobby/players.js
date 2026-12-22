/* CS2 Coach 5v5 Showcase Players Leaderboard & Member Profile (v2.0)
 * Handles /lobby/players (sortable leaderboard) and /lobby/players/:id (member profile).
 * Renders Gold medal artwork badges inline beside Gold holders and player/team-logo avatars.
 */
import {
  computeDynamicGoldMedals,
  computeLobbyMatchScore,
  ensureLobbyData,
  formatLobbyCount,
  formatLobbyDate,
  GOLD_MEDAL_IMAGES,
  GOLD_MEDAL_LABELS,
  indexById,
  isLobbyReadOnly,
  normalizeLobbyData,
  pickLobbyText,
  renderLobbyBannerHtml,
  renderLobbyEmptyHtml,
  renderLobbyErrorHtml,
  resolveMatchWinnerId,
  resolveTeamLogoUrl,
} from './banner.js';
import { getState, subscribe } from '../core/state.js';
import { esc, fmtDigits, renderSkeleton } from '../core/ui.js';

function renderGoldMedalsInlineHtml(goldMedals) {
  if (!Array.isArray(goldMedals) || !goldMedals.length) return '';
  const badges = goldMedals
    .map((gm) => {
      const lbl = GOLD_MEDAL_LABELS[gm.medalKey];
      const title = lbl ? pickLobbyText(lbl.en, lbl.fa) : String(gm.medalKey || 'Gold Medal');
      const fullTitle = gm.valueLabel ? `${title} (${gm.valueLabel})` : title;
      const imgUrl = GOLD_MEDAL_IMAGES[gm.medalKey] || '';
      if (!imgUrl) return '';
      return `<span class="lobby-gold-badge" title="${esc(fullTitle)}" aria-label="${esc(fullTitle)}">
        <img class="lobby-gold-badge__img" src="${esc(encodeURI(imgUrl))}" alt="${esc(title)}" width="22" height="22" loading="lazy">
      </span>`;
    })
    .filter(Boolean)
    .join('');
  return badges ? `<span class="lobby-gold-badges">${badges}</span>` : '';
}

export function aggregateLobbyPlayers(data) {
  const safe = normalizeLobbyData(data);
  const dynamicGold = computeDynamicGoldMedals(safe);
  const goldByPlayer = new Map();
  const seenGoldKeys = new Set();
  for (const gm of dynamicGold) {
    const pid = String(gm.playerId || '');
    if (!pid) continue;
    seenGoldKeys.add(String(gm.medalKey || ''));
    if (!goldByPlayer.has(pid)) goldByPlayer.set(pid, []);
    goldByPlayer.get(pid).push(gm);
  }

  const medalsByPlayer = new Map();
  for (const md of safe.medals) {
    const pid = String(md.playerId || '');
    if (!pid) continue;
    if (String(md.scope || '') === 'overall' && seenGoldKeys.has(String(md.medalKey || ''))) continue;
    medalsByPlayer.set(pid, (medalsByPlayer.get(pid) || 0) + 1);
  }
  for (const [pid, list] of goldByPlayer.entries()) {
    medalsByPlayer.set(pid, (medalsByPlayer.get(pid) || 0) + list.length);
  }

  const teamMap = indexById(safe.teams);
  let curSess = null;
  try {
    curSess = getState()?.session || null;
  } catch {
    curSess = null;
  }
  const sessPid = curSess?.isLobbyMember ? String(curSess?.player?.id || '') : '';
  const sessAvatar = sessPid
    ? String(curSess?.user?.photoURL || curSess?.user?.avatarUrl || curSess?.player?.avatarUrl || curSess?.player?.image || '').trim()
    : '';

  const rowsById = new Map();
  for (const p of safe.players) {
    const id = String(p.id);
    const explicitImg = String(p.image || p.avatarUrl || '').trim();
    rowsById.set(id, {
      id,
      name: String(p.name || id),
      teamId: String(p.teamId || ''),
      image: explicitImg || (sessPid === id ? sessAvatar : ''),
      teamCounts: new Map(),
      games: 0,
      wins: 0,
      k: 0,
      d: 0,
      a: 0,
      adrSum: 0,
      adrCount: 0,
      hsSum: 0,
      hsCount: 0,
      scoreSum: 0,
      mvps: 0,
      medalsCount: medalsByPlayer.get(id) || 0,
      goldMedals: goldByPlayer.get(id) || [],
      personalSummary: p.personalSummary || null,
      recentMatches: [],
    });
  }

  for (const m of safe.matches) {
    if (!Array.isArray(m.stats)) continue;
    const wId = resolveMatchWinnerId(m);
    for (const s of m.stats) {
      const pid = String(s.playerId || '');
      if (!pid || !rowsById.has(pid)) continue;
      const r = rowsById.get(pid);
      r.games += 1;
      const stTeamId = String(s.teamId || '');
      if (stTeamId) r.teamCounts.set(stTeamId, (r.teamCounts.get(stTeamId) || 0) + 1);
      if (wId && stTeamId === wId) r.wins += 1;
      r.k += Number(s.k ?? s.kills ?? 0) || 0;
      r.d += Number(s.d ?? s.deaths ?? 0) || 0;
      r.a += Number(s.a ?? s.assists ?? 0) || 0;
      r.mvps += Number(s.mvps ?? s.mvp ?? 0) || 0;
      if (s.adr !== undefined && s.adr !== null && s.adr !== '') {
        r.adrSum += Number(s.adr) || 0;
        r.adrCount += 1;
      }
      if (s.hs !== undefined && s.hs !== null && s.hs !== '') {
        r.hsSum += Number(s.hs) || 0;
        r.hsCount += 1;
      }
      r.scoreSum += computeLobbyMatchScore(s);
      r.recentMatches.push({ match: m, stat: s });
    }
  }

  return Array.from(rowsById.values()).map((r) => {
    let resolvedTeamId = r.teamId;
    if (!resolvedTeamId && r.teamCounts.size) {
      resolvedTeamId = Array.from(r.teamCounts.entries()).sort((a, b) => b[1] - a[1])[0][0];
    }
    const teamObj = resolvedTeamId ? (teamMap.get(resolvedTeamId) || resolvedTeamId) : '';
    const teamLogoUrl = resolveTeamLogoUrl(teamObj);
    return {
      ...r,
      teamId: resolvedTeamId,
      teamLogoUrl,
      kd: r.d > 0 ? r.k / r.d : r.k,
      winRate: r.games > 0 ? (r.wins / r.games) * 100 : 0,
      avgAdr: r.adrCount > 0 ? r.adrSum / r.adrCount : null,
      avgHs: r.hsCount > 0 ? r.hsSum / r.hsCount : null,
      overallScore: r.games > 0 ? Math.round((r.scoreSum / r.games) * 10) / 10 : 0,
      recentMatches: r.recentMatches
        .slice()
        .sort((a, b) => String(b.match.date || b.match.id).localeCompare(String(a.match.date || a.match.id))),
    };
  });
}

function isSafeAvatarSrc(src) {
  return /^https?:\/\//i.test(src) || /^data:image\//i.test(src) || /^\/assets\//i.test(src);
}

function getAvatarHtml(player, size = 'lg') {
  const baseCls = size === 'sm' ? 'lobby-table__avatar' : 'lobby-avatar';
  const rawImg = String(player?.image || '').trim();
  const safeImg = isSafeAvatarSrc(rawImg) ? rawImg : '';
  if (safeImg) {
    return `<img class="${baseCls}" src="${esc(safeImg)}" alt="${esc(player.name)}" loading="lazy" referrerpolicy="no-referrer">`;
  }
  const teamLogo = String(player?.teamLogoUrl || '').trim();
  const safeLogo = isSafeAvatarSrc(teamLogo) ? teamLogo : '';
  if (safeLogo) {
    return `<img class="${baseCls} ${baseCls}--team" src="${esc(safeLogo)}" alt="${esc(player.name)}" loading="lazy" referrerpolicy="no-referrer">`;
  }
  const initials = String(player?.name || 'P').trim().slice(0, 2).toUpperCase();
  return `<div class="${baseCls}" aria-hidden="true">${esc(initials)}</div>`;
}

export function renderLobbyPlayersPageHtml({
  data = null,
  playerId = '',
  query = '',
  sortBy = 'overall',
  readOnly = isLobbyReadOnly(),
  error = '',
} = {}) {
  const safe = normalizeLobbyData(data);
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: 'players', readOnly });

  if (error) {
    return `<div class="container lobby-page">${bannerHtml}${renderLobbyErrorHtml(error)}</div>`;
  }

  const allPlayers = aggregateLobbyPlayers(safe);
  const mapMap = indexById(safe.maps);

  if (playerId) {
    const p = allPlayers.find((x) => x.id === String(playerId));
    if (!p) {
      return `
        <div class="container lobby-page">
          ${bannerHtml}
          ${renderLobbyEmptyHtml(
            pickLobbyText('Player not found', 'بازیکن یافت نشد'),
            pickLobbyText('This player profile does not exist in the 5v5 showcase.', 'این پروفایل در ویترین ۵v۵ موجود نیست.')
          )}
        </div>`;
    }

    const summaryCard = p.personalSummary?.enabled && p.personalSummary?.summary
      ? `
        <section class="lobby-series-detail">
          <h2 class="lobby-section-title">${esc(pickLobbyText('Shared Personal Summary', 'خلاصهٔ به‌اشتراک‌گذاشته‌شدهٔ شخصی'))}</h2>
          <div class="lobby-kpi-grid">
            <div class="lobby-kpi">
              <div class="lobby-kpi__label">${esc(pickLobbyText('Matches', 'بازی‌ها'))}</div>
              <div class="lobby-kpi__value">${esc(formatLobbyCount(p.personalSummary.summary.totalMatches || 0))}</div>
            </div>
            <div class="lobby-kpi">
              <div class="lobby-kpi__label">${esc(pickLobbyText('Win Rate', 'نرخ برد'))}</div>
              <div class="lobby-kpi__value">${esc(fmtDigits(`${Number(p.personalSummary.summary.winRatePct || 0).toFixed(0)}%`))}</div>
            </div>
            <div class="lobby-kpi">
              <div class="lobby-kpi__label">K/D</div>
              <div class="lobby-kpi__value">${esc(fmtDigits(Number(p.personalSummary.summary.kd || 0).toFixed(2)))}</div>
            </div>
            <div class="lobby-kpi">
              <div class="lobby-kpi__label">ADR</div>
              <div class="lobby-kpi__value">${esc(fmtDigits(Number(p.personalSummary.summary.adr || 0).toFixed(0)))}</div>
            </div>
          </div>
        </section>`
      : '';

    const historyRows = p.recentMatches.slice(0, 15).map(({ match, stat }) => {
      const mp = mapMap.get(String(match.mapId));
      const wId = resolveMatchWinnerId(match);
      const won = Boolean(wId && String(stat.teamId || '') === wId);
      const k = Number(stat.k ?? stat.kills ?? 0) || 0;
      const d = Number(stat.d ?? stat.deaths ?? 0) || 0;
      const a = Number(stat.a ?? stat.assists ?? 0) || 0;
      const kd = d > 0 ? (k / d).toFixed(2) : k.toFixed(2);
      return `
        <tr>
          <td><span class="dir-ltr">${esc(mp?.name || match.mapId || '—')}</span></td>
          <td>${esc(formatLobbyDate(match.date))}</td>
          <td><span class="status-label ${won ? 'status-label--ok' : 'status-label--danger'}">${esc(won ? pickLobbyText('Win', 'برد') : pickLobbyText('Loss', 'باخت'))}</span></td>
          <td class="num"><span class="dir-ltr">${esc(fmtDigits(`${k} / ${d} / ${a}`))}</span></td>
          <td class="num"><span class="dir-ltr">${esc(fmtDigits(kd))}</span></td>
          <td class="num"><span class="dir-ltr">${esc(stat.adr !== undefined && stat.adr !== '' ? fmtDigits(Number(stat.adr).toFixed(0)) : '—')}</span></td>
        </tr>`;
    }).join('');

    return `
      <div class="container lobby-page">
        ${bannerHtml}
        <div class="lobby-section-head">
          <a href="/lobby/players" data-nav-link class="btn btn--ghost btn--sm">${esc(pickLobbyText('← Back to Leaderboard', 'بازگشت به جدول بازیکنان ←'))}</a>
          <a href="/lobby/medals" data-nav-link class="btn btn--outline btn--sm">${esc(pickLobbyText(`Medals (${p.medalsCount})`, `مدال‌ها (${fmtDigits(p.medalsCount)})`))}</a>
        </div>

        <section class="lobby-player-hero">
          <div class="lobby-player-hero__id">
            ${getAvatarHtml(p, 'lg')}
            <div>
              <h2 class="lobby-section-title lobby-player-name-cell">${esc(p.name)}${renderGoldMedalsInlineHtml(p.goldMedals)}</h2>
              <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(pickLobbyText(`${p.games} club matches · ${p.wins} wins`, `${fmtDigits(p.games)} مسابقه · ${fmtDigits(p.wins)} برد`))}</p>
            </div>
          </div>
          <span class="lobby-badge">${esc(pickLobbyText(`${p.medalsCount} Medals`, `${fmtDigits(p.medalsCount)} مدال`))}</span>
        </section>

        <section class="lobby-kpi-grid">
          <div class="lobby-kpi">
            <div class="lobby-kpi__label">${esc(pickLobbyText('Overall Score', 'امتیاز کلی'))}</div>
            <div class="lobby-kpi__value">${esc(fmtDigits(p.overallScore.toFixed(1)))}</div>
          </div>
          <div class="lobby-kpi">
            <div class="lobby-kpi__label">K/D</div>
            <div class="lobby-kpi__value">${esc(fmtDigits(p.kd.toFixed(2)))}</div>
          </div>
          <div class="lobby-kpi">
            <div class="lobby-kpi__label">ADR</div>
            <div class="lobby-kpi__value">${esc(p.avgAdr !== null ? fmtDigits(p.avgAdr.toFixed(1)) : '—')}</div>
          </div>
          <div class="lobby-kpi">
            <div class="lobby-kpi__label">${esc(pickLobbyText('Win Rate', 'نرخ برد'))}</div>
            <div class="lobby-kpi__value">${esc(fmtDigits(`${p.winRate.toFixed(0)}%`))}</div>
          </div>
        </section>

        ${summaryCard}

        <section class="lobby-series-detail">
          <h2 class="lobby-section-title">${esc(pickLobbyText('Recent Matches', 'آخرین مسابقات'))}</h2>
          ${
            historyRows
              ? `<div class="lobby-scoreboard-wrap"><table class="lobby-table"><thead><tr><th>${esc(pickLobbyText('Map', 'مپ'))}</th><th>${esc(pickLobbyText('Date', 'تاریخ'))}</th><th>${esc(pickLobbyText('Result', 'نتیجه'))}</th><th class="num">K / D / A</th><th class="num">K/D</th><th class="num">ADR</th></tr></thead><tbody>${historyRows}</tbody></table></div>`
              : `<p class="text-sm text-muted">${esc(pickLobbyText('No matches recorded yet.', 'هنوز مسابقه‌ای ثبت نشده است.'))}</p>`
          }
        </section>
      </div>`;
  }

  const q = String(query || '').trim().toLowerCase();
  const filtered = allPlayers
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      if (sortBy === 'adr') return (b.avgAdr ?? -1) - (a.avgAdr ?? -1) || b.overallScore - a.overallScore || b.kd - a.kd;
      if (sortBy === 'kd') return b.kd - a.kd || b.overallScore - a.overallScore;
      if (sortBy === 'wr') return b.winRate - a.winRate || b.overallScore - a.overallScore;
      if (sortBy === 'games') return b.games - a.games || b.overallScore - a.overallScore;
      if (sortBy === 'medals') return b.medalsCount - a.medalsCount || b.overallScore - a.overallScore;
      return b.overallScore - a.overallScore || (b.avgAdr ?? -1) - (a.avgAdr ?? -1) || b.kd - a.kd || b.games - a.games;
    });

  return `
    <div class="container lobby-page">
      ${bannerHtml}
      <div class="lobby-player-toolbar">
        <h2 class="lobby-section-title">${esc(pickLobbyText(`Leaderboard (${filtered.length})`, `جدول بازیکنان (${fmtDigits(filtered.length)})`))}</h2>
        <div class="settings-row">
          <input class="input" type="search" data-players-search value="${esc(query)}" placeholder="${esc(pickLobbyText('Search player...', 'جستجوی بازیکن...'))}">
          <select class="input" data-players-sort aria-label="${esc(pickLobbyText('Sort players', 'مرتب‌سازی'))}">
            <option value="overall"${sortBy === 'overall' ? ' selected' : ''}>${esc(pickLobbyText('Overall Score', 'امتیاز کلی'))}</option>
            <option value="adr"${sortBy === 'adr' ? ' selected' : ''}>ADR</option>
            <option value="kd"${sortBy === 'kd' ? ' selected' : ''}>K/D</option>
            <option value="wr"${sortBy === 'wr' ? ' selected' : ''}>${esc(pickLobbyText('Win Rate', 'نرخ برد'))}</option>
            <option value="games"${sortBy === 'games' ? ' selected' : ''}>${esc(pickLobbyText('Matches', 'تعداد بازی'))}</option>
            <option value="medals"${sortBy === 'medals' ? ' selected' : ''}>${esc(pickLobbyText('Medals', 'مدال‌ها'))}</option>
          </select>
        </div>
      </div>

      ${
        filtered.length
          ? `
            <div class="lobby-series-detail">
              <div class="lobby-scoreboard-wrap">
                <table class="lobby-table">
                  <thead>
                    <tr>
                      <th class="num">#</th>
                      <th>${esc(pickLobbyText('Player', 'بازیکن'))}</th>
                      <th class="num">${esc(pickLobbyText('Overall Score', 'امتیاز کلی'))}</th>
                      <th class="num">${esc(pickLobbyText('Games', 'بازی'))}</th>
                      <th class="num">${esc(pickLobbyText('Win %', 'برد٪'))}</th>
                      <th class="num">K/D</th>
                      <th class="num">ADR</th>
                      <th class="num">HS%</th>
                      <th class="num">${esc(pickLobbyText('Medals', 'مدال'))}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filtered
                      .map(
                        (p, idx) => `
                          <tr>
                            <td class="num"><span class="dir-ltr">${esc(formatLobbyCount(idx + 1))}</span></td>
                            <td>
                              <div class="lobby-player-name-cell">
                                ${getAvatarHtml(p, 'sm')}
                                <a href="/lobby/players/${encodeURIComponent(p.id)}" data-nav-link class="lobby-table__player-link">${esc(p.name)}</a>
                                ${renderGoldMedalsInlineHtml(p.goldMedals)}
                              </div>
                            </td>
                            <td class="num"><span class="lobby-score-pill dir-ltr">${esc(fmtDigits(p.overallScore.toFixed(1)))}</span></td>
                            <td class="num"><span class="dir-ltr">${esc(formatLobbyCount(p.games))}</span></td>
                            <td class="num"><span class="dir-ltr">${esc(fmtDigits(`${p.winRate.toFixed(0)}%`))}</span></td>
                            <td class="num"><span class="dir-ltr">${esc(fmtDigits(p.kd.toFixed(2)))}</span></td>
                            <td class="num"><span class="dir-ltr">${esc(p.avgAdr !== null ? fmtDigits(p.avgAdr.toFixed(1)) : '—')}</span></td>
                            <td class="num"><span class="dir-ltr">${esc(p.avgHs !== null ? fmtDigits(`${p.avgHs.toFixed(0)}%`) : '—')}</span></td>
                            <td class="num"><span class="dir-ltr">${esc(formatLobbyCount(p.medalsCount))}</span></td>
                          </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>`
          : renderLobbyEmptyHtml(
              pickLobbyText('No players recorded yet', 'هنوز بازیکنی ثبت نشده است'),
              pickLobbyText('Community 5v5 leaderboard rows will appear here once matches are logged.', 'پس از ثبت مسابقات ۵v۵، رده‌بندی بازیکنان اینجا نمایش داده می‌شود.')
            )
      }
    </div>`;
}

export async function mount(container, { route } = {}) {
  if (!container) return () => {};
  const playerId = String(route?.params?.playerId || '');
  let data = null;
  let error = '';
  let query = '';
  let sortBy = 'overall';
  let destroyed = false;

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderLobbyPlayersPageHtml({
      data,
      playerId,
      query,
      sortBy,
      readOnly: isLobbyReadOnly(),
      error,
    });
  };

  const load = async (force = false) => {
    error = '';
    container.innerHTML = `<div class="container lobby-page">${renderLobbyBannerHtml({ activeSubKey: 'players' })}${renderSkeleton('cards', 3)}</div>`;
    try {
      data = await ensureLobbyData({ force });
    } catch (err) {
      error = err?.message || 'Failed to load players.';
    }
    paint();
  };

  const onClick = (ev) => {
    if (ev.target?.closest?.('[data-lobby-retry]')) void load(true);
  };
  const onChange = (ev) => {
    if (ev.target?.hasAttribute?.('data-players-sort')) {
      sortBy = String(ev.target.value || 'overall');
      paint();
    }
  };
  const onInput = (ev) => {
    if (ev.target?.hasAttribute?.('data-players-search')) {
      query = String(ev.target.value || '');
      const pos = ev.target.selectionStart;
      paint();
      const next = container.querySelector('[data-players-search]');
      if (next && typeof next.focus === 'function') {
        next.focus();
        try {
          if (typeof pos === 'number') next.setSelectionRange(pos, pos);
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
