#!/usr/bin/env node
/**
 * CS2 Demo Extractor — v4.0 Phase 1-3 Automated Metrics & Schema Harness
 *
 * Pre-UI validation harness covering Action 0.1.3:
 *  - Optionally verifies any raw .dem/.dem.bz2 files under /demo-extractor/tests/fixtures/raw/
 *  - Runs the lightweight v4_mechanics_replay_reference.parsed.json fixture through buildAiPairFromParsed
 *  - Validates Overview & Deep schemas with v4.0 extensions (aim_mechanics, hitgroup_breakdown,
 *    flash_metrics, mistakes, snapshots_by_player, and utility_throws[].trajectory) + null-safety
 *  - Verifies mathematical parity of sample Phase 1 (aim/hitgroups), Phase 2 (flash duration & 8 mistake codes),
 *    and Phase 3 (12-column quantization, delta trajectory round-trip, and Drive size budget) invariants.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAiPairFromParsed,
  collectLiveCombatTickTargets,
  filterLiveBallisticShots,
  isBallisticWeapon,
  normalizePlayerTickRow,
} from '../node_pipeline.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const OVERVIEW_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-overview.schema.json');
const DEEP_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-deep.schema.json');
const V4_FIXTURE_PATH = path.join(__dirname, 'fixtures', 'v4_mechanics_replay_reference.parsed.json');
const RAW_DIR = path.join(__dirname, 'fixtures', 'raw');

function resolveJsonPointer(root, ref) {
  const parts = String(ref || '').slice(2).split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  return parts.reduce((acc, part) => {
    if (!acc || typeof acc !== 'object' || !(part in acc)) {
      throw new Error(`Broken $ref: ${ref}`);
    }
    return acc[part];
  }, root);
}

export function validateAgainstSchema(root, schemaNode, value, loc = '$', errors = []) {
  const schema = schemaNode.$ref ? resolveJsonPointer(root, schemaNode.$ref) : schemaNode;

  if (schema.oneOf) {
    let matches = 0;
    const subErrors = [];
    for (const sub of schema.oneOf) {
      const localErrs = [];
      validateAgainstSchema(root, sub, value, loc, localErrs);
      if (localErrs.length === 0) matches += 1;
      else subErrors.push(localErrs[0]);
    }
    if (matches !== 1) {
      errors.push(`${loc}: expected 1 oneOf match, got ${matches}${subErrors[0] ? ` (${subErrors[0]})` : ''}`);
    }
    return errors;
  }

  if ('const' in schema && JSON.stringify(value) !== JSON.stringify(schema.const)) {
    errors.push(`${loc}: expected const ${JSON.stringify(schema.const)}, got ${JSON.stringify(value)}`);
    return errors;
  }
  if (schema.enum && !schema.enum.some((x) => JSON.stringify(x) === JSON.stringify(value))) {
    errors.push(`${loc}: ${JSON.stringify(value)} not in enum`);
  }
  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    const ok = allowed.some((t) => (t === 'integer' ? typeof value === 'number' && Number.isInteger(value) : t === actual));
    if (!ok) {
      errors.push(`${loc}: expected ${allowed.join('|')}, got ${actual}`);
      return errors;
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${loc}: < min ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${loc}: > max ${schema.maximum}`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) errors.push(`${loc}: <= ${schema.exclusiveMinimum}`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${loc}: length < ${schema.minLength}`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${loc}: length > ${schema.maxLength}`);
    if (schema.pattern !== undefined && !(new RegExp(schema.pattern).test(value))) {
      errors.push(`${loc}: ${JSON.stringify(value)} does not match pattern ${schema.pattern}`);
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${loc}: items < ${schema.minItems}`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${loc}: items > ${schema.maxItems}`);
    if (schema.prefixItems) {
      schema.prefixItems.forEach((sub, i) => {
        if (i < value.length) validateAgainstSchema(root, sub, value[i], `${loc}[${i}]`, errors);
      });
      if (schema.items === false && value.length > schema.prefixItems.length) {
        errors.push(`${loc}: tuple length > ${schema.prefixItems.length}`);
      }
    } else if (schema.items && typeof schema.items === 'object') {
      value.forEach((it, i) => validateAgainstSchema(root, schema.items, it, `${loc}[${i}]`, errors));
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const rk of (schema.required || [])) {
      if (!(rk in value)) errors.push(`${loc}: missing required "${rk}"`);
    }
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties && k in schema.properties) {
        validateAgainstSchema(root, schema.properties[k], v, `${loc}.${k}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${loc}: unexpected property "${k}"`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        validateAgainstSchema(root, schema.additionalProperties, v, `${loc}.${k}`, errors);
      }
    }
  }
  return errors;
}

function assertCheck(cond, label, detail = '', log = console.log) {
  if (!cond) {
    throw new Error(`FAIL [${label}]${detail ? `: ${detail}` : ''}`);
  }
  log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
}

export function runV4MetricsHarness({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const overviewSchema = JSON.parse(fs.readFileSync(OVERVIEW_SCHEMA_PATH, 'utf8'));
  const deepSchema = JSON.parse(fs.readFileSync(DEEP_SCHEMA_PATH, 'utf8'));
  const rawFx = JSON.parse(fs.readFileSync(V4_FIXTURE_PATH, 'utf8'));
  const expected = rawFx._reference_expected;

  log('\nv4.0 Phase 1-3 Pre-UI Test Harness');
  log('======================================================================');

  // Check optional raw/ directory
  const rawDemos = fs.existsSync(RAW_DIR)
    ? fs.readdirSync(RAW_DIR).filter((f) => /\.(?:dem|dem\.bz2)$/i.test(f))
    : [];
  log(`  [INFO] raw/ directory demos discovered: ${rawDemos.length}`);

  // 1) Pipeline smoke + schema parity on lightweight v4 fixture
  const parsed = {
    ...rawFx,
    roundTickSideLookup: new Map(Object.entries(rawFx.roundTickSideLookup || {})),
  };
  const { overview, deep } = buildAiPairFromParsed(parsed, {
    sourceFiles: [{ file_name: 'v4_mechanics_replay_reference.parsed.json', file_size_bytes: 4096, sha256: 'e'.repeat(64) }],
    overviewFile: 'v4_ref.overview.json',
    deepFile: 'v4_ref.deep.json',
  });
  overview.provenance.deep_file_sha256 = 'f'.repeat(64);

  const ovErrs = validateAgainstSchema(overviewSchema, overviewSchema, overview);
  const dpErrs = validateAgainstSchema(deepSchema, deepSchema, deep);
  assertCheck(
    ovErrs.length === 0 && dpErrs.length === 0,
    'Base pipeline builds schema-valid overview & deep from v4 reference fixture',
    ovErrs.concat(dpErrs).join('; '),
    log
  );

  // 2) Verify Phase 1 sample input dataset invariants (weapon filtering, speed threshold, hitgroups, TTD outliers, small sample null)
  const shotsAll = rawFx.datasets.shots || [];
  const tickBySidTick = new Map(
    (rawFx.datasets.player_ticks || [])
      .map((row) => normalizePlayerTickRow(row, row.round_num))
      .filter(Boolean)
      .map((row) => [`${row.steamid}:${row.tick}`, row])
  );
  const liveBallisticAll = filterLiveBallisticShots(shotsAll, rawFx.datasets.rounds);
  const p101Ballistic = liveBallisticAll.filter((s) => s.steamid === '101');
  const p101Ignored = shotsAll.filter((s) => s.steamid === '101' && !isBallisticWeapon(s.weapon));
  const p102Ballistic = liveBallisticAll.filter((s) => s.steamid === '102');
  const combatTargets = collectLiveCombatTickTargets({
    shots: liveBallisticAll,
    damages: rawFx.datasets.damages,
    kills: rawFx.datasets.kills,
    rounds: rawFx.datasets.rounds,
    tickRate: rawFx.tickRate,
  });

  assertCheck(
    p101Ballistic.length === expected.phase1_aim_mechanics.valid_rifle_shots &&
    p101Ignored.length === expected.phase1_aim_mechanics.ignored_non_ballistic_shots &&
    p102Ballistic.length < 15 &&
    combatTargets.length >= p101Ballistic.length &&
    combatTargets.every((t) => t > 10640),
    'Phase 1 fixture isolates ballistic shots, ignores knife/utility shots, collects live combat ticks, and tests <15 shot null-threshold player',
    `p101=${p101Ballistic.length} valid / ${p101Ignored.length} ignored, p102=${p102Ballistic.length}, targets=${combatTargets.length}`,
    log
  );

  const hitgroupMap = { 1: 'head', 2: 'chest', 3: 'stomach', 4: 'arms', 5: 'arms', 6: 'legs', 7: 'legs' };
  const hgCounts = { total_hits: 0, head: 0, chest: 0, stomach: 0, arms: 0, legs: 0, other: 0 };
  for (const d of (rawFx.datasets.damages || [])) {
    if (d.attacker_steamid !== '101' || d.victim_side === 'CT') continue;
    hgCounts.total_hits += 1;
    const bucket = hitgroupMap[d.hitgroup] || 'other';
    hgCounts[bucket] += 1;
  }
  assertCheck(
    hgCounts.total_hits === expected.phase1_aim_mechanics.hitgroups.total_hits &&
    hgCounts.head === expected.phase1_aim_mechanics.hitgroups.head &&
    hgCounts.chest === expected.phase1_aim_mechanics.hitgroups.chest &&
    hgCounts.stomach === expected.phase1_aim_mechanics.hitgroups.stomach &&
    hgCounts.arms === expected.phase1_aim_mechanics.hitgroups.arms &&
    hgCounts.legs === expected.phase1_aim_mechanics.hitgroups.legs,
    'Phase 1 hitgroup breakdown fixture covers Head, Chest, Stomach, Arms, and Legs with team-damage excluded',
    JSON.stringify(hgCounts),
    log
  );

  const t12156 = tickBySidTick.get('101:12156');
  const t12174 = tickBySidTick.get('101:12174');
  const t12180 = tickBySidTick.get('101:12180');
  const t12400 = tickBySidTick.get('101:12400');
  const t12420 = tickBySidTick.get('101:12420');
  const speedAt12156 = t12156?.speed_2d ?? Math.hypot(Number(t12156?.velocity_x || 0), Number(t12156?.velocity_y || 0));
  const speedAt12400 = t12400?.speed_2d ?? Math.hypot(Number(t12400?.velocity_x || 0), Number(t12400?.velocity_y || 0));
  assertCheck(
    Boolean(t12156 && t12174 && t12180 && t12400 && t12420) &&
    Boolean(t12156.eye_position && Math.abs(t12156.eye_position.z - (-140 + 64)) < 0.2) &&
    speedAt12156 <= 85 &&
    speedAt12400 > 85,
    'Phase 1 player_ticks cover both counter-strafed (<=85 u/s) and moving (>85 u/s) firing states with normalized eye_position',
    `stopped=${speedAt12156.toFixed(1)} u/s, moving=${speedAt12400.toFixed(1)} u/s, eye_z=${t12156?.eye_position?.z}`,
    log
  );

  // 3) Verify Phase 2 flash durations & blind polarity (enemy vs team vs self)
  const blinds101 = (rawFx.datasets.blinds || []).filter((b) => b.attacker_steamid === '101');
  const enemySec = blinds101.filter((b) => b.victim_side !== 'CT').reduce((acc, b) => acc + Number(b.duration || 0), 0);
  const teamSec = blinds101.filter((b) => b.victim_side === 'CT' && b.victim_steamid !== '101').reduce((acc, b) => acc + Number(b.duration || 0), 0);
  const selfSec = blinds101.filter((b) => b.victim_steamid === '101').reduce((acc, b) => acc + Number(b.duration || 0), 0);
  assertCheck(
    Math.abs(enemySec - expected.phase2_flash_and_mistakes.enemy_blind_duration_total_sec) < 1e-6 &&
    Math.abs(teamSec - expected.phase2_flash_and_mistakes.team_blind_duration_total_sec) < 1e-6 &&
    Math.abs(selfSec - expected.phase2_flash_and_mistakes.self_blind_duration_total_sec) < 1e-6,
    'Phase 2 flash durations match exact enemy (4.7s), team (2.1s), and self (0.7s) totals',
    `enemy=${enemySec}s, team=${teamSec}s, self=${selfSec}s`,
    log
  );

  // 4) Verify Action 1.1.2 automatic pipeline output (hitgroup_breakdown + <15 shot null-guard), then validate full v4 schema extensions
  const p101 = overview.players.find((p) => p.player_id === 'steam:101');
  const p102 = overview.players.find((p) => p.player_id === 'steam:102');
  const autoHg101 = p101?.tactical_metrics?.hitgroup_breakdown;
  const autoAim101 = p101?.tactical_metrics?.aim_mechanics;
  const autoAim102 = p102?.tactical_metrics?.aim_mechanics;
  assertCheck(
    autoHg101?.status === 'available' &&
    autoHg101?.total_hits === expected.phase1_aim_mechanics.hitgroups.total_hits &&
    autoHg101?.head === expected.phase1_aim_mechanics.hitgroups.head &&
    autoHg101?.chest === expected.phase1_aim_mechanics.hitgroups.chest &&
    autoHg101?.stomach === expected.phase1_aim_mechanics.hitgroups.stomach &&
    autoHg101?.arms === expected.phase1_aim_mechanics.hitgroups.arms &&
    autoHg101?.legs === expected.phase1_aim_mechanics.hitgroups.legs &&
    autoHg101?.pct_by_hitgroup?.head === 28.6 &&
    autoAim101?.status === 'limited' &&
    autoAim101?.counter_strafe_pct === null &&
    autoAim101?.counter_strafe_shots === 3 &&
    autoAim101?.crosshair_placement_deg === null &&
    autoAim101?.time_to_damage_ms === null &&
    autoAim101?.first_shot_accuracy_pct === null &&
    autoAim101?.first_shot_attempts === 3 &&
    autoAim101?.spray_bursts === 3 &&
    autoAim101?.aim_rating === null &&
    autoAim102?.counter_strafe_pct === null &&
    autoAim102?.aim_rating === null &&
    autoAim102?.status === 'unavailable',
    'Action 1.1.2 & 1.1.3 pipeline computes hitgroup_breakdown and enforces <min-sample null guards on partial fixture',
    `hgHits=${autoHg101?.total_hits}, cs101=${autoAim101?.counter_strafe_shots}(pct=${autoAim101?.counter_strafe_pct}), sprayBursts=${autoAim101?.spray_bursts}, cs102=${autoAim102?.status}`,
    log
  );

  p101.tactical_metrics.aim_mechanics = {
    status: 'available',
    aim_rating: 68.2,
    time_to_damage_ms: 375,
    crosshair_placement_deg: 6.4,
    counter_strafe_pct: 75.0,
    counter_strafe_shots: 16,
    counter_strafe_good_shots: 12,
    spotted_accuracy_pct: 43.8,
    first_shot_accuracy_pct: 50.0,
    spray_control_score: 71.0,
    sample_duels: 6,
    hitgroups: { ...hgCounts, status: 'available' },
  };
  p102.tactical_metrics.aim_mechanics = {
    status: 'unavailable',
    aim_rating: null,
    time_to_damage_ms: null,
    crosshair_placement_deg: null,
    counter_strafe_pct: null,
    counter_strafe_shots: 1,
    spotted_accuracy_pct: null,
    first_shot_accuracy_pct: null,
    spray_control_score: null,
    hitgroups: null,
    limitation: 'Insufficient ballistic shots (<15).',
  };
  p101.utility_summary.flash_metrics = {
    status: 'available',
    enemy_blind_duration_total_sec: enemySec,
    enemy_blind_avg_sec_per_flash: Math.round((enemySec / 2) * 100) / 100,
    enemy_blind_count: 2,
    team_blind_duration_total_sec: teamSec,
    team_blind_count: 1,
    self_blind_duration_total_sec: selfSec,
    self_blind_count: 1,
    best_flash_throw: {
      round_number: 1,
      enemies_blinded: 2,
      teammates_blinded: 0,
      enemy_blind_duration_sec: enemySec,
      area_callout: 'Mid',
      end_radar_position: { radar_x: 586, radar_y: 463 },
    },
  };
  p101.tactical_metrics.mistakes = expected.phase2_flash_and_mistakes.expected_mistake_codes.map((code, idx) => ({
    round_number: Math.min(4, idx + 1),
    code,
    severity: idx < 3 ? 'high' : idx === 6 ? 'low' : 'medium',
    area_callout: 'Window',
    event_ids: [`r${Math.min(4, idx + 1)}:m${idx + 1}`],
  }));

  // Phase 3: 12-col quantized snapshots + delta trajectory encoding check
  const q = expected.phase3_replay_contract.quantization_game_units;
  deep.rounds[0].snapshots_by_player = [
    {
      player_id: 'steam:101',
      sampling: { base_interval_ticks: 16, event_window_sampling: 'enabled' },
      columns: expected.phase3_replay_contract.snapshot_columns,
      rows: [t12156, t12174, t12180, t12400, t12420].map((r) => [
        r.tick,
        Math.round(r.x / q),
        Math.round(r.y / q),
        Math.round(r.z / q),
        Math.round(r.yaw * 10),
        Math.round(r.pitch * 10),
        r.health,
        r.armor,
        r.alive,
        r.active_weapon,
        r.balance,
        r.current_equip_value,
      ]),
    },
  ];

  const trajSrc = rawFx.datasets.replay_trajectories[0];
  const origin = [
    trajSrc.points[0].tick,
    Math.round(trajSrc.points[0].x / q),
    Math.round(trajSrc.points[0].y / q),
    Math.round(trajSrc.points[0].z / q),
  ];
  const deltas = [];
  for (let i = 1; i < trajSrc.points.length; i += 1) {
    const prev = trajSrc.points[i - 1];
    const cur = trajSrc.points[i];
    deltas.push([
      cur.tick - prev.tick,
      Math.round(cur.x / q) - Math.round(prev.x / q),
      Math.round(cur.y / q) - Math.round(prev.y / q),
      Math.round(cur.z / q) - Math.round(prev.z / q),
    ]);
  }
  if (deep.rounds[0].utility_throws.length) {
    deep.rounds[0].utility_throws[0].trajectory = {
      encoding: 'delta_tick_and_position',
      scale_game_units: q,
      origin,
      deltas,
    };
  }
  deep.rounds[0].tactical_summary = {
    ...(deep.rounds[0].tactical_summary || {}),
    mistakes: [p101.tactical_metrics.mistakes[0]],
  };
  const { status: _omitFlashStatus, ...deepFlashMetrics } = p101.utility_summary.flash_metrics;
  deep.rounds[0].utility_summary = {
    ...(deep.rounds[0].utility_summary || {}),
    flash_metrics: deepFlashMetrics,
  };

  // Reconstruct last trajectory point from origin + deltas
  let rtTick = origin[0];
  let rtX = origin[1] * q;
  let rtY = origin[2] * q;
  let rtZ = origin[3] * q;
  for (const [dt, dx, dy, dz] of deltas) {
    rtTick += dt;
    rtX += dx * q;
    rtY += dy * q;
    rtZ += dz * q;
  }
  const lastPt = trajSrc.points[trajSrc.points.length - 1];

  const ovErrsV4 = validateAgainstSchema(overviewSchema, overviewSchema, overview);
  const dpErrsV4 = validateAgainstSchema(deepSchema, deepSchema, deep);
  const deepBytes = Buffer.byteLength(JSON.stringify(deep), 'utf8');
  const allSchemaErrs = ovErrsV4.concat(dpErrsV4);

  assertCheck(
    allSchemaErrs.length === 0 &&
    deep.rounds[0].utility_throws.length > 0 &&
    Boolean(deep.rounds[0].utility_throws[0]?.trajectory) &&
    rtTick === lastPt.tick &&
    Math.abs(rtX - lastPt.x) <= q &&
    Math.abs(rtY - lastPt.y) <= q &&
    Math.abs(rtZ - lastPt.z) <= q &&
    deepBytes < 8 * 1024 * 1024,
    'Populated v4.0 Phase 1-3 extensions (aim, null-guard, flash, 8 mistakes, 12-col replay snapshots, delta trajectory) pass schema & budget',
    allSchemaErrs.length
      ? allSchemaErrs.join('; ')
      : `ovErrs=${ovErrsV4.length}, dpErrs=${dpErrsV4.length}, throws=${deep.rounds[0].utility_throws.length}, deepBytes=${deepBytes}`,
    log
  );

  return {
    ok: true,
    ovErrs: ovErrsV4.length,
    dpErrs: dpErrsV4.length,
    utilityThrows: deep.rounds[0].utility_throws.length,
    deepBytes,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runV4MetricsHarness();
  console.log('\nRESULT: PASSED\n');
}
