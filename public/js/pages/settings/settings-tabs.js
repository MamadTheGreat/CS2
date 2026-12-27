/* MatchMind CS2 Settings — 5-Tab HTML Renderers & Draft Helpers
 * Pure rendering/draft layer extracted from /public/js/pages/settings.js.
 * Tabs: Profile & Rank | Google Drive | Auto-Sync (Steam & FACEIT) | Quota & BYOK | Club Link
 * Zero secrets, BYOK keys, sync auth codes, or OAuth tokens are ever stored in localStorage or sessionStorage.
 */
import {
  esc,
  fmtDate,
  fmtDigits,
  getLocale,
  t,
} from '../../core/ui.js';
import {
  ACTIVE_DUTY_MAPS,
  FACEIT_TIERS,
  PREMIER_TIERS,
  ROLES,
  resolveBenchmarkTierId,
} from '../../components/onboarding-modal.js';
import { renderQuotaCardHtml } from '../../components/quota-bar.js';
import { renderAutoSyncJobsHtml, renderDiscoveredMatchesPanelHtml } from '../../components/auto-sync-bar.js';

export const SETTINGS_TABS = ['profile', 'drive', 'sync', 'byok', 'lobby'];
export const STEAM_ID64_RE = /^7656119[0-9]{10}$/;

export function pickLabel(en, fa) {
  return getLocale() === 'fa' ? fa : en;
}

