/* CS2 Coach Demo Pipeline (/server/services/demo-pipeline.js)
 * Thin barrel re-exporting all 40 public symbols from ./demo-pipeline/* with zero API breakage.
 */
export {
  DEMO_JOB_TTL_MS, DEMO_READY_TTL_MS, DEMO_PIPELINE_MAX_MS, DEMO_PIPELINE_STALL_MS,
  DEMO_MAX_READY_CACHE_JOBS, DEMO_MAX_TOTAL_CACHE_BYTES, DEMO_BOOTSTRAP_VENV_DIR, demoJobs,
  computeDemoOverallPct, updateJobProgress, demoJobMatchesOwner, assertDemoJobAccess,
  persistDemoJobMeta, getOrRestoreDemoJob, findLatestReadyDemoJob, getDirSizeBytes,
  cleanupExpiredDemoJobs, purgeDemoJobsForOwner,
} from './demo-pipeline/job-store.js';

export {
  testPythonCandidate, bootstrapDemoVenv, resolveDemoPython, spawnPipelineProcess,
  runDemoPipelineNode, runDemoPipeline, getDemoDecompressionCapabilities,
  refundDemoJobQuotaOnce, chargeDemoJobQuotaOnce,
  processDemoJobInBackground, downloadAndProcessDemoFromUrl,
} from './demo-pipeline/runner.js';

export {
  normalizeDemoMapName, normMatchToken, splitNamePartsForMatch, suggestSitePlayerId,
  assignSitePlayersToDemoRows, refreshPreviewClubPlayerMatches,
  verifyAiPairConsistency, normalizeReplayAssetMeta, buildMatchPreviewFromExtraction,
} from './demo-pipeline/preview-builder.js';

export {
  getClubSteamPlayerMap, getSteamIdForClubPlayer, recordClubSteamPlayerMappings, resetClubSteamPlayerMap,
} from './demo-pipeline/club-steam-map.js';

export {
  cleanUserDriveToken, isDriveAuthOrQuotaError, prepareAndUploadDemoArchive,
  commitDemoArchiveRecord, finalizeDemoJobForMatch, getDemoArchivesList,
  resolveDemoArchiveByFolder,
} from './demo-pipeline/drive-archiver.js';

export {
  MAX_REPLAY_ASSET_BYTES, REPLAY_ASSET_MIME_TYPE, validateReplayAssetSize,
  cleanPersonalDriveToken, sanitizePersonalDriveFolderName,
  ensurePersonalCs2DataMatchFolder, streamLocalFileToPersonalDrive,
} from './demo-pipeline/personal-drive-stream.js';

export {
  NATIVE_BZIP2_PRIORITY, resetNativeBzip2Cache, detectNativeBzip2Tools,
  buildNativeBzip2Args, selectBz2DecompressEngine,
  decompressBz2WithNativeCli, decompressBz2WithJsStream, decompressBz2File,
} from './demo-pipeline/decompress.js';

export {
  DEFAULT_DEDUPE_TTL_SEC, DEFAULT_DEDUPE_TTL_MS, MATCH_HASH_RE, MAX_DEDUPE_REPLAY_BYTES,
  computeAnonymousMatchHash, computeAnonymousMatchHashCandidates, sanitizeDedupeMeta,
  lookupMatchDedupeEntry, cleanupExpiredMatchDedupeEntries, storeMatchDedupeEntry,
  materializeMatchDedupeToOutDir, getMatchDedupeStats, resetMatchDedupeStats,
} from './demo-pipeline/match-dedupe.js';

