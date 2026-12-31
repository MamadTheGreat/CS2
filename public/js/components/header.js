/* MatchMind CS2 Workspace Sticky Header & Mobile 5-Icon Bottom Nav Component (v2.0)
 * Renders max 5 personal tabs + hairline divider + balanced 5v5 Showcase link,
 * compact UTC quota pill, EN|FA switcher, and avatar menu with sign-out.
 * Strictly isolated from /admin and friendly lobby member PII.
 */
import {
  isAuthenticated,
  isLobbyMemberSession,
  logout,
  signInWithGoogle,
} from '../core/auth.js';
import { getState, subscribe } from '../core/state.js';
import { esc, getLocale, t, toast } from '../core/ui.js';
import { getQuotaSummaryText, renderQuotaPillHtml } from './quota-bar.js';
import { confirmLogoutWithPendingDemo } from '../pages/upload.js';

const ICON_SVG = {
  dashboard:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>',
  matches:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>',
  maps:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>',
  lineups:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="18" r="2.5"/><path d="M8.2 16.2C10.8 12.2 13.6 9.4 17.5 6.8"/><polyline points="14.5 5.8 18.4 6.2 17.9 10.1"/><circle cx="18.8" cy="6.4" r="1.4"/></svg>',
  coach:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 2.7 1.5 5 3.8 6.2V18a2 2 0 0 0 2 2h2.4a2 2 0 0 0 2-2v-2.8C17.5 14 19 11.7 19 9a7 7 0 0 0-7-7Z"/><path d="M9.5 22h5"/></svg>',
  upload:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
};

export function getWorkspaceNavItems() {
  return [
    {
      key: 'dashboard',
      href: '/dashboard',
      label: t('nav.dashboard', {}, 'Dashboard'),
      mobLabel: t('nav.homeMob', {}, 'Home'),
      icon: ICON_SVG.dashboard,
    },
    {
      key: 'matches',
      href: '/matches',
      label: t('nav.matchesTab', {}, 'Matches'),
      mobLabel: t('nav.matchesMobShort', {}, 'Matches'),
      icon: ICON_SVG.matches,
    },
    {
      key: 'maps',
      href: '/maps',
      label: t('nav.mapsTab', {}, 'Maps'),
      mobLabel: t('nav.mapsMobShort', {}, 'Maps'),
      icon: ICON_SVG.maps,
    },
    {
      key: 'lineups',
      href: '/lineups',
      label: t('nav.lineupsTab', {}, 'Lineups'),
      mobLabel: t('nav.lineupsMobShort', {}, 'Lineups'),
      icon: ICON_SVG.lineups,
    },
    {
      key: 'coach',
      href: '/coach',
      label: t('nav.coachTab', {}, 'AI Coach'),
      mobLabel: t('nav.coachMobShort', {}, 'Coach'),
      icon: ICON_SVG.coach,
    },
    {
      key: 'upload',
      href: '/upload',
      label: t('nav.uploadTab', {}, 'Upload'),
      mobLabel: t('nav.uploadMobShort', {}, 'Upload'),
      icon: ICON_SVG.upload,
      isUpload: true,
    },
  ];
}

