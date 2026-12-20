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
    navSample: 'Live Sample',
    navPrivacy: 'Privacy & BYOK',
    navShowcase: '5v5 Showcase',
    navSignIn: 'Sign in',
    menuOpen: 'Open menu',
    menuClose: 'Close menu',
    heroEyebrow: 'CS2 DEMO ANALYTICS · PREMIER & FACEIT',
    heroH1: 'Turn Every CS2 Demo Into Clear Wins.',
    heroLead:
      'Upload any .dem or .dem.bz2 replay for instant 2D radar heatmaps, CT/T side splits, role-adjusted Premier & FACEIT benchmarks, and an AI coach that explains what to fix next match — while your files stay privately in your own Google Drive.',
    heroCtaPrimary: 'Start Free with Google',
    heroCtaSecondary: 'Try Live Sample',
    heroTrustLine: 'No credit card · Zero-wall live sample · Optional personal Gemini key (BYOK)',
    heroImgAlt:
      'MatchMind CS2 tactical analytics interface showing 2D radar heatmap and rank benchmark charts',
    trustAria: 'Core capabilities and data ownership highlights',
    strip1Title: '9 Maps · 111 Callouts',
    strip1Sub: 'Full 2D radar alignment',
    strip2Title: 'CT / T & Economy Engine',
    strip2Sub: 'MR12 + OT accurate splits',
    strip3Title: '100% Drive Ownership',
    strip3Sub: 'Limited drive.file scope',
    strip4Title: 'Daily Free Quota + BYOK',
    strip4Sub: 'Unlimited AI with your key',

    bentoEyebrow: 'DEMO TELEMETRY',
    bentoH2: 'Deterministic Demo Parsing, Zero Guesswork.',
    bentoLinkText: 'Explore Demo Analyzer →',
    bentoMainTitle: 'Auto-Detect Your Player & Parse in Minutes',
    bentoMainDesc:
      'Drop a .dem or .dem.bz2 file from Premier, FACEIT, or Matchmaking. We automatically lock onto your SteamID64, verify real demo headers, and generate a structured tactical report.',
    bentoImgAlt:
      'CS2 .dem and .dem.bz2 replay parsing pipeline showing round economy and CT/T split telemetry',
    bentoSide1Title: 'CT vs T & Economy Rounds',
    bentoSide1Desc:
      'Track pistol, eco, force-buy, half-buy, and full-buy conversions with knife rounds automatically stripped.',
    bentoSide1MetaA: 'MR12 + Overtime',
    bentoSide1MetaB: 'Eco / Force / Buy',
    bentoSide2Title: 'Clutches, 5v4 Impact & Weapons',
    bentoSide2Desc:
      'See 1vX wins, early deaths, untraded fights, multi-kills (2K–5K), utility damage, and weapon headshot efficiency.',
    bentoSide2MetaA: '1vX & Untraded',
    bentoSide2MetaB: 'ADR / KAST / HS%',

    radarEyebrow: '2D RADAR HEATMAPS',
    radarH2: 'See Where You Win Fights — and Where You Die Too Early.',
    radarBody:
      'Explore every kill, death, bomb plant, and utility hotspot on an interactive 2D radar across 9 competitive maps, complete with Upper/Lower floor toggles on Nuke, Train, and Vertigo. Click any hotspot to ask the AI coach how to adjust your positioning.',
    radarBullet1: 'Kill, death, bomb plant & utility layers',
    radarBullet2: 'Upper/Lower deck toggle on Nuke, Train & Vertigo',
    radarBullet3: 'Click any hotspot to ask the AI coach directly',
    radarCta: 'Explore 2D Radar Heatmap →',
    radarImgAlt:
      'Interactive CS2 2D radar heatmap highlighting kill zones, death hotspots, and bomb plants',

    benchEyebrow: 'RANK BENCHMARKS & AI',
    benchH2: 'Calibrated to Your Exact Rank and Role.',
    benchBody:
      'Stop comparing yourself to random global averages. MatchMind CS2 maps your Premier rating or FACEIT Level (1–10) across 7 benchmark tiers, adjusts targets for your role (Entry, AWPer, Support, Lurker, IGL, Flex), builds personal map pick/ban advice, and tracks one clear Next-Match Goal.',
    benchBullet1: '7 Premier & FACEIT tiers across 9 core metrics',
    benchBullet2: 'Role adjustments for Entry, AWPer, Support, Lurker, IGL & Flex',
    benchBullet3: 'Personal map First Pick, Priority Ban & Next-Match Goal',
    benchCta: 'View Rank Benchmarks →',
    benchImgAlt:
      'Role-adjusted CS2 Premier and FACEIT rank benchmark comparison charts and coaching progress',

    showcaseEyebrow: 'LIVE 5V5 SHOWCASE',
    showcaseH2: 'See MatchMind CS2 Powering a Real 5v5 League.',
    showcaseBody:
      'Before launching globally, MatchMind CS2 ran our own weekly 5v5 matches. Browse the read-only showcase to explore BO3/BO5 map drafts, team balancing, match histories, and medals — your personal data stays completely isolated.',
    showcaseCta: 'Browse 5v5 Showcase',
    showcaseImgAlt:
      'MatchMind CS2 5v5 community showcase featuring map veto draft cards and match standings',

    privacyEyebrow: 'PRIVACY & CONTROL',
    privacyH2: 'Your Replays. Your Google Drive. Your Cost Control.',
    privacyCard1Title: 'Private Google Drive (CS2 Data)',
    privacyCard1Desc:
      "Uses Google's narrow drive.file scope strictly for your \"CS2 Data\" folder. We never see your other files, and your token lives only in browser memory.",
    privacyCard2Title: 'Free Daily Quota',
    privacyCard2Desc:
      'Every player gets a clear UTC daily allowance: 25 AI Coach chats, 6 deep AI analyses, and 4 server demo parses — plus unlimited free deterministic reports and radars.',
    privacyCard3Title: 'Optional BYOK Key',
    privacyCard3Desc:
      'Plug in your own free Gemini API key to unlock unlimited AI coaching. Keys are encrypted with AES-256-GCM, masked immediately, and deletable in one click.',

    faqEyebrow: 'QUESTIONS',
    faqH2: 'Frequently Asked Questions',

    finalCtaH2: 'Ready to Fix Your Next Match?',
    finalCtaSub: 'Start with your free daily quota or inspect a real de_mirage replay immediately.',
    finalCtaPrimary: 'Start Free with Google',
    finalCtaSecondary: 'Inspect Live Sample',

    footerTagline: 'Deterministic CS2 demo analytics, 2D radar heatmaps & rank-calibrated AI coaching.',
    footerColProduct: 'Product',
    footerLiveSample: 'Live Sample',
    footerDemoAnalyzer: 'Demo Analyzer',
    footerRadar: '2D Radar Heatmap',
    footerBench: 'Rank Benchmarks',
    footerColCommunity: 'Community & Help',
    footerShowcase: '5v5 Showcase',
    footerAbout: 'About',
    footerPrivacy: 'Privacy Policy',
    footerColAccount: 'Account',
    footerSignIn: 'Sign in with Google',
    footerUpload: 'Upload Demo',
    footerAdmin: 'Admin',
    footerBottomNote: 'User-owned Google Drive storage · Built for Premier & FACEIT',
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
    skipLink: 'پرش به محتوای اصلی',
    navAria: 'ناوبری اصلی',
    langSwitchAria: 'تغییر زبان',
    drawerAria: 'منوی موبایل',
    navFeatures: 'امکانات',
    navSample: 'نمونهٔ زنده',
    navPrivacy: 'حریم خصوصی و BYOK',
    navShowcase: 'ویترین ۵v۵',
    navSignIn: 'ورود',
    menuOpen: 'باز کردن منو',
    menuClose: 'بستن منو',
    heroEyebrow: 'تحلیل تخصصی دمو CS2 · پریمیر و فیس‌ایت',
    heroH1: 'هر دموی CS2 را به نقشهٔ دقیق پیروزی تبدیل کنید.',
    heroLead:
      'فایل .dem یا .dem.bz2 خود را آپلود کنید تا رادار ۲بعدی نقاط داغ، تفکیک CT/T، مقایسه با هم‌رنک‌های Premier و FACEIT و توصیهٔ دقیق مربی هوشمند را ببینید — درحالی‌که آرشیو بازی‌ها ۱۰۰٪ در Google Drive شخصی خودتان می‌ماند.',
    heroCtaPrimary: 'شروع رایگان با گوگل',
    heroCtaSecondary: 'مشاهدهٔ نمونهٔ زنده',
    heroTrustLine: 'بدون نیاز به کارت · نمونهٔ زنده بدون لاگین · پشتیبانی از کلید شخصی Gemini (BYOK)',
    heroImgAlt: 'نمای تاکتیکی MatchMind CS2 شامل رادار ۲بعدی نقاط داغ و نمودارهای مقایسه با رنک',
    trustAria: 'قابلیت‌های اصلی و مالکیت داده',
    strip1Title: '۹ مپ · ۱۱۱ منطقه',
    strip1Sub: 'هم‌ترازی کامل با رادار ۲بعدی',
    strip2Title: 'موتور CT/T و اکونومی',
    strip2Sub: 'تفکیک دقیق MR12 و اضافه‌وقت',
    strip3Title: 'مالکیت ۱۰۰٪ روی Drive',
    strip3Sub: 'دسترسی محدود فایل‌محور',
    strip4Title: 'سهمیهٔ رایگان + BYOK',
    strip4Sub: 'AI نامحدود با کلید شخصی',

    bentoEyebrow: 'تحلیل دقیق دمو',
    bentoH2: 'استخراج دقیق و عددی دمو، بدون حدس و گمان.',
    bentoLinkText: 'بررسی تحلیلگر دمو ←',
    bentoMainTitle: 'شناسایی خودکار شما و تحلیل کامل دمو',
    bentoMainDesc:
      'فایل .dem یا .dem.bz2 از Premier، FACEIT یا Matchmaking را رها کنید. شناسهٔ SteamID64 شما خودکار شناسایی و گزارش تاکتیکی کامل تولید می‌شود.',
    bentoImgAlt: 'فرآیند استخراج فایل دمو CS2 و تبدیل آن به آمار راندها، اکونومی و تفکیک CT/T',
    bentoSide1Title: 'تفکیک CT/T و اکونومی راندها',
    bentoSide1Desc: 'بررسی نرخ برد راندهای پیستول، اکو، فورس و فول‌بای با حذف خودکار راند نایف.',
    bentoSide1MetaA: 'MR12 + اضافه‌وقت',
    bentoSide1MetaB: 'اکو / فورس / فول‌بای',
    bentoSide2Title: 'کلاچ، برتری عددی و اسلحه‌ها',
    bentoSide2Desc:
      'نمایش نرخ برد ۱vX، مرگ‌های زودرس، مرگ بدون ترید، مولتی‌کیل، دمیج یوتیلیتی و دقت سلاح‌ها.',
    bentoSide2MetaA: 'کلاچ ۱vX و ترید',
    bentoSide2MetaB: 'ADR / KAST / دقت سلاح',

    radarEyebrow: 'رادار تاکتیکی ۲بعدی',
    radarH2: 'ببینید کجا می‌برید — و کجا بی‌دلیل کشته می‌شوید.',
    radarBody:
      'تمام کیل‌ها، مرگ‌ها، پلنت‌های بمب و نقاط یوتیلیتی را روی رادار تعاملی ۲بعدی ۹ مپ رقابتی (همراه با فیلتر طبقات بالا/پایین در Nuke، Train و Vertigo) ببینید و با کلیک روی هر نقطه مستقیم از مربی بپرسید.',
    radarBullet1: 'لایه‌های کیل، مرگ، پلنت بمب و یوتیلیتی روی ۹ مپ',
    radarBullet2: 'تفکیک طبقات بالا و پایین در Nuke، Train و Vertigo',
    radarBullet3: 'کلیک روی هر نقطهٔ داغ برای پرسش مستقیم از مربی هوشمند',
    radarCta: 'آشنایی با رادار ۲بعدی ←',
    radarImgAlt: 'رادار ۲بعدی تعاملی CS2 با نمایش نقاط داغ کیل، مرگ و پلنت بمب روی مپ',

    benchEyebrow: 'معیار هم‌رنک و مربی هوشمند',
    benchH2: 'مقایسهٔ واقعی با رنک و نقش خودتان.',
    benchBody:
      'دیگر خودتان را با میانگین‌های عمومی بی‌ربط مقایسه نکنید. MatchMind CS2 آمار شما را با سطح رنک Premier یا FACEIT (۱ تا ۱۰) و نقش اصلی‌تان می‌سنجد، پیشنهاد پیک/بن فردی مپ می‌دهد و «هدف بازی بعدی» را پیگیری می‌کند.',
    benchBullet1: 'مقایسه در ۷ سطح رقابتی Premier و FACEIT در ۹ شاخص کلیدی',
    benchBullet2: 'تنظیم خودکار اهداف بر اساس نقش (Entry، AWPer، Support و...)',
    benchBullet3: 'پیشنهاد شخصی پیک/بن مپ و ردیابی هدف بازی بعدی',
    benchCta: 'مشاهدهٔ معیارهای رنک ←',
    benchImgAlt: 'نمودار مقایسهٔ شاخص‌های بازیکن با معیار هم‌رنک در Premier و FACEIT بر اساس نقش',

    showcaseEyebrow: 'ویترین زندهٔ ۵v۵',
    showcaseH2: 'ببینید MatchMind CS2 یک لیگ واقعی ۵v۵ را چطور مدیریت می‌کند.',
    showcaseBody:
      'پیش از انتشار عمومی، MatchMind CS2 برای مدیریت رقابت‌های واقعی ۵v۵ ما ساخته شد. می‌توانید در حالت فقط‌خواندنی، درفت BO3/BO5، بالانس تیم، تاریخچه و مدال‌ها را ببینید؛ اطلاعات شخصی شما کاملاً جدا و محرمانه می‌ماند.',
    showcaseCta: 'مشاهدهٔ ویترین ۵v۵',
    showcaseImgAlt: 'ویترین رقابت ۵v۵ دوستانه با نمایش کارت‌های درفت مپ و جدول نتایج',

    privacyEyebrow: 'حریم خصوصی و کنترل هزینه',
    privacyH2: 'دموهای شما، درایو شخصی شما، کنترل کامل هزینه.',
    privacyCard1Title: 'Google Drive خصوصی (CS2 Data)',
    privacyCard1Desc:
      'فقط از دسترسی محدود drive.file برای پوشهٔ «CS2 Data» خودتان استفاده می‌شود. هیچ فایل دیگری خوانده نمی‌شود و توکن فقط در حافظهٔ موقت مرورگر می‌ماند.',
    privacyCard2Title: 'سهمیهٔ رایگان روزانه',
    privacyCard2Desc:
      'سهمیهٔ رایگان روزانه برای هر کاربر: ۲۵ پیام چت AI، ۶ تحلیل عمیق و ۴ پارس دمو — به‌همراه گزارش‌ها و رادار ۲بعدی نامحدود بدون مصرف AI.',
    privacyCard3Title: 'کلید شخصی Gemini (BYOK)',
    privacyCard3Desc:
      'با ثبت کلید شخصی Gemini، سقف مصرف AI برداشته می‌شود. کلید با AES-256-GCM رمزنگاری شده، پوشیده نمایش داده می‌شود و با یک کلیک قابل حذف است.',

    faqEyebrow: 'پرسش‌های رایج',
    faqH2: 'سوالات متداول',

    finalCtaH2: 'آمادهٔ ارتقای بازی بعدی هستید؟',
    finalCtaSub: 'با سهمیهٔ رایگان روزانه شروع کنید یا همین الان نمونهٔ زندهٔ de_mirage را ببینید.',
    finalCtaPrimary: 'شروع رایگان با گوگل',
    finalCtaSecondary: 'مشاهدهٔ نمونهٔ زنده',

    footerTagline: 'تحلیل دقیق دموی CS2، رادار ۲بعدی نقاط داغ و مربی هوشمند منطبق بر رنک شما.',
    footerColProduct: 'محصول',
    footerLiveSample: 'نمونهٔ زنده',
    footerDemoAnalyzer: 'تحلیلگر دمو',
    footerRadar: 'رادار ۲بعدی نقاط داغ',
    footerBench: 'معیارهای رنک',
    footerColCommunity: 'جامعه و راهنما',
    footerShowcase: 'ویترین ۵v۵',
    footerAbout: 'دربارهٔ برنامه',
    footerPrivacy: 'حریم خصوصی',
    footerColAccount: 'حساب کاربری',
    footerSignIn: 'ورود با گوگل',
    footerUpload: 'آپلود دمو',
    footerAdmin: 'پنل مدیریت',
    footerBottomNote: 'ذخیره‌سازی خصوصی روی Google Drive · مناسب Premier و FACEIT',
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
    '{{NAV_SAMPLE}}': c.navSample,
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
    '{{HERO_CTA_SECONDARY}}': c.heroCtaSecondary,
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
    '{{FINAL_CTA_SECONDARY}}': c.finalCtaSecondary,
    '{{FOOTER_TAGLINE}}': c.footerTagline,
    '{{FOOTER_COL_PRODUCT}}': c.footerColProduct,
    '{{FOOTER_LIVE_SAMPLE}}': c.footerLiveSample,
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
