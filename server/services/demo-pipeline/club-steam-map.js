/* Demo Pipeline — Persistent Club 5v5 SteamID -> Site Player Mapping Cache */
import fs from 'fs';
import path from 'path';
import { DEMO_TEMP_ROOT } from '../../config/env.js';
import { clean } from '../sheets-store.js';

const STORE_FILENAME = 'club-steam-player-map.json';
const STEAM_ID64_RE = /^\d{15,20}$/;
const MAX_ALIASES_PER_STEAM = 8;

let memMap = null;

function getStorePath() {
  const root = DEMO_TEMP_ROOT || '/tmp';
  return path.join(root, STORE_FILENAME);
}

function loadStoreFromDisk() {
  if (memMap) return memMap;
  memMap = new Map();
  try {
    const filePath = getStorePath();
    if (!fs.existsSync(filePath)) return memMap;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [sid, val] of Object.entries(raw)) {
        const cleanSid = String(sid || '').replace(/^steam:/, '').trim();
        if (!STEAM_ID64_RE.test(cleanSid)) continue;
        const sitePlayerId = clean(typeof val === 'string' ? val : (val?.sitePlayerId || ''), 80);
        if (!sitePlayerId) continue;
        const namesSeen = Array.isArray(val?.namesSeen)
          ? val.namesSeen.map((n) => clean(n, 60)).filter(Boolean).slice(0, MAX_ALIASES_PER_STEAM)
          : [];
        const updatedAt = String(val?.updatedAt || '');
        memMap.set(cleanSid, { sitePlayerId, namesSeen, updatedAt });
      }
    }
  } catch {
    // Ignore corrupted cache file and rebuild cleanly on next save
  }
  return memMap;
}

function persistStoreToDisk() {
  try {
    const filePath = getStorePath();
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const obj = {};
    for (const [sid, entry] of loadStoreFromDisk().entries()) {
      obj[sid] = entry;
    }
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Best-effort disk cache; memory map stays active
  }
}

export function getClubSteamPlayerMap() {
  const store = loadStoreFromDisk();
  const out = {};
  for (const [sid, entry] of store.entries()) {
    out[sid] = entry.sitePlayerId;
  }
  return out;
}

export function getSteamIdForClubPlayer(sitePlayerId) {
  const targetPid = clean(sitePlayerId, 80);
  if (!targetPid) return '';
  const store = loadStoreFromDisk();
  let bestSid = '';
  let bestTime = -1;
  for (const [sid, entry] of store.entries()) {
    if (String(entry?.sitePlayerId || '') !== targetPid) continue;
    const t = entry?.updatedAt ? (Date.parse(entry.updatedAt) || 0) : 0;
    if (!bestSid || t >= bestTime) {
      bestSid = sid;
      bestTime = t;
    }
  }
  return bestSid;
}

export function recordClubSteamPlayerMappings(playerMapObj, previewPlayers = []) {
  if (!playerMapObj || typeof playerMapObj !== 'object' || Array.isArray(playerMapObj)) return 0;
  const store = loadStoreFromDisk();
  const namesBySid = new Map();
  if (Array.isArray(previewPlayers)) {
    for (const p of previewPlayers) {
      const sid = String(p?.steamid || p?.playerId || '').replace(/^steam:/, '').trim();
      if (!STEAM_ID64_RE.test(sid)) continue;
      const list = [
        p?.displayName,
        p?.name,
        ...(Array.isArray(p?.namesSeen) ? p.namesSeen : []),
      ].map((n) => clean(n, 60)).filter(Boolean);
      namesBySid.set(sid, Array.from(new Set(list)).slice(0, MAX_ALIASES_PER_STEAM));
    }
  }

  let updatedCount = 0;
  const nowIso = new Date().toISOString();
  for (const [rawSid, rawPid] of Object.entries(playerMapObj)) {
    const sid = String(rawSid || '').replace(/^steam:/, '').trim();
    const sitePlayerId = clean(rawPid, 80);
    if (!STEAM_ID64_RE.test(sid) || !sitePlayerId) continue;
    const prev = store.get(sid);
    const mergedNames = Array.from(new Set([
      ...(namesBySid.get(sid) || []),
      ...(prev?.namesSeen || []),
    ])).slice(0, MAX_ALIASES_PER_STEAM);
    store.set(sid, { sitePlayerId, namesSeen: mergedNames, updatedAt: nowIso });
    updatedCount += 1;
  }

  if (updatedCount > 0) {
    persistStoreToDisk();
  }
  return updatedCount;
}

export function resetClubSteamPlayerMap() {
  memMap = new Map();
  try {
    const filePath = getStorePath();
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup errors
  }
}
