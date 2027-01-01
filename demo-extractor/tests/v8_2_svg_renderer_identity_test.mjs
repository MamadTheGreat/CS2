#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.14: SVG Renderer Identity, Role Glyphs, FOV & Lock Badge Test
 * (/demo-extractor/tests/v8_2_svg_renderer_identity_test.mjs)
 *
 * Verifies in both `isBefore` and `isAfter` (overlay/before/after compare modes):
 *   1. Distinct CT (`#0ea5e9`) and T (`#f59e0b`) team colors on token bodies & FOV cones.
 *   2. Concise role glyphs inside token circles (`✕` victim, `⌖` + reticle crosshair killer,
 *      `TR` trade_candidate, `★` focus) without `T1`/`CT1` overriding role glyphs.
 *   3. Real player `display_name` pill (`.cs2-sb-token-name`) below circles, truncated safely at 15 chars,
 *      never echoing `T1`/`CT1` as primary name badge when absent or placeholder.
 *   4. Real `FOV` sector cone (`.cs2-sb-token-fov`) + directional yaw pointer (`.cs2-sb-token-yaw`)
 *      from `yaw_deg` in both Before and After.
 *   5. Vector SVG padlock badge (`.cs2-sb-lock-badge` / `data-sb-locked="1"`) on locked opponents
 *      and locked active utility in After, while unlocked delta allies have no lock badge.
 *   6. XSS neutralization via `esc()`, legacy v1 `T1`/`CT1` backwards compatibility without
 *      `.cs2-sb-token-name`, and club role badge offset when `display_name` pill is present.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

