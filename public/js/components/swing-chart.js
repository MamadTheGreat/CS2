/* MatchMind CS2 Interactive SVG Round Swing & Win-Probability Chart Component (v5.0)
 * Bilingual (FA RTL / EN LTR), null-safe, zero external chart libraries.
 * Renders:
 *   1. Bidirectional Round Swing SVG bar chart (#c8f36b positive / #ff6269 negative)
 *   2. Intra-round Win-Probability SVG curve (0%..100%) with event markers
 *   3. Live inspection tooltip + round click / 2D replay jump callback + touch/keyboard accessibility
 */
import { esc, getLocale, t, toPersianDigits } from '../core/ui.js';

export const SWING_COLORS = Object.freeze({
  positive: '#c8f36b',
  negative: '#ff6269',
  ct: '#38bdf8',
  t: '#f59e0b',
  neutral: '#94a3b8',
});

export const SWING_MODES = Object.freeze(['team', 'player']);

const SWING_COPY = Object.freeze({
  en: {
    title: 'Round Swing & Win Probability',
    subtitle: 'How each round shifted match momentum',
    ariaLabel: 'Interactive bidirectional round swing and intra-round win probability chart',
    modeGroupLabel: 'Swing perspective mode',
    modeTeam: 'Team Round Swing',
    modePlayer: 'My Impact Swing',
    avgLabel: 'Avg Swing',
    totalLabel: 'Net Swing',
    bestRoundLabel: 'Biggest Positive',
    worstRoundLabel: 'Biggest Drop',
    coverageLabel: 'Rounds Analyzed',
    roundShort: (n) => `R${n}`,
    roundLabel: (n) => `Round ${n}`,
    ctSide: 'CT',
    tSide: 'T',
    winBadge: 'Won',
    lossBadge: 'Lost',
    startEndProb: (s, e) => `${s}% → ${e}%`,
    turningPointTag: 'Turning Point',
    playerImpactTag: (v) => `My Impact: ${v}`,
    intraTitle: 'Intra-Round Win Probability',
    intraEmpty: 'Select a round with probability data to view its timeline curve.',
    intraSummaryNote: 'Summary curve from match overview (open 2D replay for full event ticks).',
    intraFullNote: (count) => `${count} timeline checkpoints tracked`,
    replayBtn: (n) => `2D Replay · R${n}`,
    eventStart: 'Round start',
    eventRoundEnd: 'Round end',
    eventBombPlanted: 'Bomb planted',
    eventBombDefused: 'Bomb defused',
    eventKill: 'Elimination',
    eventTime: (s) => `${s}s`,
    aliveState: (ct, tCount, planted) => `${ct}v${tCount}${planted ? ' · C4' : ''}`,
    legendPos: '+Swing (Momentum Gain)',
    legendNeg: '−Swing (Momentum Loss)',
    legendCurve: 'Win Probability (0%–100%)',
    legendTurning: 'Turning Point',
    hint: 'Click or tap any round bar to inspect its timeline curve and jump to 2D replay.',
    emptyTitle: 'Round Swing data unavailable',
    emptyDesc: 'This match was analyzed before Win-Probability tracking was added. Legacy stats stay unchanged without fabricated zeros.',
    missingValue: 'No swing data',
    factorsGroupLabel: 'Win probability drivers',
    factorManpower: (state) => `Manpower: ${state}`,
    factorManpowerBase: (state, pct) => `Manpower: ${state} (base ${pct}%)`,
    factorClockC4: (s) => `C4: ${s}s`,
    factorClockRound: (s) => `Clock: ${s}s`,
    factorClockBomb: 'C4 Planted',
    factorClockNormal: 'Clock: Normal',
    factorEcon: (val) => `Econ: ${val}`,
    factorEconBalanced: 'Econ: Even',
    factorHp: (my, enemy) => `HP: ${my} vs ${enemy}`,
    factorKitYes: 'Defuse Kit',
    factorKitNo: 'No Kit',
    factorMap: (val) => `Map Bias: ${val}`,
    factorBuyTier: (tier) => `Buy: ${tier}`,
    teamObjectiveNote: 'Team objective: plant/defuse ΔP reflects shared team execution while conserving total round swing.',
  },
  fa: {
    title: 'نوسان راند و احتمال برد',
    subtitle: 'تغییر کفهٔ شانس برد در هر راند مسابقه',
    ariaLabel: 'نمودار میله‌ای دوجهتهٔ نوسان راند و منحنی تغییر احتمال برد درون راند',
    modeGroupLabel: 'نمای محاسبهٔ نوسان',
    modeTeam: 'نوسان تیمی راند',
    modePlayer: 'تأثیر فردی من',
    avgLabel: 'میانگین نوسان',
    totalLabel: 'خالص نوسان',
    bestRoundLabel: 'بهترین جهش',
    worstRoundLabel: 'بیشترین افت',
    coverageLabel: 'راندهای تحلیل‌شده',
    roundShort: (n) => `R${toPersianDigits(String(n))}`,
    roundLabel: (n) => `راند ${toPersianDigits(String(n))}`,
    ctSide: 'CT',
    tSide: 'T',
    winBadge: 'برد',
    lossBadge: 'باخت',
    startEndProb: (s, e) => `${s}٪ ← ${e}٪`,
    turningPointTag: 'راند سرنوشت‌ساز',
    playerImpactTag: (v) => `سهم من: ${v}`,
    intraTitle: 'منحنی احتمال برد درون راند',
    intraEmpty: 'یک راند دارای دادهٔ احتمال برد را انتخاب کنید تا منحنی آن نمایش داده شود.',
    intraSummaryNote: 'منحنی خلاصه از نمای کلی مسابقه (برای جزئیات کامل رویدادها، پخش ۲بعدی را باز کنید).',
    intraFullNote: (count) => `${toPersianDigits(String(count))} نقطهٔ تغییر ثبت شده است`,
    replayBtn: (n) => `پخش ۲بعدی · راند ${toPersianDigits(String(n))}`,
    eventStart: 'شروع راند',
    eventRoundEnd: 'پایان راند',
    eventBombPlanted: 'کارگذاری بمب',
    eventBombDefused: 'خنثی‌سازی بمب',
    eventKill: 'کیل / حذف',
    eventTime: (s) => `${s} ثانیه`,
    aliveState: (ct, tCount, planted) => `${toPersianDigits(String(ct))} به ${toPersianDigits(String(tCount))}${planted ? ' · بمب' : ''}`,
    legendPos: '+Swing (افزایش شانس برد)',
    legendNeg: '−Swing (افت شانس برد)',
    legendCurve: 'احتمال برد (۰٪ تا ۱۰۰٪)',
    legendTurning: 'نقطهٔ چرخش',
    hint: 'برای مشاهدهٔ منحنی درون راند و پرش به پخش ۲بعدی، روی ستون هر راند کلیک یا لمس کنید.',
    emptyTitle: 'دادهٔ Round Swing برای این مسابقه موجود نیست',
    emptyDesc: 'این مسابقه پیش از افزوده‌شدن مدل احتمال برد تحلیل شده است. نبود داده با صفر جعلی پر نمی‌شود.',
    missingValue: 'بدون داده',
    factorsGroupLabel: 'عوامل مؤثر در احتمال برد',
    factorManpower: (state) => `نفرات: ${state}`,
    factorManpowerBase: (state, pct) => `نفرات: ${state} (پایه ${pct}٪)`,
    factorClockC4: (s) => `بمب C4: ${s} ثانیه`,
    factorClockRound: (s) => `زمان راند: ${s} ثانیه`,
    factorClockBomb: 'وضعیت بمب: پلنت‌شده',
    factorClockNormal: 'زمان راند: عادی',
    factorEcon: (val) => `اقتصاد: ${val}`,
    factorEconBalanced: 'اقتصاد: متعادل',
    factorHp: (my, enemy) => `HP: ${my} در برابر ${enemy}`,
    factorKitYes: 'کیت دیفیوز: دارد',
    factorKitNo: 'بدون کیت دیفیوز',
    factorMap: (val) => `تعادل مپ: ${val}`,
    factorBuyTier: (tier) => `خرید: ${tier}`,
    teamObjectiveNote: 'آبجکتیو تیمی: تغییر شانس برد (ΔP) پلنت/دیفیوز نشانگر اجرای گروهی است (با حفظ ثبات جمع راند).',
  },
});

const BARS_VB_W = 640;
const BARS_VB_H = 224;
const BARS_PAD_TOP = 20;
const BARS_PAD_RIGHT = 18;
const BARS_PAD_BOTTOM = 32;
const BARS_PAD_LEFT = 54;
const BARS_PLOT_W = BARS_VB_W - BARS_PAD_LEFT - BARS_PAD_RIGHT;
const BARS_PLOT_H = BARS_VB_H - BARS_PAD_TOP - BARS_PAD_BOTTOM;

const WP_VB_W = 640;
const WP_VB_H = 196;
const WP_PAD_TOP = 18;
const WP_PAD_RIGHT = 20;
const WP_PAD_BOTTOM = 32;
const WP_PAD_LEFT = 50;
const WP_PLOT_W = WP_VB_W - WP_PAD_LEFT - WP_PAD_RIGHT;
const WP_PLOT_H = WP_VB_H - WP_PAD_TOP - WP_PAD_BOTTOM;

let swingInstanceSeq = 0;

function copyText(locale, key, fallback, vars = {}) {
  const safeLocale = locale === 'fa' ? 'fa' : 'en';
  if (typeof getLocale === 'function' && getLocale() === safeLocale) {
    const resolved = t(key, vars, '');
    if (resolved && resolved !== key) return resolved;
  }
  return fallback;
}

function sanitizeId(raw) {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleaned) return cleaned.slice(0, 40);
  swingInstanceSeq += 1;
  return `sw${swingInstanceSeq}`;
}

function toFiniteNumber(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function round1(val) {
  const n = Math.round(Number(val) * 10) / 10;
  return Object.is(n, -0) ? 0 : n;
}

function normalizeSide(val) {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'CT' || s === 'COUNTERTERRORIST' || s === 'COUNTER-TERRORIST' || s === '3') return 'CT';
  if (s === 'T' || s === 'TERRORIST' || s === '2') return 'T';
  return null;
}

function flipSide(side) {
  if (side === 'CT') return 'T';
  if (side === 'T') return 'CT';
  return null;
}

function formatNumber(value, locale, decimals = 1) {
  const n = toFiniteNumber(value);
  if (n === null) return '—';
  const factor = Math.pow(10, Math.max(0, decimals));
  const rounded = Math.round(n * factor) / factor;
  const fixed = decimals > 0 ? rounded.toFixed(decimals).replace(/\.0+$/, '') : String(Math.round(rounded));
  const joined = fixed;
  return locale === 'fa' ? toPersianDigits(joined) : joined;
}

function formatPctValue(value, locale, decimals = 1) {
  const n = toFiniteNumber(value);
  if (n === null) return '—';
  const numStr = formatNumber(n, locale, decimals);
  return locale === 'fa' ? `${numStr}٪` : `${numStr}%`;
}

function formatSignedSwing(value, locale, decimals = 1) {
  const n = toFiniteNumber(value);
  if (n === null) return '—';
  const abs = Math.abs(n);
  if (abs < 0.05) {
    return formatPctValue(0, locale, decimals);
  }
  const sign = n > 0 ? '+' : '−';
  return `${sign}${formatPctValue(abs, locale, decimals)}`;
}

function normalizeRoundNumber(r, fallbackIdx = 0) {
  const direct = toFiniteNumber(r?.round_number ?? r?.roundNumber ?? r?.number);
  if (direct !== null && direct >= 1) return Math.round(direct);
  const idMatch = String(r?.round_id || '').match(/(\d+)/);
  if (idMatch) {
    const parsed = Number(idMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 1) return parsed;
  }
  return fallbackIdx + 1;
}

function normalizePlayerIdKey(id) {
  const raw = String(id || '').trim();
  if (!raw) return '';
  return raw;
}

