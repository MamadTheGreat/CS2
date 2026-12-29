/* CS2 Coach 5v5 Club Tactical Strategies Page (/public/js/lobby/strats.js)
 * Route: /lobby/strats
 * Shared tactical playbook for verified 5v5 club members and admins ONLY.
 * Guests and public_user accounts receive a locked notice and trigger ZERO /api/lobby/strats calls.
 */
import { del, get, post } from '../core/api.js';
import { getInMemoryAdminPin } from '../core/auth.js';
import { ACTIVE_DUTY_MAPS, formatMapLabel, normalizeMapSlug } from '../core/maps-meta.js';
import { subscribe } from '../core/state.js';
import { esc, fmtDate, fmtDigits, getLocale, renderSkeleton, t, toast } from '../core/ui.js';
import {
  buildClubUtilityTimingSummary,
  consumePendingStratBoardDraft,
  mountStratBoard,
  normalizeStratDocument,
} from '../components/strat-board.js';
import {
  isLobbyReadOnly,
  pickLobbyText,
  renderLobbyBannerHtml,
  renderLobbyEmptyHtml,
  renderLobbyErrorHtml,
} from './banner.js';

function buildClubAuthHeaders() {
  const pin = getInMemoryAdminPin();
  return pin ? { 'X-Admin-Pin': pin } : {};
}

