/* CS2 Coach Next-Match Goal Card & Editor Modal Component (v2.0)
 * Manages reading, rendering, creating, editing, and deleting a player's active goal.
 * Strictly isolates public_user from friendly 5v5 lobby source options.
 */
import { rpc } from '../core/api.js';
import { isPublicUserSession, isVerifiedFirebaseSession } from '../core/auth.js';
import { getDriveAccessToken, loadDriveGoals, saveDriveGoals } from '../core/drive.js';
import {
  appendGoalHistory,
  setActiveGoal,
  setActiveGoals,
  setGoalHistory,
  setGoalsLoading,
  subscribe,
  getState,
} from '../core/state.js';
import {
  esc,
  fmtDigits,
  getLocale,
  lockBodyScroll,
  showConfirmModal,
  t,
  toast,
  unlockBodyScroll,
} from '../core/ui.js';

export const GOAL_METRICS = [
  { key: 'adr', unit: '', direction: 'higher', step: 1, delta: 8 },
  { key: 'kd', unit: '', direction: 'higher', step: 0.05, delta: 0.12 },
  { key: 'hs_pct', unit: '%', direction: 'higher', step: 1, delta: 4 },
  { key: 'opening_win_pct', unit: '%', direction: 'higher', step: 1, delta: 6 },
  { key: 'untraded_death_pct', unit: '%', direction: 'lower', step: 1, delta: -6 },
  { key: 'early_death_pct', unit: '%', direction: 'lower', step: 1, delta: -5 },
  { key: 'utility_damage_per_round', unit: '', direction: 'higher', step: 0.5, delta: 1.5 },
  { key: 'friendly_blind_pct', unit: '%', direction: 'lower', step: 1, delta: -5 },
  { key: 'unused_utility_per_death', unit: '', direction: 'lower', step: 0.1, delta: -0.3 },
  { key: 'clutch_win_pct', unit: '%', direction: 'higher', step: 1, delta: 6 },
  { key: 'ef_per_game', unit: '', direction: 'higher', step: 0.5, delta: 2 },
  { key: 'custom', unit: '', direction: 'higher', step: 1, delta: 0 },
];

export function getGoalMetricMeta(key) {
  const k = String(key || 'custom').trim().toLowerCase();
  const base = GOAL_METRICS.find((m) => m.key === k) || GOAL_METRICS[GOAL_METRICS.length - 1];
  return {
    ...base,
    label: t(`goal.metric_${base.key}`, {}, base.key),
  };
}

export function toAsciiGoalDigits(raw) {
  return String(raw ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/٫/g, '.');
}

export function formatGoalMetricValue(val, unit = '') {
  if (val === null || val === undefined || val === '' || !Number.isFinite(Number(val))) return '—';
  const n = Math.round(Number(val) * 100) / 100;
  const txt = Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
  const out = unit ? `${txt}${unit}` : txt;
  return fmtDigits(out);
}

export function formatGoalDateLabel(isoOrDate) {
  const s = String(isoOrDate || '').trim();
  if (!s) return t('goal.todayLabel', {}, 'Today');
  try {
    const dt = new Date(s.length === 10 ? `${s}T12:00:00Z` : s);
    if (!Number.isNaN(dt.getTime())) {
      const intlLoc = getLocale() === 'en' ? 'en-US' : 'fa-IR';
      return new Intl.DateTimeFormat(intlLoc, { dateStyle: 'medium' }).format(dt);
    }
  } catch {}
  return fmtDigits(s.slice(0, 10));
}

function getSourceLabel(source, publicOnly = false) {
  if (publicOnly || source === 'personal') return t('goal.sourcePersonal', {}, 'Personal Steam');
  if (source === 'group') return t('goal.sourceGroup', {}, '5v5 Lobby');
  return t('goal.sourceBoth', {}, 'Both sources');
}

function getEvalBadge(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'achieved') {
    return { cls: 'status-label--ok', label: t('goal.evalAchieved', {}, 'Achieved') };
  }
  if (s === 'close') {
    return { cls: 'status-label--warn', label: t('goal.evalClose', {}, 'Close') };
  }
  if (s === 'retry' || s === 'missed') {
    return { cls: 'status-label--danger', label: t('goal.evalRetry', {}, 'Needs retry') };
  }
  return null;
}

const GOAL_COLLAPSE_KEY = 'cs2_dash_goal_collapsed';

export function isGoalCardCollapsed() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(GOAL_COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setGoalCardCollapsed(collapsed) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GOAL_COLLAPSE_KEY, collapsed ? '1' : '0');
    }
  } catch {}
}

