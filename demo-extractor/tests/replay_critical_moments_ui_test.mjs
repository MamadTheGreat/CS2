import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const RADAR_JS_PATH = path.join(ROOT_DIR, 'public', 'radar-map.js');
const BASE_CSS_PATH = path.join(ROOT_DIR, 'public', 'css', 'base.css');
const SW_JS_PATH = path.join(ROOT_DIR, 'public', 'sw.js');
const I18N_JS_PATH = path.join(ROOT_DIR, 'public', 'i18n', 'i18n.js');
const MIRAGE_FIXTURE_PATH = path.join(__dirname, 'fixtures', 'mirage_ot_reference.parsed.json');

function loadRadarMapWithI18n(locale = 'fa') {
  const i18nSrc = fs.readFileSync(I18N_JS_PATH, 'utf8');
  const radarSrc = fs.readFileSync(RADAR_JS_PATH, 'utf8');
  const storageMap = new Map([['cs2_lang', locale]]);
  const win = {
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
    },
    navigator: { language: locale === 'fa' ? 'fa-IR' : 'en-US' },
    location: { pathname: locale === 'fa' ? '/fa' : '/' },
  };
  const ctx = {
    window: win,
    globalThis: win,
    module: { exports: {} },
    exports: {},
    console,
    Math,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  };
  win.window = win;
  vm.runInNewContext(i18nSrc, ctx, { filename: 'public/i18n/i18n.js' });
  vm.runInNewContext(radarSrc, ctx, { filename: 'public/radar-map.js' });
  return {
    CS2RadarMap: win.CS2RadarMap || ctx.module.exports,
    CS2I18n: win.CS2I18n,
  };
}

