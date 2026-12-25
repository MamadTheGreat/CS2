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
  'cs2-2d-replay': {
    en: [
      {
        q: 'How does adaptive 64Hz replay deliver full tick precision without bloated files?',
        a: 'MatchMind CS2 samples gunfights and utility windows (±1.0s around close fire, damage, kills, bomb, and flash events) at crisp 64Hz while dropping quiet rotations to 8Hz and freeze/end phases to 2Hz inside a compact gzipped binary MMR1 asset (replay.bin.gz).',
      },
      {
        q: 'How does the browser decode replay.bin.gz quickly and keep memory bounded?',
        a: 'The 2D canvas player decompresses replay.bin.gz directly in your browser via native DecompressionStream("gzip"), delta-decodes quantized coordinates in under a second, and maintains a bounded 2-match LRU memory cache while staying 100% compatible with legacy v4.0 demos.',
      },
      {
        q: 'What tactical overlays are shown during 2D round playback?',
        a: 'Each tick displays all 10 players with live yaw FOV vision cones, HP and C4 carrier state, expanding smoke radii, molotov fire zones, flash pulses, live killfeed, a 40-second C4 plant timer, a 64Hz HUD burst indicator, and an inline Win-Probability round timeline.',
      },
      {
        q: 'How does Ghost Path Comparison help fix positioning mistakes?',
        a: 'Toggle Ghost Path inside the replay HUD to overlay the dashed movement trail from a won round onto a lost round on the same map and side, exposing timing gaps and passive vs. aggressive spacing differences instantly.',
      },
    ],
    fa: [
      {
        q: 'ریپلی تطبیقی ۶۴ تیک چطور بدون حجیم کردن فایل دقت کامل درگیری را حفظ می‌کند؟',
        a: 'موتور MatchMind لحظات شلیک نزدیک، آسیب، کیل، بمب و فلش (±۱ ثانیه) را با دقت کامل ۶۴ تیک ثبت می‌کند و حرکت‌های آرام را به ۸ تیک و فریز را به ۲ تیک کاهش می‌دهد تا تمام داده‌ها در فایل باینری فشردهٔ MMR1 (replay.bin.gz) ذخیره شوند.',
      },
      {
        q: 'مرورگر چطور فایل replay.bin.gz را سریع باز می‌کند و حافظه را کنترل می‌کند؟',
        a: 'پخش‌کنندهٔ رادار فایل replay.bin.gz را مستقیماً در مرورگر با DecompressionStream بازگشایی و دلتا-دیکد می‌کند، هم‌زمان کش حافظه را به حداکثر ۲ مسابقه محدود نگه می‌دارد و با دموهای قدیمی v4.0 نیز کاملاً سازگار است.',
      },
      {
        q: 'در طول پخش ۲بعدی راند چه لایه‌های تاکتیکی نمایش داده می‌شوند؟',
        a: 'موقعیت ۱۰ بازیکن با مخروط دید زنده (FOV)، جان و وضعیت بمب‌بر، محدودهٔ اسموک و مولوتف، انفجار فلش، کیل‌فید زنده، تایمر ۴۰ ثانیه‌ای بمب C4، نشانگر ۶۴Hz در درگیری‌ها و خط احتمال برد راند کنار اسلایدر زمان دیده می‌شوند.',
      },
      {
        q: 'مقایسهٔ مسیر شبح (Ghost Path) چطور به اصلاح جای‌گیری کمک می‌کند؟',
        a: 'با فعال کردن گزینهٔ مسیر شبح در نوار پخش، مسیر حرکت شما در یک راند برده به‌صورت خط نقطه‌چین روی راند باخته در همان مپ و ساید می‌افتد تا اختلاف زمان‌بندی و پوزیشن فوراً مشخص شود.',
      },
    ],
  },
  'cs2-ai-coach': {
    en: [
      {
        q: 'How is the Agentic AI Coach different from a generic chatbot?',
        a: 'Rather than only giving text advice, the Agentic Coach inspects your calibrated demo telemetry and invokes up to 3 strict allowlisted actions per reply — including direct 2D radar timestamp jumps, Strat Board diagrams, goal proposals, weekly drills, and two-match comparisons.',
      },
      {
        q: 'Can the AI Coach overwrite my goals, To-Do list, or strat boards automatically?',
        a: 'Never. Every write action (draw_strat_diagram, propose_goal, and propose_practice_todos) renders strictly as an interactive preview card first and only writes to Firestore or Google Drive after your explicit click.',
      },
      {
        q: 'How does the coach prevent fabricated claims on low-sample or noisy metrics?',
        a: 'Zero-Hallucination guards verify match count and inject explicit ttd_confidence (high, medium, low, or unavailable) into chat context, forbidding deterministic reaction-speed claims whenever sightlines or sample counts are uncertain.',
      },
      {
        q: 'How do daily free quotas, BYOK Gemini keys, and data isolation work?',
        a: 'Every account receives free daily AI coaching quota; connecting your own Gemini API key (BYOK) removes daily limits and is encrypted server-side via AES-256-GCM bound to your uid, while personal coaching stays 100% isolated from the 5v5 league showcase.',
      },
    ],
    fa: [
      {
        q: 'تفاوت مربی هوشمند تعاملی با چت‌بات‌های معمولی چیست؟',
        a: 'مربی هوشمند علاوه بر تحلیل عددی دموهای واقعی شما، در هر پاسخ تا ۳ اقدام مجاز و کنترل‌شده پیشنهاد می‌دهد: پرش مستقیم روی لحظهٔ دقیق رادار، رسم پیش‌نمایش روی تختهٔ تاکتیک، پیشنهاد هدف بازی بعدی، ساخت برنامهٔ تمرین هفتگی و مقایسهٔ دو مسابقه.',
      },
      {
        q: 'آیا مربی هوشمند می‌تواند خودسرانه هدف یا استراتژی را روی حساب من ذخیره کند؟',
        a: 'خیر. هیچ ابزار تغییردهنده‌ای بدون کلیک صریح شما اجرا نمی‌شود؛ ابزارهای رسم تاکتیک، هدف‌گذاری و تمرین هفتگی ابتدا به‌صورت کارت پیش‌نمایش «تأیید کاربر» نمایش داده می‌شوند و تنها با تأیید شما ذخیره می‌گردند.',
      },
      {
        q: 'مربی چطور از تحلیل ساختگی و ادعای غلط دربارهٔ زمان واکنش جلوگیری می‌کند؟',
        a: 'قانون Zero-Hallucination تعداد بازی‌ها و برچسب اطمینان TTD (high/medium/low/unavailable) را به کانتکست مربی می‌دهد تا در دموهای کم‌نمونه یا دارای انسداد اسموک و ارتفاع، هرگز ادعای قطعی دربارهٔ سرعت واکنش نکند.',
      },
      {
        q: 'سهمیهٔ روزانه، کلید شخصی BYOK و ایزوله‌سازی فضاها چطور کار می‌کند؟',
        a: 'هر حساب سهمیهٔ رایگان روزانه دارد و با ثبت کلید شخصی Gemini (BYOK) سقف روزانه برداشته می‌شود. کلید با AES-256-GCM مقید به شناسهٔ شما رمزنگاری می‌شود و فضای مربی فردی کاملاً از ویترین ۵v۵ جداست.',
      },
    ],
  },
  'cs2-aim-mechanics': {
    en: [
      {
        q: 'How does MatchMind calibrate Time to Damage (TTD) without spotted_by in CS2 demos?',
        a: 'Version 5.0 filters out engagements blocked by active smoke radii (~144u), full flashes (>=1.2s), multi-deck height gaps (|Δz| > 130u on Nuke, Train, and Vertigo), and loose crosshair cones, keeping verified ±18°/±12° 3-tick sightlines and surfacing explicit ttd_confidence labels.',
      },
      {
        q: 'What is the difference between Time to First Shot and Time to Damage?',
        a: 'Time to First Shot (TTFS) measures how quickly you fire after a clean line-of-sight begins, while Time to Damage (TTD) tracks milliseconds until your bullet lands damage — separating trigger speed from first-bullet accuracy.',
      },
      {
        q: 'How are Counter-Strafing %, Crosshair Placement, Spray Control, and Hitboxes measured?',
        a: 'At each shot tick the parser inspects horizontal player velocity (< 34% max weapon speed for clean counter-strafes), pitch/yaw angular error toward enemy heads, spray recoil follow-through, and exact 7-zone body Hitbox SVG hit ratios.',
      },
      {
        q: 'What happens to aim_rating if a match has unreliable TTD or is a legacy demo?',
        a: 'When TTD confidence is unavailable or missing in older demos, computePlayerAimRating transparently renormalizes remaining aim weights instead of substituting 0, preserving null honesty across charts and weekly practice drills.',
      },
    ],
    fa: [
      {
        q: 'زمان واکنش TTD بدون فیلد spotted_by در دموهای CS2 چطور کالیبره می‌شود؟',
        a: 'نسخهٔ ۵.۰ درگیری‌های پشت اسموک فعال (شعاع ۱۴۴ واحد)، کورشدگی کامل (بیش از ۱.۲ ثانیه)، اختلاف ارتفاع طبقات در Nuke/Train/Vertigo و زاویهٔ دید خارج از مخروط را حذف می‌کند، زاویهٔ دقیق ±۱۸°/±۱۲° در ۳ تیک پیوسته را می‌سنجد و سطح اطمینان ttd_confidence را شفاف نشان می‌دهد.',
      },
      {
        q: 'تفاوت Time to First Shot و Time to Damage چیست؟',
        a: 'شاخص Time to First Shot زمان از آغاز دید تمیز تا شلیک اولین گلوله را می‌سنجد، در حالی که TTD زمان تا ثبت اولین دمیج را اندازه می‌گیرد تا سرعت تصمیم‌گیری از دقت تیر اول تفکیک شود.',
      },
      {
        q: 'Counter-Strafing، پیش‌نشانه، کنترل رگبار و Hitbox بدن چطور محاسبه می‌شوند؟',
        a: 'در لحظهٔ شلیک سرعت افقی بازیکن (توقف زیر ۳۴٪ سرعت مجاز سلاح)، خطای زاویهٔ نشانگر تا سر حریف بر حسب درجه، تسلط روی الگوهای رگبار و توزیع اصابت روی ۷ ناحیهٔ بدن در نقشهٔ گرافیکی Hitbox SVG استخراج می‌شود.',
      },
      {
        q: 'اگر یک مسابقه TTD قابل‌اتکا نداشته باشد یا دموی قدیمی باشد چه می‌شود؟',
        a: 'در صورت ناموجود بودن TTD یا در دموهای قدیمی، وزن‌های محاسبهٔ aim_rating به‌صورت خودکار بازنرمال می‌شوند و مقدار TTD صریحاً null می‌ماند تا هرگز با عدد صفر گزارش غلط تولید نشود.',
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
    replayHref: '/cs2-2d-replay',
    radarHref: '/cs2-radar-heatmap',
    aimHref: '/cs2-aim-mechanics',
    coachHref: '/cs2-ai-coach',
    benchHref: '/cs2-rank-benchmarks',
    aboutHref: '/about',
    privacyHref: '/privacy',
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
    footerTagline: 'Deterministic CS2 demo analytics, 64Hz 2D replays & agentic AI coaching.',
    footerColProduct: 'Product',
    footerLiveSample: 'Live Sample',
    footerDemoAnalyzer: 'Demo Analyzer',
    footerReplay: '64Hz 2D Replay',
    footerRadar: '2D Radar Heatmap',
    footerAim: 'Aim Mechanics & Hitbox',
    footerCoach: 'Interactive AI Coach',
    footerBench: 'Rank Benchmarks',
    footerColCommunity: 'Community & Help',
    footerShowcase: '5v5 Showcase',
    footerAbout: 'About',
    footerPrivacy: 'Privacy Policy',
    footerColAccount: 'Account',
    footerSignIn: 'Sign in with Google',
    footerUpload: 'Upload Demo',
    footerAdmin: 'Admin',
    footerBottomNote: 'User-owned Google Drive storage · Built for Premier, FACEIT & ESEA',
  },
  fa: {
    locale: 'fa',
    dir: 'rtl',
    homeHref: '/fa',
    featuresHref: '/fa#features',
    privacyAnchorHref: '/fa#data-privacy',
    demoAnalyzerHref: '/fa/cs2-demo-analyzer',
    replayHref: '/fa/cs2-2d-replay',
    radarHref: '/fa/cs2-radar-heatmap',
    aimHref: '/fa/cs2-aim-mechanics',
    coachHref: '/fa/cs2-ai-coach',
    benchHref: '/fa/cs2-rank-benchmarks',
    aboutHref: '/fa/about',
    privacyHref: '/fa/privacy',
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
    footerTagline: 'تحلیل دقیق دموی CS2، ریپلی ۶۴ تیک و مربی هوشمند تعاملی روی درایو شما.',
    footerColProduct: 'محصول',
    footerLiveSample: 'نمونهٔ زنده',
    footerDemoAnalyzer: 'تحلیلگر دمو',
    footerReplay: 'ریپلی ۲بعدی ۶۴ تیک',
    footerRadar: 'رادار ۲بعدی نقاط داغ',
    footerAim: 'مکانیک ایم و Hitbox',
    footerCoach: 'مربی هوشمند تعاملی',
    footerBench: 'معیارهای رنک',
    footerColCommunity: 'جامعه و راهنما',
    footerShowcase: 'ویترین ۵v۵',
    footerAbout: 'دربارهٔ برنامه',
    footerPrivacy: 'حریم خصوصی',
    footerColAccount: 'حساب کاربری',
    footerSignIn: 'ورود با گوگل',
    footerUpload: 'آپلود دمو',
    footerAdmin: 'پنل مدیریت',
    footerBottomNote: 'ذخیره‌سازی خصوصی روی Google Drive · مناسب Premier، FACEIT و ESEA',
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
      src: '/assets/seo/v5-rating-swing-preview.webp',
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
          href: '/cs2-2d-replay',
          title: 'Watch 64Hz 2D Round Replay →',
          desc: 'Inspect gunfights at 64Hz with FOV cones, ghost paths, and Turning Points.',
        },
        {
          href: '/cs2-aim-mechanics',
          title: 'Calibrated Aim & Hitbox Specs →',
          desc: 'See how occlusion-aware TTD, counter-strafing, and crosshair angles work.',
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
          href: '/fa/cs2-2d-replay',
          title: 'پخش ریپلی ۲بعدی ۶۴ تیک ←',
          desc: 'مشاهدهٔ درگیری‌ها با دقت ۶۴ تیک، مخروط دید و مقایسهٔ مسیر شبح.',
        },
        {
          href: '/fa/cs2-aim-mechanics',
          title: 'جزئیات مکانیک ایم و Hitbox ←',
          desc: 'نحوهٔ کالیبراسیون TTD، توقف حرکت و خطای زاویهٔ نشانگر در دموها.',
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
          href: '/cs2-2d-replay',
          title: 'Adaptive 64Hz 2D Replay →',
          desc: 'Stream compressed MMR1 replays with FOV cones, 40s C4 clock & Ghost Paths.',
        },
        {
          href: '/cs2-ai-coach',
          title: 'Ask AI Coach About Map Zones →',
          desc: 'Turn hotspot callouts into radar jumps, Strat Board sketches & drills.',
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
          href: '/fa/cs2-2d-replay',
          title: 'پخش ۲بعدی تطبیقی ۶۴ تیک ←',
          desc: 'مشاهدهٔ مخروط دید، تایمر ۴۰ ثانیه‌ای بمب و مقایسهٔ مسیر شبح در مرورگر.',
        },
        {
          href: '/fa/cs2-ai-coach',
          title: 'پرسش مستقیم از مربی روی منطقه ←',
          desc: 'تبدیل نقاط داغ مپ به پرش مستقیم رادار، تخته تاکتیک و تمرین هفتگی.',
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
          href: '/cs2-aim-mechanics',
          title: 'Calibrated Aim & TTD Mechanics →',
          desc: 'Check occlusion-aware TTD confidence, Counter-Strafing % & Hitbox SVG.',
        },
        {
          href: '/cs2-ai-coach',
          title: 'Agentic AI Coach & Goal Engine →',
          desc: 'Convert rank gaps into Next-Match Goals and weekly training checklists.',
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
          href: '/fa/cs2-ai-coach',
          title: 'مربی هوشمند تعاملی و تخته تاکتیک ←',
          desc: 'تبدیل شکاف‌های رنکی و اشتباهات به برنامهٔ تمرین هفتگی و دیاگرام تاکتیک.',
        },
      ],
    },
  },
  'cs2-2d-replay': {
    paths: { en: '/cs2-2d-replay', fa: '/fa/cs2-2d-replay' },
    heroImage: {
      src: '/assets/seo/v5-replay-64hz-preview.webp',
      w: 1120,
      h: 840,
      frameClass: 'hero-frame--4x3',
    },
    en: {
      crumb: '2D Round Replay (64Hz)',
      heroEyebrow: 'ADAPTIVE 64HZ 2D REPLAY · REPLAY.BIN.GZ · GHOST PATH',
      heroH1: 'Watch Every CS2 Fight at 64Hz Inside Your Browser.',
      heroLead:
        'Stream compressed MMR1 binary replays (replay.bin.gz) right in the browser with full 64Hz precision during engagements, live FOV vision cones, utility arcs, 40s C4 timers, and Ghost Path overlays contrasting won and lost rounds.',
      heroImgAlt:
        'Adaptive 64Hz 2D CS2 round replay showing FOV cones, active smokes, molotov zones, ghost path comparison, and combat burst timeline',
      techEyebrow: 'ADAPTIVE TICKRATE ENGINE',
      techH2: 'Crisp Combat Fidelity Inside Tiny Drive Files',
      cards: [
        {
          num: '01',
          title: 'Adaptive 64Hz Combat Bursts',
          desc: 'Records crisp 64Hz (1-tick) snapshots ±1.0s around close shots, hits, kills, bomb plants, and flashes while compressing calm rotations to 8Hz and freeze phases to 2Hz.',
          meta: 'replay.bin.gz · MMR1 Codec',
        },
        {
          num: '02',
          title: 'Ghost Path & Win-Prob Sparkline',
          desc: 'Overlay a dashed Ghost Path from any won round onto a lost round on the same side and track the Win-Probability Swing curve directly above the scrub bar.',
          meta: 'DecompressionStream · LRU(2)',
        },
        {
          num: '03',
          title: '9 Maps, Decks & Turning Points',
          desc: 'Inspect Upper and Lower floors on Nuke, Train, and Vertigo cleanly with live killfeed, 40s C4 clock, and one-click Turning Point jumps from Match Summary or AI Coach.',
          meta: 'Zero AI Quota · Mobile Touch',
        },
      ],
      specEyebrow: 'BINARY REPLAY TELEMETRY SPEC',
      specH2: 'Adaptive Sampling Cadence & Browser Playback Architecture',
      specHeaders: ['Replay Layer', 'Sampling / Binary Specification', 'Client & Storage Benefit'],
      specRows: [
        ['Combat Burst Window', '64Hz (every tick) ±1.0s around close shots, damage, kills, C4 & blinds', 'Zero skipped strafes or duel micro-steps'],
        ['Utility & Rotation Phases', '16–32Hz active grenade arcs · 8Hz rotations · 2Hz freeze & end', 'Cuts deep.json below 1.5 MB target'],
        ['MMR1 Binary Asset', '32-byte header + delta-varint quantized dx/dy/dz/yaw/pitch (replay.bin.gz)', '0.25u precision · Fast gzip stream'],
        ['In-Browser Decoder', 'Native DecompressionStream("gzip") with legacy v4.0 fallback & LRU(2)', 'Sub-second load · Bounded RAM'],
        ['Tactical HUD Overlays', '10 FOV cones, smokes, molotovs, flashes, 40s C4 timer, Ghost Path', 'Interactive 0.5x–4x scrubber'],
        ['Cross-Workspace Navigation', 'Click Swing bars, Turning Points, or AI Coach action links to seek', 'Personal Drive CS2 Data only'],
      ],
      related: [
        {
          href: '/',
          title: '← Back to MatchMind CS2 Overview',
          desc: 'Review the full telemetry stack, daily quota breakdown, and BYOK security.',
        },
        {
          href: '/sample',
          title: 'Play Live 2D Replay Sample →',
          desc: 'Scrub rounds, toggle FOV/utility overlays, and inspect heatmaps with zero sign-in.',
        },
        {
          href: '/cs2-radar-heatmap',
          title: '9-Map Radar & 111 Callouts →',
          desc: 'See exact vertical deck z-thresholds across Mirage, Inferno, Nuke, Train, and more.',
        },
        {
          href: '/cs2-ai-coach',
          title: 'Agentic AI Coach & Radar Jumps →',
          desc: 'Let the AI Coach highlight a mistake and jump straight to its 2D replay timestamp.',
        },
      ],
    },
    fa: {
      crumb: 'ریپلی ۲بعدی ۶۴ تیک',
      heroEyebrow: 'ریپلی تطبیقی ۶۴ تیک · فایل REPLAY.BIN.GZ · مسیر شبح',
      heroH1: 'تمام درگیری‌های CS2 را با دقت ۶۴ تیک در مرورگر تماشا کنید.',
      heroLead:
        'فایل باینری فشردهٔ MMR1 را مستقیماً در مرورگر باز کنید تا لحظات درگیری را با نرخ کامل ۶۴ تیک، مخروط دید بازیکنان، مسیر اسموک و مولوتف، تایمر ۴۰ ثانیه‌ای بمب و مقایسهٔ مسیر شبح (Ghost Path) بررسی نمایید.',
      heroImgAlt:
        'پخش متحرک ۲بعدی ۶۴ تیک راند CS2 همراه مخروط دید، اسموک و مولوتف فعال، مقایسه مسیر شبح و تایم‌لاین درگیری',
      techEyebrow: 'موتور نمونه‌برداری تطبیقی',
      techH2: 'دقت کامل درگیری‌ها در کنار حجم فوق‌العاده سبک',
      cards: [
        {
          num: '۰۱',
          title: 'نرخ ۶۴Hz در درگیری‌های داغ',
          desc: 'ثبت تمام تیک‌های ۶۴Hz در بازهٔ ±۱ ثانیه پیرامون شلیک نزدیک، دمیج، کیل، بمب و فلش با کاهش نرخ به ۸Hz در جابه‌جایی آرام و ۲Hz در فریز.',
          meta: 'replay.bin.gz · فرمت MMR1',
        },
        {
          num: '۰۲',
          title: 'مسیر شبح و منحنی احتمال برد',
          desc: 'نمایش خط نقطه‌چین مسیر راند برده روی راند باخته در همان مپ و ساید به‌همراه خط کوچک نوسان احتمال برد درست بالای نوار زمان.',
          meta: 'DecompressionStream · کش ۲ مسابقه‌ای',
        },
        {
          num: '۰۳',
          title: '۹ مپ، تفکیک طبقات و نقاط عطف',
          desc: 'جداسازی طبقات بالا و پایین در Nuke، Train و Vertigo همراه کیل‌فید زنده، تایمر ۴۰ ثانیه‌ای بمب و پرش فوری از نمودار Swing یا مربی هوشمند.',
          meta: '۰ مصرف سهمیه AI · لمس موبایل',
        },
      ],
      specEyebrow: 'مشخصات فنی کدک باینری و پخش',
      specH2: 'نرخ نمونه‌برداری تطبیقی و معماری پخش در مرورگر',
      specHeaders: ['لایهٔ ریپلی', 'جزئیات نمونه‌برداری / فرمت باینری', 'مزیت سرعت و حافظه'],
      specRows: [
        ['پنجرهٔ درگیری داغ', '۶۴Hz (تمام تیک‌ها) در ±۱.۰ ثانیه پیرامون شلیک، آسیب، کیل، C4 و فلش', 'ثبت کامل Counter-Strafe و دوئل'],
        ['پرواز نارنجک و چرخش', '۱۶–۳۲Hz در مسیر نارنجک · ۸Hz در روتیشن آرام · ۲Hz در فریز', 'کاهش حجم deep.json به زیر ۱.۵ مگابایت'],
        ['فایل باینری MMR1', 'هدر ۳۲ بایتی + کدگذاری دلتای varint روی dx/dy/dz/yaw/pitch', 'دقت ۰.۲۵ واحد · فشرده‌سازی gzip'],
        ['دیکدر بومی مرورگر', 'بازگشایی بومی DecompressionStream + سازگاری دموهای v4.0 + کش LRU(2)', 'بارگذاری زیر ۱ ثانیه · کنترل RAM'],
        ['لایه‌های تاکتیکی HUD', 'مخروط دید ۱۰ بازیکن، اسموک/مولوتف/فلش، تایمر ۴۰ ثانیه بمب، مسیر شبح', 'کنترل پخش ۰.۵x تا ۴x'],
        ['پرش مستقیم بین‌بخش‌ها', 'پرش مستقیم از نمودار Swing، نقاط عطف و کارت اکشن مربی به زمان دقیق', 'ذخیرهٔ انحصاری در CS2 Data شخصی'],
      ],
      related: [
        {
          href: '/fa',
          title: 'بازگشت به صفحهٔ اصلی MatchMind CS2 ←',
          desc: 'مرور کلی قابلیت‌های نسل ۵، سهمیهٔ روزانه و امنیت Google Drive.',
        },
        {
          href: '/sample',
          title: 'تجربهٔ ریپلی ۲بعدی روی نمونهٔ زنده ←',
          desc: 'جابه‌جایی راندها و مشاهدهٔ رادار تعاملی بدون نیاز به ورود.',
        },
        {
          href: '/fa/cs2-radar-heatmap',
          title: 'فهرست ۹ مپ و ۱۱۱ منطقهٔ رادار ←',
          desc: 'مشاهدهٔ آستانهٔ طبقات بالا و پایین و بانک لاین‌آپ نارنجک.',
        },
        {
          href: '/fa/cs2-ai-coach',
          title: 'مربی هوشمند تعاملی و پرش روی رادار ←',
          desc: 'ببینید چطور مربی خطای راند را مستقیم روی ثانیهٔ دقیق ریپلی نشان می‌دهد.',
        },
      ],
    },
  },
  'cs2-ai-coach': {
    paths: { en: '/cs2-ai-coach', fa: '/fa/cs2-ai-coach' },
    heroImage: {
      src: '/assets/seo/v5-agentic-coach-preview.webp',
      w: 1120,
      h: 700,
      frameClass: '',
    },
    en: {
      crumb: 'Interactive AI Coach',
      heroEyebrow: 'AGENTIC AI COACH · ALLOWLISTED TOOLS · ZERO-HALLUCINATION',
      heroH1: 'An Interactive CS2 Coach That Acts Inside Your Workspace.',
      heroLead:
        'Connect calibrated match telemetry, Mistake Finder triggers, and rank-adjusted goals to an Agentic AI Coach. Inspect proposed radar replay jumps, live Strat Board sketches, and weekly training plans — with zero changes saved until you click confirm.',
      heroImgAlt:
        'Agentic CS2 AI coach interface connecting conversation to radar replay jumps, strat board diagrams, and goal confirmation cards',
      techEyebrow: 'HUMAN-IN-THE-LOOP AGENCY',
      techH2: '6 Allowlisted Coach Tools Grounded in Verified Match Data',
      cards: [
        {
          num: '01',
          title: 'Radar & Mistake Deep Links',
          desc: 'Uses open_radar_replay, highlight_mistake_evidence, and compare_two_matches to link tactical answers directly to exact rounds, timestamps, and turning-point frames.',
          meta: 'Max 3 Tool Calls / Reply',
        },
        {
          num: '02',
          title: 'Strat Diagrams & Goal Cards',
          desc: 'Generates draw_strat_diagram previews directly onto the Strat Board and builds propose_goal + propose_practice_todos cards requiring explicit confirmation.',
          meta: '0 Auto-Writes Before Click',
        },
        {
          num: '03',
          title: 'Zero-Hallucination & AES-256-GCM BYOK',
          desc: 'Passes explicit ttd_confidence flags to avoid false reaction-speed claims, runs strictly on personal CS2 Data, and supports unlimited BYOK coaching encrypted via AES-256-GCM.',
          meta: 'Personal & 5v5 Isolated',
        },
      ],
      specEyebrow: 'ALLOWLISTED ACTION ENGINE SPEC',
      specH2: 'Coach Function-Calling Registry, Guardrails & Quota Model',
      specHeaders: ['Allowed Coach Tool', 'Workspace Behavior & Validation', 'Write / Confirmation Rule'],
      specRows: [
        ['open_radar_replay', 'Jumps directly to validated matchId, roundNumber, and replay timestamp', 'Read-only navigation'],
        ['highlight_mistake_evidence', 'Points directly to Mistake Finder rule evidence & affected rounds', 'Read-only citation'],
        ['compare_two_matches', 'Compares calibrated Rating, Swing, TTD confidence & side splits across 2 demos', 'Read-only comparison'],
        ['draw_strat_diagram', 'Validates [0..1024] arrows, smokes, flashes & tokens before Strat Board preview', 'Saves to strats.json on click'],
        ['propose_goal', 'Proposes measurable rank-aligned target metric for your Next-Match Goal card', 'Saves to Firestore on click'],
        ['propose_practice_todos', 'Builds selectable weekly drills from top mistakes & weakest aim telemetry', 'Adds checked tasks on click'],
      ],
      related: [
        {
          href: '/',
          title: '← Back to MatchMind CS2 Overview',
          desc: 'See how the Agentic Coach connects to 64Hz replay, Swing charts, and Vault security.',
        },
        {
          href: '/sample',
          title: 'Inspect Sample AI Coach Takeaways →',
          desc: 'Read structured post-match coaching breakdowns on a live de_mirage replay.',
        },
        {
          href: '/cs2-aim-mechanics',
          title: 'Aim Mechanics & TTD Confidence →',
          desc: 'Understand how calibrated aim metrics keep AI coaching honest and accurate.',
        },
        {
          href: '/cs2-rank-benchmarks',
          title: '7-Tier Premier & FACEIT Benchmarks →',
          desc: 'See the exact role-adjusted targets used when proposing your Next-Match Goals.',
        },
      ],
    },
    fa: {
      crumb: 'مربی هوشمند تعاملی',
      heroEyebrow: 'مربی هوشمند عاملی · ۶ ابزار لیست سفید · ضدتوهم آماری',
      heroH1: 'مربی هوشمندی که مستقیماً داخل فضای کار شما اقدام می‌سازد.',
      heroLead:
        'آمار دقیق دموها، خطاهای ۸گانهٔ راندها و اهداف رنکی شما به یک مربی عاملی متصل می‌شوند؛ مربی لحظهٔ دقیق رادار را باز می‌کند، پیش‌نمایش تاکتیک را روی تخته رسم می‌کند و برنامهٔ تمرین هفتگی می‌سازد — و تا تأیید شما هیچ تغییری ذخیره نمی‌شود.',
      heroImgAlt:
        'مربی هوشمند تعاملی CS2 متصل به پرش مستقیم روی رادار، رسم استراتژی روی تخته تاکتیک و کارت تأیید هدف',
      techEyebrow: 'اقدام‌های کنترل‌شده با تأیید کاربر',
      techH2: '۶ ابزار لیست‌سفیدشده متکی بر آمار واقعی مسابقه‌ها',
      cards: [
        {
          num: '۰۱',
          title: 'پرش مستقیم رادار و مقایسهٔ دموها',
          desc: 'ابزارهای open_radar_replay، highlight_mistake_evidence و compare_two_matches پاسخ متنی مربی را به راند، ثانیه و خطای واقعی متصل می‌کنند.',
          meta: 'حداکثر ۳ ابزار در هر پاسخ',
        },
        {
          num: '۰۲',
          title: 'رسم استراتژی و کارت تأیید هدف',
          desc: 'ابزارهای draw_strat_diagram، propose_goal و propose_practice_todos تنها پس از کلیک صریح شما استراتژی، هدف یا تسک تمرین را ذخیره می‌کنند.',
          meta: 'صفر نوشتن خودکار بدون تأیید',
        },
        {
          num: '۰۳',
          title: 'ضدتوهم آماری و کلید شخصی BYOK',
          desc: 'سطح اطمینان ttd_confidence به مربی تزریق می‌شود، داده‌های کلاب ۵v۵ کاملاً ایزوله‌اند و کلید شخصی Gemini با AES-256-GCM محافظت می‌شود.',
          meta: 'فضای شخصی کاملاً ایزوله',
        },
      ],
      specEyebrow: 'رجیستری لیست سفید موتور مربی',
      specH2: '۶ ابزار مجاز مربی، اعتبارسنجی مختصات و قانون تأیید دستی',
      specHeaders: ['نام ابزار مجاز', 'عملکرد و اعتبارسنجی در محیط کار', 'قانون ذخیره و تأیید'],
      specRows: [
        ['open_radar_replay', 'پرش مستقیم به شناسهٔ مچ، شمارهٔ راند و ثانیهٔ دقیق روی پخش ۲بعدی', 'ناوبری فقط‌خواندنی'],
        ['highlight_mistake_evidence', 'نمایش سند دقیق راندهای دچار خطا از موتور ۸دستهٔ Mistake Finder', 'استناد فقط‌خواندنی'],
        ['compare_two_matches', 'مقایسهٔ عددی ریتینگ، Swing، اطمینان TTD و تفکیک CT/T بین دو دمو', 'مقایسهٔ فقط‌خواندنی'],
        ['draw_strat_diagram', 'اعتبارسنجی مختصات [0..1024] فلش، اسموک، فلش‌بنگ و بازیکن در پیش‌نمایش تخته', 'ذخیره در strats.json با کلیک شما'],
        ['propose_goal', 'پیشنهاد هدف عددی قابل‌اندازه‌گیری هم‌تراز با رنک برای بازی بعدی', 'ثبت در Firestore با کلیک شما'],
        ['propose_practice_todos', 'تولید چک‌لیست تمرین هفتگی از ۳ خطای پرتکرار و ضعیف‌ترین شاخص ایم', 'افزودن به To-Do با کلیک شما'],
      ],
      related: [
        {
          href: '/fa',
          title: 'بازگشت به صفحهٔ اصلی MatchMind CS2 ←',
          desc: 'آشنایی با ریتینگ شفاف، ریپلی ۶۴ تیک، همگام‌سازی خودکار و امنیت.',
        },
        {
          href: '/sample',
          title: 'مشاهدهٔ نمونهٔ تحلیل مربی روی Mirage ←',
          desc: 'بررسی نمونهٔ خروجی تحلیل مربی روی یک مسابقه کامل بدون نیاز به ورود.',
        },
        {
          href: '/fa/cs2-aim-mechanics',
          title: 'مکانیک ایم کالیبره‌شده و اطمینان TTD ←',
          desc: 'چطور برچسب اطمینان TTD مانع نتیجه‌گیری نادرست مربی هوشمند می‌شود.',
        },
        {
          href: '/fa/cs2-rank-benchmarks',
          title: 'جدول معیارهای رنک Premier و FACEIT ←',
          desc: 'مشاهدهٔ اعداد هدف ۷ سطحی که مربی هنگام پیشنهاد هدف بازی بعدی استفاده می‌کند.',
        },
      ],
    },
  },
  'cs2-aim-mechanics': {
    paths: { en: '/cs2-aim-mechanics', fa: '/fa/cs2-aim-mechanics' },
    heroImage: {
      src: '/assets/seo/v5-aim-hitbox-preview.webp',
      w: 1040,
      h: 780,
      frameClass: 'hero-frame--4x3',
    },
    en: {
      crumb: 'Aim Mechanics & Hitbox',
      heroEyebrow: 'CALIBRATED AIM DIAGNOSTICS · OCCLUSION TTD · HITBOX SVG',
      heroH1: 'Measure Real Counter-Strafing, TTD & Body Hitboxes.',
      heroLead:
        'Go far deeper than raw HS%. MatchMind v5.0 removes smoke, blind, and multi-floor sightline noise to calibrate Time to Damage (TTD) without spotted_by, pairs it with Time to First Shot, Counter-Strafing %, Crosshair Placement°, Spray Control, and an interactive 7-zone Hitbox SVG.',
      heroImgAlt:
        'Holographic CS2 aim mechanics visual with body hitbox heat zones, crosshair placement arc, and counter-strafe curve',
      techEyebrow: 'BALLISTIC TICK CALIBRATION',
      techH2: 'Built to Stay Honest Under Smoke, Flash & Vertical Maps',
      cards: [
        {
          num: '01',
          title: 'Occlusion-Aware TTD & Confidence',
          desc: 'Filters active smokes (~144u radius), full flashes (>=1.2s), multi-deck |Δz| > 130u gaps, and off-angle wallbangs before labeling ttd_confidence (high / medium / low / unavailable).',
          meta: 'calibrated_v5 · Null-Safe',
        },
        {
          num: '02',
          title: 'TTFS, Counter-Strafe & Crosshair°',
          desc: 'Separates Time to First Shot (trigger reaction) from Time to Damage, checks <34% weapon-speed movement at shot ticks, and scores pitch/yaw angular error.',
          meta: '±18° / ±12° 3-Tick Cone',
        },
        {
          num: '03',
          title: '7-Zone Hitbox SVG & Aim Rating',
          desc: 'Maps bullets across Head, Chest, Stomach, Arms, and Legs interactively while dynamically renormalizing aim_rating weights whenever TTD is null.',
          meta: '0 AI Quota · Weekly Drills',
        },
      ],
      specEyebrow: 'AIM & CALIBRATION SPECIFICATION',
      specH2: 'Calibrated Aim Mechanics, Filters & Weighting Safeguards',
      specHeaders: ['Metric / Guard', 'Deterministic Calculation & Occlusion Filter', 'Honesty / Polarity Rule'],
      specRows: [
        ['Time to Damage (TTD)', 'Verified 3-tick sightline latency minus smoke (~144u), >=1.2s flash & |Δz|>130u', 'Lower is better · Confidence badge'],
        ['Time to First Shot (TTFS)', 'Milliseconds from verified line-of-sight onset to initial weapon discharge', 'Separates reaction from bullet hit'],
        ['Counter-Strafing %', 'Share of rifle/pistol duel shots fired below 34% max weapon movement speed', 'Higher is better · Movement check'],
        ['Crosshair Placement (°)', 'Mean angular offset between aim vector and opponent head position at contact', 'Lower is better · Role tracked'],
        ['7-Zone Hitbox & Spray', 'Hit distribution across Head/Chest/Stomach/L-R Arms/Legs + multi-shot burst control', 'Interactive SVG breakdown'],
        ['Aim Rating (0–100)', 'Weighted composite that dynamically renormalizes remaining metrics when TTD is null', 'Never substitutes 0 for null'],
      ],
      related: [
        {
          href: '/',
          title: '← Back to MatchMind CS2 Overview',
          desc: 'Return to the overview for MatchMind Rating, Swing, and private Drive storage.',
        },
        {
          href: '/cs2-demo-analyzer',
          title: 'CS2 .dem Parser Pipeline →',
          desc: 'Upload Premier, FACEIT, or ESEA demos for unlimited deterministic aim diagnostics.',
        },
        {
          href: '/cs2-rank-benchmarks',
          title: 'Rank Benchmark Aim Targets →',
          desc: 'Compare your TTD, Counter-Strafing %, and Crosshair Placement against 7 tiers.',
        },
        {
          href: '/cs2-ai-coach',
          title: 'Turn Weak Aim Metrics into Drills →',
          desc: 'Generate a weekly training routine directly from your worst calibrated aim stats.',
        },
      ],
    },
    fa: {
      crumb: 'مکانیک ایم و Hitbox',
      heroEyebrow: 'عیب‌یابی کالیبره‌شدهٔ ایم · TTD بدون توهم · HITBOX بدن',
      heroH1: 'سرعت واکنش TTD، توقف حرکت و Hitbox واقعی بدن را بسنجید.',
      heroLead:
        'فراتر از درصد هدشات ساده بروید. موتور v5.0 درگیری‌های پشت اسموک، کورشدگی فلش و اختلاف طبقه را حذف می‌کند تا Time to Damage واقعی با برچسب اطمینان شفاف، Time to First Shot، درصد Counter-Strafing، خطای زاویهٔ نشانگر، کنترل رگبار و Hitbox تعاملی استخراج شود.',
      heroImgAlt:
        'تصویر گرافیکی مکانیک ایم CS2 شامل نقشه حرارتی Hitbox بدن، کمان پیش‌نشانه و نمودار توقف حرکت',
      techEyebrow: 'کالیبراسیون تیک‌های بالستیک',
      techH2: 'دقت صادقانه در حضور اسموک، فلش و مپ‌های چندطبقه',
      cards: [
        {
          num: '۰۱',
          title: 'فیلتر انسداد اسموک، فلش و ارتفاع',
          desc: 'رد کردن درگیری‌های درون اسموک (شعاع ۱۴۴ واحد)، فلش کامل (>=۱.۲ ثانیه) و اختلاف طبقهٔ |Δz|>۱۳۰ پیش از ثبت برچسب اطمینان ttd_confidence.',
          meta: 'کالیبره‌شده v5 · null-Safe',
        },
        {
          num: '۰۲',
          title: 'TTFS، توقف حرکت و زاویهٔ نشانگر',
          desc: 'تفکیک زمان تا شلیک اول (TTFS) از زمان تا دمیج، سنجش سرعت افقی زیر ۳۴٪ در لحظهٔ شلیک و محاسبهٔ خطای زاویهٔ پیش‌نشانه بر حسب درجه.',
          meta: 'مخروط ۳تیکه ±۱۸° / ±۱۲°',
        },
        {
          num: '۰۳',
          title: 'Hitbox هفت‌ناحیه‌ای و Aim Rating',
          desc: 'نمایش تعاملی اصابت گلوله روی سر، سینه، شکم، دست‌ها و پاها همراه بازنرمال‌سازی خودکار وزن‌های aim_rating هنگام null بودن TTD.',
          meta: '۰ مصرف AI · تمرین هفتگی',
        },
      ],
      specEyebrow: 'مشخصات فنی مکانیک ایم و فیلترهای انسداد',
      specH2: 'شاخص‌های کالیبره‌شدهٔ ایم، فیلترهای دید و قانون صداقت آماری',
      specHeaders: ['شاخص / مکانیزم محافظ', 'نحوهٔ محاسبه و فیلتر دقیق انسداد', 'قطبیت و قانون صداقت'],
      specRows: [
        ['زمان تا دمیج (TTD)', 'تأخیر خط دید ۳تیکه پس از حذف اسموک (~۱۴۴)، فلش >=۱.۲s و اختلاف |Δz|>۱۳۰', 'کمتر بهتر است · برچسب اطمینان'],
        ['زمان تا شلیک اول (TTFS)', 'میلی‌ثانیه از شروع دید تمیز تا لحظهٔ شلیک اولین گلولهٔ دوئل', 'تفکیک واکنش از دقت تیر اول'],
        ['درصد Counter-Strafing', 'نسبت شلیک‌های دقیق هنگام سرعت افقی کمتر از ۳۴٪ سرعت مجاز سلاح', 'بیشتر بهتر است · بررسی سرعت'],
        ['خطای پیش‌نشانه (°)', 'میانگین فاصلهٔ زاویه‌ای نشانگر تا مختصات سر حریف پیش از درگیری', 'کمتر بهتر است · حساس به نقش'],
        ['Hitbox هفت‌ناحیه‌ای و رگبار', 'توزیع اصابت روی سر/سینه/شکم/دست‌ها/پاها + ثبات کنترل رگبار چندتیره', 'نقشهٔ تعاملی SVG بدن'],
        ['نمرهٔ کلی Aim (۰ تا ۱۰۰)', 'ترکیب وزنی که در نبود TTD معتبر، وزن باقی ستون‌ها را بازنرمال می‌کند', 'هرگز صفر جایگزین null نمی‌شود'],
      ],
      related: [
        {
          href: '/fa',
          title: 'بازگشت به صفحهٔ اصلی MatchMind CS2 ←',
          desc: 'مرور ریتینگ شفاف، نمودار Swing و ذخیره‌سازی خصوصی روی Google Drive.',
        },
        {
          href: '/fa/cs2-demo-analyzer',
          title: 'آشنایی با پایپ‌لاین تحلیل دمو ←',
          desc: 'نحوهٔ پارس فایل‌های .dem/.bz2 از Premier، FACEIT و ESEA با سهمیهٔ روزانه.',
        },
        {
          href: '/fa/cs2-rank-benchmarks',
          title: 'مقایسهٔ مکانیک ایم با ۷ سطح رنک ←',
          desc: 'مقایسهٔ TTD، توقف حرکت و پیش‌نشانه با استاندارد Premier و FACEIT.',
        },
        {
          href: '/fa/cs2-ai-coach',
          title: 'تبدیل ضعف ایم به برنامهٔ تمرین هفتگی ←',
          desc: 'ببینید مربی هوشمند چطور بر اساس آمار ایم شما تمرین هدفمند می‌سازد.',
        },
      ],
    },
  },
};

