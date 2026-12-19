/* CS2 Coach AI Context, Tactical Profiles, Trends & Chat Policy Engine (/server/services/ai-context.js)
 * Builds sanitized calibration/radarFocus prompts, adaptive chat policy & proactive openers,
 * multi-match trend windows, dual-source comparison, personal/group profiles, and chatbot context.
 */
import {
  normalizeServerLocale,
  getServerLocaleMeta,
  formatServerDateByLocale,
  tServer,
} from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import {
  clean,
  num,
  mvpVal,
  scoreForMatchServer,
  isValidDriveFileId,
} from './sheets-store.js';
import {
  normalizeDemoMapName,
  normMatchToken,
} from './demo-pipeline.js';
import {
  createRadarHotspotsAccumulator,
  collectPlayerRadarHotspotsIntoAcc,
  finalizeRadarHotspotsSummary,
} from './demo-insights.js';
import {
  ALLOWED_CALIB_RANK_SYSTEMS,
  ALLOWED_CALIB_RANK_TIERS,
  ALLOWED_CALIB_ROLES,
  ALLOWED_CALIB_MAPS,
  CALIB_RANK_TIER_LABELS,
  computeRankBenchmarkComparison,
} from './rank-engine.js';
import {
  personalMapAdviceEngine,
  roundTrendValue,
  classifySampleConfidence,
  computeLobbyTacticalAnalysis,
} from './map-advice.js';

export function sanitizePlayerCalibrationContext(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawSys = clean(raw.rankSystem, 16).toLowerCase();
  const rankSystem = ALLOWED_CALIB_RANK_SYSTEMS.has(rawSys) ? rawSys : 'unranked';
  const rawLabel = clean(raw.rankLabel, 32).replace(/[^a-zA-Z0-9_-]/g, '');
  const rawTier = clean(raw.rankTierId, 16).toLowerCase();
  const rankTierId = ALLOWED_CALIB_RANK_TIERS.has(rawTier) ? rawTier : 'unranked';
  const rawRole = clean(raw.mainRole, 16).toLowerCase();
  const mainRole = ALLOWED_CALIB_ROLES.has(rawRole) ? rawRole : 'flex';
  const preferredMaps = Array.isArray(raw.preferredMaps)
    ? [...new Set(raw.preferredMaps.map((m) => clean(m, 24).toLowerCase()).filter((m) => ALLOWED_CALIB_MAPS.has(m)))].slice(0, 9)
    : [];
  const steamLinked = Boolean(raw.steamLinked);
  const onboardingCompleted = Boolean(raw.onboardingCompleted);
  if (!onboardingCompleted && rankSystem === 'unranked' && mainRole === 'flex' && preferredMaps.length === 0 && !steamLinked) {
    return null;
  }
  return {
    rankSystem,
    rankLabel: rawLabel,
    rankTierId,
    mainRole,
    preferredMaps,
    steamLinked,
    onboardingCompleted,
  };
}

export function buildCalibrationPromptLine(calibration, locale = 'fa') {
  if (!calibration) return '';
  const tierMeta = CALIB_RANK_TIER_LABELS[calibration.rankTierId] || CALIB_RANK_TIER_LABELS.unranked;
  const mapsText = calibration.preferredMaps.length ? calibration.preferredMaps.join(', ') : (locale === 'fa' ? 'تنظیم‌نشده' : 'not specified');
  const rankText = calibration.rankSystem === 'unranked'
    ? tierMeta[locale === 'fa' ? 'fa' : 'en']
    : `${calibration.rankSystem.toUpperCase()}${calibration.rankLabel ? ` (${calibration.rankLabel})` : ''} [${tierMeta[locale === 'fa' ? 'fa' : 'en']}]`;
  if (locale === 'fa') {
    return `کالیبراسیون پروفایل بازیکن (از آنبوردینگ): رنک=${rankText} | نقش اصلی=${calibration.mainRole} | مپ‌های محبوب=${mapsText}. بازخورد، انتظارات آماری نقش (مثلاً AWPer در برابر Support/Entry)، پیشنهاد مپ‌پول و تمرین‌ها را متناسب با همین سطح رنک، نقش و مپ‌ها شخصی‌سازی کنید (بدون ساختن عدد یا ادعای مقایسهٔ آماری تأییدنشده).`;
  }
  return `Player Onboarding Calibration: rank=${rankText} | mainRole=${calibration.mainRole} | preferredMaps=${mapsText}. Tailor tactical framing, role expectations (e.g., AWPer vs Support/Entry), map-pool recommendations, and drills to this exact rank tier, role, and map pool (without inventing unrecorded numeric benchmarks).`;
}

export const ALLOWED_RADAR_FOCUS_LAYERS = new Set(['kills', 'deaths', 'bomb_plants', 'utility']);

export function sanitizeRadarFocusInput(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const areaCallout = clean(raw.areaCallout, 48);
  if (!areaCallout) return null;
  const mode = raw.mode === 'multi' ? 'multi' : 'single';
  const mapKey = clean(raw.mapKey, 32).toLowerCase().replace(/[^a-z0-9_]/g, '');
  const mapName = clean(raw.mapName, 40) || mapKey || 'Unknown';
  const deckLevel = ['upper', 'lower', 'all'].includes(raw.deckLevel) ? raw.deckLevel : 'all';
  const focusScope = raw.focusScope === 'match' ? 'match' : 'player';
  const eventFocus = ['kills', 'deaths', 'bomb_plants', 'utility', 'all'].includes(raw.eventFocus)
    ? raw.eventFocus
    : 'all';
  const activeLayers = Array.isArray(raw.activeLayers)
    ? [...new Set(raw.activeLayers.map((x) => clean(x, 20).toLowerCase()).filter((x) => ALLOWED_RADAR_FOCUS_LAYERS.has(x)))].slice(0, 4)
    : [];
  const matchCount = Math.max(0, Math.min(5000, Math.round(Number(raw.matchCount) || 0)));
  const zs = raw.zoneStats && typeof raw.zoneStats === 'object' ? raw.zoneStats : {};
  const kills = Math.max(0, Math.min(50000, Math.round(Number(zs.kills) || 0)));
  const deaths = Math.max(0, Math.min(50000, Math.round(Number(zs.deaths) || 0)));
  const bomb_plants = Math.max(0, Math.min(50000, Math.round(Number(zs.bomb_plants) || 0)));
  const utility = Math.max(0, Math.min(50000, Math.round(Number(zs.utility) || 0)));
  const total = Math.max(0, Math.min(200000, Math.round(Number(zs.total) || (kills + deaths + bomb_plants + utility))));
  const kdNum = Number(zs.kd);
  const kd = (zs.kd !== null && zs.kd !== undefined && Number.isFinite(kdNum) && kdNum >= 0)
    ? Math.round(kdNum * 100) / 100
    : null;
  return {
    mode,
    mapKey,
    mapName,
    areaCallout,
    deckLevel,
    focusScope,
    eventFocus,
    activeLayers,
    matchCount,
    zoneStats: { kills, deaths, bomb_plants, utility, total, kd },
  };
}

export function buildRadarFocusPromptInstruction(radarFocus, { locale = 'fa', hasDemoFiles = false, scopeMode = 'all' } = {}) {
  if (!radarFocus) return '';
  const zs = radarFocus.zoneStats || { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0, kd: null };
  const layersText = radarFocus.activeLayers.length ? radarFocus.activeLayers.join(', ') : 'none';
  if (locale === 'fa') {
    const modeDesc = radarFocus.mode === 'multi' ? `رادار چندمسابقه‌ای (${radarFocus.matchCount} بازی)` : 'رادار تک‌مسابقه';
    const deckLine = radarFocus.deckLevel !== 'all' ? ` | طبقه=${radarFocus.deckLevel}` : '';
    const statsLine = `K=${zs.kills}، D=${zs.deaths}، Plant=${zs.bomb_plants}، Util=${zs.utility}${zs.kd !== null ? `، K/D=${zs.kd}` : ''}`;
    const toolHint = scopeMode === 'match' && hasDemoFiles
      ? `اگر برای تحلیل دقیق‌تر این موقعیت به راندها یا رویدادهای جزئی نیاز بود، از read_match_overview با areaCallout="${radarFocus.areaCallout}" استفاده کنید.`
      : '';
    const zeroHint = zs.total === 0
      ? `توجه: در فیلترهای فعلی رادار برای زون «${radarFocus.areaCallout}» ۰ رویداد ثبت شده است؛ هیچ آمار یا مرگ جعلی در این زون نسازید و ضمن یادآوری این مورد، راهنمایی تاکتیکی دقیق همین پوزیشن در مپ ${radarFocus.mapName} را بدهید.`
      : '';
    return [
      `\n[تمرکز رادار ۲بعدی: مپ=${radarFocus.mapName} | زون=${radarFocus.areaCallout} | ${modeDesc}${deckLine} | دامنه=${radarFocus.focusScope} | تمرکز رویداد=${radarFocus.eventFocus} | لایه‌ها=${layersText} | آمار زون: ${statsLine}]`,
      toolHint,
      zeroHint,
    ].filter(Boolean).join('\n');
  }
  const modeDescEn = radarFocus.mode === 'multi' ? `multi-match radar (${radarFocus.matchCount} matches)` : 'single-match radar';
  const deckLineEn = radarFocus.deckLevel !== 'all' ? ` | deck=${radarFocus.deckLevel}` : '';
  const statsLineEn = `K=${zs.kills}, D=${zs.deaths}, Plants=${zs.bomb_plants}, Util=${zs.utility}${zs.kd !== null ? `, K/D=${zs.kd}` : ''}`;
  const toolHintEn = scopeMode === 'match' && hasDemoFiles
    ? `If deeper round or event context is needed for this position, call \`read_match_overview\` with \`areaCallout="${radarFocus.areaCallout}"\`.`
    : '';
  const zeroHintEn = zs.total === 0
    ? `Note: 0 events are currently recorded in "${radarFocus.areaCallout}" under the active radar filters; state that honestly without inventing counts, and provide practical tactical positioning/utility advice for "${radarFocus.areaCallout}" on ${radarFocus.mapName}.`
    : '';
  return [
    `\n[Active 2D Radar Focus: map=${radarFocus.mapName} | zone=${radarFocus.areaCallout} | ${modeDescEn}${deckLineEn} | scope=${radarFocus.focusScope} | eventFocus=${radarFocus.eventFocus} | layers=${layersText} | zoneStats: ${statsLineEn}]`,
    toolHintEn,
    zeroHintEn,
  ].filter(Boolean).join('\n');
}

export function normalizeResponseStyle(raw) {
  const s = clean(raw || 'coach', 16).toLowerCase();
  return s === 'simple' ? 'simple' : 'coach';
}

export function buildResponseStyleInstruction(responseStyle, locale = 'fa') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const langMeta = getServerLocaleMeta(norm);
  if (norm === 'fa') {
    if (responseStyle === 'simple') {
      return [
        'TERMINOLOGY MODE = SIMPLE (ساده):',
        '- Use clear, everyday Persian accessible to a newer CS2 player. Avoid raw tick numbers, formulas, and heavy jargon unless briefly translated in plain words (e.g., explain trade as «انتقام گرفتن سریع از کیلِ هم‌تیمی» or ADR as «میانگین دمیج در هر راند»).',
        '- IMPORTANT: `simple` adjusts terminology depth ONLY — do NOT force shorter or longer answers; match length naturally to the question itself.',
      ].join('\n');
    }
    return [
      'TERMINOLOGY MODE = COACH (تخصصی):',
      '- Use crisp, technical Tier-1 CS2 coaching Persian (exact terms like KAST, opening duel, trade window, anti-eco, post-plant, CT/T side split, buy tier, map callout) and exact denominators/sample sizes when present.',
      '- IMPORTANT: `coach` adjusts terminology depth ONLY — match length and depth naturally to the question itself; never pad a quick numeric question with filler.',
    ].join('\n');
  }

  if (responseStyle === 'simple') {
    return [
      `TERMINOLOGY MODE = SIMPLE (${langMeta.languageName}):`,
      `- Use clear, everyday ${langMeta.languageName} accessible to a newer CS2 player. Avoid raw tick numbers, formulas, and heavy jargon unless briefly translated in plain words (e.g., explain trade as "quickly avenging a teammate's death" or ADR as "average damage per round").`,
      '- IMPORTANT: `simple` adjusts terminology depth ONLY — do NOT force shorter or longer answers; match length naturally to the question itself.',
    ].join('\n');
  }
  return [
    `TERMINOLOGY MODE = COACH (${langMeta.languageName}):`,
    `- Use crisp, technical Tier-1 CS2 coaching ${langMeta.languageName} (exact terms like KAST, opening duel, trade window, anti-eco, post-plant, CT/T side split, buy tier, map callout) and exact denominators/sample sizes when present.`,
    '- IMPORTANT: `coach` adjusts terminology depth ONLY — match length and depth naturally to the question itself; never pad a quick numeric question with filler.',
  ].join('\n');
}

