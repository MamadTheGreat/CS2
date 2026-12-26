/* CS2 Coach 5v5 Showcase Players Leaderboard & Member Profile (v2.0)
 * Handles /lobby/players (sortable leaderboard) and /lobby/players/:id (member profile).
 * Renders Gold medal artwork badges inline beside Gold holders and player/team-logo avatars.
 */
import {
  BAYES_PRIOR_OVERALL_GAMES,
  bayesianRatio,
  bayesianShrink,
  computeDynamicBayesPrior,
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
import { esc, fmtDigits, renderSkeleton, toast } from '../core/ui.js';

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

  let totalGames = 0;
  let totalWins = 0;
  let totalK = 0;
  let totalD = 0;
  let totalScore = 0;
  let totalAdrSum = 0;
  let totalAdrCount = 0;
  let totalHsSum = 0;
  let totalHsCount = 0;

  for (const r of rowsById.values()) {
    totalGames += r.games;
    totalWins += r.wins;
    totalK += r.k;
    totalD += r.d;
    totalScore += r.scoreSum;
    totalAdrSum += r.adrSum;
    totalAdrCount += r.adrCount;
    totalHsSum += r.hsSum;
    totalHsCount += r.hsCount;
  }

  const totalClubMatches = Array.isArray(safe.matches) ? safe.matches.length : 0;
  const m = totalClubMatches > 0 ? computeDynamicBayesPrior(totalClubMatches) : BAYES_PRIOR_OVERALL_GAMES;
  const muScore = totalGames > 0 ? totalScore / totalGames : 0;
  const muWinRate = totalGames > 0 ? (totalWins / totalGames) * 100 : 0;
  const muK = totalGames > 0 ? totalK / totalGames : 0;
  const muD = totalGames > 0 ? totalD / totalGames : 0;
  const muAdr = totalAdrCount > 0 ? totalAdrSum / totalAdrCount : null;
  const muHs = totalHsCount > 0 ? totalHsSum / totalHsCount : null;

  return Array.from(rowsById.values()).map((r) => {
    let resolvedTeamId = r.teamId;
    if (!resolvedTeamId && r.teamCounts.size) {
      resolvedTeamId = Array.from(r.teamCounts.entries()).sort((a, b) => b[1] - a[1])[0][0];
    }
    const teamObj = resolvedTeamId ? (teamMap.get(resolvedTeamId) || resolvedTeamId) : '';
    const teamLogoUrl = resolveTeamLogoUrl(teamObj);
    const kd = r.d > 0 ? r.k / r.d : r.k;
    const winRate = r.games > 0 ? (r.wins / r.games) * 100 : 0;
    const avgAdr = r.adrCount > 0 ? r.adrSum / r.adrCount : null;
    const avgHs = r.hsCount > 0 ? r.hsSum / r.hsCount : null;
    const overallScore = r.games > 0 ? Math.round((r.scoreSum / r.games) * 10) / 10 : 0;
    const fairScore = r.games > 0 ? Math.round(bayesianShrink(r.scoreSum, r.games, muScore, m) * 10) / 10 : 0;
    const fairKd = r.games > 0 ? bayesianRatio(r.k, r.d, r.games, muK, muD, m) : 0;
    const fairWinRate = r.games > 0 ? bayesianShrink(r.wins * 100, r.games, muWinRate, m) : 0;
    const fairAdr = r.adrCount > 0 && muAdr !== null ? bayesianShrink(r.adrSum, r.adrCount, muAdr, m) : null;
    const fairHs = r.hsCount > 0 && muHs !== null ? bayesianShrink(r.hsSum, r.hsCount, muHs, m) : null;
    const sampleWeightPct = r.games > 0 ? Math.round((r.games / (r.games + m)) * 100) : 0;
    return {
      ...r,
      teamId: resolvedTeamId,
      teamLogoUrl,
      kd,
      winRate,
      avgAdr,
      avgHs,
      overallScore,
      fairScore,
      fairKd,
      fairWinRate,
      fairAdr,
      fairHs,
      sampleWeightPct,
      bayesPrior: m,
      totalClubMatches,
      lowSample: r.games > 0 && r.games < m,
      medalsPerGame: r.games > 0 ? r.medalsCount / r.games : 0,
      baselineScore: muScore,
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
  ratingMode = 'fair',
  readOnly = isLobbyReadOnly(),
  error = '',
} = {}) {
  const safe = normalizeLobbyData(data);
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: 'players', readOnly });
  const isFair = ratingMode !== 'raw';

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
            <div class="lobby-kpi__label">${esc(pickLobbyText('Fair Score (Bayes)', 'امتیاز عادلانه (نرمال)'))}</div>
            <div class="lobby-kpi__value">${esc(fmtDigits(p.fairScore.toFixed(1)))}</div>
            <div class="lobby-kpi__sub">${esc(pickLobbyText(`Raw ${p.overallScore.toFixed(1)} · ${p.sampleWeightPct}% data weight`, `خام ${fmtDigits(p.overallScore.toFixed(1))} · وزن داده ${fmtDigits(p.sampleWeightPct)}%`))}</div>
          </div>
          <div class="lobby-kpi">
            <div class="lobby-kpi__label">${esc(pickLobbyText('Fair K/D', 'K/D عادلانه'))}</div>
            <div class="lobby-kpi__value">${esc(fmtDigits(p.fairKd.toFixed(2)))}</div>
            <div class="lobby-kpi__sub">${esc(pickLobbyText(`Raw ${p.kd.toFixed(2)}`, `خام ${fmtDigits(p.kd.toFixed(2))}`))}</div>
          </div>
          <div class="lobby-kpi">
            <div class="lobby-kpi__label">${esc(pickLobbyText('Fair ADR', 'ADR عادلانه'))}</div>
            <div class="lobby-kpi__value">${esc(p.fairAdr !== null ? fmtDigits(p.fairAdr.toFixed(1)) : '—')}</div>
            <div class="lobby-kpi__sub">${esc(p.avgAdr !== null ? pickLobbyText(`Raw ${p.avgAdr.toFixed(1)}`, `خام ${fmtDigits(p.avgAdr.toFixed(1))}`) : '—')}</div>
          </div>
          <div class="lobby-kpi">
            <div class="lobby-kpi__label">${esc(pickLobbyText('Fair Win Rate', 'نرخ برد عادلانه'))}</div>
            <div class="lobby-kpi__value">${esc(fmtDigits(`${p.fairWinRate.toFixed(0)}%`))}</div>
            <div class="lobby-kpi__sub">${esc(pickLobbyText(`Raw ${p.winRate.toFixed(0)}%`, `خام ${fmtDigits(`${p.winRate.toFixed(0)}%`)}`))}</div>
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
  const sampleRow = allPlayers.find((p) => p.games > 0) || allPlayers[0] || null;
  const baselineScore = sampleRow?.baselineScore || 0;
  const activeBayesM = sampleRow?.bayesPrior ?? BAYES_PRIOR_OVERALL_GAMES;
  const activeTotalMatches = sampleRow?.totalClubMatches ?? (Array.isArray(safe.matches) ? safe.matches.length : 0);
  const w1 = Math.round((1 / (1 + activeBayesM)) * 100);
  const w3 = Math.round((3 / (3 + activeBayesM)) * 100);
  const w5 = Math.round((5 / (5 + activeBayesM)) * 100);
  const pickScore = (p) => (isFair ? p.fairScore : p.overallScore);
  const pickAdr = (p) => (isFair ? p.fairAdr : p.avgAdr);
  const pickKd = (p) => (isFair ? p.fairKd : p.kd);
  const pickWr = (p) => (isFair ? p.fairWinRate : p.winRate);
  const pickHs = (p) => (isFair ? p.fairHs : p.avgHs);

  const filtered = allPlayers
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      if (sortBy === 'adr') return (pickAdr(b) ?? -1) - (pickAdr(a) ?? -1) || pickScore(b) - pickScore(a) || pickKd(b) - pickKd(a);
      if (sortBy === 'kd') return pickKd(b) - pickKd(a) || pickScore(b) - pickScore(a);
      if (sortBy === 'wr') return pickWr(b) - pickWr(a) || pickScore(b) - pickScore(a);
      if (sortBy === 'games') return b.games - a.games || pickScore(b) - pickScore(a);
      if (sortBy === 'medals') return b.medalsCount - a.medalsCount || pickScore(b) - pickScore(a);
      return pickScore(b) - pickScore(a) || (pickAdr(b) ?? -1) - (pickAdr(a) ?? -1) || pickKd(b) - pickKd(a) || b.games - a.games;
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

      <div class="lobby-norm-bar" role="region" aria-label="${esc(pickLobbyText('Fair ranking normalization', 'نرمال‌سازی عادلانه رتبه‌بندی'))}">
        <div class="lobby-norm-bar__info">
          <span class="lobby-norm-bar__title">${esc(isFair ? pickLobbyText('Fair Ranking (Empirical Bayes)', 'رتبه‌بندی عادلانه (مدل بیزی)') : pickLobbyText('Raw Unadjusted Averages', 'میانگین خام (بدون نرمال‌سازی)'))}</span>
          <span class="lobby-norm-bar__desc">${esc(
            isFair
              ? pickLobbyText(
                  `Players with fewer games are shrunk toward the club average (${baselineScore.toFixed(1)}) using dynamic m=${activeBayesM} (${activeTotalMatches} club matches: 1G=${w1}%, 3G=${w3}%, 5G=${w5}% real weight). m scales automatically as matches grow (cap 5).`,
                  `برای جلوگیری از برتری غیرمنصفانهٔ بازی کم، آمار با وزن پویا m=${fmtDigits(activeBayesM)} (بر اساس ${fmtDigits(activeTotalMatches)} بازی کلاب) به میانگین کلاب (${fmtDigits(baselineScore.toFixed(1))}) نزدیک می‌شود (۱ بازی=${fmtDigits(w1)}٪، ۳ بازی=${fmtDigits(w3)}٪، ۵ بازی=${fmtDigits(w5)}٪ وزن واقعی). با بیشتر شدن بازی‌های کلاب، m به‌صورت خودکار افزایش می‌یابد (سقف ۵).`
                )
              : pickLobbyText(
                  'Showing raw unweighted averages per player regardless of match count. Switch back to Fair mode to compare players equitably.',
                  'در این حالت میانگین خام هر بازیکن بدون در نظر گرفتن تعداد بازی نمایش داده می‌شود. برای مقایسهٔ منصفانه به حالت «عادلانه» برگردید.'
                )
          )}</span>
        </div>
        <div class="lobby-norm-toggle" role="group" aria-label="${esc(pickLobbyText('Ranking calculation mode', 'حالت محاسبه امتیاز'))}">
          <button type="button" class="lobby-norm-toggle__btn${isFair ? ' is-active' : ''}" data-players-mode="fair">${esc(pickLobbyText('Fair (Normalized)', 'عادلانه (نرمال)'))}</button>
          <button type="button" class="lobby-norm-toggle__btn${!isFair ? ' is-active' : ''}" data-players-mode="raw">${esc(pickLobbyText('Raw', 'خام'))}</button>
        </div>
      </div>

      ${
        filtered.length
          ? `
            <div class="lobby-series-detail">
              <div class="lobby-scoreboard-wrap lobby-scoreboard-wrap--sticky">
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
                      .map((p, idx) => {
                        const dispScore = pickScore(p);
                        const dispWr = pickWr(p);
                        const dispKd = pickKd(p);
                        const dispAdr = pickAdr(p);
                        const dispHs = pickHs(p);
                        const scoreTitle = isFair
                          ? pickLobbyText(`Fair: ${p.fairScore.toFixed(1)} | Raw: ${p.overallScore.toFixed(1)} | Data weight: ${p.sampleWeightPct}%`, `عادلانه: ${fmtDigits(p.fairScore.toFixed(1))} | خام: ${fmtDigits(p.overallScore.toFixed(1))} | وزن داده: ${fmtDigits(p.sampleWeightPct)}%`)
                          : pickLobbyText(`Raw: ${p.overallScore.toFixed(1)} | Fair: ${p.fairScore.toFixed(1)}`, `خام: ${fmtDigits(p.overallScore.toFixed(1))} | عادلانه: ${fmtDigits(p.fairScore.toFixed(1))}`);
                        const gamesTitle = pickLobbyText(`Bayesian data weight (not attendance): n/(n+${activeBayesM}) = ${p.sampleWeightPct}% player / ${Math.max(0, 100 - p.sampleWeightPct)}% club baseline`, `وزن دادهٔ واقعی در مدل بیزی (درصد حضور نیست): n/(n+${fmtDigits(activeBayesM)}) = ${fmtDigits(p.sampleWeightPct)}% بازیکن / ${fmtDigits(Math.max(0, 100 - p.sampleWeightPct))}% میانگین کلاب`);
                        const wrTitle = pickLobbyText(`Fair (Bayes): ${p.fairWinRate.toFixed(0)}% | Raw (${p.wins}/${p.games} played): ${p.winRate.toFixed(0)}%`, `عادلانه (بیزی): ${fmtDigits(p.fairWinRate.toFixed(0))}% | خام (${fmtDigits(p.wins)} از ${fmtDigits(p.games)} بازی انجام‌شده): ${fmtDigits(p.winRate.toFixed(0))}%`);
                        const kdTitle = pickLobbyText(`Fair: ${p.fairKd.toFixed(2)} | Raw: ${p.kd.toFixed(2)}`, `عادلانه: ${fmtDigits(p.fairKd.toFixed(2))} | خام: ${fmtDigits(p.kd.toFixed(2))}`);
                        const adrTitle = p.avgAdr !== null
                          ? pickLobbyText(`Fair: ${(p.fairAdr ?? p.avgAdr).toFixed(1)} | Raw: ${p.avgAdr.toFixed(1)}`, `عادلانه: ${fmtDigits((p.fairAdr ?? p.avgAdr).toFixed(1))} | خام: ${fmtDigits(p.avgAdr.toFixed(1))}`)
                          : '';
                        const hsTitle = p.avgHs !== null
                          ? pickLobbyText(`Fair: ${(p.fairHs ?? p.avgHs).toFixed(0)}% | Raw: ${p.avgHs.toFixed(0)}%`, `عادلانه: ${fmtDigits((p.fairHs ?? p.avgHs).toFixed(0))}% | خام: ${fmtDigits(p.avgHs.toFixed(0))}%`)
                          : '';
                        const medalsTitle = p.games > 0
                          ? pickLobbyText(`${p.medalsPerGame.toFixed(2)} medals/game`, `${fmtDigits(p.medalsPerGame.toFixed(2))} مدال در هر بازی`)
                          : '';
                        return `
                          <tr>
                            <td class="num"><span class="dir-ltr">${esc(formatLobbyCount(idx + 1))}</span></td>
                            <td>
                              <div class="lobby-player-name-cell">
                                ${getAvatarHtml(p, 'sm')}
                                <a href="/lobby/players/${encodeURIComponent(p.id)}" data-nav-link class="lobby-table__player-link">${esc(p.name)}</a>
                                ${p.lowSample ? `<span class="lobby-sample-tag" title="${esc(gamesTitle)}">${esc(pickLobbyText('Low sample', 'کم‌نمونه'))}</span>` : ''}
                                ${renderGoldMedalsInlineHtml(p.goldMedals)}
                              </div>
                            </td>
                            <td class="num">
                              <span class="lobby-cell-stack" title="${esc(scoreTitle)}">
                                <span class="lobby-score-pill dir-ltr">${esc(fmtDigits(dispScore.toFixed(1)))}</span>
                                ${isFair && p.games > 0 ? `<span class="lobby-cell-sub">${esc(pickLobbyText(`raw ${p.overallScore.toFixed(1)}`, `خام ${fmtDigits(p.overallScore.toFixed(1))}`))}</span>` : ''}
                              </span>
                            </td>
                            <td class="num">
                              <span class="lobby-cell-stack" title="${esc(gamesTitle)}">
                                <span class="dir-ltr">${esc(formatLobbyCount(p.games))}</span>
                                ${isFair && p.games > 0 ? `<span class="lobby-cell-sub">${esc(pickLobbyText(`wt ${p.sampleWeightPct}%`, `وزن ${fmtDigits(p.sampleWeightPct)}%`))}</span>` : ''}
                              </span>
                            </td>
                            <td class="num">
                              <span class="lobby-cell-stack" title="${esc(wrTitle)}">
                                <span class="dir-ltr">${esc(fmtDigits(`${dispWr.toFixed(0)}%`))}</span>
                                ${isFair && p.games > 0 ? `<span class="lobby-cell-sub">${esc(pickLobbyText(`raw ${p.winRate.toFixed(0)}%`, `خام ${fmtDigits(`${p.winRate.toFixed(0)}%`)}`))}</span>` : ''}
                              </span>
                            </td>
                            <td class="num"><span class="dir-ltr" title="${esc(kdTitle)}">${esc(fmtDigits(dispKd.toFixed(2)))}</span></td>
                            <td class="num"><span class="dir-ltr" title="${esc(adrTitle)}">${esc(dispAdr !== null ? fmtDigits(dispAdr.toFixed(1)) : '—')}</span></td>
                            <td class="num"><span class="dir-ltr" title="${esc(hsTitle)}">${esc(dispHs !== null ? fmtDigits(`${dispHs.toFixed(0)}%`) : '—')}</span></td>
                            <td class="num"><span class="dir-ltr" title="${esc(medalsTitle)}">${esc(formatLobbyCount(p.medalsCount))}</span></td>
                          </tr>`;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>
              <div class="lobby-table-actions">
                <button type="button" class="btn btn--outline btn--sm" data-players-export-jpg>
                  ${esc(pickLobbyText('Save Table Image (JPEG)', 'عکس از جدول (JPEG)'))}
                </button>
              </div>
            </div>`
          : renderLobbyEmptyHtml(
              pickLobbyText('No players recorded yet', 'هنوز بازیکنی ثبت نشده است'),
              pickLobbyText('Community 5v5 leaderboard rows will appear here once matches are logged.', 'پس از ثبت مسابقات ۵v۵، رده‌بندی بازیکنان اینجا نمایش داده می‌شود.')
            )
      }
    </div>`;
}

function getFilteredSortedPlayers(data, { query = '', sortBy = 'overall', ratingMode = 'fair' } = {}) {
  const safe = normalizeLobbyData(data);
  const allPlayers = aggregateLobbyPlayers(safe);
  const isFair = ratingMode !== 'raw';
  const q = String(query || '').trim().toLowerCase();
  const pickScore = (p) => (isFair ? p.fairScore : p.overallScore);
  const pickAdr = (p) => (isFair ? p.fairAdr : p.avgAdr);
  const pickKd = (p) => (isFair ? p.fairKd : p.kd);
  const pickWr = (p) => (isFair ? p.fairWinRate : p.winRate);
  return allPlayers
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      if (sortBy === 'adr') return (pickAdr(b) ?? -1) - (pickAdr(a) ?? -1) || pickScore(b) - pickScore(a) || pickKd(b) - pickKd(a);
      if (sortBy === 'kd') return pickKd(b) - pickKd(a) || pickScore(b) - pickScore(a);
      if (sortBy === 'wr') return pickWr(b) - pickWr(a) || pickScore(b) - pickScore(a);
      if (sortBy === 'games') return b.games - a.games || pickScore(b) - pickScore(a);
      if (sortBy === 'medals') return b.medalsCount - a.medalsCount || pickScore(b) - pickScore(a);
      return pickScore(b) - pickScore(a) || (pickAdr(b) ?? -1) - (pickAdr(a) ?? -1) || pickKd(b) - pickKd(a) || b.games - a.games;
    });
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function loadCanvasImage(src, { timeoutMs = 2500 } = {}) {
  return new Promise((resolve) => {
    const raw = String(src || '').trim();
    if (!raw || !isSafeAvatarSrc(raw)) {
      resolve(null);
      return;
    }
    const img = new Image();
    const isExternal = /^https?:\/\//i.test(raw) && typeof window !== 'undefined' && !raw.startsWith(window.location.origin);
    if (isExternal) img.crossOrigin = 'anonymous';
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    img.onload = () => done(img.naturalWidth > 0 ? img : null);
    img.onerror = () => done(null);
    try {
      img.src = /^https?:\/\//i.test(raw) || /^data:image\//i.test(raw) ? raw : encodeURI(raw);
    } catch {
      done(null);
    }
  });
}

function drawImageFit(ctx, img, x, y, w, h, mode = 'cover') {
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  if (mode === 'contain') {
    const scale = Math.min(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    return;
  }
  const imgRatio = iw / ih;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (imgRatio > boxRatio) {
    sw = ih * boxRatio;
    sx = (iw - sw) / 2;
  } else if (imgRatio < boxRatio) {
    sh = iw / boxRatio;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function fitTextToWidth(ctx, text, maxWidth) {
  const str = String(text || '');
  if (!maxWidth || maxWidth <= 8 || ctx.measureText(str).width <= maxWidth) return str;
  const ellipsis = '…';
  let lo = 0;
  let hi = str.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(str.slice(0, mid) + ellipsis).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? str.slice(0, lo) + ellipsis : ellipsis;
}

async function exportLeaderboardJpeg(rows, { ratingMode = 'fair' } = {}) {
  if (!Array.isArray(rows) || !rows.length || typeof document === 'undefined') {
    toast(pickLobbyText('No table rows to export.', 'ردیفی برای خروجی عکس وجود ندارد.'), 'info');
    return;
  }

  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    await document.fonts.ready.catch(() => {});
  }

  // Preload unique avatar, team-logo, and Gold medal PNG assets in parallel (CORS-safe)
  const uniqueUrls = new Set();
  for (const p of rows) {
    const explicitImg = String(p?.image || '').trim();
    const teamLogo = String(p?.teamLogoUrl || '').trim();
    if (explicitImg && isSafeAvatarSrc(explicitImg)) uniqueUrls.add(explicitImg);
    if (teamLogo && isSafeAvatarSrc(teamLogo)) uniqueUrls.add(teamLogo);
    if (Array.isArray(p?.goldMedals)) {
      for (const gm of p.goldMedals) {
        const mUrl = GOLD_MEDAL_IMAGES[gm?.medalKey] || '';
        if (mUrl) uniqueUrls.add(mUrl);
      }
    }
  }
  const imageCache = new Map();
  await Promise.all(
    Array.from(uniqueUrls).map(async (u) => {
      const loaded = await loadCanvasImage(u);
      if (loaded) imageCache.set(u, loaded);
    })
  );

  const isFair = ratingMode !== 'raw';
  const isRtl =
    document.documentElement?.getAttribute('dir') === 'rtl' ||
    document.body?.dir === 'rtl' ||
    (typeof window !== 'undefined' && window.CS2I18n?.getLocale?.() === 'fa');
  const fontFamily = getComputedStyle(document.body).fontFamily || 'Vazirmatn, system-ui, sans-serif';
  const monoFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  const baselineScore = rows.find((p) => p.games > 0)?.baselineScore || 0;

  const cols = [
    { key: 'rank', label: '#', width: 52, align: 'center' },
    { key: 'player', label: pickLobbyText('Player', 'بازیکن'), width: 320, align: 'start' },
    { key: 'score', label: pickLobbyText('Overall Score', 'امتیاز کلی'), width: 130, align: 'center' },
    { key: 'games', label: pickLobbyText('Games', 'بازی'), width: 90, align: 'center' },
    { key: 'wr', label: pickLobbyText('Win %', 'برد٪'), width: 86, align: 'center' },
    { key: 'kd', label: 'K/D', width: 86, align: 'center' },
    { key: 'adr', label: 'ADR', width: 90, align: 'center' },
    { key: 'hs', label: 'HS%', width: 84, align: 'center' },
    { key: 'medals', label: pickLobbyText('Medals', 'مدال'), width: 82, align: 'center' },
  ];

  // Order columns visually based on RTL/LTR so it matches the on-screen table
  const orderedCols = isRtl ? cols.slice().reverse() : cols;
  const tableWidth = orderedCols.reduce((sum, c) => sum + c.width, 0);
  const outerPad = 14;
  const cardPadX = 14;
  const cardPadY = 14;
  const titleH = 48;
  const theadH = 40;
  const rowH = isFair ? 52 : 44;
  const footH = 26;
  const cardW = tableWidth + cardPadX * 2;
  const cardH = cardPadY + titleH + theadH + rows.length * rowH + footH + cardPadY;
  const canvasW = cardW + outerPad * 2;
  const canvasH = cardH + outerPad * 2;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(canvasW * scale);
  canvas.height = Math.round(canvasH * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(scale, scale);
  ctx.textBaseline = 'middle';

  // Background (tight obsidian margin around card)
  ctx.fillStyle = '#0B0E11';
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Card frame
  const cardX = outerPad;
  const cardY = outerPad;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 12);
  ctx.fillStyle = '#11161B';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.36)';
  ctx.stroke();

  const innerX = cardX + cardPadX;
  const titleY = cardY + cardPadY;
  const titleText = pickLobbyText(
    `Club 5v5 Leaderboard (${rows.length} Players)`,
    `جدول بازیکنان کلاب ۵v۵ (${fmtDigits(rows.length)} بازیکن)`
  );
  const exportM = rows.find((r) => r?.bayesPrior != null)?.bayesPrior ?? BAYES_PRIOR_OVERALL_GAMES;
  const modeText = isFair
    ? pickLobbyText(
        `Fair Bayes (m=${exportM} · club avg ${baselineScore.toFixed(1)})`,
        `عادلانه / بیزی (m=${fmtDigits(exportM)} · میانگین کلاب ${fmtDigits(baselineScore.toFixed(1))})`
      )
    : pickLobbyText('Raw unadjusted averages', 'میانگین خام بدون نرمال‌سازی');

  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = '#F3CE74';
  ctx.font = `700 18px ${fontFamily}`;
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.fillText(titleText, isRtl ? innerX + tableWidth : innerX, titleY + 18);

  ctx.fillStyle = '#9aa8b8';
  ctx.font = `500 12px ${fontFamily}`;
  ctx.textAlign = isRtl ? 'left' : 'right';
  ctx.fillText(modeText, isRtl ? innerX : innerX + tableWidth, titleY + 18);

  // Header row
  const theadY = titleY + titleH;
  drawRoundedRectPath(ctx, innerX, theadY, tableWidth, theadH, 6);
  ctx.fillStyle = '#171F27';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerX, theadY + theadH);
  ctx.lineTo(innerX + tableWidth, theadY + theadH);
  ctx.stroke();

  let cursorX = innerX;
  const colPositions = orderedCols.map((c) => {
    const pos = { ...c, x: cursorX };
    cursorX += c.width;
    return pos;
  });

  ctx.fillStyle = '#d4dde8';
  ctx.font = `700 12.5px ${fontFamily}`;
  for (const col of colPositions) {
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    if (col.align === 'start') {
      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.fillText(col.label, isRtl ? col.x + col.width - 12 : col.x + 12, theadY + theadH / 2);
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(col.label, col.x + col.width / 2, theadY + theadH / 2);
    }
  }

  // Body rows
  const pickScore = (p) => (isFair ? p.fairScore : p.overallScore);
  const pickAdr = (p) => (isFair ? p.fairAdr : p.avgAdr);
  const pickKd = (p) => (isFair ? p.fairKd : p.kd);
  const pickWr = (p) => (isFair ? p.fairWinRate : p.winRate);
  const pickHs = (p) => (isFair ? p.fairHs : p.avgHs);

  for (let i = 0; i < rows.length; i += 1) {
    const p = rows[i];
    const ry = theadY + theadH + i * rowH;
    const cy = ry + rowH / 2;

    if (i % 2 === 1) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.fillRect(innerX, ry, tableWidth, rowH);
    }
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(innerX, ry + rowH);
    ctx.lineTo(innerX + tableWidth, ry + rowH);
    ctx.stroke();

    const dispScore = pickScore(p);
    const dispWr = pickWr(p);
    const dispKd = pickKd(p);
    const dispAdr = pickAdr(p);
    const dispHs = pickHs(p);

    for (const col of colPositions) {
      const centerX = col.x + col.width / 2;
      if (col.key === 'rank') {
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.font = `700 13px ${monoFamily}`;
        ctx.fillStyle = i < 3 ? '#F3CE74' : '#cbd5e1';
        ctx.fillText(formatLobbyCount(i + 1), centerX, cy);
      } else if (col.key === 'player') {
        const padSide = 10;
        const avSize = 30;
        const avY = cy - avSize / 2;
        const avX = isRtl ? col.x + col.width - padSide - avSize : col.x + padSide;

        // Draw avatar / team logo / initials badge matching .lobby-table__avatar
        const explicitUrl = String(p?.image || '').trim();
        const teamLogoUrl = String(p?.teamLogoUrl || '').trim();
        const avatarImg = explicitUrl ? imageCache.get(explicitUrl) : null;
        const logoImg = teamLogoUrl ? imageCache.get(teamLogoUrl) : null;
        const chosenImg = avatarImg || logoImg;
        const isTeamLogo = !avatarImg && Boolean(logoImg);

        ctx.save();
        drawRoundedRectPath(ctx, avX, avY, avSize, avSize, 7);
        ctx.fillStyle = isTeamLogo ? '#0B0E11' : '#171F27';
        ctx.fill();
        ctx.clip();
        if (chosenImg) {
          if (isTeamLogo) {
            drawImageFit(ctx, chosenImg, avX + 2, avY + 2, avSize - 4, avSize - 4, 'contain');
          } else {
            drawImageFit(ctx, chosenImg, avX, avY, avSize, avSize, 'cover');
          }
        } else {
          const initials = String(p?.name || 'P').trim().slice(0, 2).toUpperCase();
          ctx.direction = 'ltr';
          ctx.fillStyle = '#F3CE74';
          ctx.font = `700 11px ${fontFamily}`;
          ctx.textAlign = 'center';
          ctx.fillText(initials, avX + avSize / 2, cy + 0.5);
        }
        ctx.restore();
        drawRoundedRectPath(ctx, avX, avY, avSize, avSize, 7);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.38)';
        ctx.stroke();

        // Measure inline Gold medal badges and optional Low sample pill
        const medalList = Array.isArray(p.goldMedals)
          ? p.goldMedals.filter((gm) => Boolean(GOLD_MEDAL_IMAGES[gm?.medalKey]))
          : [];
        const badgeSize = 24;
        const badgeGap = 4;
        const medalsTotalW = medalList.length ? medalList.length * badgeSize + (medalList.length - 1) * badgeGap : 0;

        let sampleW = 0;
        const sampleLabel = p.lowSample ? pickLobbyText('Low sample', 'کم‌نمونه') : '';
        if (sampleLabel) {
          ctx.font = `600 10px ${fontFamily}`;
          sampleW = Math.ceil(ctx.measureText(sampleLabel).width) + 12;
        }

        const innerGap = 8;
        const reservedAfterName =
          (sampleW ? sampleW + 6 : 0) +
          (medalsTotalW ? medalsTotalW + 6 : 0);
        const maxNameW = col.width - padSide * 2 - avSize - innerGap - reservedAfterName;

        // Draw player name inline after avatar
        let cur = isRtl ? avX - innerGap : avX + avSize + innerGap;
        ctx.direction = isRtl ? 'rtl' : 'ltr';
        ctx.textAlign = isRtl ? 'right' : 'left';
        ctx.fillStyle = '#f8fafc';
        ctx.font = `600 13.5px ${fontFamily}`;
        const fittedName = fitTextToWidth(ctx, String(p.name || p.id), Math.max(48, maxNameW));
        const nameW = ctx.measureText(fittedName).width;
        ctx.fillText(fittedName, cur, cy + 0.5);
        cur = isRtl ? cur - nameW - 7 : cur + nameW + 7;

        // Draw Low sample pill inline if applicable
        if (sampleLabel) {
          const pillH = 18;
          const pillX = isRtl ? cur - sampleW : cur;
          const pillY = cy - pillH / 2;
          drawRoundedRectPath(ctx, pillX, pillY, sampleW, pillH, 5);
          ctx.fillStyle = 'rgba(229, 152, 52, 0.16)';
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(229, 152, 52, 0.40)';
          ctx.stroke();

          ctx.direction = isRtl ? 'rtl' : 'ltr';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#e5b96b';
          ctx.font = `600 10px ${fontFamily}`;
          ctx.fillText(sampleLabel, pillX + sampleW / 2, cy + 0.5);
          cur = isRtl ? pillX - 6 : pillX + sampleW + 6;
        }

        // Draw Gold medal artwork badges inline beside the name
        for (const gm of medalList) {
          const mUrl = GOLD_MEDAL_IMAGES[gm.medalKey];
          const mImg = imageCache.get(mUrl);
          const bx = isRtl ? cur - badgeSize : cur;
          const by = cy - badgeSize / 2;

          drawRoundedRectPath(ctx, bx, by, badgeSize, badgeSize, 6);
          const grad = ctx.createLinearGradient(bx, by, bx + badgeSize, by + badgeSize);
          grad.addColorStop(0, 'rgba(243, 206, 116, 0.22)');
          grad.addColorStop(1, 'rgba(153, 123, 40, 0.16)');
          ctx.fillStyle = grad;
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(212, 175, 55, 0.62)';
          ctx.stroke();

          if (mImg) {
            drawImageFit(ctx, mImg, bx + 2, by + 2, badgeSize - 4, badgeSize - 4, 'contain');
          } else {
            ctx.direction = 'ltr';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#F3CE74';
            ctx.font = `700 11px ${fontFamily}`;
            ctx.fillText('★', bx + badgeSize / 2, cy + 0.5);
          }

          cur = isRtl ? bx - badgeGap : bx + badgeSize + badgeGap;
        }
      } else if (col.key === 'score') {
        const pillW = 54;
        const pillH = 22;
        const pillY = isFair && p.games > 0 ? cy - 17 : cy - pillH / 2;
        drawRoundedRectPath(ctx, centerX - pillW / 2, pillY, pillW, pillH, 5);
        ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.48)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#F3CE74';
        ctx.font = `700 13px ${monoFamily}`;
        ctx.fillText(fmtDigits(dispScore.toFixed(1)), centerX, pillY + pillH / 2 + 0.5);

        if (isFair && p.games > 0) {
          ctx.direction = isRtl ? 'rtl' : 'ltr';
          ctx.fillStyle = '#8b9bb0';
          ctx.font = `500 10.5px ${fontFamily}`;
          ctx.fillText(pickLobbyText(`raw ${p.overallScore.toFixed(1)}`, `خام ${fmtDigits(p.overallScore.toFixed(1))}`), centerX, cy + 14);
        }
      } else if (col.key === 'games') {
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = `600 13px ${monoFamily}`;
        ctx.fillText(formatLobbyCount(p.games), centerX, isFair && p.games > 0 ? cy - 7 : cy);
        if (isFair && p.games > 0) {
          ctx.direction = isRtl ? 'rtl' : 'ltr';
          ctx.fillStyle = '#8b9bb0';
          ctx.font = `500 10.5px ${fontFamily}`;
          ctx.fillText(pickLobbyText(`wt ${p.sampleWeightPct}%`, `وزن ${fmtDigits(p.sampleWeightPct)}%`), centerX, cy + 10);
        }
      } else if (col.key === 'wr') {
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = `600 13px ${monoFamily}`;
        ctx.fillText(fmtDigits(`${dispWr.toFixed(0)}%`), centerX, isFair && p.games > 0 ? cy - 7 : cy);
        if (isFair && p.games > 0) {
          ctx.direction = isRtl ? 'rtl' : 'ltr';
          ctx.fillStyle = '#8b9bb0';
          ctx.font = `500 10.5px ${fontFamily}`;
          ctx.fillText(pickLobbyText(`raw ${p.winRate.toFixed(0)}%`, `خام ${fmtDigits(`${p.winRate.toFixed(0)}%`)}`), centerX, cy + 10);
        }
      } else if (col.key === 'kd') {
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = `600 13px ${monoFamily}`;
        ctx.fillText(fmtDigits(dispKd.toFixed(2)), centerX, cy);
      } else if (col.key === 'adr') {
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = `600 13px ${monoFamily}`;
        ctx.fillText(dispAdr !== null ? fmtDigits(dispAdr.toFixed(1)) : '—', centerX, cy);
      } else if (col.key === 'hs') {
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = `600 13px ${monoFamily}`;
        ctx.fillText(dispHs !== null ? fmtDigits(`${dispHs.toFixed(0)}%`) : '—', centerX, cy);
      } else if (col.key === 'medals') {
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillStyle = p.medalsCount > 0 ? '#F3CE74' : '#94a3b8';
        ctx.font = `600 13px ${monoFamily}`;
        ctx.fillText(formatLobbyCount(p.medalsCount), centerX, cy);
      }
    }
  }

  // Minimal footer stamp
  const footY = theadY + theadH + rows.length * rowH + footH / 2 + 2;
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 11px ${fontFamily}`;
  ctx.textAlign = isRtl ? 'right' : 'left';
  const nowStr = new Date().toISOString().slice(0, 10);
  ctx.fillText(`MatchMind CS2 · ${nowStr}`, isRtl ? innerX + tableWidth : innerX, footY);

  try {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `cs2-club-leaderboard-${isFair ? 'fair' : 'raw'}-${nowStr}.jpg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast(pickLobbyText('Leaderboard JPEG saved.', 'عکس جدول با فرمت JPEG دانلود شد.'), 'ok');
  } catch {
    toast(pickLobbyText('Could not export image due to browser security rules.', 'امکان ساخت خروجی JPEG به دلیل محدودیت امنیتی مرورگر نبود.'), 'danger');
  }
}

export async function mount(container, { route } = {}) {
  if (!container) return () => {};
  const playerId = String(route?.params?.playerId || '');
  let data = null;
  let error = '';
  let query = '';
  let sortBy = 'overall';
  let ratingMode = 'fair';
  let destroyed = false;

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderLobbyPlayersPageHtml({
      data,
      playerId,
      query,
      sortBy,
      ratingMode,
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
    if (ev.target?.closest?.('[data-lobby-retry]')) {
      void load(true);
      return;
    }
    if (ev.target?.closest?.('[data-players-export-jpg]')) {
      const rows = getFilteredSortedPlayers(data, { query, sortBy, ratingMode });
      void exportLeaderboardJpeg(rows, { ratingMode });
      return;
    }
    const modeBtn = ev.target?.closest?.('[data-players-mode]');
    if (modeBtn) {
      const next = modeBtn.getAttribute('data-players-mode') === 'raw' ? 'raw' : 'fair';
      if (next !== ratingMode) {
        ratingMode = next;
        paint();
      }
    }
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
