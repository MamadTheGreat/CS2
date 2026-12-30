/* Demo Insights — Tactical Summaries, Radar Hotspots, Match Recaps & Instant Coach Reports */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import {
  normalizeServerLocale,
  tServer,
  formatServerDateByLocale,
} from '../../locales/registry.js';
import {
  clean,
  num,
  numOrNull,
  scoreForMatchServer,
  getServiceAccessToken,
  downloadDriveJsonFile,
  isValidDriveFileId,
  downloadPersonalDriveJsonFile,
} from '../sheets-store.js';
import {
  verifyAiPairConsistency,
  getDemoArchivesList,
} from '../demo-pipeline.js';
import {
  matchDossierPlayer,
  normalizeHitgroupBreakdownV4,
  normalizeAimMechanicsV4,
  aggregateHitgroupBreakdownV4,
  aggregateAimMechanicsMultiMatch,
  normalizeMatchRatingV5,
  aggregateMatchRatingMultiMatch,
} from './normalizers.js';
import { computeDossierCoachingInsights } from './coaching.js';
import {
  VERDICT_ENGINE_VERSION,
  MISTAKE_DEFINITIONS,
  V7_INDIVIDUAL_VERDICT_CODES,
  V7_UTILITY_VERDICT_CODES,
  V7_TEAM_VERDICT_CODES,
  evaluateMatchVerdicts,
  evaluatePlayerVerdicts,
  summarizeMistakes,
  aggregateMistakeSummaries,
} from './mistakes.js';

const V7_RECAP_MISTAKE_CODE_SET = new Set([
  ...(Array.isArray(V7_INDIVIDUAL_VERDICT_CODES) ? V7_INDIVIDUAL_VERDICT_CODES : []),
  ...(Array.isArray(V7_UTILITY_VERDICT_CODES) ? V7_UTILITY_VERDICT_CODES : []),
  ...(Array.isArray(V7_TEAM_VERDICT_CODES) ? V7_TEAM_VERDICT_CODES : []),
]);

function isKnownRecapMistakeCode(code) {
  return Boolean(code && (MISTAKE_DEFINITIONS[code] || V7_RECAP_MISTAKE_CODE_SET.has(code)));
}

function buildRecapRoundKeyMoments(verdictsRes, loc = 'fa') {
  if (!verdictsRes || typeof verdictsRes !== 'object') return null;
  const isEn = loc === 'en';
  const allVerdicts = Array.isArray(verdictsRes.verdicts) ? verdictsRes.verdicts : [];
  const goodPlaysPool = Array.isArray(verdictsRes.good_plays)
    ? verdictsRes.good_plays
    : allVerdicts.filter((v) => v && v.polarity === 'good_play');
  const formatItem = (v) => ({
    id: v.id || null,
    code: clean(v.code || '', 48),
    polarity: v.polarity === 'good_play' ? 'good_play' : 'mistake',
    scope: v.scope === 'team' ? 'team' : 'player',
    confidence: 'high',
    roundNumber: v.round_number != null && Number.isFinite(Number(v.round_number)) ? Math.round(Number(v.round_number)) : null,
    roundElapsedSec: numOrNull(v.round_elapsed_sec),
    callout: clean(v.area_callout || '', 60) || null,
    summary: clean((isEn ? v.summary_en : v.summary_fa) || v.summary_en || v.summary_fa || v.code, 220),
  });
  const rankSort = (a, b) => (num(b.impact_score) - num(a.impact_score)) || (num(a.round_number) - num(b.round_number));
  const highMistakes = allVerdicts
    .filter((v) => v && v.polarity === 'mistake' && v.confidence === 'high' && isKnownRecapMistakeCode(v.code))
    .slice()
    .sort(rankSort)
    .slice(0, 3)
    .map(formatItem);
  const highGoodPlays = goodPlaysPool
    .filter((v) => v && v.confidence === 'high' && clean(v.code || '', 48))
    .slice()
    .sort(rankSort)
    .slice(0, 2)
    .map(formatItem);
  if (!highMistakes.length && !highGoodPlays.length && verdictsRes.is_legacy_demo !== true) {
    return null;
  }
  return {
    verdictEngineVersion: verdictsRes.verdict_engine_version || null,
    isLegacyDemo: typeof verdictsRes.is_legacy_demo === 'boolean' ? verdictsRes.is_legacy_demo : null,
    recommendReupload: typeof verdictsRes.recommend_reupload === 'boolean' ? verdictsRes.recommend_reupload : null,
    mistakes: highMistakes,
    goodPlays: highGoodPlays,
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const personalMapAdviceEngine = (() => {
  const code = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'public', 'personal-map-advice.js'), 'utf8');
  const box = { module: { exports: {} }, exports: {}, console, Intl };
  vm.runInNewContext(code, box, { filename: 'public/personal-map-advice.js' });
  return box.module.exports;
})();

const _insightsHandlers = {
  sanitizePlayerCalibrationContext: null,
  computeRankBenchmarkComparison: null,
};

export function configureDemoInsightsHandlers({
  sanitizePlayerCalibrationContext,
  computeRankBenchmarkComparison,
} = {}) {
  if (typeof sanitizePlayerCalibrationContext === 'function') {
    _insightsHandlers.sanitizePlayerCalibrationContext = sanitizePlayerCalibrationContext;
  }
  if (typeof computeRankBenchmarkComparison === 'function') {
    _insightsHandlers.computeRankBenchmarkComparison = computeRankBenchmarkComparison;
  }
}

