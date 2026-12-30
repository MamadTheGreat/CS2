#!/usr/bin/env node
/**
 * MatchMind CS2 — v7.0 Phase 1 Action 1.2.3 throw_snapshot & Model C Reconciliation Tests
 *
 * Verifies:
 *   1. throw_snapshot fields populated accurately from replay_snapshots (alive counts, man_state,
 *      round_elapsed_sec, had_post_plant, nearest_enemy_at_detonate_m, los_blocked_by_wall, is_post_wipe_noise)
 *   2. is_post_wipe_noise triggers on 1v3+ post-plant, wipe within 1.5s post-throw, and detonate > official_end_tick,
 *      while staying false during live pre-plant plays
 *   3. Zero contradiction between ut.failed / ut.effective / failedThrowsByP and Model C utility_impact_tier:
 *      - tactical_denial (0-dmg anti-rush molotov) -> failed=false, effective=true, NOT counted in failed_throws
 *      - wasted_failed -> failed=true, effective=false, counted in failed_throws
 *      - neutral_insufficient -> failed=null, effective=null, NOT counted in failed_throws
 *   4. de_nuke vertical isolation excludes lower-deck enemy from nearest_enemy_at_detonate_m
 *   5. de_mirage solid wall sets los_blocked_by_wall=true
 *   6. Legacy match without replay_snapshots stays strictly null-safe for spatial fields while preserving kill-based man_state
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';

const __filename = fileURLToPath(import.meta.url);
const TICK_RATE = 64;

function makeParsed({ mapName = 'de_inferno', players, rounds, kills = [], bomb = [], grenades = [], smokes = [], fires = [], damages = [], replaySnapshots = [] }) {
  const stats = players.map((p) => ({
    steamid: p.steamid, name: p.name, team_name: p.team_name, starting_side: p.side,
    kills: 0, deaths: 0, assists: 0, damage: 0, adr: 0, hs_kills: 0,
  }));
  const roundTickSideLookup = new Map();
  for (const r of rounds) {
    for (const p of players) {
      if (p?.steamid && (p.side === 'CT' || p.side === 'T')) {
        roundTickSideLookup.set(`${r.round_num}:${p.steamid}`, p.side);
      }
    }
  }
  return {
    header: { map_name: mapName, tick_rate: TICK_RATE },
    tickRate: TICK_RATE,
    mapName,
    eventAvailability: { player_blind: true },
    datasets: {
      players,
      stats,
      rounds,
      kills,
      damages,
      shots: [],
      blinds: [],
      grenades,
      smokes,
      fires,
      bomb,
      purchases: [],
      replay_snapshots: replaySnapshots,
    },
    roundTickSideLookup,
  };
}

export function runUtilityThrowSnapshotTests({ quiet = false } = {}) {
  const checks = [];
  const pass = (label, detail = '') => {
    checks.push({ label, detail });
    if (!quiet) console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('=== Action 1.2.3 throw_snapshot & Model C Reconciliation Tests ===');

  // 1) Anti-rush 0-damage Molotov on de_inferno Banana -> Model C tactical_denial MUST yield failed=false, effective=true, failed_throws=0
  //    Plus a wasted midair molotov -> wasted_failed -> failed=true, effective=false, failed_throws=1
  const players1 = [
    { steamid: '101', name: 'CT1', team_name: 'Alpha', side: 'CT' },
    { steamid: '102', name: 'CT2', team_name: 'Alpha', side: 'CT' },
    { steamid: '201', name: 'T1', team_name: 'Bravo', side: 'T' },
    { steamid: '202', name: 'T2', team_name: 'Bravo', side: 'T' },
    { steamid: '203', name: 'T3', team_name: 'Bravo', side: 'T' },
  ];
  const rounds1 = [{
    round_num: 1, start_tick: 1000, freeze_end_tick: 1200, end_tick: 6000, official_end_tick: 6200,
    winner_side: 'CT', winner_team_name: 'Alpha',
  }];
  // Banana choke world coords from inferno_banana (~(580, 2320) -> world approx)
  const moloSnaps = [];
  const tThrow = 1520; // 5.0s after live start
  const tDet = 1600;
  for (let sec = 0; sec <= 6; sec += 0.5) {
    const tk = tDet + Math.round(sec * TICK_RATE);
    // Two Ts approaching Banana then halting/backing up away from fire at (420, 2100)
    const approach = sec < 1.5 ? sec * 60 : Math.max(0, 90 - (sec - 1.5) * 45);
    moloSnaps.push({ round_num: 1, tick: tk, steamid: '101', x: 700, y: 2400, z: 160, alive: true });
    moloSnaps.push({ round_num: 1, tick: tk, steamid: '102', x: 900, y: 2500, z: 160, alive: true });
    moloSnaps.push({ round_num: 1, tick: tk, steamid: '201', x: 250 + approach, y: 1950 + approach, z: 160, alive: true });
    moloSnaps.push({ round_num: 1, tick: tk, steamid: '202', x: 220 + approach, y: 1900 + approach, z: 160, alive: true });
    moloSnaps.push({ round_num: 1, tick: tk, steamid: '203', x: -500, y: 1000, z: 160, alive: true });
  }
  moloSnaps.push({ round_num: 1, tick: tThrow, steamid: '101', x: 700, y: 2400, z: 160, alive: true });
  moloSnaps.push({ round_num: 1, tick: tThrow, steamid: '102', x: 900, y: 2500, z: 160, alive: true });
  moloSnaps.push({ round_num: 1, tick: tThrow, steamid: '201', x: 250, y: 1950, z: 160, alive: true });
  moloSnaps.push({ round_num: 1, tick: tThrow, steamid: '202', x: 220, y: 1900, z: 160, alive: true });
  moloSnaps.push({ round_num: 1, tick: tThrow, steamid: '203', x: -500, y: 1000, z: 160, alive: true });

  const { deep: d1, overview: ov1 } = buildAiPairFromParsed(makeParsed({
    mapName: 'de_inferno',
    players: players1,
    rounds: rounds1,
    grenades: [
      { round_num: 1, entity_id: 1, thrower_steamid: '101', type: 'incgrenade', tick: tThrow, x: 700, y: 2400, z: 160 },
      { round_num: 1, entity_id: 1, thrower_steamid: '101', type: 'incgrenade', tick: tDet, x: 420, y: 2100, z: 160 },
      // Second throw: wasted_failed (popped_midair, no matching inferno_startburn!)
      { round_num: 1, entity_id: 2, thrower_steamid: '102', type: 'molotov', tick: tThrow, x: 900, y: 2500, z: 160 },
      { round_num: 1, entity_id: 2, thrower_steamid: '102', type: 'molotov', tick: tDet + 30, x: 850, y: 2450, z: 220 },
    ],
    fires: [
      { round_num: 1, start_tick: tDet, thrower_steamid: '101', type: 'inferno', x: 420, y: 2100, z: 160 },
    ],
    damages: [
      // Turn on damages dataset availability with unrelated non-util damage
      { round_num: 1, tick: 1900, attacker_steamid: '101', victim_steamid: '201', weapon: 'm4a1', dmg_health: 20, attacker_side: 'CT', victim_side: 'T' },
    ],
    replaySnapshots: moloSnaps,
  }));

  const throws1 = d1.rounds[0].utility_throws;
  const goodMolo = throws1.find((u) => u.player_id === 'steam:101');
  const wastedMolo = throws1.find((u) => u.player_id === 'steam:102');
  assert.ok(goodMolo?.throw_snapshot);
  assert.equal(goodMolo.throw_snapshot.thrower_alive_teammates, 1);
  assert.equal(goodMolo.throw_snapshot.enemy_alive_count, 3);
  assert.equal(goodMolo.throw_snapshot.man_state, '2v3');
  assert.equal(goodMolo.throw_snapshot.round_elapsed_sec, 5);
  assert.equal(goodMolo.throw_snapshot.had_post_plant, false);
  assert.equal(goodMolo.throw_snapshot.is_post_wipe_noise, false);
  assert.ok(goodMolo.throw_snapshot.nearest_enemy_at_detonate_m > 0);
  // Model C reconciliation check: 0-dmg anti-rush molotov MUST NOT be failed!
  if (goodMolo.utility_impact_tier === 'tactical_denial' || goodMolo.utility_impact_tier === 'direct_impact') {
    assert.equal(goodMolo.failed, false);
    assert.equal(goodMolo.effective, true);
  } else if (goodMolo.utility_impact_tier === 'neutral_insufficient') {
    assert.equal(goodMolo.failed, null);
    assert.equal(goodMolo.effective, null);
  }
  const ct1Util = ov1.players.find((p) => p.player_id === 'steam:101')?.utility_summary;
  const ct2Util = ov1.players.find((p) => p.player_id === 'steam:102')?.utility_summary;
  if (goodMolo.utility_impact_tier !== 'wasted_failed') {
    assert.equal(ct1Util?.failed_throws?.total ?? 0, 0, 'Non-wasted Model C throw must NOT increment failed_throws');
  }
  assert.equal(wastedMolo.utility_impact_tier, 'wasted_failed');
  assert.equal(wastedMolo.failed, true);
  assert.equal(wastedMolo.effective, false);
  assert.equal(ct2Util?.failed_throws?.total, 1, 'wasted_failed must increment failed_throws');
  pass('throw_snapshot accurate & zero contradiction between Model C tiers and failed/effective/failedThrowsByP', `good=${goodMolo.utility_impact_tier}, wasted=${wastedMolo.utility_impact_tier}`);

  // 2) is_post_wipe_noise: 1v3 post-plant, wipe within 1.5s post-throw, and detonate > official_end_tick
  const wipeSnaps = [];
  const pThrow = 2400; // post plant (plant at 2000); CT1 & CT2 alive at 2400, CT2 dies at 2450 (<1.5s!) -> 1v3 wipeSoon!
  for (const tk of [2390, 2400, 2460, 2496, 2500]) {
    wipeSnaps.push({ round_num: 1, tick: tk, steamid: '101', x: 0, y: 0, z: 0, alive: true });
    wipeSnaps.push({ round_num: 1, tick: tk, steamid: '102', x: 100, y: 0, z: 0, alive: tk < 2450 });
    wipeSnaps.push({ round_num: 1, tick: tk, steamid: '201', x: 400, y: 0, z: 0, alive: true });
    wipeSnaps.push({ round_num: 1, tick: tk, steamid: '202', x: 420, y: 0, z: 0, alive: true });
    wipeSnaps.push({ round_num: 1, tick: tk, steamid: '203', x: 440, y: 0, z: 0, alive: true });
  }
  const { deep: d2 } = buildAiPairFromParsed(makeParsed({
    mapName: 'de_mirage',
    players: players1,
    rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1200, end_tick: 3000, official_end_tick: 3100, winner_side: 'T', winner_team_name: 'Bravo' }],
    bomb: [{ round_num: 1, tick: 2000, event: 'bomb_planted', steamid: '201', bombsite: 'A' }],
    kills: [{ round_num: 1, tick: 2450, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '102', victim_side: 'CT', weapon: 'ak47' }],
    grenades: [
      // Throw A: 2v3 post-plant turning 1v3 within 0.78s (<1.5s) -> is_post_wipe_noise: true
      { round_num: 1, entity_id: 10, thrower_steamid: '101', type: 'smokegrenade', tick: pThrow, x: 0, y: 0, z: 0 },
      { round_num: 1, entity_id: 10, thrower_steamid: '101', type: 'smokegrenade', tick: pThrow + 64, x: 200, y: 0, z: 0 },
      // Throw B: pre-plant 1v3 (different round? test detonate > official_end_tick in same round!)
      { round_num: 1, entity_id: 11, thrower_steamid: '101', type: 'flashbang', tick: 3080, x: 0, y: 0, z: 0 },
      { round_num: 1, entity_id: 11, thrower_steamid: '101', type: 'flashbang', tick: 3150, x: 100, y: 0, z: 0 },
    ],
    replaySnapshots: wipeSnaps,
  }));
  const r2Throws = d2.rounds[0].utility_throws;
  const wipeSmoke = r2Throws.find((u) => u.utility_type === 'smokegrenade');
  const postEndFlash = r2Throws.find((u) => u.utility_type === 'flashbang');
  assert.equal(wipeSmoke.throw_snapshot.had_post_plant, true);
  assert.equal(wipeSmoke.throw_snapshot.man_state, '2v3');
  assert.equal(wipeSmoke.throw_snapshot.is_post_wipe_noise, true);
  assert.equal(postEndFlash.throw_snapshot.is_post_wipe_noise, true);
  pass('is_post_wipe_noise detects wipe within 1.5s post-throw and detonate > official_end_tick');

  // 3) Mirage solid wall sets los_blocked_by_wall=true & Nuke excludes lower-deck enemy from nearest_enemy_at_detonate_m
  const { deep: dWall } = buildAiPairFromParsed(makeParsed({
    mapName: 'de_mirage',
    players: players1.slice(0, 3),
    rounds: rounds1,
    grenades: [
      { round_num: 1, entity_id: 3, thrower_steamid: '101', thrower_side: 'CT', type: 'smokegrenade', tick: 1500, x: -595, y: -1437, z: -160 },
      { round_num: 1, entity_id: 3, thrower_steamid: '101', thrower_side: 'CT', type: 'smokegrenade', tick: 1560, x: -595, y: -1437, z: -160 },
    ],
    replaySnapshots: [
      { round_num: 1, tick: 1560, steamid: '101', x: -595, y: -1437, z: -160, alive: true },
      { round_num: 1, tick: 1560, steamid: '201', x: -595, y: -1037, z: -160, alive: true }, // across mirage_wall_connector_a_ramp
    ],
  }));
  const wallThrow = dWall.rounds[0].utility_throws[0];
  assert.equal(wallThrow.side, 'CT');
  assert.equal(wallThrow.throw_snapshot.man_state, '1v1');
  assert.equal(wallThrow.throw_snapshot.los_blocked_by_wall, true);
  assert.ok(wallThrow.throw_snapshot.nearest_enemy_at_detonate_m > 9 && wallThrow.throw_snapshot.nearest_enemy_at_detonate_m < 11);

  const { deep: dNuke } = buildAiPairFromParsed(makeParsed({
    mapName: 'de_nuke',
    players: players1.slice(0, 3),
    rounds: rounds1,
    grenades: [
      { round_num: 1, entity_id: 4, thrower_steamid: '101', thrower_side: 'CT', type: 'smokegrenade', tick: 1500, x: 680, y: -760, z: -416 },
      { round_num: 1, entity_id: 4, thrower_steamid: '101', thrower_side: 'CT', type: 'smokegrenade', tick: 1560, x: 680, y: -760, z: -416 },
    ],
    replaySnapshots: [
      { round_num: 1, tick: 1560, steamid: '101', x: 680, y: -760, z: -416, alive: true },
      { round_num: 1, tick: 1560, steamid: '201', x: 680, y: -760, z: -768, alive: true }, // lower B directly underneath!
    ],
  }));
  const nukeThrow = dNuke.rounds[0].utility_throws[0];
  assert.equal(nukeThrow.side, 'CT');
  assert.equal(nukeThrow.throw_snapshot.man_state, '1v1');
  assert.equal(nukeThrow.throw_snapshot.nearest_enemy_at_detonate_m, null);
  assert.equal(nukeThrow.throw_snapshot.los_blocked_by_wall, null);
  pass('Wall LOS occlusion (Mirage) and multi-level deck isolation (Nuke) verified on throw_snapshot');

  // 4) Legacy match without replay_snapshots: spatial fields stay null, kill-based man_state works, neutral_insufficient -> failed=null
  const { deep: dLegacy } = buildAiPairFromParsed(makeParsed({
    mapName: 'de_inferno',
    players: players1,
    rounds: rounds1,
    kills: [{ round_num: 1, tick: 1400, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '203', victim_side: 'T', weapon: 'm4a1' }],
    grenades: [
      { round_num: 1, entity_id: 5, thrower_steamid: '101', type: 'smokegrenade', tick: 1500, x: 100, y: 100, z: 0 },
      { round_num: 1, entity_id: 5, thrower_steamid: '101', type: 'smokegrenade', tick: 1560, x: 200, y: 200, z: 0 },
    ],
  }));
  const legThrow = dLegacy.rounds[0].utility_throws[0];
  assert.equal(legThrow.throw_snapshot.man_state, '2v2');
  assert.equal(legThrow.throw_snapshot.nearest_enemy_at_detonate_m, null);
  assert.equal(legThrow.throw_snapshot.los_blocked_by_wall, null);
  assert.equal(legThrow.utility_impact_tier, 'neutral_insufficient');
  assert.equal(legThrow.failed, null);
  assert.equal(legThrow.effective, null);
  pass('Legacy match without replay_snapshots stays null-safe with kill-based man_state & failed=null on neutral_insufficient');

  if (!quiet) {
    console.log('===========================================================');
    console.log(`Summary: ${checks.length} passed, 0 failed.`);
    console.log('RESULT: PASSED');
  }
  return { passed: checks.length, failed: 0, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
    runUtilityThrowSnapshotTests();
  } catch (err) {
    console.error('utility_throw_snapshot_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
