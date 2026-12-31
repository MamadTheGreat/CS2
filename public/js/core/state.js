/* CS2 Coach Workspace Reactive In-Memory State Store (v2.0)
 * Holds active session, quota, BYOK metadata, matches, filters, goals, and chat strictly in RAM.
 * Guarantees full purge on logout or player account switch with zero tokens/keys in browser storage.
 */
import { onByokError, onQuotaMeta } from './api.js';

const LEGACY_SESSION_KEYS = ['cs2_player_session_v1', 'cs2_drive_token_v1', 'cs2_byok_key_v1'];

function scrubLegacySensitiveStorage() {
  try {
    if (typeof localStorage !== 'undefined') {
      for (const k of LEGACY_SESSION_KEYS) localStorage.removeItem(k);
    }
  } catch {}
  try {
    if (typeof sessionStorage !== 'undefined') {
      for (const k of LEGACY_SESSION_KEYS) sessionStorage.removeItem(k);
    }
  } catch {}
}

function createInitialSession() {
  return {
    token: '',
    player: null,
    remember: false,
    authType: 'lobby',
    role: 'guest',
    isLobbyMember: false,
    mustChangePassword: false,
    user: null,
  };
}

function createInitialByok() {
  return {
    enabled: false,
    maskedKey: '',
    updatedAt: '',
    lastTestedAt: '',
    lastTestOk: false,
    lastErrorCode: '',
    lastErrorAt: '',
    busy: '',
    msg: '',
    tone: '',
  };
}

function createInitialFilters() {
  return {
    query: '',
    mapId: '',
    mode: '',
    result: '',
    sortBy: 'date_desc',
  };
}

function createInitialGoals() {
  return {
    active: null,
    items: [],
    history: [],
    loading: false,
    lastEvaluated: null,
  };
}

function createInitialTodos() {
  return {
    items: [],
    loading: false,
  };
}

function createInitialLineups() {
  return {
    items: [],
    loading: false,
  };
}

function createInitialStrats() {
  return {
    items: [],
    loading: false,
  };
}

function createInitialChat() {
  return {
    open: false,
    messages: [],
    context: null,
    radarFocus: null,
    coachSceneContext: null,
    responseStyle: 'balanced',
    busy: false,
    error: '',
    errorCode: '',
    byokRecovery: null,
  };
}

function createInitialPersonalSummary() {
  return {
    enabled: false,
    updatedAt: '',
    summary: null,
  };
}

function createInitialLobby() {
  return {
    loaded: false,
    loading: false,
    data: null,
  };
}

function createInitialSteamProfile() {
  return {
    loading: false,
    steamId64: '',
    profile: null,
    error: '',
    fetchedAt: 0,
  };
}

function createInitialUserVault() {
  return {
    steamId64: '',
    personalDriveFolderId: '',
    personalDriveFolderName: '',
    clubFolderConflict: false,
    hasPersonalAiKey: false,
    updatedAt: '',
    storage: '',
  };
}

const store = {
  session: createInitialSession(),
  quota: null,
  byok: createInitialByok(),
  byokRecovery: null,
  steamProfile: createInitialSteamProfile(),
  userVault: createInitialUserVault(),
  matches: [],
  clubMatches: [],
  personalSummary: createInitialPersonalSummary(),
  filters: createInitialFilters(),
  goals: createInitialGoals(),
  todos: createInitialTodos(),
  lineups: createInitialLineups(),
  strats: createInitialStrats(),
  lobby: createInitialLobby(),
  chat: createInitialChat(),
  ui: {
    authReady: false,
    workspaceMode: 'personal',
    adminActive: false,
  },
};

const listeners = new Set();

function emitChange(changedKeys) {
  const keys = Array.isArray(changedKeys) ? changedKeys : [changedKeys];
  const snapshot = getState();
  for (const entry of listeners) {
    if (entry.filter && !keys.some((k) => entry.filter.has(k))) continue;
    try {
      entry.fn(snapshot, keys);
    } catch (err) {
      console.warn('CS2State subscriber error:', err);
    }
  }
}

