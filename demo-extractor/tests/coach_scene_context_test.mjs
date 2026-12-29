#!/usr/bin/env node
/**
 * Standalone contract & security test for Action 4.1.1:
 * public/js/core/coach-scene-context.js (+ server barrel re-export)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COACH_SCENE_CONTEXT_VERSION,
  COACH_SCENE_SOURCE_PAGES,
  MAX_NEARBY_EVENTS,
  sanitizeCoachSceneContext,
  buildCoachSceneContext,
  isValidCoachSceneContext,
  mergeCoachSceneContexts,
} from '../../public/js/core/coach-scene-context.js';
import {
  sanitizeCoachSceneContext as sanitizeFromServerBarrel,
  isValidCoachSceneContext as validateFromServerBarrel,
} from '../../server/services/ai-context.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

export function runCoachSceneContextTests({ quiet = false } = {}) {
  let passed = 0;
  let failed = 0;

  const check = (name, fn) => {
    try {
      fn();
      passed += 1;
      if (!quiet) console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`  [FAIL] ${name}: ${err?.message || err}`);
    }
  };

  // 1. Single source of truth barrel re-export
  check('server/services/ai-context.js re-exports exact CoachSceneContext module', () => {
    assert.equal(sanitizeFromServerBarrel, sanitizeCoachSceneContext);
    assert.equal(validateFromServerBarrel, isValidCoachSceneContext);
  });

  // 2. Full valid payload normalization across camelCase & snake_case
  check('Normalizes full CoachSceneContext payload cleanly', () => {
    const ctx = buildCoachSceneContext({
      source_page: 'replay_2d',
      matchId: 'match_123',
      round_number: 7,
      tick: 4820,
      sec: 14.37,
      eventId: 'ev_kill_9',
      mistake_code: 'untraded_early_death',
      focusPlayerId: 'steam:76561198000000001',
      map_name: 'DE_MIRAGE',
      callout: 'A Ramp',
      utility_impact_tier: 'tactical_denial',
      round_outcome_reason: 'clutch_win',
      criticalMomentId: 'cm_r7_swing_4820_1',
      nearbyEvents: [
        { event_id: 'e1', type: 'smoke', tick: 4700, sec: 12.5, callout: 'CT', player_id: 'p2', side: 'ct' },
        { event_id: 'e2', type: 'flash', tick: 4790, sec: 13.9, callout: 'Ramp', player_id: 'p1', side: 'T' },
      ],
      locale: 'en',
    });
    assert.ok(isValidCoachSceneContext(ctx));
    assert.equal(ctx.schema_version, COACH_SCENE_CONTEXT_VERSION);
    assert.equal(ctx.source_page, 'replay_2d');
    assert.equal(ctx.roundNumber, 7);
    assert.equal(ctx.tick, 4820);
    assert.equal(ctx.sec, 14.4);
    assert.equal(ctx.mistakeCode, 'UNTRADED_EARLY_DEATH');
    assert.equal(ctx.mapName, 'de_mirage');
    assert.equal(ctx.utilityImpactTier, 'tactical_denial');
    assert.equal(ctx.nearbyEvents.length, 2);
    assert.equal(ctx.nearbyEvents[0].side, 'CT');
    assert.equal(ctx.locale, 'en');
  });

  // 3. All 9 allowed source pages accepted; unknown falls back safely
  check('Supports all defined source_page entries and rejects unknown ones safely', () => {
    for (const sp of COACH_SCENE_SOURCE_PAGES) {
      const ctx = sanitizeCoachSceneContext({ source_page: sp });
      assert.ok(ctx && ctx.source_page === sp, `failed source_page=${sp}`);
    }
    const fallback = sanitizeCoachSceneContext({ source_page: 'evil_page', matchId: 'm1' }, { defaultSourcePage: 'dashboard' });
    assert.equal(fallback.source_page, 'dashboard');
  });

  // 4. Null-safety: empty / missing numeric fields stay null (never 0)
  check('Keeps missing numeric fields null and rejects empty/non-object input', () => {
    assert.equal(sanitizeCoachSceneContext(null), null);
    assert.equal(sanitizeCoachSceneContext([]), null);
    assert.equal(sanitizeCoachSceneContext({}), null);
    const minimal = sanitizeCoachSceneContext({ matchId: 'm_only', locale: 'fa' });
    assert.equal(minimal.roundNumber, null);
    assert.equal(minimal.tick, null);
    assert.equal(minimal.sec, null);
    assert.equal(minimal.utilityImpactTier, null);
    assert.equal(minimal.nearbyEvents.length, 0);
  });

  // 5. Security: anti-Prototype-Pollution, control-char/XSS stripping, max nearbyEvents cap
  check('Blocks Prototype Pollution, strips control/HTML chars, and caps nearbyEvents', () => {
    const poisoned = JSON.parse('{"__proto__":{"polluted":true},"matchId":"m1"}');
    assert.equal(sanitizeCoachSceneContext(poisoned), null);

    const messy = sanitizeCoachSceneContext({
      source_page: 'match_mistakes',
      matchId: 'm<script>1',
      callout: 'Mid\u0000<img src=x>Window',
      utilityImpactTier: 'fake_tier',
      nearbyEvents: Array.from({ length: 20 }, (_, i) => ({
        event_id: `ev_${i}`,
        type: 'kill',
        tick: i * 100,
      })),
    });
    assert.ok(!messy.callout.includes('<') && !messy.callout.includes('>'));
    assert.ok(!messy.matchId.includes('<'));
    assert.equal(messy.utilityImpactTier, null);
    assert.equal(messy.nearbyEvents.length, MAX_NEARBY_EVENTS);
  });

  // 6. mergeCoachSceneContexts merges base + override cleanly
  check('mergeCoachSceneContexts combines page base with moment override', () => {
    const base = { source_page: 'match_detail', matchId: 'm99', mapName: 'de_inferno', locale: 'fa' };
    const merged = mergeCoachSceneContexts(base, {
      source_page: 'replay_2d',
      roundNumber: 12,
      tick: 9120,
      callout: 'Banana',
      criticalMomentId: 'cm_12',
    });
    assert.equal(merged.matchId, 'm99');
    assert.equal(merged.mapName, 'de_inferno');
    assert.equal(merged.source_page, 'replay_2d');
    assert.equal(merged.roundNumber, 12);
    assert.equal(merged.tick, 9120);
    assert.equal(merged.callout, 'Banana');
    assert.ok(isValidCoachSceneContext(merged));
  });

  // 7. PWA precache & SW version bump check
  check('public/sw.js precaches /js/core/coach-scene-context.js at >= v155', () => {
    const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    assert.ok(swSrc.includes("'/js/core/coach-scene-context.js'"), 'missing CORE_ASSETS entry');
    const m = /CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/.exec(swSrc);
    assert.ok(m && Number(m[1]) >= 155, `expected CACHE_NAME >= v155, got ${m?.[0] || 'none'}`);
  });

  if (!quiet) {
    console.log(`\nRESULT: ${failed === 0 ? 'PASSED' : 'FAILED'} (${passed} passed, ${failed} failed)`);
  }
  return { passed, failed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const { failed } = runCoachSceneContextTests();
  if (failed > 0) process.exit(1);
}
