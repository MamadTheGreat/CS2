#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.18: Real End-to-End Regression Test (Nuke R6 on slim deep)
 * (/demo-extractor/tests/v8_2_e2e_nuke_r6_test.mjs)
 *
 * Covers Section 4 of docs/V8_2_GOLDEN_E2E_NUKE_R6.md:
 *   A. Primary E2E path (`slim deep` -> replay hydration -> adaptive incident_frame_v2
 *      -> input-guard validation -> direct-scene Delta Coach -> schema v2 validation
 *      -> normalizeStratDocument -> SVG, Canvas 2D, Steps & HTML FA/EN rendering)
 *   B. Negative assertions:
 *      - Excluded stale/expired/far/lower-deck utility (r6:u1, r6:u5, r6:u2, yard & lower smoke)
 *      - Legacy demo without replay.bin.gz -> 422 REPLAY_FRAMES_REQUIRED (zero 1-player fake scene)
 *      - Malicious patch moving locked enemy `shurdaslakt` -> LOCKED_OPPONENT_VIOLATION (max 1 retry)
 *      - Malicious patch removing/shifting active smoke -> LOCKED_WORLD_STATE_VIOLATION
 *      - AI unavailable (`aiPatchStatus: 'unavailable'`) -> frozen Before only, 0 arrows
 *   C. Complementary adaptive-window scenarios:
 *      - Anubis (`FATAL_TEAM_FLASH` / `BAD_UTILITY`) centers around throwTick & detonateTick
 *      - Mirage OT (`ISOLATED_DEATH` / `DRY_PEEK`, fixture-backed) uses [-5s..+2s] + 4-lock stability
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  MAX_ADAPTIVE_WINDOW_TOTAL_SEC,
  MAX_INCIDENT_FRAME_BYTES,
  buildIncidentFrameWindow,
  buildMistakeSceneSnapshot,
  buildMistakeStratHandoffDraft,
  resolveAdaptiveIncidentWindow,
} from '../../public/js/pages/matches/matches-data.js';
import { validateIncidentFrameInput } from '../../server/middleware/input-guard.js';
import { runDirectSceneDeltaAnalysis } from '../../server/services/ai-tools/direct-scene-coach.js';
import {
  DELTA_LOCK_ERROR_CODES,
  buildImmutableLocksSnapshot,
  enforceDeltaPatchLocks,
} from '../../server/services/ai-tools/delta-patch-validator.js';
import { verifyWorldStateElementsPreserved } from '../../server/services/ai-tools/spatial-validator.js';
import { UNITS_PER_METER } from '../tactical_geometry.mjs';
import { STRAT_SCHEMA_V2_PATH, validateStratDocumentV2OrV1 } from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

const RATE = 64;
const QUANT = 0.25;
const NUKE_R6_TICK = 43196;
const VICTIM_ID = 'steam:76561199571071007';
const KILLER_ID = 'steam:76561199026709796';
const TRADER_ID = 'steam:76561198000000777';

// Nuke radar overview calibration (pos_x=-3453, pos_y=2887, scale=7.0)
function radarToNukeWorld(rx, ry, z = 0) {
  return {
    x: Math.round((-3453 + rx * 7) * 10) / 10,
    y: Math.round((2887 - ry * 7) * 10) / 10,
    z,
  };
}

function makeQuantizedRows({ startTick, endTick, step = 8, wx, wy, wz = 0, yawDeg = 0, hp = 100, weapon = 'weapon_ak47' }) {
  const rows = [];
  for (let tk = startTick; tk <= endTick; tk += step) {
    rows.push([
      tk,
      Math.round(wx / QUANT),
      Math.round(wy / QUANT),
      Math.round(wz / QUANT),
      Math.round(yawDeg * 10),
      -5,
      hp,
      100,
      1,
      weapon,
      3200,
      3900,
    ]);
  }
  return rows;
}

function makeNukeR6UtilityFixtures() {
  return {
    utilityThrows: [
      // 1. Expired smoke r6:u1 (end_tick only on matched smoke event, ~7.2s before death)
      {
        throw_id: 'r6:u1',
        utility_type: 'smokegrenade',
        throw_tick: NUKE_R6_TICK - 64 * 26,
        detonate_tick: NUKE_R6_TICK - 64 * 25,
        end_radar_position: { radar_x: 490, radar_y: 520, level: 'upper' },
      },
      // 2. Far-away Yard smoke (> 28m away from Trophy/Squeaky)
      {
        throw_id: 'r6:u_yard_smoke',
        utility_type: 'smokegrenade',
        throw_tick: NUKE_R6_TICK - 64 * 5,
        detonate_tick: NUKE_R6_TICK - 64 * 4,
        end_radar_position: { radar_x: 780, radar_y: 780, level: 'upper' },
      },
      // 3. Lower-deck smoke directly under Trophy (wrong level)
      {
        throw_id: 'r6:u_lower_smoke',
        utility_type: 'smokegrenade',
        throw_tick: NUKE_R6_TICK - 64 * 4,
        detonate_tick: NUKE_R6_TICK - 64 * 3,
        end_radar_position: { radar_x: 480, radar_y: 510, level: 'lower' },
      },
      // 4. Stale flash r6:u5 in Yard (~26.6s prior)
      {
        throw_id: 'r6:u5',
        utility_type: 'flashbang',
        throw_tick: NUKE_R6_TICK - Math.round(64 * 27.5),
        detonate_tick: NUKE_R6_TICK - Math.round(64 * 26.6),
        end_radar_position: { radar_x: 475, radar_y: 512, level: 'upper' },
      },
      // 5. Stale HE r6:u2 (~29.4s prior)
      {
        throw_id: 'r6:u2',
        utility_type: 'hegrenade',
        throw_tick: NUKE_R6_TICK - Math.round(64 * 30.2),
        detonate_tick: NUKE_R6_TICK - Math.round(64 * 29.4),
        end_radar_position: { radar_x: 482, radar_y: 518, level: 'upper' },
      },
    ],
    extraEvents: [
      {
        event_id: 'r6:s_expired',
        type: 'smoke',
        tick: NUKE_R6_TICK - 64 * 25,
        data: { end_tick: NUKE_R6_TICK - Math.round(64 * 7.2) },
        radar_position: { radar_x: 490, radar_y: 520, level: 'upper' },
      },
    ],
  };
}

