/* MatchMind CS2 v6.0 Action 5.6.1 — Strat Board UX, Touch/Mobile, Desktop, RTL/LTR,
 * Undo/Redo & Readable Canvas 2D PNG Legend Contract Tests.
 * Run standalone: node demo-extractor/tests/strat_ux_png_legend_test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STRAT_CANVAS_SIZE,
  STRAT_PNG_FOOTER_H,
  createStratHistoryController,
  drawStratStateToCanvas2D,
  renderStratBoardHtml,
  renderStratBoardSvgMarkup,
} from '../../public/js/components/strat-board.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function createRecorderCanvas2d() {
  const ops = [];
  const state = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    dash: [],
  };
  const ctx = {
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get lineCap() { return state.lineCap; },
    set lineCap(v) { state.lineCap = v; },
    get lineJoin() { return state.lineJoin; },
    set lineJoin(v) { state.lineJoin = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { state.globalAlpha = v; },
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    clearRect: (...a) => ops.push({ op: 'clearRect', a }),
    fillRect: (...a) => ops.push({ op: 'fillRect', a, fillStyle: state.fillStyle }),
    rect: (...a) => ops.push({ op: 'rect', a }),
    roundRect: (...a) => ops.push({ op: 'roundRect', a }),
    beginPath: () => ops.push({ op: 'beginPath' }),
    closePath: () => ops.push({ op: 'closePath' }),
    moveTo: (...a) => ops.push({ op: 'moveTo', a }),
    lineTo: (...a) => ops.push({ op: 'lineTo', a }),
    arc: (...a) => ops.push({ op: 'arc', a }),
    fill: () => ops.push({ op: 'fill', fillStyle: state.fillStyle }),
    stroke: () => ops.push({ op: 'stroke', strokeStyle: state.strokeStyle, dash: [...state.dash] }),
    setLineDash: (arr) => {
      state.dash = Array.isArray(arr) ? arr : [];
      ops.push({ op: 'setLineDash', arr: [...state.dash] });
    },
    drawImage: (...a) => ops.push({ op: 'drawImage', a }),
    measureText: (txt) => ({ width: String(txt || '').length * 7 }),
    fillText: (txt, x, y) => ops.push({
      op: 'fillText',
      txt: String(txt),
      x,
      y,
      textAlign: state.textAlign,
      fillStyle: state.fillStyle,
    }),
    strokeText: (txt, x, y) => ops.push({ op: 'strokeText', txt: String(txt), x, y }),
    save: () => ops.push({ op: 'save' }),
    restore: () => ops.push({ op: 'restore' }),
  };
  return { ctx, ops };
}

export function runStratUxPngLegendTests({ quiet = false } = {}) {
  const results = [];
  const check = (name, fn) => {
    try {
      const detail = fn() || '';
      results.push({ name, ok: true, detail });
      if (!quiet) console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
    } catch (err) {
      results.push({ name, ok: false, error: err?.message || String(err) });
      if (!quiet) console.error(`  [FAIL] ${name} — ${err?.message || String(err)}`);
    }
  };

  if (!quiet) {
    console.log('=== MatchMind CS2 v6.0 — Strat Board UX, Touch, RTL/LTR, Undo/Redo & PNG Legend (5.6.1) ===');
  }

  check('PNG export footer height, bomb C4 parity, LTR text alignment & Before/After/phase/role legend', () => {
    assert.equal(STRAT_PNG_FOOTER_H, 96, 'Footer height should be 96px to hold title + diff line + visual legend strip');

    const richDoc = {
      slug: 'mirage',
      side: 'T',
      level: 'upper',
      scope: 'club',
      title: 'A Split Execute',
      compareMode: 'overlay',
      beforeItems: [
        { id: 'b1', kind: 'token', label: 'T1', side: 'T', x: 240, y: 680, level: 'upper' },
        { id: 'b2', kind: 'arrow', points: [{ x: 240, y: 680 }, { x: 380, y: 540 }], color: '#fb7185', level: 'upper' },
      ],
      items: [
        { id: 'a1', kind: 'token', label: 'T1', side: 'T', role: 'entry', x: 280, y: 640, level: 'upper' },
        { id: 'a2', kind: 'arrow', points: [{ x: 280, y: 640 }, { x: 420, y: 500 }], color: '#c8f36b', phase: 'phase_1', offset_sec: 0, level: 'upper' },
        { id: 'c4_1', kind: 'bomb', state: 'planted', x: 640, y: 620, level: 'upper' },
      ],
      utilityItems: [
        {
          id: 'u1',
          kind: 'utility_vector',
          grenade: 'smoke',
          origin: { x: 360, y: 740 },
          landing: { x: 620, y: 600 },
          radius: 36,
          throw_style: 'jumpthrow',
          phase: 'phase_2',
          offset_sec: 3,
          side: 'T',
          level: 'upper',
        },
        {
          id: 'u2',
          kind: 'utility_vector',
          grenade: 'flash',
          origin: { x: 410, y: 720 },
          landing: { x: 560, y: 580 },
          radius: 26,
          throw_style: 'popflash',
          phase: 'phase_3',
          offset_sec: 6,
          side: 'T',
          level: 'upper',
        },
      ],
    };

    const { ctx, ops } = createRecorderCanvas2d();
    drawStratStateToCanvas2D(ctx, richDoc, null, { compareMode: 'overlay', clubMode: true });

    const texts = ops.filter((o) => o.op === 'fillText');
    assert.ok(texts.some((t) => t.txt === 'C4'), 'Canvas 2D must render C4 bomb items matching SVG');
    assert.ok(
      texts.some((t) => t.txt.includes('Before (dashed) vs After (solid) · overlay')),
      'Footer must preserve canonical Before/After compare text'
    );
    const headerOp = texts.find((t) => t.txt.startsWith('MatchMind CS2'));
    assert.equal(headerOp?.textAlign, 'left', 'Footer header must use explicit left alignment to prevent RTL clipping');
    assert.ok(texts.some((t) => t.txt === 'Before (2)'), 'Visual legend must show Before count');
    assert.ok(texts.some((t) => t.txt === 'After (3)'), 'Visual legend must show After count');
    assert.ok(texts.some((t) => t.txt === '0s'), 'Legend must include 0s phase chip');
    assert.ok(texts.some((t) => t.txt === '+3s'), 'Legend must include +3s phase chip');
    assert.ok(texts.some((t) => t.txt === '+6s'), 'Legend must include +6s phase chip');
    assert.ok(
      texts.some((t) => t.txt.includes('Roles: ENT · SUP · AWP · IGL · LUR')),
      'Club mode PNG must include 5-role legend'
    );

    const footerDashedSwatch = ops.some(
      (o) => o.op === 'stroke' && o.strokeStyle === '#fb7185' && o.dash.length === 2
    );
    const footerSolidSwatch = ops.some(
      (o) => o.op === 'stroke' && o.strokeStyle === '#c8f36b' && o.dash.length === 0
    );
    assert.ok(footerDashedSwatch, 'Legend must draw dashed rose Before swatch');
    assert.ok(footerSolidSwatch, 'Legend must draw solid lime After swatch');

    // Solo mode isolation: must NOT emit club Roles legend
    const soloRec = createRecorderCanvas2d();
    drawStratStateToCanvas2D(
      soloRec.ctx,
      { ...richDoc, scope: undefined, items: richDoc.items.map(({ role: _r, ...rest }) => rest) },
      null,
      { compareMode: 'overlay', clubMode: false }
    );
    assert.ok(
      !soloRec.ops.some((o) => o.op === 'fillText' && o.txt.includes('Roles:')),
      'Solo mode PNG must never include club Roles legend'
    );

    // Ensure footer draws inside canvas height
    const footerBg = ops.find((o) => o.op === 'fillRect' && o.a[1] === STRAT_CANVAS_SIZE);
    assert.equal(footerBg?.a[3], STRAT_PNG_FOOTER_H, 'Footer background height must equal STRAT_PNG_FOOTER_H');
    return `footerH=${STRAT_PNG_FOOTER_H}px, bombC4=true, legendSwatches=true`;
  });

  check('Action 8.2.15: Canvas 2D PNG renders role glyphs, real display_name, CT/T colors, FOV cones & lock badges', () => {
    const v82Doc = {
      schemaVersion: 2,
      slug: 'nuke',
      side: 'T',
      level: 'upper',
      scope: 'club',
      title: 'Nuke R6 Yard Trade',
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
          locked: true,
          patch_source: 'frozen_before',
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
      ],
      items: [
        {
          id: 'aft_benny',
          kind: 'token',
          side: 'T',
          label: 'T1',
          display_name: 'Cpt.Benny14',
          role: 'entry',
          role_tag: 'victim',
          x: 468,
          y: 498,
          yaw_deg: 24,
          locked: false,
          patch_source: 'ai_delta',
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
          id: 'aft_smoke_frozen',
          kind: 'smoke',
          x: 560,
          y: 470,
          radius: 28,
          locked: true,
          patch_source: 'frozen_before',
        },
      ],
    };

    const { ctx, ops } = createRecorderCanvas2d();
    drawStratStateToCanvas2D(ctx, v82Doc, null, { compareMode: 'overlay', clubMode: true });

    const texts = ops.filter((o) => o.op === 'fillText');
    const fills = ops.filter((o) => o.op === 'fill');

    // Role glyphs & no placeholder T1/CT1 on role-tagged tokens
    assert.ok(texts.some((t) => t.txt === '✕'), 'Canvas 2D must draw ✕ victim role glyph');
    assert.ok(texts.some((t) => t.txt === '⌖'), 'Canvas 2D must draw ⌖ killer reticle glyph');
    assert.ok(texts.some((t) => t.txt === 'TR'), 'Canvas 2D must draw TR trade_candidate glyph');
    assert.ok(!texts.some((t) => t.txt === 'T1' || t.txt === 'CT1'), 'Canvas 2D must not emit T1/CT1 on role-tagged tokens');

    // Real player names in both Before & After
    assert.equal(texts.filter((t) => t.txt === 'Cpt.Benny14').length, 2, 'Cpt.Benny14 name drawn in Before and After');
    assert.equal(texts.filter((t) => t.txt === 'shurdaslakt').length, 2, 'shurdaslakt name drawn in Before and After');
    assert.equal(texts.filter((t) => t.txt === 'NearMate').length, 1, 'NearMate name drawn in Before');

    // Distinct CT/T team colors in Before & After (FOV cones + translucent/solid bodies)
    assert.ok(
      fills.some((f) => f.fillStyle === 'rgba(14, 165, 233, 0.34)') &&
        fills.some((f) => f.fillStyle === 'rgba(245, 158, 11, 0.34)'),
      'Before tokens must use translucent CT sky and T amber fills'
    );
    assert.ok(
      fills.some((f) => f.fillStyle === '#0ea5e9') && fills.some((f) => f.fillStyle === '#f59e0b'),
      'FOV cones & After tokens must use #0ea5e9 CT and #f59e0b T fills'
    );

    // FOV cones + lock badges (locked killer + frozen smoke = 2 lock badges)
    const lockCircles = ops.filter((o) => o.op === 'arc' && Math.abs(o.a[2] - 7.4) < 0.05);
    assert.equal(lockCircles.length, 2, 'Canvas 2D must draw lock badges on locked opponent + frozen active smoke');

    // Club role badge offset below display_name pill (y=498 -> 498+42+7.2 = 547.2)
    const entBadge = texts.find((t) => t.txt === 'ENT');
    assert.ok(entBadge && Math.abs(entBadge.y - 547.2) < 0.5, 'Club role badge shifts cleanly below display_name pill in PNG');

    return 'roleGlyphs=true, realNames=true, ctTBeforeColors=true, fov=true, lockBadges=2';
  });

  check('RTL (fa) and LTR (en) rendering, SVG dir lock, Clear button enablement for v2 layers', () => {
    const v2OnlyDoc = {
      slug: 'nuke',
      side: 'CT',
      level: 'lower',
      items: [],
      beforeItems: [],
      utilityItems: [
        {
          id: 'uv1',
          kind: 'utility_vector',
          grenade: 'molotov',
          origin: { x: 200, y: 200 },
          landing: { x: 350, y: 310 },
          radius: 30,
          throw_style: 'stand',
          level: 'lower',
        },
      ],
      sightlineItems: [],
      timingItems: [],
      notes: '',
    };

    const htmlFa = renderStratBoardHtml({ doc: v2OnlyDoc, activeTool: 'utility_vector', layerVisibility: null }, 'fa');
    const htmlEn = renderStratBoardHtml({ doc: v2OnlyDoc, activeTool: 'utility_vector', layerVisibility: null }, 'en');

    assert.ok(htmlFa.includes('class="cs2-sb-svg"') && htmlFa.includes('dir="ltr"'), 'FA RTL view must lock SVG canvas to dir="ltr"');
    assert.ok(htmlEn.includes('class="cs2-sb-svg"') && htmlEn.includes('dir="ltr"'), 'EN LTR view must lock SVG canvas to dir="ltr"');

    const clearDisabledRe = /data-sb-action="clear"[^>]*\bdisabled\b/;
    assert.ok(!clearDisabledRe.test(htmlFa), 'Clear button must NOT be disabled when v2 utilityItems exist');

    const svgStr = renderStratBoardSvgMarkup(v2OnlyDoc);
    assert.ok(svgStr.includes('data-sb-layer="utility"'), 'Lower-floor utility vector must render on Nuke lower level');
    return 'fa/en dir-lock & v2 Clear button OK';
  });

  check('Undo/Redo history controller reverts all 5 layers cleanly without state drift', () => {
    const h = createStratHistoryController({ slug: 'anubis', side: 'T', items: [] });
    assert.equal(h.canUndo(), false);

    h.commit((d) => ({
      ...d,
      items: [{ id: 'a1', kind: 'token', label: 'T1', side: 'T', x: 180, y: 220, level: 'upper' }],
    }));
    h.commit((d) => ({
      ...d,
      utilityItems: [
        {
          id: 'u1',
          kind: 'utility_vector',
          grenade: 'smoke',
          origin: { x: 180, y: 220 },
          landing: { x: 420, y: 310 },
          radius: 36,
          throw_style: 'jumpthrow',
          level: 'upper',
        },
      ],
    }));
    h.commit((d) => ({
      ...d,
      sightlineItems: [
        {
          id: 's1',
          kind: 'sightline_cone',
          position: { x: 420, y: 310 },
          angle_deg: -45,
          fov_deg: 40,
          length_px: 150,
          opacity: 0.3,
          level: 'upper',
        },
      ],
    }));
    h.commit((d) => ({
      ...d,
      timingItems: [
        { id: 't1', kind: 'timing_marker', label: '0s', phase: 'phase_1', offset_sec: 0, position: { x: 300, y: 260 }, level: 'upper' },
      ],
    }));

    assert.equal(h.get().timingItems?.length, 1);
    h.undo();
    assert.equal((h.get().timingItems || []).length, 0);
    assert.equal(h.get().sightlineItems?.length, 1);
    h.undo();
    assert.equal((h.get().sightlineItems || []).length, 0);
    assert.equal(h.get().utilityItems?.length, 1);
    h.undo();
    assert.equal((h.get().utilityItems || []).length, 0);
    assert.equal(h.get().items.length, 1);
    h.redo();
    assert.equal(h.get().utilityItems?.length, 1);
    h.clear();
    assert.equal(h.get().items.length, 0);
    assert.equal((h.get().utilityItems || []).length, 0);
    h.undo();
    assert.equal(h.get().items.length, 1);
    assert.equal(h.get().utilityItems?.length, 1);
    return '5-layer undo/redo/clear round-trip OK';
  });

  check('Touch/mobile hit radii, slider Undo snapshot, live arrow phase, CSS >=40px targets & SW >= v176', () => {
    const boardSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/strat-board.js'), 'utf8');
    const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
    const lobbyCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lobby.css'), 'utf8');
    const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

    assert.ok(boardSrc.includes("ev.pointerType === 'touch' ? 38 : 26"), 'Touch hitRadius must expand on touchscreens');
    assert.ok(boardSrc.includes('let sliderUndoBaseDoc = null;'), 'Slider drag must snapshot base doc for single-step Undo');
    assert.ok(boardSrc.includes('pruneSelectionAfterHistory(restored);'), 'Keyboard Undo/Redo must prune stale selection IDs');
    assert.ok(boardSrc.includes("canvas.dir = 'ltr';"), 'Offscreen PNG canvas must explicitly lock dir=ltr');
    assert.ok(
      boardSrc.includes('uiState.selectedUtilityId = \'\';\n        draggingSightlineId = \'\';\n        draggingUtilityId = \'\';'),
      'Selecting an item must clear stale selectedUtilityId'
    );

    // Arrow move keeps phase badge live
    const moveIdx = boardSrc.indexOf('const onPointerMove =');
    const finishIdx = boardSrc.indexOf('const finishPointer =');
    const moveSlice = boardSrc.slice(moveIdx, finishIdx);
    assert.ok(moveSlice.includes('STRAT_PHASE_DEFAULT_OFFSETS_SEC[uiState.activePhase]'), 'Arrow move preview must preserve phase badge');

    // CSS mobile touch & logical RTL/LTR checks
    assert.ok(lineupsCss.includes('v6.0 Action 5.6.1'), 'lineups.css must contain Action 5.6.1 mobile touch rules');
    assert.ok(lobbyCss.includes('v6.0 Action 5.6.1'), 'lobby.css must contain Action 5.6.1 mobile touch rules');
    assert.ok(lineupsCss.includes('.sb-tool-btn') && lineupsCss.includes('min-height: 40px;'), 'lineups.css must enforce >=40px mobile targets');
    assert.ok(lobbyCss.includes('.lobby-page .sb-role-chip') && lobbyCss.includes('min-height: 40px;'), 'lobby.css must enforce >=40px mobile targets');
    assert.ok(lineupsCss.includes('touch-action: none;'), '.sb-stage must preserve touch-action: none');
    assert.ok(lobbyCss.includes('touch-action: none;'), 'club .sb-stage must preserve touch-action: none');

    const swMatch = swSrc.match(/CACHE_NAME\s*=\s*'cs2-lobby-pwa-v(\d+)'/);
    const swVer = swMatch ? Number(swMatch[1]) : 0;
    assert.ok(swVer >= 176, `SW version must be >= 176, got v${swVer}`);
    return `touchHit=38px, sliderUndo=true, sw=v${swVer}`;
  });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    console.log('===================================================================');
    console.log(`Summary: ${passed} passed, ${failed} failed.`);
    console.log(failed === 0 ? 'RESULT: PASSED' : 'RESULT: FAILED');
  }
  return { passed, failed, total: results.length, results };
}

if (path.resolve(process.argv[1] || '') === __filename) {
  const out = runStratUxPngLegendTests();
  if (out.failed > 0) process.exit(1);
}
