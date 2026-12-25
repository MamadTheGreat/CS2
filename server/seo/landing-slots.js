import { LANDING_FAQ_ITEMS, escapeHtmlAttr } from './meta.js';

const LANDING_LOCALE_COPY = {
  en: {
    locale: 'en',
    dir: 'ltr',
    homeHref: '/',
    demoAnalyzerHref: '/cs2-demo-analyzer',
    radarHref: '/cs2-radar-heatmap',
    benchHref: '/cs2-rank-benchmarks',
    aboutPageHref: '/about',
    privacyPageHref: '/privacy',
    fontsHtml:
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500;600;700&family=Space+Grotesk:wght@600;700&display=swap">',
    skipLink: 'Skip to main content',
    navAria: 'Primary navigation',
    langSwitchAria: 'Language switcher',
    drawerAria: 'Mobile navigation',
    navFeatures: 'Match Rating',
    navReplay: '64Hz Replay',
    navCoach: 'AI Coach',
    navPrivacy: 'Privacy & Sync',
    navShowcase: '5v5 League',
    navSignIn: 'Sign in',
    menuOpen: 'Open menu',
    menuClose: 'Close menu',

    heroEyebrow: 'CS2 ANALYTICS ENGINE V5 · PREMIER, FACEIT & ESEA',
    heroH1: 'Read Every Round Like a Pro. Win With Proof.',
    heroLead:
      'Go beyond raw K/D. MatchMind CS2 turns every .dem replay into a transparent Match Rating, Win-Probability Swing chart, adaptive 64Hz 2D replay, calibrated Aim & Hitbox diagnostics, and an interactive AI coach that works directly inside your workspace — privately backed by your own Google Drive.',
    heroCtaPrimary: 'Sign in with Google',
    heroCtaSecondary: 'Explore Live Sample (No Sign-In)',
    heroTrustLine:
      'Free daily quota · Limited drive.file scope · Zero secrets in browser · Optional BYOK Gemini key',
    heroImgAlt:
      'MatchMind CS2 v5 tactical interface showing 64Hz 2D radar replay, match rating gauge, and win-probability swing bars',

    trustAria: 'Platform capabilities and ownership proof',
    strip1Title: 'Adaptive 64Hz Replay',
    strip1Sub: 'Full tickrate in fights, compact storage',
    strip2Title: 'Match Rating & Swing',
    strip2Sub: 'Transparent formula + round-by-round impact',
    strip3Title: 'User-Owned Drive',
    strip3Sub: 'Matches, lineups & strats stay in CS2 Data',
    strip4Title: 'Hardened Security',
    strip4Sub: 'AES-256-GCM vaults & Red-Team tested',

    bentoEyebrow: 'TRANSPARENT TELEMETRY',
    bentoH2: 'One Transparent Rating. Zero Black-Box Metrics.',
    bentoLinkText: 'Explore Demo Analyzer →',
    bentoMainTitle: 'MatchMind Rating & Win-Probability Swing',
    bentoMainDesc:
      'See exactly why you won or lost every round. MatchMind Rating combines Impact, Damage, Survival/KAST, Opening Duels, and Support with a live Win-Probability Swing bar so multi-kills, clutches, and key plants get the credit they deserve.',
    bentoMainMetaA: '1.00-Centered Weighting',
    bentoMainMetaB: 'Turning Point Jump Links',
    bentoImgAlt:
      'Match Rating breakdown and diverging round-by-round win-probability swing chart',

    bentoSide1Title: 'Calibrated Aim & Hitbox',
    bentoSide1Desc:
      'Occlusion-aware Time to Damage with explicit confidence flags, Counter-Strafing %, Crosshair Placement, Spray Control, and an interactive body Hitbox map.',
    aimImgAlt:
      'Holographic CS2 aim mechanics visual with body hitbox heat zones, crosshair placement arc, and counter-strafe curve',
    bentoSide1MetaA: 'TTD Confidence Flags',
    bentoSide1MetaB: 'Counter-Strafe & Hitbox',

    bentoSide2Title: '8-Rule Mistake Finder & Flash',
    bentoSide2Desc:
      'Catch untraded early deaths, fatal team flashes, exposed plants, and wasted utility in seconds — complete with enemy/team/self blind durations.',
    bentoSide2MetaA: '8 Automated Rules',
    bentoSide2MetaB: 'Enemy / Team Blind Timers',

    radarEyebrow: 'ADAPTIVE 64HZ 2D REPLAY',
    radarH2: 'Watch Every Fight at 64Hz. Keep Every File Tiny.',
    radarBody:
      'Our compressed replay format (replay.bin.gz) captures crisp 64Hz movement during engagements, lower frame rates during quiet rotations, FOV vision cones, grenade arcs, live C4 timers, and Ghost Path overlays comparing your winning rounds against losing ones across 9 competitive maps.',
    radarBullet1: '64Hz combat bursts inside compact replay.bin.gz files',
    radarBullet2: 'FOV vision cones, smokes, molotovs, C4 timer & Upper/Lower decks',
    radarBullet3: 'Ghost Path comparison between won and lost rounds',
    radarCta: 'Explore 2D Replay & Heatmaps →',
    radarImgAlt:
      'Adaptive 64Hz 2D CS2 round replay showing FOV cones, active smokes, molotov zones, ghost path comparison, and combat burst timeline',

    coachEyebrow: 'AGENTIC AI COACH & BENCHMARKS',
    coachH2: 'An AI Coach That Doesn\'t Just Talk — It Acts.',
    coachBody:
      'Stop reading generic advice. Ask about a round or bind your role & Premier/FACEIT bracket, then approve real workspace actions directly from the chat — jumping straight to pivotal ticks, sketching tactics, and locking in focused weekly practice.',
    coachBullet1: 'Jump straight to the exact round and second on the 2D radar',
    coachBullet2: 'Preview & save strat diagrams directly on the Strat Board',
    coachBullet3: 'Turn recurring mistakes into confirmed weekly training routines',
    coachCta: 'Explore Rank Benchmarks & Coaching →',
    coachImgAlt:
      'Agentic CS2 AI coach interface connecting conversation to radar replay jumps, strat board diagrams, and goal confirmation cards',

    privacyEyebrow: 'AUTO-SYNC, PRIVACY & SELF-HOSTING',
    privacyH2: 'Less Uploading. Stronger Privacy. Ready for Self-Hosting.',
    privacyBody:
      'Connect Steam Match Sharing Codes, FACEIT, and ESEA leagues once for automated match discovery, backed by AES-256-GCM server vaults, strict SSRF protection, and a lightweight Docker-ready architecture. Personal accounts and the optional 5v5 league showcase remain strictly isolated.',
    privacyMetaA: '4 Core Dependencies',
    privacyMetaB: 'Docker & Redis Queue Ready',
    privacyLinkText: 'Read Privacy & Vault Architecture →',
    privacyImgAlt:
      'Encrypted auto-sync architecture shield illustrating zero-secret browser storage and private Drive ownership',
    privacyCard1Title: 'Private Google Drive',
    privacyCard1Desc:
      'Requests only the restricted drive.file scope for your "CS2 Data" folder (matches, lineups.json, strats.json, replay.bin.gz). OAuth tokens remain solely in browser RAM.',
    privacyCard2Title: 'Zero-Click Auto-Sync & Quota',
    privacyCard2Desc:
      'Discover new Steam, FACEIT & ESEA matches automatically with an optional 7-day encrypted pending queue, plus unlimited 64Hz replays and daily free AI & parse quotas.',
    privacyCard3Title: 'AES-256-GCM Vaults & BYOK',
    privacyCard3Desc:
      'Connect your personal Gemini API key (BYOK) for unlimited AI coaching. Server vaults encrypt secrets with per-user AAD — zero API keys or tokens ever hit browser storage.',

    showcaseEyebrow: '5V5 LEAGUE',
    showcaseH2: 'Field-Tested in a Structured 5v5 League.',
    showcaseBody:
      'MatchMind CS2 was originally built to power a weekly competitive 5v5 league. Browse the read-only archive to inspect BO3/BO5 map vetos, team balancing, match histories, and awards. Personal player data remains strictly isolated.',
    showcaseCta: 'View 5v5 League',
    showcaseImgAlt:
      'Read-only 5v5 CS2 league showcase displaying BO3/BO5 map vetos and team standings',

    faqEyebrow: 'FAQ',
    faqH2: 'Frequently Asked Questions',

    finalCtaH2: 'Read Every Round with Proof on Your Next Match.',
    finalCtaSub: 'Sign in with Google or explore our live Mirage sample first — no sign-in required.',
    finalCtaPrimary: 'Sign in with Google',

    footerTagline:
      'CS2 demo analyzer with Match Rating, Win-Prob Swing, adaptive 64Hz 2D replay, calibrated Aim stats, and interactive AI coaching on your Drive.',
    footerColProduct: 'Platform',
    footerDemoAnalyzer: 'Demo Analyzer',
    footerRadar: '2D Radar & Heatmap',
    footerBench: 'Rank Benchmarks',
    footerSample: 'Live Mirage Sample',
    footerColCommunity: 'Resources',
    footerShowcase: '5v5 League',
    footerAbout: 'About',
    footerPrivacy: 'Privacy Policy',
    footerColAccount: 'Account',
    footerSignIn: 'Sign in',
    footerUpload: 'Upload Demo',
    footerAdmin: 'Admin',
    footerBottomNote: 'Private Google Drive storage · Built for Premier, FACEIT & ESEA',
  },
  fa: {
    locale: 'fa',
    dir: 'rtl',
    homeHref: '/fa',
    demoAnalyzerHref: '/fa/cs2-demo-analyzer',
    radarHref: '/fa/cs2-radar-heatmap',
    benchHref: '/fa/cs2-rank-benchmarks',
    aboutPageHref: '/fa/about',
    privacyPageHref: '/fa/privacy',
    fontsHtml:
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Vazirmatn:wght@400;500;600;700;800&display=swap">',
    skipLink: 'رفتن به محتوای اصلی',
    navAria: 'منوی اصلی',
    langSwitchAria: 'تغییر زبان',
    drawerAria: 'منوی موبایل',
    navFeatures: 'ریتینگ و Swing',
    navReplay: 'ریپلی ۶۴ تیک',
    navCoach: 'مربی هوشمند',
    navPrivacy: 'امنیت و همگام‌سازی',
    navShowcase: 'لیگ ۵v۵',
    navSignIn: 'ورود',
    menuOpen: 'باز کردن منو',
    menuClose: 'بستن منو',

    heroEyebrow: 'موتور نسل ۵ تحلیل CS2 · پریمیر، فیس‌ایت و ESEA',
    heroH1: 'هر راند را مثل یک حرفه‌ای بخوانید؛ با دادهٔ واقعی ببرید.',
    heroLead:
      'فراتر از K/D ساده بروید. MatchMind CS2 هر دموی .dem را به ریتینگ شفاف مسابقه، نمودار نوسان احتمال برد (Swing)، ریپلی ۲بعدی تطبیقی ۶۴ تیک، عیب‌یابی کالیبره‌شدهٔ ایم و Hitbox و یک مربی هوشمند تعاملی تبدیل می‌کند — با مالکیت کامل فایل‌ها روی Google Drive شخصی شما.',
    heroCtaPrimary: 'ورود با حساب Google',
    heroCtaSecondary: 'مشاهدهٔ نمونهٔ زنده (بدون ورود)',
    heroTrustLine:
      'سهمیه رایگان روزانه · دسترسی محدود drive.file · صفر کلید محرمانه در مرورگر · پشتیبانی کلید شخصی BYOK',
    heroImgAlt:
      'نمای تاکتیکی MatchMind CS2 شامل ریپلی ۲بعدی ۶۴ تیک رادار، شاخص ریتینگ مسابقه و نمودار نوسان احتمال برد',

    trustAria: 'مشخصات فنی و مالکیت داده‌ها',
    strip1Title: 'ریپلی تطبیقی ۶۴ تیک',
    strip1Sub: 'دقت کامل در درگیری‌ها، حجم بهینه',
    strip2Title: 'ریتینگ و نمودار Swing',
    strip2Sub: 'فرمول شفاف + سهم واقعی در برد هر راند',
    strip3Title: 'مالکیت روی Drive شخصی',
    strip3Sub: 'دموها، لاین‌آپ و تاکتیک‌ها در پوشه CS2 Data',
    strip4Title: 'امنیت سخت‌سازی‌شده',
    strip4Sub: 'صندوق‌های AES-256-GCM و تست نفوذ Red-Team',

    bentoEyebrow: 'تله‌متری و ریتینگ شفاف',
    bentoH2: 'یک ریتینگ شفاف؛ بدون فرمول‌های پنهان و جعبهٔ سیاه.',
    bentoLinkText: 'مشاهدهٔ آنالیز دمو ←',
    bentoMainTitle: 'ریتینگ مسابقه و نوسان احتمال برد (Swing)',
    bentoMainDesc:
      'دقیقاً ببینید چرا هر راند برده یا باخته شد. ریتینگ شفاف MatchMind ترکیب تأثیر، دمیج، بقا/KAST، دوئل‌های آغازین و ساپورت را کنار نمودار نوسان احتمال برد (Swing) نشان می‌دهد تا کلاچ‌ها، مولتی‌کیل‌ها و پلنت‌های سرنوشت‌ساز وزن واقعی بگیرند.',
    bentoMainMetaA: 'مدل متعادل ۱.۰۰-محور',
    bentoMainMetaB: 'پرش به نقاط عطف راند',
    bentoImgAlt: 'نمودار سهم ۵گانه ریتینگ مسابقه و نوسان احتمال برد در هر راند',

    bentoSide1Title: 'ایم و Hitbox کالیبره‌شده',
    bentoSide1Desc:
      'زمان واکنش TTD با فیلتر اسموک/دید و برچسب اطمینان شفاف، توقف حرکت، پیش‌نشانه، کنترل رگبار و نقشه تعاملی برخورد گلوله.',
    aimImgAlt:
      'تصویر گرافیکی مکانیک ایم CS2 شامل نقشه حرارتی Hitbox بدن، کمان پیش‌نشانه و نمودار توقف حرکت',
    bentoSide1MetaA: 'برچسب اطمینان TTD',
    bentoSide1MetaB: 'Counter-Strafe و Hitbox',

    bentoSide2Title: 'یابندهٔ ۸دسته اشتباه و فلش',
    bentoSide2Desc:
      'شناسایی مرگ زودهنگام بی‌ترید، فلش مرگبار هم‌تیمی، پلنت بی‌پناه و یوتیلیتی هدررفته همراه مدت دقیق کورشدن دشمن و هم‌تیمی.',
    bentoSide2MetaA: '۸ قانون خودکار خطایابی',
    bentoSide2MetaB: 'زمان کورشدن دشمن و هم‌تیمی',

    radarEyebrow: 'ریپلی ۲بعدی تطبیقی ۶۴ تیک',
    radarH2: 'هر درگیری را با دقت ۶۴ تیک ببینید؛ با فایل‌هایی سبک و سریع.',
    radarBody:
      'قالب فشردهٔ جدید ما (replay.bin.gz) لحظات درگیری را با نرخ ۶۴ تیک کامل و لحظات آرام را با نرخ بهینه ثبت می‌کند تا مخروط دید، مسیر نارنجک، تایمر بمب و مقایسهٔ مسیر شبح (Ghost Path) روی ۹ مپ رقابتی حتی روی موبایل کاملاً روان اجرا شود.',
    radarBullet1: 'دقت ۶۴ تیک در لحظات درگیری درون فایل سبک replay.bin.gz',
    radarBullet2: 'مخروط دید، اسموک، مولوتف، تایمر بمب C4 و طبقات بالا/پایین',
    radarBullet3: 'مقایسهٔ مسیر شبح (Ghost Path) راندهای برده در برابر راندهای باخته',
    radarCta: 'مشاهدهٔ رادار و ریپلی ۲بعدی ←',
    radarImgAlt:
      'پخش متحرک ۲بعدی ۶۴ تیک راند CS2 همراه مخروط دید، اسموک و مولوتف فعال، مقایسه مسیر شبح و تایم‌لاین درگیری',

    coachEyebrow: 'مربی هوشمند تعاملی و مقایسهٔ رنک',
    coachH2: 'مربی هوشمندی که فقط حرف نمی‌زند؛ در برنامه برایتان عمل می‌کند.',
    coachBody:
      'به‌جای توصیه‌های کلی، روی دموهای واقعی خود و استاندارد رنک Premier/FACEIT تمرکز کنید؛ مربی هوشمند صرفاً پس از تأیید شما اقدامات دقیق را مستقیماً در فضای کارتان اجرا می‌کند.',
    coachBullet1: 'پرش مستقیم به راند و ثانیهٔ دقیق روی رادار ۲بعدی',
    coachBullet2: 'رسم پیش‌نمایش و ذخیرهٔ استراتژی روی تختهٔ تاکتیک',
    coachBullet3: 'تبدیل اشتباهات تکراری به برنامهٔ تمرین هفتگی با تأیید شما',
    coachCta: 'مشاهدهٔ مقایسهٔ رنک و مربی ←',
    coachImgAlt:
      'مربی هوشمند تعاملی CS2 متصل به پرش مستقیم روی رادار، رسم استراتژی روی تخته تاکتیک و کارت تأیید هدف',

    privacyEyebrow: 'همگام‌سازی بی‌کلیک و امنیت صفر-راز',
    privacyH2: 'آپلود کمتر، حریم خصوصی قوی‌تر و آمادهٔ اجرای اختصاصی.',
    privacyBody:
      'یک‌بار به کد اشتراک‌گذاری استیم، FACEIT و لیگ ESEA متصل شوید تا بازی‌های جدید خودکار کشف شوند — محافظت‌شده با رمزنگاری AES-256-GCM، گارد ضد-SSRF و معماری سبک آمادهٔ استقرار روی سرور شخصی. فضای تحلیل فردی و ویترین اختیاری کلاب ۵v۵ کاملاً ایزوله هستند.',
    privacyMetaA: 'فقط ۴ وابستگی اصلی',
    privacyMetaB: 'آمادهٔ Docker و صف Redis',
    privacyLinkText: 'مطالعهٔ معماری امنیت و حریم خصوصی ←',
    privacyImgAlt: 'معماری امن همگام‌سازی خودکار و سپر رمزنگاری بدون ذخیره کلید در مرورگر',
    privacyCard1Title: 'Google Drive خصوصی',
    privacyCard1Desc:
      'برنامه فقط با اسکوپ محدود drive.file به پوشهٔ «CS2 Data» دسترسی دارد (دموها، lineups.json، strats.json، replay.bin.gz) و توکن اتصال صرفاً در RAM مرورگر می‌ماند.',
    privacyCard2Title: 'همگام‌سازی بی‌کلیک و سهمیه',
    privacyCard2Desc:
      'کشف خودکار بازی‌های جدید Steam، FACEIT و ESEA همراه صف معلق رمزنگاری‌شده با عمر ۷ روز، در کنار دسترسی نامحدود به ریپلی ۶۴ تیک و سهمیهٔ رایگان روزانه.',
    privacyCard3Title: 'صندوق AES-256-GCM و BYOK',
    privacyCard3Desc:
      'با ثبت کلید شخصی Gemini (BYOK) محدودیت روزانه برداشته می‌شود. اسرار با AES-256-GCM مقید به شناسهٔ شما رمزنگاری می‌شوند و هیچ رازی وارد حافظهٔ مرورگر نمی‌شود.',

    showcaseEyebrow: 'لیگ ۵v۵',
    showcaseH2: 'آزموده‌شده در یک لیگ واقعی ۵v۵.',
    showcaseBody:
      'MatchMind CS2 در ابتدا برای مدیریت و تحلیل یک لیگ هفتگی ۵v۵ طراحی شد. در ویترین لیگ (فقط‌خواندنی) می‌توانید روند وتوی مپ‌های BO3/BO5، توازن تیم‌ها، تاریخچه مسابقات و مدال‌ها را بررسی کنید. دموها و اطلاعات شخصی شما کاملاً مستقل و محرمانه می‌مانند.',
    showcaseCta: 'مشاهدهٔ لیگ ۵v۵',
    showcaseImgAlt: 'ویترین لیگ ۵v۵ با نمایش درفت مپ BO3/BO5 و جدول نتایج',

    faqEyebrow: 'پرسش‌های متداول',
    faqH2: 'پاسخ به سوالات رایج',

    finalCtaH2: 'مسابقهٔ بعدی را با شناخت دقیق و دادهٔ واقعی ببرید.',
    finalCtaSub: 'با حساب Google وارد شوید یا پیش‌نمایش زندهٔ Mirage را بدون نیاز به ورود بررسی کنید.',
    finalCtaPrimary: 'ورود با حساب Google',

    footerTagline:
      'تحلیلگر دمو CS2 با ریتینگ شفاف، نمودار Swing، ریپلی تطبیقی ۶۴ تیک، مکانیک ایم کالیبره‌شده و مربی تعاملی روی Google Drive شخصی شما.',
    footerColProduct: 'پلتفرم',
    footerDemoAnalyzer: 'آنالیز دمو',
    footerRadar: 'رادار و هیت‌مپ',
    footerBench: 'مقایسه رنک‌ها',
    footerSample: 'نمونهٔ زنده Mirage',
    footerColCommunity: 'منابع',
    footerShowcase: 'لیگ ۵v۵',
    footerAbout: 'درباره',
    footerPrivacy: 'حریم خصوصی',
    footerColAccount: 'حساب کاربری',
    footerSignIn: 'ورود',
    footerUpload: 'آپلود دمو',
    footerAdmin: 'پنل مدیریت',
    footerBottomNote: 'ذخیره‌سازی خصوصی در Google Drive · ویژه Premier، FACEIT و ESEA',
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
    '{{ABOUT_PAGE_HREF}}': c.aboutPageHref,
    '{{PRIVACY_PAGE_HREF}}': c.privacyPageHref,
    '{{NAV_ARIA}}': c.navAria,
    '{{LANG_SWITCH_ARIA}}': c.langSwitchAria,
    '{{DRAWER_ARIA}}': c.drawerAria,
    '{{NAV_FEATURES}}': c.navFeatures,
    '{{NAV_REPLAY}}': c.navReplay,
    '{{NAV_COACH}}': c.navCoach,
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
    '{{BENTO_MAIN_META_A}}': c.bentoMainMetaA,
    '{{BENTO_MAIN_META_B}}': c.bentoMainMetaB,
    '{{BENTO_IMG_ALT}}': c.bentoImgAlt,
    '{{BENTO_SIDE1_TITLE}}': c.bentoSide1Title,
    '{{BENTO_SIDE1_DESC}}': c.bentoSide1Desc,
    '{{AIM_IMG_ALT}}': c.aimImgAlt,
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
    '{{COACH_EYEBROW}}': c.coachEyebrow,
    '{{COACH_H2}}': c.coachH2,
    '{{COACH_BODY}}': c.coachBody,
    '{{COACH_BULLET_1}}': c.coachBullet1,
    '{{COACH_BULLET_2}}': c.coachBullet2,
    '{{COACH_BULLET_3}}': c.coachBullet3,
    '{{COACH_CTA}}': c.coachCta,
    '{{COACH_IMG_ALT}}': c.coachImgAlt,
    '{{PRIVACY_EYEBROW}}': c.privacyEyebrow,
    '{{PRIVACY_H2}}': c.privacyH2,
    '{{PRIVACY_BODY}}': c.privacyBody,
    '{{PRIVACY_META_A}}': c.privacyMetaA,
    '{{PRIVACY_META_B}}': c.privacyMetaB,
    '{{PRIVACY_LINK_TEXT}}': c.privacyLinkText,
    '{{PRIVACY_IMG_ALT}}': c.privacyImgAlt,
    '{{PRIVACY_CARD1_TITLE}}': c.privacyCard1Title,
    '{{PRIVACY_CARD1_DESC}}': c.privacyCard1Desc,
    '{{PRIVACY_CARD2_TITLE}}': c.privacyCard2Title,
    '{{PRIVACY_CARD2_DESC}}': c.privacyCard2Desc,
    '{{PRIVACY_CARD3_TITLE}}': c.privacyCard3Title,
    '{{PRIVACY_CARD3_DESC}}': c.privacyCard3Desc,
    '{{SHOWCASE_EYEBROW}}': c.showcaseEyebrow,
    '{{SHOWCASE_H2}}': c.showcaseH2,
    '{{SHOWCASE_BODY}}': c.showcaseBody,
    '{{SHOWCASE_CTA}}': c.showcaseCta,
    '{{SHOWCASE_IMG_ALT}}': c.showcaseImgAlt,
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
    '{{FOOTER_SAMPLE}}': c.footerSample,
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