function lookupPlayerSwing(playerSwings, focusPlayerId) {
  if (!playerSwings || typeof playerSwings !== 'object' || !focusPlayerId) return null;
  const raw = normalizePlayerIdKey(focusPlayerId);
  if (!raw) return null;
  const candidates = [raw];
  if (raw.startsWith('steam:')) candidates.push(raw.slice(6));
  else candidates.push(`steam:${raw}`);
  for (const key of candidates) {
    if (key in playerSwings) {
      const val = toFiniteNumber(playerSwings[key]);
      if (val !== null) return round1(val);
    }
  }
  // If deep round has player_swings map without a key for this player,
  // they had 0 win-probability swing delta in that round.
  return 0;
}

function resolveNameFromMap(playerNames, playerId) {
  if (!playerNames || typeof playerNames !== 'object' || !playerId) return '';
  const raw = String(playerId).trim();
  if (!raw) return '';
  const stripped = raw.replace(/^steam:/i, '');
  if (typeof playerNames.get === 'function') {
    return String(playerNames.get(raw) || playerNames.get(stripped) || '').trim();
  }
  return String(playerNames[raw] || playerNames[stripped] || '').trim();
}

function buildPlayerNamesMap(input) {
  const map = {};
  const addPlayerList = (list) => {
    if (!Array.isArray(list)) return;
    for (const p of list) {
      if (!p || typeof p !== 'object') continue;
      const name = String(p.display_name || p.name || '').trim();
      if (!name) continue;
      const pid = String(p.player_id || '').trim();
      const sid = String(p.steam_id || p.steamid || '').replace(/^steam:/i, '').trim();
      if (pid) map[pid] = name;
      if (sid) {
        map[sid] = name;
        map[`steam:${sid}`] = name;
      }
    }
  };

  if (input && typeof input === 'object' && !Array.isArray(input)) {
    addPlayerList(input.overviewDoc?.players);
    addPlayerList(input.deepDoc?.players);
    addPlayerList(input.players);
    const custom = input.playerNames || input.playerNamesById;
    if (custom && typeof custom === 'object') {
      if (typeof custom.entries === 'function') {
        for (const [k, v] of custom.entries()) {
          if (k && v) map[String(k)] = String(v);
        }
      } else {
        for (const [k, v] of Object.entries(custom)) {
          if (k && v) map[String(k)] = String(v);
        }
      }
    }
  }
  return map;
}

/**
 * Normalizes an intra-round Win-Probability timeline array (0%..100%)
 * or synthesizes a minimal summary curve from overview `round_swing` when `deep.json` is not loaded.
 */
export function normalizeWinProbTimeline(roundOrTimeline, options = {}) {
  const viewSide = normalizeSide(options.viewSide) || 'CT';
  const playerNames = options.playerNames || {};
  const rawTimeline = Array.isArray(roundOrTimeline)
    ? roundOrTimeline
    : Array.isArray(roundOrTimeline?.win_prob_timeline)
      ? roundOrTimeline.win_prob_timeline
      : null;

  const roundSwing = !Array.isArray(roundOrTimeline) && roundOrTimeline && typeof roundOrTimeline === 'object'
    ? (roundOrTimeline.round_swing && typeof roundOrTimeline.round_swing === 'object' ? roundOrTimeline.round_swing : null)
    : null;

  const keyEvents = Array.isArray(roundSwing?.key_events) ? roundSwing.key_events : [];
  const keyEventById = new Map();
  const keyEventByTick = new Map();
  for (const ev of keyEvents) {
    if (!ev || typeof ev !== 'object') continue;
    if (ev.event_id) keyEventById.set(String(ev.event_id), ev);
    const tick = toFiniteNumber(ev.tick);
    if (tick !== null && !keyEventByTick.has(Math.round(tick))) {
      keyEventByTick.set(Math.round(tick), ev);
    }
  }

  let points = [];
  let isSummaryFallback = false;

  if (rawTimeline && rawTimeline.length > 0) {
    for (let i = 0; i < rawTimeline.length; i += 1) {
      const pt = rawTimeline[i];
      if (!pt || typeof pt !== 'object') continue;
      const ctProb = toFiniteNumber(pt.ct_win_prob_pct ?? pt.ctProbPct);
      const tProbRaw = toFiniteNumber(pt.t_win_prob_pct ?? pt.tProbPct);
      const winProbCt = ctProb !== null ? Math.max(0, Math.min(100, ctProb)) : (tProbRaw !== null ? Math.max(0, Math.min(100, 100 - tProbRaw)) : null);
      if (winProbCt === null) continue;
      const winProbT = tProbRaw !== null ? Math.max(0, Math.min(100, tProbRaw)) : round1(100 - winProbCt);
      const viewProb = viewSide === 'T' ? winProbT : winProbCt;

      const tick = toFiniteNumber(pt.tick);
      const elapsedSec = toFiniteNumber(pt.elapsed_seconds ?? pt.elapsedSec);
      const evId = pt.event_id ? String(pt.event_id) : null;
      const matchedEv = (evId && keyEventById.get(evId)) || (tick !== null ? keyEventByTick.get(Math.round(tick)) : null) || null;

      const deltaCt = toFiniteNumber(pt.delta_ct_pct);
      let deltaView = deltaCt !== null ? (viewSide === 'T' ? -deltaCt : deltaCt) : null;
      if (deltaView === null && points.length > 0) {
        deltaView = round1(viewProb - points[points.length - 1].viewProbPct);
      }

      let eventType = matchedEv?.event_type ? String(matchedEv.event_type) : null;
      if (!eventType && i === 0) eventType = 'start';
      else if (!eventType && (winProbCt === 0 || winProbCt === 100)) eventType = 'round_end';

      const actorName = resolveNameFromMap(playerNames, matchedEv?.actor_id);
      const victimName = resolveNameFromMap(playerNames, matchedEv?.victim_id);

      const rawFactors = pt.factors && typeof pt.factors === 'object' ? pt.factors : null;

      points.push({
        index: points.length,
        tick: tick !== null ? Math.max(0, Math.round(tick)) : null,
        elapsedSec: elapsedSec !== null ? Math.max(0, round1(elapsedSec)) : null,
        eventId: evId,
        eventType,
        actorSide: normalizeSide(matchedEv?.side),
        actorName,
        victimName,
        aliveCt: toFiniteNumber(pt.alive_ct),
        aliveT: toFiniteNumber(pt.alive_t),
        bombPlanted: Boolean(pt.bomb_planted),
        ctProbPct: round1(winProbCt),
        tProbPct: round1(winProbT),
        viewProbPct: round1(viewProb),
        deltaViewPct: deltaView !== null ? round1(deltaView) : 0,
        factors: rawFactors,
      });
    }
  } else if (roundSwing) {
    const startCt = toFiniteNumber(roundSwing.start_ct_prob_pct);
    const endCt = toFiniteNumber(roundSwing.end_ct_prob_pct);
    if (startCt !== null && endCt !== null) {
      isSummaryFallback = true;
      const startView = viewSide === 'T' ? round1(100 - startCt) : round1(startCt);
      const endView = viewSide === 'T' ? round1(100 - endCt) : round1(endCt);

      points.push({
        index: 0,
        tick: null,
        elapsedSec: 0,
        eventId: null,
        eventType: 'start',
        actorSide: null,
        actorName: '',
        victimName: '',
        aliveCt: 5,
        aliveT: 5,
        bombPlanted: false,
        ctProbPct: round1(startCt),
        tProbPct: round1(100 - startCt),
        viewProbPct: startView,
        deltaViewPct: 0,
      });

      const sortedEvs = [...keyEvents].sort((a, b) => (Number(a?.tick || 0) - Number(b?.tick || 0)));
      const roundDur = toFiniteNumber(roundOrTimeline?.duration_seconds) || 60;
      sortedEvs.forEach((ev, idx) => {
        const pAfterRaw = toFiniteNumber(ev?.prob_after_pct);
        if (pAfterRaw === null) return;
        const evSide = normalizeSide(ev?.side) || 'CT';
        const ctProb = evSide === 'T' ? round1(100 - pAfterRaw) : round1(pAfterRaw);
        const tProb = round1(100 - ctProb);
        const viewProb = viewSide === 'T' ? tProb : ctProb;
        const prevView = points[points.length - 1].viewProbPct;
        const approxElapsed = round1(((idx + 1) / (sortedEvs.length + 1)) * roundDur);
        points.push({
          index: points.length,
          tick: toFiniteNumber(ev?.tick),
          elapsedSec: approxElapsed,
          eventId: ev?.event_id ? String(ev.event_id) : null,
          eventType: ev?.event_type ? String(ev.event_type) : 'kill',
          actorSide: evSide,
          actorName: resolveNameFromMap(playerNames, ev?.actor_id),
          victimName: resolveNameFromMap(playerNames, ev?.victim_id),
          aliveCt: toFiniteNumber(ev?.alive_ct),
          aliveT: toFiniteNumber(ev?.alive_t),
          bombPlanted: Boolean(ev?.bomb_planted),
          ctProbPct: ctProb,
          tProbPct: tProb,
          viewProbPct: viewProb,
          deltaViewPct: round1(viewProb - prevView),
        });
      });

      const lastView = points[points.length - 1].viewProbPct;
      if (Math.abs(endView - lastView) > 0.05 || points.length === 1) {
        points.push({
          index: points.length,
          tick: null,
          elapsedSec: roundDur,
          eventId: null,
          eventType: 'round_end',
          actorSide: null,
          actorName: '',
          victimName: '',
          aliveCt: null,
          aliveT: null,
          bombPlanted: false,
          ctProbPct: round1(endCt),
          tProbPct: round1(100 - endCt),
          viewProbPct: endView,
          deltaViewPct: round1(endView - lastView),
        });
      }
    }
  }

  const hasElapsed = points.some((p) => p.elapsedSec !== null);
  const maxElapsed = hasElapsed
    ? Math.max(15, ...points.map((p) => p.elapsedSec || 0))
    : Math.max(1, points.length - 1);

  points = points.map((p, idx) => ({
    ...p,
    index: idx,
    xRatio: points.length <= 1
      ? 0.5
      : hasElapsed && p.elapsedSec !== null
        ? Math.max(0, Math.min(1, p.elapsedSec / maxElapsed))
        : idx / (points.length - 1),
  }));

  return {
    viewSide,
    hasTimeline: points.length > 0,
    isSummaryFallback,
    pointCount: points.length,
    minTimeSec: 0,
    maxTimeSec: hasElapsed ? round1(maxElapsed) : null,
    startPct: points.length ? points[0].viewProbPct : null,
    endPct: points.length ? points[points.length - 1].viewProbPct : null,
    points,
  };
}

/**
 * Normalizes match rounds (from overviewDoc + optional deepDoc or direct round array)
 * into a unified, null-safe dataset for Swing bars and intra-round Win-Prob curves.
 */
