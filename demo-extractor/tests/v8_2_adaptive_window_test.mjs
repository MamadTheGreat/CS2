#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.1 Adaptive Causal Window & Keyframe Sampling Tests
 *
 * Verifies:
 *   1. MISSED_TRADE_OPPORTUNITY gets [-5.0s .. +5.5s] window (reason: missed_trade_5s_window)
 *   2. FATAL_TEAM_FLASH / BAD_UTILITY expands around throw_tick and detonate_tick
 *   3. ISOLATED_DEATH / DRY_PEEK uses [-5.0s .. +2.0s] (and expands up to -6.0s on pre-duel damage)
 *   4. ACTIVE_SMOKE_MOLOTOV expands backward up to -10.0s to active smoke start
 *   5. Hard safety clamps: freeze_end_tick, round_end_tick, and <= 12s max total span
 *   6. Keyframe-priority sampling preserves anchorTick and causal event ticks under downsampling
 *   7. buildIncidentFrameWindow adaptive mode obeys <= 64 KB UTF-8 cap & emits metadata when opted in
 *   8. Backward compatibility: default mode returns v8.1 shape compatible with validateIncidentFrameInput
 */

import assert from 'node:assert/strict';
import {
  resolveAdaptiveIncidentWindow,
  buildIncidentFrameWindow,
  MAX_ADAPTIVE_WINDOW_TOTAL_SEC,
  MAX_INCIDENT_FRAME_BYTES,
} from '../../public/js/pages/matches/matches-data.js';
import { validateIncidentFrameInput } from '../../server/middleware/input-guard.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

console.log('=== v8.2 Action 8.2.1 Adaptive Causal Window Tests ===');

const RATE = 64;
const ANCHOR = 43196;

function makeDenseDeepDoc({ roundEvents = [], utilityThrows = [], freezeEnd = 40000, roundEnd = 46000, withYaw = true } = {}) {
  const quant = 0.25;
  const player_index = [
    { player_id: 'steam:76561199571071007', steamid: '76561199571071007', name: 'Cpt.Benny14', team_id: 't1', starting_side: 'T' },
    { player_id: 'steam:76561199026709796', steamid: '76561199026709796', name: 'shurdaslakt', team_id: 't2', starting_side: 'CT' },
    { player_id: 'steam:76561199111111111', steamid: '76561199111111111', name: 'TraderMate', team_id: 't1', starting_side: 'T' },
  ];
  const makeRows = (wxBase, wyBase, yawTenths) => {
    const rows = [];
    for (let tk = ANCHOR - 640; tk <= ANCHOR + 448; tk += 8) {
      rows.push([
        tk,
        Math.round((wxBase + (tk - ANCHOR) * 0.1) / quant),
        Math.round(wyBase / quant),
        Math.round(-416 / quant),
        withYaw ? yawTenths : null,
        -10,
        100,
        100,
        1,
        'weapon_ak47',
        3200,
        3900,
      ]);
    }
    return rows;
  };
  return {
    match: { map: 'de_nuke' },
    tick_rate: RATE,
    coordinate_system: { quantization_game_units: quant },
    player_index,
    rounds: [
      {
        round_number: 6,
        round_freeze_end_tick: freezeEnd,
        round_end_tick: roundEnd,
        side_by_team: { t1: 'T', t2: 'CT' },
        events: roundEvents,
        utility_throws: utilityThrows,
        snapshots_by_player: [
          { player_id: 'steam:76561199571071007', rows: makeRows(-150, -646, -423) },
          { player_id: 'steam:76561199026709796', rows: makeRows(231, -1038, 1380) },
          { player_id: 'steam:76561199111111111', rows: makeRows(-210, -580, -300) },
        ],
      },
    ],
  };
}

