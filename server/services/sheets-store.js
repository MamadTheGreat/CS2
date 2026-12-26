/* CS2 Coach Shared Lobby Sheets & Drive Store (/server/services/sheets-store.js)
 * Thin barrel re-exporting all 90 public symbols from ./sheets-store/* with zero API breakage.
 */
export {
  SHEET_TABS, SHEET_HEADERS, DEFAULT_TEAMS, DEFAULT_MAPS, BO3_MAP_NAMES,
  uid, clean, num, mvpVal, numOrNull, scoreForMatchServer, safeJson,
} from './sheets-store/constants.js';

export {
  computeMatchMedalRecords, aggregateWeeklyStats, computeWeeklyMedalRecords, upsertMedalsScope,
  sanitizePersonalSummaryPayload, GOAL_METRICS_CATALOG, getGoalMetricLabel, formatGoalValueForReason,
  sanitizeGoalNumber, sanitizeNextMatchGoalPayload, extractGoalMetricValueForMatch, evaluateSingleGoalAgainstMatch,
} from './sheets-store/medals-goals.js';

export {
  normalizeLinkedEmail, canonicalInviteCode, hashInviteCode, generateLobbyInviteCode,
  safeEqualHexDigest, isInviteActive, buildAdminLobbyLinksView, sanitizePlayersWithAccounts,
} from './sheets-store/invites.js';

export {
  localDemoFiles, getServiceAccountCreds, getServiceAccessToken, googleApiFetch, sheetsFetch,
  validateImageDataUrl, uploadImageToDrive, sanitizeDriveFolderName, escapeDriveQueryValue,
  findOrCreateDriveFolder, formatMatchFolderWithId, createUniqueMatchDriveFolder, uploadJsonToDrive, uploadBinaryToDrive,
  invalidateDemoCaches, downloadDriveJsonFile, lookupDriveFileIdInFolder, downloadDriveBinaryFile, isValidDriveFileId, downloadPersonalDriveJsonFile,
  listDriveDemoArchives, parseSheetRows, createInitialLobby, publicLobby, weightedDraw,
  resolveLobby, resolveBo3Lobby, lobbyAction, getSpreadsheetMeta, ensureTabsAndSetup,
  ensureSheetsBootstrapped, configureSheetsStoreHandlers, getAppDataFromSheets, resolveAccountMutation,
  savePlayerToSheet, applyPlayerAccountSheetMutation, savePlayerAccountToSheet, syncScopesToMedalsSheet,
  saveCategoryToSheet, saveMapToSheet, saveMatchToSheet, deleteFromSheet, saveLobbyToSheet,
} from './sheets-store/google-api.js';

export {
  memoryStore, syncMedalsInMemory, getMemoryAppData, saveCategoryInMemory, saveMapInMemory, savePlayerInMemory,
  savePlayerAccountInMemory, saveMatchInMemory, setAppDataSnapshot, clearAppDataSnapshot,
  loadCurrentAppData, loadPlayerAccountsForAuth, persistPlayerPasswordUpdate, persistPlayerAccountRecord,
  buildFirebasePlayerContext, loadPersonalSummaryForPlayer, savePersonalSummaryForPlayer,
  loadPlayerGoalForPlayer, savePlayerGoalForPlayer, loadAllPlayerGoalsMap,
  loadClubStrats, saveClubStrat, deleteClubStrat,
} from './sheets-store/memory-store.js';

export {
  CLUB_STRAT_MAX_BYTES, CLUB_STRAT_MAX_ITEMS, CLUB_STRAT_MAX_RECORDS,
  normalizeClubStratSlug, sanitizeClubStratItems, normalizeClubStratPayload,
  serializeClubStratRow, parseClubStratsFromSheetValues,
} from './sheets-store/strats.js';
