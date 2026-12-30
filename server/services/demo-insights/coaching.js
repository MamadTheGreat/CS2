/* Demo Insights — Player Coaching Signals & Dossier Coaching Analytics */
import { normalizeServerLocale } from '../../locales/registry.js';
import { num, numOrNull } from '../sheets-store.js';
import { verifyAiPairConsistency } from '../demo-pipeline.js';
import {
  buildDossierPlayerLookup,
  matchDossierPlayer,
  resolveDossierActorLabel,
  CS2_ROUND_END_REASON_LABELS,
  normalizeReasonLabel,
  cleanWeaponSlug,
  classifyUtilityWeapon,
  isBallisticWeaponSlug,
  classifyHitgroupBucket,
  resolveDossierTeamRoster,
  normalizeCalloutHotspots,
  aggregateCalloutHotspots,
  normalizeClutchSummaryV2,
  normalizeMultiKillRoundsV2,
  normalizePlayerSideStatsV2,
  normalizePlayerWeaponStatsV2,
  normalizeTeamEconomySummaryV2,
  normalizeHitgroupBreakdownV4,
  normalizeAimMechanicsV4,
  calcHsPercentNullSafe,
  calcAdrNullSafe,
  calcKdNullSafe,
  calcKastPercentNullSafe,
  calcOpeningDuelSummaryNullSafe,
  isValidOpeningKillEvent,
  calcTradeSummaryNullSafe,
} from './normalizers.js';
import { evaluateMatchVerdicts } from './mistakes.js';

export function buildPlayerCoachingSignals(pm, precomputedEntry = null, roundDataReliable = true, playerVerdicts = null) {
  if (!pm || typeof pm !== 'object') return null;
  const strengths = [];
  const weaknesses = [];
  const excluded = [];

  const recordExcluded = (metric, reason) => {
    if (excluded.length < 12) excluded.push({ metric, reason });
  };
  const pushStrength = (sig) => {
    if (sig.denominator == null || sig.denominator <= 0 || sig.value == null || !Number.isFinite(Number(sig.value))) {
      recordExcluded(sig.metric, 'zero_denominator_or_null');
      return;
    }
    strengths.push(sig);
  };
  const pushWeakness = (sig) => {
    if (sig.denominator == null || sig.denominator <= 0 || sig.value == null || !Number.isFinite(Number(sig.value))) {
      recordExcluded(sig.metric, 'zero_denominator_or_null');
      return;
    }
    weaknesses.push(sig);
  };

  // Respect precomputed coaching_metrics exclusions if available
  const preMetrics = Array.isArray(precomputedEntry?.metrics) ? precomputedEntry.metrics : [];
  preMetrics.forEach((m) => {
    if (!m || m.eligible_for_coaching !== false) return;
    const reason = m.denominator == null || m.denominator <= 0
      ? 'zero_denominator'
      : (m.status === 'unavailable' ? 'unavailable' : 'small_sample');
    recordExcluded(m.name, reason);
  });

  const rounds = numOrNull(pm.agg?.rounds_played);
  const deaths = numOrNull(pm.agg?.deaths);
  const kills = numOrNull(pm.agg?.kills);
  const adr = numOrNull(pm.agg?.adr);
  const kd = numOrNull(pm.agg?.kd);
  const kast = numOrNull(pm.agg?.kast_pct);

  // 1. Impact / ADR
  if (rounds != null && rounds >= 5 && adr != null) {
    const conf = rounds >= 18 ? 'high' : (rounds >= 10 ? 'moderate' : 'low');
    if (adr >= 85) {
      pushStrength({ metric: 'damage_per_round', side_scope: 'overall', value: adr, unit: 'per_round', numerator: Math.round(adr * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (adr - 75) / 10, label_fa: `اثرگذاری بالای دمیج (${adr} ADR در ${rounds} راند)` });
    } else if (adr <= 62) {
      pushWeakness({ metric: 'damage_per_round', side_scope: 'overall', value: adr, unit: 'per_round', numerator: Math.round(adr * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (75 - adr) / 10, label_fa: `دمیج پایین در راندها (${adr} ADR در ${rounds} راند)` });
    }
  } else {
    recordExcluded('damage_per_round', rounds == null || rounds <= 0 ? 'zero_denominator' : 'small_sample');
  }

  // 2. K/D ratio (strictly deaths > 0 && >= 3)
  if (deaths != null && deaths >= 3 && kills != null && kd != null) {
    const conf = deaths >= 12 ? 'high' : (deaths >= 8 ? 'moderate' : 'low');
    if (kd >= 1.25) {
      pushStrength({ metric: 'kd_ratio', side_scope: 'overall', value: kd, unit: 'ratio', numerator: kills, denominator: deaths, sample_size: deaths, confidence: conf, score: (kd - 1) * 3, label_fa: `نسبت K/D قوی (${kd} با ${kills}/${deaths})` });
    } else if (kd <= 0.80) {
      pushWeakness({ metric: 'kd_ratio', side_scope: 'overall', value: kd, unit: 'ratio', numerator: kills, denominator: deaths, sample_size: deaths, confidence: conf, score: (1 - kd) * 3.2, label_fa: `افت نسبت K/D (${kd} با ${kills}/${deaths})` });
    }
  } else if (deaths === 0 || deaths == null) {
    recordExcluded('kd_ratio', 'zero_denominator');
  } else {
    recordExcluded('kd_ratio', 'small_sample');
  }

  // 3. KAST%
  if (rounds != null && rounds >= 5 && kast != null) {
    const conf = rounds >= 18 ? 'high' : (rounds >= 10 ? 'moderate' : 'low');
    if (kast >= 76) {
      pushStrength({ metric: 'kast_pct', side_scope: 'overall', value: kast, unit: 'percent', numerator: Math.round((kast / 100) * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (kast - 70) / 8, label_fa: `ثبات بالای حضور در راند (${kast}% KAST)` });
    } else if (kast <= 60) {
      pushWeakness({ metric: 'kast_pct', side_scope: 'overall', value: kast, unit: 'percent', numerator: Math.round((kast / 100) * rounds), denominator: rounds, sample_size: rounds, confidence: conf, score: (70 - kast) / 8, label_fa: `راندهای کم‌اثر زیاد (${kast}% KAST)` });
    }
  }

  // 4. CT vs T side imbalance (both sides require >= 4 rounds)
  const ctR = numOrNull(pm.ct?.rounds);
  const tR = numOrNull(pm.t?.rounds);
  const ctAdr = numOrNull(pm.ct?.adr);
  const tAdr = numOrNull(pm.t?.adr);
  if (ctR != null && tR != null && ctR >= 4 && tR >= 4 && ctAdr != null && tAdr != null) {
    const diff = Math.round((ctAdr - tAdr) * 10) / 10;
    const minSample = Math.min(ctR, tR);
    const conf = minSample >= 10 ? 'moderate' : 'low';
    if (Math.abs(diff) >= 18) {
      const strongSide = diff > 0 ? 'CT' : 'T';
      const weakSide = diff > 0 ? 'T' : 'CT';
      const strongAdr = diff > 0 ? ctAdr : tAdr;
      const weakAdr = diff > 0 ? tAdr : ctAdr;
      pushStrength({ metric: `side_adr_${strongSide.toLowerCase()}`, side_scope: strongSide, value: strongAdr, unit: 'per_round', numerator: Math.round(strongAdr * (diff > 0 ? ctR : tR)), denominator: diff > 0 ? ctR : tR, sample_size: diff > 0 ? ctR : tR, confidence: conf, score: Math.abs(diff) / 14, label_fa: `برتری محسوس در ساید ${strongSide} (${strongAdr} در برابر ${weakAdr} ADR)` });
      pushWeakness({ metric: `side_adr_${weakSide.toLowerCase()}`, side_scope: weakSide, value: weakAdr, unit: 'per_round', numerator: Math.round(weakAdr * (diff > 0 ? tR : ctR)), denominator: diff > 0 ? tR : ctR, sample_size: diff > 0 ? tR : ctR, confidence: conf, score: Math.abs(diff) / 12, label_fa: `افت محسوس در ساید ${weakSide} (${weakAdr} در برابر ${strongAdr} ADR)` });
    }
  } else if ((ctR != null && ctR > 0 && ctR < 4) || (tR != null && tR > 0 && tR < 4)) {
    recordExcluded('side_split_adr_gap', 'small_sample');
  }

  // 5. Opening duels
  const ok = numOrNull(pm.openingDuels?.kills);
  const od = numOrNull(pm.openingDuels?.deaths);
  const odTotal = ok != null && od != null ? ok + od : 0;
  if (roundDataReliable && odTotal >= 3) {
    const winPct = Math.round((ok / odTotal) * 100);
    const conf = odTotal >= 10 ? 'moderate' : 'low';
    if (winPct >= 60) {
      pushStrength({ metric: 'opening_duel_win_pct', side_scope: 'overall', value: winPct, unit: 'percent', numerator: ok, denominator: odTotal, sample_size: odTotal, confidence: conf, score: (winPct - 50) / 12, label_fa: `موفقیت خوب در دوئل اول (${ok}/${odTotal} — ${winPct}%)` });
    } else if (winPct <= 40) {
      pushWeakness({ metric: 'opening_duel_win_pct', side_scope: 'overall', value: winPct, unit: 'percent', numerator: ok, denominator: odTotal, sample_size: odTotal, confidence: conf, score: (50 - winPct) / 10, label_fa: `افت در دوئل اول (${ok}/${odTotal} — ${winPct}%)` });
    }
  } else if (!roundDataReliable) {
    recordExcluded('opening_duel_win_pct', 'unreliable_rounds');
  } else if (odTotal === 0) {
    recordExcluded('opening_duel_win_pct', 'zero_denominator');
  }

  // 6. Untraded deaths
  const trDenom = numOrNull(pm.trades?.deathsTotal);
  const utd = numOrNull(pm.trades?.untradedDeaths);
  if (roundDataReliable && trDenom != null && trDenom >= 4 && utd != null) {
    const utdPct = Math.round((utd / trDenom) * 100);
    const conf = trDenom >= 10 ? 'moderate' : 'low';
    if (utdPct >= 65) {
      pushWeakness({ metric: 'untraded_death_pct', side_scope: 'overall', value: utdPct, unit: 'percent', numerator: utd, denominator: trDenom, sample_size: trDenom, confidence: conf, score: (utdPct - 50) / 15, label_fa: `نرخ بالای مرگ بی‌ترید (${utd}/${trDenom} — ${utdPct}%)` });
    } else if (utdPct <= 35) {
      pushStrength({ metric: 'untraded_death_pct', side_scope: 'overall', value: utdPct, unit: 'percent', numerator: utd, denominator: trDenom, sample_size: trDenom, confidence: conf, score: (50 - utdPct) / 15, label_fa: `تریدپذیری خوب مرگ‌ها (فقط ${utdPct}% بی‌ترید)` });
    }
  } else if (trDenom === 0 || trDenom == null) {
    recordExcluded('untraded_death_pct', 'zero_denominator');
  }

  // 7. Clutches (Phase 1 v1.2.0)
  const tac = pm.tacticalMetrics;
  if (tac && tac.status !== 'unavailable' && tac.clutches) {
    const cAtt = numOrNull(tac.clutches.attempts);
    const cWin = numOrNull(tac.clutches.wins);
    if (cAtt != null && cAtt >= 2 && cWin != null) {
      const cPct = Math.round((cWin / cAtt) * 100);
      const conf = cAtt >= 6 ? 'moderate' : 'low';
      if (cPct >= 50) {
        pushStrength({ metric: 'clutch_win_pct', side_scope: 'overall', value: cPct, unit: 'percent', numerator: cWin, denominator: cAtt, sample_size: cAtt, confidence: conf, score: 1.4 + cWin * 0.4, label_fa: `خونسردی در کلاچ (${cWin}/${cAtt} — ${cPct}%)` });
      } else if (cWin === 0 && cAtt >= 3) {
        pushWeakness({ metric: 'clutch_win_pct', side_scope: 'overall', value: 0, unit: 'percent', numerator: 0, denominator: cAtt, sample_size: cAtt, confidence: conf, score: 1.2 + cAtt * 0.25, label_fa: `از دست رفتن موقعیت‌های کلاچ (۰/${cAtt})` });
      }
    } else if (cAtt === 0) {
      recordExcluded('clutch_win_pct', 'zero_denominator');
    }
  }

  // 8. Early deaths under 20s (Phase 1 v1.2.0)
  if (roundDataReliable && tac && tac.status !== 'unavailable' && tac.early_deaths_under_20s != null && deaths != null && deaths >= 4) {
    const ed = num(tac.early_deaths_under_20s);
    const edPct = Math.round((ed / deaths) * 100);
    if (edPct >= 30) {
      pushWeakness({ metric: 'early_death_pct', side_scope: 'overall', value: edPct, unit: 'percent', numerator: ed, denominator: deaths, sample_size: deaths, confidence: deaths >= 10 ? 'moderate' : 'low', score: edPct / 22, label_fa: `مرگ زودهنگام زیر ۲۰ ثانیه (${ed}/${deaths} — ${edPct}%)` });
    }
  }

  // 9. Flash discipline
  const eb = numOrNull(pm.flashAudit?.enemyBlinds) || 0;
  const tb = numOrNull(pm.flashAudit?.teamBlinds) || 0;
  const sb = numOrNull(pm.flashAudit?.selfBlinds) || 0;
  const totalBlinds = eb + tb + sb;
  if (totalBlinds >= 4) {
    const fPct = Math.round(((tb + sb) / totalBlinds) * 100);
    const conf = totalBlinds >= 10 ? 'moderate' : 'low';
    if (fPct >= 40) {
      pushWeakness({ metric: 'friendly_blind_pct', side_scope: 'overall', value: fPct, unit: 'percent', numerator: tb + sb, denominator: totalBlinds, sample_size: totalBlinds, confidence: conf, score: fPct / 25, label_fa: `نسبت بالای فلش روی خودی/هم‌تیمی (${tb + sb}/${totalBlinds} — ${fPct}%)` });
    } else if (fPct <= 10 && eb >= 4) {
      pushStrength({ metric: 'friendly_blind_pct', side_scope: 'overall', value: fPct, unit: 'percent', numerator: tb + sb, denominator: totalBlinds, sample_size: totalBlinds, confidence: conf, score: 1.0, label_fa: `فلش‌های تمیز و مؤثر (${eb} دشمن، فقط ${fPct}% خودی)` });
    }
  }

  // 10. Unused utility on death (Phase 1 v1.2.0)
  const unused = pm.utilityAudit?.unusedOnDeath;
  if (unused && unused.status !== 'unavailable' && unused.deaths_checked != null && unused.deaths_checked >= 4 && unused.total_unused_count != null) {
    const avgUnused = Math.round((unused.total_unused_count / unused.deaths_checked) * 100) / 100;
    if (avgUnused >= 1.5) {
      pushWeakness({ metric: 'unused_utility_per_death', side_scope: 'overall', value: avgUnused, unit: 'per_death', numerator: unused.total_unused_count, denominator: unused.deaths_checked, sample_size: unused.deaths_checked, confidence: unused.deaths_checked >= 10 ? 'moderate' : 'low', score: avgUnused * 0.9, label_fa: `مردن با نارنجک مصرف‌نشده (میانگین ${avgUnused} در هر مرگ)` });
    }
  }

  // 11. Utility damage per round
  const uDmg = numOrNull(pm.agg?.utility_damage);
  if (pm.utilityAudit?.utilityStatus !== 'unavailable' && rounds != null && rounds >= 5 && uDmg != null) {
    const uDmgPr = Math.round((uDmg / rounds) * 10) / 10;
    if (uDmgPr >= 8.0) {
      pushStrength({ metric: 'utility_damage_per_round', side_scope: 'overall', value: uDmgPr, unit: 'damage_per_round', numerator: uDmg, denominator: rounds, sample_size: rounds, confidence: rounds >= 15 ? 'moderate' : 'low', score: uDmgPr / 6, label_fa: `دمیج یوتیلیتی مؤثر (${uDmg} دمیج — ${uDmgPr}/راند)` });
    }
  }

  // 12. Primary weapon precision (Phase 1 v1.2.0)
  const topRifle = (pm.weaponStats?.weapons || []).find((w) => ['rifle', 'pistol'].includes(w.category) && w.kills >= 4 && w.headshot_pct != null);
  if (topRifle && topRifle.headshot_pct >= 55) {
    pushStrength({ metric: `weapon_hs_${topRifle.weapon_id}`, side_scope: 'overall', value: topRifle.headshot_pct, unit: 'percent', numerator: topRifle.headshot_kills, denominator: topRifle.kills, sample_size: topRifle.kills, confidence: topRifle.kills >= 10 ? 'moderate' : 'low', score: (topRifle.headshot_pct - 40) / 20, label_fa: `دقت هدشات بالا با ${topRifle.display_name} (${topRifle.headshot_pct}% از ${topRifle.kills} کیل)` });
  }

  // 13. v4.0 Mechanical aim & counter-strafe signals (strictly null-safe & sample-gated)
  const aim = pm.tacticalMetrics?.aim_mechanics || pm.aimAndWeapons?.aimMechanics || null;
  if (aim && aim.status !== 'unavailable') {
    if (aim.counter_strafe_pct != null && aim.counter_strafe_shots >= 15) {
      const csDen = aim.counter_strafe_shots;
      const csGood = aim.counter_strafe_good_shots != null ? aim.counter_strafe_good_shots : Math.round((aim.counter_strafe_pct / 100) * csDen);
      const csConf = csDen >= 60 ? 'high' : (csDen >= 30 ? 'moderate' : 'low');
      if (aim.counter_strafe_pct >= 82) {
        pushStrength({ metric: 'counter_strafe_pct', side_scope: 'overall', value: aim.counter_strafe_pct, unit: 'percent', numerator: csGood, denominator: csDen, sample_size: csDen, confidence: csConf, score: (aim.counter_strafe_pct - 72) / 10, label_fa: `توقف دقیق هنگام شلیک (${aim.counter_strafe_pct}% در ${csDen} تیر)` });
      } else if (aim.counter_strafe_pct <= 62) {
        pushWeakness({ metric: 'counter_strafe_pct', side_scope: 'overall', value: aim.counter_strafe_pct, unit: 'percent', numerator: csGood, denominator: csDen, sample_size: csDen, confidence: csConf, score: (72 - aim.counter_strafe_pct) / 9, label_fa: `شلیک حین حرکت بالا (${aim.counter_strafe_pct}% Counter-Strafe در ${csDen} تیر)` });
      }
    }
    if (aim.crosshair_placement_deg != null && aim.sample_duels >= 6) {
      const chDuels = aim.sample_duels;
      const chConf = chDuels >= 16 ? 'high' : (chDuels >= 10 ? 'moderate' : 'low');
      if (aim.crosshair_placement_deg <= 5.5) {
        pushStrength({ metric: 'crosshair_placement_deg', side_scope: 'overall', value: aim.crosshair_placement_deg, unit: 'degrees', numerator: Math.round(aim.crosshair_placement_deg * chDuels), denominator: chDuels, sample_size: chDuels, confidence: chConf, score: (7.5 - aim.crosshair_placement_deg) / 1.8, label_fa: `پیش‌نشانه‌گیری تمیز کراس‌هیر (${aim.crosshair_placement_deg}° در ${chDuels} دوئل)` });
      } else if (aim.crosshair_placement_deg >= 11.0) {
        pushWeakness({ metric: 'crosshair_placement_deg', side_scope: 'overall', value: aim.crosshair_placement_deg, unit: 'degrees', numerator: Math.round(aim.crosshair_placement_deg * chDuels), denominator: chDuels, sample_size: chDuels, confidence: chConf, score: (aim.crosshair_placement_deg - 8.5) / 1.8, label_fa: `انحراف زیاد کراس‌هیر پیش از درگیری (${aim.crosshair_placement_deg}° در ${chDuels} دوئل)` });
      }
    }
    const rawTtdConfidence = String(aim.ttd_confidence || '').trim().toLowerCase();
    if (rawTtdConfidence === 'unavailable' || rawTtdConfidence === 'low') {
      excluded.push({ metric: 'time_to_damage_ms', reason: `ttd_confidence_${rawTtdConfidence}` });
    } else if (aim.time_to_damage_ms != null && aim.sample_ttd_duels >= 5) {
      const ttdDuels = aim.sample_ttd_duels;
      const ttdConf = rawTtdConfidence === 'high' ? 'high' : (rawTtdConfidence === 'medium' ? 'moderate' : (ttdDuels >= 14 ? 'high' : (ttdDuels >= 8 ? 'moderate' : 'low')));
      if (aim.time_to_damage_ms <= 350) {
        pushStrength({ metric: 'time_to_damage_ms', side_scope: 'overall', value: aim.time_to_damage_ms, unit: 'ms', numerator: Math.round(aim.time_to_damage_ms * ttdDuels), denominator: ttdDuels, sample_size: ttdDuels, confidence: ttdConf, score: (430 - aim.time_to_damage_ms) / 55, label_fa: `واکنش سریع تا اولین دمیج (${aim.time_to_damage_ms}ms در ${ttdDuels} دوئل)` });
      } else if (aim.time_to_damage_ms >= 600) {
        pushWeakness({ metric: 'time_to_damage_ms', side_scope: 'overall', value: aim.time_to_damage_ms, unit: 'ms', numerator: Math.round(aim.time_to_damage_ms * ttdDuels), denominator: ttdDuels, sample_size: ttdDuels, confidence: ttdConf, score: (aim.time_to_damage_ms - 500) / 55, label_fa: `کندی واکنش تا دمیج اول (${aim.time_to_damage_ms}ms TTD در ${ttdDuels} دوئل)` });
      }
    }
  }

  const signalVerdictCodeMap = {
    strength: {
      damage_per_round: ['KEY_OPENING_IMPACT', 'CLUTCH_CONVERSION', 'HIGH_IMPACT_UTILITY_PLAY'],
      kd_ratio: ['KEY_OPENING_IMPACT', 'CLEAN_TRADE_EXECUTION', 'CLUTCH_CONVERSION'],
      kast_pct: ['CLEAN_TRADE_EXECUTION', 'CLUTCH_CONVERSION', 'KEY_OPENING_IMPACT'],
      opening_duel_win_pct: ['KEY_OPENING_IMPACT'],
      untraded_death_pct: ['CLEAN_TRADE_EXECUTION'],
      clutch_win_pct: ['CLUTCH_CONVERSION'],
      utility_damage_per_round: ['HIGH_IMPACT_UTILITY_PLAY'],
      friendly_blind_pct: ['HIGH_IMPACT_UTILITY_PLAY'],
    },
    weakness: {
      damage_per_round: ['UNTRADED_ISOLATED_DEATH', 'CAUGHT_WITH_UTILITY', 'DIED_WITH_UNUSED_UTILITY'],
      kd_ratio: ['UNTRADED_ISOLATED_DEATH', 'MISSED_TRADE_OPPORTUNITY', 'POST_PLANT_OVERPEEK', 'REPEATED_ZONE_DEATH'],
      kast_pct: ['UNTRADED_ISOLATED_DEATH', 'UNTRADED_EARLY_DEATH', 'REPEATED_ZONE_DEATH'],
      opening_duel_win_pct: ['UNTRADED_ISOLATED_DEATH', 'UNTRADED_EARLY_DEATH'],
      untraded_death_pct: ['UNTRADED_ISOLATED_DEATH', 'UNTRADED_EARLY_DEATH', 'MISSED_TRADE_OPPORTUNITY'],
      early_death_pct: ['UNTRADED_EARLY_DEATH', 'UNTRADED_ISOLATED_DEATH'],
      unused_utility_per_death: ['DIED_WITH_UNUSED_UTILITY', 'CAUGHT_WITH_UTILITY'],
      friendly_blind_pct: ['TEAM_FLASH_COSTED_DEATH', 'FATAL_TEAM_FLASH', 'WASTED_UTILITY_CLUSTER'],
    },
  };
  const attachVerdictEvidence = (signals, polarity) => {
    if (!Array.isArray(signals) || !signals.length || !playerVerdicts || typeof playerVerdicts !== 'object') {
      return signals;
    }
    const pool = polarity === 'strength'
      ? (Array.isArray(playerVerdicts.good_plays) ? playerVerdicts.good_plays : [])
      : (Array.isArray(playerVerdicts.verdicts)
          ? playerVerdicts.verdicts.filter((v) => v && v.polarity === 'mistake')
          : (Array.isArray(playerVerdicts.mistakes) ? playerVerdicts.mistakes : []));
    if (!pool.length) return signals;
    const codeMap = signalVerdictCodeMap[polarity] || {};
    const confRank = { high: 3, medium: 2, low: 1 };
    return signals.map((sig) => {
      const metricKey = String(sig.metric || '');
      const wantedCodes = codeMap[metricKey] || (metricKey.startsWith('side_adr_') ? (polarity === 'strength' ? ['KEY_OPENING_IMPACT', 'CLUTCH_CONVERSION'] : ['UNTRADED_ISOLATED_DEATH', 'POST_PLANT_OVERPEEK', 'REPEATED_ZONE_DEATH']) : null);
      if (!wantedCodes || !wantedCodes.length) return sig;
      const codeSet = new Set(wantedCodes);
      const matched = pool
        .filter((v) => v && codeSet.has(v.code))
        .sort((a, b) => (confRank[b.confidence] || 0) - (confRank[a.confidence] || 0) || (num(b.impact_score) - num(a.impact_score)))
        .slice(0, 2);
      if (!matched.length) return sig;
      return {
        ...sig,
        evidence_verdict_ids: matched.map((v) => String(v.id || '')).filter(Boolean),
        evidence_examples: matched.map((v) => ({
          id: v.id || null,
          code: v.code,
          round_number: v.round_number ?? null,
          round_elapsed_sec: v.round_elapsed_sec ?? null,
          area_callout: v.area_callout || null,
          confidence: v.confidence || 'medium',
          scope: v.scope || 'player',
        })),
      };
    });
  };
  const cleanOut = (arr) => arr
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ score, ...rest }) => rest);
  const topStrengths = attachVerdictEvidence(cleanOut(strengths), 'strength');
  const topWeaknesses = attachVerdictEvidence(cleanOut(weaknesses), 'weakness');
  const evidenceQuality = !roundDataReliable || (rounds != null && rounds < 6)
    ? 'low'
    : (rounds != null && rounds >= 18 ? 'high' : 'moderate');

  return {
    top_strengths: topStrengths,
    top_weaknesses: topWeaknesses,
    excluded_unavailable_or_zero_denom: excluded,
    evidence_quality: evidenceQuality,
    sample_rounds: rounds != null ? Math.floor(rounds) : 0,
  };
}

