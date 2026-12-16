import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn, spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEMO_EXTRACTOR_DIR = path.join(__dirname, 'demo-extractor');
const DEMO_TEMP_ROOT = '/tmp/cs2-demo-jobs';
const DEMO_MAX_BYTES = 600 * 1024 * 1024;
const DEMO_CHUNK_BYTES = 4 * 1024 * 1024;

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
const SPREADSHEET_ID =
  process.env.GOOGLE_SPREADSHEET_ID || '10vcytT5HBxjuqau3Um5BGbWct0_Ax6ad4o5xIjgS5y0';
const DRIVE_FOLDER_ID =
  process.env.GOOGLE_DRIVE_FOLDER_ID || '1hEQqp3EO7ml3u0P2-S4WM1YG3aKbP8Ny';
const DRIVE_DEMO_FOLDER_ID =
  process.env.GOOGLE_DRIVE_DEMO_FOLDER_ID || '1d5j1HuV8QKATVAqbjrntqLPtywmDqY9E';

const SHEETS_BASE = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}`;
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const DRIVE_DEMO_ROOT_NAME = 'demo-extractor';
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
  demoArchives: 'DemoArchives',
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
  PlayerAccounts: ['playerId', 'username', 'passwordHash', 'updatedAt', 'mustChangePassword'],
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
  ],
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
    let driveReason = '';
    try {
      const json = await res.json();
      detail = json?.error?.message || '';
      driveReason = json?.error?.errors?.[0]?.reason || json?.error?.status || '';
    } catch {
      detail = await res.text().catch(() => '');
    }
    const err = createError(detail || `خطا در ارتباط با ${serviceName}`, res.status);
    err.driveReason = driveReason;
    err.rawDetail = detail;
    throw err;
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

function sanitizeDriveFolderName(value) {
  const s = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 80);
  if (!s || s.length < 2) {
    throw createError('نام پوشه گوگل درایو باید حداقل ۲ کاراکتر معتبر داشته باشد.', 400);
  }
  return s;
}

function escapeDriveQueryValue(str) {
  return String(str ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function findOrCreateDriveFolder(token, folderName, parentId) {
  const safeName = sanitizeDriveFolderName(folderName);
  const q = `name = '${escapeDriveQueryValue(safeName)}' and '${escapeDriveQueryValue(parentId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchRes = await googleApiFetch(
    `${DRIVE_FILES_URL}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    token,
    { method: 'GET' },
    'Google Drive'
  );
  if (Array.isArray(searchRes?.files) && searchRes.files.length) {
    return searchRes.files[0].id;
  }
  const created = await googleApiFetch(
    `${DRIVE_FILES_URL}?fields=id,name&supportsAllDrives=true`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
      }),
    },
    'Google Drive'
  );
  return created.id;
}

async function uploadJsonToDrive(token, { fileName, jsonData, parentId }) {
  const text = typeof jsonData === 'string' ? jsonData : JSON.stringify(jsonData);
  const bytes = Buffer.from(text, 'utf8');
  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId],
    mimeType: 'application/json',
  });

  if (bytes.length < 5 * 1024 * 1024) {
    const boundary = `-------cs2demo-${uid()}`;
    const prefix = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([prefix, bytes, suffix]);

    const res = await fetch(
      `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let parsedErr = null;
      try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
      const msg = parsedErr?.error?.message || errText || String(res.status);
      const e = createError(`خطا در آپلود فایل ${fileName} به گوگل درایو: ${msg}`, res.status);
      e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
      e.rawDetail = errText;
      throw e;
    }
    return res.json();
  }

  const initRes = await fetch(
    `${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id,name,webViewLink&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/json',
        'X-Upload-Content-Length': String(bytes.length),
      },
      body: metadata,
    }
  );
  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(initRes.status);
    const e = createError(`خطا در شروع آپلود فایل ${fileName} به گوگل درایو: ${msg}`, initRes.status);
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    e.rawDetail = errText;
    throw e;
  }
  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) {
    throw createError(`آدرس آپلود گوگل درایو برای ${fileName} دریافت نشد.`, 500);
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': String(bytes.length),
    },
    body: bytes,
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(putRes.status);
    const e = createError(`خطا در ذخیره فایل ${fileName} در گوگل درایو: ${msg}`, putRes.status);
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    e.rawDetail = errText;
    throw e;
  }
  return putRes.json();
}

const demoDriveJsonCache = new Map();
let driveDemoIndexCache = { items: null, at: 0 };

function invalidateDemoCaches() {
  driveDemoIndexCache = { items: null, at: 0 };
  demoDriveJsonCache.clear();
}

async function downloadDriveJsonFile(token, fileId) {
  if (!fileId) return null;
  const localFile = memoryStore.localDemoFiles?.get(String(fileId));
  if (localFile) return localFile;
  if (!token) return null;

  const cached = demoDriveJsonCache.get(String(fileId));
  if (cached && Date.now() - cached.at < 15 * 60_000) {
    return cached.data;
  }

  const res = await fetch(
    `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw createError(`خطا در خواندن فایل دمو از گوگل درایو: ${errText || res.status}`, res.status);
  }
  const parsed = await res.json();
  if (demoDriveJsonCache.size >= 8) {
    const oldestKey = demoDriveJsonCache.keys().next().value;
    if (oldestKey) demoDriveJsonCache.delete(oldestKey);
  }
  demoDriveJsonCache.set(String(fileId), { data: parsed, at: Date.now() });
  return parsed;
}

async function listDriveDemoArchives(token, sheetDemoArchives = []) {
  const fromSheet = (Array.isArray(sheetDemoArchives) ? sheetDemoArchives : []).map((row) => ({
    id: String(row.id || ''),
    folderName: String(row.folderName || ''),
    folderId: String(row.folderId || ''),
    matchFileId: String(row.matchFileId || ''),
    matchFileName: String(row.matchFileName || ''),
    rawFileId: String(row.rawFileId || ''),
    rawFileName: String(row.rawFileName || ''),
    reportFileId: String(row.reportFileId || ''),
    siteMatchId: String(row.siteMatchId || ''),
    mapName: String(row.mapName || ''),
    scoreSummary: String(row.scoreSummary || ''),
    createdAt: String(row.createdAt || ''),
  }));

  if (!token) {
    return fromSheet;
  }

  if (driveDemoIndexCache.items && Date.now() - driveDemoIndexCache.at < 60_000) {
    return driveDemoIndexCache.items;
  }

  try {
    const folders = [];
    const seenFolderIds = new Set();
    const pushFolders = (list) => {
      (Array.isArray(list) ? list : []).forEach((f) => {
        if (f?.id && !seenFolderIds.has(f.id)) {
          seenFolderIds.add(f.id);
          folders.push(f);
        }
      });
    };

    try {
      const directQ = `'${escapeDriveQueryValue(DRIVE_DEMO_FOLDER_ID)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const directRes = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(directQ)}&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      pushFolders(directRes?.files);
    } catch {}

    try {
      const rootQ = `name = '${escapeDriveQueryValue(DRIVE_DEMO_ROOT_NAME)}' and '${escapeDriveQueryValue(DRIVE_FOLDER_ID)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const rootRes = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(rootQ)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      const rootFolder = rootRes?.files?.[0];
      if (rootFolder?.id) {
        const subQ = `'${escapeDriveQueryValue(rootFolder.id)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
        const subRes = await googleApiFetch(
          `${DRIVE_FILES_URL}?q=${encodeURIComponent(subQ)}&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
          token,
          { method: 'GET' },
          'Google Drive'
        );
        pushFolders(subRes?.files);
      }
    } catch {}

    const byFolderId = new Map(fromSheet.filter((x) => x.folderId).map((x) => [x.folderId, { ...x }]));
    const byFolderName = new Map(fromSheet.filter((x) => x.folderName).map((x) => [x.folderName.toLowerCase(), { ...x }]));

    const merged = [...fromSheet];
    const missingFolders = folders.filter(
      (f) => !byFolderId.has(f.id) && !byFolderName.has(String(f.name || '').toLowerCase())
    );

    for (const folder of missingFolders.slice(0, 25)) {
      const filesQ = `'${escapeDriveQueryValue(folder.id)}' in parents and trashed = false`;
      const filesRes = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(filesQ)}&fields=files(id,name,mimeType)&pageSize=20&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      const files = Array.isArray(filesRes?.files) ? filesRes.files : [];
      const matchFile = files.find((x) => String(x.name || '').endsWith('.match.json'));
      const rawFile = files.find((x) => String(x.name || '').endsWith('.raw.json'));
      const reportFile = files.find((x) => String(x.name || '') === 'extraction-report.json');
      if (matchFile || rawFile) {
        merged.push({
          id: `drive-${folder.id}`,
          folderName: folder.name,
          folderId: folder.id,
          matchFileId: matchFile?.id || '',
          matchFileName: matchFile?.name || '',
          rawFileId: rawFile?.id || '',
          rawFileName: rawFile?.name || '',
          reportFileId: reportFile?.id || '',
          siteMatchId: '',
          mapName: '',
          scoreSummary: '',
          createdAt: folder.createdTime || '',
        });
      }
    }

    driveDemoIndexCache = { items: merged, at: Date.now() };
    return merged;
  } catch {
    return fromSheet;
  }
}

const DEMO_JOB_TTL_MS = 24 * 60 * 60 * 1000;
const DEMO_READY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEMO_PIPELINE_MAX_MS = 60 * 60 * 1000;
const DEMO_PIPELINE_STALL_MS = 25 * 60 * 1000;
const DEMO_MAX_READY_CACHE_JOBS = 8;
const DEMO_MAX_TOTAL_CACHE_BYTES = 180 * 1024 * 1024;
const DEMO_BOOTSTRAP_VENV_DIR = '/tmp/cs2-demo-venv';
let demoVenvSetupPromise = null;
const demoJobs = new Map();

function validateDemoJobId(jobId) {
  const id = String(jobId ?? '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw createError('شناسه پردازش دمو معتبر نیست.', 400);
  }
  return id;
}

function sanitizeDemoUploadName(name) {
  const base = path.basename(String(name ?? '').trim());
  if (!/\.(?:dem|bz2)$/i.test(base)) {
    throw createError('فقط فایل با پسوند .dem یا .bz2 (.dem.bz2) مجاز است.', 400);
  }
  const isCompressed = /\.bz2$/i.test(base);
  const stem = base
    .replace(/(?:\.dem)?\.bz2$/i, '')
    .replace(/\.dem$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 48) || 'match';
  const safeDemFileName = `${stem}.dem`;
  const uploadFileName = isCompressed ? `${stem}.dem.bz2` : safeDemFileName;
  return { isCompressed, safeDemFileName, uploadFileName };
}

function computeDemoOverallPct({ isCompressed, stage, stagePct }) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(stagePct) || 0)));
  if (stage === 'ready') return 100;
  if (isCompressed) {
    if (stage === 'uploading') return Math.round(pct * 0.25);
    if (stage === 'decompressing') return 25 + Math.round(pct * 0.20);
    if (stage === 'decoding') return 45 + Math.round(pct * 0.35);
    if (stage === 'generating') return 80 + Math.round(pct * 0.15);
    if (stage === 'finalizing') return 95 + Math.round(pct * 0.05);
  } else {
    if (stage === 'uploading') return Math.round(pct * 0.30);
    if (stage === 'decoding') return 30 + Math.round(pct * 0.48);
    if (stage === 'generating') return 78 + Math.round(pct * 0.17);
    if (stage === 'finalizing') return 95 + Math.round(pct * 0.05);
  }
  return pct;
}

function updateJobProgress(job, { stage, stagePct, detail }) {
  const cleanStage = String(stage || 'decoding');
  const clampedStagePct = Math.max(0, Math.min(100, Math.round(Number(stagePct) || 0)));
  const prev = job.progress || {};
  const stages = { ...(prev.stages || {}) };
  if (cleanStage !== 'error' && cleanStage !== 'ready') {
    stages[cleanStage] = Math.max(Number(stages[cleanStage] || 0), clampedStagePct);
  }
  const computedOverall = computeDemoOverallPct({
    isCompressed: Boolean(job.isCompressed),
    stage: cleanStage,
    stagePct: clampedStagePct,
  });
  const overallPct = cleanStage === 'error'
    ? Number(prev.overallPct || 0)
    : Math.max(Number(prev.overallPct || 0), computedOverall);

  job.progress = {
    stage: cleanStage,
    stagePct: clampedStagePct,
    overallPct,
    detail: clean(detail || prev.detail || '', 220),
    stages,
  };
  job.updatedAt = Date.now();
  return job.progress;
}

function isPathInsideDir(targetPath, baseDir) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

async function persistDemoJobMeta(job) {
  if (!job?.dir || !job?.id) return;
  const metaPath = path.join(job.dir, 'job.json');
  const tmpPath = `${metaPath}.tmp`;
  const snapshot = {
    id: job.id,
    dir: job.dir,
    uploadPath: job.uploadPath,
    demPath: job.demPath,
    outDir: job.outDir,
    isCompressed: Boolean(job.isCompressed),
    sourceFileName: job.sourceFileName || '',
    fileSize: Number(job.fileSize || 0),
    totalChunks: Number(job.totalChunks || 0),
    receivedChunks: Number(job.receivedChunks || 0),
    receivedBytes: Number(job.receivedBytes || 0),
    status: job.status,
    error: job.error || '',
    matchPath: job.matchPath || '',
    rawPath: job.rawPath || '',
    reportPath: job.reportPath || '',
    defaultFolderName: job.defaultFolderName || '',
    preview: job.preview || null,
    progress: job.progress || null,
    createdAt: Number(job.createdAt || Date.now()),
    updatedAt: Number(job.updatedAt || Date.now()),
  };
  try {
    await fs.promises.writeFile(tmpPath, JSON.stringify(snapshot), 'utf8');
    await fs.promises.rename(tmpPath, metaPath);
  } catch {}
}

async function getOrRestoreDemoJob(jobId) {
  const validId = validateDemoJobId(jobId);
  const mem = demoJobs.get(validId);
  if (mem) return mem;

  const jobDir = path.join(DEMO_TEMP_ROOT, validId);
  const metaPath = path.join(jobDir, 'job.json');
  if (!fs.existsSync(metaPath)) return null;

  try {
    const rawMeta = JSON.parse(await fs.promises.readFile(metaPath, 'utf8'));
    if (!rawMeta) return null;

    if (rawMeta.status === 'ready') {
      if (
        !rawMeta.matchPath ||
        !rawMeta.rawPath ||
        !rawMeta.reportPath ||
        !isPathInsideDir(rawMeta.matchPath, jobDir) ||
        !isPathInsideDir(rawMeta.rawPath, jobDir) ||
        !isPathInsideDir(rawMeta.reportPath, jobDir)
      ) {
        return null;
      }
      if (!fs.existsSync(rawMeta.matchPath) || !fs.existsSync(rawMeta.rawPath) || !fs.existsSync(rawMeta.reportPath)) {
        return null;
      }
    } else if (rawMeta.status === 'uploading') {
      if (!rawMeta.uploadPath || !isPathInsideDir(rawMeta.uploadPath, jobDir) || !fs.existsSync(rawMeta.uploadPath)) {
        return null;
      }
      const st = await fs.promises.stat(rawMeta.uploadPath).catch(() => null);
      if (!st || st.size !== Number(rawMeta.receivedBytes || 0)) {
        return null;
      }
    } else if (rawMeta.status === 'processing') {
      // Server restarted while a background worker was active; mark cleanly as recoverable error instead of vanishing with 404.
      rawMeta.status = 'error';
      rawMeta.error = 'سرور در حین پردازش ری‌استارت شد؛ لطفاً دوباره فایل دمو را انتخاب کنید.';
    }

    const restored = {
      ...rawMeta,
      dir: jobDir,
      aborted: false,
      childProcess: null,
      chunkLock: Promise.resolve(),
    };
    demoJobs.set(validId, restored);
    return restored;
  } catch {
    return null;
  }
}

async function findLatestReadyDemoJob() {
  let latest = null;
  for (const job of demoJobs.values()) {
    if ((job?.status === 'ready' || job?.status === 'processing') && !job.aborted) {
      if (job.status === 'processing' || job.preview) {
        if (!latest || Number(job.updatedAt || 0) > Number(latest.updatedAt || 0)) {
          latest = job;
        }
      }
    }
  }
  if (fs.existsSync(DEMO_TEMP_ROOT)) {
    const entries = await fs.promises.readdir(DEMO_TEMP_ROOT, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.name)) continue;
      const restored = await getOrRestoreDemoJob(entry.name);
      if (restored?.status === 'ready' && restored.preview) {
        if (!latest || Number(restored.updatedAt || 0) > Number(latest.updatedAt || 0)) {
          latest = restored;
        }
      }
    }
  }
  return latest;
}

async function getDirSizeBytes(dirPath) {
  let total = 0;
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += await getDirSizeBytes(full);
    } else {
      const st = await fs.promises.stat(full).catch(() => null);
      if (st) total += st.size;
    }
  }
  return total;
}

