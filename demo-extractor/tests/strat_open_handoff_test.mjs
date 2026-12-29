#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.3.2 Strat Board Open Handoff Test
 *
 * Verifies:
 *   1. window.CS2RadarMap.buildRadarEventStratDraft handles kills (actor/counterpart + yaw),
 *      utility (in-flight throw vector + landing smoke stamp), and bomb_plants (planted bomb + carrier),
 *      enforces upper deck on single-level maps and lower deck on de_nuke, and feeds cleanly into
 *      buildStratSceneFromReplayMoment to produce schema-valid v2 docs.
 *   2. radar-map.js renders data-fs-action="open-event-strat" when hasStratBoard is true and
 *      routes clicks through callbacks.onOpenStratBoard(built.stratDraft, built.eventMoment, null).
 *   3. matches-views.js emits data-mistake-strat inside .match-mistake-card__actions.
 *   4. matches.js defines openStratBoardFromMatchHandoff, uses it across all 3 UI surfaces
 *      (critical moment card, radar event side panel, mistake card), merges coach suggested layers
 *      with real replay frame seeding, and isolates club_lobby from public_user sessions.
 *   5. Symmetric fa/en i18n keys (mistakes.btnOpenStrat, radarReplay.openEventStratBoard),
 *      .cs2-radar-fs__strat-btn CSS, and sw.js CACHE_NAME >= v169.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildStratSceneFromReplayMoment } from '../../public/js/components/strat-board-state.js';
