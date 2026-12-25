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
import { get } from '../core/api.js';
import { getInMemoryAdminPin } from '../core/auth.js';
import { subscribe } from '../core/state.js';
import { esc, fmtDigits, getLocale, renderSkeleton } from '../core/ui.js';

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

export function renderClubScoutingSectionHtml({
  readOnly = isLobbyReadOnly(),
  scouting = null,
  loading = false,
  error = '',
  targetTeamId = '',
  targetPlayerId = '',
} = {}) {
  const isFa = getLocale() === 'fa';
  const title = pickLobbyText('5v5 Club Opponent Scouting', 'اسکاوتینگ حریف کلاب ۵v۵');
  const subtitle = pickLobbyText(
    'Strictly sourced from shared 5v5 club history (null-safe below 3 matches).',
    'صرفاً بر اساس تاریخچهٔ رسمی مسابقات کلاب ۵v۵ محاسبه می‌شود (در کمتر از ۳ بازی خالی می‌ماند).'
  );

  if (readOnly) {
    return `
      <section class="club-scout-card club-scout-card--locked" data-club-scout-state="locked" aria-label="${esc(title)}">
        <div class="club-scout-head">
          <div>
            <h2 class="lobby-section-title" style="margin:0;">${esc(title)}</h2>
            <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(subtitle)}</p>
          </div>
        </div>
        <p class="text-xs text-muted" style="margin:0;">${esc(
          pickLobbyText(
            'Counter-tactics scouting is private to verified 5v5 club members and admins.',
            'اسکاوتینگ و ضد‌تاکتیک‌های کلاب منحصراً در دسترس اعضای تأییدشدهٔ کلاب ۵v۵ و ادمین است.'
          )
        )}</p>
      </section>`;
  }

  if (loading && !scouting) {
    return `
      <section class="club-scout-card" data-club-scout-state="loading" aria-busy="true" aria-label="${esc(title)}">
        <div class="club-scout-head">
          <div>
            <h2 class="lobby-section-title" style="margin:0;">${esc(title)}</h2>
            <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(subtitle)}</p>
          </div>
        </div>
        ${renderSkeleton('cards', 2)}
      </section>`;
  }

  if (error) {
    return `
      <section class="club-scout-card" data-club-scout-state="error" aria-label="${esc(title)}">
        <div class="club-scout-head">
          <div>
            <h2 class="lobby-section-title" style="margin:0;">${esc(title)}</h2>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" data-club-scout-retry>${esc(pickLobbyText('Retry', 'تلاش مجدد'))}</button>
        </div>
        ${renderLobbyErrorHtml(error)}
      </section>`;
  }

  if (!scouting) {
    return `
      <section class="club-scout-card" data-club-scout-state="idle" aria-label="${esc(title)}">
        <div class="club-scout-head">
          <div>
            <h2 class="lobby-section-title" style="margin:0;">${esc(title)}</h2>
            <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(subtitle)}</p>
          </div>
          <button type="button" class="btn btn--outline btn--sm" data-club-scout-retry>${esc(pickLobbyText('Load Scouting', 'بارگذاری اسکاوتینگ'))}</button>
        </div>
      </section>`;
  }

  const targets = Array.isArray(scouting.availableTargets) ? scouting.availableTargets : [];
  const roster = Array.isArray(scouting.rosterOptions) ? scouting.rosterOptions : [];
  const tr = scouting.teamReport || {};
  const pr = scouting.playerReport || null;
  const activeTeamId = targetTeamId || tr.target_team?.id || '';

  const teamBtnsHtml = targets
    .map((tg) => {
      const isActive = String(tg.id) === String(activeTeamId);
      const roleCls = tg.key === 'team_b' ? ' is-bahare' : ' is-fartang';
      return `<button type="button" class="lobby-chip${isActive ? ' is-active' : ''}${roleCls}" data-club-scout-team="${esc(tg.id)}">${esc(tg.name)}</button>`;
    })
    .join('');

  const playerSelectHtml = roster.length
    ? `<select class="select" data-club-scout-player aria-label="${esc(pickLobbyText('Scout opposing player', 'انتخاب بازیکن حریف'))}">
        <option value="">${esc(pickLobbyText('Team Overview', 'نمای کلی تیم'))}</option>
        ${roster
          .map(
            (pl) =>
              `<option value="${esc(pl.id)}"${String(targetPlayerId) === String(pl.id) ? ' selected' : ''}>${esc(pl.name)} (${esc(formatLobbyCount(pl.games))})</option>`
          )
          .join('')}
      </select>`
    : '';

  let bodyHtml = '';
  if (pr && pr.player_id) {
    if (pr.status === 'insufficient_sample') {
      bodyHtml = `
        <div class="club-scout-insufficient" data-club-scout-player-status="insufficient_sample">
          <strong>${esc(pr.name)}</strong>
          <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(pr.note || '')}</p>
        </div>`;
    } else {
      const pTactics = Array.isArray(pr.counter_tactics) && pr.counter_tactics.length
        ? pr.counter_tactics.map((tc) => `<li>${esc(tc.text)}</li>`).join('')
        : `<li>${esc(pickLobbyText('No clear statistical skew recorded yet.', 'برتری آماری واضحی هنوز ثبت نشده است.'))}</li>`;
      bodyHtml = `
        <div class="club-scout-panel" data-club-scout-player-status="ready">
          <div class="club-scout-kpis num">
            <div><span>${esc(pickLobbyText('Matches', 'بازی‌ها'))}</span><strong><span class="dir-ltr">${esc(formatLobbyCount(pr.games))}</span></strong></div>
            <div><span>${esc(pickLobbyText('Role', 'نقش'))}</span><strong>${esc(pr.role_label || '—')}</strong></div>
            <div><span>${esc(pickLobbyText('Avg Rating', 'میانگین امتیاز'))}</span><strong><span class="dir-ltr">${esc(pr.avg_rating != null ? formatLobbyCount(pr.avg_rating) : '—')}</span></strong></div>
            <div><span>${esc(pickLobbyText('ADR / K/D', 'ADR / K/D'))}</span><strong><span class="dir-ltr">${esc(pr.avg_adr != null ? formatLobbyCount(pr.avg_adr) : '—')} / ${esc(pr.kd != null ? formatLobbyCount(pr.kd) : '—')}</span></strong></div>
          </div>
          <div class="club-scout-tactics">
            <h3 class="club-scout-subhead">${esc(pickLobbyText('Counter-Tactics', 'پیشنهادهای ضد‌تاکتیک'))}</h3>
            <ul>${pTactics}</ul>
          </div>
        </div>`;
    }
  } else if (tr.status === 'insufficient_sample') {
    bodyHtml = `
      <div class="club-scout-insufficient" data-club-scout-team-status="insufficient_sample">
        <strong>${esc(tr.target_team?.name || '')}</strong>
        <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(tr.note || '')}</p>
      </div>`;
  } else {
    const mapsList = Array.isArray(tr.favorite_maps) && tr.favorite_maps.length
      ? tr.favorite_maps
          .map(
            (mp) => `<li><span class="dir-ltr">${esc(mp.map)}</span><span class="num text-muted">${esc(isFa ? fmtDigits(mp.games) : mp.games)}× · <span class="dir-ltr">${esc(mp.win_rate_pct != null ? `${isFa ? fmtDigits(mp.win_rate_pct) : mp.win_rate_pct}%` : '—')}</span></span></li>`
          )
          .join('')
      : `<li class="text-muted">—</li>`;

    const threatsList = Array.isArray(tr.key_threats) && tr.key_threats.length
      ? tr.key_threats
          .map(
            (th) => `<li><span class="dir-auto">${esc(th.name)}</span><span class="num text-muted"><span class="dir-ltr">${esc(th.avg_rating != null ? formatLobbyCount(th.avg_rating) : '—')}</span> · ${esc(isFa ? fmtDigits(th.games) : th.games)}</span></li>`
          )
          .join('')
      : `<li class="text-muted">—</li>`;

    const tTactics = Array.isArray(tr.counter_tactics) && tr.counter_tactics.length
      ? tr.counter_tactics.map((tc) => `<li>${esc(tc.text)}</li>`).join('')
      : `<li>${esc(pickLobbyText('Balanced matchup — rely on standard executions and map control.', 'تقابل متعادل است؛ روی اجرای استاندارد و کنترل مپ تمرکز کنید.'))}</li>`;

    bodyHtml = `
      <div class="club-scout-grid" data-club-scout-team-status="ready">
        <div class="club-scout-block">
          <h3 class="club-scout-subhead">${esc(pickLobbyText('Favorite Maps', 'مپ‌های محبوب'))}</h3>
          <ul class="club-scout-list">${mapsList}</ul>
        </div>
        <div class="club-scout-block">
          <h3 class="club-scout-subhead">${esc(pickLobbyText('Key Threats (3+ games)', 'بازیکنان کلیدی (۳+ بازی)'))}</h3>
          <ul class="club-scout-list">${threatsList}</ul>
        </div>
      </div>
      <div class="club-scout-tactics">
        <h3 class="club-scout-subhead">${esc(pickLobbyText('Counter-Tactics', 'پیشنهادهای ضد‌تاکتیک'))}</h3>
        <ul>${tTactics}</ul>
      </div>`;
  }

  return `
    <section class="club-scout-card" data-club-scout-state="ready" aria-label="${esc(title)}">
      <div class="club-scout-head">
        <div>
          <h2 class="lobby-section-title" style="margin:0;">${esc(title)}</h2>
          <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(subtitle)}</p>
        </div>
        <div class="club-scout-controls">
          <div class="lobby-chips-row">${teamBtnsHtml}</div>
          ${playerSelectHtml}
        </div>
      </div>
      ${bodyHtml}
    </section>`;
}