export function computeGoalSpectrum(item) {
  const meta = getGoalMetricMeta(item?.metricKey);
  const isCustom = meta.key === 'custom';
  const rawCurrent =
    item?.evaluation?.actualValue !== null && item?.evaluation?.actualValue !== undefined && item?.evaluation?.actualValue !== ''
      ? Number(item.evaluation.actualValue)
      : item?.baselineValue !== null && item?.baselineValue !== undefined && item?.baselineValue !== ''
        ? Number(item.baselineValue)
        : NaN;
  const rawTarget =
    item?.targetValue !== null && item?.targetValue !== undefined && item?.targetValue !== ''
      ? Number(item.targetValue)
      : NaN;
  const hasCurrent = !isCustom && Number.isFinite(rawCurrent);
  const hasTarget = !isCustom && Number.isFinite(rawTarget);

  if (isCustom || (!hasCurrent && !hasTarget)) {
    return {
      isCustom: true,
      meta,
      hasCurrent: false,
      hasTarget: false,
      currentValue: null,
      targetValue: null,
      currentPct: null,
      targetPct: null,
    };
  }

  const lowerBetter = meta.direction === 'lower';
  const isPct = meta.unit === '%';
  const vals = [hasCurrent ? rawCurrent : rawTarget, hasTarget ? rawTarget : rawCurrent];
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const rawSpan = Math.max(0, hi - lo);
  const minSpan = isPct
    ? 18
    : meta.key === 'kd'
      ? 0.45
      : meta.key === 'unused_utility_per_death'
        ? 0.8
        : meta.key === 'utility_damage_per_round'
          ? 3
          : meta.key === 'ef_per_game'
            ? 4
            : 22;
  const pad = Math.max(rawSpan * 0.4, minSpan * 0.45);
  lo = Math.max(0, lo - pad);
  hi = isPct ? Math.min(100, hi + pad) : hi + pad;
  if (hi - lo < 1e-4) {
    hi = isPct ? Math.min(100, lo + minSpan) : lo + minSpan;
    if (isPct && hi - lo < 1e-4) lo = Math.max(0, hi - minSpan);
  }

  const toPct = (v) => {
    const ratio = lowerBetter ? (hi - v) / (hi - lo) : (v - lo) / (hi - lo);
    return Math.max(5, Math.min(95, Math.round(ratio * 1000) / 10));
  };

  return {
    isCustom: false,
    meta,
    lowerBetter,
    hasCurrent,
    hasTarget,
    currentValue: hasCurrent ? rawCurrent : null,
    targetValue: hasTarget ? rawTarget : null,
    currentPct: hasCurrent ? toPct(rawCurrent) : null,
    targetPct: hasTarget ? toPct(rawTarget) : null,
  };
}

function renderTargetReticleSvg() {
  return `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.2"/>
    <circle cx="12" cy="12" r="3" fill="currentColor"/>
    <path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
  </svg>`;
}

function renderGoalSpectrumHtml(item, { compact = false } = {}) {
  const spec = computeGoalSpectrum(item);
  const isFa = getLocale() === 'fa';
  const currentLbl = spec.hasCurrent ? formatGoalMetricValue(spec.currentValue, spec.meta.unit) : '';
  const targetLbl = spec.hasTarget ? formatGoalMetricValue(spec.targetValue, spec.meta.unit) : '';
  const curWord = isFa ? 'فعلی' : 'Current';
  const tgtWord = isFa ? 'هدف' : 'Target';

  const ariaParts = [spec.meta.label];
  if (spec.hasCurrent) ariaParts.push(`${curWord}: ${currentLbl}`);
  if (spec.hasTarget) ariaParts.push(`${tgtWord}: ${targetLbl}`);
  const titleAttr = ariaParts.join(' · ');

  if (spec.isCustom) {
    if (compact) {
      return `
        <div class="goal-spectrum goal-spectrum--compact goal-spectrum--custom" title="${esc(item?.text || spec.meta.label)}" aria-label="${esc(item?.text || spec.meta.label)}">
          <div class="goal-spectrum__track goal-spectrum__track--custom" dir="ltr"></div>
        </div>`;
    }
    return `
      <div class="goal-spectrum goal-spectrum--custom" aria-label="${esc(spec.meta.label)}">
        <div class="goal-spectrum__head">
          <span class="goal-spectrum__metric">${esc(spec.meta.label)}</span>
          <span class="text-2xs text-muted">${esc(isFa ? 'هدف کیفی' : 'Qualitative')}</span>
        </div>
        <div class="goal-spectrum__track goal-spectrum__track--custom" dir="ltr"></div>
      </div>`;
  }

  const currentMarkerHtml = spec.hasCurrent
    ? `<span class="goal-spectrum__marker goal-spectrum__marker--current" style="left:${spec.currentPct}%" title="${esc(`${curWord}: ${currentLbl}`)}" aria-label="${esc(`${curWord}: ${currentLbl}`)}"></span>`
    : '';
  const targetMarkerHtml = spec.hasTarget
    ? `<span class="goal-spectrum__marker goal-spectrum__marker--target" style="left:${spec.targetPct}%" title="${esc(`${tgtWord}: ${targetLbl}`)}" aria-label="${esc(`${tgtWord}: ${targetLbl}`)}">${renderTargetReticleSvg()}</span>`
    : '';

  if (compact) {
    return `
      <div class="goal-spectrum goal-spectrum--compact" title="${esc(titleAttr)}" aria-label="${esc(titleAttr)}">
        <div class="goal-spectrum__track" dir="ltr">
          ${currentMarkerHtml}
          ${targetMarkerHtml}
        </div>
      </div>`;
  }

  return `
    <div class="goal-spectrum" aria-label="${esc(titleAttr)}">
      <div class="goal-spectrum__head">
        <span class="goal-spectrum__metric">${esc(spec.meta.label)}</span>
        <span class="goal-spectrum__legend">
          ${spec.hasCurrent ? `<span class="goal-spectrum__legend-item"><span class="goal-spectrum__dot" aria-hidden="true"></span>${esc(curWord)}: <strong class="num dir-ltr">${esc(currentLbl)}</strong></span>` : ''}
          ${spec.hasTarget ? `<span class="goal-spectrum__legend-item goal-spectrum__legend-item--target"><span class="goal-spectrum__reticle-dot" aria-hidden="true"></span>${esc(tgtWord)}: <strong class="num dir-ltr">${esc(targetLbl)}</strong></span>` : ''}
        </span>
      </div>
      <div class="goal-spectrum__track" dir="ltr" title="${esc(titleAttr)}">
        ${currentMarkerHtml}
        ${targetMarkerHtml}
      </div>
      <div class="goal-spectrum__axis" dir="ltr" aria-hidden="true">
        <span>${esc(isFa ? 'ضعیف' : 'Worst')}</span>
        <span>${esc(isFa ? 'متوسط' : 'Mid')}</span>
        <span>${esc(isFa ? 'عالی' : 'Best')}</span>
      </div>
    </div>`;
}

