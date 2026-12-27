/* Sheets Store — In-Memory Fallback Store, Snapshot Cache & High-Level Account/Goal Loaders */
import { tServer } from '../../locales/registry.js';
import { createError } from '../../middleware/security-headers.js';
import {
  canonicalUsername,
  hashPassword,
  verifyPassword,
  isSyntheticPublicUserId,
} from '../../middleware/auth.js';
import {
  DEFAULT_TEAMS,
  DEFAULT_MAPS,
  uid,
  clean,
  num,
  safeJson,
} from './constants.js';
import {
  computeMatchMedalRecords,
  computeWeeklyMedalRecords,
  upsertMedalsScope,
  sanitizePersonalSummaryPayload,
  sanitizeNextMatchGoalPayload,
} from './medals-goals.js';
import {
  normalizeLinkedEmail,
  sanitizePlayersWithAccounts,
} from './invites.js';
import {
  localDemoFiles,
  getServiceAccessToken,
  sheetsFetch,
  validateImageDataUrl,
  invalidateDemoCaches,
  parseSheetRows,
  createInitialLobby,
  publicLobby,
  ensureSheetsBootstrapped,
  notifyInvalidateAiCache,
  getAppDataFromSheets,
  resolveAccountMutation,
  applyPlayerAccountSheetMutation,
  loadClubStratsFromSheet,
  saveClubStratToSheet,
  deleteClubStratFromSheet,
} from './google-api.js';
import {
  CLUB_STRAT_MAX_RECORDS,
  normalizeClubStratPayload,
  normalizeClubStratSlug,
} from './strats.js';

export const memoryStore = {
  players: [],
  playerAccounts: [],
  personalSummaries: [],
  playerGoals: [],
  teams: DEFAULT_TEAMS.map((t) => ({ ...t, createdAt: new Date().toISOString() })),
  maps: DEFAULT_MAPS.map((m) => ({ ...m, createdAt: new Date().toISOString() })),
  categories: [],
  matches: [],
  rounds: [],
  medals: [],
  demoArchives: [],
  lobbyStrats: [],
  localDemoFiles,
  publicUserGoals: new Map(),
  lobby: createInitialLobby(),
};

export function syncMedalsInMemory(scopeRefs) {
  (scopeRefs || []).forEach(({ scope, refId }) => {
    if (!scope || !refId) return;
    if (scope === 'match') {
      const m = memoryStore.matches.find((item) => String(item.id) === String(refId));
      const computed = m ? computeMatchMedalRecords(m, memoryStore.medals) : [];
      memoryStore.medals = upsertMedalsScope(memoryStore.medals, 'match', refId, computed);
    } else if (scope === 'weekly') {
      const cat = memoryStore.categories.find((c) => String(c.id) === String(refId));
      const catMatches = cat
        ? memoryStore.matches.filter((item) => String(item.categoryId || '') === String(cat.id))
        : [];
      const computed = cat ? computeWeeklyMedalRecords(cat, catMatches, memoryStore.medals) : [];
      memoryStore.medals = upsertMedalsScope(memoryStore.medals, 'weekly', refId, computed);
    }
  });
}

export function getMemoryAppData() {
  return {
    players: sanitizePlayersWithAccounts(memoryStore.players, memoryStore.playerAccounts, memoryStore.personalSummaries, memoryStore.playerGoals),
    teams: memoryStore.teams,
    maps: memoryStore.maps,
    categories: memoryStore.categories,
    matches: memoryStore.matches,
    rounds: memoryStore.rounds,
    medals: memoryStore.medals,
    demoArchives: memoryStore.demoArchives,
    lobbyState: publicLobby(memoryStore.lobby),
  };
}