async function cleanupExpiredDemoJobs() {
  const now = Date.now();
  for (const [id, job] of demoJobs.entries()) {
    const ttl = job.status === 'ready' ? DEMO_READY_TTL_MS : DEMO_JOB_TTL_MS;
    if (now - Number(job.updatedAt || job.createdAt || 0) > ttl) {
      job.aborted = true;
      if (job.childProcess && !job.childProcess.killed) {
        try { job.childProcess.kill('SIGKILL'); } catch {}
      }
      demoJobs.delete(id);
      if (job.dir) {
        await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }

  // Also sweep orphaned directories on disk & enforce memory/disk cap for long-term stability
  if (!fs.existsSync(DEMO_TEMP_ROOT)) return;
  const entries = await fs.promises.readdir(DEMO_TEMP_ROOT, { withFileTypes: true }).catch(() => []);
  const readyDirs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const jobDir = path.join(DEMO_TEMP_ROOT, entry.name);
    const activeMem = demoJobs.get(entry.name);
    if (activeMem && !activeMem.aborted) {
      if (activeMem.status === 'ready') {
        readyDirs.push({ id: entry.name, dir: jobDir, updatedAt: Number(activeMem.updatedAt || 0), size: await getDirSizeBytes(jobDir) });
      }
      continue;
    }
    const metaPath = path.join(jobDir, 'job.json');
    let meta = null;
    try {
      if (fs.existsSync(metaPath)) {
        meta = JSON.parse(await fs.promises.readFile(metaPath, 'utf8'));
      }
    } catch {}
    const st = await fs.promises.stat(jobDir).catch(() => null);
    const updatedAt = Number(meta?.updatedAt || st?.mtimeMs || 0);
    const isReady = meta?.status === 'ready';
    const ttl = isReady ? DEMO_READY_TTL_MS : DEMO_JOB_TTL_MS;
    if (!meta || (now - updatedAt > ttl)) {
      await fs.promises.rm(jobDir, { recursive: true, force: true }).catch(() => {});
      continue;
    }
    if (isReady) {
      // Ensure no leftover raw binaries remain inside a ready cache folder
      if (meta.uploadPath && isPathInsideDir(meta.uploadPath, jobDir)) {
        await fs.promises.rm(meta.uploadPath, { force: true }).catch(() => {});
      }
      if (meta.demPath && isPathInsideDir(meta.demPath, jobDir)) {
        await fs.promises.rm(meta.demPath, { force: true }).catch(() => {});
      }
      readyDirs.push({ id: entry.name, dir: jobDir, updatedAt, size: await getDirSizeBytes(jobDir) });
    }
  }

  readyDirs.sort((a, b) => b.updatedAt - a.updatedAt);
  let cumulativeBytes = 0;
  for (let i = 0; i < readyDirs.length; i++) {
    const item = readyDirs[i];
    cumulativeBytes += item.size;
    if (i >= DEMO_MAX_READY_CACHE_JOBS || cumulativeBytes > DEMO_MAX_TOTAL_CACHE_BYTES) {
      demoJobs.delete(item.id);
      await fs.promises.rm(item.dir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

function testPythonCandidate(candidate) {
  if (!candidate) return { ok: false, hasAwpy: false };
  try {
    if (candidate.includes('/') && !fs.existsSync(candidate)) {
      return { ok: false, hasAwpy: false };
    }
    const ver = spawnSync(candidate, ['-c', 'import sys; sys.exit(0)'], {
      stdio: 'ignore',
      timeout: 4000,
    });
    if (ver.error || ver.status !== 0) {
      return { ok: false, hasAwpy: false };
    }
    const awpyCheck = spawnSync(candidate, ['-c', 'import awpy, polars; sys.exit(0)'], {
      stdio: 'ignore',
      timeout: 12000,
    });
    return { ok: true, hasAwpy: !awpyCheck.error && awpyCheck.status === 0 };
  } catch {
    return { ok: false, hasAwpy: false };
  }
}

async function bootstrapDemoVenv(basePython, job) {
  const venvPy = path.join(DEMO_BOOTSTRAP_VENV_DIR, 'bin', 'python');
  if (testPythonCandidate(venvPy).hasAwpy) return venvPy;

  if (!demoVenvSetupPromise) {
    demoVenvSetupPromise = (async () => {
      const reqFile = path.join(DEMO_EXTRACTOR_DIR, 'requirements.txt');
      if (!fs.existsSync(reqFile)) {
        throw createError('فایل demo-extractor/requirements.txt یافت نشد.', 500);
      }
      await fs.promises.rm(DEMO_BOOTSTRAP_VENV_DIR, { recursive: true, force: true }).catch(() => {});
      const venvRes = spawnSync(basePython, ['-m', 'venv', DEMO_BOOTSTRAP_VENV_DIR], {
        cwd: DEMO_EXTRACTOR_DIR,
        encoding: 'utf8',
        timeout: 60_000,
      });
      if (venvRes.error || venvRes.status !== 0) {
        throw createError(`ایجاد محیط پایتون دمو ناموفق بود: ${clean(venvRes.stderr || venvRes.error?.message || '', 200)}`, 500);
      }
      const pipRes = spawnSync(venvPy, ['-m', 'pip', 'install', '--no-cache-dir', '-r', reqFile], {
        cwd: DEMO_EXTRACTOR_DIR,
        encoding: 'utf8',
        timeout: 180_000,
      });
      if (pipRes.error || pipRes.status !== 0) {
        throw createError(`نصب کتابخانه‌های demo-extractor ناموفق بود: ${clean(pipRes.stderr || pipRes.error?.message || '', 220)}`, 500);
      }
      return venvPy;
    })().finally(() => {
      demoVenvSetupPromise = null;
    });
  }

  if (job) {
    updateJobProgress(job, {
      stage: job.progress?.stage || 'decoding',
      stagePct: job.progress?.stagePct || 2,
      detail: 'در حال آماده‌سازی محیط Python و Awpy برای اولین بار...',
    });
  }
  return demoVenvSetupPromise;
}

let cachedPythonBin = null;
let cachedPythonChecked = false;

async function resolveDemoPython() {
  if (cachedPythonChecked) {
    if (cachedPythonBin && (!cachedPythonBin.includes('/') || fs.existsSync(cachedPythonBin))) {
      return cachedPythonBin;
    }
    return null;
  }

  const candidates = [
    process.env.DEMO_PYTHON_BIN,
    path.join(DEMO_EXTRACTOR_DIR, '.venv', 'bin', 'python'),
    path.join(DEMO_EXTRACTOR_DIR, '.venv', 'bin', 'python3'),
    path.join(DEMO_EXTRACTOR_DIR, 'venv', 'bin', 'python'),
    path.join(DEMO_EXTRACTOR_DIR, 'venv', 'bin', 'python3'),
    path.join(DEMO_BOOTSTRAP_VENV_DIR, 'bin', 'python'),
    path.join(DEMO_BOOTSTRAP_VENV_DIR, 'bin', 'python3'),
    '/usr/bin/python3',
    '/usr/bin/python3.11',
    '/usr/bin/python3.10',
    '/usr/local/bin/python3',
    '/usr/bin/python',
    'python3',
    'python',
  ].filter(Boolean);

  for (const candidate of candidates) {
    const check = testPythonCandidate(candidate);
    if (check.hasAwpy) {
      cachedPythonBin = candidate;
      cachedPythonChecked = true;
      return candidate;
    }
  }

  cachedPythonChecked = true;
  cachedPythonBin = null;
  return null;
}

function spawnPipelineProcess({ bin, args, cwd, env, job }) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      shell: false,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    job.childProcess = child;
    let stdoutTail = '';
    let stdoutLineBuf = '';
    let stderr = '';
    let settled = false;
    let lastActivityAt = Date.now();

    const hardTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      clearInterval(stallCheckInterval);
      try { child.kill('SIGKILL'); } catch {}
      reject(createError('زمان پردازش فایل دمو بیش از سقف ۶۰ دقیقه طول کشید.', 504));
    }, DEMO_PIPELINE_MAX_MS);

    const stallCheckInterval = setInterval(() => {
      if (settled) return;
      if (Date.now() - lastActivityAt > DEMO_PIPELINE_STALL_MS) {
        settled = true;
        clearTimeout(hardTimer);
        clearInterval(stallCheckInterval);
        try { child.kill('SIGKILL'); } catch {}
        reject(createError('پردازشگر دمو بیش از ۲۵ دقیقه هیچ پاسخی ارسال نکرد و متوقف شد.', 504));
      }
    }, 15_000);

    const handleProgressLine = (line) => {
      if (!line) return;
      lastActivityAt = Date.now();
      if (line.startsWith('PROGRESS:')) {
        try {
          const parsed = JSON.parse(line.slice(9));
          if (parsed && typeof parsed.stage === 'string') {
            updateJobProgress(job, {
              stage: parsed.stage,
              stagePct: parsed.stagePct,
              detail: parsed.detail,
            });
          }
        } catch {}
        return;
      }
      if (stdoutTail.length < 4000) stdoutTail += `${line}\n`;
    };

    child.stdout.on('data', (chunk) => {
      lastActivityAt = Date.now();
      stdoutLineBuf += chunk.toString('utf8');
      const lines = stdoutLineBuf.split(/\r?\n/);
      stdoutLineBuf = lines.pop() ?? '';
      for (const line of lines) handleProgressLine(line.trim());
    });
    child.stderr.on('data', (chunk) => {
      lastActivityAt = Date.now();
      if (stderr.length < 16000) stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      job.childProcess = null;
      clearTimeout(hardTimer);
      clearInterval(stallCheckInterval);
      reject(createError(`خطا در اجرای پردازشگر دمو: ${err.message}`, 500));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      job.childProcess = null;
      clearTimeout(hardTimer);
      clearInterval(stallCheckInterval);
      if (stdoutLineBuf.trim()) handleProgressLine(stdoutLineBuf.trim());
      if (job.aborted) {
        reject(createError('پردازش دمو توسط ادمین لغو شد.', 499));
        return;
      }
      if (code !== 0) {
        const pipeErrMatch = stderr.match(/PIPELINE_ERROR:(.+)/);
        const detail = clean(pipeErrMatch ? pipeErrMatch[1] : (stderr || stdoutTail), 300);
        const err = createError(`استخراج فایل دمو ناموفق بود${detail ? `: ${detail}` : ` (کد ${code})`}`, 422);
        err.rawStderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout: stdoutTail, stderr });
    });
  });
}

async function runDemoPipelineNode(job) {
  const nodeScriptPath = path.join(DEMO_EXTRACTOR_DIR, 'node_pipeline.mjs');
  if (!fs.existsSync(nodeScriptPath)) {
    throw createError('اسکریپت پردازشگر داخلی Node.js یافت نشد.', 500);
  }
  const args = [nodeScriptPath, job.uploadPath, '--dem-out', job.demPath, '--out', job.outDir];
  if (job.isCompressed) args.push('--bz2');
  return spawnPipelineProcess({
    bin: process.execPath,
    args,
    cwd: DEMO_EXTRACTOR_DIR,
    env: { ...process.env },
    job,
  });
}

async function runDemoPipeline(job) {
  const pythonBin = await resolveDemoPython();
  const pyScriptPath = path.join(DEMO_EXTRACTOR_DIR, 'web_pipeline.py');
  if (pythonBin && fs.existsSync(pyScriptPath)) {
    const args = [pyScriptPath, job.uploadPath, '--dem-out', job.demPath, '--out', job.outDir];
    if (job.isCompressed) args.push('--bz2');
    const safePath = [
      pythonBin.includes('/') ? path.dirname(pythonBin) : '',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
      process.env.PATH || '',
    ].filter(Boolean).join(':');
    try {
      return await spawnPipelineProcess({
        bin: pythonBin,
        args,
        cwd: DEMO_EXTRACTOR_DIR,
        env: { ...process.env, PATH: safePath },
        job,
      });
    } catch (pyErr) {
      if (job.aborted) throw pyErr;
      const errText = `${pyErr?.message || ''} ${pyErr?.rawStderr || ''}`;
      const isEnvFailure = /ENOENT|No module named|ModuleNotFoundError|ImportError|awpy|polars|اجرای پردازشگر/i.test(errText);
      if (!isEnvFailure) throw pyErr;
      // Clear cached Python binary and seamlessly fall back to built-in Node.js Rust demoparser2 pipeline
      cachedPythonBin = null;
      cachedPythonChecked = true;
      await fs.promises.rm(job.demPath, { force: true }).catch(() => {});
      await fs.promises.rm(job.outDir, { recursive: true, force: true }).catch(() => {});
      await fs.promises.mkdir(job.outDir, { recursive: true });
      updateJobProgress(job, {
        stage: job.isCompressed ? 'decompressing' : 'decoding',
        stagePct: 2,
        detail: 'در حال ادامه پردازش با موتور داخلی پرسرعت Node.js...',
      });
    }
  }
  return runDemoPipelineNode(job);
}

async function processDemoJobInBackground(job) {
  try {
    try {
      await runDemoPipeline(job);
    } finally {
      // Never retain compressed .bz2 or raw .dem binaries after extraction completes or fails.
      await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
      await fs.promises.rm(job.demPath, { force: true }).catch(() => {});
    }

    if (job.aborted) return;

    updateJobProgress(job, {
      stage: 'finalizing',
      stagePct: 35,
      detail: 'در حال خواندن فایل‌های خروجی JSON و تطبیق بازیکنان...',
    });

    const files = await fs.promises.readdir(job.outDir);
    const matchName = files.find((f) => f.endsWith('.match.json'));
    const rawName = files.find((f) => f.endsWith('.raw.json'));
    const reportName = files.find((f) => f === 'extraction-report.json');

    if (!matchName || !rawName || !reportName) {
      throw createError('خروجی‌های استاندارد برنامه demo-extractor تولید نشدند.', 500);
    }

    const matchPath = path.join(job.outDir, matchName);
    const rawPath = path.join(job.outDir, rawName);
    const reportPath = path.join(job.outDir, reportName);

    const [matchStat, rawStat, dossier, raw, report, appData] = await Promise.all([
      fs.promises.stat(matchPath),
      fs.promises.stat(rawPath),
      fs.promises.readFile(matchPath, 'utf8').then((t) => JSON.parse(t)),
      fs.promises.readFile(rawPath, 'utf8').then((t) => JSON.parse(t)),
      fs.promises.readFile(reportPath, 'utf8').then((t) => JSON.parse(t)),
      loadCurrentAppData().catch(() => ({ players: [] })),
    ]);

    if (job.aborted) return;

    updateJobProgress(job, {
      stage: 'finalizing',
      stagePct: 80,
      detail: 'در حال آماده‌سازی جدول آمار مسابقه و راندها...',
    });

    const preview = buildMatchPreviewFromExtraction({
      jobId: job.id,
      dossier,
      raw,
      report,
      sourceFileName: job.sourceFileName,
      sitePlayers: appData.players || [],
      matchFileSizeBytes: matchStat?.size || 0,
      rawFileSizeBytes: rawStat?.size || 0,
    });

    job.matchPath = matchPath;
    job.rawPath = rawPath;
    job.reportPath = reportPath;
    job.defaultFolderName = preview.defaultFolderName;
    job.preview = preview;
    job.status = 'ready';
    updateJobProgress(job, {
      stage: 'ready',
      stagePct: 100,
      detail: 'فایل دمو با موفقیت پردازش شد و تا زمان ثبت نتایج در کش موقت نگه داشته می‌شود.',
    });
    await persistDemoJobMeta(job);
  } catch (err) {
    if (job.aborted) {
      demoJobs.delete(job.id);
      if (job.dir) {
        await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      }
      return;
    }
    job.status = 'error';
    job.error = clean(err?.message || 'خطا در پردازش فایل دمو', 300);
    updateJobProgress(job, {
      stage: 'error',
      stagePct: 0,
      detail: job.error,
    });
    await persistDemoJobMeta(job);
  }
}

