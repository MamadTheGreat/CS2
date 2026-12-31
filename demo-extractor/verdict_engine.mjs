/* MatchMind CS2 v7.0 — Pure Shared Verdict Engine Core (Phase 3 · Action 3.1.2)
 * Zero-AI, zero-import, zero Express/Sheets/Firestore dependency.
 * Single source of truth consumed by both `demo-extractor/node_pipeline.mjs` (extraction-time
 * verdicts & critical_moments alignment) and `server/services/demo-insights/mistakes.js`.
 *
 * Produces schema-strict mistakeRecord / verdictRecord / verdictsCollection objects matching
 * cs2-ai-overview.schema.json and cs2-ai-deep.schema.json (additionalProperties: false).
 */

export const VERDICT_ENGINE_VERSION = '7.0.0';

export const VERDICT_POLARITIES = Object.freeze(['mistake', 'good_play']);
export const VERDICT_SCOPES = Object.freeze(['player', 'team']);
export const VERDICT_CONFIDENCES = Object.freeze(['high', 'medium', 'low']);

const VALID_POLARITIES_SET = new Set(VERDICT_POLARITIES);
const VALID_SCOPES_SET = new Set(VERDICT_SCOPES);
const VALID_CONFIDENCES_SET = new Set(VERDICT_CONFIDENCES);
const VALID_SEVERITIES_SET = new Set(['high', 'medium', 'low']);
const POLARITY_ORDER = Object.freeze({ mistake: 0, good_play: 1 });
const DEFAULT_IMPACT_BY_SEVERITY = Object.freeze({ high: 75, medium: 55, low: 35 });

export const MISTAKE_CODES = Object.freeze([
  'CAUGHT_WITH_UTILITY',
  'FATAL_TEAM_FLASH',
  'UNTRADED_EARLY_DEATH',
  'WASTED_UTILITY_CLUSTER',
  'TEAM_DAMAGE_EXCESS',
  'EXPOSED_BOMB_PLANT',
  'LATE_RETAKE_NO_TIME',
  'REPEATED_ZONE_DEATH',
]);

export const V7_INDIVIDUAL_VERDICT_CODES = Object.freeze([
  'UNTRADED_ISOLATED_DEATH',
  'MISSED_TRADE_OPPORTUNITY',
  'POST_PLANT_OVERPEEK',
]);

export const V7_UTILITY_VERDICT_CODES = Object.freeze([
  'DIED_WITH_UNUSED_UTILITY',
  'TEAM_FLASH_COSTED_DEATH',
]);

export const V7_TEAM_VERDICT_CODES = Object.freeze([
  'MAN_ADVANTAGE_THROWN',
  'ANTI_ECO_UPSET_COLLAPSE',
  'MULTI_DEATH_CLUSTER',
  'STALLED_LATE_EXECUTE',
]);

export const V7_GOOD_PLAY_CODES = Object.freeze([
  'KEY_OPENING_IMPACT',
  'CLEAN_TRADE_EXECUTION',
  'CLUTCH_CONVERSION',
  'HIGH_IMPACT_UTILITY_PLAY',
  'DISCIPLINED_TEAM_CONVERSION',
]);

export const V7_VERDICT_THRESHOLDS = Object.freeze({
  isolatedDeathMaxSec: 45.0,
  missedTradeMaxMeters: 14.0,
  missedTradeNavMaxMeters: 16.0,
  missedTradeNavMaxTravelSec: 3.2,
  sameDeckMaxDzUnits: 130,
  postPlantOverpeekMinBombTimeSec: 12.0,
  postPlantOffSiteDistUnits: 450,
  repeatedZoneConsecutiveRounds: 3,
  caughtWithUtilityMinElapsedSec: 3.0,
  unusedUtilityMinElapsedSec: 25.0,
  unusedUtilityHighCount: 3,
  unusedUtilityMinValue: 700,
  unusedUtilityHighValue: 900,
  wastedUtilityRoundMinCount: 2,
  wastedUtilitySelfBlindMinSec: 1.5,
  wastedUtilityTeamBlindMinSec: 1.5,
  wastedUtilityTeamDamageMin: 25,
  teamFlashCostedDeathMinSec: 1.5,
  teamFlashCostedDeathWindowSec: 3.5,
  antiEcoEquipDiffMin: 1800,
  multiDeathClusterMinCount: 3,
  multiDeathClusterWindowSec: 5.0,
  multiDeathClusterRadiusUnits: 750,
  stalledExecuteMinElapsedSec: 85.0,
  stalledExecuteEarlyWipeSec: 30.0,
  stalledExecuteEarlyWipeMinDeaths: 3,
  keyOpeningMinSwingPct: 15.0,
  cleanTradeMaxSec: 3.0,
  highImpactUtilityMinScore: 78,
  disciplinedPostPlantMaxDeaths: 1,
});

const LEGACY_MISTAKE_BILINGUAL = Object.freeze({
  CAUGHT_WITH_UTILITY: Object.freeze({
    summary_fa: 'مرگ هنگام در دست داشتن یوتیلیتی یا چاقو در موقعیت قابل‌درگیری',
    summary_en: 'Killed while holding utility or knife in an exposed position',
    drill_hint_fa: 'قبل از پیک یا چرخیدن زاویه، سلاح اصلی را آماده نگه دار و یوتیلیتی را از پشت کاور بینداز.',
    drill_hint_en: 'Throw utility from safe cover and switch back to your primary weapon before peeking.',
  }),
  FATAL_TEAM_FLASH: Object.freeze({
    summary_fa: 'فلش روی هم‌تیمی که بلافاصله به مرگ او منجر شد',
    summary_en: 'Team flash that directly preceded a teammate death',
    drill_hint_fa: 'قبل از انداختن فلش پشتیبانی، هم‌تیمی را خبر کن و پاپ‌فلش پشت سر او بزن.',
    drill_hint_en: 'Call your flash before throwing and use pop-flashes behind your entry teammate.',
  }),
  UNTRADED_EARLY_DEATH: Object.freeze({
    summary_fa: 'مرگ زودهنگام بدون امکان تِرید توسط هم‌تیمی',
    summary_en: 'Early death without teammate trade coverage',
    drill_hint_fa: 'با فاصلهٔ قابل‌ترید از هم‌تیمی بازی کن و بدون پوشش زودتر از موعد دوئل باز نکن.',
    drill_hint_en: 'Space within trade distance of a teammate before taking early duels.',
  }),
  UNTRADED_ISOLATED_DEATH: Object.freeze({
    summary_fa: 'مرگ ایزوله در فاز اولیه یا میانی راند بدون هم‌تیمی پشتیبان برای تِرید',
    summary_en: 'Isolated early or mid-round death with no teammate in trade range',
    drill_hint_fa: 'پیش از باز کردن دوئل در ۴۵ ثانیهٔ ابتدایی راند، حضور هم‌تیمی هم‌طبقه در شعاع پشتیبانی را هماهنگ کن.',
    drill_hint_en: 'Coordinate a same-level support teammate before taking duels in the first 45s of the round.',
  }),
  MISSED_TRADE_OPPORTUNITY: Object.freeze({
    summary_fa: 'فرصت تِریدِ ازدست‌رفته با وجود حضور هم‌تیمی نزدیک و هم‌طبقه',
    summary_en: 'Missed trade opportunity despite a close same-deck teammate',
    drill_hint_fa: 'وقتی یار پیش‌رو در فاصلهٔ ۱۴ متری درگیر می‌شود، بلافاصله برای ریفرگ هم‌زمان آماده بمان.',
    drill_hint_en: 'When an entry teammate engages within 14m on the same level, swing immediately for the refrag.',
  }),
  POST_PLANT_OVERPEEK: Object.freeze({
    summary_fa: 'پیک بی‌دلیل پس از پلنت در شرایط برتری یا برابری عددی و باخت راند',
    summary_en: 'Unnecessary post-plant overpeek while even or up in numbers before losing the round',
    drill_hint_fa: 'پس از پلنت با برتری عددی و زمان کافی بمب، عقب بکش و با کراس‌فایر دفاع کن نه دوئل تکی.',
    drill_hint_en: 'After planting with numbers and >12s left, hold defensive crossfires instead of taking solo peeks.',
  }),
  WASTED_UTILITY_CLUSTER: Object.freeze({
    summary_fa: 'الگوی تکرارشونده از پرتاب‌های بی‌اثر یا سوختن یوتیلیتی',
    summary_en: 'Repeated ineffective or wasted utility throws',
    drill_hint_fa: 'پیش از پرتاب مولو و نارنجک، اسموک فعال را چک کن و لاین‌آپ‌های پایه را تمرین کن.',
    drill_hint_en: 'Check active smokes before molotov throws and drill standard lineup timing.',
  }),
  DIED_WITH_UNUSED_UTILITY: Object.freeze({
    summary_fa: 'مرگ پس از گذشت زمان کافی از راند با یوتیلیتی خرج‌نشده در اینونتوری',
    summary_en: 'Died well into the round with significant unused utility left in inventory',
    drill_hint_fa: 'پیش از باز کردن دوئل در فاز میانی راند، یوتیلیتی کلیدی را برای کنترل فضا یا پشتیبانی مصرف کن.',
    drill_hint_en: 'Spend key utility to take space or stall pushes before committing to mid-round duels.',
  }),
  TEAM_FLASH_COSTED_DEATH: Object.freeze({
    summary_fa: 'فلش هم‌تیمی که بلافاصله منجر به کور شدن شدید و مرگ او شد',
    summary_en: 'Teammate flash that blinded a live ally >=1.5s right before their death',
    drill_hint_fa: 'پیش از پرتاب فلش پشتیبانی هماهنگ کن و از پاپ‌فلش پشت سر هم‌تیمی استفاده کن.',
    drill_hint_en: 'Call support flashes ahead of time and bounce pop-flashes behind your entry teammate.',
  }),
  MAN_ADVANTAGE_THROWN: Object.freeze({
    summary_fa: 'از دست دادن راند پس از رسیدن به برتری عددی تیمی',
    summary_en: 'Round lost after reaching a clear team man advantage',
    drill_hint_fa: 'پس از گرفتن برتری عددی، دوئل تکی را متوقف کن و با کراس‌فایر و بازی گروهی راند را ببند.',
    drill_hint_en: 'Once up in numbers, stop taking isolated duels and close out rounds with crossfires.',
  }),
  ANTI_ECO_UPSET_COLLAPSE: Object.freeze({
    summary_fa: 'باخت راند ضد-اکو در شرایط برتری تجهیزاتی واضح نسبت به حریف',
    summary_en: 'Lost an anti-eco round despite a decisive equipment advantage',
    drill_hint_fa: 'در راند ضد-اکو فاصله را حفظ کن، با یوتیلیتی ورودها را ببند و تکی راش نده.',
    drill_hint_en: 'Hold long angles in anti-ecos, use utility to slow rushes, and avoid gifting rifles solo.',
  }),
  MULTI_DEATH_CLUSTER: Object.freeze({
    summary_fa: 'فروپاشی سریع چندنفرهٔ تیم در یک فاصلهٔ نزدیک و هم‌طبقه بدون تِرید',
    summary_en: 'Rapid multi-player untraded death cluster in close same-level proximity',
    drill_hint_fa: 'فاصله‌گذاری تیمی را هنگام ورود یا دفاع رعایت کن و با فلش ضداسپری زوایا را چک کن.',
    drill_hint_en: 'Keep proper spacing on executes and holds to avoid multi-kills from a single spray or flash.',
  }),
  STALLED_LATE_EXECUTE: Object.freeze({
    summary_fa: 'تأخیر در اجرای حملهٔ تیم T بدون پلنت یا ورود قطعی تا ثانیهٔ ۸۵ راند',
    summary_en: 'T-side execute stalled without a plant or site entry before 85s elapsed',
    drill_hint_fa: 'زمانی مشخص برای تصمیم نهایی حمله تعیین کن تا تیم زیر فشار تایمر و ریتیک اجباری گیر نکند.',
    drill_hint_en: 'Set a clear execute deadline so the team avoids late forced hits with <30s remaining.',
  }),
  KEY_OPENING_IMPACT: Object.freeze({
    summary_fa: 'کیل اول تعیین‌کننده در شرایط برابری خرید یا ضعف تجهیزاتی با برد راند',
    summary_en: 'Decisive opening kill on even or lower buy that swung and won the round',
    drill_hint_fa: 'همین الگوی زمان‌بندی و زاویه‌گیری ورود اول را در راندهای مشابه حفظ کن.',
    drill_hint_en: 'Repeat this opening timing and angle discipline in comparable gun rounds.',
  }),
  CLEAN_TRADE_EXECUTION: Object.freeze({
    summary_fa: 'تِرید سریع ظرف ۳ ثانیه که تعادل یا برتری عددی تیم را برگرداند',
    summary_en: 'Fast refrag within 3s that restored parity or man advantage for the team',
    drill_hint_fa: 'همین فاصلهٔ پشتیبانی و واکنش سریع پس از مرگ هم‌تیمی را ادامه بده.',
    drill_hint_en: 'Keep maintaining tight trade spacing and instant refrag commitment.',
  }),
  CLUTCH_CONVERSION: Object.freeze({
    summary_fa: 'پیروزی در موقعیت کلاچ با حفظ خونسردی و انتخاب دوئل‌های جداگانه',
    summary_en: 'Converted a clutch situation by isolating duels under pressure',
    drill_hint_fa: 'استفاده از زمان بمب و تفکیک دوئل‌ها در موقعیت کلاچ عالی بود.',
    drill_hint_en: 'Great clock management and duel isolation under clutch pressure.',
  }),
  HIGH_IMPACT_UTILITY_PLAY: Object.freeze({
    summary_fa: 'پرتاب یوتیلیتی پربازده با اثر مستقیم تأییدشده در مدل ترکیبی',
    summary_en: 'High-impact utility throw with confirmed direct impact',
    drill_hint_fa: 'این لاین‌آپ و زمان‌بندی را در چرخش‌های مشابه تکرار کن.',
    drill_hint_en: 'Keep reusing this utility timing and lineup in matching setups.',
  }),
  DISCIPLINED_TEAM_CONVERSION: Object.freeze({
    summary_fa: 'بستن منظم و هماهنگ راند در پس‌ازپلنت، ریتیک یا برد اکو',
    summary_en: 'Disciplined team round conversion via post-plant, coordinated retake, or eco upset',
    drill_hint_fa: 'همین ساختار گروهی و نظم تاکتیکی را در راندهای کلیدی حفظ کنید.',
    drill_hint_en: 'Maintain this coordinated team structure when closing key rounds.',
  }),
  TEAM_DAMAGE_EXCESS: Object.freeze({
    summary_fa: 'آسیب بیش از حد به هم‌تیمی در طول راند یا مسابقه',
    summary_en: 'Excessive friendly fire damage in a round or across the match',
    drill_hint_fa: 'در اجرای مشترک مراقب مسیر حرکت هم‌تیمی‌ها هنگام نارنجک و اسپری باش.',
    drill_hint_en: 'Track teammate positions before throwing HE/molotovs or spraying through chokepoints.',
  }),
  EXPOSED_BOMB_PLANT: Object.freeze({
    summary_fa: 'کشته‌شدن حین یا بلافاصله پس از پلنت بدون پوشش اسموک',
    summary_en: 'Killed during or right after planting with no smoke cover',
    drill_hint_fa: 'پیش از پلنت زاویه‌های خطر را با اسموک ببند یا با پوشش فعال هم‌تیمی پلنت کن.',
    drill_hint_en: 'Smoke key sightlines or confirm teammate crossfire before planting the bomb.',
  }),
  LATE_RETAKE_NO_TIME: Object.freeze({
    summary_fa: 'از دست دادن فرصت دیفیوز به‌دلیل تأخیر در ریتیک',
    summary_en: 'Missed defuse opportunity due to late retake timing',
    drill_hint_fa: 'زمان باقی‌ماندهٔ بمب و داشتن کیت را زودتر بسنج؛ یا بموقع ریتیک کن یا سیو منظم.',
    drill_hint_en: 'Check bomb timer and kit status earlier to commit on time or save cleanly.',
  }),
  REPEATED_ZONE_DEATH: Object.freeze({
    summary_fa: 'مرگ تکراری در یک نقطه با نرخ برد پایین در دوئل‌ها',
    summary_en: 'Repeated deaths in the same zone with low duel win rate',
    drill_hint_fa: 'زمان‌بندی و موقعیت دفاع یا ورود در آن زون را عوض کن و با یوتیلیتی کمک بگیر.',
    drill_hint_en: 'Vary your angle/timing in that zone and pair contests with utility support.',
  }),
});

export const MISTAKE_DEFINITIONS = Object.freeze({
  CAUGHT_WITH_UTILITY: Object.freeze({
    severity: 'high',
    category: 'positioning',
    suggestion_key: 'mistakeSuggestCaughtWithUtility',
  }),
  FATAL_TEAM_FLASH: Object.freeze({
    severity: 'high',
    category: 'utility',
    suggestion_key: 'mistakeSuggestFatalTeamFlash',
  }),
  UNTRADED_EARLY_DEATH: Object.freeze({
    severity: 'high',
    category: 'positioning',
    suggestion_key: 'mistakeSuggestUntradedEarlyDeath',
  }),
  WASTED_UTILITY_CLUSTER: Object.freeze({
    severity: 'medium',
    category: 'utility',
    suggestion_key: 'mistakeSuggestWastedUtilityCluster',
  }),
  TEAM_DAMAGE_EXCESS: Object.freeze({
    severity: 'medium',
    category: 'discipline',
    suggestion_key: 'mistakeSuggestTeamDamageExcess',
  }),
  EXPOSED_BOMB_PLANT: Object.freeze({
    severity: 'medium',
    category: 'objective',
    suggestion_key: 'mistakeSuggestExposedBombPlant',
  }),
  LATE_RETAKE_NO_TIME: Object.freeze({
    severity: 'low',
    category: 'timing',
    suggestion_key: 'mistakeSuggestLateRetakeNoTime',
  }),
  REPEATED_ZONE_DEATH: Object.freeze({
    severity: 'low',
    category: 'positioning',
    suggestion_key: 'mistakeSuggestRepeatedZoneDeath',
  }),
});

const V7_VERDICT_META = Object.freeze({
  UNTRADED_ISOLATED_DEATH: Object.freeze({ category: 'trade', severity: 'high' }),
  MISSED_TRADE_OPPORTUNITY: Object.freeze({ category: 'trade', severity: 'high' }),
  POST_PLANT_OVERPEEK: Object.freeze({ category: 'positioning', severity: 'high' }),
  REPEATED_ZONE_DEATH: Object.freeze({ category: 'positioning', severity: 'medium' }),
  DIED_WITH_UNUSED_UTILITY: Object.freeze({ category: 'utility', severity: 'medium' }),
  TEAM_FLASH_COSTED_DEATH: Object.freeze({ category: 'utility', severity: 'high' }),
  MAN_ADVANTAGE_THROWN: Object.freeze({ category: 'teamplay', severity: 'high' }),
  ANTI_ECO_UPSET_COLLAPSE: Object.freeze({ category: 'economy', severity: 'high' }),
  MULTI_DEATH_CLUSTER: Object.freeze({ category: 'teamplay', severity: 'high' }),
  STALLED_LATE_EXECUTE: Object.freeze({ category: 'timing', severity: 'medium' }),
  KEY_OPENING_IMPACT: Object.freeze({ category: 'mechanics', severity: 'high' }),
  CLEAN_TRADE_EXECUTION: Object.freeze({ category: 'trade', severity: 'high' }),
  CLUTCH_CONVERSION: Object.freeze({ category: 'clutch', severity: 'high' }),
  HIGH_IMPACT_UTILITY_PLAY: Object.freeze({ category: 'utility', severity: 'high' }),
  DISCIPLINED_TEAM_CONVERSION: Object.freeze({ category: 'teamplay', severity: 'high' }),
});

export const MISTAKE_THRESHOLDS = Object.freeze({
  caughtUtilityMaxTicks: 32,
  fatalTeamFlashMinSec: 1.5,
  fatalTeamFlashDeathWindowSec: 4.0,
  earlyDeathMaxSec: 20.0,
  tradeWindowSec: 5.0,
  wastedMidairMolotovCount: 2,
  wastedHeOrFlashCount: 3,
  smokeRadiusUnits: 144,
  smokeDurationSec: 18.0,
  exposedPlantSmokeRadiusUnits: 190,
  exposedPlantDeathWindowSec: 2.0,
  teamDamageRoundThreshold: 40,
  teamDamageMatchThreshold: 80,
  bombTimerSec: 40.0,
  defuseKitSec: 5.0,
  defuseNoKitSec: 10.0,
  lateRetakeQuietWindowSec: 5.0,
  repeatedZoneMinDeaths: 3,
  repeatedZoneMaxWinPct: 25,
  defaultRoundTimeSec: 115.0,
  desperationPlantTimeSec: 8.0,
});

const SEVERITY_ORDER = Object.freeze({ high: 0, medium: 1, low: 2 });

const UTILITY_OR_KNIFE_TOKENS = Object.freeze([
  'knife',
  'bayonet',
  'karambit',
  'daggers',
  'fists',
  'melee',
  'flashbang',
  'smokegrenade',
  'smoke',
  'hegrenade',
  'molotov',
  'incgrenade',
  'incendiary',
  'decoy',
  'c4',
]);

const VALID_CODES_SET = new Set(MISTAKE_CODES);

function finiteNum(val) {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

function normalizeToken(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^weapon_/, '');
}

function isUtilityOrKnifeWeapon(rawWeapon) {
  const token = normalizeToken(rawWeapon);
  if (!token) return false;
  if (UTILITY_OR_KNIFE_TOKENS.includes(token)) return true;
  if (token.startsWith('knife_')) return true;
  if (token.includes('knife') || token.includes('bayonet') || token.includes('karambit')) return true;
  return false;
}

function isMolotovOrInc(rawType) {
  const t = normalizeToken(rawType);
  return t === 'molotov' || t === 'incgrenade' || t === 'incendiary' || t === 'inferno';
}

function isSmokeType(rawType) {
  const t = normalizeToken(rawType);
  return t === 'smokegrenade' || t === 'smoke';
}

function isHeOrFlashType(rawType) {
  const t = normalizeToken(rawType);
  return t === 'hegrenade' || t === 'flashbang';
}

function normalizePlayerId(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  if (!s) return null;
  return s.startsWith('steam:') ? s : `steam:${s}`;
}

function normalizeSide(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toUpperCase();
  if (s === 'CT' || s === '3' || s === 'COUNTERTERRORIST' || s === 'COUNTER-TERRORIST') return 'CT';
  if (s === 'T' || s === '2' || s === 'TERRORIST') return 'T';
  return null;
}

function normalizeCallout(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'unknown') return null;
  return trimmed;
}

function sanitizeRadarPos(pos) {
  if (!pos || typeof pos !== 'object') return null;
  const rx = finiteNum(pos.radar_x ?? pos.x);
  const ry = finiteNum(pos.radar_y ?? pos.y);
  if (rx == null || ry == null) return null;
  const out = {
    radar_x: Math.max(0, Math.min(1024, round1(rx))),
    radar_y: Math.max(0, Math.min(1024, round1(ry))),
  };
  const lvl = pos.level !== undefined ? pos.level : pos.layer;
  if (lvl === 'upper' || lvl === 'lower' || lvl === null) {
    out.level = lvl;
  }
  return out;
}

function worldDist2D(a, b) {
  if (!a || !b) return null;
  const ax = finiteNum(a.x);
  const ay = finiteNum(a.y);
  const bx = finiteNum(b.x);
  const by = finiteNum(b.y);
  if (ax == null || ay == null || bx == null || by == null) return null;
  return Math.hypot(ax - bx, ay - by);
}

function isSameTeamByLookup(pidA, sideA, pidB, sideB, playerTeamMap) {
  if (!pidA || !pidB) return false;
  if (pidA === pidB) return false;
  const tA = playerTeamMap.get(pidA) || null;
  const tB = playerTeamMap.get(pidB) || null;
  if (tA && tB) return tA === tB;
  const sA = normalizeSide(sideA);
  const sB = normalizeSide(sideB);
  return Boolean(sA && sB && sA === sB);
}

function isKnifeOrWarmupRound(dr) {
  if (!dr || typeof dr !== 'object') return true;
  if (dr.phase === 'knife' || dr.phase === 'warmup') return true;
  if (dr.is_knife_round === true || dr.is_warmup === true) return true;
  return false;
}

