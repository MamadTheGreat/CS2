#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.5.2 Club History Patterns -> Club Strat Board Test
 *
 * Verifies:
 *   1. buildClubStratInsights returns status:'insufficient_sample' and patterns:[] when < 3 games.
 *   2. buildClubStratInsights derives recurring strength/weakness/role-gap/threat patterns
 *      from >= 3 recorded 5v5 club matches with valid [0..1024] v2 seedHints (scope:'club').
 *   3. Every generated seedHints passes normalizeClubStratPayload (Sheets v2 store) cleanly.
 *   4. Strict RBAC & solo_pro isolation: lobby.routes.js enforces allowPublicUser:false,
 *      club-scouting.js imports zero Drive/Firestore modules, lineups.js/strat-board.js never
 *      call /api/lobby/strats/insights, and lobby/strats.js gates on !isLobbyReadOnly().
 *   5. Symmetric fa/en i18n keys, lobby.css styles, and SW >= v175.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildClubStratInsights } from '../../server/services/club-scouting.js';
import { normalizeClubStratPayload } from '../../server/services/sheets-store/strats.js';
import { STRAT_CLUB_ROLES } from '../../public/js/components/strat-board-state.js';
import { renderClubInsightsSectionHtml } from '../../public/js/lobby/strats.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function makeClubSampleData(matchCount = 6) {
  const players = [
    { id: 'p1', name: 'Amir', teamId: 'team-fartang', active: true },
    { id: 'p2', name: 'Reza', teamId: 'team-fartang', active: true },
    { id: 'p3', name: 'Sina', teamId: 'team-fartang', active: true },
    { id: 'p4', name: 'Navid', teamId: 'team-fartang', active: true },
    { id: 'p5', name: 'Parsa', teamId: 'team-fartang', active: true },
    { id: 'p6', name: 'Kian', teamId: 'team-bahare', active: true },
    { id: 'p7', name: 'Omid', teamId: 'team-bahare', active: true },
    { id: 'p8', name: 'Arash', teamId: 'team-bahare', active: true },
    { id: 'p9', name: 'Milad', teamId: 'team-bahare', active: true },
    { id: 'p10', name: 'Taha', teamId: 'team-bahare', active: true },
  ];
  const teams = [
    { id: 'team-fartang', name: 'Fartang', roster: ['p1', 'p2', 'p3', 'p4', 'p5'] },
    { id: 'team-bahare', name: 'Bahare', roster: ['p6', 'p7', 'p8', 'p9', 'p10'] },
  ];
  const maps = [
    { id: 'm-mirage', name: 'Mirage' },
    { id: 'm-inferno', name: 'Inferno' },
    { id: 'm-dust2', name: 'Dust2' },
  ];
  const mapPlan = [
    { mapId: 'm-mirage', mapName: 'Mirage', score1: 13, score2: 8, winner: 'team-fartang' },
    { mapId: 'm-mirage', mapName: 'Mirage', score1: 13, score2: 6, winner: 'team-fartang' },
    { mapId: 'm-mirage', mapName: 'Mirage', score1: 13, score2: 10, winner: 'team-fartang' },
    { mapId: 'm-inferno', mapName: 'Inferno', score1: 7, score2: 13, winner: 'team-bahare' },
    { mapId: 'm-inferno', mapName: 'Inferno', score1: 9, score2: 13, winner: 'team-bahare' },
    { mapId: 'm-dust2', mapName: 'Dust2', score1: 13, score2: 11, winner: 'team-fartang' },
  ];
  const matches = mapPlan.slice(0, matchCount).map((m, idx) => ({
    id: `m_${idx + 1}`,
    date: `2026-12-0${idx + 1}T18:00:00.000Z`,
    mapId: m.mapId,
    mapName: m.mapName,
    team1Id: 'team-fartang',
    team2Id: 'team-bahare',
    score1: m.score1,
    score2: m.score2,
    winnerId: m.winner,
    stats: [
      { playerId: 'p1', teamId: 'team-fartang', kills: 24, deaths: 12, assists: 5, adr: 98, rating: 1.45, openingKills: 5, openingDeaths: 2 },
      { playerId: 'p2', teamId: 'team-fartang', kills: 17, deaths: 14, assists: 9, adr: 76, rating: 1.12 },
      { playerId: 'p3', teamId: 'team-fartang', kills: 15, deaths: 15, assists: 6, adr: 71, rating: 1.01 },
      { playerId: 'p4', teamId: 'team-fartang', kills: 14, deaths: 16, assists: 4, adr: 65, rating: 0.94 },
      { playerId: 'p5', teamId: 'team-fartang', kills: 12, deaths: 15, assists: 7, adr: 60, rating: 0.89 },
      { playerId: 'p6', teamId: 'team-bahare', kills: 16, deaths: 15, assists: 4, adr: 74, rating: 1.04 },
      { playerId: 'p7', teamId: 'team-bahare', kills: 14, deaths: 16, assists: 6, adr: 68, rating: 0.95 },
      { playerId: 'p8', teamId: 'team-bahare', kills: 13, deaths: 17, assists: 5, adr: 63, rating: 0.88 },
      { playerId: 'p9', teamId: 'team-bahare', kills: 12, deaths: 17, assists: 4, adr: 59, rating: 0.84 },
      { playerId: 'p10', teamId: 'team-bahare', kills: 11, deaths: 17, assists: 3, adr: 55, rating: 0.79 },
    ],
  }));
  return { players, teams, maps, matches };
}