function normalizeDemoMapName(rawMap) {
  const cleaned = clean(rawMap, 60);
  const key = cleaned.toLowerCase().replace(/^(?:de_|cs_|ar_)/, '').trim();
  const aliases = {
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
  return aliases[key] || DEFAULT_MAPS.find((m) => m.name.toLowerCase() === key)?.name || cleaned;
}

function normMatchToken(str) {
  const s = String(str || '')
    .replace(/\u064a/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .replace(/[Ξξ]/g, 'e').replace(/[Λλ]/g, 'a').replace(/[Øø]/g, 'o')
    .toLowerCase()
    .replace(/^\[[^\]]+\]\s*/, '')
    .replace(/^(?:dr\.|cpt\.|general_|mr\.|pro_)/i, '');
  return s.replace(/[^a-z0-9\u0600-\u06ff]+/g, '').trim();
}

function splitNamePartsForMatch(name) {
  const raw = String(name || '').trim();
  if (!raw) return [];
  const out = [raw];
  raw.split(/[\/|()\[\]\-]+/).forEach((seg) => {
    const t = seg.trim();
    if (t && !out.includes(t)) out.push(t);
  });
  return out;
}

function suggestSitePlayerId(names, sitePlayers) {
  const candidates = (Array.isArray(names) ? names : [names]).flatMap((x) => splitNamePartsForMatch(x)).filter(Boolean);
  if (!candidates.length || !Array.isArray(sitePlayers) || !sitePlayers.length) return '';

  const siteTokensList = sitePlayers.map((p) => {
    const parts = [
      ...splitNamePartsForMatch(p?.name),
      ...splitNamePartsForMatch(p?.username),
    ];
    const tokens = Array.from(new Set(parts.map(normMatchToken).filter(Boolean)));
    return { id: String(p.id), tokens };
  });

  // Pass 1: exact normalized name match (full name, segment, or username)
  for (const name of candidates) {
    const nNorm = normMatchToken(name);
    if (!nNorm) continue;
    const exact = siteTokensList.find((sp) => sp.tokens.includes(nNorm));
    if (exact) return exact.id;
  }

  // Pass 2: best partial / stem overlap (at least 3 chars)
  let bestId = '';
  let bestLen = 0;
  for (const name of candidates) {
    const nNorm = normMatchToken(name);
    if (nNorm.length < 3) continue;
    const nNoDigits = nNorm.replace(/\d+$/, '');
    for (const sp of siteTokensList) {
      for (const pNorm of sp.tokens) {
        if (pNorm.length < 3) continue;
        const pNoDigits = pNorm.replace(/\d+$/, '');
        const matched =
          pNorm.includes(nNorm) ||
          nNorm.includes(pNorm) ||
          (nNoDigits.length >= 3 && pNoDigits.length >= 3 && (pNoDigits.includes(nNoDigits) || nNoDigits.includes(pNoDigits)));
        if (matched) {
          const scoreLen = Math.min(nNorm.length, pNorm.length);
          if (scoreLen > bestLen) {
            bestLen = scoreLen;
            bestId = sp.id;
          }
        }
      }
    }
  }
  return bestId;
}

function buildMatchPreviewFromExtraction({
  jobId,
  dossier,
  raw,
  report,
  sourceFileName,
  sitePlayers,
  matchFileSizeBytes = 0,
  rawFileSizeBytes = 0,
}) {
  const mapName = normalizeDemoMapName(dossier?.match?.map_name || report?.map_name || '');
  const resolveRoundSide = (r) => {
    let ws = String(r?.result?.winner_side || '').trim().toUpperCase();
    if (ws === 'CT' || ws === 'COUNTER-TERRORIST' || ws === 'COUNTERTERRORIST' || ws === '3') return 'CT';
    if (ws === 'T' || ws === 'TERRORIST' || ws === '2') return 'T';
    const wRaw = String(r?.result?.winner ?? r?.result?.winner_value ?? r?.result?.winner_side_raw ?? '').trim().toUpperCase();
    if (wRaw === '3' || wRaw === 'CT' || /COUNTER/i.test(wRaw)) return 'CT';
    if (wRaw === '2' || wRaw === 'T' || /TERROR/i.test(wRaw)) return 'T';
    const reason = String(r?.result?.reason || r?.result?.reason_name || '').toUpperCase();
    if (/CT|DEFUSED|SAVED|RESCUED/i.test(reason)) return 'CT';
    if (/TERRORIST|BOMBED/i.test(reason)) return 'T';
    return '';
  };
  const allRounds = [...(Array.isArray(dossier?.rounds) ? dossier.rounds : [])].sort(
    (a, b) => num(a?.round_number) - num(b?.round_number)
  );
  const knifeRoundsSkipped = allRounds.filter((r) => Boolean(r?.result?.is_knife_round)).length;
  const nonKnifeRounds = allRounds.filter((r) => {
    if (r?.result?.is_knife_round) return false;
    const ws = resolveRoundSide(r);
    if (ws) {
      r.result = r.result || {};
      r.result.winner_side = ws;
    }
    return true;
  });
  const liveRounds = nonKnifeRounds.filter((r) => Boolean(resolveRoundSide(r)));

  const group1Sids = new Set();
  const group2Sids = new Set();
  const groupVotes = new Map(); // sid -> { g1: number, g2: number }
  const addVote = (sid, g) => {
    if (!sid || (g !== 1 && g !== 2)) return;
    let v = groupVotes.get(sid);
    if (!v) {
      v = { g1: 0, g2: 0 };
      groupVotes.set(sid, v);
    }
    if (g === 1) v.g1 += 1;
    else v.g2 += 1;
  };

  const getRoundSidePairs = (r) => {
    const out = [];
    (r?.players || []).forEach((p) => {
      const sid = String(p?.steamid || '');
      const s = String(p?.side || '').trim().toUpperCase();
      const normSide = s === 'CT' || s === '3' ? 'CT' : (s === 'T' || s === '2' ? 'T' : '');
      if (sid && normSide) {
        out.push({ sid, side: normSide });
      }
    });
    return out;
  };

  // Pick the most complete early live round with both CT and T players as anchor
  const roundsForGrouping = nonKnifeRounds.length ? nonKnifeRounds : allRounds;
  const roundsWithBoth = roundsForGrouping.filter((r) => {
    const pairs = getRoundSidePairs(r);
    return pairs.some((x) => x.side === 'CT') && pairs.some((x) => x.side === 'T');
  });
  const anchorRound =
    roundsWithBoth.find((r) => getRoundSidePairs(r).length >= 6) ||
    roundsWithBoth[0] ||
    roundsForGrouping.find((r) => getRoundSidePairs(r).length > 0);

  if (anchorRound) {
    getRoundSidePairs(anchorRound).forEach(({ sid, side }) => {
      if (side === 'CT') group1Sids.add(sid);
      else if (side === 'T') group2Sids.add(sid);
    });
  }

  if (!group1Sids.size && !group2Sids.size) {
    (Array.isArray(raw?.demo?.datasets?.players) ? raw.demo.datasets.players : []).forEach((rp) => {
      const sid = String(rp?.steamid || '').trim();
      const s = String(rp?.side || '').trim().toUpperCase();
      if (sid && (s === 'CT' || s === '3')) group1Sids.add(sid);
      else if (sid && (s === 'T' || s === '2')) group2Sids.add(sid);
    });
  }
  if (!group1Sids.size && !group2Sids.size) {
    (Array.isArray(dossier?.players) ? dossier.players : []).forEach((dp) => {
      const sid = String(dp?.steamid || '').trim();
      const s = String(dp?.sides_seen?.[0] || '').trim().toUpperCase();
      if (sid && (s === 'CT' || s === '3')) group1Sids.add(sid);
      else if (sid && (s === 'T' || s === '2')) group2Sids.add(sid);
    });
  }

  let group1Score = 0;
  let group2Score = 0;
  const roundWinners = [];
  let lastCtGroup = 1;

  nonKnifeRounds.forEach((r, roundIdx) => {
    const pairs = getRoundSidePairs(r);
    let sameScore = 0;
    let swapScore = 0;
    pairs.forEach(({ sid, side }) => {
      if ((side === 'CT' && group1Sids.has(sid)) || (side === 'T' && group2Sids.has(sid))) {
        sameScore += 1;
      } else if ((side === 'CT' && group2Sids.has(sid)) || (side === 'T' && group1Sids.has(sid))) {
        swapScore += 1;
      }
    });

    let ctGroup = lastCtGroup;
    if (sameScore > swapScore) {
      ctGroup = 1;
    } else if (swapScore > sameScore) {
      ctGroup = 2;
    } else if (!sameScore && !swapScore) {
      ctGroup = roundIdx < 12 ? 1 : 2;
    }
    lastCtGroup = ctGroup;
    const tGroup = ctGroup === 1 ? 2 : 1;

    pairs.forEach(({ sid, side }) => {
      const g = side === 'CT' ? ctGroup : tGroup;
      addVote(sid, g);
      if (sameScore !== swapScore && !group1Sids.has(sid) && !group2Sids.has(sid)) {
        if (g === 1) group1Sids.add(sid);
        else group2Sids.add(sid);
      }
    });

    const ws = resolveRoundSide(r);
    if (ws === 'CT' || ws === 'T') {
      const winnerGroup = ws === 'CT' ? ctGroup : tGroup;
      if (winnerGroup === 1) group1Score += 1;
      else group2Score += 1;
      roundWinners.push(winnerGroup);
    }
  });

  if (group1Score === 0 && group2Score === 0) {
    if (Array.isArray(raw?.demo?.datasets?.rounds) && raw.demo.datasets.rounds.length) {
      raw.demo.datasets.rounds.forEach((rr, idx) => {
        if (rr?.is_knife_round) return;
        const wsRaw = String(rr?.winner_side || rr?.winner || '').trim().toUpperCase();
        const normWs = wsRaw === 'CT' || wsRaw === '3' ? 'CT' : (wsRaw === 'T' || wsRaw === '2' ? 'T' : '');
        if (!normWs) return;
        const ctGroup = idx < 12 ? 1 : 2;
        const wg = normWs === 'CT' ? ctGroup : (ctGroup === 1 ? 2 : 1);
        if (wg === 1) group1Score += 1;
        else group2Score += 1;
        roundWinners.push(wg);
      });
    }
    if (group1Score === 0 && group2Score === 0) {
      const scoreObj = dossier?.summary?.score_by_side || dossier?.match?.rounds_won_by_round_end_side;
      if (scoreObj && (num(scoreObj.CT) > 0 || num(scoreObj.T) > 0)) {
        const ctEndScore = Math.round(num(scoreObj.CT));
        const tEndScore = Math.round(num(scoreObj.T));
        if (lastCtGroup === 2) {
          group1Score = tEndScore;
          group2Score = ctEndScore;
        } else {
          group1Score = ctEndScore;
          group2Score = tEndScore;
        }
      }
    }
  }

  const timeline = Array.isArray(dossier?.event_timeline) ? dossier.event_timeline : [];
  const utilWeaponRe = /hegrenade|inferno|molotov|incgrenade|flashbang|smokegrenade|decoy/i;
  const liveRoundNums = new Set((nonKnifeRounds.length ? nonKnifeRounds : allRounds).filter((r) => !r?.result?.is_knife_round).map((r) => Number(r.round_number)));
  const tlFallbackBySid = new Map();
  const ensureTl = (sid) => {
    let entry = tlFallbackBySid.get(sid);
    if (!entry) {
      entry = { kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0, ef: 0, ud: 0, ctVotes: 0, tVotes: 0 };
      tlFallbackBySid.set(sid, entry);
    }
    return entry;
  };
  const normSideVal = (val) => {
    const s = String(val || '').trim().toUpperCase();
    if (s === 'CT' || s === 'COUNTER-TERRORIST' || s === 'COUNTERTERRORIST' || s === '3') return 'CT';
    if (s === 'T' || s === 'TERRORIST' || s === '2') return 'T';
    return '';
  };

  timeline.forEach((ev) => {
    if (liveRoundNums.size && ev?.round_number != null && !liveRoundNums.has(Number(ev.round_number))) return;
    if (ev?.type === 'kill') {
      const aSid = ev.attacker_id ? String(ev.attacker_id).replace(/^steam:/, '') : '';
      const vSid = ev.victim_id ? String(ev.victim_id).replace(/^steam:/, '') : '';
      const assSid = ev.assister_id ? String(ev.assister_id).replace(/^steam:/, '') : '';
      const aSide = normSideVal(ev.attacker_side);
      const vSide = normSideVal(ev.victim_side);
      if (aSid && aSid !== vSid) {
        const ae = ensureTl(aSid);
        ae.kills += 1;
        if (ev.headshot) ae.headshots += 1;
        if (aSide === 'CT') ae.ctVotes += 1;
        else if (aSide === 'T') ae.tVotes += 1;
      }
      if (vSid && aSid !== vSid) {
        const ve = ensureTl(vSid);
        ve.deaths += 1;
        if (vSide === 'CT') ve.ctVotes += 1;
        else if (vSide === 'T') ve.tVotes += 1;
      }
      if (assSid) {
        ensureTl(assSid).assists += 1;
      }
    } else if (ev?.type === 'blind' && ev.attacker_id && ev.attacker_side && ev.victim_side && ev.attacker_side !== ev.victim_side) {
      if (num(ev.duration_seconds) >= 0.45) {
        const sid = String(ev.attacker_id).replace(/^steam:/, '');
        ensureTl(sid).ef += 1;
      }
    } else if (ev?.type === 'damage' && ev.attacker_id && (!ev.attacker_side || !ev.victim_side || ev.attacker_side !== ev.victim_side)) {
      const sid = String(ev.attacker_id).replace(/^steam:/, '');
      const dmgVal = num(ev.damage_health);
      const de = ensureTl(sid);
      de.dmg += dmgVal;
      if (utilWeaponRe.test(String(ev.weapon || ''))) {
        de.ud += dmgVal;
      }
      const aSide = normSideVal(ev.attacker_side);
      if (aSide === 'CT') de.ctVotes += 1;
      else if (aSide === 'T') de.tVotes += 1;
    }
  });

  const rawFallbackBySid = new Map();
  const ensureRawStat = (sid) => {
    let entry = rawFallbackBySid.get(sid);
    if (!entry) {
      entry = { kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0, ef: 0, ud: 0, ctVotes: 0, tVotes: 0 };
      rawFallbackBySid.set(sid, entry);
    }
    return entry;
  };
  const rawKills = Array.isArray(raw?.demo?.datasets?.kills) ? raw.demo.datasets.kills : [];
  rawKills.forEach((k) => {
    const aSid = String(k?.attacker_steamid || k?.attacker_steam_id || '').trim();
    const vSid = String(k?.victim_steamid || k?.victim_steam_id || '').trim();
    const assSid = String(k?.assister_steamid || k?.assister_steam_id || '').trim();
    const aSide = normSideVal(k?.attacker_side);
    const vSide = normSideVal(k?.victim_side);
    if (aSid && aSid !== '0' && aSid !== vSid) {
      const ae = ensureRawStat(aSid);
      ae.kills += 1;
      if (k?.headshot) ae.headshots += 1;
      if (aSide === 'CT') ae.ctVotes += 1;
      else if (aSide === 'T') ae.tVotes += 1;
    }
    if (vSid && vSid !== '0' && aSid !== vSid) {
      const ve = ensureRawStat(vSid);
      ve.deaths += 1;
      if (vSide === 'CT') ve.ctVotes += 1;
      else if (vSide === 'T') ve.tVotes += 1;
    }
    if (assSid && assSid !== '0') {
      ensureRawStat(assSid).assists += 1;
    }
  });
  const rawDamages = Array.isArray(raw?.demo?.datasets?.damages) ? raw.demo.datasets.damages : [];
  rawDamages.forEach((dm) => {
    const aSid = String(dm?.attacker_steamid || dm?.attacker_steam_id || '').trim();
    const aSide = normSideVal(dm?.attacker_side);
    const vSide = normSideVal(dm?.victim_side);
    if (aSid && aSid !== '0' && (!aSide || !vSide || aSide !== vSide)) {
      const amount = num(dm?.dmg_health ?? dm?.damage ?? dm?.dmg ?? dm?.damage_health);
      const de = ensureRawStat(aSid);
      de.dmg += amount;
      if (utilWeaponRe.test(String(dm?.weapon || ''))) {
        de.ud += amount;
      }
      if (aSide === 'CT') de.ctVotes += 1;
      else if (aSide === 'T') de.tVotes += 1;
    }
  });
  const rawBlinds = Array.isArray(raw?.demo?.datasets?.blinds) ? raw.demo.datasets.blinds : [];
  rawBlinds.forEach((bl) => {
    const aSid = String(bl?.attacker_steamid || bl?.attacker_steam_id || '').trim();
    const aSide = normSideVal(bl?.attacker_side);
    const vSide = normSideVal(bl?.victim_side);
    if (aSid && aSid !== '0' && aSide && vSide && aSide !== vSide && num(bl?.duration) >= 0.45) {
      ensureRawStat(aSid).ef += 1;
    }
  });

  const mvpFallbackBySid = new Map();
  const mvpRows = raw?.demo?.events?.tables?.round_mvp || [];
  if (Array.isArray(mvpRows)) {
    mvpRows.forEach((row) => {
      const sid = String(row?.userid_steamid || row?.steamid || row?.user_steamid || '').trim();
      if (sid && sid !== '0') {
        mvpFallbackBySid.set(sid, (mvpFallbackBySid.get(sid) || 0) + 1);
      }
    });
  }

  const rawPlayerSideBySid = new Map();
  (Array.isArray(raw?.demo?.datasets?.players) ? raw.demo.datasets.players : []).forEach((rp) => {
    const rsid = String(rp?.steamid || '').trim();
    const rside = normSideVal(rp?.side);
    if (rsid && (rside === 'CT' || rside === 'T') && !rawPlayerSideBySid.has(rsid)) {
      rawPlayerSideBySid.set(rsid, rside);
    }
  });

  const pickPositive = (...vals) => {
    for (const v of vals) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return 0;
  };

  const liveRoundsCount = Math.max(nonKnifeRounds.length, liveRounds.length, group1Score + group2Score, 1);
  const preferAgg = knifeRoundsSkipped === 0;
  const players = (Array.isArray(dossier?.players) ? dossier.players : []).map((p) => {
    const sid = String(p?.steamid || '');
    const agg = p?.match_aggregate_from_decoder && typeof p.match_aggregate_from_decoder === 'object'
      ? p.match_aggregate_from_decoder
      : {};
    const tl = tlFallbackBySid.get(sid) || {};
    const rw = rawFallbackBySid.get(sid) || {};
    let rKills = 0;
    let rDeaths = 0;
    let rAssists = 0;
    let rHs = 0;
    let rDmg = 0;
    let rOpen = 0;
    let rTrade = 0;
    let rFlash = 0;
    (Array.isArray(p?.rounds) ? p.rounds : []).forEach((r) => {
      if (liveRoundNums.size && !liveRoundNums.has(Number(r.round_number))) return;
      const st = r?.stats || {};
      rKills += num(st.kills);
      rDeaths += num(st.deaths);
      rAssists += num(st.assists);
      rHs += num(st.headshot_kills);
      rDmg += num(st.damage_dealt);
      rOpen += num(st.opening_kills);
      rTrade += num(st.trade_kills);
      rFlash += num(st.flash_assists);
    });

    const kills = Math.round(preferAgg
      ? pickPositive(agg.kills, rKills, tl.kills, rw.kills)
      : pickPositive(rKills, agg.kills, tl.kills, rw.kills));
    const deaths = Math.round(preferAgg
      ? pickPositive(agg.deaths, rDeaths, tl.deaths, rw.deaths)
      : pickPositive(rDeaths, agg.deaths, tl.deaths, rw.deaths));
    const assists = Math.round(preferAgg
      ? pickPositive(agg.assists, rAssists, tl.assists, rw.assists)
      : pickPositive(rAssists, agg.assists, tl.assists, rw.assists));
    const headshots = Math.round(preferAgg
      ? pickPositive(agg.headshots, agg.hs_kills, rHs, tl.headshots, rw.headshots)
      : pickPositive(rHs, agg.headshots, agg.hs_kills, tl.headshots, rw.headshots));
    let hs = kills > 0 ? Math.min(100, Math.round((headshots / kills) * 100)) : 0;
    if (hs === 0 && agg.hs_percent != null && num(agg.hs_percent) > 0 && kills > 0) {
      const rawHs = num(agg.hs_percent);
      hs = Math.min(100, Math.round(rawHs <= 1 ? rawHs * 100 : rawHs));
    }
    const damage = Math.round(preferAgg
      ? pickPositive(agg.dmg, agg.damage, agg.total_damage, rDmg, tl.dmg, rw.dmg)
      : pickPositive(rDmg, agg.dmg, agg.damage, agg.total_damage, tl.dmg, rw.dmg));
    const aggAdr = num(agg.adr);
    const adr = liveRoundsCount > 0 && damage > 0
      ? Math.round((damage / liveRoundsCount) * 10) / 10
      : (aggAdr > 0 ? Math.round(aggAdr * 10) / 10 : 0);
    const ef = Math.round(preferAgg
      ? pickPositive(agg.enemies_flashed, agg.ef, tl.ef, rw.ef)
      : pickPositive(tl.ef, rw.ef, agg.enemies_flashed, agg.ef));
    const ud = Math.round(preferAgg
      ? pickPositive(agg.utility_damage, agg.ud, tl.ud, rw.ud)
      : pickPositive(tl.ud, rw.ud, agg.utility_damage, agg.ud));
    const mvp = Math.round(pickPositive(agg.mvps, agg.mvp, mvpFallbackBySid.get(sid)));

    const votes = groupVotes.get(sid);
    let group = 1;
    if (votes && votes.g2 !== votes.g1) {
      group = votes.g2 > votes.g1 ? 2 : 1;
    } else if (group2Sids.has(sid) && !group1Sids.has(sid)) {
      group = 2;
    } else if (group1Sids.has(sid) && !group2Sids.has(sid)) {
      group = 1;
    } else {
      const rawSideVote = (rw.ctVotes || 0) !== (rw.tVotes || 0)
        ? ((rw.tVotes || 0) > (rw.ctVotes || 0) ? 'T' : 'CT')
        : '';
      const fallbackSide = String(p?.sides_seen?.[0] || rawPlayerSideBySid.get(sid) || rawSideVote || '').trim().toUpperCase();
      group = (fallbackSide === 'T' || fallbackSide === '2') ? 2 : 1;
    }
    const displayName = clean(p?.display_name || p?.names_seen?.[0] || sid, 60);

    return {
      steamid: sid,
      playerId: String(p?.player_id || `steam:${sid}`),
      displayName,
      namesSeen: Array.isArray(p?.names_seen) ? p.names_seen : [displayName],
      group,
      kills,
      deaths,
      assists,
      hs,
      headshots,
      damage,
      adr,
      ef,
      ud,
      mvp,
      openingKills: Math.round(pickPositive(rOpen, agg.opening_kills)),
      tradeKills: Math.round(pickPositive(rTrade, agg.trade_kills)),
      flashAssists: Math.round(pickPositive(rFlash, agg.flash_assists)),
      clutchesWon: Math.round(num(agg.clutches_won ?? 0)),
      kast: agg.kast != null ? Math.round(num(agg.kast <= 1 ? agg.kast * 100 : agg.kast)) : null,
      suggestedSitePlayerId: suggestSitePlayerId([displayName, ...(p?.names_seen || [])], sitePlayers),
    };
  });

  const g1Count = players.filter((p) => p.group === 1).length;
  const g2Count = players.filter((p) => p.group === 2).length;
  if (players.length >= 6 && (g1Count === 0 || g2Count === 0)) {
    const half = Math.ceil(players.length / 2);
    players.forEach((p, idx) => {
      p.group = idx < half ? 1 : 2;
    });
  }

  players.sort((a, b) => a.group - b.group || b.kills - a.kills || a.displayName.localeCompare(b.displayName));

  const datePart = String(dossier?.provenance?.extracted_at_utc || new Date().toISOString()).slice(0, 10);
  const rawDefaultFolder = `${datePart} ${mapName || 'CS2'}`.replace(/[<>:"/\\|?*]+/g, ' ').trim();
  const fnDateMatch = String(sourceFileName || '').match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:[-_.T ]?(\d{2})[-_.]?(\d{2}))?/);
  let matchTimeIso = null;
  if (fnDateMatch) {
    const [, y, mo, d, hh = '00', mm = '00'] = fnDateMatch;
    const candidate = new Date(`${y}-${mo}-${d}T${hh}:${mm}:00`);
    if (!Number.isNaN(candidate.getTime())) {
      matchTimeIso = `${y}-${mo}-${d}T${hh}:${mm}`;
    }
  }

  return {
    jobId,
    sourceFileName,
    defaultFolderName: rawDefaultFolder.slice(0, 80),
    matchTimeIso,
    mapName,
    group1Score,
    group2Score,
    roundWinners,
    totalRoundsRecorded: nonKnifeRounds.length || liveRounds.length || (group1Score + group2Score),
    knifeRoundsSkipped,
    players,
    reportSummary: {
      elapsedSeconds: report?.elapsed_seconds ?? null,
      warningsCount: Array.isArray(report?.warnings) ? report.warnings.length : 0,
      matchFileSizeBytes: matchFileSizeBytes || 0,
      rawFileSizeBytes: rawFileSizeBytes || dossier?.provenance?.raw_archive?.file_size_bytes || 0,
    },
    warnings: (Array.isArray(dossier?.coverage?.warnings) ? dossier.coverage.warnings : [])
      .filter((w) => !/round boundaries reconstructed|warmup.*relaxed|warmup flag bypassed|parseEvents extra props/i.test(String(w || '')))
      .slice(0, 10),
  };
}

function cleanUserDriveToken(raw) {
  let s = String(raw || '').trim();
  if (/^Bearer\s+/i.test(s)) s = s.slice(7).trim();
  if (!s || s.length < 16 || s.length > 4096 || /\s/.test(s)) return '';
  return s;
}

function isDriveAuthOrQuotaError(err) {
  const status = Number(err?.status || 0);
  const reason = String(err?.driveReason || '');
  const msg = String(err?.message || '');
  return (
    status === 401 ||
    status === 403 ||
    /storageQuotaExceeded|insufficientPermissions|insufficientFilePermissions|authError|unauthorized/i.test(reason) ||
    /storageQuotaExceeded|insufficientPermissions|insufficientFilePermissions|invalid_token|UNAUTHENTICATED|Invalid Credentials|Service Accounts do not have storage quota/i.test(msg)
  );
}

async function prepareAndUploadDemoArchive({ token, driveToken = '', matchId, matchInput, score1, score2, t1, t2, matchDate }) {
  const jobId = validateDemoJobId(matchInput?.demoJobId);
  const job = await getOrRestoreDemoJob(jobId);
  if (!job || job.status !== 'ready') {
    throw createError('پروندهٔ استخراج‌شده دمو یافت نشد یا منقضی شده است؛ لطفاً فایل دمو را دوباره پردازش کنید.', 400);
  }

  const safeFolderName = sanitizeDriveFolderName(matchInput.demoFolderName || job.defaultFolderName || 'CS2 Match');
  const dossier = JSON.parse(await fs.promises.readFile(job.matchPath, 'utf8'));
  const rawText = await fs.promises.readFile(job.rawPath, 'utf8');
  const report = JSON.parse(await fs.promises.readFile(job.reportPath, 'utf8'));

  const playerMap = matchInput?.demoPlayerMap && typeof matchInput.demoPlayerMap === 'object' ? matchInput.demoPlayerMap : {};
  let unmappedCount = 0;
  if (Array.isArray(dossier.players)) {
    dossier.players.forEach((p) => {
      const sid = String(p?.steamid || '');
      const sitePid = clean(playerMap[sid] || '', 80);
      if (sitePid) {
        p.site_player_id = sitePid;
        p.identity_match_status = 'matched_by_admin';
      } else {
        p.site_player_id = null;
        p.identity_match_status = 'unmatched';
        unmappedCount += 1;
      }
    });
  }

  dossier.match = dossier.match || {};
  dossier.match.site_match_id = String(matchId);
  dossier.match.team_identity = 'resolved_by_admin';
  dossier.match.team_score = {
    [t1]: score1,
    [t2]: score2,
    team1_id: t1,
    team1_name: clean(matchInput.team1Name, 60),
    team2_id: t2,
    team2_name: clean(matchInput.team2Name, 60),
    date: matchDate,
  };
  dossier.coverage = dossier.coverage || {};
  dossier.coverage.unmapped_players = unmappedCount;
  dossier.coverage.unresolved_fields = unmappedCount > 0 ? ['remaining_unmapped_players'] : [];

  const archiveId = uid();
  const matchFileName = path.basename(job.matchPath);
  const rawFileName = path.basename(job.rawPath);
  const mapLabel = normalizeDemoMapName(dossier.match?.map_name) || clean(matchInput.mapName, 60);
  const scoreSummary = `${score1}:${score2}`;
  const createdAt = new Date().toISOString();

  let targetFolderId = '';
  let matchUpload = null;
  let rawUpload = null;
  let reportUpload = null;

  const userDriveToken = cleanUserDriveToken(driveToken);
  const attemptDriveUpload = async (effectiveDriveToken) => {
    let parentDemoRootId = DRIVE_DEMO_FOLDER_ID;
    let folderId = '';
    try {
      folderId = await findOrCreateDriveFolder(effectiveDriveToken, safeFolderName, parentDemoRootId);
    } catch (parentErr) {
      if (
        Number(parentErr?.status || 0) === 404 &&
        DRIVE_FOLDER_ID &&
        DRIVE_FOLDER_ID !== DRIVE_DEMO_FOLDER_ID
      ) {
        parentDemoRootId = await findOrCreateDriveFolder(effectiveDriveToken, DRIVE_DEMO_ROOT_NAME, DRIVE_FOLDER_ID);
        folderId = await findOrCreateDriveFolder(effectiveDriveToken, safeFolderName, parentDemoRootId);
      } else {
        throw parentErr;
      }
    }

    const mUp = await uploadJsonToDrive(effectiveDriveToken, {
      fileName: matchFileName,
      jsonData: dossier,
      parentId: folderId,
    });
    const rUp = await uploadJsonToDrive(effectiveDriveToken, {
      fileName: rawFileName,
      jsonData: rawText,
      parentId: folderId,
    });
    const repUp = await uploadJsonToDrive(effectiveDriveToken, {
      fileName: 'extraction-report.json',
      jsonData: { ...report, site_match_id: String(matchId), drive_folder_name: safeFolderName },
      parentId: folderId,
    });
    return { folderId, mUp, rUp, repUp };
  };

  if (token) {
    const primaryToken = userDriveToken || token;
    try {
      const uploaded = await attemptDriveUpload(primaryToken);
      targetFolderId = uploaded.folderId;
      matchUpload = uploaded.mUp;
      rawUpload = uploaded.rUp;
      reportUpload = uploaded.repUp;
    } catch (driveErr) {
      const status = Number(driveErr?.status || 0);
      const reason = String(driveErr?.driveReason || '');
      const msg = String(driveErr?.message || '');

      let verifiedValidToken = false;
      let tokenEmail = '';
      if (userDriveToken) {
        try {
          const tInfoRes = await fetch(
            `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(userDriveToken)}`
          );
          if (tInfoRes.ok) {
            const tInfo = await tInfoRes.json();
            tokenEmail = tInfo?.email || '';
            const scopes = String(tInfo?.scope || '');
            if (scopes.includes('https://www.googleapis.com/auth/drive')) {
              verifiedValidToken = true;
            } else {
              const err = createError(
                'تیک اجازهٔ دسترسی به Google Drive در پنجرهٔ گوگل تأیید نشده است؛ لطفاً دوباره متصل شوید و تیک دسترسی درایو را بزنید.',
                401
              );
              err.code = 'DRIVE_SCOPE_MISSING';
              throw err;
            }
          } else {
            const err = createError(
              'نشست گوگل درایو منقضی شده است؛ لطفاً دوباره روی دکمهٔ اتصال به گوگل درایو بزنید.',
              401
            );
            err.code = 'DRIVE_TOKEN_EXPIRED';
            throw err;
          }
        } catch (tErr) {
          if (tErr?.code === 'DRIVE_SCOPE_MISSING' || tErr?.code === 'DRIVE_TOKEN_EXPIRED') {
            throw tErr;
          }
        }
      }

      if (verifiedValidToken && token && token !== userDriveToken) {
        try {
          const fallbackUploaded = await attemptDriveUpload(token);
          targetFolderId = fallbackUploaded.folderId;
          matchUpload = fallbackUploaded.mUp;
          rawUpload = fallbackUploaded.rUp;
          reportUpload = fallbackUploaded.repUp;
          return {
            jobId,
            job,
            archiveId,
            safeFolderName,
            targetFolderId,
            matchUpload,
            rawUpload,
            reportUpload,
            matchFileName,
            rawFileName,
            mapLabel,
            scoreSummary,
            createdAt,
            dossier,
            rawText,
            report,
            matchId: String(matchId),
          };
        } catch {}
      }

      if (verifiedValidToken) {
        const err = createError(
          `خطای دسترسی در پوشهٔ گوگل درایو (${clean(msg, 180)}). اکانت گوگل متصل (${tokenEmail || 'شما'}) به پوشهٔ مشخص‌شده دسترسی ویرایش ندارد.`,
          403
        );
        err.code = 'DRIVE_FOLDER_FORBIDDEN';
        throw err;
      }

      if (!userDriveToken && (isDriveAuthOrQuotaError(driveErr) || status === 404)) {
        const err = createError(
          'حساب سرویس سرور سهمیه یا دسترسی ذخیره‌سازی درایو ندارد؛ لطفاً در کادر دمو با دکمهٔ «اتصال به گوگل درایو» وارد حساب گوگل خود شوید.',
          401
        );
        err.code = 'DRIVE_AUTH_REQUIRED';
        throw err;
      }
      if (status === 401 || /invalid_token|UNAUTHENTICATED|Invalid Credentials/i.test(msg)) {
        const err = createError(
          'نشست گوگل درایو منقضی شده است؛ لطفاً دوباره روی دکمهٔ اتصال به گوگل درایو بزنید.',
          401
        );
        err.code = 'DRIVE_TOKEN_EXPIRED';
        throw err;
      }
      if (
        reason === 'insufficientPermissions' ||
        /ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes|insufficientPermissions/i.test(`${reason} ${msg}`)
      ) {
        const err = createError(
          'تیک اجازهٔ دسترسی به Google Drive در پنجرهٔ گوگل تأیید نشده است؛ لطفاً دوباره متصل شوید و تیک دسترسی درایو را بزنید.',
          401
        );
        err.code = 'DRIVE_SCOPE_MISSING';
        throw err;
      }
      if (status === 403 || status === 404) {
        const err = createError(
          `خطای دسترسی یا یافت‌نشدن پوشهٔ مقصد در گوگل درایو (${clean(msg, 180)}). مطمئن شوید اکانت گوگل متصل‌شده، دسترسی ویرایش به پوشهٔ مقصد دارد.`,
          403
        );
        err.code = 'DRIVE_FOLDER_FORBIDDEN';
        throw err;
      }
      throw driveErr;
    }
  }

  return {
    jobId,
    job,
    archiveId,
    safeFolderName,
    targetFolderId,
    matchUpload,
    rawUpload,
    reportUpload,
    matchFileName,
    rawFileName,
    mapLabel,
    scoreSummary,
    createdAt,
    dossier,
    rawText,
    report,
    matchId: String(matchId),
  };
}

async function commitDemoArchiveRecord({ token, prepared }) {
  if (!prepared) return;
  const {
    jobId,
    job,
    archiveId,
    safeFolderName,
    targetFolderId,
    matchUpload,
    rawUpload,
    reportUpload,
    matchFileName,
    rawFileName,
    mapLabel,
    scoreSummary,
    createdAt,
    dossier,
    rawText,
    report,
    matchId,
  } = prepared;

  if (token) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('DemoArchives!A:L')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [
            [
              archiveId,
              safeFolderName,
              targetFolderId,
              matchUpload.id,
              matchFileName,
              rawUpload.id,
              rawFileName,
              reportUpload.id,
              String(matchId),
              mapLabel,
              scoreSummary,
              createdAt,
            ],
          ],
        }),
      }
    );
  } else {
    const matchFileId = `local-match-${archiveId}`;
    const rawFileId = `local-raw-${archiveId}`;
    const reportFileId = `local-report-${archiveId}`;
    memoryStore.localDemoFiles.set(matchFileId, dossier);
    memoryStore.localDemoFiles.set(rawFileId, JSON.parse(rawText));
    memoryStore.localDemoFiles.set(reportFileId, report);
    memoryStore.demoArchives = memoryStore.demoArchives.filter((da) => String(da.siteMatchId) !== String(matchId));
    memoryStore.demoArchives.push({
      id: archiveId,
      folderName: safeFolderName,
      folderId: `local-folder-${archiveId}`,
      matchFileId,
      matchFileName,
      rawFileId,
      rawFileName,
      reportFileId,
      siteMatchId: String(matchId),
      mapName: mapLabel,
      scoreSummary,
      createdAt,
    });
  }

  // Only clear cached demo job after match + archive persistence has succeeded.
  demoJobs.delete(jobId);
  if (job?.dir) {
    await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
  }
  invalidateDemoCaches();
}

