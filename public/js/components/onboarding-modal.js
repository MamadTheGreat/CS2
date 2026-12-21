/* MatchMind CS2 30-Second First-Run Onboarding Modal (v2.0)
 * 3-step calibration wizard: SteamID64 (optional), Premier/FACEIT rank, Role & Core Maps.
 * Saves to Firestore user profile when verified Firebase session is active.
 */
import { get } from '../core/api.js';
import { isVerifiedFirebaseSession } from '../core/auth.js';
import { esc, fmtDigits, lockBodyScroll, t, toast, unlockBodyScroll } from '../core/ui.js';

export const ACTIVE_DUTY_MAPS = [
  'Mirage',
  'Inferno',
  'Dust2',
  'Nuke',
  'Ancient',
  'Anubis',
  'Overpass',
  'Train',
  'Vertigo',
];

export const ROLES = ['entry', 'awper', 'support', 'lurker', 'igl', 'flex'];

export const PREMIER_TIERS = [
  { labelKey: 'premier_1k_5k', value: '1k – 5k', tierId: 'tier_1' },
  { labelKey: 'premier_5k_10k', value: '5k – 10k', tierId: 'tier_2' },
  { labelKey: 'premier_10k_15k', value: '10k – 15k', tierId: 'tier_3' },
  { labelKey: 'premier_15k_20k', value: '15k – 20k', tierId: 'tier_4' },
  { labelKey: 'premier_20k_25k', value: '20k – 25k', tierId: 'tier_5' },
  { labelKey: 'premier_25k_30k', value: '25k – 30k', tierId: 'tier_6' },
  { labelKey: 'premier_30k_plus', value: '30k+', tierId: 'tier_7' },
];

export const FACEIT_TIERS = [
  { labelKey: 'faceit_1', value: 'Lvl 1', tierId: 'tier_1' },
  { labelKey: 'faceit_2', value: 'Lvl 2', tierId: 'tier_1' },
  { labelKey: 'faceit_3', value: 'Lvl 3', tierId: 'tier_2' },
  { labelKey: 'faceit_4', value: 'Lvl 4', tierId: 'tier_2' },
  { labelKey: 'faceit_5', value: 'Lvl 5', tierId: 'tier_3' },
  { labelKey: 'faceit_6', value: 'Lvl 6', tierId: 'tier_3' },
  { labelKey: 'faceit_7', value: 'Lvl 7', tierId: 'tier_4' },
  { labelKey: 'faceit_8', value: 'Lvl 8', tierId: 'tier_4' },
  { labelKey: 'faceit_9', value: 'Lvl 9', tierId: 'tier_5' },
  { labelKey: 'faceit_10', value: 'Lvl 10', tierId: 'tier_6' },
  { labelKey: 'faceit_10_high', value: 'Lvl 10 (2500+)', tierId: 'tier_7' },
];

const DISMISSED_KEY = 'cs2_onboarding_dismissed_v1';
const STEAM_ID64_RE = /^7656119[0-9]{10}$/;

export function resolveBenchmarkTierId(system, label) {
  if (system === 'premier') {
    const match = PREMIER_TIERS.find((x) => x.value === label || x.labelKey === label);
    return match ? match.tierId : 'tier_3';
  }
  if (system === 'faceit') {
    const match = FACEIT_TIERS.find((x) => x.value === label || x.labelKey === label);
    return match ? match.tierId : 'tier_3';
  }
  return 'unranked';
}

export function normalizeOnboardingDraft(profile = null) {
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

  return {
    steamInput: String(src.steamId64 || ''),
    steamId64: STEAM_ID64_RE.test(String(src.steamId64 || '')) ? String(src.steamId64) : '',
    steamStatus: STEAM_ID64_RE.test(String(src.steamId64 || '')) ? 'verified' : '',
    steamMsg: '',
    rankSystem,
    rankLabel,
    rankTierId,
    mainRole,
    preferredMaps,
  };
}

export function shouldOpenOnboarding(profile = null) {
  if (!profile || profile.onboardingCompleted) return false;
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DISMISSED_KEY) === '1') {
      return false;
    }
  } catch {}
  return true;
}