function makeNukeR6SlimDeep() {
  const victimW = radarToNukeWorld(471.8, 504.7);
  const killerW = radarToNukeWorld(526.3, 560.7);
  const { utilityThrows, extraEvents } = makeNukeR6UtilityFixtures();
  return {
    match: { map: 'de_nuke', tickrate: RATE },
    metadata: { map: 'de_nuke', tickrate: RATE },
    tick_rate: RATE,
    coordinate_system: { quantization_game_units: QUANT },
    player_index: [
      { player_id: VICTIM_ID, steamid: '76561199571071007', name: 'Cpt.Benny14', team_id: 'team_t', starting_side: 'T' },
      { player_id: KILLER_ID, steamid: '76561199026709796', name: 'shurdaslakt', team_id: 'team_ct', starting_side: 'CT' },
      { player_id: TRADER_ID, steamid: '76561198000000777', name: 'TraderMate', team_id: 'team_t', starting_side: 'T' },
    ],
    players: [
      { steamid: '76561199571071007', name: 'Cpt.Benny14', team: 'T' },
      { steamid: '76561199026709796', name: 'shurdaslakt', team: 'CT' },
      { steamid: '76561198000000777', name: 'TraderMate', team: 'T' },
    ],
    rounds: [
      {
        round_number: 6,
        round_freeze_end_tick: 40000,
        round_end_tick: 46000,
        boundaries: { live_start_tick: 40000, end_tick: 46000 },
        side_by_team: { team_t: 'T', team_ct: 'CT' },
        events: [
          ...extraEvents,
          {
            event_id: 'r6:e77',
            type: 'kill',
            tick: NUKE_R6_TICK,
            actor_id: KILLER_ID,
            target_id: VICTIM_ID,
            target_ids: [VICTIM_ID],
            position: killerW,
            target_position: victimW,
            radar_position: { radar_x: 526.3, radar_y: 560.7, level: 'upper' },
            target_radar_position: { radar_x: 471.8, radar_y: 504.7, level: 'upper' },
            data: {
              weapon: 'm4a1_silencer',
              death_inventory: ['weapon_ak47', 'weapon_smokegrenade', 'weapon_flashbang'],
              support_teammate_ids: [TRADER_ID],
              support_teammate_context: [
                { player_id: TRADER_ID, radar_x: 446.0, radar_y: 522.0, level: 'upper' },
              ],
              alive_inventories_at_death: [
                { player_id: VICTIM_ID, inventory: ['weapon_ak47', 'weapon_smokegrenade', 'weapon_flashbang'] },
                { player_id: TRADER_ID, inventory: ['weapon_ak47'] },
                { player_id: KILLER_ID, inventory: ['weapon_m4a1_silencer'] },
              ],
            },
          },
        ],
        utility_throws: utilityThrows,
        // Real slim deep starts with empty snapshots_by_player!
        snapshots_by_player: [],
      },
    ],
  };
}

/**
 * Simulates client `replay.bin.gz` hydration into `rounds[r6].snapshots_by_player`.
 * Uses walkable Nuke upper-deck coords for nav-grid A* checks while keeping golden radar coords.
 */
function hydrateReplaySnapshots(slimDoc, { killerRadar = { x: 526.3, y: 560.7 }, includeActiveSmoke = false } = {}) {
  const doc = structuredClone(slimDoc);
  const victimW = radarToNukeWorld(471.8, 504.7);
  const traderW = radarToNukeWorld(446.0, 522.0);
  const killerW = radarToNukeWorld(killerRadar.x, killerRadar.y);
  const round = doc.rounds[0];

  round.snapshots_by_player = [
    {
      player_id: VICTIM_ID,
      side: 'T',
      rows: makeQuantizedRows({
        startTick: NUKE_R6_TICK - 512,
        endTick: NUKE_R6_TICK + 448,
        step: 16,
        wx: victimW.x,
        wy: victimW.y,
        wz: 0,
        yawDeg: -42.3,
        weapon: 'weapon_ak47',
      }),
    },
    {
      player_id: KILLER_ID,
      side: 'CT',
      rows: makeQuantizedRows({
        startTick: NUKE_R6_TICK - 512,
        endTick: NUKE_R6_TICK + 448,
        step: 16,
        wx: killerW.x,
        wy: killerW.y,
        wz: 0,
        yawDeg: 140.0,
        weapon: 'weapon_m4a1_silencer',
      }),
    },
    {
      player_id: TRADER_ID,
      side: 'T',
      rows: makeQuantizedRows({
        startTick: NUKE_R6_TICK - 512,
        endTick: NUKE_R6_TICK + 448,
        step: 16,
        wx: traderW.x,
        wy: traderW.y,
        wz: 0,
        yawDeg: -25.0,
        weapon: 'weapon_ak47',
      }),
    },
  ];
  // Ensure exact anchor tick row exists for all three players
  for (const ps of round.snapshots_by_player) {
    if (!ps.rows.some((r) => r[0] === NUKE_R6_TICK)) {
      const ref = ps.rows[0];
      ps.rows.push([NUKE_R6_TICK, ...ref.slice(1)]);
      ps.rows.sort((a, b) => a[0] - b[0]);
    }
  }
  round.alive_inventories_at_death = [
    { tick: NUKE_R6_TICK, player_id: VICTIM_ID, inventory: ['weapon_ak47', 'weapon_smokegrenade', 'weapon_flashbang'] },
    { tick: NUKE_R6_TICK, player_id: TRADER_ID, inventory: ['weapon_ak47'] },
    { tick: NUKE_R6_TICK, player_id: KILLER_ID, inventory: ['weapon_m4a1_silencer'] },
  ];
  if (includeActiveSmoke) {
    round.utility_throws.push({
      throw_id: 'r6:u_live_smoke',
      utility_type: 'smokegrenade',
      throw_tick: NUKE_R6_TICK - 64 * 4,
      detonate_tick: NUKE_R6_TICK - 64 * 3,
      end_tick: NUKE_R6_TICK + 64 * 14,
      end_radar_position: { radar_x: 498.5, radar_y: 531.0, level: 'upper' },
    });
  }
  return doc;
}

