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
      a: 'Yes. You get a free daily quota for AI Coach chats, deep analyses, and demo parsing, plus unlimited access to the live sample, 2D radar, and deterministic match reports. You can also connect your own Gemini API key (BYOK) for unlimited AI use.',
    },
    {
      q: 'How does Google Drive storage keep my CS2 data private?',
      a: 'MatchMind CS2 requests only the per-file drive.file scope to create and read analysis files inside your own "CS2 Data" folder. It cannot access unrelated Drive files, and your OAuth token is never saved to localStorage.',
    },
    {
      q: 'Which CS2 demo formats and matchmaking modes are supported?',
      a: 'MatchMind CS2 supports standard .dem and compressed .dem.bz2 replays from Premier, FACEIT, and Competitive matchmaking, automatically validating real Source 2 (PBDEMS2) headers.',
    },
    {
      q: 'How are Premier and FACEIT rank benchmarks calculated?',
      a: 'Every player is mapped to 7 competitive tiers (Premier <5k to 30k+, FACEIT Level 1 to 10+) and adjusted for role (Entry, AWPer, Support, Lurker, IGL, Flex) across 9 deterministic metrics.',
    },
    {
      q: 'Can I try the analyzer without signing in?',
      a: 'Yes. Open the Live Sample to inspect a real de_mirage overtime replay with scoreboard, CT/T splits, 2D radar, economy stats, and pre-computed AI coaching insights — no login required.',
    },
    {
      q: 'What is the 5v5 Showcase tab?',
      a: "It is a separate, read-only showcase of the creator's community 5v5 league (drafts, balancing, medals, and histories). Public users are completely isolated and never appear in that roster.",
    },
    {
      q: 'Is my personal Gemini API key (BYOK) safe?',
      a: 'Keys are encrypted server-side using AES-256-GCM bound to your unique account ID, shown only masked (AIza••••1234), never logged or placed in browser storage, and can be deleted instantly.',
    },
  ],
  fa: [
    {
      q: 'آیا استفاده از MatchMind CS2 رایگان است؟',
      a: 'بله. سهمیهٔ رایگان روزانه برای چت مربی، تحلیل عمیق و آپلود دمو در اختیار دارید و گزارش‌های قطعی، رادار ۲بعدی و نمونهٔ زنده همیشه رایگان‌اند. با کلید شخصی Gemini هم می‌توانید نامحدود از AI استفاده کنید.',
    },
    {
      q: 'ذخیره‌سازی در Google Drive چطور حریم خصوصی را حفظ می‌کند؟',
      a: 'برنامه فقط اسکوپ فایل‌محور drive.file را برای پوشهٔ «CS2 Data» می‌خواهد، به سایر فایل‌های شما هیچ دسترسی ندارد و توکن درایو هرگز در localStorage ذخیره نمی‌شود.',
    },
    {
      q: 'چه فرمت‌های دمو و مودهایی پشتیبانی می‌شوند؟',
      a: 'فایل‌های .dem و .dem.bz2 از Premier، FACEIT و Competitive پشتیبانی می‌شوند و هدر واقعی دمو (PBDEMS2) پیش از پارس بررسی می‌شود.',
    },
    {
      q: 'معیارهای رنک Premier و FACEIT چطور محاسبه می‌شوند؟',
      a: 'رتبهٔ شما روی ۷ سطح رقابتی (Premier زیر ۵k تا ۳۰k+ و FACEIT ۱ تا ۱۰+) نگاشت می‌شود و بر اساس نقش اصلی‌تان در ۹ شاخص کلیدی مقایسه می‌گردد.',
    },
    {
      q: 'آیا بدون ورود با گوگل هم می‌توانم امکانات را امتحان کنم؟',
      a: 'بله. از صفحهٔ نمونهٔ زنده یک بازی واقعی de_mirage را با اسکوربورد، تفکیک CT/T، رادار ۲بعدی، اکونومی و تحلیل آمادهٔ مربی بدون لاگین بررسی کنید.',
    },
    {
      q: 'تب ویترین ۵v۵ چیست؟',
      a: 'یک ویترین مجزا و فقط‌خواندنی از لیگ دوستانهٔ ۵v۵ سازنده (درفت، بالانس تیم، مدال‌ها و تاریخچه) است. کاربران عمومی کاملاً جدا هستند و وارد آن لیست نمی‌شوند.',
    },
    {
      q: 'آیا کلید شخصی Gemini (BYOK) امن است؟',
      a: 'کلید شما در سرور با AES-256-GCM و اتصال به شناسهٔ یکتای حساب رمزنگاری می‌شود، فقط به‌صورت پوشیده (AIza••••1234) نمایش می‌یابد، در حافظهٔ مرورگر ذخیره نمی‌شود و هر لحظه با یک کلیک حذف می‌شود.',
    },
  ],
};

