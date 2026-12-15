import express from 'express';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
const SPREADSHEET_ID =
  process.env.GOOGLE_SPREADSHEET_ID || '10vcytT5HBxjuqau3Um5BGbWct0_Ax6ad4o5xIjgS5y0';
const DRIVE_FOLDER_ID =
  process.env.GOOGLE_DRIVE_FOLDER_ID || '1hEQqp3EO7ml3u0P2-S4WM1YG3aKbP8Ny';

const SHEETS_BASE = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}`;
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SERVICE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
].join(' ');

const SHEET_TABS = {
  players: 'Players',
  teams: 'Teams',
  maps: 'Maps',
  categories: 'Categories',
  matches: 'Matches',
  rounds: 'Rounds',
  lobby: 'Lobby',
  medals: 'Medals',
  playerAccounts: 'PlayerAccounts',
};

const SHEET_HEADERS = {
  Players: ['id', 'name', 'teamId', 'image', 'createdAt'],
  Teams: ['id', 'name', 'tag', 'image', 'createdAt'],
  Maps: ['id', 'name', 'image', 'active', 'createdAt'],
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
  PlayerAccounts: ['playerId', 'username', 'passwordHash', 'updatedAt'],
};

const DEFAULT_TEAMS = [
  { id: 'team-fartang', name: 'فرتنگ / Fartang', tag: 'Fartang', image: '' },
  { id: 'team-bahare', name: 'بهاره / Bahare', tag: 'Bahare', image: '' },
];

const DEFAULT_MAPS = [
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
}));

const BO3_MAP_NAMES = ['Mirage', 'Dust II', 'Inferno', 'Anubis', 'Nuke', 'Ancient', 'Cache'];

function uid() {
  return crypto.randomUUID();
}

function clean(value, max) {
  return String(value ?? '').trim().replace(/[<>]/g, '').slice(0, max);
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function mvpVal(val) {
  return val === true ? 1 : num(val);
}

function scoreForMatchServer(stat) {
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

function computeMatchMedalRecords(match, existingMedals = []) {
  if (!match || !match.id) return [];
  const stats = (Array.isArray(match.stats) ? match.stats : [])
    .filter((s) => s && s.playerId)
    .map((s) => {
      const kills = num(s.kills);
      const deaths = num(s.deaths);
      const hsVal = Math.min(100, num(s.hs));
      const ud = num(s.ud);
      const ef = num(s.ef);
      return {
        playerId: String(s.playerId),
        kills,
        deaths,
        assists: num(s.assists),
        hsVal,
        damage: num(s.damage),
        adr: num(s.adr),
        ud,
        ef,
        utilTotal: ud + ef,
        mvp: mvpVal(s.mvp),
        score: scoreForMatchServer(s),
      };
    });
  if (!stats.length) return [];

  const existingById = new Map(existingMedals.map((m) => [String(m.id), m]));
  const now = new Date().toISOString();
  const refLabel = `${clean(match.mapName, 60) || 'Match'} (${num(match.score1)}:${num(match.score2)})`;
  const refDate = String(match.date || now);
  const mkRecord = (medalKey, row, valueLabel) => {
    const id = `match:${match.id}:${medalKey}`;
    const prev = existingById.get(id);
    const awardedAt = prev && String(prev.playerId) === String(row.playerId) && prev.awardedAt ? prev.awardedAt : now;
    return {
      id,
      medalKey,
      scope: 'match',
      playerId: String(row.playerId),
      refId: String(match.id),
      refLabel,
      refDate,
      awardedAt,
      valueLabel,
    };
  };

  const records = [];
  const mvpWinner = [...stats].sort(
    (a, b) =>
      b.score - a.score ||
      b.mvp - a.mvp ||
      b.kills - a.kills ||
      b.adr - a.adr ||
      b.damage - a.damage ||
      a.deaths - b.deaths ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (mvpWinner && mvpWinner.score > 0) {
    records.push(mkRecord('match_mvp', mvpWinner, `${mvpWinner.score.toFixed(1)}/10`));
  }

  const hsWinner = [...stats].sort(
    (a, b) =>
      b.hsVal - a.hsVal ||
      b.kills - a.kills ||
      b.score - a.score ||
      a.deaths - b.deaths ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (hsWinner && hsWinner.hsVal > 0) {
    records.push(mkRecord('match_headshot_ace', hsWinner, `${Math.round(hsWinner.hsVal)}% HS`));
  }

  const utilWinner = [...stats].sort(
    (a, b) =>
      b.utilTotal - a.utilTotal ||
      b.ud - a.ud ||
      b.ef - a.ef ||
      b.assists - a.assists ||
      b.score - a.score ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (utilWinner && utilWinner.utilTotal > 0) {
    records.push(mkRecord('utility_impact', utilWinner, `${utilWinner.utilTotal} (UD ${utilWinner.ud} + EF ${utilWinner.ef})`));
  }

  return records;
}

function aggregateWeeklyStats(matches, teamFilter = '') {
  const byPlayer = new Map();
  matches.forEach((m) => {
    const stats = Array.isArray(m.stats) ? m.stats : [];
    stats.forEach((s) => {
      if (!s || !s.playerId) return;
      if (teamFilter && String(s.teamId || '') !== String(teamFilter)) return;
      const pid = String(s.playerId);
      const cur = byPlayer.get(pid) || {
        playerId: pid,
        games: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        ef: 0,
        ud: 0,
        ratingSum: 0,
      };
      cur.games += 1;
      cur.kills += num(s.kills);
      cur.deaths += num(s.deaths);
      cur.assists += num(s.assists);
      cur.ef += num(s.ef);
      cur.ud += num(s.ud);
      cur.ratingSum += scoreForMatchServer(s);
      byPlayer.set(pid, cur);
    });
  });
  return Array.from(byPlayer.values()).map((a) => ({
    ...a,
    avgScoreRaw: a.games > 0 ? a.ratingSum / a.games : 0,
    kdRaw: a.deaths > 0 ? a.kills / a.deaths : a.kills,
  }));
}

function computeWeeklyMedalRecords(category, weekMatches, existingMedals = []) {
  if (!category || !category.id || !Array.isArray(weekMatches) || !weekMatches.length) return [];
  const existingById = new Map(existingMedals.map((m) => [String(m.id), m]));
  const now = new Date().toISOString();
  const latestMatchDate = weekMatches
    .map((m) => m.date)
    .filter(Boolean)
    .sort()
    .slice(-1)[0];
  const refDate = String(latestMatchDate || category.createdAt || now);
  const refLabel = clean(category.name, 80) || String(category.id);

  const mkRecord = (medalKey, row, valueLabel) => {
    const id = `weekly:${category.id}:${medalKey}`;
    const prev = existingById.get(id);
    const awardedAt = prev && String(prev.playerId) === String(row.playerId) && prev.awardedAt ? prev.awardedAt : now;
    return {
      id,
      medalKey,
      scope: 'weekly',
      playerId: String(row.playerId),
      refId: String(category.id),
      refLabel,
      refDate,
      awardedAt,
      valueLabel,
    };
  };

  const sortByAvg = (list) =>
    [...list].sort(
      (a, b) =>
        b.avgScoreRaw - a.avgScoreRaw ||
        b.games - a.games ||
        b.kdRaw - a.kdRaw ||
        b.kills - a.kills ||
        a.playerId.localeCompare(b.playerId)
    )[0];

  const records = [];
  const fartangWinner = sortByAvg(aggregateWeeklyStats(weekMatches, 'team-fartang'));
  if (fartangWinner && fartangWinner.avgScoreRaw > 0) {
    records.push(
      mkRecord('fartang_weekly_mvp', fartangWinner, `${fartangWinner.avgScoreRaw.toFixed(1)}/10 (${fartangWinner.games} بازی)`)
    );
  }

  const baharehWinner = sortByAvg(aggregateWeeklyStats(weekMatches, 'team-bahare'));
  if (baharehWinner && baharehWinner.avgScoreRaw > 0) {
    records.push(
      mkRecord('bahare_weekly_mvp', baharehWinner, `${baharehWinner.avgScoreRaw.toFixed(1)}/10 (${baharehWinner.games} بازی)`)
    );
  }

  const allAgg = aggregateWeeklyStats(weekMatches, '');
  const kdWinner = [...allAgg].sort(
    (a, b) =>
      b.kdRaw - a.kdRaw ||
      b.kills - a.kills ||
      b.avgScoreRaw - a.avgScoreRaw ||
      b.games - a.games ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (kdWinner && kdWinner.kills > 0) {
    records.push(mkRecord('kd_specialist', kdWinner, `K/D ${kdWinner.kdRaw.toFixed(2)} (${kdWinner.kills}/${kdWinner.deaths})`));
  }

  const assistWinner = [...allAgg].sort(
    (a, b) =>
      b.assists - a.assists ||
      b.ef + b.ud - (a.ef + a.ud) ||
      b.avgScoreRaw - a.avgScoreRaw ||
      b.games - a.games ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (assistWinner && assistWinner.assists > 0) {
    records.push(mkRecord('assist_leader', assistWinner, `${assistWinner.assists} اسیست`));
  }

  return records;
}

function upsertMedalsScope(existingMedals, scope, refId, nextRecords) {
  const filtered = (Array.isArray(existingMedals) ? existingMedals : []).filter(
    (m) => !(String(m.scope) === String(scope) && String(m.refId) === String(refId))
  );
  return [...filtered, ...nextRecords];
}

function safeJson(str, fallback) {
  try {
    return JSON.parse(str || '');
  } catch {
    return fallback;
  }
}

function createError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function requireAdmin(pin) {
  if (!pin || String(pin) !== ADMIN_PIN) {
    throw createError('کد ادمین صحیح نیست.', 401);
  }
}

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const PLAYER_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const authRateBuckets = new Map();

function checkAuthRateLimit(req) {
  const key = String(req.headers['x-forwarded-for'] || req.ip || 'anon').split(',')[0].trim();
  const now = Date.now();
  const prev = (authRateBuckets.get(key) || []).filter((ts) => now - ts < 60_000);
  if (prev.length >= 20) {
    throw createError('تعداد تلاش‌های ورود بیش از حد مجاز است؛ چند لحظه بعد دوباره تلاش کنید.', 429);
  }
  prev.push(now);
  authRateBuckets.set(key, prev);
}

function normalizeUsername(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

function canonicalUsername(value) {
  return normalizeUsername(value)
    .replace(/\u064a/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .toLowerCase();
}

function validateUsernameFormat(username) {
  if (!username || username.length < 2 || username.length > 40 || !/^[\p{L}\p{N}._\-\s]{2,40}$/u.test(username)) {
    throw createError('نام کاربری باید بین ۲ تا ۴۰ کاراکتر (حروف فارسی یا انگلیسی، عدد، فاصله، نقطه، _ یا -) باشد.', 400);
  }
}

function hashPassword(password) {
  const pw = String(password ?? '');
  if (pw.length < 4 || pw.length > 128) {
    throw createError('رمز عبور بازیکن باید بین ۴ تا ۱۲۸ کاراکتر باشد.', 400);
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !String(storedHash).includes(':')) return false;
  const [salt, hashHex] = String(storedHash).split(':');
  if (!salt || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const derived = crypto.scryptSync(String(password), salt, expected.length);
    return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

function signPlayerToken(playerId) {
  const now = Date.now();
  const payload = base64Url(
    JSON.stringify({
      sub: String(playerId),
      iat: now,
      exp: now + PLAYER_TOKEN_TTL_MS,
    })
  );
  const sig = base64Url(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

function verifyPlayerToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sigB64] = token.split('.');
  if (!payloadB64 || !sigB64) return null;
  try {
    const expectedSig = base64Url(crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest());
    const a = Buffer.from(sigB64, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const raw = Buffer.from(payloadB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed?.sub || !parsed?.exp || Number(parsed.exp) <= Date.now()) return null;
    return String(parsed.sub);
  } catch {
    return null;
  }
}

function sanitizePlayersWithAccounts(rawPlayers, rawAccounts) {
  const accMap = new Map();
  (Array.isArray(rawAccounts) ? rawAccounts : []).forEach((acc) => {
    const pid = String(acc?.playerId || '');
    const username = normalizeUsername(acc?.username);
    const hasHash = Boolean(acc?.passwordHash);
    if (pid && username && hasHash) {
      accMap.set(pid, { username, hasAccount: true });
    }
  });
  return (Array.isArray(rawPlayers) ? rawPlayers : []).map((p) => {
    const info = accMap.get(String(p.id));
    return {
      ...p,
      username: info?.username || '',
      hasAccount: Boolean(info?.hasAccount),
    };
  });
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function getServiceAccountCreds() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.client_email && parsed?.private_key) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

let cachedServiceToken = { token: null, expiresAt: 0 };

async function getServiceAccessToken() {
  const creds = getServiceAccountCreds();
  if (!creds) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedServiceToken.token && cachedServiceToken.expiresAt > nowSec + 60) {
    return cachedServiceToken.token;
  }

  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64Url(
    JSON.stringify({
      iss: creds.client_email,
      scope: SERVICE_SCOPES,
      aud: TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = base64Url(signer.sign(creds.private_key));
  const assertion = `${unsigned}.${signature}`;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw createError(`خطا در احراز هویت سرویس‌اکانت گوگل: ${text || res.status}`, 500);
  }
  const data = await res.json();
  cachedServiceToken = {
    token: data.access_token,
    expiresAt: nowSec + (Number(data.expires_in) || 3600),
  };
  return cachedServiceToken.token;
}

async function googleApiFetch(url, token, options = {}, serviceName = 'Google Workspace') {
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    let detail = '';
    try {
      const json = await res.json();
      detail = json?.error?.message || '';
    } catch {
      detail = await res.text().catch(() => '');
    }
    throw createError(detail || `خطا در ارتباط با ${serviceName}`, res.status);
  }
  if (res.status === 204) return null;
  return res.json();
}

function sheetsFetch(token, suffix, options = {}) {
  return googleApiFetch(
    `${SHEETS_BASE}${suffix}`,
    token,
    {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    },
    'Google Sheets'
  );
}

function validateImageDataUrl(dataUrl) {
  if (!dataUrl) return '';
  if (typeof dataUrl === 'string' && /^https?:\/\//i.test(dataUrl)) {
    return dataUrl;
  }
  if (
    typeof dataUrl !== 'string' ||
    dataUrl.length > 2200000 ||
    !/^data:image\/(png|jpeg|webp|gif);base64,/.test(dataUrl)
  ) {
    throw createError('تصویر معتبر نیست یا حجم آن زیاد است (حداکثر حدود ۱.۵ مگابایت).', 400);
  }
  return dataUrl;
}

async function uploadImageToDrive(token, dataUrl) {
  const valid = validateImageDataUrl(dataUrl);
  if (!valid || /^https?:\/\//i.test(valid)) return valid;

  const parts = valid.split(',');
  const mimeMatch = parts[0].match(/data:(.*);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const ext = mime.split('/')[1] === 'jpeg' ? 'jpg' : mime.split('/')[1] || 'png';
  const bytes = Buffer.from(parts[1], 'base64');

  const boundary = `-------cs2lobby-${uid()}`;
  const metadata = JSON.stringify({
    name: `cs2-${uid()}.${ext}`,
    parents: [DRIVE_FOLDER_ID],
  });

  const prefix = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
    'utf8'
  );
  const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([prefix, bytes, suffix]);

  const uploaded = await googleApiFetch(
    `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,webViewLink`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
    'Google Drive'
  );

  return `https://drive.google.com/thumbnail?id=${uploaded.id}&sz=w400`;
}