function makeMockClient(handler) {
  const calls = [];
  return {
    calls,
    interactions: {
      create: async (req) => {
        calls.push(req);
        return handler(req, calls.length);
      },
    },
  };
}

function createRecorderCanvas2d() {
  const ops = [];
  const state = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    dash: [],
  };
  const ctx = {
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get lineCap() { return state.lineCap; },
    set lineCap(v) { state.lineCap = v; },
    get lineJoin() { return state.lineJoin; },
    set lineJoin(v) { state.lineJoin = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { state.globalAlpha = v; },
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    clearRect: (...a) => ops.push({ op: 'clearRect', a }),
    fillRect: (...a) => ops.push({ op: 'fillRect', a, fillStyle: state.fillStyle }),
    rect: (...a) => ops.push({ op: 'rect', a }),
    roundRect: (...a) => ops.push({ op: 'roundRect', a }),
    beginPath: () => ops.push({ op: 'beginPath' }),
    closePath: () => ops.push({ op: 'closePath' }),
    moveTo: (...a) => ops.push({ op: 'moveTo', a }),
    lineTo: (...a) => ops.push({ op: 'lineTo', a }),
    arc: (...a) => ops.push({ op: 'arc', a }),
    fill: () => ops.push({ op: 'fill', fillStyle: state.fillStyle }),
    stroke: () => ops.push({ op: 'stroke', strokeStyle: state.strokeStyle, dash: [...state.dash] }),
    setLineDash: (arr) => {
      state.dash = Array.isArray(arr) ? arr : [];
      ops.push({ op: 'setLineDash', arr: [...state.dash] });
    },
    drawImage: (...a) => ops.push({ op: 'drawImage', a }),
    measureText: (txt) => ({ width: String(txt || '').length * 7 }),
    fillText: (txt, x, y) => ops.push({
      op: 'fillText',
      txt: String(txt),
      x,
      y,
      textAlign: state.textAlign,
      fillStyle: state.fillStyle,
    }),
    strokeText: (txt, x, y) => ops.push({ op: 'strokeText', txt: String(txt), x, y }),
    save: () => ops.push({ op: 'save' }),
    restore: () => ops.push({ op: 'restore' }),
  };
  return { ctx, ops };
}

function makeSceneCtx(mapName = 'de_nuke', roundNumber = 6, tick = NUKE_R6_TICK, mistakeCode = 'MISSED_TRADE_OPPORTUNITY') {
  const shortMap = String(mapName || '').replace(/^de_/, '');
  return {
    source_page: 'match_mistakes',
    matchId: `pm_${shortMap}_r${roundNumber}`,
    mapName,
    roundNumber,
    tick,
    sec: 32.5,
    callout: mapName === 'de_nuke' ? 'Trophy' : 'Mid',
    level: 'upper',
    mistakeCode,
    focusPlayerId: '76561199571071007',
  };
}