export function normalizeSwingRounds(input, options = {}) {
  const perspectiveOpt = ['focus', 'ct', 't'].includes(String(options?.perspective || '').toLowerCase())
    ? String(options.perspective).toLowerCase()
    : 'focus';
  const requestedMode = SWING_MODES.includes(options?.mode) ? options.mode : 'team';
  const includeKnife = Boolean(options?.includeKnife);

  const isObj = input && typeof input === 'object' && !Array.isArray(input);
  const overviewRounds = Array.isArray(input)
    ? input
    : isObj && Array.isArray(input.overviewDoc?.rounds)
      ? input.overviewDoc.rounds
      : isObj && Array.isArray(input.rounds)
        ? input.rounds
        : [];
  const deepRoundsRaw = isObj && Array.isArray(input.deepDoc?.rounds)
    ? input.deepDoc.rounds
    : isObj && Array.isArray(input.deepRounds)
      ? input.deepRounds
      : [];

  const focusPlayer = options?.focusPlayer || (isObj ? input.focusPlayer : null) || null;
  const focusTeamId = String(
    options?.focusTeamId ??
    (isObj ? input.focusTeamId : '') ??
    focusPlayer?.team_id ??
    ''
  ).trim();
  const focusPlayerId = String(
    options?.focusPlayerId ??
    (isObj ? input.focusPlayerId : '') ??
    focusPlayer?.player_id ??
    (focusPlayer?.steam_id ? `steam:${String(focusPlayer.steam_id).replace(/^steam:/i, '')}` : '')
  ).trim();

  const playerNames = buildPlayerNamesMap(input);

  const deepByRoundNum = new Map();
  deepRoundsRaw.forEach((dr, idx) => {
    if (!dr || typeof dr !== 'object') return;
    const num = normalizeRoundNumber(dr, idx);
    deepByRoundNum.set(num, dr);
  });

  const baseRounds = overviewRounds.length > 0 ? overviewRounds : deepRoundsRaw;
  const mergedRounds = baseRounds
    .filter((r) => {
      if (!r || typeof r !== 'object') return false;
      const isOverviewKnife = r.is_knife_round === true || r.phase === 'knife' || (r.half === null && /^phase:\s*knife\b/i.test(String(r.round_summary || '')));
      const drMatch = deepByRoundNum.get(normalizeRoundNumber(r, 0));
      const isDeepKnife = drMatch?.phase === 'knife' || drMatch?.is_knife_round === true;
      if (!includeKnife && (isOverviewKnife || isDeepKnife)) return false;
      return true;
    })
    .map((r, idx) => {
      const roundNumber = normalizeRoundNumber(r, idx);
      const dr = deepByRoundNum.get(roundNumber) || null;
      const sideByTeam = r.side_by_team || dr?.side_by_team || null;
      const winnerSide = normalizeSide(r.winner_side ?? dr?.outcome?.winner_side);
      const winnerTeamId = String(r.winner_team_id ?? dr?.outcome?.winner_team_id ?? '').trim();

      let viewSide = null;
      if (perspectiveOpt === 'ct') viewSide = 'CT';
      else if (perspectiveOpt === 't') viewSide = 'T';
      else {
        viewSide = normalizeSide(r.focus_side ?? r.player_side);
        if (!viewSide && focusTeamId && sideByTeam && sideByTeam[focusTeamId]) {
          viewSide = normalizeSide(sideByTeam[focusTeamId]);
        }
        if (!viewSide && focusTeamId && winnerTeamId && winnerSide) {
          viewSide = winnerTeamId === focusTeamId ? winnerSide : flipSide(winnerSide);
        }
      }
      const effectiveViewSide = viewSide || 'CT';

      const rs = (dr?.round_swing && typeof dr.round_swing === 'object')
        ? dr.round_swing
        : (r.round_swing && typeof r.round_swing === 'object' ? r.round_swing : null);

      const directSwing = toFiniteNumber(r.swing_pct ?? r.swingPct);
      const ctSwing = toFiniteNumber(rs?.ct_swing_total ?? r.ct_swing_total);
      const tSwing = toFiniteNumber(rs?.t_swing_total ?? r.t_swing_total);
      const teamSwingPct = directSwing !== null
        ? round1(directSwing)
        : (effectiveViewSide === 'T' ? (tSwing !== null ? round1(tSwing) : (ctSwing !== null ? round1(-ctSwing) : null)) : (ctSwing !== null ? round1(ctSwing) : null));

      const hasPlayerMap = Boolean(rs?.player_swings && typeof rs.player_swings === 'object');
      const playerSwingPct = hasPlayerMap ? lookupPlayerSwing(rs.player_swings, focusPlayerId) : toFiniteNumber(r.player_swing_pct ?? r.playerSwingPct);

      const keyEvents = Array.isArray(rs?.key_events) ? rs.key_events : [];
      let topEvent = null;
      if (keyEvents.length > 0) {
        topEvent = [...keyEvents].sort((a, b) => Math.abs(Number(b?.swing_pct || 0)) - Math.abs(Number(a?.swing_pct || 0)))[0];
      }

      const timeline = normalizeWinProbTimeline(
        {
          win_prob_timeline: dr?.win_prob_timeline ?? r.win_prob_timeline ?? null,
          round_swing: rs,
          duration_seconds: r.duration_seconds ?? dr?.boundaries?.duration_seconds_live ?? null,
        },
        { viewSide: effectiveViewSide, playerNames }
      );

      const startProbPct = timeline.startPct !== null
        ? timeline.startPct
        : toFiniteNumber(rs?.start_ct_prob_pct) !== null
          ? round1(effectiveViewSide === 'T' ? 100 - Number(rs.start_ct_prob_pct) : Number(rs.start_ct_prob_pct))
          : null;
      const endProbPct = timeline.endPct !== null
        ? timeline.endPct
        : toFiniteNumber(rs?.end_ct_prob_pct) !== null
          ? round1(effectiveViewSide === 'T' ? 100 - Number(rs.end_ct_prob_pct) : Number(rs.end_ct_prob_pct))
          : null;

      const won = viewSide && winnerSide ? viewSide === winnerSide : (winnerSide ? winnerSide === effectiveViewSide : null);
      const startTick = toFiniteNumber(r.start_tick ?? dr?.boundaries?.freeze_start_tick);
      const liveStartTick = toFiniteNumber(r.live_start_tick ?? dr?.boundaries?.live_start_tick ?? startTick);

      const econTags = r.economy_tag_by_team && typeof r.economy_tag_by_team === 'object'
        ? r.economy_tag_by_team
        : (dr?.economy_tag_by_team && typeof dr.economy_tag_by_team === 'object' ? dr.economy_tag_by_team : null);
      const focusBuyTier = focusTeamId && econTags?.[focusTeamId] ? String(econTags[focusTeamId]) : null;

      return {
        index: idx,
        roundId: String(r.round_id || dr?.round_id || `r_${roundNumber}`),
        roundNumber,
        half: toFiniteNumber(r.half),
        viewSide: effectiveViewSide,
        perspectiveResolved: Boolean(viewSide),
        winnerSide,
        won,
        startTick: startTick !== null ? Math.round(startTick) : null,
        liveStartTick: liveStartTick !== null ? Math.round(liveStartTick) : null,
        durationSeconds: toFiniteNumber(r.duration_seconds ?? dr?.boundaries?.duration_seconds_live),
        teamSwingPct,
        playerSwingPct: playerSwingPct !== null ? round1(playerSwingPct) : null,
        ctSwingPct: ctSwing !== null ? round1(ctSwing) : null,
        tSwingPct: tSwing !== null ? round1(tSwing) : null,
        startProbPct,
        endProbPct,
        focusBuyTier,
        isTurningPoint: Boolean(r.is_turning_point),
        turningPointReason: String(r.turning_point_reason || '').trim(),
        topEvent: topEvent
          ? {
            eventId: topEvent.event_id ? String(topEvent.event_id) : null,
            eventType: String(topEvent.event_type || 'kill'),
            side: normalizeSide(topEvent.side),
            swingPct: toFiniteNumber(topEvent.swing_pct),
            actorName: resolveNameFromMap(playerNames, topEvent.actor_id),
            victimName: resolveNameFromMap(playerNames, topEvent.victim_id),
            tick: toFiniteNumber(topEvent.tick),
          }
          : null,
        timeline,
      };
    })
    .sort((a, b) => a.roundNumber - b.roundNumber)
    .map((r, idx) => ({ ...r, index: idx }));

  const hasPlayerBreakdown = Boolean(focusPlayerId) && mergedRounds.some((r) => r.playerSwingPct !== null);
  const activeMode = requestedMode === 'player' && hasPlayerBreakdown ? 'player' : 'team';

  const rounds = mergedRounds.map((r) => {
    const swingPct = activeMode === 'player' ? r.playerSwingPct : r.teamSwingPct;
    return {
      ...r,
      swingPct,
      isValid: swingPct !== null,
    };
  });

  const validRounds = rounds.filter((r) => r.isValid);
  const validCount = validRounds.length;
  const totalCount = rounds.length;
  const hasData = validCount > 0 || rounds.some((r) => r.timeline.hasTimeline);

  let maxAbsSwing = 50;
  let totalSwing = null;
  let avgSwing = null;
  let bestRound = null;
  let worstRound = null;

  if (validCount > 0) {
    const vals = validRounds.map((r) => r.swingPct);
    const rawMax = Math.max(...vals.map((v) => Math.abs(v)));
    maxAbsSwing = rawMax > 75 ? 100 : rawMax > 45 ? 80 : rawMax > 20 ? 50 : 25;
    totalSwing = round1(vals.reduce((acc, v) => acc + v, 0));
    avgSwing = round1(totalSwing / validCount);
    bestRound = [...validRounds].sort((a, b) => b.swingPct - a.swingPct)[0];
    worstRound = [...validRounds].sort((a, b) => a.swingPct - b.swingPct)[0];
  }

  return {
    mode: activeMode,
    perspective: perspectiveOpt,
    focusTeamId,
    focusPlayerId,
    hasPlayerBreakdown,
    totalCount,
    validCount,
    hasData,
    maxAbsSwing,
    totalSwing,
    avgSwing,
    bestRound,
    worstRound,
    rounds,
  };
}

function formatEventTypeLabel(eventType, locale, dict) {
  switch (eventType) {
    case 'bomb_planted':
      return copyText(locale, 'swingChart.eventBombPlanted', dict.eventBombPlanted);
    case 'bomb_defused':
      return copyText(locale, 'swingChart.eventBombDefused', dict.eventBombDefused);
    case 'round_end':
      return copyText(locale, 'swingChart.eventRoundEnd', dict.eventRoundEnd);
    case 'start':
      return copyText(locale, 'swingChart.eventStart', dict.eventStart);
    default:
      return copyText(locale, 'swingChart.eventKill', dict.eventKill);
  }
}

function formatBuyTierDisplay(tierRaw, locale) {
  const key = String(tierRaw || '').trim().toLowerCase();
  const labels = locale === 'fa'
    ? { full_buy: 'فول‌بای', half_buy: 'نیم‌بای', force: 'فورس', eco: 'اکو', pistol: 'پیستول' }
    : { full_buy: 'Full Buy', half_buy: 'Half Buy', force: 'Force', eco: 'Eco', pistol: 'Pistol' };
  return labels[key] || tierRaw;
}

/**
 * Extracts transparent, perspective-aligned driver badges (manpower, bomb/clock, economy, HP/kit, map bias)
 * plus optional team-objective note for bomb plant/defuse events.
 */
