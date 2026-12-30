/* Demo Insights — Thin Server Re-export Wrapper over Shared Verdict Engine Core
 * (v7.0 Phase 3 · Action 3.1.2)
 *
 * All pure deterministic rule logic lives in `demo-extractor/verdict_engine.mjs`
 * (zero imports, zero Express/Sheets/Firestore dependency) so both `node_pipeline.mjs`
 * and server routes share a single source of truth with zero dependency cycles.
 */

export {
  VERDICT_ENGINE_VERSION,
  VERDICT_POLARITIES,
  VERDICT_SCOPES,
  VERDICT_CONFIDENCES,
  MISTAKE_CODES,
  V7_INDIVIDUAL_VERDICT_CODES,
  V7_UTILITY_VERDICT_CODES,
  V7_TEAM_VERDICT_CODES,
  V7_GOOD_PLAY_CODES,
  V7_VERDICT_THRESHOLDS,
  MISTAKE_DEFINITIONS,
  MISTAKE_THRESHOLDS,
  normalizeBuyTier,
  buildMistakeRoundContext,
  detectDemoCapabilities,
  createMistakeRecord,
  createVerdictRecord,
  summarizeMistakes,
  evaluateMatchVerdicts,
  evaluatePlayerVerdicts,
  buildVerdictsCollection,
  detectMatchMistakes,
  detectPlayerMistakes,
  aggregateMistakeSummaries,
} from '../../../demo-extractor/verdict_engine.mjs';
