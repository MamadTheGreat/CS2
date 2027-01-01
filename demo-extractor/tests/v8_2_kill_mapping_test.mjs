#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.3 Kill Event Field Mapping & Role Tag Tests
 *
 * Verifies on real Nuke R6 (r6:e77) schema:
 *   1. ev.radar_position is mapped to KILLER (shurdaslakt, CT at 526.3, 560.7)
 *   2. ev.target_radar_position is mapped to VICTIM (Cpt.Benny14, T at 471.8, 504.7)
 *   3. support_teammate_ids tags nearby teammate as role_tag: 'trade_candidate'
 *   4. hasRealSnapshot is FALSE when snapshots_by_player is empty (slim deep) or lacks yaw
 *   5. hasRealSnapshot is TRUE when snapshots_by_player contains real rows with yaw
 *   6. buildMistakeStratHandoffDraft attaches player_id, display_name, and role_tag to beforeElements
 *   7. Non-existent attacker_radar_position field is completely removed from matches-data.js
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildMistakeSceneSnapshot,
  buildMistakeStratHandoffDraft,
} from '../../public/js/pages/matches/matches-data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

console.log('=== v8.2 Action 8.2.3 Kill Mapping & Role Tag Tests ===');

const VICTIM_ID = 'steam:76561199571071007';
const KILLER_ID = 'steam:76561199026709796';
const TRADER_ID = 'steam:76561199111111111';
const TICK = 43196;

function makeNukeR6Deep({ withSnapshots = false, withYaw = true } = {}) {
  const quant = 0.25;
  return {
    match: { map: 'de_nuke' },
    coordinate_system: { quantization_game_units: quant },
    player_index: [
      { player_id: VICTIM_ID, name: 'Cpt.Benny14', team_id: 'team_t', starting_side: 'T' },
      { player_id: KILLER_ID, name: 'shurdaslakt', team_id: 'team_ct', starting_side: 'CT' },
      { player_id: TRADER_ID, name: 'TraderMate', team_id: 'team_t', starting_side: 'T' },
    ],
    rounds: [
      {
        round_number: 6,
        side_by_team: { team_t: 'T', team_ct: 'CT' },
        events: [
          {
            event_id: 'r6:e77',
            type: 'kill',
            tick: TICK,
            actor_id: KILLER_ID,
            target_ids: [VICTIM_ID],
            radar_position: { radar_x: 526.3, radar_y: 560.7, level: 'upper' },
            target_radar_position: { radar_x: 471.8, radar_y: 504.7, level: 'upper' },
            data: {
              support_teammate_ids: [TRADER_ID],
              support_teammate_context: [
                { player_id: TRADER_ID, radar_x: 455.2, radar_y: 492.0, level: 'upper' },
              ],
              alive_inventories_at_death: [
                { player_id: VICTIM_ID, inventory: ['smoke'] },
                { player_id: TRADER_ID, inventory: ['flashbang'] },
              ],
            },
          },
        ],
        utility_throws: [],
        snapshots_by_player: withSnapshots
          ? [
              {
                player_id: VICTIM_ID,
                side: 'T',
                rows: [[TICK - 8, 471.8, 504.7, 'upper', 100, withYaw ? -42 : null]],
              },
              {
                player_id: KILLER_ID,
                side: 'CT',
                rows: [[TICK - 8, 526.3, 560.7, 'upper', 100, withYaw ? 138 : null]],
              },
              {
                player_id: TRADER_ID,
                side: 'T',
                rows: [[TICK - 8, 455.2, 492.0, 'upper', 100, withYaw ? -30 : null]],
              },
            ]
          : [],
      },
    ],
  };
}

const mistake = {
  code: 'MISSED_TRADE_OPPORTUNITY',
  round_number: 6,
  tick: TICK,
  event_ids: ['r6:e77'],
  player_id: VICTIM_ID,
  side: 'T',
  area_callout: 'Trophy',
  detail: 'Cpt.Benny14 died untraded',
};

