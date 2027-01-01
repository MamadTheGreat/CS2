#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.1 Phase 1 Action 8.1.2 Incident Frame Bridge Tests
 *
 * Verifies:
 *   1. buildIncidentFrameWindow extracts compact [anchor-3s .. anchor+1s] slices from hydrated replay snapshots
 *   2. Missing snapshots / missing anchorTick cleanly return null (graceful fallback to Priority 2/3)
 *   3. Dense 64Hz bursts automatically downsample to respect <=64 KB UTF-8 budget and <=16 players
 *   4. validateIncidentFrameInput accepts valid frames and returns null when omitted
 *   5. validateIncidentFrameInput fails closed (HTTP 400) on tampered / oversized / forbidden payloads
 *   6. Wiring check: ai.routes.js validates & forwards incidentFrame; chat-widget keeps it RAM-only
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildIncidentFrameWindow,
  MAX_INCIDENT_FRAME_BYTES,
} from '../../public/js/pages/matches/matches-data.js';
import { validateIncidentFrameInput } from '../../server/middleware/input-guard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

console.log('=== v8.1 Action 8.1.2 Incident Frame Bridge Tests ===');

// Build a synthetic Nuke Round 6 hydrated deepDoc around tick 43196
function makeNukeDeepDoc({ rowsPerPlayer = 8, includeSnapshots = true, playerCount = 10 } = {}) {
  const quant = 0.25;
  const anchorTick = 43196;
  const player_index = [];
  const snapshots_by_player = [];
  for (let i = 0; i < playerCount; i += 1) {
    const isCT = i < Math.ceil(playerCount / 2);
    const sid = isCT ? `7656119900000000${i}` : `7656119950000000${i}`;
    const pid = `steam:${sid}`;
    player_index.push({
      player_id: pid,
      steamid: sid,
      name: isCT ? `CT_${i}` : `T_${i}`,
      team_id: isCT ? 'team_a' : 'team_b',
      starting_side: isCT ? 'CT' : 'T',
    });
    const rows = [];
    for (let r = 0; r < rowsPerPlayer; r += 1) {
      const tk = anchorTick - 256 + r * Math.max(1, Math.floor(384 / Math.max(1, rowsPerPlayer - 1)));
      // World coords near Nuke Trophy / Squeaky
      const wx = isCT ? 231 + r : -150 + r;
      const wy = isCT ? -1038 : -646;
      const wz = -416;
      rows.push([
        tk,
        Math.round(wx / quant),
        Math.round(wy / quant),
        Math.round(wz / quant),
        isCT ? -1200 : 450,
        -25,
        i === 6 && tk > anchorTick ? 0 : 100,
        100,
        i === 6 && tk > anchorTick ? 0 : 1,
        isCT ? 'weapon_m4a1_silencer' : 'weapon_ak47',
        3200,
        3900,
      ]);
    }
    snapshots_by_player.push({
      player_id: pid,
      columns: ['tick', 'x_q', 'y_q', 'z_q', 'yaw_tenths', 'pitch_tenths', 'health', 'armor', 'alive', 'active_weapon', 'money', 'equipment_value'],
      rows,
    });
  }
  return {
    match: { map: 'de_nuke' },
    tick_rate: 64,
    coordinate_system: { quantization_game_units: quant },
    player_index,
    rounds: [
      {
        round_number: 6,
        side_by_team: { team_a: 'CT', team_b: 'T' },
        snapshots_by_player: includeSnapshots ? snapshots_by_player : [],
      },
    ],
  };
}

let validFrame = null;

check('returns null when snapshots_by_player is empty (legacy deep)', () => {
  const doc = makeNukeDeepDoc({ includeSnapshots: false });
  assert.equal(buildIncidentFrameWindow(doc, { matchId: 'm1', mapName: 'nuke', roundNumber: 6, anchorTick: 43196 }), null);
});

check('returns null when anchorTick is missing', () => {
  const doc = makeNukeDeepDoc();
  assert.equal(buildIncidentFrameWindow(doc, { matchId: 'm1', mapName: 'nuke', roundNumber: 6, anchorTick: null }), null);
});

check('extracts bounded window [anchor-3s..anchor+1s] with real world coords, yaw, hp, side & weapon', () => {
  const doc = makeNukeDeepDoc({ rowsPerPlayer: 20 });
  validFrame = buildIncidentFrameWindow(doc, {
    matchId: 'nuke-r6',
    mapName: 'de_nuke',
    roundNumber: 6,
    anchorTick: 43196,
  });
  assert.ok(validFrame, 'Expected non-null incidentFrame');
  assert.equal(validFrame.mapName, 'de_nuke');
  assert.equal(validFrame.roundNumber, 6);
  assert.equal(validFrame.anchorTick, 43196);
  assert.equal(validFrame.windowStartTick, 43196 - 192);
  assert.equal(validFrame.windowEndTick, 43196 + 64);
  assert.equal(validFrame.players.length, 10);
  const bytes = Buffer.byteLength(JSON.stringify(validFrame), 'utf8');
  assert.ok(bytes <= MAX_INCIDENT_FRAME_BYTES, `Expected <= 64KB, got ${bytes}`);
  const ct0 = validFrame.players.find((p) => p.name === 'CT_0');
  assert.equal(ct0.side, 'CT');
  assert.equal(ct0.frames[0].yaw, -120);
  assert.equal(ct0.frames[0].active_weapon, 'm4a1_silencer');
  for (const f of ct0.frames) {
    assert.ok(f.tick >= validFrame.windowStartTick && f.tick <= validFrame.windowEndTick, `frame tick ${f.tick} out of window`);
  }
});