export function buildWinProbFactorChips(ctx = {}, locale = 'en', dict = SWING_COPY[locale === 'fa' ? 'fa' : 'en']) {
  const safeLocale = locale === 'fa' ? 'fa' : 'en';
  const safeDict = dict || SWING_COPY[safeLocale];
  const viewSide = normalizeSide(ctx.viewSide) || 'CT';
  const viewSign = viewSide === 'T' ? -1 : 1;
  const f = ctx.factors && typeof ctx.factors === 'object' ? ctx.factors : null;
  const chips = [];

  const aliveCt = toFiniteNumber(ctx.aliveCt);
  const aliveT = toFiniteNumber(ctx.aliveT);
  if (aliveCt !== null && aliveT !== null) {
    const myAlive = viewSide === 'T' ? aliveT : aliveCt;
    const enemyAlive = viewSide === 'T' ? aliveCt : aliveT;
    const myDisp = formatNumber(myAlive, safeLocale, 0);
    const enemyDisp = formatNumber(enemyAlive, safeLocale, 0);
    const stateStr = `${myDisp}v${enemyDisp}`;
    const baseCt = toFiniteNumber(f?.base_ct_pct);
    const baseView = baseCt !== null ? round1(viewSide === 'T' ? 100 - baseCt : baseCt) : null;
    const manText = baseView !== null
      ? copyText(
          safeLocale,
          'swingChart.factorManpowerBase',
          safeDict.factorManpowerBase(stateStr, formatNumber(baseView, safeLocale, 0)),
          { state: stateStr, pct: formatNumber(baseView, safeLocale, 0) }
        )
      : copyText(safeLocale, 'swingChart.factorManpower', safeDict.factorManpower(stateStr), { state: stateStr });
    const tone = myAlive > enemyAlive ? 'pos' : myAlive < enemyAlive ? 'neg' : 'neutral';
    chips.push({ key: 'manpower', text: manText, tone });
  }

  const timePctView = f && toFiniteNumber(f.time_pct) !== null ? round1(Number(f.time_pct) * viewSign) : null;
  const c4Left = toFiniteNumber(f?.c4_time_remaining_sec);
  const roundLeft = toFiniteNumber(f?.round_time_remaining_sec);
  if (ctx.bombPlanted) {
    if (c4Left !== null) {
      const sDisp = formatNumber(c4Left, safeLocale, 1);
      const baseLbl = copyText(safeLocale, 'swingChart.factorClockC4', safeDict.factorClockC4(sDisp), { s: sDisp });
      const adjTxt = timePctView !== null && Math.abs(timePctView) >= 0.5 ? ` (${formatSignedSwing(timePctView, safeLocale, 1)})` : '';
      const tone = timePctView !== null && Math.abs(timePctView) >= 0.5
        ? (timePctView > 0 ? 'pos' : 'neg')
        : 'warn';
      chips.push({ key: 'clock', text: `${baseLbl}${adjTxt}`, tone });
    } else {
      chips.push({
        key: 'clock',
        text: copyText(safeLocale, 'swingChart.factorClockBomb', safeDict.factorClockBomb),
        tone: 'warn',
      });
    }
  } else if (roundLeft !== null) {
    if (roundLeft < 35 || (timePctView !== null && Math.abs(timePctView) >= 0.5)) {
      const sDisp = formatNumber(roundLeft, safeLocale, 1);
      const baseLbl = copyText(safeLocale, 'swingChart.factorClockRound', safeDict.factorClockRound(sDisp), { s: sDisp });
      const adjTxt = timePctView !== null && Math.abs(timePctView) >= 0.5 ? ` (${formatSignedSwing(timePctView, safeLocale, 1)})` : '';
      const tone = timePctView !== null && Math.abs(timePctView) >= 0.5 ? (timePctView > 0 ? 'pos' : 'neg') : 'neutral';
      chips.push({ key: 'clock', text: `${baseLbl}${adjTxt}`, tone });
    } else if (ctx.eventType === 'start') {
      chips.push({
        key: 'clock',
        text: copyText(safeLocale, 'swingChart.factorClockNormal', safeDict.factorClockNormal),
        tone: 'neutral',
      });
    }
  }

  const econView = f && toFiniteNumber(f.econ_pct) !== null ? round1(Number(f.econ_pct) * viewSign) : null;
  if (econView !== null && Math.abs(econView) >= 0.5) {
    const valStr = formatSignedSwing(econView, safeLocale, 1);
    chips.push({
      key: 'econ',
      text: copyText(safeLocale, 'swingChart.factorEcon', safeDict.factorEcon(valStr), { val: valStr }),
      tone: econView > 0 ? 'pos' : 'neg',
    });
  } else if (ctx.buyTier) {
    const tierTxt = formatBuyTierDisplay(ctx.buyTier, safeLocale);
    chips.push({
      key: 'econ',
      text: copyText(safeLocale, 'swingChart.factorBuyTier', safeDict.factorBuyTier(tierTxt), { tier: tierTxt }),
      tone: 'neutral',
    });
  } else if (econView === 0 && ctx.eventType === 'start') {
    chips.push({
      key: 'econ',
      text: copyText(safeLocale, 'swingChart.factorEconBalanced', safeDict.factorEconBalanced),
      tone: 'neutral',
    });
  }

  const ctHp = toFiniteNumber(f?.ct_hp_total);
  const tHp = toFiniteNumber(f?.t_hp_total);
  const hpView = f && toFiniteNumber(f.hp_pct) !== null ? round1(Number(f.hp_pct) * viewSign) : null;
  if (ctHp !== null && tHp !== null && (ctHp > 0 || tHp > 0)) {
    const myHp = viewSide === 'T' ? tHp : ctHp;
    const enemyHp = viewSide === 'T' ? ctHp : tHp;
    const myHpStr = formatNumber(myHp, safeLocale, 0);
    const enHpStr = formatNumber(enemyHp, safeLocale, 0);
    const hpBase = copyText(safeLocale, 'swingChart.factorHp', safeDict.factorHp(myHpStr, enHpStr), { my: myHpStr, enemy: enHpStr });
    const adjTxt = hpView !== null && Math.abs(hpView) >= 0.5 ? ` (${formatSignedSwing(hpView, safeLocale, 1)})` : '';
    const tone = hpView !== null && Math.abs(hpView) >= 0.5 ? (hpView > 0 ? 'pos' : 'neg') : 'neutral';
    if (ctx.eventType !== 'start' || Math.abs(hpView || 0) >= 0.5) {
      chips.push({ key: 'hp', text: `${hpBase}${adjTxt}`, tone });
    }
  }

  const kitView = f && toFiniteNumber(f.kit_pct) !== null ? round1(Number(f.kit_pct) * viewSign) : null;
  if (ctx.bombPlanted && f && (f.ct_has_kit === true || f.ct_has_kit === false)) {
    const kitBase = f.ct_has_kit
      ? copyText(safeLocale, 'swingChart.factorKitYes', safeDict.factorKitYes)
      : copyText(safeLocale, 'swingChart.factorKitNo', safeDict.factorKitNo);
    const adjTxt = kitView !== null && Math.abs(kitView) >= 0.5 ? ` (${formatSignedSwing(kitView, safeLocale, 1)})` : '';
    const tone = kitView !== null && Math.abs(kitView) >= 0.5 ? (kitView > 0 ? 'pos' : 'neg') : 'neutral';
    chips.push({ key: 'kit', text: `${kitBase}${adjTxt}`, tone });
  }

  const mapView = f && toFiniteNumber(f.map_bias_pct) !== null ? round1(Number(f.map_bias_pct) * viewSign) : null;
  if (mapView !== null && Math.abs(mapView) >= 0.5) {
    const valStr = formatSignedSwing(mapView, safeLocale, 1);
    chips.push({
      key: 'map',
      text: copyText(safeLocale, 'swingChart.factorMap', safeDict.factorMap(valStr), { val: valStr }),
      tone: mapView > 0 ? 'pos' : 'neg',
    });
  }

  const isObjectiveEvent = ctx.eventType === 'bomb_planted' || ctx.eventType === 'bomb_defused';
  const note = isObjectiveEvent
    ? copyText(safeLocale, 'swingChart.teamObjectiveNote', safeDict.teamObjectiveNote)
    : '';

  return { chips, note };
}

function renderFactorChipsHtml(chips = []) {
  if (!Array.isArray(chips) || !chips.length) return '';
  return chips
    .map((c) => {
      const toneCls = c.tone === 'pos' ? ' is-pos' : c.tone === 'neg' ? ' is-neg' : c.tone === 'warn' ? ' is-warn' : '';
      return `<span class="cs2-swing__factor${toneCls}" data-factor-key="${esc(c.key || '')}">${esc(c.text || '')}</span>`;
    })
    .join('');
}

function buildRoundTooltipRecord(round, locale, dict) {
  const nDisp = locale === 'fa' ? toPersianDigits(String(round.roundNumber)) : round.roundNumber;
  const rLabel = copyText(locale, 'swingChart.roundLabel', dict.roundLabel(round.roundNumber), { n: nDisp });
  const sideText = round.viewSide === 'T' ? copyText(locale, 'swingChart.tSide', dict.tSide) : copyText(locale, 'swingChart.ctSide', dict.ctSide);
  const swingText = round.swingPct !== null
    ? formatSignedSwing(round.swingPct, locale, 1)
    : copyText(locale, 'swingChart.missingValue', dict.missingValue);

  const metaParts = [];
  if (round.startProbPct !== null && round.endProbPct !== null) {
    const sTxt = formatNumber(round.startProbPct, locale, 0);
    const eTxt = formatNumber(round.endProbPct, locale, 0);
    metaParts.push(copyText(locale, 'swingChart.startEndProb', dict.startEndProb(sTxt, eTxt), { start: sTxt, end: eTxt }));
  }
  if (round.playerSwingPct !== null) {
    const pTxt = formatSignedSwing(round.playerSwingPct, locale, 1);
    metaParts.push(copyText(locale, 'swingChart.playerImpactTag', dict.playerImpactTag(pTxt), { value: pTxt }));
  }
  if (round.topEvent) {
    const evLbl = formatEventTypeLabel(round.topEvent.eventType, locale, dict);
    const evNames = round.topEvent.actorName && round.topEvent.victimName
      ? `${round.topEvent.actorName} → ${round.topEvent.victimName}`
      : round.topEvent.actorName || '';
    metaParts.push(evNames ? `${evLbl} (${evNames})` : evLbl);
  }
  if (round.turningPointReason) {
    metaParts.push(round.turningPointReason);
  } else if (round.isTurningPoint) {
    metaParts.push(copyText(locale, 'swingChart.turningPointTag', dict.turningPointTag));
  }

  const pts = Array.isArray(round.timeline?.points) ? round.timeline.points : [];
  const driverPt =
    (round.topEvent?.eventId && pts.find((p) => p.eventId === round.topEvent.eventId)) ||
    (round.topEvent?.tick != null && pts.find((p) => p.tick === Math.round(round.topEvent.tick))) ||
    pts[0] ||
    null;
  const { chips: factors, note } = buildWinProbFactorChips(
    {
      viewSide: round.viewSide,
      aliveCt: driverPt?.aliveCt ?? null,
      aliveT: driverPt?.aliveT ?? null,
      bombPlanted: Boolean(driverPt?.bombPlanted),
      factors: driverPt?.factors || null,
      eventType: round.topEvent?.eventType || driverPt?.eventType || 'start',
      buyTier: round.focusBuyTier || null,
    },
    locale,
    dict
  );

  return {
    roundIndex: round.index,
    roundNumber: round.roundNumber,
    roundId: round.roundId,
    startTick: round.startTick,
    liveStartTick: round.liveStartTick,
    viewSide: round.viewSide,
    focusBuyTier: round.focusBuyTier || null,
    won: round.won,
    winLabel: round.won === true
      ? copyText(locale, 'swingChart.winBadge', dict.winBadge)
      : round.won === false
        ? copyText(locale, 'swingChart.lossBadge', dict.lossBadge)
        : '',
    swingPct: round.swingPct,
    swingText,
    title: `${rLabel} · ${sideText}`,
    meta: metaParts.join(' · '),
    factors,
    note,
    topEvent: round.topEvent
      ? {
          eventType: round.topEvent.eventType || null,
          tick: round.topEvent.tick ?? null,
          elapsedSec: round.topEvent.elapsedSec ?? null,
        }
      : null,
    timeline: round.timeline,
    replayLabel: copyText(locale, 'swingChart.replayBtn', dict.replayBtn(round.roundNumber), { n: nDisp }),
  };
}