function renderCollapseToggleBtn(collapsed, controlsId) {
  const isFa = getLocale() === 'fa';
  const label = collapsed
    ? (isFa ? 'باز کردن هدف‌ها' : 'Expand goals')
    : (isFa ? 'جمع کردن هدف‌ها' : 'Collapse goals');
  return `
    <button
      type="button"
      class="btn btn--ghost btn--sm card-collapse-btn${collapsed ? ' is-collapsed' : ''}"
      data-goal-action="toggle-collapse"
      aria-expanded="${collapsed ? 'false' : 'true'}"
      aria-controls="${esc(controlsId)}"
      aria-label="${esc(label)}"
      title="${esc(label)}"
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="6 9 12 15 18 9"></polyline>
      </svg>
    </button>`;
}

function renderHistoryTabHtml(history = [], isFa = getLocale() === 'fa') {
  const count = Array.isArray(history) ? history.length : 0;
  const label = isFa ? 'تاریخچه اهداف' : 'Goals History';
  return `
    <button type="button" class="goal-card__history-tab" data-goal-action="history" aria-label="${esc(label)}">
      <span class="goal-card__history-tab-label">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"></path>
          <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"></path>
          <path d="M4 22h16"></path>
          <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"></path>
          <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"></path>
          <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"></path>
        </svg>
        <span>${esc(label)}</span>
      </span>
      <span class="cluster">
        ${count > 0 ? `<span class="status-label status-label--ok num">${esc(fmtDigits(count))}</span>` : ''}
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="${isFa ? '15 18 9 12 15 6' : '9 18 15 12 9 6'}"></polyline>
        </svg>
      </span>
    </button>`;
}

export function renderGoalCardHtml(
  goal,
  {
    goals = null,
    history = null,
    publicOnly = false,
    loading = false,
    showAskAi = true,
    collapsed = false,
  } = {}
) {
  const isFa = getLocale() === 'fa';
  const cardTitle = t('goal.cardTitle', {}, 'Active Next-Match Goal');
  const cardAria = t('goal.cardAria', {}, cardTitle);
  const bodyId = 'goal-card-body';
  const histList = Array.isArray(history)
    ? history
    : (Array.isArray(getState().goals?.history) ? getState().goals.history : []);
  const historyTabHtml = renderHistoryTabHtml(histList, isFa);

  if (loading) {
    return `
      <div class="goal-card-wrap">
        <section class="card goal-card" aria-label="${esc(cardAria)}" aria-busy="true">
          <div class="skeleton" style="height:20px;width:45%;margin-block-end:12px"></div>
          <div class="skeleton" style="height:16px;width:85%;margin-block-end:8px"></div>
          <div class="skeleton" style="height:14px;width:55%"></div>
        </section>
        ${historyTabHtml}
      </div>`;
  }

  const list = Array.isArray(goals)
    ? goals.filter((g) => g && g.text)
    : (goal && goal.text ? [goal] : []);

  if (!list.length) {
    return `
      <div class="goal-card-wrap">
        <section class="card goal-card goal-card--empty" aria-label="${esc(cardAria)}">
          <div class="card__header">
            <div>
              <h3 class="card__title">${esc(cardTitle)}</h3>
              <p class="card__desc">${esc(t('goal.emptyDesc', {}, 'No next-match goal set yet. Add a clear target or let AI suggest 5 prioritized goals.'))}</p>
            </div>
          </div>
          <div class="cluster">
            <button type="button" class="btn btn--primary btn--sm" data-goal-action="new">${esc(t('goal.addBtn', {}, '+ Set Goal'))}</button>
            ${showAskAi ? `<button type="button" class="btn btn--accent-outline btn--sm" data-goal-action="ask-ai">${esc(t('goal.askAiBtn', {}, 'Set Goal with AI'))}</button>` : ''}
          </div>
        </section>
        ${historyTabHtml}
      </div>`;
  }

  if (collapsed) {
    const compactBarsHtml = list.map((item) => renderGoalSpectrumHtml(item, { compact: true })).join('');
    return `
      <div class="goal-card-wrap">
        <section class="card goal-card goal-card--collapsed" aria-label="${esc(cardAria)}">
          <div class="goal-card__head-row">
            <div class="cluster">
              <h3 class="card__title">${esc(cardTitle)}</h3>
              <span class="status-label status-label--ct">${esc(fmtDigits(list.length))}</span>
            </div>
            ${renderCollapseToggleBtn(true, bodyId)}
          </div>
          <div class="goal-spectrum-stack" id="${esc(bodyId)}">
            ${compactBarsHtml}
          </div>
        </section>
        ${historyTabHtml}
      </div>`;
  }

  const achieveTitle = isFa ? 'ثبت به‌عنوان هدف رسیده (انتقال به تاریخچه)' : 'Mark as achieved (move to history)';
  const itemsHtml = list
    .map((item, idx) => {
      const evalInfo = getEvalBadge(item.evaluation?.status || item.status);
      const evalNote = String(item.evaluation?.summary || item.evaluationNote || '').trim();
      return `
        <li class="goal-list__item" data-goal-item-id="${esc(item.id || '')}">
          <div class="goal-list__top">
            <div class="goal-list__main">
              ${list.length > 1 ? `<span class="goal-list__idx num">${esc(fmtDigits(idx + 1))}</span>` : ''}
              <div class="goal-list__content">
                <p class="goal-list__text">${esc(item.text)}</p>
                ${evalInfo ? `<div class="goal-card__meta"><span class="status-label ${evalInfo.cls}">${esc(evalInfo.label)}</span></div>` : ''}
              </div>
            </div>
            <div class="goal-list__actions">
              <button type="button" class="btn btn--ghost btn--sm text-success" data-goal-action="achieve" data-goal-id="${esc(item.id || '')}" title="${esc(achieveTitle)}" aria-label="${esc(achieveTitle)}">✓</button>
              <button type="button" class="btn btn--outline btn--sm" data-goal-action="edit" data-goal-id="${esc(item.id || '')}">${esc(t('goal.editBtn', {}, 'Edit'))}</button>
              <button type="button" class="btn btn--ghost btn--sm text-danger" data-goal-action="delete" data-goal-id="${esc(item.id || '')}" aria-label="${esc(t('goal.deleteBtn', {}, 'Delete'))}">✕</button>
            </div>
          </div>
          ${renderGoalSpectrumHtml(item, { compact: false })}
          ${evalNote ? `<p class="text-xs text-muted goal-card__eval-note">${esc(evalNote)}</p>` : ''}
        </li>`;
    })
    .join('');

  return `
    <div class="goal-card-wrap">
      <section class="card goal-card goal-card--multi" aria-label="${esc(cardAria)}">
        <div class="goal-card__head-row">
          <div>
            <div class="cluster">
              <h3 class="card__title">${esc(cardTitle)}</h3>
              <span class="status-label status-label--ct">${esc(fmtDigits(list.length))}</span>
            </div>
            <div class="meta-row">
              <span>${esc(getSourceLabel(list[0].source, publicOnly))}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>${esc(formatGoalDateLabel(list[0].updatedAt || list[0].createdAt))}</span>
            </div>
          </div>
          <div class="cluster">
            <button type="button" class="btn btn--outline btn--sm" data-goal-action="new">${esc(t('goal.addBtn', {}, '+ Set Goal'))}</button>
            ${showAskAi ? `<button type="button" class="btn btn--accent-outline btn--sm" data-goal-action="ask-ai">${esc(t('goal.askAiBtn', {}, 'Set Goal with AI'))}</button>` : ''}
            ${renderCollapseToggleBtn(false, bodyId)}
          </div>
        </div>
        <ul class="goal-list" id="${esc(bodyId)}">${itemsHtml}</ul>
      </section>
      ${historyTabHtml}
    </div>`;
}