import { STRAT_SCHEMA_V2_PATH, validateStratDocumentV2OrV1 } from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function loadRadarMapApi() {
  const radarSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');
  const sandbox = {
    window: {},
    document: {
      createElement: () => ({
        setAttribute: () => {},
        appendChild: () => {},
        classList: { add: () => {}, remove: () => {}, toggle: () => {} },
        style: {},
        innerHTML: '',
        addEventListener: () => {},
      }),
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
    },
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
  assert.ok(sandbox.CS2RadarMap, 'CS2RadarMap must attach to window');
  assert.equal(
    typeof sandbox.CS2RadarMap.buildRadarEventStratDraft,
    'function',
    'CS2RadarMap.buildRadarEventStratDraft must be exported'
  );
  return { api: sandbox.CS2RadarMap, src: radarSrc };
}

export function runStratOpenHandoffTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Strat Board Open Handoff Test (5.3.2) ===');

  // 1. Load CS2RadarMap and test buildRadarEventStratDraft across kills, utility, bomb_plants
  const { api: radarApi, src: radarSrc } = loadRadarMapApi();

  // 1a. Kill event on single-level map (de_anubis) — forces upper even if level:'lower' passed
  const killBuilt = radarApi.buildRadarEventStratDraft(
    {
      type: 'kills',
      point: {
        radar_x: 420,
        radar_y: 510,
        level: 'lower',
        side: 'CT',
        round_number: 5,
        tick: 32000,
        area_callout: 'A Main',
        actor_id: 'steam:111',
        actor_name: 'AnchorCT',
        counterpart_x: 520,
        counterpart_y: 510,
        victim_id: 'steam:222',
        victim_name: 'EntryT',
      },
    },
    { mapKey: 'de_anubis', mapLabel: 'Anubis', matchId: 'm_anubis_1' },
    { isFa: false }
  );
  assert.ok(killBuilt && killBuilt.stratDraft && killBuilt.eventMoment, 'kill handoff must build draft + eventMoment');
  assert.equal(killBuilt.eventMoment.level, 'upper', 'Single-level de_anubis must force upper deck');
  assert.equal(killBuilt.eventMoment.players.length, 2, 'Kill event must include actor + counterpart');
  assert.equal(killBuilt.eventMoment.players[0].yaw, 0, 'Facing east (+X) must produce yaw 0');
  assert.equal(killBuilt.stratDraft.sourceContext.source_page, 'radar_overview');
  const killV2 = buildStratSceneFromReplayMoment(
    { match: { match_id: 'm_anubis_1', map: 'de_anubis' } },
    killBuilt.eventMoment,
    killBuilt.eventMoment.focusPlayerId,
    { map: killBuilt.stratDraft.map, matchId: 'm_anubis_1', sourcePage: 'radar_overview' }
  );
  const killVal = validateStratDocumentV2OrV1(killV2, schema);
  assert.deepEqual(killVal, [], `Kill event v2 doc must pass schema: ${killVal.join('; ')}`);
  assert.equal(killV2.level, 'upper');
  assert.equal(killV2.layers.actual.filter((el) => el.kind === 'token').length, 2);
  assert.equal(killV2.layers.sightlines.length, 1);
  assert.equal(killV2.layers.sightlines[0].angle_deg, 0);

  // 1b. Utility event on multi-level de_nuke (lower deck, in-flight throw vector + landing smoke)
  const utilBuilt = radarApi.buildRadarEventStratDraft(
    {
      type: 'utility',
      point: {
        radar_x: 610,
        radar_y: 440,
        origin_x: 410,
        origin_y: 440,
        level: 'lower',
        side: 'T',
        utility_subtype: 'smokegrenade',
        round_number: 9,
        tick: 64100,
        area_callout: 'Lower Ramp',
        actor_id: 'steam:333',
        actor_name: 'SupportT',
      },
    },
    { mapKey: 'de_nuke', mapLabel: 'Nuke', matchId: 'm_nuke_2' },
    { isFa: true }
  );
  assert.ok(utilBuilt, 'utility handoff must succeed');
  assert.equal(utilBuilt.eventMoment.level, 'lower', 'Multi-level de_nuke must preserve lower deck');
  assert.equal(utilBuilt.eventMoment.utilityThrows.length, 1, 'utility throw must produce utilityThrows entry');
  assert.ok(
    utilBuilt.eventMoment.activeUtility.some((u) => u.state === 'in_flight') &&
      utilBuilt.eventMoment.activeUtility.some((u) => u.state === 'active_smoke'),
    'utility event with origin must include in_flight and active_smoke'
  );
  const utilV2 = buildStratSceneFromReplayMoment(
    { match: { match_id: 'm_nuke_2', map: 'de_nuke' } },
    utilBuilt.eventMoment,
    utilBuilt.eventMoment.focusPlayerId,
    { map: 'de_nuke', matchId: 'm_nuke_2', sourcePage: 'radar_overview' }
  );
  const utilVal = validateStratDocumentV2OrV1(utilV2, schema);
  assert.deepEqual(utilVal, [], `Utility event v2 doc must pass schema: ${utilVal.join('; ')}`);
  assert.equal(utilV2.level, 'lower');
  assert.equal(utilV2.layers.utility.length, 1, 'Must seed utility_vector');
  assert.equal(utilV2.layers.utility[0].grenade, 'smoke');
  assert.equal(utilV2.layers.actual.some((el) => el.kind === 'smoke'), true);

  // 1c. Bomb plant event
  const bombBuilt = radarApi.buildRadarEventStratDraft(
    {
      type: 'bomb_plants',
      point: {
        radar_x: 350,
        radar_y: 300,
        level: 'upper',
        side: 'T',
        round_number: 12,
        tick: 91200,
        area_callout: 'Bombsite A',
        actor_id: 'steam:444',
        actor_name: 'PlanterT',
      },
    },
    { mapKey: 'de_mirage', mapLabel: 'Mirage', matchId: 'm_mirage_3' },
    { isFa: false }
  );
  assert.ok(bombBuilt, 'bomb plant handoff must succeed');
  assert.equal(bombBuilt.eventMoment.bombState?.status, 'planted');
  assert.equal(bombBuilt.eventMoment.players[0]?.hasBomb, true);
  const bombV2 = buildStratSceneFromReplayMoment(
    { match: { match_id: 'm_mirage_3', map: 'de_mirage' } },
    bombBuilt.eventMoment,
    bombBuilt.eventMoment.focusPlayerId,
    { map: 'de_mirage', matchId: 'm_mirage_3', sourcePage: 'radar_overview' }
  );
  const bombVal = validateStratDocumentV2OrV1(bombV2, schema);
  assert.deepEqual(bombVal, [], `Bomb plant v2 doc must pass schema: ${bombVal.join('; ')}`);
  assert.equal(bombV2.layers.actual.some((el) => el.kind === 'bomb' && el.state === 'planted'), true);
  assert.equal(bombV2.layers.actual.some((el) => el.kind === 'token' && el.is_bomb_carrier === true), true);
  pass('buildRadarEventStratDraft handles kills/utility/bomb_plants & feeds valid v2 docs');

  // 2. Radar side panel button & click wiring
  assert.match(
    radarSrc,
    /data-fs-action="open-event-strat"/,
    'radar-map.js must render open-event-strat button in event side panel'
  );
  assert.match(
    radarSrc,
    /hasStratBoard\s*=\s*false/,
    'renderFsEventSidePanel must accept hasStratBoard parameter'
  );
  assert.match(
    radarSrc,
    /act\s*===\s*'open-event-strat'\s*&&\s*selectedEvent\s*&&\s*hasStratBoard[\s\S]{0,420}callbacks\.onOpenStratBoard\(built\.stratDraft,\s*built\.eventMoment,\s*null\)/,
    'open-event-strat click must invoke callbacks.onOpenStratBoard(built.stratDraft, built.eventMoment, null)'
  );
  assert.match(
    radarSrc,
    /data-fs-replay-action="open-critical-strat"/,
    'radar-map.js must keep open-critical-strat auto-pause card action'
  );
  assert.match(
    radarSrc,
    /radarReplay\.openEventStratBoard/,
    'radar-map.js must use i18n key radarReplay.openEventStratBoard'
  );
  pass('radar-map.js side panel & auto-pause card buttons wired to onOpenStratBoard');

  // 3. Mistake card button in matches-views.js
  const matchesViewsSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'public/js/pages/matches/matches-views.js'),
    'utf8'
  );
  assert.match(
    matchesViewsSrc,
    /class="match-mistake-card__actions"[\s\S]{0,700}data-mistake-strat="/,
    'matches-views.js must emit data-mistake-strat inside .match-mistake-card__actions'
  );
  assert.match(
    matchesViewsSrc,
    /mistakes\.btnOpenStrat/,
    'matches-views.js must use i18n key mistakes.btnOpenStrat'
  );
  pass('matches-views.js renders data-mistake-strat button on round mistake cards');

  // 4. matches.js unified handoff helper & club isolation
  const matchesSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
  assert.match(
    matchesSrc,
    /const\s+openStratBoardFromMatchHandoff\s*=\s*\(/,
    'matches.js must define openStratBoardFromMatchHandoff'
  );
  const handoffCalls = matchesSrc.match(/openStratBoardFromMatchHandoff\s*\(/g) || [];
  assert.ok(
    handoffCalls.length >= 3,
    `Expected at least 3 call sites of openStratBoardFromMatchHandoff, got ${handoffCalls.length}`
  );
  assert.match(
    matchesSrc,
    /const\s+isClubTarget\s*=\s*Boolean\(m\?\.isClubMatch\s*&&\s*!isPublicUserSession\(\)\s*&&\s*isLobbyMemberSession\(\)\)/,
    'openStratBoardFromMatchHandoff must strictly guard club_lobby from public_user sessions'
  );
  assert.match(
    matchesSrc,
    /setPendingStratBoardDraft\(finalDoc,\s*\{\s*target:\s*isClubTarget\s*\?\s*'club_lobby'\s*:\s*'personal'\s*\}\)/,
    'openStratBoardFromMatchHandoff must store pending draft in isolated target bucket'
  );
  assert.match(
    matchesSrc,
    /target\.closest\('\[data-mistake-strat\]'\)/,
    'matches.js must handle [data-mistake-strat] click events'
  );
  assert.match(
    matchesSrc,
    /buildStratSceneFromReplayMoment\(/,
    'matches.js must call buildStratSceneFromReplayMoment for replay auto-seeding'
  );
  pass('matches.js unifies all 3 Strat Board handoff surfaces with strict solo/club isolation');

  // 5. i18n symmetry, CSS styling, and SW CACHE_NAME >= v169
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const faBtnMatches = i18nSrc.match(/btnOpenStrat\s*:/g) || [];
  const openEvMatches = i18nSrc.match(/openEventStratBoard\s*:/g) || [];
  assert.ok(faBtnMatches.length >= 2, 'mistakes.btnOpenStrat must exist in both fa and en locales');
  assert.ok(openEvMatches.length >= 2, 'radarReplay.openEventStratBoard must exist in both fa and en locales');

  const baseCssSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/css/base.css'), 'utf8');
  assert.match(baseCssSrc, /\.cs2-radar-fs__strat-btn\b/, 'base.css must style .cs2-radar-fs__strat-btn');

  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/);
  assert.ok(swMatch && Number(swMatch[1]) >= 169, `sw.js CACHE_NAME must be >= v169 (found ${swMatch?.[0]})`);
  pass('i18n symmetry, .cs2-radar-fs__strat-btn CSS & sw.js >= v169 verified', `sw=${swMatch[0]}`);

  if (!quiet) {
    console.log(`\nALL ${checks.length} CHECKS PASSED (Action 5.3.2).`);
  }
  return { passed: checks.length, total: checks.length };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  runStratOpenHandoffTests();
}