export async function extractDemoTacticalSummaryForPlayer(data, playerId, scopedMatches, locale = 'fa') {
  try {
    const archives = await getDemoArchivesList(data);
    if (!archives.length || !scopedMatches.length) return null;
    const token = await getServiceAccessToken();
    const scopedById = new Map(scopedMatches.map((m) => [String(m.id), m]));
    const matchingArchives = archives
      .filter((a) => a.siteMatchId && scopedById.has(String(a.siteMatchId)) && a.matchFileId)
      .slice(-6);

    if (!matchingArchives.length) return null;

    const ctAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
    const tAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
    const extras = {
      openingKills: 0, openingDeaths: 0, tradeKills: 0, deathsTotal: 0, deathsTraded: 0,
      flashAssists: 0, clutchesWon: 0, kastSum: 0, kastCount: 0,
      k2: 0, k3: 0, k4: 0, k5: 0,
      flashesThrown: 0, smokesThrown: 0, heThrown: 0, molotovsThrown: 0, zeroUtilRounds: 0, totalRounds: 0,
      enemyBlinds: 0, effectiveEnemyBlinds: 0, teamBlinds: 0, selfBlinds: 0, heDamage: 0, molotovDamage: 0,
      pistolRounds: 0, pistolKills: 0, pistolDeaths: 0, otRounds: 0, otKills: 0, otDeaths: 0,
    };
    const hitgroupAgg = { head: 0, chest: 0, stomach: 0, limb: 0, count: 0 };
    const hitgroupEntries = [];
    const aimMechanicsEntries = [];
    const matchRatingEntries = [];
    const weaponKills = {};
    const killedByWeapons = {};
    const perDemoHighlights = [];
    const demoTrendRecords = [];
    const precomputedMetricsByDemo = [];
    const qualityAlerts = [];
    let demosCount = 0;

    for (const arch of matchingArchives) {
      const primaryDoc = await downloadDriveJsonFile(token, arch.matchFileId).catch(() => null);
      if (!primaryDoc) continue;

      const isOv = primaryDoc.contract === 'cs2-ai-overview';
      const [secondaryDoc, reportDoc] = await Promise.all([
        isOv && arch.rawFileId ? downloadDriveJsonFile(token, arch.rawFileId).catch(() => null) : Promise.resolve(null),
        arch.reportFileId ? downloadDriveJsonFile(token, arch.reportFileId).catch(() => null) : Promise.resolve(null),
      ]);

      if (isOv && secondaryDoc) {
        const pairCheck = verifyAiPairConsistency(primaryDoc, secondaryDoc);
        if (!pairCheck.ok) {
          qualityAlerts.push(`${arch.folderName}: ${pairCheck.error}`);
          continue;
        }
      }

      const playerQuery =
        matchDossierPlayer(primaryDoc, playerId, data.players, reportDoc)?.player_id ||
        matchDossierPlayer(primaryDoc, data.players?.find((x) => String(x.id) === String(playerId))?.name, data.players, reportDoc)?.player_id;
      if (!playerQuery) continue;

      const insights = computeDossierCoachingInsights(primaryDoc, data.players || [], data.matches || [], playerQuery, secondaryDoc, reportDoc, locale);
      const pm = insights?.focused_player_coaching;
      if (!pm) continue;

      const storedMetricEntry = (insights.precomputed_coaching_metrics?.player_metrics || [])
        .find((entry) => String(entry.player_id) === String(playerQuery));
      if (storedMetricEntry) {
        precomputedMetricsByDemo.push({
          mapName: arch.mapName || insights.map_name,
          scoreSummary: arch.scoreSummary,
          roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
          metrics: storedMetricEntry.metrics,
        });
      }

      demosCount += 1;
      if (insights.quality_status && insights.quality_status !== 'valid') {
        qualityAlerts.push(`${arch.folderName}: quality=${insights.quality_status}`);
      }
      extras.totalRounds += num(pm.agg.rounds_played);
      if (pm.agg.clutches_won != null) extras.clutchesWon += num(pm.agg.clutches_won);
      if (pm.agg.kast_pct != null) {
        extras.kastSum += num(pm.agg.kast_pct);
        extras.kastCount += 1;
      }

      ctAgg.rounds += pm.ct.rounds; ctAgg.kills += pm.ct.kills; ctAgg.deaths += pm.ct.deaths;
      ctAgg.assists += pm.ct.assists; ctAgg.dmg += pm.ct.dmg != null ? Math.round(num(pm.ct.dmg)) : Math.round(num(pm.ct.adr) * num(pm.ct.rounds));
      ctAgg.openKills += pm.ct.openingKills; ctAgg.openDeaths += pm.ct.openingDeaths;

      tAgg.rounds += pm.t.rounds; tAgg.kills += pm.t.kills; tAgg.deaths += pm.t.deaths;
      tAgg.assists += pm.t.assists; tAgg.dmg += pm.t.dmg != null ? Math.round(num(pm.t.dmg)) : Math.round(num(pm.t.adr) * num(pm.t.rounds));
      tAgg.openKills += pm.t.openingKills; tAgg.openDeaths += pm.t.openingDeaths;

      if (pm.openingDuels?.kills != null) extras.openingKills += num(pm.openingDuels.kills);
      if (pm.openingDuels?.deaths != null) extras.openingDeaths += num(pm.openingDuels.deaths);
      extras.tradeKills += pm.trades.tradeKills;
      extras.deathsTotal += pm.trades.deathsTotal;
      extras.deathsTraded += pm.trades.deathsTraded;
      if (pm.flashAudit.flashAssists != null) extras.flashAssists += pm.flashAudit.flashAssists;

      extras.k2 += pm.phases.multikills.k2; extras.k3 += pm.phases.multikills.k3;
      extras.k4 += pm.phases.multikills.k4; extras.k5 += pm.phases.multikills.k5;

      extras.flashesThrown += pm.utilityAudit.flashbang; extras.smokesThrown += pm.utilityAudit.smokegrenade;
      extras.heThrown += pm.utilityAudit.hegrenade; extras.molotovsThrown += pm.utilityAudit.molotov_inc;
      extras.zeroUtilRounds += pm.utilityAudit.zeroUtilRounds;
      extras.heDamage += pm.utilityAudit.heDamage; extras.molotovDamage += pm.utilityAudit.molotovDamage;

      extras.enemyBlinds += pm.flashAudit.enemyBlinds;
      extras.effectiveEnemyBlinds += pm.flashAudit.effectiveEnemyBlinds;
      extras.teamBlinds += pm.flashAudit.teamBlinds;
      extras.selfBlinds += pm.flashAudit.selfBlinds;

      extras.pistolRounds += pm.phases.pistol.rounds; extras.pistolKills += pm.phases.pistol.kills; extras.pistolDeaths += pm.phases.pistol.deaths;
      if (pm.phases.overtime) {
        extras.otRounds += pm.phases.overtime.rounds;
        extras.otKills += pm.phases.overtime.kills;
        extras.otDeaths += pm.phases.overtime.deaths;
      }

      if (pm.aimAndWeapons.hitgroupDamagePct) {
        hitgroupAgg.head += pm.aimAndWeapons.hitgroupDamagePct.head;
        hitgroupAgg.chest += pm.aimAndWeapons.hitgroupDamagePct.chest;
        hitgroupAgg.stomach += pm.aimAndWeapons.hitgroupDamagePct.stomach;
        hitgroupAgg.limb += pm.aimAndWeapons.hitgroupDamagePct.limb;
        hitgroupAgg.count += 1;
      }
      const pmHitgroupV4 = pm.aimAndWeapons?.hitgroupBreakdown || pm.tacticalMetrics?.hitgroup_breakdown || null;
      const pmAimV4 = pm.aimAndWeapons?.aimMechanics || pm.tacticalMetrics?.aim_mechanics || null;
      const matchedOvPlayerDemo = (Array.isArray(primaryDoc?.players) ? primaryDoc.players : [])
        .find((p) => String(p.player_id) === String(pm.player_id || playerQuery)) || null;
      const normMatchRatingDemo = normalizeMatchRatingV5(matchedOvPlayerDemo?.match_rating || pm.matchRating || pm.match_rating || null);
      if (pmHitgroupV4) hitgroupEntries.push(pmHitgroupV4);
      if (pmAimV4) aimMechanicsEntries.push(pmAimV4);
      matchRatingEntries.push({
        match_rating: normMatchRatingDemo,
        rounds_played: num(pm.agg?.rounds_played),
        ct_rounds: num(pm.ct?.rounds),
        t_rounds: num(pm.t?.rounds),
      });

      (pm.aimAndWeapons.topKillWeapons || []).forEach((w) => { weaponKills[w.weapon] = (weaponKills[w.weapon] || 0) + w.kills; });
      (pm.aimAndWeapons.killedByWeapons || []).forEach((w) => { killedByWeapons[w.weapon] = (killedByWeapons[w.weapon] || 0) + w.count; });

      const myTeamReport = (insights.teams_tactical_report || []).find((tr) => tr.teamId === pm.teamId) || null;
      const matchDateRef = scopedById.get(String(arch.siteMatchId))?.date || arch.createdAt || '';
      demoTrendRecords.push({
        matchId: String(arch.siteMatchId || ''),
        mapName: arch.mapName || insights.map_name || '',
        date: matchDateRef,
        roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
        openingKills: pm.openingDuels?.kills ?? null,
        openingDeaths: pm.openingDuels?.deaths ?? null,
        untradedDeaths: pm.trades?.untradedDeaths ?? null,
        deathsTotal: pm.trades?.deathsTotal ?? null,
        utilityStatus: pm.utilityAudit?.utilityStatus || 'unavailable',
        utilDamage: pm.agg?.utility_damage ?? null,
        rounds: num(pm.agg?.rounds_played),
        enemyBlinds: pm.flashAudit?.enemyBlinds ?? null,
        teamBlinds: pm.flashAudit?.teamBlinds ?? null,
        selfBlinds: pm.flashAudit?.selfBlinds ?? null,
        aimRating: pmAimV4?.aim_rating ?? null,
        ttdMs: pmAimV4?.time_to_damage_ms ?? null,
        crosshairDeg: pmAimV4?.crosshair_placement_deg ?? null,
        counterStrafePct: pmAimV4?.counter_strafe_pct ?? null,
        matchRating: normMatchRatingDemo?.overall ?? null,
        ctRating: normMatchRatingDemo?.ct_rating ?? null,
        tRating: normMatchRatingDemo?.t_rating ?? null,
        winProbSwingAvg: normMatchRatingDemo?.win_prob_swing_avg ?? null,
        winProbSwingTotal: normMatchRatingDemo?.win_prob_swing_total ?? null,
      });
      perDemoHighlights.push({
        folderName: arch.folderName,
        mapName: arch.mapName || insights.map_name,
        scoreSummary: arch.scoreSummary,
        qualityStatus: insights.quality_status,
        roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
        teamCTWinPct: myTeamReport?.ctSide?.winPct ?? null,
        teamTWinPct: myTeamReport?.tSide?.winPct ?? null,
        bestRound: pm.notableRounds?.bestRounds?.[0] || null,
        costlyRound: pm.notableRounds?.costlyRounds?.[0] || null,
      });
    }

    if (!demosCount) return null;
    const topWeapons = Object.entries(weaponKills).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([weapon, kills]) => ({ weapon, kills }));
    const nemesisWeapons = Object.entries(killedByWeapons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([weapon, count]) => ({ weapon, count }));
    const totalBlinds = extras.enemyBlinds + extras.teamBlinds + extras.selfBlinds;
    const aggAimV4 = aggregateAimMechanicsMultiMatch(aimMechanicsEntries);
    const aggHitgroupV4 = aggregateHitgroupBreakdownV4(hitgroupEntries) || aggAimV4?.hitgroup_breakdown || null;
    const aggMatchRatingV5 = aggregateMatchRatingMultiMatch(matchRatingEntries);

    return {
      demosAnalyzedCount: demosCount,
      totalDemoRounds: extras.totalRounds,
      ...(precomputedMetricsByDemo.length ? { precomputedMetricsByDemo } : {}),
      ...(qualityAlerts.length ? { qualityAlerts } : {}),
      ctSide: {
        ...ctAgg,
        adr: ctAgg.rounds ? Math.round((ctAgg.dmg / ctAgg.rounds) * 10) / 10 : null,
        kd: ctAgg.rounds ? (ctAgg.deaths ? Math.round((ctAgg.kills / ctAgg.deaths) * 100) / 100 : null) : null,
        openingWinPct: ctAgg.openKills + ctAgg.openDeaths > 0 ? Math.round((ctAgg.openKills / (ctAgg.openKills + ctAgg.openDeaths)) * 100) : null,
      },
      tSide: {
        ...tAgg,
        adr: tAgg.rounds ? Math.round((tAgg.dmg / tAgg.rounds) * 10) / 10 : null,
        kd: tAgg.rounds ? (tAgg.deaths ? Math.round((tAgg.kills / tAgg.deaths) * 100) / 100 : null) : null,
        openingWinPct: tAgg.openKills + tAgg.openDeaths > 0 ? Math.round((tAgg.openKills / (tAgg.openKills + tAgg.openDeaths)) * 100) : null,
      },
      openingKills: extras.openingKills,
      openingDeaths: extras.openingDeaths,
      openingWinPct: extras.openingKills + extras.openingDeaths > 0 ? Math.round((extras.openingKills / (extras.openingKills + extras.openingDeaths)) * 100) : null,
      tradeKills: extras.tradeKills,
      untradedDeathPct: extras.deathsTotal > 0 ? Math.round((Math.max(0, extras.deathsTotal - extras.deathsTraded) / extras.deathsTotal) * 100) : null,
      flashAssists: extras.flashAssists,
      flashDiscipline: {
        flashesThrown: extras.flashesThrown,
        enemyBlinds: extras.enemyBlinds,
        effectiveEnemyBlinds: extras.effectiveEnemyBlinds,
        teamBlinds: extras.teamBlinds,
        selfBlinds: extras.selfBlinds,
        friendlyBlindPct: totalBlinds ? Math.round(((extras.teamBlinds + extras.selfBlinds) / totalBlinds) * 100) : 0,
      },
      utilityDiscipline: {
        flashes: extras.flashesThrown,
        smokes: extras.smokesThrown,
        he: extras.heThrown,
        molotovs: extras.molotovsThrown,
        utilPer10Rounds: extras.totalRounds ? Math.round(((extras.flashesThrown + extras.smokesThrown + extras.heThrown + extras.molotovsThrown) / extras.totalRounds) * 100) / 10 : 0,
        zeroUtilRoundsPct: extras.totalRounds ? Math.round((extras.zeroUtilRounds / extras.totalRounds) * 100) : 0,
        heDamage: extras.heDamage,
        molotovDamage: extras.molotovDamage,
      },
      hitgroupDamagePct: hitgroupAgg.count
        ? { head: Math.round(hitgroupAgg.head / hitgroupAgg.count), chest: Math.round(hitgroupAgg.chest / hitgroupAgg.count), stomach: Math.round(hitgroupAgg.stomach / hitgroupAgg.count), limb: Math.round(hitgroupAgg.limb / hitgroupAgg.count) }
        : null,
      hitgroupBreakdown: aggHitgroupV4,
      aimMechanics: aggAimV4,
      matchRating: aggMatchRatingV5,
      pistolPhase: {
        rounds: extras.pistolRounds, kills: extras.pistolKills, deaths: extras.pistolDeaths,
        kd: extras.pistolDeaths ? Math.round((extras.pistolKills / extras.pistolDeaths) * 100) / 100 : extras.pistolKills,
      },
      overtimePhase: extras.otRounds ? { rounds: extras.otRounds, kills: extras.otKills, deaths: extras.otDeaths } : null,
      clutchesWon: extras.clutchesWon,
      avgKastPct: extras.kastCount ? Math.round(extras.kastSum / extras.kastCount) : null,
      multikills: { k2: extras.k2, k3: extras.k3, k4: extras.k4, k5: extras.k5 },
      topWeapons,
      nemesisWeapons,
      recentDemoHighlights: perDemoHighlights.slice(-3),
      ...(demoTrendRecords.length ? { demoTrendRecords } : {}),
    };
  } catch {
    return null;
  }
}

export function resolvePersonalMetricsFromInsights(insights, primaryDoc, player, personalMatch, reportDoc = null) {
  if (!insights) return null;
  if (insights.focused_player_coaching) return insights.focused_player_coaching;
  const list = Array.isArray(insights.players_coaching_profiles) ? insights.players_coaching_profiles : [];
  if (!list.length) return null;

  const explicitSid = String(player?.steamId || player?.steamId64 || personalMatch?.steamId || '').trim();
  if (/^7656119[0-9]{10}$/.test(explicitSid)) {
    const byExplicitSid = list.find(
      (m) => String(m.steamid || '').trim() === explicitSid || String(m.player_id || '').replace(/^steam:/, '').trim() === explicitSid
    );
    if (byExplicitSid) return byExplicitSid;
  }

  const queries = [player?.steamPlayerName, personalMatch?.steamPlayerName, player?.id, player?.name, player?.username].filter(Boolean);
  for (const q of queries) {
    const matched = matchDossierPlayer(primaryDoc, String(q), [player], reportDoc);
    if (matched) {
      const found = list.find((m) => String(m.player_id) === String(matched.player_id));
      if (found) return found;
    }
  }

  // Fallback for Steam personal demos where Steam nickname differs from site name: match by recorded kills/deaths
  const st = personalMatch?.stats;
  if (st && (num(st.kills) > 0 || num(st.deaths) > 0)) {
    const targetK = num(st.kills);
    const targetD = num(st.deaths);
    const targetA = num(st.assists);
    let best = null;
    let bestScore = Infinity;
    for (const pm of list) {
      const mk = num(pm.agg?.kills);
      const md = num(pm.agg?.deaths);
      const ma = num(pm.agg?.assists);
      const diff = Math.abs(mk - targetK) * 3 + Math.abs(md - targetD) * 3 + Math.abs(ma - targetA);
      if (diff < bestScore) {
        bestScore = diff;
        best = pm;
      }
    }
    if (best && bestScore <= 6) return best;
  }
  return null;
}

export function createRadarHotspotsAccumulator() {
  return {
    demosWithHotspotsCount: 0,
    deaths: new Map(),
    kills: new Map(),
    plants: new Map(),
    byMap: new Map(),
  };
}

export function collectPlayerRadarHotspotsIntoAcc(acc, { primaryDoc = null, ovPlayer = null, pm = null, mapName = '' } = {}) {
  if (!acc) return false;
  const rawMap = String(mapName || primaryDoc?.match?.map_name || '').replace(/^de_/i, '').trim();
  const mapLabel = clean(rawMap || 'Unknown', 40) || 'Unknown';
  const rh = ovPlayer?.tactical_metrics?.radar_hotspots || null;

  const deathEntries = Array.isArray(rh?.deaths) && rh.deaths.length
    ? rh.deaths
    : (Array.isArray(pm?.callouts?.deathHotspots) ? pm.callouts.deathHotspots : []);
  const killEntries = Array.isArray(rh?.kills) && rh.kills.length
    ? rh.kills
    : (Array.isArray(pm?.callouts?.killHotspots) ? pm.callouts.killHotspots : []);
  const plantEntries = Array.isArray(rh?.bomb_plants) && rh.bomb_plants.length
    ? rh.bomb_plants
    : [];

  if (!deathEntries.length && !killEntries.length && !plantEntries.length) return false;

  acc.demosWithHotspotsCount += 1;
  const mapBucket = acc.byMap.get(mapLabel) || {
    demosCount: 0,
    deaths: new Map(),
    kills: new Map(),
    plants: new Map(),
  };
  mapBucket.demosCount += 1;

  const addZoneItems = (targetMap, perMapTarget, items) => {
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const zone = clean(item.area_callout || item.zone || '', 48);
      const count = Math.max(0, Math.round(num(item.count) || (item.radar_x != null ? 1 : 0)));
      if (!zone || !count) continue;
      const side = item.side === 'CT' || item.side === 'T' ? item.side : '';
      const rx = Number(item.radar_x);
      const ry = Number(item.radar_y);
      const hasCoords = Number.isFinite(rx) && Number.isFinite(ry);

      const gKey = `${mapLabel}::${zone}`;
      const gCur = targetMap.get(gKey) || { zone, mapName: mapLabel, count: 0, ctCount: 0, tCount: 0, sumX: 0, sumY: 0, coordWeight: 0 };
      gCur.count += count;
      if (side === 'CT') gCur.ctCount += count;
      else if (side === 'T') gCur.tCount += count;
      if (hasCoords) {
        gCur.sumX += rx * count;
        gCur.sumY += ry * count;
        gCur.coordWeight += count;
      }
      targetMap.set(gKey, gCur);

      const mCur = perMapTarget.get(zone) || { zone, mapName: mapLabel, count: 0, ctCount: 0, tCount: 0, sumX: 0, sumY: 0, coordWeight: 0 };
      mCur.count += count;
      if (side === 'CT') mCur.ctCount += count;
      else if (side === 'T') mCur.tCount += count;
      if (hasCoords) {
        mCur.sumX += rx * count;
        mCur.sumY += ry * count;
        mCur.coordWeight += count;
      }
      perMapTarget.set(zone, mCur);
    }
  };

  addZoneItems(acc.deaths, mapBucket.deaths, deathEntries);
  addZoneItems(acc.kills, mapBucket.kills, killEntries);
  addZoneItems(acc.plants, mapBucket.plants, plantEntries);
  acc.byMap.set(mapLabel, mapBucket);
  return true;
}

