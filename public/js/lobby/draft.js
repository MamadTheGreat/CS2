/* CS2 Coach 5v5 Showcase Map Draft Room (BO3 / BO5) & Read-Only Advisor (v2.0)
 * Enforces strict tile lock for guests and public_user accounts (zero POST /api/lobby calls).
 * Authorized members and admins can progress live BO3/BO5 veto drafts via POST /api/lobby.
 */
import {
  ensureLobbyData,
  getLobbyMapThumbUrl,
  indexById,
  isLobbyReadOnly,
  normalizeLobbyData,
  pickLobbyText,
  renderLobbyBannerHtml,
  renderLobbyEmptyHtml,
  renderLobbyErrorHtml,
  resolveMatchWinnerId,
} from './banner.js';
import { post } from '../core/api.js';
import { getInMemoryAdminPin } from '../core/auth.js';
import { setLobbyData, subscribe } from '../core/state.js';
import { esc, fmtDigits, renderSkeleton, toast } from '../core/ui.js';

export function isMapEnabledForDraftMode(mapObj, mode = 'bo5') {
  if (!mapObj) return false;
  const fallback = mapObj.active !== false;
  if (mode === 'bo3') {
    return mapObj.bo3Active !== undefined && mapObj.bo3Active !== null && mapObj.bo3Active !== ''
      ? mapObj.bo3Active !== false && String(mapObj.bo3Active).toLowerCase() !== 'false'
      : fallback;
  }
  return mapObj.bo5Active !== undefined && mapObj.bo5Active !== null && mapObj.bo5Active !== ''
    ? mapObj.bo5Active !== false && String(mapObj.bo5Active).toLowerCase() !== 'false'
    : fallback;
}

export function buildDraftAdvisorRows(data, mode = '') {
  const safe = normalizeLobbyData(data);
  const effMode = mode === 'bo3' || mode === 'bo5' ? mode : (safe.lobbyState?.mode === 'bo3' ? 'bo3' : 'bo5');
  const statsByMap = new Map();
  for (const m of safe.maps) {
    if (!isMapEnabledForDraftMode(m, effMode)) continue;
    statsByMap.set(String(m.id), {
      id: String(m.id),
      name: String(m.name || m.id),
      games: 0,
      winsA: 0,
      winsB: 0,
      lastDate: '',
    });
  }

  for (const match of safe.matches) {
    const mid = String(match.mapId || '');
    if (!statsByMap.has(mid)) continue;
    const row = statsByMap.get(mid);
    row.games += 1;
    const wId = resolveMatchWinnerId(match);
    if (wId && wId === String(match.team1Id || '')) row.winsA += 1;
    else if (wId && wId === String(match.team2Id || '')) row.winsB += 1;
    if (String(match.date || '') > row.lastDate) row.lastDate = String(match.date || '');
  }

  return Array.from(statsByMap.values()).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
}

export function getMapTileStatus(mapId, lobbyState) {
  const id = String(mapId || '');
  const s = lobbyState && typeof lobbyState === 'object' ? lobbyState : {};
  if (s.decider && String(s.decider) === id) return 'decider';
  if (Array.isArray(s.result) && s.resultSides && s.result[s.resultSides.indexOf('decider')] === id) return 'decider';
  if (Array.isArray(s.bans) && s.bans.map(String).includes(id)) return 'banned';
  if (Array.isArray(s.picks?.A) && s.picks.A.map(String).includes(id)) return 'picked-a';
  if (Array.isArray(s.picks?.B) && s.picks.B.map(String).includes(id)) return 'picked-b';
  if (Array.isArray(s.result) && s.result.map(String).includes(id)) return 'picked-a';
  return 'available';
}

function getStepLabel(s) {
  const mode = s?.mode === 'bo3' ? 'BO3' : 'BO5';
  const step = String(s?.step || '');
  const turn = s?.turn === 'B' ? pickLobbyText('Team B', 'تیم B') : pickLobbyText('Team A', 'تیم A');
  if (!step) return pickLobbyText(`${mode} draft ready`, `درفت ${mode} آماده شروع`);
  if (step === 'done') return pickLobbyText(`${mode} draft completed`, `درفت ${mode} تکمیل شد`);
  if (step === 'ban1' || step === 'ban2' || step === 'ban') {
    return pickLobbyText(`${mode} · Ban turn: ${turn}`, `${mode} · نوبت بن: ${turn}`);
  }
  if (step === 'repair') return pickLobbyText(`${mode} · Overlap repair`, `${mode} · اصلاح هم‌پوشانی`);
  return pickLobbyText(`${mode} · Pick turn: ${turn}`, `${mode} · نوبت پیک: ${turn}`);
}

