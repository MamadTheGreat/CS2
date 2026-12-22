/* CS2 Coach 5v5 Showcase Team Balancer (v2.0)
 * Provides fair local preview balancing & copyable lineup text for all visitors.
 * Official assignment/clear mutations (POST /api/lobby assignTeams/clearTeams) are strictly
 * locked behind canMutateLobby() for community members and admins only.
 */
import {
  ensureLobbyData,
  indexById,
  isLobbyReadOnly,
  normalizeLobbyData,
  pickLobbyText,
  renderLobbyBannerHtml,
  renderLobbyEmptyHtml,
  renderLobbyErrorHtml,
} from './banner.js';
import { post } from '../core/api.js';
import { getInMemoryAdminPin } from '../core/auth.js';
import { setLobbyData, subscribe } from '../core/state.js';
import { esc, fmtDigits, getLocale, renderSkeleton, toast } from '../core/ui.js';

export const WEIGHT_PRESETS = [
  { id: '70_30', weekly: 0.7, overall: 0.3, en: '70% Series / 30% Overall', fa: '۷۰٪ سریز / ۳۰٪ کلی' },
  { id: '50_50', weekly: 0.5, overall: 0.5, en: '50% Series / 50% Overall', fa: '۵۰٪ سریز / ۵۰٪ کلی' },
  { id: '0_100', weekly: 0, overall: 1, en: '100% Overall', fa: '۱۰۰٪ آمار کلی' },
  { id: '100_0', weekly: 1, overall: 0, en: '100% Series', fa: '۱۰۰٪ سریز انتخابی' },
];

function computePlayerRatingFromMatches(playerId, matches) {
  let games = 0;
  let adrSum = 0;
  let adrCount = 0;
  let kSum = 0;
  let dSum = 0;

  for (const m of matches) {
    if (!Array.isArray(m.stats)) continue;
    for (const s of m.stats) {
      if (String(s.playerId || '') !== String(playerId)) continue;
      games += 1;
      kSum += Number(s.k ?? s.kills ?? 0) || 0;
      dSum += Number(s.d ?? s.deaths ?? 0) || 0;
      if (s.adr !== undefined && s.adr !== null && s.adr !== '') {
        adrSum += Number(s.adr) || 0;
        adrCount += 1;
      }
    }
  }

  if (adrCount > 0) return adrSum / adrCount;
  if (games > 0) {
    const kd = dSum > 0 ? kSum / dSum : kSum;
    return Math.max(30, Math.min(130, 55 + kd * 25));
  }
  return 75;
}

export function buildBalancerPool(data, { categoryId = '', weightId = '50_50' } = {}) {
  const safe = normalizeLobbyData(data);
  const preset = WEIGHT_PRESETS.find((w) => w.id === weightId) || WEIGHT_PRESETS[1];
  const weekMatches = categoryId
    ? safe.matches.filter((m) => String(m.categoryId || '') === String(categoryId))
    : safe.matches.slice(0, 6);

  return safe.players.map((p) => {
    const id = String(p.id);
    const overall = computePlayerRatingFromMatches(id, safe.matches);
    const weekly = computePlayerRatingFromMatches(id, weekMatches.length ? weekMatches : safe.matches);
    const combined = overall * preset.overall + weekly * preset.weekly;
    return {
      id,
      name: String(p.name || id),
      overall: Number(overall.toFixed(1)),
      weekly: Number(weekly.toFixed(1)),
      combined: Number(combined.toFixed(1)),
    };
  });
}