export function buildAdaptiveChatPolicyInstructions(locale = 'fa', dataSource = 'group') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const langMeta = getServerLocaleMeta(norm);
  const isPersonalOnly = dataSource === 'personal';
  if (norm === 'fa') {
    return [
      '۰. تشخیص خودکار نیت سؤال، قالب آزاد و طول تطبیقی (ممنوعیت قالب ثابت):',
      '- هیچ قالب ثابت، تعداد بولت اجباری یا شابلون تکراری (مثل کارت + ۳ نکته + ۱ تمرین) برای همهٔ سؤال‌ها ندارید. طول پاسخ (کوتاه ۱–۲ خطی تا تحلیل عمیق) را صرفاً بر اساس نیت واقعی سؤال و پیوستگی مکالمه تعیین کنید:',
      '  • سؤال سریع/عددی (مثلاً «چند تا هدشات زدم؟»): ۱ تا ۲ خط متن ساده + عدد دقیق و منبع. بدون تیتر، جدول یا توصیهٔ تمرینی اضافه.',
      isPersonalOnly
        ? '  • مقایسه (مثلاً «CT بهترم یا T؟» یا «اینفرنو بهترم یا میراژ؟»): جدول/مقایسهٔ کوتاه و شفاف + ۱ جمله جمع‌بندی.'
        : '  • مقایسه (مثلاً «CT بهترم یا T؟» یا «لابی ۵v۵ یا استیم شخصی؟»): جدول/مقایسهٔ کوتاه و شفاف + ۱ جمله جمع‌بندی.',
      '  • بررسی یک راند خاص (مثلاً «راند ۱۴ چی شد؟»): تایم‌لاین کوتاه چندخطی (خرید ← درگیری ← چرخش ← پایان). بدون تحلیل کل مسابقه.',
      '  • چرایی/عیب‌یابی (مثلاً «چرا انقدر مردم؟»): علت اصلی مستند در خط اول + ۲ تا ۳ شاهد عددی واقعی (راند/سلاح/منطقه مپ) + حداکثر ۱ اصلاح مشخص در صورت ارتباط.',
      '  • درخواست تمرین/بهبود: ۱ تا ۳ تمرین عملی با موقعیت اجرا و معیار سنجش. بدون کپی کردن کل اسکوربورد.',
      '  • تصمیم‌گیری/تاکتیک (مثلاً «کدوم مپ رو پیک بدیم؟»): پیشنهاد مستقیم در خط اول + دلیل عددی + ریسک یا جایگزین.',
      '  • خلاصه/روایت بازی: متن روان و گزارشگرگونه + ۱ تا ۲ لحظهٔ کلیدی.',
      '  • سؤال باز/مبهم (مثلاً «بازیم چطور بود؟» یا «چه خبر؟»): به‌جای مقالهٔ بلند از تمام زاویه‌ها، مستقیماً با **مهم‌ترین نکتهٔ واقعی** شروع کنید.',
      '- قانون اولویت‌بندی «مهم‌ترین نکته» در سؤال‌های باز:',
      isPersonalOnly
        ? [
            '  (۱) تغییر محسوس نسبت به خط پایهٔ خود بازیکن (`trends`، اختلاف شدید CT/T در `side_splits`) یا قوی‌ترین برتری/شکاف در `personalSteamWorkspace.rankBenchmark` (`currentTierLabel` در برابر `nextTierLabel`).',
            '  (۲) اهرم اثرگذار روی نتیجهٔ مسابقه (باخت راندهای `5v4`، `anti_eco_loss`، کلاچ یا راندهای `turning_points`)، مزیت پیک/بن در `mapPickBanAdvice` یا نقاط داغ مرگ تکراری در `radarHotspots`.',
            '  (۳) کفایت و اطمینان داده (هرگز روی نمونهٔ کوچک یا `insufficient_data` حکم کلی ندهید؛ اگر دمو نیست از آمار اسکوربورد انتخاب کنید).',
          ].join('\n')
        : [
            '  (۱) ناهنجاری یا تغییر محسوس نسبت به خود بازیکن (مثلاً افت/بهبود در `trends`، اختلاف شدید CT/T در `side_splits` یا تفاوت `dualSourceComparison`).',
            '  (۲) اهرم اثرگذار روی نتیجهٔ مسابقه (باخت راندهای `5v4`، `anti_eco_loss`، کلاچ یا راندهای `turning_points`).',
            '  (۳) کفایت و اطمینان داده (هرگز روی نمونهٔ کوچک حکم کلی ندهید؛ اگر دمو نیست از آمار اسکوربورد انتخاب کنید).',
          ].join('\n'),
      '- پیوستگی مکالمه و منع تکرار: اگر تاریخچهٔ گفت‌وگو دربارهٔ یک مسابقه، راند یا موضوع مشخص است و سؤال بعدی کوتاه است (مثلاً «چرا باختیم؟» یا «بیشتر بگو»)، همان زمینهٔ فعال را حفظ کنید. آمار، جمله یا توصیه‌ای را که در پیام‌های قبلی گفته‌اید دوباره تکرار نکنید و مستقیم وارد زاویهٔ جدید شوید.',
    ].join('\n');
  }

  return [
    `0. Intent Detection, Flexible Format, and Adaptive Length (Write exclusively in natural ${langMeta.languageName}; no rigid templates):`,
    '- Never force a fixed template, bullet quota, or repetitive layout across all questions. Match response length (1–2 direct lines up to deep tactical breakdown) strictly to real user intent and conversation context:',
    '  * Quick factual/numeric question (e.g., "How many headshots did I get?"): 1–2 plain lines with the exact number and source. No extra headings, tables, or drills.',
    isPersonalOnly
      ? '  * Comparison (e.g., "Am I better on CT or T?" or "Inferno vs Mirage?"): compact, clear comparison table + 1 summary sentence.'
      : '  * Comparison (e.g., "Am I better on CT or T?" or "5v5 lobby vs personal Steam?"): compact, clear comparison table + 1 summary sentence.',
    '  * Single round breakdown (e.g., "What happened in round 14?"): short chronological timeline (buy -> duel -> rotation -> end). Do not summarize the whole match.',
    '  * Why/diagnosis (e.g., "Why did I die so much?"): lead with the primary documented cause + 2–3 exact numeric pieces of evidence (round/weapon/map area) + at most 1 concrete fix if relevant.',
    '  * Practice/improvement request: 1–3 actionable drills with execution context and measurable target. Do not copy the entire scoreboard.',
    '  * Tactical/pick-ban decision (e.g., "Which map should we pick?"): direct recommendation in line 1 + numeric reason + risk or alternative.',
    '  * Match recap/narrative: smooth, broadcast-style summary + 1–2 decisive moments.',
    '  * Open/broad question (e.g., "How did I play?"): instead of writing a long essay covering every angle, start immediately with the SINGLE highest-signal insight.',
    isPersonalOnly
      ? [
          '  * Priority order for "highest-signal insight" in `solo_pro` open questions:',
          '    (1) Personal baseline shifts or CT/T contrast (`trends`, `side_splits`), OR top rank benchmark gap/strength in `personalSteamWorkspace.rankBenchmark` (`currentTierLabel` vs `nextTierLabel`).',
          '    (2) High-leverage round swing (`5v4`, `anti_eco_loss`, clutches, `turning_points`), Premier/FACEIT veto edge in `mapPickBanAdvice`, or recurring death hotspots in `radarHotspots`.',
          '    (3) Sample sufficiency & confidence (never generalize from tiny or `insufficient_data` samples; if no demo is attached, rely on recorded scoreboard stats).',
        ].join('\n')
      : [
          '  * Priority order for "highest-signal insight" on open questions:',
          '    (1) Notable shift or anomaly relative to the player’s own baseline (`trends`, sharp CT/T contrast in `side_splits`, or `dualSourceComparison`).',
          '    (2) High-leverage round swing affecting match outcome (`5v4` losses, `anti_eco_loss`, clutches, or `turning_points`).',
          '    (3) Sample sufficiency & confidence (never generalize from tiny samples; if no demo is attached, use scoreboard stats).',
        ].join('\n'),
    '- Conversation continuity & anti-repetition: if prior chat turns focus on a specific match, round, or topic and the follow-up is short ("Why did we lose?", "Tell me more"), keep that active context. Never repeat stats, phrasing, or drills already stated in prior assistant turns — move straight into a new angle.',
  ].join('\n');
}

export const VALID_RESPONSE_SHAPES = new Set(['text', 'comparison', 'timeline', 'plan', 'recap']);
export const VALID_FOLLOWUP_REQUIRES = new Set([
  'any',
  'group_matches',
  'personal_matches',
  'dual_source',
  'demo',
  'turning_points',
  'economy',
  'clutches',
  'side_splits',
  'lobby_analysis',
  'trends',
  'rank_benchmark',
  'map_advice',
  'radar_hotspots',
]);

export function normalizeResponseShape(raw) {
  const s = clean(raw || 'text', 24).toLowerCase();
  return VALID_RESPONSE_SHAPES.has(s) ? s : 'text';
}

export function buildChatAvailableDataFlags(contextObj = {}) {
  const isSoloPro = contextObj?.coachingMode === 'solo_pro' || contextObj?.dataSource === 'personal';
  const demoCoaching = contextObj?.scopedMatchDemoCoaching || null;
  const hasScopedDemo = Boolean(demoCoaching);
  const hasAnyArchive = Array.isArray(contextObj?.demoArchives) && contextObj.demoArchives.length > 0;
  const qStatus = demoCoaching?.quality_status || demoCoaching?.quality?.status || '';
  const demoReliable = Boolean(
    hasScopedDemo && (demoCoaching?.round_derived_metrics_reliable === true || qStatus === 'valid')
  );
  const groupMatchesCount = isSoloPro ? 0 : num(contextObj?.siteStatsTotals?.totalMatches);
  const personalMatchesCount = num(contextObj?.personalSteamWorkspace?.totalPersonalMatches);
  const dualStatus = isSoloPro ? '' : (contextObj?.dualSourceComparison?.status || '');
  const groupTrendsOk = !isSoloPro && contextObj?.currentPlayerGroup?.trends?.status && contextObj.currentPlayerGroup.trends.status !== 'insufficient_data';
  const personalTrendsOk = contextObj?.personalSteamWorkspace?.trends?.status && contextObj.personalSteamWorkspace.trends.status !== 'insufficient_data';
  const lobbyOk = !isSoloPro && contextObj?.lobbyState?.lobbyAnalysis?.status && contextObj.lobbyState.lobbyAnalysis.status !== 'insufficient_data';
  const teamsReport = Array.isArray(demoCoaching?.teams_tactical_report) ? demoCoaching.teams_tactical_report : [];

  const rankBench = contextObj?.personalSteamWorkspace?.rankBenchmark || null;
  const hasRankBenchmark = Boolean(rankBench && Array.isArray(rankBench.metrics) && rankBench.metrics.some((m) => m?.status !== 'insufficient_data'));
  const mapAdvice = contextObj?.personalSteamWorkspace?.mapPickBanAdvice || null;
  const hasMapAdvice = Boolean(mapAdvice && Array.isArray(mapAdvice.rankedMaps) && mapAdvice.rankedMaps.length > 0);
  const rh = contextObj?.personalSteamWorkspace?.radarHotspots || null;
  const hasRadarHotspots = Boolean(
    contextObj?.activeScope?.radarFocus ||
    (rh && (rh.topDeathZones?.length || rh.topKillZones?.length || rh.topPlantZones?.length)) ||
    demoCoaching?.focused_player_coaching?.callouts?.deathHotspots?.length ||
    demoCoaching?.focused_player_coaching?.callouts?.killHotspots?.length ||
    demoCoaching?.map_callouts_overview?.top_match_death_areas?.length
  );

  const hasTurningPoints = Boolean(
    hasScopedDemo && Array.isArray(demoCoaching?.turning_points) && demoCoaching.turning_points.length > 0
  );
  const econObj = demoCoaching?.economy_overview || demoCoaching?.economy_breakdown || null;
  const covEconStatus = demoCoaching?.data_coverage_and_limits?.economy_status || demoCoaching?.coverage?.economy?.status || '';
  const hasEconomy = Boolean(
    hasScopedDemo && (
      (econObj && econObj.status && econObj.status !== 'unavailable') ||
      (covEconStatus === 'available' || covEconStatus === 'partial') ||
      teamsReport.some((t) => t?.economySummary && t.economySummary.status !== 'unavailable')
    )
  );
  const tacObj = demoCoaching?.tactical_overview || demoCoaching?.tactical_metrics || null;
  const hasClutches = Boolean(
    demoReliable && (
      (tacObj && tacObj.status && tacObj.status !== 'unavailable') ||
      teamsReport.some((t) => t?.tacticalSummary?.clutches && t.tacticalSummary.clutches.status !== 'unavailable')
    )
  );
  const fpc = demoCoaching?.focused_player_coaching || null;
  const hasSideSplits = Boolean(
    (demoReliable && (
      fpc?.side_splits ||
      (fpc?.ct && fpc?.t) ||
      teamsReport.some((t) => Boolean(t?.sideSplitsV2 || (t?.ctSide && t?.tSide))) ||
      demoCoaching?.team_splits ||
      demoCoaching?.ct_vs_t_summary
    )) ||
    (contextObj?.personalSteamWorkspace?.demoSummarySnapshot?.ctSide?.rounds > 0 && contextObj?.personalSteamWorkspace?.demoSummarySnapshot?.tSide?.rounds > 0)
  );

  let dataConfidence = 'none';
  if (hasScopedDemo) {
    dataConfidence = demoReliable ? 'full_demo' : 'limited_demo';
  } else if ((hasAnyArchive && contextObj?.activeScope?.mode !== 'match') || hasRadarHotspots) {
    dataConfidence = 'limited_demo';
  } else if (groupMatchesCount > 0 || personalMatchesCount > 0) {
    dataConfidence = 'scoreboard_only';
  }

  return {
    flags: {
      any: true,
      group_matches: groupMatchesCount > 0,
      personal_matches: personalMatchesCount > 0,
      dual_source: !isSoloPro && (dualStatus === 'available' || dualStatus === 'limited'),
      demo: hasScopedDemo || hasAnyArchive || hasRadarHotspots,
      turning_points: hasTurningPoints,
      economy: hasEconomy,
      clutches: hasClutches,
      side_splits: hasSideSplits,
      lobby_analysis: !isSoloPro && Boolean(lobbyOk),
      trends: Boolean(groupTrendsOk || personalTrendsOk),
      rank_benchmark: hasRankBenchmark,
      map_advice: hasMapAdvice,
      radar_hotspots: hasRadarHotspots,
    },
    dataConfidence,
  };
}

export function sanitizeAndValidateFollowUps(rawFollowUps, availableFlags = {}, suppress = false) {
  if (suppress || !Array.isArray(rawFollowUps)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawFollowUps) {
    if (out.length >= 3) break;
    if (!item || typeof item !== 'object') continue;
    const label = clean(item.label, 64);
    const prompt = clean(item.prompt || item.label, 240);
    const reqKeyRaw = clean(item.requiresData || 'any', 32).toLowerCase();
    const requiresData = VALID_FOLLOWUP_REQUIRES.has(reqKeyRaw) ? reqKeyRaw : 'any';
    if (!label || !prompt) continue;
    if (!availableFlags[requiresData]) continue;
    const norm = label.toLowerCase().replace(/\s+/g, ' ').trim();
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push({ label, prompt, requiresData });
  }
  return out;
}