function resolveSnapshotActiveWeaponNearTick(dr, playerId, targetTick, maxTicks) {
  const snaps = dr?.snapshots_by_player;
  if (!snaps || typeof snaps !== 'object' || targetTick == null) return null;
  const rawPid = String(playerId || '').trim();
  const barePid = rawPid.replace(/^steam:/i, '');
  let playerData = null;
  if (Array.isArray(snaps)) {
    playerData = snaps.find((ps) => {
      if (!ps || typeof ps !== 'object') return false;
      const pid = String(ps.player_id || ps.steam_id || '').trim();
      return pid === rawPid || pid === barePid || pid.replace(/^steam:/i, '') === barePid;
    }) || null;
  } else {
    playerData = snaps[rawPid] || snaps[barePid] || null;
  }
  if (!playerData) return null;
  const cols = Array.isArray(playerData.columns)
    ? playerData.columns
    : (Array.isArray(dr.snapshot_columns) ? dr.snapshot_columns : null);
  const rows = Array.isArray(playerData.rows)
    ? playerData.rows
    : (Array.isArray(playerData) ? playerData : null);
  if (!rows || !rows.length || !cols || !cols.length) return null;
  const tickIdx = cols.indexOf('tick');
  const weaponIdx = cols.indexOf('active_weapon');
  const aliveIdx = cols.indexOf('alive');
  if (tickIdx < 0 || weaponIdx < 0) return null;

  let bestRow = null;
  let bestDelta = Infinity;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const rt = finiteNum(row[tickIdx]);
    if (rt == null) continue;
    const delta = targetTick - rt;
    if (delta < 0 || delta > maxTicks) continue;
    if (aliveIdx >= 0 && Number(row[aliveIdx]) === 0) continue;
    if (delta < bestDelta) {
      bestDelta = delta;
      bestRow = row;
    }
  }
  if (!bestRow) return null;
  const w = bestRow[weaponIdx];
  return (typeof w === 'string' && w.trim()) ? w.trim() : null;
}

export function normalizeBuyTier(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!s || s === 'unknown' || s === 'none') return null;
  if (s === 'pistol' || s === 'pistol_round') return 'pistol';
  if (s === 'eco' || s === 'save' || s === 'full_eco') return 'eco';
  if (s === 'force' || s === 'force_buy' || s === 'semi_buy') return 'force';
  if (s === 'half' || s === 'half_buy' || s === 'light_buy') return 'half';
  if (s === 'full' || s === 'full_buy' || s === 'rifle' || s === 'gun_round') return 'full_buy';
  return null;
}

function resolveTeamBuyTier(dr, teamId) {
  if (!dr?.economy) return null;
  const buyCats = dr.economy.team_buy_categories;
  if (teamId && buyCats && typeof buyCats === 'object' && buyCats[teamId] != null) {
    return normalizeBuyTier(buyCats[teamId]);
  }
  if (dr.economy.buy_tier != null) {
    return normalizeBuyTier(dr.economy.buy_tier);
  }
  return null;
}

function isVictimTeamEcoOrSave(dr, victimTeamId) {
  const tier = resolveTeamBuyTier(dr, victimTeamId);
  return tier === 'eco' || tier === 'pistol';
}

function sanitizeRoundContext(ctx) {
  if (!ctx || typeof ctx !== 'object') return null;
  const buyTier = normalizeBuyTier(ctx.buy_tier);
  const rawDiff = finiteNum(ctx.man_diff);
  const manDiff = rawDiff != null ? Math.max(-5, Math.min(5, Math.round(rawDiff))) : null;
  const phase = (ctx.phase === 'pre_plant' || ctx.phase === 'post_plant' || ctx.phase === 'retake')
    ? ctx.phase
    : null;
  const rawTimeLeft = finiteNum(ctx.time_left_sec);
  const timeLeftSec = rawTimeLeft != null && rawTimeLeft >= 0 ? round1(rawTimeLeft) : null;
  const tradeableWindow = typeof ctx.tradeable_window === 'boolean' ? ctx.tradeable_window : null;
  const contextTags = Array.isArray(ctx.context_tags)
    ? Array.from(new Set(ctx.context_tags.map((t) => String(t || '').trim()).filter(Boolean)))
    : [];
  const out = {
    buy_tier: buyTier,
    man_diff: manDiff,
    phase,
    time_left_sec: timeLeftSec,
    tradeable_window: tradeableWindow,
  };
  if (contextTags.length) out.context_tags = contextTags;
  return out;
}

function computeAliveCountsBeforeTick(tick, side, killEvents, rosterCounts, inclusive = false) {
  if (!side || !rosterCounts || rosterCounts.CT < 2 || rosterCounts.T < 2) return null;
  if (tick == null) return null;
  const deadCT = new Set();
  const deadT = new Set();
  for (const kEv of killEvents) {
    const kt = finiteNum(kEv.tick);
    if (kt == null) continue;
    if (inclusive ? kt > tick : kt >= tick) continue;
    const vSide = kEv._vicSide;
    const vId = kEv._vicId;
    if (!vId) continue;
    if (vSide === 'CT') deadCT.add(vId);
    else if (vSide === 'T') deadT.add(vId);
  }
  const aliveCT = Math.max(0, rosterCounts.CT - deadCT.size);
  const aliveT = Math.max(0, rosterCounts.T - deadT.size);
  const ownAlive = side === 'CT' ? aliveCT : aliveT;
  const enemyAlive = side === 'CT' ? aliveT : aliveCT;
  return { ownAlive, enemyAlive, manDiff: Math.max(-5, Math.min(5, ownAlive - enemyAlive)) };
}

export function buildMistakeRoundContext({
  dr = null,
  teamId = null,
  side = null,
  tick = null,
  liveStartTick = null,
  plantTick = null,
  tickRate = 64,
  manDiff = null,
  tradeableWindow = null,
  contextTags = [],
} = {}) {
  const buyTier = resolveTeamBuyTier(dr, teamId);
  let phase = null;
  let timeLeftSec = null;
  const roundTimeSec = finiteNum(dr?.boundaries?.round_time_sec) > 0
    ? Number(dr.boundaries.round_time_sec)
    : MISTAKE_THRESHOLDS.defaultRoundTimeSec;

  if (tick != null) {
    if (plantTick != null && tick >= plantTick) {
      phase = side === 'CT' ? 'retake' : (side === 'T' ? 'post_plant' : 'post_plant');
      timeLeftSec = Math.max(0, round1(MISTAKE_THRESHOLDS.bombTimerSec - (tick - plantTick) / tickRate));
    } else {
      phase = 'pre_plant';
      if (liveStartTick != null && tick >= liveStartTick) {
        timeLeftSec = Math.max(0, round1(roundTimeSec - (tick - liveStartTick) / tickRate));
      }
    }
  }

  return sanitizeRoundContext({
    buy_tier: buyTier,
    man_diff: manDiff,
    phase,
    time_left_sec: timeLeftSec,
    tradeable_window: tradeableWindow,
    context_tags: contextTags,
  });
}

function createMistakeId(code, roundNumber, playerId, index) {
  const rPart = roundNumber != null ? `r${roundNumber}` : 'match';
  const pPart = playerId ? String(playerId).replace(/[^a-zA-Z0-9_-]/g, '') : 'unknown';
  return `mst_${rPart}_${pPart}_${code.toLowerCase()}_${index}`;
}

export function createMistakeRecord(input = {}, fallbackIndex = 1) {
  const code = String(input.code || '').trim().toUpperCase();
  if (!VALID_CODES_SET.has(code)) {
    throw new Error(`Invalid mistake code: ${code}`);
  }
  const def = MISTAKE_DEFINITIONS[code];
  const severity = (input.severity === 'high' || input.severity === 'medium' || input.severity === 'low')
    ? input.severity
    : def.severity;
  const rawRoundNum = finiteNum(input.round_number);
  const roundNumber = rawRoundNum != null && rawRoundNum >= 1 ? Math.round(rawRoundNum) : null;
  const tickVal = finiteNum(input.tick);
  const tick = tickVal != null && tickVal >= 0 ? Math.round(tickVal) : null;
  const eventIds = Array.from(
    new Set(
      (Array.isArray(input.event_ids) ? input.event_ids : [])
        .map((id) => (id == null ? '' : String(id).trim()))
        .filter(Boolean)
    )
  );
  const playerId = input.player_id ? normalizePlayerId(input.player_id) : null;
  const metricVal = finiteNum(input.metric_value);
  const record = {
    mistake_id: input.mistake_id ? String(input.mistake_id) : createMistakeId(code, roundNumber, playerId, fallbackIndex),
    player_id: playerId,
    team_id: input.team_id ? String(input.team_id) : null,
    side: normalizeSide(input.side),
    round_id: input.round_id ? String(input.round_id) : null,
    round_number: roundNumber,
    code,
    category: input.category ? String(input.category) : def.category,
    severity,
    area_callout: normalizeCallout(input.area_callout),
    radar_position: sanitizeRadarPos(input.radar_position),
    tick,
    event_ids: eventIds,
    weapon_id: input.weapon_id ? String(input.weapon_id) : null,
    metric_value: metricVal != null ? round2(metricVal) : null,
    suggestion_key: input.suggestion_key ? String(input.suggestion_key) : def.suggestion_key,
    detail: input.detail ? String(input.detail) : null,
  };
  if (input.round_context !== undefined) {
    record.round_context = sanitizeRoundContext(input.round_context);
  }
  return record;
}

function createVerdictId(code, polarity, roundNumber, playerId, tick, index) {
  const rPart = roundNumber != null ? `r${roundNumber}` : 'match';
  const polPart = polarity === 'good_play' ? 'g' : 'm';
  const pPart = playerId ? String(playerId).replace(/[^a-zA-Z0-9_-]/g, '') : 'team';
  const tPart = tick != null ? String(Math.round(tick)) : String(index);
  return `${rPart}_${polPart}_${String(code || 'verdict').toLowerCase()}_${pPart}_${tPart}`;
}

function normalizeConfidence(raw, fallback = 'medium') {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_CONFIDENCES_SET.has(s) ? s : fallback;
}

function normalizeScope(raw, fallback = 'player') {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_SCOPES_SET.has(s) ? s : fallback;
}

function normalizePolarity(raw, fallback = 'mistake') {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_POLARITIES_SET.has(s) ? s : fallback;
}

function normalizeImpactScore(raw, severity = 'medium') {
  const n = finiteNum(raw);
  if (n != null) return Math.max(0, Math.min(100, round1(n)));
  return DEFAULT_IMPACT_BY_SEVERITY[severity] ?? 50;
}

function deriveLegacyMistakeConfidence(record) {
  if (!record || typeof record !== 'object') return 'medium';
  const code = record.code;
  const ctx = record.round_context || null;
  if (code === 'CAUGHT_WITH_UTILITY' || code === 'FATAL_TEAM_FLASH' || code === 'TEAM_DAMAGE_EXCESS') {
    return 'high';
  }
  if (code === 'UNTRADED_EARLY_DEATH') {
    if (ctx?.buy_tier === 'eco' || (ctx?.man_diff != null && ctx.man_diff <= -2)) return 'medium';
    return 'high';
  }
  if (code === 'EXPOSED_BOMB_PLANT') {
    return record.severity === 'low' ? 'medium' : 'high';
  }
  if (code === 'REPEATED_ZONE_DEATH') {
    const isZeroWin = typeof record.detail === 'string' && record.detail.includes('(0% duel win rate)');
    if (isZeroWin && finiteNum(record.metric_value) >= 3) return 'high';
    return 'medium';
  }
  return 'medium';
}

function buildPlayerNameLookup(deepDoc, overviewDoc) {
  const map = new Map();
  const sources = [
    ...(Array.isArray(overviewDoc?.players) ? overviewDoc.players : []),
    ...(Array.isArray(deepDoc?.players) ? deepDoc.players : []),
    ...(Array.isArray(deepDoc?.player_index) ? deepDoc.player_index : []),
  ];
  for (const p of sources) {
    const pid = normalizePlayerId(p?.player_id || p?.steamid);
    const name = typeof (p?.name || p?.player_name || p?.display_name) === 'string'
      ? String(p.name || p.player_name || p.display_name).trim()
      : '';
    if (pid && name && !map.has(pid)) {
      map.set(pid, name);
    }
  }
  return map;
}

function buildRoundLiveStartLookup(rounds = []) {
  const map = new Map();
  for (const dr of (Array.isArray(rounds) ? rounds : [])) {
    const rn = finiteNum(dr?.round_number);
    const ls = finiteNum(dr?.boundaries?.live_start_tick);
    if (rn != null && rn >= 1 && ls != null && ls >= 0) {
      map.set(Math.round(rn), ls);
    }
  }
  return map;
}

export function detectDemoCapabilities(deepDoc = null, overviewDoc = null) {
  const allRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
  const liveRounds = allRounds.filter((dr) => !isKnifeOrWarmupRound(dr));
  let hasDeathSnapshots = false;
  let hasThrowSnapshots = false;
  let hasModelCV2 = false;
  let hasV7Callouts = false;

  const ovModelVer = String(
    overviewDoc?.tactical_metrics?.utility_summary?.model_c_summary?.model_version
    || deepDoc?.utility_model_version
    || ''
  ).trim().toLowerCase();
  if (ovModelVer.startsWith('model_c_2')) {
    hasModelCV2 = true;
  }

  const deepVer = String(deepDoc?.verdict_engine_version || '').trim();
  if (deepVer.startsWith('7') || Boolean(deepDoc?.tactical_metadata?.map_tactics_version)) {
    hasV7Callouts = true;
  }

  for (const dr of liveRounds) {
    if (typeof dr?.callout_version === 'string' && dr.callout_version.trim().startsWith('7')) {
      hasV7Callouts = true;
    }
    const events = Array.isArray(dr?.events) ? dr.events : [];
    for (const ev of events) {
      if (!hasDeathSnapshots && ev?.type === 'kill') {
        const activeW = ev?.data?.victim_active_weapon;
        if (typeof activeW === 'string' && activeW.trim() !== '') {
          hasDeathSnapshots = true;
        }
      }
      if (!hasV7Callouts) {
        if (
          ev?.level === 'upper' || ev?.level === 'lower'
          || ev?.data?.victim_level === 'upper' || ev?.data?.victim_level === 'lower'
          || ev?.victim_radar_position?.layer === 'upper' || ev?.victim_radar_position?.layer === 'lower'
        ) {
          hasV7Callouts = true;
        }
      }
      if (hasDeathSnapshots && hasV7Callouts && hasThrowSnapshots && hasModelCV2) break;
    }

    const throws = Array.isArray(dr?.utility_throws) ? dr.utility_throws : [];
    for (const ut of throws) {
      if (!hasThrowSnapshots && ut?.throw_snapshot && typeof ut.throw_snapshot === 'object') {
        hasThrowSnapshots = true;
      }
      if (!hasModelCV2 && typeof ut?.utility_model_version === 'string' && ut.utility_model_version.trim().toLowerCase().startsWith('model_c_2')) {
        hasModelCV2 = true;
      }
      if (!hasV7Callouts && (ut?.end_level === 'upper' || ut?.end_level === 'lower')) {
        hasV7Callouts = true;
      }
      if (hasDeathSnapshots && hasThrowSnapshots && hasModelCV2 && hasV7Callouts) break;
    }
    if (hasDeathSnapshots && hasThrowSnapshots && hasModelCV2 && hasV7Callouts) break;
  }

  const isLegacyDemo = !(hasDeathSnapshots && hasThrowSnapshots && hasModelCV2);
  const recommendReupload = isLegacyDemo && liveRounds.length > 0;

  return {
    hasDeathSnapshots,
    hasThrowSnapshots,
    hasModelCV2,
    hasV7Callouts,
    is_legacy_demo: isLegacyDemo,
    recommend_reupload: recommendReupload,
    reupload_reason_code: recommendReupload ? 'legacy_v5_v6_partial_signals' : null,
  };
}

export function createVerdictRecord(input = {}, fallbackIndex = 1) {
  const code = String(input.code || '').trim().toUpperCase();
  if (!code) {
    throw new Error('Invalid verdict code: empty');
  }
  const polarity = normalizePolarity(input.polarity, 'mistake');
  const scope = normalizeScope(input.scope, input.player_id ? 'player' : 'team');
  const def = VALID_CODES_SET.has(code)
    ? MISTAKE_DEFINITIONS[code]
    : (V7_VERDICT_META[code] || null);
  const bi = (VALID_CODES_SET.has(code) || LEGACY_MISTAKE_BILINGUAL[code])
    ? LEGACY_MISTAKE_BILINGUAL[code]
    : null;
  const severity = VALID_SEVERITIES_SET.has(input.severity)
    ? input.severity
    : (def?.severity || 'medium');
  const rawRoundNum = finiteNum(input.round_number);
  const roundNumber = rawRoundNum != null && rawRoundNum >= 1 ? Math.round(rawRoundNum) : null;
  const tickVal = finiteNum(input.tick);
  const tick = tickVal != null && tickVal >= 0 ? Math.round(tickVal) : null;
  const elapsedVal = finiteNum(input.round_elapsed_sec);
  const roundElapsedSec = elapsedVal != null && elapsedVal >= 0 ? round1(elapsedVal) : null;
  const playerId = input.player_id ? normalizePlayerId(input.player_id) : null;
  const rawPlayerIds = Array.isArray(input.player_ids)
    ? input.player_ids.map((id) => normalizePlayerId(id)).filter(Boolean)
    : (playerId ? [playerId] : []);
  const playerIds = Array.from(new Set(rawPlayerIds));
  const eventIds = Array.from(
    new Set(
      (Array.isArray(input.event_ids) ? input.event_ids : [])
        .map((id) => (id == null ? '' : String(id).trim()))
        .filter(Boolean)
    )
  );
  const metricVal = finiteNum(input.metric_value);
  const confidence = normalizeConfidence(input.confidence, 'medium');
  const id = input.id
    ? String(input.id)
    : (input.mistake_id ? String(input.mistake_id) : createVerdictId(code, polarity, roundNumber, playerId, tick, fallbackIndex));
  const evidence = (input.evidence && typeof input.evidence === 'object')
    ? { ...input.evidence }
    : (polarity === 'mistake' && (eventIds.length || metricVal != null || input.weapon_id)
      ? {
          event_ids: eventIds,
          metric_value: metricVal != null ? round2(metricVal) : null,
          weapon_id: input.weapon_id ? String(input.weapon_id) : null,
        }
      : null);

  return {
    id,
    mistake_id: polarity === 'mistake'
      ? (input.mistake_id ? String(input.mistake_id) : id)
      : null,
    code,
    polarity,
    scope,
    confidence,
    severity,
    impact_score: normalizeImpactScore(input.impact_score, severity),
    category: input.category ? String(input.category) : (def?.category || null),
    round_id: input.round_id ? String(input.round_id) : null,
    round_number: roundNumber,
    tick,
    round_elapsed_sec: roundElapsedSec,
    player_id: playerId,
    player_ids: playerIds,
    player_name: input.player_name ? String(input.player_name).trim() : null,
    team_id: input.team_id ? String(input.team_id) : null,
    side: normalizeSide(input.side),
    area_callout: normalizeCallout(input.area_callout),
    radar_position: sanitizeRadarPos(input.radar_position),
    weapon_id: input.weapon_id ? String(input.weapon_id) : null,
    metric_value: metricVal != null ? round2(metricVal) : null,
    event_ids: eventIds,
    summary_fa: input.summary_fa != null ? String(input.summary_fa) : (bi?.summary_fa || null),
    summary_en: input.summary_en != null ? String(input.summary_en) : (bi?.summary_en || null),
    detail: input.detail ? String(input.detail) : null,
    suggestion_key: input.suggestion_key ? String(input.suggestion_key) : (def?.suggestion_key || null),
    drill_hint_fa: input.drill_hint_fa != null ? String(input.drill_hint_fa) : (bi?.drill_hint_fa || null),
    drill_hint_en: input.drill_hint_en != null ? String(input.drill_hint_en) : (bi?.drill_hint_en || null),
    evidence,
    round_context: input.round_context !== undefined ? sanitizeRoundContext(input.round_context) : null,
  };
}

function enrichMistakeRecord(record, context = {}, fallbackIndex = 1) {
  const { playerNames = null, liveStartByRound = null, tickRate = 64 } = context;
  const rn = record.round_number;
  const liveStartTick = (rn != null && liveStartByRound) ? liveStartByRound.get(rn) : null;
  const roundElapsedSec = (record.tick != null && liveStartTick != null && record.tick >= liveStartTick && tickRate > 0)
    ? round1((record.tick - liveStartTick) / tickRate)
    : null;
  const confidence = deriveLegacyMistakeConfidence(record);
  const playerName = (record.player_id && playerNames) ? (playerNames.get(record.player_id) || null) : null;
  const verdict = createVerdictRecord({
    ...record,
    id: record.mistake_id || undefined,
    polarity: 'mistake',
    scope: 'player',
    confidence,
    impact_score: normalizeImpactScore(record.impact_score, record.severity),
    round_elapsed_sec: roundElapsedSec,
    player_ids: record.player_id ? [record.player_id] : [],
    player_name: playerName,
  }, fallbackIndex);
  return {
    ...record,
    id: verdict.id,
    polarity: verdict.polarity,
    scope: verdict.scope,
    confidence: verdict.confidence,
    impact_score: verdict.impact_score,
    player_ids: verdict.player_ids,
    player_name: verdict.player_name,
    round_elapsed_sec: verdict.round_elapsed_sec,
    summary_fa: verdict.summary_fa,
    summary_en: verdict.summary_en,
    drill_hint_fa: verdict.drill_hint_fa,
    drill_hint_en: verdict.drill_hint_en,
    evidence: verdict.evidence,
  };
}

function sortVerdicts(list) {
  return [...list].sort((a, b) => {
    const ra = a.round_number != null ? a.round_number : 9999;
    const rb = b.round_number != null ? b.round_number : 9999;
    if (ra !== rb) return ra - rb;
    const ta = a.tick != null ? a.tick : Number.MAX_SAFE_INTEGER;
    const tb = b.tick != null ? b.tick : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    const pa = POLARITY_ORDER[a.polarity] ?? 9;
    const pb = POLARITY_ORDER[b.polarity] ?? 9;
    if (pa !== pb) return pa - pb;
    const sa = SEVERITY_ORDER[a.severity] ?? 9;
    const sb = SEVERITY_ORDER[b.severity] ?? 9;
    if (sa !== sb) return sa - sb;
    return String(a.code).localeCompare(String(b.code));
  });
}

export function summarizeMistakes(mistakes = [], options = {}) {
  const list = Array.isArray(mistakes) ? mistakes : [];
  const goodPlaysList = Array.isArray(options.goodPlays) ? options.goodPlays : [];
  const status = options.status || 'available';
  const limitation = options.limitation ?? null;
  const dataAvailability = options.dataAvailability ?? null;
  if (status === 'unavailable') {
    return {
      status: 'unavailable',
      total: null,
      total_mistakes: null,
      good_plays_total: null,
      high: null,
      medium: null,
      low: null,
      by_confidence: { high: null, medium: null, low: null },
      by_scope: { player: null, team: null },
      by_code: {},
      data_availability: dataAvailability,
      limitation: limitation || 'Required round event streams are unavailable for mistake analysis.',
    };
  }
  let high = 0;
  let medium = 0;
  let low = 0;
  let confHigh = 0;
  let confMedium = 0;
  let confLow = 0;
  let scopePlayer = 0;
  let scopeTeam = 0;
  let goodPlaysCount = 0;
  const byCode = {};
  const allowExtendedCodes = options.includeExtendedCodes === true;

  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    if (m.polarity === 'good_play') {
      goodPlaysCount += 1;
      continue;
    }
    if (!allowExtendedCodes && !VALID_CODES_SET.has(m.code)) continue;
    if (m.severity === 'high') high += 1;
    else if (m.severity === 'medium') medium += 1;
    else low += 1;

    const conf = normalizeConfidence(m.confidence, deriveLegacyMistakeConfidence(m));
    if (conf === 'high') confHigh += 1;
    else if (conf === 'medium') confMedium += 1;
    else confLow += 1;

    const sc = normalizeScope(m.scope, 'player');
    if (sc === 'team') scopeTeam += 1;
    else scopePlayer += 1;

    byCode[m.code] = (byCode[m.code] || 0) + 1;
  }

  for (const gp of goodPlaysList) {
    if (!gp || typeof gp !== 'object') continue;
    if (gp.polarity && gp.polarity !== 'good_play') continue;
    goodPlaysCount += 1;
  }

  const totalMistakes = high + medium + low;
  return {
    status,
    total: totalMistakes,
    total_mistakes: totalMistakes,
    good_plays_total: goodPlaysCount,
    high,
    medium,
    low,
    by_confidence: { high: confHigh, medium: confMedium, low: confLow },
    by_scope: { player: scopePlayer, team: scopeTeam },
    by_code: byCode,
    data_availability: dataAvailability,
    limitation,
  };
}

function buildPlayerTeamLookup(deepDoc, overviewDoc) {
  const map = new Map();
  const sources = [
    ...(Array.isArray(overviewDoc?.players) ? overviewDoc.players : []),
    ...(Array.isArray(deepDoc?.players) ? deepDoc.players : []),
    ...(Array.isArray(deepDoc?.player_index) ? deepDoc.player_index : []),
  ];
  for (const p of sources) {
    const pid = normalizePlayerId(p?.player_id || p?.steamid);
    if (pid && p?.team_id && !map.has(pid)) {
      map.set(pid, String(p.team_id));
    }
  }
  return map;
}