check('MISSED_TRADE_OPPORTUNITY resolves to [-5.0s .. +5.5s] (missed_trade_5s_window)', () => {
  const win = resolveAdaptiveIncidentWindow(
    { code: 'MISSED_TRADE_OPPORTUNITY', player_id: 'steam:76561199571071007' },
    { round_freeze_end_tick: 40000, round_end_tick: 46000, events: [], utility_throws: [] },
    ANCHOR,
    RATE
  );
  assert.ok(win);
  assert.equal(win.windowReason, 'missed_trade_5s_window');
  assert.equal(win.windowBeforeSec, 5.0);
  assert.equal(win.windowAfterSec, 5.5);
  assert.equal(win.windowStartTick, ANCHOR - 320);
  assert.equal(win.windowEndTick, ANCHOR + 352);
  assert.ok(win.windowDurationSec <= MAX_ADAPTIVE_WINDOW_TOTAL_SEC);
  assert.ok(win.keyframeTicks.includes(ANCHOR));
  assert.ok(win.keyframeTicks.includes(win.windowEndTick));
});

check('FATAL_TEAM_FLASH expands around throw_tick and detonate_tick within 12s cap', () => {
  const throwTick = ANCHOR - 256; // 4s earlier
  const detTick = ANCHOR - 64;    // 1s earlier
  const win = resolveAdaptiveIncidentWindow(
    { code: 'FATAL_TEAM_FLASH', player_id: 'steam:p1', throw_tick: throwTick, detonate_tick: detTick },
    { round_freeze_end_tick: 40000, round_end_tick: 46000, events: [], utility_throws: [] },
    ANCHOR,
    RATE
  );
  assert.equal(win.windowReason, 'utility_causal_window');
  assert.equal(win.windowBeforeSec, 8.0);
  assert.ok(win.windowAfterSec >= 1.5);
  assert.ok(win.windowDurationSec <= MAX_ADAPTIVE_WINDOW_TOTAL_SEC);
});

check('ISOLATED_DEATH / DRY_PEEK uses [-5.0s .. +2.0s] and expands to pre-duel damage up to -6.0s', () => {
  const baseWin = resolveAdaptiveIncidentWindow(
    { code: 'DRY_PEEK', player_id: 'steam:p1' },
    { round_freeze_end_tick: 40000, round_end_tick: 46000, events: [], utility_throws: [] },
    ANCHOR,
    RATE
  );
  assert.equal(baseWin.windowReason, 'duel_positioning_window');
  assert.equal(baseWin.windowBeforeSec, 5.0);
  assert.equal(baseWin.windowAfterSec, 2.0);

  const dmgTick = ANCHOR - Math.round(5.4 * RATE);
  const dmgWin = resolveAdaptiveIncidentWindow(
    { code: 'ISOLATED_DEATH', player_id: 'steam:p1' },
    {
      round_freeze_end_tick: 40000,
      round_end_tick: 46000,
      events: [{ tick: dmgTick, type: 'damage', target_id: 'steam:p1', actor_id: 'steam:e1' }],
      utility_throws: [],
    },
    ANCHOR,
    RATE
  );
  assert.ok(dmgWin.windowBeforeSec >= 5.5 && dmgWin.windowBeforeSec <= 6.0);
  assert.ok(dmgWin.keyframeTicks.includes(dmgTick), 'damage tick must be prioritized as keyframe');
});

check('ACTIVE_SMOKE_MOLOTOV expands backward up to -10.0s capped at total <= 12.0s', () => {
  const smokeStart = ANCHOR - Math.round(9.5 * RATE);
  const win = resolveAdaptiveIncidentWindow(
    { code: 'THROUGH_SMOKE', player_id: 'steam:p1' },
    {
      round_freeze_end_tick: 40000,
      round_end_tick: 46000,
      events: [],
      utility_throws: [{ kind: 'smoke', throw_tick: smokeStart, detonate_tick: smokeStart + 64, end_tick: ANCHOR + 128, player_id: 'steam:p2' }],
    },
    ANCHOR,
    RATE
  );
  assert.equal(win.windowReason, 'active_utility_window');
  assert.ok(win.windowBeforeSec >= 9.0 && win.windowBeforeSec <= 10.0);
  assert.ok(win.windowDurationSec <= MAX_ADAPTIVE_WINDOW_TOTAL_SEC);
  assert.ok(win.clampedToMaxSpan || win.windowBeforeSec + win.windowAfterSec <= 12.0);
});