export function openGoalModal({
  goal = null,
  playerName = '',
  sourceDefault = 'personal',
  publicOnly = isPublicUserSession(),
  baselineResolver = null,
  onSaved = null,
  onDeleted = null,
} = {}) {
  if (typeof document === 'undefined') return Promise.resolve(null);
  const root = document.getElementById('modal-root');
  if (!root) return Promise.resolve(null);

  const isEdit = Boolean(goal && goal.text);
  const initialSource = publicOnly
    ? 'personal'
    : ['personal', 'group', 'both'].includes(goal?.source)
      ? goal.source
      : sourceDefault === 'group'
        ? 'group'
        : 'personal';
  const initialMetric = GOAL_METRICS.some((m) => m.key === String(goal?.metricKey || '').toLowerCase())
    ? String(goal.metricKey).toLowerCase()
    : 'adr';

  const prevFocused = document.activeElement;
  const title = isEdit
    ? t('goal.modalTitleEdit', {}, 'Edit Next-Match Goal')
    : t('goal.modalTitleNew', {}, 'Set Next-Match Goal');
  const desc = playerName
    ? t('goal.modalDescWithName', { name: playerName }, `Set a focused target for ${playerName}.`)
    : t('goal.modalDesc', {}, 'Your goal is saved and automatically evaluated after your next match.');

  const sourceSelectHtml = publicOnly
    ? `<input type="hidden" name="goal-source" value="personal">`
    : `
      <div class="field">
        <label class="field__label" for="goal-modal-source">${esc(t('goal.modalLabelSource', {}, 'Stat source'))}</label>
        <select class="select" id="goal-modal-source" name="goal-source">
          <option value="personal"${initialSource === 'personal' ? ' selected' : ''}>${esc(t('goal.modalSrcPersonal', {}, 'Personal Steam (CS2 Data)'))}</option>
          <option value="group"${initialSource === 'group' ? ' selected' : ''}>${esc(t('goal.modalSrcGroup', {}, '5v5 Lobby'))}</option>
        </select>
      </div>`;

  const metricOptionsHtml = GOAL_METRICS.map((m) => {
    const label = t(`goal.metric_${m.key}`, {}, m.key);
    return `<option value="${esc(m.key)}"${m.key === initialMetric ? ' selected' : ''}>${esc(label)}</option>`;
  }).join('');

  const initialBase =
    goal?.baselineValue !== null && goal?.baselineValue !== undefined && goal?.baselineValue !== ''
      ? String(goal.baselineValue)
      : '';
  const initialTarget =
    goal?.targetValue !== null && goal?.targetValue !== undefined && goal?.targetValue !== ''
      ? String(goal.targetValue)
      : '';

  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop is-open';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="goal-modal-heading">
        <div class="modal__head">
          <h2 class="modal__title" id="goal-modal-heading">${esc(title)}</h2>
          <button type="button" class="modal__close" data-goal-cancel aria-label="${esc(t('goal.modalClose', {}, 'Close'))}">✕</button>
        </div>
        <form class="modal__body" id="goal-modal-form" novalidate>
          <p class="text-sm text-secondary">${esc(desc)}</p>
          <div class="field">
            <label class="field__label" for="goal-modal-text">${esc(t('goal.modalLabelText', {}, 'Goal'))}</label>
            <textarea class="textarea" id="goal-modal-text" name="goal-text" maxlength="260" placeholder="${esc(t('goal.modalPlaceholderText', {}, 'e.g. Reach 85+ ADR on Mirage'))}" required>${esc(goal?.text || '')}</textarea>
          </div>
          ${sourceSelectHtml}
          <div class="field">
            <label class="field__label" for="goal-modal-metric">${esc(t('goal.modalLabelMetric', {}, 'Tracked metric'))}</label>
            <select class="select" id="goal-modal-metric" name="goal-metric">${metricOptionsHtml}</select>
          </div>
          <div class="goal-modal-grid" id="goal-modal-nums">
            <div class="field">
              <label class="field__label" for="goal-modal-base">${esc(t('goal.modalLabelBase', {}, 'Baseline'))}</label>
              <input class="input dir-ltr num" id="goal-modal-base" name="goal-base" type="text" inputmode="decimal" value="${esc(initialBase)}" placeholder="${esc(t('goal.modalBaseAutoPh', {}, 'Auto / optional'))}">
            </div>
            <div class="field">
              <label class="field__label" for="goal-modal-target">${esc(t('goal.modalLabelTarget', {}, 'Target'))}</label>
              <input class="input dir-ltr num" id="goal-modal-target" name="goal-target" type="text" inputmode="decimal" value="${esc(initialTarget)}" placeholder="${esc(t('goal.modalTargetPh', {}, 'e.g. 85'))}">
            </div>
          </div>
          <p class="field__hint" id="goal-modal-hint"></p>
          <p class="text-xs text-danger" id="goal-modal-error" hidden></p>
        </form>
        <div class="modal__foot">
          ${isEdit ? `<button type="button" class="btn btn--danger btn--sm" data-goal-modal-delete>${esc(t('goal.modalDeleteFullBtn', {}, 'Delete Goal'))}</button>` : ''}
          <button type="button" class="btn btn--outline" data-goal-cancel>${esc(t('goal.modalCancelBtn', {}, 'Cancel'))}</button>
          <button type="submit" form="goal-modal-form" class="btn btn--primary" id="goal-modal-save">${esc(t('goal.modalSaveFullBtn', {}, 'Save Goal'))}</button>
        </div>
      </div>`;

    const form = backdrop.querySelector('#goal-modal-form');
    const textInput = backdrop.querySelector('#goal-modal-text');
    const metricSelect = backdrop.querySelector('#goal-modal-metric');
    const sourceEl = backdrop.querySelector('[name="goal-source"]');
    const baseInput = backdrop.querySelector('#goal-modal-base');
    const targetInput = backdrop.querySelector('#goal-modal-target');
    const numsGrid = backdrop.querySelector('#goal-modal-nums');
    const hintEl = backdrop.querySelector('#goal-modal-hint');
    const errEl = backdrop.querySelector('#goal-modal-error');
    const saveBtn = backdrop.querySelector('#goal-modal-save');

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown);
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        try {
          prevFocused.focus();
        } catch {}
      }
      resolve(result);
    };

    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        finish(null);
      }
    };

    const syncHintAndVisibility = () => {
      const mk = String(metricSelect?.value || 'custom');
      const isCustom = mk === 'custom';
      if (numsGrid) numsGrid.hidden = isCustom;
      if (!hintEl) return;
      if (isCustom) {
        hintEl.textContent = t('goal.modalCustomHint', {}, 'Qualitative goals do not require numeric targets.');
        return;
      }
      if (typeof baselineResolver === 'function') {
        const res = baselineResolver(mk, String(sourceEl?.value || 'personal'));
        if (res && Number.isFinite(Number(res.value))) {
          const meta = getGoalMetricMeta(mk);
          hintEl.textContent = t(
            'goal.modalHintBase',
            { count: fmtDigits(res.count || 0), val: formatGoalMetricValue(res.value, meta.unit) },
            `Baseline from ${res.count || 0} matches: ${formatGoalMetricValue(res.value, meta.unit)}`
          );
          return;
        }
      }
      hintEl.textContent = t('goal.modalBaseNoData', {}, 'No baseline found yet; you can enter values manually.');
    };

    const showErr = (msg) => {
      if (!errEl) return;
      errEl.textContent = msg;
      errEl.hidden = !msg;
    };

    metricSelect?.addEventListener('change', syncHintAndVisibility);
    sourceEl?.addEventListener('change', syncHintAndVisibility);
    syncHintAndVisibility();

    backdrop.querySelectorAll('[data-goal-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => finish(null));
    });
    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) finish(null);
    });

    const delBtn = backdrop.querySelector('[data-goal-modal-delete]');
    if (delBtn) {
      delBtn.addEventListener('click', async () => {
        finish(null);
        const deleted = await confirmAndDeleteGoal({ goalId: goal?.id || '', onDeleted });
        if (deleted) return;
      });
    }

    form?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      showErr('');

      const cleanText = String(textInput?.value || '').trim();
      if (!cleanText) {
        showErr(t('goal.modalErrEmpty', {}, 'Please enter a goal description.'));
        textInput?.focus();
        return;
      }

      const metricKey = String(metricSelect?.value || 'custom');
      const source = publicOnly ? 'personal' : String(sourceEl?.value || 'personal');
      let baselineValue = null;
      let targetValue = null;

      if (metricKey !== 'custom') {
        const rawBase = toAsciiGoalDigits(baseInput?.value || '').trim();
        const rawTarget = toAsciiGoalDigits(targetInput?.value || '').trim();
        if (rawBase !== '') {
          const b = Number(rawBase);
          if (!Number.isFinite(b)) {
            showErr(t('goal.modalErrBothNums', {}, 'Baseline and target must be valid numbers.'));
            return;
          }
          baselineValue = b;
        }
        if (rawTarget !== '') {
          const tgt = Number(rawTarget);
          if (!Number.isFinite(tgt)) {
            showErr(t('goal.modalErrTarget', {}, 'Target must be a valid number.'));
            return;
          }
          targetValue = tgt;
        }
      }

      const payload = {
        ...(isEdit && goal?.id ? { id: goal.id } : {}),
        text: cleanText,
        source,
        metricKey,
        baselineValue,
        targetValue,
      };

      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = t('goal.modalSaving', {}, 'Saving...');
      }

      try {
        const res = await rpc('playerSaveGoal', { goal: payload, append: !isEdit });
        const saved = res?.goal || { ...payload, updatedAt: new Date().toISOString() };
        if (Array.isArray(res?.goals)) {
          setActiveGoals(res.goals);
        } else {
          setActiveGoal(saved);
        }
        if (getDriveAccessToken()) {
          void saveDriveGoals(getState().goals?.items || []).catch(() => {});
        }
        if (isVerifiedFirebaseSession() && typeof window.CS2Firebase?.saveUserGoal === 'function') {
          void window.CS2Firebase.saveUserGoal(saved).catch(() => {});
        }
        toast(t('goal.savedToast', {}, 'Next-match goal saved.'), 'ok');
        if (typeof onSaved === 'function') onSaved(saved);
        finish(saved);
      } catch (err) {
        showErr(err?.message || t('goal.modalErrSave', {}, 'Failed to save goal.'));
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = t('goal.modalSaveFullBtn', {}, 'Save Goal');
        }
      }
    });

    document.addEventListener('keydown', onKeyDown);
    root.appendChild(backdrop);
    textInput?.focus();
  });
}

export async function confirmAndDeleteGoal({ goalId = '', onDeleted = null } = {}) {
  const ok = await showConfirmModal({
    title: t('goal.deleteConfirmTitle', {}, 'Delete Next-Match Goal'),
    description: t('goal.deleteConfirmDesc', {}, 'Remove your current active goal?'),
    confirmLabel: t('goal.deleteBtn', {}, 'Delete'),
    cancelLabel: t('goal.modalCancelBtn', {}, 'Cancel'),
    danger: true,
  });
  if (!ok) return false;
  try {
    setGoalsLoading(true);
    const res = await rpc('playerDeleteGoal', goalId ? { goalId } : undefined);
    if (Array.isArray(res?.goals)) {
      setActiveGoals(res.goals);
    } else if (goalId) {
      const current = Array.isArray(getState().goals?.items) ? getState().goals.items : [];
      setActiveGoals(current.filter((g) => String(g.id) !== String(goalId)));
    } else {
      setActiveGoals([]);
    }
    if (getDriveAccessToken()) {
      void saveDriveGoals(getState().goals?.items || []).catch(() => {});
    }
    if (isVerifiedFirebaseSession() && typeof window.CS2Firebase?.deleteUserGoal === 'function') {
      void window.CS2Firebase.deleteUserGoal(goalId || '').catch(() => {});
    }
    toast(t('goal.deletedToast', {}, 'Active goal deleted.'), 'info');
    if (typeof onDeleted === 'function') onDeleted();
    return true;
  } catch (err) {
    toast(err?.message || t('goal.deleteFailedToast', {}, 'Failed to delete goal.'), 'danger');
    return false;
  } finally {
    setGoalsLoading(false);
  }
}

export async function archiveAchievedGoal(goal) {
  if (!goal || !goal.text) return false;
  const isFa = getLocale() === 'fa';
  const goalId = String(goal.id || '').trim();
  const entry = {
    id: goalId || `gh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    text: String(goal.text || '').trim(),
    metricKey: String(goal.metricKey || 'custom'),
    source: String(goal.source || 'personal'),
    baselineValue: goal.baselineValue ?? null,
    targetValue: goal.targetValue ?? null,
    actualValue: goal.evaluation?.actualValue ?? goal.targetValue ?? null,
    evaluation: goal.evaluation ? { ...goal.evaluation } : { status: 'achieved' },
    achievedAt: new Date().toISOString(),
  };

  try {
    setGoalsLoading(true);
    appendGoalHistory(entry);
    const currentActive = Array.isArray(getState().goals?.items) ? getState().goals.items : [];
    const remaining = goalId
      ? currentActive.filter((g) => String(g.id) !== goalId)
      : currentActive.filter((g) => g.text !== goal.text);
    const nextHistory = Array.isArray(getState().goals?.history) ? getState().goals.history : [entry];
    setActiveGoals(remaining, nextHistory);

    if (goalId) {
      await rpc('playerDeleteGoal', { goalId }).catch(() => {});
    }
    if (getDriveAccessToken()) {
      void saveDriveGoals(remaining, nextHistory).catch(() => {});
    }
    if (goalId && isVerifiedFirebaseSession() && typeof window.CS2Firebase?.deleteUserGoal === 'function') {
      void window.CS2Firebase.deleteUserGoal(goalId).catch(() => {});
    }
    toast(
      isFa
        ? 'تبریک! این هدف به تاریخچه اهداف منتقل شد.'
        : 'Goal achieved and moved to Goals History!',
      'ok'
    );
    return true;
  } catch (err) {
    toast(err?.message || (isFa ? 'خطا در ثبت هدف.' : 'Could not archive goal.'), 'danger');
    return false;
  } finally {
    setGoalsLoading(false);
  }
}

