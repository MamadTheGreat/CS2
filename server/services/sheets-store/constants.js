/* Sheets Store — Constants, Tab Schema & Primitive Coercion Helpers */
import crypto from 'crypto';

export const SHEET_TABS = {
  players: 'Players',
  teams: 'Teams',
  maps: 'Maps',
  categories: 'Categories',
  matches: 'Matches',
  rounds: 'Rounds',
  lobby: 'Lobby',
  medals: 'Medals',
  playerAccounts: 'PlayerAccounts',
  personalSummaries: 'PersonalSummaries',
  playerGoals: 'PlayerGoals',
  demoArchives: 'DemoArchives',
  lobbyStrats: 'LobbyStrats',
};

export const SHEET_HEADERS = {
  Players: ['id', 'name', 'teamId', 'image', 'createdAt'],
  Teams: ['id', 'name', 'tag', 'image', 'createdAt'],
  Maps: ['id', 'name', 'image', 'active', 'createdAt', 'bo3Active', 'bo5Active'],
  Categories: ['id', 'name', 'description', 'createdAt'],
  Matches: [
    'id',
    'date',
    'mapId',
    'mapName',
    'team1Id',
    'team1Name',
    'team2Id',
    'team2Name',
    'score1',
    'score2',
    'winnerId',
    'notes',
    'statsJson',
    'createdAt',
    'categoryId',
  ],
  Rounds: ['id', 'matchId', 'roundNo', 'winnerId', 'createdAt'],
  Lobby: ['id', 'stateJson', 'updatedAt'],
  Medals: ['id', 'medalKey', 'scope', 'playerId', 'refId', 'refLabel', 'refDate', 'awardedAt', 'valueLabel'],
  PlayerAccounts: ['playerId', 'username', 'passwordHash', 'updatedAt', 'mustChangePassword', 'linkedEmail', 'linkedAt', 'inviteTokenHash', 'inviteExpiresAt'],
  PersonalSummaries: ['playerId', 'enabled', 'summaryJson', 'updatedAt'],
  PlayerGoals: ['playerId', 'goalJson', 'updatedAt'],
  DemoArchives: [
    'id',
    'folderName',
    'folderId',
    'matchFileId',
    'matchFileName',
    'rawFileId',
    'rawFileName',
    'reportFileId',
    'siteMatchId',
    'mapName',
    'scoreSummary',
    'createdAt',
    'replayFileId',
    'replayFileName',
    'replayBytes',
  ],
  LobbyStrats: [
    'id',
    'mapSlug',
    'side',
    'title',
    'stratJson',
    'authorPlayerId',
    'authorName',
    'createdAt',
    'updatedAt',
  ],
};

export const DEFAULT_TEAMS = [
  { id: 'team-fartang', name: 'فرتنگ / Fartang', tag: 'Fartang', image: '' },
  { id: 'team-bahare', name: 'بهاره / Bahare', tag: 'Bahare', image: '' },
];

export const DEFAULT_MAPS = [
  ['map-dust-ii', 'Dust II'],
  ['map-mirage', 'Mirage'],
  ['map-train', 'Train'],
  ['map-nuke', 'Nuke'],
  ['map-overpass', 'Overpass'],
  ['map-inferno', 'Inferno'],
  ['map-ancient', 'Ancient'],
  ['map-cache', 'Cache'],
  ['map-anubis', 'Anubis'],
].map(([id, name]) => ({
  id,
  name,
  image: id === 'map-cache' ? '/assets/aistudio/images_6c288211.jpeg' : '',
  active: true,
  bo3Active: true,
  bo5Active: true,
}));

export const BO3_MAP_NAMES = ['Mirage', 'Dust II', 'Inferno', 'Anubis', 'Nuke', 'Ancient', 'Cache'];

export function uid() {
  return crypto.randomUUID();
}

export function clean(value, max) {
  return String(value ?? '').trim().replace(/[<>]/g, '').slice(0, max);
}

export function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

export function mvpVal(val) {
  return val === true ? 1 : num(val);
}

export function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function scoreForMatchServer(stat) {
  const kills = num(stat?.kills);
  const deaths = num(stat?.deaths);
  const kd = deaths ? kills / deaths : kills;
  const hsPct = Math.min(100, num(stat?.hs));
  const assists = num(stat?.assists);
  const damage = num(stat?.damage);
  const adr = num(stat?.adr);
  const ud = num(stat?.ud);
  const mvp = mvpVal(stat?.mvp);
  const score =
    Math.min(kd / 2, 1) * 3 +
    Math.min(damage / 3000, 1) * 2.2 +
    Math.min(mvp / 5, 1) * 1.5 +
    Math.min(adr / 150, 1) * 1.2 +
    Math.min(assists / 10, 1) * 0.8 +
    Math.min(ud / 350, 1) * 0.8 +
    (hsPct / 100) * 0.5;
  return Math.round(score * 10) / 10;
}


export const BAYES_PRIOR_OVERALL_GAMES = 3;
export const BAYES_PRIOR_WEEKLY_GAMES = 1.5;

export function computeDynamicBayesPrior(totalClubMatches) {
  const count = Math.max(0, Math.floor(Number(totalClubMatches) || 0));
  if (count <= 0) return 0;
  return Math.round(Math.max(1, Math.min(5, count * 0.25)) * 2) / 2;
}

export function bayesianShrink(valueSum, games, baselineAvg, priorGames = BAYES_PRIOR_OVERALL_GAMES) {
  const n = Math.max(0, Number(games) || 0);
  const m = Math.max(0, Number(priorGames) || 0);
  if (n <= 0) return 0;
  const base = Number.isFinite(Number(baselineAvg)) ? Number(baselineAvg) : 0;
  if (m <= 0) return (Number(valueSum) || 0) / n;
  return ((Number(valueSum) || 0) + m * base) / (n + m);
}

export function bayesianRatio(numSum, denSum, games, baselineNumPerGame, baselineDenPerGame, priorGames = BAYES_PRIOR_OVERALL_GAMES) {
  const n = Math.max(0, Number(games) || 0);
  const m = Math.max(0, Number(priorGames) || 0);
  if (n <= 0) return 0;
  const adjNum = (Number(numSum) || 0) + m * Math.max(0, Number(baselineNumPerGame) || 0);
  const adjDen = (Number(denSum) || 0) + m * Math.max(0, Number(baselineDenPerGame) || 0);
  return adjDen > 0 ? adjNum / adjDen : adjNum;
}

export function safeJson(str, fallback) {
  try {
    return JSON.parse(str || '');
  } catch {
    return fallback;
  }
}
