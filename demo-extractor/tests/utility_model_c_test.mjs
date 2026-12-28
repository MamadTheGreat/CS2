#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 3 Action 3.3.3 Utility Model C Unit & Pipeline Test Suite
 *
 * Covers all classic CS2 scenarios across all 5 grenade families:
 *   - Molotov/Inc: 0-dmg anti-rush halt (live playerTicks E2E), midair_pop,
 *     high-dmg/kill, empty choke (null), empty non-choke (wasted), missing snapshots (null)
 *   - Smoke: busy choke/sightline denial, pushed_through_smoke (on/off-choke),
 *     preventive sightline cover, midair_pop, empty non-choke, unaffected enemy, missing snapshots
 *   - Flashbang: 2.6s + kill/assist vs 0.3s minimal graze (score: null),
 *     team_flash / self_flash, friendly penalty on mixed flash, missing blind data (null)
 *   - HE Grenade: he_smoke_break (0 dmg), high dmg, chip dmg, 0 dmg empty, null dmg
 *   - Decoy: unverifiable default (score: null), fake_exec_bait, direct dmg
 *   - Multi-level de_nuke vertical isolation (upper smoke ignores lower enemies)
 *   - Batch evaluateRoundUtilityEffectiveness counts & null-excluding average
 *   - node_pipeline.mjs E2E & JSON Schema parity (positive + negative rejections)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import {
  UTILITY_CONFIDENCE_LEVELS,
  UTILITY_IMPACT_TIERS,
  UTILITY_MODEL_VERSION,
  evaluateRoundUtilityEffectiveness,
  evaluateUtilityThrow,
} from '../utility_effectiveness.mjs';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const OVERVIEW_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-overview.schema.json');
const DEEP_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-deep.schema.json');
const INFERNO_TACTICS_PATH = path.join(ROOT_DIR, 'demo-extractor', 'data', 'map_tactics', 'de_inferno.json');
const NUKE_TACTICS_PATH = path.join(ROOT_DIR, 'demo-extractor', 'data', 'map_tactics', 'de_nuke.json');

function radarToWorld(meta, pt, z = 100) {
  return {
    x: meta.pos_x + pt.x * meta.scale,
    y: meta.pos_y - pt.y * meta.scale,
    z,
  };
}

function hydrateFixture(fileName) {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', fileName), 'utf8'));
  if (raw.roundTickSideLookup && !(raw.roundTickSideLookup instanceof Map)) {
    raw.roundTickSideLookup = new Map(Object.entries(raw.roundTickSideLookup));
  }
  if (raw.roundTeamStartValues && !(raw.roundTeamStartValues instanceof Map)) {
    raw.roundTeamStartValues = new Map(Object.entries(raw.roundTeamStartValues));
  }
  return raw;
}

