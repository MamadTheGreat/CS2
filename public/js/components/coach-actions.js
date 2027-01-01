/* MatchMind CS2 Agentic Coach Action Cards (v5.0 Phase 5 Actions 5.2.1 & 5.2.2)
 * Renders read-only / navigation action cards AND Human-in-the-Loop proposal cards:
 *   5.2.1 (read/nav):
 *     - open_radar_replay
 *     - highlight_mistake_evidence
 *     - compare_two_matches
 *   5.2.2 (Human-in-the-Loop — zero writes before explicit user click):
 *     - draw_strat_diagram (live calibrated SVG preview on strat-board.js + explicit Save)
 *     - propose_goal (confirm card saving to /users/{uid}/goals + server goal store)
 *     - propose_practice_todos (selectable drills saving to dashboard To-Do List)
 *
 * Strictly XSS-safe (all interpolated values pass through esc()), strictly null-safe
 * (missing telemetry renders '—' cleanly), and preserves solo_pro vs 5v5 club isolation.
 */
import { post, rpc } from '../core/api.js';
import {
  getInMemoryAdminPin,
  isLobbyMemberSession,
  isPublicUserSession,
  isVerifiedFirebaseSession,
} from '../core/auth.js';
import { getDriveAccessToken, saveDriveGoals, upsertDriveStrat } from '../core/drive.js';
import { formatMapLabel, normalizeMapSlug } from '../core/maps-meta.js';
import { getState, setActiveGoals, setChatState } from '../core/state.js';
import { esc, fmtDigits, fmtNum, fmtSignedDelta, getLocale, t, toast } from '../core/ui.js';
import {
  convertCoachStratDiagramToBoardDoc,
  renderStratBoardSvgMarkup,
  setPendingStratBoardDraft,
  validateStratImportPayload,
} from './strat-board.js';
import { addPracticeTodos } from './todo-card.js';
import {
  hasForbiddenStratKey,
  sanitizeCoachingSummaryV2,
  sanitizeGroundingReportV2,
} from './strat-board-state.js';

export const COACH_ACTION_CARD_CONTRACT_VERSION = '6.0.0';

export const COACH_CANONICAL_ACTION_TYPES = Object.freeze([
  'jump_to_replay',
  'open_strat_board_draft',
  'create_practice_todo',
  'set_next_goal',
  'highlight_mistake_evidence',
  'compare_two_matches',
]);

export const COACH_TOOL_TO_CANONICAL = Object.freeze({
  open_radar_replay: 'jump_to_replay',
  draw_strat_diagram: 'open_strat_board_draft',
  propose_practice_todos: 'create_practice_todo',
  propose_goal: 'set_next_goal',
  highlight_mistake_evidence: 'highlight_mistake_evidence',
  compare_two_matches: 'compare_two_matches',
});

export const COACH_CANONICAL_TO_TOOL = Object.freeze({
  jump_to_replay: 'open_radar_replay',
  open_strat_board_draft: 'draw_strat_diagram',
  create_practice_todo: 'propose_practice_todos',
  set_next_goal: 'propose_goal',
  highlight_mistake_evidence: 'highlight_mistake_evidence',
  compare_two_matches: 'compare_two_matches',
});

export function resolveCoachActionToolName(rawName) {
  const key = String(rawName || '').trim();
  if (!key) return '';
  if (COACH_CANONICAL_TO_TOOL[key]) return COACH_CANONICAL_TO_TOOL[key];
  return key;
}

export function resolveCanonicalCoachActionType(rawName) {
  const key = String(rawName || '').trim();
  if (!key) return '';
  if (COACH_CANONICAL_TO_TOOL[key]) return key;
  return COACH_TOOL_TO_CANONICAL[key] || '';
}

export const READ_NAV_ACTION_TOOLS = Object.freeze([
  'open_radar_replay',
  'highlight_mistake_evidence',
  'compare_two_matches',
]);
const READ_NAV_SET = new Set(READ_NAV_ACTION_TOOLS);

export const PROPOSAL_ACTION_TOOLS = Object.freeze([
  'draw_strat_diagram',
  'propose_goal',
  'propose_practice_todos',
]);
const PROPOSAL_ACTION_SET = new Set(PROPOSAL_ACTION_TOOLS);

const ALLOWED_GOAL_METRICS_PROPOSAL = Object.freeze([
  'adr',
  'kd',
  'kd_ratio',
  'hs_pct',
  'kast_pct',
  'opening_win_pct',
  'opening_duel_win_pct',
  'untraded_death_pct',
  'early_death_pct',
  'utility_damage_per_round',
  'friendly_blind_pct',
  'unused_utility_per_death',
  'clutch_win_pct',
  'ef_per_game',
  'match_rating',
  'aim_rating',
  'time_to_damage_ms',
  'counter_strafe_pct',
  'crosshair_placement_deg',
  'custom',
]);
const ALLOWED_GOAL_METRICS_PROPOSAL_SET = new Set(ALLOWED_GOAL_METRICS_PROPOSAL);
const SERVER_GOAL_CATALOG_SET = new Set([
  'adr',
  'kd',
  'hs_pct',
  'opening_win_pct',
  'untraded_death_pct',
  'early_death_pct',
  'utility_damage_per_round',
  'friendly_blind_pct',
  'unused_utility_per_death',
  'clutch_win_pct',
  'ef_per_game',
  'custom',
]);
const GOAL_METRIC_ALIASES = Object.freeze({
  kd_ratio: 'kd',
  opening_duel_win_pct: 'opening_win_pct',
});
const GOAL_METRIC_BOUNDS = Object.freeze({
  hs_pct: [0, 100],
  kast_pct: [0, 100],
  opening_win_pct: [0, 100],
  opening_duel_win_pct: [0, 100],
  untraded_death_pct: [0, 100],
  early_death_pct: [0, 100],
  friendly_blind_pct: [0, 100],
  clutch_win_pct: [0, 100],
  counter_strafe_pct: [0, 100],
  aim_rating: [0, 100],
  match_rating: [0, 5],
  time_to_damage_ms: [1, 5000],
  crosshair_placement_deg: [0, 180],
  adr: [0, 500],
  kd: [0, 50],
  kd_ratio: [0, 50],
  utility_damage_per_round: [0, 500],
  unused_utility_per_death: [0, 2000],
  ef_per_game: [0, 100],
  custom: [-100, 10000],
});
const ALLOWED_STRAT_EL_TYPES = new Set(['arrow', 'smoke', 'flash', 'molotov', 'he', 'decoy', 'bomb', 'player']);
const ALLOWED_STRAT_ROLE_TAGS = new Set(['victim', 'killer', 'trade_candidate', 'involved_ally', 'involved_enemy', 'focus']);
const ALLOWED_PATCH_SOURCES = new Set(['frozen_before', 'ai_delta', 'user']);
const ALLOWED_AI_PATCH_STATUSES = new Set(['applied', 'partial', 'rejected', 'unavailable']);
const ALLOWED_STRATEGY_CHOICES = new Set([
  'prevent_victim_death',
  'improve_trader_path',
  'combined_friendly_fix',
  'general_friendly_fix',
]);
const ALLOWED_TODO_CATEGORIES = new Set([
  'aim',
  'utility',
  'positioning',
  'movement',
  'communication',
  'decision',
  'economy',
  'retake',
  'clutch',
  'review',
  'discipline',
  'objective',
  'timing',
  'warmup',
  'vod_review',
]);
const ALLOWED_TODO_PRIORITIES = new Set(['high', 'med', 'medium', 'low']);
const ALLOWED_TIMEFRAMES = new Set([3, 5, 10]);
const VALID_MATCH_DETAIL_TABS = new Set(['overview', 'sides', 'radar', 'economy', 'weapons', 'mistakes', 'recap']);

const SAFE_ID_RE = /^[A-Za-z0-9_.:@-]{1,128}$/;
const SAFE_CODE_RE = /^[A-Za-z0-9_]{2,64}$/;
const STATIC_CLUB_LEAK_RE = /بهاره|فرتنگ|bahare|fartang|\/api\/lobby\/strats|کلاب\s*۵\s*[v×x]\s*۵|5v5\s*club/i;

const COMPARE_METRIC_SPECS = Object.freeze({
  match_rating: { en: 'Match Rating', fa: 'ریتینگ مچ', decimals: 2, unit: '', polarity: 'higher_better' },
  swing_avg: { en: 'Avg Swing', fa: 'میانگین سوینگ', decimals: 1, unit: '%', polarity: 'higher_better' },
  adr: { en: 'ADR', fa: 'میانگین دمیج (ADR)', decimals: 1, unit: '', polarity: 'higher_better' },
  kd: { en: 'K/D', fa: 'نسبت K/D', decimals: 2, unit: '', polarity: 'higher_better' },
  kd_ratio: { en: 'K/D Ratio', fa: 'نسبت K/D', decimals: 2, unit: '', polarity: 'higher_better' },
  hs_pct: { en: 'HS %', fa: 'درصد هدشات', decimals: 1, unit: '%', polarity: 'higher_better' },
  kast_pct: { en: 'KAST %', fa: 'درصد KAST', decimals: 1, unit: '%', polarity: 'higher_better' },
  aim_rating: { en: 'Aim Rating', fa: 'امتیاز ایم', decimals: 1, unit: '', polarity: 'higher_better' },
  time_to_damage_ms: { en: 'Time to Damage', fa: 'زمان تا دمیج (TTD)', decimals: 0, unit: ' ms', polarity: 'lower_better' },
  time_to_first_shot_ms: { en: 'First Shot (TTFS)', fa: 'اولین شلیک', decimals: 0, unit: ' ms', polarity: 'lower_better' },
  counter_strafe_pct: { en: 'Counter-Strafe %', fa: 'دقت توقف', decimals: 1, unit: '%', polarity: 'higher_better' },
  crosshair_placement_deg: { en: 'Crosshair Angle', fa: 'زاویه کراس‌هیر', decimals: 1, unit: '°', polarity: 'lower_better' },
  opening_win_pct: { en: 'Opening Duel %', fa: 'برد دوئل اول', decimals: 1, unit: '%', polarity: 'higher_better' },
  opening_duel_win_pct: { en: 'Opening Duel %', fa: 'برد دوئل اول', decimals: 1, unit: '%', polarity: 'higher_better' },
  untraded_death_pct: { en: 'Untraded Death %', fa: 'مرگ بی‌تلافی', decimals: 1, unit: '%', polarity: 'lower_better' },
  early_death_pct: { en: 'Early Death %', fa: 'مرگ زودهنگام', decimals: 1, unit: '%', polarity: 'lower_better' },
  utility_damage: { en: 'Utility DMG', fa: 'دمیج یوتیلیتی', decimals: 0, unit: '', polarity: 'higher_better' },
  flash_assists: { en: 'Flash Assists', fa: 'فلش اسیست', decimals: 0, unit: '', polarity: 'higher_better' },
  clutch_win_pct: { en: 'Clutch Win %', fa: 'برد کلاچ', decimals: 1, unit: '%', polarity: 'higher_better' },
});

function cleanUntrustedText(raw, maxLen = 120) {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function safeId(raw) {
  const s = String(raw || '').trim();
  if (!s || s.includes('..') || !SAFE_ID_RE.test(s)) return '';
  return s;
}

function optNum(val, min = -Infinity, max = Infinity) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function trChat(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const resolved = t(key, vars || {}, '');
    if (resolved && resolved !== key) return resolved;
  }
  return fallback;
}

export function formatActionTimeSec(rawSec, locale = getLocale()) {
  const sec = optNum(rawSec, 0, 180);
  if (sec === null) return '';
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  const formatted = `${mins}:${String(rem).padStart(2, '0')}`;
  return locale === 'fa' ? fmtDigits(formatted) : formatted;
}

/**
 * Defensive client-side validation & normalization for proposedActions[] returned by /api/ai/chat.
 * Rejects tampered/unknown tools, out-of-range coordinates/numbers, and any club leaks in solo_pro.
 */
export function normalizeClientCoachAction(raw, index = 0, { publicUser = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const toolName = resolveCoachActionToolName(raw.toolName || raw.name || raw.actionType || raw.type || '');
  if (!toolName || !READ_NAV_SET.has(toolName)) return null;

  const scope = String(raw.scope || 'personal').trim().toLowerCase();
  if (publicUser && (scope === 'group' || raw.storageTarget === 'club_lobby' || raw.clubAccessAllowed === true)) {
    return null;
  }

  const rawArgs = raw.args && typeof raw.args === 'object' && !Array.isArray(raw.args) ? raw.args : {};
  const id = safeId(raw.id) || `coach_act_${index + 1}`;
  const actionType = resolveCanonicalCoachActionType(toolName);

  if (toolName === 'open_radar_replay') {
    const matchId = safeId(rawArgs.matchId);
    const roundNumber = optNum(rawArgs.roundNumber, 1, 60);
    const tick = optNum(rawArgs.tick, 0, 2000000);
    const hasExplicitSec = rawArgs.startSec !== undefined && rawArgs.startSec !== null && rawArgs.startSec !== '';
    const rawSecVal = hasExplicitSec ? rawArgs.startSec : (tick !== null ? 0 : 0);
    const startSec = optNum(rawSecVal, 0, 180);
    if (!matchId || roundNumber === null || !Number.isInteger(roundNumber) || startSec === null) return null;
    if (rawArgs.tick !== undefined && rawArgs.tick !== null && rawArgs.tick !== '' && (tick === null || !Number.isInteger(tick))) {
      return null;
    }
    const focusPlayerId = rawArgs.focusPlayerId ? safeId(rawArgs.focusPlayerId) : '';
    const criticalMomentId = rawArgs.criticalMomentId ? safeId(rawArgs.criticalMomentId) : '';
    const args = {
      matchId,
      roundNumber,
      startSec: Math.round(startSec),
      ...(tick !== null ? { tick: Math.round(tick) } : {}),
      ...(focusPlayerId ? { focusPlayerId } : {}),
      ...(criticalMomentId ? { criticalMomentId } : {}),
    };
    if (publicUser && STATIC_CLUB_LEAK_RE.test(JSON.stringify(args))) return null;
    return {
      id,
      toolName,
      actionType,
      contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
      kind: 'navigation',
      scope,
      status: 'proposal',
      args,
    };
  }

  if (toolName === 'highlight_mistake_evidence') {
    const matchId = safeId(rawArgs.matchId);
    const roundNumber = optNum(rawArgs.roundNumber, 1, 60);
    const mistakeCode = String(rawArgs.mistakeCode || '').trim().toUpperCase();
    if (!matchId || roundNumber === null || !Number.isInteger(roundNumber) || !SAFE_CODE_RE.test(mistakeCode)) {
      return null;
    }
    const args = { matchId, roundNumber, mistakeCode };
    if (publicUser && STATIC_CLUB_LEAK_RE.test(JSON.stringify(args))) return null;
    return {
      id,
      toolName,
      actionType,
      contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
      kind: 'inspection',
      scope,
      status: 'proposal',
      args,
    };
  }

  if (toolName === 'compare_two_matches') {
    const matchIdA = safeId(rawArgs.matchIdA);
    const matchIdB = safeId(rawArgs.matchIdB);
    if (!matchIdA || !matchIdB || matchIdA === matchIdB) return null;
    const rawMetrics = Array.isArray(rawArgs.focusMetrics) ? rawArgs.focusMetrics : [];
    const focusMetrics = Array.from(
      new Set(
        rawMetrics
          .map((k) => String(k || '').trim())
          .filter((k) => Boolean(COMPARE_METRIC_SPECS[k]))
      )
    ).slice(0, 8);
    if (!focusMetrics.length) {
      focusMetrics.push('match_rating', 'adr', 'kd', 'hs_pct');
    }
    const args = { matchIdA, matchIdB, focusMetrics };
    if (publicUser && STATIC_CLUB_LEAK_RE.test(JSON.stringify(args))) return null;
    return {
      id,
      toolName,
      actionType,
      contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
      kind: 'read',
      scope,
      status: 'proposal',
      args,
    };
  }

  return null;
}

export function normalizeClientCoachActions(rawList, { publicUser = false } = {}) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length && out.length < 3; i++) {
    const norm = normalizeClientCoachAction(rawList[i], i, { publicUser });
    if (!norm) continue;
    const key = `${norm.toolName}:${JSON.stringify(norm.args)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

export function collectCoachNavActionsFromMessages(messages, { publicUser = false, maxCards = 6 } = {}) {
  if (!Array.isArray(messages)) return [];
  const out = [];
  const seen = new Set();
  for (let mIdx = messages.length - 1; mIdx >= 0 && out.length < maxCards; mIdx--) {
    const msg = messages[mIdx];
    if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.proposedActions)) continue;
    const normalized = normalizeClientCoachActions(msg.proposedActions, { publicUser });
    for (const act of normalized) {
      if (!READ_NAV_SET.has(act.toolName)) continue;
      const dedupeKey = `${act.toolName}:${JSON.stringify(act.args)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push(act);
      if (out.length >= maxCards) break;
    }
  }
  return out;
}

