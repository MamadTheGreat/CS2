/* CS2 Coach Next-Match Goal Card & Editor Modal Component (v2.0)
 * Manages reading, rendering, creating, editing, and deleting a player's active goal.
 * Strictly isolates public_user from friendly 5v5 lobby source options.
 */
import { rpc } from '../core/api.js';
import { isPublicUserSession, isVerifiedFirebaseSession } from '../core/auth.js';
import { setActiveGoal, setActiveGoals, setGoalsLoading, subscribe, getState } from '../core/state.js';
import {
  esc,
  fmtDigits,
  getLocale,
  showConfirmModal,
  t,
  toast,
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

export function renderGoalCardHtml(
  goal,
  {
    goals = null,
    publicOnly = false,
    loading = false,
    showAskAi = true,
  } = {}
) {
  const cardTitle = t('goal.cardTitle', {}, 'Active Next-Match Goal');
  const cardAria = t('goal.cardAria', {}, cardTitle);

  if (loading) {
    return `
      <section class="card goal-card" aria-label="${esc(cardAria)}" aria-busy="true">
        <div class="skeleton" style="height:20px;width:45%;margin-block-end:12px"></div>
        <div class="skeleton" style="height:16px;width:85%;margin-block-end:8px"></div>
        <div class="skeleton" style="height:14px;width:55%"></div>
      </section>`;
  }

  const list = Array.isArray(goals)
    ? goals.filter((g) => g && g.text)
    : (goal && goal.text ? [goal] : []);

  if (!list.length) {
    return `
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
      </section>`;
  }

  const renderMetricBadge = (item) => {
    const meta = getGoalMetricMeta(item.metricKey);
    const hasNums =
      item.metricKey !== 'custom' &&
      (item.targetValue !== null && item.targetValue !== undefined && item.targetValue !== '');
    if (!hasNums) {
      return `<span class="goal-card__metric">${esc(meta.label)}</span>`;
    }
    const baseText = formatGoalMetricValue(item.baselineValue, meta.unit);
    const targetText = formatGoalMetricValue(item.targetValue, meta.unit);
    return `<span class="goal-card__metric">${esc(meta.label)} · <span class="num dir-ltr">${esc(baseText)}</span> → <strong class="num dir-ltr text-accent">${esc(targetText)}</strong></span>`;
  };

  if (list.length === 1) {
    const active = list[0];
    const sourceLabel = getSourceLabel(active.source, publicOnly);
    const dateLabel = formatGoalDateLabel(active.updatedAt || active.createdAt);
    const evalInfo = getEvalBadge(active.evaluation?.status || active.status);
    const evalNote = String(active.evaluation?.summary || active.evaluationNote || '').trim();

    return `
      <section class="card goal-card" aria-label="${esc(cardAria)}">
        <div class="card__header">
          <div>
            <div class="cluster">
              <h3 class="card__title">${esc(cardTitle)}</h3>
              ${evalInfo ? `<span class="status-label ${evalInfo.cls}">${esc(evalInfo.label)}</span>` : ''}
            </div>
            <div class="meta-row">
              <span>${esc(sourceLabel)}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>${esc(dateLabel)}</span>
            </div>
          </div>
          <div class="cluster">
            ${showAskAi ? `<button type="button" class="btn btn--accent-outline btn--sm" data-goal-action="ask-ai">${esc(t('goal.askAiBtn', {}, 'Set Goal with AI'))}</button>` : ''}
            <button type="button" class="btn btn--outline btn--sm" data-goal-action="edit" data-goal-id="${esc(active.id || '')}">${esc(t('goal.editBtn', {}, 'Edit'))}</button>
            <button type="button" class="btn btn--ghost btn--sm text-danger" data-goal-action="delete" data-goal-id="${esc(active.id || '')}">${esc(t('goal.deleteBtn', {}, 'Delete'))}</button>
          </div>
        </div>
        <p class="goal-card__text">${esc(active.text)}</p>
        <div class="goal-card__meta">
          ${renderMetricBadge(active)}
        </div>
        ${evalNote ? `<p class="text-xs text-muted goal-card__eval-note">${esc(evalNote)}</p>` : ''}
      </section>`;
  }

  const itemsHtml = list
    .map((item, idx) => {
      const evalInfo = getEvalBadge(item.evaluation?.status || item.status);
      const evalNote = String(item.evaluation?.summary || item.evaluationNote || '').trim();
      return `
        <li class="goal-list__item" data-goal-item-id="${esc(item.id || '')}">
          <div class="goal-list__main">
            <span class="goal-list__idx num">${esc(fmtDigits(idx + 1))}</span>
            <div class="goal-list__content">
              <p class="goal-list__text">${esc(item.text)}</p>
              <div class="goal-card__meta">
                ${renderMetricBadge(item)}
                ${evalInfo ? `<span class="status-label ${evalInfo.cls}">${esc(evalInfo.label)}</span>` : ''}
              </div>
              ${evalNote ? `<p class="text-xs text-muted goal-card__eval-note">${esc(evalNote)}</p>` : ''}
            </div>
          </div>
          <div class="goal-list__actions">
            <button type="button" class="btn btn--outline btn--sm" data-goal-action="edit" data-goal-id="${esc(item.id || '')}">${esc(t('goal.editBtn', {}, 'Edit'))}</button>
            <button type="button" class="btn btn--ghost btn--sm text-danger" data-goal-action="delete" data-goal-id="${esc(item.id || '')}" aria-label="${esc(t('goal.deleteBtn', {}, 'Delete'))}">✕</button>
          </div>
        </li>`;
    })
    .join('');

  return `
    <section class="card goal-card goal-card--multi" aria-label="${esc(cardAria)}">
      <div class="card__header">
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
        </div>
      </div>
      <ul class="goal-list">${itemsHtml}</ul>
    </section>`;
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
    baselineResolver = null,
  } = {}
) {
  if (!rootEl) return () => {};

  const onClick = (ev) => {
    const btn = ev.target?.closest?.('[data-goal-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-goal-action');
    const goalId = btn.getAttribute('data-goal-id') || '';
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
  let isLoading = Boolean(options.loading);
  const publicOnly = options.publicOnly !== undefined ? Boolean(options.publicOnly) : isPublicUserSession();

  const render = () => {
    container.innerHTML = renderGoalCardHtml(currentGoal, {
      goals: currentGoals,
      publicOnly,
      loading: isLoading,
      showAskAi: options.showAskAi !== false,
    });
  };

  const unbind = bindGoalCardActions(container, {
    ...options,
    publicOnly,
    getGoal: () => currentGoal,
    getGoals: () => currentGoals,
  });

  const unsub = subscribe(
    (snap) => {
      currentGoal = snap.goals?.active || null;
      currentGoals = Array.isArray(snap.goals?.items)
        ? snap.goals.items
        : (currentGoal ? [currentGoal] : []);
      isLoading = Boolean(snap.goals?.loading);
      render();
    },
    ['goals', 'session']
  );

  render();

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