export function finalizeRadarHotspotsSummary(acc) {
  if (!acc || acc.demosWithHotspotsCount === 0) return null;
  const formatList = (mapObj, limit = 6, includeCoords = true) =>
    Array.from(mapObj.values())
      .sort((a, b) => b.count - a.count || a.zone.localeCompare(b.zone))
      .slice(0, limit)
      .map((item) => {
        const dominantSide = item.ctCount > item.tCount ? 'CT' : item.tCount > item.ctCount ? 'T' : (item.ctCount > 0 && item.tCount > 0 ? 'both' : '');
        return {
          zone: item.zone,
          mapName: item.mapName,
          count: item.count,
          ...(dominantSide ? { side: dominantSide } : {}),
          ...(includeCoords && item.coordWeight > 0 ? {
            avgRadarX: Math.round(item.sumX / item.coordWeight),
            avgRadarY: Math.round(item.sumY / item.coordWeight),
          } : {}),
        };
      });

  const topDeathZones = formatList(acc.deaths, 6, true);
  const topKillZones = formatList(acc.kills, 6, true);
  const topPlantZones = formatList(acc.plants, 4, false).map(({ zone, mapName, count }) => ({ zone, mapName, count }));

  if (!topDeathZones.length && !topKillZones.length && !topPlantZones.length) return null;

  const byMap = {};
  acc.byMap.forEach((mb, mLabel) => {
    const deathZones = formatList(mb.deaths, 4, false).map(({ zone, count, side }) => ({ zone, count, ...(side ? { side } : {}) }));
    const killZones = formatList(mb.kills, 4, false).map(({ zone, count, side }) => ({ zone, count, ...(side ? { side } : {}) }));
    const plantZones = formatList(mb.plants, 3, false).map(({ zone, count }) => ({ zone, count }));
    if (deathZones.length || killZones.length || plantZones.length) {
      byMap[mLabel] = {
        demosCount: mb.demosCount,
        deathZones,
        killZones,
        ...(plantZones.length ? { plantZones } : {}),
      };
    }
  });

  return {
    status: 'available',
    demosWithHotspotsCount: acc.demosWithHotspotsCount,
    mapsCovered: Object.keys(byMap),
    topDeathZones,
    topKillZones,
    ...(topPlantZones.length ? { topPlantZones } : {}),
    byMap,
  };
}