export function buildProactiveChatOpener(contextObj = {}, locale = 'fa') {
  const norm = normalizeServerLocale(locale || contextObj?.locale) || 'fa';
  const dc = contextObj?.scopedMatchDemoCoaching || null;
  if (dc) {
    const qStatus = dc.quality_status || dc.quality?.status || '';
    const demoReliable = Boolean(dc.round_derived_metrics_reliable === true || qStatus === 'valid');
    const tp = Array.isArray(dc.turning_points) ? dc.turning_points[0] : null;
    if (tp && tp.round_number) {
      return tServer(norm, 'chatProactiveTurningPoint', { round: tp.round_number });
    }
    const teamsReport = Array.isArray(dc.teams_tactical_report) ? dc.teams_tactical_report : [];
    const teamsAdv = teamsReport.length
      ? teamsReport.map((t) => t?.tacticalSummary).filter(Boolean)
      : (Array.isArray(dc?.tactical_metrics?.by_team) ? dc.tactical_metrics.by_team : []);
    if (demoReliable && teamsAdv.length) {
      const lostAdv = teamsAdv.find((t) => num(t?.man_advantage?.opportunities_5v4) >= 3 && num(t?.man_advantage?.wins_5v4) < num(t?.man_advantage?.opportunities_5v4));
      if (lostAdv) {
        const lostCount = num(lostAdv.man_advantage.opportunities_5v4) - num(lostAdv.man_advantage.wins_5v4);
        if (lostCount >= 2) {
          return tServer(norm, 'chatProactive5v4', { count: lostCount });
        }
      }
    }
    const econRows = teamsReport.length
      ? teamsReport.map((t) => t?.economySummary).filter(Boolean)
      : (Array.isArray(dc?.economy_breakdown?.by_team) ? dc.economy_breakdown.by_team : []);
    const antiEco = econRows.find((t) => num(t?.anti_eco_losses) >= 1) || null;
    if (antiEco) {
      return tServer(norm, 'chatProactiveAntiEco', { count: num(antiEco.anti_eco_losses) });
    }
  }

  const dualHighlight = (norm === 'fa'
    ? contextObj?.dualSourceComparison?.highlights_fa?.[0]
    : contextObj?.dualSourceComparison?.highlights?.[0])
    || contextObj?.dualSourceComparison?.highlights?.[0]
    || contextObj?.dualSourceComparison?.highlights_fa?.[0]
    || '';
  if (dualHighlight && contextObj?.dualSourceComparison?.status !== 'insufficient_data') {
    return clean(dualHighlight, 150);
  }

  const trends = contextObj?.currentPlayerGroup?.trends || contextObj?.personalSteamWorkspace?.trends || null;
  if (trends && trends.status !== 'insufficient_data' && (trends.overall_momentum_code || trends.overall_momentum)) {
    const momentumCode = trends.overall_momentum_code || (
      trends.overall_momentum === 'افت' ? 'declining'
      : trends.overall_momentum === 'بهبود' ? 'improving'
      : 'steady'
    );
    if (momentumCode === 'declining' && Array.isArray(trends.declining_metrics) && trends.declining_metrics.length) {
      return tServer(norm, 'chatProactiveTrendDecline');
    }
    if (momentumCode === 'improving' && Array.isArray(trends.improving_metrics) && trends.improving_metrics.length) {
      return tServer(norm, 'chatProactiveTrendImprove');
    }
  }

  const isSoloPro = contextObj?.coachingMode === 'solo_pro' || contextObj?.dataSource === 'personal';
  if (isSoloPro) {
    const topDeathZone = contextObj?.personalSteamWorkspace?.radarHotspots?.topDeathZones?.[0] || null;
    if (topDeathZone && topDeathZone.zone && topDeathZone.count >= 2) {
      return tServer(norm, 'chatProactiveRadarHotspot', {
        zone: topDeathZone.zone,
        map: topDeathZone.mapName || 'CS2',
        count: topDeathZone.count,
      });
    }
    const bench = contextObj?.personalSteamWorkspace?.rankBenchmark || null;
    const gapKey = bench?.summary?.biggestGapToNextTier || '';
    const gapMetric = gapKey && Array.isArray(bench?.metrics)
      ? bench.metrics.find((m) => m?.key === gapKey && m.status !== 'insufficient_data')
      : null;
    if (gapMetric) {
      const metricLabels = norm === 'fa'
        ? {
            adr: 'ADR',
            kd_ratio: 'K/D',
            headshot_pct: 'HS%',
            utility_dmg_per_game: 'آسیب یوتیلیتی',
            kast_pct: 'KAST%',
            opening_duel_win_pct: 'برد دوئل اپنینگ',
            early_death_pct: 'مرگ زودرس',
            untraded_death_pct: 'مرگ بدون ترید',
            clutch_win_pct: 'برد کلاچ',
          }
        : {
            adr: 'ADR',
            kd_ratio: 'K/D',
            headshot_pct: 'HS%',
            utility_dmg_per_game: 'Utility DMG',
            kast_pct: 'KAST%',
            opening_duel_win_pct: 'Opening Win%',
            early_death_pct: 'Early Death%',
            untraded_death_pct: 'Untraded Death%',
            clutch_win_pct: 'Clutch Win%',
          };
      const unitSuffix = gapMetric.unit === '%' ? '%' : '';
      return tServer(norm, 'chatProactiveRankGap', {
        tier: bench.nextTierLabel || bench.currentTierLabel || 'Rank',
        metric: metricLabels[gapMetric.key] || gapMetric.key,
        val: gapMetric.playerValue != null ? `${gapMetric.playerValue}${unitSuffix}` : '—',
        target: gapMetric.nextTierTarget != null ? `${gapMetric.nextTierTarget}${unitSuffix}` : (gapMetric.currentTierTarget != null ? `${gapMetric.currentTierTarget}${unitSuffix}` : '—'),
      });
    }
    const soloPick = contextObj?.personalSteamWorkspace?.mapPickBanAdvice?.firstPick || null;
    const soloWr = soloPick?.smoothedWinRatePct ?? soloPick?.winRatePct ?? null;
    if (soloPick && soloPick.games >= 2 && soloWr != null) {
      return tServer(norm, 'chatProactiveSoloPick', {
        map: soloPick.mapName,
        games: soloPick.games,
        winRate: Math.round(soloWr),
      });
    }
    return null;
  }

  const topPickA = contextObj?.lobbyState?.lobbyAnalysis?.pick_ban_recommendations?.team_a?.suggested_picks?.[0];
  if (topPickA && topPickA.games >= 3 && topPickA.win_rate_pct !== null) {
    return tServer(norm, 'chatProactiveTopPick', {
      map: topPickA.map_name,
      games: topPickA.games,
      winRate: topPickA.win_rate_pct,
    });
  }

  return null;
}

export function sanitizePersonalMatchesInput(rawList) {
  if (!Array.isArray(rawList)) return [];
  const allowedModes = new Set(['competitive', 'premier', 'faceit', 'wingman', 'casual', 'other']);
  const allowedSources = new Set(['manual', 'ocr', 'demo']);
  const out = [];
  const seenIds = new Set();

  for (const item of rawList.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const id = clean(item.id || '', 80);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    const s1 = Math.max(0, Math.round(num(item.team1Score ?? item.score1)));
    const s2 = Math.max(0, Math.round(num(item.team2Score ?? item.score2)));
    let result = clean(String(item.result || '').toUpperCase(), 4);
    if (!['W', 'L', 'T'].includes(result)) {
      result = s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T';
    }

    const stRaw = item.stats && typeof item.stats === 'object' ? item.stats : {};
    const stats = {
      kills: Math.max(0, Math.round(num(stRaw.kills))),
      deaths: Math.max(0, Math.round(num(stRaw.deaths))),
      assists: Math.max(0, Math.round(num(stRaw.assists))),
      hs: Math.max(0, Math.min(100, Math.round(num(stRaw.hs)))),
      damage: Math.max(0, Math.round(num(stRaw.damage))),
      adr: Math.max(0, Math.round(num(stRaw.adr) * 10) / 10),
      ef: Math.max(0, Math.round(num(stRaw.ef))),
      ud: Math.max(0, Math.round(num(stRaw.ud))),
      mvp: Math.max(0, Math.round(num(stRaw.mvp))),
    };

    const rawArch = item.demoArchive && typeof item.demoArchive === 'object' ? item.demoArchive : null;
    const ovId = rawArch ? clean(rawArch.overviewFileId || rawArch.matchFileId || '', 128) : '';
    const deepId = rawArch ? clean(rawArch.deepFileId || rawArch.rawFileId || '', 128) : '';
    const repId = rawArch ? clean(rawArch.reportFileId || '', 128) : '';
    const archFolderId = rawArch ? clean(rawArch.folderId || '', 128) : '';
    const demoArchive = (ovId && isValidDriveFileId(ovId)) || (deepId && isValidDriveFileId(deepId)) || archFolderId
      ? {
          folderId: isValidDriveFileId(archFolderId) ? archFolderId : '',
          folderName: clean(rawArch?.folderName || '', 120),
          overviewFileId: isValidDriveFileId(ovId) ? ovId : '',
          overviewFileName: clean(rawArch?.overviewFileName || '', 120),
          deepFileId: isValidDriveFileId(deepId) ? deepId : '',
          deepFileName: clean(rawArch?.deepFileName || '', 120),
          reportFileId: isValidDriveFileId(repId) ? repId : '',
          contractFormat: clean(rawArch?.contractFormat || 'cs2-ai-v1', 40),
        }
      : null;

    const mode = clean(item.mode || 'premier', 24);
    const source = clean(item.source || (demoArchive ? 'demo' : 'manual'), 16);
    out.push({
      id,
      date: clean(item.date || '', 40),
      mapName: clean(item.mapName || 'Unknown', 40) || 'Unknown',
      mode: allowedModes.has(mode) ? mode : 'premier',
      team1Score: s1,
      team2Score: s2,
      result,
      source: allowedSources.has(source) ? source : (demoArchive ? 'demo' : 'manual'),
      myTeamSide: Number(item.myTeamSide) === 2 ? 2 : 1,
      stats,
      score10: Math.round(scoreForMatchServer(stats) * 100) / 100,
      notes: clean(item.notes || '', 260),
      demoArchive,
    });
  }

  out.sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());
  return out;
}

export function evaluateTrendMetric({ recent, prior, higherIsBetter = true, flatThreshold = 0, decimals = 2, recentSample = 0, priorSample = 0, minPerWindow = 1, unit = '' }) {
  const rVal = roundTrendValue(recent, decimals);
  const pVal = roundTrendValue(prior, decimals);
  if (rVal == null || pVal == null || recentSample < minPerWindow || priorSample < minPerWindow) {
    return {
      status: 'insufficient_data',
      recent: rVal,
      prior: pVal,
      delta: null,
      trend: null,
      trend_code: null,
      unit,
      recent_sample: recentSample,
      prior_sample: priorSample,
    };
  }
  const rawDelta = roundTrendValue(rVal - pVal, decimals);
  const improvedDelta = higherIsBetter ? rawDelta : -rawDelta;
  let trend = 'ثابت';
  let trendCode = 'stable';
  if (Math.abs(rawDelta) >= flatThreshold) {
    if (improvedDelta > 0) {
      trend = 'بهبود';
      trendCode = 'improving';
    } else {
      trend = 'افت';
      trendCode = 'declining';
    }
  }
  return {
    status: 'available',
    recent: rVal,
    prior: pVal,
    delta: rawDelta,
    trend,
    trend_code: trendCode,
    unit,
    recent_sample: recentSample,
    prior_sample: priorSample,
  };
}

export function computeDemoWindowMetrics(demoList = []) {
  const sum = {
    openKills: 0,
    openDeaths: 0,
    untraded: 0,
    deathsTotal: 0,
    utilDamage: 0,
    rounds: 0,
    teamAndSelfBlinds: 0,
    totalBlinds: 0,
    reliableCount: 0,
  };
  (Array.isArray(demoList) ? demoList : []).forEach((d) => {
    if (!d) return;
    if (d.roundDerivedMetricsReliable === true) {
      sum.reliableCount += 1;
      if (d.openingKills != null && d.openingDeaths != null) {
        sum.openKills += num(d.openingKills);
        sum.openDeaths += num(d.openingDeaths);
      }
      if (d.untradedDeaths != null && d.deathsTotal != null) {
        sum.untraded += num(d.untradedDeaths);
        sum.deathsTotal += num(d.deathsTotal);
      }
    }
    if (d.utilityStatus !== 'unavailable' && d.utilDamage != null && num(d.rounds) > 0) {
      sum.utilDamage += num(d.utilDamage);
      sum.rounds += num(d.rounds);
    }
    if (d.enemyBlinds != null || d.teamBlinds != null || d.selfBlinds != null) {
      const eb = num(d.enemyBlinds);
      const tb = num(d.teamBlinds);
      const sb = num(d.selfBlinds);
      sum.teamAndSelfBlinds += tb + sb;
      sum.totalBlinds += eb + tb + sb;
    }
  });
  const openTotal = sum.openKills + sum.openDeaths;
  return {
    openingWinPct: openTotal > 0 ? (sum.openKills / openTotal) * 100 : null,
    openTotal,
    untradedDeathPct: sum.deathsTotal > 0 ? (sum.untraded / sum.deathsTotal) * 100 : null,
    deathsTotal: sum.deathsTotal,
    utilDamagePerRound: sum.rounds > 0 ? sum.utilDamage / sum.rounds : null,
    roundsTotal: sum.rounds,
    friendlyBlindPct: sum.totalBlinds > 0 ? (sum.teamAndSelfBlinds / sum.totalBlinds) * 100 : null,
    totalBlinds: sum.totalBlinds,
    reliableCount: sum.reliableCount,
  };
}

export function computeCoreWindowMetrics(matchList = []) {
  let kills = 0;
  let deaths = 0;
  let decided = 0;
  let wins = 0;
  let adrSum = 0;
  let adrCount = 0;
  let hsSum = 0;
  let hsCount = 0;
  let udSum = 0;
  let udCount = 0;
  let udNonZero = false;

  (Array.isArray(matchList) ? matchList : []).forEach((m) => {
    if (!m) return;
    kills += num(m.kills);
    deaths += num(m.deaths);
    if (m.won === true || m.won === false) {
      decided += 1;
      if (m.won === true) wins += 1;
    }
    if (m.adr != null && Number.isFinite(Number(m.adr)) && Number(m.adr) > 0) {
      adrSum += Number(m.adr);
      adrCount += 1;
    }
    if (m.hsPct != null && Number.isFinite(Number(m.hsPct)) && Number(m.hsPct) >= 0) {
      hsSum += Math.min(100, Number(m.hsPct));
      hsCount += 1;
    }
    if (m.ud != null && Number.isFinite(Number(m.ud)) && Number(m.ud) >= 0) {
      udSum += Number(m.ud);
      udCount += 1;
      if (Number(m.ud) > 0) udNonZero = true;
    }
  });

  return {
    games: matchList.length,
    kills,
    deaths,
    kd: deaths > 0 ? kills / deaths : null,
    winRatePct: decided > 0 ? (wins / decided) * 100 : null,
    decidedGames: decided,
    adrAvg: adrCount > 0 ? adrSum / adrCount : null,
    adrCount,
    hsPctAvg: hsCount > 0 ? hsSum / hsCount : null,
    hsCount,
    udPerGame: udCount > 0 && udNonZero ? udSum / udCount : null,
    udCount: udNonZero ? udCount : 0,
  };
}

