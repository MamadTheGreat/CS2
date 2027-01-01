#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.16: Real Player Names in Execution Steps, 4 Immutable Locks Guide & Unavailable Notice Test
 * (/demo-extractor/tests/v8_2_steps_real_names_test.mjs)
 *
 * Verifies:
 *   1. `extractBoardCoachSteps` resolves real `display_name`, team `side` (CT/T), and `role_tag` (victim, killer, trader, focus)
 *      from tokens (including Before frozen tokens) and replaces generic slot placeholders (`T1`/`CT1`) in step reasons and coaching summaries.
 *   2. `renderStepActorBadgeHtml` renders team badge (`.sb-step-side-chip.is-ct` / `.is-t`), real player name (`.sb-step-actor-name`),
 *      and localized role badge (`.sb-step-actor-role-tag`) in both Persian (`fa`) and English (`en`) without raw `T1`/`CT1` badges.
 *   3. `renderCoachSummarySidebarHtml` renders the 4 Immutable Locks guide (`.sb-coach-locks-guide` / `data-sb-locks-guide`)
 *      with all 4 rule items (gear, utility, opponents, map) whenever coach context or before layers exist.
 *   4. `ai_patch_status === 'unavailable'` displays the notice banner (`.sb-coach-unavailable-banner` / `data-sb-ai-patch-unavailable`)
 *      and status badge (`data-sb-ai-status-badge="unavailable"`) safely escaped.
 *   5. Fullscreen steps panel (`.sb-fs-steps-panel`) and collapsed sidebar steps list render real names with bidirectional highlight links.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

