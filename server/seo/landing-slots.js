import { LANDING_FAQ_ITEMS, escapeHtmlAttr } from './meta.js';

const LANDING_LOCALE_COPY = {
  en: {
    locale: 'en',
    dir: 'ltr',
    homeHref: '/',
    demoAnalyzerHref: '/cs2-demo-analyzer',
    radarHref: '/cs2-radar-heatmap',
    benchHref: '/cs2-rank-benchmarks',
    fontsHtml:
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500;600;700&family=Space+Grotesk:wght@600;700&display=swap">',
    skipLink: 'Skip to main content',
    navAria: 'Primary navigation',
    langSwitchAria: 'Language switcher',
    drawerAria: 'Mobile navigation',
    navFeatures: 'Features',
    navPrivacy: 'Privacy & BYOK',
    navShowcase: '5v5 League',
    navSignIn: 'Sign in',
    menuOpen: 'Open menu',
    menuClose: 'Close menu',
    heroEyebrow: 'CS2 ANALYTICS PLATFORM · PREMIER & FACEIT',
    heroH1: 'Precision CS2 Demo Analysis. Built to Win Rounds.',
    heroLead:
      'Analyze .dem and .dem.bz2 replays with match-grade accuracy: 2D radar heatmaps, CT/T splits, economy conversion rates, role-adjusted Premier and FACEIT benchmarks, and structured coaching insights — stored privately in your own Google Drive.',
    heroCtaPrimary: 'Sign in with Google',
    heroTrustLine: 'Daily free quota · Private Google Drive storage · Optional Gemini API key (BYOK)',
    heroImgAlt:
      'MatchMind CS2 tactical dashboard featuring a 2D radar heatmap and Premier/FACEIT benchmark charts',
    trustAria: 'Platform specifications and data ownership',
    strip1Title: '9 Active-Duty Maps',
    strip1Sub: '111 mapped callouts on 2D radar',
    strip2Title: 'MR12 & Overtime Engine',
    strip2Sub: 'CT/T, pistol, eco & force splits',
    strip3Title: 'User-Owned Drive Storage',
    strip3Sub: 'Restricted drive.file scope only',
    strip4Title: 'Free Daily Quota + BYOK',
    strip4Sub: 'Optional personal Gemini API key',

    bentoEyebrow: 'DEMO TELEMETRY',
    bentoH2: 'Structured Match Data. Zero Speculation.',
    bentoLinkText: 'Explore Demo Analyzer →',
    bentoMainTitle: 'Automated Parsing & Player Identification',
    bentoMainDesc:
      'Upload replays from Premier, FACEIT, or Competitive (.dem or .dem.bz2). Your SteamID64 is matched automatically, warmup and knife rounds are excluded, and every key metric is compiled into a structured tactical report.',
    bentoImgAlt:
      'CS2 demo parsing overview showing round economy, CT/T splits, and player telemetry',
    bentoSide1Title: 'CT/T Splits & Round Economy',
    bentoSide1Desc:
      'Evaluate conversion rates across pistol, eco, force-buy, half-buy, and full-buy rounds on both CT and T sides.',
    bentoSide1MetaA: 'MR12 + OT',
    bentoSide1MetaB: 'Eco / Force / Full-Buy',
    bentoSide2Title: 'Clutches, Trades & Multi-Kills',
    bentoSide2Desc:
      'Measure 1vX clutch success, opening deaths, untraded duels, multi-kills (2K–5K), utility damage, and weapon headshot rate.',
    bentoSide2MetaA: '1vX & Untraded',
    bentoSide2MetaB: 'ADR / KAST / HS%',

    radarEyebrow: '2D RADAR & HEATMAP',
    radarH2: 'Pinpoint High-Value Positions and Costly Errors.',
    radarBody:
      'Review every kill, death, bomb plant, and utility event across 9 competitive maps on an interactive 2D radar. Toggle between Upper and Lower decks on Nuke, Train, and Vertigo, and select any callout for targeted tactical analysis.',
    radarBullet1: 'Kill, death, bomb plant & utility heatmap layers',
    radarBullet2: 'Upper / Lower deck switching on Nuke, Train & Vertigo',
    radarBullet3: 'Direct callout review with context-aware coaching',
    radarCta: 'Explore 2D Radar & Heatmaps →',
    radarImgAlt:
      'Interactive CS2 2D radar displaying kill, death, and bomb plant heatmaps across 9 maps',

    benchEyebrow: 'RANK BENCHMARKS & COACHING',
    benchH2: 'Performance Standards Calibrated to Your Rank and Role.',
    benchBody:
      'Configure your Premier rating or FACEIT Level (1–10) and primary role — Entry, AWPer, Support, Lurker, IGL, or Flex. Benchmark 9 core metrics against your true competitive bracket, obtain data-backed map veto guidance, and track one priority objective each match.',
    benchBullet1: '7 Premier & FACEIT tiers across 9 core metrics',
    benchBullet2: 'Role-calibrated targets for Entry, AWPer, Support & more',
    benchBullet3: 'Data-driven map pick/ban guidance & Next-Match Goal',
    benchCta: 'View Rank Benchmarks →',
    benchImgAlt:
      'CS2 Premier and FACEIT role-adjusted benchmark comparison cards',

    showcaseEyebrow: '5V5 LEAGUE',
    showcaseH2: 'Field-Tested in a Structured 5v5 League.',
    showcaseBody:
      'MatchMind CS2 was originally built to power a weekly competitive 5v5 league. Browse the read-only archive to inspect BO3/BO5 map vetos, team balancing, match histories, and awards. Personal player data remains strictly isolated.',
    showcaseCta: 'View 5v5 League',
    showcaseImgAlt:
      'Read-only 5v5 CS2 league showcase displaying BO3/BO5 map vetos and team standings',

    privacyEyebrow: 'SECURITY & QUOTA',
    privacyH2: 'Complete Ownership of Your Replays and API Keys.',
    privacyCard1Title: 'Private Google Drive',
    privacyCard1Desc:
      'Requests only the per-file drive.file scope strictly for your "CS2 Data" folder. Unrelated Drive files stay inaccessible, and OAuth tokens remain solely in browser memory.',
    privacyCard2Title: 'Daily Free Quota',
    privacyCard2Desc:
      'Each account includes 25 coaching chats, 6 deep analyses, and 4 server demo parses per day (UTC). Radar views and match reports are always unlimited.',
    privacyCard3Title: 'Optional BYOK Key',
    privacyCard3Desc:
      'Connect your own Gemini API key to bypass daily AI caps. Keys are encrypted with AES-256-GCM, displayed masked in the interface, and removable in one click.',

    faqEyebrow: 'FAQ',
    faqH2: 'Frequently Asked Questions',

    finalCtaH2: 'Elevate Your Next Match with Verified Data.',
    finalCtaSub: 'Sign in with Google, upload your latest .dem replay, and review the decisive rounds.',
    finalCtaPrimary: 'Sign in with Google',

    footerTagline: 'Professional CS2 demo analysis, 2D radar heatmaps, and role-calibrated coaching on your Google Drive.',
    footerColProduct: 'Platform',
    footerDemoAnalyzer: 'Demo Analyzer',
    footerRadar: '2D Radar & Heatmap',
    footerBench: 'Rank Benchmarks',
    footerColCommunity: 'Resources',
    footerShowcase: '5v5 League',
    footerAbout: 'About',
    footerPrivacy: 'Privacy Policy',
    footerColAccount: 'Account',
    footerSignIn: 'Sign in',
    footerUpload: 'Upload Demo',
    footerAdmin: 'Admin',
    footerBottomNote: 'Private Google Drive storage · Built for Premier & FACEIT',
  },
  fa: {
    locale: 'fa',
    dir: 'rtl',
    homeHref: '/fa',
    demoAnalyzerHref: '/fa/cs2-demo-analyzer',
    radarHref: '/fa/cs2-radar-heatmap',
    benchHref: '/fa/cs2-rank-benchmarks',
    fontsHtml:
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Vazirmatn:wght@400;500;600;700;800&display=swap">',
    skipLink: 'رفتن به محتوای اصلی',
    navAria: 'منوی اصلی',
    langSwitchAria: 'تغییر زبان',
    drawerAria: 'منوی موبایل',
    navFeatures: 'امکانات',
    navPrivacy: 'حریم خصوصی و BYOK',
    navShowcase: 'لیگ ۵v۵',
    navSignIn: 'ورود',
    menuOpen: 'باز کردن منو',
    menuClose: 'بستن منو',
    heroEyebrow: 'پلتفرم آنالیز حرفه‌ای CS2 · Premier و FACEIT',
    heroH1: 'آنالیز دقیق دمو CS2؛ بر پایه داده واقعی هر راند.',
    heroLead:
      'فایل‌های .dem و .dem.bz2 را با استاندارد آنالیز رقابتی بررسی کنید: هیت‌مپ و رادار ۲بعدی، تفکیک ساید CT و T، نرخ برد راندهای Eco و Force-Buy، ارزیابی بر اساس سطح Premier و FACEIT و راهکارهای اصلاحی برای مسابقه بعدی — با آرشیو کاملاً خصوصی در Google Drive شخصی شما.',
    heroCtaPrimary: 'ورود با گوگل',
    heroTrustLine: 'سهمیه رایگان روزانه · ذخیره‌سازی خصوصی در Google Drive · پشتیبانی از کلید شخصی Gemini (BYOK)',
    heroImgAlt: 'نمای داشبورد تاکتیکی MatchMind CS2 شامل رادار ۲بعدی، هیت‌مپ و مقایسه با رنک Premier و FACEIT',
    trustAria: 'مشخصات پلتفرم و مالکیت داده‌ها',
    strip1Title: '۹ مپ رقابتی',
    strip1Sub: '۱۱۱ Callout استاندارد روی رادار ۲بعدی',
    strip2Title: 'موتور MR12 و Overtime',
    strip2Sub: 'تفکیک Pistol، Eco و Force-Buy',
    strip3Title: 'ذخیره‌سازی در Drive شخصی',
    strip3Sub: 'محدود به اسکوپ drive.file',
    strip4Title: 'سهمیه رایگان + BYOK',
    strip4Sub: 'پشتیبانی از کلید شخصی Gemini',

    bentoEyebrow: 'استخراج داده دمو',
    bentoH2: 'داده‌های دقیق مسابقه؛ بدون حدس و تفسیر سلیقه‌ای.',
    bentoLinkText: 'مشاهده آنالیز دمو ←',
    bentoMainTitle: 'پردازش خودکار و شناسایی دقیق بازیکن',
    bentoMainDesc:
      'دموی مسابقات Premier، FACEIT یا Competitive (.dem یا .dem.bz2) را بارگذاری کنید. شناسه SteamID64 به‌صورت خودکار شناسایی می‌شود، راندهای Warmup و Knife حذف می‌گردند و تمام شاخص‌های کلیدی در یک گزارش تاکتیکی ساختارمند ارائه می‌شوند.',
    bentoImgAlt: 'نمای پردازش دمو CS2 شامل آمار اکونومی راندها و تفکیک ساید CT و T',
    bentoSide1Title: 'تفکیک CT/T و اکونومی راندها',
    bentoSide1Desc:
      'ارزیابی نرخ تبدیل راندهای Pistol، Eco، Force-Buy، Half-Buy و Full-Buy در هر دو ساید CT و T.',
    bentoSide1MetaA: 'MR12 + OT',
    bentoSide1MetaB: 'Eco / Force / Full-Buy',
    bentoSide2Title: 'کلاچ، Trade و مولتی‌کیل',
    bentoSide2Desc:
      'سنجش نرخ برد کلاچ ۱vX، مرگ‌های ابتدای راند، دوئل‌های بدون Trade، مولتی‌کیل (2K–5K)، دمیج Utility و دقت هدشات اسلحه‌ها.',
    bentoSide2MetaA: 'کلاچ و Trade',
    bentoSide2MetaB: 'ADR / KAST / HS%',

    radarEyebrow: 'رادار ۲بعدی و هیت‌مپ',
    radarH2: 'موقعیت‌های مؤثر و خطاهای پرهزینه را دقیق شناسایی کنید.',
    radarBody:
      'تمامی کیل‌ها، مرگ‌ها، پلنت‌های بمب و یوتیلیتی‌ها را روی رادار ۲بعدی و هیت‌مپ ۹ مپ رقابتی بررسی نمایید. در مپ‌های Nuke، Train و Vertigo بین طبقات بالا و پایین جابه‌جا شوید و با انتخاب هر Callout، تحلیل تاکتیکی همان منطقه را دریافت کنید.',
    radarBullet1: 'لایه‌های کیل، مرگ، پلنت بمب و Utility روی هیت‌مپ',
    radarBullet2: 'تفکیک طبقات بالا و پایین در Nuke، Train و Vertigo',
    radarBullet3: 'بررسی مستقیم هر Callout با کوچ مبتنی بر داده',
    radarCta: 'مشاهده رادار و هیت‌مپ ←',
    radarImgAlt: 'رادار ۲بعدی تعاملی CS2 با نمایش هیت‌مپ کیل، مرگ و پلنت بمب در ۹ مپ',

    benchEyebrow: 'ارزیابی رنک و مربی هوشمند',
    benchH2: 'معیارهای عملکرد متناسب با رنک و نقش تخصصی شما.',
    benchBody:
      'امتیاز Premier یا لول FACEIT (۱ تا ۱۰) و نقش اصلی خود — Entry، AWPer، Support، Lurker، IGL یا Flex — را ثبت کنید تا ۹ شاخص کلیدی با سطح واقعی‌تان مقایسه شوند. بر اساس سوابق مسابقات نیز پیشنهاد پیک و بن مپ و یک هدف تمرینی مشخص برای مچ بعدی دریافت می‌کنید.',
    benchBullet1: '۷ سطح رقابتی Premier و FACEIT در ۹ شاخص کلیدی',
    benchBullet2: 'تنظیم استانداردها بر اساس نقش (Entry، AWPer، Support و...)',
    benchBullet3: 'پیشنهاد پیک و بن مپ مبتنی بر داده و هدف بازی بعدی',
    benchCta: 'مشاهده مقایسه رنک‌ها ←',
    benchImgAlt: 'کارت‌های ارزیابی عملکرد بازیکن نسبت به استاندارد رنک Premier و FACEIT',

    showcaseEyebrow: 'لیگ ۵v۵',
    showcaseH2: 'آزموده‌شده در یک لیگ واقعی ۵v۵.',
    showcaseBody:
      'MatchMind CS2 در ابتدا برای مدیریت و تحلیل یک لیگ هفتگی ۵v۵ طراحی شد. در بخش لیگ (فقط‌خواندنی) می‌توانید روند وتوی مپ‌های BO3/BO5، توازن تیم‌ها، تاریخچه مسابقات و مدال‌ها را بررسی کنید. دموها و اطلاعات شخصی شما کاملاً مستقل و محرمانه می‌مانند.',
    showcaseCta: 'مشاهده لیگ ۵v۵',
    showcaseImgAlt: 'بخش لیگ ۵v۵ با نمایش درفت مپ BO3/BO5 و جدول نتایج',

    privacyEyebrow: 'امنیت و سهمیه',
    privacyH2: 'مالکیت کامل آرشیو دموها و کلیدهای اختصاصی.',
    privacyCard1Title: 'Google Drive خصوصی',
    privacyCard1Desc:
      'برنامه تنها از اسکوپ محدود drive.file برای پوشه «CS2 Data» استفاده می‌کند. سایر فایل‌های درایو شما غیرقابل دسترسی هستند و توکن اتصال صرفاً در حافظه مرورگر باقی می‌ماند.',
    privacyCard2Title: 'سهمیه رایگان روزانه',
    privacyCard2Desc:
      'هر حساب کاربری روزانه ۲۵ پیام مربی، ۶ تحلیل عمیق و ۴ پردازش دمو رایگان دارد (بر مبنای UTC). استفاده از رادار و گزارش مسابقات همواره نامحدود است.',
    privacyCard3Title: 'کلید شخصی Gemini (BYOK)',
    privacyCard3Desc:
      'با ثبت کلید شخصی Gemini، محدودیت روزانه هوش مصنوعی حذف می‌شود. کلید با رمزنگاری AES-256-GCM ذخیره می‌گردد، به‌صورت پوشیده نمایش داده می‌شود و با یک کلیک قابل حذف است.',

    faqEyebrow: 'پرسش‌های متداول',
    faqH2: 'پاسخ به سوالات رایج',

    finalCtaH2: 'مسابقه بعدی را با شناخت دقیق از بازی خود آغاز کنید.',
    finalCtaSub: 'با گوگل وارد شوید، آخرین فایل .dem خود را بارگذاری کنید و راندهای سرنوشت‌ساز را با دقت بررسی نمایید.',
    finalCtaPrimary: 'ورود با گوگل',

    footerTagline: 'پلتفرم حرفه‌ای آنالیز دمو CS2، رادار ۲بعدی، هیت‌مپ و مربی‌گری مبتنی بر داده در Google Drive شخصی شما.',
    footerColProduct: 'پلتفرم',
    footerDemoAnalyzer: 'آنالیز دمو',
    footerRadar: 'رادار و هیت‌مپ',
    footerBench: 'مقایسه رنک‌ها',
    footerColCommunity: 'منابع',
    footerShowcase: 'لیگ ۵v۵',
    footerAbout: 'درباره',
    footerPrivacy: 'حریم خصوصی',
    footerColAccount: 'حساب کاربری',
    footerSignIn: 'ورود',
    footerUpload: 'آپلود دمو',
    footerAdmin: 'پنل مدیریت',
    footerBottomNote: 'ذخیره‌سازی خصوصی در Google Drive · ویژه Premier و FACEIT',
  },
};