export function renderDraftPageHtml({
  data = null,
  readOnly = isLobbyReadOnly(),
  localBo5Picks = [],
  busy = false,
  error = '',
} = {}) {
  const safe = normalizeLobbyData(data);
  const bannerHtml = renderLobbyBannerHtml({ activeSubKey: 'draft', readOnly });

  if (error) {
    return `<div class="container lobby-page">${bannerHtml}${renderLobbyErrorHtml(error)}</div>`;
  }

  const s = safe.lobbyState || {};
  const mode = s.mode === 'bo3' ? 'bo3' : 'bo5';
  const activeMaps = safe.maps.filter((m) => isMapEnabledForDraftMode(m, mode));
  if (!activeMaps.length) {
    return `
      <div class="container lobby-page">
        ${bannerHtml}
        ${renderLobbyEmptyHtml(
          pickLobbyText(`No active maps configured for ${mode.toUpperCase()}`, `مپ فعالی برای درفت ${mode.toUpperCase()} تعریف نشده است`),
          pickLobbyText(`Enable maps for ${mode.toUpperCase()} in the Admin Panel Maps tab.`, `از پنل ادمین (تب مپ‌ها)، مپ‌های دلخواه را برای ${mode.toUpperCase()} تیک بزنید.`)
        )}
      </div>`;
  }

  const mapMap = indexById(safe.maps);
  const step = String(s.step || 'pick');
  const turn = s.turn === 'B' ? 'B' : 'A';
  const advisorRows = buildDraftAdvisorRows(safe, mode);
  const gamesByMap = new Map(advisorRows.map((r) => [r.id, r.games]));

  const statusText = readOnly
    ? pickLobbyText(
        `Read-Only Showcase · ${getStepLabel(s)} (Tile actions are locked for guests & personal accounts.)`,
        `ویترین فقط‌خواندنی · ${getStepLabel(s)} (کلیک روی مپ‌ها برای مهمان و حساب‌های شخصی قفل است.)`
      )
    : getStepLabel(s);

  const controlsHtml = readOnly
    ? `<span class="lobby-badge lobby-badge--readonly">${esc(pickLobbyText('🔒 Locked', '🔒 قفل'))}</span>`
    : `
      <div class="settings-row">
        <div class="segmented" role="group" aria-label="${esc(pickLobbyText('Draft format', 'فرمت درفت'))}">
          <button type="button" class="filter-btn${mode === 'bo3' ? ' is-active' : ''}" data-draft-reset="bo3" ${busy ? 'disabled' : ''}>BO3</button>
          <button type="button" class="filter-btn${mode === 'bo5' ? ' is-active' : ''}" data-draft-reset="bo5" ${busy ? 'disabled' : ''}>BO5</button>
        </div>
        <button type="button" class="btn btn--outline btn--sm" data-draft-reset="${esc(mode)}" ${busy ? 'disabled' : ''}>
          ${esc(pickLobbyText('Reset Draft', 'شروع مجدد'))}
        </button>
      </div>`;

  const bo5SubmitHtml =
    !readOnly && mode === 'bo5' && step === 'pick'
      ? `
        <div class="draft-status-bar">
          <span class="text-sm">${esc(pickLobbyText(`Select 5 maps for Team ${turn}: ${localBo5Picks.length}/5`, `انتخاب ۵ مپ برای تیم ${turn}: ${fmtDigits(localBo5Picks.length)}/۵`))}</span>
          <button type="button" class="btn btn--primary btn--sm" data-draft-submit-bo5 ${busy || localBo5Picks.length !== 5 ? 'disabled' : ''}>
            ${esc(pickLobbyText(`Submit ${turn} Picks`, `ثبت انتخاب تیم ${turn}`))}
          </button>
        </div>`
      : '';

  const tilesHtml = activeMaps
    .map((m) => {
      const id = String(m.id);
      const status = getMapTileStatus(id, s);
      const isSelected = localBo5Picks.includes(id);
      const games = gamesByMap.get(id) || 0;
      const disabled =
        readOnly ||
        busy ||
        step === 'done' ||
        status === 'banned' ||
        status === 'picked-a' ||
        status === 'picked-b' ||
        status === 'decider';

      let badgeHtml = '';
      if (status === 'banned') {
        badgeHtml = `<span class="draft-tile__state draft-tile__state--ban">${esc(pickLobbyText('Banned', 'بن'))}</span>`;
      } else if (status === 'picked-a') {
        badgeHtml = `<span class="draft-tile__state draft-tile__state--pick">${esc(pickLobbyText('Pick A', 'پیک A'))}</span>`;
      } else if (status === 'picked-b') {
        badgeHtml = `<span class="draft-tile__state draft-tile__state--pick">${esc(pickLobbyText('Pick B', 'پیک B'))}</span>`;
      } else if (status === 'decider') {
        badgeHtml = `<span class="draft-tile__state draft-tile__state--decider">${esc(pickLobbyText('Decider', 'سرنوشت‌ساز'))}</span>`;
      } else if (isSelected) {
        badgeHtml = `<span class="draft-tile__state draft-tile__state--pick">${esc(pickLobbyText('Selected', 'انتخاب‌شده'))}</span>`;
      } else if (readOnly) {
        badgeHtml = `<span class="draft-tile__state">${esc(pickLobbyText('Locked', 'قفل'))}</span>`;
      }

      const modCls = isSelected
        ? ' draft-tile--selected'
        : status !== 'available'
          ? ` draft-tile--${status}`
          : '';

      return `
        <button
          type="button"
          class="draft-tile${modCls}"
          data-draft-map="${esc(id)}"
          aria-disabled="${disabled ? 'true' : 'false'}"
          ${disabled ? 'disabled' : ''}
        >
          <div class="draft-tile__media">
            <img class="draft-tile__img" src="${esc(getLobbyMapThumbUrl(m))}" alt="${esc(m.name || id)}" loading="lazy">
            ${badgeHtml}
          </div>
          <div class="draft-tile__body">
            <span class="draft-tile__name dir-ltr">${esc(m.name || id)}</span>
            <span class="draft-tile__meta">${esc(pickLobbyText(`${games} club games`, `${fmtDigits(games)} بازی در کلاب`))}</span>
          </div>
        </button>`;
    })
    .join('');

  const resultHtml =
    Array.isArray(s.result) && s.result.length
      ? `
        <section class="stack stack--sm">
          <h2 class="lobby-section-title">${esc(pickLobbyText('Final Draft Order', 'ترتیب نهایی مپ‌ها'))}</h2>
          <div class="draft-result-grid">
            ${s.result
              .map((mid, idx) => {
                const mp = mapMap.get(String(mid));
                const side = Array.isArray(s.resultSides) ? s.resultSides[idx] : '';
                const sideLabel =
                  side === 'decider'
                    ? pickLobbyText('Decider', 'سرنوشت‌ساز')
                    : side === 'shared'
                      ? pickLobbyText('Shared', 'مشترک')
                      : side === 'A'
                        ? pickLobbyText('Team A Pick', 'پیک تیم A')
                        : side === 'B'
                          ? pickLobbyText('Team B Pick', 'پیک تیم B')
                          : '';
                return `
                  <div class="draft-result-card">
                    <span class="text-xs text-muted">${esc(pickLobbyText(`Map ${idx + 1}`, `مپ ${fmtDigits(idx + 1)}`))}</span>
                    <strong class="dir-ltr">${esc(mp?.name || mid)}</strong>
                    ${sideLabel ? `<span class="text-xs text-accent">${esc(sideLabel)}</span>` : ''}
                  </div>`;
              })
              .join('')}
          </div>
        </section>`
      : '';

  const advisorHtml = `
    <aside class="draft-advisor" aria-label="${esc(pickLobbyText('Read-only map advisor', 'مشاور فقط‌خواندنی مپ'))}">
      <h2 class="draft-advisor__title">${esc(pickLobbyText('Read-Only Map Advisor', 'مشاور فقط‌خواندنی مپ'))}</h2>
      <p class="text-xs text-muted" style="margin:0;">${esc(pickLobbyText('Historical frequency from recorded 5v5 showcase matches.', 'فراوانی تاریخی مپ‌ها بر اساس مسابقات ثبت‌شدهٔ ویترین ۵v۵.'))}</p>
      <div class="stack stack--xs">
        ${advisorRows
          .map(
            (r) => `
              <div class="draft-advisor__row">
                <span class="dir-ltr" style="font-weight:600;">${esc(r.name)}</span>
                <span class="text-xs text-muted num">${esc(pickLobbyText(`${r.games} games`, `${fmtDigits(r.games)} بازی`))}</span>
              </div>`
          )
          .join('')}
      </div>
    </aside>`;

  return `
    <div class="container lobby-page">
      ${bannerHtml}
      <div class="draft-toolbar">
        <span class="text-sm" style="font-weight:600;">${esc(pickLobbyText('Interactive Map Veto Board', 'تخته درفت و پیک/بن مپ'))}</span>
        ${controlsHtml}
      </div>
      <div class="draft-status-bar${readOnly ? ' draft-status-bar--locked' : ''}" role="status">
        <span class="text-sm">${esc(statusText)}</span>
      </div>
      ${bo5SubmitHtml}
      ${resultHtml}
      <div class="draft-layout">
        <div class="draft-map-grid">${tilesHtml}</div>
        ${advisorHtml}
      </div>
    </div>`;
}