export const FEATURE_PAGE_HOWTO = {
  'cs2-demo-analyzer': {
    en: {
      name: 'How to Parse and Analyze a CS2 .dem Replay',
      description: 'Upload a .dem or .dem.bz2 match file to extract deterministic stats, MatchMind Rating, Win-Probability Swing, and private Drive archives.',
      steps: [
        { name: 'Sign in with Google Drive access', text: 'Authenticate once with limited drive.file permission so extracted match summaries and replay files stay inside your private CS2 Data folder.' },
        { name: 'Upload .dem or connect Auto-Sync', text: 'Drop an uncompressed .dem or compressed .dem.bz2 file from Premier, FACEIT, or ESEA, or enable encrypted Steam and FACEIT Auto-Sync.' },
        { name: 'Review calibrated telemetry and 64Hz replay', text: 'Inspect MatchMind Rating, Win-Probability Swing, Aim Mechanics, 8-category Mistake Finder triggers, and 64Hz 2D round replay.' },
      ],
    },
    fa: {
      name: 'نحوهٔ پارس و تحلیل فایل دموی CS2 در مرورگر',
      description: 'آپلود فایل .dem یا .dem.bz2 برای استخراج ریتینگ شفاف، نمودار Swing، مکانیک ایم و نگهداری خصوصی در Google Drive.',
      steps: [
        { name: 'ورود با Google و پوشهٔ خصوصی', text: 'با دسترسی محدود drive.file وارد شوید تا تمام گزارش‌ها، لاین‌آپ‌ها و ریپلی‌ها در پوشهٔ شخصی CS2 Data خودتان بمانند.' },
        { name: 'آپلود فایل یا اتصال همگام‌سازی خودکار', text: 'فایل .dem یا .dem.bz2 را آپلود کنید یا همگام‌سازی رمزنگاری‌شدهٔ Steam و FACEIT/ESEA را فعال نمایید.' },
        { name: 'بررسی ریتینگ، Swing و ریپلی ۶۴ تیک', text: 'ریتینگ MatchMind، نمودار احتمال برد، مکانیک ایم، یابندهٔ ۸دسته اشتباه و پخش ۲بعدی ۶۴ تیک راندها را بررسی کنید.' },
      ],
    },
  },
  'cs2-radar-heatmap': {
    en: {
      name: 'How to Inspect CS2 2D Radar Heatmaps & Callout Zones',
      description: 'Filter kills, deaths, bomb plants, and multi-deck layers across 9 CS2 maps and 111 callout zones.',
      steps: [
        { name: 'Select map and tactical layer filters', text: 'Choose any parsed match or live Mirage sample and filter kills, deaths, bomb plants, and active utility trajectories.' },
        { name: 'Switch Upper or Lower floor decks', text: 'Use dedicated vertical z-threshold toggles on Nuke, Train, and Vertigo so overlapping bombsites stay readable.' },
        { name: 'Ask the AI Coach about hot zones', text: 'Click any hotspot callout or Turning Point to send exact coordinates to the AI Coach or open the Strat Board.' },
      ],
    },
    fa: {
      name: 'نحوهٔ بررسی نقشهٔ حرارتی و مناطق رادار ۲بعدی CS2',
      description: 'فیلتر کیل‌ها، مرگ‌ها، پلنت بمب و تفکیک طبقات بالا و پایین روی ۹ مپ رقابتی و ۱۱۱ منطقه.',
      steps: [
        { name: 'انتخاب مپ و فیلتر رویدادها', text: 'مسابقهٔ تحلیل‌شده یا نمونهٔ زنده را باز کنید و لایهٔ کیل، مرگ، پلنت بمب یا مسیر یوتیلیتی را فعال نمایید.' },
        { name: 'تفکیک طبقهٔ بالا و پایین', text: 'در مپ‌های Nuke، Train و Vertigo کلید طبقه را تغییر دهید تا سایت‌های روی هم کاملاً خوانا شوند.' },
        { name: 'ارسال منطقه به مربی هوشمند یا تخته تاکتیک', text: 'با کلیک روی هر نقطهٔ داغ آمار همان منطقه را به مربی بفرستید یا روی تخته تاکتیک برنامهٔ راند بچینید.' },
      ],
    },
  },
  'cs2-rank-benchmarks': {
    en: {
      name: 'How to Benchmark Your CS2 Stats Against Premier & FACEIT Ranks',
      description: 'Compare 9 core stats and calibrated aim mechanics against 7 role-adjusted rank tiers.',
      steps: [
        { name: 'Choose your queue bracket and primary role', text: 'Set your Premier rating or FACEIT level alongside your role (Entry, AWPer, Support, Lurker, IGL, or Flex).' },
        { name: 'Inspect positive and lower-is-better metric gaps', text: 'Review role-adjusted deltas across ADR, K/D, KAST, early deaths, untraded deaths, clutch conversion, and TTD.' },
        { name: 'Lock one measurable Next-Match Goal', text: 'Track 5/10/20-match progression trends and confirm your highest-priority training drill or veto adjustment.' },
      ],
    },
    fa: {
      name: 'نحوهٔ مقایسهٔ آمار CS2 با معیار رنک Premier و FACEIT',
      description: 'سنجش ۹ شاخص اصلی و مکانیک ایم با ۷ سطح رقابتی بر اساس نقش واقعی بازیکن.',
      steps: [
        { name: 'تنظیم رنک و نقش اصلی در تنظیمات', text: 'امتیاز Premier یا سطح FACEIT و نقش خود (Entry، AWPer، Support، Lurker، IGL یا Flex) را مشخص کنید.' },
        { name: 'بررسی شکاف شاخص‌ها با رعایت قطبیت', text: 'اختلاف خود با میانگین هم‌رنک‌ها را در ADR، KAST، مرگ زودرس، مرگ بدون ترید و TTD مشاهده کنید.' },
        { name: 'تثبیت هدف بازی بعدی و روند پیشرفت', text: 'روند ۵/۱۰/۲۰ بازی را دنبال کنید و یک هدف قابل‌اندازه‌گیری برای مسابقه بعدی انتخاب نمایید.' },
      ],
    },
  },
  'cs2-2d-replay': {
    en: {
      name: 'How to Watch Adaptive 64Hz 2D CS2 Replays in Your Browser',
      description: 'Inspect combat bursts at 64Hz using compressed replay.bin.gz files, FOV cones, 40s bomb timers, and Ghost Path overlays.',
      steps: [
        { name: 'Open any parsed v5.0 match or Turning Point', text: 'Launch the radar replay from a match card, Win-Probability Swing bar, or AI Coach radar jump link.' },
        { name: 'Scrub 64Hz fights and watch tactical HUD overlays', text: 'Track player FOV vision cones, active smokes, molotov zones, killfeed, 40s C4 timer, and 64Hz combat burst indicators at 0.5x–4x speed.' },
        { name: 'Toggle Ghost Path comparison', text: 'Overlay the dashed route of a won round onto a lost round on the same side to spot timing leaks immediately.' },
      ],
    },
    fa: {
      name: 'نحوهٔ تماشای ریپلی ۲بعدی ۶۴ تیک CS2 در مرورگر',
      description: 'مشاهدهٔ درگیری‌های ۶۴ تیک با فایل replay.bin.gz، مخروط دید، تایمر بمب و مقایسهٔ مسیر شبح.',
      steps: [
        { name: 'باز کردن راند از کارت مسابقه یا نمودار Swing', text: 'از صفحهٔ مسابقه، میلهٔ نمودار احتمال برد یا لینک پرش مربی هوشمند وارد پخش ۲بعدی شوید.' },
        { name: 'بررسی درگیری‌های ۶۴Hz و لایه‌های تاکتیکی', text: 'مخروط دید، اسموک، مولوتف، کیل‌فید، تایمر ۴۰ ثانیه‌ای بمب و نشانگر ۶۴Hz را با سرعت ۰.۵x تا ۴x ببینید.' },
        { name: 'فعال‌سازی مقایسهٔ مسیر شبح (Ghost Path)', text: 'مسیر نقطه‌چین یک راند برده را روی راند باخته در همان ساید بیندازید تا خطای زمان‌بندی آشکار شود.' },
      ],
    },
  },
  'cs2-ai-coach': {
    en: {
      name: 'How to Use the Agentic CS2 AI Coach Safely',
      description: 'Ask data-backed tactical questions and confirm allowlisted radar jumps, Strat Board sketches, goals, and weekly drills.',
      steps: [
        { name: 'Ask about a round, map leak, or aim metric', text: 'Start from a match report, hotspot zone, or the Coach page using your calibrated match history and confidence flags.' },
        { name: 'Inspect allowlisted action proposals', text: 'Open direct 2D radar jump links or preview Strat Board diagrams, Next-Match Goal updates, and weekly drill checklists inline.' },
        { name: 'Confirm only the actions you want saved', text: 'Write actions never auto-apply; click confirm to persist approved strats in CS2 Data or goals and drills in Firestore.' },
      ],
    },
    fa: {
      name: 'نحوهٔ کار ایمن با مربی هوشمند تعاملی CS2',
      description: 'پرسش مبتنی بر داده‌های واقعی دمو و تأیید دستی پرش رادار، دیاگرام تاکتیک، هدف و تمرین هفتگی.',
      steps: [
        { name: 'پرسش دربارهٔ راند، منطقهٔ مپ یا مکانیک ایم', text: 'از صفحهٔ مربی یا روی هر منطقهٔ رادار سؤال خود را بپرسید تا بر اساس تاریخچهٔ واقعی و سطح اطمینان TTD پاسخ بگیرد.' },
        { name: 'بازبینی کارت‌های اقدام لیست‌سفیدشده', text: 'لینک پرش روی رادار، پیش‌نمایش دیاگرام روی تخته تاکتیک، پیشنهاد هدف یا چک‌لیست تمرین را بررسی کنید.' },
        { name: 'ذخیره تنها با کلیک صریح تأیید', text: 'هیچ داده یا استراتژی بدون تأیید شما ذخیره نمی‌شود؛ فقط گزینه‌های دلخواه خود را به Drive یا To-Do بفرستید.' },
      ],
    },
  },
  'cs2-aim-mechanics': {
    en: {
      name: 'How to Diagnose CS2 Aim Mechanics with Calibrated TTD & Hitboxes',
      description: 'Inspect occlusion-filtered Time to Damage, Time to First Shot, Counter-Strafing %, Crosshair Placement, and 7-zone Hitbox SVG maps.',
      steps: [
        { name: 'Parse your .dem or .dem.bz2 match replay', text: 'Extract ballistic shot ticks, horizontal movement speeds, angular offsets, and anatomical hit zones deterministically.' },
        { name: 'Check TTD confidence and separate TTFS from TTD', text: 'Read the explicit high/medium/low/unavailable confidence flag and compare first-shot reaction latency against damage delay.' },
        { name: 'Inspect the 7-zone Hitbox SVG and train weak pillars', text: 'Spot head/chest/stomach accuracy ratios and convert your lowest calibrated aim stat into a confirmed weekly drill.' },
      ],
    },
    fa: {
      name: 'نحوهٔ عیب‌یابی مکانیک ایم با TTD کالیبره‌شده و Hitbox',
      description: 'تحلیل زمان واکنش بدون خطای اسموک/ارتفاع، سرعت توقف حرکت، زاویهٔ نشانگر و نقشهٔ Hitbox هفت‌ناحیه‌ای.',
      steps: [
        { name: 'پارس فایل دمو و استخراج تیک‌های بالستیک', text: 'فایل .dem را آپلود کنید تا سرعت حرکت هنگام شلیک، خطای زاویه و نواحی برخورد گلوله محاسبه شود.' },
        { name: 'بررسی سطح اطمینان TTD و مقایسه با TTFS', text: 'برچسب اطمینان (بالا/متوسط/کم/ناموجود) را بررسی کنید و زمان تا شلیک اول را از زمان تا دمیج تفکیک نمایید.' },
        { name: 'تحلیل Hitbox بدن و ساخت برنامهٔ تمرین', text: 'نسبت اصابت سر و بالاتنه را روی تصویر Hitbox ببینید و ضعیف‌ترین شاخص را به تمرین هفتگی تبدیل کنید.' },
      ],
    },
  },
};

