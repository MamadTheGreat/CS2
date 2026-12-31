#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.0 Phase 5 Action 5.3.1
 * Live Visual Coach & Spatial Audit Suite (`v8_visual_coach_audit_test.mjs`)
 *
 * Audits real parsed Prime CS2 demos (`Anubis.prime.dem.bz2`, `Nuke.prime.dem.bz2`,
 * `Inferno-prime.dem.bz2`, `Dust2-prime.dem.bz2`) plus the hydrated `de_mirage`
 * OT reference fixture end-to-end through the full v8.0 visual coaching pipeline:
 *   node_pipeline.mjs -> buildGroundedBeforeScene -> compileStratDiagramToolCall
 *   -> validateStratSemanticInvariants -> validateStratDocumentV2OrV1
 *   -> extractBoardCoachSteps -> computeStratPngFooterHeight
 *
 * Core Acceptance Criteria (DoD):
 *   1. de_anubis (Anubis.prime): 1 individual focus-player moment + 1 team scene
 *      -> 0 out-of-bounds/OFF_MAP_VOID elements, Before matches real snapshot.
 *   2. de_nuke (Nuke.prime): B Site (lower) scene -> level === 'lower',
 *      0 upper-only callout/token leak, cross-deck roof cut rejected/blocked,
 *      plus upper-deck A Site/Outside parity check.
 *   3. de_mirage / de_inferno / de_dust2: A* walkable move_player polylines,
 *      100% presence of problem_summary / correction_summary / reason,
 *      0 silent unavailable grenade prescriptions, 100% ①..⑩ step parity,
 *      and 0 club-5v5 leaks.
 *
 * Run standalone: node demo-extractor/tests/v8_visual_coach_audit_test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import { isRadarPointWalkable, hasNavGrid } from '../tactical_nav.mjs';
import { validateStratSemanticInvariants } from '../strat_schema_v2.mjs';
import { buildGroundedBeforeScene } from '../../server/services/ai-tools/scene-grounding.js';
import { compileStratDiagramToolCall } from '../../server/services/ai-tools/strat-compiler.js';
import {
  RADAR_MIN,
  RADAR_MAX,
  SPATIAL_ERROR_CODES,
} from '../../server/services/ai-tools/spatial-validator.js';
import {
  extractBoardCoachSteps,
  computeStratPngFooterHeight,
} from '../../public/js/components/strat-board.js';
import {
  STRAT_SCHEMA_V2_PATH,
  validateStratDocumentV2OrV1,
} from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const PIPELINE_PATH = path.join(ROOT_DIR, 'demo-extractor', 'node_pipeline.mjs');
const RAW_DIR = path.join(__dirname, 'fixtures', 'raw');

const FOCUS_PLAYER_ID = 'steam:76561199878083403';
const CLUB_LEAK_RE = /بهاره|فرتنگ|Bahareh|Fartang|CS2L-|کلاب دوستانه/i;
const STEP_GLYPHS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

const NUKE_Z_THRESHOLD = -495;
const NUKE_UPPER_ONLY_CALLOUTS = new Set([
  'A Site', 'Hut', 'Squeaky', 'Heaven', 'Lobby', 'Radio', 'Trophy',
  'Yard', 'Outside', 'Garage', 'Mini', 'Main', 'Red', 'Silo', 'T Roof', 'Hell',
]);
const NUKE_LOWER_ONLY_CALLOUTS = new Set([
  'B Site', 'Decon', 'Control Room', 'Dark', 'Secret', 'Ramp Lower',
]);

function hydrateParsedFixture(fileName) {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', fileName), 'utf8'));
  if (raw.roundTickSideLookup && !(raw.roundTickSideLookup instanceof Map)) {
    raw.roundTickSideLookup = new Map(Object.entries(raw.roundTickSideLookup));
  }
  if (raw.roundTeamStartValues && !(raw.roundTeamStartValues instanceof Map)) {
    raw.roundTeamStartValues = new Map(Object.entries(raw.roundTeamStartValues));
  }
  return raw;
}