export function runUtilityModelCTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  const inferno = JSON.parse(fs.readFileSync(INFERNO_TACTICS_PATH, 'utf8'));
  const bananaChoke = inferno.choke_points.find((c) => /banana/i.test(c.id)) || inferno.choke_points[0];
  const infernoSightline = inferno.key_sightlines[0];
  const infernoSightlineMid = {
    x: (infernoSightline.from.x + infernoSightline.to.x) / 2,
    y: (infernoSightline.from.y + infernoSightline.to.y) / 2,
    z: 0,
  };
  const emptyCorner = { x: 40, y: 40, z: 0 };

  const nuke = JSON.parse(fs.readFileSync(NUKE_TACTICS_PATH, 'utf8'));
  const nukeUpperChoke = nuke.choke_points.find((c) => c.level === 'upper') || nuke.choke_points[0];

  // 1. Exports & constants contract
  assert.equal(UTILITY_MODEL_VERSION, 'model_c_1.0.0');
  assert.deepEqual([...UTILITY_IMPACT_TIERS], ['direct_impact', 'tactical_denial', 'neutral_insufficient', 'wasted_failed']);
  assert.deepEqual([...UTILITY_CONFIDENCE_LEVELS], ['high', 'medium', 'low', 'none']);
  pass('Exports and Model C tier/confidence constants', UTILITY_MODEL_VERSION);

  // 2. Molotov 0-dmg anti-rush halt (live playerTicks E2E on de_inferno Banana)
  {
    const bananaW = radarToWorld(inferno.radar_meta, bananaChoke.center, 100);
    const approachW = radarToWorld(inferno.radar_meta, { x: bananaChoke.center.x - 10, y: bananaChoke.center.y + 30 }, 100);
    const playerTicks = [];
    for (let t = 640; t <= 1088; t += 32) {
      playerTicks.push({ tick: t, player_id: 't1', side: 'T', x: approachW.x, y: approachW.y, z: 100, alive: true });
      playerTicks.push({ tick: t, player_id: 't2', side: 'T', x: approachW.x + 25, y: approachW.y - 15, z: 100, alive: true });
    }
    const batch = evaluateRoundUtilityEffectiveness({
      mapName: 'de_inferno',
      utilityThrows: [{
        throw_id: 'mol_antirush',
        utility_type: 'molotov',
        side: 'CT',
        detonate_tick: 640,
        end_position: bananaW,
        damage_dealt: 0,
        failed: true,
      }],
      playerTicks,
      playerSides: { t1: 'T', t2: 'T' },
      tickRate: 64,
      windowSec: 6.5,
      options: { space: 'world' },
    });
    const r = batch.by_throw_id.get('mol_antirush');
    assert.equal(r.utility_type, 'molotov_inc');
    assert.equal(r.utility_impact_tier, 'tactical_denial');
    assert.ok(r.utility_score >= 60 && r.utility_score <= 100);
    assert.equal(r.utility_confidence, 'high');
    assert.equal(r.legacy_failed, true);
    assert.equal(r.evidence.choke_id, bananaChoke.id);
    assert.equal(r.evidence.enemy_nearby_count, 2);
    assert.ok(r.reason_tags.includes('zero_direct_dmg'));
    assert.ok(r.reason_tags.includes('enemy_halted'));
    assert.ok(r.reason_tags.includes('choke_denied'));
    assert.ok(r.reason_tags.some((t) => /^rush_delayed_\d+s$/.test(t)));
    pass('Molotov 0-dmg anti-rush halt (live playerTicks E2E)', `tier=${r.utility_impact_tier}, score=${r.utility_score}`);
  }

  // 3. Molotov midair_pop
  {
    const r = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'incgrenade', damage_dealt: 0, popped_midair: true, failed: true },
    });
    assert.equal(r.utility_type, 'molotov_inc');
    assert.equal(r.utility_impact_tier, 'wasted_failed');
    assert.equal(r.utility_score, 8);
    assert.equal(r.utility_confidence, 'high');
    assert.ok(r.reason_tags.includes('midair_pop'));
    pass('Molotov midair_pop classified as wasted_failed', `score=${r.utility_score}`);
  }

  // 4. Molotov high damage & burn kill
  {
    const r = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'molotov', damage_dealt: 62, kills: 1, end_position: bananaChoke.center },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 1, enemy_halted: true, push_delayed_sec: 3.5 },
      options: { space: 'radar' },
    });
    assert.equal(r.utility_impact_tier, 'direct_impact');
    assert.ok(r.utility_score >= 90 && r.utility_score <= 100);
    assert.equal(r.utility_confidence, 'high');
    assert.ok(r.reason_tags.includes('burn_kill'));
    assert.ok(r.reason_tags.includes('direct_burn_dmg'));
    pass('Molotov high damage + burn kill -> direct_impact', `score=${r.utility_score}`);
  }

  // 5. Molotov empty choke vs empty non-choke vs missing snapshots
  {
    const chokeEmpty = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'molotov', damage_dealt: 0, end_position: bananaChoke.center },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 0, confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.equal(chokeEmpty.utility_impact_tier, 'neutral_insufficient');
    assert.equal(chokeEmpty.utility_score, null);
    assert.equal(chokeEmpty.utility_confidence, 'low');
    assert.ok(chokeEmpty.reason_tags.includes('choke_preventive'));

    const openEmpty = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'molotov', damage_dealt: 0, end_position: emptyCorner },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 0, confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.equal(openEmpty.utility_impact_tier, 'wasted_failed');
    assert.equal(openEmpty.utility_score, 20);
    assert.ok(openEmpty.reason_tags.includes('empty_zone'));

    const noSnap = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'molotov', damage_dealt: 0, end_position: bananaChoke.center },
      options: { space: 'radar' },
    });
    assert.equal(noSnap.utility_impact_tier, 'neutral_insufficient');
    assert.equal(noSnap.utility_score, null);
    assert.equal(noSnap.utility_confidence, 'none');
    pass('Molotov empty choke / empty non-choke / missing snapshots', 'null-safe verified');
  }

  // 6. Smoke busy choke retreat vs pushed through (on & off choke) vs preventive sightline
  {
    const busy = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: bananaChoke.center },
      behaviorWindow: {
        has_positional_evidence: true,
        enemy_nearby_count: 3,
        enemy_retreated: true,
        push_delayed_sec: 6.2,
        blocked_sightline_ids: [infernoSightline.id],
        confidence: 'high',
      },
      options: { space: 'radar' },
    });
    assert.equal(busy.utility_impact_tier, 'tactical_denial');
    assert.ok(busy.utility_score >= 80);
    assert.ok(busy.reason_tags.includes('enemy_retreated'));
    assert.ok(busy.reason_tags.includes('sightline_blocked'));

    const pushedOnChoke = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smoke', end_position: bananaChoke.center },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 1, pushed_through_smoke: true, confidence: 'medium' },
      options: { space: 'radar' },
    });
    assert.equal(pushedOnChoke.utility_impact_tier, 'tactical_denial');
    assert.equal(pushedOnChoke.utility_score, 54);
    assert.ok(pushedOnChoke.reason_tags.includes('pushed_through_smoke'));

    const pushedOffChoke = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: emptyCorner },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 1, pushed_through_smoke: true, confidence: 'medium' },
      options: { space: 'radar' },
    });
    assert.equal(pushedOffChoke.utility_impact_tier, 'tactical_denial');
    assert.equal(pushedOffChoke.utility_score, 50);
    assert.ok(!pushedOffChoke.reason_tags.includes('empty_zone'));

    const preventive = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: infernoSightlineMid },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 0, blocked_sightline_ids: [infernoSightline.id], confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.equal(preventive.utility_impact_tier, 'tactical_denial');
    assert.equal(preventive.utility_confidence, 'low');
    assert.equal(preventive.utility_score, 56);
    pass('Smoke busy choke / pushed-through / preventive sightline', `busy=${busy.utility_score}, prev=${preventive.utility_score}`);
  }

  // 7. Smoke midair_pop, empty non-choke, unaffected enemy, missing snapshots
  {
    const midair = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'smoke', popped_midair: true } });
    assert.equal(midair.utility_impact_tier, 'wasted_failed');
    assert.equal(midair.utility_score, 10);

    const empty = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: emptyCorner },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 0, blocked_sightline_ids: [], confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.equal(empty.utility_impact_tier, 'wasted_failed');
    assert.equal(empty.utility_score, 18);
    assert.ok(empty.reason_tags.includes('empty_zone'));

    const unaffected = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: emptyCorner },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 2, blocked_sightline_ids: [], confidence: 'medium' },
      options: { space: 'radar' },
    });
    assert.equal(unaffected.utility_impact_tier, 'wasted_failed');
    assert.ok(unaffected.reason_tags.includes('enemy_unaffected'));
    assert.ok(!unaffected.reason_tags.includes('empty_zone'));

    const noSnap = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: bananaChoke.center },
      options: { space: 'radar' },
    });
    assert.equal(noSnap.utility_impact_tier, 'neutral_insufficient');
    assert.equal(noSnap.utility_score, null);
    assert.equal(noSnap.utility_confidence, 'none');
    pass('Smoke midair / empty / unaffected / missing snapshots', 'all 4 verified');
  }

  // 8. Flashbang 2.6s + kill/assist vs 0.3s minimal graze
  {
    const great = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 2.6, enemies_blinded: 1, kills_after_flash: 1 },
    });
    assert.equal(great.utility_impact_tier, 'direct_impact');
    assert.ok(great.utility_score >= 88 && great.utility_score <= 100);
    assert.equal(great.utility_confidence, 'high');
    assert.ok(great.reason_tags.includes('flash_kill_followup'));

    const assist = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 1.9, flash_assists: 1 },
    });
    assert.equal(assist.utility_impact_tier, 'direct_impact');
    assert.ok(assist.reason_tags.includes('flash_assist'));

    const graze = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 0.3, team_blind_duration_sec: 0 },
    });
    assert.equal(graze.utility_impact_tier, 'neutral_insufficient');
    assert.equal(graze.utility_score, null);
    assert.equal(graze.utility_confidence, 'low');
    assert.ok(graze.reason_tags.includes('minimal_enemy_blind'));
    pass('Flashbang 2.6s+kill / assist vs 0.3s graze (score: null)', `great=${great.utility_score}, graze=null`);
  }

  // 9. Flashbang team_flash / self_flash / mixed penalty / missing blind data
  {
    const teamFlash = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 0, team_blind_duration_sec: 2.1, self_blind_duration_sec: 0 },
    });
    assert.equal(teamFlash.utility_impact_tier, 'wasted_failed');
    assert.ok(teamFlash.reason_tags.includes('team_flash'));
    assert.ok(teamFlash.utility_score <= 22);

    const selfFlash = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 0, self_blind_duration_sec: 1.8 },
    });
    assert.equal(selfFlash.utility_impact_tier, 'wasted_failed');
    assert.ok(selfFlash.reason_tags.includes('self_flash'));

    const mixedClean = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 1.8, team_blind_duration_sec: 0 },
    });
    const mixedPenalty = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 1.8, team_blind_duration_sec: 2.0 },
    });
    assert.ok(mixedPenalty.utility_score < mixedClean.utility_score);
    assert.ok(mixedPenalty.reason_tags.includes('team_flash_penalty'));

    const noData = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'flashbang' } });
    assert.equal(noData.utility_impact_tier, 'neutral_insufficient');
    assert.equal(noData.utility_score, null);
    assert.equal(noData.utility_confidence, 'none');
    pass('Flashbang team_flash / self_flash / penalty / missing data', `team=${teamFlash.utility_score}, pen=${mixedPenalty.utility_score}<${mixedClean.utility_score}`);
  }

  // 10. HE grenade smoke_break / high dmg / chip / 0 dmg / null dmg
  {
    const smokeBreak = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'hegrenade', damage_dealt: 0, smoke_break: true },
    });
    assert.equal(smokeBreak.utility_impact_tier, 'direct_impact');
    assert.equal(smokeBreak.utility_score, 74);
    assert.ok(smokeBreak.reason_tags.includes('he_smoke_break'));

    const highDmg = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'hegrenade', damage_dealt: 42 } });
    assert.equal(highDmg.utility_impact_tier, 'direct_impact');
    assert.ok(highDmg.reason_tags.includes('he_high_dmg'));

    const chipDmg = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'hegrenade', damage_dealt: 15 } });
    assert.equal(chipDmg.utility_impact_tier, 'tactical_denial');
    assert.ok(chipDmg.reason_tags.includes('he_chip_dmg'));

    const zeroDmg = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'hegrenade', damage_dealt: 0 } });
    assert.equal(zeroDmg.utility_impact_tier, 'wasted_failed');
    assert.equal(zeroDmg.utility_score, 16);

    const nullDmg = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'hegrenade', damage_dealt: null } });
    assert.equal(nullDmg.utility_impact_tier, 'neutral_insufficient');
    assert.equal(nullDmg.utility_score, null);
    pass('HE smoke_break / high dmg / chip / 0 dmg / null dmg', `break=${smokeBreak.utility_score}, chip=${chipDmg.utility_score}`);
  }

  // 11. Decoy
  {
    const def = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'decoy', damage_dealt: 0 } });
    assert.equal(def.utility_impact_tier, 'neutral_insufficient');
    assert.equal(def.utility_score, null);
    assert.ok(def.reason_tags.includes('decoy_unverifiable'));

    const bait = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'decoy', fake_exec_bait: true } });
    assert.equal(bait.utility_impact_tier, 'tactical_denial');
    assert.equal(bait.utility_score, 52);
    assert.ok(bait.reason_tags.includes('decoy_bait'));

    const dmg = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'decoy', damage_dealt: 2 } });
    assert.equal(dmg.utility_impact_tier, 'direct_impact');
    assert.equal(dmg.utility_score, 64);
    pass('Decoy default(null) / bait / direct damage', `bait=${bait.utility_score}, dmg=${dmg.utility_score}`);
  }

  // 12. Multi-level de_nuke vertical isolation (upper smoke ignores lower enemies)
  {
    const upperW = radarToWorld(nuke.radar_meta, nukeUpperChoke.center, -350); // upper deck (z > -495)
    const lowerTicks = [];
    for (let t = 640; t <= 1088; t += 32) {
      lowerTicks.push({
        tick: t,
        player_id: 't_lower',
        side: 'T',
        x: upperW.x + 40,
        y: upperW.y,
        z: -760, // lower deck (z < -495)
        alive: true,
      });
    }
    const batch = evaluateRoundUtilityEffectiveness({
      mapName: 'de_nuke',
      utilityThrows: [{
        throw_id: 'nuke_upper_smoke',
        utility_type: 'smokegrenade',
        side: 'CT',
        detonate_tick: 640,
        end_position: upperW,
      }],
      playerTicks: lowerTicks,
      playerSides: { t_lower: 'T' },
      tickRate: 64,
      windowSec: 6.5,
      options: { space: 'world' },
    });
    const res = batch.by_throw_id.get('nuke_upper_smoke');
    assert.equal(res.evidence.enemy_nearby_count, 0);
    assert.equal(res.evidence.enemy_halted, false);
    assert.equal(res.utility_confidence, 'low');
    pass('de_nuke vertical isolation: upper smoke ignores lower-deck enemies', `nearby=${res.evidence.enemy_nearby_count}`);
  }

  // 13. Unsupported / null throw
  {
    const r = evaluateUtilityThrow({ utilityThrow: null });
    assert.equal(r.utility_type, null);
    assert.equal(r.utility_impact_tier, 'neutral_insufficient');
    assert.equal(r.utility_score, null);
    assert.ok(r.reason_tags.includes('unsupported_utility_type'));
    pass('Unsupported/null utility throw handled safely', 'score=null');
  }

  // 14. Batch summary excludes null scores
  {
    const batch = evaluateRoundUtilityEffectiveness({
      mapName: 'de_inferno',
      utilityThrows: [
        { throw_id: 'b1', utility_type: 'flashbang', enemy_blind_duration_sec: 2.6, kills_after_flash: 1 },
        { throw_id: 'b2', utility_type: 'hegrenade', damage_dealt: 15 },
        { throw_id: 'b3', utility_type: 'decoy', damage_dealt: 0 },
        { throw_id: 'b4', utility_type: 'hegrenade', damage_dealt: 0 },
      ],
    });
    assert.equal(batch.total_evaluated, 4);
    assert.deepEqual(batch.tier_counts, { direct_impact: 1, tactical_denial: 1, neutral_insufficient: 1, wasted_failed: 1 });
    assert.equal(batch.by_throw_id.get('b3').utility_score, null);
    const expectedAvg = Math.round(((batch.by_throw_id.get('b1').utility_score + batch.by_throw_id.get('b2').utility_score + batch.by_throw_id.get('b4').utility_score) / 3) * 10) / 10;
    assert.equal(batch.avg_utility_score, expectedAvg);
    pass('Batch evaluateRoundUtilityEffectiveness counts & null-excluding avg', `avg=${batch.avg_utility_score}`);
  }

  // 15. node_pipeline.mjs E2E & JSON Schema parity across 3 reference fixtures
  const ovSchema = JSON.parse(fs.readFileSync(OVERVIEW_SCHEMA_PATH, 'utf8'));
  const dpSchema = JSON.parse(fs.readFileSync(DEEP_SCHEMA_PATH, 'utf8'));
  {
    const fixtures = [
      'mirage_ot_reference.parsed.json',
      'inferno_regulation_reference.parsed.json',
      'v4_mechanics_replay_reference.parsed.json',
    ];
    for (const fn of fixtures) {
      const { overview, deep } = buildAiPairFromParsed(hydrateFixture(fn));
      assert.deepEqual(validateAgainstSchema(ovSchema, ovSchema, overview, '$'), [], `${fn} overview schema`);
      assert.deepEqual(validateAgainstSchema(dpSchema, dpSchema, deep, '$'), [], `${fn} deep schema`);

      let deepCount = 0;
      for (const r of deep.rounds) {
        for (const ut of r.utility_throws) {
          deepCount += 1;
          assert.equal(ut.utility_model_version, UTILITY_MODEL_VERSION);
          assert.ok(UTILITY_IMPACT_TIERS.includes(ut.utility_impact_tier));
          if (ut.utility_impact_tier === 'neutral_insufficient') {
            assert.equal(ut.utility_score, null, `${fn}: neutral_insufficient must have null score`);
          }
        }
        if (r.utility_summary?.model_c_summary) {
          const tc = r.utility_summary.model_c_summary.tier_counts;
          assert.equal(tc.direct_impact + tc.tactical_denial + tc.neutral_insufficient + tc.wasted_failed, r.utility_summary.model_c_summary.total_evaluated);
        }
      }
      const matchMc = overview.summary?.utility_summary?.model_c_summary;
      if (deepCount === 0) {
        assert.equal(matchMc, undefined, `${fn}: no throws => omit model_c_summary`);
      } else {
        assert.equal(matchMc.total_evaluated, deepCount);
        const tc = matchMc.tier_counts;
        assert.equal(tc.direct_impact + tc.tactical_denial + tc.neutral_insufficient + tc.wasted_failed, deepCount);
      }
    }
    pass('node_pipeline.mjs E2E Model C parity across 3 reference fixtures', '0 schema errors');
  }

  // 16. Negative schema rejections for Model C fields
  {
    const { overview, deep } = buildAiPairFromParsed(hydrateFixture('mirage_ot_reference.parsed.json'));
    const expectDeepReject = (label, mutator) => {
      const copy = JSON.parse(JSON.stringify(deep));
      mutator(copy);
      const errs = validateAgainstSchema(dpSchema, dpSchema, copy, '$');
      assert.ok(errs.length > 0, `expected deep rejection for ${label}`);
    };
    const expectOvReject = (label, mutator) => {
      const copy = JSON.parse(JSON.stringify(overview));
      mutator(copy);
      const errs = validateAgainstSchema(ovSchema, ovSchema, copy, '$');
      assert.ok(errs.length > 0, `expected overview rejection for ${label}`);
    };
    const firstThrowRound = deep.rounds.findIndex((r) => r.utility_throws.length > 0);
    assert.ok(firstThrowRound >= 0);

    expectDeepReject('invalid utility_impact_tier', (d) => { d.rounds[firstThrowRound].utility_throws[0].utility_impact_tier = 'god_tier'; });
    expectDeepReject('utility_score > 100', (d) => { d.rounds[firstThrowRound].utility_throws[0].utility_score = 105; });
    expectDeepReject('utility_score < 0', (d) => { d.rounds[firstThrowRound].utility_throws[0].utility_score = -1; });
    expectDeepReject('invalid utility_confidence', (d) => { d.rounds[firstThrowRound].utility_throws[0].utility_confidence = 'certain'; });
    expectDeepReject('extra key inside evidence', (d) => { d.rounds[firstThrowRound].utility_throws[0].evidence.sneaky = true; });
    expectOvReject('extra key inside model_c_summary', (o) => { o.summary.utility_summary.model_c_summary.extra_field = 1; });
    pass('Negative schema rejections for invalid Model C payloads', '6/6 rejected');
  }

  return { passed: checks.length, failed: 0, checks };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  console.log('=== MatchMind CS2 v6.0 — Utility Model C Test Suite (Action 3.3.3) ===');
  const summary = runUtilityModelCTests({ quiet: false });
  console.log(`\nRESULT: PASSED (${summary.passed} passed, ${summary.failed} failed)`);
}