export function computeDossierCoachingInsights(primaryDoc, dataPlayers = [], dataMatches = [], targetPlayerQuery = '', deepDoc = null, reportDoc = null, locale = 'fa') {
  if (!primaryDoc) return null;
  const isEn = typeof normalizeServerLocale === 'function' && normalizeServerLocale(locale) === 'en';
  const isOverview = primaryDoc.contract === 'cs2-ai-overview';
  const lookup = buildDossierPlayerLookup(primaryDoc, dataPlayers, reportDoc);
  const roster = resolveDossierTeamRoster(primaryDoc, dataPlayers, dataMatches, reportDoc, locale);
  const players = Array.isArray(primaryDoc.players) ? primaryDoc.players : [];
  const tickRate = Math.max(32, Math.round(num(primaryDoc.match?.tick_rate) || 64));
  const tradeWindowTicks = tickRate * 5;

  const teamBuckets = new Map();
  roster.teams.forEach((t) => {
    teamBuckets.set(t.teamId, {
      teamId: t.teamId,
      teamName: t.teamName,
      officialScore: t.officialScore,
      roundsWon: 0,
      ctPlayed: 0,
      ctWon: 0,
      tPlayed: 0,
      tWon: 0,
      pistolPlayed: 0,
      pistolWon: 0,
      otPlayed: 0,
      otWon: 0,
      bombPlants: 0,
      postPlantWins: 0,
      enemyPlantedAgainstCT: 0,
      ctRetakeWins: 0,
      ctDefuses: 0,
      openingKills: 0,
      openingKillRoundWins: 0,
      enemyBlinds: 0,
      teamBlinds: 0,
      selfBlinds: 0,
      utilityThrown: { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0 },
      utilityDamage: 0,
      winReasons: { bomb_exploded: 0, bomb_defused: 0, ct_elim: 0, t_elim: 0, time_expired: 0 },
      maxLossStreakCT: 0,
      maxLossStreakT: 0,
      _curLossCT: 0,
      _curLossT: 0,
      rosterNames: [],
    });
  });

  players.forEach((p) => {
    const tid = roster.playerTeamById.get(String(p.player_id));
    const pName = (lookup.get(String(p.player_id)) || {}).displayName || p.display_name;
    if (tid && teamBuckets.has(tid)) {
      teamBuckets.get(tid).rosterNames.push(pName);
    }
  });

  if (isOverview) {
    const pairCheck = deepDoc ? verifyAiPairConsistency(primaryDoc, deepDoc) : { ok: true, unverified: true };
    if (!pairCheck.ok) {
      return {
        pair_verified: false,
        error: pairCheck.error,
        map_name: primaryDoc.match?.map_name || null,
        quality_status: 'invalid',
        quality_warnings: [pairCheck.error],
      };
    }

    const reportResult = Array.isArray(reportDoc?.results) && reportDoc.results[0] ? reportDoc.results[0] : (reportDoc || {});
    const mvpsBySid = reportResult?.web_preview?.mvps_by_steamid || reportDoc?.web_preview?.mvps_by_steamid || {};
    const scoreboardBySid = reportResult?.web_preview?.scoreboard_by_steamid || reportDoc?.web_preview?.scoreboard_by_steamid || {};

    const deepRounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
    const deepRoundByNum = new Map(deepRounds.map((r) => [Number(r.round_number), r]));
    const ovRounds = Array.isArray(primaryDoc.rounds) ? primaryDoc.rounds : [];
    const ovRoundByNum = new Map(ovRounds.map((r) => [Number(r.round_number), r]));
    const allRoundSource = deepRounds.length ? deepRounds : ovRounds;
    const hasNumberedHalf = allRoundSource.some((r) => r?.half != null && Number(r.half) >= 1);
    const isKnifeRoundEntry = (r) => r?.phase === 'knife' || (!deepRounds.length && hasNumberedHalf && r?.half === null);
    const nonKnifeRounds = allRoundSource.filter((r) => !isKnifeRoundEntry(r));
    const roundMetricsReliable = nonKnifeRounds.length > 0 && nonKnifeRounds.every((r) => {
      const dr = deepRoundByNum.get(Number(r.round_number));
      const ovr = ovRoundByNum.get(Number(r.round_number));
      const roundStatus = ovr?.quality_status || r.quality_status || dr?.boundaries?.status || 'unknown';
      return roundStatus === 'valid' && (!dr || dr.boundaries?.status === 'valid');
    });

    const [teamAId, teamBId] = roster.teams.map((t) => t.teamId);
    const rawIdToTeamId = new Map();
    roster.teams.forEach((t) => {
      rawIdToTeamId.set(t.teamId, t.teamId);
      if (t.rawDemoTeamId) rawIdToTeamId.set(t.rawDemoTeamId, t.teamId);
    });
    const mapTeamId = (rawTid) => (rawTid ? (rawIdToTeamId.get(String(rawTid)) || String(rawTid)) : null);

    // Phase 1 v1.2.0 team-level authoritative summaries (absent/null on v1.1.0 documents)
    const teamUtilOverview = primaryDoc.summary?.utility_summary || null;
    const teamUtilV2ByTeamId = new Map();
    if (Array.isArray(teamUtilOverview?.by_team)) {
      teamUtilOverview.by_team.forEach((entry) => {
        const tid = mapTeamId(entry?.team_id);
        if (tid) teamUtilV2ByTeamId.set(tid, entry);
      });
    }
    const matchTacticalV2 = primaryDoc.tactical_metrics || null;
    const teamTacticalV2ByTeamId = new Map();
    if (Array.isArray(matchTacticalV2?.by_team)) {
      matchTacticalV2.by_team.forEach((entry) => {
        const tid = mapTeamId(entry?.team_id);
        if (tid) teamTacticalV2ByTeamId.set(tid, entry);
      });
    }
    const matchEconV2 = primaryDoc.economy_breakdown || null;
    const teamEconV2ByTeamId = new Map();
    if (Array.isArray(matchEconV2?.by_team)) {
      matchEconV2.by_team.forEach((entry) => {
        const tid = mapTeamId(entry?.team_id);
        if (tid) teamEconV2ByTeamId.set(tid, entry);
      });
    }
    const teamSideSplitsV2ByTeamId = new Map();
    if (Array.isArray(primaryDoc.teams)) {
      primaryDoc.teams.forEach((tEntry) => {
        const tid = mapTeamId(tEntry?.team_id);
        if (tid && tEntry?.side_splits && typeof tEntry.side_splits === 'object') {
          teamSideSplitsV2ByTeamId.set(tid, tEntry.side_splits);
        }
      });
    }
    const hasAuthoritativeTeamUtilV2 = Boolean(teamUtilOverview && teamUtilOverview.status !== 'unavailable' && teamUtilV2ByTeamId.size > 0);
    const hasV12UtilitySummary = Boolean(
      (teamUtilOverview && teamUtilOverview.status !== 'unavailable') ||
      players.some((p) => p?.utility_summary && p.utility_summary.status !== 'unavailable')
    );
    const hasV12TacticalMetrics = Boolean(
      (matchTacticalV2 && matchTacticalV2.status !== 'unavailable') ||
      players.some((p) => p?.tactical_metrics && p.tactical_metrics.status !== 'unavailable')
    );
    const hasV12SideSplits = Boolean(
      teamSideSplitsV2ByTeamId.size > 0 ||
      players.some((p) => p?.side_splits && (p.side_splits.CT || p.side_splits.T))
    );
    const hasV12EconomyBreakdown = Boolean(matchEconV2 && matchEconV2.status !== 'unavailable');
    const hasV12WeaponStats = players.some((p) => p?.weapon_stats && p.weapon_stats.status !== 'unavailable');
    const covCalloutsStatus = primaryDoc.coverage?.map_callouts?.status || 'unavailable';
    const hasV12MapCallouts = Boolean(
      covCalloutsStatus === 'available' ||
      covCalloutsStatus === 'partial' ||
      ovRounds.some((r) => Boolean(r?.bomb_plant_callout)) ||
      players.some((p) => (p?.tactical_metrics?.hotspot_kill_callouts?.length || 0) > 0 || (p?.tactical_metrics?.hotspot_death_callouts?.length || 0) > 0)
    );
    const hasKnifePrefix = allRoundSource.some((r) => isKnifeRoundEntry(r));
    const pistolRoundNumbers = [];

    const roundInfoMap = new Map();
    const eventsByRound = new Map();
    const perPlayerRoundMap = new Map(); // pid -> Map(rn -> stats)
    players.forEach((p) => perPlayerRoundMap.set(String(p.player_id), new Map()));
    const tradedVictimEvents = new Set();

    let liveRoundOrdinal = 0;
    nonKnifeRounds.forEach((r) => {
      liveRoundOrdinal += 1;
      const rn = Number(r.round_number);
      const dr = deepRoundByNum.get(rn) || r;
      const ovr = ovRoundByNum.get(rn) || null;
      const sideByTeam = {};
      if (dr.side_by_team && typeof dr.side_by_team === 'object') {
        for (const [k, v] of Object.entries(dr.side_by_team)) {
          const mappedTid = mapTeamId(k);
          if (v === 'CT' || v === 'T') sideByTeam[mappedTid] = v;
        }
      }
      const ctTeamId = Object.keys(sideByTeam).find((k) => sideByTeam[k] === 'CT') || teamAId;
      const tTeamId = Object.keys(sideByTeam).find((k) => sideByTeam[k] === 'T') || (ctTeamId === teamAId ? teamBId : teamAId);
      const wSide = dr?.outcome?.winner_side || ovr?.winner_side || r?.winner_side || null;
      const rawWinnerTid = dr?.outcome?.winner_team_id || ovr?.winner_team_id || r?.winner_team_id || null;
      const winnerTeamId = rawWinnerTid ? mapTeamId(rawWinnerTid) : (wSide === 'CT' ? ctTeamId : wSide === 'T' ? tTeamId : null);
      const reasonRaw = dr?.outcome?.reason || '';
      const reasonLabel = normalizeReasonLabel(reasonRaw, locale);
      const rEvs = Array.isArray(dr.events) ? [...dr.events].sort((a, b) => num(a.tick) - num(b.tick)) : [];
      eventsByRound.set(rn, rEvs);

      const killsInRound = rEvs.filter((e) => isValidOpeningKillEvent(e, {
        resolveTeam: (id) => roster.playerTeamById.get(String(id)) || null,
      }));
      const isCompletedBombAction = (e, kind) => {
        if (!e) return false;
        const evType = String(e.type || '').toLowerCase();
        if (evType === `bomb_${kind}` || evType === `bomb_${kind}ed`) return true;
        if (evType !== 'bomb') return false;
        const evName = String(e.data?.event || e.data?.action || e.event || '').toLowerCase();
        return evName.includes(kind) && !evName.includes('begin') && !evName.includes('abort');
      };
      const reasonStrLow = String(reasonRaw || '').toLowerCase();
      const bombDefused = rEvs.some((e) => isCompletedBombAction(e, 'defus'))
        || reasonStrLow.includes('defus')
        || Number(reasonRaw) === 7;
      const bombPlanted = rEvs.some((e) => isCompletedBombAction(e, 'plant'))
        || Boolean(ovr?.bomb_plant_callout)
        || bombDefused
        || reasonStrLow.includes('exploded')
        || reasonStrLow.includes('target_bombed')
        || Number(reasonRaw) === 1;
      const firstKill = killsInRound[0] || null;
      const specialTags = Array.isArray(ovr?.economy_special_tags)
        ? ovr.economy_special_tags
        : (Array.isArray(dr?.economy?.special_tags) ? dr.economy.special_tags : []);
      const hasTeamBuyCats = Boolean(ovr?.economy_tag_by_team && Object.keys(ovr.economy_tag_by_team).length > 0);
      const isPistol = specialTags.includes('pistol_round')
        ? true
        : (hasTeamBuyCats
            ? Object.values(ovr.economy_tag_by_team).includes('pistol')
            : (hasKnifePrefix ? (liveRoundOrdinal === 1 || liveRoundOrdinal === 13) : (rn === 1 || rn === 13)));
      if (isPistol) pistolRoundNumbers.push(rn);
      const isOT = dr.phase === 'overtime' || (ovr?.half != null && ovr.half >= 3) || liveRoundOrdinal >= 25;

      roundInfoMap.set(rn, {
        roundNumber: rn,
        ctTeamId,
        tTeamId,
        sideByTeam,
        wSide,
        winnerTeamId,
        reasonRaw,
        reasonLabel,
        bombPlanted,
        bombDefused,
        isPistol,
        isOT,
        bombPlantCallout: ovr?.bomb_plant_callout || dr?.tactical_summary?.bomb_plant_callout || null,
        economySpecialTags: specialTags,
        clutchSummary: ovr?.clutch_summary || null,
        isTurningPoint: Boolean(ovr?.is_turning_point),
        turningPointReason: ovr?.turning_point_reason || null,
        turningPointScore: numOrNull(ovr?.turning_point_score),
        qualityStatus: ovr?.quality_status || r.quality_status || dr.boundaries?.status || 'valid',
      });

      const ctBucket = teamBuckets.get(ctTeamId);
      const tBucket = teamBuckets.get(tTeamId);
      if (ctBucket && tBucket) {
        ctBucket.ctPlayed += 1;
        tBucket.tPlayed += 1;
        if (isPistol) {
          ctBucket.pistolPlayed += 1;
          tBucket.pistolPlayed += 1;
        }
        if (isOT) {
          ctBucket.otPlayed += 1;
          tBucket.otPlayed += 1;
        }
        if (bombPlanted) {
          tBucket.bombPlants += 1;
          ctBucket.enemyPlantedAgainstCT += 1;
          if (wSide === 'T') tBucket.postPlantWins += 1;
          if (wSide === 'CT') ctBucket.ctRetakeWins += 1;
        }
        if (bombDefused) ctBucket.ctDefuses += 1;

        if (firstKill?.actor_id) {
          const fkTeam = roster.playerTeamById.get(String(firstKill.actor_id));
          if (fkTeam && teamBuckets.has(fkTeam)) {
            const fb = teamBuckets.get(fkTeam);
            fb.openingKills += 1;
            if (fkTeam === winnerTeamId) fb.openingKillRoundWins += 1;
          }
        }

        if (wSide === 'CT') {
          ctBucket.roundsWon += 1;
          ctBucket.ctWon += 1;
          if (isPistol) ctBucket.pistolWon += 1;
          if (isOT) ctBucket.otWon += 1;
          ctBucket._curLossCT = 0;
          tBucket._curLossT += 1;
          tBucket.maxLossStreakT = Math.max(tBucket.maxLossStreakT, tBucket._curLossT);
          if (String(reasonRaw).includes('defus') || Number(reasonRaw) === 7) ctBucket.winReasons.bomb_defused += 1;
          else if (String(reasonRaw).includes('time') || String(reasonRaw).includes('saved') || Number(reasonRaw) === 12) ctBucket.winReasons.time_expired += 1;
          else ctBucket.winReasons.ct_elim += 1;
        } else if (wSide === 'T') {
          tBucket.roundsWon += 1;
          tBucket.tWon += 1;
          if (isPistol) tBucket.pistolWon += 1;
          if (isOT) tBucket.otWon += 1;
          tBucket._curLossT = 0;
          ctBucket._curLossCT += 1;
          ctBucket.maxLossStreakCT = Math.max(ctBucket.maxLossStreakCT, ctBucket._curLossCT);
          if (String(reasonRaw).includes('exploded') || Number(reasonRaw) === 1) tBucket.winReasons.bomb_exploded += 1;
          else tBucket.winReasons.t_elim += 1;
        }
      }

      // Compute per-player round contributions & trade links from the single canonical event stream
      const ensurePR = (pid) => {
        if (!pid || !perPlayerRoundMap.has(pid)) return null;
        const m = perPlayerRoundMap.get(pid);
        if (!m.has(rn)) {
          const tid = roster.playerTeamById.get(pid);
          const inferredSide = tid && sideByTeam[tid] ? sideByTeam[tid] : null;
          m.set(rn, {
            side: inferredSide,
            kills: 0,
            deaths: 0,
            assists: 0,
            hs: 0,
            dmg: 0,
            dmgRecv: 0,
            ok: 0,
            od: 0,
            tk: 0,
            utilThrown: { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 },
            knifeShots: 0,
          });
        }
        return m.get(rn);
      };

      for (let i = 0; i < killsInRound.length; i++) {
        const k1 = killsInRound[i];
        const v1 = Array.isArray(k1.target_ids) ? String(k1.target_ids[0] || '') : '';
        const v1Team = v1 ? (roster.playerTeamById.get(v1) || null) : null;
        for (let j = i + 1; j < killsInRound.length; j++) {
          const k2 = killsInRound[j];
          const dt = num(k2.tick) - num(k1.tick);
          if (dt < 0) continue;
          if (dt > tradeWindowTicks) break;
          const v2 = Array.isArray(k2.target_ids) ? String(k2.target_ids[0] || '') : '';
          const a2 = k2.actor_id ? String(k2.actor_id) : '';
          const a2Team = a2 ? (roster.playerTeamById.get(a2) || null) : null;
          const sameTeamTrade = (a2Team && v1Team)
            ? a2Team === v1Team
            : Boolean(k2.side && k1.data?.victim_side && k2.side === k1.data.victim_side);
          if (v2 && v2 === String(k1.actor_id || '') && a2 !== v1 && sameTeamTrade) {
            tradedVictimEvents.add(k1);
            const tEntry = ensurePR(a2);
            if (tEntry) tEntry.tk += 1;
            break;
          }
        }
      }

      rEvs.forEach((ev) => {
        const aPid = ev.actor_id ? String(ev.actor_id) : '';
        const tPids = Array.isArray(ev.target_ids) ? ev.target_ids.map(String) : [];
        if (ev.type === 'kill') {
          const vPid = tPids[0] || '';
          const assPid = ev.data?.assister_id ? String(ev.data.assister_id) : (ev.data?.assister_steamid ? `steam:${ev.data.assister_steamid}` : (tPids[1] || ''));
          const aTeam = aPid ? roster.playerTeamById.get(aPid) : null;
          const vTeam = vPid ? roster.playerTeamById.get(vPid) : null;
          const assTeam = assPid ? roster.playerTeamById.get(assPid) : null;
          const isSelfKill = Boolean(aPid && vPid && aPid === vPid);
          const isSameTeamKill = Boolean(
            !isSelfKill && (
              ev.data?.teamkill === true ||
              (aTeam && vTeam && aTeam === vTeam) ||
              (!aTeam && !vTeam && ev.side && ev.data?.victim_side && ev.side === ev.data.victim_side)
            )
          );
          const isCredited = ev.data?.credits_player_kill_stat !== false && Boolean(aPid) && !isSelfKill && !isSameTeamKill;
          if (isCredited) {
            const ae = ensurePR(aPid);
            if (ae) {
              ae.kills += 1;
              if (ev.data?.headshot) ae.hs += 1;
              if (!ae.side && (ev.side === 'CT' || ev.side === 'T')) ae.side = ev.side;
              if (ev === firstKill) ae.ok += 1;
            }
          }
          if (vPid) {
            const ve = ensurePR(vPid);
            if (ve) {
              ve.deaths += 1;
              if (!ve.side && (ev.data?.victim_side === 'CT' || ev.data?.victim_side === 'T')) ve.side = ev.data.victim_side;
              if (ev === firstKill) ve.od += 1;
            }
          }
          const assSide = ev.data?.assister_side || null;
          const isSameTeamAssist = Boolean(
            assPid && vPid && (
              (assTeam && vTeam && assTeam === vTeam) ||
              (!assTeam && !vTeam && assSide && ev.data?.victim_side && assSide === ev.data.victim_side)
            )
          );
          if (assPid && assPid !== aPid && assPid !== vPid && !isSameTeamAssist) {
            const ase = ensurePR(assPid);
            if (ase) ase.assists += 1;
          }
        } else if (ev.type === 'damage') {
          const vPid = tPids[0] || '';
          const aTeam = aPid ? roster.playerTeamById.get(aPid) : null;
          const vTeam = vPid ? roster.playerTeamById.get(vPid) : null;
          const aSide = ev.side || ev.data?.attacker_side;
          const vSide = ev.data?.victim_side;
          const isSameTeamDmg = Boolean((aTeam && vTeam) ? aTeam === vTeam : (aSide && vSide && aSide === vSide));
          const dmgVal = num(ev.data?.dmg_health_real ?? ev.data?.damage_health_real ?? ev.data?.dmg_health ?? ev.data?.damage_health ?? ev.data?.damage);
          if (aPid && vPid && aPid !== vPid && !isSameTeamDmg) {
            const ae = ensurePR(aPid);
            if (ae) {
              ae.dmg += dmgVal;
              if (!ae.side && (aSide === 'CT' || aSide === 'T')) ae.side = aSide;
            }
          }
          if (vPid && dmgVal > 0) {
            const ve = ensurePR(vPid);
            if (ve) ve.dmgRecv += dmgVal;
          }
        } else if (ev.type === 'grenade_throw') {
          const uType = classifyUtilityWeapon(ev.weapon_id);
          if (aPid && uType) {
            const ae = ensurePR(aPid);
            if (ae) ae.utilThrown[uType] += 1;
          }
        } else if (ev.type === 'shot' && aPid) {
          const slug = cleanWeaponSlug(ev.weapon_id);
          if (slug.includes('knife') || slug.includes('bayonet') || slug.includes('karambit')) {
            const ae = ensurePR(aPid);
            if (ae) ae.knifeShots += 1;
          }
        }
      });

      // If no shot-level knife or grenade_throw events matched a throw record, count utility_throws without double counting grenade_throw
      if (!rEvs.some((e) => e.type === 'grenade_throw') && Array.isArray(dr.utility_throws)) {
        dr.utility_throws.forEach((ut) => {
          const aPid = ut.player_id ? String(ut.player_id) : '';
          const uType = classifyUtilityWeapon(ut.utility_type);
          if (aPid && uType) {
            const ae = ensurePR(aPid);
            if (ae) ae.utilThrown[uType] += 1;
          }
        });
      }
    });

    const playerMetrics = players.map((p) => {
      const pid = String(p.player_id);
      const info = lookup.get(pid) || {};
      const sid = info.steamid || pid.replace(/^steam:/, '');
      const displayName = info.displayName || p.display_name;
      const teamId = roster.playerTeamById.get(pid) || null;
      const teamName = teamId ? roster.teamNameById.get(teamId) || teamId : (isEn ? 'Unknown' : 'نامشخص');
      const st = p.stats || {};
      const sb = scoreboardBySid[sid] || {};

      const ct = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
      const t = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
      const pistol = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
      const ot = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
      const multikills = { k2: 0, k3: 0, k4: 0, k5: 0 };
      const utilThrown = { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 };
      let zeroUtilRounds = 0;
      let knifeShots = 0;
      let openKillTeamWins = 0;
      let openKillTotal = 0;
      let openDeathTeamWins = 0;
      let openDeathTotal = 0;
      const roundDigests = [];
      const pRoundMap = perPlayerRoundMap.get(pid) || new Map();

      nonKnifeRounds.forEach((r) => {
        const rn = Number(r.round_number);
        const rInfo = roundInfoMap.get(rn);
        if (!rInfo) return;
        const pr = pRoundMap.get(rn) || {
          side: teamId && rInfo.sideByTeam[teamId] ? rInfo.sideByTeam[teamId] : null,
          kills: 0, deaths: 0, assists: 0, hs: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, tk: 0,
          utilThrown: { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 },
          knifeShots: 0,
        };
        const side = pr.side === 'CT' || pr.side === 'T' ? pr.side : null;
        const sideBucket = side === 'CT' ? ct : side === 'T' ? t : null;
        if (sideBucket) {
          sideBucket.rounds += 1;
          sideBucket.kills += pr.kills;
          sideBucket.deaths += pr.deaths;
          sideBucket.assists += pr.assists;
          sideBucket.dmg += pr.dmg;
          sideBucket.dmgRecv += pr.dmgRecv;
          sideBucket.ok += pr.ok;
          sideBucket.od += pr.od;
          sideBucket.hs += pr.hs;
          sideBucket.tk += pr.tk;
        }
        if (rInfo.isPistol) {
          pistol.rounds += 1;
          pistol.kills += pr.kills;
          pistol.deaths += pr.deaths;
          pistol.dmg += pr.dmg;
        }
        if (rInfo.isOT) {
          ot.rounds += 1;
          ot.kills += pr.kills;
          ot.deaths += pr.deaths;
          ot.dmg += pr.dmg;
        }
        if (pr.kills === 2) multikills.k2 += 1;
        else if (pr.kills === 3) multikills.k3 += 1;
        else if (pr.kills === 4) multikills.k4 += 1;
        else if (pr.kills >= 5) multikills.k5 += 1;

        if (pr.ok > 0) {
          openKillTotal += 1;
          if (teamId && rInfo.winnerTeamId === teamId) openKillTeamWins += 1;
        }
        if (pr.od > 0) {
          openDeathTotal += 1;
          if (teamId && rInfo.winnerTeamId === teamId) openDeathTeamWins += 1;
        }

        let roundUtilCount = 0;
        Object.entries(pr.utilThrown).forEach(([uKey, uVal]) => {
          utilThrown[uKey] += uVal;
          if (uKey !== 'decoy') {
            roundUtilCount += uVal;
            if (!hasAuthoritativeTeamUtilV2 && teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).utilityThrown[uKey] += uVal;
          }
        });
        if (roundUtilCount === 0) zeroUtilRounds += 1;
        knifeShots += pr.knifeShots;

        roundDigests.push({
          roundNumber: rn,
          side: side || '?',
          wonRound: Boolean(teamId && rInfo.winnerTeamId === teamId),
          kills: pr.kills,
          deaths: pr.deaths,
          damage: pr.dmg,
          openingKill: pr.ok,
          openingDeath: pr.od,
          utilThrown: roundUtilCount,
          reasonLabel: rInfo.reasonLabel,
          impactScore: pr.kills * 2 + (pr.ok ? 1.5 : 0) + pr.tk * 0.8 + pr.dmg / 100 - pr.deaths * 1.1 - pr.od * 1.5,
        });
      });

      const killWeapons = {};
      const killHsWeapons = {};
      const killedByWeapons = {};
      const killedByPlayers = {};
      const hitgroups = { head: 0, chest: 0, stomach: 0, limb: 0 };
      let hitgroupDmgTotal = 0;
      let heDamage = 0;
      let molotovDamage = 0;
      let deathsTotal = 0;
      let deathsTraded = 0;
      let enemyBlinds = 0;
      let effectiveEnemyBlinds = 0;
      let enemyBlindDurSum = 0;
      let teamBlinds = 0;
      let teamBlindDurSum = 0;
      let selfBlinds = 0;
      let selfBlindDurSum = 0;
      const teamBlindRounds = {};

      for (const [rn, rEvs] of eventsByRound.entries()) {
        if (!roundInfoMap.has(rn)) continue;
        rEvs.forEach((ev) => {
          const aPid = ev.actor_id ? String(ev.actor_id) : '';
          const vPid = Array.isArray(ev.target_ids) ? String(ev.target_ids[0] || '') : '';
          if (ev.type === 'kill') {
            const aTeam = aPid ? roster.playerTeamById.get(aPid) : null;
            const vTeam = vPid ? roster.playerTeamById.get(vPid) : null;
            const isSelfKill = Boolean(aPid && vPid && aPid === vPid);
            const isSameTeamKill = Boolean(
              !isSelfKill && (
                ev.data?.teamkill === true ||
                (aTeam && vTeam && aTeam === vTeam) ||
                (!aTeam && !vTeam && ev.side && ev.data?.victim_side && ev.side === ev.data.victim_side)
              )
            );
            const isCredited = ev.data?.credits_player_kill_stat !== false && Boolean(aPid) && !isSelfKill && !isSameTeamKill;
            if (isCredited && aPid === pid) {
              const w = cleanWeaponSlug(ev.weapon_id);
              killWeapons[w] = (killWeapons[w] || 0) + 1;
              if (ev.data?.headshot) killHsWeapons[w] = (killHsWeapons[w] || 0) + 1;
            }
            if (vPid === pid) {
              if (isCredited) {
                deathsTotal += 1;
                if (tradedVictimEvents.has(ev)) deathsTraded += 1;
              }
              const kw = cleanWeaponSlug(ev.weapon_id);
              killedByWeapons[kw] = (killedByWeapons[kw] || 0) + 1;
              const killerName = resolveDossierActorLabel(aPid, lookup) || aPid;
              if (killerName) killedByPlayers[killerName] = (killedByPlayers[killerName] || 0) + 1;
            }
          } else if (ev.type === 'damage' && aPid === pid && vPid && vPid !== pid) {
            const aTeam = roster.playerTeamById.get(pid) || null;
            const vTeam = roster.playerTeamById.get(vPid) || null;
            const aSide = ev.side || ev.data?.attacker_side;
            const vSide = ev.data?.victim_side;
            const isSameTeamDmg = Boolean((aTeam && vTeam) ? aTeam === vTeam : (aSide && vSide && aSide === vSide));
            if (!isSameTeamDmg) {
              const dmgH = num(ev.data?.dmg_health_real ?? ev.data?.damage_health_real ?? ev.data?.dmg_health ?? ev.data?.damage_health ?? ev.data?.damage);
              const w = cleanWeaponSlug(ev.weapon_id);
              if (w.includes('hegrenade')) heDamage += dmgH;
              else if (w.includes('inferno') || w.includes('molotov') || w.includes('incgrenade')) molotovDamage += dmgH;
              const hg = isBallisticWeaponSlug(w) ? classifyHitgroupBucket(ev.data?.hitgroup) : null;
              if (hg && dmgH > 0) {
                hitgroups[hg] += dmgH;
                hitgroupDmgTotal += dmgH;
              }
            }
          } else if (ev.type === 'blind' && aPid === pid) {
            const dur = Math.max(0, num(ev.data?.duration_seconds ?? ev.data?.duration));
            const countsAsBlind = dur >= 0.1;
            const aTeam = roster.playerTeamById.get(pid) || null;
            const vTeam = vPid ? (roster.playerTeamById.get(vPid) || null) : null;
            const aSide = ev.side || ev.data?.attacker_side;
            const vSide = ev.data?.victim_side;
            const isSameTeamBlind = Boolean(
              vPid && vPid !== pid && ((aTeam && vTeam) ? aTeam === vTeam : (aSide && vSide && aSide === vSide))
            );
            if (vPid === pid) {
              selfBlindDurSum += dur;
              if (countsAsBlind) {
                selfBlinds += 1;
                if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).selfBlinds += 1;
              }
            } else if (isSameTeamBlind) {
              teamBlindDurSum += dur;
              if (countsAsBlind) {
                teamBlinds += 1;
                teamBlindRounds[rn] = (teamBlindRounds[rn] || 0) + 1;
                if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).teamBlinds += 1;
              }
            } else if (vPid) {
              enemyBlindDurSum += dur;
              if (countsAsBlind) {
                enemyBlinds += 1;
                if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).enemyBlinds += 1;
              }
              if (dur >= 1.0) effectiveEnemyBlinds += 1;
            }
          }
        });
      }

      // Phase 1 v1.2.0 per-player authoritative blocks (null/undefined on v1.1.0 documents)
      const pUtilV2 = p.utility_summary && p.utility_summary.status !== 'unavailable' ? p.utility_summary : null;
      const pTacV2 = p.tactical_metrics && typeof p.tactical_metrics === 'object' ? p.tactical_metrics : null;
      const pSideSplitsRaw = p.side_splits && typeof p.side_splits === 'object' ? p.side_splits : null;
      const pSideSplitsV2 = pSideSplitsRaw
        ? {
            CT: normalizePlayerSideStatsV2(pSideSplitsRaw.CT),
            T: normalizePlayerSideStatsV2(pSideSplitsRaw.T),
          }
        : null;
      const pWeaponStatsV2 = normalizePlayerWeaponStatsV2(p.weapon_stats);
      const pHitgroupV4 = normalizeHitgroupBreakdownV4(
        pTacV2?.hitgroup_breakdown || pTacV2?.aim_mechanics?.hitgroup_breakdown || pTacV2?.aim_mechanics?.hitgroups
      );
      const pAimMechanicsV4 = normalizeAimMechanicsV4(pTacV2?.aim_mechanics, pHitgroupV4);
      const killHotspots = normalizeCalloutHotspots(pTacV2?.hotspot_kill_callouts, 3);
      const deathHotspots = normalizeCalloutHotspots(pTacV2?.hotspot_death_callouts, 3);

      const effUtilThrown = pUtilV2?.throws
        ? {
            flashbang: pUtilV2.throws.flashbang != null ? num(pUtilV2.throws.flashbang) : utilThrown.flashbang,
            smokegrenade: pUtilV2.throws.smokegrenade != null ? num(pUtilV2.throws.smokegrenade) : utilThrown.smokegrenade,
            hegrenade: pUtilV2.throws.hegrenade != null ? num(pUtilV2.throws.hegrenade) : utilThrown.hegrenade,
            molotov_inc: pUtilV2.throws.molotov_inc != null ? num(pUtilV2.throws.molotov_inc) : utilThrown.molotov_inc,
            decoy: pUtilV2.throws.decoy != null ? num(pUtilV2.throws.decoy) : utilThrown.decoy,
          }
        : utilThrown;
      const effHeDamage = pUtilV2?.he_damage != null ? num(pUtilV2.he_damage) : heDamage;
      const effMolotovDamage = pUtilV2?.molotov_damage != null ? num(pUtilV2.molotov_damage) : molotovDamage;
      const effTotalUtilDamage = pUtilV2?.total_utility_damage != null
        ? num(pUtilV2.total_utility_damage)
        : (st.utility_damage != null ? num(st.utility_damage) : (effHeDamage + effMolotovDamage));

      if (!hasAuthoritativeTeamUtilV2 && teamId && teamBuckets.has(teamId)) {
        teamBuckets.get(teamId).utilityDamage += effTotalUtilDamage;
      }

      const rawRoundsPlayed = st.rounds_played != null ? num(st.rounds_played) : nonKnifeRounds.length;
      const roundsPlayed = Math.max(0, Math.round(rawRoundsPlayed));
      const totalKills = st.kills != null ? num(st.kills) : (ct.kills + t.kills);
      const totalDeaths = st.deaths != null ? num(st.deaths) : (ct.deaths + t.deaths);
      const totalHsKills = st.headshot_kills != null ? num(st.headshot_kills) : (ct.hs + t.hs);

      const effEnemyBlindsOut = pUtilV2?.enemy_blinds != null
        ? num(pUtilV2.enemy_blinds)
        : (st.enemy_blinds != null && !deepRounds.length ? num(st.enemy_blinds) : enemyBlinds);
      const effTeamBlindsOut = pUtilV2?.team_blinds != null
        ? num(pUtilV2.team_blinds)
        : (st.team_blinds != null && !deepRounds.length ? num(st.team_blinds) : teamBlinds);
      const effSelfBlindsOut = pUtilV2?.self_blinds != null
        ? num(pUtilV2.self_blinds)
        : (st.self_blinds != null && !deepRounds.length ? num(st.self_blinds) : selfBlinds);
      const effEffectiveBlindsOut = pUtilV2?.effective_blinds != null ? num(pUtilV2.effective_blinds) : effectiveEnemyBlinds;
      const effEnemyBlindDurTotal = pUtilV2?.enemy_blind_duration_seconds != null
        ? num(pUtilV2.enemy_blind_duration_seconds)
        : (pUtilV2?.flash_metrics?.enemy_blind_duration_total_sec != null
          ? num(pUtilV2.flash_metrics.enemy_blind_duration_total_sec)
          : enemyBlindDurSum);
      const effTeamBlindDurTotal = pUtilV2?.team_blind_duration_seconds != null
        ? num(pUtilV2.team_blind_duration_seconds)
        : (pUtilV2?.flash_metrics?.team_blind_duration_total_sec != null
          ? num(pUtilV2.flash_metrics.team_blind_duration_total_sec)
          : (teamBlinds > 0 || teamBlindDurSum > 0 ? teamBlindDurSum : null));
      const effSelfBlindDurTotal = pUtilV2?.flash_metrics?.self_blind_duration_total_sec != null
        ? num(pUtilV2.flash_metrics.self_blind_duration_total_sec)
        : (selfBlinds > 0 || selfBlindDurSum > 0 ? selfBlindDurSum : null);
      const effBestFlashThrow = pUtilV2?.flash_metrics?.best_flash_throw || null;
      const effFlashAssists = pUtilV2?.flash_assists != null
        ? num(pUtilV2.flash_assists)
        : (sb.flash_assists != null ? num(sb.flash_assists) : null);

      const totalBlinds = effEnemyBlindsOut + effTeamBlindsOut + effSelfBlindsOut;
      const totalUtilCount = effUtilThrown.flashbang + effUtilThrown.smokegrenade + effUtilThrown.hegrenade + effUtilThrown.molotov_inc + (effUtilThrown.decoy || 0);
      const hasOpeningStream = Boolean(deepRounds.length || st.opening_kills != null || st.opening_deaths != null);
      const okTotal = hasOpeningStream ? (st.opening_kills != null ? num(st.opening_kills) : (ct.ok + t.ok)) : null;
      const odTotal = hasOpeningStream ? (st.opening_deaths != null ? num(st.opening_deaths) : (ct.od + t.od)) : null;
      const openingSummary = calcOpeningDuelSummaryNullSafe(okTotal, odTotal);
      const tkTotal = st.trade_kills != null ? num(st.trade_kills) : (ct.tk + t.tk);
      const deathsDenom = deepRounds.length ? deathsTotal : totalDeaths;
      const utdTotal = st.untraded_deaths != null ? num(st.untraded_deaths) : Math.max(0, deathsDenom - deathsTraded);
      const tradeSummary = calcTradeSummaryNullSafe(tkTotal, deathsDenom, utdTotal);

      const formatSide = (b, v2) => {
        // Hydrate CT/T from authoritative side_splits when deep stream is absent, disconnected (0 rounds), or v2 carries capped damage / disconnected rounds
        const isAuthoritativeZeroSide = Boolean(
          v2 &&
          v2.rounds_played != null &&
          num(v2.rounds_played) === 0 &&
          b.kills === 0 &&
          b.deaths === 0 &&
          b.assists === 0 &&
          b.dmg === 0
        );
        const useV2 = Boolean(v2 && v2.rounds_played != null && (!deepRounds.length || b.rounds === 0 || isAuthoritativeZeroSide || v2.status === 'available' || (v2.status !== 'unavailable' && Number(v2.rounds_played) !== b.rounds)));
        if (useV2) {
          const rPlayed = num(v2.rounds_played);
          const killsV = num(v2.kills);
          const deathsV = num(v2.deaths);
          const okV = num(v2.opening_kills);
          const odV = num(v2.opening_deaths);
          const hsV = num(v2.headshot_kills);
          const dmgV = rPlayed === 0 ? 0 : (v2.damage_dealt != null ? Math.round(num(v2.damage_dealt) * 10) / 10 : Math.round(b.dmg * 10) / 10);
          return {
            rounds: rPlayed,
            roundsWon: numOrNull(v2.rounds_won),
            kills: killsV,
            deaths: deathsV,
            assists: num(v2.assists),
            dmg: dmgV,
            kd: v2.kd_ratio != null ? Math.round(num(v2.kd_ratio) * 100) / 100 : calcKdNullSafe(killsV, deathsV),
            adr: rPlayed === 0 ? null : (v2.adr != null ? Math.round(num(v2.adr) * 10) / 10 : calcAdrNullSafe(dmgV, rPlayed)),
            hsPct: v2.headshot_kills != null ? calcHsPercentNullSafe(hsV, killsV) : null,
            kastPct: rPlayed === 0 ? null : numOrNull(v2.kast_pct),
            openingKills: v2.opening_kills != null ? okV : null,
            openingDeaths: v2.opening_deaths != null ? odV : null,
            openingWinPct: v2.opening_kills != null && v2.opening_deaths != null && okV + odV > 0 ? Math.round((okV / (okV + odV)) * 100) : null,
            tradeKills: numOrNull(v2.trade_kills),
            untradedDeaths: numOrNull(v2.untraded_deaths),
            utilityDamage: numOrNull(v2.utility_damage),
            clutchesWon: numOrNull(v2.clutches_won),
            damageReceivedPerRound: calcAdrNullSafe(b.dmgRecv, rPlayed),
            source: 'side_splits_v2',
          };
        }
        return {
          rounds: b.rounds,
          roundsWon: v2 ? numOrNull(v2.rounds_won) : null,
          kills: b.kills,
          deaths: b.deaths,
          assists: b.assists,
          dmg: Math.round(b.dmg * 10) / 10,
          kd: b.rounds > 0 ? calcKdNullSafe(b.kills, b.deaths) : null,
          adr: calcAdrNullSafe(b.dmg, b.rounds),
          hsPct: calcHsPercentNullSafe(b.hs, b.kills),
          kastPct: v2 && b.rounds > 0 ? numOrNull(v2.kast_pct) : null,
          openingKills: b.ok,
          openingDeaths: b.od,
          openingWinPct: b.ok + b.od > 0 ? Math.round((b.ok / (b.ok + b.od)) * 100) : null,
          tradeKills: b.tk,
          untradedDeaths: v2 ? numOrNull(v2.untraded_deaths) : null,
          utilityDamage: v2 ? numOrNull(v2.utility_damage) : null,
          clutchesWon: v2 ? numOrNull(v2.clutches_won) : null,
          damageReceivedPerRound: calcAdrNullSafe(b.dmgRecv, b.rounds),
        };
      };

      const v2Multikills = pTacV2 && pTacV2.status !== 'unavailable' ? normalizeMultiKillRoundsV2(pTacV2.multi_kill_rounds) : null;
      const effMultikills = v2Multikills && v2Multikills['2k'] != null
        ? {
            k2: num(v2Multikills['2k']),
            k3: num(v2Multikills['3k']),
            k4: num(v2Multikills['4k']),
            k5: num(v2Multikills['5k']),
          }
        : multikills;

      const sortedRounds = [...roundDigests].sort((a, b) => b.impactScore - a.impactScore);
      const bestRounds = sortedRounds.slice(0, 3).map((r) => ({
        roundNumber: r.roundNumber,
        side: r.side,
        wonRound: r.wonRound,
        kills: r.kills,
        deaths: r.deaths,
        damage: r.damage,
        openingKill: r.openingKill,
      }));
      const costlyRounds = [...roundDigests]
        .sort((a, b) => {
          const aCost = (a.openingDeath ? 3 : 0) + (teamBlindRounds[a.roundNumber] || 0) * 1.4 + (a.deaths && !a.kills ? 1.5 : 0) - a.kills;
          const bCost = (b.openingDeath ? 3 : 0) + (teamBlindRounds[b.roundNumber] || 0) * 1.4 + (b.deaths && !b.kills ? 1.5 : 0) - b.kills;
          return bCost - aCost || a.impactScore - b.impactScore;
        })
        .slice(0, 3)
        .map((r) => ({
          roundNumber: r.roundNumber,
          side: r.side,
          wonRound: r.wonRound,
          kills: r.kills,
          deaths: r.deaths,
          openingDeath: r.openingDeath,
          teamBlindsInRound: teamBlindRounds[r.roundNumber] || 0,
          utilThrown: r.utilThrown,
          reasonLabel: r.reasonLabel,
        }));

      const topKillWeaponsFromEvents = Object.entries(killWeapons)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([weapon, kills]) => ({
          weapon,
          kills,
          hsPct: kills > 0 ? Math.round(((killHsWeapons[weapon] || 0) / kills) * 100) : null,
        }));
      const topKillWeaponsV2 = pWeaponStatsV2?.weapons
        ?.filter((w) => w.kills > 0)
        .sort((a, b) => b.kills - a.kills || (b.damage_dealt || 0) - (a.damage_dealt || 0))
        .slice(0, 5)
        .map((w) => ({
          weapon: w.display_name || w.weapon_id,
          weapon_id: w.weapon_id,
          category: w.category,
          kills: w.kills,
          hsPct: w.headshot_pct,
          damage: w.damage_dealt,
          shots: w.shots,
          accuracyProxyPct: w.accuracy_proxy_pct,
        })) || [];
      const topKillWeaponsOut = topKillWeaponsV2.length > 0 ? topKillWeaponsV2 : topKillWeaponsFromEvents;
      const clutchesNormV2 = pTacV2 && pTacV2.status !== 'unavailable' ? normalizeClutchSummaryV2(pTacV2.clutches) : null;

      return {
        player_id: pid,
        steamid: sid,
        site_player_id: info.sitePlayerId || null,
        name: displayName,
        teamId,
        teamName,
        agg: {
          rounds_played: roundsPlayed,
          kills: totalKills,
          deaths: totalDeaths,
          assists: st.assists != null ? num(st.assists) : (ct.assists + t.assists),
          kd: roundsPlayed === 0 && totalKills === 0 && totalDeaths === 0 ? null : Math.round((totalDeaths ? totalKills / totalDeaths : totalKills) * 100) / 100,
          damage: st.damage_dealt != null ? Math.round(num(st.damage_dealt)) : Math.round(ct.dmg + t.dmg),
          adr: roundsPlayed === 0 ? null : (st.adr != null ? Math.round(num(st.adr) * 10) / 10 : calcAdrNullSafe(ct.dmg + t.dmg, roundsPlayed)),
          hs_percent: calcHsPercentNullSafe(totalHsKills, totalKills),
          kast_pct: roundsPlayed === 0 || st.kast_pct == null ? null : Math.round(num(st.kast_pct)),
          mvps: mvpsBySid[sid] != null ? num(mvpsBySid[sid]) : num(sb.mvps),
          clutches_won: clutchesNormV2?.wins != null ? clutchesNormV2.wins : (sb.clutches_won != null ? num(sb.clutches_won) : null),
          utility_damage: effTotalUtilDamage,
          flash_assists: effFlashAssists,
        },
        ct: formatSide(ct, pSideSplitsV2?.CT),
        t: formatSide(t, pSideSplitsV2?.T),
        openingDuels: {
          kills: openingSummary.kills,
          deaths: openingSummary.deaths,
          diff: openingSummary.diff,
          winPct: openingSummary.winPct,
          teamWinPctOnOpeningKill: openKillTotal ? Math.round((openKillTeamWins / openKillTotal) * 100) : null,
          teamWinPctOnOpeningDeath: openDeathTotal ? Math.round((openDeathTeamWins / openDeathTotal) * 100) : null,
        },
        trades: {
          tradeKills: tradeSummary.tradeKills,
          deathsTotal: tradeSummary.deathsTotal,
          deathsTraded: tradeSummary.deathsTraded,
          untradedDeaths: tradeSummary.untradedDeaths,
          untradedDeathPct: tradeSummary.untradedDeathPct,
        },
        flashAudit: {
          flashesThrown: effUtilThrown.flashbang,
          enemyBlinds: effEnemyBlindsOut,
          effectiveEnemyBlinds: effEffectiveBlindsOut,
          enemyBlindDurationSec: effEnemyBlindsOut > 0 || pUtilV2?.enemy_blind_duration_seconds != null || pUtilV2?.flash_metrics?.enemy_blind_duration_total_sec != null ? Math.round(effEnemyBlindDurTotal * 100) / 100 : null,
          avgEnemyBlindSec: effEnemyBlindsOut > 0 ? Math.round((effEnemyBlindDurTotal / effEnemyBlindsOut) * 100) / 100 : null,
          teamBlinds: effTeamBlindsOut,
          teamBlindDurationSec: effTeamBlindDurTotal != null ? Math.round(effTeamBlindDurTotal * 100) / 100 : null,
          selfBlinds: effSelfBlindsOut,
          selfBlindDurationSec: effSelfBlindDurTotal != null ? Math.round(effSelfBlindDurTotal * 100) / 100 : null,
          friendlyBlindPct: totalBlinds ? Math.round(((effTeamBlindsOut + effSelfBlindsOut) / totalBlinds) * 100) : 0,
          flashAssists: effFlashAssists,
          bestFlashThrow: effBestFlashThrow,
        },
        utilityAudit: {
          ...effUtilThrown,
          totalUtilThrown: totalUtilCount,
          utilPer10Rounds: roundsPlayed > 0 ? Math.round((totalUtilCount / roundsPlayed) * 100) / 10 : null,
          zeroUtilRounds,
          zeroUtilRoundsPct: roundsPlayed > 0 ? Math.round((zeroUtilRounds / roundsPlayed) * 100) : null,
          heDamage: effHeDamage,
          molotovDamage: effMolotovDamage,
          teamUtilityDamage: numOrNull(pUtilV2?.team_utility_damage),
          unusedOnDeath: pUtilV2?.unused_utility_on_death || null,
          deduplicationMethod: pUtilV2?.deduplication_method || null,
          utilityStatus: p.utility_summary?.status || (deepRounds.length ? 'limited' : 'unavailable'),
          knifeShots,
        },
        aimAndWeapons: {
          hitgroupDamagePct: (() => {
            const dmgV4 = pHitgroupV4?.status === 'available' ? pHitgroupV4?.damage_by_hitgroup : null;
            if (dmgV4) {
              const v4Head = num(dmgV4.head);
              const v4Chest = num(dmgV4.chest);
              const v4Stomach = num(dmgV4.stomach);
              const v4Limb = num(dmgV4.arms) + num(dmgV4.legs);
              const v4Sum = v4Head + v4Chest + v4Stomach + v4Limb;
              if (v4Sum > 0) {
                return {
                  head: Math.round((v4Head / v4Sum) * 100),
                  chest: Math.round((v4Chest / v4Sum) * 100),
                  stomach: Math.round((v4Stomach / v4Sum) * 100),
                  limb: Math.round((v4Limb / v4Sum) * 100),
                };
              }
            }
            if (hitgroupDmgTotal > 0) {
              return {
                head: Math.round((hitgroups.head / hitgroupDmgTotal) * 100),
                chest: Math.round((hitgroups.chest / hitgroupDmgTotal) * 100),
                stomach: Math.round((hitgroups.stomach / hitgroupDmgTotal) * 100),
                limb: Math.round((hitgroups.limb / hitgroupDmgTotal) * 100),
              };
            }
            return null;
          })(),
          hitgroupBreakdown: pHitgroupV4,
          aimMechanics: pAimMechanicsV4,
          topKillWeapons: topKillWeaponsOut,
          killedByWeapons: Object.entries(killedByWeapons)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([weapon, count]) => ({ weapon, count })),
          mostKilledByOpponent: Object.entries(killedByPlayers)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([opponent, count]) => ({ opponent, count })),
          weaponStatsStatus: pWeaponStatsV2?.status || 'unavailable',
          shotsAvailable: Boolean(pWeaponStatsV2?.shots_available),
        },
        phases: {
          pistol: {
            rounds: pistol.rounds,
            kills: pistol.kills,
            deaths: pistol.deaths,
            adr: calcAdrNullSafe(pistol.dmg, pistol.rounds),
          },
          overtime: ot.rounds
            ? {
                rounds: ot.rounds,
                kills: ot.kills,
                deaths: ot.deaths,
                adr: Math.round((ot.dmg / ot.rounds) * 10) / 10,
              }
            : null,
          multikills: effMultikills,
        },
        notableRounds: { bestRounds, costlyRounds },
        // Phase 1 v1.2.0 + v4.0 structured sections (null when absent on previous documents)
        utilitySummaryV2: p.utility_summary || null,
        tacticalMetrics: pTacV2
          ? {
              status: pTacV2.status || 'unavailable',
              clutches: clutchesNormV2,
              multi_kill_rounds: v2Multikills,
              early_deaths_under_20s: numOrNull(pTacV2.early_deaths_under_20s),
              early_death_pct: numOrNull(pTacV2.early_death_pct),
              post_plant_kills: numOrNull(pTacV2.post_plant_kills),
              post_plant_deaths: numOrNull(pTacV2.post_plant_deaths),
              hotspot_kill_callouts: killHotspots,
              hotspot_death_callouts: deathHotspots,
              hitgroup_breakdown: pHitgroupV4,
              aim_mechanics: pAimMechanicsV4,
              limitation: pTacV2.limitation || null,
            }
          : null,
        sideSplits: pSideSplitsV2,
        weaponStats: pWeaponStatsV2,
        callouts: (killHotspots.length || deathHotspots.length)
          ? { killHotspots, deathHotspots }
          : null,
      };
    });

    const teamsReport = Array.from(teamBuckets.values()).map((tb) => {
      const tUtilV2 = teamUtilV2ByTeamId.get(tb.teamId) || null;
      const tTacV2 = teamTacticalV2ByTeamId.get(tb.teamId) || null;
      const tEconV2 = teamEconV2ByTeamId.get(tb.teamId) || null;
      const tSideV2 = teamSideSplitsV2ByTeamId.get(tb.teamId) || null;
      const ctSplit = tSideV2?.CT || null;
      const tSplit = tSideV2?.T || null;

      const useTeamSideV2CT = Boolean(ctSplit && ctSplit.rounds_played != null && (!deepRounds.length || tb.ctPlayed === 0));
      const useTeamSideV2T = Boolean(tSplit && tSplit.rounds_played != null && (!deepRounds.length || tb.tPlayed === 0));

      const ctPlayedOut = useTeamSideV2CT ? num(ctSplit.rounds_played) : tb.ctPlayed;
      const ctWonOut = useTeamSideV2CT ? num(ctSplit.rounds_won) : tb.ctWon;
      const tPlayedOut = useTeamSideV2T ? num(tSplit.rounds_played) : tb.tPlayed;
      const tWonOut = useTeamSideV2T ? num(tSplit.rounds_won) : tb.tWon;

      const postPlantObj = tTacV2?.post_plant || null;
      const tPlantsOut = postPlantObj?.t_plants != null ? num(postPlantObj.t_plants) : tb.bombPlants;
      const tPostWinsOut = postPlantObj?.t_post_plant_wins != null ? num(postPlantObj.t_post_plant_wins) : (useTeamSideV2T && tSplit.post_plant_rounds_won != null ? num(tSplit.post_plant_rounds_won) : tb.postPlantWins);
      const tPostWinPctOut = postPlantObj?.t_post_plant_win_pct != null ? num(postPlantObj.t_post_plant_win_pct) : (tPlantsOut ? Math.round((tPostWinsOut / tPlantsOut) * 100) : null);
      const ctRetakeAttOut = postPlantObj?.ct_retake_attempts != null ? num(postPlantObj.ct_retake_attempts) : tb.enemyPlantedAgainstCT;
      const ctRetakeWinsOut = postPlantObj?.ct_retake_wins != null ? num(postPlantObj.ct_retake_wins) : (useTeamSideV2CT && ctSplit.retakes_won != null ? num(ctSplit.retakes_won) : tb.ctRetakeWins);
      const ctRetakeWinPctOut = postPlantObj?.ct_retake_win_pct != null ? num(postPlantObj.ct_retake_win_pct) : (ctRetakeAttOut ? Math.round((ctRetakeWinsOut / ctRetakeAttOut) * 100) : null);

      const utilOut = tUtilV2 && tUtilV2.throws
        ? {
            flashbang: tUtilV2.throws.flashbang != null ? num(tUtilV2.throws.flashbang) : tb.utilityThrown.flashbang,
            smokegrenade: tUtilV2.throws.smokegrenade != null ? num(tUtilV2.throws.smokegrenade) : tb.utilityThrown.smokegrenade,
            hegrenade: tUtilV2.throws.hegrenade != null ? num(tUtilV2.throws.hegrenade) : tb.utilityThrown.hegrenade,
            molotov_inc: tUtilV2.throws.molotov_inc != null ? num(tUtilV2.throws.molotov_inc) : tb.utilityThrown.molotov_inc,
            decoy: numOrNull(tUtilV2.throws.decoy),
            total: numOrNull(tUtilV2.throws.total),
            utilityDamage: tUtilV2.total_utility_damage != null ? num(tUtilV2.total_utility_damage) : tb.utilityDamage,
            heDamage: numOrNull(tUtilV2.he_damage),
            molotovDamage: numOrNull(tUtilV2.molotov_damage),
            flashAssists: numOrNull(tUtilV2.flash_assists),
            effectiveBlinds: numOrNull(tUtilV2.effective_blinds),
            enemyBlinds: tUtilV2.enemy_blinds != null ? num(tUtilV2.enemy_blinds) : tb.enemyBlinds,
            teamBlinds: tUtilV2.team_blinds != null ? num(tUtilV2.team_blinds) : tb.teamBlinds,
            selfBlinds: tb.selfBlinds,
            unusedOnDeath: numOrNull(tUtilV2.total_unused_on_death),
            friendlyBlindPct: (() => {
              const eb = tUtilV2.enemy_blinds != null ? num(tUtilV2.enemy_blinds) : tb.enemyBlinds;
              const tmb = tUtilV2.team_blinds != null ? num(tUtilV2.team_blinds) : tb.teamBlinds;
              const sb2 = tb.selfBlinds;
              return eb + tmb + sb2 > 0 ? Math.round(((tmb + sb2) / (eb + tmb + sb2)) * 100) : null;
            })(),
            status: teamUtilOverview?.status || 'available',
          }
        : {
            ...tb.utilityThrown,
            utilityDamage: tb.utilityDamage,
            enemyBlinds: tb.enemyBlinds,
            teamBlinds: tb.teamBlinds,
            selfBlinds: tb.selfBlinds,
            friendlyBlindPct:
              tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds > 0
                ? Math.round(((tb.teamBlinds + tb.selfBlinds) / (tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds)) * 100)
                : 0,
          };

      return {
        teamId: tb.teamId,
        teamName: tb.teamName,
        officialScore: tb.officialScore,
        roundsWonFromEvents: tb.roundsWon,
        roster: tb.rosterNames,
        ctSide: {
          played: ctPlayedOut,
          won: ctWonOut,
          winPct: ctPlayedOut ? Math.round((ctWonOut / ctPlayedOut) * 100) : (useTeamSideV2CT ? numOrNull(ctSplit.win_pct) : 0),
          maxLossStreak: tb.maxLossStreakCT,
          enemyPlantsFaced: ctRetakeAttOut,
          retakeWins: ctRetakeWinsOut,
          retakeWinPct: ctRetakeWinPctOut,
          defuses: tb.ctDefuses,
        },
        tSide: {
          played: tPlayedOut,
          won: tWonOut,
          winPct: tPlayedOut ? Math.round((tWonOut / tPlayedOut) * 100) : (useTeamSideV2T ? numOrNull(tSplit.win_pct) : 0),
          maxLossStreak: tb.maxLossStreakT,
          bombPlants: tPlantsOut,
          postPlantWins: tPostWinsOut,
          postPlantWinPct: tPostWinPctOut,
        },
        pistolRounds: { played: tb.pistolPlayed, won: tb.pistolWon },
        overtimeRounds: tb.otPlayed ? { played: tb.otPlayed, won: tb.otWon } : null,
        openingKillConversion: {
          openingKills: tb.openingKills,
          roundsWonAfterOpeningKill: tb.openingKillRoundWins,
          conversionPct: tb.openingKills ? Math.round((tb.openingKillRoundWins / tb.openingKills) * 100) : null,
        },
        utilitySummary: utilOut,
        winReasons: tb.winReasons,
        // Phase 1 v1.2.0 team tactical, economy & side split summaries (null when absent on v1.1.0)
        sideSplitsV2: tSideV2 || null,
        tacticalSummary: tTacV2
          ? {
              clutches: normalizeClutchSummaryV2(tTacV2.clutches),
              man_advantage: tTacV2.man_advantage || null,
              man_disadvantage: tTacV2.man_disadvantage || null,
              multi_kill_rounds: normalizeMultiKillRoundsV2(tTacV2.multi_kill_rounds),
              early_deaths_under_20s: numOrNull(tTacV2.early_deaths_under_20s),
              post_plant: tTacV2.post_plant || null,
            }
          : null,
        economySummary: normalizeTeamEconomySummaryV2(tEconV2),
      };
    });

    const resolveTeamName = (rawTid) => {
      const tid = mapTeamId(rawTid);
      return tid ? (roster.teamNameById.get(tid) || roster.teamNameById.get(String(rawTid)) || tid) : null;
    };

    const turningPointsRaw = Array.isArray(matchTacticalV2?.turning_points) && matchTacticalV2.turning_points.length
      ? matchTacticalV2.turning_points
      : ovRounds
          .filter((r) => Boolean(r?.is_turning_point))
          .sort((a, b) => num(b.turning_point_score) - num(a.turning_point_score) || num(a.round_number) - num(b.round_number))
          .map((r) => ({
            round_id: r.round_id,
            round_number: r.round_number,
            winner_team_id: r.winner_team_id,
            winner_side: r.winner_side,
            reason: r.turning_point_reason || (isEn ? 'Turning point round' : 'راند چرخشی'),
            tags: [],
            swing_score: r.turning_point_score,
            key_event_ids: r.key_event_ids || [],
          }));
    const turningPointsOut = turningPointsRaw.map((tp) => {
      const ovr = ovRoundByNum.get(Number(tp.round_number));
      return {
        round_id: tp.round_id || ovr?.round_id || null,
        round_number: Number(tp.round_number),
        winner_team_id: mapTeamId(tp.winner_team_id),
        winner_team_name: resolveTeamName(tp.winner_team_id),
        winner_side: tp.winner_side || null,
        reason: tp.reason,
        tags: Array.isArray(tp.tags) ? tp.tags : [],
        swing_score: numOrNull(tp.swing_score),
        bomb_plant_callout: ovr?.bomb_plant_callout || null,
        key_event_ids: Array.isArray(tp.key_event_ids) ? tp.key_event_ids : [],
      };
    });

    const economyOverviewOut = matchEconV2
      ? {
          status: matchEconV2.status || 'unavailable',
          key_economy_rounds: Array.isArray(matchEconV2.key_economy_rounds)
            ? matchEconV2.key_economy_rounds.map((kr) => ({
                round_id: kr.round_id,
                round_number: Number(kr.round_number),
                tag: kr.tag,
                team_id: mapTeamId(kr.team_id),
                team_name: resolveTeamName(kr.team_id),
                winner_team_id: mapTeamId(kr.winner_team_id),
                winner_team_name: resolveTeamName(kr.winner_team_id),
                team_equipment_values: kr.team_equipment_values || null,
              }))
            : [],
          limitation: matchEconV2.limitation || null,
        }
      : null;

    const utilityOverviewOut = teamUtilOverview
      ? {
          status: teamUtilOverview.status || 'unavailable',
          total_throws: teamUtilOverview.total_throws || null,
          deduplication_method: teamUtilOverview.deduplication_method || null,
          limitation: teamUtilOverview.limitation || null,
        }
      : null;

    const tacticalOverviewOut = matchTacticalV2
      ? {
          status: matchTacticalV2.status || 'unavailable',
          turning_points: turningPointsOut,
          limitation: matchTacticalV2.limitation || null,
        }
      : (turningPointsOut.length ? { status: 'available', turning_points: turningPointsOut, limitation: null } : null);

    const bombPlantCalloutsByRound = ovRounds
      .filter((r) => Boolean(r?.bomb_plant_callout))
      .map((r) => ({ round_number: Number(r.round_number), area_callout: r.bomb_plant_callout }));
    const mapCalloutsOverviewOut = {
      status: hasV12MapCallouts ? (covCalloutsStatus !== 'unavailable' ? covCalloutsStatus : 'partial') : 'unavailable',
      callout_mapping_version: deepDoc?.coordinate_system?.callout_mapping_version || null,
      bomb_plant_callouts_by_round: bombPlantCalloutsByRound,
      top_match_kill_areas: aggregateCalloutHotspots(players, 'hotspot_kill_callouts', 5),
      top_match_death_areas: aggregateCalloutHotspots(players, 'hotspot_death_callouts', 5),
    };

    const targetObj = targetPlayerQuery ? matchDossierPlayer(primaryDoc, targetPlayerQuery, dataPlayers, reportDoc) : null;
    const precomputedByPid = new Map();
    if (primaryDoc.coaching_metrics && Array.isArray(primaryDoc.coaching_metrics.player_metrics)) {
      primaryDoc.coaching_metrics.player_metrics.forEach((entry) => {
        if (entry?.player_id) precomputedByPid.set(String(entry.player_id), entry);
      });
    }
    let verdictsResult = null;
    if (deepDoc && Array.isArray(deepDoc.rounds) && deepDoc.rounds.length > 0 && typeof evaluateMatchVerdicts === 'function') {
      try {
        verdictsResult = evaluateMatchVerdicts(deepDoc, primaryDoc);
      } catch {
        verdictsResult = null;
      }
    }
    const enrichedPlayerMetrics = playerMetrics.map((m) => {
      const pVerdicts = verdictsResult?.by_player?.[String(m.player_id)] || null;
      return {
        ...m,
        coachingSignals: buildPlayerCoachingSignals(m, precomputedByPid.get(String(m.player_id)) || null, roundMetricsReliable, pVerdicts),
      };
    });
    const verdictsOverviewOut = verdictsResult
      ? {
          verdict_engine_version: verdictsResult.verdict_engine_version || null,
          is_legacy_demo: verdictsResult.is_legacy_demo ?? null,
          recommend_reupload: verdictsResult.recommend_reupload ?? null,
          reupload_reason_code: verdictsResult.reupload_reason_code || null,
          summary: verdictsResult.summary || null,
          team_mistakes: (Array.isArray(verdictsResult.verdicts) ? verdictsResult.verdicts : [])
            .filter((v) => v && v.polarity === 'mistake' && v.scope === 'team' && v.confidence === 'high')
            .slice(0, 4)
            .map((v) => ({ id: v.id, code: v.code, round_number: v.round_number, area_callout: v.area_callout || null, confidence: v.confidence })),
          top_high_mistakes: (Array.isArray(verdictsResult.verdicts) ? verdictsResult.verdicts : [])
            .filter((v) => v && v.polarity === 'mistake' && v.confidence === 'high')
            .slice(0, 6)
            .map((v) => ({ id: v.id, code: v.code, scope: v.scope, confidence: v.confidence, round_number: v.round_number, area_callout: v.area_callout || null, player_id: v.player_id || null })),
          top_good_plays: (Array.isArray(verdictsResult.good_plays) ? verdictsResult.good_plays : [])
            .filter((v) => v && v.confidence === 'high')
            .slice(0, 4)
            .map((v) => ({ id: v.id, code: v.code, scope: v.scope, confidence: v.confidence, round_number: v.round_number, area_callout: v.area_callout || null, player_id: v.player_id || null })),
        }
      : null;
    const targetMetrics = targetObj ? enrichedPlayerMetrics.find((m) => m.player_id === String(targetObj.player_id)) || null : null;
    const persistedCoachingMetrics = primaryDoc.coaching_metrics && Array.isArray(primaryDoc.coaching_metrics.player_metrics)
      ? {
          schema_version: primaryDoc.coaching_metrics.schema_version || null,
          calculator_version: primaryDoc.coaching_metrics.calculator_version || null,
          player_metrics: primaryDoc.coaching_metrics.player_metrics.filter((entry) =>
            !targetObj || String(entry.player_id) === String(targetObj.player_id)
          ),
        }
      : null;
    const cov = primaryDoc.coverage || {};
    const qStatus = primaryDoc.quality?.status || 'valid';
    const qWarnings = Array.isArray(primaryDoc.quality?.warnings) ? primaryDoc.quality.warnings : [];
    const failedChecks = (Array.isArray(primaryDoc.quality?.checks) ? primaryDoc.quality.checks : []).filter((c) => c.status === 'failed' || c.status === 'warning');
    const unavailableList = [isEn ? 'Team voice communications (Voice Comms)' : 'صدای تیمی و ارتباطات صوتی (Voice Comms)'];
    if (cov.player_positions?.status !== 'available') {
      unavailableList.push(isEn ? 'Exact tick-by-tick player positions & crosshair/POV angles (POV / Snapshots unavailable)' : 'مختصات دقیق لحظه‌به‌لحظه و زاویه دید/کراس‌هیر بازیکن (POV / Snapshots unavailable)');
    } else {
      unavailableList.push(isEn ? 'Exact real-time crosshair placement and player intent cannot be inferred conclusively from snapshots' : 'کراس‌هیر دقیق لحظه‌ای و دلیل نیت بازیکن قابل استنباط قطعی از اسنپ‌شات نیست');
    }
    if (cov.economy?.status === 'unavailable' || cov.economy?.status === 'not_requested') {
      unavailableList.push(isEn ? 'Round economy values & buy data were not extracted in this demo (null does not mean zero)' : 'ارزش اکونومی و خریدهای راند در این دمو استخراج نشده است (null به معنی صفر نیست)');
    }
    if (cov.utility_paths?.status === 'unavailable' || cov.utility_paths?.status === 'not_requested') {
      unavailableList.push(isEn ? 'Grenade trajectory paths (utility_paths) are not recorded in this demo' : 'مسیر حرکتی نارنجک‌ها (utility_paths) در این دمو ثبت نشده است');
    }
    if (cov.grenade_throws?.status !== 'available' && cov.grenade_throws?.status !== 'complete') {
      unavailableList.push(isEn ? 'Total grenade throw counts (grenade_throws) cannot be used definitively without full projectile deduplication' : 'تعداد کل پرتاب نارنجک‌ها (grenade_throws) بدون یکتاسازی کامل قابل استناد قطعی نیست');
    }
    if (!hasV12MapCallouts) {
      unavailableList.push(isEn ? 'Map callout zone names (area_callout) are unavailable in this demo' : 'نام مناطق مپ (area_callout) در این دمو در دسترس نیست');
    }

    return {
      contract_version: primaryDoc.contract_version || null,
      pair_verified: deepDoc ? true : null,
      quality_status: qStatus,
      quality_warnings: qWarnings,
      failed_checks: failedChecks,
      coverage: cov,
      map_name: primaryDoc.match?.map_name || null,
      site_match_id: primaryDoc.match?.site_match_id || null,
      round_count: nonKnifeRounds.length,
      pistol_round_numbers: pistolRoundNumbers,
      round_derived_metrics_reliable: roundMetricsReliable,
      team_score: primaryDoc.match?.team_score || null,
      data_coverage_and_limits: {
        non_knife_rounds_analyzed: nonKnifeRounds.length,
        tick_rate: tickRate,
        deep_loaded: Boolean(deepDoc),
        economy_status: cov.economy?.status || 'unavailable',
        economy_breakdown_status: matchEconV2?.status || 'unavailable',
        snapshots_status: cov.player_positions?.status || 'unavailable',
        shots_status: cov.shots?.status || 'unavailable',
        utility_paths_status: cov.utility_paths?.status || 'unavailable',
        grenade_throws_status: cov.grenade_throws?.status || 'unavailable',
        map_callouts_status: mapCalloutsOverviewOut.status,
        has_v12_utility_summary: hasV12UtilitySummary,
        has_v12_tactical_metrics: hasV12TacticalMetrics,
        has_v12_side_splits: hasV12SideSplits,
        has_v12_economy_breakdown: hasV12EconomyBreakdown,
        has_v12_weapon_stats: hasV12WeaponStats,
        has_v12_map_callouts: hasV12MapCallouts,
        unavailable_in_demo: unavailableList,
      },
      teams_tactical_report: teamsReport,
      utility_overview: utilityOverviewOut,
      tactical_overview: tacticalOverviewOut,
      economy_overview: economyOverviewOut,
      turning_points: turningPointsOut,
      map_callouts_overview: mapCalloutsOverviewOut,
      ...(verdictsOverviewOut ? { verdicts_overview: verdictsOverviewOut } : {}),
      ...(persistedCoachingMetrics ? { precomputed_coaching_metrics: persistedCoachingMetrics } : {}),
      ...(targetMetrics
        ? {
            focused_player_coaching: targetMetrics,
            all_players_compact: enrichedPlayerMetrics.map((m) => ({
              name: m.name,
              teamName: m.teamName,
              kd: m.agg.kd,
              adr: m.agg.adr,
              kast_pct: m.agg.kast_pct,
              ct_kd: m.ct.kd,
              ct_adr: m.ct.adr,
              t_kd: m.t.kd,
              t_adr: m.t.adr,
              ok_od: `${m.openingDuels.kills}/${m.openingDuels.deaths}`,
              untraded_death_pct: m.trades.untradedDeathPct,
              flashes_e_t_s: `${m.flashAudit.enemyBlinds}/${m.flashAudit.teamBlinds}/${m.flashAudit.selfBlinds}`,
              util_total: m.utilityAudit.totalUtilThrown,
              ...(m.tacticalMetrics?.clutches?.wins != null ? { clutches_won: m.tacticalMetrics.clutches.wins } : {}),
              ...(m.tacticalMetrics?.early_deaths_under_20s != null ? { early_deaths: m.tacticalMetrics.early_deaths_under_20s } : {}),
              ...(m.utilityAudit.unusedOnDeath?.total_unused_count != null ? { unused_util_on_death: m.utilityAudit.unusedOnDeath.total_unused_count } : {}),
              ...(m.callouts?.killHotspots?.[0] ? { top_kill_area: m.callouts.killHotspots[0].area_callout } : {}),
              ...(m.callouts?.deathHotspots?.[0] ? { top_death_area: m.callouts.deathHotspots[0].area_callout } : {}),
              ...(m.aimAndWeapons.topKillWeapons?.[0] ? { top_weapon: m.aimAndWeapons.topKillWeapons[0].weapon } : {}),
              ...(m.tacticalMetrics?.aim_mechanics?.aim_rating != null ? { aim_rating: m.tacticalMetrics.aim_mechanics.aim_rating } : {}),
              ...(m.coachingSignals?.top_strengths?.[0] ? { top_strength: m.coachingSignals.top_strengths[0].metric } : {}),
              ...(m.coachingSignals?.top_weaknesses?.[0] ? { top_weakness: m.coachingSignals.top_weaknesses[0].metric } : {}),
            })),
          }
        : {
            players_coaching_profiles: enrichedPlayerMetrics,
          }),
    };
  }

  // Legacy cs2-match-dossier path
  const dossier = primaryDoc;
  const allLegacyRounds = Array.isArray(dossier.rounds) ? dossier.rounds : [];
  const isLegacyKnifeRound = (r) => Boolean(r && (r.is_knife_round === true || r.phase === 'knife' || r?.result?.is_knife_round === true));
  const hasLegacyKnife = allLegacyRounds.some(isLegacyKnifeRound);
  const rounds = allLegacyRounds.filter((r) => !isLegacyKnifeRound(r));
  const timeline = Array.isArray(dossier.event_timeline) ? dossier.event_timeline : [];
  const roundInfoMap = new Map();
  const eventsByRound = new Map();
  timeline.forEach((ev) => {
    const rn = Number(ev?.round_number);
    if (!Number.isFinite(rn) || rn <= 0) return;
    if (!eventsByRound.has(rn)) eventsByRound.set(rn, []);
    eventsByRound.get(rn).push(ev);
  });

  const [teamAId, teamBId] = roster.teams.map((t) => t.teamId);
  let legacyLiveOrdinal = 0;
  rounds.forEach((r) => {
    legacyLiveOrdinal += 1;
    const rn = Number(r.round_number);
    const votes = { [teamAId]: { CT: 0, T: 0 }, [teamBId]: { CT: 0, T: 0 } };
    (r.players || []).forEach((rp) => {
      const tid = roster.playerTeamById.get(String(rp.player_id));
      if (tid && votes[tid] && (rp.side === 'CT' || rp.side === 'T')) {
        votes[tid][rp.side] += 1;
      }
    });
    const ctTeamId = votes[teamAId].CT + votes[teamBId].T >= votes[teamBId].CT + votes[teamAId].T ? teamAId : teamBId;
    const tTeamId = ctTeamId === teamAId ? teamBId : teamAId;
    const wSide = r?.result?.winner_side === 'CT' || r?.result?.winner_side === 'T' ? r.result.winner_side : null;
    const winnerTeamId = wSide === 'CT' ? ctTeamId : wSide === 'T' ? tTeamId : null;
    const reasonCode = Number(r?.result?.reason || 0);
    const rEvs = eventsByRound.get(rn) || [];
    const isLegacyBombAction = (e, kind) => {
      if (!e) return false;
      const evType = String(e.type || '').toLowerCase();
      if (evType === `bomb_${kind}` || evType === `bomb_${kind}ed`) return true;
      if (evType !== 'bomb') return false;
      const evName = String(e.event || e.data?.event || e.data?.action || '').toLowerCase();
      return evName.includes(kind) && !evName.includes('begin') && !evName.includes('abort');
    };
    const bombDefused = rEvs.some((e) => isLegacyBombAction(e, 'defus')) || reasonCode === 7;
    const bombPlanted = rEvs.some((e) => isLegacyBombAction(e, 'plant')) || bombDefused || reasonCode === 1;
    const rEvsSorted = [...rEvs].sort((a, b) => num(a?.tick) - num(b?.tick));
    const firstKill = rEvsSorted.find((e) => isValidOpeningKillEvent(e, {
      resolveTeam: (id) => roster.playerTeamById.get(String(id)) || null,
    })) || null;
    const isPistol = hasLegacyKnife ? (legacyLiveOrdinal === 1 || legacyLiveOrdinal === 13) : (rn === 1 || rn === 13);
    const isOT = r?.phase === 'overtime' || (hasLegacyKnife ? legacyLiveOrdinal >= 25 : rn >= 25);

    roundInfoMap.set(rn, {
      roundNumber: rn,
      ctTeamId,
      tTeamId,
      wSide,
      winnerTeamId,
      reasonCode,
      reasonLabel: CS2_ROUND_END_REASON_LABELS[reasonCode] || `کد ${reasonCode || 'نامشخص'}`,
      bombPlanted,
      bombDefused,
      isPistol,
      isOT,
    });

    const ctBucket = teamBuckets.get(ctTeamId);
    const tBucket = teamBuckets.get(tTeamId);
    if (ctBucket && tBucket) {
      ctBucket.ctPlayed += 1;
      tBucket.tPlayed += 1;
      if (isPistol) { ctBucket.pistolPlayed += 1; tBucket.pistolPlayed += 1; }
      if (isOT) { ctBucket.otPlayed += 1; tBucket.otPlayed += 1; }
      if (bombPlanted) {
        tBucket.bombPlants += 1;
        ctBucket.enemyPlantedAgainstCT += 1;
        if (wSide === 'T') tBucket.postPlantWins += 1;
        if (wSide === 'CT') ctBucket.ctRetakeWins += 1;
      }
      if (bombDefused) ctBucket.ctDefuses += 1;
      if (firstKill?.attacker_id) {
        const fkTeam = roster.playerTeamById.get(String(firstKill.attacker_id));
        if (fkTeam && teamBuckets.has(fkTeam)) {
          const fb = teamBuckets.get(fkTeam);
          fb.openingKills += 1;
          if (fkTeam === winnerTeamId) fb.openingKillRoundWins += 1;
        }
      }
      if (wSide === 'CT') {
        ctBucket.roundsWon += 1; ctBucket.ctWon += 1;
        if (isPistol) ctBucket.pistolWon += 1;
        if (isOT) ctBucket.otWon += 1;
        ctBucket._curLossCT = 0; tBucket._curLossT += 1;
        tBucket.maxLossStreakT = Math.max(tBucket.maxLossStreakT, tBucket._curLossT);
        if (reasonCode === 7) ctBucket.winReasons.bomb_defused += 1;
        else if (reasonCode === 12) ctBucket.winReasons.time_expired += 1;
        else ctBucket.winReasons.ct_elim += 1;
      } else if (wSide === 'T') {
        tBucket.roundsWon += 1; tBucket.tWon += 1;
        if (isPistol) tBucket.pistolWon += 1;
        if (isOT) tBucket.otWon += 1;
        tBucket._curLossT = 0; ctBucket._curLossCT += 1;
        ctBucket.maxLossStreakCT = Math.max(ctBucket.maxLossStreakCT, ctBucket._curLossCT);
        if (reasonCode === 1) tBucket.winReasons.bomb_exploded += 1;
        else tBucket.winReasons.t_elim += 1;
      }
    }
  });

  const tradedVictimEvents = new Set();
  for (const [rn, rEvs] of eventsByRound.entries()) {
    if (!roundInfoMap.has(rn)) continue;
    const kills = rEvs.filter((e) => isValidOpeningKillEvent(e, {
      resolveTeam: (id) => roster.playerTeamById.get(String(id)) || null,
    })).sort((a, b) => num(a.tick) - num(b.tick));
    for (let i = 0; i < kills.length; i++) {
      const k1 = kills[i];
      const v1 = String(k1.victim_id || '');
      const v1Team = v1 ? (roster.playerTeamById.get(v1) || null) : null;
      for (let j = i + 1; j < kills.length; j++) {
        const k2 = kills[j];
        const dt = num(k2.tick) - num(k1.tick);
        if (dt < 0) continue;
        if (dt > tradeWindowTicks) break;
        const a2 = String(k2.attacker_id || '');
        const a2Team = a2 ? (roster.playerTeamById.get(a2) || null) : null;
        const sameTeamTrade = (a2Team && v1Team)
          ? a2Team === v1Team
          : Boolean(k2.attacker_side && k1.victim_side && k2.attacker_side === k1.victim_side);
        if (k2.victim_id === k1.attacker_id && a2 !== v1 && sameTeamTrade) {
          tradedVictimEvents.add(k1);
          break;
        }
      }
    }
  }

  const playerMetrics = players.map((p) => {
    const pid = String(p.player_id);
    const info = lookup.get(String(p.steamid)) || {};
    const displayName = info.displayName || p.display_name;
    const teamId = roster.playerTeamById.get(pid) || null;
    const teamName = teamId ? roster.teamNameById.get(teamId) || teamId : 'نامشخص';
    const agg = p.match_aggregate_from_decoder || {};

    const ct = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
    const t = { rounds: 0, kills: 0, deaths: 0, assists: 0, dmg: 0, dmgRecv: 0, ok: 0, od: 0, hs: 0, tk: 0 };
    const pistol = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
    const ot = { rounds: 0, kills: 0, deaths: 0, dmg: 0 };
    const multikills = { k2: 0, k3: 0, k4: 0, k5: 0 };
    const utilThrown = { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0 };
    let zeroUtilRounds = 0;
    let knifeShots = 0;
    let openKillTeamWins = 0;
    let openKillTotal = 0;
    let openDeathTeamWins = 0;
    let openDeathTotal = 0;
    const roundDigests = [];

    (p.rounds || []).forEach((pr) => {
      const rn = Number(pr.round_number);
      const rInfo = roundInfoMap.get(rn);
      if (!rInfo) return;
      const st = pr.stats || {};
      const side = pr.side === 'CT' || pr.side === 'T' ? pr.side : null;
      const sideBucket = side === 'CT' ? ct : side === 'T' ? t : null;

      const rk = num(st.kills), rd = num(st.deaths), ra = num(st.assists), rdmg = num(st.damage_dealt);
      const rrecv = num(st.damage_received), rok = num(st.opening_kills), rod = num(st.opening_deaths), rhs = num(st.headshot_kills), rtk = num(st.trade_kills);
      if (sideBucket) {
        sideBucket.rounds += 1; sideBucket.kills += rk; sideBucket.deaths += rd; sideBucket.assists += ra;
        sideBucket.dmg += rdmg; sideBucket.dmgRecv += rrecv; sideBucket.ok += rok; sideBucket.od += rod; sideBucket.hs += rhs; sideBucket.tk += rtk;
      }
      if (rInfo.isPistol) { pistol.rounds += 1; pistol.kills += rk; pistol.deaths += rd; pistol.dmg += rdmg; }
      if (rInfo.isOT) { ot.rounds += 1; ot.kills += rk; ot.deaths += rd; ot.dmg += rdmg; }
      multikills.k2 += num(st['2k_rounds']); multikills.k3 += num(st['3k_rounds']); multikills.k4 += num(st['4k_rounds']); multikills.k5 += num(st['5k_rounds']);
      if (rok > 0) { openKillTotal += 1; if (teamId && rInfo.winnerTeamId === teamId) openKillTeamWins += 1; }
      if (rod > 0) { openDeathTotal += 1; if (teamId && rInfo.winnerTeamId === teamId) openDeathTeamWins += 1; }

      let roundUtilCount = 0;
      const sbw = st.shots_by_weapon || {};
      Object.entries(sbw).forEach(([wName, cnt]) => {
        const c = num(cnt);
        if (!c) return;
        const slug = cleanWeaponSlug(wName);
        if (slug.includes('knife') || slug.includes('bayonet') || slug.includes('karambit')) knifeShots += c;
        const uType = classifyUtilityWeapon(wName);
        if (uType) { utilThrown[uType] += c; if (uType !== 'decoy') roundUtilCount += c; }
      });
      if (roundUtilCount === 0) zeroUtilRounds += 1;
      if (teamId && teamBuckets.has(teamId)) {
        const tb = teamBuckets.get(teamId);
        Object.entries(sbw).forEach(([wName, cnt]) => {
          const uType = classifyUtilityWeapon(wName);
          if (uType && uType !== 'decoy') tb.utilityThrown[uType] += num(cnt);
        });
      }

      roundDigests.push({
        roundNumber: rn,
        side: side || '?',
        wonRound: Boolean(teamId && rInfo.winnerTeamId === teamId),
        kills: rk, deaths: rd, damage: rdmg, openingKill: rok, openingDeath: rod, utilThrown: roundUtilCount,
        reasonLabel: rInfo.reasonLabel,
        impactScore: rk * 2 + (rok ? 1.5 : 0) + rtk * 0.8 + rdmg / 100 - rd * 1.1 - rod * 1.5,
      });
    });

    const killWeapons = {}, killHsWeapons = {}, killedByWeapons = {}, killedByPlayers = {};
    const hitgroups = { head: 0, chest: 0, stomach: 0, limb: 0 };
    let hitgroupDmgTotal = 0, heDamage = 0, molotovDamage = 0, deathsTotal = 0, deathsTraded = 0;
    let enemyBlinds = 0, effectiveEnemyBlinds = 0, enemyBlindDurSum = 0, teamBlinds = 0, teamBlindDurSum = 0, selfBlinds = 0, selfBlindDurSum = 0;
    const teamBlindRounds = {};

    timeline.forEach((ev) => {
      if (!roundInfoMap.has(Number(ev?.round_number))) return;
      if (ev.type === 'kill') {
        const aTeam = ev.attacker_id ? roster.playerTeamById.get(String(ev.attacker_id)) : null;
        const vTeam = ev.victim_id ? roster.playerTeamById.get(String(ev.victim_id)) : null;
        const isSelfKill = Boolean(ev.attacker_id && ev.victim_id && ev.attacker_id === ev.victim_id);
        const isSameTeamKill = Boolean(
          !isSelfKill && (
            ev.teamkill === true ||
            (aTeam && vTeam && aTeam === vTeam) ||
            (!aTeam && !vTeam && ev.attacker_side && ev.victim_side && ev.attacker_side === ev.victim_side)
          )
        );
        const isCredited = ev.credits_player_kill_stat !== false && Boolean(ev.attacker_id) && !isSelfKill && !isSameTeamKill;
        if (isCredited && ev.attacker_id === pid) {
          const w = cleanWeaponSlug(ev.weapon);
          killWeapons[w] = (killWeapons[w] || 0) + 1;
          if (ev.headshot) killHsWeapons[w] = (killHsWeapons[w] || 0) + 1;
        }
        if (ev.victim_id === pid) {
          if (isCredited) {
            deathsTotal += 1;
            if (tradedVictimEvents.has(ev)) deathsTraded += 1;
          }
          const kw = cleanWeaponSlug(ev.weapon);
          killedByWeapons[kw] = (killedByWeapons[kw] || 0) + 1;
          const killerName = resolveDossierActorLabel(ev.attacker_id, lookup) || ev.attacker_id;
          if (killerName) killedByPlayers[killerName] = (killedByPlayers[killerName] || 0) + 1;
        }
      } else if (ev.type === 'damage' && ev.attacker_id === pid && ev.victim_id && ev.victim_id !== pid) {
        const aTeam = roster.playerTeamById.get(pid) || null;
        const vTeam = roster.playerTeamById.get(String(ev.victim_id)) || null;
        const isSameTeamDmg = Boolean((aTeam && vTeam) ? aTeam === vTeam : (ev.attacker_side && ev.victim_side && ev.attacker_side === ev.victim_side));
        if (!isSameTeamDmg) {
          const dmgH = num(ev.damage_health_real ?? ev.dmg_health_real ?? ev.damage_health ?? ev.dmg_health ?? ev.damage);
          const w = cleanWeaponSlug(ev.weapon);
          if (w.includes('hegrenade')) heDamage += dmgH;
          else if (w.includes('inferno') || w.includes('molotov') || w.includes('incgrenade')) molotovDamage += dmgH;
          const hg = isBallisticWeaponSlug(w) ? classifyHitgroupBucket(ev.hitgroup) : null;
          if (hg && dmgH > 0) { hitgroups[hg] += dmgH; hitgroupDmgTotal += dmgH; }
        }
      } else if (ev.type === 'blind' && ev.attacker_id === pid) {
        const dur = Math.max(0, num(ev.duration_seconds));
        const countsAsBlind = dur >= 0.1;
        const aTeam = roster.playerTeamById.get(pid) || null;
        const vTeam = ev.victim_id ? (roster.playerTeamById.get(String(ev.victim_id)) || null) : null;
        const isSameTeamBlind = Boolean(
          ev.victim_id && ev.victim_id !== pid && ((aTeam && vTeam) ? aTeam === vTeam : (ev.attacker_side && ev.victim_side && ev.attacker_side === ev.victim_side))
        );
        if (ev.victim_id === pid) {
          selfBlindDurSum += dur;
          if (countsAsBlind) {
            selfBlinds += 1;
            if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).selfBlinds += 1;
          }
        } else if (isSameTeamBlind) {
          teamBlindDurSum += dur;
          if (countsAsBlind) {
            teamBlinds += 1;
            const rn = Number(ev.round_number);
            teamBlindRounds[rn] = (teamBlindRounds[rn] || 0) + 1;
            if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).teamBlinds += 1;
          }
        } else if (ev.victim_id) {
          enemyBlindDurSum += dur;
          if (countsAsBlind) {
            enemyBlinds += 1;
            if (teamId && teamBuckets.has(teamId)) teamBuckets.get(teamId).enemyBlinds += 1;
          }
          if (dur >= 1.0) effectiveEnemyBlinds += 1;
        }
      }
    });

    if (teamId && teamBuckets.has(teamId)) {
      teamBuckets.get(teamId).utilityDamage += num(agg.utility_damage) || (heDamage + molotovDamage);
    }

    const roundsPlayed = agg.rounds_played != null ? Math.max(0, Math.round(num(agg.rounds_played))) : rounds.length;
    const totalKills = num(agg.kills), totalDeaths = num(agg.deaths);
    const totalBlinds = enemyBlinds + teamBlinds + selfBlinds;
    const totalUtilCount = utilThrown.flashbang + utilThrown.smokegrenade + utilThrown.hegrenade + utilThrown.molotov_inc + (utilThrown.decoy || 0);
    const formatSide = (b) => ({
      rounds: b.rounds, kills: b.kills, deaths: b.deaths, assists: b.assists, dmg: Math.round(b.dmg * 10) / 10,
      kd: b.rounds > 0 ? calcKdNullSafe(b.kills, b.deaths) : null,
      adr: calcAdrNullSafe(b.dmg, b.rounds),
      hsPct: calcHsPercentNullSafe(b.hs, b.kills),
      openingKills: b.ok, openingDeaths: b.od,
      openingWinPct: b.ok + b.od > 0 ? Math.round((b.ok / (b.ok + b.od)) * 100) : null,
      tradeKills: b.tk,
      damageReceivedPerRound: calcAdrNullSafe(b.dmgRecv, b.rounds),
    });

    const sortedRounds = [...roundDigests].sort((a, b) => b.impactScore - a.impactScore);
    const bestRounds = sortedRounds.slice(0, 3).map((r) => ({
      roundNumber: r.roundNumber, side: r.side, wonRound: r.wonRound, kills: r.kills, deaths: r.deaths, damage: r.damage, openingKill: r.openingKill,
    }));
    const costlyRounds = [...roundDigests]
      .sort((a, b) => {
        const aCost = (a.openingDeath ? 3 : 0) + (teamBlindRounds[a.roundNumber] || 0) * 1.4 + (a.deaths && !a.kills ? 1.5 : 0) - a.kills;
        const bCost = (b.openingDeath ? 3 : 0) + (teamBlindRounds[b.roundNumber] || 0) * 1.4 + (b.deaths && !b.kills ? 1.5 : 0) - b.kills;
        return bCost - aCost || a.impactScore - b.impactScore;
      })
      .slice(0, 3)
      .map((r) => ({
        roundNumber: r.roundNumber, side: r.side, wonRound: r.wonRound, kills: r.kills, deaths: r.deaths,
        openingDeath: r.openingDeath, teamBlindsInRound: teamBlindRounds[r.roundNumber] || 0, utilThrown: r.utilThrown, reasonLabel: r.reasonLabel,
      }));

    return {
      player_id: pid, steamid: String(p.steamid || ''), site_player_id: p.site_player_id || null,
      name: displayName, teamId, teamName,
      agg: {
        rounds_played: roundsPlayed, kills: totalKills, deaths: totalDeaths, assists: num(agg.assists),
        kd: roundsPlayed === 0 && totalKills === 0 && totalDeaths === 0 ? null : Math.round((totalDeaths ? totalKills / totalDeaths : totalKills) * 100) / 100,
        damage: agg.dmg != null ? Math.round(num(agg.dmg)) : Math.round(ct.dmg + t.dmg),
        adr: roundsPlayed === 0 ? null : (agg.adr != null ? Math.round(num(agg.adr) * 10) / 10 : calcAdrNullSafe(ct.dmg + t.dmg, roundsPlayed)),
        hs_percent: totalKills > 0 && agg.hs_percent != null ? Math.min(100, Math.max(0, Math.round(num(agg.hs_percent)))) : null,
        kast_pct: roundsPlayed === 0 || agg.kast == null ? null : Math.round(num(agg.kast) <= 1 ? num(agg.kast) * 100 : num(agg.kast)),
        mvps: num(agg.mvps), clutches_won: num(agg.clutches_won), utility_damage: num(agg.utility_damage), flash_assists: num(agg.flash_assists),
      },
      ct: formatSide(ct), t: formatSide(t),
      openingDuels: {
        kills: ct.ok + t.ok, deaths: ct.od + t.od, diff: ct.ok + t.ok - (ct.od + t.od),
        winPct: ct.ok + t.ok + ct.od + t.od > 0 ? Math.round(((ct.ok + t.ok) / (ct.ok + t.ok + ct.od + t.od)) * 100) : null,
        teamWinPctOnOpeningKill: openKillTotal ? Math.round((openKillTeamWins / openKillTotal) * 100) : null,
        teamWinPctOnOpeningDeath: openDeathTotal ? Math.round((openDeathTeamWins / openDeathTotal) * 100) : null,
      },
      trades: calcTradeSummaryNullSafe(ct.tk + t.tk, deathsTotal, Math.max(0, deathsTotal - deathsTraded)),
      flashAudit: {
        flashesThrown: utilThrown.flashbang, enemyBlinds, effectiveEnemyBlinds,
        enemyBlindDurationSec: enemyBlinds > 0 || enemyBlindDurSum > 0 ? Math.round(enemyBlindDurSum * 100) / 100 : null,
        avgEnemyBlindSec: enemyBlinds > 0 ? Math.round((enemyBlindDurSum / enemyBlinds) * 100) / 100 : null,
        teamBlinds,
        teamBlindDurationSec: teamBlinds > 0 || teamBlindDurSum > 0 ? Math.round(teamBlindDurSum * 100) / 100 : null,
        selfBlinds,
        selfBlindDurationSec: selfBlinds > 0 || selfBlindDurSum > 0 ? Math.round(selfBlindDurSum * 100) / 100 : null,
        friendlyBlindPct: totalBlinds ? Math.round(((teamBlinds + selfBlinds) / totalBlinds) * 100) : 0,
        flashAssists: num(agg.flash_assists),
      },
      utilityAudit: {
        ...utilThrown, totalUtilThrown: totalUtilCount,
        utilPer10Rounds: roundsPlayed > 0 ? Math.round((totalUtilCount / roundsPlayed) * 100) / 10 : null,
        zeroUtilRounds, zeroUtilRoundsPct: roundsPlayed > 0 ? Math.round((zeroUtilRounds / roundsPlayed) * 100) : null,
        heDamage, molotovDamage, knifeShots,
      },
      aimAndWeapons: {
        hitgroupDamagePct: hitgroupDmgTotal
          ? { head: Math.round((hitgroups.head / hitgroupDmgTotal) * 100), chest: Math.round((hitgroups.chest / hitgroupDmgTotal) * 100), stomach: Math.round((hitgroups.stomach / hitgroupDmgTotal) * 100), limb: Math.round((hitgroups.limb / hitgroupDmgTotal) * 100) }
          : null,
        hitgroupBreakdown: null,
        aimMechanics: null,
        topKillWeapons: Object.entries(killWeapons).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([weapon, kills]) => ({ weapon, kills, hsPct: calcHsPercentNullSafe(killHsWeapons[weapon] || 0, kills) })),
        killedByWeapons: Object.entries(killedByWeapons).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([weapon, count]) => ({ weapon, count })),
        mostKilledByOpponent: Object.entries(killedByPlayers).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([opponent, count]) => ({ opponent, count })),
      },
      phases: {
        pistol: { rounds: pistol.rounds, kills: pistol.kills, deaths: pistol.deaths, adr: calcAdrNullSafe(pistol.dmg, pistol.rounds) },
        overtime: ot.rounds ? { rounds: ot.rounds, kills: ot.kills, deaths: ot.deaths, adr: calcAdrNullSafe(ot.dmg, ot.rounds) } : null,
        multikills,
      },
      notableRounds: { bestRounds, costlyRounds },
    };
  });

  const teamsReport = Array.from(teamBuckets.values()).map((tb) => ({
    teamId: tb.teamId, teamName: tb.teamName, officialScore: tb.officialScore, roundsWonFromEvents: tb.roundsWon, roster: tb.rosterNames,
    ctSide: { played: tb.ctPlayed, won: tb.ctWon, winPct: tb.ctPlayed ? Math.round((tb.ctWon / tb.ctPlayed) * 100) : 0, maxLossStreak: tb.maxLossStreakCT, enemyPlantsFaced: tb.enemyPlantedAgainstCT, retakeWins: tb.ctRetakeWins, retakeWinPct: tb.enemyPlantedAgainstCT ? Math.round((tb.ctRetakeWins / tb.enemyPlantedAgainstCT) * 100) : null, defuses: tb.ctDefuses },
    tSide: { played: tb.tPlayed, won: tb.tWon, winPct: tb.tPlayed ? Math.round((tb.tWon / tb.tPlayed) * 100) : 0, maxLossStreak: tb.maxLossStreakT, bombPlants: tb.bombPlants, postPlantWins: tb.postPlantWins, postPlantWinPct: tb.bombPlants ? Math.round((tb.postPlantWins / tb.bombPlants) * 100) : null },
    pistolRounds: { played: tb.pistolPlayed, won: tb.pistolWon },
    overtimeRounds: tb.otPlayed ? { played: tb.otPlayed, won: tb.otWon } : null,
    openingKillConversion: { openingKills: tb.openingKills, roundsWonAfterOpeningKill: tb.openingKillRoundWins, conversionPct: tb.openingKills ? Math.round((tb.openingKillRoundWins / tb.openingKills) * 100) : null },
    utilitySummary: { ...tb.utilityThrown, utilityDamage: tb.utilityDamage, enemyBlinds: tb.enemyBlinds, teamBlinds: tb.teamBlinds, selfBlinds: tb.selfBlinds, friendlyBlindPct: tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds > 0 ? Math.round(((tb.teamBlinds + tb.selfBlinds) / (tb.enemyBlinds + tb.teamBlinds + tb.selfBlinds)) * 100) : 0 },
    winReasons: tb.winReasons,
  }));

  const legacyWarnings = Array.isArray(dossier.coverage?.warnings) ? dossier.coverage.warnings : [];
  const enrichedLegacyMetrics = playerMetrics.map((m) => ({
    ...m,
    coachingSignals: buildPlayerCoachingSignals(m, null, legacyWarnings.length === 0),
  }));
  const targetObj = targetPlayerQuery ? matchDossierPlayer(dossier, targetPlayerQuery, dataPlayers) : null;
  const targetMetrics = targetObj ? enrichedLegacyMetrics.find((m) => m.player_id === String(targetObj.player_id)) || null : null;
  const hasEconomy = rounds.some((r) => Array.isArray(r.economy_by_side) && r.economy_by_side.length > 0);
  const hasDurations = rounds.some((r) => num(r.duration_seconds_live) > 0);

  return {
    contract_version: dossier.contract_version || dossier.schema_version || null,
    pair_verified: null,
    quality_status: legacyWarnings.length ? 'degraded' : 'valid',
    quality_warnings: legacyWarnings,
    map_name: dossier.match?.map_name || null,
    site_match_id: dossier.match?.site_match_id || null,
    round_count: rounds.length,
    score_by_side_total: dossier.summary?.score_by_side || dossier.match?.rounds_won_by_round_end_side || null,
    team_score: dossier.match?.team_score || null,
    data_coverage_and_limits: {
      non_knife_rounds_analyzed: rounds.length,
      tick_rate: tickRate,
      has_economy_by_side: hasEconomy,
      has_round_live_durations: hasDurations,
      has_raw_grenade_coords_ref: Boolean(dossier.raw_archive_reference),
      has_v12_utility_summary: false,
      has_v12_tactical_metrics: false,
      has_v12_side_splits: false,
      has_v12_economy_breakdown: false,
      has_v12_weapon_stats: false,
      has_v12_map_callouts: false,
      unavailable_in_dossier: isEn
        ? [
            'Team voice communications (Voice Comms)',
            'Exact tick-by-tick player positions & crosshair/POV angles',
            ...(hasEconomy ? [] : ['Round economy/buy values in economy_by_side are empty in this file (purchases can only be inspected from raw)']),
          ]
        : [
            'صدای تیمی و ارتباطات صوتی (Voice Comms)',
            'مختصات دقیق لحظه‌به‌لحظه و زاویه دید/کراس‌هیر بازیکن (POV / Crosshair placement)',
            ...(hasEconomy ? [] : ['جزئیات ارزش اکونومی/خرید هر راند در economy_by_side این فایل خالی است (برای خریدها فقط می‌توان از raw بررسی کرد)']),
          ],
    },
    teams_tactical_report: teamsReport,
    utility_overview: null,
    tactical_overview: null,
    economy_overview: null,
    turning_points: [],
    map_callouts_overview: null,
    ...(targetMetrics
      ? {
          focused_player_coaching: targetMetrics,
          all_players_compact: enrichedLegacyMetrics.map((m) => ({
            name: m.name, teamName: m.teamName, kd: m.agg.kd, adr: m.agg.adr, kast_pct: m.agg.kast_pct,
            ct_kd: m.ct.kd, ct_adr: m.ct.adr, t_kd: m.t.kd, t_adr: m.t.adr,
            ok_od: `${m.openingDuels.kills}/${m.openingDuels.deaths}`, untraded_death_pct: m.trades.untradedDeathPct,
            flashes_e_t_s: `${m.flashAudit.enemyBlinds}/${m.flashAudit.teamBlinds}/${m.flashAudit.selfBlinds}`, util_total: m.utilityAudit.totalUtilThrown,
            ...(m.coachingSignals?.top_strengths?.[0] ? { top_strength: m.coachingSignals.top_strengths[0].metric } : {}),
            ...(m.coachingSignals?.top_weaknesses?.[0] ? { top_weakness: m.coachingSignals.top_weaknesses[0].metric } : {}),
          })),
        }
      : {
          players_coaching_profiles: enrichedLegacyMetrics,
        }),
  };
}