check('caps dense 64Hz bursts and >16 players cleanly under 64KB', () => {
  const doc = makeNukeDeepDoc({ rowsPerPlayer: 120, playerCount: 18 });
  const dense = buildIncidentFrameWindow(doc, {
    matchId: 'dense-nuke',
    mapName: 'de_nuke',
    roundNumber: 6,
    anchorTick: 43196,
  });
  assert.ok(dense, 'Dense frame must still fit under 64KB via ladder downsampling');
  assert.ok(dense.players.length <= 16);
  assert.ok(Buffer.byteLength(JSON.stringify(dense), 'utf8') <= MAX_INCIDENT_FRAME_BYTES);
});

check('validateIncidentFrameInput returns null when omitted & accepts valid frame', () => {
  assert.equal(validateIncidentFrameInput(undefined), null);
  assert.equal(validateIncidentFrameInput(null), null);
  const checked = validateIncidentFrameInput(validFrame);
  assert.equal(checked.mapName, 'de_nuke');
  assert.equal(checked.players.length, 10);
});

function expect400(label, payload) {
  let threw = false;
  try {
    validateIncidentFrameInput(payload);
  } catch (err) {
    threw = true;
    assert.equal(err.status || err.statusCode, 400, `${label}: expected HTTP 400, got ${err.status || err.statusCode}`);
  }
  assert.ok(threw, `${label}: expected validateIncidentFrameInput to throw HTTP 400`);
}

check('validateIncidentFrameInput rejects tampered, oversized & forbidden payloads', () => {
  const base = JSON.parse(JSON.stringify(validFrame));

  // Prototype pollution
  const polluted = JSON.parse(`{"__proto__":{"polluted":true},"mapName":"de_nuke","roundNumber":6,"anchorTick":43196,"players":[]}`);
  expect400('prototype pollution', polluted);

  // Unknown extra field
  expect400('unknown top-level key', { ...base, evilKey: 123 });
  const badPlayerKey = JSON.parse(JSON.stringify(base));
  badPlayerKey.players[0].extra = 'boom';
  expect400('unknown player key', badPlayerKey);
  const badFrameKey = JSON.parse(JSON.stringify(base));
  badFrameKey.players[0].frames[0].inject = 'x';
  expect400('unknown frame key', badFrameKey);

  // Out-of-range coord
  const badCoord = JSON.parse(JSON.stringify(base));
  badCoord.players[0].frames[0].x = 99999;
  expect400('out-of-range x coord', badCoord);

  // Bad side
  const badSide = JSON.parse(JSON.stringify(base));
  badSide.players[0].side = 'SPEC';
  expect400('invalid side', badSide);

  // Non-boolean alive
  const badAlive = JSON.parse(JSON.stringify(base));
  badAlive.players[0].frames[0].alive = 'yes';
  expect400('non-boolean alive', badAlive);

  // Bad weapon string
  const badWeapon = JSON.parse(JSON.stringify(base));
  badWeapon.players[0].frames[0].active_weapon = 'ak47;rm -rf';
  expect400('unsafe weapon string', badWeapon);

  // Path traversal mapName
  expect400('traversal mapName', { ...base, mapName: '../etc/passwd' });

  // >16 players
  const tooManyPlayers = JSON.parse(JSON.stringify(base));
  while (tooManyPlayers.players.length < 17) {
    tooManyPlayers.players.push({ ...tooManyPlayers.players[0], player_id: `steam:900${tooManyPlayers.players.length}` });
  }
  expect400('too many players', tooManyPlayers);

  // Oversized >64KB
  const oversized = JSON.parse(JSON.stringify(base));
  oversized.players[0].frames = Array.from({ length: 24 }, (_, idx) => ({
    ...oversized.players[0].frames[0],
    tick: 43196 + idx,
    active_weapon: 'w'.repeat(40),
  }));
  // Force >64KB via custom low maxBytes check
  let sizeRejected = false;
  try {
    validateIncidentFrameInput(oversized, { maxBytes: 512 });
  } catch (err) {
    sizeRejected = err.code === 'INCIDENT_FRAME_TOO_LARGE' && (err.status || err.statusCode) === 400;
  }
  assert.ok(sizeRejected, 'Expected INCIDENT_FRAME_TOO_LARGE HTTP 400');
});

check('wiring check: ai.routes.js validates/forwards incidentFrame and chat-widget holds it RAM-only', () => {
  const aiRoutesSrc = fs.readFileSync(path.join(ROOT, 'server/routes/ai.routes.js'), 'utf8');
  assert.match(aiRoutesSrc, /validateIncidentFrameInput\(req\.body\?\.incidentFrame\)/);
  assert.match(aiRoutesSrc, /incidentFrame,/);

  const chatSrc = fs.readFileSync(path.join(ROOT, 'public/js/components/chat-widget.js'), 'utf8');
  assert.match(chatSrc, /let pendingIncidentFrame = null;/);
  assert.match(chatSrc, /incidentFrame: matchedIncidentFrame/);
  assert.ok(!/localStorage\..*incidentFrame|sessionStorage\..*incidentFrame/.test(chatSrc), 'incidentFrame must never touch browser storage');
});

console.log(`===========================================================`);
console.log(`Summary: ${passed} passed, 0 failed.`);
console.log('RESULT: PASSED');
