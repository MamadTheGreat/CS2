/* MatchMind CS2 Interactive First-Run Spotlight Tour (v2.0)
 * Guided interactive walkthrough with:
 * - Direct start at welcome + opening Settings via the profile avatar (no nav-intro slides)
 * - 4-pane blurred backdrop keeping target elements (and multi-element unions like .match-tabs + .match-panel) sharp & clickable
 * - Smart popover placement strictly inside the largest surrounding blurred region
 * - Non-blocking waiting mode during Steam ID checks, Gemini BYOK verification, demo upload/processing, and player selection
 * - Auto-advance on real interactive clicks/completions without redundant "Next" buttons
 */
import { isAuthenticated, mustChangePassword } from '../core/auth.js';
import { getState, setChatState, subscribe } from '../core/state.js';
import { esc, fmtDigits, getLocale } from '../core/ui.js';

const DISMISSED_PREFIX = 'cs2_tour_dismissed_v1:';
const REMIND_PREFIX = 'cs2_tour_remind_later_v1:';
const CUTOUT_PAD = 8;

let activeCtrl = null;
let eventBridgeBound = false;

function getCurrentUidKey() {
  const s = getState().session;
  const uid = String(s?.user?.uid || s?.player?.id || '').trim();
  return uid || 'anon';
}

export function isTourDismissed(uid = getCurrentUidKey()) {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(`${DISMISSED_PREFIX}${uid}`) === '1';
    }
  } catch {}
  return false;
}

export function setTourDismissed(uid = getCurrentUidKey(), dismissed = true) {
  try {
    if (typeof localStorage !== 'undefined') {
      const k = `${DISMISSED_PREFIX}${uid}`;
      if (dismissed) localStorage.setItem(k, '1');
      else localStorage.removeItem(k);
    }
  } catch {}
}

export function isTourRemindLater(uid = getCurrentUidKey()) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem(`${REMIND_PREFIX}${uid}`) === '1';
    }
  } catch {}
  return false;
}

export function setTourRemindLater(uid = getCurrentUidKey()) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`${REMIND_PREFIX}${uid}`, '1');
    }
  } catch {}
}

export function clearAllTourRemindLater() {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const toRemove = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(REMIND_PREFIX)) toRemove.push(k);
    }
    for (const k of toRemove) sessionStorage.removeItem(k);
  } catch {}
}

export function isTourActive() {
  return Boolean(activeCtrl && typeof window !== 'undefined' && window.__CS2TourActive);
}

/**
 * Prefer Steam persona name (if linked and fetched), otherwise registered first name.
 */
export function getTourGreetingName() {
  const isFa = getLocale() === 'fa';
  const snap = getState();
  const steamName = String(
    snap.steamProfile?.profile?.personaname ||
      snap.steamProfile?.profile?.personaName ||
      snap.steamProfile?.profile?.displayName ||
      snap.steamProfile?.profile?.name ||
      ''
  ).trim();
  if (steamName) {
    return steamName.split(/\s+/)[0].slice(0, 28);
  }
  const rawName = String(
    snap.session?.player?.name ||
      snap.session?.user?.displayName ||
      ''
  ).trim();
  if (rawName) {
    return rawName.split(/\s+/)[0].slice(0, 28);
  }
  return isFa ? 'دوست عزیز' : 'player';
}

function isMobileViewport() {
  return typeof window !== 'undefined' && window.innerWidth <= 900;
}

function isElementVisible(el, { ignoreOpacity = false } = {}) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  const cs = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(el) : null;
  if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || (!ignoreOpacity && Number(cs.opacity) === 0))) return false;
  return true;
}

function queryVisibleTarget(selectorSpec, opts = {}) {
  if (typeof document === 'undefined' || !selectorSpec) return null;
  const candidates = Array.isArray(selectorSpec) ? selectorSpec : String(selectorSpec).split(',');
  for (const raw of candidates) {
    const sel = raw.trim();
    if (!sel) continue;
    try {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        if (isElementVisible(el, opts)) return el;
      }
    } catch {}
  }
  return null;
}

function resolveTargetUnion(step) {
  if (!step || !step.targetUnion) return null;
  const spec = typeof step.targetUnion === 'function' ? step.targetUnion() : step.targetUnion;
  return Array.isArray(spec) && spec.length ? spec : null;
}

function resolveTargetElements(step) {
  if (!step || typeof document === 'undefined') return [];
  const unionSpecs = resolveTargetUnion(step);
  if (unionSpecs) {
    const els = [];
    for (const spec of unionSpecs) {
      const ignoreOpacity = Boolean(step.ignoreOpacityForUnion) || String(spec).includes('.is-open');
      const found = queryVisibleTarget(spec, { ignoreOpacity });
      if (found && !els.includes(found)) els.push(found);
    }
    if (els.length) return els;
  }
  const selector = resolveStepSelector(step);
  const el = queryVisibleTarget(selector);
  return el ? [el] : [];
}

function getLatestMatchId() {
  const matches = getState().matches;
  if (!Array.isArray(matches) || !matches.length) return '';
  const first = matches[0];
  return String(first?.id || '').trim();
}

function hasSavedSteamId() {
  const snap = getState();
  const s1 = String(snap.userVault?.steamId64 || '').trim();
  const s2 = String(snap.steamProfile?.steamId64 || '').trim();
  const s3 = typeof window !== 'undefined'
    ? String(window.CS2Firebase?.getState?.()?.profile?.steamId64 || '').trim()
    : '';
  return /^7656119\d{10}$/.test(s1 || s2 || s3);
}

function hasPersonalAiKey() {
  return Boolean(getState().byok?.enabled);
}

function pick(en, fa) {
  return getLocale() === 'fa' ? fa : en;
}

/**
 * Ordered interactive tour definition (starts directly at welcome + Settings avatar).
 * Interactive steps auto-advance when the user performs the action — no redundant "Next" button.
 */