function renderStepBodyHtml(draft, step) {
  if (step === 1) {
    const statusCls = draft.steamStatus === 'verified' ? 'text-success' : draft.steamStatus === 'error' ? 'text-danger' : 'text-muted';
    return `
      <div class="stack stack--sm">
        <h3>${esc(t('onboarding.step1Title', {}, 'Your Steam Identity (Optional)'))}</h3>
        <p class="text-sm text-secondary">${esc(t('onboarding.step1Desc', {}, 'Add your 17-digit SteamID64 or Steam profile link so personal demo matching is faster.'))}</p>
      </div>
      <div class="field">
        <label class="field__label" for="ob-steam-input">${esc(t('onboarding.steamLabel', {}, 'SteamID64 or Steam Profile URL'))}</label>
        <div class="onboarding-steam-row">
          <input class="input dir-ltr num" id="ob-steam-input" type="text" value="${esc(draft.steamInput)}" placeholder="${esc(t('onboarding.steamPlaceholder', {}, '76561198012345678 or steamcommunity.com/id/...'))}" autocomplete="off">
          <button type="button" class="btn btn--outline" data-ob-action="resolve-steam">${esc(t('onboarding.steamResolveBtn', {}, 'Verify Link'))}</button>
        </div>
        <p class="field__hint">${esc(t('onboarding.steamHint', {}, 'Paste your Steam profile URL or 17-digit ID starting with 7656119. You can skip this step anytime.'))}</p>
        ${draft.steamMsg ? `<p class="text-xs ${statusCls}" id="ob-steam-msg">${esc(draft.steamMsg)}</p>` : '<p class="text-xs" id="ob-steam-msg" hidden></p>'}
      </div>`;
  }

  if (step === 2) {
    const tierOptions =
      draft.rankSystem === 'premier'
        ? PREMIER_TIERS
        : draft.rankSystem === 'faceit'
          ? FACEIT_TIERS
          : [];
    const tierGridHtml = tierOptions.length
      ? `<div class="field">
          <span class="field__label">${esc(t('onboarding.rankLevelLabel', {}, 'Current Rating or Level'))}</span>
          <div class="onboarding-chip-grid">
            ${tierOptions
              .map((opt) => {
                const active = draft.rankLabel === opt.value || draft.rankLabel === opt.labelKey;
                const label = t(`onboarding.${opt.labelKey}`, {}, opt.value);
                return `<button type="button" class="filter-btn onboarding-chip${active ? ' is-active' : ''}" data-ob-rank-label="${esc(opt.value)}" data-ob-tier-id="${esc(opt.tierId)}" aria-pressed="${active ? 'true' : 'false'}"><span class="dir-ltr">${esc(label)}</span></button>`;
              })
              .join('')}
          </div>
          <p class="field__hint">${esc(t('onboarding.tierLabel', { tier: fmtDigits(draft.rankTierId.replace('tier_', 'Tier ')) }, `Benchmark tier: ${draft.rankTierId}`))}</p>
        </div>`
      : `<p class="text-sm text-secondary card card--surface-2">${esc(t('onboarding.rankTierUnrankedNote', {}, 'While unranked, the coach uses a balanced mid-competitive baseline.'))}</p>`;

    return `
      <div class="stack stack--sm">
        <h3>${esc(t('onboarding.step2Title', {}, 'Current Competitive Rank'))}</h3>
        <p class="text-sm text-secondary">${esc(t('onboarding.step2Desc', {}, 'Choosing your rank system lets the AI Coach tailor advice and drills to your competitive tier.'))}</p>
      </div>
      <div class="field">
        <span class="field__label">${esc(t('onboarding.rankSystemLabel', {}, 'Rank System'))}</span>
        <div class="segmented" role="group" aria-label="${esc(t('onboarding.rankSystemLabel', {}, 'Rank System'))}">
          <button type="button" class="filter-btn${draft.rankSystem === 'premier' ? ' is-active' : ''}" data-ob-rank-sys="premier" aria-pressed="${draft.rankSystem === 'premier' ? 'true' : 'false'}">${esc(t('onboarding.rankPremier', {}, 'Premier'))}</button>
          <button type="button" class="filter-btn${draft.rankSystem === 'faceit' ? ' is-active' : ''}" data-ob-rank-sys="faceit" aria-pressed="${draft.rankSystem === 'faceit' ? 'true' : 'false'}">${esc(t('onboarding.rankFaceit', {}, 'FACEIT'))}</button>
          <button type="button" class="filter-btn${draft.rankSystem === 'unranked' ? ' is-active' : ''}" data-ob-rank-sys="unranked" aria-pressed="${draft.rankSystem === 'unranked' ? 'true' : 'false'}">${esc(t('onboarding.rankUnranked', {}, 'Unranked / Later'))}</button>
        </div>
      </div>
      ${tierGridHtml}`;
  }

  const rolesHtml = ROLES.map((role) => {
    const active = draft.mainRole === role;
    return `
      <button type="button" class="onboarding-role-card${active ? ' is-active' : ''}" data-ob-role="${esc(role)}" aria-pressed="${active ? 'true' : 'false'}">
        <strong>${esc(t(`onboarding.role_${role}`, {}, role))}</strong>
        <span class="text-xs text-muted">${esc(t(`onboarding.role_${role}_desc`, {}, ''))}</span>
      </button>`;
  }).join('');

  const mapsHtml = ACTIVE_DUTY_MAPS.map((mapName) => {
    const active = draft.preferredMaps.includes(mapName);
    return `<button type="button" class="filter-btn onboarding-chip${active ? ' is-active' : ''}" data-ob-map="${esc(mapName)}" aria-pressed="${active ? 'true' : 'false'}"><span class="dir-ltr">${esc(mapName)}</span></button>`;
  }).join('');

  return `
    <div class="stack stack--sm">
      <h3>${esc(t('onboarding.step3Title', {}, 'Main Role & Core Maps'))}</h3>
      <p class="text-sm text-secondary">${esc(t('onboarding.step3Desc', {}, 'Pick your primary role and the maps you play most.'))}</p>
    </div>
    <div class="field">
      <span class="field__label">${esc(t('onboarding.roleLabel', {}, 'Primary Role'))}</span>
      <div class="onboarding-role-grid">${rolesHtml}</div>
    </div>
    <div class="field">
      <span class="field__label">${esc(t('onboarding.mapsLabel', { count: fmtDigits(draft.preferredMaps.length) }, `Preferred Maps (${draft.preferredMaps.length} / 9)`))}</span>
      <div class="onboarding-chip-grid">${mapsHtml}</div>
      <p class="field__hint">${esc(t('onboarding.mapsHint', {}, 'Optional — select the Active Duty maps you focus on.'))}</p>
    </div>`;
}