function resolveSideForPlayerInRound(dr, pid, fallbackSide, playerTeamMap) {
  const explicit = normalizeSide(fallbackSide);
  if (explicit) return explicit;
  const tid = pid ? playerTeamMap.get(pid) : null;
  if (tid && dr?.side_by_team?.[tid]) {
    return normalizeSide(dr.side_by_team[tid]);
  }
  return null;
}

function resolveTickRate(deepDoc, overviewDoc) {
  const tr = finiteNum(
    deepDoc?.tick_rate
    ?? deepDoc?.match?.tick_rate
    ?? overviewDoc?.match?.tick_rate
    ?? overviewDoc?.source?.tick_rate
  );
  return tr != null && tr > 0 ? tr : 64;
}

function sortMistakes(list) {
  return [...list].sort((a, b) => {
    const ra = a.round_number != null ? a.round_number : 9999;
    const rb = b.round_number != null ? b.round_number : 9999;
    if (ra !== rb) return ra - rb;
    const sa = SEVERITY_ORDER[a.severity] ?? 9;
    const sb = SEVERITY_ORDER[b.severity] ?? 9;
    if (sa !== sb) return sa - sb;
    const ta = a.tick != null ? a.tick : Number.MAX_SAFE_INTEGER;
    const tb = b.tick != null ? b.tick : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return String(a.code).localeCompare(String(b.code));
  });
}

function getEventVictimId(ev) {
  if (Array.isArray(ev?.target_ids) && ev.target_ids.length > 0) {
    return normalizePlayerId(ev.target_ids[0]);
  }
  return normalizePlayerId(ev?.data?.victim_steamid || ev?.data?.userid_steamid || ev?.victim_id);
}

function getEventActorId(ev) {
  return normalizePlayerId(ev?.actor_id || ev?.data?.attacker_steamid || ev?.data?.player_steamid);
}

function getEventWorldPos(ev) {
  if (ev?.position && finiteNum(ev.position.x) != null && finiteNum(ev.position.y) != null) {
    return ev.position;
  }
  if (finiteNum(ev?.data?.x) != null && finiteNum(ev?.data?.y) != null) {
    return { x: Number(ev.data.x), y: Number(ev.data.y) };
  }
  return null;
}

function resolveBombPosition(bombEv) {
  return getEventWorldPos(bombEv) || bombEv?.radar_position || null;
}

function hasActiveFriendlySmokeNearPlant(activeSmokes, plantPos, plantTick, tickRate) {
  if (!plantPos || !activeSmokes.length) return false;
  const maxAgeTicks = Math.round(MISTAKE_THRESHOLDS.smokeDurationSec * tickRate);
  for (const sm of activeSmokes) {
    if (sm.detTick == null || plantTick < sm.detTick || plantTick > sm.detTick + maxAgeTicks) continue;
    const dist = worldDist2D(sm.pos, plantPos);
    if (dist != null && dist <= MISTAKE_THRESHOLDS.exposedPlantSmokeRadiusUnits) {
      return true;
    }
  }
  return false;
}

