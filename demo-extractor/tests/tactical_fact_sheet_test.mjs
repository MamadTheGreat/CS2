#!/usr/bin/env node
/**
 * Standalone unit + E2E test for Action 3.5.2:
 * demo-extractor/tactical_fact_sheet.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import {
  TACTICAL_FACT_SHEET_VERSION,
  buildTacticalFactSheet,
  formatTacticalFactSheetForPrompt,
} from '../tactical_fact_sheet.mjs';
import {
  buildTacticalFactSheet as buildFromBarrel,
  formatTacticalFactSheetForPrompt as formatFromBarrel,
} from '../../server/services/demo-insights.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function hydrateFixture(fileName) {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', fileName), 'utf8'));
  if (raw.roundTickSideLookup && !(raw.roundTickSideLookup instanceof Map)) {
    raw.roundTickSideLookup = new Map(Object.entries(raw.roundTickSideLookup));
  }
  if (raw.roundTeamStartValues && !(raw.roundTeamStartValues instanceof Map)) {
    raw.roundTeamStartValues = new Map(Object.entries(raw.roundTeamStartValues));
  }
  return raw;
}

export function runTacticalFactSheetTests({ quiet = false } = {}) {
  let passed = 0;
  let failed = 0;

  const check = (name, fn) => {
    try {
      fn();
      passed += 1;
      if (!quiet) console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`  [FAIL] ${name}: ${err?.message || err}`);
    }
  };

  // 1. Barrel re-export identity (zero duplication, zero cycles)
  check('server/services/demo-insights.js barrel re-exports Tactical Fact Sheet helpers', () => {
    assert.equal(buildFromBarrel, buildTacticalFactSheet);
    assert.equal(formatFromBarrel, formatTacticalFactSheetForPrompt);
  });

  // 2. Empty / missing telemetry => insufficient confidence + strict bounds
  check('Empty input yields insufficient confidence and explicit data gap bounds', () => {
    const sheet = buildTacticalFactSheet({});
    assert.equal(sheet.schema_version, TACTICAL_FACT_SHEET_VERSION);
    assert.equal(sheet.overall_confidence, 'insufficient');
    assert.equal(sheet.utility_model_c, null);
    assert.ok(sheet.conclusion_bounds.data_gaps.includes('match_telemetry_missing'));
    assert.ok(sheet.conclusion_bounds.forbidden_claims.length >= 1);
    assert.deepEqual(sheet.round_facts, []);
    assert.deepEqual(sheet.critical_moments, []);
  });

  // 3. Legacy demo without Model C / win_prob / round_outcome_reason
  check('Legacy overview-only demo reports data_gaps and forbids fabricated Model C/swing claims', () => {
    const sheet = buildTacticalFactSheet({
      overview: {
        provenance: { match_id: 'legacy_1' },
        match: { map_name: 'de_dust2' },
        rounds: [
          { round_number: 1, winner_side: 'CT' },
          { round_number: 2, winner_side: 'T' },
        ],
        summary: {},
      },
    });
    assert.equal(sheet.data_availability.has_model_c, false);
    assert.equal(sheet.data_availability.has_win_prob, false);
    assert.equal(sheet.data_availability.has_round_outcomes, false);
    assert.ok(sheet.conclusion_bounds.data_gaps.includes('model_c_unavailable'));
    assert.ok(sheet.conclusion_bounds.data_gaps.includes('win_prob_unavailable'));
    assert.ok(sheet.conclusion_bounds.data_gaps.includes('round_outcome_reason_unavailable'));
    assert.ok(sheet.conclusion_bounds.forbidden_claims.some((c) => /Model C/i.test(c)));
    assert.ok(sheet.conclusion_bounds.forbidden_claims.some((c) => /win-probability/i.test(c)));
  });

  // 4. neutral_insufficient & scored_count=0 strictly keep avg_utility_score === null
  check('scored_count=0 and neutral_insufficient enforce null average and anti-misread bound', () => {
    const sheet = buildTacticalFactSheet({
      overview: {
        provenance: { match_id: 'mc_null' },
        match: { map_name: 'de_nuke' },
        summary: {
          utility_summary: {
            model_c_summary: {
              total_evaluated: 4,
              scored_count: 0,
              avg_utility_score: 77,
              tier_counts: { neutral_insufficient: 4 },
            },
          },
        },
        rounds: [{ round_number: 1, winner_side: 'CT', round_outcome_reason: 'time_expired' }],
      },
    });
    assert.equal(sheet.utility_model_c.avg_utility_score, null);
    assert.equal(sheet.utility_model_c.confidence, 'insufficient');
    assert.ok(sheet.conclusion_bounds.data_gaps.includes('model_c_no_numeric_scores'));
    assert.ok(sheet.conclusion_bounds.forbidden_claims.some((c) => /neutral_insufficient/i.test(c)));
  });

  // 5. focusRound & focusPlayerId scoping + missing focusRound warning
  check('focusRound/focusPlayerId scopes moments, mistakes, and reports missing round', () => {
    const dp = {
      provenance: { match_id: 'scope_1' },
      coordinate_system: { map_name: 'de_mirage' },
      rounds: [
        { round_number: 4, phase: 'regulation', outcome: { winner_side: 'T', round_outcome_reason: 'site_execute_success' } },
        { round_number: 5, phase: 'regulation', outcome: { winner_side: 'CT', round_outcome_reason: 'clutch_win' } },
      ],
      critical_moments: [
        { id: 'cm_1', round_number: 4, tick: 1000, sec: 10, kind: 'untraded_death', severity: 'high', callout: 'Mid', player_id: 'p1', summary_key: 'criticalMoments.untraded_death', confidence: 'high' },
        { id: 'cm_2', round_number: 5, tick: 2000, sec: 20, kind: 'clutch', severity: 'high', callout: 'Site A', player_id: 'p2', summary_key: 'criticalMoments.clutch_won', confidence: 'high' },
      ],
    };
    const mistakes = [
      { round_number: 4, player_id: 'p1', code: 'UNTRADED_EARLY_DEATH', severity: 'medium', confidence: 'high', round_context: { buy_tier: 'full_buy', man_diff: 0, phase: 'pre_plant' } },
      { round_number: 5, player_id: 'p2', code: 'CAUGHT_WITH_UTILITY', severity: 'high', confidence: 'high' },
    ];

    const r4 = buildTacticalFactSheet({ deep: dp, roundNumber: 4, focusPlayerId: 'p1', mistakes });
    assert.deepEqual(r4.round_facts.map((r) => r.round_number), [4]);
    assert.deepEqual(r4.critical_moments.map((m) => m.id), ['cm_1']);
    assert.ok(r4.facts.some((f) => f.category === 'mistake' && f.code === 'UNTRADED_EARLY_DEATH'));
    assert.ok(!r4.facts.some((f) => f.code === 'CAUGHT_WITH_UTILITY'));

    const missing = buildTacticalFactSheet({ deep: dp, roundNumber: 19 });
    assert.equal(missing.round_facts.length, 0);
    assert.ok(missing.conclusion_bounds.data_gaps.includes('focus_round_19_missing'));
  });

  // 6. E2E across 3 reference fixtures + zero club leakage + compact prompt budget
  check('E2E buildTacticalFactSheet across 3 reference fixtures & prompt formatter budget', () => {
    const fixtures = [
      'inferno_regulation_reference.parsed.json',
      'mirage_ot_reference.parsed.json',
      'v4_mechanics_replay_reference.parsed.json',
    ];
    for (const fileName of fixtures) {
      const { overview, deep } = buildAiPairFromParsed(hydrateFixture(fileName), {
        sourceSha256: 'd'.repeat(64),
        sourceFileName: fileName,
      });
      const sheet = buildTacticalFactSheet({ overview, deep });
      assert.equal(sheet.data_availability.has_overview, true);
      assert.equal(sheet.data_availability.has_deep, true);
      assert.ok(sheet.facts.length <= 24);
      assert.ok(sheet.round_facts.length <= 6);
      assert.ok(sheet.critical_moments.length <= 8);

      const promptBlock = formatTacticalFactSheetForPrompt(sheet, { maxChars: 1200 });
      assert.ok(promptBlock.includes('[TACTICAL_FACT_SHEET'), `${fileName}: missing header`);
      assert.ok(promptBlock.length <= 1200, `${fileName}: exceeded maxChars`);
      assert.ok(!/بهاره|فرتنگ|Bahareh|Fartang/i.test(promptBlock), `${fileName}: club leakage in fact sheet`);
    }
  });

  // 7. Prompt formatter handles null/invalid input safely
  check('formatTacticalFactSheetForPrompt returns empty string on null input', () => {
    assert.equal(formatTacticalFactSheetForPrompt(null), '');
    assert.equal(formatTacticalFactSheetForPrompt(undefined), '');
  });

  if (!quiet) {
    console.log(`\nRESULT: ${failed === 0 ? 'PASSED' : 'FAILED'} (${passed} passed, ${failed} failed)`);
  }
  return { passed, failed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const { failed } = runTacticalFactSheetTests();
  if (failed > 0) process.exit(1);
}
