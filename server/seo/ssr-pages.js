import fs from 'node:fs';
import path from 'node:path';
import {
  buildSeoMeta,
  buildNoIndexMeta,
  renderMetaHeadTags,
  resolveBaseUrl,
} from './meta.js';
import {
  buildLandingJsonLdGraph,
  buildFeaturePageJsonLdGraph,
  renderJsonLdScript,
} from './schemas.js';
import { buildLandingSlots } from './landing-slots.js';
import {
  buildFeatureSlots,
  getFeatureFaqItems,
  getFeatureHowTo,
  getFeatureSoftwareAppSpec,
} from './feature-slots.js';
import { buildSampleSlots } from './sample-slots.js';
import { buildLegalSlots } from './legal-slots.js';
import { loadPublicFirebaseConfig } from '../config/firebase-config.js';

function stripStaticSeoHeadTags(headInner) {
  return String(headInner || '')
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>\s*/gi, '')
    .replace(/<meta\b[^>]*name=["'](?:description|robots)["'][^>]*>\s*/gi, '')
    .replace(/<meta\b[^>]*property=["']og:[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<meta\b[^>]*name=["']twitter:[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<link\b[^>]*rel=["']canonical["'][^>]*>\s*/gi, '')
    .replace(/<link\b[^>]*rel=["']alternate["'][^>]*hreflang=["'][^"']+["'][^>]*>\s*/gi, '');
}

export function injectHeadSeo(html, { meta, jsonLdScript = '', setHtmlLangDir = false } = {}) {
  let out = String(html || '');

  if (setHtmlLangDir && meta?.locale && meta?.dir) {
    out = out.replace(/<html\b[^>]*>/i, `<html lang="${meta.locale}" dir="${meta.dir}">`);
  }

  const metaBlock = renderMetaHeadTags(meta);
  if (out.includes('<!--SSR_META-->')) {
    out = out.replace('<!--SSR_META-->', metaBlock);
  } else if (metaBlock) {
    const headMatch = out.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
    if (headMatch) {
      let cleanedHead = stripStaticSeoHeadTags(headMatch[1]);
      if (/<meta\b[^>]*name=["']viewport["'][^>]*>/i.test(cleanedHead)) {
        cleanedHead = cleanedHead.replace(
          /(<meta\b[^>]*name=["']viewport["'][^>]*>)/i,
          `$1\n  ${metaBlock}`
        );
      } else {
        cleanedHead = `\n  ${metaBlock}\n${cleanedHead}`;
      }
      out = out.replace(headMatch[0], `<head>${cleanedHead}</head>`);
    }
  }

  if (out.includes('<!--SSR_JSONLD-->')) {
    out = out.replace('<!--SSR_JSONLD-->', jsonLdScript || '');
  } else if (jsonLdScript) {
    out = out.replace(/<\/head>/i, `  ${jsonLdScript}\n</head>`);
  }

  return out;
}

export function resolveTemplateFile(rootDir, publicRelPath) {
  const publicDir = path.resolve(rootDir, 'public');
  const candidate = path.resolve(publicDir, publicRelPath);
  if (candidate.startsWith(publicDir + path.sep) && fs.existsSync(candidate)) {
    return { filePath: candidate, isDedicatedTemplate: true };
  }
  throw new Error(`Missing public HTML template: ${publicRelPath}`);
}

export function renderPublicSeoHtml({
  rootDir,
  pageKey,
  locale = 'en',
  templateRelPath,
  req,
  jsonLdObj = null,
  slots = null,
  setHtmlLangDir = true,
} = {}) {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const { filePath, isDedicatedTemplate } = resolveTemplateFile(rootDir, templateRelPath);
  let html = fs.readFileSync(filePath, 'utf8');

  const meta = buildSeoMeta(pageKey, loc, req);
  const jsonLdScript = jsonLdObj ? renderJsonLdScript(jsonLdObj) : '';

  if (isDedicatedTemplate && slots && typeof slots === 'object') {
    for (const [token, replacement] of Object.entries(slots)) {
      if (html.includes(token)) {
        html = html.split(token).join(String(replacement ?? ''));
      }
    }
  }

  html = injectHeadSeo(html, {
    meta,
    jsonLdScript,
    setHtmlLangDir: isDedicatedTemplate && setHtmlLangDir,
  });

  return { html, isDedicatedTemplate, meta };
}

export function renderLandingPageHtml({ rootDir, locale = 'en', req, renderBodyFn = null } = {}) {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const jsonLdObj = buildLandingJsonLdGraph({ baseUrl: resolveBaseUrl(req), locale: loc });
  const slots =
    typeof renderBodyFn === 'function' ? renderBodyFn(loc, resolveBaseUrl(req)) : buildLandingSlots(loc);
  return renderPublicSeoHtml({
    rootDir,
    pageKey: 'home',
    locale: loc,
    templateRelPath: 'landing.html',
    req,
    jsonLdObj,
    slots,
  });
}

export function renderFeaturePageHtml({
  rootDir,
  pageKey,
  locale = 'en',
  req,
  breadcrumbs = [],
  faqItems = null,
  renderBodyFn = null,
} = {}) {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const baseUrl = resolveBaseUrl(req);
  const meta = buildSeoMeta(pageKey, loc, baseUrl);
  const resolvedFaqs =
    Array.isArray(faqItems) && faqItems.length ? faqItems : getFeatureFaqItems(pageKey, loc);
  const jsonLdObj = buildFeaturePageJsonLdGraph({
    baseUrl,
    locale: loc,
    pageName: meta.title,
    pageDescription: meta.description,
    pageUrl: meta.canonical,
    breadcrumbs,
    faqItems: resolvedFaqs,
    includeWebApplication: true,
    softwareApp: getFeatureSoftwareAppSpec(pageKey, loc),
    howTo: getFeatureHowTo(pageKey, loc),
  });
  const slots =
    typeof renderBodyFn === 'function' ? renderBodyFn(loc, baseUrl, pageKey) : buildFeatureSlots(pageKey, loc);
  return renderPublicSeoHtml({
    rootDir,
    pageKey,
    locale: loc,
    templateRelPath: 'feature-page.html',
    req,
    jsonLdObj,
    slots,
  });
}

export function renderSamplePageHtml({ rootDir, locale = 'en', req } = {}) {
  const loc = locale === 'fa' ? 'fa' : 'en';
  const baseUrl = resolveBaseUrl(req);
  const meta = buildSeoMeta('sample', loc, baseUrl);
  const jsonLdObj = buildFeaturePageJsonLdGraph({
    baseUrl,
    locale: loc,
    pageName: meta.title,
    pageDescription: meta.description,
    pageUrl: meta.canonical,
    breadcrumbs: [
      { name: loc === 'fa' ? 'خانه' : 'Home', url: loc === 'fa' ? `${baseUrl}/fa` : `${baseUrl}/` },
      { name: loc === 'fa' ? 'نمونه زنده' : 'Live Sample', url: `${baseUrl}/sample` },
    ],
  });
  const slots = buildSampleSlots(loc);
  return renderPublicSeoHtml({
    rootDir,
    pageKey: 'sample',
    locale: loc,
    templateRelPath: 'sample.html',
    req,
    jsonLdObj,
    slots,
  });
}

export function renderLegalPageHtml({ rootDir, pageKey = 'about', locale = 'en', req } = {}) {
  const key = pageKey === 'privacy' ? 'privacy' : 'about';
  const loc = locale === 'fa' ? 'fa' : 'en';
  const baseUrl = resolveBaseUrl(req);
  const meta = buildSeoMeta(key, loc, baseUrl);
  const homeLabel = loc === 'fa' ? 'خانه' : 'Home';
  const homeUrl = loc === 'fa' ? `${baseUrl}/fa` : `${baseUrl}/`;
  const crumbLabel =
    key === 'privacy'
      ? loc === 'fa'
        ? 'سیاست حریم خصوصی'
        : 'Privacy Policy'
      : loc === 'fa'
        ? 'دربارهٔ MatchMind CS2'
        : 'About MatchMind CS2';
  const pageRelPath = key === 'privacy' ? (loc === 'fa' ? '/fa/privacy' : '/privacy') : loc === 'fa' ? '/fa/about' : '/about';

  const jsonLdObj = buildFeaturePageJsonLdGraph({
    baseUrl,
    locale: loc,
    pageName: meta.title,
    pageDescription: meta.description,
    pageUrl: meta.canonical,
    breadcrumbs: [
      { name: homeLabel, url: homeUrl },
      { name: crumbLabel, url: `${baseUrl}${pageRelPath}` },
    ],
  });

  const slots = buildLegalSlots(key, loc);
  return renderPublicSeoHtml({
    rootDir,
    pageKey: key,
    locale: loc,
    templateRelPath: key === 'privacy' ? 'privacy.html' : 'about.html',
    req,
    jsonLdObj,
    slots,
    setHtmlLangDir: true,
  });
}

function buildPublicFirebaseBootstrapScript() {
  const cfg = loadPublicFirebaseConfig();
  if (!cfg?.projectId || !cfg?.apiKey || !cfg?.firestoreDatabaseId) return '';
  const personalDriveOAuthClientId = String(
    process.env.GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID || cfg?.oAuthClientId || ''
  )
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const payload = {
    ...cfg,
    personalDriveOAuthClientId,
    driveAuthRequired: false,
    personalDriveEnabled: Boolean(personalDriveOAuthClientId),
  };
  const safeJson = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `<script type="application/json" id="cs2-firebase-config">${safeJson}</script>`;
}

export function renderWorkspaceShellHtml({ rootDir, title = 'MatchMind CS2', locale = 'en' } = {}) {
  const { filePath, isDedicatedTemplate } = resolveTemplateFile(rootDir, 'app.html');
  let html = fs.readFileSync(filePath, 'utf8');
  if (isDedicatedTemplate) {
    const meta = buildNoIndexMeta(title, locale);
    html = injectHeadSeo(html, { meta, setHtmlLangDir: true });
    const cfgScript = buildPublicFirebaseBootstrapScript();
    if (cfgScript) {
      html = html.replace(/<\/head>/i, `  ${cfgScript}\n</head>`);
    }
  }
  return { html, isDedicatedTemplate };
}

export function renderAdminShellHtml({ rootDir, title = 'Admin – MatchMind CS2', locale = 'en' } = {}) {
  const { filePath, isDedicatedTemplate } = resolveTemplateFile(rootDir, 'admin.html');
  let html = fs.readFileSync(filePath, 'utf8');
  if (isDedicatedTemplate) {
    const meta = buildNoIndexMeta(title, locale);
    html = injectHeadSeo(html, { meta, setHtmlLangDir: false });
  }
  return { html, isDedicatedTemplate };
}
