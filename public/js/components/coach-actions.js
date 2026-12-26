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
} from './strat-board.js';
import { addPracticeTodos } from './todo-card.js';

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
const ALLOWED_STRAT_EL_TYPES = new Set(['arrow', 'smoke', 'flash', 'molotov', 'player']);
const ALLOWED_TODO_CATEGORIES = new Set([
  'aim',
  'utility',
  'positioning',
  'movement',
  'communication',
  'decision',
  'economy',
  'warmup',
  'vod_review',
]);
const ALLOWED_TODO_PRIORITIES = new Set(['high', 'medium', 'low']);
const ALLOWED_TIMEFRAMES = new Set([3, 5, 10]);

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
  const toolName = String(raw.toolName || raw.name || '').trim();
  if (!toolName) return null;

  const scope = String(raw.scope || 'personal').trim().toLowerCase();
  if (publicUser && (scope === 'group' || raw.storageTarget === 'club_lobby' || raw.clubAccessAllowed === true)) {
    return null;
  }

  const rawArgs = raw.args && typeof raw.args === 'object' && !Array.isArray(raw.args) ? raw.args : {};
  const id = safeId(raw.id) || `coach_act_${index + 1}`;

  if (toolName === 'open_radar_replay') {
    const matchId = safeId(rawArgs.matchId);
    const roundNumber = optNum(rawArgs.roundNumber, 1, 60);
    const startSec = optNum(rawArgs.startSec ?? 0, 0, 180);
    if (!matchId || roundNumber === null || !Number.isInteger(roundNumber) || startSec === null) return null;
    const focusPlayerId = rawArgs.focusPlayerId ? safeId(rawArgs.focusPlayerId) : '';
    const args = {
      matchId,
      roundNumber,
      startSec: Math.round(startSec),
      ...(focusPlayerId ? { focusPlayerId } : {}),
    };
    if (publicUser && STATIC_CLUB_LEAK_RE.test(JSON.stringify(args))) return null;
    return { id, toolName, kind: 'navigation', scope, status: 'proposal', args };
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
    return { id, toolName, kind: 'inspection', scope, status: 'proposal', args };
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
    return { id, toolName, kind: 'read', scope, status: 'proposal', args };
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

/**
 * Computes validated client SPA path for an Agentic Coach read/navigation action.
 */
export function buildCoachActionTargetUrl(action) {
  if (!action || typeof action !== 'object') return '';
  const args = action.args || {};
  if (action.toolName === 'open_radar_replay') {
    const matchId = safeId(args.matchId);
    const roundNum = optNum(args.roundNumber, 1, 60);
    const startSec = optNum(args.startSec ?? 0, 0, 180);
    if (!matchId || roundNum === null || startSec === null) return '';
    const params = new URLSearchParams({
      tab: 'radar',
      replay: '1',
      round: String(Math.round(roundNum)),
      sec: String(Math.round(startSec)),
    });
    if (args.focusPlayerId) {
      const fId = safeId(args.focusPlayerId);
      if (fId) params.set('focus', fId);
    }
    return `/matches/${encodeURIComponent(matchId)}?${params.toString()}`;
  }
  if (action.toolName === 'highlight_mistake_evidence') {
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
  if (action.toolName === 'compare_two_matches') {
    const targetId = safeId(args.matchIdA);
    return targetId ? `/matches/${encodeURIComponent(targetId)}?tab=overview` : '';
  }
  return '';
}

export function renderCoachNavActionCardsHtml(
  actions,
  {
    locale = getLocale(),
    matches = null,
    publicUser = false,
    variant = 'chat',
  } = {}
) {
  const normalized = normalizeClientCoachActions(actions, { publicUser }).filter((a) =>
    READ_NAV_SET.has(a.toolName)
  );
  if (!normalized.length) return '';

  const isFa = locale === 'fa';
  const stNow = getState();
  const matchList = Array.isArray(matches)
    ? matches
    : [...(stNow.matches || []), ...(publicUser ? [] : stNow.clubMatches || [])];

  const cardsHtml = normalized
    .map((act) => {
      const safeActId = esc(act.id);

      if (act.toolName === 'open_radar_replay') {
        const m = findMatchRecordById(act.args.matchId, matchList);
        const matchLabel = formatMatchShortSummary(m, act.args.matchId, locale);
        const title = trChat(locale, 'chat.actionReplayTitle', null, isFa ? 'پخش رادار ۲بعدی راند' : '2D Radar Round Replay');
        const roundLbl = trChat(
          locale,
          'chat.actionRoundLabel',
          { round: isFa ? fmtDigits(act.args.roundNumber) : String(act.args.roundNumber) },
          isFa ? `راند ${fmtDigits(act.args.roundNumber)}` : `Round ${act.args.roundNumber}`
        );
        const timeStr = formatActionTimeSec(act.args.startSec, locale);
        const secLbl = trChat(
          locale,
          'chat.actionSecLabel',
          { time: timeStr },
          isFa ? `زمان ${timeStr}` : `At ${timeStr}`
        );
        const focusLbl = act.args.focusPlayerId
          ? `${trChat(locale, 'chat.actionFocusPlayer', null, isFa ? 'تمرکز روی بازیکن' : 'Focus player')}: ${cleanUntrustedText(act.args.focusPlayerId, 32)}`
          : '';
        const btnLbl = trChat(locale, 'chat.actionReplayBtn', null, isFa ? 'باز کردن رادار ۲بعدی' : 'Open 2D Radar');
        const metaParts = [matchLabel, roundLbl, secLbl, focusLbl].filter(Boolean);

        return `
          <article class="coach-action-card coach-action-card--replay" data-coach-action-card="${safeActId}" data-tool-name="open_radar_replay">
            <div class="coach-action-card__head">
              <strong class="coach-action-card__title">${esc(title)}</strong>
              <p class="coach-action-card__meta num">${metaParts.map((p) => `<span>${esc(p)}</span>`).join('<span aria-hidden="true"> · </span>')}</p>
            </div>
            <div class="coach-action-card__foot">
              <button
                type="button"
                class="btn btn--primary btn--sm"
                data-coach-nav-action-id="${safeActId}"
                data-tool-name="open_radar_replay"
              >${esc(btnLbl)}</button>
            </div>
          </article>`;
      }

      if (act.toolName === 'highlight_mistake_evidence') {
        const m = findMatchRecordById(act.args.matchId, matchList);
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

        return `
          <article class="coach-action-card coach-action-card--mistake" data-coach-action-card="${safeActId}" data-tool-name="highlight_mistake_evidence">
            <div class="coach-action-card__head">
              <strong class="coach-action-card__title">${esc(title)} · ${esc(mistakeName)}</strong>
              <p class="coach-action-card__meta num">${metaParts.map((p) => `<span>${esc(p)}</span>`).join('<span aria-hidden="true"> · </span>')}</p>
            </div>
            <div class="coach-action-card__foot">
              <button
                type="button"
                class="btn btn--accent-outline btn--sm"
                data-coach-nav-action-id="${safeActId}"
                data-tool-name="highlight_mistake_evidence"
              >${esc(btnLbl)}</button>
            </div>
          </article>`;
      }

      if (act.toolName === 'compare_two_matches') {
        const matchA = findMatchRecordById(act.args.matchIdA, matchList);
        const matchB = findMatchRecordById(act.args.matchIdB, matchList);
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
          ? `<p class="text-2xs text-muted">${esc(trChat(locale, 'chat.actionCompareNoData', null, isFa ? 'جزئیات آماری این مسابقه هنوز در حافظه لود نشده است.' : 'Detailed stats for this match are not loaded yet.'))}</p>`
          : '';

        return `
          <article class="coach-action-card coach-action-card--compare" data-coach-action-card="${safeActId}" data-tool-name="compare_two_matches">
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
                data-coach-compare-open="${esc(act.args.matchIdA)}"
              >${esc(openALbl)}</button>
              <button
                type="button"
                class="btn btn--outline btn--sm"
                data-coach-compare-open="${esc(act.args.matchIdB)}"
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

export function executeCoachNavAction(action, { router = null, closeChatPanel = false } = {}) {
  const url = buildCoachActionTargetUrl(action);
  if (!url) return false;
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
  toast(trChat(getLocale(), 'chat.actionMatchMissing', null, 'Match record could not be opened.'), 'warn');
  return false;
}

export function openCompareMatchById(rawMatchId, { router = null, closeChatPanel = false } = {}) {
  const matchId = safeId(rawMatchId);
  if (!matchId) return false;
  if (closeChatPanel) {
    setChatState({ open: false });
  }
  const url = `/matches/${encodeURIComponent(matchId)}?tab=overview`;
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
  warmup: { en: 'Warmup', fa: 'گرم‌کردن' },
  vod_review: { en: 'VOD Review', fa: 'بازبینی دمو' },
});

const TODO_PRIORITY_LABELS = Object.freeze({
  high: { en: 'High', fa: 'بالا' },
  medium: { en: 'Medium', fa: 'متوسط' },
  low: { en: 'Low', fa: 'کم' },
});

function formatProposalGoalTarget(metricKey, targetValue, locale = getLocale()) {
  if (metricKey === 'custom') return '—';
  const numVal = optNum(targetValue, -100, 10000);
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

/**
 * Defensive client-side validation & normalization for Human-in-the-Loop proposal tools:
 *   - draw_strat_diagram
 *   - propose_goal
 *   - propose_practice_todos
 * Never executes any write. Strictly forces personal_drive for public_user / non-members.
 */
export function normalizeCoachProposalAction(
  raw,
  index = 0,
  { publicUser = false, lobbyMember = false } = {}
) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const toolName = String(raw.toolName || raw.name || '').trim();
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

  if (toolName === 'draw_strat_diagram') {
    const mapSlug = normalizeMapSlug(rawArgs.mapSlug || rawArgs.slug || rawArgs.map || '', { fallback: '' });
    if (!mapSlug) return null;
    const side = String(rawArgs.side || '').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
    const title = cleanUntrustedText(rawArgs.title || '', 80);
    if (!title) return null;
    const notes = cleanUntrustedText(rawArgs.notes || '', 320);
    const rawElements = Array.isArray(rawArgs.elements) ? rawArgs.elements : [];
    const elements = [];
    for (let i = 0; i < rawElements.length && elements.length < 40; i += 1) {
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
      elements.push(cleanEl);
    }
    if (!elements.length) return null;

    const wantClub =
      canUseClub &&
      scope === 'group' &&
      raw.storageTarget === 'club_lobby' &&
      raw.allowPublicUser !== true;
    const storageTarget = wantClub ? 'club_lobby' : 'personal_drive';
    const args = { mapSlug, side, title, ...(notes ? { notes } : {}), elements };
    if (isPublic && STATIC_CLUB_LEAK_RE.test(JSON.stringify(args))) return null;

    return {
      id,
      toolName,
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
    };
  }

  if (toolName === 'propose_goal') {
    const title = cleanUntrustedText(rawArgs.title || rawArgs.text || '', 160);
    const metricKey = String(rawArgs.metricKey || '').trim().toLowerCase();
    const targetValue = optNum(rawArgs.targetValue, -100, 10000);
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

      if (act.toolName === 'draw_strat_diagram') {
        const boardDoc = convertCoachStratDiagramToBoardDoc(act.args, {
          idPrefix: act.id.slice(0, 12),
          docId: `strat_${act.id}`,
        });
        const clipId = `cs2SbPrev_${String(act.id).replace(/[^a-zA-Z0-9_-]/g, '')}_${idx}`;
        const svgPreview = renderStratBoardSvgMarkup(boardDoc, { clipId, preview: true });
        const mapLabel = formatMapLabel(act.args.mapSlug);
        const sideCls = act.args.side === 'CT' ? 'is-ct' : 'is-t';
        const itemCount = boardDoc.items.length;
        const isClubTarget = !publicUser && lobbyMember && act.storageTarget === 'club_lobby';

        const cardTitle = trChat(locale, 'chat.propStratTitle', null, isFa ? 'پیش‌نمایش زندهٔ تخته تاکتیک' : 'Live Strat Board Preview');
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
        const countLbl = trChat(
          locale,
          'chat.propStratElementsCount',
          { count: isFa ? fmtDigits(itemCount) : String(itemCount) },
          isFa ? `${fmtDigits(itemCount)} المان` : `${itemCount} elements`
        );

        return `
          <article class="coach-action-card coach-action-card--proposal coach-action-card--strat${isSaved ? ' is-saved' : ''}${isDismissed ? ' is-dismissed' : ''}" data-coach-proposal-card="${safeActId}" data-tool-name="draw_strat_diagram"${msgIdxAttr}>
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
              </p>
            </div>
            <div class="coach-strat-preview" data-coach-strat-preview="${safeActId}">
              ${svgPreview}
            </div>
            ${act.args.notes ? `<p class="coach-proposal-notes">${esc(act.args.notes)}</p>` : ''}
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
          <article class="coach-action-card coach-action-card--proposal coach-action-card--goal${isSaved ? ' is-saved' : ''}${isDismissed ? ' is-dismissed' : ''}" data-coach-proposal-card="${safeActId}" data-tool-name="propose_goal"${msgIdxAttr}>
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
          <article class="coach-action-card coach-action-card--proposal coach-action-card--todos${isSaved ? ' is-saved' : ''}${isDismissed ? ' is-dismissed' : ''}" data-coach-proposal-card="${safeActId}" data-tool-name="propose_practice_todos"${msgIdxAttr}>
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
  { router = null, publicUser = isPublicUserSession(), lobbyMember = isLobbyMemberSession(), closeChatPanel = false } = {}
) {
  const norm = normalizeCoachProposalAction(action, 0, { publicUser, lobbyMember });
  if (!norm || norm.toolName !== 'draw_strat_diagram') return false;
  const boardDoc = convertCoachStratDiagramToBoardDoc(norm.args, {
    idPrefix: norm.id.slice(0, 12),
    docId: `strat_${norm.id}`,
  });
  const isClub = !publicUser && lobbyMember && norm.storageTarget === 'club_lobby';
  setPendingStratBoardDraft(boardDoc, { target: isClub ? 'club_lobby' : 'personal' });
  if (closeChatPanel) setChatState({ open: false });
  const targetUrl = isClub ? '/lobby/strats' : `/lineups?tab=board&map=${encodeURIComponent(norm.args.mapSlug)}`;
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
  const norm = normalizeCoachProposalAction(action, 0, { publicUser, lobbyMember });
  if (!norm) {
    return { ok: false, error: trChat(locale, 'chat.propErrInvalid', null, isFa ? 'پیشنهاد دریافت‌شده نامعتبر است.' : 'Invalid proposal action payload.') };
  }

  if (msgIdx >= 0) {
    patchChatProposalActionState(msgIdx, norm.id, { status: 'saving', error: '' });
  }

  try {
    if (norm.toolName === 'draw_strat_diagram') {
      const boardDoc = convertCoachStratDiagramToBoardDoc(norm.args, {
        idPrefix: norm.id.slice(0, 12),
      });
      const isClubTarget = !publicUser && lobbyMember && norm.storageTarget === 'club_lobby';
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
