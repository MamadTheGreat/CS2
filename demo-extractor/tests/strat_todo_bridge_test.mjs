#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.4.3
 * Convert Personal Strat -> Practice To-Do Linked to Dashboard Test
 *
 * Verifies:
 *   1. buildStratBoardDeepLink & buildPracticeTodoFromStrat produce clean, XSS-safe,
 *      length-bounded (text <= 300, description <= 500) solo Practice To-Do entries with
 *      Firestore-compatible source='manual', layer/round summary, and deep-link URL.
 *   2. extractStratLinkFromTodo recovers strat deep-links both from local/Drive metadata
 *      AND from Firestore-hydrated description text (zero firestore.rules changes needed),
 *      while rejecting invalid/malicious URLs and stripping raw paths from shown description.
 *   3. renderTodoCardHtml renders clickable data-nav-link anchor with escaped attributes;
 *      firestore.rules stays untouched (strict 7-field todo schema, Pillar 11 intact).
 *   4. lineups.js wires Convert to To-Do, linked_todo_id Drive persistence, active To-Do
 *      badge, ?stratId= deep-link loading, todos subscription, CSS, symmetric fa/en i18n,
 *      and sw.js >= v173.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPracticeTodoFromStrat,
  buildStratBoardDeepLink,
  extractStratLinkFromTodo,
} from '../../public/js/components/strat-board-state.js';
import { renderTodoCardHtml } from '../../public/js/components/todo-card.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function runTest(name, fn, results) {
  try {
    fn();
    results.push({ name, status: 'PASS' });
  } catch (err) {
    results.push({ name, status: 'FAIL', error: err?.stack || err?.message || String(err) });
    throw err;
  }
}