export function computeBalancedSplit(selectedPlayers, variantIndex = 0) {
  const list = Array.isArray(selectedPlayers) ? selectedPlayers.slice(0, 10) : [];
  const n = list.length;
  if (n < 2) {
    return {
      teamA: list,
      teamB: [],
      avgCombinedA: list[0]?.combined || 0,
      avgCombinedB: 0,
      avgWeeklyA: list[0]?.weekly || 0,
      avgWeeklyB: 0,
      avgOverallA: list[0]?.overall || 0,
      avgOverallB: 0,
      balancePct: 0,
    };
  }

  const half = Math.floor(n / 2);
  const candidates = [];

  const avgField = (arr, field) =>
    arr.length ? arr.reduce((acc, p) => acc + (Number(p[field]) || 0), 0) / arr.length : 0;

  const evalSplit = (idxA) => {
    const setA = new Set(idxA);
    const teamA = [];
    const teamB = [];
    for (let i = 0; i < n; i++) {
      if (setA.has(i)) teamA.push(list[i]);
      else teamB.push(list[i]);
    }
    const avgA = avgField(teamA, 'combined');
    const avgB = avgField(teamB, 'combined');
    const diff = Math.abs(avgA - avgB);
    const maxAvg = Math.max(avgA, avgB, 1);
    const balancePct = Math.max(0, Math.min(100, Math.round(100 - (diff / maxAvg) * 100)));
    candidates.push({
      teamA,
      teamB,
      avgCombinedA: Number(avgA.toFixed(1)),
      avgCombinedB: Number(avgB.toFixed(1)),
      avgWeeklyA: Number(avgField(teamA, 'weekly').toFixed(1)),
      avgWeeklyB: Number(avgField(teamB, 'weekly').toFixed(1)),
      avgOverallA: Number(avgField(teamA, 'overall').toFixed(1)),
      avgOverallB: Number(avgField(teamB, 'overall').toFixed(1)),
      balancePct,
      diff,
    });
  };

  if (n % 2 === 0 && n <= 10) {
    // Fix index 0 in Team A to avoid mirrored duplicate splits
    const comb = [0];
    const walk = (start) => {
      if (comb.length === half) {
        evalSplit(comb);
        return;
      }
      for (let i = start; i < n; i++) {
        comb.push(i);
        walk(i + 1);
        comb.pop();
      }
    };
    walk(1);
    candidates.sort((a, b) => a.diff - b.diff);
    return candidates[Math.abs(variantIndex) % Math.max(1, Math.min(5, candidates.length))];
  }

  // Odd fallback: alternating snake draft
  const sorted = list.slice().sort((a, b) => b.combined - a.combined);
  const teamA = [];
  const teamB = [];
  sorted.forEach((p, idx) => {
    if (idx % 2 === 0) teamA.push(p);
    else teamB.push(p);
  });
  const avgA = avgField(teamA, 'combined');
  const avgB = avgField(teamB, 'combined');
  const diff = Math.abs(avgA - avgB);
  return {
    teamA,
    teamB,
    avgCombinedA: Number(avgA.toFixed(1)),
    avgCombinedB: Number(avgB.toFixed(1)),
    avgWeeklyA: Number(avgField(teamA, 'weekly').toFixed(1)),
    avgWeeklyB: Number(avgField(teamB, 'weekly').toFixed(1)),
    avgOverallA: Number(avgField(teamA, 'overall').toFixed(1)),
    avgOverallB: Number(avgField(teamB, 'overall').toFixed(1)),
    balancePct: Math.max(0, Math.min(100, Math.round(100 - (diff / Math.max(avgA, avgB, 1)) * 100))),
  };
}

export function buildLineupCopyText(split, locale = getLocale()) {
  const isFa = locale === 'fa';
  const aNames = split.teamA.map((p) => `- ${p.name} (${p.combined})`).join('\n');
  const bNames = split.teamB.map((p) => `- ${p.name} (${p.combined})`).join('\n');
  if (isFa) {
    return `⚔️ ترکیب متعادل ۵v۵ (تعادل: ${split.balancePct}٪)\n\n🔵 تیم A (میانگین ${split.avgCombinedA})\n${aNames}\n\n🟡 تیم B (میانگین ${split.avgCombinedB})\n${bNames}`;
  }
  return `⚔️ Balanced 5v5 Lineup (Balance: ${split.balancePct}%)\n\n🔵 Team A (Avg ${split.avgCombinedA})\n${aNames}\n\n🟡 Team B (Avg ${split.avgCombinedB})\n${bNames}`;
}