export function runStratClubInsightsTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Club History Patterns -> Strat Board Test (5.5.2) ===');

  // 1. Null-safe insufficient sample (< 3 matches)
  const smallData = makeClubSampleData(2);
  const smallRes = buildClubStratInsights(smallData, { targetTeamId: 'team-fartang', locale: 'en' });
  assert.equal(smallRes.ok, true);
  assert.equal(smallRes.workspace, 'club_lobby');
  assert.equal(smallRes.status, 'insufficient_sample');
  assert.deepEqual(smallRes.patterns, []);
  assert.ok(smallRes.note && smallRes.note.includes('3'));
  const emptyHtml = renderClubInsightsSectionHtml({ insights: smallRes });
  assert.ok(emptyHtml.includes('data-club-insights-empty'));
  pass('Insufficient sample (<3 club matches) safely returns empty patterns with zero hallucination');

  // 2. Ready insights (>= 3 matches) + valid v2 seedHints + server Sheets round-trip
  const bigData = makeClubSampleData(6);
  const enRes = buildClubStratInsights(bigData, { targetTeamId: 'team-fartang', mapSlug: 'inferno', side: 'CT', locale: 'en' });
  const faRes = buildClubStratInsights(bigData, { targetTeamId: 'team-fartang', locale: 'fa' });
  assert.equal(enRes.ok, true);
  assert.equal(enRes.status, 'ready');
  assert.ok(enRes.patterns.length >= 2 && enRes.patterns.length <= 4, `Expected 2..4 patterns, got ${enRes.patterns.length}`);
  assert.equal(faRes.status, 'ready');
  assert.ok(enRes.patterns.some((p) => p.kind === 'strength'), 'Expected at least one strength pattern');
  assert.ok(enRes.patterns.some((p) => p.kind === 'weakness'), 'Expected at least one weakness pattern');

  for (const pat of enRes.patterns) {
    assert.ok(pat.seedHints && pat.seedHints.scope === 'club' && pat.seedHints.source === 'club');
    const tokens = pat.seedHints.items.filter((i) => i.kind === 'token');
    assert.equal(tokens.length, 5, `${pat.code} must seed 5 club role tokens`);
    assert.deepEqual(tokens.map((t) => t.role), [...STRAT_CLUB_ROLES]);
    assert.ok(pat.seedHints.utilityItems.length >= 3, `${pat.code} must include phased utility`);
    const saved = normalizeClubStratPayload(pat.seedHints, { authorPlayerId: 'p1', authorName: 'IGL' }, { locale: 'en' });
    assert.equal(saved.version, 2);
    assert.equal(saved.scope, 'club');
    assert.equal(saved.items.filter((i) => i.kind === 'token' && i.role).length, 5);
  }
  const threatPat = enRes.patterns.find((p) => p.code === 'CONTAIN_KEY_THREAT_SETUP');
  if (threatPat) {
    assert.ok(Array.isArray(threatPat.seedHints.sightlineItems) && threatPat.seedHints.sightlineItems.length >= 1);
  }

  // XSS escape check on rendered HTML
  const xssHtml = renderClubInsightsSectionHtml({
    insights: {
      ...enRes,
      patterns: [{
        ...enRes.patterns[0],
        title: '<script>alert(1)</script>Bad',
        summary: '<img src=x onerror=alert(2)>',
      }],
    },
  });
  assert.ok(!xssHtml.includes('<script>'), 'Unescaped <script> in club insights HTML');
  assert.ok(!xssHtml.includes('<img src=x'), 'Unescaped <img> in club insights HTML');
  pass('Ready insights emit strength/weakness v2 seedHints passing Sheets v2 validation & XSS escaping');

  // 3. Strict RBAC & solo_pro isolation
  const routesSrc = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/lobby.routes.js'), 'utf8');
  const insightRouteIdx = routesSrc.indexOf("'/api/lobby/strats/insights'");
  assert.ok(insightRouteIdx > -1, 'lobby.routes.js missing /api/lobby/strats/insights');
  const routeSlice = routesSrc.slice(insightRouteIdx, insightRouteIdx + 260);
  assert.ok(routeSlice.includes("access: 'club_member'") && routeSlice.includes('allowPublicUser: false'));

  const scoutSrc = fs.readFileSync(path.join(ROOT_DIR, 'server/services/club-scouting.js'), 'utf8');
  assert.ok(!scoutSrc.includes('drive-index') && !scoutSrc.includes('firebase-admin') && !scoutSrc.includes('firestore'));

  const lineupsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/lineups.js'), 'utf8');
  assert.ok(!lineupsSrc.includes('/api/lobby/strats/insights'), 'lineups.js must never call club insights endpoint');
  const boardSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/strat-board.js'), 'utf8');
  assert.ok(!boardSrc.includes('/api/lobby/strats/insights'), 'shared strat-board.js must never call club insights endpoint');

  const lobbyStratsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/lobby/strats.js'), 'utf8');
  assert.ok(lobbyStratsSrc.includes("const loadInsights = async") && lobbyStratsSrc.includes("if (isLobbyReadOnly())"));
  assert.ok(lobbyStratsSrc.includes('data-club-apply-pattern'));
  pass('RBAC (allowPublicUser:false), zero Drive/Firestore in club-scouting & solo_pro isolation verified');

  // 4. i18n symmetry, lobby.css & SW >= v175
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const expectedKeys = [
    'clubInsightsTitle', 'clubInsightsSub', 'clubInsightsTeamAria', 'clubInsightsEmptyTitle',
    'clubInsightsEmptySub', 'clubInsightsLoadErr', 'clubInsightsApplyBtn', 'clubInsightsAppliedToast',
    'clubInsightsKindStrength', 'clubInsightsKindWeakness', 'clubInsightsPresetExecute',
    'clubInsightsPresetRetake', 'clubInsightsPresetRoles', 'clubInsightsPresetCounter',
  ];
  for (const key of expectedKeys) {
    const matches = i18nSrc.match(new RegExp(`\\b${key}:`, 'g')) || [];
    assert.equal(matches.length, 2, `Expected symmetric fa/en key ${key}, found ${matches.length}`);
  }
  const cssSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lobby.css'), 'utf8');
  for (const sel of ['.lobby-strat-insights', '.lobby-pattern-card', '.lobby-pattern-badge', '.lobby-strat-insights__empty']) {
    assert.ok(cssSrc.includes(sel), `lobby.css missing ${sel}`);
  }
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number((swSrc.match(/cs2-lobby-pwa-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer >= 175, `Expected SW >= v175, got v${swVer}`);
  pass('i18n symmetry, lobby.css styles & SW >= v175 verified', `v${swVer}`);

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
    runStratClubInsightsTests();
  } catch (err) {
    console.error('strat_club_insights_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
