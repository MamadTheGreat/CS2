/* MatchMind CS2 Personal Matches — Data, Filtering, Metrics & Local Recap Helpers
 * Pure data layer extracted from /public/js/pages/matches.js (zero DOM rendering dependencies).
 */
import { scoreForMatch } from '../../core/drive.js';
import { fmtDate, fmtDigits } from '../../core/ui.js';
import { formatMapLabel, normalizeMapSlug } from '../../core/maps-meta.js';

export const DETAIL_TABS = ['overview', 'sides', 'radar', 'economy', 'weapons', 'mistakes', 'recap', 'audit'];
export const MISTAKE_SEVERITIES = ['all', 'high', 'medium', 'low'];
export const VERDICT_POLARITIES = ['all', 'mistake', 'good_play'];
export const VERDICT_SCOPES = ['all', 'player', 'team'];

export function normalizeModeKey(rawMode) {
  const m = String(rawMode || '').trim().toLowerCase();
  if (m === 'premier') return 'premier';
  if (m === 'faceit') return 'faceit';
  if (m === 'competitive' || m === 'comp') return 'competitive';
  if (m === 'club_5v5' || m === 'club') return 'club_5v5';
  return m || 'premier';
}

export function modeDisplayLabel(rawMode, locale) {
  const key = normalizeModeKey(rawMode);
  if (key === 'premier') return 'Premier';
  if (key === 'faceit') return 'FACEIT';
  if (key === 'competitive') return locale === 'fa' ? 'رقابتی' : 'Competitive';
  if (key === 'club_5v5') return locale === 'fa' ? 'کلاب 5v5' : '5v5 Club';
  return rawMode || '—';
}

export function resultClass(result) {
  const r = String(result || '').toUpperCase();
  if (r === 'W') return 'w';
  if (r === 'L') return 'l';
  return 't';
}

export function resultText(result, locale) {
  const r = String(result || '').toUpperCase();
  if (r === 'W') return locale === 'fa' ? 'برد' : 'Win';
  if (r === 'L') return locale === 'fa' ? 'باخت' : 'Loss';
  return locale === 'fa' ? 'تساوی' : 'Draw';
}

export function hasDemoArchive(match) {
  const da = match?.demoArchive;
  return Boolean(da && (da.overviewFileId || da.deepFileId || da.reportFileId || (da.isClubArchive && da.clubMatchId)));
}

export function formatTurningPointReason(reason, locale = 'en') {
  const raw = String(reason || '').trim();
  const isFa = String(locale || '').toLowerCase() === 'fa';
  if (!raw) return isFa ? 'راند سرنوشت‌ساز بازی' : 'Turning point round';
  if (!isFa) return raw;

  const translateClause = (clauseRaw) => {
    const c = String(clauseRaw || '').trim();
    if (!c) return '';
    if (c === 'Turning point round' || c === 'راند چرخشی') return 'راند سرنوشت‌ساز بازی';
    if (c === 'Eco win vs full buy') return 'برد راند اکو مقابل فول‌بای حریف';
    if (c === 'Eco win vs half buy') return 'برد راند اکو مقابل نیمه‌بای حریف';
    if (c === 'Force-buy win vs full buy') return 'برد راند فورس‌بای مقابل فول‌بای حریف';
    if (c === 'Force-buy win vs half buy') return 'برد راند فورس‌بای مقابل نیمه‌بای حریف';
    if (c === '1v3+ clutch won') return 'برد کلاچ ۱ به ۳+';
    if (c === '1v2 clutch won') return 'برد کلاچ ۱ به ۲';
    if (c === '1v1 clutch won') return 'برد کلاچ ۱ به ۱';
    if (c === 'Overcame 4v5 disadvantage') return 'جبران برتری عددی حریف (برد ۴ به ۵)';
    if (c === 'Converted bonus round') return 'برد راند بونوس و تثبیت برتری';
    if (c === 'Overtime round') return 'راند حساس اضافه‌وقت (Overtime)';
    if (c === 'Match-point pressure') return 'فشار راند امتیاز پایانی (Match Point)';
    if (c === 'Late tied round') return 'راند حساس در امتیاز مساوی اواخر بازی';

    const streakMatch = c.match(/^Ended\s+(\d+)-round win streak$/i);
    if (streakMatch) return `قطع نوار برد ${fmtDigits(streakMatch[1])} راندهٔ حریف`;

    const mkMatch = c.match(/^(\d+)K impact round$/i);
    if (mkMatch) return `راند تأثیرگذار با ${fmtDigits(mkMatch[1])} کیل در یک راند`;

    const pistolMatch = c.match(/^Half\s+(\d+)\s+pistol round$/i);
    if (pistolMatch) {
      const halfNum = pistolMatch[1];
      return halfNum === '2' ? 'برد راند پیستول نیمهٔ دوم' : halfNum === '1' ? 'برد راند پیستول نیمهٔ اول' : `برد راند پیستول نیمهٔ ${fmtDigits(halfNum)}`;
    }
    return c;
  };

  return raw
    .split(/\s*;\s*/)
    .map(translateClause)
    .filter(Boolean)
    .join(' · ');
}

export const ROUND_OUTCOME_REASONS = [
  'time_expired',
  'eco_upset',
  'clutch_win',
  'advantage_thrown',
  'fast_collapse',
  'retake_success',
  'retake_denied',
  'site_execute_success',
  'utility_gap',
  'opening_advantage',
  'untraded_isolation',
];

const ROUND_OUTCOME_REASON_FALLBACKS = {
  fa: {
    time_expired: 'اتمام زمان',
    eco_upset: 'شگفتی اکو',
    clutch_win: 'برد کلاچ',
    advantage_thrown: 'ازدست‌رفتن برتری عددی',
    fast_collapse: 'فروپاشی سریع',
    retake_success: 'ریتیک موفق (دیفیوز)',
    retake_denied: 'دفاع پس‌ازپلنت / انفجار',
    site_execute_success: 'اجرای موفق سایت',
    utility_gap: 'برتری یوتیلیتی',
    opening_advantage: 'برتری کیل اول',
    untraded_isolation: 'مرگ‌های بی‌تِرید و ایزوله',
  },
  en: {
    time_expired: 'Time Expired',
    eco_upset: 'Eco Upset',
    clutch_win: 'Clutch Win',
    advantage_thrown: 'Advantage Thrown',
    fast_collapse: 'Fast Collapse',
    retake_success: 'Retake Success',
    retake_denied: 'Retake Denied',
    site_execute_success: 'Site Execute',
    utility_gap: 'Utility Gap',
    opening_advantage: 'Opening Advantage',
    untraded_isolation: 'Untraded Isolation',
  },
};

export function formatRoundOutcomeReason(reason, locale = 'en', translate = null) {
  const key = String(reason || '').trim().toLowerCase();
  if (!key || !ROUND_OUTCOME_REASONS.includes(key)) return '';
  if (typeof translate === 'function') {
    const i18nKey = `roundOutcome.${key}`;
    const val = translate(i18nKey);
    if (val && val !== i18nKey) return val;
  }
  const lang = String(locale || '').toLowerCase() === 'fa' ? 'fa' : 'en';
  return ROUND_OUTCOME_REASON_FALLBACKS[lang][key] || '';
}

export const UTILITY_MODEL_C_TIERS = Object.freeze([
  'direct_impact',
  'tactical_denial',
  'neutral_insufficient',
  'wasted_failed',
]);

const UTILITY_MODEL_C_TIER_FALLBACKS = {
  fa: {
    direct_impact: 'اثر مستقیم',
    tactical_denial: 'مهار تاکتیکی',
    neutral_insufficient: 'خنثی / داده ناکافی',
    wasted_failed: 'هدررفته / ناموفق',
  },
  en: {
    direct_impact: 'Direct Impact',
    tactical_denial: 'Tactical Denial',
    neutral_insufficient: 'Neutral / Insufficient',
    wasted_failed: 'Wasted / Failed',
  },
};

const UTILITY_MODEL_C_REASON_FALLBACKS = {
  fa: {
    midair_pop: 'انفجار در هوا',
    burn_kill: 'کیل با آتش',
    direct_burn_dmg: 'دمیج مستقیم آتش',
    burn_chip_dmg: 'دمیج جزئی آتش',
    choke_denied: 'مسدودسازی گلوگاه',
    choke_pressure: 'فشار روی گلوگاه',
    choke_preventive: 'پوشش پیشگیرانه گلوگاه',
    choke_smoke: 'اسموک روی گلوگاه',
    choke_smoke_unverified: 'اسموک گلوگاه (تأییدنشده)',
    sightline_blocked: 'مسدودسازی خط دید',
    preventive_cover: 'کاور پیشگیرانه',
    no_sightline_blocked: 'بدون بستن خط دید',
    enemy_halted: 'توقف حریف',
    enemy_retreated: 'عقب‌نشینی حریف',
    enemy_rerouted: 'تغییر مسیر حریف',
    pushed_through_smoke: 'عبور حریف از اسموک',
    enemy_pushed_fire: 'ورود حریف به آتش',
    area_contested: 'ناحیه درگیر',
    area_pressure: 'فشار ناحیه‌ای',
    empty_zone: 'ناحیهٔ خالی',
    enemy_unaffected: 'حریف بدون اثر',
    no_enemy_pressure: 'بدون فشار حریف',
    zero_direct_dmg: '۰ دمیج مستقیم',
    low_direct_dmg: 'دمیج مستقیم کم',
    missed_target: 'خارج از هدف',
    insufficient_evidence: 'شواهد ناکافی',
    flash_assist: 'اسیست فلش',
    flash_kill_followup: 'کیل پس از فلش',
    enemy_blinded_full: 'کورشدن کامل دشمن',
    enemy_blinded_brief: 'کورشدن کوتاه دشمن',
    multi_enemy_flash: 'فلش چنددشمنی',
    team_flash_penalty: 'جریمهٔ فلش هم‌تیمی',
    team_flash: 'فلش هم‌تیمی',
    self_flash: 'فلش خودی',
    minimal_enemy_blind: 'اثر فلش حداقلی',
    zero_enemy_blind: '۰ دشمن فلش‌شده',
    he_smoke_break: 'شکستن اسموک با HE',
    he_high_dmg: 'دمیج بالای HE',
    he_kill: 'کیل با HE',
    he_chip_dmg: 'دمیج جزئی HE',
    nuke_door_break: 'باز کردن در (Squeaky)',
    coordinated_he_exec: 'اجرای هماهنگ HE',
    post_plant_cover: 'اسموک کاور پس از پلنت',
    redundant_smoke: 'اسموک تکراری',
    no_followup_dmg: 'بدون دمیج پیرو',
    insufficient_flash_blind: 'فلش خیلی کوتاه',
    decoy_dmg: 'دمیج دکوی',
    decoy_bait: 'فریب با دکوی',
    decoy_unverifiable: 'دیکوی (حواس‌پرتی / خنثی)',
    unsupported_utility_type: 'نوع نارنجک پشتیبانی‌نشده',
  },
  en: {
    midair_pop: 'Popped mid-air',
    burn_kill: 'Burn kill',
    direct_burn_dmg: 'Direct burn damage',
    burn_chip_dmg: 'Burn chip damage',
    choke_denied: 'Choke denied',
    choke_pressure: 'Choke pressure',
    choke_preventive: 'Preventive choke cover',
    choke_smoke: 'Choke smoke',
    choke_smoke_unverified: 'Unverified choke smoke',
    sightline_blocked: 'Sightline blocked',
    preventive_cover: 'Preventive cover',
    no_sightline_blocked: 'No sightline blocked',
    enemy_halted: 'Enemy halted',
    enemy_retreated: 'Enemy retreated',
    enemy_rerouted: 'Enemy rerouted',
    pushed_through_smoke: 'Pushed through smoke',
    enemy_pushed_fire: 'Entered fire',
    area_contested: 'Area contested',
    area_pressure: 'Area pressure',
    empty_zone: 'Empty zone',
    enemy_unaffected: 'Enemy unaffected',
    no_enemy_pressure: 'No enemy pressure',
    zero_direct_dmg: '0 direct damage',
    low_direct_dmg: 'Low direct damage',
    missed_target: 'Missed target',
    insufficient_evidence: 'Insufficient evidence',
    flash_assist: 'Flash assist',
    flash_kill_followup: 'Flash kill follow-up',
    enemy_blinded_full: 'Full enemy blind',
    enemy_blinded_brief: 'Brief enemy blind',
    multi_enemy_flash: 'Multi-enemy flash',
    team_flash_penalty: 'Team flash penalty',
    team_flash: 'Team flash',
    self_flash: 'Self flash',
    minimal_enemy_blind: 'Minimal enemy blind',
    zero_enemy_blind: '0 enemies blinded',
    he_smoke_break: 'HE smoke break',
    he_high_dmg: 'High HE damage',
    he_kill: 'HE kill',
    he_chip_dmg: 'HE chip damage',
    nuke_door_break: 'Door break HE',
    coordinated_he_exec: 'Coordinated HE exec',
    post_plant_cover: 'Post-plant cover smoke',
    redundant_smoke: 'Redundant smoke',
    no_followup_dmg: 'No follow-up damage',
    insufficient_flash_blind: 'Too brief to flash',
    decoy_dmg: 'Decoy damage',
    decoy_bait: 'Decoy bait',
    decoy_unverifiable: 'Decoy (distraction / neutral)',
    unsupported_utility_type: 'Unsupported grenade type',
  },
};

export function formatUtilityModelCTier(tier, locale = 'en', translate = null) {
  const key = String(tier || '').trim().toLowerCase();
  if (!key || !UTILITY_MODEL_C_TIERS.includes(key)) return '';
  if (typeof translate === 'function') {
    const i18nKey = `utilityModelC.${key}`;
    const val = translate(i18nKey);
    if (val && val !== i18nKey) return val;
  }
  const lang = String(locale || '').toLowerCase() === 'fa' ? 'fa' : 'en';
  return UTILITY_MODEL_C_TIER_FALLBACKS[lang][key] || '';
}

export function formatUtilityModelCReasonTag(tag, locale = 'en', translate = null) {
  const key = String(tag || '').trim().toLowerCase();
  if (!key) return '';
  const lang = String(locale || '').toLowerCase() === 'fa' ? 'fa' : 'en';
  const delayMatch = /^rush_delayed_(\d+)s$/.exec(key);
  if (delayMatch) {
    const sec = delayMatch[1];
    if (typeof translate === 'function') {
      const tpl = translate('utilityModelC.rushDelayedTpl', { sec });
      if (tpl && tpl !== 'utilityModelC.rushDelayedTpl') return tpl;
    }
    return lang === 'fa' ? `تأخیر راش (${sec} ثانیه)` : `Rush delayed (${sec}s)`;
  }
  if (typeof translate === 'function') {
    const i18nKey = `utilityModelC.reason_${key}`;
    const val = translate(i18nKey);
    if (val && val !== i18nKey) return val;
  }
  return UTILITY_MODEL_C_REASON_FALLBACKS[lang][key] || key.replace(/_/g, ' ');
}

export function extractUtilityModelCSummary(utilitySummary = null) {
  const raw = utilitySummary?.model_c_summary;
  if (!raw || typeof raw !== 'object') return null;
  const tcRaw = raw.tier_counts && typeof raw.tier_counts === 'object' ? raw.tier_counts : {};
  const tierCounts = {
    direct_impact: Math.max(0, Math.round(Number(tcRaw.direct_impact) || 0)),
    tactical_denial: Math.max(0, Math.round(Number(tcRaw.tactical_denial) || 0)),
    neutral_insufficient: Math.max(0, Math.round(Number(tcRaw.neutral_insufficient) || 0)),
    wasted_failed: Math.max(0, Math.round(Number(tcRaw.wasted_failed) || 0)),
  };
  const tierSum =
    tierCounts.direct_impact +
    tierCounts.tactical_denial +
    tierCounts.neutral_insufficient +
    tierCounts.wasted_failed;
  const totalRaw = Number(raw.total_evaluated);
  const totalEvaluated = Number.isFinite(totalRaw) && totalRaw >= 0 ? Math.round(totalRaw) : tierSum;
  if (totalEvaluated <= 0 && tierSum <= 0) return null;
  const scoredRaw = Number(raw.scored_count);
  const scoredCount = Number.isFinite(scoredRaw) && scoredRaw >= 0 ? Math.round(scoredRaw) : 0;
  const avgRaw = raw.avg_utility_score;
  const avgScore =
    scoredCount > 0 && avgRaw !== null && avgRaw !== undefined && avgRaw !== '' && Number.isFinite(Number(avgRaw))
      ? Math.max(0, Math.min(100, Number(avgRaw)))
      : null;
  return {
    modelVersion: raw.model_version ? String(raw.model_version) : 'model_c_1.0.0',
    totalEvaluated: Math.max(totalEvaluated, tierSum),
    scoredCount,
    avgUtilityScore: avgScore,
    tierCounts,
  };
}

function parseTimestampMs(raw) {
  if (raw == null || raw === '') return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'object') {
    if (typeof raw.toDate === 'function') {
      const d = raw.toDate();
      const ms = d instanceof Date ? d.getTime() : 0;
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof raw.seconds === 'number' && Number.isFinite(raw.seconds)) {
      return raw.seconds * 1000 + Math.floor((Number(raw.nanoseconds) || 0) / 1e6);
    }
  }
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function getMatchUploadTimestamp(match) {
  if (!match || typeof match !== 'object') return 0;
  const candidates = [match.createdAt, match.uploadedAt, match.updatedAt, match.date];
  for (const val of candidates) {
    const ms = parseTimestampMs(val);
    if (ms > 0) return ms;
  }
  return 0;
}

export function getMatchDateDayKey(match) {
  if (!match || typeof match !== 'object') return '';
  const raw = String(match.date || '').trim();
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const ms = parseTimestampMs(match.date || match.createdAt || match.uploadedAt || match.updatedAt);
  if (ms > 0) return new Date(ms).toISOString().slice(0, 10);
  return '';
}

export function compareMatchesByDateThenUpload(a, b, { ascending = false } = {}) {
  const dir = ascending ? 1 : -1;
  const da = getMatchDateDayKey(a);
  const db = getMatchDateDayKey(b);
  if (da !== db) return da.localeCompare(db) * dir;
  const ua = getMatchUploadTimestamp(a);
  const ub = getMatchUploadTimestamp(b);
  if (ua !== ub) return (ua - ub) * dir;
  return String(a?.id || '').localeCompare(String(b?.id || '')) * dir;
}