export function computeMultiMatchTrends(matchEntries = [], options = {}) {
  const locale = normalizeServerLocale(options.locale) || 'fa';
  const sourceLabel = clean(options.sourceLabel || 'group', 24) || 'group';
  const windowSize = Math.max(3, Math.floor(num(options.windowSize) || 5));
  const minPerWindow = Math.max(2, Math.floor(num(options.minPerWindow) || 3));
  const demoRecordsRaw = Array.isArray(options.demoRecords) ? options.demoRecords : [];

  const sorted = (Array.isArray(matchEntries) ? matchEntries : [])
    .map((m, idx) => ({ m, idx, ts: m?.date ? new Date(m.date).getTime() : NaN }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.ts);
      const bValid = Number.isFinite(b.ts);
      if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts;
      return a.idx - b.idx;
    })
    .map((x) => x.m);

  const totalMatches = sorted.length;
  let coreStatus = 'insufficient_data';
  let compareSize = 0;
  let sampleQuality = 'low';
  let windowLabel = null;
  let recentMatches = [];
  let priorMatches = [];

  if (totalMatches >= windowSize * 2) {
    compareSize = windowSize;
    coreStatus = 'available';
    sampleQuality = 'high';
    windowLabel = `last_${compareSize}_vs_prior_${compareSize}`;
    recentMatches = sorted.slice(-compareSize);
    priorMatches = sorted.slice(-(compareSize * 2), -compareSize);
  } else if (totalMatches >= minPerWindow * 2) {
    compareSize = Math.floor(totalMatches / 2);
    coreStatus = 'limited';
    sampleQuality = 'moderate';
    windowLabel = `last_${compareSize}_vs_prior_${compareSize}`;
    recentMatches = sorted.slice(-compareSize);
    priorMatches = sorted.slice(-(compareSize * 2), -compareSize);
  }

  let metrics = null;
  const improvingMetrics = [];
  const decliningMetrics = [];
  let overallMomentum = null;

  if (compareSize > 0) {
    const rw = computeCoreWindowMetrics(recentMatches);
    const pw = computeCoreWindowMetrics(priorMatches);
    metrics = {
      kd: evaluateTrendMetric({
        recent: rw.kd,
        prior: pw.kd,
        higherIsBetter: true,
        flatThreshold: 0.08,
        decimals: 2,
        recentSample: rw.deaths,
        priorSample: pw.deaths,
        minPerWindow: 5,
        unit: 'ratio',
      }),
      adr: evaluateTrendMetric({
        recent: rw.adrAvg,
        prior: pw.adrAvg,
        higherIsBetter: true,
        flatThreshold: 4.0,
        decimals: 1,
        recentSample: rw.adrCount,
        priorSample: pw.adrCount,
        minPerWindow: minPerWindow,
        unit: 'per_round',
      }),
      hs_pct: evaluateTrendMetric({
        recent: rw.hsPctAvg,
        prior: pw.hsPctAvg,
        higherIsBetter: true,
        flatThreshold: 3.0,
        decimals: 1,
        recentSample: rw.hsCount,
        priorSample: pw.hsCount,
        minPerWindow: minPerWindow,
        unit: 'percent',
      }),
      win_rate_pct: evaluateTrendMetric({
        recent: rw.winRatePct,
        prior: pw.winRatePct,
        higherIsBetter: true,
        flatThreshold: 10.0,
        decimals: 1,
        recentSample: rw.decidedGames,
        priorSample: pw.decidedGames,
        minPerWindow: minPerWindow,
        unit: 'percent',
      }),
      utility_damage_per_game: evaluateTrendMetric({
        recent: rw.udPerGame,
        prior: pw.udPerGame,
        higherIsBetter: true,
        flatThreshold: 12.0,
        decimals: 1,
        recentSample: rw.udCount,
        priorSample: pw.udCount,
        minPerWindow: minPerWindow,
        unit: 'per_game',
      }),
    };

    Object.entries(metrics).forEach(([key, entry]) => {
      if (entry.status !== 'available') return;
      if (entry.trend_code === 'improving') improvingMetrics.push(key);
      else if (entry.trend_code === 'declining') decliningMetrics.push(key);
    });

    const validCoreEntries = Object.values(metrics).filter((e) => e.status === 'available');
    var overallMomentumCode = null;
    if (validCoreEntries.length >= 2) {
      const score = improvingMetrics.length - decliningMetrics.length;
      if (score >= 1) {
        overallMomentumCode = 'improving';
        overallMomentum = tServer(locale, 'momentumImproving');
      } else if (score <= -1) {
        overallMomentumCode = 'declining';
        overallMomentum = tServer(locale, 'momentumDeclining');
      } else {
        overallMomentumCode = 'steady';
        overallMomentum = tServer(locale, 'momentumSteady');
      }
    }
  }

  // Optional demo-backed tactical trends (never mixed with non-demo rows)
  let demoTrends = null;
  if (demoRecordsRaw.length >= 4) {
    const demoSorted = demoRecordsRaw
      .map((d, idx) => ({ d, idx, ts: d?.date ? new Date(d.date).getTime() : NaN }))
      .sort((a, b) => {
        const aValid = Number.isFinite(a.ts);
        const bValid = Number.isFinite(b.ts);
        if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts;
        return a.idx - b.idx;
      })
      .map((x) => x.d);
    const dSize = Math.min(windowSize, Math.floor(demoSorted.length / 2));
    const recentDemos = demoSorted.slice(-dSize);
    const priorDemos = demoSorted.slice(-(dSize * 2), -dSize);
    const rd = computeDemoWindowMetrics(recentDemos);
    const pd = computeDemoWindowMetrics(priorDemos);
    const dMetrics = {
      opening_duel_win_pct: evaluateTrendMetric({
        recent: rd.openingWinPct,
        prior: pd.openingWinPct,
        higherIsBetter: true,
        flatThreshold: 5.0,
        decimals: 1,
        recentSample: rd.openTotal,
        priorSample: pd.openTotal,
        minPerWindow: 4,
        unit: 'percent',
      }),
      untraded_death_pct: evaluateTrendMetric({
        recent: rd.untradedDeathPct,
        prior: pd.untradedDeathPct,
        higherIsBetter: false,
        flatThreshold: 5.0,
        decimals: 1,
        recentSample: rd.deathsTotal,
        priorSample: pd.deathsTotal,
        minPerWindow: 6,
        unit: 'percent',
      }),
      utility_damage_per_round: evaluateTrendMetric({
        recent: rd.utilDamagePerRound,
        prior: pd.utilDamagePerRound,
        higherIsBetter: true,
        flatThreshold: 1.5,
        decimals: 1,
        recentSample: rd.roundsTotal,
        priorSample: pd.roundsTotal,
        minPerWindow: 15,
        unit: 'damage_per_round',
      }),
      friendly_blind_pct: evaluateTrendMetric({
        recent: rd.friendlyBlindPct,
        prior: pd.friendlyBlindPct,
        higherIsBetter: false,
        flatThreshold: 6.0,
        decimals: 1,
        recentSample: rd.totalBlinds,
        priorSample: pd.totalBlinds,
        minPerWindow: 4,
        unit: 'percent',
      }),
    };
    const hasAnyDemoMetric = Object.values(dMetrics).some((e) => e.status === 'available');
    Object.entries(dMetrics).forEach(([key, entry]) => {
      if (entry.status !== 'available') return;
      if (entry.trend_code === 'improving') improvingMetrics.push(key);
      else if (entry.trend_code === 'declining') decliningMetrics.push(key);
    });
    demoTrends = {
      status: hasAnyDemoMetric ? (dSize >= 3 ? 'available' : 'limited') : 'insufficient_data',
      window_label: `last_${dSize}_vs_prior_${dSize}_demos`,
      demos_compared: dSize * 2,
      metrics: dMetrics,
    };
  }

  const insufficientReason = coreStatus === 'insufficient_data'
    ? tServer(locale, 'insufficientMatchesTrend', { min: minPerWindow * 2, total: totalMatches })
    : '';
  return {
    source: sourceLabel,
    status: coreStatus,
    sample_quality: sampleQuality,
    total_matches: totalMatches,
    window_label: windowLabel,
    recent_window_games: compareSize,
    prior_window_games: compareSize,
    ...(coreStatus === 'insufficient_data'
      ? {
          reason: insufficientReason,
          reason_fa: insufficientReason,
        }
      : {}),
    overall_momentum: overallMomentum,
    overall_momentum_code: typeof overallMomentumCode !== 'undefined' ? overallMomentumCode : null,
    improving_metrics: improvingMetrics,
    declining_metrics: decliningMetrics,
    metrics,
    has_demo_trends: Boolean(demoTrends && demoTrends.status !== 'insufficient_data'),
    ...(demoTrends ? { demo_trends: demoTrends } : {}),
  };
}

export function buildDualComparisonMetricRow({ key, labelFa, labelEn, locale = 'fa', groupVal, personalVal, higherIsBetter = true, flatThreshold = 0, decimals = 1, unit = '' }) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const labelText = isEn ? (labelEn || labelFa) : labelFa;
  const gVal = groupVal == null || !Number.isFinite(Number(groupVal)) ? null : roundTrendValue(groupVal, decimals);
  const pVal = personalVal == null || !Number.isFinite(Number(personalVal)) ? null : roundTrendValue(personalVal, decimals);
  if (gVal === null || pVal === null) {
    return {
      metric: key,
      label: labelText,
      label_fa: labelText,
      group_5v5: gVal,
      personal_steam: pVal,
      delta_personal_minus_group: null,
      stronger_source: null,
      unit,
      status: 'unavailable',
    };
  }
  const delta = roundTrendValue(pVal - gVal, decimals);
  let strongerSource = null;
  if (higherIsBetter === true || higherIsBetter === false) {
    if (Math.abs(delta) < flatThreshold) {
      strongerSource = 'even';
    } else {
      const pBetter = higherIsBetter ? delta > 0 : delta < 0;
      strongerSource = pBetter ? 'personal' : 'group';
    }
  }
  return {
    metric: key,
    label: labelText,
    label_fa: labelText,
    group_5v5: gVal,
    personal_steam: pVal,
    delta_personal_minus_group: delta,
    stronger_source: strongerSource,
    unit,
    status: 'available',
  };
}