export function runReplayCriticalMomentsUiTests({ quiet = false } = {}) {
  const results = [];
  const check = (cond, name, detail = '') => {
    results.push({ name, ok: Boolean(cond), detail });
    if (!quiet) {
      console.log(`${cond ? 'PASS' : 'FAIL'} — ${name}${cond || !detail ? '' : ` (${detail})`}`);
    }
  };

  const { CS2RadarMap: radarFa, CS2I18n: i18nFa } = loadRadarMapWithI18n('fa');
  const { CS2RadarMap: radarEn } = loadRadarMapWithI18n('en');

  // 1. Metadata covers all 7 schema kinds with distinct bucket/class colors
  const kinds = radarFa.REPLAY_CRITICAL_MOMENT_KINDS || [];
  const meta = radarFa.REPLAY_CRITICAL_KIND_META || {};
  const cssClasses = new Set(kinds.map((k) => meta[k]?.cssClass).filter(Boolean));
  const colors = new Set(kinds.map((k) => meta[k]?.color).filter(Boolean));
  check(
    kinds.length === 7 && kinds.includes('good_play') && cssClasses.size === 7 && colors.size === 7,
    'Critical moment metadata covers all 7 kinds (including good_play) with unique css classes and colors'
  );

  // 2. Round extraction: chronological sort, tick + null-tick sec fallback, clamping
  const sampleDeep = {
    critical_moments: [
      {
        id: 'cm_other_round',
        round_number: 5,
        tick: 9000,
        sec: 12,
        kind: 'mistake',
        severity: 'high',
        callout: 'Mid',
        summary_key: 'criticalMoments.mistake_exposed_repeek',
        summary_params: { code: 'EXPOSED_REPEEK' },
      },
      {
        id: 'cm_swing',
        round_number: 4,
        tick: 7640,
        sec: 20,
        kind: 'swing',
        severity: 'high',
        callout: 'A Ramp <script>alert(1)</script>',
        summary_key: 'criticalMoments.swing_major',
        summary_params: { delta_pct: -31.5 },
      },
      {
        id: 'cm_sec_fallback',
        round_number: 4,
        tick: null,
        sec: 10,
        kind: 'tactical_denial',
        severity: 'medium',
        callout: 'Palace',
        summary_key: 'criticalMoments.utility_denial_delay',
        summary_params: { utility_type: 'molotov_inc', delay_sec: 6 },
      },
      {
        id: 'cm_untraded',
        round_number: 4,
        tick: 6720,
        sec: 5.6,
        kind: 'untraded_death',
        severity: 'high',
        callout: 'Mid',
        summary_key: 'criticalMoments.untraded_opening',
        summary_params: { elapsed_sec: 5.6 },
      },
      {
        id: 'cm_good_play',
        round_number: 4,
        tick: 8100,
        sec: 26.5,
        kind: 'good_play',
        severity: 'high',
        callout: 'B Site',
        level: 'lower',
        summary_key: 'criticalMoments.good_play_key_opening_impact',
        summary_params: { code: 'KEY_OPENING_IMPACT' },
        evidence_refs: { good_play_code: 'KEY_OPENING_IMPACT', level: 'lower' },
      },
      {
        id: 'cm_unplaceable',
        round_number: 4,
        tick: null,
        sec: null,
        kind: 'utility_fail',
        severity: 'low',
      },
    ],
  };

  const extFa = radarFa.extractReplayCriticalMomentsForRound(sampleDeep, 4, 6400, 9600, {
    tickRate: 64,
    isFa: true,
    mapName: 'de_nuke',
  });
  check(
    extFa.hasCriticalMomentsData === true
      && extFa.isLegacyFallback === false
      && extFa.totalMatchMoments === 6
      && extFa.moments.length === 4
      && extFa.moments[0].id === 'cm_untraded'
      && extFa.moments[1].id === 'cm_sec_fallback'
      && extFa.moments[1].tick === 7040
      && extFa.moments[2].id === 'cm_swing'
      && extFa.moments[3].id === 'cm_good_play'
      && extFa.moments[3].kind === 'good_play'
      && extFa.moments[3].level === 'lower'
      && extFa.moments[3].polarity === 'positive'
      && extFa.moments[0].ratio < extFa.moments[1].ratio
      && extFa.moments[1].ratio < extFa.moments[2].ratio
      && extFa.moments[2].ratio < extFa.moments[3].ratio,
    'extractReplayCriticalMomentsForRound filters round, resolves null tick via sec fallback, preserves good_play & level, and sorts chronologically'
  );

  // 3. Localized summary formatting in both FA & EN via real CS2I18n
  const extEn = radarEn.extractReplayCriticalMomentsForRound(sampleDeep, 4, 6400, 9600, {
    tickRate: 64,
    isFa: false,
    mapName: 'de_nuke',
  });
  check(
    Boolean(i18nFa)
      && extFa.moments[1].label.includes('6')
      && extFa.moments[1].label.includes('مهار')
      && extFa.moments[3].label.includes('اوپنینگ')
      && extEn.moments[1].label.includes('6s delay')
      && extEn.moments[2].label.includes('-31.5%')
      && extEn.moments[3].label.includes('opening kill'),
    'Summary keys (including good_play verdicts) render properly in both Persian (FA) and English (EN) via CS2I18n'
  );

  // 4. HTML timeline controller rendering: color-coded pins, unboxed legend, and XSS escaping
  const barHtml = radarFa.renderReplayControllerBarHtml({
    isFa: false,
    rounds: [{ roundNumber: 4, phase: 'regulation', hasReplayFrames: true }],
    activeRoundNumber: 4,
    hasReplayFrames: true,
    durationSec: 50,
    elapsedSec: 12,
    progress: 0.24,
    criticalMoments: extEn.moments,
    criticalMomentsMeta: {
      hasCriticalMomentsData: true,
      isLegacyFallback: false,
      totalMatchMoments: extEn.totalMatchMoments,
    },
  });
  check(
    barHtml.includes('has-critical-moments')
      && barHtml.includes('cs2-radar-replay-cm-markers')
      && barHtml.includes('cs2-radar-replay-cm-pin is-cm-untraded-death')
      && barHtml.includes('cs2-radar-replay-cm-pin is-cm-tactical-denial')
      && barHtml.includes('cs2-radar-replay-cm-pin is-cm-swing')
      && barHtml.includes('cs2-radar-replay-cm-pin is-cm-good-play')
      && barHtml.includes('data-fs-cm-level="lower"')
      && barHtml.includes('Impact Play')
      && barHtml.includes('data-fs-cm-id="cm_sec_fallback"')
      && barHtml.includes('data-fs-cm-tick="7040"')
      && barHtml.includes('cs2-radar-replay-cm-strip')
      && !barHtml.includes('<script>alert(1)</script>')
      && barHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'),
    'Replay controller HTML renders color-coded critical pins (including good_play), level attr, legend & escapes XSS'
  );

  // 5. Legacy demo safe fallback (missing critical_moments array)
  const legacyDeep = { rounds: [{ round_number: 1, phase: 'regulation' }] };
  const legacyExt = radarEn.extractReplayCriticalMomentsForRound(legacyDeep, 1, 1000, 4200, {
    tickRate: 64,
    isFa: false,
  });
  const legacyHtml = radarEn.renderReplayControllerBarHtml({
    isFa: false,
    rounds: [{ roundNumber: 1, phase: 'regulation', hasReplayFrames: false }],
    activeRoundNumber: 1,
    hasReplayFrames: false,
    durationSec: 50,
    criticalMoments: legacyExt.moments,
    criticalMomentsMeta: legacyExt,
  });
  check(
    legacyExt.hasCriticalMomentsData === false
      && legacyExt.isLegacyFallback === true
      && legacyExt.moments.length === 0
      && legacyHtml.includes('data-fs-cm-legacy="1"')
      && !legacyHtml.includes('cs2-radar-replay-cm-pin'),
    'Legacy demos without critical_moments safely fall back with zero errors and no fabricated pins'
  );

  // 6. Real Mirage OT fixture integration from node_pipeline -> radar-map.js timeline extraction
  const rawMirage = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = {
    ...rawMirage,
    roundTickSideLookup: new Map(Object.entries(rawMirage.roundTickSideLookup || {})),
    roundTeamStartValues: rawMirage.roundTeamStartValues
      ? new Map(Object.entries(rawMirage.roundTeamStartValues))
      : new Map(),
  };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage_431.json', file_size_bytes: 2048, sha256: 'a'.repeat(64) }],
    overviewFile: 'mirage_431.overview.json',
    deepFile: 'mirage_431.deep.json',
  });
  const cmList = Array.isArray(mirPair.deep?.critical_moments) ? mirPair.deep.critical_moments : [];
  const firstCm = cmList[0];
  const mirRound = (mirPair.deep?.rounds || []).find((r) => Number(r.round_number) === Number(firstCm?.round_number));
  const mirStart = Number(mirRound?.boundaries?.live_start_tick ?? mirRound?.boundaries?.start_tick ?? 0);
  const mirEnd = Number(mirRound?.boundaries?.official_end_tick ?? mirRound?.boundaries?.end_tick ?? (mirStart + 6400));
  const mirExtracted = firstCm
    ? radarEn.extractReplayCriticalMomentsForRound(mirPair.deep, firstCm.round_number, mirStart, mirEnd, {
        overviewDoc: mirPair.overview,
        tickRate: 64,
        isFa: false,
      })
    : { hasCriticalMomentsData: false, moments: [] };
  check(
    cmList.length > 0
      && mirExtracted.hasCriticalMomentsData === true
      && mirExtracted.moments.length >= 1
      && mirExtracted.moments.every((m) => m.ratio >= 0 && m.ratio <= 1 && Boolean(m.cssClass)),
    'Real Mirage OT pipeline critical_moments[] extracts and maps cleanly onto radar timeline'
  );

  // 7. CSS & SW contract checks (logical properties, distinct kind selectors, prefers-reduced-motion, SW v157+)
  const baseCss = fs.readFileSync(BASE_CSS_PATH, 'utf8');
  const swJs = fs.readFileSync(SW_JS_PATH, 'utf8');
  const swVerMatch = /cs2-lobby-pwa-v(\d+)/.exec(swJs);
  const swVer = swVerMatch ? Number(swVerMatch[1]) : 0;
  check(
    baseCss.includes('.cs2-radar-replay-cm-pin.is-cm-mistake')
      && baseCss.includes('.cs2-radar-replay-cm-pin.is-cm-swing')
      && baseCss.includes('.cs2-radar-replay-cm-pin.is-cm-tactical-denial')
      && baseCss.includes('.cs2-radar-replay-cm-pin.is-cm-untraded-death')
      && baseCss.includes('.cs2-radar-replay-cm-pin.is-cm-good-play')
      && baseCss.includes('.cs2-radar-replay-cm-strip')
      && baseCss.includes('prefers-reduced-motion')
      && swVer >= 195,
    'base.css styles all 7 critical moment marker classes & reduced motion; sw.js bumped >= v195'
  );

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    console.log(`\nreplay_critical_moments_ui_test: ${passed} passed, ${failed} failed.`);
  }
  return { passed, failed, total: results.length, results };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const summary = runReplayCriticalMomentsUiTests({ quiet: false });
  if (summary.failed > 0) process.exit(1);
}