export const SEO_PAGE_DEFS = {
  home: {
    paths: { en: '/', fa: '/fa' },
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
    en: {
      title: 'MatchMind CS2 | AI CS2 Demo Analyzer & Coach',
      description: 'Upload CS2 .dem files for instant 2D radar heatmaps, CT/T splits, Premier & FACEIT rank benchmarks, and AI coaching stored privately in your Google Drive.',
      ogImageAlt: 'MatchMind CS2 tactical demo analytics dashboard showing 2D radar heatmap and Premier/FACEIT benchmarks',
    },
    fa: {
      title: 'MatchMind CS2 | آنالیز دمو و بازی کانتر استرایک ۲',
      description: 'دموهای .dem کانتر ۲ را تحلیل کنید: رادار ۲بعدی نقاط داغ، تفکیک CT/T، مقایسه با رنک Premier و FACEIT و مربی هوش مصنوعی روی Google Drive شخصی شما.',
      ogImageAlt: 'داشبورد تحلیل دمو MatchMind CS2 با رادار ۲بعدی، آمار CT/T و مقایسه با رنک Premier و FACEIT',
    },
  },
  'cs2-demo-analyzer': {
    paths: { en: '/cs2-demo-analyzer', fa: '/fa/cs2-demo-analyzer' },
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
    en: {
      title: 'Free CS2 Demo Parser (.dem & .bz2) – MatchMind CS2',
      description: 'Parse CS2 .dem and .dem.bz2 replays in minutes with automatic SteamID64 matching, CT/T splits, economy rounds, clutch stats, and weapon accuracy.',
      ogImageAlt: 'CS2 .dem and .dem.bz2 replay parser breakdown with economy and clutch analytics',
    },
    fa: {
      title: 'تحلیلگر رایگان دمو CS2 (.dem و .bz2) – MatchMind CS2',
      description: 'پارس دقیق فایل‌های .dem و .dem.bz2 کانتر ۲ با تشخیص خودکار SteamID64، تفکیک CT/T، بررسی اکونومی، آمار کلاچ و دقت سلاح‌ها بدون حدس و گمان.',
      ogImageAlt: 'تحلیلگر فایل دمو CS2 با آمار اکونومی، کلاچ و دقت سلاح‌ها',
    },
  },
  'cs2-radar-heatmap': {
    paths: { en: '/cs2-radar-heatmap', fa: '/fa/cs2-radar-heatmap' },
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
    en: {
      title: 'CS2 2D Radar Heatmap & Callout Zones – MatchMind CS2',
      description: 'Visualize kills, deaths, bomb plants, and utility on an interactive 2D radar across 9 competitive CS2 maps with 111 callouts and floor toggles.',
      ogImageAlt: 'Interactive CS2 2D radar heatmap with kill, death, and utility hotspots across 9 maps',
    },
    fa: {
      title: 'رادار ۲بعدی و نقشه حرارتی CS2 – MatchMind CS2',
      description: 'مشاهده کیل‌ها، مرگ‌ها، پلنت بمب و یوتیلیتی روی رادار ۲بعدی ۹ مپ رقابتی CS2 با ۱۱۱ منطقه callout و جابه‌جایی طبقات بالا و پایین Nuke و Vertigo.',
      ogImageAlt: 'رادار تعاملی ۲بعدی CS2 با نمایش نقاط داغ در ۹ مپ رقابتی',
    },
  },
  'cs2-rank-benchmarks': {
    paths: { en: '/cs2-rank-benchmarks', fa: '/fa/cs2-rank-benchmarks' },
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
    en: {
      title: 'CS2 Premier & FACEIT Rank Benchmarks – MatchMind CS2',
      description: 'Compare your ADR, K/D, HS%, KAST, and opening duels against role-adjusted Premier and FACEIT Level 1–10 targets and get personal map pick/ban advice.',
      ogImageAlt: 'CS2 Premier and FACEIT Level 1-10 role-adjusted rank benchmark comparison cards',
    },
    fa: {
      title: 'مقایسه رنک Premier و FACEIT در CS2 – MatchMind CS2',
      description: 'مقایسه دقیق ADR، K/D، درصد هدشات، KAST و دوئل‌های ابتدایی با اهداف هم‌رنک Premier و FACEIT ۱ تا ۱۰ بر اساس نقش و دریافت پیشنهاد پیک و بن مپ.',
      ogImageAlt: 'کارت‌های مقایسه آمار بازیکن با رنک‌های Premier و FACEIT',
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
      description: 'Learn how MatchMind CS2 combines deterministic .dem replay parsing, user-owned Google Drive storage, and rank-calibrated AI coaching for solo players.',
      ogImageAlt: 'About MatchMind CS2 analytics and coaching architecture',
    },
    fa: {
      title: 'درباره MatchMind CS2 – پلتفرم خصوصی تحلیل CS2',
      description: 'آشنایی با معماری MatchMind CS2: پارس دقیق فایل‌های .dem، ذخیره‌سازی اختصاصی در Google Drive شخصی و مربی هوش مصنوعی منطبق بر رنک و نقش شما.',
      ogImageAlt: 'درباره پلتفرم تحلیل و مربی‌گری MatchMind CS2',
    },
  },
  privacy: {
    paths: { en: '/privacy', fa: '/fa/privacy' },
    ogImages: { en: '/assets/seo/og-cs2-coach-en.webp', fa: '/assets/seo/og-cs2-coach-fa.webp' },
    en: {
      title: 'Privacy Policy – MatchMind CS2 (Google Drive & Auth)',
      description: 'Read how MatchMind CS2 handles Google Sign-In, limited drive.file access for your CS2 Data folder, Firestore profile isolation, and optional BYOK keys.',
      ogImageAlt: 'MatchMind CS2 privacy policy and Google Drive drive.file security overview',
    },
    fa: {
      title: 'حریم خصوصی – MatchMind CS2 (گوگل درایو و احراز هویت)',
      description: 'جزئیات نحوه کار MatchMind CS2 با ورود گوگل، دسترسی محدود drive.file برای پوشه CS2 Data، جداسازی پروفایل Firestore و رمزنگاری اختیاری کلید BYOK.',
      ogImageAlt: 'سیاست حریم خصوصی و امنیت داده‌های Google Drive در MatchMind CS2',
    },
  },
  lobby: {
    paths: { en: '/lobby' },
    ogImages: { en: '/assets/seo/feature-showcase-5v5.webp', fa: '/assets/seo/feature-showcase-5v5.webp' },
    en: {
      title: '5v5 Community Showcase – MatchMind CS2',
      description: 'Browse a read-only 5v5 CS2 league showcase featuring BO3/BO5 map drafts, team balancing, match histories, and medals. Personal data stays isolated.',
      ogImageAlt: 'MatchMind CS2 read-only 5v5 community league showcase with draft and balancing',
    },
    fa: {
      title: 'ویترین زندهٔ لیگ ۵v۵ CS2 – MatchMind CS2',
      description: 'مشاهده ویترین فقط‌خواندنی لیگ ۵v۵ شامل درفت مپ BO3/BO5، بالانس تیم‌ها، تاریخچه مسابقات و مدال‌ها با جداسازی کامل از داده‌های شخصی کاربران.',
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
