#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.1 Phase 5 Action 8.1.14
 * Golden Regression Suite (`v8_1_incident_scene_integrity_test.mjs`)
 *
 * Deterministic end-to-end verification across 3 maps (Nuke R6 Golden Case,
 * Anubis A Main, Mirage OT real parsed fixture):
 *   1. Nuke Round 6 (`Cpt.Benny14` / `shurdaslakt` / `NearMate` at `Trophy`/`Squeaky`,
 *      tick 43196):
 *      - `Before` (`layers.actual`) contains ONLY involved nearby players with
 *        accurate `T`/`CT` sides, `actor_id`, `display_name`, `role_tag`, `level`,
 *        and `inventory`; excludes distant Yard/Outside/Lower players.
 *      - Hard temporal & spatial utility filtering excludes `r6:u5` (Yard flash,
 *        ~26.6s prior), `r6:u2` (old HE), `r6:u1` (expired smoke), and lower-deck
 *        utility — BOTH when `anchorTick = 43196` AND when `anchorTick = null`.
 *      - `After` (`layers.suggested`) preserves all involved players (0 empty-token
 *        diagrams), routes `move_player` through `A*` (`nav_grids/de_nuke.json`)
 *        with zero blocking-wall crossings, aims `hold_angle` at `shurdaslakt` /
 *        `Squeaky` opening (never static `A Site` center), and locks `steps[]`
 *        (`actor_id`, `display_name`, `callout_anchor`, CS2 physics `225/250 u/s`
 *        rewriting impossible `3m / 0.5s` & bogus `Hut`).
 *      - Rejects LLM `beforeElements` (`BEFORE_ELEMENTS_FORBIDDEN_FOR_LLM`) and
 *        blocks speculative utility (`UTILITY_NOT_IN_INVENTORY` &
 *        `UTILITY_INVENTORY_UNVERIFIED_BLOCKED` on `victim_only`).
 *      - Client pipeline (`coach-actions.js` + `strat-board.js` + `strat-board-state.js`):
 *        never overrides server `layers.actual`, never turns `CT` into `T1`
 *        (`MISSING_TOKEN_SIDE`), renders CT as `#0ea5e9`, removes
 *        `.sb-fs-sidebar-edge-tab`, renders non-overlapping `.sb-fs-stage-hud`
 *        in `fa` (RTL) & `en` (LTR), shows player actor badges + linked token IDs,
 *        renders 12 unique SVG tool icons, and prevents club-5v5 leaks.
 *   2. Anubis A Main grounded incident scene (real nav-grid A*, inventory smoke OK
 *      vs missing molotov blocked, threat hold_angle, schema v2.1, zero club leaks).
 *   3. Mirage OT real reference fixture (`mirage_ot_reference.parsed.json` via
 *      `buildAiPairFromParsed`): legacy unverified inventory guard, temporal utility
 *      cutoff on real `r2:u1`, grounded Before/After compilation, schema & UI render.
 *
 * Run standalone: node demo-extractor/tests/v8_1_incident_scene_integrity_test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import { validateStratSemanticInvariants } from '../strat_schema_v2.mjs';
import { buildGroundedBeforeScene, collectRoundUtilityForMoment, selectSceneInvolvedPlayers } from '../../server/services/ai-tools/scene-grounding.js';
import { compileStratDiagramToolCall } from '../../server/services/ai-tools/strat-compiler.js';
import { doesSegmentCrossBlockingWall } from '../../server/services/ai-tools/spatial-validator.js';
import { resolveCalloutAnchor, resolveAngleDegBetweenPoints } from '../../server/services/ai-tools/callout-catalog.js';
import { validateCoachToolCall } from '../../server/services/ai-tools/registry.js';
import { resolveCoachSpacePolicy, validateCoachActionOwnershipAndScope } from '../../server/services/ai-tools/ownership-guard.js';
import { buildIncidentFrameWindow, MAX_INCIDENT_FRAME_BYTES } from '../../public/js/pages/matches/matches-data.js';
import { validateIncidentFrameInput } from '../../server/middleware/input-guard.js';
import {
  normalizeCoachProposalAction,
  openCoachStratDiagramOnBoard,
} from '../../public/js/components/coach-actions.js';
import {
  cloneStratDocSnapshot,
  convertCoachStratDiagramToBoardDoc,
  consumePendingStratBoardDraft,
  clearPendingStratBoardDraft,
  extractBoardCoachSteps,
  renderStratBoardHtml,
  renderStratBoardSvgMarkup,
} from '../../public/js/components/strat-board.js';
import { sanitizeCoachingSummaryV2 } from '../../public/js/components/strat-board-state.js';
import {
  STRAT_SCHEMA_V2_PATH,
  validateStratDocumentV2OrV1,
} from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLUB_LEAK_RE = /بهاره|فرتنگ|Bahareh|Fartang|CS2L-|کلاب دوستانه/i;
const STEP_GLYPHS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
const TOOL_IDS = ['pan', 'arrow', 'smoke', 'flash', 'molotov', 'he', 'utility_vector', 'token', 'sightline', 'text', 'select', 'eraser'];

function loadStratSchema() {
  return JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
}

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

function assertWalkableArrowPath(mapName, points, level, label) {
  assert.ok(Array.isArray(points) && points.length >= 2, `${label}: move_player arrow must have >=2 points`);
  for (let i = 1; i < points.length; i += 1) {
    const hit = doesSegmentCrossBlockingWall(mapName, points[i - 1], points[i], level, { forSight: false });
    assert.equal(hit, null, `${label}: arrow segment ${i} cuts blocking wall ${hit?.wallId || ''}`);
  }
}