export function getState() {
  return {
    session: store.session,
    quota: store.quota,
    byok: store.byok,
    byokRecovery: store.byokRecovery,
    steamProfile: store.steamProfile,
    userVault: store.userVault,
    matches: store.matches,
    clubMatches: store.clubMatches,
    personalSummary: store.personalSummary,
    filters: store.filters,
    goals: store.goals,
    todos: store.todos,
    lineups: store.lineups,
    strats: store.strats,
    lobby: store.lobby,
    chat: store.chat,
    ui: store.ui,
  };
}

export function select(slice) {
  return slice && Object.prototype.hasOwnProperty.call(store, slice) ? store[slice] : undefined;
}

export function subscribe(fn, filterKeys = null) {
  if (typeof fn !== 'function') return () => {};
  const entry = {
    fn,
    filter: Array.isArray(filterKeys) && filterKeys.length ? new Set(filterKeys) : null,
  };
  listeners.add(entry);
  return () => listeners.delete(entry);
}

export function setSession(nextSession) {
  scrubLegacySensitiveStorage();
  const prevPid = String(store.session?.player?.id || '');
  const hasSession = Boolean(nextSession && (nextSession.token || nextSession.player));

  if (!hasSession) {
    store.session = createInitialSession();
    if (prevPid) {
      resetPersonalData();
    } else {
      store.byok = createInitialByok();
      store.byokRecovery = null;
      store.steamProfile = createInitialSteamProfile();
      store.userVault = createInitialUserVault();
      store.quota = null;
    }
    emitChange(['session', 'quota', 'byok', 'byokRecovery', 'steamProfile', 'userVault', 'matches', 'goals', 'todos', 'lineups', 'strats', 'chat']);
    return store.session;
  }

  const inferredRole = String(
    nextSession.role || nextSession.player?.role || (nextSession.player ? 'community_member' : 'guest')
  );
  const isPublic = inferredRole === 'public_user';
  const nextPid = String(nextSession.player?.id || '');

  if (prevPid && nextPid && prevPid !== nextPid) {
    resetPersonalData({ silent: true });
  }

  store.session = {
    token: String(nextSession.token || ''),
    player: nextSession.player || null,
    remember: Boolean(nextSession.remember),
    authType: String(nextSession.authType || nextSession.player?.authType || 'lobby'),
    role: inferredRole,
    isLobbyMember:
      nextSession.isLobbyMember !== undefined
        ? Boolean(nextSession.isLobbyMember)
        : nextSession.player?.isLobbyMember !== undefined
          ? Boolean(nextSession.player.isLobbyMember)
          : !isPublic,
    mustChangePassword: Boolean(nextSession.player?.mustChangePassword),
    user: nextSession.user || null,
  };

  if (nextSession.quota !== undefined) {
    store.quota = nextSession.quota || null;
  }
  if (nextSession.byok !== undefined) {
    setByokState(nextSession.byok, {}, { silent: true });
  }
  if (nextSession.vault !== undefined) {
    setUserVault(nextSession.vault, { silent: true });
  }

  emitChange(['session', 'quota', 'byok', 'userVault']);
  return store.session;
}

export function resetPersonalData({ silent = false } = {}) {
  store.quota = null;
  store.byok = createInitialByok();
  store.byokRecovery = null;
  store.steamProfile = createInitialSteamProfile();
  store.userVault = createInitialUserVault();
  store.matches = [];
  store.clubMatches = [];
  store.personalSummary = createInitialPersonalSummary();
  store.filters = createInitialFilters();
  store.goals = createInitialGoals();
  store.todos = createInitialTodos();
  store.lineups = createInitialLineups();
  store.strats = createInitialStrats();
  store.chat = createInitialChat();
  if (!silent) {
    emitChange(['quota', 'byok', 'byokRecovery', 'steamProfile', 'userVault', 'matches', 'clubMatches', 'personalSummary', 'filters', 'goals', 'todos', 'lineups', 'strats', 'chat']);
  }
}