function getInitials(name = '') {
  const clean = String(name || '').trim();
  if (!clean) return 'CS';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function renderVerifiedClubBadgeHtml() {
  const verifiedTitle = t('nav.verifiedClubMember', {}, 'Official 5v5 Club Member');
  return `<span class="verified-club-badge" title="${esc(verifiedTitle)}" aria-label="${esc(verifiedTitle)}">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#1d9bf0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z"/>
      <path fill="#ffffff" d="M10.5 16.2l-3.7-3.7 1.4-1.4 2.3 2.3 5.3-5.3 1.4 1.4-6.7 6.7z"/>
    </svg>
  </span>`;
}

export function renderAvatarMenuHtml({ session, quota, byok, isMember, menuOpen = false } = {}) {
  const player = session?.player || null;
  if (!player) {
    return `<button type="button" class="btn btn--primary btn--sm" data-header-signin>${esc(t('nav.signIn', {}, 'Sign in'))}</button>`;
  }

  const displayName = String(player.name || session?.user?.displayName || 'Player');
  const subtitle = String(
    session?.user?.email ||
      (isMember ? t('nav.lobby5v5', {}, '5v5 Club') : t('nav.dashboard', {}, 'Personal Workspace'))
  );
  const rawPhoto = String(
    session?.user?.photoURL || session?.user?.avatarUrl || player.avatarUrl || player.image || ''
  ).trim();
  const safePhoto = /^https:\/\//i.test(rawPhoto) || /^\/assets\//i.test(rawPhoto) ? rawPhoto : '';
  const avatarInner = safePhoto
    ? `<img src="${esc(safePhoto)}" alt="" width="32" height="32" referrerpolicy="no-referrer">`
    : `<span class="avatar-initials" aria-hidden="true">${esc(getInitials(displayName))}</span>`;

  const quotaLine = getQuotaSummaryText(quota, byok);
  const clubLabel = t('nav.lobby5v5', {}, '5v5 Club');
  const verifiedBadgeHtml = isMember ? renderVerifiedClubBadgeHtml() : '';

  return `
    <div class="menu-anchor" data-avatar-menu>
      <button
        type="button"
        class="avatar-btn${isMember ? ' avatar-btn--club' : ''}"
        data-avatar-toggle
        aria-haspopup="menu"
        aria-expanded="${menuOpen ? 'true' : 'false'}"
        aria-label="${esc(displayName)}"
      >${avatarInner}</button>
      <div class="dropdown-menu${menuOpen ? ' is-open' : ''}" role="menu" data-avatar-dropdown>
        <div class="dropdown-head">
          <span class="dropdown-name">${esc(displayName)}${verifiedBadgeHtml}</span>
          <span class="dropdown-sub truncate">${esc(subtitle)}</span>
          ${quotaLine ? `<span class="dropdown-sub quota-menu-line">${esc(quotaLine)}</span>` : ''}
        </div>
        <a class="dropdown-item" href="/settings" role="menuitem" data-nav-link data-menu-close>
          <span>${esc(t('nav.settingsTab', {}, 'Settings'))}</span>
        </a>
        ${isMember ? `<a class="dropdown-item dropdown-item--club" href="/lobby" role="menuitem" data-nav-link data-menu-close><span class="showcase-dot" aria-hidden="true"></span><span>${esc(clubLabel)}</span></a>` : ''}
        <button type="button" class="dropdown-item dropdown-item--danger" role="menuitem" data-header-signout>
          <span>${esc(t('nav.signOut', {}, 'Sign out'))}</span>
        </button>
      </div>
    </div>`;
}

export function renderHeaderHtml({
  activeNavKey = 'dashboard',
  session = null,
  quota = null,
  byok = null,
  locale = getLocale(),
  isMember = false,
  menuOpen = false,
} = {}) {
  const navItems = getWorkspaceNavItems();
  const isAuthed = Boolean(session?.token && session?.player);
  const clubLabel = t('nav.lobby5v5', {}, '5v5 Club');
  const clubActive = activeNavKey === 'lobby';
  const clubLinkHtml = isMember
    ? `<span class="shell-nav-divider" aria-hidden="true"></span>
        <a class="showcase-link showcase-link--member${clubActive ? ' is-active' : ''}" href="/lobby" data-nav-link data-nav-key="lobby"${clubActive ? ' aria-current="page"' : ''}>
          <span class="showcase-dot" aria-hidden="true"></span>
          <span>${esc(clubLabel)}</span>
        </a>`
    : '';

  const linksHtml = navItems
    .map((item) => {
      const active = activeNavKey === item.key;
      const cls = `shell-nav-link${item.isUpload ? ' shell-nav-link--upload' : ''}${active ? ' is-active' : ''}`;
      return `<a class="${cls}" href="${esc(item.href)}" data-nav-link data-nav-key="${esc(item.key)}"${active ? ' aria-current="page"' : ''}>${esc(item.label)}</a>`;
    })
    .join('');

  const quotaPillHtml = isAuthed ? renderQuotaPillHtml(quota, byok, { href: '/settings?tab=byok' }) : '';
  const avatarHtml = renderAvatarMenuHtml({ session, quota, byok, isMember, menuOpen });

  return `
    <div class="header-inner">
      <a class="brand-link" href="/dashboard" data-nav-link>
        <img class="brand-logo" src="/assets/seo/brand-logo-128.webp" alt="" width="34" height="34">
        <span class="brand-wordmark">MatchMind CS2</span>
      </a>
      <nav class="shell-nav" aria-label="${esc(t('nav.desktopAria', {}, 'Primary workspace navigation'))}">
        ${linksHtml}
        ${clubLinkHtml}
      </nav>
      <div class="header-actions">
        ${quotaPillHtml}
        <div class="lang-switch" role="group" aria-label="Language switcher">
          <button type="button" class="lang-btn${locale === 'en' ? ' is-active' : ''}" data-app-locale="en" aria-pressed="${locale === 'en' ? 'true' : 'false'}">EN</button>
          <button type="button" class="lang-btn${locale === 'fa' ? ' is-active' : ''}" data-app-locale="fa" aria-pressed="${locale === 'fa' ? 'true' : 'false'}">FA</button>
        </div>
        ${avatarHtml}
      </div>
    </div>`;
}

export function renderMobileBottomNavHtml(activeNavKey = 'dashboard') {
  const navItems = getWorkspaceNavItems();
  return navItems
    .map((item) => {
      const active = activeNavKey === item.key;
      return `<a class="mob-nav-item${active ? ' is-active' : ''}" href="${esc(item.href)}" data-nav-link data-nav-key="${esc(item.key)}"${active ? ' aria-current="page"' : ''}>${item.icon}<span>${esc(item.mobLabel)}</span></a>`;
    })
    .join('');
}

export function mountHeader(initialCtx = {}) {
  if (typeof document === 'undefined') return { update: () => {}, destroy: () => {} };

  const headerEl = document.getElementById('app-header');
  const mobNavEl = document.getElementById('mob-bottom-nav');
  if (!headerEl) return { update: () => {}, destroy: () => {} };

  let activeNavKey = String(initialCtx?.route?.navKey || 'dashboard');
  let menuOpen = false;
  const router = initialCtx?.router || null;

  const render = () => {
    const snap = getState();
    const locale = getLocale();
    const isMember = isAuthenticated() && isLobbyMemberSession();

    headerEl.innerHTML = renderHeaderHtml({
      activeNavKey,
      session: snap.session,
      quota: snap.quota,
      byok: snap.byok,
      locale,
      isMember,
      menuOpen,
    });

    if (mobNavEl) {
      mobNavEl.setAttribute('aria-label', t('nav.mobileAria', {}, 'Mobile workspace navigation'));
      mobNavEl.innerHTML = renderMobileBottomNavHtml(activeNavKey);
    }
  };

  const setMenuOpen = (next) => {
    menuOpen = Boolean(next);
    const dd = headerEl.querySelector('[data-avatar-dropdown]');
    const toggle = headerEl.querySelector('[data-avatar-toggle]');
    if (dd) dd.classList.toggle('is-open', menuOpen);
    if (toggle) toggle.setAttribute('aria-expanded', menuOpen ? 'true' : 'false');
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
      try {
        window.dispatchEvent(new window.CustomEvent('cs2:tour-event', { detail: { type: 'avatar-toggled', open: menuOpen } }));
      } catch {}
    }
  };

  const onHeaderClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    if (target.closest('[data-avatar-toggle]')) {
      ev.stopPropagation();
      setMenuOpen(!menuOpen);
      return;
    }

    if (target.closest('[data-menu-close]')) {
      setMenuOpen(false);
      return;
    }

    if (target.closest('[data-header-signout]')) {
      setMenuOpen(false);
      const okToLogout = await confirmLogoutWithPendingDemo();
      if (!okToLogout) return;
      await logout();
      const targetHome = getLocale() === 'fa' ? '/fa' : '/';
      if (typeof window !== 'undefined') window.location.assign(targetHome);
      return;
    }

    const signInBtn = target.closest('[data-header-signin]');
    if (signInBtn) {
      signInBtn.disabled = true;
      try {
        await signInWithGoogle({ locale: getLocale() });
        if (router && typeof router.navigate === 'function') {
          void router.navigate('/dashboard', { replace: true });
        }
      } catch (err) {
        toast(err?.message || t('entry.loginFailedErr', {}, 'Google sign-in failed.'), 'danger');
        signInBtn.disabled = false;
      }
    }
  };

  const onDocumentClick = (ev) => {
    if (!menuOpen) return;
    if (!ev.target?.closest?.('[data-avatar-menu]')) {
      setMenuOpen(false);
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && menuOpen) {
      setMenuOpen(false);
      const toggle = headerEl.querySelector('[data-avatar-toggle]');
      if (toggle && typeof toggle.focus === 'function') toggle.focus();
    }
  };

  headerEl.addEventListener('click', onHeaderClick);
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onKeyDown);

  const unsub = subscribe(
    () => {
      render();
    },
    ['session', 'quota', 'byok', 'ui']
  );

  render();

  return {
    update: (nextCtx) => {
      if (nextCtx?.route?.navKey) activeNavKey = String(nextCtx.route.navKey);
      menuOpen = false;
      render();
    },
    destroy: () => {
      unsub();
      headerEl.removeEventListener('click', onHeaderClick);
      document.removeEventListener('click', onDocumentClick);
      document.removeEventListener('keydown', onKeyDown);
    },
  };
}
