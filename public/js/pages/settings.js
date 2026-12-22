/* MatchMind CS2 Unified 4-Tab Settings Page (v2.0)
 * Tabs: Profile (SteamID64 / Rank / Role / Maps / Language / Password),
 *       Google Drive (CS2 Data RAM-only token, Sync, Legacy Migration, Member-only Summary Toggle),
 *       Quota & BYOK (3-bucket UTC Quota Card + Encrypted Gemini Key AIza••••1234 + Test/Delete/3-Step Guide),
 *       Lobby Link (Optional subtle CS2L- invite code linking / unlinking).
 * Zero secrets, BYOK keys, or OAuth tokens are ever stored in localStorage or sessionStorage.
 */
import { get, post, rpc } from '../core/api.js';
import {
  changePassword,
  clearSteamPersonaFromSession,
  ensureByokRestoredFromVault,
  getActivePlayer,
  getSession,
  getUserVault,
  isAuthenticated,
  isLobbyMemberSession,
  isVerifiedFirebaseSession,
  linkLobbyInvite,
  logout,
  mustChangePassword,
  refreshQuotaAndByok,
  saveUserVaultPatch,
  signInWithGoogle,
  syncSteamProfileForCurrentUser,
  unlinkLobbyGoogle,
} from '../core/auth.js';
import {
  connectPersonalDrive,
  deletePersonalDriveCs2DataFolder,
  disconnectPersonalDrive,
  getDriveState,
  loadMatchesIndex,
  loadServerSummaryStatus,
  migrateLegacyDriveData,
  requestLegacyDriveAccessToken,
  setPersonalSummarySharing,
  subscribeDriveState,
  syncPersonalDriveHint,
} from '../core/drive.js';
import { getState, setByokState, setQuota, setSteamProfile, setUserVault, subscribe } from '../core/state.js';
import {
  esc,
  fmtDate,
  fmtDigits,
  getLocale,
  scrollToPageTopInstant,
  showConfirmModal,
  syncDocumentLocale,
  t,
  toast,
} from '../core/ui.js';
import {
  ACTIVE_DUTY_MAPS,
  FACEIT_TIERS,
  PREMIER_TIERS,
  ROLES,
  resolveBenchmarkTierId,
} from '../components/onboarding-modal.js';
import { renderQuotaCardHtml } from '../components/quota-bar.js';
import { confirmLogoutWithPendingDemo } from './upload.js';

export const SETTINGS_TABS = ['profile', 'drive', 'byok', 'lobby'];

const STEAM_ID64_RE = /^7656119[0-9]{10}$/;

function pickLabel(en, fa) {
  return getLocale() === 'fa' ? fa : en;
}