function parseSheetRows(values) {
  if (!Array.isArray(values) || values.length < 2) return [];
  const headers = values[0].map((h) => String(h || '').trim());
  return values
    .slice(1)
    .filter((row) => Array.isArray(row) && row[0])
    .map((row) => {
      const obj = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = row[idx] !== undefined ? row[idx] : '';
      });
      return obj;
    });
}

function createInitialLobby(mode = 'bo5', extra = {}) {
  const safeMode = mode === 'bo3' ? 'bo3' : 'bo5';
  const first = Math.random() < 0.5 ? 'A' : 'B';
  if (safeMode === 'bo3') {
    return {
      mode: 'bo3',
      vetoVersion: 2,
      step: 'ban1',
      turn: first,
      firstPicker: first,
      picks: { A: [], B: [] },
      bans: [],
      bannedBy: {},
      actions: [],
      ...extra,
    };
  }
  return {
    mode: 'bo5',
    step: 'pick',
    turn: first,
    firstPicker: first,
    submitted: { A: false, B: false },
    secretPicks: {},
    picks: { A: [], B: [] },
    bans: [],
    ...extra,
  };
}

function publicLobby(state) {
  if (!state || (!state.step && !state.teamAssignment)) return {};
  const out = JSON.parse(JSON.stringify(state));
  if (out.mode === 'bo3') {
    if (out.vetoVersion !== 2) {
      const first = out.firstPicker === 'B' ? 'B' : 'A';
      return {
        mode: 'bo3',
        vetoVersion: 2,
        step: 'ban1',
        turn: first,
        firstPicker: first,
        picks: { A: [], B: [] },
        bans: [],
        bannedBy: {},
        actions: [],
        ...(out.teamAssignment ? { teamAssignment: out.teamAssignment } : {}),
      };
    }
    delete out.secretPicks;
    delete out.secretBans;
    return out;
  }
  if (out.step === 'pick' && !(out.submitted && out.submitted.A && out.submitted.B)) {
    out.picks = { A: [], B: [] };
    out.bans = [];
    delete out.secretPicks;
  }
  return out;
}

function weightedDraw(items, weight) {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  if (!items.length || total <= 0) return null;
  let roll = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= weight(items[i]);
    if (roll < 0) return items[i];
  }
  return items[items.length - 1];
}

function resolveLobby(s) {
  const picks = s.picks;
  const bans = s.bans || [];
  const unique = (side) =>
    picks[side].filter((id) => !picks[side === 'A' ? 'B' : 'A'].includes(id) && !bans.includes(id));
  const drawTwo = (side) => {
    const pool = unique(side);
    const out = [];
    while (pool.length && out.length < 2) {
      const id = weightedDraw(pool, (x) => 5 - picks[side].indexOf(x));
      out.push(id);
      pool.splice(pool.indexOf(id), 1);
    }
    return out.sort((x, y) => picks[side].indexOf(x) - picks[side].indexOf(y));
  };
  const a = drawTwo('A');
  const b = drawTwo('B');
  const shared = picks.A.filter((id) => picks.B.includes(id) && !bans.includes(id));
  if (a.length !== 2 || b.length !== 2 || !shared.length) {
    throw createError('ترکیب باقی‌مانده برای 5 مپ کامل نیست.', 400);
  }
  const common = weightedDraw(shared, (id) => 5 - picks.A.indexOf(id) + (5 - picks.B.indexOf(id)));
  const start = Math.random() < 0.5 ? 'A' : 'B';
  const other = start === 'A' ? 'B' : 'A';
  const first = start === 'A' ? a : b;
  const second = start === 'A' ? b : a;
  s.result = [first[0], second[0], first[1], second[1], common];
  s.resultSides = [start, other, start, other, 'shared'];
  s.orderStart = start;
  s.step = 'done';
}

function resolveBo3Lobby(s, bo3MapIds) {
  const first = s.firstPicker === 'B' ? 'B' : 'A';
  const second = first === 'A' ? 'B' : 'A';
  const pickFirst = s.picks?.[first]?.[0];
  const pickSecond = s.picks?.[second]?.[0];
  const bans = s.bans || [];
  const remaining = bo3MapIds.filter(
    (id) => id !== pickFirst && id !== pickSecond && !bans.includes(id)
  );
  if (!pickFirst || !pickSecond || pickFirst === pickSecond || remaining.length !== 1) {
    throw createError('ترکیب باقی‌مانده برای 3 مپ کامل نیست.', 400);
  }
  const decider = remaining[0];
  s.result = [pickFirst, pickSecond, decider];
  s.resultSides = [first, second, 'decider'];
  s.orderStart = first;
  s.decider = decider;
  s.step = 'done';
}

function lobbyAction(current, action, activeMaps) {
  const activeMapsList = (Array.isArray(activeMaps) ? activeMaps : []).map((m) =>
    typeof m === 'string' ? { id: String(m), name: String(m) } : { id: String(m.id), name: String(m.name || '') }
  );
  const activeMapIds = activeMapsList.map((m) => m.id);
  const bo3Set = new Set(BO3_MAP_NAMES.map((n) => n.toLowerCase()));
  const bo3Matched = activeMapsList
    .filter((m) => bo3Set.has(m.name.toLowerCase()) || bo3Set.has(m.id.toLowerCase()))
    .map((m) => m.id);
  const bo3MapIds = bo3Matched.length >= 7 ? bo3Matched.slice(0, 7) : activeMapIds;

  let s = JSON.parse(JSON.stringify(current || {}));
  const act = action?.action;

  if (act === 'reset') {
    const nextMode = action?.mode || s.mode || 'bo5';
    return createInitialLobby(nextMode, s.teamAssignment ? { teamAssignment: s.teamAssignment } : {});
  }

  if (act === 'assignTeams') {
    const base = s.step ? s : createInitialLobby(s.mode || 'bo5');
    const a = Array.isArray(action?.teamA) ? action.teamA.map((id) => clean(id, 80)).filter(Boolean).slice(0, 5) : [];
    const b = Array.isArray(action?.teamB) ? action.teamB.map((id) => clean(id, 80)).filter(Boolean).slice(0, 5) : [];
    if (!a.length || a.length !== b.length) {
      throw createError('تعداد بازیکنان دو تیم باید برابر و حداقل یک نفر باشد.', 400);
    }
    const overlap = a.some((id) => b.includes(id));
    if (overlap) {
      throw createError('یک بازیکن نمی‌تواند هم‌زمان در هر دو تیم باشد.', 400);
    }
    base.teamAssignment = {
      teamA: a,
      teamB: b,
      weightLabel: clean(action?.weightLabel, 80),
      weekLabel: clean(action?.weekLabel, 80),
      avgCombinedA: num(action?.avgCombinedA),
      avgCombinedB: num(action?.avgCombinedB),
      avgWeeklyA: num(action?.avgWeeklyA),
      avgWeeklyB: num(action?.avgWeeklyB),
      avgOverallA: num(action?.avgOverallA),
      avgOverallB: num(action?.avgOverallB),
      balancePct: Math.min(100, Math.round(num(action?.balancePct))),
      updatedAt: new Date().toISOString(),
    };
    return base;
  }

  if (act === 'clearTeams') {
    const base = s.step ? s : createInitialLobby(s.mode || 'bo5');
    delete base.teamAssignment;
    return base;
  }

  if (s.mode === 'bo3') {
    if (s.vetoVersion !== 2) {
      const first = s.firstPicker === 'B' ? 'B' : 'A';
      s = {
        mode: 'bo3',
        vetoVersion: 2,
        step: 'ban1',
        turn: first,
        firstPicker: first,
        picks: { A: [], B: [] },
        bans: [],
        bannedBy: {},
        actions: [],
      };
    }

    const side = action.side;
    if (!['A', 'B'].includes(side)) {
      throw createError('تیم انتخاب‌شده معتبر نیست.', 400);
    }
    if (side !== s.turn) {
      throw createError('اکنون نوبت تیم دیگر است.', 400);
    }

    const pickedSet = new Set([...(s.picks?.A || []), ...(s.picks?.B || [])]);
    const bannedSet = new Set(s.bans || []);
    const mapId = String(action.mapId || action.picks?.[0] || '');

    if (!bo3MapIds.includes(mapId)) {
      throw createError('مپ انتخاب‌شده در استخر ۷ مپ معتبر نیست.', 400);
    }
    if (pickedSet.has(mapId) || bannedSet.has(mapId)) {
      throw createError('این مپ قبلاً انتخاب یا بن شده است.', 400);
    }

    s.picks = s.picks || { A: [], B: [] };
    s.bans = s.bans || [];
    s.bannedBy = s.bannedBy || {};
    s.actions = s.actions || [];
    const first = s.firstPicker === 'B' ? 'B' : 'A';
    const other = side === 'A' ? 'B' : 'A';

    if (act === 'ban') {
      if (s.step !== 'ban1' && s.step !== 'ban2') {
        throw createError('در این مرحله امکان بن وجود ندارد.', 400);
      }
      s.bans.push(mapId);
      s.bannedBy[mapId] = side;
      s.actions.push({ step: s.step, side, mapId });

      if (s.step === 'ban1') {
        if (s.bans.length === 1) {
          s.turn = other;
        } else {
          s.step = 'pick';
          s.turn = first;
        }
      } else {
        if (s.bans.length === 3) {
          s.turn = other;
        } else {
          resolveBo3Lobby(s, bo3MapIds);
        }
      }
      return s;
    }

    if (act === 'pick' || act === 'submit') {
      if (s.step !== 'pick') {
        throw createError('در این مرحله نوبت پیک مپ نیست.', 400);
      }
      if (s.picks[side]?.length) {
        throw createError('این تیم قبلاً مپ خود را انتخاب کرده است.', 400);
      }
      s.picks[side] = [mapId];
      s.actions.push({ step: 'pick', side, mapId });
      if (!s.picks.A.length || !s.picks.B.length) {
        s.turn = other;
      } else {
        s.step = 'ban2';
        s.turn = first;
      }
      return s;
    }

    throw createError('درخواست درفت نامعتبر است.', 400);
  }

  if (act === 'submit') {
    const side = action.side;
    const p = action.picks;
    if (
      !['A', 'B'].includes(side) ||
      !Array.isArray(p) ||
      p.length !== 5 ||
      new Set(p).size !== 5 ||
      p.some((id) => !activeMapIds.includes(String(id)))
    ) {
      throw createError('برای هر تیم باید 5 مپ یکتای معتبر ثبت شود.', 400);
    }
    if (s.step && s.step !== 'pick') {
      throw createError('مرحله انتخاب تمام شده است.', 400);
    }
    if (s.turn && side !== s.turn) {
      throw createError('نوبت انتخاب تیم دیگر است.', 400);
    }
    s.mode = 'bo5';
    s.step = 'pick';
    s.secretPicks = s.secretPicks || {};
    s.submitted = s.submitted || { A: false, B: false };
    if (s.submitted[side]) {
      throw createError('انتخاب این تیم قبلا ثبت شده است.', 400);
    }
    s.firstPicker = s.firstPicker || s.turn || side;
    s.secretPicks[side] = p.map(String);
    s.submitted[side] = true;
    s.turn = side === 'A' ? 'B' : 'A';

    if (s.submitted.A && s.submitted.B) {
      s.picks = s.secretPicks;
      s.overlap = s.picks.A.filter((id) => s.picks.B.includes(id)).length;
      s.bans = [];
      s.bannedBy = {};
      if (s.overlap > 3) {
        s.step = 'repair';
        s.repairRemaining = s.overlap - 3;
        const other = s.firstPicker === 'A' ? 'B' : 'A';
        s.repairQueue = s.overlap === 4 ? [s.firstPicker] : [s.firstPicker, other];
        s.replaceTurn = s.repairQueue[0];
      } else {
        s.step = 'ban';
        s.turn = s.firstPicker;
      }
    }
  } else if (act === 'replace') {
    if (s.step !== 'repair' || action.side !== s.replaceTurn) {
      throw createError('جایگزینی در این مرحله مجاز نیست.', 400);
    }
    const i = s.picks[s.replaceTurn].indexOf(action.remove);
    const shared = s.picks.A.includes(action.remove) && s.picks.B.includes(action.remove);
    if (
      i < 0 ||
      !shared ||
      !activeMapIds.includes(String(action.add)) ||
      s.picks.A.includes(action.add) ||
      s.picks.B.includes(action.add)
    ) {
      throw createError('یک مپ مشترک و یک مپ انتخاب‌نشده را انتخاب کنید.', 400);
    }
    s.picks[s.replaceTurn][i] = String(action.add);
    s.repairQueue.shift();
    s.repairRemaining--;
    s.overlap = s.picks.A.filter((id) => s.picks.B.includes(id)).length;
    if (!s.repairRemaining) {
      s.step = 'ban';
      s.turn = s.firstPicker;
      delete s.replaceTurn;
    } else {
      s.replaceTurn = s.repairQueue[0];
    }
  } else if (act === 'ban') {
    if (s.step !== 'ban' || action.side !== s.turn) {
      throw createError('اکنون نوبت این تیم برای بن نیست.', 400);
    }
    const id = String(action.mapId);
    const shared = s.picks.A.filter((x) => s.picks.B.includes(x));
    const other = s.turn === 'A' ? 'B' : 'A';
    const opponentOnly = s.picks[other].filter((x) => !s.picks[s.turn].includes(x));
    const commonBans = s.bans.filter((x) => shared.includes(x)).length;
    const legal =
      shared.length === 1
        ? opponentOnly.includes(id)
        : shared.length === 2
          ? opponentOnly.includes(id) || (shared.includes(id) && commonBans < 1)
          : shared.includes(id);
    if (!legal || s.bans.includes(id)) {
      throw createError('این بن ترکیب نهایی را نامتوازن می‌کند.', 400);
    }
    s.bans.push(id);
    s.bannedBy[id] = s.turn;
    if (s.bans.length === 1) {
      s.turn = other;
    } else {
      resolveLobby(s);
    }
  } else {
    throw createError('درخواست درفت نامعتبر است.', 400);
  }

  return s;
}