check('slim deep (no snapshots) maps killer, victim & trader accurately with hasRealSnapshot=false', () => {
  const snap = buildMistakeSceneSnapshot(
    mistake,
    makeNukeR6Deep({ withSnapshots: false }),
    null,
    { player_id: VICTIM_ID },
    { mapName: 'de_nuke' }
  );
  assert.ok(snap);
  assert.equal(snap.hasRealSnapshot, false, 'Event fallback must NOT claim hasRealSnapshot=true');
  const victim = snap.players.find((p) => p.role_tag === 'victim');
  const killer = snap.players.find((p) => p.role_tag === 'killer');
  const trader = snap.players.find((p) => p.role_tag === 'trade_candidate');
  assert.ok(victim, 'Victim must be present');
  assert.ok(killer, 'Killer must be present');
  assert.ok(trader, 'Trade candidate must be present');
  assert.equal(victim.display_name, 'Cpt.Benny14');
  assert.equal(victim.side, 'T');
  assert.equal(victim.radarX, 471.8);
  assert.equal(victim.radarY, 504.7);
  assert.equal(killer.display_name, 'shurdaslakt');
  assert.equal(killer.side, 'CT');
  assert.equal(killer.radarX, 526.3);
  assert.equal(killer.radarY, 560.7);
  assert.equal(trader.display_name, 'TraderMate');
  assert.equal(trader.side, 'T');
  assert.deepEqual(trader.inventory, ['flashbang']);
});

check('hydrated snapshots WITH yaw return hasRealSnapshot=true and full role metadata', () => {
  const snap = buildMistakeSceneSnapshot(
    mistake,
    makeNukeR6Deep({ withSnapshots: true, withYaw: true }),
    null,
    { player_id: VICTIM_ID },
    { mapName: 'de_nuke' }
  );
  assert.ok(snap);
  assert.equal(snap.hasRealSnapshot, true);
  assert.equal(snap.players.find((p) => p.role_tag === 'victim')?.display_name, 'Cpt.Benny14');
  assert.equal(snap.players.find((p) => p.role_tag === 'killer')?.display_name, 'shurdaslakt');
  assert.equal(snap.players.find((p) => p.role_tag === 'trade_candidate')?.display_name, 'TraderMate');
});

check('hydrated snapshots WITHOUT yaw honestly return hasRealSnapshot=false', () => {
  const snap = buildMistakeSceneSnapshot(
    mistake,
    makeNukeR6Deep({ withSnapshots: true, withYaw: false }),
    null,
    { player_id: VICTIM_ID },
    { mapName: 'de_nuke' }
  );
  assert.ok(snap);
  assert.equal(snap.hasRealSnapshot, false);
});

check('buildMistakeStratHandoffDraft attaches real killer/victim/trader roles and display_name', () => {
  const draft = buildMistakeStratHandoffDraft(
    mistake,
    makeNukeR6Deep({ withSnapshots: true, withYaw: true }),
    null,
    { player_id: VICTIM_ID },
    { mapName: 'de_nuke' },
    'fa'
  );
  assert.ok(draft?.stratDraft);
  const beforePlayers = draft.stratDraft.beforeElements.filter((el) => el.type === 'player');
  assert.ok(beforePlayers.some((p) => p.role_tag === 'victim' && p.display_name === 'Cpt.Benny14' && p.side === 'T'));
  assert.ok(beforePlayers.some((p) => p.role_tag === 'killer' && p.display_name === 'shurdaslakt' && p.side === 'CT'));
  assert.ok(beforePlayers.some((p) => p.role_tag === 'trade_candidate' && p.display_name === 'TraderMate' && p.side === 'T'));
});

check('non-existent attacker_radar_position field is removed from matches-data.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/pages/matches/matches-data.js'), 'utf8');
  assert.ok(!src.includes('attacker_radar_position'), 'matches-data.js must not reference non-existent attacker_radar_position');
});

console.log('===========================================================');
console.log(`Summary: ${passed} passed, 0 failed.`);
console.log('RESULT: PASSED');