export async function extractPersonalDemoTacticalSummary(player, personalMatches = [], personalDriveToken = '', requestCacheMap = null, locale = 'fa', opts = {}) {
  if (!personalDriveToken || !Array.isArray(personalMatches) || !personalMatches.length) return null;
  const maxDemos = Math.max(1, Math.min(8, Math.round(Number(opts?.maxDemos) || 6)));
  const matchingDemos = personalMatches
    .filter((m) => m?.demoArchive && isValidDriveFileId(m.demoArchive.overviewFileId))
    .slice(-maxDemos);
  if (!matchingDemos.length) return null;

  const ctAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
  const tAgg = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, openKills: 0, openDeaths: 0, hs: 0 };
  const extras = {
    openingKills: 0, openingDeaths: 0, tradeKills: 0, deathsTotal: 0, deathsTraded: 0,
    flashAssists: 0, clutchesWon: 0, reliableClutchesWon: 0, clutchesFaced: 0, kastSum: 0, kastCount: 0,
    kastWeightedSum: 0, kastWeightedRounds: 0, validRoundDemosCount: 0,
    reliableOpeningKills: 0, reliableOpeningDeaths: 0,
    reliableDeathsTotal: 0, reliableDeathsTraded: 0,
    earlyDeathsUnder20s: 0, earlyDeathDeathsTotal: 0,
    k2: 0, k3: 0, k4: 0, k5: 0,
    flashesThrown: 0, smokesThrown: 0, heThrown: 0, molotovsThrown: 0, zeroUtilRounds: 0, totalRounds: 0,
    enemyBlinds: 0, effectiveEnemyBlinds: 0, teamBlinds: 0, selfBlinds: 0, heDamage: 0, molotovDamage: 0,
    pistolRounds: 0, pistolKills: 0, pistolDeaths: 0, otRounds: 0, otKills: 0, otDeaths: 0,
  };
  const hitgroupAgg = { head: 0, chest: 0, stomach: 0, limb: 0, count: 0 };
  const hitgroupEntries = [];
  const aimMechanicsEntries = [];
  const matchRatingEntries = [];
  const weaponKills = {};
  const killedByWeapons = {};
  const perDemoHighlights = [];
  const demoTrendRecords = [];
  const precomputedMetricsByDemo = [];
  const sideSplitsAccByMap = new Map();
  const radarHotspotsAcc = createRadarHotspotsAccumulator();
  const mistakeSummaries = [];
  const mistakeZoneMap = new Map();
  const recentHighMistakes = [];
  const qualityAlerts = [];
  let demosCount = 0;

  for (const pmMatch of matchingDemos) {
    const arch = pmMatch.demoArchive;
    let primaryDoc = null;
    try {
      primaryDoc = await downloadPersonalDriveJsonFile(personalDriveToken, arch.overviewFileId, requestCacheMap);
    } catch (dlErr) {
      if (dlErr?.status === 401 || dlErr?.status === 403) {
        qualityAlerts.push(tServer(locale, 'personalDriveTokenExpiredNote'));
        break;
      }
      continue;
    }
    if (!primaryDoc) continue;

    const isOv = primaryDoc.contract === 'cs2-ai-overview';
    const [secondaryDoc, reportDoc] = await Promise.all([
      isOv && arch.deepFileId ? downloadPersonalDriveJsonFile(personalDriveToken, arch.deepFileId, requestCacheMap).catch(() => null) : Promise.resolve(null),
      arch.reportFileId ? downloadPersonalDriveJsonFile(personalDriveToken, arch.reportFileId, requestCacheMap).catch(() => null) : Promise.resolve(null),
    ]);

    if (isOv && secondaryDoc) {
      const pairCheck = verifyAiPairConsistency(primaryDoc, secondaryDoc);
      if (!pairCheck.ok) {
        qualityAlerts.push(`${arch.folderName || pmMatch.mapName}: ${pairCheck.error}`);
        continue;
      }
    }

    const insights = computeDossierCoachingInsights(primaryDoc, [player], [], '', secondaryDoc, reportDoc, locale);
    const pm = resolvePersonalMetricsFromInsights(insights, primaryDoc, player, pmMatch, reportDoc);
    if (!pm) continue;

    const ovPlayersList = Array.isArray(primaryDoc.players) ? primaryDoc.players : [];
    const matchedOvPlayer = ovPlayersList.find((p) => String(p.player_id) === String(pm.player_id)) || null;
    collectPlayerRadarHotspotsIntoAcc(radarHotspotsAcc, {
      primaryDoc,
      ovPlayer: matchedOvPlayer,
      pm,
      mapName: pmMatch.mapName || insights.map_name || primaryDoc?.match?.map_name || '',
    });

    const selfDossierPlayer = matchDossierPlayer(primaryDoc, player.id, [player], reportDoc);
    const storedMetricEntry = (insights.precomputed_coaching_metrics?.player_metrics || [])
      .find((entry) => String(entry.player_id) === String(selfDossierPlayer?.player_id));
    if (storedMetricEntry) {
      precomputedMetricsByDemo.push({
        mapName: pmMatch.mapName || insights.map_name,
        mode: pmMatch.mode,
        scoreSummary: `${pmMatch.team1Score}:${pmMatch.team2Score} (${pmMatch.result})`,
        roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
        metrics: storedMetricEntry.metrics,
      });
    }

    demosCount += 1;
    if (insights.quality_status && insights.quality_status !== 'valid') {
      qualityAlerts.push(`${arch.folderName || pmMatch.mapName}: quality=${insights.quality_status}`);
    }
    const pmRoundsPlayed = num(pm.agg.rounds_played);
    extras.totalRounds += pmRoundsPlayed;
    if (pm.agg.clutches_won != null) extras.clutchesWon += num(pm.agg.clutches_won);
    if (pm.agg.kast_pct != null) {
      extras.kastSum += num(pm.agg.kast_pct);
      extras.kastCount += 1;
    }

    const demoRoundValid = Boolean(insights.round_derived_metrics_reliable === true && (!insights.quality_status || insights.quality_status === 'valid'));
    if (demoRoundValid) {
      extras.validRoundDemosCount += 1;
      if (pm.agg.kast_pct != null && pmRoundsPlayed > 0) {
        extras.kastWeightedSum += num(pm.agg.kast_pct) * pmRoundsPlayed;
        extras.kastWeightedRounds += pmRoundsPlayed;
      }
      if (pm.openingDuels?.kills != null) extras.reliableOpeningKills += num(pm.openingDuels.kills);
      if (pm.openingDuels?.deaths != null) extras.reliableOpeningDeaths += num(pm.openingDuels.deaths);
      extras.reliableDeathsTotal += num(pm.trades?.deathsTotal);
      extras.reliableDeathsTraded += num(pm.trades?.deathsTraded);

      const pmClutchFaced = pm.tacticalMetrics?.clutches?.attempts ?? pm.tacticalMetrics?.clutches?.faced ?? pm.agg?.clutches_faced;
      if (pmClutchFaced != null) {
        extras.clutchesFaced += Math.max(0, num(pmClutchFaced));
        const pmClutchWon = pm.tacticalMetrics?.clutches?.wins ?? pm.agg?.clutches_won;
        if (pmClutchWon != null) {
          extras.reliableClutchesWon += Math.max(0, num(pmClutchWon));
        }
      }

      const pmDeathsForEarly = pm.agg?.deaths != null ? num(pm.agg.deaths) : num(pm.trades?.deathsTotal);
      if (pmDeathsForEarly > 0 && (pm.tacticalMetrics?.early_deaths_under_20s != null || pm.tacticalMetrics?.early_death_pct != null)) {
        const earlyDeathsVal = pm.tacticalMetrics.early_deaths_under_20s != null
          ? Math.max(0, num(pm.tacticalMetrics.early_deaths_under_20s))
          : Math.max(0, Math.round((num(pm.tacticalMetrics.early_death_pct) / 100) * pmDeathsForEarly));
        extras.earlyDeathsUnder20s += Math.min(pmDeathsForEarly, earlyDeathsVal);
        extras.earlyDeathDeathsTotal += pmDeathsForEarly;
      }
    }

    ctAgg.rounds += pm.ct.rounds; ctAgg.kills += pm.ct.kills; ctAgg.deaths += pm.ct.deaths;
    ctAgg.assists += pm.ct.assists; ctAgg.dmg += pm.ct.dmg != null ? Math.round(num(pm.ct.dmg)) : Math.round(num(pm.ct.adr) * num(pm.ct.rounds));
    ctAgg.openKills += pm.ct.openingKills; ctAgg.openDeaths += pm.ct.openingDeaths;

    tAgg.rounds += pm.t.rounds; tAgg.kills += pm.t.kills; tAgg.deaths += pm.t.deaths;
    tAgg.assists += pm.t.assists; tAgg.dmg += pm.t.dmg != null ? Math.round(num(pm.t.dmg)) : Math.round(num(pm.t.adr) * num(pm.t.rounds));
    tAgg.openKills += pm.t.openingKills; tAgg.openDeaths += pm.t.openingDeaths;

    if (pm.openingDuels?.kills != null) extras.openingKills += num(pm.openingDuels.kills);
    if (pm.openingDuels?.deaths != null) extras.openingDeaths += num(pm.openingDuels.deaths);
    extras.tradeKills += pm.trades.tradeKills;
    extras.deathsTotal += pm.trades.deathsTotal;
    extras.deathsTraded += pm.trades.deathsTraded;
    if (pm.flashAudit.flashAssists != null) extras.flashAssists += pm.flashAudit.flashAssists;

    extras.k2 += pm.phases.multikills.k2; extras.k3 += pm.phases.multikills.k3;
    extras.k4 += pm.phases.multikills.k4; extras.k5 += pm.phases.multikills.k5;

    extras.flashesThrown += pm.utilityAudit.flashbang; extras.smokesThrown += pm.utilityAudit.smokegrenade;
    extras.heThrown += pm.utilityAudit.hegrenade; extras.molotovsThrown += pm.utilityAudit.molotov_inc;
    extras.zeroUtilRounds += pm.utilityAudit.zeroUtilRounds;
    extras.heDamage += pm.utilityAudit.heDamage; extras.molotovDamage += pm.utilityAudit.molotovDamage;

    extras.enemyBlinds += pm.flashAudit.enemyBlinds;
    extras.effectiveEnemyBlinds += pm.flashAudit.effectiveEnemyBlinds;
    extras.teamBlinds += pm.flashAudit.teamBlinds;
    extras.selfBlinds += pm.flashAudit.selfBlinds;

    extras.pistolRounds += pm.phases.pistol.rounds; extras.pistolKills += pm.phases.pistol.kills; extras.pistolDeaths += pm.phases.pistol.deaths;
    if (pm.phases.overtime) {
      extras.otRounds += pm.phases.overtime.rounds;
      extras.otKills += pm.phases.overtime.kills;
      extras.otDeaths += pm.phases.overtime.deaths;
    }

    if (pm.aimAndWeapons.hitgroupDamagePct) {
      hitgroupAgg.head += pm.aimAndWeapons.hitgroupDamagePct.head;
      hitgroupAgg.chest += pm.aimAndWeapons.hitgroupDamagePct.chest;
      hitgroupAgg.stomach += pm.aimAndWeapons.hitgroupDamagePct.stomach;
      hitgroupAgg.limb += pm.aimAndWeapons.hitgroupDamagePct.limb;
      hitgroupAgg.count += 1;
    }
    const pmHitgroupV4 = pm.aimAndWeapons?.hitgroupBreakdown
      || pm.tacticalMetrics?.hitgroup_breakdown
      || normalizeHitgroupBreakdownV4(matchedOvPlayer?.tactical_metrics?.hitgroup_breakdown)
      || null;
    const pmAimV4 = pm.aimAndWeapons?.aimMechanics
      || pm.tacticalMetrics?.aim_mechanics
      || normalizeAimMechanicsV4(matchedOvPlayer?.tactical_metrics?.aim_mechanics, pmHitgroupV4)
      || null;
    const normMatchRatingSingle = normalizeMatchRatingV5(matchedOvPlayer?.match_rating || pm.matchRating || pm.match_rating || null);
    if (pmHitgroupV4) hitgroupEntries.push(pmHitgroupV4);
    if (pmAimV4) aimMechanicsEntries.push(pmAimV4);
    matchRatingEntries.push({
      match_rating: normMatchRatingSingle,
      rounds_played: pmRoundsPlayed,
      ct_rounds: num(pm.ct?.rounds),
      t_rounds: num(pm.t?.rounds),
    });

    // Deterministic personal verdicts aggregation (uses already-loaded deep/overview docs only)
    const demoMapLabel = clean(pmMatch.mapName || insights.map_name || primaryDoc?.match?.map_name || '', 40);
    let demoMistakeRes = null;
    if (secondaryDoc && Array.isArray(secondaryDoc.rounds) && secondaryDoc.rounds.length > 0) {
      try {
        demoMistakeRes = evaluatePlayerVerdicts(secondaryDoc, primaryDoc, pm.player_id);
      } catch {
        demoMistakeRes = null;
      }
    } else if (Array.isArray(matchedOvPlayer?.mistakes)) {
      demoMistakeRes = {
        status: 'available',
        mistakes: matchedOvPlayer.mistakes,
        good_plays: [],
        verdicts: matchedOvPlayer.mistakes,
        summary: summarizeMistakes(matchedOvPlayer.mistakes, { status: 'available' }),
      };
    }
    if (demoMistakeRes?.summary && demoMistakeRes.summary.status !== 'unavailable') {
      mistakeSummaries.push(demoMistakeRes.summary);
      const mList = Array.isArray(demoMistakeRes.verdicts) && demoMistakeRes.verdicts.length
        ? demoMistakeRes.verdicts.filter((v) => v && v.polarity === 'mistake')
        : (Array.isArray(demoMistakeRes.mistakes) ? demoMistakeRes.mistakes : []);
      for (const mk of mList) {
        if (!mk || typeof mk !== 'object') continue;
        const code = clean(mk.code || '', 48);
        if (!isKnownRecapMistakeCode(code)) continue;
        const sev = clean(mk.severity || MISTAKE_DEFINITIONS[code]?.severity || 'medium', 12);
        const callout = clean(mk.area_callout || mk.callout || mk.zone || '', 48);
        if (callout) {
          const zKey = `${demoMapLabel}|${callout}|${code}`;
          const prevZ = mistakeZoneMap.get(zKey) || { mapName: demoMapLabel, callout, code, count: 0 };
          prevZ.count += 1;
          mistakeZoneMap.set(zKey, prevZ);
        }
        if (sev === 'high') {
          recentHighMistakes.push({
            mapName: demoMapLabel || null,
            round: Number.isFinite(Number(mk.round_number)) ? Math.max(0, Math.round(Number(mk.round_number))) : null,
            code,
            callout: callout || null,
          });
        }
      }
    } else {
      mistakeSummaries.push({ status: 'unavailable', total: null });
    }

    (pm.aimAndWeapons.topKillWeapons || []).forEach((w) => { weaponKills[w.weapon] = (weaponKills[w.weapon] || 0) + w.kills; });
    (pm.aimAndWeapons.killedByWeapons || []).forEach((w) => { killedByWeapons[w.weapon] = (killedByWeapons[w.weapon] || 0) + w.count; });

    const myTeamReport = (insights.teams_tactical_report || []).find((tr) => tr.teamId === pm.teamId) || null;
    demoTrendRecords.push({
      matchId: String(pmMatch.id || arch.siteMatchId || ''),
      mapName: pmMatch.mapName || insights.map_name || '',
      date: pmMatch.date || arch.createdAt || '',
      roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
      openingKills: pm.openingDuels?.kills ?? null,
      openingDeaths: pm.openingDuels?.deaths ?? null,
      untradedDeaths: pm.trades?.untradedDeaths ?? null,
      deathsTotal: pm.trades?.deathsTotal ?? null,
      utilityStatus: pm.utilityAudit?.utilityStatus || 'unavailable',
      utilDamage: pm.agg?.utility_damage ?? null,
      rounds: num(pm.agg?.rounds_played),
      enemyBlinds: pm.flashAudit?.enemyBlinds ?? null,
      teamBlinds: pm.flashAudit?.teamBlinds ?? null,
      selfBlinds: pm.flashAudit?.selfBlinds ?? null,
      aimRating: pmAimV4?.aim_rating ?? null,
      ttdMs: pmAimV4?.time_to_damage_ms ?? null,
      crosshairDeg: pmAimV4?.crosshair_placement_deg ?? null,
      counterStrafePct: pmAimV4?.counter_strafe_pct ?? null,
      matchRating: normMatchRatingSingle?.overall ?? null,
      ctRating: normMatchRatingSingle?.ct_rating ?? null,
      tRating: normMatchRatingSingle?.t_rating ?? null,
      winProbSwingAvg: normMatchRatingSingle?.win_prob_swing_avg ?? null,
      winProbSwingTotal: normMatchRatingSingle?.win_prob_swing_total ?? null,
    });
    perDemoHighlights.push({
      folderName: arch.folderName || pmMatch.mapName,
      mapName: pmMatch.mapName || insights.map_name,
      mode: pmMatch.mode,
      scoreSummary: `${pmMatch.team1Score}:${pmMatch.team2Score} (${pmMatch.result})`,
      qualityStatus: insights.quality_status,
      roundDerivedMetricsReliable: insights.round_derived_metrics_reliable === true,
      teamCTWinPct: myTeamReport?.ctSide?.winPct ?? null,
      teamTWinPct: myTeamReport?.tSide?.winPct ?? null,
      bestRound: pm.notableRounds?.bestRounds?.[0] || null,
      costlyRound: pm.notableRounds?.costlyRounds?.[0] || null,
    });

    if (demoRoundValid && typeof personalMapAdviceEngine !== 'undefined' && personalMapAdviceEngine?.normalizeMapInfo) {
      const mapInfo = personalMapAdviceEngine.normalizeMapInfo(pmMatch.mapName || insights.map_name);
      if (mapInfo && mapInfo.key && mapInfo.key !== 'unknown') {
        let exSplit = isOv && personalMapAdviceEngine.extractMapSideSplitFromOverview
          ? personalMapAdviceEngine.extractMapSideSplitFromOverview(primaryDoc, {
              steamId: player.steamId || player.steamId64,
              playerName: player.name,
              stats: pmMatch.stats,
            })
          : null;
        if (!exSplit && (pm.ct?.rounds > 0 || pm.t?.rounds > 0)) {
          const ctR = Math.max(0, Math.round(num(pm.ct?.rounds)));
          const tR = Math.max(0, Math.round(num(pm.t?.rounds)));
          exSplit = {
            demosCount: 1,
            ctRounds: ctR,
            ctWins: myTeamReport?.ctSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.ctSide.won))) : null,
            ctKills: Math.max(0, num(pm.ct?.kills)),
            ctDeaths: Math.max(0, num(pm.ct?.deaths)),
            ctDmg: Math.round(num(pm.ct?.adr) * ctR),
            tRounds: tR,
            tWins: myTeamReport?.tSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.tSide.won))) : null,
            tKills: Math.max(0, num(pm.t?.kills)),
            tDeaths: Math.max(0, num(pm.t?.deaths)),
            tDmg: Math.round(num(pm.t?.adr) * tR),
          };
        }
        if (exSplit) {
          const acc = sideSplitsAccByMap.get(mapInfo.key) || {
            demosCount: 0,
            ctRounds: 0, ctWins: 0, hasCtWins: false, ctKills: 0, ctDeaths: 0, ctDmg: 0,
            tRounds: 0, tWins: 0, hasTWins: false, tKills: 0, tDeaths: 0, tDmg: 0,
          };
          acc.demosCount += 1;
          acc.ctRounds += exSplit.ctRounds;
          if (exSplit.ctWins !== null) {
            acc.ctWins += exSplit.ctWins;
            acc.hasCtWins = true;
          }
          acc.ctKills += exSplit.ctKills;
          acc.ctDeaths += exSplit.ctDeaths;
          acc.ctDmg += exSplit.ctDmg;
          acc.tRounds += exSplit.tRounds;
          if (exSplit.tWins !== null) {
            acc.tWins += exSplit.tWins;
            acc.hasTWins = true;
          }
          acc.tKills += exSplit.tKills;
          acc.tDeaths += exSplit.tDeaths;
          acc.tDmg += exSplit.tDmg;
          sideSplitsAccByMap.set(mapInfo.key, acc);
        }
      }
    }
  }

  if (!demosCount) return null;
  const sideSplitsByMap = {};
  sideSplitsAccByMap.forEach((acc, mKey) => {
    sideSplitsByMap[mKey] = {
      demosCount: acc.demosCount,
      ctRounds: acc.ctRounds,
      ctWins: acc.hasCtWins ? acc.ctWins : null,
      ctKills: acc.ctKills,
      ctDeaths: acc.ctDeaths,
      ctDmg: acc.ctDmg,
      tRounds: acc.tRounds,
      tWins: acc.hasTWins ? acc.tWins : null,
      tKills: acc.tKills,
      tDeaths: acc.tDeaths,
      tDmg: acc.tDmg,
    };
  });
  const topWeapons = Object.entries(weaponKills).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([weapon, kills]) => ({ weapon, kills }));
  const nemesisWeapons = Object.entries(killedByWeapons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([weapon, count]) => ({ weapon, count }));
  const totalBlinds = extras.enemyBlinds + extras.teamBlinds + extras.selfBlinds;
  const radarHotspotsSummary = finalizeRadarHotspotsSummary(radarHotspotsAcc);
  const aggAimV4 = aggregateAimMechanicsMultiMatch(aimMechanicsEntries);
  const aggHitgroupV4 = aggregateHitgroupBreakdownV4(hitgroupEntries) || aggAimV4?.hitgroup_breakdown || null;
  const aggMatchRatingV5 = aggregateMatchRatingMultiMatch(matchRatingEntries);
  const aggMistakesRaw = aggregateMistakeSummaries(mistakeSummaries);
  const demosWithMistakesCount = mistakeSummaries.filter((s) => s && s.status !== 'unavailable' && s.total != null).length;
  const mistakesSummary = aggMistakesRaw && aggMistakesRaw.status !== 'unavailable' ? {
    status: aggMistakesRaw.status,
    demosWithMistakesCount,
    totalDemosChecked: demosCount,
    total: aggMistakesRaw.total,
    high: aggMistakesRaw.high,
    medium: aggMistakesRaw.medium,
    low: aggMistakesRaw.low,
    by_scope: aggMistakesRaw.by_scope || null,
    by_confidence: aggMistakesRaw.by_confidence || null,
    good_plays_total: aggMistakesRaw.good_plays_total ?? 0,
    by_code: aggMistakesRaw.by_code,
    topMistakeCodes: Object.entries(aggMistakesRaw.by_code || {})
      .filter(([, cnt]) => Number(cnt) > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([code, count]) => ({
        code,
        count,
        severity: MISTAKE_DEFINITIONS[code]?.severity || 'medium',
        category: MISTAKE_DEFINITIONS[code]?.category || 'other',
      })),
    topMistakeZones: Array.from(mistakeZoneMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 4),
    recentHighSeverity: recentHighMistakes.slice(-4),
    limitation: aggMistakesRaw.status === 'limited'
      ? `Partial mistake coverage (${demosWithMistakesCount}/${demosCount} demos).`
      : null,
  } : null;

  return {
    source: 'personal-steam-drive',
    demosAnalyzedCount: demosCount,
    totalDemoRounds: extras.totalRounds,
    ...(precomputedMetricsByDemo.length ? { precomputedMetricsByDemo } : {}),
    ...(Object.keys(sideSplitsByMap).length ? { sideSplitsByMap } : {}),
    ...(radarHotspotsSummary ? { radarHotspots: radarHotspotsSummary } : {}),
    ...(mistakesSummary ? { mistakesSummary } : {}),
    ...(qualityAlerts.length ? { qualityAlerts } : {}),
    ctSide: {
      ...ctAgg,
      adr: ctAgg.rounds ? Math.round((ctAgg.dmg / ctAgg.rounds) * 10) / 10 : null,
      kd: ctAgg.rounds ? (ctAgg.deaths ? Math.round((ctAgg.kills / ctAgg.deaths) * 100) / 100 : null) : null,
      openingWinPct: ctAgg.openKills + ctAgg.openDeaths > 0 ? Math.round((ctAgg.openKills / (ctAgg.openKills + ctAgg.openDeaths)) * 100) : null,
    },
    tSide: {
      ...tAgg,
      adr: tAgg.rounds ? Math.round((tAgg.dmg / tAgg.rounds) * 10) / 10 : null,
      kd: tAgg.rounds ? (tAgg.deaths ? Math.round((tAgg.kills / tAgg.deaths) * 100) / 100 : null) : null,
      openingWinPct: tAgg.openKills + tAgg.openDeaths > 0 ? Math.round((tAgg.openKills / (tAgg.openKills + tAgg.openDeaths)) * 100) : null,
    },
    openingKills: extras.openingKills,
    openingDeaths: extras.openingDeaths,
    openingWinPct: extras.openingKills + extras.openingDeaths > 0 ? Math.round((extras.openingKills / (extras.openingKills + extras.openingDeaths)) * 100) : null,
    tradeKills: extras.tradeKills,
    untradedDeathPct: extras.deathsTotal > 0 ? Math.round((Math.max(0, extras.deathsTotal - extras.deathsTraded) / extras.deathsTotal) * 100) : null,
    flashAssists: extras.flashAssists,
    flashDiscipline: {
      flashesThrown: extras.flashesThrown,
      enemyBlinds: extras.enemyBlinds,
      effectiveEnemyBlinds: extras.effectiveEnemyBlinds,
      teamBlinds: extras.teamBlinds,
      selfBlinds: extras.selfBlinds,
      friendlyBlindPct: totalBlinds ? Math.round(((extras.teamBlinds + extras.selfBlinds) / totalBlinds) * 100) : 0,
    },
    utilityDiscipline: {
      flashes: extras.flashesThrown,
      smokes: extras.smokesThrown,
      he: extras.heThrown,
      molotovs: extras.molotovsThrown,
      utilPer10Rounds: extras.totalRounds ? Math.round(((extras.flashesThrown + extras.smokesThrown + extras.heThrown + extras.molotovsThrown) / extras.totalRounds) * 100) / 10 : 0,
      zeroUtilRoundsPct: extras.totalRounds ? Math.round((extras.zeroUtilRounds / extras.totalRounds) * 100) : 0,
      heDamage: extras.heDamage,
      molotovDamage: extras.molotovDamage,
    },
    hitgroupDamagePct: hitgroupAgg.count
      ? { head: Math.round(hitgroupAgg.head / hitgroupAgg.count), chest: Math.round(hitgroupAgg.chest / hitgroupAgg.count), stomach: Math.round(hitgroupAgg.stomach / hitgroupAgg.count), limb: Math.round(hitgroupAgg.limb / hitgroupAgg.count) }
      : null,
    hitgroupBreakdown: aggHitgroupV4,
    aimMechanics: aggAimV4,
    matchRating: aggMatchRatingV5,
    pistolPhase: {
      rounds: extras.pistolRounds, kills: extras.pistolKills, deaths: extras.pistolDeaths,
      kd: extras.pistolDeaths ? Math.round((extras.pistolKills / extras.pistolDeaths) * 100) / 100 : extras.pistolKills,
    },
    overtimePhase: extras.otRounds ? { rounds: extras.otRounds, kills: extras.otKills, deaths: extras.otDeaths } : null,
    clutchesWon: extras.clutchesWon,
    clutchesFaced: extras.clutchesFaced,
    avgKastPct: extras.kastCount ? Math.round(extras.kastSum / extras.kastCount) : null,
    benchmarkDemoStats: {
      validDemoMatches: extras.validRoundDemosCount,
      totalDemoMatches: demosCount,
      kastPct: extras.kastWeightedRounds > 0
        ? Math.round((extras.kastWeightedSum / extras.kastWeightedRounds) * 10) / 10
        : null,
      openingKills: extras.reliableOpeningKills,
      openingDeaths: extras.reliableOpeningDeaths,
      openingAttempts: extras.reliableOpeningKills + extras.reliableOpeningDeaths,
      openingWinPct: (extras.reliableOpeningKills + extras.reliableOpeningDeaths) > 0
        ? Math.round((extras.reliableOpeningKills / (extras.reliableOpeningKills + extras.reliableOpeningDeaths)) * 1000) / 10
        : null,
      earlyDeathsUnder20s: extras.earlyDeathsUnder20s,
      earlyDeathDeathsTotal: extras.earlyDeathDeathsTotal,
      earlyDeathPct: extras.earlyDeathDeathsTotal > 0
        ? Math.round((extras.earlyDeathsUnder20s / extras.earlyDeathDeathsTotal) * 1000) / 10
        : null,
      deathsTotal: extras.reliableDeathsTotal,
      deathsTraded: extras.reliableDeathsTraded,
      untradedDeaths: Math.max(0, extras.reliableDeathsTotal - extras.reliableDeathsTraded),
      untradedDeathPct: extras.reliableDeathsTotal > 0
        ? Math.round((Math.max(0, extras.reliableDeathsTotal - extras.reliableDeathsTraded) / extras.reliableDeathsTotal) * 1000) / 10
        : null,
      clutchesWon: extras.reliableClutchesWon,
      clutchesFaced: extras.clutchesFaced,
      clutchWinPct: extras.clutchesFaced > 0
        ? Math.min(100, Math.round((extras.reliableClutchesWon / extras.clutchesFaced) * 1000) / 10)
        : null,
      demosWithAimMetrics: aggAimV4?.demos_with_aim_count ?? 0,
      aimRating: aggAimV4?.aim_rating ?? null,
      timeToDamageMs: aggAimV4?.time_to_damage_ms ?? null,
      timeToFirstShotMs: aggAimV4?.time_to_first_shot_ms ?? null,
      ttdConfidence: aggAimV4?.ttd_confidence ?? null,
      ttdSourceBreakdown: aggAimV4?.ttd_source_breakdown ?? null,
      crosshairPlacementDeg: aggAimV4?.crosshair_placement_deg ?? null,
      counterStrafePct: aggAimV4?.counter_strafe_pct ?? null,
      spottedAccuracyPct: aggAimV4?.spotted_accuracy_pct ?? null,
      firstShotAccuracyPct: aggAimV4?.first_shot_accuracy_pct ?? null,
      sprayControlScore: aggAimV4?.spray_control_score ?? null,
      demosWithMatchRating: aggMatchRatingV5?.demos_with_rating_count ?? 0,
      matchRating: aggMatchRatingV5?.overall ?? null,
      ctRating: aggMatchRatingV5?.ct_rating ?? null,
      tRating: aggMatchRatingV5?.t_rating ?? null,
      winProbSwingAvg: aggMatchRatingV5?.win_prob_swing_avg ?? null,
      winProbSwingTotal: aggMatchRatingV5?.win_prob_swing_total ?? null,
      matchRatingConfidence: aggMatchRatingV5?.confidence ?? null,
    },
    multikills: { k2: extras.k2, k3: extras.k3, k4: extras.k4, k5: extras.k5 },
    topWeapons,
    nemesisWeapons,
    recentDemoHighlights: perDemoHighlights.slice(-3),
    ...(demoTrendRecords.length ? { demoTrendRecords } : {}),
  };
}

