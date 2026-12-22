/* MatchMind CS2 Unified 4-Tab Settings Page Controller (v2.0)
 * Thin event/state controller + barrel re-exporting ./settings/settings-tabs.js.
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
  fmtDigits,
  getLocale,
  scrollToPageTopInstant,
  showConfirmModal,
  syncDocumentLocale,
  t,
  toast,
} from '../core/ui.js';
import {
  FACEIT_TIERS,
  PREMIER_TIERS,
  resolveBenchmarkTierId,
} from '../components/onboarding-modal.js';
import { confirmLogoutWithPendingDemo } from './upload.js';
import {
  SETTINGS_TABS,
  STEAM_ID64_RE,
  buildProfileDraft,
  normalizeSettingsTab,
  pickLabel,
  renderSettingsPageHtml,
  renderTierSectionInnerHtml,
} from './settings/settings-tabs.js';

export {
  SETTINGS_TABS,
  normalizeSettingsTab,
  buildProfileDraft,
  renderSettingsPageHtml,
};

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
