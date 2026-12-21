/* MatchMind CS2 Interactive First-Run Spotlight Tour (v1.0)
 * 8-stage guided walkthrough with 4-pane blurred backdrop spotlight cutout so the
 * highlighted element stays 100% crisp and interactive on both desktop and mobile.
 * Supports Remind Later (sessionStorage) and Don't Show Again (per-UID localStorage).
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

function isElementVisible(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  const cs = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(el) : null;
  if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0)) return false;
  return true;
}

function queryVisibleTarget(selectorSpec) {
  if (typeof document === 'undefined' || !selectorSpec) return null;
  const candidates = Array.isArray(selectorSpec) ? selectorSpec : String(selectorSpec).split(',');
  for (const raw of candidates) {
    const sel = raw.trim();
    if (!sel) continue;
    try {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        if (isElementVisible(el)) return el;
      }
    } catch {}
  }
  return null;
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
 * Ordered multi-stage tour definition.
 * Long explanations are intentionally broken into bite-sized sequential cards.
 */
function buildTourSteps() {
  const getMatchDetailRoute = () => {
    const id = getLatestMatchId();
    return id ? `/matches/${encodeURIComponent(id)}` : '/matches';
  };

  return [
    // --- STAGE 1: Navigation Bar Overview (split per tab) ---
    {
      id: 'nav_overview',
      stage: 1,
      route: '/dashboard',
      targetDesktop: '#app-header .shell-nav',
      targetMobile: '#mob-bottom-nav',
      stageLabel: () => pick('Step 1 · Navigation', 'مرحله ۱ · منوی اصلی'),
      title: (name) => pick(`Welcome, ${name}!`, `خوش آمدی، ${name}!`),
      body: () =>
        pick(
          'This navigation bar connects all parts of the workspace. Let’s take a quick tour of each tab in a few seconds.',
          'از این نوار ابزار به تمام بخش‌های برنامه دسترسی دارید. در چند قدم کوتاه با هر تب آشنا می‌شویم.'
        ),
    },
    {
      id: 'nav_dashboard',
      stage: 1,
      route: '/dashboard',
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="dashboard"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="dashboard"]',
      stageLabel: () => pick('Step 1 · Navigation', 'مرحله ۱ · منوی اصلی'),
      title: () => pick('Dashboard', 'داشبورد (نمای کلی)'),
      body: () =>
        pick(
          'Your quick status overview: recent results, key stats, and your goal for the next match.',
          'خلاصه سریع وضعیت شما، نتایج اخیر، آمارهای کلیدی و هدف بازی بعدی اینجاست.'
        ),
    },
    {
      id: 'nav_matches',
      stage: 1,
      route: '/dashboard',
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="matches"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="matches"]',
      stageLabel: () => pick('Step 1 · Navigation', 'مرحله ۱ · منوی اصلی'),
      title: () => pick('Matches', 'بازی‌ها'),
      body: () =>
        pick(
          'All your uploaded matches, 2D radar, CT/T splits, economy, weapons, and match recaps live here.',
          'تاریخچه تمام بازی‌های ثبت‌شده و جزئیات کامل هر بازی (رادار ۲بعدی، CT/T، اکونومی و سلاح‌ها) اینجاست.'
        ),
    },
    {
      id: 'nav_maps',
      stage: 1,
      route: '/dashboard',
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="maps"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="maps"]',
      stageLabel: () => pick('Step 1 · Navigation', 'مرحله ۱ · منوی اصلی'),
      title: () => pick('Maps', 'مپ‌ها'),
      body: () =>
        pick(
          'Your combined stats on each map plus smart Pick & Ban suggestions for Premier and FACEIT.',
          'آمار تجمیعی شما روی هر مپ و پیشنهاد پیک و بن مپ‌ها در این تب نمایش داده می‌شود.'
        ),
    },
    {
      id: 'nav_coach',
      stage: 1,
      route: '/dashboard',
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="coach"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="coach"]',
      stageLabel: () => pick('Step 1 · Navigation', 'مرحله ۱ · منوی اصلی'),
      title: () => pick('AI Coach', 'مربی هوشمند'),
      body: () =>
        pick(
          'Compare your stats with your rank tier and get deep analysis and practice drills.',
          'مقایسه آمار شما با سطح رنکتان، بررسی نقاط ضعف و دریافت تحلیل مربی هوشمند CS2 اینجاست.'
        ),
    },
    {
      id: 'nav_upload',
      stage: 1,
      route: '/dashboard',
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="upload"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="upload"]',
      stageLabel: () => pick('Step 1 · Navigation', 'مرحله ۱ · منوی اصلی'),
      title: () => pick('Upload Demo', 'آپلود دمو'),
      body: () =>
        pick(
          'Upload your .dem / .dem.bz2 replay or paste a Steam demo link to extract full match telemetry.',
          'فایل دمو یا لینک دانلود استیم را اینجا وارد کنید تا اطلاعات کامل بازی استخراج و ذخیره شود.'
        ),
    },

    // --- STAGE 2: Avatar -> Settings -> Steam ID ---
    {
      id: 'avatar_settings',
      stage: 2,
      route: null,
      target: () => {
        if (typeof document !== 'undefined' && document.querySelector('[data-avatar-dropdown].is-open')) {
          return '[data-avatar-dropdown].is-open';
        }
        return '[data-avatar-toggle]';
      },
      stageLabel: () => pick('Step 2 · Profile & Steam', 'مرحله ۲ · پروفایل و استیم'),
      title: (name) => pick(`Open Settings, ${name}`, `${name}، وارد تنظیمات شوید`),
      body: () =>
        pick(
          'Click your round profile icon in the corner to open Settings, or press Next to jump straight there.',
          'روی آیکون گرد پروفایل در گوشه صفحه بزنید و «تنظیمات» را باز کنید (یا دکمه «بعدی» را بزنید).'
        ),
      onTargetClick: 'advance-if-settings',
    },
    {
      id: 'settings_steam',
      stage: 2,
      route: '/settings?tab=profile',
      ensureSettingsTab: 'profile',
      target: '#settings-steam-card',
      stageLabel: () => pick('Step 2 · Profile & Steam', 'مرحله ۲ · پروفایل و استیم'),
      title: () => pick('Connect Your Steam ID', 'وارد کردن استیم آیدی'),
      body: () =>
        pick(
          'Entering your Steam ID only reads your public Steam info — no extra Steam login or password is required.',
          'با وارد کردن استیم آیدی فقط اطلاعات عمومی (پابلیک) استیم شما دریافت می‌شود و هیچ لاگین اضافه‌ای انجام نمی‌شود.'
        ),
      hint: () => {
        if (hasSavedSteamId()) {
          return {
            tone: 'is-ok',
            text: pick(
              'Great! Your Steam ID is already saved. Press Next to continue.',
              'عالی! استیم آیدی شما ثبت شده است. برای ادامه «بعدی» را بزنید.'
            ),
          };
        }
        return {
          tone: 'is-info',
          text: pick(
            'Use the Steam buttons inside this box to open your profile, copy the URL, and paste it above.',
            'با دکمه‌های استیم داخل همین کادر، لینک پروفایل خود را کپی کنید و در کادر بالا وارد کنید.'
          ),
        };
      },
    },

    // --- STAGE 3: Settings -> Quota & BYOK tab -> Key vs Daily Limit ---
    {
      id: 'settings_byok_tab',
      stage: 3,
      route: '/settings?tab=profile',
      ensureSettingsTab: 'profile',
      target: '[data-settings-tab="byok"]',
      stageLabel: () => pick('Step 3 · AI Quota & Key', 'مرحله ۳ · سهمیه و کلید AI'),
      title: () => pick('Open Quota & BYOK Tab', 'باز کردن تب سهمیه'),
      body: () =>
        pick(
          'Click the “Quota & BYOK” tab (or press Next) to manage your AI usage and optional free Gemini key.',
          'روی تب «سهمیه و BYOK» کلیک کنید (یا «بعدی» را بزنید) تا وضعیت سهمیه و کلید شخصی هوش مصنوعی را ببینید.'
        ),
    },
    {
      id: 'settings_byok_card',
      stage: 3,
      route: '/settings?tab=byok',
      ensureSettingsTab: 'byok',
      target: '#settings-byok-card',
      stageLabel: () => pick('Step 3 · AI Quota & Key', 'مرحله ۳ · سهمیه و کلید AI'),
      title: () => pick('Personal AI Key (Free & Unlimited)', 'کلید شخصی هوش مصنوعی'),
      body: () =>
        pick(
          'Follow the quick guide inside this box to get a free Gemini API key and use the AI Coach without daily limits.',
          'با انجام مراحل راهنمای داخل همین کادر، می‌توانید کلید رایگان جمینی بگیرید و بدون محدودیت روزانه از هوش مصنوعی استفاده کنید.'
        ),
      hint: () => {
        if (hasPersonalAiKey()) {
          return {
            tone: 'is-ok',
            text: pick(
              'Personal key active! Your daily AI limit is removed.',
              'کلید شخصی شما فعال است و محدودیت روزانه هوش مصنوعی برداشته شده.'
            ),
          };
        }
        return {
          tone: 'is-info',
          text: pick(
            'You can add it right now or skip it by pressing Next.',
            'می‌توانید همین الان کلید را وارد کنید یا با زدن «بعدی» این مرحله را رد کنید.'
          ),
        };
      },
    },
    {
      id: 'settings_quota_feedback',
      stage: 3,
      route: '/settings?tab=byok',
      ensureSettingsTab: 'byok',
      target: () => (hasPersonalAiKey() ? '#settings-byok-card' : '#settings-quota-card, .quota-card'),
      stageLabel: () => pick('Step 3 · AI Quota & Key', 'مرحله ۳ · سهمیه و کلید AI'),
      title: () =>
        hasPersonalAiKey()
          ? pick('Unlimited AI Unlocked!', 'محدودیت روزانه برداشته شد!')
          : pick('Daily Free AI Quota', 'سهمیه مصرف روزانه'),
      body: () =>
        hasPersonalAiKey()
          ? pick(
              'Your personal Gemini key is connected. You can now use AI chat and match analysis with no daily cap.',
              'کلید شخصی جمینی شما با موفقیت ثبت شد. از این پس می‌توانید به‌صورت نامحدود از چت و تحلیل هوش مصنوعی استفاده کنید.'
            )
          : pick(
              'Without a personal key, your account uses the standard daily limit for AI chats and analyses (resets daily at UTC). You can add a key anytime later.',
              'در صورت وارد نکردن کلید شخصی، استفاده از چت و تحلیل هوش مصنوعی محدودیت روزانه دارد و هر روز ریست می‌شود. هر زمان خواستید می‌توانید کلید را اضافه کنید.'
            ),
      hint: () =>
        hasPersonalAiKey()
          ? {
              tone: 'is-ok',
              text: pick('Note: Server-side demo parsing limit still applies.', 'توجه: محدودیت روزانه پردازش دمو روی سرور همچنان پابرجاست.'),
            }
          : {
              tone: 'is-warn',
              text: pick('You can track remaining messages and analyses right here.', 'میزان مصرف و باقیمانده روزانه همیشه از همین بخش قابل مشاهده است.'),
            },
    },

    // --- STAGE 4: Upload Demo Tab -> Dropzone -> Steam Shortcut Buttons ---
    {
      id: 'go_upload_tab',
      stage: 4,
      route: null,
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="upload"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="upload"]',
      stageLabel: () => pick('Step 4 · First Demo', 'مرحله ۴ · اولین دمو'),
      title: () => pick('Open Upload Demo Tab', 'رفتن به تب آپلود دمو'),
      body: () =>
        pick(
          'Click the Upload tab (or press Next) to import your first CS2 match replay.',
          'روی تب «آپلود» بزنید (یا «بعدی» را کلیک کنید) تا اولین فایل دمو خود را اضافه کنید.'
        ),
    },
    {
      id: 'upload_box',
      stage: 4,
      route: '/upload',
      target: '#upload-dropzone, .upload-page',
      stageLabel: () => pick('Step 4 · First Demo', 'مرحله ۴ · اولین دمو'),
      title: () => pick('Upload File or Paste Link', 'آپلود فایل یا لینک دمو'),
      body: () =>
        pick(
          'Drop a .dem / .dem.bz2 file here or paste the Steam replay download URL. Your stats will be extracted and saved automatically.',
          'فایل دمو (.dem یا .dem.bz2) را اینجا آپلود کنید یا لینک دانلود استیم را در کادر وارد کنید تا بازی پردازش و ذخیره شود.'
        ),
    },
    {
      id: 'upload_steam_btns',
      stage: 4,
      route: '/upload',
      target: '#upload-steam-shortcuts, #upload-dropzone',
      stageLabel: () => pick('Step 4 · First Demo', 'مرحله ۴ · اولین دمو'),
      title: () => pick('Quick Steam Shortcuts', 'دکمه‌های دسترسی سریع استیم'),
      body: () =>
        pick(
          'Use these buttons to jump straight to your Premier match list in Steam (Desktop or Mobile/Web), download the replay, or copy its link.',
          'با این دکمه‌ها می‌توانید مستقیم به صفحه بازی‌های Premier خود در استیم (دسکتاپ یا موبایل/وب) بروید و فایل دمو را دانلود یا لینک آن را کپی کنید.'
        ),
      hint: () => ({
        tone: 'is-info',
        text: pick(
          'Once a demo finishes processing, the tour continues automatically. Or press Next to explore the next sections now.',
          'به‌محض پایان پردازش اولین دمو، آموزش خودکار به مرحله بعد می‌رود؛ یا می‌توانید همین الان «بعدی» را بزنید.'
        ),
      }),
    },

    // --- STAGE 5: Match History -> Click Match -> Match Detail Tabs ---
    {
      id: 'matches_history',
      stage: 5,
      route: '/matches',
      target: '#matches-history-box, .matches-table-card, .matches-mobile-list, .matches-page',
      stageLabel: () => pick('Step 5 · Match History', 'مرحله ۵ · تاریخچه بازی‌ها'),
      title: () => pick('Your Match History', 'تاریخچه بازی‌های شما'),
      body: () =>
        pick(
          'From now on, every match you upload appears here. Click a match to open its full breakdown.',
          'از این به بعد هر بازی‌ای که وارد کنید اینجا نمایش داده می‌شود. برای دیدن جزئیات کامل روی یک بازی کلیک کنید.'
        ),
      hint: () =>
        getLatestMatchId()
          ? {
              tone: 'is-ok',
              text: pick(
                'Press Next (or click a match row) to inspect the Match Detail tabs.',
                'روی بازی آپلودشده بزنید (یا «بعدی» را کلیک کنید) تا تب‌های جزئیات بازی را ببینید.'
              ),
            }
          : {
              tone: 'is-info',
              text: pick(
                'Once you upload your first match, you will see all 6 detail tabs inside it. Press Next to continue.',
                'پس از آپلود اولین بازی، ۶ تب تحلیل داخل صفحه جزئیات فعال می‌شود. فعلاً می‌توانید با «بعدی» ادامه دهید.'
              ),
            },
    },
    {
      id: 'match_detail_overview',
      stage: 5,
      route: getMatchDetailRoute,
      ensureDetailTab: 'overview',
      skipIfNoMatch: true,
      target: '.match-tabs',
      stageLabel: () => pick('Step 5 · Match Details', 'مرحله ۵ · جزئیات بازی'),
      title: () => pick('Overview Tab', 'تب نمای کلی'),
      body: () =>
        pick(
          'Shows the final score, your K/D/A, ADR, HS%, impact score, and the full scoreboard.',
          'خلاصه نتیجه بازی، آمار K/D/A، ADR، هدشات و جدول کامل امتیاز بازیکنان در این تب قرار دارد.'
        ),
    },
    {
      id: 'match_detail_sides',
      stage: 5,
      route: getMatchDetailRoute,
      ensureDetailTab: 'sides',
      skipIfNoMatch: true,
      target: '.match-tabs [data-detail-tab="sides"], .match-tabs',
      stageLabel: () => pick('Step 5 · Match Details', 'مرحله ۵ · جزئیات بازی'),
      title: () => pick('CT / T Side Splits', 'تب CT / T'),
      body: () =>
        pick(
          'Separates your performance on defense (CT) and attack (T) so you can spot your stronger side.',
          'عملکرد شما در ساید دفاع (CT) و حمله (T) به‌صورت جداگانه نمایش داده می‌شود.'
        ),
    },
    {
      id: 'match_detail_radar',
      stage: 5,
      route: getMatchDetailRoute,
      ensureDetailTab: 'radar',
      skipIfNoMatch: true,
      target: '.match-tabs [data-detail-tab="radar"], .match-tabs',
      stageLabel: () => pick('Step 5 · Match Details', 'مرحله ۵ · جزئیات بازی'),
      title: () => pick('2D Tactical Radar', 'تب رادار ۲بعدی'),
      body: () =>
        pick(
          'Inspect kills, deaths, bomb plants, and callout zones right on the map. Tap any zone to ask the coach about it.',
          'محل کیل‌ها، مرگ‌ها و کاشت بمب روی نقشه را ببینید و هر منطقه (Callout) را دقیق بررسی کنید.'
        ),
    },
    {
      id: 'match_detail_economy',
      stage: 5,
      route: getMatchDetailRoute,
      ensureDetailTab: 'economy',
      skipIfNoMatch: true,
      target: '.match-tabs [data-detail-tab="economy"], .match-tabs',
      stageLabel: () => pick('Step 5 · Match Details', 'مرحله ۵ · جزئیات بازی'),
      title: () => pick('Economy & Clutches', 'تب اکونومی و کلاچ'),
      body: () =>
        pick(
          'Breaks down pistol, eco, force, and full-buy rounds alongside your clutch win rate.',
          'عملکرد شما در راندهای پیستول، اکو، فورس و فول‌بای و همچنین موقعیت‌های کلاچ اینجاست.'
        ),
    },
    {
      id: 'match_detail_weapons',
      stage: 5,
      route: getMatchDetailRoute,
      ensureDetailTab: 'weapons',
      skipIfNoMatch: true,
      target: '.match-tabs [data-detail-tab="weapons"], .match-tabs',
      stageLabel: () => pick('Step 5 · Match Details', 'مرحله ۵ · جزئیات بازی'),
      title: () => pick('Weapons Breakdown', 'تب سلاح‌ها'),
      body: () =>
        pick(
          'See kills, damage, and headshot accuracy for each weapon you used in this match.',
          'آمار کیل، دمیج و درصد هدشات با تک‌تک سلاح‌هایی که در این بازی استفاده کردید را ببینید.'
        ),
    },
    {
      id: 'match_detail_recap',
      stage: 5,
      route: getMatchDetailRoute,
      ensureDetailTab: 'recap',
      skipIfNoMatch: true,
      target: '.match-tabs [data-detail-tab="recap"], .match-tabs',
      stageLabel: () => pick('Step 5 · Match Details', 'مرحله ۵ · جزئیات بازی'),
      title: () => pick('Match Recap', 'تب خلاصه بازی'),
      body: () =>
        pick(
          'A concise recap with turning points and a one-click copy format for sharing on Discord.',
          'مرور سریع لحظات کلیدی بازی همراه با متن آماده برای اشتراک‌گذاری در دیسکورد.'
        ),
    },

    // --- STAGE 6: Maps Tab ---
    {
      id: 'go_maps_tab',
      stage: 6,
      route: null,
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="maps"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="maps"]',
      stageLabel: () => pick('Step 6 · Maps & Veto', 'مرحله ۶ · مپ‌ها و پیک/بن'),
      title: () => pick('Open Maps Tab', 'رفتن به تب مپ‌ها'),
      body: () =>
        pick(
          'Click Maps (or press Next) to see your combined stats across every competitive map.',
          'روی تب «مپ‌ها» بزنید (یا «بعدی» را کلیک کنید) تا آمار تجمیعی روی هر مپ را ببینید.'
        ),
    },
    {
      id: 'maps_overview',
      stage: 6,
      route: '/maps',
      target: '.maps-veto-grid, .maps-page',
      stageLabel: () => pick('Step 6 · Maps & Veto', 'مرحله ۶ · مپ‌ها و پیک/بن'),
      title: () => pick('Map Stats & Pick/Ban Advice', 'آمار مپ‌ها و پیشنهاد پیک و بن'),
      body: () =>
        pick(
          'This page aggregates your matches on each map and recommends your best First Pick and Priority Ban, plus a multi-match radar below.',
          'آمار تجمیعی شما روی هر مپ و پیشنهاد پیک و بن مپ‌ها (به‌همراه رادار چندمسابقه‌ای) در این صفحه نمایش داده می‌شود.'
        ),
    },

    // --- STAGE 7: AI Coach Tab ---
    {
      id: 'go_coach_tab',
      stage: 7,
      route: null,
      targetDesktop: '#app-header .shell-nav-link[data-nav-key="coach"]',
      targetMobile: '#mob-bottom-nav .mob-nav-item[data-nav-key="coach"]',
      stageLabel: () => pick('Step 7 · AI Coach', 'مرحله ۷ · مربی هوشمند'),
      title: () => pick('Open AI Coach Tab', 'رفتن به تب مربی هوشمند'),
      body: () =>
        pick(
          'Click AI Coach (or press Next) to view your aggregated stats and coaching reports.',
          'روی تب «مربی هوشمند» بزنید (یا «بعدی» را کلیک کنید) تا صفحه تحلیل بازیکن باز شود.'
        ),
    },
    {
      id: 'coach_overview',
      stage: 7,
      route: '/coach',
      target: '.coach-metrics-grid, .coach-analysis-card, .coach-page',
      stageLabel: () => pick('Step 7 · AI Coach', 'مرحله ۷ · مربی هوشمند'),
      title: () => pick('Player Stats & AI Analysis', 'تحلیل و مربی هوشمند CS2'),
      body: () =>
        pick(
          'Here you’ll find your aggregated player stats compared to your rank tier, plus deep CS2 AI Coach analysis and tailored drills.',
          'آمارهای تجمیعی شما برای تحلیل مقایسه با سطح رنک و استفاده از مربی هوشمند CS2 در این تب قرار دارد.'
        ),
    },

    // --- STAGE 8: Floating AI Chatbot Icon & Panel ---
    {
      id: 'chat_fab',
      stage: 8,
      route: null,
      ensureChatOpen: false,
      target: '.chat-fab',
      stageLabel: () => pick('Step 8 · Floating Chat', 'مرحله ۸ · چت‌بات همیشه در دسترس'),
      title: () => pick('Open the AI Chatbot', 'باز کردن چت‌بات هوشمند'),
      body: () =>
        pick(
          'Tap this round chat button in the bottom corner to open your AI assistant (or press Next).',
          'روی این آیکون گرد چت در گوشه پایین صفحه بزنید تا باز شود (یا دکمه «بعدی» را کلیک کنید).'
        ),
    },
    {
      id: 'chat_panel',
      stage: 8,
      route: null,
      ensureChatOpen: true,
      target: '[data-chat-panel]',
      isFinal: true,
      stageLabel: () => pick('Step 8 · Floating Chat', 'مرحله ۸ · پایان آموزش'),
      title: (name) => pick(`You’re all set, ${name}!`, `${name}، همه‌چیز آماده است!`),
      body: () =>
        pick(
          'Ask anything about one, several, or all of your saved matches right here. This chatbot stays available on every page.',
          'هر سوالی درباره یک، چند یا همه بازی‌های ثبت‌شده در برنامه دارید می‌توانید اینجا بپرسید. این چت‌بات در تمام صفحات در دسترس است.'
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

function positionPopover(popoverEl, targetRect) {
  if (!popoverEl || typeof window === 'undefined') return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;

  const popRect = popoverEl.getBoundingClientRect();
  const pw = popRect.width || Math.min(390, vw - 24);
  const ph = popRect.height || 220;

  if (!targetRect) {
    popoverEl.style.top = `${Math.max(margin, Math.round((vh - ph) / 2))}px`;
    popoverEl.style.left = `${Math.max(margin, Math.round((vw - pw) / 2))}px`;
    return;
  }

  const spaceBelow = vh - targetRect.bottom - margin;
  const spaceAbove = targetRect.top - margin;
  const spaceRight = vw - targetRect.right - margin;
  const spaceLeft = targetRect.left - margin;

  let top = margin;
  let left = Math.round(targetRect.left + targetRect.width / 2 - pw / 2);

  if (spaceBelow >= ph + 14) {
    top = targetRect.bottom + 14;
  } else if (spaceAbove >= ph + 14) {
    top = targetRect.top - ph - 14;
  } else if (vw >= 760 && spaceLeft >= pw + 18) {
    top = targetRect.top + targetRect.height / 2 - ph / 2;
    left = targetRect.left - pw - 18;
  } else if (vw >= 760 && spaceRight >= pw + 18) {
    top = targetRect.top + targetRect.height / 2 - ph / 2;
    left = targetRect.right + 18;
  } else {
    // Place nicely inside viewport with maximum separation from target center
    top = targetRect.top + targetRect.height / 2 > vh / 2 ? margin + 10 : vh - ph - margin - 10;
  }

  top = Math.max(margin, Math.min(vh - ph - margin, Math.round(top)));
  left = Math.max(margin, Math.min(vw - pw - margin, Math.round(left)));

  popoverEl.style.top = `${top}px`;
  popoverEl.style.left = `${left}px`;
}

function applyCutoutGeometry(panes, ringEl, targetEl) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (!targetEl) {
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

  const raw = targetEl.getBoundingClientRect();
  const top = Math.max(0, Math.floor(raw.top - CUTOUT_PAD));
  const left = Math.max(0, Math.floor(raw.left - CUTOUT_PAD));
  const right = Math.min(vw, Math.ceil(raw.right + CUTOUT_PAD));
  const bottom = Math.min(vh, Math.ceil(raw.bottom + CUTOUT_PAD));
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);

  // Top pane: full width above cutout
  panes.top.style.top = '0px';
  panes.top.style.left = '0px';
  panes.top.style.width = `${vw}px`;
  panes.top.style.height = `${top}px`;

  // Bottom pane: full width below cutout
  panes.bottom.style.top = `${bottom}px`;
  panes.bottom.style.left = '0px';
  panes.bottom.style.width = `${vw}px`;
  panes.bottom.style.height = `${Math.max(0, vh - bottom)}px`;

  // Left pane: cutout height, left of cutout
  panes.left.style.top = `${top}px`;
  panes.left.style.left = '0px';
  panes.left.style.width = `${left}px`;
  panes.left.style.height = `${height}px`;

  // Right pane: cutout height, right of cutout
  panes.right.style.top = `${top}px`;
  panes.right.style.left = `${right}px`;
  panes.right.style.width = `${Math.max(0, vw - right)}px`;
  panes.right.style.height = `${height}px`;

  ringEl.style.display = 'block';
  ringEl.style.top = `${top}px`;
  ringEl.style.left = `${left}px`;
  ringEl.style.width = `${width}px`;
  ringEl.style.height = `${height}px`;

  return { top, left, right, bottom, width, height };
}

function bindGlobalTourEventBridge() {
  if (eventBridgeBound || typeof window === 'undefined') return;
  eventBridgeBound = true;
  window.addEventListener('cs2:tour-event', (ev) => {
    const detail = ev?.detail || {};
    notifyTourEvent(String(detail.type || ''), detail);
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
  let lastScrolledStepId = '';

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
      <section class="tour-popover" role="dialog" aria-modal="false" aria-live="polite" data-tour-popover></section>
    </div>`;

  const panes = {
    top: root.querySelector('[data-tour-pane="top"]'),
    bottom: root.querySelector('[data-tour-pane="bottom"]'),
    left: root.querySelector('[data-tour-pane="left"]'),
    right: root.querySelector('[data-tour-pane="right"]'),
  };
  const ringEl = root.querySelector('[data-tour-ring]');
  const popoverEl = root.querySelector('[data-tour-popover]');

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

    const prevLabel = isFa ? 'قبلی' : 'Back';
    const nextLabel = step.isFinal
      ? isFa
        ? 'پایان آموزش'
        : 'Finish Tour'
      : isFa
        ? 'بعدی'
        : 'Next';
    const remindLabel = isFa ? 'بعداً یادآوری کن' : 'Remind Later';
    const neverLabel = isFa ? 'دیگر نشان نده' : "Don't Show Again";
    const stepCounter = `${fmtDigits(idx + 1)} / ${fmtDigits(total)}`;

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
          <button type="button" class="btn btn--primary btn--sm" data-tour-action="next">${esc(nextLabel)}</button>
        </div>
        <div class="tour-popover__dismiss-row">
          <button type="button" class="tour-dismiss-btn" data-tour-action="remind">${esc(remindLabel)}</button>
          <button type="button" class="tour-dismiss-btn tour-dismiss-btn--never" data-tour-action="never">${esc(neverLabel)}</button>
        </div>
      </div>`;
  };

  const syncLayout = ({ scrollIntoView = false } = {}) => {
    if (destroyed) return;
    const { step } = getStepAndMeta();
    if (!step) return;
    const selector = resolveStepSelector(step);
    const targetEl = queryVisibleTarget(selector);

    if (scrollIntoView && targetEl && lastScrolledStepId !== step.id) {
      lastScrolledStepId = step.id;
      const rect = targetEl.getBoundingClientRect();
      const inView = rect.top >= 56 && rect.bottom <= window.innerHeight - 64;
      if (!inView && typeof targetEl.scrollIntoView === 'function') {
        try {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        } catch {}
      }
    }

    const cutoutRect = applyCutoutGeometry(panes, ringEl, targetEl);
    positionPopover(popoverEl, cutoutRect);
  };

  const scheduleSync = ({ scrollIntoView = false } = {}) => {
    if (destroyed) return;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      syncLayout({ scrollIntoView });
    });
  };

  const navigateAndPrepareStep = async (step) => {
    if (!step || destroyed) return;

    // Manage chat panel state cleanly for Step 8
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
      setTimeout(() => scheduleSync({ scrollIntoView: false }), 260);
    }, 120);
  };

  const goToStep = (nextId) => {
    currentStepId = nextId;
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

  const onDocClick = (ev) => {
    if (destroyed) return;
    const target = ev.target;
    if (!target || !target.closest) return;
    if (target.closest('#tour-root')) return;

    // Auto-advance when the user follows the highlighted interactive control!
    if (currentStepId === 'settings_byok_tab' && target.closest('[data-settings-tab="byok"]')) {
      setTimeout(() => goToStep('settings_byok_card'), 120);
    } else if (currentStepId === 'go_upload_tab' && target.closest('[data-nav-key="upload"]')) {
      setTimeout(() => goToStep('upload_box'), 220);
    } else if (currentStepId === 'go_maps_tab' && target.closest('[data-nav-key="maps"]')) {
      setTimeout(() => goToStep('maps_overview'), 220);
    } else if (currentStepId === 'go_coach_tab' && target.closest('[data-nav-key="coach"]')) {
      setTimeout(() => goToStep('coach_overview'), 220);
    } else if (currentStepId === 'chat_fab' && target.closest('[data-chat-action="toggle"]')) {
      setTimeout(() => goToStep('chat_panel'), 160);
    } else if (currentStepId === 'matches_history' && target.closest('a[href^="/matches/"]')) {
      setTimeout(() => {
        if (getLatestMatchId()) goToStep('match_detail_overview');
      }, 280);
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
    const tag = String(document.activeElement?.tagName || '').toLowerCase();
    const editing = tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      handleRemindLater();
      return;
    }
    if (editing) return;
    const isRtl = getLocale() === 'fa';
    if (ev.key === 'ArrowRight') {
      isRtl ? handlePrev() : handleNext();
    } else if (ev.key === 'ArrowLeft') {
      isRtl ? handleNext() : handlePrev();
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
      renderPopover();
      scheduleSync({ scrollIntoView: false });
    },
    ['steamProfile', 'userVault', 'byok', 'quota', 'chat', 'matches', 'ui']
  );

  // Observe main DOM mutations softly so spotlight tracks async renders (e.g. Drive index)
  const observer = typeof MutationObserver === 'function'
    ? new MutationObserver(() => scheduleSync({ scrollIntoView: false }))
    : null;
  if (observer) {
    const mainEl = document.getElementById('app-main');
    if (mainEl) observer.observe(mainEl, { childList: true, subtree: false });
  }

  popoverEl.addEventListener('click', onPopoverClick);
  document.addEventListener('click', onDocClick, true);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('cs2:routechange', onRouteChange);
  window.addEventListener('resize', onResizeOrScroll);
  window.addEventListener('scroll', onResizeOrScroll, true);

  activeCtrl = {
    onEvent: (type) => {
      if (destroyed) return;
      if (type === 'avatar-toggled' && currentStepId === 'avatar_settings') {
        setTimeout(() => scheduleSync({ scrollIntoView: false }), 60);
      } else if (type === 'steam-saved' && currentStepId === 'settings_steam') {
        renderPopover();
        scheduleSync({ scrollIntoView: false });
      } else if (type === 'byok-saved' && (currentStepId === 'settings_byok_card' || currentStepId === 'settings_quota_feedback')) {
        goToStep('settings_quota_feedback');
      } else if (type === 'demo-completed' && (currentStepId === 'upload_box' || currentStepId === 'upload_steam_btns' || currentStepId === 'go_upload_tab')) {
        goToStep('matches_history');
      }
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      window.__CS2TourActive = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (settleTimer) clearTimeout(settleTimer);
      unsubState();
      if (observer) observer.disconnect();
      popoverEl.removeEventListener('click', onPopoverClick);
      document.removeEventListener('click', onDocClick, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('cs2:routechange', onRouteChange);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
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