export function renderLobbyTeamsPageHtml({
  data = null,
  readOnly = isLobbyReadOnly(),
  error = '',
  scouting = null,
  scoutingLoading = false,
  scoutingError = '',
  scoutTeamId = '',
  scoutPlayerId = '',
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
      ${renderClubScoutingSectionHtml({
        readOnly,
        scouting,
        loading: scoutingLoading,
        error: scoutingError,
        targetTeamId: scoutTeamId,
        targetPlayerId: scoutPlayerId,
      })}
      ${clashesHtml}
    </div>`;
}

export async function mount(container) {
  if (!container) return () => {};
  let data = null;
  let error = '';
  let scouting = null;
  let scoutingLoading = false;
  let scoutingError = '';
  let scoutTeamId = '';
  let scoutPlayerId = '';
  let destroyed = false;

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderLobbyTeamsPageHtml({
      data,
      readOnly: isLobbyReadOnly(),
      error,
      scouting,
      scoutingLoading,
      scoutingError,
      scoutTeamId,
      scoutPlayerId,
    });
  };

  const loadScouting = async () => {
    // Hard isolation: guests and public_user accounts NEVER call /api/lobby/scouting
    if (destroyed || isLobbyReadOnly()) {
      scouting = null;
      scoutingError = '';
      scoutingLoading = false;
      paint();
      return;
    }
    scoutingLoading = true;
    scoutingError = '';
    paint();
    try {
      const qs = new URLSearchParams();
      if (scoutTeamId) qs.set('targetTeamId', scoutTeamId);
      if (scoutPlayerId) qs.set('targetPlayerId', scoutPlayerId);
      const pin = getInMemoryAdminPin();
      const url = qs.toString() ? `/api/lobby/scouting?${qs.toString()}` : '/api/lobby/scouting';
      const res = await get(url, { headers: pin ? { 'X-Admin-Pin': pin } : {} });
      if (!destroyed && res?.ok) {
        scouting = res;
        if (!scoutTeamId && res.teamReport?.target_team?.id) {
          scoutTeamId = String(res.teamReport.target_team.id);
        }
      }
    } catch (err) {
      if (!destroyed) scoutingError = err?.message || 'Failed to load club scouting.';
    } finally {
      scoutingLoading = false;
      paint();
    }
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
    if (!error && !isLobbyReadOnly()) {
      void loadScouting();
    }
  };

  const onClick = (ev) => {
    if (ev.target?.closest?.('[data-lobby-retry]')) {
      void load(true);
      return;
    }
    if (ev.target?.closest?.('[data-club-scout-retry]')) {
      void loadScouting();
      return;
    }
    const teamBtn = ev.target?.closest?.('[data-club-scout-team]');
    if (teamBtn) {
      const nextTeamId = String(teamBtn.getAttribute('data-club-scout-team') || '');
      if (nextTeamId && nextTeamId !== scoutTeamId) {
        scoutTeamId = nextTeamId;
        scoutPlayerId = '';
        void loadScouting();
      }
    }
  };

  const onChange = (ev) => {
    const sel = ev.target;
    if (sel?.matches?.('[data-club-scout-player]')) {
      scoutPlayerId = String(sel.value || '');
      void loadScouting();
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  const unsub = subscribe(() => {
    if (isLobbyReadOnly()) {
      scouting = null;
      scoutingError = '';
    }
    paint();
  }, ['session', 'ui']);

  await load(false);

  return () => {
    destroyed = true;
    container.removeEventListener('click', onClick);
    container.removeEventListener('change', onChange);
    unsub();
  };
}
