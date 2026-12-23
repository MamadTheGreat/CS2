/* CS2 Coach Demo Pipeline (/server/services/demo-pipeline.js)
 * Thin barrel re-exporting all 40 public symbols from ./demo-pipeline/* with zero API breakage.
 */
export {
  DEMO_JOB_TTL_MS, DEMO_READY_TTL_MS, DEMO_PIPELINE_MAX_MS, DEMO_PIPELINE_STALL_MS,
  DEMO_MAX_READY_CACHE_JOBS, DEMO_MAX_TOTAL_CACHE_BYTES, DEMO_BOOTSTRAP_VENV_DIR, demoJobs,
  computeDemoOverallPct, updateJobProgress, demoJobMatchesOwner, assertDemoJobAccess,
  persistDemoJobMeta, getOrRestoreDemoJob, findLatestReadyDemoJob, getDirSizeBytes,
  cleanupExpiredDemoJobs,
} from './demo-pipeline/job-store.js';

export {
  testPythonCandidate, bootstrapDemoVenv, resolveDemoPython, spawnPipelineProcess,
  runDemoPipelineNode, runDemoPipeline, refundDemoJobQuotaOnce, chargeDemoJobQuotaOnce,
  processDemoJobInBackground, downloadAndProcessDemoFromUrl,
} from './demo-pipeline/runner.js';

export {
  normalizeDemoMapName, normMatchToken, splitNamePartsForMatch, suggestSitePlayerId,
  verifyAiPairConsistency, buildMatchPreviewFromExtraction,
} from './demo-pipeline/preview-builder.js';

export {
  cleanUserDriveToken, isDriveAuthOrQuotaError, prepareAndUploadDemoArchive,
  commitDemoArchiveRecord, finalizeDemoJobForMatch, getDemoArchivesList,
  resolveDemoArchiveByFolder,
} from './demo-pipeline/drive-archiver.js';

export {
  cleanPersonalDriveToken, sanitizePersonalDriveFolderName,
  ensurePersonalCs2DataMatchFolder, streamLocalFileToPersonalDrive,
} from './demo-pipeline/personal-drive-stream.js';