export function resetAll() {
  scrubLegacySensitiveStorage();
  store.session = createInitialSession();
  store.ui.adminActive = false;
  resetPersonalData({ silent: true });
  emitChange([
    'session',
    'quota',
    'byok',
    'byokRecovery',
    'steamProfile',
    'matches',
    'clubMatches',
    'personalSummary',
    'filters',
    'goals',
    'todos',
    'lineups',
    'strats',
    'chat',
    'ui',
  ]);
}

function sameQuotaSnapshot(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.dateUtc !== b.dateUtc ||
    a.resetAtUtc !== b.resetAtUtc ||
    Boolean(a.byokEnabled) !== Boolean(b.byokEnabled) ||
    String(a.byokMaskedLast4 || '') !== String(b.byokMaskedLast4 || '') ||
    Boolean(a.adminBypass) !== Boolean(b.adminBypass) ||
    Number(a.bonusDemoParses ?? 0) !== Number(b.bonusDemoParses ?? 0)
  ) {
    return false;
  }
  const buckets = ['aiChats', 'aiAnalyses', 'demoParses'];
  for (const k of buckets) {
    if (
      Number(a.used?.[k] ?? -1) !== Number(b.used?.[k] ?? -1) ||
      Number(a.limits?.[k] ?? -1) !== Number(b.limits?.[k] ?? -1) ||
      Number(a.remaining?.[k] ?? -1) !== Number(b.remaining?.[k] ?? -1)
    ) {
      return false;
    }
  }
  return true;
}

export function setQuota(nextQuota) {
  if (nextQuota !== null && typeof nextQuota !== 'object') return store.quota;
  const candidate = nextQuota ? { ...nextQuota } : null;
  if (sameQuotaSnapshot(store.quota, candidate)) {
    return store.quota;
  }
  store.quota = candidate;
  emitChange(['quota']);
  return store.quota;
}

export function setByokState(byok, extra = {}, { silent = false } = {}) {
  if (byok && typeof byok === 'object') {
    store.byok = {
      ...store.byok,
      enabled: Boolean(byok.enabled),
      maskedKey: String(byok.maskedKey || ''),
      updatedAt: String(byok.updatedAt || ''),
      lastTestedAt: String(byok.lastTestedAt || ''),
      lastTestOk: Boolean(byok.lastTestOk),
      lastErrorCode: String(byok.lastErrorCode || ''),
      lastErrorAt: String(byok.lastErrorAt || ''),
      ...extra,
    };
  } else {
    store.byok = { ...store.byok, ...extra };
  }
  if (!silent) emitChange(['byok']);
  return store.byok;
}

export function setByokRecovery(payload) {
  store.byokRecovery = payload ? { ...payload } : null;
  emitChange(['byokRecovery']);
  return store.byokRecovery;
}

export function setSteamProfile(patch) {
  store.steamProfile = {
    ...store.steamProfile,
    ...(patch || {}),
  };
  emitChange(['steamProfile']);
  return store.steamProfile;
}

export function setUserVault(vault, { silent = false } = {}) {
  if (!vault || typeof vault !== 'object') {
    store.userVault = createInitialUserVault();
  } else {
    store.userVault = {
      steamId64: String(vault.steamId64 || '').trim(),
      personalDriveFolderId: String(vault.personalDriveFolderId || '').trim(),
      personalDriveFolderName: String(vault.personalDriveFolderName || '').trim(),
      clubFolderConflict: Boolean(vault.clubFolderConflict),
      hasPersonalAiKey: Boolean(vault.hasPersonalAiKey),
      updatedAt: String(vault.updatedAt || ''),
      storage: String(vault.storage || ''),
    };
  }
  if (!silent) emitChange(['userVault']);
  return store.userVault;
}

export function setMatches(list) {
  store.matches = Array.isArray(list) ? list.filter((m) => m && !m.isClubMatch) : [];
  emitChange(['matches']);
  return store.matches;
}

