#!/usr/bin/env node
/**
 * MatchMind CS2 — v7.0 Phase 1 Action 1.2.4 Unused Utility On Death Reconciliation Tests
 *
 * Verifies:
 *   1. Exact 1:1 reconciliation across all 5 levels:
 *      kill.data.victim_utility_* == deep.rounds[].unused_utility_on_death_by_player
 *      == deep.rounds[].utility_summary.unused_utility_on_death
 *      == overview.players[].utility_summary.unused_utility_on_death
 *      == overview.summary.utility_summary.by_team[]
 *      == overview.summary.utility_summary.unused_utility_on_death
 *   2. Subtype additivity (flashbang + smokegrenade + hegrenade + molotov_inc + decoy === total).
 *   3. Edge cases: teamkill, world/C4 blast death, self_elimination, multiset near-death thrown subtraction,
 *      partial missing snapshot, 0-death survivor player, and knife round exclusion.
 *   4. quality.checks includes utility_unused_reconciliation === 'passed'.
 *   5. Schema validation against cs2-ai-overview.schema.json & cs2-ai-deep.schema.json.
 *   6. Legacy match without death inventory snapshots remains strictly null-safe.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const OVERVIEW_SCHEMA = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-overview.schema.json'), 'utf8')
);
const DEEP_SCHEMA = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-deep.schema.json'), 'utf8')
);

const TICK_RATE = 64;

function sumByTypeSubtypes(byType) {
  return (
    Number(byType.flashbang || 0) +
    Number(byType.smokegrenade || 0) +
    Number(byType.hegrenade || 0) +
    Number(byType.molotov_inc || 0) +
    Number(byType.decoy || 0)
  );
}

function makeParsed({
  mapName = 'de_mirage',
  players,
  rounds,
  kills = [],
  grenades = [],
  deathInventories = [],
  replaySnapshots = [],
}) {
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
      damages: [],
      shots: [],
      blinds: [],
      grenades,
      smokes: [],
      fires: [],
      bomb: [],
      purchases: [],
      death_inventories: deathInventories,
      replay_snapshots: replaySnapshots,
    },
    roundTickSideLookup,
  };
}

export function runUnusedUtilityReconciliationTests({ quiet = false } = {}) {
  const checks = [];
  const pass = (label, detail = '') => {
    checks.push({ label, detail });
    if (!quiet) console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('=== Action 1.2.4 Unused Utility On Death Reconciliation Tests ===');

  const players = [
    { steamid: '101', name: 'CT1', team_name: 'Alpha', side: 'CT' },
    { steamid: '102', name: 'CT2', team_name: 'Alpha', side: 'CT' },
    { steamid: '103', name: 'CT3_Survivor', team_name: 'Alpha', side: 'CT' },
    { steamid: '201', name: 'T1', team_name: 'Bravo', side: 'T' },
    { steamid: '202', name: 'T2', team_name: 'Bravo', side: 'T' },
  ];

  // Round 1 (knife, must be excluded), Round 2 (standard + multiset subtract + teamkill + missing snapshot), Round 3 (C4 blast + self_elimination)
  const rounds = [
    { round_num: 1, is_knife_round: true, start_tick: 100, freeze_end_tick: 200, end_tick: 600, official_end_tick: 650, winner_side: 'CT', winner_team_name: 'Alpha' },
    { round_num: 2, start_tick: 1000, freeze_end_tick: 1200, end_tick: 4000, official_end_tick: 4100, winner_side: 'T', winner_team_name: 'Bravo' },
    { round_num: 3, start_tick: 5000, freeze_end_tick: 5200, end_tick: 8000, official_end_tick: 8100, winner_side: 'CT', winner_team_name: 'Alpha' },
  ];

  const kills = [
    // Knife round death — must be excluded from all non-knife unused utility metrics!
    {
      round_num: 1,
      tick: 400,
      attacker_steamid: '101',
      attacker_side: 'CT',
      victim_steamid: '201',
      victim_side: 'T',
      weapon: 'knife',
      victim_inventory: ['flashbang', 'smokegrenade'],
    },
    // R2 Kill 1: Normal kill of CT1 (101) — has flashbang, flashbang, smokegrenade in snapshot at 1500, threw 1 flashbang at 1501 before dying at 1502 -> unused = flashbang + smokegrenade = 2 ($200 + $300 = $500)
    {
      round_num: 2,
      tick: 1502,
      attacker_steamid: '201',
      attacker_side: 'T',
      victim_steamid: '101',
      victim_side: 'CT',
      weapon: 'ak47',
    },
    // R2 Kill 2: Teamkill of CT2 (102) by CT3 — skipped by rKills, must STILL be attached & reconciled!
    // CT2 carries hegrenade + decoy -> 2 ($300 + $50 = $350)
    {
      round_num: 2,
      tick: 1800,
      attacker_steamid: '103',
      attacker_side: 'CT',
      victim_steamid: '102',
      victim_side: 'CT',
      weapon: 'm4a1',
      teamkill: true,
    },
    // R2 Kill 3: Normal kill of T1 (201) WITHOUT inventory snapshot (partial missing snapshot -> round/player status 'limited')
    {
      round_num: 2,
      tick: 2100,
      attacker_steamid: '103',
      attacker_side: 'CT',
      victim_steamid: '201',
      victim_side: 'T',
      weapon: 'm4a1',
    },
    // R3 Kill 1: World/C4 blast death of T2 (202) — attacker_steamid null! (uses kill.victim_inventory path)
    // T2 carries molotov + smoke + flash -> 3 ($400 + $300 + $200 = $900)
    {
      round_num: 3,
      tick: 6000,
      attacker_steamid: null,
      attacker_side: null,
      victim_steamid: '202',
      victim_side: 'T',
      weapon: 'planted_c4',
      victim_inventory: ['molotov', 'smokegrenade', 'flashbang'],
    },
    // R3 Kill 2: Self-elimination suicide of CT1 (101) — attacker === victim!
    // CT1 carries incgrenade -> 1 ($500)
    {
      round_num: 3,
      tick: 6400,
      attacker_steamid: '101',
      attacker_side: 'CT',
      victim_steamid: '101',
      victim_side: 'CT',
      weapon: 'hegrenade',
    },
  ];

  const grenades = [
    // CT1 threw 1 flashbang between snapshot (1500) and death (1502) -> multiset must keep the 2nd flashbang!
    { round_num: 2, entity_id: 77, thrower_steamid: '101', type: 'flashbang', tick: 1501, x: 100, y: 100, z: 0 },
    { round_num: 2, entity_id: 77, thrower_steamid: '101', type: 'flashbang', tick: 1550, x: 200, y: 200, z: 0 },
  ];

  const deathInventories = [
    // Knife round snapshot — ignored
    { round_num: 1, tick: 399, steamid: '201', items: ['flashbang', 'smokegrenade'] },
    // R2 CT1 pre-death snapshot with multiset [flash, flash, smoke]
    { round_num: 2, tick: 1500, steamid: '101', items: ['weapon_flashbang', 'weapon_flashbang', 'weapon_smokegrenade', 'weapon_ak47'] },
    // R2 CT2 teamkill pre-death snapshot
    { round_num: 2, tick: 1798, steamid: '102', items: ['hegrenade', 'decoy'] },
    // R2 T1 (201) deliberately has NO snapshot -> missing snapshot test
    // R3 T2 (202) covered by kill.victim_inventory above
    // R3 CT1 (101) self-elimination snapshot
    { round_num: 3, tick: 6398, steamid: '101', items: ['incgrenade'] },
  ];

  const replaySnapshots = [
    { round_num: 2, tick: 1500, steamid: '101', x: 100, y: 100, z: 0, alive: true },
    { round_num: 2, tick: 1798, steamid: '102', x: 120, y: 120, z: 0, alive: true },
    { round_num: 3, tick: 5998, steamid: '202', x: 300, y: 300, z: 0, alive: true },
    { round_num: 3, tick: 6398, steamid: '101', x: 400, y: 400, z: 0, alive: true },
  ];

  const { overview, deep } = buildAiPairFromParsed(makeParsed({
    players, rounds, kills, grenades, deathInventories, replaySnapshots,
  }));

  // 1) Schema contract validation
  const ovErrs = validateAgainstSchema(OVERVIEW_SCHEMA, OVERVIEW_SCHEMA, overview);
  const dpErrs = validateAgainstSchema(DEEP_SCHEMA, DEEP_SCHEMA, deep);
  assert.deepEqual(ovErrs, [], `Overview schema errors: ${ovErrs.join('; ')}`);
  assert.deepEqual(dpErrs, [], `Deep schema errors: ${dpErrs.join('; ')}`);
  pass('Populated match passes overview & deep JSON schema validation');

  // 2) Non-knife rounds reconciliation
  const knifeRound = deep.rounds.find((r) => r.round_number === 1);
  assert.equal(knifeRound.phase, 'knife');
  assert.equal(knifeRound.unused_utility_on_death_by_player, undefined, 'Knife round excluded from unused_utility_on_death_by_player');

  const r2 = deep.rounds.find((r) => r.round_number === 2);
  const r3 = deep.rounds.find((r) => r.round_number === 3);

  // Check R2 per-kill attachment including teamkill & missing snapshot
  const r2KillCt1 = r2.events.find((e) => e.type === 'kill' && e.target_ids[0] === 'steam:101');
  const r2KillCt2Tk = r2.events.find((e) => e.type === 'kill' && e.target_ids[0] === 'steam:102');
  const r2KillT1Missing = r2.events.find((e) => e.type === 'kill' && e.target_ids[0] === 'steam:201');
  assert.equal(r2KillCt1.data.victim_utility_count, 2, 'Multiset subtracted thrown flash, kept 2nd flash + smoke');
  assert.deepEqual(r2KillCt1.data.victim_utility_items, ['flashbang', 'smokegrenade']);
  assert.equal(r2KillCt1.data.victim_utility_value, 500);

  assert.equal(r2KillCt2Tk.data.victim_utility_count, 2, 'Teamkill victim MUST carry victim_utility_count');
  assert.deepEqual(r2KillCt2Tk.data.victim_utility_items, ['hegrenade', 'decoy']);
  assert.equal(r2KillCt2Tk.data.victim_utility_value, 350);

  assert.equal(r2KillT1Missing.data.victim_utility_count, null, 'Missing snapshot stays null on kill event');
  assert.equal(r2KillT1Missing.data.victim_utility_value, null);

  // Check R2 round summaries
  assert.equal(r2.utility_summary.unused_utility_on_death.status, 'limited', '2 of 3 deaths had snapshots -> limited');
  assert.equal(r2.utility_summary.unused_utility_on_death.deaths_checked, 2);
  assert.equal(r2.utility_summary.unused_utility_on_death.total_unused_count, 4);
  assert.equal(r2.utility_summary.unused_utility_on_death.total_unused_value, 850);
  assert.equal(r2.unused_utility_on_death_by_player['steam:101'].total_unused_count, 2);
  assert.equal(r2.unused_utility_on_death_by_player['steam:102'].total_unused_count, 2);
  assert.equal(r2.unused_utility_on_death_by_player['steam:201'], undefined);

  // Check R3 world/C4 kill & self-elimination
  const r3KillT2C4 = r3.events.find((e) => e.type === 'kill' && e.target_ids[0] === 'steam:202');
  const r3KillCt1Self = r3.events.find((e) => e.type === 'kill' && e.target_ids[0] === 'steam:101');
  assert.equal(r3KillT2C4.data.victim_utility_count, 3, 'World/C4 blast kill MUST carry victim_utility_count');
  assert.equal(r3KillT2C4.data.victim_utility_value, 900);
  assert.equal(r3KillCt1Self.data.victim_utility_count, 1, 'Self-elimination kill MUST carry victim_utility_count');
  assert.equal(r3KillCt1Self.data.victim_utility_value, 500);
  assert.equal(r3.utility_summary.unused_utility_on_death.status, 'available');
  assert.equal(r3.utility_summary.unused_utility_on_death.deaths_checked, 2);
  assert.equal(r3.utility_summary.unused_utility_on_death.total_unused_count, 4);
  assert.equal(r3.utility_summary.unused_utility_on_death.total_unused_value, 1400);
  pass('Teamkill, world/C4 death, self-elimination, multiset subtraction, partial snapshot, and knife exclusion verified');

  // 3) Cross-level additivity & reconciliation (kills == round_by_player == round_summary == overview.players == overview.by_team == overview.summary)
  let killCountSum = 0;
  let killValueSum = 0;
  let roundPlayerCountSum = 0;
  let roundPlayerValueSum = 0;
  let roundSummaryCountSum = 0;
  let roundSummaryValueSum = 0;
  let roundDeathsCheckedSum = 0;

  for (const dr of deep.rounds) {
    if (dr.phase === 'knife') continue;
    let rKillC = 0;
    let rKillV = 0;
    for (const ev of dr.events) {
      if (ev.type === 'kill' && ev.data?.victim_utility_count != null) {
        rKillC += ev.data.victim_utility_count;
        rKillV += ev.data.victim_utility_value;
      }
    }
    const rPlayerEntries = Object.values(dr.unused_utility_on_death_by_player || {});
    const rPlayerC = rPlayerEntries.reduce((a, p) => a + p.total_unused_count, 0);
    const rPlayerV = rPlayerEntries.reduce((a, p) => a + p.total_unused_value, 0);
    const rSum = dr.utility_summary.unused_utility_on_death;
    assert.equal(rSum.total_unused_count, rKillC);
    assert.equal(rSum.total_unused_value, rKillV);
    assert.equal(rSum.total_unused_count, rPlayerC);
    assert.equal(rSum.total_unused_value, rPlayerV);
    assert.equal(sumByTypeSubtypes(rSum.by_type), rSum.total_unused_count, 'Round by_type subtypes must equal total');

    // Team sum within round
    const rTeamEntries = Object.values(rSum.by_team || {});
    assert.equal(rTeamEntries.reduce((a, t) => a + t.total_unused_count, 0), rSum.total_unused_count);
    assert.equal(rTeamEntries.reduce((a, t) => a + t.total_unused_value, 0), rSum.total_unused_value);

    killCountSum += rKillC;
    killValueSum += rKillV;
    roundPlayerCountSum += rPlayerC;
    roundPlayerValueSum += rPlayerV;
    roundSummaryCountSum += rSum.total_unused_count;
    roundSummaryValueSum += rSum.total_unused_value;
    roundDeathsCheckedSum += rSum.deaths_checked;
  }

  // Player-level verification including 0-death survivor & partial player
  const ovP103 = overview.players.find((p) => p.player_id === 'steam:103').utility_summary.unused_utility_on_death;
  assert.equal(ovP103.status, 'limited');
  assert.equal(ovP103.deaths_checked, 0);
  assert.equal(ovP103.total_unused_count, 0);
  assert.equal(ovP103.total_unused_value, 0);
  assert.equal(ovP103.avg_unused_per_death, null);

  const ovP201 = overview.players.find((p) => p.player_id === 'steam:201').utility_summary.unused_utility_on_death;
  assert.equal(ovP201.status, 'unavailable', 'T1 died once with no snapshot -> unavailable');
  assert.equal(ovP201.total_unused_count, null);

  let ovPlayerCountSum = 0;
  let ovPlayerValueSum = 0;
  let ovPlayerDeathsSum = 0;
  for (const p of overview.players) {
    const u = p.utility_summary.unused_utility_on_death;
    if (u.status === 'unavailable') continue;
    assert.equal(sumByTypeSubtypes(u.by_type), u.total_unused_count, `Player ${p.player_id} by_type invariant`);
    ovPlayerCountSum += u.total_unused_count;
    ovPlayerValueSum += u.total_unused_value;
    ovPlayerDeathsSum += u.deaths_checked;
  }

  let ovTeamCountSum = 0;
  let ovTeamValueSum = 0;
  for (const t of overview.summary.utility_summary.by_team) {
    assert.equal(t.total_unused_on_death, t.unused_utility_on_death.total_unused_count);
    assert.equal(t.total_unused_value_on_death, t.unused_utility_on_death.total_unused_value);
    assert.equal(sumByTypeSubtypes(t.unused_utility_on_death.by_type), t.total_unused_on_death);
    ovTeamCountSum += t.total_unused_on_death;
    ovTeamValueSum += t.total_unused_value_on_death;
  }

  const ovMatchUnused = overview.summary.utility_summary.unused_utility_on_death;
  assert.equal(sumByTypeSubtypes(ovMatchUnused.by_type), ovMatchUnused.total_unused_count);
  assert.equal(ovMatchUnused.status, 'limited', '4 of 5 non-knife deaths covered -> limited');
  assert.equal(ovMatchUnused.deaths_checked, 4);
  assert.equal(ovMatchUnused.total_unused_count, 8);
  assert.equal(ovMatchUnused.total_unused_value, 2250);
  assert.equal(killCountSum, ovMatchUnused.total_unused_count);
  assert.equal(roundPlayerCountSum, ovMatchUnused.total_unused_count);
  assert.equal(roundSummaryCountSum, ovMatchUnused.total_unused_count);
  assert.equal(ovPlayerCountSum, ovMatchUnused.total_unused_count);
  assert.equal(ovTeamCountSum, ovMatchUnused.total_unused_count);
  assert.equal(killValueSum, ovMatchUnused.total_unused_value);
  assert.equal(roundPlayerValueSum, ovMatchUnused.total_unused_value);
  assert.equal(roundSummaryValueSum, ovMatchUnused.total_unused_value);
  assert.equal(ovPlayerValueSum, ovMatchUnused.total_unused_value);
  assert.equal(ovTeamValueSum, ovMatchUnused.total_unused_value);
  assert.equal(roundDeathsCheckedSum, ovPlayerDeathsSum);

  const reconCheck = deep.quality.checks.find((c) => c.check_id === 'utility_unused_reconciliation');
  assert.ok(reconCheck, 'quality.checks must include utility_unused_reconciliation');
  assert.equal(reconCheck.status, 'passed');
  pass('5-level unused utility reconciliation passed (count=8, value=$2250, deaths=4/5)', reconCheck.message);

  // 4) Legacy match without death inventory snapshots -> strictly null-safe
  const { overview: legOv, deep: legDp } = buildAiPairFromParsed(makeParsed({
    players: players.slice(0, 4),
    rounds: [rounds[1]],
    kills: [kills[1]],
    replaySnapshots: [
      // Snapshot WITHOUT inventory property
      { round_num: 2, tick: 1500, steamid: '101', x: 100, y: 100, z: 0, alive: true },
    ],
  }));
  assert.deepEqual(validateAgainstSchema(OVERVIEW_SCHEMA, OVERVIEW_SCHEMA, legOv), []);
  assert.deepEqual(validateAgainstSchema(DEEP_SCHEMA, DEEP_SCHEMA, legDp), []);
  assert.equal(legDp.rounds[0].unused_utility_on_death_by_player, null);
  assert.equal(legDp.rounds[0].utility_summary.unused_utility_on_death.status, 'unavailable');
  assert.equal(legDp.rounds[0].utility_summary.unused_utility_on_death.total_unused_count, null);
  assert.equal(legDp.rounds[0].utility_summary.unused_utility_on_death.by_team, null);
  const legKill = legDp.rounds[0].events.find((e) => e.type === 'kill');
  assert.equal(legKill.data.victim_utility_items, null);
  assert.equal(legKill.data.victim_utility_count, null);
  assert.equal(legKill.data.victim_utility_value, null);
  for (const t of legOv.summary.utility_summary.by_team) {
    assert.equal(t.total_unused_on_death, null);
    assert.equal(t.total_unused_value_on_death ?? null, null);
    assert.equal(t.unused_utility_on_death?.status ?? 'unavailable', 'unavailable');
  }
  assert.equal(legOv.summary.utility_summary.unused_utility_on_death?.status ?? 'unavailable', 'unavailable');
  assert.equal(legDp.quality.checks.some((c) => c.check_id === 'utility_unused_reconciliation'), false);
  pass('Legacy match without death inventory snapshots remains strictly null-safe across all levels');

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
    runUnusedUtilityReconciliationTests();
  } catch (err) {
    console.error('unused_utility_reconciliation_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
