#!/usr/bin/env node
/**
 * MatchMind CS2 v8.0 — Phase 1 Contractual Test (Action 1.2.3)
 * File: /demo-extractor/tests/v8_scene_grounding_test.mjs
 *
 * Verifies all 8 Phase 1 Scene Grounding & Coordinate guarantees:
 *   1. world -> radar [0..1024] conversion across reference maps & invalid bounds rejection
 *   2. Zero unlabeled world coordinates in queries.js (`snapshots` & `utility_throws`)
 *   3. Null-safety of `inventory` / `focusInventory` when telemetry is absent
 *   4. Strict upper/lower deck separation across de_nuke, de_train, de_vertigo
 *   5. Exact side: 'T' (T1..T5) / side: 'CT' (CT1..CT5) fidelity in buildGroundedBeforeScene
 *   6. resolveCalloutAnchor across all 9 maps (171 zones), aliases, fuzzy & angles
 *   7. allowed_visual_mode: 'text_only' fallback & unavailable-safety in tactical_fact_sheet
 *   8. Anti-leak (club 5v5 names) & prototype/range sanitization in sceneSnapshot
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SUPPORTED_CALLOUT_MAPS,
  worldToRadarPoint,
} from '../map_callouts.mjs';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import { validateStratSemanticInvariants } from '../strat_schema_v2.mjs';
import {
  DEFAULT_MAX_PROMPT_CHARS,
  buildSceneGroundingSummary,
  buildTacticalFactSheet,
  formatSceneGroundingSummaryLine,
  formatTacticalFactSheetForPrompt,
} from '../tactical_fact_sheet.mjs';
import {
  MAX_SCENE_SNAPSHOT_BYTES,
  buildCompactSceneSnapshot,
  isValidCoachSceneContext,
  sanitizeCoachSceneContext,
  sanitizeSceneSnapshot,
} from '../../public/js/core/coach-scene-context.js';
import { queryRawArchiveSection } from '../../server/services/demo-insights/queries.js';
import {
  STRAT_TOKEN_ROLE_TAGS,
  sanitizeStratGroundingReport,
  sanitizeStratTokenInventory,
} from '../strat_schema_v2.mjs';
import {
  cloneStratV2Snapshot,
  sanitizeGroundingReportV2,
} from '../../public/js/components/strat-board-state.js';
import { buildTacticalContextBlock, sanitizeSceneSnapshotInput } from '../../server/services/ai-context.js';
import {
  SCENE_FRAME_SOURCES,
  SCENE_INVENTORY_SCOPES,
  TOKEN_ROLE_TAGS,
  buildGroundedBeforeScene,
  buildSceneCapabilityFlags,
  collectRoundUtilityForMoment,
  resolveSceneFrameSource,
  resolveSceneInventoryScope,
  selectSceneInvolvedPlayers,
} from '../../server/services/ai-tools/scene-grounding.js';
import { validateIncidentFrameInput } from '../../server/middleware/input-guard.js';
import { compileStratDiagramToolCall } from '../../server/services/ai-tools/strat-compiler.js';
import {
  CALLOUT_CATALOG,
  CALLOUT_PROMPT_MAX_CHARS,
  getMapCalloutEntries,
  listMapCalloutsForPrompt,
  resolveAngleDegBetweenPoints,
  resolveCalloutAnchor,
} from '../../server/services/ai-tools/callout-catalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function hydrateParsedFixture(fileName) {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', fileName), 'utf8'));
  if (raw.roundTickSideLookup && !(raw.roundTickSideLookup instanceof Map)) {
    raw.roundTickSideLookup = new Map(Object.entries(raw.roundTickSideLookup));
  }
  if (raw.roundTeamStartValues && !(raw.roundTeamStartValues instanceof Map)) {
    raw.roundTeamStartValues = new Map(Object.entries(raw.roundTeamStartValues));
  }
  return raw;
}

export function runV8SceneGroundingTests({ quiet = false } = {}) {
  let passed = 0;
  let failed = 0;

  const check = (name, fn) => {
    try {
      fn();
      passed += 1;
      if (!quiet) console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`  [FAIL] ${name}: ${err?.message || err}`);
    }
  };

  const v4Pair = buildAiPairFromParsed(hydrateParsedFixture('v4_mechanics_replay_reference.parsed.json'));
  const otPair = buildAiPairFromParsed(hydrateParsedFixture('mirage_ot_reference.parsed.json'));

  // Test 1: world -> radar [0..1024] conversion across multiple maps & OOB rejection
  check('1. world -> radar [0..1024] conversion across reference maps & invalid bounds rejection', () => {
    const sampleWorldPoints = [
      ['de_mirage', -1040, -640, -40],
      ['de_anubis', -100, 400, 50],
      ['de_nuke', 640, -960, -720],
      ['de_inferno', 1950, 450, 160],
      ['de_dust2', 1100, 2400, 90],
      ['de_train', -600, -1300, -150],
      ['de_vertigo', -1400, -200, 11850],
    ];
    for (const [mapName, wx, wy, wz] of sampleWorldPoints) {
      const pt = worldToRadarPoint(mapName, wx, wy, wz);
      assert.ok(pt, `${mapName} reference point must resolve`);
      assert.ok(pt.radar_x >= 0 && pt.radar_x <= 1024, `${mapName} radar_x out of bounds: ${pt.radar_x}`);
      assert.ok(pt.radar_y >= 0 && pt.radar_y <= 1024, `${mapName} radar_y out of bounds: ${pt.radar_y}`);
    }
    assert.equal(worldToRadarPoint('de_mirage', 99999, -99999, 0), null, 'Far OOB coords must return null');
    assert.equal(worldToRadarPoint('de_mirage', NaN, 100, 0), null, 'NaN world coord must return null');
  });

  // Test 2: Zero unlabeled world coords in queries.js (`snapshots` & `utility_throws`)
  check('2. queries.js returns radar_1024 coords without bare x/y/z or start_position/end_position', () => {
    const synthDeep = {
      contract: 'cs2-ai-deep',
      contract_version: '2.0.0',
      coordinate_system: { map_name: 'de_mirage', quantization_game_units: 1 },
      replay_asset: { tickrate: 64 },
      players: [{ player_id: 'steam:101', display_name: 'P1', team_id: 'team:initial-ct' }],
      rounds: [
        {
          round_id: 'r1',
          round_number: 1,
          side_by_team: { 'team:initial-ct': 'CT', 'team:initial-t': 'T' },
          events: [],
          utility_throws: [
            {
              throw_id: 'u1',
              player_id: 'steam:101',
              utility_type: 'smokegrenade',
              throw_tick: 1000,
              detonate_tick: 1120,
              start_position: { x: 100, y: -200, z: -120 },
              end_position: { x: -1020, y: -620, z: -40 },
              utility_impact_tier: 'direct_impact',
            },
            {
              throw_id: 'u_oob',
              player_id: 'steam:101',
              utility_type: 'flashbang',
              throw_tick: 1200,
              detonate_tick: 1280,
              start_position: { x: 99999, y: -99999, z: 0 },
              end_position: null,
            },
          ],
          snapshots_by_player: [
            {
              player_id: 'steam:101',
              rows: [[1000, -1020, -620, -40, 900, 0, 100, 100, 1, 'ak47', 1600, 4200]],
            },
          ],
        },
      ],
    };

    const snapRes = queryRawArchiveSection(synthDeep, null, { view: 'snapshots', roundNumber: 1 });
    assert.equal(snapRes.coordinate_space, 'radar_1024');
    assert.equal(snapRes.records.length, 1);
    const sr = snapRes.records[0];
    assert.ok(sr.radar_x >= 0 && sr.radar_x <= 1024);
    assert.ok(sr.radar_y >= 0 && sr.radar_y <= 1024);
    assert.equal(typeof sr.world_x, 'number');
    assert.equal(typeof sr.world_y, 'number');
    assert.equal('x' in sr, false, 'Bare x must not exist in snapshots record');
    assert.equal('y' in sr, false, 'Bare y must not exist in snapshots record');
    assert.equal('z' in sr, false, 'Bare z must not exist in snapshots record');

    const utRes = queryRawArchiveSection(synthDeep, null, { view: 'utility_throws', roundNumber: 1 });
    assert.equal(utRes.coordinate_space, 'radar_1024');
    assert.equal(utRes.records.length, 2);
    const ur = utRes.records[0];
    assert.ok(ur.start_radar.x >= 0 && ur.start_radar.x <= 1024);
    assert.ok(ur.end_radar.y >= 0 && ur.end_radar.y <= 1024);
    assert.equal(typeof ur.world_start_position.x, 'number');
    assert.equal('start_position' in ur, false, 'Bare start_position must not exist');
    assert.equal('end_position' in ur, false, 'Bare end_position must not exist');
    assert.equal(utRes.records[1].start_radar, null, 'OOB utility throw must map to null');
  });

  // Test 3: Null-safety of `inventory` when grenade telemetry is absent
  check('3. inventory stays null when demo lacks grenade telemetry (no 0/false fabrication)', () => {
    const noInvDeep = {
      contract: 'cs2-ai-deep',
      coordinate_system: { map_name: 'de_anubis', quantization_game_units: 1 },
      replay_asset: { tickrate: 64 },
      players: [{ player_id: 'steam:101', display_name: 'NoInv', team_id: 'team:initial-ct' }],
      rounds: [
        {
          round_id: 'r1',
          round_number: 1,
          side_by_team: { 'team:initial-ct': 'CT' },
          events: [],
          snapshots_by_player: [
            {
              player_id: 'steam:101',
              rows: [[5000, -100, 400, 50, 0, 0, 100, 100, 1, 'm4a1_silencer', 2000, 4500]],
            },
          ],
        },
      ],
    };
    const res = queryRawArchiveSection(noInvDeep, null, { view: 'snapshots', roundNumber: 1 });
    assert.equal(res.records[0].inventory, null, 'queries.js must keep inventory null');

    const grounded = buildGroundedBeforeScene({
      mapSlug: 'anubis',
      deepDoc: noInvDeep,
      anchor: { roundNumber: 1, tick: 5000, focusPlayerId: 'steam:101' },
    });
    assert.equal(grounded.available, true);
    assert.equal(grounded.focusInventory, null, 'scene-grounding must preserve null inventory');

    const snapSan = sanitizeSceneSnapshot({
      hasRealSnapshot: true,
      mapSlug: 'anubis',
      level: 'upper',
      roundNumber: 1,
      tick: 5000,
      focusPlayer: { playerId: 'steam:101', side: 'CT', radarX: 512, radarY: 512, inventory: null },
      players: [],
    });
    assert.equal(snapSan.focusPlayer.inventory, null, 'client sanitizer must preserve null inventory');
  });

  // Test 4: Strict upper/lower deck separation across de_nuke, de_train, de_vertigo
  check('4. strict upper/lower deck separation across de_nuke, de_train, and de_vertigo', () => {
    const nukeUpperPt = worldToRadarPoint('de_nuke', 640, -800, -350);
    const nukeLowerPt = worldToRadarPoint('de_nuke', 640, -800, -720);
    assert.equal(nukeUpperPt.level, 'upper');
    assert.equal(nukeLowerPt.level, 'lower');

    const trainUpperPt = worldToRadarPoint('de_train', -900, -1400, 40);
    const trainLowerPt = worldToRadarPoint('de_train', -900, -1400, -200);
    assert.equal(trainUpperPt.level, 'upper');
    assert.equal(trainLowerPt.level, 'lower');

    const vertUpperPt = worldToRadarPoint('de_vertigo', -1400, -200, 11850);
    const vertLowerPt = worldToRadarPoint('de_vertigo', -1400, -200, 11400);
    assert.equal(vertUpperPt.level, 'upper');
    assert.equal(vertLowerPt.level, 'lower');

    // Two-level Nuke scene grounding separates upper & lower players independently
    const nukeDeep = {
      contract: 'cs2-ai-deep',
      coordinate_system: { map_name: 'de_nuke', quantization_game_units: 1 },
      replay_asset: { tickrate: 64 },
      players: [
        { player_id: 'steam:201', display_name: 'BPlanter', team_id: 'team:initial-t' },
        { player_id: 'steam:101', display_name: 'HeavenCT', team_id: 'team:initial-ct' },
      ],
      rounds: [{
        round_number: 4,
        side_by_team: { 'team:initial-ct': 'CT', 'team:initial-t': 'T' },
        events: [{ type: 'bomb', tick: 9000, position: { x: 640, y: -960, z: -720 }, data: { event: 'planted', bombsite: 'B' } }],
        snapshots_by_player: [
          { player_id: 'steam:201', rows: [[9050, 620, -900, -710, 900, 0, 100, 100, 1, 'ak47', 1500, 4000]] },
          { player_id: 'steam:101', rows: [[9050, 1000, -750, -200, -1800, 0, 100, 100, 1, 'm4a1', 2000, 4600]] },
        ],
      }],
    };
    const nukeGrounded = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      deepDoc: nukeDeep,
      anchor: { roundNumber: 4, tick: 9050, focusPlayerId: 'steam:201' },
    });
    assert.equal(nukeGrounded.level, 'lower');
    assert.equal(nukeGrounded.players.find((p) => p.playerId === 'steam:201')?.level, 'lower');
    assert.equal(nukeGrounded.players.find((p) => p.playerId === 'steam:101')?.level, 'upper');
    assert.equal(nukeGrounded.bomb?.level, 'lower');

    // Level-scoped callout prompt lists never mix decks
    const nukeLowerPrompt = listMapCalloutsForPrompt('nuke', 'lower');
    assert.ok(nukeLowerPrompt.includes('B Site') && nukeLowerPrompt.includes('Secret'));
    assert.ok(!nukeLowerPrompt.includes('A Site') && !nukeLowerPrompt.includes('Heaven'));
  });

  // Test 5: Exact side: 'T' and side: 'CT' preservation in buildGroundedBeforeScene (never inverted)
  check('5. buildGroundedBeforeScene preserves exact T/CT sides and valid strat.schema.v2 layers', () => {
    // T-side focus on v4 fixture must NEVER invert T -> CT
    const tScene = buildGroundedBeforeScene({
      mapSlug: 'mirage',
      deepDoc: v4Pair.deep,
      overviewDoc: v4Pair.overview,
      anchor: { roundNumber: 2, tick: 22550, focusPlayerId: 'steam:203' },
    });
    assert.equal(tScene.available, true);
    assert.equal(tScene.grounding_fidelity, 'event_partial');
    assert.equal(tScene.focusPlayer?.side, 'T');
    assert.equal(tScene.focusPlayer?.slotLabel, 'T1');
    for (const p of tScene.players) {
      assert.ok(p.slotLabel.startsWith(p.side), `Slot "${p.slotLabel}" must match side "${p.side}"`);
    }

    // Check OT fixture + fallback 'none'
    const otScene = buildGroundedBeforeScene({
      deepDoc: otPair.deep,
      overviewDoc: otPair.overview,
      anchor: { roundNumber: 3 },
    });
    assert.equal(otScene.available, true);
    assert.equal(otScene.bomb?.state, 'planted');

    const v2Wrap = {
      schema_version: '2.0.0',
      id: 'v8_test_v2_scene',
      scope: 'solo',
      title: 'Grounded Check',
      slug: tScene.mapSlug,
      map: tScene.mapName,
      level: tScene.level,
      side: tScene.focusPlayer.side,
      layers: { ...tScene.layers, suggested: [], timing: [] },
      notes: 'contract test',
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    };
    assert.deepEqual(validateStratSemanticInvariants(v2Wrap), []);

    const noneScene = buildGroundedBeforeScene();
    assert.equal(noneScene.available, false);
    assert.equal(noneScene.grounding_fidelity, 'none');
    assert.equal(noneScene.level, null);
    assert.equal(noneScene.focusInventory, null);
    assert.deepEqual(noneScene.layers, { actual: [], utility: [], sightlines: [] });
  });

  // Test 6: resolveCalloutAnchor on exact names, aliases & multi-level disambiguation across all 9 maps
  check('6. resolveCalloutAnchor covers all 9 maps (171 zones), aliases, fuzzy & sightline angles', () => {
    assert.equal(Object.keys(CALLOUT_CATALOG).length, SUPPORTED_CALLOUT_MAPS.length);
    let total = 0;
    for (const mapName of SUPPORTED_CALLOUT_MAPS) {
      const entries = getMapCalloutEntries(mapName);
      total += entries.length;
      for (const e of entries) {
        const res = resolveCalloutAnchor(mapName, e.name, e.level);
        assert.ok(res, `Failed exact lookup for ${mapName}:${e.name}`);
        assert.equal(res.matchType, 'exact');
        assert.ok(res.radarX >= 0 && res.radarX <= 1024);
        assert.ok(res.radarY >= 0 && res.radarY <= 1024);
      }
      const promptStr = listMapCalloutsForPrompt(mapName);
      assert.ok(promptStr.length > 0 && promptStr.length <= CALLOUT_PROMPT_MAX_CHARS);
    }
    assert.equal(total, 171);

    // Representative aliases across maps + multi-level disambiguation
    assert.equal(resolveCalloutAnchor('mirage', 'Ramp')?.name, 'A Ramp');
    assert.equal(resolveCalloutAnchor('mirage', 'B Apps')?.name, 'B Apartments');
    assert.equal(resolveCalloutAnchor('mirage', 'Mid Window')?.name, 'Window');
    assert.equal(resolveCalloutAnchor('inferno', 'Lib')?.name, 'Library');
    assert.equal(resolveCalloutAnchor('dust2', 'Upper Tuns')?.name, 'Upper Tunnels');
    assert.equal(resolveCalloutAnchor('anubis', 'Canals')?.name, 'Canal');
    assert.equal(resolveCalloutAnchor('ancient', 'Red Room')?.name, 'House');
    assert.equal(resolveCalloutAnchor('overpass', 'Toilets')?.name, 'Bathrooms');
    assert.equal(resolveCalloutAnchor('nuke', 'Ramp', 'lower')?.name, 'Ramp Lower');
    assert.equal(resolveCalloutAnchor('train', 'Brown Halls', 'lower')?.name, 'Brown Halls Lower');
    assert.equal(resolveCalloutAnchor('vertigo', 'Mid', 'lower')?.name, 'Lower Mid');
    assert.equal(resolveCalloutAnchor('mirage', 'nonexistent_callout_xyz'), null);

    // Angle computation helper
    assert.equal(resolveAngleDegBetweenPoints({ x: 100, y: 100 }, { x: 200, y: 100 }), 0);
    assert.equal(resolveAngleDegBetweenPoints({ x: 100, y: 100 }, { x: 100, y: 0 }), -90);
    assert.equal(resolveAngleDegBetweenPoints({ x: 100, y: 100 }, { x: 100, y: 200 }), 90);
  });

  // Test 7: allowed_visual_mode === 'text_only' & unavailable-safety when map/data missing
  check('7. scene_grounding_summary returns text_only without map/data & preserves unavailable', () => {
    const sgTextOnly = buildSceneGroundingSummary({});
    assert.equal(sgTextOnly.allowed_visual_mode, 'text_only');
    assert.equal(sgTextOnly.has_real_snapshot, false);
    assert.equal(sgTextOnly.focus_utility_on_hand, 'unavailable');
    assert.equal(sgTextOnly.alive_counts, 'unavailable');
    assert.equal(sgTextOnly.bomb_state, 'unavailable');

    const sgCalloutOnly = buildSceneGroundingSummary({
      mapName: 'de_mirage',
      hasMatchData: true,
    });
    assert.equal(sgCalloutOnly.allowed_visual_mode, 'callout_only');

    const sgFull = buildSceneGroundingSummary({
      mapName: 'de_nuke',
      hasMatchData: true,
      sceneSnapshot: {
        hasRealSnapshot: true,
        mapSlug: 'nuke',
        level: 'lower',
        focusPlayer: { side: 'T', callout: 'B Site', inventory: null },
        players: [{ side: 'T', radarX: 500, radarY: 500 }],
      },
    });
    assert.equal(sgFull.allowed_visual_mode, 'full_before_after');
    assert.equal(sgFull.level, 'lower');
    assert.equal(sgFull.focus_utility_on_hand, 'unavailable', 'Null snapshot inventory must stay unavailable');

    const line = formatSceneGroundingSummaryLine(sgTextOnly);
    assert.ok(line.length <= 400);
    assert.ok(line.includes('mode=text_only'));
    assert.ok(!line.includes('smoke=0'), 'Must not fabricate 0 when inventory missing');

    const sheet = buildTacticalFactSheet({});
    assert.equal(sheet.scene_grounding_summary.allowed_visual_mode, 'text_only');
    const prompt = formatTacticalFactSheetForPrompt(sheet);
    assert.ok(prompt.length <= DEFAULT_MAX_PROMPT_CHARS + 450);
  });

  // Test 8: Anti-leak (club 5v5 names) & security sanitization in sceneSnapshot
  check('8. sanitizeSceneSnapshotInput blocks club 5v5 leaks, prototype keys & OOB coords', () => {
    const protoPolluted = JSON.parse('{"hasRealSnapshot":true,"__proto__":{"polluted":true}}');
    assert.equal(sanitizeSceneSnapshotInput(protoPolluted), null, 'Prototype pollution keys must be rejected completely');

    const leakyPayload = {
      hasRealSnapshot: true,
      mapSlug: 'mirage',
      level: 'upper',
      roundNumber: 5,
      tick: 32000,
      sec: 24.5,
      focusPlayer: {
        playerId: 'steam:777',
        side: 'CT',
        radarX: 438,
        radarY: 470,
        yawDeg: -90,
        hp: 100,
        callout: 'Window بهاره',
        inventory: { has_smoke: true, has_flash: 1, has_molotov: false, has_he: true, source: 'snapshot' },
      },
      players: [
        { slotLabel: 'بهاره ۱', playerId: 'steam:777', side: 'CT', radarX: 438, radarY: 470, level: 'upper', yawDeg: -90, hp: 100 },
        { slotLabel: 'فرتنگ ۲', playerId: 'steam:888', side: 'T', radarX: 572, radarY: 452, level: 'upper', yawDeg: 90, hp: 80 },
        { slotLabel: 'Bahareh Five', playerId: 'steam:889', side: 'T', radarX: 600, radarY: 460, level: 'upper', yawDeg: 0, hp: 90 },
        { slotLabel: 'BadOOBWithSide', side: 'T', radarX: 2500, radarY: 400, level: 'upper', hp: 100 },
        { radarX: 2500, radarY: 400 },
      ],
    };

    const cleanSolo = sanitizeSceneSnapshotInput(leakyPayload, {
      coachingMode: 'solo_pro',
      dynamicClubTerms: ['Bahareh Five', 'Fartang Club'],
    });
    assert.ok(cleanSolo);
    const serialized = JSON.stringify(cleanSolo);
    assert.ok(!/بهار[هة]|فرتن[گك]|Bahareh Five/i.test(serialized), 'Club terms must not leak in solo_pro');
    assert.equal(cleanSolo.players.length, 4, 'Coords-only OOB player must be dropped');
    assert.equal(cleanSolo.players[0].slotLabel, 'CT1');
    assert.equal(cleanSolo.players[1].slotLabel, 'T2');
    assert.equal(cleanSolo.players[2].slotLabel, 'T3');
    assert.equal(cleanSolo.players[3].radarX, null, 'OOB radarX=2500 must be nulled');
    assert.equal(cleanSolo.players[3].radarY, null, 'OOB radarY pair must be nulled with invalid radarX');

    assert.equal(sanitizeSceneSnapshotInput(null), null);
    const nanFocus = sanitizeSceneSnapshotInput({
      hasRealSnapshot: true,
      focusPlayer: { radarX: NaN, radarY: 100, side: 'CT', hp: Infinity, yawDeg: 999 },
      players: [],
    });
    assert.equal(nanFocus.focusPlayer.radarX, null, 'NaN radarX must be rejected');
    assert.equal(nanFocus.focusPlayer.radarY, null, 'radarY must be nulled when radarX is invalid');
    assert.equal(nanFocus.focusPlayer.hp, null, 'Infinity hp must be rejected');
    assert.equal(nanFocus.focusPlayer.yawDeg, null, 'Out-of-range yawDeg must be rejected');
    assert.equal(
      sanitizeSceneSnapshotInput({ hasRealSnapshot: true, focusPlayer: { radarX: NaN, radarY: 100 }, players: [] }).focusPlayer,
      null
    );

    // Verify CoachSceneContext client compaction stays strictly <= MAX_SCENE_SNAPSHOT_BYTES (3072B)
    const manyPlayers = Array.from({ length: 14 }, (_, idx) => ({
      slotLabel: `${idx < 7 ? 'CT' : 'T'}${(idx % 5) + 1}`,
      playerId: `steam:player_${idx}_${'x'.repeat(30)}`,
      side: idx < 7 ? 'CT' : 'T',
      radarX: 200 + idx * 30,
      radarY: 300 + idx * 20,
      level: 'upper',
      yawDeg: 45,
      hp: 100,
      isBombCarrier: idx === 7,
      activeWeapon: 'weapon_ak47_long_skin_name',
      callout: 'Long Callout Name Example',
    }));
    const compact = buildCompactSceneSnapshot({
      hasRealSnapshot: true,
      mapSlug: 'mirage',
      level: 'upper',
      roundNumber: 4,
      tick: 12000,
      sec: 15.2,
      focusPlayer: { playerId: 'steam:player_0', side: 'CT', radarX: 200, radarY: 300, hp: 100 },
      players: manyPlayers,
      activeUtility: Array.from({ length: 16 }, (_, j) => ({ kind: 'smoke', radarX: 300 + j * 10, radarY: 400, level: 'upper', radiusPx: 28 })),
    });
    assert.ok(compact);
    assert.ok(compact.players.length <= 10);
    assert.ok(compact.activeUtility.length <= 12);
    assert.ok(Buffer.byteLength(JSON.stringify(compact), 'utf8') <= MAX_SCENE_SNAPSHOT_BYTES);

    const ctx = sanitizeCoachSceneContext({
      sourcePage: 'replay_2d',
      matchId: 'm_1',
      sceneSnapshot: compact,
    });
    assert.equal(isValidCoachSceneContext(ctx), true);
  });

  // Test 9: v8.1 Action 8.1.3 — frame_source, inventory_scope & legacy demo honesty flags
  check('9. v8.1 capability flags (frame_source, inventory_scope) stay strictly null-safe & anti-spoof', () => {
    assert.deepEqual([...SCENE_FRAME_SOURCES], ['incident_frame', 'deep_snapshot', 'event_partial', 'none']);
    assert.deepEqual([...SCENE_INVENTORY_SCOPES], ['all_alive', 'victim_only', 'unavailable']);

    // Frame source normalization
    assert.equal(resolveSceneFrameSource('live_snapshot'), 'incident_frame');
    assert.equal(resolveSceneFrameSource('deep_snapshot'), 'deep_snapshot');
    assert.equal(resolveSceneFrameSource('event_partial'), 'event_partial');
    assert.equal(resolveSceneFrameSource(null), 'none');
    assert.equal(resolveSceneFrameSource('bogus_value'), 'none');

    // Empty / missing scene stays honestly unavailable (never true / [] / all_alive)
    const emptyScene = buildGroundedBeforeScene({ mapSlug: 'nuke' });
    assert.equal(emptyScene.frame_source, 'none');
    assert.equal(emptyScene.inventory_scope, 'unavailable');
    assert.equal(emptyScene.teammate_inventory_available, false);
    assert.equal(emptyScene.is_legacy_demo, false);
    assert.equal(emptyScene.legacy_reason_code, 'NO_SCENE_DATA');
    assert.ok(typeof emptyScene.legacy_reason_text === 'string' && emptyScene.legacy_reason_text.length > 5);

    // Spoofed client inventory_scope='all_alive' without full player inventory must be downgraded
    const spoofedSnap = sanitizeSceneSnapshotInput({
      hasRealSnapshot: true,
      mapSlug: 'nuke',
      level: 'upper',
      inventory_scope: 'all_alive',
      focusPlayer: {
        playerId: 'steam:1',
        side: 'T',
        radarX: 400,
        radarY: 500,
        inventory: { has_smoke: true, has_flash: 1, has_molotov: false, has_he: false },
      },
      players: [
        { playerId: 'steam:1', side: 'T', radarX: 400, radarY: 500, inventory: { has_smoke: true, has_flash: 1, has_molotov: false, has_he: false } },
        { playerId: 'steam:2', side: 'T', radarX: 420, radarY: 510, inventory: null },
      ],
    });
    assert.equal(spoofedSnap.frame_source, 'incident_frame');
    assert.equal(spoofedSnap.inventory_scope, 'victim_only');
    assert.equal(spoofedSnap.teammate_inventory_available, false);

    // Spoofed null inventory with all_alive label on summary stays unavailable
    const sgSpoof = buildSceneGroundingSummary({
      mapName: 'de_nuke',
      hasMatchData: true,
      sceneSnapshot: {
        hasRealSnapshot: true,
        mapSlug: 'nuke',
        inventory_scope: 'all_alive',
        players: [{ side: 'T', radarX: 400, radarY: 500, inventory: null }],
      },
    });
    assert.equal(sgSpoof.frame_source, 'incident_frame');
    assert.equal(sgSpoof.inventory_scope, 'unavailable');
    assert.equal(sgSpoof.teammate_inventory_available, false);
    assert.equal(sgSpoof.is_legacy_demo, true);
    assert.equal(sgSpoof.legacy_reason_code, 'INVENTORY_UNAVAILABLE');
    const sgLine = formatSceneGroundingSummaryLine(sgSpoof);
    assert.ok(sgLine.includes('frame=incident_frame'));
    assert.ok(sgLine.includes('inv=unavailable'));

    // Full all-alive inventory verified accurately
    const fullScope = resolveSceneInventoryScope({
      players: [
        { isFocus: true, inventory: { has_smoke: true, has_flash: 1 } },
        { isFocus: false, inventory: { has_smoke: false, has_flash: 0 } },
      ],
    });
    assert.equal(fullScope, 'all_alive');
    const fullCaps = buildSceneCapabilityFlags({ frameSource: 'incident_frame', inventoryScope: fullScope, locale: 'en' });
    assert.equal(fullCaps.teammate_inventory_available, true);
    assert.equal(fullCaps.is_legacy_demo, false);
    assert.equal(fullCaps.legacy_reason_code, null);
    assert.equal(fullCaps.legacy_reason_text, null);

    // Legacy victim-only demo through buildGroundedBeforeScene & compiler grounding_report
    const legacyEventDeep = {
      map_name: 'de_nuke',
      rounds: [{
        round_number: 6,
        events: [{
          type: 'kill',
          tick: 43196,
          actor_id: 'steam:ct1',
          side: 'CT',
          position: { x: 400, y: -1100, z: -400 },
          target_ids: ['steam:t1'],
          target_position: { x: 250, y: -1150, z: -400 },
          data: {
            attacker_side: 'CT',
            victim_side: 'T',
            alive_inventories_scope: 'victim_only',
            death_inventory: ['weapon_smokegrenade'],
          },
        }],
      }],
    };
    const legacySceneEn = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      deepDoc: legacyEventDeep,
      anchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:t1' },
      locale: 'en',
    });
    assert.equal(legacySceneEn.frame_source, 'event_partial');
    assert.equal(legacySceneEn.inventory_scope, 'victim_only');
    assert.equal(legacySceneEn.teammate_inventory_available, false);
    assert.equal(legacySceneEn.is_legacy_demo, true);
    assert.equal(legacySceneEn.legacy_reason_code, 'LEGACY_DEMO_VICTIM_ONLY_INVENTORY');
    assert.ok(/victim-only/i.test(legacySceneEn.legacy_reason_text));

    const compiled = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6',
        problemSummary: 'Untraded death',
        correctionSummary: 'Tighten spacing',
        sourceAnchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:t1' },
        actions: [{ kind: 'hold_angle', step: 1, side: 'T', actorLabel: 'T1', atCallout: 'Trophy', aimAtCallout: 'Squeaky', reason: 'Hold swing' }],
      },
      deepDoc: legacyEventDeep,
      locale: 'en',
    });
    assert.equal(compiled.groundingReport.frame_source, 'event_partial');
    assert.equal(compiled.groundingReport.inventory_scope, 'victim_only');
    assert.equal(compiled.groundingReport.legacy_reason_code, 'LEGACY_DEMO_VICTIM_ONLY_INVENTORY');
    assert.ok(compiled.groundingReport.inventory_note && compiled.groundingReport.inventory_note.length > 10);

    // Server/client grounding_report sanitizer parity + enum rejection
    const cleanRepSrv = sanitizeStratGroundingReport({
      snapped_count: 0,
      rejected_count: 0,
      frame_source: 'event_partial',
      inventory_scope: 'victim_only',
      legacy_reason_code: 'LEGACY_DEMO_VICTIM_ONLY_INVENTORY',
      inventory_note: 'Victim only <script>note</script>',
    });
    const cleanRepCli = sanitizeGroundingReportV2({
      snapped_count: 0,
      rejected_count: 0,
      frame_source: 'event_partial',
      inventory_scope: 'victim_only',
      legacy_reason_code: 'LEGACY_DEMO_VICTIM_ONLY_INVENTORY',
      inventory_note: 'Victim only <script>note</script>',
    });
    assert.equal(cleanRepSrv.frame_source, 'event_partial');
    assert.equal(cleanRepCli.frame_source, 'event_partial');
    assert.equal(cleanRepSrv.inventory_scope, 'victim_only');
    assert.equal(cleanRepCli.inventory_scope, 'victim_only');
    assert.ok(!cleanRepSrv.inventory_note.includes('<'));
    assert.ok(!cleanRepCli.inventory_note.includes('<'));
    assert.equal(sanitizeStratGroundingReport({ frame_source: 'guessed', inventory_scope: 'magic' }), null);
    assert.equal(sanitizeGroundingReportV2({ frame_source: 'guessed', inventory_scope: 'magic' }), null);

    // buildTacticalContextBlock surfaces honest legacy reason note
    const ctxBlockFa = buildTacticalContextBlock({
      coachSceneContext: {
        source_page: 'matches',
        mapName: 'de_nuke',
        roundNumber: 6,
        sceneSnapshot: spoofedSnap,
      },
    }, { locale: 'fa' });
    assert.ok(ctxBlockFa.includes('frame=incident_frame'));
    assert.ok(ctxBlockFa.includes('inv=victim_only'));
    assert.ok(ctxBlockFa.includes('هم‌تیمی‌های زنده'));
  });

  // Test 10: v8.1 Action 8.1.4 — Priority 1 incident_frame & selectSceneInvolvedPlayers()
  check('10. v8.1 incident_frame takes Priority 1 and keeps ONLY scene-involved players', () => {
    const nukeDeepR6 = {
      coordinate_system: { map_name: 'de_nuke', quantization_game_units: 1 },
      replay_asset: { tickrate: 64 },
      players: [
        { player_id: 'steam:benny', display_name: 'Cpt.Benny14', side: 'T' },
        { player_id: 'steam:shurd', display_name: 'shurdaslakt', side: 'CT' },
        { player_id: 'steam:mate', display_name: 'NearMate', side: 'T' },
        { player_id: 'steam:yard', display_name: 'YardLurker', side: 'T' },
        { player_id: 'steam:lower', display_name: 'LowerAnchor', side: 'CT' },
      ],
      rounds: [{
        round_number: 6,
        boundaries: { live_start_tick: 41000 },
        events: [
          // Unrelated early kill well outside [-3s..+1s]
          {
            type: 'kill',
            tick: 41300,
            actor_id: 'steam:yard',
            side: 'T',
            position: { x: 1100, y: -2200, z: -415 },
            target_ids: ['steam:earlyct'],
            target_position: { x: 1200, y: -2300, z: -415 },
            data: { attacker_side: 'T', victim_side: 'CT' },
          },
          // Actual Nuke R6 Trophy kill at tick 43196
          {
            type: 'kill',
            tick: 43196,
            actor_id: 'steam:shurd',
            side: 'CT',
            position: { x: 350, y: -1100, z: -415 },
            target_ids: ['steam:benny'],
            target_position: { x: 250, y: -1150, z: -415 },
            data: {
              attacker_side: 'CT',
              victim_side: 'T',
              support_teammate_ids: ['steam:mate'],
              teammate_utility_by_id: {
                'steam:mate': ['weapon_smokegrenade', 'weapon_flashbang'],
              },
              death_inventory: ['weapon_molotov'],
            },
          },
        ],
      }],
    };

    const incidentFrame = {
      mapName: 'de_nuke',
      roundNumber: 6,
      anchorTick: 43196,
      tickrate: 64,
      players: [
        {
          player_id: 'steam:benny',
          name: 'Cpt.Benny14',
          side: 'T',
          frames: [
            { tick: 43188, x: 250, y: -1150, z: -415, yaw: 35, pitch: 0, health: 100, armor: 100, alive: true, active_weapon: 'ak47' },
            { tick: 43200, x: 248, y: -1152, z: -415, yaw: 0, pitch: 0, health: 0, armor: 0, alive: false, active_weapon: null },
          ],
        },
        {
          player_id: 'steam:shurd',
          name: 'shurdaslakt',
          side: 'CT',
          frames: [
            { tick: 43196, x: 350, y: -1100, z: -415, yaw: -145, pitch: 0, health: 76, armor: 92, alive: true, active_weapon: 'm4a1_silencer' },
          ],
        },
        {
          player_id: 'steam:mate',
          name: 'NearMate',
          side: 'T',
          frames: [
            { tick: 43196, x: 80, y: -1040, z: -415, yaw: 15, pitch: 0, health: 100, armor: 100, alive: true, active_weapon: 'ak47' },
          ],
        },
        // Far away Yard player (> 35m away on upper deck) -> MUST BE DROPPED
        {
          player_id: 'steam:yard',
          name: 'YardLurker',
          side: 'T',
          frames: [
            { tick: 43196, x: 1400, y: -2300, z: -415, yaw: 0, pitch: 0, health: 100, armor: 100, alive: true, active_weapon: 'ak47' },
          ],
        },
        // Different deck CT anchor (lower B) -> MUST BE DROPPED
        {
          player_id: 'steam:lower',
          name: 'LowerAnchor',
          side: 'CT',
          frames: [
            { tick: 43196, x: 300, y: -1120, z: -720, yaw: 90, pitch: 0, health: 100, armor: 100, alive: true, active_weapon: 'm4a1' },
          ],
        },
      ],
    };

    const scene = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      deepDoc: nukeDeepR6,
      incidentFrame,
      anchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
      locale: 'en',
    });

    assert.equal(scene.available, true);
    assert.equal(scene.frame_source, 'incident_frame');
    assert.equal(scene.tick, 43188, 'Victim pre-death frame (<= anchorTick) must be preferred over corpse frame');
    const keptIds = scene.players.map((p) => p.playerId).sort();
    assert.deepEqual(keptIds, ['steam:benny', 'steam:mate', 'steam:shurd'], 'Only victim, killer, and trade candidate belong in Before');
    assert.equal(scene.players.find((p) => p.playerId === 'steam:benny')?.side, 'T');
    assert.equal(scene.players.find((p) => p.playerId === 'steam:shurd')?.side, 'CT');
    assert.equal(scene.players.find((p) => p.playerId === 'steam:mate')?.inventory?.has_smoke, true);
    assert.equal(scene.players.find((p) => p.playerId === 'steam:mate')?.inventory?.has_flash, 1);

    // Mismatched roundNumber incidentFrame must be ignored safely
    const fallbackScene = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      deepDoc: nukeDeepR6,
      incidentFrame: { ...incidentFrame, roundNumber: 12 },
      anchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
    });
    assert.equal(fallbackScene.frame_source, 'event_partial');
    assert.ok(!fallbackScene.players.some((p) => p.playerId === 'steam:yard'), 'Out-of-window Yard kill must be excluded from event_partial');

    // Direct unit check on selectSceneInvolvedPlayers radius filtering
    const directKeep = selectSceneInvolvedPlayers(
      [
        { playerId: 'steam:a', side: 'T', radarX: 500, radarY: 500, level: 'upper', alive: true, isFocus: true },
        { playerId: 'steam:near', side: 'CT', radarX: 560, radarY: 520, level: 'upper', alive: true },
        { playerId: 'steam:far', side: 'CT', radarX: 900, radarY: 900, level: 'upper', alive: true },
      ],
      { mapName: 'de_nuke', isMultiLevel: true, focusPlayerId: 'steam:a' }
    );
    assert.deepEqual(directKeep.map((p) => p.playerId), ['steam:a', 'steam:near']);
  });

  // Test 11: v8.1 Action 8.1.5 — Hard temporal & spatial utility filter (no full-round dump)
  check('11. v8.1 collectRoundUtilityForMoment blocks anchorTick=null dump, r6:u5 Yard flash, expired smoke & far utility', () => {
    const nukeR6UtilityRound = {
      round_number: 6,
      boundaries: { live_start_tick: 41000 },
      events: [
        {
          type: 'kill',
          tick: 43196,
          actor_id: 'steam:shurd',
          side: 'CT',
          radar_position: { x: 526.3, y: 560.7, level: 'upper' },
          target_ids: ['steam:benny'],
          target_radar_position: { x: 471.8, y: 504.7, level: 'upper' },
          data: { attacker_side: 'CT', victim_side: 'T' },
        },
        // Explicit early expire_tick for r6:u1 smoke (expired ~7.2s before death)
        {
          type: 'smoke',
          tick: 41900,
          radar_position: { x: 520, y: 550, level: 'upper' },
          data: { end_tick: 42733 },
        },
        // Active smoke event directly in Squeaky at 43196
        {
          type: 'smoke',
          tick: 42800,
          radar_position: { x: 530, y: 565, level: 'upper' },
          data: { end_tick: 43952 },
        },
        // Active smoke event far away in Yard at 43196 (> 28m from Trophy/Squeaky)
        {
          type: 'smoke',
          tick: 42900,
          radar_position: { x: 750, y: 780, level: 'upper' },
          data: { end_tick: 44052 },
        },
      ],
      utility_throws: [
        // r6:u5: CT flashbang in Yard (~26.6s prior) -> MUST BE BLOCKED
        {
          throw_id: 'r6:u5',
          player_id: 'steam:ct_yard',
          side: 'CT',
          utility_type: 'flashbang',
          throw_tick: 41388,
          detonate_tick: 41492,
          start_radar_position: { x: 558.6, y: 677.3, level: 'upper' },
          end_radar_position: { x: 504.4, y: 739.9, level: 'upper' },
        },
        // r6:u2: T HE grenade (~29.4s prior) -> MUST BE BLOCKED
        {
          throw_id: 'r6:u2',
          player_id: 'steam:benny',
          side: 'T',
          utility_type: 'hegrenade',
          throw_tick: 41212,
          detonate_tick: 41316,
          start_radar_position: { x: 470, y: 500, level: 'upper' },
          end_radar_position: { x: 525, y: 555, level: 'upper' },
        },
        // r6:u1: T smoke expired at 42733 (matched from smoke event end_tick) -> MUST BE BLOCKED
        {
          throw_id: 'r6:u1',
          player_id: 'steam:benny',
          side: 'T',
          utility_type: 'smokegrenade',
          throw_tick: 41800,
          detonate_tick: 41900,
          start_radar_position: { x: 475, y: 505, level: 'upper' },
          end_radar_position: { x: 520, y: 550, level: 'upper' },
        },
        // Active lower-deck smoke directly under Trophy -> MUST BE BLOCKED (wrong deck)
        {
          throw_id: 'r6:u_lower',
          player_id: 'steam:lower_ct',
          side: 'CT',
          utility_type: 'smokegrenade',
          throw_tick: 42900,
          detonate_tick: 43000,
          start_radar_position: { x: 472, y: 505, level: 'lower' },
          end_radar_position: { x: 480, y: 510, level: 'lower' },
        },
        // Active molotov burned out 8s ago (> 7s CS2 duration) -> MUST BE BLOCKED
        {
          throw_id: 'r6:u_old_molly',
          player_id: 'steam:shurd',
          side: 'CT',
          utility_type: 'incgrenade',
          throw_tick: 42600,
          detonate_tick: 42684, // 512 ticks = 8.0s before 43196
          start_radar_position: { x: 526, y: 560, level: 'upper' },
          end_radar_position: { x: 480, y: 515, level: 'upper' },
        },
        // Active recent molotov (3s ago) near Trophy -> MUST BE KEPT
        {
          throw_id: 'r6:u_live_molly',
          player_id: 'steam:shurd',
          side: 'CT',
          utility_type: 'molotov',
          throw_tick: 42960,
          detonate_tick: 43004, // 192 ticks = 3.0s before 43196
          start_radar_position: { x: 526, y: 560, level: 'upper' },
          end_radar_position: { x: 486, y: 520, level: 'upper' },
        },
        // Recent flashbang (0.7s ago) near Trophy -> MUST BE KEPT
        {
          throw_id: 'r6:u_live_flash',
          player_id: 'steam:shurd',
          side: 'CT',
          utility_type: 'flashbang',
          throw_tick: 43100,
          detonate_tick: 43150,
          start_radar_position: { x: 526, y: 560, level: 'upper' },
          end_radar_position: { x: 495, y: 530, level: 'upper' },
        },
        // Recent flashbang in Yard (same tick window, > 28m away) -> MUST BE BLOCKED (spatial)
        {
          throw_id: 'r6:u_far_live_flash',
          player_id: 'steam:ct_yard',
          side: 'CT',
          utility_type: 'flashbang',
          throw_tick: 43100,
          detonate_tick: 43150,
          start_radar_position: { x: 640, y: 740, level: 'upper' },
          end_radar_position: { x: 620, y: 780, level: 'upper' },
        },
        // Undated throw -> MUST BE BLOCKED
        {
          throw_id: 'r6:u_undated',
          player_id: 'steam:benny',
          side: 'T',
          utility_type: 'flashbang',
          throw_tick: null,
          detonate_tick: null,
          start_radar_position: { x: 472, y: 505, level: 'upper' },
          end_radar_position: { x: 500, y: 520, level: 'upper' },
        },
      ],
    };

    const involved = [
      { playerId: 'steam:benny', side: 'T', radarX: 471.8, radarY: 504.7, level: 'upper' },
      { playerId: 'steam:shurd', side: 'CT', radarX: 526.3, radarY: 560.7, level: 'upper' },
    ];

    // 1. Missing anchorTick MUST return empty + UTILITY_ANCHOR_TICK_MISSING (never dump whole round)
    const noAnchorRes = collectRoundUtilityForMoment({
      roundObj: nukeR6UtilityRound,
      anchorTick: null,
      tickrate: 64,
      mapName: 'de_nuke',
      isMultiLevel: true,
      involvedPlayers: involved,
    });
    assert.deepEqual(noAnchorRes.activeUtility, []);
    assert.deepEqual(noAnchorRes.utilityVectors, []);
    assert.ok(noAnchorRes.warnings.includes('UTILITY_ANCHOR_TICK_MISSING'));

    // 2. With anchorTick=43196, only live relevant Trophy/Squeaky utility survives
    const liveRes = collectRoundUtilityForMoment({
      roundObj: nukeR6UtilityRound,
      anchorTick: 43196,
      tickrate: 64,
      mapName: 'de_nuke',
      isMultiLevel: true,
      involvedPlayers: involved,
    });
    const keptVecIds = liveRes.utilityVectors.map((v) => v.throwId).sort();
    assert.deepEqual(keptVecIds, ['r6:u_live_flash', 'r6:u_live_molly']);
    const keptStampKinds = liveRes.activeUtility.map((a) => a.kind).sort();
    assert.deepEqual(keptStampKinds, ['molotov', 'smoke'], 'Only active Squeaky smoke + live molotov stamps belong');
    assert.ok(!keptVecIds.includes('r6:u5'));
    assert.ok(!keptVecIds.includes('r6:u2'));
    assert.ok(!keptVecIds.includes('r6:u1'));
    assert.ok(!keptVecIds.includes('r6:u_lower'));
    assert.ok(!keptVecIds.includes('r6:u_old_molly'));
    assert.ok(!keptVecIds.includes('r6:u_far_live_flash'));
    assert.ok(!keptVecIds.includes('r6:u_undated'));

    // 3. Through buildGroundedBeforeScene with anchor.tick omitted -> zero utility + warning
    const sceneNoTick = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      deepDoc: {
        coordinate_system: { map_name: 'de_nuke' },
        replay_asset: { tickrate: 64 },
        rounds: [nukeR6UtilityRound],
      },
      anchor: { roundNumber: 6, focusPlayerId: 'steam:benny' },
    });
    assert.equal(sceneNoTick.layers.utility.length, 0, 'No full-round utility dump when anchorTick is null');
    assert.ok(Array.isArray(sceneNoTick.warnings) && sceneNoTick.warnings.includes('UTILITY_ANCHOR_TICK_MISSING'));
  });

  // Test 12: v8.1 Action 8.1.6 — Mandatory side, actor_id, display_name, role_tag, level, inventory on every token
  check('12. v8.1 every server token carries side, stable actor_id, display_name, role_tag, level & null-safe inventory', () => {
    assert.deepEqual([...TOKEN_ROLE_TAGS], [...STRAT_TOKEN_ROLE_TAGS]);
    assert.equal(sanitizeStratTokenInventory(null), null);
    assert.equal(sanitizeStratTokenInventory({}), null);

    const nukeDeep = {
      coordinate_system: { map_name: 'de_nuke', quantization_game_units: 1 },
      replay_asset: { tickrate: 64 },
      players: [
        { player_id: 'steam:benny', display_name: 'Cpt.Benny14', side: 'T' },
        { player_id: 'steam:shurd', display_name: 'shurdaslakt', side: 'CT' },
        { player_id: 'steam:mate', display_name: 'NearMate', side: 'T' },
      ],
      rounds: [{
        round_number: 6,
        boundaries: { live_start_tick: 41000 },
        events: [{
          type: 'kill',
          tick: 43196,
          actor_id: 'steam:shurd',
          side: 'CT',
          position: { x: 350, y: -1100, z: -415 },
          target_ids: ['steam:benny'],
          target_position: { x: 250, y: -1150, z: -415 },
          data: {
            attacker_side: 'CT',
            victim_side: 'T',
            support_teammate_ids: ['steam:mate'],
            teammate_utility_by_id: { 'steam:mate': ['weapon_smokegrenade', 'weapon_flashbang'] },
            death_inventory: ['weapon_molotov'],
          },
        }],
      }],
    };
    const incidentFrame = {
      mapName: 'de_nuke',
      roundNumber: 6,
      anchorTick: 43196,
      tickrate: 64,
      players: [
        { player_id: 'steam:benny', name: 'Cpt.Benny14', side: 'T', frames: [{ tick: 43192, x: 250, y: -1150, z: -415, yaw: 30, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:shurd', name: 'shurdaslakt', side: 'CT', frames: [{ tick: 43196, x: 350, y: -1100, z: -415, yaw: -140, health: 80, alive: true, active_weapon: 'm4a1_silencer' }] },
        { player_id: 'steam:mate', name: 'NearMate', side: 'T', frames: [{ tick: 43196, x: 80, y: -1040, z: -415, yaw: 15, health: 100, alive: true, active_weapon: 'ak47' }] },
      ],
    };

    const scene = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      deepDoc: nukeDeep,
      incidentFrame,
      anchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
      locale: 'en',
    });

    const tokens = scene.layers.actual.filter((el) => el.kind === 'token');
    assert.equal(tokens.length, 3);
    for (const tok of tokens) {
      assert.ok(tok.side === 'CT' || tok.side === 'T', 'side is mandatory');
      assert.ok(typeof tok.actor_id === 'string' && tok.actor_id === tok.label, 'stable actor_id matches slot label');
      assert.ok(typeof tok.display_name === 'string' && tok.display_name.length > 0, 'display_name is mandatory');
      assert.ok(TOKEN_ROLE_TAGS.includes(tok.role_tag), `invalid role_tag: ${tok.role_tag}`);
      assert.ok(tok.level === 'upper' || tok.level === 'lower', 'explicit deck level required');
      assert.ok(tok.inventory === null || typeof tok.inventory === 'object', 'inventory must be null or object');
    }

    const bennyTok = tokens.find((t) => t.display_name === 'Cpt.Benny14');
    const shurdTok = tokens.find((t) => t.display_name === 'shurdaslakt');
    const mateTok = tokens.find((t) => t.display_name === 'NearMate');
    assert.equal(bennyTok.side, 'T');
    assert.equal(bennyTok.role_tag, 'victim');
    assert.equal(bennyTok.inventory?.has_molotov, true);
    assert.equal(shurdTok.side, 'CT');
    assert.equal(shurdTok.role_tag, 'killer');
    assert.equal(shurdTok.inventory, null, 'Unknown killer inventory stays strictly null');
    assert.equal(mateTok.side, 'T');
    assert.equal(mateTok.role_tag, 'trade_candidate');
    assert.equal(mateTok.inventory?.has_smoke, true);

    // Compiled strat preserves exact CT/T identity, actor_id, display_name, role_tag across v2 schema & client sanitizer
    const compiled = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Identity',
        problemSummary: 'Untraded death',
        correctionSummary: 'Tighten swing',
        sourceAnchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
        elements: [
          { type: 'token', side: 'CT', display_name: 'shurdaslakt', x: 526, y: 560, level: 'upper' },
        ],
      },
      deepDoc: nukeDeep,
      incidentFrame,
      locale: 'en',
    });
    const sugShurd = compiled.compiledBoardDoc.layers.suggested.find((t) => t.kind === 'token' && t.display_name === 'shurdaslakt');
    assert.ok(sugShurd, 'After token for shurdaslakt must exist');
    assert.equal(sugShurd.side, 'CT');
    assert.equal(sugShurd.actor_id, shurdTok.actor_id, 'actor_id must stay identical between Before and After');
    assert.equal(sugShurd.role_tag, 'killer');
    assert.deepEqual(validateStratSemanticInvariants(compiled.compiledBoardDoc), []);

    // Client sanitizer preserves all new token identity fields without stripping
    const cliDoc = cloneStratV2Snapshot(compiled.compiledBoardDoc);
    const cliShurd = cliDoc.layers.actual.find((t) => t.kind === 'token' && t.display_name === 'shurdaslakt');
    assert.equal(cliShurd.actor_id, shurdTok.actor_id);
    assert.equal(cliShurd.role_tag, 'killer');
    assert.equal(cliShurd.inventory, null);

    // Semantic validator rejects invalid role_tag on tokens
    const badDoc = structuredClone(compiled.compiledBoardDoc);
    badDoc.layers.actual[0].role_tag = 'superhero';
    assert.ok(validateStratSemanticInvariants(badDoc).some((e) => e.includes('role_tag')));
  });

  check('13. v8.2 Action 8.2.5 — input-guard incident_frame_v2, 1-player rejection, unverified smoke drop & REPLAY_FRAMES_REQUIRED', () => {
    const TICK = 43196;
    const validAdaptive = validateIncidentFrameInput({
      schema_version: 'incident_frame_v2',
      matchId: 'match_nuke_r6',
      mapName: 'de_nuke',
      roundNumber: 6,
      anchorTick: TICK,
      tickrate: 64,
      windowStartTick: TICK - 320,
      windowEndTick: TICK + 352,
      window_reason: 'missed_trade_5s_window',
      window_before_sec: 5.0,
      window_after_sec: 5.5,
      is_frozen_snapshot: true,
      causal_events: [
        { tick: TICK, type: 'kill', actor_id: 'steam:shurd', target_id: 'steam:benny' },
        { tick: TICK - 1000, type: 'smoke', end_tick: TICK - 460 },
      ],
      players: [
        {
          player_id: 'steam:benny',
          name: 'Cpt.Benny14',
          side: 'T',
          frames: [{ tick: TICK, x: 471.8, y: 504.7, z: -300, radar_x: 471.8, radar_y: 504.7, level: 'upper', yaw: -42, pitch: 1, health: 100, armor: 100, alive: true, active_weapon: 'ak47' }],
        },
        {
          player_id: 'steam:shurd',
          name: 'shurdaslakt',
          side: 'CT',
          frames: [{ tick: TICK, x: 526.3, y: 560.7, z: -300, radar_x: 526.3, radar_y: 560.7, level: 'upper', yaw: 138, pitch: 0, health: 100, armor: 100, alive: true, active_weapon: 'm4a1_silencer' }],
        },
      ],
    });
    assert.equal(validAdaptive.schema_version, 'incident_frame_v2');
    assert.equal(validAdaptive.window_reason, 'missed_trade_5s_window');
    assert.equal(validAdaptive.is_frozen_snapshot, true);
    assert.equal(validAdaptive.causal_events.length, 2);

    // Rejects invalid schema_version & oversized window_before_sec
    assert.throws(() => validateIncidentFrameInput({
      ...validAdaptive,
      schema_version: 'incident_frame_v999',
    }), /schema_version/i);
    assert.throws(() => validateIncidentFrameInput({
      ...validAdaptive,
      window_before_sec: 99,
    }), /range/i);
    assert.throws(() => validateIncidentFrameInput({
      ...validAdaptive,
      causal_events: [{ tick: TICK, type: 'kill', evil_key: 'bad' }],
    }), /Unexpected field/i);

    // Strict frozen mode WITHOUT incidentFrame MUST return REPLAY_FRAMES_REQUIRED (no fallback!)
    const strictMissing = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
      isFrozenStrictMode: true,
      coachSceneContext: {
        roundNumber: 6,
        tick: TICK,
        sceneSnapshot: {
          hasRealSnapshot: true,
          mapSlug: 'nuke',
          roundNumber: 6,
          tick: TICK,
          level: 'upper',
          focusPlayer: { playerId: 'steam:benny', side: 'T', radarX: 471.8, radarY: 504.7, level: 'upper', yawDeg: -42 },
          players: [
            { playerId: 'steam:benny', side: 'T', radarX: 471.8, radarY: 504.7, level: 'upper', yawDeg: -42 },
            { playerId: 'steam:shurd', side: 'CT', radarX: 526.3, radarY: 560.7, level: 'upper', yawDeg: 138 },
          ],
        },
      },
      anchor: { roundNumber: 6, tick: TICK, focusPlayerId: 'steam:benny' },
    });
    assert.equal(strictMissing.available, false);
    assert.equal(strictMissing.error_code, 'REPLAY_FRAMES_REQUIRED');
    assert.equal(strictMissing.http_status, 422);

    // Strict frozen mode with is_frozen_snapshot: false also returns REPLAY_FRAMES_REQUIRED
    const strictUnfrozen = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
      isFrozenStrictMode: true,
      incidentFrame: { ...validAdaptive, is_frozen_snapshot: false },
      anchor: { roundNumber: 6, tick: TICK, focusPlayerId: 'steam:benny' },
    });
    assert.equal(strictUnfrozen.available, false);
    assert.equal(strictUnfrozen.error_code, 'REPLAY_FRAMES_REQUIRED');

    // Non-strict mode rejects 1-player live_snapshot for team/duel mistake codes
    const onePlayerRejected = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
      coachSceneContext: {
        roundNumber: 6,
        tick: TICK,
        sceneSnapshot: {
          hasRealSnapshot: true,
          mapSlug: 'nuke',
          roundNumber: 6,
          tick: TICK,
          level: 'upper',
          focusPlayer: { playerId: 'steam:benny', side: 'T', radarX: 471.8, radarY: 504.7, level: 'upper' },
          players: [{ playerId: 'steam:benny', side: 'T', radarX: 471.8, radarY: 504.7, level: 'upper' }],
        },
      },
      anchor: { roundNumber: 6, tick: TICK, focusPlayerId: 'steam:benny' },
    });
    assert.equal(onePlayerRejected.available, false);
    assert.equal(onePlayerRejected.error_code, 'INCOMPLETE_SCENE_SNAPSHOT');

    // Live snapshot activeUtility drops expired, far-away, and wrong-deck smokes when deepRound proves expiry
    const cleanedLive = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      deepDoc: {
        match: { map: 'de_nuke', tickrate: 64 },
        rounds: [
          {
            round_number: 6,
            utility_throws: [
              {
                throw_id: 'r6:u1',
                utility_type: 'smokegrenade',
                throw_tick: TICK - 64 * 26,
                detonate_tick: TICK - 64 * 25,
                end_radar_position: { radar_x: 490, radar_y: 520, level: 'upper' },
              },
              {
                throw_id: 'r6:u_active',
                utility_type: 'smokegrenade',
                throw_tick: TICK - 64 * 5,
                detonate_tick: TICK - 64 * 4,
                end_tick: TICK + 64 * 10,
                end_radar_position: { radar_x: 500, radar_y: 530, level: 'upper' },
              },
            ],
            events: [
              {
                event_id: 'r6:s1',
                type: 'smoke',
                tick: TICK - 64 * 25,
                data: { end_tick: TICK - 64 * 7 },
                radar_position: { radar_x: 490, radar_y: 520, level: 'upper' },
              },
            ],
          },
        ],
      },
      coachSceneContext: {
        roundNumber: 6,
        tick: TICK,
        sceneSnapshot: {
          hasRealSnapshot: true,
          mapSlug: 'nuke',
          roundNumber: 6,
          tick: TICK,
          level: 'upper',
          players: [
            { playerId: 'steam:benny', side: 'T', radarX: 471.8, radarY: 504.7, level: 'upper', yawDeg: -42 },
            { playerId: 'steam:shurd', side: 'CT', radarX: 526.3, radarY: 560.7, level: 'upper', yawDeg: 138 },
          ],
          activeUtility: [
            { kind: 'smoke', radarX: 490, radarY: 520, level: 'upper' }, // expired in deepRound!
            { kind: 'smoke', radarX: 820, radarY: 820, level: 'upper' }, // > 28m away!
            { kind: 'smoke', radarX: 480, radarY: 510, level: 'lower' }, // wrong deck!
            { kind: 'smoke', radarX: 500, radarY: 530, level: 'upper' }, // genuinely active!
          ],
        },
      },
      anchor: { roundNumber: 6, tick: TICK, focusPlayerId: 'steam:benny' },
    });
    assert.equal(cleanedLive.available, true);
    assert.equal(cleanedLive.activeUtility.length, 1, `Expected only active smoke, got ${JSON.stringify(cleanedLive.activeUtility)}`);
    assert.equal(Math.round(cleanedLive.activeUtility[0].radarX), 500);
    assert.ok(cleanedLive.warnings.includes('UNVERIFIED_SNAPSHOT_UTILITY_DROPPED'));

    // Strict frozen mode WITH valid adaptive incidentFrame succeeds and preserves metadata
    const strictOk = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
      isFrozenStrictMode: true,
      incidentFrame: validAdaptive,
      anchor: { roundNumber: 6, tick: TICK, focusPlayerId: 'steam:benny' },
    });
    assert.equal(strictOk.available, true);
    assert.equal(strictOk.is_frozen_snapshot, true);
    assert.equal(strictOk.window_reason, 'missed_trade_5s_window');
  });

  if (!quiet) {
    console.log(`\nRESULT: ${failed === 0 ? 'PASSED' : 'FAILED'} (${passed} passed, ${failed} failed)`);
  }
  return { passed, failed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  console.log('\n=== MatchMind CS2 v8.0 — Phase 1 Scene Grounding & Coords Test (1.2.3) ===');
  const { failed } = runV8SceneGroundingTests();
  if (failed > 0) process.exit(1);
}