// --- Google Sheets backend (when GOOGLE_SERVICE_ACCOUNT_JSON is configured) ---

async function getSpreadsheetMeta(token) {
  return sheetsFetch(token, '?fields=properties.title,sheets(properties(sheetId,title))');
}

async function ensureTabsAndSetup(token) {
  let meta = await getSpreadsheetMeta(token);
  const existingSheets = new Map(
    (meta.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );
  const requiredTabs = Object.keys(SHEET_HEADERS);
  const missingTabs = requiredTabs.filter((t) => !existingSheets.has(t));

  if (missingTabs.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
      }),
    });
    meta = await getSpreadsheetMeta(token);
  }

  const sheetIds = new Map(
    (meta.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );

  const query = requiredTabs.map((t) => `ranges=${encodeURIComponent(`${t}!A:Z`)}`).join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);
  const tabValues = {};
  (batch.valueRanges || []).forEach((vr, idx) => {
    tabValues[requiredTabs[idx]] = vr.values || [];
  });

  for (const tab of requiredTabs) {
    const vals = tabValues[tab] || [];
    if (!vals.length) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`${tab}!A1`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({ values: [SHEET_HEADERS[tab]] }),
        }
      );
      tabValues[tab] = [SHEET_HEADERS[tab]];
    }
  }

  const matchHeader = tabValues.Matches?.[0] || [];
  if (matchHeader.length && !matchHeader.includes('categoryId')) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Matches!O1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['categoryId']] }),
      }
    );
  }

  const now = new Date().toISOString();
  const teamRows = parseSheetRows(tabValues.Teams);
  for (const defTeam of DEFAULT_TEAMS) {
    if (!teamRows.some((t) => String(t.id) === defTeam.id)) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Teams!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({ values: [[defTeam.id, defTeam.name, defTeam.tag, '', now]] }),
        }
      );
    }
  }

  const rawMapValues = tabValues.Maps || [];
  const vertigoRowIndices = [];
  for (let i = 1; i < rawMapValues.length; i++) {
    const rowId = String(rawMapValues[i][0] || '');
    const rowName = String(rawMapValues[i][1] || '').toLowerCase();
    if (rowId === 'map-vertigo' || rowName === 'vertigo') {
      vertigoRowIndices.push(i);
    }
  }
  if (vertigoRowIndices.length) {
    const mapSheetId = sheetIds.get('Maps');
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: vertigoRowIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId: mapSheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }

  const currentMaps = parseSheetRows(rawMapValues).filter(
    (m) => String(m.id) !== 'map-vertigo' && String(m.name).toLowerCase() !== 'vertigo'
  );
  for (const defMap of DEFAULT_MAPS) {
    const exists = currentMaps.some(
      (m) => String(m.id) === defMap.id || String(m.name).toLowerCase() === defMap.name.toLowerCase()
    );
    if (!exists) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Maps!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[defMap.id, defMap.name, defMap.image || '', true, now]],
          }),
        }
      );
    }
  }

  const lobbyRows = parseSheetRows(tabValues.Lobby);
  if (!lobbyRows.length) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Lobby!A:C')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [['active', JSON.stringify(createInitialLobby()), now]],
        }),
      }
    );
  }
}

let sheetsBootstrapped = false;

async function getAppDataFromSheets(token) {
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }

  const tabs = Object.values(SHEET_TABS);
  const query = tabs.map((t) => `ranges=${encodeURIComponent(`${t}!A:Z`)}`).join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);
  const tabValues = {};
  (batch.valueRanges || []).forEach((vr, idx) => {
    tabValues[tabs[idx]] = vr.values || [];
  });

  const rawPlayers = parseSheetRows(tabValues[SHEET_TABS.players]);
  const accountRows = parseSheetRows(tabValues[SHEET_TABS.playerAccounts]);
  const players = sanitizePlayersWithAccounts(rawPlayers, accountRows);
  const rawTeams = parseSheetRows(tabValues[SHEET_TABS.teams]);
  const rawMaps = parseSheetRows(tabValues[SHEET_TABS.maps]).map((m) => ({
    ...m,
    active: String(m.active).toLowerCase() !== 'false',
  }));
  const categories = parseSheetRows(tabValues[SHEET_TABS.categories]);
  const matches = parseSheetRows(tabValues[SHEET_TABS.matches]).map((m) => ({
    ...m,
    score1: num(m.score1),
    score2: num(m.score2),
    categoryId: String(m.categoryId || ''),
    stats: safeJson(m.statsJson, []),
  }));
  const rounds = parseSheetRows(tabValues[SHEET_TABS.rounds]).map((r) => ({
    ...r,
    roundNo: num(r.roundNo),
  }));
  const lobbyRows = parseSheetRows(tabValues[SHEET_TABS.lobby]);
  const lobbyState = lobbyRows.length ? publicLobby(safeJson(lobbyRows[0].stateJson, {})) : {};
  let medals = parseSheetRows(tabValues[SHEET_TABS.medals]);

  // Backfill persisted medal rows for pre-existing matches/categories once without duplicating.
  const existingMedalKeys = new Set(medals.map((m) => String(m.id)));
  const missingMedals = [];
  matches.forEach((match) => {
    const hasMatchMedal = medals.some((m) => m.scope === 'match' && String(m.refId) === String(match.id));
    if (!hasMatchMedal) {
      computeMatchMedalRecords(match, medals).forEach((rec) => {
        if (!existingMedalKeys.has(rec.id)) {
          existingMedalKeys.add(rec.id);
          missingMedals.push(rec);
        }
      });
    }
  });
  categories.forEach((cat) => {
    const catMatches = matches.filter((m) => String(m.categoryId || '') === String(cat.id));
    if (!catMatches.length) return;
    const hasWeeklyMedal = medals.some((m) => m.scope === 'weekly' && String(m.refId) === String(cat.id));
    if (!hasWeeklyMedal) {
      computeWeeklyMedalRecords(cat, catMatches, medals).forEach((rec) => {
        if (!existingMedalKeys.has(rec.id)) {
          existingMedalKeys.add(rec.id);
          missingMedals.push(rec);
        }
      });
    }
  });
  if (missingMedals.length) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Medals!A:I')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: missingMedals.map((r) => [
            r.id,
            r.medalKey,
            r.scope,
            r.playerId,
            r.refId,
            r.refLabel,
            r.refDate,
            r.awardedAt,
            r.valueLabel,
          ]),
        }),
      }
    );
    medals = [...medals, ...missingMedals];
  }

  return {
    players,
    teams: rawTeams.length ? rawTeams : DEFAULT_TEAMS,
    maps: rawMaps.length ? rawMaps : DEFAULT_MAPS,
    categories,
    matches,
    rounds,
    medals,
    lobbyState,
  };
}

function resolveAccountMutation({ targetPlayerId, existingAccount, usernameInput, passwordInput, clearAccount }) {
  if (clearAccount) {
    return { action: 'delete' };
  }
  const hasUsername = usernameInput !== undefined;
  const hasPassword = passwordInput !== undefined && String(passwordInput) !== '';
  if (!hasUsername && !hasPassword) {
    return { action: 'keep' };
  }
  const username = normalizeUsername(hasUsername ? usernameInput : existingAccount?.username || '');
  if (!username) {
    if (hasPassword) {
      throw createError('برای تنظیم رمز عبور، نام کاربری را هم وارد کنید.', 400);
    }
    return { action: 'keep' };
  }
  validateUsernameFormat(username);
  let passwordHash = existingAccount?.passwordHash || '';
  if (hasPassword) {
    passwordHash = hashPassword(passwordInput);
  } else if (!passwordHash) {
    throw createError('برای ساخت حساب ورود بازیکن، رمز عبور (حداقل ۴ کاراکتر) وارد کنید.', 400);
  }
  return {
    action: 'upsert',
    record: {
      playerId: String(targetPlayerId),
      username,
      passwordHash,
      updatedAt: new Date().toISOString(),
    },
  };
}

async function savePlayerToSheet(token, item) {
  const name = clean(item.name, 60);
  const teamId = clean(item.teamId, 80);
  if (!name) throw createError('نام بازیکن را وارد کنید.', 400);

  const batch = await sheetsFetch(
    token,
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:D')}`
  );
  const rows = batch.valueRanges?.[0]?.values || [];
  const rawAccRows = batch.valueRanges?.[1]?.values || [];
  const accountObjs = parseSheetRows(rawAccRows);
  const now = new Date().toISOString();

  let targetPlayerId = item.id ? clean(item.id, 80) : '';
  let foundRowIndex = -1;
  if (targetPlayerId) {
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === targetPlayerId) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex < 0) {
      targetPlayerId = '';
    }
  }
  if (!targetPlayerId) {
    targetPlayerId = uid();
  }

  const existingAcc = accountObjs.find((a) => String(a.playerId) === String(targetPlayerId)) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = accountObjs.find(
      (a) =>
        String(a.playerId) !== String(targetPlayerId) &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  if (foundRowIndex >= 0) {
    const image = item.image ? await uploadImageToDrive(token, item.image) : rows[foundRowIndex][3] || '';
    const createdAt = rows[foundRowIndex][4] || now;
    const rowNum = foundRowIndex + 1;
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent(`Players!A${rowNum}:E${rowNum}`)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({
          values: [[targetPlayerId, name, teamId, image, createdAt]],
        }),
      }
    );
  } else {
    const imageUrl = await uploadImageToDrive(token, item.image);
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Players!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [[targetPlayerId, name, teamId, imageUrl, now]],
        }),
      }
    );
  }

  await applyPlayerAccountSheetMutation(token, rawAccRows, targetPlayerId, mutation);
}