function buildEventTooltipRecord(round, pt, locale, dict) {
  const nDisp = locale === 'fa' ? toPersianDigits(String(round.roundNumber)) : round.roundNumber;
  const rLabel = copyText(locale, 'swingChart.roundLabel', dict.roundLabel(round.roundNumber), { n: nDisp });
  const evLabel = formatEventTypeLabel(pt.eventType, locale, dict);
  const parts = [];
  if (pt.elapsedSec !== null) {
    const secStr = formatNumber(pt.elapsedSec, locale, 1);
    parts.push(copyText(locale, 'swingChart.eventTime', dict.eventTime(secStr), { s: secStr }));
  }
  if (pt.aliveCt !== null && pt.aliveT !== null) {
    const ctDisp = locale === 'fa' ? toPersianDigits(String(pt.aliveCt)) : pt.aliveCt;
    const tDisp = locale === 'fa' ? toPersianDigits(String(pt.aliveT)) : pt.aliveT;
    const aliveKey = pt.bombPlanted ? 'swingChart.aliveStateBomb' : 'swingChart.aliveState';
    parts.push(copyText(locale, aliveKey, dict.aliveState(pt.aliveCt, pt.aliveT, pt.bombPlanted), { ct: ctDisp, t: tDisp }));
  }
  if (pt.actorName && pt.victimName) {
    parts.push(`${pt.actorName} → ${pt.victimName}`);
  } else if (pt.actorName) {
    parts.push(pt.actorName);
  }
  if (pt.deltaViewPct !== 0 && pt.eventType !== 'start') {
    parts.push(`ΔP ${formatSignedSwing(pt.deltaViewPct, locale, 1)}`);
  }

  const { chips: factors, note } = buildWinProbFactorChips(
    {
      viewSide: round.viewSide,
      aliveCt: pt.aliveCt,
      aliveT: pt.aliveT,
      bombPlanted: Boolean(pt.bombPlanted),
      factors: pt.factors || null,
      eventType: pt.eventType,
      buyTier: round.focusBuyTier || null,
    },
    locale,
    dict
  );

  return {
    title: `${rLabel} · ${evLabel}`,
    value: formatPctValue(pt.viewProbPct, locale, 1),
    tone: pt.deltaViewPct > 0 ? 'positive' : pt.deltaViewPct < 0 ? 'negative' : 'neutral',
    meta: parts.join(' · '),
    factors,
    note,
  };
}

function buildWinProbSvgMarkup(round, options = {}) {
  const locale = options.locale === 'fa' ? 'fa' : 'en';
  const dict = SWING_COPY[locale];
  const chartId = sanitizeId(options.chartId);
  const timeline = round?.timeline;

  if (!timeline || !timeline.hasTimeline || !timeline.points.length) {
    return `
      <div class="cs2-swing__wp-empty">
        <p>${esc(copyText(locale, 'swingChart.intraEmpty', dict.intraEmpty))}</p>
      </div>`;
  }

  const pts = timeline.points;
  const mapX = (ratio) => WP_PAD_LEFT + Math.max(0, Math.min(1, ratio)) * WP_PLOT_W;
  const mapY = (pct) => WP_PAD_TOP + (1 - Math.max(0, Math.min(100, pct)) / 100) * WP_PLOT_H;

  const coords = pts.map((p) => ({
    ...p,
    x: mapX(p.xRatio),
    y: mapY(p.viewProbPct),
  }));

  const lineD = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(' ');
  const baseY = (WP_PAD_TOP + WP_PLOT_H).toFixed(1);
  const areaD = coords.length >= 2
    ? `${lineD} L${coords[coords.length - 1].x.toFixed(1)},${baseY} L${coords[0].x.toFixed(1)},${baseY} Z`
    : '';

  const gradId = `cs2-sw-wp-grad-${chartId}`;
  const yTicks = [0, 25, 50, 75, 100];
  const yGridHtml = yTicks.map((val) => {
    const y = mapY(val).toFixed(1);
    const isMid = val === 50;
    const lbl = formatPctValue(val, locale, 0);
    return `
      <g>
        <line x1="${WP_PAD_LEFT}" y1="${y}" x2="${WP_VB_W - WP_PAD_RIGHT}" y2="${y}" class="${isMid ? 'cs2-swing__wp-midline' : 'cs2-swing__grid-line'}" />
        <text x="${WP_PAD_LEFT - 8}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end" class="cs2-swing__axis-text">${esc(lbl)}</text>
      </g>`;
  }).join('');

  let xAxisHtml = '';
  if (timeline.maxTimeSec !== null) {
    const maxSec = timeline.maxTimeSec;
    const step = maxSec <= 45 ? 15 : 30;
    const marks = [];
    for (let s = 0; s <= maxSec; s += step) marks.push(s);
    if (marks[marks.length - 1] < maxSec - 4) marks.push(Math.round(maxSec));
    xAxisHtml = marks.map((sec, idx) => {
      const ratio = maxSec > 0 ? sec / maxSec : 0;
      const x = mapX(ratio).toFixed(1);
      const anchor = idx === 0 ? 'start' : (idx === marks.length - 1 ? 'end' : 'middle');
      const lbl = `${formatNumber(sec, locale, 0)}s`;
      return `<text x="${x}" y="${WP_VB_H - 8}" text-anchor="${anchor}" class="cs2-swing__axis-text">${esc(lbl)}</text>`;
    }).join('');
  }

  const defaultEventIdx = Math.max(0, coords.length - 1);
  const nodesHtml = coords.map((pt, idx) => {
    const evLbl = formatEventTypeLabel(pt.eventType, locale, dict);
    const aria = `${evLbl}: ${formatPctValue(pt.viewProbPct, locale, 1)}`;
    const toneColor = pt.eventType === 'bomb_planted'
      ? SWING_COLORS.t
      : pt.eventType === 'bomb_defused'
        ? SWING_COLORS.ct
        : pt.deltaViewPct > 0
          ? SWING_COLORS.positive
          : pt.deltaViewPct < 0
            ? SWING_COLORS.negative
            : SWING_COLORS.ct;

    if (pt.eventType === 'bomb_planted') {
      const s = 5.5;
      const x = pt.x.toFixed(1);
      const y = pt.y.toFixed(1);
      const d = `M${x},${(pt.y - s).toFixed(1)} L${(pt.x + s).toFixed(1)},${y} L${x},${(pt.y + s).toFixed(1)} L${(pt.x - s).toFixed(1)},${y} Z`;
      return `
        <g class="cs2-swing__wp-node${idx === defaultEventIdx ? ' is-active' : ''}" data-wp-event-idx="${idx}" data-wp-x="${x}" tabindex="0" role="button" aria-label="${esc(aria)}">
          <title>${esc(aria)}</title>
          <circle cx="${x}" cy="${y}" r="16" fill="transparent" />
          <path d="${d}" fill="${SWING_COLORS.t}" stroke="#090d11" stroke-width="1.5" />
        </g>`;
    }

    return `
      <g class="cs2-swing__wp-node${idx === defaultEventIdx ? ' is-active' : ''}" data-wp-event-idx="${idx}" data-wp-x="${pt.x.toFixed(1)}" tabindex="0" role="button" aria-label="${esc(aria)}">
        <title>${esc(aria)}</title>
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="16" fill="transparent" />
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${idx === defaultEventIdx ? '5.5' : '4.2'}" fill="#090d11" stroke="${esc(toneColor)}" stroke-width="2" class="cs2-swing__wp-dot-ring" />
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${idx === defaultEventIdx ? '3' : '2.2'}" fill="${esc(toneColor)}" class="cs2-swing__wp-dot" />
      </g>`;
  }).join('');

  return `
    <svg class="cs2-swing__wp-svg" viewBox="0 0 ${WP_VB_W} ${WP_VB_H}" data-swing-wp-svg role="img" aria-label="${esc(copyText(locale, 'swingChart.intraTitle', dict.intraTitle))}" focusable="false">
      <defs>
        <linearGradient id="${esc(gradId)}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${SWING_COLORS.ct}" stop-opacity="0.28" />
          <stop offset="50%" stop-color="${SWING_COLORS.ct}" stop-opacity="0.10" />
          <stop offset="100%" stop-color="${SWING_COLORS.negative}" stop-opacity="0.14" />
        </linearGradient>
      </defs>
      ${yGridHtml}
      ${areaD ? `<path d="${areaD}" fill="url(#${esc(gradId)})" aria-hidden="true" />` : ''}
      ${lineD ? `<path d="${lineD}" fill="none" stroke="${SWING_COLORS.ct}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" class="cs2-swing__wp-line" />` : ''}
      <line x1="${coords[defaultEventIdx].x.toFixed(1)}" y1="${WP_PAD_TOP}" x2="${coords[defaultEventIdx].x.toFixed(1)}" y2="${(WP_PAD_TOP + WP_PLOT_H).toFixed(1)}" class="cs2-swing__crosshair" data-wp-crosshair aria-hidden="true" />
      ${nodesHtml}
      ${xAxisHtml}
    </svg>`;
}