export function filterAndSortMatches(
  matches = [],
  { map = 'all', mode = 'all', query = '', sort = 'newest', onlyBanned = false, bannedMatchIds = null } = {}
) {
  const list = Array.isArray(matches) ? matches.slice() : [];
  const normMap = String(map || 'all').toLowerCase();
  const normMode = String(mode || 'all').toLowerCase();
  const q = String(query || '').trim().toLowerCase();
  const bannedSet =
    bannedMatchIds instanceof Set
      ? bannedMatchIds
      : Array.isArray(bannedMatchIds)
        ? new Set(bannedMatchIds.map((id) => String(id || '').trim()).filter(Boolean))
        : null;

  const filtered = list.filter((m) => {
    if (!m) return false;
    if (normMap !== 'all' && normalizeMapSlug(m.mapName) !== normMap) return false;
    if (normMode !== 'all' && normalizeModeKey(m.mode) !== normMode) return false;
    if (onlyBanned) {
      const mid = String(m.id || '').trim();
      const inSet = bannedSet ? bannedSet.has(mid) : false;
      if (!inSet && !m.hasBannedPlayer) return false;
    }
    if (q) {
      const hay = [
        m.title,
        m.mapName,
        formatMapLabel(m.mapName),
        m.mode,
        m.result,
        m.note,
        m.notes,
        m.steamPlayerName,
        `${m.team1Score}:${m.team2Score}`,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === 'oldest') {
      return compareMatchesByDateThenUpload(a, b, { ascending: true });
    }
    if (sort === 'score') {
      return scoreForMatch(b.stats) - scoreForMatch(a.stats);
    }
    if (sort === 'adr') {
      return Number(b.stats?.adr || 0) - Number(a.stats?.adr || 0);
    }
    if (sort === 'kd') {
      const kdA = Number(a.stats?.kills || 0) / Math.max(1, Number(a.stats?.deaths || 0));
      const kdB = Number(b.stats?.kills || 0) / Math.max(1, Number(b.stats?.deaths || 0));
      return kdB - kdA;
    }
    return compareMatchesByDateThenUpload(a, b, { ascending: false });
  });

  return filtered;
}

export function findDemoFocusPlayer(overviewDoc, match = {}, player = null) {
  const players = Array.isArray(overviewDoc?.players) ? overviewDoc.players : [];
  if (!players.length) return null;

  const steamId = String(player?.steamId || match?.steamId || '').replace(/^steam:/i, '').trim();
  if (steamId) {
    const bySteam = players.find((p) => {
      const pid = String(p?.player_id || '').replace(/^steam:/i, '').trim();
      const sid = String(p?.steam_id || p?.steamid || '').replace(/^steam:/i, '').trim();
      return pid === steamId || sid === steamId;
    });
    if (bySteam) return bySteam;
  }

  const targetName = String(match?.steamPlayerName || player?.name || '').trim().toLowerCase();
  if (targetName) {
    const byName = players.find(
      (p) => String(p?.display_name || p?.name || '').trim().toLowerCase() === targetName
    );
    if (byName) return byName;
  }

  const mk = Number(match?.stats?.kills);
  const md = Number(match?.stats?.deaths);
  if (Number.isFinite(mk) && Number.isFinite(md)) {
    const scored = players
      .map((p) => {
        const ps = p?.stats || {};
        const pk = Number(ps.kills);
        const pd = Number(ps.deaths);
        if (!Number.isFinite(pk) || !Number.isFinite(pd)) return null;
        return { p, diff: Math.abs(pk - mk) + Math.abs(pd - md) };
      })
      .filter(Boolean)
      .sort((a, b) => a.diff - b.diff);
    if (scored.length && scored[0].diff <= 1) return scored[0].p;
  }
  return players[0];
}

export function computePlayerHsPct(stats = {}) {
  const killsRaw = stats.kills;
  const kills = killsRaw != null && killsRaw !== '' ? Number(killsRaw) : NaN;
  if (Number.isFinite(kills) && kills <= 0) return null;
  const explicit = stats.hs_pct ?? stats.hs_percent ?? stats.headshot_pct ?? stats.hsPct ?? stats.hs;
  if (explicit !== undefined && explicit !== null && explicit !== '' && Number.isFinite(Number(explicit))) {
    return Math.max(0, Math.min(100, Number(explicit)));
  }
  const hsKills = Number(stats.headshot_kills ?? stats.headshots ?? stats.hs_kills ?? NaN);
  if (Number.isFinite(kills) && kills > 0 && Number.isFinite(hsKills) && hsKills >= 0) {
    return Math.max(0, Math.min(100, (hsKills / kills) * 100));
  }
  return null;
}

const SCOREBOARD_STEAM_ID64_RE = /^7656119[0-9]{10}$/;

export function extractPlayerSteamId64(player = null) {
  if (!player || typeof player !== 'object') return '';
  const candidates = [
    player.steam_id,
    player.steamid,
    player.steamId64,
    player.steamId,
    player.player_id,
  ];
  for (const raw of candidates) {
    const clean = String(raw || '').replace(/^steam:/i, '').trim();
    if (SCOREBOARD_STEAM_ID64_RE.test(clean)) return clean;
  }
  return '';
}

export function extractMatchScoreboardSteamIds(overviewDoc = null) {
  const players = Array.isArray(overviewDoc?.players) ? overviewDoc.players : [];
  const seen = new Set();
  const ids = [];
  for (const p of players) {
    const sid = extractPlayerSteamId64(p);
    if (!sid || seen.has(sid)) continue;
    seen.add(sid);
    ids.push(sid);
  }
  return ids;
}

function resolvePlayerTeamKey(player = null) {
  if (!player || typeof player !== 'object') return '';
  const raw =
    player.team_id ??
    player.teamId ??
    player.starting_team_id ??
    player.starting_team ??
    player.team ??
    player.starting_side ??
    '';
  return String(raw || '').trim().toLowerCase();
}

export function computeScoreboardRows(scoreboard = [], focusPlayer = null, roundCount = 0) {
  if (!Array.isArray(scoreboard)) return [];
  const focusTeamKey = focusPlayer ? resolvePlayerTeamKey(focusPlayer) : '';
  return scoreboard.map((p) => {
    const ps = p?.stats || {};
    const kills = Math.max(0, Number(ps.kills ?? 0) || 0);
    const deaths = Math.max(0, Number(ps.deaths ?? 0) || 0);
    const assists = Math.max(0, Number(ps.assists ?? 0) || 0);
    const adrRaw = ps.adr;
    const adr =
      adrRaw != null && adrRaw !== '' && Number.isFinite(Number(adrRaw))
        ? Math.max(0, Number(adrRaw))
        : null;
    const hs = computePlayerHsPct(ps);
    const rawDamage = Number(ps.damage_dealt ?? ps.damage ?? NaN);
    const damage =
      Number.isFinite(rawDamage) && rawDamage >= 0
        ? rawDamage
        : adr !== null && adr > 0 && roundCount > 0
          ? adr * roundCount
          : 0;
    const ud = Math.max(0, Number(ps.utility_damage ?? ps.ud ?? 0) || 0);
    const mvp = Math.max(0, Number(ps.mvps ?? ps.mvp ?? 0) || 0);
    const score = scoreForMatch({ kills, deaths, assists, damage, hs, adr: adr ?? 0, ud, mvp });
    const isFocus = Boolean(focusPlayer && p === focusPlayer);
    const teamKey = resolvePlayerTeamKey(p);
    let relation = 'unknown';
    if (isFocus) relation = 'self';
    else if (focusTeamKey && teamKey) {
      relation = teamKey === focusTeamKey ? 'teammate' : 'enemy';
    }
    return {
      raw: p,
      name: String(p?.display_name || p?.name || 'Player'),
      steamId64: extractPlayerSteamId64(p),
      teamKey,
      relation,
      kills,
      deaths,
      assists,
      adr,
      hs,
      score,
      isFocus,
    };
  });
}

export function sortScoreboardRows(rows = [], sortState = { key: 'score', dir: 'desc' }) {
  const key = String(sortState?.key || 'score');
  const dir = sortState?.dir === 'asc' ? 1 : -1;
  return rows.slice().sort((a, b) => {
    if (key === 'name') {
      const cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      if (cmp !== 0) return cmp * dir;
    } else {
      const avRaw = a?.[key];
      const bvRaw = b?.[key];
      const aMissing = avRaw === null || avRaw === undefined || !Number.isFinite(Number(avRaw));
      const bMissing = bvRaw === null || bvRaw === undefined || !Number.isFinite(Number(bvRaw));
      if (aMissing !== bMissing) return aMissing ? 1 : -1;
      if (!aMissing && !bMissing) {
        const av = Number(avRaw);
        const bv = Number(bvRaw);
        if (av !== bv) return (av - bv) * dir;
      }
    }
    if (b.score !== a.score) return b.score - a.score;
    return b.kills - a.kills;
  });
}

const SILENCED_WEAPON_PAIRS = [
  ['m4a1', 'm4a1_silencer'],
  ['hkp2000', 'usp_silencer'],
];

export function reconcileSilencedWeaponStats(weaponsInput = []) {
  if (!Array.isArray(weaponsInput) || !weaponsInput.length) return [];
  const list = weaponsInput.map((w) => ({ ...w }));
  const byId = new Map(list.map((w) => [String(w.weapon_id || '').toLowerCase(), w]));
  const dropIds = new Set();

  for (const [baseId, silId] of SILENCED_WEAPON_PAIRS) {
    const base = byId.get(baseId);
    const sil = byId.get(silId);
    if (!base || !sil) continue;
    const baseKills = Number(base.kills || 0);
    const silKills = Number(sil.kills || 0);
    const baseDmg = Number(base.damage_dealt || 0);
    const silDmg = Number(sil.damage_dealt || 0);
    const baseHits = Number(base.hits || 0);
    const silHits = Number(sil.hits || 0);

    // CS2 Source 2 reports player_hurt with the base class (m4a1 / hkp2000) for silenced kills.
    if (silKills > 0 && silDmg === 0 && silHits === 0 && baseKills === 0 && (baseDmg > 0 || baseHits > 0)) {
      sil.damage_dealt = Math.round((silDmg + baseDmg) * 10) / 10;
      if (base.hits != null) sil.hits = silHits + baseHits;
      if (sil.shots == null && base.shots != null) sil.shots = Number(base.shots || 0);
      else if (base.shots != null && Number(sil.shots || 0) === 0) sil.shots = Number(base.shots || 0);
      const sShots = Number(sil.shots ?? 0);
      const sHits = Number(sil.hits ?? 0);
      if (sShots > 0) {
        sil.accuracy_proxy_pct = Math.min(100, Math.round((sHits / sShots) * 1000) / 10);
      }
      dropIds.add(baseId);
    }
  }

  return list
    .filter((w) => !dropIds.has(String(w.weapon_id || '').toLowerCase()))
    .sort((a, b) => (Number(b.kills || 0) - Number(a.kills || 0)) || (Number(b.damage_dealt || 0) - Number(a.damage_dealt || 0)));
}

function isKnifeRoundEntry(r) {
  if (!r || typeof r !== 'object') return false;
  return Boolean(
    r.is_knife_round === true ||
    r.phase === 'knife' ||
    r?.outcome?.is_knife_round === true ||
    r?.result?.is_knife_round === true ||
    (r.half === null && /^phase:\s*knife\b/i.test(String(r.round_summary || '')))
  );
}

function deriveTeamSideSplitsFromRounds(rounds = [], teamId = '') {
  if (!Array.isArray(rounds) || !rounds.length || !teamId) return { CT: null, T: null };
  const acc = {
    CT: { rounds_played: 0, rounds_won: 0 },
    T: { rounds_played: 0, rounds_won: 0 },
  };
  for (const r of rounds) {
    if (!r || isKnifeRoundEntry(r)) continue;
    const s = String(r.side_by_team?.[teamId] || '').toUpperCase();
    if (s !== 'CT' && s !== 'T') continue;
    acc[s].rounds_played += 1;
    if (String(r.winner_team_id || '') === teamId) {
      acc[s].rounds_won += 1;
    }
  }
  const makeSide = (k) => {
    const a = acc[k];
    if (!a.rounds_played) return null;
    return {
      rounds_played: a.rounds_played,
      rounds_won: a.rounds_won,
      win_pct: Math.round((a.rounds_won / a.rounds_played) * 1000) / 10,
      status: 'limited',
    };
  };
  return { CT: makeSide('CT'), T: makeSide('T') };
}

export function extractMatchDetailMetrics(match, overviewDoc = null, player = null) {
  const st = match?.stats || {};
  const kills = Number(st.kills || 0);
  const deaths = Number(st.deaths || 0);
  const assists = Number(st.assists || 0);
  const optNum = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const fp = findDemoFocusPlayer(overviewDoc, match, player);
  const adr = optNum(st.adr ?? fp?.stats?.adr);
  const hs = kills > 0 ? optNum(st.hs ?? computePlayerHsPct(fp?.stats)) : null;
  const hsClamped = hs !== null ? Math.max(0, Math.min(100, hs)) : null;
  const ef = optNum(st.ef ?? st.enemies_flashed ?? fp?.stats?.enemy_blinds ?? fp?.stats?.enemies_flashed);
  const ud = optNum(st.ud ?? st.utility_damage ?? fp?.stats?.utility_damage);
  const mvp = optNum(st.mvp ?? st.mvps ?? fp?.stats?.mvps);
  const kd = deaths > 0 ? kills / deaths : kills;
  const score10 = scoreForMatch(st);
  const teams = Array.isArray(overviewDoc?.teams) ? overviewDoc.teams : [];
  const focusTeamId = fp?.team_id ? String(fp.team_id) : '';
  const focusTeam = teams.find((tm) => focusTeamId && String(tm?.team_id || '') === focusTeamId) || teams[0] || null;
  const resolvedTeamId = focusTeam?.team_id ? String(focusTeam.team_id) : focusTeamId;
  const oppTeam = teams.find((tm) => tm !== focusTeam) || teams[1] || null;

  const rounds = Array.isArray(overviewDoc?.rounds)
    ? overviewDoc.rounds.filter((r) => r && !isKnifeRoundEntry(r))
    : [];

  const sideCt = fp?.side_splits?.CT || null;
  const sideT = fp?.side_splits?.T || null;
  let teamCt = focusTeam?.side_splits?.CT || null;
  let teamT = focusTeam?.side_splits?.T || null;
  const teamCtPlayed = Number(teamCt?.rounds_played ?? 0);
  const teamTPlayed = Number(teamT?.rounds_played ?? 0);
  if ((!teamCt || !teamT || (teamCtPlayed === 0 && teamTPlayed === 0)) && rounds.length && resolvedTeamId) {
    const derived = deriveTeamSideSplitsFromRounds(rounds, resolvedTeamId);
    if (!teamCt || teamCtPlayed === 0) teamCt = derived.CT || teamCt;
    if (!teamT || teamTPlayed === 0) teamT = derived.T || teamT;
  }

  const rawWeapons = Array.isArray(fp?.weapon_stats?.weapons) ? fp.weapon_stats.weapons : [];
  const weapons = reconcileSilencedWeaponStats(rawWeapons);
  const utility = fp?.utility_summary || null;

  const teamTac = Array.isArray(overviewDoc?.tactical_metrics?.by_team)
    ? overviewDoc.tactical_metrics.by_team.find((x) => !resolvedTeamId || String(x.team_id || '') === resolvedTeamId) ||
      overviewDoc.tactical_metrics.by_team[0]
    : null;
  const clutches = fp?.tactical_metrics?.clutches || teamTac?.clutches || null;

  const econTeams = Array.isArray(overviewDoc?.economy_breakdown?.by_team)
    ? overviewDoc.economy_breakdown.by_team
    : [];
  const teamEcon = econTeams.length
    ? econTeams.find((x) => !resolvedTeamId || String(x.team_id || '') === resolvedTeamId) || econTeams[0]
    : null;
  const oppEcon = econTeams.length > 1
    ? econTeams.find((x) => x !== teamEcon) || null
    : null;

  const turningPoints = Array.isArray(overviewDoc?.tactical_metrics?.turning_points)
    ? overviewDoc.tactical_metrics.turning_points
    : [];
  const scoreboard = Array.isArray(overviewDoc?.players) ? overviewDoc.players : [];

  const aimMechanics = extractPlayerAimMechanics(fp, match);
  const hitgroupBreakdown = extractPlayerHitgroupBreakdown(fp, match, aimMechanics);
  const flashMetrics = extractPlayerFlashMetrics(fp, match);
  const matchRating = extractPlayerMatchRating(fp, overviewDoc, match);
  const econRuleVersion = String(overviewDoc?.economy_breakdown?.rule_version || '').trim() || null;
  const econByPlayer = Array.isArray(overviewDoc?.economy_breakdown?.by_player)
    ? overviewDoc.economy_breakdown.by_player
    : [];
  const resolvedPlayerId = String(
    fp?.player_id ||
    (extractPlayerSteamId64(fp) ? `steam:${extractPlayerSteamId64(fp)}` : '') ||
    (match?.steamId ? `steam:${String(match.steamId).replace(/^steam:/i, '').trim()}` : '') ||
    (player?.steamId ? `steam:${String(player.steamId).replace(/^steam:/i, '').trim()}` : '')
  ).trim();
  const playerEcon = econByPlayer.length && resolvedPlayerId
    ? econByPlayer.find((x) => String(x?.player_id || '').trim() === resolvedPlayerId) || null
    : null;

  return {
    kills,
    deaths,
    assists,
    adr,
    hs: hsClamped,
    ef,
    ud,
    mvp,
    kd,
    score10,
    focusPlayer: fp,
    focusTeam,
    oppTeam,
    focusTeamId: resolvedTeamId,
    focusPlayerId: resolvedPlayerId,
    sideCt,
    sideT,
    teamCt,
    teamT,
    weapons,
    utility,
    clutches,
    teamEcon,
    oppEcon,
    playerEcon,
    econByPlayer,
    econRuleVersion,
    turningPoints,
    rounds,
    scoreboard,
    aimMechanics,
    hitgroupBreakdown,
    flashMetrics,
    utilityModelC: extractUtilityModelCSummary(utility),
    matchRating,
  };
}

function finiteOrNull(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function extractPlayerMatchRating(focusPlayer = null, overviewDoc = null, match = null) {
  const raw =
    focusPlayer?.match_rating ||
    match?.matchRating ||
    match?.match_rating ||
    null;
  if (!raw || typeof raw !== 'object') return null;

  const allowedConf = new Set(['high', 'medium', 'low', 'unavailable']);
  const rawConf = String(raw.confidence || '').trim().toLowerCase();
  const hasExplicitConf = allowedConf.has(rawConf);

  const bounded = (v, min = 0, max = 5) => {
    const n = finiteOrNull(v);
    if (n === null || n < min || n > max) return null;
    return Math.round(n * 100) / 100;
  };
  const swingBounded = (v, dec = 2) => {
    const n = finiteOrNull(v);
    if (n === null) return null;
    const f = Math.pow(10, dec);
    return Math.round(n * f) / f;
  };

  const overall = bounded(raw.overall, 0, 5);
  const ctRating = bounded(raw.ct_rating ?? raw.ctRating, 0, 5);
  const tRating = bounded(raw.t_rating ?? raw.tRating, 0, 5);
  const swingAvg = swingBounded(raw.win_prob_swing_avg ?? raw.winProbSwingAvg, 2);
  const swingTotal = swingBounded(raw.win_prob_swing_total ?? raw.winProbSwingTotal, 1);

  const rawComp = raw.components && typeof raw.components === 'object' ? raw.components : null;
  const components = rawComp
    ? {
        impact: bounded(rawComp.impact, 0, 5),
        damage: bounded(rawComp.damage, 0, 5),
        kast_survival: bounded(rawComp.kast_survival ?? rawComp.kastSurvival, 0, 5),
        kills: bounded(rawComp.kills, 0, 5),
        support: bounded(rawComp.support, 0, 5),
      }
    : null;
  const hasCompVal = Boolean(components && Object.values(components).some((v) => v !== null));

  const hasAnyNumeric =
    overall !== null ||
    ctRating !== null ||
    tRating !== null ||
    swingAvg !== null ||
    swingTotal !== null ||
    hasCompVal;

  if (!hasAnyNumeric && !hasExplicitConf) return null;

  const isUnavailable = overall === null || rawConf === 'unavailable';
  const confidence = hasExplicitConf
    ? rawConf
    : (isUnavailable ? 'unavailable' : 'medium');

  const roundsFromOverview = Array.isArray(overviewDoc?.rounds)
    ? overviewDoc.rounds.filter((r) => r && !isKnifeRoundEntry(r)).length
    : null;
  const roundsAnalyzed =
    finiteOrNull(raw.rounds_analyzed) ??
    finiteOrNull(focusPlayer?.stats?.rounds_played) ??
    (roundsFromOverview && roundsFromOverview > 0 ? roundsFromOverview : null);

  return {
    version: typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '1.0',
    overall: isUnavailable && rawConf === 'unavailable' ? null : overall,
    ct_rating: isUnavailable && rawConf === 'unavailable' ? null : ctRating,
    t_rating: isUnavailable && rawConf === 'unavailable' ? null : tRating,
    win_prob_swing_avg: swingAvg,
    win_prob_swing_total: swingTotal,
    components: isUnavailable && rawConf === 'unavailable' ? null : (hasCompVal ? components : null),
    confidence,
    limitation: typeof raw.limitation === 'string' && raw.limitation.trim() ? raw.limitation.trim() : null,
    rounds_analyzed: roundsAnalyzed,
  };
}

export function extractPlayerAimMechanics(focusPlayer = null, match = null) {
  const raw =
    focusPlayer?.tactical_metrics?.aim_mechanics ||
    focusPlayer?.aim_mechanics ||
    match?.aimMechanics ||
    null;
  if (!raw || typeof raw !== 'object') return null;

  const finiteInRange = (v, min, max) => {
    const n = finiteOrNull(v);
    return n !== null && n >= min && n <= max ? n : null;
  };
  const status = String(raw.status || '').toLowerCase() || null;
  const aimRating = finiteInRange(raw.aim_rating, 0, 100);
  const allowedTtdConf = new Set(['high', 'medium', 'low', 'unavailable']);
  const rawConf = String(raw.ttd_confidence || '').trim().toLowerCase();
  const ttdConfidence = allowedTtdConf.has(rawConf) ? rawConf : null;
  const rawTtdMs = finiteOrNull(raw.time_to_damage_ms);
  const ttdMs = ttdConfidence === 'unavailable' ? null : (rawTtdMs !== null && rawTtdMs > 0 ? rawTtdMs : null);
  const ttfsRaw = finiteOrNull(raw.time_to_first_shot_ms);
  const ttfsMs = ttdConfidence === 'unavailable' ? null : (ttfsRaw !== null && ttfsRaw >= 0 ? ttfsRaw : null);
  const rawBd = raw.ttd_source_breakdown && typeof raw.ttd_source_breakdown === 'object' ? raw.ttd_source_breakdown : null;
  const ttdSourceBreakdown = rawBd
    ? {
        spotted_by: finiteOrNull(rawBd.spotted_by),
        geometry_fallback: finiteOrNull(rawBd.geometry_fallback),
        filtered_smoke: finiteOrNull(rawBd.filtered_smoke),
        filtered_wallbang: finiteOrNull(rawBd.filtered_wallbang),
        filtered_blind: finiteOrNull(rawBd.filtered_blind),
        filtered_z_band: finiteOrNull(rawBd.filtered_z_band),
      }
    : null;
  const sampleDuels = finiteOrNull(raw.sample_duels);
  const sampleTtdDuels = finiteOrNull(raw.sample_ttd_duels);
  const csShots = finiteOrNull(raw.counter_strafe_shots);
  const csGoodShots = finiteOrNull(raw.counter_strafe_good_shots);
  const spottedShots = finiteOrNull(raw.spotted_shots);
  const spottedHits = finiteOrNull(raw.spotted_hits);
  const firstShotAttempts = finiteOrNull(raw.first_shot_attempts);
  const firstShotHits = finiteOrNull(raw.first_shot_hits);
  const sprayBursts = finiteOrNull(raw.spray_bursts);

  const chDeg = sampleDuels === 0 ? null : finiteInRange(raw.crosshair_placement_deg, 0, 180);
  const csPct = csShots === 0 ? null : finiteInRange(raw.counter_strafe_pct, 0, 100);
  const spottedPct = spottedShots === 0 ? null : finiteInRange(raw.spotted_accuracy_pct, 0, 100);
  const firstShotPct = firstShotAttempts === 0 ? null : finiteInRange(raw.first_shot_accuracy_pct, 0, 100);
  const sprayScore = sprayBursts === 0 ? null : finiteInRange(raw.spray_control_score, 0, 100);

  const hasAnyNumeric =
    aimRating !== null ||
    ttdMs !== null ||
    ttfsMs !== null ||
    chDeg !== null ||
    csPct !== null ||
    spottedPct !== null ||
    firstShotPct !== null ||
    sprayScore !== null;

  if (!hasAnyNumeric && status === 'unavailable') return null;
  if (!hasAnyNumeric && status === null && !raw.hitgroups) return null;

  return {
    status: hasAnyNumeric ? (status && status !== 'unavailable' ? status : 'available') : 'unavailable',
    aim_rating: aimRating,
    time_to_damage_ms: ttdMs,
    time_to_first_shot_ms: ttfsMs,
    ttd_confidence: ttdConfidence,
    ttd_source_breakdown: ttdSourceBreakdown,
    crosshair_placement_deg: chDeg,
    crosshair_offset_yaw_deg: finiteOrNull(raw.crosshair_offset_yaw_deg),
    crosshair_offset_pitch_deg: finiteOrNull(raw.crosshair_offset_pitch_deg),
    crosshair_abs_yaw_deg: finiteOrNull(raw.crosshair_abs_yaw_deg),
    crosshair_abs_pitch_deg: finiteOrNull(raw.crosshair_abs_pitch_deg),
    crosshair_avg_distance_u: finiteOrNull(raw.crosshair_avg_distance_u),
    crosshair_offset_samples: finiteOrNull(raw.crosshair_offset_samples),
    counter_strafe_pct: csPct,
    counter_strafe_shots: csShots,
    counter_strafe_good_shots: csGoodShots,
    spotted_accuracy_pct: spottedPct,
    spotted_shots: spottedShots,
    spotted_hits: spottedHits,
    first_shot_accuracy_pct: firstShotPct,
    first_shot_attempts: firstShotAttempts,
    first_shot_hits: firstShotHits,
    spray_control_score: sprayScore,
    spray_bursts: sprayBursts,
    sample_duels: sampleDuels,
    sample_ttd_duels: sampleTtdDuels,
    hitgroups: raw.hitgroups && typeof raw.hitgroups === 'object' ? raw.hitgroups : null,
  };
}

export function extractPlayerHitgroupBreakdown(focusPlayer = null, match = null, aimMechanics = null) {
  const candidate =
    focusPlayer?.tactical_metrics?.hitgroup_breakdown ||
    focusPlayer?.hitgroup_breakdown ||
    match?.hitgroupBreakdown ||
    aimMechanics?.hitgroups ||
    focusPlayer?.tactical_metrics?.aim_mechanics?.hitgroups ||
    null;

  if (!candidate || typeof candidate !== 'object') return null;
  if (String(candidate.status || '').toLowerCase() === 'unavailable') return null;

  const countSrc = candidate.counts && typeof candidate.counts === 'object' ? candidate.counts : candidate;
  const totalHits = Math.max(
    Number(candidate.total_hits ?? candidate.hits_total ?? 0) || 0,
    ['head', 'chest', 'stomach', 'arms', 'legs', 'other'].reduce(
      (sum, k) => sum + Math.max(0, Number(countSrc?.[k] ?? 0) || 0),
      0
    )
  );
  if (totalHits <= 0) return null;
  return candidate;
}

export function buildLocalFallbackRecap(match, locale = 'en') {
  const isFa = locale === 'fa';
  const st = match?.stats || {};
  const k = Number(st.kills || 0);
  const d = Number(st.deaths || 0);
  const a = Number(st.assists || 0);
  const kd = d > 0 ? (k / d).toFixed(2) : k.toFixed(2);
  const optNum = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const adr = optNum(st.adr);
  const adrLabel = adr != null ? String(adr) : '—';
  const hs = k > 0 ? optNum(st.hs) : null;
  const hsLabel = hs != null ? `${Math.max(0, Math.min(100, hs))}%` : '—';
  const ef = optNum(st.ef ?? st.enemies_flashed);
  const ud = optNum(st.ud ?? st.utility_damage);
  const mvp = optNum(st.mvp ?? st.mvps);
  const efLabel = ef != null ? String(ef) : '—';
  const udLabel = ud != null ? String(ud) : '—';
  const mvpLabel = mvp != null ? String(mvp) : '—';
  const score10 = scoreForMatch(st).toFixed(2);
  const mapLabel = formatMapLabel(match?.mapName);
  const resLabel = resultText(match?.result, locale);
  const s1 = match?.team1Score ?? 0;
  const s2 = match?.team2Score ?? 0;
  const mode = String(match?.mode || 'premier').toUpperCase();
  const dateLabel = match?.date ? fmtDate(match.date) : '';

  const lines = isFa
    ? [
        `**MatchMind CS2 — گزارش بازی | ${mapLabel}**`,
        `${resLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode}`,
        '',
        `اسکوربورد: **${k}/${d}/${a}** (K/D ${kd}) | ADR **${adrLabel}** | HS **${hsLabel}** | نمره **${score10}/10**`,
        `یوتیلیتی: **${efLabel} EF** · **${udLabel} UD** · MVP **${mvpLabel}**`,
      ]
    : [
        `**MatchMind CS2 — Match Recap | ${mapLabel}**`,
        `${resLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode}`,
        '',
        `Scoreboard: **${k}/${d}/${a}** (K/D ${kd}) | ADR **${adrLabel}** | HS **${hsLabel}** | Score **${score10}/10**`,
        `Utility: **${efLabel} EF** · **${udLabel} UD** · MVP **${mvpLabel}**`,
      ];

  return {
    mapLabel,
    resultLabel: resLabel,
    team1Score: s1,
    team2Score: s2,
    discordText: lines.join('\n'),
    turningPoints: [],
    hasDemo: hasDemoArchive(match),
  };
}

export function extractPlayerFlashMetrics(focusPlayer = null, match = null) {
  const util = focusPlayer?.utility_summary || null;
  const fm = util?.flash_metrics || match?.flashMetrics || null;
  if (fm && String(fm.status || '').toLowerCase() === 'unavailable') {
    const fallbackEnemyDur = finiteOrNull(util?.enemy_blind_duration_total_sec ?? util?.enemy_blind_duration_seconds);
    if (fallbackEnemyDur === null) return null;
  }
  const enemyTotal = finiteOrNull(
    fm?.enemy_blind_duration_total_sec ??
      util?.enemy_blind_duration_total_sec ??
      util?.enemy_blind_duration_seconds
  );
  const teamTotal = finiteOrNull(
    fm?.team_blind_duration_total_sec ??
      util?.team_blind_duration_total_sec ??
      util?.team_blind_duration_seconds
  );
  const selfTotal = finiteOrNull(
    fm?.self_blind_duration_total_sec ?? util?.self_blind_duration_total_sec
  );
  const avgPerFlash = finiteOrNull(
    fm?.enemy_blind_avg_sec_per_flash ?? util?.enemy_blind_avg_sec_per_flash
  );
  const enemyCount = finiteOrNull(fm?.enemy_blind_count ?? util?.enemy_blinds);
  const teamCount = finiteOrNull(fm?.team_blind_count ?? util?.team_blinds);
  const selfCount = finiteOrNull(fm?.self_blind_count ?? util?.self_blinds);
  const effectiveFlashCount = finiteOrNull(fm?.effective_flash_count);
  const rawBest = fm?.best_flash_throw || util?.best_flash_throw || null;
  const rawBestDur = rawBest && typeof rawBest === 'object' ? finiteOrNull(rawBest.enemy_blind_duration_sec) : null;
  const rawBestEnemies = rawBest && typeof rawBest === 'object' ? finiteOrNull(rawBest.enemies_blinded) : null;
  const bestFlashThrow =
    rawBest && typeof rawBest === 'object' && rawBestDur !== null && rawBestDur > 0 && (rawBestEnemies === null || rawBestEnemies > 0)
      ? {
          round_number: finiteOrNull(rawBest.round_number),
          throw_id: rawBest.throw_id ? String(rawBest.throw_id) : null,
          event_id: rawBest.event_id ? String(rawBest.event_id) : null,
          enemies_blinded: rawBestEnemies,
          teammates_blinded: finiteOrNull(rawBest.teammates_blinded),
          enemy_blind_duration_sec: rawBestDur,
          area_callout: rawBest.area_callout ? String(rawBest.area_callout) : null,
        }
      : null;

  const hasAnyDuration = enemyTotal !== null || teamTotal !== null || selfTotal !== null || avgPerFlash !== null;
  if (!hasAnyDuration && !bestFlashThrow) {
    const rawThrows =
      util?.throws?.flashbang ??
      util?.throws?.flash ??
      util?.throws?.flashes ??
      util?.by_type?.flashbang ??
      util?.flash_throws ??
      null;
    const flashThrowsCount = finiteOrNull(rawThrows);
    if (flashThrowsCount === 0) {
      return {
        status: 'zero_thrown',
        enemy_blind_duration_total_sec: 0,
        enemy_blind_avg_sec_per_flash: null,
        enemy_blind_count: 0,
        effective_flash_count: 0,
        team_blind_duration_total_sec: 0,
        team_blind_count: 0,
        self_blind_duration_total_sec: 0,
        self_blind_count: 0,
        best_flash_throw: null,
      };
    }
    const knownEnemyBlinds = finiteOrNull(
      util?.enemy_blinds ??
        focusPlayer?.stats?.enemy_blinds ??
        focusPlayer?.stats?.enemies_flashed ??
        match?.stats?.ef
    );
    if (flashThrowsCount !== null && flashThrowsCount > 0 && knownEnemyBlinds === 0) {
      return {
        status: 'zero_enemy_blinds',
        enemy_blind_duration_total_sec: 0,
        enemy_blind_avg_sec_per_flash: 0,
        enemy_blind_count: 0,
        effective_flash_count: 0,
        team_blind_duration_total_sec: teamTotal,
        team_blind_count: teamCount,
        self_blind_duration_total_sec: selfTotal,
        self_blind_count: selfCount,
        best_flash_throw: null,
      };
    }
    return null;
  }

  return {
    status: String(fm?.status || (avgPerFlash !== null || selfTotal !== null ? 'available' : 'limited')),
    enemy_blind_duration_total_sec: enemyTotal,
    enemy_blind_avg_sec_per_flash: avgPerFlash,
    enemy_blind_count: enemyCount,
    effective_flash_count: effectiveFlashCount,
    team_blind_duration_total_sec: teamTotal,
    team_blind_count: teamCount,
    self_blind_duration_total_sec: selfTotal,
    self_blind_count: selfCount,
    best_flash_throw: bestFlashThrow,
  };
}

const MISTAKE_FALLBACK_COPY = {
  fa: {
    CAUGHT_WITH_UTILITY: {
      title: 'مرگ با نارنجک یا چاقو در دست',
      suggestion: 'پیش از درگیری و پیک، سلاح اصلی را آماده نگه دارید و یوتیلیتی را از پشت کاور پرتاب کنید.',
    },
    FATAL_TEAM_FLASH: {
      title: 'فلش مرگبار روی هم‌تیمی',
      suggestion: 'پیش از پرتاب فلش پاپ یا ورودی سایت، حتماً زمان‌بندی را به هم‌تیمی اعلام کنید.',
    },
    UNTRADED_EARLY_DEATH: {
      title: 'مرگ زودهنگام بدون ترید (زیر ۲۰ ثانیه)',
      suggestion: 'آغاز راند را با فاصلهٔ ترید از هم‌تیمی بازی کنید تا در صورت پیک اولیه جبران شود.',
    },
    WASTED_UTILITY_CLUSTER: {
      title: 'خوشهٔ هدررفت یوتیلیتی',
      suggestion: 'زاویهٔ پرتاب مولوتف و HE را مرور کنید و از پرتاب مولوتف داخل اسموک فعال بپرهیزید.',
    },
    TEAM_DAMAGE_EXCESS: {
      title: 'آسیب بیش‌ازحد به هم‌تیمی',
      suggestion: 'در کنترل اسپری و پرتاب نارنجک HE/مولوتف در فضاهای تنگ مراقب خط حرکت هم‌تیمی‌ها باشید.',
    },
    EXPOSED_BOMB_PLANT: {
      title: 'پلنت بمب بدون کاور',
      suggestion: 'پیش از کاشت بمب زاویه‌های باز را اسموک کنید یا از هم‌تیمی پوشش مستقیم بخواهید.',
    },
    LATE_RETAKE_NO_TIME: {
      title: 'ریتیک دیرهنگام بدون زمان دیفیوز',
      suggestion: 'زمان باقی‌ماندهٔ بمب و داشتن کیت را بسنجید و در صورت نبود زمان، سلاح را سیو کنید.',
    },
    REPEATED_ZONE_DEATH: {
      title: 'نکتهٔ موقعیتی: مرگ تکراری در یک زون',
      suggestion: 'اگر در این زون ثابت بازی می‌کنید، هر چند راند زاویه یا زمان‌بندی دفاع/پیک را متنوع کنید.',
    },
    UNTRADED_ISOLATED_DEATH: {
      title: 'مرگ ایزوله در فاز اولیه یا میانی راند بدون هم‌تیمی پشتیبان برای تِرید',
      suggestion: 'پیش از باز کردن دوئل در ۴۵ ثانیهٔ ابتدایی راند، حضور هم‌تیمی هم‌طبقه در شعاع پشتیبانی را هماهنگ کن.',
    },
    MISSED_TRADE_OPPORTUNITY: {
      title: 'فرصت تِریدِ ازدست‌رفته با وجود حضور هم‌تیمی نزدیک و هم‌طبقه',
      suggestion: 'وقتی یار پیش‌رو در فاصلهٔ ۱۴ متری درگیر می‌شود، بلافاصله برای ریفرگ هم‌زمان آماده بمان.',
    },
    POST_PLANT_OVERPEEK: {
      title: 'پیک بی‌دلیل پس از پلنت در شرایط برتری یا برابری عددی و باخت راند',
      suggestion: 'پس از پلنت با برتری عددی و زمان کافی بمب، عقب بکش و با کراس‌فایر دفاع کن نه دوئل تکی.',
    },
    DIED_WITH_UNUSED_UTILITY: {
      title: 'مرگ پس از گذشت زمان کافی از راند با یوتیلیتی خرج‌نشده در اینونتوری',
      suggestion: 'پیش از باز کردن دوئل در فاز میانی راند، یوتیلیتی کلیدی را برای کنترل فضا یا پشتیبانی مصرف کن.',
    },
    TEAM_FLASH_COSTED_DEATH: {
      title: 'فلش هم‌تیمی که بلافاصله منجر به کور شدن شدید و مرگ او شد',
      suggestion: 'پیش از پرتاب فلش پشتیبانی هماهنگ کن و از پاپ‌فلش پشت سر هم‌تیمی استفاده کن.',
    },
    MAN_ADVANTAGE_THROWN: {
      title: 'از دست دادن راند پس از رسیدن به برتری عددی تیمی',
      suggestion: 'پس از گرفتن برتری عددی، دوئل تکی را متوقف کن و با کراس‌فایر و بازی گروهی راند را ببند.',
    },
    ANTI_ECO_UPSET_COLLAPSE: {
      title: 'باخت راند ضد-اکو در شرایط برتری تجهیزاتی واضح نسبت به حریف',
      suggestion: 'در راند ضد-اکو فاصله را حفظ کن، با یوتیلیتی ورودها را ببند و تکی راش نده.',
    },
    MULTI_DEATH_CLUSTER: {
      title: 'فروپاشی سریع چندنفرهٔ تیم در یک فاصلهٔ نزدیک و هم‌طبقه بدون تِرید',
      suggestion: 'فاصله‌گذاری تیمی را هنگام ورود یا دفاع رعایت کن و با فلش ضداسپری زوایا را چک کن.',
    },
    STALLED_LATE_EXECUTE: {
      title: 'تأخیر در اجرای حملهٔ تیم T بدون پلنت یا ورود قطعی تا ثانیهٔ ۸۵ راند',
      suggestion: 'زمانی مشخص برای تصمیم نهایی حمله تعیین کن تا تیم زیر فشار تایمر و ریتیک اجباری گیر نکند.',
    },
    KEY_OPENING_IMPACT: {
      title: 'کیل اول تعیین‌کننده در شرایط برابری خرید یا ضعف تجهیزاتی با برد راند',
      suggestion: 'همین الگوی زمان‌بندی و زاویه‌گیری ورود اول را در راندهای مشابه حفظ کن.',
    },
    CLEAN_TRADE_EXECUTION: {
      title: 'تِرید سریع ظرف ۳ ثانیه که تعادل یا برتری عددی تیم را برگرداند',
      suggestion: 'همین فاصلهٔ پشتیبانی و واکنش سریع پس از مرگ هم‌تیمی را ادامه بده.',
    },
    CLUTCH_CONVERSION: {
      title: 'پیروزی در موقعیت کلاچ با حفظ خونسردی و انتخاب دوئل‌های جداگانه',
      suggestion: 'استفاده از زمان بمب و تفکیک دوئل‌ها در موقعیت کلاچ عالی بود.',
    },
    HIGH_IMPACT_UTILITY_PLAY: {
      title: 'پرتاب یوتیلیتی پربازده با اثر مستقیم تأییدشده در مدل ترکیبی',
      suggestion: 'این لاین‌آپ و زمان‌بندی را در چرخش‌های مشابه تکرار کن.',
    },
    DISCIPLINED_TEAM_CONVERSION: {
      title: 'بستن منظم و هماهنگ راند در پس‌ازپلنت، ریتیک یا برد اکو',
      suggestion: 'همین ساختار گروهی و نظم تاکتیکی را در راندهای کلیدی حفظ کنید.',
    },
  },
  en: {
    CAUGHT_WITH_UTILITY: {
      title: 'Caught with Utility or Knife Out',
      suggestion: 'Keep your primary weapon ready when exposed and throw utility from behind solid cover.',
    },
    FATAL_TEAM_FLASH: {
      title: 'Fatal Team Flash',
      suggestion: 'Call pop-flashes and site-entry flashes ahead of time so teammates can turn away.',
    },
    UNTRADED_EARLY_DEATH: {
      title: 'Untraded Early Death (<20s)',
      suggestion: 'Play early-round peeks at trade distance with a teammate to avoid giving free openers.',
    },
    WASTED_UTILITY_CLUSTER: {
      title: 'Wasted Utility Cluster',
      suggestion: 'Review your molotov and HE lineups and avoid throwing molotovs into active smokes.',
    },
    TEAM_DAMAGE_EXCESS: {
      title: 'Excessive Team Damage',
      suggestion: 'Watch teammate lanes during spray transfers and tighten HE/molotov usage in choke points.',
    },
    EXPOSED_BOMB_PLANT: {
      title: 'Exposed Bomb Plant',
      suggestion: 'Smoke open sightlines or ask a teammate for active crossfire cover before planting.',
    },
    LATE_RETAKE_NO_TIME: {
      title: 'Late Retake With No Time',
      suggestion: 'Track the 40s bomb timer and kit status early; save gear when a retake is mathematically lost.',
    },
    REPEATED_ZONE_DEATH: {
      title: 'Positional Note: Repeated Deaths in Same Zone',
      suggestion: 'If you anchor this spot, vary your angle or peek timing every few rounds.',
    },
    UNTRADED_ISOLATED_DEATH: {
      title: 'Isolated early or mid-round death with no teammate in trade range',
      suggestion: 'Coordinate a same-level support teammate before taking duels in the first 45s of the round.',
    },
    MISSED_TRADE_OPPORTUNITY: {
      title: 'Missed trade opportunity despite a close same-deck teammate',
      suggestion: 'When an entry teammate engages within 14m on the same level, swing immediately for the refrag.',
    },
    POST_PLANT_OVERPEEK: {
      title: 'Unnecessary post-plant overpeek while even or up in numbers before losing the round',
      suggestion: 'After planting with numbers and >12s left, hold defensive crossfires instead of taking solo peeks.',
    },
    DIED_WITH_UNUSED_UTILITY: {
      title: 'Died well into the round with significant unused utility left in inventory',
      suggestion: 'Spend key utility to take space or stall pushes before committing to mid-round duels.',
    },
    TEAM_FLASH_COSTED_DEATH: {
      title: 'Teammate flash that blinded a live ally >=1.5s right before their death',
      suggestion: 'Call support flashes ahead of time and bounce pop-flashes behind your entry teammate.',
    },
    MAN_ADVANTAGE_THROWN: {
      title: 'Round lost after reaching a clear team man advantage',
      suggestion: 'Once up in numbers, stop taking isolated duels and close out rounds with crossfires.',
    },
    ANTI_ECO_UPSET_COLLAPSE: {
      title: 'Lost an anti-eco round despite a decisive equipment advantage',
      suggestion: 'Hold long angles in anti-ecos, use utility to slow rushes, and avoid gifting rifles solo.',
    },
    MULTI_DEATH_CLUSTER: {
      title: 'Rapid multi-player untraded death cluster in close same-level proximity',
      suggestion: 'Keep proper spacing on executes and holds to avoid multi-kills from a single spray or flash.',
    },
    STALLED_LATE_EXECUTE: {
      title: 'T-side execute stalled without a plant or site entry before 85s elapsed',
      suggestion: 'Set a clear execute deadline so the team avoids late forced hits with <30s remaining.',
    },
    KEY_OPENING_IMPACT: {
      title: 'Decisive opening kill on even or lower buy that swung and won the round',
      suggestion: 'Repeat this opening timing and angle discipline in comparable gun rounds.',
    },
    CLEAN_TRADE_EXECUTION: {
      title: 'Fast refrag within 3s that restored parity or man advantage for the team',
      suggestion: 'Keep maintaining tight trade spacing and instant refrag commitment.',
    },
    CLUTCH_CONVERSION: {
      title: 'Converted a clutch situation by isolating duels under pressure',
      suggestion: 'Great clock management and duel isolation under clutch pressure.',
    },
    HIGH_IMPACT_UTILITY_PLAY: {
      title: 'High-impact utility throw with confirmed direct impact',
      suggestion: 'Keep reusing this utility timing and lineup in matching setups.',
    },
    DISCIPLINED_TEAM_CONVERSION: {
      title: 'Disciplined team round conversion via post-plant, coordinated retake, or eco upset',
      suggestion: 'Maintain this coordinated team structure when closing key rounds.',
    },
  },
};

export function getMistakeCopyFallback(code, locale = 'en') {
  const lang = locale === 'fa' ? 'fa' : 'en';
  const map = MISTAKE_FALLBACK_COPY[lang];
  return map[code] || { title: String(code || 'Mistake'), suggestion: '' };
}

export function getMistakeContextualCopy(mistake, locale = 'en') {
  const lang = locale === 'fa' ? 'fa' : 'en';
  const isFa = lang === 'fa';
  const code = String(mistake?.code || '').trim().toUpperCase();
  const tags = Array.isArray(mistake?.round_context?.context_tags)
    ? mistake.round_context.context_tags.map((s) => String(s || '').trim().toLowerCase())
    : [];
  const base = getMistakeCopyFallback(code, lang);
  if (!tags.length) return { ...base, variantKey: null };

  if (code === 'UNTRADED_EARLY_DEATH') {
    if (tags.includes('tradeable_window_missed')) {
      if (tags.includes('wall_blocked_support')) {
        return {
          variantKey: 'wallBlockedSupport',
          title: isFa
            ? 'مرگ زودهنگام (دیوار مانع ترید هم‌تیمی)'
            : 'Early Death (Wall Blocked Trade)',
          suggestion: isFa
            ? 'هم‌تیمی روی رادار نزدیک بود اما دیوار یا زاویه خط دید ترید را بسته بود؛ چیدمان زاویهٔ پشتیبانی را مرور کنید.'
            : 'A teammate appeared nearby on radar, but a wall or angle blocked the trade sightline; review support spacing.',
        };
      }
      return {
        variantKey: 'tradeableWindowMissed',
        title: isFa
          ? 'مرگ زودهنگام (پنجرهٔ ترید از دست رفت)'
          : 'Early Death (Missed Trade Window)',
        suggestion: isFa
          ? 'هم‌تیمی در فاصلهٔ نزدیک بود اما ترید ثبت نشد؛ زاویهٔ دید، دیوارها یا زمان‌بندی پیک هم‌زمان را مرور کنید.'
          : 'A teammate was nearby but no refrag landed; review sightlines, walls, and peek timing together.',
      };
    }
    if (tags.includes('teammate_died_first')) {
      return {
        variantKey: 'teammateDiedFirst',
        title: isFa
          ? 'مرگ زودهنگام (پس از سقوط هم‌تیمی)'
          : 'Early Death (After Teammate Fell)',
        suggestion: isFa
          ? 'پس از از دست دادن هم‌تیمی، ریسک درگیری تنها را کم کنید و به دنبال ری‌پوزیشن یا انتظار برای پشتیبانی باشید.'
          : 'After losing a teammate early, reduce solo duel risk and reposition toward surviving support.',
      };
    }
    if (tags.includes('isolated_death')) {
      return {
        variantKey: 'isolatedDeath',
        title: isFa
          ? 'مرگ زودهنگام تنها و بدون ترید'
          : 'Isolated Early Death (No Trade)',
        suggestion: isFa
          ? 'آغاز راند را با فاصلهٔ ترید از هم‌تیمی بازی کنید تا در صورت پیک اولیه جبران شود.'
          : 'Play early-round peeks at trade distance with a teammate to avoid giving free openers.',
      };
    }
    if (tags.includes('late_trade_outside_window')) {
      return {
        variantKey: 'lateTradeOutsideWindow',
        title: isFa
          ? 'مرگ زودهنگام (ترید دیرتر از ۵ ثانیه)'
          : 'Early Death (Late Trade >5s)',
        suggestion: isFa
          ? 'حریف دیرتر حذف شد، اما پنجرهٔ ترید ۵ ثانیه‌ای از دست رفت؛ زمان‌بندی همراهی با هم‌تیمی را نزدیک‌تر کنید.'
          : 'The attacker fell later, but outside the 5s trade window; tighten spacing and peek timing with teammates.',
      };
    }
  }

  if (code === 'WASTED_UTILITY_CLUSTER') {
    const hasHeFlash = tags.includes('he_flash_cluster');
    const hasMidair = tags.includes('midair_molotov_cluster');
    const hasSmokeMoly = tags.includes('molotov_in_smoke_cluster');
    if (hasHeFlash && !hasSmokeMoly && !hasMidair) {
      return {
        variantKey: 'heFlashCluster',
        title: isFa
          ? 'الگوی کل بازی: هدررفت HE / فلش'
          : 'Match Pattern: Ineffective HE / Flash Cluster',
        suggestion: isFa
          ? 'چند نارنجک HE یا فلش در راندهای مختلف بی‌اثر بودند؛ زمان‌بندی و لاین‌آپ پرتاب‌ها را بر اساس موقعیت حریف مرور کنید.'
          : 'Multiple HE/flash throws across rounds had low impact; review throw timing and lineups against enemy positions.',
      };
    }
    if (hasMidair && !hasSmokeMoly && !hasHeFlash) {
      return {
        variantKey: 'midairMolotovCluster',
        title: isFa
          ? 'الگوی کل بازی: انفجار مولوتف در هوا'
          : 'Match Pattern: Mid-Air Molotov Cluster',
        suggestion: isFa
          ? 'چند مولوتف پیش از رسیدن به زمین منفجر شدند؛ فاصلهٔ هدف و زاویهٔ پرتاب را کوتاه‌تر کنید.'
          : 'Multiple molotovs detonated mid-air before hitting ground; adjust throw distance and bounce angles.',
      };
    }
    if (hasSmokeMoly && !hasHeFlash && !hasMidair) {
      return {
        variantKey: 'molotovInSmokeCluster',
        title: isFa
          ? 'الگوی کل بازی: مولوتف داخل اسموک فعال'
          : 'Match Pattern: Molotov Thrown Into Active Smoke',
        suggestion: isFa
          ? 'پیش از پرتاب مولوتف، وجود اسموک فعال در مقصد را چک کنید تا آتش خاموش نشود.'
          : 'Check for active smokes at the landing zone before throwing molotovs so they are not extinguished.',
      };
    }
  }

  return { ...base, variantKey: null };
}

function normalizeVerdictConfidenceValue(raw) {
  const c = String(raw ?? '').trim().toLowerCase();
  if (c === 'high' || c === 'medium' || c === 'low') return c;
  return null;
}

function normalizeVerdictPolarityValue(item) {
  const p = String(item?.polarity ?? '').trim().toLowerCase();
  if (p === 'good_play' || p === 'mistake') return p;
  return 'mistake';
}

function normalizeVerdictScopeValue(item) {
  const s = String(item?.scope ?? '').trim().toLowerCase();
  if (s === 'team' || s === 'player') return s;
  return 'player';
}

function normalizeVerdictItem(item, fallbackPolarity = null) {
  if (!item || typeof item !== 'object' || !item.code) return null;
  const polarity = fallbackPolarity || normalizeVerdictPolarityValue(item);
  const scope = normalizeVerdictScopeValue(item);
  const confidence = normalizeVerdictConfidenceValue(item.confidence);
  const levelRaw = String(item.level || item.evidence?.level || item.radar_position?.level || '').trim().toLowerCase();
  const level = levelRaw === 'upper' || levelRaw === 'lower' ? levelRaw : null;
  return {
    ...item,
    polarity,
    scope,
    ...(confidence ? { confidence } : {}),
    ...(level ? { level } : {}),
  };
}

export function extractMatchMistakesState(mistakesResult = null, focusPlayer = null, overviewDoc = null, deepDoc = null) {
  let rawList = null;
  let rawGoodPlays = [];
  let rawVerdicts = null;
  let status = 'unavailable';
  let summary = null;
  let scope = 'player';
  let limitation = null;
  let verdictEngineVersion = null;
  let isLegacyDemo = false;
  let recommendReupload = false;
  let reuploadReasonCode = null;
  let capabilities = null;

  if (mistakesResult && typeof mistakesResult === 'object') {
    status = String(mistakesResult.status || 'unavailable');
    scope = String(mistakesResult.scope || 'player');
    rawList = Array.isArray(mistakesResult.mistakes) ? mistakesResult.mistakes : [];
    rawGoodPlays = Array.isArray(mistakesResult.good_plays) ? mistakesResult.good_plays : [];
    rawVerdicts = Array.isArray(mistakesResult.verdicts) ? mistakesResult.verdicts : null;
    summary = mistakesResult.summary && typeof mistakesResult.summary === 'object' ? mistakesResult.summary : null;
    limitation = summary?.limitation || null;
    verdictEngineVersion = mistakesResult.verdict_engine_version || null;
    isLegacyDemo = Boolean(mistakesResult.is_legacy_demo);
    recommendReupload = Boolean(mistakesResult.recommend_reupload);
    reuploadReasonCode = mistakesResult.reupload_reason_code || null;
    capabilities = mistakesResult.capabilities && typeof mistakesResult.capabilities === 'object'
      ? {
          hasDeathSnapshots: typeof mistakesResult.capabilities.hasDeathSnapshots === 'boolean' ? mistakesResult.capabilities.hasDeathSnapshots : null,
          hasThrowSnapshots: typeof mistakesResult.capabilities.hasThrowSnapshots === 'boolean' ? mistakesResult.capabilities.hasThrowSnapshots : null,
          hasModelCV2: typeof mistakesResult.capabilities.hasModelCV2 === 'boolean' ? mistakesResult.capabilities.hasModelCV2 : null,
          hasV7Callouts: typeof mistakesResult.capabilities.hasV7Callouts === 'boolean' ? mistakesResult.capabilities.hasV7Callouts : null,
        }
      : null;
  } else if (Array.isArray(focusPlayer?.mistakes)) {
    status = 'available';
    scope = 'player';
    rawList = focusPlayer.mistakes;
  } else if (Array.isArray(overviewDoc?.mistakes)) {
    status = 'available';
    scope = 'match';
    rawList = overviewDoc.mistakes;
  } else if (Array.isArray(deepDoc?.mistakes)) {
    status = 'available';
    scope = 'match';
    rawList = deepDoc.mistakes;
  }

  if (status === 'unavailable' || rawList === null) {
    return {
      status: 'unavailable',
      scope,
      mistakes: [],
      good_plays: [],
      verdicts: [],
      hasExplicitConfidence: false,
      verdict_engine_version: verdictEngineVersion,
      is_legacy_demo: isLegacyDemo,
      recommend_reupload: recommendReupload,
      reupload_reason_code: reuploadReasonCode,
      capabilities,
      summary: {
        total: null,
        high: null,
        medium: null,
        low: null,
        individual_mistakes: null,
        team_mistakes: null,
        good_plays_total: null,
        by_confidence: { high: 0, medium: 0, low: 0, unknown: 0 },
        by_scope: { player: 0, team: 0 },
        by_polarity: { mistake: 0, good_play: 0 },
        by_code: {},
        limitation,
      },
      limitation,
    };
  }

  const mistakes = rawList.map((m) => normalizeVerdictItem(m, 'mistake')).filter(Boolean);
  const goodPlays = rawGoodPlays.map((g) => normalizeVerdictItem(g, 'good_play')).filter(Boolean);
  let verdicts = [];
  if (rawVerdicts && rawVerdicts.length) {
    verdicts = rawVerdicts.map((v) => normalizeVerdictItem(v)).filter(Boolean);
  } else {
    const seen = new Set();
    for (const item of [...mistakes, ...goodPlays]) {
      const key = String(item.verdict_id || item.mistake_id || item.id || '');
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      verdicts.push(item);
    }
    verdicts.sort((a, b) => {
      const ra = a.round_number != null ? Number(a.round_number) : 9999;
      const rb = b.round_number != null ? Number(b.round_number) : 9999;
      if (ra !== rb) return ra - rb;
      const ta = a.tick != null ? Number(a.tick) : 99999999;
      const tb = b.tick != null ? Number(b.tick) : 99999999;
      return ta - tb;
    });
  }

  let high = 0;
  let medium = 0;
  let low = 0;
  let individualMistakes = 0;
  let teamMistakes = 0;
  let goodPlaysTotal = 0;
  const byCode = {};
  const byConfidence = { high: 0, medium: 0, low: 0, unknown: 0 };
  const byScope = { player: 0, team: 0 };
  const byPolarity = { mistake: 0, good_play: 0 };
  let hasExplicitConfidence = false;

  for (const m of mistakes) {
    const sev = m.severity === 'high' || m.severity === 'low' ? m.severity : 'medium';
    if (sev === 'high') high += 1;
    else if (sev === 'low') low += 1;
    else medium += 1;
    byCode[m.code] = (byCode[m.code] || 0) + 1;
  }

  for (const v of verdicts) {
    if (v.confidence) {
      hasExplicitConfidence = true;
      byConfidence[v.confidence] += 1;
    } else {
      byConfidence.unknown += 1;
    }
    byScope[v.scope] = (byScope[v.scope] || 0) + 1;
    byPolarity[v.polarity] = (byPolarity[v.polarity] || 0) + 1;
    if (v.polarity === 'good_play') {
      goodPlaysTotal += 1;
    } else if (v.scope === 'team') {
      teamMistakes += 1;
    } else {
      individualMistakes += 1;
    }
  }

  return {
    status,
    scope,
    mistakes,
    good_plays: goodPlays,
    verdicts,
    hasExplicitConfidence,
    verdict_engine_version: verdictEngineVersion,
    is_legacy_demo: isLegacyDemo,
    recommend_reupload: recommendReupload,
    reupload_reason_code: reuploadReasonCode,
    capabilities,
    summary: {
      total: mistakes.length,
      high,
      medium,
      low,
      individual_mistakes: individualMistakes,
      team_mistakes: teamMistakes,
      good_plays_total: goodPlaysTotal,
      by_confidence: byConfidence,
      by_scope: byScope,
      by_polarity: byPolarity,
      by_code: byCode,
      limitation,
    },
    limitation,
  };
}

/**
 * Pure helper (v7.0 Action 5.1.2): builds the display model for the non-intrusive
 * legacy (v5/v6) re-upload suggestion banner shown on the Verdicts/Mistakes tab.
 */
export function buildLegacyReuploadBannerModel(mistakesState = null) {
  if (!mistakesState || typeof mistakesState !== 'object') return null;
  if (!mistakesState.is_legacy_demo && !mistakesState.recommend_reupload) return null;

  const caps = mistakesState.capabilities && typeof mistakesState.capabilities === 'object'
    ? mistakesState.capabilities
    : null;
  const missingSignals = [];
  if (caps) {
    if (caps.hasDeathSnapshots === false) missingSignals.push('death_snapshots');
    if (caps.hasThrowSnapshots === false) missingSignals.push('throw_snapshots');
    if (caps.hasModelCV2 === false) missingSignals.push('model_c_v2');
  }
  if (!missingSignals.length) {
    missingSignals.push('death_snapshots', 'throw_snapshots', 'model_c_v2');
  }

  return {
    reasonCode: mistakesState.reupload_reason_code || 'legacy_v5_v6_partial_signals',
    recomputedSignals: ['trades', 'man_advantage', 'eco', 'cluster_collapse', 'clutch'],
    missingSignals,
    showUploadCta: Boolean(mistakesState.recommend_reupload || mistakesState.is_legacy_demo),
    uploadHref: '/upload',
  };
}

export function getMistakeStableId(mistake, idx = 0) {
  if (!mistake || typeof mistake !== 'object') return `m_${idx}`;
  return String(mistake.verdict_id || mistake.mistake_id || mistake.id || `${mistake.code}_${mistake.round_number ?? 'm'}_${idx}`);
}

export function filterMistakesBySeverity(mistakes = [], severity = 'all') {
  const list = Array.isArray(mistakes) ? mistakes : [];
  const sev = MISTAKE_SEVERITIES.includes(String(severity)) ? String(severity) : 'all';
  if (sev === 'all') return list;
  return list.filter((m) => (m?.severity === 'high' || m?.severity === 'low' ? m.severity : 'medium') === sev);
}

function normalizeSteamIdCore(raw) {
  return String(raw || '').replace(/^steam:/i, '').trim();
}

/**
 * Resolves a verdict's effective scope from the signed-in viewer's perspective.
 * If a `scope: 'player'` verdict was actually executed by a teammate (different Steam ID
 * from `viewerPlayerId`), treat it as `effectiveScope: 'team'` with `isTeammateAction: true`
 * so the UI badge, scope filter, and AI coach prompt never misattribute it to the viewer.
 */
export function resolveVerdictViewerScope(verdict, viewerPlayerId = null) {
  const rawScope = normalizeVerdictScopeValue(verdict);
  const actorId = verdict?.player_id ? String(verdict.player_id).trim() : null;
  const actorName = verdict?.player_name ? String(verdict.player_name).trim() : null;
  if (rawScope === 'team') {
    return {
      rawScope: 'team',
      effectiveScope: 'team',
      isTeammateAction: false,
      isViewerActor: false,
      actorId,
      actorName,
    };
  }
  const viewerCore = normalizeSteamIdCore(viewerPlayerId);
  const actorCore = normalizeSteamIdCore(actorId);
  if (viewerCore && actorCore && viewerCore !== actorCore) {
    return {
      rawScope: 'player',
      effectiveScope: 'team',
      isTeammateAction: true,
      isViewerActor: false,
      actorId,
      actorName,
    };
  }
  return {
    rawScope: 'player',
    effectiveScope: 'player',
    isTeammateAction: false,
    isViewerActor: Boolean(!viewerCore || !actorCore || viewerCore === actorCore),
    actorId,
    actorName,
  };
}

export function filterVerdicts(
  verdicts = [],
  {
    polarity = 'all',
    scope = 'all',
    severity = 'all',
    includeUncertain = false,
    hasExplicitConfidence = false,
    viewerPlayerId = null,
  } = {}
) {
  const list = Array.isArray(verdicts) ? verdicts : [];
  const pol = VERDICT_POLARITIES.includes(String(polarity)) ? String(polarity) : 'all';
  const sc = VERDICT_SCOPES.includes(String(scope)) ? String(scope) : 'all';
  const sev = MISTAKE_SEVERITIES.includes(String(severity)) ? String(severity) : 'all';

  return list.filter((v) => {
    if (!v || typeof v !== 'object') return false;
    const vPol = normalizeVerdictPolarityValue(v);
    const vScope = viewerPlayerId
      ? resolveVerdictViewerScope(v, viewerPlayerId).effectiveScope
      : normalizeVerdictScopeValue(v);
    const vConf = normalizeVerdictConfidenceValue(v.confidence);
    if (hasExplicitConfidence && !includeUncertain && vConf !== 'high') return false;
    if (pol !== 'all' && vPol !== pol) return false;
    if (sc !== 'all' && vScope !== sc) return false;
    if (sev !== 'all' && vPol === 'mistake') {
      const vSev = v.severity === 'high' || v.severity === 'low' ? v.severity : 'medium';
      if (vSev !== sev) return false;
    } else if (sev !== 'all' && vPol === 'good_play') {
      return false;
    }
    return true;
  });
}

export function buildMistakeTodoEntry(mistake, match = null, locale = 'en', translated = null) {
  if (!mistake || typeof mistake !== 'object') return null;
  const isFa = locale === 'fa';
  const mapLabel = formatMapLabel(match?.mapName || '');
  const fallback = getMistakeCopyFallback(mistake.code, locale);
  const title = (
    translated?.title ||
    (isFa ? mistake.summary_fa : mistake.summary_en) ||
    fallback.title ||
    mistake.code
  ).trim();
  const suggestion = (
    translated?.suggestion ||
    (isFa ? mistake.drill_hint_fa : mistake.drill_hint_en) ||
    fallback.suggestion ||
    ''
  ).trim();
  const where = mistake.area_callout ? `${mistake.area_callout}` : '';
  const when = mistake.round_number != null
    ? (isFa ? `راند ${fmtDigits(mistake.round_number)}` : `R${mistake.round_number}`)
    : '';
  const metaParts = [mapLabel, where, when].filter(Boolean);
  const text = metaParts.length
    ? `${title} (${metaParts.join(' · ')})`
    : title;
  const descParts = [];
  if (suggestion) descParts.push(suggestion);
  if (mistake.detail) descParts.push(String(mistake.detail).trim());
  return {
    text: text.slice(0, 300),
    description: descParts.join(' ').slice(0, 500),
  };
}

export function buildMistakeCoachPrompt(mistake, match = null, locale = 'en', translated = null) {
  if (!mistake || typeof mistake !== 'object') return '';
  const isFa = locale === 'fa';
  const isGood = String(mistake.polarity || '').toLowerCase() === 'good_play';
  const viewerPlayerId = translated?.viewerPlayerId || match?.steamId || null;
  const viewerPlayerName = String(translated?.viewerPlayerName || match?.steamPlayerName || '').trim();
  const viewerScope = resolveVerdictViewerScope(mistake, viewerPlayerId);
  const isTeam = viewerScope.effectiveScope === 'team';
  const isTeammateAction = viewerScope.isTeammateAction;
  const actorName = viewerScope.actorName || '';
  const mapLabel = formatMapLabel(match?.mapName || '');
  const scoreStr = match ? `${match.team1Score ?? 0}:${match.team2Score ?? 0}` : '';
  const fallback = getMistakeCopyFallback(mistake.code, locale);
  const title = (
    translated?.title ||
    (isFa ? mistake.summary_fa : mistake.summary_en) ||
    fallback.title ||
    mistake.code
  ).trim();
  const callout = mistake.area_callout || (isFa ? 'نامشخص' : 'Unknown');
  const roundPart = mistake.round_number != null
    ? (isFa ? `راند ${mistake.round_number}` : `Round ${mistake.round_number}`)
    : (isFa ? 'الگوی کل بازی' : 'match-level pattern');
  const sevLabel = isFa
    ? (mistake.severity === 'high' ? 'زیاد' : mistake.severity === 'low' ? 'کم' : 'متوسط')
    : String(mistake.severity || 'medium');
  const scopeLabel = isTeammateAction
    ? (isFa
      ? `تیمی (اجراشده توسط هم‌تیمی${actorName ? `: ${actorName}` : ''})`
      : `team (executed by teammate${actorName ? `: ${actorName}` : ''})`)
    : (isFa ? (isTeam ? 'تیمی' : 'فردی') : (isTeam ? 'team' : 'individual'));
  const perspectiveLine = isTeammateAction
    ? (isFa
      ? `- زاویهٔ دید بازیکن: ${viewerPlayerName || 'شما'} · توجه: ${actorName || 'این بازیکن'} هم‌تیمی است (نه حریف و نه خود شما).`
      : `- Viewer perspective: ${viewerPlayerName || 'you'} · Note: ${actorName || 'this player'} is your teammate (not an opponent and not you).`)
    : (!isTeam && viewerPlayerName
      ? (isFa
        ? `- بازیکن مورد تحلیل: ${viewerPlayerName}`
        : `- Focus player: ${viewerPlayerName}`)
      : '');
  const detail = mistake.detail ? String(mistake.detail).trim() : '';

  if (isGood) {
    if (isFa) {
      return [
        `این پلی تأثیرگذار کلیدی در مپ ${mapLabel}${scoreStr ? ` (نتیجه ${scoreStr})` : ''} را تحلیل کن:`,
        `- نوع صحنه: ${title} (${mistake.code}) · محدوده: ${scopeLabel}`,
        perspectiveLine,
        `- زمان/مکان: ${roundPart} · ${callout}`,
        detail ? `- جزئیات دمو: ${detail}` : '',
        isTeam
          ? 'توضیح بده چه تصمیم و هماهنگی تیمی باعث موفقیت این صحنه شد، چطور آن را در بازی‌های بعدی تکرار کنیم و چیدمان اصلاحی/تکرار آن را روی تخته تاکتیک رسم کن.'
          : 'توضیح بده چه تصمیمی باعث موفقیت این صحنه شد، چطور آن را در بازی‌های بعدی تکرار کنم و چیدمان آن را روی تخته تاکتیک رسم کن.',
      ]
        .filter(Boolean)
        .join('\n');
    }
    return [
      `Analyze this key impact play on ${mapLabel}${scoreStr ? ` (${scoreStr})` : ''}:`,
      `- Play: ${title} (${mistake.code}) · scope: ${scopeLabel}`,
      perspectiveLine,
      `- Context: ${roundPart} · ${callout}`,
      detail ? `- Demo detail: ${detail}` : '',
      isTeam
        ? 'Explain what team decision and coordination made this play succeed, how we can repeat it consistently, and draw the repeatable setup on the Strat Board.'
        : 'Explain what made this play succeed, how I can repeat it consistently, and draw the repeatable setup on the Strat Board.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const mateCallout = typeof mistake.evidence?.teammate_callout === 'string' && mistake.evidence.teammate_callout.trim()
    ? mistake.evidence.teammate_callout.trim()
    : null;
  const matePathM = Number.isFinite(Number(mistake.evidence?.teammate_nearest_path_m))
    ? Number(mistake.evidence.teammate_nearest_path_m)
    : null;
  const mateTravelSec = Number.isFinite(Number(mistake.evidence?.teammate_trade_travel_sec))
    ? Number(mistake.evidence.teammate_trade_travel_sec)
    : null;
  const mateSpaceNote = (mistake.code === 'MISSED_TRADE_OPPORTUNITY' || (mistake.code === 'UNTRADED_ISOLATED_DEATH' && matePathM !== null))
    ? (matePathM !== null
      ? (isFa
        ? `- نکتهٔ فضایی: مسیر پیاده‌روی واقعی روی نقشه حدود ${matePathM} متر${mateTravelSec !== null ? ` (~${mateTravelSec} ثانیه دویدن)` : ''} است${mateCallout ? ` · مکان هم‌تیمی نزدیک: ${mateCallout}` : ''}.`
        : `- Spatial note: actual walkable nav path is ~${matePathM}m${mateTravelSec !== null ? ` (~${mateTravelSec}s run)` : ''}${mateCallout ? ` · nearest teammate zone: ${mateCallout}` : ''}.`)
      : (isFa
        ? `- نکتهٔ فضایی: فاصلهٔ ثبت‌شده خط مستقیم روی همان طبقه است (نه مسیر پیاده‌روی واقعی)${mateCallout ? ` · مکان هم‌تیمی نزدیک: ${mateCallout}` : ''}. اگر هم‌تیمی در زون متفاوتی بوده یا دیوار مانع دید بوده، این را صراحتاً لحاظ کن.`
        : `- Spatial note: distance is straight-line on the same level (not walkable pathing)${mateCallout ? ` · nearest teammate zone: ${mateCallout}` : ''}. Factor in walls or separate rooms if the teammate was in a different zone.`))
    : '';

  if (isFa) {
    return [
      `این اشتباه راندی در مپ ${mapLabel}${scoreStr ? ` (نتیجه ${scoreStr})` : ''} را تحلیل کن:`,
      `- نوع اشتباه: ${title} (${mistake.code}) · محدوده: ${scopeLabel}`,
      perspectiveLine,
      `- زمان/مکان: ${roundPart} · ${callout} · شدت: ${sevLabel}`,
      detail ? `- جزئیات دمو: ${detail}` : '',
      mateSpaceNote,
      'بگو دلیل اصلی این خطا چیست، یک تمرین عملی دقیق برای تکرار نشدن آن بده و نقشهٔ اصلاحی (مسیر حرکت، زاویه یا یوتیلیتی) را روی تخته تاکتیک رسم کن.',
    ]
      .filter(Boolean)
      .join('\n');
  }
  return [
    `Analyze this round mistake on ${mapLabel}${scoreStr ? ` (${scoreStr})` : ''}:`,
    `- Mistake: ${title} (${mistake.code}) · scope: ${scopeLabel}`,
    perspectiveLine,
    `- Context: ${roundPart} · ${callout} · severity: ${sevLabel}`,
    detail ? `- Demo detail: ${detail}` : '',
    mateSpaceNote,
    'Explain why this happened, give one concrete drill to stop repeating it, and draw the corrective fix (move path, angle, or utility) on the Strat Board.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function resolveTurningPointReplayJump(deepDoc, roundNum, tpObj = null, roundObj = null, leadInSec = 4) {
  const rn = Number(roundNum);
  const safeLeadSec = Number.isFinite(Number(leadInSec)) && Number(leadInSec) > 0 ? Number(leadInSec) : 0;
  const tickRate = Number(deepDoc?.coordinate_system?.tick_rate) > 0
    ? Number(deepDoc.coordinate_system.tick_rate)
    : 64;
  if (!Number.isFinite(rn) || rn < 1) {
    return {
      available: false,
      hasReplayFrames: false,
      roundNumber: null,
      startTick: null,
      endTick: null,
      targetTick: null,
      anchorTick: null,
      leadInSec: safeLeadSec,
      tickRate,
      anchorSource: 'none',
    };
  }
  const rounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
  const rawRound = rounds.find((r) => Number(r?.round_number) === rn) || null;
  if (!rawRound) {
    return {
      available: false,
      hasReplayFrames: false,
      roundNumber: rn,
      startTick: null,
      endTick: null,
      targetTick: null,
      anchorTick: null,
      leadInSec: safeLeadSec,
      tickRate,
      anchorSource: 'missing_round',
    };
  }

  const snaps = Array.isArray(rawRound.snapshots_by_player) ? rawRound.snapshots_by_player : [];
  const hasReplayFrames = snaps.some((ps) => Array.isArray(ps?.rows) && ps.rows.length > 0);
  let startTick = Number.isFinite(Number(rawRound.boundaries?.live_start_tick))
    ? Number(rawRound.boundaries.live_start_tick)
    : Infinity;
  let endTick = Number.isFinite(Number(rawRound.boundaries?.official_end_tick ?? rawRound.boundaries?.end_tick))
    ? Number(rawRound.boundaries.official_end_tick ?? rawRound.boundaries.end_tick)
    : -Infinity;

  for (let i = 0; i < snaps.length; i += 1) {
    const rows = Array.isArray(snaps[i]?.rows) ? snaps[i].rows : [];
    if (!rows.length) continue;
    const firstT = Number(rows[0]?.[0]);
    const lastT = Number(rows[rows.length - 1]?.[0]);
    if (Number.isFinite(firstT) && firstT < startTick) startTick = firstT;
    if (Number.isFinite(lastT) && lastT > endTick) endTick = lastT;
  }
  if (!Number.isFinite(startTick)) startTick = 0;
  if (!Number.isFinite(endTick) || endTick < startTick) endTick = startTick;

  const events = Array.isArray(rawRound.events) ? rawRound.events : [];
  const inBounds = (tk) => Number.isFinite(tk) && tk >= startTick && tk <= endTick;
  const reasonText = String(tpObj?.reason || roundObj?.turning_point_reason || '').toLowerCase();
  const mentionsBomb = /plant|bomb|defus|retake|post_plant|explode/.test(reasonText);

  let anchorTick = startTick;
  let anchorSource = 'round_start';

  const explicitTickRaw = tpObj?.tick ?? tpObj?.event_tick ?? roundObj?.turning_point_tick ?? rawRound?.tactical_summary?.turning_point_tick;
  const explicitTick = explicitTickRaw != null && explicitTickRaw !== '' ? Number(explicitTickRaw) : NaN;
  if (inBounds(explicitTick)) {
    anchorTick = explicitTick;
    anchorSource = 'explicit';
  } else {
    const bombEvents = events
      .filter((ev) => String(ev?.type || '').toLowerCase() === 'bomb' && inBounds(Number(ev?.tick)))
      .sort((a, b) => Number(a.tick) - Number(b.tick));
    const preferredBomb = bombEvents.find((ev) => {
      const act = String(ev?.action || ev?.event || '').toLowerCase();
      return act === 'planted' || act === 'bomb_planted' || act === 'defused' || act === 'bomb_defused' || act === 'exploded' || act === 'bomb_exploded';
    }) || null;
    const firstKill = events
      .filter((ev) => String(ev?.type || '').toLowerCase() === 'kill' && inBounds(Number(ev?.tick)))
      .sort((a, b) => Number(a.tick) - Number(b.tick))[0] || null;

    if (mentionsBomb && preferredBomb) {
      anchorTick = Number(preferredBomb.tick);
      anchorSource = 'bomb';
    } else if (firstKill) {
      anchorTick = Number(firstKill.tick);
      anchorSource = 'first_kill';
    } else if (preferredBomb) {
      anchorTick = Number(preferredBomb.tick);
      anchorSource = 'bomb';
    }
  }

  const leadTicks = safeLeadSec * tickRate;
  const targetTick = anchorSource === 'round_start'
    ? startTick
    : Math.max(startTick, Math.min(endTick, Math.round(anchorTick - leadTicks)));

  return {
    available: hasReplayFrames,
    hasReplayFrames,
    roundNumber: rn,
    startTick,
    endTick,
    targetTick,
    anchorTick,
    leadInSec: safeLeadSec,
    tickRate,
    anchorSource,
  };
}

function getMapOrObjEntry(container, key) {
  if (!container || !key) return null;
  if (container instanceof Map) return container.get(key) || null;
  return typeof container === 'object' ? container[key] || null : null;
}

function normalizeEventPlayerId(raw) {
  const s = String(raw || '').replace(/^steam:/i, '').trim();
  return SCOREBOARD_STEAM_ID64_RE.test(s) ? s : '';
}

function extractRoundTradeAndFlashStats(deepDoc, selfSteamId, teammateSteamIds, tradeWindowSec = 5) {
  const rounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : null;
  if (!rounds || !rounds.length || !selfSteamId || !teammateSteamIds.size) {
    return null;
  }
  const tickRate = Number(deepDoc?.coordinate_system?.tick_rate) > 0
    ? Number(deepDoc.coordinate_system.tick_rate)
    : 64;
  const maxTradeTicks = Math.max(1, Math.round(Number(tradeWindowSec || 5) * tickRate));

  let yourDeaths = 0;
  const tradesForYouByMate = new Map();
  const tradesByYouByMate = new Map();
  const flashesAgainstYouByMate = new Map();
  const flashDurByMate = new Map();

  for (const mateId of teammateSteamIds) {
    tradesForYouByMate.set(mateId, 0);
    tradesByYouByMate.set(mateId, 0);
    flashesAgainstYouByMate.set(mateId, 0);
    flashDurByMate.set(mateId, 0);
  }

  for (const round of rounds) {
    if (isKnifeRoundEntry(round)) continue;
    const events = Array.isArray(round?.events) ? round.events : [];
    if (!events.length) continue;

    const killEvents = events
      .filter((ev) => {
        if (String(ev?.type || '').toLowerCase() !== 'kill') return false;
        const data = ev?.data && typeof ev.data === 'object' ? ev.data : ev;
        if (ev?.teamkill === true || data?.teamkill === true) return false;
        if (ev?.credits_player_kill_stat === false || data?.credits_player_kill_stat === false) return false;
        const att = normalizeEventPlayerId(ev?.attacker_id ?? ev?.actor_id);
        const vic = normalizeEventPlayerId(ev?.victim_id ?? ev?.target_ids?.[0]);
        if (!att || !vic || att === vic) return false;
        const aSide = String(ev?.attacker_side ?? data?.attacker_side ?? ev?.side ?? '').trim().toUpperCase();
        const vSide = String(ev?.victim_side ?? data?.victim_side ?? '').trim().toUpperCase();
        if ((aSide === 'CT' || aSide === 'T') && aSide === vSide) return false;
        return true;
      })
      .slice()
      .sort((a, b) => Number(a?.tick || 0) - Number(b?.tick || 0));

    const tradedDeathIndices = new Set();
    for (let i = 0; i < killEvents.length; i += 1) {
      const k = killEvents[i];
      const victimId = normalizeEventPlayerId(k?.victim_id ?? k?.target_ids?.[0]);
      const killerId = normalizeEventPlayerId(k?.attacker_id ?? k?.actor_id);
      const deathTick = Number(k?.tick);
      if (!victimId || !killerId || victimId === killerId || !Number.isFinite(deathTick)) continue;

      if (victimId === selfSteamId) {
        yourDeaths += 1;
        // Look for a teammate killing your killer within the trade window
        for (let j = i + 1; j < killEvents.length; j += 1) {
          const next = killEvents[j];
          const nextTick = Number(next?.tick);
          if (!Number.isFinite(nextTick) || nextTick - deathTick > maxTradeTicks) break;
          if (nextTick < deathTick) continue;
          const nextAtt = normalizeEventPlayerId(next?.attacker_id ?? next?.actor_id);
          const nextVic = normalizeEventPlayerId(next?.victim_id ?? next?.target_ids?.[0]);
          if (nextVic === killerId && teammateSteamIds.has(nextAtt) && nextAtt !== victimId && !tradedDeathIndices.has(i)) {
            tradedDeathIndices.add(i);
            tradesForYouByMate.set(nextAtt, (tradesForYouByMate.get(nextAtt) || 0) + 1);
            break;
          }
        }
      } else if (teammateSteamIds.has(victimId)) {
        // Look for YOU killing your teammate's killer within the trade window
        for (let j = i + 1; j < killEvents.length; j += 1) {
          const next = killEvents[j];
          const nextTick = Number(next?.tick);
          if (!Number.isFinite(nextTick) || nextTick - deathTick > maxTradeTicks) break;
          if (nextTick < deathTick) continue;
          const nextAtt = normalizeEventPlayerId(next?.attacker_id ?? next?.actor_id);
          const nextVic = normalizeEventPlayerId(next?.victim_id ?? next?.target_ids?.[0]);
          if (nextVic === killerId && nextAtt === selfSteamId && nextAtt !== victimId && !tradedDeathIndices.has(i)) {
            tradedDeathIndices.add(i);
            tradesByYouByMate.set(victimId, (tradesByYouByMate.get(victimId) || 0) + 1);
            break;
          }
        }
      }
    }

    for (const ev of events) {
      if (String(ev?.type || '').toLowerCase() !== 'blind') continue;
      const attackerId = normalizeEventPlayerId(ev?.attacker_id);
      const victimId = normalizeEventPlayerId(ev?.victim_id);
      if (victimId !== selfSteamId || !teammateSteamIds.has(attackerId)) continue;
      const durRaw = Number(ev?.duration_seconds ?? ev?.blind_duration ?? NaN);
      const dur = Number.isFinite(durRaw) && durRaw >= 0 ? durRaw : 0;
      flashesAgainstYouByMate.set(attackerId, (flashesAgainstYouByMate.get(attackerId) || 0) + 1);
      flashDurByMate.set(attackerId, (flashDurByMate.get(attackerId) || 0) + dur);
    }
  }

  return {
    yourDeaths,
    tradesForYouByMate,
    tradesByYouByMate,
    flashesAgainstYouByMate,
    flashDurByMate,
  };
}

/**
 * Pure client-side aggregator for the personal Frequent Teammates & Synergy Matrix.
 * Strictly isolated from 5v5 club data and strictly null-safe for missing deep.json events.
 */
export function computeFrequentTeammatesMatrix(
  matches = [],
  {
    overviewsByMatchId = {},
    deepsByMatchId = {},
    focusPlayer = null,
    minGames = 2,
    tradeWindowSec = 5,
  } = {}
) {
  const safeMinGames = Math.max(1, Math.floor(Number(minGames) || 2));
  const list = Array.isArray(matches) ? matches : [];
  const totalMatches = list.length;

  const focusSteamRaw = String(focusPlayer?.steamId || focusPlayer?.steamId64 || '')
    .replace(/^steam:/i, '')
    .trim();
  const focusSteamId = SCOREBOARD_STEAM_ID64_RE.test(focusSteamRaw) ? focusSteamRaw : '';
  const focusNameLower = String(focusPlayer?.name || focusPlayer?.displayName || '').trim().toLowerCase();

  const matchRecords = [];
  const buckets = new Map();
  let scannedMatches = 0;
  let deepMatches = 0;
  let overallWins = 0;
  let overallDecided = 0;

  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const mid = String(m.id || '').trim();
    const overview = mid ? getMapOrObjEntry(overviewsByMatchId, mid) : null;
    if (!overview || !Array.isArray(overview.players) || !overview.players.length) continue;

    const focus = findDemoFocusPlayer(overview, m, focusPlayer);
    if (!focus) continue;
    const focusRowSteam = extractPlayerSteamId64(focus) || focusSteamId;
    const rows = computeScoreboardRows(overview.players, focus, 0);
    const selfRow = rows.find((r) => r.relation === 'self') || null;
    if (!selfRow) continue;

    scannedMatches += 1;
    const res = String(m.result || '').toUpperCase();
    const isWin = res === 'W';
    const isLoss = res === 'L';
    const isTie = !isWin && !isLoss && res !== '';
    if (isWin) overallWins += 1;
    if (isWin || isLoss || isTie) overallDecided += 1;

    const dateStr = String(m.date || m.createdAt || '');
    const dateMs = dateStr ? new Date(dateStr).getTime() || 0 : 0;

    const teammateRows = [];
    const seenKeysInMatch = new Set();
    const teammateSteamIds = new Set();

    for (const row of rows) {
      if (row.relation !== 'teammate') continue;
      // Extra self-exclusion guard (SteamID64 + display name)
      if (row.isFocus) continue;
      if (focusRowSteam && row.steamId64 && row.steamId64 === focusRowSteam) continue;
      if (focusSteamId && row.steamId64 && row.steamId64 === focusSteamId) continue;
      const nameLower = String(row.name || '').trim().toLowerCase();
      if (!row.steamId64 && focusNameLower && nameLower === focusNameLower) continue;

      const key = row.steamId64 || `name:${nameLower}`;
      if (!key || key === 'name:' || seenKeysInMatch.has(key)) continue;
      seenKeysInMatch.add(key);
      if (row.steamId64) teammateSteamIds.add(row.steamId64);
      teammateRows.push({ key, row });
    }

    const deepDoc = mid ? getMapOrObjEntry(deepsByMatchId, mid) : null;
    const deepStats = deepDoc
      ? extractRoundTradeAndFlashStats(deepDoc, focusRowSteam, teammateSteamIds, tradeWindowSec)
      : null;
    if (deepStats) deepMatches += 1;

    const recordKeySet = new Set(teammateRows.map((x) => x.key));
    matchRecords.push({
      id: mid,
      isWin,
      isLoss,
      isTie,
      hasResult: isWin || isLoss || isTie,
      teammateKeys: recordKeySet,
    });

    for (const { key, row } of teammateRows) {
      let b = buckets.get(key);
      if (!b) {
        b = {
          key,
          steamId64: row.steamId64 || '',
          name: row.name || 'Player',
          games: 0,
          wins: 0,
          losses: 0,
          ties: 0,
          decided: 0,
          mateKills: 0,
          mateDeaths: 0,
          mateAdrSum: 0,
          mateAdrCount: 0,
          yourKills: 0,
          yourDeaths: 0,
          yourAdrSum: 0,
          yourAdrCount: 0,
          deepGames: 0,
          tradesForYou: 0,
          tradesByYou: 0,
          yourDeathsInDeep: 0,
          flashesAgainstYou: 0,
          flashDurSec: 0,
          lastDateMs: -1,
          lastDateStr: '',
          matchIds: [],
        };
        buckets.set(key, b);
      }
      b.games += 1;
      if (mid) b.matchIds.push(mid);
      if (dateMs >= b.lastDateMs) {
        b.lastDateMs = dateMs;
        b.lastDateStr = dateStr;
        if (row.name) b.name = row.name;
      }
      if (isWin) b.wins += 1;
      else if (isLoss) b.losses += 1;
      else if (isTie) b.ties += 1;
      if (isWin || isLoss || isTie) b.decided += 1;

      b.mateKills += Number(row.kills || 0);
      b.mateDeaths += Number(row.deaths || 0);
      if (Number(row.adr) > 0) {
        b.mateAdrSum += Number(row.adr);
        b.mateAdrCount += 1;
      }

      b.yourKills += Number(selfRow.kills || 0);
      b.yourDeaths += Number(selfRow.deaths || 0);
      if (Number(selfRow.adr) > 0) {
        b.yourAdrSum += Number(selfRow.adr);
        b.yourAdrCount += 1;
      }

      if (deepStats && row.steamId64 && teammateSteamIds.has(row.steamId64)) {
        b.deepGames += 1;
        b.yourDeathsInDeep += deepStats.yourDeaths;
        b.tradesForYou += deepStats.tradesForYouByMate.get(row.steamId64) || 0;
        b.tradesByYou += deepStats.tradesByYouByMate.get(row.steamId64) || 0;
        b.flashesAgainstYou += deepStats.flashesAgainstYouByMate.get(row.steamId64) || 0;
        b.flashDurSec += deepStats.flashDurByMate.get(row.steamId64) || 0;
      }
    }
  }

  const overallWinRatePct =
    overallDecided > 0 ? Math.round((overallWins / overallDecided) * 1000) / 10 : null;

  const teammates = [];
  for (const b of buckets.values()) {
    if (b.games < safeMinGames) continue;

    const winRateTogether =
      b.decided > 0 ? Math.round((b.wins / b.decided) * 1000) / 10 : null;

    let withoutWins = 0;
    let withoutDecided = 0;
    for (const rec of matchRecords) {
      if (rec.teammateKeys.has(b.key) || !rec.hasResult) continue;
      withoutDecided += 1;
      if (rec.isWin) withoutWins += 1;
    }
    const winRateWithout =
      withoutDecided > 0 ? Math.round((withoutWins / withoutDecided) * 1000) / 10 : null;

    const soloDelta =
      winRateTogether !== null && winRateWithout !== null
        ? Math.round((winRateTogether - winRateWithout) * 10) / 10
        : null;
    const overallDelta =
      winRateTogether !== null && overallWinRatePct !== null
        ? Math.round((winRateTogether - overallWinRatePct) * 10) / 10
        : null;

    const avgAdrTogether =
      b.mateAdrCount > 0 ? Math.round((b.mateAdrSum / b.mateAdrCount) * 10) / 10 : null;
    const avgKdTogether =
      b.mateDeaths > 0
        ? Math.round((b.mateKills / b.mateDeaths) * 100) / 100
        : b.mateKills > 0
          ? b.mateKills
          : null;
    const yourAvgAdrTogether =
      b.yourAdrCount > 0 ? Math.round((b.yourAdrSum / b.yourAdrCount) * 10) / 10 : null;
    const yourAvgKdTogether =
      b.yourDeaths > 0
        ? Math.round((b.yourKills / b.yourDeaths) * 100) / 100
        : b.yourKills > 0
          ? b.yourKills
          : null;

    const hasDeep = b.deepGames > 0;
    const tradeRateForYou =
      hasDeep && b.yourDeathsInDeep > 0
        ? Math.round((b.tradesForYou / b.yourDeathsInDeep) * 1000) / 10
        : null;

    teammates.push({
      key: b.key,
      steamId64: b.steamId64,
      name: b.name,
      games_together: b.games,
      wins_together: b.wins,
      losses_together: b.losses,
      ties_together: b.ties,
      win_rate_together_pct: winRateTogether,
      win_rate_without_pct: winRateWithout,
      solo_win_rate_delta: soloDelta,
      overall_win_rate_delta: overallDelta,
      avg_adr_together: avgAdrTogether,
      avg_kd_together: avgKdTogether,
      your_avg_adr_together: yourAvgAdrTogether,
      your_avg_kd_together: yourAvgKdTogether,
      deep_games_together: b.deepGames,
      trades_for_you: hasDeep ? b.tradesForYou : null,
      trades_by_you: hasDeep ? b.tradesByYou : null,
      your_deaths_in_deep: hasDeep ? b.yourDeathsInDeep : null,
      trade_rate_for_you_pct: tradeRateForYou,
      teammate_flashes_against_you: hasDeep ? b.flashesAgainstYou : null,
      teammate_flash_duration_sec: hasDeep ? Math.round(b.flashDurSec * 100) / 100 : null,
      last_played_at: b.lastDateStr,
      match_ids: b.matchIds,
    });
  }

  teammates.sort((a, b) => {
    if (b.games_together !== a.games_together) return b.games_together - a.games_together;
    const wrA = a.win_rate_together_pct ?? -1;
    const wrB = b.win_rate_together_pct ?? -1;
    if (wrB !== wrA) return wrB - wrA;
    const adrA = a.avg_adr_together ?? -1;
    const adrB = b.avg_adr_together ?? -1;
    if (adrB !== adrA) return adrB - adrA;
    return String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' });
  });

  return {
    minGames: safeMinGames,
    totalMatches,
    scannedMatches,
    deepMatches,
    overallWinRatePct,
    teammates,
  };
}

let RAM_TEAMMATES_CHAT_SNAPSHOT = null;

export function sortFrequentTeammates(teammates = [], sortKey = 'games') {
  const list = Array.isArray(teammates) ? teammates.slice() : [];
  const key = String(sortKey || 'games');
  const numDesc = (a, b) => {
    const av = a === null || a === undefined || !Number.isFinite(Number(a)) ? -Infinity : Number(a);
    const bv = b === null || b === undefined || !Number.isFinite(Number(b)) ? -Infinity : Number(b);
    return bv - av;
  };
  return list.sort((a, b) => {
    if (key === 'winrate') {
      const d = numDesc(a?.win_rate_together_pct, b?.win_rate_together_pct);
      if (d !== 0) return d;
    } else if (key === 'delta') {
      const d = numDesc(a?.solo_win_rate_delta, b?.solo_win_rate_delta);
      if (d !== 0) return d;
    } else if (key === 'adr') {
      const d = numDesc(a?.avg_adr_together, b?.avg_adr_together);
      if (d !== 0) return d;
    } else if (key === 'trades') {
      const d = numDesc(a?.trade_rate_for_you_pct, b?.trade_rate_for_you_pct);
      if (d !== 0) return d;
    } else {
      const g = Number(b?.games_together || 0) - Number(a?.games_together || 0);
      if (g !== 0) return g;
    }
    const g2 = Number(b?.games_together || 0) - Number(a?.games_together || 0);
    if (g2 !== 0) return g2;
    const wr2 = numDesc(a?.win_rate_together_pct, b?.win_rate_together_pct);
    if (wr2 !== 0) return wr2;
    return String(a?.name || '').localeCompare(String(b?.name || ''), undefined, { sensitivity: 'base' });
  });
}

export function buildFrequentTeammatesChatPayload(matrix = null, { maxTeammates = 12 } = {}) {
  if (!matrix || typeof matrix !== 'object' || !Array.isArray(matrix.teammates)) return null;
  const limit = Math.max(1, Math.min(20, Number(maxTeammates) || 12));
  const nullableNum = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const teammates = matrix.teammates
    .filter((t) => t && typeof t === 'object' && Number(t.games_together) >= 1)
    .slice(0, limit)
    .map((t) => ({
      name: String(t.name || 'Player').slice(0, 48),
      games_together: Math.max(1, Math.round(Number(t.games_together))),
      wins_together: Math.max(0, Math.round(Number(t.wins_together) || 0)),
      losses_together: Math.max(0, Math.round(Number(t.losses_together) || 0)),
      ties_together: Math.max(0, Math.round(Number(t.ties_together) || 0)),
      win_rate_together_pct: nullableNum(t.win_rate_together_pct),
      win_rate_without_pct: nullableNum(t.win_rate_without_pct),
      solo_win_rate_delta: nullableNum(t.solo_win_rate_delta),
      overall_win_rate_delta: nullableNum(t.overall_win_rate_delta),
      avg_adr_together: nullableNum(t.avg_adr_together),
      avg_kd_together: nullableNum(t.avg_kd_together),
      your_avg_adr_together: nullableNum(t.your_avg_adr_together),
      your_avg_kd_together: nullableNum(t.your_avg_kd_together),
      deep_games_together: Math.max(0, Math.round(Number(t.deep_games_together) || 0)),
      trades_for_you: nullableNum(t.trades_for_you),
      trades_by_you: nullableNum(t.trades_by_you),
      trade_rate_for_you_pct: nullableNum(t.trade_rate_for_you_pct),
      teammate_flashes_against_you: nullableNum(t.teammate_flashes_against_you),
      teammate_flash_duration_sec: nullableNum(t.teammate_flash_duration_sec),
    }));
  if (!teammates.length) return null;
  return {
    minGames: Math.max(1, Math.round(Number(matrix.minGames) || 2)),
    scannedMatches: Math.max(0, Math.round(Number(matrix.scannedMatches) || 0)),
    deepMatches: Math.max(0, Math.round(Number(matrix.deepMatches) || 0)),
    overallWinRatePct: nullableNum(matrix.overallWinRatePct),
    teammates,
  };
}

export function setCachedFrequentTeammates(matrix = null) {
  RAM_TEAMMATES_CHAT_SNAPSHOT = matrix ? buildFrequentTeammatesChatPayload(matrix) : null;
  return RAM_TEAMMATES_CHAT_SNAPSHOT;
}

export function getCachedFrequentTeammatesForChat() {
  return RAM_TEAMMATES_CHAT_SNAPSHOT;
}

function clampBoardCoord(val, fallback = 512) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(36, Math.min(988, Math.round(n * 10) / 10));
}

function normIdLower(raw) {
  return String(raw || '').trim().replace(/^steam:/i, '').toLowerCase();
}

function pickNearestSnapshotRow(rows, targetTick, maxDeltaTicks = 320) {
  if (!Array.isArray(rows) || !rows.length) return null;
  if (!Number.isFinite(Number(targetTick))) return rows[0] || null;
  const tgt = Number(targetTick);
  let best = null;
  let bestDiff = Infinity;
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const rt = Number(r?.[0]);
    if (!Number.isFinite(rt)) continue;
    const d = Math.abs(rt - tgt);
    if (d <= maxDeltaTicks && d < bestDiff) {
      bestDiff = d;
      best = r;
    }
  }
  return best;
}

function parseRoundSnapshotRowPoint(ps, row, mapKey, isMultiLevel, quant, worldToRadarFn) {
  if (!ps || !Array.isArray(row) || row.length < 3) return null;
  const c1 = Number(row[1]);
  const c2 = Number(row[2]);
  if (!Number.isFinite(c1) || !Number.isFinite(c2)) return null;
  const isFullSchema = row.length >= 7 || Math.abs(c1) > 1024 || Math.abs(c2) > 1024;
  let rx = null;
  let ry = null;
  let lvl = 'upper';
  let hp = 100;
  let yaw = null;
  let activeWeapon = null;
  let inventory = null;
  let isBombCarrier = false;

  if (isFullSchema) {
    const cz = Number(row[3]);
    const wx = c1 * quant;
    const wy = c2 * quant;
    const wz = Number.isFinite(cz) ? cz * quant : null;
    if (typeof worldToRadarFn === 'function') {
      const pt = worldToRadarFn(mapKey, wx, wy, wz);
      if (pt && Number.isFinite(Number(pt.radar_x)) && Number.isFinite(Number(pt.radar_y))) {
        rx = clampBoardCoord(pt.radar_x);
        ry = clampBoardCoord(pt.radar_y);
        lvl = isMultiLevel && String(pt.level || '').toLowerCase() === 'lower' ? 'lower' : 'upper';
      }
    }
    if (rx === null || ry === null) return null;
    hp = row[6] != null && Number.isFinite(Number(row[6])) ? Math.round(Number(row[6])) : null;
    if (row[8] === false || row[8] === 0 || (hp !== null && hp <= 0)) {
      hp = 0;
    }
    yaw = row[4] != null && Number.isFinite(Number(row[4])) ? Math.round((Number(row[4]) / 10) * 10) / 10 : null;
    activeWeapon = typeof row[9] === 'string' && row[9].trim() ? row[9].trim().slice(0, 32) : null;
    inventory = row[12] && typeof row[12] === 'object' ? row[12] : null;
    isBombCarrier = Boolean(row[14]);
  } else {
    rx = clampBoardCoord(c1);
    ry = clampBoardCoord(c2);
    lvl = isMultiLevel && (String(row[3] || ps.level || '').toLowerCase() === 'lower' || Number(row[3]) === 1)
      ? 'lower'
      : 'upper';
    hp = row[4] != null && Number.isFinite(Number(row[4])) ? Math.round(Number(row[4])) : 100;
    yaw = row[5] != null && Number.isFinite(Number(row[5])) ? Number(row[5]) : null;
  }

  return {
    x: rx,
    y: ry,
    level: lvl,
    hp,
    alive: hp === null ? true : hp > 0,
    yaw,
    activeWeapon,
    inventory,
    isBombCarrier,
  };
}

export const MAX_INCIDENT_FRAME_BYTES = 64 * 1024;
export const MAX_INCIDENT_FRAME_PLAYERS = 16;
export const MAX_INCIDENT_FRAME_FRAMES_PER_PLAYER = 12;
export const MAX_ADAPTIVE_WINDOW_TOTAL_SEC = 12;
export const ADAPTIVE_WINDOW_UTILITY_BACK_CAP_SEC = 10;
export const ADAPTIVE_WINDOW_MAX_CAUSAL_EVENTS = 16;

function roundSec1(n) {
  return Math.round(Number(n) * 10) / 10;
}

function classifyAdaptiveWindowKind(rawCode = '', rawMomentKind = '') {
  const code = String(rawCode || '').trim().toUpperCase();
  const kind = String(rawMomentKind || '').trim().toLowerCase();
  if (
    code.includes('MISSED_TRADE')
    || code.includes('UNTRADED')
    || kind.includes('untraded')
    || kind.includes('missed_trade')
  ) {
    return 'missed_trade';
  }
  if (
    code.includes('TEAM_FLASH')
    || code.includes('SELF_FLASH')
    || code.includes('BAD_UTILITY')
    || code.includes('BAD_FLASH')
    || code.includes('WASTED_UTILITY')
    || code.includes('MISSED_SMOKE')
    || code.includes('TEAM_DAMAGE_UTILITY')
    || kind.includes('team_flash')
    || kind.includes('bad_utility')
    || kind.includes('utility_error')
  ) {
    return 'utility_error';
  }
  if (
    code.includes('ACTIVE_SMOKE')
    || code.includes('ACTIVE_MOLOTOV')
    || code.includes('SMOKE_PUSH')
    || code.includes('THROUGH_SMOKE')
    || kind.includes('smoke')
    || kind.includes('molotov')
  ) {
    return 'active_utility';
  }
  if (
    code.includes('ISOLATED_DEATH')
    || code.includes('DRY_PEEK')
    || code.includes('EARLY_DEATH')
    || code.includes('OVEREXTEN')
    || code.includes('BAD_POSITION')
    || code.includes('WHIFF')
    || code.includes('UNFAVORABLE_DUEL')
    || code.includes('FIRST_DEATH')
    || kind.includes('opening')
    || kind.includes('dry_peek')
    || kind.includes('isolated')
  ) {
    return 'duel_positioning';
  }
  if (
    code.includes('POST_PLANT')
    || code.includes('CLUTCH')
    || code.includes('RETAKE')
    || kind.includes('post_plant')
    || kind.includes('clutch')
    || kind.includes('retake')
  ) {
    return 'post_plant_clutch';
  }
  return 'general';
}

function collectRoundCausalEvents(rawRound, anchorTick, rate, focusIdsSet) {
  const out = [];
  if (!rawRound || typeof rawRound !== 'object') return out;
  const maxBackTick = anchorTick - Math.round(ADAPTIVE_WINDOW_UTILITY_BACK_CAP_SEC * rate);
  const maxFwdTick = anchorTick + Math.round(6.0 * rate);
  const pushEv = (entry) => {
    if (!entry || !Number.isFinite(entry.tick)) return;
    out.push(entry);
  };

  const events = Array.isArray(rawRound.events) ? rawRound.events : [];
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object') continue;
    const t = Number(ev.tick);
    if (!Number.isFinite(t) || t < maxBackTick || t > maxFwdTick) continue;
    const type = String(ev.type || '').trim().toLowerCase();
    if (!type) continue;
    if (!['kill', 'damage', 'hurt', 'flash', 'blind', 'flash_blind', 'grenade_throw', 'smoke', 'fire', 'molotov', 'bomb_planted'].includes(type)) {
      continue;
    }
    const actorId = String(ev.player_id || ev.attacker_id || ev.actor_id || '').trim().slice(0, 80) || null;
    const targetId = String(ev.target_id || ev.victim_id || ev.data?.victim_id || '').trim().slice(0, 80) || null;
    const endTickRaw = Number(ev.end_tick ?? ev.expire_tick ?? ev.data?.end_tick ?? ev.data?.expire_tick);
    const endTick = Number.isFinite(endTickRaw) && endTickRaw >= t ? Math.round(endTickRaw) : null;
    const involvesFocus =
      focusIdsSet.size === 0
      || (actorId && focusIdsSet.has(actorId.toLowerCase()))
      || (targetId && focusIdsSet.has(targetId.toLowerCase()));
    if (!involvesFocus && Math.abs(t - anchorTick) > Math.round(2.5 * rate)) continue;
    pushEv({
      tick: Math.round(t),
      type,
      ...(actorId ? { actor_id: actorId } : {}),
      ...(targetId ? { target_id: targetId } : {}),
      ...(endTick !== null ? { end_tick: endTick } : {}),
    });
  }

  const throws = Array.isArray(rawRound.utility_throws) ? rawRound.utility_throws : [];
  for (let i = 0; i < throws.length; i += 1) {
    const ut = throws[i];
    if (!ut || typeof ut !== 'object') continue;
    const tt = Number(ut.throw_tick ?? ut.tick);
    const dt = Number(ut.detonate_tick ?? tt);
    const etRaw = Number(ut.end_tick ?? ut.expire_tick);
    const endTick = Number.isFinite(etRaw) && etRaw >= tt ? Math.round(etRaw) : null;
    if (!Number.isFinite(tt)) continue;
    const kind = String(ut.kind || ut.utility || ut.grenade || '').trim().toLowerCase();
    const isPersistent = kind.includes('smoke') || kind.includes('molotov') || kind.includes('inc');
    const activeAtAnchor = isPersistent && tt <= anchorTick && (endTick !== null ? endTick >= anchorTick : (Number.isFinite(dt) && anchorTick - dt <= Math.round(ADAPTIVE_WINDOW_UTILITY_BACK_CAP_SEC * rate)));
    const nearAnchor = (tt >= maxBackTick && tt <= maxFwdTick) || (Number.isFinite(dt) && dt >= maxBackTick && dt <= maxFwdTick);
    if (!activeAtAnchor && !nearAnchor) continue;
    const actorId = String(ut.player_id || ut.thrower_id || '').trim().slice(0, 80) || null;
    const involvesFocus = focusIdsSet.size === 0 || (actorId && focusIdsSet.has(actorId.toLowerCase()));
    if (!involvesFocus && !activeAtAnchor) continue;
    pushEv({
      tick: Math.round(tt),
      type: `utility_${kind || 'grenade'}`,
      ...(Number.isFinite(dt) && dt >= tt ? { detonate_tick: Math.round(dt) } : {}),
      ...(endTick !== null ? { end_tick: endTick } : {}),
      ...(actorId ? { actor_id: actorId } : {}),
      ...(activeAtAnchor ? { active_at_anchor: true } : {}),
    });
  }

  out.sort((a, b) => Math.abs(a.tick - anchorTick) - Math.abs(b.tick - anchorTick));
  return out
    .slice(0, ADAPTIVE_WINDOW_MAX_CAUSAL_EVENTS)
    .sort((a, b) => a.tick - b.tick);
}

/**
 * Pure v8.2 helper: computes an event-aware, bounded (<=12s) adaptive causal window
 * around `anchorTick` so every CS2 mistake type sends the right before/during/after span
 * without crossing freeze_time or round end.
 */
export function resolveAdaptiveIncidentWindow(
  mistakeOrMoment = null,
  rawRound = null,
  anchorTick = null,
  tickrate = 64,
  opts = {}
) {
  const m = mistakeOrMoment && typeof mistakeOrMoment === 'object' ? mistakeOrMoment : {};
  const rawRate = Number(tickrate ?? opts?.tickrate ?? 64);
  const rate = Number.isFinite(rawRate) && rawRate >= 16 && rawRate <= 256 ? Math.round(rawRate) : 64;
  const resolvedAnchor = anchorTick != null && Number.isFinite(Number(anchorTick)) && Number(anchorTick) >= 0
    ? Math.round(Number(anchorTick))
    : (m.tick != null && Number.isFinite(Number(m.tick)) && Number(m.tick) >= 0
      ? Math.round(Number(m.tick))
      : (m.anchor_tick != null && Number.isFinite(Number(m.anchor_tick)) && Number(m.anchor_tick) >= 0
        ? Math.round(Number(m.anchor_tick))
        : null));
  if (resolvedAnchor === null) return null;

  const mistakeCode = String(opts?.mistakeCode || m.code || m.mistake_code || m.type || '').trim();
  const momentKind = String(opts?.criticalMomentKind || m.kind || m.critical_moment_kind || '').trim();
  const bucket = classifyAdaptiveWindowKind(mistakeCode, momentKind);

  const focusIdsSet = new Set();
  const addId = (v) => {
    const s = String(v || '').trim().toLowerCase();
    if (s) focusIdsSet.add(s);
  };
  addId(m.player_id);
  addId(m.victim_id);
  addId(m.attacker_id);
  if (Array.isArray(m.player_ids)) m.player_ids.forEach(addId);
  if (Array.isArray(m.evidence?.support_teammate_ids)) m.evidence.support_teammate_ids.forEach(addId);
  if (Array.isArray(opts?.focusPlayerIds)) opts.focusPlayerIds.forEach(addId);

  const causalEvents = collectRoundCausalEvents(rawRound, resolvedAnchor, rate, focusIdsSet);

  let beforeSec = 4.5;
  let afterSec = 2.5;
  let windowReason = 'general_incident_window';

  const findEarliestDamageSec = (limitSec) => {
    let earliest = null;
    for (const ev of causalEvents) {
      if (ev.type !== 'damage' && ev.type !== 'hurt' && ev.type !== 'flash' && ev.type !== 'blind' && ev.type !== 'flash_blind') continue;
      const diffSec = (resolvedAnchor - ev.tick) / rate;
      if (diffSec >= 0 && diffSec <= limitSec) {
        if (earliest === null || diffSec > earliest) earliest = diffSec;
      }
    }
    return earliest;
  };

  if (bucket === 'missed_trade') {
    beforeSec = 5.0;
    afterSec = 5.5;
    windowReason = 'missed_trade_5s_window';
    const dmgBack = findEarliestDamageSec(6.0);
    if (dmgBack !== null && dmgBack + 0.5 > beforeSec) {
      beforeSec = Math.min(6.0, roundSec1(dmgBack + 0.5));
    }
  } else if (bucket === 'utility_error') {
    beforeSec = 5.0;
    afterSec = 2.0;
    windowReason = 'utility_causal_window';
    const explicitThrow = Number(m.throw_tick ?? m.evidence?.throw_tick);
    const explicitDet = Number(m.detonate_tick ?? m.evidence?.detonate_tick);
    let throwTick = Number.isFinite(explicitThrow) && explicitThrow >= 0 ? explicitThrow : null;
    let detTick = Number.isFinite(explicitDet) && explicitDet >= 0 ? explicitDet : null;
    if (throwTick === null || detTick === null) {
      for (const ev of causalEvents) {
        if (ev.type.startsWith('utility_') || ev.type === 'grenade_throw') {
          if (throwTick === null || Math.abs(ev.tick - resolvedAnchor) < Math.abs(throwTick - resolvedAnchor)) {
            throwTick = ev.tick;
            if (Number.isFinite(ev.detonate_tick)) detTick = ev.detonate_tick;
          }
        }
      }
    }
    if (throwTick !== null) {
      const fromThrow = (resolvedAnchor - throwTick) / rate + 4.0;
      beforeSec = Math.max(beforeSec, Math.min(ADAPTIVE_WINDOW_UTILITY_BACK_CAP_SEC, roundSec1(fromThrow)));
    }
    if (detTick !== null) {
      const toDet = (detTick - resolvedAnchor) / rate + 2.0;
      afterSec = Math.max(1.5, Math.min(4.0, roundSec1(toDet)));
    }
  } else if (bucket === 'active_utility') {
    beforeSec = 5.0;
    afterSec = 2.0;
    windowReason = 'active_utility_window';
    let earliestActiveTick = null;
    for (const ev of causalEvents) {
      if (!ev.active_at_anchor) continue;
      if (earliestActiveTick === null || ev.tick < earliestActiveTick) earliestActiveTick = ev.tick;
    }
    if (earliestActiveTick !== null) {
      const backSec = (resolvedAnchor - earliestActiveTick) / rate + 0.5;
      beforeSec = Math.max(beforeSec, Math.min(ADAPTIVE_WINDOW_UTILITY_BACK_CAP_SEC, roundSec1(backSec)));
    }
  } else if (bucket === 'duel_positioning') {
    beforeSec = 5.0;
    afterSec = 2.0;
    windowReason = 'duel_positioning_window';
    const dmgBack = findEarliestDamageSec(6.0);
    if (dmgBack !== null && dmgBack + 0.5 > beforeSec) {
      beforeSec = Math.min(6.0, roundSec1(dmgBack + 0.5));
    }
  } else if (bucket === 'post_plant_clutch') {
    beforeSec = 4.5;
    afterSec = 2.5;
    windowReason = 'post_plant_clutch_window';
  }

  const maxSpanSec = Math.max(2, Math.min(MAX_ADAPTIVE_WINDOW_TOTAL_SEC, Number(opts?.maxTotalSec) || MAX_ADAPTIVE_WINDOW_TOTAL_SEC));
  let clampedToMaxSpan = false;
  if (beforeSec + afterSec > maxSpanSec) {
    clampedToMaxSpan = true;
    let excess = (beforeSec + afterSec) - maxSpanSec;
    // Trim the side farthest from anchorTick first while keeping anchorTick safely inside
    const minKeepBefore = bucket === 'utility_error' ? 3.5 : 2.5;
    const minKeepAfter = bucket === 'missed_trade' ? 5.0 : 1.5;
    if (beforeSec > afterSec) {
      const cut = Math.min(excess, Math.max(0, beforeSec - minKeepBefore));
      beforeSec -= cut;
      excess -= cut;
      if (excess > 0) afterSec = Math.max(minKeepAfter, afterSec - excess);
    } else {
      const cut = Math.min(excess, Math.max(0, afterSec - minKeepAfter));
      afterSec -= cut;
      excess -= cut;
      if (excess > 0) beforeSec = Math.max(minKeepBefore, beforeSec - excess);
    }
    if (beforeSec + afterSec > maxSpanSec) {
      const ratio = maxSpanSec / (beforeSec + afterSec);
      beforeSec *= ratio;
      afterSec *= ratio;
    }
  }

  let windowStartTick = Math.max(0, resolvedAnchor - Math.round(beforeSec * rate));
  let windowEndTick = resolvedAnchor + Math.round(afterSec * rate);

  const freezeEndRaw = Number(rawRound?.round_freeze_end_tick ?? rawRound?.freeze_end_tick ?? rawRound?.start_tick);
  const roundEndRaw = Number(rawRound?.round_end_tick ?? rawRound?.end_tick);
  let clampedToFreezeEnd = false;
  let clampedToRoundEnd = false;
  if (Number.isFinite(freezeEndRaw) && freezeEndRaw >= 0 && freezeEndRaw <= resolvedAnchor && windowStartTick < Math.round(freezeEndRaw)) {
    windowStartTick = Math.round(freezeEndRaw);
    clampedToFreezeEnd = true;
  }
  if (Number.isFinite(roundEndRaw) && roundEndRaw >= resolvedAnchor && windowEndTick > Math.round(roundEndRaw)) {
    windowEndTick = Math.round(roundEndRaw);
    clampedToRoundEnd = true;
  }
  if (windowStartTick > resolvedAnchor) windowStartTick = resolvedAnchor;
  if (windowEndTick < resolvedAnchor) windowEndTick = resolvedAnchor;

  const finalBeforeSec = roundSec1((resolvedAnchor - windowStartTick) / rate);
  const finalAfterSec = roundSec1((windowEndTick - resolvedAnchor) / rate);

  // Keyframe priority order per V8_2_ADAPTIVE_WINDOW_AND_DELTA_CONTRACT.md §1.3
  const keyframeSet = new Set([resolvedAnchor]);
  const addKeyTick = (tk) => {
    const n = Number(tk);
    if (Number.isFinite(n) && n >= windowStartTick && n <= windowEndTick) {
      keyframeSet.add(Math.round(n));
    }
  };
  for (const ev of causalEvents) {
    if (ev.type.startsWith('utility_') || ev.type === 'grenade_throw') {
      addKeyTick(ev.tick);
      if (Number.isFinite(ev.detonate_tick)) addKeyTick(ev.detonate_tick);
    }
  }
  let firstDamageTick = null;
  let firstBlindTick = null;
  for (const ev of causalEvents) {
    if (ev.tick < windowStartTick || ev.tick > windowEndTick) continue;
    if (firstDamageTick === null && (ev.type === 'damage' || ev.type === 'hurt')) firstDamageTick = ev.tick;
    if (firstBlindTick === null && (ev.type === 'flash' || ev.type === 'blind' || ev.type === 'flash_blind')) firstBlindTick = ev.tick;
  }
  if (firstDamageTick !== null) addKeyTick(firstDamageTick);
  if (firstBlindTick !== null) addKeyTick(firstBlindTick);
  addKeyTick(resolvedAnchor - rate);
  addKeyTick(windowStartTick);
  addKeyTick(windowEndTick);

  return {
    anchorTick: resolvedAnchor,
    tickrate: rate,
    windowStartTick,
    windowEndTick,
    windowBeforeSec: finalBeforeSec,
    windowAfterSec: finalAfterSec,
    windowDurationSec: roundSec1((windowEndTick - windowStartTick) / rate),
    windowReason,
    bucket,
    causalEvents: causalEvents.filter((ev) => ev.tick >= windowStartTick && ev.tick <= windowEndTick),
    keyframeTicks: Array.from(keyframeSet),
    clampedToFreezeEnd,
    clampedToRoundEnd,
    clampedToMaxSpan,
  };
}

function measureIncidentUtf8Bytes(obj) {
  try {
    const json = JSON.stringify(obj);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(json).length;
    return json.length * 2;
  } catch {
    return Infinity;
  }
}

function findClosestWindowIndex(inWindow, targetTick) {
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < inWindow.length; i += 1) {
    const d = Math.abs(Number(inWindow[i][0]) - targetTick);
    if (d < bestDiff) {
      bestDiff = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function selectWindowRows(rows, minTick, maxTick, anchorTick, maxFrames = MAX_INCIDENT_FRAME_FRAMES_PER_PLAYER, priorityTicks = null) {
  if (!Array.isArray(rows) || !rows.length) return [];
  const inWindow = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const rt = Number(r?.[0]);
    if (!Number.isFinite(rt)) continue;
    if (rt >= minTick && rt <= maxTick) inWindow.push(r);
  }
  if (!inWindow.length) {
    const fallback = pickNearestSnapshotRow(rows, anchorTick, 320);
    return fallback ? [fallback] : [];
  }
  if (inWindow.length <= maxFrames) return inWindow;

  const anchorIdx = findClosestWindowIndex(inWindow, anchorTick);
  const keepIndices = new Set([anchorIdx]);

  if (Array.isArray(priorityTicks) && priorityTicks.length > 0) {
    for (let i = 0; i < priorityTicks.length && keepIndices.size < maxFrames; i += 1) {
      const pt = Number(priorityTicks[i]);
      if (!Number.isFinite(pt)) continue;
      keepIndices.add(findClosestWindowIndex(inWindow, pt));
    }
  }
  if (keepIndices.size < maxFrames) keepIndices.add(0);
  if (keepIndices.size < maxFrames) keepIndices.add(inWindow.length - 1);

  const step = (inWindow.length - 1) / Math.max(1, maxFrames - 1);
  for (let k = 0; keepIndices.size < maxFrames && k < maxFrames * 2; k += 1) {
    const idx = Math.min(inWindow.length - 1, Math.round(k * step));
    keepIndices.add(idx);
  }
  return Array.from(keepIndices)
    .sort((a, b) => a - b)
    .slice(0, maxFrames)
    .map((idx) => inWindow[idx]);
}

function decodeIncidentFrameRow(row, mapKey, isMultiLevel, quant, worldToRadarFn) {
  if (!Array.isArray(row) || row.length < 3) return null;
  const tick = Number(row[0]);
  const c1 = Number(row[1]);
  const c2 = Number(row[2]);
  if (!Number.isFinite(tick) || tick < 0 || !Number.isFinite(c1) || !Number.isFinite(c2)) return null;
  const isFullSchema = row.length >= 7 || Math.abs(c1) > 1024 || Math.abs(c2) > 1024;
  if (!isFullSchema) return null;

  const cz = Number(row[3]);
  const wx = Math.round(c1 * quant * 10) / 10;
  const wy = Math.round(c2 * quant * 10) / 10;
  const wz = Number.isFinite(cz) ? Math.round(cz * quant * 10) / 10 : 0;
  if (!Number.isFinite(wx) || !Number.isFinite(wy) || Math.abs(wx) > 16384 || Math.abs(wy) > 16384 || Math.abs(wz) > 16384) {
    return null;
  }

  const rawYaw = row[4] != null && Number.isFinite(Number(row[4])) ? Math.round(Number(row[4])) / 10 : null;
  const rawPitch = row[5] != null && Number.isFinite(Number(row[5])) ? Math.round(Number(row[5])) / 10 : null;
  const rawHp = row[6] != null && Number.isFinite(Number(row[6])) ? Math.max(0, Math.min(100, Math.round(Number(row[6])))) : null;
  const rawArmor = row[7] != null && Number.isFinite(Number(row[7])) ? Math.max(0, Math.min(100, Math.round(Number(row[7])))) : null;
  const alive = row[8] === false || row[8] === 0 || (rawHp !== null && rawHp <= 0) ? false : true;
  const activeWeapon = typeof row[9] === 'string' && row[9].trim()
    ? row[9].trim().replace(/^weapon_/i, '').slice(0, 40)
    : null;

  const frame = {
    tick: Math.round(tick),
    x: wx,
    y: wy,
    z: wz,
    yaw: rawYaw !== null && Math.abs(rawYaw) <= 360 ? rawYaw : null,
    pitch: rawPitch !== null && Math.abs(rawPitch) <= 180 ? rawPitch : null,
    health: alive ? rawHp : 0,
    armor: alive ? rawArmor : 0,
    alive,
    active_weapon: activeWeapon,
  };

  if (typeof worldToRadarFn === 'function' && mapKey) {
    const pt = worldToRadarFn(mapKey, wx, wy, wz);
    if (pt && Number.isFinite(Number(pt.radar_x)) && Number.isFinite(Number(pt.radar_y))) {
      frame.radar_x = Math.round(Number(pt.radar_x) * 10) / 10;
      frame.radar_y = Math.round(Number(pt.radar_y) * 10) / 10;
      frame.level = isMultiLevel && String(pt.level || '').toLowerCase() === 'lower' ? 'lower' : (isMultiLevel ? 'upper' : 'shared');
    }
  }
  return frame;
}

/**
 * Pure helper: extracts a compact, bounded <=64KB `incidentFrame` window
 * from already-hydrated `deepDoc.rounds[r].snapshots_by_player` in browser RAM (never uploads
 * the full replay.bin.gz binary to the server). Returns `null` when replay snapshots are absent.
 *
 * In v8.2 (`adaptive: true` or when `mistakeOrMoment`/`mistakeCode`/`criticalMomentKind` is given),
 * uses `resolveAdaptiveIncidentWindow()` + keyframe-priority sampling (`<=12s` span).
 * Extra metadata fields (`schema_version`, `window_reason`, `causal_events`, `is_frozen_snapshot`)
 * are emitted only when `includeAdaptiveMeta: true` so existing v8.1 strict input-guard callers
 * stay 100% compatible until Action 8.2.5 expands input-guard.js.
 */
export function buildIncidentFrameWindow(
  deepDoc = null,
  {
    matchId = null,
    mapName = '',
    roundNumber = null,
    anchorTick = null,
    tickrate = null,
    windowBeforeSec = 3,
    windowAfterSec = 1,
    maxFramesPerPlayer = MAX_INCIDENT_FRAME_FRAMES_PER_PLAYER,
    maxBytes = MAX_INCIDENT_FRAME_BYTES,
    mistakeOrMoment = null,
    mistakeCode = '',
    criticalMomentKind = '',
    adaptive = false,
    priorityTicks = null,
    includeAdaptiveMeta = false,
  } = {}
) {
  if (!deepDoc || typeof deepDoc !== 'object') return null;
  const rn = roundNumber != null && Number.isFinite(Number(roundNumber)) ? Math.round(Number(roundNumber)) : null;
  if (rn === null || rn < 1 || rn > 200) return null;

  const deepRounds = Array.isArray(deepDoc.rounds) ? deepDoc.rounds : [];
  const rawRound = deepRounds.find((r) => Number(r?.round_number) === rn) || null;
  const snaps = Array.isArray(rawRound?.snapshots_by_player) ? rawRound.snapshots_by_player : [];
  if (!snaps.length) return null;

  const mapSlug = normalizeMapSlug(
    mapName || deepDoc?.match?.map || '',
    { fallback: '' }
  );
  if (!mapSlug) return null;
  const mapKey = `de_${mapSlug}`;
  const isMultiLevel = mapSlug === 'nuke' || mapSlug === 'train' || mapSlug === 'vertigo';

  const rawRate = Number(tickrate ?? deepDoc?.replay_asset?.tickrate ?? deepDoc?.tick_rate ?? 64);
  const rate = Number.isFinite(rawRate) && rawRate >= 16 && rawRate <= 256 ? Math.round(rawRate) : 64;
  const quantRaw = Number(deepDoc?.coordinate_system?.quantization_game_units);
  const quant = Number.isFinite(quantRaw) && quantRaw > 0 ? quantRaw : 0.25;

  let resolvedAnchorTick = anchorTick != null && Number.isFinite(Number(anchorTick)) && Number(anchorTick) >= 0
    ? Math.round(Number(anchorTick))
    : null;
  if (resolvedAnchorTick === null) return null;

  const useAdaptive = Boolean(adaptive || mistakeOrMoment || mistakeCode || criticalMomentKind);
  const adaptiveInfo = useAdaptive
    ? resolveAdaptiveIncidentWindow(mistakeOrMoment, rawRound, resolvedAnchorTick, rate, {
      mistakeCode,
      criticalMomentKind,
    })
    : null;

  const minTick = adaptiveInfo
    ? adaptiveInfo.windowStartTick
    : Math.max(0, resolvedAnchorTick - Math.round(Math.max(0.5, windowBeforeSec) * rate));
  const maxTick = adaptiveInfo
    ? adaptiveInfo.windowEndTick
    : resolvedAnchorTick + Math.round(Math.max(0.5, windowAfterSec) * rate);
  const effectivePriorityTicks = Array.isArray(priorityTicks) && priorityTicks.length > 0
    ? priorityTicks
    : (adaptiveInfo ? adaptiveInfo.keyframeTicks : null);

  const pIndex = Array.isArray(deepDoc.player_index) ? deepDoc.player_index : [];
  const metaByKey = new Map();
  for (const p of pIndex) {
    if (!p || typeof p !== 'object') continue;
    const pk = normIdLower(p.player_id || p.steamid || '');
    if (pk) metaByKey.set(pk, p);
  }
  const sideByTeam = rawRound?.side_by_team && typeof rawRound.side_by_team === 'object' ? rawRound.side_by_team : {};
  const resolveSide = (meta, ps) => {
    const direct = String(ps?.side || '').toUpperCase();
    if (direct === 'CT' || direct === 'T') return direct;
    const teamId = meta?.team_id || '';
    const mapped = teamId && sideByTeam[teamId] ? String(sideByTeam[teamId]).toUpperCase() : '';
    if (mapped === 'CT' || mapped === 'T') return mapped;
    const fallback = String(meta?.starting_side || meta?.side || '').toUpperCase();
    return (fallback === 'CT' || fallback === 'T') ? fallback : null;
  };

  const worldToRadarFn = globalThis.window?.CS2RadarMap?.worldToRadarPoint || null;
  const capFrames = Math.max(1, Math.min(24, Math.round(Number(maxFramesPerPlayer) || MAX_INCIDENT_FRAME_FRAMES_PER_PLAYER)));
  const anchorProximityTicks = Math.max(16, Math.round(rate * 0.5));

  const buildPayload = (framesCap) => {
    const players = [];
    let hasFrozenAnchorWithYaw = false;
    for (let i = 0; i < snaps.length && players.length < MAX_INCIDENT_FRAME_PLAYERS; i += 1) {
      const ps = snaps[i];
      if (!ps || !Array.isArray(ps.rows) || !ps.rows.length) continue;
      const pid = String(ps.player_id || ps.steamid || '').trim().slice(0, 80);
      if (!pid) continue;
      const picked = selectWindowRows(ps.rows, minTick, maxTick, resolvedAnchorTick, framesCap, effectivePriorityTicks);
      const frames = [];
      for (const r of picked) {
        const f = decodeIncidentFrameRow(r, mapKey, isMultiLevel, quant, worldToRadarFn);
        if (f) {
          if (Math.abs(f.tick - resolvedAnchorTick) <= anchorProximityTicks && f.yaw !== null) {
            hasFrozenAnchorWithYaw = true;
          }
          frames.push(f);
        }
      }
      if (!frames.length) continue;
      const meta = metaByKey.get(normIdLower(pid)) || {};
      const name = String(meta.name || meta.display_name || ps.name || '').trim().slice(0, 64) || null;
      players.push({
        player_id: pid,
        name,
        side: resolveSide(meta, ps),
        frames,
      });
    }
    if (!players.length) return null;
    const base = {
      matchId: matchId ? String(matchId).trim().slice(0, 120) : null,
      mapName: mapKey,
      roundNumber: rn,
      anchorTick: resolvedAnchorTick,
      tickrate: rate,
      windowStartTick: minTick,
      windowEndTick: maxTick,
      players,
    };
    if (includeAdaptiveMeta && adaptiveInfo) {
      base.schema_version = 'incident_frame_v2';
      base.window_reason = adaptiveInfo.windowReason;
      base.window_before_sec = adaptiveInfo.windowBeforeSec;
      base.window_after_sec = adaptiveInfo.windowAfterSec;
      base.is_frozen_snapshot = Boolean(hasFrozenAnchorWithYaw);
      base.causal_events = adaptiveInfo.causalEvents;
    }
    return base;
  };

  const ladder = [capFrames, Math.min(capFrames, 8), Math.min(capFrames, 5), Math.min(capFrames, 3), 1];
  for (const fc of ladder) {
    const payload = buildPayload(fc);
    if (!payload) return null;
    if (measureIncidentUtf8Bytes(payload) <= maxBytes) return payload;
  }
  return null;
}

function resolveKillAndRoleIds(mistake, linkedEv, focusPid) {
  const m = mistake && typeof mistake === 'object' ? mistake : {};
  const isKillEv = linkedEv && String(linkedEv.type || '').toLowerCase() === 'kill';
  const evVictim = isKillEv
    ? (linkedEv.target_ids?.[0] || linkedEv.victim_id || linkedEv.data?.victim_id || '')
    : (linkedEv?.victim_id || linkedEv?.target_ids?.[0] || '');
  const evKiller = isKillEv
    ? (linkedEv.actor_id || linkedEv.attacker_id || linkedEv.data?.attacker_id || '')
    : (linkedEv?.attacker_id || '');
  const victimId = String(evVictim || m.victim_id || m.player_id || focusPid || '').trim() || null;
  const killerId = String(evKiller || m.attacker_id || '').trim() || null;
  const victimKey = normIdLower(victimId);
  const killerKey = normIdLower(killerId);
  const tradeIds = [];
  const seenTrade = new Set();
  const pushTrade = (val) => {
    const id = String(val || '').trim();
    const k = normIdLower(id);
    if (!id || !k || seenTrade.has(k) || k === victimKey || k === killerKey) return;
    seenTrade.add(k);
    tradeIds.push(id);
  };
  if (Array.isArray(linkedEv?.data?.support_teammate_ids)) {
    linkedEv.data.support_teammate_ids.forEach(pushTrade);
  }
  if (Array.isArray(m.evidence?.support_teammate_ids)) {
    m.evidence.support_teammate_ids.forEach(pushTrade);
  }
  if (Array.isArray(m.player_ids)) {
    m.player_ids.forEach(pushTrade);
  }
  return {
    victimId,
    killerId,
    victimKey,
    killerKey,
    tradeCandidateIds: tradeIds,
    tradeKeys: seenTrade,
  };
}

function resolvePlayerRoleTag(pKey, side, focusSide, roleIds, isFocus = false) {
  if (roleIds?.killerKey && pKey === roleIds.killerKey) return 'killer';
  if (roleIds?.victimKey && pKey === roleIds.victimKey) return 'victim';
  if (roleIds?.tradeKeys && roleIds.tradeKeys.has(pKey)) return 'trade_candidate';
  if (isFocus) return 'focus';
  return side === focusSide ? 'involved_ally' : 'involved_enemy';
}

function extractKillEventPositions({ linkedEv, mistake, mapKey, isMultiLevel, worldToRadarFn, extractPos, normLvl }) {
  const extractPosOrWorld = (radarObj, worldObj) => {
    const direct = extractPos(radarObj);
    if (direct) return direct;
    if (worldObj && typeof worldObj === 'object' && typeof worldToRadarFn === 'function') {
      const wx = Number(worldObj.x);
      const wy = Number(worldObj.y);
      const wz = Number(worldObj.z ?? 0);
      if (Number.isFinite(wx) && Number.isFinite(wy) && Number.isFinite(wz)) {
        const wpt = worldToRadarFn(mapKey, wx, wy, wz);
        if (wpt && Number.isFinite(Number(wpt.radar_x)) && Number.isFinite(Number(wpt.radar_y))) {
          return { x: clampBoardCoord(wpt.radar_x), y: clampBoardCoord(wpt.radar_y), level: normLvl(wpt.level || worldObj.level) };
        }
      }
    }
    return null;
  };
  const isKillEv = linkedEv && String(linkedEv.type || '').toLowerCase() === 'kill';
  if (isKillEv) {
    // Ground-truth node_pipeline.mjs kill schema:
    //   ev.radar_position / ev.position        => KILLER (attacker)
    //   ev.target_radar_position / target_pos  => VICTIM
    const victimPos = extractPos(mistake?.radar_position)
      || extractPosOrWorld(linkedEv.target_radar_position, linkedEv.target_position)
      || extractPos(linkedEv.victim_radar_position)
      || null;
    const killerPos = extractPosOrWorld(linkedEv.radar_position, linkedEv.position)
      || null;
    return { victimPos, killerPos };
  }
  const victimPos = extractPos(mistake?.radar_position)
    || extractPosOrWorld(linkedEv?.target_radar_position, linkedEv?.target_position)
    || extractPosOrWorld(linkedEv?.radar_position, linkedEv?.position)
    || null;
  const killerPos = extractPos(linkedEv?.origin_radar_position) || null;
  return { victimPos, killerPos };
}

const SCENE_UTIL_UNITS_PER_METER = 39.3701;
const SCENE_UTIL_SPATIAL_RADIUS_M = 28;
const SCENE_UTIL_SMOKE_DEFAULT_SEC = 18;
const SCENE_UTIL_MOLOTOV_DEFAULT_SEC = 7;
const SCENE_UTIL_TRANSIENT_BEFORE_SEC = 3.0;
const SCENE_UTIL_TRANSIENT_AFTER_SEC = 0.5;
const SCENE_UTIL_MAP_SCALE = Object.freeze({
  de_mirage: 5.0,
  de_inferno: 4.9,
  de_dust2: 4.4,
  de_nuke: 7.0,
  de_ancient: 5.0,
  de_anubis: 5.22,
  de_overpass: 5.2,
  de_train: 4.082,
  de_vertigo: 4.0,
});

function finiteOrNullUtil(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Pure helper (v8.2 Action 8.2.4): filters round utility strictly by:
 *   1. Explicit anchorTick (returns [] when missing — never dumps whole round)
 *   2. Real end_tick / expire_tick (from utility_throws or matched smoke/fire events),
 *      falling back to CS2 defaults (18s smoke, 7s molotov/fire)
 *   3. Transient window [anchor - 3.0s .. anchor + 0.5s] for flash/he/decoy
 *   4. Same deck level (on multi-level maps) & <= 28m spatial radius around involved players
 */
export function collectSceneActiveUtility({
  rawRound,
  anchorTick,
  tickrate = 64,
  mapKey = null,
  isMultiLevel = false,
  involvedPlayers = [],
  sceneLevel = null,
  worldToRadarFn = null,
  extractPos = null,
  normLvl = null,
  maxItems = 8,
} = {}) {
  const activeUtility = [];
  if (!rawRound || typeof rawRound !== 'object') return activeUtility;
  const resolvedAnchor = finiteOrNullUtil(anchorTick);
  if (resolvedAnchor === null || resolvedAnchor < 0) return activeUtility;

  const rate = Number.isFinite(Number(tickrate)) && Number(tickrate) > 0 ? Number(tickrate) : 64;
  const smokeDefaultTicks = Math.round(rate * SCENE_UTIL_SMOKE_DEFAULT_SEC);
  const molotovDefaultTicks = Math.round(rate * SCENE_UTIL_MOLOTOV_DEFAULT_SEC);
  const matchTolTicks = Math.round(rate * 1.5);
  const transientBeforeTicks = Math.round(rate * SCENE_UTIL_TRANSIENT_BEFORE_SEC);
  const transientAfterTicks = Math.round(rate * SCENE_UTIL_TRANSIENT_AFTER_SEC);
  const mapScale = (mapKey && SCENE_UTIL_MAP_SCALE[mapKey]) || 5.0;
  const levelFn = typeof normLvl === 'function'
    ? normLvl
    : (v) => (isMultiLevel && String(v || '').toLowerCase() === 'lower' ? 'lower' : 'upper');
  const posFn = typeof extractPos === 'function'
    ? extractPos
    : (obj) => {
        if (!obj || typeof obj !== 'object') return null;
        const rx = finiteOrNullUtil(obj.radar_x ?? obj.x);
        const ry = finiteOrNullUtil(obj.radar_y ?? obj.y);
        if (rx === null || ry === null || rx < -20 || rx > 1044 || ry < -20 || ry > 1044) return null;
        return { x: clampBoardCoord(rx), y: clampBoardCoord(ry), level: levelFn(obj.level || obj.layer) };
      };
  const resolvePoint = (radarObj, worldObj, fallbackLevel = null) => {
    const direct = posFn(radarObj);
    if (direct) return direct;
    if (worldObj && typeof worldObj === 'object' && typeof worldToRadarFn === 'function' && mapKey) {
      const wx = finiteOrNullUtil(worldObj.x);
      const wy = finiteOrNullUtil(worldObj.y);
      const wz = finiteOrNullUtil(worldObj.z);
      if (wx !== null && wy !== null) {
        const wpt = worldToRadarFn(mapKey, wx, wy, wz);
        if (wpt && Number.isFinite(Number(wpt.radar_x)) && Number.isFinite(Number(wpt.radar_y))) {
          return {
            x: clampBoardCoord(wpt.radar_x),
            y: clampBoardCoord(wpt.radar_y),
            level: levelFn(wpt.level || worldObj.level || fallbackLevel),
          };
        }
      }
    }
    return null;
  };

  const validPlayers = Array.isArray(involvedPlayers)
    ? involvedPlayers.filter((p) => p && finiteOrNullUtil(p.radarX ?? p.x) !== null && finiteOrNullUtil(p.radarY ?? p.y) !== null)
    : [];
  const allowedLevels = new Set();
  if (isMultiLevel) {
    for (const p of validPlayers) allowedLevels.add(levelFn(p.level));
    if (allowedLevels.size === 0 && sceneLevel) allowedLevels.add(levelFn(sceneLevel));
  }
  const isPointNearScene = (pt) => {
    if (!pt) return false;
    if (isMultiLevel && allowedLevels.size > 0 && !allowedLevels.has(pt.level)) return false;
    if (!validPlayers.length) return true;
    for (const p of validPlayers) {
      const pLvl = levelFn(p.level);
      if (isMultiLevel && pLvl !== pt.level) continue;
      const px = finiteOrNullUtil(p.radarX ?? p.x);
      const py = finiteOrNullUtil(p.radarY ?? p.y);
      if (px === null || py === null) continue;
      const distM = (Math.hypot(pt.x - px, pt.y - py) * mapScale) / SCENE_UTIL_UNITS_PER_METER;
      if (distM <= SCENE_UTIL_SPATIAL_RADIUS_M) return true;
    }
    return false;
  };

  const roundEvents = Array.isArray(rawRound.events) ? rawRound.events : [];
  const smokeFireEndIndex = [];
  for (const ev of roundEvents) {
    if (!ev || (ev.type !== 'smoke' && ev.type !== 'fire')) continue;
    const evStart = finiteOrNullUtil(ev.tick);
    const evEnd = finiteOrNullUtil(ev.end_tick ?? ev.expire_tick ?? ev.data?.end_tick ?? ev.data?.expire_tick);
    if (evStart === null || evEnd === null) continue;
    const evKind = ev.type === 'smoke' ? 'smoke' : 'molotov';
    const evPt = resolvePoint(ev.radar_position, ev.position, ev.level);
    smokeFireEndIndex.push({ kind: evKind, startTick: evStart, endTick: evEnd, pt: evPt });
  }
  const findMatchedExpireTick = (kind, detTick, endPt) => {
    if (detTick === null) return null;
    for (const rec of smokeFireEndIndex) {
      if (rec.kind !== kind) continue;
      if (Math.abs(rec.startTick - detTick) > matchTolTicks) continue;
      if (endPt && rec.pt) {
        if (isMultiLevel && rec.pt.level !== endPt.level) continue;
        if (Math.hypot(rec.pt.x - endPt.x, rec.pt.y - endPt.y) > 36) continue;
      }
      return rec.endTick;
    }
    return null;
  };

  const pushSnapUtil = (kind, ux, uy, ulvl, throwId = null) => {
    if (activeUtility.length >= maxItems || ux == null || uy == null) return;
    const dup = activeUtility.some(
      (a) => a.kind === kind && (!isMultiLevel || a.level === ulvl) && Math.hypot(a.radarX - ux, a.radarY - uy) <= 18
    );
    if (!dup) {
      activeUtility.push({
        kind,
        radarX: ux,
        radarY: uy,
        level: ulvl,
        radiusPx: kind === 'smoke' ? 28 : 22,
        ...(throwId ? { throwId: String(throwId).slice(0, 48) } : {}),
      });
    }
  };

  for (const ut of Array.isArray(rawRound.utility_throws) ? rawRound.utility_throws : []) {
    if (!ut || typeof ut !== 'object') continue;
    const uStr = String(ut.utility_type || ut.subtype || '').toLowerCase();
    const isSmoke = uStr.includes('smoke');
    const isMolotov = !isSmoke && (uStr.includes('molotov') || uStr.includes('inc') || uStr === 'fire');
    const isTransient = !isSmoke && !isMolotov && (uStr.includes('flash') || uStr.includes('he') || uStr.includes('decoy'));
    if (!isSmoke && !isMolotov && !isTransient) continue;

    const tTick = finiteOrNullUtil(ut.throw_tick ?? ut.tick);
    const dTick = finiteOrNullUtil(ut.detonate_tick);
    if (tTick === null && dTick === null) continue;

    if (isTransient) {
      // Transient utility is strictly bounded to [anchor - 3.0s .. anchor + 0.5s] and never stamped as lingering cloud
      const minT = resolvedAnchor - transientBeforeTicks;
      const maxT = resolvedAnchor + transientAfterTicks;
      const inWin = (tTick !== null && tTick >= minT && tTick <= maxT) || (dTick !== null && dTick >= minT && dTick <= maxT);
      if (!inWin) continue;
      continue;
    }

    const kind = isSmoke ? 'smoke' : 'molotov';
    const startPt = resolvePoint(ut.start_radar_position, ut.start_position, ut.level);
    const uPt = resolvePoint(ut.end_radar_position, ut.end_position, startPt?.level || ut.level);
    if (!uPt || !isPointNearScene(uPt)) continue;

    const startT = tTick ?? dTick;
    const baseDet = dTick ?? tTick;
    const explicitExpire = finiteOrNullUtil(ut.expire_tick ?? ut.end_tick ?? ut.data?.end_tick ?? ut.data?.expire_tick)
      ?? findMatchedExpireTick(kind, dTick, uPt);
    const expireT = explicitExpire ?? (baseDet + (isSmoke ? smokeDefaultTicks : molotovDefaultTicks));
    if (resolvedAnchor < startT || resolvedAnchor > expireT) continue;
    if (dTick !== null && resolvedAnchor < dTick) continue;

    pushSnapUtil(kind, uPt.x, uPt.y, uPt.level, ut.throw_id || null);
  }

  for (const ev of roundEvents) {
    if (!ev || (ev.type !== 'smoke' && ev.type !== 'fire')) continue;
    const sTick = finiteOrNullUtil(ev.tick);
    if (sTick === null) continue;
    const kind = ev.type === 'smoke' ? 'smoke' : 'molotov';
    const defaultTicks = kind === 'smoke' ? smokeDefaultTicks : molotovDefaultTicks;
    const eTick = finiteOrNullUtil(ev.end_tick ?? ev.expire_tick ?? ev.data?.end_tick ?? ev.data?.expire_tick)
      ?? (sTick + defaultTicks);
    if (resolvedAnchor < sTick || resolvedAnchor > eTick) continue;
    const uPt = resolvePoint(ev.radar_position, ev.position, ev.level);
    if (!uPt || !isPointNearScene(uPt)) continue;
    pushSnapUtil(kind, uPt.x, uPt.y, uPt.level, ev.event_id || null);
  }

  return activeUtility;
}

/**
 * Pure helper: extracts a compact, bounded <=3KB live `sceneSnapshot` for CoachSceneContext
 * from a Mistake card or Round Turning Point context + deepDoc snapshots/events.
 */
export function buildMistakeSceneSnapshot(
  mistake = null,
  deepDoc = null,
  overviewDoc = null,
  focusPlayer = null,
  matchObj = null,
  opts = {}
) {
  const m = mistake && typeof mistake === 'object' ? mistake : {};
  const mapSlug = normalizeMapSlug(
    opts.mapName || matchObj?.mapName || deepDoc?.match?.map || overviewDoc?.map || '',
    { fallback: '' }
  );
  if (!mapSlug) return null;
  const mapKey = `de_${mapSlug}`;
  const isMultiLevel = mapSlug === 'nuke' || mapSlug === 'vertigo';
  const normLvl = (v) => (isMultiLevel && String(v || '').toLowerCase() === 'lower' ? 'lower' : 'upper');

  const rnRaw = m.round_number ?? opts.roundNumber;
  const roundNumber = rnRaw != null && Number.isFinite(Number(rnRaw)) && Number(rnRaw) >= 1
    ? Math.min(200, Math.round(Number(rnRaw)))
    : null;
  const tkRaw = m.tick ?? opts.tick;
  let tick = tkRaw != null && Number.isFinite(Number(tkRaw)) && Number(tkRaw) >= 0
    ? Math.round(Number(tkRaw))
    : null;
  const secRaw = m.sec ?? opts.sec;
  const sec = secRaw != null && Number.isFinite(Number(secRaw)) && Number(secRaw) >= 0
    ? Math.round(Number(secRaw) * 10) / 10
    : null;
  const callout = String(m.area_callout || m.zone || opts.callout || '').trim().slice(0, 64) || null;
  const focusPid = String(
    opts.focusPlayerId ||
    m.player_id ||
    focusPlayer?.player_id ||
    overviewDoc?.focus_player_id ||
    deepDoc?.focus_player_id ||
    ''
  ).trim() || null;
  const focusKey = normIdLower(focusPid);

  const deepRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
  const rawRound = roundNumber != null
    ? deepRounds.find((r) => Number(r?.round_number) === roundNumber) || null
    : null;
  const worldToRadarFn = globalThis.window?.CS2RadarMap?.worldToRadarPoint || null;
  const quant = Number.isFinite(Number(deepDoc?.coordinate_system?.quantization_game_units)) &&
      Number(deepDoc.coordinate_system.quantization_game_units) > 0
    ? Number(deepDoc.coordinate_system.quantization_game_units)
    : 0.25;

  const pIndex = Array.isArray(deepDoc?.player_index) ? deepDoc.player_index : [];
  const metaByKey = new Map();
  for (const p of pIndex) {
    if (!p || typeof p !== 'object') continue;
    const pk = normIdLower(p.player_id || p.steamid || '');
    if (pk) metaByKey.set(pk, p);
  }
  const sideByTeam = rawRound?.side_by_team && typeof rawRound.side_by_team === 'object' ? rawRound.side_by_team : {};
  const resolveMetaSide = (pMeta, fallback = null) => {
    const mapped = pMeta?.team_id && sideByTeam[pMeta.team_id] ? String(sideByTeam[pMeta.team_id]).toUpperCase() : '';
    if (mapped === 'CT' || mapped === 'T') return mapped;
    const raw = String(pMeta?.side || pMeta?.starting_side || fallback || '').toUpperCase();
    return raw === 'CT' ? 'CT' : raw === 'T' ? 'T' : null;
  };
  const resolveMetaName = (pMeta, ps = null, pid = '') => {
    const nm = String(ps?.display_name || ps?.name || pMeta?.display_name || pMeta?.name || '').trim();
    return nm ? nm.slice(0, 32) : (pid ? String(pid).slice(0, 32) : null);
  };

  const snaps = Array.isArray(rawRound?.snapshots_by_player) ? rawRound.snapshots_by_player : [];
  if (tick === null && snaps.length > 0) {
    const refPs = (focusKey ? snaps.find((ps) => normIdLower(ps?.player_id) === focusKey) : null)
      || snaps.find((ps) => Array.isArray(ps?.rows) && ps.rows.length > 0);
    if (refPs && Array.isArray(refPs.rows) && refPs.rows.length > 0) {
      const midRow = refPs.rows[Math.floor(refPs.rows.length / 2)];
      if (Number.isFinite(Number(midRow?.[0]))) tick = Math.round(Number(midRow[0]));
    }
  }

  const roundEvents = Array.isArray(rawRound?.events) ? rawRound.events : [];
  const evIdSet = new Set(Array.isArray(m.event_ids) ? m.event_ids.map(String) : []);
  const linkedEv =
    roundEvents.find((ev) => ev && ev.event_id && evIdSet.has(String(ev.event_id))) ||
    (tick != null
      ? roundEvents.find((ev) => {
          if (!ev || !Number.isFinite(Number(ev.tick))) return false;
          if (Math.abs(Number(ev.tick) - tick) > 64) return false;
          const vic = normIdLower(ev.target_ids?.[0] || ev.victim_id || '');
          const act = normIdLower(ev.actor_id || '');
          return (focusKey && (vic === focusKey || act === focusKey)) || ev.type === 'kill';
        }) || null
      : null);

  const roleIds = resolveKillAndRoleIds(m, linkedEv, focusPid);
  const aliveInvByKey = new Map();
  const invSources = [
    ...(Array.isArray(linkedEv?.data?.alive_inventories_at_death) ? linkedEv.data.alive_inventories_at_death : []),
    ...(Array.isArray(linkedEv?.alive_inventories_at_death) ? linkedEv.alive_inventories_at_death : []),
  ];
  for (const invEntry of invSources) {
    if (!invEntry || typeof invEntry !== 'object') continue;
    const ik = normIdLower(invEntry.player_id || invEntry.steamid || '');
    if (ik && Array.isArray(invEntry.inventory)) aliveInvByKey.set(ik, invEntry.inventory);
  }
  const resolveInvForKey = (pKey, parsedInv = null) => {
    if (Array.isArray(parsedInv)) return parsedInv;
    if (pKey && aliveInvByKey.has(pKey)) return aliveInvByKey.get(pKey);
    if (pKey && linkedEv?.data?.teammate_utility_by_id && typeof linkedEv.data.teammate_utility_by_id === 'object') {
      const hit = linkedEv.data.teammate_utility_by_id[pKey]
        || Object.entries(linkedEv.data.teammate_utility_by_id).find(([k]) => normIdLower(k) === pKey)?.[1];
      if (Array.isArray(hit)) return hit;
    }
    return null;
  };

  const extractPos = (obj) => {
    if (!obj || typeof obj !== 'object') return null;
    const rx = obj.radar_x ?? obj.x;
    const ry = obj.radar_y ?? obj.y;
    if (rx == null || ry == null || !Number.isFinite(Number(rx)) || !Number.isFinite(Number(ry))) return null;
    if (Number(rx) < -20 || Number(rx) > 1044 || Number(ry) < -20 || Number(ry) > 1044) return null;
    return { x: clampBoardCoord(rx), y: clampBoardCoord(ry), level: normLvl(obj.level || obj.layer) };
  };

  const sampledFromSnapshots = [];
  const sampled = [];
  const seenKeys = new Set();
  const sampleTick = tick != null ? Math.max(0, tick - 8) : null;
  for (const ps of snaps) {
    if (!ps || !Array.isArray(ps.rows) || !ps.rows.length) continue;
    const row = pickNearestSnapshotRow(ps.rows, sampleTick);
    if (!row) continue;
    const parsed = parseRoundSnapshotRowPoint(ps, row, mapKey, isMultiLevel, quant, worldToRadarFn);
    if (!parsed) continue;
    const pid = String(ps.player_id || '').trim() || null;
    const pKey = pid ? normIdLower(pid) : '';
    if (pKey && seenKeys.has(pKey)) continue;
    const isFocus = Boolean(focusKey && pKey && pKey === focusKey);
    const isVictim = Boolean(roleIds.victimKey && pKey && pKey === roleIds.victimKey);
    const isKiller = Boolean(roleIds.killerKey && pKey && pKey === roleIds.killerKey);
    if (!parsed.alive && !isVictim && !isFocus) continue;
    const pMeta = pKey ? metaByKey.get(pKey) : null;
    const sideRaw = String(ps.side || '').toUpperCase();
    const side = sideRaw === 'CT' ? 'CT' : sideRaw === 'T' ? 'T' : resolveMetaSide(pMeta);
    if (!side) continue;
    if (pKey) seenKeys.add(pKey);
    const inv = resolveInvForKey(pKey, parsed.inventory);
    const entry = {
      playerId: pid,
      pKey,
      displayName: resolveMetaName(pMeta, ps, pid),
      isFocus,
      isVictim,
      isKiller,
      side,
      radarX: parsed.x,
      radarY: parsed.y,
      level: parsed.level,
      ...(parsed.yaw != null ? { yawDeg: parsed.yaw } : {}),
      ...(parsed.hp != null && parsed.hp > 0 ? { hp: parsed.hp } : {}),
      ...(parsed.activeWeapon ? { activeWeapon: parsed.activeWeapon } : {}),
      isBombCarrier: parsed.isBombCarrier,
      ...(inv ? { inventory: inv } : {}),
    };
    sampledFromSnapshots.push(entry);
    sampled.push(entry);
  }

  const { victimPos: mistPos, killerPos: attackerPos } = extractKillEventPositions({
    linkedEv,
    mistake: m,
    mapKey,
    isMultiLevel,
    worldToRadarFn,
    extractPos,
    normLvl,
  });
  const victimMeta = roleIds.victimKey ? metaByKey.get(roleIds.victimKey) : null;
  const killerMeta = roleIds.killerKey ? metaByKey.get(roleIds.killerKey) : null;
  const defaultSide = resolveMetaSide(victimMeta, m.side || opts.side || 'T') || 'T';
  const oppSide = defaultSide === 'CT' ? 'T' : 'CT';

  // Event-derived positions (STRICTLY marked hasRealSnapshot = false when replay snapshots/yaw are missing)
  if (sampled.length === 0 && (mistPos || attackerPos)) {
    if (mistPos) {
      const vId = roleIds.victimId || focusPid || 'victim';
      const vKey = normIdLower(vId);
      const vInv = resolveInvForKey(vKey, null);
      sampled.push({
        playerId: vId,
        pKey: vKey,
        displayName: resolveMetaName(victimMeta, null, vId),
        isFocus: Boolean(!focusKey || vKey === focusKey),
        isVictim: Boolean(roleIds.victimKey && vKey === roleIds.victimKey),
        isKiller: false,
        side: defaultSide,
        radarX: mistPos.x,
        radarY: mistPos.y,
        level: mistPos.level,
        isBombCarrier: false,
        ...(callout ? { callout } : {}),
        ...(vInv ? { inventory: vInv } : {}),
      });
    }
    if (attackerPos && (!mistPos || Math.hypot(attackerPos.x - mistPos.x, attackerPos.y - mistPos.y) >= 16)) {
      const kId = roleIds.killerId || String(linkedEv?.actor_id || 'opponent');
      const kKey = normIdLower(kId);
      const kSide = resolveMetaSide(killerMeta, oppSide) || oppSide;
      const kInv = resolveInvForKey(kKey, null);
      sampled.push({
        playerId: kId,
        pKey: kKey,
        displayName: resolveMetaName(killerMeta, null, kId),
        isFocus: false,
        isVictim: false,
        isKiller: true,
        side: kSide,
        radarX: attackerPos.x,
        radarY: attackerPos.y,
        level: attackerPos.level,
        isBombCarrier: false,
        ...(kInv ? { inventory: kInv } : {}),
      });
    }
    // Include trade candidate metadata entries if positions exist in linkedEv.data.support_teammate_context
    const supportCtx = Array.isArray(linkedEv?.data?.support_teammate_context)
      ? linkedEv.data.support_teammate_context
      : (Array.isArray(m.evidence?.support_teammate_context) ? m.evidence.support_teammate_context : []);
    for (const sc of supportCtx) {
      const tId = String(sc?.player_id || '').trim();
      const tKey = normIdLower(tId);
      if (!tId || !tKey || sampled.some((s) => s.pKey === tKey)) continue;
      const tPos = extractPos(sc?.radar_position || sc);
      if (!tPos) continue;
      const tMeta = metaByKey.get(tKey) || null;
      const tInv = resolveInvForKey(tKey, null);
      sampled.push({
        playerId: tId,
        pKey: tKey,
        displayName: resolveMetaName(tMeta, null, tId),
        isFocus: false,
        isVictim: false,
        isKiller: false,
        side: resolveMetaSide(tMeta, defaultSide) || defaultSide,
        radarX: tPos.x,
        radarY: tPos.y,
        level: tPos.level,
        isBombCarrier: false,
        ...(tInv ? { inventory: tInv } : {}),
      });
    }
  }

  // Only true when real replay snapshot rows with actual yaw exist for this moment
  const hasRealSnapshot = sampledFromSnapshots.length > 0 && sampledFromSnapshots.some((p) => p.yawDeg != null);

  let focusEntry = sampled.find((p) => p.isFocus) || sampled.find((p) => p.isVictim) || sampled[0] || null;
  if (!focusEntry && !mistPos) return null;

  const focusSide = (sampled.find((p) => p.isVictim)?.side) || focusEntry?.side || defaultSide;
  const ordered = sampled.slice().sort((a, b) => {
    const aRole = resolvePlayerRoleTag(a.pKey, a.side, focusSide, roleIds, a.isFocus);
    const bRole = resolvePlayerRoleTag(b.pKey, b.side, focusSide, roleIds, b.isFocus);
    const prio = { victim: 0, focus: 1, trade_candidate: 2, killer: 3, involved_ally: 4, involved_enemy: 5 };
    const diff = (prio[aRole] ?? 9) - (prio[bRole] ?? 9);
    if (diff !== 0) return diff;
    return 0;
  }).slice(0, 10);

  const sideCounts = { CT: 0, T: 0 };
  const players = ordered.map((p) => {
    sideCounts[p.side] = Math.min(5, sideCounts[p.side] + 1);
    const roleTag = resolvePlayerRoleTag(p.pKey, p.side, focusSide, roleIds, p.isFocus);
    const out = {
      slotLabel: `${p.side}${sideCounts[p.side]}`,
      ...(p.playerId ? { playerId: p.playerId, player_id: p.playerId } : {}),
      ...(p.displayName ? { displayName: p.displayName, display_name: p.displayName } : {}),
      roleTag,
      role_tag: roleTag,
      side: p.side,
      radarX: p.radarX,
      radarY: p.radarY,
      level: p.level,
      ...(p.yawDeg != null ? { yawDeg: p.yawDeg } : {}),
      ...(p.hp != null && p.hp > 0 ? { hp: p.hp } : {}),
      isBombCarrier: Boolean(p.isBombCarrier),
      ...(p.activeWeapon ? { activeWeapon: p.activeWeapon } : {}),
      ...(p.inventory ? { inventory: p.inventory } : {}),
      ...((p.isFocus || roleTag === 'victim') && callout ? { callout } : {}),
    };
    return out;
  });

  if (focusEntry && callout) {
    focusEntry = { ...focusEntry, callout };
  }
  const focusRoleTag = focusEntry
    ? resolvePlayerRoleTag(focusEntry.pKey, focusEntry.side, focusSide, roleIds, focusEntry.isFocus)
    : null;
  const focusPayload = focusEntry
    ? {
        playerId: focusEntry.playerId || focusPid || 'focus',
        ...(focusEntry.displayName ? { displayName: focusEntry.displayName, display_name: focusEntry.displayName } : {}),
        ...(focusRoleTag ? { roleTag: focusRoleTag, role_tag: focusRoleTag } : {}),
        side: focusEntry.side,
        radarX: focusEntry.radarX,
        radarY: focusEntry.radarY,
        ...(focusEntry.yawDeg != null ? { yawDeg: focusEntry.yawDeg } : {}),
        ...(focusEntry.hp != null && focusEntry.hp > 0 ? { hp: focusEntry.hp } : {}),
        ...(focusEntry.activeWeapon ? { activeWeapon: focusEntry.activeWeapon } : {}),
        ...(focusEntry.callout ? { callout: focusEntry.callout } : {}),
        ...(focusEntry.inventory ? { inventory: focusEntry.inventory } : {}),
      }
    : null;

  let bomb = null;
  if (opts.bombPlantPos && mistPos) {
    bomb = {
      state: 'planted',
      radarX: mistPos.x,
      radarY: mistPos.y,
      level: mistPos.level,
      ...(callout ? { callout } : {}),
    };
  }
  if (!bomb && roundEvents.length > 0) {
    const bombEvents = roundEvents
      .filter((ev) => ev && ev.type === 'bomb')
      .sort((a, b) => (Number(a.tick) || 0) - (Number(b.tick) || 0));
    let latestBomb = null;
    for (const ev of bombEvents) {
      const evTick = Number(ev.tick);
      if (tick != null && Number.isFinite(evTick) && evTick > tick) continue;
      latestBomb = ev;
    }
    if (!latestBomb && tick === null && bombEvents.length > 0) {
      latestBomb = bombEvents[bombEvents.length - 1];
    }
    if (latestBomb) {
      const evName = String(latestBomb.data?.event || latestBomb.bomb_action || latestBomb.action || '').toLowerCase();
      const bState = (evName.includes('plant') || evName === 'defused' || evName === 'exploded')
        ? 'planted'
        : (evName.includes('drop') ? 'dropped' : 'carried');
      const carrier = players.find((p) => p.isBombCarrier === true);
      if (bState === 'carried' && carrier) {
        bomb = { state: 'carried', radarX: carrier.radarX, radarY: carrier.radarY, level: carrier.level };
      } else {
        let bPt = extractPos(latestBomb.radar_position);
        if (!bPt && latestBomb.position && typeof worldToRadarFn === 'function') {
          const wpt = worldToRadarFn(mapKey, latestBomb.position.x, latestBomb.position.y, latestBomb.position.z);
          if (wpt && Number.isFinite(Number(wpt.radar_x)) && Number.isFinite(Number(wpt.radar_y))) {
            bPt = { x: clampBoardCoord(wpt.radar_x), y: clampBoardCoord(wpt.radar_y), level: normLvl(wpt.level || latestBomb.level) };
          }
        }
        if (bPt) {
          bomb = { state: bState, radarX: bPt.x, radarY: bPt.y, level: bPt.level };
        }
      }
    }
  }
  if (!bomb) {
    const carrier = players.find((p) => p.isBombCarrier === true);
    if (carrier) {
      bomb = { state: 'carried', radarX: carrier.radarX, radarY: carrier.radarY, level: carrier.level };
    }
  }

  const sceneLevel = normLvl(focusEntry?.level || mistPos?.level || m.level || opts.level);
  const activeUtility = collectSceneActiveUtility({
    rawRound,
    anchorTick: tick,
    tickrate: Number(deepDoc?.match?.tickrate) || 64,
    mapKey,
    isMultiLevel,
    involvedPlayers: sampled.length > 0 ? sampled : (mistPos ? [{ radarX: mistPos.x, radarY: mistPos.y, level: mistPos.level }] : []),
    sceneLevel,
    worldToRadarFn,
    extractPos,
    normLvl,
  });

  return {
    hasRealSnapshot,
    mapSlug,
    level: sceneLevel,
    roundNumber,
    tick,
    sec,
    focusPlayer: focusPayload,
    players,
    ...(bomb ? { bomb } : {}),
    activeUtility,
  };
}

/**
 * Pure helper: constructs BOTH Before (`actual`) and After (`suggested`) Strat Board
 * elements when opening a mistake card from the Round Mistakes tab so the board is
 * never empty — even without an active 2D replay frame.
 *
 * Distinct colors:
 *   - Before (`actual`): dashed rose `#fb7185` (actual route / fatal spot)
 *   - After (`suggested`): solid cyan `#22d3ee` (coach corrective move / throw, zero blocking arrow text box)
 */
export function buildMistakeStratHandoffDraft(
  mistake,
  deepDoc = null,
  overviewDoc = null,
  focusPlayer = null,
  matchObj = null,
  locale = 'fa'
) {
  if (!mistake || typeof mistake !== 'object') return null;
  const isFa = locale === 'fa';
  const code = String(mistake.code || '').trim().toUpperCase();
  const roundNum = mistake.round_number != null && Number.isFinite(Number(mistake.round_number))
    ? Math.round(Number(mistake.round_number))
    : null;
  const rawTick = mistake.tick != null && Number.isFinite(Number(mistake.tick))
    ? Math.round(Number(mistake.tick))
    : null;
  const callout = String(mistake.area_callout || mistake.zone || '').trim().slice(0, 60);
  const mapRaw = String(matchObj?.mapName || deepDoc?.match?.map || overviewDoc?.map || 'de_mirage').trim();
  const mapSlug = mapRaw.toLowerCase().replace(/^de_/, '').replace(/[^a-z0-9_]/g, '') || 'mirage';
  const mapKey = `de_${mapSlug}`;
  const isMultiLevel = mapSlug === 'nuke' || mapSlug === 'vertigo' || mapSlug === 'train';
  const worldToRadarFn = globalThis.window?.CS2RadarMap?.worldToRadarPoint || null;
  const quant = Number.isFinite(Number(deepDoc?.coordinate_system?.quantization_game_units)) &&
      Number(deepDoc.coordinate_system.quantization_game_units) > 0
    ? Number(deepDoc.coordinate_system.quantization_game_units)
    : 0.25;
  const focusPid = String(
    mistake.player_id ||
    focusPlayer?.player_id ||
    overviewDoc?.focus_player_id ||
    deepDoc?.focus_player_id ||
    ''
  ).trim();
  const focusKey = normIdLower(focusPid);

  const deepRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
  const rawRound = roundNum != null
    ? deepRounds.find((r) => Number(r?.round_number) === roundNum) || null
    : null;
  const pIndex = Array.isArray(deepDoc?.player_index) ? deepDoc.player_index : [];
  const metaByKey = new Map();
  for (const p of pIndex) {
    if (!p || typeof p !== 'object') continue;
    const pk = normIdLower(p.player_id || p.steamid || '');
    if (pk) metaByKey.set(pk, p);
  }

  // Locate linked round event (e.g., kill / blind / plant) for exact actor & attacker radar points
  const roundEvents = Array.isArray(rawRound?.events) ? rawRound.events : [];
  const evIdSet = new Set(Array.isArray(mistake.event_ids) ? mistake.event_ids.map(String) : []);
  const linkedEv =
    roundEvents.find((ev) => ev && ev.event_id && evIdSet.has(String(ev.event_id))) ||
    (rawTick != null
      ? roundEvents.find((ev) => {
          if (!ev || !Number.isFinite(Number(ev.tick))) return false;
          if (Math.abs(Number(ev.tick) - rawTick) > 64) return false;
          const vic = normIdLower(ev.target_ids?.[0] || ev.victim_id || '');
          const act = normIdLower(ev.actor_id || '');
          return (focusKey && (vic === focusKey || act === focusKey)) || ev.type === 'kill';
        }) || null
      : null);

  const extractPos = (obj) => {
    if (!obj || typeof obj !== 'object') return null;
    const rx = obj.radar_x ?? obj.x;
    const ry = obj.radar_y ?? obj.y;
    if (rx == null || ry == null || !Number.isFinite(Number(rx)) || !Number.isFinite(Number(ry))) return null;
    // Detect world coordinates (outside [0..1024]) vs radar pixel coordinates
    if (Number(rx) < -20 || Number(rx) > 1044 || Number(ry) < -20 || Number(ry) > 1044) return null;
    const lvlRaw = String(obj.level || obj.layer || '').toLowerCase();
    const level = isMultiLevel && lvlRaw === 'lower' ? 'lower' : 'upper';
    return { x: clampBoardCoord(rx), y: clampBoardCoord(ry), level };
  };
  const toBoardYaw = (rawYaw) => {
    const n = Number(rawYaw);
    if (!Number.isFinite(n)) return undefined;
    let a = ((-n % 360) + 360) % 360;
    if (a > 180) a -= 360;
    return Math.round(a * 10) / 10;
  };

  // Sample pre-moment player positions from snapshots_by_player (step 8 ticks earlier to capture victim alive)
  const sampleTick = rawTick != null ? Math.max(0, rawTick - 8) : null;
  const snaps = Array.isArray(rawRound?.snapshots_by_player) ? rawRound.snapshots_by_player : [];
  const sampledPlayers = [];
  for (const ps of snaps) {
    if (!ps || !Array.isArray(ps.rows) || !ps.rows.length) continue;
    const row = pickNearestSnapshotRow(ps.rows, sampleTick);
    if (!row) continue;
    const parsed = parseRoundSnapshotRowPoint(ps, row, mapKey, isMultiLevel, quant, worldToRadarFn);
    if (!parsed) continue;
    const pid = String(ps.player_id || '').trim();
    const pKey = normIdLower(pid);
    const isFocus = Boolean(focusKey && pKey === focusKey);
    if (!parsed.alive && !isFocus) continue;
    const pMeta = metaByKey.get(pKey) || null;
    const rawSide = String(ps.side || pMeta?.side || '').toUpperCase();
    const side = rawSide === 'CT' ? 'CT' : rawSide === 'T' ? 'T' : null;
    if (!side) continue;
    sampledPlayers.push({
      playerId: pid,
      pKey,
      isFocus,
      side,
      x: parsed.x,
      y: parsed.y,
      level: parsed.level,
      yaw: parsed.yaw,
      isBombCarrier: parsed.isBombCarrier,
      displayName: String(ps.display_name || pMeta?.display_name || pMeta?.name || '').slice(0, 24),
      alive: parsed.alive || isFocus,
    });
  }

  const roleIds = resolveKillAndRoleIds(mistake, linkedEv, focusPid);
  const sideByTeam = rawRound?.side_by_team && typeof rawRound.side_by_team === 'object' ? rawRound.side_by_team : {};
  const resolveMetaSide = (pMeta, fallback = null) => {
    const mapped = pMeta?.team_id && sideByTeam[pMeta.team_id] ? String(sideByTeam[pMeta.team_id]).toUpperCase() : '';
    if (mapped === 'CT' || mapped === 'T') return mapped;
    const raw = String(pMeta?.side || pMeta?.starting_side || fallback || '').toUpperCase();
    return raw === 'CT' ? 'CT' : raw === 'T' ? 'T' : null;
  };
  const resolveMetaName = (pMeta, ps = null, pid = '') => {
    const nm = String(ps?.display_name || ps?.name || pMeta?.display_name || pMeta?.name || '').trim();
    return nm ? nm.slice(0, 32) : (pid ? String(pid).slice(0, 32) : '');
  };
  const normLvl = (v) => (isMultiLevel && String(v || '').toLowerCase() === 'lower' ? 'lower' : 'upper');

  const { victimPos: mistPos, killerPos: attackerPos } = extractKillEventPositions({
    linkedEv,
    mistake,
    mapKey,
    isMultiLevel,
    worldToRadarFn,
    extractPos,
    normLvl,
  });
  const victimMeta = roleIds.victimKey ? metaByKey.get(roleIds.victimKey) : null;
  const killerMeta = roleIds.killerKey ? metaByKey.get(roleIds.killerKey) : null;
  const focusSnap = sampledPlayers.find((p) => p.isFocus) || sampledPlayers.find((p) => p.pKey === roleIds.victimKey) || null;
  const sideRaw = String(resolveMetaSide(victimMeta, mistake.side || focusSnap?.side || 'T') || 'T').toUpperCase();
  const focusSide = sideRaw === 'CT' ? 'CT' : 'T';
  const oppSide = focusSide === 'CT' ? 'T' : 'CT';

  const anchorX = clampBoardCoord(focusSnap?.x ?? mistPos?.x, 512);
  const anchorY = clampBoardCoord(focusSnap?.y ?? mistPos?.y, 512);
  const level = focusSnap?.level || mistPos?.level || 'upper';

  const beforeElements = [];
  const afterElements = [];
  const replayPlayers = [];
  const sideCounts = { CT: 0, T: 0 };
  let orderedSampled = [];

  if (sampledPlayers.length > 0) {
    // Sort victim/focus first, then trade candidates & teammates, then killer & enemies
    orderedSampled = sampledPlayers.slice().sort((a, b) => {
      const aRole = resolvePlayerRoleTag(a.pKey, a.side, focusSide, roleIds, a.isFocus);
      const bRole = resolvePlayerRoleTag(b.pKey, b.side, focusSide, roleIds, b.isFocus);
      const prio = { victim: 0, focus: 1, trade_candidate: 2, involved_ally: 3, killer: 4, involved_enemy: 5 };
      const diff = (prio[aRole] ?? 9) - (prio[bRole] ?? 9);
      if (diff !== 0) return diff;
      return Math.hypot(a.x - anchorX, a.y - anchorY) - Math.hypot(b.x - anchorX, b.y - anchorY);
    }).slice(0, 10);

    for (const p of orderedSampled) {
      sideCounts[p.side] = Math.min(5, sideCounts[p.side] + 1);
      const tokenLabel = `${p.side}${sideCounts[p.side]}`;
      const pYaw = toBoardYaw(p.yaw);
      const roleTag = resolvePlayerRoleTag(p.pKey, p.side, focusSide, roleIds, p.isFocus);
      const pName = p.displayName || resolveMetaName(metaByKey.get(p.pKey), null, p.playerId);
      beforeElements.push({
        type: 'player',
        side: p.side,
        x: p.x,
        y: p.y,
        label: tokenLabel,
        ...(p.playerId ? { player_id: p.playerId } : {}),
        ...(pName ? { display_name: pName } : {}),
        role_tag: roleTag,
        level: p.level,
        ...(pYaw !== undefined ? { yaw_deg: pYaw } : {}),
        ...(p.isBombCarrier ? { is_bomb_carrier: true } : {}),
      });
      replayPlayers.push({
        playerId: p.playerId,
        displayName: pName,
        roleTag,
        side: p.side,
        alive: true,
        radarPos: { radar_x: p.x, radar_y: p.y, level: p.level },
        ...(p.yaw != null ? { yaw: p.yaw } : {}),
        ...(p.isBombCarrier ? { hasBomb: true } : {}),
      });
    }
  } else {
    const vId = roleIds.victimId || focusPid || 'victim';
    const vName = resolveMetaName(victimMeta, null, focusPlayer?.display_name || focusPlayer?.name || vId);
    const vRole = roleIds.victimKey ? 'victim' : 'focus';
    beforeElements.push({
      type: 'player',
      side: focusSide,
      x: anchorX,
      y: anchorY,
      label: `${focusSide}1`,
      player_id: vId,
      ...(vName ? { display_name: vName } : {}),
      role_tag: vRole,
      level,
    });
    replayPlayers.push({
      playerId: vId,
      displayName: vName,
      roleTag: vRole,
      side: focusSide,
      alive: true,
      radarPos: { radar_x: anchorX, radar_y: anchorY, level },
    });
    if (attackerPos && Math.hypot(attackerPos.x - anchorX, attackerPos.y - anchorY) >= 16) {
      const kId = roleIds.killerId || String(linkedEv?.actor_id || 'opponent');
      const kName = resolveMetaName(killerMeta, null, kId);
      const kSide = resolveMetaSide(killerMeta, oppSide) || oppSide;
      beforeElements.push({
        type: 'player',
        side: kSide,
        x: attackerPos.x,
        y: attackerPos.y,
        label: `${kSide}1`,
        player_id: kId,
        ...(kName ? { display_name: kName } : {}),
        role_tag: 'killer',
        level: attackerPos.level,
      });
      replayPlayers.push({
        playerId: kId,
        displayName: kName,
        roleTag: 'killer',
        side: kSide,
        alive: true,
        radarPos: { radar_x: attackerPos.x, radar_y: attackerPos.y, level: attackerPos.level },
      });
    }
  }

  // Nearest living teammate to steer trade/support correction
  const teammates = sampledPlayers.filter((p) => !p.isFocus && p.side === focusSide);
  let nearestTm = null;
  let nearestTmDist = Infinity;
  for (const tm of teammates) {
    const d = Math.hypot(tm.x - anchorX, tm.y - anchorY);
    if (d > 12 && d < nearestTmDist) {
      nearestTmDist = d;
      nearestTm = tm;
    }
  }

  // Direction away from attacker (fallback: toward center/safe angle)
  let safeDx = anchorX > 512 ? -1 : 1;
  let safeDy = anchorY > 512 ? -0.6 : 0.6;
  if (attackerPos && Math.hypot(anchorX - attackerPos.x, anchorY - attackerPos.y) >= 16) {
    const len = Math.hypot(anchorX - attackerPos.x, anchorY - attackerPos.y);
    safeDx = (anchorX - attackerPos.x) / len;
    safeDy = (anchorY - attackerPos.y) / len;
  } else if (nearestTm && nearestTmDist >= 16) {
    safeDx = (nearestTm.x - anchorX) / nearestTmDist;
    safeDy = (nearestTm.y - anchorY) / nearestTmDist;
  }

  const moveX = clampBoardCoord(anchorX + safeDx * 92);
  const moveY = clampBoardCoord(anchorY + safeDy * 92);
  const smokeX = clampBoardCoord(
    attackerPos
      ? (anchorX + attackerPos.x) * 0.5
      : anchorX - safeDx * 56
  );
  const smokeY = clampBoardCoord(
    attackerPos
      ? (anchorY + attackerPos.y) * 0.5
      : anchorY - safeDy * 56
  );

  // Before Layer: show fatal/actual exposure line in rose (#fb7185) + text marker on exact death spot
  if (attackerPos && Math.hypot(attackerPos.x - anchorX, attackerPos.y - anchorY) >= 16) {
    beforeElements.push({
      type: 'arrow',
      x: attackerPos.x,
      y: attackerPos.y,
      x2: anchorX,
      y2: anchorY,
      color: '#fb7185',
    });
  } else {
    beforeElements.push({
      type: 'arrow',
      x: clampBoardCoord(anchorX - safeDx * 70),
      y: clampBoardCoord(anchorY - safeDy * 70),
      x2: anchorX,
      y2: anchorY,
      color: '#fb7185',
    });
  }

  // Copy full living roster into After layer with focus player repositioned + teammates & opponents intact
  const focusAfterAngle = Math.hypot(moveX - anchorX, moveY - anchorY) >= 8
    ? Math.round((Math.atan2(moveY - anchorY, moveX - anchorX) * 180 / Math.PI) * 10) / 10
    : toBoardYaw(focusSnap?.yaw);
  if (orderedSampled.length > 0) {
    const afterSideCounts = { CT: 0, T: 0 };
    for (const p of orderedSampled) {
      afterSideCounts[p.side] = Math.min(5, afterSideCounts[p.side] + 1);
      const tokenLabel = `${p.side}${afterSideCounts[p.side]}`;
      const isFocusTok = p.isFocus || (focusSnap ? p === focusSnap : false);
      const pYaw = isFocusTok ? focusAfterAngle : toBoardYaw(p.yaw);
      afterElements.push({
        type: 'player',
        side: p.side,
        x: isFocusTok ? moveX : p.x,
        y: isFocusTok ? moveY : p.y,
        label: tokenLabel,
        level: p.level,
        ...(pYaw !== undefined ? { yaw_deg: pYaw } : {}),
        ...(p.isBombCarrier ? { is_bomb_carrier: true } : {}),
      });
    }
  } else {
    afterElements.push({
      type: 'player',
      side: focusSide,
      x: moveX,
      y: moveY,
      label: `${focusSide}1`,
      level,
      ...(focusAfterAngle !== undefined ? { yaw_deg: focusAfterAngle } : {}),
    });
    if (attackerPos && Math.hypot(attackerPos.x - anchorX, attackerPos.y - anchorY) >= 16) {
      afterElements.push({
        type: 'player',
        side: oppSide,
        x: attackerPos.x,
        y: attackerPos.y,
        label: `${oppSide}1`,
        level: attackerPos.level,
      });
    }
  }
  afterElements.push({
    type: 'arrow',
    x: anchorX,
    y: anchorY,
    x2: moveX,
    y2: moveY,
    color: '#22d3ee',
  });

  if (code === 'FATAL_TEAM_FLASH') {
    const flashX = clampBoardCoord(anchorX - safeDx * 64 + safeDy * 48);
    const flashY = clampBoardCoord(anchorY - safeDy * 64 - safeDx * 48);
    afterElements.push({ type: 'flash', x: flashX, y: flashY, label: isFa ? 'پاپ‌فلش ایمن' : 'Safe Flash' });
  } else if (code === 'WASTED_UTILITY_CLUSTER') {
    afterElements.push({ type: 'smoke', x: smokeX, y: smokeY, label: isFa ? 'هدف پیشنهادی' : 'Target Smoke' });
  } else if (code === 'CAUGHT_WITH_UTILITY') {
    afterElements.push({ type: 'smoke', x: smokeX, y: smokeY, label: isFa ? 'کاور' : 'Cover' });
  } else {
    // UNTRADED_EARLY_DEATH, EXPOSED_BOMB_PLANT, REPEATED_ZONE_DEATH, LATE_RETAKE_NO_TIME, TEAM_DAMAGE_EXCESS
    afterElements.push({ type: 'smoke', x: smokeX, y: smokeY, label: isFa ? 'اسموک کاور' : 'Cover Smoke' });
    if (nearestTm) {
      afterElements.push({
        type: 'arrow',
        x: nearestTm.x,
        y: nearestTm.y,
        x2: moveX,
        y2: moveY,
        color: '#34d399',
      });
    }
  }

  const fbCopy = getMistakeCopyFallback(code, locale);
  const titleBase = fbCopy?.title || code.replace(/_/g, ' ');
  const rTag = roundNum != null ? `R${roundNum}` : '';
  const title = [rTag, callout, titleBase].filter(Boolean).join(' · ').slice(0, 96);
  const notes = [mistake.detail || '', fbCopy?.suggestion || ''].filter(Boolean).join('\n').slice(0, 580);
  const liveSceneSnapshot = buildMistakeSceneSnapshot(mistake, deepDoc, overviewDoc, focusPlayer, matchObj, {
    roundNumber: roundNum,
    tick: rawTick,
    callout,
    side: focusSide,
    level,
    focusPlayerId: focusPid || null,
  });

  if (liveSceneSnapshot?.bomb) {
    const bEl = {
      type: 'bomb',
      state: liveSceneSnapshot.bomb.state || 'carried',
      x: clampBoardCoord(liveSceneSnapshot.bomb.radarX, anchorX),
      y: clampBoardCoord(liveSceneSnapshot.bomb.radarY, anchorY),
      level: liveSceneSnapshot.bomb.level || level,
    };
    beforeElements.push({ ...bEl });
    const carriedByFocus = bEl.state === 'carried' && Boolean(focusSnap?.isBombCarrier);
    afterElements.push({
      ...bEl,
      ...(carriedByFocus ? { x: moveX, y: moveY } : {}),
    });
  }
  if (Array.isArray(liveSceneSnapshot?.activeUtility)) {
    for (const au of liveSceneSnapshot.activeUtility.slice(0, 6)) {
      if (!au || (au.kind !== 'smoke' && au.kind !== 'molotov' && au.kind !== 'flash' && au.kind !== 'he')) continue;
      const uEl = {
        type: au.kind,
        x: clampBoardCoord(au.radarX, smokeX),
        y: clampBoardCoord(au.radarY, smokeY),
        level: au.level || level,
      };
      beforeElements.push({ ...uEl });
      if (code !== 'WASTED_UTILITY_CLUSTER') {
        afterElements.push({ ...uEl });
      }
    }
  }

  return {
    stratDraft: {
      map: `de_${mapSlug}`,
      mapSlug,
      slug: mapSlug,
      side: focusSide,
      title,
      notes,
      summary: notes,
      elements: afterElements,
      beforeElements,
      isCoachDraft: true,
      compareMode: 'overlay',
      ...(liveSceneSnapshot ? { sceneSnapshot: liveSceneSnapshot } : {}),
      sourceContext: {
        source_page: 'mistakes',
        matchId: matchObj?.isClubMatch ? (matchObj.clubMatchId || matchObj.id || '') : (matchObj?.id || ''),
        roundNumber: roundNum ?? undefined,
        tick: rawTick ?? undefined,
        sec: mistake.sec != null && Number.isFinite(Number(mistake.sec)) ? Math.round(Number(mistake.sec) * 10) / 10 : undefined,
        mistakeCode: code || undefined,
        callout: callout || undefined,
        focusPlayerId: focusPid || undefined,
        teamSide: focusSide,
      },
    },
    momentSeed: {
      id: mistake.event_id || mistake.id || `mk_${roundNum ?? 0}_${code}`,
      roundNumber: roundNum ?? undefined,
      round_number: roundNum ?? undefined,
      tick: rawTick ?? undefined,
      time_sec: mistake.sec ?? undefined,
      mistakeCode: code || undefined,
      callout: callout || undefined,
      teamSide: focusSide,
      level,
      focusPlayerId: focusPid || undefined,
      focus_player_id: focusPid || undefined,
      players: replayPlayers,
      radar_position: { radar_x: anchorX, radar_y: anchorY, level },
      ...(liveSceneSnapshot ? { sceneSnapshot: liveSceneSnapshot } : {}),
    },
  };
}
