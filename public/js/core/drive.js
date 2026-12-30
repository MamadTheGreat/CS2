/* CS2 Coach Personal Google Drive (CS2 Data) Manager (/public/js/core/drive.js)
 * Thin barrel re-exporting all public APIs from ./drive/* (auth, fs, index) with zero breakage.
 * Strictly holds Google Drive OAuth access tokens in volatile closure RAM (never localStorage/sessionStorage).
 */
export {
  DRIVE_SCOPE, ROOT_FOLDER_NAME, INDEX_FILE_NAME, GOALS_FILE_NAME, TODOS_FILE_NAME, LINEUPS_FILE_NAME, STRATS_FILE_NAME, INSIGHTS_CACHE_FILE_NAME, INSIGHTS_ANALYZER_VERSION, SECRETS_VAULT_FILE_NAME,
  subscribeDriveState, getDriveAccessToken, setDriveAccessToken, clearDriveSession, resetDriveCache,
  getDriveAuthState, getDriveState, initDriveConfig, verifyDriveTokenAccess,
  tryRefreshDriveTokenSilent, syncPersonalDriveHint, connectPersonalDrive,
  disconnectPersonalDrive, requestLegacyDriveAccessToken, resolveDriveToken,
} from './drive/drive-auth.js';

export {
  MAX_REPLAY_ASSET_BYTES, REPLAY_ASSET_MIME_TYPE, normalizeReplayAssetMeta,
  pickCanonicalRootFolderCandidate, ensureCs2DataRootFolder, createNewDriveRootFolder,
  deletePersonalDriveCs2DataFolder, linkExistingDriveFolderWithPicker,
  uploadPersonalReplayBinary, readPersonalReplayBinary, hasReplayFramesInDeepDoc,
  sanitizeEncryptedByokEnvelope, sanitizeEncryptedSyncEnvelope,
  loadPersonalSecretsVaultFromDrive, savePersonalSecretsVaultToDrive,
} from './drive/drive-fs.js';

export {
  scoreForMatch, normalizeExternalMatchKey, normalizeSourceSha256, findDuplicateMatchRecord, hasProcessedExternalMatchKey,
  normalizeMatchRecord, normalizeMatchesIndex, loadMatchesIndex, saveMatchesIndex,
  loadDriveGoals, saveDriveGoals, loadDriveTodos, saveDriveTodos,
  normalizePersonalLineupRecord, loadDriveLineups, saveDriveLineups, upsertDriveLineup, deleteDriveLineup,
  normalizePersonalStratRecord, loadDriveStrats, saveDriveStrats, upsertDriveStrat, renameDriveStrat, deleteDriveStrat,
  syncDrivePracticeState, uploadDemoJobFilesToPersonalDrive, computePersonalSummary,
  loadServerSummaryStatus, setPersonalSummarySharing, savePersonalMatch, deletePersonalMatch,
  updatePersonalMatch, readPersonalDemoFileJson,
  isInsightsRecapFresh, isInsightsMistakesFresh, mergeVersionedMatchInsightsCacheDoc, saveMatchInsightsCacheToDrive,
  migrateLegacyDriveData, bindDriveLifecycle,
} from './drive/drive-index.js';
