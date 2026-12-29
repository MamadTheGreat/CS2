import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isValidCoachSceneContext, sanitizeCoachSceneContext } from '../../public/js/core/coach-scene-context.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

function countOpenChatCallsWithContext(src) {
  const callRe = /openChatWithPrompt\s*\(/g;
  let total = 0;
  let withCtx = 0;
  let m;
  while ((m = callRe.exec(src)) !== null) {
    total += 1;
    const windowStr = src.slice(m.index, m.index + 900);
    if (windowStr.includes('coachSceneContext')) withCtx += 1;
  }
  return { total, withCtx };
}

export function runCoachSceneWiringTests({ quiet = false } = {}) {
  const results = [];
  const check = (cond, name, detail = '') => {
    results.push({ name, ok: Boolean(cond), detail });
    if (!quiet) {
      console.log(`${cond ? 'PASS' : 'FAIL'} — ${name}${cond || !detail ? '' : ` (${detail})`}`);
    }
  };

  // 1. state.js includes coachSceneContext in initial chat state
  const stateSrc = readText('public/js/core/state.js');
  check(
    /function createInitialChat[\s\S]*?coachSceneContext:\s*null/.test(stateSrc),
    'state.js initializes coachSceneContext: null inside createInitialChat()'
  );

  // 2. chat-widget.js wiring
  const chatSrc = readText('public/js/components/chat-widget.js');
  check(
    chatSrc.includes("from '../core/coach-scene-context.js'")
      && chatSrc.includes('export function setChatCoachSceneContext(')
      && chatSrc.includes('coachSceneContext: snap.chat.coachSceneContext || null')
      && chatSrc.includes('coachSceneContext: null')
      && chatSrc.includes("typeof input === 'string'")
      && chatSrc.includes("curScene?.source_page === 'radar_overview'"),
    'chat-widget.js exports setChatCoachSceneContext, attaches payload, guards string call & clears stale state'
  );

  // 3. radar-map.js VM test: buildRadarCoachQuery returns valid CoachSceneContext
  const radarSrc = readText('public/radar-map.js');
  const sandbox = {
    window: { CS2I18n: { getLocale: () => 'en', t: (k) => k } },
    document: { createElement: () => ({}) },
    console,
    Math,
    Number,
    String,
    Object,
    Array,
    Set,
    Map,
    JSON,
    RegExp,
    isFinite,
    parseInt,
    parseFloat,
  };
  vm.runInNewContext(radarSrc, sandbox);
  const R = sandbox.window.CS2RadarMap;
  const ds = R.extractMatchRadarPoints({
    mapName: 'de_mirage',
    matchId: 'pm-test-413',
    focusPlayerId: 'steam:76561198000000413',
    deep: {
      rounds: [
        {
          round_number: 5,
          kills: [{ round: 5, tick: 12000, sec: 22.5, attacker_steamid: '76561198000000413', victim_steamid: '76561198000000999', victim_callout: 'Mid', attacker_callout: 'Window', radar_x: 500, radar_y: 450 }],
          utility_throws: [{ round: 5, tick: 11800, type: 'molotov', side: 'CT', end_position: { x: -600, y: -1500, z: -168 }, utility_impact_tier: 'tactical_denial' }],
        },
      ],
    },
  });
  const qEn = R.buildRadarCoachQuery(
    { ...ds, matchId: 'pm-test-413', focusPlayerId: 'steam:76561198000000413' },
    { focusScope: 'player', levelFilter: 'all', roundFilter: 5, layers: { kills: true, deaths: true, bomb_plants: true, utility: true } },
    { zoneName: 'Mid', eventFocus: 'deaths', mode: 'single', locale: 'en' }
  );
  const sanitizedQ = sanitizeCoachSceneContext(qEn?.coachSceneContext, { defaultLocale: 'en' });
  const radarQueryHits = (radarSrc.match(/const coachSceneContext = \{/g) || []).length;
  check(
    Boolean(qEn?.coachSceneContext)
      && isValidCoachSceneContext(sanitizedQ)
      && sanitizedQ.source_page === 'radar_overview'
      && sanitizedQ.mapName === 'de_mirage'
      && sanitizedQ.callout === 'Mid'
      && sanitizedQ.roundNumber === 5
      && sanitizedQ.matchId === 'pm-test-413'
      && radarQueryHits >= 3,
    'radar-map.js emits valid CoachSceneContext from all 3 query builders (zone, event, positioning)',
    `hits=${radarQueryHits}, scene=${JSON.stringify(sanitizedQ)}`
  );

  // 4. Every openChatWithPrompt call across all 5 page controllers sends coachSceneContext
  const pages = [
    { file: 'public/js/pages/matches.js', minCalls: 9 },
    { file: 'public/js/pages/dashboard.js', minCalls: 2 },
    { file: 'public/js/pages/coach.js', minCalls: 3 },
    { file: 'public/js/pages/maps.js', minCalls: 3 },
    { file: 'public/js/pages/upload.js', minCalls: 1 },
  ];
  const pageReport = [];
  let allPagesOk = true;
  for (const p of pages) {
    const src = readText(p.file);
    const { total, withCtx } = countOpenChatCallsWithContext(src);
    pageReport.push(`${path.basename(p.file)}:${withCtx}/${total}`);
    if (total < p.minCalls || withCtx !== total) {
      allPagesOk = false;
    }
  }
  check(
    allPagesOk,
    '100% of openChatWithPrompt() calls across matches, dashboard, coach, maps & upload send coachSceneContext',
    pageReport.join(', ')
  );

  // 5. matches.js differentiates source_page values & preserves mistake/outcome metadata
  const matchesSrc = readText('public/js/pages/matches.js');
  check(
    matchesSrc.includes("source_page: 'match_mistakes'")
      && matchesSrc.includes("source_page: 'replay_2d'")
      && matchesSrc.includes("source_page: 'radar_overview'")
      && matchesSrc.includes("source_page: 'match_detail'")
      && matchesSrc.includes('mistakeCode: found.code || null')
      && matchesSrc.includes('roundOutcomeReason: rObj?.round_outcome_reason || null'),
    'matches.js sets exact source_page values and forwards mistakeCode/roundOutcomeReason'
  );

  // 6. upload.js no longer passes raw string to openChatWithPrompt
  const uploadSrc = readText('public/js/pages/upload.js');
  check(
    !uploadSrc.includes('openChatWithPrompt(prompt)')
      && uploadSrc.includes('coachSceneContext: buildCoachSceneContext('),
    'upload.js passes structured object + CoachSceneContext instead of raw string'
  );

  // 7. SW cache bumped >= v156 and precaches coach-scene-context.js
  const swSrc = readText('public/sw.js');
  const swMatch = /CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/.exec(swSrc);
  check(
    Boolean(swMatch && Number(swMatch[1]) >= 156)
      && swSrc.includes("'/js/core/coach-scene-context.js'"),
    'sw.js CACHE_NAME >= v156 and precaches /js/core/coach-scene-context.js',
    swMatch?.[0] || 'none'
  );

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    console.log(`\ncoach_scene_wiring_test: ${passed} passed, ${failed} failed.`);
  }
  return { passed, failed, total: results.length, results };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const summary = runCoachSceneWiringTests({ quiet: false });
  if (summary.failed > 0) process.exit(1);
}
