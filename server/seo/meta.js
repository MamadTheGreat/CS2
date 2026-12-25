import { APP_URL } from '../config/env.js';

const SAFE_HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

export function escapeHtmlAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function normalizeBaseUrl(rawUrl) {
  const raw = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

export function resolveBaseUrl(reqOrBaseUrl = '') {
  if (typeof reqOrBaseUrl === 'string' && reqOrBaseUrl.trim()) {
    const direct = normalizeBaseUrl(reqOrBaseUrl);
    if (direct) return direct;
  }
  const envUrl = normalizeBaseUrl(process.env.APP_URL || APP_URL);
  if (envUrl) return envUrl;
  if (reqOrBaseUrl && typeof reqOrBaseUrl === 'object') {
    const rawProto = String(reqOrBaseUrl.headers?.['x-forwarded-proto'] || reqOrBaseUrl.protocol || 'http')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const proto = rawProto === 'https' ? 'https' : 'http';
    const rawHost = String(reqOrBaseUrl.headers?.['x-forwarded-host'] || reqOrBaseUrl.headers?.host || '')
      .split(',')[0]
      .trim();
    if (rawHost && SAFE_HOST_RE.test(rawHost)) {
      return `${proto}://${rawHost}`;
    }
  }
  return 'http://localhost:3000';
}

export const LANDING_FAQ_ITEMS = {
  en: [
    {
      q: 'Is MatchMind CS2 free?',
      a: 'Yes. Every account receives a daily free quota for Agentic AI coaching chats, deep analyses, and server demo parses, along with unlimited adaptive 64Hz 2D replays, MatchMind Rating & Swing charts, Mistake Finder, lineups, and JPEG share cards. Connecting your own Gemini API key (BYOK) removes daily AI limits.',
    },
    {
      q: 'How does adaptive 64Hz replay stay fast and small?',
      a: 'Our compressed binary replay format (replay.bin.gz) records crisp 64Hz ticks during gunfights and utility engagements while sampling quiet rotations cleanly, keeping file sizes small for Google Drive and decoding directly in your browser via native DecompressionStream.',
    },
    {
      q: 'How is MatchMind Rating calculated?',
      a: 'MatchMind Rating uses a transparent 1.00-centered weighted model combining Impact, Damage, Survival/KAST, Opening Duels, and Support — paired round-by-round with a deterministic Win-Probability Swing bar so key multi-kills, clutches, and plants receive verified credit.',
    },
    {
      q: 'What can the Agentic AI Coach do inside the app?',
      a: 'Beyond chat advice backed by real demo data, the Agentic Coach triggers strict allowlisted actions only after your explicit confirmation — jumping directly to the exact round and second on the 2D radar, previewing and saving Strat Board diagrams, and turning recurring mistakes into weekly training drills.',
    },
    {
      q: 'Which leagues and Auto-Sync providers are supported?',
      a: 'Connect encrypted Steam Match Sharing Codes, FACEIT Open API v4, and ESEA matches imported via FACEIT for automated match discovery. The unified ProviderAdapter registry is also ready for Renown, Gamers Club, and Esportal integrations.',
    },
    {
      q: 'How are my API keys and Drive files protected?',
      a: 'MatchMind CS2 requests only the restricted drive.file scope for your "CS2 Data" folder and keeps OAuth tokens in RAM only. BYOK Gemini keys and Steam sync codes are encrypted server-side with AES-256-GCM bound to your unique user ID, never stored in browser storage, and Red-Team tested.',
    },
    {
      q: 'Can I host MatchMind CS2 on my own server?',
      a: 'Yes. The runtime architecture relies on a minimal footprint of 4 core packages with an optional Redis queue adapter, native lbzip2/bzip2 decompression, and ready-to-deploy Dockerfile and docker-compose.yml configurations for self-hosting.',
    },
  ],
  fa: [
    {
      q: 'آیا MatchMind CS2 رایگان است؟',
      a: 'بله. هر حساب کاربری سهمیهٔ رایگان روزانه برای مربی هوشمند تعاملی، تحلیل عمیق و پردازش دمو در سرور دارد و دسترسی به ریپلی تطبیقی ۶۴ تیک، ریتینگ مسابقه، نمودار Swing، بانک لاین‌آپ و کارت اشتراک‌گذاری JPEG کاملاً نامحدود است. با ثبت کلید شخصی Gemini (BYOK) سقف روزانهٔ هوش مصنوعی برداشته می‌شود.',
    },
    {
      q: 'ریپلی ۶۴ تیک چطور هم دقیق و هم کم‌حجم می‌ماند؟',
      a: 'قالب باینری فشردهٔ replay.bin.gz لحظات درگیری و پرتاب نارنجک را با دقت کامل ۶۴ تیک و لحظات جابه‌جایی آرام را با نرخ بهینه ثبت می‌کند تا حجم فایل در Google Drive کم بماند و مستقیم در مرورگر با DecompressionStream باز شود.',
    },
    {
      q: 'ریتینگ شفاف مسابقه چطور محاسبه می‌شود؟',
      a: 'ریتینگ MatchMind یک مدل شفاف با محور میانگین 1.00 و ترکیب ۵ ستون تأثیر، دمیج، بقا/KAST، دوئل‌های آغازین و ساپورت است که راندبه‌راند کنار نمودار قطعی نوسان احتمال برد (Swing) نمایش داده می‌شود.',
    },
    {
      q: 'مربی هوشمند تعاملی چه کارهایی در برنامه انجام می‌دهد؟',
      a: 'مربی هوشمند علاوه‌بر پاسخ مستند به داده‌های دمو، صرفاً با تأیید صریح شما اقدامات واقعی در برنامه انجام می‌دهد: پرش مستقیم روی رادار به راند و ثانیهٔ دقیق، رسم پیش‌نمایش و ذخیرهٔ استراتژی روی تختهٔ تاکتیک و تبدیل اشتباهات تکراری به هدف و تمرین هفتگی.',
    },
    {
      q: 'کدام لیگ‌ها و سرویس‌های همگام‌سازی پشتیبانی می‌شوند؟',
      a: 'کدهای اشتراک‌گذاری استیم، FACEIT و مسابقات ESEA (از مسیر FACEIT) به‌صورت مستقیم پشتیبانی می‌شوند و معماری استاندارد آداپترها برای اتصال به Renown، Gamers Club و Esportal نیز آماده شده است.',
    },
    {
      q: 'امنیت کلیدهای API و فایل‌های Drive چطور تضمین می‌شود؟',
      a: 'برنامه فقط اسکوپ محدود drive.file را برای پوشهٔ «CS2 Data» می‌گیرد و توکن Drive صرفاً در RAM می‌ماند. کلیدهای BYOK و کد استیم سمت سرور با AES-256-GCM مقید به شناسهٔ شما رمزنگاری می‌شوند، در مرورگر ذخیره نمی‌گردند و از تست نفوذ Red-Team عبور کرده‌اند.',
    },
    {
      q: 'آیا می‌توان برنامه را روی سرور شخصی اجرا کرد؟',
      a: 'بله. معماری سبک پلتفرم فقط بر ۴ وابستگی اصلی استوار است و همراه رابط صف Redis، پشتیبانی lbzip2 و فایل‌های آمادهٔ Dockerfile و docker-compose.yml برای اجرای خودمیزبان روی سرور شخصی طراحی شده است.',
    },
  ],
};

export const SEO_PAGE_DEFS = {
  home: {
    paths: { en: '/', fa: '/fa' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'MatchMind CS2 | Demo Analyzer, 64Hz Replay & AI Coach',
      description: 'Analyze CS2 .dem replays with Match Rating, Win-Prob Swing, adaptive 64Hz 2D replay, calibrated Aim stats, Auto-Sync, and an interactive AI coach on Drive.',
      ogImageAlt: 'MatchMind CS2 v5 tactical banner highlighting 64Hz replay, Match Rating, Swing, and AI coaching',
    },
    fa: {
      title: 'MatchMind CS2 | آنالیز دمو، ریپلی ۶۴ تیک و مربی هوشمند',
      description: 'تحلیل دموهای .dem کانتر ۲ با ریتینگ مسابقه، نمودار Swing، ریپلی تطبیقی ۶۴ تیک، کالیبراسیون دقیق ایم، همگام‌سازی خودکار و مربی تعاملی روی Google Drive شما.',
      ogImageAlt: 'کارت معرفی MatchMind CS2 شامل آنالیز دمو، ریپلی ۶۴ تیک، نمودار Swing و مربی هوشمند',
    },
  },
  'cs2-demo-analyzer': {
    paths: { en: '/cs2-demo-analyzer', fa: '/fa/cs2-demo-analyzer' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'Free CS2 Demo Parser & Aim Mechanics – MatchMind CS2',
      description: 'Parse CS2 .dem and .dem.bz2 replays for Aim Rating, Hitbox breakdown, Mistake Finder, flash durations, economy splits, and Auto-Sync.',
      ogImageAlt: 'CS2 .dem and .dem.bz2 replay parser with Aim Rating, Hitbox, Mistake Finder, and economy splits',
    },
    fa: {
      title: 'تحلیلگر دمو CS2، مکانیک ایم و اشتباهات – MatchMind CS2',
      description: 'پارس فایل‌های .dem و .dem.bz2 برای محاسبه Aim Rating، Hitbox بدن، یابنده ۸دسته اشتباهات، مدت فلش، اکونومی، کلاچ و همگام‌سازی خودکار استیم و FACEIT.',
      ogImageAlt: 'تحلیلگر فایل دمو CS2 با آمار مکانیک ایم، Hitbox و یابنده اشتباهات',
    },
  },
  'cs2-radar-heatmap': {
    paths: { en: '/cs2-radar-heatmap', fa: '/fa/cs2-radar-heatmap' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'CS2 2D Replay, Radar Heatmap & Lineups – MatchMind CS2',
      description: 'Watch animated 2D round replays, heatmaps, grenade lineups, and strat boards across 9 CS2 maps with 111 callouts and deck toggles.',
      ogImageAlt: 'Interactive CS2 2D round replay, radar heatmap, and grenade lineup directory across 9 maps',
    },
    fa: {
      title: 'ریپلی ۲بعدی، رادار حرارتی و لاین‌آپ CS2 – MatchMind CS2',
      description: 'پخش متحرک ۶۰fps راندها، نقشه حرارتی، بانک لاین‌آپ نارنجک با دستور setpos/setang و تخته تاکتیک روی ۹ مپ رقابتی CS2 با ۱۱۱ منطقه callout.',
      ogImageAlt: 'رادار و ریپلی تعاملی ۲بعدی CS2 با لاین‌آپ نارنجک و تخته تاکتیک روی ۹ مپ',
    },
  },
  'cs2-rank-benchmarks': {
    paths: { en: '/cs2-rank-benchmarks', fa: '/fa/cs2-rank-benchmarks' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'CS2 Premier & FACEIT Rank Benchmarks – MatchMind CS2',
      description: 'Compare 9 core stats and Aim Mechanics against 7 Premier and FACEIT Level 1–10 tiers, track 5/10/20-match trends, and get veto advice.',
      ogImageAlt: 'CS2 Premier and FACEIT Level 1-10 rank benchmarks, Aim Mechanics, and trend charts',
    },
    fa: {
      title: 'مقایسه رنک Premier و FACEIT در CS2 – MatchMind CS2',
      description: 'مقایسه ۹ شاخص کلیدی و مکانیک‌های ایم با ۷ سطح Premier و FACEIT سطح ۱ تا ۱۰ بر اساس نقش، نمودار روند ۵/۱۰/۲۰ بازی و پیشنهاد پیک و بن مپ.',
      ogImageAlt: 'کارت‌های مقایسه آمار، مکانیک ایم و نمودار روند در رنک‌های Premier و FACEIT',
    },
  },
  'cs2-2d-replay': {
    paths: { en: '/cs2-2d-replay', fa: '/fa/cs2-2d-replay' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'CS2 2D Round Replay (Adaptive 64Hz) | MatchMind CS2',
      description: 'Watch CS2 rounds in your browser with adaptive 64Hz combat replay, FOV cones, smokes, C4 timer, ghost path comparisons, and Turning Point jumps.',
      ogImageAlt: 'Adaptive 64Hz CS2 2D round replay viewer with FOV cones, ghost paths, and utility arcs',
    },
    fa: {
      title: 'ریپلی ۲بعدی ۶۴ تیک CS2 در مرورگر | MatchMind CS2',
      description: 'پخش روان راندهای کانتر ۲ در مرورگر با دقت تطبیقی ۶۴ تیک در درگیری‌ها، مخروط دید، مسیر نارنجک، مقایسه مسیر شبح و پرش سریع به نقاط عطف.',
      ogImageAlt: 'پخش متحرک ۲بعدی ۶۴ تیک راندهای CS2 در مرورگر همراه مقایسه مسیر شبح',
    },
  },
  'cs2-ai-coach': {
    paths: { en: '/cs2-ai-coach', fa: '/fa/cs2-ai-coach' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'Interactive CS2 AI Coach & Strat Agent | MatchMind CS2',
      description: 'Chat with a zero-hallucination CS2 coach that jumps to exact radar moments, draws strat diagrams, builds weekly drills, and tracks your goals with BYOK.',
      ogImageAlt: 'Agentic CS2 AI coach jumping directly to radar ticks, strat diagrams, and training goals',
    },
    fa: {
      title: 'مربی هوشمند تعاملی CS2 و تخته تاکتیک | MatchMind CS2',
      description: 'گفت‌وگو با مربی هوشمند ضدتوهم CS2 که روی لحظه دقیق رادار می‌پرد، استراتژی رسم می‌کند، تمرین هفتگی می‌سازد و با کلید شخصی BYOK بدون سقف کار می‌کند.',
      ogImageAlt: 'مربی هوشمند تعاملی CS2 متصل به رادار، تخته تاکتیک و برنامه تمرین هفتگی',
    },
  },
  'cs2-aim-mechanics': {
    paths: { en: '/cs2-aim-mechanics', fa: '/fa/cs2-aim-mechanics' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'CS2 Aim Mechanics, TTD & Hitbox Map | MatchMind CS2',
      description: 'Measure calibrated Time to Damage, Counter-Strafing %, Crosshair Placement, Spray Control, First-Shot Accuracy, and body Hitbox heatmaps from real demos.',
      ogImageAlt: 'CS2 calibrated aim mechanics showing TTD confidence, counter-strafing, crosshair alignment, and hitbox zones',
    },
    fa: {
      title: 'مکانیک ایم، TTD کالیبره‌شده و Hitbox | MatchMind CS2',
      description: 'اندازه‌گیری دقیق زمان واکنش TTD، توقف حرکت Counter-Strafe، پیش‌نشانه، کنترل رگبار، دقت تیر اول و نقشه حرارتی برخورد گلوله روی بدن از دموهای واقعی.',
      ogImageAlt: 'عیب‌یابی کالیبره‌شده مکانیک ایم CS2 شامل TTD، Counter-Strafe و Hitbox بدن',
    },
  },
  sample: {
    paths: { en: '/sample' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'Live CS2 Match Analysis Sample (Mirage) – MatchMind CS2',
      description: 'Explore a real interactive Counter-Strike 2 de_mirage demo analysis with 2D radar, CT/T stats, economy breakdown, and AI coach insights. No sign-in.',
      ogImageAlt: 'Interactive de_mirage CS2 match analysis live sample preview',
    },
    fa: {
      title: 'نمونه زنده تحلیل دمو CS2 (Mirage) – MatchMind CS2',
      description: 'یک بازی واقعی de_mirage کانتر ۲ را با اسکوربورد، رادار ۲بعدی، تفکیک CT/T، اکونومی و تحلیل آماده مربی هوش مصنوعی بدون نیاز به ورود بررسی کنید.',
      ogImageAlt: 'پیش‌نمایش نمونه زنده تحلیل مسابقه de_mirage در MatchMind CS2',
    },
  },
  about: {
    paths: { en: '/about', fa: '/fa/about' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'About MatchMind CS2 | Architecture & Data Ownership',
      description: 'Discover how MatchMind CS2 delivers transparent match ratings, deterministic demo parsing, encrypted vaults, and private Google Drive storage.',
      ogImageAlt: 'MatchMind CS2 architecture showing deterministic parsing, 64Hz replay, and private Drive vaults',
    },
    fa: {
      title: 'دربارهٔ MatchMind CS2 | معماری تحلیل و مالکیت داده',
      description: 'آشنایی با معماری MatchMind CS2: ریتینگ شفاف مسابقه، ریپلی ۶۴ تیک، برچسب اطمینان TTD، آمادگی خودمیزبان Docker و ذخیرهٔ خصوصی در Google Drive.',
      ogImageAlt: 'معماری MatchMind CS2 شامل استخراج قطعی دمو، ریپلی ۶۴ تیک و مالکیت فایل‌ها در Google Drive',
    },
  },
  privacy: {
    paths: { en: '/privacy', fa: '/fa/privacy' },
    ogImages: { en: '/assets/seo/v5-og-en.webp', fa: '/assets/seo/v5-og-fa.webp' },
    en: {
      title: 'Privacy Policy | MatchMind CS2 (Drive, Sync & BYOK)',
      description: 'Learn how MatchMind CS2 protects your Google Drive (drive.file), AES-256-GCM encrypted BYOK and Steam sync keys, and strict zero-secret browser storage.',
      ogImageAlt: 'MatchMind CS2 privacy policy covering drive.file scope, AES-256-GCM vaults, and zero-secret storage',
    },
    fa: {
      title: 'حریم خصوصی | MatchMind CS2 (Drive، همگام‌سازی و BYOK)',
      description: 'جزئیات حفاظت از Google Drive (اسکوپ drive.file)، رمزنگاری AES-256-GCM برای کلیدهای BYOK و استیم، صف معلق ۷روزه و سیاست صفر-راز در مرورگر.',
      ogImageAlt: 'سیاست حریم خصوصی MatchMind CS2 دربارهٔ Google Drive، رمزنگاری AES-256-GCM و صف معلق بی‌کلیک',
    },
  },
  lobby: {
    paths: { en: '/lobby' },
    ogImages: { en: '/assets/seo/feature-showcase-5v5.webp', fa: '/assets/seo/feature-showcase-5v5.webp' },
    en: {
      title: '5v5 Community Showcase – MatchMind CS2',
      description: 'Browse a read-only 5v5 CS2 league showcase featuring BO3/BO5 map drafts, team balancing, strat boards, and medals. Personal data stays isolated.',
      ogImageAlt: 'MatchMind CS2 read-only 5v5 community league showcase with draft, balancing, and strat boards',
    },
    fa: {
      title: 'ویترین زندهٔ لیگ ۵v۵ CS2 – MatchMind CS2',
      description: 'مشاهده ویترین فقط‌خواندنی لیگ ۵v۵ شامل درفت مپ BO3/BO5، بالانس تیم‌ها، تخته تاکتیک، تاریخچه مسابقات و مدال‌ها با جداسازی کامل از داده‌های شخصی.',
      ogImageAlt: 'ویترین لیگ ۵v۵ MatchMind CS2 با درفت مپ و بالانس تیم',
    },
  },
};

export function buildSeoMeta(pageKey, locale = 'en', reqOrBaseUrl = '', overrides = {}) {
  const def = SEO_PAGE_DEFS[pageKey] || SEO_PAGE_DEFS.home;
  const loc = locale === 'fa' ? 'fa' : 'en';
  const copy = def[loc] || def.en;
  const baseUrl = resolveBaseUrl(reqOrBaseUrl);
  const pathForLocale = def.paths[loc] || def.paths.en || '/';
  const canonical = overrides.canonical || `${baseUrl}${pathForLocale}`;

  const hreflangs = [];
  if (def.paths.en && def.paths.fa) {
    hreflangs.push({ lang: 'en', href: `${baseUrl}${def.paths.en}` });
    hreflangs.push({ lang: 'fa', href: `${baseUrl}${def.paths.fa}` });
    hreflangs.push({ lang: 'x-default', href: `${baseUrl}${def.paths.en}` });
  }

  const ogImagePath = overrides.ogImagePath || def.ogImages?.[loc] || '/assets/seo/v5-og-en.webp';
  const ogImage = ogImagePath.startsWith('http') ? ogImagePath : `${baseUrl}${ogImagePath}`;

  return {
    pageKey,
    locale: loc,
    dir: loc === 'fa' ? 'rtl' : 'ltr',
    title: overrides.title || copy.title,
    description: overrides.description || copy.description,
    canonical,
    robots: overrides.robots || 'index, follow',
    ogType: overrides.ogType || 'website',
    ogSiteName: 'MatchMind CS2',
    ogLocale: loc === 'fa' ? 'fa_IR' : 'en_US',
    ogLocaleAlternate: def.paths.en && def.paths.fa ? (loc === 'fa' ? 'en_US' : 'fa_IR') : '',
    ogImage,
    ogImageWidth: overrides.ogImageWidth || 1200,
    ogImageHeight: overrides.ogImageHeight || 630,
    ogImageAlt: overrides.ogImageAlt || copy.ogImageAlt,
    twitterCard: 'summary_large_image',
    hreflangs,
  };
}

export function buildNoIndexMeta(title, locale = 'en') {
  const loc = locale === 'fa' ? 'fa' : 'en';
  return {
    locale: loc,
    dir: loc === 'fa' ? 'rtl' : 'ltr',
    title: String(title || 'MatchMind CS2'),
    description: '',
    canonical: '',
    robots: 'noindex, nofollow',
    ogType: '',
    ogSiteName: 'MatchMind CS2',
    ogLocale: '',
    ogLocaleAlternate: '',
    ogImage: '',
    ogImageWidth: 0,
    ogImageHeight: 0,
    ogImageAlt: '',
    twitterCard: '',
    hreflangs: [],
  };
}

export function renderMetaHeadTags(meta) {
  if (!meta) return '';
  const lines = [];
  lines.push(`<title>${escapeHtmlAttr(meta.title)}</title>`);
  if (meta.description) {
    lines.push(`<meta name="description" content="${escapeHtmlAttr(meta.description)}">`);
  }
  if (meta.robots) {
    lines.push(`<meta name="robots" content="${escapeHtmlAttr(meta.robots)}">`);
  }
  if (meta.canonical) {
    lines.push(`<link rel="canonical" href="${escapeHtmlAttr(meta.canonical)}">`);
  }
  for (const alt of meta.hreflangs || []) {
    lines.push(`<link rel="alternate" hreflang="${escapeHtmlAttr(alt.lang)}" href="${escapeHtmlAttr(alt.href)}">`);
  }
  if (meta.ogType) {
    lines.push(`<meta property="og:type" content="${escapeHtmlAttr(meta.ogType)}">`);
    lines.push(`<meta property="og:site_name" content="${escapeHtmlAttr(meta.ogSiteName || 'MatchMind CS2')}">`);
    lines.push(`<meta property="og:title" content="${escapeHtmlAttr(meta.title)}">`);
    if (meta.description) {
      lines.push(`<meta property="og:description" content="${escapeHtmlAttr(meta.description)}">`);
    }
    if (meta.canonical) {
      lines.push(`<meta property="og:url" content="${escapeHtmlAttr(meta.canonical)}">`);
    }
    if (meta.ogLocale) {
      lines.push(`<meta property="og:locale" content="${escapeHtmlAttr(meta.ogLocale)}">`);
    }
    if (meta.ogLocaleAlternate) {
      lines.push(`<meta property="og:locale:alternate" content="${escapeHtmlAttr(meta.ogLocaleAlternate)}">`);
    }
    if (meta.ogImage) {
      lines.push(`<meta property="og:image" content="${escapeHtmlAttr(meta.ogImage)}">`);
      if (meta.ogImageWidth) lines.push(`<meta property="og:image:width" content="${escapeHtmlAttr(meta.ogImageWidth)}">`);
      if (meta.ogImageHeight) lines.push(`<meta property="og:image:height" content="${escapeHtmlAttr(meta.ogImageHeight)}">`);
      if (meta.ogImageAlt) lines.push(`<meta property="og:image:alt" content="${escapeHtmlAttr(meta.ogImageAlt)}">`);
    }
  }
  if (meta.twitterCard) {
    lines.push(`<meta name="twitter:card" content="${escapeHtmlAttr(meta.twitterCard)}">`);
    lines.push(`<meta name="twitter:title" content="${escapeHtmlAttr(meta.title)}">`);
    if (meta.description) {
      lines.push(`<meta name="twitter:description" content="${escapeHtmlAttr(meta.description)}">`);
    }
    if (meta.ogImage) {
      lines.push(`<meta name="twitter:image" content="${escapeHtmlAttr(meta.ogImage)}">`);
      if (meta.ogImageAlt) lines.push(`<meta name="twitter:image:alt" content="${escapeHtmlAttr(meta.ogImageAlt)}">`);
    }
  }
  return lines.join('\n  ');
}
