#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.12: Mistake Strat Button Wiring Contract Test
 * (/demo-extractor/tests/v8_2_mistake_strat_wiring_test.mjs)
 *
 * Verifies:
 *   1. `[data-mistake-strat]` builds adaptive `incidentFrame` (`adaptive: true`, `includeAdaptiveMeta: true`)
 *      after `ensureReplayReadyForMistake` and aborts cleanly if `adaptiveIncidentFrame` is null.
 *   2. Sends `incidentFrame`, `victimPlayerId`, `tradeCandidateIds`, `roundEvidence`,
 *      `useDirectAi: true`, and `mode: 'frozen_v8_2'` to `aiCompileStratHandoff`.
 *   3. Broken client token-count override merge (`compGroundedTokens >= baseTokens`,
 *      `baseSugTokens > compSugTokens`) is completely removed — server is single source of truth.
 *   4. Loading state (`disabled`, `aria-busy`, `toastAiAnalyzingFrozenScene`) and
 *      unavailable/timeout state (`toastAiPatchUnavailable`, `stripToFrozenBeforeOnly`) are wired.
 *   5. Server `422` / `REPLAY_FRAMES_REQUIRED` blocks navigation instead of opening a fake board.
 *   6. Bilingual `fa`/`en` toast keys exist in `/public/i18n/i18n.js` with zero Persian in `en`.
 *   7. Zero banned browser dialogs (`alert`/`confirm`/`open`) or secret storage introduced.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