function buildTourSteps() {
  const getMatchDetailRoute = () => {
    const id = getLatestMatchId();
    return id ? `/matches/${encodeURIComponent(id)}` : '/matches';
  };

  return [
    // --- STAGE 1: Welcome + Avatar -> Settings -> Steam ID ---
    {
      id: 'avatar_settings',
      stage: 1,
      route: null,
      actionMode: 'interactive',
      ignoreOpacityForUnion: true,
      targetUnion: () => {
        if (typeof document !== 'undefined' && document.querySelector('[data-avatar-dropdown].is-open')) {
          return ['[data-avatar-toggle]', '[data-avatar-dropdown].is-open'];
        }
        return ['[data-avatar-toggle]'];
      },
      pulseHint: () => {
        if (typeof document !== 'undefined' && document.querySelector('[data-avatar-dropdown].is-open')) {
          return '[data-avatar-dropdown].is-open a[href="/settings"]';
        }
        return '[data-avatar-toggle]';
      },
      stageLabel: () => pick('Step 1 · Profile & Steam', 'مرحله ۱ · پروفایل و استیم'),
      title: (name) => {
        const menuOpen = typeof document !== 'undefined' && Boolean(document.querySelector('[data-avatar-dropdown].is-open'));
        return menuOpen
          ? pick('Select Settings', 'گزینه «تنظیمات» را انتخاب کنید')
          : pick(`Welcome, ${name}! Open Profile`, `خوش آمدی، ${name}! پروفایل را باز کنید`);
      },
      body: () => {
        const menuOpen = typeof document !== 'undefined' && Boolean(document.querySelector('[data-avatar-dropdown].is-open'));
        return menuOpen
          ? pick(
              'Great! Now click the highlighted “Settings” option inside the menu.',
              'عالی! حالا روی گزینه هایلایت‌شده «تنظیمات» در منوی بازشده کلیک کنید.'
            )
          : pick(
              'Tap your round profile icon in the corner to open your account menu.',
              'برای شروع، روی آیکون گرد پروفایل در گوشه صفحه بزنید تا منوی حساب باز شود.'
            );
      },
    },
    {
      id: 'settings_steam',
      stage: 1,
      route: '/settings?tab=profile',
      ensureSettingsTab: 'profile',
      actionMode: 'skippable',
      skipLabel: () => (hasSavedSteamId() ? pick('Continue', 'ادامه') : pick('Skip for now', 'رد کردن فعلاً')),
      target: '#settings-steam-card',
      scrollTarget: '#st-steam-input, #st-steam-saved-box, #settings-steam-card',
      scrollFraction: 0.48,
      stageLabel: () => pick('Step 1 · Profile & Steam', 'مرحله ۱ · پروفایل و استیم'),
      title: () => pick('Connect Your Steam ID', 'وارد کردن استیم آیدی'),
      body: () =>
        pick(
          'Entering your Steam ID only reads your public CS2 profile — no extra Steam login or password is required.',
          'با وارد کردن استیم آیدی فقط اطلاعات عمومی (پابلیک) استیم شما دریافت می‌شود و هیچ لاگین اضافه‌ای انجام نمی‌شود.'
        ),
      hint: () => {
        if (hasSavedSteamId()) {
          return {
            tone: 'is-ok',
            text: pick(
              'Steam ID is already saved! Tap Continue to proceed.',
              'استیم آیدی شما ذخیره شده است. برای ادامه روی «ادامه» بزنید.'
            ),
          };
        }
        return {
          tone: 'is-info',
          text: pick(
            'Use the Steam buttons inside this card, paste your profile link, and save. Or skip for now.',
            'با دکمه‌های استیم داخل کادر لینک پروفایل خود را کپی و ذخیره کنید؛ پس از ذخیره خودکار به مرحله بعد می‌رویم.'
          ),
        };
      },
    },

    // --- STAGE 2: Quota & BYOK Tab -> Gemini Key -> Quota Feedback ---
    {
      id: 'settings_byok_tab',
      stage: 2,
      route: '/settings?tab=profile',
      ensureSettingsTab: 'profile',
      actionMode: 'interactive',
      target: '[data-settings-tab="byok"]',
      pulseHint: '[data-settings-tab="byok"]',
      stageLabel: () => pick('Step 2 · AI Quota & Key', 'مرحله ۲ · سهمیه و کلید AI'),
      title: () => pick('Open Quota & BYOK Tab', 'باز کردن تب سهمیه'),
      body: () =>
        pick(
          'Click the highlighted “Quota & BYOK” tab to see your daily AI usage and optional free Gemini key.',
          'روی تب «سهمیه و BYOK» کلیک کنید تا وضعیت سهمیه و بخش کلید شخصی جمینی باز شود.'
        ),
    },
    {
      id: 'settings_byok_card',
      stage: 2,
      route: '/settings?tab=byok',
      ensureSettingsTab: 'byok',
      actionMode: 'skippable',
      skipLabel: () => (hasPersonalAiKey() ? pick('Continue', 'ادامه') : pick('Skip for now', 'رد کردن فعلاً')),
      target: '#settings-byok-card',
      scrollTarget: '#st-byok-form, #settings-byok-card',
      scrollFraction: 0.48,
      preferredPlacement: 'top',
      stageLabel: () => pick('Step 2 · AI Quota & Key', 'مرحله ۲ · سهمیه و کلید AI'),
      title: () => pick('Personal Gemini Key (Free & Unlimited)', 'کلید شخصی هوش مصنوعی'),
      body: () =>
        pick(
          'Follow the quick guide inside this box to add a free Gemini API key and unlock unlimited AI coaching.',
          'با انجام مراحل داخل این کادر می‌توانید کلید رایگان جمینی خود را ثبت کنید تا بدون محدودیت روزانه از مربی هوشمند استفاده کنید.'
        ),
      hint: () => {
        if (hasPersonalAiKey()) {
          return {
            tone: 'is-ok',
            text: pick(
              'Personal key is active! Daily AI limit is removed.',
              'کلید شخصی شما فعال است و محدودیت روزانه برداشته شده است.'
            ),
          };
        }
        return {
          tone: 'is-info',
          text: pick(
            'Saving a key automatically advances the tour. You can also skip and add it later.',
            'پس از بررسی و ذخیره کلید به‌صورت خودکار به مرحله بعد می‌رویم، یا می‌توانید فعلاً رد کنید.'
          ),
        };
      },
    },
    {
      id: 'settings_quota_feedback',
      stage: 2,
      route: '/settings?tab=byok',
      ensureSettingsTab: 'byok',
      actionMode: 'continue',
      continueLabel: () => pick('Continue', 'ادامه'),
      target: () => (hasPersonalAiKey() ? '#settings-byok-card' : '#settings-quota-card, .quota-card'),
      stageLabel: () => pick('Step 2 · AI Quota & Key', 'مرحله ۲ · سهمیه و کلید AI'),
      title: () =>
        hasPersonalAiKey()
          ? pick('Unlimited AI Unlocked!', 'محدودیت روزانه برداشته شد!')
          : pick('Daily Free AI Quota', 'سهمیه مصرف روزانه'),
      body: () =>
        hasPersonalAiKey()
          ? pick(
              'Your personal Gemini key is active. You can use AI chat and match analysis with no daily limit.',
              'کلید شخصی جمینی شما فعال است. از این پس می‌توانید بدون محدودیت روزانه از چت و تحلیل هوش مصنوعی استفاده کنید.'
            )
          : pick(
              'Without a personal key, your account uses the standard daily limit (resets daily at UTC). You can add a key anytime.',
              'بدون کلید شخصی، مصرف روزانه چت و تحلیل محدودیت استاندارد دارد و هر روز ریست می‌شود. هر زمان خواستید کلید را اضافه کنید.'
            ),
      hint: () =>
        hasPersonalAiKey()
          ? {
              tone: 'is-ok',
              text: pick('Server-side demo parsing limit still applies.', 'توجه: محدودیت روزانه پردازش دمو روی سرور همچنان پابرجاست.'),
            }
          : {
              tone: 'is-warn',
              text: pick('Remaining daily messages and analyses are always shown here.', 'میزان مصرف و باقیمانده روزانه همیشه از همین بخش قابل مشاهده است.'),
            },
    },

    // --- STAGE 3: Upload First Demo ---
    {
      id: 'go_upload_tab',
      stage: 3,
      route: null,
      actionMode: 'interactive',
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="upload"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="upload"]',
      pulseHintDesktop: '#app-header .shell-nav-link[data-nav-key="upload"]',
      pulseHintMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="upload"]',
      stageLabel: () => pick('Step 3 · First Demo', 'مرحله ۳ · اولین دمو'),
      title: () => pick('Open Upload Demo Tab', 'رفتن به تب آپلود دمو'),
      body: () =>
        pick(
          'Click the highlighted Upload tab to import your first CS2 match replay.',
          'روی تب «آپلود» کلیک کنید تا اولین فایل دمو خود را اضافه کنید.'
        ),
    },
    {
      id: 'upload_box',
      stage: 3,
      route: '/upload',
      actionMode: 'skippable',
      skipLabel: () => pick('Skip upload for now', 'رد کردن آپلود فعلاً'),
      target: '#upload-dropzone',
      scrollTarget: '#upload-url-form, #upload-dropzone',
      scrollFraction: 0.48,
      preferredPlacement: 'side',
      stageLabel: () => pick('Step 3 · First Demo', 'مرحله ۳ · اولین دمو'),
      title: () => pick('Upload File or Paste Steam Link', 'آپلود فایل یا لینک دمو'),
      body: () =>
        pick(
          'Drop a .dem / .dem.bz2 file, paste a Steam replay URL, or use the quick Steam buttons to open your Premier match list.',
          'فایل دمو (.dem یا .dem.bz2) را آپلود کنید، لینک دانلود استیم را وارد کنید یا با دکمه‌های سریع به لیست بازی‌های Premier در استیم بروید.'
        ),
      hint: () => ({
        tone: 'is-info',
        text: hasSavedSteamId()
          ? pick(
              'Once processing completes, the tour pauses cleanly and continues to Match History automatically.',
              'در زمان آپلود و پردازش، آموزش منتظر می‌ماند و پس از اتمام خودکار به تاریخچه بازی‌ها می‌رود.'
            )
          : pick(
              'Since Steam ID is not saved yet, you will pick your player name after parsing finishes.',
              'چون استیم آیدی ثبت نشده، بعد از پردازش دمو لیست بازیکنان نمایش داده می‌شود تا نام خودتان را انتخاب کنید.'
            ),
      }),
    },

    // --- STAGE 4: Match History -> Click Match -> 6 Match Detail Tabs (Unblurred Tab + Panel!) ---
    {
      id: 'matches_history',
      stage: 4,
      route: '/matches',
      actionMode: () => (getLatestMatchId() ? 'interactive' : 'skippable'),
      skipLabel: () => pick('Skip to Maps', 'ادامه به مپ‌ها'),
      target: '#matches-history-box, .matches-table-card, .matches-mobile-list, .matches-page',
      stageLabel: () => pick('Step 4 · Match History', 'مرحله ۴ · تاریخچه بازی‌ها'),
      title: () => pick('Your Match History', 'تاریخچه بازی‌های شما'),
      body: () =>
        pick(
          'Every match you upload appears here. Click a match row to open its full breakdown.',
          'از این به بعد تمام بازی‌های ثبت‌شده اینجا نمایش داده می‌شوند. برای دیدن جزئیات کامل روی یک بازی کلیک کنید.'
        ),
      hint: () =>
        getLatestMatchId()
          ? {
              tone: 'is-ok',
              text: pick(
                'Click your match row to inspect all 6 detail tabs.',
                'روی بازی موجود کلیک کنید تا خودکار وارد بررسی ۶ تب جزئیات شویم.'
              ),
            }
          : {
              tone: 'is-info',
              text: pick(
                'No match uploaded yet. Once you upload a replay, all 6 detail tabs unlock inside it.',
                'هنوز بازی‌ای ثبت نشده است. پس از آپلود اولین دمو، ۶ تب تحلیل داخل صفحه جزئیات فعال می‌شود.'
              ),
            },
    },
    {
      id: 'match_detail_overview',
      stage: 4,
      route: getMatchDetailRoute,
      ensureDetailTab: 'overview',
      skipIfNoMatch: true,
      actionMode: 'interactive',
      targetUnion: ['.match-tabs', '.match-panel'],
      pulseHint: '.match-tabs [data-detail-tab="sides"]',
      stageLabel: () => pick('Step 4 · Match Details', 'مرحله ۴ · جزئیات بازی'),
      title: () => pick('Overview Tab', 'تب نمای کلی'),
      body: () =>
        pick(
          'Final score, K/D/A, ADR, HS%, impact rating, and full scoreboard are displayed right below.',
          'خلاصه نتیجه، آمار K/D/A، ADR، هدشات و جدول کامل امتیاز بازیکنان اینجا نمایش داده می‌شود.'
        ),
      hint: () => ({
        tone: 'is-info',
        text: pick('Click the highlighted “CT / T” tab to continue.', 'برای ادامه روی تب «CT / T» کلیک کنید.'),
      }),
    },
    {
      id: 'match_detail_sides',
      stage: 4,
      route: getMatchDetailRoute,
      ensureDetailTab: 'sides',
      skipIfNoMatch: true,
      actionMode: 'interactive',
      targetUnion: ['.match-tabs', '.match-panel'],
      pulseHint: '.match-tabs [data-detail-tab="radar"]',
      stageLabel: () => pick('Step 4 · Match Details', 'مرحله ۴ · جزئیات بازی'),
      title: () => pick('CT / T Side Splits', 'تب CT / T'),
      body: () =>
        pick(
          'Compares your performance on defense (CT) and attack (T) so you can spot your stronger side.',
          'عملکرد شما در ساید دفاع (CT) و حمله (T) به‌صورت جداگانه مقایسه می‌شود.'
        ),
      hint: () => ({
        tone: 'is-info',
        text: pick('Click the highlighted “2D Radar” tab to continue.', 'برای ادامه روی تب «رادار ۲بعدی» کلیک کنید.'),
      }),
    },
    {
      id: 'match_detail_radar',
      stage: 4,
      route: getMatchDetailRoute,
      ensureDetailTab: 'radar',
      skipIfNoMatch: true,
      actionMode: 'interactive',
      targetUnion: ['.match-tabs', '.match-panel'],
      pulseHint: '.match-tabs [data-detail-tab="economy"]',
      stageLabel: () => pick('Step 4 · Match Details', 'مرحله ۴ · جزئیات بازی'),
      title: () => pick('2D Tactical Radar', 'تب رادار ۲بعدی'),
      body: () =>
        pick(
          'Inspect kills, deaths, bomb plants, and every map callout zone directly on the 2D radar.',
          'محل کیل‌ها، مرگ‌ها، کاشت بمب و تمام مناطق (Callout) نقشه را مستقیم روی رادار بررسی کنید.'
        ),
      hint: () => ({
        tone: 'is-info',
        text: pick('Click the highlighted “Economy & Clutches” tab to continue.', 'برای ادامه روی تب «اکونومی و کلاچ» کلیک کنید.'),
      }),
    },
    {
      id: 'match_detail_economy',
      stage: 4,
      route: getMatchDetailRoute,
      ensureDetailTab: 'economy',
      skipIfNoMatch: true,
      actionMode: 'interactive',
      targetUnion: ['.match-tabs', '.match-panel'],
      pulseHint: '.match-tabs [data-detail-tab="weapons"]',
      stageLabel: () => pick('Step 4 · Match Details', 'مرحله ۴ · جزئیات بازی'),
      title: () => pick('Economy & Clutches', 'تب اکونومی و کلاچ'),
      body: () =>
        pick(
          'Breaks down pistol, eco, force, and full-buy rounds alongside your clutch win rates.',
          'عملکرد شما در راندهای پیستول، اکو، فورس، فول‌بای و موقعیت‌های کلاچ در این بخش نمایش داده می‌شود.'
        ),
      hint: () => ({
        tone: 'is-info',
        text: pick('Click the highlighted “Weapons” tab to continue.', 'برای ادامه روی تب «سلاح‌ها» کلیک کنید.'),
      }),
    },
    {
      id: 'match_detail_weapons',
      stage: 4,
      route: getMatchDetailRoute,
      ensureDetailTab: 'weapons',
      skipIfNoMatch: true,
      actionMode: 'interactive',
      targetUnion: ['.match-tabs', '.match-panel'],
      pulseHint: '.match-tabs [data-detail-tab="recap"]',
      stageLabel: () => pick('Step 4 · Match Details', 'مرحله ۴ · جزئیات بازی'),
      title: () => pick('Weapons & Utility', 'تب سلاح‌ها و یوتیلیتی'),
      body: () =>
        pick(
          'See kills, damage, headshot accuracy, and utility impact for every weapon you used.',
          'آمار کیل، دمیج، درصد هدشات و یوتیلیتی برای تک‌تک سلاح‌های استفاده‌شده کاملاً واضح و خوانا در این بخش است.'
        ),
      hint: () => ({
        tone: 'is-info',
        text: pick('Click the highlighted “Match Recap” tab to continue.', 'برای ادامه روی تب «خلاصه بازی» کلیک کنید.'),
      }),
    },
    {
      id: 'match_detail_recap',
      stage: 4,
      route: getMatchDetailRoute,
      ensureDetailTab: 'recap',
      skipIfNoMatch: true,
      actionMode: 'continue',
      continueLabel: () => pick('Continue', 'ادامه'),
      targetUnion: ['.match-tabs', '.match-panel'],
      stageLabel: () => pick('Step 4 · Match Details', 'مرحله ۴ · جزئیات بازی'),
      title: () => pick('Match Recap', 'تب خلاصه بازی'),
      body: () =>
        pick(
          'A concise recap with turning points and a one-click copy summary for Discord.',
          'مرور سریع لحظات کلیدی بازی همراه با متن آماده برای اشتراک‌گذاری.'
        ),
    },

    // --- STAGE 5: Maps Tab ---
    {
      id: 'go_maps_tab',
      stage: 5,
      route: null,
      actionMode: 'interactive',
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="maps"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="maps"]',
      pulseHintDesktop: '#app-header .shell-nav-link[data-nav-key="maps"]',
      pulseHintMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="maps"]',
      stageLabel: () => pick('Step 5 · Maps & Veto', 'مرحله ۵ · مپ‌ها و پیک/بن'),
      title: () => pick('Open Maps Tab', 'رفتن به تب مپ‌ها'),
      body: () =>
        pick(
          'Click the highlighted Maps tab to see your combined stats across every competitive map.',
          'روی تب «مپ‌ها» کلیک کنید تا آمار تجمیعی روی هر مپ را ببینید.'
        ),
    },
    {
      id: 'maps_overview',
      stage: 5,
      route: '/maps',
      actionMode: 'continue',
      continueLabel: () => pick('Continue', 'ادامه'),
      target: '.maps-veto-grid, .maps-page',
      stageLabel: () => pick('Step 5 · Maps & Veto', 'مرحله ۵ · مپ‌ها و پیک/بن'),
      title: () => pick('Map Stats & Pick/Ban Advice', 'آمار مپ‌ها و پیشنهاد پیک و بن'),
      body: () =>
        pick(
          'Aggregates your matches on each map and recommends your best First Pick and Priority Ban, plus a multi-match radar below.',
          'آمار تجمیعی شما روی هر مپ، پیشنهاد پیک و بن و رادار چندمسابقه‌ای در این تب قرار دارد.'
        ),
    },

    // --- STAGE 6: AI Coach Tab ---
    {
      id: 'go_coach_tab',
      stage: 6,
      route: null,
      actionMode: 'interactive',
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="coach"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="coach"]',
      pulseHintDesktop: '#app-header .shell-nav-link[data-nav-key="coach"]',
      pulseHintMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="coach"]',
      stageLabel: () => pick('Step 6 · AI Coach', 'مرحله ۶ · مربی هوشمند'),
      title: () => pick('Open AI Coach Tab', 'رفتن به تب مربی هوشمند'),
      body: () =>
        pick(
          'Click the highlighted AI Coach tab to open your rank comparison and coaching analysis.',
          'روی تب «مربی هوشمند» کلیک کنید تا صفحه تحلیل بازیکن باز شود.'
        ),
    },
    {
      id: 'coach_overview',
      stage: 6,
      route: '/coach',
      actionMode: 'continue',
      continueLabel: () => pick('Continue', 'ادامه'),
      target: '.coach-metrics-grid, .coach-analysis-card, .coach-page',
      stageLabel: () => pick('Step 6 · AI Coach', 'مرحله ۶ · مربی هوشمند'),
      title: () => pick('Player Stats & AI Analysis', 'تحلیل و مربی هوشمند CS2'),
      body: () =>
        pick(
          'Compares your aggregated stats with your rank tier and builds deep CS2 AI coaching feedback and practice drills.',
          'آمارهای تجمیعی شما با سطح رنکتان مقایسه می‌شود و تحلیل و تمرین‌های اختصاصی مربی هوشمند CS2 اینجا ارائه می‌گردد.'
        ),
    },

    // --- STAGE 7: Floating AI Chatbot ---
    {
      id: 'chat_fab',
      stage: 7,
      route: null,
      ensureChatOpen: false,
      actionMode: 'interactive',
      target: '.chat-fab',
      pulseHint: '.chat-fab',
      stageLabel: () => pick('Step 7 · Floating Chat', 'مرحله ۷ · چت‌بات همیشه در دسترس'),
      title: () => pick('Open the AI Chatbot', 'باز کردن چت‌بات هوشمند'),
      body: () =>
        pick(
          'Tap the highlighted round chat button in the bottom corner to open your AI assistant.',
          'روی این آیکون گرد چت در گوشه پایین صفحه کلیک کنید تا چت‌بات باز شود.'
        ),
    },
    {
      id: 'chat_panel',
      stage: 7,
      route: null,
      ensureChatOpen: true,
      actionMode: 'final',
      target: '[data-chat-panel]',
      preferredPlacement: 'side',
      isFinal: true,
      stageLabel: () => pick('Step 7 · Tour Complete', 'مرحله ۷ · پایان آموزش'),
      title: (name) => pick(`You’re all set, ${name}!`, `${name}، همه‌چیز آماده است!`),
      body: () =>
        pick(
          'Ask anything about one, several, or all of your saved matches right here. This assistant stays available on every page.',
          'هر سوالی درباره یک، چند یا همه بازی‌های ثبت‌شده دارید می‌توانید اینجا بپرسید. این چت‌بات در تمام صفحات همیشه در دسترس است.'
        ),
    },
  ];
}

