/* CS2 Coach Agentic AI Ownership, Round-Bounds & Space Isolation Guard
 * (/server/services/ai-tools/ownership-guard.js)
 *
 * Implements Phase 5 Action 5.1.3:
 *   - Strict ownership & round-bounds validation for `matchId` / `roundNumber`
 *     (`open_radar_replay`, `highlight_mistake_evidence`, `compare_two_matches`)
 *   - Hard space isolation between `solo_pro` (CS2 Data/strats.json personal Drive only)
 *     and `lobby_5v5` (`isLobbyMember === true` and `allowPublicUser: false`)
 *   - Anti-leak detection & scrubbing for 5v5 club names (`بهاره` / `فرتنگ` / dynamic club teams)
 *     across solo_pro context, prompts, and Gemini outputs/tool calls.
 */
import { isSyntheticPublicUserId } from '../../middleware/auth.js';
import { clean, num } from '../sheets-store.js';
import { MAX_ROUND_NUMBER, MIN_ROUND_NUMBER } from './registry.js';

export const STATIC_CLUB_NAME_LEAK_RE = /بهار[هة]|فرتن[گك]|bahareh?|fartang/i;
export const STATIC_CLUB_NAME_LEAK_GLOBAL_RE = /بهار[هة]|فرتن[گك]|bahareh?|fartang/gi;
export const CLUB_ONLY_COPY_LEAK_RE = /(?:کلاب\s*۵\s*[v×x]\s*۵|کلاب دوستانه|تختهٔ تاکتیک کلاب|\/api\/lobby\/strats|lobby_5v5|5v5\s+friend(?:ly)?\s+(?:club|lobby))/i;
export const CLUB_ONLY_COPY_LEAK_GLOBAL_RE = /(?:کلاب\s*۵\s*[v×x]\s*۵|کلاب دوستانه|تختهٔ تاکتیک کلاب|\/api\/lobby\/strats|lobby_5v5|5v5\s+friend(?:ly)?\s+(?:club|lobby))/gi;

export const PERSONAL_STRAT_DRIVE_PATH = 'CS2 Data/strats.json';
export const CLUB_STRAT_ENDPOINT = '/api/lobby/strats';

