import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { convertCoachStratDiagramToBoardDoc } from '../../public/js/components/strat-board.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const RADAR_JS_PATH = path.join(ROOT_DIR, 'public', 'radar-map.js');
const MATCHES_JS_PATH = path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches.js');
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
      return Promise.reject(new Error('No network/AI calls allowed in replay pause card'));
    },
  };
  win.window = win;
  win.fetch = ctx.fetch;
  vm.runInNewContext(i18nSrc, ctx, { filename: 'public/i18n/i18n.js' });
  vm.runInNewContext(radarSrc, ctx, { filename: 'public/radar-map.js' });
  return {
    CS2RadarMap: win.CS2RadarMap || ctx.module.exports,
    getFetchCalls: () => fetchCalls,
  };
}

function buildSamplePauseReplay() {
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
        kind: 'mistake',
        severity: 'high',
        confidence: 'high',
        callout: 'A Ramp',
        player_id: 'steam:101',
        side: 'T',
        summary_key: 'criticalMoments.mistake_exposed_repeek',
        summary_params: { code: 'EXPOSED_REPEEK' },
        evidence_refs: {
          event_id: 'ev_kill_1200',
          mistake_code: 'EXPOSED_REPEEK',
          buy_tier: 'full_buy',
          time_left_sec: 72,
          man_diff: -1,
          teammate_nearest_m: 19,
          round_outcome_reason: 'opening_pick_loss',
        },
      },
      {
        id: 'cm_r1_2',
        round_number: 1,
        tick: 1500,
        sec: 7.8125,
        kind: 'utility_fail',
        severity: 'medium',
        confidence: 'low',
        score: null,
        callout: 'Mid',
        player_id: 'steam:101',
        side: 'T',
        summary_key: 'criticalMoments.utility_wasted',
        summary_params: { utility_type: 'smokegrenade' },
        evidence_refs: {
          utility_type: 'smokegrenade',
          utility_impact_tier: 'neutral_insufficient',
          utility_score: null,
          reason_tags: ['missed_choke'],
        },
      },
    ],
    rounds: [
      {
        round_number: 1,
        phase: 'regulation',
        side_by_team: { 'team:initial-t': 'T', 'team:initial-ct': 'CT' },
        boundaries: { live_start_tick: 1000, end_tick: 2200, official_end_tick: 2200 },
        events: [
          {
            event_id: 'ev_kill_1200',
            type: 'kill',
            tick: 1200,
            sec: 3.125,
            callout: 'A Ramp',
            attacker_id: 'steam:201',
            victim_id: 'steam:101',
            side: 'CT',
          },
        ],
        utility_throws: [],
        snapshots_by_player: [
          { player_id: 'steam:101', rows: makeRows(1000, 2200, 64, -500, -1850) },
          { player_id: 'steam:201', rows: makeRows(1000, 2200, 64, -700, -1700) },
        ],
      },
    ],
  };
}