function fmtDateTime(value) {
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

function renderNavHtml(activeTab, { byok, needPwChange }) {
  const items = [
    { id: 'profile', icon: '👤', label: pickLabel('Profile & Rank', 'پروفایل و رنک'), dot: needPwChange ? 'warn' : '' },
    { id: 'drive', icon: '🗂️', label: pickLabel('Google Drive', 'گوگل درایو'), dot: '' },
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

function renderTierSectionInnerHtml(profileDraft) {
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

function renderProfileTabHtml(ctx) {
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

function renderDriveTabHtml(ctx) {
  const { drive, isMember, busy } = ctx;
  const auth = drive?.auth || {};
  const connected = Boolean(auth.hasToken);
  const email = String(auth.email || '').trim();
  const matchCount = Array.isArray(drive?.matches) ? drive.matches.length : 0;
  const syncedAt = drive?.lastSyncedAt ? fmtDateTime(drive.lastSyncedAt) : pickLabel('Not synced yet', 'هنوز همگام نشده');

  const statusBadge = connected
    ? `<span class="status-label status-label--ok">${esc(pickLabel('Connected (RAM)', 'متصل (حافظهٔ موقت)'))}</span>`
    : `<span class="status-label status-label--warn">${esc(pickLabel('Not Connected', 'متصل نیست'))}</span>`;

  const errorBanner = drive?.error
    ? `<div class="settings-alert settings-alert--danger" role="alert"><span>${esc(drive.error)}</span></div>`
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

      <div class="settings-stat-grid">
        <div class="settings-stat">
          <div class="settings-stat__label">${esc(pickLabel('Google Account', 'حساب گوگل'))}</div>
          <div class="settings-stat__value dir-ltr">${esc(email || pickLabel('Not linked', 'متصل نیست'))}</div>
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

function renderByokTabHtml(ctx) {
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

function renderLobbyTabHtml(ctx) {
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

export async function mount(container, { router } = {}) {
  if (!container) return () => {};

  const queryTab =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('tab')
      : 'profile';

  let activeTab = normalizeSettingsTab(mustChangePassword() ? 'profile' : queryTab);
  let showKey = false;
  let editingSteam = false;
  let byokMsg = '';
  let byokTone = '';
  let lobbyMsg = '';
  let lobbyTone = '';
  let autoSaveText = '';
  let autoSaveTone = '';
  let autoSaveTimer = null;
  let autoSaveSeq = 0;
  let destroyed = false;

  const busy = {
    profile: false,
    name: false,
    steam: false,
    password: false,
    drive: false,
    summary: false,
    migrate: false,
    byok: '',
    lobby: false,
    deleteAccount: false,
  };

  let profileDraft = buildProfileDraft(
    typeof window !== 'undefined' ? window.CS2Firebase?.getState?.()?.profile || null : null,
    getActivePlayer()
  );
  {
    const vaultSteam = String(getUserVault?.()?.steamId64 || '').trim();
    if (!profileDraft.steamId64 && STEAM_ID64_RE.test(vaultSteam)) {
      profileDraft.steamId64 = vaultSteam;
      profileDraft.steamInput = vaultSteam;
      profileDraft.steamStatus = 'verified';
    }
  }

  const getContext = () => {
    const state = getState();
    const session = getSession();
    const player = getActivePlayer();
    const spSlice = state.steamProfile || {};
    return {
      authenticated: isAuthenticated(),
      activeTab,
      session,
      player,
      profileDraft,
      editingSteam,
      steamProfile: spSlice.profile || null,
      steamProfileLoading: Boolean(spSlice.loading),
      steamProfileError: String(spSlice.error || ''),
      isMember: isLobbyMemberSession(),
      isFirebase: isVerifiedFirebaseSession(),
      needPwChange: mustChangePassword(),
      locale: getLocale(),
      drive: getDriveState(),
      quota: state.quota,
      byok: state.byok,
      showKey,
      busy,
      byokMsg,
      byokTone,
      lobbyMsg,
      lobbyTone,
      autoSaveText,
      autoSaveTone,
    };
  };

  const render = () => {
    if (destroyed) return;
    const preserveIds = [
      'st-steam-input',
      'st-display-name',
      'st-byok-input',
      'st-invite-code',
      'st-pw-current',
      'st-pw-new',
      'st-pw-confirm',
    ];
    const savedValues = {};
    let activeId = '';
    let selStart = null;
    let selEnd = null;
    if (typeof document !== 'undefined' && document.activeElement && container.contains(document.activeElement)) {
      activeId = document.activeElement.id || '';
      try {
        selStart = document.activeElement.selectionStart;
        selEnd = document.activeElement.selectionEnd;
      } catch {}
    }
    for (const id of preserveIds) {
      const el = container.querySelector(`#${id}`);
      if (el) savedValues[id] = el.value;
    }

    container.innerHTML = renderSettingsPageHtml(getContext());

    for (const [id, val] of Object.entries(savedValues)) {
      const el = container.querySelector(`#${id}`);
      if (el && val !== undefined && el.value !== val) {
        // Only override profile inputs when user had typed something non-empty or actively focused
        if (id === 'st-steam-input' || id === 'st-display-name') {
          if (id === activeId || val !== '') el.value = val;
        } else {
          el.value = val;
        }
      }
    }
    if (activeId) {
      const nextActive = container.querySelector(`#${activeId}`);
      if (nextActive && typeof nextActive.focus === 'function') {
        nextActive.focus({ preventScroll: true });
        try {
          if (selStart != null && selEnd != null) nextActive.setSelectionRange(selStart, selEnd);
        } catch {}
      }
    }
  };

  const syncTabUrl = (tab) => {
    if (typeof window === 'undefined' || !window.history?.replaceState) return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
  };

  let hydratedAuth = false;
  const hydrateAsyncData = async () => {
    if (!isAuthenticated()) return;
    hydratedAuth = true;
    try {
      await refreshQuotaAndByok();
      const byokRes = await rpc('playerByokGet');
      if (byokRes?.ok) {
        if (byokRes.byok) setByokState(byokRes.byok);
        if (byokRes.quota) setQuota(byokRes.quota);
        if (byokRes.vault) {
          setUserVault(byokRes.vault);
          const vSteam = String(byokRes.vault.steamId64 || '').trim();
          if (!profileDraft.steamId64 && STEAM_ID64_RE.test(vSteam)) {
            profileDraft.steamId64 = vSteam;
            profileDraft.steamInput = vSteam;
            profileDraft.steamStatus = 'verified';
          }
        }
        if (
          byokRes.byokVault?.ct &&
          isVerifiedFirebaseSession() &&
          typeof window.CS2Firebase?.saveByokVault === 'function' &&
          window.CS2Firebase?.getState?.()?.byokVault?.ct !== byokRes.byokVault.ct
        ) {
          void window.CS2Firebase.saveByokVault(byokRes.byokVault).catch(() => {});
        }
      }
      if (!byokRes?.byok?.enabled) {
        await ensureByokRestoredFromVault();
      }
    } catch {}
    if (isLobbyMemberSession()) {
      try {
        await loadServerSummaryStatus();
      } catch {}
    }
    if (!destroyed) render();
    if (profileDraft.steamId64 && STEAM_ID64_RE.test(profileDraft.steamId64)) {
      void syncSteamProfileForCurrentUser({ steamId64: profileDraft.steamId64, force: false });
    }
  };

  const setAutoSaveStatus = (text, tone = '') => {
    autoSaveText = text;
    autoSaveTone = tone;
    const el = container.querySelector('#st-autosave-status');
    if (!el) return;
    el.textContent = text;
    el.className = 'text-xs ' + (tone === 'ok' ? 'text-success' : tone === 'danger' ? 'text-danger' : 'text-muted');
  };

  const commitProfileAutoSave = async () => {
    if (destroyed) return;
    const seq = ++autoSaveSeq;
    setAutoSaveStatus(pickLabel('Saving...', 'در حال ذخیره...'), '');
    try {
      const vaultSaved = isAuthenticated()
        ? await saveUserVaultPatch({ steamId64: profileDraft.steamId64 || '' })
        : null;
      if (isVerifiedFirebaseSession() && typeof window.CS2Firebase?.updateUserProfile === 'function') {
        await window.CS2Firebase.updateUserProfile({
          steamId64: profileDraft.steamId64 || '',
          rankSystem: profileDraft.rankSystem,
          rankLabel: profileDraft.rankSystem === 'unranked' ? '' : profileDraft.rankLabel,
          rankTierId: profileDraft.rankSystem === 'unranked' ? 'unranked' : profileDraft.rankTierId,
          mainRole: profileDraft.mainRole,
          preferredMaps: profileDraft.preferredMaps.slice(0, 9),
          onboardingCompleted: true,
        });
      } else if (!vaultSaved) {
        setAutoSaveStatus(
          pickLabel('Sign in with Google to auto-save.', 'برای ذخیرهٔ خودکار با گوگل وارد شوید.'),
          ''
        );
        return;
      }
      if (destroyed || seq !== autoSaveSeq) return;
      setAutoSaveStatus(pickLabel('Saved ✓', 'ذخیره شد ✓'), 'ok');
    } catch (err) {
      if (destroyed || seq !== autoSaveSeq) return;
      const msg = err?.message || pickLabel('Auto-save failed.', 'ذخیرهٔ خودکار ناموفق بود.');
      setAutoSaveStatus(msg, 'danger');
      toast(msg, 'danger');
    }
  };

  const scheduleProfileAutoSave = ({ immediate = false } = {}) => {
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    if (immediate) {
      void commitProfileAutoSave();
      return;
    }
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null;
      void commitProfileAutoSave();
    }, 180);
  };

  const handleResolveSteam = async () => {
    const inputEl = container.querySelector('#st-steam-input');
    const raw = String(inputEl?.value || '').trim();
    profileDraft.steamInput = raw;
    if (!raw) {
      profileDraft.steamId64 = '';
      profileDraft.steamStatus = '';
      profileDraft.steamMsg = '';
      editingSteam = false;
      await saveUserVaultPatch({ steamId64: '' }).catch(() => {});
      await clearSteamPersonaFromSession().catch(() => {});
      const revertedSession = getSession();
      profileDraft.displayName = String(
        revertedSession?.user?.displayName || revertedSession?.player?.name || profileDraft.displayName || ''
      );
      render();
      return;
    }
    if (STEAM_ID64_RE.test(raw)) {
      profileDraft.steamId64 = raw;
      profileDraft.steamStatus = 'verified';
      profileDraft.steamMsg = t('onboarding.steamResolvedOk', { id: raw }, `Steam ID verified: ${raw}`);
      editingSteam = false;
      setSteamProfile({ loading: true, steamId64: raw, profile: null, error: '', fetchedAt: 0 });
      render();
      scheduleProfileAutoSave({ immediate: true });
      void syncSteamProfileForCurrentUser({ steamId64: raw, force: true });
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'steam-saved', steamId64: raw } }));
      }
      return;
    }
    busy.steam = true;
    render();
    if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'steam-busy' } }));
    }
    try {
      const res = await get(`/api/steam/resolve?input=${encodeURIComponent(raw)}`);
      if (res?.ok && res.steamId64) {
        profileDraft.steamId64 = String(res.steamId64);
        profileDraft.steamInput = profileDraft.steamId64;
        profileDraft.steamStatus = 'verified';
        profileDraft.steamMsg = t('onboarding.steamResolvedOk', { id: profileDraft.steamId64 }, `Steam ID verified: ${profileDraft.steamId64}`);
        editingSteam = false;
        setSteamProfile({ loading: true, steamId64: profileDraft.steamId64, profile: null, error: '', fetchedAt: 0 });
        scheduleProfileAutoSave({ immediate: true });
        void syncSteamProfileForCurrentUser({ steamId64: profileDraft.steamId64, force: true });
        if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
          window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'steam-saved', steamId64: profileDraft.steamId64 } }));
        }
      } else {
        profileDraft.steamStatus = 'error';
        profileDraft.steamMsg = t('onboarding.steamVanityNotResolved', {}, 'Could not auto-resolve that custom Steam link.');
        if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
          window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'steam-done', ok: false } }));
        }
      }
    } catch (err) {
      profileDraft.steamStatus = 'error';
      profileDraft.steamMsg = err?.message || t('onboarding.steamInvalidErr', {}, 'Invalid Steam ID or URL.');
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'steam-done', ok: false } }));
      }
    } finally {
      busy.steam = false;
      render();
    }
  };

  const handleSaveProfile = async () => {
    scheduleProfileAutoSave({ immediate: true });
  };

  const handleRemoveSteam = async () => {
    const confirmed = await showConfirmModal({
      title: pickLabel('Remove Steam ID?', 'حذف استیم آیدی؟'),
      message: pickLabel(
        'Future demo uploads will ask you to pick your in-game player name manually until you save a Steam ID again.',
        'پس از حذف استیم آیدی، هنگام آپلود دمو نام‌های داخل بازی نمایش داده می‌شوند تا خودتان بازیکن خود را انتخاب کنید.'
      ),
      confirmText: pickLabel('Remove Steam ID', 'حذف استیم آیدی'),
      cancelText: pickLabel('Cancel', 'انصراف'),
      danger: true,
    });
    if (!confirmed) return;
    busy.steam = true;
    render();
    try {
      await saveUserVaultPatch({ steamId64: '' });
      await clearSteamPersonaFromSession();
      const revertedSession = getSession();
      profileDraft.steamId64 = '';
      profileDraft.steamInput = '';
      profileDraft.steamStatus = '';
      profileDraft.steamMsg = '';
      profileDraft.displayName = String(
        revertedSession?.user?.displayName || revertedSession?.player?.name || profileDraft.displayName || ''
      );
      editingSteam = false;
      toast(pickLabel('Steam ID removed.', 'استیم آیدی حذف شد.'), 'ok');
    } catch (err) {
      toast(err?.message || pickLabel('Failed to remove Steam ID.', 'حذف استیم آیدی ناموفق بود.'), 'danger');
    } finally {
      busy.steam = false;
      render();
    }
  };

  const handleSaveName = async () => {
    if (busy.name || !isLobbyMemberSession()) return;
    const nameEl = container.querySelector('#st-display-name');
    const name = String(nameEl?.value || '').trim();
    if (name.length < 2) {
      toast(pickLabel('Display name must be at least 2 characters.', 'نام باید حداقل ۲ کاراکتر باشد.'), 'danger');
      return;
    }
    busy.name = true;
    render();
    try {
      const res = await rpc('playerUpdateProfile', { name });
      if (res?.ok) {
        profileDraft.displayName = name;
        toast(pickLabel('Display name updated.', 'نام نمایشی به‌روزرسانی شد.'), 'ok');
      }
    } catch (err) {
      toast(err?.message || pickLabel('Failed to update name.', 'تغییر نام ناموفق بود.'), 'danger');
    } finally {
      busy.name = false;
      render();
    }
  };

  const handleByokSave = async () => {
    const inputEl = container.querySelector('#st-byok-input');
    const apiKey = String(inputEl?.value || '').trim();
    if (!apiKey) {
      byokMsg = t('byok.errEmpty', {}, 'Please enter a Gemini API key first.');
      byokTone = 'danger';
      render();
      return;
    }
    busy.byok = 'save';
    byokMsg = '';
    byokTone = '';
    render();
    if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'byok-busy', mode: 'save' } }));
    }
    try {
      const res = await rpc('playerSaveByok', { apiKey });
      if (res?.byok) setByokState(res.byok);
      if (res?.quota) setQuota(res.quota);
      if (res?.vault) setUserVault(res.vault);
      if (
        res?.byokVault?.ct &&
        isVerifiedFirebaseSession() &&
        typeof window.CS2Firebase?.saveByokVault === 'function'
      ) {
        await window.CS2Firebase.saveByokVault(res.byokVault).catch(() => {});
      }
      byokMsg = t('byok.savedOk', { masked: res?.byok?.maskedKey || 'AIza••••' }, 'Personal key verified and activated.');
      byokTone = 'ok';
      toast(byokMsg, 'ok');
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'byok-saved' } }));
      }
    } catch (err) {
      byokMsg = err?.message || t('byok.errGeneric', {}, 'Could not verify the API key.');
      byokTone = 'danger';
      toast(byokMsg, 'danger');
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'byok-done', ok: false } }));
      }
    } finally {
      busy.byok = '';
      render();
      const cleared = container.querySelector('#st-byok-input');
      if (cleared) cleared.value = '';
    }
  };

  const handleByokTest = async () => {
    const inputEl = container.querySelector('#st-byok-input');
    const apiKey = String(inputEl?.value || '').trim();
    busy.byok = 'test';
    byokMsg = '';
    byokTone = '';
    render();
    if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'byok-busy', mode: 'test' } }));
    }
    try {
      const res = await rpc('playerTestByok', apiKey ? { apiKey } : {});
      if (res?.byok) setByokState(res.byok);
      if (res?.quota) setQuota(res.quota);
      if (
        res?.byokVault?.ct &&
        isVerifiedFirebaseSession() &&
        typeof window.CS2Firebase?.saveByokVault === 'function'
      ) {
        void window.CS2Firebase.saveByokVault(res.byokVault).catch(() => {});
      }
      byokMsg = t('byok.testOk', { masked: res?.testedMaskedKey || res?.byok?.maskedKey || 'AIza••••' }, 'API key is valid and connected.');
      byokTone = 'ok';
      toast(byokMsg, 'ok');
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'byok-done', ok: true } }));
      }
    } catch (err) {
      byokMsg = err?.message || t('byok.errGeneric', {}, 'Key verification failed.');
      byokTone = 'danger';
      toast(byokMsg, 'danger');
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'byok-done', ok: false } }));
      }
    } finally {
      busy.byok = '';
      render();
    }
  };

  const handleByokDelete = async () => {
    const confirmed = await showConfirmModal({
      title: pickLabel('Remove Personal API Key?', 'حذف کلید شخصی Gemini؟'),
      message: pickLabel(
        'Your account will immediately return to the standard daily UTC quota.',
        'حساب شما فوراً به سهمیهٔ روزانهٔ استاندارد UTC برمی‌گردد.'
      ),
      confirmText: t('byok.removeBtn', {}, 'Remove Key Immediately'),
      cancelText: pickLabel('Cancel', 'انصراف'),
      danger: true,
    });
    if (!confirmed) return;
    busy.byok = 'delete';
    byokMsg = '';
    byokTone = '';
    render();
    try {
      const res = await rpc('playerDeleteByok');
      if (res?.byok) setByokState(res.byok);
      if (res?.quota) setQuota(res.quota);
      if (res?.vault) setUserVault(res.vault);
      if (
        isVerifiedFirebaseSession() &&
        typeof window.CS2Firebase?.deleteByokVault === 'function'
      ) {
        await window.CS2Firebase.deleteByokVault().catch(() => {});
      }
      byokMsg = t('byok.removedOk', {}, 'Personal key removed.');
      byokTone = 'ok';
      toast(byokMsg, 'ok');
    } catch (err) {
      byokMsg = err?.message || t('byok.errGeneric', {}, 'Failed to remove key.');
      byokTone = 'danger';
    } finally {
      busy.byok = '';
      render();
    }
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const tabBtn = target.closest('[data-settings-tab]');
    if (tabBtn) {
      activeTab = normalizeSettingsTab(tabBtn.getAttribute('data-settings-tab'));
      syncTabUrl(activeTab);
      render();
      if (!(typeof window !== 'undefined' && window.__CS2TourActive)) {
        scrollToPageTopInstant();
      }
      return;
    }

    const localeBtn = target.closest('[data-st-locale]');
    if (localeBtn) {
      const nextLocale = localeBtn.getAttribute('data-st-locale');
      if (nextLocale === 'en' || nextLocale === 'fa') {
        syncDocumentLocale(nextLocale);
        render();
        toast(nextLocale === 'fa' ? 'زبان به فارسی تغییر یافت.' : 'Language switched to English.', 'ok');
      }
      return;
    }

    const sysBtn = target.closest('[data-st-rank-sys]');
    if (sysBtn) {
      const nextSys = sysBtn.getAttribute('data-st-rank-sys');
      if (profileDraft.rankSystem === nextSys) return;
      profileDraft.rankSystem = nextSys;
      if (nextSys === 'premier') {
        profileDraft.rankLabel = PREMIER_TIERS[2].value;
        profileDraft.rankTierId = PREMIER_TIERS[2].tierId;
      } else if (nextSys === 'faceit') {
        profileDraft.rankLabel = FACEIT_TIERS[4].value;
        profileDraft.rankTierId = FACEIT_TIERS[4].tierId;
      } else {
        profileDraft.rankLabel = '';
        profileDraft.rankTierId = 'unranked';
      }
      container.querySelectorAll('[data-st-rank-sys]').forEach((btn) => {
        const active = btn.getAttribute('data-st-rank-sys') === nextSys;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      const tierSection = container.querySelector('#st-tier-section');
      if (tierSection) tierSection.innerHTML = renderTierSectionInnerHtml(profileDraft);
      scheduleProfileAutoSave({ immediate: true });
      return;
    }

    const rankBtn = target.closest('[data-st-rank-label]');
    if (rankBtn) {
      const nextLabel = rankBtn.getAttribute('data-st-rank-label') || '';
      profileDraft.rankLabel = nextLabel;
      profileDraft.rankTierId =
        rankBtn.getAttribute('data-st-tier-id') || resolveBenchmarkTierId(profileDraft.rankSystem, profileDraft.rankLabel);
      container.querySelectorAll('[data-st-rank-label]').forEach((btn) => {
        const active = btn.getAttribute('data-st-rank-label') === nextLabel;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      scheduleProfileAutoSave({ immediate: true });
      return;
    }

    const roleBtn = target.closest('[data-st-role]');
    if (roleBtn) {
      const nextRole = roleBtn.getAttribute('data-st-role') || 'flex';
      profileDraft.mainRole = nextRole;
      container.querySelectorAll('[data-st-role]').forEach((btn) => {
        const active = btn.getAttribute('data-st-role') === nextRole;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      scheduleProfileAutoSave({ immediate: true });
      return;
    }

    const mapBtn = target.closest('[data-st-map]');
    if (mapBtn) {
      const mapName = mapBtn.getAttribute('data-st-map') || '';
      if (profileDraft.preferredMaps.includes(mapName)) {
        profileDraft.preferredMaps = profileDraft.preferredMaps.filter((m) => m !== mapName);
      } else if (profileDraft.preferredMaps.length < 9) {
        profileDraft.preferredMaps = [...profileDraft.preferredMaps, mapName];
      }
      const isNowActive = profileDraft.preferredMaps.includes(mapName);
      mapBtn.classList.toggle('is-active', isNowActive);
      mapBtn.setAttribute('aria-pressed', isNowActive ? 'true' : 'false');
      const countEl = container.querySelector('#st-maps-count');
      if (countEl) {
        countEl.textContent = pickLabel(
          `Preferred Maps (${profileDraft.preferredMaps.length} / 9)`,
          `مپ‌های محبوب (${fmtDigits(profileDraft.preferredMaps.length)} / ۹)`
        );
      }
      scheduleProfileAutoSave();
      return;
    }

    const actionEl = target.closest('[data-st-action]');
    if (!actionEl) return;
    const action = actionEl.getAttribute('data-st-action');

    if (action === 'signin-google') {
      try {
        await signInWithGoogle();
        profileDraft = buildProfileDraft(window.CS2Firebase?.getState?.()?.profile || null, getActivePlayer());
        await hydrateAsyncData();
      } catch (err) {
        toast(err?.message || pickLabel('Sign-in failed.', 'ورود ناموفق بود.'), 'danger');
      }
    } else if (action === 'replay-tour') {
      const tourMod = await import('../components/workspace-tour.js');
      tourMod?.startWorkspaceTour?.({ router, force: true });
    } else if (action === 'logout') {
      const okToLogout = await confirmLogoutWithPendingDemo();
      if (!okToLogout) return;
      await logout();
      if (router?.navigate) router.navigate('/dashboard');
      else render();
    } else if (action === 'edit-steam') {
      editingSteam = true;
      profileDraft.steamInput = profileDraft.steamId64 || profileDraft.steamInput || '';
      profileDraft.steamMsg = '';
      render();
      const inp = container.querySelector('#st-steam-input');
      if (inp) { inp.focus(); inp.select?.(); }
    } else if (action === 'cancel-edit-steam') {
      editingSteam = false;
      profileDraft.steamInput = profileDraft.steamId64 || '';
      profileDraft.steamMsg = '';
      render();
    } else if (action === 'remove-steam') {
      await handleRemoveSteam();
    } else if (action === 'refresh-steam-profile') {
      if (profileDraft.steamId64 && STEAM_ID64_RE.test(profileDraft.steamId64)) {
        await syncSteamProfileForCurrentUser({ steamId64: profileDraft.steamId64, force: true });
      }
    } else if (action === 'resolve-steam') {
      await handleResolveSteam();
    } else if (action === 'save-profile') {
      await handleSaveProfile();
    } else if (action === 'save-name') {
      await handleSaveName();
    } else if (action === 'drive-connect' || action === 'drive-switch') {
      busy.drive = true;
      render();
      try {
        await connectPersonalDrive(action === 'drive-switch');
      } catch (err) {
        toast(err?.message || pickLabel('Could not connect Google Drive.', 'اتصال گوگل درایو ناموفق بود.'), 'danger');
      } finally {
        busy.drive = false;
        render();
      }
    } else if (action === 'delete-account') {
      const ok = await showConfirmModal({
        title: pickLabel('Permanently delete your account?', 'حذف دائمی حساب کاربری؟'),
        message: pickLabel(
          'All data stored in Admin Google Drive (encrypted vault, Steam ID, personal AI key) and your personal Google Drive (CS2 Data folder) will be permanently erased. Your account and previous data CANNOT be recovered.',
          'کلیه اطلاعات ثبت‌شده از شما در گوگل درایو ادمین (استیم آیدی، کلید هوش مصنوعی و تنظیمات رمزنگاری‌شده) و همچنین پوشهٔ شخصی CS2 Data در گوگل درایو خودتان به‌صورت دائمی پاک می‌شود. پس از حذف، امکان بازیابی حساب و داده‌ها وجود ندارد.'
        ),
        confirmText: pickLabel('Yes, Delete Everything', 'بله، همه‌چیز پاک شود'),
        cancelText: pickLabel('Cancel', 'انصراف'),
        danger: true,
      });
      if (!ok) return;
      busy.deleteAccount = true;
      render();
      try {
        // 1) Silently refresh Drive token if possible, then permanently delete CS2 Data folder from user's personal Google Drive
        await syncPersonalDriveHint({ autoRefresh: true }).catch(() => false);
        const driveDel = await deletePersonalDriveCs2DataFolder().catch(() => ({ ok: false, skipped: true }));
        // 2) Permanently delete encrypted user vault, BYOK key, and quota on Admin Drive / server
        await post('/api/player/delete-account', {});
        // 3) Permanently delete Firestore user docs & Firebase Auth account
        if (typeof window !== 'undefined' && typeof window.CS2Firebase?.deleteCurrentUserAccountData === 'function') {
          await window.CS2Firebase.deleteCurrentUserAccountData().catch(() => {});
        }
        // 4) Clear local per-UID tour / onboarding flags
        try {
          const s = getState().session;
          const uid = String(s?.user?.uid || s?.player?.id || '').trim();
          if (uid && typeof localStorage !== 'undefined') {
            localStorage.removeItem(`cs2_tour_dismissed_v1:${uid}`);
            localStorage.removeItem(`cs2_onboarded_${uid}`);
          }
          if (uid && typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem(`cs2_tour_remind_later_v1:${uid}`);
          }
        } catch {}
        await logout();
        const msg = driveDel?.skipped
          ? pickLabel(
              'Account and server/Admin Drive data deleted. (Personal Drive was not connected; remove CS2 Data manually if needed.)',
              'حساب کاربری و اطلاعات سرور و درایو ادمین پاک شدند. (گوگل درایو شخصی متصل نبود؛ در صورت وجود پوشه CS2 Data می‌توانید دستی حذفش کنید.)'
            )
          : pickLabel(
              'Account and all data in Admin Drive and personal Google Drive were permanently deleted.',
              'حساب کاربری و تمامی اطلاعات در گوگل درایو ادمین و گوگل درایو شخصی شما به‌طور کامل حذف شدند.'
            );
        toast(msg, 'ok');
        const targetHome = getLocale() === 'fa' ? '/fa' : '/';
        if (typeof window !== 'undefined') window.location.assign(targetHome);
      } catch (err) {
        toast(err?.message || pickLabel('Account deletion failed.', 'حذف حساب کاربری ناموفق بود.'), 'danger');
      } finally {
        busy.deleteAccount = false;
        render();
      }
    } else if (action === 'drive-sync') {
      busy.drive = true;
      render();
      try {
        await loadMatchesIndex({ forceReload: true, createIfMissing: true });
        toast(pickLabel('Matches index synced.', 'فهرست مسابقات همگام‌سازی شد.'), 'ok');
      } catch (err) {
        toast(err?.message || pickLabel('Sync failed.', 'همگام‌سازی ناموفق بود.'), 'danger');
      } finally {
        busy.drive = false;
        render();
      }
    } else if (action === 'drive-disconnect') {
      const ok = await showConfirmModal({
        title: pickLabel('Disconnect Google Drive?', 'قطع اتصال گوگل درایو؟'),
        message: pickLabel(
          'Your files remain safe in your Drive. Only the in-memory browser token is cleared.',
          'فایل‌های شما در درایو محفوظ می‌مانند و تنها توکن موقت حافظهٔ مرورگر پاک می‌شود.'
        ),
        confirmText: pickLabel('Disconnect', 'قطع اتصال'),
        cancelText: pickLabel('Cancel', 'انصراف'),
        danger: true,
      });
      if (!ok) return;
      await disconnectPersonalDrive();
      render();
    } else if (action === 'drive-migrate') {
      busy.migrate = true;
      render();
      try {
        const legacy = await requestLegacyDriveAccessToken();
        if (legacy?.token) {
          await migrateLegacyDriveData({ token: legacy.token, email: legacy.email });
          toast(pickLabel('Legacy migration completed.', 'انتقال داده‌های قدیمی انجام شد.'), 'ok');
        }
      } catch (err) {
        toast(err?.message || pickLabel('Migration failed.', 'انتقال داده‌ها ناموفق بود.'), 'danger');
      } finally {
        busy.migrate = false;
        render();
      }
    } else if (action === 'byok-toggle-vis') {
      showKey = !showKey;
      const prevVal = container.querySelector('#st-byok-input')?.value || '';
      render();
      const nextInp = container.querySelector('#st-byok-input');
      if (nextInp) nextInp.value = prevVal;
    } else if (action === 'byok-test') {
      await handleByokTest();
    } else if (action === 'byok-delete') {
      await handleByokDelete();
    } else if (action === 'lobby-unlink') {
      const ok = await showConfirmModal({
        title: pickLabel('Unlink Google Account?', 'قطع اتصال حساب گوگل؟'),
        message: pickLabel(
          'Your account will return to a standard personal workspace. Your Drive files stay intact.',
          'حساب شما به فضای شخصی استاندارد برمی‌گردد و فایل‌های درایو شما دست‌نخورده می‌مانند.'
        ),
        confirmText: pickLabel('Unlink', 'قطع اتصال'),
        cancelText: pickLabel('Cancel', 'انصراف'),
        danger: true,
      });
      if (!ok) return;
      busy.lobby = true;
      lobbyMsg = '';
      lobbyTone = '';
      render();
      try {
        await unlinkLobbyGoogle();
        lobbyMsg = pickLabel('Google account unlinked.', 'اتصال حساب گوگل قطع شد.');
        lobbyTone = 'ok';
        toast(lobbyMsg, 'ok');
      } catch (err) {
        lobbyMsg = err?.message || pickLabel('Could not unlink account.', 'قطع اتصال ناموفق بود.');
        lobbyTone = 'danger';
      } finally {
        busy.lobby = false;
        render();
      }
    }
  };

  const onChange = async (ev) => {
    const target = ev.target;
    if (!target || target.id !== 'st-summary-toggle' || !isLobbyMemberSession()) return;
    const enabled = Boolean(target.checked);
    busy.summary = true;
    render();
    try {
      await setPersonalSummarySharing(enabled);
      toast(
        enabled
          ? pickLabel('Summary sharing enabled.', 'اشتراک خلاصه فعال شد.')
          : pickLabel('Summary sharing disabled.', 'اشتراک خلاصه غیرفعال شد.'),
        'ok'
      );
    } catch (err) {
      toast(err?.message || pickLabel('Could not update sharing setting.', 'تغییر وضعیت اشتراک ناموفق بود.'), 'danger');
    } finally {
      busy.summary = false;
      render();
    }
  };

  const onSubmit = async (ev) => {
    const form = ev.target;
    if (!form) return;
    if (form.id === 'st-byok-form') {
      ev.preventDefault();
      await handleByokSave();
    } else if (form.id === 'st-password-form') {
      ev.preventDefault();
      const cur = container.querySelector('#st-pw-current')?.value || '';
      const nextPw = container.querySelector('#st-pw-new')?.value || '';
      const conf = container.querySelector('#st-pw-confirm')?.value || '';
      busy.password = true;
      render();
      try {
        await changePassword({ currentPassword: cur, newPassword: nextPw, confirmPassword: conf });
        toast(t('authFlow.pwSavedToast', {}, pickLabel('Password updated.', 'رمز عبور با موفقیت تغییر کرد.')), 'ok');
      } catch (err) {
        toast(err?.message || t('authFlow.pwSaveErr', {}, pickLabel('Failed to change password.', 'تغییر رمز عبور ناموفق بود.')), 'danger');
      } finally {
        busy.password = false;
        render();
      }
    } else if (form.id === 'st-lobby-form') {
      ev.preventDefault();
      const code = String(container.querySelector('#st-invite-code')?.value || '').trim();
      if (!code) {
        lobbyMsg = pickLabel('Please enter an invite code.', 'لطفاً کد دعوت را وارد کنید.');
        lobbyTone = 'danger';
        render();
        return;
      }
      busy.lobby = true;
      lobbyMsg = '';
      lobbyTone = '';
      render();
      try {
        await linkLobbyInvite(code);
        lobbyMsg = pickLabel('Invite code linked successfully.', 'کد دعوت با موفقیت متصل شد.');
        lobbyTone = 'ok';
        toast(lobbyMsg, 'ok');
      } catch (err) {
        lobbyMsg = err?.message || pickLabel('Invalid or expired invite code.', 'کد دعوت نامعتبر یا منقضی است.');
        lobbyTone = 'danger';
      } finally {
        busy.lobby = false;
        render();
      }
    }
  };

  const onInput = (ev) => {
    const target = ev.target;
    if (!target) return;
    if (target.id === 'st-steam-input') {
      profileDraft.steamInput = String(target.value || '');
    } else if (target.id === 'st-display-name') {
      profileDraft.displayName = String(target.value || '');
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  container.addEventListener('input', onInput);
  container.addEventListener('submit', onSubmit);

  const syncDraftFromExternal = (snap) => {
    const fbSteam = String(
      window.CS2Firebase?.getState?.()?.profile?.steamId64 || snap?.steamProfile?.steamId64 || ''
    ).trim();
    if (!editingSteam && STEAM_ID64_RE.test(fbSteam) && !profileDraft.steamId64) {
      profileDraft.steamId64 = fbSteam;
      profileDraft.steamInput = fbSteam;
      profileDraft.steamStatus = 'verified';
    }
    const pName = String(snap?.session?.player?.name || '').trim();
    if (pName && document.activeElement?.id !== 'st-display-name') {
      profileDraft.displayName = pName;
    }
  };

  const unsubState = subscribe((snap, changedKeys = []) => {
    if (!hydratedAuth && isAuthenticated()) {
      void hydrateAsyncData();
    }
    syncDraftFromExternal(snap);
    const keys = Array.isArray(changedKeys) ? changedKeys : [];
    const quotaOnly = keys.length > 0 && keys.every((k) => k === 'quota');
    if (quotaOnly && activeTab === 'profile') return;
    render();
  }, ['session', 'quota', 'byok', 'steamProfile']);
  const unsubDrive = subscribeDriveState(() => {
    if (activeTab === 'profile') return;
    render();
  });

  render();
  void hydrateAsyncData();

  return () => {
    destroyed = true;
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    container.removeEventListener('click', onClick);
    container.removeEventListener('change', onChange);
    container.removeEventListener('input', onInput);
    container.removeEventListener('submit', onSubmit);
    unsubState();
    unsubDrive();
    const inp = container.querySelector('#st-byok-input');
    if (inp) inp.value = '';
  };
}