export function saveCategoryInMemory(item) {
  const name = clean(item.name, 80);
  const description = clean(item.description, 300);
  if (!name) throw createError('نام دسته را وارد کنید.', 400);
  let catId = item.id ? clean(item.id, 80) : '';
  const existing = catId ? memoryStore.categories.find((c) => String(c.id) === catId) : null;
  if (existing) {
    existing.name = name;
    existing.description = description;
  } else {
    catId = catId || uid();
    memoryStore.categories.push({
      id: catId,
      name,
      description,
      createdAt: new Date().toISOString(),
    });
  }
  const affectedCats = new Set([catId]);
  if (Array.isArray(item.matchIds)) {
    const selected = new Set(item.matchIds.map((x) => String(x)));
    memoryStore.matches.forEach((m) => {
      if (selected.has(String(m.id))) {
        if (m.categoryId && String(m.categoryId) !== catId) affectedCats.add(String(m.categoryId));
        m.categoryId = catId;
      } else if (String(m.categoryId || '') === catId) {
        m.categoryId = '';
      }
    });
  }
  syncMedalsInMemory(Array.from(affectedCats).map((id) => ({ scope: 'weekly', refId: id })));
}

export function saveMapInMemory(item) {
  const mapId = item?.id ? clean(item.id, 80) : '';
  const parseFlag = (val, fallback) => {
    if (typeof val === 'boolean') return val;
    if (val !== undefined && val !== null && val !== '') return String(val).toLowerCase() !== 'false';
    return fallback;
  };
  if (mapId) {
    const existing = memoryStore.maps.find((m) => String(m.id) === mapId);
    if (!existing) throw createError('مپ مورد نظر یافت نشد.', 404);
    if (item.name !== undefined && clean(item.name, 60)) {
      existing.name = clean(item.name, 60);
    }
    if (item.image !== undefined && String(item.image || '').trim()) {
      existing.image = validateImageDataUrl(item.image);
    }
    const prevActive = existing.active !== false;
    const prevBo3 = existing.bo3Active !== undefined ? existing.bo3Active !== false : prevActive;
    const prevBo5 = existing.bo5Active !== undefined ? existing.bo5Active !== false : prevActive;
    const hasPoolField = item.bo3Active !== undefined || item.bo5Active !== undefined;
    if (hasPoolField) {
      existing.bo3Active = parseFlag(item.bo3Active, prevBo3);
      existing.bo5Active = parseFlag(item.bo5Active, prevBo5);
      existing.active = Boolean(existing.bo3Active || existing.bo5Active);
    } else if (item.active !== undefined) {
      const nextActive = parseFlag(item.active, prevActive);
      existing.active = nextActive;
      existing.bo3Active = nextActive;
      existing.bo5Active = nextActive;
    }
    return {
      id: mapId,
      active: existing.active !== false,
      bo3Active: existing.bo3Active !== false,
      bo5Active: existing.bo5Active !== false,
    };
  }
  const name = clean(item?.name, 60);
  if (!name) throw createError('نام مپ را وارد کنید.', 400);
  const newId = uid();
  const baseActive = item?.active !== undefined ? parseFlag(item.active, true) : true;
  const hasBo3 = item?.bo3Active !== undefined;
  const hasBo5 = item?.bo5Active !== undefined;
  const nextBo3 = hasBo3 ? parseFlag(item.bo3Active, true) : baseActive;
  const nextBo5 = hasBo5 ? parseFlag(item.bo5Active, true) : baseActive;
  const nextActive = hasBo3 || hasBo5 ? Boolean(nextBo3 || nextBo5) : baseActive;
  memoryStore.maps.push({
    id: newId,
    name,
    image: validateImageDataUrl(item?.image),
    active: nextActive,
    bo3Active: nextBo3,
    bo5Active: nextBo5,
    createdAt: new Date().toISOString(),
  });
  return { id: newId, active: nextActive, bo3Active: nextBo3, bo5Active: nextBo5 };
}