export function openGoalHistoryModal({ publicOnly = isPublicUserSession() } = {}) {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('modal-root');
  if (!root) return;

  const isFa = getLocale() === 'fa';
  const prevFocused = document.activeElement;
  const title = isFa ? 'تاریخچه اهداف' : 'Goals History';
  const desc = isFa
    ? 'اهدافی که به آن‌ها رسیده‌اید در اینجا ذخیره و نگهداری می‌شوند.'
    : 'Goals you have achieved are archived here.';

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop is-open';

  const renderContent = () => {
    const history = Array.isArray(getState().goals?.history) ? getState().goals.history : [];
    const listHtml = history.length
      ? `<ul class="goal-history-list">
          ${history
            .map((item) => {
              const meta = getGoalMetricMeta(item.metricKey);
              const targetLbl =
                item.targetValue !== null && item.targetValue !== undefined && item.targetValue !== ''
                  ? formatGoalMetricValue(item.targetValue, meta.unit)
                  : '';
              const actualLbl =
                item.actualValue !== null && item.actualValue !== undefined && item.actualValue !== ''
                  ? formatGoalMetricValue(item.actualValue, meta.unit)
                  : '';
              const note = String(item.evaluation?.summary || '').trim();
              return `
                <li class="goal-history-item" data-history-id="${esc(item.id || '')}">
                  <div class="goal-history-item__top">
                    <p class="goal-history-item__text">${esc(item.text)}</p>
                    <button type="button" class="btn btn--ghost btn--sm text-muted" data-history-remove="${esc(item.id || '')}" aria-label="${esc(isFa ? 'حذف از تاریخچه' : 'Remove from history')}">✕</button>
                  </div>
                  <div class="goal-history-item__meta">
                    <span class="status-label status-label--ok">${esc(isFa ? 'انجام‌شده' : 'Achieved')}</span>
                    ${meta.key !== 'custom' ? `<span>${esc(meta.label)}</span>` : ''}
                    ${targetLbl ? `<span>${esc(isFa ? 'هدف:' : 'Target:')} <strong class="num dir-ltr">${esc(targetLbl)}</strong></span>` : ''}
                    ${actualLbl && actualLbl !== targetLbl ? `<span>${esc(isFa ? 'نتیجه:' : 'Result:')} <strong class="num dir-ltr">${esc(actualLbl)}</strong></span>` : ''}
                    <span class="meta-sep" aria-hidden="true">·</span>
                    <span>${esc(getSourceLabel(item.source, publicOnly))}</span>
                    <span class="meta-sep" aria-hidden="true">·</span>
                    <span>${esc(formatGoalDateLabel(item.achievedAt || item.updatedAt))}</span>
                  </div>
                  ${note ? `<p class="text-xs text-muted">${esc(note)}</p>` : ''}
                </li>`;
            })
            .join('')}
        </ul>`
      : `<p class="todo-card__empty text-sm text-muted">${esc(
          isFa
            ? 'هنوز هدفی به تاریخچه منتقل نشده است. با رسیدن به هر هدف یا کلیک روی دکمهٔ ✓ کنار آن، هدف در اینجا ثبت می‌شود.'
            : 'No achieved goals yet. When you reach a goal or click the ✓ button beside it, it will appear here.'
        )}</p>`;

    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="goal-history-heading">
        <div class="modal__head">
          <h2 class="modal__title" id="goal-history-heading">${esc(title)}</h2>
          <button type="button" class="modal__close" data-history-close aria-label="${esc(isFa ? 'بستن' : 'Close')}">✕</button>
        </div>
        <div class="modal__body">
          <p class="text-sm text-secondary">${esc(desc)}</p>
          ${listHtml}
        </div>
        <div class="modal__foot">
          <button type="button" class="btn btn--primary" data-history-close>${esc(isFa ? 'بستن' : 'Close')}</button>
        </div>
      </div>`;
  };

  const close = () => {
    document.removeEventListener('keydown', onKeyDown);
    if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    unlockBodyScroll();
    if (prevFocused && typeof prevFocused.focus === 'function') {
      try {
        prevFocused.focus();
      } catch {}
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      close();
    }
  };

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop || ev.target?.closest?.('[data-history-close]')) {
      close();
      return;
    }
    const rmBtn = ev.target?.closest?.('[data-history-remove]');
    if (rmBtn) {
      const id = rmBtn.getAttribute('data-history-remove') || '';
      const current = Array.isArray(getState().goals?.history) ? getState().goals.history : [];
      const next = current.filter((h) => String(h.id) !== String(id));
      setGoalHistory(next);
      if (getDriveAccessToken()) {
        void saveDriveGoals(getState().goals?.items || [], next).catch(() => {});
      }
      renderContent();
    }
  });

  renderContent();
  lockBodyScroll();
  document.addEventListener('keydown', onKeyDown);
  root.appendChild(backdrop);
}

export function bindGoalCardActions(
  rootEl,
  {
    getGoal = () => null,
    getGoals = () => [],
    playerName = '',
    publicOnly = isPublicUserSession(),
    onAskAi = null,
    onSaved = null,
    onDeleted = null,
    onToggleCollapse = null,
    baselineResolver = null,
  } = {}
) {
  if (!rootEl) return () => {};

  const onClick = (ev) => {
    const btn = ev.target?.closest?.('[data-goal-action]');
    if (!btn) {
      const card = ev.target?.closest?.('.goal-card');
      if (card && !card.classList.contains('goal-card--empty') && typeof onToggleCollapse === 'function') {
        const interactive = ev.target?.closest?.('button, a, input, textarea, select, label, form, .goal-list__actions');
        const selText = typeof window !== 'undefined' ? String(window.getSelection?.()?.toString() || '').trim() : '';
        if (!interactive && !selText) {
          onToggleCollapse();
        }
      }
      return;
    }
    const action = btn.getAttribute('data-goal-action');
    const goalId = btn.getAttribute('data-goal-id') || '';
    if (action === 'toggle-collapse') {
      if (typeof onToggleCollapse === 'function') onToggleCollapse();
      return;
    }
    if (action === 'history') {
      openGoalHistoryModal({ publicOnly });
      return;
    }
    if (action === 'achieve') {
      const list = Array.isArray(getGoals()) ? getGoals() : [];
      const targetGoal = list.find((g) => goalId && String(g.id) === goalId) || getGoal();
      if (targetGoal) void archiveAchievedGoal(targetGoal);
      return;
    }
    if (action === 'new' || action === 'edit') {
      const list = Array.isArray(getGoals()) ? getGoals() : [];
      const targetGoal = action === 'edit'
        ? (list.find((g) => goalId && String(g.id) === goalId) || getGoal())
        : null;
      void openGoalModal({
        goal: targetGoal,
        playerName,
        publicOnly,
        baselineResolver,
        onSaved,
        onDeleted,
      });
    } else if (action === 'delete') {
      void confirmAndDeleteGoal({ goalId, onDeleted });
    } else if (action === 'ask-ai') {
      if (typeof onAskAi === 'function') {
        const prompt = publicOnly
          ? t(
              'goal.askPersonalPrompt',
              {},
              'Based on my overall performance across all recorded matches, propose 5 prioritized next-match goals with realistic targets so I can select and confirm them directly here.'
            )
          : t(
              'goal.askGroupPrompt',
              {},
              'Based on my overall performance across all recorded matches, propose 5 prioritized next-match goals with realistic targets so I can select and confirm them directly here.'
            );
        onAskAi(prompt);
      }
    }
  };

  rootEl.addEventListener('click', onClick);
  return () => rootEl.removeEventListener('click', onClick);
}

export function mountGoalCard(container, options = {}) {
  if (!container) return { update: () => {}, destroy: () => {} };

  let currentGoal = options.goal || null;
  let currentGoals = Array.isArray(options.goals)
    ? options.goals
    : (currentGoal ? [currentGoal] : []);
  let currentHistory = Array.isArray(getState().goals?.history) ? getState().goals.history : [];
  let isLoading = Boolean(options.loading);
  let collapsed = options.collapsed !== undefined ? Boolean(options.collapsed) : isGoalCardCollapsed();
  const publicOnly = options.publicOnly !== undefined ? Boolean(options.publicOnly) : isPublicUserSession();

  const render = () => {
    container.innerHTML = renderGoalCardHtml(currentGoal, {
      goals: currentGoals,
      history: currentHistory,
      publicOnly,
      loading: isLoading,
      showAskAi: options.showAskAi !== false,
      collapsed,
    });
  };

  const unbind = bindGoalCardActions(container, {
    ...options,
    publicOnly,
    getGoal: () => currentGoal,
    getGoals: () => currentGoals,
    onToggleCollapse: () => {
      collapsed = !collapsed;
      setGoalCardCollapsed(collapsed);
      render();
    },
  });

  const unsub = subscribe(
    (snap) => {
      currentGoal = snap.goals?.active || null;
      currentGoals = Array.isArray(snap.goals?.items)
        ? snap.goals.items
        : (currentGoal ? [currentGoal] : []);
      currentHistory = Array.isArray(snap.goals?.history) ? snap.goals.history : [];
      isLoading = Boolean(snap.goals?.loading);
      render();
    },
    ['goals', 'session']
  );

  render();
  if (getDriveAccessToken()) {
    void loadDriveGoals().catch(() => {});
  }

  return {
    update: (nextGoal, nextLoading = false, nextGoals = null) => {
      currentGoal = nextGoal;
      currentGoals = Array.isArray(nextGoals) ? nextGoals : (nextGoal ? [nextGoal] : []);
      isLoading = Boolean(nextLoading);
      render();
    },
    destroy: () => {
      unbind();
      unsub();
    },
  };
}
