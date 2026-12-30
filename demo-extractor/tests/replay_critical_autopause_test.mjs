import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const RADAR_JS_PATH = path.join(ROOT_DIR, 'public', 'radar-map.js');
const BASE_CSS_PATH = path.join(ROOT_DIR, 'public', 'css', 'base.css');
const SW_JS_PATH = path.join(ROOT_DIR, 'public', 'sw.js');
const I18N_JS_PATH = path.join(ROOT_DIR, 'public', 'i18n', 'i18n.js');

function loadRadarSandbox(locale = 'fa') {
  const i18nSrc = fs.readFileSync(I18N_JS_PATH, 'utf8');
  const radarSrc = fs.readFileSync(RADAR_JS_PATH, 'utf8');
  const storageMap = new Map([['cs2_lang', locale]]);
  let fetchCalls = 0;
  const win = {
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
    },
    navigator: { language: locale === 'fa' ? 'fa-IR' : 'en-US' },
    location: { pathname: locale === 'fa' ? '/fa' : '/' },
  };
  const ctx = {
    window: win,
    globalThis: win,
    localStorage: win.localStorage,
    module: { exports: {} },
    exports: {},
    console,
    Math,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    fetch: () => {
      fetchCalls += 1;
      return Promise.reject(new Error('No network/AI calls allowed in replay'));
    },
  };
  win.window = win;
  win.fetch = ctx.fetch;
  vm.runInNewContext(i18nSrc, ctx, { filename: 'public/i18n/i18n.js' });
  vm.runInNewContext(radarSrc, ctx, { filename: 'public/radar-map.js' });
  return {
    CS2RadarMap: win.CS2RadarMap || ctx.module.exports,
    storageMap,
    getFetchCalls: () => fetchCalls,
  };
}

function buildSampleReplayDeep() {
  const makeRows = (startTick, endTick, step = 64, baseX = -500, baseY = -1850) => {
    const rows = [];
    for (let tk = startTick; tk <= endTick; tk += step) {
      rows.push([tk, baseX + (tk - startTick) * 0.05, baseY, 0, 100, 100, 1, 90, 0, 'ak47', 1, 0]);
    }
    return rows;
  };
  return {
    coordinate_system: {
      map_name: 'de_mirage',
      tick_rate: 64,
      quantization_game_units: 1,
    },
    player_index: [
      { player_id: 'steam:101', display_name: 'Hero', team_id: 'team:initial-t' },
      { player_id: 'steam:201', display_name: 'Anchor', team_id: 'team:initial-ct' },
    ],
    critical_moments: [
      {
        id: 'cm_r1_1',
        round_number: 1,
        tick: 1200,
        sec: 3.125,
        kind: 'tactical_denial',
        severity: 'medium',
        callout: 'Mid',
        summary_key: 'criticalMoments.utility_denial_delay',
        summary_params: { utility_type: 'smokegrenade', delay_sec: 5 },
      },
      {
        id: 'cm_r1_2',
        round_number: 1,
        tick: 1500,
        sec: 7.8125,
        kind: 'mistake',
        severity: 'high',
        callout: 'A Ramp',
        summary_key: 'criticalMoments.mistake_exposed_repeek',
        summary_params: { code: 'EXPOSED_REPEEK' },
      },
      {
        id: 'cm_r1_3',
        round_number: 1,
        tick: 1850,
        sec: 13.281,
        kind: 'swing',
        severity: 'high',
        callout: 'A Site',
        summary_key: 'criticalMoments.swing_major',
        summary_params: { delta_pct: 28.4 },
      },
      {
        id: 'cm_r2_1',
        round_number: 2,
        tick: 3400,
        sec: 6.25,
        kind: 'clutch',
        severity: 'high',
        callout: 'B Site',
        summary_key: 'criticalMoments.swing_major',
        summary_params: { delta_pct: 41.0 },
      },
    ],
    rounds: [
      {
        round_number: 1,
        phase: 'regulation',
        side_by_team: { 'team:initial-t': 'T', 'team:initial-ct': 'CT' },
        boundaries: { live_start_tick: 1000, end_tick: 2200, official_end_tick: 2200 },
        events: [],
        utility_throws: [],
        snapshots_by_player: [
          { player_id: 'steam:101', rows: makeRows(1000, 2200, 64, -500, -1850) },
          { player_id: 'steam:201', rows: makeRows(1000, 2200, 64, -700, -1700) },
        ],
      },
      {
        round_number: 2,
        phase: 'regulation',
        side_by_team: { 'team:initial-t': 'T', 'team:initial-ct': 'CT' },
        boundaries: { live_start_tick: 3000, end_tick: 4000, official_end_tick: 4000 },
        events: [],
        utility_throws: [],
        snapshots_by_player: [
          { player_id: 'steam:101', rows: makeRows(3000, 4000, 64, -1800, 200) },
          { player_id: 'steam:201', rows: makeRows(3000, 4000, 64, -1950, 350) },
        ],
      },
    ],
  };
}

