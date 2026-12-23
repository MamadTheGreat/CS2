import { LANDING_FAQ_ITEMS, resolveBaseUrl } from './meta.js';

export function safeJsonLdString(schemaObj) {
  return JSON.stringify(schemaObj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

export function buildWebSiteSchema({ baseUrl, locale = 'en' } = {}) {
  const origin = resolveBaseUrl(baseUrl);
  return {
    '@type': 'WebSite',
    name: 'MatchMind CS2',
    url: `${origin}/`,
    inLanguage: locale === 'fa' ? ['fa', 'en'] : ['en', 'fa'],
  };
}

export function buildWebApplicationSchema({ baseUrl, locale = 'en', description = '' } = {}) {
  const origin = resolveBaseUrl(baseUrl);
  const isFa = locale === 'fa';
  return {
    '@type': 'WebApplication',
    name: 'MatchMind CS2',
    url: isFa ? `${origin}/fa` : `${origin}/`,
    applicationCategory: 'GameApplication',
    operatingSystem: 'All',
    browserRequirements: 'Requires JavaScript. Modern browser.',
    inLanguage: ['en', 'fa'],
    description:
      description ||
      (isFa
        ? 'پلتفرم رایگان تحلیل دمو کانتر استرایک ۲ با مکانیک ایم و Hitbox، یابنده اشتباهات، پخش متحرک ۲بعدی راند، بانک لاین‌آپ و تخته تاکتیک، Auto-Sync استیم/FACEIT، ردیاب بن و ذخیره‌سازی خصوصی در Google Drive.'
        : 'Free Counter-Strike 2 demo analyzer with Aim Rating & Hitbox, Mistake Finder, animated 2D round replay, grenade lineups & Strat Board, Steam/FACEIT Auto-Sync, VAC/Game Ban tracking, and private Google Drive storage.'),
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    featureList: isFa
      ? [
          'پارس فایل‌های دمو CS2 با فرمت .dem و .dem.bz2 و همگام‌سازی خودکار Steam و FACEIT',
          'متریک‌های مکانیکی تیراندازی (Aim Rating، Counter-Strafing، TTD، Crosshair Placement) و نقشه Hitbox بدن',
          'یابنده خودکار ۸دسته اشتباهات راندی، مدت دقیق فلش و نمودار روند ۵/۱۰/۲۰ بازی',
          'پخش متحرک ۲بعدی راند (60fps Replay) و رادار حرارتی برای ۹ مپ و ۱۱۱ منطقه callout',
          'بانک لاین‌آپ نارنجک با دستور setpos/setang و تخته تاکتیک ایزوله (شخصی در برابر کلاب ۵v۵)',
          'معیارهای هم‌رنک Premier و FACEIT سطح ۱ تا ۱۰ تعدیل‌شده بر اساس نقش و پیشنهاد پیک/بن مپ',
          'ردیاب کش‌شده VAC / Game Ban و ماتریس هم‌تیمی‌های مکرر کاملاً جدا از ویترین ۵v۵',
          'ذخیره‌سازی خصوصی CS2 Data در Google Drive (drive.file) و کلید BYOK رمزنگاری‌شده',
        ]
      : [
          'CS2 .dem and .dem.bz2 replay parsing with Steam & FACEIT Auto-Sync',
          'Aim Mechanics (Aim Rating, Counter-Strafing %, Time to Damage, Crosshair Placement) & interactive Hitbox SVG',
          '8-category Mistake Finder, exact enemy/team/self flash durations, and 5/10/20-match trend charts',
          'Animated 2D round replay (60fps) and radar heatmaps across 9 maps and 111 callouts',
          'Bilingual grenade lineup bank with setpos/setang commands & isolated Strat Board',
          'Role-adjusted Premier & FACEIT Level 1-10 benchmarks and personal map pick/ban advice',
          'Cached VAC / Game Ban tracker & personal Frequent Teammates matrix isolated from 5v5 showcase',
          'Private Google Drive CS2 Data storage (drive.file scope) & encrypted BYOK Gemini integration',
        ],
  };
}

export function buildFaqPageSchema(faqItems = []) {
  const valid = (Array.isArray(faqItems) ? faqItems : []).filter(
    (item) => item && typeof item.q === 'string' && item.q.trim() && typeof item.a === 'string' && item.a.trim()
  );
  return {
    '@type': 'FAQPage',
    mainEntity: valid.map((item) => ({
      '@type': 'Question',
      name: item.q.trim(),
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a.trim(),
      },
    })),
  };
}

export function buildBreadcrumbListSchema(items = []) {
  const valid = (Array.isArray(items) ? items : []).filter(
    (item) => item && typeof item.name === 'string' && item.name.trim() && typeof item.url === 'string' && item.url.trim()
  );
  return {
    '@type': 'BreadcrumbList',
    itemListElement: valid.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name.trim(),
      item: item.url.trim(),
    })),
  };
}

export function buildLandingJsonLdGraph({ baseUrl, locale = 'en', faqItems = null, description = '' } = {}) {
  const origin = resolveBaseUrl(baseUrl);
  const loc = locale === 'fa' ? 'fa' : 'en';
  const items = Array.isArray(faqItems) && faqItems.length ? faqItems : LANDING_FAQ_ITEMS[loc];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      buildWebSiteSchema({ baseUrl: origin, locale: loc }),
      buildWebApplicationSchema({ baseUrl: origin, locale: loc, description }),
      buildFaqPageSchema(items),
    ],
  };
}

export function buildFeaturePageJsonLdGraph({
  baseUrl,
  locale = 'en',
  pageName = '',
  pageDescription = '',
  pageUrl = '',
  breadcrumbs = [],
  faqItems = [],
} = {}) {
  const origin = resolveBaseUrl(baseUrl);
  const loc = locale === 'fa' ? 'fa' : 'en';
  const graph = [
    buildWebSiteSchema({ baseUrl: origin, locale: loc }),
    {
      '@type': 'WebPage',
      name: pageName,
      description: pageDescription,
      url: pageUrl,
      inLanguage: loc,
      isPartOf: {
        '@type': 'WebSite',
        name: 'MatchMind CS2',
        url: `${origin}/`,
      },
    },
  ];
  if (Array.isArray(breadcrumbs) && breadcrumbs.length) {
    graph.push(buildBreadcrumbListSchema(breadcrumbs));
  }
  if (Array.isArray(faqItems) && faqItems.length) {
    graph.push(buildFaqPageSchema(faqItems));
  }
  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

export function renderJsonLdScript(schemaObj) {
  if (!schemaObj || typeof schemaObj !== 'object') return '';
  return `<script type="application/ld+json">${safeJsonLdString(schemaObj)}</script>`;
}
