/* CS2 Coach AI Context, Tactical Profiles, Trends & Chat Policy Engine (/server/services/ai-context.js)
 * Thin barrel re-exporting all 27 public symbols from ./ai-context/* with zero API breakage.
 */
export {
  sanitizePlayerCalibrationContext, buildCalibrationPromptLine, ALLOWED_RADAR_FOCUS_LAYERS,
  sanitizeRadarFocusInput, buildRadarFocusPromptInstruction, normalizeResponseStyle,
  buildResponseStyleInstruction, buildAdaptiveChatPolicyInstructions, VALID_RESPONSE_SHAPES,
  VALID_FOLLOWUP_REQUIRES, normalizeResponseShape, buildChatAvailableDataFlags,
  sanitizeAndValidateFollowUps, buildProactiveChatOpener,
} from './ai-context/calibration-policy.js';

export {
  sanitizePersonalMatchesInput, evaluateTrendMetric, computeDemoWindowMetrics,
  computeCoreWindowMetrics, computeMultiMatchTrends, buildDualComparisonMetricRow,
  compareGroupVsPersonalProfiles,
} from './ai-context/trends-comparison.js';

export {
  normalizeTtdConfidenceContext, normalizeTtdBreakdownContext, buildTtdConfidenceGuard,
  buildPersonalDemoArchivesList, computePersonalTacticalProfile, matchMatchesScope,
  computePlayerTacticalProfile, extractScopedMatchDemoExtras,
  sanitizePersonalFrequentTeammatesInput, buildChatbotSiteContext,
} from './ai-context/chat-context.js';
