import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from './env.js';

export const FIREBASE_APPLET_CONFIG_PATH = path.join(ROOT_DIR, 'firebase-applet-config.json');
export const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export function readRawFirebaseAppletConfig() {
  try {
    const raw = fs.readFileSync(FIREBASE_APPLET_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...parsed } : {};
  } catch {
    return {};
  }
}

export function loadPublicFirebaseConfig() {
  const cfg = readRawFirebaseAppletConfig();
  if (!cfg.firestoreDatabaseId && cfg.projectId) {
    const envDbId = String(process.env.FIRESTORE_DATABASE_ID || '').trim();
    if (envDbId) cfg.firestoreDatabaseId = envDbId;
    else if (cfg.projectId === 'cs2-coach-4d3e0') {
      cfg.firestoreDatabaseId = 'ai-studio-cs2-066538ab-6b37-47ea-865d-08291baccb68';
    }
  }
  return cfg;
}