export function findMatchRecordById(matchId, matches = []) {
  const id = safeId(matchId);
  if (!id || !Array.isArray(matches)) return null;
  const stripped = id.replace(/^club_/i, '');
  const exactCandidates = new Set([id, stripped, stripped ? `club_${stripped}` : ''].filter(Boolean));
  const lowerCandidates = new Set(
    [id.toLowerCase(), stripped.toLowerCase(), stripped ? `club_${stripped.toLowerCase()}` : ''].filter(Boolean)
  );
  return (
    matches.find((m) => {
      if (!m || typeof m !== 'object') return false;
      const mId = String(m.id || '').trim();
      const clubId = String(m.clubMatchId || '').trim();
      return (mId && exactCandidates.has(mId)) || (clubId && exactCandidates.has(clubId));
    }) ||
    matches.find((m) => {
      if (!m || typeof m !== 'object') return false;
      const mLow = String(m.id || '').trim().toLowerCase();
      const clubLow = String(m.clubMatchId || '').trim().toLowerCase();
      return (mLow && lowerCandidates.has(mLow)) || (clubLow && lowerCandidates.has(clubLow));
    }) ||
    null
  );
}

function formatMatchShortSummary(match, fallbackId, locale = getLocale()) {
  if (!match) return cleanUntrustedText(fallbackId, 40) || '—';
  const mapLbl = formatMapLabel(match.mapName || '');
  const s1 = match.team1Score ?? match.score1;
  const s2 = match.team2Score ?? match.score2;
  const scoreStr =
    Number.isFinite(Number(s1)) && Number.isFinite(Number(s2))
      ? `${s1}:${s2}`
      : cleanUntrustedText(match.score, 16);
  const resStr = match.result ? String(match.result).toUpperCase().slice(0, 2) : '';
  const parts = [mapLbl || cleanUntrustedText(match.title, 32) || cleanUntrustedText(fallbackId, 32)];
  if (scoreStr) parts.push(locale === 'fa' ? fmtDigits(scoreStr) : scoreStr);
  if (resStr) parts.push(resStr);
  return parts.filter(Boolean).join(' · ');
}

function formatMistakeLabel(code, locale = getLocale()) {
  const safeCode = cleanUntrustedText(code, 64);
  if (!safeCode) return '—';
  const translated = trChat(locale, `mistakes.codes.${safeCode}.title`, null, '');
  if (translated && !translated.startsWith('mistakes.')) return translated;
  return safeCode
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function resolveCompareMetricValue(match, metricKey) {
  if (!match || typeof match !== 'object') return null;
  const st = match.stats && typeof match.stats === 'object' ? match.stats : {};
  const aim =
    match.aimMechanics && typeof match.aimMechanics === 'object'
      ? match.aimMechanics
      : match.tacticalMetrics?.aim_mechanics && typeof match.tacticalMetrics.aim_mechanics === 'object'
        ? match.tacticalMetrics.aim_mechanics
        : {};
  const tac = match.tacticalMetrics && typeof match.tacticalMetrics === 'object' ? match.tacticalMetrics : {};
  const kills = optNum(st.kills, 0, 200);
  const deaths = optNum(st.deaths, 0, 200);

  switch (metricKey) {
    case 'match_rating':
      return optNum(match.matchRating?.overall ?? match.match_rating?.overall ?? match.matchRating, 0, 5);
    case 'swing_avg':
      return optNum(match.swingAvg ?? match.swing_avg, -100, 100);
    case 'adr':
      return optNum(st.adr, 0, 500);
    case 'kd':
    case 'kd_ratio':
      if (kills === null || deaths === null) return optNum(st.kd, 0, 50);
      if (deaths === 0) return kills > 0 ? kills : null;
      return Math.round((kills / deaths) * 100) / 100;
    case 'hs_pct':
      return optNum(st.hs ?? st.hsPct, 0, 100);
    case 'kast_pct':
      return optNum(st.kast ?? st.kastPct ?? tac.kast_pct, 0, 100);
    case 'aim_rating':
      return optNum(aim.aim_rating, 0, 100);
    case 'time_to_damage_ms':
      return optNum(aim.time_to_damage_ms, 1, 5000);
    case 'time_to_first_shot_ms':
      return optNum(aim.time_to_first_shot_ms, 1, 5000);
    case 'counter_strafe_pct':
      return optNum(aim.counter_strafe_pct, 0, 100);
    case 'crosshair_placement_deg':
      return optNum(aim.crosshair_placement_deg, 0, 180);
    case 'opening_win_pct':
    case 'opening_duel_win_pct':
      return optNum(tac.opening_duel_win_pct ?? st.openingWinPct, 0, 100);
    case 'untraded_death_pct':
      return optNum(tac.untraded_death_pct, 0, 100);
    case 'early_death_pct':
      return optNum(tac.early_death_pct, 0, 100);
    case 'utility_damage':
      return optNum(st.ud ?? st.utilityDamage, 0, 5000);
    case 'flash_assists':
      return optNum(st.ef ?? st.enemiesFlashed, 0, 100);
    case 'clutch_win_pct':
      return optNum(tac.clutch_win_pct, 0, 100);
    default:
      return null;
  }
}

export function buildCompareMatchesRows(matchA, matchB, focusMetrics = [], locale = getLocale()) {
  const isFa = locale === 'fa';
  const list = Array.isArray(focusMetrics) && focusMetrics.length
    ? focusMetrics
    : ['match_rating', 'adr', 'kd', 'hs_pct'];
  return list
    .filter((k) => Boolean(COMPARE_METRIC_SPECS[k]))
    .map((key) => {
      const spec = COMPARE_METRIC_SPECS[key];
      const valA = resolveCompareMetricValue(matchA, key);
      const valB = resolveCompareMetricValue(matchB, key);
      const fmtVal = (v) => {
        if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
        const numText = fmtNum(Number(v), spec.decimals);
        return `${locale === 'fa' ? fmtDigits(numText) : numText}${spec.unit}`;
      };
      const delta = valA !== null && valB !== null ? valB - valA : null;
      let deltaClass = 'coach-delta--even';
      let deltaText = '—';
      if (delta !== null) {
        const improved = spec.polarity === 'lower_better' ? delta < -1e-4 : delta > 1e-4;
        const worsened = spec.polarity === 'lower_better' ? delta > 1e-4 : delta < -1e-4;
        deltaClass = improved ? 'coach-delta--pos' : worsened ? 'coach-delta--neg' : 'coach-delta--even';
        const signed = fmtSignedDelta(delta, spec.decimals, spec.unit);
        deltaText = locale === 'fa' ? fmtDigits(signed) : signed;
      }
      return {
        key,
        label: isFa ? spec.fa : spec.en,
        valAText: fmtVal(valA),
        valBText: fmtVal(valB),
        deltaText,
        deltaClass,
      };
    });
}

export function hasMatchReplayArchive(match) {
  const da = match?.demoArchive;
  return Boolean(da && (da.overviewFileId || da.deepFileId || da.reportFileId || (da.isClubArchive && da.clubMatchId)));
}

export function isValidCoachSpaRoute(url, { publicUser = false, lobbyMember = false } = {}) {
  const raw = String(url || '').trim();
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('..')) return false;
  let parsed;
  try {
    parsed = new URL(raw, 'https://matchmind.local');
  } catch {
    return false;
  }
  if (parsed.origin !== 'https://matchmind.local') return false;
  const pathname = parsed.pathname;

  const matchRoute = pathname.match(/^\/matches\/([^/]+)\/?$/);
  if (matchRoute) {
    let decodedId = '';
    try {
      decodedId = decodeURIComponent(matchRoute[1]);
    } catch {
      return false;
    }
    if (!safeId(decodedId)) return false;
    if ((publicUser || !lobbyMember) && /^club_/i.test(decodedId)) return false;
    const tab = String(parsed.searchParams.get('tab') || 'overview').trim();
    if (!VALID_MATCH_DETAIL_TABS.has(tab)) return false;
    return true;
  }

  if (pathname === '/lineups') {
    const tab = String(parsed.searchParams.get('tab') || '').trim();
    const mapSlug = normalizeMapSlug(parsed.searchParams.get('map') || '', { fallback: '' });
    return tab === 'board' && Boolean(mapSlug);
  }

  if (pathname === '/lobby/strats') {
    return !publicUser && Boolean(lobbyMember);
  }

  return false;
}