export function savePlayerInMemory(item) {
  const name = clean(item.name, 60);
  const teamId = clean(item.teamId, 80);
  if (!name) throw createError('نام بازیکن را وارد کنید.', 400);

  if (isSyntheticPublicUserId(item?.id)) {
    throw createError('شناسهٔ کاربر عمومی نمی‌تواند به فهرست بازیکنان کلاب اضافه شود.', 400);
  }
  const existing = item.id ? memoryStore.players.find((p) => String(p.id) === String(item.id)) : null;
  const targetPlayerId = existing ? String(existing.id) : uid();
  const existingAcc = memoryStore.playerAccounts.find((a) => String(a.playerId) === targetPlayerId) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = memoryStore.playerAccounts.find(
      (a) =>
        String(a.playerId) !== targetPlayerId &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  if (existing) {
    existing.name = name;
    existing.teamId = teamId;
    if (item.image) existing.image = validateImageDataUrl(item.image);
  } else {
    memoryStore.players.push({
      id: targetPlayerId,
      name,
      teamId,
      image: validateImageDataUrl(item.image),
      createdAt: new Date().toISOString(),
    });
  }

  if (mutation.action === 'delete') {
    memoryStore.playerAccounts = memoryStore.playerAccounts.filter(
      (a) => String(a.playerId) !== targetPlayerId
    );
  } else if (mutation.action === 'upsert') {
    const idx = memoryStore.playerAccounts.findIndex((a) => String(a.playerId) === targetPlayerId);
    if (idx >= 0) {
      memoryStore.playerAccounts[idx] = mutation.record;
    } else {
      memoryStore.playerAccounts.push(mutation.record);
    }
  }
}

export function savePlayerAccountInMemory(item) {
  const targetPlayerId = clean(item?.playerId, 80);
  if (!targetPlayerId || isSyntheticPublicUserId(targetPlayerId)) throw createError('بازیکن را انتخاب کنید.', 400);
  const existingPlayer = memoryStore.players.find((p) => String(p.id) === targetPlayerId);
  if (!existingPlayer) throw createError('بازیکن مورد نظر یافت نشد.', 404);

  const existingAcc = memoryStore.playerAccounts.find((a) => String(a.playerId) === targetPlayerId) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = memoryStore.playerAccounts.find(
      (a) =>
        String(a.playerId) !== targetPlayerId &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  if (mutation.action === 'delete') {
    memoryStore.playerAccounts = memoryStore.playerAccounts.filter(
      (a) => String(a.playerId) !== targetPlayerId
    );
  } else if (mutation.action === 'upsert') {
    const idx = memoryStore.playerAccounts.findIndex((a) => String(a.playerId) === targetPlayerId);
    if (idx >= 0) {
      memoryStore.playerAccounts[idx] = mutation.record;
    } else {
      memoryStore.playerAccounts.push(mutation.record);
    }
  }
}

export function saveMatchInMemory(m) {
  const isEdit = Boolean(m.id);
  const id = isEdit ? clean(m.id, 80) : (clean(m.presetId, 80) || uid());
  const t1 = clean(m.team1Id, 80);
  const t2 = clean(m.team2Id, 80);
  const categoryId = clean(m.categoryId, 80);
  const score1 = num(m.score1);
  const score2 = num(m.score2);
  const players = Array.isArray(m.players) ? m.players : [];
  const stats = players.map((p) => ({
    playerId: clean(p.playerId, 80),
    kills: num(p.kills ?? p.k),
    deaths: num(p.deaths ?? p.d),
    assists: num(p.assists ?? p.a),
    hs: num(p.hs ?? p.hsPct),
    ...(p.headshots != null ? { headshots: num(p.headshots) } : {}),
    damage: num(p.damage ?? p.dmg),
    adr: num(p.adr),
    ef: num(p.ef ?? p.enemiesFlashed),
    ud: num(p.ud ?? p.utilityDamage),
    mvp: typeof (p.mvp ?? p.mvps) === 'boolean' ? ((p.mvp ?? p.mvps) ? 1 : 0) : num(p.mvp ?? p.mvps),
    teamId: clean(p.teamId, 80),
  }));
  const parsedDate = new Date(m.date || Date.now());
  const matchDate = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString();
  const nextMatch = {
    id,
    date: matchDate,
    mapId: clean(m.mapId, 80),
    mapName: clean(m.mapName, 60),
    team1Id: t1,
    team1Name: clean(m.team1Name, 60),
    team2Id: t2,
    team2Name: clean(m.team2Name, 60),
    score1,
    score2,
    winnerId: score1 === score2 ? '' : score1 > score2 ? t1 : t2,
    notes: clean(m.notes, 300),
    stats,
    createdAt: new Date().toISOString(),
    categoryId,
  };

  let prevCategoryId = '';
  if (isEdit) {
    const idx = memoryStore.matches.findIndex((item) => String(item.id) === id);
    if (idx < 0) {
      throw createError('مسابقه مورد نظر برای ویرایش پیدا نشد.', 404);
    }
    prevCategoryId = String(memoryStore.matches[idx].categoryId || '');
    nextMatch.createdAt = memoryStore.matches[idx].createdAt || nextMatch.createdAt;
    memoryStore.matches[idx] = nextMatch;
    memoryStore.rounds = memoryStore.rounds.filter((r) => String(r.matchId) !== id);
  } else {
    memoryStore.matches.push(nextMatch);
  }

  const rounds = Array.isArray(m.rounds) ? m.rounds : [];
  rounds.forEach((r, i) => {
    memoryStore.rounds.push({
      id: uid(),
      matchId: id,
      roundNo: i + 1,
      winnerId: clean(r.winnerId, 80),
      createdAt: new Date().toISOString(),
    });
  });

  const medalScopes = [{ scope: 'match', refId: id }];
  if (categoryId) medalScopes.push({ scope: 'weekly', refId: categoryId });
  if (prevCategoryId && prevCategoryId !== categoryId) medalScopes.push({ scope: 'weekly', refId: prevCategoryId });
  syncMedalsInMemory(medalScopes);
  return id;
}

let appDataSnapshot = null;
let appDataSnapshotAt = 0;

export function setAppDataSnapshot(data) {
  appDataSnapshot = data;
  appDataSnapshotAt = Date.now();
}

export function clearAppDataSnapshot() {
  appDataSnapshot = null;
  appDataSnapshotAt = 0;
}

export async function loadCurrentAppData() {
  const token = await getServiceAccessToken();
  if (!token) return getMemoryAppData();
  if (appDataSnapshot && Date.now() - appDataSnapshotAt < 60_000) {
    return appDataSnapshot;
  }
  const fresh = await getAppDataFromSheets(token);
  setAppDataSnapshot(fresh);
  return fresh;
}

export async function loadPlayerAccountsForAuth() {
  const token = await getServiceAccessToken();
  if (!token) return memoryStore.playerAccounts;
  await ensureSheetsBootstrapped(token);
  const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:I')}`);
  return parseSheetRows(res.values || []);
}

export async function persistPlayerPasswordUpdate({ playerId, currentPassword, newPassword }) {
  const cleanPid = String(playerId || '');
  const accounts = await loadPlayerAccountsForAuth();
  const matched = (accounts || []).find((a) => String(a.playerId) === cleanPid);
  if (!matched) {
    throw createError('حساب کاربری بازیکن یافت نشد.', 404);
  }
  const mustChange = String(matched.mustChangePassword || '').toLowerCase() === 'true';
  if (!mustChange) {
    if (!currentPassword || !verifyPassword(currentPassword, matched.passwordHash)) {
      throw createError('رمز عبور فعلی اشتباه است.', 400);
    }
  } else if (currentPassword && !verifyPassword(currentPassword, matched.passwordHash)) {
    throw createError('رمز عبور فعلی اشتباه است.', 400);
  }
  if (verifyPassword(newPassword, matched.passwordHash)) {
    throw createError('رمز عبور جدید نمی‌تواند با رمز فعلی یکسان باشد.', 400);
  }

  const nextHash = hashPassword(newPassword);
  const now = new Date().toISOString();
  const updatedRecord = {
    playerId: cleanPid,
    username: matched.username,
    passwordHash: nextHash,
    updatedAt: now,
    mustChangePassword: 'false',
    linkedEmail: normalizeLinkedEmail(matched.linkedEmail || ''),
    linkedAt: normalizeLinkedEmail(matched.linkedEmail || '') ? String(matched.linkedAt || '') : '',
    inviteTokenHash: String(matched.inviteTokenHash || ''),
    inviteExpiresAt: String(matched.inviteExpiresAt || ''),
  };

  await persistPlayerAccountRecord(cleanPid, updatedRecord);
  return updatedRecord;
}

export async function persistPlayerAccountRecord(playerId, updatedRecord) {
  const cleanPid = String(playerId || '').trim();
  if (!cleanPid || isSyntheticPublicUserId(cleanPid)) {
    throw createError('شناسهٔ بازیکن نامعتبر است.', 400);
  }
  const token = await getServiceAccessToken();
  if (token) {
    await ensureSheetsBootstrapped(token);
    const rawRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:I')}`);
    await applyPlayerAccountSheetMutation(token, rawRes.values || [], cleanPid, {
      action: 'upsert',
      record: updatedRecord,
    });
  } else {
    const idx = memoryStore.playerAccounts.findIndex((a) => String(a.playerId) === cleanPid);
    if (idx >= 0) memoryStore.playerAccounts[idx] = updatedRecord;
    else memoryStore.playerAccounts.push(updatedRecord);
  }
  return updatedRecord;
}

export function buildFirebasePlayerContext(claims, data, accounts) {
  const uidVal = String(claims?.uid || '').trim();
  const email = String(claims?.email || '').trim().toLowerCase();
  const matchedAccount = (accounts || []).find(
    (a) => a?.linkedEmail && String(a.linkedEmail).trim().toLowerCase() === email
  ) || null;
  const linkedPlayer = matchedAccount
    ? (data?.players || []).find((p) => String(p.id) === String(matchedAccount.playerId) && p.hasAccount) || null
    : null;
  const isLobbyMember = Boolean(linkedPlayer);
  const role = isLobbyMember ? 'community_member' : 'public_user';
  const displayName = clean(claims?.displayName || linkedPlayer?.name || email.split('@')[0] || 'CS2 Player', 40) || 'CS2 Player';
  const avatarUrl = String(claims?.avatarUrl || linkedPlayer?.image || '').trim();
  const user = {
    uid: uidVal,
    email,
    emailVerified: true,
    displayName,
    avatarUrl,
  };
  const player = linkedPlayer
    ? {
        id: String(linkedPlayer.id),
        name: clean(linkedPlayer.name, 60),
        teamId: String(linkedPlayer.teamId || ''),
        image: avatarUrl || String(linkedPlayer.image || ''),
        username: linkedPlayer.username || '',
        mustChangePassword: false,
        authType: 'firebase',
        role,
        isLobbyMember: true,
        uid: uidVal,
        email,
      }
    : {
        id: `fb_${uidVal}`,
        name: displayName,
        teamId: '',
        image: avatarUrl,
        username: '',
        mustChangePassword: false,
        authType: 'firebase',
        role,
        isLobbyMember: false,
        uid: uidVal,
        email,
      };
  return { user, player, role, isLobbyMember, linkedLobbyPlayerId: linkedPlayer ? String(linkedPlayer.id) : '' };
}

export async function loadPersonalSummaryForPlayer(playerId) {
  const pid = String(playerId || '');
  if (isSyntheticPublicUserId(pid)) {
    return { playerId: pid, enabled: false, updatedAt: '', summary: null, isolated: true };
  }
  const token = await getServiceAccessToken();
  if (token) {
    await ensureSheetsBootstrapped(token);
    const res = await sheetsFetch(token, `/values/${encodeURIComponent('PersonalSummaries!A:D')}`);
    const rows = parseSheetRows(res.values || []);
    const matched = rows.find((r) => String(r.playerId || '') === pid);
    if (!matched) {
      return { playerId: pid, enabled: false, updatedAt: '', summary: null };
    }
    const enabled = String(matched.enabled || '').toLowerCase() === 'true';
    const rawObj = safeJson(matched.summaryJson, null);
    return {
      playerId: pid,
      enabled,
      updatedAt: String(matched.updatedAt || ''),
      summary: rawObj && typeof rawObj === 'object' ? sanitizePersonalSummaryPayload(rawObj) : null,
    };
  }
  const mem = memoryStore.personalSummaries.find((r) => String(r.playerId) === pid);
  if (!mem) {
    return { playerId: pid, enabled: false, updatedAt: '', summary: null };
  }
  return {
    playerId: pid,
    enabled: Boolean(mem.enabled),
    updatedAt: String(mem.updatedAt || ''),
    summary: mem.summary ? sanitizePersonalSummaryPayload(mem.summary) : null,
  };
}

export async function savePersonalSummaryForPlayer(playerId, { enabled, summary, clear = false }) {
  const pid = clean(playerId, 80);
  if (!pid) throw createError('شناسه بازیکن الزامی است.', 400);
  if (isSyntheticPublicUserId(pid)) {
    throw createError(tServer('fa', 'publicLobbyForbidden'), 403);
  }
  const now = new Date().toISOString();
  const existing = await loadPersonalSummaryForPlayer(pid);

  const nextEnabled = Boolean(enabled);
  const nextSummary = clear
    ? null
    : summary && typeof summary === 'object'
      ? sanitizePersonalSummaryPayload(summary)
      : existing.summary;
  const summaryJson = nextSummary ? JSON.stringify(nextSummary) : '';

  const token = await getServiceAccessToken();
  if (token) {
    await ensureSheetsBootstrapped(token);
    const rawRes = await sheetsFetch(token, `/values/${encodeURIComponent('PersonalSummaries!A:D')}`);
    const rows = rawRes.values || [];
    let foundRowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === pid) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex >= 0) {
      const rowNum = foundRowIndex + 1;
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`PersonalSummaries!A${rowNum}:D${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[pid, nextEnabled ? 'true' : 'false', summaryJson, now]],
          }),
        }
      );
    } else {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('PersonalSummaries!A:D')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[pid, nextEnabled ? 'true' : 'false', summaryJson, now]],
          }),
        }
      );
    }
  } else {
    const idx = memoryStore.personalSummaries.findIndex((r) => String(r.playerId) === pid);
    const rec = {
      playerId: pid,
      enabled: nextEnabled,
      summary: nextSummary,
      updatedAt: now,
    };
    if (idx >= 0) memoryStore.personalSummaries[idx] = rec;
    else memoryStore.personalSummaries.push(rec);
  }

  clearAppDataSnapshot();
  invalidateDemoCaches();
  notifyInvalidateAiCache();
  return {
    playerId: pid,
    enabled: nextEnabled,
    updatedAt: now,
    summary: nextSummary,
  };
}

const MAX_ACTIVE_PLAYER_GOALS = 8;

function unpackStoredGoals(rawVal, pid, locale = 'fa') {
  if (!rawVal) return [];
  const rawList = Array.isArray(rawVal)
    ? rawVal
    : (rawVal && typeof rawVal === 'object' && Array.isArray(rawVal.items) ? rawVal.items : null);
  if (rawList) {
    const out = [];
    const seenIds = new Set();
    for (const item of rawList) {
      if (out.length >= MAX_ACTIVE_PLAYER_GOALS) break;
      const g = sanitizeNextMatchGoalPayload(item, pid, locale);
      if (!g) continue;
      if (seenIds.has(g.id)) continue;
      seenIds.add(g.id);
      out.push(g);
    }
    return out;
  }
  const single = sanitizeNextMatchGoalPayload(rawVal, pid, locale);
  return single ? [single] : [];
}

function packStoredGoals(items) {
  if (!Array.isArray(items) || !items.length) return null;
  if (items.length === 1) return items[0];
  return { items: items.slice(0, MAX_ACTIVE_PLAYER_GOALS), activeId: items[0].id };
}

export async function loadPlayerGoalForPlayer(playerId, locale = 'fa') {
  const pid = String(playerId || '');
  if (isSyntheticPublicUserId(pid)) {
    const rec = memoryStore.publicUserGoals.get(pid);
    if (!rec) return { playerId: pid, updatedAt: '', goal: null, goals: [] };
    const goals = unpackStoredGoals(rec.goals || rec.goal, pid, locale);
    return {
      playerId: pid,
      updatedAt: String(rec.updatedAt || ''),
      goal: goals[0] || null,
      goals,
    };
  }
  const token = await getServiceAccessToken();
  if (token) {
    await ensureSheetsBootstrapped(token);
    const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:C')}`);
    const rows = parseSheetRows(res.values || []);
    const matched = rows.find((r) => String(r.playerId || '') === pid);
    if (!matched) {
      return { playerId: pid, updatedAt: '', goal: null, goals: [] };
    }
    const rawGoal = safeJson(matched.goalJson, null);
    const goals = unpackStoredGoals(rawGoal, pid, locale);
    return {
      playerId: pid,
      updatedAt: String(matched.updatedAt || ''),
      goal: goals[0] || null,
      goals,
    };
  }
  const mem = memoryStore.playerGoals.find((r) => String(r.playerId) === pid);
  if (!mem) {
    return { playerId: pid, updatedAt: '', goal: null, goals: [] };
  }
  const goals = unpackStoredGoals(mem.goals || mem.goal, pid, locale);
  return {
    playerId: pid,
    updatedAt: String(mem.updatedAt || ''),
    goal: goals[0] || null,
    goals,
  };
}