export function evaluateMatchVerdicts(deepDoc, overviewDoc = null, options = {}) {
  const capabilities = detectDemoCapabilities(deepDoc, overviewDoc);
  const baseDataAvailability = {
    is_legacy_demo: capabilities.is_legacy_demo,
    has_death_snapshots: capabilities.hasDeathSnapshots,
    has_throw_snapshots: capabilities.hasThrowSnapshots,
    has_model_c_v2: capabilities.hasModelCV2,
    has_v7_callouts: capabilities.hasV7Callouts,
    available_rules: 0,
    total_rules: MISTAKE_CODES.length,
  };
  const allRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
  if (!deepDoc || !allRounds.length) {
    const emptySummary = summarizeMistakes([], {
      status: 'unavailable',
      limitation: 'No deep round event stream is available for deterministic mistake detection.',
      dataAvailability: baseDataAvailability,
    });
    return {
      status: 'unavailable',
      verdict_engine_version: VERDICT_ENGINE_VERSION,
      is_legacy_demo: capabilities.is_legacy_demo,
      recommend_reupload: capabilities.recommend_reupload,
      reupload_reason_code: capabilities.reupload_reason_code,
      capabilities,
      mistakes: [],
      good_plays: [],
      verdicts: [],
      summary: emptySummary,
      by_player: {},
      by_round: {},
      evaluations: Object.fromEntries(MISTAKE_CODES.map((c) => [c, { available: false, reason: 'missing_deep_rounds' }])),
    };
  }

  const tickRate = finiteNum(options.tickRate) > 0 ? Number(options.tickRate) : resolveTickRate(deepDoc, overviewDoc);
  const playerTeamMap = buildPlayerTeamLookup(deepDoc, overviewDoc);
  const playerNames = buildPlayerNameLookup(deepDoc, overviewDoc);
  const liveRounds = allRounds.filter((dr) => !isKnifeOrWarmupRound(dr));

  if (!liveRounds.length) {
    const emptySummary = summarizeMistakes([], {
      status: 'unavailable',
      limitation: 'Only knife/warmup rounds were found.',
      dataAvailability: baseDataAvailability,
    });
    return {
      status: 'unavailable',
      verdict_engine_version: VERDICT_ENGINE_VERSION,
      is_legacy_demo: capabilities.is_legacy_demo,
      recommend_reupload: capabilities.recommend_reupload,
      reupload_reason_code: capabilities.reupload_reason_code,
      capabilities,
      mistakes: [],
      good_plays: [],
      verdicts: [],
      summary: emptySummary,
      by_player: {},
      by_round: {},
      evaluations: Object.fromEntries(MISTAKE_CODES.map((c) => [c, { available: false, reason: 'no_live_rounds' }])),
    };
  }

  const liveStartByRound = buildRoundLiveStartLookup(liveRounds);

  let hasAnyKills = false;
  let hasAnyBlinds = false;
  let hasAnyDamages = false;
  let hasAnyThrows = false;
  let hasAnyBombEvents = false;
  let hasAnyWeaponDeathData = false;
  let hasAnyUnusedUtilData = false;
  let hasValidLiveStart = false;
  let hasAnyCalloutDeaths = false;

  const teamDamageTotalByPlayer = new Map(); // pid -> { dmg, eventIds, teamId, side }
  const wastedMidairMolotovs = new Map(); // pid -> [{ roundNumber, roundId, tick, throwId, callout, radarPos, teamId, side }]
  const wastedHeFlashes = new Map(); // pid -> [{ ... }]
  const molotovInSmokeByPlayer = new Map(); // pid -> [{ ... }]
  const zoneStatsByPlayer = new Map(); // `${pid}||${calloutKey}` -> { pid, callout, kills, deaths, deathEventIds, teamId, side, radarPos, lastRoundNumber, lastRoundId, lastTick }

  const rawMistakes = [];
  const rawV7Verdicts = [];
  const rawV7GoodPlays = [];
  const supersededEarlyDeathEventIds = new Set();
  const supersededFatalFlashKeys = new Set();
  const modelCWastedVerdictPlayers = new Set();
  const consecutiveZoneVerdictKeys = new Set();
  let seq = 1;
  let vSeq = 1;
  let gpSeq = 1;
  const pushMistake = (fields) => {
    rawMistakes.push(createMistakeRecord(fields, seq++));
  };
  const pushV7Verdict = (fields) => {
    const rec = createVerdictRecord(fields, vSeq++);
    rawV7Verdicts.push(rec);
    return rec;
  };
  const pushV7GoodPlay = (fields) => {
    const rec = createVerdictRecord({ ...fields, polarity: 'good_play' }, gpSeq++);
    rawV7GoodPlays.push(rec);
    return rec;
  };

  const overviewRoundsByNum = new Map();
  if (Array.isArray(overviewDoc?.rounds)) {
    for (const ovR of overviewDoc.rounds) {
      const orn = finiteNum(ovR?.round_number);
      if (orn != null && orn >= 1) overviewRoundsByNum.set(Math.round(orn), ovR);
    }
  }

  const normalizeDeckToken = (raw) => {
    const s = String(raw || '').trim().toLowerCase();
    return (s === 'upper' || s === 'lower') ? s : null;
  };

  const resolveRoundWinnerSide = (dr, rn) => {
    const direct = normalizeSide(dr?.winner_side ?? dr?.outcome?.winner_side ?? dr?.round_winner_side);
    if (direct) return direct;
    if (dr?.winner_team_id && dr?.side_by_team?.[dr.winner_team_id]) {
      return normalizeSide(dr.side_by_team[dr.winner_team_id]);
    }
    const ovR = rn != null ? overviewRoundsByNum.get(rn) : null;
    if (ovR) {
      const ovDirect = normalizeSide(ovR.winner_side);
      if (ovDirect) return ovDirect;
      if (ovR.winner_team_id && dr?.side_by_team?.[ovR.winner_team_id]) {
        return normalizeSide(dr.side_by_team[ovR.winner_team_id]);
      }
    }
    return null;
  };

  const computeMaxConsecutiveSideStreak = (entries = []) => {
    const bySide = new Map();
    for (const e of entries) {
      if (e.roundNumber == null || !e.side) continue;
      if (!bySide.has(e.side)) bySide.set(e.side, new Map());
      const m = bySide.get(e.side);
      if (!m.has(e.roundNumber)) m.set(e.roundNumber, e);
    }
    let best = { count: 0, side: null, rounds: [], entries: [] };
    for (const [side, rMap] of bySide.entries()) {
      const nums = Array.from(rMap.keys()).sort((a, b) => a - b);
      let run = [];
      for (const n of nums) {
        if (!run.length || n === run[run.length - 1] + 1) {
          run.push(n);
        } else {
          if (run.length > best.count) {
            best = { count: run.length, side, rounds: [...run], entries: run.map((rn) => rMap.get(rn)) };
          }
          run = [n];
        }
      }
      if (run.length > best.count) {
        best = { count: run.length, side, rounds: [...run], entries: run.map((rn) => rMap.get(rn)) };
      }
    }
    return best;
  };

  const tradeWindowTicks = Math.round(MISTAKE_THRESHOLDS.tradeWindowSec * tickRate);
  const earlyDeathMaxTicks = Math.round(MISTAKE_THRESHOLDS.earlyDeathMaxSec * tickRate);
  const caughtMinElapsedTicks = Math.round(V7_VERDICT_THRESHOLDS.caughtWithUtilityMinElapsedSec * tickRate);
  const fatalFlashWindowTicks = Math.round(MISTAKE_THRESHOLDS.fatalTeamFlashDeathWindowSec * tickRate);
  const teamFlashCostedWindowTicks = Math.round(V7_VERDICT_THRESHOLDS.teamFlashCostedDeathWindowSec * tickRate);
  const exposedPlantWindowTicks = Math.round(MISTAKE_THRESHOLDS.exposedPlantDeathWindowSec * tickRate);
  const quietWindowTicks = Math.round(MISTAKE_THRESHOLDS.lateRetakeQuietWindowSec * tickRate);
  const smokeDurationTicks = Math.round(MISTAKE_THRESHOLDS.smokeDurationSec * tickRate);

  for (const dr of liveRounds) {
    const events = Array.isArray(dr.events) ? dr.events : [];
    const throws = Array.isArray(dr.utility_throws) ? dr.utility_throws : [];
    const rn = finiteNum(dr.round_number) != null ? Math.round(Number(dr.round_number)) : null;
    const rid = dr.round_id || null;
    const liveStartTick = finiteNum(dr.boundaries?.live_start_tick);
    const roundEndTick = finiteNum(dr.boundaries?.end_tick);
    if (liveStartTick != null) hasValidLiveStart = true;

    const killEvents = [];
    const blindEvents = [];
    const damageEvents = [];
    const bombPlantedEvents = [];
    const bombDefuseStartEvents = [];
    const bombExplodedEvents = [];
    const activeSmokes = [];

    for (const ev of events) {
      if (!ev || !ev.type) continue;
      if (ev.type === 'kill') killEvents.push(ev);
      else if (ev.type === 'blind') blindEvents.push(ev);
      else if (ev.type === 'damage') damageEvents.push(ev);
      else if (ev.type === 'bomb_planted') bombPlantedEvents.push(ev);
      else if (ev.type === 'bomb_defuse_start' || ev.type === 'bomb_begindefuse') bombDefuseStartEvents.push(ev);
      else if (ev.type === 'bomb_exploded') bombExplodedEvents.push(ev);
      else if (ev.type === 'bomb') {
        const bAct = String(ev.data?.event || ev.data?.action || ev.event || '').toLowerCase();
        if (bAct.includes('plant') && !bAct.includes('begin') && !bAct.includes('abort')) bombPlantedEvents.push(ev);
        else if (bAct.includes('begindefuse') || bAct.includes('defuse_start')) bombDefuseStartEvents.push(ev);
        else if (bAct.includes('explod')) bombExplodedEvents.push(ev);
      }
      else if (ev.type === 'smoke') {
        const dt = finiteNum(ev.tick);
        const pos = getEventWorldPos(ev) || ev.radar_position;
        if (dt != null && pos) activeSmokes.push({ detTick: dt, pos, actorId: getEventActorId(ev), eventId: ev.event_id || null });
      }
    }

    for (const ut of throws) {
      if (!ut) continue;
      if (isSmokeType(ut.utility_type)) {
        const dt = finiteNum(ut.detonate_tick ?? ut.throw_tick);
        const pos = ut.end_position || ut.end_radar_position || null;
        if (dt != null && pos) {
          activeSmokes.push({
            detTick: dt,
            pos,
            actorId: normalizePlayerId(ut.player_id),
            eventId: ut.throw_id || null,
          });
        }
      }
    }

    if (killEvents.length) hasAnyKills = true;
    if (blindEvents.length) hasAnyBlinds = true;
    if (damageEvents.length) hasAnyDamages = true;
    if (throws.length) hasAnyThrows = true;
    if (bombPlantedEvents.length || bombExplodedEvents.length) hasAnyBombEvents = true;

    const deadInRound = new Set();
    const roundTeamDamageByPlayer = new Map();

    // Precompute round roster counts & first bomb plant tick for round_context gating
    const rosterCounts = { CT: 0, T: 0 };
    for (const [pid, tid] of playerTeamMap.entries()) {
      const pSide = normalizeSide(dr.side_by_team?.[tid]);
      if (pSide === 'CT' || pSide === 'T') rosterCounts[pSide] += 1;
    }
    const firstPlantTick = bombPlantedEvents.length
      ? bombPlantedEvents.reduce((minT, e) => {
        const t = finiteNum(e.tick);
        if (t == null) return minT;
        return minT == null || t < minT ? t : minT;
      }, null)
      : null;

    // Annotate kill events with resolved victim id/side for fast alive-count lookups
    const annotatedKills = killEvents.map((kEv) => {
      const vId = getEventVictimId(kEv);
      const vSide = resolveSideForPlayerInRound(dr, vId, kEv.data?.victim_side, playerTeamMap);
      return Object.assign({}, kEv, { _vicId: vId, _vicSide: vSide });
    });

    const resolveDeathTradeableWindow = (kEv) => {
      if (typeof kEv?.data?.tradeable_window === 'boolean') return kEv.data.tradeable_window;
      if (typeof kEv?.tradeable_window === 'boolean') return kEv.tradeable_window;
      const eid = kEv?.event_id ? String(kEv.event_id) : null;
      if (!eid) return null;
      const optCtx = options.deathContextsByEventId instanceof Map
        ? options.deathContextsByEventId.get(eid)
        : options.deathContextsByEventId?.[eid];
      if (typeof optCtx?.tradeable_window === 'boolean') return optCtx.tradeable_window;
      const roundCtx = dr.death_support_by_event_id?.[eid];
      if (typeof roundCtx?.tradeable_window === 'boolean') return roundCtx.tradeable_window;
      return null;
    };

    const resolveManDiffForEvent = (ev, side, tick, inclusive = false) => {
      const explicitDiff = finiteNum(ev?.data?.man_diff ?? ev?.man_diff);
      if (explicitDiff != null) return Math.max(-5, Math.min(5, Math.round(explicitDiff)));
      const eCt = finiteNum(ev?.data?.alive_ct ?? ev?.alive_ct);
      const eT = finiteNum(ev?.data?.alive_t ?? ev?.alive_t);
      if (eCt != null && eT != null && (side === 'CT' || side === 'T')) {
        return Math.max(-5, Math.min(5, Math.round(side === 'CT' ? (eCt - eT) : (eT - eCt))));
      }
      const computed = computeAliveCountsBeforeTick(tick, side, annotatedKills, rosterCounts, inclusive);
      return computed ? computed.manDiff : null;
    };

    const buildCtx = ({ teamId, side, tick, manDiff = null, tradeableWindow = null, tags = [] }) => buildMistakeRoundContext({
      dr,
      teamId,
      side,
      tick,
      liveStartTick,
      plantTick: firstPlantTick,
      tickRate,
      manDiff,
      tradeableWindow,
      contextTags: tags,
    });

    // Index kills by tick for quick trade lookup
    for (const kEv of killEvents) {
      const kTick = finiteNum(kEv.tick);
      const victimId = getEventVictimId(kEv);
      const killerId = getEventActorId(kEv);
      if (victimId) deadInRound.add(victimId);
      const vicTeamId = victimId ? (playerTeamMap.get(victimId) || null) : null;
      const vicSide = resolveSideForPlayerInRound(dr, victimId, kEv.data?.victim_side, playerTeamMap);
      const isNonPlayerDeath = !killerId
        || killerId === victimId
        || kEv.data?.elimination_kind === 'self_elimination'
        || kEv.data?.elimination_kind === 'disconnect'
        || kEv.data?.credits_player_kill_stat === false
        || normalizeToken(kEv.weapon_id) === 'world';
      const callout = normalizeCallout(kEv.victim_area_callout || kEv.target_area_callout || kEv.area_callout);
      const rawVicRadar = kEv.victim_radar_position || kEv.target_radar_position || kEv.radar_position || null;
      const radarPos = rawVicRadar && rawVicRadar.x == null && rawVicRadar.radar_x != null
        ? { x: rawVicRadar.radar_x, y: rawVicRadar.radar_y, layer: rawVicRadar.level ?? rawVicRadar.layer ?? null }
        : rawVicRadar;
      const vicLevel = rawVicRadar?.level || rawVicRadar?.layer || 'all';
      const kEventId = kEv.event_id ? String(kEv.event_id) : null;

      // Zone stats for REPEATED_ZONE_DEATH (skip disconnects/suicides; separate upper vs lower levels on Nuke/Train/Vertigo)
      if (!isNonPlayerDeath && victimId && callout) {
        hasAnyCalloutDeaths = true;
        const zKey = `${victimId}||${callout.toLowerCase()}||${vicLevel}`;
        let zRec = zoneStatsByPlayer.get(zKey);
        if (!zRec) {
          zRec = {
            pid: victimId,
            callout,
            level: vicLevel,
            kills: 0,
            deaths: 0,
            deathEventIds: [],
            deathEntries: [],
            teamId: vicTeamId,
            side: vicSide,
            radarPos,
            lastRoundNumber: rn,
            lastRoundId: rid,
            lastTick: kTick,
          };
          zoneStatsByPlayer.set(zKey, zRec);
        }
        zRec.deaths += 1;
        if (kEventId) zRec.deathEventIds.push(kEventId);
        zRec.deathEntries.push({
          roundNumber: rn,
          roundId: rid,
          side: vicSide,
          eventId: kEventId,
          tick: kTick,
          radarPos,
        });
        if (rn != null) zRec.lastRoundNumber = rn;
        if (rid) zRec.lastRoundId = rid;
        if (kTick != null) zRec.lastTick = kTick;
        if (radarPos && !zRec.radarPos) zRec.radarPos = radarPos;
      }
      if (!isNonPlayerDeath && killerId && killerId !== victimId) {
        const killerCallout = normalizeCallout(kEv.attacker_area_callout || kEv.area_callout);
        const rawAttRadar = kEv.attacker_radar_position || kEv.radar_position || null;
        const attLevel = rawAttRadar?.level || rawAttRadar?.layer || 'all';
        if (killerCallout) {
          const zkKey = `${killerId}||${killerCallout.toLowerCase()}||${attLevel}`;
          let zkRec = zoneStatsByPlayer.get(zkKey);
          if (!zkRec) {
            zkRec = {
              pid: killerId,
              callout: killerCallout,
              level: attLevel,
              kills: 0,
              deaths: 0,
              deathEventIds: [],
              deathEntries: [],
              teamId: playerTeamMap.get(killerId) || null,
              side: resolveSideForPlayerInRound(dr, killerId, kEv.data?.attacker_side || kEv.side, playerTeamMap),
              radarPos: kEv.attacker_radar_position || kEv.radar_position || null,
              lastRoundNumber: rn,
              lastRoundId: rid,
              lastTick: kTick,
            };
            zoneStatsByPlayer.set(zkKey, zkRec);
          }
          zkRec.kills += 1;
        }
      }

      // Skip post-round deaths and non-player deaths (disconnect/suicide/world) for positioning/utility mistakes
      const isPostRound = roundEndTick != null && kTick != null && kTick > roundEndTick;
      if (!victimId || isPostRound || isNonPlayerDeath) continue;

      // 1) CAUGHT_WITH_UTILITY
      const explicitVictimWeapon = kEv.data?.victim_active_weapon
        ?? kEv.data?.victim_weapon
        ?? kEv.victim_active_weapon
        ?? null;
      const snapWeapon = explicitVictimWeapon
        ? null
        : resolveSnapshotActiveWeaponNearTick(dr, victimId, kTick, MISTAKE_THRESHOLDS.caughtUtilityMaxTicks);
      const victimActiveWeapon = explicitVictimWeapon || snapWeapon;
      const victimAmmoEmpty = kEv.data?.victim_ammo_empty === true || kEv.data?.ammo === 0;
      const vicBuyTier = resolveTeamBuyTier(dr, vicTeamId);
      const isEcoSave = isVictimTeamEcoOrSave(dr, vicTeamId);
      const vicManDiff = resolveManDiffForEvent(kEv, vicSide, kTick, false);
      const isSaveState = dr.is_save_round === true || kEv.data?.is_save === true || (vicManDiff != null && vicManDiff <= -3);
      const deathTradeable = resolveDeathTradeableWindow(kEv);

      const caughtElapsedOk = liveStartTick == null || kTick == null || (kTick - liveStartTick) >= caughtMinElapsedTicks;
      if (victimActiveWeapon) {
        hasAnyWeaponDeathData = true;
        if (caughtElapsedOk && isUtilityOrKnifeWeapon(victimActiveWeapon) && !victimAmmoEmpty && !isEcoSave && !isSaveState) {
          const tags = [];
          let sev = MISTAKE_DEFINITIONS.CAUGHT_WITH_UTILITY.severity;
          if (vicBuyTier === 'force' || vicBuyTier === 'half') {
            sev = 'medium';
            tags.push(`${vicBuyTier}_buy`);
          }
          if (vicManDiff != null && vicManDiff <= -2) {
            sev = 'low';
            tags.push('man_disadvantage');
          }
          const heldWeaponToken = normalizeToken(victimActiveWeapon);
          pushMistake({
            code: 'CAUGHT_WITH_UTILITY',
            severity: sev,
            player_id: victimId,
            team_id: vicTeamId,
            side: vicSide,
            round_id: rid,
            round_number: rn,
            area_callout: callout,
            radar_position: radarPos,
            tick: kTick,
            event_ids: kEventId ? [kEventId] : [],
            weapon_id: heldWeaponToken,
            metric_value: 1,
            detail: `Died holding ${heldWeaponToken} in active play.`,
            round_context: buildCtx({ teamId: vicTeamId, side: vicSide, tick: kTick, manDiff: vicManDiff, tradeableWindow: deathTradeable, tags }),
          });
        }
      }

      // 3) UNTRADED_EARLY_DEATH
      const isFriendlyKill = killerId && isSameTeamByLookup(killerId, kEv.data?.attacker_side || kEv.side, victimId, vicSide, playerTeamMap);
      if (!isFriendlyKill && liveStartTick != null && kTick != null) {
        const elapsedTicks = kTick - liveStartTick;
        if (elapsedTicks >= 0 && elapsedTicks < earlyDeathMaxTicks) {
          let wasTraded = kEv.data?.is_trade === true || kEv.is_trade === true;
          let lateTradeSec = null;
          let teammateDiedFirst = false;
          if (!wasTraded && killerId) {
            for (const otherKill of killEvents) {
              const oTick = finiteNum(otherKill.tick);
              if (oTick == null) continue;
              const otherVic = getEventVictimId(otherKill);
              if (oTick < kTick && oTick >= kTick - tradeWindowTicks && otherVic && otherVic !== victimId) {
                const otherVicSide = resolveSideForPlayerInRound(dr, otherVic, otherKill.data?.victim_side, playerTeamMap);
                if (isSameTeamByLookup(otherVic, otherVicSide, victimId, vicSide, playerTeamMap)) {
                  teammateDiedFirst = true;
                }
              }
              if (oTick < kTick || oTick > kTick + tradeWindowTicks) continue;
              if (otherVic !== killerId) continue;
              const traderId = getEventActorId(otherKill);
              if (!traderId || traderId === victimId) continue;
              if (isSameTeamByLookup(traderId, otherKill.data?.attacker_side || otherKill.side, victimId, vicSide, playerTeamMap)) {
                wasTraded = true;
                break;
              }
            }
            if (!wasTraded) {
              for (const otherKill of killEvents) {
                const oTick = finiteNum(otherKill.tick);
                if (oTick == null || oTick <= kTick + tradeWindowTicks) continue;
                if (getEventVictimId(otherKill) !== killerId) continue;
                const traderId = getEventActorId(otherKill);
                if (!traderId || traderId === victimId) continue;
                if (isSameTeamByLookup(traderId, otherKill.data?.attacker_side || otherKill.side, victimId, vicSide, playerTeamMap)) {
                  lateTradeSec = round1((oTick - kTick) / tickRate);
                  break;
                }
              }
            }
          }
          if (!wasTraded) {
            const tags = [];
            let sev = MISTAKE_DEFINITIONS.UNTRADED_EARLY_DEATH.severity;
            const aliveMatesCount = finiteNum(kEv.data?.alive_teammates_count);
            const smokeBlocked = kEv.data?.smoke_blocked_support === true;
            const wallBlocked = kEv.data?.wall_blocked_support === true;
            if (vicBuyTier === 'eco' || vicBuyTier === 'pistol') {
              sev = 'low';
              tags.push(`${vicBuyTier}_round`);
            } else if (vicManDiff != null && vicManDiff <= -2) {
              sev = 'low';
              tags.push('man_disadvantage');
            } else if (deathTradeable === true) {
              sev = 'medium';
              tags.push('tradeable_window_missed');
            } else if (aliveMatesCount === 0 || (teammateDiedFirst && deathTradeable !== true)) {
              sev = 'low';
              tags.push('teammate_died_first');
            } else if (deathTradeable === false && (vicManDiff == null || vicManDiff >= 0)) {
              tags.push('isolated_death');
            }
            if (lateTradeSec != null && !tags.includes('late_trade_outside_window')) {
              tags.push('late_trade_outside_window');
            }
            if (smokeBlocked && !tags.includes('smoke_blocked_support')) {
              tags.push('smoke_blocked_support');
            }
            if (wallBlocked && !tags.includes('wall_blocked_support')) {
              tags.push('wall_blocked_support');
            }
            const nearestM = finiteNum(kEv.data?.teammate_nearest_m);
            const elapsedSec = round1(elapsedTicks / tickRate);
            let detailText = `Died ${elapsedSec}s into the round without a trade within 5s.`;
            if (tags.includes('tradeable_window_missed')) {
              if (wallBlocked) {
                detailText = nearestM != null
                  ? `Died ${elapsedSec}s into the round; nearest teammate was ${round1(nearestM)}m away, separated by a solid wall or angle blocking the trade.`
                  : `Died ${elapsedSec}s into the round; a solid wall or angle separated nearby teammate support.`;
              } else {
                detailText = nearestM != null
                  ? `Died ${elapsedSec}s into the round; nearest teammate was ${round1(nearestM)}m away (trade window missed — angles or timing may have blocked the refrag).`
                  : `Died ${elapsedSec}s into the round while a teammate was nearby (trade window missed — angles or timing may have blocked the refrag).`;
              }
            } else if (tags.includes('teammate_died_first')) {
              detailText = `Died ${elapsedSec}s into the round after teammates fell or with no surviving support to trade.`;
            } else if (tags.includes('isolated_death')) {
              detailText = nearestM != null
                ? `Died ${elapsedSec}s into the round isolated from teammates (nearest ${round1(nearestM)}m away) without a trade.`
                : `Died ${elapsedSec}s into the round isolated from teammates without a trade.`;
            }
            if (lateTradeSec != null) {
              detailText += ` Attacker was later eliminated ${lateTradeSec}s after your death.`;
            }
            pushMistake({
              code: 'UNTRADED_EARLY_DEATH',
              severity: sev,
              player_id: victimId,
              team_id: vicTeamId,
              side: vicSide,
              round_id: rid,
              round_number: rn,
              area_callout: callout,
              radar_position: radarPos,
              tick: kTick,
              event_ids: kEventId ? [kEventId] : [],
              weapon_id: kEv.weapon_id || null,
              metric_value: round2(elapsedTicks / tickRate),
              detail: detailText,
              round_context: buildCtx({ teamId: vicTeamId, side: vicSide, tick: kTick, manDiff: vicManDiff, tradeableWindow: deathTradeable, tags }),
            });
          }
        }
      }

      // v7.0 Action 3.2.1 — Unified Trade & Post-Plant Rules (no artificial 20s cap)
      if (!isFriendlyKill && !isSaveState && kTick != null) {
        let wasTradedV7 = kEv.data?.is_trade === true || kEv.is_trade === true;
        if (!wasTradedV7 && killerId) {
          for (const otherKill of killEvents) {
            const oTick = finiteNum(otherKill.tick);
            if (oTick == null || oTick < kTick || oTick > kTick + tradeWindowTicks) continue;
            if (getEventVictimId(otherKill) !== killerId) continue;
            const traderId = getEventActorId(otherKill);
            if (!traderId || traderId === victimId) continue;
            if (isSameTeamByLookup(traderId, otherKill.data?.attacker_side || otherKill.side, victimId, vicSide, playerTeamMap)) {
              wasTradedV7 = true;
              break;
            }
          }
        }

        const elapsedSecV7 = (liveStartTick != null && kTick >= liveStartTick && tickRate > 0)
          ? round1((kTick - liveStartTick) / tickRate)
          : null;
        const explicitStatus = typeof kEv.data?.trade_window_status === 'string'
          ? kEv.data.trade_window_status.trim()
          : null;
        const nearestM = finiteNum(kEv.data?.teammate_nearest_m);
        const rawAliveInfo = computeAliveCountsBeforeTick(kTick, vicSide, annotatedKills, rosterCounts, false);
        const aliveTeammatesCount = finiteNum(kEv.data?.alive_teammates_count)
          ?? (rawAliveInfo ? rawAliveInfo.ownAlive : null);
        const isFirstValidKill = annotatedKills.length > 0
          && annotatedKills.find((ek) => {
            const ekAct = getEventActorId(ek);
            const ekVic = ek._vicId;
            return ekAct && ekVic && ekAct !== ekVic
              && !isSameTeamByLookup(ekAct, ek.data?.attacker_side || ek.side, ekVic, ek._vicSide, playerTeamMap);
          })?.event_id === kEv.event_id;
        const isOpeningDeath = kEv.data?.is_opening_death === true || kEv.data?.opening_kill === true || Boolean(isFirstValidKill);
        const vicDeck = normalizeDeckToken(kEv.data?.victim_level ?? kEv.level ?? rawVicRadar?.level ?? rawVicRadar?.layer);
        const supportDeckRaw = normalizeDeckToken(
          kEv.data?.nearest_teammate_level
          ?? kEv.data?.support_level
          ?? kEv.data?.teammate_nearest_level
        );
        const supportDz = finiteNum(kEv.data?.nearest_teammate_dz_u ?? kEv.data?.support_dz_u);
        const hasCrossDeckConflict = (vicDeck && supportDeckRaw && vicDeck !== supportDeckRaw)
          || (supportDz != null && Math.abs(supportDz) > V7_VERDICT_THRESHOLDS.sameDeckMaxDzUnits);

        // Rule B: MISSED_TRADE_OPPORTUNITY (scope: 'team', strict same-deck guard on multi-level maps)
        const rawSupportIds = Array.isArray(kEv.data?.support_teammate_ids)
          ? kEv.data.support_teammate_ids
          : [];
        const supportIds = Array.from(new Set(
          rawSupportIds
            .filter((entry) => {
              if (!entry) return false;
              if (typeof entry === 'object') {
                const sLvl = normalizeDeckToken(entry.level ?? entry.layer);
                if (vicDeck && sLvl && vicDeck !== sLvl) return false;
                const eDz = finiteNum(entry.dz_u ?? entry.dz);
                if (eDz != null && Math.abs(eDz) > V7_VERDICT_THRESHOLDS.sameDeckMaxDzUnits) return false;
              }
              return true;
            })
            .map((entry) => normalizePlayerId(typeof entry === 'object' ? (entry.player_id || entry.steamid) : entry))
            .filter((pid) => pid && pid !== victimId)
        ));
        const wallBlockedFlag = kEv.data?.wall_blocked_support === true;
        const pathBlockedFlag = kEv.data?.path_blocked_support === true;
        const pathM = finiteNum(kEv.data?.teammate_nearest_path_m);
        const pathSec = finiteNum(kEv.data?.teammate_trade_travel_sec);
        const nearestMateCallout = typeof kEv.data?.teammate_nearest_callout === 'string' && kEv.data.teammate_nearest_callout.trim()
          ? kEv.data.teammate_nearest_callout.trim()
          : null;
        const hasCrossZoneTeammate = Boolean(
          nearestMateCallout && callout && nearestMateCallout.toLowerCase() !== String(callout).trim().toLowerCase()
        );
        const hasMissedCloseStatus = explicitStatus === 'missed_close_teammate';
        const hasMissedCloseFallback = !explicitStatus
          && deathTradeable === true
          && nearestM != null
          && nearestM <= V7_VERDICT_THRESHOLDS.missedTradeMaxMeters;
        const isPathTooFarForTrade = (
          pathBlockedFlag
          || (pathM != null && pathM > V7_VERDICT_THRESHOLDS.missedTradeNavMaxMeters)
          || (pathSec != null && pathSec > V7_VERDICT_THRESHOLDS.missedTradeNavMaxTravelSec)
        );
        const isWallBlockedTrade = explicitStatus === 'blocked_by_wall'
          || (wallBlockedFlag && deathTradeable !== true)
          || isPathTooFarForTrade;
        const canEmitMissedTrade = !wasTradedV7
          && !hasCrossDeckConflict
          && !isWallBlockedTrade
          && (hasMissedCloseStatus || hasMissedCloseFallback)
          && (aliveTeammatesCount == null || aliveTeammatesCount >= 2);
        let emittedTradeVerdictForDeath = false;

        if (canEmitMissedTrade) {
          const allInvolved = Array.from(new Set([victimId, ...supportIds]));
          const assistedFlash = Boolean(kEv.data?.assistedflash ?? kEv.data?.assisted_flash ?? kEv.data?.flash_assisted);
          const victimName = playerNames.get(victimId) || null;
          const flashTag = assistedFlash ? ' (flash-assisted)' : '';
          const mateZoneTag = hasCrossZoneTeammate ? ` (in ${nearestMateCallout})` : '';
          const navPathTag = pathM != null
            ? ` (~${round1(pathM)}m walkable path${pathSec != null ? `, ${round1(pathSec)}s run` : ''})`
            : '';
          const baseTradeConf = (hasMissedCloseStatus && (supportIds.length > 0 || (nearestM != null && nearestM <= V7_VERDICT_THRESHOLDS.missedTradeMaxMeters)))
            ? 'high'
            : (nearestM != null && nearestM <= V7_VERDICT_THRESHOLDS.missedTradeMaxMeters ? 'high' : 'medium');
          // Keep 'high' confidence if nav-grid confirms walkable access even across zone labels;
          // otherwise downgrade cross-zone Euclidean distance without NavMesh to 'medium'.
          const hasConfirmedNavPath = pathM != null && !isPathTooFarForTrade;
          const tradeConf = (!hasConfirmedNavPath && hasCrossZoneTeammate && baseTradeConf === 'high')
            ? 'medium'
            : baseTradeConf;
          const tradeSev = (vicManDiff != null && vicManDiff >= 0) ? 'high' : 'medium';
          pushV7Verdict({
            code: 'MISSED_TRADE_OPPORTUNITY',
            polarity: 'mistake',
            scope: 'team',
            confidence: tradeConf,
            severity: tradeSev,
            impact_score: tradeSev === 'high' ? 80 : 62,
            category: 'trade',
            round_id: rid,
            round_number: rn,
            tick: kTick,
            round_elapsed_sec: elapsedSecV7,
            player_id: victimId,
            player_ids: allInvolved,
            player_name: victimName,
            team_id: vicTeamId,
            side: vicSide,
            area_callout: callout,
            radar_position: radarPos,
            weapon_id: kEv.weapon_id || null,
            metric_value: nearestM != null ? round1(nearestM) : null,
            event_ids: kEventId ? [kEventId] : [],
            detail: nearestM != null
              ? `${victimName ? `${victimName} died; teammate` : 'Teammate'}${mateZoneTag} was ${round1(nearestM)}m away${navPathTag} on the same level, yet death went untraded within 5s${flashTag}.`
              : `${victimName ? `${victimName} died; close` : 'Close'} same-level teammate${mateZoneTag} failed to trade death within 5s${flashTag}.`,
            evidence: {
              event_ids: kEventId ? [kEventId] : [],
              round_elapsed_sec: elapsedSecV7,
              victim_name: victimName,
              flash_assisted: assistedFlash,
              teammate_nearest_m: nearestM != null ? round1(nearestM) : null,
              teammate_nearest_path_m: pathM != null ? round1(pathM) : null,
              teammate_trade_travel_sec: pathSec != null ? round1(pathSec) : null,
              teammate_callout: nearestMateCallout,
              same_deck: true,
              victim_level: vicDeck,
              support_teammate_ids: supportIds,
              trade_window_status: explicitStatus || 'missed_close_teammate',
              man_diff: vicManDiff,
            },
            round_context: buildCtx({ teamId: vicTeamId, side: vicSide, tick: kTick, manDiff: vicManDiff, tradeableWindow: true, tags: assistedFlash ? ['missed_trade_opportunity', 'flash_assisted_death'] : ['missed_trade_opportunity'] }),
          });
          emittedTradeVerdictForDeath = true;
          if (kEventId) supersededEarlyDeathEventIds.add(kEventId);
        }

        // Rule A: UNTRADED_ISOLATED_DEATH (early/mid round <= 45s or opening death; no artificial 20s cap)
        const isPostPlantCtSave = firstPlantTick != null && kTick > firstPlantTick && vicSide === 'CT' && vicManDiff != null && vicManDiff <= -2;
        const isBlockedOrEnd = explicitStatus === 'blocked_by_smoke'
          || explicitStatus === 'blocked_by_wall'
          || explicitStatus === 'round_end_or_save'
          || explicitStatus === 'traded';
        const isIsolatedEligible = !wasTradedV7
          && !emittedTradeVerdictForDeath
          && !isPostPlantCtSave
          && !isBlockedOrEnd
          && elapsedSecV7 != null
          && (isOpeningDeath || elapsedSecV7 <= V7_VERDICT_THRESHOLDS.isolatedDeathMaxSec)
          && (aliveTeammatesCount != null && aliveTeammatesCount >= 2);
        const isIsolatedSignal = explicitStatus === 'isolated_no_teammate'
          || (!explicitStatus && deathTradeable === false)
          || (!explicitStatus && deathTradeable == null && nearestM != null && nearestM > V7_VERDICT_THRESHOLDS.missedTradeMaxMeters);

        if (isIsolatedEligible && isIsolatedSignal) {
          const isEcoOwn = vicBuyTier === 'eco' || vicBuyTier === 'pistol';
          const hasExplicitIsolated = explicitStatus === 'isolated_no_teammate'
            || deathTradeable === false
            || (nearestM != null && nearestM > V7_VERDICT_THRESHOLDS.missedTradeMaxMeters);
          const isoConf = isEcoOwn || (vicManDiff != null && vicManDiff < 0)
            ? 'medium'
            : ((isOpeningDeath || hasExplicitIsolated) && (vicManDiff == null || vicManDiff >= 0) ? 'high' : 'medium');
          const isoSev = isoConf === 'high' ? 'high' : 'medium';
          const isoFlashAssisted = Boolean(kEv.data?.assistedflash ?? kEv.data?.assisted_flash ?? kEv.data?.flash_assisted);
          const isoFlashTag = isoFlashAssisted ? ' (flash-assisted)' : '';
          pushV7Verdict({
            code: 'UNTRADED_ISOLATED_DEATH',
            polarity: 'mistake',
            scope: 'player',
            confidence: isoConf,
            severity: isoSev,
            impact_score: isOpeningDeath ? 82 : (isoSev === 'high' ? 74 : 56),
            category: 'trade',
            round_id: rid,
            round_number: rn,
            tick: kTick,
            round_elapsed_sec: elapsedSecV7,
            player_id: victimId,
            player_ids: [victimId],
            player_name: playerNames.get(victimId) || null,
            team_id: vicTeamId,
            side: vicSide,
            area_callout: callout,
            radar_position: radarPos,
            weapon_id: kEv.weapon_id || null,
            metric_value: elapsedSecV7,
            event_ids: kEventId ? [kEventId] : [],
            detail: nearestM != null
              ? `Died isolated at ${elapsedSecV7}s (${round1(nearestM)}m straight-line${pathM != null ? `, ${round1(pathM)}m walkable` : ''} from nearest teammate) with no trade${isoFlashTag}.`
              : `Died isolated at ${elapsedSecV7}s with no teammate support to trade${isoFlashTag}.`,
            evidence: {
              event_ids: kEventId ? [kEventId] : [],
              round_elapsed_sec: elapsedSecV7,
              is_opening_death: isOpeningDeath,
              alive_teammates_count: aliveTeammatesCount,
              teammate_nearest_m: nearestM != null ? round1(nearestM) : null,
              teammate_nearest_path_m: pathM != null ? round1(pathM) : null,
              teammate_trade_travel_sec: pathSec != null ? round1(pathSec) : null,
              flash_assisted: isoFlashAssisted,
              trade_window_status: explicitStatus || 'isolated_no_teammate',
              man_diff: vicManDiff,
              buy_tier: vicBuyTier,
            },
            round_context: buildCtx({ teamId: vicTeamId, side: vicSide, tick: kTick, manDiff: vicManDiff, tradeableWindow: false, tags: [isOpeningDeath ? 'opening_isolated_death' : 'isolated_mid_round_death'] }),
          });
          if (kEventId) supersededEarlyDeathEventIds.add(kEventId);
        }

        // Rule C: POST_PLANT_OVERPEEK (T side, planted, bombTimeRemaining > 12s, man_diff >= 0, lost round)
        if (firstPlantTick != null && kTick > firstPlantTick && vicSide === 'T' && !wasTradedV7 && !isEcoSave) {
          const bombTimeRemainingSec = round1(MISTAKE_THRESHOLDS.bombTimerSec - (kTick - firstPlantTick) / tickRate);
          const roundWinnerSide = resolveRoundWinnerSide(dr, rn);
          if (
            bombTimeRemainingSec > V7_VERDICT_THRESHOLDS.postPlantOverpeekMinBombTimeSec
            && vicManDiff != null && vicManDiff >= 0
            && roundWinnerSide === 'CT'
          ) {
            const plantEv = bombPlantedEvents[0] || null;
            const plantCallout = normalizeCallout(plantEv?.area_callout || dr?.bomb_plant_callout);
            const plantPos = plantEv ? resolveBombPosition(plantEv) : null;
            const vicWorldPos = getEventWorldPos(kEv) || (kEv.victim_position && finiteNum(kEv.victim_position.x) != null ? kEv.victim_position : null);
            const distFromPlant = worldDist2D(vicWorldPos, plantPos);
            const calloutDiffers = Boolean(plantCallout && callout && plantCallout.toLowerCase() !== callout.toLowerCase());
            const isDistOffSite = distFromPlant != null && distFromPlant >= V7_VERDICT_THRESHOLDS.postPlantOffSiteDistUnits;
            const isConfirmedOnSite = Boolean(plantCallout && callout && !calloutDiffers) && (distFromPlant == null || distFromPlant < V7_VERDICT_THRESHOLDS.postPlantOffSiteDistUnits);
            if (!isConfirmedOnSite) {
              const overpeekConf = (calloutDiffers || isDistOffSite) ? 'high' : 'medium';
              const overpeekSev = vicManDiff >= 1 ? 'high' : 'medium';
              pushV7Verdict({
                code: 'POST_PLANT_OVERPEEK',
                polarity: 'mistake',
                scope: 'player',
                confidence: overpeekConf,
                severity: overpeekSev,
                impact_score: vicManDiff >= 1 ? 80 : 66,
                category: 'positioning',
                round_id: rid,
                round_number: rn,
                tick: kTick,
                round_elapsed_sec: elapsedSecV7,
                player_id: victimId,
                player_ids: [victimId],
                player_name: playerNames.get(victimId) || null,
                team_id: vicTeamId,
                side: 'T',
                area_callout: callout,
                radar_position: radarPos,
                weapon_id: kEv.weapon_id || null,
                metric_value: bombTimeRemainingSec,
                event_ids: [plantEv?.event_id, kEventId].filter(Boolean),
                detail: `Post-plant death off-site with ${bombTimeRemainingSec}s left on bomb while ${vicManDiff >= 1 ? 'up in numbers' : 'even'}; round was lost.`,
                evidence: {
                  event_ids: [plantEv?.event_id, kEventId].filter(Boolean),
                  round_elapsed_sec: elapsedSecV7,
                  bomb_time_remaining_sec: bombTimeRemainingSec,
                  man_diff: vicManDiff,
                  plant_callout: plantCallout,
                  death_callout: callout,
                  dist_from_plant_u: distFromPlant != null ? round1(distFromPlant) : null,
                  winner_side: 'CT',
                },
                round_context: buildCtx({ teamId: vicTeamId, side: 'T', tick: kTick, manDiff: vicManDiff, tradeableWindow: deathTradeable, tags: ['post_plant_overpeek'] }),
              });
            }
          }
        }
      }

      // v7.0 Action 3.2.2 — DIED_WITH_UNUSED_UTILITY (reads kill.data.victim_utility_count / value / items)
      if (!isFriendlyKill && !isEcoSave && !isSaveState && kTick != null) {
        const utilCount = finiteNum(kEv.data?.victim_utility_count);
        const utilValue = finiteNum(kEv.data?.victim_utility_value);
        if (utilCount != null || utilValue != null) {
          hasAnyUnusedUtilData = true;
        }
        const elapsedUnused = (liveStartTick != null && kTick >= liveStartTick && tickRate > 0)
          ? round1((kTick - liveStartTick) / tickRate)
          : null;
        if (
          utilCount != null
          && elapsedUnused != null
          && elapsedUnused >= V7_VERDICT_THRESHOLDS.unusedUtilityMinElapsedSec
        ) {
          let throwsUsedBeforeDeath = 0;
          for (const ut of throws) {
            if (!ut) continue;
            if (normalizePlayerId(ut.player_id) !== victimId) continue;
            const utTick = finiteNum(ut.throw_tick ?? ut.detonate_tick);
            if (utTick == null || utTick <= kTick) throwsUsedBeforeDeath += 1;
          }
          const hitHighCount = utilCount >= V7_VERDICT_THRESHOLDS.unusedUtilityHighCount;
          const hitTwoZeroThrow = utilCount === 2
            && utilValue != null
            && utilValue >= V7_VERDICT_THRESHOLDS.unusedUtilityMinValue
            && throwsUsedBeforeDeath === 0;
          if (hitHighCount || hitTwoZeroThrow) {
            const unusedConf = (hitHighCount || (utilValue != null && utilValue >= V7_VERDICT_THRESHOLDS.unusedUtilityHighValue))
              ? 'high'
              : 'medium';
            const unusedSev = unusedConf === 'high' ? 'high' : 'medium';
            const rawItems = Array.isArray(kEv.data?.victim_utility_items)
              ? kEv.data.victim_utility_items.map((w) => normalizeToken(w)).filter(Boolean).slice(0, 6)
              : null;
            pushV7Verdict({
              code: 'DIED_WITH_UNUSED_UTILITY',
              polarity: 'mistake',
              scope: 'player',
              confidence: unusedConf,
              severity: unusedSev,
              impact_score: unusedConf === 'high' ? 74 : 58,
              category: 'utility',
              round_id: rid,
              round_number: rn,
              tick: kTick,
              round_elapsed_sec: elapsedUnused,
              player_id: victimId,
              player_ids: [victimId],
              player_name: playerNames.get(victimId) || null,
              team_id: vicTeamId,
              side: vicSide,
              area_callout: callout,
              radar_position: radarPos,
              weapon_id: rawItems && rawItems.length ? rawItems[0] : null,
              metric_value: utilValue != null ? Math.round(utilValue) : Math.round(utilCount),
              event_ids: kEventId ? [kEventId] : [],
              detail: utilValue != null
                ? `Died at ${elapsedUnused}s with ${Math.round(utilCount)} unused utility item(s) ($${Math.round(utilValue)}).`
                : `Died at ${elapsedUnused}s with ${Math.round(utilCount)} unused utility item(s).`,
              evidence: {
                event_ids: kEventId ? [kEventId] : [],
                round_elapsed_sec: elapsedUnused,
                victim_utility_count: Math.round(utilCount),
                victim_utility_value: utilValue != null ? Math.round(utilValue) : null,
                victim_utility_items: rawItems,
                throws_used_before_death: throwsUsedBeforeDeath,
                buy_tier: vicBuyTier,
                man_diff: vicManDiff,
              },
              round_context: buildCtx({ teamId: vicTeamId, side: vicSide, tick: kTick, manDiff: vicManDiff, tradeableWindow: deathTradeable, tags: ['unused_utility_on_death'] }),
            });
          }
        }
      }
    }

    // 2) FATAL_TEAM_FLASH
    const fatalFlashSeen = new Set(); // prevent duplicate per (actor, victim, death)
    for (const bEv of blindEvents) {
      const actorId = getEventActorId(bEv);
      const victimId = getEventVictimId(bEv);
      const bTick = finiteNum(bEv.tick);
      const duration = finiteNum(bEv.data?.duration ?? bEv.duration);
      if (!actorId || !victimId || actorId === victimId || bTick == null || duration == null) continue;
      if (duration <= MISTAKE_THRESHOLDS.fatalTeamFlashMinSec) continue;
      const actorSide = resolveSideForPlayerInRound(dr, actorId, bEv.data?.attacker_side || bEv.side, playerTeamMap);
      const victimSide = resolveSideForPlayerInRound(dr, victimId, bEv.data?.victim_side, playerTeamMap);
      if (!isSameTeamByLookup(actorId, actorSide, victimId, victimSide, playerTeamMap)) continue;

      for (const kEv of killEvents) {
        const kTick = finiteNum(kEv.tick);
        if (kTick == null || kTick < bTick || kTick > bTick + fatalFlashWindowTicks) continue;
        if (getEventVictimId(kEv) !== victimId) continue;
        const killerId = getEventActorId(kEv);
        if (killerId === victimId) continue;
        const dedupKey = `${actorId}|${victimId}|${kEv.event_id || kTick}`;
        if (fatalFlashSeen.has(dedupKey)) break;
        fatalFlashSeen.add(dedupKey);
        const actorTeamId = playerTeamMap.get(actorId) || null;
        const flashManDiff = resolveManDiffForEvent(kEv, actorSide, bTick, false);
        pushMistake({
          code: 'FATAL_TEAM_FLASH',
          player_id: actorId,
          team_id: actorTeamId,
          side: actorSide,
          round_id: rid,
          round_number: rn,
          area_callout: normalizeCallout(kEv.victim_area_callout || bEv.area_callout || kEv.area_callout),
          radar_position: kEv.victim_radar_position || bEv.radar_position || null,
          tick: bTick,
          event_ids: [bEv.event_id, kEv.event_id].filter(Boolean),
          weapon_id: 'flashbang',
          metric_value: round2(duration),
          detail: `Team flash (${round2(duration)}s) preceded teammate's death within ${round1((kTick - bTick) / tickRate)}s.`,
          round_context: buildCtx({ teamId: actorTeamId, side: actorSide, tick: bTick, manDiff: flashManDiff }),
        });
        break;
      }
    }

    // v7.0 Action 3.2.2 — TEAM_FLASH_COSTED_DEATH (>= 1.5s team blind & teammate killed within 3.5s)
    const teamFlashCostedSeen = new Set();
    for (const bEv of blindEvents) {
      const actorId = getEventActorId(bEv);
      const victimId = getEventVictimId(bEv);
      const bTick = finiteNum(bEv.tick);
      const duration = finiteNum(bEv.data?.duration ?? bEv.duration);
      if (!actorId || !victimId || actorId === victimId || bTick == null || duration == null) continue;
      if (duration < V7_VERDICT_THRESHOLDS.teamFlashCostedDeathMinSec) continue;
      const actorSide = resolveSideForPlayerInRound(dr, actorId, bEv.data?.attacker_side || bEv.side, playerTeamMap);
      const victimSide = resolveSideForPlayerInRound(dr, victimId, bEv.data?.victim_side, playerTeamMap);
      if (!isSameTeamByLookup(actorId, actorSide, victimId, victimSide, playerTeamMap)) continue;

      for (const kEv of killEvents) {
        const kTick = finiteNum(kEv.tick);
        if (kTick == null || kTick < bTick || kTick > bTick + teamFlashCostedWindowTicks) continue;
        if (getEventVictimId(kEv) !== victimId) continue;
        const killerId = getEventActorId(kEv);
        if (killerId === victimId) continue;
        const kIdKey = kEv.event_id ? String(kEv.event_id) : String(kTick);
        const dedupKey = `${actorId}|${victimId}|${kIdKey}`;
        if (teamFlashCostedSeen.has(dedupKey)) break;
        teamFlashCostedSeen.add(dedupKey);
        supersededFatalFlashKeys.add(`${actorId}|${kIdKey}`);
        const actorTeamId = playerTeamMap.get(actorId) || null;
        const flashManDiff = resolveManDiffForEvent(kEv, actorSide, bTick, false);
        const deathDelaySec = round1((kTick - bTick) / tickRate);
        const bElapsed = (liveStartTick != null && bTick >= liveStartTick && tickRate > 0)
          ? round1((bTick - liveStartTick) / tickRate)
          : null;
        const evIds = [bEv.event_id, kEv.event_id].filter(Boolean);
        pushV7Verdict({
          code: 'TEAM_FLASH_COSTED_DEATH',
          polarity: 'mistake',
          scope: 'player',
          confidence: 'high',
          severity: 'high',
          impact_score: 82,
          category: 'utility',
          round_id: rid,
          round_number: rn,
          tick: bTick,
          round_elapsed_sec: bElapsed,
          player_id: actorId,
          player_ids: [actorId, victimId],
          player_name: playerNames.get(actorId) || null,
          team_id: actorTeamId,
          side: actorSide,
          area_callout: normalizeCallout(kEv.victim_area_callout || bEv.area_callout || kEv.area_callout),
          radar_position: kEv.victim_radar_position || bEv.radar_position || null,
          weapon_id: 'flashbang',
          metric_value: round2(duration),
          event_ids: evIds,
          detail: `Team flash (${round2(duration)}s) blinded ${playerNames.get(victimId) || victimId} who died ${deathDelaySec}s later.`,
          evidence: {
            event_ids: evIds,
            blind_duration_sec: round2(duration),
            death_delay_sec: deathDelaySec,
            victim_id: victimId,
            victim_name: playerNames.get(victimId) || null,
            round_elapsed_sec: bElapsed,
            man_diff: flashManDiff,
          },
          round_context: buildCtx({ teamId: actorTeamId, side: actorSide, tick: bTick, manDiff: flashManDiff, tags: ['team_flash_costed_death'] }),
        });
        break;
      }
    }

    // Secondary TEAM_FLASH_COSTED_DEATH from throw-level team_blind_duration_sec when explicit blinded teammate IDs exist
    for (const ut of throws) {
      if (!ut || normalizeToken(ut.utility_type) !== 'flashbang') continue;
      if (ut.throw_snapshot?.is_post_wipe_noise === true) continue;
      const tbDur = finiteNum(ut.team_blind_duration_sec);
      const actorId = normalizePlayerId(ut.player_id);
      const dTick = finiteNum(ut.detonate_tick ?? ut.throw_tick);
      if (!actorId || dTick == null || tbDur == null || tbDur < V7_VERDICT_THRESHOLDS.teamFlashCostedDeathMinSec) continue;
      const rawBlindedIds = Array.isArray(ut.team_blind_player_ids)
        ? ut.team_blind_player_ids
        : (Array.isArray(ut.data?.team_blind_player_ids) ? ut.data.team_blind_player_ids : []);
      const blindedIds = Array.from(new Set(rawBlindedIds.map((id) => normalizePlayerId(id)).filter((id) => id && id !== actorId)));
      if (!blindedIds.length) continue;
      const actorSide = resolveSideForPlayerInRound(dr, actorId, ut.side, playerTeamMap);
      const actorTeamId = playerTeamMap.get(actorId) || null;
      for (const victimId of blindedIds) {
        const victimSide = resolveSideForPlayerInRound(dr, victimId, null, playerTeamMap);
        if (!isSameTeamByLookup(actorId, actorSide, victimId, victimSide, playerTeamMap)) continue;
        for (const kEv of killEvents) {
          const kTick = finiteNum(kEv.tick);
          if (kTick == null || kTick < dTick || kTick > dTick + teamFlashCostedWindowTicks) continue;
          if (getEventVictimId(kEv) !== victimId) continue;
          if (getEventActorId(kEv) === victimId) continue;
          const kIdKey = kEv.event_id ? String(kEv.event_id) : String(kTick);
          const dedupKey = `${actorId}|${victimId}|${kIdKey}`;
          if (teamFlashCostedSeen.has(dedupKey)) break;
          teamFlashCostedSeen.add(dedupKey);
          supersededFatalFlashKeys.add(`${actorId}|${kIdKey}`);
          const deathDelaySec = round1((kTick - dTick) / tickRate);
          const tElapsed = (liveStartTick != null && dTick >= liveStartTick && tickRate > 0)
            ? round1((dTick - liveStartTick) / tickRate)
            : null;
          const evIds = [ut.throw_id, kEv.event_id].filter(Boolean);
          pushV7Verdict({
            code: 'TEAM_FLASH_COSTED_DEATH',
            polarity: 'mistake',
            scope: 'player',
            confidence: 'high',
            severity: 'high',
            impact_score: 82,
            category: 'utility',
            round_id: rid,
            round_number: rn,
            tick: dTick,
            round_elapsed_sec: tElapsed,
            player_id: actorId,
            player_ids: [actorId, victimId],
            player_name: playerNames.get(actorId) || null,
            team_id: actorTeamId,
            side: actorSide,
            area_callout: normalizeCallout(kEv.victim_area_callout || ut.end_area_callout || kEv.area_callout),
            radar_position: kEv.victim_radar_position || ut.end_radar_position || null,
            weapon_id: 'flashbang',
            metric_value: round2(tbDur),
            event_ids: evIds,
            detail: `Flash throw (${round2(tbDur)}s team blind) preceded ${playerNames.get(victimId) || victimId}'s death by ${deathDelaySec}s.`,
            evidence: {
              event_ids: evIds,
              throw_id: ut.throw_id ? String(ut.throw_id) : null,
              blind_duration_sec: round2(tbDur),
              death_delay_sec: deathDelaySec,
              victim_id: victimId,
              victim_name: playerNames.get(victimId) || null,
              round_elapsed_sec: tElapsed,
              man_diff: resolveManDiffForEvent(kEv, actorSide, dTick, false),
            },
            round_context: buildCtx({ teamId: actorTeamId, side: actorSide, tick: dTick, manDiff: resolveManDiffForEvent(kEv, actorSide, dTick, false), tags: ['team_flash_costed_death'] }),
          });
          break;
        }
      }
    }

    // 5) TEAM_DAMAGE_EXCESS (per-round accumulation)
    for (const dEv of damageEvents) {
      const actorId = getEventActorId(dEv);
      const victimId = getEventVictimId(dEv);
      const dmg = finiteNum(dEv.data?.dmg_health ?? dEv.dmg_health);
      if (!actorId || !victimId || actorId === victimId || dmg == null || dmg <= 0) continue;
      const actorSide = resolveSideForPlayerInRound(dr, actorId, dEv.data?.attacker_side || dEv.side, playerTeamMap);
      const victimSide = resolveSideForPlayerInRound(dr, victimId, dEv.data?.victim_side, playerTeamMap);
      if (!isSameTeamByLookup(actorId, actorSide, victimId, victimSide, playerTeamMap)) continue;

      let rBucket = roundTeamDamageByPlayer.get(actorId);
      if (!rBucket) {
        rBucket = {
          dmg: 0,
          eventIds: [],
          teamId: playerTeamMap.get(actorId) || null,
          side: actorSide,
          lastTick: finiteNum(dEv.tick),
          lastCallout: null,
          lastRadarPos: null,
          lastWeapon: dEv.weapon_id || null,
        };
        roundTeamDamageByPlayer.set(actorId, rBucket);
      }
      rBucket.dmg += dmg;
      if (dEv.event_id) rBucket.eventIds.push(String(dEv.event_id));
      const dTick = finiteNum(dEv.tick);
      if (dTick != null) rBucket.lastTick = dTick;
      const c = normalizeCallout(dEv.victim_area_callout || dEv.area_callout);
      if (c) rBucket.lastCallout = c;
      const rp = dEv.victim_radar_position || dEv.radar_position || null;
      if (rp) rBucket.lastRadarPos = rp;
      if (dEv.weapon_id) rBucket.lastWeapon = String(dEv.weapon_id);

      let mBucket = teamDamageTotalByPlayer.get(actorId);
      if (!mBucket) {
        mBucket = { dmg: 0, eventIds: [], teamId: playerTeamMap.get(actorId) || null, side: actorSide, alreadyFlaggedRound: false };
        teamDamageTotalByPlayer.set(actorId, mBucket);
      }
      mBucket.dmg += dmg;
      if (dEv.event_id) mBucket.eventIds.push(String(dEv.event_id));
    }

    for (const [actorId, rBucket] of roundTeamDamageByPlayer.entries()) {
      if (rBucket.dmg >= MISTAKE_THRESHOLDS.teamDamageRoundThreshold) {
        const mBucket = teamDamageTotalByPlayer.get(actorId);
        if (mBucket) mBucket.alreadyFlaggedRound = true;
        const tdManDiff = resolveManDiffForEvent(null, rBucket.side, rBucket.lastTick, false);
        pushMistake({
          code: 'TEAM_DAMAGE_EXCESS',
          player_id: actorId,
          team_id: rBucket.teamId,
          side: rBucket.side,
          round_id: rid,
          round_number: rn,
          area_callout: rBucket.lastCallout,
          radar_position: rBucket.lastRadarPos,
          tick: rBucket.lastTick,
          event_ids: rBucket.eventIds,
          weapon_id: rBucket.lastWeapon,
          metric_value: round1(rBucket.dmg),
          detail: `Dealt ${round1(rBucket.dmg)} team damage in round ${rn ?? '?'}.`,
          round_context: buildCtx({ teamId: rBucket.teamId, side: rBucket.side, tick: rBucket.lastTick, manDiff: tdManDiff }),
        });
      }
    }

    // 4) Collect wasted utility throw records (Model C v2 per-round + legacy match-level fallback)
    const roundModelCWastedByPlayer = new Map();
    for (const ut of throws) {
      const pid = normalizePlayerId(ut?.player_id);
      if (!pid) continue;
      const uType = normalizeToken(ut.utility_type);
      const rawTier = typeof ut.utility_impact_tier === 'string' ? ut.utility_impact_tier.trim() : '';
      const hasModelCTier = rawTier.length > 0;
      const isPostWipeNoise = ut.throw_snapshot?.is_post_wipe_noise === true;
      const selfBlindSec = finiteNum(ut.self_blind_duration_sec) ?? 0;
      const teamBlindSec = finiteNum(ut.team_blind_duration_sec) ?? 0;
      const teamDmg = finiteNum(ut.team_damage ?? ut.friendly_damage) ?? 0;
      const rawMcConf = typeof ut.utility_confidence === 'string' ? ut.utility_confidence.trim().toLowerCase() : '';
      const alignedMcConf = rawMcConf === 'high'
        ? 'high'
        : (rawMcConf === 'low' || rawMcConf === 'none' ? 'low' : 'medium');
      const rawUtVer = typeof ut.utility_model_version === 'string' ? ut.utility_model_version.trim().toLowerCase() : '';
      const isModelCV2Throw = rawUtVer.startsWith('model_c_2') || capabilities.hasModelCV2;
      const item = {
        roundNumber: rn,
        roundId: rid,
        tick: finiteNum(ut.detonate_tick ?? ut.throw_tick),
        throwId: ut.throw_id ? String(ut.throw_id) : null,
        callout: normalizeCallout(ut.end_area_callout || ut.start_area_callout),
        radarPos: ut.end_radar_position || ut.start_radar_position || null,
        teamId: playerTeamMap.get(pid) || null,
        side: resolveSideForPlayerInRound(dr, pid, ut.side, playerTeamMap),
        weaponId: uType || null,
        modelCTier: hasModelCTier ? rawTier : null,
        modelCConf: alignedMcConf,
        isModelCV2: isModelCV2Throw,
        selfBlindSec,
        teamBlindSec,
        teamDmg,
        isCostlySelfOrTeam: selfBlindSec >= V7_VERDICT_THRESHOLDS.wastedUtilitySelfBlindMinSec
          || teamBlindSec >= V7_VERDICT_THRESHOLDS.wastedUtilityTeamBlindMinSec
          || teamDmg >= V7_VERDICT_THRESHOLDS.wastedUtilityTeamDamageMin,
      };
      if (hasModelCTier && rawTier === 'wasted_failed' && !isPostWipeNoise) {
        if (!roundModelCWastedByPlayer.has(pid)) roundModelCWastedByPlayer.set(pid, []);
        roundModelCWastedByPlayer.get(pid).push(item);
      }
      const allowLegacyMolotov = !hasModelCTier || rawTier === 'wasted_failed';
      if (isMolotovOrInc(uType) && allowLegacyMolotov) {
        if (ut.popped_midair === true) {
          if (!wastedMidairMolotovs.has(pid)) wastedMidairMolotovs.set(pid, []);
          wastedMidairMolotovs.get(pid).push(item);
        }
        const mPos = ut.end_position || ut.end_radar_position || null;
        const mTick = finiteNum(ut.detonate_tick ?? ut.throw_tick);
        if (mPos && mTick != null && activeSmokes.length) {
          const hitSmoke = activeSmokes.find((sm) => {
            if (mTick < sm.detTick || mTick > sm.detTick + smokeDurationTicks) return false;
            const d = worldDist2D(mPos, sm.pos);
            return d != null && d <= MISTAKE_THRESHOLDS.smokeRadiusUnits;
          });
          if (hitSmoke) {
            if (!molotovInSmokeByPlayer.has(pid)) molotovInSmokeByPlayer.set(pid, []);
            molotovInSmokeByPlayer.get(pid).push({ ...item, smokeEventId: hitSmoke.eventId || null });
          }
        }
      } else if (isHeOrFlashType(uType) && !hasModelCTier && ut.failed === true) {
        // Legacy fallback ONLY when Model C v2 utility_impact_tier is absent
        if (!wastedHeFlashes.has(pid)) wastedHeFlashes.set(pid, []);
        wastedHeFlashes.get(pid).push(item);
      }
    }

    // Emit per-round Model C v2 WASTED_UTILITY_CLUSTER verdicts
    const confRank = { low: 0, medium: 1, high: 2 };
    const rankToConf = ['low', 'medium', 'high'];
    for (const [pid, wList] of roundModelCWastedByPlayer.entries()) {
      const costlyItems = wList.filter((w) => w.isCostlySelfOrTeam);
      if (wList.length < V7_VERDICT_THRESHOLDS.wastedUtilityRoundMinCount && !costlyItems.length) continue;
      const triggerList = wList.length >= V7_VERDICT_THRESHOLDS.wastedUtilityRoundMinCount ? wList : costlyItems;
      const minRank = triggerList.reduce((acc, w) => Math.min(acc, confRank[w.modelCConf] ?? 1), 2);
      const allModelCV2 = triggerList.every((w) => w.isModelCV2 === true);
      let clusterConf = rankToConf[minRank] || 'medium';
      // Legacy Model C v1 without wall/path checks must not emit high-confidence verdicts
      if (!allModelCV2 && clusterConf === 'high') {
        clusterConf = 'medium';
      }
      const clusterSev = costlyItems.length > 0 && clusterConf === 'high' ? 'high' : 'medium';
      const first = triggerList[0];
      const wElapsed = (liveStartTick != null && first.tick != null && first.tick >= liveStartTick && tickRate > 0)
        ? round1((first.tick - liveStartTick) / tickRate)
        : null;
      const throwIds = triggerList.map((w) => w.throwId).filter(Boolean);
      const wTypes = Array.from(new Set(triggerList.map((w) => w.weaponId).filter(Boolean)));
      modelCWastedVerdictPlayers.add(pid);
      pushV7Verdict({
        code: 'WASTED_UTILITY_CLUSTER',
        polarity: 'mistake',
        scope: 'player',
        confidence: clusterConf,
        severity: clusterSev,
        impact_score: clusterSev === 'high' ? 72 : 56,
        category: 'utility',
        round_id: rid,
        round_number: rn,
        tick: first.tick,
        round_elapsed_sec: wElapsed,
        player_id: pid,
        player_ids: [pid],
        player_name: playerNames.get(pid) || null,
        team_id: first.teamId,
        side: first.side,
        area_callout: first.callout,
        radar_position: first.radarPos,
        weapon_id: first.weaponId || null,
        metric_value: triggerList.length,
        event_ids: throwIds,
        detail: triggerList.length >= 2
          ? `${triggerList.length} Model C wasted_failed utility throw(s) in round ${rn ?? '?'} (${wTypes.join(', ')}).`
          : `Costly Model C wasted_failed ${first.weaponId || 'utility'} throw in round ${rn ?? '?'}.`,
        evidence: {
          source: allModelCV2 ? 'model_c_v2' : 'model_c_v1_legacy',
          event_ids: throwIds,
          wasted_count: triggerList.length,
          utility_types: wTypes,
          costly_self_or_team: costlyItems.length > 0,
          max_self_blind_sec: round2(Math.max(0, ...triggerList.map((w) => w.selfBlindSec))),
          max_team_blind_sec: round2(Math.max(0, ...triggerList.map((w) => w.teamBlindSec))),
          max_team_damage: round1(Math.max(0, ...triggerList.map((w) => w.teamDmg))),
          round_elapsed_sec: wElapsed,
        },
        round_context: buildCtx({ teamId: first.teamId, side: first.side, tick: first.tick, manDiff: resolveManDiffForEvent(null, first.side, first.tick, false), tags: ['model_c_v2_wasted_cluster'] }),
      });
    }

    // 6) EXPOSED_BOMB_PLANT
    for (const bpEv of bombPlantedEvents) {
      const planterId = getEventActorId(bpEv);
      const bpTick = finiteNum(bpEv.tick);
      if (!planterId || bpTick == null) continue;
      const bpPos = resolveBombPosition(bpEv);
      const hasCoverSmoke = hasActiveFriendlySmokeNearPlant(activeSmokes, bpPos, bpTick, tickRate);
      if (hasCoverSmoke) continue;

      const plantDeath = killEvents.find((kEv) => {
        const kTick = finiteNum(kEv.tick);
        if (kTick == null) return false;
        if (getEventVictimId(kEv) !== planterId) return false;
        return kTick >= bpTick - Math.round(0.5 * tickRate) && kTick <= bpTick + exposedPlantWindowTicks;
      });
      if (plantDeath) {
        const planterTeamId = playerTeamMap.get(planterId) || null;
        const planterSide = resolveSideForPlayerInRound(dr, planterId, bpEv.data?.attacker_side || bpEv.side || 'T', playerTeamMap);
        const plantManDiff = resolveManDiffForEvent(bpEv, planterSide, bpTick, false);
        const prePlantCtx = buildCtx({ teamId: planterTeamId, side: planterSide, tick: bpTick, manDiff: plantManDiff });
        const plantBuyTier = resolveTeamBuyTier(dr, planterTeamId);
        const tags = [];
        let sev = MISTAKE_DEFINITIONS.EXPOSED_BOMB_PLANT.severity;
        const roundTimeSec = finiteNum(dr?.boundaries?.round_time_sec) > 0
          ? Number(dr.boundaries.round_time_sec)
          : MISTAKE_THRESHOLDS.defaultRoundTimeSec;
        const timeLeftAtPlant = liveStartTick != null && bpTick >= liveStartTick
          ? Math.max(0, round1(roundTimeSec - (bpTick - liveStartTick) / tickRate))
          : null;
        if (plantManDiff != null && plantManDiff <= -2) {
          sev = 'low';
          tags.push('desperation_plant');
        } else if (timeLeftAtPlant != null && timeLeftAtPlant <= MISTAKE_THRESHOLDS.desperationPlantTimeSec) {
          sev = 'low';
          tags.push('low_time_plant');
        } else if (plantBuyTier === 'eco' || plantBuyTier === 'pistol') {
          sev = 'low';
          tags.push('eco_plant_attempt');
        }
        const finalCtx = sanitizeRoundContext({
          ...prePlantCtx,
          phase: 'pre_plant',
          time_left_sec: timeLeftAtPlant,
          tradeable_window: resolveDeathTradeableWindow(plantDeath),
          context_tags: tags,
        });
        pushMistake({
          code: 'EXPOSED_BOMB_PLANT',
          severity: sev,
          player_id: planterId,
          team_id: planterTeamId,
          side: planterSide,
          round_id: rid,
          round_number: rn,
          area_callout: normalizeCallout(bpEv.area_callout || plantDeath.victim_area_callout),
          radar_position: bpEv.radar_position || plantDeath.victim_radar_position || null,
          tick: finiteNum(plantDeath.tick) ?? bpTick,
          event_ids: [bpEv.event_id, plantDeath.event_id].filter(Boolean),
          weapon_id: 'c4',
          metric_value: round2(Math.max(0, ((finiteNum(plantDeath.tick) ?? bpTick) - bpTick) / tickRate)),
          detail: 'Planter was killed during or within 2s after planting with no smoke cover.',
          round_context: finalCtx,
        });
      }
    }

    // 7) LATE_RETAKE_NO_TIME
    if (bombPlantedEvents.length && bombExplodedEvents.length) {
      const plantEv = bombPlantedEvents[0];
      const explodeEv = bombExplodedEvents[0];
      const plantTick = finiteNum(plantEv.tick);
      const explodeTick = finiteNum(explodeEv.tick);
      if (plantTick != null && explodeTick != null && explodeTick >= plantTick) {
        const defusers = new Set(bombDefuseStartEvents.map((e) => getEventActorId(e)).filter(Boolean));
        // Build CT candidate list from explicit surviving CT roster if available
        const ctCandidates = new Set();
        if (Array.isArray(dr.surviving_ct_player_ids)) {
          for (const id of dr.surviving_ct_player_ids) {
            const np = normalizePlayerId(id);
            if (np) ctCandidates.add(np);
          }
        } else {
          for (const [pid, tid] of playerTeamMap.entries()) {
            const side = normalizeSide(dr.side_by_team?.[tid]);
            if (side === 'CT' && !deadInRound.has(pid)) ctCandidates.add(pid);
          }
        }
        // Check explicit late-retake tick if provided, otherwise remaining time at decision point <= 0
        const bombTimerTicks = Math.round(MISTAKE_THRESHOLDS.bombTimerSec * tickRate);
        const deadlineTick = plantTick + bombTimerTicks;
        for (const ctPid of ctCandidates) {
          if (defusers.has(ctPid)) continue;
          const playerKitHint = dr.defuse_kits_by_player?.[ctPid]
            ?? dr.defuse_kits_by_player?.[ctPid.replace(/^steam:/, '')]
            ?? null;
          const minNeededSec = playerKitHint === false
            ? MISTAKE_THRESHOLDS.defuseNoKitSec
            : MISTAKE_THRESHOLDS.defuseKitSec;
          const remainingAtCheck = finiteNum(dr.late_retake_remaining_sec_by_player?.[ctPid]);
          const effectiveRemainingSec = remainingAtCheck != null
            ? remainingAtCheck
            : Math.max(0, (deadlineTick - explodeTick) / tickRate);
          if (effectiveRemainingSec >= minNeededSec) continue;
          const tookFinalDamage = damageEvents.some((dEv) => {
            const dt = finiteNum(dEv.tick);
            if (dt == null || dt < explodeTick - quietWindowTicks || dt > explodeTick) return false;
            return getEventVictimId(dEv) === ctPid && numPositive(dEv.data?.dmg_health ?? dEv.dmg_health);
          });
          if (tookFinalDamage) continue;
          const ctTeamId = playerTeamMap.get(ctPid) || null;
          const retakeManDiff = resolveManDiffForEvent(explodeEv, 'CT', explodeTick, true);
          const isExplicitSave = dr.is_save_round === true || dr.save_players?.includes?.(ctPid);
          // Saving weapons in a severe disadvantage (e.g. 1v3 / 1v4 / 2v4) with no defuse time is correct CS2 play
          if (isExplicitSave || (retakeManDiff != null && retakeManDiff <= -2)) continue;
          const retakeTags = ['retake_low_time'];
          pushMistake({
            code: 'LATE_RETAKE_NO_TIME',
            player_id: ctPid,
            team_id: ctTeamId,
            side: 'CT',
            round_id: rid,
            round_number: rn,
            area_callout: normalizeCallout(plantEv.area_callout || explodeEv.area_callout),
            radar_position: plantEv.radar_position || explodeEv.radar_position || null,
            tick: explodeTick,
            event_ids: [plantEv.event_id, explodeEv.event_id].filter(Boolean),
            weapon_id: 'c4',
            metric_value: round2(effectiveRemainingSec),
            detail: `Survived explosion without attempting defuse with < ${minNeededSec}s remaining.`,
            round_context: sanitizeRoundContext({
              buy_tier: resolveTeamBuyTier(dr, ctTeamId),
              man_diff: retakeManDiff,
              phase: 'retake',
              time_left_sec: effectiveRemainingSec,
              tradeable_window: null,
              context_tags: retakeTags,
            }),
          });
        }
      }
    }

    // v7.0 Action 3.2.3 — Team Mistake Verdicts (scope: 'team')
    const buyTierRank = { eco: 1, pistol: 1, half: 2, force: 3, full_buy: 4 };
    const resolveTeamIdForSide = (side) => {
      if (dr?.side_by_team && typeof dr.side_by_team === 'object') {
        for (const [tid, s] of Object.entries(dr.side_by_team)) {
          if (normalizeSide(s) === side) return tid;
        }
      }
      for (const [, tid] of playerTeamMap.entries()) {
        if (normalizeSide(dr?.side_by_team?.[tid]) === side) return tid;
      }
      return null;
    };
    const resolveTeamAvgEquipment = (teamId, side) => {
      if (!dr?.economy || !teamId) return null;
      const direct = finiteNum(dr.economy.team_avg_equipment_values?.[teamId]);
      if (direct != null && direct >= 0) return Math.round(direct);
      const total = finiteNum(dr.economy.team_start_values?.[teamId] ?? dr.economy.team_equipment_values?.[teamId]);
      const count = side && rosterCounts[side] > 0 ? rosterCounts[side] : 5;
      if (total != null && total >= 0 && count > 0) return Math.round(total / count);
      return null;
    };
    const validCombatKills = annotatedKills
      .filter((kEv) => {
        const kTick = finiteNum(kEv.tick);
        if (kTick == null) return false;
        if (roundEndTick != null && kTick > roundEndTick) return false;
        const vId = kEv._vicId;
        const aId = getEventActorId(kEv);
        if (!vId) return false;
        const isNonPlayer = !aId
          || aId === vId
          || kEv.data?.elimination_kind === 'self_elimination'
          || kEv.data?.elimination_kind === 'disconnect'
          || kEv.data?.credits_player_kill_stat === false
          || normalizeToken(kEv.weapon_id) === 'world';
        return !isNonPlayer;
      })
      .sort((a, b) => Number(a.tick) - Number(b.tick));

    const roundWinnerSideTeam = resolveRoundWinnerSide(dr, rn);
    const loserSide = roundWinnerSideTeam ? (roundWinnerSideTeam === 'CT' ? 'T' : 'CT') : null;
    const winnerTeamId = roundWinnerSideTeam ? resolveTeamIdForSide(roundWinnerSideTeam) : null;
    const loserTeamId = loserSide ? resolveTeamIdForSide(loserSide) : null;
    const winnerBuyTier = resolveTeamBuyTier(dr, winnerTeamId);
    const loserBuyTier = resolveTeamBuyTier(dr, loserTeamId);
    const winnerAvgEq = resolveTeamAvgEquipment(winnerTeamId, roundWinnerSideTeam);
    const loserAvgEq = resolveTeamAvgEquipment(loserTeamId, loserSide);
    const equipDiff = (loserAvgEq != null && winnerAvgEq != null) ? Math.round(loserAvgEq - winnerAvgEq) : null;

    const isKillTradedWithinWindow = (kEv) => {
      if (kEv.data?.trade_window_status === 'traded') return true;
      const kTick = finiteNum(kEv.tick);
      const killerId = getEventActorId(kEv);
      const victimId = kEv._vicId;
      const vicSide = kEv._vicSide;
      if (kTick == null || !killerId || !victimId) return false;
      for (const other of validCombatKills) {
        const oTick = finiteNum(other.tick);
        if (oTick == null || oTick < kTick || oTick > kTick + tradeWindowTicks) continue;
        if (other._vicId !== killerId) continue;
        const traderId = getEventActorId(other);
        if (!traderId || traderId === victimId) continue;
        if (isSameTeamByLookup(traderId, other.data?.attacker_side || other.side, victimId, vicSide, playerTeamMap)) {
          return true;
        }
      }
      return false;
    };

    // Team Rule 1: MAN_ADVANTAGE_THROWN
    if (loserSide && roundWinnerSideTeam && rosterCounts.CT >= 2 && rosterCounts.T >= 2 && validCombatKills.length >= 2) {
      let aliveCT = rosterCounts.CT;
      let aliveT = rosterCounts.T;
      let bestPeak = null;
      const loserIsNotEco = loserBuyTier !== 'eco' && loserBuyTier !== 'pistol';
      const eqAdvantageOrEven = equipDiff != null
        ? equipDiff >= -300
        : (loserBuyTier && winnerBuyTier ? (buyTierRank[loserBuyTier] ?? 0) >= (buyTierRank[winnerBuyTier] ?? 0) : true);

      for (let i = 0; i < validCombatKills.length; i += 1) {
        const kEv = validCombatKills[i];
        if (kEv._vicSide === 'CT') aliveCT = Math.max(0, aliveCT - 1);
        else if (kEv._vicSide === 'T') aliveT = Math.max(0, aliveT - 1);
        const ownAlive = loserSide === 'CT' ? aliveCT : aliveT;
        const enemyAlive = loserSide === 'CT' ? aliveT : aliveCT;
        let rank = 0;
        let isHigh = false;
        if (ownAlive === 5 && enemyAlive <= 3) {
          rank = 3;
          isHigh = true;
        } else if (ownAlive === 5 && enemyAlive === 4 && loserIsNotEco && eqAdvantageOrEven) {
          rank = 2;
          isHigh = true;
        } else if (ownAlive === 4 && enemyAlive <= 2) {
          rank = 2;
          isHigh = true;
        } else if (ownAlive === 4 && enemyAlive === 3 && loserIsNotEco) {
          rank = 1;
          isHigh = false;
        }
        if (rank > 0 && (!bestPeak || rank > bestPeak.rank)) {
          bestPeak = {
            rank,
            isHigh,
            idx: i,
            ownAlive,
            enemyAlive,
            tick: finiteNum(kEv.tick),
          };
        }
      }

      if (bestPeak) {
        let curRun = [];
        let maxRun = [];
        for (let i = bestPeak.idx + 1; i < validCombatKills.length; i += 1) {
          const kEv = validCombatKills[i];
          if (kEv._vicSide === loserSide && !isKillTradedWithinWindow(kEv)) {
            curRun.push(kEv);
            if (curRun.length > maxRun.length) maxRun = [...curRun];
          } else {
            curRun = [];
          }
        }
        if (maxRun.length >= 2) {
          const peakElapsed = (liveStartTick != null && bestPeak.tick != null && bestPeak.tick >= liveStartTick && tickRate > 0)
            ? round1((bestPeak.tick - liveStartTick) / tickRate)
            : null;
          const involvedPids = Array.from(new Set(maxRun.map((e) => e._vicId).filter(Boolean)));
          const evIds = maxRun.map((e) => e.event_id).filter(Boolean);
          const conf = bestPeak.isHigh ? 'high' : 'medium';
          const untradedSeq = maxRun.map((e) => {
            const eTick = finiteNum(e.tick);
            const eSec = (liveStartTick != null && eTick != null && eTick >= liveStartTick && tickRate > 0)
              ? round1((eTick - liveStartTick) / tickRate)
              : null;
            const eCallout = normalizeCallout(e.victim_area_callout || e.target_area_callout || e.area_callout);
            const eFlash = Boolean(e.data?.assistedflash ?? e.data?.assisted_flash ?? e.data?.flash_assisted);
            const eMateM = finiteNum(e.data?.teammate_nearest_m ?? e.data?.nearest_teammate_m);
            const eVicName = e._vicId ? (playerNames.get(e._vicId) || null) : null;
            return {
              callout: eCallout,
              elapsed_sec: eSec,
              tick: eTick,
              victim_id: e._vicId || null,
              victim_name: eVicName,
              flash_assisted: eFlash,
              teammate_nearest_m: eMateM != null ? round1(eMateM) : null,
            };
          });
          const seqParts = untradedSeq.map((s) => {
            const zone = s.callout || 'unknown zone';
            const time = s.elapsed_sec != null ? ` ${s.elapsed_sec}s` : '';
            const tags = [];
            if (s.flash_assisted) tags.push('flash-assisted');
            if (s.teammate_nearest_m != null && s.teammate_nearest_m > V7_VERDICT_THRESHOLDS.missedTradeMaxMeters) {
              tags.push(`${s.teammate_nearest_m}m isolated`);
            } else if (s.teammate_nearest_m != null) {
              tags.push(`mate ${s.teammate_nearest_m}m`);
            }
            return `${zone}${time}${tags.length ? ` [${tags.join(', ')}]` : ''}`;
          });
          pushV7Verdict({
            code: 'MAN_ADVANTAGE_THROWN',
            polarity: 'mistake',
            scope: 'team',
            confidence: conf,
            severity: bestPeak.isHigh ? 'high' : 'medium',
            impact_score: bestPeak.rank === 3 ? 88 : (bestPeak.isHigh ? 80 : 62),
            category: 'teamplay',
            round_id: rid,
            round_number: rn,
            tick: bestPeak.tick,
            round_elapsed_sec: peakElapsed,
            player_id: null,
            player_ids: involvedPids,
            player_name: null,
            team_id: loserTeamId,
            side: loserSide,
            area_callout: normalizeCallout(maxRun[0]?.victim_area_callout || maxRun[0]?.target_area_callout || maxRun[0]?.area_callout),
            radar_position: maxRun[0]?.victim_radar_position || maxRun[0]?.radar_position || null,
            weapon_id: null,
            metric_value: maxRun.length,
            event_ids: evIds,
            detail: `Lost round ${rn ?? '?'} after leading ${bestPeak.ownAlive}v${bestPeak.enemyAlive} (${maxRun.length} consecutive untraded deaths: ${seqParts.join(' -> ')}).`,
            evidence: {
              peak_scoreline: `${bestPeak.ownAlive}v${bestPeak.enemyAlive}`,
              peak_own_alive: bestPeak.ownAlive,
              peak_enemy_alive: bestPeak.enemyAlive,
              consecutive_untraded_deaths: maxRun.length,
              untraded_deaths_sequence: untradedSeq,
              loser_buy_tier: loserBuyTier,
              winner_buy_tier: winnerBuyTier,
              avg_equip_diff: equipDiff,
              winner_side: roundWinnerSideTeam,
              event_ids: evIds,
            },
            round_context: buildCtx({ teamId: loserTeamId, side: loserSide, tick: bestPeak.tick, manDiff: bestPeak.ownAlive - bestPeak.enemyAlive, tags: ['man_advantage_thrown'] }),
          });
        }
      }
    }

    // Team Rule 2: ANTI_ECO_UPSET_COLLAPSE
    if (loserSide && roundWinnerSideTeam) {
      const winnerIsEcoOrPistol = winnerBuyTier === 'eco' || winnerBuyTier === 'pistol';
      const loserNotEcoOrPistol = loserBuyTier != null && loserBuyTier !== 'eco' && loserBuyTier !== 'pistol';
      const meetsAntiEco = winnerIsEcoOrPistol
        && loserNotEcoOrPistol
        && (equipDiff != null ? equipDiff >= V7_VERDICT_THRESHOLDS.antiEcoEquipDiffMin : loserBuyTier === 'full_buy');
      if (meetsAntiEco) {
        const firstLoserDeaths = validCombatKills.filter((k) => k._vicSide === loserSide).slice(0, 3);
        const firstDeathDetails = firstLoserDeaths.map((k) => ({
          player_id: k._vicId,
          area_callout: normalizeCallout(k.victim_area_callout || k.area_callout),
          tick: finiteNum(k.tick),
          lost_weapon: normalizeToken(k.data?.victim_active_weapon || k.data?.victim_primary_weapon || '') || null,
        }));
        const lostWeapons = firstDeathDetails.map((d) => d.lost_weapon).filter(Boolean);
        const firstTick = firstLoserDeaths.length ? finiteNum(firstLoserDeaths[0].tick) : liveStartTick;
        const firstElapsed = (liveStartTick != null && firstTick != null && firstTick >= liveStartTick && tickRate > 0)
          ? round1((firstTick - liveStartTick) / tickRate)
          : null;
        const evIds = firstLoserDeaths.map((k) => k.event_id).filter(Boolean);
        const involvedPids = Array.from(new Set(firstLoserDeaths.map((k) => k._vicId).filter(Boolean)));
        pushV7Verdict({
          code: 'ANTI_ECO_UPSET_COLLAPSE',
          polarity: 'mistake',
          scope: 'team',
          confidence: 'high',
          severity: 'high',
          impact_score: 90,
          category: 'economy',
          round_id: rid,
          round_number: rn,
          tick: firstTick,
          round_elapsed_sec: firstElapsed,
          player_id: null,
          player_ids: involvedPids,
          player_name: null,
          team_id: loserTeamId,
          side: loserSide,
          area_callout: firstDeathDetails[0]?.area_callout || null,
          radar_position: firstLoserDeaths[0]?.victim_radar_position || firstLoserDeaths[0]?.radar_position || null,
          weapon_id: lostWeapons[0] || null,
          metric_value: equipDiff != null ? equipDiff : 1,
          event_ids: evIds,
          detail: equipDiff != null
            ? `Lost anti-eco round ${rn ?? '?'} (${loserBuyTier} vs ${winnerBuyTier}, +$${equipDiff}/player advantage).`
            : `Lost anti-eco round ${rn ?? '?'} (${loserBuyTier} vs ${winnerBuyTier}).`,
          evidence: {
            loser_buy_tier: loserBuyTier,
            winner_buy_tier: winnerBuyTier,
            loser_avg_equipment: loserAvgEq,
            winner_avg_equipment: winnerAvgEq,
            equip_diff: equipDiff,
            first_deaths: firstDeathDetails,
            lost_weapons: lostWeapons,
            winner_side: roundWinnerSideTeam,
            event_ids: evIds,
          },
          round_context: buildCtx({ teamId: loserTeamId, side: loserSide, tick: firstTick, tags: ['anti_eco_upset_collapse'] }),
        });
      }
    }

    // Team Rule 3: MULTI_DEATH_CLUSTER (>=3 same-team untraded deaths within <=5.0s, <=750u & same deck or same callout)
    const clusterWindowTicks = Math.round(V7_VERDICT_THRESHOLDS.multiDeathClusterWindowSec * tickRate);
    for (const side of ['CT', 'T']) {
      const sideKills = validCombatKills.filter((k) => k._vicSide === side);
      if (sideKills.length < V7_VERDICT_THRESHOLDS.multiDeathClusterMinCount) continue;
      const getKillDeck = (kEv) => {
        const rp = kEv.victim_radar_position || kEv.target_radar_position || kEv.radar_position || null;
        return normalizeDeckToken(kEv.data?.victim_level ?? kEv.level ?? rp?.level ?? rp?.layer);
      };
      const getKillPos = (kEv) => getEventWorldPos(kEv) || (kEv.victim_position && finiteNum(kEv.victim_position.x) != null ? kEv.victim_position : null);
      const getKillZ = (kEv) => {
        const p = getKillPos(kEv);
        return finiteNum(p?.z ?? kEv.data?.victim_z);
      };
      const getKillCallout = (kEv) => normalizeCallout(kEv.victim_area_callout || kEv.target_area_callout || kEv.area_callout);
      const areSameDeck = (a, b) => {
        const dA = getKillDeck(a);
        const dB = getKillDeck(b);
        if (dA && dB && dA !== dB) return false;
        const zA = getKillZ(a);
        const zB = getKillZ(b);
        if (zA != null && zB != null && Math.abs(zA - zB) > V7_VERDICT_THRESHOLDS.sameDeckMaxDzUnits) return false;
        return true;
      };

      let bestCluster = null;
      for (let i = 0; i < sideKills.length; i += 1) {
        const anchor = sideKills[i];
        const aTick = Number(anchor.tick);
        const aPos = getKillPos(anchor);
        const aCallout = getKillCallout(anchor);
        const group = [];
        let maxDist = 0;
        let usedProximity = false;
        for (let j = i; j < sideKills.length; j += 1) {
          const cand = sideKills[j];
          const cTick = Number(cand.tick);
          if (cTick - aTick > clusterWindowTicks) break;
          if (isKillTradedWithinWindow(cand)) continue;
          if (!areSameDeck(anchor, cand)) continue;
          const cPos = getKillPos(cand);
          const cCallout = getKillCallout(cand);
          let closeMatch = false;
          if (aPos && cPos) {
            const dist = worldDist2D(aPos, cPos);
            if (dist != null && dist <= V7_VERDICT_THRESHOLDS.multiDeathClusterRadiusUnits) {
              closeMatch = true;
              usedProximity = true;
              if (dist > maxDist) maxDist = dist;
            }
          } else if (aCallout && cCallout && aCallout.toLowerCase() === cCallout.toLowerCase()) {
            closeMatch = true;
          }
          if (closeMatch) group.push(cand);
        }
        const uniqueVictims = new Set(group.map((g) => g._vicId).filter(Boolean));
        if (uniqueVictims.size >= V7_VERDICT_THRESHOLDS.multiDeathClusterMinCount) {
          const spanSec = round1((Number(group[group.length - 1].tick) - Number(group[0].tick)) / tickRate);
          if (!bestCluster || uniqueVictims.size > bestCluster.count || (uniqueVictims.size === bestCluster.count && spanSec < bestCluster.spanSec)) {
            bestCluster = { group, count: uniqueVictims.size, spanSec, maxDist: usedProximity ? round1(maxDist) : null };
          }
        }
      }

      // 4K/5K rapid wipe fallback: losing >=4 teammates within <=5.0s & <=750u on same deck is still a cluster even if the lone survivor later kills the attacker.
      if (!bestCluster && sideKills.length >= 4) {
        for (let i = 0; i < sideKills.length; i += 1) {
          const anchor = sideKills[i];
          const aTick = Number(anchor.tick);
          const aPos = getKillPos(anchor);
          const aCallout = getKillCallout(anchor);
          const group = [];
          let maxDist = 0;
          let usedProximity = false;
          for (let j = i; j < sideKills.length; j += 1) {
            const cand = sideKills[j];
            const cTick = Number(cand.tick);
            if (cTick - aTick > clusterWindowTicks) break;
            if (!areSameDeck(anchor, cand)) continue;
            const cPos = getKillPos(cand);
            const cCallout = getKillCallout(cand);
            let closeMatch = false;
            if (aPos && cPos) {
              const dist = worldDist2D(aPos, cPos);
              if (dist != null && dist <= V7_VERDICT_THRESHOLDS.multiDeathClusterRadiusUnits) {
                closeMatch = true;
                usedProximity = true;
                if (dist > maxDist) maxDist = dist;
              }
            } else if (aCallout && cCallout && aCallout.toLowerCase() === cCallout.toLowerCase()) {
              closeMatch = true;
            }
            if (closeMatch) group.push(cand);
          }
          const uniqueVictims = new Set(group.map((g) => g._vicId).filter(Boolean));
          if (uniqueVictims.size >= 4) {
            const spanSec = round1((Number(group[group.length - 1].tick) - Number(group[0].tick)) / tickRate);
            if (!bestCluster || uniqueVictims.size > bestCluster.count || (uniqueVictims.size === bestCluster.count && spanSec < bestCluster.spanSec)) {
              bestCluster = { group, count: uniqueVictims.size, spanSec, maxDist: usedProximity ? round1(maxDist) : null };
            }
          }
        }
      }

      if (bestCluster) {
        const cg = bestCluster.group;
        const firstTick = Number(cg[0].tick);
        const cElapsed = (liveStartTick != null && firstTick >= liveStartTick && tickRate > 0)
          ? round1((firstTick - liveStartTick) / tickRate)
          : null;
        const victimIds = Array.from(new Set(cg.map((k) => k._vicId).filter(Boolean)));
        const evIds = cg.map((k) => k.event_id).filter(Boolean);
        const callouts = Array.from(new Set(cg.map((k) => getKillCallout(k)).filter(Boolean)));
        const decks = cg.map((k) => getKillDeck(k)).filter(Boolean);
        const dominantDeck = decks.length ? decks[0] : null;
        const cTeamId = resolveTeamIdForSide(side);
        pushV7Verdict({
          code: 'MULTI_DEATH_CLUSTER',
          polarity: 'mistake',
          scope: 'team',
          confidence: 'high',
          severity: 'high',
          impact_score: bestCluster.count >= 4 ? 92 : 84,
          category: 'teamplay',
          round_id: rid,
          round_number: rn,
          tick: firstTick,
          round_elapsed_sec: cElapsed,
          player_id: null,
          player_ids: victimIds,
          player_name: null,
          team_id: cTeamId,
          side,
          area_callout: callouts[0] || null,
          radar_position: cg[0].victim_radar_position || cg[0].radar_position || null,
          weapon_id: null,
          metric_value: bestCluster.count,
          event_ids: evIds,
          detail: `${bestCluster.count} ${side} players died untraded within ${bestCluster.spanSec}s${callouts[0] ? ` near ${callouts[0]}` : ''}.`,
          evidence: {
            victim_count: bestCluster.count,
            window_sec: bestCluster.spanSec,
            max_dist_u: bestCluster.maxDist,
            same_deck: true,
            level: dominantDeck,
            callouts,
            event_ids: evIds,
          },
          round_context: buildCtx({ teamId: cTeamId, side, tick: firstTick, tags: ['multi_death_cluster'] }),
        });
      }
    }

    // Team Rule 4: STALLED_LATE_EXECUTE (T side, no early wipe, no plant/site entry <85s, lost round)
    if (roundWinnerSideTeam === 'CT' && liveStartTick != null) {
      const tTeamId = resolveTeamIdForSide('T');
      const tBuyTier = resolveTeamBuyTier(dr, tTeamId);
      const tIsNotEco = tBuyTier !== 'eco' && tBuyTier !== 'pistol';
      const roundDurationSec = (roundEndTick != null && roundEndTick >= liveStartTick && tickRate > 0)
        ? round1((roundEndTick - liveStartTick) / tickRate)
        : finiteNum(dr.boundaries?.duration_seconds_live);
      if (tIsNotEco && roundDurationSec != null && roundDurationSec >= V7_VERDICT_THRESHOLDS.stalledExecuteMinElapsedSec) {
        const stalledTick = liveStartTick + Math.round(V7_VERDICT_THRESHOLDS.stalledExecuteMinElapsedSec * tickRate);
        const earlyWipeCutoffTick = liveStartTick + Math.round(V7_VERDICT_THRESHOLDS.stalledExecuteEarlyWipeSec * tickRate);
        const earlyTDeaths = validCombatKills.filter((k) => k._vicSide === 'T' && Number(k.tick) <= earlyWipeCutoffTick).length;
        const firstPlantElapsed = (firstPlantTick != null && firstPlantTick >= liveStartTick && tickRate > 0)
          ? round1((firstPlantTick - liveStartTick) / tickRate)
          : null;
        const hasPlantBefore85 = firstPlantElapsed != null && firstPlantElapsed < V7_VERDICT_THRESHOLDS.stalledExecuteMinElapsedSec;
        const siteCalloutRe = /^(a\s*site|b\s*site|site\s*a|site\s*b|bombsite\s*a|bombsite\s*b)$/i;
        const explicitSiteEntrySec = finiteNum(dr.t_site_entry_elapsed_sec);
        const hasEventSiteEntryBefore85 = validCombatKills.some((k) => {
          if (Number(k.tick) >= stalledTick) return false;
          if (k._vicSide === 'T') {
            const c = normalizeCallout(k.victim_area_callout || k.area_callout);
            return Boolean(c && siteCalloutRe.test(c));
          }
          const aSide = normalizeSide(k.data?.attacker_side || k.side);
          if (aSide === 'T') {
            const ac = normalizeCallout(k.attacker_area_callout || k.area_callout);
            return Boolean(ac && siteCalloutRe.test(ac));
          }
          return false;
        });
        const hasSiteEntryBefore85 = (explicitSiteEntrySec != null && explicitSiteEntrySec < V7_VERDICT_THRESHOLDS.stalledExecuteMinElapsedSec)
          || hasEventSiteEntryBefore85;

        if (earlyTDeaths < V7_VERDICT_THRESHOLDS.stalledExecuteEarlyWipeMinDeaths && !hasPlantBefore85 && !hasSiteEntryBefore85) {
          const endReason = dr.outcome?.reason != null ? String(dr.outcome.reason) : null;
          const hasFullTimingData = roundEndTick != null && endReason != null;
          const stalledConf = hasFullTimingData ? 'high' : 'medium';
          const lateTDeaths = validCombatKills.filter((k) => k._vicSide === 'T' && Number(k.tick) >= stalledTick);
          const involvedPids = Array.from(new Set(lateTDeaths.map((k) => k._vicId).filter(Boolean))).slice(0, 5);
          const evIds = [
            ...(firstPlantTick != null && bombPlantedEvents[0]?.event_id ? [bombPlantedEvents[0].event_id] : []),
            ...lateTDeaths.map((k) => k.event_id).filter(Boolean),
          ];
          pushV7Verdict({
            code: 'STALLED_LATE_EXECUTE',
            polarity: 'mistake',
            scope: 'team',
            confidence: stalledConf,
            severity: 'medium',
            impact_score: 68,
            category: 'timing',
            round_id: rid,
            round_number: rn,
            tick: firstPlantTick != null ? firstPlantTick : stalledTick,
            round_elapsed_sec: firstPlantElapsed != null ? firstPlantElapsed : V7_VERDICT_THRESHOLDS.stalledExecuteMinElapsedSec,
            player_id: null,
            player_ids: involvedPids,
            player_name: null,
            team_id: tTeamId,
            side: 'T',
            area_callout: lateTDeaths[0] ? normalizeCallout(lateTDeaths[0].victim_area_callout || lateTDeaths[0].area_callout) : null,
            radar_position: lateTDeaths[0]?.victim_radar_position || lateTDeaths[0]?.radar_position || null,
            weapon_id: null,
            metric_value: firstPlantElapsed != null ? firstPlantElapsed : roundDurationSec,
            event_ids: evIds,
            detail: firstPlantElapsed != null
              ? `T-side execute stalled until ${firstPlantElapsed}s before planting (<30s left) and lost round ${rn ?? '?'}.`
              : `T-side failed to plant or enter a bombsite by 85s and lost round ${rn ?? '?'}.`,
            evidence: {
              round_duration_sec: roundDurationSec,
              first_plant_elapsed_sec: firstPlantElapsed,
              early_t_deaths_30s: earlyTDeaths,
              end_reason: endReason,
              buy_tier: tBuyTier,
              has_site_entry_before_85s: false,
              event_ids: evIds,
            },
            round_context: buildCtx({ teamId: tTeamId, side: 'T', tick: stalledTick, tags: ['stalled_late_execute'] }),
          });
        }
      }
    }

    // v7.0 Action 3.3.1 — Key Good Play Verdicts (polarity: 'good_play')
    const resolveEventSwingForSide = (ev, side) => {
      const explicit = finiteNum(ev?.data?.win_prob_delta_pct ?? ev?.win_prob_delta_pct);
      if (explicit != null) return round2(explicit);
      const eid = ev?.event_id ? String(ev.event_id) : null;
      if (!eid) return null;
      const keyEvs = Array.isArray(dr.round_swing?.key_events) ? dr.round_swing.key_events : [];
      const matchedKey = keyEvs.find((ke) => ke && String(ke.event_id || '') === eid);
      if (matchedKey) {
        const sp = finiteNum(matchedKey.swing_pct ?? matchedKey.delta_win_prob_pct);
        if (sp != null) return round2(sp);
      }
      const tl = Array.isArray(dr.win_prob_timeline) ? dr.win_prob_timeline : [];
      const matchedTl = tl.find((pt) => pt && String(pt.event_id || '') === eid);
      if (matchedTl) {
        const dCt = finiteNum(matchedTl.delta_ct_pct);
        if (dCt != null) return round2(side === 'CT' ? dCt : -dCt);
      }
      return null;
    };

    // Good Play 1: KEY_OPENING_IMPACT
    if (roundWinnerSideTeam && validCombatKills.length > 0) {
      const opKill = validCombatKills[0];
      const opActorId = getEventActorId(opKill);
      const opActorSide = resolveSideForPlayerInRound(dr, opActorId, opKill.data?.attacker_side || opKill.side, playerTeamMap);
      const opVicSide = opKill._vicSide;
      if (opActorId && opActorSide && opActorSide !== opVicSide && opActorSide === roundWinnerSideTeam) {
        const opActorTeamId = playerTeamMap.get(opActorId) || resolveTeamIdForSide(opActorSide);
        const opVicTeamId = opKill._vicId ? (playerTeamMap.get(opKill._vicId) || resolveTeamIdForSide(opVicSide)) : resolveTeamIdForSide(opVicSide);
        const opActorTier = resolveTeamBuyTier(dr, opActorTeamId);
        const opVicTier = resolveTeamBuyTier(dr, opVicTeamId);
        const opActorEq = resolveTeamAvgEquipment(opActorTeamId, opActorSide);
        const opVicEq = resolveTeamAvgEquipment(opVicTeamId, opVicSide);
        const isEvenOrUnderdog = (opActorEq != null && opVicEq != null)
          ? (opActorEq <= opVicEq + 600)
          : ((opActorTier && opVicTier) ? (buyTierRank[opActorTier] ?? 0) <= (buyTierRank[opVicTier] ?? 0) : true);
        const swingPct = resolveEventSwingForSide(opKill, opActorSide);
        if (isEvenOrUnderdog && swingPct != null && swingPct >= V7_VERDICT_THRESHOLDS.keyOpeningMinSwingPct) {
          const opTick = finiteNum(opKill.tick);
          const opElapsed = (liveStartTick != null && opTick != null && opTick >= liveStartTick && tickRate > 0)
            ? round1((opTick - liveStartTick) / tickRate)
            : null;
          const opCallout = normalizeCallout(opKill.attacker_area_callout || opKill.area_callout);
          pushV7GoodPlay({
            code: 'KEY_OPENING_IMPACT',
            scope: 'player',
            confidence: 'high',
            severity: 'high',
            impact_score: Math.min(98, Math.round(68 + swingPct * 0.8)),
            category: 'mechanics',
            round_id: rid,
            round_number: rn,
            tick: opTick,
            round_elapsed_sec: opElapsed,
            player_id: opActorId,
            player_ids: [opActorId],
            player_name: playerNames.get(opActorId) || null,
            team_id: opActorTeamId,
            side: opActorSide,
            area_callout: opCallout,
            radar_position: opKill.attacker_radar_position || opKill.radar_position || null,
            weapon_id: normalizeToken(opKill.weapon_id || '') || null,
            metric_value: swingPct,
            event_ids: opKill.event_id ? [String(opKill.event_id)] : [],
            detail: `Opening kill swung round ${rn ?? '?'} by +${swingPct}% win probability in a won round.`,
            evidence: {
              win_prob_delta_pct: swingPct,
              actor_buy_tier: opActorTier,
              victim_buy_tier: opVicTier,
              actor_avg_equipment: opActorEq,
              victim_avg_equipment: opVicEq,
              winner_side: roundWinnerSideTeam,
              event_ids: opKill.event_id ? [String(opKill.event_id)] : [],
            },
          });
        }
      }
    }

    // Good Play 2: CLEAN_TRADE_EXECUTION (<=3.0s refrag restoring parity or man advantage)
    const cleanTradeTicks = Math.round(V7_VERDICT_THRESHOLDS.cleanTradeMaxSec * tickRate);
    if (rosterCounts.CT >= 2 && rosterCounts.T >= 2 && validCombatKills.length >= 2) {
      let aliveCtTr = rosterCounts.CT;
      let aliveTTr = rosterCounts.T;
      const seenCleanTradeIds = new Set();
      for (let i = 0; i < validCombatKills.length; i += 1) {
        const kEv = validCombatKills[i];
        const kTick = finiteNum(kEv.tick);
        const traderId = getEventActorId(kEv);
        const killedEnemyId = kEv._vicId;
        const traderSide = resolveSideForPlayerInRound(dr, traderId, kEv.data?.attacker_side || kEv.side, playerTeamMap);
        const beforeOwn = traderSide === 'CT' ? aliveCtTr : aliveTTr;
        const beforeEnemy = traderSide === 'CT' ? aliveTTr : aliveCtTr;
        if (kEv._vicSide === 'CT') aliveCtTr = Math.max(0, aliveCtTr - 1);
        else if (kEv._vicSide === 'T') aliveTTr = Math.max(0, aliveTTr - 1);
        const afterOwn = traderSide === 'CT' ? aliveCtTr : aliveTTr;
        const afterEnemy = traderSide === 'CT' ? aliveTTr : aliveCtTr;
        const beforeDiff = beforeOwn - beforeEnemy;
        const afterDiff = afterOwn - afterEnemy;
        if (!traderId || !traderSide || !killedEnemyId || kTick == null || traderSide === kEv._vicSide) continue;
        if (afterDiff < 0 || beforeDiff >= afterDiff) continue;
        // Find matching teammate death killed by killedEnemyId within <=3.0s
        let matchedPrev = null;
        for (let j = i - 1; j >= 0; j -= 1) {
          const prev = validCombatKills[j];
          const pTick = finiteNum(prev.tick);
          if (pTick == null || kTick - pTick > cleanTradeTicks) break;
          if (prev._vicSide !== traderSide || prev._vicId === traderId) continue;
          if (getEventActorId(prev) === killedEnemyId) {
            matchedPrev = prev;
            break;
          }
        }
        if (!matchedPrev) continue;
        const dedupKey = `${traderId}|${kEv.event_id || kTick}`;
        if (seenCleanTradeIds.has(dedupKey)) continue;
        seenCleanTradeIds.add(dedupKey);
        const tradeTimeSec = round1((kTick - Number(matchedPrev.tick)) / tickRate);
        const tElapsed = (liveStartTick != null && kTick >= liveStartTick && tickRate > 0)
          ? round1((kTick - liveStartTick) / tickRate)
          : null;
        const traderTeamId = playerTeamMap.get(traderId) || resolveTeamIdForSide(traderSide);
        const evIds = [matchedPrev.event_id, kEv.event_id].filter(Boolean);
        pushV7GoodPlay({
          code: 'CLEAN_TRADE_EXECUTION',
          scope: 'player',
          confidence: 'high',
          severity: 'high',
          impact_score: afterDiff > 0 ? 80 : 76,
          category: 'trade',
          round_id: rid,
          round_number: rn,
          tick: kTick,
          round_elapsed_sec: tElapsed,
          player_id: traderId,
          player_ids: [traderId, matchedPrev._vicId].filter(Boolean),
          player_name: playerNames.get(traderId) || null,
          team_id: traderTeamId,
          side: traderSide,
          area_callout: normalizeCallout(kEv.attacker_area_callout || kEv.area_callout),
          radar_position: kEv.attacker_radar_position || kEv.radar_position || null,
          weapon_id: normalizeToken(kEv.weapon_id || '') || null,
          metric_value: tradeTimeSec,
          event_ids: evIds,
          detail: `Clean trade in ${tradeTimeSec}s restored ${afterOwn}v${afterEnemy}.`,
          evidence: {
            trade_time_sec: tradeTimeSec,
            traded_teammate_id: matchedPrev._vicId,
            before_man_diff: beforeDiff,
            after_man_diff: afterDiff,
            scoreline_after: `${afterOwn}v${afterEnemy}`,
            event_ids: evIds,
          },
        });
      }
    }

    // Good Play 3: CLUTCH_CONVERSION (outcome === 'won')
    const clutchList = Array.isArray(dr.clutch_events) ? dr.clutch_events : [];
    for (const ce of clutchList) {
      if (!ce || typeof ce !== 'object') continue;
      const isWon = ce.outcome === 'won' || (ce.won === true && ce.outcome !== 'saved' && ce.outcome !== 'lost');
      if (!isWon) continue;
      const cPid = normalizePlayerId(ce.player_id);
      if (!cPid) continue;
      const sit = typeof ce.situation === 'string' && ce.situation.trim() ? ce.situation.trim() : '1v1';
      const cTick = finiteNum(ce.start_tick ?? ce.tick);
      const cElapsed = (liveStartTick != null && cTick != null && cTick >= liveStartTick && tickRate > 0)
        ? round1((cTick - liveStartTick) / tickRate)
        : null;
      const cSide = normalizeSide(ce.side);
      const cTeamId = ce.team_id || playerTeamMap.get(cPid) || (cSide ? resolveTeamIdForSide(cSide) : null);
      const impact = sit.includes('3') || sit.includes('4') || sit.includes('5') ? 96 : (sit === '1v2' ? 88 : 78);
      const evIds = Array.isArray(ce.event_ids) ? ce.event_ids.map(String).filter(Boolean) : [];
      pushV7GoodPlay({
        code: 'CLUTCH_CONVERSION',
        scope: 'player',
        confidence: 'high',
        severity: 'high',
        impact_score: impact,
        category: 'clutch',
        round_id: rid,
        round_number: rn,
        tick: cTick,
        round_elapsed_sec: cElapsed,
        player_id: cPid,
        player_ids: [cPid],
        player_name: playerNames.get(cPid) || null,
        team_id: cTeamId,
        side: cSide,
        area_callout: normalizeCallout(ce.area_callout),
        radar_position: ce.radar_position || null,
        weapon_id: null,
        metric_value: sit === '1v1' ? 1 : (sit === '1v2' ? 2 : 3),
        event_ids: evIds,
        detail: `Converted ${sit} clutch in round ${rn ?? '?'}.`,
        evidence: {
          situation: sit,
          outcome: 'won',
          event_ids: evIds,
        },
      });
    }

    // Good Play 4: HIGH_IMPACT_UTILITY_PLAY (Model C v2 utility_score >= 78; door_break requires follow-up)
    for (const ut of throws) {
      if (!ut || typeof ut !== 'object') continue;
      if (ut.throw_snapshot?.is_post_wipe_noise === true) continue;
      const uScore = finiteNum(ut.utility_score);
      const uTier = typeof ut.utility_impact_tier === 'string' ? ut.utility_impact_tier.trim() : '';
      const uConf = typeof ut.utility_confidence === 'string' ? ut.utility_confidence.trim().toLowerCase() : '';
      if (uScore == null || uScore < V7_VERDICT_THRESHOLDS.highImpactUtilityMinScore) continue;
      if (uConf === 'low' || uConf === 'none') continue;
      const isDirect = uTier === 'direct_impact';
      const uSide = resolveSideForPlayerInRound(dr, normalizePlayerId(ut.player_id), ut.side, playerTeamMap);
      const uTickVal = finiteNum(ut.detonate_tick ?? ut.throw_tick);
      const isWonRetakeSmoke = uTier === 'tactical_denial'
        && isSmokeType(ut.utility_type)
        && firstPlantTick != null
        && uTickVal != null
        && uTickVal >= firstPlantTick
        && uSide === 'CT'
        && roundWinnerSideTeam === 'CT';
      if (!isDirect && !isWonRetakeSmoke) continue;
      const gpReason = typeof ut.good_play_reason === 'string' ? ut.good_play_reason.trim() : null;
      const isDoorBreak = gpReason === 'door_break_he'
        || gpReason === 'smoke_break'
        || ut.door_break === true
        || (Array.isArray(ut.utility_tags) && ut.utility_tags.includes('door_break'));
      if (isDoorBreak) {
        const hasFollowup = ut.smoke_break_followup === true
          || (finiteNum(ut.damage_dealt) ?? 0) >= 25
          || (finiteNum(ut.kills) ?? 0) >= 1;
        if (!hasFollowup) continue;
      }
      const uPid = normalizePlayerId(ut.player_id);
      if (!uPid) continue;
      const uTick = finiteNum(ut.detonate_tick ?? ut.throw_tick);
      const uElapsed = (liveStartTick != null && uTick != null && uTick >= liveStartTick && tickRate > 0)
        ? round1((uTick - liveStartTick) / tickRate)
        : null;
      const rawUtilModelVer = typeof ut.utility_model_version === 'string' ? ut.utility_model_version.trim().toLowerCase() : '';
      const isModelCV2Util = rawUtilModelVer.startsWith('model_c_2') || capabilities.hasModelCV2;
      const utilGpConf = isModelCV2Util ? 'high' : 'medium';
      pushV7GoodPlay({
        code: 'HIGH_IMPACT_UTILITY_PLAY',
        scope: 'player',
        confidence: utilGpConf,
        severity: isModelCV2Util ? 'high' : 'medium',
        impact_score: isModelCV2Util ? Math.max(78, Math.min(98, Math.round(uScore))) : Math.min(76, Math.max(60, Math.round(uScore * 0.85))),
        category: 'utility',
        round_id: rid,
        round_number: rn,
        tick: uTick,
        round_elapsed_sec: uElapsed,
        player_id: uPid,
        player_ids: [uPid],
        player_name: playerNames.get(uPid) || null,
        team_id: playerTeamMap.get(uPid) || resolveTeamIdForSide(uSide),
        side: uSide,
        area_callout: normalizeCallout(ut.end_area_callout || ut.start_area_callout),
        radar_position: ut.end_radar_position || ut.start_radar_position || null,
        weapon_id: normalizeToken(ut.utility_type || '') || null,
        metric_value: round1(uScore),
        event_ids: ut.throw_id ? [String(ut.throw_id)] : [],
        detail: `High-impact ${normalizeToken(ut.utility_type) || 'utility'} (score ${round1(uScore)}${gpReason ? `, ${gpReason}` : ''}).`,
        evidence: {
          utility_type: normalizeToken(ut.utility_type || '') || null,
          utility_score: round1(uScore),
          utility_impact_tier: uTier,
          utility_model_version: ut.utility_model_version || (isModelCV2Util ? 'model_c_2' : 'model_c_1_legacy'),
          good_play_reason: gpReason,
          damage_dealt: finiteNum(ut.damage_dealt),
          enemy_blind_duration_sec: finiteNum(ut.enemy_blind_duration_sec),
          flash_assists: finiteNum(ut.flash_assists),
          event_ids: ut.throw_id ? [String(ut.throw_id)] : [],
        },
      });
    }

    // Good Play 5: DISCIPLINED_TEAM_CONVERSION (eco_upset | coordinated_retake | disciplined_post_plant)
    if (roundWinnerSideTeam && winnerTeamId) {
      const winnerIsEcoOrPistol = winnerBuyTier === 'eco' || winnerBuyTier === 'pistol';
      const loserIsStrongBuy = loserBuyTier === 'full_buy';
      const isEcoUpsetWin = winnerIsEcoOrPistol
        && loserBuyTier != null
        && loserBuyTier !== 'eco'
        && loserBuyTier !== 'pistol'
        && (equipDiff != null ? equipDiff >= V7_VERDICT_THRESHOLDS.antiEcoEquipDiffMin : loserIsStrongBuy);
      const endReasonLower = String(dr.outcome?.reason || '').toLowerCase();
      const hasDefuseWin = roundWinnerSideTeam === 'CT'
        && (endReasonLower.includes('defus') || events.some((e) => e?.type === 'bomb_defused' || (e?.type === 'bomb' && String(e.data?.event || e.data?.action || '').toLowerCase().includes('defused'))));
      const postPlantTDeaths = firstPlantTick != null
        ? validCombatKills.filter((k) => k._vicSide === 'T' && Number(k.tick) > firstPlantTick).length
        : null;
      const isDisciplinedPostPlant = roundWinnerSideTeam === 'T'
        && firstPlantTick != null
        && postPlantTDeaths != null
        && postPlantTDeaths <= V7_VERDICT_THRESHOLDS.disciplinedPostPlantMaxDeaths;

      let conversionType = null;
      let convImpact = 80;
      if (isEcoUpsetWin) {
        conversionType = 'eco_upset';
        convImpact = 92;
      } else if (hasDefuseWin && firstPlantTick != null) {
        let ctRetakeEvenOrUp = false;
        if (rosterCounts.CT >= 2 && rosterCounts.T >= 2) {
          const ppCounts = computeAliveCountsBeforeTick(firstPlantTick, 'CT', annotatedKills, rosterCounts, true);
          if (ppCounts && ppCounts.manDiff >= 0) ctRetakeEvenOrUp = true;
          if (!ctRetakeEvenOrUp) {
            for (const k of validCombatKills) {
              if (Number(k.tick) <= firstPlantTick) continue;
              const cnt = computeAliveCountsBeforeTick(Number(k.tick), 'CT', annotatedKills, rosterCounts, true);
              if (cnt && cnt.manDiff >= 0) {
                ctRetakeEvenOrUp = true;
                break;
              }
            }
          }
        }
        if (ctRetakeEvenOrUp) {
          conversionType = 'coordinated_retake';
          convImpact = 84;
        }
      } else if (isDisciplinedPostPlant) {
        conversionType = 'disciplined_post_plant';
        convImpact = 80;
      }

      if (conversionType) {
        const convTick = firstPlantTick != null ? firstPlantTick : (validCombatKills[0] ? finiteNum(validCombatKills[0].tick) : liveStartTick);
        const convElapsed = (liveStartTick != null && convTick != null && convTick >= liveStartTick && tickRate > 0)
          ? round1((convTick - liveStartTick) / tickRate)
          : null;
        const convEvIds = [
          ...(bombPlantedEvents[0]?.event_id ? [bombPlantedEvents[0].event_id] : []),
        ];
        pushV7GoodPlay({
          code: 'DISCIPLINED_TEAM_CONVERSION',
          scope: 'team',
          confidence: 'high',
          severity: 'high',
          impact_score: convImpact,
          category: 'teamplay',
          round_id: rid,
          round_number: rn,
          tick: convTick,
          round_elapsed_sec: convElapsed,
          player_id: null,
          player_ids: [],
          player_name: null,
          team_id: winnerTeamId,
          side: roundWinnerSideTeam,
          area_callout: bombPlantedEvents[0] ? normalizeCallout(bombPlantedEvents[0].area_callout) : null,
          radar_position: bombPlantedEvents[0]?.radar_position || null,
          weapon_id: null,
          metric_value: postPlantTDeaths != null ? postPlantTDeaths : (equipDiff != null ? equipDiff : 1),
          event_ids: convEvIds,
          detail: conversionType === 'eco_upset'
            ? `Won round ${rn ?? '?'} on an eco/pistol upset (${winnerBuyTier} vs ${loserBuyTier}).`
            : (conversionType === 'coordinated_retake'
              ? `Coordinated CT retake and defuse in round ${rn ?? '?'}.`
              : `Disciplined T post-plant win with ${postPlantTDeaths} loss(es) after plant in round ${rn ?? '?'}.`),
          evidence: {
            conversion_type: conversionType,
            winner_side: roundWinnerSideTeam,
            winner_buy_tier: winnerBuyTier,
            loser_buy_tier: loserBuyTier,
            avg_equip_diff: equipDiff,
            post_plant_t_deaths: postPlantTDeaths,
            event_ids: convEvIds,
          },
        });
      }
    }
  }

  // Match-level 4) WASTED_UTILITY_CLUSTER
  const wastedPlayers = new Set([
    ...wastedMidairMolotovs.keys(),
    ...wastedHeFlashes.keys(),
    ...molotovInSmokeByPlayer.keys(),
  ]);
  for (const pid of wastedPlayers) {
    const midairList = wastedMidairMolotovs.get(pid) || [];
    const heFlashList = wastedHeFlashes.get(pid) || [];
    const smokeList = molotovInSmokeByPlayer.get(pid) || [];
    const hitMidair = midairList.length >= MISTAKE_THRESHOLDS.wastedMidairMolotovCount;
    const hitHeFlash = heFlashList.length >= MISTAKE_THRESHOLDS.wastedHeOrFlashCount;
    const hitSmoke = smokeList.length >= 1;
    if (!hitMidair && !hitHeFlash && !hitSmoke) continue;
    const chosen = hitMidair ? midairList : (hitHeFlash ? heFlashList : smokeList);
    const first = chosen[0];
    const allEvIds = [
      ...midairList.map((i) => i.throwId),
      ...heFlashList.map((i) => i.throwId),
      ...smokeList.map((i) => i.throwId),
      ...smokeList.map((i) => i.smokeEventId),
    ].filter(Boolean);
    const parts = [];
    const clusterTags = [];
    if (hitMidair) {
      parts.push(`${midairList.length} mid-air molotovs`);
      clusterTags.push('midair_molotov_cluster');
    }
    if (hitHeFlash) {
      parts.push(`${heFlashList.length} ineffective HE/flashes`);
      clusterTags.push('he_flash_cluster');
    }
    if (hitSmoke) {
      parts.push(`${smokeList.length} molotov(s) thrown into active smoke`);
      clusterTags.push('molotov_in_smoke_cluster');
    }
    const roundNums = Array.from(new Set(chosen.map((i) => i.roundNumber).filter((v) => v != null))).sort((a, b) => a - b);
    const roundSpan = roundNums.length ? ` across rounds ${roundNums.join(', ')}` : '';
    pushMistake({
      code: 'WASTED_UTILITY_CLUSTER',
      player_id: pid,
      team_id: first.teamId,
      side: first.side,
      round_id: null,
      round_number: null,
      area_callout: null,
      radar_position: null,
      tick: null,
      event_ids: allEvIds,
      weapon_id: hitSmoke ? 'molotov' : (hitMidair ? 'molotov' : (first.weaponId || null)),
      metric_value: (hitMidair ? midairList.length : 0) + (hitHeFlash ? heFlashList.length : 0) + (hitSmoke ? smokeList.length : 0),
      detail: `Match-level wasted utility cluster: ${parts.join(', ')}${roundSpan}.`,
      round_context: sanitizeRoundContext({
        buy_tier: null,
        man_diff: null,
        phase: null,
        time_left_sec: null,
        tradeable_window: null,
        context_tags: clusterTags,
      }),
    });
  }

  // Match-level 5) TEAM_DAMAGE_EXCESS (total >= 80 without an existing single-round flag)
  for (const [actorId, mBucket] of teamDamageTotalByPlayer.entries()) {
    if (mBucket.alreadyFlaggedRound) continue;
    if (mBucket.dmg < MISTAKE_THRESHOLDS.teamDamageMatchThreshold) continue;
    pushMistake({
      code: 'TEAM_DAMAGE_EXCESS',
      player_id: actorId,
      team_id: mBucket.teamId,
      side: mBucket.side,
      round_id: null,
      round_number: null,
      area_callout: null,
      radar_position: null,
      tick: null,
      event_ids: mBucket.eventIds,
      weapon_id: null,
      metric_value: round1(mBucket.dmg),
      detail: `Dealt ${round1(mBucket.dmg)} cumulative team damage across the match.`,
    });
  }

  // Match-level 8) REPEATED_ZONE_DEATH (legacy <25% duel win rate + v7.0 3 consecutive-round same-side/level streak)
  for (const zRec of zoneStatsByPlayer.values()) {
    const streak = computeMaxConsecutiveSideStreak(zRec.deathEntries || []);
    const hasConsecStreak = streak.count >= V7_VERDICT_THRESHOLDS.repeatedZoneConsecutiveRounds;
    const duels = zRec.kills + zRec.deaths;
    const winPct = duels > 0 ? (zRec.kills / duels) * 100 : 0;
    const meetsLegacy = zRec.deaths >= MISTAKE_THRESHOLDS.repeatedZoneMinDeaths && winPct < MISTAKE_THRESHOLDS.repeatedZoneMaxWinPct;
    const levelLabel = zRec.level === 'upper' || zRec.level === 'lower' ? ` (${zRec.level})` : '';
    if (meetsLegacy) {
      pushMistake({
        code: 'REPEATED_ZONE_DEATH',
        player_id: zRec.pid,
        team_id: zRec.teamId,
        side: hasConsecStreak ? streak.side : zRec.side,
        round_id: zRec.lastRoundId,
        round_number: zRec.lastRoundNumber,
        area_callout: zRec.callout,
        radar_position: zRec.radarPos,
        tick: zRec.lastTick,
        event_ids: zRec.deathEventIds,
        weapon_id: null,
        metric_value: zRec.deaths,
        detail: `Died ${zRec.deaths} times at ${zRec.callout}${levelLabel} (${round1(winPct)}% duel win rate)${hasConsecStreak ? ` across ${streak.count} consecutive rounds` : ''}.`,
      });
      if (hasConsecStreak) {
        consecutiveZoneVerdictKeys.add(`${zRec.pid}|${zRec.callout.toLowerCase()}|${zRec.level}`);
      }
    } else if (hasConsecStreak) {
      const lastEntry = streak.entries[streak.entries.length - 1] || {};
      const lastRn = lastEntry.roundNumber ?? zRec.lastRoundNumber;
      const lastLs = lastRn != null ? liveStartByRound.get(lastRn) : null;
      const lastTick = lastEntry.tick ?? zRec.lastTick;
      const elapsedSec = (lastTick != null && lastLs != null && lastTick >= lastLs && tickRate > 0)
        ? round1((lastTick - lastLs) / tickRate)
        : null;
      pushV7Verdict({
        code: 'REPEATED_ZONE_DEATH',
        polarity: 'mistake',
        scope: 'player',
        confidence: 'high',
        severity: 'medium',
        impact_score: 64,
        category: 'positioning',
        round_id: lastEntry.roundId || zRec.lastRoundId,
        round_number: lastRn,
        tick: lastTick,
        round_elapsed_sec: elapsedSec,
        player_id: zRec.pid,
        player_ids: [zRec.pid],
        player_name: playerNames.get(zRec.pid) || null,
        team_id: zRec.teamId,
        side: streak.side,
        area_callout: zRec.callout,
        radar_position: lastEntry.radarPos || zRec.radarPos,
        weapon_id: null,
        metric_value: streak.count,
        event_ids: streak.entries.map((e) => e.eventId).filter(Boolean),
        detail: `Died ${streak.count} consecutive rounds on ${streak.side} at ${zRec.callout}${levelLabel} (R${streak.rounds.join(', R')}).`,
        evidence: {
          pattern: 'consecutive_rounds',
          streak_count: streak.count,
          streak_rounds: streak.rounds,
          side: streak.side,
          level: zRec.level === 'upper' || zRec.level === 'lower' ? zRec.level : null,
          duel_win_pct: round1(winPct),
          event_ids: streak.entries.map((e) => e.eventId).filter(Boolean),
        },
      });
    }
  }

  const missingSnapshotReason = capabilities.is_legacy_demo
    ? 'legacy_demo_missing_snapshots'
    : 'missing_active_weapon_at_death';
  const evaluations = {
    CAUGHT_WITH_UTILITY: { available: hasAnyKills && hasAnyWeaponDeathData, reason: (hasAnyKills && hasAnyWeaponDeathData) ? null : missingSnapshotReason },
    FATAL_TEAM_FLASH: { available: hasAnyKills && hasAnyBlinds, reason: (hasAnyKills && hasAnyBlinds) ? null : 'missing_blind_or_kill_events' },
    UNTRADED_EARLY_DEATH: { available: hasAnyKills && hasValidLiveStart, reason: (hasAnyKills && hasValidLiveStart) ? null : 'missing_live_start_tick_or_kills' },
    WASTED_UTILITY_CLUSTER: { available: hasAnyThrows, reason: hasAnyThrows ? null : 'missing_utility_throws' },
    TEAM_DAMAGE_EXCESS: { available: hasAnyDamages, reason: hasAnyDamages ? null : 'missing_damage_events' },
    EXPOSED_BOMB_PLANT: { available: hasAnyBombEvents && hasAnyKills, reason: (hasAnyBombEvents && hasAnyKills) ? null : 'missing_bomb_events' },
    LATE_RETAKE_NO_TIME: { available: hasAnyBombEvents && playerTeamMap.size > 0, reason: (hasAnyBombEvents && playerTeamMap.size > 0) ? null : 'missing_bomb_or_roster' },
    REPEATED_ZONE_DEATH: { available: hasAnyCalloutDeaths, reason: hasAnyCalloutDeaths ? null : 'missing_callout_deaths' },
  };
  const rulesAvailability = {
    ...evaluations,
    DIED_WITH_UNUSED_UTILITY: {
      available: hasAnyKills && hasAnyUnusedUtilData,
      reason: (hasAnyKills && hasAnyUnusedUtilData)
        ? null
        : (capabilities.is_legacy_demo ? 'legacy_demo_missing_snapshots' : 'missing_unused_utility_at_death'),
    },
    UNTRADED_ISOLATED_DEATH: { available: hasAnyKills && hasValidLiveStart, reason: (hasAnyKills && hasValidLiveStart) ? null : 'missing_live_start_tick_or_kills' },
    MISSED_TRADE_OPPORTUNITY: { available: hasAnyKills, reason: hasAnyKills ? null : 'missing_kill_events' },
    MAN_ADVANTAGE_THROWN: { available: hasAnyKills && playerTeamMap.size > 0, reason: (hasAnyKills && playerTeamMap.size > 0) ? null : 'missing_kills_or_roster' },
    ANTI_ECO_UPSET_COLLAPSE: { available: playerTeamMap.size > 0, reason: playerTeamMap.size > 0 ? null : 'missing_roster' },
    MULTI_DEATH_CLUSTER: { available: hasAnyKills, reason: hasAnyKills ? null : 'missing_kill_events' },
    HIGH_IMPACT_UTILITY_PLAY: {
      available: hasAnyThrows,
      reason: hasAnyThrows ? (capabilities.hasModelCV2 ? null : 'legacy_model_c_v1_capped_medium') : 'missing_utility_throws',
    },
    KEY_OPENING_IMPACT: { available: hasAnyKills, reason: hasAnyKills ? null : 'missing_kill_events' },
    CLEAN_TRADE_EXECUTION: { available: hasAnyKills, reason: hasAnyKills ? null : 'missing_kill_events' },
    CLUTCH_CONVERSION: { available: liveRounds.length > 0, reason: liveRounds.length > 0 ? null : 'no_live_rounds' },
    DISCIPLINED_TEAM_CONVERSION: { available: playerTeamMap.size > 0, reason: playerTeamMap.size > 0 ? null : 'missing_roster' },
  };

  const availableCount = Object.values(evaluations).filter((e) => e.available).length;
  const status = availableCount === 0 ? 'unavailable' : (availableCount === MISTAKE_CODES.length ? 'available' : 'limited');
  const sorted = sortMistakes(rawMistakes).map((m, idx) => {
    const enriched = enrichMistakeRecord(m, { playerNames, liveStartByRound, tickRate }, idx + 1);
    if (enriched.code === 'REPEATED_ZONE_DEATH' && enriched.player_id && enriched.area_callout) {
      const lvl = enriched.radar_position?.level || enriched.radar_position?.layer || enriched.evidence?.level || 'all';
      if (consecutiveZoneVerdictKeys.has(`${enriched.player_id}|${enriched.area_callout.toLowerCase()}|${lvl}`)) {
        enriched.confidence = 'high';
      }
    }
    return enriched;
  });

  // Normalize engine-generated & precomputed good_play verdicts
  const rawGoodPlayInputs = [...rawV7GoodPlays];
  if (Array.isArray(options.goodPlays)) {
    rawGoodPlayInputs.push(...options.goodPlays);
  }
  if (Array.isArray(options.verdicts)) {
    for (const v of options.verdicts) {
      if (v && v.polarity === 'good_play') rawGoodPlayInputs.push(v);
    }
  } else if (Array.isArray(deepDoc?.verdicts?.good_plays)) {
    rawGoodPlayInputs.push(...deepDoc.verdicts.good_plays);
  } else if (Array.isArray(deepDoc?.verdicts)) {
    for (const v of deepDoc.verdicts) {
      if (v && v.polarity === 'good_play') rawGoodPlayInputs.push(v);
    }
  }
  const seenGoodPlayIds = new Set();
  const goodPlays = [];
  rawGoodPlayInputs.forEach((gp, idx) => {
    if (!gp || typeof gp !== 'object' || !gp.code) return;
    const rn = finiteNum(gp.round_number);
    const liveStartTick = (rn != null && rn >= 1) ? liveStartByRound.get(Math.round(rn)) : null;
    const gpTick = finiteNum(gp.tick);
    const gpElapsed = gp.round_elapsed_sec != null
      ? gp.round_elapsed_sec
      : (gpTick != null && liveStartTick != null && gpTick >= liveStartTick && tickRate > 0 ? round1((gpTick - liveStartTick) / tickRate) : null);
    const gpPlayerId = gp.player_id ? normalizePlayerId(gp.player_id) : null;
    const rec = createVerdictRecord({
      ...gp,
      polarity: 'good_play',
      player_name: gp.player_name || (gpPlayerId ? playerNames.get(gpPlayerId) : null) || null,
      round_elapsed_sec: gpElapsed,
    }, idx + 1);
    if (seenGoodPlayIds.has(rec.id)) return;
    seenGoodPlayIds.add(rec.id);
    goodPlays.push(rec);
  });

  const sortedGoodPlays = sortVerdicts(goodPlays);
  const verdictMistakes = sorted
    .filter((m) => {
      if (m.code === 'UNTRADED_EARLY_DEATH' && m.event_ids?.some((id) => supersededEarlyDeathEventIds.has(id))) {
        return false;
      }
      if (m.code === 'FATAL_TEAM_FLASH' && m.player_id && m.event_ids?.some((id) => supersededFatalFlashKeys.has(`${m.player_id}|${id}`))) {
        return false;
      }
      if (m.code === 'WASTED_UTILITY_CLUSTER' && m.round_number == null && m.player_id && modelCWastedVerdictPlayers.has(m.player_id)) {
        return false;
      }
      return true;
    })
    .map((m, idx) => {
      const rec = createVerdictRecord({ ...m, polarity: 'mistake' }, idx + 1);
      if (rec.code === 'WASTED_UTILITY_CLUSTER' && !capabilities.hasModelCV2 && rec.confidence === 'high') {
        rec.confidence = 'medium';
      }
      return rec;
    });
  const verdicts = sortVerdicts([...verdictMistakes, ...rawV7Verdicts, ...sortedGoodPlays]);

  const dataAvailability = {
    ...baseDataAvailability,
    has_unused_utility_data: hasAnyUnusedUtilData,
    available_rules: availableCount,
    rules_availability: rulesAvailability,
  };

  const byPlayer = {};
  const byPlayerGoodPlays = {};
  const byPlayerVerdicts = {};
  const byRound = {};

  for (const m of sorted) {
    if (m.player_id) {
      if (!byPlayer[m.player_id]) byPlayer[m.player_id] = [];
      byPlayer[m.player_id].push(m);
    }
    if (m.round_number != null) {
      if (!byRound[m.round_number]) byRound[m.round_number] = [];
      byRound[m.round_number].push(m);
    }
  }
  for (const g of sortedGoodPlays) {
    const involved = Array.isArray(g.player_ids) && g.player_ids.length
      ? g.player_ids
      : (g.player_id ? [g.player_id] : []);
    for (const pid of involved) {
      if (!byPlayerGoodPlays[pid]) byPlayerGoodPlays[pid] = [];
      byPlayerGoodPlays[pid].push(g);
    }
  }
  for (const v of verdicts) {
    const involved = Array.isArray(v.player_ids) && v.player_ids.length
      ? v.player_ids
      : (v.player_id ? [v.player_id] : []);
    for (const pid of involved) {
      if (!byPlayerVerdicts[pid]) byPlayerVerdicts[pid] = [];
      byPlayerVerdicts[pid].push(v);
    }
  }

  const allPlayerIds = new Set([...Object.keys(byPlayer), ...Object.keys(byPlayerGoodPlays), ...Object.keys(byPlayerVerdicts)]);
  const byPlayerOut = {};
  for (const pid of allPlayerIds) {
    const mList = byPlayer[pid] || [];
    const gList = byPlayerGoodPlays[pid] || [];
    const pVerdicts = sortVerdicts(byPlayerVerdicts[pid] || []);
    byPlayerOut[pid] = {
      mistakes: mList,
      good_plays: gList,
      verdicts: pVerdicts,
      summary: summarizeMistakes(mList, { status, goodPlays: gList, dataAvailability }),
    };
  }

  const missingList = Object.entries(evaluations).filter(([, v]) => !v.available).map(([k]) => k);
  const limitation = status === 'available'
    ? null
    : (status === 'unavailable'
      ? 'No mistake detection inputs were available in this match.'
      : `Partial rule coverage; unavailable inputs for: ${missingList.join(', ')}.`);

  return {
    status,
    verdict_engine_version: VERDICT_ENGINE_VERSION,
    is_legacy_demo: capabilities.is_legacy_demo,
    recommend_reupload: capabilities.recommend_reupload,
    reupload_reason_code: capabilities.reupload_reason_code,
    capabilities,
    mistakes: sorted,
    good_plays: sortedGoodPlays,
    verdicts,
    summary: summarizeMistakes(sorted, { status, limitation, goodPlays: sortedGoodPlays, dataAvailability }),
    by_player: byPlayerOut,
    by_round: byRound,
    evaluations,
  };
}

