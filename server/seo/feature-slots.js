import { escapeHtmlAttr } from './meta.js';
import { CS2_BENCHMARK_TIER_ORDER, CS2_RANK_BENCHMARKS } from '../config/rank-benchmarks.js';

export const FEATURE_PAGE_FAQS = {
  'cs2-demo-analyzer': {
    en: [
      {
        q: 'Which CS2 replay files does the demo parser accept?',
        a: 'Upload uncompressed .dem or compressed .dem.bz2 files from Premier, FACEIT, or Competitive matchmaking. Before processing begins, the server validates genuine Source 2 PBDEMS2 binary headers and enforces strict decompression bomb safety limits.',
      },
      {
        q: 'How does automatic SteamID64 player detection work?',
        a: 'If your SteamID64 is saved in settings, the parser locks directly onto your scoreboard and positional events. You can also verify or switch your detected player in one click during upload.',
      },
      {
        q: 'Are knife rounds and overtime excluded properly in CT/T and economy stats?',
        a: 'Yes. Warmup and knife rounds are automatically stripped before calculating CT vs T splits, pistol rounds, eco, force-buy, half-buy, and full-buy win rates across MR12 regulation and overtime rounds.',
      },
      {
        q: 'Do parsed match reports count against AI quota or leave my Google Drive?',
        a: 'Deterministic demo reports, Aim Mechanics, Hitbox maps, Mistake Finder checks, ban lookups, and 2D replays never consume Gemini AI quota. Extracted summaries, personal lineups.json, and strats.json live strictly inside your Google Drive "CS2 Data" folder under the limited drive.file scope.',
      },
    ],
    fa: [
      {
        q: 'تحلیلگر دمو از چه فایل‌ها و مودهایی پشتیبانی می‌کند؟',
        a: 'فایل‌های عادی .dem و فشردهٔ .dem.bz2 از Premier، FACEIT و Competitive پشتیبانی می‌شوند و می‌توانید با Steam Share Code رمزنگاری‌شده یا FACEIT Open API v4 همگام‌سازی خودکار را فعال کنید. پیش از پردازش، هدر واقعی Source 2 (PBDEMS2) و محدودیت ضدبمب .bz2 بررسی می‌گردد.',
      },
      {
        q: 'شناسایی خودکار SteamID64 و مکانیک ایم در فایل دمو چطور کار می‌کند؟',
        a: 'اگر SteamID64 در تنظیمات ذخیره شده باشد، سیستم به‌طور خودکار شما را در جدول مسابقه انتخاب می‌کند و روی تیک‌های بالستیک زنده شاخص‌های Aim Rating، Counter-Strafing %، Time to Damage، Crosshair Placement، کنترل رگبار و Hitbox بدن را محاسبه می‌کند.',
      },
      {
        q: 'آیا راند نایف، اضافه‌وقت و مدت دقیق فلش لحاظ می‌شوند؟',
        a: 'بله. راندهای وارم‌آپ و نایف خودکار حذف می‌شوند تا تفکیک دقیق CT/T، اکونومی MR12 و اضافه‌وقت، مدت فلش دشمن/هم‌تیمی/خود به ثانیه و یابندهٔ ۸دسته اشتباهات راندی به‌دقت محاسبه شوند.',
      },
      {
        q: 'آیا گزارش عددی دمو سهمیهٔ AI مصرف می‌کند و داده‌ها کجا ذخیره می‌شوند؟',
        a: 'تولید گزارش قطعی، مکانیک ایم، Hitbox، یابندهٔ اشتباهات، بررسی بن و ریپلی ۲بعدی هیچ سهمیهٔ هوش مصنوعی مصرف نمی‌کند و فایل‌های خروجی، lineups.json و strats.json شخصی صرفاً در پوشهٔ «CS2 Data» داخل Google Drive خود شما ذخیره می‌شوند.',
      },
    ],
  },
  'cs2-radar-heatmap': {
    en: [
      {
        q: 'Which competitive CS2 maps are supported by the 2D radar and replay?',
        a: 'All 9 competitive Active Duty maps (Mirage, Inferno, Dust2, Nuke, Ancient, Anubis, Overpass, Train, and Vertigo) are mapped across 111 named tactical callout zones on a normalized 1024×1024 radar grid with animated 60fps 2D round replay.',
      },
      {
        q: 'How do multi-deck maps like Nuke, Train, and Vertigo stay legible?',
        a: 'Vertical maps feature dedicated Upper and Lower floor z-threshold separation (-495 on Nuke, -50 on Train, and 11700 on Vertigo) so stacked bombsites, player cones, and utility arcs never overlap on the 2D canvas.',
      },
      {
        q: 'Does the radar include grenade lineups and a tactical Strat Board?',
        a: 'Yes. Browse bilingual reference lineups across 9 maps with setpos/setang console commands, save successful throws from your demos into CS2 Data/lineups.json, and sketch routes or utilities on a touch-ready Strat Board exported as PNG or JSON.',
      },
      {
        q: 'How does Ask Coach About Zone and Turning Point replay work?',
        a: 'Clicking any hotspot passes its exact kill/death count and deck context into the AI Coach chat, while replay Turning Points jump straight to the matching round timestamp with FOV cones, active smokes/molotovs, killfeed, and 40s bomb timer.',
      },
    ],
    fa: [
      {
        q: 'رادار ۲بعدی و پخش متحرک راند از کدام مپ‌های رقابتی CS2 پشتیبانی می‌کنند؟',
        a: 'هر ۹ مپ رقابتی Active Duty (Mirage، Inferno، Dust2، Nuke، Ancient، Anubis، Overpass، Train و Vertigo) با پوشش دقیق ۱۱۱ منطقهٔ تاکتیکی روی بوم استاندارد ۱۰۲۴×۱۰۲۴ همراه ریپلی متحرک ۶۰fps پشتیبانی می‌شوند.',
      },
      {
        q: 'تفکیک طبقات در مپ‌های چندطبقه مثل Nuke، Train و Vertigo چطور انجام می‌شود؟',
        a: 'در این ۳ مپ آستانهٔ ارتفاعی (z-threshold) برای جداسازی دقیق طبقهٔ بالا و پایین اعمال می‌شود تا سایت‌های A و B، مخروط دید بازیکنان و مسیر نارنجک‌ها هرگز روی هم تداخل پیدا نکنند.',
      },
      {
        q: 'آیا بانک لاین‌آپ نارنجک و تختهٔ تاکتیک هم روی رادار موجود است؟',
        a: 'بله. می‌توانید لاین‌آپ‌های مرجع دوزبانهٔ ۹ مپ را همراه دستور تمرینی setpos/setang ببینید، پرتاب‌های موفق دمو را در CS2 Data/lineups.json ذخیره کنید و روی تختهٔ تاکتیک لمسی با خروجی PNG یا JSON برنامهٔ راند طراحی نمایید.',
      },
      {
        q: 'پرسش مستقیم از مربی روی منطقه و پرش به نقاط عطف ریپلی چطور کار می‌کند؟',
        a: 'با کلیک روی هر نقطهٔ داغ، آمار دقیق کیل/مرگ و طبقه به چت مربی ارسال می‌شود و با کلیک روی نقاط عطف (Turning Points)، ریپلی مستقیم روی همان لحظه همراه مخروط دید، دود/مولوتف فعال، کیل‌فید و تایمر ۴۰ ثانیه‌ای بمب می‌پرد.',
      },
    ],
  },
  'cs2-rank-benchmarks': {
    en: [
      {
        q: 'How are Premier ratings and FACEIT Levels aligned across the 7 tiers?',
        a: 'MatchMind CS2 maps Premier ratings (<5k to 30k+) and FACEIT Levels (1 to 10 / 2500+ ELO) onto 7 shared competitive benchmark tiers so solo players in either queue get consistent progression targets.',
      },
      {
        q: 'Which core metrics and Aim Mechanics are measured in the Rank Benchmark engine?',
        a: 'It tracks 9 core metrics (ADR, K/D, HS%, Utility DMG, KAST%, Opening Duel Win%, Early Death%, Untraded Death%, and Clutch Win%) plus 4 demo-derived Aim Mechanics (Aim Rating, Time to Damage, Counter-Strafing%, and Crosshair Placement°) with lower-is-better polarity.',
      },
      {
        q: 'Why do benchmarks change based on my primary role and show trend charts?',
        a: 'Role modifiers adjust targets across Entry, AWPer, Support, Lurker, IGL, and Flex. Interactive 5/10/20-match trend charts and a personal Frequent Teammates matrix show real progress over time without mixing in 5v5 showcase data.',
      },
      {
        q: 'How does Zero-Hallucination sampling protect early accounts and legacy demos?',
        a: 'Accounts with zero matches receive no fabricated rank gaps, 1–2 scoreboard matches are flagged as preliminary, and legacy demos lacking v4.0 tick columns display honest null states instead of zeros.',
      },
    ],
    fa: [
      {
        q: 'رنک Premier و سطح FACEIT چطور در ۷ سطح معیار هم‌تراز می‌شوند؟',
        a: 'امتیاز Premier (از زیر ۵k تا ۳۰k+) و سطح FACEIT (۱ تا ۱۰ و بالای ۲۵۰۰ ELO) روی ۷ سطح رقابتی مشترک نگاشت می‌شوند تا در هر دو سیستم اهداف دقیق داشته باشید.',
      },
      {
        q: 'کدام ۹ شاخص اصلی و مکانیک‌های ایم در موتور معیار هم‌رنک بررسی می‌شوند؟',
        a: '۹ شاخص اصلی (ADR، K/D، درصد هدشات، دمیج یوتیلیتی، KAST، دوئل ابتدایی، مرگ زودرس، مرگ بدون ترید و برد کلاچ) به‌همراه ۴ متریک ایم دمو (Aim Rating، Time to Damage، Counter-Strafing% و Crosshair Placement°) با رعایت قطبیت کاهشی سنجیده می‌شوند.',
      },
      {
        q: 'چرا اعداد هدف بر اساس نقش تعدیل می‌شوند و روند تاریخی چطور نمایش داده می‌شود؟',
        a: 'ضرایب تعدیل نقش برای Entry، AWPer، Support، Lurker، IGL و Flex اهداف را متعادل می‌کنند و نمودار روند ۵/۱۰/۲۰ بازی همراه ماتریس هم‌تیمی‌های مکرر پیشرفت واقعی شما را بدون تداخل با داده‌های کلاب ۵v۵ نشان می‌دهد.',
      },
      {
        q: 'سیاست Zero-Hallucination در بازی‌های کم و دموهای قدیمی چه حفاظتی ایجاد می‌کند؟',
        a: 'با صفر بازی هیچ تحلیل ساختگی تولید نمی‌شود، ۱ تا ۲ بازی برچسب مقدماتی می‌گیرند و دموهای قدیمی فاقد ستون‌های تیک v4.0 به‌جای عدد صفر، حالت صادقانهٔ «دادهٔ کافی ثبت نشده» را نمایش می‌دهند.',
      },
    ],
  },
};