function assertFullscreenUiIntegrity(boardDoc, { expectedActors = [], label = 'Board' } = {}) {
  const normDoc = cloneStratDocSnapshot(boardDoc);
  for (const [locale, expectedDir] of [['fa', 'rtl'], ['en', 'ltr']]) {
    const html = renderStratBoardHtml(
      {
        doc: normDoc,
        activeTool: 'select',
        isFullscreen: true,
        fsStepsOpen: true,
      },
      locale
    );

    // No duplicate edge tab button
    assert.ok(!html.includes('sb-fs-sidebar-edge-tab'), `${label} (${locale}): duplicate .sb-fs-sidebar-edge-tab must not render`);

    // Dedicated non-overlapping HUD strictly precedes pan/zoom stage
    const hudIdx = html.indexOf(`class="sb-fs-stage-hud" data-sb-fs-stage-hud dir="${expectedDir}"`);
    const ctrlIdx = html.indexOf(`data-sb-fs-left-controls dir="${expectedDir}"`);
    const badgeIdx = html.indexOf('class="sb-stage-compare-badge is-overlay"');
    const panelIdx = html.indexOf(`data-sb-fs-steps-panel dir="${expectedDir}"`);
    const pzIdx = html.indexOf('class="sb-fs-panzoom-stage');
    assert.ok(
      hudIdx > 0 && ctrlIdx > hudIdx && badgeIdx > ctrlIdx && panelIdx > badgeIdx && pzIdx > panelIdx,
      `${label} (${locale}): HUD element order broken`
    );

    // Exactly 2 buttons inside .sb-fs-left-controls (Coach Panel + Coach Steps)
    const leftBlockEnd = html.indexOf('</div>', ctrlIdx);
    const leftBlock = html.slice(ctrlIdx, leftBlockEnd);
    const btnCount = (leftBlock.match(/<button\b/g) || []).length;
    assert.equal(btnCount, 2, `${label} (${locale}): expected 2 HUD control buttons, got ${btnCount}`);

    // Actor badges rendered inside steps panel
    const panelBlock = html.slice(panelIdx, pzIdx);
    for (const actor of expectedActors) {
      assert.ok(panelBlock.includes(actor), `${label} (${locale}): missing step actor "${actor}"`);
    }

    // All 12 tool buttons exist with unique SVGs & proper bilingual labels
    const seenIcons = new Set();
    for (const tid of TOOL_IDS) {
      const m = html.match(new RegExp(`<button[^>]*data-sb-tool="${tid}"[^>]*>([\\s\\S]*?)</button>`));
      assert.ok(m, `${label} (${locale}): missing toolbar button "${tid}"`);
      const openTag = m[0].slice(0, m[0].indexOf('>') + 1);
      const titleM = openTag.match(/title="([^"]+)"/);
      const ariaM = openTag.match(/aria-label="([^"]+)"/);
      assert.ok(titleM && titleM[1].trim(), `${label} (${locale}): tool "${tid}" missing title`);
      assert.ok(ariaM && ariaM[1].trim(), `${label} (${locale}): tool "${tid}" missing aria-label`);
      if (locale === 'en') {
        assert.ok(!/[\u0600-\u06FF]/.test(titleM[1]), `${label} (en): Persian leak in tool title for "${tid}"`);
        assert.ok(!/[\u0600-\u06FF]/.test(ariaM[1]), `${label} (en): Persian leak in aria-label for "${tid}"`);
      }
      assert.ok(m[1].includes('class="sb-tool-svg"'), `${label} (${locale}): tool "${tid}" missing .sb-tool-svg`);
      seenIcons.add(m[1].replace(/^[\s\S]*?<svg[^>]*>|<\/svg>[\s\S]*$/g, ''));
    }
    assert.equal(seenIcons.size, TOOL_IDS.length, `${label} (${locale}): expected 12 unique SVG tool icons`);
    assert.ok(!CLUB_LEAK_RE.test(html), `${label} (${locale}): club-5v5 leak in fullscreen HTML`);
  }
}

/**
 * Builds the exact Golden Case Nuke Round 6 dataset per docs/archive/V8_1_GOLDEN_CASE_NUKE_R6.md.
 * World coords calibrated cleanly with de_nuke radar_meta (-3453, 2887, scale 7, z_threshold -495):
 *   radarX = (worldX - (-3453)) / 7, radarY = (2887 - worldY) / 7
 *   - Cpt.Benny14 (T, Trophy):   (-150.4, -645.9, -415) -> ~(471.8, 504.7)
 *   - shurdaslakt (CT, Squeaky): ( 231.1, -1037.9, -415) -> ~(526.3, 560.7)
 *   - NearMate (T, Trophy-Radio):(-292.0, -490.0, -415) -> ~(451.6, 482.4), ~5.12m straight / ~11m path
 *   - Far Yard_T (T, Outside):   ( 900.0, -1900.0, -415) -> ~(621.9, 683.9), >30m away -> excluded
 *   - Far Outside_CT (CT, Red):  (1550.0, -2100.0, -415) -> ~(714.7, 712.4), >40m away -> excluded
 *   - Lower_B_CT (CT, B Site):   (-100.0, -700.0, -720) -> lower deck z < -495 -> excluded
 */