function getVisibleSteps(allSteps) {
  const hasMatch = Boolean(getLatestMatchId());
  return allSteps.filter((st) => !(st.skipIfNoMatch && !hasMatch));
}

function resolveStepSelector(step) {
  if (!step) return '';
  if (typeof step.target === 'function') return step.target() || '';
  if (isMobileViewport() && step.targetMobile) return step.targetMobile;
  if (!isMobileViewport() && step.targetDesktop) return step.targetDesktop;
  return step.target || step.targetDesktop || step.targetMobile || '';
}

function resolvePulseHintSelector(step) {
  if (!step) return '';
  if (typeof step.pulseHint === 'function') return step.pulseHint() || '';
  if (isMobileViewport() && step.pulseHintMobile) return step.pulseHintMobile;
  if (!isMobileViewport() && step.pulseHintDesktop) return step.pulseHintDesktop;
  return step.pulseHint || '';
}

function getStepActionMode(step) {
  if (!step) return 'interactive';
  return typeof step.actionMode === 'function' ? step.actionMode() : step.actionMode || 'interactive';
}

function ensureTourRoot() {
  if (typeof document === 'undefined') return null;
  let root = document.getElementById('tour-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'tour-root';
    document.body.appendChild(root);
  }
  root.hidden = false;
  return root;
}

