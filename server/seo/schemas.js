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
        ? 'پلتفرم رایگان تحلیل دمو کانتر استرایک ۲ با رادار ۲بعدی، تفکیک CT/T، معیارهای هم‌رنک Premier و FACEIT، ذخیره‌سازی خصوصی در Google Drive و مربی هوشمند.'
        : 'Free Counter-Strike 2 demo analyzer with 2D radar heatmaps, CT/T splits, Premier & FACEIT rank benchmarks, private Google Drive storage, and rank-calibrated AI coaching.'),
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    featureList: isFa
      ? [
          'پارس فایل‌های دمو CS2 با فرمت .dem و .dem.bz2',
          'رادار تعاملی ۲بعدی برای ۹ مپ و ۱۱۱ منطقه callout',
          'معیارهای هم‌رنک Premier و FACEIT سطح ۱ تا ۱۰ تعدیل‌شده بر اساس نقش',
          'پیشنهاد شخصی پیک و بن مپ',
          'ذخیره‌سازی خصوصی CS2 Data در Google Drive با اسکوپ drive.file',
          'پشتیبانی اختیاری از کلید شخصی Gemini (BYOK)',
        ]
      : [
          'CS2 .dem and .dem.bz2 replay parsing',
          'Interactive 2D radar heatmap across 9 maps and 111 callouts',
          'Role-adjusted Premier & FACEIT Level 1-10 benchmarks',
          'Personal map pick/ban recommendations',
          'Private Google Drive CS2 Data storage (drive.file scope)',
          'Optional BYOK Gemini API key integration',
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