function loadRealRadarMapApi() {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');
  const win = {
    location: { search: '', pathname: '/matches', href: 'https://example.test/matches' },
    document: { createElement: () => ({ getContext: () => null, style: {}, setAttribute() {} }), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { language: 'en' },
    devicePixelRatio: 1,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };
  win.window = win;
  const ctx = vm.createContext({
    window: win,
    document: win.document,
    localStorage: win.localStorage,
    navigator: win.navigator,
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    JSON,
    URLSearchParams,
    Uint8Array,
    Float32Array,
    Int16Array,
    DataView,
    ArrayBuffer,
    TextDecoder,
    TextEncoder,
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(src, ctx, { filename: 'public/radar-map.js' });
  return win.CS2RadarMap;
}

export async function runV82E2eNukeR6Tests({ quiet = false } = {}) {
  const prevWindow = globalThis.window;
  const realRadarApi = loadRealRadarMapApi();
  assert.ok(realRadarApi && typeof realRadarApi.worldToRadarPoint === 'function', 'Real CS2RadarMap.worldToRadarPoint must load');
  globalThis.window = { CS2RadarMap: realRadarApi };
  try {
    return await runE2eChecks({ quiet });
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
}

async function runE2eChecks({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const stratBoardMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/strat-board.js')).href);
  const {
    normalizeStratDocument,
    renderStratBoardSvgMarkup,
    drawStratStateToCanvas2D,
    extractBoardCoachSteps,
    renderStratBoardHtml,
  } = stratBoardMod;

  let passed = 0;
  const pass = (name, detail = '') => {
    passed += 1;
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v8.2 — Golden E2E Nuke R6 Regression (8.2.18) ===');

  const nukeMistake = {
    code: 'MISSED_TRADE_OPPORTUNITY',
    round_number: 6,
    tick: NUKE_R6_TICK,
    event_ids: ['r6:e77'],
    player_id: VICTIM_ID,
    side: 'T',
    area_callout: 'Trophy',
    detail: 'Cpt.Benny14 died; teammate was 5.1m away (~11m walkable path, 1.9s run) on the same level, yet death went untraded within 5s.',
  };

  // --------------------------------------------------------------------------
  // A1. Unhydrated slim deep MUST NOT fabricate a 1-player scene
  // --------------------------------------------------------------------------
  const slimDoc = makeNukeR6SlimDeep();
  assert.deepEqual(slimDoc.rounds[0].snapshots_by_player, [], 'Test MUST start from slim deep (empty snapshots_by_player)');

  const unhydratedFrame = buildIncidentFrameWindow(slimDoc, {
    matchId: 'pm_nuke_r6_slim',
    mapName: 'de_nuke',
    roundNumber: 6,
    anchorTick: NUKE_R6_TICK,
    mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
    adaptive: true,
    includeAdaptiveMeta: true,
  });
  assert.equal(unhydratedFrame, null, 'slim deep without replay hydration must return null incidentFrame');

  const unhydratedSnap = buildMistakeSceneSnapshot(
    nukeMistake,
    slimDoc,
    null,
    { player_id: VICTIM_ID },
    { mapName: 'de_nuke' }
  );
  assert.equal(unhydratedSnap.hasRealSnapshot, false, 'slim deep without replay snapshots must report hasRealSnapshot: false');
  assert.equal(unhydratedSnap.activeUtility.length, 0, 'All 5 stale/expired/far/lower utilities must be excluded even on slim deep');

  const legacyRes = await runDirectSceneDeltaAnalysis({
    payload: { mapSlug: 'nuke', mistakeCode: 'MISSED_TRADE_OPPORTUNITY' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: slimDoc,
    incidentFrame: null,
    scope: 'solo',
    locale: 'fa',
    aiClient: makeMockClient(async () => {
      throw new Error('AI must not be called when replay frames are missing');
    }),
  });
  assert.equal(legacyRes.ok, false);
  assert.equal(legacyRes.beforeReady, false);
  assert.equal(legacyRes.httpStatus, 422);
  assert.equal(legacyRes.errorCode, 'REPLAY_FRAMES_REQUIRED');
  assert.equal(legacyRes.compiledBoardDoc, null);
  pass('A1/B2. Unhydrated slim deep & legacy demo return hasRealSnapshot=false and 422 REPLAY_FRAMES_REQUIRED');

  // --------------------------------------------------------------------------
  // A2. Hydrate replay.bin.gz snapshots -> adaptive incident_frame_v2 -> input-guard
  // --------------------------------------------------------------------------
  // Exact golden kill coords for scene snapshot verification
  const hydratedGolden = hydrateReplaySnapshots(slimDoc, { killerRadar: { x: 526.3, y: 560.7 } });
  const goldenSnap = buildMistakeSceneSnapshot(
    nukeMistake,
    hydratedGolden,
    null,
    { player_id: VICTIM_ID },
    { mapName: 'de_nuke' }
  );
  assert.equal(goldenSnap.hasRealSnapshot, true, 'Hydrated snapshots with yaw must yield hasRealSnapshot: true');
  const snapVictim = goldenSnap.players.find((p) => p.role_tag === 'victim');
  const snapKiller = goldenSnap.players.find((p) => p.role_tag === 'killer');
  const snapTrader = goldenSnap.players.find((p) => p.role_tag === 'trade_candidate');
  assert.ok(snapVictim && snapKiller && snapTrader, 'All 3 actors must resolve in snapshot');
  assert.equal(snapVictim.display_name, 'Cpt.Benny14');
  assert.equal(snapVictim.side, 'T');
  assert.equal(snapVictim.radarX, 471.8);
  assert.equal(snapVictim.radarY, 504.7);
  assert.equal(snapKiller.display_name, 'shurdaslakt');
  assert.equal(snapKiller.side, 'CT');
  assert.equal(snapKiller.radarX, 526.3);
  assert.equal(snapKiller.radarY, 560.7);
  assert.equal(snapTrader.display_name, 'TraderMate');
  assert.equal(snapTrader.side, 'T');
  assert.equal(goldenSnap.activeUtility.length, 0, 'All 5 stale/expired/far/lower utilities (r6:u1, r6:u5, r6:u2, yard, lower) must be excluded');

  const draftHandoff = buildMistakeStratHandoffDraft(
    nukeMistake,
    hydratedGolden,
    null,
    { player_id: VICTIM_ID },
    { mapName: 'de_nuke' },
    'en'
  );
  assert.equal(draftHandoff.stratDraft.beforeElements.filter((e) => e.kind === 'smoke' || e.kind === 'flash' || e.kind === 'he').length, 0);

  // Hydrated window with adaptive causal metadata (walkable killer position for A* checks)
  const hydratedWalkable = hydrateReplaySnapshots(slimDoc, { killerRadar: { x: 542.0, y: 468.0 } });
  const incidentFrame = buildIncidentFrameWindow(hydratedWalkable, {
    matchId: 'pm_nuke_r6',
    mapName: 'de_nuke',
    roundNumber: 6,
    anchorTick: NUKE_R6_TICK,
    mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
    adaptive: true,
    includeAdaptiveMeta: true,
    maxFramesPerPlayer: 8,
  });
  assert.ok(incidentFrame, 'Hydrated slim deep must produce incidentFrame');
  assert.equal(incidentFrame.schema_version, 'incident_frame_v2');
  assert.equal(incidentFrame.window_reason, 'missed_trade_5s_window');
  assert.ok(incidentFrame.window_before_sec >= 5.0, 'window_before_sec must be >= 5.0');
  assert.ok(incidentFrame.window_after_sec >= 5.5, 'window_after_sec must be >= 5.5');
  assert.ok(incidentFrame.window_before_sec + incidentFrame.window_after_sec <= MAX_ADAPTIVE_WINDOW_TOTAL_SEC);
  assert.ok(Buffer.byteLength(JSON.stringify(incidentFrame), 'utf8') <= MAX_INCIDENT_FRAME_BYTES);
  assert.equal(incidentFrame.is_frozen_snapshot, true);
  assert.equal(incidentFrame.players.length, 3);
  for (const pl of incidentFrame.players) {
    assert.ok(pl.frames.some((f) => f.tick === NUKE_R6_TICK), `${pl.name} must preserve exact anchor tick ${NUKE_R6_TICK}`);
  }
  const validatedFrame = validateIncidentFrameInput(incidentFrame);
  assert.equal(validatedFrame.schema_version, 'incident_frame_v2');
  assert.equal(validatedFrame.mapName, 'de_nuke');
  assert.equal(validatedFrame.players.length, 3);
  pass(
    'A2. Hydrated replay.bin.gz builds valid incident_frame_v2 & exact 3-actor Nuke R6 snapshot',
    `bytes=${Buffer.byteLength(JSON.stringify(incidentFrame), 'utf8')}, win=[-${incidentFrame.window_before_sec}s..+${incidentFrame.window_after_sec}s]`
  );

  // --------------------------------------------------------------------------
  // A3. Full direct-scene AI Delta Coach pipeline + Schema v2 + Physics + Excluded Utility
  // --------------------------------------------------------------------------
  const mockValidCoach = makeMockClient(async () => ({
    steps: [
      {
        type: 'function_call',
        id: 'e2e_call_valid',
        name: 'propose_tactical_delta',
        arguments: {
          strategy_choice: 'improve_trader_path',
          summary_reason: 'TraderMate tightens Trophy spacing to immediately trade Cpt.Benny14 against shurdaslakt.',
          patches: [
            {
              op: 'move_friendly',
              player_id: '76561198000000777',
              display_name: 'TraderMate',
              to_x: 462,
              to_y: 500,
              level: 'upper',
              reason: 'TraderMate steps closer to Trophy corner to close the 5.1m gap to Cpt.Benny14.',
            },
            {
              op: 'reaim_friendly',
              player_id: '76561198000000777',
              display_name: 'TraderMate',
              target_enemy_id: '76561199026709796',
              fov_deg: 40,
              reason: 'TraderMate locks angle toward shurdaslakt for an instant refrag.',
            },
          ],
        },
      },
    ],
  }));

  const e2eRes = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY', callout: 'Trophy', title: 'Nuke R6 Trophy Trade E2E' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: hydratedWalkable,
    incidentFrame: validatedFrame,
    scope: 'solo',
    locale: 'en',
    aiClient: mockValidCoach,
  });

  assert.equal(e2eRes.ok, true, `Direct Coach failed: status=${e2eRes.httpStatus} code=${e2eRes.errorCode} warnings=${JSON.stringify(e2eRes.warnings)} err=${e2eRes.error}`);
  assert.equal(e2eRes.beforeReady, true);
  assert.equal(e2eRes.aiPatchStatus, 'applied', `Unexpected aiPatchStatus=${e2eRes.aiPatchStatus}`);
  assert.equal(e2eRes.acceptedPatches.length, 2);
  const compiled = e2eRes.compiledBoardDoc;
  const schemaErrs = validateStratDocumentV2OrV1(compiled, schema);
  assert.deepEqual(schemaErrs, [], `Strat schema v2 errors: ${schemaErrs.join('; ')}`);

  // Verify Before layer: 3 real actors, exact sides, role_tag, yaw_deg, ZERO excluded utility
  const beforeTokens = compiled.layers.actual.filter((el) => el.kind === 'token');
  assert.equal(beforeTokens.length, 3, 'Before must have exact 3 actors');
  const befVictim = beforeTokens.find((t) => t.display_name === 'Cpt.Benny14');
  const befKiller = beforeTokens.find((t) => t.display_name === 'shurdaslakt');
  const befTrader = beforeTokens.find((t) => t.display_name === 'TraderMate');
  assert.ok(befVictim && befVictim.side === 'T' && befVictim.role_tag === 'victim' && Number.isFinite(befVictim.yaw_deg));
  assert.ok(befKiller && befKiller.side === 'CT' && befKiller.role_tag === 'killer' && Number.isFinite(befKiller.yaw_deg));
  assert.ok(befTrader && befTrader.side === 'T' && Number.isFinite(befTrader.yaw_deg));
  const beforeUtils = compiled.layers.actual.filter((el) => el.kind === 'smoke' || el.kind === 'molotov' || el.kind === 'flash' || el.kind === 'he');
  assert.equal(beforeUtils.length, 0, 'Excluded stale smokes, r6:u5 flash & r6:u2 HE must NOT appear in Before');

  // Verify After layer: killer EXACT & locked, zero unowned utility, path does NOT enter killer, real names in steps
  const afterKiller = compiled.layers.suggested.find((el) => el.kind === 'token' && el.display_name === 'shurdaslakt');
  assert.ok(afterKiller, 'shurdaslakt must stay present in After');
  assert.equal(afterKiller.locked, true);
  assert.equal(afterKiller.x, befKiller.x);
  assert.equal(afterKiller.y, befKiller.y);
  assert.equal(afterKiller.yaw_deg, befKiller.yaw_deg);

  const afterUtils = [
    ...compiled.layers.suggested.filter((el) => el.kind === 'smoke' || el.kind === 'molotov' || el.kind === 'flash' || el.kind === 'he'),
    ...(compiled.layers.utility || []),
  ];
  assert.equal(afterUtils.length, 0, 'Zero unowned grenades or stale utilities may appear in After');

  // Corrective arrow must NOT end on top of shurdaslakt (distance > 1.5m on Nuke scale=7)
  const moveArrows = compiled.layers.suggested.filter((el) => el.kind === 'arrow');
  assert.equal(moveArrows.length, 1, 'Expected 1 A* corrective arrow for TraderMate');
  const arrowEnd = moveArrows[0].points[moveArrows[0].points.length - 1];
  const distToKillerUnits = Math.hypot(arrowEnd.x - afterKiller.x, arrowEnd.y - afterKiller.y) * 7.0;
  const distToKillerM = distToKillerUnits / UNITS_PER_METER;
  assert.ok(distToKillerM > 1.5, `Corrective arrow must not send TraderMate into shurdaslakt (${distToKillerM.toFixed(2)}m)`);

  // Execution steps carry real names & CS2 physics (UNITS_PER_METER = 39.3701)
  assert.equal(UNITS_PER_METER, 39.3701);
  const stepsJson = JSON.stringify(compiled.coaching_summary?.steps || []);
  assert.ok(stepsJson.includes('TraderMate'), 'Coaching steps must include real player name TraderMate');
  pass(
    'A3/B1. Direct Coach applies valid Delta Patch, locks shurdaslakt, excludes stale utility & respects A* physics',
    `killerDist=${distToKillerM.toFixed(1)}m, arrows=${moveArrows.length}`
  );

  // --------------------------------------------------------------------------
  // A4. Real client render pipeline: normalizeStratDocument -> SVG, Canvas 2D, Steps & HTML
  // --------------------------------------------------------------------------
  const boardDoc = normalizeStratDocument(compiled);
  const svgBefore = renderStratBoardSvgMarkup(boardDoc, { compareMode: 'before' });
  const svgAfter = renderStratBoardSvgMarkup(boardDoc, { compareMode: 'after' });

  // SVG Before
  assert.ok(svgBefore.includes('data-sb-layer="before"'));
  assert.ok(svgBefore.includes('#0ea5e9') && svgBefore.includes('#f59e0b'), 'SVG Before must distinguish CT & T colors');
  assert.ok(svgBefore.includes('data-sb-role-glyph="victim"') && svgBefore.includes('>✕</text>'));
  assert.ok(svgBefore.includes('data-sb-role-glyph="killer"') && svgBefore.includes('>⌖</text>'));
  assert.ok(
    svgBefore.includes('>Cpt.Benny14</text>') &&
    svgBefore.includes('>shurdaslakt</text>') &&
    svgBefore.includes('>TraderMate</text>'),
    'SVG Before must display all 3 real player names'
  );
  assert.ok((svgBefore.match(/class="cs2-sb-token-fov"/g) || []).length === 3, 'SVG Before must render 3 FOV cones');
  assert.ok(!svgBefore.includes('>T1</text>') && !svgBefore.includes('>CT1</text>'), 'Role-tagged tokens must not show T1/CT1 glyphs');

  // SVG After
  assert.ok(svgAfter.includes('data-sb-layer="after"'));
  assert.ok(svgAfter.includes('data-sb-locked="1"'), 'SVG After must mark locked killer badge');
  assert.ok(svgAfter.includes('cs2-sb-lock-badge'), 'SVG After must draw padlock badge on locked opponent');

  // Canvas 2D
  const { ctx, ops } = createRecorderCanvas2d();
  drawStratStateToCanvas2D(ctx, boardDoc, null, { compareMode: 'overlay', clubMode: false });
  const cTexts = ops.filter((o) => o.op === 'fillText').map((o) => o.txt);
  const cFills = ops.filter((o) => o.op === 'fill').map((o) => o.fillStyle);
  assert.ok(cTexts.includes('Cpt.Benny14') && cTexts.includes('shurdaslakt') && cTexts.includes('TraderMate'), 'Canvas 2D must draw all 3 real names');
  assert.ok(cTexts.includes('✕') && cTexts.includes('⌖'), 'Canvas 2D must draw role glyphs');
  assert.ok(cFills.includes('rgba(14, 165, 233, 0.34)') && cFills.includes('rgba(245, 158, 11, 0.34)'), 'Canvas 2D Before must render translucent CT & T colors');
  assert.ok(cFills.includes('#0ea5e9') && cFills.includes('#f59e0b'), 'Canvas 2D must render CT/T FOV & After colors');

  // Execution steps & HTML (FA + EN)
  const boardSteps = extractBoardCoachSteps(boardDoc);
  assert.ok(boardSteps.length >= 1);
  assert.ok(boardSteps.some((s) => s.displayName === 'TraderMate'), 'Extracted board steps must show real name TraderMate');
  const htmlFa = renderStratBoardHtml({ doc: boardDoc, activeTool: 'select' }, 'fa');
  const htmlEn = renderStratBoardHtml({ doc: boardDoc, activeTool: 'select' }, 'en');
  assert.ok(htmlFa.includes('data-sb-locks-guide') && htmlEn.includes('data-sb-locks-guide'), '4 Immutable Locks guide must render in FA & EN');
  assert.ok(htmlFa.includes('TraderMate') && htmlEn.includes('TraderMate'), 'HTML steps must include real player name');
  pass('A4. SVG, Canvas 2D, Steps & FA/EN HTML render real names, role glyphs, CT/T colors, FOV & lock badges');

  // --------------------------------------------------------------------------
  // B3. Negative: malicious patch moving locked opponent `shurdaslakt`
  // --------------------------------------------------------------------------
  const mockEvilOpp = makeMockClient(async () => ({
    steps: [
      {
        type: 'function_call',
        id: 'call_move_killer',
        name: 'propose_tactical_delta',
        arguments: {
          strategy_choice: 'improve_trader_path',
          summary_reason: 'Attempt to relocate enemy killer.',
          patches: [
            {
              op: 'move_friendly',
              player_id: '76561199026709796',
              display_name: 'shurdaslakt',
              to_x: 615,
              to_y: 495,
              level: 'upper',
              reason: 'Illegal move of shurdaslakt.',
            },
          ],
        },
      },
    ],
  }));
  const oppRes = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: hydratedWalkable,
    incidentFrame: validatedFrame,
    scope: 'solo',
    locale: 'en',
    aiClient: mockEvilOpp,
  });
  assert.equal(oppRes.ok, true);
  assert.equal(oppRes.aiPatchStatus, 'rejected');
  assert.equal(oppRes.selfCorrectionsUsed, 1, 'Must cap Self-Correction at 1');
  assert.ok(
    Array.isArray(oppRes.rejectedReasons) &&
      oppRes.rejectedReasons.some((r) => r?.errorCode === DELTA_LOCK_ERROR_CODES.LOCKED_OPPONENT_VIOLATION),
    `Must reject moving shurdaslakt with LOCKED_OPPONENT_VIOLATION (got: ${JSON.stringify(oppRes.rejectedReasons)})`
  );
  const killerUnchanged = oppRes.compiledBoardDoc.layers.suggested.find((el) => el.kind === 'token' && el.display_name === 'shurdaslakt');
  assert.equal(killerUnchanged.x, befKiller.x);
  assert.equal(killerUnchanged.y, befKiller.y);
  pass('B3. Malicious patch moving shurdaslakt rejected with LOCKED_OPPONENT_VIOLATION (max 1 retry)');

  // --------------------------------------------------------------------------
  // B4. Negative: malicious patch deleting/mutating active smoke
  // --------------------------------------------------------------------------
  const activeSmokeScene = {
    available: true,
    grounding_fidelity: 'live_snapshot',
    frame_source: 'incident_frame',
    mapSlug: 'nuke',
    mapName: 'de_nuke',
    isMultiLevel: true,
    level: 'upper',
    roundNumber: 6,
    tick: NUKE_R6_TICK,
    focusPlayerId: VICTIM_ID,
    players: [
      { playerId: VICTIM_ID, displayName: 'Cpt.Benny14', side: 'T', roleTag: 'victim', radarX: 471.8, radarY: 504.7, level: 'upper', yawDeg: 42.3 },
      { playerId: KILLER_ID, displayName: 'shurdaslakt', side: 'CT', roleTag: 'killer', radarX: 526.3, radarY: 560.7, level: 'upper', yawDeg: -140.0 },
    ],
    activeUtility: [
      { id: 'u_live_smoke', throwId: 'r6:u_live_smoke', kind: 'smoke', radarX: 498.5, radarY: 531.0, level: 'upper', radiusPx: 28, end_tick: NUKE_R6_TICK + 64 * 12 },
    ],
  };
  const smokeDeleteAttempt = enforceDeltaPatchLocks(
    {
      strategy_choice: 'general_friendly_fix',
      remove_world_ids: ['u_live_smoke'],
      patches: [],
    },
    { groundedBefore: activeSmokeScene }
  );
  assert.equal(smokeDeleteAttempt.valid, false);
  assert.ok(smokeDeleteAttempt.errors.some((e) => e.code === DELTA_LOCK_ERROR_CODES.LOCKED_WORLD_STATE_VIOLATION));
  const locksWithSmoke = buildImmutableLocksSnapshot(activeSmokeScene);
  const droppedSmokeCheck = verifyWorldStateElementsPreserved(locksWithSmoke.lockedActiveWorldElements, []);
  assert.equal(droppedSmokeCheck.ok, false);
  assert.equal(droppedSmokeCheck.violations[0].code, DELTA_LOCK_ERROR_CODES.LOCKED_WORLD_STATE_VIOLATION);
  pass('B4. Malicious active smoke deletion rejected with LOCKED_WORLD_STATE_VIOLATION');

  // --------------------------------------------------------------------------
  // B5. Negative: AI unavailable -> frozen Before only, ZERO arrows to map center
  // --------------------------------------------------------------------------
  const unavailRes = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: hydratedWalkable,
    incidentFrame: validatedFrame,
    scope: 'solo',
    locale: 'fa',
    aiClient: null,
    unavailableReason: 'timeout',
  });
  assert.equal(unavailRes.ok, true);
  assert.equal(unavailRes.beforeReady, true);
  assert.equal(unavailRes.aiPatchStatus, 'unavailable');
  assert.equal(unavailRes.compiledBoardDoc.layers.suggested.filter((e) => e.kind === 'arrow').length, 0, 'Must emit zero arrows when AI unavailable');
  const unavailSchemaErrs = validateStratDocumentV2OrV1(unavailRes.compiledBoardDoc, schema);
  assert.deepEqual(unavailSchemaErrs, [], `Unavailable compiledBoardDoc schema errors: ${unavailSchemaErrs.join('; ')}`);
  const unavailServerDoc = {
    ...unavailRes.compiledBoardDoc,
    ai_patch_status: unavailRes.aiPatchStatus,
    unavailable_reason: unavailRes.unavailableReason,
    unavailable_message: unavailRes.message,
    is_coach_draft: true,
  };
  const unavailHtmlFa = renderStratBoardHtml({ doc: normalizeStratDocument(unavailServerDoc), activeTool: 'select' }, 'fa');
  assert.ok(unavailHtmlFa.includes('data-sb-ai-patch-unavailable'), 'Unavailable banner must show in UI');
  pass('B5. AI unavailable returns frozen Before only with 0 movement arrows & unavailable banner');

  // --------------------------------------------------------------------------
  // C1. Complementary: Anubis (FATAL_TEAM_FLASH) adaptive window around throw/detonate ticks
  // --------------------------------------------------------------------------
  const anubisAnchor = 22400;
  const anubisThrow = anubisAnchor - Math.round(RATE * 4.5);
  const anubisDet = anubisAnchor - Math.round(RATE * 1.2);
  const anubisWin = resolveAdaptiveIncidentWindow(
    { code: 'FATAL_TEAM_FLASH', player_id: 'steam:a1', throw_tick: anubisThrow, detonate_tick: anubisDet },
    { round_freeze_end_tick: 18000, round_end_tick: 26000, events: [], utility_throws: [] },
    anubisAnchor,
    RATE
  );
  assert.equal(anubisWin.windowReason, 'utility_causal_window');
  assert.ok(anubisWin.windowBeforeSec > 5.0, 'Anubis flash window must expand past trade default around throwTick');
  assert.ok(anubisWin.windowAfterSec < 5.5, 'Anubis flash window must NOT use fixed 5.5s trade post-window');
  assert.ok(anubisWin.windowDurationSec <= MAX_ADAPTIVE_WINDOW_TOTAL_SEC);
  assert.ok(anubisWin.keyframeTicks.includes(anubisAnchor));
  pass(
    'C1. Anubis FATAL_TEAM_FLASH window centers on throwTick/detonateTick (not 5.5s trade window)',
    `win=[-${anubisWin.windowBeforeSec}s..+${anubisWin.windowAfterSec}s]`
  );

  // --------------------------------------------------------------------------
  // C2. Complementary: Mirage OT (fixture-backed) ISOLATED_DEATH [-5s..+2s] + 4-lock stability
  // --------------------------------------------------------------------------
  const mirageFixture = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/tests/fixtures/mirage_ot_reference.parsed.json'), 'utf8')
  );
  assert.equal(mirageFixture?.header?.map_name, 'de_mirage');
  const mirageAnchor = 31000;
  const mirageDoc = {
    match: { map: mirageFixture.header.map_name, tickrate: mirageFixture.tickRate || 64 },
    tick_rate: mirageFixture.tickRate || 64,
    coordinate_system: { quantization_game_units: QUANT },
    player_index: [
      { player_id: 'steam:101', name: 'MirageVictim', team_id: 'team_t', starting_side: 'T' },
      { player_id: 'steam:201', name: 'MirageEnemy', team_id: 'team_ct', starting_side: 'CT' },
    ],
    rounds: [
      {
        round_number: 27,
        round_freeze_end_tick: 27000,
        round_end_tick: 34000,
        side_by_team: { team_t: 'T', team_ct: 'CT' },
        events: [],
        utility_throws: [],
        snapshots_by_player: [
          {
            player_id: 'steam:101',
            side: 'T',
            rows: makeQuantizedRows({ startTick: mirageAnchor - 448, endTick: mirageAnchor + 256, step: 16, wx: -420, wy: -1280, yawDeg: 90 }),
          },
          {
            player_id: 'steam:201',
            side: 'CT',
            rows: makeQuantizedRows({ startTick: mirageAnchor - 448, endTick: mirageAnchor + 256, step: 16, wx: -200, wy: -920, yawDeg: -90 }),
          },
        ],
      },
    ],
  };
  const mirageFrame = buildIncidentFrameWindow(mirageDoc, {
    matchId: 'pm_mirage_ot_r27',
    mapName: 'de_mirage',
    roundNumber: 27,
    anchorTick: mirageAnchor,
    mistakeCode: 'ISOLATED_DEATH',
    adaptive: true,
    includeAdaptiveMeta: true,
  });
  assert.ok(mirageFrame);
  assert.equal(mirageFrame.window_reason, 'duel_positioning_window');
  assert.equal(mirageFrame.window_before_sec, 5.0);
  assert.equal(mirageFrame.window_after_sec, 2.0);
  const mirageValidated = validateIncidentFrameInput(mirageFrame);
  const mirageLocks = buildImmutableLocksSnapshot({
    mapSlug: 'mirage',
    mapName: 'de_mirage',
    isMultiLevel: false,
    level: 'upper',
    roundNumber: 27,
    tick: mirageAnchor,
    focusPlayerId: 'steam:101',
    players: [
      { playerId: 'steam:101', displayName: 'MirageVictim', side: 'T', roleTag: 'victim', radarX: 550, radarY: 540, level: 'upper', inventory: null },
      { playerId: 'steam:201', displayName: 'MirageEnemy', side: 'CT', roleTag: 'killer', radarX: 600, radarY: 470, level: 'upper', inventory: null },
    ],
    activeUtility: [],
  });
  assert.equal(Object.isFrozen(mirageLocks), true);
  assert.equal(mirageLocks.lockedOpponents.length, 1);
  assert.equal(mirageLocks.mapGeometryMeta.is_multi_level, false);
  assert.equal(mirageValidated.mapName, 'de_mirage');
  pass('C2. Mirage OT fixture ISOLATED_DEATH uses [-5s..+2s] window with 4 frozen immutable locks');

  if (!quiet) console.log(`\nPASSED: ${passed}/${passed} v8.2 Golden E2E Nuke R6 checks`);
  return { passed, total: passed };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  runV82E2eNukeR6Tests().catch((err) => {
    console.error('❌ v8_2_e2e_nuke_r6_test failed:', err);
    process.exitCode = 1;
  });
}
