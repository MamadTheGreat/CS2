import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  COACH_MASTER_PROMPT_VERSION,
  MAX_COACH_TOOL_CALLS_PER_TURN,
  COACH_RESPONSE_SECTIONS,
  ALLOWLISTED_COACH_TOOL_NAMES,
  buildCoachMasterPromptSections,
  buildCoachMasterPromptBlock,
} from '../../server/services/ai-context.js';
import {
  PROPOSE_TACTICAL_DELTA_TOOL,
  getTacticalDeltaToolDeclaration,
  validateProposeTacticalDeltaArgs,
} from '../../server/services/ai-tools/registry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

export function runCoachMasterPromptTests({ quiet = false } = {}) {
  const results = [];
  const check = (cond, name, detail = '') => {
    results.push({ name, ok: Boolean(cond), detail });
    if (!quiet) {
      console.log(`${cond ? 'PASS' : 'FAIL'} — ${name}${cond || !detail ? '' : ` (${detail})`}`);
    }
  };

  // 1. Barrel exports & constants
  check(
    COACH_MASTER_PROMPT_VERSION === '8.2.0'
      && MAX_COACH_TOOL_CALLS_PER_TURN === 3
      && COACH_RESPONSE_SECTIONS.length === 5
      && ALLOWLISTED_COACH_TOOL_NAMES.length === 6
      && typeof buildCoachMasterPromptSections === 'function'
      && typeof buildCoachMasterPromptBlock === 'function',
    'ai-context barrel re-exports Coach Master Prompt v8.2.0 constants & builders'
  );

  // 2. Bilingual null / neutral_insufficient / tactical_denial rules
  const faChat = buildCoachMasterPromptBlock({ locale: 'fa', coachingMode: 'solo_pro', routeKind: 'chat', responseStyle: 'balanced' });
  const enChat = buildCoachMasterPromptBlock({ locale: 'en', coachingMode: 'solo_pro', routeKind: 'chat', responseStyle: 'deep' });
  check(
    faChat.includes('neutral_insufficient')
      && faChat.includes('tactical_denial')
      && faChat.includes('callout')
      && faChat.includes('null')
      && faChat.includes('flash_assisted')
      && enChat.includes('neutral_insufficient')
      && enChat.includes('tactical_denial')
      && enChat.includes('callout')
      && enChat.includes('flash_assisted')
      && enChat.includes('NEVER treat them as `0`'),
    'FA and EN blocks enforce citation grounding, per-death flash/zone precision, null!=0, neutral_insufficient!=failed & tactical_denial'
  );

  // 3. Flexible human coaching flow & collapsible [TECH_DETAILS] across chat & player_analysis
  const faPa = buildCoachMasterPromptBlock({ locale: 'fa', coachingMode: 'solo_pro', routeKind: 'player_analysis', responseStyle: 'concise' });
  const enPa = buildCoachMasterPromptBlock({ locale: 'en', coachingMode: 'solo_pro', routeKind: 'player_analysis', responseStyle: 'balanced' });
  check(
    faChat.includes('[TECH_DETAILS]') && faChat.includes('[/TECH_DETAILS]')
      && enChat.includes('[TECH_DETAILS]') && enChat.includes('[/TECH_DETAILS]')
      && faChat.includes('open_radar_replay') && enChat.includes('open_radar_replay')
      && faPa.includes('roleSummary') && faPa.includes('drillPlan')
      && enPa.includes('roleSummary') && enPa.includes('drillPlan'),
    'flexible human coaching flow & collapsible [TECH_DETAILS] encoded cleanly across chat and player_analysis routes in FA & EN'
  );

  // 4. Tool discipline & allowlist
  const allToolsMentionedFa = ALLOWLISTED_COACH_TOOL_NAMES.every((t) => faChat.includes(t));
  const allToolsMentionedEn = ALLOWLISTED_COACH_TOOL_NAMES.every((t) => enChat.includes(t));
  check(
    allToolsMentionedFa && allToolsMentionedEn
      && faChat.includes('Human-in-the-Loop')
      && enChat.includes('Human-in-the-Loop')
      && enChat.includes('at most 3 tools')
      && faPa.includes('player_analysis'),
    'tool discipline enforces <= 3 calls, 6-tool allowlist, and Human-in-the-Loop proposal boundary'
  );

  // 5. Prompt injection defense boundary
  check(
    faChat.includes('<<UNTRUSTED_DATA>>')
      && enChat.includes('<<UNTRUSTED_DATA>>')
      && faPa.includes('<<UNTRUSTED_DATA>>')
      && enPa.includes('<<UNTRUSTED_DATA>>'),
    'all master prompt variants include explicit <<UNTRUSTED_DATA>> injection defense boundary'
  );

  // 6. Zero club leakage in solo_pro prompts (FA/EN, chat/player_analysis)
  const soloCombined = `${faChat}\n${enChat}\n${faPa}\n${enPa}`.toLowerCase();
  const forbiddenClubTerms = ['بهاره', 'فرتنگ', 'bahare', 'fartang'];
  const leaked = forbiddenClubTerms.filter((term) => soloCombined.includes(term));
  check(
    leaked.length === 0,
    'solo_pro master prompt variants contain zero club term leakage',
    leaked.join(', ')
  );

  // 7. ai.routes.js connects both /api/ai/player-analysis and /api/ai/chat (FA + EN)
  const aiRoutesSrc = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/ai.routes.js'), 'utf8');
  const chatHeaderUses = (aiRoutesSrc.match(/masterPromptHeaderChat,/g) || []).length;
  check(
    aiRoutesSrc.includes('buildCoachMasterPromptBlock')
      && aiRoutesSrc.includes("routeKind: 'player_analysis'")
      && aiRoutesSrc.includes("routeKind: 'chat'")
      && aiRoutesSrc.includes('masterPromptHeader,')
      && chatHeaderUses >= 2,
    'ai.routes.js connects both /api/ai/player-analysis and /api/ai/chat (FA & EN) to buildCoachMasterPromptBlock',
    `chatHeaderUses=${chatHeaderUses}`
  );

  // 8. Defensive normalization on unknown options
  const fallbackBlock = buildCoachMasterPromptBlock({ locale: 'de', coachingMode: 'weird', routeKind: 'other', responseStyle: 'turbo' });
  check(
    typeof fallbackBlock === 'string'
      && fallbackBlock.includes('solo_pro')
      && fallbackBlock.includes('chat')
      && fallbackBlock.includes('balanced'),
    'unknown options normalize safely to solo_pro / chat / balanced without throwing'
  );

  // 9. v7.0.0 verified_verdicts, individual vs team vs unfaulted-loss, buy parity & map separation
  check(
    faChat.includes('verified_verdicts')
      && faChat.includes('خطای فردی بازیکن')
      && faChat.includes('خطا یا فروپاشی تیمی')
      && faChat.includes('باخت بدون خطای واضح')
      && faChat.includes('avg_equip_diff')
      && faChat.includes('de_nuke')
      && faChat.includes('de_anubis')
      && faChat.includes('confidence: "high"')
      && faChat.includes('confidence: "low"')
      && faChat.includes('good_plays')
      && enChat.includes('verified_verdicts')
      && enChat.includes('individual player mistake')
      && enChat.includes('team mistake or tactical collapse')
      && enChat.includes('unfaulted loss')
      && enChat.includes('avg_equip_diff')
      && enChat.includes('de_nuke')
      && enChat.includes('de_anubis')
      && enChat.includes('confidence: "high"')
      && enChat.includes('confidence: "low"')
      && enChat.includes('good_plays'),
    'v7.0.0 FA/EN prompts enforce verified_verdicts, player/team/unfaulted distinction, economy parity & map isolation'
  );

  // 10. v8.2.0 Visual Coaching Protocol (FA & EN symmetry, zero Persian in EN, 4 locks, Delta Patch, MISSED_TRADE_OPPORTUNITY, display_name)
  const hasPersianRe = /[\u0600-\u06FF]/;
  check(
    !hasPersianRe.test(enChat)
      && !hasPersianRe.test(enPa)
      && faChat.includes('Visual Coaching Protocol v8.2')
      && faChat.includes('propose_tactical_delta')
      && faChat.includes('deltaPatch')
      && faChat.includes('MISSED_TRADE_OPPORTUNITY')
      && faChat.includes('prevent_victim_death')
      && faChat.includes('improve_trader_path')
      && faChat.includes('combined_friendly_fix')
      && faChat.includes('[-5s..+5.5s]')
      && faChat.includes('display_name')
      && faChat.includes('sourceAnchor')
      && faChat.includes('beforeElements')
      && faChat.includes('targetActorId')
      && faChat.includes('chokePointId')
      && faChat.includes('pixel-perfect pop-flash')
      && faChat.includes('focus_utility_on_hand')
      && faChat.includes('fix_current_moment')
      && faChat.includes('next_round_template')
      && faChat.includes('problemSummary')
      && faChat.includes('expectedOutcome')
      && faChat.includes('reason')
      && enChat.includes('VISUAL COACHING PROTOCOL v8.2')
      && enChat.includes('propose_tactical_delta')
      && enChat.includes('deltaPatch')
      && enChat.includes('4 Immutable Reality Locks')
      && enChat.includes('MISSED_TRADE_OPPORTUNITY')
      && enChat.includes('prevent_victim_death')
      && enChat.includes('improve_trader_path')
      && enChat.includes('combined_friendly_fix')
      && enChat.includes('[-5s..+5.5s]')
      && enChat.includes('display_name')
      && enChat.includes('sourceAnchor')
      && enChat.includes('beforeElements')
      && enChat.includes('targetActorId')
      && enChat.includes('chokePointId')
      && enChat.includes('pixel-perfect pop-flash')
      && enChat.includes('focus_utility_on_hand')
      && enChat.includes('fix_current_moment')
      && enChat.includes('next_round_template')
      && enChat.includes('problemSummary')
      && enChat.includes('expectedOutcome')
      && enChat.includes('reason'),
    'v8.2.0 FA/EN prompts encode Visual Coaching Protocol v8.2, 4 locks, Delta Patch, MISSED_TRADE_OPPORTUNITY & display_name with zero Persian in EN'
  );

  // 11. v8.2.0 propose_tactical_delta tool declaration & strict validator (forbids beforeElements / layers / proto keys)
  const deltaDecl = getTacticalDeltaToolDeclaration();
  const validDeltaRes = validateProposeTacticalDeltaArgs({
    strategy_choice: 'improve_trader_path',
    summary_reason: 'Move TraderOne closer to trade Cpt.Benny14 safely.',
    patches: [
      {
        op: 'move_friendly',
        player_id: '76561198000000002',
        display_name: 'TraderOne',
        to_x: 510,
        to_y: 440,
        level: 'upper',
        reason: 'TraderOne narrows spacing to catch the refrag window.',
      },
    ],
  });
  const rejectRewriteRes = validateProposeTacticalDeltaArgs({
    strategy_choice: 'prevent_victim_death',
    beforeElements: [],
    patches: [],
  });
  const rejectLayersRes = validateProposeTacticalDeltaArgs({
    strategy_choice: 'combined_friendly_fix',
    layers: { actual: [], suggested: [] },
    patches: [],
  });
  const rejectUnknownOpRes = validateProposeTacticalDeltaArgs({
    strategy_choice: 'prevent_victim_death',
    patches: [{ op: 'remove_smoke', player_id: 'p1', reason: 'Try deleting smoke' }],
  });
  const rejectBadJsonRes = validateProposeTacticalDeltaArgs('{not-json');
  check(
    PROPOSE_TACTICAL_DELTA_TOOL.name === 'propose_tactical_delta'
      && deltaDecl.type === 'function'
      && deltaDecl.name === 'propose_tactical_delta'
      && deltaDecl.parameters?.additionalProperties === false
      && validDeltaRes.ok === true
      && validDeltaRes.args?.strategy_choice === 'improve_trader_path'
      && validDeltaRes.args?.patches?.length === 1
      && rejectRewriteRes.ok === false
      && rejectRewriteRes.errorCode === 'FORBIDDEN_SCENE_REWRITE'
      && rejectLayersRes.ok === false
      && rejectLayersRes.errorCode === 'FORBIDDEN_SCENE_REWRITE'
      && rejectUnknownOpRes.ok === false
      && rejectUnknownOpRes.errorCode === 'LOCKED_WORLD_STATE_VIOLATION'
      && rejectBadJsonRes.ok === false
      && rejectBadJsonRes.errorCode === 'INVALID_ARGUMENTS_JSON',
    'v8.2.0 propose_tactical_delta declaration & strict validator accept minimal delta patches and reject beforeElements/layers/world mutations'
  );

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    console.log(`\ncoach_master_prompt_test: ${passed} passed, ${failed} failed.`);
  }
  return { passed, failed, total: results.length, results };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const summary = runCoachMasterPromptTests({ quiet: false });
  if (summary.failed > 0) process.exit(1);
}
