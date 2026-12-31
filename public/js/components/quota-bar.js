/* CS2 Coach Daily UTC Quota Bar & Indicator Component (v2.0)
 * Renders compact header pill, inline single-bucket bar (chat/upload),
 * and full 3-bucket UTC quota overview card for /settings.
 * Never displays raw API keys or secrets.
 */
import { subscribe } from '../core/state.js';
import { esc, fmtDigits, fmtNum, getLocale, t } from '../core/ui.js';

export const QUOTA_KINDS = ['aiChats', 'aiAnalyses', 'demoParses'];

function toSafeInt(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function extractResetTimeUtc(quota) {
  const iso = String(quota?.resetAtUtc || '').trim();
  const match = iso.match(/T(\d{2}:\d{2})/);
  if (match) return match[1];
  return '00:00';
}

export function normalizeQuotaSnapshot(quota, byok = null) {
  const q = quota && typeof quota === 'object' ? quota : null;
  const byokActive = Boolean(byok?.enabled || q?.byokEnabled);
  const adminBypass = Boolean(q?.adminBypass);
  const resetTime = extractResetTimeUtc(q);

  const limits = {
    aiChats: toSafeInt(q?.limits?.aiChats, 25),
    aiAnalyses: toSafeInt(q?.limits?.aiAnalyses, 6),
    demoParses: toSafeInt(q?.limits?.demoParses, 4),
  };

  const used = {
    aiChats: toSafeInt(q?.used?.aiChats, 0),
    aiAnalyses: toSafeInt(q?.used?.aiAnalyses, 0),
    demoParses: toSafeInt(q?.used?.demoParses, 0),
  };

  const buckets = {};
  for (const kind of QUOTA_KINDS) {
    const isAi = kind === 'aiChats' || kind === 'aiAnalyses';
    const rawRem = q?.remaining?.[kind];
    const unlimited = Boolean(adminBypass || (isAi && byokActive) || rawRem === null);
    const limit = limits[kind];
    const count = used[kind];
    const remaining = unlimited
      ? null
      : Number.isFinite(Number(rawRem))
        ? Math.max(0, Math.floor(Number(rawRem)))
        : Math.max(0, limit - count);
    const pct = unlimited ? 0 : limit > 0 ? Math.min(100, Math.round((count / limit) * 100)) : 100;
    const exhausted = !unlimited && remaining === 0;
    const warn = !unlimited && !exhausted && limit > 0 && remaining <= Math.max(1, Math.floor(limit * 0.2));
    buckets[kind] = { kind, used: count, limit, remaining, unlimited, pct, exhausted, warn };
  }

  const bonusDemoParses = toSafeInt(q?.bonusDemoParses, 0);

  return {
    available: Boolean(q),
    byokActive,
    adminBypass,
    bonusDemoParses,
    resetTime,
    resetAtUtc: String(q?.resetAtUtc || ''),
    buckets,
  };
}

function getBucketLabel(kind) {
  if (kind === 'aiChats') return t('quota.aiChatsLabel', {}, 'AI Chat Messages');
  if (kind === 'aiAnalyses') return t('quota.aiAnalysesLabel', {}, 'AI Deep Analyses');
  return t('quota.demoParsesLabel', {}, 'Demo File Parses');
}

function formatBucketShort(bucket) {
  if (bucket.unlimited) return t('quota.unlimitedLabel', {}, 'Unlimited');
  return `${fmtNum(bucket.remaining)}/${fmtNum(bucket.limit)}`;
}

export function getQuotaSummaryText(quota, byok = null) {
  const snap = normalizeQuotaSnapshot(quota, byok);
  if (!snap.available) return '';
  return t(
    'quota.menuSummary',
    {
      chat: formatBucketShort(snap.buckets.aiChats),
      analysis: formatBucketShort(snap.buckets.aiAnalyses),
      demo: formatBucketShort(snap.buckets.demoParses),
    },
    `Today: Chat ${formatBucketShort(snap.buckets.aiChats)} · Analysis ${formatBucketShort(snap.buckets.aiAnalyses)} · Demo ${formatBucketShort(snap.buckets.demoParses)}`
  );
}

export function renderQuotaPillHtml(quota, byok = null, { href = '/settings' } = {}) {
  const snap = normalizeQuotaSnapshot(quota, byok);
  if (!snap.available && !snap.byokActive) return '';

  const isFa = getLocale() === 'fa';
  let mod = '';
  let text = '';
  let title = getQuotaSummaryText(quota, byok);

  if (snap.byokActive) {
    mod = ' quota-indicator--byok';
    text = 'BYOK ✓';
    if (!title) title = t('quota.byokActiveBadge', {}, 'BYOK Active');
  } else if (snap.adminBypass) {
    mod = ' quota-indicator--byok';
    text = t('quota.unlimitedLabel', {}, 'Unlimited');
  } else {
    const chat = snap.buckets.aiChats;
    if (chat.exhausted) mod = ' quota-indicator--limit';
    else if (chat.warn) mod = ' quota-indicator--warn';
    const remStr = fmtDigits(chat.remaining);
    const limStr = fmtDigits(chat.limit);
    text = isFa ? `AI: ${remStr}/${limStr}` : `AI: ${remStr}/${limStr}`;
  }

  return `<a class="quota-indicator${mod}" href="${esc(href)}" data-nav-link title="${esc(title)}" aria-label="${esc(title || text)}"><span class="dir-ltr">${esc(text)}</span></a>`;
}

export function renderQuotaBarHtml(
  quota,
  byok = null,
  { kind = 'demoParses', showSettingsLink = true, settingsHref = '/settings' } = {}
) {
  const safeKind = QUOTA_KINDS.includes(kind) ? kind : 'demoParses';
  const snap = normalizeQuotaSnapshot(quota, byok);
  const bucket = snap.buckets[safeKind];

  if (!snap.available && !snap.byokActive) {
    return '';
  }

  let label = '';
  let stateClass = '';
  const hasBonusDemo = safeKind === 'demoParses' && snap.bonusDemoParses > 0;
  const bonusInlineHtml = hasBonusDemo
    ? `<span class="quota-bonus-gold num" dir="ltr">+${esc(fmtNum(snap.bonusDemoParses))}</span>`
    : '';
  const bonusAriaText = hasBonusDemo ? `+${fmtNum(snap.bonusDemoParses)}` : '';
  if (bucket.unlimited) {
    label = `${getBucketLabel(safeKind)}: ${t('quota.unlimitedLabel', {}, 'Unlimited')}`;
    stateClass = 'quota-inline--ok';
  } else if (bucket.exhausted) {
    stateClass = hasBonusDemo ? 'quota-inline--ok' : 'quota-inline--limit';
    if (safeKind === 'aiChats') {
      label = t('quota.chatBarExhausted', { time: fmtDigits(snap.resetTime) }, `Daily chat limit reached (resets ${snap.resetTime} UTC)`);
    } else if (safeKind === 'demoParses') {
      label = t('quota.demoBarExhausted', { time: fmtDigits(snap.resetTime) }, `Daily demo parse limit reached (resets ${snap.resetTime} UTC)`);
    } else {
      label = `${getBucketLabel(safeKind)}: ${fmtNum(0)}/${fmtNum(bucket.limit)} · ${t('quota.resetLabel', { time: fmtDigits(snap.resetTime) }, `Resets: ${snap.resetTime} UTC`)}`;
    }
  } else {
    if (bucket.warn && !hasBonusDemo) stateClass = 'quota-inline--warn';
    if (safeKind === 'aiChats') {
      label = t(
        'quota.chatBarLabel',
        { rem: fmtNum(bucket.remaining), limit: fmtNum(bucket.limit) },
        `AI chats today: ${bucket.remaining}/${bucket.limit}`
      );
    } else if (safeKind === 'demoParses') {
      label = t(
        'quota.demoBarLabel',
        { rem: fmtNum(bucket.remaining), limit: fmtNum(bucket.limit) },
        `Demo parses today: ${bucket.remaining}/${bucket.limit}`
      );
    } else {
      label = `${getBucketLabel(safeKind)}: ${t(
        'quota.remainingShort',
        { rem: fmtNum(bucket.remaining), limit: fmtNum(bucket.limit) },
        `${bucket.remaining} of ${bucket.limit} left`
      )}`;
    }
  }

  const fillClass = bucket.unlimited
    ? 'quota-meter__fill--ok'
    : bucket.exhausted
      ? 'quota-meter__fill--danger'
      : bucket.warn
        ? 'quota-meter__fill--warn'
        : '';

  const linkHtml = showSettingsLink
    ? `<a class="quota-inline__link" href="${esc(settingsHref)}" data-nav-link>${esc(t('quota.exceededOpenSettings', {}, 'Quota & Settings'))}</a>`
    : '';

  const barPct = bucket.unlimited ? 100 : bucket.pct;

  return `
    <div class="quota-inline ${stateClass}" data-quota-kind="${esc(safeKind)}" role="status">
      <div class="quota-inline__top">
        <span class="quota-inline__label"${bonusAriaText ? ` aria-label="${esc(`${label} ${bonusAriaText}`)}"` : ''}>${esc(label)}${bonusInlineHtml}</span>
        <div class="quota-inline__meta">
          ${bucket.unlimited && snap.byokActive ? `<span class="status-label status-label--ok">${esc(t('quota.byokActiveBadge', {}, 'BYOK Active'))}</span>` : ''}
          ${linkHtml}
        </div>
      </div>
      <div class="quota-meter" aria-hidden="true">
        <div class="quota-meter__fill ${fillClass}" style="width:${barPct}%"></div>
      </div>
    </div>`;
}

export function renderQuotaCardHtml(quota, byok = null, { showByokHint = true } = {}) {
  const snap = normalizeQuotaSnapshot(quota, byok);
  const resetDisplay = fmtDigits(snap.resetTime);

  const isFa = getLocale() === 'fa';
  const bonusTitleFallback = isFa
    ? 'آپلودهای جایزه (بازرسی رویدادهای بازی)'
    : 'Bonus Demo Uploads (Event Audit)';
  const bonusHintFallback = isFa
    ? 'آپلودهای دائمی اضافه کسب‌شده از بازرسی دقیق رویدادهای بازی'
    : 'Permanent extra demo uploads earned from Match Event Audit';

  const rowsHtml = QUOTA_KINDS.map((kind) => {
    const b = snap.buckets[kind];
    const fillClass = b.unlimited
      ? 'quota-meter__fill--ok'
      : b.exhausted
        ? 'quota-meter__fill--danger'
        : b.warn
          ? 'quota-meter__fill--warn'
          : '';
    const valueText = b.unlimited
      ? t('quota.unlimitedLabel', {}, 'Unlimited')
      : t('quota.usedLine', { used: fmtNum(b.used), limit: fmtNum(b.limit) }, `${b.used} / ${b.limit}`);
    const remText = b.unlimited
      ? snap.byokActive && kind !== 'demoParses'
        ? t('quota.byokActiveBadge', {}, 'BYOK Active')
        : t('quota.unlimitedLabel', {}, 'Unlimited')
      : t('quota.remainingShort', { rem: fmtNum(b.remaining), limit: fmtNum(b.limit) }, `${b.remaining} of ${b.limit} left`);
    const widthPct = b.unlimited ? 100 : b.pct;

    return `
      <div class="quota-row" data-quota-bucket="${esc(kind)}">
        <div class="quota-row__head">
          <span class="quota-row__label">${esc(getBucketLabel(kind))}</span>
          <span class="quota-row__value num dir-ltr">${esc(valueText)}</span>
        </div>
        <div class="quota-meter" role="progressbar" aria-label="${esc(getBucketLabel(kind))}" aria-valuemin="0" aria-valuemax="${b.unlimited ? 100 : b.limit}" aria-valuenow="${b.unlimited ? 100 : b.used}">
          <div class="quota-meter__fill ${fillClass}" style="width:${widthPct}%"></div>
        </div>
        <div class="quota-row__foot">
          <span class="text-xs text-muted">${esc(remText)}</span>
        </div>
      </div>`;
  }).join('') + `
      <div class="quota-row quota-row--bonus" data-quota-bucket="bonusDemoParses">
        <div class="quota-row__head">
          <span class="quota-row__label">${esc(t('quota.bonusUploadsTitle', {}, bonusTitleFallback))}</span>
          <span class="quota-row__value num dir-ltr quota-bonus-gold">${esc(snap.bonusDemoParses > 0 ? `+${fmtNum(snap.bonusDemoParses)}` : fmtNum(0))}</span>
        </div>
        <div class="quota-row__foot">
          <span class="text-xs text-muted">${esc(t('quota.bonusUploadsHint', {}, bonusHintFallback))}</span>
        </div>
      </div>`;

  const byokBadge = snap.byokActive
    ? `<span class="status-label status-label--ok">${esc(t('quota.byokActiveBadge', {}, 'BYOK Active'))}</span>`
    : `<span class="status-label">${esc(t('quota.resetLabel', { time: resetDisplay }, `Resets: ${resetDisplay} UTC`))}</span>`;

  const hintHtml =
    showByokHint && !snap.byokActive
      ? `<p class="text-xs text-muted quota-card__hint">${esc(t('quota.byokHint', {}, 'Connect your personal Gemini API key (BYOK) below to lift daily AI limits.'))}</p>`
      : '';

  return `
    <section class="card quota-card" id="settings-quota-card" aria-label="${esc(t('quota.cardTitle', {}, 'Daily Usage Quota (UTC)'))}">
      <div class="card__header">
        <div>
          <h3 class="card__title">${esc(t('quota.cardTitle', {}, 'Daily Usage Quota (UTC)'))}</h3>
          <p class="card__desc">${esc(t('quota.cardSub', { time: resetDisplay }, `Free daily limits reset every day at ${resetDisplay} UTC.`))}</p>
        </div>
        ${byokBadge}
      </div>
      <div class="stack stack--sm quota-card__rows">
        ${rowsHtml}
      </div>
      ${hintHtml}
    </section>`;
}

export function mountQuotaBar(container, { mode = 'inline', kind = 'demoParses', showSettingsLink = true } = {}) {
  if (!container) return { update: () => {}, destroy: () => {} };

  const render = (quota, byok) => {
    container.innerHTML =
      mode === 'card'
        ? renderQuotaCardHtml(quota, byok)
        : mode === 'pill'
          ? renderQuotaPillHtml(quota, byok)
          : renderQuotaBarHtml(quota, byok, { kind, showSettingsLink });
  };

  const unsub = subscribe(
    (snap) => {
      render(snap.quota, snap.byok);
    },
    ['quota', 'byok']
  );

  return {
    update: render,
    destroy: () => unsub(),
  };
}
