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
  TACTICAL_DENIAL_SCORE_CAP,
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
  assert.equal(UTILITY_MODEL_VERSION, 'model_c_2.0.0');
  assert.equal(TACTICAL_DENIAL_SCORE_CAP, 78);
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

  // 6. Smoke busy choke retreat vs pushed through (on & off choke) vs preventive sightline vs empty choke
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
    assert.ok(busy.utility_score >= 70 && busy.utility_score <= TACTICAL_DENIAL_SCORE_CAP);
    assert.ok(busy.reason_tags.includes('enemy_retreated'));
    assert.ok(busy.reason_tags.includes('sightline_blocked'));

    const pushedOnChoke = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smoke', end_position: bananaChoke.center },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 1, pushed_through_smoke: true, confidence: 'medium' },
      options: { space: 'radar' },
    });
    assert.equal(pushedOnChoke.utility_impact_tier, 'wasted_failed');
    assert.equal(pushedOnChoke.utility_score, 28);
    assert.ok(pushedOnChoke.reason_tags.includes('pushed_through_smoke'));
    assert.ok(pushedOnChoke.reason_tags.includes('smoke_pushed_uncontested'));

    const pushedOffChoke = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: emptyCorner },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 1, pushed_through_smoke: true, confidence: 'medium' },
      options: { space: 'radar' },
    });
    assert.equal(pushedOffChoke.utility_impact_tier, 'wasted_failed');
    assert.equal(pushedOffChoke.utility_score, 22);
    assert.ok(pushedOffChoke.reason_tags.includes('smoke_pushed_uncontested'));
    assert.ok(!pushedOffChoke.reason_tags.includes('empty_zone'));

    const preventive = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: infernoSightlineMid },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 0, blocked_sightline_ids: [infernoSightline.id], confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.equal(preventive.utility_impact_tier, 'tactical_denial');
    assert.equal(preventive.utility_confidence, 'low');
    assert.ok(preventive.utility_score >= 54 && preventive.utility_score <= 64);

    const chokeNoSightlineNoEnemy = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: bananaChoke.center },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 0, blocked_sightline_ids: [], confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.equal(chokeNoSightlineNoEnemy.utility_impact_tier, 'neutral_insufficient');
    assert.equal(chokeNoSightlineNoEnemy.utility_score, null);
    assert.equal(chokeNoSightlineNoEnemy.utility_confidence, 'low');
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
          if (ut.utility_impact_tier === 'tactical_denial' && ut.utility_score != null) {
            assert.ok(ut.utility_score <= TACTICAL_DENIAL_SCORE_CAP, `${fn}: tactical_denial score ${ut.utility_score} exceeds cap ${TACTICAL_DENIAL_SCORE_CAP}`);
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

  // 17. Model C v2 global tactical_denial <= 78 cap vs direct_impact 80..100 ceiling
  {
    const maxDelayMol = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'molotov', damage_dealt: 18, end_position: bananaChoke.center },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 5, enemy_halted: true, enemy_retreated: true, push_delayed_sec: 8.0, confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.equal(maxDelayMol.utility_impact_tier, 'tactical_denial');
    assert.ok(maxDelayMol.utility_score <= TACTICAL_DENIAL_SCORE_CAP);

    const maxDelaySmoke = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: bananaChoke.center },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 5, enemy_halted: true, push_delayed_sec: 8.0, blocked_sightline_ids: [infernoSightline.id], confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.equal(maxDelaySmoke.utility_impact_tier, 'tactical_denial');
    assert.ok(maxDelaySmoke.utility_score <= TACTICAL_DENIAL_SCORE_CAP);
    pass('Model C v2 hard tactical_denial cap <= 78 enforced across families', `mol=${maxDelayMol.utility_score}, smoke=${maxDelaySmoke.utility_score}`);
  }

  // 18. Model C v2 Anti-Hallucination E2E: Wall, Camper, Post-Wipe, Redundant Smoke & Nuke Yard Chain
  {
    const NUKE_YARD_SL = nuke.key_sightlines.find((s) => s.id === 'nuke_sl_outside_yard');
    const yardLeftW = radarToWorld(nuke.radar_meta, { x: 560, y: 688 }, -400);
    const yardRightW = radarToWorld(nuke.radar_meta, { x: 640, y: 681 }, -400);
    const yardEnemyW = radarToWorld(nuke.radar_meta, { x: 620, y: 640 }, -400);
    const yardTicks = [];
    for (let t = 640; t <= 1088; t += 32) {
      yardTicks.push({ tick: t, player_id: 'ct_yard', side: 'CT', x: yardEnemyW.x, y: yardEnemyW.y, z: -400, alive: true });
    }
    const yardChainActive = evaluateRoundUtilityEffectiveness({
      mapName: 'de_nuke',
      utilityThrows: [
        { throw_id: 'ny1', utility_type: 'smokegrenade', side: 'T', detonate_tick: 640, end_position: yardLeftW },
        { throw_id: 'ny2', utility_type: 'smokegrenade', side: 'T', detonate_tick: 680, end_position: yardRightW },
      ],
      playerTicks: yardTicks,
      playerSides: { ct_yard: 'CT' },
      tickRate: 64,
      options: { space: 'world' },
    });
    const rNy1 = yardChainActive.by_throw_id.get('ny1');
    assert.equal(rNy1.utility_impact_tier, 'tactical_denial');
    assert.ok(rNy1.utility_score <= TACTICAL_DENIAL_SCORE_CAP);
    assert.ok(rNy1.reason_tags.includes('yard_wall_chain'));

    // Empty Yard smokes (0 enemies nearby) -> MUST NOT get high confidence
    const emptyYardTicks = [
      { tick: 640, player_id: 'ct_far', side: 'CT', x: 3000, y: 3000, z: -400, alive: true },
      { tick: 960, player_id: 'ct_far', side: 'CT', x: 3000, y: 3000, z: -400, alive: true },
    ];
    const yardEmpty = evaluateRoundUtilityEffectiveness({
      mapName: 'de_nuke',
      utilityThrows: [{ throw_id: 'ny_empty', utility_type: 'smokegrenade', side: 'T', detonate_tick: 640, end_position: yardRightW }],
      playerTicks: emptyYardTicks,
      playerSides: { ct_far: 'CT' },
      tickRate: 64,
      options: { space: 'world' },
    });
    const rNyEmpty = yardEmpty.by_throw_id.get('ny_empty');
    assert.notEqual(rNyEmpty.utility_confidence, 'high');
    assert.ok(rNyEmpty.utility_score === null || rNyEmpty.utility_score <= 64);

    // Pre-detonation stationary camper on Banana must NOT earn tactical_denial
    const bananaW = radarToWorld(inferno.radar_meta, bananaChoke.center, 100);
    const holdW = radarToWorld(inferno.radar_meta, { x: bananaChoke.center.x - 10, y: bananaChoke.center.y + 30 }, 100);
    const camperTicks = [];
    for (let t = 432; t <= 1088; t += 32) { // starts 3.25s pre-detonation
      camperTicks.push({ tick: t, player_id: 'ct_camper', side: 'CT', x: holdW.x, y: holdW.y, z: 100, alive: true });
    }
    const camperBatch = evaluateRoundUtilityEffectiveness({
      mapName: 'de_inferno',
      utilityThrows: [{ throw_id: 'mol_camper', utility_type: 'molotov', side: 'T', detonate_tick: 640, end_position: bananaW, damage_dealt: 0 }],
      playerTicks: camperTicks,
      playerSides: { ct_camper: 'CT' },
      tickRate: 64,
      options: { space: 'world' },
    });
    const rCamper = camperBatch.by_throw_id.get('mol_camper');
    assert.ok(!rCamper.reason_tags.includes('enemy_halted'));

    // Post-wipe + pushed_through vs post-wipe non-pushed + redundant smoke
    const wipePushed = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: bananaChoke.center, throw_snapshot: { is_post_wipe_noise: true } },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 2, pushed_through_smoke: true, is_post_wipe_noise: true, confidence: 'low' },
      options: { space: 'radar' },
    });
    assert.equal(wipePushed.utility_impact_tier, 'wasted_failed');
    assert.ok(wipePushed.reason_tags.includes('post_wipe_noise'));

    const wipeRetreat = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: bananaChoke.center, throw_snapshot: { is_post_wipe_noise: true } },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 1, enemy_retreated: false, is_post_wipe_noise: true, confidence: 'low' },
      options: { space: 'radar' },
    });
    assert.equal(wipeRetreat.utility_impact_tier, 'neutral_insufficient');
    assert.equal(wipeRetreat.utility_score, null);

    const redundant = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: bananaChoke.center, redundant_smoke: true },
      options: { space: 'radar' },
    });
    assert.equal(redundant.utility_impact_tier, 'wasted_failed');
    assert.ok(redundant.reason_tags.includes('redundant_smoke'));
    assert.ok(NUKE_YARD_SL);
    pass('Anti-hallucination gates (Nuke Yard chain/empty, camper, post_wipe_noise, redundant_smoke)', `ny1=${rNy1.utility_score}, wipe=${wipePushed.utility_score}`);
  }

  // 19. Molotov empty_zone (>1200u = >30.48m from live enemies) classified as wasted_failed
  {
    const moloFarEmpty = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: {
        utility_type: 'molotov',
        damage_dealt: 0,
        end_position: bananaChoke.center,
        throw_snapshot: { nearest_enemy_at_detonate_m: 38.5 },
      },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 0, confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.equal(moloFarEmpty.utility_impact_tier, 'wasted_failed');
    assert.ok(moloFarEmpty.reason_tags.includes('empty_zone'));
    assert.ok(moloFarEmpty.utility_score <= 25);
    pass('Molotov >1200u empty zone classified as wasted_failed', `score=${moloFarEmpty.utility_score}`);
  }

  // 20. Flashbang v2: >=1.5s full_blind, 0.4..0.8s neutral graze, team >= enemy rejected & heavy team penalty
  {
    const full15 = evaluateUtilityThrow({
      mapName: 'de_nuke',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 1.6, enemies_blinded: 2 },
    });
    assert.equal(full15.utility_impact_tier, 'direct_impact');
    assert.ok(full15.reason_tags.includes('enemy_blinded_full'));

    const brief05 = evaluateUtilityThrow({
      mapName: 'de_nuke',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 0.47, team_blind_duration_sec: 0 },
    });
    assert.equal(brief05.utility_impact_tier, 'neutral_insufficient');
    assert.equal(brief05.utility_score, null);

    const netTeamFlash = evaluateUtilityThrow({
      mapName: 'de_nuke',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 0.59, team_blind_duration_sec: 0.62 },
    });
    assert.equal(netTeamFlash.utility_impact_tier, 'wasted_failed');
    assert.ok(netTeamFlash.reason_tags.includes('team_flash'));

    const heavyTeamMid = evaluateUtilityThrow({
      mapName: 'de_nuke',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 0.9, team_blind_duration_sec: 2.5 },
    });
    assert.equal(heavyTeamMid.utility_impact_tier, 'wasted_failed');
    assert.ok(heavyTeamMid.reason_tags.includes('team_blind_heavy'));
    pass('Flashbang v2 1.5s threshold, 0.4..0.8s graze & heavy team-blind rejection');
  }

  // 21. HE v2: nuke_door_break, coordinated_he_exec, & 0-dmg outside blast radius
  {
    const doorBreak = evaluateUtilityThrow({
      mapName: 'de_nuke',
      utilityThrow: { utility_type: 'hegrenade', damage_dealt: 0, nuke_door_break: true },
    });
    assert.equal(doorBreak.utility_impact_tier, 'neutral_insufficient');
    assert.equal(doorBreak.utility_score, null);
    assert.ok(doorBreak.reason_tags.includes('nuke_door_break'));

    const coordZero = evaluateUtilityThrow({
      mapName: 'de_anubis',
      utilityThrow: { utility_type: 'hegrenade', damage_dealt: 0, coordinated_he_exec: true },
    });
    assert.equal(coordZero.utility_impact_tier, 'neutral_insufficient');
    assert.ok(coordZero.reason_tags.includes('coordinated_he_exec'));

    const heFarZero = evaluateUtilityThrow({
      mapName: 'de_nuke',
      utilityThrow: { utility_type: 'hegrenade', damage_dealt: 0, throw_snapshot: { nearest_enemy_at_detonate_m: 12.5 } },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 1, confidence: 'high' },
    });
    assert.equal(heFarZero.utility_impact_tier, 'wasted_failed');
    assert.equal(heFarZero.utility_score, 16);
    pass('HE v2 nuke_door_break, coordinated_he_exec & 0-dmg blast-radius gate verified');
  }

  // 22. Action 2.1.3: good_play_reason on high-scoring utility throws (>= 75) & null-safety
  {
    // Flashbang good play reasons
    const flashAssist = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 2.0, flash_assists: 1 },
    });
    assert.ok(flashAssist.utility_score >= 75);
    assert.equal(flashAssist.good_play_reason, 'flash_assist_entry');
    assert.ok(flashAssist.reason_tags.includes('flash_assist_entry'));

    const flashKill = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 1.8, kills_after_flash: 1 },
    });
    assert.ok(flashKill.utility_score >= 75);
    assert.equal(flashKill.good_play_reason, 'flash_kill_followup');

    const multiBlind = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 2.2, enemies_blinded: 2 },
    });
    assert.ok(multiBlind.utility_score >= 75);
    assert.equal(multiBlind.good_play_reason, 'multi_enemy_full_blind');

    const deepFlash = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 2.4, enemies_blinded: 1 },
    });
    assert.ok(deepFlash.utility_score >= 75);
    assert.equal(deepFlash.good_play_reason, 'deep_entry_flash');

    // HE good play reasons
    const heBreakKill = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'hegrenade', damage_dealt: 45, kills: 1, smoke_break: true },
    });
    assert.ok(heBreakKill.utility_score >= 75);
    assert.equal(heBreakKill.good_play_reason, 'smoke_break_kill');

    const heBreakFollowup = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'hegrenade', damage_dealt: 30, smoke_break: true, smoke_break_followup: true },
    });
    assert.ok(heBreakFollowup.utility_score >= 75);
    assert.equal(heBreakFollowup.good_play_reason, 'smoke_break_followup');

    const heCoord = evaluateUtilityThrow({
      mapName: 'de_anubis',
      utilityThrow: { utility_type: 'hegrenade', damage_dealt: 35, coordinated_he_exec: true },
    });
    assert.ok(heCoord.utility_score >= 75);
    assert.equal(heCoord.good_play_reason, 'coordinated_exec_damage');

    const heElim = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'hegrenade', damage_dealt: 65, kills: 1 },
    });
    assert.ok(heElim.utility_score >= 75);
    assert.equal(heElim.good_play_reason, 'he_elimination');

    const heHeavy = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'hegrenade', damage_dealt: 48 },
    });
    assert.ok(heHeavy.utility_score >= 75);
    assert.equal(heHeavy.good_play_reason, 'he_heavy_damage');

    // Smoke good play reasons
    const smokeRetake = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: bananaChoke.center, post_plant: true },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 2, confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.ok(smokeRetake.utility_score >= 75);
    assert.equal(smokeRetake.good_play_reason, 'post_plant_retake_smoke');

    const nukeYardChoke = nuke.choke_points.find((c) => c.id === 'nuke_upper_yard') || nukeUpperChoke;
    const smokeYard = evaluateUtilityThrow({
      mapName: 'de_nuke',
      utilityThrow: { utility_type: 'smokegrenade', end_position: { ...nukeYardChoke.center, z: -400 }, nuke_yard_chain: true },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 2, blocked_sightline_ids: ['nuke_sl_outside_yard'], confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.ok(smokeYard.utility_score >= 75);
    assert.equal(smokeYard.good_play_reason, 'yard_wall_chain_smoke');

    const smokeMultiSight = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: infernoSightlineMid },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 3, blocked_sightline_ids: [infernoSightline.id], push_delayed_sec: 4.5, confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.ok(smokeMultiSight.utility_score >= 75);
    assert.equal(smokeMultiSight.good_play_reason, 'multi_enemy_sightline_block');

    const smokeDeepChoke = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'smokegrenade', end_position: bananaChoke.center },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 2, enemy_retreated: true, push_delayed_sec: 6.0, confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.ok(smokeDeepChoke.utility_score >= 75);
    assert.equal(smokeDeepChoke.good_play_reason, 'deep_choke_denial');

    // Molotov good play reasons
    const moloElim = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'molotov', damage_dealt: 55, kills: 1 },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 1 },
    });
    assert.ok(moloElim.utility_score >= 75);
    assert.equal(moloElim.good_play_reason, 'molotov_elimination');

    const moloHeavy = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'molotov', damage_dealt: 45 },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 1 },
    });
    assert.ok(moloHeavy.utility_score >= 75);
    assert.equal(moloHeavy.good_play_reason, 'molotov_heavy_burn');

    const moloAntiRush = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'molotov', damage_dealt: 0, end_position: bananaChoke.center },
      behaviorWindow: { has_positional_evidence: true, enemy_nearby_count: 2, enemy_halted: true, push_delayed_sec: 6.8, confidence: 'high' },
      options: { space: 'radar' },
    });
    assert.ok(moloAntiRush.utility_score >= 75);
    assert.equal(moloAntiRush.good_play_reason, 'anti_rush_choke_halt');

    // Decoy high impact
    const decoyHeavy = evaluateUtilityThrow({
      mapName: 'de_inferno',
      utilityThrow: { utility_type: 'decoy', damage_dealt: 8 },
    });
    assert.ok(decoyHeavy.utility_score >= 75);
    assert.equal(decoyHeavy.good_play_reason, 'decoy_impact_damage');

    // Negative / low-scoring checks: good_play_reason MUST be null
    const chipHe = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'hegrenade', damage_dealt: 12 } });
    assert.equal(chipHe.good_play_reason, null);

    const midairMolo = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'molotov', popped_midair: true } });
    assert.equal(midairMolo.good_play_reason, null);

    const grazeFlash = evaluateUtilityThrow({ mapName: 'de_inferno', utilityThrow: { utility_type: 'flashbang', enemy_blind_duration_sec: 0.3 } });
    assert.equal(grazeFlash.good_play_reason, null);

    pass('Action 2.1.3: good_play_reason assigned on throws >= 75 across all grenade types & null on < 75/wasted');
  }

  return { passed: checks.length, failed: 0, checks };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  console.log('=== MatchMind CS2 v6.0 — Utility Model C Test Suite (Action 3.3.3) ===');
  const summary = runUtilityModelCTests({ quiet: false });
  console.log(`\nRESULT: PASSED (${summary.passed} passed, ${summary.failed} failed)`);
}