export async function savePlayerGoalForPlayer(playerId, goalInput, locale = 'fa') {
  const pid = clean(playerId, 80);
  if (!pid) throw createError(tServer(locale, 'playerIdRequired'), 400);
  const now = new Date().toISOString();
  const isClearAll = goalInput === null || Boolean(goalInput?.clear);
  const removeId = clean(goalInput?.removeId || goalInput?.deleteId || '', 80);
  const isBatch = Array.isArray(goalInput?.goals);
  const isAppend = Boolean(goalInput?.append || goalInput?.mode === 'append');

  let nextGoals = [];
  if (isClearAll) {
    nextGoals = [];
  } else {
    const existing = await loadPlayerGoalForPlayer(pid, locale);
    const currentList = Array.isArray(existing.goals) ? [...existing.goals] : (existing.goal ? [existing.goal] : []);

    if (removeId) {
      nextGoals = currentList.filter((g) => String(g.id) !== removeId);
    } else if (isBatch) {
      const sanitizedBatch = [];
      for (let i = 0; i < goalInput.goals.length && sanitizedBatch.length < MAX_ACTIVE_PLAYER_GOALS; i++) {
        const rawItem = goalInput.goals[i];
        if (!rawItem || typeof rawItem !== 'object') continue;
        const g = sanitizeNextMatchGoalPayload(
          {
            ...rawItem,
            id: clean(rawItem.id, 80) || `goal_${Date.now().toString(36)}_${i}`,
            createdAt: clean(rawItem.createdAt, 40) || now,
            updatedAt: now,
          },
          pid,
          locale
        );
        if (g) sanitizedBatch.push(g);
      }
      if (!sanitizedBatch.length) {
        throw createError(tServer(locale, 'goalTextRequired'), 400);
      }
      if (isAppend) {
        const normTxt = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
        const existingByText = new Set(currentList.map((g) => normTxt(g.text)));
        const existingById = new Set(currentList.map((g) => String(g.id)));
        const added = sanitizedBatch.filter((g) => !existingById.has(String(g.id)) && !existingByText.has(normTxt(g.text)));
        nextGoals = [...added, ...currentList].slice(0, MAX_ACTIVE_PLAYER_GOALS);
      } else {
        nextGoals = sanitizedBatch.slice(0, MAX_ACTIVE_PLAYER_GOALS);
      }
    } else {
      const rawObj = goalInput && typeof goalInput === 'object' ? goalInput : {};
      const matchId = clean(rawObj.id, 80);
      const existingMatch = matchId ? currentList.find((g) => String(g.id) === matchId) : null;
      const single = sanitizeNextMatchGoalPayload(
        {
          ...rawObj,
          id: existingMatch?.id || matchId || `goal_${Date.now().toString(36)}`,
          createdAt: clean(rawObj.createdAt, 40) || existingMatch?.createdAt || existing.goal?.createdAt || now,
          updatedAt: now,
        },
        pid,
        locale
      );
      if (!single) {
        throw createError(tServer(locale, 'goalTextRequired'), 400);
      }
      if (existingMatch) {
        nextGoals = currentList.map((g) => (String(g.id) === String(single.id) ? single : g));
      } else if (isAppend) {
        const normTxt = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
        const dup = currentList.find((g) => normTxt(g.text) === normTxt(single.text));
        nextGoals = dup
          ? currentList.map((g) => (g.id === dup.id ? { ...single, id: dup.id } : g))
          : [single, ...currentList].slice(0, MAX_ACTIVE_PLAYER_GOALS);
      } else {
        nextGoals = [single];
      }
    }
  }

  const packed = packStoredGoals(nextGoals);
  const primaryGoal = nextGoals[0] || null;

  if (isSyntheticPublicUserId(pid)) {
    if (nextGoals.length) {
      memoryStore.publicUserGoals.set(pid, {
        playerId: pid,
        goal: primaryGoal,
        goals: nextGoals,
        updatedAt: now,
      });
    } else {
      memoryStore.publicUserGoals.delete(pid);
    }
    return {
      playerId: pid,
      updatedAt: now,
      goal: primaryGoal,
      goals: nextGoals,
    };
  }
  const goalJson = packed ? JSON.stringify(packed) : '';

  const token = await getServiceAccessToken();
  if (token) {
    await ensureSheetsBootstrapped(token);
    const rawRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:C')}`);
    const rows = rawRes.values || [];
    let foundRowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === pid) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex >= 0) {
      const rowNum = foundRowIndex + 1;
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`PlayerGoals!A${rowNum}:C${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[pid, goalJson, now]],
          }),
        }
      );
    } else if (packed) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('PlayerGoals!A:C')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[pid, goalJson, now]],
          }),
        }
      );
    }
  } else {
    const idx = memoryStore.playerGoals.findIndex((r) => String(r.playerId) === pid);
    if (nextGoals.length) {
      const rec = { playerId: pid, goal: primaryGoal, goals: nextGoals, updatedAt: now };
      if (idx >= 0) memoryStore.playerGoals[idx] = rec;
      else memoryStore.playerGoals.push(rec);
    } else if (idx >= 0) {
      memoryStore.playerGoals.splice(idx, 1);
    }
  }

  return {
    playerId: pid,
    updatedAt: now,
    goal: primaryGoal,
    goals: nextGoals,
  };
}

export async function loadAllPlayerGoalsMap() {
  const map = new Map();
  const token = await getServiceAccessToken();
  if (token) {
    await ensureSheetsBootstrapped(token);
    const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:C')}`);
    const rows = parseSheetRows(res.values || []);
    rows.forEach((r) => {
      const pid = String(r.playerId || '');
      if (!pid) return;
      const goals = unpackStoredGoals(safeJson(r.goalJson, null), pid);
      if (goals[0]) map.set(pid, goals[0]);
    });
    return map;
  }
  (memoryStore.playerGoals || []).forEach((r) => {
    const pid = String(r.playerId || '');
    if (!pid) return;
    const goals = unpackStoredGoals(r.goals || r.goal, pid);
    if (goals[0]) map.set(pid, goals[0]);
  });
  return map;
}

