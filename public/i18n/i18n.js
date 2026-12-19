/*!
 * CS2 Coach / CS2 Lobby - Client i18n Engine
 * Extensible multi-locale dictionary registry with first-visit browser language detection
 * and persistent user preference in localStorage.
 */
(function initCS2I18n(rootFactory) {
  const api = rootFactory(typeof window !== 'undefined' ? window : globalThis);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.CS2I18n = api;
  }
})(function createCS2I18n(globalRef) {
  const STORAGE_KEY = 'cs2_locale_v1';
  const DEFAULT_LOCALE = 'fa';

  const registry = Object.create(null);
  const listeners = new Set();

  let currentLocale = DEFAULT_LOCALE;
  let initialized = false;
  let initializedSource = 'default';

  function getSafeStorage(storageOverride) {
    if (storageOverride) return storageOverride;
    try {
      return globalRef && globalRef.localStorage ? globalRef.localStorage : null;
    } catch {
      return null;
    }
  }

  function flattenMessages(input, prefix, target) {
    if (!input || typeof input !== 'object') return target;
    Object.keys(input).forEach((key) => {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      const val = input[key];
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        flattenMessages(val, fullKey, target);
      } else if (val !== undefined && val !== null) {
        target[fullKey] = String(val);
      }
    });
    return target;
  }

  function normalizeLocaleCode(rawCode) {
    const clean = String(rawCode || '').trim().toLowerCase().replace(/_/g, '-');
    if (!clean) return '';
    if (registry[clean]) return clean;
    const base = clean.split('-')[0];
    if (base && registry[base]) return base;
    return clean;
  }

  function resolveSupportedLocale(rawCode) {
    const clean = String(rawCode || '').trim().toLowerCase().replace(/_/g, '-');
    if (!clean) return '';
    if (registry[clean]) return clean;
    const base = clean.split('-')[0];
    if (base && registry[base]) return base;
    return '';
  }

  function registerLocale(code, meta = {}, messages = {}) {
    const normalized = String(code || '').trim().toLowerCase().replace(/_/g, '-');
    if (!normalized) throw new Error('Locale code is required');
    const existing = registry[normalized];
    const dir = String(meta.dir || existing?.meta?.dir || 'ltr').toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
    const nextMeta = {
      code: normalized,
      nativeLabel: String(meta.nativeLabel || existing?.meta?.nativeLabel || normalized.toUpperCase()),
      shortLabel: String(meta.shortLabel || existing?.meta?.shortLabel || normalized.slice(0, 2).toUpperCase()),
      dir,
      bcp47: String(meta.bcp47 || existing?.meta?.bcp47 || normalized),
      htmlLang: String(meta.htmlLang || existing?.meta?.htmlLang || normalized),
    };
    const flat = existing ? Object.assign(Object.create(null), existing.messages) : Object.create(null);
    flattenMessages(messages, '', flat);
    registry[normalized] = { meta: nextMeta, messages: flat };
    return nextMeta;
  }

  function registerMessages(code, messages = {}) {
    const normalized = resolveSupportedLocale(code) || String(code || '').trim().toLowerCase().replace(/_/g, '-');
    if (!normalized) return false;
    if (!registry[normalized]) {
      registerLocale(normalized, {}, messages);
      return true;
    }
    flattenMessages(messages, '', registry[normalized].messages);
    return true;
  }

  function getSupportedLocales() {
    return Object.keys(registry).map((code) => ({ ...registry[code].meta }));
  }

  function isSupportedLocale(code) {
    return Boolean(resolveSupportedLocale(code));
  }

  function getLocaleMeta(code = currentLocale) {
    const resolved = resolveSupportedLocale(code) || DEFAULT_LOCALE;
    return { ...(registry[resolved]?.meta || { code: DEFAULT_LOCALE, nativeLabel: 'فارسی', shortLabel: 'FA', dir: 'rtl', bcp47: 'fa-IR', htmlLang: 'fa' }) };
  }

  function readStoredLocale(storageOverride) {
    const storage = getSafeStorage(storageOverride);
    if (!storage) return '';
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return resolveSupportedLocale(raw);
    } catch {
      return '';
    }
  }

  function writeStoredLocale(code, storageOverride) {
    const storage = getSafeStorage(storageOverride);
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, code);
      return true;
    } catch {
      return false;
    }
  }

  function detectBrowserLocale(navigatorOverride) {
    const nav = navigatorOverride || (globalRef && globalRef.navigator ? globalRef.navigator : null);
    if (!nav) return DEFAULT_LOCALE;
    const candidates = [];
    if (Array.isArray(nav.languages)) {
      nav.languages.forEach((lang) => { if (lang) candidates.push(lang); });
    }
    if (nav.language) candidates.push(nav.language);
    if (nav.userLanguage) candidates.push(nav.userLanguage);
    for (let i = 0; i < candidates.length; i += 1) {
      const matched = resolveSupportedLocale(candidates[i]);
      if (matched) return matched;
    }
    return DEFAULT_LOCALE;
  }

  function syncHtmlLangAttribute(code) {
    const doc = globalRef && globalRef.document ? globalRef.document : null;
    if (!doc || !doc.documentElement) return;
    const meta = getLocaleMeta(code);
    doc.documentElement.setAttribute('lang', meta.htmlLang || meta.code);
    doc.documentElement.setAttribute('dir', meta.dir === 'rtl' ? 'rtl' : 'ltr');
    doc.documentElement.setAttribute('data-locale', meta.code);
  }

  function init(options = {}) {
    const stored = readStoredLocale(options.storage);
    const detected = stored || detectBrowserLocale(options.navigator);
    const prev = currentLocale;
    currentLocale = resolveSupportedLocale(detected) || DEFAULT_LOCALE;
    initialized = true;
    initializedSource = stored ? 'storage' : 'browser';
    if (options.persistDetected && !stored) {
      writeStoredLocale(currentLocale, options.storage);
    }
    syncHtmlLangAttribute(currentLocale);
    if (options.emit && prev !== currentLocale) {
      emitLocaleChange(currentLocale, prev);
    }
    return { locale: currentLocale, source: initializedSource, meta: getLocaleMeta(currentLocale) };
  }

  function emitLocaleChange(locale, prevLocale) {
    const detail = { locale, prevLocale, meta: getLocaleMeta(locale) };
    listeners.forEach((cb) => {
      try { cb(detail); } catch (err) {
        if (globalRef?.console?.warn) globalRef.console.warn('CS2I18n listener error:', err);
      }
    });
    if (globalRef && typeof globalRef.dispatchEvent === 'function' && typeof globalRef.CustomEvent === 'function') {
      try {
        globalRef.dispatchEvent(new globalRef.CustomEvent('cs2:localechange', { detail }));
      } catch {}
    }
  }

  function setLocale(code, options = {}) {
    const resolved = resolveSupportedLocale(code);
    if (!resolved) return false;
    const prev = currentLocale;
    currentLocale = resolved;
    initialized = true;
    if (options.persist !== false) {
      writeStoredLocale(resolved, options.storage);
      initializedSource = 'storage';
    }
    syncHtmlLangAttribute(resolved);
    if (prev !== resolved || options.forceEmit) {
      emitLocaleChange(resolved, prev);
    }
    return true;
  }

  function getLocale() {
    if (!initialized) init();
    return currentLocale;
  }

  function onLocaleChange(callback) {
    if (typeof callback !== 'function') return function noop() {};
    listeners.add(callback);
    return function unsubscribe() {
      listeners.delete(callback);
    };
  }

  function interpolate(template, vars) {
    if (!vars || typeof vars !== 'object') return template;
    return String(template).replace(/\{([a-zA-Z0-9_.-]+)\}/g, (match, name) => {
      if (Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null) {
        return String(vars[name]);
      }
      return match;
    });
  }

  function t(key, vars, fallbackOrOpts) {
    if (!initialized) init();
    const opts = typeof fallbackOrOpts === 'object' && fallbackOrOpts !== null
      ? fallbackOrOpts
      : { fallback: fallbackOrOpts };
    const reqLocale = resolveSupportedLocale(opts.locale) || currentLocale;
    const baseLocale = reqLocale.includes('-') ? resolveSupportedLocale(reqLocale.split('-')[0]) : '';

    let raw;
    if (registry[reqLocale] && Object.prototype.hasOwnProperty.call(registry[reqLocale].messages, key)) {
      raw = registry[reqLocale].messages[key];
    } else if (baseLocale && registry[baseLocale] && Object.prototype.hasOwnProperty.call(registry[baseLocale].messages, key)) {
      raw = registry[baseLocale].messages[key];
    } else if (registry[DEFAULT_LOCALE] && Object.prototype.hasOwnProperty.call(registry[DEFAULT_LOCALE].messages, key)) {
      raw = registry[DEFAULT_LOCALE].messages[key];
    } else if (typeof opts.fallback === 'string') {
      raw = opts.fallback;
    } else {
      raw = key;
    }
    return interpolate(raw, vars);
  }

  function hasKey(key, locale = currentLocale) {
    const resolved = resolveSupportedLocale(locale);
    return Boolean(resolved && registry[resolved] && Object.prototype.hasOwnProperty.call(registry[resolved].messages, key));
  }

  function getMissingKeys(targetLocale, baseLocale = DEFAULT_LOCALE) {
    const target = resolveSupportedLocale(targetLocale);
    const base = resolveSupportedLocale(baseLocale);
    if (!target || !base) return [];
    const baseMsgs = registry[base].messages;
    const targetMsgs = registry[target].messages;
    return Object.keys(baseMsgs).filter((k) => !Object.prototype.hasOwnProperty.call(targetMsgs, k));
  }

  function formatNumber(value, intlOpts) {
    const num = Number(value);
    if (!Number.isFinite(num)) return String(value ?? '—');
    const meta = getLocaleMeta();
    try {
      return new Intl.NumberFormat(meta.bcp47, intlOpts).format(num);
    } catch {
      return String(num);
    }
  }

  function formatDate(value, intlOpts) {
    if (!value) return '—';
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const meta = getLocaleMeta();
    try {
      return new Intl.DateTimeFormat(meta.bcp47, intlOpts).format(d);
    } catch {
      return d.toISOString().slice(0, 10);
    }
  }

  registerLocale(
    'fa',
    {
      nativeLabel: 'فارسی',
      shortLabel: 'FA',
      dir: 'rtl',
      bcp47: 'fa-IR',
      htmlLang: 'fa',
    },
    {
      meta: {
        title: 'CS2 Lobby',
        description: 'هاب عمومی Counter-Strike 2 برای درفت مپ ۵v۵، تاریخچه مسابقات و آمار فردی استیم.',
      },
      brand: {
        title: 'CS2 LOBBY',
        subtitle: '5V5 & STEAM',
        logoAlt: 'لوگوی CS2 Lobby',
        returnTitle: 'بازگشت به دروازهٔ ورود و انتخاب مسیر',
      },
      loader: {
        ariaLabel: 'در حال بارگذاری سایت',
      },
      lang: {
        label: 'زبان',
        switchAria: 'انتخاب زبان رابط کاربری',
        switchedToast: 'زبان برنامه به {lang} تغییر یافت.',
      },
      workspace: {
        ariaLabel: 'تغییر حالت لابی ۵v۵ و فضای استیم من',
        public: 'لابی ۵v۵',
        personal: 'فضای استیم من',
      },
      nav: {
        desktopAria: 'ناوبری دسکتاپ',
        mobileAria: 'ناوبری موبایل',
        draft: 'اتاق مسابقه',
        draftMob: 'اتاق مسابقه',
        players: 'بازیکنان و افتخارات',
        playersMob: 'بازیکنان',
        matches: 'تاریخچه و دسته‌ها',
        matchesMob: 'تاریخچه',
        teams: 'رقابت تیم‌ها',
        teamsMob: 'تیم‌ها',
        personalDashboard: 'داشبورد استیم من',
        personalDashboardMob: 'داشبورد',
        personalLog: 'ثبت بازی جدید',
        personalLogMob: 'ثبت بازی',
        personalMatches: 'آرشیو بازی‌ها و دموها',
        personalMatchesMob: 'آرشیو',
        backToLobby: 'لابی ۵v۵',
        backToLobbyTitle: 'بازگشت به لابی ۵v۵',
      },
      header: {
        installApp: 'نصب وب‌اپ',
        adminPanel: 'پنل مدیریت',
        adminTitle: 'پنل مدیریت (Admin)',
        adminPinBtn: 'ورود ادمین (PIN)',
        adminPinTitle: 'ورود به پنل مدیریت با کد ادمین',
        playerLogin: 'ورود بازیکن',
      },
      authMenu: {
        ariaLabel: 'منوی حساب بازیکن',
        driveConnected: 'CS2 Data متصل',
        driveMatchesSuffix: 'بازی',
        driveRefreshing: 'در حال تمدید درایو...',
        driveNeedsRenew: 'نیاز به تمدید درایو',
        driveDisconnected: 'درایو متصل نشده',
        personalDashboard: 'داشبورد شخصی',
        changeTempPass: 'تغییر رمز موقت',
        driveSettings: 'تنظیمات درایو CS2 Data',
        statusConnected: 'متصل',
        statusConnect: 'اتصال',
        legacyMigration: 'مهاجرت از OAuth قدیمی',
        toolBadge: 'ابزار',
        changePass: 'تغییر رمز عبور',
        publicProfile: 'پروفایل عمومی من',
        logout: 'خروج',
      },
      footer: {
        privacy: 'حریم خصوصی / Privacy',
        summary: 'CS2 LOBBY · مرکز آمار دورهمی ۵v۵ و فضای تحلیل شخصی استیم',
        tagline: 'GG WP — رقابت دقیق، تحلیل حرفه‌ای',
      },
      entry: {
        topbarAria: 'نوار بالای دروازهٔ ورود',
        eyebrow: 'COUNTER-STRIKE 2 · ENTRY PORTAL',
        title: 'مسیر ورود خود را انتخاب کنید',
        subtitle: 'وارد لابی عمومی دورهمی ۵v۵ شوید یا مستقیم به فضای شخصی استیم و آرشیو گوگل درایو خود بروید.',
        publicAria: 'لابی عمومی ۵v۵',
        publicBadge: 'لابی عمومی · بدون نیاز به حساب',
        publicTitle: 'لابی عمومی ۵v۵',
        publicDesc: 'درفت مپ BO3/BO5، تیم‌ساز هوشمند، جدول رده‌بندی و تاریخچهٔ بازی‌های گروهی.',
        publicStatsAria: 'آمار زندهٔ لابی عمومی',
        publicMatchesLabel: 'مسابقهٔ لابی',
        publicPlayersLabel: 'بازیکن ثبت‌شده',
        publicLatestMatch: 'آخرین مچ',
        publicNoMatches: 'هنوز مسابقه‌ای ثبت نشده است',
        publicWinnerPrefix: 'برنده',
        publicCta: 'ورود به لابی ۵v۵ (بدون نیاز به حساب) ←',
        personalAria: 'فضای شخصی استیم',
        personalSessionBadge: 'فضای شخصی استیم · نشست فعال',
        personalGuestBadge: 'فضای شخصی استیم · CS2 Data',
        personalTitle: 'فضای شخصی استیم (CS2 Data)',
        personalDesc: 'با حساب کاربری بازیکن وارد شوید تا بازی‌ها و دموهای شخصی شما به‌صورت امن در Google Drive خودتان ذخیره و تحلیل شوند.',
        personalStatsAria: 'خلاصهٔ آمار استیم شخصی',
        personalMatchesLabel: 'بازی شخصی',
        personalWinRateLabel: 'نرخ برد',
        personalMustChangeWarn: 'برای ورود به داشبورد شخصی، ابتدا رمز عبور موقت خود را تغییر دهید.',
        personalChangePassCta: 'تغییر رمز موقت و ادامه ←',
        personalContinueCta: 'ادامه به داشبورد شخصی ←',
        personalProfileBtn: 'پروفایل عمومی من',
        personalLogoutBtn: 'تغییر حساب / خروج',
        usernameLabel: 'نام کاربری',
        usernamePlaceholder: 'نام کاربری یا نام بازیکن',
        passwordLabel: 'رمز عبور',
        showPassword: 'نمایش',
        hidePassword: 'مخفی',
        rememberMe: 'مرا به خاطر بسپار (ورود خودکار در دفعات بعد)',
        driveFolderHint: 'اتصال امن به پوشهٔ CS2 Data',
        loginCta: 'ورود به فضای شخصی ←',
        loginMissingErr: 'نام کاربری و رمز عبور را وارد کنید.',
        loginFailedErr: 'ورود ناموفق بود. نام کاربری یا رمز عبور را بررسی کنید.',
        welcomeToast: 'خوش آمدید {name}!',
        autoEnterLabel: 'دفعهٔ بعد مستقیم وارد انتخاب قبلی شو',
        autoEnterOnToast: 'دفعهٔ بعد مستقیم وارد انتخاب قبلی می‌شوید (کلیک روی لوگو = بازگشت به این صفحه).',
        autoEnterOffToast: 'ورود خودکار غیرفعال شد؛ هر بار صفحهٔ انتخاب مسیر نمایش داده می‌شود.',
        bottomBrandHint: 'برای بازگشت به این صفحه در هر لحظه روی لوگوی {brand} کلیک کنید',
        driveConnectedShort: 'CS2 Data متصل',
        driveRefreshingShort: 'در حال اتصال درایو...',
        driveNeedsRenewShort: 'نیاز به تمدید درایو',
        driveDisconnectedShort: 'درایو متصل نشده',
      },
      common: {
        loading: 'در حال بارگذاری...',
        close: 'بستن',
        save: 'ذخیره',
        cancel: 'انصراف',
        confirm: 'تأیید',
        adminLoginTitle: 'ورود مدیر',
        adminLoginDesc: 'کد ادمین را برای ثبت یا مدیریت اطلاعات وارد کنید.',
        adminPinLabel: 'کد دسترسی',
        adminLoginBtn: 'ورود به پنل ←',
      },
    }
  );

  registerLocale(
    'en',
    {
      nativeLabel: 'English',
      shortLabel: 'EN',
      dir: 'ltr',
      bcp47: 'en-US',
      htmlLang: 'en',
    },
    {
      meta: {
        title: 'CS2 Lobby',
        description: 'Counter-Strike 2 hub for 5v5 map drafting, match history, and personal Steam demo analytics.',
      },
      brand: {
        title: 'CS2 LOBBY',
        subtitle: '5V5 & STEAM',
        logoAlt: 'CS2 Lobby Logo',
        returnTitle: 'Return to entry portal & workspace selector',
      },
      loader: {
        ariaLabel: 'Loading site',
      },
      lang: {
        label: 'Language',
        switchAria: 'Select interface language',
        switchedToast: 'Language switched to {lang}.',
      },
      workspace: {
        ariaLabel: 'Switch between 5v5 Lobby and My Steam Space',
        public: '5v5 Lobby',
        personal: 'My Steam Space',
      },
      nav: {
        desktopAria: 'Desktop navigation',
        mobileAria: 'Mobile navigation',
        draft: 'Match Room',
        draftMob: 'Match Room',
        players: 'Players & Medals',
        playersMob: 'Players',
        matches: 'History & Series',
        matchesMob: 'History',
        teams: 'Teams Rivalry',
        teamsMob: 'Teams',
        personalDashboard: 'My Steam Dashboard',
        personalDashboardMob: 'Dashboard',
        personalLog: 'Log New Match',
        personalLogMob: 'Log Match',
        personalMatches: 'Matches & Demos Archive',
        personalMatchesMob: 'Archive',
        backToLobby: '5v5 Lobby',
        backToLobbyTitle: 'Return to 5v5 Lobby',
      },
      header: {
        installApp: 'Install App',
        adminPanel: 'Admin Panel',
        adminTitle: 'Admin Panel',
        adminPinBtn: 'Admin Sign In (PIN)',
        adminPinTitle: 'Open Admin Panel with PIN',
        playerLogin: 'Player Sign In',
      },
      authMenu: {
        ariaLabel: 'Player account menu',
        driveConnected: 'CS2 Data Connected',
        driveMatchesSuffix: 'matches',
        driveRefreshing: 'Refreshing Drive...',
        driveNeedsRenew: 'Drive renewal needed',
        driveDisconnected: 'Drive not connected',
        personalDashboard: 'Personal Dashboard',
        changeTempPass: 'Change Temporary Password',
        driveSettings: 'CS2 Data Drive Settings',
        statusConnected: 'Connected',
        statusConnect: 'Connect',
        legacyMigration: 'Legacy OAuth Migration',
        toolBadge: 'Tool',
        changePass: 'Change Password',
        publicProfile: 'My Public Profile',
        logout: 'Sign Out',
      },
      footer: {
        privacy: 'Privacy Policy',
        summary: 'CS2 LOBBY · 5v5 Lobby Stats & Personal Steam Analytics Hub',
        tagline: 'GG WP — Precision Competition, Pro Analysis',
      },
      entry: {
        topbarAria: 'Entry portal top bar',
        eyebrow: 'COUNTER-STRIKE 2 · ENTRY PORTAL',
        title: 'Choose Your Workspace',
        subtitle: 'Enter the public 5v5 community lobby or jump straight into your personal Steam analytics and Google Drive archive.',
        publicAria: 'Public 5v5 Lobby',
        publicBadge: 'Public Lobby · No Account Needed',
        publicTitle: 'Public 5v5 Lobby',
        publicDesc: 'BO3/BO5 map veto draft, smart team balancer, player leaderboards, and community match history.',
        publicStatsAria: 'Live public lobby stats',
        publicMatchesLabel: 'Lobby Matches',
        publicPlayersLabel: 'Registered Players',
        publicLatestMatch: 'Latest Match',
        publicNoMatches: 'No matches recorded yet',
        publicWinnerPrefix: 'Winner',
        publicCta: 'Enter 5v5 Lobby (No Sign-In Needed) →',
        personalAria: 'Personal Steam Space',
        personalSessionBadge: 'Personal Steam Space · Active Session',
        personalGuestBadge: 'Personal Steam Space · CS2 Data',
        personalTitle: 'Personal Steam Space (CS2 Data)',
        personalDesc: 'Sign in with your player account to save and analyze personal matches and demos securely in your own Google Drive.',
        personalStatsAria: 'Personal Steam stats summary',
        personalMatchesLabel: 'Personal Matches',
        personalWinRateLabel: 'Win Rate',
        personalMustChangeWarn: 'Please change your temporary password before opening your personal dashboard.',
        personalChangePassCta: 'Change Password & Continue →',
        personalContinueCta: 'Continue to Personal Dashboard →',
        personalProfileBtn: 'My Public Profile',
        personalLogoutBtn: 'Switch Account / Sign Out',
        usernameLabel: 'Username',
        usernamePlaceholder: 'Username or player name',
        passwordLabel: 'Password',
        showPassword: 'Show',
        hidePassword: 'Hide',
        rememberMe: 'Remember me (auto sign-in next time)',
        driveFolderHint: 'Secure sync with your CS2 Data folder',
        loginCta: 'Sign In to Personal Space →',
        loginMissingErr: 'Please enter both username and password.',
        loginFailedErr: 'Sign in failed. Check your username or password.',
        welcomeToast: 'Welcome back, {name}!',
        autoEnterLabel: 'Open my previous workspace automatically next time',
        autoEnterOnToast: 'Auto-enter enabled. Click the logo anytime to return to this portal.',
        autoEnterOffToast: 'Auto-enter disabled; workspace selector will show each visit.',
        bottomBrandHint: 'Click the {brand} logo anytime to return to this screen',
        driveConnectedShort: 'CS2 Data Connected',
        driveRefreshingShort: 'Connecting Drive...',
        driveNeedsRenewShort: 'Drive Renewal Needed',
        driveDisconnectedShort: 'Drive Disconnected',
      },
      common: {
        loading: 'Loading...',
        close: 'Close',
        save: 'Save',
        cancel: 'Cancel',
        confirm: 'Confirm',
        adminLoginTitle: 'Admin Sign In',
        adminLoginDesc: 'Enter the admin PIN to manage lobby records.',
        adminPinLabel: 'Access Code',
        adminLoginBtn: 'Open Admin Panel →',
      },
    }
  );

  return {
    STORAGE_KEY,
    DEFAULT_LOCALE,
    init,
    t,
    hasKey,
    getMissingKeys,
    getLocale,
    setLocale,
    getLocaleMeta,
    getSupportedLocales,
    isSupportedLocale,
    registerLocale,
    registerMessages,
    detectBrowserLocale,
    readStoredLocale,
    normalizeLocaleCode,
    onLocaleChange,
    formatNumber,
    formatDate,
  };
});