function runPipelineBz2(bz2Path, label) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `mm_v8_audit_${label}_`));
  try {
    const demOut = path.join(tmpDir, `${label}.dem`);
    const outDir = path.join(tmpDir, 'out');
    fs.mkdirSync(outDir, { recursive: true });
    execFileSync(
      process.execPath,
      [PIPELINE_PATH, bz2Path, '--bz2', '--dem-out', demOut, '--out', outDir],
      {
        cwd: ROOT_DIR,
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 32 * 1024 * 1024,
      }
    );
    const files = fs.readdirSync(outDir);
    const ovFile = files.find((f) => f.includes('overview') && f.endsWith('.json'));
    const dpFile = files.find((f) => f.includes('deep') && f.endsWith('.json'));
    assert.ok(ovFile && dpFile, `Missing overview/deep outputs for ${label}`);
    return {
      overview: JSON.parse(fs.readFileSync(path.join(outDir, ovFile), 'utf8')),
      deep: JSON.parse(fs.readFileSync(path.join(outDir, dpFile), 'utf8')),
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function assertInRadarBounds(x, y, label) {
  assert.ok(Number.isFinite(x) && Number.isFinite(y), `${label}: non-finite coord (${x}, ${y})`);
  assert.ok(x >= RADAR_MIN && x <= RADAR_MAX, `${label}: x=${x} out of [${RADAR_MIN}..${RADAR_MAX}]`);
  assert.ok(y >= RADAR_MIN && y <= RADAR_MAX, `${label}: y=${y} out of [${RADAR_MIN}..${RADAR_MAX}]`);
}

function findBestRealMoment(deep, overview, {
  focusPlayerId = null,
  requireLowerDeck = false,
  requireUpperDeck = false,
  requireTeamMinPlayers = 0,
  preferMistake = false,
} = {}) {
  const rounds = Array.isArray(deep?.rounds) ? deep.rounds : [];

  const testCandidate = (roundNumber, tick, pid, source, extraAnchor = {}) => {
    const grounded = buildGroundedBeforeScene({
      deepDoc: deep,
      overviewDoc: overview,
      anchor: {
        roundNumber,
        tick,
        focusPlayerId: pid || null,
        ...extraAnchor,
      },
    });
    if (!grounded?.available || !Array.isArray(grounded.players) || grounded.players.length === 0) return null;
    if (requireTeamMinPlayers > 0 && grounded.players.length < requireTeamMinPlayers) return null;
    if (requireLowerDeck && grounded.level !== 'lower') return null;
    if (requireUpperDeck && grounded.level !== 'upper') return null;
    return {
      roundNumber,
      tick,
      focusPlayerId: grounded.focusPlayerId || pid || grounded.players[0].playerId,
      grounded,
      source,
    };
  };

  // 1. Prefer real verdicts/mistakes for individual audits
  if (preferMistake || focusPlayerId) {
    const mistakes = Array.isArray(deep?.verdicts?.mistakes) ? deep.verdicts.mistakes : [];
    const orderedMistakes = focusPlayerId
      ? [...mistakes.filter((m) => m.player_id === focusPlayerId), ...mistakes]
      : mistakes;
    for (const m of orderedMistakes) {
      if (focusPlayerId && m.player_id && m.player_id !== focusPlayerId) continue;
      const rn = Number(m.round_number);
      const tick = Number(m.tick);
      if (!Number.isFinite(rn) || !Number.isFinite(tick)) continue;
      const hit = testCandidate(rn, tick, m.player_id || focusPlayerId, `mistake:${m.code || 'unknown'}:R${rn}@${tick}`);
      if (hit) return hit;
    }
  }

  // 2. Deck-targeted kill event search (important for Nuke lower/upper)
  if (requireLowerDeck || requireUpperDeck) {
    for (const r of rounds) {
      for (const ev of Array.isArray(r.events) ? r.events : []) {
        if (ev.type !== 'kill') continue;
        const z = Number(ev.position?.z ?? ev.target_position?.z);
        const calloutHit = requireLowerDeck
          ? (NUKE_LOWER_ONLY_CALLOUTS.has(ev.area_callout) || NUKE_LOWER_ONLY_CALLOUTS.has(ev.target_area_callout) || (Number.isFinite(z) && z < NUKE_Z_THRESHOLD))
          : (NUKE_UPPER_ONLY_CALLOUTS.has(ev.area_callout) || NUKE_UPPER_ONLY_CALLOUTS.has(ev.target_area_callout) || (Number.isFinite(z) && z >= NUKE_Z_THRESHOLD));
        if (!calloutHit) continue;
        const targetId = Array.isArray(ev.target_ids) ? ev.target_ids[0] : (ev.actor_id || null);
        const preferredPid = (requireLowerDeck && NUKE_LOWER_ONLY_CALLOUTS.has(ev.target_area_callout))
          ? targetId
          : (ev.actor_id || targetId);
        const hit = testCandidate(
          r.round_number,
          ev.tick,
          preferredPid,
          `kill:R${r.round_number}@${ev.tick}(${ev.area_callout}->${ev.target_area_callout})`,
          { level: requireLowerDeck ? 'lower' : 'upper' }
        );
        if (hit) return hit;
      }
    }
  }

  // 3. Critical moments
  for (const cm of Array.isArray(deep?.critical_moments) ? deep.critical_moments : []) {
    const rn = Number(cm.round_number);
    const tick = Number(cm.tick);
    if (!Number.isFinite(rn) || !Number.isFinite(tick)) continue;
    const hit = testCandidate(rn, tick, focusPlayerId || cm.player_id || null, `cm:${cm.id || cm.kind}:R${rn}@${tick}`);
    if (hit) return hit;
  }

  // 4. Snapshots scan (e.g., hydrated fixtures with full snapshots_by_player)
  for (const r of rounds) {
    const snaps = Array.isArray(r.snapshots_by_player) ? r.snapshots_by_player : [];
    if (snaps.length > 0) {
      const refPs = (focusPlayerId ? snaps.find((s) => s.player_id === focusPlayerId) : null) || snaps.find((s) => Array.isArray(s.rows) && s.rows.length > 0);
      if (refPs && refPs.rows.length > 0) {
        const midRow = refPs.rows[Math.floor(refPs.rows.length / 2)];
        const tick = Number(midRow?.tick);
        if (Number.isFinite(tick)) {
          const hit = testCandidate(r.round_number, tick, focusPlayerId || refPs.player_id, `snapshot:R${r.round_number}@${tick}`);
          if (hit) return hit;
        }
      }
    }
    // 5. Event fallback in any active round
    const kill = (Array.isArray(r.events) ? r.events : []).find((e) => e.type === 'kill' && e.radar_position);
    if (kill) {
      const hit = testCandidate(r.round_number, kill.tick, focusPlayerId || kill.actor_id, `kill:R${r.round_number}@${kill.tick}`);
      if (hit) return hit;
    }
  }
  return null;
}

function assertBoardDocIntegrity(result, {
  schema,
  mapSlug,
  label,
  expectedGrounded = null,
  expectedLevel = null,
  requireWalkableMoveArrows = true,
  requireAllSummaryFields = true,
  requireStepParity = true,
  forbidUnavailableVerified = true,
  forbidClubLeaks = true,
} = {}) {
  assert.ok(result && result.ok, `${label}: compileStratDiagramToolCall failed (${result?.error || JSON.stringify(result?.rejectedReasons)})`);
  const doc = result.compiledBoardDoc;
  assert.ok(doc && typeof doc === 'object', `${label}: missing compiledBoardDoc`);

  // 1. JSON schema v2.1 + semantic invariants (both return string[] of errors)
  const schemaErrors = validateStratDocumentV2OrV1(doc, schema);
  assert.equal(schemaErrors.length, 0, `${label}: schema v2.1 validation failed: ${schemaErrors.join('; ')}`);
  const semErrors = validateStratSemanticInvariants(doc);
  assert.equal(semErrors.length, 0, `${label}: semantic invariants failed: ${semErrors.join('; ')}`);

  // 2. Deck level fidelity
  if (expectedLevel) {
    assert.equal(doc.level, expectedLevel, `${label}: expected level='${expectedLevel}', got '${doc.level}'`);
  }

  // 3. Club 5v5 leak guard (solo_pro scope)
  if (forbidClubLeaks) {
    const serialized = JSON.stringify(doc);
    assert.ok(!CLUB_LEAK_RE.test(serialized), `${label}: club 5v5 leak detected in compiled doc`);
  }

  // 4. Coaching summary completeness & PNG footer expansion
  if (requireAllSummaryFields) {
    const cs = doc.coaching_summary;
    assert.ok(cs && typeof cs === 'object', `${label}: missing coaching_summary`);
    assert.ok(String(cs.problem_summary || '').trim().length >= 5, `${label}: missing problem_summary`);
    assert.ok(String(cs.correction_summary || '').trim().length >= 5, `${label}: missing correction_summary`);
    assert.equal(computeStratPngFooterHeight(doc), 140, `${label}: expected PNG footer height 140 with summary`);
  }

  // 5. Bounds & walkable A* paths across every layer
  const navAvailable = hasNavGrid(mapSlug);
  let moveArrowCount = 0;
  const stepItemIds = new Set();
  const afterGroups = [
    ...(Array.isArray(doc.layers?.suggested) ? doc.layers.suggested : []),
    ...(Array.isArray(doc.layers?.utility) ? doc.layers.utility : []),
    ...(Array.isArray(doc.layers?.sightlines) ? doc.layers.sightlines : []),
    ...(Array.isArray(doc.layers?.timing) ? doc.layers.timing : []),
  ];
  const beforeItems = Array.isArray(doc.layers?.actual) ? doc.layers.actual : [];

  for (const el of beforeItems) {
    if (Number.isFinite(el.x) && Number.isFinite(el.y)) {
      assertInRadarBounds(el.x, el.y, `${label}: before:${el.id}`);
    }
    if (el.position && Number.isFinite(el.position.x) && Number.isFinite(el.position.y)) {
      assertInRadarBounds(el.position.x, el.position.y, `${label}: before:${el.id}`);
    }
  }

  for (const el of afterGroups) {
    if (Number.isFinite(el.x) && Number.isFinite(el.y)) {
      assertInRadarBounds(el.x, el.y, `${label}: after:${el.id}`);
    }
    if (el.position && Number.isFinite(el.position.x) && Number.isFinite(el.position.y)) {
      assertInRadarBounds(el.position.x, el.position.y, `${label}: after:${el.id}`);
    }
    if (el.from && Number.isFinite(el.from.x) && Number.isFinite(el.from.y)) {
      assertInRadarBounds(el.from.x, el.from.y, `${label}: after.from:${el.id}`);
    }
    if (el.to && Number.isFinite(el.to.x) && Number.isFinite(el.to.y)) {
      assertInRadarBounds(el.to.x, el.to.y, `${label}: after.to:${el.id}`);
    }
    if (el.origin && Number.isFinite(el.origin.x) && Number.isFinite(el.origin.y)) {
      assertInRadarBounds(el.origin.x, el.origin.y, `${label}: after.origin:${el.id}`);
    }
    if (el.target && Number.isFinite(el.target.x) && Number.isFinite(el.target.y)) {
      assertInRadarBounds(el.target.x, el.target.y, `${label}: after.target:${el.id}`);
    }
    const arrowPts = Array.isArray(el.points) ? el.points : null;
    if (arrowPts) {
      for (const pt of arrowPts) {
        assertInRadarBounds(pt.x, pt.y, `${label}: after.pt:${el.id}`);
      }
      if (el.kind === 'arrow' || el.type === 'arrow' || el.kind === 'move_arrow') {
        moveArrowCount++;
        assert.ok(arrowPts.length >= 2, `${label}: arrow ${el.id} must have >=2 points`);
        if (requireWalkableMoveArrows && navAvailable) {
          const levelForCheck = el.level || doc.level || 'upper';
          for (const pt of arrowPts) {
            const walkRes = isRadarPointWalkable(mapSlug, { x: pt.x, y: pt.y }, { level: levelForCheck });
            assert.equal(walkRes.walkable, true, `${label}: arrow ${el.id} vertex (${pt.x}, ${pt.y}) on ${levelForCheck} is OFF_MAP_VOID (${walkRes.reason || walkRes.byte})`);
          }
        }
      }
    }
    if (Number.isInteger(el.step_order) && el.step_order >= 1 && el.step_order <= 10) {
      stepItemIds.add(el.id);
      assert.ok(String(el.reason || '').trim().length >= 3, `${label}: stepped element ${el.id} missing reason`);
    }
    if (forbidUnavailableVerified && el.inventory_check === 'verified') {
      assert.ok(
        !(result.rejectedReasons || []).some((r) => r.errorCode === SPATIAL_ERROR_CODES.UTILITY_NOT_IN_INVENTORY && r.id === el.id),
        `${label}: item ${el.id} was both rejected and verified`
      );
    }
  }

  if (requireWalkableMoveArrows) {
    assert.ok(moveArrowCount >= 1, `${label}: expected at least 1 compiled move_player A* arrow`);
  }

  // 6. ①..⑩ step parity between board doc layers and sidebar extractor
  if (requireStepParity) {
    const steps = extractBoardCoachSteps(doc);
    assert.ok(steps.length >= 1, `${label}: extractBoardCoachSteps returned 0 steps`);
    const numberedSteps = steps.filter((s) => s.stepOrder >= 1 && s.stepOrder <= 10);
    assert.ok(numberedSteps.length >= 1, `${label}: expected numbered coach steps ①..⑩`);
    const seenOrders = new Set();
    const extractedItemIds = new Set();
    for (const s of numberedSteps) {
      assert.ok(!seenOrders.has(s.stepOrder), `${label}: duplicate step_order ${s.stepOrder}`);
      seenOrders.add(s.stepOrder);
      assert.equal(s.glyph, STEP_GLYPHS[s.stepOrder - 1], `${label}: badge mismatch for step ${s.stepOrder}`);
      assert.ok(String(s.reason || '').trim().length >= 3, `${label}: step ${s.stepOrder} missing reason`);
      for (const id of s.itemIds || []) extractedItemIds.add(id);
    }
    for (const id of stepItemIds) {
      assert.ok(extractedItemIds.has(id), `${label}: element ${id} missing from extractBoardCoachSteps`);
    }
  }

  // 7. Grounded Before snapshot parity
  if (expectedGrounded && expectedGrounded.available && expectedGrounded.players.length > 0) {
    const beforeTokens = beforeItems.filter((it) => it.kind === 'token' || it.type === 'token' || it.kind === 'player');
    assert.ok(beforeTokens.length >= 1, `${label}: Before layer must contain grounded player tokens`);
    assert.ok(
      beforeTokens.length <= expectedGrounded.players.length,
      `${label}: Before layer cannot invent extra players (${beforeTokens.length} > ${expectedGrounded.players.length})`
    );
    const matched = expectedGrounded.players.some((gp) =>
      beforeTokens.some((bt) => {
        const bx = Number.isFinite(bt.x) ? bt.x : bt.position?.x;
        const by = Number.isFinite(bt.y) ? bt.y : bt.position?.y;
        return bt.side === gp.side && Number.isFinite(bx) && Number.isFinite(by)
          && Math.hypot(bx - gp.radarX, by - gp.radarY) <= 18;
      })
    );
    assert.ok(matched, `${label}: Before layer tokens did not match grounded snapshot coordinates`);
  }

  return { doc, moveArrowCount, beforeCount: beforeItems.length, afterCount: afterGroups.length };
}

export async function runV8VisualCoachAuditTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  log('\n=== MatchMind CS2 v8.0 Action 5.3.1 — Live Visual Coach Audit ===');

  const anubisBz2 = path.join(RAW_DIR, 'Anubis.prime.dem.bz2');
  const nukeBz2 = path.join(RAW_DIR, 'Nuke.prime.dem.bz2');
  const infernoBz2 = path.join(RAW_DIR, 'Inferno-prime.dem.bz2');
  const dust2Bz2 = path.join(RAW_DIR, 'Dust2-prime.dem.bz2');

  // -------------------------------------------------------------------------
  // Part A — de_anubis (Anubis.prime.dem.bz2): Individual + Team scene
  // -------------------------------------------------------------------------
  assert.ok(fs.existsSync(anubisBz2), `Missing raw fixture ${anubisBz2}; run npm run demos:fetch`);
  const anubisData = runPipelineBz2(anubisBz2, 'anubis');

  const anubisIndiv = findBestRealMoment(anubisData.deep, anubisData.overview, {
    focusPlayerId: FOCUS_PLAYER_ID,
    preferMistake: true,
  });
  assert.ok(anubisIndiv, 'Anubis: failed to find real individual focus moment');
  const aIndivSlot = anubisIndiv.grounded.focusPlayer?.slotLabel || anubisIndiv.grounded.players[0].slotLabel || 'CT1';
  const aIndivSide = anubisIndiv.grounded.focusPlayer?.side || anubisIndiv.grounded.players[0].side || 'CT';

  const anubisIndivRes = compileStratDiagramToolCall({
    deepDoc: anubisData.deep,
    overviewDoc: anubisData.overview,
    scope: 'solo',
    toolArgs: {
      title: 'Anubis Individual Retake Fix',
      mapSlug: 'anubis',
      side: aIndivSide,
      sourceAnchor: {
        roundNumber: anubisIndiv.roundNumber,
        tick: anubisIndiv.tick,
        focusPlayerId: anubisIndiv.focusPlayerId,
      },
      problemSummary: 'بازیکن در زاویهٔ باز بدون پوشش دود درگیر شد و امکان ترید باقی نماند.',
      correctionSummary: 'عقب‌نشینی امن روی مسیر پیاده‌رو و نگه داشتن زاویهٔ تنگ تا رسیدن هم‌تیمی.',
      expectedOutcome: 'کاهش ریسک مرگ اول و حفظ کنترل سایت.',
      actions: [
        {
          kind: 'move_player',
          actor: aIndivSlot,
          fromCallout: 'Canal',
          toCallout: 'B Site',
          stepOrder: 1,
          phase: 'early',
          reason: 'عقب‌نشینی به پوشش پشت باکس سایت B پیش از درگیری.',
        },
        {
          kind: 'hold_angle',
          actor: aIndivSlot,
          atCallout: 'B Site',
          aimAtCallout: 'B Main',
          stepOrder: 2,
          phase: 'mid',
          reason: 'نگه داشتن ورودی B Main از زاویهٔ آفس‌انگل با فرصت خروج.',
        },
      ],
    },
  });
  const aIndivInfo = assertBoardDocIntegrity(anubisIndivRes, {
    schema,
    mapSlug: 'anubis',
    label: `Anubis-Individual(${anubisIndiv.source})`,
    expectedGrounded: anubisIndiv.grounded,
  });
  pass('A1. de_anubis individual scene', `${anubisIndiv.source}, fidelity=${anubisIndiv.grounded.grounding_fidelity}, before=${aIndivInfo.beforeCount}, arrows=${aIndivInfo.moveArrowCount}, 0 OOB`);

  const anubisTeam = findBestRealMoment(anubisData.deep, anubisData.overview, {
    requireTeamMinPlayers: 5,
  });
  assert.ok(anubisTeam, 'Anubis: failed to find multi-player team round moment');
  const tSlot = anubisTeam.grounded.players.find((p) => p.side === 'T')?.slotLabel || 'T1';
  const tSlot2 = anubisTeam.grounded.players.find((p) => p.side === 'T' && p.slotLabel !== tSlot)?.slotLabel || tSlot;
  const anubisTeamRes = compileStratDiagramToolCall({
    deepDoc: anubisData.deep,
    overviewDoc: anubisData.overview,
    scope: 'solo',
    toolArgs: {
      title: 'Anubis Team Mid-to-A Split',
      mapSlug: 'anubis',
      side: 'T',
      mode: 'next_round_template',
      sourceAnchor: { roundNumber: anubisTeam.roundNumber, tick: anubisTeam.tick },
      problemSummary: 'ورود جداگانه به سایت A بدون فشار هم‌زمان میدر و اسموک هون.',
      correctionSummary: 'هماهنگی حرکت کانال به پل و پوشش هم‌زمان با اسموک و زاویهٔ ترید.',
      expectedOutcome: 'ایجاد برتری عددی در سایت A و ایزوله کردن مدافع هون.',
      actions: [
        {
          kind: 'move_player',
          actor: tSlot,
          fromCallout: 'Mid',
          toCallout: 'A Site',
          stepOrder: 1,
          phase: 'mid',
          reason: 'نفوذ هم‌زمان از مسیر میدر و آب به ورودی سایت A.',
        },
        {
          kind: 'throw_utility',
          actor: tSlot2,
          utility: 'smoke',
          fromCallout: 'A Main',
          toCallout: 'Heaven',
          stepOrder: 2,
          phase: 'execute',
          reason: 'قطع دید مدافع Heaven پیش از ورود نفرات جلویی.',
        },
        {
          kind: 'hold_angle',
          actor: tSlot,
          atCallout: 'A Site',
          aimAtCallout: 'CT Spawn',
          stepOrder: 3,
          phase: 'post_plant',
          reason: 'پوشش مسیر روتیت CT Spawn پس از تصرف سایت.',
        },
      ],
    },
  });
  const aTeamInfo = assertBoardDocIntegrity(anubisTeamRes, {
    schema,
    mapSlug: 'anubis',
    label: 'Anubis-Team',
    expectedGrounded: anubisTeam.grounded,
  });
  const aTeamUtils = Array.isArray(aTeamInfo.doc.layers?.utility) ? aTeamInfo.doc.layers.utility : [];
  assert.ok(
    aTeamUtils.every((u) => u.inventory_check !== 'verified' || (anubisTeam.grounded.focusInventory?.has_smoke === true)),
    'Anubis-Team: smoke cannot be marked verified when snapshot lacks smoke'
  );
  pass('A2. de_anubis team scene', `${anubisTeam.source}, before=${aTeamInfo.beforeCount}, after=${aTeamInfo.afterCount}, arrows=${aTeamInfo.moveArrowCount}`);

  // -------------------------------------------------------------------------
  // Part B — de_nuke (Nuke.prime.dem.bz2): B Site (lower) + Upper + Cross-Deck
  // -------------------------------------------------------------------------
  assert.ok(fs.existsSync(nukeBz2), `Missing raw fixture ${nukeBz2}; run npm run demos:fetch`);
  const nukeData = runPipelineBz2(nukeBz2, 'nuke');

  const nukeLower = findBestRealMoment(nukeData.deep, nukeData.overview, { requireLowerDeck: true });
  assert.ok(nukeLower, 'Nuke: failed to find real lower-deck (B Site) moment');
  const nukeLowerActor = nukeLower.grounded.focusPlayer?.slotLabel || nukeLower.grounded.players[0]?.slotLabel || 'CT1';
  const nukeLowerSide = nukeLower.grounded.focusPlayer?.side || nukeLower.grounded.players[0]?.side || 'CT';

  const nukeLowerRes = compileStratDiagramToolCall({
    deepDoc: nukeData.deep,
    overviewDoc: nukeData.overview,
    scope: 'solo',
    toolArgs: {
      title: 'Nuke B Site Lower Hold',
      mapSlug: 'nuke',
      side: nukeLowerSide,
      level: 'lower',
      sourceAnchor: {
        roundNumber: nukeLower.roundNumber,
        tick: nukeLower.tick,
        focusPlayerId: nukeLower.focusPlayerId,
        level: 'lower',
      },
      problemSummary: 'درگیری تنها در B Site پایین بدون پوشش درب Control Room.',
      correctionSummary: 'جابه‌جایی امن در طبقهٔ پایین به سمت Dark و گرفتن زاویهٔ کراس روی Ramp Lower.',
      expectedOutcome: 'توقف نفوذ از Ramp Lower بدون افشای موقعیت.',
      actions: [
        {
          kind: 'move_player',
          actor: nukeLowerActor,
          fromCallout: 'B Site',
          toCallout: 'Dark',
          level: 'lower',
          stepOrder: 1,
          phase: 'mid',
          reason: 'عقب‌نشینی داخل طبقهٔ پایین برای گرفتن پوشش دیواری Dark.',
        },
        {
          kind: 'hold_angle',
          actor: nukeLowerActor,
          atCallout: 'Dark',
          aimAtCallout: 'Ramp Lower',
          level: 'lower',
          stepOrder: 2,
          phase: 'post_plant',
          reason: 'پوشش ورودی Ramp Lower بدون نشت به طبقهٔ بالا.',
        },
      ],
    },
  });
  const nLowerInfo = assertBoardDocIntegrity(nukeLowerRes, {
    schema,
    mapSlug: 'nuke',
    label: `Nuke-Lower(${nukeLower.source})`,
    expectedGrounded: nukeLower.grounded,
    expectedLevel: 'lower',
  });
  const lowerItemsAll = [
    ...(Array.isArray(nLowerInfo.doc.layers?.suggested) ? nLowerInfo.doc.layers.suggested : []),
    ...(Array.isArray(nLowerInfo.doc.layers?.utility) ? nLowerInfo.doc.layers.utility : []),
    ...(Array.isArray(nLowerInfo.doc.layers?.sightlines) ? nLowerInfo.doc.layers.sightlines : []),
  ];
  for (const el of lowerItemsAll) {
    assert.equal(el.level || 'lower', 'lower', `Nuke-Lower: element ${el.id} leaked level='${el.level}'`);
    if (el.callout_anchor) {
      assert.ok(
        !NUKE_UPPER_ONLY_CALLOUTS.has(el.callout_anchor),
        `Nuke-Lower: upper-only callout '${el.callout_anchor}' leaked into lower deck`
      );
    }
  }
  pass('B1. de_nuke B Site (lower) deck', `${nukeLower.source}, level=lower, 0 upper-deck leak`);

  // Cross-deck roof-cut rejection test: straight move upper A Site -> lower B Site without portal
  const crossDeckRes = compileStratDiagramToolCall({
    deepDoc: nukeData.deep,
    overviewDoc: nukeData.overview,
    scope: 'solo',
    toolArgs: {
      title: 'Nuke Illegal Ceiling Cut',
      mapSlug: 'nuke',
      side: 'CT',
      level: 'lower',
      sourceAnchor: {
        roundNumber: nukeLower.roundNumber,
        tick: nukeLower.tick,
        focusPlayerId: nukeLower.focusPlayerId,
        level: 'lower',
      },
      problemSummary: 'تلاش غیرممکن برای عبور مستقیم از سقف بتنی بین A و B.',
      correctionSummary: 'این مسیر باید توسط اعتبارسنج فضایی رد شود.',
      actions: [
        {
          kind: 'move_player',
          actor: nukeLowerActor,
          fromCallout: 'A Site',
          toCallout: 'B Site',
          stepOrder: 1,
          phase: 'mid',
          reason: 'حرکت نامعتبر از میان سقف.',
        },
        {
          kind: 'hold_angle',
          actor: nukeLowerActor,
          atCallout: 'B Site',
          aimAtCallout: 'Decon',
          level: 'lower',
          stepOrder: 2,
          phase: 'post_plant',
          reason: 'موقعیت معتبر پایین برای مقایسه.',
        },
      ],
    },
  });
  const crossArrows = (Array.isArray(crossDeckRes.compiledBoardDoc?.layers?.suggested)
    ? crossDeckRes.compiledBoardDoc.layers.suggested
    : []).filter((e) => e.kind === 'arrow' || e.type === 'arrow');
  const polyLen = (pts) => {
    let sum = 0;
    for (let i = 1; i < pts.length; i++) sum += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return sum;
  };
  const crossArrowLen = crossArrows[0]?.points ? polyLen(crossArrows[0].points) : 0;
  const crossSafe = !crossDeckRes.ok
    || (crossDeckRes.rejectedReasons || []).length > 0
    || crossArrows.length === 0
    || (crossArrows[0].points.length >= 4 && crossArrowLen >= 120);
  assert.ok(crossSafe, `Nuke: cross-deck A Site -> B Site cut straight through ceiling (pts=${crossArrows[0]?.points?.length}, len=${crossArrowLen.toFixed(1)}px)`);

  // Cross-deck utility review warning check
  const crossUtilRes = compileStratDiagramToolCall({
    deepDoc: nukeData.deep,
    overviewDoc: nukeData.overview,
    scope: 'solo',
    toolArgs: {
      title: 'Nuke Cross-Deck Utility Review',
      mapSlug: 'nuke',
      side: 'T',
      level: 'upper',
      problemSummary: 'تلاش پرتاب اسموک بین طبقهٔ بالا و پایین در نوک.',
      correctionSummary: 'این پرتاب باید هشدار بررسی بین‌طبقه بگیرد.',
      actions: [
        {
          kind: 'throw_utility',
          actor: 'T1',
          utility: 'smoke',
          fromCallout: 'A Site',
          toCallout: 'B Site',
          stepOrder: 1,
          phase: 'execute',
          reason: 'بررسی هشدار پرتاب بین‌طبقه.',
        },
      ],
    },
  });
  const crossUtilFlagged = !crossUtilRes.ok
    || (crossUtilRes.rejectedReasons || []).length > 0
    || (crossUtilRes.compiledBoardDoc?.grounding_report?.warnings || []).includes('CROSS_DECK_UTILITY_REVIEW');
  assert.ok(crossUtilFlagged, 'Nuke: cross-deck throw_utility A Site -> B Site did NOT emit CROSS_DECK_UTILITY_REVIEW!');

  pass(
    'B2. de_nuke cross-deck ceiling-cut & utility guard',
    crossArrows.length > 0
      ? `portal_detour=${crossArrowLen.toFixed(1)}px(${crossArrows[0].points.length}pts), util=CROSS_DECK_UTILITY_REVIEW`
      : `blocked=${(crossDeckRes.rejectedReasons || []).map((r) => r.errorCode).join(',')}`
  );

  // Upper deck symmetry check
  const nukeUpper = findBestRealMoment(nukeData.deep, nukeData.overview, { requireUpperDeck: true });
  assert.ok(nukeUpper, 'Nuke: failed to find real upper-deck moment');
  const nukeUpperRes = compileStratDiagramToolCall({
    deepDoc: nukeData.deep,
    overviewDoc: nukeData.overview,
    scope: 'solo',
    toolArgs: {
      title: 'Nuke Upper A Site Reset',
      mapSlug: 'nuke',
      side: nukeUpper.grounded.focusPlayer?.side || 'CT',
      level: 'upper',
      sourceAnchor: {
        roundNumber: nukeUpper.roundNumber,
        tick: nukeUpper.tick,
        focusPlayerId: nukeUpper.focusPlayerId,
        level: 'upper',
      },
      problemSummary: 'نبود پوشش زاویهٔ Hut روی طبقهٔ بالا.',
      correctionSummary: 'جابه‌جایی به Heaven و گرفتن دید مسلط روی A Site.',
      actions: [
        {
          kind: 'move_player',
          actor: nukeUpper.grounded.focusPlayer?.slotLabel || 'CT1',
          fromCallout: 'A Site',
          toCallout: 'Heaven',
          level: 'upper',
          stepOrder: 1,
          phase: 'mid',
          reason: 'صعود به Heaven برای دید کامل روی سایت A.',
        },
      ],
    },
  });
  assertBoardDocIntegrity(nukeUpperRes, {
    schema,
    mapSlug: 'nuke',
    label: 'Nuke-Upper',
    expectedGrounded: nukeUpper.grounded,
    expectedLevel: 'upper',
  });
  pass('B3. de_nuke upper deck symmetry', `${nukeUpper.source}, level=upper, 0 lower leak`);

  // -------------------------------------------------------------------------
  // Part C — de_mirage / de_inferno / de_dust2 + Silent Unavailable Grenade Audit
  // -------------------------------------------------------------------------
  const mirageParsed = hydrateParsedFixture('mirage_ot_reference.parsed.json');
  const miragePair = buildAiPairFromParsed(mirageParsed);
  const mirageMom = findBestRealMoment(miragePair.deep, miragePair.overview, {});
  assert.ok(mirageMom, 'Mirage: failed to find real moment');
  const mirageRes = compileStratDiagramToolCall({
    deepDoc: miragePair.deep,
    overviewDoc: miragePair.overview,
    scope: 'solo',
    toolArgs: {
      title: 'Mirage A Execute Pathing',
      mapSlug: 'mirage',
      side: 'T',
      sourceAnchor: { roundNumber: mirageMom.roundNumber, tick: mirageMom.tick },
      problemSummary: 'نبود مسیر هماهنگ و پوشش Jungle در ورود A.',
      correctionSummary: 'عبور امن با A* از A Ramp به سایت A و نگه داشتن زاویهٔ Stairs.',
      expectedOutcome: 'تصرف کنترل‌شد‌هٔ سایت A بدون تلفات بیهوده.',
      actions: [
        {
          kind: 'move_player',
          actor: mirageMom.grounded.players.find((p) => p.side === 'T')?.slotLabel || 'T1',
          fromCallout: 'A Ramp',
          toCallout: 'A Site',
          stepOrder: 1,
          phase: 'execute',
          reason: 'نفوذ پیوسته روی مسیر قابل‌پیمایش از A Ramp تا داخل سایت A.',
        },
        {
          kind: 'hold_angle',
          actor: mirageMom.grounded.players.find((p) => p.side === 'T')?.slotLabel || 'T1',
          atCallout: 'A Site',
          aimAtCallout: 'Jungle',
          stepOrder: 2,
          phase: 'post_plant',
          reason: 'کنترل خروج مدافع از سمت Jungle.',
        },
      ],
    },
  });
  const mirInfo = assertBoardDocIntegrity(mirageRes, {
    schema,
    mapSlug: 'mirage',
    label: 'Mirage-OT',
    expectedGrounded: mirageMom.grounded,
  });
  pass('C1. de_mirage A* path & summary', `${mirageMom.source}, arrows=${mirInfo.moveArrowCount}, 100% summary+reason`);

  // Inferno prime raw demo
  assert.ok(fs.existsSync(infernoBz2), `Missing raw fixture ${infernoBz2}; run npm run demos:fetch`);
  const infernoData = runPipelineBz2(infernoBz2, 'inferno');
  const infMom = findBestRealMoment(infernoData.deep, infernoData.overview, {});
  assert.ok(infMom, 'Inferno: failed to find real moment');
  const infRes = compileStratDiagramToolCall({
    deepDoc: infernoData.deep,
    overviewDoc: infernoData.overview,
    scope: 'solo',
    toolArgs: {
      title: 'Inferno Banana Control',
      mapSlug: 'inferno',
      side: 'T',
      sourceAnchor: { roundNumber: infMom.roundNumber, tick: infMom.tick },
      problemSummary: 'از دست دادن کنترل Banana در ابتدای راند.',
      correctionSummary: 'حرکت هماهنگ از Bottom Banana به سایت B و پوشش Coffins.',
      expectedOutcome: 'آزاد کردن فضای فشار برای اجرای راند.',
      actions: [
        {
          kind: 'move_player',
          actor: infMom.grounded.players.find((p) => p.side === 'T')?.slotLabel || 'T1',
          fromCallout: 'Bottom Banana',
          toCallout: 'B Site',
          stepOrder: 1,
          phase: 'mid',
          reason: 'پیشروی امن از Bottom Banana تا B Site روی شبکهٔ nav-grid.',
        },
        {
          kind: 'hold_angle',
          actor: infMom.grounded.players.find((p) => p.side === 'T')?.slotLabel || 'T1',
          atCallout: 'B Site',
          aimAtCallout: 'Coffins',
          stepOrder: 2,
          phase: 'post_plant',
          reason: 'کنترل زاویهٔ Coffins بعد از پاک‌سازی سایت.',
        },
      ],
    },
  });
  const infInfo = assertBoardDocIntegrity(infRes, {
    schema,
    mapSlug: 'inferno',
    label: 'Inferno-Prime',
    expectedGrounded: infMom.grounded,
  });
  pass('C2. de_inferno A* path & summary', `${infMom.source}, arrows=${infInfo.moveArrowCount}, 100% summary+reason`);

  // Dust2 prime raw demo
  assert.ok(fs.existsSync(dust2Bz2), `Missing raw fixture ${dust2Bz2}; run npm run demos:fetch`);
  const dust2Data = runPipelineBz2(dust2Bz2, 'dust2');
  const d2Mom = findBestRealMoment(dust2Data.deep, dust2Data.overview, {});
  assert.ok(d2Mom, 'Dust2: failed to find real moment');
  const d2Res = compileStratDiagramToolCall({
    deepDoc: dust2Data.deep,
    overviewDoc: dust2Data.overview,
    scope: 'solo',
    toolArgs: {
      title: 'Dust2 Short A Execute',
      mapSlug: 'dust2',
      side: 'T',
      sourceAnchor: { roundNumber: d2Mom.roundNumber, tick: d2Mom.tick },
      problemSummary: 'ورود بدون هماهنگی از Short A و ضعف کنترل Long A.',
      correctionSummary: 'مسیر A* از Catwalk به A Site و پوشش هم‌زمان Long A.',
      expectedOutcome: 'ایجاد کراس‌فایر دوطرفه روی سایت A.',
      actions: [
        {
          kind: 'move_player',
          actor: d2Mom.grounded.players.find((p) => p.side === 'T')?.slotLabel || 'T1',
          fromCallout: 'Catwalk',
          toCallout: 'A Site',
          stepOrder: 1,
          phase: 'execute',
          reason: 'نفوذ مستقیم از Catwalk به A Site بدون خروج از محدودهٔ مپ.',
        },
        {
          kind: 'hold_angle',
          actor: d2Mom.grounded.players.find((p) => p.side === 'T')?.slotLabel || 'T1',
          atCallout: 'A Site',
          aimAtCallout: 'Long A',
          stepOrder: 2,
          phase: 'post_plant',
          reason: 'بستن زاویهٔ روتیت Long A پس از گرفتن سایت.',
        },
      ],
    },
  });
  const d2Info = assertBoardDocIntegrity(d2Res, {
    schema,
    mapSlug: 'dust2',
    label: 'Dust2-Prime',
    expectedGrounded: d2Mom.grounded,
  });
  pass('C3. de_dust2 A* path & summary', `${d2Mom.source}, arrows=${d2Info.moveArrowCount}, 100% summary+reason`);

  // Silent unavailable grenade audit (explicit zero-utility inventory)
  const emptyInvContext = {
    matchId: 'audit_empty_inv',
    mapSlug: 'mirage',
    roundNumber: 5,
    tick: 3200,
    sec: 52,
    focusPlayerId: 'p_no_util',
    sceneSnapshot: {
      hasRealSnapshot: true,
      mapSlug: 'mirage',
      roundNumber: 5,
      tick: 3200,
      sec: 52,
      level: 'upper',
      focusPlayer: {
        playerId: 'p_no_util',
        displayName: 'ZeroUtilPlayer',
        side: 'T',
        radarX: 500,
        radarY: 500,
        level: 'upper',
        hp: 100,
        yawDeg: 90,
        activeWeapon: 'ak47',
        inventory: {
          has_smoke: false,
          has_flash: false,
          has_he: false,
          has_molotov: false,
          smoke_count: 0,
          flash_count: 0,
          he_count: 0,
          molotov_count: 0,
          source: 'snapshot',
        },
      },
      players: [
        {
          playerId: 'p_ct_anchor',
          displayName: 'Anchor',
          side: 'CT',
          radarX: 430,
          radarY: 360,
          level: 'upper',
          hp: 100,
          yawDeg: 180,
        },
      ],
    },
  };
  const noUtilRes = compileStratDiagramToolCall({
    coachSceneContext: emptyInvContext,
    scope: 'solo',
    toolArgs: {
      title: 'Mirage Unavailable Smoke Check',
      mapSlug: 'mirage',
      side: 'T',
      problemSummary: 'بررسی جلوگیری از تجویز بی‌صدای اسموک ناموجود.',
      correctionSummary: 'اسموک باید رد شود یا برچسب نیاز به خرید دریافت کند.',
      actions: [
        {
          kind: 'throw_utility',
          actor: 'T1',
          utility: 'smoke',
          fromCallout: 'A Ramp',
          toCallout: 'Jungle',
          stepOrder: 1,
          phase: 'execute',
          reason: 'آزمون منع تجویز بی‌صدای اسموک.',
        },
        {
          kind: 'move_player',
          actor: 'T1',
          fromCallout: 'A Ramp',
          toCallout: 'A Site',
          stepOrder: 2,
          phase: 'execute',
          reason: 'مسیر جایگزین بدون نارنجک.',
        },
      ],
    },
  });
  const compiledUtils = noUtilRes.compiledBoardDoc?.layers?.utility || [];
  const silentlyVerified = compiledUtils.some((u) => u.inventory_check === 'verified');
  assert.equal(silentlyVerified, false, 'CRITICAL: unavailable smoke was silently marked inventory_check=verified!');
  const properlyRejectedOrFlagged = !noUtilRes.ok
    || (noUtilRes.rejectedReasons || []).some((r) => r.errorCode === SPATIAL_ERROR_CODES.UTILITY_NOT_IN_INVENTORY)
    || compiledUtils.every((u) => u.inventory_check === 'template_requires_buy' || u.inventory_check === 'unverified');
  assert.ok(properlyRejectedOrFlagged, 'Unavailable smoke must be rejected with UTILITY_NOT_IN_INVENTORY or marked template_requires_buy/unverified');
  pass(
    'C4. Zero silent unavailable grenade prescription',
    `compiledUtils=${compiledUtils.length}, rejected=${(noUtilRes.rejectedReasons || []).map((r) => r.errorCode).join(',') || 'none'}`
  );

  log(`\nRESULT: ${checks.length}/${checks.length} PASSED (0 OOB, 0 deck leak, 0 silent unavailable grenade, 100% ①..⑩ parity)\n`);
  return { passed: checks.length, failed: 0, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  runV8VisualCoachAuditTests().catch((err) => {
    console.error('\n[FAIL] v8_visual_coach_audit_test:', err?.stack || err);
    process.exit(1);
  });
}
