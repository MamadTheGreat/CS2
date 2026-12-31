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
import { sanitizeSceneSnapshotInput } from '../../server/services/ai-context.js';
import { buildGroundedBeforeScene } from '../../server/services/ai-tools/scene-grounding.js';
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
