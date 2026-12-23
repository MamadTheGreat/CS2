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
      q: 'Is MatchMind CS2 free to use?',
      a: 'Yes. Every account receives a daily free quota for coaching chats, deep reviews, and server demo parsing, along with unlimited 2D replays, heatmaps, lineups, Mistake Finder reports, and trend charts. Connecting your own Gemini API key (BYOK) removes daily AI limits.',
    },
    {
      q: 'Who can access my Google Drive files?',
      a: 'Only you. MatchMind CS2 requests the restricted drive.file scope solely for your "CS2 Data" folder (matches, personal lineups.json, and strats.json). Unrelated Drive files remain inaccessible, and your Drive token stays strictly in browser memory.',
    },
    {
      q: 'Which demo formats, Auto-Sync sources, and modes are supported?',
      a: 'Upload .dem or .dem.bz2 files from Premier, FACEIT, and Competitive, or connect encrypted Steam Match Sharing Codes and FACEIT Open API v4 for Auto-Sync. Authentic Source 2 (PBDEMS2) headers and BZ2 limits are validated before parsing.',
    },
    {
      q: 'How are Aim Mechanics, Hitbox, and Rank Benchmarks calculated?',
      a: 'From live ballistic ticks, the parser calculates Aim Rating, Counter-Strafing %, Time to Damage, Crosshair Placement, Spray Control, and an interactive body Hitbox map alongside 9 role-adjusted Premier & FACEIT Level 1–10 benchmark metrics.',
    },
    {
      q: 'What are Mistake Finder, 2D Replay, and Match Health?',
      a: 'Every replay includes an 8-category Mistake Finder, enemy/team/self flash durations, an animated 2D round replay with Turning Point jumps, cached VAC/Game Ban tracking, and a personal Frequent Teammates matrix isolated from the 5v5 showcase.',
    },
    {
      q: 'How are my BYOK Gemini key and Steam Auth Code protected?',
      a: 'Both secrets are encrypted server-side with AES-256-GCM bound to your unique account ID inside owner-only Firestore vaults (/vault/gemini and /vault/sync), never returned in plain text, excluded from browser storage, and deletable in one click.',
    },
  ],
  fa: [
    {
      q: 'آیا استفاده از MatchMind CS2 رایگان است؟',
      a: 'بله. هر کاربر سهمیه رایگان روزانه برای گفت‌وگو با مربی، تحلیل عمیق و پردازش دمو دارد و دسترسی به ریپلی ۲بعدی، هیت‌مپ، بانک لاین‌آپ، یابنده اشتباهات و نمودار روند همواره نامحدود است. با ثبت کلید شخصی Gemini (BYOK) محدودیت روزانه هوش مصنوعی برداشته می‌شود.',
    },
    {
      q: 'دسترسی برنامه به Google Drive چگونه مدیریت می‌شود؟',
      a: 'برنامه تنها با اسکوپ محدود drive.file به پوشه «CS2 Data» (گزارش مسابقات، lineups.json و strats.json شخصی) دسترسی دارد و به سایر فایل‌های درایو شما دسترسی ندارد. توکن اتصال نیز صرفاً در RAM مرورگر نگهداری می‌شود.',
    },
    {
      q: 'چه فرمت‌هایی از دمو و منابع Auto-Sync پشتیبانی می‌شوند؟',
      a: 'می‌توانید فایل‌های .dem و .dem.bz2 را از Premier، FACEIT و Competitive آپلود کنید یا با کد اشتراک‌گذاری رمزنگاری‌شده استیم و FACEIT Open API v4 همگام‌سازی خودکار را فعال نمایید. هدر معتبر Source 2 (PBDEMS2) و محدودیت ضدبمب .bz2 پیش از پردازش بررسی می‌شود.',
    },
    {
      q: 'مکانیک ایم، Hitbox و معیارهای رنک چطور محاسبه می‌شوند؟',
      a: 'روی تیک‌های بالستیک زنده، شاخص‌های Aim Rating، Counter-Strafing %، Time to Damage، Crosshair Placement، کنترل رگبار و نقشه گرافیکی Hitbox بدن همراه با ۹ شاخص اصلی هم‌رنک Premier و FACEIT سطح ۱ تا ۱۰ (تعدیل‌شده بر اساس نقش) محاسبه می‌شوند.',
    },
    {
      q: 'یابنده اشتباهات، ریپلی ۲بعدی و سلامت مسابقات چه کاربردی دارند؟',
      a: 'هر دمو شامل یابنده ۸دسته اشتباهات، مدت دقیق فلش (دشمن/هم‌تیمی/خود)، پخش متحرک ۲بعدی راند با پرش به نقاط عطف، ردیاب کش‌شده VAC / Game Ban و ماتریس هم‌تیمی‌های مکرر کاملاً جدا از ویترین ۵v۵ است.',
    },
    {
      q: 'امنیت کلید شخصی Gemini (BYOK) و Steam Auth Code چگونه تضمین می‌شود؟',
      a: 'هر دو راز در سمت سرور با AES-256-GCM و شناسه یکتای حسابتان درون مسیرهای امن Firestore (/vault/gemini و /vault/sync) رمزنگاری می‌شوند، در مرورگر ذخیره نمی‌گردند، به‌صورت متن ساده برگردانده نمی‌شوند و با یک کلیک قابل حذف هستند.',
    },
  ],
};