export function renderOnboardingModalHtml(draft, step = 1, { editMode = false } = {}) {
  const safeStep = Math.max(1, Math.min(3, Number(step) || 1));
  const titleText = editMode
    ? t('onboarding.editTitle', {}, 'Edit CS2 Profile & Rank')
    : t('onboarding.kicker', {}, 'Quick Setup · ~30 Seconds');
  const counterText = t(
    'onboarding.stepCounter',
    { current: fmtDigits(safeStep), total: fmtDigits(3) },
    `Step ${safeStep} of 3`
  );

  const dotsHtml = [1, 2, 3]
    .map((n) => `<span class="onboarding-dot${n === safeStep ? ' is-active' : n < safeStep ? ' is-done' : ''}"></span>`)
    .join('');

  return `
    <div class="modal modal--lg" role="dialog" aria-modal="true" aria-label="${esc(t('onboarding.modalAria', {}, 'Quick MatchMind CS2 Profile Setup'))}">
      <div class="modal__head">
        <div>
          <span class="text-xs text-accent">${esc(titleText)}</span>
          <div class="cluster onboarding-progress-row">
            <span class="text-xs text-muted">${esc(counterText)}</span>
            <div class="onboarding-dots" aria-hidden="true">${dotsHtml}</div>
          </div>
        </div>
        <button type="button" class="modal__close" data-ob-action="skip" aria-label="${esc(t('onboarding.skipForNow', {}, 'Close'))}">✕</button>
      </div>
      <div class="modal__body stack" id="ob-modal-body">
        ${renderStepBodyHtml(draft, safeStep)}
        <p class="text-xs text-danger" id="ob-modal-error" hidden></p>
      </div>
      <div class="modal__foot cluster--between">
        <button type="button" class="btn btn--ghost btn--sm" data-ob-action="skip">${esc(t('onboarding.skipForNow', {}, 'Skip to Dashboard'))}</button>
        <div class="cluster">
          ${safeStep > 1 ? `<button type="button" class="btn btn--outline" data-ob-action="back">${esc(t('onboarding.backBtn', {}, 'Back'))}</button>` : ''}
          ${
            safeStep < 3
              ? `<button type="button" class="btn btn--primary" data-ob-action="next">${esc(t('onboarding.nextBtn', {}, 'Next'))}</button>`
              : `<button type="button" class="btn btn--primary" data-ob-action="save">${esc(t('onboarding.saveBtn', {}, 'Save & Start'))}</button>`
          }
        </div>
      </div>
    </div>`;
}