check('safety clamps prevent crossing freeze_end_tick and round_end_tick', () => {
  const win = resolveAdaptiveIncidentWindow(
    { code: 'MISSED_TRADE_OPPORTUNITY' },
    { round_freeze_end_tick: ANCHOR - 128, round_end_tick: ANCHOR + 192, events: [], utility_throws: [] },
    ANCHOR,
    RATE
  );
  assert.equal(win.windowStartTick, ANCHOR - 128);
  assert.equal(win.windowEndTick, ANCHOR + 192);
  assert.equal(win.clampedToFreezeEnd, true);
  assert.equal(win.clampedToRoundEnd, true);
});

check('buildIncidentFrameWindow adaptive mode preserves anchorTick & causal keyframes under <= 64 KB', () => {
  const throwTick = ANCHOR - 192;
  const detTick = ANCHOR - 128;
  const doc = makeDenseDeepDoc({
    roundEvents: [
      { tick: ANCHOR - 160, type: 'damage', actor_id: 'steam:76561199026709796', target_id: 'steam:76561199571071007' },
    ],
    utilityThrows: [
      { kind: 'flashbang', throw_tick: throwTick, detonate_tick: detTick, player_id: 'steam:76561199026709796' },
    ],
  });
  const payload = buildIncidentFrameWindow(doc, {
    matchId: 'nuke-r6-v82',
    mapName: 'de_nuke',
    roundNumber: 6,
    anchorTick: ANCHOR,
    mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
    adaptive: true,
    includeAdaptiveMeta: true,
    maxFramesPerPlayer: 8,
  });
  assert.ok(payload);
  assert.equal(payload.schema_version, 'incident_frame_v2');
  assert.equal(payload.window_reason, 'missed_trade_5s_window');
  assert.equal(payload.window_before_sec, 5.0);
  assert.equal(payload.window_after_sec, 5.5);
  assert.equal(payload.is_frozen_snapshot, true);
  assert.ok(Array.isArray(payload.causal_events) && payload.causal_events.length >= 1);
  assert.ok(Buffer.byteLength(JSON.stringify(payload), 'utf8') <= MAX_INCIDENT_FRAME_BYTES);
  const victim = payload.players.find((p) => p.name === 'Cpt.Benny14');
  assert.ok(victim);
  assert.ok(victim.frames.some((f) => Math.abs(f.tick - ANCHOR) <= 4), 'Exact anchor frame must be preserved');
  assert.ok(victim.frames.some((f) => Math.abs(f.tick - (ANCHOR - 160)) <= 4), 'Causal damage tick must be preserved');
});

check('is_frozen_snapshot is false when yaw is absent in snapshots', () => {
  const doc = makeDenseDeepDoc({ withYaw: false });
  const payload = buildIncidentFrameWindow(doc, {
    matchId: 'nuke-no-yaw',
    mapName: 'de_nuke',
    roundNumber: 6,
    anchorTick: ANCHOR,
    mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
    adaptive: true,
    includeAdaptiveMeta: true,
  });
  assert.ok(payload);
  assert.equal(payload.is_frozen_snapshot, false);
});

check('default mode remains 100% backward compatible with v8.1 validateIncidentFrameInput', () => {
  const doc = makeDenseDeepDoc();
  const payload = buildIncidentFrameWindow(doc, {
    matchId: 'nuke-compat',
    mapName: 'de_nuke',
    roundNumber: 6,
    anchorTick: ANCHOR,
  });
  assert.ok(payload);
  const checked = validateIncidentFrameInput(payload);
  assert.equal(checked.mapName, 'de_nuke');
  assert.equal(checked.windowStartTick, ANCHOR - 192);
  assert.equal(checked.windowEndTick, ANCHOR + 64);
});

console.log('===========================================================');
console.log(`Summary: ${passed} passed, 0 failed.`);
console.log('RESULT: PASSED');