export function runReplayCriticalPauseCardTests({ quiet = false } = {}) {
  const results = [];
  const check = (cond, name, detail = '') => {
    results.push({ name, ok: Boolean(cond), detail });
    if (!quiet) {
      console.log(`${cond ? 'PASS' : 'FAIL'} — ${name}${cond || !detail ? '' : ` (${detail})`}`);
    }
  };

  const { CS2RadarMap: radarFa, getFetchCalls } = loadRadarSandbox('fa');
  const { CS2RadarMap: radarEn } = loadRadarSandbox('en');

  // 1. Deterministic pause-card model across all 6 kinds & explicit null Model C insufficient state
  const sampleKinds = [
    {
      id: 'm_mistake',
      kind: 'mistake',
      round_number: 4,
      tick: 2200,
      sec: 14,
      callout: 'A Ramp',
      confidence: 'high',
      summary_key: 'criticalMoments.mistake_exposed_repeek',
      summary_params: { code: 'EXPOSED_REPEEK' },
      evidence_refs: { mistake_code: 'EXPOSED_REPEEK', time_left_sec: 61, buy_tier: 'full_buy' },
    },
    {
      id: 'm_denial',
      kind: 'tactical_denial',
      round_number: 5,
      tick: 2800,
      sec: 11,
      callout: 'B Apartments',
      score: 88,
      summary_key: 'criticalMoments.utility_denial_delay',
      summary_params: { utility_type: 'molotov', delay_sec: 5 },
      evidence_refs: { utility_type: 'molotov_inc', utility_impact_tier: 'tactical_denial', utility_score: 88 },
    },
    {
      id: 'm_util_fail',
      kind: 'utility_fail',
      round_number: 6,
      tick: 3100,
      sec: 16,
      callout: 'Mid',
      score: null,
      confidence: 'low',
      summary_key: 'criticalMoments.utility_wasted',
      summary_params: { utility_type: 'smokegrenade' },
      evidence_refs: { utility_type: 'smokegrenade', utility_impact_tier: 'neutral_insufficient', utility_score: null },
    },
    { id: 'm_untraded', kind: 'untraded_death', round_number: 7, tick: 3600, sec: 22, callout: 'Palace', evidence_refs: { teammate_nearest_m: 34 } },
    { id: 'm_swing', kind: 'swing', round_number: 8, tick: 4100, sec: 31, callout: 'A Site', summary_params: { delta_pct: 32.5 } },
    { id: 'm_clutch', kind: 'clutch', round_number: 9, tick: 4800, sec: 48, callout: 'B Site', summary_params: { situation: '1v2' } },
    {
      id: 'm_good_play',
      kind: 'good_play',
      round_number: 10,
      tick: 5200,
      sec: 28,
      callout: 'B Site',
      level: 'lower',
      confidence: 'high',
      summary_key: 'criticalMoments.good_play_clutch_conversion',
      summary_params: { code: 'CLUTCH_CONVERSION', level: 'lower' },
      evidence_refs: { good_play_code: 'CLUTCH_CONVERSION', level: 'lower' },
    },
  ];
  const modelsFa = sampleKinds.map((m) => radarFa.buildCriticalMomentPauseCardModel(m, { isFa: true }));
  const goodPlayEn = radarEn.buildCriticalMomentPauseCardModel(sampleKinds[6], { isFa: false });
  const utilFailEn = radarEn.buildCriticalMomentPauseCardModel(sampleKinds[2], { isFa: false });
  const utilDenialEn = radarEn.buildCriticalMomentPauseCardModel(sampleKinds[1], { isFa: false });
  check(
    modelsFa.length === 7
      && modelsFa.every((m) => m && typeof m.cause === 'string' && m.cause.length > 10 && m.metaItems.length >= 2)
      && modelsFa[6].kind === 'good_play'
      && modelsFa[6].polarity === 'positive'
      && modelsFa[6].level === 'lower'
      && modelsFa[6].causeLabel.includes('به نفع')
      && goodPlayEn.metaItems.some((item) => item.includes('Lower deck'))
      && modelsFa[1].utilityScore === 88
      && utilDenialEn.metaItems.some((item) => item.includes('88/100'))
      && modelsFa[2].utilityScore === null
      && modelsFa[2].metaItems.some((item) => item.includes('null'))
      && !modelsFa[2].metaItems.some((item) => item.includes('0/100'))
      && utilFailEn.metaItems.some((item) => item.includes('Insufficient spatial evidence (null)'))
      && radarFa.buildCriticalMomentPauseCardModel(null) === null,
    'buildCriticalMomentPauseCardModel deterministically covers all 7 kinds (including good_play & deck label) & keeps Model C null honest'
  );

  // 2. HTML rendering, XSS escaping, zero pill badges, dismissed state & 3 CTA buttons
  const xssMoment = {
    id: 'cm_xss_1',
    round_number: 3,
    tick: 1900,
    sec: 12,
    kind: 'mistake',
    callout: '<script>alert(1)</script>',
    summary_key: 'criticalMoments.mistake_exposed_repeek',
    summary_params: { code: '<img src=x onerror=alert(2)>' },
    evidence_refs: { mistake_code: '<svg onload=alert(3)>' },
  };
  const cardHtmlFa = radarFa.renderReplayCriticalPauseCardHtml(xssMoment, { isFa: true, hasCoach: true, hasStratBoard: true });
  const cardHtmlEnDisabled = radarEn.renderReplayCriticalPauseCardHtml(sampleKinds[0], { isFa: false, hasCoach: false, hasStratBoard: false });
  const cardHtmlDismissed = radarFa.renderReplayCriticalPauseCardHtml(sampleKinds[0], { isFa: true, dismissed: true });
  check(
    cardHtmlFa.includes('dir="rtl"')
      && !cardHtmlFa.includes('<script>')
      && !cardHtmlFa.includes('<img src=x')
      && !cardHtmlFa.includes('<svg onload=')
      && cardHtmlFa.includes('&lt;script&gt;alert(1)&lt;/script&gt;')
      && cardHtmlFa.includes('data-fs-replay-action="dismiss-pause-card"')
      && cardHtmlFa.includes('data-fs-replay-action="resume-from-card"')
      && cardHtmlFa.includes('data-fs-replay-action="ask-critical-moment"')
      && cardHtmlFa.includes('data-fs-replay-action="open-critical-strat"')
      && !cardHtmlFa.includes('badge')
      && !cardHtmlFa.includes('pill')
      && cardHtmlEnDisabled.includes('dir="ltr"')
      && cardHtmlEnDisabled.includes('data-fs-replay-action="ask-critical-moment" disabled')
      && cardHtmlEnDisabled.includes('data-fs-replay-action="open-critical-strat" disabled')
      && cardHtmlDismissed === '',
    'renderReplayCriticalPauseCardHtml renders FA/EN cards with 3 action buttons, unboxed metadata, XSS escape & dismiss toggle'
  );

  // 3. Deep Coach Query constructs full Phase 4 CoachSceneContext with <=4 nearbyEvents & zero club leaks
  const replayData = buildSamplePauseReplay();
  const dsFa = { mapKey: 'de_mirage', mapLabel: 'Mirage', matchId: 'm_solo_433', focusPlayerId: 'steam:101' };
  const coachQuery = radarFa.buildCriticalMomentCoachQuery(
    replayData.critical_moments[0],
    dsFa,
    { roundNumber: 1, tick: 1200, elapsedSec: 3.125 },
    { locale: 'fa', rawRound: replayData.rounds[0] }
  );
  const ctxObj = coachQuery?.coachSceneContext;
  const nukeGoodCoachQuery = radarEn.buildCriticalMomentCoachQuery(
    sampleKinds[6],
    { mapKey: 'de_nuke', mapLabel: 'Nuke', matchId: 'm_nuke_7', focusPlayerId: 'steam:101', isMultiLevel: true },
    { roundNumber: 10, tick: 5200, elapsedSec: 28 },
    { locale: 'en' }
  );
  check(
    Boolean(coachQuery)
      && coachQuery.prompt.length > 40
      && coachQuery.prompt.length <= 880
      && !coachQuery.prompt.includes('بهاره')
      && !coachQuery.prompt.includes('فرتنگ')
      && ctxObj?.schema_version === '6.0.0'
      && ctxObj?.source_page === 'replay_2d'
      && ctxObj?.matchId === 'm_solo_433'
      && ctxObj?.roundNumber === 1
      && ctxObj?.tick === 1200
      && ctxObj?.mistakeCode === 'EXPOSED_REPEEK'
      && ctxObj?.criticalMomentId === 'cm_r1_1'
      && Array.isArray(ctxObj?.nearbyEvents)
      && ctxObj.nearbyEvents.length === 1
      && ctxObj.nearbyEvents[0].event_id === 'ev_kill_1200'
      && nukeGoodCoachQuery?.radarFocus?.deckLevel === 'lower'
      && nukeGoodCoachQuery?.coachSceneContext?.level === 'lower'
      && nukeGoodCoachQuery?.coachSceneContext?.verdictCode === 'CLUTCH_CONVERSION'
      && nukeGoodCoachQuery?.coachSceneContext?.verdictPolarity === 'positive',
    'buildCriticalMomentCoachQuery builds schema_version 6.0.0 replay_2d CoachSceneContext (incl. good_play & deckLevel) with zero club leakage'
  );

  // 4. Strat Board Draft bridges live frame coordinates into [24..1000] elements & converts cleanly via strat-board.js
  const sampleFrame = {
    roundNumber: 1,
    tick: 1200,
    elapsedSec: 3.125,
    players: [
      { playerId: 'steam:101', side: 'T', alive: true, radarPos: { radar_x: 682, radar_y: 744 } },
      { playerId: 'steam:201', side: 'CT', alive: true, radarPos: { radar_x: 710, radar_y: 590 } },
    ],
  };
  const stratDraft = radarFa.buildCriticalMomentStratDraft(replayData.critical_moments[0], dsFa, sampleFrame, { isFa: true });
  const convertedBoard = stratDraft
    ? convertCoachStratDiagramToBoardDoc({
        map: stratDraft.mapSlug,
        side: stratDraft.side,
        title: stratDraft.title,
        notes: stratDraft.notes,
        elements: stratDraft.elements,
      })
    : null;
  const allCoordsValid = Boolean(stratDraft?.elements?.length) && stratDraft.elements.every((el) =>
    Number.isFinite(el.x) && Number.isFinite(el.y) && el.x >= 24 && el.x <= 1000 && el.y >= 24 && el.y <= 1000
      && (el.x2 == null || (el.x2 >= 24 && el.x2 <= 1000 && el.y2 >= 24 && el.y2 <= 1000))
  );
  check(
    stratDraft?.mapSlug === 'mirage'
      && stratDraft?.side === 'T'
      && stratDraft?.sourceContext?.source_page === 'replay_2d'
      && stratDraft?.sourceContext?.criticalMomentId === 'cm_r1_1'
      && allCoordsValid
      && Boolean(convertedBoard)
      && convertedBoard.slug === 'mirage'
      && convertedBoard.map === 'de_mirage'
      && Array.isArray(convertedBoard.items)
      && convertedBoard.items.length >= stratDraft.elements.length,
    'buildCriticalMomentStratDraft emits valid [24..1000] elements compatible with convertCoachStratDiagramToBoardDoc'
  );

  // 5. E2E auto-pause drives pause card on exact tick with 0 AI calls & clears cleanly on resume
  let nowMs = 500;
  let rafQueue = [];
  let rafId = 1;
  let latestFrame = null;
  const engine = radarFa.createReplayEngine(replayData, {
    roundNumber: 1,
    locale: 'fa',
    autoPauseCritical: true,
    nowFn: () => nowMs,
    requestAnimationFrameFn: (cb) => {
      const id = rafId++;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrameFn: (id) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    },
    onFrame: (frame) => {
      latestFrame = frame;
    },
  });
  engine.play();
  for (let i = 0; i < 40 && engine.getState().playing; i += 1) {
    nowMs += 100;
    const job = rafQueue.shift();
    if (job) job.cb(nowMs);
  }
  const pausedMoment = latestFrame?.activeCriticalMoment;
  const pausedCardHtml = radarFa.renderReplayCriticalPauseCardHtml(pausedMoment, { isFa: true });
  engine.play();
  const afterResumeMoment = engine.getState().activeCriticalMoment;
  engine.destroy();
  check(
    pausedMoment?.id === 'cm_r1_1'
      && pausedCardHtml.includes('data-fs-cm-card="cm_r1_1"')
      && pausedCardHtml.includes('EXPOSED_REPEEK') === false
      && pausedCardHtml.includes('EXPOSED REPEEK')
      && afterResumeMoment === null
      && getFetchCalls() === 0,
    'E2E replay auto-pause triggers deterministic pause card at 0 AI cost and clears on resume'
  );

  // 6. Fullscreen modal + matches.js wiring, solo/club isolation & stage pointer exclusion
  const radarSrc = fs.readFileSync(RADAR_JS_PATH, 'utf8');
  const matchesSrc = fs.readFileSync(MATCHES_JS_PATH, 'utf8');
  check(
    radarSrc.includes("id=\"cs2-fs-cm-card-host\"")
      && radarSrc.includes("closest?.('.cs2-radar-cm-card')")
      && radarSrc.includes("rAct === 'dismiss-pause-card'")
      && radarSrc.includes("rAct === 'resume-from-card'")
      && radarSrc.includes("rAct === 'ask-critical-moment'")
      && radarSrc.includes("rAct === 'open-critical-strat'")
      && radarSrc.includes('dismissedPauseMomentId')
      && matchesSrc.includes('convertCoachStratDiagramToBoardDoc')
      && matchesSrc.includes('setPendingStratBoardDraft')
      && (matchesSrc.match(/onOpenStratBoard:\s*\(stratDraft\b/g) || []).length >= 2
      && matchesSrc.includes('isClubMatch && !isPublicUserSession() && isLobbyMemberSession()')
      && matchesSrc.includes('/lobby/strats')
      && matchesSrc.includes('/lineups?tab=board&map='),
    'radar-map.js & matches.js wire all pause card actions, stage exclusions & solo/club Strat Board isolation'
  );

  // 7. CSS responsive + reduced-motion rules & SW >= v159
  const baseCss = fs.readFileSync(BASE_CSS_PATH, 'utf8');
  const swJs = fs.readFileSync(SW_JS_PATH, 'utf8');
  const swVerMatch = /cs2-lobby-pwa-v(\d+)/.exec(swJs);
  const swVer = swVerMatch ? Number(swVerMatch[1]) : 0;
  check(
    baseCss.includes('.cs2-radar-cm-card-host')
      && baseCss.includes('.cs2-radar-cm-card {')
      && baseCss.includes('.cs2-radar-cm-card__btn.is-primary')
      && baseCss.includes('min-height: 40px;')
      && baseCss.includes('.cs2-radar-cm-card__close,\n  .cs2-radar-cm-card__btn {\n    transition: none;')
      && swVer >= 159,
    'base.css defines overlay, responsive mobile (>=40px touch), reduced-motion rules & SW >= v159'
  );

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    console.log(`\nreplay_critical_pause_card_test: ${passed} passed, ${failed} failed.`);
  }
  return { passed, failed, total: results.length, results };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const summary = runReplayCriticalPauseCardTests({ quiet: false });
  if (summary.failed > 0) process.exit(1);
}