function renderFaqItemsHtml(locale) {
  const items = LANDING_FAQ_ITEMS[locale] || LANDING_FAQ_ITEMS.en;
  return items
    .map(
      (item, idx) => `<details class="faq-item"${idx === 0 ? ' open' : ''}>
            <summary class="faq-q">
              <span>${escapeHtmlAttr(item.q)}</span>
              <svg class="faq-q__icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
            </summary>
            <div class="faq-a">${escapeHtmlAttr(item.a)}</div>
          </details>`
    )
    .join('\n          ');
}

export function buildLandingSlots(locale = 'en') {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const c = LANDING_LOCALE_COPY[loc];
  const isEn = loc === 'en';
  const isFa = loc === 'fa';

  return {
    '{{LOCALE}}': c.locale,
    '{{DIR}}': c.dir,
    '{{SSR_FONTS}}': c.fontsHtml,
    '{{SKIP_LINK}}': c.skipLink,
    '{{HOME_HREF}}': c.homeHref,
    '{{DEMO_ANALYZER_HREF}}': c.demoAnalyzerHref,
    '{{RADAR_HREF}}': c.radarHref,
    '{{BENCH_HREF}}': c.benchHref,
    '{{NAV_ARIA}}': c.navAria,
    '{{LANG_SWITCH_ARIA}}': c.langSwitchAria,
    '{{DRAWER_ARIA}}': c.drawerAria,
    '{{NAV_FEATURES}}': c.navFeatures,
    '{{NAV_PRIVACY}}': c.navPrivacy,
    '{{NAV_SHOWCASE}}': c.navShowcase,
    '{{NAV_SIGN_IN}}': c.navSignIn,
    '{{EN_ACTIVE_CLASS}}': isEn ? ' is-active' : '',
    '{{FA_ACTIVE_CLASS}}': isFa ? ' is-active' : '',
    '{{EN_CURRENT_ATTR}}': isEn ? ' aria-current="true"' : '',
    '{{FA_CURRENT_ATTR}}': isFa ? ' aria-current="true"' : '',
    '{{MENU_OPEN}}': c.menuOpen,
    '{{MENU_CLOSE}}': c.menuClose,
    '{{HERO_EYEBROW}}': c.heroEyebrow,
    '{{HERO_H1}}': c.heroH1,
    '{{HERO_LEAD}}': c.heroLead,
    '{{HERO_CTA_PRIMARY}}': c.heroCtaPrimary,
    '{{HERO_TRUST_LINE}}': c.heroTrustLine,
    '{{HERO_IMG_ALT}}': c.heroImgAlt,
    '{{TRUST_ARIA}}': c.trustAria,
    '{{STRIP_1_TITLE}}': c.strip1Title,
    '{{STRIP_1_SUB}}': c.strip1Sub,
    '{{STRIP_2_TITLE}}': c.strip2Title,
    '{{STRIP_2_SUB}}': c.strip2Sub,
    '{{STRIP_3_TITLE}}': c.strip3Title,
    '{{STRIP_3_SUB}}': c.strip3Sub,
    '{{STRIP_4_TITLE}}': c.strip4Title,
    '{{STRIP_4_SUB}}': c.strip4Sub,
    '{{BENTO_EYEBROW}}': c.bentoEyebrow,
    '{{BENTO_H2}}': c.bentoH2,
    '{{BENTO_LINK_TEXT}}': c.bentoLinkText,
    '{{BENTO_MAIN_TITLE}}': c.bentoMainTitle,
    '{{BENTO_MAIN_DESC}}': c.bentoMainDesc,
    '{{BENTO_IMG_ALT}}': c.bentoImgAlt,
    '{{BENTO_SIDE1_TITLE}}': c.bentoSide1Title,
    '{{BENTO_SIDE1_DESC}}': c.bentoSide1Desc,
    '{{BENTO_SIDE1_META_A}}': c.bentoSide1MetaA,
    '{{BENTO_SIDE1_META_B}}': c.bentoSide1MetaB,
    '{{BENTO_SIDE2_TITLE}}': c.bentoSide2Title,
    '{{BENTO_SIDE2_DESC}}': c.bentoSide2Desc,
    '{{BENTO_SIDE2_META_A}}': c.bentoSide2MetaA,
    '{{BENTO_SIDE2_META_B}}': c.bentoSide2MetaB,
    '{{RADAR_EYEBROW}}': c.radarEyebrow,
    '{{RADAR_H2}}': c.radarH2,
    '{{RADAR_BODY}}': c.radarBody,
    '{{RADAR_BULLET_1}}': c.radarBullet1,
    '{{RADAR_BULLET_2}}': c.radarBullet2,
    '{{RADAR_BULLET_3}}': c.radarBullet3,
    '{{RADAR_CTA}}': c.radarCta,
    '{{RADAR_IMG_ALT}}': c.radarImgAlt,
    '{{BENCH_EYEBROW}}': c.benchEyebrow,
    '{{BENCH_H2}}': c.benchH2,
    '{{BENCH_BODY}}': c.benchBody,
    '{{BENCH_BULLET_1}}': c.benchBullet1,
    '{{BENCH_BULLET_2}}': c.benchBullet2,
    '{{BENCH_BULLET_3}}': c.benchBullet3,
    '{{BENCH_CTA}}': c.benchCta,
    '{{BENCH_IMG_ALT}}': c.benchImgAlt,
    '{{SHOWCASE_EYEBROW}}': c.showcaseEyebrow,
    '{{SHOWCASE_H2}}': c.showcaseH2,
    '{{SHOWCASE_BODY}}': c.showcaseBody,
    '{{SHOWCASE_CTA}}': c.showcaseCta,
    '{{SHOWCASE_IMG_ALT}}': c.showcaseImgAlt,
    '{{PRIVACY_EYEBROW}}': c.privacyEyebrow,
    '{{PRIVACY_H2}}': c.privacyH2,
    '{{PRIVACY_CARD1_TITLE}}': c.privacyCard1Title,
    '{{PRIVACY_CARD1_DESC}}': c.privacyCard1Desc,
    '{{PRIVACY_CARD2_TITLE}}': c.privacyCard2Title,
    '{{PRIVACY_CARD2_DESC}}': c.privacyCard2Desc,
    '{{PRIVACY_CARD3_TITLE}}': c.privacyCard3Title,
    '{{PRIVACY_CARD3_DESC}}': c.privacyCard3Desc,
    '{{FAQ_EYEBROW}}': c.faqEyebrow,
    '{{FAQ_H2}}': c.faqH2,
    '{{FAQ_ITEMS_HTML}}': renderFaqItemsHtml(loc),
    '{{FINAL_CTA_H2}}': c.finalCtaH2,
    '{{FINAL_CTA_SUB}}': c.finalCtaSub,
    '{{FINAL_CTA_PRIMARY}}': c.finalCtaPrimary,
    '{{FOOTER_TAGLINE}}': c.footerTagline,
    '{{FOOTER_COL_PRODUCT}}': c.footerColProduct,
    '{{FOOTER_DEMO_ANALYZER}}': c.footerDemoAnalyzer,
    '{{FOOTER_RADAR}}': c.footerRadar,
    '{{FOOTER_BENCH}}': c.footerBench,
    '{{FOOTER_COL_COMMUNITY}}': c.footerColCommunity,
    '{{FOOTER_SHOWCASE}}': c.footerShowcase,
    '{{FOOTER_ABOUT}}': c.footerAbout,
    '{{FOOTER_PRIVACY}}': c.footerPrivacy,
    '{{FOOTER_COL_ACCOUNT}}': c.footerColAccount,
    '{{FOOTER_SIGN_IN}}': c.footerSignIn,
    '{{FOOTER_UPLOAD}}': c.footerUpload,
    '{{FOOTER_ADMIN}}': c.footerAdmin,
    '{{FOOTER_BOTTOM_NOTE}}': c.footerBottomNote,
  };
}