export async function runV82StepsRealNamesTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  let passed = 0;
  const pass = (name, detail = '') => {
    passed += 1;
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v8.2 — Steps Real Names & Locks Guide Test (8.2.16) ===');

  const stratBoardMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/strat-board.js')).href);
  const {
    extractBoardCoachSteps,
    renderStratBoardHtml,
  } = stratBoardMod;

  // --------------------------------------------------------------------------
  // 1. extractBoardCoachSteps resolves real names and replaces slot codes
  // --------------------------------------------------------------------------
  const nukeDoc = {
    schemaVersion: 2,
    map: 'de_nuke',
    slug: 'nuke',
    side: 'T',
    level: 'upper',
    title: 'Nuke R6 Yard Correction',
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
      },
    ],
    items: [
      {
        id: 'arr_benny',
        kind: 'arrow',
        actor_label: 'T1',
        side: 'T',
        step_order: 1,
        points: [{ x: 472, y: 504 }, { x: 468, y: 498 }],
        reason: 'Hold off-angle near Trophy while T2 sets up trade angle',
      },
      {
        id: 'arr_trader',
        kind: 'arrow',
        actor_label: 'T2',
        side: 'T',
        step_order: 2,
        points: [{ x: 412, y: 558 }, { x: 446, y: 516 }],
        reason: 'Swing together with T1 to trade kill on CT1',
      },
    ],
    coaching_summary: {
      problem_summary: 'T1 died isolated to CT1 without trade angle from T2.',
      correction_summary: 'T2 swings with T1 so CT1 cannot escape re-frag.',
      expected_outcome: 'Safe 1-for-1 trade convert.',
      steps: [
        {
          step_order: 1,
          kind: 'move_player',
          actor_id: 'steam:benny',
          actor_label: 'T1',
          display_name: 'Cpt.Benny14',
          role_tag: 'victim',
          side: 'T',
          walkable_path_m: 3.2,
          travel_sec: 1.1,
          callout_anchor: 'Trophy',
          reason: 'Hold off-angle near Trophy while T2 sets up trade angle',
        },
        {
          step_order: 2,
          kind: 'move_player',
          actor_id: 'steam:trader',
          actor_label: 'T2',
          display_name: 'NearMate',
          role_tag: 'trade_candidate',
          side: 'T',
          walkable_path_m: 6.8,
          travel_sec: 1.8,
          callout_anchor: 'Outside',
          reason: 'Swing together with T1 to trade kill on CT1',
        },
      ],
    },
  };

  const steps = extractBoardCoachSteps(nukeDoc);
  assert.equal(steps.length, 2, 'Must extract exactly 2 steps');
  assert.equal(steps[0].displayName, 'Cpt.Benny14', 'Step 1 must have real displayName Cpt.Benny14');
  assert.equal(steps[0].roleTag, 'victim', 'Step 1 must resolve roleTag victim');
  assert.equal(steps[0].side, 'T', 'Step 1 must resolve side T');
  assert.ok(
    steps[0].reason.includes('NearMate'),
    `Step 1 reason must replace T2 with NearMate: "${steps[0].reason}"`
  );
  assert.ok(
    !steps[0].reason.includes('T2'),
    'Step 1 reason must not retain T2 placeholder'
  );

  assert.equal(steps[1].displayName, 'NearMate', 'Step 2 must have real displayName NearMate');
  assert.equal(steps[1].roleTag, 'trade_candidate', 'Step 2 must resolve roleTag trade_candidate');
  assert.ok(
    steps[1].reason.includes('Cpt.Benny14') && steps[1].reason.includes('shurdaslakt'),
    `Step 2 reason must replace T1 and CT1: "${steps[1].reason}"`
  );
  assert.ok(
    !steps[1].reason.includes('T1') && !steps[1].reason.includes('CT1'),
    'Step 2 reason must not retain T1 or CT1 placeholders'
  );
  pass('1. extractBoardCoachSteps resolves real names, role tags & replaces slot placeholders in reasons');

  // --------------------------------------------------------------------------
  // 2. Bilingual HTML rendering of Map Steps in collapsed view
  // --------------------------------------------------------------------------
  const htmlFa = renderStratBoardHtml({ doc: nukeDoc, activeTool: 'select', isFullscreen: false }, 'fa');
  const htmlEn = renderStratBoardHtml({ doc: nukeDoc, activeTool: 'select', isFullscreen: false }, 'en');

  // Fa check
  assert.ok(htmlFa.includes('sb-step-actor-badge is-t'), 'fa: must render team colored badge');
  assert.ok(htmlFa.includes('sb-step-side-chip is-t'), 'fa: must render team side chip');
  assert.ok(htmlFa.includes('Cpt.Benny14') && htmlFa.includes('NearMate'), 'fa: must render real player names');
  assert.ok(htmlFa.includes('data-sb-step-role-tag="victim"') && htmlFa.includes('قربانی'), 'fa: must render localized victim role tag');
  assert.ok(htmlFa.includes('data-sb-step-role-tag="trade_candidate"') && htmlFa.includes('یار تریدر'), 'fa: must render localized trader role tag');
  assert.ok(htmlFa.includes('۳٫۲m') || htmlFa.includes('3.2m'), 'fa: must format distance telemetry');

  // En check
  assert.ok(htmlEn.includes('sb-step-actor-badge is-t'), 'en: must render team colored badge');
  assert.ok(htmlEn.includes('Cpt.Benny14') && htmlEn.includes('NearMate'), 'en: must render real player names');
  assert.ok(htmlEn.includes('data-sb-step-role-tag="victim"') && htmlEn.includes('Victim'), 'en: must render localized victim role tag');
  assert.ok(htmlEn.includes('data-sb-step-role-tag="trade_candidate"') && htmlEn.includes('Trader'), 'en: must render localized trader role tag');
  assert.ok(htmlEn.includes('3.2m') && htmlEn.includes('1.1s'), 'en: must format distance and travel telemetry');
  assert.ok(htmlEn.includes('Cpt.Benny14 died isolated to shurdaslakt'), 'en: problem summary must replace slot placeholders with real names');
  pass('2. Collapsed view renders real names, team chips, localized role badges & telemetries in FA and EN');

  // --------------------------------------------------------------------------
  // 3. 4 Immutable Locks Guide rendered in coach summary card
  // --------------------------------------------------------------------------
  assert.ok(htmlFa.includes('data-sb-locks-guide'), 'fa: coach card must render 4 immutable locks guide');
  assert.ok(htmlFa.includes('۴ قفل غیرقابل‌تغییر مربی'), 'fa: must render locks guide title');
  assert.ok(htmlFa.includes('data-sb-lock-rule="gear"') && htmlFa.includes('موجودی واقعی'), 'fa: must render gear lock');
  assert.ok(htmlFa.includes('data-sb-lock-rule="utility"') && htmlFa.includes('یوتیلیتی فعال'), 'fa: must render active utility lock');
  assert.ok(htmlFa.includes('data-sb-lock-rule="opponents"') && htmlFa.includes('جای‌گیری حریف'), 'fa: must render opponent lock');
  assert.ok(htmlFa.includes('data-sb-lock-rule="map"') && htmlFa.includes('موانع و مسیر A*'), 'fa: must render map lock');

  assert.ok(htmlEn.includes('data-sb-locks-guide'), 'en: coach card must render 4 immutable locks guide');
  assert.ok(htmlEn.includes('4 Immutable Scene Locks'), 'en: must render locks guide title');
  assert.ok(htmlEn.includes('data-sb-lock-rule="gear"') && htmlEn.includes('Actual Gear'), 'en: must render gear lock');
  assert.ok(htmlEn.includes('data-sb-lock-rule="utility"') && htmlEn.includes('Active Utility'), 'en: must render active utility lock');
  assert.ok(htmlEn.includes('data-sb-lock-rule="opponents"') && htmlEn.includes('Opponents Locked'), 'en: must render opponent lock');
  assert.ok(htmlEn.includes('data-sb-lock-rule="map"') && (htmlEn.includes('Nav-Grid &amp; Walls') || htmlEn.includes('Nav-Grid & Walls')), 'en: must render map lock');
  pass('3. 4 Immutable Locks Guide renders in both FA and EN with all 4 rules');

  // --------------------------------------------------------------------------
  // 4. ai_patch_status === 'unavailable' renders status badge & banner
  // --------------------------------------------------------------------------
  const unavailDoc = {
    ...nukeDoc,
    ai_patch_status: 'unavailable',
    items: [], // only Before frozen items present
  };
  const unavailFa = renderStratBoardHtml({ doc: unavailDoc, activeTool: 'select', isFullscreen: false }, 'fa');
  const unavailEn = renderStratBoardHtml({ doc: unavailDoc, activeTool: 'select', isFullscreen: false }, 'en');

  assert.ok(unavailFa.includes('data-sb-ai-status-badge="unavailable"'), 'fa: must render ai unavailable badge');
  assert.ok(unavailFa.includes('data-sb-ai-patch-unavailable'), 'fa: must render ai unavailable banner');
  assert.ok(unavailFa.includes('تحلیل پچ مربی موقتاً در دسترس نیست'), 'fa: must render localized title');
  assert.ok(unavailFa.includes('صحنهٔ واقعی فریز‌شده (Before) بدون تغییر'), 'fa: must render localized body');

  assert.ok(unavailEn.includes('data-sb-ai-status-badge="unavailable"'), 'en: must render ai unavailable badge');
  assert.ok(unavailEn.includes('data-sb-ai-patch-unavailable'), 'en: must render ai unavailable banner');
  assert.ok(unavailEn.includes('AI delta patch is temporarily unavailable'), 'en: must render localized title');
  assert.ok(unavailEn.includes('untouched frozen real Before scene'), 'en: must render localized body');
  pass('4. ai_patch_status === "unavailable" renders notice banner & badge safely');

  // --------------------------------------------------------------------------
  // 5. Fullscreen steps panel rendering & bidirectional highlight wiring
  // --------------------------------------------------------------------------
  const fsFa = renderStratBoardHtml({ doc: nukeDoc, activeTool: 'select', isFullscreen: true, fsStepsOpen: true }, 'fa');
  const fsEn = renderStratBoardHtml({ doc: nukeDoc, activeTool: 'select', isFullscreen: true, fsStepsOpen: true }, 'en');

  assert.ok(fsFa.includes('data-sb-fs-steps-panel'), 'fa: fullscreen steps panel renders');
  assert.ok(fsFa.includes('sb-step-actor-name') && fsFa.includes('Cpt.Benny14'), 'fa: fullscreen steps panel has real name');
  assert.ok(fsFa.includes('data-sb-coach-step="1"'), 'fa: step 1 button renders with order');
  assert.ok(fsFa.includes('data-sb-coach-step-ids='), 'fa: step button has item ids for bidirectional highlight');

  assert.ok(fsEn.includes('data-sb-fs-steps-panel'), 'en: fullscreen steps panel renders');
  assert.ok(fsEn.includes('NearMate') && fsEn.includes('Victim') && fsEn.includes('Trader'), 'en: fullscreen panel renders names and roles');
  pass('5. Fullscreen steps panel renders real player names, role tags & bidirectional highlight attributes');

  if (!quiet) console.log(`=== ALL ${passed} CHECKS PASSED ===\n`);
  return { passed, failed: 0 };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  runV82StepsRealNamesTests()
    .then(({ passed }) => {
      if (passed < 5) process.exit(1);
    })
    .catch((err) => {
      console.error('❌ v8_2_steps_real_names_test failed:', err);
      process.exit(1);
    });
}
