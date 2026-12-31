/* MatchMind CS2 Match Event Audit Submission Routes (/server/routes/audit.routes.js)
 * Receives complete 2-state (ok/bad) match event audits, validates completeness server-side,
 * uploads <map>_<YYYY-MM-DD>_<4digits>.json to the Admin's Google Drive audit folder,
 * and awards +1 persistent bonus demo upload credit (separate from daily UTC quota) per unique match.
 */
import crypto from 'node:crypto';
import { DRIVE_AUDIT_FOLDER_ID } from '../config/env.js';
import { normalizeServerLocale, resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { createPolicyRouter } from '../middleware/route-policy.js';
import {
  clean,
  getServiceAccessToken,
  uploadJsonToDrive,
} from '../services/sheets-store.js';
import {
  resolveUserQuotaKey,
  getUserQuotaSnapshot,
  syncQuotaRecordBonusState,
} from '../services/quota.js';
import { getUserByokMeta } from '../services/byok.js';
import {
  readUserVaultRecord,
  grantUserVaultAuditBonusQuota,
} from '../services/user-vault.js';

const MAP_SLUG_RE = /^(de_)?[a-z0-9_]{2,32}$/;
const MATCH_KEY_RE = /^[a-zA-Z0-9_:.-]{3,128}$/;
const VALID_SECTIONS = new Set(['critical', 'mistake', 'good_play', 'utility']);
const VALID_STATUSES = new Set(['ok', 'bad']);
const MAX_AUDIT_ITEMS = 600;
const MAX_MISSED_ITEMS = 50;

function sanitizeMapSlug(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  if (!cleaned || !MAP_SLUG_RE.test(cleaned)) return 'cs2_map';
  return cleaned;
}

function sanitizeMatchKey(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_:.-]/g, '')
    .slice(0, 128);
  return MATCH_KEY_RE.test(cleaned) ? cleaned : '';
}

function buildAuditFileName(mapSlug, dateObj = new Date()) {
  const datePart = dateObj.toISOString().slice(0, 10);
  const code = String(crypto.randomInt(1000, 10000));
  return {
    auditCode: code,
    datePart,
    fileName: `${mapSlug}_${datePart}_${code}.json`,
  };
}

