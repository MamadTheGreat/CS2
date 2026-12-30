#!/usr/bin/env node
/* MatchMind CS2 v7.0 — Action 4.2.3 Unit & Contract Suite
 * Verifies versioned match-insights-cache.json invalidation & server parity:
 * - INSIGHTS_ANALYZER_VERSION === '7.0.0' shared across server (personal.routes.js) and client (drive-auth.js / drive.js / matches.js / upload.js)
 * - isInsightsRecapFresh & isInsightsMistakesFresh reject missing / pre-v7 cache entries and accept '7.0.0'
 * - mergeVersionedMatchInsightsCacheDoc prunes stale pre-v7 entries while preserving valid '7.0.0' locale entries
 * - POST /api/personal/match-recap and POST /api/personal/match-mistakes stamp analyzerVersion & verdict_engine_version === '7.0.0', preserve solo_owner & block public_user club access (403)
 * - matches.js, upload.js & sw.js (CACHE_NAME >= v196) wiring verified
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  INSIGHTS_ANALYZER_VERSION as CLIENT_ANALYZER_VERSION,
  INSIGHTS_CACHE_FILE_NAME,
  isInsightsRecapFresh,
  isInsightsMistakesFresh,
  mergeVersionedMatchInsightsCacheDoc,
} from '../../public/js/core/drive.js';
import {
  INSIGHTS_ANALYZER_VERSION as SERVER_ANALYZER_VERSION,
  registerPersonalRoutes,
} from '../../server/routes/personal.routes.js';
import { VERDICT_ENGINE_VERSION } from '../../server/services/demo-insights.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.join(__dirname, '..', '..');

function makeMiniApp() {
  const routes = new Map();
  const makeRegistrar = (method) => (routePath, ...handlers) => {
    routes.set(`${method} ${routePath}`, handlers);
  };
  return {
    routes,
    get: makeRegistrar('GET'),
    post: makeRegistrar('POST'),
    put: makeRegistrar('PUT'),
    patch: makeRegistrar('PATCH'),
    delete: makeRegistrar('DELETE'),
    use: () => {},
  };
}

async function invokeRoute(handlers, req) {
  let payload = null;
  let statusCode = 200;
  let forwardedErr = null;
  const res = {
    status(code) {
      statusCode = code;
      return res;
    },
    json(obj) {
      payload = obj;
      return res;
    },
    send(obj) {
      payload = obj;
      return res;
    },
    setHeader() {},
  };
  const next = (err) => {
    if (err) forwardedErr = err;
  };
  for (const fn of handlers) {
    if (forwardedErr || payload !== null) break;
    await new Promise((resolve) => {
      let settled = false;
      const done = (err) => {
        if (err) forwardedErr = err;
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const maybePromise = fn(req, res, done);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(() => done(), (e) => done(e));
      } else if (fn.length < 3) {
        done();
      }
    });
  }
  return { statusCode, payload, err: forwardedErr };
}

export async function runInsightsCacheVersioningTests({ quiet = false } = {}) {
  const results = [];
  const check = (cond, label) => {
    results.push({ ok: Boolean(cond), label });
    if (!quiet) console.log(`${cond ? 'PASS' : 'FAIL'} — ${label}`);
  };

  // 1) Official analyzer version parity across client & server
  check(
    CLIENT_ANALYZER_VERSION === '7.0.0'
      && SERVER_ANALYZER_VERSION === '7.0.0'
      && VERDICT_ENGINE_VERSION === '7.0.0'
      && INSIGHTS_CACHE_FILE_NAME === 'match-insights-cache.json',
    'Official INSIGHTS_ANALYZER_VERSION === 7.0.0 parity across client, server routes & verdict_engine'
  );

  // 2) Freshness guards reject legacy/missing/unmatched versions and accept 7.0.0
  const staleNoVerMistakes = { status: 'available', mistakes: [] };
  const staleV6Mistakes = { status: 'available', verdict_engine_version: '6.0.0', mistakes: [] };
  const unavailV7Mistakes = { status: 'unavailable', verdict_engine_version: '7.0.0', mistakes: [] };
  const freshV7Mistakes = { status: 'available', verdict_engine_version: '7.0.0', mistakes: [], good_plays: [] };
  const staleNoVerRecap = { matchId: 'm1', discordText: 'old recap' };
  const staleV6Recap = { matchId: 'm1', verdictEngineVersion: '6.0.0', discordText: 'v6 recap' };
  const freshV7Recap = { matchId: 'm1', verdict_engine_version: '7.0.0', verdictEngineVersion: '7.0.0', discordText: 'v7 recap' };

  check(
    !isInsightsMistakesFresh(null)
      && !isInsightsMistakesFresh(staleNoVerMistakes)
      && !isInsightsMistakesFresh(staleV6Mistakes)
      && !isInsightsMistakesFresh(unavailV7Mistakes)
      && isInsightsMistakesFresh(freshV7Mistakes)
      && !isInsightsRecapFresh(null)
      && !isInsightsRecapFresh(staleNoVerRecap)
      && !isInsightsRecapFresh(staleV6Recap)
      && isInsightsRecapFresh(freshV7Recap),
    'isInsightsMistakesFresh & isInsightsRecapFresh invalidate missing/pre-v7 caches and accept v7.0.0'
  );

  // 3) mergeVersionedMatchInsightsCacheDoc prunes stale entries while preserving valid v7.0.0 locales
  const oldBaseDoc = {
    version: 1,
    matchId: 'm_nuke_old',
    recapByLocale: {
      fa: staleNoVerRecap,
      en: { matchId: 'm_nuke_old', verdict_engine_version: '7.0.0', verdictEngineVersion: '7.0.0', discordText: 'en v7' },
    },
    mistakesByLocale: {
      'fa:101': staleV6Mistakes,
      fa: staleNoVerMistakes,
      'en:101': freshV7Mistakes,
    },
  };
  const mergedDoc = mergeVersionedMatchInsightsCacheDoc(
    oldBaseDoc,
    { mistakesByLocale: { 'fa:101': { status: 'available', mistakes: [{ id: 'v_new' }] }, fa: { status: 'available', mistakes: [{ id: 'v_new' }] } } },
    'm_nuke_old',
    CLIENT_ANALYZER_VERSION
  );
  check(
    mergedDoc.analyzerVersion === '7.0.0'
      && mergedDoc.verdict_engine_version === '7.0.0'
      && mergedDoc.recapByLocale.fa === undefined
      && mergedDoc.recapByLocale.en?.verdict_engine_version === '7.0.0'
      && mergedDoc.mistakesByLocale['fa:101']?.verdict_engine_version === '7.0.0'
      && mergedDoc.mistakesByLocale['fa:101']?.mistakes?.[0]?.id === 'v_new'
      && mergedDoc.mistakesByLocale['en:101']?.verdict_engine_version === '7.0.0',
    'mergeVersionedMatchInsightsCacheDoc prunes stale pre-v7 entries, retains valid v7.0.0 locales & stamps analyzerVersion'
  );

  // 4) Server endpoints /api/personal/match-mistakes and /api/personal/match-recap enforce solo_owner, block public club archive & emit v7.0.0
  const miniApp = makeMiniApp();
  const requirePlayerAuthStub = async () => ({
    uid: 'fb_user_423',
    role: 'public_user',
    isLobbyMember: false,
    locale: 'en',
    player: { id: 'fb_user_423', name: 'SoloPlayer423', steamId: '76561198000000101', steamId64: '76561198000000101' },
  });
  registerPersonalRoutes(miniApp, { requirePlayerAuth: requirePlayerAuthStub });

  const mistakesHandlers = miniApp.routes.get('POST /api/personal/match-mistakes');
  const recapHandlers = miniApp.routes.get('POST /api/personal/match-recap');
  assert.ok(Array.isArray(mistakesHandlers) && Array.isArray(recapHandlers), 'Expected personal routes registered');

  const sampleOverview = {
    contract: 'cs2-ai-overview',
    match: { map_name: 'de_nuke', team_score: { team_a: 2, team_b: 13 } },
    players: [
      { player_id: 'steam:76561198000000101', display_name: 'SoloPlayer423', team_id: 'team_a', stats: { kills: 8, deaths: 13, assists: 2, adr: 62 } },
    ],
  };
  const sampleDeep = {
    contract: 'cs2-ai-deep',
    coordinate_system: { map_name: 'de_nuke', tick_rate: 64 },
    rounds: [
      {
        round_number: 1,
        phase: 'regulation',
        winner_team_id: 'team_b',
        winner_side: 'CT',
        side_by_team: { team_a: 'T', team_b: 'CT' },
        boundaries: { live_start_tick: 1000, end_tick: 4200 },
        events: [
          {
            type: 'kill',
            tick: 1800,
            data: {
              victim_player_id: 'steam:76561198000000101',
              victim_team: 'T',
              attacker_player_id: 'steam:76561198000000202',
              attacker_team: 'CT',
              victim_active_weapon: 'smokegrenade',
              victim_active_weapon_category: 'utility',
              trade_window_status: 'isolated_no_teammate',
              callout: 'B Site',
              victim_z: -680,
            },
          },
        ],
        utility_throws: [],
      },
    ],
  };

  const mistakesRes = await invokeRoute(mistakesHandlers, {
    method: 'POST',
    path: '/api/personal/match-mistakes',
    headers: {},
    body: {
      match: { id: 'm_nuke_423', mapName: 'Nuke', team1Score: 2, team2Score: 13, steamId: '76561198000000101' },
      overviewDoc: sampleOverview,
      deepDoc: sampleDeep,
      playerId: '76561198000000101',
      locale: 'en',
    },
  });

  const recapRes = await invokeRoute(recapHandlers, {
    method: 'POST',
    path: '/api/personal/match-recap',
    headers: {},
    body: {
      match: { id: 'm_nuke_423', mapName: 'Nuke', team1Score: 2, team2Score: 13, steamId: '76561198000000101' },
      primaryDoc: sampleOverview,
      secondaryDoc: sampleDeep,
      locale: 'en',
    },
  });

  const publicClubProbe = await invokeRoute(mistakesHandlers, {
    method: 'POST',
    path: '/api/personal/match-mistakes',
    headers: {},
    body: {
      match: { id: 'm_club_forbid', mapName: 'Mirage', demoArchive: { isClubArchive: true, clubMatchId: 'club_1' } },
      locale: 'en',
    },
  });

  check(
    !mistakesRes.err
      && mistakesRes.payload?.ok === true
      && mistakesRes.payload?.analyzerVersion === '7.0.0'
      && mistakesRes.payload?.verdict_engine_version === '7.0.0'
      && !recapRes.err
      && recapRes.payload?.ok === true
      && recapRes.payload?.analyzerVersion === '7.0.0'
      && recapRes.payload?.verdict_engine_version === '7.0.0'
      && recapRes.payload?.recap?.verdict_engine_version === '7.0.0'
      && recapRes.payload?.recap?.verdictEngineVersion === '7.0.0'
      && publicClubProbe.err?.status === 403,
    'Personal recap & mistakes routes stamp analyzerVersion/verdict_engine_version === 7.0.0 and block public_user club archive with 403'
  );

  // 5) Static client & SW contract checks
  const matchesSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
  const uploadSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/upload.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);

  check(
    matchesSrc.includes('INSIGHTS_ANALYZER_VERSION')
      && matchesSrc.includes('isInsightsRecapFresh(cachedRecap, INSIGHTS_ANALYZER_VERSION)')
      && matchesSrc.includes('isInsightsMistakesFresh(cachedByKey, INSIGHTS_ANALYZER_VERSION)')
      && matchesSrc.includes('mergeVersionedMatchInsightsCacheDoc(')
      && uploadSrc.includes('INSIGHTS_ANALYZER_VERSION')
      && uploadSrc.includes('analyzerVersion: INSIGHTS_ANALYZER_VERSION')
      && swVer >= 196,
    'matches.js, upload.js & sw.js (>= v196) wire INSIGHTS_ANALYZER_VERSION cache validation cleanly'
  );

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    console.log(`\ninsights_cache_versioning_test: ${passed} passed, ${failed} failed.`);
  }
  return { passed, failed, total: results.length, results };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const summary = await runInsightsCacheVersioningTests({ quiet: false });
  if (summary.failed > 0) process.exit(1);
}