function renderInnerMarkup(input, options = {}) {
  const locale = options?.locale === 'fa' ? 'fa' : (options?.locale === 'en' ? 'en' : getLocale());
  const dict = SWING_COPY[locale];
  const chartId = sanitizeId(options?.chartId);
  const compact = Boolean(options?.compact);
  const showHeader = options?.showHeader !== false;
  const showKpis = options?.showKpis !== false;
  const showWinProbCurve = options?.showWinProbCurve !== false;
  const showReplayButton = options?.showReplayButton !== false;

  const model = normalizeSwingRounds(input, options);
  const title = String(options?.title || copyText(locale, 'swingChart.title', dict.title));
  const subtitle = options?.subtitle !== undefined
    ? String(options.subtitle || '')
    : copyText(locale, 'swingChart.subtitle', dict.subtitle);

  const modeSwitcherHtml = model.hasPlayerBreakdown
    ? `
      <div class="cs2-swing__modes" role="group" aria-label="${esc(copyText(locale, 'swingChart.modeGroupLabel', dict.modeGroupLabel))}">
        <button type="button" class="cs2-swing__mode-btn${model.mode === 'team' ? ' is-active' : ''}" data-swing-mode="team" aria-pressed="${model.mode === 'team' ? 'true' : 'false'}">${esc(copyText(locale, 'swingChart.modeTeam', dict.modeTeam))}</button>
        <button type="button" class="cs2-swing__mode-btn${model.mode === 'player' ? ' is-active' : ''}" data-swing-mode="player" aria-pressed="${model.mode === 'player' ? 'true' : 'false'}">${esc(copyText(locale, 'swingChart.modePlayer', dict.modePlayer))}</button>
      </div>`
    : '';

  const infoAria = locale === 'fa' ? 'راهنمای نوسان راند و احتمال برد' : 'How Round Swing & Win Probability work';
  const headerHtml = showHeader
    ? `
      <header class="cs2-swing__head">
        <div class="cs2-swing__titles">
          <div class="cs2-swing__title-row">
            <h3 class="cs2-swing__title">${esc(title)}</h3>
            <button type="button" class="cs2-info-btn" data-swing-info-btn aria-label="${esc(infoAria)}" title="${esc(infoAria)}">i</button>
          </div>
          ${subtitle ? `<p class="cs2-swing__sub">${esc(subtitle)}</p>` : ''}
        </div>
        ${modeSwitcherHtml}
      </header>`
    : (modeSwitcherHtml ? `<div class="cs2-swing__head">${modeSwitcherHtml}</div>` : '');

  if (!model.hasData) {
    return {
      locale,
      chartId,
      available: false,
      mode: model.mode,
      activeRoundNumber: null,
      payload: { locale, chartId, mode: model.mode, activeRoundNumber: null, rounds: [] },
      html: `
        ${headerHtml}
        <div class="cs2-swing__empty" data-swing-empty="unavailable">
          <div class="cs2-swing__empty-art dir-ltr" aria-hidden="true">
            <svg viewBox="0 0 220 76" class="cs2-swing__empty-svg" focusable="false">
              <line x1="8" y1="38" x2="212" y2="38" stroke="rgba(148,163,184,0.28)" stroke-dasharray="4 4" />
              <rect x="20" y="18" width="12" height="20" rx="2" fill="rgba(200,243,107,0.22)" />
              <rect x="44" y="38" width="12" height="22" rx="2" fill="rgba(255,98,105,0.22)" />
              <rect x="68" y="12" width="12" height="26" rx="2" fill="rgba(200,243,107,0.22)" />
              <rect x="92" y="38" width="12" height="16" rx="2" fill="rgba(255,98,105,0.22)" />
              <rect x="116" y="22" width="12" height="16" rx="2" fill="rgba(200,243,107,0.22)" />
              <rect x="140" y="38" width="12" height="24" rx="2" fill="rgba(255,98,105,0.22)" />
            </svg>
          </div>
          <div class="cs2-swing__empty-copy">
            <strong class="cs2-swing__empty-title">${esc(String(options?.emptyTitle || copyText(locale, 'swingChart.emptyTitle', dict.emptyTitle)))}</strong>
            <p class="cs2-swing__empty-desc">${esc(String(options?.emptyDesc || copyText(locale, 'swingChart.emptyDesc', dict.emptyDesc)))}</p>
          </div>
        </div>`,
    };
  }

  const reqActiveNum = toFiniteNumber(options?.activeRoundNumber);
  const initialRound =
    (reqActiveNum !== null && model.rounds.find((r) => r.roundNumber === Math.round(reqActiveNum))) ||
    model.rounds.find((r) => r.isTurningPoint && r.isValid) ||
    model.bestRound ||
    model.rounds.find((r) => r.isValid) ||
    model.rounds[0];

  const activeRoundIndex = initialRound ? initialRound.index : 0;
  const zeroY = BARS_PAD_TOP + BARS_PLOT_H / 2;
  const halfH = BARS_PLOT_H / 2;
  const yMax = model.maxAbsSwing;
  const yScale = (pct) => {
    const clamped = Math.max(-yMax, Math.min(yMax, pct));
    return zeroY - (clamped / yMax) * halfH;
  };

  const count = Math.max(1, model.rounds.length);
  const slotW = BARS_PLOT_W / count;
  const barW = Math.max(5, Math.min(26, slotW * 0.64));
  const tickStep = count <= 14 ? 1 : (count <= 24 ? 2 : 3);

  const yLevels = [yMax, yMax / 2, 0, -yMax / 2, -yMax];
  const yGridHtml = yLevels.map((lvl) => {
    const y = yScale(lvl).toFixed(1);
    const isZero = lvl === 0;
    const lbl = isZero ? formatPctValue(0, locale, 0) : formatSignedSwing(lvl, locale, 0);
    return `
      <g>
        <line x1="${BARS_PAD_LEFT}" y1="${y}" x2="${BARS_VB_W - BARS_PAD_RIGHT}" y2="${y}" class="${isZero ? 'cs2-swing__zero-line' : 'cs2-swing__grid-line'}" />
        <text x="${BARS_PAD_LEFT - 8}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end" class="cs2-swing__axis-text">${esc(lbl)}</text>
      </g>`;
  }).join('');

  const tooltipRecords = model.rounds.map((r) => buildRoundTooltipRecord(r, locale, dict));

  const barsHtml = model.rounds.map((r, idx) => {
    const colX = BARS_PAD_LEFT + idx * slotW;
    const cx = colX + slotW / 2;
    const barX = cx - barW / 2;
    const isActive = idx === activeRoundIndex;
    const rec = tooltipRecords[idx];
    const aria = `${rec.title}: ${rec.swingText}`;

    const showXLabel = idx === 0 || idx === count - 1 || r.roundNumber % tickStep === 0 || isActive;
    const xLabelHtml = showXLabel
      ? `<text x="${cx.toFixed(1)}" y="${BARS_VB_H - 10}" text-anchor="middle" class="cs2-swing__axis-text cs2-swing__axis-x${isActive ? ' is-active' : ''}" data-swing-xlabel="${idx}">${esc(formatNumber(r.roundNumber, locale, 0))}</text>`
      : '';

    let barShapeHtml = '';
    if (!r.isValid) {
      barShapeHtml = `<line x1="${(cx - barW * 0.4).toFixed(1)}" y1="${zeroY.toFixed(1)}" x2="${(cx + barW * 0.4).toFixed(1)}" y2="${zeroY.toFixed(1)}" class="cs2-swing__bar-null" />`;
    } else if (Math.abs(r.swingPct) < 0.4) {
      barShapeHtml = `<rect x="${barX.toFixed(1)}" y="${(zeroY - 1.5).toFixed(1)}" width="${barW.toFixed(1)}" height="3" rx="1.5" fill="${SWING_COLORS.neutral}" class="cs2-swing__bar is-flat" />`;
    } else {
      const isPos = r.swingPct > 0;
      const fill = isPos ? SWING_COLORS.positive : SWING_COLORS.negative;
      const yEnd = yScale(r.swingPct);
      const rectY = isPos ? yEnd : zeroY;
      const rectH = Math.max(3, Math.abs(zeroY - yEnd));
      const tpMarker = r.isTurningPoint
        ? `<circle cx="${cx.toFixed(1)}" cy="${(isPos ? rectY - 5 : rectY + rectH + 5).toFixed(1)}" r="2.6" fill="${SWING_COLORS.t}" class="cs2-swing__tp-dot" />`
        : '';
      barShapeHtml = `
        <rect x="${barX.toFixed(1)}" y="${rectY.toFixed(1)}" width="${barW.toFixed(1)}" height="${rectH.toFixed(1)}" rx="2.5" fill="${fill}" class="cs2-swing__bar ${isPos ? 'is-positive' : 'is-negative'}" />
        ${tpMarker}`;
    }

    return `
      <g class="cs2-swing__round-col${isActive ? ' is-active' : ''}${!r.isValid ? ' is-null' : ''}" data-swing-round-idx="${idx}" data-swing-round="${r.roundNumber}" data-swing-valid="${r.isValid ? '1' : '0'}" tabindex="0" role="button" aria-pressed="${isActive ? 'true' : 'false'}" aria-label="${esc(aria)}">
        <title>${esc(aria)}</title>
        <rect x="${colX.toFixed(1)}" y="${BARS_PAD_TOP}" width="${slotW.toFixed(1)}" height="${BARS_PLOT_H}" rx="3" class="cs2-swing__col-bg" />
        ${barShapeHtml}
        ${xLabelHtml}
        <rect x="${colX.toFixed(1)}" y="${BARS_PAD_TOP}" width="${slotW.toFixed(1)}" height="${BARS_PLOT_H + 22}" fill="transparent" class="cs2-swing__bar-hit" />
      </g>`;
  }).join('');

  const barsSvgHtml = `
    <svg class="cs2-swing__bars-svg" viewBox="0 0 ${BARS_VB_W} ${BARS_VB_H}" data-swing-bars-svg role="img" aria-label="${esc(copyText(locale, 'swingChart.ariaLabel', dict.ariaLabel))}" focusable="false">
      ${yGridHtml}
      ${barsHtml}
    </svg>`;

  const bestValTxt = model.bestRound
    ? `${copyText(locale, 'swingChart.roundShort', dict.roundShort(model.bestRound.roundNumber), { n: locale === 'fa' ? toPersianDigits(String(model.bestRound.roundNumber)) : model.bestRound.roundNumber })} · ${formatSignedSwing(model.bestRound.swingPct, locale, 1)}`
    : '—';
  const worstValTxt = model.worstRound
    ? `${copyText(locale, 'swingChart.roundShort', dict.roundShort(model.worstRound.roundNumber), { n: locale === 'fa' ? toPersianDigits(String(model.worstRound.roundNumber)) : model.worstRound.roundNumber })} · ${formatSignedSwing(model.worstRound.swingPct, locale, 1)}`
    : '—';

  const avgTone = model.avgSwing > 0 ? 'is-positive' : model.avgSwing < 0 ? 'is-negative' : 'is-neutral';
  const totalTone = model.totalSwing > 0 ? 'is-positive' : model.totalSwing < 0 ? 'is-negative' : 'is-neutral';

  const kpisHtml = showKpis
    ? `
      <div class="cs2-swing__kpis">
        <div class="cs2-swing__kpi">
          <span class="cs2-swing__kpi-label">${esc(copyText(locale, 'swingChart.avgLabel', dict.avgLabel))}</span>
          <strong class="cs2-swing__kpi-val num ${avgTone}" data-swing-avg>${esc(formatSignedSwing(model.avgSwing, locale, 1))}</strong>
        </div>
        <div class="cs2-swing__kpi">
          <span class="cs2-swing__kpi-label">${esc(copyText(locale, 'swingChart.totalLabel', dict.totalLabel))}</span>
          <strong class="cs2-swing__kpi-val num ${totalTone}" data-swing-total>${esc(formatSignedSwing(model.totalSwing, locale, 1))}</strong>
        </div>
        <div class="cs2-swing__kpi">
          <span class="cs2-swing__kpi-label">${esc(copyText(locale, 'swingChart.bestRoundLabel', dict.bestRoundLabel))}</span>
          <strong class="cs2-swing__kpi-val num is-positive" data-swing-best>${esc(bestValTxt)}</strong>
        </div>
        <div class="cs2-swing__kpi">
          <span class="cs2-swing__kpi-label">${esc(copyText(locale, 'swingChart.worstRoundLabel', dict.worstRoundLabel))}</span>
          <strong class="cs2-swing__kpi-val num is-negative" data-swing-worst>${esc(worstValTxt)}</strong>
        </div>
      </div>`
    : '';

  const initialTip = tooltipRecords[activeRoundIndex] || tooltipRecords[0];
  const initialTone = initialTip.swingPct > 0 ? 'is-positive' : (initialTip.swingPct < 0 ? 'is-negative' : 'is-neutral');

  const winProbSectionHtml = showWinProbCurve
    ? `
      <div class="cs2-swing__wp-panel" data-swing-wp-stage>
        <div class="cs2-swing__wp-head">
          <div class="cs2-swing__wp-titles">
            <strong class="cs2-swing__wp-title">${esc(copyText(locale, 'swingChart.intraTitle', dict.intraTitle))}</strong>
            <span class="cs2-swing__wp-sub" data-wp-subtitle>${esc(initialTip.title)}${initialRound?.timeline?.isSummaryFallback ? ` · ${esc(copyText(locale, 'swingChart.intraSummaryNote', dict.intraSummaryNote))}` : (initialRound?.timeline?.pointCount ? ` · ${esc(copyText(locale, 'swingChart.intraFullNote', dict.intraFullNote(initialRound.timeline.pointCount), { count: locale === 'fa' ? toPersianDigits(String(initialRound.timeline.pointCount)) : initialRound.timeline.pointCount }))}` : '')}</span>
          </div>
          ${showReplayButton ? `<button type="button" class="btn btn--outline btn--xs cs2-swing__replay-btn" data-swing-replay-btn data-round-number="${initialTip.roundNumber}">${esc(initialTip.replayLabel)}</button>` : ''}
        </div>
        <div class="cs2-swing__svg-wrap dir-ltr" data-swing-wp-wrap>
          ${buildWinProbSvgMarkup(initialRound, { locale, chartId })}
        </div>
      </div>`
    : '';

  const payload = {
    locale,
    chartId,
    mode: model.mode,
    activeRoundNumber: initialRound.roundNumber,
    activeRoundIndex,
    showReplayButton,
    rounds: tooltipRecords,
  };

  return {
    locale,
    chartId,
    available: true,
    mode: model.mode,
    activeRoundNumber: initialRound.roundNumber,
    payload,
    html: `
      ${headerHtml}
      ${kpisHtml}
      <div class="cs2-swing__stage${compact ? ' is-compact' : ''}" data-swing-stage>
        <div class="cs2-swing__svg-wrap dir-ltr">
          ${barsSvgHtml}
        </div>
        <div class="cs2-swing__tooltip ${initialTone}" data-swing-tooltip role="status" aria-live="polite">
          <div class="cs2-swing__tip-main">
            <span class="cs2-swing__tip-swatch" aria-hidden="true"></span>
            <strong class="cs2-swing__tip-title" data-swing-tip-title>${esc(initialTip.title)}</strong>
            ${initialTip.winLabel ? `<span class="cs2-swing__tip-res ${initialTip.won ? 'is-w' : 'is-l'}" data-swing-tip-res>${esc(initialTip.winLabel)}</span>` : '<span class="cs2-swing__tip-res" data-swing-tip-res hidden></span>'}
            <span class="cs2-swing__tip-val num" data-swing-tip-val>${esc(initialTip.swingText)}</span>
          </div>
          <div class="cs2-swing__tip-meta num" data-swing-tip-meta>${esc(initialTip.meta)}</div>
          <div class="cs2-swing__tip-factors num" data-swing-tip-factors aria-label="${esc(copyText(locale, 'swingChart.factorsGroupLabel', dict.factorsGroupLabel))}"${initialTip.factors?.length ? '' : ' hidden'}>${renderFactorChipsHtml(initialTip.factors)}</div>
          <div class="cs2-swing__tip-note" data-swing-tip-note${initialTip.note ? '' : ' hidden'}>${esc(initialTip.note || '')}</div>
        </div>
        ${winProbSectionHtml}
      </div>
      <footer class="cs2-swing__foot">
        <div class="cs2-swing__legend">
          <span class="cs2-swing__legend-item"><span class="cs2-swing__swatch cs2-swing__swatch--pos" aria-hidden="true"></span>${esc(copyText(locale, 'swingChart.legendPos', dict.legendPos))}</span>
          <span class="cs2-swing__legend-item"><span class="cs2-swing__swatch cs2-swing__swatch--neg" aria-hidden="true"></span>${esc(copyText(locale, 'swingChart.legendNeg', dict.legendNeg))}</span>
          ${showWinProbCurve ? `<span class="cs2-swing__legend-item"><span class="cs2-swing__swatch cs2-swing__swatch--ct" aria-hidden="true"></span>${esc(copyText(locale, 'swingChart.legendCurve', dict.legendCurve))}</span>` : ''}
        </div>
        <p class="cs2-swing__hint">${esc(copyText(locale, 'swingChart.hint', dict.hint))}</p>
      </footer>`,
  };
}