async function finalizeDemoJobForMatch(params) {
  const prepared = await prepareAndUploadDemoArchive(params);
  await commitDemoArchiveRecord({ token: params.token, prepared });
}

async function getDemoArchivesList(data) {
  const token = await getServiceAccessToken();
  return listDriveDemoArchives(token, data?.demoArchives || []);
}

async function resolveDemoArchiveByFolder(data, folderQuery) {
  const list = await getDemoArchivesList(data);
  const q = String(folderQuery || '').trim().toLowerCase();
  if (!q) return null;
  return (
    list.find((x) => x.folderName.toLowerCase() === q || String(x.siteMatchId) === String(folderQuery || '').trim()) ||
    list.find((x) => x.folderName.toLowerCase().includes(q) || x.mapName.toLowerCase().includes(q)) ||
    null
  );
}

function buildDossierPlayerLookup(dossier, dataPlayers = []) {
  const sitePlayerMap = new Map((dataPlayers || []).map((p) => [String(p.id), clean(p.name, 60)]));
  const bySteam = new Map();
  (dossier?.players || []).forEach((p) => {
    const steamid = String(p?.steamid || '');
    const pid = String(p?.player_id || `steam:${steamid}`);
    const siteName = p?.site_player_id ? sitePlayerMap.get(String(p.site_player_id)) : '';
    const entry = {
      playerId: pid,
      steamid,
      displayName: siteName || p?.display_name || p?.names_seen?.[0] || steamid,
      demoDisplayName: p?.display_name || '',
      sitePlayerId: p?.site_player_id || null,
      namesSeen: p?.names_seen || [],
    };
    if (steamid) bySteam.set(steamid, entry);
    bySteam.set(pid, entry);
  });
  return bySteam;
}

function matchDossierPlayer(dossier, playerQuery, dataPlayers = []) {
  const q = String(playerQuery || '').trim();
  if (!q) return null;
  const qNorm = normMatchToken(q);
  const siteNameMap = new Map((dataPlayers || []).map((p) => [String(p.id), clean(p.name, 60)]));
  const players = Array.isArray(dossier?.players) ? dossier.players : [];

  return (
    players.find(
      (p) =>
        String(p?.site_player_id || '') === q ||
        String(p?.steamid || '') === q ||
        String(p?.player_id || '') === q
    ) ||
    players.find((p) => {
      const siteName = p?.site_player_id ? siteNameMap.get(String(p.site_player_id)) || '' : '';
      const allNames = [siteName, p?.display_name, ...(p?.names_seen || [])].filter(Boolean);
      return allNames.some((n) => {
        const nn = normMatchToken(n);
        return nn && (nn === qNorm || (qNorm.length >= 3 && (nn.includes(qNorm) || qNorm.includes(nn))));
      });
    }) ||
    null
  );
}

function resolveDossierActorLabel(idOrSteam, playerLookup) {
  if (!idOrSteam) return null;
  const entry = playerLookup.get(String(idOrSteam));
  return entry ? `${entry.displayName} (${entry.playerId})` : String(idOrSteam);
}

const CS2_ROUND_END_REASON_LABELS = {
  1: 'انفجار بمب (Bomb Exploded)',
  7: 'خنثی‌سازی بمب (Bomb Defused)',
  8: 'حذف کامل تروریست‌ها (CT Elimination)',
  9: 'حذف کامل کانترها (T Elimination)',
  12: 'اتمام زمان راند (Target Saved)',
};

function cleanWeaponSlug(weapon) {
  return String(weapon || 'unknown')
    .trim()
    .toLowerCase()
    .replace(/^weapon_/, '');
}

function classifyUtilityWeapon(weapon) {
  const w = cleanWeaponSlug(weapon);
  if (w.includes('flash')) return 'flashbang';
  if (w.includes('smoke')) return 'smokegrenade';
  if (w.includes('hegrenade')) return 'hegrenade';
  if (w.includes('molotov') || w.includes('incgrenade')) return 'molotov_inc';
  if (w.includes('decoy')) return 'decoy';
  return null;
}

function classifyHitgroupBucket(hitgroup) {
  const h = String(hitgroup || '').trim().toLowerCase();
  if (!h || h === 'generic' || h === 'gear') return null;
  if (h === 'head') return 'head';
  if (h === 'chest') return 'chest';
  if (h === 'stomach') return 'stomach';
  return 'limb';
}

function resolveDossierTeamRoster(dossier, dataPlayers = [], dataMatches = []) {
  const players = Array.isArray(dossier?.players) ? dossier.players : [];
  const rounds = Array.isArray(dossier?.rounds) ? dossier.rounds : [];
  const ts = dossier?.match?.team_score || {};
  const siteMatchId = dossier?.match?.site_match_id ? String(dossier.match.site_match_id) : '';
  const siteMatch = siteMatchId ? (dataMatches || []).find((m) => String(m.id) === siteMatchId) : null;

  const team1Id = clean(siteMatch?.team1Id || ts.team1_id || 'team1', 60) || 'team1';
  const team2Id = clean(siteMatch?.team2Id || ts.team2_id || 'team2', 60) || 'team2';
  const team1Name = clean(siteMatch?.team1Name || ts.team1_name || 'تیم ۱', 60) || 'تیم ۱';
  const team2Name = clean(siteMatch?.team2Name || ts.team2_name || 'تیم ۲', 60) || 'تیم ۲';

  const playerTeamById = new Map();
  if (siteMatch && Array.isArray(siteMatch.stats)) {
    const siteTeamByPlayerId = new Map();
    siteMatch.stats.forEach((s) => {
      if (s?.playerId && s?.teamId) siteTeamByPlayerId.set(String(s.playerId), String(s.teamId));
    });
    players.forEach((p) => {
      const tid = p?.site_player_id ? siteTeamByPlayerId.get(String(p.site_player_id)) : null;
      if (tid) playerTeamById.set(String(p.player_id), tid);
    });
  }

  // Fallback / cross-check via round co-occurrence (Squad A vs Squad B)
  if (playerTeamById.size < players.length) {
    const firstValidRound = rounds.find((r) => !r?.result?.is_knife_round && Array.isArray(r.players) && r.players.length >= 2) || rounds[0];
    const startCT = new Set();
    const startT = new Set();
    (firstValidRound?.players || []).forEach((rp) => {
      if (rp.side === 'CT') startCT.add(String(rp.player_id));
      else if (rp.side === 'T') startT.add(String(rp.player_id));
    });

    // Determine whether startCT corresponds to team1 or team2
    let ctWinsAsStartSquad = 0;
    let tWinsAsStartSquad = 0;
    rounds.forEach((r) => {
      if (r?.result?.is_knife_round) return;
      const wSide = r?.result?.winner_side;
      if (wSide !== 'CT' && wSide !== 'T') return;
      let ctVotesA = 0;
      let tVotesA = 0;
      (r.players || []).forEach((rp) => {
        if (startCT.has(String(rp.player_id))) {
          if (rp.side === 'CT') ctVotesA += 1;
          else if (rp.side === 'T') tVotesA += 1;
        }
      });
      const squadASide = ctVotesA >= tVotesA ? 'CT' : 'T';
      if (wSide === squadASide) ctWinsAsStartSquad += 1;
      else tWinsAsStartSquad += 1;
    });

    let squadATeamId = team1Id;
    let squadBTeamId = team2Id;
    const knownVotesForA = {};
    startCT.forEach((pid) => {
      const tid = playerTeamById.get(pid);
      if (tid) knownVotesForA[tid] = (knownVotesForA[tid] || 0) + 1;
    });
    if ((knownVotesForA[team2Id] || 0) > (knownVotesForA[team1Id] || 0)) {
      squadATeamId = team2Id;
      squadBTeamId = team1Id;
    } else if (!Object.keys(knownVotesForA).length && ts[team1Id] != null && ts[team2Id] != null) {
      const s1 = Number(ts[team1Id]);
      const s2 = Number(ts[team2Id]);
      if (s1 !== s2 && ctWinsAsStartSquad === s2 && tWinsAsStartSquad === s1) {
        squadATeamId = team2Id;
        squadBTeamId = team1Id;
      }
    }

    // Propagate squad membership across rounds for players missing in R1
    const squadMap = new Map();
    startCT.forEach((pid) => squadMap.set(pid, squadATeamId));
    startT.forEach((pid) => squadMap.set(pid, squadBTeamId));
    rounds.forEach((r) => {
      if (r?.result?.is_knife_round) return;
      let ctScoreA = 0;
      let ctScoreB = 0;
      (r.players || []).forEach((rp) => {
        const assigned = squadMap.get(String(rp.player_id));
        if (!assigned) return;
        if (rp.side === 'CT') {
          if (assigned === squadATeamId) ctScoreA += 1;
          else ctScoreB += 1;
        } else if (rp.side === 'T') {
          if (assigned === squadATeamId) ctScoreB += 1;
          else ctScoreA += 1;
        }
      });
      const ctTeam = ctScoreA >= ctScoreB ? squadATeamId : squadBTeamId;
      const tTeam = ctTeam === squadATeamId ? squadBTeamId : squadATeamId;
      (r.players || []).forEach((rp) => {
        const pid = String(rp.player_id);
        if (!squadMap.has(pid) && (rp.side === 'CT' || rp.side === 'T')) {
          squadMap.set(pid, rp.side === 'CT' ? ctTeam : tTeam);
        }
      });
    });

    players.forEach((p) => {
      const pid = String(p.player_id);
      if (!playerTeamById.has(pid) && squadMap.has(pid)) {
        playerTeamById.set(pid, squadMap.get(pid));
      }
    });
  }

  return {
    teams: [
      { teamId: team1Id, teamName: team1Name, officialScore: ts[team1Id] != null ? num(ts[team1Id]) : null },
      { teamId: team2Id, teamName: team2Name, officialScore: ts[team2Id] != null ? num(ts[team2Id]) : null },
    ],
    playerTeamById,
    teamNameById: new Map([
      [team1Id, team1Name],
      [team2Id, team2Name],
    ]),
  };
}

