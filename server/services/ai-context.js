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
  buildTacticalContextBlock,
  sanitizeSceneSnapshotInput,
} from './ai-context/chat-context.js';

export {
  COACH_SCENE_CONTEXT_VERSION,
  MAX_NEARBY_EVENTS,
  MAX_SCENE_SNAPSHOT_PLAYERS,
  MAX_SCENE_SNAPSHOT_UTILITY,
  MAX_SCENE_SNAPSHOT_BYTES,
  COACH_SCENE_SOURCE_PAGES,
  sanitizeCoachSceneContext,
  sanitizeSceneSnapshot,
  buildCompactSceneSnapshot,
  buildCoachSceneContext,
  isValidCoachSceneContext,
  mergeCoachSceneContexts,
} from '../../public/js/core/coach-scene-context.js';

export {
  COACH_MASTER_PROMPT_VERSION,
  MAX_COACH_TOOL_CALLS_PER_TURN,
  COACH_RESPONSE_SECTIONS,
  ALLOWLISTED_COACH_TOOL_NAMES,
  buildCoachMasterPromptSections,
  buildCoachMasterPromptBlock,
  UNTRUSTED_DATA_OPEN,
  UNTRUSTED_DATA_CLOSE,
  sanitizeUntrustedPromptText,
  sanitizeUntrustedDataTree,
  wrapUntrustedData,
  assertNoSoloClubLeak,
} from './ai-context/coach-master-prompt.js';