export function filterClubStrats(strats, { mapFilter = 'all', sideFilter = 'all', query = '' } = {}) {
  const list = Array.isArray(strats) ? strats : [];
  const wantMap = mapFilter && mapFilter !== 'all' ? normalizeMapSlug(mapFilter) : '';
  const wantSide = sideFilter === 'T' || sideFilter === 'CT' ? sideFilter : '';
  const q = String(query || '').trim().toLowerCase();

  return list.filter((st) => {
    if (!st || typeof st !== 'object') return false;
    if (wantMap && normalizeMapSlug(st.slug || st.map || 'mirage') !== wantMap) return false;
    if (wantSide && String(st.side || 'T').toUpperCase() !== wantSide) return false;
    if (q) {
      const hay = `${st.title || ''} ${st.slug || ''} ${st.notes || ''} ${st.authorName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function renderClubInsightsSectionHtml({
  insights = null,
  insightsLoading = false,
  insightsError = '',
  targetTeamId = '',
} = {}) {
  const isFa = getLocale() === 'fa';
  if (insightsLoading && !insights) {
    return `<section class="lobby-strat-insights card-surface">${renderSkeleton('rows', 2)}</section>`;
  }
  if (insightsError && !insights) {
    return `<section class="lobby-strat-insights card-surface"><div class="lobby-strat-insights__empty"><p class="text-xs text-muted" style="margin:0;">${esc(insightsError)}</p></div></section>`;
  }
  const targets = Array.isArray(insights?.availableTargets) ? insights.availableTargets : [];
  const activeTeamId = targetTeamId || insights?.targetTeam?.id || targets[0]?.id || '';
  const matchesCount = Number(insights?.matchesAnalyzed || 0);
  const minGames = Number(insights?.minGames || 3);
  const patterns = Array.isArray(insights?.patterns) ? insights.patterns : [];

  const teamsHtml = targets.length
    ? `<div class="lobby-strat-insights__teams" role="group" aria-label="${esc(t('stratBoard.clubInsightsTeamAria', {}, pickLobbyText('Select club team for patterns', 'انتخاب تیم کلاب برای الگوها')))}">
        ${targets
          .map((tm) => `<button type="button" class="lobby-chip${String(tm.id) === String(activeTeamId) ? ' is-active' : ''}" data-club-insight-team="${esc(tm.id)}">${esc(tm.name)}</button>`)
          .join('')}
      </div>`
    : '';

  const presetLabel = (presetType) => {
    if (presetType === 'retake_setup') return t('stratBoard.clubInsightsPresetRetake', {}, pickLobbyText('Retake', 'ریتیک'));
    if (presetType === 'role_balance') return t('stratBoard.clubInsightsPresetRoles', {}, pickLobbyText('5-Role Balance', 'توازن ۵ نقش'));
    if (presetType === 'threat_contain') return t('stratBoard.clubInsightsPresetCounter', {}, pickLobbyText('Counter Setup', 'مهار حریف'));
    return t('stratBoard.clubInsightsPresetExecute', {}, pickLobbyText('Execute Setup', 'ست‌آپ حمله'));
  };

  const bodyHtml = (!insights || insights.status !== 'ready' || !patterns.length)
    ? `<div class="lobby-strat-insights__empty" data-club-insights-empty>
        <strong class="text-sm">${esc(t('stratBoard.clubInsightsEmptyTitle', {}, pickLobbyText('Not enough club match history yet', 'دادهٔ کافی برای استخراج الگوی تیمی نیست')))}</strong>
        <p class="text-xs text-muted" style="margin:0;">${esc(
          insights?.note || t(
            'stratBoard.clubInsightsEmptySub',
            { min: isFa ? fmtDigits(minGames) : minGames },
            pickLobbyText(
              `At least ${minGames} recorded 5v5 club matches are required to generate recurring setup and retake patterns.`,
              `برای پیشنهاد خودکار ست‌آپ و ریتیک از روی تاریخچهٔ کلاب حداقل ${fmtDigits(minGames)} بازی ثبت‌شده لازم است.`
            )
          )
        )}</p>
      </div>`
    : `<div class="lobby-strat-insights__grid">
        ${patterns
          .map((pat) => {
            const isStrength = pat.kind === 'strength';
            const kindLabel = isStrength
              ? t('stratBoard.clubInsightsKindStrength', {}, pickLobbyText('Strength', 'نقطه قوت'))
              : t('stratBoard.clubInsightsKindWeakness', {}, pickLobbyText('Weakness', 'نقطه ضعف'));
            return `<article class="lobby-pattern-card is-${isStrength ? 'strength' : 'weakness'}" data-club-pattern-card="${esc(pat.id)}">
              <div>
                <div class="lobby-pattern-card__badges">
                  <span class="lobby-pattern-badge is-${isStrength ? 'strength' : 'weakness'}">${esc(kindLabel)}</span>
                  <span class="lobby-pattern-badge">${esc(presetLabel(pat.presetType))}</span>
                  <span class="lobby-strat-side is-${esc(String(pat.side || 'T').toLowerCase())}">${esc(pat.side || 'T')}</span>
                  <span class="lobby-strat-map dir-ltr">${esc(formatMapLabel(pat.map))}</span>
                </div>
                <strong class="lobby-pattern-card__title" style="margin-top:8px;">${esc(pat.title || '')}</strong>
                <p class="lobby-pattern-card__desc" style="margin-top:4px;">${esc(pat.summary || '')}</p>
              </div>
              <div class="lobby-pattern-card__foot">
                <button type="button" class="btn btn--accent-outline btn--sm" data-club-apply-pattern="${esc(pat.id)}">${esc(t('stratBoard.clubInsightsApplyBtn', {}, pickLobbyText('Load on Club Board', 'بارگذاری روی تخته کلاب')))}</button>
              </div>
            </article>`;
          })
          .join('')}
      </div>`;

  return `
    <section class="lobby-strat-insights card-surface" data-club-insights-section>
      <div class="lobby-strat-insights__head">
        <div>
          <h3 class="lobby-section-title" style="margin:0; font-size:0.96rem;">${esc(t('stratBoard.clubInsightsTitle', {}, pickLobbyText('Recurring Club Patterns from Match History', 'الگوهای پرتکرار تیم از تاریخچهٔ کلاب')))}</h3>
          <p class="text-xs text-muted" style="margin:3px 0 0;">${esc(
            t(
              'stratBoard.clubInsightsSub',
              { count: isFa ? fmtDigits(matchesCount) : matchesCount },
              pickLobbyText(
                `Setup and retake suggestions built from ${matchesCount} recorded 5v5 club matches (strictly isolated from solo space).`,
                `پیشنهاد ست‌آپ و ریتیک بر اساس ${fmtDigits(matchesCount)} مسابقهٔ ثبت‌شده در کلاب ۵v۵ (کاملاً جدا از فضای شخصی).`
              )
            )
          )}</p>
        </div>
        ${teamsHtml}
      </div>
      ${bodyHtml}
    </section>`;
}

export function renderClubStratsPageHtml({
  readOnly = isLobbyReadOnly(),
  strats = [],
  mapFilter = 'all',
  sideFilter = 'all',
  query = '',
  activeStratId = '',
  confirmDeleteId = '',
  loading = false,
  saving = false,
  error = '',
  insights = null,
  insightsLoading = false,
  insightsError = '',
  insightTeamId = '',
} = {}) {
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: 'strats', readOnly });

  if (readOnly) {
    return `
      <div class="container lobby-page">
        ${bannerHtml}
        <section class="lobby-strats-locked">
          ${renderLobbyEmptyHtml(
            t('stratBoard.clubLockedTitle', {}, pickLobbyText('5v5 Club Members Only', 'ویژهٔ اعضای رسمی کلاب ۵v۵')),
            t(
              'stratBoard.clubLockedDesc',
              {},
              pickLobbyText(
                'Shared 5v5 club strategies are private to verified Bahare/Fartang club members and admins. Your personal Strat Board in /lineups remains private in your own Google Drive.',
                'تختهٔ تاکتیک‌های کلاب ۵v۵ منحصراً در دسترس اعضای تأییدشدهٔ کلاب (بهاره/فرتنگ) و ادمین است. تختهٔ تاکتیک شخصی شما در بخش /lineups کاملاً خصوصی و جدا روی گوگل درایو خودتان باقی می‌ماند.'
              )
            )
          )}
          <div class="lobby-strats-locked__actions">
            <a href="/lineups?tab=board" data-nav-link class="btn btn--primary btn--sm">${esc(t('stratBoard.clubOpenPersonalBtn', {}, pickLobbyText('Open My Personal Strat Board', 'باز کردن تختهٔ تاکتیک شخصی')))}</a>
            <a href="/lobby" data-nav-link class="btn btn--ghost btn--sm">${esc(t('stratBoard.clubBackOverviewBtn', {}, pickLobbyText('Back to 5v5 Overview', 'بازگشت به نمای کلی ۵v۵')))}</a>
          </div>
        </section>
      </div>`;
  }

  if (loading && !strats.length) {
    return `
      <div class="container lobby-page">
        ${bannerHtml}
        ${renderSkeleton('cards', 4)}
      </div>`;
  }

  if (error) {
    return `
      <div class="container lobby-page">
        ${bannerHtml}
        ${renderLobbyErrorHtml(error)}
      </div>`;
  }

  const isFa = getLocale() === 'fa';
  const filtered = filterClubStrats(strats, { mapFilter, sideFilter, query });
  const mapButtonsHtml = [
    `<button type="button" class="lobby-chip${mapFilter === 'all' ? ' is-active' : ''}" data-club-map="all">${esc(t('lineups.allMaps', {}, pickLobbyText('All Maps', 'همهٔ مپ‌ها')))}</button>`,
    ...ACTIVE_DUTY_MAPS.map(
      (m) => `<button type="button" class="lobby-chip${mapFilter === m.slug ? ' is-active' : ''}" data-club-map="${esc(m.slug)}">${esc(m.label)}</button>`
    ),
  ].join('');

  const cardsHtml = filtered.length
    ? filtered
        .map((st) => {
          const isActive = st.id === activeStratId;
          const isConfirm = st.id === confirmDeleteId;
          const title = String(st.title || '').trim() || `${formatMapLabel(st.slug)} (${st.side || 'T'})`;
          const author = String(st.authorName || '').trim() || t('stratBoard.clubAuthorFallback', {}, pickLobbyText('Club Member', 'عضو کلاب'));
          const updatedTxt = st.updatedAt ? fmtDate(st.updatedAt, { month: 'short', day: 'numeric' }) : '';
          const count = Array.isArray(st.items) ? st.items.length : 0;
          const clubSummary = buildClubUtilityTimingSummary(st);
          const badgesHtml = (clubSummary.assignedCount > 0 || clubSummary.totalSyncedUtilities > 0)
            ? `<div class="lobby-strat-card__badges">
                ${clubSummary.assignedCount > 0 ? `<span class="lobby-strat-badge is-roles${clubSummary.assignedCount === clubSummary.totalRoles ? ' is-full' : ''}">${esc(t('stratBoard.clubRolesFilledBadge', { count: isFa ? fmtDigits(clubSummary.assignedCount) : clubSummary.assignedCount, total: isFa ? fmtDigits(clubSummary.totalRoles) : clubSummary.totalRoles }, isFa ? `${fmtDigits(clubSummary.assignedCount)}/${fmtDigits(clubSummary.totalRoles)} نقش` : `${clubSummary.assignedCount}/${clubSummary.totalRoles} roles`))}</span>` : ''}
                ${clubSummary.totalSyncedUtilities > 0 ? `<span class="lobby-strat-badge is-timing">${esc(t('stratBoard.clubUtilSyncedBadge', { count: isFa ? fmtDigits(clubSummary.totalSyncedUtilities) : clubSummary.totalSyncedUtilities }, isFa ? `${fmtDigits(clubSummary.totalSyncedUtilities)} یوتیلیتی همگام` : `${clubSummary.totalSyncedUtilities} synced util`))}</span>` : ''}
              </div>`
            : '';

          return `
            <article class="lobby-strat-card${isActive ? ' is-active' : ''}">
              <button type="button" class="lobby-strat-card__main" data-club-load="${esc(st.id)}">
                <div class="lobby-strat-card__top">
                  <span class="lobby-strat-side is-${esc(String(st.side || 'T').toLowerCase())}">${esc(st.side || 'T')}</span>
                  <span class="lobby-strat-map dir-ltr">${esc(formatMapLabel(st.slug))}</span>
                </div>
                <strong class="lobby-strat-card__title">${esc(title)}</strong>
                ${badgesHtml}
                <div class="lobby-strat-card__meta">
                  <span>${esc(t('stratBoard.clubByAuthor', { author }, pickLobbyText(`By ${author}`, `توسط ${author}`)))}</span>
                  <span>${esc(t('stratBoard.clubItemsCount', { count: isFa ? fmtDigits(count) : count }, isFa ? `${fmtDigits(count)} المان` : `${count} items`))}${updatedTxt ? ` · ${esc(updatedTxt)}` : ''}</span>
                </div>
              </button>
              <div class="lobby-strat-card__foot">
                ${
                  isConfirm
                    ? `<button type="button" class="btn btn--danger btn--sm" data-club-confirm-del="${esc(st.id)}">${esc(t('lineups.confirmDeleteBtn', {}, pickLobbyText('Confirm Delete', 'حذف قطعی')))}</button>
                       <button type="button" class="btn btn--ghost btn--sm" data-club-cancel-del>${esc(t('lineups.cancelBtn', {}, pickLobbyText('Cancel', 'انصراف')))}</button>`
                    : `<button type="button" class="btn btn--ghost btn--sm" data-club-del="${esc(st.id)}">${esc(t('lineups.deleteBtn', {}, pickLobbyText('Delete', 'حذف')))}</button>`
                }
              </div>
            </article>`;
        })
        .join('')
    : renderLobbyEmptyHtml(
        t('stratBoard.clubEmptyTitle', {}, pickLobbyText('No 5v5 club strategies saved yet', 'هنوز استراتژی ۵v۵ کلاب ثبت نشده است')),
        t(
          'stratBoard.clubEmptyDesc',
          {},
          pickLobbyText(
            'Draw execute paths, grenade setups, and player roles on the board below and save directly to the club playbook.',
            'مسیرها، اسموک/فلش‌ها و نقش مهره‌ها را روی تختهٔ تاکتیک پایین بکشید و در دفترچهٔ مشترک کلاب ذخیره کنید.'
          )
        )
      );

  return `
    <div class="container lobby-page">
      ${bannerHtml}

      <section class="lobby-strats-head card-surface">
        <div class="lobby-strats-head__row">
          <div>
            <h2 class="lobby-section-title" style="margin:0;">${esc(t('stratBoard.clubPlaybookTitle', {}, pickLobbyText('Shared 5v5 Club Playbook', 'دفترچهٔ تاکتیک‌های مشترک کلاب ۵v۵')))}</h2>
            <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(
              t(
                'stratBoard.clubPlaybookSub',
                { count: isFa ? fmtDigits(strats.length) : strats.length },
                pickLobbyText(
                  `${strats.length} shared club ${strats.length === 1 ? 'strategy' : 'strategies'} stored for club members only.`,
                  `${fmtDigits(strats.length)} استراتژی مشترک مخصوص اعضای کلاب در شیت مشترک کلاب ذخیره شده است.`
                )
              )
            )}</p>
          </div>
          <div class="lobby-strats-head__actions">
            <button type="button" class="btn btn--primary btn--sm" data-club-action="save" ${saving ? 'disabled' : ''}>${esc(
              saving
                ? t('lineups.saving', {}, pickLobbyText('Saving...', 'در حال ذخیره...'))
                : activeStratId
                  ? t('stratBoard.clubSaveChangesBtn', {}, pickLobbyText('Save Changes', 'ذخیرهٔ تغییرات کلاب'))
                  : t('stratBoard.clubSaveBtn', {}, pickLobbyText('Save to Club Playbook', 'ذخیره در تاکتیک‌های کلاب'))
            )}</button>
            ${
              activeStratId
                ? `<button type="button" class="btn btn--accent-outline btn--sm" data-club-action="save-new" ${saving ? 'disabled' : ''}>${esc(t('stratBoard.clubSaveCopyBtn', {}, pickLobbyText('Save as Copy', 'ذخیره با نسخهٔ جدید')))}</button>`
                : ''
            }
            <button type="button" class="btn btn--ghost btn--sm" data-club-action="new">${esc(t('stratBoard.clubNewBlankBtn', {}, pickLobbyText('New Blank Board', 'تختهٔ جدید')))}</button>
          </div>
        </div>

        <div class="lobby-strats-filters">
          <div class="lobby-chips-row">${mapButtonsHtml}</div>
          <div class="lobby-strats-filters__right">
            <div class="lineups-seg" role="group" aria-label="${esc(t('stratBoard.clubSideAria', {}, pickLobbyText('Filter by side', 'فیلتر ساید')))}">
              <button type="button" class="lineups-seg__btn${sideFilter === 'all' ? ' is-active' : ''}" data-club-side="all">${esc(t('lineups.all', {}, pickLobbyText('All', 'همه')))}</button>
              <button type="button" class="lineups-seg__btn is-t${sideFilter === 'T' ? ' is-active' : ''}" data-club-side="T">T</button>
              <button type="button" class="lineups-seg__btn is-ct${sideFilter === 'CT' ? ' is-active' : ''}" data-club-side="CT">CT</button>
            </div>
            <input
              type="search"
              class="sb-input"
              data-club-search
              value="${esc(query)}"
              placeholder="${esc(t('stratBoard.clubSearchPlaceholder', {}, pickLobbyText('Search club strats...', 'جستجوی تاکتیک کلاب...')))}"
              aria-label="${esc(t('stratBoard.clubSearchAria', {}, pickLobbyText('Search club strategies', 'جستجوی تاکتیک‌های کلاب')))}"
            />
          </div>
        </div>

        <div class="lobby-strats-grid">${cardsHtml}</div>
      </section>

      ${renderClubInsightsSectionHtml({ insights, insightsLoading, insightsError, targetTeamId: insightTeamId })}

      <section id="lobby-strat-board-host" class="lobby-strat-board-host" aria-label="${esc(t('stratBoard.clubBoardAria', {}, pickLobbyText('Club tactical strat board', 'تختهٔ تاکتیک کلاب')))}"></section>
    </div>`;
}

export async function mount(container) {
  if (!container) return () => {};
  let destroyed = false;
  let stratBoardCtrl = null;
  const pendingClubDraft =
    !isLobbyReadOnly() && typeof consumePendingStratBoardDraft === 'function'
      ? consumePendingStratBoardDraft('club_lobby')
      : null;
  let currentDoc = pendingClubDraft || null;

  const state = {
    strats: [],
    mapFilter: pendingClubDraft?.slug ? normalizeMapSlug(pendingClubDraft.slug) : 'all',
    sideFilter: 'all',
    query: '',
    activeStratId: '',
    confirmDeleteId: '',
    loading: !isLobbyReadOnly(),
    saving: false,
    error: '',
    insights: null,
    insightsLoading: !isLobbyReadOnly(),
    insightsError: '',
    insightTeamId: '',
  };

  const paint = () => {
    if (destroyed) return;
    if (stratBoardCtrl) {
      currentDoc = stratBoardCtrl.getDocument();
      stratBoardCtrl.unmount();
      stratBoardCtrl = null;
    }

    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const keepSearchFocus = Boolean(activeEl && activeEl.matches?.('[data-club-search]'));
    const sStart = keepSearchFocus ? activeEl.selectionStart : null;
    const sEnd = keepSearchFocus ? activeEl.selectionEnd : null;

    const readOnly = isLobbyReadOnly();
    container.innerHTML = renderClubStratsPageHtml({ ...state, readOnly });

    if (keepSearchFocus) {
      const inp = container.querySelector('[data-club-search]');
      if (inp && typeof inp.focus === 'function') {
        inp.focus();
        if (sStart !== null && typeof inp.setSelectionRange === 'function') {
          try {
            inp.setSelectionRange(sStart, sEnd);
          } catch {}
        }
      }
    }

    if (!readOnly && !state.loading && !state.error) {
      const host = container.querySelector('#lobby-strat-board-host');
      if (host) {
        stratBoardCtrl = mountStratBoard(host, {
          mapSlug: state.mapFilter === 'all' ? 'mirage' : state.mapFilter,
          initialDoc: currentDoc,
          clubMode: true,
          onChange: (nextDoc) => {
            currentDoc = nextDoc;
          },
        });
      }
    }
  };

  const loadInsights = async (targetTeamId = state.insightTeamId) => {
    if (isLobbyReadOnly()) {
      state.insights = null;
      state.insightsLoading = false;
      state.insightsError = '';
      return;
    }
    state.insightsLoading = true;
    state.insightsError = '';
    try {
      const qs = new URLSearchParams();
      if (targetTeamId) qs.set('targetTeamId', targetTeamId);
      if (state.mapFilter && state.mapFilter !== 'all') qs.set('map', state.mapFilter);
      if (state.sideFilter === 'T' || state.sideFilter === 'CT') qs.set('side', state.sideFilter);
      const url = `/api/lobby/strats/insights${qs.toString() ? `?${qs.toString()}` : ''}`;
      const res = await get(url, { headers: buildClubAuthHeaders() });
      if (destroyed) return;
      state.insights = res && typeof res === 'object' ? res : null;
      if (res?.targetTeam?.id) state.insightTeamId = String(res.targetTeam.id);
    } catch (err) {
      if (destroyed) return;
      state.insightsError = err?.message || t('stratBoard.clubInsightsLoadErr', {}, pickLobbyText('Failed to load recurring club patterns.', 'بارگذاری الگوهای تیمی کلاب ناموفق بود.'));
    } finally {
      state.insightsLoading = false;
      if (!destroyed) paint();
    }
  };

  const loadStrats = async () => {
    if (isLobbyReadOnly()) {
      state.loading = false;
      state.strats = [];
      state.insights = null;
      state.insightsLoading = false;
      state.error = '';
      paint();
      return;
    }
    state.loading = true;
    state.error = '';
    paint();
    try {
      const res = await get('/api/lobby/strats', { headers: buildClubAuthHeaders() });
      if (destroyed) return;
      state.strats = Array.isArray(res?.strats) ? res.strats : [];
      if (!currentDoc && state.strats.length) {
        currentDoc = normalizeStratDocument(state.strats[0]);
        state.activeStratId = state.strats[0].id;
      }
      void loadInsights(state.insightTeamId);
    } catch (err) {
      if (destroyed) return;
      state.error = err?.message || t('stratBoard.clubLoadErr', {}, pickLobbyText('Failed to load club strategies.', 'بارگذاری استراتژی‌های کلاب ناموفق بود.'));
    } finally {
      state.loading = false;
      if (!destroyed) paint();
    }
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    if (target.closest('[data-lobby-retry]')) {
      void loadStrats();
      return;
    }

    if (isLobbyReadOnly()) return;

    const insightTeamBtn = target.closest('[data-club-insight-team]');
    if (insightTeamBtn) {
      const nextTeam = insightTeamBtn.getAttribute('data-club-insight-team') || '';
      if (nextTeam && nextTeam !== state.insightTeamId) {
        state.insightTeamId = nextTeam;
        paint();
        void loadInsights(nextTeam);
      }
      return;
    }

    const applyPatternBtn = target.closest('[data-club-apply-pattern]');
    if (applyPatternBtn) {
      const patId = applyPatternBtn.getAttribute('data-club-apply-pattern') || '';
      const foundPat = (Array.isArray(state.insights?.patterns) ? state.insights.patterns : []).find(
        (p) => String(p.id) === patId
      );
      if (foundPat && foundPat.seedHints) {
        currentDoc = normalizeStratDocument({
          ...foundPat.seedHints,
          id: '',
          scope: 'club',
          source: 'club',
        });
        state.activeStratId = '';
        state.confirmDeleteId = '';
        toast(
          t(
            'stratBoard.clubInsightsAppliedToast',
            { title: foundPat.title || '' },
            pickLobbyText(
              `Loaded "${foundPat.title || ''}" onto the club strat board. Click Save to keep it.`,
              `الگوی «${foundPat.title || ''}» روی تختهٔ تاکتیک کلاب بارگذاری شد. برای ثبت نهایی، ذخیره را بزنید.`
            )
          ),
          'ok'
        );
        paint();
        const hostEl = container.querySelector('#lobby-strat-board-host');
        if (hostEl && typeof hostEl.scrollIntoView === 'function') {
          try { hostEl.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch {}
        }
      }
      return;
    }

    const mapBtn = target.closest('[data-club-map]');
    if (mapBtn) {
      state.mapFilter = mapBtn.getAttribute('data-club-map') || 'all';
      state.confirmDeleteId = '';
      paint();
      return;
    }

    const sideBtn = target.closest('[data-club-side]');
    if (sideBtn) {
      const nextSide = sideBtn.getAttribute('data-club-side') || 'all';
      state.sideFilter = nextSide === 'T' || nextSide === 'CT' ? nextSide : 'all';
      state.confirmDeleteId = '';
      paint();
      return;
    }

    const loadBtn = target.closest('[data-club-load]');
    if (loadBtn) {
      const id = loadBtn.getAttribute('data-club-load') || '';
      const found = state.strats.find((s) => String(s.id) === id);
      if (found) {
        currentDoc = normalizeStratDocument(found);
        state.activeStratId = found.id;
        state.confirmDeleteId = '';
        paint();
      }
      return;
    }

    const delBtn = target.closest('[data-club-del]');
    if (delBtn) {
      state.confirmDeleteId = delBtn.getAttribute('data-club-del') || '';
      paint();
      return;
    }

    if (target.closest('[data-club-cancel-del]')) {
      state.confirmDeleteId = '';
      paint();
      return;
    }

    const confirmDel = target.closest('[data-club-confirm-del]');
    if (confirmDel) {
      const id = confirmDel.getAttribute('data-club-confirm-del') || '';
      state.confirmDeleteId = '';
      const pin = getInMemoryAdminPin();
      try {
        const res = await del(`/api/lobby/strats/${encodeURIComponent(id)}`, {
          headers: buildClubAuthHeaders(),
          body: pin ? { pin } : {},
        });
        if (destroyed) return;
        state.strats = Array.isArray(res?.strats) ? res.strats : state.strats.filter((s) => s.id !== id);
        if (state.activeStratId === id) state.activeStratId = '';
        toast(t('stratBoard.clubDeleteOk', {}, pickLobbyText('Club strategy deleted.', 'استراتژی کلاب حذف شد.')), 'ok');
      } catch (err) {
        toast(err?.message || t('stratBoard.clubDeleteErr', {}, pickLobbyText('Failed to delete strategy.', 'حذف استراتژی ناموفق بود.')), 'danger');
      }
      paint();
      return;
    }

    const actBtn = target.closest('[data-club-action]');
    if (actBtn) {
      const act = actBtn.getAttribute('data-club-action');
      if (act === 'new') {
        state.activeStratId = '';
        state.confirmDeleteId = '';
        currentDoc = normalizeStratDocument({
          slug: state.mapFilter === 'all' ? 'mirage' : state.mapFilter,
          side: state.sideFilter === 'CT' ? 'CT' : 'T',
          level: 'upper',
          title: '',
          items: [],
          notes: '',
        });
        paint();
      } else if (act === 'save' || act === 'save-new') {
        const docSnap = stratBoardCtrl ? stratBoardCtrl.getDocument() : currentDoc;
        if (!docSnap) return;
        state.saving = true;
        paint();
        const pin = getInMemoryAdminPin();
        try {
          const payload = {
            ...docSnap,
            id: act === 'save-new' ? '' : (state.activeStratId || ''),
          };
          const res = await post(
            '/api/lobby/strats',
            pin ? { strat: payload, pin } : { strat: payload },
            { headers: buildClubAuthHeaders() }
          );
          if (destroyed) return;
          state.strats = Array.isArray(res?.strats) ? res.strats : state.strats;
          if (res?.strat?.id) {
            state.activeStratId = res.strat.id;
            currentDoc = normalizeStratDocument(res.strat);
          }
          toast(t('stratBoard.clubSaveOk', {}, pickLobbyText('Saved to 5v5 club playbook.', 'در دفترچهٔ تاکتیک کلاب ذخیره شد.')), 'ok');
        } catch (err) {
          toast(err?.message || t('stratBoard.clubSaveErr', {}, pickLobbyText('Failed to save club strategy.', 'ذخیرهٔ استراتژی کلاب ناموفق بود.')), 'danger');
        } finally {
          state.saving = false;
          if (!destroyed) paint();
        }
      }
    }
  };

  const onInput = (ev) => {
    const inp = ev.target?.closest?.('[data-club-search]');
    if (!inp) return;
    state.query = inp.value || '';
    state.confirmDeleteId = '';
    paint();
  };

  container.addEventListener('click', onClick);
  container.addEventListener('input', onInput);

  const unsub = subscribe(() => {
    const nowReadOnly = isLobbyReadOnly();
    if (!nowReadOnly && !state.strats.length && !state.loading && !state.error) {
      void loadStrats();
    } else {
      paint();
    }
  }, ['session', 'ui']);

  await loadStrats();

  return () => {
    destroyed = true;
    if (stratBoardCtrl) {
      stratBoardCtrl.unmount();
      stratBoardCtrl = null;
    }
    container.removeEventListener('click', onClick);
    container.removeEventListener('input', onInput);
    unsub();
  };
}
