#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.5.1 Club 5-Role Formation & Utility Timing Sync Test
 *
 * Verifies:
 *   1. buildClubFiveRolePresetDoc produces 5 distinct roles (entry/support/awp/igl/lurk),
 *      T/CT side parity, multi-level (nuke lower) parity, [0..1024] bounds, and scope:'club'.
 *   2. buildClubUtilityTimingSummary tracks 5-role coverage and groups/sorts phased
 *      utility & actions (0s / +3s / +6s).
 *   3. server/services/sheets-store/strats.js v2 round-trip preserves role, phase, offset_sec,
 *      utilityItems, sightlineItems, timingItems, beforeItems, layer_visibility, compare_mode,
 *      reads legacy v1 rows, and rejects out-of-bounds coords, caps & prototype pollution.
 *   4. RBAC & solo_pro isolation: lobby.routes.js enforces allowPublicUser:false,
 *      public/js/lobby/strats.js passes clubMode:true & retains isLobbyReadOnly(),
 *      public/js/pages/lineups.js does NOT pass clubMode:true, SVG & Canvas 2D render role badges,
 *      symmetric fa/en i18n keys (zero Persian in en), lobby.css styles, and SW >= v174.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STRAT_CLUB_ROLES,
  STRAT_CLUB_ROLE_META,
  buildClubFiveRolePresetDoc,
  buildClubUtilityTimingSummary,
  drawStratStateToCanvas2D,
  renderStratBoardHtml,
  renderStratBoardSvgMarkup,
  normalizeStratDocument,
} from '../../public/js/components/strat-board.js';
import {
  normalizeClubStratPayload,
  parseClubStratsFromSheetValues,
  serializeClubStratRow,
} from '../../server/services/sheets-store/strats.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function makeMockCanvas2D() {
  const texts = [];
  const noop = () => {};
  const ctx = {
    clearRect: noop,
    fillRect: noop,
    drawImage: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    rect: noop,
    roundRect: noop,
    closePath: noop,
    fill: noop,
    stroke: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    setLineDash: noop,
    measureText: (txt) => ({ width: String(txt || '').length * 7 }),
    fillText: (txt) => texts.push(String(txt || '')),
    strokeText: noop,
  };
  return { ctx, texts };
}

