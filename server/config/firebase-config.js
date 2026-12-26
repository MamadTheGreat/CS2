import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from './env.js';

export const FIREBASE_APPLET_CONFIG_PATH = path.join(ROOT_DIR, 'firebase-applet-config.json');
export const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
export const DEFAULT_PUBLISHED_OAUTH_CLIENT_ID =
  '863838597350-ll1hei8457v4l4ta0qt5u12rhtfu3ha5.apps.googleusercontent.com';

export function normalizeOAuthClientId(raw) {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
}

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

export function resolvePersonalDriveOAuthClientId(cfg = null) {
  const resolvedCfg = cfg && typeof cfg === 'object' ? cfg : loadPublicFirebaseConfig();
  const envClientId = normalizeOAuthClientId(process.env.GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID || '');
  if (envClientId) return envClientId;
  const cfgPersonalId = normalizeOAuthClientId(resolvedCfg?.personalDriveOAuthClientId || '');
  if (cfgPersonalId) return cfgPersonalId;
  if (String(resolvedCfg?.projectId || '').trim() === 'xenodochial-notch-n05pc') {
    return DEFAULT_PUBLISHED_OAUTH_CLIENT_ID;
  }
  return normalizeOAuthClientId(resolvedCfg?.oAuthClientId || '');
}

export function getAllowedGoogleOAuthClientIds(cfg = null) {
  const resolvedCfg = cfg && typeof cfg === 'object' ? cfg : loadPublicFirebaseConfig();
  const candidates = [
    resolvePersonalDriveOAuthClientId(resolvedCfg),
    normalizeOAuthClientId(resolvedCfg?.oAuthClientId || ''),
    normalizeOAuthClientId(process.env.GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID || ''),
  ];
  const seen = new Set();
  const out = [];
  for (const id of candidates) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function buildClientFirebaseBootstrapPayload(cfgOverride = null) {
  const cfg = cfgOverride && typeof cfgOverride === 'object' ? { ...cfgOverride } : loadPublicFirebaseConfig();
  const personalDriveOAuthClientId = resolvePersonalDriveOAuthClientId(cfg);
  const firebaseOAuthClientId = normalizeOAuthClientId(cfg?.oAuthClientId || '');
  const hasSeparatePublishedOAuthClient = Boolean(
    personalDriveOAuthClientId &&
      firebaseOAuthClientId &&
      personalDriveOAuthClientId !== firebaseOAuthClientId
  );
  return {
    ...cfg,
    personalDriveOAuthClientId,
    publishedOAuthClientId: personalDriveOAuthClientId,
    hasSeparatePublishedOAuthClient,
    driveAuthRequired: false,
    personalDriveEnabled: Boolean(personalDriveOAuthClientId),
  };
}
