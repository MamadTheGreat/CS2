#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.2 Mandatory Replay Hydration & No-Guess Gate Tests
 *
 * Verifies:
 *   1. matches.js defines hasRoundReplaySnapshots, showReplayRequiredForStratNotice, ensureReplayReadyForMistake
 *   2. loadMatchDemoDocs records localState.replayHydrationStatus instead of silently discarding failures
 *   3. [data-mistake-ask] awaits ensureReplayReadyForMistake BEFORE calling buildIncidentFrameWindow
 *   4. [data-mistake-strat] awaits ensureReplayReadyForMistake and blocks + notifies when !replayGate.ready
 *   5. No window.alert / window.confirm / window.open used in the new gate
 *   6. Bilingual i18n keys (fa & en) exist for replayRequiredForStratBoardTitle/Body with zero Persian in en
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

console.log('=== v8.2 Action 8.2.2 Replay Hydration Gate Tests ===');

const matchesSrc = fs.readFileSync(path.join(ROOT, 'public/js/pages/matches.js'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(ROOT, 'public/i18n/i18n.js'), 'utf8');

check('defines hasRoundReplaySnapshots, showReplayRequiredForStratNotice & ensureReplayReadyForMistake', () => {
  assert.match(matchesSrc, /const hasRoundReplaySnapshots = \(/);
  assert.match(matchesSrc, /const showReplayRequiredForStratNotice = \(/);
  assert.match(matchesSrc, /const ensureReplayReadyForMistake = async \(/);
  assert.match(matchesSrc, /localState\.replayHydrationStatus = hydrationStatus;/);
});

check('[data-mistake-ask] awaits ensureReplayReadyForMistake before buildIncidentFrameWindow', () => {
  const askIdx = matchesSrc.indexOf("const mistakeAskBtn = target.closest('[data-mistake-ask]');");
  const stratIdx = matchesSrc.indexOf("const mistakeStratBtn = target.closest('[data-mistake-strat]');");
  assert.ok(askIdx > 0 && stratIdx > askIdx);
  const askBlock = matchesSrc.slice(askIdx, stratIdx);
  const gateIdx = askBlock.indexOf('await ensureReplayReadyForMistake(');
  const frameIdx = askBlock.indexOf('buildIncidentFrameWindow(');
  assert.ok(gateIdx > 0, 'Missing await ensureReplayReadyForMistake in [data-mistake-ask]');
  assert.ok(frameIdx > gateIdx, 'ensureReplayReadyForMistake must execute BEFORE buildIncidentFrameWindow');
  assert.match(askBlock, /replayGate\.ready\s*\?\s*buildIncidentFrameWindow\(/);
});

check('[data-mistake-strat] strictly blocks & shows re-upload notice when replay frames are missing', () => {
  const stratIdx = matchesSrc.indexOf("const mistakeStratBtn = target.closest('[data-mistake-strat]');");
  const nextIdx = matchesSrc.indexOf("const sevBtn = target.closest(", stratIdx);
  assert.ok(stratIdx > 0 && nextIdx > stratIdx);
  const stratBlock = matchesSrc.slice(stratIdx, nextIdx);
  const gateIdx = stratBlock.indexOf('await ensureReplayReadyForMistake(');
  const guardIdx = stratBlock.indexOf('if (!replayGate.ready)');
  const handoffIdx = stratBlock.indexOf('openStratBoardFromMatchHandoff(');
  assert.ok(gateIdx > 0, 'Missing await ensureReplayReadyForMistake in [data-mistake-strat]');
  assert.ok(guardIdx > gateIdx, 'Missing !replayGate.ready guard in [data-mistake-strat]');
  assert.ok(stratBlock.indexOf('showReplayRequiredForStratNotice(locale)') > guardIdx);
  assert.ok(handoffIdx > guardIdx, 'openStratBoardFromMatchHandoff must run ONLY after replayGate.ready passes');
  assert.match(stratBlock, /requireReplayFrames:\s*true/);
});

check('no window.alert / window.confirm / window.open added to matches.js replay gate', () => {
  const helperStart = matchesSrc.indexOf('const hasRoundReplaySnapshots =');
  const helperEnd = matchesSrc.indexOf('const loadMatchDemoDocs =');
  const helperBlock = matchesSrc.slice(helperStart, helperEnd);
  assert.ok(!/window\.(alert|confirm|open)\s*\(/.test(helperBlock));
});

check('bilingual fa/en i18n keys exist for replay-required notice without Persian in en', () => {
  const titleMatches = i18nSrc.match(/replayRequiredForStratBoardTitle:\s*'([^']+)'/g) || [];
  const bodyMatches = i18nSrc.match(/replayRequiredForStratBoardBody:\s*'([^']+)'/g) || [];
  assert.equal(titleMatches.length, 2, 'Expected exact fa + en pair for replayRequiredForStratBoardTitle');
  assert.equal(bodyMatches.length, 2, 'Expected exact fa + en pair for replayRequiredForStratBoardBody');
  assert.ok(!/[\u0600-\u06FF]/.test(titleMatches[1]), 'English title must not contain Persian characters');
  assert.ok(!/[\u0600-\u06FF]/.test(bodyMatches[1]), 'English body must not contain Persian characters');
});

console.log('===========================================================');
console.log(`Summary: ${passed} passed, 0 failed.`);
console.log('RESULT: PASSED');