function numPositive(val) {
  const n = finiteNum(val);
  return n != null && n > 0;
}

export function detectMatchMistakes(deepDoc, overviewDoc = null, options = {}) {
  return evaluateMatchVerdicts(deepDoc, overviewDoc, options);
}

export function evaluatePlayerVerdicts(deepDoc, overviewDoc = null, playerId = null, options = {}) {
  const full = evaluateMatchVerdicts(deepDoc, overviewDoc, options);
  const pid = normalizePlayerId(playerId);
  if (!pid) return full;
  const list = full.by_player[pid]?.mistakes || [];
  const goodPlays = full.by_player[pid]?.good_plays || [];
  const verdicts = full.by_player[pid]?.verdicts || [];
  return {
    status: full.status,
    verdict_engine_version: full.verdict_engine_version,
    is_legacy_demo: full.is_legacy_demo,
    recommend_reupload: full.recommend_reupload,
    reupload_reason_code: full.reupload_reason_code,
    capabilities: full.capabilities,
    mistakes: list,
    good_plays: goodPlays,
    verdicts,
    summary: summarizeMistakes(list, {
      status: full.status,
      limitation: full.summary.limitation,
      goodPlays,
      dataAvailability: full.summary.data_availability || null,
    }),
    evaluations: full.evaluations,
  };
}

