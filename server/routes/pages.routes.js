import path from 'node:path';
import { PLAYER_COOKIE_NAME, parseCookies, verifyPlayerTokenMeta } from '../middleware/auth.js';
import { resolveRequestLocale } from '../locales/registry.js';
import { resolveBaseUrl } from '../seo/meta.js';
import { renderSitemapXml, renderRobotsTxt } from '../seo/sitemap.js';
import {
  renderLandingPageHtml,
  renderFeaturePageHtml,
  renderSamplePageHtml,
  renderLegalPageHtml,
  renderWorkspaceShellHtml,
  renderAdminShellHtml,
} from '../seo/ssr-pages.js';

export const PUBLIC_CACHE_HEADER = 'public, max-age=300, stale-while-revalidate=600';

export function registerPageRoutes(app, { rootDir, express }) {
  const publicDir = path.join(rootDir, 'public');

  app.get('/manifest.webmanifest', (req, res) => {
    res.type('application/manifest+json');
    res.sendFile(path.join(publicDir, 'manifest.webmanifest'));
  });

  app.get('/sw.js', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.type('application/javascript');
    res.sendFile(path.join(publicDir, 'sw.js'));
  });

  app.get('/sitemap.xml', (req, res) => {
    res.set('Cache-Control', 'public, max-age=3600');
    res.type('application/xml; charset=utf-8');
    res.send(renderSitemapXml(req));
  });

  app.get('/robots.txt', (req, res) => {
    res.set('Cache-Control', 'public, max-age=3600');
    res.type('text/plain; charset=utf-8');
    res.send(renderRobotsTxt(req));
  });

  app.get(['/privacy', '/privacy-policy', '/fa/privacy'], (req, res) => {
    const isFaPath = req.path === '/fa/privacy';
    const locale = isFaPath ? 'fa' : resolveRequestLocale(req, req.query?.locale || req.query?.lang);
    const { html } = renderLegalPageHtml({
      rootDir,
      pageKey: 'privacy',
      locale,
      req,
    });
    if (!isFaPath) res.vary('Accept-Language');
    res.set('Cache-Control', PUBLIC_CACHE_HEADER);
    res.type('text/html; charset=utf-8').send(html);
  });

  app.get(['/about', '/fa/about'], (req, res) => {
    const isFaPath = req.path === '/fa/about';
    const locale = isFaPath ? 'fa' : resolveRequestLocale(req, req.query?.locale || req.query?.lang);
    const { html } = renderLegalPageHtml({
      rootDir,
      pageKey: 'about',
      locale,
      req,
    });
    if (!isFaPath) res.vary('Accept-Language');
    res.set('Cache-Control', PUBLIC_CACHE_HEADER);
    res.type('text/html; charset=utf-8').send(html);
  });

  app.get(['/', '/fa'], (req, res) => {
    if (String(req.query?.pwa || '') === '1') {
      const cookies = parseCookies(req);
      const rawToken = cookies?.[PLAYER_COOKIE_NAME];
      const meta = rawToken ? verifyPlayerTokenMeta(rawToken) : null;
      if (meta) {
        res.set('Cache-Control', 'no-store');
        return res.redirect(302, req.path === '/fa' ? '/dashboard?lang=fa' : '/dashboard');
      }
    }
    const locale = req.path === '/fa' ? 'fa' : 'en';
    const { html, isDedicatedTemplate } = renderLandingPageHtml({
      rootDir,
      locale,
      req,
    });
    res.set('Cache-Control', isDedicatedTemplate ? 'no-cache, max-age=0, must-revalidate' : 'no-store');
    res.type('text/html; charset=utf-8').send(html);
  });

  const featureRoutes = [
    {
      path: '/cs2-demo-analyzer',
      pageKey: 'cs2-demo-analyzer',
      locale: 'en',
      crumbName: 'CS2 Demo Analyzer',
    },
    {
      path: '/fa/cs2-demo-analyzer',
      pageKey: 'cs2-demo-analyzer',
      locale: 'fa',
      crumbName: 'تحلیلگر دمو CS2',
    },
    {
      path: '/cs2-radar-heatmap',
      pageKey: 'cs2-radar-heatmap',
      locale: 'en',
      crumbName: '2D Radar Heatmap',
    },
    {
      path: '/fa/cs2-radar-heatmap',
      pageKey: 'cs2-radar-heatmap',
      locale: 'fa',
      crumbName: 'رادار ۲بعدی CS2',
    },
    {
      path: '/cs2-rank-benchmarks',
      pageKey: 'cs2-rank-benchmarks',
      locale: 'en',
      crumbName: 'Rank Benchmarks',
    },
    {
      path: '/fa/cs2-rank-benchmarks',
      pageKey: 'cs2-rank-benchmarks',
      locale: 'fa',
      crumbName: 'معیارهای رنک CS2',
    },
    {
      path: '/cs2-2d-replay',
      pageKey: 'cs2-2d-replay',
      locale: 'en',
      crumbName: '2D Round Replay (64Hz)',
    },
    {
      path: '/fa/cs2-2d-replay',
      pageKey: 'cs2-2d-replay',
      locale: 'fa',
      crumbName: 'ریپلی ۲بعدی ۶۴ تیک',
    },
    {
      path: '/cs2-ai-coach',
      pageKey: 'cs2-ai-coach',
      locale: 'en',
      crumbName: 'Interactive AI Coach',
    },
    {
      path: '/fa/cs2-ai-coach',
      pageKey: 'cs2-ai-coach',
      locale: 'fa',
      crumbName: 'مربی هوشمند تعاملی',
    },
    {
      path: '/cs2-aim-mechanics',
      pageKey: 'cs2-aim-mechanics',
      locale: 'en',
      crumbName: 'Aim Mechanics & Hitbox',
    },
    {
      path: '/fa/cs2-aim-mechanics',
      pageKey: 'cs2-aim-mechanics',
      locale: 'fa',
      crumbName: 'مکانیک ایم و Hitbox',
    },
  ];

  for (const route of featureRoutes) {
    app.get(route.path, (req, res) => {
      const baseUrl = resolveBaseUrl(req);
      const homeLabel = route.locale === 'fa' ? 'خانه' : 'Home';
      const homeUrl = route.locale === 'fa' ? `${baseUrl}/fa` : `${baseUrl}/`;
      const { html, isDedicatedTemplate } = renderFeaturePageHtml({
        rootDir,
        pageKey: route.pageKey,
        locale: route.locale,
        req,
        breadcrumbs: [
          { name: homeLabel, url: homeUrl },
          { name: route.crumbName, url: `${baseUrl}${route.path}` },
        ],
      });
      res.set('Cache-Control', isDedicatedTemplate ? PUBLIC_CACHE_HEADER : 'no-store');
      res.type('text/html; charset=utf-8').send(html);
    });
  }

  app.get('/sample', (req, res) => {
    const locale = resolveRequestLocale(req, req.query?.locale || req.query?.lang);
    const { html, isDedicatedTemplate } = renderSamplePageHtml({ rootDir, locale, req });
    res.vary('Accept-Language');
    res.set('Cache-Control', isDedicatedTemplate ? PUBLIC_CACHE_HEADER : 'no-store');
    res.type('text/html; charset=utf-8').send(html);
  });

  app.get(['/lobby', '/lobby/*'], (req, res) => {
    const locale = resolveRequestLocale(req, req.query?.locale || req.query?.lang);
    const { html, isDedicatedTemplate } = renderWorkspaceShellHtml({
      rootDir,
      title: '5v5 Showcase – MatchMind CS2',
      locale,
    });
    res.set('Cache-Control', isDedicatedTemplate ? 'public, max-age=120' : 'no-store');
    res.type('text/html; charset=utf-8').send(html);
  });

  app.get(
    ['/dashboard', '/upload', '/matches', '/matches/*', '/maps', '/lineups', '/coach', '/settings'],
    (req, res) => {
      const locale = resolveRequestLocale(req, req.query?.locale || req.query?.lang);
      const { html } = renderWorkspaceShellHtml({
        rootDir,
        title: 'MatchMind CS2 – Workspace',
        locale,
      });
      res.set('Cache-Control', 'no-store');
      res.set('X-Robots-Tag', 'noindex, nofollow');
      res.type('text/html; charset=utf-8').send(html);
    }
  );

  app.get('/admin', (req, res) => {
    const locale = resolveRequestLocale(req, req.query?.locale || req.query?.lang);
    const { html } = renderAdminShellHtml({
      rootDir,
      title: 'Admin – MatchMind CS2',
      locale,
    });
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.type('text/html; charset=utf-8').send(html);
  });

  app.get(['/Index.html', '/index.html'], (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.redirect(301, '/');
  });

  app.use(express.static(publicDir));
}