async function applyPlayerAccountSheetMutation(token, rawAccRows, targetPlayerId, mutation) {
  if (mutation.action === 'delete') {
    const deleteIndices = [];
    for (let i = 1; i < rawAccRows.length; i++) {
      if (String(rawAccRows[i][0] || '') === String(targetPlayerId)) {
        deleteIndices.push(i);
      }
    }
    if (deleteIndices.length) {
      const meta = await getSpreadsheetMeta(token);
      const accSheetId = (meta.sheets || []).find((s) => s.properties.title === SHEET_TABS.playerAccounts)?.properties?.sheetId;
      if (accSheetId !== undefined) {
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: deleteIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: accSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }
  } else if (mutation.action === 'upsert') {
    let accRowIndex = -1;
    for (let i = 1; i < rawAccRows.length; i++) {
      if (String(rawAccRows[i][0] || '') === String(targetPlayerId)) {
        accRowIndex = i;
        break;
      }
    }
    const r = mutation.record;
    if (accRowIndex >= 0) {
      const rowNum = accRowIndex + 1;
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`PlayerAccounts!A${rowNum}:D${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[r.playerId, r.username, r.passwordHash, r.updatedAt]],
          }),
        }
      );
    } else {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('PlayerAccounts!A:D')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[r.playerId, r.username, r.passwordHash, r.updatedAt]],
          }),
        }
      );
    }
  }
}

async function savePlayerAccountToSheet(token, item) {
  const targetPlayerId = clean(item?.playerId, 80);
  if (!targetPlayerId) throw createError('بازیکن را انتخاب کنید.', 400);

  const batch = await sheetsFetch(
    token,
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:D')}`
  );
  const playerRows = batch.valueRanges?.[0]?.values || [];
  const rawAccRows = batch.valueRanges?.[1]?.values || [];
  const playerExists = playerRows.slice(1).some((r) => String(r[0] || '') === targetPlayerId);
  if (!playerExists) throw createError('بازیکن مورد نظر یافت نشد.', 404);

  const accountObjs = parseSheetRows(rawAccRows);
  const existingAcc = accountObjs.find((a) => String(a.playerId) === targetPlayerId) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = accountObjs.find(
      (a) =>
        String(a.playerId) !== targetPlayerId &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  await applyPlayerAccountSheetMutation(token, rawAccRows, targetPlayerId, mutation);
}

async function syncScopesToMedalsSheet(token, scopeRefs) {
  const validRefs = (scopeRefs || []).filter((x) => x && x.scope && x.refId);
  if (!validRefs.length) return;

  const query = ['Matches!A:O', 'Categories!A:D', 'Medals!A:I']
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);
  const matchRows = parseSheetRows(batch.valueRanges?.[0]?.values || []).map((m) => ({
    ...m,
    score1: num(m.score1),
    score2: num(m.score2),
    categoryId: String(m.categoryId || ''),
    stats: safeJson(m.statsJson, []),
  }));
  const catRows = parseSheetRows(batch.valueRanges?.[1]?.values || []);
  const rawMedalValues = batch.valueRanges?.[2]?.values || [];
  const existingMedals = parseSheetRows(rawMedalValues);

  let nextMedals = [...existingMedals];
  const replaceSet = new Set(validRefs.map((x) => `${x.scope}:${x.refId}`));

  validRefs.forEach(({ scope, refId }) => {
    if (scope === 'match') {
      const m = matchRows.find((item) => String(item.id) === String(refId));
      const computed = m ? computeMatchMedalRecords(m, existingMedals) : [];
      nextMedals = upsertMedalsScope(nextMedals, 'match', refId, computed);
    } else if (scope === 'weekly') {
      const cat = catRows.find((c) => String(c.id) === String(refId));
      const catMatches = cat ? matchRows.filter((item) => String(item.categoryId || '') === String(cat.id)) : [];
      const computed = cat ? computeWeeklyMedalRecords(cat, catMatches, existingMedals) : [];
      nextMedals = upsertMedalsScope(nextMedals, 'weekly', refId, computed);
    }
  });

  // Delete existing rows for updated scope+refId cleanly, then append updated rows for those scopes.
  const meta = await getSpreadsheetMeta(token);
  const medalsSheetId = (meta.sheets || []).find((s) => s.properties.title === SHEET_TABS.medals)?.properties?.sheetId;
  const deleteIndices = [];
  for (let i = 1; i < rawMedalValues.length; i++) {
    const rScope = String(rawMedalValues[i][2] || '');
    const rRefId = String(rawMedalValues[i][4] || '');
    if (replaceSet.has(`${rScope}:${rRefId}`)) {
      deleteIndices.push(i);
    }
  }
  if (medalsSheetId !== undefined && deleteIndices.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: deleteIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId: medalsSheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }

  const toAppend = nextMedals.filter((m) => replaceSet.has(`${m.scope}:${m.refId}`));
  if (toAppend.length) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Medals!A:I')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: toAppend.map((r) => [
            r.id,
            r.medalKey,
            r.scope,
            r.playerId,
            r.refId,
            r.refLabel,
            r.refDate,
            r.awardedAt,
            r.valueLabel,
          ]),
        }),
      }
    );
  }
}

async function saveCategoryToSheet(token, item) {
  const name = clean(item.name, 80);
  const description = clean(item.description, 300);
  if (!name) throw createError('نام دسته را وارد کنید.', 400);

  const res = await sheetsFetch(token, `/values/${encodeURIComponent('Categories!A:D')}`);
  const rows = res.values || [];
  const now = new Date().toISOString();
  let catId = item.id ? clean(item.id, 80) : '';
  let updatedExisting = false;

  if (catId) {
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === catId) {
        const createdAt = rows[i][3] || now;
        const rowNum = i + 1;
        await sheetsFetch(
          token,
          `/values/${encodeURIComponent(`Categories!A${rowNum}:D${rowNum}`)}?valueInputOption=RAW`,
          {
            method: 'PUT',
            body: JSON.stringify({
              values: [[catId, name, description, createdAt]],
            }),
          }
        );
        updatedExisting = true;
        break;
      }
    }
  }

  if (!updatedExisting) {
    catId = catId || uid();
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Categories!A:D')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [[catId, name, description, now]],
        }),
      }
    );
  }

  const affectedCats = new Set([catId]);
  if (Array.isArray(item.matchIds)) {
    const selected = new Set(item.matchIds.map((x) => String(x)));
    const matchRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const matchRows = matchRes.values || [];
    const data = [];
    for (let i = 1; i < matchRows.length; i++) {
      const mId = String(matchRows[i][0] || '');
      const currentCat = String(matchRows[i][14] || '');
      if (selected.has(mId) && currentCat !== catId) {
        if (currentCat) affectedCats.add(currentCat);
        data.push({ range: `Matches!O${i + 1}`, values: [[catId]] });
      } else if (!selected.has(mId) && currentCat === catId) {
        data.push({ range: `Matches!O${i + 1}`, values: [['']] });
      }
    }
    if (data.length) {
      await sheetsFetch(token, '/values:batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ valueInputOption: 'RAW', data }),
      });
    }
  }
  await syncScopesToMedalsSheet(
    token,
    Array.from(affectedCats).map((id) => ({ scope: 'weekly', refId: id }))
  );
}

async function saveMatchToSheet(token, m) {
  const isEdit = Boolean(m.id);
  const id = isEdit ? clean(m.id, 80) : uid();
  const t1 = clean(m.team1Id, 80);
  const t2 = clean(m.team2Id, 80);
  const categoryId = clean(m.categoryId, 80);
  const score1 = num(m.score1);
  const score2 = num(m.score2);
  const players = Array.isArray(m.players) ? m.players : [];
  const stats = players.map((p) => ({
    playerId: clean(p.playerId, 80),
    kills: num(p.kills),
    deaths: num(p.deaths),
    assists: num(p.assists),
    hs: num(p.hs),
    ...(p.headshots != null ? { headshots: num(p.headshots) } : {}),
    damage: num(p.damage),
    adr: num(p.adr),
    ef: num(p.ef),
    ud: num(p.ud),
    mvp: typeof p.mvp === 'boolean' ? (p.mvp ? 1 : 0) : num(p.mvp),
    teamId: clean(p.teamId, 80),
  }));
  const now = new Date().toISOString();
  const parsedDate = new Date(m.date || Date.now());
  const matchDate = Number.isNaN(parsedDate.getTime()) ? now : parsedDate.toISOString();
  const winnerId = score1 === score2 ? '' : score1 > score2 ? t1 : t2;
  const rounds = Array.isArray(m.rounds) ? m.rounds : [];

  if (isEdit) {
    const existingRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const rows = existingRes.values || [];
    let foundRowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === id) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex < 0) {
      throw createError('مسابقه مورد نظر برای ویرایش پیدا نشد.', 404);
    }
    const prevCategoryId = String(rows[foundRowIndex][14] || '');
    const createdAt = rows[foundRowIndex][13] || now;
    const rowNum = foundRowIndex + 1;
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent(`Matches!A${rowNum}:O${rowNum}`)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({
          values: [
            [
              id,
              matchDate,
              clean(m.mapId, 80),
              clean(m.mapName, 60),
              t1,
              clean(m.team1Name, 60),
              t2,
              clean(m.team2Name, 60),
              score1,
              score2,
              winnerId,
              clean(m.notes, 300),
              JSON.stringify(stats),
              createdAt,
              categoryId,
            ],
          ],
        }),
      }
    );

    const meta = await getSpreadsheetMeta(token);
    const roundsSheetId = (meta.sheets || []).find(
      (s) => s.properties.title === SHEET_TABS.rounds
    )?.properties?.sheetId;
    if (roundsSheetId !== undefined) {
      const roundsCol = await sheetsFetch(token, `/values/${encodeURIComponent('Rounds!A:B')}`);
      const rRows = roundsCol.values || [];
      const roundIndices = [];
      for (let i = 1; i < rRows.length; i++) {
        if (String(rRows[i][1] || '') === id) {
          roundIndices.push(i);
        }
      }
      if (roundIndices.length) {
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: roundIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: roundsSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }

    if (rounds.length) {
      const roundValues = rounds.map((r, i) => [uid(), id, i + 1, clean(r.winnerId, 80), now]);
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Rounds!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({ values: roundValues }),
        }
      );
    }

    const medalScopes = [{ scope: 'match', refId: id }];
    if (categoryId) medalScopes.push({ scope: 'weekly', refId: categoryId });
    if (prevCategoryId && prevCategoryId !== categoryId) medalScopes.push({ scope: 'weekly', refId: prevCategoryId });
    await syncScopesToMedalsSheet(token, medalScopes);
    return;
  }

  await sheetsFetch(
    token,
    `/values/${encodeURIComponent('Matches!A:O')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [
          [
            id,
            matchDate,
            clean(m.mapId, 80),
            clean(m.mapName, 60),
            t1,
            clean(m.team1Name, 60),
            t2,
            clean(m.team2Name, 60),
            score1,
            score2,
            winnerId,
            clean(m.notes, 300),
            JSON.stringify(stats),
            now,
            categoryId,
          ],
        ],
      }),
    }
  );

  if (rounds.length) {
    const roundValues = rounds.map((r, i) => [uid(), id, i + 1, clean(r.winnerId, 80), now]);
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Rounds!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: roundValues }),
      }
    );
  }

  const medalScopes = [{ scope: 'match', refId: id }];
  if (categoryId) medalScopes.push({ scope: 'weekly', refId: categoryId });
  await syncScopesToMedalsSheet(token, medalScopes);
}

async function deleteFromSheet(token, key, targetId) {
  const tabName = SHEET_TABS[key];
  const meta = await getSpreadsheetMeta(token);
  const sheetMap = new Map(
    (meta.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );
  const sheetId = sheetMap.get(tabName);
  if (sheetId === undefined) return;

  const colRes = await sheetsFetch(token, `/values/${encodeURIComponent(`${tabName}!A:A`)}`);
  const rows = colRes.values || [];
  const rowIndices = [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '') === String(targetId)) {
      rowIndices.push(i);
    }
  }

  let deletedMatchCategoryId = '';
  if (key === 'matches' && sheetMap.has(SHEET_TABS.matches)) {
    const mRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const mRows = mRes.values || [];
    for (let i = 1; i < mRows.length; i++) {
      if (String(mRows[i][0] || '') === String(targetId)) {
        deletedMatchCategoryId = String(mRows[i][14] || '');
        break;
      }
    }
  }

  if (rowIndices.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: rowIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }

  if (key === 'categories' && sheetMap.has(SHEET_TABS.matches)) {
    const matchRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const mRows = matchRes.values || [];
    const data = [];
    for (let i = 1; i < mRows.length; i++) {
      if (String(mRows[i][14] || '') === String(targetId)) {
        data.push({ range: `Matches!O${i + 1}`, values: [['']] });
      }
    }
    if (data.length) {
      await sheetsFetch(token, '/values:batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ valueInputOption: 'RAW', data }),
      });
    }
    if (sheetMap.has(SHEET_TABS.medals)) {
      await syncScopesToMedalsSheet(token, [{ scope: 'weekly', refId: targetId }]);
    }
  }

  if (key === 'matches') {
    if (sheetMap.has(SHEET_TABS.rounds)) {
      const roundsCol = await sheetsFetch(token, `/values/${encodeURIComponent('Rounds!A:B')}`);
      const rRows = roundsCol.values || [];
      const roundIndices = [];
      for (let i = 1; i < rRows.length; i++) {
        if (String(rRows[i][1] || '') === String(targetId)) {
          roundIndices.push(i);
        }
      }
      if (roundIndices.length) {
        const roundsSheetId = sheetMap.get(SHEET_TABS.rounds);
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: roundIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: roundsSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }
    if (sheetMap.has(SHEET_TABS.medals)) {
      const medalScopes = [{ scope: 'match', refId: targetId }];
      if (deletedMatchCategoryId) medalScopes.push({ scope: 'weekly', refId: deletedMatchCategoryId });
      await syncScopesToMedalsSheet(token, medalScopes);
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.medals)) {
    const medalsSheetId = sheetMap.get(SHEET_TABS.medals);
    const mRes = await sheetsFetch(token, `/values/${encodeURIComponent('Medals!A:D')}`);
    const mRows = mRes.values || [];
    const medalIndices = [];
    for (let i = 1; i < mRows.length; i++) {
      if (String(mRows[i][3] || '') === String(targetId)) {
        medalIndices.push(i);
      }
    }
    if (medalIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: medalIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: medalsSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.playerAccounts)) {
    const accSheetId = sheetMap.get(SHEET_TABS.playerAccounts);
    const aRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:A')}`);
    const aRows = aRes.values || [];
    const accIndices = [];
    for (let i = 1; i < aRows.length; i++) {
      if (String(aRows[i][0] || '') === String(targetId)) {
        accIndices.push(i);
      }
    }
    if (accIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: accIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: accSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }
}

async function saveLobbyToSheet(token, action) {
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }

  const query = [`${SHEET_TABS.lobby}!A:C`, `${SHEET_TABS.maps}!A:E`]
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);

  const lobbyVals = batch.valueRanges?.[0]?.values || [];
  const mapVals = batch.valueRanges?.[1]?.values || [];
  const parsedMaps = parseSheetRows(mapVals).filter(
    (m) => String(m.active).toLowerCase() !== 'false'
  );
  const activeMaps = parsedMaps.length ? parsedMaps : DEFAULT_MAPS;

  const currentLobby = lobbyVals.length > 1 ? safeJson(lobbyVals[1][1], {}) : {};
  const next = lobbyAction(currentLobby, action || {}, activeMaps);
  const now = new Date().toISOString();
  const json = JSON.stringify(next);

  if (lobbyVals.length > 1) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Lobby!A2:C2')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['active', json, now]] }),
      }
    );
  } else {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Lobby!A:C')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: [['active', json, now]] }),
      }
    );
  }

  return getAppDataFromSheets(token);
}

