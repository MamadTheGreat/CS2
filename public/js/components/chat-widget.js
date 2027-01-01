/* MatchMind CS2 Persistent Floating AI Coach Chat Widget (v2.0)
 * Lives outside #app-main (in #ai-chat-root) so conversation history, streaming SSE,
 * radarFocus chips, BYOK recovery cards, and RAM Drive tokens survive every route transition.
 */
import {
  ensureByokRestoredFromVault,
  getPlayerCalibrationPayload,
  getSessionToken,
  isAuthenticated,
  isLobbyMemberSession,
  isPublicUserSession,
  isVerifiedFirebaseSession,
} from '../core/auth.js';
import { getDriveAccessToken, saveDriveGoals } from '../core/drive.js';
import { rpc } from '../core/api.js';
import {
  getState,
  setActiveGoals,
  setByokRecovery,
  setChatState,
  setQuota,
  subscribe,
} from '../core/state.js';
import { sanitizeCoachSceneContext } from '../core/coach-scene-context.js';
import {
  byokErrorTitle,
  esc,
  fmtDigits,
  fmtNum,
  getLocale,
  lockBodyScroll,
  t,
  toast,
  unlockBodyScroll,
} from '../core/ui.js';
import { normalizeQuotaSnapshot } from './quota-bar.js';
import {
  executeCoachNavAction,
  executeCoachProposalConfirmation,
  findProposalActionById,
  normalizeClientCoachActions,
  normalizeCoachProposalActions,
  openCoachStratDiagramOnBoard,
  openCompareMatchById,
  patchChatProposalActionState,
  renderCoachNavActionCardsHtml,
  renderCoachProposalCardsHtml,
} from './coach-actions.js';
import { getCachedFrequentTeammatesForChat } from '../pages/matches/matches-data.js';

let mountedCtrl = null;
let lastPromptForRetry = '';
let expanded = false;
let activeAbortCtrl = null;
let streamStageLabel = '';

const STARTERS_EN = [
  'Analyze my recent form and suggest one drill',
  'Where should I focus first on CT side?',
  'Pick my best next-match goal',
];

const STARTERS_FA = [
  'فرم اخیر من را تحلیل کن و یک تمرین پیشنهاد بده',
  'در ساید CT اول روی چه نقطه‌ای تمرکز کنم؟',
  'یک هدف مشخص برای بازی بعدی پیشنهاد بده',
];