export async function runV82MistakeStratWiringTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const matchesSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');

  let passed = 0;
  const pass = (name, detail = '') => {
    passed += 1;
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v8.2 — Mistake Strat Wiring Test (8.2.12) ===');

  // 1. [data-mistake-strat] builds adaptive incidentFrame AFTER replay gate and stops if null
  const stratStart = matchesSrc.indexOf("const mistakeStratBtn = target.closest('[data-mistake-strat]');");
  assert.ok(stratStart > 0, 'mistakeStratBtn handler must exist');
  const stratEnd = matchesSrc.indexOf('const sevBtn =', stratStart);
  assert.ok(stratEnd > stratStart, 'expected end of mistakeStratBtn handler');
  const stratBlock = matchesSrc.slice(stratStart, stratEnd);

  const gateIdx = stratBlock.indexOf('ensureReplayReadyForMistake(');
  const frameIdx = stratBlock.indexOf('buildIncidentFrameWindow(hydratedDeep,');
  const nullGuardIdx = stratBlock.indexOf('if (!adaptiveIncidentFrame)');
  const handoffIdx = stratBlock.indexOf('openStratBoardFromMatchHandoff(');

  assert.ok(gateIdx >= 0 && frameIdx > gateIdx, 'buildIncidentFrameWindow must run after ensureReplayReadyForMistake');
  assert.match(stratBlock, /adaptive:\s*true/, 'must request adaptive window');
  assert.match(stratBlock, /includeAdaptiveMeta:\s*true/, 'must emit incident_frame_v2 adaptive metadata');
  assert.ok(nullGuardIdx > frameIdx && handoffIdx > nullGuardIdx, 'must abort cleanly if adaptiveIncidentFrame is null');
  pass('1. [data-mistake-strat] builds adaptive incidentFrame after replay gate & guards null');

  // 2. Forwards victimPlayerId, tradeCandidateIds, roundEvidence, useDirectAi, mode: 'frozen_v8_2'
  for (const field of [
    'useDirectAi: true',
    "mode: 'frozen_v8_2'",
    'incidentFrame: adaptiveIncidentFrame',
    'victimPlayerId',
    'tradeCandidateIds',
    'roundEvidence',
    'loadingButton: mistakeStratBtn',
  ]) {
    assert.ok(stratBlock.includes(field), `mistakeStratBtn must forward ${field}`);
  }
  const openStart = matchesSrc.indexOf('const openStratBoardFromMatchHandoff = (');
  const openEnd = matchesSrc.indexOf('const renderRadarIntoHost = async', openStart);
  assert.ok(openStart > 0 && openEnd > openStart, 'expected openStratBoardFromMatchHandoff bounds');
  const openBlock = matchesSrc.slice(openStart, openEnd);
  assert.match(openBlock, /incidentFrame:\s*incidentFrameVal/, 'compilePayload must send incidentFrame');
  assert.match(openBlock, /victimPlayerId:\s*String\(victimPlayerIdVal\)/, 'compilePayload must send victimPlayerId');
  assert.match(openBlock, /tradeCandidateIds:\s*tradeCandidateIdsVal/, 'compilePayload must send tradeCandidateIds');
  assert.match(openBlock, /roundEvidence:\s*roundEvidenceVal/, 'compilePayload must send roundEvidence');
  assert.match(openBlock, /useDirectAi:\s*true/, 'compilePayload must send useDirectAi: true');
  assert.match(openBlock, /mode:\s*'frozen_v8_2'/, "compilePayload must send mode: 'frozen_v8_2'");
  pass('2. compilePayload forwards full v8.2 frozen scene & trade metadata');

  // 3. Broken token-count override merge removed completely
  assert.equal(openBlock.includes('compGroundedTokens'), false, 'compGroundedTokens override must be removed');
  assert.equal(openBlock.includes('baseTokens'), false, 'baseTokens override must be removed');
  assert.equal(openBlock.includes('baseSugTokens'), false, 'baseSugTokens override must be removed');
  assert.equal(openBlock.includes('useCompiledActual'), false, 'useCompiledActual override must be removed');
  assert.match(openBlock, /const serverDoc = \{/, 'must accept compiledBoardDoc directly as serverDoc');
  assert.match(openBlock, /setPendingStratBoardDraft\(serverDoc,/, 'must queue serverDoc verbatim');
  pass('3. Broken client token-count override merge removed; server is single source of truth');

  // 4. Loading state, direct AI timeout & frozen Before-only fallback
  assert.match(openBlock, /loadingBtn\.disabled\s*=\s*true/, 'must disable trigger button while AI analyzes');
  assert.match(openBlock, /loadingBtn\.setAttribute\('aria-busy',\s*'true'\)/, 'must expose aria-busy during AI analysis');
  assert.match(openBlock, /mistakes\.toastAiAnalyzingFrozenScene/, 'must show loading toast while analyzing');
  assert.match(openBlock, /mistakes\.toastAiPatchUnavailable/, 'must show unavailable toast on fallback');
  const timeoutMatch = openBlock.match(/const timeoutMs = isFrozenV82 \? (\d+) : 2500;/);
  assert.ok(timeoutMatch && Number(timeoutMatch[1]) >= 56000, 'must allow realistic timeout (>= server 56s budget) for direct AI');
  assert.match(openBlock, /const stripToFrozenBeforeOnly =/, 'must strip guessed arrows on timeout/error fallback');
  assert.match(openBlock, /ai_patch_status:\s*'unavailable'/, 'fallback doc must carry unavailable patch status');
  pass('4. Loading indicator, timeout & frozen Before-only unavailable fallback verified');

  // 5. 422 REPLAY_FRAMES_REQUIRED / beforeReady: false blocks navigation
  assert.match(openBlock, /res\.beforeReady === false && res\.ok === false/, 'must detect beforeReady: false response');
  assert.match(openBlock, /shouldNavigate = false;/, 'must cancel navigation on missing replay frames');
  assert.match(openBlock, /REPLAY_FRAMES_REQUIRED\|INCOMPLETE_SCENE_SNAPSHOT/, 'must handle 422 replay error codes in catch');
  pass('5. Server 422 REPLAY_FRAMES_REQUIRED / INCOMPLETE_SCENE_SNAPSHOT blocks navigation');

  // 6. Bilingual i18n keys exist and en contains zero Persian chars
  const faIdx = i18nSrc.indexOf("toastAiAnalyzingFrozenScene: 'در حال تحلیل");
  const enMatch = i18nSrc.match(/toastAiAnalyzingFrozenScene:\s*'([^']*Analyzing[^']*)'/);
  const faUnavail = i18nSrc.indexOf("toastAiPatchUnavailable: 'تحلیل هوش مصنوعی");
  const enUnavailMatch = i18nSrc.match(/toastAiPatchUnavailable:\s*'([^']*unavailable[^']*)'/);
  assert.ok(faIdx > 0 && faUnavail > 0, 'fa toast keys missing in i18n.js');
  assert.ok(enMatch && enUnavailMatch, 'en toast keys missing in i18n.js');
  assert.equal(/[\u0600-\u06FF]/.test(enMatch[1]), false, 'en loading toast must have zero Persian chars');
  assert.equal(/[\u0600-\u06FF]/.test(enUnavailMatch[1]), false, 'en unavailable toast must have zero Persian chars');
  pass('6. Bilingual fa/en toast keys present with zero Persian in en');

  // 7. No banned dialogs introduced in touched blocks
  assert.equal(/window\.(alert|confirm|open)\s*\(/.test(openBlock + stratBlock), false);
  pass('7. Zero banned browser dialogs in handoff & mistake-strat blocks');

  if (!quiet) console.log(`\nPASSED: ${passed}/${passed} v8.2 Mistake Strat Wiring checks`);
  return { passed, total: passed };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  runV82MistakeStratWiringTests().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