export function buildPersonalMatchRecap({
  match = null,
  primaryDoc = null,
  secondaryDoc = null,
  reportDoc = null,
  player = null,
  locale = 'fa',
} = {}) {
  const loc = normalizeServerLocale(locale);
  const isEn = loc === 'en';
  const m = match && typeof match === 'object' ? match : {};
  const rawStats = m.stats && typeof m.stats === 'object' ? m.stats : {};
  const cleanSid = clean(m.steamId || player?.steamId64 || player?.steamId || '', 40);
  const cleanSteamName = clean(m.steamPlayerName || player?.name || '', 60);

  let insights = null;
  let pm = null;
  const hasDemo = Boolean(primaryDoc && typeof primaryDoc === 'object');
  if (hasDemo) {
    try {
      const targetQuery = cleanSid || cleanSteamName || '';
      insights = computeDossierCoachingInsights(primaryDoc, [player].filter(Boolean), [], targetQuery, secondaryDoc, reportDoc, loc);
      pm = resolvePersonalMetricsFromInsights(
        insights,
        primaryDoc,
        { ...(player || {}), steamId: cleanSid, steamPlayerName: cleanSteamName },
        { ...m, steamId: cleanSid, steamPlayerName: cleanSteamName, stats: rawStats },
        reportDoc
      );
    } catch {
      insights = null;
      pm = null;
    }
  }

  const ovPlayers = hasDemo && Array.isArray(primaryDoc.players) ? primaryDoc.players : [];
  const ovPlayer = ovPlayers.find((p) => {
    if (pm && p.player_id != null && String(p.player_id) === String(pm.player_id)) return true;
    if (cleanSid && (String(p.steamid || '').trim() === cleanSid || String(p.player_id || '').replace(/^steam:/, '') === cleanSid)) return true;
    if (cleanSteamName && String(p.display_name || '').toLowerCase() === cleanSteamName.toLowerCase()) return true;
    return false;
  }) || null;
  const ovStats = ovPlayer?.stats || ovPlayer?.aggregates || null;
  const ovHsPct = ovStats?.hs_percent != null
    ? Number(ovStats.hs_percent)
    : (num(ovStats?.kills) > 0 && ovStats?.headshot_kills != null
        ? Math.round((num(ovStats.headshot_kills) / num(ovStats.kills)) * 100)
        : null);

  const kills = rawStats.kills != null ? Math.max(0, Math.round(num(rawStats.kills))) : Math.max(0, Math.round(num(pm?.agg?.kills ?? ovStats?.kills)));
  const deaths = rawStats.deaths != null ? Math.max(0, Math.round(num(rawStats.deaths))) : Math.max(0, Math.round(num(pm?.agg?.deaths ?? ovStats?.deaths)));
  const assists = rawStats.assists != null ? Math.max(0, Math.round(num(rawStats.assists))) : Math.max(0, Math.round(num(pm?.agg?.assists ?? ovStats?.assists)));
  const damage = rawStats.damage != null ? Math.max(0, Math.round(num(rawStats.damage))) : Math.max(0, Math.round(num(pm?.agg?.damage ?? ovStats?.total_damage ?? ovStats?.damage)));
  const adr = Math.round((rawStats.adr != null ? num(rawStats.adr) : num(pm?.agg?.adr ?? ovStats?.adr)) * 10) / 10;
  const rawHsCandidate = rawStats.hs != null ? numOrNull(rawStats.hs) : (pm?.agg ? numOrNull(pm.agg.hs_percent) : numOrNull(ovHsPct));
  const hs = kills > 0 && rawHsCandidate != null
    ? Math.min(100, Math.max(0, Math.round(rawHsCandidate)))
    : null;
  const ef = rawStats.ef != null ? Math.max(0, Math.round(num(rawStats.ef))) : Math.max(0, Math.round(num(pm?.flashAudit?.enemyBlinds ?? ovStats?.enemy_blinds ?? ovStats?.enemies_flashed)));
  const ud = rawStats.ud != null ? Math.max(0, Math.round(num(rawStats.ud))) : Math.max(0, Math.round(num(pm?.agg?.utility_damage ?? ovStats?.utility_damage)));
  const mvp = rawStats.mvp != null ? Math.max(0, Math.round(num(rawStats.mvp))) : Math.max(0, Math.round(num(pm?.agg?.mvps ?? ovStats?.mvps)));
  const kd = Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;
  const score10 = rawStats.score10 != null && Number.isFinite(Number(rawStats.score10))
    ? Math.round(Number(rawStats.score10) * 100) / 100
    : (m.score10 != null && Number.isFinite(Number(m.score10))
        ? Math.round(Number(m.score10) * 100) / 100
        : scoreForMatchServer({ kills, deaths, assists, damage, adr, hs, ef, ud, mvp }));

  const s1 = Math.max(0, Math.round(num(m.team1Score)));
  const s2 = Math.max(0, Math.round(num(m.team2Score)));
  const rawRes = String(m.result || (s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T')).toUpperCase();
  const result = rawRes === 'W' || rawRes === 'L' || rawRes === 'T' ? rawRes : (s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T');
  const mapNameRaw = clean(m.mapName || insights?.map_name || primaryDoc?.match?.map_name || primaryDoc?.map_name || 'CS2', 60);
  const mapLabel = mapNameRaw.replace(/^de_/, '') || 'CS2';
  const mode = clean(m.mode || 'premier', 30);
  const source = clean(m.source || (hasDemo ? 'demo' : 'manual'), 30);
  const dateIso = m.date ? String(m.date) : '';
  const dateLabel = formatServerDateByLocale(dateIso, loc);

  const demoReliable = hasDemo && Boolean(
    insights?.round_derived_metrics_reliable === true
    || insights?.quality_status === 'valid'
    || primaryDoc?.quality?.round_derived_metrics_reliable === true
  );

  const rawTurningPoints = hasDemo
    ? (Array.isArray(insights?.turning_points) && insights.turning_points.length
        ? insights.turning_points
        : (Array.isArray(primaryDoc?.tactical_metrics?.turning_points) && primaryDoc.tactical_metrics.turning_points.length
            ? primaryDoc.tactical_metrics.turning_points
            : (Array.isArray(primaryDoc?.turning_points) ? primaryDoc.turning_points : [])))
    : [];

  const localizeTpReason = (rawText) => {
    const raw = String(rawText || '').trim();
    if (!raw || raw === 'راند چرخشی' || raw === 'Turning point round') {
      return tServer(loc, 'turningPointFallback');
    }
    if (isEn) return raw;
    const translateClause = (clauseRaw) => {
      const c = String(clauseRaw || '').trim();
      if (!c) return '';
      if (c === 'Eco win vs full buy') return 'برد اکو مقابل فول‌بای حریف';
      if (c === 'Eco win vs half buy') return 'برد اکو مقابل نیمه‌بای حریف';
      if (c === 'Force-buy win vs full buy') return 'برد فورس‌بای مقابل فول‌بای حریف';
      if (c === 'Force-buy win vs half buy') return 'برد فورس‌بای مقابل نیمه‌بای حریف';
      if (c === '1v3+ clutch won') return 'برد کلاچ ۱ به ۳+';
      if (c === '1v2 clutch won') return 'برد کلاچ ۱ به ۲';
      if (c === '1v1 clutch won') return 'برد کلاچ ۱ به ۱';
      if (c === 'Overcame 4v5 disadvantage') return 'جبران برتری عددی حریف (۴ به ۵)';
      if (c === 'Converted bonus round') return 'برد راند بونوس';
      if (c === 'Overtime round') return 'راند اضافه‌وقت (Overtime)';
      if (c === 'Match-point pressure') return 'فشار راند امتیاز پایانی';
      if (c === 'Late tied round') return 'راند حساس در امتیاز مساوی';
      const streakMatch = c.match(/^Ended\s+(\d+)-round win streak$/i);
      if (streakMatch) return `قطع نوار برد ${streakMatch[1]} رانده حریف`;
      const mkMatch = c.match(/^(\d+)K impact round$/i);
      if (mkMatch) return `راند تأثیرگذار ${mkMatch[1]} کیل`;
      const pistolMatch = c.match(/^Half\s+(\d+)\s+pistol round$/i);
      if (pistolMatch) {
        return pistolMatch[1] === '2' ? 'راند پیستول نیمه دوم' : pistolMatch[1] === '1' ? 'راند پیستول نیمه اول' : `راند پیستول نیمه ${pistolMatch[1]}`;
      }
      return c;
    };
    return raw.split(/\s*;\s*/).map(translateClause).filter(Boolean).join(' · ');
  };

  const turningPoints = rawTurningPoints
    .filter((tp) => tp && num(tp.round_number ?? tp.roundNumber) > 0)
    .sort((a, b) => (num(b.swing_score ?? b.swingScore) - num(a.swing_score ?? a.swingScore)) || (num(a.round_number ?? a.roundNumber) - num(b.round_number ?? b.roundNumber)))
    .slice(0, 3)
    .map((tp) => {
      const rawReason = String(tp.reason || (Array.isArray(tp.reasons) ? tp.reasons[0] : '') || '').trim();
      const resolvedReason = localizeTpReason(rawReason);
      const sideRaw = String(tp.winner_side || tp.winnerSide || '').toUpperCase();
      const winnerSide = sideRaw === 'CT' || sideRaw === 'T' ? sideRaw : null;
      const calloutRaw = tp.bomb_plant_callout || tp.callout || '';
      const scoreTransition = tp.score_before && tp.score_after
        ? `${clean(tp.score_before, 20)}→${clean(tp.score_after, 20)}`
        : null;
      return {
        roundNumber: Math.round(num(tp.round_number ?? tp.roundNumber)),
        winnerSide,
        reason: clean(resolvedReason, 180),
        swingScore: numOrNull(tp.swing_score ?? tp.swingScore),
        callout: calloutRaw ? clean(calloutRaw, 80) : null,
        scoreTransition,
      };
    });

  const buildSideSummary = (rawSide) => {
    if (!rawSide || typeof rawSide !== 'object') return null;
    const rounds = Math.round(num(rawSide.rounds ?? rawSide.rounds_played));
    if (rounds <= 0) return null;
    const roundsWon = rawSide.roundsWon != null
      ? Math.round(num(rawSide.roundsWon))
      : (rawSide.rounds_won != null ? Math.round(num(rawSide.rounds_won)) : null);
    const sideAdr = rawSide.adr != null && Number.isFinite(Number(rawSide.adr)) ? Math.round(Number(rawSide.adr) * 10) / 10 : null;
    const sideKills = rawSide.kills != null ? Math.round(num(rawSide.kills)) : null;
    const sideDeaths = rawSide.deaths != null ? Math.round(num(rawSide.deaths)) : null;
    const sideKd = rawSide.kd != null && Number.isFinite(Number(rawSide.kd))
      ? Math.round(Number(rawSide.kd) * 100) / 100
      : (sideKills != null && sideDeaths != null && sideDeaths > 0 ? Math.round((sideKills / sideDeaths) * 100) / 100 : null);
    const winPct = roundsWon != null ? Math.round((roundsWon / rounds) * 100) : null;
    return { rounds, roundsWon, adr: sideAdr, kills: sideKills, deaths: sideDeaths, kd: sideKd, winPct };
  };

  const ctSplit = hasDemo ? buildSideSummary(pm?.ct || ovPlayer?.side_splits?.CT || null) : null;
  const tSplit = hasDemo ? buildSideSummary(pm?.t || ovPlayer?.side_splits?.T || null) : null;
  const sideSplits = (ctSplit || tSplit) ? { ct: ctSplit, t: tSplit, reliable: demoReliable } : null;

  const topWeaponRaw = hasDemo && Array.isArray(pm?.aimAndWeapons?.topKillWeapons) ? pm.aimAndWeapons.topKillWeapons[0] : null;
  const topWeapon = topWeaponRaw && (topWeaponRaw.weapon || topWeaponRaw.name)
    ? {
        name: clean(topWeaponRaw.weapon || topWeaponRaw.name, 40),
        kills: Math.round(num(topWeaponRaw.kills ?? topWeaponRaw.count)),
        hsPct: topWeaponRaw.hsPct != null ? Math.round(num(topWeaponRaw.hsPct)) : (topWeaponRaw.hs_percent != null ? Math.round(num(topWeaponRaw.hs_percent)) : null),
      }
    : null;

  const pickTopHotspot = (arr) => {
    if (!Array.isArray(arr) || !arr.length) return null;
    const sorted = arr
      .map((item) => ({
        zone: clean(item?.display_zone || item?.zone || item?.callout || item?.area || '', 60),
        count: Math.round(num(item?.count ?? item?.value ?? item?.kills ?? item?.deaths)),
      }))
      .filter((item) => item.zone && item.count > 0)
      .sort((a, b) => b.count - a.count);
    return sorted[0] || null;
  };
  const hotspotContainer = ovPlayer?.tactical_metrics?.radar_hotspots || pm?.tactical_metrics?.radar_hotspots || null;
  const deathHotspot = hasDemo ? pickTopHotspot(hotspotContainer?.deaths) : null;
  const killHotspot = hasDemo ? pickTopHotspot(hotspotContainer?.kills) : null;

  const openingKills = hasDemo ? numOrNull(pm?.openingDuels?.kills ?? ovStats?.opening_kills ?? ovPlayer?.tactical_metrics?.opening_kills) : null;
  const openingDeaths = hasDemo ? numOrNull(pm?.openingDuels?.deaths ?? ovStats?.opening_deaths ?? ovPlayer?.tactical_metrics?.opening_deaths) : null;
  const openingDuels = (openingKills != null && openingDeaths != null && (openingKills + openingDeaths) > 0)
    ? {
        kills: Math.round(openingKills),
        deaths: Math.round(openingDeaths),
        winPct: Math.round((openingKills / (openingKills + openingDeaths)) * 100),
      }
    : null;

  const resultLabel = isEn
    ? (result === 'W' ? 'Win' : result === 'L' ? 'Loss' : 'Draw')
    : (result === 'W' ? 'برد' : result === 'L' ? 'باخت' : 'تساوی');

  const hsDisplay = hs != null ? `${hs}%` : '—';
  const discordLines = isEn
    ? [
        `**MatchMind CS2 — Match Recap | ${mapLabel}**`,
        `${resultLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode.toUpperCase()}`,
        '',
        `Scoreboard: **${kills}/${deaths}/${assists}** (K/D ${kd.toFixed(2)}) | ADR **${adr}** | HS **${hsDisplay}** | Score **${score10.toFixed(2)}/10**`,
        `Utility: **${ef} EF** · **${ud} UD** · MVP **${mvp}**`,
      ]
    : [
        `**MatchMind CS2 — گزارش بازی | ${mapLabel}**`,
        `${resultLabel} (${s1}:${s2})${dateLabel ? ` · ${dateLabel}` : ''} · ${mode.toUpperCase()}`,
        '',
        `اسکوربورد: **${kills}/${deaths}/${assists}** (K/D ${kd.toFixed(2)}) | ADR **${adr}** | HS **${hsDisplay}** | نمره **${score10.toFixed(2)}/10**`,
        `یوتیلیتی: **${ef} EF** · **${ud} UD** · MVP **${mvp}**`,
      ];

  if (sideSplits && (sideSplits.ct || sideSplits.t)) {
    const parts = [];
    if (sideSplits.ct) {
      parts.push(`CT: ${sideSplits.ct.roundsWon ?? '—'}/${sideSplits.ct.rounds}${sideSplits.ct.adr != null ? ` (ADR ${sideSplits.ct.adr})` : ''}`);
    }
    if (sideSplits.t) {
      parts.push(`T: ${sideSplits.t.roundsWon ?? '—'}/${sideSplits.t.rounds}${sideSplits.t.adr != null ? ` (ADR ${sideSplits.t.adr})` : ''}`);
    }
    discordLines.push(`${isEn ? 'Side Split' : 'عملکرد سایدها'}: ${parts.join(' | ')}`);
  }

  const extraBits = [];
  if (topWeapon) extraBits.push(`${isEn ? 'Top Weapon' : 'سلاح برتر'}: ${topWeapon.name} (${topWeapon.kills}K)`);
  if (deathHotspot) extraBits.push(`${isEn ? 'Top Death Zone' : 'بیشترین مرگ'}: ${deathHotspot.zone} (${deathHotspot.count}×)`);
  if (killHotspot) extraBits.push(`${isEn ? 'Top Kill Zone' : 'بیشترین کیل'}: ${killHotspot.zone} (${killHotspot.count}×)`);
  if (extraBits.length) discordLines.push(extraBits.join(' · '));

  if (turningPoints.length) {
    discordLines.push('', isEn ? '**Turning Points:**' : '**راندهای سرنوشت‌ساز:**');
    turningPoints.forEach((tp) => {
      const sideTag = tp.winnerSide ? ` (${tp.winnerSide})` : '';
      const zoneTag = tp.callout ? ` [${tp.callout}]` : '';
      discordLines.push(isEn
        ? `- R${tp.roundNumber}${sideTag}${zoneTag}: ${tp.reason}`
        : `- راند ${tp.roundNumber}${sideTag}${zoneTag}: ${tp.reason}`);
    });
  } else if (!hasDemo) {
    discordLines.push('', isEn ? '_Scoreboard-only recap (no demo archive linked)._' : '_خلاصه بر پایهٔ اسکوربورد (دمویی لینک نشده است)._');
  }

  let recapVerdictsRes = null;
  if (hasDemo && secondaryDoc && Array.isArray(secondaryDoc.rounds) && secondaryDoc.rounds.length > 0 && typeof evaluateMatchVerdicts === 'function') {
    try {
      recapVerdictsRes = pm?.player_id
        ? evaluatePlayerVerdicts(secondaryDoc, primaryDoc, pm.player_id)
        : evaluateMatchVerdicts(secondaryDoc, primaryDoc);
    } catch {
      recapVerdictsRes = null;
    }
  } else if (hasDemo && primaryDoc?.verdicts && typeof primaryDoc.verdicts === 'object') {
    recapVerdictsRes = primaryDoc.verdicts;
  }
  const roundKeyMoments = typeof buildRecapRoundKeyMoments === 'function' ? buildRecapRoundKeyMoments(recapVerdictsRes, loc) : null;
  if (roundKeyMoments && (roundKeyMoments.mistakes.length || roundKeyMoments.goodPlays.length)) {
    discordLines.push('', isEn ? '**Key Round Takeaways:**' : '**نکات کلیدی راندها:**');
    roundKeyMoments.mistakes.forEach((mk) => {
      const scopeTag = mk.scope === 'team' ? (isEn ? 'Team' : 'تیمی') : (isEn ? 'Individual' : 'فردی');
      const rTag = mk.roundNumber != null ? (isEn ? `R${mk.roundNumber}` : `راند ${mk.roundNumber}`) : '';
      const zTag = mk.callout ? ` [${mk.callout}]` : '';
      discordLines.push(`- ${isEn ? 'Fix' : 'اصلاح'} (${scopeTag}${rTag ? ` · ${rTag}` : ''})${zTag}: ${mk.summary}`);
    });
    roundKeyMoments.goodPlays.forEach((gp) => {
      const scopeTag = gp.scope === 'team' ? (isEn ? 'Team' : 'تیمی') : (isEn ? 'Individual' : 'فردی');
      const rTag = gp.roundNumber != null ? (isEn ? `R${gp.roundNumber}` : `راند ${gp.roundNumber}`) : '';
      const zTag = gp.callout ? ` [${gp.callout}]` : '';
      discordLines.push(`- ${isEn ? 'Repeat' : 'تکرار'} (${scopeTag}${rTag ? ` · ${rTag}` : ''})${zTag}: ${gp.summary}`);
    });
  }

  const rawHgSingle = hasDemo
    ? (pm?.aimAndWeapons?.hitgroupBreakdown || pm?.tacticalMetrics?.hitgroup_breakdown || ovPlayer?.tactical_metrics?.hitgroup_breakdown || null)
    : null;
  const hitgroupBreakdown = hasDemo && rawHgSingle
    ? (typeof normalizeHitgroupBreakdownV4 === 'function' ? normalizeHitgroupBreakdownV4(rawHgSingle) : rawHgSingle)
    : null;
  const rawAimSingle = hasDemo
    ? (pm?.aimAndWeapons?.aimMechanics || pm?.tacticalMetrics?.aim_mechanics || ovPlayer?.tactical_metrics?.aim_mechanics || null)
    : null;
  const aimMechanics = hasDemo && rawAimSingle
    ? (typeof normalizeAimMechanicsV4 === 'function' ? normalizeAimMechanicsV4(rawAimSingle, hitgroupBreakdown) : rawAimSingle)
    : null;
  const rawMatchRatingSingle = hasDemo
    ? (ovPlayer?.match_rating || pm?.matchRating || pm?.match_rating || null)
    : null;
  const matchRating = hasDemo && rawMatchRatingSingle
    ? (typeof normalizeMatchRatingV5 === 'function' ? normalizeMatchRatingV5(rawMatchRatingSingle) : rawMatchRatingSingle)
    : null;

  const resolvedRecapEngineVersion = String(
    recapVerdictsRes?.verdict_engine_version ||
    (typeof VERDICT_ENGINE_VERSION === 'string' ? VERDICT_ENGINE_VERSION : '7.0.0')
  );

  return {
    matchId: String(m.id || ''),
    mapLabel,
    mode,
    source,
    result,
    resultLabel,
    team1Score: s1,
    team2Score: s2,
    date: dateIso,
    dateLabel,
    hasDemo,
    demoReliable,
    verdictEngineVersion: resolvedRecapEngineVersion,
    verdict_engine_version: resolvedRecapEngineVersion,
    stats: { kills, deaths, assists, damage, adr, hs, ef, ud, mvp, kd, score10 },
    sideSplits,
    turningPoints,
    topWeapon,
    deathHotspot,
    killHotspot,
    openingDuels,
    hitgroupBreakdown,
    aimMechanics,
    matchRating,
    roundKeyMoments,
    discordText: discordLines.join('\n'),
  };
}

export function buildInstantDemoCoachReport({
  primaryDoc = null,
  secondaryDoc = null,
  reportDoc = null,
  match = null,
  player = null,
  calibration = null,
  steamId = '',
  steamPlayerName = '',
  goalEvaluation = null,
  locale = 'fa',
} = {}) {
  const loc = normalizeServerLocale(locale);
  const isEn = loc === 'en';
  const m = match && typeof match === 'object' ? match : {};
  const stats = m.stats && typeof m.stats === 'object' ? m.stats : {};
  const cleanSid = clean(steamId || m.steamId || player?.steamId64 || '', 40);
  const cleanSteamName = clean(steamPlayerName || m.steamPlayerName || player?.name || '', 60);

  let insights = null;
  let pm = null;
  if (primaryDoc && typeof primaryDoc === 'object') {
    try {
      const targetQuery = cleanSid || cleanSteamName || '';
      insights = computeDossierCoachingInsights(primaryDoc, [player].filter(Boolean), [], targetQuery, secondaryDoc, reportDoc, loc);
      pm = resolvePersonalMetricsFromInsights(
        insights,
        primaryDoc,
        { ...(player || {}), steamId: cleanSid, steamPlayerName: cleanSteamName },
        { ...m, steamId: cleanSid, steamPlayerName: cleanSteamName, stats },
        reportDoc
      );
    } catch {
      insights = null;
      pm = null;
    }
  }

  const ovPlayer = primaryDoc && Array.isArray(primaryDoc.players)
    ? primaryDoc.players.find((p) => {
        if (pm && String(p.player_id) === String(pm.player_id)) return true;
        if (cleanSid && (String(p.steamid || '').trim() === cleanSid || String(p.player_id || '').replace(/^steam:/, '') === cleanSid)) return true;
        return cleanSteamName && String(p.display_name || '').toLowerCase() === cleanSteamName.toLowerCase();
      }) || null
    : null;
  const ovStats = ovPlayer?.stats || ovPlayer?.aggregates || null;
  const ovHsPct = ovStats?.hs_percent != null
    ? Number(ovStats.hs_percent)
    : (num(ovStats?.kills) > 0 && ovStats?.headshot_kills != null
        ? Math.round((num(ovStats.headshot_kills) / num(ovStats.kills)) * 100)
        : null);

  const kills = stats.kills != null ? num(stats.kills) : num(pm?.agg?.kills ?? ovStats?.kills);
  const deaths = stats.deaths != null ? num(stats.deaths) : num(pm?.agg?.deaths ?? ovStats?.deaths);
  const assists = stats.assists != null ? num(stats.assists) : num(pm?.agg?.assists ?? ovStats?.assists);
  const adr = Math.round((stats.adr != null ? num(stats.adr) : num(pm?.agg?.adr ?? ovStats?.adr)) * 10) / 10;
  const rawHsCandidate = stats.hs != null ? numOrNull(stats.hs) : (pm?.agg ? numOrNull(pm.agg.hs_percent) : numOrNull(ovHsPct));
  const hsPct = kills > 0 && rawHsCandidate != null
    ? Math.min(100, Math.max(0, Math.round(rawHsCandidate)))
    : null;
  const utilityDamage = Math.round(stats.ud != null ? num(stats.ud) : num(pm?.agg?.utility_damage ?? ovStats?.utility_damage));
  const enemiesFlashed = Math.round(stats.ef != null ? num(stats.ef) : num(pm?.flashAudit?.enemyBlinds ?? ovStats?.enemy_blinds ?? ovStats?.enemies_flashed));
  const mvps = Math.round(stats.mvp != null ? num(stats.mvp) : num(pm?.agg?.mvps ?? ovStats?.mvps));
  const kd = Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;

  const s1 = Math.max(0, Math.round(num(m.team1Score)));
  const s2 = Math.max(0, Math.round(num(m.team2Score)));
  const resultCode = String(m.result || (s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T')).toUpperCase();
  const mapLabel = clean(m.mapName || insights?.map_name || primaryDoc?.match?.map_name || 'Mirage', 40).replace(/^de_/, '');

  const kastRaw = pm?.agg?.kast_pct ?? ovStats?.kast_pct ?? ovPlayer?.tactical_metrics?.kast_pct ?? null;
  const kastPct = kastRaw != null && Number.isFinite(Number(kastRaw)) ? Math.round(Number(kastRaw) * 10) / 10 : null;
  const openingKills = pm?.openingDuels?.kills ?? ovStats?.opening_kills ?? ovPlayer?.tactical_metrics?.opening_kills ?? null;
  const openingDeaths = pm?.openingDuels?.deaths ?? ovStats?.opening_deaths ?? ovPlayer?.tactical_metrics?.opening_deaths ?? null;
  const openingWinPct = (openingKills != null && openingDeaths != null && (openingKills + openingDeaths) > 0)
    ? Math.round((openingKills / (openingKills + openingDeaths)) * 100)
    : null;
  const clutchesWon = pm?.agg?.clutches_won ?? ovPlayer?.tactical_metrics?.clutches?.wins ?? ovPlayer?.tactical_metrics?.clutches_won ?? null;
  const clutchesFaced = ovPlayer?.tactical_metrics?.clutches?.attempts ?? ovPlayer?.tactical_metrics?.clutches_faced ?? null;
  const earlyDeathsUnder20s = ovPlayer?.tactical_metrics?.early_deaths_under_20s ?? null;
  const untradedDeathPct = pm?.trades?.untradedDeathPct ?? null;

  const ctRaw = pm?.ct || null;
  const tRaw = pm?.t || null;
  const ctSplit = ctRaw && Number(ctRaw.rounds) > 0
    ? { rounds: Number(ctRaw.rounds), wins: ctRaw.roundsWon ?? null, adr: ctRaw.adr ?? null, kd: ctRaw.kd ?? null, winPct: (ctRaw.roundsWon != null && ctRaw.rounds > 0) ? Math.round((ctRaw.roundsWon / ctRaw.rounds) * 100) : null }
    : null;
  const tSplit = tRaw && Number(tRaw.rounds) > 0
    ? { rounds: Number(tRaw.rounds), wins: tRaw.roundsWon ?? null, adr: tRaw.adr ?? null, kd: tRaw.kd ?? null, winPct: (tRaw.roundsWon != null && tRaw.rounds > 0) ? Math.round((tRaw.roundsWon / tRaw.rounds) * 100) : null }
    : null;

  const topWeaponObj = Array.isArray(pm?.aimAndWeapons?.topKillWeapons) && pm.aimAndWeapons.topKillWeapons[0]
    ? pm.aimAndWeapons.topKillWeapons[0]
    : null;
  const deathHotspotArr = Array.isArray(ovPlayer?.tactical_metrics?.radar_hotspots?.deaths)
    ? ovPlayer.tactical_metrics.radar_hotspots.deaths
    : [];
  const topDeathZone = deathHotspotArr.length
    ? [...deathHotspotArr].sort((a, b) => num(b.count) - num(a.count))[0]
    : null;
  const turningPointsRaw = Array.isArray(primaryDoc?.tactical_metrics?.turning_points) && primaryDoc.tactical_metrics.turning_points.length
    ? primaryDoc.tactical_metrics.turning_points
    : (Array.isArray(primaryDoc?.turning_points) && primaryDoc.turning_points.length
        ? primaryDoc.turning_points
        : (Array.isArray(insights?.turning_points) ? insights.turning_points : []));
  const turningPoints = turningPointsRaw.slice(0, 2).map((tp) => ({
    round: Number(tp.round_number || tp.roundNumber || 0),
    reasons: Array.isArray(tp.reasons) ? tp.reasons.slice(0, 2) : (tp.reason ? [clean(tp.reason, 120)] : []),
    deltaScore: tp.score_after && tp.score_before
      ? `${tp.score_before}->${tp.score_after}`
      : (tp.winner_side ? `${tp.winner_side}${tp.reason ? ` · ${clean(tp.reason, 60)}` : ''}` : clean(tp.reason || '', 80)),
  }));

  const _sanitizeCalibFn =
    typeof _insightsHandlers !== 'undefined' && typeof _insightsHandlers.sanitizePlayerCalibrationContext === 'function'
      ? _insightsHandlers.sanitizePlayerCalibrationContext
      : (typeof sanitizePlayerCalibrationContext === 'function' ? sanitizePlayerCalibrationContext : null);
  const _computeBenchFn =
    typeof _insightsHandlers !== 'undefined' && typeof _insightsHandlers.computeRankBenchmarkComparison === 'function'
      ? _insightsHandlers.computeRankBenchmarkComparison
      : (typeof computeRankBenchmarkComparison === 'function' ? computeRankBenchmarkComparison : null);

  const safeCalib = calibration ? ((_sanitizeCalibFn ? _sanitizeCalibFn(calibration) : null) || calibration) : null;
  const bench = _computeBenchFn
    ? _computeBenchFn({
        calibration: safeCalib,
        personalMatches: [{ ...m, mapName: mapLabel, stats: { kills, deaths, assists, adr, hs: hsPct, ud: utilityDamage, ef: enemiesFlashed, mvp: mvps } }],
        statsSummary: { games: 1, adrAvg: adr, kd, hsPct, udPerGame: utilityDamage },
        locale: loc,
      })
    : null;
  const rankKeys = new Set(['adr', 'kd_ratio', 'headshot_pct', 'utility_dmg_per_game']);
  const rankMetrics = (bench?.metrics || [])
    .filter((item) => rankKeys.has(item.key) && item.status !== 'insufficient_data')
    .map((item) => ({
      key: item.key,
      playerValue: item.playerValue,
      currentTierTarget: item.currentTierTarget,
      nextTierTarget: item.nextTierTarget,
      deltaCurrent: item.deltaCurrent,
      deltaNext: item.deltaNext,
      status: item.status,
      unit: item.unit,
    }));

  const strengths = [];
  const fixes = [];

  const adrBench = rankMetrics.find((x) => x.key === 'adr');
  const kdBench = rankMetrics.find((x) => x.key === 'kd_ratio');
  const udBench = rankMetrics.find((x) => x.key === 'utility_dmg_per_game');

  if (adrBench && (adrBench.status === 'above_next_tier' || adrBench.status === 'above_tier')) {
    strengths.push(isEn
      ? `Strong damage output (${adr} ADR, above your ${bench.currentTierLabel} target of ${adrBench.currentTierTarget}).`
      : `تأثیرگذاری بالای دمیج (${adr} ADR؛ بالاتر از معیار ${bench.currentTierLabel} یعنی ${adrBench.currentTierTarget}).`);
  } else if (adrBench && adrBench.status === 'below_tier') {
    fixes.push(isEn
      ? `Raise fight involvement: ${adr} ADR trailed your ${bench.currentTierLabel} target (${adrBench.currentTierTarget}) by ${Math.abs(adrBench.deltaCurrent)}.`
      : `درگیری و دمیج بیشتری بگیرید: ADR شما (${adr}) به اندازهٔ ${Math.abs(adrBench.deltaCurrent)} پایین‌تر از معیار ${bench.currentTierLabel} (${adrBench.currentTierTarget}) بود.`);
  }

  if (kdBench && (kdBench.status === 'above_next_tier' || kdBench.status === 'above_tier')) {
    strengths.push(isEn
      ? `Positive duel conversion (${kills}/${deaths}, ${kd.toFixed(2)} K/D).`
      : `تبادل دوئل مثبت در طول مسابقه (${kills}/${deaths} با K/D برابر ${kd.toFixed(2)}).`);
  } else if (kdBench && kdBench.status === 'below_tier' && deaths > kills) {
    fixes.push(isEn
      ? `Cut isolated deaths (${kills}/${deaths}, ${kd.toFixed(2)} K/D vs ${kdBench.currentTierTarget} rank target).`
      : `کاهش مرگ‌های بدون جبران: نسبت ${kd.toFixed(2)} K/D (${kills}/${deaths}) پایین‌تر از هدف رنک (${kdBench.currentTierTarget}) بود.`);
  }

  if (kastPct !== null && kastPct >= 74) {
    strengths.push(isEn
      ? `Consistent round impact with ${kastPct}% KAST.`
      : `پایداری بالا در راندها با ثبت ${kastPct}% KAST.`);
  }
  if (openingKills !== null && openingDeaths !== null && openingKills >= 3 && (openingWinPct === null || openingWinPct >= 55)) {
    strengths.push(isEn
      ? `Impactful entry duels (${openingKills} opening kills${openingWinPct !== null ? `, ${openingWinPct}% win rate` : ''}).`
      : `شروع تهاجمی و موفق راندها (${openingKills} اوپنینگ کیل${openingWinPct !== null ? ` با نرخ برد ${openingWinPct}%` : ''}).`);
  }

  if (earlyDeathsUnder20s !== null && earlyDeathsUnder20s >= 2) {
    fixes.push(isEn
      ? `Avoid predictable early peeks: ${earlyDeathsUnder20s} deaths happened in the first 20s of rounds.`
      : `جلوگیری از پیک‌های تکراری اول راند: ${earlyDeathsUnder20s} مرگ در ۲۰ ثانیهٔ نخست راند ثبت شد.`);
  }
  if (topDeathZone && num(topDeathZone.count) >= 2 && (topDeathZone.area_callout || topDeathZone.zone)) {
    const zName = String(topDeathZone.area_callout || topDeathZone.zone);
    fixes.push(isEn
      ? `Review positioning at ${zName}: ${topDeathZone.count} deaths clustered in this zone (check 2D Radar below).`
      : `بازبینی پوزیشن در ${zName}: ${topDeathZone.count} مرگ شما در این زون تکرار شده است (روی رادار زیر کلیک کنید).`);
  }
  if (udBench && udBench.status === 'below_tier') {
    fixes.push(isEn
      ? `Boost utility impact: ${utilityDamage} UD vs ${udBench.currentTierTarget} expected at your rank.`
      : `استفادهٔ هدفمندتر از نارنجک و مولوتوف: دمیج یوتیلیتی ${utilityDamage} پایین‌تر از معیار رنک (${udBench.currentTierTarget}) بود.`);
  } else if (untradedDeathPct !== null && untradedDeathPct >= 58) {
    fixes.push(isEn
      ? `Play closer to teammates for refrags (${untradedDeathPct}% of deaths went untraded).`
      : `هماهنگی نزدیک‌تر با هم‌تیمی برای ترید کیل (${untradedDeathPct}% از مرگ‌ها بدون ترید ماند).`);
  }
  if (ctSplit && tSplit && Math.abs(ctSplit.adr - tSplit.adr) >= 22) {
    const weakerSide = ctSplit.adr < tSplit.adr ? 'CT' : 'T';
    const weakAdr = weakerSide === 'CT' ? ctSplit.adr : tSplit.adr;
    const strongAdr = weakerSide === 'CT' ? tSplit.adr : ctSplit.adr;
    fixes.push(isEn
      ? `Balance ${weakerSide}-side impact (${weakAdr} ADR vs ${strongAdr} on ${weakerSide === 'CT' ? 'T' : 'CT'}).`
      : `تقویت عملکرد در سمت ${weakerSide} (${weakAdr} ADR در برابر ${strongAdr} در سمت مقابل).`);
  }

  if (!strengths.length) {
    strengths.push(isEn
      ? `Match telemetry (${kills}/${deaths}/${assists}, ${adr} ADR) archived cleanly to Google Drive.`
      : `آمار کامل مسابقه (${kills}/${deaths}/${assists} و ${adr} ADR) با موفقیت در گوگل درایو ثبت شد.`);
  }
  if (!fixes.length) {
    fixes.push(isEn
      ? `Focus on raising consistency toward ${bench?.nextTierLabel || 'next tier'} targets across your next 3 matches.`
      : `تمرکز روی تثبیت آمار در سطح ${bench?.nextTierLabel || 'رنک بالاتر'} در ۳ بازی آینده.`);
  }

  let suggestedGoal = null;
  if (earlyDeathsUnder20s !== null && earlyDeathsUnder20s >= 2) {
    suggestedGoal = {
      metricKey: 'deaths',
      targetValue: Math.max(8, deaths - 2),
      text: isEn
        ? `Cut early peeks on ${mapLabel} and finish under ${Math.max(8, deaths - 2)} deaths`
        : `حذف پیک‌های ۲۰ ثانیهٔ اول در ${mapLabel} و پایان بازی با کمتر از ${Math.max(8, deaths - 2)} مرگ`,
    };
  } else if (udBench && udBench.status === 'below_tier') {
    suggestedGoal = {
      metricKey: 'ud',
      targetValue: Math.round(udBench.currentTierTarget),
      text: isEn
        ? `Hit at least ${Math.round(udBench.currentTierTarget)} Utility Damage in next match`
        : `رسیدن به حداقل ${Math.round(udBench.currentTierTarget)} دمیج یوتیلیتی در بازی بعدی`,
    };
  } else if (adrBench && adrBench.status === 'below_tier') {
    suggestedGoal = {
      metricKey: 'adr',
      targetValue: Math.round(adrBench.currentTierTarget),
      text: isEn
        ? `Reach ${Math.round(adrBench.currentTierTarget)}+ ADR on ${mapLabel} / next match`
        : `ثبت حداقل ${Math.round(adrBench.currentTierTarget)} ADR در بازی بعدی`,
    };
  } else {
    const nextAdr = Math.max(Math.round(adr + 5), Math.round(adrBench?.nextTierTarget || 85));
    suggestedGoal = {
      metricKey: 'adr',
      targetValue: nextAdr,
      text: isEn
        ? `Push pace toward ${nextAdr} ADR for ${bench?.nextTierLabel || 'higher rank'}`
        : `هدف‌گذاری ${nextAdr} ADR برای نزدیک‌شدن به سطح ${bench?.nextTierLabel || 'رنک بالاتر'}`,
    };
  }

  const verdictHeadline = resultCode === 'W'
    ? (isEn ? `Victory on ${mapLabel} (${s1}:${s2})` : `برد در ${mapLabel} (${s1} : ${s2})`)
    : resultCode === 'L'
      ? (isEn ? `Loss on ${mapLabel} (${s1}:${s2})` : `باخت در ${mapLabel} (${s1} : ${s2})`)
      : (isEn ? `Draw on ${mapLabel} (${s1}:${s2})` : `تساوی در ${mapLabel} (${s1} : ${s2})`);

  const verdictSummary = isEn
    ? `You posted ${kills}/${deaths}/${assists} (${kd.toFixed(2)} K/D, ${adr} ADR${kastPct !== null ? `, ${kastPct}% KAST` : ''}) benchmarked against ${bench?.currentTierLabel || 'your rank'}.`
    : `عملکرد شما با ${kills}/${deaths}/${assists} (${kd.toFixed(2)} K/D و ${adr} ADR${kastPct !== null ? ` و ${kastPct}% KAST` : ''}) در برابر معیار ${bench?.currentTierLabel || 'رنک فعلی'} بررسی شد.`;

  const rawBestRound = pm?.notableRounds?.bestRounds?.[0] || null;
  const rawCostlyRound = pm?.notableRounds?.costlyRounds?.[0] || null;
  const bestRoundOut = rawBestRound
    ? {
        round: Number(rawBestRound.roundNumber ?? rawBestRound.round ?? 0),
        side: rawBestRound.side || '',
        kills: num(rawBestRound.kills),
        damage: num(rawBestRound.damage),
      }
    : null;
  const costlyRoundOut = rawCostlyRound
    ? {
        round: Number(rawCostlyRound.roundNumber ?? rawCostlyRound.round ?? 0),
        side: rawCostlyRound.side || '',
        summary: rawCostlyRound.summary || (
          rawCostlyRound.openingDeath
            ? (isEn ? 'Opening death without impact' : 'مرگ اوپنینگ بدون جبران')
            : (num(rawCostlyRound.teamBlindsInRound) > 0
                ? (isEn ? `Team blind (${rawCostlyRound.teamBlindsInRound})` : `فلش هم‌تیمی (${rawCostlyRound.teamBlindsInRound})`)
                : `${num(rawCostlyRound.kills)}K / ${num(rawCostlyRound.deaths)}D`)
        ),
      }
    : null;

  const instantHitgroup = normalizeHitgroupBreakdownV4(
    pm?.aimAndWeapons?.hitgroupBreakdown || pm?.tacticalMetrics?.hitgroup_breakdown || ovPlayer?.tactical_metrics?.hitgroup_breakdown || null
  );
  const instantAimMechanics = normalizeAimMechanicsV4(
    pm?.aimAndWeapons?.aimMechanics || pm?.tacticalMetrics?.aim_mechanics || ovPlayer?.tactical_metrics?.aim_mechanics || null,
    instantHitgroup
  );
  const instantMatchRating = normalizeMatchRatingV5(
    ovPlayer?.match_rating || pm?.matchRating || pm?.match_rating || null
  );

  let instantVerdictsRes = null;
  if (secondaryDoc && Array.isArray(secondaryDoc.rounds) && secondaryDoc.rounds.length > 0 && typeof evaluateMatchVerdicts === 'function') {
    try {
      instantVerdictsRes = pm?.player_id
        ? evaluatePlayerVerdicts(secondaryDoc, primaryDoc, pm.player_id)
        : evaluateMatchVerdicts(secondaryDoc, primaryDoc);
    } catch {
      instantVerdictsRes = null;
    }
  }
  const instantRoundKeyMoments = typeof buildRecapRoundKeyMoments === 'function' ? buildRecapRoundKeyMoments(instantVerdictsRes, loc) : null;
  if (instantRoundKeyMoments?.goodPlays?.length && strengths.length < 3) {
    const gp = instantRoundKeyMoments.goodPlays[0];
    strengths.push(isEn
      ? `${gp.roundNumber != null ? `R${gp.roundNumber}: ` : ''}${gp.summary}`
      : `${gp.roundNumber != null ? `راند ${gp.roundNumber}: ` : ''}${gp.summary}`);
  }
  if (instantRoundKeyMoments?.mistakes?.length && fixes.length < 3) {
    const mk = instantRoundKeyMoments.mistakes[0];
    fixes.push(isEn
      ? `${mk.roundNumber != null ? `R${mk.roundNumber}: ` : ''}${mk.summary}`
      : `${mk.roundNumber != null ? `راند ${mk.roundNumber}: ` : ''}${mk.summary}`);
  }

  return {
    locale: loc,
    geminiCallsUsed: 0,
    mapName: mapLabel,
    result: resultCode,
    score1: s1,
    score2: s2,
    verdictHeadline,
    verdictSummary,
    kpis: {
      kills,
      deaths,
      assists,
      kd,
      adr,
      hsPct,
      utilityDamage,
      enemiesFlashed,
      mvps,
      kastPct,
      openingKills,
      openingDeaths,
      openingWinPct,
      clutchesWon,
      clutchesFaced,
      earlyDeathsUnder20s,
      untradedDeathPct,
    },
    sideSplits: { ct: ctSplit, t: tSplit },
    rankSnapshot: {
      currentTierLabel: bench?.currentTierLabel || '',
      nextTierLabel: bench?.nextTierLabel || '',
      isTopTier: Boolean(bench?.isTopTier),
      metrics: rankMetrics,
    },
    strengths: strengths.slice(0, 3),
    fixes: fixes.slice(0, 3),
    highlights: {
      topWeapon: topWeaponObj ? { weapon: topWeaponObj.weapon, kills: topWeaponObj.kills, hsPct: topWeaponObj.hsPct } : null,
      deathHotspot: topDeathZone ? { zone: String(topDeathZone.area_callout || topDeathZone.zone || ''), count: num(topDeathZone.count) } : null,
      bestRound: bestRoundOut && bestRoundOut.round > 0 ? bestRoundOut : null,
      costlyRound: costlyRoundOut && costlyRoundOut.round > 0 ? costlyRoundOut : null,
      turningPoints,
    },
    hitgroupBreakdown: instantHitgroup,
    aimMechanics: instantAimMechanics,
    matchRating: instantMatchRating,
    roundKeyMoments: instantRoundKeyMoments,
    verdictsSummary: instantVerdictsRes?.summary || null,
    suggestedGoal,
    goalEvaluation: goalEvaluation || null,
  };
}