function computeUnionRect(elements) {
  if (!Array.isArray(elements) || !elements.length) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let minTop = Infinity;
  let minLeft = Infinity;
  let maxBottom = -Infinity;
  let maxRight = -Infinity;
  for (const el of elements) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    minTop = Math.min(minTop, r.top);
    minLeft = Math.min(minLeft, r.left);
    maxBottom = Math.max(maxBottom, r.bottom);
    maxRight = Math.max(maxRight, r.right);
  }
  if (!Number.isFinite(minTop)) return null;
  const top = Math.max(0, Math.floor(minTop - CUTOUT_PAD));
  const left = Math.max(0, Math.floor(minLeft - CUTOUT_PAD));
  const right = Math.min(vw, Math.ceil(maxRight + CUTOUT_PAD));
  const bottom = Math.min(vh, Math.ceil(maxBottom + CUTOUT_PAD));
  if (right <= left || bottom <= top) return null;
  return {
    top,
    left,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

function computeRawUnionBounds(elements) {
  let minTop = Infinity;
  let minLeft = Infinity;
  let maxBottom = -Infinity;
  let maxRight = -Infinity;
  for (const el of elements) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    minTop = Math.min(minTop, r.top);
    minLeft = Math.min(minLeft, r.left);
    maxBottom = Math.max(maxBottom, r.bottom);
    maxRight = Math.max(maxRight, r.right);
  }
  if (!Number.isFinite(minTop)) return null;
  return {
    top: minTop,
    left: minLeft,
    right: maxRight,
    bottom: maxBottom,
    width: Math.max(0, maxRight - minLeft),
    height: Math.max(0, maxBottom - minTop),
  };
}

function centerHorizontalTabStrip(anchorEl) {
  if (!anchorEl || typeof anchorEl.closest !== 'function') return;
  const tabBar = anchorEl.closest('.settings-nav, .match-tabs');
  if (!tabBar) return;
  const barRect = tabBar.getBoundingClientRect();
  const tabRect = anchorEl.getBoundingClientRect();
  if (tabRect.left < barRect.left + 8 || tabRect.right > barRect.right - 8) {
    const delta = (tabRect.left + tabRect.width / 2) - (barRect.left + barRect.width / 2);
    try {
      tabBar.scrollLeft += delta;
    } catch {
      try {
        anchorEl.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'center' });
      } catch {}
    }
  }
}

function isFixedPositioned(el) {
  if (!el || typeof window === 'undefined' || !window.getComputedStyle) return false;
  let cur = el;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const cs = window.getComputedStyle(cur);
    if (cs?.position === 'fixed') return true;
    cur = cur.parentElement;
  }
  return false;
}

function scrollElementToFraction(el, fraction = 0.48) {
  if (!el || typeof window === 'undefined' || isFixedPositioned(el)) return;
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const minTop = isMobileViewport() ? 66 : 74;
  const desiredTop = Math.round(window.innerHeight * fraction - rect.height / 2);
  const clampedDesiredTop = Math.max(minTop, desiredTop);
  const nextY = Math.max(0, Math.round(window.scrollY + rect.top - clampedDesiredTop));
  if (Math.abs(nextY - window.scrollY) > 6) {
    window.scrollTo({ top: nextY, behavior: 'smooth' });
  }
}