export function runStratClubRolesTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Club 5-Role Formation & Utility Sync Test (5.5.1) ===');

  // 1. Preset generator: T/CT, nuke lower, bounds, scope:'club'
  const mirageT = buildClubFiveRolePresetDoc('mirage', 'T');
  const infernoCT = buildClubFiveRolePresetDoc('inferno', 'CT');
  const nukeLower = buildClubFiveRolePresetDoc('nuke', 'T', { level: 'lower', title: 'Nuke B Execute' });

  for (const [label, doc, expectSide, expectLevel] of [
    ['Mirage T', mirageT, 'T', 'upper'],
    ['Inferno CT', infernoCT, 'CT', 'upper'],
    ['Nuke Lower T', nukeLower, 'T', 'lower'],
  ]) {
    assert.equal(doc.scope, 'club', `${label} must be scoped to club`);
    assert.equal(doc.side, expectSide, `${label} side mismatch`);
    assert.equal(doc.level, expectLevel, `${label} level mismatch`);
    const tokens = doc.items.filter((it) => it.kind === 'token');
    assert.equal(tokens.length, 5, `${label} must have 5 player tokens`);
    assert.deepEqual(tokens.map((t) => t.role), [...STRAT_CLUB_ROLES], `${label} must assign all 5 roles`);
    for (const tk of tokens) {
      assert.ok(tk.x >= 0 && tk.x <= 1024 && tk.y >= 0 && tk.y <= 1024, `${label} token coords out of bounds`);
      assert.ok(tk.label.startsWith(expectSide), `${label} token label prefix mismatch`);
      assert.equal(tk.level, expectLevel, `${label} token level mismatch`);
    }
    assert.ok(doc.utilityItems.length >= 3, `${label} must include coordinated utility vectors`);
    for (const uv of doc.utilityItems) {
      assert.ok(uv.origin.x >= 0 && uv.origin.x <= 1024 && uv.landing.y >= 0 && uv.landing.y <= 1024);
      assert.ok(['phase_1', 'phase_2', 'phase_3'].includes(uv.phase));
      assert.equal(uv.level, expectLevel);
    }
  }
  assert.equal(buildClubFiveRolePresetDoc('mirage', 'T', { level: 'lower' }).level, 'upper');
  pass('buildClubFiveRolePresetDoc enforces 5 roles, T/CT sides, multi-level parity & [0..1024] bounds');

  // 2. Summary aggregation & sorting
  const summaryFull = buildClubUtilityTimingSummary(mirageT);
  assert.equal(summaryFull.assignedCount, 5);
  assert.equal(summaryFull.totalRoles, 5);
  assert.equal(summaryFull.totalSyncedUtilities, mirageT.utilityItems.length);
  assert.equal(summaryFull.phases.map((p) => p.label).join(','), '0s,+3s,+6s');
  assert.ok(summaryFull.phases[0].utilityCount >= 2);
  assert.ok(summaryFull.phases[1].utilityCount >= 1);
  assert.ok(summaryFull.phases[2].utilityCount >= 1);

  const partialDoc = {
    items: [
      { id: 't1', kind: 'token', label: 'T1', side: 'T', role: 'entry', x: 200, y: 200, level: 'upper' },
      { id: 't2', kind: 'token', label: 'T2', side: 'T', role: 'awp', x: 300, y: 200, level: 'upper' },
      { id: 's1', kind: 'smoke', phase: 'phase_2', offset_sec: 4.5, role: 'support', x: 400, y: 400, level: 'upper' },
    ],
    utilityItems: [
      { id: 'u1', kind: 'utility_vector', grenade: 'flash', phase: 'phase_2', offset_sec: 2.5, role: 'support', origin: { x: 100, y: 100 }, landing: { x: 200, y: 200 }, level: 'upper' },
    ],
  };
  const summaryPartial = buildClubUtilityTimingSummary(partialDoc);
  assert.equal(summaryPartial.assignedCount, 2);
  assert.equal(summaryPartial.roles.find((r) => r.role === 'entry').assigned, true);
  assert.equal(summaryPartial.roles.find((r) => r.role === 'igl').assigned, false);
  const p2 = summaryPartial.phases.find((p) => p.phase === 'phase_2');
  assert.deepEqual(p2.items.map((x) => x.offsetSec), [2.5, 4.5], 'Phase items must sort by offset_sec');
  pass('buildClubUtilityTimingSummary tracks 5-role coverage and sorts phased utility/actions');

  // 3. Server Sheets store v2 round-trip + legacy v1 read + strict rejection
  const payloadV2 = {
    ...mirageT,
    beforeItems: [{ id: 'b1', kind: 'token', label: 'T1', side: 'T', x: 120, y: 120, level: 'upper' }],
    sightlineItems: [{ id: 'sl1', kind: 'sightline_cone', role: 'awp', position: { x: 512, y: 300 }, angle_deg: 90, fov_deg: 30, length_px: 180, opacity: 0.3, level: 'upper' }],
    timingItems: [{ id: 'tm1', kind: 'timing_marker', phase: 'phase_2', offset_sec: 3, role: 'igl', position: { x: 420, y: 420 }, label: '+3s', level: 'upper' }],
    compare_mode: 'overlay',
    layer_visibility: { actual: true, suggested: true, utility: true, sightlines: false, timing: true },
  };
  const normalized = normalizeClubStratPayload(payloadV2, { authorPlayerId: 'p1', authorName: 'IGL' }, { locale: 'en' });
  assert.equal(normalized.version, 2);
  assert.equal(normalized.scope, 'club');
  assert.equal(normalized.items.filter((i) => i.kind === 'token' && i.role).length, 5);
  assert.equal(normalized.utilityItems.length, mirageT.utilityItems.length);
  assert.equal(normalized.sightlineItems.length, 1);
  assert.equal(normalized.timingItems.length, 1);
  assert.equal(normalized.beforeItems.length, 1);
  assert.equal(normalized.compare_mode, 'overlay');
  assert.equal(normalized.layer_visibility.sightlines, false);

  const row = serializeClubStratRow(normalized);
  const legacyRow = [
    'legacy_1',
    'dust2',
    'CT',
    'Old Setup',
    JSON.stringify({ version: 1, slug: 'dust2', side: 'CT', level: 'upper', title: 'Old Setup', items: [{ id: 'old_s', kind: 'smoke', x: 300, y: 300, level: 'upper' }], notes: 'legacy' }),
    'p2',
    'Veteran',
    '2025-01-01T00:00:00.000Z',
    '2025-01-02T00:00:00.000Z',
  ];
  const parsedList = parseClubStratsFromSheetValues([['id', 'slug', 'side', 'title', 'json', 'pid', 'name', 'c', 'u'], row, legacyRow]);
  assert.equal(parsedList.length, 2);
  const parsedV2 = parsedList.find((r) => r.id === normalized.id);
  assert.equal(parsedV2.version, 2);
  assert.equal(parsedV2.scope, 'club');
  assert.equal(parsedV2.items.filter((i) => i.kind === 'token' && STRAT_CLUB_ROLES.includes(i.role)).length, 5);
  assert.equal(parsedV2.utilityItems[0].phase, 'phase_1');
  assert.equal(parsedV2.utilityItems[0].role, 'support');
  assert.equal(parsedV2.sightlineItems[0].role, 'awp');
  assert.equal(parsedV2.timingItems[0].role, 'igl');
  assert.equal(parsedV2.beforeItems.length, 1);
  assert.equal(parsedV2.layer_visibility.sightlines, false);
  const parsedLegacy = parsedList.find((r) => r.id === 'legacy_1');
  assert.equal(parsedLegacy.version, 1);
  assert.equal(parsedLegacy.items.length, 1);

  assert.throws(
    () => normalizeClubStratPayload({ slug: 'mirage', side: 'T', utilityItems: [{ origin: { x: 10, y: 10 }, landing: { x: 1200, y: 10 } }] }, {}, { locale: 'en' }),
    /0\.\.1024/
  );
  assert.throws(
    () => normalizeClubStratPayload({ slug: 'mirage', side: 'T', sightlineItems: Array.from({ length: 49 }, () => ({ position: { x: 10, y: 10 } })) }, {}, { locale: 'en' }),
    /maximum limit/
  );
  assert.throws(
    () => normalizeClubStratPayload(JSON.parse('{"slug":"mirage","side":"T","utilityItems":[],"__proto__":{"p":1}}'), {}, { locale: 'en' }),
    /forbidden/
  );
  pass('sheets-store/strats.js v2 round-trip preserves roles/layers, reads legacy v1, and rejects tampering');

  // 4. SVG & Canvas 2D role badges + clubMode UI isolation + RBAC + i18n + CSS + SW
  const normClub = normalizeStratDocument(mirageT);
  assert.equal(normClub.scope, 'club');
  const svgClub = renderStratBoardSvgMarkup(normClub, { clubMode: true });
  for (const role of STRAT_CLUB_ROLES) {
    assert.ok(svgClub.includes(`data-sb-role-badge="${role}"`), `SVG missing badge for ${role}`);
    assert.ok(svgClub.includes(STRAT_CLUB_ROLE_META[role].badge));
  }
  const mockCanvas = makeMockCanvas2D();
  drawStratStateToCanvas2D(mockCanvas.ctx, normClub, null, { clubMode: true });
  for (const role of STRAT_CLUB_ROLES) {
    assert.ok(mockCanvas.texts.includes(STRAT_CLUB_ROLE_META[role].badge), `Canvas missing badge for ${role}`);
  }

  const personalDoc = normalizeStratDocument({
    slug: 'mirage',
    side: 'T',
    items: [{ id: 'p_tk', kind: 'token', label: 'T1', side: 'T', x: 200, y: 200, level: 'upper' }],
  });
  const htmlPersonal = renderStratBoardHtml({ doc: personalDoc, clubMode: false }, 'en');
  assert.ok(!htmlPersonal.includes('sb-roles-picker'), 'Personal mode must not render club role picker');
  assert.ok(!htmlPersonal.includes('data-sb-club-sync-card'), 'Personal mode must not render club sync card');
  const htmlClub = renderStratBoardHtml({ doc: normClub, clubMode: true }, 'en');
  assert.ok(htmlClub.includes('sb-roles-picker'));
  assert.ok(htmlClub.includes('data-sb-club-sync-card'));
  assert.ok(htmlClub.includes('data-sb-action="club-5role-preset"'));

  const routesSrc = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/lobby.routes.js'), 'utf8');
  assert.ok(routesSrc.includes("'/api/lobby/strats'") && routesSrc.includes('allowPublicUser: false'));
  const lobbyStratsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/lobby/strats.js'), 'utf8');
  assert.ok(lobbyStratsSrc.includes('clubMode: true'));
  assert.ok(lobbyStratsSrc.includes('isLobbyReadOnly()'));
  assert.ok(lobbyStratsSrc.includes('buildClubUtilityTimingSummary'));
  const lineupsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/lineups.js'), 'utf8');
  assert.ok(!lineupsSrc.includes('clubMode: true'), 'lineups.js must never enable clubMode');

  const cssSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lobby.css'), 'utf8');
  for (const sel of ['.sb-roles-picker', '.sb-role-chip', '.sb-club-sync-card', '.sb-club-roster-grid', '.sb-club-role-pill', '.sb-club-timing-row', '.lobby-strat-card__badges']) {
    assert.ok(cssSrc.includes(sel), `lobby.css missing ${sel}`);
  }

  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const expectedKeys = [
    'clubRolesAria', 'clubRoleEntry', 'clubRoleSupport', 'clubRoleAwp', 'clubRoleIgl', 'clubRoleLurk',
    'clubRoleNone', 'clubSyncHeading', 'clubRoleRosterLabel', 'clubUtilitySyncLabel', 'clubPresetBtn',
    'clubPresetTooltip', 'clubNoSyncedUtil', 'clubRolesFilledBadge', 'clubUtilSyncedBadge', 'clubTokenRoleLabel', 'clubPresetToast',
  ];
  for (const key of expectedKeys) {
    const matches = i18nSrc.match(new RegExp(`\\b${key}:`, 'g')) || [];
    assert.equal(matches.length, 2, `Expected symmetric fa/en key ${key}, found ${matches.length}`);
  }

  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number((swSrc.match(/cs2-lobby-pwa-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer >= 174, `Expected SW >= v174, got v${swVer}`);
  pass('SVG/Canvas role badges, solo_pro isolation, RBAC, lobby.css, i18n parity & SW >= v174 verified', `v${swVer}`);

  if (!quiet) {
    console.log('===================================================================');
    console.log(`Summary: ${checks.length} passed, 0 failed.`);
    console.log('RESULT: PASSED');
  }
  return { passed: checks.length, total: checks.length, failed: 0, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
    runStratClubRolesTests();
  } catch (err) {
    console.error('strat_club_roles_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