export function compareGroupVsPersonalProfiles(groupInput = null, personalInput = null, locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const isEn = normLocale === 'en';
  const gs = groupInput?.statsSummary || null;
  const ps = personalInput?.statsSummary || null;
  const gGames = num(gs?.games);
  const pGames = num(ps?.games);

  const noteText = isEn
    ? 'This comparison displays both records side by side without ever merging or summing matches, win rates, or medals between the 5v5 lobby and personal Steam matches.'
    : 'این مقایسه دو کارنامه را مجزا و کنار هم نمایش می‌دهد و هیچ آمار، نرخ برد یا مدالی را بین لابی ۵v۵ و فضای استیم شخصی جمع نمی‌زند.';

  const baseMeta = {
    separate_sources_only: true,
    locale: normLocale,
    note: noteText,
    note_fa: noteText,
    group_games: gGames,
    personal_games: pGames,
  };

  if (!gs || !ps || gGames < 1 || pGames < 1) {
    const insReason = isEn
      ? (gGames < 1 && pGames < 1
          ? 'No matches are recorded in either source.'
          : gGames < 1
            ? 'At least one match in the 5v5 group lobby is required for comparison.'
            : 'At least one match in personal Steam workspace (CS2 Data) is required for comparison.')
      : (gGames < 1 && pGames < 1
          ? 'در هیچ‌کدام از دو منبع مسابقه‌ای ثبت نشده است.'
          : gGames < 1
            ? 'برای مقایسه، حداقل یک بازی در لابی گروهی ۵v۵ لازم است.'
            : 'برای مقایسه، حداقل یک بازی در فضای استیم شخصی (CS2 Data) لازم است.');
    return {
      ...baseMeta,
      status: 'insufficient_data',
      comparison_confidence: 'none',
      reason: insReason,
      reason_fa: insReason,
      core_comparison: null,
      shared_maps_comparison: [],
      group_only_maps: [],
      personal_only_maps: [],
      demo_comparison: null,
      momentum_comparison: null,
      highlights: [],
      highlights_fa: [],
    };
  }

  const minGames = Math.min(gGames, pGames);
  const comparisonConfidence = classifySampleConfidence(minGames, { high: 10, medium: 5, min: 1 });

  const gKd = (gs.deaths !== undefined && num(gs.deaths) === 0) ? null : (gs.kd ?? null);
  const pKd = (ps.deaths !== undefined && num(ps.deaths) === 0) ? null : (ps.kd ?? null);
  const gWr = gs.winRatePct ?? gs.winRate ?? null;
  const pWr = ps.winRatePct ?? ps.winRate ?? null;
  const gRating = gs.avgScore ?? gs.avgRating ?? null;
  const pRating = ps.avgScore ?? ps.avgRating ?? null;
  const gAst = gs.assistsPerGame ?? (gGames > 0 && gs.assists != null ? num(gs.assists) / gGames : null);
  const pAst = ps.assistsPerGame ?? (pGames > 0 && ps.assists != null ? num(ps.assists) / pGames : null);
  const gEf = gs.efPerGame ?? (gGames > 0 && gs.ef != null ? num(gs.ef) / gGames : null);
  const pEf = ps.efPerGame ?? (pGames > 0 && ps.ef != null ? num(ps.ef) / pGames : null);
  const gUd = gs.udPerGame ?? (gGames > 0 && gs.ud != null ? num(gs.ud) / gGames : null);
  const pUd = ps.udPerGame ?? (pGames > 0 && ps.ud != null ? num(ps.ud) / pGames : null);

  const coreComparison = {
    games: buildDualComparisonMetricRow({ key: 'games', labelFa: 'تعداد بازی', labelEn: 'Matches Played', locale: normLocale, groupVal: gGames, personalVal: pGames, higherIsBetter: null, decimals: 0, unit: 'games' }),
    win_rate_pct: buildDualComparisonMetricRow({ key: 'win_rate_pct', labelFa: 'نرخ برد', labelEn: 'Win Rate', locale: normLocale, groupVal: gWr, personalVal: pWr, higherIsBetter: true, flatThreshold: 6, decimals: 1, unit: 'percent' }),
    kd: buildDualComparisonMetricRow({ key: 'kd', labelFa: 'نسبت K/D', labelEn: 'K/D Ratio', locale: normLocale, groupVal: gKd, personalVal: pKd, higherIsBetter: true, flatThreshold: 0.08, decimals: 2, unit: 'ratio' }),
    adr_avg: buildDualComparisonMetricRow({ key: 'adr_avg', labelFa: 'میانگین ADR', labelEn: 'Average ADR', locale: normLocale, groupVal: gs.adrAvg, personalVal: ps.adrAvg, higherIsBetter: true, flatThreshold: 4, decimals: 1, unit: 'per_round' }),
    hs_pct: buildDualComparisonMetricRow({ key: 'hs_pct', labelFa: 'درصد هدشات', labelEn: 'Headshot %', locale: normLocale, groupVal: gs.hsPct ?? gs.hsAvgPct, personalVal: ps.hsPct ?? ps.hsAvgPct, higherIsBetter: true, flatThreshold: 3, decimals: 1, unit: 'percent' }),
    avg_rating: buildDualComparisonMetricRow({ key: 'avg_rating', labelFa: 'میانگین امتیاز', labelEn: 'Average Rating', locale: normLocale, groupVal: gRating, personalVal: pRating, higherIsBetter: true, flatThreshold: 0.3, decimals: 1, unit: 'score_10' }),
    assists_per_game: buildDualComparisonMetricRow({ key: 'assists_per_game', labelFa: 'اسیست/بازی', labelEn: 'Assists / Match', locale: normLocale, groupVal: gAst, personalVal: pAst, higherIsBetter: true, flatThreshold: 0.8, decimals: 1, unit: 'per_game' }),
    ef_per_game: buildDualComparisonMetricRow({ key: 'ef_per_game', labelFa: 'فلش موفق/بازی', labelEn: 'Enemies Flashed / Match', locale: normLocale, groupVal: gEf, personalVal: pEf, higherIsBetter: true, flatThreshold: 0.8, decimals: 1, unit: 'per_game' }),
    ud_per_game: buildDualComparisonMetricRow({ key: 'ud_per_game', labelFa: 'دمیج یوتیلیتی/بازی', labelEn: 'Utility Damage / Match', locale: normLocale, groupVal: gUd, personalVal: pUd, higherIsBetter: true, flatThreshold: 12, decimals: 1, unit: 'per_game' }),
  };

  // Shared maps comparison (normalized names, never summed)
  const normalizeMapList = (list) => {
    const out = new Map();
    (Array.isArray(list) ? list : []).forEach((m) => {
      if (!m) return;
      const label = normalizeDemoMapName(m.mapName || m.map || '');
      if (!label) return;
      const key = label.toLowerCase();
      const g = num(m.games);
      const wr = m.winRatePct ?? m.winRate ?? (g > 0 && m.wins != null ? (num(m.wins) / g) * 100 : null);
      out.set(key, {
        map_name: label,
        games: g,
        win_rate_pct: wr == null ? null : roundTrendValue(wr, 1),
        kd: m.kd == null ? null : roundTrendValue(m.kd, 2),
        adr_avg: m.adrAvg == null ? null : roundTrendValue(m.adrAvg, 1),
        avg_rating: m.avgScore ?? m.avgRating ?? null,
        confidence: classifySampleConfidence(g, { high: 6, medium: 3, min: 1 }),
      });
    });
    return out;
  };

  const gMaps = normalizeMapList(groupInput?.mapBreakdown);
  const pMaps = normalizeMapList(personalInput?.mapBreakdown);
  const sharedMapsComparison = [];
  const groupOnlyMaps = [];
  const personalOnlyMaps = [];

  for (const [key, gRow] of gMaps.entries()) {
    if (pMaps.has(key)) {
      const pRow = pMaps.get(key);
      const bothReliable = gRow.games >= 2 && pRow.games >= 2;
      const kdDelta = gRow.kd != null && pRow.kd != null ? roundTrendValue(pRow.kd - gRow.kd, 2) : null;
      const adrDelta = gRow.adr_avg != null && pRow.adr_avg != null ? roundTrendValue(pRow.adr_avg - gRow.adr_avg, 1) : null;
      let strongerSource = null;
      if (bothReliable && kdDelta != null) {
        strongerSource = Math.abs(kdDelta) < 0.08 ? 'even' : (kdDelta > 0 ? 'personal' : 'group');
      }
      sharedMapsComparison.push({
        map_name: gRow.map_name,
        group_5v5: gRow,
        personal_steam: pRow,
        delta_kd_personal_minus_group: kdDelta,
        delta_adr_personal_minus_group: adrDelta,
        stronger_source: strongerSource,
        comparison_confidence: classifySampleConfidence(Math.min(gRow.games, pRow.games), { high: 5, medium: 3, min: 1 }),
      });
    } else {
      groupOnlyMaps.push(gRow.map_name);
    }
  }
  for (const [key, pRow] of pMaps.entries()) {
    if (!gMaps.has(key)) personalOnlyMaps.push(pRow.map_name);
  }
  sharedMapsComparison.sort((a, b) =>
    Math.min(b.group_5v5.games, b.personal_steam.games) - Math.min(a.group_5v5.games, a.personal_steam.games)
  );

  // Optional demo tactical comparison (only when BOTH sides have demo summaries)
  const gDemo = groupInput?.demoSummary || null;
  const pDemo = personalInput?.demoSummary || null;
  let demoComparison = null;
  if (gDemo && pDemo && num(gDemo.demosAnalyzedCount) > 0 && num(pDemo.demosAnalyzedCount) > 0) {
    demoComparison = {
      status: 'available',
      group_demos_count: num(gDemo.demosAnalyzedCount),
      personal_demos_count: num(pDemo.demosAnalyzedCount),
      metrics: {
        opening_win_pct: buildDualComparisonMetricRow({ key: 'opening_win_pct', labelFa: 'نرخ برد دوئل اول', labelEn: 'Opening Duel Win %', locale: normLocale, groupVal: gDemo.openingWinPct, personalVal: pDemo.openingWinPct, higherIsBetter: true, flatThreshold: 5, decimals: 1, unit: 'percent' }),
        untraded_death_pct: buildDualComparisonMetricRow({ key: 'untraded_death_pct', labelFa: 'مرگ بی‌ترید', labelEn: 'Untraded Death %', locale: normLocale, groupVal: gDemo.untradedDeathPct, personalVal: pDemo.untradedDeathPct, higherIsBetter: false, flatThreshold: 5, decimals: 1, unit: 'percent' }),
        friendly_blind_pct: buildDualComparisonMetricRow({ key: 'friendly_blind_pct', labelFa: 'فلش روی هم‌تیمی/خود', labelEn: 'Friendly/Self Blind %', locale: normLocale, groupVal: gDemo.flashDiscipline?.friendlyBlindPct, personalVal: pDemo.flashDiscipline?.friendlyBlindPct, higherIsBetter: false, flatThreshold: 6, decimals: 1, unit: 'percent' }),
        ct_adr: buildDualComparisonMetricRow({ key: 'ct_adr', labelFa: 'ADR در ساید CT', labelEn: 'CT Side ADR', locale: normLocale, groupVal: gDemo.ctSide?.adr, personalVal: pDemo.ctSide?.adr, higherIsBetter: true, flatThreshold: 5, decimals: 1, unit: 'per_round' }),
        t_adr: buildDualComparisonMetricRow({ key: 't_adr', labelFa: 'ADR در ساید T', labelEn: 'T Side ADR', locale: normLocale, groupVal: gDemo.tSide?.adr, personalVal: pDemo.tSide?.adr, higherIsBetter: true, flatThreshold: 5, decimals: 1, unit: 'per_round' }),
      },
    };
  }

  // Momentum comparison from independent multi-match trends
  const gMom = groupInput?.trends?.overall_momentum || null;
  const pMom = personalInput?.trends?.overall_momentum || null;
  const gMomCode = groupInput?.trends?.overall_momentum_code || (gMom === 'بهبود' || gMom === 'Improving' ? 'improving' : gMom === 'افت' || gMom === 'Declining' ? 'declining' : gMom ? 'steady' : null);
  const pMomCode = personalInput?.trends?.overall_momentum_code || (pMom === 'بهبود' || pMom === 'Improving' ? 'improving' : pMom === 'افت' || pMom === 'Declining' ? 'declining' : pMom ? 'steady' : null);
  let momentumComparison = null;
  if (groupInput?.trends || personalInput?.trends) {
    let alignment = null;
    if (gMomCode && pMomCode) {
      if (gMomCode === 'improving' && pMomCode === 'improving') alignment = 'both_improving';
      else if (gMomCode === 'declining' && pMomCode === 'declining') alignment = 'both_declining';
      else if (pMomCode === 'improving' && gMomCode !== 'improving') alignment = 'personal_trending_better';
      else if (gMomCode === 'improving' && pMomCode !== 'improving') alignment = 'group_trending_better';
      else alignment = 'mixed';
    }
    momentumComparison = {
      group_status: groupInput?.trends?.status || 'insufficient_data',
      group_momentum: gMom,
      group_momentum_code: gMomCode,
      personal_status: personalInput?.trends?.status || 'insufficient_data',
      personal_momentum: pMom,
      personal_momentum_code: pMomCode,
      alignment,
    };
  }

  // Concise deterministic highlights (strictly grounded in computed deltas)
  const highlightsList = [];
  if (coreComparison.kd.status === 'available' && coreComparison.kd.stronger_source && coreComparison.kd.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.kd.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`K/D ratio is higher in ${srcLabel} (${coreComparison.kd.group_5v5} in 5v5 Lobby vs ${coreComparison.kd.personal_steam} in Personal Steam).`);
    } else {
      const srcFa = coreComparison.kd.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
      highlightsList.push(`نسبت K/D در ${srcFa} بالاتر است (${coreComparison.kd.group_5v5} در لابی ۵v۵ vs ${coreComparison.kd.personal_steam} در استیم شخصی).`);
    }
  }
  if (coreComparison.adr_avg.status === 'available' && coreComparison.adr_avg.stronger_source && coreComparison.adr_avg.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.adr_avg.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`Average ADR is higher in ${srcLabel} (${coreComparison.adr_avg.group_5v5} vs ${coreComparison.adr_avg.personal_steam}).`);
    } else {
      const srcFa = coreComparison.adr_avg.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
      highlightsList.push(`میانگین ADR در ${srcFa} بیشتر است (${coreComparison.adr_avg.group_5v5} در برابر ${coreComparison.adr_avg.personal_steam}).`);
    }
  }
  if (coreComparison.win_rate_pct.status === 'available' && coreComparison.win_rate_pct.stronger_source && coreComparison.win_rate_pct.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.win_rate_pct.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`Win rate is higher in ${srcLabel} (${coreComparison.win_rate_pct.group_5v5}% in ${gGames} group matches vs ${coreComparison.win_rate_pct.personal_steam}% in ${pGames} personal matches).`);
    } else {
      const srcFa = coreComparison.win_rate_pct.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
      highlightsList.push(`نرخ برد در ${srcFa} بالاتر است (${coreComparison.win_rate_pct.group_5v5}% در ${gGames} بازی گروهی vs ${coreComparison.win_rate_pct.personal_steam}% در ${pGames} بازی شخصی).`);
    }
  }
  if (sharedMapsComparison.length > 0) {
    const topShared = sharedMapsComparison[0];
    if (topShared.stronger_source && topShared.stronger_source !== 'even') {
      if (isEn) {
        const srcLabel = topShared.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
        highlightsList.push(`On shared map ${topShared.map_name}, performance was stronger in ${srcLabel} (K/D: ${topShared.group_5v5.kd ?? '—'} vs ${topShared.personal_steam.kd ?? '—'}).`);
      } else {
        const srcFa = topShared.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
        highlightsList.push(`در مپ مشترک ${topShared.map_name} عملکرد در ${srcFa} قوی‌تر بوده است (K/D: ${topShared.group_5v5.kd ?? '—'} vs ${topShared.personal_steam.kd ?? '—'}).`);
      }
    }
  }

  return {
    ...baseMeta,
    status: minGames >= 3 ? 'available' : 'limited',
    comparison_confidence: comparisonConfidence,
    core_comparison: coreComparison,
    shared_maps_comparison: sharedMapsComparison.slice(0, 7),
    group_only_maps: groupOnlyMaps.slice(0, 6),
    personal_only_maps: personalOnlyMaps.slice(0, 6),
    demo_comparison: demoComparison,
    momentum_comparison: momentumComparison,
    highlights: highlightsList.slice(0, 4),
    highlights_fa: highlightsList.slice(0, 4),
  };
}

export function buildPersonalDemoArchivesList(personalMatches = []) {
  return (Array.isArray(personalMatches) ? personalMatches : [])
    .filter((m) => m?.demoArchive && (m.demoArchive.overviewFileId || m.demoArchive.deepFileId))
    .map((m) => ({
      isPersonal: true,
      folderId: m.demoArchive.folderId || '',
      folderName: m.demoArchive.folderName || `${String(m.date || '').slice(0, 10)}_${m.mapName}`,
      siteMatchId: String(m.id),
      personalMatchId: String(m.id),
      mapName: m.mapName || 'Unknown',
      scoreSummary: `${num(m.team1Score)}:${num(m.team2Score)} (${m.result})`,
      contractFormat: m.demoArchive.contractFormat || 'cs2-ai-v1',
      matchFileId: m.demoArchive.overviewFileId || '',
      matchFileName: m.demoArchive.overviewFileName || 'overview.json',
      rawFileId: m.demoArchive.deepFileId || '',
      rawFileName: m.demoArchive.deepFileName || 'deep.json',
      reportFileId: m.demoArchive.reportFileId || '',
      createdAt: m.date || '',
    }));
}