const GENERIC_TEAM_WORDS = new Set([
  'team',
  'club',
  'alpha',
  'beta',
  'cs2',
  'counter-strike',
  'mirage',
  'inferno',
  'dust2',
  'dust 2',
  'ancient',
  'anubis',
  'nuke',
  'overpass',
  'train',
  'vertigo',
  'unknown',
  'نامشخص',
  'تیم',
  'تیم ۱',
  'تیم ۲',
  'بدون تیم',
]);

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractDynamicClubTerms(data = null) {
  const out = [];
  const seen = new Set();
  const teams = Array.isArray(data?.teams) ? data.teams : [];
  for (const t of teams) {
    const name = clean(t?.name || '', 60);
    if (!name || name.length < 3) continue;
    const lower = name.toLowerCase();
    if (GENERIC_TEAM_WORDS.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    out.push(name);
  }
  return out;
}

export function containsClubNameLeak(text, { dynamicClubTerms = [], includeClubCopy = false } = {}) {
  if (typeof text !== 'string' || !text.trim()) return false;
  if (STATIC_CLUB_NAME_LEAK_RE.test(text)) return true;
  if (includeClubCopy && CLUB_ONLY_COPY_LEAK_RE.test(text)) return true;
  for (const term of Array.isArray(dynamicClubTerms) ? dynamicClubTerms : []) {
    const cleanTerm = String(term || '').trim();
    if (cleanTerm.length < 3) continue;
    const rx = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp(cleanTerm)}(?=$|[^\\p{L}\\p{N}])`, 'iu');
    if (rx.test(text)) return true;
  }
  return false;
}

export function scrubClubLeakText(text, { dynamicClubTerms = [], includeClubCopy = false, replacement = '' } = {}) {
  if (typeof text !== 'string') return text;
  if (!text.trim()) return text;
  let out = text.replace(STATIC_CLUB_NAME_LEAK_GLOBAL_RE, replacement);
  if (includeClubCopy) {
    out = out.replace(CLUB_ONLY_COPY_LEAK_GLOBAL_RE, replacement);
  }
  for (const term of Array.isArray(dynamicClubTerms) ? dynamicClubTerms : []) {
    const cleanTerm = String(term || '').trim();
    if (cleanTerm.length < 3) continue;
    const rx = new RegExp(escapeRegExp(cleanTerm), 'gi');
    out = out.replace(rx, replacement);
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

export function scrubClubLeaksInValue(value, { dynamicClubTerms = [], includeClubCopy = false, preserveKeys = [] } = {}, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (!containsClubNameLeak(value, { dynamicClubTerms, includeClubCopy })) return value;
    const scrubbed = scrubClubLeakText(value, { dynamicClubTerms, includeClubCopy, replacement: '' });
    return scrubbed || '—';
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubClubLeaksInValue(item, { dynamicClubTerms, includeClubCopy, preserveKeys }, depth + 1));
  }
  if (typeof value === 'object') {
    const preserve = new Set(Array.isArray(preserveKeys) ? preserveKeys : []);
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (preserve.has(k)) {
        out[k] = v;
      } else {
        out[k] = scrubClubLeaksInValue(v, { dynamicClubTerms, includeClubCopy, preserveKeys }, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function resolveCoachSpacePolicy(auth = {}, requestedDataSource = 'group', requestedStratTarget = '') {
  const isSyntheticPublic = isSyntheticPublicUserId(auth?.player?.id);
  const isLobbyMember = Boolean(
    auth &&
    auth.role !== 'public_user' &&
    auth.isLobbyMember === true &&
    !isSyntheticPublic
  );

  const reqSourceRaw = clean(String(requestedDataSource || 'group'), 16).toLowerCase();
  const normalizedReqSource = ['group', 'personal', 'both'].includes(reqSourceRaw) ? reqSourceRaw : 'group';
  const effectiveDataSource = isLobbyMember ? normalizedReqSource : 'personal';
  const coachingMode = effectiveDataSource === 'personal'
    ? 'solo_pro'
    : effectiveDataSource === 'both'
      ? 'dual_compare'
      : 'lobby_5v5';

  const reqTargetRaw = clean(String(requestedStratTarget || ''), 40).toLowerCase();
  const explicitlyRequestedClubTarget = ['club', 'club_lobby', 'club_lobby_strats', 'lobby', 'sheets'].includes(reqTargetRaw);

  // Non-lobby / public users NEVER get club access (allowPublicUser: false always).
  const clubAccessAllowed = isLobbyMember && effectiveDataSource !== 'personal';
  const clubStratSaveAllowed = isLobbyMember && effectiveDataSource === 'group';

  const stratStorageTarget = clubStratSaveAllowed
    ? Object.freeze({
        mode: 'club_lobby',
        endpoint: CLUB_STRAT_ENDPOINT,
        drivePath: null,
        requiresLobbyMember: true,
        allowPublicUser: false,
      })
    : Object.freeze({
        mode: 'personal_drive',
        endpoint: null,
        drivePath: PERSONAL_STRAT_DRIVE_PATH,
        requiresLobbyMember: false,
        allowPublicUser: false,
      });

  return Object.freeze({
    isLobbyMember,
    isPublicUser: !isLobbyMember,
    allowPublicUser: false,
    requestedDataSource: normalizedReqSource,
    dataSource: effectiveDataSource,
    coachingMode,
    allowClubMatchesInContext: clubAccessAllowed,
    allowClubStrats: clubStratSaveAllowed,
    explicitClubTargetRejected: !isLobbyMember && explicitlyRequestedClubTarget,
    stratStorageTarget,
    defaultActionScope: effectiveDataSource === 'group' && isLobbyMember ? 'group' : 'personal',
  });
}

function inferPersonalMatchRoundCount(pm, scope = null, scopedMatchDemoCoaching = null) {
  let maxRound = 0;
  let validRoundNumbers = null;
  const pmId = String(pm?.id || '');

  if (
    scopedMatchDemoCoaching &&
    String(scopedMatchDemoCoaching.source || '').toLowerCase().startsWith('personal') &&
    String(scope?.matchId || '') === pmId
  ) {
    const demoRounds = Math.max(
      Math.round(num(scopedMatchDemoCoaching.total_rounds)),
      Math.round(num(scopedMatchDemoCoaching.focused_player_coaching?.agg?.rounds_played)),
      Array.isArray(scopedMatchDemoCoaching.rounds_summary) ? scopedMatchDemoCoaching.rounds_summary.length : 0,
      Array.isArray(scopedMatchDemoCoaching.rounds) ? scopedMatchDemoCoaching.rounds.length : 0
    );
    if (demoRounds > 0) {
      maxRound = Math.max(maxRound, demoRounds);
    }
    const roundRows = Array.isArray(scopedMatchDemoCoaching.rounds_summary)
      ? scopedMatchDemoCoaching.rounds_summary
      : (Array.isArray(scopedMatchDemoCoaching.rounds) ? scopedMatchDemoCoaching.rounds : []);
    if (roundRows.length > 0) {
      const nums = roundRows
        .map((r) => Math.round(num(r?.round_number ?? r?.roundNumber ?? r?.round)))
        .filter((n) => n >= MIN_ROUND_NUMBER && n <= MAX_ROUND_NUMBER);
      if (nums.length > 0) {
        validRoundNumbers = new Set(nums);
        maxRound = Math.max(maxRound, Math.max(...nums));
      }
    }
  }

  const explicitRc = Math.round(num(pm?.roundCount ?? pm?.totalRounds));
  if (explicitRc > 0) maxRound = Math.max(maxRound, explicitRc);

  const s1 = Math.max(0, Math.round(num(pm?.team1Score ?? pm?.score1)));
  const s2 = Math.max(0, Math.round(num(pm?.team2Score ?? pm?.score2)));
  if (s1 + s2 > 0) {
    maxRound = Math.max(maxRound, s1 + s2);
  }

  if (maxRound > 0) {
    return {
      roundsKnown: true,
      minRound: MIN_ROUND_NUMBER,
      maxRound: Math.min(MAX_ROUND_NUMBER, Math.max(MIN_ROUND_NUMBER, maxRound)),
      validRoundNumbers,
    };
  }
  return {
    roundsKnown: false,
    minRound: MIN_ROUND_NUMBER,
    maxRound: MAX_ROUND_NUMBER,
    validRoundNumbers: null,
  };
}

function inferGroupMatchRoundCount(gm, dataRounds = [], scope = null, scopedMatchDemoCoaching = null) {
  let maxRound = 0;
  let validRoundNumbers = null;
  const gmId = String(gm?.id || '');

  const matchRoundRows = (Array.isArray(dataRounds) ? dataRounds : []).filter(
    (r) => String(r?.matchId || '') === gmId
  );
  if (matchRoundRows.length > 0) {
    maxRound = Math.max(maxRound, matchRoundRows.length);
  }

  if (
    scopedMatchDemoCoaching &&
    String(scopedMatchDemoCoaching.source || '').toLowerCase().startsWith('group') &&
    String(scope?.matchId || '') === gmId
  ) {
    const demoRounds = Math.max(
      Math.round(num(scopedMatchDemoCoaching.total_rounds)),
      Math.round(num(scopedMatchDemoCoaching.focused_player_coaching?.agg?.rounds_played)),
      Array.isArray(scopedMatchDemoCoaching.rounds_summary) ? scopedMatchDemoCoaching.rounds_summary.length : 0,
      Array.isArray(scopedMatchDemoCoaching.rounds) ? scopedMatchDemoCoaching.rounds.length : 0
    );
    if (demoRounds > 0) maxRound = Math.max(maxRound, demoRounds);
  }

  const s1 = Math.max(0, Math.round(num(gm?.score1)));
  const s2 = Math.max(0, Math.round(num(gm?.score2)));
  if (s1 + s2 > 0) {
    maxRound = Math.max(maxRound, s1 + s2);
  }

  if (maxRound > 0) {
    return {
      roundsKnown: true,
      minRound: MIN_ROUND_NUMBER,
      maxRound: Math.min(MAX_ROUND_NUMBER, Math.max(MIN_ROUND_NUMBER, maxRound)),
      validRoundNumbers,
    };
  }
  return {
    roundsKnown: false,
    minRound: MIN_ROUND_NUMBER,
    maxRound: MAX_ROUND_NUMBER,
    validRoundNumbers: null,
  };
}

export function buildAuthorizedCoachMatchCatalog({
  auth = {},
  spacePolicy = null,
  personalMatches = [],
  data = null,
  scope = null,
  scopedMatchDemoCoaching = null,
} = {}) {
  const policy = spacePolicy || resolveCoachSpacePolicy(auth, 'personal');
  const catalog = new Map();
  const forbiddenClubMatchIds = new Set();

  const authUid = String(auth?.uid || '');
  const authPlayerId = String(auth?.player?.id || '');

  // Personal matches: allowed only when personal pool is active; enforce per-record ownerUid match if annotated.
  if (policy.dataSource !== 'group') {
    for (const pm of Array.isArray(personalMatches) ? personalMatches : []) {
      const id = String(pm?.id || '').trim();
      if (!id) continue;
      if (pm.ownerUid && authUid && String(pm.ownerUid) !== authUid) continue;
      if (pm.playerId && authPlayerId && String(pm.playerId) !== authPlayerId) continue;

      const bounds = inferPersonalMatchRoundCount(pm, scope, scopedMatchDemoCoaching);
      catalog.set(id, {
        matchId: id,
        source: 'personal',
        ownerId: authUid || authPlayerId,
        mapName: clean(pm?.mapName || '', 40),
        ...bounds,
      });
    }
  }

  // Group 5v5 matches: strictly forbidden unless verified lobby member & club matches enabled.
  const allGroupMatches = Array.isArray(data?.matches) ? data.matches : [];
  if (policy.allowClubMatchesInContext && policy.isLobbyMember && !policy.isPublicUser) {
    for (const gm of allGroupMatches) {
      const id = String(gm?.id || '').trim();
      if (!id) continue;
      if (catalog.has(id)) continue;
      const bounds = inferGroupMatchRoundCount(gm, data?.rounds || [], scope, scopedMatchDemoCoaching);
      catalog.set(id, {
        matchId: id,
        source: 'group',
        ownerId: authPlayerId || 'lobby_member',
        mapName: clean(gm?.mapName || '', 40),
        ...bounds,
      });
    }
  } else {
    for (const gm of allGroupMatches) {
      const id = String(gm?.id || '').trim();
      if (id && !catalog.has(id)) {
        forbiddenClubMatchIds.add(id);
      }
    }
  }

  return {
    catalog,
    forbiddenClubMatchIds,
    spacePolicy: policy,
  };
}

function rejectOwnership(errorCode, reason, toolName = '', details = null) {
  return {
    ok: false,
    errorCode,
    reason,
    toolName,
    ...(details ? { details } : {}),
  };
}

function verifySingleOwnedMatchRound(
  matchId,
  roundNumber,
  toolName,
  { matchCatalog, forbiddenClubMatchIds, spacePolicy }
) {
  const id = String(matchId || '').trim();
  if (forbiddenClubMatchIds instanceof Set && forbiddenClubMatchIds.has(id)) {
    return rejectOwnership(
      'CLUB_ACCESS_FORBIDDEN',
      `Match "${id}" belongs to the 5v5 club and is not accessible in ${spacePolicy?.coachingMode || 'solo_pro'} mode`,
      toolName,
      { matchId: id, space: spacePolicy?.coachingMode || 'solo_pro' }
    );
  }
  if (!(matchCatalog instanceof Map) || !matchCatalog.has(id)) {
    return rejectOwnership(
      'MATCH_ACCESS_DENIED',
      `Match "${id}" does not belong to the authenticated user archive`,
      toolName,
      { matchId: id }
    );
  }

  const entry = matchCatalog.get(id);
  if (roundNumber !== undefined && roundNumber !== null) {
    const r = Number(roundNumber);
    if (!Number.isInteger(r) || r < entry.minRound || r > entry.maxRound) {
      return rejectOwnership(
        'ROUND_OUT_OF_MATCH_RANGE',
        `Round ${r} is out of recorded bounds [${entry.minRound}..${entry.maxRound}] for match "${id}"`,
        toolName,
        { matchId: id, roundNumber: r, minRound: entry.minRound, maxRound: entry.maxRound }
      );
    }
    if (entry.validRoundNumbers instanceof Set && entry.validRoundNumbers.size > 0 && !entry.validRoundNumbers.has(r)) {
      return rejectOwnership(
        'ROUND_OUT_OF_MATCH_RANGE',
        `Round ${r} was not recorded in match "${id}"`,
        toolName,
        { matchId: id, roundNumber: r, minRound: entry.minRound, maxRound: entry.maxRound }
      );
    }
  }

  return { ok: true, entry };
}

export function validateCoachActionOwnershipAndScope(
  validatedCall,
  {
    spacePolicy = null,
    matchCatalog = null,
    forbiddenClubMatchIds = null,
    dynamicClubTerms = [],
  } = {}
) {
  if (!validatedCall || !validatedCall.ok) {
    return validatedCall;
  }

  const toolName = validatedCall.toolName;
  const args = validatedCall.args || {};
  const policy = spacePolicy || {
    isLobbyMember: false,
    isPublicUser: true,
    allowPublicUser: false,
    coachingMode: 'solo_pro',
    dataSource: 'personal',
    allowClubStrats: false,
    stratStorageTarget: {
      mode: 'personal_drive',
      endpoint: null,
      drivePath: PERSONAL_STRAT_DRIVE_PATH,
      requiresLobbyMember: false,
      allowPublicUser: false,
    },
  };
  const isSoloIsolation = policy.coachingMode === 'solo_pro' || policy.isPublicUser || !policy.isLobbyMember;

  if (toolName === 'open_radar_replay' || toolName === 'highlight_mistake_evidence') {
    if (matchCatalog instanceof Map) {
      const check = verifySingleOwnedMatchRound(args.matchId, args.roundNumber, toolName, {
        matchCatalog,
        forbiddenClubMatchIds,
        spacePolicy: policy,
      });
      if (!check.ok) return check;
    }
    if (isSoloIsolation && toolName === 'open_radar_replay') {
      if (
        args.focusPlayerId &&
        containsClubNameLeak(args.focusPlayerId, { dynamicClubTerms, includeClubCopy: true })
      ) {
        return rejectOwnership(
          'CLUB_LEAK_BLOCKED',
          'Club roster reference is not permitted in solo_pro workspace',
          toolName,
          { field: 'focusPlayerId' }
        );
      }
      if (
        args.criticalMomentId &&
        containsClubNameLeak(args.criticalMomentId, { dynamicClubTerms, includeClubCopy: true })
      ) {
        return rejectOwnership(
          'CLUB_LEAK_BLOCKED',
          'Club identifier is not permitted in solo_pro workspace',
          toolName,
          { field: 'criticalMomentId' }
        );
      }
    }
    const matchedEntry = matchCatalog instanceof Map ? matchCatalog.get(String(args.matchId)) : null;
    return {
      ok: true,
      storageMeta: {
        verifiedOwnership: Boolean(matchedEntry),
        matchScope: matchedEntry?.source || (isSoloIsolation ? 'personal' : 'group'),
        allowPublicUser: false,
      },
    };
  }

  if (toolName === 'compare_two_matches') {
    if (matchCatalog instanceof Map) {
      const checkA = verifySingleOwnedMatchRound(args.matchIdA, null, toolName, {
        matchCatalog,
        forbiddenClubMatchIds,
        spacePolicy: policy,
      });
      if (!checkA.ok) return checkA;

      const checkB = verifySingleOwnedMatchRound(args.matchIdB, null, toolName, {
        matchCatalog,
        forbiddenClubMatchIds,
        spacePolicy: policy,
      });
      if (!checkB.ok) return checkB;

      if (checkA.entry.source !== checkB.entry.source) {
        return rejectOwnership(
          'CROSS_SPACE_COMPARISON_FORBIDDEN',
          'Cannot merge or compare a 5v5 club match with a personal Steam match inside compare_two_matches',
          toolName,
          { sourceA: checkA.entry.source, sourceB: checkB.entry.source }
        );
      }
    }
    const entryA = matchCatalog instanceof Map ? matchCatalog.get(String(args.matchIdA)) : null;
    return {
      ok: true,
      storageMeta: {
        verifiedOwnership: Boolean(entryA),
        matchScope: entryA?.source || (isSoloIsolation ? 'personal' : 'group'),
        allowPublicUser: false,
      },
    };
  }

  if (toolName === 'draw_strat_diagram') {
    if (matchCatalog instanceof Map) {
      for (const anchorObj of [args.sourceContext, args.sourceAnchor]) {
        if (!anchorObj?.matchId) continue;
        const srcCheck = verifySingleOwnedMatchRound(
          anchorObj.matchId,
          anchorObj.roundNumber ?? null,
          toolName,
          {
            matchCatalog,
            forbiddenClubMatchIds,
            spacePolicy: policy,
          }
        );
        if (!srcCheck.ok) return srcCheck;
      }
    }

    if (isSoloIsolation) {
      const actionFields = [];
      if (Array.isArray(args.actions)) {
        for (let idx = 0; idx < args.actions.length; idx += 1) {
          const act = args.actions[idx];
          if (!act || typeof act !== 'object') continue;
          actionFields.push(
            [`actions[${idx}].reason`, act.reason],
            [`actions[${idx}].actorLabel`, act.actorLabel],
            [`actions[${idx}].label`, act.label],
            [`actions[${idx}].fromCallout`, act.fromCallout],
            [`actions[${idx}].toCallout`, act.toCallout],
            [`actions[${idx}].atCallout`, act.atCallout],
            [`actions[${idx}].aimAtCallout`, act.aimAtCallout]
          );
        }
      }

      const fieldsToCheck = [
        ['title', args.title],
        ['problemSummary', args.problemSummary],
        ['correctionSummary', args.correctionSummary],
        ['expectedOutcome', args.expectedOutcome],
        ['notes', args.notes],
        ['sourceContext.callout', args.sourceContext?.callout],
        ['sourceContext.criticalMomentId', args.sourceContext?.criticalMomentId],
        ['sourceContext.focusPlayerId', args.sourceContext?.focusPlayerId],
        ['sourceAnchor.callout', args.sourceAnchor?.callout],
        ['sourceAnchor.criticalMomentId', args.sourceAnchor?.criticalMomentId],
        ['sourceAnchor.focusPlayerId', args.sourceAnchor?.focusPlayerId],
        ...actionFields,
        ...(Array.isArray(args.elements) ? args.elements.map((el, idx) => [`elements[${idx}].label`, el?.label]) : []),
        ...(Array.isArray(args.beforeElements) ? args.beforeElements.map((el, idx) => [`beforeElements[${idx}].label`, el?.label]) : []),
      ];
      for (const [field, val] of fieldsToCheck) {
        if (val && containsClubNameLeak(val, { dynamicClubTerms, includeClubCopy: true })) {
          return rejectOwnership(
            'CLUB_LEAK_BLOCKED',
            `Club 5v5 reference blocked in solo_pro strat field "${field}"`,
            toolName,
            { field }
          );
        }
      }
    }

    const useClubStorage = Boolean(!isSoloIsolation && policy.allowClubStrats && policy.isLobbyMember);
    return {
      ok: true,
      storageMeta: useClubStorage
        ? {
            storageTarget: 'club_lobby',
            endpoint: CLUB_STRAT_ENDPOINT,
            drivePath: null,
            requiresLobbyMember: true,
            allowPublicUser: false,
            clubAccessAllowed: true,
          }
        : {
            storageTarget: 'personal_drive',
            endpoint: null,
            drivePath: PERSONAL_STRAT_DRIVE_PATH,
            requiresLobbyMember: false,
            allowPublicUser: false,
            clubAccessAllowed: false,
          },
    };
  }

  if (toolName === 'propose_goal') {
    if (isSoloIsolation && containsClubNameLeak(args.title, { dynamicClubTerms, includeClubCopy: true })) {
      return rejectOwnership(
        'CLUB_LEAK_BLOCKED',
        'Club 5v5 reference blocked in solo_pro goal proposal',
        toolName,
        { field: 'title' }
      );
    }
    return {
      ok: true,
      storageMeta: {
        storageTarget: 'firestore_user_goals',
        matchScope: isSoloIsolation ? 'personal' : (policy.dataSource === 'group' ? 'group' : 'personal'),
        allowPublicUser: false,
      },
    };
  }

  if (toolName === 'propose_practice_todos') {
    if (isSoloIsolation) {
      const items = Array.isArray(args.items) ? args.items : [];
      for (let i = 0; i < items.length; i++) {
        if (containsClubNameLeak(items[i]?.title, { dynamicClubTerms, includeClubCopy: true })) {
          return rejectOwnership(
            'CLUB_LEAK_BLOCKED',
            `Club 5v5 reference blocked in solo_pro todo item ${i}`,
            toolName,
            { field: `items[${i}].title` }
          );
        }
      }
    }
    return {
      ok: true,
      storageMeta: {
        storageTarget: 'dashboard_todos',
        matchScope: isSoloIsolation ? 'personal' : (policy.dataSource === 'group' ? 'group' : 'personal'),
        allowPublicUser: false,
      },
    };
  }

  return { ok: true, storageMeta: { allowPublicUser: false } };
}