export function runReplayCriticalAutoPauseTests({ quiet = false } = {}) {
  const results = [];
  const check = (cond, name, detail = '') => {
    results.push({ name, ok: Boolean(cond), detail });
    if (!quiet) {
      console.log(`${cond ? 'PASS' : 'FAIL'} — ${name}${cond || !detail ? '' : ` (${detail})`}`);
    }
  };

  const { CS2RadarMap: radarFa, storageMap, getFetchCalls } = loadRadarSandbox('fa');
  const { CS2RadarMap: radarEn } = loadRadarSandbox('en');

  // 1. localStorage preference load/save + corrupt/throwing storage safety
  const key = radarFa.REPLAY_AUTO_PAUSE_STORAGE_KEY;
  const defTrue = radarFa.loadReplayAutoPausePreference(true);
  radarFa.saveReplayAutoPausePreference(false);
  const afterFalse = radarFa.loadReplayAutoPausePreference(true);
  const storedRawOff = storageMap.get(key);
  radarFa.saveReplayAutoPausePreference(true);
  const afterTrue = radarFa.loadReplayAutoPausePreference(false);
  const throwingStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  const safeErrLoad = radarFa.loadReplayAutoPausePreference(true, throwingStorage);
  const safeErrSave = radarFa.saveReplayAutoPausePreference(false, throwingStorage);
  check(
    key === 'cs2_replay_auto_pause_critical'
      && defTrue === true
      && afterFalse === false
      && storedRawOff === '0'
      && afterTrue === true
      && safeErrLoad === true
      && safeErrSave === false,
    'Auto-pause preference persists boolean cleanly in localStorage & survives storage errors'
  );

  // 2. findAdjacentCriticalMoment with toleranceTicks and boundaries
  const momentsList = [
    { id: 'm1', tick: 1200 },
    { id: 'm2', tick: 1500 },
    { id: 'm3', tick: 1850 },
  ];
  const nextAtStart = radarFa.findAdjacentCriticalMoment(momentsList, 1000, 'next', 8);
  const nextOnM1 = radarFa.findAdjacentCriticalMoment(momentsList, 1202, 'next', 8);
  const prevOnM2 = radarFa.findAdjacentCriticalMoment(momentsList, 1504, 'prev', 8);
  const prevAtStart = radarFa.findAdjacentCriticalMoment(momentsList, 1195, 'prev', 8);
  const nextAtEnd = radarFa.findAdjacentCriticalMoment(momentsList, 1850, 'next', 8);
  check(
    nextAtStart?.id === 'm1'
      && nextOnM1?.id === 'm2'
      && prevOnM2?.id === 'm1'
      && prevAtStart === null
      && nextAtEnd === null,
    'findAdjacentCriticalMoment respects toleranceTicks & skips currently paused moment cleanly'
  );

  // 3. Auto-pause stops playback cleanly at cm1, resumes without re-pausing, hits cm2, re-arms on rewind, 0 AI fetch calls
  let nowMs = 1000;
  let rafQueue = [];
  let rafSeq = 1;
  const pauseCallbacks = [];
  const emittedFrames = [];
  const engine = radarFa.createReplayEngine(buildSampleReplayDeep(), {
    roundNumber: 1,
    locale: 'fa',
    autoPauseCritical: true,
    nowFn: () => nowMs,
    requestAnimationFrameFn: (cb) => {
      const id = rafSeq++;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrameFn: (id) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    },
    onCriticalPause: (moment, frame) => pauseCallbacks.push({ id: moment.id, tick: frame.tick }),
    onFrame: (frame) => emittedFrames.push(frame),
  });

  const stepRaf = (dtMs) => {
    nowMs += dtMs;
    const item = rafQueue.shift();
    if (item) item.cb(nowMs);
  };

  engine.play();
  // Round starts at tick 1000; 64 tps -> 10 ticks/156.25ms, capped per frame at REPLAY_MAX_FRAME_DT_SEC (0.1s = 6.4 ticks)
  // Step enough small frames to cross tick 1200 cleanly
  for (let i = 0; i < 40 && engine.getState().playing; i += 1) {
    stepRaf(100);
  }
  const stAtCm1 = engine.getState();

  // Resume playback from cm1: must NOT immediately re-pause on cm1, must advance and pause at cm2 (1500)
  engine.play();
  for (let i = 0; i < 60 && engine.getState().playing; i += 1) {
    stepRaf(100);
  }
  const stAtCm2 = engine.getState();

  // Rewind before cm1 -> re-arms cm1 so auto-pause triggers on cm1 again
  engine.seekTick(1050);
  const stAfterSeek = engine.getState();
  engine.play();
  for (let i = 0; i < 40 && engine.getState().playing; i += 1) {
    stepRaf(100);
  }
  const stAfterRewindPause = engine.getState();

  check(
    stAtCm1.playing === false
      && stAtCm1.currentTick === 1200
      && stAtCm1.activeCriticalMoment?.id === 'cm_r1_1'
      && pauseCallbacks[0]?.id === 'cm_r1_1'
      && stAtCm2.playing === false
      && stAtCm2.currentTick === 1500
      && stAtCm2.activeCriticalMoment?.id === 'cm_r1_2'
      && pauseCallbacks[1]?.id === 'cm_r1_2'
      && stAfterSeek.activeCriticalMoment === null
      && stAfterRewindPause.playing === false
      && stAfterRewindPause.currentTick === 1200
      && getFetchCalls() === 0,
    'createReplayEngine auto-pauses at exact moment ticks, resumes past triggered IDs, re-arms on rewind & uses 0 AI calls'
  );

  // 4. Turning autoPauseCritical OFF plays through remaining moments continuously to endTick
  engine.setAutoPauseCritical(false);
  engine.seekTick(1000);
  engine.play();
  for (let i = 0; i < 220 && engine.getState().playing; i += 1) {
    stepRaf(100);
  }
  const stContinuous = engine.getState();
  check(
    engine.getAutoPauseCritical() === false
      && stContinuous.playing === false
      && stContinuous.currentTick === 2200
      && stContinuous.activeCriticalMoment === null,
    'Disabling auto-pause plays smoothly across all critical moments to end of round'
  );

  // 5. Prev/Next & ID jumping + round switch resets triggered moments cleanly
  engine.setAutoPauseCritical(true);
  engine.seekTick(1000);
  const j1 = engine.jumpToNextCriticalMoment();
  const j2 = engine.jumpToNextCriticalMoment();
  const jPrev = engine.jumpToPrevCriticalMoment();
  const jById = engine.jumpToCriticalMomentById('cm_r1_3');
  const stAfterJump = engine.getState();
  const stRound2 = engine.loadRound(2);
  const r2Moments = engine.getCriticalMoments();
  const r2Jump = engine.jumpToNextCriticalMoment();
  check(
    j1?.id === 'cm_r1_1'
      && j2?.id === 'cm_r1_2'
      && jPrev?.id === 'cm_r1_1'
      && jById?.id === 'cm_r1_3'
      && stAfterJump.currentTick === 1850
      && stAfterJump.activeCriticalMoment?.id === 'cm_r1_3'
      && stRound2.roundNumber === 2
      && stRound2.activeCriticalMoment === null
      && r2Moments.length === 1
      && r2Jump?.id === 'cm_r2_1',
    'Prev/Next/ById navigation and round-switch reset work accurately across rounds'
  );
  engine.destroy();

  // 6. Bilingual controller bar HTML renders ON/OFF button, aria-pressed, Prev/Next buttons, active pin & legacy disable
  const round1Moments = radarFa.extractReplayCriticalMomentsForRound(buildSampleReplayDeep(), 1, 1000, 2200, { tickRate: 64, isFa: true }).moments;
  const htmlFaOn = radarFa.renderReplayControllerBarHtml({
    isFa: true,
    rounds: [{ roundNumber: 1, phase: 'regulation', hasReplayFrames: true }],
    activeRoundNumber: 1,
    hasReplayFrames: true,
    durationSec: 18.75,
    criticalMoments: round1Moments,
    activeCriticalMomentId: 'cm_r1_2',
    autoPauseCritical: true,
    canPrevCritical: true,
    canNextCritical: true,
  });
  const htmlEnOff = radarEn.renderReplayControllerBarHtml({
    isFa: false,
    rounds: [{ roundNumber: 1, phase: 'regulation', hasReplayFrames: true }],
    activeRoundNumber: 1,
    hasReplayFrames: true,
    durationSec: 18.75,
    criticalMoments: [],
    criticalMomentsMeta: { hasCriticalMomentsData: false, isLegacyFallback: true },
    autoPauseCritical: false,
    canPrevCritical: false,
    canNextCritical: false,
  });
  check(
    htmlFaOn.includes('data-fs-replay-action="toggle-auto-pause"')
      && htmlFaOn.includes('aria-pressed="true"')
      && htmlFaOn.includes('مکث خودکار: روشن')
      && htmlFaOn.includes('data-fs-replay-action="prev-critical"')
      && htmlFaOn.includes('data-fs-replay-action="next-critical"')
      && htmlFaOn.includes('data-fs-cm-id="cm_r1_2"')
      && htmlFaOn.includes('is-cm-mistake is-sev-high is-active')
      && htmlEnOff.includes('Auto-pause: OFF')
      && htmlEnOff.includes('aria-pressed="false"')
      && htmlEnOff.includes('data-fs-replay-action="prev-critical" title="Jump to previous critical moment in this round" aria-label="Jump to previous critical moment in this round" disabled'),
    'Controller bar renders FA/EN auto-pause toggle (ON/OFF), active pin highlight, and disabled Prev/Next on legacy demos'
  );

  // 7. Fullscreen wiring (`[` / `]` shortcuts + storage preference), CSS styles & SW v158+
  const radarSrc = fs.readFileSync(RADAR_JS_PATH, 'utf8');
  const baseCss = fs.readFileSync(BASE_CSS_PATH, 'utf8');
  const swJs = fs.readFileSync(SW_JS_PATH, 'utf8');
  const swVerMatch = /cs2-lobby-pwa-v(\d+)/.exec(swJs);
  const swVer = swVerMatch ? Number(swVerMatch[1]) : 0;
  check(
    radarSrc.includes("ev.key === '['")
      && radarSrc.includes("ev.key === ']'")
      && radarSrc.includes("rAct === 'toggle-auto-pause'")
      && radarSrc.includes("loadReplayAutoPausePreference(true)")
      && radarSrc.includes("saveReplayAutoPausePreference(!autoPauseCriticalEnabled)")
      && radarSrc.includes('syncAutoDeckForMoment')
      && baseCss.includes('.cs2-radar-replay-cm-auto-btn.is-active')
      && baseCss.includes('.cs2-radar-replay-cm-nav-btn')
      && baseCss.includes('.cs2-radar-replay-cm-pin.is-active')
      && swVer >= 195,
    'Fullscreen modal wires `[`/`]`, auto-deck sync & localStorage pref; CSS + SW >= v195 verified'
  );

  // 8. v7.0 Action 4.2.2: good_play auto-pause, personal focus filtering & multi-level Nuke upper/lower auto-switching
  const nukeDeep = {
    coordinate_system: { map_name: 'de_nuke', tick_rate: 64, quantization_game_units: 1 },
    player_index: [
      { player_id: 'steam:101', display_name: 'Hero', team_id: 'team:t' },
      { player_id: 'steam:202', display_name: 'Enemy', team_id: 'team:ct' },
    ],
    critical_moments: [
      {
        id: 'cm_nuke_good_upper',
        round_number: 1,
        tick: 1120,
        sec: 1.875,
        kind: 'good_play',
        scope: 'player',
        polarity: 'positive',
        severity: 'high',
        player_id: 'steam:101',
        team_id: 'team:t',
        side: 'T',
        callout: 'A Site',
        level: 'upper',
        summary_key: 'criticalMoments.good_play_key_opening_impact',
        summary_params: { code: 'KEY_OPENING_IMPACT' },
        evidence_refs: { good_play_code: 'KEY_OPENING_IMPACT', level: 'upper' },
      },
      {
        id: 'cm_nuke_enemy_good_hidden',
        round_number: 1,
        tick: 1200,
        sec: 3.125,
        kind: 'good_play',
        scope: 'player',
        polarity: 'positive',
        severity: 'high',
        player_id: 'steam:202',
        team_id: 'team:ct',
        side: 'CT',
        callout: 'B Site',
        level: 'lower',
        summary_key: 'criticalMoments.good_play_clean_trade_execution',
        summary_params: { code: 'CLEAN_TRADE_EXECUTION' },
      },
      {
        id: 'cm_nuke_mistake_lower',
        round_number: 1,
        tick: 1320,
        sec: 5.0,
        kind: 'mistake',
        scope: 'player',
        severity: 'high',
        player_id: 'steam:101',
        team_id: 'team:t',
        side: 'T',
        callout: 'B Site',
        summary_key: 'criticalMoments.mistake_exposed_repeek',
        summary_params: { code: 'EXPOSED_REPEEK' },
      },
    ],
    rounds: [
      {
        round_number: 1,
        phase: 'regulation',
        side_by_team: { 'team:t': 'T', 'team:ct': 'CT' },
        boundaries: { live_start_tick: 1000, end_tick: 1600, official_end_tick: 1600 },
        events: [],
        utility_throws: [],
        snapshots_by_player: [
          {
            player_id: 'steam:101',
            rows: [
              [1000, 620, -780, -250, 100, 100, 1, 90, 0, 'ak47', 1, 0],
              [1120, 640, -790, -250, 100, 100, 1, 90, 0, 'ak47', 1, 0],
              [1320, 600, -820, -680, 100, 100, 1, 90, 0, 'ak47', 1, 0],
              [1600, 600, -820, -680, 100, 100, 1, 90, 0, 'ak47', 1, 0],
            ],
          },
          {
            player_id: 'steam:202',
            rows: [
              [1000, 900, -900, -680, 100, 100, 1, -90, 0, 'm4a1', 1, 0],
              [1600, 900, -900, -680, 100, 100, 1, -90, 0, 'm4a1', 1, 0],
            ],
          },
        ],
      },
    ],
  };

  let nukeNow = 1000;
  let nukeQueue = [];
  let nukeSeq = 1;
  const nukePauses = [];
  const nukeEngine = radarFa.createReplayEngine(nukeDeep, {
    roundNumber: 1,
    locale: 'fa',
    focusPlayerId: 'steam:101',
    autoPauseCritical: true,
    nowFn: () => nukeNow,
    requestAnimationFrameFn: (cb) => {
      const id = nukeSeq++;
      nukeQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrameFn: (id) => {
      nukeQueue = nukeQueue.filter((j) => j.id !== id);
    },
    onCriticalPause: (moment) => nukePauses.push(moment.id),
  });
  const nukeMoments = nukeEngine.getCriticalMoments();
  const deckFromExplicit = radarFa.resolveReplayDeckForMoment(
    { kind: 'good_play', level: 'upper', callout: 'A Site' },
    null,
    { mapKey: 'de_nuke', isMultiLevel: true }
  );
  const deckFromCallout = radarFa.resolveReplayDeckForMoment(
    { kind: 'mistake', callout: 'B Site' },
    null,
    { mapKey: 'de_nuke', isMultiLevel: true }
  );
  const deckMirageDisabled = radarFa.resolveReplayDeckForMoment(
    { kind: 'good_play', level: 'lower', callout: 'B Site' },
    null,
    { mapKey: 'de_mirage', isMultiLevel: false }
  );

  nukeEngine.play();
  for (let i = 0; i < 40 && nukeEngine.getState().playing; i += 1) {
    nukeNow += 100;
    const job = nukeQueue.shift();
    if (job) job.cb(nukeNow);
  }
  const pausedAtGood = nukeEngine.getState().activeCriticalMoment?.id;
  nukeEngine.play();
  for (let i = 0; i < 50 && nukeEngine.getState().playing; i += 1) {
    nukeNow += 100;
    const job = nukeQueue.shift();
    if (job) job.cb(nukeNow);
  }
  const pausedAtLower = nukeEngine.getState().activeCriticalMoment?.id;
  nukeEngine.destroy();

  check(
    nukeMoments.length === 2
      && nukeMoments[0].id === 'cm_nuke_good_upper'
      && nukeMoments[1].id === 'cm_nuke_mistake_lower'
      && !nukeMoments.some((m) => m.id === 'cm_nuke_enemy_good_hidden')
      && nukePauses[0] === 'cm_nuke_good_upper'
      && nukePauses[1] === 'cm_nuke_mistake_lower'
      && pausedAtGood === 'cm_nuke_good_upper'
      && pausedAtLower === 'cm_nuke_mistake_lower'
      && deckFromExplicit === 'upper'
      && deckFromCallout === 'lower'
      && deckMirageDisabled === null,
    'Verdicts keep focus player good_play, exclude enemy good_play, auto-pause on good_play, and resolve de_nuke upper/lower decks cleanly'
  );

  // 9. E2E openRadarFullscreen on Nuke auto-switches viewState.levelFilter upper <-> lower on jump/next/prev/[ and allows manual override
  const fsDocListeners = new Map();
  const makeMiniFsEl = (tag = 'div') => {
    const attrs = new Map();
    let _innerHTML = '';
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      style: {},
      disabled: false,
      children: [],
      classList: {
        add: (...cls) => {
          const s = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          cls.forEach((c) => c && s.add(c));
          el.className = Array.from(s).join(' ');
        },
        remove: (...cls) => {
          const drop = new Set(cls);
          el.className = String(el.className || '').split(/\s+/).filter((c) => c && !drop.has(c)).join(' ');
        },
        toggle: (cls, force) => {
          const s = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          const add = force !== undefined ? Boolean(force) : !s.has(cls);
          if (add) s.add(cls); else s.delete(cls);
          el.className = Array.from(s).join(' ');
          return add;
        },
        contains: (cls) => String(el.className || '').split(/\s+/).includes(cls),
      },
      setAttribute: (k, v) => {
        attrs.set(String(k), String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'class') el.className = String(v);
      },
      getAttribute: (k) => (k === 'id' ? el.id : (k === 'class' ? el.className : (attrs.get(String(k)) ?? null))),
      appendChild: (ch) => { el.children.push(ch); return ch; },
      insertAdjacentHTML: () => {},
      remove: () => { el.removed = true; },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 720 }),
      closest: () => null,
      matches: () => false,
      querySelector: (sel) => el.querySelectorAll(sel)[0] || null,
      querySelectorAll: (sel) => {
        const s = String(sel || '').trim();
        if (s.startsWith('#')) {
          const id = s.slice(1);
          if (new RegExp(`id=["']${id}["']`).test(_innerHTML)) {
            const sub = makeMiniFsEl('div');
            sub.id = id;
            return [sub];
          }
          return [];
        }
        const m = s.match(/^\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
        if (!m) return [];
        const [, aName, aVal] = m;
        const re = aVal !== undefined
          ? new RegExp(`${aName}=["']${aVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'g')
          : new RegExp(`${aName}=["']([^"']*)["']`, 'g');
        const out = [];
        let match;
        while ((match = re.exec(_innerHTML)) !== null) {
          const sub = makeMiniFsEl('button');
          sub.setAttribute(aName, aVal !== undefined ? aVal : match[1]);
          out.push(sub);
        }
        return out;
      },
      get innerHTML() { return _innerHTML; },
      set innerHTML(v) { _innerHTML = String(v || ''); },
    };
    return el;
  };
  const bodyStub = makeMiniFsEl('body');
  const htmlStub = makeMiniFsEl('html');
  const fsSandboxWin = {
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: { language: 'fa-IR' },
    location: { pathname: '/fa' },
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: () => {},
    removeEventListener: () => {},
    document: {
      body: bodyStub,
      documentElement: htmlStub,
      getElementById: (id) => bodyStub.children.find((c) => c.id === id) || null,
      createElement: (tag) => makeMiniFsEl(tag),
      addEventListener: (ev, fn) => fsDocListeners.set(ev, fn),
      removeEventListener: (ev) => fsDocListeners.delete(ev),
    },
  };
  fsSandboxWin.window = fsSandboxWin;
  const fsCtx = {
    window: fsSandboxWin,
    document: fsSandboxWin.document,
    globalThis: fsSandboxWin,
    localStorage: fsSandboxWin.localStorage,
    module: { exports: {} },
    exports: {},
    console,
    Math,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(I18N_JS_PATH, 'utf8'), fsCtx, { filename: 'public/i18n/i18n.js' });
  vm.runInNewContext(radarSrc, fsCtx, { filename: 'public/radar-map.js' });
  const radarFs = fsSandboxWin.CS2RadarMap;
  const nukeDs = { mapKey: 'de_nuke', mapLabel: 'Nuke', supported: true, isMultiLevel: true, counts: {}, points: {} };
  const viewStateFs = { levelFilter: 'all', layers: { kills: true, deaths: true, bomb_plants: true, utility: true } };
  radarFs.openRadarFullscreen(nukeDs, viewStateFs, {
    locale: 'fa',
    deepDoc: nukeDeep,
    focusPlayerId: 'steam:101',
    initialMode: 'replay',
    initialRoundNumber: 1,
    initialCriticalMomentId: 'cm_nuke_good_upper',
  });
  const levelAfterLanding = viewStateFs.levelFilter;
  const modalNode = bodyStub.children.find((c) => c.id === 'cs2-radar-fs-modal');
  const nextBtnStub = makeMiniFsEl('button');
  nextBtnStub.setAttribute('data-fs-replay-action', 'next-critical');
  nextBtnStub.closest = (sel) => (sel === '[data-fs-replay-action]' ? nextBtnStub : null);
  modalNode.onclick({ target: nextBtnStub });
  const levelAfterNext = viewStateFs.levelFilter;
  const keyFn = fsDocListeners.get('keydown');
  if (keyFn) keyFn({ key: '[', target: null, preventDefault: () => {} });
  const levelAfterPrevShortcut = viewStateFs.levelFilter;
  const allDeckStub = makeMiniFsEl('button');
  allDeckStub.setAttribute('data-fs-level', 'all');
  allDeckStub.closest = (sel) => (sel === '[data-fs-level]' ? allDeckStub : null);
  modalNode.onclick({ target: allDeckStub });
  const levelAfterManualOverride = viewStateFs.levelFilter;
  radarFs.closeRadarFullscreen();

  check(
    levelAfterLanding === 'upper'
      && levelAfterNext === 'lower'
      && levelAfterPrevShortcut === 'upper'
      && levelAfterManualOverride === 'all',
    'Fullscreen Nuke replay auto-switches deck upper -> lower -> upper on critical moment landing/next/[ and preserves manual override'
  );

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    console.log(`\nreplay_critical_autopause_test: ${passed} passed, ${failed} failed.`);
  }
  return { passed, failed, total: results.length, results };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const summary = runReplayCriticalAutoPauseTests({ quiet: false });
  if (summary.failed > 0) process.exit(1);
}