function computeDossierCoachingInsights(dossier, dataPlayers = [], dataMatches = [], targetPlayerQuery = '') {
  if (!dossier) return null;
  const lookup = buildDossierPlayerLookup(dossier, dataPlayers);
  const roster = resolveDossierTeamRoster(dossier, dataPlayers, dataMatches);
  const players = Array.isArray(dossier.players) ? dossier.players : [];
  const rounds = (Array.isArray(dossier.rounds) ? dossier.rounds : []).filter((r) => !r?.result?.is_knife_round);
  const timeline = Array.isArray(dossier.event_timeline) ? dossier.event_timeline : [];
  const tickRate = Math.max(32, Math.round(num(dossier.match?.tick_rate) || 64));
  const tradeWindowTicks = tickRate * 5;

  const roundInfoMap = new Map();
  const teamBuckets = new Map();
  roster.teams.forEach((t) => {
    teamBuckets.set(t.teamId, {
      teamId: t.teamId,
      teamName: t.teamName,
      officialScore: t.officialScore,
      roundsWon: 0,
      ctPlayed: 0,
      ctWon: 0,
      tPlayed: 0,
      tWon: 0,
      pistolPlayed: 0,
      pistolWon: 0,
      otPlayed: 0,
      otWon: 0,
      bombPlants: 0,
      postPlantWins: 0,
      enemyPlantedAgainstCT: 0,
      ctRetakeWins: 0,
      ctDefuses: 0,
      openingKills: 0,
      openingKillRoundWins: 0,
      enemyBlinds: 0,
      teamBlinds: 0,
      selfBlinds: 0,
      utilityThrown: { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0 },
      utilityDamage: 0,
      winReasons: { bomb_exploded: 0, bomb_defused: 0, ct_elim: 0, t_elim: 0, time_expired: 0 },
      maxLossStreakCT: 0,
      maxLossStreakT: 0,
      _curLossCT: 0,
      _curLossT: 0,
      rosterNames: [],
    });
  });

  players.forEach((p) => {
    const tid = roster.playerTeamById.get(String(p.player_id));
    const pName = (lookup.get(String(p.steamid)) || {}).displayName || p.display_name;
    if (tid && teamBuckets.has(tid)) {
      teamBuckets.get(tid).rosterNames.push(pName);
    }
  });

  // Pre-index timeline events by round for fast, single-pass aggregation
  const eventsByRound = new Map();
  timeline.forEach((ev) => {
    const rn = Number(ev?.round_number);
    if (!Number.isFinite(rn) || rn <= 0) return;
    if (!eventsByRound.has(rn)) eventsByRound.set(rn, []);
    eventsByRound.get(rn).push(ev);
  });

  // Determine each round's CT team / T team, winner team, bomb plant, first kill
  const [teamAId, teamBId] = roster.teams.map((t) => t.teamId);
  rounds.forEach((r) => {
    const rn = Number(r.round_number);
    const votes = { [teamAId]: { CT: 0, T: 0 }, [teamBId]: { CT: 0, T: 0 } };
    (r.players || []).forEach((rp) => {
      const tid = roster.playerTeamById.get(String(rp.player_id));
      if (tid && votes[tid] && (rp.side === 'CT' || rp.side === 'T')) {
        votes[tid][rp.side] += 1;
      }
    });
    const ctTeamId = votes[teamAId].CT + votes[teamBId].T >= votes[teamBId].CT + votes[teamAId].T ? teamAId : teamBId;
    const tTeamId = ctTeamId === teamAId ? teamBId : teamAId;
    const wSide = r?.result?.winner_side === 'CT' || r?.result?.winner_side === 'T' ? r.result.winner_side : null;
    const winnerTeamId = wSide === 'CT' ? ctTeamId : wSide === 'T' ? tTeamId : null;
    const reasonCode = Number(r?.result?.reason || 0);
    const rEvs = eventsByRound.get(rn) || [];
    const bombPlanted = rEvs.some((e) => e.type === 'bomb' && e.event === 'planted');
    const bombDefused = rEvs.some((e) => e.type === 'bomb' && e.event === 'defused');
    const firstKill = rEvs.find((e) => e.type === 'kill' && e.credits_player_kill_stat !== false);
    const isPistol = rn === 1 || rn === 13;
    const isOT = rn >= 25;

    roundInfoMap.set(rn, {
      roundNumber: rn,
      ctTeamId,
      tTeamId,
      wSide,
      winnerTeamId,
      reasonCode,
      reasonLabel: CS2_ROUND_END_REASON_LABELS[reasonCode] || `کد ${reasonCode || 'نامشخص'}`,
      bombPlanted,
      bombDefused,
      isPistol,
      isOT,
    });

    const ctBucket = teamBuckets.get(ctTeamId);
    const tBucket = teamBuckets.get(tTeamId);
    if (ctBucket && tBucket) {
      ctBucket.ctPlayed += 1;
      tBucket.tPlayed += 1;
      if (isPistol) {
        ctBucket.pistolPlayed += 1;
        tBucket.pistolPlayed += 1;
      }
      if (isOT) {
        ctBucket.otPlayed += 1;
        tBucket.otPlayed += 1;
      }
      if (bombPlanted) {
        tBucket.bombPlants += 1;
        ctBucket.enemyPlantedAgainstCT += 1;
        if (wSide === 'T') tBucket.postPlantWins += 1;
        if (wSide === 'CT') ctBucket.ctRetakeWins += 1;
      }
      if (bombDefused) ctBucket.ctDefuses += 1;

      if (firstKill?.attacker_id) {
        const fkTeam = roster.playerTeamById.get(String(firstKill.attacker_id));
        if (fkTeam && teamBuckets.has(fkTeam)) {
          const fb = teamBuckets.get(fkTeam);
          fb.openingKills += 1;
          if (fkTeam === winnerTeamId) fb.openingKillRoundWins += 1;
        }
      }

      if (wSide === 'CT') {
        ctBucket.roundsWon += 1;
        ctBucket.ctWon += 1;
        if (isPistol) ctBucket.pistolWon += 1;
        if (isOT) ctBucket.otWon += 1;
        ctBucket._curLossCT = 0;
        tBucket._curLossT += 1;
        tBucket.maxLossStreakT = Math.max(tBucket.maxLossStreakT, tBucket._curLossT);
        if (reasonCode === 7) ctBucket.winReasons.bomb_defused += 1;
        else if (reasonCode === 12) ctBucket.winReasons.time_expired += 1;
        else ctBucket.winReasons.ct_elim += 1;
      } else if (wSide === 'T') {
        tBucket.roundsWon += 1;
        tBucket.tWon += 1;
        if (isPistol) tBucket.pistolWon += 1;
        if (isOT) tBucket.otWon += 1;
        tBucket._curLossT = 0;
        ctBucket._curLossCT += 1;
        ctBucket.maxLossStreakCT = Math.max(ctBucket.maxLossStreakCT, ctBucket._curLossCT);
        if (reasonCode === 1) tBucket.winReasons.bomb_exploded += 1;
        else tBucket.winReasons.t_elim += 1;
      }
    }
  });

  // Compute trade events across the match (attacker traded within 5s by victim's teammate)
  const tradedVictimEvents = new Set();
  for (const [rn, rEvs] of eventsByRound.entries()) {
    if (!roundInfoMap.has(rn)) continue;
    const kills = rEvs.filter((e) => e.type === 'kill' && e.credits_player_kill_stat !== false).sort((a, b) => num(a.tick) - num(b.tick));
    for (let i = 0; i < kills.length; i++) {
      const k1 = kills[i];
      for (let j = i + 1; j < kills.length; j++) {
        const k2 = kills[j];
        if (num(k2.tick) - num(k1.tick) > tradeWindowTicks) break;
        if (k2.victim_id === k1.attacker_id && k2.attacker_side && k2.attacker_side === k1.victim_side) {
          tradedVictimEvents.add(k1);
          break;
        }
      }
    }
  }

  // Per-player deep coaching metrics
  const playerMetrics = players.map((p) => {
    const pid = String(p.player_id);
    const info = lookup.get(String(p.steamid)) || {};
    const displayName = info.displayName || p.display_name;
    const teamId = roster.playerTeamById.get(pid) || null;
    const teamName = teamId ? roster.teamNameById.get(teamId) || teamId : 'نامشخص';
    const agg = p.match_aggregate_from_decoder || {};

    const ct = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
    const t = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
    const pistol = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
    const ot = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
    const multikills = { k2: 0, k3: 0, k4: 0, k5: 0 };
    const utilThrown = { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 };
    let zeroUtilRounds = 0;
    let knifeShots = 0;
    let openKillTeamWins = 0;
    let openKillTotal = 0;
    let openDeathTeamWins = 0;
    let openDeathTotal = 0;
    const roundDigests = [];

    (p.rounds || []).forEach((pr) => {
      const rn = Number(pr.round_number);
      const rInfo = roundInfoMap.get(rn);
      if (!rInfo) return;
      const st = pr.stats || {};
      const side = pr.side === 'CT' || pr.side === 'T' ? pr.side : null;
      const sideBucket = side === 'CT' ? ct : side === 'T' ? t : null;

      const rk = num(st.kills);
      const rd = num(st.deaths);
      const ra = num(st.assists);
      const rdmg = num(st.damage_dealt);
      const rrecv = num(st.damage_received);
      const rok = num(st.opening_kills);
      const rod = num(st.opening_deaths);
      const rhs = num(st.headshot_kills);
      const rtk = num(st.trade_kills);

      if (sideBucket) {
        sideBucket.rounds += 1;
        sideBucket.kills += rk;
        sideBucket.deaths += rd;
        sideBucket.assists += ra;
        sideBucket.dmg += rdmg;
        sideBucket.dmgRecv += rrecv;
        sideBucket.ok += rok;
        sideBucket.od += rod;
        sideBucket.hs += rhs;
        sideBucket.tk += rtk;
      }
      if (rInfo.isPistol) {
        pistol.rounds += 1;
        pistol.kills += rk;
        pistol.deaths += rd;
        pistol.dmg += rdmg;
      }
      if (rInfo.isOT) {
        ot.rounds += 1;
        ot.kills += rk;
        ot.deaths += rd;
        ot.dmg += rdmg;
      }
      multikills.k2 += num(st['2k_rounds']);
      multikills.k3 += num(st['3k_rounds']);
      multikills.k4 += num(st['4k_rounds']);
      multikills.k5 += num(st['5k_rounds']);

      if (rok > 0) {
        openKillTotal += 1;
        if (teamId && rInfo.winnerTeamId === teamId) openKillTeamWins += 1;
      }
      if (rod > 0) {
        openDeathTotal += 1;
        if (teamId && rInfo.winnerTeamId === teamId) openDeathTeamWins += 1;
      }

      let roundUtilCount = 0;
      const sbw = st.shots_by_weapon || {};
      Object.entries(sbw).forEach(([wName, cnt]) => {
        const c = num(cnt);
        if (!c) return;
        const slug = cleanWeaponSlug(wName);
        if (slug.includes('knife') || slug.includes('bayonet') || slug.includes('karambit')) {
          knifeShots += c;
        }
        const uType = classifyUtilityWeapon(wName);
        if (uType) {
          utilThrown[uType] += c;
          if (uType !== 'decoy') roundUtilCount += c;
        }
      });
      if (roundUtilCount === 0) zeroUtilRounds += 1;

      if (teamId && teamBuckets.has(teamId)) {
        const tb = teamBuckets.get(teamId);
        Object.entries(sbw).forEach(([wName, cnt]) => {
          const uType = classifyUtilityWeapon(wName);
          if (uType && uType !== 'decoy') tb.utilityThrown[uType] += num(cnt);
        });
      }

      roundDigests.push({
        roundNumber: rn,
        side: side || '?',
        wonRound: Boolean(teamId && rInfo.winnerTeamId === teamId),
        kills: rk,
        deaths: rd,
        damage: rdmg,
        openingKill: rok,
        openingDeath: rod,
        utilThrown: roundUtilCount,
        reasonLabel: rInfo.reasonLabel,
        impactScore: rk * 2 + (rok ? 1.5 : 0) + rtk * 0.8 + rdmg / 100 - rd * 1.1 - rod * 1.5,
      });
    });

    // Event-level analysis for player
    const killWeapons = {};
    const killHsWeapons = {};
    const killedByWeapons = {};
    const killedByPlayers = {};
    const hitgroups = { head: 0, chest: 0, stomach: 0, limb: 0 };
    let hitgroupDmgTotal = 0;
    let heDamage = 0;
    let molotovDamage = 0;
    let deathsTotal = 0;
    let deathsTraded = 0;
    let enemyBlinds = 0;
    let effectiveEnemyBlinds = 0;
    let enemyBlindDurSum = 0;
    let teamBlinds = 0;
    let selfBlinds = 0;
    const teamBlindRounds = {};

    timeline.forEach((ev) => {
      if (!roundInfoMap.has(Number(ev?.round_number))) return;
      if (ev.type === 'kill' && ev.credits_player_kill_stat !== false) {
        if (ev.attacker_id === pid) {
          const w = cleanWeaponSlug(ev.weapon);
          killWeapons[w] = (killWeapons[w] || 0) + 1;
          if (ev.headshot) killHsWeapons[w] = (killHsWeapons[w] || 0) + 1;
        }
        if (ev.victim_id === pid) {
          deathsTotal += 1;
          if (tradedVictimEvents.has(ev)) deathsTraded += 1;
          const kw = cleanWeaponSlug(ev.weapon);
          killedByWeapons[kw] = (killedByWeapons[kw] || 0) + 1;
          const killerName = resolveDossierActorLabel(ev.attacker_id, lookup) || ev.attacker_id;
          if (killerName) killedByPlayers[killerName] = (killedByPlayers[killerName] || 0) + 1;
        }
      } else if (ev.type === 'damage' && ev.attacker_id === pid && ev.attacker_side !== ev.victim_side) {
        const dmgH = num(ev.damage_health);
        const w = cleanWeaponSlug(ev.weapon);
        if (w.includes('hegrenade')) heDamage += dmgH;
        else if (w.includes('inferno') || w.includes('molotov') || w.includes('incgrenade')) molotovDamage += dmgH;
        const hg = classifyHitgroupBucket(ev.hitgroup);
        if (hg && dmgH > 0) {
          hitgroups[hg] += dmgH;
          hitgroupDmgTotal += dmgH;
        }
      } else if (ev.type === 'blind' && ev.attacker_id === pid) {
        const dur = num(ev.duration_seconds);
        if (ev.victim_id === pid) {
          selfBlinds += 1;
          if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).selfBlinds += 1;
        } else if (ev.attacker_side && ev.attacker_side === ev.victim_side) {
          teamBlinds += 1;
          const rn = Number(ev.round_number);
          teamBlindRounds[rn] = (teamBlindRounds[rn] || 0) + 1;
          if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).teamBlinds += 1;
        } else {
          enemyBlinds += 1;
          enemyBlindDurSum += dur;
          if (dur >= 1.2) effectiveEnemyBlinds += 1;
          if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).enemyBlinds += 1;
        }
      }
    });

    if (teamId && teamBuckets.has(teamId)) {
      teamBuckets.get(teamId).utilityDamage += num(agg.utility_damage) || (heDamage + molotovDamage);
    }

    const roundsPlayed = Math.max(1, rounds.length || num(agg.rounds_played));
    const totalKills = num(agg.kills);
    const totalDeaths = num(agg.deaths);
    const totalBlinds = enemyBlinds + teamBlinds + selfBlinds;
    const totalUtilCount = utilThrown.flashbang + utilThrown.smokegrenade + utilThrown.hegrenade + utilThrown.molotov_inc;
    const formatSide = (b) => ({
      rounds: b.rounds,
      kills: b.kills,
      deaths: b.deaths,
      assists: b.assists,
      kd: Math.round((b.deaths ? b.kills / b.deaths : b.kills) * 100) / 100,
      adr: b.rounds ? Math.round((b.dmg / b.rounds) * 10) / 10 : 0,
      hsPct: b.kills ? Math.round((b.hs / b.kills) * 100) : 0,
      openingKills: b.ok,
      openingDeaths: b.od,
      openingWinPct: b.ok + b.od > 0 ? Math.round((b.ok / (b.ok + b.od)) * 100) : null,
      tradeKills: b.tk,
      damageReceivedPerRound: b.rounds ? Math.round((b.dmgRecv / b.rounds) * 10) / 10 : 0,
    });

    const sortedRounds = [...roundDigests].sort((a, b) => b.impactScore - a.impactScore);
    const bestRounds = sortedRounds.slice(0, 3).map((r) => ({
      roundNumber: r.roundNumber,
      side: r.side,
      wonRound: r.wonRound,
      kills: r.kills,
      deaths: r.deaths,
      damage: r.damage,
      openingKill: r.openingKill,
    }));
    const costlyRounds = [...roundDigests]
      .sort((a, b) => {
        const aCost = (a.openingDeath ? 3 : 0) + (teamBlindRounds[a.roundNumber] || 0) * 1.4 + (a.deaths && !a.kills ? 1.5 : 0) - a.kills;
        const bCost = (b.openingDeath ? 3 : 0) + (teamBlindRounds[b.roundNumber] || 0) * 1.4 + (b.deaths && !b.kills ? 1.5 : 0) - b.kills;
        return bCost - aCost || a.impactScore - b.impactScore;
      })
      .slice(0, 3)
      .map((r) => ({
        roundNumber: r.roundNumber,
        side: r.side,
        wonRound: r.wonRound,
        kills: r.kills,
        deaths: r.deaths,
        openingDeath: r.openingDeath,
        teamBlindsInRound: teamBlindRounds[r.roundNumber] || 0,
        utilThrown: r.utilThrown,
        reasonLabel: r.reasonLabel,
      }));

    return {
      player_id: pid,
      steamid: String(p.steamid || ''),
      site_player_id: p.site_player_id || null,
      name: displayName,
      teamId,
      teamName,
      agg: {
        rounds_played: roundsPlayed,
        kills: totalKills,
        deaths: totalDeaths,
        assists: num(agg.assists),
        kd: Math.round((totalDeaths ? totalKills / totalDeaths : totalKills) * 100) / 100,
        adr: Math.round(num(agg.adr) * 10) / 10,
        hs_percent: Math.round(num(agg.hs_percent)),
        kast_pct: agg.kast != null ? Math.round(num(agg.kast) <= 1 ? num(agg.kast) * 100 : num(agg.kast)) : null,
        mvps: num(agg.mvps),
        clutches_won: num(agg.clutches_won),
        utility_damage: num(agg.utility_damage),
        flash_assists: num(agg.flash_assists),
      },
      ct: formatSide(ct),
      t: formatSide(t),
      openingDuels: {
        kills: ct.ok + t.ok,
        deaths: ct.od + t.od,
        diff: ct.ok + t.ok - (ct.od + t.od),
        winPct: ct.ok + t.ok + ct.od + t.od > 0 ? Math.round(((ct.ok + t.ok) / (ct.ok + t.ok + ct.od + t.od)) * 100) : null,
        teamWinPctOnOpeningKill: openKillTotal ? Math.round((openKillTeamWins / openKillTotal) * 100) : null,
        teamWinPctOnOpeningDeath: openDeathTotal ? Math.round((openDeathTeamWins / openDeathTotal) * 100) : null,
      },
      trades: {
        tradeKills: ct.tk + t.tk,
        deathsTotal,
        deathsTraded,
        untradedDeaths: Math.max(0, deathsTotal - deathsTraded),
        untradedDeathPct: deathsTotal ? Math.round(((deathsTotal - deathsTraded) / deathsTotal) * 100) : 0,
      },
      flashAudit: {
        flashesThrown: utilThrown.flashbang,
        enemyBlinds,
        effectiveEnemyBlinds,
        avgEnemyBlindSec: enemyBlinds ? Math.round((enemyBlindDurSum / enemyBlinds) * 100) / 100 : 0,
        teamBlinds,
        selfBlinds,
        friendlyBlindPct: totalBlinds ? Math.round(((teamBlinds + selfBlinds) / totalBlinds) * 100) : 0,
        flashAssists: num(agg.flash_assists),
      },
      utilityAudit: {
        ...utilThrown,
        totalUtilThrown: totalUtilCount,
        utilPer10Rounds: Math.round((totalUtilCount / roundsPlayed) * 100) / 10,
        zeroUtilRounds,
        zeroUtilRoundsPct: Math.round((zeroUtilRounds / roundsPlayed) * 100),
        heDamage,
        molotovDamage,
        knifeShots,
      },
      aimAndWeapons: {
        hitgroupDamagePct: hitgroupDmgTotal
          ? {
              head: Math.round((hitgroups.head / hitgroupDmgTotal) * 100),
              chest: Math.round((hitgroups.chest / hitgroupDmgTotal) * 100),
              stomach: Math.round((hitgroups.stomach / hitgroupDmgTotal) * 100),
              limb: Math.round((hitgroups.limb / hitgroupDmgTotal) * 100),
            }
          : null,
        topKillWeapons: Object.entries(killWeapons)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([weapon, kills]) => ({
            weapon,
            kills,
            hsPct: kills ? Math.round(((killHsWeapons[weapon] || 0) / kills) * 100) : 0,
          })),
        killedByWeapons: Object.entries(killedByWeapons)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([weapon, count]) => ({ weapon, count })),
        mostKilledByOpponent: Object.entries(killedByPlayers)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([opponent, count]) => ({ opponent, count })),
      },
      phases: {
        pistol: {
          rounds: pistol.rounds,
          kills: pistol.kills,
          deaths: pistol.deaths,
          adr: pistol.rounds ? Math.round((pistol.dmg / pistol.rounds) * 10) / 10 : 0,
        },
        overtime: ot.rounds
          ? {
              rounds: ot.rounds,
              kills: ot.kills,
              deaths: ot.deaths,
              adr: Math.round((ot.dmg / ot.rounds) * 10) / 10,
            }
          : null,
        multikills,
      },
      notableRounds: { bestRounds, costlyRounds },
    };
  });

  const teamsReport = Array.from(teamBuckets.values()).map((tb) => ({
    teamId: tb.teamId,
    teamName: tb.teamName,
    officialScore: tb.officialScore,
    roundsWonFromEvents: tb.roundsWon,
    roster: tb.rosterNames,
    ctSide: {
      played: tb.ctPlayed,
      won: tb.ctWon,
      winPct: tb.ctPlayed ? Math.round((tb.ctWon / tb.ctPlayed) * 100) : 0,
      maxLossStreak: tb.maxLossStreakCT,
      enemyPlantsFaced: tb.enemyPlantedAgainstCT,
      retakeWins: tb.ctRetakeWins,
      retakeWinPct: tb.enemyPlantedAgainstCT ? Math.round((tb.ctRetakeWins / tb.enemyPlantedAgainstCT) * 100) : null,
      defuses: tb.ctDefuses,
    },
    tSide: {
      played: tb.tPlayed,
      won: tb.tWon,
      winPct: tb.tPlayed ? Math.round((tb.tWon / tb.tPlayed) * 100) : 0,
      maxLossStreak: tb.maxLossStreakT,
      bombPlants: tb.bombPlants,
      postPlantWins: tb.postPlantWins,
      postPlantWinPct: tb.bombPlants ? Math.round((tb.postPlantWins / tb.bombPlants) * 100) : null,
    },
    pistolRounds: {
      played: tb.pistolPlayed,
      won: tb.pistolWon,
    },
    overtimeRounds: tb.otPlayed ? { played: tb.otPlayed, won: tb.otWon } : null,
    openingKillConversion: {
      openingKills: tb.openingKills,
      roundsWonAfterOpeningKill: tb.openingKillRoundWins,
      conversionPct: tb.openingKills ? Math.round((tb.openingKillRoundWins / tb.openingKills) * 100) : null,
    },
    utilitySummary: {
      ...tb.utilityThrown,
      utilityDamage: tb.utilityDamage,
      enemyBlinds: tb.enemyBlinds,
      teamBlinds: tb.teamBlinds,
      selfBlinds: tb.selfBlinds,
      friendlyBlindPct:
        tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds > 0
          ? Math.round(((tb.teamBlinds + tb.selfBlinds) / (tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds)) * 100)
          : 0,
    },
    winReasons: tb.winReasons,
  }));

  const targetObj = targetPlayerQuery ? matchDossierPlayer(dossier, targetPlayerQuery, dataPlayers) : null;
  const targetMetrics = targetObj ? playerMetrics.find((m) => m.player_id === String(targetObj.player_id)) || null : null;

  const hasEconomy = rounds.some((r) => Array.isArray(r.economy_by_side) && r.economy_by_side.length > 0);
  const hasDurations = rounds.some((r) => num(r.duration_seconds_live) > 0);

  return {
    map_name: dossier.match?.map_name || null,
    site_match_id: dossier.match?.site_match_id || null,
    round_count: rounds.length,
    score_by_side_total: dossier.summary?.score_by_side || dossier.match?.rounds_won_by_round_end_side || null,
    team_score: dossier.match?.team_score || null,
    data_coverage_and_limits: {
      non_knife_rounds_analyzed: rounds.length,
      tick_rate: tickRate,
      has_economy_by_side: hasEconomy,
      has_round_live_durations: hasDurations,
      has_raw_grenade_coords_ref: Boolean(dossier.raw_archive_reference),
      unavailable_in_dossier: [
        'صدای تیمی و ارتباطات صوتی (Voice Comms)',
        'مختصات دقیق لحظه‌به‌لحظه و زاویه دید/کراس‌هیر بازیکن (POV / Crosshair placement)',
        ...(hasEconomy ? [] : ['جزئیات ارزش اکونومی/خرید هر راند در economy_by_side این فایل خالی است (برای خریدها فقط می‌توان از item_events در raw.json بررسی کرد)']),
      ],
    },
    teams_tactical_report: teamsReport,
    ...(targetMetrics
      ? {
          focused_player_coaching: targetMetrics,
          all_players_compact: playerMetrics.map((m) => ({
            name: m.name,
            teamName: m.teamName,
            kd: m.agg.kd,
            adr: m.agg.adr,
            kast_pct: m.agg.kast_pct,
            ct_kd: m.ct.kd,
            ct_adr: m.ct.adr,
            t_kd: m.t.kd,
            t_adr: m.t.adr,
            ok_od: `${m.openingDuels.kills}/${m.openingDuels.deaths}`,
            untraded_death_pct: m.trades.untradedDeathPct,
            flashes_e_t_s: `${m.flashAudit.enemyBlinds}/${m.flashAudit.teamBlinds}/${m.flashAudit.selfBlinds}`,
            util_total: m.utilityAudit.totalUtilThrown,
          })),
        }
      : {
          players_coaching_profiles: playerMetrics,
        }),
  };
}

