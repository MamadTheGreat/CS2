import express from 'express';
import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import vm from 'vm';
import { Readable } from 'stream';
import { spawn, spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const personalMapAdviceEngine = (() => {
  const code = fs.readFileSync(path.join(__dirname, 'public', 'personal-map-advice.js'), 'utf8');
  const box = { module: { exports: {} }, exports: {}, console, Intl };
  vm.runInNewContext(code, box, { filename: 'public/personal-map-advice.js' });
  return box.module.exports;
})();

const DEMO_EXTRACTOR_DIR = path.join(__dirname, 'demo-extractor');
const DEMO_TEMP_ROOT = '/tmp/cs2-demo-jobs';
const DEMO_MAX_UPLOAD_MB = Math.max(50, Math.min(600, Math.floor(Number(process.env.DEMO_MAX_UPLOAD_MB) || 600)));
const DEMO_MAX_BYTES = DEMO_MAX_UPLOAD_MB * 1024 * 1024;
const DEMO_MAX_DECOMPRESSED_BYTES = 1024 * 1024 * 1024; // 1 GB cap
const DEMO_MAX_BZ2_RATIO = 40;
const MIN_BZ2_RATIO_CHECK_BYTES = 64 * 1024;
const MAX_TINY_BZ2_DECOMPRESSED_BYTES = 4 * 1024 * 1024;
const DEMO_MAX_CONCURRENT_JOBS = Math.max(1, Math.min(8, Math.floor(Number(process.env.DEMO_MAX_CONCURRENT_JOBS) || 2)));
const DEMO_MAX_QUEUED_JOBS = Math.max(1, Math.min(24, Math.floor(Number(process.env.DEMO_MAX_QUEUED_JOBS) || 6)));
const DEMO_MAX_ACTIVE_PER_OWNER = Math.max(1, Math.min(4, Math.floor(Number(process.env.DEMO_MAX_ACTIVE_PER_OWNER) || 2)));
const DEMO_CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_RATE_BUCKET_KEYS = 5000;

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
  personalSummaries: 'PersonalSummaries',
  playerGoals: 'PlayerGoals',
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

const SERVER_LOCALE_REGISTRY = {
  fa: {
    meta: { code: 'fa', languageName: 'Persian (Farsi)', nativeName: 'فارسی', dateLocale: 'fa-IR', dir: 'rtl' },
    messages: {
      apiNotFound: 'مسیر API یافت نشد.',
      serverError: 'خطای سرور',
      invalidAdminPin: 'کد ادمین صحیح نیست.',
      invalidMatchId: 'شناسهٔ مسابقه نامعتبر است.',
      matchNotFound: 'مسابقه مورد نظر یافت نشد.',
      turningPointFallback: 'راند چرخشی',
      rateLimitAi: 'تعداد درخواست‌های تحلیل هوشمند در دقیقه زیاد بوده است؛ چند ثانیه دیگر دوباره تلاش کنید.',
      rateLimitTools: 'تعداد درخواست‌های پردازش بیش از حد مجاز است؛ لطفاً چند لحظه بعد دوباره تلاش کنید.',
      geminiKeyMissing: 'کلید GEMINI_API_KEY در تنظیمات سرور (Settings > Secrets) ثبت نشده است.',
      geminiQuota: 'سهمیه موقت هوش مصنوعی پر شده است؛ لطفاً چند لحظه بعد دوباره امتحان کنید.',
      geminiBusy: 'سرویس هوش مصنوعی موقتاً شلوغ است یا پاسخ با تاخیر مواجه شد؛ چند لحظه بعد دوباره تلاش کنید.',
      geminiAuth: 'کلید API هوش مصنوعی معتبر نیست یا دسترسی ندارد؛ تنظیمات Secrets را بررسی کنید.',
      geminiGeneric: 'خطا در دریافت پاسخ از سرویس هوش مصنوعی؛ لطفاً دوباره تلاش کنید.',
      authRequired: 'برای دسترسی به این بخش، ابتدا وارد حساب کاربری بازیکن خود شوید.',
      sessionInvalid: 'نشست کاربری معتبر نیست یا حساب بازیکن غیرفعال شده است؛ لطفاً دوباره وارد شوید.',
      mustChangePassword: 'لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.',
      playerIdRequired: 'شناسه بازیکن الزامی است.',
      playerNotFound: 'بازیکن مورد نظر یافت نشد.',
      personalAnalysisOwnOnly: 'تحلیل بازی‌های شخصی فقط برای پروفایل خود شما مجاز است.',
      noPersonalMatchesFound: 'هیچ بازی شخصی استیم در پوشه CS2 Data (با فیلتر فعلی) یافت نشد؛ ابتدا یک بازی شخصی ثبت یا گوگل درایو را متصل کنید.',
      minOneMatchRequired: 'برای تحلیل در این منبع و فیلتر، حداقل یک مسابقه لازم است.',
      noGroupMatchesInFilter: 'برای این بازیکن در فیلتر انتخاب‌شده مسابقه‌ای ثبت نشده است؛ برای تحلیل تاکتیکی حداقل یک بازی لازم است.',
      noModelText: 'پاسخ متنی از مدل دریافت نشد.',
      analysisFailed: 'تولید تحلیل هوشمند بازیکن ناموفق بود؛ لطفاً دوباره تلاش کنید.',
      emptyChatMessage: 'متن پیام را بنویسید.',
      chatTimeout: 'زمان پاسخ‌دهی به پایان رسید؛ لطفاً سؤال را کوتاه‌تر دوباره بپرسید.',
      chatNoFinalReply: 'دستیار پس از بررسی فایل‌های دمو پاسخ نهایی تولید نکرد.',
      chatInvalidReply: 'پاسخ معتبری از دستیار دریافت نشد.',
      chatStageInit: 'در حال بررسی پرسش و تعیین دامنه منابع...',
      chatStageLoadingDemo: 'در حال خواندن و استخراج فایل دمو ({map})...',
      chatStageGathering: 'در حال جمع‌آوری و ساختاربندی داده‌های مسابقه...',
      chatStageAnalyzing: 'در حال تحلیل تاکتیکی و مربی‌گری مسابقه...',
      chatStageToolCall: 'در حال استخراج اطلاعات تکمیلی از فایل دمو ({tools})...',
      chatStageSynthesizing: 'در حال جمع‌بندی نکات و تنظیم راهکارهای بهبود...',
      toolLabelDeep: 'بررسی تیک‌ها و رویدادها',
      toolLabelCoaching: 'بررسی مربی‌گری',
      toolErrorReadDemo: 'خطا در خواندن فایل دمو',
      goalTextRequired: 'متن هدف بازی بعدی نمی‌تواند خالی باشد.',
      personalScopeAll: 'بازی‌های شخصی استیم (CS2 Data)',
      personalScopeMap: 'بازی‌های شخصی استیم · مپ: {map}',
      bothScopeBase: 'ترکیب گروهی و شخصی',
      bothScopeMap: 'ترکیب گروهی و شخصی · مپ: {map}',
      groupScopeDefault: 'مسابقات گروهی ۵v۵',
      noBaseTeam: 'بدون تیم پایه',
      noTeam: 'بدون تیم',
      unknownTeam: 'نامشخص',
      unknownPlayer: 'ناشناس',
      uncategorized: 'بدون دسته',
      tieOrUnknown: 'مساوی / نامشخص',
      allCategories: 'کل دسته‌ها',
      uncategorizedGames: 'بازی‌های بدون دسته',
      categoryLabel: 'دسته: {name}',
      allMaps: 'همه مپ‌ها',
      mapLabel: 'مپ: {name}',
      selectedCategory: 'دسته انتخابی',
      unknownCategory: 'دسته نامشخص',
      noMatchesInCategoryNotice: 'هیچ مسابقه‌ای در این دسته یافت نشد، لذا داده‌های کلی در اختیار شماست.',
      allPersonalModes: 'همه حالات شخصی',
      personalModeLabel: 'حالت شخصی: {mode}',
      personalMatchSummary: 'بازی شخصی ({mode}): {map} ({score} - {result})',
      groupMatchSummary: 'بازی گروهی #{no}: {map} ({score})',
      authRateLimit: 'تعداد تلاش‌های ورود بیش از حد مجاز است؛ چند لحظه بعد دوباره تلاش کنید.',
      badOrigin: 'درخواست از مبدأ نامعتبر رد شد.',
      firebaseConfigMissing: 'پیکربندی پروژهٔ Firebase روی سرور یافت نشد.',
      missingGoogleToken: 'توکن ورود Google ارسال نشده است.',
      invalidGoogleToken: 'توکن Google/Firebase نامعتبر یا منقضی است؛ لطفاً دوباره وارد شوید.',
      unverifiedGoogleEmail: 'نشانی ایمیل حساب Google شما باید تأییدشده باشد.',
      publicLobbyForbidden: 'این بخش صرفاً برای اعضای تأییدشدهٔ لابی دوستانه یا ادمین قابل ویرایش است.',
      invalidRequest: 'درخواست نامعتبر است.',
      lobbyLinkEmailInvalid: 'نشانی ایمیل گوگل نامعتبر است.',
      lobbyLinkEmailTaken: 'این ایمیل گوگل قبلاً به بازیکن دیگری در لابی متصل شده است.',
      lobbyLinkAccountRequired: 'ابتدا باید برای این بازیکن یک حساب ورود (نام کاربری و رمز پشتیبان) ساخته شود.',
      lobbyLinkPlayerNotFound: 'بازیکن مورد نظر در لابی دوستانه یافت نشد.',
      lobbyLinkGoogleOnly: 'اتصال یا لغو اتصال جیمیل فقط برای کاربرانی که با حساب گوگل وارد شده‌اند مجاز است.',
      lobbyLinkAlreadyMember: 'حساب گوگل شما هم‌اکنون به یک بازیکن در لابی دوستانه متصل است.',
      lobbyInviteCodeRequired: 'لطفاً کد دعوت لابی را وارد کنید.',
      lobbyInviteInvalid: 'کد دعوت نامعتبر است، قبلاً استفاده شده یا منقضی شده است.',
      loginCredentialsRequired: 'نام کاربری و رمز عبور را وارد کنید.',
      invalidCredentials: 'نام کاربری یا رمز عبور اشتباه است.',
      accountNotFound: 'حساب کاربری این بازیکن یافت نشد.',
      enabledFlagRequired: 'وضعیت نمایش عمومی (enabled) باید مشخص شود.',
      passwordLengthInvalid: 'رمز عبور جدید باید بین ۴ تا ۱۲۸ کاراکتر باشد.',
      passwordMismatch: 'تکرار رمز عبور جدید با رمز عبور جدید مطابقت ندارد.',
      playerNameTooShort: 'نام بازیکن باید حداقل ۲ کاراکتر باشد.',
      unknownTool: 'ابزار ناشناخته: {tool}',
      demoFolderNotFound: 'پوشه دمو «{folder}» یافت نشد.',
      demoOverviewMissing: 'فایل overview/match در پوشه «{folder}» موجود نیست.',
      demoDeepMissing: 'فایل deep/raw در پوشه «{folder}» موجود نیست.',
      demoDriveTokenRequired: 'برای خواندن فایل دمو از درایو شخصی، کاربر باید ابتدا با دکمهٔ اتصال گوگل درایو متصل شود.',
      medalFartangWeekly: 'MVP هفته فرتنگ',
      medalBahareWeekly: 'MVP هفته بهاره',
      medalKdSpecialist: 'K/D Specialist هفته',
      medalAssistLeader: 'Assist Leader هفته',
      teamNumbered: 'تیم {n}',
      insufficientMatchesTrend: 'برای محاسبهٔ روند معتبر حداقل {min} مسابقه لازم است (فعلاً {total} مسابقه ثبت شده).',
      momentumImproving: 'بهبود',
      momentumDeclining: 'افت',
      momentumSteady: 'ثابت',
      medalMatchMvp: 'Match MVP',
      medalMatchHsAce: 'Headshot Ace',
      medalUtilityImpact: 'Utility Impact',
      aiProcessingError: 'خطا در پردازش هوش مصنوعی',
      personalDriveTokenExpiredNote: 'توکن گوگل درایو شخصی منقضی شده بود؛ تحلیل بر اساس آمار فهرست matches-index انجام شد.',
      chatProactiveTurningPoint: 'راند {round} یکی از نقاط عطف این بازی بود — ببینیم دقیقاً چه اتفاقی افتاد؟',
      chatProactive5v4: 'در این بازی {count} موقعیت ۵ به ۴ از دست رفته — ببینیم کجا چرخید؟',
      chatProactiveAntiEco: 'توی این بازی {count} راند آنتی‌اکو از دست رفته — می‌خوای راندش رو مرور کنیم؟',
      chatProactiveTrendDecline: 'روند اخیرت نشانه‌ای از افت داره — ببینیم روی کدوم شاخص بیشترین تغییر افتاده؟',
      chatProactiveTrendImprove: 'روند چند بازی اخیرت رو به بهبوده — می‌خوای ببینیم چی بیشتر بهتر شده؟',
      chatProactiveTopPick: 'روی {map} تو {games} بازی نرخ برد {winRate}٪ ثبت شده — پیشنهاد پیک و بن لابی رو ببینی؟',
      chatProactiveRankGap: 'در معیار {tier} بیشترین فاصله روی {metric} است ({val} در برابر {target}) — برنامهٔ رفعش را ببینیم؟',
      chatProactiveRadarHotspot: 'بیشترین مرگ‌های ثبت‌شده‌ات روی رادار در {zone} ({map}، {count} بار) بوده — بررسیش کنیم؟',
      chatProactiveSoloPick: 'روی {map} در مچ‌های شخصی عملکرد قوی‌تری داری ({games} بازی، {winRate}٪ برد) — پیشنهاد پیک و بن Premier/FACEIT رو ببینی؟',
    },
  },
  en: {
    meta: { code: 'en', languageName: 'English', nativeName: 'English', dateLocale: 'en-US', dir: 'ltr' },
    messages: {
      apiNotFound: 'API route not found.',
      serverError: 'Server error',
      invalidAdminPin: 'Invalid admin PIN.',
      invalidMatchId: 'Invalid match ID.',
      matchNotFound: 'Requested match was not found.',
      turningPointFallback: 'Turning point round',
      rateLimitAi: 'Too many AI requests per minute; please try again in a few seconds.',
      rateLimitTools: 'Too many processing requests; please wait a moment and try again.',
      geminiKeyMissing: 'GEMINI_API_KEY is not configured in server Settings > Secrets.',
      geminiQuota: 'Temporary AI quota reached; please try again shortly.',
      geminiBusy: 'The AI service is temporarily busy or timed out; please try again shortly.',
      geminiAuth: 'The AI API key is invalid or lacks permission; please check Settings > Secrets.',
      geminiGeneric: 'Failed to get a response from the AI service; please try again.',
      authRequired: 'Please sign in to your player account to access this feature.',
      sessionInvalid: 'Your session is invalid or the player account is inactive; please sign in again.',
      mustChangePassword: 'Please change your temporary password first.',
      playerIdRequired: 'Player ID is required.',
      playerNotFound: 'Requested player was not found.',
      personalAnalysisOwnOnly: 'Personal match analysis is only permitted for your own profile.',
      noPersonalMatchesFound: 'No personal Steam matches were found in the CS2 Data folder for the current filter; log a personal match or connect Google Drive first.',
      minOneMatchRequired: 'At least one match is required for analysis in this source and filter.',
      noGroupMatchesInFilter: 'No matches recorded for this player in the selected filter; at least one match is required for tactical analysis.',
      noModelText: 'No text response was received from the model.',
      analysisFailed: 'Failed to generate player AI analysis; please try again.',
      emptyChatMessage: 'Please enter a message.',
      chatTimeout: 'Response timed out; please try asking a shorter question.',
      chatNoFinalReply: 'The assistant did not produce a final reply after inspecting the demo files.',
      chatInvalidReply: 'No valid response was received from the assistant.',
      chatStageInit: 'Analyzing question and resolving data scope...',
      chatStageLoadingDemo: 'Reading and extracting match demo ({map})...',
      chatStageGathering: 'Gathering and structuring match metrics...',
      chatStageAnalyzing: 'Running tactical & coaching analysis...',
      chatStageToolCall: 'Extracting deeper demo details ({tools})...',
      chatStageSynthesizing: 'Synthesizing insights and actionable takeaways...',
      toolLabelDeep: 'ticks & events',
      toolLabelCoaching: 'coaching metrics',
      toolErrorReadDemo: 'Failed to read demo file',
      goalTextRequired: 'Next-match goal text cannot be empty.',
      personalScopeAll: 'Personal Steam Matches (CS2 Data)',
      personalScopeMap: 'Personal Steam Matches · Map: {map}',
      bothScopeBase: 'Group 5v5 + Personal Steam',
      bothScopeMap: 'Group 5v5 + Personal Steam · Map: {map}',
      groupScopeDefault: 'Group 5v5 Matches',
      noBaseTeam: 'No base team',
      noTeam: 'No team',
      unknownTeam: 'Unknown',
      unknownPlayer: 'Unknown',
      uncategorized: 'Uncategorized',
      tieOrUnknown: 'Tie / Unknown',
      allCategories: 'All Categories',
      uncategorizedGames: 'Uncategorized Matches',
      categoryLabel: 'Category: {name}',
      allMaps: 'All Maps',
      mapLabel: 'Map: {name}',
      selectedCategory: 'Selected Category',
      unknownCategory: 'Unknown Category',
      noMatchesInCategoryNotice: 'No matches were found in this category, so overall data is provided instead.',
      allPersonalModes: 'All Personal Modes',
      personalModeLabel: 'Personal Mode: {mode}',
      personalMatchSummary: 'Personal match ({mode}): {map} ({score} - {result})',
      groupMatchSummary: 'Group match #{no}: {map} ({score})',
      authRateLimit: 'Too many sign-in attempts; please wait a moment and try again.',
      badOrigin: 'Request rejected due to invalid origin.',
      loginCredentialsRequired: 'Please enter both username and password.',
      invalidCredentials: 'Invalid username or password.',
      accountNotFound: 'Account for this player was not found.',
      enabledFlagRequired: 'Public visibility flag (enabled) is required.',
      passwordLengthInvalid: 'New password must be between 4 and 128 characters.',
      passwordMismatch: 'Password confirmation does not match the new password.',
      playerNameTooShort: 'Player name must be at least 2 characters.',
      unknownTool: 'Unknown tool: {tool}',
      demoFolderNotFound: 'Demo folder "{folder}" was not found.',
      demoOverviewMissing: 'No overview/match file found in demo folder "{folder}".',
      demoDeepMissing: 'No deep/raw file found in demo folder "{folder}".',
      demoDriveTokenRequired: 'To read demo files from personal Google Drive, the user must first connect their Google Drive.',
      medalFartangWeekly: 'Fartang Weekly MVP',
      medalBahareWeekly: 'Bahare Weekly MVP',
      medalKdSpecialist: 'Weekly K/D Specialist',
      medalAssistLeader: 'Weekly Assist Leader',
      teamNumbered: 'Team {n}',
      insufficientMatchesTrend: 'At least {min} matches are required to compute a valid trend (currently {total} recorded).',
      momentumImproving: 'Improving',
      momentumDeclining: 'Declining',
      momentumSteady: 'Steady',
      medalMatchMvp: 'Match MVP',
      medalMatchHsAce: 'Headshot Ace',
      medalUtilityImpact: 'Utility Impact',
      aiProcessingError: 'AI processing error.',
      personalDriveTokenExpiredNote: 'Your personal Google Drive token expired; the analysis used your cached matches-index stats.',
      chatProactiveTurningPoint: 'Round {round} was one of the turning points in this match — want to see what happened?',
      chatProactive5v4: 'You dropped {count} 5v4 man-advantage rounds in this match — want to see where it slipped?',
      chatProactiveAntiEco: 'There were {count} anti-eco losses in this match — want to review those rounds?',
      chatProactiveTrendDecline: 'Your recent form shows signs of a dip — want to see which metric changed most?',
      chatProactiveTrendImprove: 'Your recent form is trending upward — want to see what improved most?',
      chatProactiveTopPick: 'On {map}, a {winRate}% win rate is recorded across {games} matches — want to see lobby pick/ban advice?',
      chatProactiveRankGap: 'Against {tier}, your biggest gap is {metric} ({val} vs {target}) — want a targeted fix plan?',
      chatProactiveRadarHotspot: 'Most of your logged radar deaths happened in {zone} ({map}, {count}x) — want to break down why?',
      chatProactiveSoloPick: 'On {map}, your personal win rate leads at {winRate}% ({games} matches) — want your Premier/FACEIT pick/ban breakdown?',
      firebaseConfigMissing: 'Firebase project configuration is not available on the server.',
      missingGoogleToken: 'Google ID token is required.',
      invalidGoogleToken: 'Your Google/Firebase ID token is invalid or expired; please sign in again.',
      unverifiedGoogleEmail: 'Your Google account email address must be verified.',
      publicLobbyForbidden: 'Only verified community lobby members or admins can modify lobby data.',
      invalidRequest: 'Invalid request payload.',
      lobbyLinkEmailInvalid: 'Please enter a valid Google email address.',
      lobbyLinkEmailTaken: 'This Google email is already linked to another lobby player.',
      lobbyLinkAccountRequired: 'Create a lobby player account (backup username & password) for this player first.',
      lobbyLinkPlayerNotFound: 'The requested lobby player was not found.',
      lobbyLinkGoogleOnly: 'Linking or unlinking a Google email requires a verified Google sign-in session.',
      lobbyLinkAlreadyMember: 'Your Google account is already linked to a lobby player.',
      lobbyInviteCodeRequired: 'Please enter your lobby invite code.',
      lobbyInviteInvalid: 'This invite code is invalid, already used, or expired.',
    },
  },
};

function registerServerLocale(code, meta = {}, messages = {}) {
  const norm = String(code || '').trim().toLowerCase().replace(/_/g, '-');
  if (!norm) return null;
  const existing = SERVER_LOCALE_REGISTRY[norm];
  const nextMeta = {
    code: norm,
    languageName: String(meta.languageName || existing?.meta?.languageName || norm.toUpperCase()),
    nativeName: String(meta.nativeName || existing?.meta?.nativeName || norm.toUpperCase()),
    dateLocale: String(meta.dateLocale || existing?.meta?.dateLocale || norm),
    dir: String(meta.dir || existing?.meta?.dir || 'ltr').toLowerCase() === 'rtl' ? 'rtl' : 'ltr',
  };
  SERVER_LOCALE_REGISTRY[norm] = {
    meta: nextMeta,
    messages: { ...(existing?.messages || {}), ...(messages || {}) },
  };
  return nextMeta;
}

function normalizeServerLocale(raw) {
  const cleanVal = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
  if (!cleanVal) return '';
  if (SERVER_LOCALE_REGISTRY[cleanVal]) return cleanVal;
  const base = cleanVal.split('-')[0];
  if (base && SERVER_LOCALE_REGISTRY[base]) return base;
  return '';
}

function parseAcceptLanguageHeader(headerVal) {
  const raw = String(headerVal || '').trim();
  if (!raw) return '';
  const items = raw
    .split(',')
    .map((part, idx) => {
      const [langPart, ...params] = part.trim().split(';');
      let q = 1;
      for (const p of params) {
        const m = p.trim().match(/^q=([0-9.]+)$/i);
        if (m) {
          const parsedQ = Number(m[1]);
          if (Number.isFinite(parsedQ)) q = parsedQ;
        }
      }
      return { lang: langPart.trim(), q, idx };
    })
    .filter((item) => item.lang && item.q > 0)
    .sort((a, b) => b.q - a.q || a.idx - b.idx);
  for (const item of items) {
    const matched = normalizeServerLocale(item.lang);
    if (matched) return matched;
  }
  return '';
}

function resolveRequestLocale(req, explicitLocale = '') {
  const direct = normalizeServerLocale(explicitLocale);
  if (direct) return direct;
  if (req && typeof req === 'object') {
    const fromBody = normalizeServerLocale(req.body?.locale);
    if (fromBody) return fromBody;
    const fromQuery = normalizeServerLocale(req.query?.locale);
    if (fromQuery) return fromQuery;
    const fromHeader = normalizeServerLocale(req.headers?.['x-cs2-locale']);
    if (fromHeader) return fromHeader;
    const fromAccept = parseAcceptLanguageHeader(req.headers?.['accept-language']);
    if (fromAccept) return fromAccept;
  }
  return 'fa';
}

function getServerLocaleMeta(locale = 'fa') {
  const norm = normalizeServerLocale(locale) || 'fa';
  return { ...(SERVER_LOCALE_REGISTRY[norm]?.meta || SERVER_LOCALE_REGISTRY.fa.meta) };
}

function tServer(locale, key, vars = null) {
  const norm = normalizeServerLocale(locale) || 'fa';
  const tpl =
    SERVER_LOCALE_REGISTRY[norm]?.messages?.[key] ??
    SERVER_LOCALE_REGISTRY.fa.messages[key] ??
    key;
  if (!vars || typeof vars !== 'object') return tpl;
  return String(tpl).replace(/\{([a-zA-Z0-9_.-]+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null
      ? String(vars[name])
      : match
  );
}

const SERVER_ERROR_EXACT_TRANSLATIONS_EN = {
  'مسیر API یافت نشد.': 'API route not found.',
  'خطای سرور': 'Server error',
  'کد ادمین صحیح نیست.': 'Invalid admin PIN.',
  'شناسهٔ مسابقه نامعتبر است.': 'Invalid match ID.',
  'مسابقه مورد نظر یافت نشد.': 'Requested match was not found.',
  'تعداد درخواست‌های تحلیل هوشمند در دقیقه زیاد بوده است؛ چند ثانیه دیگر دوباره تلاش کنید.': 'Too many AI requests per minute; please try again in a few seconds.',
  'تعداد درخواست‌های پردازش بیش از حد مجاز است؛ لطفاً چند لحظه بعد دوباره تلاش کنید.': 'Too many processing requests; please wait a moment and try again.',
  'کلید GEMINI_API_KEY در تنظیمات سرور (Settings > Secrets) ثبت نشده است.': 'GEMINI_API_KEY is not configured in server Settings > Secrets.',
  'سهمیه موقت هوش مصنوعی پر شده است؛ لطفاً چند لحظه بعد دوباره امتحان کنید.': 'Temporary AI quota reached; please try again shortly.',
  'سرویس هوش مصنوعی موقتاً شلوغ است یا پاسخ با تاخیر مواجه شد؛ چند لحظه بعد دوباره تلاش کنید.': 'The AI service is temporarily busy or timed out; please try again shortly.',
  'کلید API هوش مصنوعی معتبر نیست یا دسترسی ندارد؛ تنظیمات Secrets را بررسی کنید.': 'The AI API key is invalid or lacks permission; please check Settings > Secrets.',
  'خطا در دریافت پاسخ از سرویس هوش مصنوعی؛ لطفاً دوباره تلاش کنید.': 'Failed to get a response from the AI service; please try again.',
  'بازیکن مورد نظر یافت نشد.': 'Requested player was not found.',
  'برای این بازیکن در فیلتر انتخاب‌شده مسابقه‌ای ثبت نشده است؛ برای تحلیل تاکتیکی حداقل یک بازی لازم است.': 'No matches recorded for this player in the selected filter; at least one match is required for tactical analysis.',
  'حساب کاربری بازیکن یافت نشد.': 'Player account was not found.',
  'رمز عبور فعلی اشتباه است.': 'Current password is incorrect.',
  'رمز عبور جدید نمی‌تواند با رمز فعلی یکسان باشد.': 'New password cannot be the same as your current password.',
  'برای دسترسی به این بخش، ابتدا وارد حساب کاربری بازیکن خود شوید.': 'Please sign in to your player account to access this feature.',
  'نشست کاربری معتبر نیست یا حساب بازیکن غیرفعال شده است؛ لطفاً دوباره وارد شوید.': 'Your session is invalid or the player account is inactive; please sign in again.',
  'لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.': 'Please change your temporary password first.',
  'شناسه بازیکن الزامی است.': 'Player ID is required.',
  'متن هدف بازی بعدی نمی‌تواند خالی باشد.': 'Next-match goal text cannot be empty.',
  'نام کاربری و رمز عبور را وارد کنید.': 'Please enter both username and password.',
  'نام کاربری یا رمز عبور اشتباه است.': 'Invalid username or password.',
  'حساب کاربری این بازیکن یافت نشد.': 'Account for this player was not found.',
  'وضعیت نمایش عمومی (enabled) باید مشخص شود.': 'Public visibility flag (enabled) is required.',
  'رمز عبور جدید باید بین ۴ تا ۱۲۸ کاراکتر باشد.': 'New password must be between 4 and 128 characters.',
  'تکرار رمز عبور جدید با رمز عبور جدید مطابقت ندارد.': 'Password confirmation does not match the new password.',
  'نام بازیکن باید حداقل ۲ کاراکتر باشد.': 'Player name must be at least 2 characters.',
  'فرمت تصویر نامعتبر است. لطفاً فایل PNG، JPG یا WebP انتخاب کنید.': 'Invalid image format. Please choose a PNG, JPG, or WebP file.',
  'حجم تصویر انتخاب‌شده زیاد است؛ لطفاً تصویر کوچک‌تری انتخاب کنید.': 'Selected image is too large; please choose a smaller image.',
  'اطلاعات بازیکن یافت نشد.': 'Player information was not found.',
  'تحلیل بازی‌های شخصی فقط برای پروفایل خود شما مجاز است.': 'Personal match analysis is only permitted for your own profile.',
  'هیچ بازی شخصی استیم در پوشه CS2 Data (با فیلتر فعلی) یافت نشد؛ ابتدا یک بازی شخصی ثبت یا گوگل درایو را متصل کنید.': 'No personal Steam matches were found in the CS2 Data folder for the current filter; log a personal match or connect Google Drive first.',
  'برای تحلیل در این منبع و فیلتر، حداقل یک مسابقه لازم است.': 'At least one match is required for analysis in this source and filter.',
  'پاسخ متنی از مدل دریافت نشد.': 'No text response was received from the model.',
  'تولید تحلیل هوشمند بازیکن ناموفق بود؛ لطفاً دوباره تلاش کنید.': 'Failed to generate player AI analysis; please try again.',
  'متن پیام را بنویسید.': 'Please enter a message.',
  'زمان پاسخ‌دهی به پایان رسید؛ لطفاً سؤال را کوتاه‌تر دوباره بپرسید.': 'Response timed out; please try asking a shorter question.',
  'دستیار پس از بررسی فایل‌های دمو پاسخ نهایی تولید نکرد.': 'The assistant did not produce a final reply after inspecting the demo files.',
  'پاسخ معتبری از دستیار دریافت نشد.': 'No valid response was received from the assistant.',
  'حداقل یک تصویر اسکوربورد انتخاب کنید.': 'Please select at least one scoreboard screenshot.',
  'حداکثر ۲ تصویر (صفحه اول و صفحه Cycle stats) قابل ارسال است.': 'A maximum of 2 screenshots (Standard and Cycle stats) can be uploaded.',
  'مجموع حجم تصاویر بیش از حد مجاز است (حداکثر ۱۶ مگابایت).': 'Total image size exceeds the 16 MB limit.',
  'تشخیص ساختار اسکوربورد از این تصاویر ناموفق بود.': 'Could not detect a valid scoreboard layout from these images.',
  'تعداد پردازش‌های فعال شما به حد مجاز رسیده است؛ ابتدا پردازش قبلی را تکمیل یا لغو کنید.': 'Active processing job limit reached; please finish or cancel an existing job first.',
  'حجم فایل دمو باید بین ۱ بایت تا ۶۰۰ مگابایت باشد.': 'Demo file size must be between 1 byte and 600 MB.',
  'تعداد تکه‌های آپلود دمو معتبر نیست.': 'Invalid demo upload chunk count.',
  'نشست آپلود دمو یافت نشد یا منقضی شده است.': 'Demo upload session not found or expired.',
  'محتوای تکه دمو نامعتبر است.': 'Invalid demo chunk payload.',
  'آپلود فایل دمو لغو شده است.': 'Demo file upload was cancelled.',
  'این فایل دمو در حال آپلود نیست.': 'This demo file is not currently uploading.',
  'شماره تکه آپلود دمو نامعتبر است.': 'Invalid demo upload chunk index.',
  'ترتیب تکه‌های آپلود دمو نامعتبر است.': 'Invalid demo upload chunk sequence.',
  'مجموع حجم فایل از حد مجاز بیشتر است.': 'Total file size exceeds the allowed limit.',
  'پرونده دمو یافت نشد یا منقضی شده است.': 'Demo job not found or expired.',
  'آپلود فایل دمو هنوز کامل نشده است.': 'Demo file upload is not yet complete.',
  'فایل خروجی مورد نظر یافت نشد.': 'Requested output file was not found.',
  'فایل خروجی مورد نظر روی سرور یافت نشد.': 'Requested output file was not found on the server.',
  'مقدار offset نامعتبر است.': 'Invalid offset value.',
  'مقدار length نامعتبر است.': 'Invalid length value.',
  'مقدار offset خارج از محدوده فایل است.': 'Offset is outside the file range.',
  'توکن دسترسی گوگل درایو نامعتبر یا ارسال نشده است.': 'Google Drive access token is missing or invalid.',
  'شناسهٔ پوشهٔ مقصد در گوگل درایو معتبر نیست.': 'Destination Google Drive folder ID is invalid.',
  'فایل‌های خروجی این دمو هنوز آماده نشده‌اند.': 'Output files for this demo are not ready yet.',
  'مسیر فایل‌های خروجی دمو معتبر نیست.': 'Demo output file paths are invalid.',
  'یکی از فایل‌های خروجی دمو روی سرور یافت نشد.': 'One of the demo output files was not found on the server.',
  'دریافت فایل دمو لغو شد.': 'Demo download was cancelled.',
  'ترکیب باقی‌مانده برای 5 مپ کامل نیست.': 'Remaining pool is incomplete for 5 maps.',
  'ترکیب باقی‌مانده برای 3 مپ کامل نیست.': 'Remaining pool is incomplete for 3 maps.',
  'تعداد بازیکنان دو تیم باید برابر و حداقل یک نفر باشد.': 'Both teams must have an equal number of players (at least 1).',
  'یک بازیکن نمی‌تواند هم‌زمان در هر دو تیم باشد.': 'A player cannot be on both teams at the same time.',
  'تیم انتخاب‌شده معتبر نیست.': 'Selected team is not valid.',
  'اکنون نوبت تیم دیگر است.': 'It is currently the other team’s turn.',
  'مپ انتخاب‌شده در استخر ۷ مپ معتبر نیست.': 'Selected map is not in the active 7-map pool.',
  'این مپ قبلاً انتخاب یا بن شده است.': 'This map has already been picked or banned.',
  'در این مرحله امکان بن وجود ندارد.': 'Banning is not allowed in this phase.',
  'در این مرحله نوبت پیک مپ نیست.': 'It is not the map-pick phase.',
  'این تیم قبلاً مپ خود را انتخاب کرده است.': 'This team has already picked its map.',
  'درخواست درفت نامعتبر است.': 'Invalid draft request.',
  'برای هر تیم باید 5 مپ یکتای معتبر ثبت شود.': 'Each team must submit 5 unique valid maps.',
  'مرحله انتخاب تمام شده است.': 'The pick phase has already ended.',
  'نوبت انتخاب تیم دیگر است.': 'It is the other team’s turn to pick.',
  'انتخاب این تیم قبلا ثبت شده است.': 'This team’s selection has already been recorded.',
  'جایگزینی در این مرحله مجاز نیست.': 'Map replacement is not allowed in this phase.',
  'یک مپ مشترک و یک مپ انتخاب‌نشده را انتخاب کنید.': 'Please select one shared map and one unpicked map.',
  'اکنون نوبت این تیم برای بن نیست.': 'It is not this team’s turn to ban.',
  'این بن ترکیب نهایی را نامتوازن می‌کند.': 'This ban would make the final map pool unbalanced.',
  'برای تنظیم رمز عبور، نام کاربری را هم وارد کنید.': 'Please also provide a username to set a password.',
  'برای ساخت حساب ورود بازیکن، رمز عبور (حداقل ۴ کاراکتر) وارد کنید.': 'Please enter a password (at least 4 characters) to create a player account.',
  'نام بازیکن را وارد کنید.': 'Please enter the player name.',
  'این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.': 'This username is already assigned to another player.',
  'بازیکن را انتخاب کنید.': 'Please select a player.',
  'درخواست از مبدأ نامعتبر رد شد.': 'Request rejected due to invalid origin.',
  'تعداد تلاش‌های ورود بیش از حد مجاز است؛ چند لحظه بعد دوباره تلاش کنید.': 'Too many sign-in attempts; please wait a moment and try again.',
  'نام کاربری باید بین ۲ تا ۴۰ کاراکتر (حروف فارسی یا انگلیسی، عدد، فاصله، نقطه، _ یا -) باشد.': 'Username must be 2–40 characters (letters, digits, spaces, dot, _, or -).',
  'رمز عبور بازیکن باید بین ۴ تا ۱۲۸ کاراکتر باشد.': 'Player password must be between 4 and 128 characters.',
  'تعداد بازیکنان در لیست لابی یا تیم‌ها بیش از حد مجاز است.': 'Too many players in the lobby or team roster.',
  'فایل overview/match برای این دمو یافت نشد.': 'Overview/match file not found for this demo.',
  'لیست نقاط عطف بازی فقط در قرارداد جدید overview v1.2.0 در دسترس است.': 'Turning points list is only available in the overview v1.2.0 contract.',
  'نوع اطلاعات نامعتبر است.': 'Invalid item type.',
  'درخواست نامعتبر است.': 'Invalid request.',
  'نوع فایل درخواستی معتبر نیست.': 'Invalid file kind requested.',
  'مسابقه مورد نظر برای ویرایش پیدا نشد.': 'Match requested for editing was not found.',
  'خطا در خواندن فایل از سرور.': 'Failed to read file from server.',
  'خطا در خواندن بخش فایل از سرور.': 'Failed to read file chunk from server.',
  'خطا در پردازش هوش مصنوعی': 'AI processing error.',
  'توکن گوگل درایو شخصی منقضی شده بود؛ تحلیل بر اساس آمار فهرست matches-index انجام شد.': 'Your personal Google Drive token expired; the analysis used your cached matches-index stats.',
};

function localizeServerMessage(rawMessage, locale = 'fa') {
  const msg = String(rawMessage || '').trim();
  const norm = normalizeServerLocale(locale) || 'fa';
  if (!msg) return tServer(norm, 'serverError');
  if (norm === 'fa') {
    if (msg === 'Request timed out' || msg === 'Gemini request timed out' || msg === 'Gemini chat timed out') {
      return 'زمان پاسخ‌دهی سرویس هوش مصنوعی به پایان رسید؛ لطفاً دوباره تلاش کنید.';
    }
    return msg;
  }
  if (SERVER_ERROR_EXACT_TRANSLATIONS_EN[msg]) {
    return SERVER_ERROR_EXACT_TRANSLATIONS_EN[msg];
  }
  if (msg === 'Request timed out' || msg === 'Gemini request timed out' || msg === 'Gemini chat timed out') {
    return tServer(norm, 'geminiBusy');
  }
  const imgFormatMatch = msg.match(/^فرمت تصویر شماره (\d+) معتبر نیست/);
  if (imgFormatMatch) {
    return `Screenshot #${imgFormatMatch[1]} has an invalid format. Please upload PNG, JPG, or WebP.`;
  }
  const imgSizeMatch = msg.match(/^حجم تصویر شماره (\d+) بیش از ۸ مگابایت است\.$/);
  if (imgSizeMatch) {
    return `Screenshot #${imgSizeMatch[1]} exceeds the 8 MB limit.`;
  }
  return msg;
}

function createError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function requireAdmin(pin, locale = 'fa') {
  if (!pin || String(pin) !== ADMIN_PIN) {
    throw createError(tServer(locale, 'invalidAdminPin'), 401);
  }
}

function resolveSessionSecret() {
  const explicit = String(process.env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  let firebaseSeed = '';
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const cfg = JSON.parse(raw);
    firebaseSeed = `${cfg?.projectId || ''}|${cfg?.appId || ''}|${cfg?.apiKey || ''}`;
  } catch {}
  return crypto
    .createHmac('sha256', 'cs2-lobby-session-secret-v1')
    .update([
      ADMIN_PIN,
      SPREADSHEET_ID,
      DRIVE_FOLDER_ID,
      DRIVE_DEMO_FOLDER_ID,
      process.env.GOOGLE_CLIENT_SECRET || '',
      process.env.GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID || '',
      firebaseSeed,
    ].join('|'))
    .digest('hex');
}
const SESSION_SECRET = resolveSessionSecret();
const PLAYER_COOKIE_NAME = 'cs2_player_session';
const PLAYER_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const PLAYER_REMEMBER_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const PLAYER_REMEMBER_REFRESH_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;
const authRateBuckets = new Map();

function parseCookies(req) {
  const header = String(req?.headers?.cookie || '');
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req) {
  if (req?.secure) return true;
  const fwd = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (fwd === 'https') return true;
  const origin = String(req?.headers?.origin || '').trim().toLowerCase();
  return origin.startsWith('https://');
}

function formatPlayerCookieHeader(req, value, maxAgeSec = null) {
  const parts = [`${PLAYER_COOKIE_NAME}=${encodeURIComponent(String(value || ''))}`, 'Path=/', 'HttpOnly'];
  if (typeof maxAgeSec === 'number' && Number.isFinite(maxAgeSec)) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`);
  }
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function setPlayerSessionCookie(res, req, token, { remember = false } = {}) {
  const maxAgeSec = remember ? Math.floor(PLAYER_REMEMBER_TTL_MS / 1000) : null;
  res.setHeader('Set-Cookie', formatPlayerCookieHeader(req, token, maxAgeSec));
}

function clearPlayerSessionCookie(res, req) {
  res.setHeader('Set-Cookie', formatPlayerCookieHeader(req, '', 0));
}

function verifyOriginOrAjaxForCookie(req) {
  const xrw = String(req?.headers?.['x-requested-with'] || '').trim().toLowerCase();
  if (xrw === 'xmlhttprequest') return;
  const origin = String(req?.headers?.origin || '').trim();
  const reqHost = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim().toLowerCase();
  if (origin && reqHost) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host.toLowerCase() === reqHost) return;
    } catch {}
  }
  throw createError(tServer(resolveRequestLocale(req), 'badOrigin'), 403);
}

const publicRateBuckets = new Map();

function resolveClientIpKey(req) {
  const fwd = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const raw = fwd || String(req?.ip || 'anon').trim() || 'anon';
  return raw.slice(0, 64);
}

function pruneRateBucketMap(map, windowMs, now = Date.now()) {
  if (!map || map.size < 2000) return;
  for (const [k, list] of map.entries()) {
    const alive = (Array.isArray(list) ? list : []).filter((ts) => now - ts < windowMs);
    if (alive.length === 0) map.delete(k);
    else map.set(k, alive);
  }
  if (map.size > MAX_RATE_BUCKET_KEYS) {
    const overflow = map.size - MAX_RATE_BUCKET_KEYS;
    let removed = 0;
    for (const k of map.keys()) {
      map.delete(k);
      removed += 1;
      if (removed >= overflow) break;
    }
  }
}

function checkPublicRouteRateLimit(req, { bucket = 'public', maxCount = 90, windowMs = 60_000, userKey = '' } = {}) {
  const ip = resolveClientIpKey(req);
  const now = Date.now();
  pruneRateBucketMap(publicRateBuckets, windowMs, now);
  const keys = [`${bucket}:ip:${ip}`];
  const safeUser = String(userKey || '').trim().slice(0, 128);
  if (safeUser) keys.push(`${bucket}:u:${safeUser}`);
  for (const key of keys) {
    const prev = (publicRateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (prev.length >= maxCount) {
      const oldest = prev[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      const isEn = resolveRequestLocale(req) === 'en';
      const err = createError(
        isEn
          ? `Too many requests. Please wait ${retryAfterSec}s and try again.`
          : `تعداد درخواست‌ها بیش از حد مجاز است. لطفاً ${retryAfterSec} ثانیه صبر کرده و دوباره تلاش کنید.`,
        429
      );
      err.code = 'RATE_LIMIT_EXCEEDED';
      err.retryAfterSec = retryAfterSec;
      throw err;
    }
    prev.push(now);
    publicRateBuckets.set(key, prev);
  }
}

function checkAuthRateLimit(req) {
  const key = resolveClientIpKey(req);
  const now = Date.now();
  pruneRateBucketMap(authRateBuckets, 60_000, now);
  const prev = (authRateBuckets.get(key) || []).filter((ts) => now - ts < 60_000);
  if (prev.length >= 20) {
    const err = createError(tServer(resolveRequestLocale(req), 'authRateLimit'), 429);
    err.code = 'RATE_LIMIT_EXCEEDED';
    err.retryAfterSec = 30;
    throw err;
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

const GOOGLE_SECURETOKEN_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const firebaseCertsCache = {
  certs: null,
  expiresAt: 0,
  lastFetchedAt: 0,
};

function loadPublicFirebaseConfig() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw);
    const cfg = parsed && typeof parsed === 'object' ? { ...parsed } : {};
    if (!cfg.firestoreDatabaseId) {
      const envDbId = String(process.env.FIRESTORE_DATABASE_ID || '').trim();
      if (envDbId) cfg.firestoreDatabaseId = envDbId;
      else if (cfg.projectId === 'cs2-coach-4d3e0') {
        cfg.firestoreDatabaseId = 'ai-studio-cs2-066538ab-6b37-47ea-865d-08291baccb68';
      }
    }
    return cfg;
  } catch {
    return {};
  }
}

function decodeBase64UrlToBuffer(segment) {
  const normalized = String(segment || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

function parseMaxAgeFromCacheControl(headerVal) {
  const match = String(headerVal || '').match(/max-age\s*=\s*(\d+)/i);
  if (!match) return 3600;
  const sec = Number(match[1]);
  if (!Number.isFinite(sec)) return 3600;
  return Math.max(60, Math.min(21600, sec));
}

async function fetchGoogleSecureTokenCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && firebaseCertsCache.certs && now < firebaseCertsCache.expiresAt) {
    return firebaseCertsCache.certs;
  }
  if (forceRefresh && firebaseCertsCache.certs && now - firebaseCertsCache.lastFetchedAt < 30_000) {
    return firebaseCertsCache.certs;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) {
      if (firebaseCertsCache.certs) return firebaseCertsCache.certs;
      throw new Error(`HTTP ${resp.status}`);
    }
    const json = await resp.json();
    if (!json || typeof json !== 'object' || !Object.keys(json).length) {
      throw new Error('Empty Google X.509 certificate set');
    }
    const maxAgeSec = parseMaxAgeFromCacheControl(resp.headers.get('cache-control'));
    firebaseCertsCache.certs = json;
    firebaseCertsCache.lastFetchedAt = now;
    firebaseCertsCache.expiresAt = now + maxAgeSec * 1000;
    return json;
  } finally {
    clearTimeout(timer);
  }
}

async function verifyFirebaseIdToken(idToken, locale = 'fa', options = {}) {
  const rawToken = String(idToken || '').trim();
  if (!rawToken) {
    throw createError(tServer(locale, 'missingGoogleToken'), 400);
  }
  const parts = rawToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header;
  let payload;
  try {
    header = JSON.parse(decodeBase64UrlToBuffer(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64UrlToBuffer(payloadB64).toString('utf8'));
  } catch {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const projectId = String(options.projectIdOverride || loadPublicFirebaseConfig()?.projectId || '').trim();
  if (!projectId) {
    throw createError(tServer(locale, 'firebaseConfigMissing'), 503);
  }

  let certs = options.certsOverride || await fetchGoogleSecureTokenCerts(false).catch(() => null);
  let certPem = certs?.[header.kid];
  if (!certPem && !options.certsOverride) {
    certs = await fetchGoogleSecureTokenCerts(true).catch(() => null);
    certPem = certs?.[header.kid];
  }
  if (!certPem || typeof certPem !== 'string') {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  let sigValid = false;
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    sigValid = verifier.verify(certPem, decodeBase64UrlToBuffer(sigB64));
  } catch {
    sigValid = false;
  }
  if (!sigValid) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const nowSec = Number.isFinite(Number(options.nowSecOverride))
    ? Number(options.nowSecOverride)
    : Math.floor(Date.now() / 1000);
  const exp = Number(payload?.exp);
  const iat = Number(payload?.iat);
  const authTime = payload?.auth_time !== undefined ? Number(payload.auth_time) : iat;

  if (!Number.isFinite(exp) || exp <= nowSec) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }
  if (!Number.isFinite(iat) || iat > nowSec + 300) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }
  if (!Number.isFinite(authTime) || authTime > nowSec + 300) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (String(payload?.aud || '') !== projectId || String(payload?.iss || '') !== expectedIssuer) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const uid = String(payload?.sub || payload?.user_id || '').trim();
  if (!uid || uid.length < 6 || uid.length > 128 || !/^[a-zA-Z0-9_:-]+$/.test(uid)) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const email = String(payload?.email || '').trim().toLowerCase();
  if (!email || email.length < 5 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }
  if (payload?.email_verified !== true) {
    throw createError(tServer(locale, 'unverifiedGoogleEmail'), 403);
  }

  const rawName = String(payload?.name || email.split('@')[0] || 'CS2 Player')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const displayName = rawName.length >= 2 ? rawName.slice(0, 40) : 'CS2 Player';
  const rawAvatar = String(payload?.picture || '').trim();
  const avatarUrl = /^https:\/\/.+/.test(rawAvatar) && rawAvatar.length <= 512 ? rawAvatar : '';

  return {
    uid,
    email,
    emailVerified: true,
    displayName,
    avatarUrl,
    signInProvider: String(payload?.firebase?.sign_in_provider || 'google.com'),
    authTime,
    iat,
    exp,
    projectId,
  };
}

function signPlayerToken(playerId, { remember = false } = {}) {
  const now = Date.now();
  const ttl = remember ? PLAYER_REMEMBER_TTL_MS : PLAYER_TOKEN_TTL_MS;
  const payload = base64Url(
    JSON.stringify({
      authType: 'lobby',
      sub: String(playerId),
      rem: Boolean(remember),
      iat: now,
      exp: now + ttl,
    })
  );
  const sig = base64Url(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

function signFirebaseSessionToken(claims, { remember = false } = {}) {
  const now = Date.now();
  const ttl = remember ? PLAYER_REMEMBER_TTL_MS : PLAYER_TOKEN_TTL_MS;
  const payload = base64Url(
    JSON.stringify({
      authType: 'firebase',
      sub: String(claims?.uid || ''),
      uid: String(claims?.uid || ''),
      email: String(claims?.email || '').slice(0, 254),
      name: String(claims?.displayName || '').slice(0, 40),
      img: String(claims?.avatarUrl || '').slice(0, 512),
      rem: Boolean(remember),
      iat: now,
      exp: now + ttl,
    })
  );
  const sig = base64Url(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

function verifyPlayerTokenMeta(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  try {
    const expectedSig = base64Url(crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest());
    const a = Buffer.from(sigB64, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const raw = Buffer.from(payloadB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed?.sub || !parsed?.exp || Number(parsed.exp) <= Date.now()) return null;
    if (parsed.authType === 'firebase') {
      return {
        authType: 'firebase',
        uid: String(parsed.uid || parsed.sub),
        email: String(parsed.email || ''),
        displayName: String(parsed.name || ''),
        avatarUrl: String(parsed.img || ''),
        remember: Boolean(parsed.rem),
        iat: Number(parsed.iat || 0),
        exp: Number(parsed.exp),
      };
    }
    return {
      authType: 'lobby',
      playerId: String(parsed.sub),
      remember: Boolean(parsed.rem),
      iat: Number(parsed.iat || 0),
      exp: Number(parsed.exp),
    };
  } catch {
    return null;
  }
}

function verifyPlayerToken(token) {
  const meta = verifyPlayerTokenMeta(token);
  if (!meta) return null;
  return meta.authType === 'firebase' ? meta.uid : meta.playerId;
}

function sanitizePersonalSummaryPayload(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const games = Math.min(100000, Math.round(num(src.games)));
  const wins = Math.min(games, Math.round(num(src.wins)));
  const ties = Math.min(Math.max(0, games - wins), Math.round(num(src.ties)));
  const losses = src.losses != null ? Math.min(Math.max(0, games - wins), Math.round(num(src.losses))) : Math.max(0, games - wins - ties);
  const winRate = games > 0
    ? Math.min(100, Math.round((src.winRate != null ? num(src.winRate) : (wins / games) * 100)))
    : 0;
  const kills = Math.round(num(src.kills));
  const deaths = Math.round(num(src.deaths));
  const assists = Math.round(num(src.assists));
  const kd = src.kd != null
    ? Math.round(num(src.kd) * 100) / 100
    : Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;

  const topMaps = (Array.isArray(src.topMaps) ? src.topMaps : []).slice(0, 6).map((m) => {
    const mg = Math.min(100000, Math.round(num(m?.games)));
    const mw = Math.min(mg, Math.round(num(m?.wins)));
    return {
      mapName: clean(m?.mapName, 40),
      games: mg,
      wins: mw,
      winRate: mg > 0 ? Math.min(100, Math.round(m?.winRate != null ? num(m.winRate) : (mw / mg) * 100)) : 0,
      kd: Math.round(num(m?.kd) * 100) / 100,
      adrAvg: Math.round(num(m?.adrAvg) * 10) / 10,
    };
  }).filter((m) => m.mapName && m.games > 0);

  const recentForm = (Array.isArray(src.recentForm) ? src.recentForm : []).slice(0, 10).map((r) => {
    const resRaw = String(r?.result || '').trim().toUpperCase();
    const result = ['W', 'L', 'T'].includes(resRaw) ? resRaw : 'L';
    return {
      result,
      mapName: clean(r?.mapName, 40),
      scoreline: clean(r?.scoreline, 16),
      kd: Math.round(num(r?.kd) * 100) / 100,
      adr: Math.round(num(r?.adr) * 10) / 10,
      date: clean(r?.date, 24),
    };
  }).filter((r) => r.mapName || r.scoreline);

  const modesBreakdown = (Array.isArray(src.modesBreakdown) ? src.modesBreakdown : []).slice(0, 6).map((mb) => ({
    mode: clean(mb?.mode, 32),
    games: Math.min(100000, Math.round(num(mb?.games))),
    winRate: Math.min(100, Math.round(num(mb?.winRate))),
  })).filter((mb) => mb.mode && mb.games > 0);

  return {
    games,
    wins,
    losses,
    ties,
    winRate,
    kills,
    deaths,
    assists,
    kd,
    adrAvg: Math.round(num(src.adrAvg) * 10) / 10,
    hsPct: Math.min(100, Math.round(num(src.hsPct))),
    ef: Math.round(num(src.ef)),
    ud: Math.round(num(src.ud)),
    mvp: Math.round(num(src.mvp)),
    avgScore: Math.min(10, Math.round(num(src.avgScore) * 10) / 10),
    favoriteMap: clean(src.favoriteMap, 40),
    topMaps,
    recentForm,
    modesBreakdown,
  };
}

const GOAL_METRICS_CATALOG = {
  adr: { label: 'میانگین آسیب هر راند (ADR)', labelEn: 'Average Damage per Round (ADR)', unit: '', direction: 'higher', tol: 6 },
  kd: { label: 'نسبت K/D', labelEn: 'K/D Ratio', unit: '', direction: 'higher', tol: 0.12 },
  hs_pct: { label: 'درصد هدشات (HS%)', labelEn: 'Headshot Percentage (HS%)', unit: '%', direction: 'higher', tol: 5 },
  opening_win_pct: { label: 'درصد برد اپنینگ', labelEn: 'Opening Duel Win %', unit: '%', direction: 'higher', tol: 6 },
  untraded_death_pct: { label: 'درصد مرگ بدون ترید', labelEn: 'Untraded Death %', unit: '%', direction: 'lower', tol: 5 },
  early_death_pct: { label: 'مرگ زودهنگام زیر ۲۰ ثانیه (%)', labelEn: 'Early Death Under 20s (%)', unit: '%', direction: 'lower', tol: 5 },
  utility_damage_per_round: { label: 'دمیج یوتیلیتی هر راند', labelEn: 'Utility Damage per Round', unit: '', direction: 'higher', tol: 1.5 },
  friendly_blind_pct: { label: 'درصد فلش روی هم‌تیمی', labelEn: 'Friendly Blind %', unit: '%', direction: 'lower', tol: 5 },
  unused_utility_per_death: { label: 'نارنجکِ مانده هنگام مرگ', labelEn: 'Unused Utility per Death', unit: '', direction: 'lower', tol: 0.25 },
  clutch_win_pct: { label: 'درصد برد کلاچ', labelEn: 'Clutch Win %', unit: '%', direction: 'higher', tol: 8 },
  ef_per_game: { label: 'انمی فلش در بازی (EF)', labelEn: 'Enemies Flashed per Match (EF)', unit: '', direction: 'higher', tol: 1 },
  custom: { label: 'هدف سفارشی', labelEn: 'Custom Goal', unit: '', direction: 'higher', tol: 0 },
};

function getGoalMetricLabel(metricKey, locale = 'fa') {
  const meta = GOAL_METRICS_CATALOG[metricKey] || GOAL_METRICS_CATALOG.custom;
  return normalizeServerLocale(locale) === 'en' ? (meta.labelEn || meta.label) : meta.label;
}

function formatGoalValueForReason(val, unit = '') {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const rounded = Math.round(Number(val) * 100) / 100;
  const txt = Number.isInteger(rounded) ? String(rounded) : String(Number(rounded.toFixed(2)));
  return unit ? `${txt}${unit}` : txt;
}

function sanitizeGoalNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.max(-10000, Math.min(100000, n));
  return Math.round(clamped * 100) / 100;
}

function sanitizeNextMatchGoalPayload(raw, playerId = '', locale = 'fa') {
  if (!raw || typeof raw !== 'object') return null;
  const text = clean(raw.text || raw.title || '', 180);
  if (!text) return null;
  const rawMetric = String(raw.metricKey || raw.metric || 'custom').trim().toLowerCase();
  const metricKey = Object.prototype.hasOwnProperty.call(GOAL_METRICS_CATALOG, rawMetric) ? rawMetric : 'custom';
  const meta = GOAL_METRICS_CATALOG[metricKey];
  const source = ['group', 'personal', 'both'].includes(String(raw.source || '').trim())
    ? String(raw.source).trim()
    : 'group';
  const now = new Date().toISOString();
  const createdAt = clean(raw.createdAt, 40) || now;
  const updatedAt = clean(raw.updatedAt, 40) || now;
  const dateMatch = String(raw.date || createdAt).match(/^\d{4}-\d{2}-\d{2}/);
  const date = dateMatch ? dateMatch[0] : now.slice(0, 10);

  let evaluation = null;
  if (raw.evaluation && typeof raw.evaluation === 'object') {
    const evStatus = ['achieved', 'close', 'retry'].includes(String(raw.evaluation.status || ''))
      ? String(raw.evaluation.status)
      : '';
    if (evStatus) {
      evaluation = {
        status: evStatus,
        reason: clean(raw.evaluation.reason, 220),
        actualValue: sanitizeGoalNumber(raw.evaluation.actualValue),
        matchKey: clean(raw.evaluation.matchKey, 120),
        evaluatedAt: clean(raw.evaluation.evaluatedAt, 40) || now,
      };
    }
  }

  const normLocale = normalizeServerLocale(locale) || 'fa';
  return {
    id: clean(raw.id, 80) || `goal_${Date.now().toString(36)}`,
    playerId: clean(playerId || raw.playerId, 80),
    text,
    metricKey,
    metricLabel: metricKey !== 'custom'
      ? getGoalMetricLabel(metricKey, normLocale)
      : (clean(raw.metricLabel, 80) || getGoalMetricLabel(metricKey, normLocale)),
    unit: meta.unit,
    direction: meta.direction,
    baselineValue: sanitizeGoalNumber(raw.baselineValue),
    targetValue: sanitizeGoalNumber(raw.targetValue),
    source,
    baselineMatchCount: Math.max(0, Math.round(num(raw.baselineMatchCount))),
    baselineMatchKey: clean(raw.baselineMatchKey, 120),
    draftKey: clean(raw.draftKey, 120),
    planExcerpt: clean(raw.planExcerpt, 500),
    date,
    createdAt,
    updatedAt,
    evaluation,
  };
}

function extractGoalMetricValueForMatch({ metricKey, playerStatRow = null, playerCoachingMetrics = null, matchSource = 'group' }) {
  const mk = String(metricKey || 'custom').trim().toLowerCase();
  if (!mk || mk === 'custom') return { available: false, actualValue: null, reason: 'custom_metric' };

  const st = playerStatRow && typeof playerStatRow === 'object' ? playerStatRow : null;
  const pm = playerCoachingMetrics && typeof playerCoachingMetrics === 'object' ? playerCoachingMetrics : null;
  const agg = pm?.agg || null;

  const rowKills = st?.kills != null ? numOrNull(st.kills) : null;
  const rowDeaths = st?.deaths != null ? numOrNull(st.deaths) : null;
  const kills = rowKills !== null ? rowKills : numOrNull(agg?.kills);
  const deaths = rowDeaths !== null ? rowDeaths : numOrNull(agg?.deaths);

  if (mk === 'adr') {
    const adrRow = st?.adr != null ? numOrNull(st.adr) : null;
    const adrDemo = numOrNull(agg?.adr);
    const val = adrRow !== null && adrRow > 0 ? adrRow : (adrDemo !== null && adrDemo > 0 ? adrDemo : null);
    return val !== null
      ? { available: true, actualValue: Math.round(val * 10) / 10 }
      : { available: false, actualValue: null, reason: 'metric_missing' };
  }

  if (mk === 'kd') {
    if (deaths !== null && deaths > 0 && kills !== null && kills >= 0) {
      return { available: true, actualValue: Math.round((kills / deaths) * 100) / 100 };
    }
    if (deaths === 0 && kills !== null && kills > 0) {
      return { available: true, actualValue: Math.round(kills * 100) / 100 };
    }
    return { available: false, actualValue: null, reason: 'zero_denominator' };
  }

  if (mk === 'hs_pct') {
    if (kills === null || kills <= 0) {
      return { available: false, actualValue: null, reason: 'zero_kills_denominator' };
    }
    const hsRaw = st?.hsPct != null ? numOrNull(st.hsPct) : (st?.hs != null ? numOrNull(st.hs) : numOrNull(agg?.hs_percent));
    if (hsRaw === null || hsRaw < 0 || hsRaw > 100) {
      return { available: false, actualValue: null, reason: 'metric_missing' };
    }
    return { available: true, actualValue: Math.round(hsRaw * 10) / 10 };
  }

  if (mk === 'ef_per_game') {
    if (pm?.flashAudit && pm.utilityAudit?.utilityStatus !== 'unavailable' && pm.flashAudit.enemyBlinds != null) {
      return { available: true, actualValue: Math.round(Number(pm.flashAudit.enemyBlinds) * 10) / 10 };
    }
    const efRow = st?.ef != null ? numOrNull(st.ef) : null;
    if (efRow === null || efRow < 0) return { available: false, actualValue: null, reason: 'metric_missing' };
    if (matchSource === 'personal' && efRow === 0) {
      return { available: false, actualValue: null, reason: 'personal_non_demo_ef_unreliable' };
    }
    if ((kills === null || kills === 0) && (deaths === null || deaths === 0) && efRow === 0) {
      return { available: false, actualValue: null, reason: 'empty_stat_row' };
    }
    return { available: true, actualValue: Math.round(efRow * 10) / 10 };
  }

  // Remaining metrics require real demo insights
  if (!pm) {
    return { available: false, actualValue: null, reason: 'requires_demo' };
  }

  if (mk === 'opening_win_pct') {
    const ok = numOrNull(pm.openingDuels?.kills);
    const od = numOrNull(pm.openingDuels?.deaths);
    if (ok === null || od === null || ok + od <= 0 || pm.openingDuels?.winPct == null) {
      return { available: false, actualValue: null, reason: 'no_opening_duels' };
    }
    return { available: true, actualValue: Math.round(Number(pm.openingDuels.winPct) * 10) / 10 };
  }

  if (mk === 'untraded_death_pct') {
    const dTot = numOrNull(pm.trades?.deathsTotal);
    if (dTot === null || dTot <= 0 || pm.trades?.untradedDeathPct == null) {
      return { available: false, actualValue: null, reason: 'zero_deaths_denominator' };
    }
    return { available: true, actualValue: Math.round(Number(pm.trades.untradedDeathPct) * 10) / 10 };
  }

  if (mk === 'early_death_pct') {
    const tac = pm.tacticalMetrics;
    const dDemo = numOrNull(agg?.deaths);
    if (!tac || tac.status === 'unavailable' || dDemo === null || dDemo <= 0) {
      return { available: false, actualValue: null, reason: 'early_death_unavailable' };
    }
    if (tac.early_deaths_under_20s != null) {
      return { available: true, actualValue: Math.round((Number(tac.early_deaths_under_20s) / dDemo) * 100) };
    }
    if (tac.early_death_pct != null) {
      return { available: true, actualValue: Math.round(Number(tac.early_death_pct) * 10) / 10 };
    }
    return { available: false, actualValue: null, reason: 'early_death_unavailable' };
  }

  if (mk === 'utility_damage_per_round') {
    const rounds = numOrNull(agg?.rounds_played);
    const uDmg = numOrNull(agg?.utility_damage);
    if (pm.utilityAudit?.utilityStatus === 'unavailable' || rounds === null || rounds <= 0 || uDmg === null) {
      return { available: false, actualValue: null, reason: 'utility_unavailable' };
    }
    return { available: true, actualValue: Math.round((uDmg / rounds) * 100) / 100 };
  }

  if (mk === 'friendly_blind_pct') {
    const fa = pm.flashAudit;
    if (pm.utilityAudit?.utilityStatus === 'unavailable' || !fa) {
      return { available: false, actualValue: null, reason: 'utility_unavailable' };
    }
    const tot = (numOrNull(fa.enemyBlinds) || 0) + (numOrNull(fa.teamBlinds) || 0) + (numOrNull(fa.selfBlinds) || 0);
    if (tot <= 0 || fa.friendlyBlindPct == null) {
      return { available: false, actualValue: null, reason: 'no_blinds_recorded' };
    }
    return { available: true, actualValue: Math.round(Number(fa.friendlyBlindPct) * 10) / 10 };
  }

  if (mk === 'unused_utility_per_death') {
    const unused = pm.utilityAudit?.unusedOnDeath;
    if (!unused || unused.status === 'unavailable' || !unused.deaths_checked || unused.deaths_checked <= 0 || unused.total_unused_count == null) {
      return { available: false, actualValue: null, reason: 'unused_util_unavailable' };
    }
    return { available: true, actualValue: Math.round((Number(unused.total_unused_count) / Number(unused.deaths_checked)) * 100) / 100 };
  }

  if (mk === 'clutch_win_pct') {
    const clutches = pm.tacticalMetrics?.clutches;
    if (!pm.tacticalMetrics || pm.tacticalMetrics.status === 'unavailable' || !clutches || !clutches.attempts || clutches.attempts <= 0 || clutches.win_pct == null) {
      return { available: false, actualValue: null, reason: 'no_clutch_attempts' };
    }
    return { available: true, actualValue: Math.round(Number(clutches.win_pct) * 10) / 10 };
  }

  return { available: false, actualValue: null, reason: 'unsupported_metric' };
}

function evaluateSingleGoalAgainstMatch({
  goal,
  matchKey = '',
  mapLabel = '',
  playerStatRow = null,
  playerCoachingMetrics = null,
  matchSource = 'group',
  locale = 'fa',
}) {
  if (!goal || !goal.text) return { evaluated: false, skipReason: 'no_active_goal' };
  const mk = String(goal.metricKey || 'custom').trim().toLowerCase();
  if (mk === 'custom' || !Object.prototype.hasOwnProperty.call(GOAL_METRICS_CATALOG, mk)) {
    return { evaluated: false, skipReason: 'custom_metric' };
  }
  const cleanMatchKey = clean(matchKey, 120);
  if (cleanMatchKey && goal.baselineMatchKey && String(goal.baselineMatchKey) === cleanMatchKey) {
    return { evaluated: false, skipReason: 'same_as_baseline_match' };
  }
  if (cleanMatchKey && goal.evaluation?.matchKey && String(goal.evaluation.matchKey) === cleanMatchKey) {
    return { evaluated: false, skipReason: 'already_evaluated_match' };
  }

  const target = sanitizeGoalNumber(goal.targetValue);
  const baseline = sanitizeGoalNumber(goal.baselineValue);
  if (target === null && baseline === null) {
    return { evaluated: false, skipReason: 'missing_reference_value' };
  }

  const extracted = extractGoalMetricValueForMatch({
    metricKey: mk,
    playerStatRow,
    playerCoachingMetrics,
    matchSource,
  });
  if (!extracted.available || extracted.actualValue === null || !Number.isFinite(Number(extracted.actualValue))) {
    return { evaluated: false, skipReason: extracted.reason || 'metric_unavailable' };
  }

  const actual = Math.round(Number(extracted.actualValue) * 100) / 100;
  const meta = GOAL_METRICS_CATALOG[mk];
  const tol = Number(meta.tol || 0);
  const isHigherBetter = meta.direction !== 'lower';
  let status = 'retry';

  if (target !== null) {
    if (isHigherBetter) {
      if (actual >= target) status = 'achieved';
      else if (actual >= target - tol || (baseline !== null && target > baseline && actual > baseline && (actual - baseline) / (target - baseline) >= 0.65)) status = 'close';
      else status = 'retry';
    } else {
      if (actual <= target) status = 'achieved';
      else if (actual <= target + tol || (baseline !== null && target < baseline && actual < baseline && (baseline - actual) / (baseline - target) >= 0.65)) status = 'close';
      else status = 'retry';
    }
  } else {
    if (isHigherBetter) {
      if (actual > baseline) status = 'achieved';
      else if (actual >= baseline - tol * 0.5) status = 'close';
      else status = 'retry';
    } else {
      if (actual < baseline) status = 'achieved';
      else if (actual <= baseline + tol * 0.5) status = 'close';
      else status = 'retry';
    }
  }

  const cleanMap = clean(mapLabel, 40);
  const isEn = normalizeServerLocale(locale) === 'en';
  const actualTxt = formatGoalValueForReason(actual, meta.unit);
  const targetTxt = target !== null ? formatGoalValueForReason(target, meta.unit) : '';
  const baseTxt = baseline !== null ? formatGoalValueForReason(baseline, meta.unit) : '';

  let reason = '';
  if (isEn) {
    const ctxEn = cleanMap ? `On ${cleanMap}` : 'In your latest match';
    if (status === 'achieved') {
      reason = target !== null
        ? `${ctxEn}, you hit ${actualTxt} and achieved your target (${targetTxt}).`
        : `${ctxEn}, you reached ${actualTxt} and improved over your baseline (${baseTxt}).`;
    } else if (status === 'close') {
      reason = target !== null
        ? `${ctxEn}, you recorded ${actualTxt}, very close to your target (${targetTxt}).`
        : `${ctxEn}, you recorded ${actualTxt}, very close to your baseline (${baseTxt}).`;
    } else {
      reason = target !== null
        ? `${ctxEn}, you recorded ${actualTxt} (target: ${targetTxt}).`
        : `${ctxEn}, you recorded ${actualTxt} (previous baseline: ${baseTxt}).`;
    }
  } else {
    const ctxPrefix = cleanMap ? `در بازی ${cleanMap}` : 'در بازی جدید';
    if (status === 'achieved') {
      reason = target !== null
        ? `${ctxPrefix} به ${actualTxt} رسیدید و به هدف (${targetTxt}) دست یافتید.`
        : `${ctxPrefix} مقدار به ${actualTxt} رسید و نسبت به مبنای قبلی (${baseTxt}) بهبود یافت.`;
    } else if (status === 'close') {
      reason = target !== null
        ? `${ctxPrefix} مقدار ${actualTxt} ثبت شد که بسیار نزدیک به هدف ${targetTxt} بود.`
        : `${ctxPrefix} مقدار ${actualTxt} ثبت شد که بسیار نزدیک به مبنای ${baseTxt} بود.`;
    } else {
      reason = target !== null
        ? `${ctxPrefix} مقدار ${actualTxt} ثبت شد (هدف تعیین‌شده: ${targetTxt}).`
        : `${ctxPrefix} مقدار ${actualTxt} ثبت شد (مبنای قبلی: ${baseTxt}).`;
    }
  }

  return {
    evaluated: true,
    evaluation: {
      status,
      reason: clean(reason, 220),
      actualValue: actual,
      matchKey: cleanMatchKey,
      evaluatedAt: new Date().toISOString(),
    },
  };
}

function isSyntheticPublicUserId(id) {
  return String(id || '').trim().toLowerCase().startsWith('fb_');
}

function normalizeLinkedEmail(raw) {
  const email = String(raw ?? '').trim().toLowerCase();
  if (!email || email.length > 254) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  return email;
}

function canonicalInviteCode(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32);
}

function hashInviteCode(code) {
  const canon = canonicalInviteCode(code);
  if (!canon) return '';
  return crypto.createHash('sha256').update(`cs2-lobby-invite-v1:${canon}`).digest('hex');
}

function generateLobbyInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(16);
  const chars = [];
  for (let i = 0; i < 16; i++) {
    chars.push(alphabet[bytes[i] % alphabet.length]);
  }
  return `CS2L-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

function safeEqualHexDigest(hexA, hexB) {
  const a = String(hexA || '').trim().toLowerCase();
  const b = String(hexB || '').trim().toLowerCase();
  if (!a || !b || a.length !== b.length || a.length % 2 !== 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function isInviteActive(acc, nowMs = Date.now()) {
  const hash = String(acc?.inviteTokenHash || '').trim();
  const expRaw = String(acc?.inviteExpiresAt || '').trim();
  if (!hash || !expRaw) return false;
  const expMs = Date.parse(expRaw);
  return Number.isFinite(expMs) && expMs > nowMs;
}

function buildAdminLobbyLinksView(players, accounts) {
  const nowMs = Date.now();
  const accMap = new Map();
  (Array.isArray(accounts) ? accounts : []).forEach((acc) => {
    const pid = String(acc?.playerId || '').trim();
    if (!pid || isSyntheticPublicUserId(pid)) return;
    accMap.set(pid, acc);
  });
  return (Array.isArray(players) ? players : [])
    .filter((p) => p && !isSyntheticPublicUserId(p.id))
    .map((p) => {
      const pid = String(p.id);
      const acc = accMap.get(pid) || null;
      const hasAccount = Boolean(acc?.username && acc?.passwordHash);
      const linkedEmail = normalizeLinkedEmail(acc?.linkedEmail || '');
      const hasActiveInvite = isInviteActive(acc, nowMs);
      return {
        playerId: pid,
        name: clean(p.name, 60),
        teamId: String(p.teamId || ''),
        username: hasAccount ? normalizeUsername(acc.username) : '',
        hasAccount,
        linkedEmail,
        linkedAt: linkedEmail ? String(acc?.linkedAt || '') : '',
        hasActiveInvite,
        inviteExpiresAt: hasActiveInvite ? String(acc?.inviteExpiresAt || '') : '',
      };
    });
}

function sanitizePlayersWithAccounts(rawPlayers, rawAccounts, rawPersonalSummaries = [], rawPlayerGoals = []) {
  const accMap = new Map();
  (Array.isArray(rawAccounts) ? rawAccounts : []).forEach((acc) => {
    const pid = String(acc?.playerId || '');
    if (!pid || isSyntheticPublicUserId(pid)) return;
    const username = normalizeUsername(acc?.username);
    const hasHash = Boolean(acc?.passwordHash);
    if (pid && username && hasHash) {
      accMap.set(pid, {
        username,
        hasAccount: true,
        hasLinkedEmail: Boolean(normalizeLinkedEmail(acc?.linkedEmail || '')),
      });
    }
  });
  const summaryMap = new Map();
  (Array.isArray(rawPersonalSummaries) ? rawPersonalSummaries : []).forEach((row) => {
    const pid = String(row?.playerId || '');
    const enabled = row?.enabled === true || String(row?.enabled || '').toLowerCase() === 'true';
    if (!pid || !enabled || isSyntheticPublicUserId(pid)) return;
    const rawObj = row?.summary && typeof row.summary === 'object'
      ? row.summary
      : safeJson(row?.summaryJson, null);
    if (!rawObj || typeof rawObj !== 'object') return;
    summaryMap.set(pid, {
      enabled: true,
      updatedAt: String(row?.updatedAt || ''),
      summary: sanitizePersonalSummaryPayload(rawObj),
    });
  });
  const goalMap = new Map();
  (Array.isArray(rawPlayerGoals) ? rawPlayerGoals : []).forEach((row) => {
    const pid = String(row?.playerId || '');
    if (!pid || isSyntheticPublicUserId(pid)) return;
    const rawGoal = row?.goal && typeof row.goal === 'object'
      ? row.goal
      : safeJson(row?.goalJson, null);
    const sanitized = sanitizeNextMatchGoalPayload(rawGoal, pid);
    if (sanitized) {
      goalMap.set(pid, sanitized);
    }
  });
  return (Array.isArray(rawPlayers) ? rawPlayers : [])
    .filter((p) => p && !isSyntheticPublicUserId(p.id))
    .map((p) => {
      const pid = String(p.id);
      const info = accMap.get(pid);
      return {
        ...p,
        username: info?.username || '',
        hasAccount: Boolean(info?.hasAccount),
        hasLinkedEmail: Boolean(info?.hasLinkedEmail),
        personalSummary: summaryMap.get(pid) || null,
        nextMatchGoal: goalMap.get(pid) || null,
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
  if (demoDriveJsonCache.size >= 24) {
    const oldestKey = demoDriveJsonCache.keys().next().value;
    if (oldestKey) demoDriveJsonCache.delete(oldestKey);
  }
  demoDriveJsonCache.set(String(fileId), { data: parsed, at: Date.now() });
  return parsed;
}

function isValidDriveFileId(fileId) {
  return typeof fileId === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(fileId.trim());
}

async function downloadPersonalDriveJsonFile(personalToken, fileId, requestCacheMap = null) {
  const safeToken = typeof personalToken === 'string' ? personalToken.trim() : '';
  const safeId = isValidDriveFileId(fileId) ? fileId.trim() : '';
  if (!safeToken || !safeId) return null;

  if (requestCacheMap && requestCacheMap.has(safeId)) {
    return requestCacheMap.get(safeId);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(safeId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${safeToken}` },
        signal: controller.signal,
      }
    );
    if (res.status === 401 || res.status === 403) {
      throw createError('نشست گوگل درایو شخصی منقضی شده یا مجوز فایل کافی نیست؛ لطفاً دوباره به گوگل درایو متصل شوید.', res.status);
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw createError(`خطا در خواندن فایل دمو از درایو شخصی: ${errText || res.status}`, res.status);
    }
    const parsed = await res.json();
    if (requestCacheMap) requestCacheMap.set(safeId, parsed);
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

async function listDriveDemoArchives(token, sheetDemoArchives = []) {
  const fromSheet = (Array.isArray(sheetDemoArchives) ? sheetDemoArchives : []).map((row) => {
    const mName = String(row.matchFileName || '');
    const rName = String(row.rawFileName || '');
    return {
      id: String(row.id || ''),
      folderName: String(row.folderName || ''),
      folderId: String(row.folderId || ''),
      matchFileId: String(row.matchFileId || ''),
      matchFileName: mName,
      rawFileId: String(row.rawFileId || ''),
      rawFileName: rName,
      reportFileId: String(row.reportFileId || ''),
      siteMatchId: String(row.siteMatchId || ''),
      mapName: String(row.mapName || ''),
      scoreSummary: String(row.scoreSummary || ''),
      createdAt: String(row.createdAt || ''),
      hasOverview: mName.endsWith('.overview.json'),
      hasDeep: rName.endsWith('.deep.json'),
      contractFormat: mName.endsWith('.overview.json') ? 'cs2-ai-v1' : (mName.endsWith('.match.json') ? 'legacy-dossier' : ''),
    };
  });

  if (!token) {
    return fromSheet;
  }

  if (driveDemoIndexCache.items && Date.now() - driveDemoIndexCache.at < 5 * 60_000) {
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
      const overviewFile = files.find((x) => String(x.name || '').endsWith('.overview.json'));
      const deepFile = files.find((x) => String(x.name || '').endsWith('.deep.json'));
      const legacyMatchFile = files.find((x) => String(x.name || '').endsWith('.match.json'));
      const legacyRawFile = files.find((x) => String(x.name || '').endsWith('.raw.json'));
      const matchFile = overviewFile || legacyMatchFile;
      const rawFile = deepFile || legacyRawFile;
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
          hasOverview: Boolean(overviewFile),
          hasDeep: Boolean(deepFile),
          contractFormat: overviewFile ? 'cs2-ai-v1' : (legacyMatchFile ? 'legacy-dossier' : ''),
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

function demoJobMatchesOwner(job, ownerKey = 'admin') {
  const jobOwner = String(job?.ownerKey || 'admin');
  return jobOwner === String(ownerKey || 'admin');
}

function assertDemoJobAccess(job, auth) {
  if (!job) return;
  if (auth?.role === 'admin' && (!job.ownerKey || job.ownerKey === 'admin')) {
    return;
  }
  if (auth?.ownerKey && String(job.ownerKey || 'admin') === String(auth.ownerKey)) {
    return;
  }
  throw createError('شما دسترسی به این پروندهٔ دمو ندارید.', 403);
}

async function persistDemoJobMeta(job) {
  if (!job?.dir || !job?.id) return;
  const metaPath = path.join(job.dir, 'job.json');
  const tmpPath = `${metaPath}.tmp`;
  const snapshot = {
    id: job.id,
    ownerKey: job.ownerKey || 'admin',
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
    overviewPath: job.overviewPath || job.matchPath || '',
    deepPath: job.deepPath || job.rawPath || '',
    matchPath: job.matchPath || job.overviewPath || '',
    rawPath: job.rawPath || job.deepPath || '',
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
      const primaryPath = rawMeta.overviewPath || rawMeta.matchPath || '';
      const secondaryPath = rawMeta.deepPath || rawMeta.rawPath || '';
      const reportPath = rawMeta.reportPath || '';
      if (
        !primaryPath ||
        !secondaryPath ||
        !reportPath ||
        !isPathInsideDir(primaryPath, jobDir) ||
        !isPathInsideDir(secondaryPath, jobDir) ||
        !isPathInsideDir(reportPath, jobDir)
      ) {
        return null;
      }
      if (!fs.existsSync(primaryPath) || !fs.existsSync(secondaryPath) || !fs.existsSync(reportPath)) {
        return null;
      }
      rawMeta.matchPath = rawMeta.matchPath || primaryPath;
      rawMeta.rawPath = rawMeta.rawPath || secondaryPath;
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
      ownerKey: rawMeta.ownerKey || 'admin',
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

async function findLatestReadyDemoJob(ownerKey = 'admin') {
  let latest = null;
  for (const job of demoJobs.values()) {
    if ((job?.status === 'ready' || job?.status === 'processing') && !job.aborted && demoJobMatchesOwner(job, ownerKey)) {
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
      if (restored?.status === 'ready' && restored.preview && demoJobMatchesOwner(restored, ownerKey)) {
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
        reject(createError('پردازش دمو لغو شد.', 499));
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

const demoProcessingQueue = [];
let activeDemoPipelines = 0;

function inspectDemoMagicHeader(buf, isCompressed, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return {
      ok: false,
      code: 'INVALID_DEMO_HEADER',
      error: isEn ? 'Demo file header is empty or unreadable.' : 'هدر فایل دمو خالی یا غیرقابل خواندن است.',
    };
  }
  if (isCompressed) {
    if (buf.length < 4) {
      return {
        ok: false,
        code: 'INVALID_DEMO_HEADER',
        error: isEn ? 'Compressed archive is too short to be a valid .bz2 demo.' : 'حجم فایل فشرده برای یک آرشیو معتبر .bz2 بیش از حد کم است.',
      };
    }
    const validBz2 = buf[0] === 0x42 && buf[1] === 0x5a && buf[2] === 0x68 && buf[3] >= 0x31 && buf[3] <= 0x39;
    if (!validBz2) {
      return {
        ok: false,
        code: 'INVALID_DEMO_HEADER',
        error: isEn ? 'Invalid .bz2 archive header (expected BZh1–BZh9).' : 'فایل آپلودشده یک آرشیو معتبر bzip2 (.bz2) نیست.',
      };
    }
    return { ok: true, format: `BZh${String.fromCharCode(buf[3])}` };
  }
  if (buf.length < 8) {
    return {
      ok: false,
      code: 'INVALID_DEMO_HEADER',
      error: isEn ? 'Demo file is too short to contain a valid CS2/CS:GO header.' : 'فایل دمو بیش از حد کوتاه است و هدر معتبر ندارد.',
    };
  }
  const sig = buf.subarray(0, 7).toString('ascii');
  if (buf[7] === 0x00 && (sig === 'PBDEMS2' || sig === 'HL2DEMO')) {
    return { ok: true, format: sig };
  }
  return {
    ok: false,
    code: 'INVALID_DEMO_HEADER',
    error: isEn
      ? 'Invalid demo file header. Only genuine CS2 (PBDEMS2) or CS:GO (HL2DEMO) demos are accepted.'
      : 'هدر فایل دمو نامعتبر است. فقط فایل‌های واقعی دمو CS2 (PBDEMS2) یا CS:GO (HL2DEMO) مجاز هستند.',
  };
}

function checkBz2ExpansionRatio(compressedBytes, decompressedBytes, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const cBytes = Math.max(0, Number(compressedBytes) || 0);
  const dBytes = Math.max(0, Number(decompressedBytes) || 0);
  if (dBytes > DEMO_MAX_DECOMPRESSED_BYTES) {
    const err = createError(
      isEn ? 'Decompressed demo exceeds the 1 GB safety limit.' : 'حجم فایل دمو پس از باز شدن از سقف امنیتی ۱ گیگابایت بیشتر است.',
      422
    );
    err.code = 'DEMO_BZ2_BOMB_DETECTED';
    throw err;
  }
  if (cBytes > 0 && cBytes < MIN_BZ2_RATIO_CHECK_BYTES && dBytes > MAX_TINY_BZ2_DECOMPRESSED_BYTES) {
    const err = createError(
      isEn ? 'Rejected suspicious .bz2 expansion ratio (bomb protection).' : 'نسبت بازشدن فایل .bz2 غیرمجاز و مشکوک تشخیص داده شد.',
      422
    );
    err.code = 'DEMO_BZ2_BOMB_DETECTED';
    throw err;
  }
  if (cBytes >= MIN_BZ2_RATIO_CHECK_BYTES && dBytes / cBytes > DEMO_MAX_BZ2_RATIO) {
    const err = createError(
      isEn ? 'Rejected .bz2 file exceeding maximum safe compression ratio.' : 'نسبت فشرده‌سازی فایل .bz2 از سقف امنیتی مجاز فراتر رفت.',
      422
    );
    err.code = 'DEMO_BZ2_BOMB_DETECTED';
    throw err;
  }
  return { ok: true, ratio: cBytes > 0 ? Number((dBytes / cBytes).toFixed(2)) : 1 };
}

async function validateDemoFileHeaderOnDisk(filePath, isCompressed, locale = 'fa') {
  let fh = null;
  try {
    fh = await fs.promises.open(filePath, 'r');
    const hdr = Buffer.alloc(16);
    const { bytesRead } = await fh.read(hdr, 0, 16, 0);
    const check = inspectDemoMagicHeader(hdr.subarray(0, bytesRead), isCompressed, locale);
    if (!check.ok) {
      const err = createError(check.error, 422);
      err.code = check.code;
      throw err;
    }
    return check;
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

function getDemoQueueStats() {
  return {
    active: activeDemoPipelines,
    queued: demoProcessingQueue.length,
    maxConcurrent: DEMO_MAX_CONCURRENT_JOBS,
    maxQueued: DEMO_MAX_QUEUED_JOBS,
  };
}

function updateQueuedJobPositions() {
  demoProcessingQueue.forEach((entry, idx) => {
    const j = entry.job;
    if (!j || j.aborted || j.status !== 'queued') return;
    j.queuePosition = idx + 1;
    const isEn = normalizeServerLocale(entry.locale) === 'en';
    updateJobProgress(j, {
      stage: j.isCompressed ? 'decompressing' : 'decoding',
      stagePct: 0,
      detail: isEn
        ? `Queued for processing (#${j.queuePosition} in queue)...`
        : `در صف پردازش دمو (نوبت ${j.queuePosition})...`,
    });
  });
}

function removeJobFromDemoQueue(jobId) {
  const idx = demoProcessingQueue.findIndex((e) => e.job?.id === jobId);
  if (idx >= 0) {
    demoProcessingQueue.splice(idx, 1);
    updateQueuedJobPositions();
    return true;
  }
  return false;
}

function drainDemoProcessingQueue() {
  while (activeDemoPipelines < DEMO_MAX_CONCURRENT_JOBS && demoProcessingQueue.length > 0) {
    const next = demoProcessingQueue.shift();
    if (!next || !next.job || next.job.aborted) continue;
    const j = next.job;
    j.queuePosition = 0;
    j.status = 'processing';
    activeDemoPipelines += 1;
    const isEn = normalizeServerLocale(next.locale) === 'en';
    updateJobProgress(j, {
      stage: j.isCompressed ? 'decompressing' : 'decoding',
      stagePct: 0,
      detail: j.isCompressed
        ? (isEn ? 'Extracting .dem from .bz2 archive...' : 'شروع استخراج فایل .dem از آرشیو .bz2...')
        : (isEn ? 'Decoding CS2 demo file...' : 'شروع دیکدینگ فایل دمو توسط پردازشگر...'),
    });
    void persistDemoJobMeta(j).catch(() => {});
    Promise.resolve()
      .then(() => processDemoJobInBackground(j))
      .finally(() => {
        activeDemoPipelines = Math.max(0, activeDemoPipelines - 1);
        drainDemoProcessingQueue();
      });
  }
  updateQueuedJobPositions();
}

function enqueueDemoProcessingJob(job, { locale = 'fa' } = {}) {
  const isEn = normalizeServerLocale(locale) === 'en';
  if (activeDemoPipelines >= DEMO_MAX_CONCURRENT_JOBS && demoProcessingQueue.length >= DEMO_MAX_QUEUED_JOBS) {
    const err = createError(
      isEn
        ? 'Demo processing queue is currently full. Please try again in a few minutes.'
        : 'صف پردازش دمو در حال حاضر پر است. لطفاً چند دقیقه دیگر دوباره تلاش کنید.',
      503
    );
    err.code = 'DEMO_QUEUE_FULL';
    err.retryAfterSec = 30;
    throw err;
  }
  job.status = 'queued';
  job.queuePosition = demoProcessingQueue.length + 1;
  demoProcessingQueue.push({ job, locale });
  drainDemoProcessingQueue();
  return {
    queued: job.status === 'queued',
    queuePosition: job.queuePosition || 0,
    queue: getDemoQueueStats(),
  };
}

function refundDemoJobQuotaOnce(job) {
  const qm = job?.quotaMeta;
  if (!qm || qm.adminBypass || qm.refunded) return false;
  qm.refunded = true;
  return refundUserQuota({ uid: qm.uid, kind: qm.kind || 'demoParses', dateUtc: qm.dateUtc || '' });
}

async function processDemoJobInBackground(job) {
  try {
    try {
      await validateDemoFileHeaderOnDisk(job.uploadPath, job.isCompressed, job.locale || 'fa');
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
    const overviewName = files.find((f) => f.endsWith('.overview.json'));
    const deepName = files.find((f) => f.endsWith('.deep.json'));
    const legacyMatchName = files.find((f) => f.endsWith('.match.json'));
    const legacyRawName = files.find((f) => f.endsWith('.raw.json'));
    const primaryName = overviewName || legacyMatchName;
    const secondaryName = deepName || legacyRawName;
    const reportName = files.find((f) => f === 'extraction-report.json');

    if (!primaryName || !secondaryName || !reportName) {
      throw createError('خروجی‌های استاندارد برنامه demo-extractor (.overview.json / .deep.json) تولید نشدند.', 500);
    }

    const matchPath = path.join(job.outDir, primaryName);
    const rawPath = path.join(job.outDir, secondaryName);
    const reportPath = path.join(job.outDir, reportName);

    const [matchStat, rawStat, primaryDoc, secondaryDoc, report, appData] = await Promise.all([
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

    const isAiPair = primaryDoc?.contract === 'cs2-ai-overview' || secondaryDoc?.contract === 'cs2-ai-deep';
    if (isAiPair) {
      const pairCheck = verifyAiPairConsistency(primaryDoc, secondaryDoc);
      if (!pairCheck.ok) {
        throw createError(`تطابق فایل‌های overview و deep برقرار نیست: ${pairCheck.error}`, 422);
      }
    }

    const preview = buildMatchPreviewFromExtraction({
      jobId: job.id,
      overview: isAiPair ? primaryDoc : null,
      deep: isAiPair ? secondaryDoc : null,
      dossier: !isAiPair ? primaryDoc : null,
      raw: !isAiPair ? secondaryDoc : null,
      report,
      sourceFileName: job.sourceFileName,
      sitePlayers: appData.players || [],
      matchFileSizeBytes: matchStat?.size || 0,
      rawFileSizeBytes: rawStat?.size || 0,
    });

    job.overviewPath = overviewName ? matchPath : '';
    job.deepPath = deepName ? rawPath : '';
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
    if (err?.code === 'INVALID_DEMO_HEADER' || err?.code === 'DEMO_BZ2_BOMB_DETECTED') {
      refundDemoJobQuotaOnce(job);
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

const DEMO_URL_IDLE_TIMEOUT_MS = 120_000;
const DEMO_URL_TOTAL_TIMEOUT_MS = 15 * 60_000;
const DEMO_URL_MAX_REDIRECTS = 3;

function isPrivateOrReservedIpv4(ip) {
  const parts = String(ip || '').split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateOrReservedIp(ip) {
  const raw = String(ip || '').trim().toLowerCase();
  const v = net.isIP(raw);
  if (!v) return true;
  if (v === 4) return isPrivateOrReservedIpv4(raw);
  if (raw === '::' || raw === '::1') return true;
  if (raw.startsWith('::ffff:')) {
    const mapped = raw.slice(7);
    if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
  }
  if (raw.startsWith('fc') || raw.startsWith('fd')) return true; // Unique local
  if (/^fe[89ab][0-9a-f]:/.test(raw) || raw.startsWith('fe80:')) return true; // Link-local
  if (raw.startsWith('ff')) return true; // Multicast
  return false;
}

function isAllowedDemoRemoteHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host || net.isIP(host)) return false;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  const extraHosts = String(process.env.DEMO_ALLOWED_URL_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (extraHosts.includes(host)) return true;
  return (
    /^replay[a-z0-9-]*\.valve\.net$/.test(host) ||
    /^[a-z0-9-]+\.valve\.net$/.test(host)
  );
}

async function validateDemoDownloadUrl(rawUrl, { skipDnsLookup = false } = {}) {
  const input = String(rawUrl || '').trim();
  if (!input || input.length > 2048) {
    throw createError('لینک فایل دمو معتبر نیست.', 400);
  }
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw createError('فرمت لینک دمو نامعتبر است؛ لطفاً لینک کامل http یا https را وارد کنید.', 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw createError('فقط لینک‌های با پروتکل http یا https مجاز هستند.', 400);
  }
  if (parsed.username || parsed.password) {
    throw createError('لینک دمو نباید شامل نام کاربری یا رمز عبور باشد.', 400);
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw createError('پورت لینک دمو مجاز نیست.', 400);
  }
  if (!isAllowedDemoRemoteHost(parsed.hostname)) {
    throw createError('فقط لینک‌های دانلود دمو استیم (سرورهای replay*.valve.net) پشتیبانی می‌شوند.', 400);
  }
  const { isCompressed, safeDemFileName, uploadFileName } = sanitizeDemoUploadName(parsed.pathname || '');
  if (!skipDnsLookup) {
    let records;
    try {
      records = await dns.promises.lookup(parsed.hostname, { all: true });
    } catch {
      throw createError('آدرس سرور دانلود دمو قابل شناسایی نیست؛ لطفاً لینک را بررسی کنید.', 400);
    }
    if (!Array.isArray(records) || !records.length) {
      throw createError('آدرس شبکه سرور دانلود دمو یافت نشد.', 400);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec?.address)) {
        throw createError('دسترسی به آدرس شبکه غیرمجاز مسدود شد.', 400);
      }
    }
  }
  return {
    url: parsed.toString(),
    isCompressed,
    safeDemFileName,
    uploadFileName,
  };
}

async function fetchDemoUrlFollowingSafeRedirects(initialUrl, signal) {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= DEMO_URL_MAX_REDIRECTS; hop++) {
    await validateDemoDownloadUrl(currentUrl);
    const res = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': 'Valve/Steam HTTP Client 1.0 (730)',
        Accept: 'application/octet-stream, application/x-bzip2, */*',
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      try { await res.body?.cancel(); } catch {}
      if (!loc || hop >= DEMO_URL_MAX_REDIRECTS) {
        throw createError('تغییر مسیر بیش از حد یا نامعتبر هنگام دانلود دمو از استیم.', 502);
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    return res;
  }
  throw createError('دریافت فایل دمو از لینک استیم ناموفق بود.', 502);
}

async function downloadAndProcessDemoFromUrl(job, initialUrl) {
  const controller = new AbortController();
  job.downloadAbortController = controller;
  let totalTimer = null;
  let idleTimer = null;
  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(createError('زمان انتظار برای دریافت داده از سرور استیم به پایان رسید.', 504)), DEMO_URL_IDLE_TIMEOUT_MS);
  };
  totalTimer = setTimeout(() => controller.abort(createError('دانلود فایل دمو بیش از حد مجاز طول کشید.', 504)), DEMO_URL_TOTAL_TIMEOUT_MS);
  resetIdleTimer();

  try {
    updateJobProgress(job, {
      stage: 'uploading',
      stagePct: 2,
      detail: 'در حال برقراری ارتباط با سرور دانلود استیم...',
    });
    await persistDemoJobMeta(job);

    const res = await fetchDemoUrlFollowingSafeRedirects(initialUrl, controller.signal);
    if (!res.ok) {
      try { await res.body?.cancel(); } catch {}
      if (res.status === 404 || res.status === 410) {
        throw createError('فایل دمو در این لینک استیم یافت نشد یا منقضی شده است (لینک‌های استیم معمولاً حدود ۲ هفته فعال می‌مانند).', 404);
      }
      throw createError(`سرور استیم نتوانست فایل دمو را ارسال کند (کد ${res.status}).`, 502);
    }
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html') || contentType.includes('application/json') || contentType.includes('text/xml')) {
      try { await res.body?.cancel(); } catch {}
      throw createError('لینک واردشده به جای فایل دمو یک صفحه متنی برگرداند؛ احتمالاً دمو در استیم منقضی شده است.', 422);
    }

    const contentLengthHeader = Number(res.headers.get('content-length') || 0);
    const totalBytes = Number.isFinite(contentLengthHeader) && contentLengthHeader > 0 ? contentLengthHeader : 0;
    if (totalBytes > DEMO_MAX_BYTES) {
      try { await res.body?.cancel(); } catch {}
      throw createError('حجم فایل دمو بیشتر از سقف مجاز ۶۰۰ مگابایت است.', 413);
    }
    if (totalBytes > 0) {
      job.fileSize = totalBytes;
    }

    if (!res.body) {
      throw createError('پاسخ دریافتی از سرور استیم بدون بدنهٔ فایل بود.', 502);
    }

    const nodeStream = Readable.fromWeb(res.body);
    const writeStream = fs.createWriteStream(job.uploadPath);
    let downloadedBytes = 0;
    let headerChecked = false;
    let headerChunks = [];
    let lastProgressAt = 0;

    await new Promise((resolve, reject) => {
      let done = false;
      const fail = (err) => {
        if (done) return;
        done = true;
        try { nodeStream.destroy(); } catch {}
        try { writeStream.destroy(); } catch {}
        reject(err);
      };

      writeStream.on('error', (err) => fail(createError(`خطا در ذخیره موقت فایل دمو: ${err.message}`, 500)));
      writeStream.on('finish', () => {
        if (done) return;
        done = true;
        resolve();
      });

      nodeStream.on('error', (err) => {
        if (job.aborted) return fail(createError('دریافت فایل دمو لغو شد.', 499));
        const reason = controller.signal.reason;
        fail(reason instanceof Error ? reason : createError(`خطا در دانلود فایل از استیم: ${err?.message || 'ارتباط قطع شد'}`, 502));
      });

      nodeStream.on('data', (chunk) => {
        resetIdleTimer();
        if (job.aborted) {
          fail(createError('دریافت فایل دمو لغو شد.', 499));
          return;
        }
        downloadedBytes += chunk.length;
        if (downloadedBytes > DEMO_MAX_BYTES) {
          fail(createError('حجم فایل دریافتی از حد مجاز ۶۰۰ مگابایت بیشتر شد.', 413));
          return;
        }

        if (!headerChecked) {
          headerChunks.push(chunk);
          const merged = Buffer.concat(headerChunks);
          if (merged.length >= 8) {
            headerChecked = true;
            headerChunks = [];
            const hdrCheck = inspectDemoMagicHeader(merged, job.isCompressed, job.locale || 'fa');
            if (!hdrCheck.ok) {
              const hdrErr = createError(hdrCheck.error, 422);
              hdrErr.code = hdrCheck.code;
              fail(hdrErr);
              return;
            }
          }
        }

        if (!writeStream.write(chunk)) {
          nodeStream.pause();
          writeStream.once('drain', () => nodeStream.resume());
        }

        const now = Date.now();
        if (now - lastProgressAt >= 350) {
          lastProgressAt = now;
          const dlMb = (downloadedBytes / (1024 * 1024)).toFixed(1);
          const pct = totalBytes > 0
            ? Math.min(99, Math.max(2, Math.round((downloadedBytes / totalBytes) * 100)))
            : Math.min(90, 5 + Math.round((downloadedBytes / (1024 * 1024)) * 0.7));
          const detail = totalBytes > 0
            ? `در حال دانلود از سرور استیم: ${dlMb} از ${(totalBytes / (1024 * 1024)).toFixed(1)} مگابایت`
            : `در حال دانلود از سرور استیم: ${dlMb} مگابایت دریافت شد...`;
          updateJobProgress(job, { stage: 'uploading', stagePct: pct, detail });
        }
      });

      nodeStream.on('end', () => {
        if (done) return;
        writeStream.end();
      });
    });

    if (downloadedBytes <= 0) {
      throw createError('فایل دریافت‌شده از لینک استیم خالی بود.', 422);
    }

    job.fileSize = totalBytes || downloadedBytes;
    job.receivedBytes = downloadedBytes;
    job.receivedChunks = 1;
    job.totalChunks = 1;
    updateJobProgress(job, {
      stage: job.isCompressed ? 'decompressing' : 'decoding',
      stagePct: 0,
      detail: job.isCompressed
        ? 'دانلود از استیم کامل شد؛ در حال استخراج فایل .dem از .bz2...'
        : 'دانلود از استیم کامل شد؛ در حال دیکدینگ دمو...',
    });
    await persistDemoJobMeta(job);
    enqueueDemoProcessingJob(job, { locale: job.locale || 'fa' });
  } catch (err) {
    if (err?.code === 'INVALID_DEMO_HEADER' || err?.code === 'DEMO_BZ2_BOMB_DETECTED' || err?.code === 'DEMO_QUEUE_FULL') {
      refundDemoJobQuotaOnce(job);
    }
    await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
    if (job.aborted) {
      demoJobs.delete(job.id);
      if (job.dir) await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      return;
    }
    job.status = 'error';
    job.error = clean(err?.message || 'خطا در دانلود یا پردازش لینک دمو', 300);
    updateJobProgress(job, {
      stage: 'error',
      stagePct: 0,
      detail: job.error,
    });
    await persistDemoJobMeta(job);
  } finally {
    job.downloadAbortController = null;
    if (idleTimer) clearTimeout(idleTimer);
    if (totalTimer) clearTimeout(totalTimer);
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

function verifyAiPairConsistency(overview, deep) {
  if (!overview || !deep) {
    return { ok: false, error: 'یکی از فایل‌های overview یا deep ناموجود است.' };
  }
  const ovMid = overview?.provenance?.match_id;
  const dpMid = deep?.provenance?.match_id;
  if (!ovMid || !dpMid || String(ovMid).trim() !== String(dpMid).trim()) {
    return { ok: false, error: `عدم تطابق match_id: overview=${ovMid} در برابر deep=${dpMid}` };
  }
  const ovSha = overview?.provenance?.source_sha256;
  const dpSha = deep?.provenance?.source_sha256;
  if (!ovSha || !dpSha || String(ovSha).toLowerCase() !== String(dpSha).toLowerCase()) {
    return { ok: false, error: `عدم تطابق source_sha256: overview=${ovSha} در برابر deep=${dpSha}` };
  }
  const ovDeepSha = overview?.provenance?.deep_file_sha256;
  if (ovDeepSha && deep._fileSha && String(ovDeepSha).toLowerCase() !== String(deep._fileSha).toLowerCase()) {
    return { ok: false, error: `عدم تطابق deep_file_sha256: overview=${ovDeepSha} در برابر فایل=${deep._fileSha}` };
  }
  return { ok: true, match_id: ovMid, source_sha256: ovSha };
}

function buildMatchPreviewFromExtraction({
  jobId,
  overview = null,
  deep = null,
  dossier = null,
  raw = null,
  report = null,
  sourceFileName = '',
  sitePlayers = [],
  matchFileSizeBytes = 0,
  rawFileSizeBytes = 0,
}) {
  const normSideVal = (v) => {
    const s = String(v ?? '').trim().toUpperCase();
    if (s === '3' || s === 'CT' || /COUNTER/i.test(s)) return 'CT';
    if (s === '2' || s === 'T' || /TERROR/i.test(s)) return 'T';
    return '';
  };

  // Primary contract: cs2-ai-overview + cs2-ai-deep
  if (overview && overview.contract === 'cs2-ai-overview') {
    const mapName = normalizeDemoMapName(overview.match?.map_name || report?.map_name || '');
    const teams = Array.isArray(overview.teams) ? overview.teams : [];
    const t0 = teams[0] || { team_id: 'team:initial-ct', score: null };
    const t1 = teams[1] || { team_id: 'team:initial-t', score: null };

    const reportResult = Array.isArray(report?.results) && report.results[0] ? report.results[0] : (report || {});
    const webPreview = reportResult?.web_preview || report?.web_preview || {};
    const mvpsBySid = webPreview?.mvps_by_steamid || {};
    const namesSeenBySid = webPreview?.names_seen_by_steamid || {};
    const scoreboardBySid = webPreview?.scoreboard_by_steamid || {};

    const allRounds = Array.isArray(overview.rounds) ? overview.rounds : [];
    const knifeRoundsSkipped = allRounds.filter(
      (r) => r?.phase === 'knife' || String(r?.round_summary || '').toLowerCase().includes('knife')
    ).length;
    const sourceRoundsForScore = allRounds.filter(
      (r) => r?.phase !== 'knife' && !String(r?.round_summary || '').toLowerCase().includes('knife')
    );

    let group1Score = 0;
    let group2Score = 0;
    const roundWinners = [];

    const sideByHalfT0 = new Map();
    const sideByHalfT1 = new Map();
    for (const entry of (Array.isArray(t0.side_by_half) ? t0.side_by_half : [])) {
      if (entry?.half != null && (entry.side === 'CT' || entry.side === 'T')) {
        sideByHalfT0.set(Number(entry.half), entry.side);
      }
    }
    for (const entry of (Array.isArray(t1.side_by_half) ? t1.side_by_half : [])) {
      if (entry?.half != null && (entry.side === 'CT' || entry.side === 'T')) {
        sideByHalfT1.set(Number(entry.half), entry.side);
      }
    }
    const resolveGroupForSideAndHalf = (side, halfVal, roundNumVal) => {
      if (side !== 'CT' && side !== 'T') return 0;
      const rn = Number(roundNumVal) || 1;
      const h = Number(halfVal) || (rn <= 24 ? Math.floor((rn - 1) / 12) + 1 : 3 + Math.floor((rn - 25) / 3));
      const s0 = sideByHalfT0.get(h);
      const s1 = sideByHalfT1.get(h);
      if (s0 === side) return 1;
      if (s1 === side) return 2;
      // Standard CS2 MR12 / MR3 side swap fallback when side_by_half entry is absent
      const swapped = (h % 2 === 0);
      if (side === 'CT') return swapped ? 2 : 1;
      return swapped ? 1 : 2;
    };

    sourceRoundsForScore.forEach((r, idx) => {
      let wGroup = 0;
      if (r?.winner_team_id === t0.team_id) wGroup = 1;
      else if (r?.winner_team_id === t1.team_id) wGroup = 2;
      else if (r?.winner_side === 'CT' || r?.winner_side === 'T') {
        wGroup = resolveGroupForSideAndHalf(r.winner_side, r.half, r.round_number ?? (idx + 1));
      }

      if (wGroup === 1) {
        group1Score += 1;
        roundWinners.push(1);
      } else if (wGroup === 2) {
        group2Score += 1;
        roundWinners.push(2);
      }
    });

    if (t0.score != null && t1.score != null) {
      const ov1 = Number(t0.score);
      const ov2 = Number(t1.score);
      if (Number.isFinite(ov1) && Number.isFinite(ov2) && (ov1 >= 0 && ov2 >= 0)) {
        if ((group1Score === 0 && group2Score === 0) || group1Score !== ov1 || group2Score !== ov2) {
          group1Score = ov1;
          group2Score = ov2;
        }
      }
    }

    const liveRoundsCount = Math.max(sourceRoundsForScore.length, group1Score + group2Score, 1);
    const rawPlayers = Array.isArray(overview.players) ? overview.players : [];

    const players = rawPlayers.map((p) => {
      const pid = String(p.player_id || '');
      const sid = pid.replace(/^steam:/, '');
      const st = p.stats || {};
      const sb = scoreboardBySid[sid] || {};
      const displayName = clean(p.display_name || sb.name || sid, 60);
      const namesSeen = Array.isArray(namesSeenBySid[sid]) ? namesSeenBySid[sid] : [displayName];

      const kills = st.kills != null ? Math.max(0, Math.round(num(st.kills))) : (sb.kills != null ? Math.max(0, Math.round(num(sb.kills))) : 0);
      const deaths = st.deaths != null ? Math.max(0, Math.round(num(st.deaths))) : (sb.deaths != null ? Math.max(0, Math.round(num(sb.deaths))) : 0);
      const assists = st.assists != null ? Math.max(0, Math.round(num(st.assists))) : (sb.assists != null ? Math.max(0, Math.round(num(sb.assists))) : 0);
      const headshots = st.headshot_kills != null ? Math.max(0, Math.round(num(st.headshot_kills))) : (sb.headshot_kills != null ? Math.max(0, Math.round(num(sb.headshot_kills))) : 0);
      const hs = kills > 0 ? Math.min(100, Math.round((headshots / kills) * 100)) : 0;
      const damage = st.damage_dealt != null ? Math.max(0, Math.round(num(st.damage_dealt))) : (sb.damage_dealt != null ? Math.max(0, Math.round(num(sb.damage_dealt))) : 0);
      const adr = st.adr != null
        ? Math.round(num(st.adr) * 10) / 10
        : (liveRoundsCount > 0 && damage > 0 ? Math.round((damage / liveRoundsCount) * 10) / 10 : 0);
      const ef = st.enemy_blinds != null ? Math.max(0, Math.round(num(st.enemy_blinds))) : (sb.enemy_blinds != null ? Math.max(0, Math.round(num(sb.enemy_blinds))) : 0);
      const ud = st.utility_damage != null ? Math.max(0, Math.round(num(st.utility_damage))) : (sb.utility_damage != null ? Math.max(0, Math.round(num(sb.utility_damage))) : 0);
      const mvp = mvpsBySid[sid] != null ? Math.max(0, Math.round(num(mvpsBySid[sid]))) : (sb.mvps != null ? Math.max(0, Math.round(num(sb.mvps))) : 0);

      const group = (p.team_id && p.team_id === t1.team_id) ? 2 : 1;

      return {
        steamid: sid,
        playerId: pid,
        displayName,
        namesSeen,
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
        openingKills: st.opening_kills != null ? Math.max(0, Math.round(num(st.opening_kills))) : 0,
        tradeKills: st.trade_kills != null ? Math.max(0, Math.round(num(st.trade_kills))) : 0,
        flashAssists: sb.flash_assists != null ? Math.max(0, Math.round(num(sb.flash_assists))) : 0,
        clutchesWon: sb.clutches_won != null ? Math.max(0, Math.round(num(sb.clutches_won))) : 0,
        kast: st.kast_pct != null ? Math.round(num(st.kast_pct)) : null,
        suggestedSitePlayerId: suggestSitePlayerId([displayName, ...namesSeen], sitePlayers),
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

    const datePart = String(overview.provenance?.extracted_at_utc || new Date().toISOString()).slice(0, 10);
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

    const combinedWarnings = [
      ...(Array.isArray(overview.quality?.warnings) ? overview.quality.warnings : []),
      ...(Array.isArray(report?.warnings) ? report.warnings : []),
    ];

    return {
      jobId,
      sourceFileName,
      defaultFolderName: rawDefaultFolder.slice(0, 80),
      matchTimeIso,
      mapName,
      group1Score,
      group2Score,
      roundWinners,
      totalRoundsRecorded: sourceRoundsForScore.length || (group1Score + group2Score),
      knifeRoundsSkipped,
      players,
      qualityStatus: overview.quality?.status || 'valid',
      reportSummary: {
        elapsedSeconds: reportResult?.elapsed_seconds ?? report?.elapsed_seconds ?? null,
        warningsCount: combinedWarnings.length,
        matchFileSizeBytes: matchFileSizeBytes || 0,
        rawFileSizeBytes: rawFileSizeBytes || 0,
      },
      warnings: Array.from(new Set(combinedWarnings)).slice(0, 10),
    };
  }

  // Legacy cs2-match-dossier + cs2-demo-extraction fallback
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
  const groupVotes = new Map();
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

  nonKnifeRounds.forEach((r, idx) => {
    const isFirstHalf = idx < 12;
    (r.players || []).forEach((rp) => {
      const sid = String(rp?.steamid || '').trim();
      const s = normSideVal(rp?.side);
      if (!sid || !s) return;
      const g = (isFirstHalf ? (s === 'CT' ? 1 : 2) : (s === 'CT' ? 2 : 1));
      addVote(sid, g);
      if (idx === 0) {
        if (s === 'CT') group1Sids.add(sid);
        else if (s === 'T') group2Sids.add(sid);
      }
    });
  });

  let group1Score = 0;
  let group2Score = 0;
  const roundWinners = [];
  nonKnifeRounds.forEach((r, idx) => {
    const ws = resolveRoundSide(r);
    if (!ws) return;
    const isFirstHalf = idx < 12;
    const wGroup = (isFirstHalf ? (ws === 'CT' ? 1 : 2) : (ws === 'CT' ? 2 : 1));
    if (wGroup === 1) {
      group1Score += 1;
      roundWinners.push(1);
    } else {
      group2Score += 1;
      roundWinners.push(2);
    }
  });

  const timelineStats = new Map();
  const ensureTimelineStat = (sid) => {
    let s = timelineStats.get(sid);
    if (!s) {
      s = { kills: 0, deaths: 0, assists: 0, hs: 0, damage: 0, ef: 0, ud: 0, openingKills: 0, tradeKills: 0, flashAssists: 0 };
      timelineStats.set(sid, s);
    }
    return s;
  };

  const rawKills = Array.isArray(raw?.demo?.datasets?.kills) ? raw.demo.datasets.kills : [];
  const rawDamages = Array.isArray(raw?.demo?.datasets?.damages) ? raw.demo.datasets.damages : [];
  const utilWeaponRe = /^(weapon_)?(hegrenade|inferno|molotov|incgrenade|flashbang|smokegrenade|decoy)$/i;

  const rawStats = new Map();
  const ensureRawStat = (sid) => {
    let s = rawStats.get(sid);
    if (!s) {
      s = { kills: 0, deaths: 0, assists: 0, hs: 0, dmg: 0, ef: 0, ud: 0, ok: 0, tk: 0, ctVotes: 0, tVotes: 0 };
      rawStats.set(sid, s);
    }
    return s;
  };

  rawKills.forEach((k) => {
    const aSid = String(k?.attacker_steamid || k?.attacker_steam_id || '').trim();
    const vSid = String(k?.victim_steamid || k?.victim_steam_id || '').trim();
    const assSid = String(k?.assister_steamid || k?.assister_steam_id || '').trim();
    const aSide = normSideVal(k?.attacker_side);
    const vSide = normSideVal(k?.victim_side);
    if (aSid && aSid !== '0' && aSid !== vSid) {
      const ae = ensureRawStat(aSid);
      ae.kills += 1;
      if (k?.headshot) ae.hs += 1;
      if (k?.is_trade) ae.tk += 1;
      if (aSide === 'CT') ae.ctVotes += 1;
      else if (aSide === 'T') ae.tVotes += 1;
    }
    if (vSid && vSid !== '0' && vSid !== aSid) {
      const ve = ensureRawStat(vSid);
      ve.deaths += 1;
      if (vSide === 'CT') ve.ctVotes += 1;
      else if (vSide === 'T') ve.tVotes += 1;
    }
    if (assSid && assSid !== '0' && assSid !== aSid && assSid !== vSid) {
      ensureRawStat(assSid).assists += 1;
    }
  });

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
  const rawPlayers = Array.isArray(dossier?.players) ? dossier.players : [];

  const players = rawPlayers.map((p) => {
    const sid = String(p?.steamid || '').trim();
    const agg = p?.match_aggregate_from_decoder || {};
    const tl = timelineStats.get(sid) || {};
    const rw = rawStats.get(sid) || {};

    const rKills = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.kills), 0);
    const rDeaths = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.deaths), 0);
    const rAssists = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.assists), 0);
    const rDmg = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.damage_dealt), 0);
    const rHs = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.headshot_kills), 0);
    const rOpen = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.opening_kills), 0);
    const rTrade = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.trade_kills), 0);
    const rFlash = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.flash_assists), 0);

    const preferAgg = agg && num(agg.rounds_played) > 0;
    const kills = Math.round(preferAgg ? pickPositive(agg.kills, rKills, tl.kills, rw.kills) : pickPositive(rKills, tl.kills, rw.kills, agg.kills));
    const deaths = Math.round(preferAgg ? pickPositive(agg.deaths, rDeaths, tl.deaths, rw.deaths) : pickPositive(rDeaths, tl.deaths, rw.deaths, agg.deaths));
    const assists = Math.round(preferAgg ? pickPositive(agg.assists, rAssists, tl.assists, rw.assists) : pickPositive(rAssists, tl.assists, rw.assists, agg.assists));
    const headshots = Math.round(preferAgg ? pickPositive(agg.headshots, rHs, tl.hs, rw.hs) : pickPositive(rHs, tl.hs, rw.hs, agg.headshots));
    const hs = kills > 0 ? Math.min(100, Math.round((headshots / kills) * 100)) : 0;
    const damage = Math.round(preferAgg ? pickPositive(agg.dmg, rDmg, tl.damage, rw.dmg) : pickPositive(rDmg, tl.damage, rw.dmg, agg.dmg));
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
  const primaryPath = job.overviewPath || job.matchPath;
  const secondaryPath = job.deepPath || job.rawPath;
  const primaryDoc = JSON.parse(await fs.promises.readFile(primaryPath, 'utf8'));
  let secondaryText = await fs.promises.readFile(secondaryPath, 'utf8');
  const report = JSON.parse(await fs.promises.readFile(job.reportPath, 'utf8'));

  const playerMap = matchInput?.demoPlayerMap && typeof matchInput.demoPlayerMap === 'object' ? matchInput.demoPlayerMap : {};
  const matchFileName = path.basename(primaryPath);
  const rawFileName = path.basename(secondaryPath);
  const team1Name = clean(matchInput.team1Name, 60) || String(t1);
  const team2Name = clean(matchInput.team2Name, 60) || String(t2);

  let unmappedCount = 0;
  let reportOut = {
    ...report,
    site_match_id: String(matchId),
    drive_folder_name: safeFolderName,
    site_player_map: playerMap,
    site_teams: { [t1]: team1Name, [t2]: team2Name },
  };

  if (primaryDoc?.contract === 'cs2-ai-overview') {
    const deepObj = JSON.parse(secondaryText);
    const appData = await loadCurrentAppData().catch(() => ({ players: [] }));
    const sitePlayerById = new Map((appData.players || []).map((sp) => [String(sp.id), clean(sp.name, 60)]));
    const siteTeamByPlayerId = new Map();
    (Array.isArray(matchInput.players) ? matchInput.players : []).forEach((mp) => {
      if (mp?.playerId && mp?.teamId) siteTeamByPlayerId.set(String(mp.playerId), String(mp.teamId));
    });

    const teams = Array.isArray(primaryDoc.teams) ? primaryDoc.teams : [];
    const oldTeamIds = teams.map((t) => String(t.team_id));
    const votes = {};
    oldTeamIds.forEach((oid) => { votes[oid] = { [t1]: 0, [t2]: 0 }; });
    (primaryDoc.players || []).forEach((p) => {
      const sid = String(p?.player_id || '').replace(/^steam:/, '');
      const sitePid = clean(playerMap[sid] || '', 80);
      const stid = sitePid ? siteTeamByPlayerId.get(sitePid) : null;
      if (p?.team_id && votes[p.team_id] && (stid === t1 || stid === t2)) {
        votes[p.team_id][stid] += 1;
      }
    });

    const teamIdRemap = new Map();
    if (oldTeamIds.length >= 2) {
      const o0 = oldTeamIds[0];
      const o1 = oldTeamIds[1];
      const forwardScore = (votes[o0]?.[t1] || 0) + (votes[o1]?.[t2] || 0);
      const swapScore = (votes[o0]?.[t2] || 0) + (votes[o1]?.[t1] || 0);
      let swapTeams = false;
      if (swapScore > forwardScore) {
        swapTeams = true;
      } else if (swapScore === forwardScore && teams[0]?.score != null && teams[1]?.score != null) {
        const ds0 = Number(teams[0].score);
        const ds1 = Number(teams[1].score);
        if (ds0 !== ds1 && ds0 === score2 && ds1 === score1) {
          swapTeams = true;
        }
      }
      teamIdRemap.set(o0, swapTeams ? t2 : t1);
      teamIdRemap.set(o1, swapTeams ? t1 : t2);
    }
    const mapTid = (tid) => (tid && teamIdRemap.has(String(tid)) ? teamIdRemap.get(String(tid)) : tid);

    const resolvedNameByPid = new Map();
    if (Array.isArray(primaryDoc.players)) {
      primaryDoc.players.forEach((p) => {
        const pid = String(p?.player_id || '');
        const sid = pid.replace(/^steam:/, '');
        const sitePid = clean(playerMap[sid] || '', 80);
        const siteName = sitePid ? sitePlayerById.get(sitePid) : '';
        if (sitePid) {
          if (siteName) p.display_name = siteName;
          const stid = siteTeamByPlayerId.get(sitePid);
          if (stid) p.team_id = stid;
          else if (p.team_id) p.team_id = mapTid(p.team_id);
        } else {
          unmappedCount += 1;
          if (p.team_id) p.team_id = mapTid(p.team_id);
        }
        resolvedNameByPid.set(pid, p.display_name);
      });
    }

    if (Array.isArray(primaryDoc.teams)) {
      primaryDoc.teams.forEach((tm) => {
        const newTid = mapTid(tm.team_id);
        tm.team_id = newTid;
        if (newTid === t1) {
          tm.display_name = team1Name;
          tm.score = score1;
        } else if (newTid === t2) {
          tm.display_name = team2Name;
          tm.score = score2;
        }
        tm.player_ids = (primaryDoc.players || [])
          .filter((p) => p.team_id === newTid)
          .map((p) => p.player_id);
      });
    }

    primaryDoc.match = primaryDoc.match || {};
    primaryDoc.match.site_match_id = String(matchId);
    primaryDoc.match.match_date = matchDate;
    primaryDoc.match.team_score = { [t1]: score1, [t2]: score2 };
    primaryDoc.match.winner_team_id = score1 === score2 ? null : (score1 > score2 ? t1 : t2);

    if (primaryDoc.summary) {
      primaryDoc.summary.rounds_won_by_team = { [t1]: score1, [t2]: score2 };
      if (Array.isArray(primaryDoc.summary.team_metrics)) {
        primaryDoc.summary.team_metrics.forEach((tm) => {
          tm.team_id = String(mapTid(tm.team_id) || tm.team_id);
        });
      }
    }

    if (Array.isArray(primaryDoc.rounds)) {
      primaryDoc.rounds.forEach((r) => {
        if (r.winner_team_id) r.winner_team_id = mapTid(r.winner_team_id);
      });
    }

    if (Array.isArray(deepObj.player_index)) {
      deepObj.player_index.forEach((pr) => {
        const pid = String(pr.player_id || '');
        const sid = pid.replace(/^steam:/, '');
        const sitePid = clean(playerMap[sid] || '', 80);
        if (resolvedNameByPid.has(pid)) pr.display_name = resolvedNameByPid.get(pid);
        const stid = sitePid ? siteTeamByPlayerId.get(sitePid) : null;
        pr.team_id = stid || mapTid(pr.team_id) || null;
      });
    }
    if (Array.isArray(deepObj.rounds)) {
      deepObj.rounds.forEach((r) => {
        if (r.side_by_team && typeof r.side_by_team === 'object') {
          const nextSbt = {};
          for (const [k, v] of Object.entries(r.side_by_team)) {
            nextSbt[String(mapTid(k) || k)] = v;
          }
          r.side_by_team = nextSbt;
        }
        if (r.outcome?.winner_team_id) {
          r.outcome.winner_team_id = mapTid(r.outcome.winner_team_id);
        }
        if (r.economy?.team_start_values && typeof r.economy.team_start_values === 'object') {
          const nextEsv = {};
          for (const [k, v] of Object.entries(r.economy.team_start_values)) {
            nextEsv[String(mapTid(k) || k)] = v;
          }
          r.economy.team_start_values = nextEsv;
        }
        if (Array.isArray(r.events)) {
          r.events.forEach((ev) => {
            if (ev.team_id) ev.team_id = mapTid(ev.team_id);
          });
        }
      });
    }

    deepObj.provenance = deepObj.provenance || {};
    deepObj.provenance.overview_file_name = matchFileName;
    secondaryText = JSON.stringify(deepObj);
    const updatedDeepSha = crypto.createHash('sha256').update(secondaryText, 'utf8').digest('hex');

    primaryDoc.provenance = primaryDoc.provenance || {};
    primaryDoc.provenance.deep_file_name = rawFileName;
    primaryDoc.provenance.deep_file_sha256 = updatedDeepSha;
    reportOut.unmapped_players = unmappedCount;
  } else {
    if (Array.isArray(primaryDoc.players)) {
      primaryDoc.players.forEach((p) => {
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
    primaryDoc.match = primaryDoc.match || {};
    primaryDoc.match.site_match_id = String(matchId);
    primaryDoc.match.team_identity = 'resolved_by_admin';
    primaryDoc.match.team_score = {
      [t1]: score1,
      [t2]: score2,
      team1_id: t1,
      team1_name: team1Name,
      team2_id: t2,
      team2_name: team2Name,
      date: matchDate,
    };
    primaryDoc.coverage = primaryDoc.coverage || {};
    primaryDoc.coverage.unmapped_players = unmappedCount;
    primaryDoc.coverage.unresolved_fields = unmappedCount > 0 ? ['remaining_unmapped_players'] : [];
  }

  const archiveId = uid();
  const mapLabel = normalizeDemoMapName(primaryDoc.match?.map_name) || clean(matchInput.mapName, 60);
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
      jsonData: primaryDoc,
      parentId: folderId,
    });
    const rUp = await uploadJsonToDrive(effectiveDriveToken, {
      fileName: rawFileName,
      jsonData: secondaryText,
      parentId: folderId,
    });
    const repUp = await uploadJsonToDrive(effectiveDriveToken, {
      fileName: 'extraction-report.json',
      jsonData: reportOut,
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
            if (scopes.includes('https://www.googleapis.com/auth/drive') || scopes.includes('https://www.googleapis.com/auth/drive.file')) {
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

      if (
        userDriveToken &&
        verifiedValidToken &&
        (status === 403 || /storageQuotaExceeded|insufficientFilePermissions|forbidden/i.test(reason) || /storageQuotaExceeded/i.test(msg))
      ) {
        const err = createError(
          `فضای ذخیره‌سازی حساب Google Drive متصل‌شده (${tokenEmail || 'کاربر'}) پر است؛ لطفاً فضای درایو را خالی کنید یا حساب دیگری متصل نمایید.`,
          403
        );
        err.code = 'DRIVE_STORAGE_FULL';
        throw err;
      }

      if (isDriveAuthOrQuotaError(driveErr)) {
        const err = createError(
          'دسترسی ذخیره‌سازی Google Drive ناموفق بود؛ لطفاً در کادر دمو دکمهٔ «اتصال به گوگل درایو» را بزنید و تیک دسترسی را فعال کنید.',
          401
        );
        err.code = 'DRIVE_AUTH_REQUIRED';
        throw err;
      }
      throw createError(`خطا در ذخیره‌سازی فایل‌های دمو در گوگل درایو: ${driveErr.message || 'خطای نامشخص'}`, 500);
    }
  }

  return {
    jobId,
    job,
    archiveId,
    safeFolderName,
    targetFolderId,
    matchUpload: matchUpload || { id: `local-match-${archiveId}`, name: matchFileName },
    rawUpload: rawUpload || { id: `local-raw-${archiveId}`, name: rawFileName },
    reportUpload: reportUpload || { id: `local-report-${archiveId}`, name: 'extraction-report.json' },
    matchFileName,
    rawFileName,
    mapLabel,
    scoreSummary,
    createdAt,
    dossier: primaryDoc,
    deepObj: primaryDoc?.contract === 'cs2-ai-overview' ? safeJson(secondaryText, null) : null,
    rawText: secondaryText,
    report: reportOut,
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
    try {
      const existingRows = await sheetsFetch(token, `/values/${encodeURIComponent('DemoArchives!A:L')}`);
      const rows = existingRows?.values || [];
      const matchSiteMatchIdx = 8;
      const filteredValues = rows.filter((r, idx) => idx === 0 || String(r[matchSiteMatchIdx] || '') !== String(matchId));
      if (filteredValues.length < rows.length) {
        await sheetsFetch(token, `/values/${encodeURIComponent('DemoArchives!A:L')}?valueInputOption=RAW`, {
          method: 'PUT',
          body: JSON.stringify({ values: filteredValues }),
        });
      }
    } catch {}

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
    memoryStore.localDemoFiles.set(rawFileId, typeof rawText === 'string' ? JSON.parse(rawText) : rawText);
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
      hasOverview: matchFileName.endsWith('.overview.json'),
      hasDeep: rawFileName.endsWith('.deep.json'),
      contractFormat: matchFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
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
  return prepared;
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

function buildDossierPlayerLookup(doc, dataPlayers = [], report = null) {
  const sitePlayerMap = new Map((dataPlayers || []).map((p) => [String(p.id), clean(p.name, 60)]));
  const reportPlayerMap = report?.site_player_map && typeof report.site_player_map === 'object' ? report.site_player_map : {};
  const reportNamesSeen = report?.results?.[0]?.web_preview?.names_seen_by_steamid || report?.web_preview?.names_seen_by_steamid || {};
  const bySteam = new Map();
  (doc?.players || doc?.player_index || []).forEach((p) => {
    const pid = String(p?.player_id || `steam:${p?.steamid || ''}`);
    const steamid = String(p?.steamid || pid.replace(/^steam:/, ''));
    const mappedSitePid = p?.site_player_id || reportPlayerMap[steamid] || null;
    const siteName = mappedSitePid ? sitePlayerMap.get(String(mappedSitePid)) : '';
    const namesSeen = Array.isArray(p?.names_seen)
      ? p.names_seen
      : (Array.isArray(reportNamesSeen[steamid]) ? reportNamesSeen[steamid] : [p?.display_name || steamid]);
    const entry = {
      playerId: pid,
      steamid,
      displayName: siteName || p?.display_name || namesSeen[0] || steamid,
      demoDisplayName: p?.display_name || '',
      sitePlayerId: mappedSitePid,
      namesSeen,
      teamId: p?.team_id || null,
    };
    if (steamid) bySteam.set(steamid, entry);
    bySteam.set(pid, entry);
  });
  return bySteam;
}

function matchDossierPlayer(doc, playerQuery, dataPlayers = [], report = null) {
  const q = String(playerQuery || '').trim();
  if (!q) return null;
  const qNorm = normMatchToken(q);
  const lookup = buildDossierPlayerLookup(doc, dataPlayers, report);
  const players = Array.isArray(doc?.players) ? doc.players : (Array.isArray(doc?.player_index) ? doc.player_index : []);

  return (
    players.find((p) => {
      const pid = String(p?.player_id || `steam:${p?.steamid || ''}`);
      const info = lookup.get(pid) || {};
      return (
        String(info.sitePlayerId || p?.site_player_id || '') === q ||
        String(info.steamid || p?.steamid || '') === q ||
        pid === q
      );
    }) ||
    players.find((p) => {
      const pid = String(p?.player_id || `steam:${p?.steamid || ''}`);
      const info = lookup.get(pid) || {};
      const allNames = [info.displayName, p?.display_name, ...(info.namesSeen || [])].filter(Boolean);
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

const CS2_ROUND_END_REASON_LABELS_EN = {
  1: 'Bomb Exploded',
  7: 'Bomb Defused',
  8: 'Terrorists Eliminated (CT Win)',
  9: 'CTs Eliminated (T Win)',
  12: 'Target Saved (Time Expired)',
};

function normalizeReasonLabel(reasonVal, locale = 'fa') {
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  const labels = isEn ? CS2_ROUND_END_REASON_LABELS_EN : CS2_ROUND_END_REASON_LABELS;
  if (reasonVal === null || reasonVal === undefined || reasonVal === '') return isEn ? 'Unknown' : 'نامشخص';
  const asNum = Number(reasonVal);
  if (Number.isFinite(asNum) && labels[asNum]) {
    return labels[asNum];
  }
  const s = String(reasonVal).trim().toLowerCase();
  if (s.includes('exploded') || s === 'bomb_exploded') return labels[1];
  if (s.includes('defus')) return labels[7];
  if (s.includes('ct_elim') || s.includes('terrorists_killed')) return labels[8];
  if (s.includes('t_elim') || s.includes('cts_killed')) return labels[9];
  if (s.includes('time') || s.includes('saved')) return labels[12];
  return String(reasonVal);
}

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

function resolveDossierTeamRoster(doc, dataPlayers = [], dataMatches = [], report = null, locale = 'fa') {
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  const defaultTeam1Name = isEn ? 'Team 1' : 'تیم ۱';
  const defaultTeam2Name = isEn ? 'Team 2' : 'تیم ۲';
  const isOverview = doc?.contract === 'cs2-ai-overview';
  const lookup = buildDossierPlayerLookup(doc, dataPlayers, report);
  const players = Array.isArray(doc?.players) ? doc.players : [];
  const rounds = Array.isArray(doc?.rounds) ? doc.rounds : [];
  const ts = doc?.match?.team_score || {};
  const siteMatchId = doc?.match?.site_match_id ? String(doc.match.site_match_id) : '';
  const siteMatch = siteMatchId ? (dataMatches || []).find((m) => String(m.id) === siteMatchId) : null;

  if (isOverview) {
    const ovTeams = Array.isArray(doc?.teams) ? doc.teams : [];
    const team1 = ovTeams[0] || { team_id: 'team1', display_name: defaultTeam1Name, score: null };
    const team2 = ovTeams[1] || { team_id: 'team2', display_name: defaultTeam2Name, score: null };
    const team1Id = clean(siteMatch?.team1Id || team1.team_id || 'team1', 60) || 'team1';
    const team2Id = clean(siteMatch?.team2Id || team2.team_id || 'team2', 60) || 'team2';
    const team1Name = clean(siteMatch?.team1Name || team1.display_name || team1Id, 60) || defaultTeam1Name;
    const team2Name = clean(siteMatch?.team2Name || team2.display_name || team2Id, 60) || defaultTeam2Name;

    const playerTeamById = new Map();
    const siteTeamByPlayerId = new Map();
    if (siteMatch && Array.isArray(siteMatch.stats)) {
      siteMatch.stats.forEach((s) => {
        if (s?.playerId && s?.teamId) siteTeamByPlayerId.set(String(s.playerId), String(s.teamId));
      });
    }
    const idMap = new Map();
    if (team1.team_id && team1.team_id !== team1Id && ts[team1Id] != null) idMap.set(team1.team_id, team1Id);
    if (team2.team_id && team2.team_id !== team2Id && ts[team2Id] != null) idMap.set(team2.team_id, team2Id);

    players.forEach((p) => {
      const pid = String(p.player_id);
      const info = lookup.get(pid) || {};
      const stid = info.sitePlayerId ? siteTeamByPlayerId.get(String(info.sitePlayerId)) : null;
      const resolvedTid = stid || idMap.get(p.team_id) || p.team_id || null;
      if (resolvedTid) playerTeamById.set(pid, String(resolvedTid));
    });

    const t1Official = ts[team1Id] != null ? num(ts[team1Id]) : (team1.score != null ? num(team1.score) : null);
    const t2Official = ts[team2Id] != null ? num(ts[team2Id]) : (team2.score != null ? num(team2.score) : null);
    return {
      teams: [
        { teamId: team1Id, teamName: team1Name, officialScore: t1Official, rawDemoTeamId: String(team1.team_id || team1Id) },
        { teamId: team2Id, teamName: team2Name, officialScore: t2Official, rawDemoTeamId: String(team2.team_id || team2Id) },
      ],
      playerTeamById,
      teamNameById: new Map([
        [team1Id, team1Name],
        [team2Id, team2Name],
        ...(team1.team_id ? [[String(team1.team_id), team1Name]] : []),
        ...(team2.team_id ? [[String(team2.team_id), team2Name]] : []),
      ]),
    };
  }

  const team1Id = clean(siteMatch?.team1Id || ts.team1_id || 'team1', 60) || 'team1';
  const team2Id = clean(siteMatch?.team2Id || ts.team2_id || 'team2', 60) || 'team2';
  const team1Name = clean(siteMatch?.team1Name || ts.team1_name || defaultTeam1Name, 60) || defaultTeam1Name;
  const team2Name = clean(siteMatch?.team2Name || ts.team2_name || defaultTeam2Name, 60) || defaultTeam2Name;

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

  if (playerTeamById.size < players.length) {
    const firstValidRound = rounds.find((r) => !r?.result?.is_knife_round && Array.isArray(r.players) && r.players.length >= 2) || rounds[0];
    const startCT = new Set();
    const startT = new Set();
    (firstValidRound?.players || []).forEach((rp) => {
      if (rp.side === 'CT') startCT.add(String(rp.player_id));
      else if (rp.side === 'T') startT.add(String(rp.player_id));
    });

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

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeCalloutHotspots(list, limit = 3) {
  if (!Array.isArray(list) || !list.length) return [];
  return list
    .filter((item) => item && typeof item.area_callout === 'string' && item.area_callout.trim() && Number(item.count) > 0)
    .slice(0, limit)
    .map((item) => ({
      area_callout: item.area_callout.trim(),
      count: Math.round(Number(item.count)),
      pct: numOrNull(item.pct),
      side: item.side === 'CT' || item.side === 'T' ? item.side : null,
    }));
}

function aggregateCalloutHotspots(playersList, fieldName, limit = 5) {
  const counts = new Map();
  (playersList || []).forEach((p) => {
    const arr = p?.tactical_metrics?.[fieldName];
    if (!Array.isArray(arr)) return;
    arr.forEach((h) => {
      const area = typeof h?.area_callout === 'string' ? h.area_callout.trim() : '';
      const cnt = Number(h?.count);
      if (!area || !Number.isFinite(cnt) || cnt <= 0) return;
      counts.set(area, (counts.get(area) || 0) + Math.round(cnt));
    });
  });
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([area_callout, count]) => ({ area_callout, count }));
}

function normalizeClutchSummaryV2(clutches) {
  if (!clutches || typeof clutches !== 'object') return null;
  const normBracket = (b) => {
    if (!b || typeof b !== 'object') return null;
    return {
      attempts: numOrNull(b.attempts),
      wins: numOrNull(b.wins),
      win_pct: numOrNull(b.win_pct),
    };
  };
  return {
    attempts: numOrNull(clutches.attempts),
    wins: numOrNull(clutches.wins),
    win_pct: numOrNull(clutches.win_pct),
    '1v1': normBracket(clutches['1v1']),
    '1v2': normBracket(clutches['1v2']),
    '1v3_plus': normBracket(clutches['1v3_plus']),
  };
}

function normalizeMultiKillRoundsV2(mk) {
  if (!mk || typeof mk !== 'object') return null;
  return {
    '2k': numOrNull(mk['2k']),
    '3k': numOrNull(mk['3k']),
    '4k': numOrNull(mk['4k']),
    '5k': numOrNull(mk['5k']),
    total_multi_kill_rounds: numOrNull(mk.total_multi_kill_rounds),
  };
}

function normalizePlayerSideStatsV2(s) {
  if (!s || typeof s !== 'object') return null;
  return {
    rounds_played: numOrNull(s.rounds_played),
    rounds_won: numOrNull(s.rounds_won),
    kills: numOrNull(s.kills),
    deaths: numOrNull(s.deaths),
    assists: numOrNull(s.assists),
    headshot_kills: numOrNull(s.headshot_kills),
    damage_dealt: numOrNull(s.damage_dealt),
    adr: numOrNull(s.adr),
    kd_ratio: numOrNull(s.kd_ratio),
    kast_pct: numOrNull(s.kast_pct),
    opening_kills: numOrNull(s.opening_kills),
    opening_deaths: numOrNull(s.opening_deaths),
    trade_kills: numOrNull(s.trade_kills),
    untraded_deaths: numOrNull(s.untraded_deaths),
    utility_damage: numOrNull(s.utility_damage),
    clutches_won: numOrNull(s.clutches_won),
    status: s.status || 'available',
    limitation: s.limitation || null,
  };
}

function normalizePlayerWeaponStatsV2(ws) {
  if (!ws || typeof ws !== 'object') return null;
  const weapons = Array.isArray(ws.weapons)
    ? ws.weapons
        .filter((w) => w && typeof w.weapon_id === 'string' && w.weapon_id.trim())
        .map((w) => ({
          weapon_id: w.weapon_id,
          display_name: w.display_name || w.weapon_id,
          category: w.category || null,
          kills: num(w.kills),
          headshot_kills: numOrNull(w.headshot_kills),
          headshot_pct: numOrNull(w.headshot_pct),
          damage_dealt: numOrNull(w.damage_dealt),
          hits: numOrNull(w.hits),
          shots: numOrNull(w.shots),
          accuracy_proxy_pct: numOrNull(w.accuracy_proxy_pct),
        }))
    : [];
  return {
    status: ws.status || 'unavailable',
    total_weapon_kills: numOrNull(ws.total_weapon_kills),
    shots_available: Boolean(ws.shots_available),
    weapons: weapons.slice(0, 10),
    limitation: ws.limitation || null,
  };
}

function normalizeTeamEconomySummaryV2(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const cats = entry.categories && typeof entry.categories === 'object' ? entry.categories : {};
  const normCat = (c) => (c && typeof c === 'object'
    ? {
        rounds: numOrNull(c.rounds),
        wins: numOrNull(c.wins),
        win_pct: numOrNull(c.win_pct),
        avg_equipment_value: numOrNull(c.avg_equipment_value),
      }
    : null);
  return {
    categories: {
      pistol: normCat(cats.pistol),
      eco: normCat(cats.eco),
      force: normCat(cats.force),
      half_buy: normCat(cats.half_buy),
      full_buy: normCat(cats.full_buy),
    },
    eco_wins: numOrNull(entry.eco_wins),
    anti_eco_losses: numOrNull(entry.anti_eco_losses),
    bonus_round_attempts: numOrNull(entry.bonus_round_attempts),
    bonus_round_wins: numOrNull(entry.bonus_round_wins),
  };
}

function buildPlayerCoachingSignals(pm, precomputedEntry = null, roundDataReliable = true) {
  if (!pm || typeof pm !== 'object') return null;
  const strengths = [];
  const weaknesses = [];
  const excluded = [];

  const recordExcluded = (metric, reason) => {
    if (excluded.length < 12) excluded.push({ metric, reason });
  };
  const pushStrength = (sig) => {
    if (sig.denominator == null || sig.denominator <= 0 || sig.value == null || !Number.isFinite(Number(sig.value))) {
      recordExcluded(sig.metric, 'zero_denominator_or_null');
      return;
    }
    strengths.push(sig);
  };
  const pushWeakness = (sig) => {
    if (sig.denominator == null || sig.denominator <= 0 || sig.value == null || !Number.isFinite(Number(sig.value))) {
      recordExcluded(sig.metric, 'zero_denominator_or_null');
      return;
    }
    weaknesses.push(sig);
  };

  // Respect precomputed coaching_metrics exclusions if available
  const preMetrics = Array.isArray(precomputedEntry?.metrics) ? precomputedEntry.metrics : [];
  preMetrics.forEach((m) => {
    if (!m || m.eligible_for_coaching !== false) return;
    const reason = m.denominator == null || m.denominator <= 0
      ? 'zero_denominator'
      : (m.status === 'unavailable' ? 'unavailable' : 'small_sample');
    recordExcluded(m.name, reason);
  });

  const rounds = numOrNull(pm.agg?.rounds_played);
  const deaths = numOrNull(pm.agg?.deaths);
  const kills = numOrNull(pm.agg?.kills);
  const adr = numOrNull(pm.agg?.adr);
  const kd = numOrNull(pm.agg?.kd);
  const kast = numOrNull(pm.agg?.kast_pct);

  // 1. Impact / ADR
  if (rounds != null && rounds >= 5 && adr != null) {
    const conf = rounds >= 18 ? 'high' : (rounds >= 10 ? 'moderate' : 'low');
    if (adr >= 85) {
      pushStrength({ metric: 'damage_per_round', side_scope: 'overall', value: adr, unit: 'per_round', numerator: Math.round(adr * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (adr - 75) / 10, label_fa: `اثرگذاری بالای دمیج (${adr} ADR در ${rounds} راند)` });
    } else if (adr <= 62) {
      pushWeakness({ metric: 'damage_per_round', side_scope: 'overall', value: adr, unit: 'per_round', numerator: Math.round(adr * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (75 - adr) / 10, label_fa: `دمیج پایین در راندها (${adr} ADR در ${rounds} راند)` });
    }
  } else {
    recordExcluded('damage_per_round', rounds == null || rounds <= 0 ? 'zero_denominator' : 'small_sample');
  }

  // 2. K/D ratio (strictly deaths > 0 && >= 3)
  if (deaths != null && deaths >= 3 && kills != null && kd != null) {
    const conf = deaths >= 12 ? 'high' : (deaths >= 8 ? 'moderate' : 'low');
    if (kd >= 1.25) {
      pushStrength({ metric: 'kd_ratio', side_scope: 'overall', value: kd, unit: 'ratio', numerator: kills, denominator: deaths, sample_size: deaths, confidence: conf, score: (kd - 1) * 3, label_fa: `نسبت K/D قوی (${kd} با ${kills}/${deaths})` });
    } else if (kd <= 0.80) {
      pushWeakness({ metric: 'kd_ratio', side_scope: 'overall', value: kd, unit: 'ratio', numerator: kills, denominator: deaths, sample_size: deaths, confidence: conf, score: (1 - kd) * 3.2, label_fa: `افت نسبت K/D (${kd} با ${kills}/${deaths})` });
    }
  } else if (deaths === 0 || deaths == null) {
    recordExcluded('kd_ratio', 'zero_denominator');
  } else {
    recordExcluded('kd_ratio', 'small_sample');
  }

  // 3. KAST%
  if (rounds != null && rounds >= 5 && kast != null) {
    const conf = rounds >= 18 ? 'high' : (rounds >= 10 ? 'moderate' : 'low');
    if (kast >= 76) {
      pushStrength({ metric: 'kast_pct', side_scope: 'overall', value: kast, unit: 'percent', numerator: Math.round((kast / 100) * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (kast - 70) / 8, label_fa: `ثبات بالای حضور در راند (${kast}% KAST)` });
    } else if (kast <= 60) {
      pushWeakness({ metric: 'kast_pct', side_scope: 'overall', value: kast, unit: 'percent', numerator: Math.round((kast / 100) * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (70 - kast) / 8, label_fa: `راندهای کم‌اثر زیاد (${kast}% KAST)` });
    }
  }

  // 4. CT vs T side imbalance (both sides require >= 4 rounds)
  const ctR = numOrNull(pm.ct?.rounds);
  const tR = numOrNull(pm.t?.rounds);
  const ctAdr = numOrNull(pm.ct?.adr);
  const tAdr = numOrNull(pm.t?.adr);
  if (ctR != null && tR != null && ctR >= 4 && tR >= 4 && ctAdr != null && tAdr != null) {
    const diff = Math.round((ctAdr - tAdr) * 10) / 10;
    const minSample = Math.min(ctR, tR);
    const conf = minSample >= 10 ? 'moderate' : 'low';
    if (Math.abs(diff) >= 18) {
      const strongSide = diff > 0 ? 'CT' : 'T';
      const weakSide = diff > 0 ? 'T' : 'CT';
      const strongAdr = diff > 0 ? ctAdr : tAdr;
      const weakAdr = diff > 0 ? tAdr : ctAdr;
      pushStrength({ metric: `side_adr_${strongSide.toLowerCase()}`, side_scope: strongSide, value: strongAdr, unit: 'per_round', numerator: Math.round(strongAdr * (diff > 0 ? ctR : tR)), denominator: diff > 0 ? ctR : tR, sample_size: diff > 0 ? ctR : tR, confidence: conf, score: Math.abs(diff) / 14, label_fa: `برتری محسوس در ساید ${strongSide} (${strongAdr} در برابر ${weakAdr} ADR)` });
      pushWeakness({ metric: `side_adr_${weakSide.toLowerCase()}`, side_scope: weakSide, value: weakAdr, unit: 'per_round', numerator: Math.round(weakAdr * (diff > 0 ? tR : ctR)), denominator: diff > 0 ? tR : ctR, sample_size: diff > 0 ? tR : ctR, confidence: conf, score: Math.abs(diff) / 12, label_fa: `افت محسوس در ساید ${weakSide} (${weakAdr} در برابر ${strongAdr} ADR)` });
    }
  } else if ((ctR != null && ctR > 0 && ctR < 4) || (tR != null && tR > 0 && tR < 4)) {
    recordExcluded('side_split_adr_gap', 'small_sample');
  }

  // 5. Opening duels
  const ok = numOrNull(pm.openingDuels?.kills);
  const od = numOrNull(pm.openingDuels?.deaths);
  const odTotal = ok != null && od != null ? ok + od : 0;
  if (roundDataReliable && odTotal >= 3) {
    const winPct = Math.round((ok / odTotal) * 100);
    const conf = odTotal >= 10 ? 'moderate' : 'low';
    if (winPct >= 60) {
      pushStrength({ metric: 'opening_duel_win_pct', side_scope: 'overall', value: winPct, unit: 'percent', numerator: ok, denominator: odTotal, sample_size: odTotal, confidence: conf, score: (winPct - 50) / 12, label_fa: `موفقیت خوب در دوئل اول (${ok}/${odTotal} — ${winPct}%)` });
    } else if (winPct <= 40) {
      pushWeakness({ metric: 'opening_duel_win_pct', side_scope: 'overall', value: winPct, unit: 'percent', numerator: ok, denominator: odTotal, sample_size: odTotal, confidence: conf, score: (50 - winPct) / 10, label_fa: `افت در دوئل اول (${ok}/${odTotal} — ${winPct}%)` });
    }
  } else if (!roundDataReliable) {
    recordExcluded('opening_duel_win_pct', 'unreliable_rounds');
  } else if (odTotal === 0) {
    recordExcluded('opening_duel_win_pct', 'zero_denominator');
  }

  // 6. Untraded deaths
  const trDenom = numOrNull(pm.trades?.deathsTotal);
  const utd = numOrNull(pm.trades?.untradedDeaths);
  if (roundDataReliable && trDenom != null && trDenom >= 4 && utd != null) {
    const utdPct = Math.round((utd / trDenom) * 100);
    const conf = trDenom >= 10 ? 'moderate' : 'low';
    if (utdPct >= 65) {
      pushWeakness({ metric: 'untraded_death_pct', side_scope: 'overall', value: utdPct, unit: 'percent', numerator: utd, denominator: trDenom, sample_size: trDenom, confidence: conf, score: (utdPct - 50) / 15, label_fa: `نرخ بالای مرگ بی‌ترید (${utd}/${trDenom} — ${utdPct}%)` });
    } else if (utdPct <= 35) {
      pushStrength({ metric: 'untraded_death_pct', side_scope: 'overall', value: utdPct, unit: 'percent', numerator: utd, denominator: trDenom, sample_size: trDenom, confidence: conf, score: (50 - utdPct) / 15, label_fa: `تریدپذیری خوب مرگ‌ها (فقط ${utdPct}% بی‌ترید)` });
    }
  } else if (trDenom === 0 || trDenom == null) {
    recordExcluded('untraded_death_pct', 'zero_denominator');
  }

  // 7. Clutches (Phase 1 v1.2.0)
  const tac = pm.tacticalMetrics;
  if (tac && tac.status !== 'unavailable' && tac.clutches) {
    const cAtt = numOrNull(tac.clutches.attempts);
    const cWin = numOrNull(tac.clutches.wins);
    if (cAtt != null && cAtt >= 2 && cWin != null) {
      const cPct = Math.round((cWin / cAtt) * 100);
      const conf = cAtt >= 6 ? 'moderate' : 'low';
      if (cPct >= 50) {
        pushStrength({ metric: 'clutch_win_pct', side_scope: 'overall', value: cPct, unit: 'percent', numerator: cWin, denominator: cAtt, sample_size: cAtt, confidence: conf, score: 1.4 + cWin * 0.4, label_fa: `خونسردی در کلاچ (${cWin}/${cAtt} — ${cPct}%)` });
      } else if (cWin === 0 && cAtt >= 3) {
        pushWeakness({ metric: 'clutch_win_pct', side_scope: 'overall', value: 0, unit: 'percent', numerator: 0, denominator: cAtt, sample_size: cAtt, confidence: conf, score: 1.2 + cAtt * 0.25, label_fa: `از دست رفتن موقعیت‌های کلاچ (۰/${cAtt})` });
      }
    } else if (cAtt === 0) {
      recordExcluded('clutch_win_pct', 'zero_denominator');
    }
  }

  // 8. Early deaths under 20s (Phase 1 v1.2.0)
  if (roundDataReliable && tac && tac.status !== 'unavailable' && tac.early_deaths_under_20s != null && deaths != null && deaths >= 4) {
    const ed = num(tac.early_deaths_under_20s);
    const edPct = Math.round((ed / deaths) * 100);
    if (edPct >= 30) {
      pushWeakness({ metric: 'early_death_pct', side_scope: 'overall', value: edPct, unit: 'percent', numerator: ed, denominator: deaths, sample_size: deaths, confidence: deaths >= 10 ? 'moderate' : 'low', score: edPct / 22, label_fa: `مرگ زودهنگام زیر ۲۰ ثانیه (${ed}/${deaths} — ${edPct}%)` });
    }
  }

  // 9. Flash discipline
  const eb = numOrNull(pm.flashAudit?.enemyBlinds) || 0;
  const tb = numOrNull(pm.flashAudit?.teamBlinds) || 0;
  const sb = numOrNull(pm.flashAudit?.selfBlinds) || 0;
  const totalBlinds = eb + tb + sb;
  if (totalBlinds >= 4) {
    const fPct = Math.round(((tb + sb) / totalBlinds) * 100);
    const conf = totalBlinds >= 10 ? 'moderate' : 'low';
    if (fPct >= 40) {
      pushWeakness({ metric: 'friendly_blind_pct', side_scope: 'overall', value: fPct, unit: 'percent', numerator: tb + sb, denominator: totalBlinds, sample_size: totalBlinds, confidence: conf, score: fPct / 25, label_fa: `نسبت بالای فلش روی خودی/هم‌تیمی (${tb + sb}/${totalBlinds} — ${fPct}%)` });
    } else if (fPct <= 10 && eb >= 4) {
      pushStrength({ metric: 'friendly_blind_pct', side_scope: 'overall', value: fPct, unit: 'percent', numerator: tb + sb, denominator: totalBlinds, sample_size: totalBlinds, confidence: conf, score: 1.0, label_fa: `فلش‌های تمیز و مؤثر (${eb} دشمن، فقط ${fPct}% خودی)` });
    }
  }

  // 10. Unused utility on death (Phase 1 v1.2.0)
  const unused = pm.utilityAudit?.unusedOnDeath;
  if (unused && unused.status !== 'unavailable' && unused.deaths_checked != null && unused.deaths_checked >= 4 && unused.total_unused_count != null) {
    const avgUnused = Math.round((unused.total_unused_count / unused.deaths_checked) * 100) / 100;
    if (avgUnused >= 1.5) {
      pushWeakness({ metric: 'unused_utility_per_death', side_scope: 'overall', value: avgUnused, unit: 'per_death', numerator: unused.total_unused_count, denominator: unused.deaths_checked, sample_size: unused.deaths_checked, confidence: unused.deaths_checked >= 10 ? 'moderate' : 'low', score: avgUnused * 0.9, label_fa: `مردن با نارنجک مصرف‌نشده (میانگین ${avgUnused} در هر مرگ)` });
    }
  }

  // 11. Utility damage per round
  const uDmg = numOrNull(pm.agg?.utility_damage);
  if (pm.utilityAudit?.utilityStatus !== 'unavailable' && rounds != null && rounds >= 5 && uDmg != null) {
    const uDmgPr = Math.round((uDmg / rounds) * 10) / 10;
    if (uDmgPr >= 8.0) {
      pushStrength({ metric: 'utility_damage_per_round', side_scope: 'overall', value: uDmgPr, unit: 'damage_per_round', numerator: uDmg, denominator: rounds, sample_size: rounds, confidence: rounds >= 15 ? 'moderate' : 'low', score: uDmgPr / 6, label_fa: `دمیج یوتیلیتی مؤثر (${uDmg} دمیج — ${uDmgPr}/راند)` });
    }
  }

  // 12. Primary weapon precision (Phase 1 v1.2.0)
  const topRifle = (pm.weaponStats?.weapons || []).find((w) => ['rifle', 'pistol'].includes(w.category) && w.kills >= 4 && w.headshot_pct != null);
  if (topRifle && topRifle.headshot_pct >= 55) {
    pushStrength({ metric: `weapon_hs_${topRifle.weapon_id}`, side_scope: 'overall', value: topRifle.headshot_pct, unit: 'percent', numerator: topRifle.headshot_kills, denominator: topRifle.kills, sample_size: topRifle.kills, confidence: topRifle.kills >= 10 ? 'moderate' : 'low', score: (topRifle.headshot_pct - 40) / 20, label_fa: `دقت هدشات بالا با ${topRifle.display_name} (${topRifle.headshot_pct}% از ${topRifle.kills} کیل)` });
  }

  const cleanOut = (arr) => arr
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ score, ...rest }) => rest);
  const topStrengths = cleanOut(strengths);
  const topWeaknesses = cleanOut(weaknesses);
  const evidenceQuality = !roundDataReliable || (rounds != null && rounds < 6)
    ? 'low'
    : (rounds != null && rounds >= 18 ? 'high' : 'moderate');

  return {
    top_strengths: topStrengths,
    top_weaknesses: topWeaknesses,
    excluded_unavailable_or_zero_denom: excluded,
    evidence_quality: evidenceQuality,
    sample_rounds: rounds != null ? Math.floor(rounds) : 0,
  };
}

function computeDossierCoachingInsights(primaryDoc, dataPlayers = [], dataMatches = [], targetPlayerQuery = '', deepDoc = null, reportDoc = null, locale = 'fa') {
  if (!primaryDoc) return null;
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  const isOverview = primaryDoc.contract === 'cs2-ai-overview';
  const lookup = buildDossierPlayerLookup(primaryDoc, dataPlayers, reportDoc);
  const roster = resolveDossierTeamRoster(primaryDoc, dataPlayers, dataMatches, reportDoc, locale);
  const players = Array.isArray(primaryDoc.players) ? primaryDoc.players : [];
  const tickRate = Math.max(32, Math.round(num(primaryDoc.match?.tick_rate) || 64));
  const tradeWindowTicks = tickRate * 5;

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
    const pName = (lookup.get(String(p.player_id)) || {}).displayName || p.display_name;
    if (tid && teamBuckets.has(tid)) {
      teamBuckets.get(tid).rosterNames.push(pName);
    }
  });

  if (isOverview) {
    const pairCheck = deepDoc ? verifyAiPairConsistency(primaryDoc, deepDoc) : { ok: true, unverified: true };
    if (!pairCheck.ok) {
      return {
        pair_verified: false,
        error: pairCheck.error,
        map_name: primaryDoc.match?.map_name || null,
        quality_status: 'invalid',
        quality_warnings: [pairCheck.error],
      };
    }

    const reportResult = Array.isArray(reportDoc?.results) && reportDoc.results[0] ? reportDoc.results[0] : (reportDoc || {});
    const mvpsBySid = reportResult?.web_preview?.mvps_by_steamid || reportDoc?.web_preview?.mvps_by_steamid || {};
    const scoreboardBySid = reportResult?.web_preview?.scoreboard_by_steamid || reportDoc?.web_preview?.scoreboard_by_steamid || {};

    const deepRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
    const deepRoundByNum = new Map(deepRounds.map((r) => [Number(r.round_number), r]));
    const ovRounds = Array.isArray(primaryDoc.rounds) ? primaryDoc.rounds : [];
    const ovRoundByNum = new Map(ovRounds.map((r) => [Number(r.round_number), r]));
    const allRoundSource = deepRounds.length ? deepRounds : ovRounds;
    const hasNumberedHalf = allRoundSource.some((r) => r?.half != null && Number(r.half) >= 1);
    const isKnifeRoundEntry = (r) => r?.phase === 'knife' || (!deepRounds.length && hasNumberedHalf && r?.half === null);
    const nonKnifeRounds = allRoundSource.filter((r) => !isKnifeRoundEntry(r));
    const roundMetricsReliable = nonKnifeRounds.length > 0 && nonKnifeRounds.every((r) => {
      const dr = deepRoundByNum.get(Number(r.round_number));
      const ovr = ovRoundByNum.get(Number(r.round_number));
      const roundStatus = ovr?.quality_status || r.quality_status || dr?.boundaries?.status || 'unknown';
      return roundStatus === 'valid' && (!dr || dr.boundaries?.status === 'valid');
    });

    const [teamAId, teamBId] = roster.teams.map((t) => t.teamId);
    const rawIdToTeamId = new Map();
    roster.teams.forEach((t) => {
      rawIdToTeamId.set(t.teamId, t.teamId);
      if (t.rawDemoTeamId) rawIdToTeamId.set(t.rawDemoTeamId, t.teamId);
    });
    const mapTeamId = (rawTid) => (rawTid ? (rawIdToTeamId.get(String(rawTid)) || String(rawTid)) : null);

    // Phase 1 v1.2.0 team-level authoritative summaries (absent/null on v1.1.0 documents)
    const teamUtilOverview = primaryDoc.summary?.utility_summary || null;
    const teamUtilV2ByTeamId = new Map();
    if (Array.isArray(teamUtilOverview?.by_team)) {
      teamUtilOverview.by_team.forEach((entry) => {
        const tid = mapTeamId(entry?.team_id);
        if (tid) teamUtilV2ByTeamId.set(tid, entry);
      });
    }
    const matchTacticalV2 = primaryDoc.tactical_metrics || null;
    const teamTacticalV2ByTeamId = new Map();
    if (Array.isArray(matchTacticalV2?.by_team)) {
      matchTacticalV2.by_team.forEach((entry) => {
        const tid = mapTeamId(entry?.team_id);
        if (tid) teamTacticalV2ByTeamId.set(tid, entry);
      });
    }
    const matchEconV2 = primaryDoc.economy_breakdown || null;
    const teamEconV2ByTeamId = new Map();
    if (Array.isArray(matchEconV2?.by_team)) {
      matchEconV2.by_team.forEach((entry) => {
        const tid = mapTeamId(entry?.team_id);
        if (tid) teamEconV2ByTeamId.set(tid, entry);
      });
    }
    const teamSideSplitsV2ByTeamId = new Map();
    if (Array.isArray(primaryDoc.teams)) {
      primaryDoc.teams.forEach((tEntry) => {
        const tid = mapTeamId(tEntry?.team_id);
        if (tid && tEntry?.side_splits && typeof tEntry.side_splits === 'object') {
          teamSideSplitsV2ByTeamId.set(tid, tEntry.side_splits);
        }
      });
    }
    const hasAuthoritativeTeamUtilV2 = Boolean(teamUtilOverview && teamUtilOverview.status !== 'unavailable' && teamUtilV2ByTeamId.size > 0);
    const hasV12UtilitySummary = Boolean(
      (teamUtilOverview && teamUtilOverview.status !== 'unavailable') ||
      players.some((p) => p?.utility_summary && p.utility_summary.status !== 'unavailable')
    );
    const hasV12TacticalMetrics = Boolean(
      (matchTacticalV2 && matchTacticalV2.status !== 'unavailable') ||
      players.some((p) => p?.tactical_metrics && p.tactical_metrics.status !== 'unavailable')
    );
    const hasV12SideSplits = Boolean(
      teamSideSplitsV2ByTeamId.size > 0 ||
      players.some((p) => p?.side_splits && (p.side_splits.CT || p.side_splits.T))
    );
    const hasV12EconomyBreakdown = Boolean(matchEconV2 && matchEconV2.status !== 'unavailable');
    const hasV12WeaponStats = players.some((p) => p?.weapon_stats && p.weapon_stats.status !== 'unavailable');
    const covCalloutsStatus = primaryDoc.coverage?.map_callouts?.status || 'unavailable';
    const hasV12MapCallouts = Boolean(
      covCalloutsStatus === 'available' ||
      covCalloutsStatus === 'partial' ||
      ovRounds.some((r) => Boolean(r?.bomb_plant_callout)) ||
      players.some((p) => (p?.tactical_metrics?.hotspot_kill_callouts?.length || 0) > 0 || (p?.tactical_metrics?.hotspot_death_callouts?.length || 0) > 0)
    );
    const hasKnifePrefix = allRoundSource.some((r) => isKnifeRoundEntry(r));
    const pistolRoundNumbers = [];

    const roundInfoMap = new Map();
    const eventsByRound = new Map();
    const perPlayerRoundMap = new Map(); // pid -> Map(rn -> stats)
    players.forEach((p) => perPlayerRoundMap.set(String(p.player_id), new Map()));
    const tradedVictimEvents = new Set();

    let liveRoundOrdinal = 0;
    nonKnifeRounds.forEach((r) => {
      liveRoundOrdinal += 1;
      const rn = Number(r.round_number);
      const dr = deepRoundByNum.get(rn) || r;
      const ovr = ovRoundByNum.get(rn) || null;
      const sideByTeam = {};
      if (dr.side_by_team && typeof dr.side_by_team === 'object') {
        for (const [k, v] of Object.entries(dr.side_by_team)) {
          const mappedTid = mapTeamId(k);
          if (v === 'CT' || v === 'T') sideByTeam[mappedTid] = v;
        }
      }
      const ctTeamId = Object.keys(sideByTeam).find((k) => sideByTeam[k] === 'CT') || teamAId;
      const tTeamId = Object.keys(sideByTeam).find((k) => sideByTeam[k] === 'T') || (ctTeamId === teamAId ? teamBId : teamAId);
      const wSide = dr?.outcome?.winner_side || ovr?.winner_side || r?.winner_side || null;
      const rawWinnerTid = dr?.outcome?.winner_team_id || ovr?.winner_team_id || r?.winner_team_id || null;
      const winnerTeamId = rawWinnerTid ? mapTeamId(rawWinnerTid) : (wSide === 'CT' ? ctTeamId : wSide === 'T' ? tTeamId : null);
      const reasonRaw = dr?.outcome?.reason || '';
      const reasonLabel = normalizeReasonLabel(reasonRaw, locale);
      const rEvs = Array.isArray(dr.events) ? [...dr.events].sort((a, b) => num(a.tick) - num(b.tick)) : [];
      eventsByRound.set(rn, rEvs);

      const killsInRound = rEvs.filter((e) => e.type === 'kill' && e.data?.credits_player_kill_stat !== false);
      const bombPlanted = rEvs.some((e) => e.type === 'bomb' && (e.data?.event === 'planted' || e.data?.action === 'planted')) || Boolean(ovr?.bomb_plant_callout);
      const bombDefused = rEvs.some((e) => e.type === 'bomb' && (e.data?.event === 'defused' || e.data?.action === 'defused'));
      const firstKill = killsInRound[0] || null;
      const specialTags = Array.isArray(ovr?.economy_special_tags)
        ? ovr.economy_special_tags
        : (Array.isArray(dr?.economy?.special_tags) ? dr.economy.special_tags : []);
      const isPistol = specialTags.includes('pistol_round')
        ? true
        : (specialTags.length > 0 && ovr?.economy_tag_by_team
            ? Object.values(ovr.economy_tag_by_team).includes('pistol')
            : (hasKnifePrefix ? (liveRoundOrdinal === 1 || liveRoundOrdinal === 13) : (rn === 1 || rn === 13)));
      if (isPistol) pistolRoundNumbers.push(rn);
      const isOT = dr.phase === 'overtime' || (ovr?.half != null && ovr.half >= 3) || liveRoundOrdinal >= 25;

      roundInfoMap.set(rn, {
        roundNumber: rn,
        ctTeamId,
        tTeamId,
        sideByTeam,
        wSide,
        winnerTeamId,
        reasonRaw,
        reasonLabel,
        bombPlanted,
        bombDefused,
        isPistol,
        isOT,
        bombPlantCallout: ovr?.bomb_plant_callout || dr?.tactical_summary?.bomb_plant_callout || null,
        economySpecialTags: specialTags,
        clutchSummary: ovr?.clutch_summary || null,
        isTurningPoint: Boolean(ovr?.is_turning_point),
        turningPointReason: ovr?.turning_point_reason || null,
        turningPointScore: numOrNull(ovr?.turning_point_score),
        qualityStatus: ovr?.quality_status || r.quality_status || dr.boundaries?.status || 'valid',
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

        if (firstKill?.actor_id) {
          const fkTeam = roster.playerTeamById.get(String(firstKill.actor_id));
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
          if (String(reasonRaw).includes('defus') || Number(reasonRaw) === 7) ctBucket.winReasons.bomb_defused += 1;
          else if (String(reasonRaw).includes('time') || String(reasonRaw).includes('saved') || Number(reasonRaw) === 12) ctBucket.winReasons.time_expired += 1;
          else ctBucket.winReasons.ct_elim += 1;
        } else if (wSide === 'T') {
          tBucket.roundsWon += 1;
          tBucket.tWon += 1;
          if (isPistol) tBucket.pistolWon += 1;
          if (isOT) tBucket.otWon += 1;
          tBucket._curLossT = 0;
          ctBucket._curLossCT += 1;
          ctBucket.maxLossStreakCT = Math.max(ctBucket.maxLossStreakCT, ctBucket._curLossCT);
          if (String(reasonRaw).includes('exploded') || Number(reasonRaw) === 1) tBucket.winReasons.bomb_exploded += 1;
          else tBucket.winReasons.t_elim += 1;
        }
      }

      // Compute per-player round contributions & trade links from the single canonical event stream
      const ensurePR = (pid) => {
        if (!pid || !perPlayerRoundMap.has(pid)) return null;
        const m = perPlayerRoundMap.get(pid);
        if (!m.has(rn)) {
          const tid = roster.playerTeamById.get(pid);
          const inferredSide = tid && sideByTeam[tid] ? sideByTeam[tid] : null;
          m.set(rn, {
            side: inferredSide,
            kills: 0,
            deaths: 0,
            assists: 0,
            hs: 0,
            dmg: 0,
            dmgRecv: 0,
            ok: 0,
            od: 0,
            tk: 0,
            utilThrown: { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 },
            knifeShots: 0,
          });
        }
        return m.get(rn);
      };

      for (let i = 0; i < killsInRound.length; i++) {
        const k1 = killsInRound[i];
        const v1 = Array.isArray(k1.target_ids) ? k1.target_ids[0] : null;
        for (let j = i + 1; j < killsInRound.length; j++) {
          const k2 = killsInRound[j];
          if (num(k2.tick) - num(k1.tick) > tradeWindowTicks) break;
          const v2 = Array.isArray(k2.target_ids) ? k2.target_ids[0] : null;
          if (v2 && v2 === k1.actor_id && k2.side && k2.side === k1.data?.victim_side) {
            tradedVictimEvents.add(k1);
            const tEntry = ensurePR(String(k2.actor_id));
            if (tEntry) tEntry.tk += 1;
            break;
          }
        }
      }

      rEvs.forEach((ev) => {
        const aPid = ev.actor_id ? String(ev.actor_id) : '';
        const tPids = Array.isArray(ev.target_ids) ? ev.target_ids.map(String) : [];
        if (ev.type === 'kill' && ev.data?.credits_player_kill_stat !== false) {
          const vPid = tPids[0] || '';
          const assPid = ev.data?.assister_id ? String(ev.data.assister_id) : (tPids[1] || '');
          if (aPid && aPid !== vPid) {
            const ae = ensurePR(aPid);
            if (ae) {
              ae.kills += 1;
              if (ev.data?.headshot) ae.hs += 1;
              if (!ae.side && (ev.side === 'CT' || ev.side === 'T')) ae.side = ev.side;
              if (ev === firstKill) ae.ok += 1;
            }
          }
          if (vPid && vPid !== aPid) {
            const ve = ensurePR(vPid);
            if (ve) {
              ve.deaths += 1;
              if (!ve.side && (ev.data?.victim_side === 'CT' || ev.data?.victim_side === 'T')) ve.side = ev.data.victim_side;
              if (ev === firstKill) ve.od += 1;
            }
          }
          if (assPid && assPid !== aPid && assPid !== vPid) {
            const ase = ensurePR(assPid);
            if (ase) ase.assists += 1;
          }
        } else if (ev.type === 'damage') {
          const vPid = tPids[0] || '';
          const aSide = ev.side;
          const vSide = ev.data?.victim_side;
          if (aPid && aPid !== vPid && (!aSide || !vSide || aSide !== vSide)) {
            const dmgVal = num(ev.data?.damage_health ?? ev.data?.damage);
            const ae = ensurePR(aPid);
            if (ae) {
              ae.dmg += dmgVal;
              if (!ae.side && (aSide === 'CT' || aSide === 'T')) ae.side = aSide;
            }
            const ve = ensurePR(vPid);
            if (ve) ve.dmgRecv += dmgVal;
          }
        } else if (ev.type === 'grenade_throw') {
          const uType = classifyUtilityWeapon(ev.weapon_id);
          if (aPid && uType) {
            const ae = ensurePR(aPid);
            if (ae) ae.utilThrown[uType] += 1;
          }
        } else if (ev.type === 'shot' && aPid) {
          const slug = cleanWeaponSlug(ev.weapon_id);
          if (slug.includes('knife') || slug.includes('bayonet') || slug.includes('karambit')) {
            const ae = ensurePR(aPid);
            if (ae) ae.knifeShots += 1;
          }
        }
      });

      // If no shot-level knife or grenade_throw events matched a throw record, count utility_throws without double counting grenade_throw
      if (!rEvs.some((e) => e.type === 'grenade_throw') && Array.isArray(dr.utility_throws)) {
        dr.utility_throws.forEach((ut) => {
          const aPid = ut.player_id ? String(ut.player_id) : '';
          const uType = classifyUtilityWeapon(ut.utility_type);
          if (aPid && uType) {
            const ae = ensurePR(aPid);
            if (ae) ae.utilThrown[uType] += 1;
          }
        });
      }
    });

    const playerMetrics = players.map((p) => {
      const pid = String(p.player_id);
      const info = lookup.get(pid) || {};
      const sid = info.steamid || pid.replace(/^steam:/, '');
      const displayName = info.displayName || p.display_name;
      const teamId = roster.playerTeamById.get(pid) || null;
      const teamName = teamId ? roster.teamNameById.get(teamId) || teamId : (isEn ? 'Unknown' : 'نامشخص');
      const st = p.stats || {};
      const sb = scoreboardBySid[sid] || {};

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
      const pRoundMap = perPlayerRoundMap.get(pid) || new Map();

      nonKnifeRounds.forEach((r) => {
        const rn = Number(r.round_number);
        const rInfo = roundInfoMap.get(rn);
        if (!rInfo) return;
        const pr = pRoundMap.get(rn) || {
          side: teamId && rInfo.sideByTeam[teamId] ? rInfo.sideByTeam[teamId] : null,
          kills: 0, deaths: 0, assists: 0, hs: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, tk: 0,
          utilThrown: { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 },
          knifeShots: 0,
        };
        const side = pr.side === 'CT' || pr.side === 'T' ? pr.side : null;
        const sideBucket = side === 'CT' ? ct : side === 'T' ? t : null;
        if (sideBucket) {
          sideBucket.rounds += 1;
          sideBucket.kills += pr.kills;
          sideBucket.deaths += pr.deaths;
          sideBucket.assists += pr.assists;
          sideBucket.dmg += pr.dmg;
          sideBucket.dmgRecv += pr.dmgRecv;
          sideBucket.ok += pr.ok;
          sideBucket.od += pr.od;
          sideBucket.hs += pr.hs;
          sideBucket.tk += pr.tk;
        }
        if (rInfo.isPistol) {
          pistol.rounds += 1;
          pistol.kills += pr.kills;
          pistol.deaths += pr.deaths;
          pistol.dmg += pr.dmg;
        }
        if (rInfo.isOT) {
          ot.rounds += 1;
          ot.kills += pr.kills;
          ot.deaths += pr.deaths;
          ot.dmg += pr.dmg;
        }
        if (pr.kills === 2) multikills.k2 += 1;
        else if (pr.kills === 3) multikills.k3 += 1;
        else if (pr.kills === 4) multikills.k4 += 1;
        else if (pr.kills >= 5) multikills.k5 += 1;

        if (pr.ok > 0) {
          openKillTotal += 1;
          if (teamId && rInfo.winnerTeamId === teamId) openKillTeamWins += 1;
        }
        if (pr.od > 0) {
          openDeathTotal += 1;
          if (teamId && rInfo.winnerTeamId === teamId) openDeathTeamWins += 1;
        }

        let roundUtilCount = 0;
        Object.entries(pr.utilThrown).forEach(([uKey, uVal]) => {
          utilThrown[uKey] += uVal;
          if (uKey !== 'decoy') {
            roundUtilCount += uVal;
            if (!hasAuthoritativeTeamUtilV2 && teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).utilityThrown[uKey] += uVal;
          }
        });
        if (roundUtilCount === 0) zeroUtilRounds += 1;
        knifeShots += pr.knifeShots;

        roundDigests.push({
          roundNumber: rn,
          side: side || '?',
          wonRound: Boolean(teamId && rInfo.winnerTeamId === teamId),
          kills: pr.kills,
          deaths: pr.deaths,
          damage: pr.dmg,
          openingKill: pr.ok,
          openingDeath: pr.od,
          utilThrown: roundUtilCount,
          reasonLabel: rInfo.reasonLabel,
          impactScore: pr.kills * 2 + (pr.ok ? 1.5 : 0) + pr.tk * 0.8 + pr.dmg / 100 - pr.deaths * 1.1 - pr.od * 1.5,
        });
      });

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

      for (const [rn, rEvs] of eventsByRound.entries()) {
        if (!roundInfoMap.has(rn)) continue;
        rEvs.forEach((ev) => {
          const aPid = ev.actor_id ? String(ev.actor_id) : '';
          const vPid = Array.isArray(ev.target_ids) ? String(ev.target_ids[0] || '') : '';
          if (ev.type === 'kill' && ev.data?.credits_player_kill_stat !== false) {
            if (aPid === pid) {
              const w = cleanWeaponSlug(ev.weapon_id);
              killWeapons[w] = (killWeapons[w] || 0) + 1;
              if (ev.data?.headshot) killHsWeapons[w] = (killHsWeapons[w] || 0) + 1;
            }
            if (vPid === pid) {
              deathsTotal += 1;
              if (tradedVictimEvents.has(ev)) deathsTraded += 1;
              const kw = cleanWeaponSlug(ev.weapon_id);
              killedByWeapons[kw] = (killedByWeapons[kw] || 0) + 1;
              const killerName = resolveDossierActorLabel(aPid, lookup) || aPid;
              if (killerName) killedByPlayers[killerName] = (killedByPlayers[killerName] || 0) + 1;
            }
          } else if (ev.type === 'damage' && aPid === pid && ev.side !== ev.data?.victim_side) {
            const dmgH = num(ev.data?.damage_health ?? ev.data?.damage);
            const w = cleanWeaponSlug(ev.weapon_id);
            if (w.includes('hegrenade')) heDamage += dmgH;
            else if (w.includes('inferno') || w.includes('molotov') || w.includes('incgrenade')) molotovDamage += dmgH;
            const hg = classifyHitgroupBucket(ev.data?.hitgroup);
            if (hg && dmgH > 0) {
              hitgroups[hg] += dmgH;
              hitgroupDmgTotal += dmgH;
            }
          } else if (ev.type === 'blind' && aPid === pid) {
            const dur = num(ev.data?.duration_seconds ?? ev.data?.duration);
            if (vPid === pid) {
              selfBlinds += 1;
              if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).selfBlinds += 1;
            } else if (ev.side && ev.side === ev.data?.victim_side) {
              teamBlinds += 1;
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
      }

      // Phase 1 v1.2.0 per-player authoritative blocks (null/undefined on v1.1.0 documents)
      const pUtilV2 = p.utility_summary && p.utility_summary.status !== 'unavailable' ? p.utility_summary : null;
      const pTacV2 = p.tactical_metrics && typeof p.tactical_metrics === 'object' ? p.tactical_metrics : null;
      const pSideSplitsRaw = p.side_splits && typeof p.side_splits === 'object' ? p.side_splits : null;
      const pSideSplitsV2 = pSideSplitsRaw
        ? {
            CT: normalizePlayerSideStatsV2(pSideSplitsRaw.CT),
            T: normalizePlayerSideStatsV2(pSideSplitsRaw.T),
          }
        : null;
      const pWeaponStatsV2 = normalizePlayerWeaponStatsV2(p.weapon_stats);
      const killHotspots = normalizeCalloutHotspots(pTacV2?.hotspot_kill_callouts, 3);
      const deathHotspots = normalizeCalloutHotspots(pTacV2?.hotspot_death_callouts, 3);

      const effUtilThrown = pUtilV2?.throws
        ? {
            flashbang: pUtilV2.throws.flashbang != null ? num(pUtilV2.throws.flashbang) : utilThrown.flashbang,
            smokegrenade: pUtilV2.throws.smokegrenade != null ? num(pUtilV2.throws.smokegrenade) : utilThrown.smokegrenade,
            hegrenade: pUtilV2.throws.hegrenade != null ? num(pUtilV2.throws.hegrenade) : utilThrown.hegrenade,
            molotov_inc: pUtilV2.throws.molotov_inc != null ? num(pUtilV2.throws.molotov_inc) : utilThrown.molotov_inc,
            decoy: pUtilV2.throws.decoy != null ? num(pUtilV2.throws.decoy) : utilThrown.decoy,
          }
        : utilThrown;
      const effHeDamage = pUtilV2?.he_damage != null ? num(pUtilV2.he_damage) : heDamage;
      const effMolotovDamage = pUtilV2?.molotov_damage != null ? num(pUtilV2.molotov_damage) : molotovDamage;
      const effTotalUtilDamage = pUtilV2?.total_utility_damage != null
        ? num(pUtilV2.total_utility_damage)
        : (st.utility_damage != null ? num(st.utility_damage) : (effHeDamage + effMolotovDamage));

      if (!hasAuthoritativeTeamUtilV2 && teamId && teamBuckets.has(teamId)) {
        teamBuckets.get(teamId).utilityDamage += effTotalUtilDamage;
      }

      const roundsPlayed = Math.max(1, num(st.rounds_played) || nonKnifeRounds.length);
      const totalKills = st.kills != null ? num(st.kills) : (ct.kills + t.kills);
      const totalDeaths = st.deaths != null ? num(st.deaths) : (ct.deaths + t.deaths);
      const totalHsKills = st.headshot_kills != null ? num(st.headshot_kills) : (ct.hs + t.hs);

      const effEnemyBlindsOut = pUtilV2?.enemy_blinds != null
        ? num(pUtilV2.enemy_blinds)
        : (st.enemy_blinds != null && !deepRounds.length ? num(st.enemy_blinds) : enemyBlinds);
      const effTeamBlindsOut = pUtilV2?.team_blinds != null
        ? num(pUtilV2.team_blinds)
        : (st.team_blinds != null && !deepRounds.length ? num(st.team_blinds) : teamBlinds);
      const effSelfBlindsOut = pUtilV2?.self_blinds != null
        ? num(pUtilV2.self_blinds)
        : (st.self_blinds != null && !deepRounds.length ? num(st.self_blinds) : selfBlinds);
      const effEffectiveBlindsOut = pUtilV2?.effective_blinds != null ? num(pUtilV2.effective_blinds) : effectiveEnemyBlinds;
      const effEnemyBlindDurTotal = pUtilV2?.enemy_blind_duration_seconds != null ? num(pUtilV2.enemy_blind_duration_seconds) : enemyBlindDurSum;
      const effTeamBlindDurTotal = pUtilV2?.team_blind_duration_seconds != null ? num(pUtilV2.team_blind_duration_seconds) : null;
      const effFlashAssists = pUtilV2?.flash_assists != null
        ? num(pUtilV2.flash_assists)
        : (sb.flash_assists != null ? num(sb.flash_assists) : null);

      const totalBlinds = effEnemyBlindsOut + effTeamBlindsOut + effSelfBlindsOut;
      const totalUtilCount = effUtilThrown.flashbang + effUtilThrown.smokegrenade + effUtilThrown.hegrenade + effUtilThrown.molotov_inc;
      const okTotal = st.opening_kills != null ? num(st.opening_kills) : (ct.ok + t.ok);
      const odTotal = st.opening_deaths != null ? num(st.opening_deaths) : (ct.od + t.od);
      const tkTotal = st.trade_kills != null ? num(st.trade_kills) : (ct.tk + t.tk);
      const utdTotal = st.untraded_deaths != null ? num(st.untraded_deaths) : Math.max(0, deathsTotal - deathsTraded);
      const deathsDenom = deathsTotal || totalDeaths;

      const formatSide = (b, v2) => {
        // When deep event timeline is absent (overview-only v1.2.0 read), hydrate CT/T from authoritative side_splits
        const useV2 = Boolean(v2 && v2.rounds_played != null && (!deepRounds.length || b.rounds === 0));
        if (useV2) {
          const rPlayed = num(v2.rounds_played);
          const killsV = num(v2.kills);
          const deathsV = num(v2.deaths);
          const okV = num(v2.opening_kills);
          const odV = num(v2.opening_deaths);
          const hsV = num(v2.headshot_kills);
          return {
            rounds: rPlayed,
            roundsWon: numOrNull(v2.rounds_won),
            kills: killsV,
            deaths: deathsV,
            assists: num(v2.assists),
            kd: v2.kd_ratio != null ? Math.round(num(v2.kd_ratio) * 100) / 100 : (deathsV ? Math.round((killsV / deathsV) * 100) / 100 : null),
            adr: v2.adr != null ? Math.round(num(v2.adr) * 10) / 10 : null,
            hsPct: killsV > 0 && v2.headshot_kills != null ? Math.round((hsV / killsV) * 100) : null,
            kastPct: numOrNull(v2.kast_pct),
            openingKills: v2.opening_kills != null ? okV : null,
            openingDeaths: v2.opening_deaths != null ? odV : null,
            openingWinPct: v2.opening_kills != null && v2.opening_deaths != null && okV + odV > 0 ? Math.round((okV / (okV + odV)) * 100) : null,
            tradeKills: numOrNull(v2.trade_kills),
            untradedDeaths: numOrNull(v2.untraded_deaths),
            utilityDamage: numOrNull(v2.utility_damage),
            clutchesWon: numOrNull(v2.clutches_won),
            damageReceivedPerRound: b.rounds ? Math.round((b.dmgRecv / b.rounds) * 10) / 10 : null,
            source: 'side_splits_v2',
          };
        }
        return {
          rounds: b.rounds,
          roundsWon: v2 ? numOrNull(v2.rounds_won) : null,
          kills: b.kills,
          deaths: b.deaths,
          assists: b.assists,
          kd: Math.round((b.deaths ? b.kills / b.deaths : b.kills) * 100) / 100,
          adr: b.rounds ? Math.round((b.dmg / b.rounds) * 10) / 10 : 0,
          hsPct: b.kills ? Math.round((b.hs / b.kills) * 100) : 0,
          kastPct: v2 ? numOrNull(v2.kast_pct) : null,
          openingKills: b.ok,
          openingDeaths: b.od,
          openingWinPct: b.ok + b.od > 0 ? Math.round((b.ok / (b.ok + b.od)) * 100) : null,
          tradeKills: b.tk,
          untradedDeaths: v2 ? numOrNull(v2.untraded_deaths) : null,
          utilityDamage: v2 ? numOrNull(v2.utility_damage) : null,
          clutchesWon: v2 ? numOrNull(v2.clutches_won) : null,
          damageReceivedPerRound: b.rounds ? Math.round((b.dmgRecv / b.rounds) * 10) / 10 : 0,
        };
      };

      const v2Multikills = pTacV2 && pTacV2.status !== 'unavailable' ? normalizeMultiKillRoundsV2(pTacV2.multi_kill_rounds) : null;
      const effMultikills = v2Multikills && v2Multikills['2k'] != null
        ? {
            k2: num(v2Multikills['2k']),
            k3: num(v2Multikills['3k']),
            k4: num(v2Multikills['4k']),
            k5: num(v2Multikills['5k']),
          }
        : multikills;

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

      const topKillWeaponsFromEvents = Object.entries(killWeapons)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([weapon, kills]) => ({
          weapon,
          kills,
          hsPct: kills ? Math.round(((killHsWeapons[weapon] || 0) / kills) * 100) : 0,
        }));
      const topKillWeaponsV2 = pWeaponStatsV2?.weapons
        ?.filter((w) => w.kills > 0)
        .sort((a, b) => b.kills - a.kills || (b.damage_dealt || 0) - (a.damage_dealt || 0))
        .slice(0, 5)
        .map((w) => ({
          weapon: w.display_name || w.weapon_id,
          weapon_id: w.weapon_id,
          category: w.category,
          kills: w.kills,
          hsPct: w.headshot_pct,
          damage: w.damage_dealt,
          shots: w.shots,
          accuracyProxyPct: w.accuracy_proxy_pct,
        })) || [];
      const topKillWeaponsOut = topKillWeaponsV2.length > 0 ? topKillWeaponsV2 : topKillWeaponsFromEvents;
      const clutchesNormV2 = pTacV2 && pTacV2.status !== 'unavailable' ? normalizeClutchSummaryV2(pTacV2.clutches) : null;

      return {
        player_id: pid,
        steamid: sid,
        site_player_id: info.sitePlayerId || null,
        name: displayName,
        teamId,
        teamName,
        agg: {
          rounds_played: roundsPlayed,
          kills: totalKills,
          deaths: totalDeaths,
          assists: st.assists != null ? num(st.assists) : (ct.assists + t.assists),
          kd: Math.round((totalDeaths ? totalKills / totalDeaths : totalKills) * 100) / 100,
          adr: st.adr != null ? Math.round(num(st.adr) * 10) / 10 : Math.round(((ct.dmg + t.dmg) / roundsPlayed) * 10) / 10,
          hs_percent: totalKills > 0 ? Math.min(100, Math.round((totalHsKills / totalKills) * 100)) : 0,
          kast_pct: st.kast_pct != null ? Math.round(num(st.kast_pct)) : null,
          mvps: mvpsBySid[sid] != null ? num(mvpsBySid[sid]) : num(sb.mvps),
          clutches_won: clutchesNormV2?.wins != null ? clutchesNormV2.wins : (sb.clutches_won != null ? num(sb.clutches_won) : null),
          utility_damage: effTotalUtilDamage,
          flash_assists: effFlashAssists,
        },
        ct: formatSide(ct, pSideSplitsV2?.CT),
        t: formatSide(t, pSideSplitsV2?.T),
        openingDuels: {
          kills: okTotal,
          deaths: odTotal,
          diff: okTotal - odTotal,
          winPct: okTotal + odTotal > 0 ? Math.round((okTotal / (okTotal + odTotal)) * 100) : null,
          teamWinPctOnOpeningKill: openKillTotal ? Math.round((openKillTeamWins / openKillTotal) * 100) : null,
          teamWinPctOnOpeningDeath: openDeathTotal ? Math.round((openDeathTeamWins / openDeathTotal) * 100) : null,
        },
        trades: {
          tradeKills: tkTotal,
          deathsTotal: deathsDenom,
          deathsTraded: Math.max(0, deathsDenom - utdTotal),
          untradedDeaths: utdTotal,
          untradedDeathPct: deathsDenom ? Math.round((utdTotal / deathsDenom) * 100) : 0,
        },
        flashAudit: {
          flashesThrown: effUtilThrown.flashbang,
          enemyBlinds: effEnemyBlindsOut,
          effectiveEnemyBlinds: effEffectiveBlindsOut,
          enemyBlindDurationSec: effEnemyBlindsOut > 0 || pUtilV2?.enemy_blind_duration_seconds != null ? Math.round(effEnemyBlindDurTotal * 100) / 100 : null,
          avgEnemyBlindSec: effEnemyBlindsOut > 0 ? Math.round((effEnemyBlindDurTotal / effEnemyBlindsOut) * 100) / 100 : null,
          teamBlinds: effTeamBlindsOut,
          teamBlindDurationSec: effTeamBlindDurTotal != null ? Math.round(effTeamBlindDurTotal * 100) / 100 : null,
          selfBlinds: effSelfBlindsOut,
          friendlyBlindPct: totalBlinds ? Math.round(((effTeamBlindsOut + effSelfBlindsOut) / totalBlinds) * 100) : 0,
          flashAssists: effFlashAssists,
        },
        utilityAudit: {
          ...effUtilThrown,
          totalUtilThrown: totalUtilCount,
          utilPer10Rounds: Math.round((totalUtilCount / roundsPlayed) * 100) / 10,
          zeroUtilRounds,
          zeroUtilRoundsPct: Math.round((zeroUtilRounds / roundsPlayed) * 100),
          heDamage: effHeDamage,
          molotovDamage: effMolotovDamage,
          teamUtilityDamage: numOrNull(pUtilV2?.team_utility_damage),
          unusedOnDeath: pUtilV2?.unused_utility_on_death || null,
          deduplicationMethod: pUtilV2?.deduplication_method || null,
          utilityStatus: p.utility_summary?.status || (deepRounds.length ? 'limited' : 'unavailable'),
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
          topKillWeapons: topKillWeaponsOut,
          killedByWeapons: Object.entries(killedByWeapons)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([weapon, count]) => ({ weapon, count })),
          mostKilledByOpponent: Object.entries(killedByPlayers)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([opponent, count]) => ({ opponent, count })),
          weaponStatsStatus: pWeaponStatsV2?.status || 'unavailable',
          shotsAvailable: Boolean(pWeaponStatsV2?.shots_available),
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
          multikills: effMultikills,
        },
        notableRounds: { bestRounds, costlyRounds },
        // Phase 1 v1.2.0 structured sections (null when absent on v1.1.0)
        utilitySummaryV2: p.utility_summary || null,
        tacticalMetrics: pTacV2
          ? {
              status: pTacV2.status || 'unavailable',
              clutches: clutchesNormV2,
              multi_kill_rounds: v2Multikills,
              early_deaths_under_20s: numOrNull(pTacV2.early_deaths_under_20s),
              early_death_pct: numOrNull(pTacV2.early_death_pct),
              post_plant_kills: numOrNull(pTacV2.post_plant_kills),
              post_plant_deaths: numOrNull(pTacV2.post_plant_deaths),
              hotspot_kill_callouts: killHotspots,
              hotspot_death_callouts: deathHotspots,
              limitation: pTacV2.limitation || null,
            }
          : null,
        sideSplits: pSideSplitsV2,
        weaponStats: pWeaponStatsV2,
        callouts: (killHotspots.length || deathHotspots.length)
          ? { killHotspots, deathHotspots }
          : null,
      };
    });

    const teamsReport = Array.from(teamBuckets.values()).map((tb) => {
      const tUtilV2 = teamUtilV2ByTeamId.get(tb.teamId) || null;
      const tTacV2 = teamTacticalV2ByTeamId.get(tb.teamId) || null;
      const tEconV2 = teamEconV2ByTeamId.get(tb.teamId) || null;
      const tSideV2 = teamSideSplitsV2ByTeamId.get(tb.teamId) || null;
      const ctSplit = tSideV2?.CT || null;
      const tSplit = tSideV2?.T || null;

      const useTeamSideV2CT = Boolean(ctSplit && ctSplit.rounds_played != null && (!deepRounds.length || tb.ctPlayed === 0));
      const useTeamSideV2T = Boolean(tSplit && tSplit.rounds_played != null && (!deepRounds.length || tb.tPlayed === 0));

      const ctPlayedOut = useTeamSideV2CT ? num(ctSplit.rounds_played) : tb.ctPlayed;
      const ctWonOut = useTeamSideV2CT ? num(ctSplit.rounds_won) : tb.ctWon;
      const tPlayedOut = useTeamSideV2T ? num(tSplit.rounds_played) : tb.tPlayed;
      const tWonOut = useTeamSideV2T ? num(tSplit.rounds_won) : tb.tWon;

      const postPlantObj = tTacV2?.post_plant || null;
      const tPlantsOut = postPlantObj?.t_plants != null ? num(postPlantObj.t_plants) : tb.bombPlants;
      const tPostWinsOut = postPlantObj?.t_post_plant_wins != null ? num(postPlantObj.t_post_plant_wins) : (useTeamSideV2T && tSplit.post_plant_rounds_won != null ? num(tSplit.post_plant_rounds_won) : tb.postPlantWins);
      const tPostWinPctOut = postPlantObj?.t_post_plant_win_pct != null ? num(postPlantObj.t_post_plant_win_pct) : (tPlantsOut ? Math.round((tPostWinsOut / tPlantsOut) * 100) : null);
      const ctRetakeAttOut = postPlantObj?.ct_retake_attempts != null ? num(postPlantObj.ct_retake_attempts) : tb.enemyPlantedAgainstCT;
      const ctRetakeWinsOut = postPlantObj?.ct_retake_wins != null ? num(postPlantObj.ct_retake_wins) : (useTeamSideV2CT && ctSplit.retakes_won != null ? num(ctSplit.retakes_won) : tb.ctRetakeWins);
      const ctRetakeWinPctOut = postPlantObj?.ct_retake_win_pct != null ? num(postPlantObj.ct_retake_win_pct) : (ctRetakeAttOut ? Math.round((ctRetakeWinsOut / ctRetakeAttOut) * 100) : null);

      const utilOut = tUtilV2 && tUtilV2.throws
        ? {
            flashbang: tUtilV2.throws.flashbang != null ? num(tUtilV2.throws.flashbang) : tb.utilityThrown.flashbang,
            smokegrenade: tUtilV2.throws.smokegrenade != null ? num(tUtilV2.throws.smokegrenade) : tb.utilityThrown.smokegrenade,
            hegrenade: tUtilV2.throws.hegrenade != null ? num(tUtilV2.throws.hegrenade) : tb.utilityThrown.hegrenade,
            molotov_inc: tUtilV2.throws.molotov_inc != null ? num(tUtilV2.throws.molotov_inc) : tb.utilityThrown.molotov_inc,
            decoy: numOrNull(tUtilV2.throws.decoy),
            total: numOrNull(tUtilV2.throws.total),
            utilityDamage: tUtilV2.total_utility_damage != null ? num(tUtilV2.total_utility_damage) : tb.utilityDamage,
            heDamage: numOrNull(tUtilV2.he_damage),
            molotovDamage: numOrNull(tUtilV2.molotov_damage),
            flashAssists: numOrNull(tUtilV2.flash_assists),
            effectiveBlinds: numOrNull(tUtilV2.effective_blinds),
            enemyBlinds: tUtilV2.enemy_blinds != null ? num(tUtilV2.enemy_blinds) : tb.enemyBlinds,
            teamBlinds: tUtilV2.team_blinds != null ? num(tUtilV2.team_blinds) : tb.teamBlinds,
            selfBlinds: tb.selfBlinds,
            unusedOnDeath: numOrNull(tUtilV2.total_unused_on_death),
            friendlyBlindPct: (() => {
              const eb = tUtilV2.enemy_blinds != null ? num(tUtilV2.enemy_blinds) : tb.enemyBlinds;
              const tmb = tUtilV2.team_blinds != null ? num(tUtilV2.team_blinds) : tb.teamBlinds;
              const sb2 = tb.selfBlinds;
              return eb + tmb + sb2 > 0 ? Math.round(((tmb + sb2) / (eb + tmb + sb2)) * 100) : null;
            })(),
            status: teamUtilOverview?.status || 'available',
          }
        : {
            ...tb.utilityThrown,
            utilityDamage: tb.utilityDamage,
            enemyBlinds: tb.enemyBlinds,
            teamBlinds: tb.teamBlinds,
            selfBlinds: tb.selfBlinds,
            friendlyBlindPct:
              tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds > 0
                ? Math.round(((tb.teamBlinds + tb.selfBlinds) / (tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds)) * 100)
                : 0,
          };

      return {
        teamId: tb.teamId,
        teamName: tb.teamName,
        officialScore: tb.officialScore,
        roundsWonFromEvents: tb.roundsWon,
        roster: tb.rosterNames,
        ctSide: {
          played: ctPlayedOut,
          won: ctWonOut,
          winPct: ctPlayedOut ? Math.round((ctWonOut / ctPlayedOut) * 100) : (useTeamSideV2CT ? numOrNull(ctSplit.win_pct) : 0),
          maxLossStreak: tb.maxLossStreakCT,
          enemyPlantsFaced: ctRetakeAttOut,
          retakeWins: ctRetakeWinsOut,
          retakeWinPct: ctRetakeWinPctOut,
          defuses: tb.ctDefuses,
        },
        tSide: {
          played: tPlayedOut,
          won: tWonOut,
          winPct: tPlayedOut ? Math.round((tWonOut / tPlayedOut) * 100) : (useTeamSideV2T ? numOrNull(tSplit.win_pct) : 0),
          maxLossStreak: tb.maxLossStreakT,
          bombPlants: tPlantsOut,
          postPlantWins: tPostWinsOut,
          postPlantWinPct: tPostWinPctOut,
        },
        pistolRounds: { played: tb.pistolPlayed, won: tb.pistolWon },
        overtimeRounds: tb.otPlayed ? { played: tb.otPlayed, won: tb.otWon } : null,
        openingKillConversion: {
          openingKills: tb.openingKills,
          roundsWonAfterOpeningKill: tb.openingKillRoundWins,
          conversionPct: tb.openingKills ? Math.round((tb.openingKillRoundWins / tb.openingKills) * 100) : null,
        },
        utilitySummary: utilOut,
        winReasons: tb.winReasons,
        // Phase 1 v1.2.0 team tactical, economy & side split summaries (null when absent on v1.1.0)
        sideSplitsV2: tSideV2 || null,
        tacticalSummary: tTacV2
          ? {
              clutches: normalizeClutchSummaryV2(tTacV2.clutches),
              man_advantage: tTacV2.man_advantage || null,
              man_disadvantage: tTacV2.man_disadvantage || null,
              multi_kill_rounds: normalizeMultiKillRoundsV2(tTacV2.multi_kill_rounds),
              early_deaths_under_20s: numOrNull(tTacV2.early_deaths_under_20s),
              post_plant: tTacV2.post_plant || null,
            }
          : null,
        economySummary: normalizeTeamEconomySummaryV2(tEconV2),
      };
    });

    const resolveTeamName = (rawTid) => {
      const tid = mapTeamId(rawTid);
      return tid ? (roster.teamNameById.get(tid) || roster.teamNameById.get(String(rawTid)) || tid) : null;
    };

    const turningPointsRaw = Array.isArray(matchTacticalV2?.turning_points) && matchTacticalV2.turning_points.length
      ? matchTacticalV2.turning_points
      : ovRounds
          .filter((r) => Boolean(r?.is_turning_point))
          .sort((a, b) => num(b.turning_point_score) - num(a.turning_point_score) || num(a.round_number) - num(b.round_number))
          .map((r) => ({
            round_id: r.round_id,
            round_number: r.round_number,
            winner_team_id: r.winner_team_id,
            winner_side: r.winner_side,
            reason: r.turning_point_reason || (isEn ? 'Turning point round' : 'راند چرخشی'),
            tags: [],
            swing_score: r.turning_point_score,
            key_event_ids: r.key_event_ids || [],
          }));
    const turningPointsOut = turningPointsRaw.map((tp) => {
      const ovr = ovRoundByNum.get(Number(tp.round_number));
      return {
        round_id: tp.round_id || ovr?.round_id || null,
        round_number: Number(tp.round_number),
        winner_team_id: mapTeamId(tp.winner_team_id),
        winner_team_name: resolveTeamName(tp.winner_team_id),
        winner_side: tp.winner_side || null,
        reason: tp.reason,
        tags: Array.isArray(tp.tags) ? tp.tags : [],
        swing_score: numOrNull(tp.swing_score),
        bomb_plant_callout: ovr?.bomb_plant_callout || null,
        key_event_ids: Array.isArray(tp.key_event_ids) ? tp.key_event_ids : [],
      };
    });

    const economyOverviewOut = matchEconV2
      ? {
          status: matchEconV2.status || 'unavailable',
          key_economy_rounds: Array.isArray(matchEconV2.key_economy_rounds)
            ? matchEconV2.key_economy_rounds.map((kr) => ({
                round_id: kr.round_id,
                round_number: Number(kr.round_number),
                tag: kr.tag,
                team_id: mapTeamId(kr.team_id),
                team_name: resolveTeamName(kr.team_id),
                winner_team_id: mapTeamId(kr.winner_team_id),
                winner_team_name: resolveTeamName(kr.winner_team_id),
                team_equipment_values: kr.team_equipment_values || null,
              }))
            : [],
          limitation: matchEconV2.limitation || null,
        }
      : null;

    const utilityOverviewOut = teamUtilOverview
      ? {
          status: teamUtilOverview.status || 'unavailable',
          total_throws: teamUtilOverview.total_throws || null,
          deduplication_method: teamUtilOverview.deduplication_method || null,
          limitation: teamUtilOverview.limitation || null,
        }
      : null;

    const tacticalOverviewOut = matchTacticalV2
      ? {
          status: matchTacticalV2.status || 'unavailable',
          turning_points: turningPointsOut,
          limitation: matchTacticalV2.limitation || null,
        }
      : (turningPointsOut.length ? { status: 'available', turning_points: turningPointsOut, limitation: null } : null);

    const bombPlantCalloutsByRound = ovRounds
      .filter((r) => Boolean(r?.bomb_plant_callout))
      .map((r) => ({ round_number: Number(r.round_number), area_callout: r.bomb_plant_callout }));
    const mapCalloutsOverviewOut = {
      status: hasV12MapCallouts ? (covCalloutsStatus !== 'unavailable' ? covCalloutsStatus : 'partial') : 'unavailable',
      callout_mapping_version: deepDoc?.coordinate_system?.callout_mapping_version || null,
      bomb_plant_callouts_by_round: bombPlantCalloutsByRound,
      top_match_kill_areas: aggregateCalloutHotspots(players, 'hotspot_kill_callouts', 5),
      top_match_death_areas: aggregateCalloutHotspots(players, 'hotspot_death_callouts', 5),
    };

    const targetObj = targetPlayerQuery ? matchDossierPlayer(primaryDoc, targetPlayerQuery, dataPlayers, reportDoc) : null;
    const precomputedByPid = new Map();
    if (primaryDoc.coaching_metrics && Array.isArray(primaryDoc.coaching_metrics.player_metrics)) {
      primaryDoc.coaching_metrics.player_metrics.forEach((entry) => {
        if (entry?.player_id) precomputedByPid.set(String(entry.player_id), entry);
      });
    }
    const enrichedPlayerMetrics = playerMetrics.map((m) => ({
      ...m,
      coachingSignals: buildPlayerCoachingSignals(m, precomputedByPid.get(String(m.player_id)) || null, roundMetricsReliable),
    }));
    const targetMetrics = targetObj ? enrichedPlayerMetrics.find((m) => m.player_id === String(targetObj.player_id)) || null : null;
    const persistedCoachingMetrics = primaryDoc.coaching_metrics && Array.isArray(primaryDoc.coaching_metrics.player_metrics)
      ? {
          schema_version: primaryDoc.coaching_metrics.schema_version || null,
          calculator_version: primaryDoc.coaching_metrics.calculator_version || null,
          player_metrics: primaryDoc.coaching_metrics.player_metrics.filter((entry) =>
            !targetObj || String(entry.player_id) === String(targetObj.player_id)
          ),
        }
      : null;
    const cov = primaryDoc.coverage || {};
    const qStatus = primaryDoc.quality?.status || 'valid';
    const qWarnings = Array.isArray(primaryDoc.quality?.warnings) ? primaryDoc.quality.warnings : [];
    const failedChecks = (Array.isArray(primaryDoc.quality?.checks) ? primaryDoc.quality.checks : []).filter((c) => c.status === 'failed' || c.status === 'warning');
    const unavailableList = [isEn ? 'Team voice communications (Voice Comms)' : 'صدای تیمی و ارتباطات صوتی (Voice Comms)'];
    if (cov.player_positions?.status !== 'available') {
      unavailableList.push(isEn ? 'Exact tick-by-tick player positions & crosshair/POV angles (POV / Snapshots unavailable)' : 'مختصات دقیق لحظه‌به‌لحظه و زاویه دید/کراس‌هیر بازیکن (POV / Snapshots unavailable)');
    } else {
      unavailableList.push(isEn ? 'Exact real-time crosshair placement and player intent cannot be inferred conclusively from snapshots' : 'کراس‌هیر دقیق لحظه‌ای و دلیل نیت بازیکن قابل استنباط قطعی از اسنپ‌شات نیست');
    }
    if (cov.economy?.status === 'unavailable' || cov.economy?.status === 'not_requested') {
      unavailableList.push(isEn ? 'Round economy values & buy data were not extracted in this demo (null does not mean zero)' : 'ارزش اکونومی و خریدهای راند در این دمو استخراج نشده است (null به معنی صفر نیست)');
    }
    if (cov.utility_paths?.status === 'unavailable' || cov.utility_paths?.status === 'not_requested') {
      unavailableList.push(isEn ? 'Grenade trajectory paths (utility_paths) are not recorded in this demo' : 'مسیر حرکتی نارنجک‌ها (utility_paths) در این دمو ثبت نشده است');
    }
    if (cov.grenade_throws?.status !== 'available' && cov.grenade_throws?.status !== 'complete') {
      unavailableList.push(isEn ? 'Total grenade throw counts (grenade_throws) cannot be used definitively without full projectile deduplication' : 'تعداد کل پرتاب نارنجک‌ها (grenade_throws) بدون یکتاسازی کامل قابل استناد قطعی نیست');
    }
    if (!hasV12MapCallouts) {
      unavailableList.push(isEn ? 'Map callout zone names (area_callout) are unavailable in this demo' : 'نام مناطق مپ (area_callout) در این دمو در دسترس نیست');
    }

    return {
      contract_version: primaryDoc.contract_version || null,
      pair_verified: deepDoc ? true : null,
      quality_status: qStatus,
      quality_warnings: qWarnings,
      failed_checks: failedChecks,
      coverage: cov,
      map_name: primaryDoc.match?.map_name || null,
      site_match_id: primaryDoc.match?.site_match_id || null,
      round_count: nonKnifeRounds.length,
      pistol_round_numbers: pistolRoundNumbers,
      round_derived_metrics_reliable: roundMetricsReliable,
      team_score: primaryDoc.match?.team_score || null,
      data_coverage_and_limits: {
        non_knife_rounds_analyzed: nonKnifeRounds.length,
        tick_rate: tickRate,
        deep_loaded: Boolean(deepDoc),
        economy_status: cov.economy?.status || 'unavailable',
        economy_breakdown_status: matchEconV2?.status || 'unavailable',
        snapshots_status: cov.player_positions?.status || 'unavailable',
        shots_status: cov.shots?.status || 'unavailable',
        utility_paths_status: cov.utility_paths?.status || 'unavailable',
        grenade_throws_status: cov.grenade_throws?.status || 'unavailable',
        map_callouts_status: mapCalloutsOverviewOut.status,
        has_v12_utility_summary: hasV12UtilitySummary,
        has_v12_tactical_metrics: hasV12TacticalMetrics,
        has_v12_side_splits: hasV12SideSplits,
        has_v12_economy_breakdown: hasV12EconomyBreakdown,
        has_v12_weapon_stats: hasV12WeaponStats,
        has_v12_map_callouts: hasV12MapCallouts,
        unavailable_in_demo: unavailableList,
      },
      teams_tactical_report: teamsReport,
      utility_overview: utilityOverviewOut,
      tactical_overview: tacticalOverviewOut,
      economy_overview: economyOverviewOut,
      turning_points: turningPointsOut,
      map_callouts_overview: mapCalloutsOverviewOut,
      ...(persistedCoachingMetrics ? { precomputed_coaching_metrics: persistedCoachingMetrics } : {}),
      ...(targetMetrics
        ? {
            focused_player_coaching: targetMetrics,
            all_players_compact: enrichedPlayerMetrics.map((m) => ({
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
              ...(m.tacticalMetrics?.clutches?.wins != null ? { clutches_won: m.tacticalMetrics.clutches.wins } : {}),
              ...(m.tacticalMetrics?.early_deaths_under_20s != null ? { early_deaths: m.tacticalMetrics.early_deaths_under_20s } : {}),
              ...(m.utilityAudit.unusedOnDeath?.total_unused_count != null ? { unused_util_on_death: m.utilityAudit.unusedOnDeath.total_unused_count } : {}),
              ...(m.callouts?.killHotspots?.[0] ? { top_kill_area: m.callouts.killHotspots[0].area_callout } : {}),
              ...(m.callouts?.deathHotspots?.[0] ? { top_death_area: m.callouts.deathHotspots[0].area_callout } : {}),
              ...(m.aimAndWeapons.topKillWeapons?.[0] ? { top_weapon: m.aimAndWeapons.topKillWeapons[0].weapon } : {}),
              ...(m.coachingSignals?.top_strengths?.[0] ? { top_strength: m.coachingSignals.top_strengths[0].metric } : {}),
              ...(m.coachingSignals?.top_weaknesses?.[0] ? { top_weakness: m.coachingSignals.top_weaknesses[0].metric } : {}),
            })),
          }
        : {
            players_coaching_profiles: enrichedPlayerMetrics,
          }),
    };
  }

  // Legacy cs2-match-dossier path
  const dossier = primaryDoc;
  const rounds = (Array.isArray(dossier.rounds) ? dossier.rounds : []).filter((r) => !r?.result?.is_knife_round);
  const timeline = Array.isArray(dossier.event_timeline) ? dossier.event_timeline : [];
  const roundInfoMap = new Map();
  const eventsByRound = new Map();
  timeline.forEach((ev) => {
    const rn = Number(ev?.round_number);
    if (!Number.isFinite(rn) || rn <= 0) return;
    if (!eventsByRound.has(rn)) eventsByRound.set(rn, []);
    eventsByRound.get(rn).push(ev);
  });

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
      if (isPistol) { ctBucket.pistolPlayed += 1; tBucket.pistolPlayed += 1; }
      if (isOT) { ctBucket.otPlayed += 1; tBucket.otPlayed += 1; }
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
        ctBucket.roundsWon += 1; ctBucket.ctWon += 1;
        if (isPistol) ctBucket.pistolWon += 1;
        if (isOT) ctBucket.otWon += 1;
        ctBucket._curLossCT = 0; tBucket._curLossT += 1;
        tBucket.maxLossStreakT = Math.max(tBucket.maxLossStreakT, tBucket._curLossT);
        if (reasonCode === 7) ctBucket.winReasons.bomb_defused += 1;
        else if (reasonCode === 12) ctBucket.winReasons.time_expired += 1;
        else ctBucket.winReasons.ct_elim += 1;
      } else if (wSide === 'T') {
        tBucket.roundsWon += 1; tBucket.tWon += 1;
        if (isPistol) tBucket.pistolWon += 1;
        if (isOT) tBucket.otWon += 1;
        tBucket._curLossT = 0; ctBucket._curLossCT += 1;
        ctBucket.maxLossStreakCT = Math.max(ctBucket.maxLossStreakCT, ctBucket._curLossCT);
        if (reasonCode === 1) tBucket.winReasons.bomb_exploded += 1;
        else tBucket.winReasons.t_elim += 1;
      }
    }
  });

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

      const rk = num(st.kills), rd = num(st.deaths), ra = num(st.assists), rdmg = num(st.damage_dealt);
      const rrecv = num(st.damage_received), rok = num(st.opening_kills), rod = num(st.opening_deaths), rhs = num(st.headshot_kills), rtk = num(st.trade_kills);
      if (sideBucket) {
        sideBucket.rounds += 1; sideBucket.kills += rk; sideBucket.deaths += rd; sideBucket.assists += ra;
        sideBucket.dmg += rdmg; sideBucket.dmgRecv += rrecv; sideBucket.ok += rok; sideBucket.od += rod; sideBucket.hs += rhs; sideBucket.tk += rtk;
      }
      if (rInfo.isPistol) { pistol.rounds += 1; pistol.kills += rk; pistol.deaths += rd; pistol.dmg += rdmg; }
      if (rInfo.isOT) { ot.rounds += 1; ot.kills += rk; ot.deaths += rd; ot.dmg += rdmg; }
      multikills.k2 += num(st['2k_rounds']); multikills.k3 += num(st['3k_rounds']); multikills.k4 += num(st['4k_rounds']); multikills.k5 += num(st['5k_rounds']);
      if (rok > 0) { openKillTotal += 1; if (teamId && rInfo.winnerTeamId === teamId) openKillTeamWins += 1; }
      if (rod > 0) { openDeathTotal += 1; if (teamId && rInfo.winnerTeamId === teamId) openDeathTeamWins += 1; }

      let roundUtilCount = 0;
      const sbw = st.shots_by_weapon || {};
      Object.entries(sbw).forEach(([wName, cnt]) => {
        const c = num(cnt);
        if (!c) return;
        const slug = cleanWeaponSlug(wName);
        if (slug.includes('knife') || slug.includes('bayonet') || slug.includes('karambit')) knifeShots += c;
        const uType = classifyUtilityWeapon(wName);
        if (uType) { utilThrown[uType] += c; if (uType !== 'decoy') roundUtilCount += c; }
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
        kills: rk, deaths: rd, damage: rdmg, openingKill: rok, openingDeath: rod, utilThrown: roundUtilCount,
        reasonLabel: rInfo.reasonLabel,
        impactScore: rk * 2 + (rok ? 1.5 : 0) + rtk * 0.8 + rdmg / 100 - rd * 1.1 - rod * 1.5,
      });
    });

    const killWeapons = {}, killHsWeapons = {}, killedByWeapons = {}, killedByPlayers = {};
    const hitgroups = { head: 0, chest: 0, stomach: 0, limb: 0 };
    let hitgroupDmgTotal = 0, heDamage = 0, molotovDamage = 0, deathsTotal = 0, deathsTraded = 0;
    let enemyBlinds = 0, effectiveEnemyBlinds = 0, enemyBlindDurSum = 0, teamBlinds = 0, selfBlinds = 0;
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
        if (hg && dmgH > 0) { hitgroups[hg] += dmgH; hitgroupDmgTotal += dmgH; }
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
          enemyBlinds += 1; enemyBlindDurSum += dur;
          if (dur >= 1.2) effectiveEnemyBlinds += 1;
          if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).enemyBlinds += 1;
        }
      }
    });

    if (teamId && teamBuckets.has(teamId)) {
      teamBuckets.get(teamId).utilityDamage += num(agg.utility_damage) || (heDamage + molotovDamage);
    }

    const roundsPlayed = Math.max(1, rounds.length || num(agg.rounds_played));
    const totalKills = num(agg.kills), totalDeaths = num(agg.deaths);
    const totalBlinds = enemyBlinds + teamBlinds + selfBlinds;
    const totalUtilCount = utilThrown.flashbang + utilThrown.smokegrenade + utilThrown.hegrenade + utilThrown.molotov_inc;
    const formatSide = (b) => ({
      rounds: b.rounds, kills: b.kills, deaths: b.deaths, assists: b.assists,
      kd: Math.round((b.deaths ? b.kills / b.deaths : b.kills) * 100) / 100,
      adr: b.rounds ? Math.round((b.dmg / b.rounds) * 10) / 10 : 0,
      hsPct: b.kills ? Math.round((b.hs / b.kills) * 100) : 0,
      openingKills: b.ok, openingDeaths: b.od,
      openingWinPct: b.ok + b.od > 0 ? Math.round((b.ok / (b.ok + b.od)) * 100) : null,
      tradeKills: b.tk,
      damageReceivedPerRound: b.rounds ? Math.round((b.dmgRecv / b.rounds) * 10) / 10 : 0,
    });

    const sortedRounds = [...roundDigests].sort((a, b) => b.impactScore - a.impactScore);
    const bestRounds = sortedRounds.slice(0, 3).map((r) => ({
      roundNumber: r.roundNumber, side: r.side, wonRound: r.wonRound, kills: r.kills, deaths: r.deaths, damage: r.damage, openingKill: r.openingKill,
    }));
    const costlyRounds = [...roundDigests]
      .sort((a, b) => {
        const aCost = (a.openingDeath ? 3 : 0) + (teamBlindRounds[a.roundNumber] || 0) * 1.4 + (a.deaths && !a.kills ? 1.5 : 0) - a.kills;
        const bCost = (b.openingDeath ? 3 : 0) + (teamBlindRounds[b.roundNumber] || 0) * 1.4 + (b.deaths && !b.kills ? 1.5 : 0) - b.kills;
        return bCost - aCost || a.impactScore - b.impactScore;
      })
      .slice(0, 3)
      .map((r) => ({
        roundNumber: r.roundNumber, side: r.side, wonRound: r.wonRound, kills: r.kills, deaths: r.deaths,
        openingDeath: r.openingDeath, teamBlindsInRound: teamBlindRounds[r.roundNumber] || 0, utilThrown: r.utilThrown, reasonLabel: r.reasonLabel,
      }));

    return {
      player_id: pid, steamid: String(p.steamid || ''), site_player_id: p.site_player_id || null,
      name: displayName, teamId, teamName,
      agg: {
        rounds_played: roundsPlayed, kills: totalKills, deaths: totalDeaths, assists: num(agg.assists),
        kd: Math.round((totalDeaths ? totalKills / totalDeaths : totalKills) * 100) / 100,
        adr: Math.round(num(agg.adr) * 10) / 10, hs_percent: Math.round(num(agg.hs_percent)),
        kast_pct: agg.kast != null ? Math.round(num(agg.kast) <= 1 ? num(agg.kast) * 100 : num(agg.kast)) : null,
        mvps: num(agg.mvps), clutches_won: num(agg.clutches_won), utility_damage: num(agg.utility_damage), flash_assists: num(agg.flash_assists),
      },
      ct: formatSide(ct), t: formatSide(t),
      openingDuels: {
        kills: ct.ok + t.ok, deaths: ct.od + t.od, diff: ct.ok + t.ok - (ct.od + t.od),
        winPct: ct.ok + t.ok + ct.od + t.od > 0 ? Math.round(((ct.ok + t.ok) / (ct.ok + t.ok + ct.od + t.od)) * 100) : null,
        teamWinPctOnOpeningKill: openKillTotal ? Math.round((openKillTeamWins / openKillTotal) * 100) : null,
        teamWinPctOnOpeningDeath: openDeathTotal ? Math.round((openDeathTeamWins / openDeathTotal) * 100) : null,
      },
      trades: {
        tradeKills: ct.tk + t.tk, deathsTotal, deathsTraded,
        untradedDeaths: Math.max(0, deathsTotal - deathsTraded),
        untradedDeathPct: deathsTotal ? Math.round(((deathsTotal - deathsTraded) / deathsTotal) * 100) : 0,
      },
      flashAudit: {
        flashesThrown: utilThrown.flashbang, enemyBlinds, effectiveEnemyBlinds,
        avgEnemyBlindSec: enemyBlinds ? Math.round((enemyBlindDurSum / enemyBlinds) * 100) / 100 : 0,
        teamBlinds, selfBlinds,
        friendlyBlindPct: totalBlinds ? Math.round(((teamBlinds + selfBlinds) / totalBlinds) * 100) : 0,
        flashAssists: num(agg.flash_assists),
      },
      utilityAudit: {
        ...utilThrown, totalUtilThrown: totalUtilCount,
        utilPer10Rounds: Math.round((totalUtilCount / roundsPlayed) * 100) / 10,
        zeroUtilRounds, zeroUtilRoundsPct: Math.round((zeroUtilRounds / roundsPlayed) * 100),
        heDamage, molotovDamage, knifeShots,
      },
      aimAndWeapons: {
        hitgroupDamagePct: hitgroupDmgTotal
          ? { head: Math.round((hitgroups.head / hitgroupDmgTotal) * 100), chest: Math.round((hitgroups.chest / hitgroupDmgTotal) * 100), stomach: Math.round((hitgroups.stomach / hitgroupDmgTotal) * 100), limb: Math.round((hitgroups.limb / hitgroupDmgTotal) * 100) }
          : null,
        topKillWeapons: Object.entries(killWeapons).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([weapon, kills]) => ({ weapon, kills, hsPct: kills ? Math.round(((killHsWeapons[weapon] || 0) / kills) * 100) : 0 })),
        killedByWeapons: Object.entries(killedByWeapons).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([weapon, count]) => ({ weapon, count })),
        mostKilledByOpponent: Object.entries(killedByPlayers).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([opponent, count]) => ({ opponent, count })),
      },
      phases: {
        pistol: { rounds: pistol.rounds, kills: pistol.kills, deaths: pistol.deaths, adr: pistol.rounds ? Math.round((pistol.dmg / pistol.rounds) * 10) / 10 : 0 },
        overtime: ot.rounds ? { rounds: ot.rounds, kills: ot.kills, deaths: ot.deaths, adr: Math.round((ot.dmg / ot.rounds) * 10) / 10 } : null,
        multikills,
      },
      notableRounds: { bestRounds, costlyRounds },
    };
  });

  const teamsReport = Array.from(teamBuckets.values()).map((tb) => ({
    teamId: tb.teamId, teamName: tb.teamName, officialScore: tb.officialScore, roundsWonFromEvents: tb.roundsWon, roster: tb.rosterNames,
    ctSide: { played: tb.ctPlayed, won: tb.ctWon, winPct: tb.ctPlayed ? Math.round((tb.ctWon / tb.ctPlayed) * 100) : 0, maxLossStreak: tb.maxLossStreakCT, enemyPlantsFaced: tb.enemyPlantedAgainstCT, retakeWins: tb.ctRetakeWins, retakeWinPct: tb.enemyPlantedAgainstCT ? Math.round((tb.ctRetakeWins / tb.enemyPlantedAgainstCT) * 100) : null, defuses: tb.ctDefuses },
    tSide: { played: tb.tPlayed, won: tb.tWon, winPct: tb.tPlayed ? Math.round((tb.tWon / tb.tPlayed) * 100) : 0, maxLossStreak: tb.maxLossStreakT, bombPlants: tb.bombPlants, postPlantWins: tb.postPlantWins, postPlantWinPct: tb.bombPlants ? Math.round((tb.postPlantWins / tb.bombPlants) * 100) : null },
    pistolRounds: { played: tb.pistolPlayed, won: tb.pistolWon },
    overtimeRounds: tb.otPlayed ? { played: tb.otPlayed, won: tb.otWon } : null,
    openingKillConversion: { openingKills: tb.openingKills, roundsWonAfterOpeningKill: tb.openingKillRoundWins, conversionPct: tb.openingKills ? Math.round((tb.openingKillRoundWins / tb.openingKills) * 100) : null },
    utilitySummary: { ...tb.utilityThrown, utilityDamage: tb.utilityDamage, enemyBlinds: tb.enemyBlinds, teamBlinds: tb.teamBlinds, selfBlinds: tb.selfBlinds, friendlyBlindPct: tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds > 0 ? Math.round(((tb.teamBlinds + tb.selfBlinds) / (tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds)) * 100) : 0 },
    winReasons: tb.winReasons,
  }));

  const legacyWarnings = Array.isArray(dossier.coverage?.warnings) ? dossier.coverage.warnings : [];
  const enrichedLegacyMetrics = playerMetrics.map((m) => ({
    ...m,
    coachingSignals: buildPlayerCoachingSignals(m, null, legacyWarnings.length === 0),
  }));
  const targetObj = targetPlayerQuery ? matchDossierPlayer(dossier, targetPlayerQuery, dataPlayers) : null;
  const targetMetrics = targetObj ? enrichedLegacyMetrics.find((m) => m.player_id === String(targetObj.player_id)) || null : null;
  const hasEconomy = rounds.some((r) => Array.isArray(r.economy_by_side) && r.economy_by_side.length > 0);
  const hasDurations = rounds.some((r) => num(r.duration_seconds_live) > 0);

  return {
    contract_version: dossier.contract_version || dossier.schema_version || null,
    pair_verified: null,
    quality_status: legacyWarnings.length ? 'degraded' : 'valid',
    quality_warnings: legacyWarnings,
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
      has_v12_utility_summary: false,
      has_v12_tactical_metrics: false,
      has_v12_side_splits: false,
      has_v12_economy_breakdown: false,
      has_v12_weapon_stats: false,
      has_v12_map_callouts: false,
      unavailable_in_dossier: isEn
        ? [
            'Team voice communications (Voice Comms)',
            'Exact tick-by-tick player positions & crosshair/POV angles',
            ...(hasEconomy ? [] : ['Round economy/buy values in economy_by_side are empty in this file (purchases can only be inspected from raw)']),
          ]
        : [
            'صدای تیمی و ارتباطات صوتی (Voice Comms)',
            'مختصات دقیق لحظه‌به‌لحظه و زاویه دید/کراس‌هیر بازیکن (POV / Crosshair placement)',
            ...(hasEconomy ? [] : ['جزئیات ارزش اکونومی/خرید هر راند در economy_by_side این فایل خالی است (برای خریدها فقط می‌توان از raw بررسی کرد)']),
          ],
    },
    teams_tactical_report: teamsReport,
    utility_overview: null,
    tactical_overview: null,
    economy_overview: null,
    turning_points: [],
    map_callouts_overview: null,
    ...(targetMetrics
      ? {
          focused_player_coaching: targetMetrics,
          all_players_compact: enrichedLegacyMetrics.map((m) => ({
            name: m.name, teamName: m.teamName, kd: m.agg.kd, adr: m.agg.adr, kast_pct: m.agg.kast_pct,
            ct_kd: m.ct.kd, ct_adr: m.ct.adr, t_kd: m.t.kd, t_adr: m.t.adr,
            ok_od: `${m.openingDuels.kills}/${m.openingDuels.deaths}`, untraded_death_pct: m.trades.untradedDeathPct,
            flashes_e_t_s: `${m.flashAudit.enemyBlinds}/${m.flashAudit.teamBlinds}/${m.flashAudit.selfBlinds}`, util_total: m.utilityAudit.totalUtilThrown,
            ...(m.coachingSignals?.top_strengths?.[0] ? { top_strength: m.coachingSignals.top_strengths[0].metric } : {}),
            ...(m.coachingSignals?.top_weaknesses?.[0] ? { top_weakness: m.coachingSignals.top_weaknesses[0].metric } : {}),
          })),
        }
      : {
          players_coaching_profiles: enrichedLegacyMetrics,
        }),
  };
}

function normalizeSideFilter(val) {
  const s = String(val || '').trim().toUpperCase();
  if (s === 'CT' || s === 'T') return s;
  return null;
}

function normalizeEconomyFilter(val) {
  const s = String(val || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!s) return null;
  const aliases = {
    fullbuy: 'full_buy',
    halfbuy: 'half_buy',
    forcebuy: 'force',
    force_buy: 'force',
    antieco: 'anti_eco_loss',
    anti_eco: 'anti_eco_loss',
    ecowin: 'eco_win',
    forcewin: 'force_win',
    bonus: 'bonus_round',
    pistolround: 'pistol_round',
  };
  return aliases[s] || s;
}

function doesAreaCalloutMatch(candidate, areaFilterLower) {
  if (!areaFilterLower) return true;
  if (!candidate || typeof candidate !== 'string') return false;
  return candidate.trim().toLowerCase().includes(areaFilterLower);
}

function eventMatchesAreaCallout(ev, areaFilterLower) {
  if (!areaFilterLower) return true;
  const d = ev?.data || {};
  return (
    doesAreaCalloutMatch(ev?.area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(ev?.target_area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(d.area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(d.target_area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(d.start_area_callout, areaFilterLower) ||
    doesAreaCalloutMatch(d.end_area_callout, areaFilterLower)
  );
}

function queryMatchDossierSection(primaryDoc, args = {}, dataPlayers = [], dataMatches = [], deepDoc = null, reportDoc = null, locale = 'fa') {
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  if (!primaryDoc) return { error: isEn ? 'Overview/match file not found for this demo.' : 'فایل overview/match برای این دمو یافت نشد.' };
  const section = String(args.section || 'overview').toLowerCase();
  const isOverview = primaryDoc.contract === 'cs2-ai-overview';
  const lookup = buildDossierPlayerLookup(primaryDoc, dataPlayers, reportDoc);

  if (isOverview && deepDoc) {
    const pairCheck = verifyAiPairConsistency(primaryDoc, deepDoc);
    if (!pairCheck.ok) {
      return { pair_verified: false, error: pairCheck.error };
    }
  }

  if (section === 'coaching' || section === 'team') {
    const insights = computeDossierCoachingInsights(primaryDoc, dataPlayers, dataMatches, args.playerQuery || '', deepDoc, reportDoc, locale);
    return {
      contract: primaryDoc.contract,
      contract_version: primaryDoc.contract_version,
      ...insights,
    };
  }

  if (section === 'overview') {
    if (isOverview) {
      return {
        contract: primaryDoc.contract,
        contract_version: primaryDoc.contract_version,
        pair_verified: deepDoc ? true : null,
        provenance: primaryDoc.provenance,
        match: primaryDoc.match,
        teams: primaryDoc.teams,
        players: (primaryDoc.players || []).map((p) => {
          const info = lookup.get(String(p.player_id)) || {};
          return {
            player_id: p.player_id,
            steamid: info.steamid,
            site_player_id: info.sitePlayerId || null,
            display_name: info.displayName || p.display_name,
            team_id: info.teamId || p.team_id,
            stats: p.stats,
          };
        }),
        summary: primaryDoc.summary,
        ...(primaryDoc.coaching_metrics ? { coaching_metrics: primaryDoc.coaching_metrics } : {}),
        rounds: primaryDoc.rounds,
        key_moments: primaryDoc.key_moments,
        coverage: primaryDoc.coverage,
        quality: primaryDoc.quality,
      };
    }

    const dossier = primaryDoc;
    const playersCompact = (dossier.players || []).map((p) => {
      const info = lookup.get(String(p.steamid)) || {};
      return {
        player_id: p.player_id, steamid: p.steamid, site_player_id: p.site_player_id || null,
        site_name: info.displayName || p.display_name, demo_display_name: p.display_name,
        names_seen: p.names_seen, sides_seen: p.sides_seen, identity_match_status: p.identity_match_status,
        rounds_played_from_decoder: p.rounds_played_from_decoder, match_aggregate_from_decoder: p.match_aggregate_from_decoder || null,
      };
    });
    const roundsSummary = (dossier.rounds || []).map((r) => ({
      round_number: r.round_number, duration_seconds_live: r.duration_seconds_live, result: r.result, economy_by_side: r.economy_by_side,
      kill_count: (r.timeline || []).filter((e) => e.type === 'kill').length,
      bomb_events: (r.timeline || []).filter((e) => e.type === 'bomb').map((e) => ({
        event: e.event, bombsite: e.bombsite, player: resolveDossierActorLabel(e.player_id, lookup),
      })),
    }));
    return {
      contract: dossier.contract, contract_version: dossier.contract_version, provenance: dossier.provenance,
      match: dossier.match, summary: dossier.summary, teams: dossier.teams, players: playersCompact,
      rounds_summary: roundsSummary, coverage: dossier.coverage, raw_archive_reference: dossier.raw_archive_reference,
    };
  }

  if (section === 'round') {
    const rn = Math.round(num(args.roundNumber));
    if (isOverview) {
      if (!deepDoc) return { error: isEn ? 'Deep file is not available for round details.' : 'فایل deep برای مشاهده جزئیات راند موجود نیست.' };
      return queryRawArchiveSection(deepDoc, primaryDoc, { ...args, view: 'round_detail', roundNumber: rn }, dataPlayers, dataMatches, reportDoc, locale);
    }
    const roundObj = (primaryDoc.rounds || []).find((r) => Number(r.round_number) === rn);
    if (!roundObj) {
      return { error: isEn ? `Round ${rn} was not found.` : `راند شماره ${rn} یافت نشد.`, available_rounds: (primaryDoc.rounds || []).map((r) => r.round_number) };
    }
    return {
      contract_version: primaryDoc.contract_version,
      map_name: primaryDoc.match?.map_name || null,
      round: {
        ...roundObj,
        players: (roundObj.players || []).map((rp) => ({ ...rp, resolved_name: (lookup.get(String(rp.steamid)) || {}).displayName || rp.name })),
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
    const playerObj = matchDossierPlayer(primaryDoc, args.playerQuery, dataPlayers, reportDoc);
    if (!playerObj) {
      return {
        error: isEn ? `Player "${clean(args.playerQuery, 60)}" was not found in this demo.` : `بازیکن «${clean(args.playerQuery, 60)}» در این دمو یافت نشد.`,
        available_players: Array.from(lookup.values()).filter((v, i, a) => a.findIndex((x) => x.steamid === v.steamid) === i),
      };
    }
    const insights = computeDossierCoachingInsights(primaryDoc, dataPlayers, dataMatches, playerObj.player_id, deepDoc, reportDoc, locale);
    const info = lookup.get(String(playerObj.player_id)) || {};
    return {
      contract_version: primaryDoc.contract_version,
      pair_verified: insights?.pair_verified ?? null,
      quality_status: insights?.quality_status || 'valid',
      map_name: primaryDoc.match?.map_name || null,
      team_score: primaryDoc.match?.team_score || null,
      player_coaching_profile: insights?.focused_player_coaching || null,
      ...(insights?.precomputed_coaching_metrics ? { precomputed_coaching_metrics: insights.precomputed_coaching_metrics } : {}),
      player_raw_rounds: isOverview
        ? {
            player_id: playerObj.player_id,
            steamid: info.steamid,
            site_player_id: info.sitePlayerId || null,
            resolved_name: info.displayName || playerObj.display_name,
            stats: playerObj.stats,
          }
        : {
            player_id: playerObj.player_id,
            steamid: playerObj.steamid,
            site_player_id: playerObj.site_player_id || null,
            resolved_name: info.displayName || playerObj.display_name,
            demo_display_name: playerObj.display_name,
            match_aggregate_from_decoder: playerObj.match_aggregate_from_decoder,
            rounds: playerObj.rounds,
          },
    };
  }

  if (section === 'turning_points' || section === 'turning-points') {
    const limit = Math.min(50, Math.max(1, Math.round(num(args.limit) || 15)));
    const cursor = Math.max(0, Math.round(num(args.cursor) || 0));
    const sideFilter = normalizeSideFilter(args.side);
    const econFilter = normalizeEconomyFilter(args.economyTag);
    const areaFilter = clean(args.areaCallout, 80).toLowerCase();

    if (!isOverview) {
      return {
        contract: primaryDoc.contract,
        contract_version: primaryDoc.contract_version || null,
        status: 'unavailable',
        total_count: 0,
        returned_count: 0,
        has_more: false,
        next_cursor: null,
        turning_points: [],
        key_economy_rounds: [],
        note: isEn
          ? 'Turning points list is only available in the overview v1.2.0 contract.'
          : 'لیست نقاط عطف بازی فقط در قرارداد جدید overview v1.2.0 در دسترس است.',
      };
    }

    const roster = resolveDossierTeamRoster(primaryDoc, dataPlayers, dataMatches, reportDoc, locale);
    const rawIdToTeamId = new Map();
    roster.teams.forEach((t) => {
      rawIdToTeamId.set(t.teamId, t.teamId);
      if (t.rawDemoTeamId) rawIdToTeamId.set(t.rawDemoTeamId, t.teamId);
    });
    const resolveTeamName = (rawTid) => {
      if (!rawTid) return null;
      const tid = rawIdToTeamId.get(String(rawTid)) || String(rawTid);
      return roster.teamNameById.get(tid) || roster.teamNameById.get(String(rawTid)) || tid;
    };

    const ovRounds = Array.isArray(primaryDoc.rounds) ? primaryDoc.rounds : [];
    const ovRoundByNum = new Map(ovRounds.map((r) => [Number(r.round_number), r]));
    const tpSource = Array.isArray(primaryDoc.tactical_metrics?.turning_points) && primaryDoc.tactical_metrics.turning_points.length
      ? primaryDoc.tactical_metrics.turning_points
      : ovRounds
          .filter((r) => Boolean(r?.is_turning_point))
          .sort((a, b) => num(b.turning_point_score) - num(a.turning_point_score) || num(a.round_number) - num(b.round_number))
          .map((r) => ({
            round_id: r.round_id,
            round_number: r.round_number,
            winner_team_id: r.winner_team_id,
            winner_side: r.winner_side,
            reason: r.turning_point_reason || (isEn ? 'Turning point round' : 'راند چرخشی'),
            tags: [],
            swing_score: r.turning_point_score,
            key_event_ids: r.key_event_ids || [],
          }));

    let items = tpSource.map((tp) => {
      const ovr = ovRoundByNum.get(Number(tp.round_number)) || null;
      return {
        round_id: tp.round_id || ovr?.round_id || null,
        round_number: Number(tp.round_number),
        winner_team_id: tp.winner_team_id ? (rawIdToTeamId.get(String(tp.winner_team_id)) || String(tp.winner_team_id)) : null,
        winner_team_name: resolveTeamName(tp.winner_team_id),
        winner_side: tp.winner_side || ovr?.winner_side || null,
        reason: tp.reason,
        tags: Array.isArray(tp.tags) ? tp.tags : [],
        swing_score: numOrNull(tp.swing_score),
        bomb_plant_callout: ovr?.bomb_plant_callout || null,
        economy_tag_by_team: ovr?.economy_tag_by_team || null,
        economy_special_tags: Array.isArray(ovr?.economy_special_tags) ? ovr.economy_special_tags : [],
        clutch_summary: ovr?.clutch_summary || null,
        key_event_ids: Array.isArray(tp.key_event_ids) ? tp.key_event_ids : [],
      };
    });

    if (sideFilter) items = items.filter((tp) => tp.winner_side === sideFilter);
    if (areaFilter) items = items.filter((tp) => doesAreaCalloutMatch(tp.bomb_plant_callout, areaFilter));
    if (econFilter) {
      items = items.filter((tp) => {
        const tagHit = tp.economy_special_tags.map((t) => String(t).toLowerCase()).includes(econFilter);
        const catHit = tp.economy_tag_by_team && Object.values(tp.economy_tag_by_team).map((v) => String(v || '').toLowerCase()).includes(econFilter);
        return tagHit || catHit;
      });
    }

    const page = items.slice(cursor, cursor + limit);
    const hasMore = cursor + page.length < items.length;
    const keyEconRounds = Array.isArray(primaryDoc.economy_breakdown?.key_economy_rounds)
      ? primaryDoc.economy_breakdown.key_economy_rounds
          .filter((kr) => !econFilter || String(kr.tag || '').toLowerCase() === econFilter)
          .slice(0, 20)
          .map((kr) => ({
            round_number: Number(kr.round_number),
            tag: kr.tag,
            team_name: resolveTeamName(kr.team_id),
            winner_team_name: resolveTeamName(kr.winner_team_id),
          }))
      : [];

    return {
      contract: primaryDoc.contract,
      contract_version: primaryDoc.contract_version,
      pair_verified: deepDoc ? true : null,
      map_name: primaryDoc.match?.map_name || null,
      status: primaryDoc.tactical_metrics?.status || (tpSource.length ? 'available' : 'unavailable'),
      total_count: items.length,
      returned_count: page.length,
      has_more: hasMore,
      next_cursor: hasMore ? cursor + page.length : null,
      turning_points: page,
      key_economy_rounds: keyEconRounds,
    };
  }

  if (section === 'rounds') {
    const limit = Math.min(50, Math.max(1, Math.round(num(args.limit) || 25)));
    const cursor = Math.max(0, Math.round(num(args.cursor) || 0));
    const rnFilter = args.roundNumber != null && args.roundNumber !== '' ? Math.round(num(args.roundNumber)) : null;
    const econFilter = normalizeEconomyFilter(args.economyTag);
    const clutchOnly = args.clutchOnly === true || String(args.clutchOnly || '').toLowerCase() === 'true';
    const turningPointsOnly = args.turningPointsOnly === true || String(args.turningPointsOnly || '').toLowerCase() === 'true';
    const sideFilter = normalizeSideFilter(args.side);
    const winnerSideFilter = normalizeSideFilter(args.winnerSide);
    const areaFilter = clean(args.areaCallout, 80).toLowerCase();
    const playerObj = args.playerQuery ? matchDossierPlayer(primaryDoc, args.playerQuery, dataPlayers, reportDoc) : null;
    const filterNotes = [];

    if (!isOverview) {
      const rounds = Array.isArray(primaryDoc.rounds) ? primaryDoc.rounds : [];
      if (econFilter) filterNotes.push(isEn ? 'Economy filter (eco/force/...) is not available for legacy files.' : 'فیلتر اکونومی (eco/force/...) در فایل legacy در دسترس نیست.');
      if (clutchOnly) filterNotes.push(isEn ? 'Clutch filter is not available for legacy files.' : 'فیلتر کلاچ در فایل legacy در دسترس نیست.');
      if (turningPointsOnly) filterNotes.push(isEn ? 'Turning-points filter is not available for legacy files.' : 'فیلتر نقاط عطف در فایل legacy در دسترس نیست.');
      if (areaFilter) filterNotes.push(isEn ? 'Map callout filter (area_callout) is not available for legacy files.' : 'فیلتر منطقهٔ نقشه (area_callout) در فایل legacy در دسترس نیست.');

      let items = rounds.filter((r) => !r?.result?.is_knife_round);
      if (rnFilter != null && rnFilter > 0) items = items.filter((r) => Number(r.round_number) === rnFilter);
      if (winnerSideFilter) items = items.filter((r) => r?.result?.winner_side === winnerSideFilter);
      if (sideFilter) {
        items = items.filter((r) => {
          if (playerObj) {
            const rp = (r.players || []).find((p) => String(p.player_id) === String(playerObj.player_id));
            return rp?.side === sideFilter;
          }
          return r?.result?.winner_side === sideFilter;
        });
      }
      if (econFilter || clutchOnly || turningPointsOnly || areaFilter) items = [];

      const page = items.slice(cursor, cursor + limit).map((r) => ({
        round_number: Number(r.round_number),
        winner_side: r?.result?.winner_side || null,
        reason: normalizeReasonLabel(r?.result?.reason, locale),
        duration_seconds_live: numOrNull(r.duration_seconds_live),
        kill_count: (r.timeline || []).filter((e) => e.type === 'kill').length,
      }));
      const hasMore = cursor + page.length < items.length;
      return {
        contract: primaryDoc.contract,
        contract_version: primaryDoc.contract_version || null,
        total_count: items.length,
        returned_count: page.length,
        has_more: hasMore,
        next_cursor: hasMore ? cursor + page.length : null,
        side_filter_mode: sideFilter ? (playerObj ? 'player_side' : 'winner_side') : null,
        filter_notes: filterNotes,
        records: page,
      };
    }

    const roster = resolveDossierTeamRoster(primaryDoc, dataPlayers, dataMatches, reportDoc, locale);
    const rawIdToTeamId = new Map();
    roster.teams.forEach((t) => {
      rawIdToTeamId.set(t.teamId, t.teamId);
      if (t.rawDemoTeamId) rawIdToTeamId.set(t.rawDemoTeamId, t.teamId);
    });
    const mapTeamId = (rawTid) => (rawTid ? (rawIdToTeamId.get(String(rawTid)) || String(rawTid)) : null);
    const resolveTeamName = (rawTid) => {
      const tid = mapTeamId(rawTid);
      return tid ? (roster.teamNameById.get(tid) || roster.teamNameById.get(String(rawTid)) || tid) : null;
    };
    const playerTeamId = playerObj ? roster.playerTeamById.get(String(playerObj.player_id)) || null : null;

    const ovRounds = Array.isArray(primaryDoc.rounds) ? primaryDoc.rounds : [];
    const deepRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
    const deepRoundByNum = new Map(deepRounds.map((r) => [Number(r.round_number), r]));
    const hasNumberedHalf = ovRounds.some((r) => r?.half != null && Number(r.half) >= 1);
    const tpRoundNums = new Set(
      Array.isArray(primaryDoc.tactical_metrics?.turning_points)
        ? primaryDoc.tactical_metrics.turning_points.map((tp) => Number(tp.round_number))
        : []
    );

    const hasEconData = primaryDoc.economy_breakdown?.status !== 'unavailable' &&
      ovRounds.some((r) => (r?.economy_tag_by_team && Object.keys(r.economy_tag_by_team).length > 0) || (Array.isArray(r?.economy_special_tags) && r.economy_special_tags.length > 0));
    const hasClutchData = ovRounds.some((r) => r?.clutch_summary !== undefined) ||
      deepRounds.some((r) => Array.isArray(r?.tactical_summary?.clutch_events));
    const hasTurningPointsData = tpRoundNums.size > 0 || ovRounds.some((r) => r?.is_turning_point !== undefined);
    const hasCalloutData = primaryDoc.coverage?.map_callouts?.status === 'available' ||
      primaryDoc.coverage?.map_callouts?.status === 'partial' ||
      ovRounds.some((r) => Boolean(r?.bomb_plant_callout));

    if (econFilter && !hasEconData) filterNotes.push(isEn ? 'Economy category data (economy_breakdown) is not available in this demo.' : 'اطلاعات دسته‌بندی اکونومی (economy_breakdown) در این دمو در دسترس نیست.');
    if (clutchOnly && !hasClutchData) filterNotes.push(isEn ? 'Round clutch data is not available in this demo.' : 'اطلاعات کلاچ راندها در این دمو در دسترس نیست.');
    if (turningPointsOnly && !hasTurningPointsData) filterNotes.push(isEn ? 'Turning-point flags (turning_points) are not recorded in this demo.' : 'پرچم نقاط عطف (turning_points) در این دمو ثبت نشده است.');
    if (areaFilter && !hasCalloutData) filterNotes.push(isEn ? 'Map callout names (area_callout) are not available in this demo.' : 'نام مناطق نقشه (area_callout) در این دمو در دسترس نیست.');
    if (areaFilter && !deepDoc) filterNotes.push(isEn ? 'Without the deep file, area filtering only inspects bomb_plant_callout.' : 'بدون فایل deep، فیلتر منطقه فقط روی bomb_plant_callout بررسی می‌شود.');

    let items = ovRounds
      .filter((r) => {
        const dr = deepRoundByNum.get(Number(r.round_number));
        if (dr?.phase === 'knife') return false;
        if (!dr && hasNumberedHalf && r?.half === null) return false;
        return true;
      })
      .map((r) => {
        const rn = Number(r.round_number);
        const dr = deepRoundByNum.get(rn) || null;
        const econTagsByTeam = {};
        const rawTagMap = r.economy_tag_by_team || dr?.economy?.team_buy_categories || null;
        if (rawTagMap && typeof rawTagMap === 'object') {
          for (const [tid, cat] of Object.entries(rawTagMap)) {
            econTagsByTeam[resolveTeamName(tid) || tid] = cat;
          }
        }
        const specialTags = Array.isArray(r.economy_special_tags)
          ? r.economy_special_tags
          : (Array.isArray(dr?.economy?.special_tags) ? dr.economy.special_tags : []);
        const clutchEvents = Array.isArray(dr?.tactical_summary?.clutch_events) ? dr.tactical_summary.clutch_events : [];
        const hasClutch = Boolean(r.clutch_summary || clutchEvents.length > 0);
        const isTp = Boolean(r.is_turning_point || tpRoundNums.has(rn));
        const bombPlantCallout = r.bomb_plant_callout || dr?.tactical_summary?.bomb_plant_callout || null;
        const sideByTeamMapped = {};
        if (dr?.side_by_team && typeof dr.side_by_team === 'object') {
          for (const [k, v] of Object.entries(dr.side_by_team)) {
            sideByTeamMapped[mapTeamId(k)] = v;
          }
        }
        const playerSide = playerTeamId && sideByTeamMapped[playerTeamId] ? sideByTeamMapped[playerTeamId] : null;
        const matchedEventCallouts = [];
        if (areaFilter && Array.isArray(dr?.events)) {
          const seenAreas = new Set();
          dr.events.forEach((ev) => {
            if (!eventMatchesAreaCallout(ev, areaFilter)) return;
            const label = `${ev.type}:${ev.data?.area_callout || ev.data?.target_area_callout || ev.data?.start_area_callout || ''}`;
            if (!seenAreas.has(label) && matchedEventCallouts.length < 5) {
              seenAreas.add(label);
              matchedEventCallouts.push(label);
            }
          });
        }
        return {
          round_id: r.round_id,
          round_number: rn,
          half: r.half ?? null,
          winner_team_name: resolveTeamName(r.winner_team_id || dr?.outcome?.winner_team_id),
          winner_side: r.winner_side || dr?.outcome?.winner_side || null,
          duration_seconds: numOrNull(r.duration_seconds),
          economy_status: r.economy_status || 'unavailable',
          economy_tag_by_team: Object.keys(econTagsByTeam).length ? econTagsByTeam : null,
          economy_special_tags: specialTags,
          clutch_summary: r.clutch_summary || (clutchEvents[0] || null),
          has_clutch: hasClutch,
          bomb_plant_callout: bombPlantCallout,
          is_turning_point: isTp,
          turning_point_reason: r.turning_point_reason || null,
          turning_point_score: numOrNull(r.turning_point_score),
          quality_status: r.quality_status || dr?.boundaries?.status || 'valid',
          ...(r.round_summary ? { round_summary: String(r.round_summary).slice(0, 180) } : {}),
          _playerSide: playerSide,
          _matchedEventCallouts: matchedEventCallouts,
          _rawEconValues: rawTagMap && typeof rawTagMap === 'object' ? Object.values(rawTagMap).map((v) => String(v || '').toLowerCase()) : [],
        };
      });

    if (rnFilter != null && rnFilter > 0) items = items.filter((r) => r.round_number === rnFilter);
    if (winnerSideFilter) items = items.filter((r) => r.winner_side === winnerSideFilter);
    if (sideFilter) {
      items = items.filter((r) => (playerObj && r._playerSide ? r._playerSide === sideFilter : r.winner_side === sideFilter));
    }
    if (clutchOnly) items = items.filter((r) => r.has_clutch);
    if (turningPointsOnly) items = items.filter((r) => r.is_turning_point);
    if (econFilter) {
      items = items.filter((r) =>
        r.economy_special_tags.map((t) => String(t).toLowerCase()).includes(econFilter) ||
        r._rawEconValues.includes(econFilter)
      );
    }
    if (areaFilter) {
      items = items.filter((r) => doesAreaCalloutMatch(r.bomb_plant_callout, areaFilter) || r._matchedEventCallouts.length > 0);
    }

    const page = items.slice(cursor, cursor + limit).map(({ _playerSide, _matchedEventCallouts, _rawEconValues, has_clutch, ...rest }) => ({
      ...rest,
      ...(areaFilter && _matchedEventCallouts.length ? { matched_event_callouts: _matchedEventCallouts } : {}),
    }));
    const hasMore = cursor + page.length < items.length;

    return {
      contract: primaryDoc.contract,
      contract_version: primaryDoc.contract_version,
      pair_verified: deepDoc ? true : null,
      map_name: primaryDoc.match?.map_name || null,
      applied_filters: {
        ...(rnFilter != null && rnFilter > 0 ? { roundNumber: rnFilter } : {}),
        ...(econFilter ? { economyTag: econFilter } : {}),
        ...(clutchOnly ? { clutchOnly: true } : {}),
        ...(turningPointsOnly ? { turningPointsOnly: true } : {}),
        ...(sideFilter ? { side: sideFilter, side_filter_mode: playerObj ? 'player_side' : 'winner_side' } : {}),
        ...(winnerSideFilter ? { winnerSide: winnerSideFilter } : {}),
        ...(areaFilter ? { areaCallout: areaFilter } : {}),
        ...(playerObj ? { player: (lookup.get(String(playerObj.player_id)) || {}).displayName || playerObj.display_name } : {}),
      },
      filter_notes: filterNotes,
      total_count: items.length,
      returned_count: page.length,
      has_more: hasMore,
      next_cursor: hasMore ? cursor + page.length : null,
      records: page,
    };
  }

  if (section === 'events') {
    if (isOverview) {
      if (!deepDoc) return { error: isEn ? 'Deep file is not available for event search.' : 'فایل deep برای جستجوی رویدادها موجود نیست.' };
      return queryRawArchiveSection(deepDoc, primaryDoc, { ...args, view: 'events' }, dataPlayers, dataMatches, reportDoc, locale);
    }
    const evType = clean(args.eventType, 30).toLowerCase();
    const rn = args.roundNumber != null ? Math.round(num(args.roundNumber)) : null;
    const sideFilter = normalizeSideFilter(args.side);
    const areaFilter = clean(args.areaCallout, 80).toLowerCase();
    const playerObj = args.playerQuery ? matchDossierPlayer(primaryDoc, args.playerQuery, dataPlayers, reportDoc) : null;
    const limit = Math.min(100, Math.max(1, Math.round(num(args.limit) || 50)));
    const cursor = Math.max(0, Math.round(num(args.cursor) || 0));

    let items = Array.isArray(primaryDoc.event_timeline) ? primaryDoc.event_timeline : [];
    if (evType) items = items.filter((e) => String(e.type || '').toLowerCase() === evType);
    if (rn != null && rn > 0) items = items.filter((e) => Number(e.round_number) === rn);
    if (sideFilter) {
      items = items.filter((e) => e.attacker_side === sideFilter || e.victim_side === sideFilter || e.side === sideFilter);
    }
    if (areaFilter) {
      items = items.filter((e) => eventMatchesAreaCallout(e, areaFilter));
    }
    if (playerObj) {
      items = items.filter((e) => e.attacker_id === playerObj.player_id || e.victim_id === playerObj.player_id || e.assister_id === playerObj.player_id || e.player_id === playerObj.player_id);
    }
    const page = items.slice(cursor, cursor + limit);
    const hasMore = cursor + page.length < items.length;
    return {
      total_count: items.length,
      returned_count: page.length,
      has_more: hasMore,
      next_cursor: hasMore ? cursor + page.length : null,
      records: page.map((ev) => ({
        ...ev,
        attacker_label: resolveDossierActorLabel(ev.attacker_id, lookup),
        victim_label: resolveDossierActorLabel(ev.victim_id, lookup),
        assister_label: resolveDossierActorLabel(ev.assister_id, lookup),
        player_label: resolveDossierActorLabel(ev.player_id, lookup),
      })),
    };
  }

  return { error: isEn ? 'Invalid section requested (coaching | overview | rounds | turning_points | round | player | events).' : 'بخش درخواستی معتبر نیست (coaching | overview | rounds | turning_points | round | player | events).' };
}

function queryRawArchiveSection(deepOrRaw, overviewOrDossier, args = {}, dataPlayers = [], dataMatches = [], reportDoc = null, locale = 'fa') {
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  if (!deepOrRaw) return { error: isEn ? 'Deep/raw file was not found for this demo.' : 'فایل deep/raw برای این دمو یافت نشد.' };

  if (deepOrRaw.contract === 'cs2-ai-deep') {
    const deep = deepOrRaw;
    const overview = overviewOrDossier?.contract === 'cs2-ai-overview' ? overviewOrDossier : null;
    const pairCheck = overview ? verifyAiPairConsistency(overview, deep) : { ok: true };
    if (!pairCheck.ok) {
      return {
        contract: deep.contract,
        contract_version: deep.contract_version,
        pair_verified: false,
        quality_status: 'invalid',
        quality_warnings: [pairCheck.error],
        error: pairCheck.error,
      };
    }

    const docForLookup = overview || deep;
    const lookup = buildDossierPlayerLookup(docForLookup, dataPlayers, reportDoc);
    const roster = overview ? resolveDossierTeamRoster(overview, dataPlayers, dataMatches, reportDoc, locale) : { teamNameById: new Map() };
    const matchedPlayer = args.playerQuery ? matchDossierPlayer(docForLookup, args.playerQuery, dataPlayers, reportDoc) : null;
    const targetPid = matchedPlayer ? String(matchedPlayer.player_id) : (args.playerQuery ? clean(args.playerQuery, 80) : null);

    const view = clean(args.view, 40).toLowerCase() || (
      args.roundNumber != null || args.eventType || args.playerQuery || args.tickMin != null || args.tickMax != null
        ? 'events'
        : 'inventory'
    );
    const rn = args.roundNumber != null ? Math.round(num(args.roundNumber)) : null;
    const evType = clean(args.eventType, 40).toLowerCase();
    const sideFilter = normalizeSideFilter(args.side);
    const areaFilter = clean(args.areaCallout, 80).toLowerCase();
    const econFilter = normalizeEconomyFilter(args.economyTag);
    const clutchOnly = args.clutchOnly === true || String(args.clutchOnly || '').toLowerCase() === 'true';
    const turningPointsOnly = args.turningPointsOnly === true || String(args.turningPointsOnly || '').toLowerCase() === 'true';
    const tickMin = args.tickMin != null ? Number(args.tickMin) : null;
    const tickMax = args.tickMax != null ? Number(args.tickMax) : null;
    const cursor = Math.max(0, Math.round(num(args.cursor) || 0));
    const limit = Math.min(100, Math.max(1, Math.round(num(args.limit) || 50)));

    const qStatus = deep.quality?.status || 'valid';
    const qWarnings = Array.isArray(deep.quality?.warnings) ? deep.quality.warnings : [];
    const baseMeta = {
      contract: deep.contract,
      contract_version: deep.contract_version,
      pair_verified: overview ? true : null,
      quality_status: qStatus,
      quality_warnings: qWarnings,
      coverage: deep.coverage,
      ...(qStatus !== 'valid'
        ? {
            warning: isEn
              ? `Data quality status for this file is "${qStatus}"; check round quality and warnings carefully.`
              : `کیفیت داده در این فایل ${qStatus} است؛ به کیفیت راندها و هشدارها دقت کنید.`,
          }
        : {}),
    };

    const expandEvent = (ev, roundObj) => ({
      round_number: roundObj.round_number,
      round_id: roundObj.round_id,
      phase: roundObj.phase,
      event_id: ev.event_id,
      tick: ev.tick,
      elapsed_seconds: ev.elapsed_seconds,
      type: ev.type,
      actor_id: ev.actor_id,
      actor_label: resolveDossierActorLabel(ev.actor_id, lookup),
      target_ids: ev.target_ids,
      target_labels: (ev.target_ids || []).map((id) => resolveDossierActorLabel(id, lookup)),
      team_id: ev.team_id,
      team_name: ev.team_id ? (roster.teamNameById.get(String(ev.team_id)) || ev.team_id) : null,
      side: ev.side,
      weapon_id: ev.weapon_id,
      position: ev.position,
      ...(ev.data?.area_callout ? { area_callout: ev.data.area_callout } : {}),
      ...(ev.data?.target_area_callout ? { target_area_callout: ev.data.target_area_callout } : {}),
      data_source: ev.data_source,
      data: ev.data || {},
    });

    const rounds = Array.isArray(deep.rounds) ? deep.rounds : [];
    const ovRoundByNum = overview && Array.isArray(overview.rounds)
      ? new Map(overview.rounds.map((r) => [Number(r.round_number), r]))
      : new Map();
    const tpRoundNums = new Set(
      Array.isArray(overview?.tactical_metrics?.turning_points)
        ? overview.tactical_metrics.turning_points.map((tp) => Number(tp.round_number))
        : []
    );
    let scopedRounds = rn != null && rn > 0 ? rounds.filter((r) => Number(r.round_number) === rn) : rounds;
    if (econFilter) {
      scopedRounds = scopedRounds.filter((r) => {
        const ovr = ovRoundByNum.get(Number(r.round_number));
        const spTags = [...(Array.isArray(ovr?.economy_special_tags) ? ovr.economy_special_tags : []), ...(Array.isArray(r.economy?.special_tags) ? r.economy.special_tags : [])];
        const catMap = ovr?.economy_tag_by_team || r.economy?.team_buy_categories || {};
        return spTags.map((t) => String(t).toLowerCase()).includes(econFilter) ||
          Object.values(catMap).map((v) => String(v || '').toLowerCase()).includes(econFilter);
      });
    }
    if (clutchOnly) {
      scopedRounds = scopedRounds.filter((r) => {
        const ovr = ovRoundByNum.get(Number(r.round_number));
        return Boolean(ovr?.clutch_summary || (Array.isArray(r.tactical_summary?.clutch_events) && r.tactical_summary.clutch_events.length > 0));
      });
    }
    if (turningPointsOnly) {
      scopedRounds = scopedRounds.filter((r) => {
        const ovr = ovRoundByNum.get(Number(r.round_number));
        return Boolean(ovr?.is_turning_point || tpRoundNums.has(Number(r.round_number)));
      });
    }

    if (view === 'inventory') {
      return {
        ...baseMeta,
        provenance: deep.provenance,
        coordinate_system: deep.coordinate_system,
        players: Array.from(lookup.values()).filter((v, i, a) => a.findIndex((x) => x.playerId === v.playerId) === i),
        rounds_index: rounds.map((r) => ({
          round_id: r.round_id,
          round_number: r.round_number,
          half: r.half,
          phase: r.phase,
          side_by_team: r.side_by_team,
          outcome: r.outcome,
          boundaries_status: r.boundaries?.status,
          events_count: Array.isArray(r.events) ? r.events.length : 0,
          utility_throws_count: Array.isArray(r.utility_throws) ? r.utility_throws.length : 0,
          purchases_count: Array.isArray(r.economy?.purchases) ? r.economy.purchases.length : 0,
          snapshots_players: Array.isArray(r.snapshots_by_player) ? r.snapshots_by_player.length : 0,
        })),
      };
    }

    if (view === 'round_detail') {
      const roundObj = scopedRounds[0];
      if (!roundObj) {
        return { ...baseMeta, error: isEn ? `Round ${rn} was not found.` : `راند شماره ${rn} یافت نشد.`, available_rounds: rounds.map((r) => r.round_number) };
      }
      const allEvs = (Array.isArray(roundObj.events) ? roundObj.events : []).map((ev) => expandEvent(ev, roundObj));
      const page = allEvs.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < allEvs.length;
      return {
        ...baseMeta,
        round_id: roundObj.round_id,
        round_number: roundObj.round_number,
        half: roundObj.half,
        phase: roundObj.phase,
        side_by_team: roundObj.side_by_team,
        boundaries: roundObj.boundaries,
        outcome: roundObj.outcome,
        economy: roundObj.economy,
        utility_throws_count: Array.isArray(roundObj.utility_throws) ? roundObj.utility_throws.length : 0,
        snapshots_players_count: Array.isArray(roundObj.snapshots_by_player) ? roundObj.snapshots_by_player.length : 0,
        total_count: allEvs.length,
        returned_count: page.length,
        has_more: hasMore,
        next_cursor: hasMore ? cursor + page.length : null,
        records: page,
      };
    }

    if (view === 'utility_throws') {
      const items = [];
      scopedRounds.forEach((r) => {
        (r.utility_throws || []).forEach((ut) => {
          if (targetPid && ut.player_id !== targetPid) return;
          if (tickMin != null && ut.throw_tick != null && Number(ut.throw_tick) < tickMin) return;
          if (tickMax != null && ut.throw_tick != null && Number(ut.throw_tick) > tickMax) return;
          items.push({
            round_number: r.round_number,
            round_id: r.round_id,
            throw_id: ut.throw_id,
            player_id: ut.player_id,
            player_label: resolveDossierActorLabel(ut.player_id, lookup),
            utility_type: ut.utility_type,
            throw_tick: ut.throw_tick,
            detonate_tick: ut.detonate_tick,
            start_position: ut.start_position,
            end_position: ut.end_position,
            trajectory_points_count: 1 + (Array.isArray(ut.trajectory?.deltas) ? ut.trajectory.deltas.length : 0),
          });
        });
      });
      const page = items.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < items.length;
      return { ...baseMeta, view, total_count: items.length, returned_count: page.length, has_more: hasMore, next_cursor: hasMore ? cursor + page.length : null, records: page };
    }

    if (view === 'purchases') {
      const items = [];
      scopedRounds.forEach((r) => {
        (r.economy?.purchases || []).forEach((pu) => {
          if (targetPid && pu.player_id !== targetPid) return;
          if (tickMin != null && Number(pu.tick) < tickMin) return;
          if (tickMax != null && Number(pu.tick) > tickMax) return;
          items.push({
            round_number: r.round_number,
            round_id: r.round_id,
            tick: pu.tick,
            player_id: pu.player_id,
            player_label: resolveDossierActorLabel(pu.player_id, lookup),
            item_id: pu.item_id,
            price: pu.price,
          });
        });
      });
      const page = items.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < items.length;
      return { ...baseMeta, view, total_count: items.length, returned_count: page.length, has_more: hasMore, next_cursor: hasMore ? cursor + page.length : null, records: page };
    }

    if (view === 'snapshots') {
      const items = [];
      const quant = Number(deep.coordinate_system?.quantization_game_units) || 1;
      scopedRounds.forEach((r) => {
        (r.snapshots_by_player || []).forEach((ps) => {
          if (targetPid && ps.player_id !== targetPid) return;
          const label = resolveDossierActorLabel(ps.player_id, lookup);
          (ps.rows || []).forEach((row) => {
            const tk = Number(row[0]);
            if (tickMin != null && tk < tickMin) return;
            if (tickMax != null && tk > tickMax) return;
            items.push({
              round_number: r.round_number,
              player_id: ps.player_id,
              player_label: label,
              tick: tk,
              x: row[1] != null ? Math.round(row[1] * quant * 10) / 10 : null,
              y: row[2] != null ? Math.round(row[2] * quant * 10) / 10 : null,
              z: row[3] != null ? Math.round(row[3] * quant * 10) / 10 : null,
              yaw_deg: row[4] != null ? Math.round((row[4] / 10) * 10) / 10 : null,
              pitch_deg: row[5] != null ? Math.round((row[5] / 10) * 10) / 10 : null,
              health: row[6],
              armor: row[7],
              alive: row[8],
              active_weapon: row[9],
              money: row[10],
              equipment_value: row[11],
            });
          });
        });
      });
      const page = items.slice(cursor, cursor + limit);
      const hasMore = cursor + page.length < items.length;
      return { ...baseMeta, view, total_count: items.length, returned_count: page.length, has_more: hasMore, next_cursor: hasMore ? cursor + page.length : null, records: page };
    }

    // Default: filtered canonical events
    const matched = [];
    scopedRounds.forEach((r) => {
      (r.events || []).forEach((ev) => {
        if (evType && String(ev.type || '').toLowerCase() !== evType) return;
        if (sideFilter && ev.side !== sideFilter && ev.data?.victim_side !== sideFilter) return;
        if (areaFilter && !eventMatchesAreaCallout(ev, areaFilter)) return;
        if (tickMin != null && Number(ev.tick) < tickMin) return;
        if (tickMax != null && Number(ev.tick) > tickMax) return;
        if (targetPid) {
          const hit = ev.actor_id === targetPid ||
            (Array.isArray(ev.target_ids) && ev.target_ids.includes(targetPid)) ||
            ev.data?.assister_id === targetPid;
          if (!hit) return;
        }
        matched.push(expandEvent(ev, r));
      });
    });
    const page = matched.slice(cursor, cursor + limit);
    const hasMore = cursor + page.length < matched.length;
    return {
      ...baseMeta,
      view: 'events',
      total_count: matched.length,
      returned_count: page.length,
      has_more: hasMore,
      next_cursor: hasMore ? cursor + page.length : null,
      records: page,
    };
  }

  // Legacy raw.json fallback
  const raw = deepOrRaw;
  const dossier = overviewOrDossier;
  const datasets = raw.demo?.datasets || {};
  const eventsTables = raw.demo?.events?.tables || {};
  const datasetName = clean(args.datasetName, 60);
  const eventName = clean(args.eventName, 60);
  const rn = args.roundNumber != null ? Math.round(num(args.roundNumber)) : null;
  const playerQuery = String(args.playerQuery || '').trim().toLowerCase();
  const cursor = Math.max(0, Math.round(num(args.cursor) || 0));
  const limit = Math.min(100, Math.max(1, Math.round(num(args.limit) || 50)));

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
      dataset_counts: Object.fromEntries(Object.entries(datasets).map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v])),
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
      error: isEn ? `Table "${datasetName || eventName}" was not found in raw.json.` : `جدول «${datasetName || eventName}» در raw.json موجود نیست.`,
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

  const page = filtered.slice(cursor, cursor + limit);
  const hasMore = cursor + page.length < filtered.length;
  return {
    source_kind: sourceKind,
    source_name: sourceKey,
    provenance_check: provenanceMatch,
    total_count: filtered.length,
    returned_count: page.length,
    has_more: hasMore,
    next_cursor: hasMore ? cursor + page.length : null,
    records: page,
  };
}

async function extractDemoTacticalSummaryForPlayer(data, playerId, scopedMatches, locale = 'fa') {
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
      openingKills: 0, openingDeaths: 0, tradeKills: 0, deathsTotal: 0, deathsTraded: 0,
      flashAssists: 0, clutchesWon: 0, kastSum: 0, kastCount: 0,
      k2: 0, k3: 0, k4: 0, k5: 0,
      flashesThrown: 0, smokesThrown: 0, heThrown: 0, molotovsThrown: 0, zeroUtilRounds: 0, totalRounds: 0,
      enemyBlinds: 0, effectiveEnemyBlinds: 0, teamBlinds: 0, selfBlinds: 0, heDamage: 0, molotovDamage: 0,
      pistolRounds: 0, pistolKills: 0, pistolDeaths: 0, otRounds: 0, otKills: 0, otDeaths: 0,
    };
    const hitgroupAgg = { head: 0, chest: 0, stomach: 0, limb: 0, count: 0 };
    const weaponKills = {};
    const killedByWeapons = {};
    const perDemoHighlights = [];
    const demoTrendRecords = [];
    const precomputedMetricsByDemo = [];
    const qualityAlerts = [];
    let demosCount = 0;

    for (const arch of matchingArchives) {
      const primaryDoc = await downloadDriveJsonFile(token, arch.matchFileId).catch(() => null);
      if (!primaryDoc) continue;

      const isOv = primaryDoc.contract === 'cs2-ai-overview';
      const [secondaryDoc, reportDoc] = await Promise.all([
        isOv && arch.rawFileId ? downloadDriveJsonFile(token, arch.rawFileId).catch(() => null) : Promise.resolve(null),
        arch.reportFileId ? downloadDriveJsonFile(token, arch.reportFileId).catch(() => null) : Promise.resolve(null),
      ]);

      if (isOv && secondaryDoc) {
        const pairCheck = verifyAiPairConsistency(primaryDoc, secondaryDoc);
        if (!pairCheck.ok) {
          qualityAlerts.push(`${arch.folderName}: ${pairCheck.error}`);
          continue;
        }
      }

      const playerQuery =
        matchDossierPlayer(primaryDoc, playerId, data.players, reportDoc)?.player_id ||
        matchDossierPlayer(primaryDoc, data.players?.find((x) => String(x.id) === String(playerId))?.name, data.players, reportDoc)?.player_id;
      if (!playerQuery) continue;

      const insights = computeDossierCoachingInsights(primaryDoc, data.players || [], data.matches || [], playerQuery, secondaryDoc, reportDoc, locale);
      const pm = insights?.focused_player_coaching;
      if (!pm) continue;

      const storedMetricEntry = (insights.precomputed_coaching_metrics?.player_metrics || [])
        .find((entry) => String(entry.player_id) === String(playerQuery));
      if (storedMetricEntry) {
        precomputedMetricsByDemo.push({
          mapName: arch.mapName || insights.map_name,
          scoreSummary: arch.scoreSummary,
          roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
          metrics: storedMetricEntry.metrics,
        });
      }

      demosCount += 1;
      if (insights.quality_status && insights.quality_status !== 'valid') {
        qualityAlerts.push(`${arch.folderName}: quality=${insights.quality_status}`);
      }
      extras.totalRounds += num(pm.agg.rounds_played);
      if (pm.agg.clutches_won != null) extras.clutchesWon += num(pm.agg.clutches_won);
      if (pm.agg.kast_pct != null) {
        extras.kastSum += num(pm.agg.kast_pct);
        extras.kastCount += 1;
      }

      ctAgg.rounds += pm.ct.rounds; ctAgg.kills += pm.ct.kills; ctAgg.deaths += pm.ct.deaths;
      ctAgg.assists += pm.ct.assists; ctAgg.dmg += Math.round(pm.ct.adr * pm.ct.rounds);
      ctAgg.openKills += pm.ct.openingKills; ctAgg.openDeaths += pm.ct.openingDeaths;

      tAgg.rounds += pm.t.rounds; tAgg.kills += pm.t.kills; tAgg.deaths += pm.t.deaths;
      tAgg.assists += pm.t.assists; tAgg.dmg += Math.round(pm.t.adr * pm.t.rounds);
      tAgg.openKills += pm.t.openingKills; tAgg.openDeaths += pm.t.openingDeaths;

      extras.openingKills += pm.openingDuels.kills;
      extras.openingDeaths += pm.openingDuels.deaths;
      extras.tradeKills += pm.trades.tradeKills;
      extras.deathsTotal += pm.trades.deathsTotal;
      extras.deathsTraded += pm.trades.deathsTraded;
      if (pm.flashAudit.flashAssists != null) extras.flashAssists += pm.flashAudit.flashAssists;

      extras.k2 += pm.phases.multikills.k2; extras.k3 += pm.phases.multikills.k3;
      extras.k4 += pm.phases.multikills.k4; extras.k5 += pm.phases.multikills.k5;

      extras.flashesThrown += pm.utilityAudit.flashbang; extras.smokesThrown += pm.utilityAudit.smokegrenade;
      extras.heThrown += pm.utilityAudit.hegrenade; extras.molotovsThrown += pm.utilityAudit.molotov_inc;
      extras.zeroUtilRounds += pm.utilityAudit.zeroUtilRounds;
      extras.heDamage += pm.utilityAudit.heDamage; extras.molotovDamage += pm.utilityAudit.molotovDamage;

      extras.enemyBlinds += pm.flashAudit.enemyBlinds;
      extras.effectiveEnemyBlinds += pm.flashAudit.effectiveEnemyBlinds;
      extras.teamBlinds += pm.flashAudit.teamBlinds;
      extras.selfBlinds += pm.flashAudit.selfBlinds;

      extras.pistolRounds += pm.phases.pistol.rounds; extras.pistolKills += pm.phases.pistol.kills; extras.pistolDeaths += pm.phases.pistol.deaths;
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
      (pm.aimAndWeapons.topKillWeapons || []).forEach((w) => { weaponKills[w.weapon] = (weaponKills[w.weapon] || 0) + w.kills; });
      (pm.aimAndWeapons.killedByWeapons || []).forEach((w) => { killedByWeapons[w.weapon] = (killedByWeapons[w.weapon] || 0) + w.count; });

      const myTeamReport = (insights.teams_tactical_report || []).find((tr) => tr.teamId === pm.teamId) || null;
      const matchDateRef = scopedById.get(String(arch.siteMatchId))?.date || arch.createdAt || '';
      demoTrendRecords.push({
        date: matchDateRef,
        roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
        openingKills: pm.openingDuels?.kills ?? null,
        openingDeaths: pm.openingDuels?.deaths ?? null,
        untradedDeaths: pm.trades?.untradedDeaths ?? null,
        deathsTotal: pm.trades?.deathsTotal ?? null,
        utilityStatus: pm.utilityAudit?.utilityStatus || 'unavailable',
        utilDamage: pm.agg?.utility_damage ?? null,
        rounds: num(pm.agg?.rounds_played),
        enemyBlinds: pm.flashAudit?.enemyBlinds ?? null,
        teamBlinds: pm.flashAudit?.teamBlinds ?? null,
        selfBlinds: pm.flashAudit?.selfBlinds ?? null,
      });
      perDemoHighlights.push({
        folderName: arch.folderName,
        mapName: arch.mapName || insights.map_name,
        scoreSummary: arch.scoreSummary,
        qualityStatus: insights.quality_status,
        roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
        teamCTWinPct: myTeamReport?.ctSide?.winPct ?? null,
        teamTWinPct: myTeamReport?.tSide?.winPct ?? null,
        bestRound: pm.notableRounds?.bestRounds?.[0] || null,
        costlyRound: pm.notableRounds?.costlyRounds?.[0] || null,
      });
    }

    if (!demosCount) return null;
    const topWeapons = Object.entries(weaponKills).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([weapon, kills]) => ({ weapon, kills }));
    const nemesisWeapons = Object.entries(killedByWeapons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([weapon, count]) => ({ weapon, count }));
    const totalBlinds = extras.enemyBlinds + extras.teamBlinds + extras.selfBlinds;

    return {
      demosAnalyzedCount: demosCount,
      totalDemoRounds: extras.totalRounds,
      ...(precomputedMetricsByDemo.length ? { precomputedMetricsByDemo } : {}),
      ...(qualityAlerts.length ? { qualityAlerts } : {}),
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
      openingWinPct: extras.openingKills + extras.openingDeaths > 0 ? Math.round((extras.openingKills / (extras.openingKills + extras.openingDeaths)) * 100) : null,
      tradeKills: extras.tradeKills,
      untradedDeathPct: extras.deathsTotal ? Math.round(((extras.deathsTotal - extras.deathsTraded) / extras.deathsTotal) * 100) : 0,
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
        utilPer10Rounds: extras.totalRounds ? Math.round(((extras.flashesThrown + extras.smokesThrown + extras.heThrown + extras.molotovsThrown) / extras.totalRounds) * 100) / 10 : 0,
        zeroUtilRoundsPct: extras.totalRounds ? Math.round((extras.zeroUtilRounds / extras.totalRounds) * 100) : 0,
        heDamage: extras.heDamage,
        molotovDamage: extras.molotovDamage,
      },
      hitgroupDamagePct: hitgroupAgg.count
        ? { head: Math.round(hitgroupAgg.head / hitgroupAgg.count), chest: Math.round(hitgroupAgg.chest / hitgroupAgg.count), stomach: Math.round(hitgroupAgg.stomach / hitgroupAgg.count), limb: Math.round(hitgroupAgg.limb / hitgroupAgg.count) }
        : null,
      pistolPhase: {
        rounds: extras.pistolRounds, kills: extras.pistolKills, deaths: extras.pistolDeaths,
        kd: extras.pistolDeaths ? Math.round((extras.pistolKills / extras.pistolDeaths) * 100) / 100 : extras.pistolKills,
      },
      overtimePhase: extras.otRounds ? { rounds: extras.otRounds, kills: extras.otKills, deaths: extras.otDeaths } : null,
      clutchesWon: extras.clutchesWon,
      avgKastPct: extras.kastCount ? Math.round(extras.kastSum / extras.kastCount) : null,
      multikills: { k2: extras.k2, k3: extras.k3, k4: extras.k4, k5: extras.k5 },
      topWeapons,
      nemesisWeapons,
      recentDemoHighlights: perDemoHighlights.slice(-3),
      ...(demoTrendRecords.length ? { demoTrendRecords } : {}),
    };
  } catch {
    return null;
  }
}

function sanitizePersonalMatchesInput(rawList) {
  if (!Array.isArray(rawList)) return [];
  const allowedModes = new Set(['competitive', 'premier', 'faceit', 'wingman', 'casual', 'other']);
  const allowedSources = new Set(['manual', 'ocr', 'demo']);
  const out = [];
  const seenIds = new Set();

  for (const item of rawList.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const id = clean(item.id || '', 80);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    const s1 = Math.max(0, Math.round(num(item.team1Score ?? item.score1)));
    const s2 = Math.max(0, Math.round(num(item.team2Score ?? item.score2)));
    let result = clean(String(item.result || '').toUpperCase(), 4);
    if (!['W', 'L', 'T'].includes(result)) {
      result = s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T';
    }

    const stRaw = item.stats && typeof item.stats === 'object' ? item.stats : {};
    const stats = {
      kills: Math.max(0, Math.round(num(stRaw.kills))),
      deaths: Math.max(0, Math.round(num(stRaw.deaths))),
      assists: Math.max(0, Math.round(num(stRaw.assists))),
      hs: Math.max(0, Math.min(100, Math.round(num(stRaw.hs)))),
      damage: Math.max(0, Math.round(num(stRaw.damage))),
      adr: Math.max(0, Math.round(num(stRaw.adr) * 10) / 10),
      ef: Math.max(0, Math.round(num(stRaw.ef))),
      ud: Math.max(0, Math.round(num(stRaw.ud))),
      mvp: Math.max(0, Math.round(num(stRaw.mvp))),
    };

    const rawArch = item.demoArchive && typeof item.demoArchive === 'object' ? item.demoArchive : null;
    const ovId = rawArch ? clean(rawArch.overviewFileId || rawArch.matchFileId || '', 128) : '';
    const deepId = rawArch ? clean(rawArch.deepFileId || rawArch.rawFileId || '', 128) : '';
    const repId = rawArch ? clean(rawArch.reportFileId || '', 128) : '';
    const archFolderId = rawArch ? clean(rawArch.folderId || '', 128) : '';
    const demoArchive = (ovId && isValidDriveFileId(ovId)) || (deepId && isValidDriveFileId(deepId)) || archFolderId
      ? {
          folderId: isValidDriveFileId(archFolderId) ? archFolderId : '',
          folderName: clean(rawArch?.folderName || '', 120),
          overviewFileId: isValidDriveFileId(ovId) ? ovId : '',
          overviewFileName: clean(rawArch?.overviewFileName || '', 120),
          deepFileId: isValidDriveFileId(deepId) ? deepId : '',
          deepFileName: clean(rawArch?.deepFileName || '', 120),
          reportFileId: isValidDriveFileId(repId) ? repId : '',
          contractFormat: clean(rawArch?.contractFormat || 'cs2-ai-v1', 40),
        }
      : null;

    const mode = clean(item.mode || 'premier', 24);
    const source = clean(item.source || (demoArchive ? 'demo' : 'manual'), 16);
    out.push({
      id,
      date: clean(item.date || '', 40),
      mapName: clean(item.mapName || 'Unknown', 40) || 'Unknown',
      mode: allowedModes.has(mode) ? mode : 'premier',
      team1Score: s1,
      team2Score: s2,
      result,
      source: allowedSources.has(source) ? source : (demoArchive ? 'demo' : 'manual'),
      myTeamSide: Number(item.myTeamSide) === 2 ? 2 : 1,
      stats,
      score10: Math.round(scoreForMatchServer(stats) * 100) / 100,
      notes: clean(item.notes || '', 260),
      demoArchive,
    });
  }

  out.sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());
  return out;
}

function roundTrendValue(val, decimals = 2) {
  if (val == null || !Number.isFinite(Number(val))) return null;
  const f = 10 ** decimals;
  return Math.round(Number(val) * f) / f;
}

function evaluateTrendMetric({ recent, prior, higherIsBetter = true, flatThreshold = 0, decimals = 2, recentSample = 0, priorSample = 0, minPerWindow = 1, unit = '' }) {
  const rVal = roundTrendValue(recent, decimals);
  const pVal = roundTrendValue(prior, decimals);
  if (rVal == null || pVal == null || recentSample < minPerWindow || priorSample < minPerWindow) {
    return {
      status: 'insufficient_data',
      recent: rVal,
      prior: pVal,
      delta: null,
      trend: null,
      trend_code: null,
      unit,
      recent_sample: recentSample,
      prior_sample: priorSample,
    };
  }
  const rawDelta = roundTrendValue(rVal - pVal, decimals);
  const improvedDelta = higherIsBetter ? rawDelta : -rawDelta;
  let trend = 'ثابت';
  let trendCode = 'stable';
  if (Math.abs(rawDelta) >= flatThreshold) {
    if (improvedDelta > 0) {
      trend = 'بهبود';
      trendCode = 'improving';
    } else {
      trend = 'افت';
      trendCode = 'declining';
    }
  }
  return {
    status: 'available',
    recent: rVal,
    prior: pVal,
    delta: rawDelta,
    trend,
    trend_code: trendCode,
    unit,
    recent_sample: recentSample,
    prior_sample: priorSample,
  };
}

function computeDemoWindowMetrics(demoList = []) {
  const sum = {
    openKills: 0,
    openDeaths: 0,
    untraded: 0,
    deathsTotal: 0,
    utilDamage: 0,
    rounds: 0,
    teamAndSelfBlinds: 0,
    totalBlinds: 0,
    reliableCount: 0,
  };
  (Array.isArray(demoList) ? demoList : []).forEach((d) => {
    if (!d) return;
    if (d.roundDerivedMetricsReliable === true) {
      sum.reliableCount += 1;
      if (d.openingKills != null && d.openingDeaths != null) {
        sum.openKills += num(d.openingKills);
        sum.openDeaths += num(d.openingDeaths);
      }
      if (d.untradedDeaths != null && d.deathsTotal != null) {
        sum.untraded += num(d.untradedDeaths);
        sum.deathsTotal += num(d.deathsTotal);
      }
    }
    if (d.utilityStatus !== 'unavailable' && d.utilDamage != null && num(d.rounds) > 0) {
      sum.utilDamage += num(d.utilDamage);
      sum.rounds += num(d.rounds);
    }
    if (d.enemyBlinds != null || d.teamBlinds != null || d.selfBlinds != null) {
      const eb = num(d.enemyBlinds);
      const tb = num(d.teamBlinds);
      const sb = num(d.selfBlinds);
      sum.teamAndSelfBlinds += tb + sb;
      sum.totalBlinds += eb + tb + sb;
    }
  });
  const openTotal = sum.openKills + sum.openDeaths;
  return {
    openingWinPct: openTotal > 0 ? (sum.openKills / openTotal) * 100 : null,
    openTotal,
    untradedDeathPct: sum.deathsTotal > 0 ? (sum.untraded / sum.deathsTotal) * 100 : null,
    deathsTotal: sum.deathsTotal,
    utilDamagePerRound: sum.rounds > 0 ? sum.utilDamage / sum.rounds : null,
    roundsTotal: sum.rounds,
    friendlyBlindPct: sum.totalBlinds > 0 ? (sum.teamAndSelfBlinds / sum.totalBlinds) * 100 : null,
    totalBlinds: sum.totalBlinds,
    reliableCount: sum.reliableCount,
  };
}

function computeCoreWindowMetrics(matchList = []) {
  let kills = 0;
  let deaths = 0;
  let decided = 0;
  let wins = 0;
  let adrSum = 0;
  let adrCount = 0;
  let hsSum = 0;
  let hsCount = 0;
  let udSum = 0;
  let udCount = 0;
  let udNonZero = false;

  (Array.isArray(matchList) ? matchList : []).forEach((m) => {
    if (!m) return;
    kills += num(m.kills);
    deaths += num(m.deaths);
    if (m.won === true || m.won === false) {
      decided += 1;
      if (m.won === true) wins += 1;
    }
    if (m.adr != null && Number.isFinite(Number(m.adr)) && Number(m.adr) > 0) {
      adrSum += Number(m.adr);
      adrCount += 1;
    }
    if (m.hsPct != null && Number.isFinite(Number(m.hsPct)) && Number(m.hsPct) >= 0) {
      hsSum += Math.min(100, Number(m.hsPct));
      hsCount += 1;
    }
    if (m.ud != null && Number.isFinite(Number(m.ud)) && Number(m.ud) >= 0) {
      udSum += Number(m.ud);
      udCount += 1;
      if (Number(m.ud) > 0) udNonZero = true;
    }
  });

  return {
    games: matchList.length,
    kills,
    deaths,
    kd: deaths > 0 ? kills / deaths : null,
    winRatePct: decided > 0 ? (wins / decided) * 100 : null,
    decidedGames: decided,
    adrAvg: adrCount > 0 ? adrSum / adrCount : null,
    adrCount,
    hsPctAvg: hsCount > 0 ? hsSum / hsCount : null,
    hsCount,
    udPerGame: udCount > 0 && udNonZero ? udSum / udCount : null,
    udCount: udNonZero ? udCount : 0,
  };
}

function computeMultiMatchTrends(matchEntries = [], options = {}) {
  const locale = normalizeServerLocale(options.locale) || 'fa';
  const sourceLabel = clean(options.sourceLabel || 'group', 24) || 'group';
  const windowSize = Math.max(3, Math.floor(num(options.windowSize) || 5));
  const minPerWindow = Math.max(2, Math.floor(num(options.minPerWindow) || 3));
  const demoRecordsRaw = Array.isArray(options.demoRecords) ? options.demoRecords : [];

  const sorted = (Array.isArray(matchEntries) ? matchEntries : [])
    .map((m, idx) => ({ m, idx, ts: m?.date ? new Date(m.date).getTime() : NaN }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.ts);
      const bValid = Number.isFinite(b.ts);
      if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts;
      return a.idx - b.idx;
    })
    .map((x) => x.m);

  const totalMatches = sorted.length;
  let coreStatus = 'insufficient_data';
  let compareSize = 0;
  let sampleQuality = 'low';
  let windowLabel = null;
  let recentMatches = [];
  let priorMatches = [];

  if (totalMatches >= windowSize * 2) {
    compareSize = windowSize;
    coreStatus = 'available';
    sampleQuality = 'high';
    windowLabel = `last_${compareSize}_vs_prior_${compareSize}`;
    recentMatches = sorted.slice(-compareSize);
    priorMatches = sorted.slice(-(compareSize * 2), -compareSize);
  } else if (totalMatches >= minPerWindow * 2) {
    compareSize = Math.floor(totalMatches / 2);
    coreStatus = 'limited';
    sampleQuality = 'moderate';
    windowLabel = `last_${compareSize}_vs_prior_${compareSize}`;
    recentMatches = sorted.slice(-compareSize);
    priorMatches = sorted.slice(-(compareSize * 2), -compareSize);
  }

  let metrics = null;
  const improvingMetrics = [];
  const decliningMetrics = [];
  let overallMomentum = null;

  if (compareSize > 0) {
    const rw = computeCoreWindowMetrics(recentMatches);
    const pw = computeCoreWindowMetrics(priorMatches);
    metrics = {
      kd: evaluateTrendMetric({
        recent: rw.kd,
        prior: pw.kd,
        higherIsBetter: true,
        flatThreshold: 0.08,
        decimals: 2,
        recentSample: rw.deaths,
        priorSample: pw.deaths,
        minPerWindow: 5,
        unit: 'ratio',
      }),
      adr: evaluateTrendMetric({
        recent: rw.adrAvg,
        prior: pw.adrAvg,
        higherIsBetter: true,
        flatThreshold: 4.0,
        decimals: 1,
        recentSample: rw.adrCount,
        priorSample: pw.adrCount,
        minPerWindow: minPerWindow,
        unit: 'per_round',
      }),
      hs_pct: evaluateTrendMetric({
        recent: rw.hsPctAvg,
        prior: pw.hsPctAvg,
        higherIsBetter: true,
        flatThreshold: 3.0,
        decimals: 1,
        recentSample: rw.hsCount,
        priorSample: pw.hsCount,
        minPerWindow: minPerWindow,
        unit: 'percent',
      }),
      win_rate_pct: evaluateTrendMetric({
        recent: rw.winRatePct,
        prior: pw.winRatePct,
        higherIsBetter: true,
        flatThreshold: 10.0,
        decimals: 1,
        recentSample: rw.decidedGames,
        priorSample: pw.decidedGames,
        minPerWindow: minPerWindow,
        unit: 'percent',
      }),
      utility_damage_per_game: evaluateTrendMetric({
        recent: rw.udPerGame,
        prior: pw.udPerGame,
        higherIsBetter: true,
        flatThreshold: 12.0,
        decimals: 1,
        recentSample: rw.udCount,
        priorSample: pw.udCount,
        minPerWindow: minPerWindow,
        unit: 'per_game',
      }),
    };

    Object.entries(metrics).forEach(([key, entry]) => {
      if (entry.status !== 'available') return;
      if (entry.trend_code === 'improving') improvingMetrics.push(key);
      else if (entry.trend_code === 'declining') decliningMetrics.push(key);
    });

    const validCoreEntries = Object.values(metrics).filter((e) => e.status === 'available');
    var overallMomentumCode = null;
    if (validCoreEntries.length >= 2) {
      const score = improvingMetrics.length - decliningMetrics.length;
      if (score >= 1) {
        overallMomentumCode = 'improving';
        overallMomentum = tServer(locale, 'momentumImproving');
      } else if (score <= -1) {
        overallMomentumCode = 'declining';
        overallMomentum = tServer(locale, 'momentumDeclining');
      } else {
        overallMomentumCode = 'steady';
        overallMomentum = tServer(locale, 'momentumSteady');
      }
    }
  }

  // Optional demo-backed tactical trends (never mixed with non-demo rows)
  let demoTrends = null;
  if (demoRecordsRaw.length >= 4) {
    const demoSorted = demoRecordsRaw
      .map((d, idx) => ({ d, idx, ts: d?.date ? new Date(d.date).getTime() : NaN }))
      .sort((a, b) => {
        const aValid = Number.isFinite(a.ts);
        const bValid = Number.isFinite(b.ts);
        if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts;
        return a.idx - b.idx;
      })
      .map((x) => x.d);
    const dSize = Math.min(windowSize, Math.floor(demoSorted.length / 2));
    const recentDemos = demoSorted.slice(-dSize);
    const priorDemos = demoSorted.slice(-(dSize * 2), -dSize);
    const rd = computeDemoWindowMetrics(recentDemos);
    const pd = computeDemoWindowMetrics(priorDemos);
    const dMetrics = {
      opening_duel_win_pct: evaluateTrendMetric({
        recent: rd.openingWinPct,
        prior: pd.openingWinPct,
        higherIsBetter: true,
        flatThreshold: 5.0,
        decimals: 1,
        recentSample: rd.openTotal,
        priorSample: pd.openTotal,
        minPerWindow: 4,
        unit: 'percent',
      }),
      untraded_death_pct: evaluateTrendMetric({
        recent: rd.untradedDeathPct,
        prior: pd.untradedDeathPct,
        higherIsBetter: false,
        flatThreshold: 5.0,
        decimals: 1,
        recentSample: rd.deathsTotal,
        priorSample: pd.deathsTotal,
        minPerWindow: 6,
        unit: 'percent',
      }),
      utility_damage_per_round: evaluateTrendMetric({
        recent: rd.utilDamagePerRound,
        prior: pd.utilDamagePerRound,
        higherIsBetter: true,
        flatThreshold: 1.5,
        decimals: 1,
        recentSample: rd.roundsTotal,
        priorSample: pd.roundsTotal,
        minPerWindow: 15,
        unit: 'damage_per_round',
      }),
      friendly_blind_pct: evaluateTrendMetric({
        recent: rd.friendlyBlindPct,
        prior: pd.friendlyBlindPct,
        higherIsBetter: false,
        flatThreshold: 6.0,
        decimals: 1,
        recentSample: rd.totalBlinds,
        priorSample: pd.totalBlinds,
        minPerWindow: 4,
        unit: 'percent',
      }),
    };
    const hasAnyDemoMetric = Object.values(dMetrics).some((e) => e.status === 'available');
    Object.entries(dMetrics).forEach(([key, entry]) => {
      if (entry.status !== 'available') return;
      if (entry.trend_code === 'improving') improvingMetrics.push(key);
      else if (entry.trend_code === 'declining') decliningMetrics.push(key);
    });
    demoTrends = {
      status: hasAnyDemoMetric ? (dSize >= 3 ? 'available' : 'limited') : 'insufficient_data',
      window_label: `last_${dSize}_vs_prior_${dSize}_demos`,
      demos_compared: dSize * 2,
      metrics: dMetrics,
    };
  }

  const insufficientReason = coreStatus === 'insufficient_data'
    ? tServer(locale, 'insufficientMatchesTrend', { min: minPerWindow * 2, total: totalMatches })
    : '';
  return {
    source: sourceLabel,
    status: coreStatus,
    sample_quality: sampleQuality,
    total_matches: totalMatches,
    window_label: windowLabel,
    recent_window_games: compareSize,
    prior_window_games: compareSize,
    ...(coreStatus === 'insufficient_data'
      ? {
          reason: insufficientReason,
          reason_fa: insufficientReason,
        }
      : {}),
    overall_momentum: overallMomentum,
    overall_momentum_code: typeof overallMomentumCode !== 'undefined' ? overallMomentumCode : null,
    improving_metrics: improvingMetrics,
    declining_metrics: decliningMetrics,
    metrics,
    has_demo_trends: Boolean(demoTrends && demoTrends.status !== 'insufficient_data'),
    ...(demoTrends ? { demo_trends: demoTrends } : {}),
  };
}

function classifySampleConfidence(games, { high = 6, medium = 3, min = 1 } = {}) {
  const g = num(games);
  if (g >= high) return 'high';
  if (g >= medium) return 'medium';
  if (g >= min) return 'low';
  return 'none';
}

function smoothedWinRatePct(wins, decided, priorWeight = 2) {
  const d = num(decided);
  if (d <= 0) return null;
  const w = Math.min(d, Math.max(0, Number(wins) || 0));
  return roundTrendValue(((w + 0.5 * priorWeight) / (d + priorWeight)) * 100, 1);
}

const LOBBY_ROLE_LABELS_FA = {
  entry: 'انتری / Entry Fragger',
  lurker: 'لورکر / Closer',
  support: 'ساپورت / Support',
  anchor: 'انکر / Anchor',
  flex: 'فلکس / All-Rounder',
  insufficient_data: 'داده ناکافی',
};

const LOBBY_ROLE_LABELS_EN = {
  entry: 'Entry Fragger',
  lurker: 'Lurker / Closer',
  support: 'Support',
  anchor: 'Anchor',
  flex: 'Flex / All-Rounder',
  insufficient_data: 'Insufficient Data',
};

function classifyPlayerRoleFromStats(stats, lobbyAvg, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const roleLabels = isEn ? LOBBY_ROLE_LABELS_EN : LOBBY_ROLE_LABELS_FA;
  const games = num(stats?.games);
  if (games < 2 || !lobbyAvg || num(lobbyAvg.games) < 1) {
    const insReason = isEn
      ? (games === 0 ? 'No group matches recorded to determine role.' : `At least 2 matches are required for confident role classification (currently ${games}).`)
      : (games === 0 ? 'هیچ مسابقهٔ گروهی برای تعیین نقش ثبت نشده است.' : `برای تعیین نقش مطمئن حداقل ۲ بازی لازم است (فعلاً ${games} بازی).`);
    return {
      role: 'insufficient_data',
      role_label: roleLabels.insufficient_data,
      role_fa: roleLabels.insufficient_data,
      secondary_role: null,
      secondary_role_label: null,
      secondary_role_fa: null,
      confidence: 'none',
      reason: insReason,
      reason_fa: insReason,
    };
  }

  const adrRatio = lobbyAvg.adrAvg > 0 && stats.adrAvg != null ? stats.adrAvg / lobbyAvg.adrAvg : 1;
  const kdRatio = lobbyAvg.kd > 0 && stats.kd != null ? stats.kd / lobbyAvg.kd : 1;
  const kpgRatio = lobbyAvg.killsPerGame > 0 ? stats.killsPerGame / lobbyAvg.killsPerGame : 1;
  const survRatio = lobbyAvg.deathsPerGame > 0 ? lobbyAvg.deathsPerGame / Math.max(1, stats.deathsPerGame) : 1;
  const hasAst = lobbyAvg.assistsPerGame > 0;
  const hasEf = lobbyAvg.efPerGame > 0;
  const hasUd = lobbyAvg.udPerGame > 0;
  const astRatio = hasAst ? stats.assistsPerGame / lobbyAvg.assistsPerGame : 1;
  const efRatio = hasEf ? stats.efPerGame / lobbyAvg.efPerGame : 1;
  const udRatio = hasUd ? stats.udPerGame / lobbyAvg.udPerGame : 1;
  const mvpRatio = lobbyAvg.mvpPerGame > 0 ? stats.mvpPerGame / lobbyAvg.mvpPerGame : 1;

  const supportParts = [];
  if (hasAst) supportParts.push(astRatio - 1);
  if (hasEf) supportParts.push(efRatio - 1);
  if (hasUd) supportParts.push(udRatio - 1);
  const supportScore = supportParts.length
    ? supportParts.reduce((a, b) => a + b, 0) / supportParts.length
    : -0.5;

  const scores = {
    entry: 0.40 * (adrRatio - 1) + 0.30 * (kpgRatio - 1) + 0.20 * (kdRatio - 1) - 0.15 * (survRatio - 1),
    lurker: 0.35 * (kdRatio - 1) + 0.30 * (survRatio - 1) + 0.25 * (mvpRatio - 1) + 0.10 * (adrRatio - 1),
    support: supportScore,
    anchor: 0.45 * (survRatio - 1) + 0.30 * (hasUd ? udRatio - 1 : 0) + 0.15 * (kdRatio - 1) - 0.10 * Math.max(0, kpgRatio - 1.1),
  };

  const spreadRatios = [adrRatio, kdRatio, kpgRatio, survRatio];
  if (hasAst) spreadRatios.push(astRatio);
  if (hasEf) spreadRatios.push(efRatio);
  if (hasUd) spreadRatios.push(udRatio);
  const spread = Math.max(...spreadRatios) - Math.min(...spreadRatios);
  scores.flex = spread < 0.28 ? 0.14 : Math.max(-0.2, 0.08 - (spread - 0.28) * 0.25);

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const primary = ranked[0][0];
  const secondary = ranked[1] && ranked[1][1] > 0.04 ? ranked[1][0] : null;
  const confidence = classifySampleConfidence(games, { high: 8, medium: 4, min: 2 });

  let reasonText = '';
  if (isEn) {
    if (primary === 'entry') {
      reasonText = `Higher aggressive output than lobby average (ADR ${stats.adrAvg ?? '—'} vs ${lobbyAvg.adrAvg}, ${stats.killsPerGame} kills/match).`;
    } else if (primary === 'lurker') {
      reasonText = `Strong survival and round-closing impact (K/D ${stats.kd ?? '—'}, ${stats.deathsPerGame} deaths/match, ${stats.mvpPerGame} MVPs/match).`;
    } else if (primary === 'support') {
      reasonText = `High utility and assist contribution (AST ${stats.assistsPerGame}${hasEf ? `, EF ${stats.efPerGame}` : ''}${hasUd ? `, UD ${stats.udPerGame}` : ''}).`;
    } else if (primary === 'anchor') {
      reasonText = `Consistent survival below lobby deaths average (${stats.deathsPerGame} vs ${lobbyAvg.deathsPerGame} deaths/match${hasUd ? `, UD ${stats.udPerGame}` : ''}).`;
    } else {
      reasonText = 'Combat, survival, and utility metrics are well-balanced near lobby average.';
    }
  } else {
    if (primary === 'entry') {
      reasonText = `فشار تهاجمی بالاتر از میانگین لابی (ADR ${stats.adrAvg ?? '—'} در برابر ${lobbyAvg.adrAvg}، کیل/بازی ${stats.killsPerGame}).`;
    } else if (primary === 'lurker') {
      reasonText = `بقا و بستن راند مؤثر (K/D ${stats.kd ?? '—'}، مرگ/بازی ${stats.deathsPerGame}، MVP/بازی ${stats.mvpPerGame}).`;
    } else if (primary === 'support') {
      reasonText = `مشارکت بالا در یوتیلیتی و اسیست (AST ${stats.assistsPerGame}${hasEf ? `، EF ${stats.efPerGame}` : ''}${hasUd ? `، UD ${stats.udPerGame}` : ''}).`;
    } else if (primary === 'anchor') {
      reasonText = `ثبات و مرگ پایین‌تر از میانگین لابی (مرگ/بازی ${stats.deathsPerGame} در برابر ${lobbyAvg.deathsPerGame}${hasUd ? `، UD ${stats.udPerGame}` : ''}).`;
    } else {
      reasonText = 'شاخص‌های درگیری، بقا و یوتیلیتی متعادل و نزدیک به میانگین لابی است.';
    }
  }

  return {
    role: primary,
    role_label: roleLabels[primary] || primary,
    role_fa: roleLabels[primary] || primary,
    secondary_role: secondary,
    secondary_role_label: secondary ? (roleLabels[secondary] || secondary) : null,
    secondary_role_fa: secondary ? (roleLabels[secondary] || secondary) : null,
    confidence,
    reason: reasonText,
    reason_fa: reasonText,
  };
}

function computeLobbyTacticalAnalysis(data = {}, options = {}) {
  const locale = normalizeServerLocale(options.locale) || 'fa';
  const isEn = locale === 'en';
  const roleLabels = isEn ? LOBBY_ROLE_LABELS_EN : LOBBY_ROLE_LABELS_FA;
  const teams = Array.isArray(data.teams) ? data.teams : [];
  const players = Array.isArray(data.players) ? data.players : [];
  const mapsList = Array.isArray(data.maps) ? data.maps : [];
  const matches = Array.isArray(options.matches)
    ? options.matches
    : (Array.isArray(data.matches) ? data.matches : []);
  const lobbyState = options.lobbyState || data.lobbyState || {};

  const playerById = new Map(players.map((p) => [String(p.id), p]));
  const resolvePlayerName = (pid) => clean(playerById.get(String(pid))?.name || pid, 60);

  // Identify Team A (Fartang) and Team B (Bahare), with fallback to first two teams
  const teamAObj = teams.find((t) => String(t.id) === 'team-fartang')
    || teams.find((t) => /fartang|فرتنگ/i.test(`${t.name || ''} ${t.tag || ''}`))
    || teams[0]
    || { id: 'team-fartang', name: 'فرتنگ / Fartang', tag: 'Fartang' };
  const teamBObj = teams.find((t) => String(t.id) === 'team-bahare' && String(t.id) !== String(teamAObj.id))
    || teams.find((t) => String(t.id) !== String(teamAObj.id) && /bahare|بهاره/i.test(`${t.name || ''} ${t.tag || ''}`))
    || teams.find((t) => String(t.id) !== String(teamAObj.id))
    || { id: 'team-bahare', name: 'بهاره / Bahare', tag: 'Bahare' };

  const teamAId = String(teamAObj.id);
  const teamBId = String(teamBObj.id);
  const teamAName = clean(teamAObj.name, 60) || 'فرتنگ / Fartang';
  const teamBName = clean(teamBObj.name, 60) || 'بهاره / Bahare';

  // Resolve present rosters: prefer explicit lobby assignment, else default team rosters
  const assignedA = Array.isArray(lobbyState?.teamAssignment?.teamA)
    ? lobbyState.teamAssignment.teamA.map(String).filter((id) => playerById.has(id))
    : [];
  const assignedB = Array.isArray(lobbyState?.teamAssignment?.teamB)
    ? lobbyState.teamAssignment.teamB.map(String).filter((id) => playerById.has(id))
    : [];

  let rosterSource = 'lobby_assignment';
  let rosterA = [...new Set(assignedA)];
  let rosterB = [...new Set(assignedB)].filter((id) => !rosterA.includes(id));

  if (!rosterA.length && !rosterB.length) {
    rosterSource = 'default_teams';
    rosterA = players.filter((p) => String(p.teamId || '') === teamAId).map((p) => String(p.id));
    rosterB = players.filter((p) => String(p.teamId || '') === teamBId).map((p) => String(p.id));
  }

  const rosterASet = new Set(rosterA);
  const rosterBSet = new Set(rosterB);

  if (!matches.length || (!rosterA.length && !rosterB.length)) {
    const insLobbyReason = isEn
      ? (!matches.length
          ? 'At least one recorded 5v5 group match is required for lobby analysis.'
          : 'Player rosters for both teams are not defined.')
      : (!matches.length
          ? 'برای تحلیل لابی ۵v۵ حداقل یک مسابقهٔ گروهی ثبت‌شده لازم است.'
          : 'ترکیب بازیکنان حاضر در دو تیم مشخص نیست.');
    return {
      status: 'insufficient_data',
      locale,
      roster_source: rosterSource,
      matches_analyzed: matches.length,
      teams: {
        team_a: { id: teamAId, name: teamAName, roster_count: rosterA.length, roster: rosterA.map(resolvePlayerName) },
        team_b: { id: teamBId, name: teamBName, roster_count: rosterB.length, roster: rosterB.map(resolvePlayerName) },
      },
      reason: insLobbyReason,
      reason_fa: insLobbyReason,
      pick_ban_recommendations: null,
      roles_by_team: { team_a: [], team_b: [] },
      team_role_coverage: null,
      team_h2h: null,
      synergy: { team_a: { strongest_duos: [], weakest_duos: [] }, team_b: { strongest_duos: [], weakest_duos: [] } },
      head_to_head_duels: { total_pairs_observed: 0, note: '', note_fa: '', top_matchups: [] },
    };
  }

  // Canonical map pool (active maps + any map present in matches)
  const bo3NormSet = new Set(BO3_MAP_NAMES.map((n) => normalizeDemoMapName(n).toLowerCase()));
  const mapCatalog = new Map();
  mapsList.filter((m) => m && m.active !== false).forEach((m) => {
    const label = normalizeDemoMapName(m.name || m.id || 'Unknown');
    const key = label.toLowerCase();
    if (!mapCatalog.has(key)) {
      mapCatalog.set(key, {
        map_id: String(m.id || ''),
        map_name: label,
        in_bo3_pool: bo3NormSet.has(key),
      });
    }
  });
  matches.forEach((m) => {
    const label = normalizeDemoMapName(m?.mapName || m?.mapId || '');
    if (!label) return;
    const key = label.toLowerCase();
    if (!mapCatalog.has(key)) {
      mapCatalog.set(key, {
        map_id: String(m?.mapId || ''),
        map_name: label,
        in_bo3_pool: bo3NormSet.has(key),
      });
    }
  });

  // 1) Lobby-wide baseline averages + per-player career aggregation + map/synergy/H2H accumulators
  const lobbyTot = {
    games: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    adrSum: 0,
    adrCount: 0,
    hsSum: 0,
    hsCount: 0,
    ef: 0,
    ud: 0,
    mvp: 0,
    scoreSum: 0,
  };
  const playerAggMap = new Map();
  const getPlayerAgg = (pid) => {
    if (!playerAggMap.has(pid)) {
      playerAggMap.set(pid, {
        id: pid,
        name: resolvePlayerName(pid),
        games: 0,
        wins: 0,
        decided: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        adrSum: 0,
        adrCount: 0,
        hsSum: 0,
        hsCount: 0,
        ef: 0,
        ud: 0,
        mvp: 0,
        scoreSum: 0,
        byMap: new Map(),
      });
    }
    return playerAggMap.get(pid);
  };

  const mapStatsAcc = new Map();
  const getMapAcc = (mapKey) => {
    if (!mapStatsAcc.has(mapKey)) {
      const mkSide = () => ({
        unique_matches: 0,
        unique_decided_matches: 0,
        match_win_fraction_sum: 0,
        player_games: 0,
        player_decided: 0,
        player_wins: 0,
        kills: 0,
        deaths: 0,
        adrSum: 0,
        adrCount: 0,
        ratingSum: 0,
      });
      mapStatsAcc.set(mapKey, {
        team_a: mkSide(),
        team_b: mkSide(),
        h2h: { matches: 0, team_a_wins: 0, team_b_wins: 0, ties: 0 },
      });
    }
    return mapStatsAcc.get(mapKey);
  };

  const teamH2h = {
    matches_played: 0,
    team_a_wins: 0,
    team_b_wins: 0,
    ties: 0,
    scoreASum: 0,
    scoreBSum: 0,
    recent: [],
  };

  const synergyAcc = {
    team_a: new Map(),
    team_b: new Map(),
  };
  const h2hDuelAcc = new Map();

  const sortedMatches = matches
    .map((m, idx) => ({ m, idx, ts: m?.date ? new Date(m.date).getTime() : NaN }))
    .sort((a, b) => {
      const aV = Number.isFinite(a.ts);
      const bV = Number.isFinite(b.ts);
      if (aV && bV && a.ts !== b.ts) return a.ts - b.ts;
      return a.idx - b.idx;
    })
    .map((x) => x.m);

  const pairKey = (id1, id2) => (id1 < id2 ? `${id1}::${id2}` : `${id2}::${id1}`);

  sortedMatches.forEach((m) => {
    if (!m) return;
    const stats = (Array.isArray(m.stats) ? m.stats : []).filter((s) => s && s.playerId);
    const mapLabel = normalizeDemoMapName(m.mapName || m.mapId || 'Unknown');
    const mapKey = mapLabel.toLowerCase();
    const mapAcc = getMapAcc(mapKey);
    const winnerId = m.winnerId ? String(m.winnerId) : '';
    const t1Id = String(m.team1Id || '');
    const t2Id = String(m.team2Id || '');

    // Direct team H2H (Team A vs Team B)
    const isDirectH2h = (t1Id === teamAId && t2Id === teamBId) || (t1Id === teamBId && t2Id === teamAId);
    if (isDirectH2h) {
      const sA = t1Id === teamAId ? num(m.score1) : num(m.score2);
      const sB = t1Id === teamAId ? num(m.score2) : num(m.score1);
      teamH2h.matches_played += 1;
      teamH2h.scoreASum += sA;
      teamH2h.scoreBSum += sB;
      mapAcc.h2h.matches += 1;
      let resChar = 'T';
      if (winnerId === teamAId) {
        teamH2h.team_a_wins += 1;
        mapAcc.h2h.team_a_wins += 1;
        resChar = 'A';
      } else if (winnerId === teamBId) {
        teamH2h.team_b_wins += 1;
        mapAcc.h2h.team_b_wins += 1;
        resChar = 'B';
      } else {
        teamH2h.ties += 1;
        mapAcc.h2h.ties += 1;
      }
      teamH2h.recent.push({
        date: String(m.date || '').slice(0, 10),
        map: mapLabel,
        score_a: sA,
        score_b: sB,
        winner: resChar === 'A' ? 'team_a' : resChar === 'B' ? 'team_b' : 'tie',
      });
    }

    // Track per-match present roster contributions to avoid over-counting confidence
    const sideMatchBuf = {
      team_a: { count: 0, decided: 0, wins: 0 },
      team_b: { count: 0, decided: 0, wins: 0 },
    };

    const presentAInMatch = [];
    const presentBInMatch = [];

    stats.forEach((s) => {
      const pid = String(s.playerId);
      const tid = String(s.teamId || '');
      const k = num(s.kills);
      const d = num(s.deaths);
      const a = num(s.assists);
      const hasAdr = s.adr != null && Number.isFinite(Number(s.adr)) && Number(s.adr) > 0;
      const adrVal = hasAdr ? Number(s.adr) : 0;
      const hasHs = s.hs != null && Number.isFinite(Number(s.hs)) && Number(s.hs) >= 0;
      const hsVal = hasHs ? Math.min(100, Number(s.hs)) : 0;
      const ef = num(s.ef);
      const ud = num(s.ud);
      const mvp = mvpVal(s.mvp);
      const rating = scoreForMatchServer(s);
      const won = winnerId && tid ? winnerId === tid : null;

      lobbyTot.games += 1;
      lobbyTot.kills += k;
      lobbyTot.deaths += d;
      lobbyTot.assists += a;
      if (hasAdr) {
        lobbyTot.adrSum += adrVal;
        lobbyTot.adrCount += 1;
      }
      if (hasHs) {
        lobbyTot.hsSum += hsVal;
        lobbyTot.hsCount += 1;
      }
      lobbyTot.ef += ef;
      lobbyTot.ud += ud;
      lobbyTot.mvp += mvp;
      lobbyTot.scoreSum += rating;

      const pa = getPlayerAgg(pid);
      pa.games += 1;
      if (won !== null) {
        pa.decided += 1;
        if (won) pa.wins += 1;
      }
      pa.kills += k;
      pa.deaths += d;
      pa.assists += a;
      if (hasAdr) {
        pa.adrSum += adrVal;
        pa.adrCount += 1;
      }
      if (hasHs) {
        pa.hsSum += hsVal;
        pa.hsCount += 1;
      }
      pa.ef += ef;
      pa.ud += ud;
      pa.mvp += mvp;
      pa.scoreSum += rating;

      const pm = pa.byMap.get(mapLabel) || { map: mapLabel, games: 0, wins: 0, decided: 0, k: 0, d: 0, ratingSum: 0 };
      pm.games += 1;
      if (won !== null) {
        pm.decided += 1;
        if (won) pm.wins += 1;
      }
      pm.k += k;
      pm.d += d;
      pm.ratingSum += rating;
      pa.byMap.set(mapLabel, pm);

      const row = { pid, tid, k, d, a, adrVal, hasAdr, rating, won };

      if (rosterASet.has(pid)) {
        presentAInMatch.push(row);
        const sa = mapAcc.team_a;
        sa.player_games += 1;
        sa.kills += k;
        sa.deaths += d;
        sa.ratingSum += rating;
        if (hasAdr) {
          sa.adrSum += adrVal;
          sa.adrCount += 1;
        }
        sideMatchBuf.team_a.count += 1;
        if (won !== null) {
          sa.player_decided += 1;
          if (won) sa.player_wins += 1;
          sideMatchBuf.team_a.decided += 1;
          if (won) sideMatchBuf.team_a.wins += 1;
        }
      }
      if (rosterBSet.has(pid)) {
        presentBInMatch.push(row);
        const sb = mapAcc.team_b;
        sb.player_games += 1;
        sb.kills += k;
        sb.deaths += d;
        sb.ratingSum += rating;
        if (hasAdr) {
          sb.adrSum += adrVal;
          sb.adrCount += 1;
        }
        sideMatchBuf.team_b.count += 1;
        if (won !== null) {
          sb.player_decided += 1;
          if (won) sb.player_wins += 1;
          sideMatchBuf.team_b.decided += 1;
          if (won) sideMatchBuf.team_b.wins += 1;
        }
      }
    });

    ['team_a', 'team_b'].forEach((sk) => {
      if (sideMatchBuf[sk].count > 0) {
        mapAcc[sk].unique_matches += 1;
        if (sideMatchBuf[sk].decided > 0) {
          mapAcc[sk].unique_decided_matches += 1;
          mapAcc[sk].match_win_fraction_sum += sideMatchBuf[sk].wins / sideMatchBuf[sk].decided;
        }
      }
    });

    // Teammate synergy (same match AND same team)
    const addSynergyForSide = (sideKey, list) => {
      const store = synergyAcc[sideKey];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const p1 = list[i];
          const p2 = list[j];
          if (!p1.tid || p1.tid !== p2.tid) continue;
          const k = pairKey(p1.pid, p2.pid);
          const idLow = p1.pid < p2.pid ? p1.pid : p2.pid;
          const idHigh = p1.pid < p2.pid ? p2.pid : p1.pid;
          const cur = store.get(k) || {
            p1: idLow,
            p2: idHigh,
            games: 0,
            decided: 0,
            wins: 0,
            kills: 0,
            deaths: 0,
            adrSum: 0,
            adrCount: 0,
            ratingSum: 0,
          };
          cur.games += 1;
          if (p1.won !== null) {
            cur.decided += 1;
            if (p1.won) cur.wins += 1;
          }
          cur.kills += p1.k + p2.k;
          cur.deaths += p1.d + p2.d;
          if (p1.hasAdr) { cur.adrSum += p1.adrVal; cur.adrCount += 1; }
          if (p2.hasAdr) { cur.adrSum += p2.adrVal; cur.adrCount += 1; }
          cur.ratingSum += (p1.rating + p2.rating) / 2;
          store.set(k, cur);
        }
      }
    };
    addSynergyForSide('team_a', presentAInMatch);
    addSynergyForSide('team_b', presentBInMatch);

    // Individual opponent matchups (Fartang player vs Bahare player on opposite teams)
    for (const pA of presentAInMatch) {
      for (const pB of presentBInMatch) {
        if (!pA.tid || !pB.tid || pA.tid === pB.tid) continue;
        const dk = `${pA.pid}::vs::${pB.pid}`;
        const cur = h2hDuelAcc.get(dk) || {
          pA: pA.pid,
          pB: pB.pid,
          matches: 0,
          winsA: 0,
          winsB: 0,
          ties: 0,
          kA: 0, dA: 0, adrASum: 0, adrACount: 0, ratingASum: 0,
          kB: 0, dB: 0, adrBSum: 0, adrBCount: 0, ratingBSum: 0,
          edgeA: 0, edgeB: 0,
        };
        cur.matches += 1;
        if (pA.won === true) cur.winsA += 1;
        else if (pB.won === true) cur.winsB += 1;
        else cur.ties += 1;
        cur.kA += pA.k; cur.dA += pA.d; cur.ratingASum += pA.rating;
        if (pA.hasAdr) { cur.adrASum += pA.adrVal; cur.adrACount += 1; }
        cur.kB += pB.k; cur.dB += pB.d; cur.ratingBSum += pB.rating;
        if (pB.hasAdr) { cur.adrBSum += pB.adrVal; cur.adrBCount += 1; }
        if (pA.rating > pB.rating + 0.15) cur.edgeA += 1;
        else if (pB.rating > pA.rating + 0.15) cur.edgeB += 1;
        h2hDuelAcc.set(dk, cur);
      }
    }
  });

  const lobbyAvg = {
    games: lobbyTot.games,
    killsPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.kills / lobbyTot.games, 1) : 0,
    deathsPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.deaths / lobbyTot.games, 1) : 0,
    kd: lobbyTot.deaths > 0 ? roundTrendValue(lobbyTot.kills / lobbyTot.deaths, 2) : null,
    adrAvg: lobbyTot.adrCount > 0 ? roundTrendValue(lobbyTot.adrSum / lobbyTot.adrCount, 1) : 0,
    hsPct: lobbyTot.hsCount > 0 ? roundTrendValue(lobbyTot.hsSum / lobbyTot.hsCount, 1) : 0,
    assistsPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.assists / lobbyTot.games, 1) : 0,
    efPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.ef / lobbyTot.games, 1) : 0,
    udPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.ud / lobbyTot.games, 1) : 0,
    mvpPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.mvp / lobbyTot.games, 2) : 0,
    avgScore: lobbyTot.games ? roundTrendValue(lobbyTot.scoreSum / lobbyTot.games, 1) : 0,
  };

  // 2) Format map pick/ban breakdown (confidence strictly tied to unique_matches)
  const formatMapSide = (s) => {
    const rawWinRate = s.unique_decided_matches > 0
      ? roundTrendValue((s.match_win_fraction_sum / s.unique_decided_matches) * 100, 1)
      : null;
    const smoothedWr = s.unique_decided_matches > 0
      ? smoothedWinRatePct(s.match_win_fraction_sum, s.unique_decided_matches, 2)
      : null;
    return {
      unique_matches: s.unique_matches,
      player_games: s.player_games,
      win_rate_pct: rawWinRate,
      smoothed_win_rate_pct: smoothedWr,
      kd: s.deaths > 0 ? roundTrendValue(s.kills / s.deaths, 2) : null,
      adr_avg: s.adrCount > 0 ? roundTrendValue(s.adrSum / s.adrCount, 1) : null,
      avg_rating: s.player_games > 0 ? roundTrendValue(s.ratingSum / s.player_games, 1) : null,
      confidence: classifySampleConfidence(s.unique_matches, { high: 6, medium: 3, min: 1 }),
    };
  };

  const perMapBreakdown = Array.from(mapCatalog.entries()).map(([mapKey, meta]) => {
    const acc = mapStatsAcc.get(mapKey);
    const teamA = acc ? formatMapSide(acc.team_a) : {
      unique_matches: 0, player_games: 0, win_rate_pct: null, smoothed_win_rate_pct: null,
      kd: null, adr_avg: null, avg_rating: null, confidence: 'none',
    };
    const teamB = acc ? formatMapSide(acc.team_b) : {
      unique_matches: 0, player_games: 0, win_rate_pct: null, smoothed_win_rate_pct: null,
      kd: null, adr_avg: null, avg_rating: null, confidence: 'none',
    };
    const h2hOnMap = acc ? { ...acc.h2h } : { matches: 0, team_a_wins: 0, team_b_wins: 0, ties: 0 };
    const totalSamples = teamA.unique_matches + teamB.unique_matches;
    const minSideSamples = Math.min(teamA.unique_matches, teamB.unique_matches);
    const comparisonConfidence = totalSamples === 0
      ? 'none'
      : minSideSamples === 0
        ? 'low'
        : classifySampleConfidence(minSideSamples, { high: 5, medium: 3, min: 1 });

    let edgeAPct = null;
    let favoredTeam = null;
    if (teamA.smoothed_win_rate_pct !== null || teamB.smoothed_win_rate_pct !== null) {
      const sA = teamA.smoothed_win_rate_pct !== null ? teamA.smoothed_win_rate_pct : 50;
      const sB = teamB.smoothed_win_rate_pct !== null ? teamB.smoothed_win_rate_pct : 50;
      edgeAPct = roundTrendValue(sA - sB, 1);
      favoredTeam = Math.abs(edgeAPct) < 4 ? 'even' : (edgeAPct > 0 ? 'team_a' : 'team_b');
    }

    return {
      map_id: meta.map_id,
      map_name: meta.map_name,
      in_bo3_pool: meta.in_bo3_pool,
      team_a: teamA,
      team_b: teamB,
      h2h_on_map: h2hOnMap,
      edge_a_minus_b_pct: edgeAPct,
      favored_team: favoredTeam,
      comparison_confidence: comparisonConfidence,
    };
  }).sort((a, b) => (b.team_a.unique_matches + b.team_b.unique_matches) - (a.team_a.unique_matches + a.team_b.unique_matches));

  const buildSidePickBan = (sideKey, oppKey, sideName) => {
    const played = perMapBreakdown.filter((m) => m[sideKey].unique_matches > 0);
    const unplayed = perMapBreakdown.filter((m) => m[sideKey].unique_matches === 0).map((m) => m.map_name);

    const scoreForPick = (m) => {
      const sWr = m[sideKey].smoothed_win_rate_pct ?? 50;
      const edge = m.edge_a_minus_b_pct !== null
        ? (sideKey === 'team_a' ? m.edge_a_minus_b_pct : -m.edge_a_minus_b_pct)
        : 0;
      const ratingBonus = m[sideKey].avg_rating !== null && lobbyAvg.avgScore > 0
        ? (m[sideKey].avg_rating - lobbyAvg.avgScore) * 3
        : 0;
      return sWr + edge * 0.45 + ratingBonus;
    };

    const formatConfidenceLabel = (conf) => {
      if (isEn) return conf === 'high' ? 'high' : conf === 'medium' ? 'medium' : 'low';
      return conf === 'high' ? 'بالا' : conf === 'medium' ? 'متوسط' : 'پایین';
    };

    const pickRanked = [...played].sort((a, b) => scoreForPick(b) - scoreForPick(a) || b[sideKey].unique_matches - a[sideKey].unique_matches);
    const picks = pickRanked.slice(0, 3).map((m) => {
      const own = m[sideKey];
      const opp = m[oppKey];
      const pickReason = isEn
        ? `In ${own.unique_matches} ${sideName} match(es) on ${m.map_name} (${own.win_rate_pct ?? '—'}% win rate, confidence: ${formatConfidenceLabel(own.confidence)})${opp.unique_matches === 0 ? ' — opponent has no recorded history on this map.' : ''}`
        : `در ${own.unique_matches} بازی ${sideName} روی ${m.map_name} (نرخ برد ${own.win_rate_pct ?? '—'}%، اطمینان: ${formatConfidenceLabel(own.confidence)})${opp.unique_matches === 0 ? ' — حریف روی این مپ سابقه‌ای ندارد.' : ''}`;
      return {
        map_name: m.map_name,
        in_bo3_pool: m.in_bo3_pool,
        games: own.unique_matches,
        opponent_games: opp.unique_matches,
        win_rate_pct: own.win_rate_pct,
        smoothed_win_rate_pct: own.smoothed_win_rate_pct,
        avg_rating: own.avg_rating,
        confidence: own.confidence,
        reason: pickReason,
        reason_fa: pickReason,
      };
    });

    const pickNames = new Set(played.length >= 4 ? picks.slice(0, 2).map((p) => p.map_name) : []);
    const banPool = played.filter((m) => !pickNames.has(m.map_name));
    const banRanked = [...banPool].sort((a, b) => scoreForPick(a) - scoreForPick(b) || b[sideKey].unique_matches - a[sideKey].unique_matches);
    const bans = banRanked.slice(0, 3).map((m) => {
      const own = m[sideKey];
      const opp = m[oppKey];
      const banReason = isEn
        ? `Weakest recorded stats for ${sideName} across ${own.unique_matches} match(es) (${own.win_rate_pct ?? '—'}% win rate, confidence: ${formatConfidenceLabel(own.confidence)})${opp.win_rate_pct !== null && opp.unique_matches >= 2 ? ` — opponent holds a ${opp.win_rate_pct}% win rate across ${opp.unique_matches} matches.` : ''}`
        : `ضعیف‌ترین آمار ثبت‌شده برای ${sideName} در ${own.unique_matches} بازی (نرخ برد ${own.win_rate_pct ?? '—'}%، اطمینان: ${formatConfidenceLabel(own.confidence)})${opp.win_rate_pct !== null && opp.unique_matches >= 2 ? ` — حریف ${opp.win_rate_pct}% برد در ${opp.unique_matches} بازی دارد.` : ''}`;
      return {
        map_name: m.map_name,
        in_bo3_pool: m.in_bo3_pool,
        games: own.unique_matches,
        opponent_games: opp.unique_matches,
        win_rate_pct: own.win_rate_pct,
        smoothed_win_rate_pct: own.smoothed_win_rate_pct,
        avg_rating: own.avg_rating,
        confidence: own.confidence,
        reason: banReason,
        reason_fa: banReason,
      };
    });

    return { suggested_picks: picks, suggested_bans: bans, unplayed_maps: unplayed };
  };

  // 3) Suggested roles for present players
  const buildPlayerRoleRow = (pid) => {
    const agg = playerAggMap.get(pid);
    if (!agg || agg.games === 0) {
      const noGamesReason = isEn
        ? 'No group matches recorded for this player.'
        : 'هیچ بازی گروهی برای این بازیکن ثبت نشده است.';
      return {
        player_id: pid,
        name: resolvePlayerName(pid),
        games: 0,
        role: 'insufficient_data',
        role_label: roleLabels.insufficient_data,
        role_fa: roleLabels.insufficient_data,
        secondary_role: null,
        secondary_role_label: null,
        secondary_role_fa: null,
        confidence: 'none',
        reason: noGamesReason,
        reason_fa: noGamesReason,
        basis_metrics: null,
        best_map: null,
        worst_map: null,
      };
    }

    const stats = {
      games: agg.games,
      kd: agg.deaths > 0 ? roundTrendValue(agg.kills / agg.deaths, 2) : null,
      adrAvg: agg.adrCount > 0 ? roundTrendValue(agg.adrSum / agg.adrCount, 1) : null,
      hsPct: agg.hsCount > 0 ? roundTrendValue(agg.hsSum / agg.hsCount, 1) : null,
      killsPerGame: roundTrendValue(agg.kills / agg.games, 1),
      deathsPerGame: roundTrendValue(agg.deaths / agg.games, 1),
      assistsPerGame: roundTrendValue(agg.assists / agg.games, 1),
      efPerGame: roundTrendValue(agg.ef / agg.games, 1),
      udPerGame: roundTrendValue(agg.ud / agg.games, 1),
      mvpPerGame: roundTrendValue(agg.mvp / agg.games, 2),
      avgRating: roundTrendValue(agg.scoreSum / agg.games, 1),
      winRatePct: agg.decided > 0 ? roundTrendValue((agg.wins / agg.decided) * 100, 1) : null,
    };

    const roleInfo = classifyPlayerRoleFromStats(stats, lobbyAvg, locale);
    const mapArr = Array.from(agg.byMap.values())
      .map((x) => ({
        map: x.map,
        games: x.games,
        win_rate_pct: x.decided > 0 ? roundTrendValue((x.wins / x.decided) * 100, 1) : null,
        avg_rating: x.games > 0 ? roundTrendValue(x.ratingSum / x.games, 1) : null,
      }))
      .sort((a, b) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0) || b.games - a.games);

    const bestMap = mapArr.length ? mapArr[0] : null;
    const worstMap = mapArr.length >= 2 ? mapArr[mapArr.length - 1] : null;

    return {
      player_id: pid,
      name: agg.name,
      games: agg.games,
      ...roleInfo,
      basis_metrics: stats,
      best_map: bestMap,
      worst_map: worstMap,
    };
  };

  const rolesA = rosterA.map(buildPlayerRoleRow);
  const rolesB = rosterB.map(buildPlayerRoleRow);

  const summarizeRoleCoverage = (roleRows) => {
    const counts = {};
    const validRows = roleRows.filter((r) => r.role && r.role !== 'insufficient_data');
    validRows.forEach((r) => {
      counts[r.role] = (counts[r.role] || 0) + 1;
    });
    const coreRoles = ['entry', 'support', 'anchor', 'lurker'];
    const missing = coreRoles.filter((rk) => !counts[rk]);
    const missingLabels = missing.map((rk) => roleLabels[rk] || rk);
    return {
      classified_players: validRows.length,
      role_counts: counts,
      missing_core_roles: missing,
      missing_core_roles_labels: missingLabels,
      missing_core_roles_fa: missingLabels,
    };
  };

  // 4) Format synergy duos (baseline delta only when decided >= 2)
  const formatSynergy = (sideKey) => {
    const entries = Array.from(synergyAcc[sideKey].values()).map((d) => {
      const p1Agg = playerAggMap.get(d.p1);
      const p2Agg = playerAggMap.get(d.p2);
      const wr = d.decided > 0 ? roundTrendValue((d.wins / d.decided) * 100, 1) : null;
      let synergyDeltaWinPct = null;
      if (d.decided >= 2 && wr !== null && p1Agg?.decided > 0 && p2Agg?.decided > 0) {
        const baselineWr = (((p1Agg.wins / p1Agg.decided) + (p2Agg.wins / p2Agg.decided)) / 2) * 100;
        synergyDeltaWinPct = roundTrendValue(wr - baselineWr, 1);
      }
      return {
        player_1: resolvePlayerName(d.p1),
        player_2: resolvePlayerName(d.p2),
        games_together: d.games,
        wins_together: d.wins,
        win_rate_pct: wr,
        combined_kd: d.deaths > 0 ? roundTrendValue(d.kills / d.deaths, 2) : null,
        combined_adr_avg: d.adrCount > 0 ? roundTrendValue(d.adrSum / d.adrCount, 1) : null,
        combined_rating_avg: d.games > 0 ? roundTrendValue(d.ratingSum / d.games, 1) : null,
        synergy_delta_win_pct: synergyDeltaWinPct,
        confidence: classifySampleConfidence(d.games, { high: 5, medium: 3, min: 1 }),
      };
    });

    const strongPool = [...entries].sort((a, b) => {
      const aOk = a.games_together >= 2 ? 1 : 0;
      const bOk = b.games_together >= 2 ? 1 : 0;
      if (aOk !== bOk) return bOk - aOk;
      if ((b.synergy_delta_win_pct ?? -999) !== (a.synergy_delta_win_pct ?? -999)) {
        return (b.synergy_delta_win_pct ?? -999) - (a.synergy_delta_win_pct ?? -999);
      }
      return (b.win_rate_pct ?? -1) - (a.win_rate_pct ?? -1) || b.games_together - a.games_together;
    });
    const strongest = strongPool.slice(0, 4);
    const strongKeys = new Set(strongest.slice(0, 2).map((x) => `${x.player_1}::${x.player_2}`));

    const weakPool = entries
      .filter((e) => e.games_together >= 2 && !strongKeys.has(`${e.player_1}::${e.player_2}`))
      .sort((a, b) => {
        if ((a.synergy_delta_win_pct ?? 999) !== (b.synergy_delta_win_pct ?? 999)) {
          return (a.synergy_delta_win_pct ?? 999) - (b.synergy_delta_win_pct ?? 999);
        }
        return (a.win_rate_pct ?? 101) - (b.win_rate_pct ?? 101) || b.games_together - a.games_together;
      });

    return {
      total_pairs_observed: entries.length,
      strongest_duos: strongest,
      weakest_duos: weakPool.slice(0, 3),
    };
  };

  // 5) Format individual opponent matchups (Fartang vs Bahare)
  const allMatchups = Array.from(h2hDuelAcc.values()).map((d) => {
    const rA = roundTrendValue(d.ratingASum / d.matches, 1);
    const rB = roundTrendValue(d.ratingBSum / d.matches, 1);
    const diff = roundTrendValue(rA - rB, 1);
    const edgeHolder = d.matches < 2
      ? null
      : (Math.abs(diff) < 0.3 ? 'even' : (diff > 0 ? 'team_a' : 'team_b'));
    return {
      player_a: resolvePlayerName(d.pA),
      player_b: resolvePlayerName(d.pB),
      matches_against: d.matches,
      player_a_team_wins: d.winsA,
      player_b_team_wins: d.winsB,
      ties: d.ties,
      player_a_avg_rating: rA,
      player_b_avg_rating: rB,
      rating_diff_a_minus_b: diff,
      player_a_kd_vs: d.dA > 0 ? roundTrendValue(d.kA / d.dA, 2) : null,
      player_b_kd_vs: d.dB > 0 ? roundTrendValue(d.kB / d.dB, 2) : null,
      player_a_adr_vs: d.adrACount > 0 ? roundTrendValue(d.adrASum / d.adrACount, 1) : null,
      player_b_adr_vs: d.adrBCount > 0 ? roundTrendValue(d.adrBSum / d.adrBCount, 1) : null,
      player_a_rating_edge_count: d.edgeA,
      player_b_rating_edge_count: d.edgeB,
      edge_holder: edgeHolder,
      confidence: classifySampleConfidence(d.matches, { high: 5, medium: 3, min: 1 }),
    };
  }).sort((a, b) => b.matches_against - a.matches_against || Math.abs(b.rating_diff_a_minus_b) - Math.abs(a.rating_diff_a_minus_b));

  const teamH2hDecided = teamH2h.team_a_wins + teamH2h.team_b_wins;

  const h2hNote = isEn
    ? 'These stats reflect individual match performance when two players faced each other on opposing teams (not direct 1v1 duels, which require demo files).'
    : 'این آمار عملکرد فردی دو بازیکن هنگام بازی در تیم‌های مقابل هم است (نه دوئل مستقیم ۱v۱ که نیازمند فایل دمو است).';
  return {
    status: matches.length >= 3 ? 'available' : 'limited',
    locale,
    roster_source: rosterSource,
    matches_analyzed: matches.length,
    lobby_baseline_averages: lobbyAvg,
    teams: {
      team_a: { id: teamAId, name: teamAName, roster_count: rosterA.length, roster: rosterA.map(resolvePlayerName) },
      team_b: { id: teamBId, name: teamBName, roster_count: rosterB.length, roster: rosterB.map(resolvePlayerName) },
    },
    pick_ban_recommendations: {
      team_a: buildSidePickBan('team_a', 'team_b', teamAName),
      team_b: buildSidePickBan('team_b', 'team_a', teamBName),
      per_map_breakdown: perMapBreakdown,
    },
    roles_by_team: {
      team_a: rolesA,
      team_b: rolesB,
    },
    team_role_coverage: {
      team_a: summarizeRoleCoverage(rolesA),
      team_b: summarizeRoleCoverage(rolesB),
    },
    team_h2h: {
      matches_played: teamH2h.matches_played,
      team_a_wins: teamH2h.team_a_wins,
      team_b_wins: teamH2h.team_b_wins,
      ties: teamH2h.ties,
      team_a_win_rate_pct: teamH2hDecided > 0 ? roundTrendValue((teamH2h.team_a_wins / teamH2hDecided) * 100, 1) : null,
      avg_score_a: teamH2h.matches_played > 0 ? roundTrendValue(teamH2h.scoreASum / teamH2h.matches_played, 1) : null,
      avg_score_b: teamH2h.matches_played > 0 ? roundTrendValue(teamH2h.scoreBSum / teamH2h.matches_played, 1) : null,
      confidence: classifySampleConfidence(teamH2h.matches_played, { high: 6, medium: 3, min: 1 }),
      recent_5: teamH2h.recent.slice(-5),
    },
    synergy: {
      team_a: formatSynergy('team_a'),
      team_b: formatSynergy('team_b'),
    },
    head_to_head_duels: {
      total_pairs_observed: allMatchups.length,
      note: h2hNote,
      note_fa: h2hNote,
      top_matchups: allMatchups.slice(0, 8),
    },
  };
}

function buildDualComparisonMetricRow({ key, labelFa, labelEn, locale = 'fa', groupVal, personalVal, higherIsBetter = true, flatThreshold = 0, decimals = 1, unit = '' }) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const labelText = isEn ? (labelEn || labelFa) : labelFa;
  const gVal = groupVal == null || !Number.isFinite(Number(groupVal)) ? null : roundTrendValue(groupVal, decimals);
  const pVal = personalVal == null || !Number.isFinite(Number(personalVal)) ? null : roundTrendValue(personalVal, decimals);
  if (gVal === null || pVal === null) {
    return {
      metric: key,
      label: labelText,
      label_fa: labelText,
      group_5v5: gVal,
      personal_steam: pVal,
      delta_personal_minus_group: null,
      stronger_source: null,
      unit,
      status: 'unavailable',
    };
  }
  const delta = roundTrendValue(pVal - gVal, decimals);
  let strongerSource = null;
  if (higherIsBetter === true || higherIsBetter === false) {
    if (Math.abs(delta) < flatThreshold) {
      strongerSource = 'even';
    } else {
      const pBetter = higherIsBetter ? delta > 0 : delta < 0;
      strongerSource = pBetter ? 'personal' : 'group';
    }
  }
  return {
    metric: key,
    label: labelText,
    label_fa: labelText,
    group_5v5: gVal,
    personal_steam: pVal,
    delta_personal_minus_group: delta,
    stronger_source: strongerSource,
    unit,
    status: 'available',
  };
}

function compareGroupVsPersonalProfiles(groupInput = null, personalInput = null, locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const isEn = normLocale === 'en';
  const gs = groupInput?.statsSummary || null;
  const ps = personalInput?.statsSummary || null;
  const gGames = num(gs?.games);
  const pGames = num(ps?.games);

  const noteText = isEn
    ? 'This comparison displays both records side by side without ever merging or summing matches, win rates, or medals between the 5v5 lobby and personal Steam matches.'
    : 'این مقایسه دو کارنامه را مجزا و کنار هم نمایش می‌دهد و هیچ آمار، نرخ برد یا مدالی را بین لابی ۵v۵ و فضای استیم شخصی جمع نمی‌زند.';

  const baseMeta = {
    separate_sources_only: true,
    locale: normLocale,
    note: noteText,
    note_fa: noteText,
    group_games: gGames,
    personal_games: pGames,
  };

  if (!gs || !ps || gGames < 1 || pGames < 1) {
    const insReason = isEn
      ? (gGames < 1 && pGames < 1
          ? 'No matches are recorded in either source.'
          : gGames < 1
            ? 'At least one match in the 5v5 group lobby is required for comparison.'
            : 'At least one match in personal Steam workspace (CS2 Data) is required for comparison.')
      : (gGames < 1 && pGames < 1
          ? 'در هیچ‌کدام از دو منبع مسابقه‌ای ثبت نشده است.'
          : gGames < 1
            ? 'برای مقایسه، حداقل یک بازی در لابی گروهی ۵v۵ لازم است.'
            : 'برای مقایسه، حداقل یک بازی در فضای استیم شخصی (CS2 Data) لازم است.');
    return {
      ...baseMeta,
      status: 'insufficient_data',
      comparison_confidence: 'none',
      reason: insReason,
      reason_fa: insReason,
      core_comparison: null,
      shared_maps_comparison: [],
      group_only_maps: [],
      personal_only_maps: [],
      demo_comparison: null,
      momentum_comparison: null,
      highlights: [],
      highlights_fa: [],
    };
  }

  const minGames = Math.min(gGames, pGames);
  const comparisonConfidence = classifySampleConfidence(minGames, { high: 10, medium: 5, min: 1 });

  const gKd = (gs.deaths !== undefined && num(gs.deaths) === 0) ? null : (gs.kd ?? null);
  const pKd = (ps.deaths !== undefined && num(ps.deaths) === 0) ? null : (ps.kd ?? null);
  const gWr = gs.winRatePct ?? gs.winRate ?? null;
  const pWr = ps.winRatePct ?? ps.winRate ?? null;
  const gRating = gs.avgScore ?? gs.avgRating ?? null;
  const pRating = ps.avgScore ?? ps.avgRating ?? null;
  const gAst = gs.assistsPerGame ?? (gGames > 0 && gs.assists != null ? num(gs.assists) / gGames : null);
  const pAst = ps.assistsPerGame ?? (pGames > 0 && ps.assists != null ? num(ps.assists) / pGames : null);
  const gEf = gs.efPerGame ?? (gGames > 0 && gs.ef != null ? num(gs.ef) / gGames : null);
  const pEf = ps.efPerGame ?? (pGames > 0 && ps.ef != null ? num(ps.ef) / pGames : null);
  const gUd = gs.udPerGame ?? (gGames > 0 && gs.ud != null ? num(gs.ud) / gGames : null);
  const pUd = ps.udPerGame ?? (pGames > 0 && ps.ud != null ? num(ps.ud) / pGames : null);

  const coreComparison = {
    games: buildDualComparisonMetricRow({ key: 'games', labelFa: 'تعداد بازی', labelEn: 'Matches Played', locale: normLocale, groupVal: gGames, personalVal: pGames, higherIsBetter: null, decimals: 0, unit: 'games' }),
    win_rate_pct: buildDualComparisonMetricRow({ key: 'win_rate_pct', labelFa: 'نرخ برد', labelEn: 'Win Rate', locale: normLocale, groupVal: gWr, personalVal: pWr, higherIsBetter: true, flatThreshold: 6, decimals: 1, unit: 'percent' }),
    kd: buildDualComparisonMetricRow({ key: 'kd', labelFa: 'نسبت K/D', labelEn: 'K/D Ratio', locale: normLocale, groupVal: gKd, personalVal: pKd, higherIsBetter: true, flatThreshold: 0.08, decimals: 2, unit: 'ratio' }),
    adr_avg: buildDualComparisonMetricRow({ key: 'adr_avg', labelFa: 'میانگین ADR', labelEn: 'Average ADR', locale: normLocale, groupVal: gs.adrAvg, personalVal: ps.adrAvg, higherIsBetter: true, flatThreshold: 4, decimals: 1, unit: 'per_round' }),
    hs_pct: buildDualComparisonMetricRow({ key: 'hs_pct', labelFa: 'درصد هدشات', labelEn: 'Headshot %', locale: normLocale, groupVal: gs.hsPct ?? gs.hsAvgPct, personalVal: ps.hsPct ?? ps.hsAvgPct, higherIsBetter: true, flatThreshold: 3, decimals: 1, unit: 'percent' }),
    avg_rating: buildDualComparisonMetricRow({ key: 'avg_rating', labelFa: 'میانگین امتیاز', labelEn: 'Average Rating', locale: normLocale, groupVal: gRating, personalVal: pRating, higherIsBetter: true, flatThreshold: 0.3, decimals: 1, unit: 'score_10' }),
    assists_per_game: buildDualComparisonMetricRow({ key: 'assists_per_game', labelFa: 'اسیست/بازی', labelEn: 'Assists / Match', locale: normLocale, groupVal: gAst, personalVal: pAst, higherIsBetter: true, flatThreshold: 0.8, decimals: 1, unit: 'per_game' }),
    ef_per_game: buildDualComparisonMetricRow({ key: 'ef_per_game', labelFa: 'فلش موفق/بازی', labelEn: 'Enemies Flashed / Match', locale: normLocale, groupVal: gEf, personalVal: pEf, higherIsBetter: true, flatThreshold: 0.8, decimals: 1, unit: 'per_game' }),
    ud_per_game: buildDualComparisonMetricRow({ key: 'ud_per_game', labelFa: 'دمیج یوتیلیتی/بازی', labelEn: 'Utility Damage / Match', locale: normLocale, groupVal: gUd, personalVal: pUd, higherIsBetter: true, flatThreshold: 12, decimals: 1, unit: 'per_game' }),
  };

  // Shared maps comparison (normalized names, never summed)
  const normalizeMapList = (list) => {
    const out = new Map();
    (Array.isArray(list) ? list : []).forEach((m) => {
      if (!m) return;
      const label = normalizeDemoMapName(m.mapName || m.map || '');
      if (!label) return;
      const key = label.toLowerCase();
      const g = num(m.games);
      const wr = m.winRatePct ?? m.winRate ?? (g > 0 && m.wins != null ? (num(m.wins) / g) * 100 : null);
      out.set(key, {
        map_name: label,
        games: g,
        win_rate_pct: wr == null ? null : roundTrendValue(wr, 1),
        kd: m.kd == null ? null : roundTrendValue(m.kd, 2),
        adr_avg: m.adrAvg == null ? null : roundTrendValue(m.adrAvg, 1),
        avg_rating: m.avgScore ?? m.avgRating ?? null,
        confidence: classifySampleConfidence(g, { high: 6, medium: 3, min: 1 }),
      });
    });
    return out;
  };

  const gMaps = normalizeMapList(groupInput?.mapBreakdown);
  const pMaps = normalizeMapList(personalInput?.mapBreakdown);
  const sharedMapsComparison = [];
  const groupOnlyMaps = [];
  const personalOnlyMaps = [];

  for (const [key, gRow] of gMaps.entries()) {
    if (pMaps.has(key)) {
      const pRow = pMaps.get(key);
      const bothReliable = gRow.games >= 2 && pRow.games >= 2;
      const kdDelta = gRow.kd != null && pRow.kd != null ? roundTrendValue(pRow.kd - gRow.kd, 2) : null;
      const adrDelta = gRow.adr_avg != null && pRow.adr_avg != null ? roundTrendValue(pRow.adr_avg - gRow.adr_avg, 1) : null;
      let strongerSource = null;
      if (bothReliable && kdDelta != null) {
        strongerSource = Math.abs(kdDelta) < 0.08 ? 'even' : (kdDelta > 0 ? 'personal' : 'group');
      }
      sharedMapsComparison.push({
        map_name: gRow.map_name,
        group_5v5: gRow,
        personal_steam: pRow,
        delta_kd_personal_minus_group: kdDelta,
        delta_adr_personal_minus_group: adrDelta,
        stronger_source: strongerSource,
        comparison_confidence: classifySampleConfidence(Math.min(gRow.games, pRow.games), { high: 5, medium: 3, min: 1 }),
      });
    } else {
      groupOnlyMaps.push(gRow.map_name);
    }
  }
  for (const [key, pRow] of pMaps.entries()) {
    if (!gMaps.has(key)) personalOnlyMaps.push(pRow.map_name);
  }
  sharedMapsComparison.sort((a, b) =>
    Math.min(b.group_5v5.games, b.personal_steam.games) - Math.min(a.group_5v5.games, a.personal_steam.games)
  );

  // Optional demo tactical comparison (only when BOTH sides have demo summaries)
  const gDemo = groupInput?.demoSummary || null;
  const pDemo = personalInput?.demoSummary || null;
  let demoComparison = null;
  if (gDemo && pDemo && num(gDemo.demosAnalyzedCount) > 0 && num(pDemo.demosAnalyzedCount) > 0) {
    demoComparison = {
      status: 'available',
      group_demos_count: num(gDemo.demosAnalyzedCount),
      personal_demos_count: num(pDemo.demosAnalyzedCount),
      metrics: {
        opening_win_pct: buildDualComparisonMetricRow({ key: 'opening_win_pct', labelFa: 'نرخ برد دوئل اول', labelEn: 'Opening Duel Win %', locale: normLocale, groupVal: gDemo.openingWinPct, personalVal: pDemo.openingWinPct, higherIsBetter: true, flatThreshold: 5, decimals: 1, unit: 'percent' }),
        untraded_death_pct: buildDualComparisonMetricRow({ key: 'untraded_death_pct', labelFa: 'مرگ بی‌ترید', labelEn: 'Untraded Death %', locale: normLocale, groupVal: gDemo.untradedDeathPct, personalVal: pDemo.untradedDeathPct, higherIsBetter: false, flatThreshold: 5, decimals: 1, unit: 'percent' }),
        friendly_blind_pct: buildDualComparisonMetricRow({ key: 'friendly_blind_pct', labelFa: 'فلش روی هم‌تیمی/خود', labelEn: 'Friendly/Self Blind %', locale: normLocale, groupVal: gDemo.flashDiscipline?.friendlyBlindPct, personalVal: pDemo.flashDiscipline?.friendlyBlindPct, higherIsBetter: false, flatThreshold: 6, decimals: 1, unit: 'percent' }),
        ct_adr: buildDualComparisonMetricRow({ key: 'ct_adr', labelFa: 'ADR در ساید CT', labelEn: 'CT Side ADR', locale: normLocale, groupVal: gDemo.ctSide?.adr, personalVal: pDemo.ctSide?.adr, higherIsBetter: true, flatThreshold: 5, decimals: 1, unit: 'per_round' }),
        t_adr: buildDualComparisonMetricRow({ key: 't_adr', labelFa: 'ADR در ساید T', labelEn: 'T Side ADR', locale: normLocale, groupVal: gDemo.tSide?.adr, personalVal: pDemo.tSide?.adr, higherIsBetter: true, flatThreshold: 5, decimals: 1, unit: 'per_round' }),
      },
    };
  }

  // Momentum comparison from independent multi-match trends
  const gMom = groupInput?.trends?.overall_momentum || null;
  const pMom = personalInput?.trends?.overall_momentum || null;
  const gMomCode = groupInput?.trends?.overall_momentum_code || (gMom === 'بهبود' || gMom === 'Improving' ? 'improving' : gMom === 'افت' || gMom === 'Declining' ? 'declining' : gMom ? 'steady' : null);
  const pMomCode = personalInput?.trends?.overall_momentum_code || (pMom === 'بهبود' || pMom === 'Improving' ? 'improving' : pMom === 'افت' || pMom === 'Declining' ? 'declining' : pMom ? 'steady' : null);
  let momentumComparison = null;
  if (groupInput?.trends || personalInput?.trends) {
    let alignment = null;
    if (gMomCode && pMomCode) {
      if (gMomCode === 'improving' && pMomCode === 'improving') alignment = 'both_improving';
      else if (gMomCode === 'declining' && pMomCode === 'declining') alignment = 'both_declining';
      else if (pMomCode === 'improving' && gMomCode !== 'improving') alignment = 'personal_trending_better';
      else if (gMomCode === 'improving' && pMomCode !== 'improving') alignment = 'group_trending_better';
      else alignment = 'mixed';
    }
    momentumComparison = {
      group_status: groupInput?.trends?.status || 'insufficient_data',
      group_momentum: gMom,
      group_momentum_code: gMomCode,
      personal_status: personalInput?.trends?.status || 'insufficient_data',
      personal_momentum: pMom,
      personal_momentum_code: pMomCode,
      alignment,
    };
  }

  // Concise deterministic highlights (strictly grounded in computed deltas)
  const highlightsList = [];
  if (coreComparison.kd.status === 'available' && coreComparison.kd.stronger_source && coreComparison.kd.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.kd.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`K/D ratio is higher in ${srcLabel} (${coreComparison.kd.group_5v5} in 5v5 Lobby vs ${coreComparison.kd.personal_steam} in Personal Steam).`);
    } else {
      const srcFa = coreComparison.kd.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
      highlightsList.push(`نسبت K/D در ${srcFa} بالاتر است (${coreComparison.kd.group_5v5} در لابی ۵v۵ vs ${coreComparison.kd.personal_steam} در استیم شخصی).`);
    }
  }
  if (coreComparison.adr_avg.status === 'available' && coreComparison.adr_avg.stronger_source && coreComparison.adr_avg.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.adr_avg.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`Average ADR is higher in ${srcLabel} (${coreComparison.adr_avg.group_5v5} vs ${coreComparison.adr_avg.personal_steam}).`);
    } else {
      const srcFa = coreComparison.adr_avg.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
      highlightsList.push(`میانگین ADR در ${srcFa} بیشتر است (${coreComparison.adr_avg.group_5v5} در برابر ${coreComparison.adr_avg.personal_steam}).`);
    }
  }
  if (coreComparison.win_rate_pct.status === 'available' && coreComparison.win_rate_pct.stronger_source && coreComparison.win_rate_pct.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.win_rate_pct.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`Win rate is higher in ${srcLabel} (${coreComparison.win_rate_pct.group_5v5}% in ${gGames} group matches vs ${coreComparison.win_rate_pct.personal_steam}% in ${pGames} personal matches).`);
    } else {
      const srcFa = coreComparison.win_rate_pct.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
      highlightsList.push(`نرخ برد در ${srcFa} بالاتر است (${coreComparison.win_rate_pct.group_5v5}% در ${gGames} بازی گروهی vs ${coreComparison.win_rate_pct.personal_steam}% در ${pGames} بازی شخصی).`);
    }
  }
  if (sharedMapsComparison.length > 0) {
    const topShared = sharedMapsComparison[0];
    if (topShared.stronger_source && topShared.stronger_source !== 'even') {
      if (isEn) {
        const srcLabel = topShared.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
        highlightsList.push(`On shared map ${topShared.map_name}, performance was stronger in ${srcLabel} (K/D: ${topShared.group_5v5.kd ?? '—'} vs ${topShared.personal_steam.kd ?? '—'}).`);
      } else {
        const srcFa = topShared.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
        highlightsList.push(`در مپ مشترک ${topShared.map_name} عملکرد در ${srcFa} قوی‌تر بوده است (K/D: ${topShared.group_5v5.kd ?? '—'} vs ${topShared.personal_steam.kd ?? '—'}).`);
      }
    }
  }

  return {
    ...baseMeta,
    status: minGames >= 3 ? 'available' : 'limited',
    comparison_confidence: comparisonConfidence,
    core_comparison: coreComparison,
    shared_maps_comparison: sharedMapsComparison.slice(0, 7),
    group_only_maps: groupOnlyMaps.slice(0, 6),
    personal_only_maps: personalOnlyMaps.slice(0, 6),
    demo_comparison: demoComparison,
    momentum_comparison: momentumComparison,
    highlights: highlightsList.slice(0, 4),
    highlights_fa: highlightsList.slice(0, 4),
  };
}

function buildPersonalDemoArchivesList(personalMatches = []) {
  return (Array.isArray(personalMatches) ? personalMatches : [])
    .filter((m) => m?.demoArchive && (m.demoArchive.overviewFileId || m.demoArchive.deepFileId))
    .map((m) => ({
      isPersonal: true,
      folderId: m.demoArchive.folderId || '',
      folderName: m.demoArchive.folderName || `${String(m.date || '').slice(0, 10)}_${m.mapName}`,
      siteMatchId: String(m.id),
      personalMatchId: String(m.id),
      mapName: m.mapName || 'Unknown',
      scoreSummary: `${num(m.team1Score)}:${num(m.team2Score)} (${m.result})`,
      contractFormat: m.demoArchive.contractFormat || 'cs2-ai-v1',
      matchFileId: m.demoArchive.overviewFileId || '',
      matchFileName: m.demoArchive.overviewFileName || 'overview.json',
      rawFileId: m.demoArchive.deepFileId || '',
      rawFileName: m.demoArchive.deepFileName || 'deep.json',
      reportFileId: m.demoArchive.reportFileId || '',
      createdAt: m.date || '',
    }));
}

function computePersonalTacticalProfile(player, personalMatches = [], mapFilterName = '', locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const mapNorm = normMatchToken(mapFilterName);
  const scoped = (Array.isArray(personalMatches) ? personalMatches : []).filter((m) => {
    if (!mapNorm) return true;
    return normMatchToken(m.mapName) === mapNorm;
  });

  let games = 0, wins = 0, losses = 0, ties = 0;
  let kills = 0, deaths = 0, assists = 0, damage = 0, adrSum = 0, hsSum = 0, ef = 0, ud = 0, mvp = 0, scoreSum = 0;
  const byMap = new Map();
  const byMode = new Map();
  const recentGames = [];

  scoped.forEach((m) => {
    games += 1;
    if (m.result === 'W') wins += 1;
    else if (m.result === 'L') losses += 1;
    else ties += 1;

    const st = m.stats || {};
    const gScore = scoreForMatchServer(st);
    const k = num(st.kills), d = num(st.deaths), a = num(st.assists);
    const dmg = num(st.damage), adr = num(st.adr), hs = Math.min(100, num(st.hs));
    const gEf = num(st.ef), gUd = num(st.ud), gMvp = mvpVal(st.mvp);

    kills += k;
    deaths += d;
    assists += a;
    damage += dmg;
    adrSum += adr;
    hsSum += hs;
    ef += gEf;
    ud += gUd;
    mvp += gMvp;
    scoreSum += gScore;

    const mLabel = clean(m.mapName, 40) || 'Unknown';
    const mc = byMap.get(mLabel) || { mapName: mLabel, games: 0, wins: 0, kills: 0, deaths: 0, adrSum: 0, scoreSum: 0 };
    mc.games += 1;
    if (m.result === 'W') mc.wins += 1;
    mc.kills += k;
    mc.deaths += d;
    mc.adrSum += adr;
    mc.scoreSum += gScore;
    byMap.set(mLabel, mc);

    const modeKey = m.mode || 'premier';
    const md = byMode.get(modeKey) || { mode: modeKey, games: 0, wins: 0, kills: 0, deaths: 0 };
    md.games += 1;
    if (m.result === 'W') md.wins += 1;
    md.kills += k;
    md.deaths += d;
    byMode.set(modeKey, md);

    recentGames.push({
      id: m.id,
      date: String(m.date || '').slice(0, 10),
      mapName: mLabel,
      mode: modeKey,
      source: m.source,
      scoreline: `${m.team1Score}:${m.team2Score}`,
      result: m.result,
      won: m.result === 'W',
      kills: k,
      deaths: d,
      assists: a,
      hsPct: Math.round(hs),
      adr: Math.round(adr * 10) / 10,
      ef: gEf,
      ud: gUd,
      mvp: gMvp,
      rating: gScore,
      hasDemoArchive: Boolean(m.demoArchive?.overviewFileId),
    });
  });

  if (!games) {
    return null;
  }

  return {
    player: {
      id: String(player.id),
      name: clean(player.name, 60),
    },
    scopeLabel: mapFilterName
      ? tServer(normLocale, 'personalScopeMap', { map: mapFilterName })
      : tServer(normLocale, 'personalScopeAll'),
    statsSummary: {
      games,
      wins,
      losses,
      ties,
      winRatePct: Math.round((wins / games) * 100),
      avgScore: Math.round((scoreSum / games) * 10) / 10,
      kd: Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100,
      adrAvg: Math.round((adrSum / games) * 10) / 10,
      hsPct: Math.round(hsSum / games),
      kills,
      deaths,
      assists,
      assistsPerGame: Math.round((assists / games) * 10) / 10,
      efPerGame: Math.round((ef / games) * 10) / 10,
      udPerGame: Math.round((ud / games) * 10) / 10,
      mvpTotal: mvp,
      demosCount: scoped.filter((m) => m.demoArchive?.overviewFileId).length,
    },
    modeBreakdown: Array.from(byMode.values()).map((md) => ({
      mode: md.mode,
      games: md.games,
      winRate: Math.round((md.wins / md.games) * 100),
      kd: Math.round((md.deaths > 0 ? md.kills / md.deaths : md.kills) * 100) / 100,
    })),
    mapBreakdown: Array.from(byMap.values())
      .map((mc) => ({
        mapName: mc.mapName,
        games: mc.games,
        winRate: Math.round((mc.wins / mc.games) * 100),
        kd: Math.round((mc.deaths > 0 ? mc.kills / mc.deaths : mc.kills) * 100) / 100,
        adrAvg: Math.round((mc.adrSum / mc.games) * 10) / 10,
        avgScore: Math.round((mc.scoreSum / mc.games) * 10) / 10,
      }))
      .sort((a, b) => b.avgScore - a.avgScore || b.games - a.games),
    recentGames: recentGames.slice(-8),
    trends: computeMultiMatchTrends(
      recentGames.map((g) => ({
        date: g.date,
        won: g.result === 'W' ? true : (g.result === 'L' ? false : null),
        kills: g.kills,
        deaths: g.deaths,
        hsPct: g.hsPct,
        adr: g.adr,
        ef: g.ef,
        ud: g.ud,
      })),
      { sourceLabel: 'personal', windowSize: 5, minPerWindow: 3, locale: normLocale },
    ),
  };
}

function resolvePersonalMetricsFromInsights(insights, primaryDoc, player, personalMatch, reportDoc = null) {
  if (!insights) return null;
  if (insights.focused_player_coaching) return insights.focused_player_coaching;
  const list = Array.isArray(insights.players_coaching_profiles) ? insights.players_coaching_profiles : [];
  if (!list.length) return null;

  const explicitSid = String(player?.steamId || player?.steamId64 || personalMatch?.steamId || '').trim();
  if (/^7656119[0-9]{10}$/.test(explicitSid)) {
    const byExplicitSid = list.find(
      (m) => String(m.steamid || '').trim() === explicitSid || String(m.player_id || '').replace(/^steam:/, '').trim() === explicitSid
    );
    if (byExplicitSid) return byExplicitSid;
  }

  const queries = [player?.steamPlayerName, personalMatch?.steamPlayerName, player?.id, player?.name, player?.username].filter(Boolean);
  for (const q of queries) {
    const matched = matchDossierPlayer(primaryDoc, String(q), [player], reportDoc);
    if (matched) {
      const found = list.find((m) => String(m.player_id) === String(matched.player_id));
      if (found) return found;
    }
  }

  // Fallback for Steam personal demos where Steam nickname differs from site name: match by recorded kills/deaths
  const st = personalMatch?.stats;
  if (st && (num(st.kills) > 0 || num(st.deaths) > 0)) {
    const targetK = num(st.kills);
    const targetD = num(st.deaths);
    const targetA = num(st.assists);
    let best = null;
    let bestScore = Infinity;
    for (const pm of list) {
      const mk = num(pm.agg?.kills);
      const md = num(pm.agg?.deaths);
      const ma = num(pm.agg?.assists);
      const diff = Math.abs(mk - targetK) * 3 + Math.abs(md - targetD) * 3 + Math.abs(ma - targetA);
      if (diff < bestScore) {
        bestScore = diff;
        best = pm;
      }
    }
    if (best && bestScore <= 6) return best;
  }
  return null;
}

function createRadarHotspotsAccumulator() {
  return {
    demosWithHotspotsCount: 0,
    deaths: new Map(),
    kills: new Map(),
    plants: new Map(),
    byMap: new Map(),
  };
}

function collectPlayerRadarHotspotsIntoAcc(acc, { primaryDoc = null, ovPlayer = null, pm = null, mapName = '' } = {}) {
  if (!acc) return false;
  const rawMap = String(mapName || primaryDoc?.match?.map_name || '').replace(/^de_/i, '').trim();
  const mapLabel = clean(rawMap || 'Unknown', 40) || 'Unknown';
  const rh = ovPlayer?.tactical_metrics?.radar_hotspots || null;

  const deathEntries = Array.isArray(rh?.deaths) && rh.deaths.length
    ? rh.deaths
    : (Array.isArray(pm?.callouts?.deathHotspots) ? pm.callouts.deathHotspots : []);
  const killEntries = Array.isArray(rh?.kills) && rh.kills.length
    ? rh.kills
    : (Array.isArray(pm?.callouts?.killHotspots) ? pm.callouts.killHotspots : []);
  const plantEntries = Array.isArray(rh?.bomb_plants) && rh.bomb_plants.length
    ? rh.bomb_plants
    : [];

  if (!deathEntries.length && !killEntries.length && !plantEntries.length) return false;

  acc.demosWithHotspotsCount += 1;
  const mapBucket = acc.byMap.get(mapLabel) || {
    demosCount: 0,
    deaths: new Map(),
    kills: new Map(),
    plants: new Map(),
  };
  mapBucket.demosCount += 1;

  const addZoneItems = (targetMap, perMapTarget, items) => {
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const zone = clean(item.area_callout || item.zone || '', 48);
      const count = Math.max(0, Math.round(num(item.count) || (item.radar_x != null ? 1 : 0)));
      if (!zone || !count) continue;
      const side = item.side === 'CT' || item.side === 'T' ? item.side : '';
      const rx = Number(item.radar_x);
      const ry = Number(item.radar_y);
      const hasCoords = Number.isFinite(rx) && Number.isFinite(ry);

      const gKey = `${mapLabel}::${zone}`;
      const gCur = targetMap.get(gKey) || { zone, mapName: mapLabel, count: 0, ctCount: 0, tCount: 0, sumX: 0, sumY: 0, coordWeight: 0 };
      gCur.count += count;
      if (side === 'CT') gCur.ctCount += count;
      else if (side === 'T') gCur.tCount += count;
      if (hasCoords) {
        gCur.sumX += rx * count;
        gCur.sumY += ry * count;
        gCur.coordWeight += count;
      }
      targetMap.set(gKey, gCur);

      const mCur = perMapTarget.get(zone) || { zone, mapName: mapLabel, count: 0, ctCount: 0, tCount: 0, sumX: 0, sumY: 0, coordWeight: 0 };
      mCur.count += count;
      if (side === 'CT') mCur.ctCount += count;
      else if (side === 'T') mCur.tCount += count;
      if (hasCoords) {
        mCur.sumX += rx * count;
        mCur.sumY += ry * count;
        mCur.coordWeight += count;
      }
      perMapTarget.set(zone, mCur);
    }
  };

  addZoneItems(acc.deaths, mapBucket.deaths, deathEntries);
  addZoneItems(acc.kills, mapBucket.kills, killEntries);
  addZoneItems(acc.plants, mapBucket.plants, plantEntries);
  acc.byMap.set(mapLabel, mapBucket);
  return true;
}

function finalizeRadarHotspotsSummary(acc) {
  if (!acc || acc.demosWithHotspotsCount === 0) return null;
  const formatList = (mapObj, limit = 6, includeCoords = true) =>
    Array.from(mapObj.values())
      .sort((a, b) => b.count - a.count || a.zone.localeCompare(b.zone))
      .slice(0, limit)
      .map((item) => {
        const dominantSide = item.ctCount > item.tCount ? 'CT' : item.tCount > item.ctCount ? 'T' : (item.ctCount > 0 && item.tCount > 0 ? 'both' : '');
        return {
          zone: item.zone,
          mapName: item.mapName,
          count: item.count,
          ...(dominantSide ? { side: dominantSide } : {}),
          ...(includeCoords && item.coordWeight > 0 ? {
            avgRadarX: Math.round(item.sumX / item.coordWeight),
            avgRadarY: Math.round(item.sumY / item.coordWeight),
          } : {}),
        };
      });

  const topDeathZones = formatList(acc.deaths, 6, true);
  const topKillZones = formatList(acc.kills, 6, true);
  const topPlantZones = formatList(acc.plants, 4, false).map(({ zone, mapName, count }) => ({ zone, mapName, count }));

  if (!topDeathZones.length && !topKillZones.length && !topPlantZones.length) return null;

  const byMap = {};
  acc.byMap.forEach((mb, mLabel) => {
    const deathZones = formatList(mb.deaths, 4, false).map(({ zone, count, side }) => ({ zone, count, ...(side ? { side } : {}) }));
    const killZones = formatList(mb.kills, 4, false).map(({ zone, count, side }) => ({ zone, count, ...(side ? { side } : {}) }));
    const plantZones = formatList(mb.plants, 3, false).map(({ zone, count }) => ({ zone, count }));
    if (deathZones.length || killZones.length || plantZones.length) {
      byMap[mLabel] = {
        demosCount: mb.demosCount,
        deathZones,
        killZones,
        ...(plantZones.length ? { plantZones } : {}),
      };
    }
  });

  return {
    status: 'available',
    demosWithHotspotsCount: acc.demosWithHotspotsCount,
    mapsCovered: Object.keys(byMap),
    topDeathZones,
    topKillZones,
    ...(topPlantZones.length ? { topPlantZones } : {}),
    byMap,
  };
}

async function extractPersonalDemoTacticalSummary(player, personalMatches = [], personalDriveToken = '', requestCacheMap = null, locale = 'fa', opts = {}) {
  if (!personalDriveToken || !Array.isArray(personalMatches) || !personalMatches.length) return null;
  const maxDemos = Math.max(1, Math.min(8, Math.round(Number(opts?.maxDemos) || 6)));
  const matchingDemos = personalMatches
    .filter((m) => m?.demoArchive && isValidDriveFileId(m.demoArchive.overviewFileId))
    .slice(-maxDemos);
  if (!matchingDemos.length) return null;

  const ctAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
  const tAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
  const extras = {
    openingKills: 0, openingDeaths: 0, tradeKills: 0, deathsTotal: 0, deathsTraded: 0,
    flashAssists: 0, clutchesWon: 0, clutchesFaced: 0, kastSum: 0, kastCount: 0,
    kastWeightedSum: 0, kastWeightedRounds: 0, validRoundDemosCount: 0,
    reliableOpeningKills: 0, reliableOpeningDeaths: 0,
    reliableDeathsTotal: 0, reliableDeathsTraded: 0,
    earlyDeathsUnder20s: 0, earlyDeathDeathsTotal: 0,
    k2: 0, k3: 0, k4: 0, k5: 0,
    flashesThrown: 0, smokesThrown: 0, heThrown: 0, molotovsThrown: 0, zeroUtilRounds: 0, totalRounds: 0,
    enemyBlinds: 0, effectiveEnemyBlinds: 0, teamBlinds: 0, selfBlinds: 0, heDamage: 0, molotovDamage: 0,
    pistolRounds: 0, pistolKills: 0, pistolDeaths: 0, otRounds: 0, otKills: 0, otDeaths: 0,
  };
  const hitgroupAgg = { head: 0, chest: 0, stomach: 0, limb: 0, count: 0 };
  const weaponKills = {};
  const killedByWeapons = {};
  const perDemoHighlights = [];
  const demoTrendRecords = [];
  const precomputedMetricsByDemo = [];
  const sideSplitsAccByMap = new Map();
  const radarHotspotsAcc = createRadarHotspotsAccumulator();
  const qualityAlerts = [];
  let demosCount = 0;

  for (const pmMatch of matchingDemos) {
    const arch = pmMatch.demoArchive;
    let primaryDoc = null;
    try {
      primaryDoc = await downloadPersonalDriveJsonFile(personalDriveToken, arch.overviewFileId, requestCacheMap);
    } catch (dlErr) {
      if (dlErr?.status === 401 || dlErr?.status === 403) {
        qualityAlerts.push(tServer(locale, 'personalDriveTokenExpiredNote'));
        break;
      }
      continue;
    }
    if (!primaryDoc) continue;

    const isOv = primaryDoc.contract === 'cs2-ai-overview';
    const [secondaryDoc, reportDoc] = await Promise.all([
      isOv && arch.deepFileId ? downloadPersonalDriveJsonFile(personalDriveToken, arch.deepFileId, requestCacheMap).catch(() => null) : Promise.resolve(null),
      arch.reportFileId ? downloadPersonalDriveJsonFile(personalDriveToken, arch.reportFileId, requestCacheMap).catch(() => null) : Promise.resolve(null),
    ]);

    if (isOv && secondaryDoc) {
      const pairCheck = verifyAiPairConsistency(primaryDoc, secondaryDoc);
      if (!pairCheck.ok) {
        qualityAlerts.push(`${arch.folderName || pmMatch.mapName}: ${pairCheck.error}`);
        continue;
      }
    }

    const insights = computeDossierCoachingInsights(primaryDoc, [player], [], '', secondaryDoc, reportDoc, locale);
    const pm = resolvePersonalMetricsFromInsights(insights, primaryDoc, player, pmMatch, reportDoc);
    if (!pm) continue;

    const ovPlayersList = Array.isArray(primaryDoc.players) ? primaryDoc.players : [];
    const matchedOvPlayer = ovPlayersList.find((p) => String(p.player_id) === String(pm.player_id)) || null;
    collectPlayerRadarHotspotsIntoAcc(radarHotspotsAcc, {
      primaryDoc,
      ovPlayer: matchedOvPlayer,
      pm,
      mapName: pmMatch.mapName || insights.map_name || primaryDoc?.match?.map_name || '',
    });

    const selfDossierPlayer = matchDossierPlayer(primaryDoc, player.id, [player], reportDoc);
    const storedMetricEntry = (insights.precomputed_coaching_metrics?.player_metrics || [])
      .find((entry) => String(entry.player_id) === String(selfDossierPlayer?.player_id));
    if (storedMetricEntry) {
      precomputedMetricsByDemo.push({
        mapName: pmMatch.mapName || insights.map_name,
        mode: pmMatch.mode,
        scoreSummary: `${pmMatch.team1Score}:${pmMatch.team2Score} (${pmMatch.result})`,
        roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
        metrics: storedMetricEntry.metrics,
      });
    }

    demosCount += 1;
    if (insights.quality_status && insights.quality_status !== 'valid') {
      qualityAlerts.push(`${arch.folderName || pmMatch.mapName}: quality=${insights.quality_status}`);
    }
    const pmRoundsPlayed = num(pm.agg.rounds_played);
    extras.totalRounds += pmRoundsPlayed;
    if (pm.agg.clutches_won != null) extras.clutchesWon += num(pm.agg.clutches_won);
    if (pm.agg.kast_pct != null) {
      extras.kastSum += num(pm.agg.kast_pct);
      extras.kastCount += 1;
    }

    const demoRoundValid = Boolean(insights.round_derived_metrics_reliable === true && (!insights.quality_status || insights.quality_status === 'valid'));
    if (demoRoundValid) {
      extras.validRoundDemosCount += 1;
      if (pm.agg.kast_pct != null && pmRoundsPlayed > 0) {
        extras.kastWeightedSum += num(pm.agg.kast_pct) * pmRoundsPlayed;
        extras.kastWeightedRounds += pmRoundsPlayed;
      }
      extras.reliableOpeningKills += num(pm.openingDuels?.kills);
      extras.reliableOpeningDeaths += num(pm.openingDuels?.deaths);
      extras.reliableDeathsTotal += num(pm.trades?.deathsTotal);
      extras.reliableDeathsTraded += num(pm.trades?.deathsTraded);

      const pmClutchFaced = pm.tacticalMetrics?.clutches?.faced ?? pm.agg?.clutches_faced;
      if (pmClutchFaced != null) {
        extras.clutchesFaced += Math.max(0, num(pmClutchFaced));
      }

      const pmDeathsForEarly = pm.agg?.deaths != null ? num(pm.agg.deaths) : num(pm.trades?.deathsTotal);
      if (pmDeathsForEarly > 0 && (pm.tacticalMetrics?.early_deaths_under_20s != null || pm.tacticalMetrics?.early_death_pct != null)) {
        const earlyDeathsVal = pm.tacticalMetrics.early_deaths_under_20s != null
          ? Math.max(0, num(pm.tacticalMetrics.early_deaths_under_20s))
          : Math.max(0, Math.round((num(pm.tacticalMetrics.early_death_pct) / 100) * pmDeathsForEarly));
        extras.earlyDeathsUnder20s += Math.min(pmDeathsForEarly, earlyDeathsVal);
        extras.earlyDeathDeathsTotal += pmDeathsForEarly;
      }
    }

    ctAgg.rounds += pm.ct.rounds; ctAgg.kills += pm.ct.kills; ctAgg.deaths += pm.ct.deaths;
    ctAgg.assists += pm.ct.assists; ctAgg.dmg += Math.round(pm.ct.adr * pm.ct.rounds);
    ctAgg.openKills += pm.ct.openingKills; ctAgg.openDeaths += pm.ct.openingDeaths;

    tAgg.rounds += pm.t.rounds; tAgg.kills += pm.t.kills; tAgg.deaths += pm.t.deaths;
    tAgg.assists += pm.t.assists; tAgg.dmg += Math.round(pm.t.adr * pm.t.rounds);
    tAgg.openKills += pm.t.openingKills; tAgg.openDeaths += pm.t.openingDeaths;

    extras.openingKills += pm.openingDuels.kills;
    extras.openingDeaths += pm.openingDuels.deaths;
    extras.tradeKills += pm.trades.tradeKills;
    extras.deathsTotal += pm.trades.deathsTotal;
    extras.deathsTraded += pm.trades.deathsTraded;
    if (pm.flashAudit.flashAssists != null) extras.flashAssists += pm.flashAudit.flashAssists;

    extras.k2 += pm.phases.multikills.k2; extras.k3 += pm.phases.multikills.k3;
    extras.k4 += pm.phases.multikills.k4; extras.k5 += pm.phases.multikills.k5;

    extras.flashesThrown += pm.utilityAudit.flashbang; extras.smokesThrown += pm.utilityAudit.smokegrenade;
    extras.heThrown += pm.utilityAudit.hegrenade; extras.molotovsThrown += pm.utilityAudit.molotov_inc;
    extras.zeroUtilRounds += pm.utilityAudit.zeroUtilRounds;
    extras.heDamage += pm.utilityAudit.heDamage; extras.molotovDamage += pm.utilityAudit.molotovDamage;

    extras.enemyBlinds += pm.flashAudit.enemyBlinds;
    extras.effectiveEnemyBlinds += pm.flashAudit.effectiveEnemyBlinds;
    extras.teamBlinds += pm.flashAudit.teamBlinds;
    extras.selfBlinds += pm.flashAudit.selfBlinds;

    extras.pistolRounds += pm.phases.pistol.rounds; extras.pistolKills += pm.phases.pistol.kills; extras.pistolDeaths += pm.phases.pistol.deaths;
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
    (pm.aimAndWeapons.topKillWeapons || []).forEach((w) => { weaponKills[w.weapon] = (weaponKills[w.weapon] || 0) + w.kills; });
    (pm.aimAndWeapons.killedByWeapons || []).forEach((w) => { killedByWeapons[w.weapon] = (killedByWeapons[w.weapon] || 0) + w.count; });

    const myTeamReport = (insights.teams_tactical_report || []).find((tr) => tr.teamId === pm.teamId) || null;
    demoTrendRecords.push({
      date: pmMatch.date || arch.createdAt || '',
      roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
      openingKills: pm.openingDuels?.kills ?? null,
      openingDeaths: pm.openingDuels?.deaths ?? null,
      untradedDeaths: pm.trades?.untradedDeaths ?? null,
      deathsTotal: pm.trades?.deathsTotal ?? null,
      utilityStatus: pm.utilityAudit?.utilityStatus || 'unavailable',
      utilDamage: pm.agg?.utility_damage ?? null,
      rounds: num(pm.agg?.rounds_played),
      enemyBlinds: pm.flashAudit?.enemyBlinds ?? null,
      teamBlinds: pm.flashAudit?.teamBlinds ?? null,
      selfBlinds: pm.flashAudit?.selfBlinds ?? null,
    });
    perDemoHighlights.push({
      folderName: arch.folderName || pmMatch.mapName,
      mapName: pmMatch.mapName || insights.map_name,
      mode: pmMatch.mode,
      scoreSummary: `${pmMatch.team1Score}:${pmMatch.team2Score} (${pmMatch.result})`,
      qualityStatus: insights.quality_status,
      roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
      teamCTWinPct: myTeamReport?.ctSide?.winPct ?? null,
      teamTWinPct: myTeamReport?.tSide?.winPct ?? null,
      bestRound: pm.notableRounds?.bestRounds?.[0] || null,
      costlyRound: pm.notableRounds?.costlyRounds?.[0] || null,
    });

    if (demoRoundValid && personalMapAdviceEngine?.normalizeMapInfo) {
      const mapInfo = personalMapAdviceEngine.normalizeMapInfo(pmMatch.mapName || insights.map_name);
      if (mapInfo && mapInfo.key && mapInfo.key !== 'unknown') {
        let exSplit = isOv && personalMapAdviceEngine.extractMapSideSplitFromOverview
          ? personalMapAdviceEngine.extractMapSideSplitFromOverview(primaryDoc, {
              steamId: player.steamId || player.steamId64,
              playerName: player.name,
              stats: pmMatch.stats,
            })
          : null;
        if (!exSplit && (pm.ct?.rounds > 0 || pm.t?.rounds > 0)) {
          const ctR = Math.max(0, Math.round(num(pm.ct?.rounds)));
          const tR = Math.max(0, Math.round(num(pm.t?.rounds)));
          exSplit = {
            demosCount: 1,
            ctRounds: ctR,
            ctWins: myTeamReport?.ctSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.ctSide.won))) : null,
            ctKills: Math.max(0, num(pm.ct?.kills)),
            ctDeaths: Math.max(0, num(pm.ct?.deaths)),
            ctDmg: Math.round(num(pm.ct?.adr) * ctR),
            tRounds: tR,
            tWins: myTeamReport?.tSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.tSide.won))) : null,
            tKills: Math.max(0, num(pm.t?.kills)),
            tDeaths: Math.max(0, num(pm.t?.deaths)),
            tDmg: Math.round(num(pm.t?.adr) * tR),
          };
        }
        if (exSplit) {
          const acc = sideSplitsAccByMap.get(mapInfo.key) || {
            demosCount: 0,
            ctRounds: 0, ctWins: 0, hasCtWins: false, ctKills: 0, ctDeaths: 0, ctDmg: 0,
            tRounds: 0, tWins: 0, hasTWins: false, tKills: 0, tDeaths: 0, tDmg: 0,
          };
          acc.demosCount += 1;
          acc.ctRounds += exSplit.ctRounds;
          if (exSplit.ctWins !== null) {
            acc.ctWins += exSplit.ctWins;
            acc.hasCtWins = true;
          }
          acc.ctKills += exSplit.ctKills;
          acc.ctDeaths += exSplit.ctDeaths;
          acc.ctDmg += exSplit.ctDmg;
          acc.tRounds += exSplit.tRounds;
          if (exSplit.tWins !== null) {
            acc.tWins += exSplit.tWins;
            acc.hasTWins = true;
          }
          acc.tKills += exSplit.tKills;
          acc.tDeaths += exSplit.tDeaths;
          acc.tDmg += exSplit.tDmg;
          sideSplitsAccByMap.set(mapInfo.key, acc);
        }
      }
    }
  }

  if (!demosCount) return null;
  const sideSplitsByMap = {};
  sideSplitsAccByMap.forEach((acc, mKey) => {
    sideSplitsByMap[mKey] = {
      demosCount: acc.demosCount,
      ctRounds: acc.ctRounds,
      ctWins: acc.hasCtWins ? acc.ctWins : null,
      ctKills: acc.ctKills,
      ctDeaths: acc.ctDeaths,
      ctDmg: acc.ctDmg,
      tRounds: acc.tRounds,
      tWins: acc.hasTWins ? acc.tWins : null,
      tKills: acc.tKills,
      tDeaths: acc.tDeaths,
      tDmg: acc.tDmg,
    };
  });
  const topWeapons = Object.entries(weaponKills).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([weapon, kills]) => ({ weapon, kills }));
  const nemesisWeapons = Object.entries(killedByWeapons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([weapon, count]) => ({ weapon, count }));
  const totalBlinds = extras.enemyBlinds + extras.teamBlinds + extras.selfBlinds;
  const radarHotspotsSummary = finalizeRadarHotspotsSummary(radarHotspotsAcc);

  return {
    source: 'personal-steam-drive',
    demosAnalyzedCount: demosCount,
    totalDemoRounds: extras.totalRounds,
    ...(precomputedMetricsByDemo.length ? { precomputedMetricsByDemo } : {}),
    ...(Object.keys(sideSplitsByMap).length ? { sideSplitsByMap } : {}),
    ...(radarHotspotsSummary ? { radarHotspots: radarHotspotsSummary } : {}),
    ...(qualityAlerts.length ? { qualityAlerts } : {}),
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
    openingWinPct: extras.openingKills + extras.openingDeaths > 0 ? Math.round((extras.openingKills / (extras.openingKills + extras.openingDeaths)) * 100) : null,
    tradeKills: extras.tradeKills,
    untradedDeathPct: extras.deathsTotal ? Math.round(((extras.deathsTotal - extras.deathsTraded) / extras.deathsTotal) * 100) : 0,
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
      utilPer10Rounds: extras.totalRounds ? Math.round(((extras.flashesThrown + extras.smokesThrown + extras.heThrown + extras.molotovsThrown) / extras.totalRounds) * 100) / 10 : 0,
      zeroUtilRoundsPct: extras.totalRounds ? Math.round((extras.zeroUtilRounds / extras.totalRounds) * 100) : 0,
      heDamage: extras.heDamage,
      molotovDamage: extras.molotovDamage,
    },
    hitgroupDamagePct: hitgroupAgg.count
      ? { head: Math.round(hitgroupAgg.head / hitgroupAgg.count), chest: Math.round(hitgroupAgg.chest / hitgroupAgg.count), stomach: Math.round(hitgroupAgg.stomach / hitgroupAgg.count), limb: Math.round(hitgroupAgg.limb / hitgroupAgg.count) }
      : null,
    pistolPhase: {
      rounds: extras.pistolRounds, kills: extras.pistolKills, deaths: extras.pistolDeaths,
      kd: extras.pistolDeaths ? Math.round((extras.pistolKills / extras.pistolDeaths) * 100) / 100 : extras.pistolKills,
    },
    overtimePhase: extras.otRounds ? { rounds: extras.otRounds, kills: extras.otKills, deaths: extras.otDeaths } : null,
    clutchesWon: extras.clutchesWon,
    clutchesFaced: extras.clutchesFaced,
    avgKastPct: extras.kastCount ? Math.round(extras.kastSum / extras.kastCount) : null,
    benchmarkDemoStats: {
      validDemoMatches: extras.validRoundDemosCount,
      totalDemoMatches: demosCount,
      kastPct: extras.kastWeightedRounds > 0
        ? Math.round((extras.kastWeightedSum / extras.kastWeightedRounds) * 10) / 10
        : null,
      openingKills: extras.reliableOpeningKills,
      openingDeaths: extras.reliableOpeningDeaths,
      openingAttempts: extras.reliableOpeningKills + extras.reliableOpeningDeaths,
      openingWinPct: (extras.reliableOpeningKills + extras.reliableOpeningDeaths) > 0
        ? Math.round((extras.reliableOpeningKills / (extras.reliableOpeningKills + extras.reliableOpeningDeaths)) * 1000) / 10
        : null,
      earlyDeathsUnder20s: extras.earlyDeathsUnder20s,
      earlyDeathDeathsTotal: extras.earlyDeathDeathsTotal,
      earlyDeathPct: extras.earlyDeathDeathsTotal > 0
        ? Math.round((extras.earlyDeathsUnder20s / extras.earlyDeathDeathsTotal) * 1000) / 10
        : null,
      deathsTotal: extras.reliableDeathsTotal,
      deathsTraded: extras.reliableDeathsTraded,
      untradedDeaths: Math.max(0, extras.reliableDeathsTotal - extras.reliableDeathsTraded),
      untradedDeathPct: extras.reliableDeathsTotal > 0
        ? Math.round((Math.max(0, extras.reliableDeathsTotal - extras.reliableDeathsTraded) / extras.reliableDeathsTotal) * 1000) / 10
        : null,
      clutchesWon: extras.clutchesWon,
      clutchesFaced: extras.clutchesFaced,
      clutchWinPct: extras.clutchesFaced > 0
        ? Math.round((extras.clutchesWon / extras.clutchesFaced) * 1000) / 10
        : null,
    },
    multikills: { k2: extras.k2, k3: extras.k3, k4: extras.k4, k5: extras.k5 },
    topWeapons,
    nemesisWeapons,
    recentDemoHighlights: perDemoHighlights.slice(-3),
    ...(demoTrendRecords.length ? { demoTrendRecords } : {}),
  };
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
  const linkCols = ['linkedEmail', 'linkedAt', 'inviteTokenHash', 'inviteExpiresAt'];
  if (accHeader.length && linkCols.some((c) => !accHeader.includes(c))) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('PlayerAccounts!F1:I1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [linkCols] }),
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
  const personalSummaryRows = parseSheetRows(tabValues[SHEET_TABS.personalSummaries]);
  const playerGoalRows = parseSheetRows(tabValues[SHEET_TABS.playerGoals]);
  const players = sanitizePlayersWithAccounts(rawPlayers, accountRows, personalSummaryRows, playerGoalRows);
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
      linkedEmail: normalizeLinkedEmail(existingAccount?.linkedEmail || ''),
      linkedAt: normalizeLinkedEmail(existingAccount?.linkedEmail || '') ? String(existingAccount?.linkedAt || '') : '',
      inviteTokenHash: String(existingAccount?.inviteTokenHash || ''),
      inviteExpiresAt: String(existingAccount?.inviteExpiresAt || ''),
    },
  };
}

async function savePlayerToSheet(token, item) {
  const name = clean(item.name, 60);
  const teamId = clean(item.teamId, 80);
  if (!name) throw createError('نام بازیکن را وارد کنید.', 400);

  const batch = await sheetsFetch(
    token,
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:I')}`
  );
  const rows = batch.valueRanges?.[0]?.values || [];
  const rawAccRows = batch.valueRanges?.[1]?.values || [];
  const accountObjs = parseSheetRows(rawAccRows);
  const now = new Date().toISOString();

  let targetPlayerId = item.id ? clean(item.id, 80) : '';
  if (isSyntheticPublicUserId(targetPlayerId)) {
    throw createError('شناسهٔ کاربر عمومی نمی‌تواند به فهرست بازیکنان لابی اضافه شود.', 400);
  }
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
        `/values/${encodeURIComponent(`PlayerAccounts!A${rowNum}:I${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[
              r.playerId,
              r.username,
              r.passwordHash,
              r.updatedAt,
              r.mustChangePassword || 'false',
              normalizeLinkedEmail(r.linkedEmail || ''),
              r.linkedAt || '',
              r.inviteTokenHash || '',
              r.inviteExpiresAt || '',
            ]],
          }),
        }
      );
    } else {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('PlayerAccounts!A:I')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[
              r.playerId,
              r.username,
              r.passwordHash,
              r.updatedAt,
              r.mustChangePassword || 'false',
              normalizeLinkedEmail(r.linkedEmail || ''),
              r.linkedAt || '',
              r.inviteTokenHash || '',
              r.inviteExpiresAt || '',
            ]],
          }),
        }
      );
    }
  }
}

async function savePlayerAccountToSheet(token, item) {
  const targetPlayerId = clean(item?.playerId, 80);
  if (!targetPlayerId || isSyntheticPublicUserId(targetPlayerId)) throw createError('بازیکن را انتخاب کنید.', 400);

  const batch = await sheetsFetch(
    token,
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:I')}`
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
    return { id, preparedDemo };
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
  return { id, preparedDemo };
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

  if (key === 'players' && sheetMap.has(SHEET_TABS.personalSummaries)) {
    const psSheetId = sheetMap.get(SHEET_TABS.personalSummaries);
    const psRes = await sheetsFetch(token, `/values/${encodeURIComponent('PersonalSummaries!A:A')}`);
    const psRows = psRes.values || [];
    const psIndices = [];
    for (let i = 1; i < psRows.length; i++) {
      if (String(psRows[i][0] || '') === String(targetId)) {
        psIndices.push(i);
      }
    }
    if (psIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: psIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: psSheetId,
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

  if (key === 'players' && sheetMap.has(SHEET_TABS.playerGoals)) {
    const pgSheetId = sheetMap.get(SHEET_TABS.playerGoals);
    const pgRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:A')}`);
    const pgRows = pgRes.values || [];
    const pgIndices = [];
    for (let i = 1; i < pgRows.length; i++) {
      if (String(pgRows[i][0] || '') === String(targetId)) {
        pgIndices.push(i);
      }
    }
    if (pgIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: pgIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: pgSheetId,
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
  personalSummaries: [],
  playerGoals: [],
  teams: DEFAULT_TEAMS.map((t) => ({ ...t, createdAt: new Date().toISOString() })),
  maps: DEFAULT_MAPS.map((m) => ({ ...m, createdAt: new Date().toISOString() })),
  categories: [],
  matches: [],
  rounds: [],
  medals: [],
  demoArchives: [],
  localDemoFiles: new Map(),
  publicUserGoals: new Map(),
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

  if (isSyntheticPublicUserId(item?.id)) {
    throw createError('شناسهٔ کاربر عمومی نمی‌تواند به فهرست بازیکنان لابی اضافه شود.', 400);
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

function savePlayerAccountInMemory(item) {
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
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  next();
});
app.use('/api', (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'api_global', maxCount: 180, windowMs: 60_000 });
    next();
  } catch (err) {
    next(err);
  }
});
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
app.get(['/privacy', '/privacy-policy'], (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'public', 'privacy.html'));
});
app.get('/about', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'public', 'about.html'));
});
app.use(express.static(path.join(__dirname, 'public')));

app.get(['/', '/Index.html', '/index.html', '/admin', '/sample'], (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'Index.html'));
});

let _cachedSampleMatchRaw = null;
function loadSampleMatchPayload(locale = 'fa') {
  const samplePath = path.join(__dirname, 'public', 'sample', 'mirage-sample.json');
  if (!_cachedSampleMatchRaw) {
    _cachedSampleMatchRaw = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
  }
  const loc = locale === 'en' ? 'en' : 'fa';
  const coachPack = _cachedSampleMatchRaw.aiCoachPreview?.[loc] || _cachedSampleMatchRaw.aiCoachPreview?.fa || null;
  return {
    ..._cachedSampleMatchRaw,
    locale: loc,
    geminiCallsUsed: 0,
    coach: coachPack,
  };
}

app.get('/api/sample-match', (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'sample_match', maxCount: 60, windowMs: 60_000 });
    const queryLang = req.query?.locale || req.query?.lang;
    const loc = resolveRequestLocale(req, queryLang);
    const payload = loadSampleMatchPayload(loc);
    res.set('Cache-Control', 'public, max-age=300');
    res.set('X-CS2-Sample-Mode', 'static-zero-ai');
    res.json(payload);
  } catch (err) {
    if (err?.status === 429 || err?.statusCode === 429) return next(err);
    res.status(500).json({ error: 'Sample match data is unavailable.', code: 'sample_unavailable' });
  }
});

app.get('/api/firebase-config', (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'firebase_cfg', maxCount: 60, windowMs: 60_000 });
  } catch (err) {
    return next(err);
  }
  res.set('Cache-Control', 'no-store');
  const cfg = loadPublicFirebaseConfig();
  const personalDriveOAuthClientId = String(
    process.env.GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID || cfg?.oAuthClientId || ''
  )
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  res.json({
    ...cfg,
    personalDriveOAuthClientId,
    driveAuthRequired: false,
    personalDriveEnabled: Boolean(personalDriveOAuthClientId),
  });
});

const ALLOWED_CALIB_RANK_SYSTEMS = new Set(['premier', 'faceit', 'unranked']);
const ALLOWED_CALIB_RANK_TIERS = new Set(['tier_1', 'tier_2', 'tier_3', 'tier_4', 'tier_5', 'tier_6', 'tier_7', 'unranked']);
const ALLOWED_CALIB_ROLES = new Set(['entry', 'awper', 'support', 'lurker', 'igl', 'flex']);
const ALLOWED_CALIB_MAPS = new Set(['mirage', 'inferno', 'dust2', 'nuke', 'ancient', 'anubis', 'overpass', 'train', 'vertigo']);
const CALIB_RANK_TIER_LABELS = Object.freeze({
  tier_1: { fa: 'Premier <5k / FACEIT 1–2', en: 'Premier <5k / FACEIT 1–2' },
  tier_2: { fa: 'Premier 5k–10k / FACEIT 3–4', en: 'Premier 5k–10k / FACEIT 3–4' },
  tier_3: { fa: 'Premier 10k–15k / FACEIT 5–6', en: 'Premier 10k–15k / FACEIT 5–6' },
  tier_4: { fa: 'Premier 15k–20k / FACEIT 7–8', en: 'Premier 15k–20k / FACEIT 7–8' },
  tier_5: { fa: 'Premier 20k–25k / FACEIT 9', en: 'Premier 20k–25k / FACEIT 9' },
  tier_6: { fa: 'Premier 25k–30k / FACEIT 10', en: 'Premier 25k–30k / FACEIT 10' },
  tier_7: { fa: 'Premier 30k+ / FACEIT 2500+', en: 'Premier 30k+ / FACEIT 2500+' },
  unranked: { fa: 'بدون رنک (معیار پایهٔ میانه)', en: 'Unranked (mid-tier baseline)' },
});

function sanitizePlayerCalibrationContext(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawSys = clean(raw.rankSystem, 16).toLowerCase();
  const rankSystem = ALLOWED_CALIB_RANK_SYSTEMS.has(rawSys) ? rawSys : 'unranked';
  const rawLabel = clean(raw.rankLabel, 32).replace(/[^a-zA-Z0-9_-]/g, '');
  const rawTier = clean(raw.rankTierId, 16).toLowerCase();
  const rankTierId = ALLOWED_CALIB_RANK_TIERS.has(rawTier) ? rawTier : 'unranked';
  const rawRole = clean(raw.mainRole, 16).toLowerCase();
  const mainRole = ALLOWED_CALIB_ROLES.has(rawRole) ? rawRole : 'flex';
  const preferredMaps = Array.isArray(raw.preferredMaps)
    ? [...new Set(raw.preferredMaps.map((m) => clean(m, 24).toLowerCase()).filter((m) => ALLOWED_CALIB_MAPS.has(m)))].slice(0, 9)
    : [];
  const steamLinked = Boolean(raw.steamLinked);
  const onboardingCompleted = Boolean(raw.onboardingCompleted);
  if (!onboardingCompleted && rankSystem === 'unranked' && mainRole === 'flex' && preferredMaps.length === 0 && !steamLinked) {
    return null;
  }
  return {
    rankSystem,
    rankLabel: rawLabel,
    rankTierId,
    mainRole,
    preferredMaps,
    steamLinked,
    onboardingCompleted,
  };
}

function buildCalibrationPromptLine(calibration, locale = 'fa') {
  if (!calibration) return '';
  const tierMeta = CALIB_RANK_TIER_LABELS[calibration.rankTierId] || CALIB_RANK_TIER_LABELS.unranked;
  const mapsText = calibration.preferredMaps.length ? calibration.preferredMaps.join(', ') : (locale === 'fa' ? 'تنظیم‌نشده' : 'not specified');
  const rankText = calibration.rankSystem === 'unranked'
    ? tierMeta[locale === 'fa' ? 'fa' : 'en']
    : `${calibration.rankSystem.toUpperCase()}${calibration.rankLabel ? ` (${calibration.rankLabel})` : ''} [${tierMeta[locale === 'fa' ? 'fa' : 'en']}]`;
  if (locale === 'fa') {
    return `کالیبراسیون پروفایل بازیکن (از آنبوردینگ): رنک=${rankText} | نقش اصلی=${calibration.mainRole} | مپ‌های محبوب=${mapsText}. بازخورد، انتظارات آماری نقش (مثلاً AWPer در برابر Support/Entry)، پیشنهاد مپ‌پول و تمرین‌ها را متناسب با همین سطح رنک، نقش و مپ‌ها شخصی‌سازی کنید (بدون ساختن عدد یا ادعای مقایسهٔ آماری تأییدنشده).`;
  }
  return `Player Onboarding Calibration: rank=${rankText} | mainRole=${calibration.mainRole} | preferredMaps=${mapsText}. Tailor tactical framing, role expectations (e.g., AWPer vs Support/Entry), map-pool recommendations, and drills to this exact rank tier, role, and map pool (without inventing unrecorded numeric benchmarks).`;
}

// =========================================================================
// Rank Benchmark Comparison Engine (Deterministic, Zero-Hallucination)
// Contract: USER_PROFILE_AND_RANK_CONTRACT.md v1.0.0
// =========================================================================
const CS2_BENCHMARK_TIER_ORDER = Object.freeze(['tier_1', 'tier_2', 'tier_3', 'tier_4', 'tier_5', 'tier_6', 'tier_7']);

const CS2_RANK_BENCHMARKS = Object.freeze({
  tier_1: Object.freeze({ adr: 64, kd_ratio: 0.88, headshot_pct: 32, kast_pct: 64, opening_duel_win_pct: 44, utility_dmg_per_game: 75, early_death_pct: 18, untraded_death_pct: 68, clutch_win_pct: 14 }),
  tier_2: Object.freeze({ adr: 71, kd_ratio: 0.95, headshot_pct: 37, kast_pct: 68, opening_duel_win_pct: 47, utility_dmg_per_game: 105, early_death_pct: 15, untraded_death_pct: 63, clutch_win_pct: 17 }),
  tier_3: Object.freeze({ adr: 76, kd_ratio: 1.02, headshot_pct: 42, kast_pct: 71, opening_duel_win_pct: 49, utility_dmg_per_game: 135, early_death_pct: 13, untraded_death_pct: 58, clutch_win_pct: 20 }),
  tier_4: Object.freeze({ adr: 81, kd_ratio: 1.08, headshot_pct: 46, kast_pct: 73.5, opening_duel_win_pct: 51, utility_dmg_per_game: 165, early_death_pct: 11, untraded_death_pct: 54, clutch_win_pct: 22 }),
  tier_5: Object.freeze({ adr: 85, kd_ratio: 1.14, headshot_pct: 49, kast_pct: 75.5, opening_duel_win_pct: 52.5, utility_dmg_per_game: 190, early_death_pct: 9.5, untraded_death_pct: 50, clutch_win_pct: 25 }),
  tier_6: Object.freeze({ adr: 89, kd_ratio: 1.20, headshot_pct: 52, kast_pct: 77.5, opening_duel_win_pct: 54, utility_dmg_per_game: 215, early_death_pct: 8, untraded_death_pct: 46, clutch_win_pct: 27 }),
  tier_7: Object.freeze({ adr: 94, kd_ratio: 1.26, headshot_pct: 55, kast_pct: 79.5, opening_duel_win_pct: 56, utility_dmg_per_game: 240, early_death_pct: 7, untraded_death_pct: 43, clutch_win_pct: 30 }),
});

const CS2_RANK_ROLE_MODIFIERS = Object.freeze({
  entry: Object.freeze({ adr: 3, kd_ratio: -0.03, headshot_pct: 2, utility_dmg_per_game: -15, early_death_pct: 3.5 }),
  awper: Object.freeze({ adr: 1, kd_ratio: 0.10, headshot_pct: -14, utility_dmg_per_game: -25, early_death_pct: -2.0 }),
  support: Object.freeze({ adr: -4, kd_ratio: -0.05, headshot_pct: 0, utility_dmg_per_game: 45, early_death_pct: -1.5 }),
  lurker: Object.freeze({ adr: 2, kd_ratio: 0.05, headshot_pct: 1, utility_dmg_per_game: -10, early_death_pct: -2.5 }),
  igl: Object.freeze({ adr: -3, kd_ratio: -0.04, headshot_pct: 0, utility_dmg_per_game: 25, early_death_pct: -1.0 }),
  flex: Object.freeze({ adr: 0, kd_ratio: 0, headshot_pct: 0, utility_dmg_per_game: 0, early_death_pct: 0 }),
});

const CS2_RANK_BENCHMARK_METRIC_DEFS = Object.freeze([
  Object.freeze({ key: 'adr', unit: 'num', polarity: 'higher_better', source: 'scoreboard', decimals: 1, tolerance: 2.5 }),
  Object.freeze({ key: 'kd_ratio', unit: 'ratio', polarity: 'higher_better', source: 'scoreboard', decimals: 2, tolerance: 0.04 }),
  Object.freeze({ key: 'headshot_pct', unit: 'pct', polarity: 'higher_better', source: 'scoreboard', decimals: 1, tolerance: 2.5 }),
  Object.freeze({ key: 'utility_dmg_per_game', unit: 'num', polarity: 'higher_better', source: 'scoreboard', decimals: 1, tolerance: 15 }),
  Object.freeze({ key: 'kast_pct', unit: 'pct', polarity: 'higher_better', source: 'demo', decimals: 1, tolerance: 2.0 }),
  Object.freeze({ key: 'opening_duel_win_pct', unit: 'pct', polarity: 'higher_better', source: 'demo', decimals: 1, tolerance: 3.0 }),
  Object.freeze({ key: 'early_death_pct', unit: 'pct', polarity: 'lower_better', source: 'demo', decimals: 1, tolerance: 1.5 }),
  Object.freeze({ key: 'untraded_death_pct', unit: 'pct', polarity: 'lower_better', source: 'demo', decimals: 1, tolerance: 3.0 }),
  Object.freeze({ key: 'clutch_win_pct', unit: 'pct', polarity: 'higher_better', source: 'demo', decimals: 1, tolerance: 3.0 }),
]);

function roundRankValue(value, decimals = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const factor = Math.pow(10, Math.max(0, Math.min(4, Number(decimals) || 0)));
  const rounded = Math.round(n * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function resolveRankBenchmarkTierInfo(calibration = null, locale = 'fa') {
  const raw = calibration && typeof calibration === 'object' ? calibration : {};
  const rawSys = clean(raw.rankSystem, 16).toLowerCase();
  let rankSystem = ALLOWED_CALIB_RANK_SYSTEMS.has(rawSys) ? rawSys : '';
  const rankLabel = clean(raw.rankLabel, 32).replace(/[^a-zA-Z0-9_+-]/g, '');
  const rawTier = clean(raw.rankTierId, 16).toLowerCase();
  const rawRole = clean(raw.mainRole, 16).toLowerCase();
  const roleApplied = ALLOWED_CALIB_ROLES.has(rawRole) ? rawRole : 'flex';

  let currentTierId = '';
  let isDefaultFallbackTier = false;

  if (CS2_BENCHMARK_TIER_ORDER.includes(rawTier)) {
    currentTierId = rawTier;
  } else if (rawTier === 'unranked' || rankSystem === 'unranked') {
    currentTierId = 'tier_3';
    isDefaultFallbackTier = true;
    rankSystem = 'unranked';
  } else if (rankLabel) {
    const labelLc = rankLabel.toLowerCase();
    const isFaceitHint = rankSystem === 'faceit' || labelLc.includes('faceit') || labelLc.includes('lvl') || labelLc.includes('elo');
    const isPremierHint = rankSystem === 'premier' || labelLc.includes('premier') || /^\d{1,2}k/i.test(labelLc) || /^\d{4,5}$/.test(labelLc);
    if (!rankSystem) {
      rankSystem = isFaceitHint ? 'faceit' : (isPremierHint ? 'premier' : 'unranked');
    }

    if (rankSystem === 'faceit' || isFaceitHint) {
      const eloMatch = labelLc.match(/(\d{4})/);
      const lvlMatch = labelLc.match(/(?:faceit[_-]?|lvl[_-]?|level[_-]?|^)(\d{1,2})(?:\b|$|_|-|\+)/i);
      if (eloMatch && Number(eloMatch[1]) >= 500) {
        const elo = Number(eloMatch[1]);
        if (elo >= 2500) currentTierId = 'tier_7';
        else if (elo >= 2000) currentTierId = 'tier_6';
        else if (elo >= 1750) currentTierId = 'tier_5';
        else if (elo >= 1450) currentTierId = 'tier_4';
        else if (elo >= 1150) currentTierId = 'tier_3';
        else if (elo >= 850) currentTierId = 'tier_2';
        else currentTierId = 'tier_1';
      } else if (lvlMatch) {
        const lvl = Number(lvlMatch[1]);
        if (lvl >= 10 && labelLc.includes('+')) currentTierId = 'tier_7';
        else if (lvl >= 10) currentTierId = 'tier_6';
        else if (lvl === 9) currentTierId = 'tier_5';
        else if (lvl >= 7) currentTierId = 'tier_4';
        else if (lvl >= 5) currentTierId = 'tier_3';
        else if (lvl >= 3) currentTierId = 'tier_2';
        else if (lvl >= 1) currentTierId = 'tier_1';
      }
    } else if (rankSystem === 'premier' || isPremierHint) {
      const kMatch = labelLc.match(/(\d{1,2}(?:\.\d+)?)\s*k/);
      const numMatch = labelLc.match(/(\d{4,5})/);
      const rating = kMatch ? Number(kMatch[1]) * 1000 : (numMatch ? Number(numMatch[1]) : NaN);
      if (Number.isFinite(rating) && rating > 0) {
        if (rating >= 30000) currentTierId = 'tier_7';
        else if (rating >= 25000) currentTierId = 'tier_6';
        else if (rating >= 20000) currentTierId = 'tier_5';
        else if (rating >= 15000) currentTierId = 'tier_4';
        else if (rating >= 10000) currentTierId = 'tier_3';
        else if (rating >= 5000) currentTierId = 'tier_2';
        else currentTierId = 'tier_1';
      }
    }
  }

  if (!currentTierId) {
    currentTierId = 'tier_3';
    isDefaultFallbackTier = true;
    if (!rankSystem) rankSystem = 'unranked';
  }
  if (!rankSystem) rankSystem = 'unranked';

  const curIdx = CS2_BENCHMARK_TIER_ORDER.indexOf(currentTierId);
  const nextTierId = CS2_BENCHMARK_TIER_ORDER[Math.min(CS2_BENCHMARK_TIER_ORDER.length - 1, Math.max(0, curIdx + 1))];
  const isTopTier = currentTierId === 'tier_7';
  const normLocale = normalizeServerLocale(locale) === 'en' ? 'en' : 'fa';

  return {
    rankSystem,
    rankLabel,
    currentTierId,
    nextTierId,
    isTopTier,
    isDefaultFallbackTier,
    roleApplied,
    currentTierLabel: CALIB_RANK_TIER_LABELS[currentTierId]?.[normLocale] || currentTierId,
    nextTierLabel: CALIB_RANK_TIER_LABELS[nextTierId]?.[normLocale] || nextTierId,
  };
}

function computeRoleAdjustedBenchmarkTargets(tierId, roleApplied = 'flex') {
  const safeTier = CS2_RANK_BENCHMARKS[tierId] ? tierId : 'tier_3';
  const base = CS2_RANK_BENCHMARKS[safeTier];
  const mod = CS2_RANK_ROLE_MODIFIERS[roleApplied] || CS2_RANK_ROLE_MODIFIERS.flex;

  const adr = Math.max(40, base.adr + (mod.adr || 0));
  const kd_ratio = Math.max(0.5, base.kd_ratio + (mod.kd_ratio || 0));
  const headshot_pct = Math.max(15, Math.min(85, base.headshot_pct + (mod.headshot_pct || 0)));
  const utility_dmg_per_game = Math.max(25, base.utility_dmg_per_game + (mod.utility_dmg_per_game || 0));
  const early_death_pct = Math.max(4, Math.min(60, base.early_death_pct + (mod.early_death_pct || 0)));

  return {
    adr: roundRankValue(adr, 1),
    kd_ratio: roundRankValue(kd_ratio, 2),
    headshot_pct: roundRankValue(headshot_pct, 1),
    utility_dmg_per_game: roundRankValue(utility_dmg_per_game, 1),
    kast_pct: roundRankValue(base.kast_pct, 1),
    opening_duel_win_pct: roundRankValue(base.opening_duel_win_pct, 1),
    early_death_pct: roundRankValue(early_death_pct, 1),
    untraded_death_pct: roundRankValue(base.untraded_death_pct, 1),
    clutch_win_pct: roundRankValue(base.clutch_win_pct, 1),
  };
}

function computeRankBenchmarkComparison(options = {}) {
  const {
    calibration = null,
    personalMatches = null,
    statsSummary = null,
    demoSummary = null,
    demoMetrics = null,
    locale = 'fa',
  } = options || {};

  const tierInfo = resolveRankBenchmarkTierInfo(calibration, locale);
  const currentTargets = computeRoleAdjustedBenchmarkTargets(tierInfo.currentTierId, tierInfo.roleApplied);
  const nextTargets = computeRoleAdjustedBenchmarkTargets(tierInfo.nextTierId, tierInfo.roleApplied);

  const matchList = Array.isArray(personalMatches) ? personalMatches : null;
  let totalMatches = 0;
  const scoreboardValues = {
    adr: null,
    kd_ratio: null,
    headshot_pct: null,
    utility_dmg_per_game: null,
  };

  if (matchList && matchList.length > 0) {
    totalMatches = matchList.length;
    let kills = 0;
    let deaths = 0;
    let adrSum = 0;
    let adrCount = 0;
    let hsSum = 0;
    let hsCount = 0;
    let udSum = 0;
    let udCount = 0;
    for (const m of matchList) {
      const st = m?.stats && typeof m.stats === 'object' ? m.stats : {};
      kills += Math.max(0, num(st.kills));
      deaths += Math.max(0, num(st.deaths));
      if (st.adr !== null && st.adr !== undefined && st.adr !== '' && Number.isFinite(Number(st.adr))) {
        adrSum += Math.max(0, Number(st.adr));
        adrCount += 1;
      }
      const hsRaw = st.hs !== undefined ? st.hs : st.hsPct;
      if (hsRaw !== null && hsRaw !== undefined && hsRaw !== '' && Number.isFinite(Number(hsRaw))) {
        hsSum += Math.max(0, Math.min(100, Number(hsRaw)));
        hsCount += 1;
      }
      if (st.ud !== null && st.ud !== undefined && st.ud !== '' && Number.isFinite(Number(st.ud))) {
        udSum += Math.max(0, Number(st.ud));
        udCount += 1;
      }
    }
    scoreboardValues.adr = adrCount > 0 ? roundRankValue(adrSum / adrCount, 1) : null;
    scoreboardValues.kd_ratio = (kills > 0 || deaths > 0) ? roundRankValue(deaths > 0 ? (kills / deaths) : kills, 2) : null;
    scoreboardValues.headshot_pct = hsCount > 0 ? roundRankValue(hsSum / hsCount, 1) : null;
    scoreboardValues.utility_dmg_per_game = udCount > 0 ? roundRankValue(udSum / udCount, 1) : null;
  } else if (statsSummary && typeof statsSummary === 'object') {
    totalMatches = Math.max(0, Math.round(Number(statsSummary.games) || 0));
    if (totalMatches > 0) {
      const adrRaw = statsSummary.adrAvg ?? statsSummary.adr;
      const kdRaw = statsSummary.kd ?? statsSummary.kd_ratio;
      const hsRaw = statsSummary.hsPct ?? statsSummary.headshot_pct;
      const udRaw = statsSummary.udPerGame ?? statsSummary.utility_dmg_per_game;
      if (adrRaw !== null && adrRaw !== undefined && Number.isFinite(Number(adrRaw))) scoreboardValues.adr = roundRankValue(Number(adrRaw), 1);
      if (kdRaw !== null && kdRaw !== undefined && Number.isFinite(Number(kdRaw))) scoreboardValues.kd_ratio = roundRankValue(Number(kdRaw), 2);
      if (hsRaw !== null && hsRaw !== undefined && Number.isFinite(Number(hsRaw))) scoreboardValues.headshot_pct = roundRankValue(Math.max(0, Math.min(100, Number(hsRaw))), 1);
      if (udRaw !== null && udRaw !== undefined && Number.isFinite(Number(udRaw))) scoreboardValues.utility_dmg_per_game = roundRankValue(Math.max(0, Number(udRaw)), 1);
    }
  }

  const demoSrc = (demoMetrics && typeof demoMetrics === 'object')
    ? demoMetrics
    : ((demoSummary && typeof demoSummary === 'object' && demoSummary.benchmarkDemoStats)
        ? demoSummary.benchmarkDemoStats
        : ((demoSummary && typeof demoSummary === 'object') ? demoSummary : null));

  const validDemoMatches = demoSrc
    ? Math.max(0, Math.round(Number(demoSrc.validDemoMatches ?? demoSrc.validDemosCount ?? 0) || 0))
    : 0;

  const demoEligible = validDemoMatches >= 2;
  const resolveNum = (val, decimals = 1) => (
    val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val))
      ? roundRankValue(Number(val), decimals)
      : null
  );

  const demoValues = {
    kast_pct: { value: null, reason: '' },
    opening_duel_win_pct: { value: null, reason: '' },
    early_death_pct: { value: null, reason: '' },
    untraded_death_pct: { value: null, reason: '' },
    clutch_win_pct: { value: null, reason: '' },
  };

  if (!demoEligible) {
    const reason = 'min_2_valid_demos';
    Object.keys(demoValues).forEach((k) => { demoValues[k].reason = reason; });
  } else {
    const kastCandidate = resolveNum(demoSrc.kastPct ?? demoSrc.kast_pct ?? demoSrc.avgKastPct, 1);
    if (kastCandidate !== null && kastCandidate >= 0 && kastCandidate <= 100) {
      demoValues.kast_pct.value = kastCandidate;
    } else {
      demoValues.kast_pct.reason = 'metric_unavailable';
    }

    const openK = demoSrc.openingKills != null ? num(demoSrc.openingKills) : null;
    const openD = demoSrc.openingDeaths != null ? num(demoSrc.openingDeaths) : null;
    const openAttempts = demoSrc.openingAttempts != null
      ? num(demoSrc.openingAttempts)
      : (openK != null && openD != null ? openK + openD : null);
    const openPctCandidate = openAttempts != null && openAttempts > 0 && openK != null
      ? roundRankValue((openK / openAttempts) * 100, 1)
      : resolveNum(demoSrc.openingWinPct ?? demoSrc.opening_duel_win_pct, 1);
    if (openPctCandidate !== null && (openAttempts === null || openAttempts >= 1)) {
      demoValues.opening_duel_win_pct.value = Math.max(0, Math.min(100, openPctCandidate));
    } else {
      demoValues.opening_duel_win_pct.reason = openAttempts === 0 ? 'zero_opening_duels' : 'metric_unavailable';
    }

    const earlyDeaths = demoSrc.earlyDeathsUnder20s != null ? num(demoSrc.earlyDeathsUnder20s) : null;
    const earlyTotalDeaths = demoSrc.earlyDeathDeathsTotal != null ? num(demoSrc.earlyDeathDeathsTotal) : (demoSrc.deathsTotal != null ? num(demoSrc.deathsTotal) : null);
    const earlyPctCandidate = (earlyDeaths != null && earlyTotalDeaths != null && earlyTotalDeaths > 0)
      ? roundRankValue((earlyDeaths / earlyTotalDeaths) * 100, 1)
      : resolveNum(demoSrc.earlyDeathPct ?? demoSrc.early_death_pct, 1);
    if (earlyPctCandidate !== null && (earlyTotalDeaths === null || earlyTotalDeaths >= 1)) {
      demoValues.early_death_pct.value = Math.max(0, Math.min(100, earlyPctCandidate));
    } else {
      demoValues.early_death_pct.reason = earlyTotalDeaths === 0 ? 'zero_deaths' : 'metric_unavailable';
    }

    const deathsTotal = demoSrc.deathsTotal != null ? num(demoSrc.deathsTotal) : null;
    const deathsTraded = demoSrc.deathsTraded != null ? num(demoSrc.deathsTraded) : null;
    const untradedCandidate = (deathsTotal != null && deathsTotal > 0 && deathsTraded != null)
      ? roundRankValue((Math.max(0, deathsTotal - deathsTraded) / deathsTotal) * 100, 1)
      : resolveNum(demoSrc.untradedDeathPct ?? demoSrc.untraded_death_pct, 1);
    if (untradedCandidate !== null && (deathsTotal === null || deathsTotal >= 1)) {
      demoValues.untraded_death_pct.value = Math.max(0, Math.min(100, untradedCandidate));
    } else {
      demoValues.untraded_death_pct.reason = deathsTotal === 0 ? 'zero_deaths' : 'metric_unavailable';
    }

    const clutchesWon = demoSrc.clutchesWon != null ? num(demoSrc.clutchesWon) : null;
    const clutchesFaced = demoSrc.clutchesFaced != null ? num(demoSrc.clutchesFaced) : null;
    if (clutchesFaced === null || clutchesFaced < 4) {
      demoValues.clutch_win_pct.reason = 'min_4_clutch_attempts';
    } else {
      const clutchPctCandidate = clutchesWon != null
        ? roundRankValue((clutchesWon / clutchesFaced) * 100, 1)
        : resolveNum(demoSrc.clutchWinPct ?? demoSrc.clutch_win_pct, 1);
      if (clutchPctCandidate !== null) {
        demoValues.clutch_win_pct.value = Math.max(0, Math.min(100, clutchPctCandidate));
      } else {
        demoValues.clutch_win_pct.reason = 'metric_unavailable';
      }
    }
  }

  const isPreliminaryScoreboard = totalMatches > 0 && totalMatches < 3;
  const eps = 1e-6;
  const metrics = [];

  for (const def of CS2_RANK_BENCHMARK_METRIC_DEFS) {
    const currentTierTarget = currentTargets[def.key];
    const nextTierTarget = nextTargets[def.key];
    let playerValue = null;
    let insufficientReason = '';

    if (def.source === 'scoreboard') {
      if (totalMatches <= 0) {
        insufficientReason = 'no_matches';
      } else {
        playerValue = scoreboardValues[def.key];
        if (playerValue === null) insufficientReason = 'metric_unavailable';
      }
    } else {
      playerValue = demoValues[def.key]?.value ?? null;
      if (playerValue === null) {
        insufficientReason = demoValues[def.key]?.reason || 'min_2_valid_demos';
      }
    }

    if (playerValue === null || !Number.isFinite(playerValue)) {
      metrics.push({
        key: def.key,
        unit: def.unit,
        polarity: def.polarity,
        source: def.source,
        playerValue: null,
        currentTierTarget,
        nextTierTarget,
        deltaCurrent: null,
        deltaNext: null,
        status: 'insufficient_data',
        insufficientReason: insufficientReason || 'insufficient_data',
      });
      continue;
    }

    const deltaCurrent = roundRankValue(playerValue - currentTierTarget, def.decimals);
    const deltaNext = roundRankValue(playerValue - nextTierTarget, def.decimals);
    const advantageCurrent = def.polarity === 'lower_better'
      ? (currentTierTarget - playerValue)
      : (playerValue - currentTierTarget);
    const advantageNext = def.polarity === 'lower_better'
      ? (nextTierTarget - playerValue)
      : (playerValue - nextTierTarget);

    let status = 'at_tier';
    if (!tierInfo.isTopTier && advantageNext >= -eps) {
      status = 'above_next_tier';
    } else if (advantageCurrent >= def.tolerance - eps) {
      status = 'above_tier';
    } else if (Math.abs(advantageCurrent) <= def.tolerance + eps) {
      status = 'at_tier';
    } else {
      status = 'below_tier';
    }

    const normalizedAdvantage = advantageCurrent / def.tolerance;
    const normalizedGapToNext = (def.polarity === 'lower_better'
      ? (playerValue - nextTierTarget)
      : (nextTierTarget - playerValue)) / def.tolerance;

    metrics.push({
      key: def.key,
      unit: def.unit,
      polarity: def.polarity,
      source: def.source,
      playerValue,
      currentTierTarget,
      nextTierTarget,
      deltaCurrent,
      deltaNext,
      status,
      ...(def.source === 'scoreboard' && isPreliminaryScoreboard ? { preliminarySample: true } : {}),
      _normAdv: normalizedAdvantage,
      _normGapNext: normalizedGapToNext,
    });
  }

  const evaluated = metrics.filter((m) => m.status !== 'insufficient_data');
  let metricsAboveNextTier = 0;
  let metricsAboveCurrent = 0;
  let metricsAtTier = 0;
  let metricsBelowCurrent = 0;

  let strongestVsRank = null;
  let strongestScore = -Infinity;
  let biggestGapToNextTier = null;
  let biggestGapScore = -Infinity;

  for (const m of evaluated) {
    if (m.status === 'above_next_tier') {
      metricsAboveNextTier += 1;
      metricsAboveCurrent += 1;
    } else if (m.status === 'above_tier') {
      metricsAboveCurrent += 1;
    } else if (m.status === 'at_tier') {
      metricsAtTier += 1;
    } else if (m.status === 'below_tier') {
      metricsBelowCurrent += 1;
    }

    if (m._normAdv > strongestScore && m._normAdv > 0) {
      strongestScore = m._normAdv;
      strongestVsRank = m.key;
    }
    if (m._normGapNext > biggestGapScore && m._normGapNext > 0) {
      biggestGapScore = m._normGapNext;
      biggestGapToNextTier = m.key;
    }
  }

  if (!strongestVsRank && evaluated.length) {
    const sortedBest = [...evaluated].sort((a, b) => b._normAdv - a._normAdv);
    if (sortedBest[0] && sortedBest[0].status !== 'below_tier') {
      strongestVsRank = sortedBest[0].key;
    }
  }

  const cleanMetrics = metrics.map((m) => {
    const copy = { ...m };
    delete copy._normAdv;
    delete copy._normGapNext;
    return copy;
  });

  let overallPace = 'insufficient_data';
  if (evaluated.length > 0) {
    if (!tierInfo.isTopTier && metricsAboveNextTier >= Math.ceil(evaluated.length * 0.6) && metricsBelowCurrent === 0) {
      overallPace = 'above_next_tier';
    } else if (metricsAboveCurrent > metricsBelowCurrent && metricsBelowCurrent <= Math.floor(evaluated.length / 3)) {
      overallPace = 'ready_for_next_tier';
    } else if (metricsBelowCurrent > metricsAboveCurrent) {
      overallPace = 'needs_work';
    } else {
      overallPace = 'on_pace';
    }
  }

  let confidence = 'insufficient';
  if (totalMatches >= 8 || validDemoMatches >= 4) confidence = 'high';
  else if (totalMatches >= 3 || validDemoMatches >= 2) confidence = 'medium';
  else if (totalMatches >= 1) confidence = 'preliminary';

  return {
    contract: 'cs2-coach-rank-benchmark',
    version: '1.0.0',
    rankSystem: tierInfo.rankSystem,
    rankLabel: tierInfo.rankLabel,
    currentTierId: tierInfo.currentTierId,
    currentTierLabel: tierInfo.currentTierLabel,
    nextTierId: tierInfo.nextTierId,
    nextTierLabel: tierInfo.nextTierLabel,
    isTopTier: tierInfo.isTopTier,
    roleApplied: tierInfo.roleApplied,
    isDefaultFallbackTier: tierInfo.isDefaultFallbackTier,
    sample: {
      totalMatches,
      validDemoMatches,
      preliminaryScoreboard: isPreliminaryScoreboard,
      confidence,
    },
    summary: {
      overallPace,
      metricsTotal: cleanMetrics.length,
      metricsEvaluated: evaluated.length,
      metricsAboveNextTier,
      metricsAboveCurrent,
      metricsAtTier,
      metricsBelowCurrent,
      metricsInsufficient: cleanMetrics.length - evaluated.length,
      strongestVsRank,
      biggestGapToNextTier,
    },
    metrics: cleanMetrics,
  };
}

const ALLOWED_RADAR_FOCUS_LAYERS = new Set(['kills', 'deaths', 'bomb_plants', 'utility']);
function sanitizeRadarFocusInput(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const areaCallout = clean(raw.areaCallout, 48);
  if (!areaCallout) return null;
  const mode = raw.mode === 'multi' ? 'multi' : 'single';
  const mapKey = clean(raw.mapKey, 32).toLowerCase().replace(/[^a-z0-9_]/g, '');
  const mapName = clean(raw.mapName, 40) || mapKey || 'Unknown';
  const deckLevel = ['upper', 'lower', 'all'].includes(raw.deckLevel) ? raw.deckLevel : 'all';
  const focusScope = raw.focusScope === 'match' ? 'match' : 'player';
  const eventFocus = ['kills', 'deaths', 'bomb_plants', 'utility', 'all'].includes(raw.eventFocus)
    ? raw.eventFocus
    : 'all';
  const activeLayers = Array.isArray(raw.activeLayers)
    ? [...new Set(raw.activeLayers.map((x) => clean(x, 20).toLowerCase()).filter((x) => ALLOWED_RADAR_FOCUS_LAYERS.has(x)))].slice(0, 4)
    : [];
  const matchCount = Math.max(0, Math.min(5000, Math.round(Number(raw.matchCount) || 0)));
  const zs = raw.zoneStats && typeof raw.zoneStats === 'object' ? raw.zoneStats : {};
  const kills = Math.max(0, Math.min(50000, Math.round(Number(zs.kills) || 0)));
  const deaths = Math.max(0, Math.min(50000, Math.round(Number(zs.deaths) || 0)));
  const bomb_plants = Math.max(0, Math.min(50000, Math.round(Number(zs.bomb_plants) || 0)));
  const utility = Math.max(0, Math.min(50000, Math.round(Number(zs.utility) || 0)));
  const total = Math.max(0, Math.min(200000, Math.round(Number(zs.total) || (kills + deaths + bomb_plants + utility))));
  const kdNum = Number(zs.kd);
  const kd = (zs.kd !== null && zs.kd !== undefined && Number.isFinite(kdNum) && kdNum >= 0)
    ? Math.round(kdNum * 100) / 100
    : null;
  return {
    mode,
    mapKey,
    mapName,
    areaCallout,
    deckLevel,
    focusScope,
    eventFocus,
    activeLayers,
    matchCount,
    zoneStats: { kills, deaths, bomb_plants, utility, total, kd },
  };
}

function buildRadarFocusPromptInstruction(radarFocus, { locale = 'fa', hasDemoFiles = false, scopeMode = 'all' } = {}) {
  if (!radarFocus) return '';
  const zs = radarFocus.zoneStats || { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0, kd: null };
  const layersText = radarFocus.activeLayers.length ? radarFocus.activeLayers.join(', ') : 'none';
  if (locale === 'fa') {
    const modeDesc = radarFocus.mode === 'multi' ? `رادار چندمسابقه‌ای (${radarFocus.matchCount} بازی)` : 'رادار تک‌مسابقه';
    const deckLine = radarFocus.deckLevel !== 'all' ? ` | طبقه=${radarFocus.deckLevel}` : '';
    const statsLine = `K=${zs.kills}، D=${zs.deaths}، Plant=${zs.bomb_plants}، Util=${zs.utility}${zs.kd !== null ? `، K/D=${zs.kd}` : ''}`;
    const toolHint = scopeMode === 'match' && hasDemoFiles
      ? `اگر برای تحلیل دقیق‌تر این موقعیت به راندها یا رویدادهای جزئی نیاز بود، از read_match_overview با areaCallout="${radarFocus.areaCallout}" استفاده کنید.`
      : '';
    const zeroHint = zs.total === 0
      ? `توجه: در فیلترهای فعلی رادار برای زون «${radarFocus.areaCallout}» ۰ رویداد ثبت شده است؛ هیچ آمار یا مرگ جعلی در این زون نسازید و ضمن یادآوری این مورد، راهنمایی تاکتیکی دقیق همین پوزیشن در مپ ${radarFocus.mapName} را بدهید.`
      : '';
    return [
      `\n[تمرکز رادار ۲بعدی: مپ=${radarFocus.mapName} | زون=${radarFocus.areaCallout} | ${modeDesc}${deckLine} | دامنه=${radarFocus.focusScope} | تمرکز رویداد=${radarFocus.eventFocus} | لایه‌ها=${layersText} | آمار زون: ${statsLine}]`,
      toolHint,
      zeroHint,
    ].filter(Boolean).join('\n');
  }
  const modeDescEn = radarFocus.mode === 'multi' ? `multi-match radar (${radarFocus.matchCount} matches)` : 'single-match radar';
  const deckLineEn = radarFocus.deckLevel !== 'all' ? ` | deck=${radarFocus.deckLevel}` : '';
  const statsLineEn = `K=${zs.kills}, D=${zs.deaths}, Plants=${zs.bomb_plants}, Util=${zs.utility}${zs.kd !== null ? `, K/D=${zs.kd}` : ''}`;
  const toolHintEn = scopeMode === 'match' && hasDemoFiles
    ? `If deeper round or event context is needed for this position, call \`read_match_overview\` with \`areaCallout="${radarFocus.areaCallout}"\`.`
    : '';
  const zeroHintEn = zs.total === 0
    ? `Note: 0 events are currently recorded in "${radarFocus.areaCallout}" under the active radar filters; state that honestly without inventing counts, and provide practical tactical positioning/utility advice for "${radarFocus.areaCallout}" on ${radarFocus.mapName}.`
    : '';
  return [
    `\n[Active 2D Radar Focus: map=${radarFocus.mapName} | zone=${radarFocus.areaCallout} | ${modeDescEn}${deckLineEn} | scope=${radarFocus.focusScope} | eventFocus=${radarFocus.eventFocus} | layers=${layersText} | zoneStats: ${statsLineEn}]`,
    toolHintEn,
    zeroHintEn,
  ].filter(Boolean).join('\n');
}

function parseSteamProfileInput(rawInput) {
  const txt = String(rawInput || '').trim();
  if (!txt || txt.length > 260) return { kind: 'invalid' };
  if (/^7656119[0-9]{10}$/.test(txt)) {
    return { kind: 'steamId64', steamId64: txt };
  }
  const profileMatch = txt.match(/^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/(7656119[0-9]{10})(?:\/.*|\?.*)?$/i);
  if (profileMatch) {
    return { kind: 'steamId64', steamId64: profileMatch[1] };
  }
  const vanityMatch = txt.match(/^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/id\/([a-zA-Z0-9_-]{2,64})(?:\/.*|\?.*)?$/i);
  if (vanityMatch) {
    return { kind: 'vanity', vanity: vanityMatch[1] };
  }
  return { kind: 'invalid' };
}

const steamResolveRateMap = new Map();
function checkSteamResolveRateLimit(req, locale = 'fa') {
  const key = String(req.ip || req.socket?.remoteAddress || 'anon');
  const now = Date.now();
  const winMs = 60_000;
  const maxReqs = 12;
  const list = (steamResolveRateMap.get(key) || []).filter((ts) => now - ts < winMs);
  if (list.length >= maxReqs) {
    throw createError(locale === 'fa' ? 'تعداد درخواست بررسی لینک استیم بیش از حد مجاز است؛ کمی صبر کنید.' : 'Too many Steam profile lookup requests. Please wait a moment.', 429);
  }
  list.push(now);
  steamResolveRateMap.set(key, list);
}

app.get('/api/steam/resolve', async (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'steam_resolve', maxCount: 20, windowMs: 60_000 });
    const locale = resolveRequestLocale(req);
    await requirePlayerAuth(req);
    checkSteamResolveRateLimit(req, locale);
    const parsed = parseSteamProfileInput(req.query?.input);
    if (parsed.kind === 'invalid') {
      return res.status(400).json({
        ok: false,
        error: locale === 'fa'
          ? 'فرمت معتبر نیست. عدد ۱۷ رقمی (7656119...) یا لینک steamcommunity.com وارد کنید.'
          : 'Invalid format. Enter a 17-digit SteamID64 (7656119...) or a steamcommunity.com URL.',
      });
    }
    if (parsed.kind === 'steamId64') {
      return res.json({ ok: true, steamId64: parsed.steamId64, source: 'direct' });
    }
    // Strict allowlisted vanity slug lookup over HTTPS with no redirects and bounded size
    const safeSlug = encodeURIComponent(parsed.vanity);
    const lookupUrl = `https://steamcommunity.com/id/${safeSlug}/?xml=1`;
    let xml = '';
    try {
      const upstream = await fetch(lookupUrl, {
        method: 'GET',
        redirect: 'error',
        headers: { 'Accept': 'application/xml, text/xml;q=0.9' },
        signal: AbortSignal.timeout(4500),
      });
      if (upstream.ok) {
        const reader = upstream.body?.getReader?.();
        if (reader) {
          const chunks = [];
          let total = 0;
          const cap = 64 * 1024;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > cap) {
              await reader.cancel().catch(() => {});
              break;
            }
            chunks.push(Buffer.from(value));
          }
          xml = Buffer.concat(chunks).toString('utf8');
        } else {
          xml = (await upstream.text()).slice(0, 64 * 1024);
        }
      }
    } catch {
      xml = '';
    }
    const idMatch = xml.match(/<steamID64>\s*(7656119[0-9]{10})\s*<\/steamID64>/i);
    if (idMatch) {
      return res.json({ ok: true, steamId64: idMatch[1], source: 'vanity' });
    }
    return res.status(404).json({
      ok: false,
      code: 'vanity_not_resolved',
      error: locale === 'fa'
        ? 'تبدیل خودکار لینک سفارشی استیم انجام نشد. لطفاً عدد ۱۷ رقمی SteamID64 را مستقیم وارد کنید.'
        : 'Could not auto-resolve that custom Steam link. Please paste the 17-digit SteamID64 directly.',
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/data', async (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'public_data', maxCount: 60, windowMs: 60_000 });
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

app.get('/api/matches/:matchId/recap', async (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'match_recap', maxCount: 45, windowMs: 60_000 });
    const locale = resolveRequestLocale(req);
    const matchId = clean(req.params.matchId, 120);
    if (!matchId) throw createError(tServer(locale, 'invalidMatchId'), 400);

    const token = await getServiceAccessToken();
    const data = token ? await getAppDataFromSheets(token) : getMemoryAppData();
    if (token) setAppDataSnapshot(data);

    const match = (data.matches || []).find((m) => String(m.id) === String(matchId));
    if (!match) throw createError(tServer(locale, 'matchNotFound'), 404);

    let hasDemo = false;
    let demoReliable = false;
    let turningPoints = [];
    let teamTactics = [];

    if (token) {
      try {
        const archives = await listDriveDemoArchives(token, data.demoArchives || []);
        const arch = archives.find((a) => String(a.matchId || '') === String(match.id) && a.matchFileId);
        if (arch) {
          const [primaryDoc, reportDoc] = await Promise.all([
            downloadDriveJsonFile(token, arch.matchFileId).catch(() => null),
            arch.reportFileId ? downloadDriveJsonFile(token, arch.reportFileId).catch(() => null) : Promise.resolve(null),
          ]);
          if (primaryDoc) {
            hasDemo = true;
            const insights = computeDossierCoachingInsights(primaryDoc, data.players || [], data.matches || [], '', null, reportDoc, locale);
            demoReliable = insights?.round_derived_metrics_reliable === true || insights?.quality_status === 'valid';
            if (Array.isArray(insights?.turning_points) && insights.turning_points.length) {
              turningPoints = [...insights.turning_points]
                .sort((a, b) => (num(b.swing_score) - num(a.swing_score)) || (num(a.round_number) - num(b.round_number)))
                .slice(0, 3)
                .map((tp) => {
                  const rawTpReason = String(tp.reason || '').trim();
                  const resolvedReason = (!rawTpReason || rawTpReason === 'راند چرخشی' || rawTpReason === 'Turning point round')
                    ? tServer(locale, 'turningPointFallback')
                    : rawTpReason;
                  return {
                    roundNumber: num(tp.round_number),
                    winnerTeamId: tp.winner_team_id || null,
                    winnerTeamName: clean(tp.winner_team_name || '', 60),
                    winnerSide: tp.winner_side || null,
                    reason: clean(resolvedReason, 180),
                    swingScore: numOrNull(tp.swing_score),
                    callout: tp.bomb_plant_callout ? clean(tp.bomb_plant_callout, 80) : null,
                  };
                });
            }
            if (Array.isArray(insights?.teams_tactical_report)) {
              teamTactics = insights.teams_tactical_report.slice(0, 2).map((t) => ({
                teamId: t.teamId || null,
                teamName: clean(t.teamName || '', 60),
                ctRoundsWon: numOrNull(t.sideSplitsV2?.CT?.rounds_won ?? t.ctSide?.roundsWon),
                tRoundsWon: numOrNull(t.sideSplitsV2?.T?.rounds_won ?? t.tSide?.roundsWon),
                opportunities5v4: numOrNull(t.tacticalSummary?.man_advantage?.opportunities_5v4),
                wins5v4: numOrNull(t.tacticalSummary?.man_advantage?.wins_5v4),
                antiEcoLosses: numOrNull(t.economySummary?.anti_eco_losses),
              }));
            }
          }
        }
      } catch {
        // Fallback gracefully to scoreboard-only recap if demo lookup fails
      }
    }

    res.json({
      ok: true,
      locale,
      matchId: String(match.id),
      hasDemo,
      demoReliable,
      turningPoints,
      teamTactics,
    });
  } catch (err) {
    next(err);
  }
});

function buildPersonalMatchRecap({
  match = null,
  primaryDoc = null,
  secondaryDoc = null,
  reportDoc = null,
  player = null,
  locale = 'fa',
} = {}) {
  const loc = normalizeServerLocale(locale);
  const isEn = loc === 'en';
  const m = match && typeof match === 'object' ? match : {};
  const rawStats = m.stats && typeof m.stats === 'object' ? m.stats : {};
  const cleanSid = clean(m.steamId || player?.steamId64 || player?.steamId || '', 40);
  const cleanSteamName = clean(m.steamPlayerName || player?.name || '', 60);

  let insights = null;
  let pm = null;
  const hasDemo = Boolean(primaryDoc && typeof primaryDoc === 'object');
  if (hasDemo) {
    try {
      const targetQuery = cleanSid || cleanSteamName || '';
      insights = computeDossierCoachingInsights(primaryDoc, [player].filter(Boolean), [], targetQuery, secondaryDoc, reportDoc, loc);
      pm = resolvePersonalMetricsFromInsights(
        insights,
        primaryDoc,
        { ...(player || {}), steamId: cleanSid, steamPlayerName: cleanSteamName },
        { ...m, steamId: cleanSid, steamPlayerName: cleanSteamName, stats: rawStats },
        reportDoc
      );
    } catch {
      insights = null;
      pm = null;
    }
  }

  const ovPlayers = hasDemo && Array.isArray(primaryDoc.players) ? primaryDoc.players : [];
  const ovPlayer = ovPlayers.find((p) => {
    if (pm && p.player_id != null && String(p.player_id) === String(pm.player_id)) return true;
    if (cleanSid && (String(p.steamid || '').trim() === cleanSid || String(p.player_id || '').replace(/^steam:/, '') === cleanSid)) return true;
    if (cleanSteamName && String(p.display_name || '').toLowerCase() === cleanSteamName.toLowerCase()) return true;
    return false;
  }) || null;
  const ovStats = ovPlayer?.stats || ovPlayer?.aggregates || null;
  const ovHsPct = ovStats?.hs_percent != null
    ? Number(ovStats.hs_percent)
    : (num(ovStats?.kills) > 0 && ovStats?.headshot_kills != null
        ? Math.round((num(ovStats.headshot_kills) / num(ovStats.kills)) * 100)
        : 0);

  const kills = rawStats.kills != null ? Math.max(0, Math.round(num(rawStats.kills))) : Math.max(0, Math.round(num(pm?.agg?.kills ?? ovStats?.kills)));
  const deaths = rawStats.deaths != null ? Math.max(0, Math.round(num(rawStats.deaths))) : Math.max(0, Math.round(num(pm?.agg?.deaths ?? ovStats?.deaths)));
  const assists = rawStats.assists != null ? Math.max(0, Math.round(num(rawStats.assists))) : Math.max(0, Math.round(num(pm?.agg?.assists ?? ovStats?.assists)));
  const damage = rawStats.damage != null ? Math.max(0, Math.round(num(rawStats.damage))) : Math.max(0, Math.round(num(pm?.agg?.damage ?? ovStats?.total_damage ?? ovStats?.damage)));
  const adr = Math.round((rawStats.adr != null ? num(rawStats.adr) : num(pm?.agg?.adr ?? ovStats?.adr)) * 10) / 10;
  const hs = Math.min(100, Math.max(0, Math.round(rawStats.hs != null ? num(rawStats.hs) : num(pm?.agg?.hs_percent ?? ovHsPct))));
  const ef = rawStats.ef != null ? Math.max(0, Math.round(num(rawStats.ef))) : Math.max(0, Math.round(num(pm?.flashAudit?.enemyBlinds ?? ovStats?.enemy_blinds ?? ovStats?.enemies_flashed)));
  const ud = rawStats.ud != null ? Math.max(0, Math.round(num(rawStats.ud))) : Math.max(0, Math.round(num(pm?.agg?.utility_damage ?? ovStats?.utility_damage)));
  const mvp = rawStats.mvp != null ? Math.max(0, Math.round(num(rawStats.mvp))) : Math.max(0, Math.round(num(pm?.agg?.mvps ?? ovStats?.mvps)));
  const kd = Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;
  const score10 = rawStats.score10 != null && Number.isFinite(Number(rawStats.score10))
    ? Math.round(Number(rawStats.score10) * 100) / 100
    : (m.score10 != null && Number.isFinite(Number(m.score10))
        ? Math.round(Number(m.score10) * 100) / 100
        : scoreForMatchServer({ kills, deaths, assists, damage, adr, hs, ef, ud, mvp }));

  const s1 = Math.max(0, Math.round(num(m.team1Score)));
  const s2 = Math.max(0, Math.round(num(m.team2Score)));
  const rawRes = String(m.result || (s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T')).toUpperCase();
  const result = rawRes === 'W' || rawRes === 'L' || rawRes === 'T' ? rawRes : (s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T');
  const mapNameRaw = clean(m.mapName || insights?.map_name || primaryDoc?.match?.map_name || primaryDoc?.map_name || 'CS2', 60);
  const mapLabel = mapNameRaw.replace(/^de_/, '') || 'CS2';
  const mode = clean(m.mode || 'premier', 30);
  const source = clean(m.source || (hasDemo ? 'demo' : 'manual'), 30);
  const dateIso = m.date ? String(m.date) : '';
  const dateLabel = formatServerDateByLocale(dateIso, loc);

  const demoReliable = hasDemo && Boolean(
    insights?.round_derived_metrics_reliable === true
    || insights?.quality_status === 'valid'
    || primaryDoc?.quality?.round_derived_metrics_reliable === true
  );

  const rawTurningPoints = hasDemo
    ? (Array.isArray(insights?.turning_points) && insights.turning_points.length
        ? insights.turning_points
        : (Array.isArray(primaryDoc?.tactical_metrics?.turning_points) && primaryDoc.tactical_metrics.turning_points.length
            ? primaryDoc.tactical_metrics.turning_points
            : (Array.isArray(primaryDoc?.turning_points) ? primaryDoc.turning_points : [])))
    : [];

  const turningPoints = rawTurningPoints
    .filter((tp) => tp && num(tp.round_number ?? tp.roundNumber) > 0)
    .sort((a, b) => (num(b.swing_score ?? b.swingScore) - num(a.swing_score ?? a.swingScore)) || (num(a.round_number ?? a.roundNumber) - num(b.round_number ?? b.roundNumber)))
    .slice(0, 3)
    .map((tp) => {
      const rawReason = String(tp.reason || (Array.isArray(tp.reasons) ? tp.reasons[0] : '') || '').trim();
      const resolvedReason = (!rawReason || rawReason === 'راند چرخشی' || rawReason === 'Turning point round')
        ? tServer(loc, 'turningPointFallback')
        : rawReason;
      const sideRaw = String(tp.winner_side || tp.winnerSide || '').toUpperCase();
      const winnerSide = sideRaw === 'CT' || sideRaw === 'T' ? sideRaw : null;
      const calloutRaw = tp.bomb_plant_callout || tp.callout || '';
      const scoreTransition = tp.score_before && tp.score_after
        ? `${clean(tp.score_before, 20)}→${clean(tp.score_after, 20)}`
        : null;
      return {
        roundNumber: Math.round(num(tp.round_number ?? tp.roundNumber)),
        winnerSide,
        reason: clean(resolvedReason, 180),
        swingScore: numOrNull(tp.swing_score ?? tp.swingScore),
        callout: calloutRaw ? clean(calloutRaw, 80) : null,
        scoreTransition,
      };
    });

  const buildSideSummary = (rawSide) => {
    if (!rawSide || typeof rawSide !== 'object') return null;
    const rounds = Math.round(num(rawSide.rounds ?? rawSide.rounds_played));
    if (rounds <= 0) return null;
    const roundsWon = rawSide.roundsWon != null
      ? Math.round(num(rawSide.roundsWon))
      : (rawSide.rounds_won != null ? Math.round(num(rawSide.rounds_won)) : null);
    const sideAdr = rawSide.adr != null && Number.isFinite(Number(rawSide.adr)) ? Math.round(Number(rawSide.adr) * 10) / 10 : null;
    const sideKills = rawSide.kills != null ? Math.round(num(rawSide.kills)) : null;
    const sideDeaths = rawSide.deaths != null ? Math.round(num(rawSide.deaths)) : null;
    const sideKd = rawSide.kd != null && Number.isFinite(Number(rawSide.kd))
      ? Math.round(Number(rawSide.kd) * 100) / 100
      : (sideKills != null && sideDeaths != null ? Math.round((sideDeaths > 0 ? sideKills / sideDeaths : sideKills) * 100) / 100 : null);
    const winPct = roundsWon != null ? Math.round((roundsWon / rounds) * 100) : null;
    return { rounds, roundsWon, adr: sideAdr, kills: sideKills, deaths: sideDeaths, kd: sideKd, winPct };
  };

  const ctSplit = hasDemo ? buildSideSummary(pm?.ct || ovPlayer?.side_splits?.CT || null) : null;
  const tSplit = hasDemo ? buildSideSummary(pm?.t || ovPlayer?.side_splits?.T || null) : null;
  const sideSplits = (ctSplit || tSplit) ? { ct: ctSplit, t: tSplit, reliable: demoReliable } : null;

  const topWeaponRaw = hasDemo && Array.isArray(pm?.aimAndWeapons?.topKillWeapons) ? pm.aimAndWeapons.topKillWeapons[0] : null;
  const topWeapon = topWeaponRaw && (topWeaponRaw.weapon || topWeaponRaw.name)
    ? {
        name: clean(topWeaponRaw.weapon || topWeaponRaw.name, 40),
        kills: Math.round(num(topWeaponRaw.kills ?? topWeaponRaw.count)),
        hsPct: topWeaponRaw.hsPct != null ? Math.round(num(topWeaponRaw.hsPct)) : (topWeaponRaw.hs_percent != null ? Math.round(num(topWeaponRaw.hs_percent)) : null),
      }
    : null;

  const pickTopHotspot = (arr) => {
    if (!Array.isArray(arr) || !arr.length) return null;
    const sorted = arr
      .map((item) => ({
        zone: clean(item?.display_zone || item?.zone || item?.callout || item?.area || '', 60),
        count: Math.round(num(item?.count ?? item?.value ?? item?.kills ?? item?.deaths)),
      }))
      .filter((item) => item.zone && item.count > 0)
      .sort((a, b) => b.count - a.count);
    return sorted[0] || null;
  };
  const hotspotContainer = ovPlayer?.tactical_metrics?.radar_hotspots || pm?.tactical_metrics?.radar_hotspots || null;
  const deathHotspot = hasDemo ? pickTopHotspot(hotspotContainer?.deaths) : null;
  const killHotspot = hasDemo ? pickTopHotspot(hotspotContainer?.kills) : null;

  const openingKills = hasDemo ? numOrNull(pm?.openingDuels?.kills ?? ovStats?.opening_kills ?? ovPlayer?.tactical_metrics?.opening_kills) : null;
  const openingDeaths = hasDemo ? numOrNull(pm?.openingDuels?.deaths ?? ovStats?.opening_deaths ?? ovPlayer?.tactical_metrics?.opening_deaths) : null;
  const openingDuels = (openingKills != null && openingDeaths != null && (openingKills + openingDeaths) > 0)
    ? {
        kills: Math.round(openingKills),
        deaths: Math.round(openingDeaths),
        winPct: Math.round((openingKills / (openingKills + openingDeaths)) * 100),
      }
    : null;

  const resultLabel = isEn
    ? (result === 'W' ? 'Win' : result === 'L' ? 'Loss' : 'Draw')
    : (result === 'W' ? 'برد' : result === 'L' ? 'باخت' : 'تساوی');

  const discordLines = isEn
    ? [
        `**CS2 Coach — Match Recap | ${mapLabel}**`,
        `${resultLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode.toUpperCase()}`,
        '',
        `Scoreboard: **${kills}/${deaths}/${assists}** (K/D ${kd.toFixed(2)}) | ADR **${adr}** | HS **${hs}%** | Score **${score10.toFixed(2)}/10**`,
        `Utility: **${ef} EF** · **${ud} UD** · MVP **${mvp}**`,
      ]
    : [
        `**CS2 Coach — گزارش بازی | ${mapLabel}**`,
        `${resultLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode.toUpperCase()}`,
        '',
        `اسکوربورد: **${kills}/${deaths}/${assists}** (K/D ${kd.toFixed(2)}) | ADR **${adr}** | HS **${hs}%** | نمره **${score10.toFixed(2)}/10**`,
        `یوتیلیتی: **${ef} EF** · **${ud} UD** · MVP **${mvp}**`,
      ];

  if (sideSplits && (sideSplits.ct || sideSplits.t)) {
    const parts = [];
    if (sideSplits.ct) {
      parts.push(`CT: ${sideSplits.ct.roundsWon ?? '—'}/${sideSplits.ct.rounds}${sideSplits.ct.adr != null ? ` (ADR ${sideSplits.ct.adr})` : ''}`);
    }
    if (sideSplits.t) {
      parts.push(`T: ${sideSplits.t.roundsWon ?? '—'}/${sideSplits.t.rounds}${sideSplits.t.adr != null ? ` (ADR ${sideSplits.t.adr})` : ''}`);
    }
    discordLines.push(`${isEn ? 'Side Split' : 'عملکرد سایدها'}: ${parts.join(' | ')}`);
  }

  const extraBits = [];
  if (topWeapon) extraBits.push(`${isEn ? 'Top Weapon' : 'سلاح برتر'}: ${topWeapon.name} (${topWeapon.kills}K)`);
  if (deathHotspot) extraBits.push(`${isEn ? 'Top Death Zone' : 'بیشترین مرگ'}: ${deathHotspot.zone} (${deathHotspot.count}×)`);
  if (killHotspot) extraBits.push(`${isEn ? 'Top Kill Zone' : 'بیشترین کیل'}: ${killHotspot.zone} (${killHotspot.count}×)`);
  if (extraBits.length) discordLines.push(extraBits.join(' · '));

  if (turningPoints.length) {
    discordLines.push('', isEn ? '**Turning Points:**' : '**راندهای سرنوشت‌ساز:**');
    turningPoints.forEach((tp) => {
      const sideTag = tp.winnerSide ? ` (${tp.winnerSide})` : '';
      const zoneTag = tp.callout ? ` [${tp.callout}]` : '';
      discordLines.push(isEn
        ? `- R${tp.roundNumber}${sideTag}${zoneTag}: ${tp.reason}`
        : `- راند ${tp.roundNumber}${sideTag}${zoneTag}: ${tp.reason}`);
    });
  } else if (!hasDemo) {
    discordLines.push('', isEn ? '_Scoreboard-only recap (no demo archive linked)._' : '_خلاصه بر پایهٔ اسکوربورد (دمویی لینک نشده است)._');
  }

  return {
    matchId: String(m.id || ''),
    mapLabel,
    mode,
    source,
    result,
    resultLabel,
    team1Score: s1,
    team2Score: s2,
    date: dateIso,
    dateLabel,
    hasDemo,
    demoReliable,
    stats: { kills, deaths, assists, damage, adr, hs, ef, ud, mvp, kd, score10 },
    sideSplits,
    turningPoints,
    topWeapon,
    deathHotspot,
    killHotspot,
    openingDuels,
    discordText: discordLines.join('\n'),
  };
}

app.post('/api/personal/match-recap', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const locale = resolveRequestLocale(req, body.locale);
    const match = body.match && typeof body.match === 'object' ? body.match : null;
    if (!match || (!match.id && !match.mapName && !match.stats)) {
      throw createError(tServer(locale, 'invalidMatchId'), 400);
    }

    let primaryDoc = (body.primaryDoc && typeof body.primaryDoc === 'object' && !Array.isArray(body.primaryDoc))
      ? body.primaryDoc
      : null;
    let secondaryDoc = (body.secondaryDoc && typeof body.secondaryDoc === 'object' && !Array.isArray(body.secondaryDoc))
      ? body.secondaryDoc
      : null;
    let reportDoc = (body.reportDoc && typeof body.reportDoc === 'object' && !Array.isArray(body.reportDoc))
      ? body.reportDoc
      : null;

    if (primaryDoc && JSON.stringify(primaryDoc).length > 4_000_000) primaryDoc = null;
    if (secondaryDoc && JSON.stringify(secondaryDoc).length > 4_000_000) secondaryDoc = null;
    if (reportDoc && JSON.stringify(reportDoc).length > 2_000_000) reportDoc = null;

    const personalDriveToken = clean(body.personalDriveToken || '', 4096);
    const da = match.demoArchive && typeof match.demoArchive === 'object' ? match.demoArchive : {};
    const overviewFileId = clean(body.overviewFileId || da.overviewFileId || '', 128);
    const reportFileId = clean(body.reportFileId || da.reportFileId || '', 128);
    const deepFileId = clean(body.deepFileId || da.deepFileId || '', 128);

    if (!primaryDoc && personalDriveToken && isValidDriveFileId(overviewFileId)) {
      const reqCache = new Map();
      const [dlPrimary, dlReport, dlDeep] = await Promise.all([
        downloadPersonalDriveJsonFile(personalDriveToken, overviewFileId, reqCache).catch(() => null),
        (!reportDoc && isValidDriveFileId(reportFileId))
          ? downloadPersonalDriveJsonFile(personalDriveToken, reportFileId, reqCache).catch(() => null)
          : Promise.resolve(null),
        (!secondaryDoc && isValidDriveFileId(deepFileId))
          ? downloadPersonalDriveJsonFile(personalDriveToken, deepFileId, reqCache).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (dlPrimary) primaryDoc = dlPrimary;
      if (dlReport) reportDoc = dlReport;
      if (dlDeep) secondaryDoc = dlDeep;
    }

    const recap = buildPersonalMatchRecap({
      match,
      primaryDoc,
      secondaryDoc,
      reportDoc,
      player: auth.player || null,
      locale,
    });

    res.json({
      ok: true,
      geminiCallsUsed: 0,
      locale,
      recap,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/draft/map-advice', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const body = req.body || {};
    const mode = body.mode === 'bo3' ? 'bo3' : 'bo5';
    const rawAssign = body.teamAssignment && typeof body.teamAssignment === 'object' ? body.teamAssignment : null;
    const teamAssignment = rawAssign && Array.isArray(rawAssign.teamA) && Array.isArray(rawAssign.teamB) && (rawAssign.teamA.length || rawAssign.teamB.length)
      ? {
          teamA: rawAssign.teamA.map((id) => clean(id, 80)).filter(Boolean).slice(0, 12),
          teamB: rawAssign.teamB.map((id) => clean(id, 80)).filter(Boolean).slice(0, 12),
        }
      : null;

    const token = await getServiceAccessToken();
    const data = token ? await getAppDataFromSheets(token) : getMemoryAppData();
    if (token) setAppDataSnapshot(data);

    const analysis = computeLobbyTacticalAnalysis(data, {
      lobbyState: teamAssignment ? { teamAssignment } : (data.lobbyState || {}),
      locale,
    });

    const filterForMode = (list) => (Array.isArray(list) ? list : [])
      .filter((item) => mode !== 'bo3' || item.in_bo3_pool !== false)
      .slice(0, 3);

    const pickSide = (side) => ({
      suggested_picks: filterForMode(side?.suggested_picks),
      suggested_bans: filterForMode(side?.suggested_bans),
      unplayed_maps: (Array.isArray(side?.unplayed_maps) ? side.unplayed_maps : []).slice(0, 5),
    });

    res.json({
      ok: true,
      locale,
      mode,
      status: analysis?.status || 'insufficient_data',
      rosterSource: analysis?.roster_source || 'default',
      matchesAnalyzed: num(analysis?.matches_analyzed),
      teams: analysis?.teams || null,
      recommendations: {
        team_a: pickSide(analysis?.pick_ban_recommendations?.team_a),
        team_b: pickSide(analysis?.pick_ban_recommendations?.team_b),
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/verify', (req, res) => {
  requireAdmin(req.body?.pin, resolveRequestLocale(req));
  res.json(true);
});

app.post('/api/save', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const payload = req.body || {};
    requireAdmin(payload.pin, locale);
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
        const isMatchEdit = Boolean(item.id);
        const hasDemoJob = Boolean(item.demoJobId);
        const savedInfo = await saveMatchToSheet(token, item, null);
        await evaluateActiveGoalsForGroupMatch({
          matchId: savedInfo?.id || item.id,
          isEdit: isMatchEdit,
          hasDemoJob,
          matchInput: item,
          preparedDemo: savedInfo?.preparedDemo || null,
          locale,
        }).catch(() => {});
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
        const isMatchEdit = Boolean(item.id);
        const hasDemoJob = Boolean(item.demoJobId);
        const savedMatchId = saveMatchInMemory(item);
        let preparedDemo = null;
        if (item.demoJobId) {
          preparedDemo = await finalizeDemoJobForMatch({
            token: null,
            driveToken: null,
            matchId: savedMatchId,
            matchInput: item,
            score1: num(item.score1),
            score2: num(item.score2),
            t1: clean(item.team1Id, 80),
            t2: clean(item.team2Id, 80),
            matchDate: new Date(item.date || Date.now()).toISOString(),
          });
        }
        await evaluateActiveGoalsForGroupMatch({
          matchId: savedMatchId,
          isEdit: isMatchEdit,
          hasDemoJob,
          matchInput: item,
          preparedDemo,
          locale,
        }).catch(() => {});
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
    requireAdmin(payload.pin, resolveRequestLocale(req));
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
        memoryStore.personalSummaries = memoryStore.personalSummaries.filter(
          (ps) => String(ps.playerId) !== String(payload.id)
        );
        memoryStore.playerGoals = memoryStore.playerGoals.filter(
          (pg) => String(pg.playerId) !== String(payload.id)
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
    const locale = resolveRequestLocale(req);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    await requireAdminOrPlayer(req, body.pin, { allowPublicUser: false });
    const rawState = body.state;
    if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
      throw createError(tServer(locale, 'invalidRequest'), 400);
    }
    const token = await getServiceAccessToken();
    if (token) {
      res.json(await saveLobbyToSheet(token, rawState));
    } else {
      const activeMaps = memoryStore.maps.filter((x) => x.active !== false);
      memoryStore.lobby = lobbyAction(memoryStore.lobby, rawState, activeMaps);
      res.json(getMemoryAppData());
    }
  } catch (err) {
    next(err);
  }
});

const toolsRateBuckets = new Map();

function checkToolsRateLimit(req, ownerKey, kind = 'ocr', maxCount = 15, windowMs = 60_000) {
  const ip = resolveClientIpKey(req);
  const bucketKey = `${kind}:${ownerKey || ip}:${ip}`;
  const now = Date.now();
  pruneRateBucketMap(toolsRateBuckets, windowMs, now);
  const prev = (toolsRateBuckets.get(bucketKey) || []).filter((ts) => now - ts < windowMs);
  if (prev.length >= maxCount) {
    const err = createError(tServer(resolveRequestLocale(req), 'rateLimitTools'), 429);
    err.code = 'RATE_LIMIT_EXCEEDED';
    err.retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - (prev[0] || now))) / 1000));
    throw err;
  }
  prev.push(now);
  toolsRateBuckets.set(bucketKey, prev);
}

app.post('/api/parse-scoreboard', async (req, res, next) => {
  try {
    const payload = req.body || {};
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    checkToolsRateLimit(req, auth.ownerKey, 'ocr', 18, 60_000);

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
      throw createError(tServer(auth.locale || resolveRequestLocale(req), 'geminiKeyMissing'), 503);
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
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    checkToolsRateLimit(req, auth.ownerKey, 'demo_init', 12, 10 * 60_000);

    let activeOwnerJobs = 0;
    for (const j of demoJobs.values()) {
      if (
        !j.aborted &&
        (j.status === 'uploading' || j.status === 'queued' || j.status === 'processing') &&
        demoJobMatchesOwner(j, auth.ownerKey)
      ) {
        activeOwnerJobs += 1;
      }
    }
    if (activeOwnerJobs >= DEMO_MAX_ACTIVE_PER_OWNER) {
      throw createError('تعداد پردازش‌های فعال شما به حد مجاز رسیده است؛ ابتدا پردازش قبلی را تکمیل یا لغو کنید.', 429);
    }

    const { isCompressed, safeDemFileName, uploadFileName } = sanitizeDemoUploadName(payload.fileName);
    const fileSize = Number(payload.fileSize || 0);
    const totalChunks = Number(payload.totalChunks || 0);

    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > DEMO_MAX_BYTES) {
      throw createError(`حجم فایل دمو باید بین ۱ بایت تا ${DEMO_MAX_UPLOAD_MB} مگابایت باشد.`, 413);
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
      ownerKey: auth.ownerKey,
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
      locale: localeUrl411,
      quotaMeta: {
        uid: qKeyUrl411,
        kind: 'demoParses',
        dateUtc: urlQuotaRes.dateUtc,
        adminBypass: Boolean(urlQuotaRes.adminBypass),
        refunded: false,
      },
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

app.post('/api/demo/from-url', async (req, res, next) => {
  try {
    await cleanupExpiredDemoJobs();
    const payload = req.body || {};
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    await validateDemoDownloadUrl(payload.url, { skipDnsLookup: true });
    checkToolsRateLimit(req, auth.ownerKey, 'demo_url', 12, 10 * 60_000);

    let activeOwnerJobs = 0;
    for (const j of demoJobs.values()) {
      if (
        !j.aborted &&
        (j.status === 'uploading' || j.status === 'queued' || j.status === 'processing') &&
        demoJobMatchesOwner(j, auth.ownerKey)
      ) {
        activeOwnerJobs += 1;
      }
    }
    if (activeOwnerJobs >= DEMO_MAX_ACTIVE_PER_OWNER) {
      throw createError('تعداد پردازش‌های فعال شما به حد مجاز رسیده است؛ ابتدا پردازش قبلی را تکمیل یا لغو کنید.', 429);
    }

    const validated = await validateDemoDownloadUrl(payload.url);

    const localeUrl411 = resolveRequestLocale(req);
    const qKeyUrl411 = resolveUserQuotaKey(auth);
    const urlQuotaRes = checkAndConsumeUserQuota({
      uid: qKeyUrl411,
      kind: 'demoParses',
      isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
      locale: localeUrl411,
    });

    const jobId = uid();
    const dir = path.join(DEMO_TEMP_ROOT, jobId);
    const uploadPath = path.join(dir, validated.uploadFileName);
    const demPath = path.join(dir, validated.safeDemFileName);
    const outDir = path.join(dir, 'out');
    try {
      await fs.promises.mkdir(outDir, { recursive: true });
    } catch (mkErr) {
      if (!urlQuotaRes.adminBypass) {
        refundUserQuota({ uid: qKeyUrl411, kind: 'demoParses', dateUtc: urlQuotaRes.dateUtc });
      }
      throw mkErr;
    }

    const now = Date.now();
    const job = {
      id: jobId,
      ownerKey: auth.ownerKey,
      dir,
      uploadPath,
      demPath,
      outDir,
      isCompressed: validated.isCompressed,
      sourceFileName: validated.uploadFileName,
      fileSize: 0,
      totalChunks: 1,
      receivedChunks: 0,
      receivedBytes: 0,
      status: 'processing',
      aborted: false,
      downloadAbortController: null,
      childProcess: null,
      chunkLock: Promise.resolve(),
      preview: null,
      error: '',
      progress: {
        stage: 'uploading',
        stagePct: 0,
        overallPct: 0,
        detail: 'در حال آماده‌سازی دانلود مستقیم دمو از سرور استیم...',
        stages: { uploading: 0 },
      },
      createdAt: now,
      updatedAt: now,
    };
    demoJobs.set(jobId, job);
    await persistDemoJobMeta(job);

    void downloadAndProcessDemoFromUrl(job, validated.url);

    res.json({
      ok: true,
      jobId: job.id,
      status: job.status,
      isCompressed: job.isCompressed,
      sourceFileName: job.sourceFileName,
      progress: job.progress,
      quota: urlQuotaRes.snapshot,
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
      const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
      const jobId = validateDemoJobId(req.headers['x-demo-job-id']);
      const chunkIndex = Number(req.headers['x-chunk-index']);
      const job = await getOrRestoreDemoJob(jobId);
      if (!job) {
        throw createError('نشست آپلود دمو یافت نشد یا منقضی شده است.', 404);
      }
      assertDemoJobAccess(job, auth);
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
        if (chunkIndex === 0) {
          const hdrCheck = inspectDemoMagicHeader(req.body, job.isCompressed, resolveRequestLocale(req));
          if (!hdrCheck.ok) {
            job.aborted = true;
            demoJobs.delete(job.id);
            if (job.dir) {
              await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
            }
            const hdrErr = createError(hdrCheck.error, 422);
            hdrErr.code = hdrCheck.code;
            throw hdrErr;
          }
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
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    const jobId = validateDemoJobId(payload.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status === 'uploading') {
      checkToolsRateLimit(req, auth.ownerKey, 'demo_extract', 12, 10 * 60_000);
      if (job.receivedChunks !== job.totalChunks) {
        throw createError('آپلود فایل دمو هنوز کامل نشده است.', 400);
      }
      const locale411 = resolveRequestLocale(req);
      // Verify real magic header BEFORE consuming daily demo quota or queuing CPU work
      try {
        await validateDemoFileHeaderOnDisk(job.uploadPath, job.isCompressed, locale411);
      } catch (hdrErr) {
        await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
        job.status = 'error';
        job.error = clean(hdrErr?.message || 'هدر فایل دمو نامعتبر است.', 300);
        updateJobProgress(job, { stage: 'error', stagePct: 0, detail: job.error });
        await persistDemoJobMeta(job).catch(() => {});
        throw hdrErr;
      }
      const qKey411 = resolveUserQuotaKey(auth);
      const quotaRes = checkAndConsumeUserQuota({
        uid: qKey411,
        kind: 'demoParses',
        isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
        locale: locale411,
      });
      job.locale = locale411;
      job.quotaMeta = {
        uid: qKey411,
        kind: 'demoParses',
        dateUtc: quotaRes.dateUtc,
        adminBypass: Boolean(quotaRes.adminBypass),
        refunded: false,
      };
      let queueInfo;
      try {
        queueInfo = enqueueDemoProcessingJob(job, { locale: locale411 });
      } catch (queueErr) {
        refundDemoJobQuotaOnce(job);
        throw queueErr;
      }
      await persistDemoJobMeta(job);
      return res.json({
        ok: true,
        jobId: job.id,
        status: job.status,
        isCompressed: job.isCompressed,
        progress: job.progress,
        queue: queueInfo.queue,
        queuePosition: queueInfo.queuePosition,
        preview: null,
        error: '',
        quota: quotaRes.snapshot,
      });
    }

    res.json({
      ok: true,
      jobId: job.id,
      status: job.status,
      isCompressed: job.isCompressed,
      progress: job.progress,
      preview: job.status === 'ready' ? job.preview : null,
      error: job.status === 'error' ? job.error : '',
      quota: getUserQuotaSnapshot({
        uid: resolveUserQuotaKey(auth),
        isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
      }),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/status/:jobId', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    const jobId = validateDemoJobId(req.params.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status === 'processing' || job.status === 'ready') {
      job.updatedAt = Date.now();
    }
    res.json({
      ok: true,
      jobId: job.id,
      status: job.status,
      isCompressed: job.isCompressed,
      sourceFileName: job.sourceFileName || '',
      fileSize: Number(job.fileSize || 0),
      progress: job.progress,
      queuePosition: job.status === 'queued' ? (job.queuePosition || 0) : 0,
      queue: getDemoQueueStats(),
      preview: job.status === 'ready' ? job.preview : null,
      error: job.status === 'error' ? job.error : '',
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/files/:jobId', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    const jobId = validateDemoJobId(req.params.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status !== 'ready') {
      throw createError('فایل‌های خروجی این دمو هنوز آماده نشده‌اند.', 400);
    }

    const primaryPath = job.overviewPath || job.matchPath || '';
    const secondaryPath = job.deepPath || job.rawPath || '';
    const reportPath = job.reportPath || '';
    if (
      !primaryPath ||
      !secondaryPath ||
      !reportPath ||
      !isPathInsideDir(primaryPath, job.dir) ||
      !isPathInsideDir(secondaryPath, job.dir) ||
      !isPathInsideDir(reportPath, job.dir)
    ) {
      throw createError('مسیر فایل‌های خروجی دمو معتبر نیست.', 500);
    }

    const [stPrimary, stSecondary, stReport] = await Promise.all([
      fs.promises.stat(primaryPath).catch(() => null),
      fs.promises.stat(secondaryPath).catch(() => null),
      fs.promises.stat(reportPath).catch(() => null),
    ]);
    if (!stPrimary || !stSecondary || !stReport) {
      throw createError('یکی از فایل‌های خروجی دمو روی سرور یافت نشد.', 404);
    }

    const primaryFileName = path.basename(primaryPath);
    const secondaryFileName = path.basename(secondaryPath);
    const reportFileName = path.basename(reportPath);

    res.json({
      ok: true,
      jobId: job.id,
      defaultFolderName: job.defaultFolderName || job.preview?.defaultFolderName || 'CS2 Match',
      contractFormat: primaryFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
      files: [
        { kind: 'primary', fileName: primaryFileName, sizeBytes: stPrimary.size },
        { kind: 'secondary', fileName: secondaryFileName, sizeBytes: stSecondary.size },
        { kind: 'report', fileName: reportFileName, sizeBytes: stReport.size },
      ],
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/files/:jobId/:kind', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    const jobId = validateDemoJobId(req.params.jobId);
    const kind = String(req.params.kind || '').trim();
    if (!['primary', 'secondary', 'report'].includes(kind)) {
      throw createError('نوع فایل درخواستی معتبر نیست.', 400);
    }
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status !== 'ready') {
      throw createError('فایل‌های خروجی این دمو هنوز آماده نشده‌اند.', 400);
    }

    const targetPath = kind === 'primary'
      ? (job.overviewPath || job.matchPath || '')
      : kind === 'secondary'
        ? (job.deepPath || job.rawPath || '')
        : (job.reportPath || '');

    const resolvedPath = path.resolve(targetPath);
    if (!targetPath || !isPathInsideDir(targetPath, job.dir)) {
      throw createError('فایل خروجی مورد نظر یافت نشد.', 404);
    }

    const stat = await fs.promises.stat(resolvedPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      throw createError('فایل خروجی مورد نظر روی سرور یافت نشد.', 404);
    }

    job.updatedAt = Date.now();
    const totalSize = stat.size;
    const fileName = path.basename(resolvedPath);

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Total-Size', String(totalSize));
    res.setHeader('X-File-Name', encodeURIComponent(fileName));

    const hasChunkQuery = req.query.offset !== undefined || req.query.length !== undefined;
    if (hasChunkQuery) {
      const offset = Number(req.query.offset ?? 0);
      const maxChunk = Math.max(DEMO_CHUNK_BYTES, 8 * 1024 * 1024);
      const rawLength = req.query.length !== undefined ? Number(req.query.length) : DEMO_CHUNK_BYTES;
      if (!Number.isInteger(offset) || offset < 0) {
        throw createError('مقدار offset نامعتبر است.', 400);
      }
      if (!Number.isInteger(rawLength) || rawLength <= 0) {
        throw createError('مقدار length نامعتبر است.', 400);
      }
      if (totalSize === 0) {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', '0');
        res.setHeader('X-Chunk-Start', '0');
        res.setHeader('X-Chunk-End', '0');
        return res.status(200).end();
      }
      if (offset >= totalSize) {
        throw createError('مقدار offset خارج از محدوده فایل است.', 416);
      }
      const chunkLen = Math.min(rawLength, maxChunk, totalSize - offset);
      const end = offset + chunkLen - 1;
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(chunkLen));
      res.setHeader('X-Chunk-Start', String(offset));
      res.setHeader('X-Chunk-End', String(end));
      const sliceStream = fs.createReadStream(resolvedPath, { start: offset, end });
      sliceStream.on('error', (streamErr) => {
        console.error('[DemoDownload] Chunk stream error:', streamErr?.message || streamErr);
        if (!res.headersSent) {
          res.status(500).json({ error: 'خطا در خواندن بخش فایل از سرور.' });
        } else if (!res.writableEnded) {
          res.destroy(streamErr);
        }
      });
      res.on('close', () => {
        if (!res.writableEnded && !sliceStream.destroyed) sliceStream.destroy();
      });
      return sliceStream.pipe(res);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Accel-Buffering', 'no');

    const acceptEnc = String(req.headers['accept-encoding'] || '');
    const useGzip = totalSize > 64 * 1024 && /\bgzip\b/i.test(acceptEnc);
    const fileStream = fs.createReadStream(resolvedPath);
    fileStream.on('error', (streamErr) => {
      console.error('[DemoDownload] File stream error:', streamErr?.message || streamErr);
      if (!res.headersSent) {
        res.status(500).json({ error: 'خطا در خواندن فایل از سرور.' });
      } else if (!res.writableEnded) {
        res.destroy(streamErr);
      }
    });

    if (useGzip) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      const gzipStream = zlib.createGzip({ level: 6 });
      gzipStream.on('error', (gzErr) => {
        console.error('[DemoDownload] Gzip error:', gzErr?.message || gzErr);
        if (!res.writableEnded) res.destroy(gzErr);
      });
      res.on('close', () => {
        if (!res.writableEnded) {
          if (!fileStream.destroyed) fileStream.destroy();
          if (!gzipStream.destroyed) gzipStream.destroy();
        }
      });
      return fileStream.pipe(gzipStream).pipe(res);
    }

    res.setHeader('Content-Length', String(totalSize));
    res.on('close', () => {
      if (!res.writableEnded && !fileStream.destroyed) fileStream.destroy();
    });
    return fileStream.pipe(res);
  } catch (err) {
    next(err);
  }
});

async function streamLocalFileToDrive(driveToken, { filePath, fileName, parentId, onBytes = null }) {
  const CHUNK_SIZE = 8 * 1024 * 1024; // Exact multiple of 256 KiB required by Google Drive resumable API
  const stat = await fs.promises.stat(filePath);
  const totalSize = stat.size;
  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId],
    mimeType: 'application/json',
  });

  const parseDriveErr = async (res, fallbackPrefix) => {
    const errText = await res.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(res.status);
    const e = createError(`${fallbackPrefix} ${fileName}: ${msg}`, res.status);
    if (res.status === 401) e.code = 'DRIVE_TOKEN_EXPIRED';
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    return e;
  };

  if (totalSize < 2 * 1024 * 1024) {
    const bytes = await fs.promises.readFile(filePath);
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
          Authorization: `Bearer ${driveToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    if (!res.ok) throw await parseDriveErr(res, 'خطا در آپلود فایل');
    if (onBytes) onBytes(totalSize);
    return res.json();
  }

  // Initiate Google Drive resumable upload session
  let uploadUrl = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const initRes = await fetch(
      `${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id,name,webViewLink&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driveToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': 'application/json',
          'X-Upload-Content-Length': String(totalSize),
        },
        body: metadata,
      }
    );
    if (!initRes.ok) {
      const err = await parseDriveErr(initRes, 'خطا در شروع آپلود فایل');
      if (attempt === 1 && initRes.status >= 500) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw err;
    }
    uploadUrl = initRes.headers.get('location') || '';
    break;
  }
  if (!uploadUrl) {
    throw createError(`آدرس آپلود گوگل درایو برای ${fileName} دریافت نشد.`, 500);
  }

  // Upload in exact 8 MB Buffer chunks with Content-Range (avoids duplex:'half' / Readable.toWeb issues)
  const fh = await fs.promises.open(filePath, 'r');
  try {
    let offset = 0;
    const chunkBuf = Buffer.allocUnsafe(CHUNK_SIZE);
    while (offset < totalSize) {
      const len = Math.min(CHUNK_SIZE, totalSize - offset);
      const { bytesRead } = await fh.read(chunkBuf, 0, len, offset);
      if (bytesRead <= 0) {
        throw createError(`خواندن فایل ${fileName} از دیسک سرور ناقص ماند.`, 500);
      }
      const slice = bytesRead === chunkBuf.length ? chunkBuf : chunkBuf.subarray(0, bytesRead);
      const end = offset + bytesRead - 1;
      const contentRange = `bytes ${offset}-${end}/${totalSize}`;

      let chunkDone = false;
      for (let attempt = 1; attempt <= 3; attempt++) {
        let putRes;
        try {
          putRes = await fetch(uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': String(bytesRead),
              'Content-Range': contentRange,
            },
            body: slice,
          });
        } catch (netErr) {
          if (attempt === 3) {
            throw createError(`خطای شبکه در انتقال مستقیم ${fileName} به گوگل درایو: ${netErr?.message || netErr}`, 502);
          }
          await new Promise((r) => setTimeout(r, 450 * attempt));
          continue;
        }

        if (putRes.status === 200 || putRes.status === 201) {
          const json = await putRes.json();
          if (onBytes) onBytes(totalSize);
          return json;
        }
        if (putRes.status === 308) {
          const rangeHeader = String(putRes.headers.get('range') || '');
          const m = rangeHeader.match(/bytes=0-(\d+)/i);
          offset = m ? Number(m[1]) + 1 : end + 1;
          if (onBytes) onBytes(Math.min(offset, totalSize));
          chunkDone = true;
          break;
        }
        const err = await parseDriveErr(putRes, 'خطا در ذخیره فایل');
        if (attempt < 3 && (putRes.status >= 500 || putRes.status === 429)) {
          await new Promise((r) => setTimeout(r, 500 * attempt));
          continue;
        }
        throw err;
      }
      if (!chunkDone) {
        throw createError(`آپلود قطعه‌ای فایل ${fileName} در گوگل درایو متوقف شد.`, 502);
      }
    }
  } finally {
    await fh.close().catch(() => {});
  }
  throw createError(`انتقال مستقیم فایل ${fileName} به گوگل درایو ناقص ماند.`, 502);
}

app.post('/api/demo/upload-to-drive', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    const driveToken = String(req.headers['x-drive-access-token'] || '').trim();
    if (!driveToken || !/^\S{20,4096}$/.test(driveToken)) {
      const err = createError('توکن دسترسی گوگل درایو نامعتبر یا ارسال نشده است.', 401);
      err.code = 'DRIVE_TOKEN_EXPIRED';
      throw err;
    }

    const jobId = validateDemoJobId(req.body?.jobId);
    const folderId = String(req.body?.folderId || '').trim();
    const folderName = String(req.body?.folderName || '').trim();
    if (!folderId || !/^[A-Za-z0-9_-]{10,160}$/.test(folderId)) {
      throw createError('شناسهٔ پوشهٔ مقصد در گوگل درایو معتبر نیست.', 400);
    }

    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status !== 'ready') {
      throw createError('فایل‌های خروجی این دمو هنوز آماده نشده‌اند.', 400);
    }

    const primaryPath = job.overviewPath || job.matchPath || '';
    const secondaryPath = job.deepPath || job.rawPath || '';
    const reportPath = job.reportPath || '';
    if (
      !primaryPath ||
      !secondaryPath ||
      !reportPath ||
      !isPathInsideDir(primaryPath, job.dir) ||
      !isPathInsideDir(secondaryPath, job.dir) ||
      !isPathInsideDir(reportPath, job.dir)
    ) {
      throw createError('مسیر فایل‌های خروجی دمو معتبر نیست.', 500);
    }

    const [stPrimary, stSecondary, stReport] = await Promise.all([
      fs.promises.stat(primaryPath).catch(() => null),
      fs.promises.stat(secondaryPath).catch(() => null),
      fs.promises.stat(reportPath).catch(() => null),
    ]);
    if (!stPrimary?.isFile() || !stSecondary?.isFile() || !stReport?.isFile()) {
      throw createError('یکی از فایل‌های خروجی دمو روی سرور یافت نشد.', 404);
    }

    job.updatedAt = Date.now();
    const primaryFileName = path.basename(primaryPath);
    const secondaryFileName = path.basename(secondaryPath);
    const reportFileName = path.basename(reportPath);
    const totalBytes = Math.max(1, stPrimary.size + stSecondary.size + stReport.size);
    const progressByFile = { primary: 0, secondary: 0, report: 0 };

    // Stream NDJSON progress events so the client sees live server->Drive transfer
    // and proxy idle timeouts never interrupt large demo uploads.
    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const writeEvent = (obj) => {
      if (!res.writableEnded) res.write(`${JSON.stringify(obj)}\n`);
    };

    const startedAt = Date.now();
    const emitTransferProgress = () => {
      const done = progressByFile.primary + progressByFile.secondary + progressByFile.report;
      const pct = Math.min(96, Math.max(18, 18 + Math.round((done / totalBytes) * 78)));
      writeEvent({
        type: 'progress',
        pct,
        uploadedBytes: done,
        totalBytes,
        detail: `انتقال مستقیم سرور به گوگل درایو (بدون مصرف نت شما): ${(done / 1048576).toFixed(1)} از ${(totalBytes / 1048576).toFixed(1)} MB`,
      });
    };

    writeEvent({
      type: 'progress',
      pct: 18,
      uploadedBytes: 0,
      totalBytes,
      detail: `شروع انتقال مستقیم ۳ فایل دمو (${(totalBytes / 1048576).toFixed(1)} MB) از سرور به گوگل درایو...`,
    });

    try {
      const [uploadedPrimary, uploadedSecondary, uploadedReport] = await Promise.all([
        streamLocalFileToDrive(driveToken, {
          filePath: primaryPath,
          fileName: primaryFileName,
          parentId: folderId,
          onBytes: (b) => { progressByFile.primary = b; emitTransferProgress(); },
        }),
        streamLocalFileToDrive(driveToken, {
          filePath: secondaryPath,
          fileName: secondaryFileName,
          parentId: folderId,
          onBytes: (b) => { progressByFile.secondary = b; emitTransferProgress(); },
        }),
        streamLocalFileToDrive(driveToken, {
          filePath: reportPath,
          fileName: reportFileName,
          parentId: folderId,
          onBytes: (b) => { progressByFile.report = b; emitTransferProgress(); },
        }),
      ]);

      writeEvent({
        type: 'done',
        ok: true,
        folderId,
        folderName: folderName || job.defaultFolderName || job.preview?.defaultFolderName || 'CS2 Match',
        overviewFileId: uploadedPrimary.id || '',
        overviewFileName: uploadedPrimary.name || primaryFileName,
        deepFileId: uploadedSecondary.id || '',
        deepFileName: uploadedSecondary.name || secondaryFileName,
        reportFileId: uploadedReport.id || '',
        contractFormat: primaryFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
        totalBytes,
        elapsedMs: Date.now() - startedAt,
      });
      res.end();
    } catch (uploadErr) {
      console.error('[DirectDriveUpload] Failed:', uploadErr?.status || uploadErr?.statusCode || 500, uploadErr?.code || '', uploadErr?.message || uploadErr);
      writeEvent({
        type: 'error',
        status: Number(uploadErr?.status || uploadErr?.statusCode || 502),
        code: uploadErr?.code || '',
        error: uploadErr?.message || 'انتقال مستقیم فایل‌های دمو به گوگل درایو ناموفق بود.',
      });
      res.end();
    }
  } catch (err) {
    next(err);
  }
});

function buildInstantDemoCoachReport({
  primaryDoc = null,
  secondaryDoc = null,
  reportDoc = null,
  match = null,
  player = null,
  calibration = null,
  steamId = '',
  steamPlayerName = '',
  goalEvaluation = null,
  locale = 'fa',
} = {}) {
  const loc = normalizeServerLocale(locale);
  const isEn = loc === 'en';
  const m = match && typeof match === 'object' ? match : {};
  const stats = m.stats && typeof m.stats === 'object' ? m.stats : {};
  const cleanSid = clean(steamId || m.steamId || player?.steamId64 || '', 40);
  const cleanSteamName = clean(steamPlayerName || m.steamPlayerName || player?.name || '', 60);

  let insights = null;
  let pm = null;
  if (primaryDoc && typeof primaryDoc === 'object') {
    try {
      const targetQuery = cleanSid || cleanSteamName || '';
      insights = computeDossierCoachingInsights(primaryDoc, [player].filter(Boolean), [], targetQuery, secondaryDoc, reportDoc, loc);
      pm = resolvePersonalMetricsFromInsights(
        insights,
        primaryDoc,
        { ...(player || {}), steamId: cleanSid, steamPlayerName: cleanSteamName },
        { ...m, steamId: cleanSid, steamPlayerName: cleanSteamName, stats },
        reportDoc
      );
    } catch {
      insights = null;
      pm = null;
    }
  }

  const ovPlayer = primaryDoc && Array.isArray(primaryDoc.players)
    ? primaryDoc.players.find((p) => {
        if (pm && String(p.player_id) === String(pm.player_id)) return true;
        if (cleanSid && (String(p.steamid || '').trim() === cleanSid || String(p.player_id || '').replace(/^steam:/, '') === cleanSid)) return true;
        return cleanSteamName && String(p.display_name || '').toLowerCase() === cleanSteamName.toLowerCase();
      }) || null
    : null;
  const ovStats = ovPlayer?.stats || ovPlayer?.aggregates || null;
  const ovHsPct = ovStats?.hs_percent != null
    ? Number(ovStats.hs_percent)
    : (num(ovStats?.kills) > 0 && ovStats?.headshot_kills != null
        ? Math.round((num(ovStats.headshot_kills) / num(ovStats.kills)) * 100)
        : 0);

  const kills = stats.kills != null ? num(stats.kills) : num(pm?.agg?.kills ?? ovStats?.kills);
  const deaths = stats.deaths != null ? num(stats.deaths) : num(pm?.agg?.deaths ?? ovStats?.deaths);
  const assists = stats.assists != null ? num(stats.assists) : num(pm?.agg?.assists ?? ovStats?.assists);
  const adr = Math.round((stats.adr != null ? num(stats.adr) : num(pm?.agg?.adr ?? ovStats?.adr)) * 10) / 10;
  const hsPct = Math.round(stats.hs != null ? num(stats.hs) : num(pm?.agg?.hs_percent ?? ovHsPct));
  const utilityDamage = Math.round(stats.ud != null ? num(stats.ud) : num(pm?.agg?.utility_damage ?? ovStats?.utility_damage));
  const enemiesFlashed = Math.round(stats.ef != null ? num(stats.ef) : num(pm?.flashAudit?.enemyBlinds ?? ovStats?.enemy_blinds ?? ovStats?.enemies_flashed));
  const mvps = Math.round(stats.mvp != null ? num(stats.mvp) : num(pm?.agg?.mvps ?? ovStats?.mvps));
  const kd = Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;

  const s1 = Math.max(0, Math.round(num(m.team1Score)));
  const s2 = Math.max(0, Math.round(num(m.team2Score)));
  const resultCode = String(m.result || (s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T')).toUpperCase();
  const mapLabel = clean(m.mapName || insights?.map_name || primaryDoc?.match?.map_name || 'Mirage', 40).replace(/^de_/, '');

  const kastRaw = pm?.agg?.kast_pct ?? ovStats?.kast_pct ?? ovPlayer?.tactical_metrics?.kast_pct ?? null;
  const kastPct = kastRaw != null && Number.isFinite(Number(kastRaw)) ? Math.round(Number(kastRaw) * 10) / 10 : null;
  const openingKills = pm?.openingDuels?.kills ?? ovStats?.opening_kills ?? ovPlayer?.tactical_metrics?.opening_kills ?? null;
  const openingDeaths = pm?.openingDuels?.deaths ?? ovStats?.opening_deaths ?? ovPlayer?.tactical_metrics?.opening_deaths ?? null;
  const openingWinPct = (openingKills != null && openingDeaths != null && (openingKills + openingDeaths) > 0)
    ? Math.round((openingKills / (openingKills + openingDeaths)) * 100)
    : null;
  const clutchesWon = pm?.agg?.clutches_won ?? ovPlayer?.tactical_metrics?.clutches?.wins ?? ovPlayer?.tactical_metrics?.clutches_won ?? null;
  const clutchesFaced = ovPlayer?.tactical_metrics?.clutches?.attempts ?? ovPlayer?.tactical_metrics?.clutches_faced ?? null;
  const earlyDeathsUnder20s = ovPlayer?.tactical_metrics?.early_deaths_under_20s ?? null;
  const untradedDeathPct = pm?.trades?.untradedDeathPct ?? null;

  const ctRaw = pm?.ct || null;
  const tRaw = pm?.t || null;
  const ctSplit = ctRaw && Number(ctRaw.rounds) > 0
    ? { rounds: Number(ctRaw.rounds), wins: ctRaw.roundsWon ?? null, adr: ctRaw.adr ?? null, kd: ctRaw.kd ?? null, winPct: (ctRaw.roundsWon != null && ctRaw.rounds > 0) ? Math.round((ctRaw.roundsWon / ctRaw.rounds) * 100) : null }
    : null;
  const tSplit = tRaw && Number(tRaw.rounds) > 0
    ? { rounds: Number(tRaw.rounds), wins: tRaw.roundsWon ?? null, adr: tRaw.adr ?? null, kd: tRaw.kd ?? null, winPct: (tRaw.roundsWon != null && tRaw.rounds > 0) ? Math.round((tRaw.roundsWon / tRaw.rounds) * 100) : null }
    : null;

  const topWeaponObj = Array.isArray(pm?.aimAndWeapons?.topKillWeapons) && pm.aimAndWeapons.topKillWeapons[0]
    ? pm.aimAndWeapons.topKillWeapons[0]
    : null;
  const deathHotspotArr = Array.isArray(ovPlayer?.tactical_metrics?.radar_hotspots?.deaths)
    ? ovPlayer.tactical_metrics.radar_hotspots.deaths
    : [];
  const topDeathZone = deathHotspotArr.length
    ? [...deathHotspotArr].sort((a, b) => num(b.count) - num(a.count))[0]
    : null;
  const turningPointsRaw = Array.isArray(primaryDoc?.tactical_metrics?.turning_points) && primaryDoc.tactical_metrics.turning_points.length
    ? primaryDoc.tactical_metrics.turning_points
    : (Array.isArray(primaryDoc?.turning_points) && primaryDoc.turning_points.length
        ? primaryDoc.turning_points
        : (Array.isArray(insights?.turning_points) ? insights.turning_points : []));
  const turningPoints = turningPointsRaw.slice(0, 2).map((tp) => ({
    round: Number(tp.round_number || tp.roundNumber || 0),
    reasons: Array.isArray(tp.reasons) ? tp.reasons.slice(0, 2) : (tp.reason ? [clean(tp.reason, 120)] : []),
    deltaScore: tp.score_after && tp.score_before
      ? `${tp.score_before}->${tp.score_after}`
      : (tp.winner_side ? `${tp.winner_side}${tp.reason ? ` · ${clean(tp.reason, 60)}` : ''}` : clean(tp.reason || '', 80)),
  }));

  const safeCalib = calibration ? (sanitizePlayerCalibrationContext(calibration) || calibration) : null;
  const bench = computeRankBenchmarkComparison({
    calibration: safeCalib,
    personalMatches: [{ ...m, mapName: mapLabel, stats: { kills, deaths, assists, adr, hs: hsPct, ud: utilityDamage, ef: enemiesFlashed, mvp: mvps } }],
    statsSummary: { games: 1, adrAvg: adr, kd, hsPct, udPerGame: utilityDamage },
    locale: loc,
  });
  const rankKeys = new Set(['adr', 'kd_ratio', 'headshot_pct', 'utility_dmg_per_game']);
  const rankMetrics = (bench?.metrics || [])
    .filter((item) => rankKeys.has(item.key) && item.status !== 'insufficient_data')
    .map((item) => ({
      key: item.key,
      playerValue: item.playerValue,
      currentTierTarget: item.currentTierTarget,
      nextTierTarget: item.nextTierTarget,
      deltaCurrent: item.deltaCurrent,
      deltaNext: item.deltaNext,
      status: item.status,
      unit: item.unit,
    }));

  const strengths = [];
  const fixes = [];

  const adrBench = rankMetrics.find((x) => x.key === 'adr');
  const kdBench = rankMetrics.find((x) => x.key === 'kd_ratio');
  const udBench = rankMetrics.find((x) => x.key === 'utility_dmg_per_game');

  if (adrBench && (adrBench.status === 'above_next_tier' || adrBench.status === 'above_tier')) {
    strengths.push(isEn
      ? `Strong damage output (${adr} ADR, above your ${bench.currentTierLabel} target of ${adrBench.currentTierTarget}).`
      : `تأثیرگذاری بالای دمیج (${adr} ADR؛ بالاتر از معیار ${bench.currentTierLabel} یعنی ${adrBench.currentTierTarget}).`);
  } else if (adrBench && adrBench.status === 'below_tier') {
    fixes.push(isEn
      ? `Raise fight involvement: ${adr} ADR trailed your ${bench.currentTierLabel} target (${adrBench.currentTierTarget}) by ${Math.abs(adrBench.deltaCurrent)}.`
      : `درگیری و دمیج بیشتری بگیرید: ADR شما (${adr}) به اندازهٔ ${Math.abs(adrBench.deltaCurrent)} پایین‌تر از معیار ${bench.currentTierLabel} (${adrBench.currentTierTarget}) بود.`);
  }

  if (kdBench && (kdBench.status === 'above_next_tier' || kdBench.status === 'above_tier')) {
    strengths.push(isEn
      ? `Positive duel conversion (${kills}/${deaths}, ${kd.toFixed(2)} K/D).`
      : `تبادل دوئل مثبت در طول مسابقه (${kills}/${deaths} با K/D برابر ${kd.toFixed(2)}).`);
  } else if (kdBench && kdBench.status === 'below_tier' && deaths > kills) {
    fixes.push(isEn
      ? `Cut isolated deaths (${kills}/${deaths}, ${kd.toFixed(2)} K/D vs ${kdBench.currentTierTarget} rank target).`
      : `کاهش مرگ‌های بدون جبران: نسبت ${kd.toFixed(2)} K/D (${kills}/${deaths}) پایین‌تر از هدف رنک (${kdBench.currentTierTarget}) بود.`);
  }

  if (kastPct !== null && kastPct >= 74) {
    strengths.push(isEn
      ? `Consistent round impact with ${kastPct}% KAST.`
      : `پایداری بالا در راندها با ثبت ${kastPct}% KAST.`);
  }
  if (openingKills !== null && openingDeaths !== null && openingKills >= 3 && (openingWinPct === null || openingWinPct >= 55)) {
    strengths.push(isEn
      ? `Impactful entry duels (${openingKills} opening kills${openingWinPct !== null ? `, ${openingWinPct}% win rate` : ''}).`
      : `شروع تهاجمی و موفق راندها (${openingKills} اوپنینگ کیل${openingWinPct !== null ? ` با نرخ برد ${openingWinPct}%` : ''}).`);
  }

  if (earlyDeathsUnder20s !== null && earlyDeathsUnder20s >= 2) {
    fixes.push(isEn
      ? `Avoid predictable early peeks: ${earlyDeathsUnder20s} deaths happened in the first 20s of rounds.`
      : `جلوگیری از پیک‌های تکراری اول راند: ${earlyDeathsUnder20s} مرگ در ۲۰ ثانیهٔ نخست راند ثبت شد.`);
  }
  if (topDeathZone && num(topDeathZone.count) >= 2 && (topDeathZone.area_callout || topDeathZone.zone)) {
    const zName = String(topDeathZone.area_callout || topDeathZone.zone);
    fixes.push(isEn
      ? `Review positioning at ${zName}: ${topDeathZone.count} deaths clustered in this zone (check 2D Radar below).`
      : `بازبینی پوزیشن در ${zName}: ${topDeathZone.count} مرگ شما در این زون تکرار شده است (روی رادار زیر کلیک کنید).`);
  }
  if (udBench && udBench.status === 'below_tier') {
    fixes.push(isEn
      ? `Boost utility impact: ${utilityDamage} UD vs ${udBench.currentTierTarget} expected at your rank.`
      : `استفادهٔ هدفمندتر از نارنجک و مولوتوف: دمیج یوتیلیتی ${utilityDamage} پایین‌تر از معیار رنک (${udBench.currentTierTarget}) بود.`);
  } else if (untradedDeathPct !== null && untradedDeathPct >= 58) {
    fixes.push(isEn
      ? `Play closer to teammates for refrags (${untradedDeathPct}% of deaths went untraded).`
      : `هماهنگی نزدیک‌تر با هم‌تیمی برای ترید کیل (${untradedDeathPct}% از مرگ‌ها بدون ترید ماند).`);
  }
  if (ctSplit && tSplit && Math.abs(ctSplit.adr - tSplit.adr) >= 22) {
    const weakerSide = ctSplit.adr < tSplit.adr ? 'CT' : 'T';
    const weakAdr = weakerSide === 'CT' ? ctSplit.adr : tSplit.adr;
    const strongAdr = weakerSide === 'CT' ? tSplit.adr : ctSplit.adr;
    fixes.push(isEn
      ? `Balance ${weakerSide}-side impact (${weakAdr} ADR vs ${strongAdr} on ${weakerSide === 'CT' ? 'T' : 'CT'}).`
      : `تقویت عملکرد در سمت ${weakerSide} (${weakAdr} ADR در برابر ${strongAdr} در سمت مقابل).`);
  }

  if (!strengths.length) {
    strengths.push(isEn
      ? `Match telemetry (${kills}/${deaths}/${assists}, ${adr} ADR) archived cleanly to Google Drive.`
      : `آمار کامل مسابقه (${kills}/${deaths}/${assists} و ${adr} ADR) با موفقیت در گوگل درایو ثبت شد.`);
  }
  if (!fixes.length) {
    fixes.push(isEn
      ? `Focus on raising consistency toward ${bench?.nextTierLabel || 'next tier'} targets across your next 3 matches.`
      : `تمرکز روی تثبیت آمار در سطح ${bench?.nextTierLabel || 'رنک بالاتر'} در ۳ بازی آینده.`);
  }

  let suggestedGoal = null;
  if (earlyDeathsUnder20s !== null && earlyDeathsUnder20s >= 2) {
    suggestedGoal = {
      metricKey: 'deaths',
      targetValue: Math.max(8, deaths - 2),
      text: isEn
        ? `Cut early peeks on ${mapLabel} and finish under ${Math.max(8, deaths - 2)} deaths`
        : `حذف پیک‌های ۲۰ ثانیهٔ اول در ${mapLabel} و پایان بازی با کمتر از ${Math.max(8, deaths - 2)} مرگ`,
    };
  } else if (udBench && udBench.status === 'below_tier') {
    suggestedGoal = {
      metricKey: 'ud',
      targetValue: Math.round(udBench.currentTierTarget),
      text: isEn
        ? `Hit at least ${Math.round(udBench.currentTierTarget)} Utility Damage in next match`
        : `رسیدن به حداقل ${Math.round(udBench.currentTierTarget)} دمیج یوتیلیتی در بازی بعدی`,
    };
  } else if (adrBench && adrBench.status === 'below_tier') {
    suggestedGoal = {
      metricKey: 'adr',
      targetValue: Math.round(adrBench.currentTierTarget),
      text: isEn
        ? `Reach ${Math.round(adrBench.currentTierTarget)}+ ADR on ${mapLabel} / next match`
        : `ثبت حداقل ${Math.round(adrBench.currentTierTarget)} ADR در بازی بعدی`,
    };
  } else {
    const nextAdr = Math.max(Math.round(adr + 5), Math.round(adrBench?.nextTierTarget || 85));
    suggestedGoal = {
      metricKey: 'adr',
      targetValue: nextAdr,
      text: isEn
        ? `Push pace toward ${nextAdr} ADR for ${bench?.nextTierLabel || 'higher rank'}`
        : `هدف‌گذاری ${nextAdr} ADR برای نزدیک‌شدن به سطح ${bench?.nextTierLabel || 'رنک بالاتر'}`,
    };
  }

  const verdictHeadline = resultCode === 'W'
    ? (isEn ? `Victory on ${mapLabel} (${s1}:${s2})` : `برد در ${mapLabel} (${s1} : ${s2})`)
    : resultCode === 'L'
      ? (isEn ? `Loss on ${mapLabel} (${s1}:${s2})` : `باخت در ${mapLabel} (${s1} : ${s2})`)
      : (isEn ? `Draw on ${mapLabel} (${s1}:${s2})` : `تساوی در ${mapLabel} (${s1} : ${s2})`);

  const verdictSummary = isEn
    ? `You posted ${kills}/${deaths}/${assists} (${kd.toFixed(2)} K/D, ${adr} ADR${kastPct !== null ? `, ${kastPct}% KAST` : ''}) benchmarked against ${bench?.currentTierLabel || 'your rank'}.`
    : `عملکرد شما با ${kills}/${deaths}/${assists} (${kd.toFixed(2)} K/D و ${adr} ADR${kastPct !== null ? ` و ${kastPct}% KAST` : ''}) در برابر معیار ${bench?.currentTierLabel || 'رنک فعلی'} بررسی شد.`;

  const rawBestRound = pm?.notableRounds?.bestRounds?.[0] || null;
  const rawCostlyRound = pm?.notableRounds?.costlyRounds?.[0] || null;
  const bestRoundOut = rawBestRound
    ? {
        round: Number(rawBestRound.roundNumber ?? rawBestRound.round ?? 0),
        side: rawBestRound.side || '',
        kills: num(rawBestRound.kills),
        damage: num(rawBestRound.damage),
      }
    : null;
  const costlyRoundOut = rawCostlyRound
    ? {
        round: Number(rawCostlyRound.roundNumber ?? rawCostlyRound.round ?? 0),
        side: rawCostlyRound.side || '',
        summary: rawCostlyRound.summary || (
          rawCostlyRound.openingDeath
            ? (isEn ? 'Opening death without impact' : 'مرگ اوپنینگ بدون جبران')
            : (num(rawCostlyRound.teamBlindsInRound) > 0
                ? (isEn ? `Team blind (${rawCostlyRound.teamBlindsInRound})` : `فلش هم‌تیمی (${rawCostlyRound.teamBlindsInRound})`)
                : `${num(rawCostlyRound.kills)}K / ${num(rawCostlyRound.deaths)}D`)
        ),
      }
    : null;

  return {
    locale: loc,
    geminiCallsUsed: 0,
    mapName: mapLabel,
    result: resultCode,
    score1: s1,
    score2: s2,
    verdictHeadline,
    verdictSummary,
    kpis: {
      kills,
      deaths,
      assists,
      kd,
      adr,
      hsPct,
      utilityDamage,
      enemiesFlashed,
      mvps,
      kastPct,
      openingKills,
      openingDeaths,
      openingWinPct,
      clutchesWon,
      clutchesFaced,
      earlyDeathsUnder20s,
      untradedDeathPct,
    },
    sideSplits: { ct: ctSplit, t: tSplit },
    rankSnapshot: {
      currentTierLabel: bench?.currentTierLabel || '',
      nextTierLabel: bench?.nextTierLabel || '',
      isTopTier: Boolean(bench?.isTopTier),
      metrics: rankMetrics,
    },
    strengths: strengths.slice(0, 3),
    fixes: fixes.slice(0, 3),
    highlights: {
      topWeapon: topWeaponObj ? { weapon: topWeaponObj.weapon, kills: topWeaponObj.kills, hsPct: topWeaponObj.hsPct } : null,
      deathHotspot: topDeathZone ? { zone: String(topDeathZone.area_callout || topDeathZone.zone || ''), count: num(topDeathZone.count) } : null,
      bestRound: bestRoundOut && bestRoundOut.round > 0 ? bestRoundOut : null,
      costlyRound: costlyRoundOut && costlyRoundOut.round > 0 ? costlyRoundOut : null,
      turningPoints,
    },
    suggestedGoal,
    goalEvaluation: goalEvaluation || null,
  };
}

app.post('/api/demo/instant-report', async (req, res, next) => {
  try {
    const payload = req.body || {};
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    const locale = resolveRequestLocale(req, payload.locale);

    let primaryDoc = null;
    let secondaryDoc = null;
    let reportDoc = null;
    let secondarySize = 0;

    const rawJobId = String(payload.jobId || '').trim();
    if (rawJobId) {
      const jobId = validateDemoJobId(rawJobId);
      const job = await getOrRestoreDemoJob(jobId);
      if (job && job.status === 'ready') {
        assertDemoJobAccess(job, auth);
        const primaryPath = job.overviewPath || job.matchPath || '';
        const secondaryPath = job.deepPath || job.rawPath || '';
        if (primaryPath && isPathInsideDir(primaryPath, job.dir)) {
          primaryDoc = safeJson(await fs.promises.readFile(primaryPath, 'utf8').catch(() => ''), null);
        }
        if (secondaryPath && isPathInsideDir(secondaryPath, job.dir)) {
          const st = await fs.promises.stat(secondaryPath).catch(() => null);
          secondarySize = Number(st?.size || 0);
          if (secondarySize > 0 && secondarySize <= 18 * 1024 * 1024) {
            secondaryDoc = safeJson(await fs.promises.readFile(secondaryPath, 'utf8').catch(() => ''), null);
          }
        }
        if (job.reportPath && isPathInsideDir(job.reportPath, job.dir)) {
          reportDoc = safeJson(await fs.promises.readFile(job.reportPath, 'utf8').catch(() => ''), null);
        }
      }
    }

    const report = buildInstantDemoCoachReport({
      primaryDoc,
      secondaryDoc,
      reportDoc,
      match: payload.match || null,
      player: auth.player,
      calibration: payload.playerCalibration || null,
      steamId: payload.steamId || '',
      steamPlayerName: payload.steamPlayerName || '',
      goalEvaluation: payload.goalEvaluation || null,
      locale,
    });

    const includeRadar = Boolean(payload.includeRadarPayloads);
    res.json({
      ok: true,
      report,
      overviewDoc: includeRadar ? primaryDoc : null,
      deepDoc: (includeRadar && secondaryDoc && secondarySize > 0 && secondarySize <= 6_500_000) ? secondaryDoc : null,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/cached', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    await cleanupExpiredDemoJobs();
    const job = await findLatestReadyDemoJob(auth.ownerKey);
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
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    const jobId = validateDemoJobId(payload.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (job) {
      assertDemoJobAccess(job, auth);
      job.aborted = true;
      removeJobFromDemoQueue(jobId);
      if (job.downloadAbortController) {
        try { job.downloadAbortController.abort(createError('دریافت فایل دمو لغو شد.', 499)); } catch {}
      }
      if (job.childProcess && !job.childProcess.killed) {
        try { job.childProcess.kill('SIGKILL'); } catch {}
      }
      demoJobs.delete(jobId);
      if (job.dir) {
        await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      }
    } else if (auth.role === 'admin') {
      const targetDir = path.join(DEMO_TEMP_ROOT, jobId);
      await fs.promises.rm(targetDir, { recursive: true, force: true }).catch(() => {});
    }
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

const QUOTA_STORE_PATH = String(process.env.QUOTA_STORE_PATH || '').trim() || '/tmp/cs2-coach-quotas.json';
const quotaMemoryMap = new Map();
let quotaStoreLoaded = false;

function getQuotaLimits() {
  const parseLim = (raw, fallback, min, max) => {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.max(min, Math.min(max, n));
  };
  return {
    aiChats: parseLim(process.env.QUOTA_DAILY_AI_CHATS, 25, 1, 10000),
    aiAnalyses: parseLim(process.env.QUOTA_DAILY_AI_ANALYSES, 6, 1, 1000),
    demoParses: parseLim(process.env.QUOTA_DAILY_DEMO_PARSES, 4, 1, 500),
  };
}

function getUtcDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function getNextUtcResetIso(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return new Date(Date.UTC(safe.getUTCFullYear(), safe.getUTCMonth(), safe.getUTCDate() + 1, 0, 0, 0, 0)).toISOString();
}

function resolveUserQuotaKey(auth) {
  if (!auth) return 'anon';
  if (auth.uid) return `fb:${String(auth.uid).trim().slice(0, 128)}`;
  if (auth.user?.uid) return `fb:${String(auth.user.uid).trim().slice(0, 128)}`;
  if (auth.player?.id) return `lobby:${String(auth.player.id).trim().slice(0, 128)}`;
  if (auth.ownerKey) return String(auth.ownerKey).trim().slice(0, 128);
  return 'anon';
}

function ensureQuotaStoreLoaded() {
  if (quotaStoreLoaded) return;
  quotaStoreLoaded = true;
  try {
    if (!fs.existsSync(QUOTA_STORE_PATH)) return;
    const raw = fs.readFileSync(QUOTA_STORE_PATH, 'utf8');
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    const today = getUtcDateKey();
    for (const [k, v] of Object.entries(parsed)) {
      if (!k || !v || typeof v !== 'object') continue;
      if (String(v.dateUtc || '') !== today) continue;
      quotaMemoryMap.set(k, normalizeUserQuotaRecord(v, today));
    }
  } catch {
    // Keep memory store functional if temp file is missing or unreadable
  }
}

function persistQuotaStoreSafe() {
  try {
    const dir = path.dirname(QUOTA_STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const today = getUtcDateKey();
    const out = {};
    for (const [k, v] of quotaMemoryMap.entries()) {
      if (v && v.dateUtc === today) out[k] = v;
    }
    const tmpPath = `${QUOTA_STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(out), 'utf8');
    fs.renameSync(tmpPath, QUOTA_STORE_PATH);
  } catch {
    // Non-fatal persistence failure; in-memory state stays authoritative
  }
}

function normalizeUserQuotaRecord(raw, dateUtc) {
  const safe = raw && typeof raw === 'object' ? raw : {};
  const clamp = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  if (String(safe.dateUtc || '') !== dateUtc) {
    return {
      dateUtc,
      aiChats: 0,
      aiAnalyses: 0,
      demoParses: 0,
      byokEnabled: Boolean(safe.byokEnabled),
      byokMaskedLast4: typeof safe.byokMaskedLast4 === 'string' ? safe.byokMaskedLast4.slice(0, 16) : '',
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    dateUtc,
    aiChats: clamp(safe.aiChats, 10000),
    aiAnalyses: clamp(safe.aiAnalyses, 1000),
    demoParses: clamp(safe.demoParses, 500),
    byokEnabled: Boolean(safe.byokEnabled),
    byokMaskedLast4: typeof safe.byokMaskedLast4 === 'string' ? safe.byokMaskedLast4.slice(0, 16) : '',
    updatedAt: typeof safe.updatedAt === 'string' && safe.updatedAt ? safe.updatedAt : new Date().toISOString(),
  };
}

function getUserQuotaSnapshot({ uid = '', byokActive = false, isAdminBypass = false, ignoreSavedByok = false, now = new Date() } = {}) {
  ensureQuotaStoreLoaded();
  const safeUid = String(uid || 'anon').trim().slice(0, 128) || 'anon';
  const dateUtc = getUtcDateKey(now);
  const resetAtUtc = getNextUtcResetIso(now);
  const limits = getQuotaLimits();
  const existing = quotaMemoryMap.get(safeUid);
  const rec = normalizeUserQuotaRecord(existing, dateUtc);
  if (!existing || existing.dateUtc !== dateUtc) {
    quotaMemoryMap.set(safeUid, rec);
  }
  const hasByok = ignoreSavedByok ? Boolean(byokActive) : Boolean(byokActive || rec.byokEnabled);
  const used = {
    aiChats: rec.aiChats,
    aiAnalyses: rec.aiAnalyses,
    demoParses: rec.demoParses,
  };
  const remaining = {
    aiChats: (isAdminBypass || hasByok) ? null : Math.max(0, limits.aiChats - rec.aiChats),
    aiAnalyses: (isAdminBypass || hasByok) ? null : Math.max(0, limits.aiAnalyses - rec.aiAnalyses),
    demoParses: isAdminBypass ? null : Math.max(0, limits.demoParses - rec.demoParses),
  };
  return {
    dateUtc,
    resetAtUtc,
    limits,
    used,
    remaining,
    byokEnabled: hasByok,
    byokMaskedLast4: rec.byokMaskedLast4 || '',
    adminBypass: Boolean(isAdminBypass),
    updatedAt: rec.updatedAt,
  };
}

function formatQuotaExceededMessage(locale, kind, limit, resetAtUtc, byokEligible) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const label = isEn
    ? (kind === 'aiChats' ? 'AI chat messages' : kind === 'aiAnalyses' ? 'AI deep analyses' : 'demo parses')
    : (kind === 'aiChats' ? 'پیام چت AI' : kind === 'aiAnalyses' ? 'تحلیل عمیق مربی' : 'پردازش دمو');
  const resetTime = String(resetAtUtc || '').slice(11, 16) || '00:00';
  if (isEn) {
    const nextHint = byokEligible
      ? 'You can wait for the daily UTC reset or use your own Gemini API key (BYOK).'
      : 'Please wait for the daily UTC reset to parse more demos.';
    return `Daily limit reached for ${label} (${limit}/${limit}). Resets at ${resetTime} UTC. ${nextHint}`;
  }
  const nextHint = byokEligible
    ? 'می‌توانید تا ریست روزانهٔ UTC صبر کنید یا کلید شخصی Gemini (BYOK) را فعال نمایید.'
    : 'برای پردازش دموی جدید تا ریست روزانهٔ UTC صبر کنید.';
  return `سقف روزانهٔ ${label} (${limit}/${limit}) تکمیل شده است. زمان ریست بعدی: ساعت ${resetTime} UTC. ${nextHint}`;
}

function checkAndConsumeUserQuota({
  uid = '',
  kind = 'aiChats',
  byokActive = false,
  isAdminBypass = false,
  ignoreSavedByok = false,
  locale = 'fa',
  dryRun = false,
  now = new Date(),
} = {}) {
  ensureQuotaStoreLoaded();
  const safeKind = ['aiChats', 'aiAnalyses', 'demoParses'].includes(kind) ? kind : 'aiChats';
  const safeUid = String(uid || 'anon').trim().slice(0, 128) || 'anon';
  const dateUtc = getUtcDateKey(now);
  const resetAtUtc = getNextUtcResetIso(now);
  const limits = getQuotaLimits();
  const limit = limits[safeKind];
  const rec = normalizeUserQuotaRecord(quotaMemoryMap.get(safeUid), dateUtc);
  quotaMemoryMap.set(safeUid, rec);

  const byokEligible = safeKind !== 'demoParses';
  const hasByok = ignoreSavedByok ? Boolean(byokActive) : Boolean(byokActive || rec.byokEnabled);
  const byokBypassed = Boolean(byokEligible && hasByok);
  const adminBypass = Boolean(isAdminBypass);

  if (!adminBypass && !byokBypassed && rec[safeKind] >= limit) {
    const snapshot = getUserQuotaSnapshot({ uid: safeUid, byokActive: hasByok, isAdminBypass: false, now });
    const err = createError(formatQuotaExceededMessage(locale, safeKind, limit, resetAtUtc, byokEligible), 429);
    err.code = 'DAILY_QUOTA_EXCEEDED';
    err.quotaKind = safeKind;
    err.quota = snapshot;
    throw err;
  }

  if (!dryRun && !adminBypass && !byokBypassed) {
    rec[safeKind] += 1;
    rec.updatedAt = (now instanceof Date ? now : new Date(now)).toISOString();
    quotaMemoryMap.set(safeUid, rec);
    persistQuotaStoreSafe();
  }

  const snapshot = getUserQuotaSnapshot({ uid: safeUid, byokActive: hasByok, isAdminBypass: adminBypass, now });
  return {
    allowed: true,
    kind: safeKind,
    dateUtc,
    resetAtUtc,
    limit,
    used: rec[safeKind],
    remaining: (adminBypass || byokBypassed) ? null : Math.max(0, limit - rec[safeKind]),
    byokBypassed,
    adminBypass,
    snapshot,
  };
}

function refundUserQuota({ uid = '', kind = 'aiChats', dateUtc = '', amount = 1 } = {}) {
  ensureQuotaStoreLoaded();
  const safeKind = ['aiChats', 'aiAnalyses', 'demoParses'].includes(kind) ? kind : 'aiChats';
  const safeUid = String(uid || 'anon').trim().slice(0, 128) || 'anon';
  const rec = quotaMemoryMap.get(safeUid);
  if (!rec) return false;
  const targetDay = dateUtc || getUtcDateKey();
  if (rec.dateUtc !== targetDay) return false;
  const dec = Math.max(1, Math.floor(Number(amount) || 1));
  const nextVal = Math.max(0, rec[safeKind] - dec);
  if (nextVal === rec[safeKind]) return false;
  rec[safeKind] = nextVal;
  rec.updatedAt = new Date().toISOString();
  quotaMemoryMap.set(safeUid, rec);
  persistQuotaStoreSafe();
  return true;
}

function checkAiRateLimit(req, locale = '') {
  const key = resolveClientIpKey(req);
  const now = Date.now();
  pruneRateBucketMap(aiRateBuckets, 60_000, now);
  const prev = (aiRateBuckets.get(key) || []).filter((ts) => now - ts < 60_000);
  if (prev.length >= 24) {
    const err = createError(tServer(locale || resolveRequestLocale(req), 'rateLimitAi'), 429);
    err.code = 'RATE_LIMIT_EXCEEDED';
    err.retryAfterSec = Math.max(1, Math.ceil((60_000 - (now - (prev[0] || now))) / 1000));
    throw err;
  }
  prev.push(now);
  aiRateBuckets.set(key, prev);
}

function getGeminiClient(locale = 'fa', apiKeyOverride = '') {
  const apiKey = String(apiKeyOverride || '').trim() || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw createError(tServer(locale, 'geminiKeyMissing'), 503);
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// === Personal Gemini API Key (BYOK) Encrypted Store (Action 4.1.2) ===
const BYOK_STORE_PATH = String(process.env.BYOK_STORE_PATH || '').trim() || '/tmp/cs2-coach-byok.json';
const byokMemoryMap = new Map();
let byokStoreLoaded = false;

function getByokEncryptionKey() {
  const base = String(process.env.BYOK_ENCRYPTION_SECRET || '').trim() || SESSION_SECRET;
  return crypto.createHash('sha256').update(`cs2-coach-byok-v1:${base}`).digest();
}

function maskGeminiApiKey(rawKey) {
  const k = String(rawKey || '').trim();
  if (!k) return '';
  if (k.length <= 8) return '••••';
  if (k.length < 14) return `••••${k.slice(-4)}`;
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

function redactApiKeySecrets(text, explicitSecret = '') {
  let out = String(text || '');
  if (!out) return '';
  const sec = String(explicitSecret || '').trim();
  if (sec && sec.length >= 8) {
    out = out.split(sec).join('[REDACTED_KEY]');
  }
  return out
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, 'AIza••••[REDACTED]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
}

function validateGeminiApiKeyFormat(rawKey, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const k = String(rawKey || '').trim();
  if (!k) {
    throw createError(
      isEn ? 'Please enter your Gemini API key.' : 'لطفاً کلید Gemini API خود را وارد کنید.',
      400
    );
  }
  if (/[\s\r\n]/.test(k) || !/^[\x21-\x7e]+$/.test(k) || k.length < 20 || k.length > 140) {
    throw createError(
      isEn
        ? 'API key format is invalid. Copy the full key from Google AI Studio without spaces.'
        : 'فرمت کلید نامعتبر است. لطفاً کلید کامل را بدون فاصله از Google AI Studio کپی کنید.',
      400
    );
  }
  if (!/^AIza[0-9A-Za-z_-]{16,}$/.test(k) && !/^[A-Za-z0-9._-]{24,140}$/.test(k)) {
    throw createError(
      isEn
        ? 'This does not look like a valid Gemini API key (expected key starting with AIza...).'
        : 'این مقدار شبیه یک کلید معتبر Gemini API نیست (کلید معمولاً با AIza شروع می‌شود).',
      400
    );
  }
  return k;
}

function encryptByokSecret(plaintext, uid) {
  const key = getByokEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(String(uid), 'utf8'));
  const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  };
}

function decryptByokSecret(envelope, uid) {
  if (!envelope || typeof envelope !== 'object' || !envelope.iv || !envelope.tag || !envelope.ct) {
    return '';
  }
  try {
    const key = getByokEncryptionKey();
    const iv = Buffer.from(String(envelope.iv), 'base64');
    const tag = Buffer.from(String(envelope.tag), 'base64');
    const ct = Buffer.from(String(envelope.ct), 'base64');
    if (iv.length !== 12 || tag.length !== 16 || ct.length === 0) return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(String(uid), 'utf8'));
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    return pt.toString('utf8');
  } catch {
    return '';
  }
}

function ensureByokStoreLoaded() {
  if (byokStoreLoaded) return;
  byokStoreLoaded = true;
  try {
    if (!fs.existsSync(BYOK_STORE_PATH)) return;
    const raw = fs.readFileSync(BYOK_STORE_PATH, 'utf8');
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    for (const [uid, rec] of Object.entries(parsed)) {
      if (!uid || !rec || typeof rec !== 'object' || !rec.enc) continue;
      byokMemoryMap.set(uid, {
        enc: rec.enc,
        maskedKey: typeof rec.maskedKey === 'string' ? rec.maskedKey.slice(0, 24) : '',
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : '',
        lastTestedAt: typeof rec.lastTestedAt === 'string' ? rec.lastTestedAt : '',
        lastTestOk: Boolean(rec.lastTestOk),
        lastErrorCode: typeof rec.lastErrorCode === 'string' ? rec.lastErrorCode.slice(0, 48) : '',
        lastErrorAt: typeof rec.lastErrorAt === 'string' ? rec.lastErrorAt : '',
      });
    }
  } catch {
    // Keep memory store functional if encrypted file is absent or unreadable
  }
}

function persistByokStoreSafe() {
  try {
    const dir = path.dirname(BYOK_STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const out = {};
    for (const [uid, rec] of byokMemoryMap.entries()) {
      if (uid && rec && rec.enc) out[uid] = rec;
    }
    const tmpPath = `${BYOK_STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(out), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, BYOK_STORE_PATH);
    try { fs.chmodSync(BYOK_STORE_PATH, 0o600); } catch {}
  } catch {
    // Non-fatal persistence failure; in-memory state remains authoritative
  }
}

function syncByokMetaIntoQuotaRecord(uid, active, maskedKey = '') {
  ensureQuotaStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) return;
  const today = getUtcDateKey();
  const existing = quotaMemoryMap.get(safeUid);
  const rec = normalizeUserQuotaRecord(existing, today);
  const nextMasked = active ? String(maskedKey || '').slice(0, 16) : '';
  if (rec.byokEnabled !== Boolean(active) || rec.byokMaskedLast4 !== nextMasked) {
    rec.byokEnabled = Boolean(active);
    rec.byokMaskedLast4 = nextMasked;
    rec.updatedAt = new Date().toISOString();
    quotaMemoryMap.set(safeUid, rec);
    persistQuotaStoreSafe();
  }
}

function getUserByokMeta(uid) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) {
    return { enabled: false, maskedKey: '', updatedAt: '', lastTestedAt: '', lastTestOk: false, lastErrorCode: '', lastErrorAt: '' };
  }
  const rec = byokMemoryMap.get(safeUid);
  if (!rec) {
    syncByokMetaIntoQuotaRecord(safeUid, false, '');
    return { enabled: false, maskedKey: '', updatedAt: '', lastTestedAt: '', lastTestOk: false, lastErrorCode: '', lastErrorAt: '' };
  }
  const decrypted = decryptByokSecret(rec.enc, safeUid);
  if (!decrypted) {
    // Key cannot be decrypted (e.g. rotated secret) — safely revert to standard quota
    byokMemoryMap.delete(safeUid);
    persistByokStoreSafe();
    syncByokMetaIntoQuotaRecord(safeUid, false, '');
    return { enabled: false, maskedKey: '', updatedAt: '', lastTestedAt: '', lastTestOk: false, lastErrorCode: '', lastErrorAt: '' };
  }
  const maskedKey = rec.maskedKey || maskGeminiApiKey(decrypted);
  syncByokMetaIntoQuotaRecord(safeUid, true, maskedKey);
  return {
    enabled: true,
    maskedKey,
    updatedAt: rec.updatedAt || '',
    lastTestedAt: rec.lastTestedAt || '',
    lastTestOk: Boolean(rec.lastTestOk),
    lastErrorCode: rec.lastErrorCode || '',
    lastErrorAt: rec.lastErrorAt || '',
  };
}

function recordUserByokError(uid, errorCode = 'BYOK_TEST_FAILED') {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) return;
  const rec = byokMemoryMap.get(safeUid);
  if (!rec) return;
  rec.lastTestOk = false;
  rec.lastErrorCode = String(errorCode || 'BYOK_TEST_FAILED').slice(0, 48);
  rec.lastErrorAt = new Date().toISOString();
  byokMemoryMap.set(safeUid, rec);
  persistByokStoreSafe();
}

function clearUserByokError(uid, verifiedAt = new Date().toISOString()) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) return;
  const rec = byokMemoryMap.get(safeUid);
  if (!rec) return;
  rec.lastTestOk = true;
  rec.lastTestedAt = verifiedAt;
  rec.lastErrorCode = '';
  rec.lastErrorAt = '';
  byokMemoryMap.set(safeUid, rec);
  persistByokStoreSafe();
}

function resolveUserByokForKey(uid) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) return { active: false, apiKey: '', maskedKey: '' };
  const rec = byokMemoryMap.get(safeUid);
  if (!rec) {
    syncByokMetaIntoQuotaRecord(safeUid, false, '');
    return { active: false, apiKey: '', maskedKey: '' };
  }
  const apiKey = decryptByokSecret(rec.enc, safeUid);
  if (!apiKey) {
    byokMemoryMap.delete(safeUid);
    persistByokStoreSafe();
    syncByokMetaIntoQuotaRecord(safeUid, false, '');
    return { active: false, apiKey: '', maskedKey: '' };
  }
  const maskedKey = rec.maskedKey || maskGeminiApiKey(apiKey);
  syncByokMetaIntoQuotaRecord(safeUid, true, maskedKey);
  return { active: true, apiKey, maskedKey };
}

function saveUserByokSecret(uid, rawKey, { lastTestOk = true, lastTestedAt = new Date().toISOString() } = {}) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) throw new Error('Missing uid for BYOK key storage');
  const maskedKey = maskGeminiApiKey(rawKey);
  const nowIso = new Date().toISOString();
  const rec = {
    enc: encryptByokSecret(rawKey, safeUid),
    maskedKey,
    updatedAt: nowIso,
    lastTestedAt,
    lastTestOk: Boolean(lastTestOk),
    lastErrorCode: '',
    lastErrorAt: '',
  };
  byokMemoryMap.set(safeUid, rec);
  persistByokStoreSafe();
  syncByokMetaIntoQuotaRecord(safeUid, true, maskedKey);
  return {
    enabled: true,
    maskedKey,
    updatedAt: nowIso,
    lastTestedAt,
    lastTestOk: Boolean(lastTestOk),
    lastErrorCode: '',
    lastErrorAt: '',
  };
}

function removeUserByokSecret(uid) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) return { enabled: false, maskedKey: '', updatedAt: '', lastTestedAt: '', lastTestOk: false, lastErrorCode: '', lastErrorAt: '' };
  const existed = byokMemoryMap.delete(safeUid);
  if (existed) persistByokStoreSafe();
  syncByokMetaIntoQuotaRecord(safeUid, false, '');
  return { enabled: false, maskedKey: '', updatedAt: '', lastTestedAt: '', lastTestOk: false, lastErrorCode: '', lastErrorAt: '' };
}

function mapByokUpstreamError(err, locale = 'fa', rawKey = '') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const safeMsg = redactApiKeySecrets(err?.message || '', rawKey);
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  let out;
  if (/location is not supported|FAILED_PRECONDITION|region|country/i.test(safeMsg)) {
    out = createError(
      isEn
        ? 'Gemini API reported a regional restriction for this key or network. You can switch to the site daily quota if available.'
        : 'سرویس Gemini برای این کلید یا موقعیت شبکه محدودیت منطقه‌ای گزارش کرد. در صورت موجود بودن سهمیهٔ سایت می‌توانید از آن استفاده کنید.',
      403
    );
    out.code = 'BYOK_REGION_BLOCKED';
  } else if (/API_KEY_INVALID|API key not valid|invalid api key|INVALID_ARGUMENT/i.test(safeMsg) || status === 400) {
    out = createError(
      isEn
        ? 'This Gemini API key was rejected by Google as invalid. Double-check the key copied from Google AI Studio.'
        : 'کلید Gemini API توسط گوگل نامعتبر تشخیص داده شد. لطفاً کلید کپی‌شده از Google AI Studio را دوباره بررسی کنید.',
      400
    );
    out.code = 'BYOK_INVALID_KEY';
  } else if (/PERMISSION_DENIED/i.test(safeMsg) || status === 403) {
    out = createError(
      isEn
        ? 'This API key does not have permission for Gemini API. Ensure the key is active in Google AI Studio.'
        : 'این کلید مجوز دسترسی به Gemini API را ندارد. فعال بودن کلید را در Google AI Studio بررسی کنید.',
      403
    );
    out.code = 'BYOK_PERMISSION_DENIED';
  } else if (/RESOURCE_EXHAUSTED|quota|rate limit/i.test(safeMsg) || status === 429) {
    out = createError(
      isEn
        ? 'Your personal Gemini API key has hit its quota or rate limit in Google AI Studio. You can wait or switch to the site daily quota.'
        : 'سهمیه یا محدودیت نرخ کلید شخصی Gemini شما در Google AI Studio پر شده است. می‌توانید منتظر بمانید یا از سهمیهٔ روزانهٔ سایت استفاده کنید.',
      429
    );
    out.code = 'BYOK_QUOTA_EXCEEDED';
  } else if (/NOT_FOUND|model.*not found/i.test(safeMsg) || status === 404) {
    out = createError(
      isEn
        ? 'The requested Gemini model is unavailable for this personal API key.'
        : 'مدل درخواستی Gemini برای این کلید شخصی در دسترس نیست.',
      404
    );
    out.code = 'BYOK_MODEL_UNAVAILABLE';
  } else if (/timeout|timed out|ETIMEDOUT|ECONNRESET|ENOTFOUND|fetch failed/i.test(safeMsg) || status === 503 || status === 504) {
    out = createError(
      isEn
        ? 'Connection to Gemini API with your personal key timed out. Try again or use the site daily quota.'
        : 'اتصال به Gemini API با کلید شخصی با وقفه مواجه شد. دوباره تلاش کنید یا از سهمیهٔ روزانهٔ سایت استفاده کنید.',
      503
    );
    out.code = 'BYOK_TIMEOUT';
  } else {
    out = createError(
      isEn
        ? 'Could not complete the request with your personal Gemini API key. Check your key or use the site daily quota.'
        : 'انجام درخواست با کلید شخصی Gemini ممکن نشد. کلید خود را بررسی کنید یا از سهمیهٔ روزانهٔ سایت استفاده کنید.',
      502
    );
    out.code = 'BYOK_TEST_FAILED';
  }
  out.isMappedGeminiError = true;
  out.byokError = true;
  return out;
}

function attachByokRecoveryMeta(err, { uid = '', kind = 'aiChats', maskedKey = '', isAdminBypass = false } = {}) {
  if (!err || !err.byokError) return err;
  const safeKind = ['aiChats', 'aiAnalyses'].includes(kind) ? kind : 'aiChats';
  const siteQuota = getUserQuotaSnapshot({ uid, byokActive: false, isAdminBypass, ignoreSavedByok: true });
  const siteRemaining = siteQuota?.remaining?.[safeKind];
  const canFallbackToSiteQuota = Boolean(isAdminBypass || (typeof siteRemaining === 'number' && siteRemaining > 0));
  err.byokRecovery = {
    kind: safeKind,
    maskedKey: String(maskedKey || ''),
    canFallbackToSiteQuota,
    siteQuotaRemaining: isAdminBypass ? null : (typeof siteRemaining === 'number' ? siteRemaining : 0),
    siteQuotaLimit: siteQuota?.limits?.[safeKind] ?? null,
    resetAtUtc: siteQuota?.resetAtUtc || '',
    recommendedAction: canFallbackToSiteQuota ? 'fallback_site_quota' : 'manage_key',
  };
  return err;
}

async function verifyGeminiApiKeyLive(rawKey, locale = 'fa') {
  const ai = getGeminiClient(locale, rawKey);
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: 'gemini-helium',
        input: 'Reply with OK',
        generation_config: { thinking_level: 'minimal' },
        store: false,
      }),
      15000,
      normalizeServerLocale(locale) === 'en' ? 'Gemini key verification timed out.' : 'زمان تست کلید Gemini به پایان رسید.'
    );
    const ok = typeof interaction?.output_text === 'string' && interaction.output_text.trim().length > 0;
    return {
      ok: true,
      model: 'gemini-helium',
      verifiedAt: new Date().toISOString(),
      hasOutput: ok,
    };
  } catch (err) {
    throw mapByokUpstreamError(err, locale, rawKey);
  }
}

function isRetryableGeminiError(err) {
  const msg = redactApiKeySecrets(err?.message || '');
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

function mapGeminiError(err, locale = 'fa', secretToRedact = '') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const msg = redactApiKeySecrets(err?.message || '', secretToRedact);
  const status = Number(err?.status || err?.code || 0);
  let outErr;
  if (secretToRedact) {
    return mapByokUpstreamError(err, norm, secretToRedact);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiQuota'), 429);
  } else if (status === 503 || /UNAVAILABLE|high demand|overloaded|timed out|timeout/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiBusy'), 503);
  } else if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiAuth'), 403);
  } else {
    outErr = createError(tServer(norm, 'geminiGeneric'), status >= 400 && status < 600 ? status : 502);
  }
  outErr.isMappedGeminiError = true;
  return outErr;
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

function computePlayerTacticalProfile(data, playerId, categoryId = '', mapId = '', locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const player = (data.players || []).find((p) => String(p.id) === String(playerId));
  if (!player) throw createError(tServer(normLocale, 'playerNotFound'), 404);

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
    throw createError(tServer(normLocale, 'noGroupMatchesInFilter'), 400);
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
    categoryId === '__none__'
      ? tServer(normLocale, 'uncategorizedGames')
      : (catObj ? tServer(normLocale, 'categoryLabel', { name: catObj.name }) : tServer(normLocale, 'allCategories')),
    mapObj ? tServer(normLocale, 'mapLabel', { name: mapObj.name }) : tServer(normLocale, 'allMaps'),
  ];

  return {
    player: {
      id: String(player.id),
      name: clean(player.name, 60),
      teamName: clean(playerTeam?.name || '', 60) || tServer(normLocale, 'noBaseTeam'),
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
    trends: computeMultiMatchTrends(
      recentGames.map((g) => ({
        date: g.date,
        won: g.won,
        kills: g.kills,
        deaths: g.deaths,
        hsPct: g.hsPct,
        adr: g.adr,
        ef: g.ef,
        ud: g.ud,
      })),
      { sourceLabel: 'group', windowSize: 5, minPerWindow: 3, locale: normLocale },
    ),
    _allGamesForTrends: recentGames.map((g) => ({
      date: g.date,
      won: g.won,
      kills: g.kills,
      deaths: g.deaths,
      hsPct: g.hsPct,
      adr: g.adr,
      ef: g.ef,
      ud: g.ud,
    })),
  };
}

async function loadPlayerAccountsForAuth() {
  const token = await getServiceAccessToken();
  if (!token) return memoryStore.playerAccounts;
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }
  const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:I')}`);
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
    linkedEmail: normalizeLinkedEmail(matched.linkedEmail || ''),
    linkedAt: normalizeLinkedEmail(matched.linkedEmail || '') ? String(matched.linkedAt || '') : '',
    inviteTokenHash: String(matched.inviteTokenHash || ''),
    inviteExpiresAt: String(matched.inviteExpiresAt || ''),
  };

  await persistPlayerAccountRecord(cleanPid, updatedRecord);
  return updatedRecord;
}

async function persistPlayerAccountRecord(playerId, updatedRecord) {
  const cleanPid = String(playerId || '').trim();
  if (!cleanPid || isSyntheticPublicUserId(cleanPid)) {
    throw createError('شناسهٔ بازیکن نامعتبر است.', 400);
  }
  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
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

function buildFirebasePlayerContext(claims, data, accounts) {
  const uid = String(claims?.uid || '').trim();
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
    uid,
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
        uid,
        email,
      }
    : {
        id: `fb_${uid}`,
        name: displayName,
        teamId: '',
        image: avatarUrl,
        username: '',
        mustChangePassword: false,
        authType: 'firebase',
        role,
        isLobbyMember: false,
        uid,
        email,
      };
  return { user, player, role, isLobbyMember, linkedLobbyPlayerId: linkedPlayer ? String(linkedPlayer.id) : '' };
}

async function requirePlayerAuth(req) {
  const locale = resolveRequestLocale(req);
  const authHeader = String(req.headers?.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookieToken = !bearer ? String(parseCookies(req)[PLAYER_COOKIE_NAME] || '').trim() : '';
  const rawToken = bearer || cookieToken;
  if (!rawToken) {
    throw createError(tServer(locale, 'authRequired'), 401);
  }
  const method = String(req?.method || 'GET').toUpperCase();
  if (!bearer && cookieToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    verifyOriginOrAjaxForCookie(req);
  }

  // Direct Firebase ID token via Authorization: Bearer <jwt>
  if (bearer && bearer.split('.').length === 3) {
    const claims = await verifyFirebaseIdToken(bearer, locale);
    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const ctx = buildFirebasePlayerContext(claims, data, accounts);
    return {
      locale,
      authType: 'firebase',
      uid: claims.uid,
      email: claims.email,
      role: ctx.role,
      isLobbyMember: ctx.isLobbyMember,
      linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
      user: ctx.user,
      player: ctx.player,
      data,
      mustChangePassword: false,
      token: bearer,
      remember: false,
      exp: Number(claims.exp || 0) * 1000,
      fromCookie: false,
    };
  }

  const meta = verifyPlayerTokenMeta(rawToken);
  if (!meta) {
    throw createError(tServer(locale, 'authRequired'), 401);
  }

  if (meta.authType === 'firebase') {
    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const ctx = buildFirebasePlayerContext(meta, data, accounts);
    return {
      locale,
      authType: 'firebase',
      uid: meta.uid,
      email: meta.email,
      role: ctx.role,
      isLobbyMember: ctx.isLobbyMember,
      linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
      user: ctx.user,
      player: ctx.player,
      data,
      mustChangePassword: false,
      token: rawToken,
      remember: Boolean(meta.remember),
      exp: Number(meta.exp || 0),
      fromCookie: !bearer && Boolean(cookieToken),
    };
  }

  if (!meta.playerId) {
    throw createError(tServer(locale, 'authRequired'), 401);
  }
  const playerId = meta.playerId;
  const [data, accounts] = await Promise.all([
    loadCurrentAppData(),
    loadPlayerAccountsForAuth(),
  ]);
  const player = (data.players || []).find((p) => String(p.id) === String(playerId) && p.hasAccount);
  if (!player) {
    throw createError(tServer(locale, 'sessionInvalid'), 401);
  }
  const acc = (accounts || []).find((a) => String(a.playerId) === String(playerId)) || null;
  const mustChangePassword = String(acc?.mustChangePassword || '').toLowerCase() === 'true';
  return {
    locale,
    authType: 'lobby',
    uid: '',
    email: '',
    role: 'community_member',
    isLobbyMember: true,
    linkedLobbyPlayerId: String(player.id),
    user: null,
    player,
    data,
    mustChangePassword,
    token: rawToken,
    remember: Boolean(meta.remember),
    exp: Number(meta.exp || 0),
    fromCookie: !bearer && Boolean(cookieToken),
  };
}

async function requireAdminOrPlayer(req, explicitPin, { allowPublicUser = false } = {}) {
  const locale = resolveRequestLocale(req);
  const hasPin = explicitPin !== undefined && explicitPin !== null && String(explicitPin).trim() !== '';
  if (hasPin) {
    requireAdmin(explicitPin, locale);
    return {
      locale,
      role: 'admin',
      isLobbyMember: true,
      ownerKey: 'admin',
      player: null,
      mustChangePassword: false,
    };
  }
  const auth = await requirePlayerAuth(req);
  if (auth.role === 'public_user') {
    if (!allowPublicUser) {
      throw createError(tServer(locale, 'publicLobbyForbidden'), 403);
    }
    return {
      locale: auth.locale || locale,
      role: 'public_user',
      isLobbyMember: false,
      ownerKey: `user:${String(auth.uid || auth.player?.id || '')}`,
      uid: String(auth.uid || ''),
      player: auth.player,
      data: auth.data,
      mustChangePassword: false,
    };
  }
  if (auth.mustChangePassword) {
    throw createError(tServer(locale, 'mustChangePassword'), 403);
  }
  return {
    locale: auth.locale || locale,
    role: 'player',
    isLobbyMember: true,
    ownerKey: `player:${String(auth.player.id)}`,
    player: auth.player,
    data: auth.data,
    mustChangePassword: false,
  };
}

async function loadPersonalSummaryForPlayer(playerId) {
  const pid = String(playerId || '');
  if (isSyntheticPublicUserId(pid)) {
    return { playerId: pid, enabled: false, updatedAt: '', summary: null, isolated: true };
  }
  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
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

async function savePersonalSummaryForPlayer(playerId, { enabled, summary, clear = false }) {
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
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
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

  invalidateAiCache();
  return {
    playerId: pid,
    enabled: nextEnabled,
    updatedAt: now,
    summary: nextSummary,
  };
}

async function loadPlayerGoalForPlayer(playerId, locale = 'fa') {
  const pid = String(playerId || '');
  if (isSyntheticPublicUserId(pid)) {
    const rec = memoryStore.publicUserGoals.get(pid);
    if (!rec) return { playerId: pid, updatedAt: '', goal: null };
    return {
      playerId: pid,
      updatedAt: String(rec.updatedAt || ''),
      goal: sanitizeNextMatchGoalPayload(rec.goal, pid, locale),
    };
  }
  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
    const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:C')}`);
    const rows = parseSheetRows(res.values || []);
    const matched = rows.find((r) => String(r.playerId || '') === pid);
    if (!matched) {
      return { playerId: pid, updatedAt: '', goal: null };
    }
    const rawGoal = safeJson(matched.goalJson, null);
    return {
      playerId: pid,
      updatedAt: String(matched.updatedAt || ''),
      goal: sanitizeNextMatchGoalPayload(rawGoal, pid, locale),
    };
  }
  const mem = memoryStore.playerGoals.find((r) => String(r.playerId) === pid);
  if (!mem) {
    return { playerId: pid, updatedAt: '', goal: null };
  }
  return {
    playerId: pid,
    updatedAt: String(mem.updatedAt || ''),
    goal: sanitizeNextMatchGoalPayload(mem.goal, pid, locale),
  };
}

async function savePlayerGoalForPlayer(playerId, goalInput, locale = 'fa') {
  const pid = clean(playerId, 80);
  if (!pid) throw createError(tServer(locale, 'playerIdRequired'), 400);
  const now = new Date().toISOString();
  const isDelete = goalInput === null || Boolean(goalInput?.clear);
  let nextGoal = null;
  if (!isDelete) {
    const existing = await loadPlayerGoalForPlayer(pid, locale);
    nextGoal = sanitizeNextMatchGoalPayload(
      {
        ...(goalInput && typeof goalInput === 'object' ? goalInput : {}),
        createdAt: clean(goalInput?.createdAt, 40) || existing.goal?.createdAt || now,
        updatedAt: now,
      },
      pid,
      locale
    );
    if (!nextGoal) {
      throw createError(tServer(locale, 'goalTextRequired'), 400);
    }
  }
  if (isSyntheticPublicUserId(pid)) {
    if (nextGoal) {
      memoryStore.publicUserGoals.set(pid, { playerId: pid, goal: nextGoal, updatedAt: now });
    } else {
      memoryStore.publicUserGoals.delete(pid);
    }
    return {
      playerId: pid,
      updatedAt: now,
      goal: nextGoal,
    };
  }
  const goalJson = nextGoal ? JSON.stringify(nextGoal) : '';

  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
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
    } else if (nextGoal) {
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
    if (nextGoal) {
      const rec = { playerId: pid, goal: nextGoal, updatedAt: now };
      if (idx >= 0) memoryStore.playerGoals[idx] = rec;
      else memoryStore.playerGoals.push(rec);
    } else if (idx >= 0) {
      memoryStore.playerGoals.splice(idx, 1);
    }
  }

  return {
    playerId: pid,
    updatedAt: now,
    goal: nextGoal,
  };
}

async function loadAllPlayerGoalsMap() {
  const map = new Map();
  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
    const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:C')}`);
    const rows = parseSheetRows(res.values || []);
    rows.forEach((r) => {
      const pid = String(r.playerId || '');
      if (!pid) return;
      const g = sanitizeNextMatchGoalPayload(safeJson(r.goalJson, null), pid);
      if (g) map.set(pid, g);
    });
    return map;
  }
  (memoryStore.playerGoals || []).forEach((r) => {
    const pid = String(r.playerId || '');
    if (!pid) return;
    const g = sanitizeNextMatchGoalPayload(r.goal, pid);
    if (g) map.set(pid, g);
  });
  return map;
}

async function evaluateActiveGoalsForGroupMatch({ matchId, isEdit = false, hasDemoJob = false, matchInput = {}, preparedDemo = null, locale = 'fa' }) {
  if (!matchId || (isEdit && !hasDemoJob)) return [];
  const playersInMatch = Array.isArray(matchInput?.players) ? matchInput.players : [];
  if (!playersInMatch.length) return [];

  const goalMap = await loadAllPlayerGoalsMap();
  if (!goalMap.size) return [];

  const candidates = playersInMatch.filter((p) => {
    const pid = String(p?.playerId || '');
    const g = goalMap.get(pid);
    return g && g.source !== 'personal' && g.metricKey !== 'custom';
  });
  if (!candidates.length) return [];

  const appData = await loadCurrentAppData().catch(() => ({ players: [], matches: [] }));
  let insights = null;
  if (preparedDemo?.dossier) {
    try {
      const primaryDoc = preparedDemo.dossier;
      const secondaryDoc = preparedDemo.deepObj || safeJson(preparedDemo.rawText, null);
      const reportDoc = preparedDemo.report || null;
      insights = computeDossierCoachingInsights(primaryDoc, appData.players || [], appData.matches || [], '', secondaryDoc, reportDoc, locale);
    } catch {
      insights = null;
    }
  }

  const profiles = Array.isArray(insights?.players_coaching_profiles) ? insights.players_coaching_profiles : [];
  const playerMapObj = matchInput?.demoPlayerMap && typeof matchInput.demoPlayerMap === 'object' ? matchInput.demoPlayerMap : {};
  const steamBySitePid = new Map();
  Object.entries(playerMapObj).forEach(([sid, pid]) => {
    if (sid && pid) steamBySitePid.set(String(pid), String(sid));
  });

  const updated = [];
  for (const row of candidates) {
    const pid = String(row.playerId);
    const goal = goalMap.get(pid);
    if (!goal) continue;
    let pm = profiles.find((pr) => String(pr.site_player_id || '') === pid) || null;
    if (!pm && steamBySitePid.has(pid)) {
      const sid = steamBySitePid.get(pid);
      pm = profiles.find((pr) => String(pr.steamid || '') === sid || String(pr.player_id || '').replace(/^steam:/, '') === sid) || null;
    }
    if (!pm && preparedDemo?.dossier) {
      const matched = matchDossierPlayer(preparedDemo.dossier, pid, appData.players || [], preparedDemo.report || null);
      if (matched) pm = profiles.find((pr) => String(pr.player_id) === String(matched.player_id)) || null;
    }

    const res = evaluateSingleGoalAgainstMatch({
      goal,
      matchKey: String(matchId),
      mapLabel: clean(matchInput.mapName || preparedDemo?.mapLabel || '', 40),
      playerStatRow: row,
      playerCoachingMetrics: pm,
      matchSource: 'group',
      locale,
    });
    if (res.evaluated && res.evaluation) {
      const saved = await savePlayerGoalForPlayer(pid, {
        ...goal,
        evaluation: res.evaluation,
      }, locale);
      updated.push({ playerId: pid, goal: saved.goal });
    }
  }
  return updated;
}

app.post('/api/auth/google', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    verifyOriginOrAjaxForCookie(req);
    const locale = resolveRequestLocale(req);
    const authHeader = String(req.headers?.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const idToken = String(req.body?.idToken || bearerToken || '').trim();
    const remember = req.body?.remember !== undefined ? Boolean(req.body.remember) : true;

    const claims = await verifyFirebaseIdToken(idToken, locale);
    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const ctx = buildFirebasePlayerContext(claims, data, accounts);
    const token = signFirebaseSessionToken(claims, { remember });
    setPlayerSessionCookie(res, req, token, { remember });

    res.json({
      ok: true,
      token,
      remember,
      authType: 'firebase',
      role: ctx.role,
      isLobbyMember: ctx.isLobbyMember,
      linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
      user: ctx.user,
      player: ctx.player,
      quota: (() => {
        const qUid = resolveUserQuotaKey({ authType: 'firebase', uid: claims.uid, user: ctx.user });
        const byok = getUserByokMeta(qUid);
        return getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      })(),
    });
  } catch (err) {
    next(err);
  }
});

// --- Optional Google Email -> Friend Lobby Membership Linkage (Admin + One-Time Invite Code) ---

app.post('/api/admin/lobby-links/status', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const locale = resolveRequestLocale(req);
    requireAdmin(req.body?.pin, locale);
    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    res.json({
      ok: true,
      links: buildAdminLobbyLinksView(data.players || [], accounts || []),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/lobby-links/link', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const locale = resolveRequestLocale(req);
    requireAdmin(req.body?.pin, locale);
    const targetPlayerId = clean(req.body?.playerId, 80);
    const rawEmail = String(req.body?.email ?? '').trim();
    const unlink = rawEmail === '';
    if (!targetPlayerId || isSyntheticPublicUserId(targetPlayerId)) {
      throw createError(tServer(locale, 'lobbyLinkPlayerNotFound'), 400);
    }

    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const targetPlayer = (data.players || []).find((p) => String(p.id) === targetPlayerId);
    if (!targetPlayer) {
      throw createError(tServer(locale, 'lobbyLinkPlayerNotFound'), 404);
    }
    const existingAcc = (accounts || []).find((a) => String(a.playerId) === targetPlayerId);
    if (!existingAcc || !existingAcc.username || !existingAcc.passwordHash) {
      throw createError(tServer(locale, 'lobbyLinkAccountRequired'), 400);
    }

    let nextEmail = '';
    let nextLinkedAt = '';
    if (!unlink) {
      nextEmail = normalizeLinkedEmail(rawEmail);
      if (!nextEmail) {
        throw createError(tServer(locale, 'lobbyLinkEmailInvalid'), 400);
      }
      const conflict = (accounts || []).find(
        (a) => String(a.playerId) !== targetPlayerId && normalizeLinkedEmail(a.linkedEmail || '') === nextEmail
      );
      if (conflict) {
        throw createError(tServer(locale, 'lobbyLinkEmailTaken'), 400);
      }
      nextLinkedAt = new Date().toISOString();
    }

    const updatedRecord = {
      playerId: targetPlayerId,
      username: existingAcc.username,
      passwordHash: existingAcc.passwordHash,
      updatedAt: new Date().toISOString(),
      mustChangePassword: String(existingAcc.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false',
      linkedEmail: nextEmail,
      linkedAt: nextLinkedAt,
      inviteTokenHash: unlink ? String(existingAcc.inviteTokenHash || '') : '',
      inviteExpiresAt: unlink ? String(existingAcc.inviteExpiresAt || '') : '',
    };
    await persistPlayerAccountRecord(targetPlayerId, updatedRecord);
    invalidateAiCache();

    const [nextData, nextAccounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    res.json({
      ok: true,
      playerId: targetPlayerId,
      linkedEmail: nextEmail,
      links: buildAdminLobbyLinksView(nextData.players || [], nextAccounts || []),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/lobby-links/invite', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const locale = resolveRequestLocale(req);
    requireAdmin(req.body?.pin, locale);
    const targetPlayerId = clean(req.body?.playerId, 80);
    const revoke = Boolean(req.body?.revoke);
    const ttlHours = Math.max(1, Math.min(168, Number(req.body?.ttlHours) || 72));
    if (!targetPlayerId || isSyntheticPublicUserId(targetPlayerId)) {
      throw createError(tServer(locale, 'lobbyLinkPlayerNotFound'), 400);
    }

    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const targetPlayer = (data.players || []).find((p) => String(p.id) === targetPlayerId);
    if (!targetPlayer) {
      throw createError(tServer(locale, 'lobbyLinkPlayerNotFound'), 404);
    }
    const existingAcc = (accounts || []).find((a) => String(a.playerId) === targetPlayerId);
    if (!existingAcc || !existingAcc.username || !existingAcc.passwordHash) {
      throw createError(tServer(locale, 'lobbyLinkAccountRequired'), 400);
    }

    let inviteCode = '';
    let inviteTokenHash = '';
    let inviteExpiresAt = '';
    if (!revoke) {
      inviteCode = generateLobbyInviteCode();
      inviteTokenHash = hashInviteCode(inviteCode);
      inviteExpiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
    }

    const updatedRecord = {
      playerId: targetPlayerId,
      username: existingAcc.username,
      passwordHash: existingAcc.passwordHash,
      updatedAt: new Date().toISOString(),
      mustChangePassword: String(existingAcc.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false',
      linkedEmail: normalizeLinkedEmail(existingAcc.linkedEmail || ''),
      linkedAt: normalizeLinkedEmail(existingAcc.linkedEmail || '') ? String(existingAcc.linkedAt || '') : '',
      inviteTokenHash,
      inviteExpiresAt,
    };
    await persistPlayerAccountRecord(targetPlayerId, updatedRecord);

    const [nextData, nextAccounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    res.json({
      ok: true,
      playerId: targetPlayerId,
      inviteCode,
      inviteExpiresAt,
      links: buildAdminLobbyLinksView(nextData.players || [], nextAccounts || []),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/link-lobby-invite', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const auth = await requirePlayerAuth(req);
    const locale = auth.locale || resolveRequestLocale(req);
    if (auth.authType !== 'firebase' || !auth.email) {
      throw createError(tServer(locale, 'lobbyLinkGoogleOnly'), 403);
    }
    const email = normalizeLinkedEmail(auth.email);
    if (!email) {
      throw createError(tServer(locale, 'unverifiedGoogleEmail'), 403);
    }
    if (auth.isLobbyMember) {
      throw createError(tServer(locale, 'lobbyLinkAlreadyMember'), 400);
    }
    const rawCode = String(req.body?.code || '').trim();
    const canon = canonicalInviteCode(rawCode);
    if (!canon || canon.length < 12) {
      throw createError(tServer(locale, 'lobbyInviteCodeRequired'), 400);
    }
    const candidateHash = hashInviteCode(canon);
    const nowMs = Date.now();
    const accounts = await loadPlayerAccountsForAuth();
    const alreadyLinked = (accounts || []).find(
      (a) => normalizeLinkedEmail(a.linkedEmail || '') === email
    );
    if (alreadyLinked) {
      throw createError(tServer(locale, 'lobbyLinkAlreadyMember'), 400);
    }
    let matched = null;
    for (const acc of (accounts || [])) {
      if (!acc || isSyntheticPublicUserId(acc.playerId)) continue;
      if (!isInviteActive(acc, nowMs)) continue;
      if (safeEqualHexDigest(acc.inviteTokenHash, candidateHash)) {
        matched = acc;
        break;
      }
    }
    if (!matched || !matched.username || !matched.passwordHash) {
      throw createError(tServer(locale, 'lobbyInviteInvalid'), 400);
    }
    const nowIso = new Date().toISOString();
    const updatedRecord = {
      playerId: String(matched.playerId),
      username: matched.username,
      passwordHash: matched.passwordHash,
      updatedAt: nowIso,
      mustChangePassword: String(matched.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false',
      linkedEmail: email,
      linkedAt: nowIso,
      inviteTokenHash: '',
      inviteExpiresAt: '',
    };
    await persistPlayerAccountRecord(matched.playerId, updatedRecord);
    invalidateAiCache();

    const [nextData, nextAccounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const claims = {
      uid: auth.uid,
      email,
      displayName: auth.user?.displayName || '',
      avatarUrl: auth.user?.avatarUrl || '',
    };
    const ctx = buildFirebasePlayerContext(claims, nextData, nextAccounts);
    const token = signFirebaseSessionToken(claims, { remember: Boolean(auth.remember) });
    setPlayerSessionCookie(res, req, token, { remember: Boolean(auth.remember) });
    res.json({
      ok: true,
      token,
      remember: Boolean(auth.remember),
      authType: 'firebase',
      role: ctx.role,
      isLobbyMember: ctx.isLobbyMember,
      linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
      user: ctx.user,
      player: ctx.player,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/unlink-lobby-google', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const auth = await requirePlayerAuth(req);
    const locale = auth.locale || resolveRequestLocale(req);
    if (auth.authType !== 'firebase' || !auth.email) {
      throw createError(tServer(locale, 'lobbyLinkGoogleOnly'), 403);
    }
    const email = normalizeLinkedEmail(auth.email);
    const accounts = await loadPlayerAccountsForAuth();
    const matched = (accounts || []).find(
      (a) => !isSyntheticPublicUserId(a.playerId) && normalizeLinkedEmail(a.linkedEmail || '') === email
    );
    if (matched) {
      const updatedRecord = {
        playerId: String(matched.playerId),
        username: matched.username,
        passwordHash: matched.passwordHash,
        updatedAt: new Date().toISOString(),
        mustChangePassword: String(matched.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false',
        linkedEmail: '',
        linkedAt: '',
        inviteTokenHash: String(matched.inviteTokenHash || ''),
        inviteExpiresAt: String(matched.inviteExpiresAt || ''),
      };
      await persistPlayerAccountRecord(matched.playerId, updatedRecord);
      invalidateAiCache();
    }
    const [nextData, nextAccounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const claims = {
      uid: auth.uid,
      email,
      displayName: auth.user?.displayName || '',
      avatarUrl: auth.user?.avatarUrl || '',
    };
    const ctx = buildFirebasePlayerContext(claims, nextData, nextAccounts);
    const token = signFirebaseSessionToken(claims, { remember: Boolean(auth.remember) });
    setPlayerSessionCookie(res, req, token, { remember: Boolean(auth.remember) });
    res.json({
      ok: true,
      token,
      remember: Boolean(auth.remember),
      authType: 'firebase',
      role: ctx.role,
      isLobbyMember: ctx.isLobbyMember,
      linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
      user: ctx.user,
      player: ctx.player,
    });
  } catch (err) {
    next(err);
  }
});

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
    const remember = Boolean(req.body?.remember);
    const token = signPlayerToken(player.id, { remember });
    setPlayerSessionCookie(res, req, token, { remember });
    res.json({
      token,
      remember,
      authType: 'lobby',
      role: 'community_member',
      isLobbyMember: true,
      player: {
        id: String(player.id),
        name: clean(player.name, 60),
        teamId: String(player.teamId || ''),
        image: String(player.image || ''),
        username: matched.username,
        mustChangePassword,
        authType: 'lobby',
        role: 'community_member',
        isLobbyMember: true,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/player/me', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    let activeToken = auth.token;
    const remainingMs = Number(auth.exp || 0) - Date.now();
    if (auth.remember && remainingMs < PLAYER_REMEMBER_REFRESH_WINDOW_MS) {
      if (auth.authType === 'firebase' && auth.user?.uid) {
        activeToken = signFirebaseSessionToken(auth.user, { remember: true });
        setPlayerSessionCookie(res, req, activeToken, { remember: true });
      } else if (auth.player?.id) {
        activeToken = signPlayerToken(auth.player.id, { remember: true });
        setPlayerSessionCookie(res, req, activeToken, { remember: true });
      }
    }
    if (auth.authType === 'firebase') {
      return res.json({
        token: activeToken,
        remember: Boolean(auth.remember),
        authType: 'firebase',
        role: auth.role,
        isLobbyMember: Boolean(auth.isLobbyMember),
        linkedLobbyPlayerId: auth.linkedLobbyPlayerId || '',
        user: auth.user,
        player: auth.player,
        quota: (() => {
          const qUid = resolveUserQuotaKey(auth);
          const byok = getUserByokMeta(qUid);
          return getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
        })(),
      });
    }
    res.json({
      token: activeToken,
      remember: Boolean(auth.remember),
      authType: 'lobby',
      role: 'community_member',
      isLobbyMember: true,
      player: {
        id: String(auth.player.id),
        name: clean(auth.player.name, 60),
        teamId: String(auth.player.teamId || ''),
        image: String(auth.player.image || ''),
        username: auth.player.username || '',
        mustChangePassword: Boolean(auth.mustChangePassword),
        authType: 'lobby',
        role: 'community_member',
        isLobbyMember: true,
      },
      quota: (() => {
        const qUid = resolveUserQuotaKey(auth);
        const byok = getUserByokMeta(qUid);
        return getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      })(),
    });
  } catch (err) {
    if ((err?.status === 401 || err?.statusCode === 401) && parseCookies(req)[PLAYER_COOKIE_NAME]) {
      clearPlayerSessionCookie(res, req);
    }
    next(err);
  }
});

app.get('/api/player/quota', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const qUid = resolveUserQuotaKey(auth);
    const byok = getUserByokMeta(qUid);
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
    res.json({ ok: true, quota, byok });
  } catch (err) {
    next(err);
  }
});

app.get('/api/player/byok', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const qUid = resolveUserQuotaKey(auth);
    const byok = getUserByokMeta(qUid);
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
    res.json({ ok: true, byok, quota });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/byok/test', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    checkAiRateLimit(req, locale);
    const qUid = resolveUserQuotaKey(auth);
    const candidateRaw = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    let keyToTest = '';
    let testingSaved = false;
    if (candidateRaw) {
      keyToTest = validateGeminiApiKeyFormat(candidateRaw, locale);
    } else {
      const saved = resolveUserByokForKey(qUid);
      if (!saved.active || !saved.apiKey) {
        throw createError(
          normalizeServerLocale(locale) === 'en'
            ? 'No saved personal API key found. Enter a key to test.'
            : 'کلید شخصی ذخیره‌شده‌ای یافت نشد. لطفاً یک کلید برای تست وارد کنید.',
          400
        );
      }
      keyToTest = saved.apiKey;
      testingSaved = true;
    }
    let check;
    try {
      check = await verifyGeminiApiKeyLive(keyToTest, locale);
    } catch (testErr) {
      if (testingSaved) {
        recordUserByokError(qUid, testErr?.code || 'BYOK_TEST_FAILED');
        attachByokRecoveryMeta(testErr, { uid: qUid, kind: 'aiChats', maskedKey: maskGeminiApiKey(keyToTest) });
      }
      throw testErr;
    }
    if (testingSaved) {
      clearUserByokError(qUid, check.verifiedAt);
    }
    const byok = getUserByokMeta(qUid);
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
    res.json({
      ok: true,
      testedMaskedKey: maskGeminiApiKey(keyToTest),
      testedSaved: testingSaved,
      verifiedAt: check.verifiedAt,
      model: check.model,
      byok,
      quota,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/byok', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    checkAiRateLimit(req, locale);
    const qUid = resolveUserQuotaKey(auth);
    const validKey = validateGeminiApiKeyFormat(req.body?.apiKey, locale);
    const check = await verifyGeminiApiKeyLive(validKey, locale);
    const byok = saveUserByokSecret(qUid, validKey, {
      lastTestOk: true,
      lastTestedAt: check.verifiedAt,
    });
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: true });
    res.json({
      ok: true,
      verifiedAt: check.verifiedAt,
      byok,
      quota,
    });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/player/byok', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    const qUid = resolveUserQuotaKey(auth);
    const byok = removeUserByokSecret(qUid);
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: false });
    res.json({ ok: true, byok, quota });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/logout', (req, res, next) => {
  try {
    verifyOriginOrAjaxForCookie(req);
    clearPlayerSessionCookie(res, req);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/player/personal-summary', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.role === 'public_user' || !auth.isLobbyMember) {
      return res.json({
        ok: true,
        playerId: auth.player.id,
        enabled: false,
        updatedAt: '',
        summary: null,
        isolated: true,
      });
    }
    const result = await loadPersonalSummaryForPlayer(auth.player.id);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

async function handleRankBenchmarkRequest(req, res, next) {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }

    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const rawCalib = payload.playerCalibration && typeof payload.playerCalibration === 'object'
      ? payload.playerCalibration
      : {
          rankSystem: payload.rankSystem,
          rankLabel: payload.rankLabel,
          rankTierId: payload.rankTierId,
          mainRole: payload.mainRole,
          preferredMaps: payload.preferredMaps,
          onboardingCompleted: true,
        };
    const calibration = sanitizePlayerCalibrationContext(rawCalib) || rawCalib;
    const mapFilterName = clean(payload.mapName, 40);
    const personalMatchesAll = sanitizePersonalMatchesInput(payload.personalMatches);
    const mapNorm = normMatchToken(mapFilterName);
    const scopedPersonal = personalMatchesAll.filter((m) => !mapNorm || normMatchToken(m.mapName) === mapNorm);

    const personalProfile = scopedPersonal.length
      ? computePersonalTacticalProfile(auth.player, scopedPersonal, '', locale)
      : null;

    let sanitizedStatsSummary = null;
    if (!personalProfile && payload.statsSummary && typeof payload.statsSummary === 'object') {
      const s = payload.statsSummary;
      const g = Math.max(0, Math.min(10000, Math.round(Number(s.games) || 0)));
      if (g > 0) {
        sanitizedStatsSummary = {
          games: g,
          adrAvg: s.adrAvg != null && Number.isFinite(Number(s.adrAvg)) ? Math.max(0, Number(s.adrAvg)) : null,
          kd: s.kd != null && Number.isFinite(Number(s.kd)) ? Math.max(0, Number(s.kd)) : null,
          hsPct: s.hsPct != null && Number.isFinite(Number(s.hsPct)) ? Math.max(0, Math.min(100, Number(s.hsPct))) : null,
          udPerGame: s.udPerGame != null && Number.isFinite(Number(s.udPerGame)) ? Math.max(0, Number(s.udPerGame)) : null,
        };
      }
    }

    let sanitizedDemoMetrics = null;
    if (payload.demoMetrics && typeof payload.demoMetrics === 'object') {
      const d = payload.demoMetrics;
      const validDemos = Math.max(0, Math.min(500, Math.round(Number(d.validDemoMatches ?? d.validDemosCount ?? 0) || 0)));
      const optNum = (v, max = 100) => (
        v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))
          ? Math.max(0, Math.min(max, Number(v)))
          : null
      );
      sanitizedDemoMetrics = {
        validDemoMatches: validDemos,
        kastPct: optNum(d.kastPct ?? d.kast_pct, 100),
        openingKills: optNum(d.openingKills, 10000),
        openingDeaths: optNum(d.openingDeaths, 10000),
        openingAttempts: optNum(d.openingAttempts, 20000),
        openingWinPct: optNum(d.openingWinPct ?? d.opening_duel_win_pct, 100),
        earlyDeathsUnder20s: optNum(d.earlyDeathsUnder20s, 10000),
        earlyDeathDeathsTotal: optNum(d.earlyDeathDeathsTotal ?? d.deathsTotal, 10000),
        earlyDeathPct: optNum(d.earlyDeathPct ?? d.early_death_pct, 100),
        deathsTotal: optNum(d.deathsTotal, 10000),
        deathsTraded: optNum(d.deathsTraded, 10000),
        untradedDeathPct: optNum(d.untradedDeathPct ?? d.untraded_death_pct, 100),
        clutchesWon: optNum(d.clutchesWon, 5000),
        clutchesFaced: optNum(d.clutchesFaced, 5000),
        clutchWinPct: optNum(d.clutchWinPct ?? d.clutch_win_pct, 100),
      };
    }

    let demoSummary = null;
    const personalDriveToken = clean(payload.personalDriveToken, 4096);
    if (!sanitizedDemoMetrics && personalProfile && personalDriveToken && scopedPersonal.some((m) => isValidDriveFileId(m?.demoArchive?.overviewFileId))) {
      try {
        const reqLocalCache = new Map();
        demoSummary = await extractPersonalDemoTacticalSummary(auth.player, scopedPersonal, personalDriveToken, reqLocalCache, locale);
      } catch {}
    }

    const rankBenchmark = computeRankBenchmarkComparison({
      calibration,
      personalMatches: scopedPersonal.length ? scopedPersonal : null,
      statsSummary: personalProfile?.statsSummary || sanitizedStatsSummary,
      demoMetrics: sanitizedDemoMetrics,
      demoSummary,
      locale,
    });

    res.json({ ok: true, rankBenchmark });
  } catch (err) {
    next(err);
  }
}

app.post('/api/player/rank-benchmark', handleRankBenchmarkRequest);
app.post('/api/personal/rank-benchmark', handleRankBenchmarkRequest);

function sanitizeSideSplitsByMapInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  const entries = Object.entries(raw).slice(0, 16);
  for (const [k, v] of entries) {
    if (!v || typeof v !== 'object') continue;
    const cleanKey = clean(k, 40);
    if (!cleanKey) continue;
    const demosCount = Math.max(0, Math.min(500, Math.round(Number(v.demosCount) || 0)));
    if (demosCount <= 0) continue;
    const capInt = (x, max = 50000) => Math.max(0, Math.min(max, Math.round(Number(x) || 0)));
    const optCapInt = (x, max = 50000) => (
      x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x))
        ? Math.max(0, Math.min(max, Math.round(Number(x))))
        : null
    );
    out[cleanKey] = {
      demosCount,
      ctRounds: capInt(v.ctRounds),
      ctWins: optCapInt(v.ctWins),
      ctKills: capInt(v.ctKills),
      ctDeaths: capInt(v.ctDeaths),
      ctDmg: capInt(v.ctDmg, 2000000),
      tRounds: capInt(v.tRounds),
      tWins: optCapInt(v.tWins),
      tKills: capInt(v.tKills),
      tDeaths: capInt(v.tDeaths),
      tDmg: capInt(v.tDmg, 2000000),
    };
  }
  return Object.keys(out).length ? out : null;
}

async function handlePersonalMapAdviceRequest(req, res, next) {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }

    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const personalMatches = sanitizePersonalMatchesInput(payload.personalMatches);
    const mode = personalMapAdviceEngine.normalizeModeFilter(payload.mode);
    const rawCalib = payload.playerCalibration && typeof payload.playerCalibration === 'object'
      ? payload.playerCalibration
      : null;
    const calibration = rawCalib ? (sanitizePlayerCalibrationContext(rawCalib) || rawCalib) : null;
    const precomputedSideSplitsByMap = sanitizeSideSplitsByMapInput(payload.sideSplitsByMap);

    const mapAdvice = personalMapAdviceEngine.computePersonalMapPickBanAdvice({
      matches: personalMatches,
      mode,
      calibration,
      precomputedSideSplitsByMap,
      playerIdentity: {
        name: auth.player?.name || '',
        steamId: auth.player?.steamId || auth.player?.steamId64 || '',
      },
      locale,
    });

    res.json({ ok: true, mapAdvice });
  } catch (err) {
    next(err);
  }
}

app.post('/api/personal/map-advice', handlePersonalMapAdviceRequest);
app.post('/api/player/map-advice', handlePersonalMapAdviceRequest);

app.post('/api/player/personal-summary', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.role === 'public_user' || !auth.isLobbyMember) {
      throw createError(tServer(auth.locale, 'publicLobbyForbidden'), 403);
    }
    if (auth.mustChangePassword) {
      throw createError('لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.', 403);
    }
    const payload = req.body || {};
    if (typeof payload.enabled !== 'boolean') {
      throw createError('وضعیت نمایش عمومی (enabled) باید مشخص شود.', 400);
    }
    const result = await savePersonalSummaryForPlayer(auth.player.id, {
      enabled: payload.enabled,
      summary: payload.summary,
      clear: Boolean(payload.clear),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.get('/api/player/goal', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const result = await loadPlayerGoalForPlayer(auth.player.id, auth.locale);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/goal', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(auth.locale, 'mustChangePassword'), 403);
    }
    const payload = req.body?.goal !== undefined ? req.body.goal : (req.body || {});
    const result = await savePlayerGoalForPlayer(auth.player.id, payload, auth.locale);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/player/goal', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(auth.locale, 'mustChangePassword'), 403);
    }
    const result = await savePlayerGoalForPlayer(auth.player.id, { clear: true }, auth.locale);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/goal/evaluate', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const locale = auth.locale || resolveRequestLocale(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    const loaded = await loadPlayerGoalForPlayer(auth.player.id, locale);
    const goal = loaded?.goal;
    if (!goal || !goal.text) {
      return res.json({ ok: true, evaluated: false, skipReason: 'no_active_goal', goal: null });
    }
    if (goal.source === 'group') {
      return res.json({ ok: true, evaluated: false, skipReason: 'source_mismatch', goal });
    }
    if (goal.metricKey === 'custom') {
      return res.json({ ok: true, evaluated: false, skipReason: 'custom_metric', goal });
    }

    const matchBody = req.body?.match && typeof req.body.match === 'object' ? req.body.match : {};
    const matchKey = clean(matchBody.id || req.body?.matchId || '', 120);
    const mapLabel = clean(matchBody.mapName || '', 40);
    const rawStats = matchBody.stats && typeof matchBody.stats === 'object' ? matchBody.stats : {};
    const sanitizedStats = {
      kills: rawStats.kills != null ? num(rawStats.kills) : null,
      deaths: rawStats.deaths != null ? num(rawStats.deaths) : null,
      assists: rawStats.assists != null ? num(rawStats.assists) : null,
      hs: rawStats.hs != null ? Math.min(100, num(rawStats.hs)) : null,
      hsPct: rawStats.hsPct != null ? Math.min(100, num(rawStats.hsPct)) : null,
      adr: rawStats.adr != null ? num(rawStats.adr) : null,
      ef: rawStats.ef != null ? num(rawStats.ef) : null,
      ud: rawStats.ud != null ? num(rawStats.ud) : null,
    };

    let primaryDoc = null;
    let secondaryDoc = null;
    let reportDoc = null;
    const rawJobId = String(req.body?.demoJobId || '').trim();
    if (rawJobId) {
      const jobId = validateDemoJobId(rawJobId);
      const job = await getOrRestoreDemoJob(jobId);
      if (job && job.status === 'ready') {
        assertDemoJobAccess(job, auth);
        const primaryPath = job.overviewPath || job.matchPath;
        const secondaryPath = job.deepPath || job.rawPath;
        if (primaryPath && isPathInsideDir(primaryPath, job.dir)) {
          primaryDoc = safeJson(await fs.promises.readFile(primaryPath, 'utf8').catch(() => ''), null);
        }
        if (secondaryPath && isPathInsideDir(secondaryPath, job.dir)) {
          secondaryDoc = safeJson(await fs.promises.readFile(secondaryPath, 'utf8').catch(() => ''), null);
        }
        if (job.reportPath && isPathInsideDir(job.reportPath, job.dir)) {
          reportDoc = safeJson(await fs.promises.readFile(job.reportPath, 'utf8').catch(() => ''), null);
        }
      }
    } else if (matchBody.demoArchive?.overviewFileId && isValidDriveFileId(matchBody.demoArchive.overviewFileId)) {
      const driveToken = extractPersonalDriveAccessToken(req);
      if (driveToken) {
        const reqCache = new Map();
        primaryDoc = await downloadPersonalDriveJsonFile(driveToken, matchBody.demoArchive.overviewFileId, reqCache).catch(() => null);
        if (primaryDoc) {
          const isOv = primaryDoc.contract === 'cs2-ai-overview';
          const [sec, rep] = await Promise.all([
            isOv && isValidDriveFileId(matchBody.demoArchive.deepFileId)
              ? downloadPersonalDriveJsonFile(driveToken, matchBody.demoArchive.deepFileId, reqCache).catch(() => null)
              : Promise.resolve(null),
            isValidDriveFileId(matchBody.demoArchive.reportFileId)
              ? downloadPersonalDriveJsonFile(driveToken, matchBody.demoArchive.reportFileId, reqCache).catch(() => null)
              : Promise.resolve(null),
          ]);
          if (isOv && sec && !verifyAiPairConsistency(primaryDoc, sec).ok) {
            primaryDoc = null;
          } else {
            secondaryDoc = sec;
            reportDoc = rep;
          }
        }
      }
    }

    let pm = null;
    if (primaryDoc) {
      try {
        const insights = computeDossierCoachingInsights(primaryDoc, [auth.player], [], '', secondaryDoc, reportDoc, locale);
        pm = resolvePersonalMetricsFromInsights(
          insights,
          primaryDoc,
          { ...auth.player, steamPlayerName: clean(req.body?.steamPlayerName || matchBody.steamPlayerName || '', 60) },
          { stats: sanitizedStats },
          reportDoc
        );
      } catch {
        pm = null;
      }
    }

    const effectiveMatchSource = (primaryDoc || matchBody.source === 'demo') ? 'demo' : 'personal';
    const evalOut = evaluateSingleGoalAgainstMatch({
      goal,
      matchKey,
      mapLabel,
      playerStatRow: sanitizedStats,
      playerCoachingMetrics: pm,
      matchSource: effectiveMatchSource,
      locale,
    });

    if (!evalOut.evaluated || !evalOut.evaluation) {
      return res.json({ ok: true, evaluated: false, skipReason: evalOut.skipReason || 'metric_unavailable', goal });
    }

    const saved = await savePlayerGoalForPlayer(auth.player.id, {
      ...goal,
      evaluation: evalOut.evaluation,
    }, locale);
    res.json({ ok: true, evaluated: true, goal: saved.goal, evaluation: evalOut.evaluation });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/change-password', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const auth = await requirePlayerAuth(req);
    if (auth.authType === 'firebase' || auth.role === 'public_user' || !auth.isLobbyMember) {
      throw createError(tServer(auth.locale, 'publicLobbyForbidden'), 403);
    }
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

    const remember = Boolean(auth.remember);
    const token = signPlayerToken(auth.player.id, { remember });
    setPlayerSessionCookie(res, req, token, { remember });
    res.json({
      ok: true,
      token,
      remember,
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

app.post('/api/player/update-profile', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.role === 'public_user' || !auth.isLobbyMember || isSyntheticPublicUserId(auth.player?.id)) {
      throw createError(tServer(auth.locale, 'publicLobbyForbidden'), 403);
    }
    if (auth.mustChangePassword) {
      throw createError('لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.', 403);
    }
    const targetPlayerId = String(auth.player.id);
    const name = clean(req.body?.name, 60);
    if (!name || name.length < 2) {
      throw createError('نام بازیکن باید حداقل ۲ کاراکتر باشد.', 400);
    }
    const removeImage = Boolean(req.body?.removeImage);
    const rawImage = typeof req.body?.image === 'string' ? req.body.image.trim() : '';
    if (rawImage) {
      if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(rawImage)) {
        throw createError('فرمت تصویر نامعتبر است. لطفاً فایل PNG، JPG یا WebP انتخاب کنید.', 400);
      }
      if (rawImage.length > 4_000_000) {
        throw createError('حجم تصویر انتخاب‌شده زیاد است؛ لطفاً تصویر کوچک‌تری انتخاب کنید.', 413);
      }
    }

    const token = await getServiceAccessToken();
    let updatedImage = String(auth.player.image || '');
    if (token) {
      if (!sheetsBootstrapped) {
        await ensureTabsAndSetup(token);
        sheetsBootstrapped = true;
      }
      const rowsRes = await sheetsFetch(token, `/values/${encodeURIComponent('Players!A:E')}`);
      const rows = rowsRes.values || [];
      let foundRowIndex = -1;
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][0] || '') === targetPlayerId) {
          foundRowIndex = i;
          break;
        }
      }
      if (foundRowIndex < 0) {
        throw createError('اطلاعات بازیکن یافت نشد.', 404);
      }
      const existingRow = rows[foundRowIndex];
      if (removeImage) {
        updatedImage = '';
      } else if (rawImage) {
        updatedImage = await uploadImageToDrive(token, rawImage);
      } else {
        updatedImage = String(existingRow[3] || '');
      }
      const rowNum = foundRowIndex + 1;
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`Players!A${rowNum}:E${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[targetPlayerId, name, String(existingRow[2] || ''), updatedImage, String(existingRow[4] || new Date().toISOString())]],
          }),
        }
      );
    } else {
      const idx = memoryStore.players.findIndex((p) => String(p.id) === targetPlayerId);
      if (idx < 0) {
        throw createError('اطلاعات بازیکن یافت نشد.', 404);
      }
      if (removeImage) {
        updatedImage = '';
      } else if (rawImage) {
        updatedImage = rawImage;
      } else {
        updatedImage = String(memoryStore.players[idx].image || '');
      }
      memoryStore.players[idx] = {
        ...memoryStore.players[idx],
        name,
        image: updatedImage,
      };
    }

    const freshData = await loadCurrentAppData();
    const updatedPlayer = (freshData.players || []).find((p) => String(p.id) === targetPlayerId) || {
      id: targetPlayerId,
      name,
      teamId: String(auth.player.teamId || ''),
      image: updatedImage,
      username: auth.player.username || '',
    };

    res.json({
      ok: true,
      player: {
        id: String(updatedPlayer.id),
        name: clean(updatedPlayer.name, 60),
        teamId: String(updatedPlayer.teamId || ''),
        image: String(updatedPlayer.image || ''),
        username: updatedPlayer.username || auth.player.username || '',
        mustChangePassword: false,
      },
      data: freshData,
    });
  } catch (err) {
    next(err);
  }
});

function normalizeResponseStyle(raw) {
  const s = clean(raw || 'coach', 16).toLowerCase();
  return s === 'simple' ? 'simple' : 'coach';
}

function buildResponseStyleInstruction(responseStyle, locale = 'fa') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const langMeta = getServerLocaleMeta(norm);
  if (norm === 'fa') {
    if (responseStyle === 'simple') {
      return [
        'TERMINOLOGY MODE = SIMPLE (ساده):',
        '- Use clear, everyday Persian accessible to a newer CS2 player. Avoid raw tick numbers, formulas, and heavy jargon unless briefly translated in plain words (e.g., explain trade as «انتقام گرفتن سریع از کیلِ هم‌تیمی» or ADR as «میانگین دمیج در هر راند»).',
        '- IMPORTANT: `simple` adjusts terminology depth ONLY — do NOT force shorter or longer answers; match length naturally to the question itself.',
      ].join('\n');
    }
    return [
      'TERMINOLOGY MODE = COACH (تخصصی):',
      '- Use crisp, technical Tier-1 CS2 coaching Persian (exact terms like KAST, opening duel, trade window, anti-eco, post-plant, CT/T side split, buy tier, map callout) and exact denominators/sample sizes when present.',
      '- IMPORTANT: `coach` adjusts terminology depth ONLY — match length and depth naturally to the question itself; never pad a quick numeric question with filler.',
    ].join('\n');
  }

  if (responseStyle === 'simple') {
    return [
      `TERMINOLOGY MODE = SIMPLE (${langMeta.languageName}):`,
      `- Use clear, everyday ${langMeta.languageName} accessible to a newer CS2 player. Avoid raw tick numbers, formulas, and heavy jargon unless briefly translated in plain words (e.g., explain trade as "quickly avenging a teammate's death" or ADR as "average damage per round").`,
      '- IMPORTANT: `simple` adjusts terminology depth ONLY — do NOT force shorter or longer answers; match length naturally to the question itself.',
    ].join('\n');
  }
  return [
    `TERMINOLOGY MODE = COACH (${langMeta.languageName}):`,
    `- Use crisp, technical Tier-1 CS2 coaching ${langMeta.languageName} (exact terms like KAST, opening duel, trade window, anti-eco, post-plant, CT/T side split, buy tier, map callout) and exact denominators/sample sizes when present.`,
    '- IMPORTANT: `coach` adjusts terminology depth ONLY — match length and depth naturally to the question itself; never pad a quick numeric question with filler.',
  ].join('\n');
}

function buildAdaptiveChatPolicyInstructions(locale = 'fa', dataSource = 'group') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const langMeta = getServerLocaleMeta(norm);
  const isPersonalOnly = dataSource === 'personal';
  if (norm === 'fa') {
    return [
      '۰. تشخیص خودکار نیت سؤال، قالب آزاد و طول تطبیقی (ممنوعیت قالب ثابت):',
      '- هیچ قالب ثابت، تعداد بولت اجباری یا شابلون تکراری (مثل کارت + ۳ نکته + ۱ تمرین) برای همهٔ سؤال‌ها ندارید. طول پاسخ (کوتاه ۱–۲ خطی تا تحلیل عمیق) را صرفاً بر اساس نیت واقعی سؤال و پیوستگی مکالمه تعیین کنید:',
      '  • سؤال سریع/عددی (مثلاً «چند تا هدشات زدم؟»): ۱ تا ۲ خط متن ساده + عدد دقیق و منبع. بدون تیتر، جدول یا توصیهٔ تمرینی اضافه.',
      isPersonalOnly
        ? '  • مقایسه (مثلاً «CT بهترم یا T؟» یا «اینفرنو بهترم یا میراژ؟»): جدول/مقایسهٔ کوتاه و شفاف + ۱ جمله جمع‌بندی.'
        : '  • مقایسه (مثلاً «CT بهترم یا T؟» یا «لابی ۵v۵ یا استیم شخصی؟»): جدول/مقایسهٔ کوتاه و شفاف + ۱ جمله جمع‌بندی.',
      '  • بررسی یک راند خاص (مثلاً «راند ۱۴ چی شد؟»): تایم‌لاین کوتاه چندخطی (خرید ← درگیری ← چرخش ← پایان). بدون تحلیل کل مسابقه.',
      '  • چرایی/عیب‌یابی (مثلاً «چرا انقدر مردم؟»): علت اصلی مستند در خط اول + ۲ تا ۳ شاهد عددی واقعی (راند/سلاح/منطقه مپ) + حداکثر ۱ اصلاح مشخص در صورت ارتباط.',
      '  • درخواست تمرین/بهبود: ۱ تا ۳ تمرین عملی با موقعیت اجرا و معیار سنجش. بدون کپی کردن کل اسکوربورد.',
      '  • تصمیم‌گیری/تاکتیک (مثلاً «کدوم مپ رو پیک بدیم؟»): پیشنهاد مستقیم در خط اول + دلیل عددی + ریسک یا جایگزین.',
      '  • خلاصه/روایت بازی: متن روان و گزارشگرگونه + ۱ تا ۲ لحظهٔ کلیدی.',
      '  • سؤال باز/مبهم (مثلاً «بازیم چطور بود؟» یا «چه خبر؟»): به‌جای مقالهٔ بلند از تمام زاویه‌ها، مستقیماً با **مهم‌ترین نکتهٔ واقعی** شروع کنید.',
      '- قانون اولویت‌بندی «مهم‌ترین نکته» در سؤال‌های باز:',
      isPersonalOnly
        ? [
            '  (۱) تغییر محسوس نسبت به خط پایهٔ خود بازیکن (`trends`، اختلاف شدید CT/T در `side_splits`) یا قوی‌ترین برتری/شکاف در `personalSteamWorkspace.rankBenchmark` (`currentTierLabel` در برابر `nextTierLabel`).',
            '  (۲) اهرم اثرگذار روی نتیجهٔ مسابقه (باخت راندهای `5v4`، `anti_eco_loss`، کلاچ یا راندهای `turning_points`)، مزیت پیک/بن در `mapPickBanAdvice` یا نقاط داغ مرگ تکراری در `radarHotspots`.',
            '  (۳) کفایت و اطمینان داده (هرگز روی نمونهٔ کوچک یا `insufficient_data` حکم کلی ندهید؛ اگر دمو نیست از آمار اسکوربورد انتخاب کنید).',
          ].join('\n')
        : [
            '  (۱) ناهنجاری یا تغییر محسوس نسبت به خود بازیکن (مثلاً افت/بهبود در `trends`، اختلاف شدید CT/T در `side_splits` یا تفاوت `dualSourceComparison`).',
            '  (۲) اهرم اثرگذار روی نتیجهٔ مسابقه (باخت راندهای `5v4`، `anti_eco_loss`، کلاچ یا راندهای `turning_points`).',
            '  (۳) کفایت و اطمینان داده (هرگز روی نمونهٔ کوچک حکم کلی ندهید؛ اگر دمو نیست از آمار اسکوربورد انتخاب کنید).',
          ].join('\n'),
      '- پیوستگی مکالمه و منع تکرار: اگر تاریخچهٔ گفت‌وگو دربارهٔ یک مسابقه، راند یا موضوع مشخص است و سؤال بعدی کوتاه است (مثلاً «چرا باختیم؟» یا «بیشتر بگو»)، همان زمینهٔ فعال را حفظ کنید. آمار، جمله یا توصیه‌ای را که در پیام‌های قبلی گفته‌اید دوباره تکرار نکنید و مستقیم وارد زاویهٔ جدید شوید.',
    ].join('\n');
  }

  return [
    `0. Intent Detection, Flexible Format, and Adaptive Length (Write exclusively in natural ${langMeta.languageName}; no rigid templates):`,
    '- Never force a fixed template, bullet quota, or repetitive layout across all questions. Match response length (1–2 direct lines up to deep tactical breakdown) strictly to real user intent and conversation context:',
    '  * Quick factual/numeric question (e.g., "How many headshots did I get?"): 1–2 plain lines with the exact number and source. No extra headings, tables, or drills.',
    isPersonalOnly
      ? '  * Comparison (e.g., "Am I better on CT or T?" or "Inferno vs Mirage?"): compact, clear comparison table + 1 summary sentence.'
      : '  * Comparison (e.g., "Am I better on CT or T?" or "5v5 lobby vs personal Steam?"): compact, clear comparison table + 1 summary sentence.',
    '  * Single round breakdown (e.g., "What happened in round 14?"): short chronological timeline (buy -> duel -> rotation -> end). Do not summarize the whole match.',
    '  * Why/diagnosis (e.g., "Why did I die so much?"): lead with the primary documented cause + 2–3 exact numeric pieces of evidence (round/weapon/map area) + at most 1 concrete fix if relevant.',
    '  * Practice/improvement request: 1–3 actionable drills with execution context and measurable target. Do not copy the entire scoreboard.',
    '  * Tactical/pick-ban decision (e.g., "Which map should we pick?"): direct recommendation in line 1 + numeric reason + risk or alternative.',
    '  * Match recap/narrative: smooth, broadcast-style summary + 1–2 decisive moments.',
    '  * Open/broad question (e.g., "How did I play?"): instead of writing a long essay covering every angle, start immediately with the SINGLE highest-signal insight.',
    isPersonalOnly
      ? [
          '  * Priority order for "highest-signal insight" in `solo_pro` open questions:',
          '    (1) Personal baseline shifts or CT/T contrast (`trends`, `side_splits`), OR top rank benchmark gap/strength in `personalSteamWorkspace.rankBenchmark` (`currentTierLabel` vs `nextTierLabel`).',
          '    (2) High-leverage round swing (`5v4`, `anti_eco_loss`, clutches, `turning_points`), Premier/FACEIT veto edge in `mapPickBanAdvice`, or recurring death hotspots in `radarHotspots`.',
          '    (3) Sample sufficiency & confidence (never generalize from tiny or `insufficient_data` samples; if no demo is attached, rely on recorded scoreboard stats).',
        ].join('\n')
      : [
          '  * Priority order for "highest-signal insight" on open questions:',
          '    (1) Notable shift or anomaly relative to the player’s own baseline (`trends`, sharp CT/T contrast in `side_splits`, or `dualSourceComparison`).',
          '    (2) High-leverage round swing affecting match outcome (`5v4` losses, `anti_eco_loss`, clutches, or `turning_points`).',
          '    (3) Sample sufficiency & confidence (never generalize from tiny samples; if no demo is attached, use scoreboard stats).',
        ].join('\n'),
    '- Conversation continuity & anti-repetition: if prior chat turns focus on a specific match, round, or topic and the follow-up is short ("Why did we lose?", "Tell me more"), keep that active context. Never repeat stats, phrasing, or drills already stated in prior assistant turns — move straight into a new angle.',
  ].join('\n');
}

const VALID_RESPONSE_SHAPES = new Set(['text', 'comparison', 'timeline', 'plan', 'recap']);
const VALID_FOLLOWUP_REQUIRES = new Set([
  'any',
  'group_matches',
  'personal_matches',
  'dual_source',
  'demo',
  'turning_points',
  'economy',
  'clutches',
  'side_splits',
  'lobby_analysis',
  'trends',
  'rank_benchmark',
  'map_advice',
  'radar_hotspots',
]);

function normalizeResponseShape(raw) {
  const s = clean(raw || 'text', 24).toLowerCase();
  return VALID_RESPONSE_SHAPES.has(s) ? s : 'text';
}

function buildChatAvailableDataFlags(contextObj = {}) {
  const isSoloPro = contextObj?.coachingMode === 'solo_pro' || contextObj?.dataSource === 'personal';
  const demoCoaching = contextObj?.scopedMatchDemoCoaching || null;
  const hasScopedDemo = Boolean(demoCoaching);
  const hasAnyArchive = Array.isArray(contextObj?.demoArchives) && contextObj.demoArchives.length > 0;
  const qStatus = demoCoaching?.quality_status || demoCoaching?.quality?.status || '';
  const demoReliable = Boolean(
    hasScopedDemo && (demoCoaching?.round_derived_metrics_reliable === true || qStatus === 'valid')
  );
  const groupMatchesCount = isSoloPro ? 0 : num(contextObj?.siteStatsTotals?.totalMatches);
  const personalMatchesCount = num(contextObj?.personalSteamWorkspace?.totalPersonalMatches);
  const dualStatus = isSoloPro ? '' : (contextObj?.dualSourceComparison?.status || '');
  const groupTrendsOk = !isSoloPro && contextObj?.currentPlayerGroup?.trends?.status && contextObj.currentPlayerGroup.trends.status !== 'insufficient_data';
  const personalTrendsOk = contextObj?.personalSteamWorkspace?.trends?.status && contextObj.personalSteamWorkspace.trends.status !== 'insufficient_data';
  const lobbyOk = !isSoloPro && contextObj?.lobbyState?.lobbyAnalysis?.status && contextObj.lobbyState.lobbyAnalysis.status !== 'insufficient_data';
  const teamsReport = Array.isArray(demoCoaching?.teams_tactical_report) ? demoCoaching.teams_tactical_report : [];

  const rankBench = contextObj?.personalSteamWorkspace?.rankBenchmark || null;
  const hasRankBenchmark = Boolean(rankBench && Array.isArray(rankBench.metrics) && rankBench.metrics.some((m) => m?.status !== 'insufficient_data'));
  const mapAdvice = contextObj?.personalSteamWorkspace?.mapPickBanAdvice || null;
  const hasMapAdvice = Boolean(mapAdvice && Array.isArray(mapAdvice.rankedMaps) && mapAdvice.rankedMaps.length > 0);
  const rh = contextObj?.personalSteamWorkspace?.radarHotspots || null;
  const hasRadarHotspots = Boolean(
    contextObj?.activeScope?.radarFocus ||
    (rh && (rh.topDeathZones?.length || rh.topKillZones?.length || rh.topPlantZones?.length)) ||
    demoCoaching?.focused_player_coaching?.callouts?.deathHotspots?.length ||
    demoCoaching?.focused_player_coaching?.callouts?.killHotspots?.length ||
    demoCoaching?.map_callouts_overview?.top_match_death_areas?.length
  );

  const hasTurningPoints = Boolean(
    hasScopedDemo && Array.isArray(demoCoaching?.turning_points) && demoCoaching.turning_points.length > 0
  );
  const econObj = demoCoaching?.economy_overview || demoCoaching?.economy_breakdown || null;
  const covEconStatus = demoCoaching?.data_coverage_and_limits?.economy_status || demoCoaching?.coverage?.economy?.status || '';
  const hasEconomy = Boolean(
    hasScopedDemo && (
      (econObj && econObj.status && econObj.status !== 'unavailable') ||
      (covEconStatus === 'available' || covEconStatus === 'partial') ||
      teamsReport.some((t) => t?.economySummary && t.economySummary.status !== 'unavailable')
    )
  );
  const tacObj = demoCoaching?.tactical_overview || demoCoaching?.tactical_metrics || null;
  const hasClutches = Boolean(
    demoReliable && (
      (tacObj && tacObj.status && tacObj.status !== 'unavailable') ||
      teamsReport.some((t) => t?.tacticalSummary?.clutches && t.tacticalSummary.clutches.status !== 'unavailable')
    )
  );
  const fpc = demoCoaching?.focused_player_coaching || null;
  const hasSideSplits = Boolean(
    (demoReliable && (
      fpc?.side_splits ||
      (fpc?.ct && fpc?.t) ||
      teamsReport.some((t) => Boolean(t?.sideSplitsV2 || (t?.ctSide && t?.tSide))) ||
      demoCoaching?.team_splits ||
      demoCoaching?.ct_vs_t_summary
    )) ||
    (contextObj?.personalSteamWorkspace?.demoSummarySnapshot?.ctSide?.rounds > 0 && contextObj?.personalSteamWorkspace?.demoSummarySnapshot?.tSide?.rounds > 0)
  );

  let dataConfidence = 'none';
  if (hasScopedDemo) {
    dataConfidence = demoReliable ? 'full_demo' : 'limited_demo';
  } else if ((hasAnyArchive && contextObj?.activeScope?.mode !== 'match') || hasRadarHotspots) {
    dataConfidence = 'limited_demo';
  } else if (groupMatchesCount > 0 || personalMatchesCount > 0) {
    dataConfidence = 'scoreboard_only';
  }

  return {
    flags: {
      any: true,
      group_matches: groupMatchesCount > 0,
      personal_matches: personalMatchesCount > 0,
      dual_source: !isSoloPro && (dualStatus === 'available' || dualStatus === 'limited'),
      demo: hasScopedDemo || hasAnyArchive || hasRadarHotspots,
      turning_points: hasTurningPoints,
      economy: hasEconomy,
      clutches: hasClutches,
      side_splits: hasSideSplits,
      lobby_analysis: !isSoloPro && Boolean(lobbyOk),
      trends: Boolean(groupTrendsOk || personalTrendsOk),
      rank_benchmark: hasRankBenchmark,
      map_advice: hasMapAdvice,
      radar_hotspots: hasRadarHotspots,
    },
    dataConfidence,
  };
}

function sanitizeAndValidateFollowUps(rawFollowUps, availableFlags = {}, suppress = false) {
  if (suppress || !Array.isArray(rawFollowUps)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawFollowUps) {
    if (out.length >= 3) break;
    if (!item || typeof item !== 'object') continue;
    const label = clean(item.label, 64);
    const prompt = clean(item.prompt || item.label, 240);
    const reqKeyRaw = clean(item.requiresData || 'any', 32).toLowerCase();
    const requiresData = VALID_FOLLOWUP_REQUIRES.has(reqKeyRaw) ? reqKeyRaw : 'any';
    if (!label || !prompt) continue;
    if (!availableFlags[requiresData]) continue;
    const norm = label.toLowerCase().replace(/\s+/g, ' ').trim();
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push({ label, prompt, requiresData });
  }
  return out;
}

function buildProactiveChatOpener(contextObj = {}, locale = 'fa') {
  const norm = normalizeServerLocale(locale || contextObj?.locale) || 'fa';
  const dc = contextObj?.scopedMatchDemoCoaching || null;
  if (dc) {
    const qStatus = dc.quality_status || dc.quality?.status || '';
    const demoReliable = Boolean(dc.round_derived_metrics_reliable === true || qStatus === 'valid');
    const tp = Array.isArray(dc.turning_points) ? dc.turning_points[0] : null;
    if (tp && tp.round_number) {
      return tServer(norm, 'chatProactiveTurningPoint', { round: tp.round_number });
    }
    const teamsReport = Array.isArray(dc.teams_tactical_report) ? dc.teams_tactical_report : [];
    const teamsAdv = teamsReport.length
      ? teamsReport.map((t) => t?.tacticalSummary).filter(Boolean)
      : (Array.isArray(dc?.tactical_metrics?.by_team) ? dc.tactical_metrics.by_team : []);
    if (demoReliable && teamsAdv.length) {
      const lostAdv = teamsAdv.find((t) => num(t?.man_advantage?.opportunities_5v4) >= 3 && num(t?.man_advantage?.wins_5v4) < num(t?.man_advantage?.opportunities_5v4));
      if (lostAdv) {
        const lostCount = num(lostAdv.man_advantage.opportunities_5v4) - num(lostAdv.man_advantage.wins_5v4);
        if (lostCount >= 2) {
          return tServer(norm, 'chatProactive5v4', { count: lostCount });
        }
      }
    }
    const econRows = teamsReport.length
      ? teamsReport.map((t) => t?.economySummary).filter(Boolean)
      : (Array.isArray(dc?.economy_breakdown?.by_team) ? dc.economy_breakdown.by_team : []);
    const antiEco = econRows.find((t) => num(t?.anti_eco_losses) >= 1) || null;
    if (antiEco) {
      return tServer(norm, 'chatProactiveAntiEco', { count: num(antiEco.anti_eco_losses) });
    }
  }

  const dualHighlight = (norm === 'fa'
    ? contextObj?.dualSourceComparison?.highlights_fa?.[0]
    : contextObj?.dualSourceComparison?.highlights?.[0])
    || contextObj?.dualSourceComparison?.highlights?.[0]
    || contextObj?.dualSourceComparison?.highlights_fa?.[0]
    || '';
  if (dualHighlight && contextObj?.dualSourceComparison?.status !== 'insufficient_data') {
    return clean(dualHighlight, 150);
  }

  const trends = contextObj?.currentPlayerGroup?.trends || contextObj?.personalSteamWorkspace?.trends || null;
  if (trends && trends.status !== 'insufficient_data' && (trends.overall_momentum_code || trends.overall_momentum)) {
    const momentumCode = trends.overall_momentum_code || (
      trends.overall_momentum === 'افت' ? 'declining'
      : trends.overall_momentum === 'بهبود' ? 'improving'
      : 'steady'
    );
    if (momentumCode === 'declining' && Array.isArray(trends.declining_metrics) && trends.declining_metrics.length) {
      return tServer(norm, 'chatProactiveTrendDecline');
    }
    if (momentumCode === 'improving' && Array.isArray(trends.improving_metrics) && trends.improving_metrics.length) {
      return tServer(norm, 'chatProactiveTrendImprove');
    }
  }

  const isSoloPro = contextObj?.coachingMode === 'solo_pro' || contextObj?.dataSource === 'personal';
  if (isSoloPro) {
    const topDeathZone = contextObj?.personalSteamWorkspace?.radarHotspots?.topDeathZones?.[0] || null;
    if (topDeathZone && topDeathZone.zone && topDeathZone.count >= 2) {
      return tServer(norm, 'chatProactiveRadarHotspot', {
        zone: topDeathZone.zone,
        map: topDeathZone.mapName || 'CS2',
        count: topDeathZone.count,
      });
    }
    const bench = contextObj?.personalSteamWorkspace?.rankBenchmark || null;
    const gapKey = bench?.summary?.biggestGapToNextTier || '';
    const gapMetric = gapKey && Array.isArray(bench?.metrics)
      ? bench.metrics.find((m) => m?.key === gapKey && m.status !== 'insufficient_data')
      : null;
    if (gapMetric) {
      const metricLabels = norm === 'fa'
        ? {
            adr: 'ADR',
            kd_ratio: 'K/D',
            headshot_pct: 'HS%',
            utility_dmg_per_game: 'آسیب یوتیلیتی',
            kast_pct: 'KAST%',
            opening_duel_win_pct: 'برد دوئل اپنینگ',
            early_death_pct: 'مرگ زودرس',
            untraded_death_pct: 'مرگ بدون ترید',
            clutch_win_pct: 'برد کلاچ',
          }
        : {
            adr: 'ADR',
            kd_ratio: 'K/D',
            headshot_pct: 'HS%',
            utility_dmg_per_game: 'Utility DMG',
            kast_pct: 'KAST%',
            opening_duel_win_pct: 'Opening Win%',
            early_death_pct: 'Early Death%',
            untraded_death_pct: 'Untraded Death%',
            clutch_win_pct: 'Clutch Win%',
          };
      const unitSuffix = gapMetric.unit === '%' ? '%' : '';
      return tServer(norm, 'chatProactiveRankGap', {
        tier: bench.nextTierLabel || bench.currentTierLabel || 'Rank',
        metric: metricLabels[gapMetric.key] || gapMetric.key,
        val: gapMetric.playerValue != null ? `${gapMetric.playerValue}${unitSuffix}` : '—',
        target: gapMetric.nextTierTarget != null ? `${gapMetric.nextTierTarget}${unitSuffix}` : (gapMetric.currentTierTarget != null ? `${gapMetric.currentTierTarget}${unitSuffix}` : '—'),
      });
    }
    const soloPick = contextObj?.personalSteamWorkspace?.mapPickBanAdvice?.firstPick || null;
    const soloWr = soloPick?.smoothedWinRatePct ?? soloPick?.winRatePct ?? null;
    if (soloPick && soloPick.games >= 2 && soloWr != null) {
      return tServer(norm, 'chatProactiveSoloPick', {
        map: soloPick.mapName,
        games: soloPick.games,
        winRate: Math.round(soloWr),
      });
    }
    return null;
  }

  const topPickA = contextObj?.lobbyState?.lobbyAnalysis?.pick_ban_recommendations?.team_a?.suggested_picks?.[0];
  if (topPickA && topPickA.games >= 3 && topPickA.win_rate_pct !== null) {
    return tServer(norm, 'chatProactiveTopPick', {
      map: topPickA.map_name,
      games: topPickA.games,
      winRate: topPickA.win_rate_pct,
    });
  }

  return null;
}

app.post('/api/ai/player-analysis', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const localeMeta = getServerLocaleMeta(locale);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    checkAiRateLimit(req, locale);
    const payload = req.body || {};
    const playerId = clean(payload.playerId, 80);
    const categoryId = clean(payload.categoryId, 80);
    const mapId = clean(payload.mapId, 80);
    const rawDataSource = clean(payload.dataSource || 'group', 16).toLowerCase();
    let dataSource = ['group', 'personal', 'both'].includes(rawDataSource) ? rawDataSource : 'group';
    if (auth.role === 'public_user' || !auth.isLobbyMember) {
      if (String(playerId) !== String(auth.player.id)) {
        throw createError(tServer(locale, 'personalAnalysisOwnOnly'), 403);
      }
      dataSource = 'personal';
    }
    const coachingMode = dataSource === 'personal' ? 'solo_pro' : dataSource === 'both' ? 'dual_compare' : 'lobby_5v5';
    const responseStyle = normalizeResponseStyle(payload.responseStyle);
    const force = Boolean(payload.force);
    if (!playerId) throw createError(tServer(locale, 'playerIdRequired'), 400);

    if (dataSource !== 'group' && String(playerId) !== String(auth.player.id)) {
      throw createError(tServer(locale, 'personalAnalysisOwnOnly'), 403);
    }

    const personalMatchesAll = dataSource !== 'group' ? sanitizePersonalMatchesInput(payload.personalMatches) : [];
    const personalDriveToken = dataSource !== 'group' && typeof payload.personalDriveToken === 'string'
      ? payload.personalDriveToken.trim().slice(0, 2048)
      : '';
    const playerCalibration = sanitizePlayerCalibrationContext(payload.playerCalibration);

    const cacheKey = dataSource === 'group' && !playerCalibration ? `analysis:v5:${playerId}:${categoryId}:${mapId}:group:${responseStyle}:${locale}` : '';
    const qKeyAnalysis = resolveUserQuotaKey(auth);
    const useSiteQuotaOnce = Boolean(payload.useSiteQuotaOnce);
    const userByokAnalysis = useSiteQuotaOnce
      ? { active: false, apiKey: '', maskedKey: '' }
      : resolveUserByokForKey(qKeyAnalysis);
    if (cacheKey && !force && aiCache.has(cacheKey)) {
      return res.json({ ...aiCache.get(cacheKey), cached: true, quota: getUserQuotaSnapshot({ uid: qKeyAnalysis, byokActive: useSiteQuotaOnce ? getUserByokMeta(qKeyAnalysis).enabled : userByokAnalysis.active }) });
    }

    if (cacheKey && !force && aiInFlight.has(cacheKey)) {
      const sharedResult = await aiInFlight.get(cacheKey);
      return res.json({ ...sharedResult, cached: true, quota: getUserQuotaSnapshot({ uid: qKeyAnalysis, byokActive: useSiteQuotaOnce ? getUserByokMeta(qKeyAnalysis).enabled : userByokAnalysis.active }) });
    }

    const analysisQuotaRes = checkAndConsumeUserQuota({
      uid: qKeyAnalysis,
      kind: 'aiAnalyses',
      byokActive: userByokAnalysis.active,
      ignoreSavedByok: useSiteQuotaOnce,
      locale,
    });

    const workPromise = (async () => {
      const data = auth.data || (await loadCurrentAppData());
      const targetPlayer = (data.players || []).find((p) => String(p.id) === String(playerId)) || (String(playerId) === String(auth.player.id) ? auth.player : null);
      if (!targetPlayer) throw createError(tServer(locale, 'playerNotFound'), 404);

      const mapObj = mapId ? (data.maps || []).find((m) => String(m.id) === String(mapId)) : null;
      const mapFilterName = mapObj?.name || clean(req.body?.mapName, 40) || (dataSource === 'personal' && mapId ? clean(mapId, 40) : '');

      let groupProfile = null;
      let groupDemoSummary = null;
      let teammatesContext = [];

      if (dataSource === 'group' || dataSource === 'both') {
        try {
          groupProfile = computePlayerTacticalProfile(data, playerId, categoryId, mapId, locale);
        } catch (err) {
          if (dataSource === 'group') throw err;
        }
        if (groupProfile) {
          const scopedMatches = (data.matches || []).filter((m) => matchMatchesScope(m, categoryId, mapId, data.maps));
          groupDemoSummary = await extractDemoTacticalSummaryForPlayer(data, playerId, scopedMatches, locale);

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
          teammatesContext = Array.from(teammateMap.values())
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
        }
      }

      let personalProfile = null;
      let personalDemoSummary = null;
      if (dataSource === 'personal' || dataSource === 'both') {
        personalProfile = computePersonalTacticalProfile(targetPlayer, personalMatchesAll, mapFilterName, locale);
        if (!personalProfile && dataSource === 'personal') {
          throw createError(tServer(locale, 'noPersonalMatchesFound'), 400);
        }
        if (personalProfile && personalDriveToken) {
          const mapNorm = normMatchToken(mapFilterName);
          const scopedPersonal = personalMatchesAll.filter((m) => !mapNorm || normMatchToken(m.mapName) === mapNorm);
          const reqLocalCache = new Map(); // Request-scoped only; never shared across users
          personalDemoSummary = await extractPersonalDemoTacticalSummary(targetPlayer, scopedPersonal, personalDriveToken, reqLocalCache, locale);
        }
      }

      if (!groupProfile && !personalProfile) {
        throw createError(tServer(locale, 'minOneMatchRequired'), 400);
      }

      const groupDemoClean = groupDemoSummary ? { ...groupDemoSummary } : null;
      const groupDemoTrendRecords = groupDemoClean?.demoTrendRecords || [];
      if (groupDemoClean) delete groupDemoClean.demoTrendRecords;

      const personalDemoClean = personalDemoSummary ? { ...personalDemoSummary } : null;
      const personalDemoTrendRecords = personalDemoClean?.demoTrendRecords || [];
      if (personalDemoClean) delete personalDemoClean.demoTrendRecords;

      const groupTrendsFinal = groupProfile
        ? (groupDemoTrendRecords.length
            ? computeMultiMatchTrends(groupProfile._allGamesForTrends || groupProfile.recentGames || [], {
                sourceLabel: 'group',
                windowSize: 5,
                minPerWindow: 3,
                demoRecords: groupDemoTrendRecords,
                locale,
              })
            : groupProfile.trends)
        : null;

      const personalTrendsFinal = personalProfile
        ? (personalDemoTrendRecords.length
            ? computeMultiMatchTrends(
                personalMatchesAll
                  .filter((m) => !normMatchToken(mapFilterName) || normMatchToken(m.mapName) === normMatchToken(mapFilterName))
                  .map((m) => ({
                    date: m.date,
                    won: m.result === 'W' ? true : (m.result === 'L' ? false : null),
                    kills: num(m.stats?.kills),
                    deaths: num(m.stats?.deaths),
                    hsPct: num(m.stats?.hs),
                    adr: num(m.stats?.adr),
                    ef: num(m.stats?.ef),
                    ud: num(m.stats?.ud),
                  })),
                {
                  sourceLabel: 'personal',
                  windowSize: 5,
                  minPerWindow: 3,
                  demoRecords: personalDemoTrendRecords,
                  locale,
                },
              )
            : personalProfile.trends)
        : null;

      const dualSourceComparison = (dataSource === 'both' && groupProfile && personalProfile)
        ? compareGroupVsPersonalProfiles(
            {
              statsSummary: groupProfile.statsSummary,
              mapBreakdown: groupProfile.mapBreakdown,
              trends: groupTrendsFinal,
              demoSummary: groupDemoClean,
            },
            {
              statsSummary: personalProfile.statsSummary,
              mapBreakdown: personalProfile.mapBreakdown,
              trends: personalTrendsFinal,
              demoSummary: personalDemoClean,
            },
            locale,
          )
        : null;

      const scopedPersonalMatchesForBench = (dataSource === 'personal' || dataSource === 'both')
        ? personalMatchesAll.filter((m) => !normMatchToken(mapFilterName) || normMatchToken(m.mapName) === normMatchToken(mapFilterName))
        : [];
      const personalRankBenchmark = personalProfile
        ? computeRankBenchmarkComparison({
            calibration: playerCalibration,
            personalMatches: scopedPersonalMatchesForBench,
            statsSummary: personalProfile.statsSummary,
            demoSummary: personalDemoClean,
            locale,
          })
        : null;

      const personalMapAdvice = personalProfile
        ? personalMapAdviceEngine.computePersonalMapPickBanAdvice({
            matches: personalMatchesAll,
            mode: 'all',
            calibration: playerCalibration,
            precomputedSideSplitsByMap: personalDemoClean?.sideSplitsByMap || null,
            playerIdentity: { name: targetPlayer.name || '', steamId: targetPlayer.steamId || '' },
            locale,
          })
        : null;

      const compactProfile = {
        dataSource,
        player: {
          id: String(targetPlayer.id),
          name: clean(targetPlayer.name, 60),
          defaultTeam: groupProfile?.player?.defaultTeam || '',
        },
        ...(groupProfile ? {
          group5v5Profile: {
            scopeLabel: groupProfile.scopeLabel,
            statsSummary: groupProfile.statsSummary,
            lobbyAverages: groupProfile.lobbyAverages,
            trends: groupTrendsFinal,
            mapBreakdown: (groupProfile.mapBreakdown || []).slice(0, 7),
            recentGames: (groupProfile.recentGames || []).slice(-6),
            teammatesContext,
            ...(groupDemoClean ? { demoTacticalSummary: groupDemoClean } : {}),
          },
        } : {}),
        ...(personalProfile ? {
          personalSteamProfile: {
            ...personalProfile,
            trends: personalTrendsFinal,
            mapBreakdown: (personalProfile.mapBreakdown || []).slice(0, 7),
            recentGames: (personalProfile.recentGames || []).slice(-6),
            ...(personalDemoClean ? { demoTacticalSummary: personalDemoClean } : {}),
            ...(personalRankBenchmark ? { rankBenchmark: personalRankBenchmark } : {}),
            ...(personalMapAdvice ? { mapPickBanAdvice: personalMapAdvice } : {}),
          },
        } : {}),
        ...(dualSourceComparison ? { dualSourceComparison } : {}),
        ...(playerCalibration ? { playerCalibration } : {}),
      };

      const isPersonalOnly = dataSource === 'personal';
      const sourceRule = isPersonalOnly
        ? [
            'ACTIVE COACHING MODE = `solo_pro` (PERSONAL STEAM WORKSPACE ONLY — CS2 Data Google Drive).',
            'Focus exclusively on `personalSteamProfile`:',
            '  (a) `rankBenchmark` (compare player KPIs cleanly against `currentTierLabel` and `nextTierLabel`, citing exact signed deltas without inventing any `insufficient_data` metrics);',
            '  (b) `mapPickBanAdvice` (use ranked map performance, `firstPick`, `priorityBan`, `ctSplit`/`tSplit` side splits, and sample confidence for Premier/FACEIT);',
            '  (c) `demoTacticalSummary.radarHotspots` (`topDeathZones`, `topKillZones`, `topPlantZones` callouts) alongside `trends` and tactical metrics.',
            'STRICT PRIVACY / COPY BOUNDARY: Never mention friendly 5v5 lobby entities, teams, or dual-source lobby comparisons.',
          ].join('\n')
        : dataSource === 'both'
          ? 'ACTIVE DATA SOURCE = COMBINED DUAL-MODE (group5v5Profile + personalSteamProfile + dualSourceComparison). Compare how the player performs in 5v5 friendly lobby vs personal Steam/Premier/FACEIT matches using `dualSourceComparison` (`separate_sources_only: true`). Keep the two pools strictly labeled and NEVER sum their matches, win rates, or medals.'
          : 'ACTIVE DATA SOURCE = GROUP 5v5 LOBBY ONLY. Focus strictly on group5v5Profile, lobbyAverages, teammatesContext, and group demoTacticalSummary.';

      const ai = getGeminiClient(locale, userByokAnalysis.active ? userByokAnalysis.apiKey : '');
      const outputLanguageName = localeMeta.languageName;
      const personaInstruction = locale === 'fa'
        ? (responseStyle === 'simple'
            ? 'You are a clear, supportive CS2 Coach speaking natural, beginner-friendly Persian (فارسی ساده، روان و قابل‌فهم). No emojis.'
            : 'You are an elite Tier-1 CS2 Head Coach & Evidence-Grounded Match Analyst speaking formal, technical Persian (فارسی حرفه‌ای و فنی CS2). No emojis.')
        : (responseStyle === 'simple'
            ? `You are a clear, supportive CS2 Coach writing strictly in natural, beginner-friendly ${outputLanguageName}. No emojis.`
            : `You are an elite Tier-1 CS2 Head Coach & Evidence-Grounded Match Analyst writing strictly in formal, technical ${outputLanguageName}. No emojis.`);

      const calibrationHint = buildCalibrationPromptLine(playerCalibration, locale);
      const systemInstruction = [
        personaInstruction,
        `OUTPUT LANGUAGE REQUIREMENT: Write ALL user-facing JSON text fields strictly in ${outputLanguageName}. Do NOT mix in words from other languages (except standard CS2 technical terms and proper player/map names).`,
        buildResponseStyleInstruction(responseStyle, locale),
        sourceRule,
        ...(calibrationHint ? [calibrationHint] : []),
        'PRIORITY & GROUNDING RULES:',
        isPersonalOnly
          ? '1. Every single statistic, ratio, weapon, flash count, CT/T split, rank delta, map pick/ban win rate, round number, radar callout, and trend MUST come exclusively from `personalSteamProfile` in the provided JSON Context. Never invent stats, positions, POV/comms claims, or unrecorded causes.'
          : '1. Every single statistic, ratio, weapon, flash count, CT/T split, round number, callout, trend, and teammate name MUST come exclusively from the provided JSON Context. Never invent stats, positions, POV/comms claims, or unrecorded causes.',
        isPersonalOnly
          ? '2. Lead `roleSummary`, `strengths`, and `improvements` with the SINGLE highest-signal `solo_pro` insight following priority: (a) rank benchmark gap/strength vs `currentTierLabel`/`nextTierLabel` or personal baseline shifts (`trends`, `side_splits`), (b) high-leverage demo/radar leaks (`radarHotspots.topDeathZones`, `5v4`, clutches, `early_deaths_under_20s`), (c) sample sufficiency and confidence (respect `insufficient_data` and `preliminarySample`).'
          : '2. Lead `roleSummary`, `strengths`, and `improvements` with the SINGLE highest-signal insight following priority: (a) noticeable anomaly/shift relative to the player baseline (`trends`, `side_splits`, `dualSourceComparison`), (b) high-leverage match impact (`5v4`, `anti_eco_loss`, clutches, `early_deaths_under_20s`, `turning_points`), (c) sample sufficiency and confidence (never judge traits from tiny samples).',
        '3. Keep observed facts, derived calculations, and coaching hypotheses clearly separated. Respect qualityAlerts / quality_status and null-vs-zero semantics (null means unavailable, never 0).',
        '4. Whenever `precomputedMetricsByDemo` is present, proactively inspect those stored metrics even if the player did not ask about a named statistic. Use only `eligible_for_coaching: true`, include the sample/denominator and limitation, and treat `limited` or low-confidence results as tentative. Keep each demo separate; do not merge its metrics into another match. Use round-dependent data only for a demo whose `roundDerivedMetricsReliable` is true.',
        '5. When demoTacticalSummary or `trends` is present, choose only the strongest evidence relevant to the profile (`side_splits`, `tactical_metrics`, `utility_summary`, `weapon_stats`, `radarHotspots`, `economy_breakdown`, or multi-match `trends`). Do not mechanically enumerate every category; adapt item length to what the evidence actually supports.',
        '6. Use `summary.event_counts.grenade_throws` and `utility_summary` ONLY when `coverage.grenade_throws.status` is `available` or `complete` (validating unique projectile deduplication); otherwise treat raw throw counts as unavailable unless unique projectile identity has been verified.',
        '7. If demoTacticalSummary is absent, rely strictly on recorded match stats, mapBreakdown, recentGames, `rankBenchmark`, `mapPickBanAdvice`, `trends`, and clearly state in dataSourcesNote that detailed demo overview/deep files were not attached or Drive demo reading was unavailable.',
        '8. Give actionable, concrete CS2 coaching solutions tied to the chosen evidence. Avoid unsupported benchmarks or exact position claims; give a specific practice action when the data supports one.',
      ].join('\n');

      const promptText = [
        isPersonalOnly
          ? `Analyze this CS2 player in solo_pro mode as an individual pro coach using ONLY the verified personal data below. Write all analysis fields strictly in ${outputLanguageName}.`
          : `Analyze this CS2 player as a pro personal & team coach using ONLY the verified data below. Write all analysis fields strictly in ${outputLanguageName}.`,
        `Verified Context JSON:\n${JSON.stringify(compactProfile)}`,
      ].join('\n\n');

      const roleExampleHint = locale === 'fa'
        ? 'Main CS2 role + concise Persian label, e.g. Entry Fragger (تهاجمی خط مقدم)'
        : `Main CS2 role + concise ${outputLanguageName} label, e.g. Entry Fragger (Primary Space Creator)`;

      const responseSchema = {
        type: 'object',
        properties: {
          primaryRole: { type: 'string', description: roleExampleHint },
          secondaryRole: { type: 'string', description: `Secondary/backup CS2 role in ${outputLanguageName} for tactical flexibility` },
          roleFitScore: { type: 'integer', description: 'Role fit percentage 55-99' },
          playstyleTitle: { type: 'string', description: `Short 3-6 word ${outputLanguageName} tactical playstyle title` },
          roleSummary: {
            type: 'string',
            description: isPersonalOnly
              ? `3-4 detailed ${outputLanguageName} sentences explaining tactical identity, rank tier positioning (currentTierLabel vs nextTierLabel), CT vs T contrast, and exact stats.`
              : `3-4 detailed ${outputLanguageName} sentences explaining tactical identity, CT vs T contrast, and exact stats (or group vs Steam contrast when dataSource=both).`,
          },
          statisticalBenchmarks: {
            type: 'array',
            items: { type: 'string' },
            description: isPersonalOnly
              ? `4-5 precise numeric ${outputLanguageName} comparisons from rankBenchmark (against current & next rank targets), CT vs T split, and Opening/Trade/KAST/Utility.`
              : `4-5 precise numeric ${outputLanguageName} comparisons (K/D, ADR, CT vs T split, Opening/Trade/KAST, Utility/Flashes, or 5v5 vs Steam delta).`,
          },
          strengths: {
            type: 'array',
            items: { type: 'string' },
            description: `3-4 proven strengths in ${outputLanguageName} backed by exact match/demo numbers, rank benchmark leads, or radar kill zones.`,
          },
          improvements: {
            type: 'array',
            items: { type: 'string' },
            description: `3-4 concrete tactical/mechanical/utility/positioning leaks in ${outputLanguageName} citing exact rank gaps or radar death hotspots.`,
          },
          drillPlan: {
            type: 'array',
            items: { type: 'string' },
            description: `4-5 concrete CS2 drills and in-game tactical rules in ${outputLanguageName} directly solving the identified gaps and radar hotspots.`,
          },
          teamSynergyNote: {
            type: 'string',
            description: isPersonalOnly
              ? `2-3 ${outputLanguageName} sentences on solo-queue/duo adaptation, trading habits, and utility timing for Premier/FACEIT matches.`
              : `2-3 ${outputLanguageName} sentences on 5v5 team pairing (naming specific teammates if group data exists) or solo-queue/duo adaptation habits for personal Steam matches.`,
          },
          bestMapNote: {
            type: 'string',
            description: isPersonalOnly
              ? `2-3 ${outputLanguageName} sentences analyzing mapPickBanAdvice (recommended first pick, priority ban, CT/T splits, and sample confidence).`
              : `2-3 ${outputLanguageName} sentences analyzing mapBreakdown strengths, weak maps, and map pool / veto priority.`,
          },
          dataSourcesNote: {
            type: 'string',
            description: `1-2 ${outputLanguageName} sentences citing exact match/demo counts analyzed and explicitly noting unrecorded limitations (voice comms, crosshair POV).`,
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
          throw createError(tServer(locale, 'noModelText'), 502);
        } catch (err) {
          lastErr = err;
          if (!isRetryableGeminiError(err)) {
            throw mapGeminiError(err, locale);
          }
        }
      }

      if (!rawText) {
        throw mapGeminiError(lastErr, locale);
      }

      const parsed = safeJson(rawText, null);
      if (!parsed || typeof parsed !== 'object' || !parsed.primaryRole) {
        throw createError(tServer(locale, 'analysisFailed'), 502);
      }

      const scopeLabelText = dataSource === 'personal'
        ? (personalProfile?.scopeLabel || tServer(locale, 'personalScopeAll'))
        : dataSource === 'both'
          ? (mapFilterName ? tServer(locale, 'bothScopeMap', { map: mapFilterName }) : tServer(locale, 'bothScopeBase'))
          : (groupProfile?.scopeLabel || tServer(locale, 'groupScopeDefault'));

      const totalDemosAnalyzed = (groupDemoSummary?.demosAnalyzedCount || 0) + (personalDemoSummary?.demosAnalyzedCount || 0);

      const pickDemoSnapshot = (d) => {
        if (!d || !d.demosAnalyzedCount) return null;
        return {
          demosCount: d.demosAnalyzedCount,
          totalRounds: d.totalDemoRounds ?? null,
          openingWinPct: d.openingWinPct ?? null,
          untradedDeathPct: d.untradedDeathPct ?? null,
          avgKastPct: d.avgKastPct ?? null,
          clutchesWon: d.clutchesWon ?? null,
          friendlyBlindPct: d.flashDiscipline?.friendlyBlindPct ?? null,
          utilPer10Rounds: d.utilityDiscipline?.utilPer10Rounds ?? null,
        };
      };
      const pickSideSplit = (d) => {
        if (!d || (!d.ctSide?.rounds && !d.tSide?.rounds)) return null;
        return {
          demosCount: d.demosAnalyzedCount || 0,
          ctSide: d.ctSide || null,
          tSide: d.tSide || null,
        };
      };

      const hasDemoAlerts = Boolean(
        (groupDemoClean?.qualityAlerts?.length) || (personalDemoClean?.qualityAlerts?.length)
      );
      const totalGamesAnalyzed = (groupProfile?.statsSummary?.games || 0) + (personalProfile?.statsSummary?.games || 0);
      const analysisDataConfidence = totalDemosAnalyzed > 0
        ? (hasDemoAlerts ? 'limited_demo' : 'full_demo')
        : (totalGamesAnalyzed > 0 ? 'scoreboard_only' : 'none');

      const result = {
        cached: false,
        locale,
        dataSource,
        coachingMode,
        responseStyle,
        dataConfidence: analysisDataConfidence,
        generatedAt: new Date().toISOString(),
        playerId: targetPlayer.id,
        playerName: targetPlayer.name,
        scopeLabel: scopeLabelText,
        statsSummary: groupProfile?.statsSummary || personalProfile?.statsSummary || null,
        personalStatsSummary: personalProfile?.statsSummary || null,
        lobbyAverages: groupProfile?.lobbyAverages || null,
        demosAnalyzedCount: totalDemosAnalyzed,
        visualData: {
          groupTrends: groupTrendsFinal || null,
          personalTrends: personalTrendsFinal || null,
          sideSplits: {
            group: pickSideSplit(groupDemoClean),
            personal: pickSideSplit(personalDemoClean),
          },
          demoSnapshots: {
            group: pickDemoSnapshot(groupDemoClean),
            personal: pickDemoSnapshot(personalDemoClean),
          },
          ...(personalRankBenchmark ? { rankBenchmark: personalRankBenchmark } : {}),
          ...(personalMapAdvice ? { personalMapAdvice } : {}),
          ...(personalDemoClean?.radarHotspots ? { radarHotspots: personalDemoClean.radarHotspots } : {}),
          ...(dualSourceComparison ? { dualSourceComparison } : {}),
        },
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

      if (cacheKey) {
        aiCache.set(cacheKey, result);
      }
      return result;
    })();

    if (cacheKey) {
      aiInFlight.set(cacheKey, workPromise);
    }
    try {
      const result = await workPromise;
      res.json({
        ...result,
        ...(useSiteQuotaOnce ? { usedSiteQuotaFallback: true } : {}),
        quota: useSiteQuotaOnce ? getUserQuotaSnapshot({ uid: qKeyAnalysis, byokActive: getUserByokMeta(qKeyAnalysis).enabled }) : analysisQuotaRes.snapshot,
      });
    } catch (workErr) {
      if (!analysisQuotaRes.byokBypassed) {
        refundUserQuota({ uid: qKeyAnalysis, kind: 'aiAnalyses', dateUtc: analysisQuotaRes.dateUtc });
      }
      if (userByokAnalysis.active) {
        const isClientValidationErr = !workErr?.isMappedGeminiError && Number.isInteger(workErr?.status) && workErr.status >= 400 && workErr.status < 500 && !/API_KEY|PERMISSION_DENIED|RESOURCE_EXHAUSTED|quota|location/i.test(String(workErr?.message || ''));
        if (!isClientValidationErr) {
          const mappedErr = workErr?.byokError ? workErr : mapByokUpstreamError(workErr, locale, userByokAnalysis.apiKey);
          recordUserByokError(qKeyAnalysis, mappedErr.code || 'BYOK_TEST_FAILED');
          attachByokRecoveryMeta(mappedErr, { uid: qKeyAnalysis, kind: 'aiAnalyses', maskedKey: userByokAnalysis.maskedKey });
          throw mappedErr;
        }
      }
      throw workErr;
    } finally {
      if (cacheKey) {
        aiInFlight.delete(cacheKey);
      }
    }
  } catch (err) {
    next(err);
  }
});

function formatServerDateByLocale(dateStr, locale = 'fa') {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr).slice(0, 10);
  const meta = getServerLocaleMeta(locale);
  try {
    return d.toLocaleDateString(meta.dateLocale || 'fa-IR');
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function formatFaDateServer(dateStr, locale = 'fa') {
  return formatServerDateByLocale(dateStr, locale);
}

function extractScopedMatchDemoExtras(scopedMatchDemoCoaching) {
  if (!scopedMatchDemoCoaching || typeof scopedMatchDemoCoaching !== 'object') return null;
  const fpc = scopedMatchDemoCoaching.focused_player_coaching || null;
  if (!fpc) return null;

  const mapNameRaw = scopedMatchDemoCoaching.map_name || '';
  const radarAcc = createRadarHotspotsAccumulator();
  collectPlayerRadarHotspotsIntoAcc(radarAcc, {
    pm: fpc,
    ovPlayer: fpc?.tactical_metrics?.radar_hotspots ? { tactical_metrics: fpc.tactical_metrics } : null,
    mapName: mapNameRaw,
  });
  const radarHotspots = finalizeRadarHotspotsSummary(radarAcc);

  const demoRoundValid = Boolean(
    scopedMatchDemoCoaching.round_derived_metrics_reliable === true &&
    (!scopedMatchDemoCoaching.quality_status || scopedMatchDemoCoaching.quality_status === 'valid')
  );

  let sideSplitsByMap = null;
  if (demoRoundValid && personalMapAdviceEngine?.normalizeMapInfo) {
    const mapInfo = personalMapAdviceEngine.normalizeMapInfo(mapNameRaw);
    if (mapInfo && mapInfo.key && mapInfo.key !== 'unknown' && (num(fpc.ct?.rounds) > 0 || num(fpc.t?.rounds) > 0)) {
      const teamsReport = Array.isArray(scopedMatchDemoCoaching.teams_tactical_report)
        ? scopedMatchDemoCoaching.teams_tactical_report
        : [];
      const myTeamReport = teamsReport.find((tr) => tr?.teamId && fpc?.teamId && String(tr.teamId) === String(fpc.teamId)) || null;
      const ctR = Math.max(0, Math.round(num(fpc.ct?.rounds)));
      const tR = Math.max(0, Math.round(num(fpc.t?.rounds)));
      sideSplitsByMap = {
        [mapInfo.key]: {
          demosCount: 1,
          ctRounds: ctR,
          ctWins: myTeamReport?.ctSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.ctSide.won))) : null,
          ctKills: Math.max(0, num(fpc.ct?.kills)),
          ctDeaths: Math.max(0, num(fpc.ct?.deaths)),
          ctDmg: Math.round(num(fpc.ct?.adr) * ctR),
          tRounds: tR,
          tWins: myTeamReport?.tSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.tSide.won))) : null,
          tKills: Math.max(0, num(fpc.t?.kills)),
          tDeaths: Math.max(0, num(fpc.t?.deaths)),
          tDmg: Math.round(num(fpc.t?.adr) * tR),
        },
      };
    }
  }

  const openKills = Math.max(0, num(fpc.openingDuels?.kills));
  const openDeaths = Math.max(0, num(fpc.openingDuels?.deaths));
  const openAtt = openKills + openDeaths;
  const deathsTotal = Math.max(0, num(fpc.trades?.deathsTotal));
  const deathsTraded = Math.max(0, num(fpc.trades?.deathsTraded));
  const untradedDeaths = Math.max(0, deathsTotal - deathsTraded);
  const clutchesFaced = Math.max(0, num(fpc.tacticalMetrics?.clutches?.faced ?? fpc.agg?.clutches_faced));
  const clutchesWon = Math.max(0, num(fpc.agg?.clutches_won));
  const totalRounds = Math.max(0, Math.round(num(fpc.agg?.rounds_played)));
  const flashes = Math.max(0, num(fpc.utilityAudit?.flashbang));
  const smokes = Math.max(0, num(fpc.utilityAudit?.smokegrenade));
  const he = Math.max(0, num(fpc.utilityAudit?.hegrenade));
  const molly = Math.max(0, num(fpc.utilityAudit?.molotov_inc));
  const totalUtil = flashes + smokes + he + molly;
  const pmDeathsForEarly = fpc.agg?.deaths != null ? Math.max(0, num(fpc.agg.deaths)) : deathsTotal;
  const earlyDeathsUnder20s = fpc.tacticalMetrics?.early_deaths_under_20s != null
    ? Math.min(pmDeathsForEarly, Math.max(0, num(fpc.tacticalMetrics.early_deaths_under_20s)))
    : (fpc.tacticalMetrics?.early_death_pct != null && pmDeathsForEarly > 0
      ? Math.min(pmDeathsForEarly, Math.max(0, Math.round((num(fpc.tacticalMetrics.early_death_pct) / 100) * pmDeathsForEarly)))
      : 0);

  const demoSummary = {
    source: scopedMatchDemoCoaching.source || 'personal-steam-drive',
    demosAnalyzedCount: 1,
    totalDemoRounds: totalRounds,
    ctSide: fpc.ct || null,
    tSide: fpc.t || null,
    openingKills: openKills,
    openingDeaths: openDeaths,
    openingWinPct: openAtt > 0 ? Math.round((openKills / openAtt) * 100) : null,
    untradedDeathPct: deathsTotal > 0 ? Math.round((untradedDeaths / deathsTotal) * 100) : 0,
    utilityDiscipline: {
      flashes,
      smokes,
      he,
      molotovs: molly,
      utilPer10Rounds: totalRounds > 0 ? Math.round((totalUtil / totalRounds) * 100) / 10 : 0,
    },
    topWeapons: Array.isArray(fpc.aimAndWeapons?.topKillWeapons) ? fpc.aimAndWeapons.topKillWeapons.slice(0, 5) : [],
    benchmarkDemoStats: demoRoundValid ? {
      validDemoMatches: 1,
      totalDemoMatches: 1,
      kastPct: fpc.agg?.kast_pct != null ? Math.round(num(fpc.agg.kast_pct) * 10) / 10 : null,
      openingKills: openKills,
      openingDeaths: openDeaths,
      openingAttempts: openAtt,
      openingWinPct: openAtt > 0 ? Math.round((openKills / openAtt) * 1000) / 10 : null,
      earlyDeathsUnder20s,
      earlyDeathDeathsTotal: pmDeathsForEarly,
      earlyDeathPct: pmDeathsForEarly > 0 ? Math.round((earlyDeathsUnder20s / pmDeathsForEarly) * 1000) / 10 : null,
      deathsTotal,
      deathsTraded,
      untradedDeaths,
      untradedDeathPct: deathsTotal > 0 ? Math.round((untradedDeaths / deathsTotal) * 1000) / 10 : null,
      clutchesWon,
      clutchesFaced,
      clutchWinPct: clutchesFaced > 0 ? Math.round((clutchesWon / clutchesFaced) * 1000) / 10 : null,
    } : { validDemoMatches: 0, totalDemoMatches: 1 },
  };

  return {
    radarHotspots,
    sideSplitsByMap,
    demoSummary,
  };
}

function buildChatbotSiteContext(data, authPlayer, demoArchivesList = [], scope = {}, scopedMatchDemoCoaching = null, personalOpt = null) {
  const locale = normalizeServerLocale(personalOpt?.locale) || 'fa';
  const dataSource = ['group', 'personal', 'both'].includes(personalOpt?.dataSource) ? personalOpt.dataSource : 'group';
  const coachingMode = dataSource === 'personal' ? 'solo_pro' : dataSource === 'both' ? 'dual_compare' : 'lobby_5v5';
  const includeGroup = dataSource !== 'personal';
  const includePersonal = dataSource !== 'group';

  const teams = Array.isArray(data.teams) ? data.teams : [];
  const maps = Array.isArray(data.maps) ? data.maps : [];
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const players = Array.isArray(data.players) ? data.players : [];
  const allMatches = Array.isArray(data.matches) ? data.matches : [];
  const allRounds = Array.isArray(data.rounds) ? data.rounds : [];
  const allMedals = Array.isArray(data.medals) ? data.medals : [];
  const allDemoArchives = Array.isArray(demoArchivesList) ? demoArchivesList : [];
  const personalMatchesAll = Array.isArray(personalOpt?.personalMatches) ? personalOpt.personalMatches : [];
  const personalArchivesAll = Array.isArray(personalOpt?.personalArchives) ? personalOpt.personalArchives : [];

  const teamNameById = new Map(teams.map((t) => [String(t.id), clean(t.name, 60)]));
  const catNameById = new Map(categories.map((c) => [String(c.id), clean(c.name, 80)]));
  const playerById = new Map(players.map((p) => [String(p.id), p]));

  const resolveTeamName = (tid, fallback = '') =>
    teamNameById.get(String(tid || '')) || clean(fallback, 60) || (tid ? String(tid) : '—');
  const resolvePlayerName = (pid) =>
    clean(playerById.get(String(pid || ''))?.name || '', 60) || String(pid || tServer(locale, 'unknownPlayer'));

  const scopeMode = scope?.mode === 'category' ? 'category' : scope?.mode === 'match' ? 'match' : 'all';
  let activeScope = { mode: scopeMode, dataSource, coachingMode, locale };

  let matches = includeGroup ? allMatches : [];
  let rounds = includeGroup ? allRounds : [];
  let medals = includeGroup ? allMedals : [];
  let demoArchives = includeGroup ? allDemoArchives : [];
  let scopedPersonalMatches = includePersonal ? personalMatchesAll : [];
  let scopedPersonalArchives = includePersonal ? personalArchivesAll : [];

  if (scopeMode === 'category') {
    if (dataSource === 'personal') {
      const targetMode = clean(scope.categoryId || '', 32);
      const modeMatches = targetMode ? personalMatchesAll.filter((pm) => String(pm.mode) === targetMode) : personalMatchesAll;
      scopedPersonalMatches = modeMatches;
      const pmIds = new Set(modeMatches.map((pm) => String(pm.id)));
      scopedPersonalArchives = personalArchivesAll.filter((pa) => pmIds.has(String(pa.personalMatchId || '')));
      activeScope = {
        mode: 'category',
        dataSource,
        coachingMode,
        locale,
        categoryId: targetMode,
        categoryName: targetMode ? tServer(locale, 'personalModeLabel', { mode: targetMode }) : tServer(locale, 'allPersonalModes'),
        personalMatchesCount: scopedPersonalMatches.length,
      };
    } else {
      const targetCatId = String(scope.categoryId || '');
      const matchedCategory = categories.find((c) => String(c.id) === targetCatId);
      const catMatches = allMatches.filter((m) => String(m.categoryId || '') === targetCatId);
      if (catMatches.length > 0) {
        matches = catMatches;
        const matchIdSet = new Set(matches.map((m) => String(m.id)));
        rounds = allRounds.filter((r) => matchIdSet.has(String(r?.matchId || '')));
        medals = allMedals.filter((md) => matchIdSet.has(String(md.refMatchId || '')) || String(md.categoryId || '') === targetCatId);
        demoArchives = allDemoArchives.filter((da) => matchIdSet.has(String(da.siteMatchId || '')));
        activeScope = {
          mode: 'category',
          dataSource,
          locale,
          categoryId: targetCatId,
          categoryName: matchedCategory?.name || catNameById.get(targetCatId) || tServer(locale, 'selectedCategory'),
          matchesCount: matches.length,
        };
      } else {
        activeScope = {
          mode: 'category',
          dataSource,
          locale,
          categoryId: targetCatId,
          categoryName: matchedCategory?.name || tServer(locale, 'unknownCategory'),
          matchesCount: 0,
          notice: tServer(locale, 'noMatchesInCategoryNotice'),
        };
      }
    }
  } else if (scopeMode === 'match') {
    const targetMatchId = String(scope.matchId || '');
    const matchedPersonal = includePersonal
      ? (personalMatchesAll.find((pm) => String(pm.id) === targetMatchId) || (dataSource === 'personal' ? personalMatchesAll[personalMatchesAll.length - 1] : null))
      : null;

    if (matchedPersonal) {
      matches = [];
      rounds = [];
      medals = [];
      demoArchives = [];
      scopedPersonalMatches = [matchedPersonal];
      scopedPersonalArchives = personalArchivesAll.filter((pa) => String(pa.personalMatchId || '') === String(matchedPersonal.id));
      activeScope = {
        mode: 'match',
        dataSource,
        coachingMode,
        locale,
        isPersonalMatch: true,
        matchId: String(matchedPersonal.id),
        mapName: matchedPersonal.mapName,
        modeLabel: matchedPersonal.mode,
        scoreline: `${matchedPersonal.team1Score}:${matchedPersonal.team2Score}`,
        result: matchedPersonal.result,
        matchSummary: tServer(locale, 'personalMatchSummary', {
          mode: matchedPersonal.mode,
          map: matchedPersonal.mapName,
          score: `${matchedPersonal.team1Score}:${matchedPersonal.team2Score}`,
          result: matchedPersonal.result,
        }),
        hasDemoArchive: scopedPersonalArchives.length > 0,
      };
    } else if (includeGroup) {
      const matchedMatch = allMatches.find((m) => String(m.id) === targetMatchId) || allMatches[allMatches.length - 1];
      if (matchedMatch) {
        matches = [matchedMatch];
        rounds = allRounds.filter((r) => String(r?.matchId || '') === String(matchedMatch.id));
        medals = allMedals.filter((md) => String(md.refMatchId || '') === String(matchedMatch.id));
        demoArchives = allDemoArchives.filter((da) => String(da.siteMatchId || '') === String(matchedMatch.id));
        scopedPersonalMatches = [];
        scopedPersonalArchives = [];
        const mIdx = allMatches.findIndex((m) => String(m.id) === String(matchedMatch.id));
        activeScope = {
          mode: 'match',
          dataSource,
          locale,
          isPersonalMatch: false,
          matchId: String(matchedMatch.id),
          matchNo: mIdx >= 0 ? mIdx + 1 : 1,
          mapName: clean(matchedMatch.mapName, 40) || 'Unknown',
          scoreline: `${num(matchedMatch.score1)}:${num(matchedMatch.score2)}`,
          team1: resolveTeamName(matchedMatch.team1Id, matchedMatch.team1Name),
          team2: resolveTeamName(matchedMatch.team2Id, matchedMatch.team2Name),
          winner: matchedMatch.winnerId ? resolveTeamName(matchedMatch.winnerId) : tServer(locale, 'tieOrUnknown'),
          matchSummary: tServer(locale, 'groupMatchSummary', {
            no: mIdx >= 0 ? mIdx + 1 : 1,
            map: clean(matchedMatch.mapName, 40) || 'Unknown',
            score: `${num(matchedMatch.score1)}:${num(matchedMatch.score2)}`,
          }),
          hasDemoArchive: demoArchives.length > 0,
        };
      }
    }
  }

  const careerMap = new Map();
  players.forEach((p) => {
    careerMap.set(String(p.id), {
      playerId: String(p.id),
      name: clean(p.name, 60),
      defaultTeam: p.teamId ? resolveTeamName(p.teamId) : tServer(locale, 'noTeam'),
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
    const catName = m.categoryId ? catNameById.get(String(m.categoryId)) || String(m.categoryId) : tServer(locale, 'uncategorized');
    const t1Name = resolveTeamName(m.team1Id, m.team1Name);
    const t2Name = resolveTeamName(m.team2Id, m.team2Name);
    const wName = m.winnerId ? resolveTeamName(m.winnerId) : tServer(locale, 'tieOrUnknown');
    const dateISO = String(m.date || '').slice(0, 10);
    const dateFa = formatServerDateByLocale(m.date, locale);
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
            defaultTeam: tServer(locale, 'unknownTeam'),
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

  const maxMatchesInPrompt = scopeMode === 'match' ? 1 : scopeMode === 'category' ? 15 : 20;
  let includedMatches = compactMatchesAll;
  if (compactMatchesAll.length > maxMatchesInPrompt) {
    const myIds = new Set(myMatches.slice(-8).map((x) => x.matchId));
    const recentSlice = compactMatchesAll.slice(-maxMatchesInPrompt);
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
    match_mvp: tServer(locale, 'medalMatchMvp'),
    match_headshot_ace: tServer(locale, 'medalMatchHsAce'),
    utility_impact: tServer(locale, 'medalUtilityImpact'),
    fartang_weekly_mvp: tServer(locale, 'medalFartangWeekly'),
    bahare_weekly_mvp: tServer(locale, 'medalBahareWeekly'),
    kd_specialist: tServer(locale, 'medalKdSpecialist'),
    assist_leader: tServer(locale, 'medalAssistLeader'),
  };

  const compactMedals = medals.slice(-40).map((md) => ({
    scope: md.scope,
    medal: medalTitles[md.medalKey] || md.medalKey,
    player: resolvePlayerName(md.playerId),
    ref: clean(md.refLabel, 60),
    date: formatServerDateByLocale(md.refDate, locale),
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

  const personalProfile = includePersonal
    ? computePersonalTacticalProfile(authPlayer, scopedPersonalMatches, '', locale)
    : null;
  const maxPersonalInPrompt = scopeMode === 'match' ? 1 : 20;
  const includedPersonalMatches = scopedPersonalMatches.slice(-maxPersonalInPrompt).map((pm) => ({
    personalMatchId: pm.id,
    dateISO: String(pm.date || '').slice(0, 10),
    dateFa: formatServerDateByLocale(pm.date, locale),
    map: pm.mapName,
    mode: pm.mode,
    scoreline: `${pm.team1Score}:${pm.team2Score}`,
    result: pm.result,
    source: pm.source,
    stats: pm.stats,
    rating: pm.score10,
    notes: pm.notes || '',
    demoFolder: pm.demoArchive?.folderName || '',
  }));

  const combinedDemoArchives = [
    ...demoArchives.map((da) => ({
      source: 'group',
      folderName: da.folderName,
      siteMatchId: da.siteMatchId || '',
      mapName: da.mapName || '',
      scoreSummary: da.scoreSummary || '',
      contractFormat: da.contractFormat || (da.hasOverview ? 'cs2-ai-v1' : 'legacy-dossier'),
      hasOverview: Boolean(da.matchFileId),
      hasDeep: Boolean(da.rawFileId),
    })),
    ...scopedPersonalArchives.map((pa) => ({
      source: 'personal',
      folderName: pa.folderName,
      siteMatchId: pa.personalMatchId,
      mapName: pa.mapName,
      scoreSummary: pa.scoreSummary,
      contractFormat: pa.contractFormat || 'cs2-ai-v1',
      hasOverview: Boolean(pa.matchFileId),
      hasDeep: Boolean(pa.rawFileId),
    })),
  ];

  const cleanRadarFocus = sanitizeRadarFocusInput(personalOpt?.radarFocus);
  if (cleanRadarFocus) {
    activeScope = {
      ...activeScope,
      radarFocus: cleanRadarFocus,
    };
  }

  const scopedMatchExtras = includePersonal && scopedMatchDemoCoaching
    ? extractScopedMatchDemoExtras(scopedMatchDemoCoaching)
    : null;
  const personalDemoSummaryInput = personalOpt?.personalDemoSummary || null;
  const effectiveDemoSummaryForBench = personalDemoSummaryInput || scopedMatchExtras?.demoSummary || null;
  const effectiveSideSplitsByMap = personalDemoSummaryInput?.sideSplitsByMap || scopedMatchExtras?.sideSplitsByMap || null;
  const effectiveRadarHotspots = personalDemoSummaryInput?.radarHotspots || scopedMatchExtras?.radarHotspots || null;
  const effectiveDemoSnapshotSrc = personalDemoSummaryInput || scopedMatchExtras?.demoSummary || null;
  const demoSummarySnapshot = effectiveDemoSnapshotSrc ? {
    demosAnalyzedCount: effectiveDemoSnapshotSrc.demosAnalyzedCount || 1,
    ctSide: effectiveDemoSnapshotSrc.ctSide || null,
    tSide: effectiveDemoSnapshotSrc.tSide || null,
    openingWinPct: effectiveDemoSnapshotSrc.openingWinPct ?? null,
    untradedDeathPct: effectiveDemoSnapshotSrc.untradedDeathPct ?? null,
    earlyDeathPct: effectiveDemoSnapshotSrc.benchmarkDemoStats?.earlyDeathPct ?? null,
    utilPer10Rounds: effectiveDemoSnapshotSrc.utilityDiscipline?.utilPer10Rounds ?? null,
    topWeapons: Array.isArray(effectiveDemoSnapshotSrc.topWeapons) ? effectiveDemoSnapshotSrc.topWeapons.slice(0, 4) : [],
  } : null;

  return {
    locale,
    dataSource,
    coachingMode,
    activeScope,
    ...(includeGroup ? {
      siteStatsTotals: {
        totalPlayers: players.length,
        totalMatches: matches.length,
        matchesIncludedInList: includedMatches.length,
        totalCategories: categories.length,
        activeMaps: maps.filter((m) => m.active !== false).map((m) => clean(m.name, 40)),
        teams: teams.map((t) => clean(t.name, 60)),
        categories: categories.map((c) => ({
          id: String(c.id),
          name: clean(c.name, 80),
          description: clean(c.description, 160),
          matchCount: allMatches.filter((m) => String(m.categoryId || '') === String(c.id)).length,
        })),
      },
      teamsOverview,
      currentPlayerGroup: {
        playerId: String(authPlayer.id),
        name: clean(authPlayer.name, 60),
        username: authPlayer.username || '',
        career: myCareer,
        trends: computeMultiMatchTrends(
          myMatches.map((x) => ({
            date: x.dateISO,
            won: x.won,
            kills: x.k,
            deaths: x.d,
            hsPct: x.hs,
            adr: x.adr,
            ef: x.ef,
            ud: x.ud,
          })),
          { sourceLabel: 'group', windowSize: 5, minPerWindow: 3, locale },
        ),
        mapBreakdown: Array.from(myMapAgg.values()).map((x) => ({
          map: x.map,
          games: x.games,
          wins: x.wins,
          kd: Math.round((x.d ? x.k / x.d : x.k) * 100) / 100,
          assists: x.a,
          avgRating: x.games ? Math.round((x.ratingSum / x.games) * 10) / 10 : 0,
        })),
        matches: myMatches.slice(-20),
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
        ...(scopeMode !== 'match'
          ? {
              lobbyAnalysis: computeLobbyTacticalAnalysis(data, {
                matches: scopeMode === 'category' && matches.length > 0 ? matches : allMatches,
                lobbyState: lobby,
                locale,
              }),
            }
          : {}),
      },
    } : {}),
    ...(includePersonal ? {
      personalSteamWorkspace: {
        connectedIndexProvided: personalMatchesAll.length > 0,
        hasPersonalDriveToken: Boolean(personalOpt?.hasPersonalDriveToken),
        totalPersonalMatches: scopedPersonalMatches.length,
        statsSummary: personalProfile?.statsSummary || null,
        trends: personalProfile?.trends || null,
        modeBreakdown: personalProfile?.modeBreakdown || [],
        mapBreakdown: personalProfile?.mapBreakdown || [],
        matches: includedPersonalMatches,
        ...(personalProfile ? {
          rankBenchmark: computeRankBenchmarkComparison({
            calibration: personalOpt?.playerCalibration || null,
            personalMatches: scopedPersonalMatches,
            statsSummary: personalProfile.statsSummary,
            demoSummary: effectiveDemoSummaryForBench,
            locale,
          }),
          mapPickBanAdvice: personalMapAdviceEngine.computePersonalMapPickBanAdvice({
            matches: personalMatchesAll,
            mode: (scopeMode === 'category' && scope.categoryId) ? clean(scope.categoryId, 32) : 'all',
            calibration: personalOpt?.playerCalibration || null,
            precomputedSideSplitsByMap: effectiveSideSplitsByMap,
            playerIdentity: { name: authPlayer?.name || '', steamId: authPlayer?.steamId || authPlayer?.steamId64 || '' },
            locale,
          }),
        } : {}),
        ...(effectiveRadarHotspots ? { radarHotspots: effectiveRadarHotspots } : {}),
        ...(demoSummarySnapshot ? { demoSummarySnapshot } : {}),
      },
    } : {}),
    demoArchives: combinedDemoArchives,
    ...(dataSource === 'both' ? {
      dualSourceComparison: compareGroupVsPersonalProfiles(
        myCareer ? {
          statsSummary: {
            games: myCareer.games,
            wins: myCareer.wins,
            deaths: myCareer.deaths,
            winRatePct: myCareer.winRatePct,
            kd: myCareer.deaths > 0 ? myCareer.kd : null,
            adrAvg: myCareer.adrAvg,
            hsPct: myCareer.hsAvgPct,
            avgScore: myCareer.avgRating,
            assists: myCareer.assists,
            ef: myCareer.ef,
            ud: myCareer.ud,
          },
          mapBreakdown: Array.from(myMapAgg.values()).map((x) => ({
            mapName: x.map,
            games: x.games,
            wins: x.wins,
            kd: x.d > 0 ? Math.round((x.k / x.d) * 100) / 100 : null,
            avgScore: x.games ? Math.round((x.ratingSum / x.games) * 10) / 10 : null,
          })),
          trends: computeMultiMatchTrends(
            myMatches.map((x) => ({
              date: x.dateISO,
              won: x.won,
              kills: x.k,
              deaths: x.d,
              hsPct: x.hs,
              adr: x.adr,
              ef: x.ef,
              ud: x.ud,
            })),
            { sourceLabel: 'group', windowSize: 5, minPerWindow: 3, locale },
          ),
        } : null,
        personalProfile ? {
          statsSummary: personalProfile.statsSummary,
          mapBreakdown: personalProfile.mapBreakdown,
          trends: personalProfile.trends,
        } : null,
        locale,
      ),
    } : {}),
    ...(scopedMatchDemoCoaching ? { scopedMatchDemoCoaching } : {}),
    ...(personalOpt?.playerCalibration ? { playerCalibration: personalOpt.playerCalibration } : {}),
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
  const wantsStream = Boolean(
    req.body?.stream ||
    (typeof req.headers.accept === 'string' && req.headers.accept.includes('text/event-stream'))
  );

  const emitStage = (stage, label) => {
    if (wantsStream && !res.writableEnded) {
      res.write(`event: stage\ndata: ${JSON.stringify({ stage, label })}\n\n`);
      if (typeof res.flush === 'function') res.flush();
    }
  };

  const locale = resolveRequestLocale(req);
  const localeMeta = getServerLocaleMeta(locale);
  let qKeyChat = '';
  let chatQuotaRes = null;
  let userByokChat = { active: false, apiKey: '', maskedKey: '' };

  try {
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    checkAiRateLimit(req, locale);

    const rawMessage = clean(req.body?.message, 900);
    const isFollowUp = Boolean(req.body?.isFollowUp);
    if (!rawMessage) {
      throw createError(tServer(locale, 'emptyChatMessage'), 400);
    }

    const useSiteQuotaOnceChat = Boolean(req.body?.useSiteQuotaOnce);
    qKeyChat = resolveUserQuotaKey(auth);
    userByokChat = useSiteQuotaOnceChat
      ? { active: false, apiKey: '', maskedKey: '' }
      : resolveUserByokForKey(qKeyChat);
    chatQuotaRes = checkAndConsumeUserQuota({
      uid: qKeyChat,
      kind: 'aiChats',
      byokActive: userByokChat.active,
      ignoreSavedByok: useSiteQuotaOnceChat,
      locale,
    });

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();
    }

    emitStage('init', tServer(locale, 'chatStageInit'));

    const rawDataSource = clean(req.body?.dataSource || 'group', 16).toLowerCase();
    let dataSource = ['group', 'personal', 'both'].includes(rawDataSource) ? rawDataSource : 'group';
    if (auth.role === 'public_user' || !auth.isLobbyMember) {
      dataSource = 'personal';
    }
    const responseStyle = normalizeResponseStyle(req.body?.responseStyle);
    const personalMatches = dataSource !== 'group' ? sanitizePersonalMatchesInput(req.body?.personalMatches) : [];
    const personalDriveToken = dataSource !== 'group' && typeof req.body?.personalDriveToken === 'string'
      ? req.body.personalDriveToken.trim().slice(0, 2048)
      : '';
    const playerCalibration = sanitizePlayerCalibrationContext(req.body?.playerCalibration);
    const radarFocus = sanitizeRadarFocusInput(req.body?.radarFocus);
    const personalArchivesList = dataSource !== 'group' ? buildPersonalDemoArchivesList(personalMatches) : [];
    const reqPersonalJsonCache = new Map(); // Request-scoped only; never persisted or shared

    const scope = req.body?.scope && typeof req.body.scope === 'object'
      ? {
          mode: req.body.scope.mode === 'category' ? 'category' : req.body.scope.mode === 'match' ? 'match' : 'all',
          categoryId: clean(req.body.scope.categoryId, 64),
          matchId: clean(req.body.scope.matchId, 80),
        }
      : { mode: 'all' };

    const assistantRoleLabel = locale === 'fa' ? 'مربی' : 'Coach';
    const playerRoleLabel = locale === 'fa' ? 'بازیکن' : 'Player';
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history = rawHistory
      .slice(-10)
      .map((item) => ({
        role: item?.role === 'assistant' ? assistantRoleLabel : playerRoleLabel,
        text: clean(item?.text, 1200),
      }))
      .filter((item) => item.text);

    const data = auth.data || (await loadCurrentAppData());
    const groupArchivesList = dataSource !== 'personal' ? await getDemoArchivesList(data).catch(() => []) : [];
    const allAvailableArchives = [...groupArchivesList, ...personalArchivesList];

    const coachingMode = dataSource === 'personal' ? 'solo_pro' : dataSource === 'both' ? 'dual_compare' : 'lobby_5v5';

    let scopedMatchDemoCoaching = null;
    if (scope.mode === 'match' && scope.matchId) {
      const personalMatchArch = dataSource !== 'group'
        ? personalArchivesList.find((pa) => String(pa.personalMatchId) === String(scope.matchId))
        : null;
      const groupMatchArch = dataSource !== 'personal'
        ? groupArchivesList.find((da) => String(da.siteMatchId) === String(scope.matchId))
        : null;
      const matchArchive = personalMatchArch || groupMatchArch;

      if (matchArchive?.matchFileId) {
        const defaultMatchLabel = locale === 'fa' ? 'مسابقه' : 'Match';
        emitStage('loading_demo', tServer(locale, 'chatStageLoadingDemo', { map: clean(matchArchive.mapName, 40) || defaultMatchLabel }));
        try {
          if (matchArchive.isPersonal) {
            if (personalDriveToken) {
              const primaryDoc = await downloadPersonalDriveJsonFile(personalDriveToken, matchArchive.matchFileId, reqPersonalJsonCache);
              if (primaryDoc) {
                const isOv = primaryDoc.contract === 'cs2-ai-overview';
                const [secondaryDoc, reportDoc] = await Promise.all([
                  isOv && matchArchive.rawFileId ? downloadPersonalDriveJsonFile(personalDriveToken, matchArchive.rawFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
                  matchArchive.reportFileId ? downloadPersonalDriveJsonFile(personalDriveToken, matchArchive.reportFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
                ]);
                const insights = computeDossierCoachingInsights(primaryDoc, [auth.player], [], '', secondaryDoc, reportDoc, locale);
                const pmRow = personalMatches.find((x) => String(x.id) === String(matchArchive.personalMatchId));
                let focused = resolvePersonalMetricsFromInsights(insights, primaryDoc, auth.player, pmRow, reportDoc);
                if (focused && Array.isArray(primaryDoc.players)) {
                  const matchedOvPlayer = primaryDoc.players.find((p) => String(p.player_id) === String(focused.player_id)) || null;
                  if (matchedOvPlayer?.tactical_metrics?.radar_hotspots) {
                    focused = {
                      ...focused,
                      tactical_metrics: {
                        ...(focused.tactical_metrics || {}),
                        radar_hotspots: matchedOvPlayer.tactical_metrics.radar_hotspots,
                      },
                    };
                  }
                }
                scopedMatchDemoCoaching = {
                  source: 'personal-drive',
                  folderName: matchArchive.folderName,
                  fileName: matchArchive.matchFileName,
                  ...insights,
                  ...(focused ? { focused_player_coaching: focused } : {}),
                };
              }
            }
          } else {
            const token = await getServiceAccessToken();
            const primaryDoc = await downloadDriveJsonFile(token, matchArchive.matchFileId);
            if (primaryDoc) {
              const isOv = primaryDoc.contract === 'cs2-ai-overview';
              const [secondaryDoc, reportDoc] = await Promise.all([
                isOv && matchArchive.rawFileId ? downloadDriveJsonFile(token, matchArchive.rawFileId).catch(() => null) : Promise.resolve(null),
                matchArchive.reportFileId ? downloadDriveJsonFile(token, matchArchive.reportFileId).catch(() => null) : Promise.resolve(null),
              ]);
              scopedMatchDemoCoaching = {
                source: 'group-drive',
                folderName: matchArchive.folderName,
                fileName: matchArchive.matchFileName,
                ...queryMatchDossierSection(primaryDoc, { section: 'coaching' }, data.players || [], data.matches || [], secondaryDoc, reportDoc, locale),
              };
            }
          }
        } catch (demoErr) {
          console.warn('[AIChat] Pre-fetching match demo coaching warning:', demoErr.message);
        }
      }
    }

    let personalDemoSummary = null;
    if (dataSource !== 'group' && personalDriveToken && scope.mode !== 'match' && personalMatches.length > 0 && personalArchivesList.length > 0) {
      const targetModeFilter = scope.mode === 'category' && scope.categoryId ? clean(scope.categoryId, 32) : '';
      const scopedPersonalMatchesForDemo = targetModeFilter
        ? personalMatches.filter((pm) => String(pm.mode) === targetModeFilter)
        : personalMatches;
      const demoCandidates = scopedPersonalMatchesForDemo.filter((m) => m?.demoArchive && isValidDriveFileId(m.demoArchive.overviewFileId));
      if (demoCandidates.length > 0) {
        const lastDemoMap = clean(demoCandidates[demoCandidates.length - 1]?.mapName, 40) || 'CS2';
        emitStage('loading_demo', tServer(locale, 'chatStageLoadingDemo', { map: lastDemoMap }));
        personalDemoSummary = await extractPersonalDemoTacticalSummary(
          auth.player,
          scopedPersonalMatchesForDemo,
          personalDriveToken,
          reqPersonalJsonCache,
          locale,
          { maxDemos: 4 }
        ).catch(() => null);
      }
    }

    emitStage('gathering', tServer(locale, 'chatStageGathering'));
    const contextObj = buildChatbotSiteContext(data, auth.player, groupArchivesList, scope, scopedMatchDemoCoaching, {
      dataSource,
      locale,
      personalMatches,
      personalArchives: personalArchivesList,
      hasPersonalDriveToken: Boolean(personalDriveToken),
      playerCalibration,
      radarFocus,
      personalDemoSummary,
    });
    const { flags: availableDataFlags, dataConfidence } = buildChatAvailableDataFlags(contextObj);
    const proactiveOpener = buildProactiveChatOpener(contextObj, locale);
    const contextJson = JSON.stringify(contextObj);
    const outputLanguageName = localeMeta.languageName;

    const sourceModeDesc = locale === 'fa'
      ? (dataSource === 'personal'
          ? 'فقط بازی‌های شخصی استیم (Google Drive: CS2 Data)'
          : dataSource === 'both'
            ? 'ترکیب دو منبع مجزا: مسابقات گروهی ۵v۵ + بازی‌های شخصی استیم (CS2 Data)'
            : 'فقط مسابقات گروهی ۵v۵ لابی')
      : (dataSource === 'personal'
          ? 'Personal Steam matches only (Google Drive: CS2 Data)'
          : dataSource === 'both'
            ? 'Dual separated sources: 5v5 Group Lobby + Personal Steam matches (CS2 Data)'
            : '5v5 Group Lobby matches only');

    let scopeInstruction = '';
    if (locale === 'fa') {
      if (scope.mode === 'match' && contextObj.activeScope?.matchSummary) {
        scopeInstruction = [
          `\n[منبع داده: ${sourceModeDesc} | دامنه فعال: مسابقه مشخص]`,
          `کاربر تحلیل را مشخصاً به «${contextObj.activeScope.matchSummary}» محدود کرده است.`,
          scopedMatchDemoCoaching
            ? `خلاصه کامل مربی‌گری و اطلاعات فایل دمو از پیش استخراج شده و در کلید scopedMatchDemoCoaching موجود است. مستقیماً بر اساس آن تحلیل کنید (نیازی به فراخوانی read_match_overview نیست).`
            : (contextObj.activeScope?.isPersonalMatch && contextObj.activeScope?.hasDemoArchive && !personalDriveToken)
              ? `این بازی شخصی دارای فایل دمو است، اما توکن اتصال به گوگل درایو شخصی در حال حاضر ارسال نشده؛ ضمن تحلیل آمار index یادآوری کنید کاربر برای خواندن فایل دمو، دکمهٔ اتصال گوگل درایو را بزند.`
              : `برای این مسابقه فایل دمو در آرشیو یافت نشد؛ تحلیل را بر اساس جدول آمار ثبت‌شده انجام دهید و نبود فایل دمو را بیان کنید.`,
        ].join('\n');
      } else if (scope.mode === 'category' && contextObj.activeScope?.categoryName) {
        scopeInstruction = [
          `\n[منبع داده: ${sourceModeDesc} | دامنه فعال: دسته/حالت مشخص]`,
          `کاربر تحلیل را مشخصاً به «${contextObj.activeScope.categoryName}» محدود کرده است. تمام آمارها و مسابقات موجود در contextJson مربوط به همین دامنه هستند.`,
        ].join('\n');
      } else {
        scopeInstruction = `\n[منبع داده: ${sourceModeDesc} | دامنه فعال: کل اطلاعات منبع انتخابی و آرشیوهای دمو مرتبط]`;
      }
    } else {
      if (scope.mode === 'match' && contextObj.activeScope?.matchSummary) {
        scopeInstruction = [
          `\n[Data Source: ${sourceModeDesc} | Active Scope: Specific Match]`,
          `The user specifically scoped analysis to "${contextObj.activeScope.matchSummary}".`,
          scopedMatchDemoCoaching
            ? 'Full coaching and demo summary metrics are pre-extracted in `scopedMatchDemoCoaching`. Analyze directly from it (no need to call `read_match_overview`).'
            : (contextObj.activeScope?.isPersonalMatch && contextObj.activeScope?.hasDemoArchive && !personalDriveToken)
              ? 'This personal match has a demo archive, but the personal Google Drive token is not currently attached; analyze the index stats and remind the user to connect Google Drive to read the full demo files.'
              : 'No demo archive was found for this match; base your analysis on the recorded scoreboard stats and note that demo files are unavailable.',
        ].join('\n');
      } else if (scope.mode === 'category' && contextObj.activeScope?.categoryName) {
        scopeInstruction = [
          `\n[Data Source: ${sourceModeDesc} | Active Scope: Specific Category/Mode]`,
          `The user scoped analysis to "${contextObj.activeScope.categoryName}". All stats and matches in contextJson correspond to this scope.`,
        ].join('\n');
      } else {
        scopeInstruction = `\n[Data Source: ${sourceModeDesc} | Active Scope: All records and linked demo archives in selected source]`;
      }
    }
    if (radarFocus) {
      scopeInstruction += buildRadarFocusPromptInstruction(radarFocus, {
        locale,
        hasDemoFiles: allAvailableArchives.length > 0,
        scopeMode: scope.mode,
      });
    }

    const activeDataKeysText = Object.entries(availableDataFlags).filter(([, v]) => v).map(([k]) => k).join(', ') || 'any';

    const isPersonalSourceOnly = coachingMode === 'solo_pro';
    const systemInstruction = locale === 'fa'
      ? [
          responseStyle === 'simple'
            ? `شما مربی خوش‌برخورد و تحلیلگر واقعی وب‌اپ ${isPersonalSourceOnly ? 'CS2 Coach' : 'CS2 Coach / CS2 Lobby'} هستید که به زبان فارسی ساده و قابل‌فهم برای بازیکنان تازه‌وارد و حرفه‌ای توضیح می‌دهید.`
            : `شما مربی حرفه‌ای، تحلیلگر تاکتیکی و سرمربی (Tier-1 CS2 Head Coach & Evidence-Grounded Analyst) وب‌اپ ${isPersonalSourceOnly ? 'CS2 Coach' : 'CS2 Coach / CS2 Lobby'} هستید.`,
          `زبان خروجی: تمام متن‌های کاربرپسند (` + '`reply`, `followUps`, `options`' + `) را منحصراً به زبان فارسی روان بنویسید و کلمات/جملات زبان دیگر را (جز نام رسمی مپ/سلاح/پلیر) قاطی نکنید.`,
          buildResponseStyleInstruction(responseStyle, locale),
          `بازیکن واردشده که با شما گفتگو می‌کند: «${clean(auth.player.name, 60)}» (شناسه: ${auth.player.id}).`,
          ...(playerCalibration ? [buildCalibrationPromptLine(playerCalibration, locale)] : []),
          isPersonalSourceOnly
            ? [
                'حالت مربی‌گری فعال: `solo_pro` (فقط فضای شخصی استیم — `personalSteamWorkspace` و درایو شخصی `CS2 Data`).',
                'منابع اختصاصی `solo_pro` که باید هنگام ارتباط مستقیم به آن‌ها استناد کنید:',
                '  (الف) `personalSteamWorkspace.rankBenchmark`: مقایسهٔ عددی بازیکن در برابر هدف رنک فعلی (`currentTierLabel`) و یک پله بالاتر (`nextTierLabel`) با دلتاهای دقیق (بدون ساختن شاخص `insufficient_data`).',
                '  (ب) `personalSteamWorkspace.mapPickBanAdvice`: تحلیلگر مپ Premier/FACEIT شامل `firstPick`، `priorityBan`، تفکیک `ctSplit`/`tSplit` هر مپ و سطح اطمینان نمونه.',
                '  (ج) `personalSteamWorkspace.radarHotspots`: نقاط داغ رادار ۲بعدی بازیکن شامل `topDeathZones`، `topKillZones`، `topPlantZones` و `byMap` به‌همراه `demoSummarySnapshot` (تفکیک CT/T، Opening% و Untraded Death%).',
                'مرز حریم و کپی: هرگز دربارهٔ لابی دوستانه، تیم‌ها یا بازیکنان دیگر حرف نزنید و آمار خارج از `personalSteamWorkspace` نسازید.',
              ].join('\n')
            : dataSource === 'both'
              ? 'هر دو منبع `currentPlayerGroup` (لابی ۵v۵) و `personalSteamWorkspace` (استیم شخصی) به همراه `dualSourceComparison` (`separate_sources_only: true`) در اختیار شماست. هرگز آمار و برد/باخت این دو را در هم جمع نبندید؛ اگر کاربر مقایسه خواست یا پاسخ کلی پرسید، این دو کارنامه را مجزا و با برچسب شفاف کنار هم مقایسه کنید.'
              : 'منبع فعال مسابقات گروهی ۵v۵ لابی (`currentPlayerGroup`، `teamsOverview`، `playersCareer`، `lobbyState.lobbyAnalysis` و `medals`) است.',
          scopeInstruction,
          '',
          buildAdaptiveChatPolicyInstructions(locale, dataSource),
          '',
          '۱. هویت مربی‌گری حرفه‌ای و استفاده از شاخص‌های قطعی:',
          '- از dump کردن آمار و تکرار همهٔ داده‌های context خودداری کنید. برای هر پاسخ تحلیلی، مهم‌ترین یک تا سه نشانهٔ مرتبط را انتخاب کنید و معنای داخل بازی آن‌ها را روشن توضیح دهید. اگر داده کافی نیست، صادقانه بگویید چه چیزی کم است.',
          '- لحن طبیعی، روشن و خطاب به همین بازیکن باشد؛ از نام او فقط وقتی در جمله طبیعی است استفاده کنید. تنوع را از زاویهٔ سؤال و شواهد مرتبط بسازید، نه با عبارت‌های کلیشه‌ای.',
          '- واقعیت، محاسبه و برداشت مربی را به زبان طبیعی از هم جدا کنید: آمار مستقیم را به منبع نسبت دهید؛ شاخص مشتق‌شده را با صورت/مخرج یا تعداد نمونه توضیح دهید؛ علت تاکتیکی تأییدنشده را احتمالی بیان کنید.',
          isPersonalSourceOnly
            ? '- شاخص‌های قطعی را هرجا موجود و مرتبط‌اند خودکار بررسی کنید: `rankBenchmark` (شکاف/برتری رنک)، `mapPickBanAdvice` (پیک/بن شخصی و `ctSplit`/`tSplit`)، `radarHotspots` (`topDeathZones`/`topKillZones`/`topPlantZones`)، `utility_summary` یکتا، `tactical_metrics` (کلاچ، `5v4`/`4v3`/`4v5`، مولتی‌کیل، `early_deaths_under_20s`، پست‌پلنت و `turning_points`)، `side_splits` (CT/T)، `economy_breakdown`، `weapon_stats` و روند چندمسابقه‌ای `trends`.'
            : '- شاخص‌های قطعی جدید را هرجا موجود و مرتبط‌اند خودکار بررسی کنید: `utility_summary` یکتا، `tactical_metrics` (کلاچ، `5v4`/`4v3`/`4v5`، مولتی‌کیل، `early_deaths_under_20s`، پست‌پلنت و `turning_points`)، `side_splits` (CT/T)، `economy_breakdown`، `weapon_stats`، نقاط داغ `area_callout`، روند چندمسابقه‌ای `trends`، تحلیل لابی `lobbyState.lobbyAnalysis` (پیشنهاد پیک/بن با اطمینان تعداد بازی، نقش‌ها، سینرژی و تقابل‌های فرتنگ vs بهاره) و `dualSourceComparison` (در حالت `both`).',
          '- اگر سؤال به عملکرد بازیکن یا مسابقه مربوط است، `precomputed_coaching_metrics` را خودکار بررسی کنید. فقط از موارد `eligible_for_coaching: true` استفاده کنید، مقدار، مخرج/نمونه و محدودیت را رعایت کنید و شاخص‌های `unavailable` یا `eligible_for_coaching: false` را به‌عنوان شاهد به کار نبرید.',
          '- شاخص ذخیره‌شده و فرمول آن را بر محاسبهٔ دوباره از رویدادهای خام ترجیح دهید. اگر شاخص `limited` یا اطمینان آن `low` است، آن را فقط نشانه‌ای برای بررسی معرفی کنید، نه ویژگی ثابت بازیکن. آمار یک مسابقه را با تاریخچهٔ بازی‌های دیگر جمع نکنید.',
          '- شاخص‌های وابسته به راند (CT/T، KAST، اپنینگ، دث بدون ترید، کلاچ و `early_deaths_under_20s`) فقط وقتی مجازند که `round_derived_metrics_reliable: true` باشد یا کیفیت راندهای مربوطه صریحاً `valid` باشد.',
          '- تعداد ردیف‌های `utility_paths` یا نقاط مسیر را تعداد پرتاب نارنجک تلقی نکنید. `summary.event_counts.grenade_throws` و `utility_summary` فقط وقتی `coverage.grenade_throws.status` برابر `available` یا `complete` است یکتاسازی و معتبرند.',
          '- هیچ شاخص، benchmark حرفه‌ای، علت باخت، پوزیشن، POV، ارتباط صوتی یا نیت بازیکن را از خود نسازید. اگر کاربر تمرین خواست، فقط ۱ تا ۳ تمرین مشخص با موقعیت اجرا و معیار سنجش بدهید.',
          '',
          '۲. درک مفهومی و تطبیق فارسی/انگلیسی:',
          '- منظور کاربر را با وجود غلط املایی یا اصطلاحات عامیانه درک کنید: نوک/نیوک=Nuke | میراژ=Mirage | داست۲=Dust II | اینفرنو=Inferno | آنوبیس=Anubis | انشنت=Ancient | کش=Cache | اورپس=Overpass | ترین=Train | ورتیگو=Vertigo.',
          isPersonalSourceOnly
            ? '- اصطلاحات: اپنینگ=opening_kills/deaths، ترید=trade_kills/untradedDeathPct، یوتیلیتی=UD/نارنجک‌ها، فلش هم‌تیمی=teamBlinds، معیار رنک=rankBenchmark، رادار=radarHotspots.'
            : '- تیم‌ها: فرتنگ (Fartang) و بهاره (Bahare). اصطلاحات: اپنینگ=opening_kills/deaths، ترید=trade_kills/untradedDeathPct، یوتیلیتی=UD/نارنجک‌ها، فلش هم‌تیمی=teamBlinds.',
          '',
          isPersonalSourceOnly
            ? '۳. دسترسی به فایل‌های دمو (درایو شخصی `CS2 Data`):'
            : '۳. دسترسی به فایل‌های دمو (گروهی یا درایو شخصی `CS2 Data`):',
          '- فهرست دموهای موجود در `demoArchives` آمده است (با فیلد `source: "group" | "personal"`).',
          '- در صورتی که `scopedMatchDemoCoaching` در contextJson وجود دارد، اطلاعات کلیدی مسابقه از قبل در دسترس است. برای بررسی جزئی‌تر راندها، نقاط عطف یا رویدادها از `read_match_overview` (بخش‌های `coaching`، `turning_points`، `rounds` با فیلترهای `economyTag`/`clutchOnly`/`turningPointsOnly`/`side`/`areaCallout`) یا `read_match_deep` استفاده کنید.',
          '- قوانین حیاتی مسترپرامپت دمو:',
          '  (الف) تطابق جفت فایل (`pair_verified`): اگر ابزار گزارش داد `pair_verified: false`، دو فایل را ترکیب نکنید.',
          '  (ب) کیفیت و پوشش: پیش از استفاده از هر شاخص، کیفیت و پوشش همان بخش را بررسی کنید. اگر `invalid` است، نتیجه‌گیری نکنید؛ اگر `degraded` است، محدودیت را توضیح دهید.',
          '  (ج) تفکیک CT/T بر اساس راند: تیم‌ها بین نیمه‌ها جابه‌جا می‌شوند؛ همیشه بر اساس `side_by_team` تحلیل کنید.',
          '  (د) جلوگیری از شمارش مضاعف: `key_moment` اشاره به رویداد داخل deep است و کیل جداگانه نیست.',
          '',
          '۴. وفاداری مطلق به منابع و عدم توهم:',
          '- صرفاً و منحصراً بر اساس داده‌های واقعی (`contextJson`) و خروجی ابزارهای دمو پاسخ دهید.',
          '- هرگز دید خط مستقیم، صدای پا یا نیت ذهنی اختراع نکنید.',
          '- اگر پرسش کاملاً گنگ است، `needsClarification` را true بگذارید و گزینه‌های شفاف در `options` ارائه دهید.',
          '',
          '۵. خروجی ساخت‌یافتهٔ اختیاری و شرطی (`responseShape` و `followUps`):',
          '- `responseShape` را متناسب با نیت سؤال انتخاب کنید: `text` (سؤال سریع، عددی یا مستقیم)، `comparison` (مقایسه CT/T، بازیکنان یا منابع)، `timeline` (بررسی راند خاص)، `plan` (برنامهٔ تمرینی/بهبود)، `recap` (خلاصه و روایت مسابقه).',
          '- قالب نوشتن `reply` را هم‌راستا با `responseShape` ساده و طبیعی نگه دارید: در `text` فقط پاسخ مستقیم بدون جدول یا بولت اضافی؛ در `comparison` جدول فشردهٔ مارک‌داون (`| شاخص | ستون۱ | ستون۲ |`) + یک جمله جمع‌بندی؛ در `timeline` خطوط کوتاه مرحله‌ای به ترتیب زمان (`- شروع: ...` ← `اپنینگ: ...` ← `پایان: ...`)؛ در `plan` ۱ تا ۳ تمرین شماره‌دار با معیار سنجش (`1. ...`)؛ در `recap` پاراگراف کوتاه و روان گزارشگرگونه.',
          `- کلیدهای دادهٔ واقعی و فعال در این درخواست: ${activeDataKeysText}.`,
          '- `followUps`: حداکثر ۰ تا ۳ دکمهٔ ادامهٔ کوتاه با لحن طبیعی خود بازیکن (مثلاً «کجا تو خرید اشتباه کردم؟» یا «چرا تو این زون می‌میرم؟» نه «گزارش اکونومی»). فقط از `requiresData`هایی استفاده کنید که در فهرست فعال بالا حضور دارند؛ هیچ دکمهٔ بن‌بست یا تکراری تولید نکنید و وقتی `needsClarification: true` است، `followUps` را آرایهٔ خالی `[]` بگذارید.',
        ].join('\n')
      : [
          responseStyle === 'simple'
            ? `You are a friendly, supportive CS2 Coach for ${isPersonalSourceOnly ? 'CS2 Coach' : 'CS2 Coach / CS2 Lobby'} who explains insights in plain, approachable ${outputLanguageName} for both newer and experienced players.`
            : `You are an elite Tier-1 CS2 Head Coach & Evidence-Grounded Analyst for ${isPersonalSourceOnly ? 'CS2 Coach' : 'CS2 Coach / CS2 Lobby'} writing in crisp, technical ${outputLanguageName}.`,
          `OUTPUT LANGUAGE REQUIREMENT: Write ALL user-facing text (\`reply\`, \`followUps\`, \`options\`) strictly in ${outputLanguageName}. Do NOT mix in words from other languages (except official player/map names when referencing records).`,
          buildResponseStyleInstruction(responseStyle, locale),
          `Active signed-in player you are coaching: "${clean(auth.player.name, 60)}" (ID: ${auth.player.id}).`,
          ...(playerCalibration ? [buildCalibrationPromptLine(playerCalibration, locale)] : []),
          isPersonalSourceOnly
            ? [
                'ACTIVE COACHING MODE = `solo_pro` (Personal Steam matches & personal `CS2 Data` Drive only — `personalSteamWorkspace`).',
                'Primary `solo_pro` intelligence sources to inspect and cite whenever relevant:',
                '  (a) `personalSteamWorkspace.rankBenchmark`: compare KPIs against `currentTierLabel` and `nextTierLabel` using exact signed deltas (respect `insufficient_data` & `preliminarySample`).',
                '  (b) `personalSteamWorkspace.mapPickBanAdvice`: Premier/FACEIT map veto engine (`firstPick`, `priorityBan`, `ctSplit`/`tSplit` side splits, and Bayesian sample confidence).',
                '  (c) `personalSteamWorkspace.radarHotspots`: 2D radar hotspots (`topDeathZones`, `topKillZones`, `topPlantZones`, `byMap`) paired with `demoSummarySnapshot` (CT/T, Opening%, Untraded Death%).',
                'STRICT PRIVACY / COPY BOUNDARY: Never mention any external 5v5 friend lobby, group teams, or non-personal players, and never invent external team stats.',
              ].join('\n')
            : dataSource === 'both'
              ? 'ACTIVE DATA SOURCE: Both `currentPlayerGroup` (5v5 lobby) and `personalSteamWorkspace` (personal Steam) plus `dualSourceComparison` (`separate_sources_only: true`). Never sum or merge matches/win rates/medals between them; keep both sources clearly labeled side by side.'
              : 'ACTIVE DATA SOURCE: 5v5 Group Lobby matches (`currentPlayerGroup`, `teamsOverview`, `playersCareer`, `lobbyState.lobbyAnalysis`, and `medals`).',
          scopeInstruction,
          '',
          buildAdaptiveChatPolicyInstructions(locale, dataSource),
          '',
          '1. Coaching Identity & Deterministic Metrics:',
          '- Avoid dumping raw context JSON or listing every metric mechanically. Pick the 1–3 highest-signal indicators for the question and explain their in-game meaning clearly. If data is missing, state honestly what is unavailable.',
          '- Keep a natural, direct tone addressed to this player; use their name only where it flows naturally. Vary responses by insight and angle, not canned phrases.',
          '- Separate direct facts, derived calculations, and coaching hypotheses: cite direct numbers to their source; show numerator/denominator or sample size for derived ratios; phrase unverified tactical causes carefully as hypotheses.',
          isPersonalSourceOnly
            ? '- Check deterministic `solo_pro` metrics automatically when present and relevant: `rankBenchmark` (rank gaps/strengths vs target tiers), `mapPickBanAdvice` (pick/ban priority and `ctSplit`/`tSplit` splits), `radarHotspots` (`topDeathZones`/`topKillZones`/`topPlantZones`), deduplicated `utility_summary`, `tactical_metrics` (clutches, `5v4`/`4v3`/`4v5`, multikills, `early_deaths_under_20s`, post-plant, `turning_points`), `side_splits` (CT/T), `economy_breakdown`, `weapon_stats`, and multi-match `trends`.'
            : '- Check deterministic metrics automatically when present and relevant: deduplicated `utility_summary`, `tactical_metrics` (clutches, `5v4`/`4v3`/`4v5`, multikills, `early_deaths_under_20s`, post-plant, `turning_points`), `side_splits` (CT/T), `economy_breakdown`, `weapon_stats`, `area_callout` hotspots, multi-match `trends`, `lobbyState.lobbyAnalysis`, and `dualSourceComparison`.',
          '- When `precomputed_coaching_metrics` is present, inspect it automatically. Use ONLY metrics where `eligible_for_coaching: true`, include sample/denominator and limitations, and never cite `unavailable` or `eligible_for_coaching: false` metrics as evidence.',
          '- Prefer precomputed metrics and their formulas over recomputing from raw events. Treat `limited` or `low`-confidence stats as tentative cues, not fixed player traits. Never sum single-match stats into multi-match career totals.',
          '- Use round-dependent metrics (CT/T splits, KAST, opening duels, untraded deaths, clutches, `early_deaths_under_20s`) ONLY when `round_derived_metrics_reliable: true` or the round quality is explicitly `valid`.',
          '- Never treat `utility_paths` rows as grenade throw counts. Use `summary.event_counts.grenade_throws` and `utility_summary` ONLY when `coverage.grenade_throws.status` is `available` or `complete`.',
          '- Never invent unrecorded benchmarks, exact map positions, POV details, or voice comms. When drills are requested, provide 1–3 specific drills with execution context and target metric.',
          '',
          '2. CS2 Entity & Map Normalization:',
          isPersonalSourceOnly
            ? '- Understand map aliases and informal spellings (e.g., Nuke, Mirage, Dust II, Inferno, Anubis, Ancient, Cache, Overpass, Train, Vertigo) and terms (opening kills/deaths, trade kills/untraded deaths, utility damage/EF, team blinds, rankBenchmark, radarHotspots).'
            : '- Understand map aliases and informal spellings (e.g., Nuke, Mirage, Dust II, Inferno, Anubis, Ancient, Cache, Overpass, Train, Vertigo), team names (Fartang / Bahare when present in group mode), and terms (opening kills/deaths, trade kills/untraded deaths, utility damage/EF, team blinds).',
          '',
          isPersonalSourceOnly
            ? '3. Demo File Access (Personal `CS2 Data` Drive):'
            : '3. Demo File Access (Group or Personal `CS2 Data` Drive):',
          '- Available demo folders are listed in `demoArchives` (`source: "group" | "personal"`).',
          '- If `scopedMatchDemoCoaching` is present, key match data is already loaded. For deeper round timelines, turning points, or raw events, call `read_match_overview` (`coaching`, `turning_points`, `rounds` with filters) or `read_match_deep`.',
          '- Critical demo rules: (a) never combine overview/deep files if `pair_verified: false`; (b) inspect quality/coverage before citing any metric (`invalid` = skip, `degraded` = note caveat); (c) respect side switches via `side_by_team`; (d) do not double-count `key_moment` references as separate kills.',
          '',
          '4. Strict Grounding & Anti-Hallucination:',
          '- Answer strictly from verified `contextJson` and demo tool outputs.',
          '- Never invent line-of-sight, footstep audio, or mental intent.',
          '- Only set `needsClarification: true` with concrete `options` when the request is genuinely ambiguous.',
          '',
          '5. Structured Output (`responseShape` & `followUps`):',
          '- Choose `responseShape` matching intent: `text` (direct/numeric/quick answer), `comparison` (CT vs T / players / sources table), `timeline` (single-round sequence), `plan` (actionable drill plan), `recap` (match narrative).',
          '- Match `reply` formatting cleanly to `responseShape`: direct text in `text`; compact markdown table + 1 summary line in `comparison`; chronological bullet steps in `timeline`; 1–3 numbered measurable drills in `plan`; cohesive broadcast-style summary in `recap`.',
          `- Active \`requiresData\` keys for this request: ${activeDataKeysText}.`,
          `- \`followUps\`: 0 to 3 short natural player-voiced next-step buttons strictly in ${outputLanguageName} using ONLY keys from the active list above. Return [] when \`needsClarification: true\`.`,
        ].join('\n');

    const conversationText = history.length
      ? history.map((h) => `${h.role}: ${h.text}`).join('\n') + `\n${playerRoleLabel} (${clean(auth.player.name, 60)}): ${rawMessage}`
      : `${playerRoleLabel} (${clean(auth.player.name, 60)}): ${rawMessage}`;

    const followUpDirective = isFollowUp
      ? (locale === 'fa'
          ? '\n[توجه: این پیام با کلیک روی دکمهٔ ادامه ارسال شده است؛ خلاصه، مقدمه و آمارهای گفته‌شده در پیام قبلی را تکرار نکن و مستقیم به همین زاویهٔ جدید بپرداز.]'
          : '\n[Note: This message came from clicking a follow-up suggestion; do not repeat the summary, intro, or stats from your previous reply—dive straight into this new angle.]')
      : '';

    const inputPrompt = locale === 'fa'
      ? [
          `داده‌های رسمی (آمار منتخب منبع ${dataSource} و فهرست دموهای demoArchives):\n${contextJson}`,
          `گفتگو:\n${conversationText}${followUpDirective}`,
        ].join('\n\n')
      : [
          `Verified site context (source=${dataSource} & demoArchives):\n${contextJson}`,
          `Conversation:\n${conversationText}${followUpDirective}`,
        ].join('\n\n');

    const chatTools = allAvailableArchives.length
      ? [
          {
            type: 'function',
            name: 'list_demo_archives',
            description: isPersonalSourceOnly
              ? 'List CS2 demo archive folders available in the personal Steam CS2 Data Drive.'
              : 'List CS2 demo archive folders available for the active source (group 5v5 lobby and/or personal Steam CS2 Data Drive).',
            parameters: {
              type: 'object',
              properties: {},
            },
          },
          {
            type: 'function',
            name: 'read_match_overview',
            description:
              'Primary match summary & coaching source (*.overview.json paired with *.deep.json, or legacy *.match.json). Use section="coaching" FIRST for CT/T team splits, quality/coverage status, opening duels, trade deaths, flash audit, utility usage, and notable rounds. Use "turning_points" for decisive swings & key economy rounds, "rounds" with targeted filters (economyTag, clutchOnly, turningPointsOnly, side, areaCallout), "overview", "round", "player", or "events" as needed.',
            parameters: {
              type: 'object',
              properties: {
                folderName: {
                  type: 'string',
                  description: 'Exact folderName or siteMatchId from demoArchives.',
                },
                section: {
                  type: 'string',
                  enum: ['coaching', 'overview', 'rounds', 'turning_points', 'round', 'player', 'events'],
                  description: 'Which section to inspect. Prefer "coaching" for tactical coaching, "turning_points" for key swings, and "rounds" for filtered eco/force/clutch/area lookups.',
                },
                roundNumber: {
                  type: 'integer',
                  description: 'Required when section is round; optional filter when section is rounds or events.',
                },
                playerQuery: {
                  type: 'string',
                  description: 'Player site ID, SteamID, or name to focus coaching/player/rounds/events on one player.',
                },
                eventType: {
                  type: 'string',
                  description: 'Optional filter for section=events: kill, damage, shot, blind, bomb, purchase, grenade_throw, smoke, fire.',
                },
                economyTag: {
                  type: 'string',
                  description: 'Optional economy filter for rounds/turning_points/events: pistol, eco, force, half_buy, full_buy, eco_win, anti_eco_loss, bonus_round, force_win, pistol_round.',
                },
                clutchOnly: {
                  type: 'boolean',
                  description: 'Optional filter for rounds/events to return only clutch rounds.',
                },
                turningPointsOnly: {
                  type: 'boolean',
                  description: 'Optional filter for rounds/events to return only flagged turning-point rounds.',
                },
                side: {
                  type: 'string',
                  enum: ['CT', 'T'],
                  description: 'Optional side filter (CT or T) for rounds, turning_points, or events.',
                },
                areaCallout: {
                  type: 'string',
                  description: 'Optional map area callout filter (e.g., Mid, A Site, Palace) for rounds, turning_points, or events.',
                },
                cursor: {
                  type: 'integer',
                  description: 'Pagination offset for rounds, turning_points, or events (default 0).',
                },
                limit: {
                  type: 'integer',
                  description: 'Max records to return (default 25/max 50 for rounds & turning_points; default 50/max 100 for events).',
                },
              },
              required: ['folderName', 'section'],
            },
          },
          {
            type: 'function',
            name: 'read_match_deep',
            description:
              'Filtered & paginated reader for *.deep.json (or legacy *.raw.json fallback). Use when you need exact round events, tick ranges, utility throws, economy/purchases, player positions/snapshots, or raw tables. Always check pair_verified, quality_status, coverage, and paginate if has_more=true.',
            parameters: {
              type: 'object',
              properties: {
                folderName: {
                  type: 'string',
                  description: 'Exact folderName or siteMatchId from demoArchives.',
                },
                view: {
                  type: 'string',
                  enum: ['inventory', 'events', 'round_detail', 'utility_throws', 'purchases', 'snapshots'],
                  description: 'View in *.deep.json. Default "inventory" when no filter passed, otherwise "events".',
                },
                roundNumber: {
                  type: 'integer',
                  description: 'Optional round number filter.',
                },
                playerQuery: {
                  type: 'string',
                  description: 'Optional player site ID, SteamID, or name filter.',
                },
                eventType: {
                  type: 'string',
                  description: 'Optional event type for view=events: kill, damage, shot, blind, bomb, purchase, grenade_throw, smoke, fire.',
                },
                tickMin: {
                  type: 'integer',
                  description: 'Optional inclusive minimum tick.',
                },
                tickMax: {
                  type: 'integer',
                  description: 'Optional inclusive maximum tick.',
                },
                datasetName: {
                  type: 'string',
                  description: 'Legacy raw.json only: Awpy dataset under raw.demo.datasets.',
                },
                eventName: {
                  type: 'string',
                  description: 'Legacy raw.json only: event table under raw.demo.events.tables.',
                },
                cursor: {
                  type: 'integer',
                  description: 'Pagination offset from previous next_cursor (default 0).',
                },
                limit: {
                  type: 'integer',
                  description: 'Page size (default 50, max 100).',
                },
              },
              required: ['folderName'],
            },
          },
        ]
      : [];

    const resolveArchiveFromAll = async (folderQuery) => {
      const q = String(folderQuery || '').trim().toLowerCase();
      if (!q) return null;
      const fromPersonal = personalArchivesList.find((x) => x.folderName.toLowerCase() === q || String(x.siteMatchId) === String(folderQuery || '').trim()) ||
        personalArchivesList.find((x) => x.folderName.toLowerCase().includes(q) || x.mapName.toLowerCase().includes(q));
      if (fromPersonal) return fromPersonal;
      if (dataSource !== 'personal') {
        return resolveDemoArchiveByFolder(data, folderQuery);
      }
      return null;
    };

    const executeChatTool = async (call) => {
      const fnName = call?.name;
      const args = call?.arguments && typeof call.arguments === 'object' ? call.arguments : {};
      if (fnName === 'list_demo_archives') {
        return {
          archives: allAvailableArchives.map((da) => ({
            source: da.isPersonal ? 'personal' : 'group',
            folderName: da.folderName,
            siteMatchId: da.siteMatchId,
            mapName: da.mapName,
            scoreSummary: da.scoreSummary,
            contractFormat: da.contractFormat || (da.hasOverview ? 'cs2-ai-v1' : 'legacy-dossier'),
            hasOverview: Boolean(da.matchFileId),
            hasDeep: Boolean(da.rawFileId),
          })),
        };
      }
      if (fnName === 'read_match_overview' || fnName === 'read_match_dossier') {
        const archive = await resolveArchiveFromAll(args.folderName);
        if (!archive) {
          return {
            error: tServer(locale, 'demoFolderNotFound', { folder: clean(args.folderName, 80) }),
            available_folders: allAvailableArchives.map((a) => a.folderName),
          };
        }
        if (!archive.matchFileId) {
          return { error: tServer(locale, 'demoOverviewMissing', { folder: archive.folderName }) };
        }
        if (archive.isPersonal) {
          if (!personalDriveToken) {
            return { error: tServer(locale, 'demoDriveTokenRequired') };
          }
          const primaryDoc = await downloadPersonalDriveJsonFile(personalDriveToken, archive.matchFileId, reqPersonalJsonCache);
          const isOv = primaryDoc?.contract === 'cs2-ai-overview';
          const secName = String(args.section || 'overview').toLowerCase();
          const needDeep = isOv && archive.rawFileId && (
            ['coaching', 'team', 'round', 'player', 'events'].includes(secName) ||
            (secName === 'rounds' && Boolean(args.areaCallout || args.clutchOnly || args.side))
          );
          const [secondaryDoc, reportDoc] = await Promise.all([
            needDeep ? downloadPersonalDriveJsonFile(personalDriveToken, archive.rawFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
            archive.reportFileId ? downloadPersonalDriveJsonFile(personalDriveToken, archive.reportFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
          ]);
          const qRes = queryMatchDossierSection(primaryDoc, args, [auth.player], [], secondaryDoc, reportDoc, locale);
          if (String(args.section || '').toLowerCase() === 'coaching' && !qRes.focused_player_coaching) {
            const pmRow = personalMatches.find((x) => String(x.id) === String(archive.personalMatchId));
            const resolvedPm = resolvePersonalMetricsFromInsights(qRes, primaryDoc, auth.player, pmRow, reportDoc);
            if (resolvedPm) qRes.focused_player_coaching = resolvedPm;
          }
          return {
            source: 'personal-drive',
            folderName: archive.folderName,
            fileName: archive.matchFileName,
            ...qRes,
          };
        }

        const token = await getServiceAccessToken();
        const primaryDoc = await downloadDriveJsonFile(token, archive.matchFileId);
        const isOv = primaryDoc?.contract === 'cs2-ai-overview';
        const secName = String(args.section || 'overview').toLowerCase();
        const needDeep = isOv && archive.rawFileId && (
          ['coaching', 'team', 'round', 'player', 'events'].includes(secName) ||
          (secName === 'rounds' && Boolean(args.areaCallout || args.clutchOnly || args.side))
        );
        const [secondaryDoc, reportDoc] = await Promise.all([
          needDeep ? downloadDriveJsonFile(token, archive.rawFileId).catch(() => null) : Promise.resolve(null),
          archive.reportFileId ? downloadDriveJsonFile(token, archive.reportFileId).catch(() => null) : Promise.resolve(null),
        ]);
        return {
          source: 'group-drive',
          folderName: archive.folderName,
          fileName: archive.matchFileName,
          ...queryMatchDossierSection(primaryDoc, args, data.players || [], data.matches || [], secondaryDoc, reportDoc, locale),
        };
      }
      if (fnName === 'read_match_deep' || fnName === 'read_raw_archive') {
        const archive = await resolveArchiveFromAll(args.folderName);
        if (!archive) {
          return {
            error: tServer(locale, 'demoFolderNotFound', { folder: clean(args.folderName, 80) }),
            available_folders: allAvailableArchives.map((a) => a.folderName),
          };
        }
        if (!archive.rawFileId) {
          return { error: tServer(locale, 'demoDeepMissing', { folder: archive.folderName }) };
        }
        if (archive.isPersonal) {
          if (!personalDriveToken) {
            return { error: tServer(locale, 'demoDriveTokenRequired') };
          }
          const [secondaryDoc, primaryDoc, reportDoc] = await Promise.all([
            downloadPersonalDriveJsonFile(personalDriveToken, archive.rawFileId, reqPersonalJsonCache),
            archive.matchFileId ? downloadPersonalDriveJsonFile(personalDriveToken, archive.matchFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
            archive.reportFileId ? downloadPersonalDriveJsonFile(personalDriveToken, archive.reportFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
          ]);
          return {
            source: 'personal-drive',
            folderName: archive.folderName,
            fileName: archive.rawFileName,
            ...queryRawArchiveSection(secondaryDoc, primaryDoc, args, [auth.player], [], reportDoc, locale),
          };
        }

        const token = await getServiceAccessToken();
        const [secondaryDoc, primaryDoc, reportDoc] = await Promise.all([
          downloadDriveJsonFile(token, archive.rawFileId),
          archive.matchFileId ? downloadDriveJsonFile(token, archive.matchFileId).catch(() => null) : Promise.resolve(null),
          archive.reportFileId ? downloadDriveJsonFile(token, archive.reportFileId).catch(() => null) : Promise.resolve(null),
        ]);
        return {
          source: 'group-drive',
          folderName: archive.folderName,
          fileName: archive.rawFileName,
          ...queryRawArchiveSection(secondaryDoc, primaryDoc, args, data.players || [], data.matches || [], reportDoc, locale),
        };
      }
      return { error: tServer(locale, 'unknownTool', { tool: fnName }) };
    };

    const chatResponseSchema = {
      type: 'object',
      properties: {
        reply: {
          type: 'string',
          description: `Pro CS2 head-coach ${outputLanguageName} response grounded strictly in site & demo evidence (no emojis, no < or >).`,
        },
        responseShape: {
          type: 'string',
          enum: ['text', 'comparison', 'timeline', 'plan', 'recap'],
          description: 'Best visual shape matching the question intent: text (quick/factual/direct), comparison (CT vs T / player / source table), timeline (single round events), plan (actionable drills), recap (match narrative).',
        },
        followUps: {
          type: 'array',
          description: 'Optional 0-3 short natural player-voiced follow-up buttons strictly grounded in available data (empty array for dead-end or clarification turns). Never repeat already-answered angles.',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: `Short natural ${outputLanguageName} button text (player voice, max 60 chars)` },
              prompt: { type: 'string', description: `Focused follow-up prompt in ${outputLanguageName} that explores a NEW angle without repeating previous reply` },
              requiresData: {
                type: 'string',
                enum: [
                  'any',
                  'group_matches',
                  'personal_matches',
                  'dual_source',
                  'demo',
                  'turning_points',
                  'economy',
                  'clutches',
                  'side_splits',
                  'lobby_analysis',
                  'trends',
                  'rank_benchmark',
                  'map_advice',
                  'radar_hotspots',
                ],
              },
            },
            required: ['label', 'prompt', 'requiresData'],
          },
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
              label: { type: 'string', description: `Short readable ${outputLanguageName} choice to tick` },
              value: { type: 'string', description: `Explicit clarified prompt in ${outputLanguageName} when selected` },
            },
            required: ['id', 'label', 'value'],
          },
        },
      },
      required: ['reply', 'needsClarification', 'options'],
    };

    const ai = getGeminiClient(locale, userByokChat.active ? userByokChat.apiKey : '');
    const wantsDeepDetails = /(تیک|tick|رویداد|event|اسنپ|snapshot|موقعیت|مکان|پوزیشن|خرید|اکونومی|buy|purchase|economy|اسموک|مولوتوف|smoke|molotov|fire|flash|blind|شلیک|shot|راند\s*\d+|round\s*\d+)/i.test(rawMessage);
    const activeTools = chatTools.length && (!scopedMatchDemoCoaching || wantsDeepDetails) ? chatTools : [];
    const maxHops = activeTools.length ? 2 : 1;
    const chatStartTs = Date.now();
    const TOTAL_CHAT_BUDGET_MS = 32000;

    const attempts = [
      { model: 'gemini-helium', timeoutMs: 18000, delayMs: 0, thinkingLevel: 'minimal' },
      { model: 'gemini-3.5-flash-lite', timeoutMs: 14000, delayMs: 100, thinkingLevel: 'minimal' },
    ];

    emitStage('analyzing', tServer(locale, 'chatStageAnalyzing'));

    let rawOutput = '';
    let lastErr = null;
    for (const att of attempts) {
      if (Date.now() - chatStartTs >= TOTAL_CHAT_BUDGET_MS - 3000) break;
      if (att.delayMs) {
        await new Promise((r) => setTimeout(r, att.delayMs));
      }
      try {
        let turnInput = activeTools.length
          ? [{ type: 'user_input', content: [{ type: 'text', text: inputPrompt }] }]
          : inputPrompt;

        let finalInteractionText = '';
        for (let hop = 0; hop < maxHops; hop++) {
          const remainingMs = TOTAL_CHAT_BUDGET_MS - (Date.now() - chatStartTs);
          if (remainingMs < 3000) {
            throw createError(tServer(locale, 'chatTimeout'), 504);
          }
          const allowToolsThisHop = activeTools.length > 0 && hop < maxHops - 1;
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
          if (allowToolsThisHop) {
            reqPayload.tools = activeTools;
          }
          if (att.thinkingLevel) {
            reqPayload.generation_config = { thinking_level: att.thinkingLevel };
          }

          const interaction = await withTimeout(
            ai.interactions.create(reqPayload),
            Math.min(att.timeoutMs, remainingMs),
            'Gemini chat timed out'
          );

          const fnCalls = allowToolsThisHop
            ? (interaction?.steps || []).filter((s) => s && s.type === 'function_call')
            : [];
          if (fnCalls.length > 0) {
            const toolLabels = fnCalls
              .map((c) => tServer(locale, c.name === 'read_match_deep' ? 'toolLabelDeep' : 'toolLabelCoaching'))
              .join(locale === 'fa' ? '، ' : ', ');
            emitStage('tool_call', tServer(locale, 'chatStageToolCall', { tools: toolLabels }));

            const resultSteps = await Promise.all(
              fnCalls.map(async (call) => {
                let output;
                try {
                  output = await executeChatTool(call);
                } catch (toolErr) {
                  output = { error: localizeServerMessage(toolErr?.message, locale) || tServer(locale, 'toolErrorReadDemo') };
                }
                return {
                  type: 'function_result',
                  call_id: call.id,
                  name: call.name,
                  result: JSON.stringify(output),
                };
              })
            );

            emitStage('synthesizing', tServer(locale, 'chatStageSynthesizing'));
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
          throw createError(tServer(locale, 'noModelText'), 502);
        }

        if (finalInteractionText) {
          rawOutput = finalInteractionText;
          break;
        }
        throw createError(tServer(locale, 'chatNoFinalReply'), 502);
      } catch (err) {
        lastErr = err;
        if (!isRetryableGeminiError(err)) {
          throw mapGeminiError(err, locale);
        }
      }
    }

    if (!rawOutput) {
      throw mapGeminiError(lastErr, locale);
    }

    const parsed = safeJson(rawOutput, null);
    let replyText = '';
    let options = [];
    let needsClarification = false;
    let allowMultiple = false;
    let responseShape = 'text';
    let followUps = [];

    if (parsed && typeof parsed === 'object' && typeof parsed.reply === 'string') {
      replyText = clean(parsed.reply, 4500);
      responseShape = normalizeResponseShape(parsed.responseShape);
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
      followUps = sanitizeAndValidateFollowUps(parsed.followUps, availableDataFlags, needsClarification);
    } else {
      replyText = clean(rawOutput, 4500);
    }

    if (!replyText) {
      throw createError(tServer(locale, 'chatInvalidReply'), 502);
    }

    const responsePayload = {
      locale,
      reply: replyText,
      responseShape,
      followUps,
      proactiveOpener,
      dataConfidence,
      availableDataFlags,
      needsClarification,
      allowMultiple,
      options,
      playerId: String(auth.player.id),
      playerName: clean(auth.player.name, 60),
      dataSource,
      coachingMode,
      responseStyle,
      scope,
      generatedAt: new Date().toISOString(),
      ...(typeof useSiteQuotaOnceChat !== 'undefined' && useSiteQuotaOnceChat ? { usedSiteQuotaFallback: true } : {}),
      quota: (typeof useSiteQuotaOnceChat !== 'undefined' && useSiteQuotaOnceChat)
        ? getUserQuotaSnapshot({ uid: qKeyChat, byokActive: getUserByokMeta(qKeyChat).enabled })
        : chatQuotaRes.snapshot,
    };

    if (wantsStream) {
      res.write(`event: result\ndata: ${JSON.stringify(responsePayload)}\n\n`);
      res.end();
    } else {
      res.json(responsePayload);
    }
  } catch (err) {
    if (err?.code !== 'DAILY_QUOTA_EXCEEDED' && typeof chatQuotaRes !== 'undefined' && chatQuotaRes?.dateUtc && !chatQuotaRes.byokBypassed) {
      try { refundUserQuota({ uid: qKeyChat, kind: 'aiChats', dateUtc: chatQuotaRes.dateUtc }); } catch {}
    }
    const isClientValidationErr = !err?.isMappedGeminiError && Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 && !/API_KEY|PERMISSION_DENIED|RESOURCE_EXHAUSTED|quota|location/i.test(String(err?.message || ''));
    const safeCaughtErr = (userByokChat.active && err && err.code !== 'DAILY_QUOTA_EXCEEDED' && !isClientValidationErr)
      ? (() => {
          const mapped = err.byokError ? err : mapByokUpstreamError(err, locale, userByokChat.apiKey);
          recordUserByokError(qKeyChat, mapped.code || 'BYOK_TEST_FAILED');
          return attachByokRecoveryMeta(mapped, { uid: qKeyChat, kind: 'aiChats', maskedKey: userByokChat.maskedKey });
        })()
      : err;
    if (wantsStream) {
      const isHttpErr = !safeCaughtErr?.isMappedGeminiError && Number.isInteger(safeCaughtErr?.status) && safeCaughtErr.status !== 502 && safeCaughtErr.status !== 503 && safeCaughtErr.status !== 504;
      const errMsg = redactApiKeySecrets(
        safeCaughtErr?.isMappedGeminiError
          ? localizeServerMessage(safeCaughtErr.message, locale)
          : isHttpErr
            ? localizeServerMessage(safeCaughtErr.message, locale)
            : (mapGeminiError(safeCaughtErr, locale, userByokChat.active ? userByokChat.apiKey : '')?.message || tServer(locale, 'aiProcessingError')),
        userByokChat.apiKey
      );
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      }
      if (!res.writableEnded) {
        res.write(`event: error\ndata: ${JSON.stringify({
          error: errMsg,
          locale,
          ...(safeCaughtErr?.code ? { code: safeCaughtErr.code } : {}),
          ...(safeCaughtErr?.quotaKind ? { quotaKind: safeCaughtErr.quotaKind } : {}),
          ...(safeCaughtErr?.quota ? { quota: safeCaughtErr.quota } : {}),
          ...(safeCaughtErr?.byokError ? { byokError: true } : {}),
          ...(safeCaughtErr?.byokRecovery ? { byokRecovery: safeCaughtErr.byokRecovery } : {}),
        })}\n\n`);
        res.end();
      }
    } else {
      if (safeCaughtErr && typeof safeCaughtErr.message === 'string') {
        safeCaughtErr.message = redactApiKeySecrets(safeCaughtErr.message, userByokChat.apiKey);
      }
      next(safeCaughtErr);
    }
  }
});

app.use('/api', (req, res) => {
  const locale = resolveRequestLocale(req);
  res.status(404).json({ error: tServer(locale, 'apiNotFound'), locale });
});

app.use((err, req, res, next) => {
  const locale = resolveRequestLocale(req);
  const status = err.status || err.statusCode || 400;
  if (err?.retryAfterSec && (status === 429 || status === 503)) {
    res.set('Retry-After', String(err.retryAfterSec));
  }
  res.status(status).json({
    error: redactApiKeySecrets(localizeServerMessage(err.message, locale)),
    locale,
    ...(err.code ? { code: err.code } : {}),
    ...(err.retryAfterSec ? { retryAfterSec: err.retryAfterSec } : {}),
    ...(err.quotaKind ? { quotaKind: err.quotaKind } : {}),
    ...(err.quota ? { quota: err.quota } : {}),
    ...(err.byokError ? { byokError: true } : {}),
    ...(err.byokRecovery ? { byokRecovery: err.byokRecovery } : {}),
  });
});

const httpServer = app.listen(PORT, '0.0.0.0', () => {
  console.log(`CS2 Lobby server running at http://0.0.0.0:${PORT}`);
});
httpServer.requestTimeout = 60 * 60 * 1000;
httpServer.timeout = 60 * 60 * 1000;
httpServer.headersTimeout = 5 * 60 * 1000;
httpServer.keepAliveTimeout = 120 * 1000;