/**
 * Renders the full bilingual interactive SVG Round Swing & Win-Probability widget HTML string.
 */
export function renderSwingChartHtml(input, options = {}) {
  const compact = Boolean(options?.compact);
  const extraClass = String(options?.className || '').trim();
  const locale = options?.locale === 'fa' ? 'fa' : (options?.locale === 'en' ? 'en' : getLocale());
  const title = String(options?.title || copyText(locale, 'swingChart.title', SWING_COPY[locale].title));
  const rendered = renderInnerMarkup(input, options);

  return `
    <section
      class="cs2-swing${compact ? ' cs2-swing--compact' : ''}${!rendered.available ? ' cs2-swing--empty' : ''}${extraClass ? ` ${esc(extraClass)}` : ''}"
      data-swing-root="1"
      data-swing-available="${rendered.available ? '1' : '0'}"
      data-swing-mode="${esc(rendered.mode)}"
      data-swing-active-round="${rendered.activeRoundNumber ?? ''}"
      data-swing-chart-id="${esc(rendered.chartId)}"
      data-swing-payload="${esc(JSON.stringify(rendered.payload))}"
      dir="${rendered.locale === 'fa' ? 'rtl' : 'ltr'}"
      aria-label="${esc(title)}"
    >
      ${rendered.html}
    </section>`;
}

/**
 * Attaches hover, touch tap, keyboard navigation, round selection, intra-round event inspection,
 * and 2D replay jump handlers to a rendered [data-swing-root] container.
 */