function applyCutoutGeometry(panes, ringEl, targetElements) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rect = computeUnionRect(targetElements);

  if (!rect) {
    panes.top.style.top = '0px';
    panes.top.style.left = '0px';
    panes.top.style.width = `${vw}px`;
    panes.top.style.height = `${vh}px`;
    panes.bottom.style.height = '0px';
    panes.left.style.width = '0px';
    panes.right.style.width = '0px';
    ringEl.style.display = 'none';
    return null;
  }

  const { top, left, right, bottom, width, height } = rect;

  panes.top.style.top = '0px';
  panes.top.style.left = '0px';
  panes.top.style.width = `${vw}px`;
  panes.top.style.height = `${top}px`;

  panes.bottom.style.top = `${bottom}px`;
  panes.bottom.style.left = '0px';
  panes.bottom.style.width = `${vw}px`;
  panes.bottom.style.height = `${Math.max(0, vh - bottom)}px`;

  panes.left.style.top = `${top}px`;
  panes.left.style.left = '0px';
  panes.left.style.width = `${left}px`;
  panes.left.style.height = `${height}px`;

  panes.right.style.top = `${top}px`;
  panes.right.style.left = `${right}px`;
  panes.right.style.width = `${Math.max(0, vw - right)}px`;
  panes.right.style.height = `${height}px`;

  ringEl.style.display = 'block';
  ringEl.style.top = `${top}px`;
  ringEl.style.left = `${left}px`;
  ringEl.style.width = `${width}px`;
  ringEl.style.height = `${height}px`;

  return rect;
}

/**
 * Places the popover strictly inside the requested/largest surrounding blurred region
 * so it never obscures the unblurred target content or interactive controls.
 */
function positionPopover(popoverEl, targetRect, { forceCompact = false, preferredPlacement = '' } = {}) {
  if (!popoverEl || typeof window === 'undefined') return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 10;
  const gap = 10;

  popoverEl.style.maxWidth = '';
  popoverEl.classList.remove('is-compact', 'is-top-banner', 'is-side-panel');
  if (forceCompact) popoverEl.classList.add('is-compact');

  if (!targetRect) {
    const popRect = popoverEl.getBoundingClientRect();
    const pw = popRect.width || Math.min(390, vw - 24);
    const ph = popRect.height || 180;
    popoverEl.style.top = `${Math.max(margin, Math.round((vh - ph) / 2))}px`;
    popoverEl.style.left = `${Math.max(margin, Math.round((vw - pw) / 2))}px`;
    return;
  }

  // Dedicated Top Banner dock (e.g. BYOK Card: Tour top, Input middle, 3-step Guide bottom)
  if (preferredPlacement === 'top') {
    popoverEl.classList.add('is-top-banner');
    const popRect = popoverEl.getBoundingClientRect();
    const pw = popRect.width || Math.min(740, vw - 24);
    const ph = popRect.height || 132;
    const formEl = queryVisibleTarget('#st-byok-form');
    const formTop = formEl ? formEl.getBoundingClientRect().top : targetRect.top;
    const desiredTop =
      targetRect.top - ph - gap >= margin
        ? Math.min(targetRect.top - ph - gap, margin + 12)
        : margin;
    const maxSafeTop = Math.max(margin, Math.round(formTop - ph - gap));
    const top = Math.max(margin, Math.min(desiredTop, maxSafeTop));
    const left = Math.max(margin, Math.min(vw - pw - margin, Math.round((vw - pw) / 2)));
    popoverEl.style.top = `${top}px`;
    popoverEl.style.left = `${left}px`;
    return;
  }

  // Evaluate the 4 blurred rectangles around the cutout
  const regions = [
    {
      side: 'bottom',
      x: margin,
      y: targetRect.bottom + gap,
      w: vw - margin * 2,
      h: vh - targetRect.bottom - margin - gap,
    },
    {
      side: 'top',
      x: margin,
      y: margin,
      w: vw - margin * 2,
      h: targetRect.top - margin - gap,
    },
    {
      side: 'left',
      x: margin,
      y: margin,
      w: targetRect.left - margin - gap,
      h: vh - margin * 2,
    },
    {
      side: 'right',
      x: targetRect.right + gap,
      y: margin,
      w: vw - targetRect.right - margin - gap,
      h: vh - margin * 2,
    },
  ].filter((r) => r.w > 40 && r.h > 40);

  // Dedicated Left/Right Side Panel dock (e.g. Upload box & Chat panel)
  if (preferredPlacement === 'side') {
    const sideRegions = regions
      .filter((r) => (r.side === 'left' || r.side === 'right') && r.w >= 210 && r.h >= 200)
      .sort((a, b) => b.w - a.w);
    if (sideRegions.length) {
      const chosen = sideRegions[0];
      popoverEl.classList.add('is-side-panel');
      if (chosen.w < 390) {
        popoverEl.style.maxWidth = `${Math.max(210, chosen.w - 4)}px`;
      }
      const popRect = popoverEl.getBoundingClientRect();
      const pw = Math.min(chosen.w, popRect.width || Math.min(370, chosen.w));
      const ph = popRect.height || 200;
      const top = Math.max(
        chosen.y,
        Math.min(chosen.y + chosen.h - ph, Math.round(targetRect.top + targetRect.height / 2 - ph / 2))
      );
      const rawLeft = chosen.side === 'left' ? chosen.x + chosen.w - pw : chosen.x;
      const left = Math.max(chosen.x, Math.min(chosen.x + chosen.w - pw, Math.round(rawLeft)));
      popoverEl.style.top = `${top}px`;
      popoverEl.style.left = `${left}px`;
      return;
    }
  }

  let popRect = popoverEl.getBoundingClientRect();
  let pw = popRect.width || Math.min(390, vw - 24);
  let ph = popRect.height || 180;

  const canFit = (r) => r.w >= pw && r.h >= ph;
  const area = (r) => r.w * r.h;

  let chosen = regions.filter(canFit).sort((a, b) => area(b) - area(a))[0] || null;

  // If normal size didn't fit cleanly in any blurred pane, try compact dock mode
  if (!chosen && !forceCompact) {
    popoverEl.classList.add('is-compact');
    popRect = popoverEl.getBoundingClientRect();
    pw = popRect.width || Math.min(540, vw - 20);
    ph = popRect.height || 128;
    chosen = regions.filter(canFit).sort((a, b) => area(b) - area(a))[0] || null;
  }

  if (chosen) {
    let top = chosen.y;
    let left = chosen.x;
    if (chosen.side === 'bottom') {
      top = chosen.y;
      left = targetRect.left + targetRect.width / 2 - pw / 2;
    } else if (chosen.side === 'top') {
      top = chosen.y + chosen.h - ph;
      left = targetRect.left + targetRect.width / 2 - pw / 2;
    } else if (chosen.side === 'left') {
      left = chosen.x + chosen.w - pw;
      top = targetRect.top + targetRect.height / 2 - ph / 2;
    } else if (chosen.side === 'right') {
      left = chosen.x;
      top = targetRect.top + targetRect.height / 2 - ph / 2;
    }
    top = Math.max(chosen.y, Math.min(chosen.y + chosen.h - ph, Math.round(top)));
    left = Math.max(chosen.x, Math.min(chosen.x + chosen.w - pw, Math.round(left)));
    popoverEl.style.top = `${top}px`;
    popoverEl.style.left = `${left}px`;
    return;
  }

  // Fallback for very tall unblurred panels (e.g., full mobile Match Detail panel):
  // Dock compact bar strictly at the edge opposite the top of the panel so buttons/tabs stay clickable.
  popoverEl.classList.add('is-compact');
  popRect = popoverEl.getBoundingClientRect();
  pw = popRect.width || Math.min(520, vw - 16);
  ph = popRect.height || 124;

  const preferBottom = targetRect.top <= 160;
  const top = preferBottom
    ? Math.max(margin, vh - ph - (isMobileViewport() ? 66 : margin))
    : margin;
  const left = Math.max(margin, Math.min(vw - pw - margin, Math.round((vw - pw) / 2)));

  popoverEl.style.top = `${top}px`;
  popoverEl.style.left = `${left}px`;
}

function bindGlobalTourEventBridge() {
  if (eventBridgeBound || typeof window === 'undefined') return;
  eventBridgeBound = true;
  window.addEventListener('cs2:tour-event', (ev) => {
    const detail = ev?.detail || {};
    notifyTourEvent(String(detail.type || ''), detail);
  });
  window.addEventListener('cs2:auth-logout', () => {
    stopWorkspaceTour({ reason: 'logout' });
  });
}

export function notifyTourEvent(type, detail = {}) {
  if (!activeCtrl) return;
  activeCtrl.onEvent(type, detail);
}

