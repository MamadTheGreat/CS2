#!/usr/bin/env node
/* MatchMind CS2 v7.0 — Action 4.1.1 Unit Suite
 * Wiring coaching.js, recaps.js, normalizers.js & chat-context.js to v7.0 verdicts:
 * - buildPlayerCoachingSignals attaches grounded evidence (max 2, high-conf first) & preserves null-verdict parity
 * - computeDossierCoachingInsights emits verdicts_overview & grounds focused player coaching signals
 * - normalizeVerdictsSummaryV7 & normalizeMistakesContextSummary accept v7 codes, reject unknown codes, pass through v7 fields
 * - buildPersonalMatchRecap builds roundKeyMoments strictly from confidence === 'high' (<=3 mistakes, <=2 good plays) in fa/en
 * - buildInstantDemoCoachReport attaches roundKeyMoments & verdictsSummary and grounds strengths/fixes
 * - Strict solo_pro / Club 5v5 isolation (zero club terms)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPlayerCoachingSignals,
  computeDossierCoachingInsights,
  normalizeVerdictsSummaryV7,
  buildPersonalMatchRecap,
  buildInstantDemoCoachReport,
} from '../../server/services/demo-insights.js';
import { normalizeMistakesContextSummary } from '../../server/services/ai-context/chat-context.js';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIRAGE_FIXTURE_PATH = path.join(__dirname, 'fixtures', 'mirage_ot_reference.parsed.json');
const CLUB_LEAK_RE = /بهاره|فرتنگ|لابی/;

function loadMiragePair(tag = '411') {
  const mr = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const parsed = { ...mr, roundTickSideLookup: new Map(Object.entries(mr.roundTickSideLookup || {})) };
  return buildAiPairFromParsed(parsed, {
    sourceFiles: [{ file_name: `mirage_${tag}.dem`, file_size_bytes: 2048, sha256: 'c'.repeat(64) }],
    overviewFile: `mirage_${tag}.overview.json`,
    deepFile: `mirage_${tag}.deep.json`,
  });
}

function makeOverviewPlayer(id, name, teamId, overrides = {}) {
  return {
    player_id: id,
    name,
    team_id: teamId,
    rounds_played: 16,
    kills: 20,
    deaths: 10,
    assists: 4,
    damage: 1600,
    adr: 100,
    kd: 2.0,
    kast_pct: 82,
    hs_kills: 10,
    hs_pct: 50,
    opening_duels: { kills: 4, deaths: 1, win_pct: 80 },
    trades: { traded_deaths: 4, untraded_deaths: 2, untraded_death_pct: 33.3, deaths_total: 6 },
    clutches: { won: 2, faced: 2, win_pct: 100 },
    utility_summary: { total_thrown: 12, enemy_flashes: 6, team_flashes: 0, self_flashes: 0, he_damage: 80, molotov_damage: 40 },
    ...overrides,
  };
}

function runSuite() {
  const checks = [];
  const test = (name, fn) => {
    fn();
    checks.push(name);
  };

  // 1) buildPlayerCoachingSignals evidence attachment & null-verdict parity
  test('buildPlayerCoachingSignals attaches up to 2 high-conf evidence items & preserves null-verdict parity', () => {
    const pm = {
      player_id: 'steam:101',
      agg: { rounds_played: 20, kills: 26, deaths: 12, adr: 98, kd: 2.17, kast_pct: 85 },
      ct: { rounds: 10, adr: 102, kd: 2.2 },
      t: { rounds: 10, adr: 94, kd: 2.1 },
      openingDuels: { kills: 6, deaths: 1, attempts: 7, winPct: 85.7 },
      trades: { tradedDeaths: 6, untradedDeaths: 3, deathsTotal: 9, untradedDeathPct: 33.3 },
      utilityAudit: { totalUtilThrown: 16, enemyBlinds: 8, teamBlinds: 0, selfBlinds: 0, heDamage: 90, molotovDamage: 30 },
      flashAudit: { enemyBlinds: 8, teamBlinds: 0, selfBlinds: 0 },
    };

    const baseline = buildPlayerCoachingSignals(pm, null, true, null);
    assert.ok(baseline.top_strengths.length > 0);
    assert.equal(baseline.top_strengths[0].evidence_verdict_ids, undefined);
    assert.equal(baseline.top_strengths[0].evidence_examples, undefined);

    const playerVerdicts = {
      good_plays: [
        { id: 'gp_low', code: 'KEY_OPENING_IMPACT', polarity: 'good_play', confidence: 'low', impact_score: 99, round_number: 1, area_callout: 'Palace' },
        { id: 'gp_hi_1', code: 'KEY_OPENING_IMPACT', polarity: 'good_play', confidence: 'high', impact_score: 80, round_number: 3, round_elapsed_sec: 12.4, area_callout: 'Mid' },
        { id: 'gp_hi_2', code: 'CLUTCH_CONVERSION', polarity: 'good_play', confidence: 'high', impact_score: 90, round_number: 8, round_elapsed_sec: 72.1, area_callout: 'A Site' },
        { id: 'gp_hi_3', code: 'KEY_OPENING_IMPACT', polarity: 'good_play', confidence: 'medium', impact_score: 70, round_number: 5, area_callout: 'Ramp' },
      ],
      verdicts: [
        { id: 'mk_1', code: 'UNTRADED_ISOLATED_DEATH', polarity: 'mistake', confidence: 'high', impact_score: 85, round_number: 2, area_callout: 'Mid' },
        { id: 'mk_2', code: 'UNTRADED_EARLY_DEATH', polarity: 'mistake', confidence: 'medium', impact_score: 60, round_number: 4, area_callout: 'Mid' },
        { id: 'mk_3', code: 'UNTRADED_ISOLATED_DEATH', polarity: 'mistake', confidence: 'high', impact_score: 95, round_number: 6, area_callout: 'Connector' },
      ],
    };

    const withVerdicts = buildPlayerCoachingSignals(pm, null, true, playerVerdicts);
    const adrSig = withVerdicts.top_strengths.find((s) => s.metric === 'damage_per_round');
    assert.ok(adrSig, 'expected damage_per_round strength signal');
    assert.equal(adrSig.evidence_verdict_ids.length, 2, 'should cap evidence at 2');
    assert.equal(adrSig.evidence_verdict_ids[0], 'gp_hi_2', 'should sort high confidence & highest impact first');
    assert.equal(adrSig.evidence_verdict_ids[1], 'gp_hi_1');
    assert.equal(adrSig.evidence_examples[0].round_number, 8);
    assert.equal(adrSig.evidence_examples[0].confidence, 'high');

    // Also test weakness evidence attachment
    const weakPm = {
      ...pm,
      agg: { rounds_played: 20, kills: 12, deaths: 18, adr: 35, kd: 0.67, kast_pct: 62 },
      openingDuels: { kills: 3, deaths: 3, attempts: 6, winPct: 50 },
      trades: { tradedDeaths: 3, untradedDeaths: 6, deathsTotal: 9, untradedDeathPct: 66.7 },
    };
    const weakWithVerdicts = buildPlayerCoachingSignals(weakPm, null, true, playerVerdicts);
    const weakAdr = weakWithVerdicts.top_weaknesses.find((w) => w.metric === 'damage_per_round');
    assert.ok(weakAdr, 'expected damage_per_round weakness signal');
    assert.deepEqual(weakAdr.evidence_verdict_ids, ['mk_3', 'mk_1']);
  });

  // 2) computeDossierCoachingInsights emits verdicts_overview
  test('computeDossierCoachingInsights emits verdicts_overview with team/player/good_play buckets and zero club leaks', () => {
    const pair = loadMiragePair('411');
    const firstPlayer = pair.overview?.players?.[0]?.display_name || pair.overview?.players?.[0]?.player_id || '';

    const insights = computeDossierCoachingInsights(pair.overview, [], [], firstPlayer, pair.deep, null, 'en');
    assert.ok(insights?.verdicts_overview, 'expected verdicts_overview on overview+deep insights');
    assert.equal(typeof insights.verdicts_overview.verdict_engine_version, 'string');
    assert.equal(typeof insights.verdicts_overview.is_legacy_demo, 'boolean');
    assert.equal(typeof insights.verdicts_overview.recommend_reupload, 'boolean');
    assert.ok(Array.isArray(insights.verdicts_overview.team_mistakes));
    assert.ok(Array.isArray(insights.verdicts_overview.top_high_mistakes));
    assert.ok(Array.isArray(insights.verdicts_overview.top_good_plays));
    assert.ok(insights.focused_player_coaching?.coachingSignals);
    assert.equal(CLUB_LEAK_RE.test(JSON.stringify(insights.verdicts_overview)), false);
  });

  // 3) normalizeVerdictsSummaryV7
  test('normalizeVerdictsSummaryV7 normalizes v7 buckets, caps topGoodPlays at 4, and handles unavailable', () => {
    assert.equal(normalizeVerdictsSummaryV7(null), null);
    assert.equal(normalizeVerdictsSummaryV7({ status: 'unavailable' }), null);

    const norm = normalizeVerdictsSummaryV7({
      verdict_engine_version: '7.0.0',
      is_legacy_demo: false,
      recommend_reupload: false,
      summary: {
        status: 'available',
        by_scope: { player: 4, team: 2 },
        by_confidence: { high: 3, medium: 2, low: 1 },
        good_plays_total: 5,
      },
      good_plays: [
        { code: 'KEY_OPENING_IMPACT', scope: 'player', confidence: 'low', impact_score: 90, round_number: 1, area_callout: 'Mid' },
        { code: 'CLUTCH_CONVERSION', scope: 'player', confidence: 'high', impact_score: 80, round_number: 5, area_callout: 'A Site' },
        { code: 'HIGH_IMPACT_UTILITY_PLAY', scope: 'player', confidence: 'high', impact_score: 95, round_number: 9, area_callout: 'B Site' },
        { code: 'CLEAN_TRADE_EXECUTION', scope: 'player', confidence: 'medium', impact_score: 60, round_number: 3, area_callout: 'Ramp' },
        { code: 'DISCIPLINED_TEAM_CONVERSION', scope: 'team', confidence: 'high', impact_score: 70, round_number: 7, area_callout: 'A Site' },
      ],
    }, 'Mirage');

    assert.equal(norm.verdict_engine_version, '7.0.0');
    assert.equal(norm.is_legacy_demo, false);
    assert.equal(norm.recommend_reupload, false);
    assert.deepEqual(norm.by_scope, { player: 4, team: 2 });
    assert.deepEqual(norm.by_confidence, { high: 3, medium: 2, low: 1 });
    assert.equal(norm.good_plays_total, 5);
    assert.equal(norm.topGoodPlays.length, 4, 'topGoodPlays must cap at 4');
    assert.equal(norm.topGoodPlays[0].code, 'HIGH_IMPACT_UTILITY_PLAY');
    assert.equal(norm.topGoodPlays[1].code, 'CLUTCH_CONVERSION');
    assert.equal(norm.topGoodPlays[2].code, 'DISCIPLINED_TEAM_CONVERSION');
    assert.equal(norm.topGoodPlays[3].code, 'CLEAN_TRADE_EXECUTION');
    assert.equal(norm.topGoodPlays[0].mapName, 'Mirage');
  });

  // 4) normalizeMistakesContextSummary accepts v7 codes and rejects unknown fake codes
  test('normalizeMistakesContextSummary accepts v7 mistake codes, rejects UNKNOWN_FAKE_CODE, and forwards v7 fields', () => {
    const out = normalizeMistakesContextSummary({
      status: 'available',
      total: 3,
      high: 2,
      medium: 1,
      low: 0,
      verdict_engine_version: '7.0.0',
      is_legacy_demo: true,
      recommend_reupload: true,
      by_code: {
        UNKNOWN_FAKE_CODE: 99,
        FATAL_TEAM_FLASH: 1,
        POST_PLANT_OVERPEEK: 1,
        MAN_ADVANTAGE_THROWN: 1,
      },
      by_scope: { player: 2, team: 1 },
      by_confidence: { high: 2, medium: 1, low: 0 },
      good_plays_total: 2,
      topGoodPlays: [
        { code: 'KEY_OPENING_IMPACT', scope: 'player', confidence: 'high', round_number: 4, area_callout: 'Mid' },
      ],
    }, 'de_mirage');

    assert.ok(out);
    assert.equal(out.by_code.UNKNOWN_FAKE_CODE, undefined);
    assert.equal(out.by_code.FATAL_TEAM_FLASH, 1);
    assert.equal(out.by_code.POST_PLANT_OVERPEEK, 1);
    assert.equal(out.by_code.MAN_ADVANTAGE_THROWN, 1);
    assert.equal(out.verdict_engine_version, '7.0.0');
    assert.equal(out.is_legacy_demo, true);
    assert.equal(out.recommend_reupload, true);
    assert.deepEqual(out.by_scope, { player: 2, team: 1 });
    assert.deepEqual(out.by_confidence, { high: 2, medium: 1, low: 0 });
    assert.equal(out.good_plays_total, 2);
    assert.equal(out.topGoodPlays.length, 1);
    assert.equal(out.topGoodPlays[0].code, 'KEY_OPENING_IMPACT');
  });

  // 5) buildPersonalMatchRecap builds roundKeyMoments strictly from confidence === 'high' (<=3 mistakes, <=2 good plays)
  test('buildPersonalMatchRecap enforces high-confidence roundKeyMoments caps, bilingual discordText & zero club leaks', () => {
    const fakeVerdicts = {
      verdict_engine_version: '7.0.0',
      is_legacy_demo: false,
      recommend_reupload: false,
      verdicts: [
        { id: 'v1', code: 'POST_PLANT_OVERPEEK', polarity: 'mistake', scope: 'player', confidence: 'high', impact_score: 92, round_number: 4, area_callout: 'A Site', summary_en: 'Overpeeked after plant on A', summary_fa: 'اورپیک پس از پلنت در A' },
        { id: 'v2', code: 'MAN_ADVANTAGE_THROWN', polarity: 'mistake', scope: 'team', confidence: 'high', impact_score: 88, round_number: 7, area_callout: 'Mid', summary_en: 'Team lost 5v4 advantage in Mid', summary_fa: 'تیم برتری ۵ به ۴ را در مید از دست داد' },
        { id: 'v3', code: 'UNTRADED_EARLY_DEATH', polarity: 'mistake', scope: 'player', confidence: 'high', impact_score: 80, round_number: 2, area_callout: 'Ramp', summary_en: 'Untraded early death on Ramp', summary_fa: 'مرگ زودهنگام بی‌ترید در رمپ' },
        { id: 'v4', code: 'REPEATED_ZONE_DEATH', polarity: 'mistake', scope: 'player', confidence: 'high', impact_score: 70, round_number: 9, area_callout: 'Mid', summary_en: 'Fourth death in Mid', summary_fa: 'مرگ چهارم در مید' },
        { id: 'v5', code: 'CAUGHT_WITH_UTILITY', polarity: 'mistake', scope: 'player', confidence: 'medium', impact_score: 99, round_number: 1, area_callout: 'B Site', summary_en: 'Should be filtered (medium)', summary_fa: 'نباید بیاید (متوسط)' },
        { id: 'g1', code: 'CLUTCH_CONVERSION', polarity: 'good_play', scope: 'player', confidence: 'high', impact_score: 94, round_number: 8, area_callout: 'A Site', summary_en: 'Won 1v2 clutch on A', summary_fa: 'کلاچ ۱ به ۲ در A' },
        { id: 'g2', code: 'KEY_OPENING_IMPACT', polarity: 'good_play', scope: 'player', confidence: 'high', impact_score: 86, round_number: 3, area_callout: 'Mid', summary_en: 'Clean opening kill Mid', summary_fa: 'اوپنینگ کیل تمیز مید' },
        { id: 'g3', code: 'CLEAN_TRADE_EXECUTION', polarity: 'good_play', scope: 'player', confidence: 'high', impact_score: 82, round_number: 6, area_callout: 'Short', summary_en: 'Third good play capped out', summary_fa: 'سومین بازی خوب (سقف ۲)' },
        { id: 'g4', code: 'HIGH_IMPACT_UTILITY_PLAY', polarity: 'good_play', scope: 'player', confidence: 'low', impact_score: 99, round_number: 5, area_callout: 'Palace', summary_en: 'Should be filtered (low)', summary_fa: 'نباید بیاید (پایین)' },
      ],
      good_plays: [
        { id: 'g1', code: 'CLUTCH_CONVERSION', polarity: 'good_play', scope: 'player', confidence: 'high', impact_score: 94, round_number: 8, area_callout: 'A Site', summary_en: 'Won 1v2 clutch on A', summary_fa: 'کلاچ ۱ به ۲ در A' },
        { id: 'g2', code: 'KEY_OPENING_IMPACT', polarity: 'good_play', scope: 'player', confidence: 'high', impact_score: 86, round_number: 3, area_callout: 'Mid', summary_en: 'Clean opening kill Mid', summary_fa: 'اوپنینگ کیل تمیز مید' },
        { id: 'g3', code: 'CLEAN_TRADE_EXECUTION', polarity: 'good_play', scope: 'player', confidence: 'high', impact_score: 82, round_number: 6, area_callout: 'Short', summary_en: 'Third good play capped out', summary_fa: 'سومین بازی خوب (سقف ۲)' },
        { id: 'g4', code: 'HIGH_IMPACT_UTILITY_PLAY', polarity: 'good_play', scope: 'player', confidence: 'low', impact_score: 99, round_number: 5, area_callout: 'Palace', summary_en: 'Should be filtered (low)', summary_fa: 'نباید بیاید (پایین)' },
      ],
    };

    const primaryDoc = {
      contract: 'cs2-ai-overview',
      match: { map_name: 'de_mirage', team_score: { team_a: 13, team_b: 9 } },
      players: [makeOverviewPlayer('steam:101', 'SoloHero', 'team_a')],
      verdicts: fakeVerdicts,
    };
    const match = { id: 'pm_411', mapName: 'Mirage', score1: 13, score2: 9, kills: 20, deaths: 10, assists: 4, adr: 100 };

    const recapEn = buildPersonalMatchRecap({ match, primaryDoc, player: { id: 'steam:101', name: 'SoloHero' }, locale: 'en' });
    const recapFa = buildPersonalMatchRecap({ match, primaryDoc, player: { id: 'steam:101', name: 'SoloHero' }, locale: 'fa' });
    const recapNoDemo = buildPersonalMatchRecap({ match, primaryDoc: null, player: { id: 'steam:101', name: 'SoloHero' }, locale: 'en' });

    assert.equal(recapEn.roundKeyMoments.mistakes.length, 3);
    assert.equal(recapEn.roundKeyMoments.goodPlays.length, 2);
    assert.ok(recapEn.roundKeyMoments.mistakes.every((m) => m.confidence === 'high'));
    assert.ok(recapEn.roundKeyMoments.goodPlays.every((g) => g.confidence === 'high'));
    assert.equal(recapEn.roundKeyMoments.mistakes[0].code, 'POST_PLANT_OVERPEEK');
    assert.equal(recapEn.roundKeyMoments.goodPlays[0].code, 'CLUTCH_CONVERSION');
    assert.ok(recapEn.discordText.includes('**Key Round Takeaways:**'));
    assert.ok(recapEn.discordText.includes('Overpeeked after plant on A'));
    assert.ok(!recapEn.discordText.includes('Should be filtered'));

    assert.ok(recapFa.discordText.includes('**نکات کلیدی راندها:**'));
    assert.ok(recapFa.discordText.includes('اورپیک پس از پلنت در A'));
    assert.equal(CLUB_LEAK_RE.test(JSON.stringify(recapEn)), false);
    assert.equal(CLUB_LEAK_RE.test(JSON.stringify(recapFa)), false);

    assert.equal(recapNoDemo.roundKeyMoments, null);
    assert.ok(!recapNoDemo.discordText.includes('Key Round Takeaways'));
  });

  // 6) buildInstantDemoCoachReport attaches roundKeyMoments & verdictsSummary
  test('buildInstantDemoCoachReport emits roundKeyMoments & verdictsSummary with zero club leaks', () => {
    const pair = loadMiragePair('411b');
    const firstPlayerObj = pair.overview?.players?.[0] || {};
    const firstPlayerId = String(firstPlayerObj.player_id || 'steam:101');
    const firstPlayerName = String(firstPlayerObj.display_name || firstPlayerObj.name || 'Player1');

    const reportEn = buildInstantDemoCoachReport({
      primaryDoc: pair.overview,
      secondaryDoc: pair.deep,
      match: { mapName: 'Mirage', score1: 15, score2: 14, kills: 20, deaths: 18, assists: 5, adr: 80 },
      player: { id: firstPlayerId, name: firstPlayerName },
      locale: 'en',
    });
    const reportFallback = buildInstantDemoCoachReport({
      primaryDoc: null,
      match: { mapName: 'Mirage', score1: 13, score2: 11, kills: 18, deaths: 15, assists: 3, adr: 78 },
      player: { id: firstPlayerId, name: firstPlayerName },
      locale: 'en',
    });

    assert.equal(reportEn.geminiCallsUsed, 0);
    assert.ok('roundKeyMoments' in reportEn);
    assert.ok('verdictsSummary' in reportEn);
    assert.ok(['available', 'limited'].includes(reportEn.verdictsSummary?.status));
    assert.equal(reportFallback.roundKeyMoments, null);
    assert.equal(reportFallback.verdictsSummary, null);
    assert.equal(CLUB_LEAK_RE.test(JSON.stringify(reportEn)), false);
  });

  console.log(`verdict_insights_wiring_test: ${checks.length}/${checks.length} passed`);
  checks.forEach((c) => console.log(`  [PASS] ${c}`));
}

runSuite();
