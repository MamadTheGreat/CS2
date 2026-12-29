/* Demo Insights — Thin Barrel Re-export preserving 100% external API compatibility */
export {
  buildDossierPlayerLookup,
  matchDossierPlayer,
  resolveDossierActorLabel,
  CS2_ROUND_END_REASON_LABELS,
  CS2_ROUND_END_REASON_LABELS_EN,
  normalizeReasonLabel,
  cleanWeaponSlug,
  classifyUtilityWeapon,
  classifyHitgroupBucket,
  resolveDossierTeamRoster,
  normalizeCalloutHotspots,
  aggregateCalloutHotspots,
  normalizeClutchSummaryV2,
  normalizeMultiKillRoundsV2,
  normalizePlayerSideStatsV2,
  normalizePlayerWeaponStatsV2,
  normalizeTeamEconomySummaryV2,
  normalizeHitgroupBreakdownV4,
  normalizeAimMechanicsV4,
  aggregateHitgroupBreakdownV4,
  aggregateAimMechanicsMultiMatch,
  normalizeMatchRatingV5,
  aggregateMatchRatingMultiMatch,
  calcHsPercentNullSafe,
  calcAdrNullSafe,
  calcKdNullSafe,
  normalizeMultiKillCounts,
  DEFAULT_TRADE_WINDOW_SECONDS,
  calcKastPercentNullSafe,
  calcOpeningDuelSummaryNullSafe,
  isValidOpeningKillEvent,
  calcTradeSummaryNullSafe,
  classifyClutchOutcome,
} from './demo-insights/normalizers.js';

export {
  normalizeSideFilter,
  normalizeEconomyFilter,
  doesAreaCalloutMatch,
  eventMatchesAreaCallout,
  queryMatchDossierSection,
  queryRawArchiveSection,
} from './demo-insights/queries.js';

export {
  buildPlayerCoachingSignals,
  computeDossierCoachingInsights,
} from './demo-insights/coaching.js';

export {
  configureDemoInsightsHandlers,
  extractDemoTacticalSummaryForPlayer,
  resolvePersonalMetricsFromInsights,
  createRadarHotspotsAccumulator,
  collectPlayerRadarHotspotsIntoAcc,
  finalizeRadarHotspotsSummary,
  extractPersonalDemoTacticalSummary,
  buildPersonalMatchRecap,
  buildInstantDemoCoachReport,
} from './demo-insights/recaps.js';

export {
  MISTAKE_CODES,
  MISTAKE_DEFINITIONS,
  MISTAKE_THRESHOLDS,
  normalizeBuyTier,
  buildMistakeRoundContext,
  createMistakeRecord,
  summarizeMistakes,
  detectMatchMistakes,
  detectPlayerMistakes,
  aggregateMistakeSummaries,
} from './demo-insights/mistakes.js';

export {
  TACTICAL_FACT_SHEET_VERSION,
  buildTacticalFactSheet,
  formatTacticalFactSheetForPrompt,
} from '../../demo-extractor/tactical_fact_sheet.mjs';
