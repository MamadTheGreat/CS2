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
        ? 'پلتفرم رایگان تحلیل دمو کانتر استرایک ۲ با ریتینگ شفاف مسابقه، نمودار Swing، ریپلی تطبیقی ۶۴ تیک، مکانیک ایم کالیبره‌شده، مربی هوشمند تعاملی و همگام‌سازی خودکار روی Google Drive شخصی.'
        : 'Free Counter-Strike 2 demo analyzer with MatchMind Rating, Win-Probability Swing, adaptive 64Hz 2D replay, calibrated Aim & Hitbox diagnostics, an interactive AI coach, Steam/FACEIT/ESEA Auto-Sync, and private Google Drive storage.'),
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    featureList: isFa
      ? [
          'پارس دموهای .dem و .dem.bz2 و همگام‌سازی خودکار از Steam، FACEIT و ESEA',
          'ریتینگ تک‌عددی شفاف MatchMind Rating و نمودار قطعی نوسان احتمال برد (Swing)',
          'مکانیک ایم کالیبره‌شده (TTD با برچسب اطمینان، Counter-Strafing، پیش‌نشانه) و Hitbox تعاملی',
          'ریپلی ۲بعدی تطبیقی ۶۴ تیک با قالب فشرده replay.bin.gz و مقایسه مسیر شبح (Ghost Path)',
          'مربی هوشمند تعاملی با ابزارهای مجاز: پرش رادار، رسم روی تخته تاکتیک و برنامه تمرین هفتگی',
          'یابنده ۸دسته اشتباهات، مدت دقیق فلش، کارت اشتراک‌گذاری JPEG و اسکاوتینگ ایزوله حریف',
          'ذخیره‌سازی خصوصی CS2 Data در Google Drive (drive.file) و صندوق‌های AES-256-GCM',
        ]
      : [
          'CS2 .dem and .dem.bz2 replay parsing with Steam, FACEIT & ESEA Auto-Sync',
          'Transparent MatchMind Rating & deterministic round-by-round Win-Probability Swing chart',
          'Calibrated Aim Mechanics (occlusion-aware TTD confidence, Counter-Strafing %, Crosshair Placement) & body Hitbox SVG',
          'Adaptive 64Hz 2D round replay (replay.bin.gz) with Ghost Path overlay across 9 maps',
          'Interactive Agentic AI coach with allowlisted radar jumps, Strat Board diagrams & weekly training drills',
          '8-category Mistake Finder, enemy/team/self flash durations, JPEG share cards & isolated scouting',
          'Private Google Drive CS2 Data storage (drive.file) & AES-256-GCM encrypted server vaults',
        ],
  };
}

export function buildSoftwareApplicationSchema({
  baseUrl,
  locale = 'en',
  name = '',
  description = '',
  url = '',
  featureList = [],
} = {}) {
  const origin = resolveBaseUrl(baseUrl);
  const loc = locale === 'fa' ? 'fa' : 'en';
  const validFeatures = (Array.isArray(featureList) ? featureList : [])
    .map((f) => String(f || '').trim())
    .filter(Boolean);
  return {
    '@type': 'SoftwareApplication',
    name: String(name || 'MatchMind CS2').trim(),
    url: url || (loc === 'fa' ? `${origin}/fa` : `${origin}/`),
    applicationCategory: 'GameApplication',
    operatingSystem: 'Web, Windows, Linux, macOS',
    inLanguage: loc,
    ...(description ? { description: String(description).trim() } : {}),
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    ...(validFeatures.length ? { featureList: validFeatures } : {}),
  };
}

export function buildHowToSchema({ name = '', description = '', steps = [] } = {}) {
  const validSteps = (Array.isArray(steps) ? steps : []).filter(
    (s) => s && typeof s.name === 'string' && s.name.trim() && typeof s.text === 'string' && s.text.trim()
  );
  if (!validSteps.length || !String(name || '').trim()) return null;
  return {
    '@type': 'HowTo',
    name: String(name).trim(),
    ...(description ? { description: String(description).trim() } : {}),
    step: validSteps.map((s, idx) => ({
      '@type': 'HowToStep',
      position: idx + 1,
      name: s.name.trim(),
      text: s.text.trim(),
    })),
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
  includeWebApplication = false,
  softwareApp = null,
  howTo = null,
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
  if (includeWebApplication) {
    graph.push(buildWebApplicationSchema({ baseUrl: origin, locale: loc, description: pageDescription }));
  }
  if (softwareApp && typeof softwareApp === 'object') {
    graph.push(
      buildSoftwareApplicationSchema({
        baseUrl: origin,
        locale: loc,
        name: softwareApp.name || pageName,
        description: softwareApp.description || pageDescription,
        url: pageUrl,
        featureList: softwareApp.featureList || [],
      })
    );
  }
  if (howTo && typeof howTo === 'object') {
    const builtHowTo = buildHowToSchema(howTo);
    if (builtHowTo) graph.push(builtHowTo);
  }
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
