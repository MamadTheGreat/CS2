#!/usr/bin/env node
/**
 * MatchMind CS2 — v7.0 Phase 1 Action 1.3.2 classifyRoundOutcomeReason Tests
 *
 * Verifies the rewritten logical hierarchy & edge-case guards for round_outcome_reason:
 *   1. Priority 1: time_expired (CT win by timer without bomb plant/explosion)
 *   2. Priority 2: eco_upset (eco/pistol vs higher buy or >= $1800/p deficit; excludes balanced pistol)
 *   3. Priority 3: clutch_win (winning team won 1vX clutch)
 *   4. Priority 4: advantage_thrown (5v3 / 2+ adv or sustained >=4.0s 5v4; excludes <4s trades, freeze-time self-kills, severe eco deficit)
 *   5. Priority 5: fast_collapse (>=3 loser deaths in <=5.0s close same-deck <=1100u OR no reciprocal trade; respects Nuke upper/lower decks)
 *   6. Priority 6: retake_success (defused) / retake_denied (exploded or >=2 CT post-plant deaths)
 *   7. Priority 7: site_execute_success (T plant, <=3 pre-plant T deaths, >=1 T smoke/flash, <2 CT post-plant deaths)
 *   8. Priority 8: utility_gap (concrete dmg >=55 & +35 diff OR >=2 effective flashes + Model C gap; excludes 0-dmg noise, anti-eco, negative score gap)
 *   9. Priority 9: opening_advantage vs untraded_isolation (TK/self-kill/post-round-end filtering, loserTeamkillCount guard)
 *  10. Schema compliance (overview + deep) & client i18n/fallback parity across all 11 reasons (fa/en)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';
import { ROUND_OUTCOME_REASONS, formatRoundOutcomeReason } from '../../public/js/pages/matches/matches-data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const OVERVIEW_SCHEMA = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-overview.schema.json'), 'utf8'),
);
const DEEP_SCHEMA = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-deep.schema.json'), 'utf8'),
);

const TICK_RATE = 64;

function makeStandardPlayers() {
  return [
    { steamid: '101', name: 'CT1', team_name: 'Alpha', side: 'CT' },
    { steamid: '102', name: 'CT2', team_name: 'Alpha', side: 'CT' },
    { steamid: '103', name: 'CT3', team_name: 'Alpha', side: 'CT' },
    { steamid: '104', name: 'CT4', team_name: 'Alpha', side: 'CT' },
    { steamid: '105', name: 'CT5', team_name: 'Alpha', side: 'CT' },
    { steamid: '201', name: 'T1', team_name: 'Bravo', side: 'T' },
    { steamid: '202', name: 'T2', team_name: 'Bravo', side: 'T' },
    { steamid: '203', name: 'T3', team_name: 'Bravo', side: 'T' },
    { steamid: '204', name: 'T4', team_name: 'Bravo', side: 'T' },
    { steamid: '205', name: 'T5', team_name: 'Bravo', side: 'T' },
  ];
}

function makeRoundBase({
  roundNum = 2,
  freezeEnd = 1200,
  endTick = 7600,
  officialEndTick = 7920,
  winnerSide = 'CT',
  winnerTeamName = winnerSide === 'CT' ? 'Alpha' : 'Bravo',
  reason = winnerSide === 'CT' ? 'ct_killed_t' : 't_killed_ct',
} = {}) {
  return {
    round_num: roundNum,
    start_tick: 600,
    freeze_end_tick: freezeEnd,
    end_tick: endTick,
    official_end_tick: officialEndTick,
    winner_side: winnerSide,
    winner_team_name: winnerTeamName,
    reason,
  };
}

function runScenario({
  mapName = 'de_anubis',
  rounds,
  kills = [],
  damages = [],
  blinds = [],
  grenades = [],
  smokes = [],
  fires = [],
  bomb = [],
  roundEconomy = [],
  playerTicks = [],
}) {
  const players = makeStandardPlayers();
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

  const roundTickSideLookup = new Map();
  for (const r of rounds) {
    for (const p of players) {
      roundTickSideLookup.set(`${r.round_num}:${p.steamid}`, p.side);
    }
  }

  const parsed = {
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
      damages,
      shots: [],
      blinds,
      grenades,
      smokes,
      fires,
      bomb,
      purchases: [],
      round_economy: roundEconomy,
      player_ticks: playerTicks,
      death_inventories: [],
    },
    roundTickSideLookup,
  };

  const pair = buildAiPairFromParsed(parsed);
  const ovErrors = validateAgainstSchema(OVERVIEW_SCHEMA, OVERVIEW_SCHEMA, pair.overview);
  const dpErrors = validateAgainstSchema(DEEP_SCHEMA, DEEP_SCHEMA, pair.deep);
  assert.deepEqual(ovErrors, [], `Overview schema errors: ${ovErrors.slice(0, 5).join('; ')}`);
  assert.deepEqual(dpErrors, [], `Deep schema errors: ${dpErrors.slice(0, 5).join('; ')}`);
  return pair;
}

function getReason(pair, roundNum) {
  const ov = pair.overview.rounds.find((r) => r.round_number === roundNum);
  const dp = pair.deep.rounds.find((r) => r.round_number === roundNum);
  assert.ok(ov && dp, `Round ${roundNum} must exist`);
  assert.equal(ov.round_outcome_reason ?? null, dp.outcome?.round_outcome_reason ?? null,
    `Overview/Deep mismatch on round ${roundNum}`);
  return dp.outcome?.round_outcome_reason ?? null;
}

function fullBuyEcon(roundNum, { ctEq = 24000, tEq = 23500 } = {}) {
  return [
    { round_num: roundNum, side: 'CT', equipment_value: ctEq, player_count: 5 },
    { round_num: roundNum, side: 'T', equipment_value: tEq, player_count: 5 },
  ];
}

function killEv(roundNum, tick, attId, vicId, {
  attSide,
  vicSide,
  weapon = 'ak47',
  vicPos = { x: 0, y: 0, z: 0 },
  attPos = { x: 400, y: 0, z: 0 },
} = {}) {
  return {
    round_num: roundNum,
    tick,
    attacker_steamid: attId,
    attacker_name: attId ? `P${attId}` : null,
    attacker_side: attSide ?? (attId && attId.startsWith('1') ? 'CT' : attId ? 'T' : null),
    victim_steamid: vicId,
    victim_name: `P${vicId}`,
    victim_side: vicSide ?? (vicId.startsWith('1') ? 'CT' : 'T'),
    weapon,
    headshot: false,
    attacker_position: attPos,
    victim_position: vicPos,
  };
}

export function runRoundOutcomeReasonTests({ quiet = false } = {}) {
  const checks = [];
  const pass = (label, detail = '') => {
    checks.push({ label, detail });
    if (!quiet) console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('=== Action 1.3.2 classifyRoundOutcomeReason Hierarchy Tests ===');

  // 1) Priority 1: time_expired (even if winner also has heavy utility or opening advantage)
  {
    const pair = runScenario({
      rounds: [makeRoundBase({ roundNum: 2, winnerSide: 'CT', reason: 'target_saved' })],
      kills: [killEv(2, 2000, '101', '201')],
      roundEconomy: fullBuyEcon(2),
    });
    assert.equal(getReason(pair, 2), 'time_expired');
    pass('Priority 1: time_expired', 'CT timer save wins over opening_advantage');
  }

  // 2) Priority 2: eco_upset (eco vs full_buy) overrides utility_gap & balanced pistol excluded
  {
    const pair = runScenario({
      rounds: [
        makeRoundBase({ roundNum: 1, winnerSide: 'T', reason: 't_killed_ct' }), // pistol_round
        makeRoundBase({ roundNum: 2, winnerSide: 'T', reason: 't_killed_ct' }), // T eco ($700/p) beats CT full ($4800/p)
        makeRoundBase({ roundNum: 3, winnerSide: 'CT', reason: 'ct_killed_t' }), // CT force ($2600/p) beats T full ($4800/p) -> deficit $2200 >= $1800
      ],
      kills: [
        // R1: T pistol win
        killEv(1, 2000, '201', '101'),
        killEv(1, 2400, '202', '102'),
        killEv(1, 2800, '203', '103'),
        killEv(1, 3200, '204', '104'),
        killEv(1, 3600, '205', '105'),
        // R2: T eco upset with HE damage (must still be eco_upset, not utility_gap)
        killEv(2, 2000, '201', '101', { weapon: 'deagle' }),
        killEv(2, 2600, '202', '102', { weapon: 'deagle' }),
        // R3: CT force ($2600/p) beats T full ($4800/p)
        killEv(3, 2000, '101', '201', { weapon: 'famas' }),
        killEv(3, 2700, '102', '202', { weapon: 'famas' }),
      ],
      grenades: [
        { round_num: 2, tick: 1900, thrower_steamid: '201', type: 'hegrenade', x: 0, y: 0, z: 0, detonate_tick: 1960 },
      ],
      damages: [
        { round_num: 2, tick: 1960, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'hegrenade', dmg_health: 68 },
      ],
      roundEconomy: [
        { round_num: 1, side: 'CT', equipment_value: 3800, player_count: 5 },
        { round_num: 1, side: 'T', equipment_value: 3600, player_count: 5 },
        { round_num: 2, side: 'CT', equipment_value: 24000, player_count: 5 },
        { round_num: 2, side: 'T', equipment_value: 3500, player_count: 5 },
        { round_num: 3, side: 'CT', equipment_value: 13000, player_count: 5 },
        { round_num: 3, side: 'T', equipment_value: 24000, player_count: 5 },
      ],
    });
    assert.equal(getReason(pair, 1), 'opening_advantage', 'Regulation pistol round is NOT eco_upset');
    assert.equal(getReason(pair, 2), 'eco_upset', 'Eco vs full_buy triggers eco_upset ahead of utility_gap/opening_advantage');
    assert.equal(getReason(pair, 3), 'eco_upset', 'Force ($2600/p) vs full_buy ($4800/p) deficit >= $1800 triggers eco_upset');
    pass('Priority 2: eco_upset', 'eco vs full_buy + >=$1800/p force upset; balanced pistol excluded');
  }

  // 3) Priority 3: clutch_win
  {
    const pair = runScenario({
      rounds: [makeRoundBase({ roundNum: 2, winnerSide: 'CT', reason: 'bomb_defused' })],
      kills: [
        killEv(2, 1600, '201', '102'),
        killEv(2, 1700, '202', '103'),
        killEv(2, 1800, '203', '104'),
        killEv(2, 1900, '204', '105'),
        // CT1 is now 1v5, clutch attempt starts at tick 1900 vs 201..205 -> CT1 wins 1v2 if 3 T already died or 1v3 if 2 died; make it clean 1v2:
        killEv(2, 1500, '102', '203'),
        killEv(2, 1550, '103', '204'),
        killEv(2, 1650, '104', '205'),
        // Wait: adjust timestamps so 1v2 starts at 1900 -> CT1 kills 201 and 202
        killEv(2, 2300, '101', '201'),
        killEv(2, 2500, '101', '202'),
      ],
      bomb: [
        { round_num: 2, tick: 2100, event: 'planted', site: 'A', steamid: '201' },
        { round_num: 2, tick: 2700, event: 'defused', site: 'A', steamid: '101' },
      ],
      roundEconomy: fullBuyEcon(2),
    });
    assert.equal(getReason(pair, 2), 'clutch_win');
    pass('Priority 3: clutch_win', '1v2 clutch win supersedes retake_success and advantage_thrown');
  }

  // 4) Priority 4: advantage_thrown (5v3, sustained >=4s 5v4, <4s instant trade rejection, freeze-time self-kill rejection, severe eco deficit guard)
  {
    const pair = runScenario({
      rounds: [
        makeRoundBase({ roundNum: 2, winnerSide: 'CT', reason: 'ct_killed_t' }), // 5v3 throw (T got 2 kills first, then CT won)
        makeRoundBase({ roundNum: 3, winnerSide: 'CT', reason: 'ct_killed_t' }), // Sustained opening 5v4 (6s >= 4.0s)
        makeRoundBase({ roundNum: 4, winnerSide: 'CT', reason: 'ct_killed_t' }), // Instant trade 5v4->4v4 in 2.5s (<4.0s) -> NOT advantage_thrown
        makeRoundBase({ roundNum: 5, winnerSide: 'CT', reason: 'ct_killed_t' }), // Freeze-time self_elimination before freezeEnd (tick 900 < 1200) -> NOT advantage_thrown
        makeRoundBase({ roundNum: 6, winnerSide: 'CT', reason: 'ct_killed_t' }), // Winner full_buy ($4800/p) vs Loser eco ($1500/p) -> severe eco deficit blocks advantage_thrown
      ],
      kills: [
        // R2: T takes 2 quick kills (5v3 advantage for loser T), then CT kills 3 (still 3v2? make CT kill all 5 cleanly without triggering 1vX clutch: T loses 5 after getting 2)
        killEv(2, 1600, '201', '104'),
        killEv(2, 1700, '202', '105'),
        // Wait: 3 CT alive vs 5 T alive -> make T lose 1 by 1 without CT reaching 1vX clutch
        killEv(2, 2000, '101', '201'),
        killEv(2, 2100, '102', '202'),
        killEv(2, 2200, '103', '203'),
        killEv(2, 2700, '101', '204'),
        killEv(2, 3200, '102', '205'),

        // R3: T kills CT5 at 1500 (5v4), next kill at 1890 -> 390 ticks = 6.09s >= 4.0s, then CT wins cleanly 4v0 spread out
        killEv(3, 1500, '201', '105'),
        killEv(3, 1890, '101', '201'),
        killEv(3, 2400, '102', '202'),
        killEv(3, 2900, '103', '203'),
        killEv(3, 3400, '104', '204'),
        killEv(3, 3900, '101', '205'),

        // R4: T kills CT5 at 1500 (5v4), CT1 trades 201 at 1660 (160 ticks = 2.5s < 4.0s, 4v4), then CT wins spread out
        killEv(4, 1500, '201', '105'),
        killEv(4, 1660, '101', '201'),
        killEv(4, 2200, '101', '202'),
        killEv(4, 2800, '102', '203'),
        killEv(4, 3400, '103', '204'),
        killEv(4, 4000, '104', '205'),

        // R5: CT5 self-elimination in freeze-time (tick 900 < 1200), then CT takes clean first kill at 1500
        { round_num: 5, tick: 900, attacker_steamid: null, attacker_side: null, victim_steamid: '105', victim_side: 'CT', weapon: 'world', victim_position: { x: 0, y: 0, z: 0 } },
        killEv(5, 1500, '101', '201'),
        killEv(5, 2200, '102', '202'),

        // R6: CT full_buy ($24300), T eco ($7950). T gets 1 pick at 1500 and holds 5v4 for 7s, then CT wins
        killEv(6, 1500, '201', '105'),
        killEv(6, 1950, '101', '201'),
        killEv(6, 2500, '102', '202'),
        killEv(6, 3100, '103', '203'),
        killEv(6, 3700, '104', '204'),
        killEv(6, 4300, '101', '205'),
      ],
      roundEconomy: [
        ...fullBuyEcon(2),
        ...fullBuyEcon(3),
        ...fullBuyEcon(4),
        ...fullBuyEcon(5),
        { round_num: 6, side: 'CT', equipment_value: 24300, player_count: 5 },
        { round_num: 6, side: 'T', equipment_value: 7950, player_count: 5 },
      ],
    });
    assert.equal(getReason(pair, 2), 'advantage_thrown', '5v3 advantage thrown');
    assert.equal(getReason(pair, 3), 'advantage_thrown', 'Sustained 5v4 >= 4.0s thrown');
    assert.notEqual(getReason(pair, 4), 'advantage_thrown', 'Instant <4s 5v4 trade must NOT trigger advantage_thrown');
    assert.equal(getReason(pair, 5), 'opening_advantage', 'Freeze-time self-kill excluded -> opening_advantage');
    assert.notEqual(getReason(pair, 6), 'advantage_thrown', 'Severe eco deficit protects anti-eco winner against false advantage_thrown');
    pass('Priority 4: advantage_thrown', '5v3 & >=4s 5v4 detected; <4s trade, freeze-time self-kill & eco deficit excluded');
  }

  // 5) Priority 5: fast_collapse (close same-deck spraydown <=1100u WITH trade vs spread no-trade vs Nuke deck separation vs retake >1100u)
  {
    // 5a: Anubis R16 style — 4 loser deaths in 2.6s within 590u on same_deck even though 1 CT dies to trade
    const anubisPair = runScenario({
      mapName: 'de_anubis',
      rounds: [
        makeRoundBase({ roundNum: 2, winnerSide: 'CT', reason: 'ct_killed_t' }), // close spraydown <= 1100u with trade -> fast_collapse
        makeRoundBase({ roundNum: 3, winnerSide: 'CT', reason: 'ct_killed_t' }), // spread > 1100u, 0 reciprocal trades -> fast_collapse
        makeRoundBase({ roundNum: 4, winnerSide: 'CT', reason: 'bomb_defused' }), // Anubis R6 style: bomb defused, spread 1350u (>1100u), WITH a reciprocal trade -> stays retake_success
      ],
      kills: [
        // R2: T takes first kill at 1400 (CT5 dies, immediately traded at 1500 so <4s), then 4 T die in 2.5s within 590u
        killEv(2, 1400, '201', '105', { vicPos: { x: 200, y: 200, z: 0 }, attPos: { x: 300, y: 250, z: 0 } }),
        killEv(2, 1500, '101', '201', { vicPos: { x: 300, y: 250, z: 0 }, attPos: { x: 200, y: 200, z: 0 } }),
        killEv(2, 1560, '101', '202', { vicPos: { x: 420, y: 310, z: 0 }, attPos: { x: 200, y: 200, z: 0 } }),
        killEv(2, 1620, '102', '203', { vicPos: { x: 520, y: 400, z: 0 }, attPos: { x: 200, y: 200, z: 0 } }),
        killEv(2, 1660, '102', '204', { vicPos: { x: 580, y: 420, z: 0 }, attPos: { x: 200, y: 200, z: 0 } }),
        // R3: Spread across map (>2000u) within 3.5s, 0 winner deaths
        killEv(3, 2000, '101', '201', { vicPos: { x: -1200, y: -1200, z: 0 } }),
        killEv(3, 2100, '102', '202', { vicPos: { x: 100, y: 100, z: 0 } }),
        killEv(3, 2220, '103', '203', { vicPos: { x: 1400, y: 1200, z: 0 } }),
        // R4: Bomb defused, T deaths 1350u apart within 4s WITH a CT trade death in window -> retake_success
        killEv(4, 2400, '101', '201', { vicPos: { x: 0, y: 0, z: 0 } }),
        killEv(4, 2440, '202', '101', { vicPos: { x: 200, y: 0, z: 0 } }),
        killEv(4, 2500, '102', '202', { vicPos: { x: 1350, y: 0, z: 0 } }),
        killEv(4, 2600, '103', '203', { vicPos: { x: 600, y: 400, z: 0 } }),
      ],
      bomb: [
        { round_num: 4, tick: 2100, event: 'planted', site: 'A', steamid: '201' },
        { round_num: 4, tick: 2900, event: 'defused', site: 'A', steamid: '102' },
      ],
      roundEconomy: [
        ...fullBuyEcon(2),
        ...fullBuyEcon(3),
        ...fullBuyEcon(4),
      ],
    });
    assert.equal(getReason(anubisPair, 2), 'fast_collapse', 'Close same-deck <=1100u multi-death with trade triggers fast_collapse');
    assert.equal(getReason(anubisPair, 3), 'fast_collapse', 'Spread >=3 loser deaths in <=5s with 0 reciprocal trades triggers fast_collapse');
    assert.equal(getReason(anubisPair, 4), 'retake_success', 'Spread >1100u with trade does NOT steal retake_success');

    // 5b: Nuke upper vs lower floor separation (even at close XY coords, opposite z decks + reciprocal trade must NOT count as close same-deck)
    const nukePair = runScenario({
      mapName: 'de_nuke',
      rounds: [makeRoundBase({ roundNum: 2, winnerSide: 'CT', reason: 'bomb_defused' })],
      kills: [
        killEv(2, 2400, '101', '201', { vicPos: { x: 500, y: -950, z: -400 } }), // upper
        killEv(2, 2430, '202', '101', { vicPos: { x: 550, y: -950, z: -400 } }), // CT dies -> breaks noReciprocalTrade
        killEv(2, 2480, '102', '202', { vicPos: { x: 520, y: -940, z: -720 } }), // lower (below -495)
        killEv(2, 2540, '103', '203', { vicPos: { x: 540, y: -920, z: -720 } }), // lower
      ],
      bomb: [
        { round_num: 2, tick: 2100, event: 'planted', site: 'B', steamid: '201' },
        { round_num: 2, tick: 2800, event: 'defused', site: 'B', steamid: '103' },
      ],
      roundEconomy: fullBuyEcon(2),
    });
    assert.equal(getReason(nukePair, 2), 'retake_success', 'Nuke upper/lower split blocks same-deck fast_collapse when traded');
    pass('Priority 5: fast_collapse', 'Close same-deck <=1100u & no-trade spread collapse; Nuke deck separation & retake preserved');
  }

  // 6) Priority 6 & 7: retake_success, retake_denied, site_execute_success
  {
    const pair = runScenario({
      rounds: [
        makeRoundBase({ roundNum: 2, winnerSide: 'CT', reason: 'bomb_defused' }),
        makeRoundBase({ roundNum: 3, winnerSide: 'T', reason: 'bomb_exploded' }),
        makeRoundBase({ roundNum: 4, winnerSide: 'T', reason: 't_killed_ct' }), // Bomb planted, >=2 CT deaths post-plant -> retake_denied
        makeRoundBase({ roundNum: 5, winnerSide: 'T', reason: 't_killed_ct' }), // Bomb planted, 1 T smoke pre-plant, <=3 T deaths pre-plant, only 1 CT death post-plant -> site_execute_success
      ],
      kills: [
        // R2: 1 kill pre-plant, 1 kill post-plant, CT defuses
        killEv(2, 1600, '101', '201'),
        // R3: Bomb explodes
        killEv(3, 1600, '201', '101'),
        // R4: Plant at 2200; CT dies twice post-plant (2500, 2900 -> >=2) -> retake_denied
        killEv(4, 1600, '201', '101'),
        killEv(4, 2500, '202', '102'),
        killEv(4, 2900, '203', '103'),
        // R5: Plant at 2400; 4 CT die BEFORE plant (spaced >5s? wait: make 2 CT die before plant cleanly, 1 CT dies post-plant -> <2 CT post-plant deaths)
        killEv(5, 1500, '201', '101'),
        killEv(5, 1850, '202', '102'),
        killEv(5, 2200, '203', '103'),
        killEv(5, 2250, '104', '201'),
        killEv(5, 2600, '202', '104'),
      ],
      grenades: [
        { round_num: 5, tick: 1900, thrower_steamid: '201', type: 'smokegrenade', x: 100, y: 100, z: 0, detonate_tick: 2020 },
      ],
      smokes: [
        { round_num: 5, tick: 2020, thrower_steamid: '201', x: 100, y: 100, z: 0, start_tick: 2020, end_tick: 3200 },
      ],
      bomb: [
        { round_num: 2, tick: 2000, event: 'planted', site: 'A', steamid: '202' },
        { round_num: 2, tick: 2600, event: 'defused', site: 'A', steamid: '101' },
        { round_num: 3, tick: 2000, event: 'planted', site: 'B', steamid: '201' },
        { round_num: 3, tick: 4600, event: 'exploded', site: 'B', steamid: '201' },
        { round_num: 4, tick: 2200, event: 'planted', site: 'A', steamid: '201' },
        { round_num: 5, tick: 2400, event: 'planted', site: 'A', steamid: '201' },
      ],
      roundEconomy: [
        ...fullBuyEcon(2),
        ...fullBuyEcon(3),
        ...fullBuyEcon(4),
        ...fullBuyEcon(5),
      ],
    });
    assert.equal(getReason(pair, 2), 'retake_success');
    assert.equal(getReason(pair, 3), 'retake_denied', 'Bomb explosion gives retake_denied');
    assert.equal(getReason(pair, 4), 'retake_denied', '>=2 CT post-plant deaths gives retake_denied');
    assert.equal(getReason(pair, 5), 'site_execute_success', 'Clean execute with pre-plant smoke and <2 CT post-plant deaths gives site_execute_success');
    pass('Priority 6 & 7: retake & execute', 'retake_success, retake_denied (explode/2+ post-plant CT), site_execute_success');
  }

  // 7) Priority 8: utility_gap (true utility gap vs 0-dmg denial noise vs negative Model C score vs anti-eco guard)
  {
    const pair = runScenario({
      mapName: 'de_mirage',
      rounds: [
        makeRoundBase({ roundNum: 2, winnerSide: 'CT', reason: 'ct_killed_t' }), // Real utility_gap: 2 HEs deal 90 dmg (T loses opening pick cleanly? Make T get 1st kill immediately traded <4s so opening_advantage does NOT hide utility_gap!)
        makeRoundBase({ roundNum: 3, winnerSide: 'CT', reason: 'ct_killed_t' }), // 0 dmg + only 2 smokes (no direct_impact) -> NOT utility_gap -> opening_advantage (or untraded)
        makeRoundBase({ roundNum: 4, winnerSide: 'CT', reason: 'ct_killed_t' }), // Loser out-damages & out-scores winner in Model C -> NOT utility_gap
        makeRoundBase({ roundNum: 5, winnerSide: 'CT', reason: 'ct_killed_t' }), // Effective flashes >= 2 (1 flash assist + 1 >=1.5s enemy blind -> triggers utility_gap)
        makeRoundBase({ roundNum: 6, winnerSide: 'CT', reason: 'ct_killed_t' }), // Anti-eco ($24000 vs $7000) -> utility_gap suppressed even with 100 HE dmg
      ],
      kills: [
        // Helper opening in R2, R4, R5, R6: T gets first kill at 1500, immediately traded at 1620 (<4s)
        killEv(2, 1500, '201', '105'),
        killEv(2, 1620, '101', '201'),
        // R3: CT gets 0-dmg smokes + takes opening kill
        killEv(3, 1800, '101', '201'),
        // R4: T gets 1st kill then instant trade, only 2 T deaths so not untraded_isolation
        killEv(4, 1500, '201', '105'),
        killEv(4, 1620, '101', '201'),
        // R5: T gets 1st kill (assisted by nothing) then CT1 flashes & kills 202 (flash assist from CT2) + 203 blinded 2.1s by CT3
        killEv(5, 1500, '201', '105'),
        killEv(5, 1620, '101', '201'),
        { ...killEv(5, 2100, '101', '202'), assister_steamid: '102', assisted_flash: true },
        // R6: Anti-eco
        killEv(6, 1500, '201', '105'),
        killEv(6, 1620, '101', '201'),
      ],
      grenades: [
        // R2: Two CT HEs dealing 55 + 40 = 95 dmg
        { round_num: 2, tick: 1700, thrower_steamid: '101', type: 'hegrenade', x: 100, y: 100, z: 0, detonate_tick: 1760 },
        { round_num: 2, tick: 1850, thrower_steamid: '102', type: 'hegrenade', x: 120, y: 100, z: 0, detonate_tick: 1910 },
        // R3: Two CT smokes, 0 damage
        { round_num: 3, tick: 1500, thrower_steamid: '101', type: 'smokegrenade', x: -100, y: 100, z: 0, detonate_tick: 1580 },
        { round_num: 3, tick: 1550, thrower_steamid: '102', type: 'smokegrenade', x: 100, y: 100, z: 0, detonate_tick: 1630 },
        // R4: CT throws 1 HE (60 dmg) & 3 wasted flashes; T throws 1 HE (75 dmg) -> winDmg < loseDmg & lower avg score
        { round_num: 4, tick: 1700, thrower_steamid: '101', type: 'hegrenade', x: 100, y: 100, z: 0, detonate_tick: 1760 },
        { round_num: 4, tick: 1750, thrower_steamid: '102', type: 'flashbang', x: 2000, y: 2000, z: 0, detonate_tick: 1810 },
        { round_num: 4, tick: 1800, thrower_steamid: '103', type: 'flashbang', x: 2000, y: 2000, z: 0, detonate_tick: 1860 },
        { round_num: 4, tick: 1850, thrower_steamid: '104', type: 'flashbang', x: 2000, y: 2000, z: 0, detonate_tick: 1910 },
        { round_num: 4, tick: 1720, thrower_steamid: '202', type: 'hegrenade', x: -100, y: -100, z: 0, detonate_tick: 1780 },
        // R5: Two effective CT flashes
        { round_num: 5, tick: 2040, thrower_steamid: '102', type: 'flashbang', x: 300, y: 300, z: 0, detonate_tick: 2080 },
        { round_num: 5, tick: 2300, thrower_steamid: '103', type: 'flashbang', x: 350, y: 300, z: 0, detonate_tick: 2340 },
        // R6: Two CT HEs on anti-eco
        { round_num: 6, tick: 1700, thrower_steamid: '101', type: 'hegrenade', x: 100, y: 100, z: 0, detonate_tick: 1760 },
        { round_num: 6, tick: 1850, thrower_steamid: '102', type: 'hegrenade', x: 120, y: 100, z: 0, detonate_tick: 1910 },
      ],
      damages: [
        { round_num: 2, tick: 1760, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'hegrenade', dmg_health: 55 },
        { round_num: 2, tick: 1910, attacker_steamid: '102', attacker_side: 'CT', victim_steamid: '203', victim_side: 'T', weapon: 'hegrenade', dmg_health: 40 },
        { round_num: 4, tick: 1760, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'hegrenade', dmg_health: 60 },
        { round_num: 4, tick: 1780, attacker_steamid: '202', attacker_side: 'T', victim_steamid: '102', victim_side: 'CT', weapon: 'hegrenade', dmg_health: 75 },
        { round_num: 6, tick: 1760, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'hegrenade', dmg_health: 55 },
        { round_num: 6, tick: 1910, attacker_steamid: '102', attacker_side: 'CT', victim_steamid: '203', victim_side: 'T', weapon: 'hegrenade', dmg_health: 45 },
      ],
      blinds: [
        { round_num: 5, tick: 2080, attacker_steamid: '102', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', duration: 2.2 },
        { round_num: 5, tick: 2340, attacker_steamid: '103', attacker_side: 'CT', victim_steamid: '203', victim_side: 'T', duration: 2.1 },
      ],
      roundEconomy: [
        ...fullBuyEcon(2),
        ...fullBuyEcon(3),
        ...fullBuyEcon(4),
        ...fullBuyEcon(5),
        { round_num: 6, side: 'CT', equipment_value: 24000, player_count: 5 },
        { round_num: 6, side: 'T', equipment_value: 7000, player_count: 5 },
      ],
    });
    assert.equal(getReason(pair, 2), 'utility_gap', '95 HE dmg + Model C direct_impact gap -> utility_gap');
    assert.equal(getReason(pair, 3), 'opening_advantage', '0-dmg smokes never trigger utility_gap');
    assert.equal(getReason(pair, 4), null, 'Negative dmg/score balance never triggers utility_gap');
    assert.equal(getReason(pair, 5), 'utility_gap', '>=2 effective flashes (>=1.5s / assist) + Model C score gap -> utility_gap');
    assert.equal(getReason(pair, 6), null, 'Anti-eco protects against false utility_gap');
    pass('Priority 8: utility_gap', 'Dmg/flashes + Model C gap verified; 0-dmg noise, negative gap & anti-eco rejected');
  }

  // 8) Priority 9: opening_advantage vs untraded_isolation + TK & post-round-end filtering
  {
    const pair = runScenario({
      rounds: [
        makeRoundBase({ roundNum: 2, winnerSide: 'CT', reason: 'ct_killed_t' }), // Anubis R9 style: T teamkills T5 at 1500, then CT gets 1st enemy kill + wins -> opening_advantage (NOT untraded_isolation)
        makeRoundBase({ roundNum: 3, winnerSide: 'CT', reason: 'ct_killed_t' }), // T gets 1st kill (instant trade <4s), then T loses 3 more untraded deaths (3/4 = 75% > 60%) -> untraded_isolation
        makeRoundBase({ roundNum: 4, endTick: 3000, officialEndTick: 3500, winnerSide: 'CT', reason: 'ct_killed_t' }), // Post-round-end kills (tick 3200, 3300 > 3000) excluded -> does NOT inflate untraded_isolation
      ],
      kills: [
        // R2: T teamkill (204 -> 205), then CT takes clean opening kill, plus 3 T deaths (no TK guard would wrongly tag untraded_isolation if T had first kill)
        killEv(2, 1500, '204', '205', { attSide: 'T', vicSide: 'T' }),
        killEv(2, 1700, '101', '201'),
        killEv(2, 2300, '102', '202'),
        killEv(2, 2900, '103', '203'),
        // R3: T gets clean first kill at 1500, traded immediately at 1650 (<4s); 3 more T die untraded spaced >5s apart
        killEv(3, 1500, '201', '105'),
        killEv(3, 1650, '101', '201'),
        killEv(3, 2200, '102', '202'),
        killEv(3, 2800, '103', '203'),
        killEv(3, 3400, '104', '204'),
        // R4: T gets 1st kill, instant trade (1 untraded T death), then 2 T die AFTER end_tick 3000 (ticks 3200, 3300)
        killEv(4, 1500, '201', '105'),
        killEv(4, 1650, '101', '201'),
        killEv(4, 3200, '102', '202'),
        killEv(4, 3300, '103', '203'),
      ],
      roundEconomy: [
        ...fullBuyEcon(2),
        ...fullBuyEcon(3),
        ...fullBuyEcon(4),
      ],
    });
    assert.equal(getReason(pair, 2), 'opening_advantage', 'Loser TK ignored for clean first kill -> opening_advantage');
    assert.equal(getReason(pair, 3), 'untraded_isolation', '>60% clean untraded loser deaths without TK -> untraded_isolation');
    assert.equal(getReason(pair, 4), null, 'Post-round-end kills (> end_tick) do not inflate untraded_isolation');
    pass('Priority 9: opening_advantage & untraded_isolation', 'TK & post-round-end kills filtered properly');
  }

  // 9) Client i18n & matches-data.js parity across all 11 ROUND_OUTCOME_REASONS
  {
    assert.equal(ROUND_OUTCOME_REASONS.length, 11, 'ROUND_OUTCOME_REASONS must contain 11 v7.0 reasons');
    assert.ok(ROUND_OUTCOME_REASONS.includes('advantage_thrown'));
    assert.ok(ROUND_OUTCOME_REASONS.includes('fast_collapse'));

    const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public', 'i18n', 'i18n.js'), 'utf8');
    const sandbox = {
      window: {},
      document: { documentElement: { lang: 'en', setAttribute: () => {} }, querySelectorAll: () => [] },
      localStorage: { getItem: () => null, setItem: () => {} },
      navigator: { language: 'en-US' },
      Intl,
      console,
    };
    vm.runInNewContext(i18nSrc, sandbox);
    const i18n = sandbox.window.CS2I18n;
    assert.ok(i18n, 'CS2I18n loaded');

    for (const reason of ROUND_OUTCOME_REASONS) {
      i18n.setLocale('fa');
      const faI18n = i18n.t(`roundOutcome.${reason}`);
      const faFallback = formatRoundOutcomeReason(reason, 'fa', null);
      const faWired = formatRoundOutcomeReason(reason, 'fa', (k) => i18n.t(k));
      assert.ok(faI18n && faI18n !== `roundOutcome.${reason}`, `Missing fa i18n for ${reason}`);
      assert.ok(faFallback && faFallback.length > 0, `Missing fa fallback for ${reason}`);
      assert.equal(faWired, faI18n);

      i18n.setLocale('en');
      const enI18n = i18n.t(`roundOutcome.${reason}`);
      const enFallback = formatRoundOutcomeReason(reason, 'en', null);
      const enWired = formatRoundOutcomeReason(reason, 'en', (k) => i18n.t(k));
      assert.ok(enI18n && enI18n !== `roundOutcome.${reason}`, `Missing en i18n for ${reason}`);
      assert.ok(enFallback && enFallback.length > 0, `Missing en fallback for ${reason}`);
      assert.equal(enWired, enI18n);
      assert.notEqual(faI18n, enI18n, `fa and en should differ for ${reason}`);
    }
    pass('Client i18n & fallback parity', `All ${ROUND_OUTCOME_REASONS.length} roundOutcome reasons verified in fa/en`);
  }

  if (!quiet) console.log(`\nround_outcome_reason_test.mjs: ${checks.length} passed, 0 failed`);
  return { passed: checks.length, failed: 0, checks };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isCli) {
  runRoundOutcomeReasonTests({ quiet: false });
}