function queryMatchDossierSection(dossier, args = {}, dataPlayers = [], dataMatches = []) {
  if (!dossier) return { error: 'فایل match.json برای این دمو یافت نشد.' };
  const section = String(args.section || 'overview').toLowerCase();
  const lookup = buildDossierPlayerLookup(dossier, dataPlayers);

  if (section === 'coaching' || section === 'team') {
    const insights = computeDossierCoachingInsights(dossier, dataPlayers, dataMatches, args.playerQuery || '');
    return {
      contract: dossier.contract,
      contract_version: dossier.contract_version,
      ...insights,
    };
  }

  if (section === 'overview') {
    const playersCompact = (dossier.players || []).map((p) => {
      const info = lookup.get(String(p.steamid)) || {};
      return {
        player_id: p.player_id,
        steamid: p.steamid,
        site_player_id: p.site_player_id || null,
        site_name: info.displayName || p.display_name,
        demo_display_name: p.display_name,
        names_seen: p.names_seen,
        sides_seen: p.sides_seen,
        identity_match_status: p.identity_match_status,
        rounds_played_from_decoder: p.rounds_played_from_decoder,
        match_aggregate_from_decoder: p.match_aggregate_from_decoder || null,
      };
    });
    const roundsSummary = (dossier.rounds || []).map((r) => ({
      round_number: r.round_number,
      duration_seconds_live: r.duration_seconds_live,
      result: r.result,
      economy_by_side: r.economy_by_side,
      kill_count: (r.timeline || []).filter((e) => e.type === 'kill').length,
      bomb_events: (r.timeline || []).filter((e) => e.type === 'bomb').map((e) => ({
        event: e.event,
        bombsite: e.bombsite,
        player: resolveDossierActorLabel(e.player_id, lookup),
      })),
    }));
    return {
      contract: dossier.contract,
      contract_version: dossier.contract_version,
      provenance: dossier.provenance,
      match: dossier.match,
      summary: dossier.summary,
      teams: dossier.teams,
      players: playersCompact,
      rounds_summary: roundsSummary,
      coverage: dossier.coverage,
      raw_archive_reference: dossier.raw_archive_reference,
    };
  }

  if (section === 'round') {
    const rn = Math.round(num(args.roundNumber));
    const roundObj = (dossier.rounds || []).find((r) => Number(r.round_number) === rn);
    if (!roundObj) {
      return { error: `راند شماره ${rn} در dossier یافت نشد.`, available_rounds: (dossier.rounds || []).map((r) => r.round_number) };
    }
    return {
      contract_version: dossier.contract_version,
      map_name: dossier.match?.map_name || null,
      round: {
        ...roundObj,
        players: (roundObj.players || []).map((rp) => ({
          ...rp,
          resolved_name: (lookup.get(String(rp.steamid)) || {}).displayName || rp.name,
        })),
        timeline: (roundObj.timeline || []).slice(0, 120).map((ev) => ({
          ...ev,
          attacker_label: resolveDossierActorLabel(ev.attacker_id, lookup),
          victim_label: resolveDossierActorLabel(ev.victim_id, lookup),
          assister_label: resolveDossierActorLabel(ev.assister_id, lookup),
          player_label: resolveDossierActorLabel(ev.player_id, lookup),
        })),
      },
    };
  }

  if (section === 'player') {
    const playerObj = matchDossierPlayer(dossier, args.playerQuery, dataPlayers);
    if (!playerObj) {
      return {
        error: `بازیکن «${clean(args.playerQuery, 60)}» در این dossier یافت نشد.`,
        available_players: Array.from(lookup.values()).filter((v, i, a) => a.findIndex((x) => x.steamid === v.steamid) === i),
      };
    }
    const insights = computeDossierCoachingInsights(dossier, dataPlayers, dataMatches, playerObj.player_id);
    return {
      contract_version: dossier.contract_version,
      map_name: dossier.match?.map_name || null,
      team_score: dossier.match?.team_score || null,
      player_coaching_profile: insights?.focused_player_coaching || null,
      player_raw_rounds: {
        player_id: playerObj.player_id,
        steamid: playerObj.steamid,
        site_player_id: playerObj.site_player_id || null,
        resolved_name: (lookup.get(String(playerObj.steamid)) || {}).displayName || playerObj.display_name,
        demo_display_name: playerObj.display_name,
        match_aggregate_from_decoder: playerObj.match_aggregate_from_decoder,
        rounds: playerObj.rounds,
      },
    };
  }

  if (section === 'events') {
    const evType = clean(args.eventType, 30).toLowerCase();
    const rn = args.roundNumber != null ? Math.round(num(args.roundNumber)) : null;
    const playerObj = args.playerQuery ? matchDossierPlayer(dossier, args.playerQuery, dataPlayers) : null;
    const limit = Math.min(120, Math.max(1, Math.round(num(args.limit) || 60)));

    let items = Array.isArray(dossier.event_timeline) ? dossier.event_timeline : [];
    if (evType) items = items.filter((e) => String(e.type || '').toLowerCase() === evType);
    if (rn != null && rn > 0) items = items.filter((e) => Number(e.round_number) === rn);
    if (playerObj) {
      items = items.filter(
        (e) =>
          e.attacker_id === playerObj.player_id ||
          e.victim_id === playerObj.player_id ||
          e.assister_id === playerObj.player_id ||
          e.player_id === playerObj.player_id
      );
    }

    return {
      total_matched: items.length,
      showing: Math.min(items.length, limit),
      events: items.slice(0, limit).map((ev) => ({
        ...ev,
        attacker_label: resolveDossierActorLabel(ev.attacker_id, lookup),
        victim_label: resolveDossierActorLabel(ev.victim_id, lookup),
        assister_label: resolveDossierActorLabel(ev.assister_id, lookup),
        player_label: resolveDossierActorLabel(ev.player_id, lookup),
      })),
    };
  }

  return { error: 'بخش درخواستی معتبر نیست (coaching | overview | round | player | events).' };
}

function queryRawArchiveSection(raw, dossier, args = {}) {
  if (!raw) return { error: 'فایل raw.json برای این دمو یافت نشد.' };
  const datasets = raw.demo?.datasets || {};
  const eventsTables = raw.demo?.events?.tables || {};
  const datasetName = clean(args.datasetName, 60);
  const eventName = clean(args.eventName, 60);
  const rn = args.roundNumber != null ? Math.round(num(args.roundNumber)) : null;
  const playerQuery = String(args.playerQuery || '').trim().toLowerCase();
  const limit = Math.min(120, Math.max(1, Math.round(num(args.limit) || 60)));

  let provenanceMatch = null;
  if (dossier?.raw_archive_reference) {
    provenanceMatch = {
      dossier_ref_file: dossier.raw_archive_reference.file_name,
      dossier_ref_sha256: dossier.raw_archive_reference.sha256,
      raw_source_files: raw.extraction?.source_files || [],
    };
  }

  if (!datasetName && !eventName) {
    return {
      contract: raw.contract,
      contract_version: raw.contract_version,
      provenance_check: provenanceMatch,
      dataset_categories: raw.demo?.dataset_categories || {},
      dataset_counts: Object.fromEntries(
        Object.entries(datasets).map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v])
      ),
      event_counts: raw.demo?.events?.counts || {},
      snapshots_present: Boolean(raw.demo?.snapshots),
      warnings: raw.extraction?.warnings || [],
    };
  }

  let rows = null;
  let sourceKind = '';
  let sourceKey = '';
  if (datasetName && Array.isArray(datasets[datasetName])) {
    rows = datasets[datasetName];
    sourceKind = 'dataset';
    sourceKey = datasetName;
  } else if (eventName && Array.isArray(eventsTables[eventName])) {
    rows = eventsTables[eventName];
    sourceKind = 'event_table';
    sourceKey = eventName;
  } else {
    return {
      error: `جدول «${datasetName || eventName}» در raw.json موجود نیست.`,
      available_datasets: Object.keys(datasets),
      available_event_tables: Object.keys(eventsTables),
    };
  }

  let filtered = rows;
  if (rn != null && rn > 0) {
    const rounds = Array.isArray(datasets.rounds) ? [...datasets.rounds].sort((a, b) => num(a.round_num) - num(b.round_num)) : [];
    const targetRound = rounds.find((r) => Number(r.round_num) === rn);
    const nextRound = rounds.find((r) => Number(r.round_num) > rn);
    const lo = targetRound ? num(targetRound.start_tick ?? targetRound.freeze_end_tick) : null;
    const hi = nextRound ? num(nextRound.start_tick ?? nextRound.freeze_end_tick) : (targetRound ? num(targetRound.official_end_tick ?? targetRound.end_tick) : null);

    filtered = filtered.filter((row) => {
      if (row?.round_num != null) return Number(row.round_num) === rn;
      const tick = row?.tick ?? row?.start_tick;
      if (tick != null && lo != null && hi != null && hi >= lo) {
        const t = num(tick);
        return nextRound ? t >= lo && t < hi : t >= lo && t <= hi;
      }
      return false;
    });
  }

  if (playerQuery) {
    filtered = filtered.filter((row) => JSON.stringify(row).toLowerCase().includes(playerQuery));
  }

  return {
    source_kind: sourceKind,
    source_name: sourceKey,
    provenance_check: provenanceMatch,
    total_matched: filtered.length,
    showing: Math.min(filtered.length, limit),
    rows: filtered.slice(0, limit),
  };
}