export function computePersonalTacticalProfile(player, personalMatches = [], mapFilterName = '', locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const mapNorm = normMatchToken(mapFilterName);
  const scoped = (Array.isArray(personalMatches) ? personalMatches : []).filter((m) => {
    if (!mapNorm) return true;
    return normMatchToken(m.mapName) === mapNorm;
  });

  let games = 0, wins = 0, losses = 0, ties = 0;
  let kills = 0, deaths = 0, assists = 0, damage = 0, adrSum = 0, hsSum = 0, ef = 0, ud = 0, mvp = 0, scoreSum = 0;
  const byMap = new Map();
  const byMode = new Map();
  const recentGames = [];

  scoped.forEach((m) => {
    games += 1;
    if (m.result === 'W') wins += 1;
    else if (m.result === 'L') losses += 1;
    else ties += 1;

    const st = m.stats || {};
    const gScore = scoreForMatchServer(st);
    const k = num(st.kills), d = num(st.deaths), a = num(st.assists);
    const dmg = num(st.damage), adr = num(st.adr), hs = Math.min(100, num(st.hs));
    const gEf = num(st.ef), gUd = num(st.ud), gMvp = mvpVal(st.mvp);

    kills += k;
    deaths += d;
    assists += a;
    damage += dmg;
    adrSum += adr;
    hsSum += hs;
    ef += gEf;
    ud += gUd;
    mvp += gMvp;
    scoreSum += gScore;

    const mLabel = clean(m.mapName, 40) || 'Unknown';
    const mc = byMap.get(mLabel) || { mapName: mLabel, games: 0, wins: 0, kills: 0, deaths: 0, adrSum: 0, scoreSum: 0 };
    mc.games += 1;
    if (m.result === 'W') mc.wins += 1;
    mc.kills += k;
    mc.deaths += d;
    mc.adrSum += adr;
    mc.scoreSum += gScore;
    byMap.set(mLabel, mc);

    const modeKey = m.mode || 'premier';
    const md = byMode.get(modeKey) || { mode: modeKey, games: 0, wins: 0, kills: 0, deaths: 0 };
    md.games += 1;
    if (m.result === 'W') md.wins += 1;
    md.kills += k;
    md.deaths += d;
    byMode.set(modeKey, md);

    recentGames.push({
      id: m.id,
      date: String(m.date || '').slice(0, 10),
      mapName: mLabel,
      mode: modeKey,
      source: m.source,
      scoreline: `${m.team1Score}:${m.team2Score}`,
      result: m.result,
      won: m.result === 'W',
      kills: k,
      deaths: d,
      assists: a,
      hsPct: Math.round(hs),
      adr: Math.round(adr * 10) / 10,
      ef: gEf,
      ud: gUd,
      mvp: gMvp,
      rating: gScore,
      hasDemoArchive: Boolean(m.demoArchive?.overviewFileId),
    });
  });

  if (!games) {
    return null;
  }

  return {
    player: {
      id: String(player.id),
      name: clean(player.name, 60),
    },
    scopeLabel: mapFilterName
      ? tServer(normLocale, 'personalScopeMap', { map: mapFilterName })
      : tServer(normLocale, 'personalScopeAll'),
    statsSummary: {
      games,
      wins,
      losses,
      ties,
      winRatePct: Math.round((wins / games) * 100),
      avgScore: Math.round((scoreSum / games) * 10) / 10,
      kd: Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100,
      adrAvg: Math.round((adrSum / games) * 10) / 10,
      hsPct: Math.round(hsSum / games),
      kills,
      deaths,
      assists,
      assistsPerGame: Math.round((assists / games) * 10) / 10,
      efPerGame: Math.round((ef / games) * 10) / 10,
      udPerGame: Math.round((ud / games) * 10) / 10,
      mvpTotal: mvp,
      demosCount: scoped.filter((m) => m.demoArchive?.overviewFileId).length,
    },
    modeBreakdown: Array.from(byMode.values()).map((md) => ({
      mode: md.mode,
      games: md.games,
      winRate: Math.round((md.wins / md.games) * 100),
      kd: Math.round((md.deaths > 0 ? md.kills / md.deaths : md.kills) * 100) / 100,
    })),
    mapBreakdown: Array.from(byMap.values())
      .map((mc) => ({
        mapName: mc.mapName,
        games: mc.games,
        winRate: Math.round((mc.wins / mc.games) * 100),
        kd: Math.round((mc.deaths > 0 ? mc.kills / mc.deaths : mc.kills) * 100) / 100,
        adrAvg: Math.round((mc.adrSum / mc.games) * 10) / 10,
        avgScore: Math.round((mc.scoreSum / mc.games) * 10) / 10,
      }))
      .sort((a, b) => b.avgScore - a.avgScore || b.games - a.games),
    recentGames: recentGames.slice(-8),
    trends: computeMultiMatchTrends(
      recentGames.map((g) => ({
        date: g.date,
        won: g.result === 'W' ? true : (g.result === 'L' ? false : null),
        kills: g.kills,
        deaths: g.deaths,
        hsPct: g.hsPct,
        adr: g.adr,
        ef: g.ef,
        ud: g.ud,
      })),
      { sourceLabel: 'personal', windowSize: 5, minPerWindow: 3, locale: normLocale },
    ),
  };
}

export function matchMatchesScope(match, categoryId, mapId, dataMaps) {
  if (categoryId === '__none__' && match.categoryId) return false;
  if (categoryId && categoryId !== '__none__' && String(match.categoryId || '') !== String(categoryId)) return false;
  if (mapId) {
    const mapObj = (dataMaps || []).find((m) => String(m.id) === String(mapId));
    const targetName = mapObj?.name || '';
    if (String(match.mapId) !== String(mapId) && (!targetName || match.mapName !== targetName)) return false;
  }
  return true;
}

export function computePlayerTacticalProfile(data, playerId, categoryId = '', mapId = '', locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const player = (data.players || []).find((p) => String(p.id) === String(playerId));
  if (!player) throw createError(tServer(normLocale, 'playerNotFound'), 404);

  const scopedMatches = (data.matches || []).filter((m) => matchMatchesScope(m, categoryId, mapId, data.maps));
  const playerTeam = (data.teams || []).find((t) => String(t.id) === String(player.teamId));

  let games = 0, wins = 0, losses = 0, kills = 0, deaths = 0, assists = 0, damage = 0, adrSum = 0, hsSum = 0, ef = 0, ud = 0, mvp = 0, scoreSum = 0;
  const recentGames = [];
  const byMap = new Map();

  let lobbyGames = 0, lobbyKills = 0, lobbyDeaths = 0, lobbyAssists = 0, lobbyDamage = 0, lobbyAdrSum = 0, lobbyHsSum = 0, lobbyEf = 0, lobbyUd = 0, lobbyScoreSum = 0;

  scopedMatches.forEach((m) => {
    const stats = Array.isArray(m.stats) ? m.stats : [];
    stats.forEach((s) => {
      if (!s || !s.playerId) return;
      const gScore = scoreForMatchServer(s);
      lobbyGames += 1;
      lobbyKills += num(s.kills);
      lobbyDeaths += num(s.deaths);
      lobbyAssists += num(s.assists);
      lobbyDamage += num(s.damage);
      lobbyAdrSum += num(s.adr);
      lobbyHsSum += Math.min(100, num(s.hs));
      lobbyEf += num(s.ef);
      lobbyUd += num(s.ud);
      lobbyScoreSum += gScore;

      if (String(s.playerId) !== String(player.id)) return;
      games += 1;
      const won = m.winnerId && String(m.winnerId) === String(s.teamId);
      if (won) wins += 1;
      const gKills = num(s.kills);
      const gDeaths = num(s.deaths);
      const gAssists = num(s.assists);
      const gHs = Math.min(100, num(s.hs));
      const gDmg = num(s.damage);
      const gAdr = num(s.adr);
      const gEf = num(s.ef);
      const gUd = num(s.ud);
      const gMvp = mvpVal(s.mvp);

      kills += gKills;
      deaths += gDeaths;
      assists += gAssists;
      hsSum += gHs;
      damage += gDmg;
      adrSum += gAdr;
      ef += gEf;
      ud += gUd;
      mvp += gMvp;
      scoreSum += gScore;

      const mLabel = clean(m.mapName, 40) || 'Unknown';
      const mapCur = byMap.get(mLabel) || { mapName: mLabel, games: 0, wins: 0, kills: 0, deaths: 0, adrSum: 0, scoreSum: 0 };
      mapCur.games += 1;
      if (won) mapCur.wins += 1;
      mapCur.kills += gKills;
      mapCur.deaths += gDeaths;
      mapCur.adrSum += gAdr;
      mapCur.scoreSum += gScore;
      byMap.set(mLabel, mapCur);

      recentGames.push({
        date: String(m.date || '').slice(0, 10),
        mapName: mLabel,
        scoreline: `${num(m.score1)}:${num(m.score2)}`,
        won: Boolean(won),
        kills: gKills,
        deaths: gDeaths,
        assists: gAssists,
        hsPct: Math.round(gHs),
        adr: Math.round(gAdr * 10) / 10,
        ef: gEf,
        ud: gUd,
        mvp: gMvp,
        rating: gScore,
      });
    });
  });

  if (!games) {
    throw createError(tServer(normLocale, 'noGroupMatchesInFilter'), 400);
  }

  const kd = Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;
  const avgScore = Math.round((scoreSum / games) * 10) / 10;
  const adrAvg = Math.round((adrSum / games) * 10) / 10;
  const hsPct = Math.round(hsSum / games);
  const winRate = Math.round((wins / games) * 100);
  const efPerGame = Math.round((ef / games) * 10) / 10;
  const udPerGame = Math.round((ud / games) * 10) / 10;
  const assistsPerGame = Math.round((assists / games) * 10) / 10;

  const lobbyAverages = lobbyGames ? {
    avgScore: Math.round((lobbyScoreSum / lobbyGames) * 10) / 10,
    kd: Math.round((lobbyDeaths > 0 ? lobbyKills / lobbyDeaths : lobbyKills) * 100) / 100,
    adrAvg: Math.round((lobbyAdrSum / lobbyGames) * 10) / 10,
    hsPct: Math.round(lobbyHsSum / lobbyGames),
    efPerGame: Math.round((lobbyEf / lobbyGames) * 10) / 10,
    udPerGame: Math.round((lobbyUd / lobbyGames) * 10) / 10,
    assistsPerGame: Math.round((lobbyAssists / lobbyGames) * 10) / 10,
  } : null;

  const mapBreakdown = Array.from(byMap.values())
    .map((m) => ({
      mapName: m.mapName,
      games: m.games,
      winRate: Math.round((m.wins / m.games) * 100),
      kd: Math.round((m.deaths > 0 ? m.kills / m.deaths : m.kills) * 100) / 100,
      adrAvg: Math.round((m.adrSum / m.games) * 10) / 10,
      avgScore: Math.round((m.scoreSum / m.games) * 10) / 10,
    }))
    .sort((a, b) => b.avgScore - a.avgScore || b.games - a.games);

  const catObj = categoryId && categoryId !== '__none__'
    ? (data.categories || []).find((c) => String(c.id) === String(categoryId))
    : null;
  const mapObj = mapId ? (data.maps || []).find((m) => String(m.id) === String(mapId)) : null;
  const scopeParts = [
    categoryId === '__none__'
      ? tServer(normLocale, 'uncategorizedGames')
      : (catObj ? tServer(normLocale, 'categoryLabel', { name: catObj.name }) : tServer(normLocale, 'allCategories')),
    mapObj ? tServer(normLocale, 'mapLabel', { name: mapObj.name }) : tServer(normLocale, 'allMaps'),
  ];

  return {
    player: {
      id: String(player.id),
      name: clean(player.name, 60),
      teamName: clean(playerTeam?.name || '', 60) || tServer(normLocale, 'noBaseTeam'),
    },
    scopeLabel: scopeParts.join(' · '),
    statsSummary: {
      games,
      wins,
      winRate,
      avgScore,
      kd,
      hsPct,
      adrAvg,
      assists,
      assistsPerGame,
      damage,
      ef,
      efPerGame,
      ud,
      udPerGame,
      mvp,
    },
    lobbyAverages,
    mapBreakdown,
    recentGames: recentGames.slice(-5),
    trends: computeMultiMatchTrends(
      recentGames.map((g) => ({
        date: g.date,
        won: g.won,
        kills: g.kills,
        deaths: g.deaths,
        hsPct: g.hsPct,
        adr: g.adr,
        ef: g.ef,
        ud: g.ud,
      })),
      { sourceLabel: 'group', windowSize: 5, minPerWindow: 3, locale: normLocale },
    ),
    _allGamesForTrends: recentGames.map((g) => ({
      date: g.date,
      won: g.won,
      kills: g.kills,
      deaths: g.deaths,
      hsPct: g.hsPct,
      adr: g.adr,
      ef: g.ef,
      ud: g.ud,
    })),
  };
}

export function extractScopedMatchDemoExtras(scopedMatchDemoCoaching) {
  if (!scopedMatchDemoCoaching || typeof scopedMatchDemoCoaching !== 'object') return null;
  const fpc = scopedMatchDemoCoaching.focused_player_coaching || null;
  if (!fpc) return null;

  const mapNameRaw = scopedMatchDemoCoaching.map_name || '';
  const radarAcc = createRadarHotspotsAccumulator();
  collectPlayerRadarHotspotsIntoAcc(radarAcc, {
    pm: fpc,
    ovPlayer: fpc?.tactical_metrics?.radar_hotspots ? { tactical_metrics: fpc.tactical_metrics } : null,
    mapName: mapNameRaw,
  });
  const radarHotspots = finalizeRadarHotspotsSummary(radarAcc);

  const demoRoundValid = Boolean(
    scopedMatchDemoCoaching.round_derived_metrics_reliable === true &&
    (!scopedMatchDemoCoaching.quality_status || scopedMatchDemoCoaching.quality_status === 'valid')
  );

  let sideSplitsByMap = null;
  if (demoRoundValid && personalMapAdviceEngine?.normalizeMapInfo) {
    const mapInfo = personalMapAdviceEngine.normalizeMapInfo(mapNameRaw);
    if (mapInfo && mapInfo.key && mapInfo.key !== 'unknown' && (num(fpc.ct?.rounds) > 0 || num(fpc.t?.rounds) > 0)) {
      const teamsReport = Array.isArray(scopedMatchDemoCoaching.teams_tactical_report)
        ? scopedMatchDemoCoaching.teams_tactical_report
        : [];
      const myTeamReport = teamsReport.find((tr) => tr?.teamId && fpc?.teamId && String(tr.teamId) === String(fpc.teamId)) || null;
      const ctR = Math.max(0, Math.round(num(fpc.ct?.rounds)));
      const tR = Math.max(0, Math.round(num(fpc.t?.rounds)));
      sideSplitsByMap = {
        [mapInfo.key]: {
          demosCount: 1,
          ctRounds: ctR,
          ctWins: myTeamReport?.ctSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.ctSide.won))) : null,
          ctKills: Math.max(0, num(fpc.ct?.kills)),
          ctDeaths: Math.max(0, num(fpc.ct?.deaths)),
          ctDmg: Math.round(num(fpc.ct?.adr) * ctR),
          tRounds: tR,
          tWins: myTeamReport?.tSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.tSide.won))) : null,
          tKills: Math.max(0, num(fpc.t?.kills)),
          tDeaths: Math.max(0, num(fpc.t?.deaths)),
          tDmg: Math.round(num(fpc.t?.adr) * tR),
        },
      };
    }
  }

  const openKills = Math.max(0, num(fpc.openingDuels?.kills));
  const openDeaths = Math.max(0, num(fpc.openingDuels?.deaths));
  const openAtt = openKills + openDeaths;
  const deathsTotal = Math.max(0, num(fpc.trades?.deathsTotal));
  const deathsTraded = Math.max(0, num(fpc.trades?.deathsTraded));
  const untradedDeaths = Math.max(0, deathsTotal - deathsTraded);
  const clutchesFaced = Math.max(0, num(fpc.tacticalMetrics?.clutches?.faced ?? fpc.agg?.clutches_faced));
  const clutchesWon = Math.max(0, num(fpc.agg?.clutches_won));
  const totalRounds = Math.max(0, Math.round(num(fpc.agg?.rounds_played)));
  const flashes = Math.max(0, num(fpc.utilityAudit?.flashbang));
  const smokes = Math.max(0, num(fpc.utilityAudit?.smokegrenade));
  const he = Math.max(0, num(fpc.utilityAudit?.hegrenade));
  const molly = Math.max(0, num(fpc.utilityAudit?.molotov_inc));
  const totalUtil = flashes + smokes + he + molly;
  const pmDeathsForEarly = fpc.agg?.deaths != null ? Math.max(0, num(fpc.agg.deaths)) : deathsTotal;
  const earlyDeathsUnder20s = fpc.tacticalMetrics?.early_deaths_under_20s != null
    ? Math.min(pmDeathsForEarly, Math.max(0, num(fpc.tacticalMetrics.early_deaths_under_20s)))
    : (fpc.tacticalMetrics?.early_death_pct != null && pmDeathsForEarly > 0
      ? Math.min(pmDeathsForEarly, Math.max(0, Math.round((num(fpc.tacticalMetrics.early_death_pct) / 100) * pmDeathsForEarly)))
      : 0);

  const demoSummary = {
    source: scopedMatchDemoCoaching.source || 'personal-steam-drive',
    demosAnalyzedCount: 1,
    totalDemoRounds: totalRounds,
    ctSide: fpc.ct || null,
    tSide: fpc.t || null,
    openingKills: openKills,
    openingDeaths: openDeaths,
    openingWinPct: openAtt > 0 ? Math.round((openKills / openAtt) * 100) : null,
    untradedDeathPct: deathsTotal > 0 ? Math.round((untradedDeaths / deathsTotal) * 100) : 0,
    utilityDiscipline: {
      flashes,
      smokes,
      he,
      molotovs: molly,
      utilPer10Rounds: totalRounds > 0 ? Math.round((totalUtil / totalRounds) * 100) / 10 : 0,
    },
    topWeapons: Array.isArray(fpc.aimAndWeapons?.topKillWeapons) ? fpc.aimAndWeapons.topKillWeapons.slice(0, 5) : [],
    benchmarkDemoStats: demoRoundValid ? {
      validDemoMatches: 1,
      totalDemoMatches: 1,
      kastPct: fpc.agg?.kast_pct != null ? Math.round(num(fpc.agg.kast_pct) * 10) / 10 : null,
      openingKills: openKills,
      openingDeaths: openDeaths,
      openingAttempts: openAtt,
      openingWinPct: openAtt > 0 ? Math.round((openKills / openAtt) * 1000) / 10 : null,
      earlyDeathsUnder20s,
      earlyDeathDeathsTotal: pmDeathsForEarly,
      earlyDeathPct: pmDeathsForEarly > 0 ? Math.round((earlyDeathsUnder20s / pmDeathsForEarly) * 1000) / 10 : null,
      deathsTotal,
      deathsTraded,
      untradedDeaths,
      untradedDeathPct: deathsTotal > 0 ? Math.round((untradedDeaths / deathsTotal) * 1000) / 10 : null,
      clutchesWon,
      clutchesFaced,
      clutchWinPct: clutchesFaced > 0 ? Math.round((clutchesWon / clutchesFaced) * 1000) / 10 : null,
    } : { validDemoMatches: 0, totalDemoMatches: 1 },
  };

  return {
    radarHotspots,
    sideSplitsByMap,
    demoSummary,
  };
}