export function detectPlayerMistakes(deepDoc, overviewDoc = null, playerId = null, options = {}) {
  return evaluatePlayerVerdicts(deepDoc, overviewDoc, playerId, options);
}

export function buildVerdictsCollection(result = null) {
  const r = result && typeof result === 'object' ? result : evaluateMatchVerdicts(null);
  const toVerdict = (item, idx, fallbackPolarity) => createVerdictRecord({
    ...item,
    polarity: item?.polarity || fallbackPolarity,
  }, idx + 1);
  const goodPlays = (Array.isArray(r.good_plays) ? r.good_plays : []).map((g, idx) => toVerdict(g, idx, 'good_play'));
  const legacyMistakes = (Array.isArray(r.mistakes) ? r.mistakes : []).map((m, idx) => toVerdict(m, idx, 'mistake'));
  const verdicts = Array.isArray(r.verdicts) && r.verdicts.length
    ? r.verdicts.map((v, idx) => toVerdict(v, idx, v?.polarity === 'good_play' ? 'good_play' : 'mistake'))
    : sortVerdicts([...legacyMistakes, ...goodPlays]);
  const mistakeVerdicts = verdicts.filter((v) => v.polarity === 'mistake');
  const s = r.summary && typeof r.summary === 'object' ? r.summary : summarizeMistakes([], { status: 'unavailable' });
  const colSummary = summarizeMistakes(mistakeVerdicts, {
    status: s.status || 'unavailable',
    limitation: s.limitation ?? null,
    goodPlays,
    dataAvailability: s.data_availability || null,
    includeExtendedCodes: true,
  });
  return {
    verdict_engine_version: r.verdict_engine_version || VERDICT_ENGINE_VERSION,
    is_legacy_demo: typeof r.is_legacy_demo === 'boolean' ? r.is_legacy_demo : null,
    recommend_reupload: typeof r.recommend_reupload === 'boolean' ? r.recommend_reupload : null,
    reupload_reason_code: r.reupload_reason_code || null,
    verdicts,
    mistakes: mistakeVerdicts,
    good_plays: goodPlays,
    summary: colSummary,
  };
}