export async function runV82SvgRendererIdentityTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  let passed = 0;
  const pass = (name, detail = '') => {
    passed += 1;
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v8.2 — SVG Renderer Identity Test (8.2.14) ===');

  const stratBoardMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/strat-board.js')).href);
  const {
    renderStratBoardSvgMarkup,
    resolveTokenRoleVisualMeta,
    resolveTokenDisplayNameText,
    isStratItemLockedInAfter,
  } = stratBoardMod;

  // --------------------------------------------------------------------------
  // 1. Helper unit assertions (role glyph, name truncation, lock detection)
  // --------------------------------------------------------------------------
  assert.equal(resolveTokenRoleVisualMeta({ role_tag: 'victim', label: 'T1' }).glyph, '✕');
  assert.equal(resolveTokenRoleVisualMeta({ role_tag: 'killer', label: 'CT1' }).glyph, '⌖');
  assert.equal(resolveTokenRoleVisualMeta({ role_tag: 'killer' }).isReticle, true);
  assert.equal(resolveTokenRoleVisualMeta({ role_tag: 'trade_candidate', label: 'T2' }).glyph, 'TR');
  assert.equal(resolveTokenRoleVisualMeta({ role_tag: 'focus' }).glyph, '★');
  assert.equal(resolveTokenRoleVisualMeta({ label: 'T1' }).glyph, 'T1');

  assert.equal(resolveTokenDisplayNameText({ display_name: 'Cpt.Benny14' }), 'Cpt.Benny14');
  assert.equal(resolveTokenDisplayNameText({ display_name: 'T1' }), '');
  assert.equal(resolveTokenDisplayNameText({ display_name: 'CT3' }), '');
  const truncated = resolveTokenDisplayNameText({ display_name: 'VeryLongCS2PlayerName' }, 15);
  assert.ok(truncated.endsWith('…') && truncated.length <= 15, `expected truncated <=15, got ${truncated}`);

  assert.equal(
    isStratItemLockedInAfter({ kind: 'token', side: 'CT', role_tag: 'killer', locked: true, patch_source: 'frozen_before' }, 'T'),
    true
  );
  assert.equal(
    isStratItemLockedInAfter({ kind: 'smoke', patch_source: 'frozen_before' }, 'T'),
    true
  );
  assert.equal(
    isStratItemLockedInAfter({ kind: 'token', side: 'T', role_tag: 'trade_candidate', locked: false, patch_source: 'ai_delta_patch' }, 'T'),
    false
  );
  pass('1. Helper functions resolve role glyphs, real-name truncation & After lock status');

  // --------------------------------------------------------------------------
  // 2. Render Nuke R6 Before & After SVG layers with real player identities
  // --------------------------------------------------------------------------
  const nukeR6Doc = {
    schemaVersion: 2,
    map: 'de_nuke',
    slug: 'nuke',
    level: 'upper',
    side: 'T',
    title: 'Nuke R6 Yard Trade Correction',
    compareMode: 'overlay',
    beforeItems: [
      {
        id: 'bef_benny',
        kind: 'token',
        side: 'T',
        label: 'T1',
        display_name: 'Cpt.Benny14',
        role_tag: 'victim',
        x: 472,
        y: 504,
        yaw_deg: 18,
        patch_source: 'frozen_before',
      },
      {
        id: 'bef_shurd',
        kind: 'token',
        side: 'CT',
        label: 'CT1',
        display_name: 'shurdaslakt',
        role_tag: 'killer',
        x: 618,
        y: 446,
        yaw_deg: -145,
        patch_source: 'frozen_before',
        locked: true,
      },
      {
        id: 'bef_trader',
        kind: 'token',
        side: 'T',
        label: 'T2',
        display_name: 'NearMate',
        role_tag: 'trade_candidate',
        x: 412,
        y: 558,
        yaw_deg: 32,
        patch_source: 'frozen_before',
      },
      {
        id: 'bef_smoke',
        kind: 'smoke',
        x: 560,
        y: 470,
        radius: 28,
        patch_source: 'frozen_before',
        locked: true,
      },
    ],
    items: [
      {
        id: 'aft_benny',
        kind: 'token',
        side: 'T',
        label: 'T1',
        display_name: 'Cpt.Benny14',
        role_tag: 'victim',
        x: 468,
        y: 498,
        yaw_deg: 24,
        locked: false,
        patch_source: 'ai_delta_patch',
        step_order: 1,
      },
      {
        id: 'aft_shurd',
        kind: 'token',
        side: 'CT',
        label: 'CT1',
        display_name: 'shurdaslakt',
        role_tag: 'killer',
        x: 618,
        y: 446,
        yaw_deg: -145,
        locked: true,
        patch_source: 'frozen_before',
      },
      {
        id: 'aft_trader',
        kind: 'token',
        side: 'T',
        label: 'T2',
        display_name: 'NearMate',
        role_tag: 'trade_candidate',
        x: 446,
        y: 516,
        yaw_deg: 12,
        locked: false,
        patch_source: 'ai_delta_patch',
        step_order: 2,
      },
      {
        id: 'aft_smoke_frozen',
        kind: 'smoke',
        x: 560,
        y: 470,
        radius: 28,
        patch_source: 'frozen_before',
        locked: true,
      },
      {
        id: 'aft_smoke_new',
        kind: 'smoke',
        x: 585,
        y: 452,
        radius: 28,
        patch_source: 'ai_delta_patch',
        locked: false,
        step_order: 1,
      },
    ],
  };

  const svgBefore = renderStratBoardSvgMarkup(nukeR6Doc, { compareMode: 'before' });
  const svgAfter = renderStratBoardSvgMarkup(nukeR6Doc, { compareMode: 'after' });
  const svgOverlay = renderStratBoardSvgMarkup(nukeR6Doc, { compareMode: 'overlay' });

  // Before layer verification
  assert.ok(svgBefore.includes('data-sb-layer="before"'), 'Before SVG must render before layer');
  assert.ok(
    svgBefore.includes('cs2-sb-item cs2-sb-token is-ct is-before" data-sb-item-id="bef_shurd"'),
    'Before CT token must keep exact class order and item id'
  );
  assert.ok(
    svgBefore.includes('#0ea5e9') && svgBefore.includes('#f59e0b') && svgBefore.includes('#fb7185'),
    'Before layer must render CT (#0ea5e9), T (#f59e0b), and Before ring (#fb7185)'
  );
  assert.ok(svgBefore.includes('data-sb-role-glyph="victim"') && svgBefore.includes('>✕</text>'), 'Before victim renders ✕ glyph');
  assert.ok(svgBefore.includes('data-sb-role-glyph="killer"') && svgBefore.includes('>⌖</text>'), 'Before killer renders ⌖ reticle');
  assert.ok(
    svgBefore.includes('data-sb-role-glyph="trade_candidate"') && svgBefore.includes('>TR</text>'),
    'Before trade_candidate renders TR glyph'
  );
  assert.ok(!svgBefore.includes('>T1</text>') && !svgBefore.includes('>CT1</text>'), 'Before must not render T1/CT1 inside role-tagged tokens');
  assert.ok(
    svgBefore.includes('>Cpt.Benny14</text>') && svgBefore.includes('>shurdaslakt</text>') && svgBefore.includes('>NearMate</text>'),
    'Before must display all 3 real player names under circles'
  );
  assert.equal((svgBefore.match(/class="cs2-sb-token-fov"/g) || []).length, 3, 'Before must draw 3 FOV cones');
  assert.equal((svgBefore.match(/class="cs2-sb-token-yaw"/g) || []).length, 3, 'Before must draw 3 yaw pointers');
  assert.ok(!svgBefore.includes('cs2-sb-lock-badge'), 'Before layer should not put After lock badges on tokens');
  pass('2. Before SVG renders team colors, role glyphs, real names & real FOV cones');

  // After layer verification
  assert.ok(svgAfter.includes('data-sb-layer="after"'), 'After SVG must render after layer');
  assert.ok(
    svgAfter.includes('cs2-sb-item cs2-sb-token is-ct is-locked" data-sb-item-id="aft_shurd"') &&
      svgAfter.includes('data-sb-locked="1"'),
    'After locked opponent killer must have is-locked and data-sb-locked="1"'
  );
  assert.ok(
    svgAfter.includes('cs2-sb-item cs2-sb-util is-smoke is-locked" data-sb-item-id="aft_smoke_frozen"'),
    'After frozen active utility must have is-locked'
  );
  assert.ok(
    svgAfter.includes('cs2-sb-item cs2-sb-token is-t" data-sb-item-id="aft_benny"') &&
      svgAfter.includes('cs2-sb-item cs2-sb-token is-t" data-sb-item-id="aft_trader"'),
    'Unlocked delta allies must NOT get is-locked class'
  );
  assert.equal((svgAfter.match(/class="cs2-sb-lock-badge"/g) || []).length, 2, 'Only locked killer + frozen smoke get lock badges');
  assert.equal((svgAfter.match(/class="cs2-sb-token-fov"/g) || []).length, 3, 'After must draw 3 FOV cones');
  assert.ok(
    svgAfter.includes('>Cpt.Benny14</text>') && svgAfter.includes('>shurdaslakt</text>') && svgAfter.includes('>NearMate</text>'),
    'After must display all 3 real player names'
  );
  assert.ok(svgOverlay.includes('data-sb-layer="before"') && svgOverlay.includes('data-sb-layer="after"'), 'Overlay renders both layers');
  pass('3. After SVG renders lock badges on frozen enemy/utility, unlocked allies & FOV cones');

  // --------------------------------------------------------------------------
  // 3. XSS safety, legacy v1 T1/CT1 backwards compatibility & club badge offset
  // --------------------------------------------------------------------------
  const xssDoc = {
    schemaVersion: 2,
    map: 'de_nuke',
    slug: 'nuke',
    level: 'upper',
    side: 'T',
    scope: 'club',
    items: [
      {
        id: 't_xss',
        kind: 'token',
        side: 'T',
        label: 'T1',
        role: 'entry',
        role_tag: 'victim',
        display_name: 'Bad"<img onerror=alert(1)>',
        x: 320,
        y: 360,
        yaw_deg: 0,
      },
      {
        id: 'ct_legacy',
        kind: 'token',
        side: 'CT',
        label: 'CT1',
        x: 680,
        y: 360,
      },
    ],
  };
  const svgMixed = renderStratBoardSvgMarkup(xssDoc, { clubMode: true });
  assert.ok(!svgMixed.includes('<img') && !svgMixed.includes('onerror=alert(1)>'), 'XSS payload in display_name must be stripped/escaped');
  assert.ok(svgMixed.includes('&quot;'), 'Quotes inside SVG text/attrs must be HTML escaped');
  assert.ok(svgMixed.includes('>CT1</text>'), 'Legacy v1 token without role_tag still renders CT1 inside circle');
  assert.equal((svgMixed.match(/class="cs2-sb-token-name"/g) || []).length, 1, 'Legacy CT1 token must not emit empty name pill');
  assert.ok(svgMixed.includes('y="402.0" width="32" height="14"'), 'Club role badge shifts down to y+42 when real name pill is shown');
  pass('4. XSS escaping, legacy v1 T1/CT1 compatibility & club role badge offset verified');

  if (!quiet) console.log(`=== ALL ${passed} TESTS PASSED ===\n`);
  return { passed, failed: 0 };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  runV82SvgRendererIdentityTests()
    .then(({ passed }) => {
      if (passed < 4) process.exit(1);
    })
    .catch((err) => {
      console.error('❌ v8_2_svg_renderer_identity_test failed:', err);
      process.exit(1);
    });
}