export function runStratTodoBridgeTests({ quiet = false } = {}) {
  const results = [];

  // Test 1: buildPracticeTodoFromStrat & buildStratBoardDeepLink
  runTest(
    'buildPracticeTodoFromStrat builds length-bounded, XSS-safe fa/en todos with deep link & solo isolation',
    () => {
      assert.equal(buildPracticeTodoFromStrat({ slug: 'mirage', items: [], title: '' }), null, 'Empty board must return null');

      const docFa = {
        id: 'strat_mirage_01',
        slug: 'de_mirage',
        side: 'T',
        scope: 'club',
        author: 'ClubCaptainLeak',
        title: '<script>x</script>Mirage A Split',
        notes: 'Check stairs timing carefully',
        source_context: { source_page: 'replay_2d', roundNumber: 11, tick: 33200 },
        beforeItems: [{ id: 'a1', kind: 'token', label: 'T1', x: 300, y: 400 }],
        items: [{ id: 's1', kind: 'token', label: 'T1', x: 340, y: 410 }],
        utilityItems: [
          { id: 'u1', kind: 'utility_vector', grenade: 'smoke', origin: { x: 250, y: 400 }, landing: { x: 500, y: 420 } },
        ],
        sightlineItems: [
          { id: 'f1', kind: 'sightline_cone', position: { x: 340, y: 410 }, angle_deg: 20, fov_deg: 35, length_px: 160 },
        ],
      };

      const todoFa = buildPracticeTodoFromStrat(docFa, { locale: 'fa' });
      assert.ok(todoFa, 'Expected FA todo');
      assert.equal(todoFa.source, 'manual');
      assert.equal(todoFa.mapSlug, 'mirage');
      assert.equal(todoFa.linkedStratId, 'strat_mirage_01');
      assert.equal(todoFa.stratUrl, '/lineups?tab=board&map=mirage&stratId=strat_mirage_01');
      assert.ok(todoFa.text.length >= 2 && todoFa.text.length <= 300);
      assert.ok(todoFa.description.length <= 500);
      assert.ok(!todoFa.text.includes('<') && !todoFa.text.includes('>'), 'Must sanitize HTML angle brackets');
      assert.ok(!todoFa.text.includes('ClubCaptainLeak') && !todoFa.description.includes('ClubCaptainLeak'), 'Must isolate club author');
      assert.ok(todoFa.description.includes(todoFa.stratUrl));

      const todoEn = buildPracticeTodoFromStrat(
        { ...docFa, id: 'javascript:alert(1)', notes: 'A'.repeat(600) },
        { locale: 'en' }
      );
      assert.ok(todoEn, 'Expected EN todo');
      assert.ok(todoEn.description.length <= 500, 'Long notes must still keep description <= 500 chars');
      assert.equal(todoEn.linkedStratId, undefined, 'Invalid stratId must be dropped');
      assert.equal(todoEn.stratUrl, '/lineups?tab=board&map=mirage', 'Fallback URL must be map-only when stratId invalid');
      assert.ok(!/[\u0600-\u06FF]/.test(todoEn.text), 'EN todo text must contain zero Persian');
      assert.ok(!/[\u0600-\u06FF]/.test(todoEn.description), 'EN todo description must contain zero Persian');

      assert.equal(
        buildStratBoardDeepLink({ slug: 'nuke', id: '../escape' }),
        '/lineups?tab=board&map=nuke',
        'Traversal stratId must be rejected'
      );
    },
    results
  );

  // Test 2: extractStratLinkFromTodo + renderTodoCardHtml
  runTest(
    'extractStratLinkFromTodo parses Firestore description & metadata safely and renderTodoCardHtml escapes link',
    () => {
      const fromDescOnly = extractStratLinkFromTodo({
        id: 'todo_1',
        text: 'Practice Nuke Lower',
        description: 'R8 · 1 utility · /lineups?tab=board&map=nuke&stratId=strat_nuke_99',
      });
      assert.ok(fromDescOnly);
      assert.equal(fromDescOnly.mapSlug, 'nuke');
      assert.equal(fromDescOnly.stratId, 'strat_nuke_99');
      assert.equal(fromDescOnly.url, '/lineups?tab=board&map=nuke&stratId=strat_nuke_99');
      assert.equal(fromDescOnly.cleanDescription, 'R8 · 1 utility');

      const rejected = extractStratLinkFromTodo({
        id: 'todo_bad',
        text: 'Bad link',
        description: 'javascript:alert(1) https://evil.example/lineups?map=mirage',
      });
      assert.equal(rejected, null, 'Must ignore non-local / malicious links');

      const htmlEn = renderTodoCardHtml(
        [
          {
            id: 'todo_1',
            text: 'Practice Nuke Lower',
            description: 'R8 · 1 utility · /lineups?tab=board&map=nuke&stratId=strat_nuke_99',
            source: 'manual',
          },
        ],
        { locale: 'en' }
      );
      assert.ok(htmlEn.includes('class="todo-list__strat-link"'), 'Missing strat link chip class');
      assert.ok(htmlEn.includes('href="/lineups?tab=board&amp;map=nuke&amp;stratId=strat_nuke_99"'), 'Must escape & in href attribute');
      assert.ok(htmlEn.includes('data-nav-link'), 'Must use SPA data-nav-link navigation');
      assert.ok(htmlEn.includes('Open on Strat Board'), 'Missing EN link label');
      assert.ok(!htmlEn.includes('/lineups?tab=board&amp;map=nuke&amp;stratId=strat_nuke_99</p>'), 'Raw URL must be stripped from visible description');

      const htmlFa = renderTodoCardHtml(
        [{ id: 'todo_2', text: 'تمرین', mapSlug: 'mirage', linkedStratId: 'strat_m_2', description: 'تست' }],
        { locale: 'fa' }
      );
      assert.ok(htmlFa.includes('باز کردن در تخته تاکتیک'), 'Missing FA link label');
    },
    results
  );

  // Test 3: firestore.rules compatibility & Pillar 11 safety (no heavy strats in Firestore)
  runTest(
    'firestore.rules todo schema stays compatible (no rule drift) and sanitizeUserTodoInput strips extra metadata',
    () => {
      const rules = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');
      assert.ok(rules.includes("data.keys().hasOnly(['id', 'ownerUid', 'text', 'description', 'source', 'createdAt', 'updatedAt'])"));
      assert.ok(rules.includes("data.source in ['manual', 'ai_report']"));
      assert.ok(!rules.match(/match\s+\/strats\b/), 'Strats must remain out of Firestore (Drive-only)');

      const fbClient = fs.readFileSync(path.join(ROOT_DIR, 'public/firebase-client.js'), 'utf8');
      assert.ok(fbClient.includes('const payload = { id, ownerUid: uid, text: textRaw, source };'), 'sanitizeUserTodoInput must strictly emit only allowed Firestore fields');
    },
    results
  );

  // Test 4: lineups.js wiring, CSS, symmetric fa/en i18n keys & SW >= v173
  runTest(
    'lineups.js wiring, shell.css/lineups.css styles, symmetric fa/en i18n & sw.js >= v173',
    () => {
      const lineupsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/lineups.js'), 'utf8');
      assert.ok(lineupsSrc.includes('buildPracticeTodoFromStrat'), 'lineups.js must use buildPracticeTodoFromStrat');
      assert.ok(lineupsSrc.includes('addPracticeTodos'), 'lineups.js must call addPracticeTodos');
      assert.ok(lineupsSrc.includes('data-board-action="convert-to-todo"'), 'Missing Convert to To-Do button');
      assert.ok(lineupsSrc.includes('linked_todo_id: addedItem.id'), 'Must persist linked_todo_id on Drive strat');
      assert.ok(lineupsSrc.includes('sb-saved-pill__badge--todo'), 'Must render active To-Do badge on saved strat pill');
      assert.ok(lineupsSrc.includes('tryApplyDeepLinkStrat'), 'Must resolve ?stratId= deep link on mount/hydrate');
      assert.ok(lineupsSrc.includes("['lineups', 'strats', 'todos', 'session']"), 'Must subscribe to todos slice');

      const shellCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/shell.css'), 'utf8');
      assert.ok(shellCss.includes('.todo-list__strat-link'), 'shell.css missing .todo-list__strat-link');
      assert.ok(shellCss.includes('.todo-list__meta-row'), 'shell.css missing .todo-list__meta-row');

      const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
      assert.ok(lineupsCss.includes('.sb-saved-pill__badge--todo'), 'lineups.css missing .sb-saved-pill__badge--todo');

      const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
      const enIdx = i18nSrc.indexOf("    stratBoard: {\n      titleAria: 'Strategy title',");
      assert.ok(enIdx > 0, 'Could not locate en stratBoard marker');
      const faSlice = i18nSrc.slice(0, enIdx);
      const enSlice = i18nSrc.slice(enIdx - 2500);
      const keys = [
        'convertToTodoBtn',
        'convertingTodoBtn',
        'badgeTodoLinked',
        'toastTodoCreated',
        'toastTodoDuplicate',
        'toastTodoEmptyStrat',
        'toastTodoErr',
        'toastStratLinkNotFound',
      ];
      for (const k of keys) {
        const re = new RegExp(`\\b${k}:\\s*'([^']*)'`);
        assert.ok(re.test(faSlice), `Missing fa lineups.${k}`);
        const enMatch = enSlice.match(re);
        assert.ok(enMatch, `Missing en lineups.${k}`);
        assert.ok(!/[\u0600-\u06FF]/.test(enMatch[1]), `Persian leaked into en lineups.${k}: ${enMatch[1]}`);
      }

      const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
      const swMatch = swSrc.match(/CACHE_NAME\s*=\s*'cs2-lobby-pwa-v(\d+)'/);
      assert.ok(swMatch && Number(swMatch[1]) >= 173, `Expected sw.js CACHE_NAME >= v173, got ${swMatch?.[0]}`);
    },
    results
  );

  const passed = results.filter((r) => r.status === 'PASS').length;
  const total = results.length;
  if (!quiet) {
    for (const r of results) {
      console.log(`  [${r.status}] ${r.name}`);
    }
    console.log(`\nstrat_todo_bridge_test: ${passed}/${total} PASS`);
  }
  return { passed, total, results };
}

const isDirectCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectCli) {
  try {
    const summary = runStratTodoBridgeTests();
    if (summary.passed !== summary.total) process.exit(1);
  } catch (err) {
    console.error('strat_todo_bridge_test FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
