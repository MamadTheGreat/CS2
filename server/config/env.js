import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..', '..');

export const DEMO_EXTRACTOR_DIR = path.join(ROOT_DIR, 'demo-extractor');
export const DEMO_TEMP_ROOT = '/tmp/cs2-demo-jobs';
export const DEMO_MAX_UPLOAD_MB = Math.max(50, Math.min(600, Math.floor(Number(process.env.DEMO_MAX_UPLOAD_MB) || 600)));
export const DEMO_MAX_BYTES = DEMO_MAX_UPLOAD_MB * 1024 * 1024;
export const DEMO_MAX_DECOMPRESSED_BYTES = 1024 * 1024 * 1024; // 1 GB cap
export const DEMO_MAX_BZ2_RATIO = 40;
export const MIN_BZ2_RATIO_CHECK_BYTES = 64 * 1024;
export const MAX_TINY_BZ2_DECOMPRESSED_BYTES = 4 * 1024 * 1024;
export const DEMO_MAX_CONCURRENT_JOBS = Math.max(1, Math.min(8, Math.floor(Number(process.env.DEMO_MAX_CONCURRENT_JOBS) || 2)));
export const DEMO_MAX_QUEUED_JOBS = Math.max(1, Math.min(24, Math.floor(Number(process.env.DEMO_MAX_QUEUED_JOBS) || 6)));
export const DEMO_MAX_ACTIVE_PER_OWNER = Math.max(1, Math.min(4, Math.floor(Number(process.env.DEMO_MAX_ACTIVE_PER_OWNER) || 2)));
export const DEMO_CHUNK_BYTES = 4 * 1024 * 1024;
export const MAX_RATE_BUCKET_KEYS = 5000;

export function normalizeQueueDriver(raw) {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'redis') return 'redis';
  return 'memory';
}

export function normalizeAppRole(raw) {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'web' || val === 'worker') return val;
  return 'all';
}

export function parseBoolEnv(raw, defaultValue = true) {
  const val = String(raw ?? '').trim().toLowerCase();
  if (!val) return Boolean(defaultValue);
  if (val === '0' || val === 'false' || val === 'no' || val === 'off') return false;
  if (val === '1' || val === 'true' || val === 'yes' || val === 'on') return true;
  return Boolean(defaultValue);
}

export function parseDedupeTtlSec(raw, defaultSec = 86400) {
  const s = String(raw ?? '').trim();
  if (!s) return defaultSec;
  const n = Number(s);
  if (!Number.isFinite(n)) return defaultSec;
  if (n <= 0) return 0;
  return Math.max(60, Math.min(7 * 86400, Math.floor(n)));
}

export const DEDUPE_CACHE_ROOT = '/tmp/cs2-match-dedupe';
export const DEDUPE_CACHE_TTL_SEC = parseDedupeTtlSec(process.env.DEDUPE_CACHE_TTL_SEC, 86400);
export const DEDUPE_CACHE_TTL_MS = DEDUPE_CACHE_TTL_SEC * 1000;
export const DEDUPE_CACHE_MAX_ENTRIES = Math.max(1, Math.min(200, Math.floor(Number(process.env.DEDUPE_CACHE_MAX_ENTRIES) || 24)));
export const DEDUPE_CACHE_MAX_BYTES = Math.max(
  10 * 1024 * 1024,
  Math.min(2048 * 1024 * 1024, Math.floor(Number(process.env.DEDUPE_CACHE_MAX_BYTES) || (180 * 1024 * 1024)))
);

export const ALLOW_NATIVE_BZIP2 = parseBoolEnv(process.env.ALLOW_NATIVE_BZIP2, true);
export const QUEUE_DRIVER = normalizeQueueDriver(process.env.QUEUE_DRIVER);
export const REDIS_URL = String(process.env.REDIS_URL || '').trim();
export const APP_ROLE = normalizeAppRole(process.env.APP_ROLE);
export const shouldRunWebServer = (role = APP_ROLE) => role === 'all' || role === 'web';
export const shouldRunQueueWorker = (role = APP_ROLE) => role === 'all' || role === 'worker';

export const PORT = Number(process.env.PORT) || 3000;
export const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
export const APP_URL = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');

export function normalizeGoogleResourceId(rawValue, fallback = '') {
  const s = String(rawValue ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  if (!s) return fallback;
  const folderMatch = s.match(/\/folders\/([A-Za-z0-9_-]{10,128})/);
  if (folderMatch?.[1]) return folderMatch[1];
  const sheetMatch = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{10,128})/);
  if (sheetMatch?.[1]) return sheetMatch[1];
  const fileMatch = s.match(/\/file\/d\/([A-Za-z0-9_-]{10,128})/);
  if (fileMatch?.[1]) return fileMatch[1];
  const queryMatch = s.match(/[?&]id=([A-Za-z0-9_-]{10,128})/);
  if (queryMatch?.[1]) return queryMatch[1];
  const bareMatch = s.match(/^([A-Za-z0-9_-]{10,128})(?:[?#].*)?$/);
  if (bareMatch?.[1]) return bareMatch[1];
  return s;
}

export const SPREADSHEET_ID = normalizeGoogleResourceId(
  process.env.GOOGLE_SPREADSHEET_ID,
  '10vcytT5HBxjuqau3Um5BGbWct0_Ax6ad4o5xIjgS5y0'
);
export const DRIVE_FOLDER_ID = normalizeGoogleResourceId(
  process.env.GOOGLE_DRIVE_FOLDER_ID,
  '1hEQqp3EO7ml3u0P2-S4WM1YG3aKbP8Ny'
);
export const DRIVE_DEMO_FOLDER_ID = normalizeGoogleResourceId(
  process.env.GOOGLE_DRIVE_DEMO_FOLDER_ID,
  '1Z0TQT8QzL2oflGgl1qwqFGE-8EVmLEjV'
);
export const DRIVE_AUDIT_FOLDER_ID = normalizeGoogleResourceId(
  process.env.GOOGLE_DRIVE_AUDIT_FOLDER_ID,
  '16SuqkXq2pLqBnGGDl8uClxfm179CyXWy'
);

export const SHEETS_BASE = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}`;
export const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
export const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
export const DRIVE_DEMO_ROOT_NAME = 'demo-extractor';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const SERVICE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
].join(' ');

export const STEAM_SYNC_MAX_MATCHES_PER_RUN = 10;
export const FACEIT_SYNC_MAX_MATCHES_PER_RUN = 20;

export function getSteamWebApiKey() {
  return String(process.env.STEAM_WEB_API_KEY || process.env.STEAM_API_KEY || '').trim();
}

export function getFaceitApiKey() {
  return String(process.env.FACEIT_API_KEY || '').trim();
}

export function getFaceitWebhookSecret() {
  return String(process.env.FACEIT_WEBHOOK_SECRET || '').trim();
}

export const SYNC_POLLING_ENABLED = parseBoolEnv(process.env.SYNC_POLLING_ENABLED, false);
export const SYNC_POLLING_INTERVAL_MS = Math.max(
  60_000,
  Math.min(24 * 60 * 60_000, Math.floor(Number(process.env.SYNC_POLLING_INTERVAL_MS) || (15 * 60_000)))
);