export async function mount(container) {
  if (!container) return () => {};
  let data = null;
  let error = '';
  let busy = false;
  let destroyed = false;
  let localBo5Picks = [];

  const paint = () => {
    if (destroyed) return;
    container.innerHTML = renderDraftPageHtml({
      data,
      readOnly: isLobbyReadOnly(),
      localBo5Picks,
      busy,
      error,
    });
  };

  const sendDraftAction = async (actionObj) => {
    if (isLobbyReadOnly()) {
      toast(pickLobbyText('Read-only showcase: draft actions require club membership.', 'ویترین فقط‌خواندنی: تغییر درفت نیازمند عضویت در کلاب است.'), 'info');
      return;
    }
    busy = true;
    paint();
    try {
      const pin = getInMemoryAdminPin();
      const body = pin ? { state: actionObj, pin } : { state: actionObj };
      const res = await post('/api/lobby', body);
      data = res;
      setLobbyData(res, { loading: false, loaded: true });
      localBo5Picks = [];
    } catch (err) {
      toast(err?.message || pickLobbyText('Draft action was rejected.', 'اقدام درفت رد شد.'), 'danger');
    } finally {
      busy = false;
      paint();
    }
  };

  const load = async (force = false) => {
    error = '';
    container.innerHTML = `<div class="container lobby-page">${renderLobbyBannerHtml({ activeSubKey: 'draft' })}${renderSkeleton('cards', 4)}</div>`;
    try {
      data = await ensureLobbyData({ force });
    } catch (err) {
      error = err?.message || 'Failed to load draft room.';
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

    if (isLobbyReadOnly()) return;

    const resetBtn = target.closest('[data-draft-reset]');
    if (resetBtn) {
      const nextMode = resetBtn.getAttribute('data-draft-reset') === 'bo3' ? 'bo3' : 'bo5';
      void sendDraftAction({ action: 'reset', mode: nextMode });
      return;
    }

    if (target.closest('[data-draft-submit-bo5]')) {
      const side = data?.lobbyState?.turn === 'B' ? 'B' : 'A';
      if (localBo5Picks.length === 5) {
        void sendDraftAction({ action: 'submit', side, picks: localBo5Picks.slice(0, 5) });
      }
      return;
    }

    const tileBtn = target.closest('[data-draft-map]');
    if (!tileBtn || tileBtn.disabled) return;
    const mapId = String(tileBtn.getAttribute('data-draft-map') || '');
    const s = data?.lobbyState || {};
    const mode = s.mode === 'bo3' ? 'bo3' : 'bo5';
    const step = String(s.step || 'pick');
    const side = s.turn === 'B' ? 'B' : 'A';

    if (mode === 'bo3') {
      const action = step === 'pick' ? 'pick' : 'ban';
      void sendDraftAction({ action, side, mapId });
    } else if (step === 'pick') {
      if (localBo5Picks.includes(mapId)) {
        localBo5Picks = localBo5Picks.filter((x) => x !== mapId);
      } else if (localBo5Picks.length < 5) {
        localBo5Picks = [...localBo5Picks, mapId];
      }
      paint();
    } else if (step === 'ban') {
      void sendDraftAction({ action: 'ban', side, mapId });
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