const SHARED_SHELL_COPY = {
  en: {
    locale: 'en',
    dir: 'ltr',
    homeHref: '/',
    featuresHref: '/#features',
    privacyAnchorHref: '/#data-privacy',
    demoAnalyzerHref: '/cs2-demo-analyzer',
    radarHref: '/cs2-radar-heatmap',
    benchHref: '/cs2-rank-benchmarks',
    fontsHtml:
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500;600;700&family=Space+Grotesk:wght@600;700&display=swap">',
    skipLink: 'Skip to main content',
    navAria: 'Primary navigation',
    langSwitchAria: 'Language switcher',
    drawerAria: 'Mobile navigation',
    breadcrumbAria: 'Breadcrumb',
    homeLabel: 'Home',
    navFeatures: 'Features',
    navSample: 'Live Sample',
    navPrivacy: 'Privacy & BYOK',
    navShowcase: '5v5 Showcase',
    navSignIn: 'Sign in',
    menuOpen: 'Open menu',
    menuClose: 'Close menu',
    ctaPrimary: 'Start Free with Google',
    ctaSecondary: 'Try Live Sample',
    trustLine: 'Free daily quota · Private Google Drive storage · Optional BYOK',
    faqEyebrow: 'QUESTIONS',
    faqH2: 'Frequently Asked Questions',
    finalCtaH2: 'Analyze Your Own CS2 Match Today.',
    finalCtaSub: 'Start with a live de_mirage replay or connect Google Drive to parse your .dem files.',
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
    featuresHref: '/fa#features',
    privacyAnchorHref: '/fa#data-privacy',
    demoAnalyzerHref: '/fa/cs2-demo-analyzer',
    radarHref: '/fa/cs2-radar-heatmap',
    benchHref: '/fa/cs2-rank-benchmarks',
    fontsHtml:
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Vazirmatn:wght@400;500;600;700;800&display=swap">',
    skipLink: 'پرش به محتوای اصلی',
    navAria: 'ناوبری اصلی',
    langSwitchAria: 'تغییر زبان',
    drawerAria: 'منوی موبایل',
    breadcrumbAria: 'مسیر صفحه',
    homeLabel: 'خانه',
    navFeatures: 'امکانات',
    navSample: 'نمونهٔ زنده',
    navPrivacy: 'حریم خصوصی و BYOK',
    navShowcase: 'ویترین ۵v۵',
    navSignIn: 'ورود',
    menuOpen: 'باز کردن منو',
    menuClose: 'بستن منو',
    ctaPrimary: 'شروع رایگان با گوگل',
    ctaSecondary: 'مشاهدهٔ نمونهٔ زنده',
    trustLine: 'سهمیهٔ رایگان روزانه · ذخیره در Google Drive شخصی · پشتیبانی BYOK',
    faqEyebrow: 'پرسش‌های رایج',
    faqH2: 'سوالات متداول',
    finalCtaH2: 'دموی بعدی خودتان را همین امروز تحلیل کنید.',
    finalCtaSub: 'ابتدا نمونهٔ زندهٔ de_mirage را بررسی کنید یا برای آپلود دمو با گوگل وارد شوید.',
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

const TIER_EQUIVALENTS = {
  tier_1: { en: 'Tier 1 · Premier <5k / FACEIT 1–2', fa: 'سطح ۱ · Premier زیر ۵k / FACEIT 1–2' },
  tier_2: { en: 'Tier 2 · Premier 5k–10k / FACEIT 3–4', fa: 'سطح ۲ · Premier 5k–10k / FACEIT 3–4' },
  tier_3: { en: 'Tier 3 · Premier 10k–15k / FACEIT 5–6', fa: 'سطح ۳ · Premier 10k–15k / FACEIT 5–6' },
  tier_4: { en: 'Tier 4 · Premier 15k–20k / FACEIT 7–8', fa: 'سطح ۴ · Premier 15k–20k / FACEIT 7–8' },
  tier_5: { en: 'Tier 5 · Premier 20k–25k / FACEIT 9', fa: 'سطح ۵ · Premier 20k–25k / FACEIT 9' },
  tier_6: { en: 'Tier 6 · Premier 25k–30k / FACEIT 10', fa: 'سطح ۶ · Premier 25k–30k / FACEIT 10' },
  tier_7: { en: 'Tier 7 · Premier 30k+ / FACEIT 2500+', fa: 'سطح ۷ · Premier 30k+ / FACEIT 2500+' },
};

const BENCHMARK_TABLE_ROWS_EN = CS2_BENCHMARK_TIER_ORDER.map((tierId) => {
  const b = CS2_RANK_BENCHMARKS[tierId];
  return [
    TIER_EQUIVALENTS[tierId].en,
    String(b.adr),
    b.kd_ratio.toFixed(2),
    `${b.headshot_pct}%`,
    `${b.kast_pct}%`,
    `${b.early_death_pct}%`,
    `${b.clutch_win_pct}%`,
  ];
});

const BENCHMARK_TABLE_ROWS_FA = CS2_BENCHMARK_TIER_ORDER.map((tierId) => {
  const b = CS2_RANK_BENCHMARKS[tierId];
  return [
    TIER_EQUIVALENTS[tierId].fa,
    String(b.adr),
    b.kd_ratio.toFixed(2),
    `${b.headshot_pct}%`,
    `${b.kast_pct}%`,
    `${b.early_death_pct}%`,
    `${b.clutch_win_pct}%`,
  ];
});

const RADAR_MAP_SPECS = [
  {
    mapEn: 'Mirage (de_mirage)',
    mapFa: 'Mirage (de_mirage)',
    zones: '17',
    deckEn: 'Single Deck',
    deckFa: 'تک‌طبقه',
    keyZones: 'Palace, A Ramp, Jungle, Connector, Window, Market, B Apartments',
  },
  {
    mapEn: 'Inferno (de_inferno)',
    mapFa: 'Inferno (de_inferno)',
    zones: '14',
    deckEn: 'Single Deck',
    deckFa: 'تک‌طبقه',
    keyZones: 'Banana, B Site, Coffins, Banana Car, Pit, Apartments, Arch, Library',
  },
  {
    mapEn: 'Dust II (de_dust2)',
    mapFa: 'Dust II (de_dust2)',
    zones: '13',
    deckEn: 'Single Deck',
    deckFa: 'تک‌طبقه',
    keyZones: 'Long A, Short A, Catwalk, Mid Doors, Xbox, B Tunnels, B Site',
  },
  {
    mapEn: 'Nuke (de_nuke)',
    mapFa: 'Nuke (de_nuke)',
    zones: '13',
    deckEn: 'Upper & Lower (z: -495)',
    deckFa: 'دو طبقه (آستانه z: -495)',
    keyZones: 'Heaven, Hut, Squeaky, Outside, Secret, Ramp, Lower B Site',
  },
  {
    mapEn: 'Ancient (de_ancient)',
    mapFa: 'Ancient (de_ancient)',
    zones: '12',
    deckEn: 'Single Deck',
    deckFa: 'تک‌طبقه',
    keyZones: 'A Main, Donut, Temple, Mid, Cave / Jaguar, Lane, B Site',
  },
  {
    mapEn: 'Anubis (de_anubis)',
    mapFa: 'Anubis (de_anubis)',
    zones: '12',
    deckEn: 'Single Deck',
    deckFa: 'تک‌طبقه',
    keyZones: 'A Main, Heaven, Mid Bridge, Canal / Water, Connector, Palace, B Site',
  },
  {
    mapEn: 'Overpass (de_overpass)',
    mapFa: 'Overpass (de_overpass)',
    zones: '12',
    deckEn: 'Single Deck',
    deckFa: 'تک‌طبقه',
    keyZones: 'Bathrooms, Long A, Bank, Connector, Fountain, Monster, Water / Short',
  },
  {
    mapEn: 'Train (de_train)',
    mapFa: 'Train (de_train)',
    zones: '10',
    deckEn: 'Upper & Lower (z: -50)',
    deckFa: 'دو طبقه (آستانه z: -50)',
    keyZones: 'Ivy, A Main, Popdog, Z Connector, B Upper, B Lower, B Ramp',
  },
  {
    mapEn: 'Vertigo (de_vertigo)',
    mapFa: 'Vertigo (de_vertigo)',
    zones: '8',
    deckEn: 'Upper & Lower (z: 11700)',
    deckFa: 'دو طبقه (آستانه z: 11700)',
    keyZones: 'A Ramp, A Site, Sandbags, Mid, Elevator, B Stairs, B Site',
  },
];

const FEATURE_PAGE_CONTENT = {
  'cs2-demo-analyzer': {
    paths: { en: '/cs2-demo-analyzer', fa: '/fa/cs2-demo-analyzer' },
    heroImage: {
      src: '/assets/seo/feature-demo-bento.webp',
      w: 1200,
      h: 675,
      frameClass: 'hero-frame--16x9',
    },
    en: {
      crumb: 'CS2 Demo Analyzer',
      heroEyebrow: 'FREE CS2 DEMO PARSER · .DEM & .DEM.BZ2',
      heroH1: 'Parse CS2 .dem Replays With Zero Guesswork.',
      heroLead:
        'Upload .dem or compressed .dem.bz2 files from Premier, FACEIT, or Matchmaking. Automatically lock onto your SteamID64, verify real Source 2 headers, inspect CT/T and economy splits, and store everything privately in your Google Drive.',
      heroImgAlt:
        'CS2 .dem and .dem.bz2 replay parsing pipeline showing round economy and CT/T split telemetry',
      techEyebrow: 'DETERMINISTIC PIPELINE',
      techH2: 'What Every Parsed Match Extracts Automatically',
      cards: [
        {
          num: '01',
          title: 'Validated .dem, .bz2 & Auto-Sync',
          desc: 'Checks authentic Source 2 PBDEMS2 headers and BZ2 bomb guards, auto-matches your SteamID64, and supports encrypted Steam & FACEIT Auto-Sync.',
          meta: 'Premier · FACEIT · Competitive',
        },
        {
          num: '02',
          title: 'Aim Mechanics & Hitbox SVG',
          desc: 'Extracts Aim Rating (0–100), Counter-Strafing %, Time to Damage, Crosshair Placement°, Spray Control, and an interactive body Hitbox breakdown.',
          meta: 'Live Ballistic Ticks · null-Safe',
        },
        {
          num: '03',
          title: 'Mistake Finder, Flash & Ban Health',
          desc: 'Detects 8 round mistake categories, exact enemy/team/self flash durations, CT/T & economy splits, plus cached VAC/Game Ban scoreboard checks.',
          meta: 'To-Do Sync · 0 AI Quota',
        },
      ],
      specEyebrow: 'PARSER TELEMETRY SPEC',
      specH2: 'Supported Formats, v4.0 Metrics & Storage Guarantee',
      specHeaders: ['Capability', 'Technical Detail', 'Access & Quota'],
      specRows: [
        ['Replay & Auto-Sync', '.dem / .dem.bz2 (PBDEMS2) + encrypted Steam & FACEIT Auto-Sync', '4 server parses / UTC day'],
        ['Aim & Hitbox Engine', 'Aim Rating, Counter-Strafe %, TTD (ms), Crosshair°, Spray & 7-zone Hitbox', 'Unlimited · 0 AI calls'],
        ['Mistake Finder & Flash', '8 mistake categories (send to To-Do) + enemy/team/self flash seconds', 'Unlimited · 0 AI calls'],
        ['Side, Economy & Clutch', 'Knife rounds stripped · CT/T, Eco/Force/Full Buy, 1vX & 5v4 impact', 'Unlimited · 0 AI calls'],
        ['Match Health & Mates', 'Cached VAC / Game Ban tracker (12h) & Frequent Teammates matrix', 'Personal workspace isolated'],
        ['Private Data Ownership', 'Saved strictly in Google Drive "CS2 Data" (matches, lineups, strats)', 'drive.file scope only'],
      ],
      related: [
        {
          href: '/',
          title: '← Back to MatchMind CS2 Overview',
          desc: 'See the full telemetry workflow, free quota breakdown, and BYOK security.',
        },
        {
          href: '/sample',
          title: 'Inspect Live Sample Match →',
          desc: 'Explore a complete de_mirage overtime replay breakdown with zero sign-in.',
        },
        {
          href: '/cs2-radar-heatmap',
          title: 'Explore 2D Radar Heatmaps →',
          desc: 'See how parsed coordinates render across 9 maps, 111 callouts, and Upper/Lower decks.',
        },
        {
          href: '/cs2-rank-benchmarks',
          title: 'View Rank Benchmarks →',
          desc: 'Compare your ADR, K/D, and KAST against 7 Premier & FACEIT tiers.',
        },
      ],
    },
    fa: {
      crumb: 'تحلیلگر دمو CS2',
      heroEyebrow: 'تحلیلگر رایگان دمو CS2 · فرمت .DEM و .DEM.BZ2',
      heroH1: 'فایل .dem کانتر ۲ را با دقت عددی پارس و تحلیل کنید.',
      heroLead:
        'فایل .dem یا .dem.bz2 از Premier، FACEIT یا Matchmaking را آپلود کنید تا شناسهٔ SteamID64 شما خودکار شناسایی شود، تفکیک CT/T و اکونومی راندها محاسبه گردد و گزارش کامل فقط در Google Drive شخصی شما بماند.',
      heroImgAlt: 'فرآیند استخراج فایل دمو CS2 و تبدیل آن به آمار راندها، اکونومی و تفکیک CT/T',
      techEyebrow: 'موتور استخراج عددی',
      techH2: 'خروجی‌های خودکار از هر فایل دمو',
      cards: [
        {
          num: '۰۱',
          title: 'پارس امن .dem/.bz2 و Auto-Sync',
          desc: 'بررسی هدر واقعی Source 2 (PBDEMS2)، ضدبمب .bz2، تشخیص خودکار SteamID64 و همگام‌سازی خودکار با Steam Share Code رمزنگاری‌شده و FACEIT.',
          meta: 'Premier · FACEIT · Competitive',
        },
        {
          num: '۰۲',
          title: 'مکانیک ایم و Hitbox بدن',
          desc: 'محاسبهٔ Aim Rating (۰ تا ۱۰۰)، Counter-Strafing %، Time to Damage، Crosshair Placement°، کنترل رگبار و نمایش گرافیکی اصابت‌ها روی بدن.',
          meta: 'تیک‌های بالستیک · null-Safe',
        },
        {
          num: '۰۳',
          title: 'یابندهٔ اشتباهات، فلش و ردیاب بن',
          desc: 'تشخیص ۸ دسته اشتباه راندی، مدت دقیق فلش دشمن/هم‌تیمی/خود به ثانیه، اکونومی CT/T و بررسی کش‌شدهٔ بن‌های VAC / Game Ban.',
          meta: 'ارسال به To-Do · ۰ مصرف AI',
        },
      ],
      specEyebrow: 'مشخصات فنی پارس دمو v4.0',
      specH2: 'فرمت‌های پشتیبانی‌شده، شاخص‌های v4.0 و مالکیت داده',
      specHeaders: ['بخش', 'جزئیات فنی استخراج', 'دسترسی و سهمیه'],
      specRows: [
        ['فرمت دمو و Auto-Sync', 'فایل‌های .dem و .dem.bz2 (PBDEMS2) + همگام‌سازی رمزنگاری‌شده Steam و FACEIT', '۴ پارس روزانه (UTC)'],
        ['موتور ایم و Hitbox', 'Aim Rating، Counter-Strafe %، TTD، زاویهٔ نشانگر، رگبار و Hitbox هفت‌ناحیه‌ای', 'نامحدود · ۰ مصرف AI'],
        ['یابندهٔ اشتباهات و فلش', '۸ دسته اشتباه راندی (ارسال به To-Do) + مدت فلش دشمن/هم‌تیمی/خود', 'نامحدود · ۰ مصرف AI'],
        ['تفکیک سمت، اقتصاد و کلاچ', 'حذف نایف · CT/T، اکو/فورس/فول‌بای، کلاچ ۱vX و تبدیل ۵v۴', 'نامحدود · ۰ مصرف AI'],
        ['سلامت مسابقات و هم‌تیمی‌ها', 'ردیاب کش‌شدهٔ VAC / Game Ban (۱۲ ساعته) و ماتریس هم‌تیمی‌های مکرر', 'فضای شخصی کاملاً ایزوله'],
        ['ذخیره‌سازی خصوصی', 'نگهداری انحصاری در پوشهٔ «CS2 Data» (دموها، lineups و strats)', 'اسکوپ محدود drive.file'],
      ],
      related: [
        {
          href: '/fa',
          title: 'بازگشت به صفحهٔ اصلی MatchMind CS2 ←',
          desc: 'مشاهدهٔ کل قابلیت‌ها، جزئیات سهمیهٔ رایگان و امنیت Google Drive.',
        },
        {
          href: '/sample',
          title: 'مشاهدهٔ نمونهٔ زنده ←',
          desc: 'یک بازی واقعی de_mirage را بدون نیاز به ورود بررسی کنید.',
        },
        {
          href: '/fa/cs2-radar-heatmap',
          title: 'رادار ۲بعدی و ۱۱۱ منطقه ←',
          desc: 'فهرست کامل ۹ مپ و تفکیک طبقات بالا و پایین را ببینید.',
        },
        {
          href: '/fa/cs2-rank-benchmarks',
          title: 'جدول ۷ سطحی معیار رنک ←',
          desc: 'مقایسهٔ دقیق شاخص‌ها با Premier و FACEIT سطح ۱ تا ۱۰.',
        },
      ],
    },
  },
  'cs2-radar-heatmap': {
    paths: { en: '/cs2-radar-heatmap', fa: '/fa/cs2-radar-heatmap' },
    heroImage: {
      src: '/assets/seo/feature-radar-preview.webp',
      w: 1120,
      h: 840,
      frameClass: 'hero-frame--4x3',
    },
    en: {
      crumb: '2D Radar Heatmap',
      heroEyebrow: 'CS2 2D RADAR HEATMAP · 9 MAPS · 111 CALLOUTS',
      heroH1: 'Pinpoint Kills, Deaths & Bomb Plants Across 9 Maps.',
      heroLead:
        'Visualize every kill, death, bomb plant, and utility throw across all 9 competitive Active Duty maps (111 callout zones) on a 1024×1024 tactical radar with Upper/Lower deck toggles and instant AI Coach zone focus.',
      heroImgAlt:
        'Interactive CS2 2D radar heatmap highlighting kill zones, death hotspots, and bomb plants',
      techEyebrow: 'SPATIAL TELEMETRY',
      techH2: 'Exact World-to-Radar Projection Across All 111 Zones',
      cards: [
        {
          num: '01',
          title: 'Animated 2D Round Replay',
          desc: 'Watch all 10 players with FOV cones, HP/bomb state, active smokes/molotovs/flashes, killfeed, 40s bomb timer, and 0.5x–4x scrubber controls.',
          meta: '60fps · Turning Point Jumps',
        },
        {
          num: '02',
          title: 'Upper & Lower Deck Separation',
          desc: 'Vertical bombsite geometry stays completely legible across 9 maps & 111 callouts, including Nuke (-495), Train (-50), and Vertigo (11700).',
          meta: 'Nuke · Train · Vertigo',
        },
        {
          num: '03',
          title: 'Lineup Bank & Isolated Strat Board',
          desc: 'Filter bilingual grenade lineups with setpos/setang commands, save throws from demos to lineups.json, and sketch strats with PNG/JSON export.',
          meta: 'Personal & 5v5 Isolated',
        },
      ],
      specEyebrow: 'MAP & CALLOUT DIRECTORY',
      specH2: 'Complete 9-Map / 111-Callout Coverage Matrix',
      specHeaders: ['Competitive Map', 'Callout Zones', 'Deck Geometry', 'Representative Callouts'],
      specRows: RADAR_MAP_SPECS.map((m) => [m.mapEn, m.zones, m.deckEn, m.keyZones]),
      related: [
        {
          href: '/',
          title: '← Back to MatchMind CS2 Overview',
          desc: 'Return to the main landing page and full feature walkthrough.',
        },
        {
          href: '/sample',
          title: 'Try Interactive Radar in Live Sample →',
          desc: 'Toggle kill, death, and bomb plant filters on a real de_mirage replay.',
        },
        {
          href: '/cs2-demo-analyzer',
          title: 'CS2 Demo Parser (.dem / .bz2) →',
          desc: 'Learn how raw replay ticks become 2D radar and economy telemetry.',
        },
        {
          href: '/cs2-rank-benchmarks',
          title: 'Rank Benchmark Comparison →',
          desc: 'Pair heatmap fixes with 7-tier Premier & FACEIT numeric targets.',
        },
      ],
    },
    fa: {
      crumb: 'رادار ۲بعدی CS2',
      heroEyebrow: 'رادار ۲بعدی و نقشهٔ حرارتی · ۹ مپ · ۱۱۱ منطقه',
      heroH1: 'نقاط داغ کیل، مرگ و پلنت بمب را روی ۹ مپ رقابتی ببینید.',
      heroLead:
        'تمام کیل‌ها، مرگ‌ها، پلنت‌های بمب و یوتیلیتی‌ها را در ۹ مپ رقابتی Active Duty (با پوشش دقیق ۱۱۱ منطقهٔ تاکتیکی Callout) روی رادار ۲بعدی ببینید، طبقات بالا/پایین را تفکیک کنید و مستقیم از مربی بپرسید.',
      heroImgAlt: 'رادار ۲بعدی تعاملی CS2 با نمایش نقاط داغ کیل، مرگ و پلنت بمب روی مپ',
      techEyebrow: 'تحلیل مکانی تاکتیکی',
      techH2: 'نگاشت دقیق مختصات دمو به ۱۱۱ منطقهٔ تاکتیکی',
      cards: [
        {
          num: '۰۱',
          title: 'پخش متحرک ۲بعدی راند (2D Replay)',
          desc: 'نمایش هم‌زمان ۱۰ بازیکن با مخروط دید (FOV)، جان/بمب، اسموک/مولوتف/فلش فعال، کیل‌فید، تایمر ۴۰ ثانیه‌ای بمب و سرعت ۰.۵x تا ۴x.',
          meta: '۶۰fps · پرش به نقاط عطف',
        },
        {
          num: '۰۲',
          title: 'تفکیک طبقات بالا و پایین در ۹ مپ',
          desc: 'پوشش ۱۱۱ منطقهٔ Callout و جداسازی ارتفاعی دقیق در مپ‌های دوطبقه شامل Nuke، Train و Vertigo برای جلوگیری از هم‌افتادگی نقاط.',
          meta: 'Nuke · Train · Vertigo',
        },
        {
          num: '۰۳',
          title: 'بانک لاین‌آپ و تختهٔ تاکتیک ایزوله',
          desc: 'فیلتر لاین‌آپ‌های مرجع با دستور setpos/setang، ذخیرهٔ پرتاب دمو در lineups.json و طراحی تاکتیک با خروجی PNG و JSON.',
          meta: 'جداسازی شخصی و ۵v۵',
        },
      ],
      specEyebrow: 'فهرست کامل مپ‌ها و مناطق',
      specH2: 'پوشش دقیق ۹ مپ رقابتی و ۱۱۱ منطقهٔ Callout',
      specHeaders: ['مپ رقابتی', 'تعداد منطقه', 'ساختار ارتفاعی', 'نمونه مناطق کلیدی'],
      specRows: RADAR_MAP_SPECS.map((m) => [m.mapFa, m.zones, m.deckFa, m.keyZones]),
      related: [
        {
          href: '/fa',
          title: 'بازگشت به صفحهٔ اصلی MatchMind CS2 ←',
          desc: 'مرور امکانات کامل پلتفرم، حریم خصوصی درایو و سهمیهٔ روزانه.',
        },
        {
          href: '/sample',
          title: 'آزمایش رادار روی نمونهٔ زنده ←',
          desc: 'فیلترهای رادار را روی بازی واقعی de_mirage بدون لاگین تست کنید.',
        },
        {
          href: '/fa/cs2-demo-analyzer',
          title: 'تحلیلگر فایل دمو (.dem / .bz2) ←',
          desc: 'آشنایی با فرآیند استخراج مختصات و اکونومی از فایل دمو.',
        },
        {
          href: '/fa/cs2-rank-benchmarks',
          title: 'جدول معیار رنک Premier و FACEIT ←',
          desc: 'مقایسهٔ دقیق شاخص‌های عددی در ۷ سطح رقابتی.',
        },
      ],
    },
  },
  'cs2-rank-benchmarks': {
    paths: { en: '/cs2-rank-benchmarks', fa: '/fa/cs2-rank-benchmarks' },
    heroImage: {
      src: '/assets/seo/feature-benchmark-coach.webp',
      w: 1040,
      h: 780,
      frameClass: 'hero-frame--4x3',
    },
    en: {
      crumb: 'Rank Benchmarks',
      heroEyebrow: 'PREMIER & FACEIT BENCHMARKS · 7 TIERS · 6 ROLES',
      heroH1: 'Compare Stats Against Your Exact Rank & Role.',
      heroLead:
        'Stop measuring your performance against vague global averages. MatchMind CS2 maps Premier ratings (<5k to 30k+) and FACEIT Levels (1–10) across 7 benchmark tiers, calibrates targets for 6 in-game roles, and turns your biggest gap into one measurable Next-Match Goal.',
      heroImgAlt:
        'Role-adjusted CS2 Premier and FACEIT rank benchmark comparison charts and coaching progress',
      techEyebrow: 'CALIBRATED ENGINE',
      techH2: '9 Core Metrics Adjusted for Role, Mode & Sample Depth',
      cards: [
        {
          num: '01',
          title: '7 Unified Tiers & 4 Aim Targets',
          desc: 'Maps Premier (<5k–30k+) and FACEIT (1–10 / 2500+) across 9 core metrics plus Aim Rating, TTD (ms), Counter-Strafe %, and Crosshair Placement°.',
          meta: 'Tier 1 – Tier 7 Reference',
        },
        {
          num: '02',
          title: '6 Role Modifiers & Trend Charts',
          desc: 'Calibrates targets for Entry, AWPer, Support, Lurker, IGL, and Flex while 5/10/20-match trend charts track real progression over time.',
          meta: 'lower_better Aware',
        },
        {
          num: '03',
          title: 'Veto, To-Do Goals & Mates Matrix',
          desc: 'Pairs First Pick/Priority Ban guidance and To-Do actions with a personal Frequent Teammates matrix isolated from the 5v5 showcase.',
          meta: 'Zero-Hallucination Guarded',
        },
      ],
      specEyebrow: '7-TIER REFERENCE MATRIX',
      specH2: 'Baseline Premier & FACEIT Rank Benchmark Targets (Flex)',
      specHeaders: ['Competitive Tier', 'ADR', 'K/D', 'HS%', 'KAST', 'Early Death', 'Clutch Win'],
      specRows: BENCHMARK_TABLE_ROWS_EN,
      related: [
        {
          href: '/',
          title: '← Back to MatchMind CS2 Overview',
          desc: 'Explore the complete platform architecture and free daily quota.',
        },
        {
          href: '/sample',
          title: 'Inspect Sample Coach Analysis →',
          desc: 'See match-level metrics and AI coach takeaways on a live de_mirage demo.',
        },
        {
          href: '/cs2-demo-analyzer',
          title: 'CS2 Demo Parser (.dem / .bz2) →',
          desc: 'Upload your replays to unlock KAST, opening duels, and clutch tracking.',
        },
        {
          href: '/cs2-radar-heatmap',
          title: '2D Radar Heatmap (9 Maps) →',
          desc: 'Visualize positional leaks causing your early or untraded deaths.',
        },
      ],
    },
    fa: {
      crumb: 'معیارهای رنک CS2',
      heroEyebrow: 'معیارهای رنک Premier و FACEIT · ۷ سطح · ۶ نقش',
      heroH1: 'مقایسهٔ واقعی شاخص‌ها با رنک و نقش خودتان.',
      heroLead:
        'به‌جای مقایسه با میانگین‌های گمراه‌کننده، امتیاز Premier (زیر ۵k تا ۳۰k+) یا سطح FACEIT (۱ تا ۱۰) خود را روی ۷ سطح معیار ببینید؛ اهداف ۹ شاخص کلیدی دقیقاً برای نقش شما تنظیم و «هدف بازی بعدی» مشخص می‌شود.',
      heroImgAlt: 'نمودار مقایسهٔ شاخص‌های بازیکن با معیار هم‌رنک در Premier و FACEIT بر اساس نقش',
      techEyebrow: 'موتور معیار هم‌رنک',
      techH2: '۹ شاخص کلیدی با تعدیل ۶ نقش و محافظت آماری',
      cards: [
        {
          num: '۰۱',
          title: '۷ سطح مشترک و ۴ هدف مکانیک ایم',
          desc: 'نگاشت Premier و FACEIT روی ۹ شاخص اصلی به‌همراه Aim Rating، Time to Damage، Counter-Strafe % و زاویهٔ Crosshair Placement.',
          meta: 'سطح ۱ تا ۷ رقابتی',
        },
        {
          num: '۰۲',
          title: 'ضرایب ۶ نقش و نمودار روند',
          desc: 'تعدیل اهداف برای Entry، AWPer، Support، Lurker، IGL و Flex در کنار نمودار روند تاریخی ۵/۱۰/۲۰ بازی.',
          meta: 'محاسبهٔ صحیح lower_better',
        },
        {
          num: '۰۳',
          title: 'پیک/بن، To-Do و هم‌تیمی‌های مکرر',
          desc: 'پیشنهاد First Pick و Priority Ban، تبدیل اشتباهات به To-Do و ماتریس هم‌تیمی‌های مکرر کاملاً جدا از ویترین ۵v۵.',
          meta: 'محافظت Zero-Hallucination',
        },
      ],
      specEyebrow: 'جدول مرجع ۷ سطحی',
      specH2: 'اهداف پایهٔ رنک Premier و FACEIT (نقش پایه Flex)',
      specHeaders: ['سطح رقابتی', 'ADR', 'K/D', 'هدشات', 'KAST', 'مرگ زودرس', 'برد کلاچ'],
      specRows: BENCHMARK_TABLE_ROWS_FA,
      related: [
        {
          href: '/fa',
          title: 'بازگشت به صفحهٔ اصلی MatchMind CS2 ←',
          desc: 'مشاهدهٔ صفحهٔ معرفی کامل پلتفرم، ویترین ۵v۵ و پرسش‌های متداول.',
        },
        {
          href: '/sample',
          title: 'مشاهدهٔ نمونهٔ زنده ←',
          desc: 'بررسی تحلیل یک بازی کامل de_mirage بدون نیاز به ورود.',
        },
        {
          href: '/fa/cs2-demo-analyzer',
          title: 'آشنایی با تحلیلگر دمو ←',
          desc: 'آپلود فایل .dem برای استخراج خودکار KAST، دوئل ابتدایی و کلاچ.',
        },
        {
          href: '/fa/cs2-radar-heatmap',
          title: 'رادار ۲بعدی و ۱۱۱ منطقه ←',
          desc: 'شناسایی نقاط داغ مرگ زودرس روی ۹ مپ رقابتی.',
        },
      ],
    },
  },
};

export function getFeatureFaqItems(pageKey, locale = 'en') {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const entry = FEATURE_PAGE_FAQS[pageKey];
  return entry?.[loc] || [];
}

function renderTechCards(cards = []) {
  return cards
    .map(
      (c) => `<article class="tech-card">
            <div>
              <span class="tech-card__num">${escapeHtmlAttr(c.num)}</span>
              <h3 class="tech-card__title">${escapeHtmlAttr(c.title)}</h3>
              <p class="tech-card__desc">${escapeHtmlAttr(c.desc)}</p>
            </div>
            <div class="meta-row">
              <span>${escapeHtmlAttr(c.meta)}</span>
            </div>
          </article>`
    )
    .join('\n          ');
}

function renderSpecHeaders(headers = []) {
  return headers.map((h) => `<th>${escapeHtmlAttr(h)}</th>`).join('\n                ');
}

function isNumericCell(val) {
  return /^[\d.,%+-]+$/.test(String(val ?? '').trim());
}

function renderSpecRows(rows = []) {
  return rows
    .map(
      (cells) =>
        `<tr>${cells
          .map((cell, idx) => {
            const cls = idx === 0 ? ' class="text-primary"' : isNumericCell(cell) ? ' class="num"' : '';
            return `<td${cls}>${escapeHtmlAttr(cell)}</td>`;
          })
          .join('')}</tr>`
    )
    .join('\n              ');
}

function renderRelatedCards(items = []) {
  return items
    .map(
      (item) => `<a class="related-card" href="${escapeHtmlAttr(item.href)}">
            <span class="related-card__title">${escapeHtmlAttr(item.title)}</span>
            <span class="related-card__desc">${escapeHtmlAttr(item.desc)}</span>
          </a>`
    )
    .join('\n          ');
}

function renderFaqItemsHtml(faqItems = []) {
  return faqItems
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

export function buildFeatureSlots(pageKey, locale = 'en') {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const def = FEATURE_PAGE_CONTENT[pageKey] || FEATURE_PAGE_CONTENT['cs2-demo-analyzer'];
  const c = def[loc] || def.en;
  const s = SHARED_SHELL_COPY[loc];
  const faqItems = getFeatureFaqItems(pageKey, loc);
  const isEn = loc === 'en';
  const isFa = loc === 'fa';

  return {
    '{{LOCALE}}': s.locale,
    '{{DIR}}': s.dir,
    '{{SSR_FONTS}}': s.fontsHtml,
    '{{SKIP_LINK}}': s.skipLink,
    '{{HOME_HREF}}': s.homeHref,
    '{{HOME_LABEL}}': s.homeLabel,
    '{{FEATURES_HREF}}': s.featuresHref,
    '{{PRIVACY_ANCHOR_HREF}}': s.privacyAnchorHref,
    '{{DEMO_ANALYZER_HREF}}': s.demoAnalyzerHref,
    '{{RADAR_HREF}}': s.radarHref,
    '{{BENCH_HREF}}': s.benchHref,
    '{{EN_URL}}': def.paths.en,
    '{{FA_URL}}': def.paths.fa,
    '{{NAV_ARIA}}': s.navAria,
    '{{LANG_SWITCH_ARIA}}': s.langSwitchAria,
    '{{DRAWER_ARIA}}': s.drawerAria,
    '{{BREADCRUMB_ARIA}}': s.breadcrumbAria,
    '{{CRUMB_CURRENT}}': c.crumb,
    '{{NAV_FEATURES}}': s.navFeatures,
    '{{NAV_SAMPLE}}': s.navSample,
    '{{NAV_PRIVACY}}': s.navPrivacy,
    '{{NAV_SHOWCASE}}': s.navShowcase,
    '{{NAV_SIGN_IN}}': s.navSignIn,
    '{{EN_ACTIVE_CLASS}}': isEn ? ' is-active' : '',
    '{{FA_ACTIVE_CLASS}}': isFa ? ' is-active' : '',
    '{{EN_CURRENT_ATTR}}': isEn ? ' aria-current="true"' : '',
    '{{FA_CURRENT_ATTR}}': isFa ? ' aria-current="true"' : '',
    '{{MENU_OPEN}}': s.menuOpen,
    '{{MENU_CLOSE}}': s.menuClose,
    '{{HERO_EYEBROW}}': c.heroEyebrow,
    '{{HERO_H1}}': c.heroH1,
    '{{HERO_LEAD}}': c.heroLead,
    '{{HERO_CTA_PRIMARY}}': s.ctaPrimary,
    '{{HERO_CTA_SECONDARY}}': s.ctaSecondary,
    '{{HERO_TRUST_LINE}}': s.trustLine,
    '{{HERO_IMG_SRC}}': def.heroImage.src,
    '{{HERO_IMG_W}}': String(def.heroImage.w),
    '{{HERO_IMG_H}}': String(def.heroImage.h),
    '{{HERO_FRAME_CLASS}}': def.heroImage.frameClass,
    '{{HERO_IMG_ALT}}': c.heroImgAlt,
    '{{TECH_EYEBROW}}': c.techEyebrow,
    '{{TECH_H2}}': c.techH2,
    '{{TECH_CARDS_HTML}}': renderTechCards(c.cards),
    '{{SPEC_EYEBROW}}': c.specEyebrow,
    '{{SPEC_H2}}': c.specH2,
    '{{SPEC_THEAD_HTML}}': renderSpecHeaders(c.specHeaders),
    '{{SPEC_TBODY_HTML}}': renderSpecRows(c.specRows),
    '{{FAQ_EYEBROW}}': s.faqEyebrow,
    '{{FAQ_H2}}': s.faqH2,
    '{{FAQ_ITEMS_HTML}}': renderFaqItemsHtml(faqItems),
    '{{FINAL_CTA_H2}}': s.finalCtaH2,
    '{{FINAL_CTA_SUB}}': s.finalCtaSub,
    '{{RELATED_LINKS_HTML}}': renderRelatedCards(c.related),
    '{{FOOTER_TAGLINE}}': s.footerTagline,
    '{{FOOTER_COL_PRODUCT}}': s.footerColProduct,
    '{{FOOTER_LIVE_SAMPLE}}': s.footerLiveSample,
    '{{FOOTER_DEMO_ANALYZER}}': s.footerDemoAnalyzer,
    '{{FOOTER_RADAR}}': s.footerRadar,
    '{{FOOTER_BENCH}}': s.footerBench,
    '{{FOOTER_COL_COMMUNITY}}': s.footerColCommunity,
    '{{FOOTER_SHOWCASE}}': s.footerShowcase,
    '{{FOOTER_ABOUT}}': s.footerAbout,
    '{{FOOTER_PRIVACY}}': s.footerPrivacy,
    '{{FOOTER_COL_ACCOUNT}}': s.footerColAccount,
    '{{FOOTER_SIGN_IN}}': s.footerSignIn,
    '{{FOOTER_UPLOAD}}': s.footerUpload,
    '{{FOOTER_ADMIN}}': s.footerAdmin,
    '{{FOOTER_BOTTOM_NOTE}}': s.footerBottomNote,
  };
}