export function buildChatbotSiteContext(data, authPlayer, demoArchivesList = [], scope = {}, scopedMatchDemoCoaching = null, personalOpt = null) {
  const locale = normalizeServerLocale(personalOpt?.locale) || 'fa';
  const dataSource = ['group', 'personal', 'both'].includes(personalOpt?.dataSource) ? personalOpt.dataSource : 'group';
  const coachingMode = dataSource === 'personal' ? 'solo_pro' : dataSource === 'both' ? 'dual_compare' : 'lobby_5v5';
  const includeGroup = dataSource !== 'personal';
  const includePersonal = dataSource !== 'group';

  const teams = Array.isArray(data.teams) ? data.teams : [];
  const maps = Array.isArray(data.maps) ? data.maps : [];
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const players = Array.isArray(data.players) ? data.players : [];
  const allMatches = Array.isArray(data.matches) ? data.matches : [];
  const allRounds = Array.isArray(data.rounds) ? data.rounds : [];
  const allMedals = Array.isArray(data.medals) ? data.medals : [];
  const allDemoArchives = Array.isArray(demoArchivesList) ? demoArchivesList : [];
  const personalMatchesAll = Array.isArray(personalOpt?.personalMatches) ? personalOpt.personalMatches : [];
  const personalArchivesAll = Array.isArray(personalOpt?.personalArchives) ? personalOpt.personalArchives : [];

  const teamNameById = new Map(teams.map((t) => [String(t.id), clean(t.name, 60)]));
  const catNameById = new Map(categories.map((c) => [String(c.id), clean(c.name, 80)]));
  const playerById = new Map(players.map((p) => [String(p.id), p]));

  const resolveTeamName = (tid, fallback = '') =>
    teamNameById.get(String(tid || '')) || clean(fallback, 60) || (tid ? String(tid) : '—');
  const resolvePlayerName = (pid) =>
    clean(playerById.get(String(pid || ''))?.name || '', 60) || String(pid || tServer(locale, 'unknownPlayer'));

  const scopeMode = scope?.mode === 'category' ? 'category' : scope?.mode === 'match' ? 'match' : 'all';
  let activeScope = { mode: scopeMode, dataSource, coachingMode, locale };

  let matches = includeGroup ? allMatches : [];
  let rounds = includeGroup ? allRounds : [];
  let medals = includeGroup ? allMedals : [];
  let demoArchives = includeGroup ? allDemoArchives : [];
  let scopedPersonalMatches = includePersonal ? personalMatchesAll : [];
  let scopedPersonalArchives = includePersonal ? personalArchivesAll : [];

  if (scopeMode === 'category') {
    if (dataSource === 'personal') {
      const targetMode = clean(scope.categoryId || '', 32);
      const modeMatches = targetMode ? personalMatchesAll.filter((pm) => String(pm.mode) === targetMode) : personalMatchesAll;
      scopedPersonalMatches = modeMatches;
      const pmIds = new Set(modeMatches.map((pm) => String(pm.id)));
      scopedPersonalArchives = personalArchivesAll.filter((pa) => pmIds.has(String(pa.personalMatchId || '')));
      activeScope = {
        mode: 'category',
        dataSource,
        coachingMode,
        locale,
        categoryId: targetMode,
        categoryName: targetMode ? tServer(locale, 'personalModeLabel', { mode: targetMode }) : tServer(locale, 'allPersonalModes'),
        personalMatchesCount: scopedPersonalMatches.length,
      };
    } else {
      const targetCatId = String(scope.categoryId || '');
      const matchedCategory = categories.find((c) => String(c.id) === targetCatId);
      const catMatches = allMatches.filter((m) => String(m.categoryId || '') === targetCatId);
      if (catMatches.length > 0) {
        matches = catMatches;
        const matchIdSet = new Set(matches.map((m) => String(m.id)));
        rounds = allRounds.filter((r) => matchIdSet.has(String(r?.matchId || '')));
        medals = allMedals.filter((md) => matchIdSet.has(String(md.refMatchId || '')) || String(md.categoryId || '') === targetCatId);
        demoArchives = allDemoArchives.filter((da) => matchIdSet.has(String(da.siteMatchId || '')));
        activeScope = {
          mode: 'category',
          dataSource,
          locale,
          categoryId: targetCatId,
          categoryName: matchedCategory?.name || catNameById.get(targetCatId) || tServer(locale, 'selectedCategory'),
          matchesCount: matches.length,
        };
      } else {
        activeScope = {
          mode: 'category',
          dataSource,
          locale,
          categoryId: targetCatId,
          categoryName: matchedCategory?.name || tServer(locale, 'unknownCategory'),
          matchesCount: 0,
          notice: tServer(locale, 'noMatchesInCategoryNotice'),
        };
      }
    }
  } else if (scopeMode === 'match') {
    const targetMatchId = String(scope.matchId || '');
    const matchedPersonal = includePersonal
      ? (personalMatchesAll.find((pm) => String(pm.id) === targetMatchId) || (dataSource === 'personal' ? personalMatchesAll[personalMatchesAll.length - 1] : null))
      : null;

    if (matchedPersonal) {
      matches = [];
      rounds = [];
      medals = [];
      demoArchives = [];
      scopedPersonalMatches = [matchedPersonal];
      scopedPersonalArchives = personalArchivesAll.filter((pa) => String(pa.personalMatchId || '') === String(matchedPersonal.id));
      activeScope = {
        mode: 'match',
        dataSource,
        coachingMode,
        locale,
        isPersonalMatch: true,
        matchId: String(matchedPersonal.id),
        mapName: matchedPersonal.mapName,
        modeLabel: matchedPersonal.mode,
        scoreline: `${matchedPersonal.team1Score}:${matchedPersonal.team2Score}`,
        result: matchedPersonal.result,
        matchSummary: tServer(locale, 'personalMatchSummary', {
          mode: matchedPersonal.mode,
          map: matchedPersonal.mapName,
          score: `${matchedPersonal.team1Score}:${matchedPersonal.team2Score}`,
          result: matchedPersonal.result,
        }),
        hasDemoArchive: scopedPersonalArchives.length > 0,
      };
    } else if (includeGroup) {
      const matchedMatch = allMatches.find((m) => String(m.id) === targetMatchId) || allMatches[allMatches.length - 1];
      if (matchedMatch) {
        matches = [matchedMatch];
        rounds = allRounds.filter((r) => String(r?.matchId || '') === String(matchedMatch.id));
        medals = allMedals.filter((md) => String(md.refMatchId || '') === String(matchedMatch.id));
        demoArchives = allDemoArchives.filter((da) => String(da.siteMatchId || '') === String(matchedMatch.id));
        scopedPersonalMatches = [];
        scopedPersonalArchives = [];
        const mIdx = allMatches.findIndex((m) => String(m.id) === String(matchedMatch.id));
        activeScope = {
          mode: 'match',
          dataSource,
          locale,
          isPersonalMatch: false,
          matchId: String(matchedMatch.id),
          matchNo: mIdx >= 0 ? mIdx + 1 : 1,
          mapName: clean(matchedMatch.mapName, 40) || 'Unknown',
          scoreline: `${num(matchedMatch.score1)}:${num(matchedMatch.score2)}`,
          team1: resolveTeamName(matchedMatch.team1Id, matchedMatch.team1Name),
          team2: resolveTeamName(matchedMatch.team2Id, matchedMatch.team2Name),
          winner: matchedMatch.winnerId ? resolveTeamName(matchedMatch.winnerId) : tServer(locale, 'tieOrUnknown'),
          matchSummary: tServer(locale, 'groupMatchSummary', {
            no: mIdx >= 0 ? mIdx + 1 : 1,
            map: clean(matchedMatch.mapName, 40) || 'Unknown',
            score: `${num(matchedMatch.score1)}:${num(matchedMatch.score2)}`,
          }),
          hasDemoArchive: demoArchives.length > 0,
        };
      }
    }
  }

  const careerMap = new Map();
  players.forEach((p) => {
    careerMap.set(String(p.id), {
      playerId: String(p.id),
      name: clean(p.name, 60),
      defaultTeam: p.teamId ? resolveTeamName(p.teamId) : tServer(locale, 'noTeam'),
      games: 0,
      wins: 0,
      kills: 0,
      deaths: 0,
      assists: 0,
      damage: 0,
      adrSum: 0,
      hsSum: 0,
      ef: 0,
      ud: 0,
      mvp: 0,
      ratingSum: 0,
    });
  });

  const roundCountsByMatch = new Map();
  rounds.forEach((r) => {
    const mid = String(r?.matchId || '');
    const wid = String(r?.winnerId || '');
    if (!mid || !wid) return;
    const entry = roundCountsByMatch.get(mid) || {};
    entry[wid] = (entry[wid] || 0) + 1;
    roundCountsByMatch.set(mid, entry);
  });

  const myMapAgg = new Map();
  const myMatches = [];

  const compactMatchesAll = matches.map((m, idx) => {
    const stats = Array.isArray(m.stats) ? m.stats : [];
    const catName = m.categoryId ? catNameById.get(String(m.categoryId)) || String(m.categoryId) : tServer(locale, 'uncategorized');
    const t1Name = resolveTeamName(m.team1Id, m.team1Name);
    const t2Name = resolveTeamName(m.team2Id, m.team2Name);
    const wName = m.winnerId ? resolveTeamName(m.winnerId) : tServer(locale, 'tieOrUnknown');
    const dateISO = String(m.date || '').slice(0, 10);
    const dateFa = formatServerDateByLocale(m.date, locale);
    const rMap = roundCountsByMatch.get(String(m.id)) || {};

    const lineItems = stats
      .filter((s) => s && s.playerId)
      .map((s) => {
        const pid = String(s.playerId);
        const k = num(s.kills);
        const d = num(s.deaths);
        const a = num(s.assists);
        const hs = Math.round(Math.min(100, num(s.hs)));
        const dmg = num(s.damage);
        const adr = Math.round(num(s.adr) * 10) / 10;
        const ef = num(s.ef);
        const ud = num(s.ud);
        const mvp = mvpVal(s.mvp);
        const rating = scoreForMatchServer(s);
        const won = Boolean(m.winnerId && String(m.winnerId) === String(s.teamId));

        if (!careerMap.has(pid)) {
          careerMap.set(pid, {
            playerId: pid,
            name: resolvePlayerName(pid),
            defaultTeam: tServer(locale, 'unknownTeam'),
            games: 0,
            wins: 0,
            kills: 0,
            deaths: 0,
            assists: 0,
            damage: 0,
            adrSum: 0,
            hsSum: 0,
            ef: 0,
            ud: 0,
            mvp: 0,
            ratingSum: 0,
          });
        }
        const c = careerMap.get(pid);
        c.games += 1;
        if (won) c.wins += 1;
        c.kills += k;
        c.deaths += d;
        c.assists += a;
        c.damage += dmg;
        c.adrSum += adr;
        c.hsSum += hs;
        c.ef += ef;
        c.ud += ud;
        c.mvp += mvp;
        c.ratingSum += rating;

        if (pid === String(authPlayer.id)) {
          const mapLabel = clean(m.mapName, 40) || 'Unknown';
          const mc = myMapAgg.get(mapLabel) || { map: mapLabel, games: 0, wins: 0, k: 0, d: 0, a: 0, ratingSum: 0 };
          mc.games += 1;
          if (won) mc.wins += 1;
          mc.k += k;
          mc.d += d;
          mc.a += a;
          mc.ratingSum += rating;
          myMapAgg.set(mapLabel, mc);

          myMatches.push({
            matchNo: idx + 1,
            matchId: String(m.id),
            dateISO,
            dateFa,
            category: catName,
            map: mapLabel,
            scoreline: `${num(m.score1)}:${num(m.score2)}`,
            myTeam: resolveTeamName(s.teamId),
            won,
            k,
            d,
            a,
            hs,
            dmg,
            adr,
            ef,
            ud,
            mvp,
            rating,
          });
        }

        return {
          playerId: pid,
          player: resolvePlayerName(pid),
          team: resolveTeamName(s.teamId),
          k,
          d,
          a,
          hs,
          dmg,
          adr,
          ef,
          ud,
          mvp,
          rating,
        };
      });

    return {
      matchNo: idx + 1,
      matchId: String(m.id),
      dateISO,
      dateFa,
      category: catName,
      map: clean(m.mapName, 40) || '—',
      team1: t1Name,
      team2: t2Name,
      score1: num(m.score1),
      score2: num(m.score2),
      winner: wName,
      notes: clean(m.notes, 180) || '',
      roundsRecorded: Object.keys(rMap).length
        ? { [t1Name]: rMap[String(m.team1Id)] || 0, [t2Name]: rMap[String(m.team2Id)] || 0 }
        : null,
      stats: lineItems,
    };
  });

  const maxMatchesInPrompt = scopeMode === 'match' ? 1 : scopeMode === 'category' ? 15 : 20;
  let includedMatches = compactMatchesAll;
  if (compactMatchesAll.length > maxMatchesInPrompt) {
    const myIds = new Set(myMatches.slice(-8).map((x) => x.matchId));
    const recentSlice = compactMatchesAll.slice(-maxMatchesInPrompt);
    const recentIds = new Set(recentSlice.map((x) => x.matchId));
    const extraMyMatches = compactMatchesAll.filter((x) => myIds.has(x.matchId) && !recentIds.has(x.matchId));
    includedMatches = [...extraMyMatches, ...recentSlice];
  }

  const playersCareer = Array.from(careerMap.values()).map((c) => {
    const playerMedalCount = medals.filter((md) => String(md.playerId) === c.playerId).length;
    return {
      playerId: c.playerId,
      name: c.name,
      defaultTeam: c.defaultTeam,
      games: c.games,
      wins: c.wins,
      winRatePct: c.games ? Math.round((c.wins / c.games) * 100) : 0,
      kills: c.kills,
      deaths: c.deaths,
      kd: Math.round((c.deaths ? c.kills / c.deaths : c.kills) * 100) / 100,
      assists: c.assists,
      hsAvgPct: c.games ? Math.round(c.hsSum / c.games) : 0,
      damage: c.damage,
      adrAvg: c.games ? Math.round((c.adrSum / c.games) * 10) / 10 : 0,
      ef: c.ef,
      ud: c.ud,
      mvp: c.mvp,
      avgRating: c.games ? Math.round((c.ratingSum / c.games) * 10) / 10 : 0,
      recordedMedals: playerMedalCount,
    };
  });

  const medalTitles = {
    match_mvp: tServer(locale, 'medalMatchMvp'),
    match_headshot_ace: tServer(locale, 'medalMatchHsAce'),
    utility_impact: tServer(locale, 'medalUtilityImpact'),
    fartang_weekly_mvp: tServer(locale, 'medalFartangWeekly'),
    bahare_weekly_mvp: tServer(locale, 'medalBahareWeekly'),
    kd_specialist: tServer(locale, 'medalKdSpecialist'),
    assist_leader: tServer(locale, 'medalAssistLeader'),
  };

  const compactMedals = medals.slice(-40).map((md) => ({
    scope: md.scope,
    medal: medalTitles[md.medalKey] || md.medalKey,
    player: resolvePlayerName(md.playerId),
    ref: clean(md.refLabel, 60),
    date: formatServerDateByLocale(md.refDate, locale),
    value: clean(md.valueLabel, 40),
  }));

  const myCareer = playersCareer.find((p) => p.playerId === String(authPlayer.id)) || null;
  const lobby = data.lobbyState || {};
  const mapNameById = new Map(maps.map((m) => [String(m.id), clean(m.name, 40)]));

  // Team-level map win rates and recent form for team coaching & map veto advice
  const teamOverviewMap = new Map();
  teams.forEach((t) => {
    teamOverviewMap.set(String(t.id), {
      teamId: String(t.id),
      teamName: clean(t.name, 60),
      games: 0,
      wins: 0,
      byMap: new Map(),
      recentResults: [],
    });
  });
  matches.forEach((m) => {
    const mapLabel = clean(m.mapName, 40) || 'Unknown';
    [
      { tid: String(m.team1Id || ''), sFor: num(m.score1), sAg: num(m.score2) },
      { tid: String(m.team2Id || ''), sFor: num(m.score2), sAg: num(m.score1) },
    ].forEach(({ tid, sFor, sAg }) => {
      if (!tid || !teamOverviewMap.has(tid)) return;
      const tb = teamOverviewMap.get(tid);
      const won = Boolean(m.winnerId && String(m.winnerId) === tid);
      tb.games += 1;
      if (won) tb.wins += 1;
      const mc = tb.byMap.get(mapLabel) || { map: mapLabel, games: 0, wins: 0 };
      mc.games += 1;
      if (won) mc.wins += 1;
      tb.byMap.set(mapLabel, mc);
      tb.recentResults.push(`${mapLabel} (${sFor}:${sAg} ${won ? 'W' : 'L'})`);
    });
  });
  const teamsOverview = Array.from(teamOverviewMap.values()).map((tb) => ({
    teamId: tb.teamId,
    teamName: tb.teamName,
    games: tb.games,
    wins: tb.wins,
    winRatePct: tb.games ? Math.round((tb.wins / tb.games) * 100) : 0,
    mapPerformance: Array.from(tb.byMap.values()).map((mc) => ({
      map: mc.map,
      games: mc.games,
      wins: mc.wins,
      winRatePct: mc.games ? Math.round((mc.wins / mc.games) * 100) : 0,
    })),
    recent5: tb.recentResults.slice(-5),
  }));

  const personalProfile = includePersonal
    ? computePersonalTacticalProfile(authPlayer, scopedPersonalMatches, '', locale)
    : null;
  const maxPersonalInPrompt = scopeMode === 'match' ? 1 : 20;
  const includedPersonalMatches = scopedPersonalMatches.slice(-maxPersonalInPrompt).map((pm) => ({
    personalMatchId: pm.id,
    dateISO: String(pm.date || '').slice(0, 10),
    dateFa: formatServerDateByLocale(pm.date, locale),
    map: pm.mapName,
    mode: pm.mode,
    scoreline: `${pm.team1Score}:${pm.team2Score}`,
    result: pm.result,
    source: pm.source,
    stats: pm.stats,
    rating: pm.score10,
    notes: pm.notes || '',
    demoFolder: pm.demoArchive?.folderName || '',
  }));

  const combinedDemoArchives = [
    ...demoArchives.map((da) => ({
      source: 'group',
      folderName: da.folderName,
      siteMatchId: da.siteMatchId || '',
      mapName: da.mapName || '',
      scoreSummary: da.scoreSummary || '',
      contractFormat: da.contractFormat || (da.hasOverview ? 'cs2-ai-v1' : 'legacy-dossier'),
      hasOverview: Boolean(da.matchFileId),
      hasDeep: Boolean(da.rawFileId),
    })),
    ...scopedPersonalArchives.map((pa) => ({
      source: 'personal',
      folderName: pa.folderName,
      siteMatchId: pa.personalMatchId,
      mapName: pa.mapName,
      scoreSummary: pa.scoreSummary,
      contractFormat: pa.contractFormat || 'cs2-ai-v1',
      hasOverview: Boolean(pa.matchFileId),
      hasDeep: Boolean(pa.rawFileId),
    })),
  ];

  const cleanRadarFocus = sanitizeRadarFocusInput(personalOpt?.radarFocus);
  if (cleanRadarFocus) {
    activeScope = {
      ...activeScope,
      radarFocus: cleanRadarFocus,
    };
  }

  const scopedMatchExtras = includePersonal && scopedMatchDemoCoaching
    ? extractScopedMatchDemoExtras(scopedMatchDemoCoaching)
    : null;
  const personalDemoSummaryInput = personalOpt?.personalDemoSummary || null;
  const effectiveDemoSummaryForBench = personalDemoSummaryInput || scopedMatchExtras?.demoSummary || null;
  const effectiveSideSplitsByMap = personalDemoSummaryInput?.sideSplitsByMap || scopedMatchExtras?.sideSplitsByMap || null;
  const effectiveRadarHotspots = personalDemoSummaryInput?.radarHotspots || scopedMatchExtras?.radarHotspots || null;
  const effectiveDemoSnapshotSrc = personalDemoSummaryInput || scopedMatchExtras?.demoSummary || null;
  const demoSummarySnapshot = effectiveDemoSnapshotSrc ? {
    demosAnalyzedCount: effectiveDemoSnapshotSrc.demosAnalyzedCount || 1,
    ctSide: effectiveDemoSnapshotSrc.ctSide || null,
    tSide: effectiveDemoSnapshotSrc.tSide || null,
    openingWinPct: effectiveDemoSnapshotSrc.openingWinPct ?? null,
    untradedDeathPct: effectiveDemoSnapshotSrc.untradedDeathPct ?? null,
    earlyDeathPct: effectiveDemoSnapshotSrc.benchmarkDemoStats?.earlyDeathPct ?? null,
    utilPer10Rounds: effectiveDemoSnapshotSrc.utilityDiscipline?.utilPer10Rounds ?? null,
    topWeapons: Array.isArray(effectiveDemoSnapshotSrc.topWeapons) ? effectiveDemoSnapshotSrc.topWeapons.slice(0, 4) : [],
  } : null;

  return {
    locale,
    dataSource,
    coachingMode,
    activeScope,
    ...(includeGroup ? {
      siteStatsTotals: {
        totalPlayers: players.length,
        totalMatches: matches.length,
        matchesIncludedInList: includedMatches.length,
        totalCategories: categories.length,
        activeMaps: maps.filter((m) => m.active !== false).map((m) => clean(m.name, 40)),
        teams: teams.map((t) => clean(t.name, 60)),
        categories: categories.map((c) => ({
          id: String(c.id),
          name: clean(c.name, 80),
          description: clean(c.description, 160),
          matchCount: allMatches.filter((m) => String(m.categoryId || '') === String(c.id)).length,
        })),
      },
      teamsOverview,
      currentPlayerGroup: {
        playerId: String(authPlayer.id),
        name: clean(authPlayer.name, 60),
        username: authPlayer.username || '',
        career: myCareer,
        trends: computeMultiMatchTrends(
          myMatches.map((x) => ({
            date: x.dateISO,
            won: x.won,
            kills: x.k,
            deaths: x.d,
            hsPct: x.hs,
            adr: x.adr,
            ef: x.ef,
            ud: x.ud,
          })),
          { sourceLabel: 'group', windowSize: 5, minPerWindow: 3, locale },
        ),
        mapBreakdown: Array.from(myMapAgg.values()).map((x) => ({
          map: x.map,
          games: x.games,
          wins: x.wins,
          kd: Math.round((x.d ? x.k / x.d : x.k) * 100) / 100,
          assists: x.a,
          avgRating: x.games ? Math.round((x.ratingSum / x.games) * 10) / 10 : 0,
        })),
        matches: myMatches.slice(-20),
      },
      playersCareer,
      matches: includedMatches,
      medals: compactMedals,
      lobbyState: {
        draftMode: lobby.mode || '',
        draftStep: lobby.step || '',
        draftResultMaps: Array.isArray(lobby.result)
          ? lobby.result.map((id) => mapNameById.get(String(id)) || id)
          : [],
        teamAssignment: lobby.teamAssignment
          ? {
              teamA: (lobby.teamAssignment.teamA || []).map(resolvePlayerName),
              teamB: (lobby.teamAssignment.teamB || []).map(resolvePlayerName),
              balancePct: lobby.teamAssignment.balancePct || 0,
              weekLabel: lobby.teamAssignment.weekLabel || '',
            }
          : null,
        ...(scopeMode !== 'match'
          ? {
              lobbyAnalysis: computeLobbyTacticalAnalysis(data, {
                matches: scopeMode === 'category' && matches.length > 0 ? matches : allMatches,
                lobbyState: lobby,
                locale,
              }),
            }
          : {}),
      },
    } : {}),
    ...(includePersonal ? {
      personalSteamWorkspace: {
        connectedIndexProvided: personalMatchesAll.length > 0,
        hasPersonalDriveToken: Boolean(personalOpt?.hasPersonalDriveToken),
        totalPersonalMatches: scopedPersonalMatches.length,
        statsSummary: personalProfile?.statsSummary || null,
        trends: personalProfile?.trends || null,
        modeBreakdown: personalProfile?.modeBreakdown || [],
        mapBreakdown: personalProfile?.mapBreakdown || [],
        matches: includedPersonalMatches,
        ...(personalProfile ? {
          rankBenchmark: computeRankBenchmarkComparison({
            calibration: personalOpt?.playerCalibration || null,
            personalMatches: scopedPersonalMatches,
            statsSummary: personalProfile.statsSummary,
            demoSummary: effectiveDemoSummaryForBench,
            locale,
          }),
          mapPickBanAdvice: personalMapAdviceEngine.computePersonalMapPickBanAdvice({
            matches: personalMatchesAll,
            mode: (scopeMode === 'category' && scope.categoryId) ? clean(scope.categoryId, 32) : 'all',
            calibration: personalOpt?.playerCalibration || null,
            precomputedSideSplitsByMap: effectiveSideSplitsByMap,
            playerIdentity: { name: authPlayer?.name || '', steamId: authPlayer?.steamId || authPlayer?.steamId64 || '' },
            locale,
          }),
        } : {}),
        ...(effectiveRadarHotspots ? { radarHotspots: effectiveRadarHotspots } : {}),
        ...(demoSummarySnapshot ? { demoSummarySnapshot } : {}),
      },
    } : {}),
    demoArchives: combinedDemoArchives,
    ...(dataSource === 'both' ? {
      dualSourceComparison: compareGroupVsPersonalProfiles(
        myCareer ? {
          statsSummary: {
            games: myCareer.games,
            wins: myCareer.wins,
            deaths: myCareer.deaths,
            winRatePct: myCareer.winRatePct,
            kd: myCareer.deaths > 0 ? myCareer.kd : null,
            adrAvg: myCareer.adrAvg,
            hsPct: myCareer.hsAvgPct,
            avgScore: myCareer.avgRating,
            assists: myCareer.assists,
            ef: myCareer.ef,
            ud: myCareer.ud,
          },
          mapBreakdown: Array.from(myMapAgg.values()).map((x) => ({
            mapName: x.map,
            games: x.games,
            wins: x.wins,
            kd: x.d > 0 ? Math.round((x.k / x.d) * 100) / 100 : null,
            avgScore: x.games ? Math.round((x.ratingSum / x.games) * 10) / 10 : null,
          })),
          trends: computeMultiMatchTrends(
            myMatches.map((x) => ({
              date: x.dateISO,
              won: x.won,
              kills: x.k,
              deaths: x.d,
              hsPct: x.hs,
              adr: x.adr,
              ef: x.ef,
              ud: x.ud,
            })),
            { sourceLabel: 'group', windowSize: 5, minPerWindow: 3, locale },
          ),
        } : null,
        personalProfile ? {
          statsSummary: personalProfile.statsSummary,
          mapBreakdown: personalProfile.mapBreakdown,
          trends: personalProfile.trends,
        } : null,
        locale,
      ),
    } : {}),
    ...(scopedMatchDemoCoaching ? { scopedMatchDemoCoaching } : {}),
    ...(personalOpt?.playerCalibration ? { playerCalibration: personalOpt.playerCalibration } : {}),
  };
}