export function setClubMatches(list) {
  const s = store.session;
  const allowClub = Boolean(
    s?.token &&
      s?.player &&
      s.isLobbyMember &&
      s.role !== 'public_user' &&
      !String(s.player?.id || '').startsWith('fb_')
  );
  store.clubMatches = allowClub && Array.isArray(list)
    ? list.filter((m) => m && m.id).map((m) => ({ ...m, isClubMatch: true }))
    : [];
  emitChange(['clubMatches']);
  return store.clubMatches;
}

export function getMergedMatches(snapshot = null) {
  const src = snapshot && typeof snapshot === 'object' ? snapshot : store;
  const personal = Array.isArray(src.matches) ? src.matches.filter((m) => m && !m.isClubMatch) : [];
  const s = src.session || store.session;
  const allowClub = Boolean(
    s?.token &&
      s?.player &&
      s.isLobbyMember &&
      s.role !== 'public_user' &&
      !String(s.player?.id || '').startsWith('fb_')
  );
  const club = allowClub && Array.isArray(src.clubMatches) ? src.clubMatches : [];
  if (!club.length) return personal;

  const seen = new Set(personal.map((m) => String(m.id || '')));
  const merged = personal.slice();
  for (const cm of club) {
    const id = String(cm?.id || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(cm);
  }
  const dayKey = (m) => {
    const raw = String(m?.date || '').trim();
    const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    if (iso) return iso[1];
    const fallback = new Date(m?.date || m?.createdAt || m?.uploadedAt || m?.updatedAt || 0);
    return Number.isNaN(fallback.getTime()) ? '' : fallback.toISOString().slice(0, 10);
  };
  const uploadMs = (m) => new Date(m?.createdAt || m?.uploadedAt || m?.updatedAt || m?.date || 0).getTime() || 0;
  merged.sort((a, b) => {
    const da = dayKey(a);
    const db = dayKey(b);
    if (db !== da) return db.localeCompare(da);
    const diff = uploadMs(b) - uploadMs(a);
    if (diff !== 0) return diff;
    return String(b?.id || '').localeCompare(String(a?.id || ''));
  });
  return merged;
}

export function upsertMatch(record) {
  if (!record || !record.id || record.isClubMatch) return store.matches;
  const idStr = String(record.id);
  store.matches = [record, ...store.matches.filter((m) => String(m.id) !== idStr)];
  emitChange(['matches']);
  return store.matches;
}

export function removeMatch(matchId) {
  const idStr = String(matchId || '');
  if (!idStr) return store.matches;
  store.matches = store.matches.filter((m) => String(m.id) !== idStr);
  emitChange(['matches']);
  return store.matches;
}

export function setPersonalSummary(patch) {
  store.personalSummary = {
    ...store.personalSummary,
    ...(patch || {}),
  };
  emitChange(['personalSummary']);
  return store.personalSummary;
}

export function setFilters(patch) {
  store.filters = {
    ...store.filters,
    ...(patch || {}),
  };
  emitChange(['filters']);
  return store.filters;
}

export function resetFilters() {
  store.filters = createInitialFilters();
  emitChange(['filters']);
  return store.filters;
}

export function setActiveGoal(goal) {
  const next = goal ? { ...goal } : null;
  store.goals = {
    ...store.goals,
    active: next,
    items: next ? [next] : [],
  };
  emitChange(['goals']);
  return store.goals;
}

export function setActiveGoals(goals = [], history = undefined) {
  const list = Array.isArray(goals)
    ? goals.filter((g) => g && g.text).map((g) => ({ ...g }))
    : [];
  const nextHistory = history !== undefined
    ? (Array.isArray(history) ? history.filter((h) => h && h.text).map((h) => ({ ...h })) : [])
    : (Array.isArray(store.goals?.history) ? store.goals.history : []);
  store.goals = {
    ...store.goals,
    items: list,
    active: list[0] || null,
    history: nextHistory,
  };
  emitChange(['goals']);
  return store.goals;
}

export function setGoalHistory(history = []) {
  const list = Array.isArray(history)
    ? history.filter((h) => h && h.text).map((h) => ({ ...h }))
    : [];
  store.goals = {
    ...store.goals,
    history: list.slice(0, 100),
  };
  emitChange(['goals']);
  return store.goals;
}

export function appendGoalHistory(entry) {
  if (!entry || !entry.text) return store.goals;
  const current = Array.isArray(store.goals?.history) ? store.goals.history : [];
  const entryId = String(entry.id || '').trim();
  const deduped = current.filter((h) => {
    if (entryId && h.id && String(h.id) === entryId) return false;
    return true;
  });
  store.goals = {
    ...store.goals,
    history: [{ ...entry }, ...deduped].slice(0, 100),
  };
  emitChange(['goals']);
  return store.goals;
}

export function setGoalsLoading(loading) {
  store.goals = {
    ...store.goals,
    loading: Boolean(loading),
  };
  emitChange(['goals']);
  return store.goals;
}

export function setLastEvaluatedGoal(evalResult) {
  store.goals = {
    ...store.goals,
    lastEvaluated: evalResult ? { ...evalResult } : null,
  };
  emitChange(['goals']);
  return store.goals;
}

export function setTodos(items = []) {
  const list = Array.isArray(items)
    ? items.filter((item) => item && item.text).map((item) => ({ ...item }))
    : [];
  store.todos = {
    ...store.todos,
    items: list,
  };
  emitChange(['todos']);
  return store.todos;
}

export function setTodosLoading(loading) {
  store.todos = {
    ...store.todos,
    loading: Boolean(loading),
  };
  emitChange(['todos']);
  return store.todos;
}

export function upsertTodoItem(item) {
  if (!item || !item.id || !item.text) return store.todos;
  const idStr = String(item.id);
  store.todos = {
    ...store.todos,
    items: [{ ...item }, ...store.todos.items.filter((t) => String(t.id) !== idStr)],
  };
  emitChange(['todos']);
  return store.todos;
}

export function removeTodoItem(todoId) {
  const idStr = String(todoId || '');
  if (!idStr) return store.todos;
  store.todos = {
    ...store.todos,
    items: store.todos.items.filter((t) => String(t.id) !== idStr),
  };
  emitChange(['todos']);
  return store.todos;
}

export function setPersonalLineups(items = []) {
  const list = Array.isArray(items)
    ? items.filter((item) => item && typeof item === 'object' && item.id).map((item) => ({ ...item }))
    : [];
  store.lineups = {
    ...store.lineups,
    items: list,
  };
  emitChange(['lineups']);
  return store.lineups;
}

export function setPersonalStrats(items = []) {
  const list = Array.isArray(items)
    ? items.filter((item) => item && typeof item === 'object' && item.id).map((item) => ({ ...item }))
    : [];
  store.strats = {
    ...store.strats,
    items: list,
  };
  emitChange(['strats']);
  return store.strats;
}

export function setLobbyData(data, { loading = false, loaded = true } = {}) {
  store.lobby = {
    loaded: Boolean(loaded && data),
    loading: Boolean(loading),
    data: data || null,
  };
  emitChange(['lobby']);
  return store.lobby;
}

export function setChatState(patch) {
  store.chat = {
    ...store.chat,
    ...(patch || {}),
  };
  emitChange(['chat']);
  return store.chat;
}

export function setAuthReady(ready) {
  store.ui = { ...store.ui, authReady: Boolean(ready) };
  emitChange(['ui']);
  return store.ui;
}

export function setWorkspaceMode(mode) {
  store.ui = { ...store.ui, workspaceMode: mode === 'public' ? 'public' : 'personal' };
  emitChange(['ui']);
  return store.ui;
}

export function setAdminActive(active) {
  store.ui = { ...store.ui, adminActive: Boolean(active) };
  emitChange(['ui']);
  return store.ui;
}

onQuotaMeta((quota) => {
  setQuota(quota);
});

onByokError((payload) => {
  setByokRecovery(payload);
  setChatState({
    error: payload.message || '',
    errorCode: payload.code || '',
    byokRecovery: payload.byokRecovery || null,
  });
});

scrubLegacySensitiveStorage();
