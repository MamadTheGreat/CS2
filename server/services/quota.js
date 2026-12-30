/* CS2 Coach Per-UID UTC Daily Quota Engine (/server/services/quota.js) */
import fs from 'node:fs';
import path from 'node:path';
import { normalizeServerLocale } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';

const LEGACY_QUOTA_STORE_PATH = '/tmp/cs2-coach-quotas.json';
const DEFAULT_QUOTA_STORE_PATH = path.resolve(
  typeof process?.cwd === 'function' ? process.cwd() : '/tmp',
  '.data',
  'cs2-coach-quotas.json'
);
const QUOTA_STORE_PATH = String(process.env.QUOTA_STORE_PATH || '').trim() || DEFAULT_QUOTA_STORE_PATH;
const quotaMemoryMap = new Map();
const bonusQuotaMap = new Map();
let quotaStoreLoaded = false;

export function getQuotaLimits() {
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

export function getUtcDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function getNextUtcResetIso(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return new Date(Date.UTC(safe.getUTCFullYear(), safe.getUTCMonth(), safe.getUTCDate() + 1, 0, 0, 0, 0)).toISOString();
}

export function resolveUserQuotaKey(auth) {
  if (!auth) return 'anon';
  if (auth.uid) return `fb:${String(auth.uid).trim().slice(0, 128)}`;
  if (auth.user?.uid) return `fb:${String(auth.user.uid).trim().slice(0, 128)}`;
  if (auth.player?.id) return `lobby:${String(auth.player.id).trim().slice(0, 128)}`;
  if (auth.ownerKey) return String(auth.ownerKey).trim().slice(0, 128);
  return 'anon';
}

export function ensureQuotaStoreLoaded() {
  if (quotaStoreLoaded) return;
  quotaStoreLoaded = true;
  try {
    let sourcePath = QUOTA_STORE_PATH;
    let migratedFromLegacy = false;
    if (
      !fs.existsSync(sourcePath) &&
      QUOTA_STORE_PATH === DEFAULT_QUOTA_STORE_PATH &&
      fs.existsSync(LEGACY_QUOTA_STORE_PATH)
    ) {
      sourcePath = LEGACY_QUOTA_STORE_PATH;
      migratedFromLegacy = true;
    }
    if (!fs.existsSync(sourcePath)) return;
    const raw = fs.readFileSync(sourcePath, 'utf8');
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    const today = getUtcDateKey();
    for (const [k, v] of Object.entries(parsed)) {
      if (!k || !v || typeof v !== 'object') continue;
      if (Number.isFinite(Number(v.bonusDemoParses)) && Number(v.bonusDemoParses) > 0) {
        bonusQuotaMap.set(k, Math.max(0, Math.min(1000, Math.floor(Number(v.bonusDemoParses)))));
      }
      if (String(v.dateUtc || '') !== today) continue;
      quotaMemoryMap.set(k, normalizeUserQuotaRecord(v, today));
    }
    if (migratedFromLegacy && quotaMemoryMap.size > 0) {
      persistQuotaStoreSafe();
    }
  } catch {
    // Keep memory store functional if store file is missing or unreadable
  }
}

export function persistQuotaStoreSafe() {
  try {
    const dir = path.dirname(QUOTA_STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const today = getUtcDateKey();
    const out = {};
    for (const [k, v] of quotaMemoryMap.entries()) {
      if (v && v.dateUtc === today) {
        const bonusVal = Math.max(0, Math.min(1000, Math.floor(Number(bonusQuotaMap.get(k)) || 0)));
        out[k] = bonusVal > 0 ? { ...v, bonusDemoParses: bonusVal } : v;
      }
    }
    for (const [k, bVal] of bonusQuotaMap.entries()) {
      if (out[k]) continue;
      const safeBonus = Math.max(0, Math.min(1000, Math.floor(Number(bVal) || 0)));
      if (safeBonus > 0) {
        out[k] = { dateUtc: '', bonusDemoParses: safeBonus };
      }
    }
    const tmpPath = `${QUOTA_STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(out), 'utf8');
    fs.renameSync(tmpPath, QUOTA_STORE_PATH);
  } catch {
    // Non-fatal persistence failure; in-memory state stays authoritative
  }
}

export function normalizeUserQuotaRecord(raw, dateUtc) {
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

export function syncQuotaRecordByokState(uid, active, maskedKey = '') {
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

export function syncQuotaRecordBonusState(uid, bonusDemoParses = 0) {
  ensureQuotaStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid || safeUid === 'anon') return 0;
  const clamped = Math.max(0, Math.min(1000, Math.floor(Number(bonusDemoParses) || 0)));
  const prev = bonusQuotaMap.get(safeUid) || 0;
  if (clamped > 0) bonusQuotaMap.set(safeUid, clamped);
  else bonusQuotaMap.delete(safeUid);
  if (prev !== clamped) {
    persistQuotaStoreSafe();
  }
  return clamped;
}

export function getUserBonusDemoQuota(uid = '') {
  ensureQuotaStoreLoaded();
  const safeUid = String(uid || 'anon').trim().slice(0, 128) || 'anon';
  return Math.max(0, Math.min(1000, Math.floor(Number(bonusQuotaMap.get(safeUid)) || 0)));
}

export function getUserQuotaSnapshot({
  uid = '',
  byokActive = false,
  isAdminBypass = false,
  ignoreSavedByok = false,
  now = new Date(),
} = {}) {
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
  const bonusDemoParses = getUserBonusDemoQuota(safeUid);
  const used = {
    aiChats: rec.aiChats,
    aiAnalyses: rec.aiAnalyses,
    demoParses: rec.demoParses,
  };
  const remaining = {
    aiChats: isAdminBypass || hasByok ? null : Math.max(0, limits.aiChats - rec.aiChats),
    aiAnalyses: isAdminBypass || hasByok ? null : Math.max(0, limits.aiAnalyses - rec.aiAnalyses),
    demoParses: isAdminBypass ? null : Math.max(0, limits.demoParses - rec.demoParses),
  };
  return {
    dateUtc,
    resetAtUtc,
    limits,
    used,
    remaining,
    bonusDemoParses,
    totalDemoParsesAvailable: isAdminBypass ? null : Math.max(0, remaining.demoParses + bonusDemoParses),
    byokEnabled: hasByok,
    byokMaskedLast4: rec.byokMaskedLast4 || '',
    adminBypass: Boolean(isAdminBypass),
    updatedAt: rec.updatedAt,
  };
}

export function formatQuotaExceededMessage(locale, kind, limit, resetAtUtc, byokEligible) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const label = isEn
    ? kind === 'aiChats'
      ? 'AI chat messages'
      : kind === 'aiAnalyses'
        ? 'AI deep analyses'
        : 'demo parses'
    : kind === 'aiChats'
      ? 'پیام چت AI'
      : kind === 'aiAnalyses'
        ? 'تحلیل عمیق مربی'
        : 'پردازش دمو';
  const resetTime = String(resetAtUtc || '').slice(11, 16) || '00:00';
  if (isEn) {
    const nextHint = byokEligible
      ? `Resets at ${resetTime} UTC. You can wait for the daily UTC reset or use your own Gemini API key (BYOK).`
      : `Your quota renews automatically every 24 hours (next reset at ${resetTime} UTC).`;
    return `Daily limit reached for ${label} (${limit}/${limit}). ${nextHint}`;
  }
  const nextHint = byokEligible
    ? `زمان ریست بعدی: ساعت ${resetTime} UTC. می‌توانید تا ریست روزانهٔ UTC صبر کنید یا کلید شخصی Gemini (BYOK) را فعال نمایید.`
    : `سهمیهٔ شما هر ۲۴ ساعت یک‌بار (ساعت ${resetTime} UTC) به‌صورت خودکار تمدید می‌شود.`;
  return `سقف روزانهٔ ${label} (${limit}/${limit}) به پایان رسیده است. ${nextHint}`;
}

export function checkAndConsumeUserQuota({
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

  const bonusAvailable = safeKind === 'demoParses' ? getUserBonusDemoQuota(safeUid) : 0;
  let usedBonus = false;

  if (!adminBypass && !byokBypassed && rec[safeKind] >= limit) {
    if (safeKind === 'demoParses' && bonusAvailable > 0) {
      usedBonus = true;
    } else {
      const snapshot = getUserQuotaSnapshot({ uid: safeUid, byokActive: hasByok, isAdminBypass: false, now });
      const err = createError(formatQuotaExceededMessage(locale, safeKind, limit, resetAtUtc, byokEligible), 429);
      err.code = 'DAILY_QUOTA_EXCEEDED';
      err.quotaKind = safeKind;
      err.quota = snapshot;
      throw err;
    }
  }

  if (!dryRun && !adminBypass && !byokBypassed) {
    if (usedBonus) {
      const nextBonus = Math.max(0, bonusAvailable - 1);
      if (nextBonus > 0) bonusQuotaMap.set(safeUid, nextBonus);
      else bonusQuotaMap.delete(safeUid);
      persistQuotaStoreSafe();
    } else {
      rec[safeKind] += 1;
      rec.updatedAt = (now instanceof Date ? now : new Date(now)).toISOString();
      quotaMemoryMap.set(safeUid, rec);
      persistQuotaStoreSafe();
    }
  }

  const snapshot = getUserQuotaSnapshot({ uid: safeUid, byokActive: hasByok, isAdminBypass: adminBypass, now });
  return {
    allowed: true,
    kind: safeKind,
    dateUtc,
    resetAtUtc,
    limit,
    used: rec[safeKind],
    remaining: adminBypass || byokBypassed ? null : Math.max(0, limit - rec[safeKind]),
    bonusDemoParses: snapshot.bonusDemoParses,
    usedBonus,
    byokBypassed,
    adminBypass,
    snapshot,
  };
}

export function refundUserQuota({ uid = '', kind = 'aiChats', dateUtc = '', amount = 1, usedBonus = false } = {}) {
  ensureQuotaStoreLoaded();
  const safeKind = ['aiChats', 'aiAnalyses', 'demoParses'].includes(kind) ? kind : 'aiChats';
  const safeUid = String(uid || 'anon').trim().slice(0, 128) || 'anon';
  const inc = Math.max(1, Math.floor(Number(amount) || 1));
  if (usedBonus && safeKind === 'demoParses') {
    const nextBonus = Math.min(1000, getUserBonusDemoQuota(safeUid) + inc);
    bonusQuotaMap.set(safeUid, nextBonus);
    persistQuotaStoreSafe();
    return true;
  }
  const rec = quotaMemoryMap.get(safeUid);
  if (!rec) return false;
  const targetDay = dateUtc || getUtcDateKey();
  if (rec.dateUtc !== targetDay) return false;
  const nextVal = Math.max(0, rec[safeKind] - inc);
  if (nextVal === rec[safeKind]) return false;
  rec[safeKind] = nextVal;
  rec.updatedAt = new Date().toISOString();
  quotaMemoryMap.set(safeUid, rec);
  persistQuotaStoreSafe();
  return true;
}

export function deleteUserQuotaRecord(uid = '') {
  ensureQuotaStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid || safeUid === 'anon') return false;
  const existed = quotaMemoryMap.delete(safeUid) | bonusQuotaMap.delete(safeUid);
  if (existed) persistQuotaStoreSafe();
  return Boolean(existed);
}
