#!/usr/bin/env node
/**
 * CS2 Coach — Automated i18n Parity & Hygiene Validator
 *
 * Usage:
 *   node scripts/validate-i18n.mjs
 *   node scripts/validate-i18n.mjs --file=public/i18n/locales/tr.js
 *
 * Checks:
 *   1. Client dictionary parity (fa <-> en) with zero missing keys.
 *   2. Zero empty-string translations across active locales.
 *   3. Placeholder ({var}) consistency between fa and en.
 *   4. Zero leaked Persian/Arabic script characters in en (excluding lang.* labels).
 *   5. Every literal t('...') / CS2I18n.t('...') call in public HTML and JS files exists in fa & en.
 *   6. Server SERVER_LOCALE_REGISTRY parity (fa <-> en) and placeholder consistency.
 *   7. Optional external third-language pack check when --file=<path> is passed.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const I18N_PATH = path.join(ROOT, 'public', 'i18n', 'i18n.js');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SERVER_PATH = path.join(ROOT, 'server', 'locales', 'registry.js');

function collectClientSourceFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (path.basename(full) === 'i18n' || path.basename(full) === 'assets') continue;
      out.push(...collectClientSourceFiles(full));
    } else if (entry.isFile() && /\.(?:html|js|mjs)$/.test(entry.name)) {
      if (entry.name === 'sw.js') continue;
      out.push(full);
    }
  }
  return out;
}

const PERSIAN_RE = /[\u0600-\u06FF]/;
const PLACEHOLDER_RE = /\{([a-zA-Z0-9_.-]+)\}/g;

function extractPlaceholders(str) {
  const found = new Set();
  for (const m of String(str ?? '').matchAll(PLACEHOLDER_RE)) {
    found.add(m[1]);
  }
  return [...found].sort();
}

function loadClientRegistry(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const instrumented = raw
    .replace(
      'function getMissingKeys(',
      'function __validatorDump(loc) { return registry[loc] ? { meta: { ...registry[loc].meta }, messages: { ...registry[loc].messages } } : null; }\n  function getMissingKeys('
    )
    .replace(
      'return {\n    STORAGE_KEY,',
      'return {\n    __validatorDump,\n    STORAGE_KEY,'
    );

  if (!instrumented.includes('__validatorDump')) {
    throw new Error('Could not instrument public/i18n/i18n.js — check API export format.');
  }

  const sandbox = {
    module: { exports: {} },
    exports: {},
    window: undefined,
    globalThis: undefined,
    console,
    Intl,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(instrumented, sandbox, { filename: filePath });
  return sandbox.module.exports;
}

function loadServerRegistry(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/\bexport\s+/g, '');
  const startToken = 'const SERVER_LOCALE_REGISTRY = {';
  const endToken = 'function registerServerLocale(';
  const start = raw.indexOf(startToken);
  const end = raw.indexOf(endToken, start + 1);
  if (start < 0 || end < 0) {
    throw new Error('Could not locate SERVER_LOCALE_REGISTRY in server/locales/registry.js.');
  }
  const snippet = `${raw.slice(start, end)}\nmodule.exports = SERVER_LOCALE_REGISTRY;`;
  const sandbox = { module: { exports: {} }, exports: {} };
  vm.runInNewContext(snippet, sandbox, { filename: 'server-i18n-slice.js' });
  return sandbox.module.exports;
}

function parseExternalPackArg(argv) {
  for (const arg of argv) {
    if (arg.startsWith('--file=')) {
      return arg.slice('--file='.length).trim();
    }
  }
  return '';
}

function checkPlaceholders(label, baseMap, targetMap, errors) {
  let mismatches = 0;
  for (const key of Object.keys(baseMap)) {
    if (!Object.prototype.hasOwnProperty.call(targetMap, key)) continue;
    const basePh = extractPlaceholders(baseMap[key]);
    const targetPh = extractPlaceholders(targetMap[key]);
    if (basePh.join('|') !== targetPh.join('|')) {
      mismatches += 1;
      if (mismatches <= 15) {
        errors.push(
          `[${label}] Placeholder mismatch for "${key}": base=[${basePh.join(', ')}] vs target=[${targetPh.join(', ')}]`
        );
      }
    }
  }
  return mismatches;
}

function main() {
  const errors = [];
  const warnings = [];
  const externalFileArg = parseExternalPackArg(process.argv.slice(2));

  const api = loadClientRegistry(I18N_PATH);
  const faData = api.__validatorDump('fa');
  const enData = api.__validatorDump('en');

  if (!faData || !enData) {
    console.error('FAIL: Both "fa" and "en" locales must be registered in public/i18n/i18n.js.');
    process.exit(1);
  }

  const faMsgs = faData.messages;
  const enMsgs = enData.messages;
  const faKeys = Object.keys(faMsgs);
  const enKeys = Object.keys(enMsgs);

  // 1. Key parity (fa <-> en)
  const missInEn = api.getMissingKeys('en', 'fa');
  const missInFa = api.getMissingKeys('fa', 'en');
  if (missInEn.length) {
    errors.push(`Client missing in "en" (${missInEn.length}): ${missInEn.slice(0, 20).join(', ')}`);
  }
  if (missInFa.length) {
    errors.push(`Client missing in "fa" (${missInFa.length}): ${missInFa.slice(0, 20).join(', ')}`);
  }

  // 2. Empty values
  const emptyFa = faKeys.filter((k) => String(faMsgs[k] ?? '').trim() === '');
  const emptyEn = enKeys.filter((k) => String(enMsgs[k] ?? '').trim() === '');
  if (emptyFa.length) {
    errors.push(`Client empty values in "fa" (${emptyFa.length}): ${emptyFa.slice(0, 10).join(', ')}`);
  }
  if (emptyEn.length) {
    errors.push(`Client empty values in "en" (${emptyEn.length}): ${emptyEn.slice(0, 10).join(', ')}`);
  }

  // 3. Placeholders
  const clientPhMismatches = checkPlaceholders('client fa<->en', faMsgs, enMsgs, errors);

  // 4. Persian script leaks in English
  const persianInEn = enKeys.filter(
    (k) => !k.startsWith('lang.') && PERSIAN_RE.test(String(enMsgs[k]))
  );
  if (persianInEn.length) {
    errors.push(`Persian script found in "en" (${persianInEn.length}): ${persianInEn.slice(0, 15).join(', ')}`);
  }

  // 5. Literal t() calls across public/*.html and public/js/**/*.js
  const clientFiles = collectClientSourceFiles(PUBLIC_DIR);
  const usedKeys = new Set();
  for (const file of clientFiles) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/\bt\(\s*['"]([a-zA-Z0-9_.-]+)['"]/g)) {
      usedKeys.add(m[1]);
    }
  }
  const htmlMissingFa = [...usedKeys].filter((k) => !api.hasKey(k, 'fa'));
  const htmlMissingEn = [...usedKeys].filter((k) => !api.hasKey(k, 'en'));
  if (htmlMissingFa.length) {
    errors.push(`Client t() keys missing in "fa" (${htmlMissingFa.length}): ${htmlMissingFa.slice(0, 15).join(', ')}`);
  }
  if (htmlMissingEn.length) {
    errors.push(`Client t() keys missing in "en" (${htmlMissingEn.length}): ${htmlMissingEn.slice(0, 15).join(', ')}`);
  }

  // 6. Namespace breakdown
  const nsCounts = {};
  for (const k of faKeys) {
    const ns = k.split('.')[0];
    nsCounts[ns] = (nsCounts[ns] || 0) + 1;
  }

  // 7. Server locale registry parity
  const serverReg = loadServerRegistry(SERVER_PATH);
  const sFa = serverReg?.fa?.messages || {};
  const sEn = serverReg?.en?.messages || {};
  const sFaKeys = Object.keys(sFa);
  const sEnKeys = Object.keys(sEn);
  const sMissEn = sFaKeys.filter((k) => !Object.prototype.hasOwnProperty.call(sEn, k));
  const sMissFa = sEnKeys.filter((k) => !Object.prototype.hasOwnProperty.call(sFa, k));
  if (sMissEn.length) {
    errors.push(`Server missing in "en" (${sMissEn.length}): ${sMissEn.slice(0, 15).join(', ')}`);
  }
  if (sMissFa.length) {
    errors.push(`Server missing in "fa" (${sMissFa.length}): ${sMissFa.slice(0, 15).join(', ')}`);
  }
  const sPersianInEn = sEnKeys.filter((k) => PERSIAN_RE.test(String(sEn[k])));
  if (sPersianInEn.length) {
    errors.push(`Server Persian script found in "en" (${sPersianInEn.length}): ${sPersianInEn.slice(0, 10).join(', ')}`);
  }
  const serverPhMismatches = checkPlaceholders('server fa<->en', sFa, sEn, errors);

  // 8. Optional third-language pack check (--file=...)
  let extSummary = null;
  if (externalFileArg) {
    const resolved = path.resolve(ROOT, externalFileArg);
    if (!fs.existsSync(resolved)) {
      errors.push(`External locale file not found: ${externalFileArg}`);
    } else {
      const before = new Set(api.getSupportedLocales().map((l) => l.code));
      const extCode = fs.readFileSync(resolved, 'utf8');
      const extBox = {
        window: { CS2I18n: api },
        globalThis: { CS2I18n: api },
        console,
      };
      vm.runInNewContext(extCode, extBox, { filename: resolved });
      const after = api.getSupportedLocales().map((l) => l.code).filter((c) => !before.has(c));
      if (!after.length) {
        warnings.push(`External file "${externalFileArg}" did not register any new locale code (expected if using template).`);
      } else {
        for (const loc of after) {
          const data = api.__validatorDump(loc);
          const missing = api.getMissingKeys(loc, 'en');
          const extra = Object.keys(data.messages).filter((k) => !api.hasKey(k, 'en'));
          const extPh = checkPlaceholders(`ext ${loc}<->en`, enMsgs, data.messages, errors);
          extSummary = {
            locale: loc,
            keys: Object.keys(data.messages).length,
            missing: missing.length,
            extra: extra.length,
            placeholderMismatches: extPh,
          };
          if (missing.length) {
            errors.push(`External locale "${loc}" missing ${missing.length} keys vs "en": ${missing.slice(0, 20).join(', ')}`);
          }
          if (extra.length) {
            warnings.push(`External locale "${loc}" has ${extra.length} extra keys not in "en": ${extra.slice(0, 10).join(', ')}`);
          }
        }
      }
    }
  }

  console.log('CS2 Coach i18n Validation Report');
  console.log('--------------------------------');
  console.log(`Client locales   : ${api.getSupportedLocales().map((l) => `${l.code} (${l.dir})`).join(', ')}`);
  console.log(`Client keys      : fa=${faKeys.length}, en=${enKeys.length} across ${Object.keys(nsCounts).length} namespaces`);
  console.log(`Client parity    : missInEn=${missInEn.length}, missInFa=${missInFa.length}, phMismatch=${clientPhMismatches}, persianInEn=${persianInEn.length}`);
  console.log(`HTML t() refs    : unique=${usedKeys.size}, missingFa=${htmlMissingFa.length}, missingEn=${htmlMissingEn.length}`);
  console.log(`Server keys      : fa=${sFaKeys.length}, en=${sEnKeys.length}, missInEn=${sMissEn.length}, missInFa=${sMissFa.length}, phMismatch=${serverPhMismatches}, persianInEn=${sPersianInEn.length}`);
  if (extSummary) {
    console.log(`External pack    : ${extSummary.locale} (keys=${extSummary.keys}, missing=${extSummary.missing}, extra=${extSummary.extra}, phMismatch=${extSummary.placeholderMismatches})`);
  }

  if (warnings.length) {
    console.log('\nWarnings:');
    warnings.forEach((w) => console.log(`  - ${w}`));
  }

  if (errors.length) {
    console.error('\nErrors:');
    errors.forEach((e) => console.error(`  - ${e}`));
    console.error('\nRESULT: FAILED');
    process.exit(1);
  }

  console.log('\nRESULT: PASSED');
}

main();