export function stopWorkspaceTour({ reason = 'close' } = {}) {
  if (!activeCtrl) return;
  const ctrl = activeCtrl;
  activeCtrl = null;
  ctrl.destroy(reason);
}

export function startWorkspaceTour({ router = null, startStepId = '', force = false } = {}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  bindGlobalTourEventBridge();

  const uid = getCurrentUidKey();
  if (!force && (isTourDismissed(uid) || isTourRemindLater(uid))) return false;
  if (activeCtrl) return true;

  const activeRouter = router || window.CS2Router || null;
  const allSteps = buildTourSteps();
  let currentStepId = startStepId || allSteps[0].id;
  let destroyed = false;
  let rafId = 0;
  let settleTimer = null;
  let scrollSyncTimer = null;
  let advanceTimer = null;
  let lastScrolledStepId = '';
  let lastScrolledPulseStepId = '';
  let waitingState = null; // null | { kind: 'steam'|'byok'|'demo'|'player-pick', text: string }

  const root = ensureTourRoot();
  if (!root) return false;
  window.__CS2TourActive = true;

  root.innerHTML = `
    <div class="tour-overlay" data-tour-overlay>
      <div class="tour-blur-pane" data-tour-pane="top"></div>
      <div class="tour-blur-pane" data-tour-pane="bottom"></div>
      <div class="tour-blur-pane" data-tour-pane="left"></div>
      <div class="tour-blur-pane" data-tour-pane="right"></div>
      <div class="tour-spotlight-ring" data-tour-ring></div>
      <div class="tour-pulse-ring" data-tour-pulse-ring hidden></div>
      <section class="tour-popover" role="dialog" aria-modal="false" aria-live="polite" data-tour-popover></section>
      <div class="tour-waiting-bar" data-tour-waiting hidden role="status" aria-live="polite">
        <span class="tour-waiting-spinner" aria-hidden="true"></span>
        <span class="tour-waiting-bar__text" data-tour-waiting-text></span>
        <button type="button" class="tour-waiting-bar__btn" data-tour-action="remind"></button>
      </div>
    </div>`;

  const overlayEl = root.querySelector('[data-tour-overlay]');
  const panes = {
    top: root.querySelector('[data-tour-pane="top"]'),
    bottom: root.querySelector('[data-tour-pane="bottom"]'),
    left: root.querySelector('[data-tour-pane="left"]'),
    right: root.querySelector('[data-tour-pane="right"]'),
  };
  const ringEl = root.querySelector('[data-tour-ring]');
  const pulseRingEl = root.querySelector('[data-tour-pulse-ring]');
  const popoverEl = root.querySelector('[data-tour-popover]');
  const waitingBarEl = root.querySelector('[data-tour-waiting]');
  const waitingTextEl = root.querySelector('[data-tour-waiting-text]');
  const waitingBtnEl = waitingBarEl?.querySelector('[data-tour-action="remind"]');

  const clearPulseHint = () => {
    if (pulseRingEl) {
      pulseRingEl.hidden = true;
      pulseRingEl.style.display = 'none';
    }
  };

  const applyPulseHint = (step) => {
    if (!pulseRingEl || waitingState) {
      clearPulseHint();
      return;
    }
    const sel = resolvePulseHintSelector(step);
    if (!sel) {
      clearPulseHint();
      return;
    }
    const el = queryVisibleTarget(sel);
    if (!el) {
      clearPulseHint();
      return;
    }
    // Ensure a horizontally scrollable tab is scrolled cleanly into view inside .settings-nav or .match-tabs
    const tabBar = el.closest('.settings-nav, .match-tabs');
    if (tabBar && lastScrolledPulseStepId !== step.id) {
      lastScrolledPulseStepId = step.id;
      centerHorizontalTabStrip(el);
    }
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) {
      clearPulseHint();
      return;
    }
    const pad = 3;
    const isCircle = Boolean(el.classList?.contains('chat-fab') || el.classList?.contains('avatar-btn'));
    pulseRingEl.style.borderRadius = isCircle ? '999px' : '10px';
    pulseRingEl.style.top = `${Math.max(0, Math.round(r.top - pad))}px`;
    pulseRingEl.style.left = `${Math.max(0, Math.round(r.left - pad))}px`;
    pulseRingEl.style.width = `${Math.round(r.width + pad * 2)}px`;
    pulseRingEl.style.height = `${Math.round(r.height + pad * 2)}px`;
    pulseRingEl.style.display = 'block';
    pulseRingEl.hidden = false;
  };

  const setWaiting = (nextState) => {
    waitingState = nextState || null;
    if (!overlayEl || !waitingBarEl) return;
    if (waitingState) {
      clearPulseHint();
      overlayEl.classList.add('is-waiting');
      waitingBarEl.hidden = false;
      waitingBarEl.classList.toggle('is-player-pick', waitingState.kind === 'player-pick');
      if (waitingTextEl) waitingTextEl.textContent = waitingState.text || '';
      if (waitingBtnEl) waitingBtnEl.textContent = getLocale() === 'fa' ? 'بعداً' : 'Later';
    } else {
      overlayEl.classList.remove('is-waiting');
      waitingBarEl.hidden = true;
      waitingBarEl.classList.remove('is-player-pick');
      renderPopover();
      scheduleSync({ scrollIntoView: false });
    }
  };

  const getStepAndMeta = () => {
    const steps = getVisibleSteps(allSteps);
    let idx = steps.findIndex((s) => s.id === currentStepId);
    if (idx < 0) {
      idx = 0;
      currentStepId = steps[0]?.id || '';
    }
    return { steps, idx, step: steps[idx] };
  };

  const renderPopover = () => {
    const { steps, idx, step } = getStepAndMeta();
    if (!step || !popoverEl) return;
    const isFa = getLocale() === 'fa';
    const userName = getTourGreetingName();
    const total = steps.length;
    const pct = total > 0 ? Math.round(((idx + 1) / total) * 100) : 0;
    const hint = typeof step.hint === 'function' ? step.hint() : null;
    const hintHtml = hint?.text
      ? `<p class="tour-popover__hint ${hint.tone === 'is-ok' ? 'is-ok' : hint.tone === 'is-warn' ? 'is-warn' : ''}">${esc(hint.text)}</p>`
      : '';

    const mode = getStepActionMode(step);
    const prevLabel = isFa ? 'قبلی' : 'Back';
    const remindLabel = isFa ? 'بعداً یادآوری کن' : 'Remind Later';
    const neverLabel = isFa ? 'دیگر نشان نده' : "Don't Show Again";
    const stepCounter = `${fmtDigits(idx + 1)} / ${fmtDigits(total)}`;

    let rightActionHtml = '';
    if (mode === 'final') {
      rightActionHtml = `<button type="button" class="btn btn--primary btn--sm" data-tour-action="next">${esc(isFa ? 'پایان آموزش' : 'Finish Tour')}</button>`;
    } else if (mode === 'continue') {
      const label = typeof step.continueLabel === 'function' ? step.continueLabel() : (isFa ? 'ادامه' : 'Continue');
      rightActionHtml = `<button type="button" class="btn btn--primary btn--sm" data-tour-action="next">${esc(label)}</button>`;
    } else if (mode === 'skippable') {
      const label = typeof step.skipLabel === 'function' ? step.skipLabel() : (isFa ? 'رد کردن' : 'Skip');
      rightActionHtml = `<button type="button" class="btn btn--ghost btn--sm tour-skip-btn" data-tour-action="next">${esc(label)}</button>`;
    }

    popoverEl.setAttribute('aria-label', step.title(userName));
    popoverEl.innerHTML = `
      <div class="tour-popover__head">
        <span class="tour-popover__kicker">${esc(step.stageLabel())}</span>
        <span class="tour-popover__step-num">${esc(stepCounter)}</span>
      </div>
      <div class="tour-progress" aria-hidden="true">
        <div class="tour-progress__fill" style="width:${pct}%"></div>
      </div>
      <h3 class="tour-popover__title">${esc(step.title(userName))}</h3>
      <p class="tour-popover__body">${esc(step.body(userName))}</p>
      ${hintHtml}
      <div class="tour-popover__actions">
        <div class="tour-popover__nav-row">
          <button type="button" class="btn btn--outline btn--sm" data-tour-action="prev"${idx <= 0 ? ' disabled' : ''}>${esc(prevLabel)}</button>
          ${rightActionHtml}
        </div>
        <div class="tour-popover__dismiss-row">
          <button type="button" class="tour-dismiss-btn" data-tour-action="remind">${esc(remindLabel)}</button>
          <button type="button" class="tour-dismiss-btn tour-dismiss-btn--never" data-tour-action="never">${esc(neverLabel)}</button>
        </div>
      </div>`;
  };

  const syncLayout = ({ scrollIntoView = false } = {}) => {
    if (destroyed || waitingState) return;
    const { step } = getStepAndMeta();
    if (!step) return;

    // Auto-enter non-blocking player picker waiting mode if the user is on /upload and the player grid is visible
    if (step.id === 'upload_box' && document.querySelector('.upload-player-grid')) {
      setWaiting({
        kind: 'player-pick',
        text: pick(
          'Select your player name from the list to save this match.',
          'لطفاً نام خود را از لیست بازیکنان انتخاب کرده و دکمه ذخیره را بزنید.'
        ),
      });
      return;
    }

    const targets = resolveTargetElements(step);
    const hasUnion = Boolean(resolveTargetUnion(step));
    const anchorEl = targets.length
      ? (step.scrollTarget ? (queryVisibleTarget(step.scrollTarget) || targets[0]) : targets[0])
      : null;
    const rawBounds = targets.length ? computeRawUnionBounds(targets) : null;
    const clippedRect = targets.length ? computeUnionRect(targets) : null;
    const headerPad = isMobileViewport() ? 72 : 84;
    const isOffscreen = Boolean(
      rawBounds &&
      anchorEl &&
      !isFixedPositioned(anchorEl) &&
      (rawBounds.bottom <= headerPad || rawBounds.top >= window.innerHeight - 48)
    );

    if (targets.length && anchorEl && !isFixedPositioned(anchorEl) && ((scrollIntoView && lastScrolledStepId !== step.id) || (scrollIntoView && !clippedRect) || (isOffscreen && !clippedRect))) {
      lastScrolledStepId = step.id;
      centerHorizontalTabStrip(anchorEl);
      if (typeof step.scrollFraction === 'number') {
        scrollElementToFraction(anchorEl, step.scrollFraction);
      } else if (rawBounds) {
        const isTallPanel = hasUnion && rawBounds.height > window.innerHeight * 0.65;
        const inView = rawBounds.top >= headerPad && rawBounds.bottom <= window.innerHeight - 56;
        if (isTallPanel) {
          const nextTop = Math.max(0, Math.round(window.scrollY + rawBounds.top - headerPad));
          if (Math.abs(nextTop - window.scrollY) > 6) {
            window.scrollTo({ top: nextTop, behavior: 'smooth' });
          }
        } else if (!inView) {
          const targetMidY = window.scrollY + rawBounds.top + rawBounds.height / 2;
          const desiredTop = Math.max(0, Math.round(targetMidY - Math.max(window.innerHeight * 0.36, headerPad + rawBounds.height / 2)));
          if (Math.abs(desiredTop - window.scrollY) > 6) {
            window.scrollTo({ top: desiredTop, behavior: 'smooth' });
          } else if (typeof anchorEl.scrollIntoView === 'function') {
            try {
              anchorEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
            } catch {}
          }
        }
      }
      if (scrollSyncTimer) clearTimeout(scrollSyncTimer);
      const resyncAfterScroll = () => {
        if (destroyed) return;
        centerHorizontalTabStrip(anchorEl);
        scheduleSync({ scrollIntoView: false });
      };
      setTimeout(resyncAfterScroll, 140);
      setTimeout(resyncAfterScroll, 320);
      scrollSyncTimer = setTimeout(resyncAfterScroll, 560);
    }

    const cutoutRect = applyCutoutGeometry(panes, ringEl, targets);
    applyPulseHint(step);
    const preferCompact = hasUnion && cutoutRect && cutoutRect.height > window.innerHeight * 0.55;
    positionPopover(popoverEl, cutoutRect, {
      forceCompact: Boolean(preferCompact),
      preferredPlacement: step.preferredPlacement || '',
    });
  };

  const scheduleSync = ({ scrollIntoView = false } = {}) => {
    if (destroyed || waitingState) return;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      syncLayout({ scrollIntoView });
    });
  };

  const navigateAndPrepareStep = async (step) => {
    if (!step || destroyed) return;
    if (advanceTimer) {
      clearTimeout(advanceTimer);
      advanceTimer = null;
    }
    setWaiting(null);

    if (step.ensureChatOpen === true && !getState().chat?.open) {
      setChatState({ open: true });
    } else if (step.ensureChatOpen === false && getState().chat?.open) {
      setChatState({ open: false });
    }

    const routeTarget = typeof step.route === 'function' ? step.route() : step.route;
    if (routeTarget && activeRouter && typeof activeRouter.navigate === 'function') {
      const currentPath = `${window.location.pathname || ''}${window.location.search || ''}`;
      const targetUrl = new URL(routeTarget, window.location.origin);
      const currentUrl = new URL(currentPath || '/', window.location.origin);
      const needNav = currentUrl.pathname !== targetUrl.pathname;
      if (needNav) {
        await activeRouter.navigate(routeTarget);
      } else if (step.ensureSettingsTab && currentUrl.searchParams.get('tab') !== step.ensureSettingsTab) {
        const tabBtn = document.querySelector(`[data-settings-tab="${step.ensureSettingsTab}"]`);
        if (tabBtn && typeof tabBtn.click === 'function') tabBtn.click();
        else await activeRouter.navigate(routeTarget, { replace: true });
      }
    }

    if (step.ensureSettingsTab) {
      const tabBtn = document.querySelector(`[data-settings-tab="${step.ensureSettingsTab}"]`);
      if (tabBtn && tabBtn.getAttribute('aria-selected') !== 'true' && typeof tabBtn.click === 'function') {
        tabBtn.click();
      }
    }

    if (step.ensureDetailTab) {
      const dBtn = document.querySelector(`[data-detail-tab="${step.ensureDetailTab}"]`);
      if (dBtn && dBtn.getAttribute('aria-selected') !== 'true' && typeof dBtn.click === 'function') {
        dBtn.click();
      }
    }

    if (destroyed) return;
    renderPopover();
    scheduleSync({ scrollIntoView: true });
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      scheduleSync({ scrollIntoView: true });
      setTimeout(() => scheduleSync({ scrollIntoView: false }), 280);
    }, 120);
  };

  const goToStep = (nextId) => {
    currentStepId = nextId;
    lastScrolledStepId = '';
    lastScrolledPulseStepId = '';
    const { step } = getStepAndMeta();
    void navigateAndPrepareStep(step);
  };

  const handlePrev = () => {
    const { steps, idx } = getStepAndMeta();
    if (idx > 0) goToStep(steps[idx - 1].id);
  };

  const handleNext = () => {
    const { steps, idx, step } = getStepAndMeta();
    if (step?.isFinal || idx >= steps.length - 1) {
      setTourDismissed(uid, true);
      stopWorkspaceTour({ reason: 'complete' });
      return;
    }
    goToStep(steps[idx + 1].id);
  };

  const handleRemindLater = () => {
    setTourRemindLater(uid);
    stopWorkspaceTour({ reason: 'remind' });
  };

  const handleNeverShow = () => {
    setTourDismissed(uid, true);
    stopWorkspaceTour({ reason: 'never' });
  };

  const onPopoverClick = (ev) => {
    const btn = ev.target?.closest?.('[data-tour-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-tour-action');
    if (action === 'prev') handlePrev();
    else if (action === 'next') handleNext();
    else if (action === 'remind') handleRemindLater();
    else if (action === 'never') handleNeverShow();
  };

  const onWaitingClick = (ev) => {
    if (ev.target?.closest?.('[data-tour-action="remind"]')) {
      handleRemindLater();
    }
  };

  const onDocClick = (ev) => {
    if (destroyed) return;
    const target = ev.target;
    if (!target || !target.closest) return;
    if (target.closest('#tour-root')) return;

    // Auto-advance when the user clicks the highlighted real control!
    if (currentStepId === 'avatar_settings' && target.closest('[data-avatar-dropdown] a[href="/settings"]')) {
      setTimeout(() => goToStep('settings_steam'), 180);
    } else if (currentStepId === 'settings_byok_tab' && target.closest('[data-settings-tab="byok"]')) {
      setTimeout(() => goToStep('settings_byok_card'), 120);
    } else if (currentStepId === 'go_upload_tab' && target.closest('[data-nav-key="upload"]')) {
      setTimeout(() => goToStep('upload_box'), 220);
    } else if (currentStepId === 'go_maps_tab' && target.closest('[data-nav-key="maps"]')) {
      setTimeout(() => goToStep('maps_overview'), 220);
    } else if (currentStepId === 'go_coach_tab' && target.closest('[data-nav-key="coach"]')) {
      setTimeout(() => goToStep('coach_overview'), 220);
    } else if (currentStepId === 'matches_history' && target.closest('a[href^="/matches/"]')) {
      setTimeout(() => {
        if (getLatestMatchId()) goToStep('match_detail_overview');
      }, 280);
    } else if (currentStepId.startsWith('match_detail_')) {
      const tabBtn = target.closest('[data-detail-tab]');
      if (tabBtn) {
        const nextTab = tabBtn.getAttribute('data-detail-tab');
        const tabToStep = {
          overview: 'match_detail_overview',
          sides: 'match_detail_sides',
          radar: 'match_detail_radar',
          economy: 'match_detail_economy',
          weapons: 'match_detail_weapons',
          recap: 'match_detail_recap',
        };
        if (nextTab && tabToStep[nextTab] && tabToStep[nextTab] !== currentStepId) {
          setTimeout(() => goToStep(tabToStep[nextTab]), 120);
        }
      }
    }
  };

  const onRouteChange = (ev) => {
    if (destroyed) return;
    const path = String(ev?.detail?.pathname || '');
    if (currentStepId === 'avatar_settings' && path.startsWith('/settings')) {
      setTimeout(() => goToStep('settings_steam'), 180);
      return;
    }
    if (currentStepId === 'go_upload_tab' && path.startsWith('/upload')) {
      setTimeout(() => goToStep('upload_box'), 180);
      return;
    }
    if (currentStepId === 'matches_history' && /^\/matches\/[^/]+/.test(path)) {
      setTimeout(() => goToStep('match_detail_overview'), 240);
      return;
    }
    if (currentStepId === 'go_maps_tab' && path.startsWith('/maps')) {
      setTimeout(() => goToStep('maps_overview'), 180);
      return;
    }
    if (currentStepId === 'go_coach_tab' && path.startsWith('/coach')) {
      setTimeout(() => goToStep('coach_overview'), 180);
      return;
    }
    scheduleSync({ scrollIntoView: false });
  };

  const onKeyDown = (ev) => {
    if (destroyed) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      handleRemindLater();
    }
  };

  const onResizeOrScroll = () => scheduleSync({ scrollIntoView: false });

  // React to live state changes (Steam name loaded, BYOK saved, chat toggled, locale switched)
  const unsubState = subscribe(
    (_snap, keys) => {
      if (destroyed) return;
      if (keys.includes('chat')) {
        if (currentStepId === 'chat_fab' && getState().chat?.open) {
          goToStep('chat_panel');
          return;
        }
      }
      if (!waitingState) {
        renderPopover();
        scheduleSync({ scrollIntoView: false });
      }
    },
    ['steamProfile', 'userVault', 'byok', 'quota', 'chat', 'matches', 'ui']
  );

  const observer = typeof MutationObserver === 'function'
    ? new MutationObserver(() => {
        if (!waitingState) scheduleSync({ scrollIntoView: false });
      })
    : null;
  if (observer) {
    const mainEl = document.getElementById('app-main');
    if (mainEl) observer.observe(mainEl, { childList: true, subtree: true });
    const chatRootEl = document.getElementById('ai-chat-root');
    if (chatRootEl) observer.observe(chatRootEl, { childList: true, subtree: true });
  }

  popoverEl.addEventListener('click', onPopoverClick);
  if (waitingBarEl) waitingBarEl.addEventListener('click', onWaitingClick);
  document.addEventListener('click', onDocClick, true);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('cs2:routechange', onRouteChange);
  window.addEventListener('resize', onResizeOrScroll);
  window.addEventListener('scroll', onResizeOrScroll, true);
  window.addEventListener('scrollend', onResizeOrScroll, true);

  activeCtrl = {
    onEvent: (type, detail = {}) => {
      if (destroyed) return;
      if (type === 'avatar-toggled' && currentStepId === 'avatar_settings') {
        renderPopover();
        scheduleSync({ scrollIntoView: false });
        setTimeout(() => {
          if (!destroyed && currentStepId === 'avatar_settings') {
            renderPopover();
            scheduleSync({ scrollIntoView: false });
          }
        }, 70);
        setTimeout(() => {
          if (!destroyed && currentStepId === 'avatar_settings') {
            scheduleSync({ scrollIntoView: false });
          }
        }, 180);
        setTimeout(() => {
          if (!destroyed && currentStepId === 'avatar_settings') {
            scheduleSync({ scrollIntoView: false });
          }
        }, 320);
      } else if (type === 'steam-busy') {
        setWaiting({
          kind: 'steam',
          text: pick('Verifying your Steam ID...', 'در حال بررسی و دریافت اطلاعات استیم آیدی...'),
        });
      } else if (type === 'steam-done') {
        setWaiting(null);
      } else if (type === 'steam-saved' && currentStepId === 'settings_steam') {
        setWaiting(null);
        renderPopover();
        scheduleSync({ scrollIntoView: false });
        if (advanceTimer) clearTimeout(advanceTimer);
        advanceTimer = setTimeout(() => {
          if (!destroyed && currentStepId === 'settings_steam') {
            goToStep('settings_byok_tab');
          }
        }, 700);
      } else if (type === 'byok-busy') {
        setWaiting({
          kind: 'byok',
          text:
            detail?.mode === 'test'
              ? pick('Testing your Gemini API key...', 'در حال تست اتصال کلید جمینی...')
              : pick('Verifying and saving your Gemini key...', 'در حال بررسی و ذخیره کلید جمینی...'),
        });
      } else if (type === 'byok-done') {
        setWaiting(null);
      } else if (type === 'byok-saved' && (currentStepId === 'settings_byok_card' || currentStepId === 'settings_quota_feedback')) {
        setWaiting(null);
        goToStep('settings_quota_feedback');
      } else if (type === 'demo-busy') {
        setWaiting({
          kind: 'demo',
          text:
            detail?.phase === 'saving'
              ? pick('Saving match & building instant report...', 'در حال ذخیره بازی و ساخت گزارش اولیه...')
              : pick('Uploading & processing demo... Please wait.', 'در حال آپلود و پردازش فایل دمو... لطفاً منتظر بمانید.'),
        });
      } else if (type === 'demo-awaiting-player') {
        setWaiting({
          kind: 'player-pick',
          text: pick(
            'Select your player name from the list to save this match.',
            'لطفاً نام خود را از لیست بازیکنان انتخاب کرده و دکمه ذخیره را بزنید.'
          ),
        });
      } else if (type === 'demo-error') {
        setWaiting(null);
      } else if (type === 'demo-completed' && (currentStepId === 'upload_box' || currentStepId === 'go_upload_tab')) {
        setWaiting(null);
        goToStep('matches_history');
      }
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      window.__CS2TourActive = false;
      clearPulseHint();
      if (rafId) cancelAnimationFrame(rafId);
      if (settleTimer) clearTimeout(settleTimer);
      if (scrollSyncTimer) clearTimeout(scrollSyncTimer);
      if (advanceTimer) clearTimeout(advanceTimer);
      unsubState();
      if (observer) observer.disconnect();
      popoverEl.removeEventListener('click', onPopoverClick);
      if (waitingBarEl) waitingBarEl.removeEventListener('click', onWaitingClick);
      document.removeEventListener('click', onDocClick, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('cs2:routechange', onRouteChange);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      window.removeEventListener('scrollend', onResizeOrScroll, true);
      if (root) {
        root.innerHTML = '';
        root.hidden = true;
      }
    },
  };

  const { step: initialStep } = getStepAndMeta();
  void navigateAndPrepareStep(initialStep);
  return true;
}

/**
 * Starts the interactive first-run tour once after initial login & Drive sync.
 * Returns true if the tour launched (so callers avoid stacking onboarding modals).
 */
export function maybeStartWorkspaceTour({ router = null } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!isAuthenticated() || mustChangePassword()) return false;
  const uid = getCurrentUidKey();
  if (!uid || uid === 'anon') return false;
  if (isTourDismissed(uid) || isTourRemindLater(uid)) return false;
  return startWorkspaceTour({ router, force: false });
}