export const SEO_PAGE_DEFS = {
  home: {
    paths: { en: '/', fa: '/fa' },
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
    en: {
      title: 'MatchMind CS2 | Demo Review, 2D Replay & AI Coach',
      description: 'Analyze CS2 .dem replays with Aim Rating, 2D round replay, Mistake Finder, lineups, Auto-Sync, ban checks, and private Google Drive coaching.',
      ogImageAlt: 'MatchMind CS2 dashboard with 2D round replay, Aim Rating, and Premier/FACEIT benchmarks',
    },
    fa: {
      title: 'MatchMind CS2 | آنالیز دمو، ریپلی ۲بعدی و مربی CS2',
      description: 'تحلیل فایل‌های .dem کانتر ۲ با Aim Rating، Hitbox، یابنده اشتباهات، پخش متحرک ۲بعدی راند، بانک لاین‌آپ، Auto-Sync و ردیاب بن در Google Drive شخصی شما.',
      ogImageAlt: 'داشبورد MatchMind CS2 با ریپلی ۲بعدی، مکانیک ایم و مقایسه با رنک Premier و FACEIT',
    },
  },
  'cs2-demo-analyzer': {
    paths: { en: '/cs2-demo-analyzer', fa: '/fa/cs2-demo-analyzer' },
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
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
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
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
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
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
  sample: {
    paths: { en: '/sample' },
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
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
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
    en: {
      title: 'About MatchMind CS2 – Private CS2 Analytics Platform',
      description: 'Learn how MatchMind CS2 pairs .dem replay parsing, 2D replay, lineups, Auto-Sync, and private Google Drive storage with AI coaching.',
      ogImageAlt: 'About MatchMind CS2 v4.0 analytics, replay, and coaching architecture',
    },
    fa: {
      title: 'درباره MatchMind CS2 – پلتفرم خصوصی تحلیل CS2',
      description: 'آشنایی با معماری MatchMind CS2: تحلیل مکانیک ایم، ریپلی ۲بعدی، لاین‌آپ و تخته تاکتیک، Auto-Sync، ردیاب بن و ذخیره‌سازی خصوصی در Google Drive.',
      ogImageAlt: 'درباره پلتفرم تحلیل و مربی‌گری MatchMind CS2',
    },
  },
  privacy: {
    paths: { en: '/privacy', fa: '/fa/privacy' },
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
    en: {
      title: 'Privacy Policy – MatchMind CS2 (Google Drive & Auth)',
      description: 'Read how MatchMind CS2 handles Google Sign-In, limited drive.file access for CS2 Data, encrypted BYOK & Steam sync vaults, and isolation.',
      ogImageAlt: 'MatchMind CS2 privacy policy and Google Drive drive.file security overview',
    },
    fa: {
      title: 'حریم خصوصی – MatchMind CS2 (گوگل درایو و احراز هویت)',
      description: 'جزئیات نحوه کار MatchMind CS2 با ورود گوگل، دسترسی محدود drive.file برای پوشه CS2 Data، صندوق‌های رمزنگاری‌شده BYOK و Steam Sync و ایزوله‌سازی داده.',
      ogImageAlt: 'سیاست حریم خصوصی و امنیت داده‌های Google Drive در MatchMind CS2',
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

  const ogImagePath = overrides.ogImagePath || def.ogImages?.[loc] || '/assets/seo/og-cs2-coach-en.webp';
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