function buildGoldenNukeR6Fixture() {
  const quant = 0.25;
  const anchorTick = 43196;
  const playersMeta = [
    { pid: 'steam:76561199571071007', sid: '76561199571071007', name: 'Cpt.Benny14', side: 'T', x: -150.4, y: -645.9, z: -415, yaw: -45, weapon: 'weapon_ak47', dieAfter: true },
    { pid: 'steam:76561199026709796', sid: '76561199026709796', name: 'shurdaslakt', side: 'CT', x: 231.1, y: -1037.9, z: -415, yaw: 135, weapon: 'weapon_m4a1_silencer' },
    { pid: 'steam:76561199111111111', sid: '76561199111111111', name: 'NearMate', side: 'T', x: -292.0, y: -490.0, z: -415, yaw: -40, weapon: 'weapon_ak47' },
    { pid: 'steam:76561199222222222', sid: '76561199222222222', name: 'Yard_T', side: 'T', x: 900.0, y: -1900.0, z: -415, yaw: 0, weapon: 'weapon_ak47' },
    { pid: 'steam:76561199333333333', sid: '76561199333333333', name: 'Outside_CT', side: 'CT', x: 1550.0, y: -2100.0, z: -415, yaw: 180, weapon: 'weapon_awp' },
    { pid: 'steam:76561199444444444', sid: '76561199444444444', name: 'Lower_B_CT', side: 'CT', x: -100.0, y: -700.0, z: -720, yaw: 90, weapon: 'weapon_m4a1_silencer' },
  ];

  const snapshots_by_player = playersMeta.map((p) => ({
    player_id: p.pid,
    columns: ['tick', 'x_q', 'y_q', 'z_q', 'yaw_tenths', 'pitch_tenths', 'health', 'armor', 'alive', 'active_weapon', 'money', 'equipment_value'],
    rows: [
      [anchorTick - 128, Math.round(p.x / quant), Math.round(p.y / quant), Math.round(p.z / quant), Math.round(p.yaw * 10), 0, 100, 100, 1, p.weapon, 2100, 4100],
      [anchorTick - 8, Math.round(p.x / quant), Math.round(p.y / quant), Math.round(p.z / quant), Math.round(p.yaw * 10), 0, 100, 100, 1, p.weapon, 2100, 4100],
      [anchorTick + 16, Math.round(p.x / quant), Math.round(p.y / quant), Math.round(p.z / quant), Math.round(p.yaw * 10), 0, p.dieAfter ? 0 : 100, 100, p.dieAfter ? 0 : 1, p.weapon, 2100, 4100],
    ],
  }));

  const deepDoc = {
    match: { map: 'de_nuke' },
    tick_rate: 64,
    coordinate_system: { map_name: 'de_nuke', quantization_game_units: quant },
    replay_asset: { tickrate: 64, format: 'mmr1', version: 1 },
    inventory_scope: 'all_alive',
    player_index: playersMeta.map((p) => ({
      player_id: p.pid,
      steamid: p.sid,
      name: p.name,
      display_name: p.name,
      team_id: p.side === 'CT' ? 'team_ct' : 'team_t',
      starting_side: p.side,
      side: p.side,
    })),
    players: playersMeta.map((p) => ({
      player_id: p.pid,
      display_name: p.name,
      side: p.side,
    })),
    rounds: [
      {
        round_number: 6,
        side_by_team: { team_ct: 'CT', team_t: 'T' },
        boundaries: { live_start_tick: 40675 },
        snapshots_by_player,
        events: [
          {
            id: 'r6:e77',
            type: 'kill',
            tick: anchorTick,
            actor_id: 'steam:76561199026709796',
            side: 'CT',
            area_callout: 'Squeaky',
            target_area_callout: 'Trophy',
            position: { x: 231.1, y: -1037.9, z: -415 },
            radar_position: { x: 526.3, y: 560.7, level: 'upper' },
            target_ids: ['steam:76561199571071007'],
            target_position: { x: -150.4, y: -645.9, z: -415 },
            target_radar_position: { x: 471.8, y: 504.7, level: 'upper' },
            data: {
              attacker_side: 'CT',
              victim_side: 'T',
              support_teammate_ids: ['steam:76561199111111111'],
              teammate_utility_by_id: {
                'steam:76561199111111111': ['weapon_smokegrenade'], // Intentionally NO flashbang
              },
              death_inventory: ['weapon_molotov'],
            },
          },
          // r6:u1 explicit smoke expire at 42733 (~7.2s before death)
          {
            type: 'smoke',
            tick: 41800,
            radar_position: { x: 520, y: 550, level: 'upper' },
            data: { end_tick: 42733 },
          },
        ],
        utility_throws: [
          // r6:u5: CT flashbang in Yard (~26.6s before death)
          {
            throw_id: 'r6:u5',
            player_id: 'steam:76561199333333333',
            side: 'CT',
            utility_type: 'flashbang',
            throw_tick: 41388,
            detonate_tick: 41492,
            start_radar_position: { x: 558.6, y: 677.3, level: 'upper' },
            end_radar_position: { x: 504.4, y: 739.9, level: 'upper' },
          },
          // r6:u2: T HE grenade (~29.4s before death)
          {
            throw_id: 'r6:u2',
            player_id: 'steam:76561199571071007',
            side: 'T',
            utility_type: 'hegrenade',
            throw_tick: 41212,
            detonate_tick: 41316,
            start_radar_position: { x: 470.0, y: 500.0, level: 'upper' },
            end_radar_position: { x: 525.0, y: 555.0, level: 'upper' },
          },
          // r6:u1: T smoke expired at 42733 (~7.2s before death)
          {
            throw_id: 'r6:u1',
            player_id: 'steam:76561199571071007',
            side: 'T',
            utility_type: 'smokegrenade',
            throw_tick: 41700,
            detonate_tick: 41800,
            start_radar_position: { x: 475.0, y: 505.0, level: 'upper' },
            end_radar_position: { x: 520.0, y: 550.0, level: 'upper' },
          },
          // Lower-deck smoke directly under Trophy -> wrong deck, must be dropped
          {
            throw_id: 'r6:u_lower',
            player_id: 'steam:76561199444444444',
            side: 'CT',
            utility_type: 'smokegrenade',
            throw_tick: 42900,
            detonate_tick: 43000,
            start_radar_position: { x: 472.0, y: 505.0, level: 'lower' },
            end_radar_position: { x: 480.0, y: 510.0, level: 'lower' },
          },
        ],
      },
    ],
  };

  return { deepDoc, anchorTick };
}

