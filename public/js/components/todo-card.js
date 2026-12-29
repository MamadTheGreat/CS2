/* CS2 Coach Collapsible Practice To-Do List Component (v2.0)
 * Persists unfinished practice drills to Firestore (/users/{uid}/todos/{todoId}) for verified
 * Firebase users and falls back to per-player localStorage for non-Firebase lobby sessions.
 * Checking off an item completes and removes it from the list.
 */
import {
  getActivePlayer,
  isVerifiedFirebaseSession,
  readLocalTodosFallback,
  syncPracticeTodos,
  writeLocalTodosFallback,
} from '../core/auth.js';
import { getDriveAccessToken, loadDriveTodos, saveDriveTodos } from '../core/drive.js';
import { getState, removeTodoItem, setTodos, subscribe, upsertTodoItem } from '../core/state.js';
import { esc, fmtDigits, getLocale, toast } from '../core/ui.js';
import { extractStratLinkFromTodo } from './strat-board-state.js';

const TODO_COLLAPSE_KEY = 'cs2_dash_todo_collapsed';

export function isTodoCardCollapsed() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(TODO_COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setTodoCardCollapsed(collapsed) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TODO_COLLAPSE_KEY, collapsed ? '1' : '0');
    }
  } catch {}
}

function makeTodoId(prefix = 'todo') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeTodoText(raw) {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function addPracticeTodos(entries = [], { source = 'manual' } = {}) {
  const list = Array.isArray(entries) ? entries : [entries];
  const existing = Array.isArray(getState().todos?.items) ? getState().todos.items : [];
  const seenTexts = new Set(existing.map((item) => normalizeTodoText(item.text).toLowerCase()));
  const pid = String(getActivePlayer()?.id || '');
  const nowIso = new Date().toISOString();
  const safeSource = source === 'ai_report' ? 'ai_report' : 'manual';

  const toCreate = [];
  for (const raw of list) {
    const text = normalizeTodoText(typeof raw === 'string' ? raw : raw?.text).slice(0, 300);
    if (text.length < 2) continue;
    const normKey = text.toLowerCase();
    if (seenTexts.has(normKey)) continue;
    seenTexts.add(normKey);
    const description = normalizeTodoText(typeof raw === 'string' ? '' : raw?.description).slice(0, 500);
    const rawStratId = typeof raw === 'object' && raw ? String(raw.linkedStratId || raw.linked_strat_id || '').trim() : '';
    const linkedStratId = /^[A-Za-z0-9_-]{4,80}$/.test(rawStratId) ? rawStratId : '';
    const rawMapSlug = typeof raw === 'object' && raw ? String(raw.mapSlug || '').trim().toLowerCase() : '';
    const mapSlug = /^[a-z0-9_]{2,24}$/.test(rawMapSlug) ? rawMapSlug : '';
    const item = {
      id: makeTodoId(safeSource === 'ai_report' ? 'todo_ai' : 'todo'),
      text,
      description,
      source: safeSource,
      ...(linkedStratId ? { linkedStratId } : {}),
      ...(mapSlug ? { mapSlug } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    toCreate.push(item);
  }

  if (!toCreate.length) {
    return { added: [], skippedDuplicates: list.length };
  }

  const fbApi = typeof window !== 'undefined' ? window.CS2Firebase : null;
  const useFirestore = isVerifiedFirebaseSession(fbApi) && typeof fbApi?.saveUserTodo === 'function';

  const savedItems = [];
  for (const item of toCreate) {
    if (useFirestore) {
      try {
        const saved = await fbApi.saveUserTodo(item);
        const hydrated = {
          ...item,
          ...(saved || {}),
          createdAt: nowIso,
          updatedAt: nowIso,
          storage: 'firestore',
        };
        savedItems.push(hydrated);
        upsertTodoItem(hydrated);
      } catch {
        // Fallback to local state if Firestore write is temporarily offline
        const localItem = { ...item, storage: 'local' };
        savedItems.push(localItem);
        upsertTodoItem(localItem);
      }
    } else {
      const localItem = { ...item, storage: 'local' };
      savedItems.push(localItem);
      upsertTodoItem(localItem);
    }
  }

  const nextItems = getState().todos?.items || [];
  if (pid) {
    writeLocalTodosFallback(nextItems, pid);
  }
  if (getDriveAccessToken()) {
    void saveDriveTodos(nextItems).catch(() => {});
  }

  return {
    added: savedItems,
    skippedDuplicates: Math.max(0, list.length - toCreate.length),
  };
}

export async function completeAndRemoveTodo(todoId) {
  const id = String(todoId || '').trim();
  if (!id) return false;
  const pid = String(getActivePlayer()?.id || '');
  const prevItems = Array.isArray(getState().todos?.items) ? getState().todos.items.slice() : [];
  const targetItem = prevItems.find((it) => String(it?.id || '') === id) || null;
  removeTodoItem(id);

  const fbApi = typeof window !== 'undefined' ? window.CS2Firebase : null;
  const isLocalOnly = targetItem?.storage === 'local';
  const useFirestore = !isLocalOnly && isVerifiedFirebaseSession(fbApi) && typeof fbApi?.deleteUserTodo === 'function';
  if (useFirestore) {
    try {
      await fbApi.deleteUserTodo(id);
    } catch (err) {
      setTodos(prevItems);
      const msg = String(err?.message || '');
      if (/permission|insufficient/i.test(msg)) {
        const isFa = getLocale() === 'fa';
        throw new Error(
          isFa
            ? 'دسترسی حذف در Firestore رد شد. لطفاً قوانین firestore.rules جدید را روی دیتابیس Firebase مستقر (Deploy) کنید.'
            : 'Firestore denied deletion. Please deploy the updated firestore.rules to your Firebase database.'
        );
      }
      throw err;
    }
  }
  const nextItems = getState().todos?.items || [];
  if (pid) {
    writeLocalTodosFallback(nextItems, pid);
  }
  if (getDriveAccessToken()) {
    void saveDriveTodos(nextItems).catch(() => {});
  }
  return true;
}

export async function restoreTodoItem(item) {
  if (!item || !item.id || !item.text) return false;
  const pid = String(getActivePlayer()?.id || '');
  const restored = {
    ...item,
    updatedAt: new Date().toISOString(),
  };
  upsertTodoItem(restored);

  const fbApi = typeof window !== 'undefined' ? window.CS2Firebase : null;
  const useFirestore = isVerifiedFirebaseSession(fbApi) && typeof fbApi?.saveUserTodo === 'function';
  if (useFirestore) {
    try {
      await fbApi.saveUserTodo(restored);
    } catch {
      // Keep local/Drive restored even if Firestore is temporarily offline
    }
  }
  const nextItems = getState().todos?.items || [];
  if (pid) {
    writeLocalTodosFallback(nextItems, pid);
  }
  if (getDriveAccessToken()) {
    void saveDriveTodos(nextItems).catch(() => {});
  }
  return true;
}

const BULK_UNDO_LISTENERS = new Set();

export function notifyTodoBulkAdded(addedItems = []) {
  const list = (Array.isArray(addedItems) ? addedItems : [])
    .filter((it) => it && it.id)
    .map((it) => ({ ...it }));
  if (!list.length) return;
  for (const fn of BULK_UNDO_LISTENERS) {
    try {
      fn(list);
    } catch {}
  }
}

export async function removePracticeTodosBatch(todoIds = []) {
  const ids = Array.from(new Set((Array.isArray(todoIds) ? todoIds : []).map((x) => String(x || '').trim()).filter(Boolean)));
  if (!ids.length) return { removedCount: 0 };
  const idSet = new Set(ids);
  const pid = String(getActivePlayer()?.id || '');
  const prevItems = Array.isArray(getState().todos?.items) ? getState().todos.items.slice() : [];
  const nextItems = prevItems.filter((it) => !idSet.has(String(it?.id || '')));
  const removedCount = prevItems.length - nextItems.length;
  setTodos(nextItems);

  const fbApi = typeof window !== 'undefined' ? window.CS2Firebase : null;
  const useFirestore = isVerifiedFirebaseSession(fbApi) && typeof fbApi?.deleteUserTodo === 'function';
  if (useFirestore) {
    for (const id of ids) {
      try {
        await fbApi.deleteUserTodo(id);
      } catch {
        // Keep local removal resilient when offline
      }
    }
  }

  if (pid) {
    writeLocalTodosFallback(nextItems, pid);
  }
  if (getDriveAccessToken()) {
    void saveDriveTodos(nextItems).catch(() => {});
  }
  return { removedCount };
}

function renderCollapseToggleBtn(collapsed, controlsId) {
  const isFa = getLocale() === 'fa';
  const label = collapsed
    ? (isFa ? 'باز کردن لیست تمرین' : 'Expand to-do list')
    : (isFa ? 'جمع کردن لیست تمرین' : 'Collapse to-do list');
  return `
    <button
      type="button"
      class="btn btn--ghost btn--sm card-collapse-btn${collapsed ? ' is-collapsed' : ''}"
      data-todo-action="toggle-collapse"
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

function renderUndoBarHtml(undoState, isFa) {
  if (!undoState) return '';
  const isBulk = undoState.kind === 'bulk_add' && Array.isArray(undoState.items) && undoState.items.length > 0;
  if (!isBulk && !undoState.item) return '';
  const secsLeft = Math.max(0, Math.ceil((undoState.expiresAt - Date.now()) / 1000));
  if (secsLeft <= 0) return '';
  let msg = '';
  let btnLbl = '';
  let actionName = 'undo-complete';
  if (isBulk) {
    const cnt = undoState.items.length;
    msg = isFa
      ? `${fmtDigits(cnt)} تمرین به لیست اضافه شد.`
      : `Added ${cnt} task(s) to your list.`;
    btnLbl = isFa
      ? `بازگرداندن همه (${fmtDigits(secsLeft)})`
      : `Undo all (${secsLeft}s)`;
    actionName = 'undo-bulk-add';
  } else {
    const titleText = String(undoState.item.text || '').trim();
    const shortTitle = titleText.length > 52 ? `${titleText.slice(0, 52)}…` : titleText;
    msg = isFa
      ? `اقدام «${shortTitle}» انجام شد.`
      : `Completed "${shortTitle}".`;
    btnLbl = isFa
      ? `بازگرداندن اقدام (${fmtDigits(secsLeft)})`
      : `Undo (${secsLeft}s)`;
  }
  return `
    <div class="todo-undo-bar" role="status" aria-live="polite">
      <div class="todo-undo-bar__text">
        <span>${esc(msg)}</span>
        <span class="text-2xs text-muted">${esc(isFa ? 'امکان بازگرداندن تا ۱۵ ثانیه' : 'Undo available for 15 seconds')}</span>
      </div>
      <div class="todo-undo-bar__actions">
        <button type="button" class="btn btn--accent-outline btn--sm" data-todo-action="${esc(actionName)}">${esc(btnLbl)}</button>
        <button type="button" class="btn btn--ghost btn--sm todo-undo-bar__dismiss" data-todo-action="dismiss-undo" aria-label="${esc(isFa ? 'بستن پیام' : 'Dismiss')}">✕</button>
      </div>
    </div>`;
}

export function renderTodoCardHtml(
  items = [],
  { collapsed = false, loading = false, locale = getLocale(), undoState = null } = {}
) {
  const isFa = locale === 'fa';
  const list = Array.isArray(items) ? items.filter((it) => it && it.id && it.text) : [];
  const title = isFa ? 'لیست تمرین (To-Do)' : 'Practice To-Do List';
  const bodyId = 'todo-card-body';
  const undoHtml = renderUndoBarHtml(undoState, isFa);

  if (loading && !list.length) {
    return `
      <section class="card todo-card" aria-label="${esc(title)}" aria-busy="true">
        <div class="skeleton" style="height:20px;width:45%;margin-block-end:12px"></div>
        <div class="skeleton" style="height:36px;width:100%;margin-block-end:8px"></div>
        <div class="skeleton" style="height:28px;width:75%"></div>
      </section>`;
  }

  if (collapsed) {
    return `
      <section class="card todo-card todo-card--collapsed" aria-label="${esc(title)}">
        <div class="goal-card__head-row">
          <div class="cluster">
            <h3 class="card__title">${esc(title)}</h3>
          </div>
          ${renderCollapseToggleBtn(true, bodyId)}
        </div>
        <div class="todo-card__collapsed-stat" id="${esc(bodyId)}">
          <strong class="todo-card__collapsed-num num">${esc(fmtDigits(list.length))}</strong>
          <span class="todo-card__collapsed-lbl">${esc(
            isFa
              ? (list.length === 0 ? 'اقدام انجام‌نشده‌ای باقی نمانده' : 'اقدام انجام‌نشده باقی‌مانده')
              : (list.length === 1 ? 'unfinished action' : 'unfinished actions')
          )}</span>
        </div>
        ${undoHtml}
      </section>`;
  }

  const rowsHtml = list.length
    ? `<ul class="todo-list">
        ${list
          .map((item) => {
            const stratLink = extractStratLinkFromTodo(item);
            const shownDesc = stratLink ? stratLink.cleanDescription : String(item.description || '');
            return `
          <li class="todo-list__item" data-todo-id="${esc(item.id)}">
            <div class="todo-list__check-wrap">
              <input
                type="checkbox"
                class="todo-list__check"
                data-todo-complete="${esc(item.id)}"
                aria-label="${esc(isFa ? `انجام و حذف: ${item.text}` : `Complete and remove: ${item.text}`)}"
              >
              <div class="todo-list__content">
                <span class="todo-list__text">${esc(item.text)}</span>
                ${shownDesc ? `<p class="todo-list__desc">${esc(shownDesc)}</p>` : ''}
                <div class="todo-list__meta-row">
                  ${item.source === 'ai_report' ? `<span class="todo-list__src">${esc(isFa ? 'از گزارش مربی' : 'From AI Report')}</span>` : ''}
                  ${
                    stratLink
                      ? `<a href="${esc(stratLink.url)}" class="todo-list__strat-link" data-nav-link>${esc(isFa ? 'باز کردن در تخته تاکتیک' : 'Open on Strat Board')}</a>`
                      : ''
                  }
                </div>
              </div>
            </div>
          </li>`;
          })
          .join('')}
      </ul>`
    : `<p class="todo-card__empty text-xs text-muted">${esc(
        isFa
          ? 'هنوز اقدامی اضافه نشده است. می‌توانید به‌صورت دستی اضافه کنید یا تمرین‌های پیشنهادی را از گزارش عمیق مربی هوشمند بفرستید.'
          : 'No practice tasks yet. Add one below or import suggested drills from your AI Coach report.'
      )}</p>`;

  return `
    <section class="card todo-card" aria-label="${esc(title)}">
      <div class="goal-card__head-row">
        <div>
          <div class="cluster">
            <h3 class="card__title">${esc(title)}</h3>
            <span class="status-label status-label--ct">${esc(fmtDigits(list.length))}</span>
          </div>
          <p class="text-2xs text-muted">${esc(
            isFa
              ? 'با کلیک روی باکس تیک، اقدام انجام‌شده محسوب و از لیست حذف می‌شود.'
              : 'Click the checkbox to mark an item done and remove it.'
          )}</p>
        </div>
        ${renderCollapseToggleBtn(false, bodyId)}
      </div>

      <div class="todo-card__body" id="${esc(bodyId)}">
        <form class="todo-form" data-todo-form novalidate>
          <input
            type="text"
            class="input todo-form__input"
            name="todo-text"
            maxlength="300"
            placeholder="${esc(isFa ? 'عنوان تمرین یا اقدام بعدی...' : 'New practice drill or action...')}"
            aria-label="${esc(isFa ? 'عنوان اقدام' : 'Action title')}"
            required
          >
          <input
            type="text"
            class="input todo-form__desc"
            name="todo-desc"
            maxlength="500"
            placeholder="${esc(isFa ? 'توضیحات اختیاری (مثلاً ۱۰ دقیقه DM یا هدف عددی)' : 'Optional note (e.g. 10 min DM or target)')}"
            aria-label="${esc(isFa ? 'توضیحات اختیاری' : 'Optional description')}"
          >
          <button type="submit" class="btn btn--primary btn--sm todo-form__submit">${esc(isFa ? 'افزودن' : 'Add')}</button>
        </form>
        ${rowsHtml}
        ${undoHtml}
      </div>
    </section>`;
}

export function mountTodoCard(container) {
  if (!container) return { destroy: () => {} };

  let collapsed = isTodoCardCollapsed();
  let items = Array.isArray(getState().todos?.items) ? getState().todos.items : [];
  let loading = Boolean(getState().todos?.loading);
  let undoState = null;
  let undoTickId = null;
  let undoTimeoutId = null;

  const clearUndoTimers = () => {
    if (undoTickId) {
      clearInterval(undoTickId);
      undoTickId = null;
    }
    if (undoTimeoutId) {
      clearTimeout(undoTimeoutId);
      undoTimeoutId = null;
    }
  };

  const clearUndo = ({ rerender = true } = {}) => {
    clearUndoTimers();
    undoState = null;
    if (rerender) render();
  };

  const startUndoTimer = () => {
    undoTickId = setInterval(() => {
      if (!undoState || Date.now() >= undoState.expiresAt) {
        clearUndo({ rerender: true });
        return;
      }
      render();
    }, 1000);
    undoTimeoutId = setTimeout(() => {
      clearUndo({ rerender: true });
    }, 15050);
  };

  const scheduleUndo = (item) => {
    clearUndoTimers();
    undoState = {
      kind: 'complete',
      item: { ...item },
      expiresAt: Date.now() + 15000,
    };
    startUndoTimer();
  };

  const scheduleBulkUndo = (addedItems) => {
    if (!Array.isArray(addedItems) || !addedItems.length) return;
    clearUndoTimers();
    undoState = {
      kind: 'bulk_add',
      items: addedItems.map((it) => ({ ...it })),
      expiresAt: Date.now() + 15000,
    };
    startUndoTimer();
    render();
  };

  const render = () => {
    container.innerHTML = renderTodoCardHtml(items, {
      collapsed,
      loading,
      locale: getLocale(),
      undoState,
    });
  };

  const onClick = async (ev) => {
    const dismissBtn = ev.target?.closest?.('[data-todo-action="dismiss-undo"]');
    if (dismissBtn) {
      ev.stopPropagation();
      clearUndo({ rerender: true });
      return;
    }
    const undoBulkBtn = ev.target?.closest?.('[data-todo-action="undo-bulk-add"]');
    if (undoBulkBtn) {
      ev.stopPropagation();
      const targetIds = Array.isArray(undoState?.items) ? undoState.items.map((it) => it.id).filter(Boolean) : [];
      if (!targetIds.length) return;
      undoBulkBtn.disabled = true;
      clearUndo({ rerender: false });
      try {
        await removePracticeTodosBatch(targetIds);
        toast(getLocale() === 'fa' ? 'تمرین‌های افزوده‌شده بازگردانی (حذف) شدند.' : 'Added tasks removed from your list.', 'ok');
      } catch (err) {
        toast(err?.message || (getLocale() === 'fa' ? 'خطا در بازگرداندن تمرین‌ها.' : 'Could not undo added tasks.'), 'danger');
      }
      render();
      return;
    }
    const undoBtn = ev.target?.closest?.('[data-todo-action="undo-complete"]');
    if (undoBtn) {
      ev.stopPropagation();
      const targetItem = undoState?.item;
      if (!targetItem) return;
      undoBtn.disabled = true;
      clearUndo({ rerender: false });
      try {
        await restoreTodoItem(targetItem);
        toast(getLocale() === 'fa' ? 'اقدام به لیست بازگردانده شد.' : 'Action restored to your list.', 'ok');
      } catch (err) {
        toast(err?.message || (getLocale() === 'fa' ? 'خطا در بازگرداندن اقدام.' : 'Could not restore action.'), 'danger');
      }
      render();
      return;
    }
    const toggleBtn = ev.target?.closest?.('[data-todo-action="toggle-collapse"]');
    if (toggleBtn) {
      collapsed = !collapsed;
      setTodoCardCollapsed(collapsed);
      render();
      return;
    }
    const card = ev.target?.closest?.('.todo-card');
    if (card) {
      const interactive = ev.target?.closest?.(
        'button, a, input, textarea, select, label, form, .todo-form, .todo-list__check-wrap, .todo-undo-bar'
      );
      const selText = typeof window !== 'undefined' ? String(window.getSelection?.()?.toString() || '').trim() : '';
      if (!interactive && !selText) {
        collapsed = !collapsed;
        setTodoCardCollapsed(collapsed);
        render();
      }
    }
  };

  const onChange = async (ev) => {
    const chk = ev.target?.closest?.('[data-todo-complete]');
    if (!chk || !chk.checked) return;
    const id = chk.getAttribute('data-todo-complete') || '';
    const completedItem = items.find((it) => String(it.id) === String(id)) || null;
    const row = chk.closest('.todo-list__item');
    if (row) row.classList.add('is-completing');
    chk.disabled = true;
    try {
      await completeAndRemoveTodo(id);
      if (completedItem) {
        scheduleUndo(completedItem);
        render();
      }
      toast(
        getLocale() === 'fa'
          ? 'اقدام انجام شد. تا ۱۵ ثانیه می‌توانید آن را بازگردانید.'
          : 'Completed. You can undo this for 15 seconds.',
        'ok'
      );
    } catch (err) {
      if (row) row.classList.remove('is-completing');
      chk.checked = false;
      chk.disabled = false;
      toast(err?.message || (getLocale() === 'fa' ? 'خطا در حذف مورد.' : 'Could not remove item.'), 'danger');
    }
  };

  const onSubmit = async (ev) => {
    const form = ev.target?.closest?.('[data-todo-form]');
    if (!form) return;
    ev.preventDefault();
    const textEl = form.querySelector('[name="todo-text"]');
    const descEl = form.querySelector('[name="todo-desc"]');
    const submitBtn = form.querySelector('[type="submit"]');
    const text = normalizeTodoText(textEl?.value || '');
    const description = normalizeTodoText(descEl?.value || '');
    if (text.length < 2) {
      textEl?.focus();
      toast(getLocale() === 'fa' ? 'لطفاً حداقل ۲ کاراکتر وارد کنید.' : 'Please enter at least 2 characters.', 'warn');
      return;
    }
    if (submitBtn) submitBtn.disabled = true;
    try {
      const res = await addPracticeTodos([{ text, description }], { source: 'manual' });
      if (res.added.length) {
        toast(getLocale() === 'fa' ? 'به لیست تمرین اضافه شد.' : 'Added to Practice To-Do List.', 'ok');
        if (textEl) textEl.value = '';
        if (descEl) descEl.value = '';
      } else {
        toast(getLocale() === 'fa' ? 'این مورد از قبل در لیست وجود دارد.' : 'This item is already in your list.', 'info');
      }
    } catch (err) {
      toast(err?.message || (getLocale() === 'fa' ? 'ذخیره نشد.' : 'Could not save item.'), 'danger');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  container.addEventListener('submit', onSubmit);

  const unsub = subscribe(
    (snap) => {
      items = Array.isArray(snap.todos?.items) ? snap.todos.items : [];
      loading = Boolean(snap.todos?.loading);
      render();
    },
    ['todos', 'session']
  );

  render();
  if (getDriveAccessToken()) {
    void loadDriveTodos().catch(() => {});
  } else if (!items.length && getActivePlayer()?.id) {
    void syncPracticeTodos();
  }

  BULK_UNDO_LISTENERS.add(scheduleBulkUndo);

  return {
    destroy: () => {
      BULK_UNDO_LISTENERS.delete(scheduleBulkUndo);
      clearUndoTimers();
      container.removeEventListener('click', onClick);
      container.removeEventListener('change', onChange);
      container.removeEventListener('submit', onSubmit);
      unsub();
    },
  };
}