async function extractDemoTacticalSummaryForPlayer(data, playerId, scopedMatches) {
  try {
    const archives = await getDemoArchivesList(data);
    if (!archives.length || !scopedMatches.length) return null;
    const token = await getServiceAccessToken();
    const scopedById = new Map(scopedMatches.map((m) => [String(m.id), m]));
    const matchingArchives = archives
      .filter((a) => a.siteMatchId && scopedById.has(String(a.siteMatchId)) && a.matchFileId)
      .slice(-6);

    if (!matchingArchives.length) return null;

    const ctAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
    const tAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
    const extras = {
      openingKills: 0,
      openingDeaths: 0,
      tradeKills: 0,
      deathsTotal: 0,
      deathsTraded: 0,
      flashAssists: 0,
      clutchesWon: 0,
      kastSum: 0,
      kastCount: 0,
      k2: 0,
      k3: 0,
      k4: 0,
      k5: 0,
      flashesThrown: 0,
      smokesThrown: 0,
      heThrown: 0,
      molotovsThrown: 0,
      zeroUtilRounds: 0,
      totalRounds: 0,
      enemyBlinds: 0,
      effectiveEnemyBlinds: 0,
      teamBlinds: 0,
      selfBlinds: 0,
      heDamage: 0,
      molotovDamage: 0,
      pistolRounds: 0,
      pistolKills: 0,
      pistolDeaths: 0,
      otRounds: 0,
      otKills: 0,
      otDeaths: 0,
    };
    const hitgroupAgg = { head: 0, chest: 0, stomach: 0, limb: 0, count: 0 };
    const weaponKills = {};
    const killedByWeapons = {};
    const perDemoHighlights = [];
    let demosCount = 0;

    for (const arch of matchingArchives) {
      const dossier = await downloadDriveJsonFile(token, arch.matchFileId).catch(() => null);
      if (!dossier) continue;
      const playerQuery =
        matchDossierPlayer(dossier, playerId, data.players)?.player_id ||
        matchDossierPlayer(dossier, data.players?.find((x) => String(x.id) === String(playerId))?.name, data.players)?.player_id;
      if (!playerQuery) continue;

      const insights = computeDossierCoachingInsights(dossier, data.players || [], data.matches || [], playerQuery);
      const pm = insights?.focused_player_coaching;
      if (!pm) continue;

      demosCount += 1;
      extras.totalRounds += num(pm.agg.rounds_played);
      extras.clutchesWon += num(pm.agg.clutches_won);
      if (pm.agg.kast_pct != null) {
        extras.kastSum += num(pm.agg.kast_pct);
        extras.kastCount += 1;
      }

      ctAgg.rounds += pm.ct.rounds;
      ctAgg.kills += pm.ct.kills;
      ctAgg.deaths += pm.ct.deaths;
      ctAgg.assists += pm.ct.assists;
      ctAgg.dmg += Math.round(pm.ct.adr * pm.ct.rounds);
      ctAgg.openKills += pm.ct.openingKills;
      ctAgg.openDeaths += pm.ct.openingDeaths;

      tAgg.rounds += pm.t.rounds;
      tAgg.kills += pm.t.kills;
      tAgg.deaths += pm.t.deaths;
      tAgg.assists += pm.t.assists;
      tAgg.dmg += Math.round(pm.t.adr * pm.t.rounds);
      tAgg.openKills += pm.t.openingKills;
      tAgg.openDeaths += pm.t.openingDeaths;

      extras.openingKills += pm.openingDuels.kills;
      extras.openingDeaths += pm.openingDuels.deaths;
      extras.tradeKills += pm.trades.tradeKills;
      extras.deathsTotal += pm.trades.deathsTotal;
      extras.deathsTraded += pm.trades.deathsTraded;
      extras.flashAssists += pm.flashAudit.flashAssists;

      extras.k2 += pm.phases.multikills.k2;
      extras.k3 += pm.phases.multikills.k3;
      extras.k4 += pm.phases.multikills.k4;
      extras.k5 += pm.phases.multikills.k5;

      extras.flashesThrown += pm.utilityAudit.flashbang;
      extras.smokesThrown += pm.utilityAudit.smokegrenade;
      extras.heThrown += pm.utilityAudit.hegrenade;
      extras.molotovsThrown += pm.utilityAudit.molotov_inc;
      extras.zeroUtilRounds += pm.utilityAudit.zeroUtilRounds;
      extras.heDamage += pm.utilityAudit.heDamage;
      extras.molotovDamage += pm.utilityAudit.molotovDamage;

      extras.enemyBlinds += pm.flashAudit.enemyBlinds;
      extras.effectiveEnemyBlinds += pm.flashAudit.effectiveEnemyBlinds;
      extras.teamBlinds += pm.flashAudit.teamBlinds;
      extras.selfBlinds += pm.flashAudit.selfBlinds;

      extras.pistolRounds += pm.phases.pistol.rounds;
      extras.pistolKills += pm.phases.pistol.kills;
      extras.pistolDeaths += pm.phases.pistol.deaths;
      if (pm.phases.overtime) {
        extras.otRounds += pm.phases.overtime.rounds;
        extras.otKills += pm.phases.overtime.kills;
        extras.otDeaths += pm.phases.overtime.deaths;
      }

      if (pm.aimAndWeapons.hitgroupDamagePct) {
        hitgroupAgg.head += pm.aimAndWeapons.hitgroupDamagePct.head;
        hitgroupAgg.chest += pm.aimAndWeapons.hitgroupDamagePct.chest;
        hitgroupAgg.stomach += pm.aimAndWeapons.hitgroupDamagePct.stomach;
        hitgroupAgg.limb += pm.aimAndWeapons.hitgroupDamagePct.limb;
        hitgroupAgg.count += 1;
      }
      (pm.aimAndWeapons.topKillWeapons || []).forEach((w) => {
        weaponKills[w.weapon] = (weaponKills[w.weapon] || 0) + w.kills;
      });
      (pm.aimAndWeapons.killedByWeapons || []).forEach((w) => {
        killedByWeapons[w.weapon] = (killedByWeapons[w.weapon] || 0) + w.count;
      });

      const myTeamReport = (insights.teams_tactical_report || []).find((tr) => tr.teamId === pm.teamId) || null;
      perDemoHighlights.push({
        folderName: arch.folderName,
        mapName: arch.mapName || insights.map_name,
        scoreSummary: arch.scoreSummary,
        teamCTWinPct: myTeamReport?.ctSide?.winPct ?? null,
        teamTWinPct: myTeamReport?.tSide?.winPct ?? null,
        bestRound: pm.notableRounds?.bestRounds?.[0] || null,
        costlyRound: pm.notableRounds?.costlyRounds?.[0] || null,
      });
    }

    if (!demosCount) return null;
    const topWeapons = Object.entries(weaponKills)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([weapon, kills]) => ({ weapon, kills }));
    const nemesisWeapons = Object.entries(killedByWeapons)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([weapon, count]) => ({ weapon, count }));
    const totalBlinds = extras.enemyBlinds + extras.teamBlinds + extras.selfBlinds;

    return {
      demosAnalyzedCount: demosCount,
      totalDemoRounds: extras.totalRounds,
      ctSide: {
        ...ctAgg,
        adr: ctAgg.rounds ? Math.round((ctAgg.dmg / ctAgg.rounds) * 10) / 10 : 0,
        kd: ctAgg.deaths ? Math.round((ctAgg.kills / ctAgg.deaths) * 100) / 100 : ctAgg.kills,
        openingWinPct: ctAgg.openKills + ctAgg.openDeaths > 0 ? Math.round((ctAgg.openKills / (ctAgg.openKills + ctAgg.openDeaths)) * 100) : null,
      },
      tSide: {
        ...tAgg,
        adr: tAgg.rounds ? Math.round((tAgg.dmg / tAgg.rounds) * 10) / 10 : 0,
        kd: tAgg.deaths ? Math.round((tAgg.kills / tAgg.deaths) * 100) / 100 : tAgg.kills,
        openingWinPct: tAgg.openKills + tAgg.openDeaths > 0 ? Math.round((tAgg.openKills / (tAgg.openKills + tAgg.openDeaths)) * 100) : null,
      },
      openingKills: extras.openingKills,
      openingDeaths: extras.openingDeaths,
      openingWinPct:
        extras.openingKills + extras.openingDeaths > 0
          ? Math.round((extras.openingKills / (extras.openingKills + extras.openingDeaths)) * 100)
          : null,
      tradeKills: extras.tradeKills,
      untradedDeathPct: extras.deathsTotal
        ? Math.round(((extras.deathsTotal - extras.deathsTraded) / extras.deathsTotal) * 100)
        : 0,
      flashAssists: extras.flashAssists,
      flashDiscipline: {
        flashesThrown: extras.flashesThrown,
        enemyBlinds: extras.enemyBlinds,
        effectiveEnemyBlinds: extras.effectiveEnemyBlinds,
        teamBlinds: extras.teamBlinds,
        selfBlinds: extras.selfBlinds,
        friendlyBlindPct: totalBlinds ? Math.round(((extras.teamBlinds + extras.selfBlinds) / totalBlinds) * 100) : 0,
      },
      utilityDiscipline: {
        flashes: extras.flashesThrown,
        smokes: extras.smokesThrown,
        he: extras.heThrown,
        molotovs: extras.molotovsThrown,
        utilPer10Rounds: extras.totalRounds
          ? Math.round(((extras.flashesThrown + extras.smokesThrown + extras.heThrown + extras.molotovsThrown) / extras.totalRounds) * 100) / 10
          : 0,
        zeroUtilRoundsPct: extras.totalRounds ? Math.round((extras.zeroUtilRounds / extras.totalRounds) * 100) : 0,
        heDamage: extras.heDamage,
        molotovDamage: extras.molotovDamage,
      },
      hitgroupDamagePct: hitgroupAgg.count
        ? {
            head: Math.round(hitgroupAgg.head / hitgroupAgg.count),
            chest: Math.round(hitgroupAgg.chest / hitgroupAgg.count),
            stomach: Math.round(hitgroupAgg.stomach / hitgroupAgg.count),
            limb: Math.round(hitgroupAgg.limb / hitgroupAgg.count),
          }
        : null,
      pistolPhase: {
        rounds: extras.pistolRounds,
        kills: extras.pistolKills,
        deaths: extras.pistolDeaths,
        kd: extras.pistolDeaths ? Math.round((extras.pistolKills / extras.pistolDeaths) * 100) / 100 : extras.pistolKills,
      },
      overtimePhase: extras.otRounds
        ? {
            rounds: extras.otRounds,
            kills: extras.otKills,
            deaths: extras.otDeaths,
          }
        : null,
      clutchesWon: extras.clutchesWon,
      avgKastPct: extras.kastCount ? Math.round(extras.kastSum / extras.kastCount) : null,
      multikills: { k2: extras.k2, k3: extras.k3, k4: extras.k4, k5: extras.k5 },
      topWeapons,
      nemesisWeapons,
      recentDemoHighlights: perDemoHighlights.slice(-3),
    };
  } catch {
    return null;
  }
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

  const accHeader = tabValues.PlayerAccounts?.[0] || [];
  if (accHeader.length && !accHeader.includes('mustChangePassword')) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('PlayerAccounts!E1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['mustChangePassword']] }),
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

  const demoArchives = parseSheetRows(tabValues[SHEET_TABS.demoArchives]);

  return {
    players,
    teams: rawTeams.length ? rawTeams : DEFAULT_TEAMS,
    maps: rawMaps.length ? rawMaps : DEFAULT_MAPS,
    categories,
    matches,
    rounds,
    medals,
    demoArchives,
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
  let mustChangePassword =
    String(existingAccount?.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false';
  if (hasPassword) {
    passwordHash = hashPassword(passwordInput);
    mustChangePassword = 'true';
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
      mustChangePassword,
    },
  };
}

async function savePlayerToSheet(token, item) {
  const name = clean(item.name, 60);
  const teamId = clean(item.teamId, 80);
  if (!name) throw createError('نام بازیکن را وارد کنید.', 400);

  const batch = await sheetsFetch(
    token,
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:E')}`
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
        `/values/${encodeURIComponent(`PlayerAccounts!A${rowNum}:E${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[r.playerId, r.username, r.passwordHash, r.updatedAt, r.mustChangePassword || 'false']],
          }),
        }
      );
    } else {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('PlayerAccounts!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[r.playerId, r.username, r.passwordHash, r.updatedAt, r.mustChangePassword || 'false']],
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
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:E')}`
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

async function saveMatchToSheet(token, m, driveToken = '') {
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

    const preparedDemo = m.demoJobId
      ? await prepareAndUploadDemoArchive({
          token,
          driveToken,
          matchId: id,
          matchInput: m,
          score1,
          score2,
          t1,
          t2,
          matchDate,
        })
      : null;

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
    if (preparedDemo) {
      await commitDemoArchiveRecord({ token, prepared: preparedDemo });
    }
    return;
  }

  // Upload demo JSON files to Google Drive BEFORE appending match rows so auth/quota errors never leave duplicate/orphan match records in Sheets.
  const preparedDemo = m.demoJobId
    ? await prepareAndUploadDemoArchive({
        token,
        driveToken,
        matchId: id,
        matchInput: m,
        score1,
        score2,
        t1,
        t2,
        matchDate,
      })
    : null;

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

  if (preparedDemo) {
    await commitDemoArchiveRecord({ token, prepared: preparedDemo });
  }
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
    if (sheetMap.has(SHEET_TABS.demoArchives)) {
      const daSheetId = sheetMap.get(SHEET_TABS.demoArchives);
      const daRes = await sheetsFetch(token, `/values/${encodeURIComponent('DemoArchives!A:I')}`);
      const daRows = daRes.values || [];
      const daIndices = [];
      for (let i = 1; i < daRows.length; i++) {
        if (String(daRows[i][8] || '') === String(targetId)) {
          daIndices.push(i);
        }
      }
      if (daIndices.length) {
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: daIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: daSheetId,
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
  demoArchives: [],
  localDemoFiles: new Map(),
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
    demoArchives: memoryStore.demoArchives,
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
  return id;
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

app.get('/api/firebase-config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const cfg = JSON.parse(raw);
    res.json({
      ...cfg,
      driveAuthRequired: Boolean(getServiceAccountCreds()),
    });
  } catch {
    res.json({
      driveAuthRequired: Boolean(getServiceAccountCreds()),
    });
  }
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
    const driveToken =
      cleanUserDriveToken(req.headers['x-google-drive-token']) ||
      cleanUserDriveToken(item?.driveAccessToken) ||
      cleanUserDriveToken(payload?.driveAccessToken) ||
      cleanUserDriveToken(item?.driveToken) ||
      cleanUserDriveToken(payload?.driveToken);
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
        await saveMatchToSheet(token, item, driveToken);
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
        const savedMatchId = saveMatchInMemory(item);
        if (item.demoJobId) {
          await finalizeDemoJobForMatch({
            token: null,
            driveToken,
            matchId: savedMatchId,
            matchInput: item,
            score1: num(item.score1),
            score2: num(item.score2),
            t1: clean(item.team1Id, 80),
            t2: clean(item.team2Id, 80),
            matchDate: new Date(item.date || Date.now()).toISOString(),
          });
        }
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
        memoryStore.demoArchives = memoryStore.demoArchives.filter(
          (da) => String(da.siteMatchId) !== String(payload.id)
        );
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

app.post('/api/demo/upload-init', async (req, res, next) => {
  try {
    await cleanupExpiredDemoJobs();
    const payload = req.body || {};
    requireAdmin(payload.pin);

    const { isCompressed, safeDemFileName, uploadFileName } = sanitizeDemoUploadName(payload.fileName);
    const fileSize = Number(payload.fileSize || 0);
    const totalChunks = Number(payload.totalChunks || 0);

    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > DEMO_MAX_BYTES) {
      throw createError('حجم فایل دمو باید بین ۱ بایت تا ۶۰۰ مگابایت باشد.', 400);
    }
    const expectedChunks = Math.ceil(fileSize / DEMO_CHUNK_BYTES);
    if (!Number.isInteger(totalChunks) || totalChunks !== expectedChunks || totalChunks > 200) {
      throw createError('تعداد تکه‌های آپلود دمو معتبر نیست.', 400);
    }

    const jobId = uid();
    const dir = path.join(DEMO_TEMP_ROOT, jobId);
    const uploadPath = path.join(dir, uploadFileName);
    const demPath = path.join(dir, safeDemFileName);
    const outDir = path.join(dir, 'out');
    await fs.promises.mkdir(outDir, { recursive: true });
    await fs.promises.writeFile(uploadPath, Buffer.alloc(0));

    const now = Date.now();
    const job = {
      id: jobId,
      dir,
      uploadPath,
      demPath,
      outDir,
      isCompressed,
      sourceFileName: safeDemFileName,
      fileSize,
      totalChunks,
      receivedChunks: 0,
      receivedBytes: 0,
      status: 'uploading',
      aborted: false,
      childProcess: null,
      chunkLock: Promise.resolve(),
      preview: null,
      error: '',
      progress: {
        stage: 'uploading',
        stagePct: 0,
        overallPct: 0,
        detail: 'آماده دریافت تکه‌های فایل دمو...',
        stages: { uploading: 0 },
      },
      createdAt: now,
      updatedAt: now,
    };
    demoJobs.set(jobId, job);
    await persistDemoJobMeta(job);

    res.json({
      jobId,
      chunkBytes: DEMO_CHUNK_BYTES,
      totalChunks,
      isCompressed,
      progress: job.progress,
    });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/demo/upload-chunk',
  express.raw({ type: 'application/octet-stream', limit: '6mb' }),
  async (req, res, next) => {
    try {
      requireAdmin(req.headers['x-admin-pin']);
      const jobId = validateDemoJobId(req.headers['x-demo-job-id']);
      const chunkIndex = Number(req.headers['x-chunk-index']);
      const job = await getOrRestoreDemoJob(jobId);
      if (!job) {
        throw createError('نشست آپلود دمو یافت نشد یا منقضی شده است.', 404);
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0 || req.body.length > DEMO_CHUNK_BYTES + 4096) {
        throw createError('محتوای تکه دمو نامعتبر است.', 400);
      }

      const writeChunk = async () => {
        if (job.aborted) {
          throw createError('آپلود فایل دمو لغو شده است.', 499);
        }
        if (job.status !== 'uploading') {
          throw createError('این فایل دمو در حال آپلود نیست.', 400);
        }
        if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= job.totalChunks) {
          throw createError('شماره تکه آپلود دمو نامعتبر است.', 400);
        }
        // Idempotent retry handling for mobile/Chrome network drops
        if (chunkIndex < job.receivedChunks) {
          job.updatedAt = Date.now();
          return;
        }
        if (chunkIndex !== job.receivedChunks) {
          throw createError('ترتیب تکه‌های آپلود دمو نامعتبر است.', 400);
        }
        if (job.receivedBytes + req.body.length > DEMO_MAX_BYTES) {
          throw createError('مجموع حجم فایل از حد مجاز بیشتر است.', 413);
        }

        await fs.promises.appendFile(job.uploadPath, req.body);
        job.receivedChunks += 1;
        job.receivedBytes += req.body.length;
        const uploadPct = Math.round((job.receivedChunks / job.totalChunks) * 100);
        updateJobProgress(job, {
          stage: 'uploading',
          stagePct: uploadPct,
          detail: `آپلود بخش ${job.receivedChunks} از ${job.totalChunks}`,
        });
        if (job.receivedChunks === job.totalChunks || job.receivedChunks % 4 === 0) {
          await persistDemoJobMeta(job);
        }
      };

      const run = (job.chunkLock || Promise.resolve()).then(writeChunk);
      job.chunkLock = run.catch(() => {});
      await run;

      res.json({
        ok: true,
        receivedChunks: job.receivedChunks,
        totalChunks: job.totalChunks,
        receivedBytes: job.receivedBytes,
        progress: job.progress,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/demo/extract', async (req, res, next) => {
  try {
    const payload = req.body || {};
    requireAdmin(payload.pin);
    const jobId = validateDemoJobId(payload.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    if (job.status === 'uploading') {
      if (job.receivedChunks !== job.totalChunks) {
        throw createError('آپلود فایل دمو هنوز کامل نشده است.', 400);
      }
      job.status = 'processing';
      updateJobProgress(job, {
        stage: job.isCompressed ? 'decompressing' : 'decoding',
        stagePct: 0,
        detail: job.isCompressed
          ? 'شروع استخراج فایل .dem از آرشیو .bz2...'
          : 'شروع دیکدینگ فایل دمو توسط پردازشگر...',
      });
      await persistDemoJobMeta(job);
      void processDemoJobInBackground(job);
    }

    res.json({
      ok: true,
      jobId: job.id,
      status: job.status,
      isCompressed: job.isCompressed,
      progress: job.progress,
      preview: job.status === 'ready' ? job.preview : null,
      error: job.status === 'error' ? job.error : '',
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/status/:jobId', async (req, res, next) => {
  try {
    requireAdmin(req.headers['x-admin-pin']);
    const jobId = validateDemoJobId(req.params.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    if (job.status === 'processing' || job.status === 'ready') {
      job.updatedAt = Date.now();
    }
    res.json({
      ok: true,
      jobId: job.id,
      status: job.status,
      isCompressed: job.isCompressed,
      progress: job.progress,
      preview: job.status === 'ready' ? job.preview : null,
      error: job.status === 'error' ? job.error : '',
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/cached', async (req, res, next) => {
  try {
    requireAdmin(req.headers['x-admin-pin']);
    await cleanupExpiredDemoJobs();
    const job = await findLatestReadyDemoJob();
    if (!job) {
      return res.json({ ok: true, job: null });
    }
    res.json({
      ok: true,
      job: {
        jobId: job.id,
        status: job.status,
        isCompressed: Boolean(job.isCompressed),
        sourceFileName: job.sourceFileName || '',
        fileSize: Number(job.fileSize || 0),
        progress: job.progress || null,
        preview: job.status === 'ready' ? (job.preview || null) : null,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/demo/discard', async (req, res, next) => {
  try {
    const payload = req.body || {};
    requireAdmin(payload.pin);
    const jobId = validateDemoJobId(payload.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    const targetDir = job?.dir || path.join(DEMO_TEMP_ROOT, jobId);
    if (job) {
      job.aborted = true;
      if (job.childProcess && !job.childProcess.killed) {
        try { job.childProcess.kill('SIGKILL'); } catch {}
      }
      demoJobs.delete(jobId);
    }
    await fs.promises.rm(targetDir, { recursive: true, force: true }).catch(() => {});
    res.json({ ok: true });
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
  invalidateDemoCaches();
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
  const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:E')}`);
  return parseSheetRows(res.values || []);
}

async function persistPlayerPasswordUpdate({ playerId, currentPassword, newPassword }) {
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
  };

  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
    const rawRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:E')}`);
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

async function requirePlayerAuth(req) {
  const authHeader = String(req.headers?.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const playerId = verifyPlayerToken(bearer);
  if (!playerId) {
    throw createError('برای دسترسی به بخش‌های هوش مصنوعی، ابتدا وارد حساب کاربری بازیکن خود شوید.', 401);
  }
  const [data, accounts] = await Promise.all([
    loadCurrentAppData(),
    loadPlayerAccountsForAuth(),
  ]);
  const player = (data.players || []).find((p) => String(p.id) === String(playerId) && p.hasAccount);
  if (!player) {
    throw createError('نشست کاربری معتبر نیست یا حساب بازیکن غیرفعال شده است؛ لطفاً دوباره وارد شوید.', 401);
  }
  const acc = (accounts || []).find((a) => String(a.playerId) === String(playerId)) || null;
  const mustChangePassword = String(acc?.mustChangePassword || '').toLowerCase() === 'true';
  return {
    player,
    data,
    mustChangePassword,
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

    const mustChangePassword = String(matched.mustChangePassword || '').toLowerCase() === 'true';
    const token = signPlayerToken(player.id);
    res.json({
      token,
      player: {
        id: String(player.id),
        name: clean(player.name, 60),
        teamId: String(player.teamId || ''),
        image: String(player.image || ''),
        username: matched.username,
        mustChangePassword,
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
        mustChangePassword: Boolean(auth.mustChangePassword),
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/change-password', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const auth = await requirePlayerAuth(req);
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');

    if (!newPassword || newPassword.length < 4 || newPassword.length > 128) {
      throw createError('رمز عبور جدید باید بین ۴ تا ۱۲۸ کاراکتر باشد.', 400);
    }
    if (newPassword !== confirmPassword) {
      throw createError('تکرار رمز عبور جدید با رمز عبور جدید مطابقت ندارد.', 400);
    }

    await persistPlayerPasswordUpdate({
      playerId: auth.player.id,
      currentPassword,
      newPassword,
    });

    const token = signPlayerToken(auth.player.id);
    res.json({
      ok: true,
      token,
      player: {
        id: String(auth.player.id),
        name: clean(auth.player.name, 60),
        teamId: String(auth.player.teamId || ''),
        image: String(auth.player.image || ''),
        username: auth.player.username || '',
        mustChangePassword: false,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai/player-analysis', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError('لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.', 403);
    }
    checkAiRateLimit(req);
    const payload = req.body || {};
    const playerId = clean(payload.playerId, 80);
    const categoryId = clean(payload.categoryId, 80);
    const mapId = clean(payload.mapId, 80);
    const force = Boolean(payload.force);
    if (!playerId) throw createError('شناسه بازیکن الزامی است.', 400);

    const cacheKey = `analysis:v2:${playerId}:${categoryId}:${mapId}`;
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
      const scopedMatches = (data.matches || []).filter((m) => matchMatchesScope(m, categoryId, mapId, data.maps));
      const demoTacticalSummary = await extractDemoTacticalSummaryForPlayer(data, playerId, scopedMatches);

      // Build lightweight teammate context for synergy recommendations
      const targetPlayer = (data.players || []).find((p) => String(p.id) === String(playerId));
      const teammateMap = new Map();
      scopedMatches.forEach((m) => {
        const myRow = (m.stats || []).find((s) => String(s?.playerId) === String(playerId));
        const myMatchTeam = myRow?.teamId || targetPlayer?.teamId || '';
        (m.stats || []).forEach((s) => {
          if (!s?.playerId || String(s.playerId) === String(playerId)) return;
          if (myMatchTeam && String(s.teamId) !== String(myMatchTeam)) return;
          const pid = String(s.playerId);
          const cur = teammateMap.get(pid) || {
            name: clean((data.players || []).find((p) => String(p.id) === pid)?.name || pid, 40),
            gamesTogether: 0,
            k: 0,
            d: 0,
            a: 0,
            adrSum: 0,
            ef: 0,
            ud: 0,
          };
          cur.gamesTogether += 1;
          cur.k += num(s.kills);
          cur.d += num(s.deaths);
          cur.a += num(s.assists);
          cur.adrSum += num(s.adr);
          cur.ef += num(s.ef);
          cur.ud += num(s.ud);
          teammateMap.set(pid, cur);
        });
      });
      const teammatesContext = Array.from(teammateMap.values())
        .sort((a, b) => b.gamesTogether - a.gamesTogether)
        .slice(0, 6)
        .map((tm) => ({
          name: tm.name,
          gamesTogether: tm.gamesTogether,
          kd: Math.round((tm.d ? tm.k / tm.d : tm.k) * 100) / 100,
          adrAvg: tm.gamesTogether ? Math.round((tm.adrSum / tm.gamesTogether) * 10) / 10 : 0,
          efPerGame: tm.gamesTogether ? Math.round((tm.ef / tm.gamesTogether) * 10) / 10 : 0,
          udPerGame: tm.gamesTogether ? Math.round((tm.ud / tm.gamesTogether) * 10) / 10 : 0,
        }));

      const compactProfile = {
        ...profile,
        mapBreakdown: (profile.mapBreakdown || []).slice(0, 7),
        recentGames: (profile.recentGames || []).slice(-6),
        teammatesContext,
        ...(demoTacticalSummary ? { demoTacticalSummary } : {}),
      };
      const ai = getGeminiClient();

      const systemInstruction = [
        'You are an elite Tier-1 CS2 Head Coach & Performance Analyst speaking formal, technical Persian (فارسی حرفه‌ای و فنی CS2). No emojis.',
        'STRICT GROUNDING RULES:',
        '1. Every single statistic, ratio, weapon, flash count, CT/T split, round number, and teammate name MUST come exclusively from the provided JSON Context. Never invent stats, positions, POV/comms claims, or unrecorded causes.',
        '2. Go far beyond generic overall stats: diagnose CT vs T imbalance, opening duel efficiency (OK vs OD and openingWinPct), trade/untraded death ratio, flash discipline (enemyBlinds vs teamBlinds & selfBlinds), utility habit (utilPer10Rounds, zeroUtilRoundsPct, molotov vs HE damage), hitgroup aim tendency (head vs chest/stomach%), pistol/OT phase, and weapon matchups when demoTacticalSummary is present.',
        '3. If demoTacticalSummary is absent, rely strictly on site stats, lobbyAverages, mapBreakdown, recentGames, and teammatesContext, and clearly state in dataSourcesNote that detailed demo dossiers were not linked for this filter.',
        '4. Give actionable, concrete CS2 coaching solutions (exact Workshop/aim habits, pop-flash vs dry-peek fixes, trade spacing, utility benchmarks, CT/T positioning principles, and 2-man teammate pairing).',
      ].join('\n');

      const promptText = [
        'Analyze this CS2 player as a pro personal & team coach using ONLY the verified data below.',
        `Verified Context JSON:\n${JSON.stringify(compactProfile)}`,
      ].join('\n\n');

      const responseSchema = {
        type: 'object',
        properties: {
          primaryRole: { type: 'string', description: 'Main CS2 role + concise Persian label, e.g. Entry Fragger (تهاجمی خط مقدم)' },
          secondaryRole: { type: 'string', description: 'Secondary/backup CS2 role for 5v5 flexibility' },
          roleFitScore: { type: 'integer', description: 'Role fit percentage 55-99' },
          playstyleTitle: { type: 'string', description: 'Short 3-6 word Persian tactical playstyle title' },
          roleSummary: { type: 'string', description: '3-4 detailed Persian sentences explaining tactical identity, CT vs T contrast, and impact vs lobby with exact numbers.' },
          statisticalBenchmarks: {
            type: 'array',
            items: { type: 'string' },
            description: '4-5 precise numeric Persian comparisons vs lobby (K/D, ADR, CT vs T split, Opening/Trade/KAST, Utility/Flashes).',
          },
          strengths: {
            type: 'array',
            items: { type: 'string' },
            description: '3-4 proven strengths backed by exact site/demo numbers and notable rounds.',
          },
          improvements: {
            type: 'array',
            items: { type: 'string' },
            description: '3-4 concrete tactical/mechanical/utility leaks with exact numbers (e.g., team-flashes, CT opening deaths, zero-util rounds, untraded deaths, low HS/molotov damage).',
          },
          drillPlan: {
            type: 'array',
            items: { type: 'string' },
            description: '4-5 concrete CS2 drills and in-game tactical rules directly solving the identified gaps.',
          },
          teamSynergyNote: {
            type: 'string',
            description: '2-3 Persian sentences on how this player fits into their team, naming specific teammates from teammatesContext to pair/flash/trade with.',
          },
          bestMapNote: {
            type: 'string',
            description: '2-3 Persian sentences analyzing mapBreakdown strengths, weak maps, and BO3/BO5 veto priority.',
          },
          dataSourcesNote: {
            type: 'string',
            description: '1-2 Persian sentences citing exact match/demo counts analyzed and explicitly noting what is not recorded (e.g. voice comms, crosshair POV).',
          },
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
          'teamSynergyNote',
          'bestMapNote',
          'dataSourcesNote',
        ],
      };

      const attempts = [
        { model: 'gemini-4-hydrogen', timeoutMs: 22000, delayMs: 0, thinkingLevel: 'medium' },
        { model: 'gemini-4-hydrogen', timeoutMs: 18000, delayMs: 300, thinkingLevel: 'low' },
        { model: 'gemini-3.5-flash-lite', timeoutMs: 16000, delayMs: 700, thinkingLevel: null },
      ];

      let rawText = '';
      let lastErr = null;
      for (const att of attempts) {
        if (att.delayMs) {
          await new Promise((r) => setTimeout(r, att.delayMs));
        }
        try {
          const reqPayload = {
            model: att.model,
            input: promptText,
            system_instruction: systemInstruction,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: responseSchema,
            },
            store: false,
          };
          if (att.thinkingLevel) {
            reqPayload.generation_config = { thinking_level: att.thinkingLevel };
          }
          const interaction = await withTimeout(
            ai.interactions.create(reqPayload),
            att.timeoutMs,
            'Gemini request timed out'
          );
          const text = extractInteractionText(interaction);
          if (text) {
            rawText = text;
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

      if (!rawText) {
        throw mapGeminiError(lastErr);
      }

      const parsed = safeJson(rawText, null);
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
        demosAnalyzedCount: demoTacticalSummary?.demosAnalyzedCount || 0,
        analysis: {
          primaryRole: clean(parsed.primaryRole, 100),
          secondaryRole: clean(parsed.secondaryRole, 100),
          roleFitScore: Math.max(50, Math.min(99, Math.round(num(parsed.roleFitScore) || 78))),
          playstyleTitle: clean(parsed.playstyleTitle, 110),
          roleSummary: clean(parsed.roleSummary, 950),
          statisticalBenchmarks: (Array.isArray(parsed.statisticalBenchmarks) ? parsed.statisticalBenchmarks : []).map((x) => clean(x, 360)).filter(Boolean).slice(0, 5),
          strengths: (Array.isArray(parsed.strengths) ? parsed.strengths : []).map((x) => clean(x, 360)).filter(Boolean).slice(0, 5),
          improvements: (Array.isArray(parsed.improvements) ? parsed.improvements : []).map((x) => clean(x, 360)).filter(Boolean).slice(0, 5),
          drillPlan: (Array.isArray(parsed.drillPlan) ? parsed.drillPlan : []).map((x) => clean(x, 380)).filter(Boolean).slice(0, 5),
          teamSynergyNote: clean(parsed.teamSynergyNote, 600),
          bestMapNote: clean(parsed.bestMapNote, 500),
          dataSourcesNote: clean(parsed.dataSourcesNote, 360),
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

function buildChatbotSiteContext(data, authPlayer, demoArchivesList = []) {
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

  // Team-level map win rates and recent form for team coaching & map veto advice
  const teamOverviewMap = new Map();
  teams.forEach((t) => {
    teamOverviewMap.set(String(t.id), {
      teamId: String(t.id),
      teamName: clean(t.name, 60),
      games: 0,
      wins: 0,
      byMap: new Map(),
      recentResults: [],
    });
  });
  matches.forEach((m) => {
    const mapLabel = clean(m.mapName, 40) || 'Unknown';
    [
      { tid: String(m.team1Id || ''), sFor: num(m.score1), sAg: num(m.score2) },
      { tid: String(m.team2Id || ''), sFor: num(m.score2), sAg: num(m.score1) },
    ].forEach(({ tid, sFor, sAg }) => {
      if (!tid || !teamOverviewMap.has(tid)) return;
      const tb = teamOverviewMap.get(tid);
      const won = Boolean(m.winnerId && String(m.winnerId) === tid);
      tb.games += 1;
      if (won) tb.wins += 1;
      const mc = tb.byMap.get(mapLabel) || { map: mapLabel, games: 0, wins: 0 };
      mc.games += 1;
      if (won) mc.wins += 1;
      tb.byMap.set(mapLabel, mc);
      tb.recentResults.push(`${mapLabel} (${sFor}:${sAg} ${won ? 'W' : 'L'})`);
    });
  });
  const teamsOverview = Array.from(teamOverviewMap.values()).map((tb) => ({
    teamId: tb.teamId,
    teamName: tb.teamName,
    games: tb.games,
    wins: tb.wins,
    winRatePct: tb.games ? Math.round((tb.wins / tb.games) * 100) : 0,
    mapPerformance: Array.from(tb.byMap.values()).map((mc) => ({
      map: mc.map,
      games: mc.games,
      wins: mc.wins,
      winRatePct: mc.games ? Math.round((mc.wins / mc.games) * 100) : 0,
    })),
    recent5: tb.recentResults.slice(-5),
  }));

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
    teamsOverview,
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
    demoArchives: (Array.isArray(demoArchivesList) ? demoArchivesList : []).map((da) => ({
      folderName: da.folderName,
      siteMatchId: da.siteMatchId || '',
      mapName: da.mapName || '',
      scoreSummary: da.scoreSummary || '',
      hasMatchDossier: Boolean(da.matchFileId),
      hasRawArchive: Boolean(da.rawFileId),
      createdAt: da.createdAt || '',
    })),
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

function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const parts = [];
  for (const step of interaction?.steps || []) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          parts.push(block.text);
        }
      }
    }
  }
  return parts.join('\n').trim();
}

app.post('/api/ai/chat', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError('لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.', 403);
    }
    checkAiRateLimit(req);

    const rawMessage = clean(req.body?.message, 900);
    if (!rawMessage) {
      throw createError('متن پیام را بنویسید.', 400);
    }

    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history = rawHistory
      .slice(-10)
      .map((item) => ({
        role: item?.role === 'assistant' ? 'مربی' : 'بازیکن',
        text: clean(item?.text, 1200),
      }))
      .filter((item) => item.text);

    const data = auth.data || (await loadCurrentAppData());
    const demoArchivesList = await getDemoArchivesList(data).catch(() => []);
    const contextJson = JSON.stringify(buildChatbotSiteContext(data, auth.player, demoArchivesList));

    const systemInstruction = [
      'شما مربی حرفه‌ای و سرمربی تاکتیکی (Tier-1 CS2 Head Coach & Analyst) وب‌اپ CS2 Lobby هستید.',
      `بازیکن واردشده که با شما گفتگو می‌کند: «${clean(auth.player.name, 60)}» (شناسه: ${auth.player.id}). هر جا از «من»، «خودم»، «آمارم»، «بازی‌هام»، یا «چطور بهتر شم» پرسید، دقیقاً منظور داده‌های currentPlayer همین بازیکن و فایل‌های دموی مرتبط با اوست.`,
      '',
      '۱. هویت مربی‌گری حرفه‌ای (فراتر از آمار خام):',
      '- اگر بازیکن سؤال ساده و مشخصی پرسید (مثلاً تعداد کیل یا برد در یک بازی)، دقیق و مستند پاسخ دهید.',
      '- اما هر جا بازیکن دربارهٔ «تحلیل بازی»، «نقاط ضعف و قوت»، «علت باخت یا افت»، «پیشنهاد بهبود فردی یا تیمی»، «یوتیلیتی و فلش»، «اپنینگ دوئل»، «ترید و کلچ»، یا «استراتژی پیک و بن مپ» پرسید، مانند یک مربی حرفه‌ای CS2 برخورد کنید و پاسخ را در قالب ساختاریافتهٔ زیر (با خط تیره و **تیتر بولد** فارسی، بدون کاراکتر < یا > و بدون ایموجی) ارائه دهید:',
      '  **مشاهدات قطعی از دمو و سایت:** اعداد دقیق از بازی‌ها و دموها (نسبت برد CT در برابر T، اپنینگ کیل/دث، درصد مرگ بدون ترید، فلش به دشمن در برابر هم‌تیمی و خود، تعداد اسموک/فلش/مولوتوف/HE، درصد هد/سینه/شکم در دمیج، عملکرد در پیستول/اورتایم، و رفرنس راندها یا تیک‌ها).',
      '  **تشخیص تاکتیکی مربی:** الگوی اصلی مشکل یا مزیت (مثلاً پیک‌های خشک بدون فلش ساپورت، فلش زدن به هم‌تیمی، استفاده نکردن از مولوتوف برای کنترل فضا، افت دفاع CT پس از باخت اپنینگ، نبود هماهنگی ترید یا ریتیک).',
      '  **برنامهٔ عملی بهبود (فردی و تیمی):** راهکارهای دقیق و قابل اجرا در راند بعدی (تغییر پوزیشن یا ریتم، تمرین پاپ‌فلش و یوتیلیتی، قوانین ترید دو نفره با هم‌تیمی مشخص، و اولویت وتوی مپ بر اساس teamsOverview).',
      '',
      '۲. درک مفهومی و تطبیق فارسی/انگلیسی:',
      '- منظور کاربر را با وجود غلط املایی یا اصطلاحات عامیانه درک کنید: نوک/نیوک=Nuke | میراژ=Mirage | داست۲=Dust II | اینفرنو=Inferno | آنوبیس=Anubis | انشنت=Ancient | کش=Cache | اورپس=Overpass | ترین=Train | ورتیگو=Vertigo.',
      '- تیم‌ها: فرتنگ (Fartang) و بهاره (Bahare). اصطلاحات: اپنینگ=opening_kills/deaths، ترید=trade_kills/untradedDeathPct، یوتیلیتی=UD/نارنجک‌ها، فلش هم‌تیمی=teamBlinds.',
      '',
      '۳. دسترسی الزامی به فایل‌های دمو (*.match.json و *.raw.json):',
      '- فهرست دموهای موجود در demoArchives آمده است.',
      '- برای تحلیل فردی/تیمی هر بازی، راندها، CT در برابر T، فلش هم‌تیمی، یوتیلیتی، اسلحه، هیت‌گروپ یا علت برد/باخت در یک مسابقه که دموی آن در demoArchives وجود دارد، **حتماً ابزار `read_match_dossier` را با `section: "coaching"` صدا بزنید** (و در صورت نیاز به جزئیات دقیق یک راند یا رویداد، `section: "round"` یا `"events"` را بخوانید).',
      '- اگر پس از بررسی `*.match.json` جزئیاتی مثل خرید آیتم (`item_events`) یا مسیر مختصات نارنجک (`grenades`) لازم بود و فایل خام موجود بود، به عنوان پشتیبان `read_raw_archive` را فراخوانی کنید.',
      '- قوانین مسترپرامپت دمو: (الف) تیم‌ها بین نیمه‌ها و اورتایم از CT به T جابه‌جا می‌شوند؛ در `section: "coaching"` تفکیک واقعی تیم‌های `teams_tactical_report` بر اساس بازیکنان انجام شده است—به همان استناد کنید و هرگز آمار CT/T خام را کورکورانه به اسم یک تیم جمع نزنید. (ب) `event_timeline` و `rounds[].timeline` کپی یکدیگرند؛ جمع نزنید. (ج) مقدار `null`/خالی به معنای صفر نیست بلکه ثبت‌نشده/نامشخص است.',
      '',
      '۴. وفاداری مطلق به منابع سایت و عدم توهم:',
      '- **صرفاً و منحصراً** بر اساس داده‌های واقعی سایت (`contextJson`) و خروجی ابزارهای دمو پاسخ دهید.',
      '- هرگز هیچ آمار، راند، پوزیشن بازیکن روی نقشه (اگر در فایل نیست)، مکالمهٔ صوتی (Voice Comms) یا دلیل تاییدنشده (مثل «حتماً صدای پا شنید» یا «کراس‌هیرش پایین بود») را حدس نزنید. اگر در فایل دمو مثلاً `has_economy_by_side: false` یا صدایی موجود نیست، صریحاً محدودیت داده را ذکر کنید.',
      '- اگر سؤال دربارهٔ مسابقه‌ای است که هنوز دمویی برایش در `demoArchives` ثبت نشده، با آمار رسمی جدول مسابقه در سایت تحلیل کنید و یادآور شوید که برای تحلیل راند به راند و فلش/یوتیلیتی، دموی این بازی هنوز آپلود نشده است.',
      '- اگر پرسش گنگ است (مثلاً «بازی دیشبم چطور بود؟» در حالی که چند دمو روی مپ‌های مختلف هست)، `needsClarification` را true بگذارید و ۲ تا ۵ گزینهٔ واقعی در `options` بدهید. در غیر این صورت مستقیماً پاسخ دهید (`needsClarification: false`, `options: []`).',
    ].join('\n');

    const conversationText = history.length
      ? history.map((h) => `${h.role}: ${h.text}`).join('\n') + `\nبازیکن (${clean(auth.player.name, 60)}): ${rawMessage}`
      : `بازیکن (${clean(auth.player.name, 60)}): ${rawMessage}`;

    const inputPrompt = [
      `داده‌های رسمی سایت (آمار تیم‌ها، بازیکنان، مسابقات، مدال‌ها، لابی و فهرست دموهای demoArchives):\n${contextJson}`,
      `گفتگو:\n${conversationText}`,
    ].join('\n\n');

    const chatTools = demoArchivesList.length
      ? [
          {
            type: 'function',
            name: 'list_demo_archives',
            description: 'List all CS2 demo archive folders available in Google Drive demo-extractor/.',
            parameters: {
              type: 'object',
              properties: {},
            },
          },
          {
            type: 'function',
            name: 'read_match_dossier',
            description:
              'Primary coaching source (*.match.json). Use section="coaching" FIRST for full CT/T team splits, pistol/OT phases, opening duels, trade/untraded deaths, enemy/team/self flash audit, utility thrown, hitgroup aim profile, and notable rounds. Use "round", "player", "events", or "overview" for deeper round/tick inspection.',
            parameters: {
              type: 'object',
              properties: {
                folderName: {
                  type: 'string',
                  description: 'Exact folderName or siteMatchId from demoArchives.',
                },
                section: {
                  type: 'string',
                  enum: ['coaching', 'overview', 'round', 'player', 'events'],
                  description: 'Which section of *.match.json to inspect. Prefer "coaching" for tactical & personal/team coaching.',
                },
                roundNumber: {
                  type: 'integer',
                  description: 'Required when section is round; optional filter when section is events.',
                },
                playerQuery: {
                  type: 'string',
                  description: 'Player site ID, SteamID, or name to focus coaching/player/events on one player.',
                },
                eventType: {
                  type: 'string',
                  description: 'Optional filter for section=events: kill, damage, bomb, grenade, fire, smoke, blind.',
                },
                limit: {
                  type: 'integer',
                  description: 'Max timeline events to return when section is events (default 60, max 120).',
                },
              },
              required: ['folderName', 'section'],
            },
          },
          {
            type: 'function',
            name: 'read_raw_archive',
            description:
              'Fallback audit source (*.raw.json). Call ONLY if the requested fact is not present in *.match.json (e.g., item_events/buys, full grenade point clouds, raw generic events like round_mvp/player_ping, chat, or raw decoder columns).',
            parameters: {
              type: 'object',
              properties: {
                folderName: {
                  type: 'string',
                  description: 'Exact folderName or siteMatchId from demoArchives.',
                },
                datasetName: {
                  type: 'string',
                  description: 'Specialized Awpy dataset under raw.demo.datasets (e.g. item_events, grenades, shots, round_economy, chat, players, rounds, stats). Omit both datasetName and eventName to inspect inventory.',
                },
                eventName: {
                  type: 'string',
                  description: 'Generic event table under raw.demo.events.tables (e.g. round_mvp, item_purchase, player_ping).',
                },
                roundNumber: {
                  type: 'integer',
                  description: 'Optional round number filter.',
                },
                playerQuery: {
                  type: 'string',
                  description: 'Optional substring filter by SteamID or player name.',
                },
                limit: {
                  type: 'integer',
                  description: 'Max rows to return (default 60, max 120).',
                },
              },
              required: ['folderName'],
            },
          },
        ]
      : [];

    const executeChatTool = async (call) => {
      const fnName = call?.name;
      const args = call?.arguments && typeof call.arguments === 'object' ? call.arguments : {};
      if (fnName === 'list_demo_archives') {
        const list = await getDemoArchivesList(data);
        return {
          archives: list.map((da) => ({
            folderName: da.folderName,
            siteMatchId: da.siteMatchId,
            mapName: da.mapName,
            scoreSummary: da.scoreSummary,
            hasMatchDossier: Boolean(da.matchFileId),
            hasRawArchive: Boolean(da.rawFileId),
          })),
        };
      }
      if (fnName === 'read_match_dossier') {
        const archive = await resolveDemoArchiveByFolder(data, args.folderName);
        if (!archive) {
          return {
            error: `پوشه دمو «${clean(args.folderName, 80)}» یافت نشد.`,
            available_folders: demoArchivesList.map((a) => a.folderName),
          };
        }
        if (!archive.matchFileId) {
          return { error: `فایل *.match.json در پوشه «${archive.folderName}» موجود نیست.` };
        }
        const token = await getServiceAccessToken();
        const dossier = await downloadDriveJsonFile(token, archive.matchFileId);
        return {
          folderName: archive.folderName,
          matchFileName: archive.matchFileName,
          ...queryMatchDossierSection(dossier, args, data.players || [], data.matches || []),
        };
      }
      if (fnName === 'read_raw_archive') {
        const archive = await resolveDemoArchiveByFolder(data, args.folderName);
        if (!archive) {
          return {
            error: `پوشه دمو «${clean(args.folderName, 80)}» یافت نشد.`,
            available_folders: demoArchivesList.map((a) => a.folderName),
          };
        }
        if (!archive.rawFileId) {
          return { error: `فایل *.raw.json در پوشه «${archive.folderName}» موجود نیست.` };
        }
        const token = await getServiceAccessToken();
        const [raw, dossier] = await Promise.all([
          downloadDriveJsonFile(token, archive.rawFileId),
          archive.matchFileId ? downloadDriveJsonFile(token, archive.matchFileId).catch(() => null) : Promise.resolve(null),
        ]);
        return {
          folderName: archive.folderName,
          rawFileName: archive.rawFileName,
          ...queryRawArchiveSection(raw, dossier, args),
        };
      }
      return { error: `ابزار ناشناخته: ${fnName}` };
    };

    const chatResponseSchema = {
      type: 'object',
      properties: {
        reply: {
          type: 'string',
          description: 'Pro CS2 head-coach Persian response grounded strictly in site & demo evidence (no emojis, no < or >).',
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
      { model: 'gemini-4-hydrogen', timeoutMs: 24000, delayMs: 0, thinkingLevel: 'medium' },
      { model: 'gemini-4-hydrogen', timeoutMs: 20000, delayMs: 300, thinkingLevel: 'low' },
      { model: 'gemini-3.5-flash-lite', timeoutMs: 16000, delayMs: 700, thinkingLevel: null },
    ];

    let rawOutput = '';
    let lastErr = null;
    for (const att of attempts) {
      if (att.delayMs) {
        await new Promise((r) => setTimeout(r, att.delayMs));
      }
      try {
        let turnInput = chatTools.length
          ? [{ type: 'user_input', content: [{ type: 'text', text: inputPrompt }] }]
          : inputPrompt;

        let finalInteractionText = '';
        for (let hop = 0; hop < 5; hop++) {
          const reqPayload = {
            model: att.model,
            input: turnInput,
            system_instruction: systemInstruction,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: chatResponseSchema,
            },
            store: false,
          };
          if (chatTools.length) {
            reqPayload.tools = chatTools;
          }
          if (att.thinkingLevel) {
            reqPayload.generation_config = { thinking_level: att.thinkingLevel };
          }

          const interaction = await withTimeout(
            ai.interactions.create(reqPayload),
            att.timeoutMs,
            'Gemini chat timed out'
          );

          const fnCalls = (interaction?.steps || []).filter((s) => s && s.type === 'function_call');
          if (fnCalls.length > 0) {
            const resultSteps = await Promise.all(
              fnCalls.map(async (call) => {
                let output;
                try {
                  output = await executeChatTool(call);
                } catch (toolErr) {
                  output = { error: toolErr?.message || 'خطا در خواندن فایل دمو' };
                }
                return {
                  type: 'function_result',
                  call_id: call.id,
                  name: call.name,
                  result: JSON.stringify(output),
                };
              })
            );
            const prevItems = Array.isArray(turnInput)
              ? turnInput
              : [{ type: 'user_input', content: [{ type: 'text', text: inputPrompt }] }];
            turnInput = [...prevItems, ...(interaction.steps || []), ...resultSteps];
            continue;
          }

          const text = extractInteractionText(interaction);
          if (text) {
            finalInteractionText = text;
            break;
          }
          throw createError('پاسخ متنی از مدل دریافت نشد.', 502);
        }

        if (finalInteractionText) {
          rawOutput = finalInteractionText;
          break;
        }
        throw createError('دستیار پس از بررسی فایل‌های دمو پاسخ نهایی تولید نکرد.', 502);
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
      replyText = clean(parsed.reply, 4500);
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
      replyText = clean(rawOutput, 4500);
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
  res.status(status).json({
    error: err.message || 'خطای سرور',
    ...(err.code ? { code: err.code } : {}),
  });
});

const httpServer = app.listen(PORT, '0.0.0.0', () => {
  console.log(`CS2 Lobby server running at http://0.0.0.0:${PORT}`);
});
httpServer.requestTimeout = 60 * 60 * 1000;
httpServer.timeout = 60 * 60 * 1000;
httpServer.headersTimeout = 5 * 60 * 1000;
httpServer.keepAliveTimeout = 120 * 1000;
