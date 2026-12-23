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

export const PORT = Number(process.env.PORT) || 3000;
export const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
export const APP_URL = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');

export const SPREADSHEET_ID =
  process.env.GOOGLE_SPREADSHEET_ID || '10vcytT5HBxjuqau3Um5BGbWct0_Ax6ad4o5xIjgS5y0';
export const DRIVE_FOLDER_ID =
  process.env.GOOGLE_DRIVE_FOLDER_ID || '1hEQqp3EO7ml3u0P2-S4WM1YG3aKbP8Ny';
export const DRIVE_DEMO_FOLDER_ID =
  process.env.GOOGLE_DRIVE_DEMO_FOLDER_ID || '1d5j1HuV8QKATVAqbjrntqLPtywmDqY9E';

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

