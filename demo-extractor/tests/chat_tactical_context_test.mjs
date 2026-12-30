import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildChatbotSiteContext, buildTacticalContextBlock, sanitizeCoachSceneContext } from '../../server/services/ai-context.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function makeBaseData() {
  return {
    teams: [
      { id: 't1', name: 'بهاره' },
      { id: 't2', name: 'فرتنگ' },
      { id: 't3', name: 'SecretClubSquad' },
    ],
    maps: [{ id: 'de_mirage', name: 'de_mirage', active: true }],
    categories: [{ id: 'c1', name: 'League 5v5', description: 'Internal lobby' }],
    players: [
      { id: 'p1', name: 'TestPlayer', username: 'testplayer', steamId: '76561198000000001', teamId: 't1' },
    ],
    matches: [],
    rounds: [],
    medals: [],
    lobby: {},
  };
}

function makeAuthPlayer() {
  return {
    id: 'fb_test_user',
    name: 'SoloPlayer',
    username: 'solo_user',
    steamId: '76561198000000099',
  };
}

export function runChatTacticalContextTests({ quiet = false } = {}) {
  const results = [];
  const check = (cond, name, detail = '') => {
    results.push({ name, ok: Boolean(cond), detail });
    if (!quiet) {
      console.log(`${cond ? 'PASS' : 'FAIL'} — ${name}${cond || !detail ? '' : ` (${detail})`}`);
    }
  };

  // 1. Barrel exports exist
  check(
    typeof buildChatbotSiteContext === 'function'
      && typeof buildTacticalContextBlock === 'function'
      && typeof sanitizeCoachSceneContext === 'function',
    'ai-context barrel re-exports buildChatbotSiteContext, buildTacticalContextBlock & sanitizeCoachSceneContext'
  );

  // 2. Injects coachSceneContext, utilityModelC, roundOutcomeSummary, tacticalFactSheet for personal match
  const baseData = makeBaseData();
  const authPlayer = makeAuthPlayer();
  const ctxPopulated = buildChatbotSiteContext(
    baseData,
    authPlayer,
    [],
    { mode: 'match', matchId: 'pm-1' },
    {
      source: 'personal-steam-drive',
      map_name: 'de_mirage',
      overview: {
        summary: {
          utility_summary: {
            model_c_summary: {
              total_evaluated: 10,
              scored_count: 8,
              avg_utility_score: 64.5,
              tier_counts: {
                direct_impact: 3,
                tactical_denial: 3,
                neutral_insufficient: 2,
                wasted_failed: 2,
              },
            },
          },
        },
        rounds: [
          { round_number: 1, round_outcome_reason: 'elimination' },
          { round_number: 2, round_outcome_reason: 'bomb_defused' },
          { round_number: 3, round_outcome_reason: 'elimination' },
        ],
      },
      deep: {
        rounds: [
          { round_number: 1, utility_throws: [] },
        ],
      },
    },
    {
      dataSource: 'personal',
      locale: 'fa',
      personalMatches: [
        { id: 'pm-1', mode: 'premier', mapName: 'de_mirage', team1Score: 13, team2Score: 9, result: 'win' },
      ],
      coachSceneContext: {
        source_page: 'match_detail',
        matchId: 'pm-1',
        mapName: 'de_mirage',
        roundNumber: 2,
        callout: 'A Site',
        utilityImpactTier: 'tactical_denial',
        roundOutcomeReason: 'bomb_defused',
      },
    }
  );

  check(
    ctxPopulated.coachSceneContext?.source_page === 'match_detail'
      && ctxPopulated.activeScope?.coachSceneContext?.roundNumber === 2
      && ctxPopulated.utilityModelC?.avg_utility_score === 64.5
      && ctxPopulated.utilityModelC?.tier_counts?.tactical_denial === 3
      && ctxPopulated.roundOutcomeSummary?.elimination === 2
      && ctxPopulated.roundOutcomeSummary?.bomb_defused === 1
      && Boolean(ctxPopulated.tacticalFactSheet)
      && typeof ctxPopulated.tacticalFactSheet === 'object',
    'buildChatbotSiteContext injects coachSceneContext, utilityModelC, roundOutcomeSummary & tacticalFactSheet',
    JSON.stringify({
      scene: ctxPopulated.coachSceneContext?.source_page,
      mc: ctxPopulated.utilityModelC,
      ro: ctxPopulated.roundOutcomeSummary,
      hasSheet: Boolean(ctxPopulated.tacticalFactSheet),
    })
  );

  // 3. null-safe Model C (scored_count=0 forces avg_utility_score=null + neutral_insufficient directive FA/EN)
  const ctxZeroScored = buildChatbotSiteContext(
    baseData,
    authPlayer,
    [],
    { mode: 'all' },
    null,
    {
      dataSource: 'personal',
      locale: 'en',
      utilityModelC: {
        total_evaluated: 3,
        scored_count: 0,
        avg_utility_score: 77.7,
        tier_counts: {
          direct_impact: 0,
          tactical_denial: 0,
          neutral_insufficient: 3,
          wasted_failed: 0,
        },
      },
    }
  );
  const fallbackBlockFa = buildTacticalContextBlock({ utilityModelC: ctxZeroScored.utilityModelC }, { locale: 'fa' });
  const fallbackBlockEn = buildTacticalContextBlock({ utilityModelC: ctxZeroScored.utilityModelC }, { locale: 'en' });
  check(
    ctxZeroScored.utilityModelC?.avg_utility_score === null
      && ctxZeroScored.utilityModelC?.scored_count === 0
      && fallbackBlockFa.includes('avg=null')
      && fallbackBlockFa.includes('neutral_insufficient')
      && fallbackBlockEn.includes('avg=null')
      && fallbackBlockEn.includes('Never interpret neutral_insufficient'),
    'scored_count=0 forces avg_utility_score=null and emits FA/EN anti-misread directive',
    JSON.stringify({ mc: ctxZeroScored.utilityModelC, fa: fallbackBlockFa, en: fallbackBlockEn })
  );

  // 4. Legacy match without Model C / round_outcome_reason / tacticalFactSheet stays null/omitted
  const ctxLegacy = buildChatbotSiteContext(
    baseData,
    authPlayer,
    [],
    { mode: 'all' },
    null,
    { dataSource: 'personal', locale: 'fa', personalMatches: [] }
  );
  check(
    !('utilityModelC' in ctxLegacy)
      && !('roundOutcomeSummary' in ctxLegacy)
      && !('tacticalFactSheet' in ctxLegacy)
      && !('coachSceneContext' in ctxLegacy)
      && buildTacticalContextBlock(ctxLegacy, { locale: 'fa' }) === '',
    'legacy context omits utilityModelC/roundOutcomeSummary/tacticalFactSheet/coachSceneContext without fake zeros'
  );

  // 5. solo_pro strict club-leak scrubbing while preserving contract keys
  const ctxScrubbed = buildChatbotSiteContext(
    baseData,
    authPlayer,
    [],
    { mode: 'all' },
    null,
    {
      dataSource: 'personal',
      locale: 'fa',
      coachSceneContext: {
        source_page: 'radar_overview',
        mapName: 'de_mirage',
        callout: 'تیم بهاره در SecretClubSquad',
        utilityImpactTier: 'direct_impact',
        roundOutcomeReason: 'bomb_exploded',
      },
      tacticalFactSheet: {
        schema_version: '6.0.0',
        summary_key: 'test_key',
        note: 'مقایسه فرتنگ و بهاره و SecretClubSquad ممنوع است',
        conclusion_bounds: ['فقط داده واقعی'],
      },
    }
  );
  const scrubbedSerialized = JSON.stringify({
    scene: ctxScrubbed.coachSceneContext,
    sheet: ctxScrubbed.tacticalFactSheet,
  });
  check(
    !scrubbedSerialized.includes('بهاره')
      && !scrubbedSerialized.includes('فرتنگ')
      && !scrubbedSerialized.includes('SecretClubSquad')
      && ctxScrubbed.coachSceneContext?.source_page === 'radar_overview'
      && ctxScrubbed.coachSceneContext?.utilityImpactTier === 'direct_impact'
      && ctxScrubbed.coachSceneContext?.roundOutcomeReason === 'bomb_exploded'
      && ctxScrubbed.tacticalFactSheet?.schema_version === '6.0.0',
    'solo_pro scrubs static and dynamic club names while preserving contract keys',
    scrubbedSerialized
  );

  // 6. solo_pro firewall ignores group-sourced scopedMatchDemoCoaching
  const ctxFirewall = buildChatbotSiteContext(
    baseData,
    authPlayer,
    [],
    { mode: 'all' },
    {
      source: 'group-match-demo',
      utilityModelC: {
        total_evaluated: 5,
        scored_count: 5,
        avg_utility_score: 80,
        tier_counts: { direct_impact: 5, tactical_denial: 0, neutral_insufficient: 0, wasted_failed: 0 },
      },
      roundOutcomeSummary: { elimination: 12 },
      tacticalFactSheet: { schema_version: '6.0.0', note: 'group secret' },
    },
    { dataSource: 'personal', locale: 'en' }
  );
  check(
    !('utilityModelC' in ctxFirewall)
      && !('roundOutcomeSummary' in ctxFirewall)
      && !('tacticalFactSheet' in ctxFirewall),
    'solo_pro firewall blocks group-sourced utilityModelC, roundOutcomeSummary & tacticalFactSheet',
    JSON.stringify({
      hasMC: 'utilityModelC' in ctxFirewall,
      hasRO: 'roundOutcomeSummary' in ctxFirewall,
      hasTFS: 'tacticalFactSheet' in ctxFirewall,
    })
  );

  // 7. buildTacticalContextBlock formats scene + fact sheet cleanly
  const blockFormatted = buildTacticalContextBlock(ctxPopulated, { locale: 'fa', maxChars: 1400 });
  const blockEmpty = buildTacticalContextBlock(null, { locale: 'fa' });
  check(
    blockFormatted.includes('page=match_detail')
      && blockFormatted.includes('round=2')
      && blockFormatted.includes('utilTier=tactical_denial')
      && blockFormatted.includes('outcome=bomb_defused')
      && blockFormatted.length <= 2000
      && blockEmpty === '',
    'buildTacticalContextBlock formats active scene + fact sheet within prompt bounds',
    `len=${blockFormatted.length}`
  );

  // 8. ai.routes.js wires sanitizeCoachSceneContext + buildTacticalContextBlock + solo_pro scrub
  const aiRoutesSrc = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/ai.routes.js'), 'utf8');
  check(
    aiRoutesSrc.includes('sanitizeCoachSceneContext')
      && aiRoutesSrc.includes('buildTacticalContextBlock')
      && aiRoutesSrc.includes('req.body?.coachSceneContext')
      && aiRoutesSrc.includes('scrubClubLeaksInValue(tacticalContextBlockRaw'),
    'ai.routes.js imports and wires sanitizeCoachSceneContext & buildTacticalContextBlock with solo_pro scrub'
  );

  // 9. v7.0 verified_verdicts wiring through buildChatbotSiteContext + solo_pro scrub + ai.routes.js evaluatePlayerVerdicts
  const ctxVerdicts = buildChatbotSiteContext(
    baseData,
    authPlayer,
    [],
    { mode: 'match', matchId: 'pm-v7' },
    {
      source: 'personal-steam-drive',
      map_name: 'de_nuke',
      verdicts: {
        mistakes: [
          {
            id: 'mk_v7_1',
            code: 'DRY_PEEK_WITHOUT_FLASH',
            polarity: 'mistake',
            scope: 'player',
            confidence: 'high',
            round_number: 4,
            sec: 22.1,
            tick: 1414,
            callout: 'Squeaky بهاره SecretClubSquad',
            level: 'upper',
            player_id: '76561198000000099',
            impact_score: 80,
            evidence: { victim_active_weapon: 'ak47', man_state: '5v5', teammate_nearest_m: 15.0 },
          },
        ],
        good_plays: [
          {
            id: 'gp_v7_1',
            code: 'TRADE_KILL_EXECUTED',
            polarity: 'good_play',
            scope: 'player',
            confidence: 'high',
            round_number: 5,
            sec: 30.0,
            tick: 1920,
            callout: 'Yard فرتنگ',
            level: 'lower',
            player_id: '76561198000000099',
            impact_score: 72,
            evidence: { man_state: '4v4', teammate_nearest_m: 5.0 },
          },
        ],
      },
      overview: {
        match: { map_name: 'de_nuke' },
        rounds: [{ round_number: 4, round_outcome_reason: 'elimination' }],
      },
      deep: {
        coordinate_system: { map_name: 'de_nuke' },
        rounds: [{ round_number: 4, outcome: { winner_side: 'CT', round_outcome_reason: 'elimination' } }],
      },
    },
    {
      dataSource: 'personal',
      locale: 'fa',
      personalMatches: [{ id: 'pm-v7', mode: 'premier', mapName: 'de_nuke', team1Score: 13, team2Score: 10, result: 'win' }],
      coachSceneContext: { source_page: 'match_detail', matchId: 'pm-v7', mapName: 'de_nuke' },
    }
  );
  const vvSheet = ctxVerdicts.tacticalFactSheet?.verified_verdicts;
  const vvSerialized = JSON.stringify(vvSheet || {});
  check(
    Boolean(vvSheet)
      && vvSheet.mistakes?.length === 1
      && vvSheet.good_plays?.length === 1
      && vvSheet.mistakes[0].scope === 'player'
      && vvSheet.mistakes[0].confidence === 'high'
      && vvSheet.mistakes[0].level === 'upper'
      && vvSheet.mistakes[0].evidence?.victim_active_weapon === 'ak47'
      && vvSheet.mistakes[0].evidence?.man_state === '5v5'
      && !vvSerialized.includes('بهاره')
      && !vvSerialized.includes('فرتنگ')
      && !vvSerialized.includes('SecretClubSquad')
      && aiRoutesSrc.includes('evaluatePlayerVerdicts(secondaryDoc, primaryDoc, focused.player_id)'),
    'buildChatbotSiteContext wires v7.0 verified_verdicts with solo_pro scrub & enum preservation + ai.routes.js evaluatePlayerVerdicts',
    vvSerialized
  );

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    console.log(`\nchat_tactical_context_test: ${passed} passed, ${failed} failed.`);
  }
  return { passed, failed, total: results.length, results };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const summary = runChatTacticalContextTests({ quiet: false });
  if (summary.failed > 0) process.exit(1);
}
