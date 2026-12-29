#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.1.2 Bounds & Cap Parity Test
 *
 * Verifies exact synchronization across:
 *   - demo-extractor/strat_schema_v2.mjs (STRAT_LIMITS)
 *   - server/services/ai-tools/registry.js (STRAT_DOCUMENT_LIMITS, STRAT_CANVAS_MIN/MAX, MAX_STRAT_ELEMENTS)
 *   - server/services/sheets-store/strats.js (CLUB_STRAT_CANVAS_MIN/MAX, CLUB_STRAT_MAX_BYTES/ITEMS/ARROW_POINTS)
 *   - public/js/components/strat-board.js (STRAT_LIMITS, validateStratCoordinate, validateStratImportPayload)
 *   - public/js/core/drive/drive-index.js (150 KB & prototype-key guard presence)
 *   - public/sw.js (>= v163)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRAT_LIMITS as SCHEMA_LIMITS } from '../strat_schema_v2.mjs';
import {
  MAX_STRAT_ELEMENTS,
  STRAT_CANVAS_MAX,
  STRAT_CANVAS_MIN,
  STRAT_DOCUMENT_LIMITS,
  validateCoachToolCall,
} from '../../server/services/ai-tools/registry.js';
import {
  CLUB_STRAT_CANVAS_MAX,
  CLUB_STRAT_CANVAS_MIN,
  CLUB_STRAT_MAX_ARROW_POINTS,
  CLUB_STRAT_MAX_BYTES,
  CLUB_STRAT_MAX_ITEMS,
  normalizeClubStratPayload,
} from '../../server/services/sheets-store/strats.js';
import {
  STRAT_CANVAS_MAX as CLIENT_CANVAS_MAX,
  STRAT_CANVAS_MIN as CLIENT_CANVAS_MIN,
  STRAT_LIMITS as CLIENT_LIMITS,
  hasForbiddenStratKey,
  validateStratCoordinate,
  validateStratImportPayload,
} from '../../public/js/components/strat-board.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