// --- In-memory fallback store (used if GOOGLE_SERVICE_ACCOUNT_JSON is not configured) ---

const memoryStore = {
  players: [],
  playerAccounts: [],
  teams: DEFAULT_TEAMS.map((t) => ({ ...t, createdAt: new Date().toISOString() })),
  maps: DEFAULT_MAPS.map((m) => ({ ...m, createdAt: new Date().toISOString() })),
  categories: [],
  matches: [],
  rounds: [],
  medals: [],
  lobby: createInitialLobby(),
};

function syncMedalsInMemory(scopeRefs) {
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

function getMemoryAppData() {
  return {
    players: sanitizePlayersWithAccounts(memoryStore.players, memoryStore.playerAccounts),
    teams: memoryStore.teams,
    maps: memoryStore.maps,
    categories: memoryStore.categories,
    matches: memoryStore.matches,
    rounds: memoryStore.rounds,
    medals: memoryStore.medals,
    lobbyState: publicLobby(memoryStore.lobby),
  };
}

function saveCategoryInMemory(item) {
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

function savePlayerInMemory(item) {
  const name = clean(item.name, 60);
  const teamId = clean(item.teamId, 80);
  if (!name) throw createError('نام بازیکن را وارد کنید.', 400);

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

function savePlayerAccountInMemory(item) {
  const targetPlayerId = clean(item?.playerId, 80);
  if (!targetPlayerId) throw createError('بازیکن را انتخاب کنید.', 400);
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

function saveMatchInMemory(m) {
  const isEdit = Boolean(m.id);
  const id = isEdit ? clean(m.id, 80) : uid();
  const t1 = clean(m.team1Id, 80);
  const t2 = clean(m.team2Id, 80);
  const categoryId = clean(m.categoryId, 80);
  const score1 = num(m.score1);
  const score2 = num(m.score2);
  const players = Array.isArray(m.players) ? m.players : [];
  const stats = players.map((p) => ({
    playerId: clean(p.playerId, 80),
    kills: num(p.kills),
    deaths: num(p.deaths),
    assists: num(p.assists),
    hs: num(p.hs),
    ...(p.headshots != null ? { headshots: num(p.headshots) } : {}),
    damage: num(p.damage),
    adr: num(p.adr),
    ef: num(p.ef),
    ud: num(p.ud),
    mvp: typeof p.mvp === 'boolean' ? (p.mvp ? 1 : 0) : num(p.mvp),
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
}

// --- Express routes ---

const app = express();
app.use(express.json({ limit: '18mb' }));
app.get('/manifest.webmanifest', (req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(__dirname, 'public', 'manifest.webmanifest'));
});
app.get('/sw.js', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.type('application/javascript');
  res.sendFile(path.join(__dirname, 'public', 'sw.js'));
});
app.use(express.static(path.join(__dirname, 'public')));

app.get(['/', '/Index.html', '/index.html'], (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'Index.html'));
});

app.get('/api/data', async (req, res, next) => {
  try {
    const token = await getServiceAccessToken();
    if (token) {
      const data = await getAppDataFromSheets(token);
      setAppDataSnapshot(data);
      res.json(data);
    } else {
      res.json(getMemoryAppData());
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/verify', (req, res) => {
  requireAdmin(req.body?.pin);
  res.json(true);
});

app.post('/api/save', async (req, res, next) => {
  try {
    const payload = req.body || {};
    requireAdmin(payload.pin);
    const type = payload.type;
    const item = payload.item || {};
    if (!['players', 'playerAccount', 'teams', 'maps', 'matches', 'categories'].includes(type)) {
      throw createError('نوع اطلاعات نامعتبر است.', 400);
    }

    const token = await getServiceAccessToken();
    if (token) {
      if (!sheetsBootstrapped) {
        await ensureTabsAndSetup(token);
        sheetsBootstrapped = true;
      }
      if (type === 'players') {
        await savePlayerToSheet(token, item);
      } else if (type === 'playerAccount') {
        await savePlayerAccountToSheet(token, item);
      } else if (type === 'categories') {
        await saveCategoryToSheet(token, item);
      } else if (type === 'teams') {
        const imageUrl = await uploadImageToDrive(token, item.image);
        await sheetsFetch(
          token,
          `/values/${encodeURIComponent('Teams!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
          {
            method: 'POST',
            body: JSON.stringify({
              values: [[uid(), clean(item.name, 60), clean(item.tag, 8), imageUrl, new Date().toISOString()]],
            }),
          }
        );
      } else if (type === 'maps') {
        const imageUrl = await uploadImageToDrive(token, item.image);
        await sheetsFetch(
          token,
          `/values/${encodeURIComponent('Maps!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
          {
            method: 'POST',
            body: JSON.stringify({
              values: [[uid(), clean(item.name, 60), imageUrl, true, new Date().toISOString()]],
            }),
          }
        );
      } else if (type === 'matches') {
        await saveMatchToSheet(token, item);
      }
      invalidateAiCache();
      res.json(await getAppDataFromSheets(token));
    } else {
      if (type === 'players') savePlayerInMemory(item);
      else if (type === 'playerAccount') savePlayerAccountInMemory(item);
      else if (type === 'categories') saveCategoryInMemory(item);
      else if (type === 'teams') {
        memoryStore.teams.push({
          id: uid(),
          name: clean(item.name, 60),
          tag: clean(item.tag, 8),
          image: validateImageDataUrl(item.image),
          createdAt: new Date().toISOString(),
        });
      } else if (type === 'maps') {
        memoryStore.maps.push({
          id: uid(),
          name: clean(item.name, 60),
          image: validateImageDataUrl(item.image),
          active: true,
          createdAt: new Date().toISOString(),
        });
      } else if (type === 'matches') {
        saveMatchInMemory(item);
      }
      invalidateAiCache();
      res.json(getMemoryAppData());
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/delete', async (req, res, next) => {
  try {
    const payload = req.body || {};
    requireAdmin(payload.pin);
    const key = payload.type;
    if (!['players', 'teams', 'maps', 'matches', 'categories'].includes(key)) {
      throw createError('درخواست نامعتبر است.', 400);
    }

    const token = await getServiceAccessToken();
    if (token) {
      await deleteFromSheet(token, key, payload.id);
      invalidateAiCache();
      res.json(await getAppDataFromSheets(token));
    } else {
      const deletedMatch = key === 'matches' ? memoryStore.matches.find((m) => String(m.id) === String(payload.id)) : null;
      memoryStore[key] = memoryStore[key].filter((entry) => String(entry.id) !== String(payload.id));
      if (key === 'categories') {
        memoryStore.matches.forEach((m) => {
          if (String(m.categoryId || '') === String(payload.id)) m.categoryId = '';
        });
        syncMedalsInMemory([{ scope: 'weekly', refId: payload.id }]);
      }
      if (key === 'matches') {
        memoryStore.rounds = memoryStore.rounds.filter(
          (r) => String(r.matchId) !== String(payload.id)
        );
        const scopes = [{ scope: 'match', refId: payload.id }];
        if (deletedMatch?.categoryId) scopes.push({ scope: 'weekly', refId: deletedMatch.categoryId });
        syncMedalsInMemory(scopes);
      }
      if (key === 'players') {
        memoryStore.medals = memoryStore.medals.filter((m) => String(m.playerId) !== String(payload.id));
        memoryStore.playerAccounts = memoryStore.playerAccounts.filter(
          (a) => String(a.playerId) !== String(payload.id)
        );
      }
      invalidateAiCache();
      res.json(getMemoryAppData());
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/lobby', async (req, res, next) => {
  try {
    const token = await getServiceAccessToken();
    if (token) {
      res.json(await saveLobbyToSheet(token, req.body?.state || {}));
    } else {
      const activeMaps = memoryStore.maps.filter((x) => x.active !== false);
      memoryStore.lobby = lobbyAction(memoryStore.lobby, req.body?.state || {}, activeMaps);
      res.json(getMemoryAppData());
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/parse-scoreboard', async (req, res, next) => {
  try {
    const payload = req.body || {};
    requireAdmin(payload.pin);

    const rawImages = Array.isArray(payload.images)
      ? payload.images.filter((x) => typeof x === 'string' && x.trim())
      : payload.image
        ? [String(payload.image)]
        : [];

    if (!rawImages.length) {
      throw createError('حداقل یک تصویر اسکوربورد انتخاب کنید.', 400);
    }
    if (rawImages.length > 2) {
      throw createError('حداکثر ۲ تصویر (صفحه اول و صفحه Cycle stats) قابل ارسال است.', 400);
    }

    let totalApproxBytes = 0;
    const validatedImages = rawImages.map((item, idx) => {
      const dataUrl = String(item || '').trim();
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        throw createError(`فرمت تصویر شماره ${idx + 1} معتبر نیست. لطفاً PNG، JPG یا WebP آپلود کنید.`, 400);
      }
      const mimeType = match[1];
      const base64Data = match[2];
      const approxBytes = Math.floor((base64Data.length * 3) / 4);
      if (approxBytes > 8 * 1024 * 1024) {
        throw createError(`حجم تصویر شماره ${idx + 1} بیش از ۸ مگابایت است.`, 400);
      }
      totalApproxBytes += approxBytes;
      return { mimeType, base64Data };
    });

    if (totalApproxBytes > 16 * 1024 * 1024) {
      throw createError('مجموع حجم تصاویر بیش از حد مجاز است (حداکثر ۱۶ مگابایت).', 400);
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw createError('کلید GEMINI_API_KEY در تنظیمات سرور (Settings > Secrets) ثبت نشده است.', 503);
    }

    const knownPlayers = Array.isArray(payload.knownPlayers)
      ? payload.knownPlayers.map((p) => clean(p, 60)).filter(Boolean).slice(0, 60)
      : [];

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const playerRowSchema = {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        kills: { type: Type.INTEGER },
        deaths: { type: Type.INTEGER },
        assists: { type: Type.INTEGER },
        hs: { type: Type.INTEGER },
        damage: { type: Type.INTEGER },
        adr: { type: Type.NUMBER },
        ef: { type: Type.INTEGER },
        ud: { type: Type.INTEGER },
        mvp: { type: Type.INTEGER },
      },
      required: ['name', 'kills', 'deaths', 'assists', 'hs', 'damage', 'adr', 'ef', 'ud', 'mvp'],
    };

    const promptText = [
      `You are reading ${validatedImages.length === 2 ? 'two screenshots' : 'a screenshot'} of the SAME Counter-Strike 2 (CS2) end-of-match scoreboard.`,
      'CS2 splits match stats across two views using the "Cycle stats" button:',
      '- Standard view shows columns: Kills, Deaths, Assists, HS%, DMG.',
      '- Cycle stats view shows columns: MVPs, UD (Utility Damage), EF (Enemies Flashed), KDR, ADR, DMG.',
      'The user may upload both screenshots in ANY order (Standard first + Cycle stats second, or Cycle stats first + Standard second), or only one screenshot.',
      'Your task is to read all visible columns accurately and merge every player across the images into ONE unified JSON object.',
      'Strict rules:',
      '1. Top team section in the scoreboard is team1 (team1Score and team1Players). Bottom team section is team2 (team2Score and team2Players).',
      '2. Cross-match each player across the two screenshots using their team section (top vs bottom), row order, player name, and the shared DMG column (which appears in both views). Output each player ONCE in team1Players or team2Players with all merged fields.',
      '3. Read exact numbers for: name (exact in-game text including clan tag if shown; if a player name is completely unreadable/obscured, output "" for name instead of guessing, while STILL extracting all numeric stats for that row), kills (Kills), deaths (Deaths), assists (Assists), hs (HS% integer 0-100 without % sign), damage (DMG total damage integer), adr (ADR number), ef (EF integer), ud (UD integer), mvp (integer).',
      '4. CRITICAL for MVPs column in Cycle stats view: each star icon has a small white superscript digit at its top-right corner (e.g. star with 3 = 3, star with 4 = 4, star with 2 = 2, star with 1 = 1). If the MVPs cell is completely empty (no star), output 0. Never ignore the superscript digit!',
      '5. Normalize mapName if visible to one of: Dust II, Mirage, Train, Nuke, Overpass, Inferno, Ancient, Cache, Anubis. Otherwise empty string "".',
      '6. Set detectedStandardPage=true if Kills/Deaths/Assists/HS% columns are visible in at least one image; set detectedCycleStatsPage=true if MVPs/UD/EF/ADR columns are visible in at least one image.',
      '7. If a column is missing (for instance only one of the two pages was uploaded), output 0 for those unseen fields and add one concise Persian sentence in warnings noting which scoreboard page/columns were not visible. If both views are present and readable, keep warnings empty [].',
      knownPlayers.length
        ? `8. Known community player names for reference to disambiguate blurry characters (only use to resolve noisy OCR letters, preserve actual scoreboard names): ${knownPlayers.join(', ')}.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const contents = [
      ...validatedImages.map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.base64Data } })),
      { text: promptText },
    ];

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            mapName: { type: Type.STRING },
            team1Score: { type: Type.INTEGER },
            team2Score: { type: Type.INTEGER },
            team1Label: { type: Type.STRING },
            team2Label: { type: Type.STRING },
            detectedStandardPage: { type: Type.BOOLEAN },
            detectedCycleStatsPage: { type: Type.BOOLEAN },
            team1Players: { type: Type.ARRAY, items: playerRowSchema },
            team2Players: { type: Type.ARRAY, items: playerRowSchema },
            warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'mapName',
            'team1Score',
            'team2Score',
            'detectedStandardPage',
            'detectedCycleStatsPage',
            'team1Players',
            'team2Players',
            'warnings',
          ],
        },
      },
    });

    const rawText = typeof response.text === 'string' ? response.text : '';
    const parsed = safeJson(rawText, null);
    if (!parsed || typeof parsed !== 'object') {
      throw createError('تشخیص ساختار اسکوربورد از این تصاویر ناموفق بود.', 422);
    }

    const mapRaw = clean(parsed.mapName, 40).toLowerCase().replace(/^de_/, '').trim();
    const mapAliases = {
      dust2: 'Dust II',
      'dust 2': 'Dust II',
      'dust ii': 'Dust II',
      mirage: 'Mirage',
      train: 'Train',
      nuke: 'Nuke',
      overpass: 'Overpass',
      inferno: 'Inferno',
      ancient: 'Ancient',
      cache: 'Cache',
      anubis: 'Anubis',
    };
    const resolvedMapName =
      mapAliases[mapRaw] ||
      DEFAULT_MAPS.find((m) => m.name.toLowerCase() === mapRaw)?.name ||
      clean(parsed.mapName, 40);

    const team1Score = Math.round(num(parsed.team1Score));
    const team2Score = Math.round(num(parsed.team2Score));
    const totalRounds = team1Score + team2Score;

    const sanitizePlayer = (p) => {
      const damage = Math.round(num(p?.damage));
      let adr = Math.round(num(p?.adr) * 10) / 10;
      if (adr === 0 && damage > 0 && totalRounds > 0) {
        adr = Math.round((damage / totalRounds) * 10) / 10;
      }
      return {
        name: clean(p?.name, 60),
        kills: Math.max(0, Math.round(num(p?.kills))),
        deaths: Math.max(0, Math.round(num(p?.deaths))),
        assists: Math.max(0, Math.round(num(p?.assists))),
        hs: Math.max(0, Math.min(100, Math.round(num(p?.hs)))),
        damage: Math.max(0, damage),
        adr: Math.max(0, adr),
        ef: Math.max(0, Math.round(num(p?.ef))),
        ud: Math.max(0, Math.round(num(p?.ud))),
        mvp: Math.max(0, Math.round(num(p?.mvp))),
      };
    };

    res.json({
      mapName: resolvedMapName,
      team1Score,
      team2Score,
      team1Label: clean(parsed.team1Label, 40),
      team2Label: clean(parsed.team2Label, 40),
      detectedPages: {
        standard: Boolean(parsed.detectedStandardPage),
        cycleStats: Boolean(parsed.detectedCycleStatsPage),
      },
      team1Players: (Array.isArray(parsed.team1Players) ? parsed.team1Players : []).map(sanitizePlayer).filter((p) => p.name || p.kills || p.deaths || p.assists || p.damage || p.adr || p.ef || p.ud || p.mvp || p.hs),
      team2Players: (Array.isArray(parsed.team2Players) ? parsed.team2Players : []).map(sanitizePlayer).filter((p) => p.name || p.kills || p.deaths || p.assists || p.damage || p.adr || p.ef || p.ud || p.mvp || p.hs),
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings.map((w) => clean(w, 220)).filter(Boolean) : [],
    });
  } catch (err) {
    next(err);
  }
});

const aiCache = new Map();
const aiInFlight = new Map();
const aiRateBuckets = new Map();
let appDataSnapshot = null;
let appDataSnapshotAt = 0;

function setAppDataSnapshot(data) {
  appDataSnapshot = data;
  appDataSnapshotAt = Date.now();
}

function invalidateAiCache() {
  aiCache.clear();
  appDataSnapshot = null;
  appDataSnapshotAt = 0;
}

function checkAiRateLimit(req) {
  const key = String(req.headers['x-forwarded-for'] || req.ip || 'anon').split(',')[0].trim();
  const now = Date.now();
  const prev = (aiRateBuckets.get(key) || []).filter((ts) => now - ts < 60_000);
  if (prev.length >= 24) {
    throw createError('تعداد درخواست‌های تحلیل هوشمند در دقیقه زیاد بوده است؛ چند ثانیه دیگر دوباره تلاش کنید.', 429);
  }
  prev.push(now);
  aiRateBuckets.set(key, prev);
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw createError('کلید GEMINI_API_KEY در تنظیمات سرور (Settings > Secrets) ثبت نشده است.', 503);
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isRetryableGeminiError(err) {
  const msg = String(err?.message || '');
  const status = Number(err?.status || err?.code || 0);
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|quota|rate limit|timeout|timed out|ECONNRESET|ETIMEDOUT/i.test(msg)
  );
}

function mapGeminiError(err) {
  const msg = String(err?.message || '');
  const status = Number(err?.status || err?.code || 0);
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    return createError('سهمیه موقت هوش مصنوعی پر شده است؛ لطفاً چند لحظه بعد دوباره امتحان کنید.', 429);
  }
  if (status === 503 || /UNAVAILABLE|high demand|overloaded|timed out|timeout/i.test(msg)) {
    return createError('سرویس هوش مصنوعی موقتاً شلوغ است یا پاسخ با تاخیر مواجه شد؛ چند لحظه بعد دوباره تلاش کنید.', 503);
  }
  if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
    return createError('کلید API هوش مصنوعی معتبر نیست یا دسترسی ندارد؛ تنظیمات Secrets را بررسی کنید.', 403);
  }
  return createError('خطا در دریافت پاسخ از سرویس هوش مصنوعی؛ لطفاً دوباره تلاش کنید.', status >= 400 && status < 600 ? status : 502);
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(createError(label || 'Request timed out', 503));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

async function loadCurrentAppData() {
  const token = await getServiceAccessToken();
  if (!token) return getMemoryAppData();
  if (appDataSnapshot && Date.now() - appDataSnapshotAt < 60_000) {
    return appDataSnapshot;
  }
  const fresh = await getAppDataFromSheets(token);
  setAppDataSnapshot(fresh);
  return fresh;
}

function matchMatchesScope(match, categoryId, mapId, dataMaps) {
  if (categoryId === '__none__' && match.categoryId) return false;
  if (categoryId && categoryId !== '__none__' && String(match.categoryId || '') !== String(categoryId)) return false;
  if (mapId) {
    const mapObj = (dataMaps || []).find((m) => String(m.id) === String(mapId));
    const targetName = mapObj?.name || '';
    if (String(match.mapId) !== String(mapId) && (!targetName || match.mapName !== targetName)) return false;
  }
  return true;
}

function computePlayerTacticalProfile(data, playerId, categoryId = '', mapId = '') {
  const player = (data.players || []).find((p) => String(p.id) === String(playerId));
  if (!player) throw createError('بازیکن مورد نظر یافت نشد.', 404);

  const scopedMatches = (data.matches || []).filter((m) => matchMatchesScope(m, categoryId, mapId, data.maps));
  const playerTeam = (data.teams || []).find((t) => String(t.id) === String(player.teamId));

  let games = 0, wins = 0, kills = 0, deaths = 0, assists = 0, damage = 0, adrSum = 0, hsSum = 0, ef = 0, ud = 0, mvp = 0, scoreSum = 0;
  const recentGames = [];
  const byMap = new Map();

  let lobbyGames = 0, lobbyKills = 0, lobbyDeaths = 0, lobbyAssists = 0, lobbyDamage = 0, lobbyAdrSum = 0, lobbyHsSum = 0, lobbyEf = 0, lobbyUd = 0, lobbyScoreSum = 0;

  scopedMatches.forEach((m) => {
    const stats = Array.isArray(m.stats) ? m.stats : [];
    stats.forEach((s) => {
      if (!s || !s.playerId) return;
      const gScore = scoreForMatchServer(s);
      lobbyGames += 1;
      lobbyKills += num(s.kills);
      lobbyDeaths += num(s.deaths);
      lobbyAssists += num(s.assists);
      lobbyDamage += num(s.damage);
      lobbyAdrSum += num(s.adr);
      lobbyHsSum += Math.min(100, num(s.hs));
      lobbyEf += num(s.ef);
      lobbyUd += num(s.ud);
      lobbyScoreSum += gScore;

      if (String(s.playerId) !== String(player.id)) return;
      games += 1;
      const won = m.winnerId && String(m.winnerId) === String(s.teamId);
      if (won) wins += 1;
      const gKills = num(s.kills);
      const gDeaths = num(s.deaths);
      const gAssists = num(s.assists);
      const gHs = Math.min(100, num(s.hs));
      const gDmg = num(s.damage);
      const gAdr = num(s.adr);
      const gEf = num(s.ef);
      const gUd = num(s.ud);
      const gMvp = mvpVal(s.mvp);

      kills += gKills;
      deaths += gDeaths;
      assists += gAssists;
      hsSum += gHs;
      damage += gDmg;
      adrSum += gAdr;
      ef += gEf;
      ud += gUd;
      mvp += gMvp;
      scoreSum += gScore;

      const mLabel = clean(m.mapName, 40) || 'Unknown';
      const mapCur = byMap.get(mLabel) || { mapName: mLabel, games: 0, wins: 0, kills: 0, deaths: 0, adrSum: 0, scoreSum: 0 };
      mapCur.games += 1;
      if (won) mapCur.wins += 1;
      mapCur.kills += gKills;
      mapCur.deaths += gDeaths;
      mapCur.adrSum += gAdr;
      mapCur.scoreSum += gScore;
      byMap.set(mLabel, mapCur);

      recentGames.push({
        date: String(m.date || '').slice(0, 10),
        mapName: mLabel,
        scoreline: `${num(m.score1)}:${num(m.score2)}`,
        won: Boolean(won),
        kills: gKills,
        deaths: gDeaths,
        assists: gAssists,
        hsPct: Math.round(gHs),
        adr: Math.round(gAdr * 10) / 10,
        ef: gEf,
        ud: gUd,
        mvp: gMvp,
        rating: gScore,
      });
    });
  });

  if (!games) {
    throw createError('برای این بازیکن در فیلتر انتخاب‌شده مسابقه‌ای ثبت نشده است؛ برای تحلیل تاکتیکی حداقل یک بازی لازم است.', 400);
  }

  const kd = Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;
  const avgScore = Math.round((scoreSum / games) * 10) / 10;
  const adrAvg = Math.round((adrSum / games) * 10) / 10;
  const hsPct = Math.round(hsSum / games);
  const winRate = Math.round((wins / games) * 100);
  const efPerGame = Math.round((ef / games) * 10) / 10;
  const udPerGame = Math.round((ud / games) * 10) / 10;
  const assistsPerGame = Math.round((assists / games) * 10) / 10;

  const lobbyAverages = lobbyGames ? {
    avgScore: Math.round((lobbyScoreSum / lobbyGames) * 10) / 10,
    kd: Math.round((lobbyDeaths > 0 ? lobbyKills / lobbyDeaths : lobbyKills) * 100) / 100,
    adrAvg: Math.round((lobbyAdrSum / lobbyGames) * 10) / 10,
    hsPct: Math.round(lobbyHsSum / lobbyGames),
    efPerGame: Math.round((lobbyEf / lobbyGames) * 10) / 10,
    udPerGame: Math.round((lobbyUd / lobbyGames) * 10) / 10,
    assistsPerGame: Math.round((lobbyAssists / lobbyGames) * 10) / 10,
  } : null;

  const mapBreakdown = Array.from(byMap.values())
    .map((m) => ({
      mapName: m.mapName,
      games: m.games,
      winRate: Math.round((m.wins / m.games) * 100),
      kd: Math.round((m.deaths > 0 ? m.kills / m.deaths : m.kills) * 100) / 100,
      adrAvg: Math.round((m.adrSum / m.games) * 10) / 10,
      avgScore: Math.round((m.scoreSum / m.games) * 10) / 10,
    }))
    .sort((a, b) => b.avgScore - a.avgScore || b.games - a.games);

  const catObj = categoryId && categoryId !== '__none__'
    ? (data.categories || []).find((c) => String(c.id) === String(categoryId))
    : null;
  const mapObj = mapId ? (data.maps || []).find((m) => String(m.id) === String(mapId)) : null;
  const scopeParts = [
    categoryId === '__none__' ? 'بازی‌های بدون دسته' : (catObj ? `دسته: ${catObj.name}` : 'کل دسته‌ها'),
    mapObj ? `مپ: ${mapObj.name}` : 'همه مپ‌ها',
  ];

  return {
    player: {
      id: String(player.id),
      name: clean(player.name, 60),
      teamName: clean(playerTeam?.name || '', 60) || 'بدون تیم پایه',
    },
    scopeLabel: scopeParts.join(' · '),
    statsSummary: {
      games,
      wins,
      winRate,
      avgScore,
      kd,
      hsPct,
      adrAvg,
      assists,
      assistsPerGame,
      damage,
      ef,
      efPerGame,
      ud,
      udPerGame,
      mvp,
    },
    lobbyAverages,
    mapBreakdown,
    recentGames: recentGames.slice(-5),
  };
}

async function loadPlayerAccountsForAuth() {
  const token = await getServiceAccessToken();
  if (!token) return memoryStore.playerAccounts;
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }
  const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:D')}`);
  return parseSheetRows(res.values || []);
}

async function requirePlayerAuth(req) {
  const authHeader = String(req.headers?.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const playerId = verifyPlayerToken(bearer);
  if (!playerId) {
    throw createError('برای دسترسی به بخش‌های هوش مصنوعی، ابتدا وارد حساب کاربری بازیکن خود شوید.', 401);
  }
  const data = await loadCurrentAppData();
  const player = (data.players || []).find((p) => String(p.id) === String(playerId) && p.hasAccount);
  if (!player) {
    throw createError('نشست کاربری معتبر نیست یا حساب بازیکن غیرفعال شده است؛ لطفاً دوباره وارد شوید.', 401);
  }
  return {
    player,
    data,
  };
}

app.post('/api/player/login', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const username = canonicalUsername(req.body?.username);
    const password = String(req.body?.password ?? '');
    if (!username || !password) {
      throw createError('نام کاربری و رمز عبور را وارد کنید.', 400);
    }

    const accounts = await loadPlayerAccountsForAuth();
    const matched = (accounts || []).find(
      (a) => canonicalUsername(a.username) === username
    );
    if (!matched || !verifyPassword(password, matched.passwordHash)) {
      throw createError('نام کاربری یا رمز عبور اشتباه است.', 401);
    }

    const data = await loadCurrentAppData();
    const player = (data.players || []).find(
      (p) => String(p.id) === String(matched.playerId) && p.hasAccount
    );
    if (!player) {
      throw createError('حساب کاربری این بازیکن یافت نشد.', 401);
    }

    const token = signPlayerToken(player.id);
    res.json({
      token,
      player: {
        id: String(player.id),
        name: clean(player.name, 60),
        teamId: String(player.teamId || ''),
        image: String(player.image || ''),
        username: matched.username,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/player/me', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    res.json({
      player: {
        id: String(auth.player.id),
        name: clean(auth.player.name, 60),
        teamId: String(auth.player.teamId || ''),
        image: String(auth.player.image || ''),
        username: auth.player.username || '',
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai/player-analysis', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    checkAiRateLimit(req);
    const payload = req.body || {};
    const playerId = clean(payload.playerId, 80);
    const categoryId = clean(payload.categoryId, 80);
    const mapId = clean(payload.mapId, 80);
    const force = Boolean(payload.force);
    if (!playerId) throw createError('شناسه بازیکن الزامی است.', 400);

    const cacheKey = `analysis:${playerId}:${categoryId}:${mapId}`;
    if (!force && aiCache.has(cacheKey)) {
      return res.json({ ...aiCache.get(cacheKey), cached: true });
    }

    if (!force && aiInFlight.has(cacheKey)) {
      const sharedResult = await aiInFlight.get(cacheKey);
      return res.json({ ...sharedResult, cached: true });
    }

    const workPromise = (async () => {
      const data = auth.data || (await loadCurrentAppData());
      const profile = computePlayerTacticalProfile(data, playerId, categoryId, mapId);
      const compactProfile = {
        ...profile,
        mapBreakdown: (profile.mapBreakdown || []).slice(0, 5),
        recentGames: (profile.recentGames || []).slice(-3),
      };
      const ai = getGeminiClient();

      const promptText = [
        'CS2 tactical coach analysis in concise, serious, quantitative Persian (فارسی رسمی و فنی CS2). No emojis or fluff.',
        'Compare player metrics directly with lobbyAverages, assign best 5v5 primaryRole and secondaryRole, and keep each bullet crisp (8-14 words) with exact numbers.',
        `Context: ${JSON.stringify(compactProfile)}`,
      ].join('\n');

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          primaryRole: { type: Type.STRING, description: 'Main CS2 role + short Persian label, e.g. Entry Fragger (تهاجمی خط مقدم)' },
          secondaryRole: { type: Type.STRING, description: 'Backup CS2 role for team balancing' },
          roleFitScore: { type: Type.INTEGER, description: 'Role fit percentage 55-99' },
          playstyleTitle: { type: Type.STRING, description: 'Short 3-5 word Persian tactical classification' },
          roleSummary: { type: Type.STRING, description: '2 short Persian sentences tying role to stats vs lobby' },
          statisticalBenchmarks: { type: Type.ARRAY, items: { type: Type.STRING }, description: '3 short numeric Persian comparisons vs lobby' },
          strengths: { type: Type.ARRAY, items: { type: Type.STRING }, description: '3 short statistical strengths in Persian' },
          improvements: { type: Type.ARRAY, items: { type: Type.STRING }, description: '3 short measurable tactical gaps in Persian' },
          drillPlan: { type: Type.ARRAY, items: { type: Type.STRING }, description: '3 short CS2 training/execution actions in Persian' },
          bestMapNote: { type: Type.STRING, description: '1-2 short Persian sentences on map performance' },
        },
        required: [
          'primaryRole',
          'secondaryRole',
          'roleFitScore',
          'playstyleTitle',
          'roleSummary',
          'statisticalBenchmarks',
          'strengths',
          'improvements',
          'drillPlan',
          'bestMapNote',
        ],
      };

      const attempts = [
        { model: 'gemini-3.5-flash-lite', timeoutMs: 8500, delayMs: 0, useLowThinking: false },
        { model: 'gemini-4-hydrogen', timeoutMs: 9500, delayMs: 250, useLowThinking: true },
        { model: 'gemini-3.5-flash-lite', timeoutMs: 9500, delayMs: 700, useLowThinking: false },
      ];

      let response = null;
      let lastErr = null;
      for (const att of attempts) {
        if (att.delayMs) {
          await new Promise((r) => setTimeout(r, att.delayMs));
        }
        try {
          const cfg = {
            systemInstruction:
              'You are a serious CS2 esports tactical analyst. Output concise valid JSON matching the schema in crisp, technical Persian.',
            responseMimeType: 'application/json',
            responseSchema,
          };
          if (att.useLowThinking) {
            cfg.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
          }
          response = await withTimeout(
            ai.models.generateContent({
              model: att.model,
              contents: [{ text: promptText }],
              config: cfg,
            }),
            att.timeoutMs,
            'Gemini request timed out'
          );
          break;
        } catch (err) {
          lastErr = err;
          if (!isRetryableGeminiError(err)) {
            throw mapGeminiError(err);
          }
        }
      }

      if (!response) {
        throw mapGeminiError(lastErr);
      }

      const parsed = safeJson(typeof response?.text === 'string' ? response.text : '', null);
      if (!parsed || typeof parsed !== 'object' || !parsed.primaryRole) {
        throw createError('تولید تحلیل هوشمند بازیکن ناموفق بود؛ لطفاً دوباره تلاش کنید.', 502);
      }

      const result = {
        cached: false,
        generatedAt: new Date().toISOString(),
        playerId: profile.player.id,
        playerName: profile.player.name,
        scopeLabel: profile.scopeLabel,
        statsSummary: profile.statsSummary,
        lobbyAverages: profile.lobbyAverages,
        analysis: {
          primaryRole: clean(parsed.primaryRole, 80),
          secondaryRole: clean(parsed.secondaryRole, 80),
          roleFitScore: Math.max(50, Math.min(99, Math.round(num(parsed.roleFitScore) || 78))),
          playstyleTitle: clean(parsed.playstyleTitle, 90),
          roleSummary: clean(parsed.roleSummary, 420),
          statisticalBenchmarks: (Array.isArray(parsed.statisticalBenchmarks) ? parsed.statisticalBenchmarks : []).map((x) => clean(x, 220)).filter(Boolean).slice(0, 4),
          strengths: (Array.isArray(parsed.strengths) ? parsed.strengths : []).map((x) => clean(x, 220)).filter(Boolean).slice(0, 4),
          improvements: (Array.isArray(parsed.improvements) ? parsed.improvements : []).map((x) => clean(x, 220)).filter(Boolean).slice(0, 4),
          drillPlan: (Array.isArray(parsed.drillPlan) ? parsed.drillPlan : []).map((x) => clean(x, 220)).filter(Boolean).slice(0, 4),
          bestMapNote: clean(parsed.bestMapNote, 320),
        },
      };

      aiCache.set(cacheKey, result);
      return result;
    })();

    aiInFlight.set(cacheKey, workPromise);
    try {
      const result = await workPromise;
      res.json(result);
    } finally {
      aiInFlight.delete(cacheKey);
    }
  } catch (err) {
    next(err);
  }
});

function formatFaDateServer(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr).slice(0, 10);
  try {
    return d.toLocaleDateString('fa-IR');
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function buildChatbotSiteContext(data, authPlayer) {
  const teams = Array.isArray(data.teams) ? data.teams : [];
  const maps = Array.isArray(data.maps) ? data.maps : [];
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const players = Array.isArray(data.players) ? data.players : [];
  const matches = Array.isArray(data.matches) ? data.matches : [];
  const rounds = Array.isArray(data.rounds) ? data.rounds : [];
  const medals = Array.isArray(data.medals) ? data.medals : [];

  const teamNameById = new Map(teams.map((t) => [String(t.id), clean(t.name, 60)]));
  const catNameById = new Map(categories.map((c) => [String(c.id), clean(c.name, 80)]));
  const playerById = new Map(players.map((p) => [String(p.id), p]));

  const resolveTeamName = (tid, fallback = '') =>
    teamNameById.get(String(tid || '')) || clean(fallback, 60) || (tid ? String(tid) : '—');
  const resolvePlayerName = (pid) =>
    clean(playerById.get(String(pid || ''))?.name || '', 60) || String(pid || 'ناشناس');

  const careerMap = new Map();
  players.forEach((p) => {
    careerMap.set(String(p.id), {
      playerId: String(p.id),
      name: clean(p.name, 60),
      defaultTeam: p.teamId ? resolveTeamName(p.teamId) : 'بدون تیم',
      games: 0,
      wins: 0,
      kills: 0,
      deaths: 0,
      assists: 0,
      damage: 0,
      adrSum: 0,
      hsSum: 0,
      ef: 0,
      ud: 0,
      mvp: 0,
      ratingSum: 0,
    });
  });

  const roundCountsByMatch = new Map();
  rounds.forEach((r) => {
    const mid = String(r?.matchId || '');
    const wid = String(r?.winnerId || '');
    if (!mid || !wid) return;
    const entry = roundCountsByMatch.get(mid) || {};
    entry[wid] = (entry[wid] || 0) + 1;
    roundCountsByMatch.set(mid, entry);
  });

  const myMapAgg = new Map();
  const myMatches = [];

  const compactMatchesAll = matches.map((m, idx) => {
    const stats = Array.isArray(m.stats) ? m.stats : [];
    const catName = m.categoryId ? catNameById.get(String(m.categoryId)) || String(m.categoryId) : 'بدون دسته';
    const t1Name = resolveTeamName(m.team1Id, m.team1Name);
    const t2Name = resolveTeamName(m.team2Id, m.team2Name);
    const wName = m.winnerId ? resolveTeamName(m.winnerId) : 'مساوی / نامشخص';
    const dateISO = String(m.date || '').slice(0, 10);
    const dateFa = formatFaDateServer(m.date);
    const rMap = roundCountsByMatch.get(String(m.id)) || {};

    const lineItems = stats
      .filter((s) => s && s.playerId)
      .map((s) => {
        const pid = String(s.playerId);
        const k = num(s.kills);
        const d = num(s.deaths);
        const a = num(s.assists);
        const hs = Math.round(Math.min(100, num(s.hs)));
        const dmg = num(s.damage);
        const adr = Math.round(num(s.adr) * 10) / 10;
        const ef = num(s.ef);
        const ud = num(s.ud);
        const mvp = mvpVal(s.mvp);
        const rating = scoreForMatchServer(s);
        const won = Boolean(m.winnerId && String(m.winnerId) === String(s.teamId));

        if (!careerMap.has(pid)) {
          careerMap.set(pid, {
            playerId: pid,
            name: resolvePlayerName(pid),
            defaultTeam: 'نامشخص',
            games: 0,
            wins: 0,
            kills: 0,
            deaths: 0,
            assists: 0,
            damage: 0,
            adrSum: 0,
            hsSum: 0,
            ef: 0,
            ud: 0,
            mvp: 0,
            ratingSum: 0,
          });
        }
        const c = careerMap.get(pid);
        c.games += 1;
        if (won) c.wins += 1;
        c.kills += k;
        c.deaths += d;
        c.assists += a;
        c.damage += dmg;
        c.adrSum += adr;
        c.hsSum += hs;
        c.ef += ef;
        c.ud += ud;
        c.mvp += mvp;
        c.ratingSum += rating;

        if (pid === String(authPlayer.id)) {
          const mapLabel = clean(m.mapName, 40) || 'Unknown';
          const mc = myMapAgg.get(mapLabel) || { map: mapLabel, games: 0, wins: 0, k: 0, d: 0, a: 0, ratingSum: 0 };
          mc.games += 1;
          if (won) mc.wins += 1;
          mc.k += k;
          mc.d += d;
          mc.a += a;
          mc.ratingSum += rating;
          myMapAgg.set(mapLabel, mc);

          myMatches.push({
            matchNo: idx + 1,
            matchId: String(m.id),
            dateISO,
            dateFa,
            category: catName,
            map: mapLabel,
            scoreline: `${num(m.score1)}:${num(m.score2)}`,
            myTeam: resolveTeamName(s.teamId),
            won,
            k,
            d,
            a,
            hs,
            dmg,
            adr,
            ef,
            ud,
            mvp,
            rating,
          });
        }

        return {
          playerId: pid,
          player: resolvePlayerName(pid),
          team: resolveTeamName(s.teamId),
          k,
          d,
          a,
          hs,
          dmg,
          adr,
          ef,
          ud,
          mvp,
          rating,
        };
      });

    return {
      matchNo: idx + 1,
      matchId: String(m.id),
      dateISO,
      dateFa,
      category: catName,
      map: clean(m.mapName, 40) || '—',
      team1: t1Name,
      team2: t2Name,
      score1: num(m.score1),
      score2: num(m.score2),
      winner: wName,
      notes: clean(m.notes, 180) || '',
      roundsRecorded: Object.keys(rMap).length
        ? { [t1Name]: rMap[String(m.team1Id)] || 0, [t2Name]: rMap[String(m.team2Id)] || 0 }
        : null,
      stats: lineItems,
    };
  });

  const maxMatchesInPrompt = 100;
  let includedMatches = compactMatchesAll;
  if (compactMatchesAll.length > maxMatchesInPrompt) {
    const myIds = new Set(myMatches.map((x) => x.matchId));
    const recentSlice = compactMatchesAll.slice(-80);
    const recentIds = new Set(recentSlice.map((x) => x.matchId));
    const extraMyMatches = compactMatchesAll.filter((x) => myIds.has(x.matchId) && !recentIds.has(x.matchId));
    includedMatches = [...extraMyMatches, ...recentSlice];
  }

  const playersCareer = Array.from(careerMap.values()).map((c) => {
    const playerMedalCount = medals.filter((md) => String(md.playerId) === c.playerId).length;
    return {
      playerId: c.playerId,
      name: c.name,
      defaultTeam: c.defaultTeam,
      games: c.games,
      wins: c.wins,
      winRatePct: c.games ? Math.round((c.wins / c.games) * 100) : 0,
      kills: c.kills,
      deaths: c.deaths,
      kd: Math.round((c.deaths ? c.kills / c.deaths : c.kills) * 100) / 100,
      assists: c.assists,
      hsAvgPct: c.games ? Math.round(c.hsSum / c.games) : 0,
      damage: c.damage,
      adrAvg: c.games ? Math.round((c.adrSum / c.games) * 10) / 10 : 0,
      ef: c.ef,
      ud: c.ud,
      mvp: c.mvp,
      avgRating: c.games ? Math.round((c.ratingSum / c.games) * 10) / 10 : 0,
      recordedMedals: playerMedalCount,
    };
  });

  const medalTitles = {
    match_mvp: 'Match MVP',
    match_headshot_ace: 'Headshot Ace',
    utility_impact: 'Utility Impact',
    fartang_weekly_mvp: 'MVP هفته فرتنگ',
    bahare_weekly_mvp: 'MVP هفته بهاره',
    kd_specialist: 'K/D Specialist هفته',
    assist_leader: 'Assist Leader هفته',
  };

  const compactMedals = medals.slice(-120).map((md) => ({
    scope: md.scope,
    medal: medalTitles[md.medalKey] || md.medalKey,
    player: resolvePlayerName(md.playerId),
    ref: clean(md.refLabel, 60),
    date: formatFaDateServer(md.refDate),
    value: clean(md.valueLabel, 40),
  }));

  const myCareer = playersCareer.find((p) => p.playerId === String(authPlayer.id)) || null;
  const lobby = data.lobbyState || {};
  const mapNameById = new Map(maps.map((m) => [String(m.id), clean(m.name, 40)]));

  return {
    siteStatsTotals: {
      totalPlayers: players.length,
      totalMatches: matches.length,
      matchesIncludedInList: includedMatches.length,
      totalCategories: categories.length,
      activeMaps: maps.filter((m) => m.active !== false).map((m) => clean(m.name, 40)),
      teams: teams.map((t) => clean(t.name, 60)),
      categories: categories.map((c) => ({
        name: clean(c.name, 80),
        description: clean(c.description, 160),
        matchCount: matches.filter((m) => String(m.categoryId || '') === String(c.id)).length,
      })),
    },
    currentPlayer: {
      playerId: String(authPlayer.id),
      name: clean(authPlayer.name, 60),
      username: authPlayer.username || '',
      career: myCareer,
      mapBreakdown: Array.from(myMapAgg.values()).map((x) => ({
        map: x.map,
        games: x.games,
        wins: x.wins,
        kd: Math.round((x.d ? x.k / x.d : x.k) * 100) / 100,
        assists: x.a,
        avgRating: x.games ? Math.round((x.ratingSum / x.games) * 10) / 10 : 0,
      })),
      matches: myMatches,
    },
    playersCareer,
    matches: includedMatches,
    medals: compactMedals,
    lobbyState: {
      draftMode: lobby.mode || '',
      draftStep: lobby.step || '',
      draftResultMaps: Array.isArray(lobby.result)
        ? lobby.result.map((id) => mapNameById.get(String(id)) || id)
        : [],
      teamAssignment: lobby.teamAssignment
        ? {
            teamA: (lobby.teamAssignment.teamA || []).map(resolvePlayerName),
            teamB: (lobby.teamAssignment.teamB || []).map(resolvePlayerName),
            balancePct: lobby.teamAssignment.balancePct || 0,
            weekLabel: lobby.teamAssignment.weekLabel || '',
          }
        : null,
    },
  };
}

app.post('/api/ai/chat', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    checkAiRateLimit(req);

    const rawMessage = clean(req.body?.message, 500);
    if (!rawMessage) {
      throw createError('متن پیام را بنویسید.', 400);
    }

    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history = rawHistory
      .slice(-10)
      .map((item) => ({
        role: item?.role === 'assistant' ? 'مربی' : 'بازیکن',
        text: clean(item?.text, 700),
      }))
      .filter((item) => item.text);

    const data = auth.data || (await loadCurrentAppData());
    const contextJson = JSON.stringify(buildChatbotSiteContext(data, auth.player));

    const systemInstruction = [
      'شما مربی تاکتیکی و تحلیلگر آماری رسمی وب‌اپ CS2 Lobby هستید.',
      `بازیکن واردشده که با شما گفتگو می‌کند: «${clean(auth.player.name, 60)}» (شناسه: ${auth.player.id}). هر جا از «من»، «خودم»، «آمارم»، یا «بازی‌هام» پرسید، دقیقاً منظور داده‌های currentPlayer همین بازیکن است.`,
      '',
      '۱. درک مفهومی و عدم وابستگی به املای دقیق:',
      '- به جای تطبیق خشک کلمه‌به‌کلمه، منظور و مفهوم پیام بازیکن را درک کنید (غلط املایی، فینگلیش، تلفظ فارسی، خلاصه‌نویسی یا اصطلاحات عامیانه CS2).',
      '- نگاشت رایج مپ‌ها: نوک / نیوک / ناک = Nuke | میراژ / مراژ = Mirage | داست / داست ۲ / داست تو / دست ۲ = Dust II | اینفرنو / انفرنو / اینفر = Inferno | آنوبیس / انوبیس = Anubis | انشنت / انشینت / اینشنت = Ancient | کش / کچ = Cache | اورپس / اورپاس = Overpass | ترین / ترن = Train | ورتیگو = Vertigo.',
      '- نگاشت رایج آمار و اصطلاحات: کیل / کشتن / فرگ = kills (k) | دث / مرگ = deaths (d) | اسیست / پاس / کمک = assists (a) | هدشات / هد = hs / hsAvgPct | دمیج / آسیب = damage (dmg) | دمیج راند / ای‌دی‌آر = adr / adrAvg | فلش / کور کردن دشمن = ef | یوتیلیتی / نید / نارنجک = ud | امتیاز / نمره / ریتینگ = rating / avgRating | ستاره / ام‌وی‌پی = mvp | وین ریت / نرخ برد = winRatePct.',
      '- نام بازیکن‌ها، تیم‌ها (فرتنگ / Fartang، بهاره / Bahare) و هفته‌ها/دسته‌ها را حتی با نوشتار ناقص یا فارسی/انگلیسی به‌صورت مفهومی با داده‌های سایت تطبیق دهید.',
      '',
      '۲. مدیریت ابهام و شفاف‌سازی تعاملی (Clarification):',
      '- اگر مفهوم سؤال گنگ، مبهم یا چندپهلو بود (مثلاً: «تو اون بازی چطور بودم؟» بدون مشخص‌کردن بازی، یا نامی که به بیش از یک بازیکن/مسابقه/هفته اشاره دارد، یا مشخص نیست آمار شخصی می‌خواهد یا آمار کلی/تیمی یک مپ، یا یک واژهٔ نامشخص شبیه چند مورد واقعی در داده‌هاست):',
      '  • حدس کورکورانه نزنید و تا وقتی گزینه‌های محتمل واقعی در داده‌های سایت وجود دارند، نگویید «اطلاعات موجود نیست».',
      '  • فیلد needsClarification را true بگذارید.',
      '  • در reply خیلی کوتاه و محترمانه بپرسید منظورش دقیقاً کدام مورد است (مثلاً: «منظور شما دقیقاً کدام مورد بود؟ گزینه‌های زیر را تیک بزنید یا منظورتان را بنویسید:»).',
      '  • در options بین ۲ تا ۵ گزینهٔ دقیق و کوتاه که **صرفاً از روی داده‌های واقعی موجود در JSON سایت** ساخته شده‌اند قرار دهید (هر گزینه با id یکتا، label فارسی خوانا، و value شفاف برای ادامهٔ گفتگو).',
      '  • اگر انتخاب همزمان چند گزینه منطقی است (مثل مقایسهٔ چند بازی یا چند شاخص آماری) allowMultiple را true بگذارید، وگرنه false.',
      '- توجه: وقتی کاربر به یک سؤال واضح (حتی با تلفظ فارسی مثل «تو نوک چند تا اسیست دادم؟») پاسخ می‌خواهد و منظور کاملاً روشن است، مستقیماً پاسخ بدهید و needsClarification را false و options را [] بگذارید.',
      '',
      '۳. قوانین قطعی وفاداری به داده (بدون توهم آماری):',
      '- پاسخ‌ها و گزینه‌ها باید **صرفاً و منحصراً** بر اساس داده‌های JSON ارائه‌شده تولید شوند. به هیچ وجه عدد، تاریخ، بازی یا آمار ساختگی نسازید.',
      '- اگر منظور کاربر شفاف است اما هیچ دادهٔ مرتبطی در JSON سایت ثبت نشده است (مثلاً مپی که هنوز بازی ندارد یا بازیکنی که در سایت نیست و شبیه هیچ مورد دیگری هم نیست)، needsClarification را false بگذارید و صریحاً بنویسید: «اطلاعات درخواستی در منابع ثبت‌شدهٔ سایت موجود نیست.»',
      '- لحن پاسخ: کوتاه، دقیق، آماری و جدی با لحن مربی‌گری تاکتیکی CS2 به زبان فارسی. بدون ایموجی و بدون حاشیه‌پردازی.',
    ].join('\n');

    const conversationText = history.length
      ? history.map((h) => `${h.role}: ${h.text}`).join('\n') + `\nبازیکن (${clean(auth.player.name, 60)}): ${rawMessage}`
      : `بازیکن (${clean(auth.player.name, 60)}): ${rawMessage}`;

    const inputPrompt = [
      `داده‌های رسمی سایت (تنها منبع مجاز پاسخ):\n${contextJson}`,
      `گفتگو:\n${conversationText}`,
    ].join('\n\n');

    const chatResponseSchema = {
      type: 'object',
      properties: {
        reply: {
          type: 'string',
          description: 'Concise serious tactical Persian answer or clarifying question (no emojis).',
        },
        needsClarification: {
          type: 'boolean',
          description: 'True only when intent is ambiguous and candidate interpretations exist in site data.',
        },
        allowMultiple: {
          type: 'boolean',
          description: 'True if user can check multiple options together; otherwise false.',
        },
        options: {
          type: 'array',
          description: '2 to 5 concrete grounded options when needsClarification is true; [] otherwise.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string', description: 'Short readable Persian choice to tick' },
              value: { type: 'string', description: 'Explicit clarified prompt when selected' },
            },
            required: ['id', 'label', 'value'],
          },
        },
      },
      required: ['reply', 'needsClarification', 'options'],
    };

    const ai = getGeminiClient();
    const attempts = [
      { model: 'gemini-3.5-flash-lite', timeoutMs: 9000, delayMs: 0, useLowThinking: false },
      { model: 'gemini-4-hydrogen', timeoutMs: 10500, delayMs: 250, useLowThinking: true },
      { model: 'gemini-3.5-flash-lite', timeoutMs: 10000, delayMs: 650, useLowThinking: false },
    ];

    let rawOutput = '';
    let lastErr = null;
    for (const att of attempts) {
      if (att.delayMs) {
        await new Promise((r) => setTimeout(r, att.delayMs));
      }
      try {
        const reqPayload = {
          model: att.model,
          input: inputPrompt,
          system_instruction: systemInstruction,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: chatResponseSchema,
          },
          store: false,
        };
        if (att.useLowThinking) {
          reqPayload.generation_config = { thinking_level: 'low' };
        }
        const interaction = await withTimeout(
          ai.interactions.create(reqPayload),
          att.timeoutMs,
          'Gemini chat timed out'
        );
        const text = typeof interaction?.output_text === 'string' ? interaction.output_text.trim() : '';
        if (text) {
          rawOutput = text;
          break;
        }
        throw createError('پاسخ متنی از مدل دریافت نشد.', 502);
      } catch (err) {
        lastErr = err;
        if (!isRetryableGeminiError(err)) {
          throw mapGeminiError(err);
        }
      }
    }

    if (!rawOutput) {
      throw mapGeminiError(lastErr);
    }

    const parsed = safeJson(rawOutput, null);
    let replyText = '';
    let options = [];
    let needsClarification = false;
    let allowMultiple = false;

    if (parsed && typeof parsed === 'object' && typeof parsed.reply === 'string') {
      replyText = clean(parsed.reply, 1500);
      if (parsed.needsClarification && Array.isArray(parsed.options)) {
        options = parsed.options
          .slice(0, 5)
          .map((opt, idx) => {
            const label = clean(opt?.label, 120);
            const value = clean(opt?.value || label, 260);
            const id = clean(opt?.id || `opt_${idx + 1}`, 32) || `opt_${idx + 1}`;
            return label ? { id, label, value: value || label } : null;
          })
          .filter(Boolean);
      }
      needsClarification = Boolean(parsed.needsClarification) && options.length > 0;
      allowMultiple = Boolean(parsed.allowMultiple);
    } else {
      replyText = clean(rawOutput, 1500);
    }

    if (!replyText) {
      throw createError('پاسخ معتبری از دستیار دریافت نشد.', 502);
    }

    res.json({
      reply: replyText,
      needsClarification,
      allowMultiple,
      options,
      playerId: String(auth.player.id),
      playerName: clean(auth.player.name, 60),
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'مسیر API یافت نشد.' });
});

app.use((err, req, res, next) => {
  const status = err.status || 400;
  res.status(status).json({ error: err.message || 'خطای سرور' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`CS2 Lobby server running at http://0.0.0.0:${PORT}`);
});