export function resolveCanonicalMatchTarget(
  rawMatchId,
  {
    matches = null,
    clubMatches = null,
    publicUser = undefined,
    lobbyMember = undefined,
    locale = getLocale(),
  } = {}
) {
  const isFa = locale === 'fa';
  const isPub = publicUser !== undefined ? Boolean(publicUser) : isPublicUserSession();
  const isClubMem = !isPub && (lobbyMember !== undefined ? Boolean(lobbyMember) : isLobbyMemberSession());

  const id = safeId(rawMatchId);
  if (!id) {
    return {
      ok: false,
      status: 'invalid_id',
      code: 'INVALID_MATCH_ID',
      reason: trChat(locale, 'chat.actionInvalidTarget', null, isFa ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.' : 'This coach action payload or target route is invalid and was blocked.'),
      match: null,
      canonicalMatchId: '',
      hasReplay: false,
      isClub: false,
    };
  }

  if ((isPub || !isClubMem) && /^club_/i.test(id)) {
    return {
      ok: false,
      status: 'forbidden_club',
      code: 'CLUB_MATCH_FORBIDDEN',
      reason: trChat(locale, 'chat.actionForbiddenClub', null, isFa ? 'این اکشن مربوط به کلاب ۵v۵ است و در حساب شخصی قابل اجرا نیست.' : 'This 5v5 Club action cannot be executed from a personal session.'),
      match: null,
      canonicalMatchId: '',
      hasReplay: false,
      isClub: true,
    };
  }

  const st = getState();
  const basePersonal = Array.isArray(matches) ? matches : (Array.isArray(st?.matches) ? st.matches : []);
  const baseClub = isClubMem
    ? (Array.isArray(clubMatches) ? clubMatches : (Array.isArray(st?.clubMatches) ? st.clubMatches : []))
    : [];
  const authorizedPool = [
    ...basePersonal.filter((m) => m && typeof m === 'object' && (!isPub && isClubMem ? true : !(m.isClubMatch || m.demoArchive?.isClubArchive))),
    ...baseClub.filter((m) => m && typeof m === 'object'),
  ];

  const hit = findMatchRecordById(id, authorizedPool);
  if (!hit) {
    // Check if it was explicitly blocked as a club match inside the passed list
    const rawPool = Array.isArray(matches) ? matches : [];
    const forbiddenHit = (isPub || !isClubMem) ? findMatchRecordById(id, rawPool) : null;
    if (forbiddenHit && (forbiddenHit.isClubMatch || forbiddenHit.demoArchive?.isClubArchive)) {
      return {
        ok: false,
        status: 'forbidden_club',
        code: 'CLUB_MATCH_FORBIDDEN',
        reason: trChat(locale, 'chat.actionForbiddenClub', null, isFa ? 'این اکشن مربوط به کلاب ۵v۵ است و در حساب شخصی قابل اجرا نیست.' : 'This 5v5 Club action cannot be executed from a personal session.'),
        match: null,
        canonicalMatchId: '',
        hasReplay: false,
        isClub: true,
      };
    }

    return {
      ok: false,
      status: 'missing',
      code: 'MATCH_NOT_FOUND',
      reason: trChat(locale, 'chat.actionMatchMissing', null, isFa ? 'این مسابقه در لیست بارگذاری‌شده پیدا نشد.' : 'Match record could not be found in the loaded workspace.'),
      match: null,
      canonicalMatchId: '',
      hasReplay: false,
      isClub: false,
    };
  }

  const isClubRecord = Boolean(hit.isClubMatch || hit.demoArchive?.isClubArchive);
  if ((isPub || !isClubMem) && isClubRecord) {
    return {
      ok: false,
      status: 'forbidden_club',
      code: 'CLUB_MATCH_FORBIDDEN',
      reason: trChat(locale, 'chat.actionForbiddenClub', null, isFa ? 'این اکشن مربوط به کلاب ۵v۵ است و در حساب شخصی قابل اجرا نیست.' : 'This 5v5 Club action cannot be executed from a personal session.'),
      match: null,
      canonicalMatchId: '',
      hasReplay: false,
      isClub: true,
    };
  }

  const canonicalMatchId = String(hit.id || hit.clubMatchId || id).trim();
  return {
    ok: true,
    status: 'ready',
    code: 'OK',
    reason: '',
    match: hit,
    canonicalMatchId,
    hasReplay: hasMatchReplayArchive(hit),
    isClub: isClubRecord,
  };
}

/**
 * Computes validated client SPA path for an Agentic Coach read/navigation action.
 */
export function buildCoachActionTargetUrl(action) {
  if (!action || typeof action !== 'object') return '';
  const toolName = resolveCoachActionToolName(action.toolName || action.actionType || action.name || '');
  const args = action.args || {};
  if (toolName === 'open_radar_replay') {
    const matchId = safeId(args.matchId);
    const roundNum = optNum(args.roundNumber, 1, 60);
    const startSec = optNum(args.startSec ?? 0, 0, 180);
    const tickVal =
      args.tick !== undefined && args.tick !== null && args.tick !== ''
        ? optNum(args.tick, 0, 2000000)
        : null;
    const hasTick = tickVal !== null && Number.isInteger(tickVal);
    if (!matchId || roundNum === null || startSec === null) return '';
    const params = new URLSearchParams({
      tab: 'radar',
      replay: '1',
      round: String(Math.round(roundNum)),
    });
    if (!hasTick || startSec > 0) {
      params.set('sec', String(Math.round(startSec)));
    }
    if (hasTick) {
      params.set('tick', String(Math.round(tickVal)));
    }
    if (args.criticalMomentId) {
      const cmId = safeId(args.criticalMomentId);
      if (cmId) params.set('cm', cmId);
    }
    if (args.focusPlayerId) {
      const fId = safeId(args.focusPlayerId);
      if (fId) params.set('focus', fId);
    }
    return `/matches/${encodeURIComponent(matchId)}?${params.toString()}`;
  }
  if (toolName === 'highlight_mistake_evidence') {
    const matchId = safeId(args.matchId);
    const roundNum = optNum(args.roundNumber, 1, 60);
    const code = String(args.mistakeCode || '').trim().toUpperCase();
    if (!matchId || roundNum === null || !SAFE_CODE_RE.test(code)) return '';
    const params = new URLSearchParams({
      tab: 'mistakes',
      round: String(Math.round(roundNum)),
      mistake: code,
    });
    return `/matches/${encodeURIComponent(matchId)}?${params.toString()}`;
  }
  if (toolName === 'compare_two_matches') {
    const targetId = safeId(args.matchIdA);
    return targetId ? `/matches/${encodeURIComponent(targetId)}?tab=overview` : '';
  }
  if (toolName === 'draw_strat_diagram') {
    const mapSlug = normalizeMapSlug(args.mapSlug || '', { fallback: '' });
    if (!mapSlug) return '';
    return action.storageTarget === 'club_lobby'
      ? '/lobby/strats'
      : `/lineups?tab=board&map=${encodeURIComponent(mapSlug)}`;
  }
  return '';
}

/**
 * Standardized v6.0 client-side pre-execution validator for CoachActionCard
 * Covers canonical actions:
 *   - jump_to_replay (open_radar_replay)
 *   - open_strat_board_draft (draw_strat_diagram)
 *   - create_practice_todo (propose_practice_todos)
 *   - set_next_goal (propose_goal)
 * plus highlight_mistake_evidence & compare_two_matches.
 */
export function validateCoachActionCard(
  rawAction,
  {
    matches = null,
    clubMatches = null,
    publicUser = undefined,
    lobbyMember = undefined,
    locale = getLocale(),
  } = {}
) {
  const isFa = locale === 'fa';
  const isPub = publicUser !== undefined ? Boolean(publicUser) : isPublicUserSession();
  const isClubMem = !isPub && (lobbyMember !== undefined ? Boolean(lobbyMember) : isLobbyMemberSession());
  const rawName = String(rawAction?.toolName || rawAction?.actionType || rawAction?.name || rawAction?.type || '').trim();
  const toolName = resolveCoachActionToolName(rawName);
  const actionType = resolveCanonicalCoachActionType(toolName);

  const fail = (status, code, reason, extra = {}) => ({
    ok: false,
    valid: false,
    status,
    code,
    reason,
    actionType,
    toolName,
    contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
    canonicalMatchId: '',
    targetUrl: '',
    match: null,
    normalized: null,
    ...extra,
  });

  if (!toolName || !actionType) {
    return fail(
      'invalid_action',
      'UNSUPPORTED_ACTION',
      trChat(locale, 'chat.actionInvalidTarget', null, isFa ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.' : 'This coach action payload or target route is invalid and was blocked.')
    );
  }

  if (READ_NAV_SET.has(toolName)) {
    const norm = normalizeClientCoachAction(rawAction, 0, { publicUser: isPub });
    if (!norm) {
      return fail(
        'invalid_payload',
        'INVALID_ACTION_PAYLOAD',
        trChat(locale, 'chat.actionInvalidTarget', null, isFa ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.' : 'This coach action payload or target route is invalid and was blocked.')
      );
    }

    if (toolName === 'open_radar_replay' || toolName === 'highlight_mistake_evidence') {
      const target = resolveCanonicalMatchTarget(norm.args.matchId, {
        matches,
        clubMatches,
        publicUser: isPub,
        lobbyMember: isClubMem,
        locale,
      });
      if (!target.ok) {
        return fail(target.status, target.code, target.reason, { normalized: norm });
      }
      if (toolName === 'open_radar_replay' && !target.hasReplay) {
        return fail(
          'no_demo_replay',
          'NO_DEMO_REPLAY',
          trChat(locale, 'chat.actionNoDemoReplay', null, isFa ? 'برای این مسابقه فایل دمو/بازپخش ثبت نشده است و رادار ۲بعدی قابل باز شدن نیست.' : 'No demo archive is attached to this match, so 2D replay cannot be opened.'),
          { normalized: norm, match: target.match, canonicalMatchId: target.canonicalMatchId }
        );
      }
      const patchedNorm = {
        ...norm,
        args: { ...norm.args, matchId: target.canonicalMatchId },
      };
      const targetUrl = buildCoachActionTargetUrl(patchedNorm);
      if (!isValidCoachSpaRoute(targetUrl, { publicUser: isPub, lobbyMember: isClubMem })) {
        return fail(
          'invalid_route',
          'INVALID_TARGET_ROUTE',
          trChat(locale, 'chat.actionInvalidTarget', null, isFa ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.' : 'This coach action payload or target route is invalid and was blocked.'),
          { normalized: patchedNorm, match: target.match, canonicalMatchId: target.canonicalMatchId }
        );
      }
      return {
        ok: true,
        valid: true,
        status: 'ready',
        code: 'OK',
        reason: '',
        actionType,
        toolName,
        contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
        canonicalMatchId: target.canonicalMatchId,
        targetUrl,
        match: target.match,
        normalized: patchedNorm,
      };
    }

    if (toolName === 'compare_two_matches') {
      const targetA = resolveCanonicalMatchTarget(norm.args.matchIdA, {
        matches,
        clubMatches,
        publicUser: isPub,
        lobbyMember: isClubMem,
        locale,
      });
      const targetB = resolveCanonicalMatchTarget(norm.args.matchIdB, {
        matches,
        clubMatches,
        publicUser: isPub,
        lobbyMember: isClubMem,
        locale,
      });
      if (!targetA.ok || !targetB.ok) {
        const failed = !targetA.ok ? targetA : targetB;
        return fail(
          failed.status === 'forbidden_club' ? 'forbidden_club' : 'missing',
          failed.status === 'forbidden_club' ? 'CLUB_MATCH_FORBIDDEN' : 'COMPARE_MATCH_MISSING',
          failed.status === 'forbidden_club'
            ? failed.reason
            : trChat(locale, 'chat.actionCompareMissingMatch', null, isFa ? 'یکی از مسابقات انتخاب‌شده در لیست بارگذاری‌شده پیدا نشد.' : 'One of the compared matches was not found in your loaded workspace.'),
          {
            normalized: norm,
            matchStatusA: targetA,
            matchStatusB: targetB,
          }
        );
      }
      const patchedNorm = {
        ...norm,
        args: {
          ...norm.args,
          matchIdA: targetA.canonicalMatchId,
          matchIdB: targetB.canonicalMatchId,
        },
      };
      const targetUrl = buildCoachActionTargetUrl(patchedNorm);
      if (!isValidCoachSpaRoute(targetUrl, { publicUser: isPub, lobbyMember: isClubMem })) {
        return fail(
          'invalid_route',
          'INVALID_TARGET_ROUTE',
          trChat(locale, 'chat.actionInvalidTarget', null, isFa ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.' : 'This coach action payload or target route is invalid and was blocked.'),
          { normalized: patchedNorm, matchStatusA: targetA, matchStatusB: targetB }
        );
      }
      return {
        ok: true,
        valid: true,
        status: 'ready',
        code: 'OK',
        reason: '',
        actionType,
        toolName,
        contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
        canonicalMatchId: targetA.canonicalMatchId,
        targetUrl,
        match: targetA.match,
        normalized: patchedNorm,
        matchStatusA: targetA,
        matchStatusB: targetB,
      };
    }
  }

  if (PROPOSAL_ACTION_SET.has(toolName)) {
    const norm = normalizeCoachProposalAction(rawAction, 0, { publicUser: isPub, lobbyMember: isClubMem });
    if (!norm) {
      const maybeGoal = toolName === 'propose_goal';
      return fail(
        'invalid_payload',
        maybeGoal ? 'INVALID_GOAL_PROPOSAL' : 'INVALID_PROPOSAL_PAYLOAD',
        maybeGoal
          ? trChat(locale, 'chat.propInvalidGoalBounds', null, isFa ? 'مقدار هدف پیشنهادی خارج از بازهٔ مجاز شاخص است.' : 'Proposed goal target is outside the valid range for this metric.')
          : trChat(locale, 'chat.propErrInvalid', null, isFa ? 'پیشنهاد دریافت‌شده نامعتبر است.' : 'Invalid proposal action payload.')
      );
    }

    if (toolName === 'draw_strat_diagram') {
      const isClubTarget = !isPub && isClubMem && norm.storageTarget === 'club_lobby';
      const targetUrl = isClubTarget
        ? '/lobby/strats'
        : `/lineups?tab=board&map=${encodeURIComponent(norm.args.mapSlug)}`;
      if (!isValidCoachSpaRoute(targetUrl, { publicUser: isPub, lobbyMember: isClubMem })) {
        return fail(
          'forbidden_route',
          'INVALID_STRAT_ROUTE',
          trChat(locale, 'chat.actionInvalidTarget', null, isFa ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.' : 'This coach action payload or target route is invalid and was blocked.'),
          { normalized: norm }
        );
      }
      return {
        ok: true,
        valid: true,
        status: 'ready',
        code: 'OK',
        reason: '',
        actionType,
        toolName,
        contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
        canonicalMatchId: '',
        targetUrl,
        match: null,
        normalized: norm,
      };
    }

    return {
      ok: true,
      valid: true,
      status: 'ready',
      code: 'OK',
      reason: '',
      actionType,
      toolName,
      contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
      canonicalMatchId: '',
      targetUrl: '',
      match: null,
      normalized: norm,
    };
  }

  return fail(
    'invalid_action',
    'UNSUPPORTED_ACTION',
    trChat(locale, 'chat.propErrUnsupported', null, isFa ? 'نوع ابزار پیشنهادی پشتیبانی نمی‌شود.' : 'Unsupported proposal tool.')
  );
}

export function renderCoachNavActionCardsHtml(
  actions,
  {
    locale = getLocale(),
    matches = null,
    clubMatches = null,
    publicUser = false,
    lobbyMember = undefined,
    variant = 'chat',
  } = {}
) {
  const normalized = normalizeClientCoachActions(actions, { publicUser }).filter((a) =>
    READ_NAV_SET.has(a.toolName)
  );
  if (!normalized.length) return '';

  const isFa = locale === 'fa';
  const isClubMem = !publicUser && (lobbyMember !== undefined ? Boolean(lobbyMember) : isLobbyMemberSession());
  const stNow = getState();
  const matchList = Array.isArray(matches)
    ? matches
    : [...(stNow.matches || []), ...(isClubMem ? (Array.isArray(clubMatches) ? clubMatches : stNow.clubMatches || []) : [])];

  const cardsHtml = normalized
    .map((act) => {
      const safeActId = esc(act.id);
      const actionType = act.actionType || resolveCanonicalCoachActionType(act.toolName);
      const validation = validateCoachActionCard(act, {
        matches: matchList,
        clubMatches: isClubMem ? clubMatches : [],
        publicUser,
        lobbyMember: isClubMem,
        locale,
      });

      if (act.toolName === 'open_radar_replay') {
        const m = validation.match || findMatchRecordById(act.args.matchId, matchList);
        const matchLabel = formatMatchShortSummary(m, act.args.matchId, locale);
        const title = trChat(locale, 'chat.actionReplayTitle', null, isFa ? 'پخش رادار ۲بعدی راند' : '2D Radar Round Replay');
        const roundLbl = trChat(
          locale,
          'chat.actionRoundLabel',
          { round: isFa ? fmtDigits(act.args.roundNumber) : String(act.args.roundNumber) },
          isFa ? `راند ${fmtDigits(act.args.roundNumber)}` : `Round ${act.args.roundNumber}`
        );
        const hasTick = act.args.tick !== undefined && act.args.tick !== null && Number.isInteger(Number(act.args.tick));
        const showSec = !hasTick || Number(act.args.startSec || 0) > 0;
        const timeStr = showSec ? formatActionTimeSec(act.args.startSec, locale) : '';
        const secLbl = timeStr
          ? trChat(
              locale,
              'chat.actionSecLabel',
              { time: timeStr },
              isFa ? `زمان ${timeStr}` : `At ${timeStr}`
            )
          : '';
        const tickNumStr = hasTick
          ? (isFa ? fmtDigits(Math.round(Number(act.args.tick))) : String(Math.round(Number(act.args.tick))))
          : '';
        const tickLbl = tickNumStr
          ? trChat(
              locale,
              'chat.actionTickLabel',
              { tick: tickNumStr },
              isFa ? `تیک ${tickNumStr}` : `Tick ${tickNumStr}`
            )
          : '';
        let focusDisplay = '';
        if (act.args.focusPlayerId) {
          const rawFocus = String(act.args.focusPlayerId).trim();
          const strippedFocus = rawFocus.replace(/^steam:/i, '');
          const matchSteam = String(m?.steamId || '').replace(/^steam:/i, '');
          if (matchSteam && matchSteam === strippedFocus && m?.steamPlayerName) {
            focusDisplay = cleanUntrustedText(m.steamPlayerName, 32);
          } else {
            focusDisplay = cleanUntrustedText(strippedFocus || rawFocus, 32);
          }
        }
        const focusLbl = focusDisplay
          ? `${trChat(locale, 'chat.actionFocusPlayer', null, isFa ? 'تمرکز روی بازیکن' : 'Focus player')}: ${focusDisplay}`
          : '';
        const btnLbl = trChat(locale, 'chat.actionReplayBtn', null, isFa ? 'باز کردن رادار ۲بعدی' : 'Open 2D Radar');
        const metaParts = [matchLabel, roundLbl, secLbl, tickLbl, focusLbl].filter(Boolean);
        const isDisabled = !validation.ok;
        const noticeHtml = isDisabled && validation.reason
          ? `<p class="coach-action-card__notice" role="status">${esc(validation.reason)}</p>`
          : '';

        return `
          <article class="coach-action-card coach-action-card--replay${isDisabled ? ' is-unavailable' : ''}" data-coach-action-card="${safeActId}" data-tool-name="open_radar_replay" data-coach-action-type="${esc(actionType)}" data-coach-action-valid="${isDisabled ? '0' : '1'}">
            <div class="coach-action-card__head">
              <strong class="coach-action-card__title">${esc(title)}</strong>
              <p class="coach-action-card__meta num">${metaParts.map((p) => `<span>${esc(p)}</span>`).join('<span aria-hidden="true"> · </span>')}</p>
            </div>
            ${noticeHtml}
            <div class="coach-action-card__foot">
              <button
                type="button"
                class="btn btn--primary btn--sm"
                data-coach-nav-action-id="${safeActId}"
                data-tool-name="open_radar_replay"
                data-coach-action-type="${esc(actionType)}"
                ${isDisabled ? 'disabled aria-disabled="true"' : ''}
              >${esc(btnLbl)}</button>
            </div>
          </article>`;
      }

      if (act.toolName === 'highlight_mistake_evidence') {
        const m = validation.match || findMatchRecordById(act.args.matchId, matchList);
        const matchLabel = formatMatchShortSummary(m, act.args.matchId, locale);
        const title = trChat(locale, 'chat.actionMistakeTitle', null, isFa ? 'شواهد اشتباه راند' : 'Mistake Evidence');
        const mistakeName = formatMistakeLabel(act.args.mistakeCode, locale);
        const roundLbl = trChat(
          locale,
          'chat.actionRoundLabel',
          { round: isFa ? fmtDigits(act.args.roundNumber) : String(act.args.roundNumber) },
          isFa ? `راند ${fmtDigits(act.args.roundNumber)}` : `Round ${act.args.roundNumber}`
        );
        const btnLbl = trChat(locale, 'chat.actionMistakeBtn', null, isFa ? 'مشاهدهٔ شواهد اشتباه' : 'Inspect Mistake Evidence');
        const metaParts = [matchLabel, roundLbl].filter(Boolean);
        const isDisabled = !validation.ok;
        const noticeHtml = isDisabled && validation.reason
          ? `<p class="coach-action-card__notice" role="status">${esc(validation.reason)}</p>`
          : '';

        return `
          <article class="coach-action-card coach-action-card--mistake${isDisabled ? ' is-unavailable' : ''}" data-coach-action-card="${safeActId}" data-tool-name="highlight_mistake_evidence" data-coach-action-type="${esc(actionType)}" data-coach-action-valid="${isDisabled ? '0' : '1'}">
            <div class="coach-action-card__head">
              <strong class="coach-action-card__title">${esc(title)} · ${esc(mistakeName)}</strong>
              <p class="coach-action-card__meta num">${metaParts.map((p) => `<span>${esc(p)}</span>`).join('<span aria-hidden="true"> · </span>')}</p>
            </div>
            ${noticeHtml}
            <div class="coach-action-card__foot">
              <button
                type="button"
                class="btn btn--accent-outline btn--sm"
                data-coach-nav-action-id="${safeActId}"
                data-tool-name="highlight_mistake_evidence"
                data-coach-action-type="${esc(actionType)}"
                ${isDisabled ? 'disabled aria-disabled="true"' : ''}
              >${esc(btnLbl)}</button>
            </div>
          </article>`;
      }

      if (act.toolName === 'compare_two_matches') {
        const resA = validation.matchStatusA || resolveCanonicalMatchTarget(act.args.matchIdA, {
          matches: matchList,
          clubMatches: isClubMem ? clubMatches : [],
          publicUser,
          lobbyMember: isClubMem,
          locale,
        });
        const resB = validation.matchStatusB || resolveCanonicalMatchTarget(act.args.matchIdB, {
          matches: matchList,
          clubMatches: isClubMem ? clubMatches : [],
          publicUser,
          lobbyMember: isClubMem,
          locale,
        });
        const matchA = resA.match;
        const matchB = resB.match;
        const labelA = formatMatchShortSummary(matchA, act.args.matchIdA, locale);
        const labelB = formatMatchShortSummary(matchB, act.args.matchIdB, locale);
        const title = trChat(locale, 'chat.actionCompareTitle', null, isFa ? 'مقایسهٔ دو مسابقه' : 'Side-by-Side Match Comparison');
        const rows = buildCompareMatchesRows(matchA, matchB, act.args.focusMetrics, locale);
        const colMetric = trChat(locale, 'chat.actionCompareMetric', null, isFa ? 'شاخص' : 'Metric');
        const colA = trChat(locale, 'chat.actionCompareMatchA', null, isFa ? 'بازی اول' : 'Match A');
        const colB = trChat(locale, 'chat.actionCompareMatchB', null, isFa ? 'بازی دوم' : 'Match B');
        const colDelta = trChat(locale, 'chat.actionCompareDelta', null, isFa ? 'تفاوت' : 'Delta');
        const openALbl = trChat(locale, 'chat.actionCompareOpenA', null, isFa ? 'مشاهدهٔ بازی اول' : 'Open Match A');
        const openBLbl = trChat(locale, 'chat.actionCompareOpenB', null, isFa ? 'مشاهدهٔ بازی دوم' : 'Open Match B');
        const missingNote = !matchA || !matchB
          ? `<p class="coach-action-card__notice" role="status">${esc(!validation.ok && validation.reason ? validation.reason : trChat(locale, 'chat.actionCompareNoData', null, isFa ? 'جزئیات آماری این مسابقه هنوز در حافظه لود نشده است.' : 'Detailed stats for this match are not loaded yet.'))}</p>`
          : '';

        return `
          <article class="coach-action-card coach-action-card--compare${!validation.ok ? ' is-unavailable' : ''}" data-coach-action-card="${safeActId}" data-tool-name="compare_two_matches" data-coach-action-type="${esc(actionType)}" data-coach-action-valid="${validation.ok ? '1' : '0'}">
            <div class="coach-action-card__head">
              <strong class="coach-action-card__title">${esc(title)}</strong>
              <p class="coach-action-card__meta num"><span>${esc(labelA)}</span><span aria-hidden="true"> · </span><span>${esc(labelB)}</span></p>
            </div>
            ${missingNote}
            <div class="coach-action-card__table-wrap">
              <table class="coach-action-card__table">
                <thead>
                  <tr>
                    <th>${esc(colMetric)}</th>
                    <th class="is-num">${esc(colA)}</th>
                    <th class="is-num">${esc(colB)}</th>
                    <th class="is-num">${esc(colDelta)}</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows
                    .map(
                      (r) => `
                        <tr>
                          <td>${esc(r.label)}</td>
                          <td class="is-num dir-ltr">${esc(r.valAText)}</td>
                          <td class="is-num dir-ltr">${esc(r.valBText)}</td>
                          <td class="is-num dir-ltr ${esc(r.deltaClass)}">${esc(r.deltaText)}</td>
                        </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
            <div class="coach-action-card__foot">
              <button
                type="button"
                class="btn btn--outline btn--sm"
                data-coach-compare-open="${esc(resA.canonicalMatchId || act.args.matchIdA)}"
                ${!resA.ok ? 'disabled aria-disabled="true"' : ''}
              >${esc(openALbl)}</button>
              <button
                type="button"
                class="btn btn--outline btn--sm"
                data-coach-compare-open="${esc(resB.canonicalMatchId || act.args.matchIdB)}"
                ${!resB.ok ? 'disabled aria-disabled="true"' : ''}
              >${esc(openBLbl)}</button>
            </div>
          </article>`;
      }

      return '';
    })
    .filter(Boolean)
    .join('');

  if (!cardsHtml) return '';
  const deckCls = variant === 'page' ? 'coach-action-cards coach-action-cards--page' : 'coach-action-cards coach-action-cards--chat';
  return `<div class="${deckCls}" data-coach-action-cards>${cardsHtml}</div>`;
}

export function executeCoachNavAction(
  action,
  {
    router = null,
    closeChatPanel = false,
    matches = null,
    clubMatches = null,
    publicUser = undefined,
    lobbyMember = undefined,
    returnTab = '',
    locale = getLocale(),
  } = {}
) {
  const validation = validateCoachActionCard(action, {
    matches,
    clubMatches,
    publicUser,
    lobbyMember,
    locale,
  });
  if (!validation.ok || !validation.targetUrl) {
    toast(
      validation.reason ||
        trChat(locale, 'chat.actionMatchMissing', null, locale === 'fa' ? 'این مسابقه در لیست بارگذاری‌شده پیدا نشد.' : 'Match record could not be found in the loaded workspace.'),
      'warn'
    );
    return false;
  }
  let url = validation.targetUrl;
  if (validation.toolName === 'open_radar_replay' && returnTab === 'mistakes') {
    const sep = url.includes('?') ? '&' : '?';
    url = `${url}${sep}returnTab=mistakes`;
  }
  if (closeChatPanel) {
    setChatState({ open: false });
  }
  const activeRouter = router || (typeof window !== 'undefined' ? window.CS2Router : null);
  if (activeRouter && typeof activeRouter.navigate === 'function') {
    void activeRouter.navigate(url);
    return true;
  }
  if (typeof window !== 'undefined' && window.location) {
    window.location.assign(url);
    return true;
  }
  toast(trChat(locale, 'chat.actionMatchMissing', null, 'Match record could not be opened.'), 'warn');
  return false;
}

export function openCompareMatchById(
  rawMatchId,
  {
    router = null,
    closeChatPanel = false,
    matches = null,
    clubMatches = null,
    publicUser = undefined,
    lobbyMember = undefined,
    locale = getLocale(),
  } = {}
) {
  const isPub = publicUser !== undefined ? Boolean(publicUser) : isPublicUserSession();
  const isClubMem = !isPub && (lobbyMember !== undefined ? Boolean(lobbyMember) : isLobbyMemberSession());
  const target = resolveCanonicalMatchTarget(rawMatchId, {
    matches,
    clubMatches,
    publicUser: isPub,
    lobbyMember: isClubMem,
    locale,
  });
  if (!target.ok || !target.canonicalMatchId) {
    toast(
      target.reason ||
        trChat(locale, 'chat.actionMatchMissing', null, locale === 'fa' ? 'این مسابقه در لیست بارگذاری‌شده پیدا نشد.' : 'Match record could not be found in the loaded workspace.'),
      'warn'
    );
    return false;
  }
  const url = `/matches/${encodeURIComponent(target.canonicalMatchId)}?tab=overview`;
  if (!isValidCoachSpaRoute(url, { publicUser: isPub, lobbyMember: isClubMem })) {
    toast(
      trChat(locale, 'chat.actionInvalidTarget', null, locale === 'fa' ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.' : 'This coach action payload or target route is invalid and was blocked.'),
      'warn'
    );
    return false;
  }
  if (closeChatPanel) {
    setChatState({ open: false });
  }
  const activeRouter = router || (typeof window !== 'undefined' ? window.CS2Router : null);
  if (activeRouter && typeof activeRouter.navigate === 'function') {
    void activeRouter.navigate(url);
    return true;
  }
  if (typeof window !== 'undefined' && window.location) {
    window.location.assign(url);
    return true;
  }
  return false;
}

/* ============================================================================
 * Phase 5 Action 5.2.2 — Human-in-the-Loop Proposal Cards & Explicit Executors
 * Zero DB / Drive / Sheets writes EVER occur before explicit user click.
 * ============================================================================ */

const GOAL_PROPOSAL_META = Object.freeze({
  adr: { en: 'ADR', fa: 'میانگین دمیج (ADR)', unit: '', decimals: 1 },
  kd: { en: 'K/D Ratio', fa: 'نسبت K/D', unit: '', decimals: 2 },
  kd_ratio: { en: 'K/D Ratio', fa: 'نسبت K/D', unit: '', decimals: 2 },
  hs_pct: { en: 'Headshot %', fa: 'درصد هدشات (HS%)', unit: '%', decimals: 1 },
  kast_pct: { en: 'KAST %', fa: 'درصد KAST', unit: '%', decimals: 1 },
  opening_win_pct: { en: 'Opening Duel %', fa: 'برد دوئل اول', unit: '%', decimals: 1 },
  opening_duel_win_pct: { en: 'Opening Duel %', fa: 'برد دوئل اول', unit: '%', decimals: 1 },
  untraded_death_pct: { en: 'Untraded Death %', fa: 'مرگ بی‌تلافی', unit: '%', decimals: 1 },
  early_death_pct: { en: 'Early Death (<20s) %', fa: 'مرگ زودهنگام (<20s)', unit: '%', decimals: 1 },
  utility_damage_per_round: { en: 'Utility DMG / Round', fa: 'دمیج یوتیلیتی هر راند', unit: '', decimals: 1 },
  friendly_blind_pct: { en: 'Friendly Flash %', fa: 'فلش روی هم‌تیمی', unit: '%', decimals: 1 },
  unused_utility_per_death: { en: 'Unused Utility / Death', fa: 'یوتیلیتی مانده هنگام مرگ', unit: '', decimals: 2 },
  clutch_win_pct: { en: 'Clutch Win %', fa: 'برد کلاچ', unit: '%', decimals: 1 },
  ef_per_game: { en: 'Enemies Flashed / Match', fa: 'انمی فلش در بازی (EF)', unit: '', decimals: 1 },
  match_rating: { en: 'Match Rating', fa: 'ریتینگ مچ', unit: '', decimals: 2 },
  aim_rating: { en: 'Aim Rating', fa: 'امتیاز ایم', unit: '', decimals: 1 },
  time_to_damage_ms: { en: 'Time to Damage (TTD)', fa: 'زمان تا دمیج (TTD)', unit: ' ms', decimals: 0 },
  counter_strafe_pct: { en: 'Counter-Strafe %', fa: 'دقت توقف (Counter-Strafe)', unit: '%', decimals: 1 },
  crosshair_placement_deg: { en: 'Crosshair Angle', fa: 'زاویه کراس‌هیر', unit: '°', decimals: 1 },
  custom: { en: 'Custom Goal', fa: 'هدف سفارشی', unit: '', decimals: 1 },
});

const TODO_CATEGORY_LABELS = Object.freeze({
  aim: { en: 'Aim', fa: 'ایم' },
  utility: { en: 'Utility', fa: 'یوتیلیتی' },
  positioning: { en: 'Positioning', fa: 'جایگیری' },
  movement: { en: 'Movement', fa: 'حرکت' },
  communication: { en: 'Comms', fa: 'ارتباط' },
  decision: { en: 'Decision', fa: 'تصمیم‌گیری' },
  economy: { en: 'Economy', fa: 'اکونومی' },
  retake: { en: 'Retake', fa: 'ریتیک' },
  clutch: { en: 'Clutch', fa: 'کلاچ' },
  review: { en: 'VOD Review', fa: 'بازبینی دمو' },
  discipline: { en: 'Discipline', fa: 'انضباط تاکتیکی' },
  objective: { en: 'Objective', fa: 'هدف راند (C4)' },
  timing: { en: 'Timing', fa: 'تایمینگ' },
  warmup: { en: 'Warmup', fa: 'گرم‌کردن' },
  vod_review: { en: 'VOD Review', fa: 'بازبینی دمو' },
});

const TODO_PRIORITY_LABELS = Object.freeze({
  high: { en: 'High', fa: 'بالا' },
  med: { en: 'Medium', fa: 'متوسط' },
  medium: { en: 'Medium', fa: 'متوسط' },
  low: { en: 'Low', fa: 'کم' },
});

function formatProposalGoalTarget(metricKey, targetValue, locale = getLocale()) {
  if (metricKey === 'custom') return '—';
  const [minVal, maxVal] = GOAL_METRIC_BOUNDS[metricKey] || [-100, 10000];
  const numVal = optNum(targetValue, minVal, maxVal);
  if (numVal === null) return '—';
  const spec = GOAL_PROPOSAL_META[metricKey] || { unit: '', decimals: 1 };
  const formatted = fmtNum(numVal, spec.decimals);
  return `${locale === 'fa' ? fmtDigits(formatted) : formatted}${spec.unit}`;
}

export function getProposalGoalMetricLabel(metricKey, locale = getLocale()) {
  const key = String(metricKey || 'custom').trim().toLowerCase();
  const spec = GOAL_PROPOSAL_META[key] || GOAL_PROPOSAL_META.custom;
  const fallback = locale === 'fa' ? spec.fa : spec.en;
  return trChat(locale, `goal.metric_${key}`, null, fallback);
}

function attachCoachStratItemMeta(target, src, { isPlayerLike = false } = {}) {
  if (!target || !src || typeof src !== 'object') return target;
  const rawSide = typeof src.side === 'string' ? src.side.trim().toUpperCase() : '';
  if (!target.side && (rawSide === 'CT' || rawSide === 'T')) target.side = rawSide;
  const wantActorMeta = isPlayerLike || target.type === 'player' || target.type === 'token' || target.type === 'arrow';
  if (wantActorMeta || typeof src.actor_id === 'string' || typeof src.display_name === 'string') {
    if (!target.actor_id && typeof src.actor_id === 'string' && src.actor_id.trim()) {
      target.actor_id = cleanUntrustedText(src.actor_id, 64);
    }
    if (!target.actor_label && typeof src.actor_label === 'string' && src.actor_label.trim()) {
      target.actor_label = cleanUntrustedText(src.actor_label, 24);
    }
    if (!target.display_name && typeof src.display_name === 'string' && src.display_name.trim()) {
      target.display_name = cleanUntrustedText(src.display_name, 32);
    }
    if (!target.player_label && typeof src.player_label === 'string' && src.player_label.trim()) {
      target.player_label = cleanUntrustedText(src.player_label, 24);
    }
  }
  const roleTag = typeof src.role_tag === 'string' ? src.role_tag.trim().toLowerCase() : '';
  if (!target.role_tag && ALLOWED_STRAT_ROLE_TAGS.has(roleTag)) {
    target.role_tag = roleTag;
  }
  if (target.locked === undefined && typeof src.locked === 'boolean') {
    target.locked = src.locked;
  }
  const patchSource = typeof src.patch_source === 'string' ? src.patch_source.trim().toLowerCase() : '';
  if (!target.patch_source && ALLOWED_PATCH_SOURCES.has(patchSource)) {
    target.patch_source = patchSource;
  }
  const lvl = typeof src.level === 'string' ? src.level.trim().toLowerCase() : '';
  if (!target.level && (lvl === 'upper' || lvl === 'lower')) {
    target.level = lvl;
  }
  const rawYaw = src.yaw_deg !== undefined && src.yaw_deg !== null ? src.yaw_deg : src.angle_deg;
  if (target.yaw_deg === undefined && rawYaw !== undefined && rawYaw !== null && Number.isFinite(Number(rawYaw))) {
    target.yaw_deg = Math.max(-360, Math.min(360, Math.round(Number(rawYaw) * 10) / 10));
  }
  if (target.is_bomb_carrier === undefined && typeof src.is_bomb_carrier === 'boolean') {
    target.is_bomb_carrier = src.is_bomb_carrier;
  }
  const bombState = typeof src.state === 'string' ? src.state.trim().toLowerCase() : '';
  if (!target.state && (bombState === 'dropped' || bombState === 'planted' || bombState === 'carried')) {
    target.state = bombState;
  }
  if (target.step_order === undefined && Number.isInteger(src.step_order) && src.step_order >= 1 && src.step_order <= 10) {
    target.step_order = src.step_order;
  }
  const distM = optNum(src.distance_m, 0, 200);
  if (target.distance_m === undefined && distM !== null) target.distance_m = Math.round(distM * 10) / 10;
  const walkM = optNum(src.walkable_path_m, 0, 300);
  if (target.walkable_path_m === undefined && walkM !== null) target.walkable_path_m = Math.round(walkM * 10) / 10;
  const travelS = optNum(src.travel_sec, 0, 60);
  if (target.travel_sec === undefined && travelS !== null) target.travel_sec = Math.round(travelS * 100) / 100;
  return target;
}

function normalizeStratElementsList(rawElements, maxItems = 40) {
  if (!Array.isArray(rawElements)) return [];
  const elements = [];
  for (let i = 0; i < rawElements.length && elements.length < maxItems; i += 1) {
    const el = rawElements[i];
    if (!el || typeof el !== 'object' || Array.isArray(el)) continue;
    const type = String(el.type || el.kind || '').trim().toLowerCase();
    if (!ALLOWED_STRAT_EL_TYPES.has(type)) continue;
    const x = optNum(el.x, 0, 1024);
    const y = optNum(el.y, 0, 1024);
    if (x === null || y === null) continue;
    const cleanEl = { type, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    if (type === 'arrow') {
      const x2 = optNum(el.x2, 0, 1024);
      const y2 = optNum(el.y2, 0, 1024);
      if (x2 === null || y2 === null || Math.hypot(x2 - x, y2 - y) < 6) continue;
      cleanEl.x2 = Math.round(x2 * 10) / 10;
      cleanEl.y2 = Math.round(y2 * 10) / 10;
    }
    const lbl = cleanUntrustedText(el.label || '', 40);
    if (lbl) cleanEl.label = lbl;
    attachCoachStratItemMeta(cleanEl, el, { isPlayerLike: type === 'player' || type === 'token' });
    elements.push(cleanEl);
  }
  return elements;
}

const STRAT_STEP_GLYPHS = Object.freeze(['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩']);
const PHASE_DEFAULT_SEC = Object.freeze({ phase_1: 0, phase_2: 3, phase_3: 6 });

function formatStratStepGlyph(stepOrder) {
  const n = Math.round(Number(stepOrder));
  if (Number.isInteger(n) && n >= 1 && n <= 10) return STRAT_STEP_GLYPHS[n - 1];
  return String(Math.max(1, Number.isFinite(n) ? n : 1));
}

function normalizeStratStepKind(rawItem) {
  if (!rawItem || typeof rawItem !== 'object') return 'other';
  const kind = String(rawItem.kind || rawItem.type || '').trim().toLowerCase();
  const grenade = String(rawItem.grenade || '').trim().toLowerCase();
  if (['smoke', 'flash', 'molotov', 'he', 'decoy'].includes(grenade)) return grenade;
  if (['smoke', 'flash', 'molotov', 'he', 'decoy'].includes(kind)) return kind;
  if (kind === 'arrow' || kind === 'move_player') return 'move';
  if (kind === 'sightline_cone' || kind === 'hold_angle') return 'angle';
  if (kind === 'timing_marker' || kind === 'place_marker') return 'marker';
  if (kind === 'bomb') return 'bomb';
  if (kind === 'throw_utility' || kind === 'utility_vector') return 'smoke';
  return 'other';
}

function getStratStepKindLabel(kind, locale) {
  const isFa = locale === 'fa';
  const map = {
    move: ['chat.propStratStepMove', isFa ? 'حرکت' : 'Move'],
    smoke: ['chat.propStratStepSmoke', isFa ? 'اسموک' : 'Smoke'],
    flash: ['chat.propStratStepFlash', isFa ? 'فلش' : 'Flash'],
    molotov: ['chat.propStratStepMolotov', isFa ? 'مولوتف' : 'Molotov'],
    he: ['chat.propStratStepHe', isFa ? 'نارنجک HE' : 'HE Grenade'],
    decoy: ['chat.propStratStepDecoy', isFa ? 'دیکوی' : 'Decoy'],
    angle: ['chat.propStratStepAngle', isFa ? 'زاویه' : 'Angle'],
    marker: ['chat.propStratStepMarker', isFa ? 'نشانه' : 'Marker'],
    bomb: ['chat.propStratStepBomb', isFa ? 'بمب' : 'Bomb'],
    other: ['chat.propStratStepOther', isFa ? 'اقدام' : 'Action'],
  };
  const entry = map[kind] || map.other;
  return trChat(locale, entry[0], null, entry[1]);
}

function formatStratStepOffsetLabel(offsetSec) {
  if (offsetSec === null || offsetSec === undefined || !Number.isFinite(Number(offsetSec))) return '';
  const sec = Math.max(0, Math.min(180, Math.round(Number(offsetSec))));
  return sec === 0 ? '0s' : `+${sec}s`;
}

function resolveStepOffsetSec(item) {
  if (!item || typeof item !== 'object') return null;
  if (item.offset_sec !== undefined && item.offset_sec !== null && Number.isFinite(Number(item.offset_sec))) {
    return Math.max(0, Math.min(180, Math.round(Number(item.offset_sec))));
  }
  if (item.offsetSec !== undefined && item.offsetSec !== null && Number.isFinite(Number(item.offsetSec))) {
    return Math.max(0, Math.min(180, Math.round(Number(item.offsetSec))));
  }
  const ph = String(item.phase || '').trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(PHASE_DEFAULT_SEC, ph)) return PHASE_DEFAULT_SEC[ph];
  return null;
}

function derivePreviewElementsFromCompiledLayer(list, maxItems = 40) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (let i = 0; i < list.length && out.length < maxItems; i += 1) {
    const el = list[i];
    if (!el || typeof el !== 'object' || Array.isArray(el)) continue;
    const kind = String(el.kind || el.type || '').trim().toLowerCase();
    const lbl = cleanUntrustedText(el.label || el.callout_anchor || '', 40);
    if (kind === 'arrow' && Array.isArray(el.points) && el.points.length >= 2) {
      const p0 = el.points[0];
      const pN = el.points[el.points.length - 1];
      const x = optNum(p0?.x, 0, 1024);
      const y = optNum(p0?.y, 0, 1024);
      const x2 = optNum(pN?.x, 0, 1024);
      const y2 = optNum(pN?.y, 0, 1024);
      if (x !== null && y !== null && x2 !== null && y2 !== null && Math.hypot(x2 - x, y2 - y) >= 6) {
        const arrOut = attachCoachStratItemMeta(
          { type: 'arrow', x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, x2: Math.round(x2 * 10) / 10, y2: Math.round(y2 * 10) / 10, ...(lbl ? { label: lbl } : {}) },
          el
        );
        out.push(arrOut);
      }
      continue;
    }
    if (kind === 'utility_vector') {
      const grenade = ['smoke', 'flash', 'molotov', 'he', 'decoy'].includes(String(el.grenade || '').toLowerCase()) ? String(el.grenade).toLowerCase() : 'smoke';
      const ox = optNum(el.origin?.x, 0, 1024);
      const oy = optNum(el.origin?.y, 0, 1024);
      const lx = optNum(el.landing?.x, 0, 1024);
      const ly = optNum(el.landing?.y, 0, 1024);
      if (lx !== null && ly !== null) {
        if (ox !== null && oy !== null && Math.hypot(lx - ox, ly - oy) >= 6) {
          out.push(
            attachCoachStratItemMeta(
              { type: 'arrow', x: Math.round(ox * 10) / 10, y: Math.round(oy * 10) / 10, x2: Math.round(lx * 10) / 10, y2: Math.round(ly * 10) / 10, ...(lbl ? { label: lbl } : {}) },
              el
            )
          );
        }
        out.push(
          attachCoachStratItemMeta(
            { type: grenade, x: Math.round(lx * 10) / 10, y: Math.round(ly * 10) / 10, ...(lbl ? { label: lbl } : {}) },
            el
          )
        );
      }
      continue;
    }
    if (kind === 'sightline_cone') {
      const ox = optNum(el.origin?.x ?? el.x, 0, 1024);
      const oy = optNum(el.origin?.y ?? el.y, 0, 1024);
      if (ox !== null && oy !== null) {
        out.push(
          attachCoachStratItemMeta(
            { type: 'token', x: Math.round(ox * 10) / 10, y: Math.round(oy * 10) / 10, ...(lbl ? { label: lbl } : {}) },
            el,
            { isPlayerLike: true }
          )
        );
      }
      continue;
    }
    if (kind === 'timing_marker') {
      const mx = optNum(el.x, 0, 1024);
      const my = optNum(el.y, 0, 1024);
      if (mx !== null && my !== null) {
        out.push(
          attachCoachStratItemMeta(
            { type: 'token', x: Math.round(mx * 10) / 10, y: Math.round(my * 10) / 10, ...(lbl ? { label: lbl } : {}) },
            el,
            { isPlayerLike: true }
          )
        );
      }
      continue;
    }
    if (kind === 'token' || kind === 'player' || ALLOWED_STRAT_EL_TYPES.has(kind)) {
      const px = optNum(el.x, 0, 1024);
      const py = optNum(el.y, 0, 1024);
      if (px !== null && py !== null) {
        const outType = kind === 'token' ? 'player' : kind;
        const itemOut = attachCoachStratItemMeta(
          {
            type: outType,
            x: Math.round(px * 10) / 10,
            y: Math.round(py * 10) / 10,
            ...(lbl ? { label: lbl } : {}),
          },
          el,
          { isPlayerLike: outType === 'player' }
        );
        out.push(itemOut);
      }
    }
  }
  return out.slice(0, maxItems);
}

function extractStratStepsList(rawCompiledLayers, rawActions, rawElements, rawCoachingSteps = null) {
  const candidates = [];
  if (Array.isArray(rawCoachingSteps) && rawCoachingSteps.length) {
    for (const item of rawCoachingSteps) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      candidates.push(item);
    }
  }
  if (!candidates.length && rawCompiledLayers && typeof rawCompiledLayers === 'object' && !Array.isArray(rawCompiledLayers)) {
    for (const layerKey of ['suggested', 'utility', 'sightlines', 'timing']) {
      const list = Array.isArray(rawCompiledLayers[layerKey]) ? rawCompiledLayers[layerKey] : [];
      for (const item of list) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const hasReason = typeof item.reason === 'string' && item.reason.trim().length > 0;
        const hasStep = Number.isInteger(item.step_order) && item.step_order >= 1 && item.step_order <= 10;
        if (!hasReason && !hasStep) continue;
        candidates.push(item);
      }
    }
  }
  if (!candidates.length && Array.isArray(rawActions)) {
    for (const item of rawActions) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      candidates.push(item);
    }
  }
  if (!candidates.length && Array.isArray(rawElements)) {
    for (const item of rawElements) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const hasReason = typeof item.reason === 'string' && item.reason.trim().length > 0;
      const hasStep = Number.isInteger(item.step_order) && item.step_order >= 1 && item.step_order <= 10;
      if (hasReason || hasStep) candidates.push(item);
    }
  }
  const steps = [];
  const seenKeys = new Set();
  for (let i = 0; i < candidates.length && steps.length < 10; i += 1) {
    const item = candidates[i];
    const rawStep = Number(item.step_order);
    const stepOrder = Number.isInteger(rawStep) && rawStep >= 1 && rawStep <= 10 ? rawStep : i + 1;
    const kind = normalizeStratStepKind(item);
    const offsetSec = resolveStepOffsetSec(item);
    const callout = cleanUntrustedText(item.callout_anchor || item.toCallout || item.callout || item.target || item.at || '', 48);
    const reason = cleanUntrustedText(item.reason || item.label || '', 160);
    if (!reason && !callout) continue;
    const dedupeKey = `${stepOrder}:${kind}:${reason}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    const actorId = typeof item.actor_id === 'string' ? cleanUntrustedText(item.actor_id, 64) : '';
    const actorLabel = typeof item.actor_label === 'string' ? cleanUntrustedText(item.actor_label, 24) : '';
    const displayName = typeof item.display_name === 'string' ? cleanUntrustedText(item.display_name, 32) : '';
    const rawSide = typeof item.side === 'string' ? item.side.trim().toUpperCase() : '';
    const stepSide = rawSide === 'CT' || rawSide === 'T' ? rawSide : '';
    const distM = optNum(item.distance_m, 0, 200);
    const walkM = optNum(item.walkable_path_m, 0, 300);
    const travelS = optNum(item.travel_sec, 0, 60);
    steps.push({
      stepOrder,
      kind,
      offsetSec,
      callout,
      reason,
      ...(actorId ? { actor_id: actorId } : {}),
      ...(actorLabel ? { actor_label: actorLabel } : {}),
      ...(displayName ? { display_name: displayName } : {}),
      ...(stepSide ? { side: stepSide } : {}),
      ...(distM !== null ? { distance_m: Math.round(distM * 10) / 10 } : {}),
      ...(walkM !== null ? { walkable_path_m: Math.round(walkM * 10) / 10 } : {}),
      ...(travelS !== null ? { travel_sec: Math.round(travelS * 100) / 100 } : {}),
    });
  }
  steps.sort((a, b) => a.stepOrder - b.stepOrder);
  return steps.slice(0, 10);
}
/**
 * Defensive client-side validation & normalization for Human-in-the-Loop proposal tools:
 *   - draw_strat_diagram (open_strat_board_draft)
 *   - propose_goal (set_next_goal)
 *   - propose_practice_todos (create_practice_todo)
 * Never executes any write. Strictly forces personal_drive for public_user / non-members.
 */
export function normalizeCoachProposalAction(
  raw,
  index = 0,
  { publicUser = false, lobbyMember = false } = {}
) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const toolName = resolveCoachActionToolName(raw.toolName || raw.name || raw.actionType || raw.type || '');
  if (!PROPOSAL_ACTION_SET.has(toolName)) return null;

  const isPublic = Boolean(publicUser);
  const canUseClub = !isPublic && Boolean(lobbyMember);
  const rawScope = String(raw.scope || 'personal').trim().toLowerCase();
  const scope = canUseClub && rawScope === 'group' ? 'group' : 'personal';
  if (isPublic && (rawScope === 'group' || raw.storageTarget === 'club_lobby' || raw.clubAccessAllowed === true)) {
    return null;
  }

  const rawArgs = raw.args && typeof raw.args === 'object' && !Array.isArray(raw.args) ? raw.args : {};
  const id = safeId(raw.id) || `coach_prop_${index + 1}`;
  const actionType = resolveCanonicalCoachActionType(toolName);

  if (toolName === 'draw_strat_diagram') {
    const mapSlug = normalizeMapSlug(rawArgs.mapSlug || rawArgs.slug || rawArgs.map || '', { fallback: '' });
    if (!mapSlug) return null;
    const side = String(rawArgs.side || '').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
    const title = cleanUntrustedText(rawArgs.title || '', 80);
    if (!title) return null;
    const rawCompiledDoc = raw.compiledBoardDoc && typeof raw.compiledBoardDoc === 'object' && !Array.isArray(raw.compiledBoardDoc) && !hasForbiddenStratKey(raw.compiledBoardDoc)
      ? raw.compiledBoardDoc
      : null;
    const rawCompiledLayers = rawCompiledDoc?.layers && typeof rawCompiledDoc.layers === 'object' && !Array.isArray(rawCompiledDoc.layers)
      ? rawCompiledDoc.layers
      : null;
    const notes = cleanUntrustedText(rawArgs.notes || rawCompiledDoc?.notes || '', 600);
    // Action 8.1.11: Server compiledBoardDoc.layers is ALWAYS the single Source of Truth.
    // Raw args (elements / beforeElements) must NEVER override or drop grounded server tokens.
    let elements = rawCompiledLayers
      ? [
          ...derivePreviewElementsFromCompiledLayer(rawCompiledLayers.suggested, 20),
          ...derivePreviewElementsFromCompiledLayer(rawCompiledLayers.utility, 12),
          ...derivePreviewElementsFromCompiledLayer(rawCompiledLayers.sightlines, 8),
          ...derivePreviewElementsFromCompiledLayer(rawCompiledLayers.timing, 8),
        ].slice(0, 40)
      : normalizeStratElementsList(rawArgs.elements, 40);
    if (!elements.length && rawCompiledLayers) {
      elements = normalizeStratElementsList(rawArgs.elements, 40);
    }
    if (!elements.length && !(Array.isArray(rawCompiledLayers?.actual) && rawCompiledLayers.actual.length > 0)) {
      return null;
    }

    const beforeElements = rawCompiledLayers
      ? derivePreviewElementsFromCompiledLayer(rawCompiledLayers.actual, 30)
      : normalizeStratElementsList(rawArgs.beforeElements || rawArgs.actualElements, 30);
    const rawSummary = raw.coaching_summary || rawCompiledDoc?.coaching_summary || null;
    const coachingSummary = rawSummary ? sanitizeCoachingSummaryV2(rawSummary) : null;
    const rawGrounding = raw.grounding_report || rawCompiledDoc?.grounding_report || null;
    const groundingReport = rawGrounding ? sanitizeGroundingReportV2(rawGrounding) : null;
    const groundingNotice = cleanUntrustedText(raw.groundingNotice || '', 220);
    const stratSteps = extractStratStepsList(
      rawCompiledLayers,
      rawArgs.actions,
      rawArgs.elements,
      rawSummary?.steps || rawCompiledDoc?.coaching_summary?.steps || null
    );
    const rawAiPatchStatus = cleanUntrustedText(
      raw.aiPatchStatus || raw.ai_patch_status || rawCompiledDoc?.ai_patch_status || '',
      24
    ).toLowerCase();
    const aiPatchStatus = ALLOWED_AI_PATCH_STATUSES.has(rawAiPatchStatus) ? rawAiPatchStatus : '';
    const rawStrategyChoice = cleanUntrustedText(
      raw.strategyChoice || raw.strategy_choice || rawCompiledDoc?.strategy_choice || '',
      48
    ).toLowerCase();
    const strategyChoice = ALLOWED_STRATEGY_CHOICES.has(rawStrategyChoice) ? rawStrategyChoice : '';
    const unavailableReason = cleanUntrustedText(
      raw.unavailableReason || raw.unavailable_reason || rawCompiledDoc?.unavailable_reason || '',
      120
    );
    const unavailableMessage = cleanUntrustedText(
      raw.unavailableMessage || raw.unavailable_message || rawCompiledDoc?.unavailable_message || '',
      240
    );
    let sourceContext = null;
    const rawSourceCtx =
      rawArgs.sourceContext && typeof rawArgs.sourceContext === 'object' && !Array.isArray(rawArgs.sourceContext)
        ? rawArgs.sourceContext
        : rawCompiledDoc?.source_context && typeof rawCompiledDoc.source_context === 'object' && !Array.isArray(rawCompiledDoc.source_context)
          ? rawCompiledDoc.source_context
          : null;
    if (rawSourceCtx) {
      const srcMatchId = rawSourceCtx.matchId ? safeId(rawSourceCtx.matchId) : '';
      const srcRound = optNum(rawSourceCtx.roundNumber, 1, 60);
      const srcTick = optNum(rawSourceCtx.tick, 0, 2000000);
      const srcSec = optNum(rawSourceCtx.sec, 0, 180);
      const srcCallout = cleanUntrustedText(rawSourceCtx.callout || '', 60);
      const srcCritId = rawSourceCtx.criticalMomentId ? safeId(rawSourceCtx.criticalMomentId) : '';
      const srcFocusPid = rawSourceCtx.focusPlayerId ? safeId(rawSourceCtx.focusPlayerId) : '';
      if (srcMatchId || srcRound !== null || srcTick !== null || srcSec !== null || srcCallout || srcCritId || srcFocusPid) {
        sourceContext = {
          ...(srcMatchId ? { matchId: srcMatchId } : {}),
          ...(srcRound !== null ? { roundNumber: Math.round(srcRound) } : {}),
          ...(srcTick !== null ? { tick: Math.round(srcTick) } : {}),
          ...(srcSec !== null ? { sec: Math.round(srcSec * 10) / 10 } : {}),
          ...(srcCallout ? { callout: srcCallout } : {}),
          ...(srcCritId ? { criticalMomentId: srcCritId } : {}),
          ...(srcFocusPid ? { focusPlayerId: srcFocusPid } : {}),
        };
      }
    }

    const wantClub =
      canUseClub &&
      scope === 'group' &&
      raw.storageTarget === 'club_lobby' &&
      raw.allowPublicUser !== true;
    const storageTarget = wantClub ? 'club_lobby' : 'personal_drive';
    const args = {
      mapSlug,
      side,
      title,
      ...(notes ? { notes } : {}),
      elements,
      ...(beforeElements.length ? { beforeElements } : {}),
      ...(sourceContext ? { sourceContext } : {}),
    };
    if (isPublic && STATIC_CLUB_LEAK_RE.test(JSON.stringify({ args, coachingSummary, groundingReport, groundingNotice, stratSteps, compiledBoardDoc: rawCompiledDoc, unavailableReason, unavailableMessage }))) return null;

    return {
      id,
      toolName,
      actionType,
      contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
      kind: 'proposal_preview',
      status: 'proposal',
      requiresConfirmation: true,
      mutating: true,
      previewImmediately: true,
      autoExecuted: false,
      persisted: false,
      scope: wantClub ? 'group' : 'personal',
      storageTarget,
      allowPublicUser: false,
      clubAccessAllowed: wantClub,
      args,
      ...(rawCompiledDoc ? { compiledBoardDoc: rawCompiledDoc } : {}),
      ...(aiPatchStatus ? { aiPatchStatus } : {}),
      ...(strategyChoice ? { strategyChoice } : {}),
      ...(unavailableReason ? { unavailableReason } : {}),
      ...(unavailableMessage ? { unavailableMessage } : {}),
      ...(coachingSummary ? { coaching_summary: coachingSummary } : {}),
      ...(groundingReport ? { grounding_report: groundingReport } : {}),
      ...(groundingNotice ? { groundingNotice } : {}),
      ...(stratSteps.length ? { stratSteps } : {}),
    };
  }

  if (toolName === 'propose_goal') {
    const title = cleanUntrustedText(rawArgs.title || rawArgs.text || '', 160);
    const metricKey = String(rawArgs.metricKey || '').trim().toLowerCase();
    const [minVal, maxVal] = GOAL_METRIC_BOUNDS[metricKey] || [-100, 10000];
    const targetValue = optNum(rawArgs.targetValue, minVal, maxVal);
    const timeframeMatches = optNum(rawArgs.timeframeMatches, 1, 20);
    if (
      title.length < 2 ||
      !ALLOWED_GOAL_METRICS_PROPOSAL_SET.has(metricKey) ||
      targetValue === null ||
      timeframeMatches === null ||
      !ALLOWED_TIMEFRAMES.has(Math.round(timeframeMatches))
    ) {
      return null;
    }
    const args = {
      title,
      metricKey,
      targetValue: Math.round(targetValue * 100) / 100,
      timeframeMatches: Math.round(timeframeMatches),
    };
    if (isPublic && STATIC_CLUB_LEAK_RE.test(JSON.stringify(args))) return null;
    return {
      id,
      toolName,
      actionType,
      contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
      kind: 'proposal',
      status: 'proposal',
      requiresConfirmation: true,
      mutating: true,
      previewImmediately: false,
      autoExecuted: false,
      persisted: false,
      scope,
      allowPublicUser: false,
      args,
    };
  }

  if (toolName === 'propose_practice_todos') {
    const rawItems = Array.isArray(rawArgs.items) ? rawArgs.items : [];
    const items = [];
    for (let i = 0; i < rawItems.length && items.length < 5; i += 1) {
      const it = rawItems[i];
      if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
      const title = cleanUntrustedText(it.title || it.text || '', 140);
      const category = String(it.category || '').trim().toLowerCase();
      const priority = String(it.priority || '').trim().toLowerCase();
      if (title.length < 2 || !ALLOWED_TODO_CATEGORIES.has(category) || !ALLOWED_TODO_PRIORITIES.has(priority)) {
        continue;
      }
      const cleanItem = { title, category, priority };
      if (it.mapSlug) {
        const slug = normalizeMapSlug(it.mapSlug, { fallback: '' });
        if (slug) cleanItem.mapSlug = slug;
      }
      items.push(cleanItem);
    }
    if (!items.length) return null;
    const args = { items };
    if (isPublic && STATIC_CLUB_LEAK_RE.test(JSON.stringify(args))) return null;
    return {
      id,
      toolName,
      actionType,
      contractVersion: COACH_ACTION_CARD_CONTRACT_VERSION,
      kind: 'proposal',
      status: 'proposal',
      requiresConfirmation: true,
      mutating: true,
      previewImmediately: false,
      autoExecuted: false,
      persisted: false,
      scope,
      allowPublicUser: false,
      args,
    };
  }

  return null;
}

export function normalizeCoachProposalActions(
  rawList,
  { publicUser = false, lobbyMember = false } = {}
) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length && out.length < 3; i += 1) {
    const norm = normalizeCoachProposalAction(rawList[i], i, { publicUser, lobbyMember });
    if (!norm) continue;
    const key = `${norm.toolName}:${JSON.stringify(norm.args)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

export function collectCoachProposalActionsFromMessages(
  messages,
  { publicUser = false, lobbyMember = false, maxCards = 6 } = {}
) {
  if (!Array.isArray(messages)) return [];
  const out = [];
  const seen = new Set();
  for (let mIdx = messages.length - 1; mIdx >= 0 && out.length < maxCards; mIdx -= 1) {
    const msg = messages[mIdx];
    if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.proposedActions)) continue;
    const states = msg.actionStates && typeof msg.actionStates === 'object' ? msg.actionStates : {};
    const proposals = normalizeCoachProposalActions(msg.proposedActions, { publicUser, lobbyMember });
    for (const act of proposals) {
      const dedupeKey = `${act.toolName}:${JSON.stringify(act.args)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        ...act,
        __msgIdx: mIdx,
        __uiState: states[act.id] || null,
      });
      if (out.length >= maxCards) break;
    }
  }
  return out;
}

export function renderCoachProposalCardsHtml(
  actions,
  {
    locale = getLocale(),
    publicUser = false,
    lobbyMember = false,
    actionStates = {},
    variant = 'chat',
  } = {}
) {
  const isFa = locale === 'fa';
  const metaById = new Map();
  if (Array.isArray(actions)) {
    for (const rawItem of actions) {
      const idKey = safeId(rawItem?.id);
      if (idKey && !metaById.has(idKey)) {
        metaById.set(idKey, {
          __msgIdx: Number.isInteger(rawItem?.__msgIdx) ? rawItem.__msgIdx : null,
          __uiState: rawItem?.__uiState && typeof rawItem.__uiState === 'object' ? rawItem.__uiState : null,
        });
      }
    }
  }
  const normalized = normalizeCoachProposalActions(actions, { publicUser, lobbyMember });
  if (!normalized.length) return '';

  const stateMap = actionStates && typeof actionStates === 'object' ? actionStates : {};

  const cardsHtml = normalized
    .map((act, idx) => {
      const safeActId = esc(act.id);
      const rawMeta = metaById.get(act.id) || {};
      const rawUi = rawMeta.__uiState || stateMap[act.id] || {};
      const status = String(rawUi.status || 'pending'); // pending | saving | saved | dismissed | error
      const isSaving = status === 'saving';
      const isSaved = status === 'saved';
      const isDismissed = status === 'dismissed';
      const errMsg = cleanUntrustedText(rawUi.error || '', 180);
      const msgIdxAttr = Number.isInteger(rawMeta.__msgIdx) ? ` data-coach-msg-idx="${rawMeta.__msgIdx}"` : '';
      const actionType = act.actionType || resolveCanonicalCoachActionType(act.toolName);

      if (act.toolName === 'draw_strat_diagram') {
        const hasBefore = act.compiledBoardDoc?.layers
          ? (Array.isArray(act.compiledBoardDoc.layers.actual) && act.compiledBoardDoc.layers.actual.length > 0)
          : (Array.isArray(act.args.beforeElements) && act.args.beforeElements.length > 0);
        const reqCompareMode = String(rawUi.compareMode || '').trim().toLowerCase();
        const activeCompareMode = hasBefore
          ? (['overlay', 'before', 'after'].includes(reqCompareMode) ? reqCompareMode : 'overlay')
          : 'after';
        const compiledDoc = act.compiledBoardDoc && typeof act.compiledBoardDoc === 'object' ? act.compiledBoardDoc : null;
        const boardDoc = compiledDoc
          ? { ...compiledDoc, compare_mode: activeCompareMode }
          : convertCoachStratDiagramToBoardDoc(act.args, {
              idPrefix: act.id.slice(0, 12),
              docId: `strat_${act.id}`,
              compareMode: activeCompareMode,
              isCoachDraft: true,
            });
        const clipId = `cs2SbPrev_${String(act.id).replace(/[^a-zA-Z0-9_-]/g, '')}_${idx}`;
        const svgPreview = renderStratBoardSvgMarkup(boardDoc, {
          clipId,
          preview: true,
          compareMode: activeCompareMode,
        });
        const mapLabel = formatMapLabel(act.args.mapSlug);
        const sideCls = act.args.side === 'CT' ? 'is-ct' : 'is-t';
        const itemCount = compiledDoc
          ? (Array.isArray(compiledDoc.layers?.suggested) ? compiledDoc.layers.suggested.length : 0)
            + (Array.isArray(compiledDoc.layers?.utility) ? compiledDoc.layers.utility.length : 0)
            + (Array.isArray(compiledDoc.layers?.sightlines) ? compiledDoc.layers.sightlines.length : 0)
            + (Array.isArray(compiledDoc.layers?.timing) ? compiledDoc.layers.timing.length : 0)
          : boardDoc.items.length;
        const beforeCount = compiledDoc
          ? (Array.isArray(compiledDoc.layers?.actual) ? compiledDoc.layers.actual.length : 0)
          : (Array.isArray(boardDoc.beforeItems) ? boardDoc.beforeItems.length : 0);
        const isClubTarget = !publicUser && lobbyMember && act.storageTarget === 'club_lobby';

        const srcParts = [];
        if (boardDoc.sourceContext?.roundNumber != null) {
          srcParts.push(
            trChat(
              locale,
              'chat.actionRoundLabel',
              { round: isFa ? fmtDigits(boardDoc.sourceContext.roundNumber) : String(boardDoc.sourceContext.roundNumber) },
              isFa ? `راند ${fmtDigits(boardDoc.sourceContext.roundNumber)}` : `Round ${boardDoc.sourceContext.roundNumber}`
            )
          );
        }
        if (boardDoc.sourceContext?.tick != null) {
          srcParts.push(
            trChat(
              locale,
              'chat.actionTickLabel',
              { tick: isFa ? fmtDigits(boardDoc.sourceContext.tick) : String(boardDoc.sourceContext.tick) },
              isFa ? `تیک ${fmtDigits(boardDoc.sourceContext.tick)}` : `Tick ${boardDoc.sourceContext.tick}`
            )
          );
        }
        if (boardDoc.sourceContext?.callout) {
          srcParts.push(boardDoc.sourceContext.callout);
        }
        const sourceMetaText = srcParts.join(' · ');

        const cardTitle = hasBefore
          ? trChat(locale, 'chat.propStratCompareTitle', null, isFa ? 'پیش‌نمایش اصلاح تاکتیک (قبل / بعد)' : 'Live Before / After Strat Preview')
          : trChat(locale, 'chat.propStratTitle', null, isFa ? 'پیش‌نمایش زندهٔ تخته تاکتیک' : 'Live Strat Board Preview');
        const statusBadge = isSaved
          ? trChat(locale, 'chat.propSavedBadge', null, isFa ? 'ذخیره شد' : 'Saved')
          : isDismissed
            ? trChat(locale, 'chat.propDismissedBadge', null, isFa ? 'رد شد' : 'Dismissed')
            : trChat(locale, 'chat.propPendingBadge', null, isFa ? 'در انتظار تأیید' : 'Awaiting Confirmation');
        const statusCls = isSaved ? 'status-label--ok' : isDismissed ? 'status-label--neutral' : 'status-label--warn';
        const saveTargetNote = isClubTarget
          ? trChat(locale, 'chat.propStratTargetClub', null, isFa ? 'مسیر ذخیره: دفترچهٔ مشترک کلاب ۵v۵' : 'Saves to: Shared 5v5 Club Playbook')
          : trChat(locale, 'chat.propStratTargetDrive', null, isFa ? 'مسیر ذخیره: Google Drive شخصی (CS2 Data/strats.json)' : 'Saves to: Personal Google Drive (CS2 Data/strats.json)');
        const saveBtnLbl = isSaved
          ? trChat(locale, 'chat.propStratSavedBtn', null, isFa ? 'ذخیره شد' : 'Saved')
          : isSaving
            ? trChat(locale, 'chat.propSavingBtn', null, isFa ? 'در حال ذخیره...' : 'Saving...')
            : trChat(locale, 'chat.propStratSaveBtn', null, isFa ? 'ذخیره در استراتژی‌ها' : 'Save to Strategies');
        const openBoardLbl = trChat(locale, 'chat.propStratOpenBoardBtn', null, isFa ? 'باز کردن روی تخته و ویرایش' : 'Open on Strat Board');
        const countLbl = hasBefore
          ? trChat(
              locale,
              'chat.propStratBeforeAfterCount',
              {
                before: isFa ? fmtDigits(beforeCount) : String(beforeCount),
                after: isFa ? fmtDigits(itemCount) : String(itemCount),
              },
              isFa ? `قبل: ${fmtDigits(beforeCount)} · بعد: ${fmtDigits(itemCount)}` : `Before: ${beforeCount} · After: ${itemCount}`
            )
          : trChat(
              locale,
              'chat.propStratElementsCount',
              { count: isFa ? fmtDigits(itemCount) : String(itemCount) },
              isFa ? `${fmtDigits(itemCount)} المان` : `${itemCount} elements`
            );

        const compareControlsHtml = hasBefore
          ? `
            <div class="coach-strat-compare" role="group" aria-label="${esc(trChat(locale, 'stratBoard.compareAria', null, isFa ? 'حالت نمایش قبل و بعد' : 'Before and After compare view'))}">
              <button type="button" class="coach-strat-compare__btn${activeCompareMode === 'overlay' ? ' is-active' : ''}" data-coach-strat-view="overlay" data-coach-strat-act="${safeActId}"${msgIdxAttr} aria-pressed="${activeCompareMode === 'overlay' ? 'true' : 'false'}">${esc(trChat(locale, 'stratBoard.compareOverlay', null, isFa ? 'مقایسه هم‌زمان' : 'Overlay'))}</button>
              <button type="button" class="coach-strat-compare__btn is-before${activeCompareMode === 'before' ? ' is-active' : ''}" data-coach-strat-view="before" data-coach-strat-act="${safeActId}"${msgIdxAttr} aria-pressed="${activeCompareMode === 'before' ? 'true' : 'false'}">${esc(trChat(locale, 'chat.propStratViewBefore', null, isFa ? 'قبل (واقعی)' : 'Before'))}</button>
              <button type="button" class="coach-strat-compare__btn is-after${activeCompareMode === 'after' ? ' is-active' : ''}" data-coach-strat-view="after" data-coach-strat-act="${safeActId}"${msgIdxAttr} aria-pressed="${activeCompareMode === 'after' ? 'true' : 'false'}">${esc(trChat(locale, 'chat.propStratViewAfter', null, isFa ? 'بعد (اصلاحی)' : 'After'))}</button>
            </div>`
          : '';

        const compareLegendHtml = hasBefore
          ? `
            <p class="coach-strat-legend num">
              <span class="sb-legend-item is-before"><i aria-hidden="true"></i>${esc(trChat(locale, 'chat.propStratLegendBefore', null, isFa ? 'خط‌چین صورتی: وضعیت واقعی دمو' : 'Dashed rose: Actual demo setup'))}</span>
              <span aria-hidden="true">·</span>
              <span class="sb-legend-item is-after"><i aria-hidden="true"></i>${esc(trChat(locale, 'chat.propStratLegendAfter', null, isFa ? 'خط پر: پیشنهاد اصلاحی مربی' : 'Solid line: Coach suggestion'))}</span>
            </p>`
          : '';

        const cs = act.coaching_summary && typeof act.coaching_summary === 'object' ? act.coaching_summary : null;
        const badgeParts = [];
        if (cs?.grounding_mode === 'demo_snapshot') {
          badgeParts.push(`<span class="coach-strat-badge is-demo" data-strat-badge="demo_snapshot">${esc(trChat(locale, 'chat.propStratGroundedDemo', null, isFa ? 'بر مبنای صحنهٔ واقعی دمو' : 'Based on actual demo snapshot'))}</span>`);
        } else if (cs?.grounding_mode === 'callout_anchored') {
          badgeParts.push(`<span class="coach-strat-badge is-callout" data-strat-badge="callout_anchored">${esc(trChat(locale, 'chat.propStratGroundedCallout', null, isFa ? 'بر مبنای کال‌اوت نقشه' : 'Anchored to map callouts'))}</span>`);
        } else if (cs?.grounding_mode === 'schematic') {
          badgeParts.push(`<span class="coach-strat-badge is-schematic" data-strat-badge="schematic">${esc(trChat(locale, 'chat.propStratGroundedSchematic', null, isFa ? 'طرح شماتیک کلی' : 'General schematic plan'))}</span>`);
        }
        if (cs?.inventory_check === 'template_requires_buy') {
          badgeParts.push(`<span class="coach-strat-badge is-inv-warn" data-strat-badge="template_requires_buy">${esc(trChat(locale, 'chat.propStratInvBuyNeeded', null, isFa ? 'نیازمند خرید نارنجک (برای راندهای بعدی)' : 'Requires grenade buy (for future rounds)'))}</span>`);
        } else if (cs?.inventory_check === 'unverified') {
          badgeParts.push(`<span class="coach-strat-badge is-inv-note" data-strat-badge="unverified">${esc(trChat(locale, 'chat.propStratInvUnverified', null, isFa ? 'موجودی نارنجک این لحظه در دمو ثبت نشده' : 'Utility inventory at this moment not recorded'))}</span>`);
        }
        const groundingBadgesHtml = badgeParts.length
          ? `<div class="coach-strat-badges" data-coach-strat-badges>${badgeParts.join('')}</div>`
          : '';
        const aiPatchStatus = String(compiledDoc?.ai_patch_status || act.aiPatchStatus || '').trim().toLowerCase();
        const unavailableNoticeText = aiPatchStatus === 'unavailable'
          ? (act.unavailableMessage || compiledDoc?.unavailable_message || trChat(locale, 'mistakes.toastAiPatchUnavailable', null, isFa ? 'تحلیل هوش مصنوعی موقتاً در دسترس نیست. فقط صحنهٔ واقعی فریز‌شده بدون حرکت حدسی باز شد.' : 'AI tactical patch is temporarily unavailable. Opening the real frozen Before scene without guessed arrows.'))
          : '';
        const unavailableHtml = unavailableNoticeText
          ? `<p class="coach-strat-grounding-notice" data-coach-strat-unavailable="1" role="status">${esc(unavailableNoticeText)}</p>`
          : '';
        const groundingNoticeHtml = act.groundingNotice
          ? `<p class="coach-strat-grounding-notice">${esc(act.groundingNotice)}</p>`
          : '';
        const summaryRows = [];
        if (cs?.problem_summary) {
          summaryRows.push(`<p class="coach-strat-summary__row is-problem"><span class="coach-strat-summary__lbl">${esc(trChat(locale, 'chat.propStratProblem', null, isFa ? 'اشتباه دیده‌شده' : 'Mistake spotted'))}:</span><span class="coach-strat-summary__val">${esc(cs.problem_summary)}</span></p>`);
        }
        if (cs?.correction_summary) {
          summaryRows.push(`<p class="coach-strat-summary__row is-correction"><span class="coach-strat-summary__lbl">${esc(trChat(locale, 'chat.propStratCorrection', null, isFa ? 'اصلاح پیشنهادی' : 'Recommended fix'))}:</span><span class="coach-strat-summary__val">${esc(cs.correction_summary)}</span></p>`);
        }
        if (cs?.expected_outcome) {
          summaryRows.push(`<p class="coach-strat-summary__row is-outcome"><span class="coach-strat-summary__lbl">${esc(trChat(locale, 'chat.propStratOutcome', null, isFa ? 'نتیجهٔ موردانتظار' : 'Expected outcome'))}:</span><span class="coach-strat-summary__val">${esc(cs.expected_outcome)}</span></p>`);
        }
        const coachingSummaryHtml = summaryRows.length
          ? `<div class="coach-strat-summary" data-coach-strat-summary>${summaryRows.join('')}</div>`
          : '';
        const stepsList = Array.isArray(act.stratSteps) ? act.stratSteps : [];
        const stepsHtml = stepsList.length
          ? `<div class="coach-strat-steps" data-coach-strat-steps><p class="coach-strat-steps__title">${esc(trChat(locale, 'chat.propStratStepsTitle', null, isFa ? 'گام‌های اصلاحی' : 'Correction steps'))}</p><ol class="coach-strat-steps__list">${stepsList.map((st) => {
              const glyph = formatStratStepGlyph(st.stepOrder);
              const kindLbl = getStratStepKindLabel(st.kind, locale);
              const timeLbl = formatStratStepOffsetLabel(st.offsetSec);
              const actorSideCls = st.side === 'CT' ? 'is-ct' : st.side === 'T' ? 'is-t' : '';
              const sideChipHtml = st.side ? `<span class="coach-strat-side ${actorSideCls}">${esc(st.side)}</span>` : '';
              const playerNameHtml = st.display_name ? `<span class="coach-strat-step__actor dir-ltr">${esc(st.display_name)}</span>` : '';
              const distHtml = Number.isFinite(Number(st.walkable_path_m ?? st.distance_m))
                ? `<span class="coach-strat-step__dist dir-ltr num">${esc(`${isFa ? fmtDigits(String(Math.round((st.walkable_path_m ?? st.distance_m) * 10) / 10)) : String(Math.round((st.walkable_path_m ?? st.distance_m) * 10) / 10)}m`)}</span>`
                : '';
              return `<li class="coach-strat-step" data-coach-strat-step="${esc(String(st.stepOrder))}"><span class="coach-strat-step__num" aria-hidden="true">${esc(glyph)}</span><div class="coach-strat-step__body"><div class="coach-strat-step__meta">${sideChipHtml}${playerNameHtml}<span class="coach-strat-step__kind">${esc(kindLbl)}</span>${timeLbl ? `<span class="coach-strat-step__time dir-ltr num">${esc(timeLbl)}</span>` : ''}${distHtml}${st.callout ? `<span class="coach-strat-step__callout dir-ltr">${esc(st.callout)}</span>` : ''}</div>${st.reason ? `<p class="coach-strat-step__reason">${esc(st.reason)}</p>` : ''}</div></li>`;
            }).join('')}</ol></div>`
          : '';
        const notesText = String(act.args.notes || '').trim();
        const showNotes = Boolean(notesText) && (!cs?.correction_summary || notesText !== cs.correction_summary);
        return `
          <article class="coach-action-card coach-action-card--proposal coach-action-card--strat${hasBefore ? ' has-before-after' : ''}${isSaved ? ' is-saved' : ''}${isDismissed ? ' is-dismissed' : ''}" data-coach-proposal-card="${safeActId}" data-tool-name="draw_strat_diagram" data-coach-action-type="${esc(actionType)}" data-coach-action-valid="1"${msgIdxAttr}>
            <div class="coach-action-card__head">
              <div class="coach-proposal-top">
                <strong class="coach-action-card__title">${esc(cardTitle)}</strong>
                <span class="status-label ${statusCls}" data-coach-proposal-status>${esc(statusBadge)}</span>
              </div>
              <p class="coach-action-card__meta num">
                <span class="coach-strat-side ${sideCls}">${esc(act.args.side)}</span>
                <span class="dir-ltr">${esc(mapLabel)}</span>
                <span aria-hidden="true">·</span>
                <span>${esc(act.args.title)}</span>
                <span aria-hidden="true">·</span>
                <span>${esc(countLbl)}</span>
                ${sourceMetaText ? `<span aria-hidden="true">·</span><span class="dir-ltr">${esc(sourceMetaText)}</span>` : ''}
              </p>
              ${groundingBadgesHtml}
            </div>
            ${unavailableHtml}
            ${groundingNoticeHtml}
            ${compareControlsHtml}
            <div class="coach-strat-preview" data-coach-strat-preview="${safeActId}" data-coach-strat-mode="${esc(activeCompareMode)}">
              ${svgPreview}
            </div>
            ${compareLegendHtml}
            ${coachingSummaryHtml}
            ${stepsHtml}
            ${showNotes ? `<p class="coach-proposal-notes">${esc(notesText)}</p>` : ''}
            <p class="coach-proposal-target">${esc(saveTargetNote)}</p>
            ${errMsg ? `<p class="coach-proposal-err" role="alert">${esc(errMsg)}</p>` : ''}
            <div class="coach-action-card__foot">
              <button
                type="button"
                class="btn btn--primary btn--sm"
                data-coach-proposal-confirm="${safeActId}"
                data-tool-name="draw_strat_diagram"${msgIdxAttr}
                ${isSaved || isSaving || isDismissed ? 'disabled' : ''}
              >${esc(saveBtnLbl)}</button>
              <button
                type="button"
                class="btn btn--outline btn--sm"
                data-coach-proposal-open-board="${safeActId}"${msgIdxAttr}
              >${esc(openBoardLbl)}</button>
              ${
                !isSaved && !isDismissed
                  ? `<button type="button" class="btn btn--ghost btn--sm" data-coach-proposal-dismiss="${safeActId}"${msgIdxAttr} ${isSaving ? 'disabled' : ''}>${esc(trChat(locale, 'chat.propDismissBtn', null, isFa ? 'رد پیشنهاد' : 'Dismiss'))}</button>`
                  : ''
              }
            </div>
          </article>`;
      }

      if (act.toolName === 'propose_goal') {
        const cardTitle = trChat(locale, 'chat.propGoalTitle', null, isFa ? 'پیشنهاد هدف جدید' : 'Proposed Next-Match Goal');
        const metricLabel = getProposalGoalMetricLabel(act.args.metricKey, locale);
        const targetLabel = formatProposalGoalTarget(act.args.metricKey, act.args.targetValue, locale);
        const tfText = trChat(
          locale,
          'chat.propGoalTimeframe',
          { count: isFa ? fmtDigits(act.args.timeframeMatches) : String(act.args.timeframeMatches) },
          isFa ? `${fmtDigits(act.args.timeframeMatches)} مسابقه` : `${act.args.timeframeMatches} matches`
        );
        const statusBadge = isSaved
          ? trChat(locale, 'chat.propSavedBadge', null, isFa ? 'ذخیره شد' : 'Saved')
          : isDismissed
            ? trChat(locale, 'chat.propDismissedBadge', null, isFa ? 'رد شد' : 'Dismissed')
            : trChat(locale, 'chat.propPendingBadge', null, isFa ? 'در انتظار تأیید' : 'Awaiting Confirmation');
        const statusCls = isSaved ? 'status-label--ok' : isDismissed ? 'status-label--neutral' : 'status-label--warn';
        const confirmLbl = isSaved
          ? trChat(locale, 'chat.propGoalSavedBtn', null, isFa ? 'در اهداف فعال ذخیره شد' : 'Saved to Active Goals')
          : isSaving
            ? trChat(locale, 'chat.propSavingBtn', null, isFa ? 'در حال ذخیره...' : 'Saving...')
            : trChat(locale, 'chat.propGoalSaveBtn', null, isFa ? 'تأیید و ذخیرهٔ هدف' : 'Confirm & Save Goal');
        const hint = trChat(locale, 'chat.propHitlHint', null, isFa ? 'بدون کلیک شما هیچ داده‌ای ثبت نمی‌شود.' : 'Nothing is saved until you click confirm.');

        return `
          <article class="coach-action-card coach-action-card--proposal coach-action-card--goal${isSaved ? ' is-saved' : ''}${isDismissed ? ' is-dismissed' : ''}" data-coach-proposal-card="${safeActId}" data-tool-name="propose_goal" data-coach-action-type="${esc(actionType)}" data-coach-action-valid="1"${msgIdxAttr}>
            <div class="coach-action-card__head">
              <div class="coach-proposal-top">
                <strong class="coach-action-card__title">${esc(cardTitle)}</strong>
                <span class="status-label ${statusCls}" data-coach-proposal-status>${esc(statusBadge)}</span>
              </div>
              <p class="coach-proposal-goal-text">${esc(act.args.title)}</p>
              <div class="coach-proposal-specs num">
                <span class="coach-proposal-spec"><span>${esc(trChat(locale, 'chat.propGoalMetricLbl', null, isFa ? 'شاخص:' : 'Metric:'))}</span> <strong>${esc(metricLabel)}</strong></span>
                <span class="coach-proposal-spec"><span>${esc(trChat(locale, 'chat.propGoalTargetLbl', null, isFa ? 'هدف:' : 'Target:'))}</span> <strong class="dir-ltr">${esc(targetLabel)}</strong></span>
                <span class="coach-proposal-spec"><span>${esc(trChat(locale, 'chat.propGoalWindowLbl', null, isFa ? 'بازه:' : 'Window:'))}</span> <strong>${esc(tfText)}</strong></span>
              </div>
            </div>
            <p class="coach-proposal-target">${esc(hint)}</p>
            ${errMsg ? `<p class="coach-proposal-err" role="alert">${esc(errMsg)}</p>` : ''}
            <div class="coach-action-card__foot">
              <button
                type="button"
                class="btn btn--primary btn--sm"
                data-coach-proposal-confirm="${safeActId}"
                data-tool-name="propose_goal"${msgIdxAttr}
                ${isSaved || isSaving || isDismissed ? 'disabled' : ''}
              >${esc(confirmLbl)}</button>
              ${
                !isSaved && !isDismissed
                  ? `<button type="button" class="btn btn--ghost btn--sm" data-coach-proposal-dismiss="${safeActId}"${msgIdxAttr} ${isSaving ? 'disabled' : ''}>${esc(trChat(locale, 'chat.propDismissBtn', null, isFa ? 'رد پیشنهاد' : 'Dismiss'))}</button>`
                  : ''
              }
            </div>
          </article>`;
      }

      if (act.toolName === 'propose_practice_todos') {
        const defaultSelected = act.args.items.map((_, i) => i);
        const selectedArr = Array.isArray(rawUi.selectedIdx) ? rawUi.selectedIdx : defaultSelected;
        const selectedSet = new Set(selectedArr.filter((n) => Number.isInteger(n) && n >= 0 && n < act.args.items.length));
        const pendingCount = isSaved ? 0 : selectedSet.size;
        const cardTitle = trChat(locale, 'chat.propTodosTitle', null, isFa ? 'پیشنهاد تمرین برای To-Do داشبورد' : 'Suggested Practice Drills');
        const statusBadge = isSaved
          ? trChat(locale, 'chat.propSavedBadge', null, isFa ? 'ذخیره شد' : 'Saved')
          : isDismissed
            ? trChat(locale, 'chat.propDismissedBadge', null, isFa ? 'رد شد' : 'Dismissed')
            : trChat(locale, 'chat.propPendingBadge', null, isFa ? 'در انتظار تأیید' : 'Awaiting Confirmation');
        const statusCls = isSaved ? 'status-label--ok' : isDismissed ? 'status-label--neutral' : 'status-label--warn';
        const confirmLbl = isSaved
          ? trChat(locale, 'chat.propTodosSavedBtn', null, isFa ? 'به To-Do داشبورد اضافه شد' : 'Added to Dashboard To-Do')
          : isSaving
            ? trChat(locale, 'chat.propSavingBtn', null, isFa ? 'در حال افزودن...' : 'Adding...')
            : trChat(
                locale,
                'chat.propTodosSaveBtn',
                { count: isFa ? fmtDigits(pendingCount) : String(pendingCount) },
                isFa
                  ? `افزودن ${fmtDigits(pendingCount)} تمرین به To-Do داشبورد`
                  : `Add ${pendingCount} Drill(s) to Dashboard To-Do`
              );
        const hint = trChat(locale, 'chat.propHitlHint', null, isFa ? 'بدون کلیک شما هیچ داده‌ای ثبت نمی‌شود.' : 'Nothing is saved until you click confirm.');

        const itemsHtml = act.args.items
          .map((item, itemIdx) => {
            const checked = isSaved || selectedSet.has(itemIdx);
            const catMeta = TODO_CATEGORY_LABELS[item.category] || { en: item.category, fa: item.category };
            const prioMeta = TODO_PRIORITY_LABELS[item.priority] || { en: item.priority, fa: item.priority };
            const catLbl = trChat(locale, `chat.propTodoCat_${item.category}`, null, isFa ? catMeta.fa : catMeta.en);
            const prioLbl = trChat(locale, `chat.propTodoPrio_${item.priority}`, null, isFa ? prioMeta.fa : prioMeta.en);
            const mapLbl = item.mapSlug ? formatMapLabel(item.mapSlug) : '';
            return `
              <label class="coach-todo-prop-item${checked ? ' is-selected' : ''}${isSaved ? ' is-saved' : ''}">
                <input
                  type="checkbox"
                  class="coach-todo-prop-item__check"
                  data-coach-todo-toggle="${safeActId}"
                  data-coach-todo-idx="${itemIdx}"${msgIdxAttr}
                  ${checked ? 'checked' : ''}
                  ${isSaved || isSaving || isDismissed ? 'disabled' : ''}
                >
                <div class="coach-todo-prop-item__body">
                  <span class="coach-todo-prop-item__title">${esc(item.title)}</span>
                  <span class="coach-todo-prop-item__meta">
                    <span>${esc(catLbl)}</span>
                    ${mapLbl ? `<span aria-hidden="true">·</span><span class="dir-ltr">${esc(mapLbl)}</span>` : ''}
                    <span aria-hidden="true">·</span>
                    <span class="coach-prio--${esc(item.priority)}">${esc(prioLbl)}</span>
                  </span>
                </div>
              </label>`;
          })
          .join('');

        return `
          <article class="coach-action-card coach-action-card--proposal coach-action-card--todos${isSaved ? ' is-saved' : ''}${isDismissed ? ' is-dismissed' : ''}" data-coach-proposal-card="${safeActId}" data-tool-name="propose_practice_todos" data-coach-action-type="${esc(actionType)}" data-coach-action-valid="1"${msgIdxAttr}>
            <div class="coach-action-card__head">
              <div class="coach-proposal-top">
                <strong class="coach-action-card__title">${esc(cardTitle)}</strong>
                <span class="status-label ${statusCls}" data-coach-proposal-status>${esc(statusBadge)}</span>
              </div>
            </div>
            <div class="coach-todo-prop-list">${itemsHtml}</div>
            <p class="coach-proposal-target">${esc(hint)}</p>
            ${errMsg ? `<p class="coach-proposal-err" role="alert">${esc(errMsg)}</p>` : ''}
            <div class="coach-action-card__foot">
              <button
                type="button"
                class="btn btn--primary btn--sm"
                data-coach-proposal-confirm="${safeActId}"
                data-tool-name="propose_practice_todos"${msgIdxAttr}
                ${isSaved || isSaving || isDismissed || pendingCount === 0 ? 'disabled' : ''}
              >${esc(confirmLbl)}</button>
              ${
                !isSaved && !isDismissed
                  ? `<button type="button" class="btn btn--ghost btn--sm" data-coach-proposal-dismiss="${safeActId}"${msgIdxAttr} ${isSaving ? 'disabled' : ''}>${esc(trChat(locale, 'chat.propDismissBtn', null, isFa ? 'رد پیشنهاد' : 'Dismiss'))}</button>`
                  : ''
              }
            </div>
          </article>`;
      }

      return '';
    })
    .filter(Boolean)
    .join('');

  if (!cardsHtml) return '';
  const deckCls = variant === 'page' ? 'coach-action-cards coach-action-cards--page' : 'coach-action-cards coach-action-cards--chat';
  return `<div class="${deckCls}" data-coach-proposal-cards>${cardsHtml}</div>`;
}

export function patchChatProposalActionState(msgIdx, actionId, patch = {}) {
  const msgs = Array.isArray(getState().chat?.messages) ? [...getState().chat.messages] : [];
  if (!Number.isInteger(msgIdx) || msgIdx < 0 || msgIdx >= msgs.length || !actionId) return false;
  const targetMsg = msgs[msgIdx];
  if (!targetMsg) return false;
  const prevStates = targetMsg.actionStates && typeof targetMsg.actionStates === 'object' ? targetMsg.actionStates : {};
  const prevEntry = prevStates[actionId] && typeof prevStates[actionId] === 'object' ? prevStates[actionId] : {};
  msgs[msgIdx] = {
    ...targetMsg,
    actionStates: {
      ...prevStates,
      [actionId]: {
        ...prevEntry,
        ...patch,
      },
    },
  };
  setChatState({ messages: msgs });
  return true;
}

export function openCoachStratDiagramOnBoard(
  action,
  { router = null, publicUser = isPublicUserSession(), lobbyMember = isLobbyMemberSession(), closeChatPanel = false, compareMode = '', locale = getLocale() } = {}
) {
  const isPub = Boolean(publicUser);
  const isClubMem = !isPub && Boolean(lobbyMember);
  const validation = validateCoachActionCard(action, {
    publicUser: isPub,
    lobbyMember: isClubMem,
    locale,
  });
  if (!validation.ok || validation.toolName !== 'draw_strat_diagram' || !validation.targetUrl || !validation.normalized) {
    toast(
      validation.reason ||
        trChat(locale, 'chat.actionInvalidTarget', null, locale === 'fa' ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.' : 'This coach action payload or target route is invalid and was blocked.'),
      'warn'
    );
    return false;
  }
  const norm = validation.normalized;
  const reqMode = String(compareMode || action?.__uiState?.compareMode || '').trim().toLowerCase();
  const isClub = !isPub && isClubMem && norm.storageTarget === 'club_lobby';
  const hasRawCompiled =
    action &&
    typeof action === 'object' &&
    action.compiledBoardDoc !== undefined &&
    action.compiledBoardDoc !== null;
  let boardDoc = null;
  if (hasRawCompiled || norm.compiledBoardDoc) {
    const candidate = hasRawCompiled ? action.compiledBoardDoc : norm.compiledBoardDoc;
    let byteLen = 0;
    let candidateValid = false;
    try {
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate) && !hasForbiddenStratKey(candidate)) {
        const serialized = JSON.stringify(candidate);
        byteLen = typeof TextEncoder === 'function' ? new TextEncoder().encode(serialized).length : serialized.length;
        const payloadCheck = validateStratImportPayload(candidate, byteLen);
        const compiledSlug = normalizeMapSlug(candidate.slug || candidate.map || '', { fallback: '' });
        const mapMatches = !compiledSlug || compiledSlug === norm.args.mapSlug;
        candidateValid = Boolean(payloadCheck?.ok && mapMatches);
      }
    } catch {
      candidateValid = false;
    }
    if (!candidateValid || !norm.compiledBoardDoc) {
      toast(
        trChat(
          locale,
          'chat.actionInvalidTarget',
          null,
          locale === 'fa'
            ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.'
            : 'This coach action payload or target route is invalid and was blocked.'
        ),
        'warn'
      );
      return false;
    }
    const baseCompiled = norm.compiledBoardDoc;
    const hasActualLayer = Array.isArray(baseCompiled.layers?.actual) && baseCompiled.layers.actual.length > 0;
    const validCompareMode = ['overlay', 'before', 'after'].includes(reqMode)
      ? reqMode
      : ['overlay', 'before', 'after'].includes(String(baseCompiled.compare_mode || '').toLowerCase())
        ? String(baseCompiled.compare_mode).toLowerCase()
        : 'overlay';
    const nextSourceContext = baseCompiled.source_context || norm.args.sourceContext || undefined;
    const nextSummary = baseCompiled.coaching_summary || norm.coaching_summary || undefined;
    const nextGrounding = baseCompiled.grounding_report || norm.grounding_report || undefined;
    const effAiPatchStatus = baseCompiled.ai_patch_status || norm.aiPatchStatus || undefined;
    const effStrategyChoice = baseCompiled.strategy_choice || norm.strategyChoice || undefined;
    const effUnavailReason = baseCompiled.unavailable_reason || norm.unavailableReason || undefined;
    const effUnavailMsg = baseCompiled.unavailable_message || norm.unavailableMessage || undefined;
    boardDoc = {
      ...baseCompiled,
      id: baseCompiled.id || `strat_${norm.id}`,
      scope: isClub ? 'club' : 'personal',
      slug: norm.args.mapSlug,
      map: `de_${norm.args.mapSlug}`,
      is_coach_draft: true,
      ...(hasActualLayer ? { compare_mode: validCompareMode } : {}),
      ...(nextSourceContext ? { source_context: nextSourceContext } : {}),
      ...(nextSummary ? { coaching_summary: nextSummary } : {}),
      ...(nextGrounding ? { grounding_report: nextGrounding } : {}),
      ...(effAiPatchStatus ? { ai_patch_status: effAiPatchStatus } : {}),
      ...(effStrategyChoice ? { strategy_choice: effStrategyChoice } : {}),
      ...(effUnavailReason ? { unavailable_reason: effUnavailReason } : {}),
      ...(effUnavailMsg ? { unavailable_message: effUnavailMsg } : {}),
    };
  } else {
    boardDoc = convertCoachStratDiagramToBoardDoc(norm.args, {
      idPrefix: norm.id.slice(0, 12),
      docId: `strat_${norm.id}`,
      compareMode: reqMode,
      isCoachDraft: true,
    });
  }
  const staged = setPendingStratBoardDraft(boardDoc, { target: isClub ? 'club_lobby' : 'personal' });
  if (!staged) {
    toast(
      trChat(
        locale,
        'chat.actionInvalidTarget',
        null,
        locale === 'fa'
          ? 'پارامترها یا مسیر این اکشن مربی نامعتبر است و اجرا نشد.'
          : 'This coach action payload or target route is invalid and was blocked.'
      ),
      'warn'
    );
    return false;
  }
  if (closeChatPanel) setChatState({ open: false });
  const targetUrl = validation.targetUrl;
  const activeRouter = router || (typeof window !== 'undefined' ? window.CS2Router : null);
  if (activeRouter && typeof activeRouter.navigate === 'function') {
    void activeRouter.navigate(targetUrl);
    return true;
  }
  if (typeof window !== 'undefined' && window.location) {
    window.location.assign(targetUrl);
    return true;
  }
  return false;
}

/**
 * Executes a Human-in-the-Loop proposal action strictly upon explicit user click.
 * Never invoked during render or SSE receipt.
 */
export async function executeCoachProposalConfirmation(
  action,
  {
    msgIdx = -1,
    publicUser = isPublicUserSession(),
    lobbyMember = isLobbyMemberSession(),
    selectedTodoIdx = null,
    locale = getLocale(),
  } = {}
) {
  const isFa = locale === 'fa';
  const validation = validateCoachActionCard(action, {
    publicUser: Boolean(publicUser),
    lobbyMember: !publicUser && Boolean(lobbyMember),
    locale,
  });
  const norm = validation.normalized;
  if (!validation.ok || !norm || !PROPOSAL_ACTION_SET.has(norm.toolName)) {
    const errText = validation.reason || trChat(locale, 'chat.propErrInvalid', null, isFa ? 'پیشنهاد دریافت‌شده نامعتبر است.' : 'Invalid proposal action payload.');
    toast(errText, 'warn');
    return { ok: false, error: errText };
  }

  if (msgIdx >= 0) {
    patchChatProposalActionState(msgIdx, norm.id, { status: 'saving', error: '' });
  }

  try {
    if (norm.toolName === 'draw_strat_diagram') {
      const isClubTarget = !publicUser && lobbyMember && norm.storageTarget === 'club_lobby';
      let boardDoc = null;
      if (norm.compiledBoardDoc && typeof norm.compiledBoardDoc === 'object' && !Array.isArray(norm.compiledBoardDoc) && !hasForbiddenStratKey(norm.compiledBoardDoc)) {
        const candidate = norm.compiledBoardDoc;
        let payloadOk = false;
        try {
          const serialized = JSON.stringify(candidate);
          const byteLen = typeof TextEncoder === 'function' ? new TextEncoder().encode(serialized).length : serialized.length;
          const payloadCheck = validateStratImportPayload(candidate, byteLen);
          const compiledSlug = normalizeMapSlug(candidate.slug || candidate.map || '', { fallback: '' });
          payloadOk = Boolean(payloadCheck?.ok && (!compiledSlug || compiledSlug === norm.args.mapSlug));
        } catch {
          payloadOk = false;
        }
        if (payloadOk) {
          const effAiPatchStatus = candidate.ai_patch_status || norm.aiPatchStatus || undefined;
          const effStrategyChoice = candidate.strategy_choice || norm.strategyChoice || undefined;
          const effUnavailReason = candidate.unavailable_reason || norm.unavailableReason || undefined;
          const effUnavailMsg = candidate.unavailable_message || norm.unavailableMessage || undefined;
          boardDoc = {
            ...candidate,
            id: candidate.id || `strat_${norm.id}`,
            scope: isClubTarget ? 'club' : 'personal',
            slug: norm.args.mapSlug,
            map: `de_${norm.args.mapSlug}`,
            ...(candidate.source_context || norm.args.sourceContext ? { source_context: candidate.source_context || norm.args.sourceContext } : {}),
            ...(candidate.coaching_summary || norm.coaching_summary ? { coaching_summary: candidate.coaching_summary || norm.coaching_summary } : {}),
            ...(candidate.grounding_report || norm.grounding_report ? { grounding_report: candidate.grounding_report || norm.grounding_report } : {}),
            ...(effAiPatchStatus ? { ai_patch_status: effAiPatchStatus } : {}),
            ...(effStrategyChoice ? { strategy_choice: effStrategyChoice } : {}),
            ...(effUnavailReason ? { unavailable_reason: effUnavailReason } : {}),
            ...(effUnavailMsg ? { unavailable_message: effUnavailMsg } : {}),
          };
        }
      }
      if (!boardDoc) {
        boardDoc = convertCoachStratDiagramToBoardDoc(norm.args, {
          idPrefix: norm.id.slice(0, 12),
        });
      }
      if (isClubTarget) {
        const pin = getInMemoryAdminPin();
        const res = await post('/api/lobby/strats', boardDoc, {
          headers: pin ? { 'X-Admin-Pin': pin } : {},
        });
        if (msgIdx >= 0) {
          patchChatProposalActionState(msgIdx, norm.id, {
            status: 'saved',
            savedTarget: 'club_lobby',
            savedId: String(res?.strat?.id || boardDoc.id),
            error: '',
          });
        }
        toast(
          trChat(locale, 'chat.propStratSavedClubToast', null, isFa ? 'استراتژی در دفترچهٔ مشترک کلاب ۵v۵ ذخیره شد.' : 'Strategy saved to the shared 5v5 club playbook.'),
          'ok'
        );
        return { ok: true, target: 'club_lobby', strat: res?.strat || boardDoc };
      }

      const savedRes = await upsertDriveStrat(boardDoc, { interactiveAuth: true });
      if (msgIdx >= 0) {
        patchChatProposalActionState(msgIdx, norm.id, {
          status: 'saved',
          savedTarget: 'personal_drive',
          savedId: String(savedRes?.strat?.id || boardDoc.id),
          error: '',
        });
      }
      toast(
        trChat(locale, 'chat.propStratSavedDriveToast', null, isFa ? 'استراتژی با موفقیت در CS2 Data/strats.json ذخیره شد.' : 'Strategy saved to CS2 Data/strats.json.'),
        'ok'
      );
      return { ok: true, target: 'personal_drive', strat: savedRes?.strat || boardDoc };
    }

    if (norm.toolName === 'propose_goal') {
      const goalId = `goal_ai_${Date.now().toString(36)}`;
      const aliasKey = GOAL_METRIC_ALIASES[norm.args.metricKey] || norm.args.metricKey;
      const serverMetricKey = SERVER_GOAL_CATALOG_SET.has(aliasKey) ? aliasKey : 'custom';
      const evalCountTxt = isFa ? fmtDigits(norm.args.timeframeMatches) : String(norm.args.timeframeMatches);
      const evalNote = trChat(
        locale,
        'chat.propGoalEvalNote',
        { count: evalCountTxt },
        isFa ? `بازهٔ ارزیابی: ${evalCountTxt} مسابقه` : `Timeframe: ${evalCountTxt} matches`
      );
      const serverPayload = {
        id: goalId,
        text: norm.args.title,
        metricKey: serverMetricKey,
        metricLabel: getProposalGoalMetricLabel(norm.args.metricKey, locale),
        targetValue: norm.args.metricKey === 'custom' ? null : norm.args.targetValue,
        baselineValue: null,
        source: publicUser ? 'personal' : (norm.scope === 'group' ? 'group' : 'personal'),
        evaluationNote: evalNote,
      };
      const firestorePayload = {
        id: goalId,
        text: norm.args.title,
        metricKey: norm.args.metricKey,
        ...(norm.args.metricKey === 'custom' ? {} : { targetValue: norm.args.targetValue }),
        evaluationNote: evalNote,
        status: 'active',
      };

      const res = await rpc('playerSaveGoal', { goal: serverPayload, append: true });
      const updatedGoals = Array.isArray(res?.goals) ? res.goals : [res?.goal || serverPayload];
      setActiveGoals(updatedGoals);

      if (getDriveAccessToken()) {
        void saveDriveGoals(updatedGoals).catch(() => {});
      }

      let persistedToFirestore = false;
      const fbApi = typeof window !== 'undefined' ? window.CS2Firebase : null;
      if (isVerifiedFirebaseSession(fbApi) && typeof fbApi?.saveUserGoal === 'function') {
        await fbApi.saveUserGoal(firestorePayload);
        persistedToFirestore = true;
      }

      if (msgIdx >= 0) {
        patchChatProposalActionState(msgIdx, norm.id, {
          status: 'saved',
          savedId: goalId,
          persistedToFirestore,
          error: '',
        });
      }
      toast(
        trChat(locale, 'chat.propGoalSavedToast', null, isFa ? 'هدف جدید با موفقیت ذخیره شد.' : 'Goal saved to your dashboard.'),
        'ok'
      );
      return { ok: true, goalId, persistedToFirestore, goals: updatedGoals };
    }

    if (norm.toolName === 'propose_practice_todos') {
      const idxList = Array.isArray(selectedTodoIdx)
        ? selectedTodoIdx.filter((i) => Number.isInteger(i) && i >= 0 && i < norm.args.items.length)
        : norm.args.items.map((_, i) => i);
      if (!idxList.length) {
        if (msgIdx >= 0) {
          patchChatProposalActionState(msgIdx, norm.id, { status: 'pending', error: '' });
        }
        return { ok: false, skippedEmpty: true };
      }

      const entries = idxList.map((i) => {
        const it = norm.args.items[i];
        const catMeta = TODO_CATEGORY_LABELS[it.category] || { en: it.category, fa: it.category };
        const prioMeta = TODO_PRIORITY_LABELS[it.priority] || { en: it.priority, fa: it.priority };
        const catLbl = trChat(locale, `chat.propTodoCat_${it.category}`, null, isFa ? catMeta.fa : catMeta.en);
        const prioLbl = trChat(locale, `chat.propTodoPrio_${it.priority}`, null, isFa ? prioMeta.fa : prioMeta.en);
        const descParts = [catLbl];
        if (it.mapSlug) descParts.push(formatMapLabel(it.mapSlug));
        descParts.push(
          trChat(
            locale,
            'chat.propTodosPrioText',
            { priority: prioLbl },
            isFa ? `اولویت ${prioLbl}` : `${prioLbl} priority`
          )
        );
        return {
          text: it.title,
          description: descParts.join(' · '),
        };
      });

      const res = await addPracticeTodos(entries, { source: 'ai_report' });
      if (msgIdx >= 0) {
        patchChatProposalActionState(msgIdx, norm.id, {
          status: 'saved',
          addedCount: res?.added?.length || 0,
          selectedIdx: idxList,
          error: '',
        });
      }
      toast(
        res?.added?.length
          ? trChat(
              locale,
              'chat.propTodosSavedToast',
              { count: isFa ? fmtDigits(res.added.length) : String(res.added.length) },
              isFa
                ? `${fmtDigits(res.added.length)} تمرین به لیست To-Do داشبورد اضافه شد.`
                : `Added ${res.added.length} drill(s) to your Dashboard To-Do List.`
            )
          : trChat(locale, 'chat.propTodosDupToast', null, isFa ? 'موارد انتخاب‌شده قبلاً در لیست تمرین وجود داشتند.' : 'Selected drills were already in your To-Do List.'),
        res?.added?.length ? 'ok' : 'info'
      );
      return { ok: true, added: res?.added || [], skippedDuplicates: res?.skippedDuplicates || 0 };
    }

    return { ok: false, error: trChat(locale, 'chat.propErrUnsupported', null, isFa ? 'نوع ابزار پیشنهادی پشتیبانی نمی‌شود.' : 'Unsupported proposal tool.') };
  } catch (err) {
    const errMsg = cleanUntrustedText(err?.message || '', 180) || trChat(locale, 'chat.propErrSaveFailed', null, isFa ? 'ذخیره‌سازی انجام نشد.' : 'Save failed.');
    if (msgIdx >= 0) {
      patchChatProposalActionState(msgIdx, norm.id, { status: 'error', error: errMsg });
    }
    toast(errMsg, 'danger');
    return { ok: false, error: errMsg };
  }
}

export function findProposalActionById(messages, actionId, { msgIdx = -1, publicUser = false, lobbyMember = false } = {}) {
  const cleanId = safeId(actionId);
  if (!cleanId || !Array.isArray(messages)) return null;
  if (Number.isInteger(msgIdx) && msgIdx >= 0 && msgIdx < messages.length) {
    const msg = messages[msgIdx];
    const proposals = normalizeCoachProposalActions(msg?.proposedActions, { publicUser, lobbyMember });
    const hit = proposals.find((a) => a.id === cleanId);
    if (hit) {
      return { action: hit, msgIdx, uiState: msg?.actionStates?.[cleanId] || {} };
    }
  }
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.proposedActions)) continue;
    const proposals = normalizeCoachProposalActions(msg.proposedActions, { publicUser, lobbyMember });
    const hit = proposals.find((a) => a.id === cleanId);
    if (hit) {
      return { action: hit, msgIdx: i, uiState: msg?.actionStates?.[cleanId] || {} };
    }
  }
  return null;
}