export function bindSwingChartInteractions(rootEl, callbacks = {}) {
  const noop = {
    destroy: () => {},
    selectRound: () => {},
    selectTimelineEvent: () => {},
    setMode: () => {},
    getActiveRound: () => null,
  };
  if (!rootEl || typeof rootEl.querySelector !== 'function') return noop;

  const root = rootEl.matches?.('[data-swing-root]') ? rootEl : rootEl.querySelector('[data-swing-root]');
  if (!root) return noop;

  let payload = null;
  try {
    payload = JSON.parse(root.getAttribute('data-swing-payload') || 'null');
  } catch {
    payload = null;
  }

  const locale = payload?.locale === 'fa' ? 'fa' : 'en';
  const dict = SWING_COPY[locale];

  const tipEl = root.querySelector('[data-swing-tooltip]');
  const tipTitleEl = root.querySelector('[data-swing-tip-title]');
  const tipResEl = root.querySelector('[data-swing-tip-res]');
  const tipValEl = root.querySelector('[data-swing-tip-val]');
  const tipMetaEl = root.querySelector('[data-swing-tip-meta]');
  const tipFactorsEl = root.querySelector('[data-swing-tip-factors]');
  const tipNoteEl = root.querySelector('[data-swing-tip-note]');
  const wpWrapEl = root.querySelector('[data-swing-wp-wrap]');
  const wpSubEl = root.querySelector('[data-wp-subtitle]');
  const replayBtnEl = root.querySelector('[data-swing-replay-btn]');
  const roundCols = Array.from(root.querySelectorAll('[data-swing-round-idx]'));

  let activeRoundIndex = Number.isInteger(payload?.activeRoundIndex) ? payload.activeRoundIndex : 0;

  const updateTooltipBreakdown = (factors = [], note = '') => {
    if (tipFactorsEl) {
      const list = Array.isArray(factors) ? factors : [];
      tipFactorsEl.hidden = list.length === 0;
      const renderedHtml = renderFactorChipsHtml(list);
      tipFactorsEl.innerHTML = renderedHtml;
    }
    if (tipNoteEl) {
      const noteTxt = String(note || '').trim();
      tipNoteEl.hidden = !noteTxt;
      tipNoteEl.textContent = noteTxt;
    }
  };

  const applyRoundTooltip = (roundRec) => {
    if (!roundRec) return;
    if (tipTitleEl) tipTitleEl.textContent = roundRec.title || '';
    if (tipValEl) tipValEl.textContent = roundRec.swingText || '—';
    if (tipMetaEl) tipMetaEl.textContent = roundRec.meta || '';
    updateTooltipBreakdown(roundRec.factors, roundRec.note);
    if (tipEl) {
      tipEl.classList.remove('is-positive', 'is-negative', 'is-neutral');
      if (roundRec.swingPct > 0) tipEl.classList.add('is-positive');
      else if (roundRec.swingPct < 0) tipEl.classList.add('is-negative');
      else tipEl.classList.add('is-neutral');
    }
    if (tipResEl) {
      if (roundRec.winLabel) {
        tipResEl.hidden = false;
        tipResEl.textContent = roundRec.winLabel;
        tipResEl.className = `cs2-swing__tip-res ${roundRec.won ? 'is-w' : 'is-l'}`;
      } else {
        tipResEl.hidden = true;
        tipResEl.textContent = '';
        tipResEl.className = 'cs2-swing__tip-res';
      }
    }
  };

  const applyRoundVisuals = (idx, redrawCurve = true) => {
    const rec = payload?.rounds?.[idx];
    if (!rec) return;

    for (const col of roundCols) {
      const cIdx = Number(col.getAttribute('data-swing-round-idx'));
      const isMatch = cIdx === idx;
      col.classList.toggle('is-active', isMatch);
      col.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    }

    applyRoundTooltip(rec);

    if (replayBtnEl) {
      replayBtnEl.setAttribute('data-round-number', String(rec.roundNumber));
      replayBtnEl.textContent = rec.replayLabel || '';
    }

    if (redrawCurve && wpWrapEl) {
      wpWrapEl.innerHTML = buildWinProbSvgMarkup(
        { timeline: rec.timeline },
        { locale, chartId: payload?.chartId || 'sw' }
      );
      if (wpSubEl) {
        const tlNote = rec.timeline?.isSummaryFallback
          ? copyText(locale, 'swingChart.intraSummaryNote', dict.intraSummaryNote)
          : rec.timeline?.pointCount
            ? copyText(locale, 'swingChart.intraFullNote', dict.intraFullNote(rec.timeline.pointCount), { count: locale === 'fa' ? toPersianDigits(String(rec.timeline.pointCount)) : rec.timeline.pointCount })
            : '';
        wpSubEl.textContent = tlNote ? `${rec.title} · ${tlNote}` : rec.title;
      }
    }
  };

  const selectTimelineEvent = (eventIdx) => {
    const rec = payload?.rounds?.[activeRoundIndex];
    const pt = rec?.timeline?.points?.[eventIdx];
    if (!rec || !pt) return;

    const nodes = Array.from(root.querySelectorAll('[data-wp-event-idx]'));
    const crosshair = root.querySelector('[data-wp-crosshair]');
    for (const node of nodes) {
      const nIdx = Number(node.getAttribute('data-wp-event-idx'));
      const isMatch = nIdx === eventIdx;
      node.classList.toggle('is-active', isMatch);
      const ring = node.querySelector('.cs2-swing__wp-dot-ring');
      const dot = node.querySelector('.cs2-swing__wp-dot');
      if (ring) ring.setAttribute('r', isMatch ? '5.5' : '4.2');
      if (dot) dot.setAttribute('r', isMatch ? '3' : '2.2');
      if (isMatch && crosshair) {
        const x = node.getAttribute('data-wp-x');
        if (x) {
          crosshair.setAttribute('x1', x);
          crosshair.setAttribute('x2', x);
        }
      }
    }

    const evTip = buildEventTooltipRecord(rec, pt, locale, dict);
    if (tipTitleEl) tipTitleEl.textContent = evTip.title;
    if (tipValEl) tipValEl.textContent = evTip.value;
    if (tipMetaEl) tipMetaEl.textContent = evTip.meta;
    updateTooltipBreakdown(evTip.factors, evTip.note);
    if (tipEl) {
      tipEl.classList.remove('is-positive', 'is-negative', 'is-neutral');
      tipEl.classList.add(`is-${evTip.tone}`);
    }
  };

  const selectRound = (roundNumOrIdx, { byIndex = false, notify = true } = {}) => {
    if (!payload?.rounds?.length) return;
    const idx = byIndex
      ? Number(roundNumOrIdx)
      : payload.rounds.findIndex((r) => r.roundNumber === Number(roundNumOrIdx));
    if (!Number.isInteger(idx) || !payload.rounds[idx]) return;

    activeRoundIndex = idx;
    const rec = payload.rounds[idx];
    payload.activeRoundIndex = idx;
    payload.activeRoundNumber = rec.roundNumber;
    root.setAttribute('data-swing-active-round', String(rec.roundNumber));
    applyRoundVisuals(activeRoundIndex, true);

    if (notify && typeof callbacks.onRoundSelect === 'function') {
      callbacks.onRoundSelect(rec, rec.roundNumber);
    }
  };

  const onPointerOver = (ev) => {
    if (ev.pointerType === 'touch') return;
    const wpNode = ev.target?.closest?.('[data-wp-event-idx]');
    if (wpNode && root.contains(wpNode)) {
      const eIdx = Number(wpNode.getAttribute('data-wp-event-idx'));
      if (Number.isInteger(eIdx)) selectTimelineEvent(eIdx);
      return;
    }
    const roundCol = ev.target?.closest?.('[data-swing-round-idx]');
    if (roundCol && root.contains(roundCol)) {
      const rIdx = Number(roundCol.getAttribute('data-swing-round-idx'));
      if (Number.isInteger(rIdx) && payload?.rounds?.[rIdx]) {
        applyRoundTooltip(payload.rounds[rIdx]);
      }
    }
  };

  const onPointerLeave = () => {
    if (payload?.rounds?.[activeRoundIndex]) {
      applyRoundTooltip(payload.rounds[activeRoundIndex]);
    }
  };

  let activeInfoCleanup = null;

  const openSwingInfoModal = () => {
    if (typeof document === 'undefined' || !document.body) return;
    if (activeInfoCleanup) {
      activeInfoCleanup();
      activeInfoCleanup = null;
    }
    const isFa = locale === 'fa';
    const titleText = isFa ? 'راهنمای نوسان راند و احتمال برد' : 'About Round Swing & Win Probability';
    const closeLabel = isFa ? 'بستن' : 'Close';
    const backdrop = document.createElement('div');
    backdrop.className = 'match-edit-backdrop';
    backdrop.setAttribute('role', 'presentation');
    backdrop.innerHTML = `
      <div class="match-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="cs2-swing-info-title" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-edit-head">
          <h2 id="cs2-swing-info-title">${esc(titleText)}</h2>
          <button type="button" class="match-edit-close" data-swing-info-close aria-label="${esc(closeLabel)}">✕</button>
        </div>
        <div class="cs2-info-modal-body">
          <p>${esc(isFa
            ? 'این باکس نشان می‌دهد هر راند چطور شانس برد کل مسابقه را برای تیم شما (یا سهم فردی شما) تغییر داده است.'
            : 'This box shows how each round shifted match win probability for your team (or your personal impact).')}</p>
          <div class="cs2-info-modal-formula">
            <strong>${esc(isFa ? 'فرمول محاسبه:' : 'Formula:')}</strong>
            ${esc(isFa
              ? ' نوسان راند = (احتمال برد تیم در پایان راند) − (احتمال برد تیم در شروع راند). هرچه اختلاف بیشتر باشد، آن راند تأثیرگذارتر بوده است.'
              : ' Round Swing = (End-of-round win probability) − (Start-of-round win probability). Larger swings indicate higher-leverage rounds.')}
          </div>
          <ul class="cs2-info-modal-list">
            <li><strong>${esc(isFa ? 'ستون سبز (+Swing):' : 'Green Bar (+Swing):')}</strong> ${esc(isFa ? 'افزایش شانس برد مسابقه در پایان آن راند (برد یا تغییر کفهٔ اکونومی/مومنتوم).' : 'Win probability increased by the end of the round.')}</li>
            <li><strong>${esc(isFa ? 'ستون قرمز (−Swing):' : 'Red Bar (−Swing):')}</strong> ${esc(isFa ? 'کاهش شانس برد مسابقه (باخت راند یا از دست رفتن راند حساس).' : 'Win probability dropped during that round.')}</li>
            <li><strong>${esc(isFa ? 'عوامل مؤثر هر نقطه (مدل v6):' : 'Point Drivers (v6 Model):')}</strong> ${esc(isFa ? 'در زیر هر نقطهٔ تایم‌لاین و راند، سهم نفرات زنده، ساعت راند / تایمر C4، اختلاف اقتصاد (تا ±۲۲٪)، اختلاف HP، کیت دیفیوز و تعادل مپ به‌صورت شفاف نمایش داده می‌شود.' : 'Below each timeline node or round tooltip, live manpower, round/C4 clock, economy edge (up to ±22%), alive HP gap, defuse kit, and map bias are broken down.')}</li>
            <li><strong>${esc(isFa ? 'نقطهٔ نارنجی (راند سرنوشت‌ساز):' : 'Amber Dot (Turning Point):')}</strong> ${esc(isFa ? 'راندی که مسیر مسابقه را به‌طور جدی عوض کرده است.' : 'A pivotal round that shifted match momentum.')}</li>
            <li><strong>${esc(isFa ? 'نمای تیمی / تأثیر فردی من:' : 'Team / My Impact Mode:')}</strong> ${esc(isFa ? 'در حالت «تأثیر فردی من»، تغییر شانس برد ناشی از کیل‌ها، مرگ‌ها و اکشن‌های مستقیم خودتان در هر راند جدا می‌شود (با برچسب توضیح مشارکت تیمی برای پلنت و دیفیوز).' : 'My Impact isolates the win-probability delta directly linked to your own kills, deaths, and key actions, with a team-execution note on bomb plants/defuses.')}</li>
            <li><strong>${esc(isFa ? 'منحنی احتمال برد درون راند:' : 'Intra-Round Curve:')}</strong> ${esc(isFa ? 'روی ستون هر راند کلیک کنید تا نمودار انتخاب بماند و منحنی همان راند زیرش نمایش داده شود؛ سپس با دکمهٔ «پخش ۲بعدی» رادار آن راند باز می‌شود.' : 'Click any round bar to keep it selected and inspect its timeline curve below; then click 2D Replay to open the radar.')}</li>
          </ul>
          <div class="match-edit-actions">
            <button type="button" class="btn btn--primary btn--sm" data-swing-info-close>${esc(closeLabel)}</button>
          </div>
        </div>
      </div>`;

    document.body.appendChild(backdrop);
    document.documentElement?.classList?.add('is-modal-open');
    document.body?.classList?.add('is-modal-open');

    const closeModal = () => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      if (!document.querySelector('.match-edit-backdrop, #cs2-radar-fs-modal')) {
        document.documentElement?.classList?.remove('is-modal-open');
        document.body?.classList?.remove('is-modal-open');
      }
      if (activeInfoCleanup === closeModal) activeInfoCleanup = null;
    };
    activeInfoCleanup = closeModal;

    const onKey = (kEv) => {
      if (kEv.key === 'Escape') {
        kEv.preventDefault();
        closeModal();
      }
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (bEv) => {
      if (bEv.target === backdrop || bEv.target?.closest?.('[data-swing-info-close]')) {
        closeModal();
      }
    });
  };

  const onClick = (ev) => {
    const infoBtn = ev.target?.closest?.('[data-swing-info-btn]');
    if (infoBtn && root.contains(infoBtn)) {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      openSwingInfoModal();
      return;
    }

    const modeBtn = ev.target?.closest?.('[data-swing-mode]');
    if (modeBtn && root.contains(modeBtn)) {
      const nextMode = String(modeBtn.getAttribute('data-swing-mode') || '').trim();
      if (SWING_MODES.includes(nextMode) && typeof callbacks.onModeChange === 'function') {
        callbacks.onModeChange(nextMode);
      }
      return;
    }

    const replayBtn = ev.target?.closest?.('[data-swing-replay-btn]');
    if (replayBtn && root.contains(replayBtn)) {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      const attrRound = Number(replayBtn.getAttribute('data-round-number'));
      const recByAttr =
        Number.isFinite(attrRound) && attrRound > 0
          ? payload?.rounds?.find((r) => Number(r?.roundNumber) === attrRound)
          : null;
      const rec = recByAttr || payload?.rounds?.[activeRoundIndex] || null;
      const targetRoundNum = Number(rec?.roundNumber ?? attrRound);
      if (Number.isFinite(targetRoundNum) && targetRoundNum > 0) {
        const effectiveRec = rec || { roundNumber: targetRoundNum };
        if (typeof callbacks.onReplayJump === 'function') {
          callbacks.onReplayJump(effectiveRec, targetRoundNum);
        } else if (typeof callbacks.onRoundSelect === 'function') {
          callbacks.onRoundSelect(effectiveRec, targetRoundNum);
        }
      }
      return;
    }

    const wpNode = ev.target?.closest?.('[data-wp-event-idx]');
    if (wpNode && root.contains(wpNode)) {
      const eIdx = Number(wpNode.getAttribute('data-wp-event-idx'));
      if (Number.isInteger(eIdx)) selectTimelineEvent(eIdx);
      return;
    }

    const roundCol = ev.target?.closest?.('[data-swing-round-idx]');
    if (roundCol && root.contains(roundCol)) {
      ev.preventDefault?.();
      const rIdx = Number(roundCol.getAttribute('data-swing-round-idx'));
      if (Number.isInteger(rIdx)) selectRound(rIdx, { byIndex: true, notify: true });
    }
  };

  const onFocusIn = (ev) => {
    const wpNode = ev.target?.closest?.('[data-wp-event-idx]');
    if (wpNode && root.contains(wpNode)) {
      const eIdx = Number(wpNode.getAttribute('data-wp-event-idx'));
      if (Number.isInteger(eIdx)) selectTimelineEvent(eIdx);
      return;
    }
    const roundCol = ev.target?.closest?.('[data-swing-round-idx]');
    if (roundCol && root.contains(roundCol)) {
      const rIdx = Number(roundCol.getAttribute('data-swing-round-idx'));
      if (Number.isInteger(rIdx)) selectRound(rIdx, { byIndex: true, notify: true });
    }
  };

  const onKeyDown = (ev) => {
    const wpNode = ev.target?.closest?.('[data-wp-event-idx]');
    if (wpNode && root.contains(wpNode)) {
      const pts = payload?.rounds?.[activeRoundIndex]?.timeline?.points || [];
      if (!pts.length) return;
      const cur = Number(wpNode.getAttribute('data-wp-event-idx'));
      if (!Number.isInteger(cur)) return;
      let next = null;
      if (ev.key === 'ArrowRight') next = Math.min(pts.length - 1, cur + 1);
      else if (ev.key === 'ArrowLeft') next = Math.max(0, cur - 1);
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = pts.length - 1;
      if (next !== null && next !== cur) {
        ev.preventDefault();
        selectTimelineEvent(next);
        root.querySelector(`[data-wp-event-idx="${next}"]`)?.focus?.();
      }
      return;
    }

    const roundCol = ev.target?.closest?.('[data-swing-round-idx]');
    if (!roundCol || !root.contains(roundCol)) return;
    const total = payload?.rounds?.length || 0;
    if (!total) return;
    const cur = Number(roundCol.getAttribute('data-swing-round-idx'));
    if (!Number.isInteger(cur)) return;

    let nextIdx = null;
    if (ev.key === 'ArrowRight') nextIdx = Math.min(total - 1, cur + 1);
    else if (ev.key === 'ArrowLeft') nextIdx = Math.max(0, cur - 1);
    else if (ev.key === 'Home') nextIdx = 0;
    else if (ev.key === 'End') nextIdx = total - 1;
    else if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      selectRound(cur, { byIndex: true, notify: true });
      return;
    }

    if (nextIdx !== null && nextIdx !== cur) {
      ev.preventDefault();
      selectRound(nextIdx, { byIndex: true, notify: true });
      const nextEl = roundCols.find((el) => Number(el.getAttribute('data-swing-round-idx')) === nextIdx);
      nextEl?.focus?.();
    }
  };

  root.addEventListener('pointerover', onPointerOver);
  root.addEventListener('pointerleave', onPointerLeave);
  root.addEventListener('click', onClick);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('keydown', onKeyDown);

  return {
    destroy: () => {
      if (activeInfoCleanup) {
        activeInfoCleanup();
        activeInfoCleanup = null;
      }
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('pointerleave', onPointerLeave);
      root.removeEventListener('click', onClick);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('keydown', onKeyDown);
    },
    selectRound: (num) => selectRound(num, { byIndex: false, notify: true }),
    selectTimelineEvent,
    setMode: (nextMode) => {
      if (SWING_MODES.includes(nextMode) && typeof callbacks.onModeChange === 'function') {
        callbacks.onModeChange(nextMode);
      }
    },
    getActiveRound: () => payload?.rounds?.[activeRoundIndex] || null,
  };
}

/**
 * High-level mount helper that renders and manages mode switching + round selection
 * inside a target container element.
 */
export function mountSwingChart(container, input, options = {}) {
  if (!container) {
    return {
      destroy: () => {},
      update: () => {},
      selectRound: () => {},
      setMode: () => {},
      getState: () => ({ mode: 'team', activeRoundNumber: null }),
    };
  }

  let currentInput = input;
  let currentOptions = { ...options };
  let binding = { destroy: () => {}, selectRound: () => {}, getActiveRound: () => null };

  const render = () => {
    binding.destroy();
    container.innerHTML = renderSwingChartHtml(currentInput, currentOptions);
    binding = bindSwingChartInteractions(container, {
      onModeChange: (nextMode) => {
        currentOptions = { ...currentOptions, mode: nextMode };
        render();
        if (typeof options?.onModeChange === 'function') {
          options.onModeChange(nextMode);
        }
      },
      onRoundSelect: (rec, roundNum) => {
        currentOptions = { ...currentOptions, activeRoundNumber: roundNum };
        if (typeof options?.onRoundSelect === 'function') {
          options.onRoundSelect(rec, roundNum);
        }
      },
      onReplayJump: options?.onReplayJump,
    });
  };

  render();

  return {
    destroy: () => binding.destroy(),
    update: (nextInput, nextOpts = {}) => {
      if (nextInput !== undefined) currentInput = nextInput;
      currentOptions = { ...currentOptions, ...nextOpts };
      render();
    },
    selectRound: (roundNum) => {
      currentOptions = { ...currentOptions, activeRoundNumber: roundNum };
      binding.selectRound(roundNum);
    },
    setMode: (nextMode) => {
      if (!SWING_MODES.includes(nextMode)) return;
      currentOptions = { ...currentOptions, mode: nextMode };
      render();
    },
    getState: () => ({
      mode: currentOptions.mode || 'team',
      activeRoundNumber: binding.getActiveRound()?.roundNumber ?? currentOptions.activeRoundNumber ?? null,
    }),
  };
}
