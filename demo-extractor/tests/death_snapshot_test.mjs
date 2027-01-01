#!/usr/bin/env node
/**
 * MatchMind CS2 — v7.0 Phase 1 Action 1.2.1 Death Snapshot Tests
 *
 * Validates lightweight per-kill death snapshots emitted by buildAiPairFromParsed:
 *   1. Closest victim snapshot within ±0.25s (preferring <= killTick) populates weapon, category, speed_2d
 *   2. Remaining utility items/count/value match net death inventory (subtracting thrown-near-death)
 *   3. Victim blinded flag + remaining seconds from active blind event vs false vs null (when blinds absent)
 *   4. All trade_window_status states: traded, missed_close_teammate, blocked_by_smoke,
 *      blocked_by_wall, isolated_no_teammate, round_end_or_save
 *   5. support_teammate_ids max length 4, strictly same-deck (<=25m) including Nuke deck isolation
 *   6. Strict null-safety on legacy matches lacking player_ticks / death_inventories / blinds
 *   7. Slim deep.json size discipline (no snapshots_by_player restored, compact per-kill overhead)
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import { stripSnapshotsForSlimDeep } from '../replay_codec.mjs';

const __filename = fileURLToPath(import.meta.url);
const TICK_RATE = 64;

function makeBaseParsed({ mapName = 'de_mirage', players, rounds, kills, playerTicks = [], deathInventories = [], aliveInventoriesAtDeath = [], blinds = [], grenades = [], smokes = [] }) {
  const stats = players.map((p) => ({
    steamid: p.steamid,
    name: p.name,
    team_name: p.team_name,
    starting_side: p.side,
    kills: 0,
    deaths: 0,
    assists: 0,
    damage: 0,
    adr: 0,
    hs_kills: 0,
  }));
  return {
    header: { map_name: mapName, server_name: 'MatchMind Test', tick_rate: TICK_RATE },
    tickRate: TICK_RATE,
    mapName,
    eventAvailability: {
      player_blind: blinds.length > 0,
    },
    datasets: {
      players,
      stats,
      rounds,
      kills,
      damages: [],
      shots: [],
      blinds,
      grenades,
      smokes,
      fires: [],
      bomb: [],
      purchases: [],
      player_ticks: playerTicks,
      death_inventories: deathInventories,
      alive_inventories_at_death: aliveInventoriesAtDeath,
    },
    roundTickSideLookup: new Map(),
  };
}

function getKillsByRound(deep, roundNum) {
  const r = deep.rounds.find((x) => x.round_number === roundNum);
  assert.ok(r, `Round ${roundNum} must exist`);
  return r.events.filter((e) => e.type === 'kill');
}

export function runDeathSnapshotTests({ quiet = false } = {}) {
  const checks = [];
  const pass = (label, detail = '') => {
    checks.push({ label, detail });
    if (!quiet) console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('=== Action 1.2.1 Lightweight Death Snapshot Tests ===');

  const players = [
    { steamid: '201', name: 'CT1', team_name: 'Alpha', side: 'CT' },
    { steamid: '202', name: 'CT2', team_name: 'Alpha', side: 'CT' },
    { steamid: '203', name: 'CT3', team_name: 'Alpha', side: 'CT' },
    { steamid: '204', name: 'CT4', team_name: 'Alpha', side: 'CT' },
    { steamid: '205', name: 'CT5', team_name: 'Alpha', side: 'CT' },
    { steamid: '301', name: 'T1', team_name: 'Bravo', side: 'T' },
    { steamid: '302', name: 'T2', team_name: 'Bravo', side: 'T' },
  ];

  // Round 1: comprehensive kill scenarios on walkable Mirage Mid (-430, -547, -160)
  //  - Kill A (tick 2000): CT1 dies holding smokegrenade, blind active (1.4s left), 2 leftover util (flash + HE = $500) after 1 thrown near death,
  //    CT2/CT3/CT4/CT5 alive nearby -> traded by CT2 at tick 2120 -> trade_window_status: 'traded'
  //  - Kill B (tick 2120): T1 killed by CT2 (trade kill), T2 is close (~4.6m on open Mid) so T1's death is 'missed_close_teammate', victim holds c4
  //  - Kill C (tick 2400): CT3 dies with active smoke on CT4->T2 & CT4->CT3 line (>15m trade radius) -> 'blocked_by_smoke'
  //  - Kill D (tick 3500): CT4 killed after round end_tick (3200) -> 'round_end_or_save'
  const rounds = [
    {
      round_num: 1,
      start_tick: 1000,
      freeze_end_tick: 1500,
      end_tick: 3200,
      official_end_tick: 3600,
      winner_side: 'T',
      winner_team_name: 'Bravo',
      reason: 't_win',
    },
  ];

  const kills = [
    {
      round_num: 1,
      tick: 2000,
      attacker_steamid: '301',
      attacker_name: 'T1',
      attacker_side: 'T',
      victim_steamid: '201',
      victim_name: 'CT1',
      victim_side: 'CT',
      weapon: 'ak47',
      headshot: true,
      attacker_position: { x: -180, y: -547, z: -160 },
      victim_position: { x: -430, y: -547, z: -160 },
    },
    {
      round_num: 1,
      tick: 2120,
      attacker_steamid: '202',
      attacker_name: 'CT2',
      attacker_side: 'CT',
      victim_steamid: '301',
      victim_name: 'T1',
      victim_side: 'T',
      weapon: 'm4a1_silencer',
      headshot: false,
      attacker_position: { x: -430, y: -762, z: -160 },
      victim_position: { x: -180, y: -547, z: -160 },
    },
    // Kill C: CT3 killed at tick 2400 by T2; CT4 is ~15.3m away (>15m tradeable) with active smoke between CT4 & T2/CT3
    {
      round_num: 1,
      tick: 2400,
      attacker_steamid: '302',
      attacker_name: 'T2',
      attacker_side: 'T',
      victim_steamid: '203',
      victim_name: 'CT3',
      victim_side: 'CT',
      weapon: 'awp',
      headshot: false,
      attacker_position: { x: -5, y: -547, z: -160 },
      victim_position: { x: -430, y: -547, z: -160 },
    },
    // Kill D: CT4 killed post-round-end (tick 3500 > end_tick 3200)
    {
      round_num: 1,
      tick: 3500,
      attacker_steamid: '302',
      attacker_name: 'T2',
      attacker_side: 'T',
      victim_steamid: '204',
      victim_name: 'CT4',
      victim_side: 'CT',
      weapon: 'ak47',
      headshot: false,
      attacker_position: { x: -5, y: -547, z: -160 },
      victim_position: { x: -580, y: -547, z: -160 },
    },
  ];

  const playerTicks = [
    // Tick 1996 (4 ticks before Kill A - preferred <= killTick over 2002!)
    { round_num: 1, tick: 1996, steamid: '201', X: -430, Y: -547, Z: -160, velocity_X: 180, velocity_Y: 240, active_weapon_name: 'weapon_smokegrenade', is_alive: true },
    { round_num: 1, tick: 2002, steamid: '201', X: -430, Y: -547, Z: -160, velocity_X: 0, velocity_Y: 0, active_weapon_name: 'weapon_ak47', is_alive: false },
    { round_num: 1, tick: 1996, steamid: '202', X: -430, Y: -762, Z: -160, active_weapon_name: 'weapon_m4a1_silencer', is_alive: true },
    { round_num: 1, tick: 1996, steamid: '203', X: -580, Y: -547, Z: -160, active_weapon_name: 'weapon_ak47', is_alive: true },
    { round_num: 1, tick: 1996, steamid: '204', X: -655, Y: -547, Z: -160, active_weapon_name: 'weapon_deagle', is_alive: true },
    { round_num: 1, tick: 1996, steamid: '205', X: -755, Y: -547, Z: -160, active_weapon_name: 'weapon_awp', is_alive: true },
    // Kill B (tick 2120) — T1 holding c4, T2 close (~4.6m on open Mid)
    { round_num: 1, tick: 2118, steamid: '301', X: -180, Y: -547, Z: -160, velocity_X: 60, velocity_Y: 80, active_weapon_name: 'weapon_c4', is_alive: true },
    { round_num: 1, tick: 2118, steamid: '302', X: -5, Y: -547, Z: -160, active_weapon_name: 'weapon_ak47', is_alive: true },
    // Kill C (tick 2400) — CT3 killed by T2 (-5,-547); CT4 at (-130, -137) (~12.9m straight / >13.5m nav path, line to T2 passes through smoke at (-67, -342))
    { round_num: 1, tick: 2398, steamid: '203', X: -430, Y: -547, Z: -160, velocity_X: 0, velocity_Y: 0, active_weapon_name: 'weapon_knife_karambit', is_alive: true },
    { round_num: 1, tick: 2398, steamid: '204', X: -130, Y: -137, Z: -160, active_weapon_name: 'weapon_m4a1', is_alive: true },
    { round_num: 1, tick: 2398, steamid: '205', X: -1730, Y: -547, Z: -160, active_weapon_name: 'weapon_awp', is_alive: true },
    // Kill D (tick 3500) — post round end
    { round_num: 1, tick: 3498, steamid: '204', X: -580, Y: -547, Z: -160, active_weapon_name: 'weapon_m4a1', is_alive: true },
    { round_num: 1, tick: 3498, steamid: '205', X: -1730, Y: -547, Z: -160, active_weapon_name: 'weapon_awp', is_alive: true },
  ];

  // CT1 had 2 flashes + 1 HE + 1 smoke in snapshot at 1998, but threw 1 smoke at 1999 -> net unused = 2 flash + 1 HE ($700)
  const deathInventories = [
    {
      round_num: 1,
      tick: 1998,
      steamid: '201',
      items: ['weapon_ak47', 'weapon_flashbang', 'weapon_flashbang', 'weapon_hegrenade', 'weapon_smokegrenade'],
    },
  ];
  const grenades = [
    {
      round_num: 1,
      entity_id: 77,
      thrower_steamid: '201',
      thrower_side: 'CT',
      grenade_type: 'smokegrenade',
      tick: 1999,
      end_tick: 2150,
      x: -430, y: -547, z: -160,
      end_x: -230, end_y: -547, end_z: -160,
    },
  ];
  const blinds = [
    // CT1 blinded at tick 1960 for 2.0s (128 ticks -> ends at 2088; at killTick 2000 => 88/64 = 1.38s remaining)
    { round_num: 1, tick: 1960, attacker_steamid: '301', attacker_side: 'T', victim_steamid: '201', victim_side: 'CT', duration: 2.0 },
  ];
  const smokes = [
    // Active smoke covering (-67, -342) during Kill C (tick 2400)
    { round_num: 1, tick: 2300, end_tick: 3200, thrower_steamid: '302', x: -67, y: -342, z: -160 },
  ];

  const { deep } = buildAiPairFromParsed(
    makeBaseParsed({ players, rounds, kills, playerTicks, deathInventories, blinds, grenades, smokes }),
    { overviewFile: 'test.ov.json', deepFile: 'test.dp.json' },
  );

  const r1Kills = getKillsByRound(deep, 1);
  assert.equal(r1Kills.length, 4);

  const killA = r1Kills.find((k) => k.target_ids[0] === 'steam:201');
  const killB = r1Kills.find((k) => k.target_ids[0] === 'steam:301');
  const killC = r1Kills.find((k) => k.target_ids[0] === 'steam:203');
  const killD = r1Kills.find((k) => k.target_ids[0] === 'steam:204');

  // 1) Kill A: utility in hand, pre-tick priority, speed_2d=300, blind=true (~1.38s), net util=3 items ($700), traded, max 4 support_teammate_ids
  assert.equal(killA.data.victim_active_weapon, 'smokegrenade');
  assert.equal(killA.data.victim_active_weapon_category, 'utility');
  assert.equal(killA.data.victim_speed_2d, 300);
  assert.equal(killA.data.victim_blinded, true);
  assert.ok(killA.data.victim_blinded_sec >= 1.3 && killA.data.victim_blinded_sec <= 1.45, `got ${killA.data.victim_blinded_sec}`);
  assert.deepEqual(killA.data.victim_utility_items, ['flashbang', 'flashbang', 'hegrenade']);
  assert.equal(killA.data.victim_utility_count, 3);
  assert.equal(killA.data.victim_utility_value, 700);
  assert.equal(killA.data.trade_window_status, 'traded');
  assert.deepEqual(killA.data.support_teammate_ids, ['steam:203', 'steam:202', 'steam:204', 'steam:205']);
  pass('Kill A: utility in hand, pre-kill frame priority, speed_2d, blind, net unused utility & traded status');

  // 2) Kill B: C4 category, trade kill by attacker BUT victim untraded with close teammate -> missed_close_teammate
  assert.equal(killB.data.victim_active_weapon, 'c4');
  assert.equal(killB.data.victim_active_weapon_category, 'c4');
  assert.equal(killB.data.victim_speed_2d, 100);
  assert.equal(killB.data.victim_blinded, false);
  assert.equal(killB.data.victim_utility_items, null, 'missing death inventory must stay null');
  assert.equal(killB.data.victim_utility_count, null);
  assert.equal(killB.data.victim_utility_value, null);
  assert.equal(killB.data.trade_window_status, 'missed_close_teammate');
  assert.deepEqual(killB.data.support_teammate_ids, ['steam:302']);
  pass('Kill B: c4 category, unblinded false, null missing inventory & missed_close_teammate status');

  // 3) Kill C: knife_karambit -> knife/melee & blocked_by_smoke
  assert.equal(killC.data.victim_active_weapon, 'knife');
  assert.equal(killC.data.victim_active_weapon_category, 'melee');
  assert.equal(killC.data.smoke_blocked_support, true);
  assert.equal(killC.data.trade_window_status, 'blocked_by_smoke');
  pass('Kill C: knife normalized to melee & blocked_by_smoke status');

  // 4) Kill D: post-round-end kill -> round_end_or_save
  assert.equal(killD.data.trade_window_status, 'round_end_or_save');
  pass('Kill D: post-round-end kill classified as round_end_or_save');

  // 5) blocked_by_wall & isolated_no_teammate on de_dust2 (mid doors / wall occlusion) + Nuke multi-level isolation
  const nukeParsed = makeBaseParsed({
    mapName: 'de_nuke',
    players: [
      { steamid: '401', name: 'NCT1', team_name: 'Alpha', side: 'CT' },
      { steamid: '402', name: 'NCT2', team_name: 'Alpha', side: 'CT' },
      { steamid: '501', name: 'NT1', team_name: 'Bravo', side: 'T' },
    ],
    rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1400, end_tick: 3000, official_end_tick: 3200, winner_side: 'T', winner_team_name: 'Bravo' }],
    kills: [
      // NCT1 on Upper A killed; NCT2 directly underneath on Lower B -> excluded from support_teammate_ids & isolated_no_teammate
      {
        round_num: 1, tick: 2000,
        attacker_steamid: '501', attacker_side: 'T', victim_steamid: '401', victim_side: 'CT',
        weapon: 'ak47',
        attacker_position: { x: 400, y: -760, z: -416 },
        victim_position: { x: 680, y: -760, z: -416 },
      },
    ],
    playerTicks: [
      { round_num: 1, tick: 1998, steamid: '401', X: 680, Y: -760, Z: -416, active_weapon_name: 'weapon_ak47', is_alive: true },
      { round_num: 1, tick: 1998, steamid: '402', X: 680, Y: -760, Z: -768, active_weapon_name: 'weapon_m4a1', is_alive: true },
    ],
  });
  const { deep: nukeDeep } = buildAiPairFromParsed(nukeParsed, { overviewFile: 'n.ov.json', deepFile: 'n.dp.json' });
  const nukeKill = getKillsByRound(nukeDeep, 1)[0];
  assert.equal(nukeKill.data.trade_window_status, 'isolated_no_teammate');
  assert.deepEqual(nukeKill.data.support_teammate_ids, [], 'lower-deck teammate must NOT appear in support_teammate_ids');
  assert.equal(nukeKill.data.victim_blinded, null, 'missing blinds dataset must keep victim_blinded null');
  pass('Nuke multi-level: lower-deck teammate excluded from support_teammate_ids & missing blinds stays null');

  // 6) Deterministic blocked_by_wall across mirage_wall_connector_a_ramp (527, 580)
  //    Also pass replay_snapshots directly (primary path from parseDemo) to verify both replay_snapshots & player_ticks!
  const wallParsed = makeBaseParsed({
    mapName: 'de_mirage',
    players: [
      { steamid: '601', name: 'CT1', team_name: 'Alpha', side: 'CT' },
      { steamid: '602', name: 'CT2', team_name: 'Alpha', side: 'CT' },
      { steamid: '701', name: 'T1', team_name: 'Bravo', side: 'T' },
    ],
    rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1400, end_tick: 3000, official_end_tick: 3200, winner_side: 'T', winner_team_name: 'Bravo' }],
    kills: [
      {
        round_num: 1, tick: 2000,
        attacker_steamid: '701', attacker_side: 'T', victim_steamid: '601', victim_side: 'CT',
        weapon: 'ak47',
        attacker_position: { x: -595, y: -1037, z: -160 },
        victim_position: { x: 170, y: -1037, z: -160 },
      },
    ],
  });
  wallParsed.datasets.replay_snapshots = [
    { round_num: 1, tick: 1998, steamid: '601', x: 170, y: -1037, z: -160, active_weapon: 'weapon_ak47', alive: true },
    { round_num: 1, tick: 1998, steamid: '602', x: -595, y: -1437, z: -160, active_weapon: 'weapon_m4a1', alive: true },
  ];
  const { deep: wallDeep } = buildAiPairFromParsed(wallParsed, { overviewFile: 'w.ov.json', deepFile: 'w.dp.json' });
  const wallKill = getKillsByRound(wallDeep, 1)[0];
  assert.equal(wallKill.data.wall_blocked_support, true);
  assert.equal(wallKill.data.tradeable_window, false);
  assert.equal(wallKill.data.trade_window_status, 'blocked_by_wall');
  assert.equal(wallKill.data.victim_active_weapon, 'ak47');
  assert.equal(wallKill.data.victim_active_weapon_category, 'rifle');
  assert.deepEqual(wallKill.data.support_teammate_ids, ['steam:602']);
  pass('Mirage wall occlusion: blocked_by_wall verified via replay_snapshots primary path');

  // 6b) Nuke Lobby vs Yard (~7.5m straight-line same-deck) MUST be blocked_by_wall & record teammate_nearest_callout
  const nukeWallParsed = makeBaseParsed({
    mapName: 'de_nuke',
    players: [
      { steamid: '611', name: 'T1', team_name: 'Alpha', side: 'T' },
      { steamid: '612', name: 'T2', team_name: 'Alpha', side: 'T' },
      { steamid: '711', name: 'CT1', team_name: 'Bravo', side: 'CT' },
    ],
    rounds: [
      { round_num: 1, start_tick: 1000, freeze_end_tick: 1400, end_tick: 3000, official_end_tick: 3200, winner_side: 'CT', winner_team_name: 'Bravo' },
      { round_num: 2, start_tick: 4000, freeze_end_tick: 4400, end_tick: 6000, official_end_tick: 6200, winner_side: 'CT', winner_team_name: 'Bravo' },
    ],
    kills: [
      // R1: T1 in Lobby (rx:515, ry:592 -> world 152, -1258), T2 in pure Yard (rx:548, ry:621 -> world 383, -1460) ~7.8m
      {
        round_num: 1, tick: 2000,
        attacker_steamid: '711', attacker_side: 'CT', victim_steamid: '611', victim_side: 'T',
        weapon: 'm4a1_silencer',
        attacker_position: { x: 152, y: -900, z: -416 },
        victim_position: { x: 152, y: -1258, z: -416 },
      },
      // R2: T1 in west Lobby (rx:440, ry:585 -> world -373, -1208), T2 in Outside (rx:440, ry:626 -> world -373, -1495) ~7.3m
      {
        round_num: 2, tick: 5000,
        attacker_steamid: '711', attacker_side: 'CT', victim_steamid: '611', victim_side: 'T',
        weapon: 'm4a1_silencer',
        attacker_position: { x: -373, y: -900, z: -416 },
        victim_position: { x: -373, y: -1208, z: -416 },
      },
    ],
  });
  nukeWallParsed.datasets.replay_snapshots = [
    { round_num: 1, tick: 1998, steamid: '611', x: 152, y: -1258, z: -416, active_weapon: 'weapon_ak47', alive: true },
    { round_num: 1, tick: 1998, steamid: '612', x: 383, y: -1460, z: -416, active_weapon: 'weapon_ak47', alive: true },
    { round_num: 2, tick: 4998, steamid: '611', x: -373, y: -1208, z: -416, active_weapon: 'weapon_ak47', alive: true },
    { round_num: 2, tick: 4998, steamid: '612', x: -373, y: -1495, z: -416, active_weapon: 'weapon_ak47', alive: true },
  ];
  const { deep: nukeWallDeep } = buildAiPairFromParsed(nukeWallParsed, { overviewFile: 'nw.ov.json', deepFile: 'nw.dp.json' });
  const nwKill1 = getKillsByRound(nukeWallDeep, 1)[0];
  assert.ok(nwKill1.data.teammate_nearest_m < 8.5, `Expected close straight-line distance, got ${nwKill1.data.teammate_nearest_m}`);
  assert.equal(nwKill1.data.wall_blocked_support, true);
  assert.equal(nwKill1.data.tradeable_window, false);
  assert.equal(nwKill1.data.trade_window_status, 'blocked_by_wall');
  assert.equal(nwKill1.data.teammate_nearest_callout, 'Yard');

  const nwKill2 = getKillsByRound(nukeWallDeep, 2)[0];
  assert.ok(nwKill2.data.teammate_nearest_m < 8.5, `Expected close straight-line distance, got ${nwKill2.data.teammate_nearest_m}`);
  assert.equal(nwKill2.data.wall_blocked_support, true);
  assert.equal(nwKill2.data.tradeable_window, false);
  assert.equal(nwKill2.data.trade_window_status, 'blocked_by_wall');
  assert.equal(nwKill2.data.teammate_nearest_callout, 'Outside');
  pass('Nuke Lobby vs Yard & west Lobby vs Outside (<8.5m): blocked_by_wall + teammate_nearest_callout verified');

  // 7) Legacy match with NO player_ticks, NO death_inventories, NO blinds
  const legacyParsed = makeBaseParsed({
    mapName: 'de_inferno',
    players: [
      { steamid: '801', name: 'CT1', team_name: 'Alpha', side: 'CT' },
      { steamid: '901', name: 'T1', team_name: 'Bravo', side: 'T' },
    ],
    rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1400, end_tick: 3000, official_end_tick: 3200, winner_side: 'T', winner_team_name: 'Bravo' }],
    kills: [
      { round_num: 1, tick: 2000, attacker_steamid: '901', attacker_side: 'T', victim_steamid: '801', victim_side: 'CT', weapon: 'ak47' },
    ],
  });
  const { deep: legacyDeep } = buildAiPairFromParsed(legacyParsed, { overviewFile: 'l.ov.json', deepFile: 'l.dp.json' });
  const legacyKill = getKillsByRound(legacyDeep, 1)[0];
  assert.equal(legacyKill.data.victim_active_weapon, null);
  assert.equal(legacyKill.data.victim_active_weapon_category, null);
  assert.equal(legacyKill.data.victim_utility_items, null);
  assert.equal(legacyKill.data.victim_utility_count, null);
  assert.equal(legacyKill.data.victim_utility_value, null);
  assert.equal(legacyKill.data.victim_speed_2d, null);
  assert.equal(legacyKill.data.victim_blinded, null);
  assert.equal(legacyKill.data.support_teammate_ids, null);
  assert.equal(legacyKill.data.support_teammate_context, null);
  assert.equal(legacyKill.data.teammate_utility_by_id, null);
  assert.equal(legacyKill.data.alive_inventories_scope, 'unavailable');
  assert.equal(legacyKill.data.trade_window_status, null);
  pass('Legacy match without snapshots/inventory/blinds stays strictly null-safe');

  // 7b) v8.1 Action 8.1.1: alive_inventories_at_death populates teammate_utility_by_id, alive_inventories_scope & support_teammate_context
  const aliveInvParsed = makeBaseParsed({
    mapName: 'de_nuke',
    players: [
      { steamid: '701', name: 'Benny', team_name: 'Bravo', side: 'T' },
      { steamid: '702', name: 'Mate', team_name: 'Bravo', side: 'T' },
      { steamid: '801', name: 'Enemy', team_name: 'Alpha', side: 'CT' },
    ],
    rounds: [{ round_num: 6, start_tick: 40000, freeze_end_tick: 40600, end_tick: 46000, official_end_tick: 46500, winner_side: 'CT', winner_team_name: 'Alpha' }],
    kills: [
      {
        round_num: 6,
        tick: 43196,
        attacker_steamid: '801',
        attacker_name: 'Enemy',
        attacker_side: 'CT',
        victim_steamid: '701',
        victim_name: 'Benny',
        victim_side: 'T',
        weapon: 'm4a1_silencer',
        attacker_position: { x: 231, y: -1038, z: -416 },
        victim_position: { x: -150, y: -646, z: -416 },
      },
    ],
    playerTicks: [
      { round_num: 6, tick: 43195, steamid: '701', is_alive: true, x: -150, y: -646, z: -416, active_weapon_name: 'ak47' },
      { round_num: 6, tick: 43195, steamid: '702', is_alive: true, x: -150, y: -440, z: -416, active_weapon_name: 'ak47' },
      { round_num: 6, tick: 43195, steamid: '801', is_alive: true, x: 231, y: -1038, z: -416, active_weapon_name: 'm4a1_silencer' },
    ],
    deathInventories: [
      { round_num: 6, tick: 43196, steamid: '701', items: ['weapon_ak47', 'weapon_smokegrenade'] },
    ],
    aliveInventoriesAtDeath: [
      { round_num: 6, tick: 43195, kill_tick: 43196, steamid: '701', is_victim: true, items: ['weapon_ak47', 'weapon_smokegrenade'] },
      { round_num: 6, tick: 43195, kill_tick: 43196, steamid: '702', is_victim: false, items: ['weapon_ak47', 'weapon_flashbang', 'weapon_flashbang', 'weapon_molotov'] },
      { round_num: 6, tick: 43195, kill_tick: 43196, steamid: '801', is_victim: false, items: ['weapon_m4a1_silencer', 'weapon_hegrenade'] },
    ],
    grenades: [
      // Teammate 702 threw one flashbang right at tick 43195 -> must be subtracted so only 1 flashbang + molotov remain
      { round_num: 6, entity_id: 901, tick: 43195, steamid: '702', grenade_type: 'weapon_flashbang', x: -150, y: -440, z: -416 },
      { round_num: 6, entity_id: 901, tick: 43240, steamid: '702', grenade_type: 'weapon_flashbang', x: 50, y: -800, z: -400 },
    ],
  });
  const { deep: aliveInvDeep } = buildAiPairFromParsed(aliveInvParsed, { overviewFile: 'ai.ov.json', deepFile: 'ai.dp.json' });
  const nukeR6Kill = getKillsByRound(aliveInvDeep, 6)[0];
  assert.deepEqual(nukeR6Kill.data.support_teammate_ids, ['steam:702']);
  assert.equal(nukeR6Kill.data.alive_inventories_scope, 'all_alive');
  assert.deepEqual(nukeR6Kill.data.teammate_utility_by_id, {
    'steam:702': ['flashbang', 'molotov'],
  });
  assert.ok(Array.isArray(nukeR6Kill.data.support_teammate_context) && nukeR6Kill.data.support_teammate_context.length === 1);
  assert.equal(nukeR6Kill.data.support_teammate_context[0].player_id, 'steam:702');
  assert.equal(nukeR6Kill.data.support_teammate_context[0].level, 'upper');
  assert.ok(typeof nukeR6Kill.data.support_teammate_context[0].distance_m === 'number');
  // Victim-only fallback when alive_inventories_at_death is absent
  assert.equal(killA.data.alive_inventories_scope, 'victim_only');
  assert.equal(killA.data.teammate_utility_by_id, null);
  pass('v8.1 Action 8.1.1: alive_inventories_at_death, subtracted near-kill throw, scope flags & support_teammate_context');

  // 8) Slim deep.json carries zero snapshot rows & compact per-kill byte footprint
  stripSnapshotsForSlimDeep(deep);
  for (const r of deep.rounds) {
    assert.ok(!Array.isArray(r.snapshots_by_player) || r.snapshots_by_player.length === 0, 'slim deep must never restore snapshot rows');
  }
  const addedKeys = [
    'victim_active_weapon', 'victim_active_weapon_category', 'victim_utility_items',
    'victim_utility_count', 'victim_utility_value', 'victim_speed_2d',
    'victim_blinded', 'victim_blinded_sec', 'support_teammate_ids', 'trade_window_status',
  ];
  const avgAddedBytes = r1Kills.reduce((sum, k) => {
    const sub = {};
    for (const key of addedKeys) if (key in k.data) sub[key] = k.data[key];
    return sum + Buffer.byteLength(JSON.stringify(sub), 'utf8');
  }, 0) / r1Kills.length;
  assert.ok(avgAddedBytes <= 450, `Expected compact per-kill snapshot payload, got ${avgAddedBytes} B`);
  pass('Slim deep.json size discipline verified', `avgAdded=${Math.round(avgAddedBytes)} bytes/kill`);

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
    runDeathSnapshotTests();
  } catch (err) {
    console.error('death_snapshot_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
