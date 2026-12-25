import { resolveBaseUrl } from './meta.js';

function escapeXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const SITEMAP_ENTRIES = [
  {
    loc: '/',
    priority: '1.0',
    changefreq: 'weekly',
    alternates: [
      { lang: 'en', href: '/' },
      { lang: 'fa', href: '/fa' },
      { lang: 'x-default', href: '/' },
    ],
  },
  {
    loc: '/fa',
    priority: '1.0',
    changefreq: 'weekly',
    alternates: [
      { lang: 'fa', href: '/fa' },
      { lang: 'en', href: '/' },
      { lang: 'x-default', href: '/' },
    ],
  },
  {
    loc: '/sample',
    priority: '0.9',
    changefreq: 'monthly',
  },
  {
    loc: '/cs2-demo-analyzer',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'en', href: '/cs2-demo-analyzer' },
      { lang: 'fa', href: '/fa/cs2-demo-analyzer' },
      { lang: 'x-default', href: '/cs2-demo-analyzer' },
    ],
  },
  {
    loc: '/fa/cs2-demo-analyzer',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'fa', href: '/fa/cs2-demo-analyzer' },
      { lang: 'en', href: '/cs2-demo-analyzer' },
      { lang: 'x-default', href: '/cs2-demo-analyzer' },
    ],
  },
  {
    loc: '/cs2-radar-heatmap',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'en', href: '/cs2-radar-heatmap' },
      { lang: 'fa', href: '/fa/cs2-radar-heatmap' },
      { lang: 'x-default', href: '/cs2-radar-heatmap' },
    ],
  },
  {
    loc: '/fa/cs2-radar-heatmap',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'fa', href: '/fa/cs2-radar-heatmap' },
      { lang: 'en', href: '/cs2-radar-heatmap' },
      { lang: 'x-default', href: '/cs2-radar-heatmap' },
    ],
  },
  {
    loc: '/cs2-rank-benchmarks',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'en', href: '/cs2-rank-benchmarks' },
      { lang: 'fa', href: '/fa/cs2-rank-benchmarks' },
      { lang: 'x-default', href: '/cs2-rank-benchmarks' },
    ],
  },
  {
    loc: '/fa/cs2-rank-benchmarks',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'fa', href: '/fa/cs2-rank-benchmarks' },
      { lang: 'en', href: '/cs2-rank-benchmarks' },
      { lang: 'x-default', href: '/cs2-rank-benchmarks' },
    ],
  },
  {
    loc: '/cs2-2d-replay',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'en', href: '/cs2-2d-replay' },
      { lang: 'fa', href: '/fa/cs2-2d-replay' },
      { lang: 'x-default', href: '/cs2-2d-replay' },
    ],
  },
  {
    loc: '/fa/cs2-2d-replay',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'fa', href: '/fa/cs2-2d-replay' },
      { lang: 'en', href: '/cs2-2d-replay' },
      { lang: 'x-default', href: '/cs2-2d-replay' },
    ],
  },
  {
    loc: '/cs2-ai-coach',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'en', href: '/cs2-ai-coach' },
      { lang: 'fa', href: '/fa/cs2-ai-coach' },
      { lang: 'x-default', href: '/cs2-ai-coach' },
    ],
  },
  {
    loc: '/fa/cs2-ai-coach',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'fa', href: '/fa/cs2-ai-coach' },
      { lang: 'en', href: '/cs2-ai-coach' },
      { lang: 'x-default', href: '/cs2-ai-coach' },
    ],
  },
  {
    loc: '/cs2-aim-mechanics',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'en', href: '/cs2-aim-mechanics' },
      { lang: 'fa', href: '/fa/cs2-aim-mechanics' },
      { lang: 'x-default', href: '/cs2-aim-mechanics' },
    ],
  },
  {
    loc: '/fa/cs2-aim-mechanics',
    priority: '0.9',
    changefreq: 'monthly',
    alternates: [
      { lang: 'fa', href: '/fa/cs2-aim-mechanics' },
      { lang: 'en', href: '/cs2-aim-mechanics' },
      { lang: 'x-default', href: '/cs2-aim-mechanics' },
    ],
  },
  {
    loc: '/lobby',
    priority: '0.6',
    changefreq: 'weekly',
  },
  {
    loc: '/about',
    priority: '0.5',
    changefreq: 'yearly',
    alternates: [
      { lang: 'en', href: '/about' },
      { lang: 'fa', href: '/fa/about' },
      { lang: 'x-default', href: '/about' },
    ],
  },
  {
    loc: '/fa/about',
    priority: '0.5',
    changefreq: 'yearly',
    alternates: [
      { lang: 'fa', href: '/fa/about' },
      { lang: 'en', href: '/about' },
      { lang: 'x-default', href: '/about' },
    ],
  },
  {
    loc: '/privacy',
    priority: '0.5',
    changefreq: 'yearly',
    alternates: [
      { lang: 'en', href: '/privacy' },
      { lang: 'fa', href: '/fa/privacy' },
      { lang: 'x-default', href: '/privacy' },
    ],
  },
  {
    loc: '/fa/privacy',
    priority: '0.5',
    changefreq: 'yearly',
    alternates: [
      { lang: 'fa', href: '/fa/privacy' },
      { lang: 'en', href: '/privacy' },
      { lang: 'x-default', href: '/privacy' },
    ],
  },
];

export const ROBOTS_RULES = [
  'User-agent: *',
  'Allow: /',
  'Allow: /fa',
  'Allow: /sample',
  'Allow: /cs2-demo-analyzer',
  'Allow: /cs2-radar-heatmap',
  'Allow: /cs2-rank-benchmarks',
  'Allow: /cs2-2d-replay',
  'Allow: /cs2-ai-coach',
  'Allow: /cs2-aim-mechanics',
  'Allow: /lobby',
  'Allow: /about',
  'Allow: /fa/about',
  'Allow: /privacy',
  'Allow: /fa/privacy',
  'Disallow: /api/',
  'Disallow: /admin',
  'Disallow: /dashboard',
  'Disallow: /upload',
  'Disallow: /settings',
  'Disallow: /matches',
  'Disallow: /maps',
  'Disallow: /coach',
];

export function renderSitemapXml(reqOrBaseUrl = '', lastmod = '') {
  const baseUrl = resolveBaseUrl(reqOrBaseUrl);
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(lastmod || ''))
    ? String(lastmod)
    : new Date().toISOString().slice(0, 10);

  const urls = SITEMAP_ENTRIES.map((entry) => {
    const altLines = (entry.alternates || []).map(
      (alt) =>
        `    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.lang)}" href="${escapeXml(baseUrl + alt.href)}" />`
    );
    return [
      '  <url>',
      `    <loc>${escapeXml(baseUrl + entry.loc)}</loc>`,
      `    <lastmod>${escapeXml(dateStr)}</lastmod>`,
      `    <changefreq>${escapeXml(entry.changefreq)}</changefreq>`,
      `    <priority>${escapeXml(entry.priority)}</priority>`,
      ...altLines,
      '  </url>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

export function renderRobotsTxt(reqOrBaseUrl = '') {
  const baseUrl = resolveBaseUrl(reqOrBaseUrl);
  return [...ROBOTS_RULES, '', `Sitemap: ${baseUrl}/sitemap.xml`, ''].join('\n');
}