export function aggregateMistakeSummaries(summaries = []) {
  const valid = (Array.isArray(summaries) ? summaries : []).filter((s) => s && s.status !== 'unavailable' && s.total != null);
  if (!valid.length) {
    return summarizeMistakes([], { status: 'unavailable', limitation: 'No matches with mistake telemetry.' });
  }
  let high = 0;
  let medium = 0;
  let low = 0;
  let confHigh = 0;
  let confMedium = 0;
  let confLow = 0;
  let scopePlayer = 0;
  let scopeTeam = 0;
  let goodPlaysTotal = 0;
  const byCode = {};
  for (const s of valid) {
    high += Math.max(0, Math.round(Number(s.high) || 0));
    medium += Math.max(0, Math.round(Number(s.medium) || 0));
    low += Math.max(0, Math.round(Number(s.low) || 0));
    if (s.by_confidence && typeof s.by_confidence === 'object') {
      confHigh += Math.max(0, Math.round(Number(s.by_confidence.high) || 0));
      confMedium += Math.max(0, Math.round(Number(s.by_confidence.medium) || 0));
      confLow += Math.max(0, Math.round(Number(s.by_confidence.low) || 0));
    }
    if (s.by_scope && typeof s.by_scope === 'object') {
      scopePlayer += Math.max(0, Math.round(Number(s.by_scope.player) || 0));
      scopeTeam += Math.max(0, Math.round(Number(s.by_scope.team) || 0));
    } else {
      scopePlayer += Math.max(0, Math.round(Number(s.total) || 0));
    }
    goodPlaysTotal += Math.max(0, Math.round(Number(s.good_plays_total) || 0));
    for (const [k, v] of Object.entries(s.by_code || {})) {
      if (!VALID_CODES_SET.has(k)) continue;
      byCode[k] = (byCode[k] || 0) + Math.max(0, Math.round(Number(v) || 0));
    }
  }
  const total = high + medium + low;
  const hasAnyConf = valid.some((s) => s.by_confidence && typeof s.by_confidence === 'object');
  return {
    status: valid.length === summaries.length ? 'available' : 'limited',
    total,
    total_mistakes: total,
    good_plays_total: goodPlaysTotal,
    high,
    medium,
    low,
    by_confidence: hasAnyConf ? { high: confHigh, medium: confMedium, low: confLow } : null,
    by_scope: { player: scopePlayer, team: scopeTeam },
    by_code: byCode,
    data_availability: null,
    limitation: null,
  };
}