const FEATURE_SOFTWARE_APP_LISTS = {
  'cs2-demo-analyzer': {
    en: ['Source 2 PBDEMS2 .dem/.dem.bz2 validation', 'MatchMind Rating & Win-Probability Swing', 'Steam/FACEIT/ESEA Auto-Sync', 'Private Google Drive CS2 Data storage'],
    fa: ['اعتبارسنجی دموهای .dem و .dem.bz2', 'ریتینگ MatchMind و نمودار Swing', 'همگام‌سازی خودکار Steam/FACEIT/ESEA', 'ذخیره‌سازی خصوصی در Google Drive'],
  },
  'cs2-radar-heatmap': {
    en: ['9 Active Duty maps & 111 callout zones', 'Upper/Lower floor toggles for Nuke, Train & Vertigo', 'Bilingual grenade lineup bank with setpos/setang', 'Interactive Strat Board PNG/JSON export'],
    fa: ['پشتیبانی ۹ مپ و ۱۱۱ منطقه Callout', 'تفکیک طبقات بالا و پایین Nuke/Train/Vertigo', 'بانک لاین‌آپ نارنجک با دستور تمرینی', 'تخته تاکتیک با خروجی PNG و JSON'],
  },
  'cs2-rank-benchmarks': {
    en: ['7 Premier (<5k–30k+) & FACEIT (1–10) tiers', '6 role calibration modifiers', '9 core stats & 4 aim targets', '5/10/20-match progression trend charts'],
    fa: ['۷ سطح Premier و FACEIT', 'ضرایب تعدیل برای ۶ نقش بازی', '۹ شاخص کلیدی و ۴ متریک ایم', 'نمودار روند ۵/۱۰/۲۰ بازی'],
  },
  'cs2-2d-replay': {
    en: ['Adaptive 64Hz combat bursts in replay.bin.gz', 'In-browser native DecompressionStream decoding', 'FOV vision cones, smokes, molotovs & 40s C4 timer', 'Ghost Path overlay comparing won vs lost rounds'],
    fa: ['ریپلی تطبیقی ۶۴ تیک درون replay.bin.gz', 'بازگشایی بومی داخل مرورگر', 'مخروط دید، اسموک/مولوتف و تایمر ۴۰ ثانیه بمب', 'مقایسه مسیر شبح راند برده و باخته'],
  },
  'cs2-ai-coach': {
    en: ['6 allowlisted agentic coach function tools', 'Human-in-the-Loop confirmation before every save', 'Zero-Hallucination ttd_confidence context guards', 'Daily quota + AES-256-GCM encrypted BYOK'],
    fa: ['۶ ابزار لیست‌سفیدشده مربی تعاملی', 'تأیید صریح کاربر پیش از هر ذخیره', 'گارد ضدتوهم با ttd_confidence', 'سهمیه روزانه و کلید BYOK رمزنگاری‌شده'],
  },
  'cs2-aim-mechanics': {
    en: ['Occlusion-calibrated Time to Damage & TTFS', 'Explicit ttd_confidence transparency badge', 'Counter-Strafing %, Crosshair Placement & Spray Control', 'Interactive 7-zone Hitbox SVG body breakdown'],
    fa: ['TTD کالیبره‌شده و Time to First Shot', 'برچسب شفاف اطمینان ttd_confidence', 'درصد Counter-Strafing، پیش‌نشانه و رگبار', 'نقشه تعاملی Hitbox هفت‌ناحیه‌ای بدن'],
  },
};

