#!/usr/bin/env node
/**
 * MatchMind CS2 — v7.0 Phase 1 Action 1.2.2 Utility Detonation Window Tests
 *
 * Ensures expire_as_detonate is completely eliminated:
 *   1. Long-flight smoke (8.72s, trajectory lingering to 30.77s) without entity_id matches
 *      real smokegrenade_detonate via expanded 10.5s window + <=120u spatial check (NOT 30.77s expire).
 *   2. Spatial <=120u guard prevents cross-matching a different smoke thrown by the same player.
 *   3. Hard 10.5s cap blocks reused entity_id slots from 20-30s later in the same round.
 *   4. Explicitly expired source_event entries are never selected as detonate_tick.
 *   5. inferno_startburn matches both molotov and incgrenade trajectories.
 *   6. Unmatched lingering decoy (24s) / smoke (28.8s) trajectories are clamped <=12s and emit
 *      utility_detonation_window warning quality check.
 *   7. Clean throws emit utility_detonation_window passed quality check.
 *   8. Zero throws exceed 12s across all reference fixtures in demo-extractor/tests/fixtures/.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const TICK_RATE = 64;

function makeParsed({ mapName = 'de_nuke', grenades = [], smokes = [], fires = [], eventDetonations = null }) {
  const players = [
    { steamid: '101', name: 'P1', team_name: 'Alpha', side: 'T' },
    { steamid: '201', name: 'P2', team_name: 'Bravo', side: 'CT' },
  ];
  const stats = players.map((p) => ({
    steamid: p.steamid, name: p.name, team_name: p.team_name, starting_side: p.side,
    kills: 0, deaths: 0, assists: 0, damage: 0, adr: 0, hs_kills: 0,
  }));
  return {
    header: { map_name: mapName, tick_rate: TICK_RATE },
    tickRate: TICK_RATE,
    mapName,
    eventAvailability: {},
    ...(eventDetonations ? { eventDetonations } : {}),
    datasets: {
      players,
      stats,
      rounds: [{
        round_num: 1,
        start_tick: 1000,
        freeze_end_tick: 1200,
        end_tick: 6000,
        official_end_tick: 6200,
        winner_side: 'T',
        winner_team_name: 'Alpha',
      }],
      kills: [],
      damages: [],
      shots: [],
      blinds: [],
      grenades,
      smokes,
      fires,
      bomb: [],
      purchases: [],
    },
    roundTickSideLookup: new Map(),
  };
}

function getThrows(deep) {
  return (deep.rounds[0]?.utility_throws || []);
}

export function runUtilityDetonationWindowTests({ quiet = false } = {}) {
  const checks = [];
  const pass = (label, detail = '') => {
    checks.push({ label, detail });
    if (!quiet) console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('=== Action 1.2.2 Utility Detonation Window Tests ===');

  // 1) Long-flight Nuke T Spawn -> Yard smoke (8.72s = 558 ticks), NO entity_id, lingering to 30.77s (1969 ticks)
  const t0 = 1600;
  const detTickYard = t0 + 558; // 8.72s (outside old 6.5s window!)
  const expTickYard = t0 + 1969; // 30.77s
  const yardSamples = [];
  for (let tk = t0; tk <= expTickYard; tk += 128) {
    const frac = Math.min(1, (tk - t0) / (detTickYard - t0));
    yardSamples.push({
      round_num: 1,
      tick: tk,
      thrower_steamid: '101',
      type: 'smokegrenade',
      x: Math.round(-1333 + (950 - (-1333)) * frac),
      y: Math.round(-1040 + (-1873 - (-1040)) * frac),
      z: Math.round(-286 + (-414 - (-286)) * frac),
    });
  }
  yardSamples.push({ round_num: 1, tick: detTickYard, thrower_steamid: '101', type: 'smokegrenade', x: 950, y: -1873, z: -414 });
  yardSamples.push({ round_num: 1, tick: expTickYard, thrower_steamid: '101', type: 'smokegrenade', x: 950, y: -1873, z: -414 });
  yardSamples.sort((a, b) => a.tick - b.tick);

  const { deep: d1 } = buildAiPairFromParsed(makeParsed({
    grenades: yardSamples,
    smokes: [
      // Real detonation at +8.72s within 30u of endPos
      { round_num: 1, start_tick: detTickYard, end_tick: expTickYard, expire_tick: expTickYard, thrower_steamid: '101', type: 'smoke', x: 960, y: -1865, z: -414 },
      // Far smoke by same thrower earlier at +3.0s (>120u away) — must NOT steal match!
      { round_num: 1, start_tick: t0 + 192, end_tick: t0 + 1400, thrower_steamid: '101', type: 'smoke', x: 100, y: -200, z: -414 },
      // Poisoned expired row — must be rejected outright!
      { round_num: 1, start_tick: t0 + 300, source_event: 'smokegrenade_expired', thrower_steamid: '101', type: 'smoke', x: 950, y: -1873, z: -414 },
    ],
  }));
  const t1 = getThrows(d1);
  const yardThrow = t1.find((u) => Math.abs((u.end_position?.x ?? 0) - 950) < 40);
  assert.ok(yardThrow, 'Yard smoke must exist');
  assert.equal(yardThrow.detonate_tick, detTickYard, 'Must match real 8.72s smokegrenade_detonate, not expire or far smoke');
  for (const ut of t1) {
    assert.ok((ut.detonate_tick - ut.throw_tick) <= TICK_RATE * 12, `dt=${ut.detonate_tick - ut.throw_tick}`);
  }
  const q1 = (d1.quality?.checks || []).find((c) => c.check_id === 'utility_detonation_window');
  assert.equal(q1?.status, 'passed');
  pass('Long-flight smoke (8.72s) matches real detonate event via 10.5s + <=120u guard and ignores expired/far smokes');

  // 2) Reused entity_id slot 22s later must NOT match; unmatched lingering smoke gets clamped <= 12s with warning
  const lingeringSmoke = [];
  for (let tk = t0; tk <= t0 + 1800; tk += 128) {
    lingeringSmoke.push({ round_num: 1, entity_id: 99, tick: tk, thrower_steamid: '101', type: 'smokegrenade', x: 500, y: 0, z: 0 });
  }
  const { deep: d2 } = buildAiPairFromParsed(makeParsed({
    grenades: lingeringSmoke,
    smokes: [
      // Same entity_id reused 22s later (1408 ticks > 10.5s cap)
      { round_num: 1, entity_id: 99, start_tick: t0 + 1408, end_tick: t0 + 2600, thrower_steamid: '101', type: 'smoke', x: 500, y: 0, z: 0 },
    ],
  }));
  const t2 = getThrows(d2);
  const reusedThrow = t2.find((u) => u.throw_tick === t0);
  assert.ok(reusedThrow);
  assert.ok((reusedThrow.detonate_tick - reusedThrow.throw_tick) <= TICK_RATE * 12, `dt=${reusedThrow.detonate_tick - reusedThrow.throw_tick}`);
  assert.equal(reusedThrow.detonate_tick, t0 + Math.round(TICK_RATE * 2.0));
  const q2 = (d2.quality?.checks || []).find((c) => c.check_id === 'utility_detonation_window');
  assert.equal(q2?.status, 'warning');
  pass('Reused entity_id slot (>10.5s) blocked and unmatched lingering smoke clamped cleanly with warning');

  // 3) inferno_startburn matches both molotov and CT incgrenade trajectories
  const moloPts = [];
  const incPts = [];
  for (let tk = 0; tk <= 900; tk += 128) {
    moloPts.push({ round_num: 1, entity_id: 11, tick: t0 + tk, thrower_steamid: '101', type: 'molotov', x: tk === 0 ? 100 : 600, y: 100, z: 0 });
    incPts.push({ round_num: 1, entity_id: 22, tick: t0 + 50 + tk, thrower_steamid: '201', type: 'incgrenade', x: tk === 0 ? 200 : 700, y: 300, z: 0 });
  }
  const { deep: d3 } = buildAiPairFromParsed(makeParsed({
    mapName: 'de_anubis',
    grenades: [...moloPts, ...incPts],
    fires: [
      { round_num: 1, start_tick: t0 + 180, thrower_steamid: '101', type: 'inferno', x: 600, y: 100, z: 0 },
      { round_num: 1, start_tick: t0 + 210, thrower_steamid: '201', type: 'inferno', x: 700, y: 300, z: 0 },
    ],
  }));
  const t3 = getThrows(d3);
  const molo = t3.find((u) => u.utility_type === 'molotov');
  const inc = t3.find((u) => u.utility_type === 'incgrenade');
  assert.equal(molo?.detonate_tick, t0 + 180);
  assert.equal(inc?.detonate_tick, t0 + 210);
  pass('inferno_startburn matches both molotov and incgrenade trajectories cleanly');

  // 4) Unmatched lingering decoy (24s) is clamped <= 12s (0 anomalies)
  const decoyPts = [];
  for (let tk = t0; tk <= t0 + Math.round(TICK_RATE * 24); tk += 128) {
    decoyPts.push({ round_num: 1, entity_id: 458, tick: tk, thrower_steamid: '101', type: 'decoy', x: tk === t0 ? 0 : 400, y: 0, z: 0 });
  }
  const { deep: d4 } = buildAiPairFromParsed(makeParsed({
    mapName: 'de_anubis',
    grenades: decoyPts,
    eventDetonations: {
      flashes: [],
      hes: [],
      decoys: [{ round_num: 1, entity_id: 458, tick: t0 + Math.round(TICK_RATE * 24), thrower_steamid: '101', type: 'decoy', x: 400, y: 0, z: 0 }],
    },
  }));
  const t4 = getThrows(d4);
  for (const ut of t4) {
    const dtSec = (ut.detonate_tick - ut.throw_tick) / TICK_RATE;
    assert.ok(dtSec <= 12.0, `Expected <=12s for ${ut.utility_type}, got ${dtSec}s`);
  }
  pass('Lingering 24s decoy clamped within <=12s (0 expire_as_detonate anomalies)');

  // 5) Zero expire_as_detonate (>12s) across all reference parsed fixtures
  const fixtureFiles = fs.readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.parsed.json'));
  let checkedTotal = 0;
  let anomaliesTotal = 0;
  for (const fn of fixtureFiles) {
    const fx = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, fn), 'utf8'));
    const parsed = { ...fx, roundTickSideLookup: new Map(Object.entries(fx.roundTickSideLookup || {})) };
    const { deep } = buildAiPairFromParsed(parsed, {});
    const rate = deep.match_info?.tick_rate || fx.tickRate || 64;
    for (const r of deep.rounds || []) {
      for (const ut of r.utility_throws || []) {
        checkedTotal += 1;
        if (ut.detonate_tick != null && ut.throw_tick != null && ((ut.detonate_tick - ut.throw_tick) / rate) > 12.0) {
          anomaliesTotal += 1;
        }
      }
    }
  }
  assert.equal(anomaliesTotal, 0, `Found ${anomaliesTotal} utility throws with dt > 12s`);
  pass('Reference fixtures have 0 expire_as_detonate anomalies', `checked=${checkedTotal} throws across ${fixtureFiles.length} fixtures`);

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
    runUtilityDetonationWindowTests();
  } catch (err) {
    console.error('utility_detonation_window_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