function validateAndSanitizeAuditPayload(body, locale) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const matchKey = sanitizeMatchKey(body?.matchKey);
  if (!matchKey) {
    throw createError(
      isEn ? 'Valid match identifier is required.' : 'شناسهٔ معتبر مسابقه برای ارسال بازرسی الزامی است.',
      400
    );
  }
  const mapSlug = sanitizeMapSlug(body?.mapName || body?.map);
  const rawItems = Array.isArray(body?.items) ? body.items : [];
  if (rawItems.length === 0) {
    throw createError(
      isEn ? 'No audit items provided.' : 'هیچ موردی برای بازرسی ارسال نشده است.',
      400
    );
  }
  if (rawItems.length > MAX_AUDIT_ITEMS) {
    throw createError(
      isEn
        ? `Too many audit items (max ${MAX_AUDIT_ITEMS}).`
        : `تعداد موارد بازرسی از حد مجاز (${MAX_AUDIT_ITEMS}) بیشتر است.`,
      400
    );
  }

  let okCount = 0;
  let badCount = 0;
  let missingStatusCount = 0;
  let missingBadNoteCount = 0;
  const items = [];
  const seenIds = new Set();

  for (let i = 0; i < rawItems.length; i += 1) {
    const raw = rawItems[i];
    if (!raw || typeof raw !== 'object') {
      missingStatusCount += 1;
      continue;
    }
    const id = clean(String(raw.id || `item_${i + 1}`).replace(/[^a-zA-Z0-9_:.-]/g, ''), 64) || `item_${i + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const status = String(raw.status || '').trim().toLowerCase();
    if (!VALID_STATUSES.has(status)) {
      missingStatusCount += 1;
      continue;
    }
    const note = clean(String(raw.note || ''), 1000).trim();
    if (status === 'bad' && !note) {
      missingBadNoteCount += 1;
      continue;
    }
    const sectionRaw = String(raw.section || 'utility').trim().toLowerCase();
    const section = VALID_SECTIONS.has(sectionRaw) ? sectionRaw : 'utility';
    const roundNum = Number.isFinite(Number(raw.round)) ? Math.max(0, Math.min(200, Math.floor(Number(raw.round)))) : null;
    if (status === 'ok') okCount += 1;
    else badCount += 1;

    items.push({
      id,
      section,
      round: roundNum,
      clock: clean(String(raw.clock || ''), 16),
      code: clean(String(raw.code || ''), 64),
      actor: clean(String(raw.actor || ''), 80),
      isSelf: Boolean(raw.isSelf),
      polarity: ['positive', 'negative', 'neutral'].includes(String(raw.polarity || '')) ? String(raw.polarity) : 'neutral',
      ...(raw.scope === 'player' || raw.scope === 'team' ? { scope: raw.scope } : {}),
      ...(raw.confidence === 'high' || raw.confidence === 'medium' || raw.confidence === 'low' ? { confidence: raw.confidence } : {}),
      ...(raw.level === 'upper' || raw.level === 'lower' ? { level: raw.level } : {}),
      title: clean(String(raw.title || ''), 240),
      subtitle: clean(String(raw.subtitle || ''), 240),
      facts: Array.isArray(raw.facts)
        ? raw.facts.slice(0, 10).map((f) => clean(String(f || ''), 180)).filter(Boolean)
        : [],
      status,
      note,
    });
  }

  if (missingStatusCount > 0) {
    throw createError(
      isEn
        ? `Audit is incomplete: ${missingStatusCount} item(s) still need Correct or Wrong selected.`
        : `بازرسی کامل نیست: ${missingStatusCount} مورد هنوز وضعیت «درست» یا «غلط» ندارد.`,
      400
    );
  }
  if (missingBadNoteCount > 0) {
    throw createError(
      isEn
        ? `Please write an explanation for all ${missingBadNoteCount} item(s) marked Wrong.`
        : `برای همهٔ موارد «غلط» (${missingBadNoteCount} مورد) نوشتن توضیح الزامی است.`,
      400
    );
  }
  if (items.length === 0) {
    throw createError(
      isEn ? 'No valid audit items found.' : 'مورد معتبری برای ثبت یافت نشد.',
      400
    );
  }

  const rawMissed = Array.isArray(body?.missed) ? body.missed : [];
  const missed = rawMissed
    .slice(0, MAX_MISSED_ITEMS)
    .map((m) => ({
      round: Number.isFinite(Number(m?.round)) ? Math.max(1, Math.min(200, Math.floor(Number(m.round)))) : null,
      clock: clean(String(m?.clock || ''), 16),
      note: clean(String(m?.note || ''), 600).trim(),
    }))
    .filter((m) => m.note.length > 0);

  return {
    matchKey,
    mapSlug,
    focusPlayer: clean(String(body?.focusPlayer || ''), 80),
    matchDate: clean(String(body?.matchDate || ''), 32),
    score: clean(String(body?.score || ''), 24),
    items,
    missed,
    summary: {
      total: items.length,
      ok: okCount,
      bad: badCount,
      missedCount: missed.length,
    },
  };
}

export function registerAuditRoutes(app, { requirePlayerAuth }) {
  const policy = createPolicyRouter(app, { requirePlayerAuth });

  policy.get(
    '/api/personal/audit/status',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'audit_status',
      rateLimitMax: 60,
      rateLimitWindowMs: 60_000,
      description: 'Read authenticated user permanent audit bonus demo quota and match status',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const qUid = resolveUserQuotaKey(auth);
        const matchKey = sanitizeMatchKey(req.query?.matchKey);
        const { entry } = await readUserVaultRecord(qUid, { forceRefresh: false }).catch(() => ({ entry: null }));
        const bonusDemoParses = Math.max(0, Math.min(1000, Math.floor(Number(entry?.bonusDemoParses) || 0)));
        const auditedKeys = Array.isArray(entry?.auditedMatchKeys) ? entry.auditedMatchKeys : [];
        syncQuotaRecordBonusState(qUid, bonusDemoParses);
        const byok = getUserByokMeta(qUid);
        const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
        res.json({
          ok: true,
          bonusDemoParses,
          auditedMatchesCount: auditedKeys.length,
          alreadyAudited: matchKey ? auditedKeys.includes(matchKey) : false,
          quota,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/personal/audit/submit',
    {
      access: 'solo_owner',
      rateLimitProfile: 'tools',
      rateLimitBucket: 'audit_submit',
      rateLimitMax: 10,
      rateLimitWindowMs: 60_000,
      maxBodyBytes: 1024 * 1024,
      description: 'Submit complete 2-state match event audit JSON to admin Drive and grant +1 permanent bonus demo quota',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
        const isEn = normalizeServerLocale(locale) === 'en';
        const auth = req.authContext;
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const qUid = resolveUserQuotaKey(auth);

        const cleanPayload = validateAndSanitizeAuditPayload(req.body || {}, locale);
        const now = new Date();
        const { auditCode, datePart, fileName } = buildAuditFileName(cleanPayload.mapSlug, now);

      const auditDocument = {
        schema: 'matchmind-audit-v1',
        auditCode,
        submittedAt: now.toISOString(),
        submittedDate: datePart,
        map: cleanPayload.mapSlug,
        matchKey: cleanPayload.matchKey,
        matchDate: cleanPayload.matchDate,
        score: cleanPayload.score,
        focusPlayer: cleanPayload.focusPlayer,
        reviewerRole: auth.isLobbyMember ? 'club_member' : 'personal_user',
        summary: cleanPayload.summary,
        items: cleanPayload.items,
        missed: cleanPayload.missed,
      };

      const serviceToken = await getServiceAccessToken().catch(() => null);
      if (!serviceToken) {
        throw createError(
          isEn
            ? 'Admin Google Drive upload is not configured on this server yet.'
            : 'اتصال گوگل درایو ادمین هنوز روی این سرور تنظیم نشده است. لطفاً با مدیر سامانه تماس بگیرید.',
          503
        );
      }

      if (!DRIVE_AUDIT_FOLDER_ID) {
        throw createError(
          isEn
            ? 'Admin audit Drive folder is not configured.'
            : 'پوشهٔ گوگل درایو دریافت بازرسی‌ها تنظیم نشده است.',
          503
        );
      }

      try {
        await uploadJsonToDrive(serviceToken, {
          fileName,
          jsonData: auditDocument,
          parentId: DRIVE_AUDIT_FOLDER_ID,
        });
      } catch (driveErr) {
        const status = Number(driveErr?.status || 0);
        if (status === 403 || status === 404) {
          throw createError(
            isEn
              ? 'Server cannot access the admin audit Drive folder. Make sure the folder is shared with the server service account as Editor.'
              : 'سرور به پوشهٔ گوگل درایو بازرسی‌ها دسترسی ندارد. مطمئن شوید پوشه با ایمیل سرویس‌اکانت به عنوان ویرایشگر (Editor) به اشتراک گذاشته شده است.',
            502
          );
        }
        throw createError(
          isEn
            ? 'Could not upload the audit file to Google Drive. Please try again.'
            : 'آپلود فایل بازرسی در گوگل درایو انجام نشد. لطفاً دوباره تلاش کنید.',
          502
        );
      }

      const bonusRes = await grantUserVaultAuditBonusQuota(qUid, cleanPayload.matchKey);
      syncQuotaRecordBonusState(qUid, bonusRes.bonusDemoParses);
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });

      res.json({
        ok: true,
        fileName,
        auditCode,
        uploaded: true,
        summary: cleanPayload.summary,
        bonus: {
          granted: Boolean(bonusRes.granted),
          alreadyAudited: Boolean(bonusRes.alreadyAudited),
          bonusDemoParses: bonusRes.bonusDemoParses,
        },
        quota,
      });
      } catch (err) {
        next(err);
      }
    }
  );
}