export function getFeatureFaqItems(pageKey, locale = 'en') {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const entry = FEATURE_PAGE_FAQS[pageKey];
  return entry?.[loc] || [];
}

export function getFeatureHowTo(pageKey, locale = 'en') {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const entry = FEATURE_PAGE_HOWTO[pageKey];
  return entry?.[loc] || null;
}

export function getFeatureSoftwareAppSpec(pageKey, locale = 'en') {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const def = FEATURE_PAGE_CONTENT[pageKey];
  const copy = def?.[loc];
  const featureList = FEATURE_SOFTWARE_APP_LISTS[pageKey]?.[loc] || [];
  if (!copy) return null;
  return {
    name: `MatchMind CS2 – ${copy.crumb}`,
    description: copy.heroLead,
    featureList,
  };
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
    '{{REPLAY_HREF}}': s.replayHref,
    '{{RADAR_HREF}}': s.radarHref,
    '{{AIM_HREF}}': s.aimHref,
    '{{COACH_HREF}}': s.coachHref,
    '{{BENCH_HREF}}': s.benchHref,
    '{{ABOUT_HREF}}': s.aboutHref,
    '{{PRIVACY_HREF}}': s.privacyHref,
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
    '{{FOOTER_REPLAY}}': s.footerReplay,
    '{{FOOTER_RADAR}}': s.footerRadar,
    '{{FOOTER_AIM}}': s.footerAim,
    '{{FOOTER_COACH}}': s.footerCoach,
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