export function openOnboardingModal({
  profile = null,
  editMode = false,
  onSaved = null,
  onSkipped = null,
} = {}) {
  if (typeof document === 'undefined') return Promise.resolve(null);
  const root = document.getElementById('modal-root');
  if (!root) return Promise.resolve(null);

  const draft = normalizeOnboardingDraft(profile);
  let step = 1;
  let saving = false;
  const prevFocused = document.activeElement;

  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop is-open';

    const paint = () => {
      backdrop.innerHTML = renderOnboardingModalHtml(draft, step, { editMode });
    };

    const setError = (msg) => {
      const el = backdrop.querySelector('#ob-modal-error');
      if (!el) return;
      el.textContent = msg;
      el.hidden = !msg;
    };

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown);
      unlockBodyScroll();
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        try {
          prevFocused.focus();
        } catch {}
      }
      resolve(result);
    };

    const handleSkip = () => {
      try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(DISMISSED_KEY, '1');
      } catch {}
      if (!editMode) {
        toast(t('onboarding.skippedToast', {}, 'You can complete your CS2 profile anytime from Settings.'), 'info');
      }
      if (typeof onSkipped === 'function') onSkipped();
      finish({ skipped: true });
    };

    const handleResolveSteam = async () => {
      const inputEl = backdrop.querySelector('#ob-steam-input');
      const raw = String(inputEl?.value || '').trim();
      draft.steamInput = raw;
      if (!raw) {
        draft.steamId64 = '';
        draft.steamStatus = '';
        draft.steamMsg = '';
        paint();
        return;
      }
      if (STEAM_ID64_RE.test(raw)) {
        draft.steamId64 = raw;
        draft.steamStatus = 'verified';
        draft.steamMsg = t('onboarding.steamResolvedOk', { id: raw }, `Steam ID verified: ${raw}`);
        paint();
        return;
      }
      const btn = backdrop.querySelector('[data-ob-action="resolve-steam"]');
      if (btn) {
        btn.disabled = true;
        btn.textContent = t('onboarding.steamResolving', {}, 'Checking...');
      }
      try {
        const res = await get(`/api/steam/resolve?input=${encodeURIComponent(raw)}`);
        if (res?.ok && res.steamId64) {
          draft.steamId64 = String(res.steamId64);
          draft.steamInput = draft.steamId64;
          draft.steamStatus = 'verified';
          draft.steamMsg = t('onboarding.steamResolvedOk', { id: draft.steamId64 }, `Steam ID verified: ${draft.steamId64}`);
        } else {
          draft.steamStatus = 'error';
          draft.steamMsg = t('onboarding.steamVanityNotResolved', {}, 'Could not auto-resolve that custom Steam link.');
        }
      } catch (err) {
        draft.steamStatus = 'error';
        draft.steamMsg = err?.message || t('onboarding.steamInvalidErr', {}, 'Invalid Steam ID or URL.');
      }
      paint();
    };

    const handleSave = async () => {
      if (saving) return;
      saving = true;
      setError('');
      const btn = backdrop.querySelector('[data-ob-action="save"]');
      if (btn) {
        btn.disabled = true;
        btn.textContent = t('onboarding.savingBtn', {}, 'Saving...');
      }

      const payload = {
        steamId64: draft.steamId64 || '',
        rankSystem: draft.rankSystem,
        rankLabel: draft.rankSystem === 'unranked' ? '' : draft.rankLabel,
        rankTierId: draft.rankSystem === 'unranked' ? 'unranked' : draft.rankTierId,
        mainRole: draft.mainRole,
        preferredMaps: draft.preferredMaps.slice(0, 9),
        onboardingCompleted: true,
      };

      try {
        if (payload.steamId64) {
          const authMod = await import('../core/auth.js');
          await authMod.saveUserVaultPatch?.({ steamId64: payload.steamId64 });
        }
        if (isVerifiedFirebaseSession() && typeof window.CS2Firebase?.updateUserProfile === 'function') {
          await window.CS2Firebase.updateUserProfile(payload);
        }
        toast(t('onboarding.savedToast', {}, 'CS2 profile saved and applied to your AI Coach.'), 'ok');
        if (typeof onSaved === 'function') onSaved(payload);
        finish(payload);
      } catch (err) {
        saving = false;
        setError(err?.message || t('onboarding.saveErr', {}, 'Could not save your settings.'));
        if (btn) {
          btn.disabled = false;
          btn.textContent = t('onboarding.saveBtn', {}, 'Save & Start');
        }
      }
    };

    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        handleSkip();
      }
    };

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) {
        handleSkip();
        return;
      }
      const target = ev.target;
      if (!target || !target.closest) return;

      const sysBtn = target.closest('[data-ob-rank-sys]');
      if (sysBtn) {
        const nextSys = sysBtn.getAttribute('data-ob-rank-sys');
        draft.rankSystem = nextSys;
        if (nextSys === 'premier') {
          draft.rankLabel = PREMIER_TIERS[2].value;
          draft.rankTierId = PREMIER_TIERS[2].tierId;
        } else if (nextSys === 'faceit') {
          draft.rankLabel = FACEIT_TIERS[4].value;
          draft.rankTierId = FACEIT_TIERS[4].tierId;
        } else {
          draft.rankLabel = '';
          draft.rankTierId = 'unranked';
        }
        paint();
        return;
      }

      const rankBtn = target.closest('[data-ob-rank-label]');
      if (rankBtn) {
        draft.rankLabel = rankBtn.getAttribute('data-ob-rank-label') || '';
        draft.rankTierId = rankBtn.getAttribute('data-ob-tier-id') || resolveBenchmarkTierId(draft.rankSystem, draft.rankLabel);
        paint();
        return;
      }

      const roleBtn = target.closest('[data-ob-role]');
      if (roleBtn) {
        draft.mainRole = roleBtn.getAttribute('data-ob-role') || 'flex';
        paint();
        return;
      }

      const mapBtn = target.closest('[data-ob-map]');
      if (mapBtn) {
        const mapName = mapBtn.getAttribute('data-ob-map') || '';
        if (draft.preferredMaps.includes(mapName)) {
          draft.preferredMaps = draft.preferredMaps.filter((m) => m !== mapName);
        } else if (draft.preferredMaps.length < 9) {
          draft.preferredMaps = [...draft.preferredMaps, mapName];
        }
        paint();
        return;
      }

      const actionBtn = target.closest('[data-ob-action]');
      if (!actionBtn) return;
      const action = actionBtn.getAttribute('data-ob-action');

      if (action === 'skip') handleSkip();
      else if (action === 'back' && step > 1) {
        step -= 1;
        paint();
      } else if (action === 'next' && step < 3) {
        if (step === 1) {
          const inp = backdrop.querySelector('#ob-steam-input');
          if (inp) {
            const raw = inp.value.trim();
            draft.steamInput = raw;
            if (STEAM_ID64_RE.test(raw)) {
              draft.steamId64 = raw;
              draft.steamStatus = 'verified';
            }
          }
        }
        step += 1;
        paint();
      } else if (action === 'resolve-steam') {
        void handleResolveSteam();
      } else if (action === 'save') {
        void handleSave();
      }
    });

    document.addEventListener('keydown', onKeyDown);
    lockBodyScroll();
    paint();
    root.appendChild(backdrop);
  });
}

export function maybeShowOnboarding(firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null) {
  const profile = firebaseApi?.getState?.()?.profile || null;
  if (!isVerifiedFirebaseSession(firebaseApi) || !shouldOpenOnboarding(profile)) {
    return null;
  }
  return openOnboardingModal({ profile, editMode: false });
}