function stripLeakedCoachJson(raw) {
  let text = String(raw || '');
  if (!text.includes('{')) return text;
  text = text.replace(/```(?:json)?\s*\{\s*"(?:goalSuggestions|followUps|options|responseShape|needsClarification|proposedActions|reply)"[\s\S]*?```/gi, '');
  const keyStartRe = /\{\s*"(?:goalSuggestions|followUps|options|responseShape|needsClarification|proposedActions|reply)"\s*:/g;
  const removals = [];
  let match;
  while ((match = keyStartRe.exec(text)) !== null) {
    const startIdx = match.index;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let endIdx = -1;
    for (let i = startIdx; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx > startIdx) {
      removals.push([startIdx, endIdx + 1]);
      keyStartRe.lastIndex = endIdx + 1;
    }
  }
  if (removals.length > 0) {
    let rebuilt = '';
    let cursor = 0;
    for (const [s, e] of removals) {
      rebuilt += text.slice(cursor, s).replace(/\s*[:：]\s*$/, '');
      cursor = e;
    }
    rebuilt += text.slice(cursor);
    text = rebuilt.trim();
  }
  return text;
}

function formatInlineMarkdownSafe(escapedText) {
  return escapedText
    .replace(/\*\*([^*\n]{1,160})\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`\n]{1,120})`/g, '<code class="chat-md-code dir-ltr">$1</code>');
}

function formatMarkdownBodySafe(rawBody) {
  let text = String(rawBody || '').trim();
  if (!text) return '';
  // Separate accidental glued markdown headings (e.g. "### دلیل تاکتیکی در بستر راندبر اساس..." or "### TitleText")
  text = text.replace(/([^\n])[ \t]*(#{1,4}\s+)/g, '$1\n\n$2');
  // Ensure line break after known heading endings stuck to prose without newline
  text = text.replace(/(#{1,4}\s+[^\n:]{2,64}?)([ \t]*[:：][ \t]*)/g, '$1:\n');

  const escaped = esc(text);
  const lines = escaped.split('\n');
  const out = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      closeList();
      out.push(`<div class="chat-md-heading">${formatInlineMarkdownSafe(headingMatch[1].trim())}</div>`);
      continue;
    }
    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (!inList) {
        out.push('<ul class="chat-md-list">');
        inList = true;
      }
      out.push(`<li>${formatInlineMarkdownSafe(bulletMatch[1].trim())}</li>`);
      continue;
    }
    closeList();
    out.push(`<p class="chat-md-para">${formatInlineMarkdownSafe(line)}</p>`);
  }
  closeList();
  return out.join('');
}

function formatSafeReplyText(raw) {
  const cleaned = stripLeakedCoachJson(raw);
  const techParts = [];
  const mainBody = cleaned
    .replace(/\[TECH_DETAILS\]([\s\S]*?)\[\/TECH_DETAILS\]/gi, (_, inner) => {
      const trimmed = String(inner || '').trim();
      if (trimmed) techParts.push(trimmed);
      return '';
    })
    .trim();

  const mainHtml = formatMarkdownBodySafe(mainBody);
  if (!techParts.length) return mainHtml;

  const isFa = getLocale() === 'fa';
  const summaryLabel = isFa
    ? t('chat.techDetailsTitle', {}, 'جزئیات فنی و ارجاعات دمو')
    : t('chat.techDetailsTitle', {}, 'Technical details & demo refs');
  const techBodyHtml = techParts
    .map((part) => formatInlineMarkdownSafe(esc(part)).replace(/\n/g, '<br>'))
    .join('<hr class="chat-tech-details__sep">');

  return `${mainHtml}<details class="chat-tech-details"><summary class="chat-tech-details__summary">${esc(summaryLabel)}</summary><div class="chat-tech-details__body dir-ltr">${techBodyHtml}</div></details>`;
}

export function formatRadarFocusChipText(rf) {
  if (!rf || !rf.areaCallout) return '';
  const parts = [];
  if (rf.mapName) parts.push(rf.mapName);
  parts.push(rf.areaCallout);
  if (rf.deckLevel && rf.deckLevel !== 'all') parts.push(rf.deckLevel);
  const zs = rf.zoneStats || {};
  const stats = [];
  if (Number(zs.kills) > 0) stats.push(`K:${zs.kills}`);
  if (Number(zs.deaths) > 0) stats.push(`D:${zs.deaths}`);
  if (Number(zs.bomb_plants) > 0) stats.push(`P:${zs.bomb_plants}`);
  if (Number(zs.utility) > 0) stats.push(`U:${zs.utility}`);
  if (stats.length) parts.push(stats.join(' '));
  return parts.join(' · ');
}

export function renderByokRecoveryCardHtml(recoveryPayload, { canRetry = false } = {}) {
  if (!recoveryPayload || !recoveryPayload.byokError) return '';
  const code = String(recoveryPayload.code || 'UNKNOWN');
  const title = byokErrorTitle(code);
  const rec = recoveryPayload.byokRecovery || {};
  const siteAvailable = Boolean(rec.siteQuotaAvailable);
  const rem = Number.isFinite(Number(rec.siteRemaining)) ? fmtDigits(rec.siteRemaining) : '—';
  const resetTime = fmtDigits(String(rec.resetAtUtc || '').slice(11, 16) || '00:00');
  const infoText = siteAvailable
    ? t('byokErr.siteQuotaAvailable', { rem }, `Site daily quota is available (${rem} left).`)
    : t('byokErr.siteQuotaExhausted', { time: resetTime }, `Site daily quota is also exhausted today (resets at ${resetTime} UTC).`);

  return `
    <div class="byok-recovery-card" role="alert" data-byok-recovery-card>
      <div class="stack stack--sm">
        <strong class="text-danger text-xs">${esc(title)}</strong>
        ${recoveryPayload.message ? `<p class="text-xs text-secondary">${esc(recoveryPayload.message)}</p>` : ''}
        <p class="text-xs text-muted">${esc(infoText)}</p>
        <div class="cluster">
          ${siteAvailable && canRetry ? `<button type="button" class="btn btn--accent-outline btn--sm" data-chat-action="retry-site-quota">${esc(t('byokErr.fallbackBtn', {}, 'Retry with site quota'))}</button>` : ''}
          <a class="btn btn--outline btn--sm" href="/settings" data-nav-link data-chat-action="close">${esc(t('byokErr.manageKeyBtn', {}, 'Manage or remove key'))}</a>
        </div>
      </div>
    </div>`;
}

export function renderChatWidgetHtml(
  {
    chat,
    session,
    quota,
    byok,
    byokRecovery,
    matches = null,
  },
  {
    isExpanded = false,
    stageLabel = '',
    locale = getLocale(),
  } = {}
) {
  const authed = Boolean(session?.token && session?.player);
  const publicUser = Boolean(
    session?.role === 'public_user' ||
      (!session?.isLobbyMember && String(session?.player?.id || '').startsWith('fb_'))
  );
  const isOpen = Boolean(chat?.open);
  const messages = Array.isArray(chat?.messages) ? chat.messages : [];
  const busy = Boolean(chat?.busy);
  const radarFocus = chat?.radarFocus || null;

  const fabHtml = `
    <button
      type="button"
      class="chat-fab${isOpen ? ' is-open' : ''}"
      data-chat-action="toggle"
      aria-label="${esc(t('chat.fabAria', {}, 'Open MatchMind CS2 AI Chat'))}"
      title="${esc(t('chat.fabTitle', {}, 'MatchMind CS2 AI'))}"
      aria-expanded="${isOpen ? 'true' : 'false'}"
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
      </svg>
    </button>`;

  if (!isOpen) return fabHtml;

  const subtitle = publicUser
    ? t('chat.panelSubtitlePersonal', {}, 'Powered by your personal CS2 Data matches and demos')
    : t('chat.panelSubtitleGroup', {}, 'Smart analysis across lobby and personal stats');

  const radarChipText = formatRadarFocusChipText(radarFocus);
  const radarChipHtml = radarChipText
    ? `
      <div class="chat-radar-chip" data-chat-radar-chip>
        <span class="dir-ltr truncate">${esc(radarChipText)}</span>
        <button type="button" class="chat-radar-chip__clear" data-chat-action="clear-radar" aria-label="Clear zone focus">✕</button>
      </div>`
    : '';

  const rawStyle = String(chat?.responseStyle || 'balanced').toLowerCase();
  const responseStyle = rawStyle === 'concise' || rawStyle === 'deep' ? rawStyle : 'balanced';
  let quotaBarHtml = '';
  if (authed) {
    const qSnap = normalizeQuotaSnapshot(quota, byok);
    const isDeepStyle = responseStyle === 'deep';
    const aiBucket = isDeepStyle ? qSnap.buckets.aiAnalyses : qSnap.buckets.aiChats;
    let compactQuotaHtml = '';
    if (qSnap.available || qSnap.byokActive) {
      if (aiBucket.unlimited) {
        compactQuotaHtml = `<span class="chat-quota-pill chat-quota-pill--ok" data-chat-quota-pill>${esc(t('quota.unlimitedLabel', {}, 'Unlimited'))}</span>`;
      } else {
        const pillMod = aiBucket.exhausted ? 'chat-quota-pill--limit' : 'chat-quota-pill--warn';
        const pillText = `${fmtDigits(aiBucket.remaining)}/${fmtDigits(aiBucket.limit)}`;
        const pillTitle = isDeepStyle
          ? t(
              'quota.analysesBarLabel',
              { rem: fmtNum(aiBucket.remaining), limit: fmtNum(aiBucket.limit) },
              `Deep AI quota today: ${aiBucket.remaining}/${aiBucket.limit}`
            )
          : t(
              'quota.chatBarLabel',
              { rem: fmtNum(aiBucket.remaining), limit: fmtNum(aiBucket.limit) },
              `AI chats today: ${aiBucket.remaining}/${aiBucket.limit}`
            );
        compactQuotaHtml = `<span class="chat-quota-pill ${pillMod} num dir-ltr" data-chat-quota-pill data-quota-kind="${isDeepStyle ? 'aiAnalyses' : 'aiChats'}" title="${esc(pillTitle)}">${esc(pillText)}</span>`;
      }
    }
    const depthOptions = [
      ['concise', t('chat.depthConcise', {}, locale === 'fa' ? 'خلاصه' : 'Concise')],
      ['balanced', t('chat.depthBalanced', {}, locale === 'fa' ? 'متعادل' : 'Balanced')],
      ['deep', t('chat.depthDeep', {}, locale === 'fa' ? 'عمیق' : 'Deep')],
    ];
    const depthHtml = `
      <div class="chat-depth-seg" role="group" aria-label="${esc(t('chat.depthLabel', {}, locale === 'fa' ? 'سطح پاسخ مربی' : 'Response depth'))}">
        ${depthOptions
          .map(
            ([val, lbl]) =>
              `<button type="button" class="chat-depth-btn${responseStyle === val ? ' is-active' : ''}" data-chat-style="${val}" aria-pressed="${responseStyle === val ? 'true' : 'false'}">${esc(lbl)}</button>`
          )
          .join('')}
      </div>`;
    quotaBarHtml = `<div class="chat-panel__toolbar">${compactQuotaHtml}${depthHtml}</div>`;
  }

  let bodyHtml = '';
  if (!authed) {
    bodyHtml = `
      <div class="empty-state chat-panel__empty">
        <h3 class="empty-state__title">${esc(t('chat.loginPromptTitle', {}, 'Sign in to chat with AI Coach'))}</h3>
        <p class="empty-state__desc">${esc(t('chat.loginPromptDesc', {}, 'Sign in to analyze your matches, demos, and next-match goals.'))}</p>
        <a class="btn btn--primary btn--sm" href="/settings" data-nav-link data-chat-action="close">${esc(t('nav.signIn', {}, 'Sign in'))}</a>
      </div>`;
  } else if (!messages.length) {
    const starters = locale === 'fa' ? STARTERS_FA : STARTERS_EN;
    bodyHtml = `
      <div class="chat-empty stack stack--sm">
        <p class="text-sm text-secondary">${esc(t('chat.capHeader', {}, 'Where should we start?'))}</p>
        <div class="chat-chips">
          ${starters
            .map(
              (s) =>
                `<button type="button" class="chat-chip" data-chat-prompt="${esc(s)}">${esc(s)}</button>`
            )
            .join('')}
        </div>
      </div>`;
  } else {
    bodyHtml = messages
      .map((msg, msgIdx) => {
        const isUser = msg.role === 'user';
        const followUpsHtml =
          !isUser && Array.isArray(msg.followUps) && msg.followUps.length
            ? `<div class="chat-chips chat-chips--follow">${msg.followUps
                .slice(0, 3)
                .map((f) => {
                  const label = typeof f === 'string' ? f : f?.label || f?.prompt || '';
                  const prompt = typeof f === 'string' ? f : f?.prompt || f?.label || '';
                  return label
                    ? `<button type="button" class="chat-chip" data-chat-prompt="${esc(prompt)}">${esc(label)}</button>`
                    : '';
                })
                .join('')}</div>`
            : '';

        let suggestionsHtml = '';
        if (!isUser && Array.isArray(msg.goalSuggestions) && msg.goalSuggestions.length) {
          const selectedArr = Array.isArray(msg.selectedGoalIds) ? msg.selectedGoalIds : [];
          const savedArr = Array.isArray(msg.savedGoalIds) ? msg.savedGoalIds : [];
          const selectedSet = new Set(selectedArr);
          const savedSet = new Set(savedArr);
          const savingGoals = Boolean(msg.savingGoals);
          const pendingCount = msg.goalSuggestions.filter(
            (g) => selectedSet.has(g.id) && !savedSet.has(g.id)
          ).length;

          const rowsHtml = msg.goalSuggestions
            .map((g, gIdx) => {
              const isSaved = savedSet.has(g.id);
              const isChecked = isSaved || selectedSet.has(g.id);
              const hasNums = g.metricKey !== 'custom' && g.targetValue !== null && g.targetValue !== undefined;
              const numLabel = hasNums
                ? `${g.baselineValue !== null && g.baselineValue !== undefined ? fmtDigits(g.baselineValue) : '—'} → ${fmtDigits(g.targetValue)}`
                : '';
              const metricLbl = t(`goal.metric_${g.metricKey}`, {}, g.metricKey);
              return `
                <label class="chat-goal-item${isSaved ? ' is-saved' : ''}${isChecked ? ' is-selected' : ''}">
                  <input
                    type="checkbox"
                    class="chat-goal-item__check"
                    data-chat-goal-toggle="${esc(g.id)}"
                    data-msg-idx="${msgIdx}"
                    ${isChecked ? 'checked' : ''}
                    ${isSaved || savingGoals ? 'disabled' : ''}
                  >
                  <div class="chat-goal-item__body">
                    <div class="chat-goal-item__top">
                      <span class="chat-goal-item__prio num">#${esc(fmtDigits(g.priority || gIdx + 1))}</span>
                      <strong class="chat-goal-item__text">${esc(g.text)}</strong>
                      ${isSaved ? `<span class="status-label status-label--ok">${esc(t('goal.chatSavedBadge', {}, 'Saved'))}</span>` : ''}
                    </div>
                    <div class="chat-goal-item__meta">
                      <span>${esc(metricLbl)}${numLabel ? ` · <span class="dir-ltr num">${esc(numLabel)}</span>` : ''}</span>
                    </div>
                    ${g.rationale ? `<p class="chat-goal-item__why">${esc(g.rationale)}</p>` : ''}
                  </div>
                </label>`;
            })
            .join('');

          const allSaved = savedSet.size >= msg.goalSuggestions.length;
          const confirmLabel = allSaved
            ? t('goal.chatAllSavedBtn', {}, 'Saved to Active Goals')
            : savingGoals
              ? t('goal.modalSaving', {}, 'Saving...')
              : t(
                  'goal.chatConfirmBtn',
                  { count: fmtDigits(pendingCount) },
                  pendingCount > 0 ? `Save ${pendingCount} Selected Goal(s)` : 'Select Goals to Save'
                );

          suggestionsHtml = `
            <div class="chat-goals-card" data-chat-goals-msg="${msgIdx}">
              <div class="chat-goals-card__head">
                <strong class="text-xs">${esc(t('goal.chatSuggestTitle', {}, 'Suggested Prioritized Goals'))}</strong>
                <span class="text-2xs text-muted">${esc(t('goal.chatSuggestHint', {}, 'Tick any goals to save, or reply below to refine them first.'))}</span>
              </div>
              <div class="chat-goals-card__list">${rowsHtml}</div>
              <div class="chat-goals-card__foot">
                <button
                  type="button"
                  class="btn btn--primary btn--sm"
                  data-chat-action="save-goals"
                  data-msg-idx="${msgIdx}"
                  ${allSaved || savingGoals || pendingCount === 0 ? 'disabled' : ''}
                >${esc(confirmLabel)}</button>
              </div>
            </div>`;
        }

        const actionCardsHtml =
          !isUser && Array.isArray(msg.proposedActions) && msg.proposedActions.length
            ? renderCoachNavActionCardsHtml(msg.proposedActions, {
                locale,
                matches: Array.isArray(matches)
                  ? matches
                  : [...(getState().matches || []), ...(!publicUser && Boolean(session?.isLobbyMember) ? getState().clubMatches || [] : [])],
                clubMatches: !publicUser && Boolean(session?.isLobbyMember) ? (getState().clubMatches || []) : [],
                publicUser,
                lobbyMember: Boolean(session?.isLobbyMember && !publicUser),
                variant: 'chat',
              })
            : '';

        const proposalCardsHtml =
          !isUser && Array.isArray(msg.proposedActions) && msg.proposedActions.length
            ? renderCoachProposalCardsHtml(
                msg.proposedActions.map((act) => ({
                  ...act,
                  __msgIdx: msgIdx,
                  __uiState: msg.actionStates?.[act?.id] || null,
                })),
                {
                  locale,
                  publicUser,
                  lobbyMember: Boolean(session?.isLobbyMember && !publicUser),
                  actionStates: msg.actionStates || {},
                  variant: 'chat',
                }
              )
            : '';

        return `
          <div class="chat-msg chat-msg--${isUser ? 'user' : 'ai'}">
            <div class="chat-msg__bubble">${formatSafeReplyText(msg.text)}</div>
            ${actionCardsHtml}
            ${proposalCardsHtml}
            ${suggestionsHtml}
            ${followUpsHtml}
          </div>`;
      })
      .join('');
  }

  const typingHtml = busy
    ? `<div class="chat-msg chat-msg--ai"><div class="chat-msg__bubble text-xs text-muted">${esc(stageLabel || t('chat.typingLabel', {}, 'Coach is reviewing your stats...'))}</div></div>`
    : '';

  const recoveryPayload = chat?.byokRecovery
    ? { byokError: true, code: chat.errorCode, message: chat.error, byokRecovery: chat.byokRecovery }
    : byokRecovery;
  const recoveryHtml = recoveryPayload
    ? renderByokRecoveryCardHtml(recoveryPayload, { canRetry: Boolean(lastPromptForRetry) })
    : chat?.error
      ? `<div class="card card--surface-2 text-xs text-danger" role="alert">${esc(chat.error)}</div>`
      : '';

  const panelHtml = `
    <section
      class="chat-panel${isExpanded ? ' is-expanded' : ''}"
      role="dialog"
      aria-label="${esc(t('chat.panelTitle', {}, 'MatchMind CS2 AI'))}"
      data-chat-panel
    >
      <div class="chat-panel__head">
        <div class="chat-panel__title-wrap">
          <h2 class="chat-panel__title">${esc(t('chat.panelTitle', {}, 'MatchMind CS2 AI'))}</h2>
          <p class="text-xs text-muted truncate">${esc(subtitle)}</p>
        </div>
        <div class="chat-panel__controls">
          <button type="button" class="modal__close" data-chat-action="expand" title="${esc(isExpanded ? t('chat.shrinkTitle', {}, 'Compact') : t('chat.expandTitle', {}, 'Expand'))}" aria-label="${esc(isExpanded ? t('chat.shrinkTitle', {}, 'Compact') : t('chat.expandTitle', {}, 'Expand'))}">${isExpanded ? '⤡' : '⤢'}</button>
          <button type="button" class="modal__close" data-chat-action="clear" title="${esc(t('chat.clearTitle', {}, 'Clear history'))}" aria-label="${esc(t('chat.clearAria', {}, 'Clear conversation'))}">⌫</button>
          <button type="button" class="modal__close" data-chat-action="close" aria-label="${esc(t('chat.closeAria', {}, 'Close chat'))}">✕</button>
        </div>
      </div>
      ${quotaBarHtml}
      ${radarChipHtml}
      <div class="chat-panel__body" data-chat-scroll>
        ${bodyHtml}
        ${typingHtml}
        ${recoveryHtml}
      </div>
      <form class="chat-panel__foot" data-chat-form>
        <input
          class="input chat-panel__input"
          type="text"
          name="chat-message"
          maxlength="900"
          placeholder="${esc(authed ? t('chat.inputPlaceholder', {}, 'Ask about tactics, maps, demos, or drills...') : t('chat.inputPlaceholderLogin', {}, 'Sign in to chat with your AI coach...'))}"
          ${!authed || busy ? 'disabled' : ''}
          autocomplete="off"
        >
        <button type="submit" class="btn btn--primary btn--sm" ${!authed || busy ? 'disabled' : ''} aria-label="${esc(t('chat.sendAria', {}, 'Send message'))}">${esc(t('chat.sendBtn', {}, 'Send'))}</button>
      </form>
    </section>`;

  const backdropHtml = `<div class="chat-backdrop" data-chat-action="close" aria-hidden="true"></div>`;
  return `${backdropHtml}${fabHtml}${panelHtml}`;
}

export function setChatRadarFocus(radarFocus) {
  setChatState({ radarFocus: radarFocus || null });
}

let pendingIncidentFrame = null;

export function setChatCoachSceneContext(sceneCtx) {
  const clean = sceneCtx ? sanitizeCoachSceneContext(sceneCtx, { defaultLocale: getLocale() }) : null;
  if (!clean || (pendingIncidentFrame?.matchId && clean.matchId && pendingIncidentFrame.matchId !== clean.matchId)) {
    pendingIncidentFrame = null;
  }
  setChatState({ coachSceneContext: clean });
}

export function clearChatHistory() {
  if (activeAbortCtrl) {
    activeAbortCtrl.abort();
    activeAbortCtrl = null;
  }
  lastPromptForRetry = '';
  pendingIncidentFrame = null;
  streamStageLabel = '';
  setByokRecovery(null);
  setChatState({
    messages: [],
    coachSceneContext: null,
    busy: false,
    error: '',
    errorCode: '',
    byokRecovery: null,
  });
}

export async function sendChatMessage(
  rawText,
  { useSiteQuotaOnce = false } = {},
  _retryAfterRestore = false
) {
  const cleanText = String(rawText || '').trim();
  if (!cleanText) return null;
  if (!isAuthenticated()) {
    setChatState({ open: true });
    toast(t('chat.loginPromptDesc', {}, 'Sign in to analyze your matches.'), 'warn');
    return null;
  }

  if (
    !useSiteQuotaOnce &&
    !_retryAfterRestore &&
    !getState().byok?.enabled &&
    isVerifiedFirebaseSession() &&
    typeof window !== 'undefined' &&
    window.CS2Firebase?.getState?.()?.byokVault?.ct
  ) {
    await ensureByokRestoredFromVault();
  }

  const snap = getState();
  const isFollowUp = snap.chat.messages.length > 0;
  const publicUser = isPublicUserSession();
  const locale = getLocale();

  lastPromptForRetry = cleanText;
  streamStageLabel = t('chat.typingLabel', {}, 'Coach is reviewing your stats...');

  if (!useSiteQuotaOnce && !_retryAfterRestore) {
    setByokRecovery(null);
    setChatState({
      open: true,
      busy: true,
      error: '',
      errorCode: '',
      byokRecovery: null,
      messages: [
        ...snap.chat.messages,
        { role: 'user', text: cleanText, at: new Date().toISOString() },
      ],
    });
  } else {
    setByokRecovery(null);
    setChatState({
      open: true,
      busy: true,
      error: '',
      errorCode: '',
      byokRecovery: null,
    });
  }

  if (activeAbortCtrl) activeAbortCtrl.abort();
  activeAbortCtrl = new AbortController();

  const resolvedSource = publicUser ? 'personal' : snap.chat.context?.dataSource || 'personal';
  const cachedTeammates = resolvedSource !== 'group' ? getCachedFrequentTeammatesForChat() : null;
  const resolvedStyle = ['concise', 'balanced', 'deep'].includes(String(snap.chat?.responseStyle || '').toLowerCase())
    ? String(snap.chat.responseStyle).toLowerCase()
    : 'balanced';
  const activeSceneCtx = snap.chat.coachSceneContext || null;
  const matchedIncidentFrame = (
    pendingIncidentFrame &&
    activeSceneCtx &&
    (!pendingIncidentFrame.matchId || !activeSceneCtx.matchId || pendingIncidentFrame.matchId === activeSceneCtx.matchId) &&
    (activeSceneCtx.roundNumber == null || pendingIncidentFrame.roundNumber === activeSceneCtx.roundNumber)
  ) ? pendingIncidentFrame : null;
  const payload = {
    message: cleanText,
    isFollowUp,
    stream: true,
    useSiteQuotaOnce: Boolean(useSiteQuotaOnce),
    responseStyle: resolvedStyle,
    dataSource: resolvedSource,
    personalMatches: Array.isArray(snap.matches) ? snap.matches.slice(0, 60) : [],
    personalDriveToken: getDriveAccessToken() || '',
    ...(cachedTeammates ? { personalFrequentTeammates: cachedTeammates } : {}),
    playerCalibration: getPlayerCalibrationPayload(),
    radarFocus: snap.chat.radarFocus || null,
    coachSceneContext: snap.chat.coachSceneContext || null,
    ...(matchedIncidentFrame ? { incidentFrame: matchedIncidentFrame } : {}),
    scope: snap.chat.context?.scope || { mode: 'all' },
  };

  try {
    const token = getSessionToken();
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-CS2-Locale': locale,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
      signal: activeAbortCtrl.signal,
    });

    const contentType = String(res.headers.get('content-type') || '');
    let finalResult = null;
    let streamError = null;
    let streamedActions = [];

    if (contentType.includes('text/event-stream') && res.body?.getReader) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const chunk of parts) {
          const eventMatch = chunk.match(/^event:\s*(\S+)/m);
          const dataMatch = chunk.match(/^data:\s*(.+)$/m);
          if (!dataMatch) continue;
          const evName = eventMatch ? eventMatch[1] : 'message';
          let parsed = null;
          try {
            parsed = JSON.parse(dataMatch[1]);
          } catch {}
          if (!parsed) continue;
          if (evName === 'stage') {
            streamStageLabel = String(parsed.label || streamStageLabel);
            if (mountedCtrl?.render) mountedCtrl.render();
          } else if (evName === 'actions' && Array.isArray(parsed?.proposedActions)) {
            streamedActions = parsed.proposedActions;
          } else if (evName === 'result') {
            finalResult = parsed;
          } else if (evName === 'error') {
            streamError = parsed;
          }
        }
      }
    } else {
      const data = await res.json().catch(() => null);
      if (!res.ok) streamError = data || { error: `HTTP ${res.status}` };
      else finalResult = data;
    }

    if (streamError) {
      if (
        streamError.code === 'DAILY_QUOTA_EXCEEDED' &&
        !useSiteQuotaOnce &&
        !_retryAfterRestore &&
        isVerifiedFirebaseSession() &&
        typeof window !== 'undefined' &&
        window.CS2Firebase?.getState?.()?.byokVault?.ct
      ) {
        const restored = await ensureByokRestoredFromVault({ force: true });
        if (restored) {
          streamStageLabel = '';
          activeAbortCtrl = null;
          return sendChatMessage(rawText, { useSiteQuotaOnce: false }, true);
        }
      }
      if (streamError.quota) setQuota(streamError.quota);
      if (streamError.byokError) {
        setByokRecovery({
          byokError: true,
          code: streamError.code || '',
          message: streamError.error || '',
          byokRecovery: streamError.byokRecovery || null,
        });
      }
      setChatState({
        busy: false,
        error: String(streamError.error || t('chat.errorGeneric', {}, 'Could not get a reply.')),
        errorCode: String(streamError.code || ''),
        byokRecovery: streamError.byokRecovery || null,
      });
      return null;
    }

    if (!finalResult?.reply) {
      throw new Error(t('chat.errorGeneric', {}, 'Could not get a reply from the coach.'));
    }

    if (finalResult.quota) setQuota(finalResult.quota);
    const currentMsgs = getState().chat.messages;
    const goalSuggestions = Array.isArray(finalResult.goalSuggestions) ? finalResult.goalSuggestions : [];
    const rawProposedActions = Array.isArray(finalResult.proposedActions)
      ? finalResult.proposedActions
      : streamedActions;
    const navActions = normalizeClientCoachActions(rawProposedActions, { publicUser });
    const proposalActions = normalizeCoachProposalActions(rawProposedActions, {
      publicUser,
      lobbyMember: isLobbyMemberSession(),
    });
    const proposedActions = [...navActions, ...proposalActions].slice(0, 3);
    setChatState({
      busy: false,
      error: '',
      errorCode: '',
      byokRecovery: null,
      messages: [
        ...currentMsgs,
        {
          role: 'assistant',
          text: String(finalResult.reply),
          followUps: Array.isArray(finalResult.followUps) ? finalResult.followUps : [],
          goalSuggestions,
          proposedActions,
          actionStates: {},
          selectedGoalIds: [],
          savedGoalIds: [],
          savingGoals: false,
          at: finalResult.generatedAt || new Date().toISOString(),
        },
      ],
    });
    return finalResult;
  } catch (err) {
    if (err?.name === 'AbortError') return null;
    setChatState({
      busy: false,
      error: err?.message || t('chat.errorGeneric', {}, 'Could not get a reply from the coach.'),
    });
    return null;
  } finally {
    streamStageLabel = '';
    activeAbortCtrl = null;
  }
}

