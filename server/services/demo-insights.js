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
