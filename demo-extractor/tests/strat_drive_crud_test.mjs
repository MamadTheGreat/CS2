#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.4.2
 * Personal Google Drive strats.json Full CRUD Management Test
 *
 * Verifies:
 *   1. normalizePersonalStratRecord preserves full strat.schema.v2 payload (all 5 layers,
 *      source_context, compare_mode, layer_visibility, linked_todo_id, tags, phase/offset_sec,
 *      is_coach_draft), upgrades legacy v1 records cleanly, forces scope='solo' & strips club
 *      author leakage, strips HTML angle brackets, and preserves Nuke lower / Mirage upper parity.
 *   2. renameDriveStrat rejects unauthenticated sessions (no silent bypass) and validates empty
 *      titles / missing IDs; drive-index.js stamps schemaVersion: 2, keeps prototype-pollution
 *      & 150 KB guards, and never touches localStorage/sessionStorage.
 *   3. drive.js barrel re-exports renameDriveStrat; lineups.js wires full save/update/save-as-new/
 *      list/search/map-filter/refresh/inline-rename/two-step-delete flow with skipBoardCaptureOnce,
 *      focus preservation, clean listener teardown, and zero window.alert/confirm/prompt/open.
 *   4. lineups.css logical RTL/LTR styles, symmetric fa/en i18n keys (zero Persian in en), and
 *      sw.js bumped to >= v172.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizePersonalStratRecord,
  renameDriveStrat,
} from '../../public/js/core/drive/drive-index.js';
import * as driveBarrel from '../../public/js/core/drive.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function runTest(name, fn, results) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      results.push({ name, status: 'PASS' });
    })
    .catch((err) => {
      results.push({ name, status: 'FAIL', error: err?.stack || err?.message || String(err) });
      throw err;
    });
}