export function openChatWithPrompt(input = {}) {
  const opts = typeof input === 'string' ? { prompt: input } : (input && typeof input === 'object' ? input : {});
  const { prompt = '', radarFocus = undefined, context = undefined, coachSceneContext = undefined, incidentFrame = undefined } = opts;
  const patch = { open: true };
  if (radarFocus !== undefined) patch.radarFocus = radarFocus;
  if (context !== undefined) patch.context = context;
  if (coachSceneContext !== undefined) {
    patch.coachSceneContext = coachSceneContext
      ? sanitizeCoachSceneContext(coachSceneContext, { defaultLocale: getLocale() })
      : null;
  }
  if (incidentFrame !== undefined) {
    pendingIncidentFrame = (incidentFrame && typeof incidentFrame === 'object' && !Array.isArray(incidentFrame))
      ? incidentFrame
      : null;
  } else if (coachSceneContext !== undefined) {
    pendingIncidentFrame = null;
  }
  setChatState(patch);
  if (prompt) {
    void sendChatMessage(prompt);
  }
}

export function mountChatWidget(initialCtx = {}) {
  if (typeof document === 'undefined') return { update: () => {}, destroy: () => {} };
  const root = document.getElementById('ai-chat-root');
  if (!root) return { update: () => {}, destroy: () => {} };
  if (mountedCtrl) {
    mountedCtrl.update(initialCtx);
    return mountedCtrl;
  }

  let chatScrollLocked = false;
  const syncChatScrollLock = (isOpen) => {
    if (isOpen && !chatScrollLocked) {
      chatScrollLocked = true;
      lockBodyScroll();
    } else if (!isOpen && chatScrollLocked) {
      chatScrollLocked = false;
      unlockBodyScroll();
    }
  };

  const render = () => {
    const snap = getState();
    const isOpen = Boolean(snap?.chat?.open);
    syncChatScrollLock(isOpen);
    root.innerHTML = renderChatWidgetHtml(snap, {
      isExpanded: expanded,
      stageLabel: streamStageLabel,
      locale: getLocale(),
    });
    const scrollEl = root.querySelector('[data-chat-scroll]');
    if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
  };

  const onClick = (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const styleBtn = target.closest('[data-chat-style]');
    if (styleBtn) {
      const nextStyle = String(styleBtn.getAttribute('data-chat-style') || '').toLowerCase();
      if (nextStyle === 'concise' || nextStyle === 'balanced' || nextStyle === 'deep') {
        setChatState({ responseStyle: nextStyle });
      }
      return;
    }

    const promptBtn = target.closest('[data-chat-prompt]');
    if (promptBtn) {
      const prompt = promptBtn.getAttribute('data-chat-prompt') || '';
      void sendChatMessage(prompt);
      return;
    }

    const navActBtn = target.closest('[data-coach-nav-action-id]');
    if (navActBtn) {
      const actId = String(navActBtn.getAttribute('data-coach-nav-action-id') || '').trim();
      if (actId) {
        const snap = getState();
        const publicUser = isPublicUserSession();
        const allMsgs = Array.isArray(snap?.chat?.messages) ? snap.chat.messages : [];
        let foundAction = null;
        for (let i = allMsgs.length - 1; i >= 0 && !foundAction; i--) {
          const list = normalizeClientCoachActions(allMsgs[i]?.proposedActions, { publicUser });
          foundAction = list.find((a) => a.id === actId) || null;
        }
        if (foundAction) {
          const lobbyMember = Boolean(!publicUser && isLobbyMemberSession());
          const sceneSource = snap?.chat?.coachSceneContext?.source_page || '';
          let urlTab = '';
          try {
            urlTab = new URLSearchParams(window.location?.search || '').get('tab') || '';
          } catch {}
          const fromMistakes =
            foundAction.toolName === 'open_radar_replay' &&
            (sceneSource === 'match_mistakes' || urlTab === 'mistakes');
          executeCoachNavAction(foundAction, {
            router: typeof window !== 'undefined' ? window.CS2Router : null,
            closeChatPanel:
              foundAction.toolName === 'open_radar_replay' ||
              foundAction.toolName === 'highlight_mistake_evidence',
            matches: Array.isArray(snap?.matches) ? snap.matches : [],
            clubMatches: lobbyMember && Array.isArray(snap?.clubMatches) ? snap.clubMatches : [],
            publicUser,
            lobbyMember,
            returnTab: fromMistakes ? 'mistakes' : '',
            locale: getLocale(),
          });
        }
      }
      return;
    }

    const cmpOpenBtn = target.closest('[data-coach-compare-open]');
    if (cmpOpenBtn) {
      const snap = getState();
      const publicUser = isPublicUserSession();
      const lobbyMember = Boolean(!publicUser && isLobbyMemberSession());
      const rawId = cmpOpenBtn.getAttribute('data-coach-compare-open') || '';
      openCompareMatchById(rawId, {
        router: typeof window !== 'undefined' ? window.CS2Router : null,
        closeChatPanel: true,
        matches: Array.isArray(snap?.matches) ? snap.matches : [],
        clubMatches: lobbyMember && Array.isArray(snap?.clubMatches) ? snap.clubMatches : [],
        publicUser,
        lobbyMember,
        locale: getLocale(),
      });
      return;
    }

    const propConfirmBtn = target.closest('[data-coach-proposal-confirm]');
    if (propConfirmBtn) {
      const actId = String(propConfirmBtn.getAttribute('data-coach-proposal-confirm') || '').trim();
      const rawMsgIdx = propConfirmBtn.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      const publicUser = isPublicUserSession();
      const lobbyMember = isLobbyMemberSession();
      const found = findProposalActionById(getState().chat?.messages || [], actId, {
        msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
        publicUser,
        lobbyMember,
      });
      if (found) {
        const ui = found.uiState || {};
        if (ui.status === 'saving' || ui.status === 'saved' || ui.status === 'dismissed') return;
        const selectedTodoIdx =
          found.action.toolName === 'propose_practice_todos'
            ? (Array.isArray(ui.selectedIdx)
                ? ui.selectedIdx
                : found.action.args.items.map((_, i) => i))
            : null;
        void executeCoachProposalConfirmation(found.action, {
          msgIdx: found.msgIdx,
          publicUser,
          lobbyMember,
          selectedTodoIdx,
          locale: getLocale(),
        });
      }
      return;
    }

    const stratViewBtn = target.closest('[data-coach-strat-view]');
    if (stratViewBtn) {
      const actId = String(stratViewBtn.getAttribute('data-coach-strat-act') || '').trim();
      const viewMode = String(stratViewBtn.getAttribute('data-coach-strat-view') || '').trim().toLowerCase();
      const rawMsgIdx = stratViewBtn.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      if (actId && ['overlay', 'before', 'after'].includes(viewMode)) {
        const found = findProposalActionById(getState().chat?.messages || [], actId, {
          msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
          publicUser: isPublicUserSession(),
          lobbyMember: isLobbyMemberSession(),
        });
        if (found) {
          patchChatProposalActionState(found.msgIdx, found.action.id, { compareMode: viewMode });
        }
      }
      return;
    }

    const propBoardBtn = target.closest('[data-coach-proposal-open-board]');
    if (propBoardBtn) {
      const actId = String(propBoardBtn.getAttribute('data-coach-proposal-open-board') || '').trim();
      const rawMsgIdx = propBoardBtn.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      const publicUser = isPublicUserSession();
      const lobbyMember = isLobbyMemberSession();
      const found = findProposalActionById(getState().chat?.messages || [], actId, {
        msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
        publicUser,
        lobbyMember,
      });
      if (found) {
        openCoachStratDiagramOnBoard(found.action, {
          router: typeof window !== 'undefined' ? window.CS2Router : null,
          publicUser,
          lobbyMember,
          closeChatPanel: true,
          compareMode: found.uiState?.compareMode || '',
        });
      }
      return;
    }

    const propDismissBtn = target.closest('[data-coach-proposal-dismiss]');
    if (propDismissBtn) {
      const actId = String(propDismissBtn.getAttribute('data-coach-proposal-dismiss') || '').trim();
      const rawMsgIdx = propDismissBtn.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      const found = findProposalActionById(getState().chat?.messages || [], actId, {
        msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
        publicUser: isPublicUserSession(),
        lobbyMember: isLobbyMemberSession(),
      });
      if (found && found.uiState?.status !== 'saved' && found.uiState?.status !== 'saving') {
        patchChatProposalActionState(found.msgIdx, found.action.id, { status: 'dismissed', error: '' });
      }
      return;
    }

    const actionBtn = target.closest('[data-chat-action]');
    if (!actionBtn) return;
    const action = actionBtn.getAttribute('data-chat-action');

    if (action === 'toggle') {
      setChatState({ open: !getState().chat.open });
    } else if (action === 'close') {
      setChatState({ open: false });
    } else if (action === 'expand') {
      expanded = !expanded;
      render();
    } else if (action === 'clear') {
      clearChatHistory();
    } else if (action === 'clear-radar') {
      const curScene = getState().chat?.coachSceneContext;
      setChatRadarFocus(null);
      if (curScene?.source_page === 'radar_overview') {
        setChatCoachSceneContext(null);
      }
    } else if (action === 'retry-site-quota' && lastPromptForRetry) {
      void sendChatMessage(lastPromptForRetry, { useSiteQuotaOnce: true });
    } else if (action === 'save-goals') {
      const msgIdx = Number(actionBtn.getAttribute('data-msg-idx'));
      const msgs = [...getState().chat.messages];
      const msg = msgs[msgIdx];
      if (!msg || !Array.isArray(msg.goalSuggestions) || msg.savingGoals) return;
      const selectedSet = new Set(Array.isArray(msg.selectedGoalIds) ? msg.selectedGoalIds : []);
      const savedSet = new Set(Array.isArray(msg.savedGoalIds) ? msg.savedGoalIds : []);
      const toSave = msg.goalSuggestions.filter((g) => selectedSet.has(g.id) && !savedSet.has(g.id));
      if (!toSave.length) return;

      msgs[msgIdx] = { ...msg, savingGoals: true };
      setChatState({ messages: msgs });

      const publicUser = isPublicUserSession();
      const payloads = toSave.map((g, i) => ({
        id: `goal_ai_${Date.now().toString(36)}_${i}`,
        text: g.text,
        metricKey: g.metricKey || 'custom',
        baselineValue: g.metricKey === 'custom' ? null : (g.baselineValue ?? null),
        targetValue: g.metricKey === 'custom' ? null : (g.targetValue ?? null),
        source: publicUser ? 'personal' : (g.source || 'personal'),
      }));

      void (async () => {
        try {
          const res = await rpc('playerSaveGoal', { goals: payloads, mode: 'append' });
          const updatedGoals = Array.isArray(res?.goals) ? res.goals : payloads;
          setActiveGoals(updatedGoals);
          if (getDriveAccessToken()) {
            void saveDriveGoals(updatedGoals).catch(() => {});
          }
          if (isVerifiedFirebaseSession() && typeof window.CS2Firebase?.saveUserGoal === 'function') {
            for (const item of payloads) {
              void window.CS2Firebase.saveUserGoal(item).catch(() => {});
            }
          }
          const latestMsgs = [...getState().chat.messages];
          if (latestMsgs[msgIdx]) {
            const nextSaved = new Set(Array.isArray(latestMsgs[msgIdx].savedGoalIds) ? latestMsgs[msgIdx].savedGoalIds : []);
            toSave.forEach((g) => nextSaved.add(g.id));
            latestMsgs[msgIdx] = {
              ...latestMsgs[msgIdx],
              savingGoals: false,
              savedGoalIds: [...nextSaved],
            };
            setChatState({ messages: latestMsgs });
          }
          toast(
            t(
              'goal.chatSavedToast',
              { count: fmtDigits(toSave.length) },
              `${toSave.length} goal(s) saved to your dashboard.`
            ),
            'ok'
          );
        } catch (err) {
          const latestMsgs = [...getState().chat.messages];
          if (latestMsgs[msgIdx]) {
            latestMsgs[msgIdx] = { ...latestMsgs[msgIdx], savingGoals: false };
            setChatState({ messages: latestMsgs });
          }
          toast(err?.message || t('goal.modalErrSave', {}, 'Could not save the goal.'), 'danger');
        }
      })();
    }
  };

  const onChange = (ev) => {
    const todoChk = ev.target?.closest?.('[data-coach-todo-toggle]');
    if (todoChk) {
      const actId = String(todoChk.getAttribute('data-coach-todo-toggle') || '').trim();
      const itemIdx = Number(todoChk.getAttribute('data-coach-todo-idx'));
      const rawMsgIdx = todoChk.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      if (!actId || !Number.isInteger(itemIdx) || itemIdx < 0) return;
      const found = findProposalActionById(getState().chat?.messages || [], actId, {
        msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
        publicUser: isPublicUserSession(),
        lobbyMember: isLobbyMemberSession(),
      });
      if (!found || found.action.toolName !== 'propose_practice_todos') return;
      const ui = found.uiState || {};
      if (ui.status === 'saved' || ui.status === 'saving' || ui.status === 'dismissed') return;
      const total = found.action.args.items.length;
      const base = Array.isArray(ui.selectedIdx)
        ? ui.selectedIdx
        : found.action.args.items.map((_, i) => i);
      const next = new Set(base.filter((n) => Number.isInteger(n) && n >= 0 && n < total));
      if (todoChk.checked) next.add(itemIdx);
      else next.delete(itemIdx);
      patchChatProposalActionState(found.msgIdx, found.action.id, {
        selectedIdx: [...next].sort((a, b) => a - b),
      });
      return;
    }

    const chk = ev.target?.closest?.('[data-chat-goal-toggle]');
    if (!chk) return;
    const goalId = chk.getAttribute('data-chat-goal-toggle') || '';
    const msgIdx = Number(chk.getAttribute('data-msg-idx'));
    const msgs = [...getState().chat.messages];
    const msg = msgs[msgIdx];
    if (!msg || !goalId) return;
    const nextSelected = new Set(Array.isArray(msg.selectedGoalIds) ? msg.selectedGoalIds : []);
    if (chk.checked) nextSelected.add(goalId);
    else nextSelected.delete(goalId);
    msgs[msgIdx] = { ...msg, selectedGoalIds: [...nextSelected] };
    setChatState({ messages: msgs });
  };

  const onSubmit = (ev) => {
    const form = ev.target?.closest?.('[data-chat-form]');
    if (!form) return;
    ev.preventDefault();
    const input = form.querySelector('input[name="chat-message"]');
    const val = String(input?.value || '').trim();
    if (!val) return;
    input.value = '';
    void sendChatMessage(val);
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && getState().chat.open) {
      setChatState({ open: false });
    }
  };

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onKeyDown);

  const unsub = subscribe(
    () => render(),
    ['chat', 'session', 'quota', 'byok', 'byokRecovery']
  );

  render();

  mountedCtrl = {
    render,
    update: (nextCtx) => {
      // Preserve open state, message history, radarFocus, and Drive tokens across route transitions.
      if (nextCtx?.route?.group === 'personal' && !getState().chat.context) {
        setChatState({ context: { dataSource: 'personal', scope: { mode: 'all' } } });
      }
      render();
    },
    destroy: () => {
      syncChatScrollLock(false);
      unsub();
      root.removeEventListener('click', onClick);
      root.removeEventListener('change', onChange);
      root.removeEventListener('submit', onSubmit);
      document.removeEventListener('keydown', onKeyDown);
      mountedCtrl = null;
    },
  };

  return mountedCtrl;
}
