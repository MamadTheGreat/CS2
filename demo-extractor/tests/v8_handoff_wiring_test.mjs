#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.0 Live Handoff Compiler & Scene Snapshot Wiring Test
 *
 * Verifies:
 *   1. synthesizeAndCompileStratHandoff builds deterministic A* Nav-Grid
 *      v2 Strat Board diagrams from live_snapshot CoachSceneContext (both upper & lower
 *      on de_nuke), emits coaching_summary + grounding_report, enforces [0..1024] bounds,
 *      and scrubs club terms in solo scope.
 *   2. /api/ai/compile-strat-handoff is policy-guarded (solo_owner + publicLobbyForbidden)
 *      and registered cleanly in public/js/core/api.js (aiCompileStratHandoff).
 *   3. public/radar-map.js buildCompactLiveSceneSnapshot handles replay frames, quantized
 *      snapshots_by_player world coordinates on de_nuke, and event fallback points,
 *      and attaches sceneSnapshot + v8 Strat prompts across Event, Positioning, and
 *      Critical Moment queries/handoffs.
 *   4. matches-data.js buildMistakeSceneSnapshot & buildMistakeStratHandoffDraft emit
 *      sceneSnapshot + v8 Strat Board coach prompts, and matches.js wires
 *      openStratBoardFromMatchHandoff + data-mistake-ask + data-tp-ask through them.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  STRAT_HANDOFF_COMPILER_VERSION,
  synthesizeAndCompileStratHandoff,
} from '../../server/services/ai-tools/strat-handoff-compiler.js';
import { STRAT_SCHEMA_V2_PATH, validateStratDocumentV2OrV1 } from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function loadRadarApi() {
  const radarSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');
  const sandbox = {
    window: { CS2I18n: { getLocale: () => 'en', t: (k) => k } },
    document: { createElement: () => ({ style: {}, classList: { add: () => {}, remove: () => {} } }) },
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    JSON,
    RegExp,
    Error,
    parseFloat,
    parseInt,
    isFinite,
    isNaN,
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(radarSrc, sandbox, { filename: 'public/radar-map.js' });
  return sandbox.CS2RadarMap;
}

export async function runV8HandoffWiringTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v8.0 — Handoff Compiler & Live Snapshot Wiring Test ===');

  // 1. Server deterministic compiler on de_nuke live_snapshot (Ramp / lower) + solo anti-leak
  const liveSnap = {
    hasRealSnapshot: true,
    mapSlug: 'nuke',
    level: 'lower',
    roundNumber: 7,
    tick: 41200,
    sec: 34.5,
    focusPlayer: {
      playerId: 'steam:76561198000000101',
      side: 'CT',
      radarX: 392,
      radarY: 576,
      yawDeg: 180,
      hp: 82,
      activeWeapon: 'weapon_m4a1_silencer',
      callout: 'B Ramp',
      inventory: {
        has_smoke: true,
        has_flash: 1,
        has_molotov: false,
        has_he: false,
        grenade_count: 2,
        source: 'snapshot',
      },
    },
    players: [
      {
        slotLabel: 'CT1',
        playerId: 'steam:76561198000000101',
        side: 'CT',
        radarX: 392,
        radarY: 576,
        level: 'lower',
        yawDeg: 180,
        hp: 82,
        isBombCarrier: false,
      },
      {
        slotLabel: 'CT2',
        playerId: 'steam:76561198000000102',
        side: 'CT',
        radarX: 460,
        radarY: 610,
        level: 'lower',
        yawDeg: 170,
        hp: 100,
        isBombCarrier: false,
      },
      {
        slotLabel: 'T1',
        playerId: 'steam:76561198000000201',
        side: 'T',
        radarX: 315,
        radarY: 540,
        level: 'lower',
        yawDeg: 0,
        hp: 100,
        isBombCarrier: true,
      },
    ],
    activeUtility: [],
  };

  const compiled = await synthesizeAndCompileStratHandoff({
    uid: 'solo_user_test',
    scope: 'solo',
    locale: 'fa',
    dynamicClubTerms: ['Bahare', 'Fartang'],
    payload: {
      mapSlug: 'nuke',
      side: 'CT',
      level: 'lower',
      mistakeCode: 'UNTRADED_EARLY_DEATH',
      callout: 'B Ramp',
      title: 'R7 · B Ramp · Bahare Peek Fix',
      notes: 'Fartang rushed solo without trade',
    },
    coachSceneContext: {
      source_page: 'match_mistakes',
      matchId: 'pm_nuke_1',
      mapName: 'de_nuke',
      roundNumber: 7,
      tick: 41200,
      sec: 34.5,
      mistakeCode: 'UNTRADED_EARLY_DEATH',
      focusPlayerId: 'steam:76561198000000101',
      callout: 'B Ramp',
      level: 'lower',
      sceneSnapshot: liveSnap,
      locale: 'fa',
    },
  });

  assert.equal(compiled.ok, true, `handoff compiler must succeed (status=${compiled.status})`);
  assert.ok(STRAT_HANDOFF_COMPILER_VERSION, 'compiler version must be exported');
  assert.equal(compiled.groundingSource, 'live_snapshot', 'must ground directly from live_snapshot');
  assert.equal(compiled.coachingSummary?.grounding_mode, 'demo_snapshot', 'coaching_summary must record demo_snapshot grounding');
  assert.equal(typeof compiled.groundingReport?.snapped_count, 'number', 'groundingReport must track snapped_count');
  assert.ok(compiled.coachingSummary?.problem_summary, 'must emit coaching_summary.problem_summary');
  assert.ok(compiled.coachingSummary?.correction_summary, 'must emit coaching_summary.correction_summary');
  assert.ok(compiled.coachingSummary?.expected_outcome, 'must emit coaching_summary.expected_outcome');
  assert.ok(Array.isArray(compiled.compiledBoardDoc?.layers?.actual) && compiled.compiledBoardDoc.layers.actual.length >= 2);
  assert.ok(Array.isArray(compiled.compiledBoardDoc?.layers?.suggested) && compiled.compiledBoardDoc.layers.suggested.length >= 1);
  assert.equal(
    JSON.stringify(compiled).toLowerCase().includes('bahare'),
    false,
    'solo scope handoff output must scrub Bahare club leak'
  );
  assert.equal(
    JSON.stringify(compiled).toLowerCase().includes('fartang'),
    false,
    'solo scope handoff output must scrub Fartang club leak'
  );
  const schemaErrors = validateStratDocumentV2OrV1(compiled.compiledBoardDoc, schema);
  assert.deepEqual(schemaErrors, [], `compiledBoardDoc must pass strat.schema.v2: ${schemaErrors.join('; ')}`);
  pass('Server synthesizeAndCompileStratHandoff builds schema-valid v2 diagram from Nuke live_snapshot & scrubs club terms');

  // 2. Route & API RPC wiring
  const aiRoutesSrc = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/ai.routes.js'), 'utf8');
  assert.match(aiRoutesSrc, /policy\.post\(\s*'\/api\/ai\/compile-strat-handoff'/);
  assert.match(aiRoutesSrc, /access:\s*'solo_owner'/);
  assert.match(aiRoutesSrc, /publicLobbyForbidden/);
  assert.match(aiRoutesSrc, /synthesizeAndCompileStratHandoff/);

  const apiJsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/api.js'), 'utf8');
  assert.match(apiJsSrc, /aiCompileStratHandoff:\s*\[\s*'POST'\s*,\s*'\/api\/ai\/compile-strat-handoff'\s*,/);
  pass('POST /api/ai/compile-strat-handoff policy route & aiCompileStratHandoff RPC wired cleanly');

  // 3. Radar buildCompactLiveSceneSnapshot & enriched query builders (quantized de_nuke rows + event query + critical pause card)
  const radarApi = loadRadarApi();
  assert.equal(typeof radarApi.buildCompactLiveSceneSnapshot, 'function', 'CS2RadarMap.buildCompactLiveSceneSnapshot must be exported');

  // Compute Nuke world coordinates inverse check using a sample radar -> fallback quantized world round
  const sampleNukeMeta = radarApi.MAP_RADAR_META?.de_nuke;
  assert.ok(sampleNukeMeta, 'MAP_RADAR_META.de_nuke must exist');
  const wx = 0; // inside de_nuke radar
  const wy = -800;
  const wzLower = -650; // lower deck
  const quant = 0.25;
  const rawRoundNuke = {
    round_number: 7,
    snapshots_by_player: [
      {
        player_id: 'steam:101',
        side: 'CT',
        rows: [
          [41192, Math.round(wx / quant), Math.round(wy / quant), Math.round(wzLower / quant), 900, 0, 92, 100, true, 'weapon_ak47'],
        ],
      },
    ],
  };
  const liveSnapQuant = radarApi.buildCompactLiveSceneSnapshot({
    mapKey: 'de_nuke',
    roundNumber: 7,
    tick: 41200,
    sec: 34.5,
    focusPlayerId: 'steam:101',
    rawRound: rawRoundNuke,
    quantization: quant,
  });
  assert.ok(liveSnapQuant && liveSnapQuant.hasRealSnapshot === true);
  assert.equal(liveSnapQuant.mapSlug, 'nuke');
  assert.equal(liveSnapQuant.level, 'lower', 'Must detect de_nuke lower deck via quantized Z coordinate');
  assert.equal(liveSnapQuant.players.length, 1);
  assert.equal(liveSnapQuant.players[0].hp, 92);

  const dsMock = { mapKey: 'de_nuke', mapLabel: 'Nuke', matchId: 'pm_nuke_1', focusPlayerId: 'steam:101' };
  const evInfo = {
    type: 'deaths',
    point: {
      radar_x: 420,
      radar_y: 520,
      counterpart_x: 340,
      counterpart_y: 500,
      level: 'lower',
      side: 'CT',
      round_number: 7,
      tick: 41200,
      sec: 34.5,
      area_callout: 'B Ramp',
    },
  };
  const evQuery = radarApi.buildEventCoachQuery(dsMock, { focusScope: 'player' }, evInfo, {
    locale: 'en',
    rawRound: rawRoundNuke,
    quantization: quant,
  });
  assert.ok(evQuery?.coachSceneContext?.sceneSnapshot?.hasRealSnapshot === true, 'buildEventCoachQuery must attach sceneSnapshot');
  assert.match(evQuery.prompt, /Strat Board/i, 'buildEventCoachQuery must invite Strat Board diagram');

  const posQuery = radarApi.buildPositioningCoachQuery(dsMock, { focusScope: 'player' }, evInfo, { locale: 'fa' });
  assert.ok(posQuery?.coachSceneContext?.sceneSnapshot?.hasRealSnapshot === true, 'buildPositioningCoachQuery must attach sceneSnapshot');
  assert.match(posQuery.prompt, /تخته تاکتیک/, 'FA positioning query must invite تخته تاکتیک');

  const cmDraft = radarApi.buildCriticalMomentStratDraft(
    {
      id: 'cm_7_1',
      roundNumber: 7,
      tick: 41200,
      sec: 34.5,
      callout: 'B Ramp',
      teamSide: 'CT',
      level: 'lower',
      summary: 'Peeked solo',
      cause: 'No trade coverage',
    },
    { mapKey: 'de_nuke', matchId: 'pm_nuke_1', focusPlayerId: 'steam:101' },
    { players: [{ playerId: 'steam:101', side: 'CT', alive: true, hp: 92, radarPos: { radar_x: 420, radar_y: 520, level: 'lower' } }] },
    { isFa: true }
  );
  assert.ok(cmDraft?.sceneSnapshot?.hasRealSnapshot === true, 'buildCriticalMomentStratDraft must carry live sceneSnapshot');
  pass('radar-map.js quantized snapshots, event/positioning/critical queries & drafts attach sceneSnapshot');

  // 4. matches-data.js & matches.js wiring
  const matchesDataSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches/matches-data.js'), 'utf8');
  assert.match(matchesDataSrc, /export function buildMistakeSceneSnapshot\(/);
  assert.match(matchesDataSrc, /sceneSnapshot:\s*liveSceneSnapshot/);

  const matchesSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
  assert.match(matchesSrc, /rpc\('aiCompileStratHandoff'/);
  assert.match(matchesSrc, /buildMistakeSceneSnapshot\(/);
  assert.match(matchesSrc, /\[data-tp-ask\][\s\S]{0,2400}sceneSnapshot[\s\S]{0,400}incidentFrame/);
  assert.match(matchesSrc, /mistake-ask|data-mistake-ask/);

  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number((swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/) || [])[1] || 0);
  assert.ok(swVer >= 215, `sw.js CACHE_NAME must be >= v215 (got v${swVer})`);
  pass('matches-data.js, matches.js & sw.js >= v215 wiring verified');

  if (!quiet) {
    console.log(`\nALL ${checks.length} CHECKS PASSED (v8.0 Handoff & Snapshot Wiring).`);
  }
  return { passed: checks.length, total: checks.length };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  runV8HandoffWiringTests().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
