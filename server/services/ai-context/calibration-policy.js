/* AI Context — Player Calibration, radarFocus, Adaptive Chat Policy & Proactive Openers */
import { normalizeServerLocale, getServerLocaleMeta, tServer } from '../../locales/registry.js';
import { clean, num } from '../sheets-store.js';
import {
  ALLOWED_CALIB_RANK_SYSTEMS,
  ALLOWED_CALIB_RANK_TIERS,
  ALLOWED_CALIB_ROLES,
  ALLOWED_CALIB_MAPS,
  CALIB_RANK_TIER_LABELS,
} from '../rank-engine.js';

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
  const s = clean(raw || 'balanced', 16).toLowerCase();
  if (s === 'concise' || s === 'simple' || s === 'short') return 'concise';
  if (s === 'deep' || s === 'detailed' || s === 'pro') return 'deep';
  if (s === 'coach') return 'coach';
  return 'balanced';
}

export function buildResponseStyleInstruction(responseStyle, locale = 'fa') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const langMeta = getServerLocaleMeta(norm);
  const style = normalizeResponseStyle(responseStyle);
  if (norm === 'fa') {
    if (style === 'concise') {
      return [
        'DEPTH & TERMINOLOGY MODE = CONCISE (خلاصه):',
        '- Explain clearly and directly in natural Persian, keeping widely used CS2 terms in English (`Mid`, `Trade`, `Refrag`, `Flash`, `Eco`, `5v4`, `ADR`, `KAST`). Never include internal pipeline/verdict codes in main prose.',
        '- Prioritize brevity: deliver only the top 1–3 highest-impact takeaways with exact numbers. No padding, no extra paragraphs.',
      ].join('\n');
    }
    if (style === 'deep') {
      return [
        'DEPTH & TERMINOLOGY MODE = DEEP (عمیق و تحلیلی در سطح سرمربی Tier-1):',
        '- Write an authentic, pro-staff tactical analysis in fluent Persian while naturally keeping standard CS2 terms in English (`Mid`, `Palace`, `Opening Duel`, `Trade Window`, `Refrag`, `Anti-Eco`, `Post-Plant`, `CT/T`, `Half-Buy`, `Full-Buy`, `ADR`, `KAST`, `HS%`).',
        '- Depth means **sharper tactical insight, causal chains, round context, and counterplay** — NOT printing raw schema codes, verdict IDs, `scope=team`, `confidence: high`, `swing_score=...`, or `tick=...` inside your main prose! Place optional technical references ONLY inside `[TECH_DETAILS]...[/TECH_DETAILS]` at the very end.',
        '- Go markedly deeper than balanced/concise: diagnose why each leak happened in-round (flash-assist vs isolated duel, actual equipment gap, trade spacing, phase timing), connect interdependent metrics, and give concrete execution protocols with measurable targets.',
        '- Never repeat the same point across sections and never pad with generic fluff — every extra sentence must carry verified insight, causal tactical reasoning, or an actionable rule.',
      ].join('\n');
    }
    return [
      'DEPTH & TERMINOLOGY MODE = BALANCED / COACH (متعادل / تخصصی):',
      '- Write in crisp, natural CS2 coaching Persian, keeping standard CS2 terms in English (`Mid`, `Trade`, `Refrag`, `Opening Duel`, `Anti-Eco`, `Post-Plant`, `CT/T`, `ADR`, `KAST`). Keep internal engine codes out of the main prose (optional `[TECH_DETAILS]...[/TECH_DETAILS]` at the very end).',
      '- Provide clear, actionable insight with balanced length — neither overly brief nor exhaustive.',
    ].join('\n');
  }

  if (style === 'concise') {
    return [
      `DEPTH & TERMINOLOGY MODE = CONCISE (${langMeta.languageName}):`,
      `- Use clear, natural ${langMeta.languageName} CS2 coaching language. Keep internal pipeline/schema codes out of the main prose.`,
      '- Prioritize brevity: deliver only the top 1–3 highest-impact takeaways with exact numbers. Zero padding.',
    ].join('\n');
  }
  if (style === 'deep') {
    return [
      `DEPTH & TERMINOLOGY MODE = DEEP (Tier-1 Pro-Staff Tactical Analysis in ${langMeta.languageName}):`,
      `- Write a sharp, authoritative CS2 head-coach analysis in natural ${langMeta.languageName}. Depth means **richer tactical reasoning, causal mechanisms, round psychology, and counterplay** — NOT dumping raw pipeline codes, verdict IDs, \`scope=team\`, \`confidence: high\`, \`swing_score\`, or \`tick=\` into the main prose.`,
      '- If optional technical references add value, put ONLY that compact block inside `[TECH_DETAILS]...[/TECH_DETAILS]` at the very end.',
      '- Go substantially deeper than balanced/concise: explain why each leak happened in-round (flash-assisted duel vs truly isolated death, real equipment parity, trade spacing, side/phase timing), connect interdependent metrics, and deliver concrete execution rules with measurable targets.',
      '- Zero fluff and zero repetition across sections — every extra sentence must add verified evidence, causal tactical insight, or an actionable rule.',
    ].join('\n');
  }
  return [
    `DEPTH & TERMINOLOGY MODE = BALANCED / COACH (${langMeta.languageName}):`,
    `- Use crisp, natural CS2 coaching ${langMeta.languageName} with exact numbers and sample sizes when present. Keep internal schema/verdict codes out of the main prose (optional \`[TECH_DETAILS]...[/TECH_DETAILS]\` at the very end).`,
    '- Deliver clear, actionable insight at balanced depth — concise enough to scan, thorough enough to execute.',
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
        : '  • مقایسه (مثلاً «CT بهترم یا T؟» یا «کلاب ۵v۵ یا استیم شخصی؟»): جدول/مقایسهٔ کوتاه و شفاف + ۱ جمله جمع‌بندی.',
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