export async function runStratDriveCrudTests({ quiet = false } = {}) {
  const results = [];

  // Test 1: normalizePersonalStratRecord v2 round-trip, v1 upgrade, solo isolation & multi-level parity
  await runTest(
    'normalizePersonalStratRecord preserves full v2 layers, upgrades v1, isolates solo & respects Nuke lower',
    () => {
      const fullV2 = normalizePersonalStratRecord({
        id: 'strat_v2_test_01',
        slug: 'de_nuke',
        side: 'T',
        level: 'lower',
        title: '<b>B Lower</b> Default Execute',
        notes: '<script>x</script>Watch ramp timing',
        author: 'ClubCaptainLeak',
        scope: 'club',
        compare_mode: 'overlay',
        is_coach_draft: true,
        linked_todo_id: 'todo_nuke_01',
        tags: ['nuke', 'execute', 'lower'],
        source_context: {
          source_page: 'replay_2d',
          matchId: 'match_123',
          roundNumber: 8,
          tick: 41200,
        },
        beforeItems: [
          { id: 'act_1', kind: 'token', label: 'T1', x: 300, y: 400, level: 'lower' },
        ],
        items: [
          { id: 'sug_1', kind: 'arrow', points: [{ x: 300, y: 400 }, { x: 480, y: 520 }], level: 'lower', phase: 'phase_2', offset_sec: 1.5 },
          { id: 'sug_2', kind: 'token', label: 'T2', x: 450, y: 490, level: 'lower' },
        ],
        utilityItems: [
          { id: 'ut_1', kind: 'utility_vector', grenade: 'smoke', origin: { x: 320, y: 410 }, landing: { x: 500, y: 510 }, level: 'lower', phase: 'phase_1', offset_sec: 2.0 },
        ],
        sightlineItems: [
          { id: 'sl_1', kind: 'sightline_cone', position: { x: 400, y: 400 }, angle_deg: 25, fov_deg: 40, length_px: 160, level: 'lower' },
        ],
        timingItems: [
          { id: 'tm_1', kind: 'timing_marker', position: { x: 520, y: 520 }, level: 'lower', phase: 'phase_2', label: 'Go', offset_sec: 3.0 },
        ],
        layer_visibility: { actual: true, suggested: true, utility: true, sightlines: false, timing: true },
      });

      assert.equal(fullV2.schema_version, '2.0.0');
      assert.equal(fullV2.version, 2);
      assert.equal(fullV2.scope, 'solo');
      assert.equal(fullV2.source, 'personal');
      assert.equal(fullV2.author, undefined, 'Must strip club author in solo Drive strats');
      assert.equal(fullV2.slug, 'nuke');
      assert.equal(fullV2.map, 'de_nuke');
      assert.equal(fullV2.level, 'lower');
      assert.ok(!fullV2.title.includes('<') && !fullV2.title.includes('>'), 'Must strip HTML angle brackets in title');
      assert.ok(!fullV2.notes.includes('<') && !fullV2.notes.includes('>'), 'Must strip HTML angle brackets in notes');
      assert.equal(fullV2.compare_mode, 'overlay');
      assert.equal(fullV2.compareMode, 'overlay');
      assert.equal(fullV2.is_coach_draft, true);
      assert.equal(fullV2.isCoachDraft, true);
      assert.equal(fullV2.linked_todo_id, 'todo_nuke_01');
      assert.deepEqual(fullV2.tags, ['nuke', 'execute', 'lower']);
      assert.equal(fullV2.source_context?.source_page, 'replay_2d');
      assert.equal(fullV2.source_context?.matchId, 'match_123');
      assert.equal(fullV2.source_context?.roundNumber, 8);
      assert.equal(fullV2.source_context?.tick, 41200);
      assert.equal(fullV2.layers.actual.length, 1);
      assert.equal(fullV2.beforeItems.length, 1);
      assert.equal(fullV2.layers.suggested.length, 2);
      assert.equal(fullV2.items.length, 2);
      assert.equal(fullV2.layers.utility.length, 1);
      assert.equal(fullV2.utilityItems.length, 1);
      assert.equal(fullV2.layers.sightlines.length, 1);
      assert.equal(fullV2.sightlineItems.length, 1);
      assert.equal(fullV2.layers.timing.length, 1);
      assert.equal(fullV2.timingItems.length, 1);
      assert.equal(fullV2.layer_visibility?.sightlines, false);
      assert.equal(fullV2.layers.suggested[0].level, 'lower');

      // Legacy v1 upgrade + Mirage upper default
      const legacyV1 = normalizePersonalStratRecord({
        id: 'strat_v1_legacy',
        slug: 'mirage',
        side: 'CT',
        title: 'Old A Setup',
        items: [
          { id: 'old_1', kind: 'token', label: 'CT1', x: 600, y: 300 },
          { id: 'old_2', kind: 'smoke', x: 520, y: 410 },
        ],
        notes: 'Classic hold',
      });
      assert.equal(legacyV1.schema_version, '2.0.0');
      assert.equal(legacyV1.level, 'upper');
      assert.equal(legacyV1.scope, 'solo');
      assert.equal(legacyV1.items.length, 2);
      assert.equal(legacyV1.layers.suggested.length, 2);
      assert.equal(legacyV1.layers.actual.length, 0);
      assert.equal(legacyV1.beforeItems, undefined);
      assert.equal(legacyV1.notes, 'Classic hold');
    },
    results
  );

  // Test 2: renameDriveStrat auth guard, barrel export & drive-index.js security invariants
  await runTest(
    'renameDriveStrat exported in barrel, enforces session guard, and drive-index.js stays RAM-only v2',
    async () => {
      assert.equal(typeof renameDriveStrat, 'function');
      assert.equal(driveBarrel.renameDriveStrat, renameDriveStrat, 'drive.js barrel must re-export renameDriveStrat');

      let threw = false;
      try {
        await renameDriveStrat('strat_any', 'New Name', { interactiveAuth: false });
      } catch (err) {
        threw = true;
        assert.ok(
          String(err?.code || err?.message || '').length > 0,
          'Unauthenticated rename must reject loudly'
        );
      }
      assert.equal(threw, true, 'renameDriveStrat must throw without an active player session');

      const driveIdxSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-index.js'), 'utf8');
      assert.ok(driveIdxSrc.includes('schemaVersion: 2'), 'drive-index.js must stamp schemaVersion: 2 for strats.json');
      assert.ok(driveIdxSrc.includes('STRAT_MAX_BYTES = 150 * 1024'), 'Must retain 150 KB strat payload limit');
      assert.ok(driveIdxSrc.includes('hasForbiddenStratPrototypeKey'), 'Must retain prototype-pollution guard');
      assert.ok(driveIdxSrc.includes("err.code = 'INVALID_STRAT_TITLE'"), 'Must validate non-empty rename title');
      assert.ok(driveIdxSrc.includes("err.code = 'STRAT_NOT_FOUND'"), 'Must reject renaming missing strat ID');
      assert.ok(!/\blocalStorage\b|\bsessionStorage\b/.test(driveIdxSrc), 'drive-index.js must never touch browser storage');

      const driveAuthSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-auth.js'), 'utf8');
      assert.ok(!/sessionStorage\.setItem/.test(driveAuthSrc), 'drive-auth.js must never write to sessionStorage');
      assert.ok(!/localStorage\.setItem\([^)]*(?:token|strat|secret)/i.test(driveAuthSrc), 'drive-auth.js must never store tokens/strats in localStorage');
      assert.ok(driveAuthSrc.includes('DRIVE_USER_HINT_PREFIX'), 'drive-auth.js stores only non-secret login hint metadata');
    },
    results
  );

  // Test 3: lineups.js CRUD wiring, escaping, focus preservation & listener cleanup
  await runTest(
    'lineups.js wires rename, search, map filter, refresh, v2 badges, delete confirm & clean teardown',
    () => {
      const src = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/lineups.js'), 'utf8');
      assert.ok(src.includes('renameDriveStrat'), 'lineups.js must import/call renameDriveStrat');
      assert.ok(src.includes('data-board-action="refresh-strats"'), 'Missing Drive refresh button');
      assert.ok(src.includes('data-board-strat-search'), 'Missing saved strat search input');
      assert.ok(src.includes('data-board-strat-map-filter'), 'Missing saved strat map filter select');
      assert.ok(src.includes('data-board-rename-strat='), 'Missing inline rename trigger button');
      assert.ok(src.includes('data-board-rename-form='), 'Missing inline rename form');
      assert.ok(src.includes('data-board-rename-input'), 'Missing inline rename text input');
      assert.ok(src.includes('data-board-cancel-rename'), 'Missing inline rename cancel button');
      assert.ok(src.includes('data-board-confirm-del='), 'Must preserve two-step confirm delete');
      assert.ok(src.includes('skipBoardCaptureOnce'), 'Must guard savedBoardDoc overwrite during external updates');
      assert.ok(src.includes("container.addEventListener('change', onChange)"), 'Must register change listener');
      assert.ok(src.includes("container.removeEventListener('change', onChange)"), 'Must remove change listener on unmount');
      assert.ok(src.includes("container.addEventListener('submit', onSubmit)"), 'Must register submit listener');
      assert.ok(src.includes("container.removeEventListener('submit', onSubmit)"), 'Must remove submit listener on unmount');
      assert.ok(src.includes("ev.key === 'Escape' && localState.renamingStratId"), 'Must cancel rename on Escape');
      assert.ok(src.includes('badgeBeforeAfter') && src.includes('badgeV2Layers'), 'Must display v2 layer badges');
      assert.ok(!/window\.(alert|confirm|prompt|open)\s*\(/.test(src), 'Must not use blocking browser dialogs');
      assert.ok(!/\blocalStorage\b|\bsessionStorage\b/.test(src), 'lineups.js must not persist Drive strats in browser storage');
    },
    results
  );

  // Test 4: CSS logical RTL/LTR rules, symmetric fa/en i18n keys (no Persian in en) & SW >= v172
  await runTest(
    'lineups.css, symmetric fa/en i18n keys, and Service Worker >= v172',
    () => {
      const css = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
      for (const cls of [
        '.sb-saved-filter-bar',
        '.sb-saved-filter-search',
        '.sb-saved-filter-select',
        '.sb-saved-pill__actions',
        '.sb-saved-pill__edit',
        '.sb-saved-pill__badge',
        '.sb-saved-pill__rename-form',
        '.sb-saved-pill__rename-input',
      ]) {
        assert.ok(css.includes(cls), `lineups.css missing selector ${cls}`);
      }
      assert.ok(css.includes('padding-inline:'), 'lineups.css should use logical RTL/LTR padding-inline');

      const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
      const enIdx = i18nSrc.indexOf("    stratBoard: {\n      titleAria: 'Strategy title',");
      assert.ok(enIdx > 0, 'Could not locate en stratBoard marker in i18n.js');
      const faSlice = i18nSrc.slice(0, enIdx);
      const enSlice = i18nSrc.slice(enIdx - 2000);
      const keys = [
        'refreshStratsBtn',
        'refreshingStratsBtn',
        'stratSearchPlaceholder',
        'stratSearchAria',
        'stratMapFilterAria',
        'stratMapFilterAll',
        'renamePersonalStratAria',
        'renameBtn',
        'renameSaveBtn',
        'renameInputAria',
        'noFilteredStratsHint',
        'toastStratRenamed',
        'toastStratRenameErr',
        'toastStratTitleEmpty',
        'toastStratsRefreshed',
        'badgeBeforeAfter',
        'badgeV2Layers',
      ];
      for (const k of keys) {
        const re = new RegExp(`\\b${k}:\\s*'([^']*)'`);
        assert.ok(re.test(faSlice), `Missing fa lineups.${k}`);
        const enMatch = enSlice.match(re);
        assert.ok(enMatch, `Missing en lineups.${k}`);
        assert.ok(!/[\u0600-\u06FF]/.test(enMatch[1]), `Persian characters leaked into en lineups.${k}: ${enMatch[1]}`);
      }

      const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
      const swMatch = swSrc.match(/CACHE_NAME\s*=\s*'cs2-lobby-pwa-v(\d+)'/);
      assert.ok(swMatch && Number(swMatch[1]) >= 172, `Expected sw.js CACHE_NAME >= v172, got ${swMatch?.[0]}`);
    },
    results
  );

  const passed = results.filter((r) => r.status === 'PASS').length;
  const total = results.length;
  if (!quiet) {
    for (const r of results) {
      console.log(`  [${r.status}] ${r.name}`);
    }
    console.log(`\nstrat_drive_crud_test: ${passed}/${total} PASS`);
  }
  return { passed, total, results };
}

const isDirectCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectCli) {
  runStratDriveCrudTests()
    .then((summary) => {
      if (summary.passed !== summary.total) process.exit(1);
    })
    .catch((err) => {
      console.error('strat_drive_crud_test FAILED:', err?.stack || err?.message || err);
      process.exit(1);
    });
}