export function runStratBoundsParityTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Strat Bounds & Cap Parity Test (5.1.2) ===');

  // 1. Exact numeric parity across schema, AI registry, club store, and client board
  assert.equal(STRAT_CANVAS_MIN, 0);
  assert.equal(STRAT_CANVAS_MAX, 1024);
  assert.equal(CLIENT_CANVAS_MIN, STRAT_CANVAS_MIN);
  assert.equal(CLIENT_CANVAS_MAX, STRAT_CANVAS_MAX);
  assert.equal(CLUB_STRAT_CANVAS_MIN, STRAT_CANVAS_MIN);
  assert.equal(CLUB_STRAT_CANVAS_MAX, STRAT_CANVAS_MAX);
  assert.equal(CLUB_STRAT_MAX_BYTES, SCHEMA_LIMITS.maxBytes);
  assert.equal(CLUB_STRAT_MAX_ITEMS, SCHEMA_LIMITS.maxSuggestedItems);
  assert.equal(CLUB_STRAT_MAX_ARROW_POINTS, SCHEMA_LIMITS.maxArrowPoints);
  assert.equal(CLIENT_LIMITS.maxAiElements, MAX_STRAT_ELEMENTS);
  assert.equal(STRAT_DOCUMENT_LIMITS.maxAiElements, MAX_STRAT_ELEMENTS);

  for (const key of Object.keys(SCHEMA_LIMITS)) {
    assert.equal(
      STRAT_DOCUMENT_LIMITS[key] ?? SCHEMA_LIMITS[key],
      SCHEMA_LIMITS[key],
      `registry STRAT_DOCUMENT_LIMITS.${key} mismatch`
    );
    assert.equal(
      CLIENT_LIMITS[key] ?? SCHEMA_LIMITS[key],
      SCHEMA_LIMITS[key],
      `strat-board STRAT_LIMITS.${key} mismatch`
    );
  }
  assert.equal(STRAT_DOCUMENT_LIMITS.maxBytes, CLIENT_LIMITS.maxBytes);
  assert.equal(STRAT_DOCUMENT_LIMITS.maxTotalElements, CLIENT_LIMITS.maxTotalElements);
  assert.equal(STRAT_DOCUMENT_LIMITS.maxActualItems, CLIENT_LIMITS.maxActualItems);
  assert.equal(STRAT_DOCUMENT_LIMITS.maxSuggestedItems, CLIENT_LIMITS.maxSuggestedItems);
  assert.equal(STRAT_DOCUMENT_LIMITS.maxUtilityVectors, CLIENT_LIMITS.maxUtilityVectors);
  assert.equal(STRAT_DOCUMENT_LIMITS.maxSightlines, CLIENT_LIMITS.maxSightlines);
  assert.equal(STRAT_DOCUMENT_LIMITS.maxTimingMarkers, CLIENT_LIMITS.maxTimingMarkers);
  assert.equal(STRAT_DOCUMENT_LIMITS.maxArrowPoints, CLIENT_LIMITS.maxArrowPoints);
  pass('Exact bounds & cap parity across schema, AI registry, club store & client strat-board');

  // 2. Boundary coordinate acceptance (0 and 1024 exact) and strict out-of-range rejection (never clamped)
  assert.equal(validateStratCoordinate(0, 'x').ok, true);
  assert.equal(validateStratCoordinate(1024, 'x').ok, true);
  assert.equal(validateStratCoordinate(512.5, 'y').ok, true);
  for (const bad of [-0.1, -1, 1024.1, 2000, NaN, Infinity, -Infinity, '512', null, undefined]) {
    assert.equal(validateStratCoordinate(bad, 'x').ok, false, `Expected rejection for coord ${String(bad)}`);
  }

  const aiBoundaryOk = validateCoachToolCall({
    name: 'draw_strat_diagram',
    arguments: {
      mapSlug: 'mirage',
      side: 'T',
      title: 'Boundary Check',
      elements: [{ type: 'smoke', x: 0, y: 1024 }],
      beforeElements: [{ type: 'player', x: 1024, y: 0 }],
    },
  });
  assert.equal(aiBoundaryOk.ok, true);

  const aiOutOfBounds = validateCoachToolCall({
    name: 'draw_strat_diagram',
    arguments: {
      mapSlug: 'mirage',
      side: 'T',
      title: 'Bad Coords',
      elements: [{ type: 'smoke', x: 1025, y: 200 }],
    },
  });
  assert.equal(aiOutOfBounds.ok, false);
  assert.equal(aiOutOfBounds.errorCode, 'INVALID_COORDINATE');

  const aiTooMany = validateCoachToolCall({
    name: 'draw_strat_diagram',
    arguments: {
      mapSlug: 'mirage',
      side: 'T',
      title: 'Too Many',
      elements: Array.from({ length: MAX_STRAT_ELEMENTS + 1 }, () => ({ type: 'smoke', x: 100, y: 100 })),
    },
  });
  assert.equal(aiTooMany.ok, false);
  assert.equal(aiTooMany.errorCode, 'INVALID_ELEMENTS_COUNT');
  pass('Exact [0..1024] boundary acceptance and strict rejection in AI registry & coordinate helper');

  // 3. Client JSON import strict validator (v1 + v2 + caps + size + prototype pollution)
  assert.equal(
    validateStratImportPayload({
      schemaVersion: 1,
      items: [
        { id: 's1', kind: 'smoke', x: 0, y: 1024, level: 'upper' },
        { id: 'a1', kind: 'arrow', points: [{ x: 10, y: 20 }, { x: 1000, y: 900 }], color: '#c8f36b', level: 'upper' },
      ],
      beforeItems: [{ id: 'b1', kind: 'token', label: 'T1', side: 'T', x: 50, y: 60, level: 'upper' }],
    }, 512).ok,
    true
  );
  assert.equal(
    validateStratImportPayload({
      schema_version: '2.0.0',
      layers: {
        actual: [{ id: 'a', kind: 'token', label: 'CT1', side: 'CT', x: 0, y: 0, level: 'upper' }],
        suggested: [{ id: 'b', kind: 'bomb', x: 1024, y: 1024, level: 'upper' }],
        utility: [{ id: 'u', kind: 'utility_vector', grenade: 'smoke', origin: { x: 0, y: 0 }, landing: { x: 500, y: 500 }, radius: 28, level: 'upper' }],
        sightlines: [{ id: 's', kind: 'sightline_cone', position: { x: 400, y: 400 }, angle_deg: 45, fov_deg: 30, length_px: 120, opacity: 0.3, level: 'upper' }],
        timing: [{ id: 't', kind: 'timing_marker', phase: 'phase_2', offset_sec: 3, position: { x: 512, y: 512 }, level: 'upper', label: '+3s' }],
      },
    }, 1024).ok,
    true
  );

  assert.equal(validateStratImportPayload({ items: [] }, CLIENT_LIMITS.maxBytes + 1).errorCode, 'PAYLOAD_TOO_LARGE');
  assert.equal(validateStratImportPayload({ items: [{ kind: 'smoke', x: -1, y: 100 }] }, 100).errorCode, 'INVALID_COORDINATE');
  assert.equal(validateStratImportPayload({ items: [{ kind: 'smoke', x: 100, y: 1025 }] }, 100).errorCode, 'INVALID_COORDINATE');
  assert.equal(validateStratImportPayload({ items: [{ kind: 'arrow', points: [{ x: 10, y: 10 }, { x: 1050, y: 10 }] }] }, 100).errorCode, 'INVALID_COORDINATE');
  assert.equal(
    validateStratImportPayload({
      items: Array.from({ length: CLIENT_LIMITS.maxSuggestedItems + 1 }, () => ({ kind: 'smoke', x: 100, y: 100 })),
    }, 100).errorCode,
    'TOO_MANY_ITEMS'
  );
  assert.equal(
    validateStratImportPayload({
      items: [{ kind: 'arrow', points: Array.from({ length: CLIENT_LIMITS.maxArrowPoints + 1 }, () => ({ x: 50, y: 50 })) }],
    }, 100).errorCode,
    'INVALID_ARROW_POINTS'
  );
  assert.equal(
    validateStratImportPayload({
      schema_version: '2.0.0',
      layers: { utility: [{ origin: { x: -5, y: 100 }, landing: { x: 200, y: 200 } }] },
    }, 100).errorCode,
    'INVALID_COORDINATE'
  );
  assert.equal(
    validateStratImportPayload({
      schema_version: '2.0.0',
      layers: { sightlines: Array.from({ length: CLIENT_LIMITS.maxSightlines + 1 }, () => ({ position: { x: 10, y: 10 } })) },
    }, 100).errorCode,
    'TOO_MANY_ITEMS'
  );
  assert.equal(
    validateStratImportPayload({
      items: [{ kind: 'orbital_laser', x: 10, y: 10 }],
    }, 100).errorCode,
    'INVALID_ELEMENT_TYPE'
  );

  const protoPayload = JSON.parse('{"items":[],"__proto__":{"polluted":true}}');
  assert.equal(hasForbiddenStratKey(protoPayload), true);
  assert.equal(validateStratImportPayload(protoPayload, 64).errorCode, 'FORBIDDEN_KEY');
  assert.equal(({}).polluted, undefined);
  pass('Client validateStratImportPayload strictly rejects size/bounds/caps/type/prototype-pollution');

  // 4. Club server store strict rejection (no silent clamping on tampered writes)
  const validClub = normalizeClubStratPayload(
    { slug: 'mirage', side: 'T', title: 'Valid Edge', items: [{ kind: 'smoke', x: 0, y: 1024 }] },
    { authorPlayerId: 'p1', authorName: 'Cap' },
    { locale: 'en' }
  );
  assert.equal(validClub.items.length, 1);

  assert.throws(
    () => normalizeClubStratPayload({ slug: 'mirage', side: 'T', title: 'Bad', items: [{ kind: 'smoke', x: 1200, y: 500 }] }, {}, { locale: 'en' }),
    /0\.\.1024/
  );
  assert.throws(
    () => normalizeClubStratPayload({ slug: 'mirage', side: 'T', title: 'Bad', items: [{ kind: 'arrow', points: [{ x: -2, y: 10 }, { x: 50, y: 50 }] }] }, {}, { locale: 'en' }),
    /0\.\.1024/
  );
  assert.throws(
    () => normalizeClubStratPayload({
      slug: 'mirage',
      side: 'T',
      title: 'TooMany',
      items: Array.from({ length: CLUB_STRAT_MAX_ITEMS + 1 }, () => ({ kind: 'smoke', x: 50, y: 50 })),
    }, {}, { locale: 'en' }),
    /maximum limit/
  );
  assert.throws(
    () => normalizeClubStratPayload(JSON.parse('{"slug":"mirage","side":"T","items":[],"__proto__":{"x":1}}'), {}, { locale: 'en' }),
    /forbidden/
  );
  pass('Club server store rejects out-of-bounds coords, item overflows & prototype keys with HTTP 400');

  // 5. Drive guard, i18n keys & SW bump check
  const driveSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-index.js'), 'utf8');
  assert.ok(driveSrc.includes('hasForbiddenStratPrototypeKey') && driveSrc.includes('STRAT_MAX_BYTES = 150 * 1024'));
  const boardSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/strat-board.js'), 'utf8');
  assert.ok(boardSrc.includes('validateStratImportPayload(parsed, byteLen)'));
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number((swSrc.match(/cs2-lobby-pwa-v(\d+)/) || [])[1] || 0);
  assert.ok(swVer >= 163, `Expected SW >= v163, got v${swVer}`);
  pass('Drive guard, client import wiring & SW >= v163 verified', `v${swVer}`);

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
    runStratBoundsParityTests();
  } catch (err) {
    console.error('strat_bounds_parity_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