export async function loadClubStrats({ mapFilter = '' } = {}) {
  const token = await getServiceAccessToken();
  if (token) {
    return loadClubStratsFromSheet(token, mapFilter);
  }
  const wantedMap = mapFilter && String(mapFilter).trim().toLowerCase() !== 'all'
    ? normalizeClubStratSlug(mapFilter)
    : '';
  const all = (Array.isArray(memoryStore.lobbyStrats) ? memoryStore.lobbyStrats : []).slice();
  const filtered = wantedMap ? all.filter((s) => s.slug === wantedMap) : all;
  filtered.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());
  return filtered.slice(0, CLUB_STRAT_MAX_RECORDS);
}

export async function saveClubStrat(input, authorMeta = {}, locale = 'fa') {
  const token = await getServiceAccessToken();
  if (token) {
    return saveClubStratToSheet(token, input, authorMeta, locale);
  }
  const current = Array.isArray(memoryStore.lobbyStrats) ? memoryStore.lobbyStrats : [];
  const candidateId = clean(input?.id, 80).replace(/[^a-zA-Z0-9_-]/g, '');
  const existingRecord = candidateId ? current.find((s) => String(s.id) === candidateId) || null : null;
  const savedRecord = normalizeClubStratPayload(input, authorMeta, { existingRecord, locale });
  const nextList = [savedRecord, ...current.filter((s) => String(s.id) !== savedRecord.id)]
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime())
    .slice(0, CLUB_STRAT_MAX_RECORDS);
  memoryStore.lobbyStrats = nextList;
  return { strat: savedRecord, strats: nextList };
}

export async function deleteClubStrat(stratId) {
  const token = await getServiceAccessToken();
  if (token) {
    return deleteClubStratFromSheet(token, stratId);
  }
  const targetId = clean(stratId, 80);
  const current = Array.isArray(memoryStore.lobbyStrats) ? memoryStore.lobbyStrats : [];
  if (!targetId) {
    return { deleted: false, id: '', strats: current.slice() };
  }
  const filtered = current.filter((s) => String(s.id) !== targetId);
  const deleted = filtered.length !== current.length;
  memoryStore.lobbyStrats = filtered;
  return { deleted, id: targetId, strats: filtered.slice() };
}
