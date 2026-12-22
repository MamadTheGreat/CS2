/* Sheets Store — Lobby Invite Codes (CS2L-), Account Security & Public Player Sanitization */
import crypto from 'crypto';
import { normalizeUsername, isSyntheticPublicUserId } from '../../middleware/auth.js';
import { clean, safeJson } from './constants.js';
import { sanitizePersonalSummaryPayload, sanitizeNextMatchGoalPayload } from './medals-goals.js';

export function normalizeLinkedEmail(raw) {
  const email = String(raw ?? '').trim().toLowerCase();
  if (!email || email.length > 254) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  return email;
}

export function canonicalInviteCode(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32);
}

export function hashInviteCode(code) {
  const canon = canonicalInviteCode(code);
  if (!canon) return '';
  return crypto.createHash('sha256').update(`cs2-lobby-invite-v1:${canon}`).digest('hex');
}

export function generateLobbyInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(16);
  const chars = [];
  for (let i = 0; i < 16; i++) {
    chars.push(alphabet[bytes[i] % alphabet.length]);
  }
  return `CS2L-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

export function safeEqualHexDigest(hexA, hexB) {
  const a = String(hexA || '').trim().toLowerCase();
  const b = String(hexB || '').trim().toLowerCase();
  if (!a || !b || a.length !== b.length || a.length % 2 !== 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function isInviteActive(acc, nowMs = Date.now()) {
  const hash = String(acc?.inviteTokenHash || '').trim();
  const expRaw = String(acc?.inviteExpiresAt || '').trim();
  if (!hash || !expRaw) return false;
  const expMs = Date.parse(expRaw);
  return Number.isFinite(expMs) && expMs > nowMs;
}

export function buildAdminLobbyLinksView(players, accounts) {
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

export function sanitizePlayersWithAccounts(rawPlayers, rawAccounts, rawPersonalSummaries = [], rawPlayerGoals = []) {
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

