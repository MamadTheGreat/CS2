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
        title: 'CS2 Coach',
        description: 'تحلیل هوشمند بازی‌های Counter-Strike 2 با آپلود دمو (.dem)، آرشیو اختصاصی Google Drive و مربی هوش مصنوعی شخصی‌سازی‌شده.',
      },
      brand: {
        title: 'CS2 Coach',
        subtitle: 'PERSONAL ANALYTICS',
        logoAlt: 'لوگوی CS2 Coach',
        returnTitle: 'بازگشت به صفحهٔ اصلی CS2 Coach',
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
        accountSettingsGoogle: 'تنظیمات حساب گوگل',
        publicProfile: 'پروفایل عمومی من',
        logout: 'خروج',
      },
      lobbyLink: {
        memberTitle: 'عضویت تأییدشدهٔ لابی ۵v۵',
        memberDesc: 'حساب گوگل شما به پروفایل لابی دوستانه متصل است. هم تاریخچهٔ شخصی و هم کارنامهٔ لابی ۵v۵ در دسترس شماست.',
        openProfileBtn: 'مشاهدهٔ پروفایل لابی ۵v۵',
        unlinkBtn: 'لغو اتصال جیمیل از لابی',
        unlinkConfirm: 'اتصال جیمیل شما از این بازیکن لابی قطع می‌شود و حساب شما به حالت فضای شخصی مستقل برمی‌گردد. نام کاربری و رمز قدیمی (در صورت وجود) حفظ خواهد شد.',
        unlinkedToast: 'اتصال حساب گوگل از لابی قطع شد؛ اکنون در فضای شخصی مستقل هستید.',
        optionalTitle: 'اتصال به لابی دوستانه (اختیاری)',
        optionalDesc: 'اگر از قبل دعوت‌نامهٔ اختصاصی دارید، کد دعوت یک‌بارمصرف را وارد کنید تا حساب گوگل شما به پروفایل لابی متصل شود.',
        invitePlaceholder: 'CS2L-XXXX-XXXX-XXXX-XXXX',
        redeemBtn: 'ثبت کد دعوت',
        redeemingBtn: 'در حال بررسی...',
        linkedToast: 'حساب گوگل شما با موفقیت به پروفایل «{name}» در لابی متصل شد.',
        codeRequiredErr: 'لطفاً کد دعوت لابی را وارد کنید.',
      },
      footer: {
        privacy: 'حریم خصوصی',
        about: 'درباره',
        adminLink: 'ورود مدیریت',
        summary: 'CS2 Coach · تحلیل فردی Counter-Strike 2 و آرشیو امن Google Drive',
        tagline: 'GG WP — بازی هوشمندانه‌تر در هر مچ',
      },
      entry: {
        topbarAria: 'نوار بالای صفحهٔ اصلی CS2 Coach',
        eyebrow: 'CS2 COACH · PERSONAL ANALYTICS',
        title: 'هر مچ CS2 را دقیق تحلیل کن، بازی بعدی را هوشمندانه‌تر ببند',
        subtitle: 'دموهای .dem یا آمار بازی‌هایت را ذخیره کن، الگوهای واقعی افت و قوت خودت را ببین و از مربی هوش مصنوعی متناسب با رنک و نقش خودت بازخورد عملی بگیر.',
        headerCta: 'شروع با گوگل',
        headerDashboardCta: 'داشبورد من',
        showcaseLink: 'نمایش لابی ۵v۵ نمونه',
        visualEyebrow: 'PERSONAL WORKSPACE',
        visualTitle: 'آرشیو شخصی تو، همیشه تحت کنترل خودت',
        visualDesc: 'همهٔ آمارها، دموها و یادداشت‌های تمرینی مستقیماً در پوشهٔ اختصاصی CS2 Data در Google Drive شما نگهداری می‌شوند.',
        cap1Title: 'تحلیل دقیق دمو و اسکوربورد',
        cap1Desc: 'فایل .dem یا تصویر اسکوربورد را آپلود کن تا آمار راند، K/D، ADR و نام مپ به‌صورت خودکار استخراج و به پروفایل خودت متصل شود.',
        cap2Title: 'مربی هوش مصنوعی کالیبره‌شده',
        cap2Desc: 'تحلیل‌ها و برنامهٔ تمرین دقیقاً بر اساس رنک (Premier / FACEIT)، نقش اصلی و مپ‌های فعال تو تنظیم می‌شوند.',
        cap3Title: 'مالکیت کامل روی Google Drive',
        cap3Desc: 'بدون نیاز به رمز استیم یا قفل شدن در یک سرور بسته؛ آرشیو بازی‌ها داخل پوشهٔ CS2 Data حساب گوگل خودت ذخیره می‌شود.',
        trustNote: 'داده‌های شما در Google Drive شخصی شما ذخیره می‌شوند · بدون نیاز به رمز استیم',
        publicAria: 'لابی عمومی ۵v۵',
        publicBadge: 'لابی ۵v۵ نمونه',
        publicTitle: 'لابی ۵v۵ نمونه',
        publicDesc: 'درفت مپ BO3/BO5، تیم‌ساز هوشمند، جدول رده‌بندی و تاریخچهٔ بازی‌های گروهی.',
        publicStatsAria: 'آمار زندهٔ لابی نمونه',
        publicMatchesLabel: 'مسابقهٔ ثبت‌شده',
        publicPlayersLabel: 'بازیکن',
        publicLatestMatch: 'آخرین مچ',
        publicNoMatches: 'هنوز مسابقه‌ای ثبت نشده است',
        publicWinnerPrefix: 'برنده',
        publicCta: 'مشاهدهٔ لابی ۵v۵ نمونه ←',
        personalAria: 'فضای شخصی CS2 Coach',
        personalSessionBadge: 'نشست فعال',
        personalGuestBadge: 'GOOGLE DRIVE',
        personalTitle: 'فضای شخصی CS2 Coach',
        personalDesc: 'با یک کلیک با حساب گوگل وارد شو تا داشبورد شخصی و پوشهٔ امن CS2 Data در Google Drive به‌صورت خودکار متصل شوند.',
        personalStatsAria: 'خلاصهٔ آمار شخصی',
        personalMatchesLabel: 'بازی شخصی',
        personalWinRateLabel: 'نرخ برد',
        personalMustChangeWarn: 'برای ورود به داشبورد شخصی، ابتدا رمز عبور موقت خود را تغییر دهید.',
        personalChangePassCta: 'تغییر رمز موقت و ادامه ←',
        personalContinueCta: 'ادامه به داشبورد شخصی ←',
        personalProfileBtn: 'پروفایل من',
        personalLogoutBtn: 'تغییر حساب / خروج',
        usernameLabel: 'نام کاربری',
        usernamePlaceholder: 'نام کاربری یا نام بازیکن',
        passwordLabel: 'رمز عبور',
        showPassword: 'نمایش',
        hidePassword: 'مخفی',
        rememberMe: 'مرا به خاطر بسپار',
        driveFolderHint: 'پوشهٔ امن CS2 Data در Google Drive',
        loginCta: 'ورود به فضای شخصی ←',
        googleSignInCta: 'شروع با گوگل (اتصال به Google Drive)',
        googleSigningIn: 'در حال ورود و اتصال به گوگل درایو...',
        googleUnifiedHint: 'ورود یک‌مرحله‌ای با جیمیل و اتصال خودکار پوشهٔ شخصی CS2 Data',
        googleDivider: 'ورود با نام کاربری و رمز عبور (اعضای قدیمی)',
        modalLoginTitle: 'ورود به فضای شخصی CS2 Coach',
        modalLoginDesc: 'با حساب گوگل خود وارد شوید تا فضای تحلیل شخصی و پوشهٔ CS2 Data در گوگل درایو به‌صورت خودکار متصل شوند.',
        googleConnectedToast: 'خوش آمدید {name}! حساب گوگل و پوشهٔ شخصی CS2 Data متصل شدند.',
        googleScopeWarnToast: 'وارد حساب گوگل شدید؛ برای همگام‌سازی بازی‌ها، دسترسی Google Drive را تأیید کنید.',
        loginMissingErr: 'نام کاربری و رمز عبور را وارد کنید.',
        loginFailedErr: 'ورود ناموفق بود. نام کاربری یا رمز عبور را بررسی کنید.',
        welcomeToast: 'خوش آمدید {name}!',
        autoEnterLabel: 'دفعهٔ بعد مستقیم وارد فضای قبلی شو',
        autoEnterOnToast: 'دفعهٔ بعد مستقیم وارد انتخاب قبلی می‌شوید (کلیک روی لوگو = بازگشت به صفحهٔ اصلی).',
        autoEnterOffToast: 'ورود خودکار غیرفعال شد؛ هر بار صفحهٔ اصلی نمایش داده می‌شود.',
        bottomBrandHint: 'برای بازگشت به صفحهٔ اصلی در هر لحظه روی لوگوی {brand} کلیک کنید',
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
      onboarding: {
        modalAria: 'راه‌اندازی سریع پروفایل CS2 Coach',
        kicker: 'شروع سریع · حدود ۳۰ ثانیه',
        stepCounter: 'مرحله {current} از {total}',
        skipForNow: 'رد شدن و ورود به داشبورد',
        backBtn: 'قبلی',
        nextBtn: 'ادامه',
        saveBtn: 'ذخیره و شروع',
        savingBtn: 'در حال ذخیره...',
        savedToast: 'تنظیمات CS2 ذخیره شد و در تحلیل مربی هوشمند اعمال می‌شود.',
        skippedToast: 'هر زمان خواستید از تنظیمات حساب می‌توانید پروفایل CS2 را تکمیل کنید.',
        saveErr: 'ذخیرهٔ تنظیمات انجام نشد. دوباره تلاش کنید.',
        editTitle: 'ویرایش پروفایل CS2 و رنک',
        step1Title: 'هویت Steam شما (اختیاری)',
        step1Desc: 'برای شناسایی راحت‌تر در دموهای شخصی، شناسهٔ ۱۷ رقمی SteamID64 یا لینک پروفایل استیم خود را وارد کنید.',
        steamLabel: 'SteamID64 یا لینک پروفایل Steam',
        steamPlaceholder: '76561198012345678 یا steamcommunity.com/id/...',
        steamHint: 'اگر نمی‌دانید: لینک پروفایل استیم یا عدد ۱۷ رقمی شروع‌شونده با 7656119 را بچسبانید. می‌توانید این مرحله را رد کنید.',
        steamResolveBtn: 'بررسی لینک',
        steamResolving: 'در حال بررسی...',
        steamResolvedOk: 'شناسهٔ استیم تأیید شد: {id}',
        steamInvalidErr: 'فرمت معتبر نیست. عدد ۱۷ رقمی (7656119...) یا لینک کامل steamcommunity.com وارد کنید.',
        steamVanityNotResolved: 'تبدیل خودکار لینک سفارشی استیم انجام نشد. می‌توانید عدد ۱۷ رقمی SteamID64 را مستقیم وارد کنید یا فعلاً این بخش را رد کنید.',
        step2Title: 'سطح رقابتی فعلی شما',
        step2Desc: 'مربی هوشمند با انتخاب سیستم و سطح رنک، بازخورد و تمرین‌ها را متناسب با سطح بازی شما تنظیم می‌کند.',
        rankSystemLabel: 'سیستم رنک',
        rankPremier: 'Premier',
        rankFaceit: 'FACEIT',
        rankUnranked: 'بدون رنک / بعداً',
        rankLevelLabel: 'رنک یا محدودهٔ فعلی',
        rankTierUnrankedNote: 'در حالت بدون رنک، مربی از معیار متعادل رقابتی (میانهٔ Premier 10k–15k / FACEIT 5–6) به‌عنوان نقطهٔ شروع استفاده می‌کند.',
        premier_1k_5k: '1k – 5k',
        premier_5k_10k: '5k – 10k',
        premier_10k_15k: '10k – 15k',
        premier_15k_20k: '15k – 20k',
        premier_20k_25k: '20k – 25k',
        premier_25k_30k: '25k – 30k',
        premier_30k_plus: '30k+',
        faceit_1: 'Lvl 1',
        faceit_2: 'Lvl 2',
        faceit_3: 'Lvl 3',
        faceit_4: 'Lvl 4',
        faceit_5: 'Lvl 5',
        faceit_6: 'Lvl 6',
        faceit_7: 'Lvl 7',
        faceit_8: 'Lvl 8',
        faceit_9: 'Lvl 9',
        faceit_10: 'Lvl 10',
        faceit_10_high: 'Lvl 10 (2500+)',
        step3Title: 'نقش اصلی و مپ‌های محبوب',
        step3Desc: 'نقش اصلی خود و مپ‌هایی را که بیشتر بازی می‌کنید انتخاب کنید تا تحلیل مربی و پیشنهاد مپ‌پول شخصی دقیق‌تر شود.',
        roleLabel: 'نقش اصلی در تیم',
        role_entry: 'Entry',
        role_entry_desc: 'ورود اول و ساخت فضا',
        role_awper: 'AWPer',
        role_awper_desc: 'اسنایپر و کنترل خط',
        role_support: 'Support',
        role_support_desc: 'یوتیلیتی، فلش و ترید',
        role_lurker: 'Lurker',
        role_lurker_desc: 'قطع روتیشن و کلاچ',
        role_igl: 'IGL',
        role_igl_desc: 'هدایت راند و کال',
        role_flex: 'Flex',
        role_flex_desc: 'تطبیق‌پذیر در هر نقش',
        mapsLabel: 'مپ‌های اصلی شما ({count} / 9)',
        mapsHint: 'اختیاری — مپ‌های Active Duty مورد علاقه را انتخاب کنید.',
        tierLabel: 'سطح معیار: {tier}',
      },
      profileCalib: {
        title: 'کالیبراسیون CS2 و مربی هوشمند',
        editBtn: 'ویرایش پروفایل CS2',
        steamLabel: 'SteamID64:',
        steamEmpty: 'ثبت نشده',
        rankLabel: 'رنک رقابتی:',
        rankUnranked: 'تنظیم نشده',
        roleLabel: 'نقش اصلی:',
        mapsLabel: 'مپ‌های محبوب:',
        mapsEmpty: 'انتخاب نشده',
        hint: 'این مشخصات مستقیم در پیشنهادها، مقایسهٔ عملکرد و تمرین‌های مربی هوشمند لحاظ می‌شوند.',
      },
      demoMatch: {
        tagAutoSteam: 'این منم · SteamID ✓',
        tagAuto: 'این منم (تطبیق خودکار) ✓',
        tagManual: 'انتخاب‌شده توسط شما ✓',
        matchedByProfileSteam: 'شناسایی خودکار با SteamID64 پروفایل ({id}): بازیکن «{name}» انتخاب شد. در صورت نیاز می‌توانید روی هر بازیکن دیگر کلیک کنید.',
        matchedBySavedAlias: 'ردیف «{name}» بر اساس سابقهٔ قبلی شما انتخاب شده است؛ در صورت مغایرت، روی نام خودتان کلیک کنید.',
        mismatchProfileSteam: 'شناسهٔ SteamID64 ثبت‌شده در پروفایل ({id}) در این دمو یافت نشد. لطفاً با یک کلیک روی نام خودتان از میان بازیکنان زیر انتخاب کنید.',
        noMatchPrompt: 'بازیکن شما به‌صورت خودکار شناسایی نشد؛ لطفاً با یک کلیک روی نام استیم خودتان در لیست زیر کلیک کنید تا امتیاز تیم‌ها و آمار دقیقاً تنظیم شوند.',
        editSteamBtn: 'ویرایش SteamID',
        addSteamBtn: 'ثبت SteamID64',
        pickRequiredHint: 'ابتدا ردیف خودتان را با یک کلیک از جدول ۱۰ بازیکن انتخاب کنید.',
      },
      sample: {
        ctaBtn: 'مشاهدهٔ نمونهٔ زندهٔ آنالیز',
        ctaHint: 'نمونهٔ واقعی Mirage OT (۱۵:۱۳) · بدون ورود · صفر مصرف AI',
        visualBadge: 'نمونهٔ تعاملی بدون ورود',
        bannerBadge: 'نمونهٔ زنده (فقط‌خواندنی)',
        bannerText: 'دموی واقعی de_mirage (اضافه‌وقت ۱۵:۱۳ · ۲۸ راند زنده) — تمامی آمارها قطعی و پاسخ‌های مربی ازپیش‌آماده هستند (۰ فراخوانی Gemini).',
        backHome: 'بازگشت به صفحهٔ اصلی',
        startOwnCta: 'شروع با گوگل (دموی خودت را تحلیل کن)',
        loading: 'در حال بارگذاری نمونهٔ زندهٔ مسابقه...',
        loadError: 'بارگذاری نمونهٔ مسابقه ناموفق بود. لطفاً دوباره تلاش کنید.',
        retry: 'تلاش مجدد',
        metaLine: '{rounds} راند زنده · اضافه‌وقت · تیک‌ریت {tick} · خروجی {ver}',
        knifeExcluded: 'راند چاقو از آمار حذف شده است',
        teamAlpha: 'تیم شروع‌کنندهٔ CT',
        teamBravo: 'تیم شروع‌کنندهٔ T',
        winnerLabel: 'برنده',
        focusedPlayer: 'بازیکن فعال',
        focusHint: 'برای تغییر بازیکن و دیدن تفکیک CT/T، سلاح‌ها و یوتیلیتی، روی هر ردیف کلیک کنید.',
        tabOverview: 'نمای کلی و اسکوربورد',
        tabSides: 'تفکیک CT / T',
        tabWeapons: 'سلاح‌ها و یوتیلیتی',
        tabTactics: 'اکونومی، کلاچ و Calloutها',
        tabCoach: 'مربی هوشمند (نمونه)',
        scoreboardTitle: 'اسکوربورد ۱۰ بازیکن',
        colPlayer: 'بازیکن',
        colTeam: 'تیم',
        colKD: 'K / D / A',
        colADR: 'ADR',
        colKAST: 'KAST',
        colHS: 'HS%',
        colOpen: 'Opening',
        colUtil: 'Util DMG',
        sideTeamTitle: 'مقایسهٔ CT و T در سطح تیم',
        sidePlayerTitle: 'تفکیک CT و T برای {name}',
        sideRounds: 'راندها',
        sideWinPct: 'نرخ برد',
        sideRetakes: 'ریتیک موفق',
        sideOpening: 'راندهای آغازین',
        sidePostPlant: 'برد پس از پلنت',
        sideKillsDeaths: 'کیل / مرگ',
        sideClutches: 'کلاچ موفق',
        sideLimitedNote: 'بعضی ارقام تفکیک سمت بر اساس رویدادهای بازسازی‌شده و با محدودیت نمونه نمایش داده می‌شوند.',
        unavailable: 'موجود نیست',
        weaponsTitle: 'آمار سلاح‌ها برای {name}',
        colWeapon: 'سلاح',
        colKills: 'کیل',
        colDamage: 'دمج',
        colShots: 'شلیک / برخورد',
        colAcc: 'دقت',
        noWeapons: 'داده‌ای از سلاح برای این بازیکن ثبت نشده است.',
        utilityTitle: 'خلاصهٔ یوتیلیتی برای {name}',
        utilThrows: 'کل پرتاب‌ها',
        utilFlash: 'فلش / اسمک / HE / مولوتوف',
        utilEnemyBlind: 'کوری دشمن',
        utilTeamBlind: 'کوری هم‌تیمی',
        utilHeDmg: 'دمج HE',
        utilUnusedTitle: 'یوتیلیتی استفاده‌نشده زمان مرگ',
        econTitle: 'تفکیک اکونومی راندها',
        colBuyType: 'نوع خرید',
        buyPistol: 'پیستول',
        buyEco: 'اکو',
        buyForce: 'فورس‌بای',
        buyHalf: 'هف‌بای',
        buyFull: 'فول‌بای',
        specialEconSummary: 'برد اکو: {ecoWins} · باخت آنتی‌اکو: {antiEco} · بونوس: {bonusW}/{bonusA}',
        tacticalTitle: 'برتری عددی و کلاچ‌ها',
        manAdvLabel: 'تبدیل ۵v۴',
        manDisLabel: 'برد در ۴v۵',
        clutchLabel: 'کلاچ‌های تیم',
        earlyDeathLabel: 'مرگ زیر ۲۰ ثانیه',
        turningTitle: 'نقاط عطف مسابقه (Turning Points)',
        swingLabel: 'امتیاز نوسان',
        roundPrefix: 'راند',
        calloutsTitle: 'مناطق ثبت‌شدهٔ مپ (de_mirage Callouts)',
        calloutNote: 'استخراج‌شده از مختصات مسیر نارنجک‌ها و پلنت‌های بمب توسط نقشهٔ داخلی Calloutها.',
        coverageTitle: 'شفافیت پوشش داده (Coverage)',
        covVoice: 'چت صوتی (Voice)',
        covEcon: 'اقتصاد راندها',
        covShots: 'شلیک‌ها',
        covCallouts: 'مناطق مپ (Callouts)',
        covGrenades: 'پرتاب نارنجک‌ها',
        roundsStripTitle: 'خط زمانی ۲۸ راند زنده',
        coachStrengths: 'نقاط قوت کلیدی',
        coachImprovements: 'فرصت‌های اصلی پیشرفت',
        coachGoalTitle: 'هدف پیشنهادی برای بازی بعدی',
        coachQaTitle: 'سؤالات آمادهٔ مربی (بدون مصرف سهمیهٔ Gemini)',
        coachCtaTitle: 'می‌خواهی دموی خودت همین‌طور تحلیل شود؟',
        coachCtaDesc: 'با اکانت گوگل وارد شو، فایل .dem خودت را آپلود کن تا آمار در پوشهٔ شخصی Google Drive ذخیره و با مربی زنده بررسی شود.',
        statusAvailable: 'کامل',
        statusUnavailable: 'موجود نیست',
        statusNotRequested: 'درخواست‌نشده',
        statusPartial: 'ناقص',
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
        title: 'CS2 Coach',
        description: 'Personal Counter-Strike 2 analytics with .dem parsing, private Google Drive storage, and a rank-calibrated AI coach.',
      },
      brand: {
        title: 'CS2 Coach',
        subtitle: 'PERSONAL ANALYTICS',
        logoAlt: 'CS2 Coach Logo',
        returnTitle: 'Return to CS2 Coach home',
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
        accountSettingsGoogle: 'Google Account Settings',
        publicProfile: 'My Public Profile',
        logout: 'Sign Out',
      },
      lobbyLink: {
        memberTitle: 'Verified 5v5 Lobby Member',
        memberDesc: 'Your Google account is linked to a friend lobby profile. Both your personal history and 5v5 lobby stats are available.',
        openProfileBtn: 'Open 5v5 Lobby Profile',
        unlinkBtn: 'Unlink Google from Lobby',
        unlinkConfirm: 'Your Google email will be unlinked from this lobby player and switched back to your isolated personal workspace. Any backup username/password stays intact.',
        unlinkedToast: 'Google account unlinked from the lobby; you are now in your isolated personal workspace.',
        optionalTitle: 'Join a Friend Lobby (Optional)',
        optionalDesc: 'If you received a personal single-use invite code, enter it below to link this Google account to your lobby profile.',
        invitePlaceholder: 'CS2L-XXXX-XXXX-XXXX-XXXX',
        redeemBtn: 'Redeem Invite Code',
        redeemingBtn: 'Verifying...',
        linkedToast: 'Your Google account is now linked to "{name}" in the 5v5 lobby.',
        codeRequiredErr: 'Please enter your lobby invite code.',
      },
      footer: {
        privacy: 'Privacy',
        about: 'About',
        adminLink: 'Admin',
        summary: 'CS2 Coach · Personal Counter-Strike 2 Analytics & Google Drive Archive',
        tagline: 'GG WP — Smarter Decisions Every Match',
      },
      entry: {
        topbarAria: 'CS2 Coach landing top bar',
        eyebrow: 'CS2 COACH · PERSONAL ANALYTICS',
        title: 'Break Down Every CS2 Match. Win Smarter Next Game.',
        subtitle: 'Save your .dem files or match stats, uncover real patterns in your play, and get practical AI coaching calibrated to your rank, role, and map pool.',
        headerCta: 'Start with Google',
        headerDashboardCta: 'My Dashboard',
        showcaseLink: 'View Sample 5v5 Lobby',
        visualEyebrow: 'PERSONAL WORKSPACE',
        visualTitle: 'Your Match Archive, Owned by You',
        visualDesc: 'Every parsed demo, stat log, and practice note stays inside your private CS2 Data folder in Google Drive.',
        cap1Title: 'Accurate Demo & Scoreboard Parsing',
        cap1Desc: 'Upload a .dem replay or scoreboard screenshot to extract rounds, K/D, ADR, and map stats matched directly to your profile.',
        cap2Title: 'Rank-Calibrated AI Coaching',
        cap2Desc: 'Feedback and training goals adapt automatically to your Premier or FACEIT rating, primary role, and Active Duty maps.',
        cap3Title: 'Private Google Drive Ownership',
        cap3Desc: 'No Steam password required and no closed-server lock-in — your personal history lives inside your own Google Drive.',
        trustNote: 'Stored in your personal Google Drive · No Steam password required',
        publicAria: 'Sample 5v5 Lobby',
        publicBadge: 'Sample 5v5 Lobby',
        publicTitle: 'Sample 5v5 Lobby',
        publicDesc: 'BO3/BO5 map veto draft, smart team balancer, player leaderboards, and community match history.',
        publicStatsAria: 'Live sample lobby stats',
        publicMatchesLabel: 'Matches',
        publicPlayersLabel: 'Players',
        publicLatestMatch: 'Latest Match',
        publicNoMatches: 'No matches recorded yet',
        publicWinnerPrefix: 'Winner',
        publicCta: 'Explore Sample 5v5 Lobby →',
        personalAria: 'Personal CS2 Coach Space',
        personalSessionBadge: 'Active Session',
        personalGuestBadge: 'GOOGLE DRIVE',
        personalTitle: 'Personal CS2 Coach Space',
        personalDesc: 'Sign in with Google in one click to connect your personal dashboard and CS2 Data folder in Google Drive.',
        personalStatsAria: 'Personal stats summary',
        personalMatchesLabel: 'Matches',
        personalWinRateLabel: 'Win Rate',
        personalMustChangeWarn: 'Please change your temporary password before opening your personal dashboard.',
        personalChangePassCta: 'Change Password & Continue →',
        personalContinueCta: 'Continue to My Dashboard →',
        personalProfileBtn: 'My Profile',
        personalLogoutBtn: 'Switch Account / Sign Out',
        usernameLabel: 'Username',
        usernamePlaceholder: 'Username or player name',
        passwordLabel: 'Password',
        showPassword: 'Show',
        hidePassword: 'Hide',
        rememberMe: 'Remember me',
        driveFolderHint: 'Private CS2 Data folder in Google Drive',
        loginCta: 'Sign In to Personal Space →',
        googleSignInCta: 'Start with Google (Connect Google Drive)',
        googleSigningIn: 'Signing in & connecting Drive...',
        googleUnifiedHint: 'One-step Gmail sign-in and automatic CS2 Data folder setup',
        googleDivider: 'Sign in with username & password (existing members)',
        modalLoginTitle: 'Sign In to CS2 Coach',
        modalLoginDesc: 'Sign in with your Google account to automatically connect your personal analytics space and your CS2 Data Drive folder.',
        googleConnectedToast: 'Welcome {name}! Google account & personal CS2 Data folder connected.',
        googleScopeWarnToast: 'Signed in with Google; please grant Google Drive access to sync your CS2 Data folder.',
        loginMissingErr: 'Please enter both username and password.',
        loginFailedErr: 'Sign in failed. Check your username or password.',
        welcomeToast: 'Welcome back, {name}!',
        autoEnterLabel: 'Open my previous workspace automatically next time',
        autoEnterOnToast: 'Auto-enter enabled. Click the logo anytime to return home.',
        autoEnterOffToast: 'Auto-enter disabled; home screen will show each visit.',
        bottomBrandHint: 'Click the {brand} logo anytime to return home',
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
      onboarding: {
        modalAria: 'Quick CS2 Coach Profile Setup',
        kicker: 'Quick Setup · ~30 Seconds',
        stepCounter: 'Step {current} of {total}',
        skipForNow: 'Skip to Dashboard',
        backBtn: 'Back',
        nextBtn: 'Next',
        saveBtn: 'Save & Start',
        savingBtn: 'Saving...',
        savedToast: 'CS2 profile saved and applied to your AI Coach.',
        skippedToast: 'You can complete your CS2 profile anytime from Account Settings.',
        saveErr: 'Could not save your settings. Please try again.',
        editTitle: 'Edit CS2 Profile & Rank',
        step1Title: 'Your Steam Identity (Optional)',
        step1Desc: 'Add your 17-digit SteamID64 or Steam profile link so personal demo matching is faster.',
        steamLabel: 'SteamID64 or Steam Profile URL',
        steamPlaceholder: '76561198012345678 or steamcommunity.com/id/...',
        steamHint: 'Paste your Steam profile URL or the 17-digit ID starting with 7656119. You can skip this step anytime.',
        steamResolveBtn: 'Verify Link',
        steamResolving: 'Checking...',
        steamResolvedOk: 'Steam ID verified: {id}',
        steamInvalidErr: 'Invalid format. Enter a 17-digit ID (7656119...) or a steamcommunity.com URL.',
        steamVanityNotResolved: 'Could not auto-resolve that custom Steam link. Paste the 17-digit SteamID64 directly or skip for now.',
        step2Title: 'Current Competitive Rank',
        step2Desc: 'Choosing your rank system lets the AI Coach tailor advice and drills to your competitive tier.',
        rankSystemLabel: 'Rank System',
        rankPremier: 'Premier',
        rankFaceit: 'FACEIT',
        rankUnranked: 'Unranked / Later',
        rankLevelLabel: 'Current Rating or Level',
        rankTierUnrankedNote: 'While unranked, the coach uses a balanced mid-competitive baseline (Premier 10k–15k / FACEIT 5–6) as a starting point.',
        premier_1k_5k: '1k – 5k',
        premier_5k_10k: '5k – 10k',
        premier_10k_15k: '10k – 15k',
        premier_15k_20k: '15k – 20k',
        premier_20k_25k: '20k – 25k',
        premier_25k_30k: '25k – 30k',
        premier_30k_plus: '30k+',
        faceit_1: 'Lvl 1',
        faceit_2: 'Lvl 2',
        faceit_3: 'Lvl 3',
        faceit_4: 'Lvl 4',
        faceit_5: 'Lvl 5',
        faceit_6: 'Lvl 6',
        faceit_7: 'Lvl 7',
        faceit_8: 'Lvl 8',
        faceit_9: 'Lvl 9',
        faceit_10: 'Lvl 10',
        faceit_10_high: 'Lvl 10 (2500+)',
        step3Title: 'Main Role & Core Maps',
        step3Desc: 'Pick your primary role and the maps you play most so coaching and map-pool tips stay focused.',
        roleLabel: 'Primary Role',
        role_entry: 'Entry',
        role_entry_desc: 'First contact & space',
        role_awper: 'AWPer',
        role_awper_desc: 'Sniper & angle hold',
        role_support: 'Support',
        role_support_desc: 'Utility, flashes & trade',
        role_lurker: 'Lurker',
        role_lurker_desc: 'Cut rotations & clutch',
        role_igl: 'IGL',
        role_igl_desc: 'Mid-round calls & tempo',
        role_flex: 'Flex',
        role_flex_desc: 'Adapts across roles',
        mapsLabel: 'Preferred Maps ({count} / 9)',
        mapsHint: 'Optional — select the Active Duty maps you focus on.',
        tierLabel: 'Benchmark tier: {tier}',
      },
      profileCalib: {
        title: 'CS2 Profile & Coach Calibration',
        editBtn: 'Edit CS2 Profile',
        steamLabel: 'SteamID64:',
        steamEmpty: 'Not linked',
        rankLabel: 'Competitive Rank:',
        rankUnranked: 'Not set',
        roleLabel: 'Main Role:',
        mapsLabel: 'Preferred Maps:',
        mapsEmpty: 'None selected',
        hint: 'These details are applied directly to AI Coach insights, role expectations, and drills.',
      },
      demoMatch: {
        tagAutoSteam: 'This is me · SteamID ✓',
        tagAuto: 'This is me (Auto) ✓',
        tagManual: 'Selected by you ✓',
        matchedByProfileSteam: 'Auto-matched by your profile SteamID64 ({id}): "{name}" was selected. Click any other player if needed.',
        matchedBySavedAlias: '"{name}" was selected based on your previous match history. Click your own row if this is not you.',
        mismatchProfileSteam: 'Your saved profile SteamID64 ({id}) was not found in this demo. Click your row below to select yourself.',
        noMatchPrompt: 'Could not auto-match you in this demo. Click your Steam name below to set team scores and stats accurately.',
        editSteamBtn: 'Edit SteamID',
        addSteamBtn: 'Add SteamID64',
        pickRequiredHint: 'Select your row from the 10-player list with one click before saving.',
      },
      sample: {
        ctaBtn: 'Explore Live Sample Match',
        ctaHint: 'Real Mirage OT replay (15:13) · No sign-in · 0 AI quota used',
        visualBadge: 'Interactive sample — no login',
        bannerBadge: 'Live Sample (Read-Only)',
        bannerText: 'Real de_mirage replay (Overtime 15:13 · 28 live rounds) — all metrics are deterministic and AI coach answers are pre-computed (0 Gemini calls).',
        backHome: 'Back to Home',
        startOwnCta: 'Start with Google (Analyze Your Own Demo)',
        loading: 'Loading live sample match...',
        loadError: 'Could not load the sample match. Please try again.',
        retry: 'Retry',
        metaLine: '{rounds} live rounds · Overtime · {tick} tick · overview {ver}',
        knifeExcluded: 'Knife round excluded from stats',
        teamAlpha: 'Starting CT Roster',
        teamBravo: 'Starting T Roster',
        winnerLabel: 'Winner',
        focusedPlayer: 'Focused Player',
        focusHint: 'Click any player row to inspect their CT/T splits, weapons, and utility breakdown.',
        tabOverview: 'Overview & Scoreboard',
        tabSides: 'CT / T Splits',
        tabWeapons: 'Weapons & Utility',
        tabTactics: 'Economy, Clutches & Callouts',
        tabCoach: 'AI Coach (Sample)',
        scoreboardTitle: '10-Player Scoreboard',
        colPlayer: 'Player',
        colTeam: 'Team',
        colKD: 'K / D / A',
        colADR: 'ADR',
        colKAST: 'KAST',
        colHS: 'HS%',
        colOpen: 'Opening',
        colUtil: 'Util DMG',
        sideTeamTitle: 'Team CT vs T Comparison',
        sidePlayerTitle: 'CT vs T Split for {name}',
        sideRounds: 'Rounds',
        sideWinPct: 'Win Rate',
        sideRetakes: 'Retakes Won',
        sideOpening: 'Opening Rounds',
        sidePostPlant: 'Post-Plant Wins',
        sideKillsDeaths: 'Kills / Deaths',
        sideClutches: 'Clutches Won',
        sideLimitedNote: 'Some event-reconstructed side split figures carry a limited reconciliation note from the reference fixture.',
        unavailable: 'Unavailable',
        weaponsTitle: 'Weapon Stats for {name}',
        colWeapon: 'Weapon',
        colKills: 'Kills',
        colDamage: 'Damage',
        colShots: 'Hits / Shots',
        colAcc: 'Accuracy',
        noWeapons: 'No weapon events recorded for this player.',
        utilityTitle: 'Utility Summary for {name}',
        utilThrows: 'Total Throws',
        utilFlash: 'Flash / Smoke / HE / Molly',
        utilEnemyBlind: 'Enemy Blind',
        utilTeamBlind: 'Team Blind',
        utilHeDmg: 'HE Damage',
        utilUnusedTitle: 'Unused Utility on Death',
        econTitle: 'Round Economy Breakdown',
        colBuyType: 'Buy Tier',
        buyPistol: 'Pistol',
        buyEco: 'Eco',
        buyForce: 'Force Buy',
        buyHalf: 'Half Buy',
        buyFull: 'Full Buy',
        specialEconSummary: 'Eco wins: {ecoWins} · Anti-eco losses: {antiEco} · Bonus: {bonusW}/{bonusA}',
        tacticalTitle: 'Man Advantage & Clutches',
        manAdvLabel: '5v4 Conversion',
        manDisLabel: '4v5 Wins',
        clutchLabel: 'Team Clutches',
        earlyDeathLabel: 'Deaths <20s',
        turningTitle: 'Turning Points',
        swingLabel: 'Swing',
        roundPrefix: 'Round',
        calloutsTitle: 'Resolved Map Callouts (de_mirage)',
        calloutNote: 'Derived from real grenade trajectory coordinates and recorded bomb plants via our built-in callout map.',
        coverageTitle: 'Data Coverage Honesty',
        covVoice: 'Voice Comms',
        covEcon: 'Economy',
        covShots: 'Shots',
        covCallouts: 'Map Callouts',
        covGrenades: 'Grenade Throws',
        roundsStripTitle: '28 Live Rounds Timeline',
        coachStrengths: 'Key Strengths',
        coachImprovements: 'Primary Areas to Improve',
        coachGoalTitle: 'Suggested Next-Match Goal',
        coachQaTitle: 'Pre-Computed Coach Q&A (0 Gemini Calls)',
        coachCtaTitle: 'Want this breakdown on your own matches?',
        coachCtaDesc: 'Sign in with Google, upload a .dem replay, and keep your private archive inside your own Google Drive with live AI coaching.',
        statusAvailable: 'Available',
        statusUnavailable: 'Unavailable',
        statusNotRequested: 'Not requested',
        statusPartial: 'Partial',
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