export function renderBalancerPageHtml({
  data = null,
  selectedIds = [],
  categoryId = '',
  weightId = '50_50',
  variantIndex = 0,
  readOnly = isLobbyReadOnly(),
  busy = false,
  error = '',
} = {}) {
  const safe = normalizeLobbyData(data);
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: 'balancer', readOnly });

  if (error) {
    return `<div class="container lobby-page">${bannerHtml}${renderLobbyErrorHtml(error)}</div>`;
  }

  if (safe.players.length < 2) {
    return `
      <div class="container lobby-page">
        ${bannerHtml}
        ${renderLobbyEmptyHtml(
          pickLobbyText('Not enough lobby players yet', 'بازیکن کافی برای تیم‌ساز ثبت نشده است'),
          pickLobbyText('At least 2 players are needed to generate balanced 5v5 previews.', 'برای ساخت پیش‌نمایش ترکیب متعادل حداقل ۲ بازیکن لازم است.')
        )}
      </div>`;
  }

  const pool = buildBalancerPool(safe, { categoryId, weightId });
  const playerMap = indexById(safe.players);
  const selectedSet = new Set(selectedIds.map(String));
  const selectedPlayers = pool.filter((p) => selectedSet.has(p.id));
  const split = computeBalancedSplit(selectedPlayers, variantIndex);
  const canSubmitOfficial = !readOnly && selectedPlayers.length >= 2 && selectedPlayers.length % 2 === 0;
  const official = safe.lobbyState?.teamAssignment || null;

  const officialHtml = official
    ? `
      <section class="lobby-series-detail" aria-label="${esc(pickLobbyText('Current official lineup', 'ترکیب رسمی فعلی'))}">
        <div class="lobby-section-head">
          <div>
            <h2 class="lobby-section-title">${esc(pickLobbyText('Official Assigned Teams', 'ترکیب رسمی ثبت‌شده'))}</h2>
            <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(pickLobbyText(`Balance ${official.balancePct || 0}% · ${official.weightLabel || ''}`, `تعادل ${fmtDigits(official.balancePct || 0)}٪ · ${official.weightLabel || ''}`))}</p>
          </div>
          ${
            !readOnly
              ? `<button type="button" class="btn btn--danger btn--sm" data-balancer-clear ${busy ? 'disabled' : ''}>${esc(pickLobbyText('Clear Official Teams', 'لغو ترکیب رسمی'))}</button>`
              : `<span class="lobby-badge lobby-badge--readonly">${esc(pickLobbyText('Read-Only', 'فقط‌خواندنی'))}</span>`
          }
        </div>
        <div class="balancer-teams-grid">
          <div class="balancer-team-card balancer-team-card--a">
            <strong>${esc(pickLobbyText('Team A', 'تیم A'))}</strong>
            <div class="stack stack--xs">
              ${(official.teamA || []).map((id) => `<div class="balancer-roster-row"><span>${esc(playerMap.get(String(id))?.name || id)}</span></div>`).join('')}
            </div>
          </div>
          <div class="balancer-team-card balancer-team-card--b">
            <strong>${esc(pickLobbyText('Team B', 'تیم B'))}</strong>
            <div class="stack stack--xs">
              ${(official.teamB || []).map((id) => `<div class="balancer-roster-row"><span>${esc(playerMap.get(String(id))?.name || id)}</span></div>`).join('')}
            </div>
          </div>
        </div>
      </section>`
    : '';

  return `
    <div class="container lobby-page">
      ${bannerHtml}
      ${officialHtml}

      <section class="stack stack--sm">
        <div class="lobby-section-head">
          <div>
            <h2 class="lobby-section-title">${esc(pickLobbyText('5v5 Team Balancer (Local Preview)', 'تیم‌ساز ۵v۵ (پیش‌نمایش محلی)'))}</h2>
            <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(
              readOnly
                ? pickLobbyText(
                    'You can freely test balanced lineups and copy them for Discord. Official lobby team saving is restricted to members & admins.',
                    'می‌توانید به‌صورت آزاد ترکیب متعادل بسازید و متن آن را برای دیسکورد کپی کنید. ثبت رسمی ترکیب در لابی صرفاً برای اعضا و ادمین فعال است.'
                  )
                : pickLobbyText('Select up to 10 players and assign official balanced teams.', 'تا ۱۰ بازیکن را انتخاب کرده و ترکیب متعادل رسمی را ثبت کنید.')
            )}</p>
          </div>
          <div class="lobby-banner__badges">
            <button type="button" class="btn btn--outline btn--sm" data-balancer-shuffle ${selectedPlayers.length < 2 ? 'disabled' : ''}>
              ${esc(pickLobbyText('Next Fair Split', 'ترکیب متعادل بعدی'))}
            </button>
            <button type="button" class="btn btn--outline btn--sm" data-balancer-copy ${selectedPlayers.length < 2 ? 'disabled' : ''}>
              ${esc(pickLobbyText('Copy Lineup', 'کپی ترکیب'))}
            </button>
            ${
              !readOnly
                ? `<button type="button" class="btn btn--primary btn--sm" data-balancer-assign ${busy || !canSubmitOfficial ? 'disabled' : ''}>${esc(busy ? pickLobbyText('Saving...', 'در حال ثبت...') : pickLobbyText('Assign Official Teams', 'ثبت رسمی ترکیب'))}</button>`
                : `<span class="lobby-badge lobby-badge--readonly">${esc(pickLobbyText('🔒 Save Locked', '🔒 ثبت رسمی قفل'))}</span>`
            }
          </div>
        </div>

        <div class="balancer-controls">
          <div class="field">
            <label class="field__label" for="bal-weight">${esc(pickLobbyText('Rating Weight', 'وزن‌دهی امتیاز'))}</label>
            <select class="input" id="bal-weight" data-balancer-weight>
              ${WEIGHT_PRESETS.map((w) => `<option value="${esc(w.id)}"${w.id === weightId ? ' selected' : ''}>${esc(pickLobbyText(w.en, w.fa))}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field__label" for="bal-cat">${esc(pickLobbyText('Series Scope', 'محدوده دسته/هفته'))}</label>
            <select class="input" id="bal-cat" data-balancer-cat>
              <option value="">${esc(pickLobbyText('Latest 6 Matches', '۶ بازی آخر'))}</option>
              ${safe.categories.map((c) => `<option value="${esc(c.id)}"${String(categoryId) === String(c.id) ? ' selected' : ''}>${esc(c.name || c.id)}</option>`).join('')}
            </select>
          </div>
          <span class="text-xs text-muted">${esc(pickLobbyText(`Selected: ${selectedPlayers.length}/10`, `انتخاب‌شده: ${fmtDigits(selectedPlayers.length)}/۱۰`))}</span>
        </div>

        <div class="balancer-pool" role="group" aria-label="${esc(pickLobbyText('Select players', 'انتخاب بازیکنان'))}">
          ${pool
            .map((p) => {
              const active = selectedSet.has(p.id);
              return `
                <button type="button" class="balancer-player-chip${active ? ' is-active' : ''}" data-balancer-toggle="${esc(p.id)}" aria-pressed="${active ? 'true' : 'false'}">
                  <span>${esc(p.name)}</span>
                  <span class="balancer-player-chip__rating dir-ltr">${esc(fmtDigits(p.combined))}</span>
                </button>`;
            })
            .join('')}
        </div>

        <div class="balancer-meter-card">
          <div class="lobby-section-head">
            <strong class="text-sm">${esc(pickLobbyText('Estimated Balance Score', 'امتیاز تعادل تخمینی'))}</strong>
            <span class="num text-accent" style="font-weight:700;">${esc(fmtDigits(`${split.balancePct}%`))}</span>
          </div>
          <div class="balancer-meter" aria-hidden="true">
            <div class="balancer-meter__fill" style="width:${split.balancePct}%"></div>
          </div>
        </div>

        <div class="balancer-teams-grid">
          <div class="balancer-team-card balancer-team-card--a">
            <div class="lobby-section-head">
              <strong>${esc(pickLobbyText('Team A', 'تیم A'))}</strong>
              <span class="text-xs text-muted num">${esc(pickLobbyText(`Avg ${split.avgCombinedA}`, `میانگین ${fmtDigits(split.avgCombinedA)}`))}</span>
            </div>
            <div class="stack stack--xs">
              ${split.teamA.map((p) => `<div class="balancer-roster-row"><span>${esc(p.name)}</span><span class="num text-muted dir-ltr">${esc(fmtDigits(p.combined))}</span></div>`).join('')}
            </div>
          </div>
          <div class="balancer-team-card balancer-team-card--b">
            <div class="lobby-section-head">
              <strong>${esc(pickLobbyText('Team B', 'تیم B'))}</strong>
              <span class="text-xs text-muted num">${esc(pickLobbyText(`Avg ${split.avgCombinedB}`, `میانگین ${fmtDigits(split.avgCombinedB)}`))}</span>
            </div>
            <div class="stack stack--xs">
              ${split.teamB.map((p) => `<div class="balancer-roster-row"><span>${esc(p.name)}</span><span class="num text-muted dir-ltr">${esc(fmtDigits(p.combined))}</span></div>`).join('')}
            </div>
          </div>
        </div>
      </section>
    </div>`;
}

export async function mount(container) {
  if (!container) return () => {};
  let data = null;
  let error = '';
  let busy = false;
  let destroyed = false;
  let selectedIds = [];
  let categoryId = '';
  let weightId = '50_50';
  let variantIndex = 0;

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderBalancerPageHtml({
      data,
      selectedIds,
      categoryId,
      weightId,
      variantIndex,
      readOnly: isLobbyReadOnly(),
      busy,
      error,
    });
  };

  const load = async (force = false) => {
    error = '';
    container.innerHTML = `<div class="container lobby-page">${renderLobbyBannerHtml({ activeSubKey: 'balancer' })}${renderSkeleton('cards', 3)}</div>`;
    try {
      data = await ensureLobbyData({ force });
      const count = Math.min(10, data.players.length);
      const evenCount = count >= 2 ? count - (count % 2) : count;
      selectedIds = data.players.slice(0, evenCount).map((p) => String(p.id));
    } catch (err) {
      error = err?.message || 'Failed to load balancer data.';
    }
    paint();
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    if (target.closest('[data-lobby-retry]')) {
      void load(true);
      return;
    }

    const toggle = target.closest('[data-balancer-toggle]');
    if (toggle) {
      const id = String(toggle.getAttribute('data-balancer-toggle') || '');
      if (selectedIds.includes(id)) {
        selectedIds = selectedIds.filter((x) => x !== id);
      } else if (selectedIds.length < 10) {
        selectedIds = [...selectedIds, id];
      }
      variantIndex = 0;
      paint();
      return;
    }

    if (target.closest('[data-balancer-shuffle]')) {
      variantIndex = (variantIndex + 1) % 5;
      paint();
      return;
    }

    if (target.closest('[data-balancer-copy]')) {
      const pool = buildBalancerPool(data, { categoryId, weightId });
      const split = computeBalancedSplit(pool.filter((p) => selectedIds.includes(p.id)), variantIndex);
      const text = buildLineupCopyText(split);
      try {
        await navigator.clipboard.writeText(text);
        toast(pickLobbyText('Balanced lineup copied to clipboard.', 'ترکیب متعادل در کلیپ‌بورد کپی شد.'), 'ok');
      } catch {
        toast(pickLobbyText('Copy unavailable in this browser context.', 'کپی خودکار در این مرورگر در دسترس نیست.'), 'info');
      }
      return;
    }

    if (isLobbyReadOnly()) return;

    if (target.closest('[data-balancer-assign]')) {
      const pool = buildBalancerPool(data, { categoryId, weightId });
      const split = computeBalancedSplit(pool.filter((p) => selectedIds.includes(p.id)), variantIndex);
      if (!split.teamA.length || split.teamA.length !== split.teamB.length) return;
      const preset = WEIGHT_PRESETS.find((w) => w.id === weightId) || WEIGHT_PRESETS[1];
      const cat = (data?.categories || []).find((c) => String(c.id) === String(categoryId));
      busy = true;
      paint();
      try {
        const pin = getInMemoryAdminPin();
        const payload = {
          action: 'assignTeams',
          teamA: split.teamA.map((p) => p.id),
          teamB: split.teamB.map((p) => p.id),
          weightLabel: pickLobbyText(preset.en, preset.fa),
          weekLabel: cat?.name || pickLobbyText('Latest Matches', 'آخرین بازی‌ها'),
          avgCombinedA: split.avgCombinedA,
          avgCombinedB: split.avgCombinedB,
          avgWeeklyA: split.avgWeeklyA,
          avgWeeklyB: split.avgWeeklyB,
          avgOverallA: split.avgOverallA,
          avgOverallB: split.avgOverallB,
          balancePct: split.balancePct,
        };
        const res = await post('/api/lobby', pin ? { state: payload, pin } : { state: payload });
        data = res;
        setLobbyData(res, { loading: false, loaded: true });
        toast(pickLobbyText('Official teams assigned.', 'ترکیب رسمی با موفقیت ثبت شد.'), 'ok');
      } catch (err) {
        toast(err?.message || pickLobbyText('Failed to assign official teams.', 'ثبت ترکیب رسمی ناموفق بود.'), 'danger');
      } finally {
        busy = false;
        paint();
      }
      return;
    }

    if (target.closest('[data-balancer-clear]')) {
      busy = true;
      paint();
      try {
        const pin = getInMemoryAdminPin();
        const res = await post('/api/lobby', pin ? { state: { action: 'clearTeams' }, pin } : { state: { action: 'clearTeams' } });
        data = res;
        setLobbyData(res, { loading: false, loaded: true });
        toast(pickLobbyText('Official teams cleared.', 'ترکیب رسمی پاک شد.'), 'info');
      } catch (err) {
        toast(err?.message || pickLobbyText('Failed to clear official teams.', 'لغو ترکیب رسمی ناموفق بود.'), 'danger');
      } finally {
        busy = false;
        paint();
      }
    }
  };

  const onChange = (ev) => {
    const el = ev.target;
    if (!el || !el.getAttribute) return;
    if (el.hasAttribute('data-balancer-weight')) {
      weightId = String(el.value || '50_50');
      variantIndex = 0;
      paint();
    } else if (el.hasAttribute('data-balancer-cat')) {
      categoryId = String(el.value || '');
      variantIndex = 0;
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