export async function runV81IncidentSceneIntegrityTests({ quiet = false } = {}) {
  const schema = loadStratSchema();
  const nowIso = '2026-12-31T12:00:00.000Z';
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    if (!quiet) console.log(`  [PASS] ${name}${detail ? ` (${detail})` : ''}`);
  };

  try {
    // =======================================================================
    // CASE 1 — Nuke Round 6 Golden Case (docs/archive/V8_1_GOLDEN_CASE_NUKE_R6.md)
    // =======================================================================
    const { deepDoc: nukeDeep, anchorTick: nukeTick } = buildGoldenNukeR6Fixture();

    // 1A. Replay slice -> incidentFrame bridge & validation (<= 64 KB)
    const rawIncidentFrame = buildIncidentFrameWindow(nukeDeep, {
      matchId: 'golden_nuke_r6',
      mapName: 'de_nuke',
      roundNumber: 6,
      anchorTick: nukeTick,
    });
    assert.ok(rawIncidentFrame, 'buildIncidentFrameWindow must return Nuke R6 slice');
    const incBytes = Buffer.byteLength(JSON.stringify(rawIncidentFrame), 'utf8');
    assert.ok(incBytes <= MAX_INCIDENT_FRAME_BYTES, `incidentFrame exceeded 64KB budget (${incBytes})`);
    const incidentFrame = validateIncidentFrameInput(rawIncidentFrame);
    assert.ok(incidentFrame && incidentFrame.players.length === 6);
    pass('1A. Nuke R6 replay -> incidentFrame extraction & 64KB guard passed', `${incBytes} B`);

    // 1B. Grounded Before scene (with anchorTick = 43196 AND anchorTick = null)
    const beforeWithTick = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      deepDoc: nukeDeep,
      incidentFrame,
      anchor: {
        roundNumber: 6,
        tick: nukeTick,
        focusPlayerId: 'steam:76561199571071007',
        callout: 'Trophy',
      },
      locale: 'fa',
    });
    assert.equal(beforeWithTick.available, true);
    assert.equal(beforeWithTick.frame_source, 'incident_frame');
    assert.equal(beforeWithTick.inventory_scope, 'all_alive');
    assert.equal(beforeWithTick.level, 'upper');
    assert.ok(beforeWithTick.tick <= nukeTick, 'Pre-death snapshot tick (<=43196) must be selected');

    const beforeTokens = beforeWithTick.layers.actual.filter((el) => el.kind === 'token');
    const beforeNames = beforeTokens.map((t) => t.display_name).sort();
    assert.deepEqual(beforeNames, ['Cpt.Benny14', 'NearMate', 'shurdaslakt'], `Unexpected Before players: ${beforeNames.join(',')}`);

    const bennyTok = beforeTokens.find((t) => t.display_name === 'Cpt.Benny14');
    const shurdTok = beforeTokens.find((t) => t.display_name === 'shurdaslakt');
    const mateTok = beforeTokens.find((t) => t.display_name === 'NearMate');
    assert.equal(bennyTok.side, 'T');
    assert.equal(bennyTok.role_tag, 'victim');
    assert.ok(Math.hypot(bennyTok.x - 471.8, bennyTok.y - 504.7) < 2.0, `Cpt.Benny14 pos mismatch (${bennyTok.x},${bennyTok.y})`);
    assert.equal(shurdTok.side, 'CT');
    assert.equal(shurdTok.role_tag, 'killer');
    assert.ok(Math.hypot(shurdTok.x - 526.3, shurdTok.y - 560.7) < 2.0, `shurdaslakt pos mismatch (${shurdTok.x},${shurdTok.y})`);
    assert.equal(mateTok.side, 'T');
    assert.equal(mateTok.role_tag, 'trade_candidate');
    assert.equal(mateTok.inventory?.has_smoke, true);
    assert.equal(mateTok.inventory?.has_flash, 0, 'NearMate verified to have NO flashbang');

    // Distant & lower-deck players must be excluded
    assert.ok(!beforeNames.includes('Yard_T') && !beforeNames.includes('Outside_CT') && !beforeNames.includes('Lower_B_CT'));

    // Zero unrelated/expired utility (r6:u5 Yard flash, r6:u2 old HE, r6:u1 expired smoke, lower smoke)
    assert.equal(beforeWithTick.layers.utility.length, 0, `Expected 0 active utilities in Nuke R6 Before, got ${JSON.stringify(beforeWithTick.layers.utility)}`);

    // Even when anchorTick is null (e.g. legacy/snapshot-free deepDoc), utility MUST NEVER dump full-round throws (r6:u5 etc.)
    const nukeDeepNoSnaps = {
      ...nukeDeep,
      rounds: [{ ...nukeDeep.rounds[0], snapshots_by_player: [] }],
    };
    const noTickScene = buildGroundedBeforeScene({
      mapSlug: 'nuke',
      deepDoc: nukeDeepNoSnaps,
      anchor: { roundNumber: 6, tick: null, focusPlayerId: 'steam:76561199571071007' },
      locale: 'en',
    });
    assert.equal(noTickScene.layers.utility.length, 0, 'anchorTick=null must emit 0 utilities');
    assert.ok(noTickScene.warnings.includes('UTILITY_ANCHOR_TICK_MISSING'), 'anchorTick=null must warn UTILITY_ANCHOR_TICK_MISSING');
    const directUtilCheck = collectRoundUtilityForMoment({
      roundObj: nukeDeep.rounds[0],
      anchorTick: null,
      tickrate: 64,
      mapName: 'de_nuke',
      isMultiLevel: true,
      involvedPlayers: beforeWithTick.players,
    });
    assert.equal(directUtilCheck.utilityVectors.length, 0);
    assert.equal(directUtilCheck.activeUtility.length, 0);
    assert.ok(directUtilCheck.warnings.includes('UTILITY_ANCHOR_TICK_MISSING'));
    pass('1B. Nuke R6 Before integrity: 3 involved players, 0 distant players, 0 r6:u5/r6:u2/r6:u1 leaks with & without anchorTick');

    // 1C. Negative guards: LLM beforeElements, blind A Site hold_angle, missing flash & legacy victim_only
    const llmBeforeReject = validateCoachToolCall(
      {
        name: 'draw_strat_diagram',
        arguments: {
          mapSlug: 'nuke',
          side: 'T',
          title: 'Forged Before Attempt',
          problemSummary: 'Forged problem summary.',
          correctionSummary: 'Forged correction summary.',
          beforeElements: [{ type: 'player', side: 'T', x: 500, y: 500, level: 'upper', label: 'T1' }],
          actions: [{ step: 1, side: 'T', kind: 'move_player', actorLabel: mateTok.actor_id, fromCallout: 'Radio', toCallout: 'Trophy', reason: 'Close trade.' }],
        },
      },
      { fromLlm: true }
    );
    assert.equal(llmBeforeReject.ok, false);
    assert.equal(llmBeforeReject.errorCode, 'BEFORE_ELEMENTS_FORBIDDEN_FOR_LLM');

    const blindHoldReject = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Blind A Site',
        sourceAnchor: { roundNumber: 6, tick: nukeTick, focusPlayerId: 'steam:76561199571071007', callout: 'Trophy' },
        actions: [{ step: 1, side: 'T', kind: 'hold_angle', actorLabel: mateTok.actor_id, atCallout: 'Trophy', aimAtCallout: 'A Site', reason: 'Blind aim at A Site center.' }],
      },
      deepDoc: nukeDeep,
      incidentFrame,
      nowIso,
    });
    assert.equal(blindHoldReject.ok, false);
    assert.ok(blindHoldReject.rejectedReasons.some((r) => r.errorCode === 'HOLD_ANGLE_TARGET_REQUIRED'));

    // Missing flash in all_alive -> UTILITY_NOT_IN_INVENTORY & 0 flash utility_vector & inventory_note
    const missingFlashRes = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Missing Flash',
        sourceAnchor: { roundNumber: 6, tick: nukeTick, focusPlayerId: 'steam:76561199571071007', callout: 'Trophy' },
        actions: [{ step: 1, side: 'T', kind: 'throw_utility', actorLabel: mateTok.actor_id, grenade: 'flash', fromCallout: 'Radio', toCallout: 'Squeaky', reason: 'Speculative flash without inventory.' }],
      },
      deepDoc: nukeDeep,
      incidentFrame,
      locale: 'en',
      nowIso,
    });
    assert.equal(missingFlashRes.ok, false);
    assert.ok(missingFlashRes.rejectedReasons.some((r) => r.errorCode === 'UTILITY_NOT_IN_INVENTORY'));
    assert.equal((missingFlashRes.compiledBoardDoc?.layers?.utility || []).filter((u) => u.grenade === 'flash').length, 0);
    assert.ok(missingFlashRes.groundingReport?.inventory_note, 'Missing flash must produce grounding_report.inventory_note');

    // Legacy victim_only demo -> UTILITY_INVENTORY_UNVERIFIED_BLOCKED & Persian note
    const victimOnlyNuke = structuredClone(nukeDeep);
    delete victimOnlyNuke.inventory_scope;
    delete victimOnlyNuke.rounds[0].events[0].data.teammate_utility_by_id;
    const victimOnlyRes = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Victim Only',
        sourceAnchor: { roundNumber: 6, tick: nukeTick, focusPlayerId: 'steam:76561199571071007', callout: 'Trophy' },
        actions: [{ step: 1, side: 'T', kind: 'throw_utility', actorLabel: mateTok.actor_id, grenade: 'flash', fromCallout: 'Radio', toCallout: 'Squeaky', reason: 'Speculative flash on victim_only demo.' }],
      },
      deepDoc: victimOnlyNuke,
      incidentFrame,
      locale: 'fa',
      nowIso,
    });
    assert.equal(victimOnlyRes.ok, false);
    assert.ok(victimOnlyRes.rejectedReasons.some((r) => r.errorCode === 'UTILITY_INVENTORY_UNVERIFIED_BLOCKED'));
    assert.equal((victimOnlyRes.compiledBoardDoc?.layers?.utility || []).length, 0);
    assert.ok(/[\u0600-\u06FF]/.test(victimOnlyRes.groundingReport?.inventory_note || ''), 'Expected Persian inventory_note for victim_only');
    pass('1C. Nuke R6 negative guards: beforeElements blocked, blind hold blocked, missing/unverified flash blocked');

    // 1D. Positive Nuke R6 compilation: Delta-on-Before + A* + Threat Hold + Locked Steps
    const nukeActionCheck = validateCoachToolCall(
      {
        name: 'draw_strat_diagram',
        arguments: {
          mapSlug: 'nuke',
          side: 'T',
          title: 'Nuke R6 Trophy Trade Fix',
          problemSummary: 'Trophy entry died exposed; Hut trade support arrived too late.',
          correctionSummary: 'NearMate slides 3m / 0.5s from Radio into Trophy and holds shurdaslakt.',
          expectedOutcome: 'Instant crossfire trade vs Squeaky push without over-peeking A Site.',
          sourceAnchor: { matchId: 'golden_nuke_r6', roundNumber: 6, tick: nukeTick, focusPlayerId: 'steam:76561199571071007', callout: 'Trophy' },
          actions: [
            {
              step: 1,
              side: 'T',
              kind: 'move_player',
              actorLabel: mateTok.actor_id,
              fromCallout: 'Radio',
              toCallout: 'Trophy',
              reason: 'Slide 3m / 0.5s inside Hut to tighten Trophy trade distance.',
            },
            {
              step: 2,
              side: 'T',
              kind: 'hold_angle',
              actorLabel: mateTok.actor_id,
              atCallout: 'Trophy',
              targetActorId: 'shurdaslakt',
              reason: 'Hold tight angle from Hut onto Squeaky doorway for shurdaslakt peek.',
            },
          ],
        },
      },
      { fromLlm: true }
    );
    assert.equal(nukeActionCheck.ok, true, `Nuke R6 LLM action validation failed: ${nukeActionCheck.reason}`);

    const soloPolicy = resolveCoachSpacePolicy({ role: 'public_user', isLobbyMember: false, player: { id: 'fb_nuke', name: 'Cpt.Benny14' } }, 'personal', 'personal');
    const ownRes = validateCoachActionOwnershipAndScope(nukeActionCheck, {
      spacePolicy: soloPolicy,
      matchCatalog: new Map([['golden_nuke_r6', { minRound: 1, maxRound: 16, source: 'personal' }]]),
    });
    assert.equal(ownRes.ok, true);

    const nukeCompiled = compileStratDiagramToolCall({
      toolArgs: nukeActionCheck.args,
      deepDoc: nukeDeep,
      incidentFrame,
      locale: 'en',
      nowIso,
    });
    assert.equal(nukeCompiled.ok, true, `Nuke R6 compile failed: ${JSON.stringify(nukeCompiled.rejectedReasons)}`);
    const nukeDoc = nukeCompiled.compiledBoardDoc;
    assert.deepEqual(validateStratDocumentV2OrV1(nukeDoc, schema), [], 'Nuke R6 must pass strat.schema.v2.json');
    assert.deepEqual(validateStratSemanticInvariants(nukeDoc), [], 'Nuke R6 must pass semantic invariants');

    // Delta-on-Before: After MUST retain all 3 involved tokens & keep shurdaslakt strictly CT
    const sugTokens = nukeDoc.layers.suggested.filter((el) => el.kind === 'token');
    assert.equal(sugTokens.length, 3, `After must contain all 3 involved players, got ${sugTokens.length}`);
    const sugShurd = sugTokens.find((t) => t.display_name === 'shurdaslakt');
    const sugBenny = sugTokens.find((t) => t.display_name === 'Cpt.Benny14');
    const sugMate = sugTokens.find((t) => t.display_name === 'NearMate');
    assert.ok(sugShurd && sugShurd.side === 'CT' && sugShurd.actor_id === shurdTok.actor_id, 'shurdaslakt must stay CT in After');
    assert.ok(sugBenny && sugBenny.side === 'T', 'Cpt.Benny14 must stay T in After');
    assert.ok(sugMate && sugMate.side === 'T', 'NearMate must stay T in After');

    // A* wall-avoidance check on move_player arrow
    const nukeArrow = nukeDoc.layers.suggested.find((el) => el.kind === 'arrow');
    assertWalkableArrowPath('de_nuke', nukeArrow?.points, 'upper', 'Nuke-R6');

    // Threat-targeted hold_angle aims toward shurdaslakt / Squeaky (never static A Site center)
    const nukeCone = nukeDoc.layers.sightlines.find((el) => el.id.startsWith('act_hold_'));
    assert.ok(nukeCone, 'Expected hold_angle sightline cone');
    const aSiteAnchor = resolveCalloutAnchor('de_nuke', 'A Site', 'upper');
    const aSiteDeg = resolveAngleDegBetweenPoints(nukeCone.position, { x: aSiteAnchor.radarX, y: aSiteAnchor.radarY });
    const shurdDeg = resolveAngleDegBetweenPoints(nukeCone.position, { x: 526.3, y: 560.7 });
    const diffSite = Math.abs(((nukeCone.angle_deg - aSiteDeg + 540) % 360) - 180);
    const diffShurd = Math.abs(((nukeCone.angle_deg - shurdDeg + 540) % 360) - 180);
    assert.ok(diffSite > 15, `Cone (${nukeCone.angle_deg}°) must NOT aim at static A Site center (${aSiteDeg}°)`);
    assert.ok(
      diffShurd < 25 || nukeCompiled.warnings.includes('HOLD_ANGLE_REDIRECTED_TO_OPENING'),
      `Cone (${nukeCone.angle_deg}°) must target shurdaslakt (${shurdDeg}°) or A* doorway opening`
    );

    // Zero r6:u5/r6:u2/r6:u1 or speculative utility in Nuke R6 layers
    assert.equal((nukeDoc.layers.utility || []).length, 0, 'Zero unverified utilities in After');

    // Server-locked steps telemetry: real actor_id/display_name/side, Trophy anchor, realistic physics (>=0.63s for 3m), no Hut contradiction
    const nukeSteps = nukeDoc.coaching_summary?.steps || [];
    assert.equal(nukeSteps.length, 2);
    assert.ok(nukeCompiled.warnings.includes('STEP_TELEMETRY_LOCKED'), 'Expected STEP_TELEMETRY_LOCKED');
    for (const st of nukeSteps) {
      assert.equal(st.actor_id, 'steam:76561199111111111');
      assert.equal(st.actor_label, mateTok.actor_id);
      assert.equal(st.display_name, 'NearMate');
      assert.equal(st.side, 'T');
      assert.ok(!/\bHut\b/i.test(st.reason || ''), `Wrong callout "Hut" survived in step ${st.step_order}: ${st.reason}`);
    }
    assert.ok(nukeSteps[0].distance_m > 0 && nukeSteps[0].walkable_path_m >= nukeSteps[0].distance_m);
    assert.ok(nukeSteps[0].travel_sec >= 0.63, `Unrealistic CS2 travel_sec ${nukeSteps[0].travel_sec}`);
    assert.ok(!/\b3m\s*\/\s*0\.5s\b/i.test(nukeSteps[0].reason || ''), `Impossible 3m / 0.5s survived: ${nukeSteps[0].reason}`);
    assert.ok(/Trophy/i.test(nukeSteps[0].reason || ''), `Locked callout Trophy missing: ${nukeSteps[0].reason}`);
    assert.ok(!/\bHut\b/i.test(nukeDoc.coaching_summary?.problem_summary || ''), 'Contradictory Hut survived in problem_summary');
    assert.ok(!CLUB_LEAK_RE.test(JSON.stringify(nukeDoc)), 'Club-5v5 leak found in Nuke R6 compiled doc');
    pass('1D. Nuke R6 After verified: 3/3 tokens, CT shurdaslakt preserved, A* clear, threat cone, physics locked');

    // 1E. Client Pipeline: coach-actions zero override + strat-board CT color & missing-side guard + fullscreen UI
    const poisonedProposal = {
      id: 'prop_nuke_r6',
      toolName: 'draw_strat_diagram',
      scope: 'personal',
      compiledBoardDoc: nukeDoc,
      args: {
        mapSlug: 'nuke',
        side: 'T',
        title: nukeDoc.title,
        // Adversarial/stale client override attempt that previously wiped grounded tokens
        beforeElements: [
          { type: 'player', side: 'T', x: 100, y: 100, label: 'DecoyWrong' },
        ],
        elements: [
          { type: 'player', side: 'T', x: 200, y: 200, label: 'T1' },
        ],
      },
    };
    const normProp = normalizeCoachProposalAction(poisonedProposal, 0, { publicUser: true, lobbyMember: false });
    assert.ok(normProp, 'normalizeCoachProposalAction must accept valid Nuke R6 proposal');
    assert.ok(!normProp.args.beforeElements.some((e) => e.label === 'DecoyWrong'), 'Server compiled actual layer must NOT be overridden by raw beforeElements');
    assert.equal(normProp.args.beforeElements.filter((e) => e.kind === 'token' || e.type === 'player').length, 3, 'All 3 server Before tokens must survive client preview normalization');
    assert.ok(normProp.args.beforeElements.some((e) => e.display_name === 'shurdaslakt' && e.side === 'CT'), 'shurdaslakt CT token must survive normalization');

    // Open board handoff via RAM-only pending draft -> compiled layers preserved verbatim
    let navigatedTarget = '';
    clearPendingStratBoardDraft();
    const opened = openCoachStratDiagramOnBoard(poisonedProposal, {
      publicUser: true,
      lobbyMember: false,
      router: { navigate: (url) => { navigatedTarget = url; } },
      locale: 'fa',
    });
    assert.equal(opened, true);
    assert.ok(navigatedTarget.startsWith('/lineups'));
    const stagedDoc = consumePendingStratBoardDraft('personal');
    assert.ok(stagedDoc, 'Expected RAM-only staged draft for personal board');
    assert.equal(stagedDoc.beforeItems.filter((e) => e.kind === 'token').length, 3);
    assert.equal(stagedDoc.items.filter((e) => e.kind === 'token').length, 3);
    assert.ok(!stagedDoc.beforeItems.some((e) => e.label === 'DecoyWrong' || e.display_name === 'DecoyWrong'));
    assert.ok(stagedDoc.items.some((e) => e.display_name === 'shurdaslakt' && e.side === 'CT' && e.label !== 'T1'));

    // Missing side fallback guard: convertCoachStratDiagramToBoardDoc must NEVER silently coerce side-less token to T1
    const noSideDoc = convertCoachStratDiagramToBoardDoc({
      mapSlug: 'nuke',
      side: 'T',
      title: 'Missing Side Guard',
      elements: [{ type: 'token', x: 526, y: 560, display_name: 'shurdaslakt', level: 'upper' }],
    });
    assert.equal(noSideDoc.items.filter((it) => it.kind === 'token').length, 0, 'Token missing side must NOT become T1');
    assert.ok(
      noSideDoc.grounding_report?.warnings?.includes('MISSING_TOKEN_SIDE'),
      `Expected MISSING_TOKEN_SIDE warning, got ${JSON.stringify(noSideDoc.grounding_report)}`
    );

    // SVG markup preserves CT class (is-ct), label CT1 (never T1) & CT cyan fill (#0ea5e9) for shurdaslakt
    const svgBefore = renderStratBoardSvgMarkup(nukeDoc, { compareMode: 'before', showCallouts: false });
    const svgAfter = renderStratBoardSvgMarkup(nukeDoc, { compareMode: 'after', showCallouts: false });
    assert.ok(
      svgBefore.includes(`cs2-sb-item cs2-sb-token is-ct is-before" data-sb-item-id="${shurdTok.id}"`),
      'SVG Before must render shurdaslakt as CT token (is-ct)'
    );
    assert.ok(svgAfter.includes('#0ea5e9') && svgAfter.includes(`data-sb-item-id="${sugShurd.id}"`), 'SVG After must render CT token shurdaslakt with CT blue (#0ea5e9)');
    assert.ok(!svgAfter.includes(`cs2-sb-item cs2-sb-token is-t" data-sb-item-id="${sugShurd.id}"`), 'shurdaslakt CT token must NEVER be styled as T');

    // Coaching steps extraction + actor badge & token linkage
    const clientSummarySan = sanitizeCoachingSummaryV2(nukeDoc.coaching_summary);
    assert.equal(clientSummarySan.steps.length, 2);
    const extractedNukeSteps = extractBoardCoachSteps(nukeDoc);
    assert.equal(extractedNukeSteps.length, 2);
    assert.equal(extractedNukeSteps[0].displayName, 'NearMate');
    assert.equal(extractedNukeSteps[0].side, 'T');
    assert.ok(extractedNukeSteps[0].itemIds.includes(sugMate.id), 'Step must link NearMate token ID for bidirectional map highlight');

    // Fullscreen UI integrity in FA (RTL) and EN (LTR)
    assertFullscreenUiIntegrity(nukeDoc, { expectedActors: ['NearMate', sugMate.id], label: 'Nuke-R6' });
    pass('1E. Client integrity: zero override, MISSING_TOKEN_SIDE guard, CT #0ea5e9 SVG, RTL/LTR HUD & 12 SVG icons');

    // =======================================================================
    // CASE 2 — Anubis Grounded Incident Scene (de_anubis A Main / Mid)
    // =======================================================================
    const anubisAnchorTick = 22400;
    // Radar world: pos_x=-2796, pos_y=3328, scale=5.22 -> radar=(727,693) A Main => world(1000, -290)
    const anubisDeep = {
      match: { map: 'de_anubis' },
      tick_rate: 64,
      coordinate_system: { map_name: 'de_anubis', quantization_game_units: 1 },
      inventory_scope: 'all_alive',
      players: [
        { player_id: 'steam:an_t1', display_name: 'AnubisT1', side: 'T' },
        { player_id: 'steam:an_t2', display_name: 'AnubisT2', side: 'T' },
        { player_id: 'steam:an_ct1', display_name: 'AnubisCT1', side: 'CT' },
        { player_id: 'steam:an_far', display_name: 'AnubisFarB', side: 'CT' },
      ],
      rounds: [{
        round_number: 4,
        boundaries: { live_start_tick: 19200 },
        events: [{
          type: 'kill',
          tick: anubisAnchorTick,
          actor_id: 'steam:an_ct1',
          side: 'CT',
          radar_position: { x: 756, y: 334, level: 'shared' },
          target_ids: ['steam:an_t1'],
          target_radar_position: { x: 727, y: 693, level: 'shared' },
          data: {
            attacker_side: 'CT',
            victim_side: 'T',
            support_teammate_ids: ['steam:an_t2'],
            teammate_utility_by_id: {
              'steam:an_t2': ['weapon_smokegrenade'], // Smoke only, NO molotov
            },
            death_inventory: [],
          },
        }],
        utility_throws: [
          // Stale B-site flash 25s prior -> must be filtered
          {
            throw_id: 'an_r4:u_far',
            player_id: 'steam:an_far',
            side: 'CT',
            utility_type: 'flashbang',
            throw_tick: 20700,
            detonate_tick: 20780,
            start_radar_position: { x: 306, y: 668, level: 'shared' },
            end_radar_position: { x: 324, y: 556, level: 'shared' },
          },
        ],
      }],
    };
    const anubisFrame = {
      mapName: 'de_anubis',
      roundNumber: 4,
      anchorTick: anubisAnchorTick,
      tickrate: 64,
      players: [
        { player_id: 'steam:an_t1', name: 'AnubisT1', side: 'T', frames: [{ tick: anubisAnchorTick - 4, x: 1000, y: -290, z: 20, yaw: 90, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:an_t2', name: 'AnubisT2', side: 'T', frames: [{ tick: anubisAnchorTick, x: 960, y: -420, z: 20, yaw: 85, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:an_ct1', name: 'AnubisCT1', side: 'CT', frames: [{ tick: anubisAnchorTick, x: 1150, y: 1584, z: 40, yaw: -90, health: 100, alive: true, active_weapon: 'm4a1_silencer' }] },
        { player_id: 'steam:an_far', name: 'AnubisFarB', side: 'CT', frames: [{ tick: anubisAnchorTick, x: -1200, y: 150, z: 20, yaw: 0, health: 100, alive: true, active_weapon: 'm4a1_silencer' }] },
      ],
    };

    const anubisBefore = buildGroundedBeforeScene({
      mapSlug: 'anubis',
      deepDoc: anubisDeep,
      incidentFrame: anubisFrame,
      anchor: { roundNumber: 4, tick: anubisAnchorTick, focusPlayerId: 'steam:an_t1', callout: 'A Main' },
      locale: 'en',
    });
    assert.equal(anubisBefore.available, true);
    const anBeforeNames = anubisBefore.layers.actual.filter((e) => e.kind === 'token').map((t) => t.display_name).sort();
    assert.deepEqual(anBeforeNames, ['AnubisCT1', 'AnubisT1', 'AnubisT2']);
    assert.equal(anubisBefore.layers.utility.length, 0, 'Stale far B-site flash must be filtered on Anubis');
    const anMate = anubisBefore.layers.actual.find((t) => t.display_name === 'AnubisT2');

    // Prescribing missing molotov on Anubis must block cleanly
    const anNoMolly = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'anubis',
        side: 'T',
        title: 'Anubis A Main Missing Molly',
        sourceAnchor: { roundNumber: 4, tick: anubisAnchorTick, focusPlayerId: 'steam:an_t1', callout: 'A Main' },
        actions: [{ step: 1, side: 'T', kind: 'throw_utility', actorLabel: anMate.actor_id, grenade: 'molotov', fromCallout: 'A Main', toCallout: 'A Site', reason: 'Molly site without molotov.' }],
      },
      deepDoc: anubisDeep,
      incidentFrame: anubisFrame,
      locale: 'en',
      nowIso,
    });
    assert.equal(anNoMolly.ok, false);
    assert.ok(anNoMolly.rejectedReasons.some((r) => r.errorCode === 'UTILITY_NOT_IN_INVENTORY'));

    // Valid Anubis plan using real smoke + A* route + threat hold_angle
    const anValid = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'anubis',
        side: 'T',
        title: 'Anubis A Main Execute Fix',
        problemSummary: 'A Main entry swung alone without A Site smoke cover.',
        correctionSummary: 'AnubisT2 throws verified smoke then scales A Main to A Site while holding CT angle.',
        sourceAnchor: { matchId: 'an_m4', roundNumber: 4, tick: anubisAnchorTick, focusPlayerId: 'steam:an_t1', callout: 'A Main' },
        actions: [
          { step: 1, side: 'T', kind: 'throw_utility', actorLabel: anMate.actor_id, grenade: 'smoke', fromCallout: 'A Main', toCallout: 'Heaven', reason: 'Smoke Heaven before wide scaling A Main.' },
          { step: 2, side: 'T', kind: 'move_player', actorLabel: anMate.actor_id, fromCallout: 'A Main', toCallout: 'A Site', reason: 'Follow smoke on A* path through A Main.' },
          { step: 3, side: 'T', kind: 'hold_angle', actorLabel: anMate.actor_id, atCallout: 'A Main', targetActorId: 'AnubisCT1', reason: 'Watch A Site cross toward AnubisCT1.' },
        ],
      },
      deepDoc: anubisDeep,
      incidentFrame: anubisFrame,
      locale: 'fa',
      nowIso,
    });
    assert.equal(anValid.ok, true, `Anubis compile failed: ${JSON.stringify(anValid.rejectedReasons)}`);
    const anDoc = anValid.compiledBoardDoc;
    assert.deepEqual(validateStratDocumentV2OrV1(anDoc, schema), []);
    assert.deepEqual(validateStratSemanticInvariants(anDoc), []);
    assert.equal(anDoc.layers.suggested.filter((t) => t.kind === 'token').length, 3);
    assert.ok(anDoc.layers.suggested.some((t) => t.display_name === 'AnubisCT1' && t.side === 'CT'));
    assert.equal(anDoc.layers.utility.filter((u) => u.grenade === 'smoke').length, 1);
    const anArrow = anDoc.layers.suggested.find((el) => el.kind === 'arrow');
    assertWalkableArrowPath('de_anubis', anArrow?.points, 'shared', 'Anubis-A-Main');
    assertFullscreenUiIntegrity(anDoc, { expectedActors: ['AnubisT2'], label: 'Anubis-A-Main' });
    pass('2. Anubis A Main grounded incident: 3/3 tokens, smoke inventory OK vs molly blocked, A* clear, RTL/LTR UI');

    // =======================================================================
    // CASE 3 — Mirage OT Real Reference Fixture (mirage_ot_reference.parsed.json)
    // =======================================================================
    const mirageParsed = hydrateParsedFixture('mirage_ot_reference.parsed.json');
    const miragePair = buildAiPairFromParsed(mirageParsed);
    assert.ok(miragePair?.deep?.rounds?.length > 10, 'Expected hydrated Mirage OT rounds');

    // 3A. Temporal filter on real fixture utility `r2:u1` (flashbang detonating at 20848)
    // At tick 21540 (~10.8s after flashbang), r2:u1 MUST be filtered out; at null tick MUST warn missing anchor
    const mirageNoTick = buildGroundedBeforeScene({
      mapSlug: 'mirage',
      deepDoc: miragePair.deep,
      overviewDoc: miragePair.overview,
      anchor: { roundNumber: 2, tick: null },
      locale: 'en',
    });
    assert.equal(mirageNoTick.layers.utility.length, 0);
    assert.ok(mirageNoTick.warnings.includes('UTILITY_ANCHOR_TICK_MISSING'));

    const mirageLateScene = buildGroundedBeforeScene({
      mapSlug: 'mirage',
      deepDoc: miragePair.deep,
      overviewDoc: miragePair.overview,
      anchor: { roundNumber: 2, tick: 21540, focusPlayerId: 'steam:202' },
      locale: 'en',
    });
    assert.equal(mirageLateScene.layers.utility.length, 0, 'Real r2:u1 flashbang 10.8s prior must be filtered');

    // 3B. Legacy victim_only / unverified inventory guard on Mirage OT fixture
    const mirageFlashBlocked = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Mirage OT Unverified Flash',
        sourceAnchor: { roundNumber: 2, tick: 21540, callout: 'Top Mid' },
        actions: [{ step: 1, side: 'T', kind: 'throw_utility', actorLabel: 'T1', grenade: 'flash', fromCallout: 'Top Mid', toCallout: 'Connector', reason: 'Unverified flash on legacy parsed fixture.' }],
      },
      deepDoc: miragePair.deep,
      overviewDoc: miragePair.overview,
      locale: 'en',
      nowIso,
    });
    assert.equal(mirageFlashBlocked.ok, false);
    assert.ok(
      mirageFlashBlocked.rejectedReasons.some((r) =>
        r.errorCode === 'UTILITY_INVENTORY_UNVERIFIED_BLOCKED' || r.errorCode === 'UTILITY_NOT_IN_INVENTORY'
      ),
      `Expected unverified inventory rejection, got ${JSON.stringify(mirageFlashBlocked.rejectedReasons)}`
    );
    assert.equal((mirageFlashBlocked.compiledBoardDoc?.layers?.utility || []).length, 0);

    // 3C. Real Mirage incidentFrame grounding + A* A Ramp -> A Site + Connector chokePointId hold + Client render
    // de_mirage radar_meta: pos_x=-3230, pos_y=1713, scale=5
    const mirageAnchorTick = 21152;
    const mirageFrame = {
      mapName: 'de_mirage',
      roundNumber: 2,
      anchorTick: mirageAnchorTick,
      tickrate: 64,
      players: [
        { player_id: 'steam:201', name: 'Bravo1', side: 'T', frames: [{ tick: mirageAnchorTick - 4, x: -120, y: -1650, z: -160, yaw: 120, health: 100, alive: true, active_weapon: 'usp_silencer' }] },
        { player_id: 'steam:202', name: 'Bravo2', side: 'T', frames: [{ tick: mirageAnchorTick, x: -60, y: -1820, z: -160, yaw: 115, health: 100, alive: true, active_weapon: 'glock' }] },
        { player_id: 'steam:101', name: 'Alpha1', side: 'CT', frames: [{ tick: mirageAnchorTick, x: -640, y: -1380, z: -160, yaw: -45, health: 100, alive: true, active_weapon: 'usp_silencer' }] },
      ],
    };
    const mirageCompiled = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Mirage R2 A Ramp Spacing',
        problemSummary: 'Bravo1 died early on A Ramp without trade coverage.',
        correctionSummary: 'Bravo2 scales A Ramp -> A Site via A* and watches Connector choke.',
        sourceAnchor: { roundNumber: 2, tick: mirageAnchorTick, focusPlayerId: 'steam:201', callout: 'A Ramp' },
        actions: [
          { step: 1, side: 'T', kind: 'move_player', actorLabel: 'T2', fromCallout: 'A Ramp', toCallout: 'A Site', reason: 'Scale A Ramp via walkable A* path toward A Site.' },
          { step: 2, side: 'T', kind: 'hold_angle', actorLabel: 'T2', atCallout: 'A Site', chokePointId: 'mirage_connector', reason: 'Hold Connector rotation choke.' },
        ],
      },
      deepDoc: miragePair.deep,
      overviewDoc: miragePair.overview,
      incidentFrame: mirageFrame,
      locale: 'en',
      nowIso,
    });
    assert.equal(mirageCompiled.ok, true, `Mirage OT compile failed: ${JSON.stringify(mirageCompiled.rejectedReasons)}`);
    const mirDoc = mirageCompiled.compiledBoardDoc;
    assert.deepEqual(validateStratDocumentV2OrV1(mirDoc, schema), []);
    assert.deepEqual(validateStratSemanticInvariants(mirDoc), []);
    assert.equal(mirDoc.layers.suggested.filter((t) => t.kind === 'token').length, 3);
    assert.ok(mirDoc.layers.suggested.some((t) => t.display_name === 'Alpha1' && t.side === 'CT'));
    const mirArrow = mirDoc.layers.suggested.find((el) => el.kind === 'arrow');
    assertWalkableArrowPath('de_mirage', mirArrow?.points, 'shared', 'Mirage-OT');
    const mirSteps = extractBoardCoachSteps(mirDoc);
    assert.equal(mirSteps.length, 2);
    assert.ok(mirSteps[0].displayName === 'Bravo2' && mirSteps[0].side === 'T');
    assert.ok(!CLUB_LEAK_RE.test(JSON.stringify(mirDoc)), 'Club-5v5 leak found in Mirage OT compiled doc');
    assertFullscreenUiIntegrity(mirDoc, { expectedActors: ['Bravo2'], label: 'Mirage-OT' });
    pass('3. Mirage OT real reference fixture: temporal filter, unverified block, A* path & fullscreen UI');

    // Verify 10-step glyph map remains valid
    assert.equal(STEP_GLYPHS.length, 10);

    if (!quiet) {
      console.log('===================================================================');
      console.log(`Summary: ${checks.length} passed, 0 failed.`);
      console.log('RESULT: PASSED');
    }
    return { passed: checks.length, failed: 0, total: checks.length, checks };
  } finally {
    clearPendingStratBoardDraft();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  console.log('\n=== MatchMind CS2 v8.1 — Golden Incident Scene Integrity Test (8.1.14) ===');
  try {
    await runV81IncidentSceneIntegrityTests();
  } catch (err) {
    console.error('v8_1_incident_scene_integrity_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