export function fmtDateTime(value) {
  if (!value) return '';
  return fmtDate(value, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function normalizeSettingsTab(raw) {
  const val = String(raw || '').trim().toLowerCase();
  if (SETTINGS_TABS.includes(val)) return val;
  if (val === 'autosync' || val === 'steam' || val === 'faceit' || val === 'match-sync' || val === 'sharecode') return 'sync';
  if (val === 'quota' || val === 'ai' || val === 'api') return 'byok';
  if (val === 'google' || val === 'storage' || val === 'cs2data') return 'drive';
  if (val === 'invite' || val === 'link') return 'lobby';
  return 'profile';
}

export function buildProfileDraft(profile = null, player = null) {
  const src = profile && typeof profile === 'object' ? profile : {};
  const rankSystem = ['premier', 'faceit', 'unranked'].includes(src.rankSystem) ? src.rankSystem : 'premier';
  const defaultLabel =
    rankSystem === 'faceit'
      ? FACEIT_TIERS[4].value
      : rankSystem === 'premier'
        ? PREMIER_TIERS[2].value
        : '';
  const rankLabel = String(src.rankLabel || defaultLabel);
  const rankTierId = String(src.rankTierId || resolveBenchmarkTierId(rankSystem, rankLabel));
  const mainRole = ROLES.includes(src.mainRole) ? src.mainRole : 'flex';
  const preferredMaps = Array.isArray(src.preferredMaps)
    ? [...new Set(src.preferredMaps.filter((m) => ACTIVE_DUTY_MAPS.includes(m)))].slice(0, 9)
    : [];
  const rawSteam = String(src.steamId64 || '').trim();
  const validSteam = STEAM_ID64_RE.test(rawSteam);

  return {
    displayName: String(player?.name || src.displayName || '').trim(),
    steamInput: rawSteam,
    steamId64: validSteam ? rawSteam : '',
    steamStatus: validSteam ? 'verified' : '',
    steamMsg: '',
    rankSystem,
    rankLabel,
    rankTierId,
    mainRole,
    preferredMaps,
  };
}

function getInitials(name, email) {
  const base = String(name || email || 'C').trim();
  const parts = base.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return base.slice(0, 2).toUpperCase();
}

export function renderNavHtml(activeTab, { byok, needPwChange, syncState }) {
  const syncMeta = syncState?.meta || {};
  const syncConnected = Boolean(syncMeta.hasAuthCode || syncMeta.hasShareCode || syncMeta.faceitLinked);
  const syncWarn = syncMeta.lastSyncStatus === 'auth_error' || syncMeta.lastSyncStatus === 'error';
  const items = [
    { id: 'profile', icon: '👤', label: pickLabel('Profile & Rank', 'پروفایل و رنک'), dot: needPwChange ? 'warn' : '' },
    { id: 'drive', icon: '🗂️', label: pickLabel('Google Drive', 'گوگل درایو'), dot: '' },
    {
      id: 'sync',
      icon: '🔄',
      label: pickLabel('Auto-Sync', 'همگام‌سازی خودکار'),
      dot: syncWarn ? 'warn' : syncConnected ? 'ok' : '',
    },
    {
      id: 'byok',
      icon: '🔑',
      label: pickLabel('Quota & BYOK', 'سهمیه و BYOK'),
      dot: byok?.lastErrorCode ? 'warn' : byok?.enabled ? 'ok' : '',
    },
    { id: 'lobby', icon: '🔗', label: pickLabel('Club Link', 'اتصال به کلاب'), dot: '' },
  ];

  return `
    <nav class="settings-nav" role="tablist" aria-label="${esc(pickLabel('Settings sections', 'بخش‌های تنظیمات'))}">
      ${items
        .map((item) => {
          const active = item.id === activeTab;
          const dotHtml =
            item.dot === 'warn'
              ? '<span class="settings-nav__dot settings-nav__dot--warn" aria-hidden="true"></span>'
              : item.dot === 'ok'
                ? '<span class="settings-nav__dot" aria-hidden="true"></span>'
                : '';
          return `
            <button
              type="button"
              role="tab"
              aria-selected="${active ? 'true' : 'false'}"
              class="settings-nav__btn${active ? ' is-active' : ''}"
              data-settings-tab="${esc(item.id)}"
            >
              <span class="settings-nav__btn-main">
                <span class="settings-nav__icon" aria-hidden="true">${item.icon}</span>
                <span>${esc(item.label)}</span>
              </span>
              ${dotHtml}
            </button>`;
        })
        .join('')}
    </nav>`;
}

export function renderTierSectionInnerHtml(profileDraft) {
  const tierOptions =
    profileDraft.rankSystem === 'premier'
      ? PREMIER_TIERS
      : profileDraft.rankSystem === 'faceit'
        ? FACEIT_TIERS
        : [];

  if (!tierOptions.length) {
    return `<p class="text-sm text-secondary">${esc(t('onboarding.rankTierUnrankedNote', {}, pickLabel('While unranked, benchmarks use a balanced mid-competitive baseline.', 'در حالت بدون رنک، معیارها بر پایهٔ سطح رقابتی میانه محاسبه می‌شوند.')))}</p>`;
  }
  return `
    <div class="field">
      <span class="field__label">${esc(t('onboarding.rankLevelLabel', {}, pickLabel('Current Rating or Level', 'رنک یا لول فعلی')))}</span>
      <div class="settings-chip-grid">
        ${tierOptions
          .map((opt) => {
            const active = profileDraft.rankLabel === opt.value || profileDraft.rankLabel === opt.labelKey;
            const label = t(`onboarding.${opt.labelKey}`, {}, opt.value);
            return `<button type="button" class="settings-chip${active ? ' is-active' : ''}" data-st-rank-label="${esc(opt.value)}" data-st-tier-id="${esc(opt.tierId)}" aria-pressed="${active ? 'true' : 'false'}"><span class="dir-ltr">${esc(label)}</span></button>`;
          })
          .join('')}
      </div>
    </div>`;
}

export function renderProfileTabHtml(ctx) {
  const { session, player, profileDraft, isMember, isFirebase, needPwChange, locale, busy } = ctx;
  const email = String(session?.user?.email || player?.email || '').trim();
  const displayName = String(player?.name || session?.user?.displayName || email || 'Player').trim();
  const avatarUrl = String(player?.image || session?.user?.avatarUrl || '').trim();
  const safeAvatar = /^https?:\/\//i.test(avatarUrl) || /^data:image\//i.test(avatarUrl) ? avatarUrl : '';

  const roleBadge = isMember
    ? `<span class="status-label status-label--ok">${esc(pickLabel('Official 5v5 Club Member', 'عضو رسمی کلاب ۵v۵'))}</span>`
    : `<span class="status-label">${esc(pickLabel('Personal Account', 'حساب شخصی'))}</span>`;

  const verifiedClubBadgeHtml = isMember
    ? `<span class="verified-club-badge" title="${esc(pickLabel('Official 5v5 Club Member', 'عضو رسمی کلاب ۵v۵'))}" aria-label="${esc(pickLabel('Official 5v5 Club Member', 'عضو رسمی کلاب ۵v۵'))}">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#1d9bf0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z"/>
          <path fill="#ffffff" d="M10.5 16.2l-3.7-3.7 1.4-1.4 2.3 2.3 5.3-5.3 1.4 1.4-6.7 6.7z"/>
        </svg>
      </span>`
    : '';

  const avatarCls = `settings-avatar${isMember ? ' settings-avatar--club' : ''}`;
  const avatarHtml = safeAvatar
    ? `<img class="${avatarCls}" src="${esc(safeAvatar)}" alt="${esc(displayName)}" referrerpolicy="no-referrer">`
    : `<div class="${avatarCls}" aria-hidden="true">${esc(getInitials(displayName, email))}</div>`;

  const tierGridHtml = `<div id="st-tier-section">${renderTierSectionInnerHtml(profileDraft)}</div>`;

  const rolesHtml = ROLES.map((role) => {
    const active = profileDraft.mainRole === role;
    return `
      <button type="button" class="settings-role-card${active ? ' is-active' : ''}" data-st-role="${esc(role)}" aria-pressed="${active ? 'true' : 'false'}">
        <span class="settings-role-card__name">${esc(t(`onboarding.role_${role}`, {}, role))}</span>
        <span class="settings-role-card__desc">${esc(t(`onboarding.role_${role}_desc`, {}, ''))}</span>
      </button>`;
  }).join('');

  const mapsHtml = ACTIVE_DUTY_MAPS.map((mapName) => {
    const active = profileDraft.preferredMaps.includes(mapName);
    return `<button type="button" class="settings-chip${active ? ' is-active' : ''}" data-st-map="${esc(mapName)}" aria-pressed="${active ? 'true' : 'false'}"><span class="dir-ltr">${esc(mapName)}</span></button>`;
  }).join('');

  const steamMsgCls =
    profileDraft.steamStatus === 'verified'
      ? 'text-success'
      : profileDraft.steamStatus === 'error'
        ? 'text-danger'
        : 'text-muted';

  const canSaveCalibration = isFirebase;
  const showPasswordCard = session?.authType === 'lobby' || needPwChange;

  const passwordCardHtml = showPasswordCard
    ? `
      <section class="settings-card" id="settings-password-card">
        <div class="settings-card__head">
          <div>
            <h2 class="settings-card__title">${esc(pickLabel('Change Password', 'تغییر رمز عبور'))}</h2>
            <p class="settings-card__desc">${esc(
              needPwChange
                ? pickLabel('Please replace your temporary password before continuing.', 'لطفاً پیش از ادامه رمز عبور موقت خود را تغییر دهید.')
                : pickLabel('Update your legacy account password.', 'رمز عبور حساب خود را به‌روزرسانی کنید.')
            )}</p>
          </div>
          ${needPwChange ? `<span class="status-label status-label--danger">${esc(pickLabel('Required', 'الزامی'))}</span>` : ''}
        </div>
        <form class="stack stack--sm" id="st-password-form" autocomplete="off">
          <div class="settings-grid-3">
            <div class="field">
              <label class="field__label" for="st-pw-current">${esc(pickLabel('Current Password', 'رمز فعلی'))}</label>
              <input class="input" id="st-pw-current" type="password" autocomplete="current-password" required>
            </div>
            <div class="field">
              <label class="field__label" for="st-pw-new">${esc(pickLabel('New Password', 'رمز جدید'))}</label>
              <input class="input" id="st-pw-new" type="password" autocomplete="new-password" minlength="4" maxlength="128" required>
            </div>
            <div class="field">
              <label class="field__label" for="st-pw-confirm">${esc(pickLabel('Confirm Password', 'تکرار رمز جدید'))}</label>
              <input class="input" id="st-pw-confirm" type="password" autocomplete="new-password" minlength="4" maxlength="128" required>
            </div>
          </div>
          <div class="settings-row">
            <button type="submit" class="btn btn--primary btn--sm" ${busy.password ? 'disabled' : ''}>
              ${esc(busy.password ? pickLabel('Saving...', 'در حال ذخیره...') : pickLabel('Update Password', 'ثبت رمز جدید'))}
            </button>
          </div>
        </form>
      </section>`
    : '';

  const lobbyNameCardHtml = isMember
    ? `
      <section class="settings-card">
        <div class="settings-card__head">
          <div>
            <h2 class="settings-card__title">${esc(pickLabel('Display Name', 'نام نمایشی'))}</h2>
            <p class="settings-card__desc">${esc(pickLabel('Update the player name shown in your workspace.', 'نام بازیکن نمایش‌داده‌شده در فضای کاری را ویرایش کنید.'))}</p>
          </div>
        </div>
        <div class="settings-input-row">
          <input class="input" id="st-display-name" type="text" maxlength="60" value="${esc(profileDraft.displayName)}" placeholder="${esc(pickLabel('Player name', 'نام بازیکن'))}">
          <button type="button" class="btn btn--outline" data-st-action="save-name" ${busy.name ? 'disabled' : ''}>
            ${esc(busy.name ? pickLabel('Saving...', 'در حال ذخیره...') : pickLabel('Save Name', 'ذخیره نام'))}
          </button>
        </div>
      </section>`
    : '';

  const renderSteamProfileCard = () => {
    if (!profileDraft.steamId64 || ctx.editingSteam) return '';
    if (ctx.steamProfileLoading && !ctx.steamProfile) {
      return `<div class="st-steam-profile"><p class="text-xs text-muted">${esc(pickLabel('Loading public Steam profile...', 'در حال دریافت اطلاعات عمومی پروفایل استیم...'))}</p></div>`;
    }
    if (ctx.steamProfileError && !ctx.steamProfile) {
      return `<div class="st-steam-profile">
        <div class="settings-row settings-row--between" style="gap:8px;flex-wrap:wrap">
          <span class="text-xs text-muted">${esc(ctx.steamProfileError)}</span>
          <button type="button" class="btn btn--ghost btn--sm" data-st-action="refresh-steam-profile">${esc(pickLabel('Retry', 'تلاش مجدد'))}</button>
        </div>
      </div>`;
    }
    const sp = ctx.steamProfile;
    if (!sp) return '';
    const safeSpAvatar = /^https:\/\//i.test(String(sp.avatarUrl || '')) ? String(sp.avatarUrl) : '';
    const safeSpUrl = /^https:\/\/steamcommunity\.com\/profiles\/7656119[0-9]{10}$/i.test(String(sp.profileUrl || ''))
      ? String(sp.profileUrl)
      : `https://steamcommunity.com/profiles/${encodeURIComponent(profileDraft.steamId64)}`;
    const privacyText = sp.isPublic
      ? pickLabel('Public Profile', 'پروفایل عمومی')
      : pickLabel('Private Profile', 'پروفایل خصوصی');
    const onlineText =
      sp.onlineState === 'in-game'
        ? pickLabel('In-Game', 'در حال بازی')
        : sp.onlineState === 'online'
          ? pickLabel('Online', 'آنلاین')
          : pickLabel('Offline', 'آفلاین');
    const stats = [];
    if (sp.steamLevel !== null && sp.steamLevel !== undefined) {
      stats.push([pickLabel('Steam Level', 'سطح استیم'), fmtDigits(sp.steamLevel)]);
    }
    if (sp.cs2HoursTotal !== null && sp.cs2HoursTotal !== undefined) {
      stats.push([pickLabel('CS2 Total Hours', 'ساعت کل CS2'), `${fmtDigits(sp.cs2HoursTotal)} h`]);
    }
    if (sp.cs2Hours2Wk !== null && sp.cs2Hours2Wk !== undefined) {
      stats.push([pickLabel('CS2 (2 Weeks)', 'CS2 (۲ هفته اخیر)'), `${fmtDigits(sp.cs2Hours2Wk)} h`]);
    } else if (sp.hoursPlayed2Wk !== null && sp.hoursPlayed2Wk !== undefined) {
      stats.push([pickLabel('Recent (2 Weeks)', 'بازی اخیر (۲ هفته)'), `${fmtDigits(sp.hoursPlayed2Wk)} h`]);
    }
    if (sp.memberSince) {
      stats.push([pickLabel('Member Since', 'تاریخ عضویت'), sp.memberSince]);
    }
    if (sp.location) {
      stats.push([pickLabel('Location', 'موقعیت'), sp.location]);
    }
    stats.push([
      pickLabel('VAC Status', 'وضعیت VAC'),
      sp.vacBanned ? pickLabel('Banned', 'بن شده') : pickLabel('Clean', 'سالم'),
    ]);
    if (sp.tradeBanState && sp.tradeBanState.toLowerCase() !== 'none') {
      stats.push([pickLabel('Trade Status', 'وضعیت ترید'), sp.tradeBanState]);
    }
    return `
      <div class="st-steam-profile" id="st-steam-public-card">
        <div class="st-steam-profile__head">
          <div class="st-steam-profile__id">
            ${safeSpAvatar ? `<img class="st-steam-profile__avatar" src="${esc(safeSpAvatar)}" alt="${esc(sp.personaName || 'Steam')}" referrerpolicy="no-referrer">` : ''}
            <div class="st-steam-profile__meta">
              <strong class="st-steam-profile__name dir-ltr">${esc(sp.personaName || profileDraft.steamId64)}</strong>
              <div class="st-steam-profile__badges">
                <span class="badge ${sp.isPublic ? 'badge--success' : 'badge--muted'}">${esc(privacyText)}</span>
                <span class="badge ${sp.onlineState === 'in-game' ? 'badge--accent' : sp.onlineState === 'online' ? 'badge--success' : 'badge--muted'}">${esc(onlineText)}</span>
              </div>
            </div>
          </div>
          <div class="settings-row" style="gap:6px;flex-wrap:wrap">
            <button type="button" class="btn btn--ghost btn--sm" data-st-action="refresh-steam-profile" ${ctx.steamProfileLoading ? 'disabled' : ''}>
              ${esc(ctx.steamProfileLoading ? pickLabel('Refreshing...', 'به‌روزرسانی...') : pickLabel('Refresh', 'به‌روزرسانی'))}
            </button>
            <a class="btn btn--outline btn--sm" href="${esc(safeSpUrl)}" target="_blank" rel="noopener noreferrer">${esc(pickLabel('Steam Profile', 'صفحه استیم'))}</a>
          </div>
        </div>
        ${
          !sp.isPublic
            ? `<div class="st-steam-profile__notice" role="status">
                ${esc(
                  pickLabel(
                    'Your Steam profile is not public, so profile details cannot be loaded. Please update your Steam privacy settings and set your profile to Public.',
                    'پروفایل شما پابلیک نیست و نمیشه اطلاعات رو گرفت، وضعیت پروفایل خود را آپدیت و پابلیک کنید.'
                  )
                )}
              </div>`
            : ''
        }
        ${
          stats.length
            ? `<div class="st-steam-profile__grid">
                ${stats
                  .map(
                    ([lbl, val]) => `<div class="st-steam-stat"><span class="st-steam-stat__lbl">${esc(lbl)}</span><strong class="st-steam-stat__val dir-ltr">${esc(val)}</strong></div>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        ${!sp.isPublic ? `<p class="text-2xs text-muted">${esc(pickLabel('Some details (CS2 hours, join date) are hidden because this Steam profile is private.', 'برخی اطلاعات مانند ساعت بازی CS2 و تاریخ عضویت به دلیل خصوصی بودن پروفایل استیم نمایش داده نمی‌شوند.'))}</p>` : ''}
      </div>`;
  };

  return `
    ${passwordCardHtml}

    <section class="settings-card">
      <div class="settings-identity">
        <div class="settings-identity__info">
          ${avatarHtml}
          <div>
            <h2 class="settings-identity__name">${esc(displayName)}${verifiedClubBadgeHtml}</h2>
            ${email ? `<p class="settings-identity__email dir-ltr">${esc(email)}</p>` : ''}
            <div class="settings-row" style="margin-top:6px;">
              ${roleBadge}
            </div>
          </div>
        </div>
        <button type="button" class="btn btn--ghost btn--sm" data-st-action="logout">
          ${esc(pickLabel('Sign Out', 'خروج از حساب'))}
        </button>
      </div>
    </section>

    ${lobbyNameCardHtml}

    <section class="settings-card" id="settings-steam-card">
      <div class="settings-card__head">
        <div>
          <h2 class="settings-card__title">${esc(pickLabel('CS2 Calibration & Steam Identity', 'کالیبراسیون CS2 و شناسه استیم'))}</h2>
          <p class="settings-card__desc">${esc(pickLabel('Used to match your player in uploaded demos and tailor rank benchmarks and AI coaching.', 'برای تشخیص خودکار شما در دموهای آپلودشده و شخصی‌سازی معیار رنک و مربی هوشمند استفاده می‌شود.'))}</p>
        </div>
      </div>

      <div class="field">
        <label class="field__label" for="st-steam-input">${esc(t('onboarding.steamLabel', {}, pickLabel('SteamID64 or Steam Profile URL', 'SteamID64 یا لینک پروفایل استیم')))}</label>
        ${
          profileDraft.steamId64 && !ctx.editingSteam
            ? `<div class="settings-row settings-row--between" id="st-steam-saved-box" style="padding:12px 14px;border:1px solid var(--border-subtle,rgba(255,255,255,.1));border-radius:var(--r-md,10px);background:var(--surface-2,rgba(255,255,255,.03));gap:12px;flex-wrap:wrap">
                <div class="stack stack--sm" style="gap:2px">
                  <span class="text-xs text-muted">${esc(pickLabel('Saved Steam ID', 'استیم آیدی ثبت‌شده'))}</span>
                  <strong class="dir-ltr num" id="st-steam-saved-val">${esc(profileDraft.steamId64)}</strong>
                </div>
                <div class="settings-row" style="gap:8px">
                  <button type="button" class="btn btn--outline btn--sm" data-st-action="edit-steam" ${busy.steam || busy.profile ? 'disabled' : ''}>
                    ${esc(pickLabel('Change Steam ID', 'تغییر استیم آیدی'))}
                  </button>
                  <button type="button" class="btn btn--danger btn--sm" data-st-action="remove-steam" ${busy.steam || busy.profile ? 'disabled' : ''}>
                    ${esc(pickLabel('Remove Steam ID', 'حذف استیم آیدی'))}
                  </button>
                </div>
              </div>`
            : `<div class="settings-input-row">
                <input class="input dir-ltr num" id="st-steam-input" type="text" value="${esc(profileDraft.steamInput)}" placeholder="76561198012345678 / steamcommunity.com/id/..." autocomplete="off">
                <button type="button" class="btn btn--outline" data-st-action="resolve-steam" ${busy.steam ? 'disabled' : ''}>
                  ${esc(busy.steam ? pickLabel('Checking...', 'در حال بررسی...') : pickLabel('Verify Link', 'بررسی لینک'))}
                </button>
                ${
                  ctx.editingSteam && profileDraft.steamId64
                    ? `<button type="button" class="btn btn--ghost btn--sm" data-st-action="cancel-edit-steam">${esc(pickLabel('Cancel', 'انصراف'))}</button>`
                    : ''
                }
              </div>`
        }
        ${profileDraft.steamMsg ? `<p class="text-xs ${steamMsgCls}" id="st-steam-msg">${esc(profileDraft.steamMsg)}</p>` : !profileDraft.steamId64 || ctx.editingSteam ? `<p class="field__hint">${esc(pickLabel('Optional — paste a 17-digit SteamID64 starting with 7656119 or a Steam profile URL.', 'اختیاری — شناسهٔ ۱۷ رقمی SteamID64 یا لینک پروفایل استیم خود را وارد کنید.'))}</p>` : ''}
        ${(() => {
          const validId = STEAM_ID64_RE.test(String(profileDraft.steamId64 || '').trim())
            ? String(profileDraft.steamId64).trim()
            : '';
          const profileWebUrl = validId
            ? `https://steamcommunity.com/profiles/${validId}/`
            : 'https://steamcommunity.com/my/';
          const profileSteamAppUrl = `steam://openurl/${profileWebUrl}`;
          return `<div class="settings-row" style="gap:8px;flex-wrap:wrap;margin-top:8px" id="st-steam-quick-links">
            <a class="btn btn--outline btn--sm" href="${esc(profileSteamAppUrl)}">${esc(pickLabel('Open in Steam App (Desktop)', 'باز کردن در برنامه استیم (دسکتاپ)'))}</a>
            <a class="btn btn--ghost btn--sm" href="${esc(profileWebUrl)}" target="_blank" rel="noopener noreferrer">${esc(pickLabel('Open Steam Profile (Mobile / Web)', 'صفحه پروفایل استیم (موبایل / وب)'))}</a>
          </div>
          ${!validId || ctx.editingSteam ? `<p class="field__hint" style="margin-top:4px">${esc(pickLabel('In Steam, copy your profile URL (steamcommunity.com/profiles/7656119...) and paste it above.', 'در صفحه استیم، لینک پروفایل خود (steamcommunity.com/profiles/7656119...) را کپی و در کادر بالا وارد کنید.'))}</p>` : ''}`;
        })()}
        ${renderSteamProfileCard()}
      </div>

      <hr class="settings-divider">

      <div class="field">
        <span class="field__label">${esc(t('onboarding.rankSystemLabel', {}, pickLabel('Rank System', 'سیستم رنک')))}</span>
        <div class="segmented" role="group">
          <button type="button" class="filter-btn${profileDraft.rankSystem === 'premier' ? ' is-active' : ''}" data-st-rank-sys="premier" aria-pressed="${profileDraft.rankSystem === 'premier' ? 'true' : 'false'}">Premier</button>
          <button type="button" class="filter-btn${profileDraft.rankSystem === 'faceit' ? ' is-active' : ''}" data-st-rank-sys="faceit" aria-pressed="${profileDraft.rankSystem === 'faceit' ? 'true' : 'false'}">FACEIT</button>
          <button type="button" class="filter-btn${profileDraft.rankSystem === 'unranked' ? ' is-active' : ''}" data-st-rank-sys="unranked" aria-pressed="${profileDraft.rankSystem === 'unranked' ? 'true' : 'false'}">${esc(pickLabel('Unranked', 'بدون رنک'))}</button>
        </div>
      </div>

      ${tierGridHtml}

      <div class="field">
        <span class="field__label">${esc(t('onboarding.roleLabel', {}, pickLabel('Main Role', 'نقش اصلی')))}</span>
        <div class="settings-role-grid">${rolesHtml}</div>
      </div>

      <div class="field">
        <span class="field__label" id="st-maps-count">${esc(pickLabel(`Preferred Maps (${profileDraft.preferredMaps.length} / 9)`, `مپ‌های محبوب (${fmtDigits(profileDraft.preferredMaps.length)} / ۹)`))}</span>
        <div class="settings-chip-grid">${mapsHtml}</div>
      </div>

      <div class="settings-row settings-row--between">
        <span class="text-xs text-muted">${esc(
          canSaveCalibration
            ? pickLabel('Changes save automatically to your personal profile.', 'هر تغییری به‌صورت خودکار و آنی در پروفایل شما ذخیره می‌شود.')
            : pickLabel('Sign in with Google to persist calibration across devices.', 'برای ذخیرهٔ دائمی کالیبراسیون روی همهٔ دستگاه‌ها، با گوگل وارد شوید.')
        )}</span>
        <span class="text-xs text-muted" id="st-autosave-status" role="status" aria-live="polite">${
          ctx.autoSaveText
            ? esc(ctx.autoSaveText)
            : canSaveCalibration
              ? esc(pickLabel('Auto-save enabled', 'ذخیرهٔ خودکار فعال است'))
              : ''
        }</span>
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-card__head">
        <div>
          <h2 class="settings-card__title">${esc(pickLabel('Interface Language', 'زبان رابط کاربری'))}</h2>
          <p class="settings-card__desc">${esc(pickLabel('Switch direction and copy instantly between English (LTR) and Persian (RTL).', 'تغییر آنی زبان و جهت چیدمان بین انگلیسی (LTR) و فارسی (RTL).'))}</p>
        </div>
      </div>
      <div class="segmented" role="group" aria-label="${esc(pickLabel('Language', 'زبان'))}">
        <button type="button" class="filter-btn${locale === 'en' ? ' is-active' : ''}" data-st-locale="en" aria-pressed="${locale === 'en' ? 'true' : 'false'}">English (LTR)</button>
        <button type="button" class="filter-btn${locale === 'fa' ? ' is-active' : ''}" data-st-locale="fa" aria-pressed="${locale === 'fa' ? 'true' : 'false'}">فارسی (RTL)</button>
      </div>
    </section>

    <section class="settings-card settings-card--danger" id="settings-delete-account-card">
      <div class="settings-card__head">
        <div>
          <h2 class="settings-card__title">${esc(pickLabel('Delete Account', 'حذف حساب کاربری'))}</h2>
          <p class="settings-card__desc">${esc(
            pickLabel(
              'Permanently deletes your account and all data saved in Admin Google Drive and your personal Google Drive (CS2 Data). This action is irreversible — once deleted, your account and match data cannot be recovered.',
              'با حذف حساب کاربری، کلیه اطلاعات ثبت‌شده از شما روی گوگل درایو ادمین و پوشهٔ شخصی CS2 Data در گوگل درایو خودتان به‌صورت دائمی پاک می‌شود و هیچ اطلاعاتی باقی نمی‌ماند. امکان بازیابی حساب و داده‌های قبلی وجود ندارد.'
            )
          )}</p>
        </div>
      </div>
      <div class="settings-row">
        <button type="button" class="btn btn--danger btn--sm" data-st-action="delete-account" ${ctx.busy?.deleteAccount ? 'disabled' : ''}>
          ${esc(
            ctx.busy?.deleteAccount
              ? pickLabel('Deleting account...', 'در حال حذف حساب و اطلاعات...')
              : pickLabel('Delete Account Permanently', 'حذف دائمی حساب کاربری')
          )}
        </button>
      </div>
    </section>`;
}

export function renderDriveTabHtml(ctx) {
  const { drive, userVault, isMember, busy } = ctx;
  const auth = drive?.auth || {};
  const connected = Boolean(auth.hasToken);
  const email = String(auth.email || '').trim();
  const matchCount = Array.isArray(drive?.matches) ? drive.matches.length : 0;
  const syncedAt = drive?.lastSyncedAt ? fmtDateTime(drive.lastSyncedAt) : pickLabel('Not synced yet', 'هنوز همگام نشده');
  const activeFolderId = String(drive?.rootFolderId || userVault?.personalDriveFolderId || '').trim();
  const activeFolderName = String(
    drive?.rootFolderName || userVault?.personalDriveFolderName || (activeFolderId ? 'CS2 Data' : '')
  ).trim();
  const folderConflictCleared = Boolean(drive?.folderConflictCleared || userVault?.clubFolderConflict);

  const statusBadge = connected
    ? `<span class="status-label status-label--ok">${esc(pickLabel('Connected (RAM)', 'متصل (حافظهٔ موقت)'))}</span>`
    : `<span class="status-label status-label--warn">${esc(pickLabel('Not Connected', 'متصل نیست'))}</span>`;

  const errorBanner = drive?.error
    ? `<div class="settings-alert settings-alert--danger" role="alert"><span>${esc(drive.error)}</span></div>`
    : '';

  const conflictBanner = folderConflictCleared
    ? `<div class="settings-alert" role="status"><span>${esc(
        pickLabel(
          'A shared folder was previously linked here and has been automatically unlinked so your personal matches stay separate. Click "Create Separate CS2 Data Folder" or upload a match to use your dedicated personal folder.',
          'یک پوشهٔ مشترک قبلاً به این حساب متصل بود و به‌طور خودکار جدا شد تا بازی‌های شخصی شما کاملاً جداگانه ذخیره شوند. برای اطمینان می‌توانید دکمهٔ «ساخت پوشهٔ مجزای CS2 Data» را بزنید.'
        )
      )}</span></div>`
    : '';

  // Strictly member-only summary sharing toggle — NEVER rendered for public_user!
  const summaryToggleHtml = isMember
    ? `
      <section class="settings-card">
        <div class="settings-card__head">
          <div>
            <h2 class="settings-card__title">${esc(pickLabel('Club Profile Summary Sharing', 'اشتراک خلاصهٔ پروفایل در کلاب'))}</h2>
            <p class="settings-card__desc">${esc(pickLabel('Optional: share aggregate win-rate and ADR summary only. Full demo files remain strictly inside your Google Drive.', 'اختیاری: صرفاً خلاصهٔ عددی برد و ADR به اشتراک گذاشته می‌شود. فایل‌های دمو کاملاً درون گوگل درایو شما می‌مانند.'))}</p>
          </div>
        </div>
        <div class="settings-toggle-row">
          <div>
            <strong>${esc(pickLabel('Share summary metrics with club', 'نمایش خلاصهٔ آمار در پروفایل کلاب'))}</strong>
            <p class="text-xs text-muted" style="margin:4px 0 0;">${esc(
              drive?.summaryEnabled
                ? pickLabel('Enabled — aggregate stats are synced.', 'فعال — آمار تجمیعی همگام‌سازی می‌شود.')
                : pickLabel('Disabled — personal stats stay private.', 'غیرفعال — آمار شخصی شما خصوصی باقی می‌ماند.')
            )}</p>
          </div>
          <label class="settings-switch" aria-label="${esc(pickLabel('Toggle summary sharing', 'تغییر وضعیت اشتراک خلاصه'))}">
            <input type="checkbox" id="st-summary-toggle" ${drive?.summaryEnabled ? 'checked' : ''} ${busy.summary ? 'disabled' : ''}>
            <span class="settings-switch__track"></span>
          </label>
        </div>
      </section>`
    : '';

  const migrationCardHtml = auth.legacyMigrationAvailable
    ? `
      <section class="settings-card">
        <div class="settings-card__head">
          <div>
            <h2 class="settings-card__title">${esc(pickLabel('Legacy Drive Data Migration', 'انتقال داده‌های قدیمی گوگل درایو'))}</h2>
            <p class="settings-card__desc">${esc(pickLabel('Transfer CS2 Data files from the previous OAuth client into your active personal folder.', 'فایل‌های پوشهٔ CS2 Data از کلاینت OAuth قبلی را به پوشهٔ شخصی فعلی خود منتقل کنید.'))}</p>
          </div>
        </div>
        <div class="settings-row">
          <button type="button" class="btn btn--outline btn--sm" data-st-action="drive-migrate" ${busy.migrate ? 'disabled' : ''}>
            ${esc(busy.migrate ? pickLabel('Migrating...', 'در حال انتقال...') : pickLabel('Start Legacy Migration', 'شروع انتقال داده‌های قدیمی'))}
          </button>
        </div>
      </section>`
    : '';

  return `
    <section class="settings-card">
      <div class="settings-card__head">
        <div>
          <h2 class="settings-card__title">${esc(pickLabel('Google Drive — CS2 Data Folder', 'گوگل درایو — پوشهٔ CS2 Data'))}</h2>
          <p class="settings-card__desc">${esc(pickLabel('Your CS2 Data folder is created automatically for new accounts and loaded automatically for returning users. OAuth access tokens remain strictly in browser RAM and are never persisted to localStorage.', 'پوشهٔ CS2 Data برای کاربران جدید به‌صورت خودکار ساخته می‌شود و برای کاربران قبلی به‌صورت خودکار بارگذاری می‌گردد. توکن OAuth صرفاً در حافظهٔ موقت (RAM) نگه داشته می‌شود و هرگز در localStorage ذخیره نمی‌شود.'))}</p>
        </div>
        ${statusBadge}
      </div>

      ${errorBanner}
      ${conflictBanner}

      <div class="settings-stat-grid">
        <div class="settings-stat">
          <div class="settings-stat__label">${esc(pickLabel('Google Account', 'حساب گوگل'))}</div>
          <div class="settings-stat__value dir-ltr">${esc(email || pickLabel('Not linked', 'متصل نیست'))}</div>
        </div>
        <div class="settings-stat">
          <div class="settings-stat__label">${esc(pickLabel('Active Drive Folder', 'پوشهٔ فعال درایو'))}</div>
          <div class="settings-stat__value">
            ${
              activeFolderId
                ? `<a href="https://drive.google.com/drive/folders/${encodeURIComponent(activeFolderId)}" target="_blank" rel="noopener noreferrer">${esc(activeFolderName || 'CS2 Data')} ↗</a>`
                : esc(pickLabel('Auto (CS2 Data)', 'خودکار (CS2 Data)'))
            }
          </div>
        </div>
        <div class="settings-stat">
          <div class="settings-stat__label">${esc(pickLabel('Indexed Matches', 'مسابقات ذخیره‌شده'))}</div>
          <div class="settings-stat__value num">${esc(fmtDigits(matchCount))}</div>
        </div>
        <div class="settings-stat">
          <div class="settings-stat__label">${esc(pickLabel('Last Sync', 'آخرین همگام‌سازی'))}</div>
          <div class="settings-stat__value">${esc(syncedAt)}</div>
        </div>
      </div>

      <div class="settings-row">
        <button type="button" class="btn btn--primary btn--sm" data-st-action="drive-connect" ${busy.drive ? 'disabled' : ''}>
          ${esc(
            busy.drive
              ? pickLabel('Connecting...', 'در حال اتصال...')
              : connected
                ? pickLabel('Refresh Connection', 'تمدید اتصال')
                : pickLabel('Connect Google Drive', 'اتصال گوگل درایو')
          )}
        </button>
        <button type="button" class="btn btn--outline btn--sm" data-st-action="drive-new-folder" ${busy.drive ? 'disabled' : ''}>
          ${esc(pickLabel('Create Separate CS2 Data Folder', 'ساخت پوشهٔ مجزای CS2 Data'))}
        </button>
        <button type="button" class="btn btn--outline btn--sm" data-st-action="drive-pick-folder" ${busy.drive ? 'disabled' : ''}>
          ${esc(pickLabel('Choose Folder from Drive', 'انتخاب پوشه از درایو'))}
        </button>
        <button type="button" class="btn btn--outline btn--sm" data-st-action="drive-switch" ${busy.drive ? 'disabled' : ''}>
          ${esc(pickLabel('Switch Account', 'تغییر حساب'))}
        </button>
        ${
          connected
            ? `<button type="button" class="btn btn--outline btn--sm" data-st-action="drive-sync" ${busy.drive ? 'disabled' : ''}>${esc(pickLabel('Sync Index', 'همگام‌سازی فهرست'))}</button>
               <button type="button" class="btn btn--danger btn--sm" data-st-action="drive-disconnect" ${busy.drive ? 'disabled' : ''}>${esc(pickLabel('Disconnect', 'قطع اتصال'))}</button>`
            : ''
        }
      </div>
    </section>

    ${summaryToggleHtml}
    ${migrationCardHtml}`;
}

function maskShareCodeDisplay(rawCode) {
  const code = String(rawCode || '').trim();
  if (!code) return '';
  const tail = code.slice(-5);
  return `CSGO-••••-${tail}`;
}

function describeSyncStatus(status) {
  const s = String(status || 'idle').trim();
  if (s === 'synced') return { tone: 'ok', label: pickLabel('Synced', 'همگام‌سازی شد') };
  if (s === 'up_to_date') return { tone: 'ok', label: pickLabel('Up to date', 'به‌روز است') };
  if (s === 'demo_expired') return { tone: 'warn', label: pickLabel('Demo expired on Valve servers', 'دمو روی سرورهای Valve منقضی شده') };
  if (s === 'auth_error') return { tone: 'danger', label: pickLabel('Authentication code rejected', 'کد احراز هویت رد شد') };
  if (s === 'error') return { tone: 'danger', label: pickLabel('Last sync failed', 'آخرین همگام‌سازی ناموفق بود') };
  return { tone: 'muted', label: pickLabel('Idle (not synced yet)', 'آماده (هنوز همگام نشده)') };
}

export function renderSyncTabHtml(ctx) {
  const { syncState, profileDraft, showAuthCode, syncPanels, busy, syncMsg, syncTone } = ctx;
  const meta = syncState?.meta && typeof syncState.meta === 'object' ? syncState.meta : {};
  const caps = syncState?.capabilities && typeof syncState.capabilities === 'object' ? syncState.capabilities : {};
  const faceitProfile = syncState?.faceitProfile && typeof syncState.faceitProfile === 'object' ? syncState.faceitProfile : null;
  const loading = Boolean(syncState?.loading && !syncState?.loaded);

  const hasAuthCode = Boolean(meta.hasAuthCode);
  const hasShareCode = Boolean(meta.hasShareCode);
  const steamConnected = hasAuthCode || hasShareCode;
  const faceitLinked = Boolean(meta.faceitLinked);
  const anyConnected = steamConnected || faceitLinked;
  const steamAuthError = meta.lastSyncStatus === 'auth_error';
  const steamExpanded = typeof syncPanels?.steam === 'boolean' ? syncPanels.steam : (!steamConnected || steamAuthError);
  const faceitExpanded = typeof syncPanels?.faceit === 'boolean' ? syncPanels.faceit : !faceitLinked;

  const steamIdVal = String(meta.steamId64 || profileDraft?.steamId64 || '').trim();
  const maskedAuth = hasAuthCode ? String(meta.maskedAuthCode || '••••-••••') : '';
  const maskedShare = hasShareCode
    ? maskShareCodeDisplay(meta.lastShareCode) || pickLabel('Saved (encrypted)', 'ثبت‌شده (رمزنگاری‌شده)')
    : pickLabel('Not set', 'ثبت نشده');

  const statusInfo = describeSyncStatus(meta.lastSyncStatus);
  const lastSyncTime = meta.lastSyncAt ? fmtDateTime(meta.lastSyncAt) : pickLabel('Never', 'هنوز انجام نشده');

  const steamStatusCls =
    meta.lastSyncStatus === 'auth_error' || meta.lastSyncStatus === 'error'
      ? ' settings-byok-status--warn'
      : steamConnected
        ? ' settings-byok-status--active'
        : '';

  const steamBadgeHtml =
    meta.lastSyncStatus === 'auth_error'
      ? `<span class="status-label status-label--danger">${esc(pickLabel('Action Needed', 'نیاز به بررسی'))}</span>`
      : steamConnected
        ? `<span class="status-label status-label--ok">${esc(pickLabel('Encrypted & Active', 'رمزنگاری‌شده و فعال'))}</span>`
        : `<span class="status-label">${esc(pickLabel('Not Configured', 'تنظیم نشده'))}</span>`;

  const faceitBadgeHtml = faceitLinked
    ? `<span class="status-label status-label--ok">${esc(pickLabel('Connected', 'متصل'))}</span>`
    : `<span class="status-label">${esc(pickLabel('Not Connected', 'متصل نیست'))}</span>`;

  const feedbackHtml = syncMsg
    ? `<div class="settings-alert${syncTone === 'ok' ? ' settings-alert--ok' : syncTone === 'danger' ? ' settings-alert--danger' : ''}" role="status"><span>${esc(syncMsg)}</span></div>`
    : '';

  const steamCapNoticeHtml =
    syncState?.loaded && caps.steamApiConfigured === false
      ? `<div class="settings-alert" role="status"><span>${esc(
          pickLabel(
            'Automatic Steam polling is not enabled on this server yet. You can still save and encrypt your codes now.',
            'دریافت خودکار تاریخچهٔ استیم هنوز روی این سرور فعال نشده است. با این حال می‌توانید کدهای خود را هم‌اکنون رمزنگاری و ذخیره کنید.'
          )
        )}</span></div>`
      : '';

  const faceitCapNoticeHtml =
    syncState?.loaded && caps.faceitApiConfigured === false
      ? `<div class="settings-alert" role="status"><span>${esc(
          pickLabel(
            'FACEIT automatic lookup is not enabled on this server yet. Once enabled, you can link your account directly here.',
            'اتصال خودکار FACEIT هنوز روی این سرور فعال نشده است. پس از فعال‌سازی سرور می‌توانید حساب خود را از همین بخش متصل کنید.'
          )
        )}</span></div>`
      : '';

  const steamErrBannerHtml =
    meta.lastSyncStatus === 'auth_error' || meta.lastSyncStatus === 'error' || meta.lastSyncStatus === 'demo_expired'
      ? `<div class="settings-alert ${meta.lastSyncStatus === 'demo_expired' ? '' : 'settings-alert--danger'}" role="alert"><span>${esc(
          meta.lastSyncStatus === 'auth_error'
            ? pickLabel(
                'Steam rejected your Authentication Code. Generate or copy a fresh code from Steam and save it again below.',
                'استیم کد احراز هویت قبلی را نپذیرفت. لطفاً کد جدید را از صفحهٔ تاریخچهٔ بازی استیم کپی و در کادر زیر دوباره ذخیره کنید.'
              )
            : meta.lastSyncStatus === 'demo_expired'
              ? pickLabel(
                  'The latest Valve demo link has already expired. Paste a newer Match Sharing Code to resume syncing recent matches.',
                  'لینک دانلود آخرین دمو روی سرورهای Valve منقضی شده است. برای دریافت بازی‌های جدیدتر، کد اشتراک‌گذاری مچ جدیدتری وارد کنید.'
                )
              : pickLabel(
                  `The last sync reported an error${meta.lastErrorCode ? ` (${meta.lastErrorCode})` : ''}. Check your codes or try again later.`,
                  `آخرین همگام‌سازی با خطا مواجه شد${meta.lastErrorCode ? ` (${meta.lastErrorCode})` : ''}. کدها را بررسی کنید یا بعداً دوباره تلاش نمایید.`
                )
        )}</span></div>`
      : '';

  const statusToneCls =
    statusInfo.tone === 'ok'
      ? 'text-success'
      : statusInfo.tone === 'danger'
        ? 'text-danger'
        : statusInfo.tone === 'warn'
          ? 'text-warn'
          : 'text-muted';

  const faceitStatsHtml = faceitLinked
    ? `<div class="settings-stat-grid">
         <div class="settings-stat">
           <div class="settings-stat__label">${esc(pickLabel('FACEIT Nickname', 'نام کاربری FACEIT'))}</div>
           <div class="settings-stat__value dir-ltr">${esc(meta.faceitNickname || faceitProfile?.nickname || '—')}</div>
         </div>
         <div class="settings-stat">
           <div class="settings-stat__label">${esc(pickLabel('Player ID', 'شناسهٔ بازیکن'))}</div>
           <div class="settings-stat__value dir-ltr settings-sync-mono-sm">${esc(meta.faceitPlayerId ? `${meta.faceitPlayerId.slice(0, 12)}…` : '—')}</div>
         </div>
         <div class="settings-stat">
           <div class="settings-stat__label">${esc(pickLabel('ELO / Level', 'ELO / سطح'))}</div>
           <div class="settings-stat__value dir-ltr num">${esc(
             faceitProfile && (faceitProfile.elo || faceitProfile.skillLevel)
               ? `${faceitProfile.elo ? fmtDigits(faceitProfile.elo) : '—'} · L${faceitProfile.skillLevel ? fmtDigits(faceitProfile.skillLevel) : '—'}`
               : pickLabel('Linked', 'متصل')
           )}</div>
         </div>
       </div>`
    : '';

  return `
    <section class="settings-card">
      <div class="settings-card__head">
        <div>
          <h2 class="settings-card__title">${esc(pickLabel('Auto-Sync: Steam & FACEIT', 'همگام‌سازی خودکار: Steam و FACEIT'))}</h2>
          <p class="settings-card__desc">${esc(
            pickLabel(
              'Link your official CS2 Match History codes or FACEIT account so recent demos are fetched automatically and archived inside your personal Google Drive (CS2 Data).',
              'کدهای رسمی تاریخچهٔ بازی استیم یا حساب FACEIT خود را متصل کنید تا دموهای اخیر به‌صورت خودکار دریافت، تحلیل و در پوشهٔ شخصی CS2 Data در گوگل درایو شما آرشیو شوند.'
            )
          )}</p>
        </div>
        <span class="status-label ${anyConnected ? 'status-label--ok' : ''}">${esc(
          loading
            ? pickLabel('Loading...', 'در حال بارگذاری...')
            : anyConnected
              ? pickLabel('AES-256-GCM Encrypted', 'رمزنگاری AES-256-GCM')
              : pickLabel('Optional', 'اختیاری')
        )}</span>
      </div>
      <div class="settings-sync-security-note">
        <span>🔒</span>
        <span>${esc(
          pickLabel(
            'Your Steam Authentication Code is encrypted on the server bound to your account (AES-256-GCM), never returned in plain text, and never saved in browser storage (localStorage / sessionStorage).',
            'کد احراز هویت استیم شما فقط سمت سرور و مقید به حساب کاربری خودتان رمزنگاری (AES-256-GCM) می‌شود، هرگز به‌صورت خام به مرورگر برگردانده نمی‌شود و هیچ‌گاه در حافظهٔ مرورگر ذخیره نمی‌گردد.'
          )
        )}${(() => {
          const pi = syncState?.pendingImports && typeof syncState.pendingImports === 'object' ? syncState.pendingImports : {};
          const piDays = Math.max(1, Number(pi.ttlDays || 7));
          const piCount = Math.max(0, Number(pi.count || 0));
          return ` ${esc(
            piCount > 0
              ? t('sync.settingsQueueActive', { count: fmtDigits(piCount), days: fmtDigits(piDays) }, pickLabel(`${piCount} match(es) waiting in encrypted ${piDays}d queue for zero-click Drive transfer (zero Drive refresh token stored).`, `${fmtDigits(piCount)} بازی در صف رمزنگاری‌شده (${fmtDigits(piDays)} روزه) آمادهٔ انتقال بی‌کلیک به گوگل درایو است (بدون نگهداری توکن درایو در سرور).`))
              : t('sync.settingsQueueIdle', { days: fmtDigits(piDays) }, pickLabel(`Zero Drive refresh tokens stored server-side; synced matches wait up to ${piDays} days encrypted for zero-click transfer.`, `هیچ توکن گوگل درایو در سرور ذخیره نمی‌شود؛ بازی‌های جدید تا ${fmtDigits(piDays)} روز به‌صورت رمزنگاری‌شده آمادهٔ انتقال بی‌کلیک هستند.`))
          )}`;
        })()}</span>
      </div>
      ${feedbackHtml}
    </section>

    <section class="settings-card settings-card--collapsible${steamExpanded ? ' is-open' : ' is-collapsed'}" id="settings-sync-steam-card">
      <button type="button" class="settings-card__toggle" data-st-action="sync-toggle-steam" aria-expanded="${steamExpanded ? 'true' : 'false'}" aria-controls="settings-sync-steam-body">
        <div class="settings-card__toggle-copy">
          <h2 class="settings-card__title">${esc(pickLabel('Steam Match History (Valve Official)', 'تاریخچهٔ مسابقات استیم (رسمی Valve)'))}</h2>
          <p class="settings-card__desc">${esc(
            steamConnected && !steamExpanded
              ? (steamAuthError
                  ? pickLabel('Connected, but your auth code needs attention.', 'متصل، اما کد احراز هویت نیاز به بررسی دارد.')
                  : pickLabel(`Connected to Steam${maskedAuth ? ` · ${maskedAuth}` : ''}`, `متصل به استیم${maskedAuth ? ` · ${maskedAuth}` : ''}`))
              : pickLabel(
                  'Uses Valve’s official Match Sharing Code progression endpoint. Only your latest share code and masked auth code status are displayed.',
                  'از سرویس رسمی Match Sharing Code شرکت Valve استفاده می‌کند. کد خام احراز هویت پس از ذخیره هرگز نمایش داده نمی‌شود.'
                )
          )}</p>
        </div>
        <div class="settings-card__toggle-meta">
          ${steamBadgeHtml}
          <span class="settings-card__chevron" aria-hidden="true">▾</span>
        </div>
      </button>

      <div class="settings-card__body" id="settings-sync-steam-body"${steamExpanded ? '' : ' hidden'}>
      ${steamCapNoticeHtml}
      ${steamErrBannerHtml}

      <div class="settings-byok-status${steamStatusCls}">
        <div>
          <strong class="dir-ltr">${esc(
            hasAuthCode
              ? pickLabel(`Auth Code: ${maskedAuth}`, `کد احراز هویت: ${maskedAuth}`)
              : pickLabel('Auth Code: Not set', 'کد احراز هویت: ثبت نشده')
          )}</strong>
          <p class="text-xs text-muted" style="margin:4px 0 0;">
            ${esc(pickLabel('Status:', 'وضعیت:'))}
            <span class="${statusToneCls}">${esc(statusInfo.label)}</span>
            · ${esc(pickLabel('Last check:', 'آخرین بررسی:'))} ${esc(lastSyncTime)}
          </p>
        </div>
        ${
          steamConnected
            ? `<button type="button" class="btn btn--danger btn--sm" data-st-action="sync-disconnect-steam" ${busy.syncSteam || busy.syncClear ? 'disabled' : ''}>
                 ${esc(busy.syncClear === 'steam' ? pickLabel('Clearing...', 'در حال پاک‌سازی...') : pickLabel('Disconnect Steam', 'قطع اتصال استیم'))}
               </button>`
            : ''
        }
      </div>

      <div class="settings-stat-grid">
        <div class="settings-stat">
          <div class="settings-stat__label">${esc(pickLabel('SteamID64', 'SteamID64'))}</div>
          <div class="settings-stat__value dir-ltr num">${esc(steamIdVal || pickLabel('Not set', 'ثبت نشده'))}</div>
        </div>
        <div class="settings-stat">
          <div class="settings-stat__label">${esc(pickLabel('Masked Auth Code', 'کد احراز هویت (ماسک‌شده)'))}</div>
          <div class="settings-stat__value dir-ltr">${esc(maskedAuth || '—')}</div>
        </div>
        <div class="settings-stat">
          <div class="settings-stat__label">${esc(pickLabel('Latest Share Code', 'آخرین Share Code'))}</div>
          <div class="settings-stat__value dir-ltr settings-sync-mono-sm">${esc(maskedShare)}</div>
        </div>
      </div>

      <form class="stack stack--sm" id="st-sync-steam-form" autocomplete="off">
        <div class="field">
          <label class="field__label" for="st-sync-auth-code">${esc(pickLabel('Steam Authentication Code', 'کد احراز هویت استیم (Authentication Code)'))}</label>
          <div class="settings-input-row">
            <input
              class="input dir-ltr"
              id="st-sync-auth-code"
              type="${showAuthCode ? 'text' : 'password'}"
              placeholder="${esc(hasAuthCode ? pickLabel('Enter new code to replace saved code', 'برای جایگزینی کد ذخیره‌شده، کد جدید را وارد کنید') : 'XXXX-XXXXX-XXXX')}"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              maxlength="40"
            >
            <button type="button" class="btn btn--ghost btn--sm" data-st-action="sync-toggle-auth-vis">
              ${esc(showAuthCode ? pickLabel('Hide', 'مخفی') : pickLabel('Show', 'نمایش'))}
            </button>
          </div>
          <p class="field__hint">${esc(
            pickLabel(
              'Format: hyphenated alphanumeric code like XXXX-XXXXX-XXXX. Cleared from this input immediately after saving.',
              'قالب استاندارد شبیه XXXX-XXXXX-XXXX. بلافاصله پس از ذخیره، این کادر به‌صورت خودکار خالی می‌شود.'
            )
          )}</p>
        </div>

        <div class="settings-grid-2">
          <div class="field">
            <label class="field__label" for="st-sync-share-code">${esc(pickLabel('Anchor CS2 Match Sharing Code (Share Code)', 'کد مچ مبدا استیم (Share Code)'))}</label>
            <input
              class="input dir-ltr"
              id="st-sync-share-code"
              type="text"
              placeholder="CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx"
              autocomplete="off"
              spellcheck="false"
              maxlength="64"
            >
            <p class="field__hint">${esc(
              pickLabel(
                'Valve only returns matches played AFTER this Share Code (both Premier & Competitive). Paste a match from BEFORE your unimported games, or your oldest unimported match.',
                'سرویس رسمی Valve فقط بازی‌های انجام‌شده بعد از این Share Code (هم Premier و هم Competitive) را برمی‌گرداند. کد یک بازی قدیمی‌تر از بازی‌های واردنشده یا قدیمی‌ترین بازی واردنشده را وارد کنید.'
              )
            )}</p>
          </div>
          <div class="field">
            <label class="field__label" for="st-sync-steam-id">${esc(pickLabel('SteamID64', 'SteamID64'))}</label>
            <input
              class="input dir-ltr num"
              id="st-sync-steam-id"
              type="text"
              value="${esc(steamIdVal)}"
              placeholder="76561198012345678"
              autocomplete="off"
              spellcheck="false"
              maxlength="17"
            >
            <p class="field__hint">${esc(
              pickLabel(
                'Automatically pre-filled from your profile tab when available.',
                'در صورت ثبت در تب پروفایل، به‌صورت خودکار اینجا پر می‌شود.'
              )
            )}</p>
          </div>
        </div>

        <div class="settings-row">
          <button type="submit" class="btn btn--primary btn--sm" ${busy.syncSteam || busy.syncClear ? 'disabled' : ''}>
            ${esc(
              busy.syncSteam
                ? pickLabel('Encrypting & Saving...', 'در حال رمزنگاری و ذخیره...')
                : steamConnected
                  ? pickLabel('Update Steam Sync Codes', 'بروزرسانی کدهای همگام‌سازی استیم')
                  : pickLabel('Save & Encrypt Steam Codes', 'ذخیره و رمزنگاری کدهای استیم')
            )}
          </button>
        </div>
      </form>

      ${(() => {
        const autoSnap = ctx.autoSyncSnap || null;
        const canScanSteam = Boolean(hasAuthCode && hasShareCode && STEAM_ID64_RE.test(steamIdVal));
        const scanningSteam = Boolean(autoSnap?.discovering);
        const confirmingSteam = Boolean(autoSnap?.confirming || autoSnap?.running);
        const panelHtml = autoSnap
          ? renderDiscoveredMatchesPanelHtml(autoSnap, {
              locale: ctx.locale || getLocale(),
              variant: 'settings',
              providerFilter: 'steam',
            })
          : '';
        const missingHint =
          steamConnected && !canScanSteam
            ? `<p class="text-xs text-warn" style="margin:6px 0 0;">${esc(
                !STEAM_ID64_RE.test(steamIdVal)
                  ? pickLabel('Enter your 17-digit SteamID64 above to scan recent matches.', 'برای یافتن بازی‌های جدید استیم، SteamID64 ۱۷رقمی خود را بالا وارد و ذخیره کنید.')
                  : !hasShareCode
                    ? pickLabel('Paste an anchor CS2 Match Sharing Code from before your unimported matches above and save.', 'برای یافتن بازی‌های واردنشده، Share Code یک مچ قدیمی‌تر از آن بازی‌ها را بالا وارد و ذخیره کنید.')
                    : pickLabel('Save your Steam Authentication Code above to scan newer matches.', 'برای یافتن بازی‌های جدید، کد احراز هویت استیم (Authentication Code) را بالا ذخیره کنید.')
              )}</p>`
            : '';

        const jobsHtml = autoSnap
          ? renderAutoSyncJobsHtml(autoSnap, {
              locale: ctx.locale || getLocale(),
              providerFilter: 'steam',
            })
          : '';
        if (!steamConnected && !panelHtml && !jobsHtml) return '';

        return `<section class="settings-sync-discover-box" id="settings-sync-discover-box">
          <div class="settings-sync-discover-box__head">
            <div>
              <h3 class="settings-guide__title">${esc(pickLabel('New Steam Matches Ready for Import', 'لیست بازی‌های جدید استیم (در انتظار تأیید شما)'))}</h3>
              <p class="text-xs text-muted">${esc(pickLabel('Lists every available Premier & Competitive match found from your anchor Share Code forward so you can confirm and process demos directly from Valve servers.', 'تمامی بازی‌های Premier و Competitive دارای دموی فعال از Share Code مبدا به بعد اینجا فهرست می‌شوند تا با تأیید شما مستقیماً از سرور استیم دریافت و تحلیل شوند.'))}</p>
            </div>
            <button
              type="button"
              class="btn btn--outline btn--sm"
              data-sync-bar-action="discover-steam"
              ${!canScanSteam || scanningSteam || confirmingSteam || busy.syncSteam ? 'disabled' : ''}
            >${esc(scanningSteam ? pickLabel('Scanning Steam...', 'در حال بررسی استیم...') : pickLabel('Check New Steam Matches', 'بررسی بازی‌های جدید استیم'))}</button>
          </div>
          ${missingHint}
          ${panelHtml}
          ${jobsHtml}
        </section>`;
      })()}

      <div class="settings-guide">
        <h3 class="settings-guide__title">${esc(pickLabel('3-step guide to copy your CS2 Steam codes', 'راهنمای گام‌به‌گام دریافت کدهای استیم CS2'))}</h3>
        <ol class="settings-guide__list">
          <li>
            ${esc(pickLabel('Open ', 'وارد صفحهٔ '))}
            <a href="https://help.steampowered.com/en/wizard/HelpWithGameIssue/?appid=730&amp;issueid=128" target="_blank" rel="noopener noreferrer">${esc(pickLabel('Steam CS2 Game Data & Auth Code', 'دریافت Authentication Code استیم'))}</a>
            ${esc(pickLabel(' and sign in with your Steam account. This page gives your ', ' شوید و با حساب استیم خود لاگین کنید. این صفحه هم '))}<code>Authentication Code</code>${esc(pickLabel(' AND your ', ' و هم '))}<code>Most recently completed match token</code>${esc(pickLabel(' (latest Share Code).', ' (آخرین Share Code تکمیل‌شده) را نمایش می‌دهد.'))}
          </li>
          <li>
            ${esc(pickLabel('Click ', 'گزینهٔ '))}<code>Create Authentication Code</code>${esc(pickLabel(' (or copy the existing code) — format looks like ', ' را بزنید (یا کد موجود را کپی کنید) — قالب آن شبیه '))}<code>XXXX-XXXXX-XXXX</code>${esc(pickLabel('.', ' است.'))}
          </li>
          <li>
            ${esc(pickLabel('To copy a ', 'برای دریافت '))}<code>CSGO-XXXXX-...</code>${esc(pickLabel(' Share Code for a specific match, open CS2 and go to ', ' برای یک مسابقهٔ خاص، داخل خود بازی CS2 به مسیر '))}<code>Watch → Your Matches</code>${esc(pickLabel(', select a match from BEFORE your unimported matches (or the oldest unimported match — NOT your newest match, since Valve only walks forward), and click ', ' بروید، یک بازی قدیمی‌تر از بازی‌هایی که هنوز وارد نکرده‌اید (یا قدیمی‌ترین بازی واردنشده — نه جدیدترین بازی!) را انتخاب کرده و دکمهٔ '))}<code>Copy Share Code</code>${esc(pickLabel(' (if starting fresh, you can use the latest match token from Step 1). Paste both codes above.', ' را بزنید (برای شروع فقط با آخرین بازی، می‌توانید از توکن آخرین بازی در مرحلهٔ ۱ استفاده کنید). سپس هر دو کد را در کادرهای بالا وارد نمایید.'))}
          </li>
        </ol>
        <p class="text-xs text-muted" style="margin:10px 0 0;">
          ${esc(pickLabel('Note: Steam web history pages (', 'نکته: صفحات تاریخچهٔ وب استیم ('))}
          <a href="https://steamcommunity.com/my/gcpd/730/?tab=matchhistorypremier" target="_blank" rel="noopener noreferrer">${esc(pickLabel('Premier', 'پرایم'))}</a>
          ${esc(pickLabel(' / ', ' / '))}
          <a href="https://steamcommunity.com/my/gcpd/730/?tab=matchhistorycompetitive" target="_blank" rel="noopener noreferrer">${esc(pickLabel('Competitive', 'کامپتتیو'))}</a>
          ${esc(pickLabel(') do NOT show CSGO-... Share Codes — they only provide direct ', ') کد Share Code با فرمت CSGO-... نمایش نمی‌دهند و فقط لینک مستقیم دانلود فایل دمو ('))}<code>Download Replay (.dem.bz2)</code>${esc(pickLabel(' links for manual download & upload.', ') را برای دانلود و آپلود دستی دارند.'))}
        </p>
      </div>
      </div>
    </section>

    <section class="settings-card settings-card--collapsible${faceitExpanded ? ' is-open' : ' is-collapsed'}" id="settings-sync-faceit-card">
      <button type="button" class="settings-card__toggle" data-st-action="sync-toggle-faceit" aria-expanded="${faceitExpanded ? 'true' : 'false'}" aria-controls="settings-sync-faceit-body">
        <div class="settings-card__toggle-copy">
          <h2 class="settings-card__title">${esc(pickLabel('FACEIT Account (Open API v4)', 'حساب FACEIT (API رسمی v4)'))}</h2>
          <p class="settings-card__desc">${esc(
            faceitLinked && !faceitExpanded
              ? pickLabel(
                  `Connected to FACEIT${meta.faceitNickname ? ` · ${meta.faceitNickname}` : ''}`,
                  `متصل به FACEIT${meta.faceitNickname ? ` · ${meta.faceitNickname}` : ''}`
                )
              : pickLabel(
                  'Connect your FACEIT account using your verified SteamID64 or your FACEIT nickname to sync recent CS2 match demos automatically.',
                  'برای همگام‌سازی خودکار دموهای CS2 در FACEIT، حساب خود را از طریق SteamID64 یا نام کاربری FACEIT متصل کنید.'
                )
          )}</p>
        </div>
        <div class="settings-card__toggle-meta">
          ${faceitBadgeHtml}
          <span class="settings-card__chevron" aria-hidden="true">▾</span>
        </div>
      </button>

      <div class="settings-card__body" id="settings-sync-faceit-body"${faceitExpanded ? '' : ' hidden'}>
      ${faceitCapNoticeHtml}
      ${faceitStatsHtml}

      <form class="stack stack--sm" id="st-sync-faceit-form" autocomplete="off">
        <div class="field">
          <label class="field__label" for="st-sync-faceit-nick">${esc(pickLabel('FACEIT Nickname (Optional if SteamID64 is set)', 'نام کاربری FACEIT (در صورت ثبت SteamID64 اختیاری است)'))}</label>
          <div class="settings-input-row">
            <input
              class="input dir-ltr"
              id="st-sync-faceit-nick"
              type="text"
              placeholder="${esc(meta.faceitNickname || 's1mple / YourFaceitNick')}"
              autocomplete="off"
              spellcheck="false"
              maxlength="48"
            >
            <button type="submit" class="btn btn--outline btn--sm" ${busy.syncFaceit || busy.syncClear ? 'disabled' : ''}>
              ${esc(
                busy.syncFaceit
                  ? pickLabel('Connecting...', 'در حال اتصال...')
                  : faceitLinked
                    ? pickLabel('Update FACEIT Link', 'بروزرسانی اتصال FACEIT')
                    : pickLabel('Connect FACEIT', 'اتصال FACEIT')
              )}
            </button>
          </div>
        </div>
        <div class="settings-row">
          ${
            STEAM_ID64_RE.test(steamIdVal)
              ? `<button type="button" class="btn btn--primary btn--sm" data-st-action="sync-faceit-steam" ${busy.syncFaceit || busy.syncClear ? 'disabled' : ''}>
                   ${esc(busy.syncFaceit ? pickLabel('Connecting...', 'در حال اتصال...') : pickLabel('Link via Saved SteamID64', 'اتصال سریع با SteamID64 ذخیره‌شده'))}
                 </button>`
              : ''
          }
          ${
            faceitLinked
              ? `<button type="button" class="btn btn--danger btn--sm" data-st-action="sync-disconnect-faceit" ${busy.syncFaceit || busy.syncClear ? 'disabled' : ''}>
                   ${esc(busy.syncClear === 'faceit' ? pickLabel('Disconnecting...', 'در حال قطع اتصال...') : pickLabel('Disconnect FACEIT', 'قطع اتصال FACEIT'))}
                 </button>`
              : ''
          }
        </div>
      </form>
      </div>
    </section>

    ${(() => {
      const DEFAULT_PROVIDERS = [
        { id: 'steam', label: 'Steam (Premier / Competitive)', supportTier: 'official_api', autoSyncSupported: true, manualImportSupported: true },
        { id: 'faceit', label: 'FACEIT (CS2)', supportTier: 'official_api', autoSyncSupported: true, manualImportSupported: true },
        { id: 'esea', label: 'ESEA League (via FACEIT)', supportTier: 'via_partner', autoSyncSupported: true, manualImportSupported: true, upstreamProvider: 'faceit' },
        { id: 'renown', label: 'Renown', supportTier: 'partner_required', autoSyncSupported: false, manualImportSupported: true },
        { id: 'gamersclub', label: 'Gamers Club', supportTier: 'partner_required', autoSyncSupported: false, manualImportSupported: true },
        { id: 'esportal', label: 'Esportal', supportTier: 'manual_import', autoSyncSupported: false, manualImportSupported: true },
      ];
      const list = Array.isArray(syncState?.providers) && syncState.providers.length ? syncState.providers : DEFAULT_PROVIDERS;
      const tierMeta = (tier) => {
        if (tier === 'official_api') return { cls: 'status-label--ok', text: t('sync.tierOfficialApi', {}, pickLabel('Official API', 'API رسمی')) };
        if (tier === 'via_partner') return { cls: 'status-label--ok', text: t('sync.tierViaPartner', {}, pickLabel('Via FACEIT', 'از طریق FACEIT')) };
        if (tier === 'partner_required') return { cls: 'status-label--warn', text: t('sync.tierPartnerRequired', {}, pickLabel('Partner Key', 'نیازمند کلید شریک')) };
        return { cls: '', text: t('sync.tierManualImport', {}, pickLabel('Manual Upload', 'آپلود دستی')) };
      };
      const rowSub = (p) => {
        if (p.id === 'steam') {
          return steamConnected
            ? t('sync.rowSteamConnected', {}, pickLabel('Connected via encrypted Share & Auth codes.', 'متصل با کدهای رمزنگاری‌شدهٔ Share و Auth استیم.'))
            : t('sync.rowSteamIdle', {}, pickLabel('Link your codes above for automatic Premier/Competitive sync.', 'برای دریافت خودکار بازی‌های Premier/Competitive کدها را بالا ثبت کنید.'));
        }
        if (p.id === 'faceit') {
          return faceitLinked
            ? t('sync.rowFaceitConnected', {}, pickLabel('Connected to FACEIT Open API v4.', 'متصل به API رسمی FACEIT.'))
            : t('sync.rowFaceitIdle', {}, pickLabel('Connect your FACEIT account above for automatic CS2 sync.', 'برای دریافت خودکار بازی‌های FACEIT حساب خود را بالا متصل کنید.'));
        }
        if (p.id === 'esea') {
          return faceitLinked
            ? t('sync.rowEseaActive', {}, pickLabel('Automatically detected through your linked FACEIT account.', 'به‌صورت خودکار از طریق حساب FACEIT متصل‌شده شناسایی می‌شود.'))
            : t('sync.rowEseaNeedsFaceit', {}, pickLabel('Link FACEIT above to include ESEA League matches automatically.', 'با اتصال FACEIT، بازی‌های لیگ ESEA نیز خودکار دریافت می‌شوند.'));
        }
        if (p.message) return String(p.message);
        if (p.supportTier === 'partner_required') {
          return t('sync.rowPartnerFallback', {}, pickLabel('Awaiting official partner API key — manual demo upload is supported.', 'در انتظار کلید رسمی شریک — آپلود دستی دمو با برچسب این لیگ فعال است.'));
        }
        return t('sync.rowManualFallback', {}, pickLabel('Manual demo upload with automatic league tagging (no scraping).', 'آپلود دستی فایل دمو با برچسب‌گذاری خودکار لیگ (بدون اسکرپینگ).'));
      };
      return `
        <section class="settings-card" id="settings-sync-providers-card">
          <div class="settings-card__head">
            <div>
              <h2 class="settings-card__title">${esc(t('sync.providersTitle', {}, pickLabel('Supported Leagues & Sync Status', 'لیگ‌های پشتیبانی‌شده و وضعیت همگام‌سازی')))}</h2>
              <p class="settings-card__desc">${esc(t('sync.providersDesc', {}, pickLabel('Transparent status for every CS2 platform. Leagues without a public API support clean manual demo upload without fragile scraping.', 'وضعیت شفاف اتصال هر پلتفرم CS2. لیگ‌های بدون API عمومی از آپلود دستی دمو با برچسب‌گذاری دقیق پشتیبانی می‌کنند.')))}</p>
            </div>
          </div>
          <div class="settings-provider-list" role="list">
            ${list.map((p) => {
              const tm = tierMeta(p.supportTier);
              const isLinked = (p.id === 'steam' && steamConnected) || ((p.id === 'faceit' || p.id === 'esea') && faceitLinked);
              return `
                <div class="settings-provider-row${isLinked ? ' is-linked' : ''}" role="listitem" data-provider-id="${esc(p.id)}">
                  <div class="settings-provider-row__main">
                    <span class="settings-provider-row__name dir-ltr">${esc(p.label || p.id)}</span>
                    <span class="settings-provider-row__desc">${esc(rowSub(p))}</span>
                  </div>
                  <span class="status-label ${tm.cls}">${esc(tm.text)}</span>
                </div>`;
            }).join('')}
          </div>
        </section>`;
    })()}

    ${
      anyConnected
        ? `<section class="settings-card settings-card--danger" id="settings-sync-clear-card">
             <div class="settings-card__head">
               <div>
                 <h2 class="settings-card__title">${esc(pickLabel('Clear All Auto-Sync Data', 'پاک‌سازی کامل اطلاعات همگام‌سازی'))}</h2>
                 <p class="settings-card__desc">${esc(
                   pickLabel(
                     'Immediately removes all encrypted Steam codes and FACEIT link data from both the server and your account vault. Your archived matches in Google Drive stay untouched.',
                     'تمامی کدهای رمزنگاری‌شدهٔ استیم و اتصال FACEIT را فوراً از سرور و خزانهٔ حساب شما پاک می‌کند. فایل‌های بازی ذخیره‌شده در گوگل درایو دست‌نخورده می‌مانند.'
                   )
                 )}</p>
               </div>
             </div>
             <div class="settings-row">
               <button type="button" class="btn btn--danger btn--sm" data-st-action="sync-disconnect-all" ${busy.syncSteam || busy.syncFaceit || busy.syncClear ? 'disabled' : ''}>
                 ${esc(busy.syncClear === 'all' ? pickLabel('Clearing all...', 'در حال پاک‌سازی...') : pickLabel('Remove All Sync Credentials', 'حذف کامل اطلاعات همگام‌سازی'))}
               </button>
             </div>
           </section>`
        : ''
    }`;
}

export function renderByokTabHtml(ctx) {
  const { quota, byok, showKey, busy, byokMsg, byokTone } = ctx;
  const active = Boolean(byok?.enabled);
  const masked = String(byok?.maskedKey || 'AQ.••••');
  const hasErr = Boolean(byok?.lastErrorCode);
  const statusCls = hasErr
    ? ' settings-byok-status--warn'
    : active
      ? ' settings-byok-status--active'
      : '';
  const statusTitle = active
    ? t('byok.statusActive', { masked }, `Active · Masked key: ${masked}`)
    : t('byok.statusInactive', {}, 'Not connected · Using standard daily quota');
  const badgeHtml = active
    ? `<span class="status-label status-label--ok">${esc(t('byok.badgeActive', {}, 'Active'))}</span>`
    : `<span class="status-label">${esc(t('byok.badgeStandard', {}, 'Standard Quota'))}</span>`;
  const lastTestedHtml = byok?.lastTestedAt
    ? `<p class="text-xs text-muted" style="margin:4px 0 0;">${esc(t('byok.lastTested', { time: fmtDateTime(byok.lastTestedAt) }, `Last verified: ${fmtDateTime(byok.lastTestedAt)}`))}</p>`
    : '';
  const healthWarnHtml = hasErr
    ? `<div class="settings-alert settings-alert--danger" role="alert"><span>${esc(t('byokErr.healthWarn', { code: byok.lastErrorCode }, `The last request using this key failed (${byok.lastErrorCode}). Test or remove the key.`))}</span></div>`
    : '';
  const feedbackHtml = byokMsg
    ? `<div class="settings-alert${byokTone === 'ok' ? ' settings-alert--ok' : byokTone === 'danger' ? ' settings-alert--danger' : ''}" role="status"><span>${esc(byokMsg)}</span></div>`
    : '';

  const quotaCard = renderQuotaCardHtml(quota, byok, { showByokHint: !active });

  return `
    ${quotaCard}

    <section class="settings-card" id="settings-byok-card">
      <div class="settings-card__head">
        <div>
          <h2 class="settings-card__title">${esc(t('byok.title', {}, 'Personal Gemini API Key (BYOK)'))}</h2>
          <p class="settings-card__desc">${esc(t('byok.desc', {}, 'Connect your own free key from Google AI Studio to remove daily AI chat and deep analysis limits. Server-side demo parsing limits remain active to protect server capacity.'))}</p>
        </div>
        ${badgeHtml}
      </div>

      <div class="settings-byok-status${statusCls}">
        <div>
          <strong class="dir-ltr">${esc(statusTitle)}</strong>
          ${lastTestedHtml}
        </div>
        ${
          active
            ? `<div class="settings-row">
                 <button type="button" class="btn btn--outline btn--sm" data-st-action="byok-test" ${busy.byok ? 'disabled' : ''}>${esc(busy.byok === 'test' ? t('byok.testingBtn', {}, 'Testing...') : t('byok.testBtn', {}, 'Test Key'))}</button>
                 <button type="button" class="btn btn--danger btn--sm" data-st-action="byok-delete" ${busy.byok ? 'disabled' : ''}>${esc(busy.byok === 'delete' ? t('byok.removingBtn', {}, 'Removing...') : t('byok.removeBtn', {}, 'Remove Key Immediately'))}</button>
               </div>`
            : ''
        }
      </div>

      ${healthWarnHtml}
      ${feedbackHtml}

      <form class="stack stack--sm" id="st-byok-form" autocomplete="off">
        <div class="field">
          <label class="field__label" for="st-byok-input">${esc(t('byok.inputLabel', {}, 'Personal Gemini API key'))}</label>
          <div class="settings-input-row settings-input-row--with-toggle">
            <input
              class="input dir-ltr"
              id="st-byok-input"
              type="${showKey ? 'text' : 'password'}"
              placeholder="${esc(t('byok.inputPlaceholder', {}, 'AQ. ... / AIza...'))}"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
            >
            <button type="button" class="btn btn--ghost btn--sm" data-st-action="byok-toggle-vis">
              ${esc(showKey ? t('byok.hideKey', {}, 'Hide') : t('byok.showKey', {}, 'Show'))}
            </button>
            <button type="submit" class="btn btn--primary btn--sm" ${busy.byok ? 'disabled' : ''}>
              ${esc(busy.byok === 'save' ? t('byok.savingBtn', {}, 'Verifying & saving...') : t('byok.saveBtn', {}, 'Verify & Activate Key'))}
            </button>
          </div>
          <p class="field__hint">${esc(t('byok.inputHint', {}, 'Your key is encrypted on the server (AES-256-GCM), never written to logs or browser storage, and only ever displayed in masked form.'))}</p>
        </div>
        ${
          !active
            ? `<div class="settings-row">
                 <button type="button" class="btn btn--outline btn--sm" data-st-action="byok-test" ${busy.byok ? 'disabled' : ''}>
                   ${esc(busy.byok === 'test' ? t('byok.testingBtn', {}, 'Testing...') : t('byok.testBtn', {}, 'Test Key'))}
                 </button>
               </div>`
            : ''
        }
      </form>

      <div class="settings-guide">
        <h3 class="settings-guide__title">${esc(t('byok.guideTitle', {}, '3-step guide to get a free key from Google AI Studio'))}</h3>
        <ol class="settings-guide__list">
          <li>${esc(pickLabel('Open ', 'وارد '))}<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio (API Keys)</a>${esc(pickLabel(' and sign in with Google.', ' شوید و با حساب گوگل وارد گردید.'))}</li>
          <li>${esc(pickLabel('Click Create API key and copy the generated key.', 'روی Create API key کلیک کنید و کلید ساخته‌شده را کپی کنید.'))}</li>
          <li>${esc(pickLabel('Paste it above and click Verify & Activate Key. You can remove it anytime.', 'آن را در کادر بالا وارد کرده و دکمهٔ Verify & Activate Key را بزنید. هر زمان بخواهید می‌توانید فوراً حذفش کنید.'))}</li>
        </ol>
      </div>
    </section>`;
}

export function renderLobbyTabHtml(ctx) {
  const { session, isMember, busy, lobbyMsg, lobbyTone } = ctx;
  const isGoogle = session?.authType === 'firebase';
  const feedbackHtml = lobbyMsg
    ? `<div class="settings-alert${lobbyTone === 'ok' ? ' settings-alert--ok' : lobbyTone === 'danger' ? ' settings-alert--danger' : ''}" role="status"><span>${esc(lobbyMsg)}</span></div>`
    : '';

  if (isMember) {
    return `
      <section class="settings-card">
        <div class="settings-card__head">
          <div>
            <h2 class="settings-card__title">${esc(pickLabel('Club Membership Linked', 'اتصال به کلاب فعال است'))}</h2>
            <p class="settings-card__desc">${esc(pickLabel('Your Google account is currently linked to an invited club membership. Your personal Drive data remains completely separate and private.', 'حساب گوگل شما در حال حاضر به یک کلاب دعوت‌شده متصل است. داده‌های گوگل درایو شخصی شما کاملاً جدا و خصوصی باقی می‌مانند.'))}</p>
          </div>
          <span class="status-label status-label--ok">${esc(pickLabel('Linked', 'متصل'))}</span>
        </div>
        ${feedbackHtml}
        ${
          isGoogle
            ? `<div class="settings-row">
                 <button type="button" class="btn btn--danger btn--sm" data-st-action="lobby-unlink" ${busy.lobby ? 'disabled' : ''}>
                   ${esc(busy.lobby ? pickLabel('Unlinking...', 'در حال قطع اتصال...') : pickLabel('Unlink from Club', 'قطع اتصال از کلاب'))}
                 </button>
               </div>`
            : `<p class="text-xs text-muted">${esc(pickLabel('Signed in via legacy credentials.', 'با حساب کلاسیک وارد شده‌اید.'))}</p>`
        }
      </section>`;
  }

  return `
    <section class="settings-card">
      <div class="settings-card__head">
        <div>
          <h2 class="settings-card__title">${esc(pickLabel('Connect to Club (Optional)', 'اتصال به کلاب (اختیاری)'))}</h2>
          <p class="settings-card__desc">${esc(pickLabel('Most players use MatchMind CS2 purely as a private personal analytics workspace. If you received a one-time club invite code (starting with CS2L-), enter it below.', 'بیشتر کاربران از MatchMind CS2 صرفاً به‌عنوان فضای تحلیل شخصی و خصوصی استفاده می‌کنند. تنها در صورت دریافت کد دعوت کلاب (با پیشوند CS2L-) آن را اینجا وارد کنید.'))}</p>
        </div>
      </div>

      ${feedbackHtml}

      ${
        isGoogle
          ? `
            <form class="stack stack--sm" id="st-lobby-form" autocomplete="off">
              <div class="field">
                <label class="field__label" for="st-invite-code">${esc(pickLabel('One-Time Invite Code', 'کد دعوت یک‌بارمصرف'))}</label>
                <div class="settings-input-row">
                  <input class="input dir-ltr num" id="st-invite-code" type="text" placeholder="CS2L-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" maxlength="40">
                  <button type="submit" class="btn btn--outline" ${busy.lobby ? 'disabled' : ''}>
                    ${esc(busy.lobby ? pickLabel('Linking...', 'در حال اتصال...') : pickLabel('Link Invite Code', 'ثبت کد دعوت'))}
                  </button>
                </div>
              </div>
            </form>`
          : `<p class="text-sm text-secondary">${esc(pickLabel('Sign in with a verified Google account to redeem an invite code.', 'برای استفاده از کد دعوت، با حساب گوگل تأییدشده وارد شوید.'))}</p>`
      }
    </section>`;
}

export function renderSettingsPageHtml(ctx = {}) {
  const safeTab = normalizeSettingsTab(ctx.activeTab);
  const authed = Boolean(ctx.authenticated);

  if (!authed) {
    return `
      <div class="container settings-page">
        <section class="card settings-guest stack">
          <h1 class="settings-header__title">${esc(pickLabel('Sign in to manage settings', 'برای مدیریت تنظیمات وارد شوید'))}</h1>
          <p class="text-sm text-secondary">${esc(pickLabel('Configure your CS2 profile, Google Drive folder, daily UTC quota, and optional personal Gemini API key.', 'پروفایل CS2، پوشهٔ گوگل درایو، سهمیهٔ روزانهٔ UTC و کلید شخصی Gemini (اختیاری) خود را مدیریت کنید.'))}</p>
          <div>
            <button type="button" class="btn btn--primary" data-st-action="signin-google">
              ${esc(pickLabel('Sign in with Google', 'ورود با گوگل'))}
            </button>
          </div>
        </section>
      </div>`;
  }

  const needPwBanner = ctx.needPwChange
    ? `<div class="settings-alert settings-alert--danger" role="alert"><span>${esc(pickLabel('Action required: please change your temporary password below before using AI or Drive features.', 'اقدام ضروری: لطفاً پیش از استفاده از امکانات هوش مصنوعی و درایو، رمز عبور موقت خود را در بخش زیر تغییر دهید.'))}</span></div>`
    : '';

  const panelHtml =
    safeTab === 'drive'
      ? renderDriveTabHtml(ctx)
      : safeTab === 'sync'
        ? renderSyncTabHtml(ctx)
        : safeTab === 'byok'
          ? renderByokTabHtml(ctx)
          : safeTab === 'lobby'
            ? renderLobbyTabHtml(ctx)
            : renderProfileTabHtml(ctx);

  return `
    <div class="container settings-page">
      <header class="settings-header">
        <div>
          <h1 class="settings-header__title">${esc(pickLabel('Settings', 'تنظیمات'))}</h1>
          <p class="settings-header__sub">${esc(pickLabel('Manage your CS2 calibration, Google Drive storage, daily AI quota, and optional personal Gemini key.', 'کالیبراسیون CS2، ذخیره‌سازی گوگل درایو، سهمیهٔ روزانهٔ هوش مصنوعی و کلید شخصی Gemini را مدیریت کنید.'))}</p>
        </div>
        <div class="settings-header__meta">
          <button type="button" class="btn btn--ghost btn--sm" data-st-action="replay-tour">${esc(pickLabel('Site Tour', 'راهنمای برنامه'))}</button>
          ${ctx.byok?.enabled ? `<span class="status-label status-label--ok">${esc(t('quota.byokActiveBadge', {}, 'BYOK Active'))}</span>` : ''}
        </div>
      </header>

      ${needPwBanner}

      <div class="settings-layout">
        ${renderNavHtml(safeTab, ctx)}
        <div class="settings-panel" role="tabpanel">
          ${panelHtml}
        </div>
      </div>
    </div>`;
}
