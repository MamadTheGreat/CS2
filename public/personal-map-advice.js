/*!
 * CS2 Coach — Personal Map Analyzer & Premier/FACEIT Pick-Ban Recommender (Action 3.2.2)
 * Universal UMD module (Browser + Node CommonJS) computing deterministic per-map rankings,
 * first-pick & priority-ban suggestions, CT vs T demo side splits, and sample confidence
 * exclusively from the individual player's personal match/demo history (zero lobby leakage).
 */
(function initCS2PersonalMapAdvice(rootFactory) {
  const api = rootFactory(typeof window !== 'undefined' ? window : globalThis);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.CS2PersonalMapAdvice = api;
  }
})(function createCS2PersonalMapAdvice() {
  const ACTIVE_COMPETITIVE_MAPS = Object.freeze([
    Object.freeze({ key: 'de_mirage', shortKey: 'mirage', label: 'Mirage' }),
    Object.freeze({ key: 'de_inferno', shortKey: 'inferno', label: 'Inferno' }),
    Object.freeze({ key: 'de_dust2', shortKey: 'dust2', label: 'Dust II' }),
    Object.freeze({ key: 'de_nuke', shortKey: 'nuke', label: 'Nuke' }),
    Object.freeze({ key: 'de_ancient', shortKey: 'ancient', label: 'Ancient' }),
    Object.freeze({ key: 'de_anubis', shortKey: 'anubis', label: 'Anubis' }),
    Object.freeze({ key: 'de_overpass', shortKey: 'overpass', label: 'Overpass' }),
    Object.freeze({ key: 'de_train', shortKey: 'train', label: 'Train' }),
    Object.freeze({ key: 'de_vertigo', shortKey: 'vertigo', label: 'Vertigo' }),
  ]);

  const MAP_META_BY_KEY = new Map(ACTIVE_COMPETITIVE_MAPS.map((m) => [m.key, m]));
  const MAP_ALIASES = Object.freeze({
    mirage: 'de_mirage',
    demirage: 'de_mirage',
    inferno: 'de_inferno',
    deinferno: 'de_inferno',
    dust2: 'de_dust2',
    dustii: 'de_dust2',
    dedust2: 'de_dust2',
    dedustii: 'de_dust2',
    nuke: 'de_nuke',
    denuke: 'de_nuke',
    ancient: 'de_ancient',
    deancient: 'de_ancient',
    anubis: 'de_anubis',
    deanubis: 'de_anubis',
    overpass: 'de_overpass',
    deoverpass: 'de_overpass',
    train: 'de_train',
    detrain: 'de_train',
    vertigo: 'de_vertigo',
    devertigo: 'de_vertigo',
  });

  function numVal(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function roundVal(v, decimals = 1) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    const f = Math.pow(10, Math.max(0, Math.min(4, decimals)));
    const r = Math.round(n * f) / f;
    return Object.is(r, -0) ? 0 : r;
  }

  function normalizeMapInfo(rawMap) {
    const str = String(rawMap || '').trim();
    if (!str) return { key: 'unknown', shortKey: 'unknown', label: 'Unknown', isActivePool: false };
    const bare = str.split('/').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
    const mappedKey = MAP_ALIASES[bare];
    if (mappedKey && MAP_META_BY_KEY.has(mappedKey)) {
      const meta = MAP_META_BY_KEY.get(mappedKey);
      return { key: meta.key, shortKey: meta.shortKey, label: meta.label, isActivePool: true };
    }
    const cleanSlug = str.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'custom';
    const cleanLabel = str.replace(/^de_/i, '').replace(/[_-]+/g, ' ').trim();
    return {
      key: cleanSlug,
      shortKey: cleanSlug.replace(/^de_/, ''),
      label: cleanLabel ? cleanLabel.charAt(0).toUpperCase() + cleanLabel.slice(1) : str,
      isActivePool: false,
    };
  }

  function normalizeModeFilter(rawMode) {
    const m = String(rawMode || 'all').trim().toLowerCase();
    if (['all', 'premier', 'faceit', 'competitive'].includes(m)) return m;
    return 'all';
  }

  function normalizeMatchRating(stats = {}, fallbackScore10 = null) {
    const s = stats && typeof stats === 'object' ? stats : {};
    if (fallbackScore10 !== null && fallbackScore10 !== undefined && Number.isFinite(Number(fallbackScore10)) && Number(fallbackScore10) > 0) {
      return Math.max(0, Math.min(10, Number(fallbackScore10)));
    }
    const k = numVal(s.kills);
    const d = numVal(s.deaths);
    const a = numVal(s.assists);
    const adr = numVal(s.adr);
    const hs = Math.min(100, Math.max(0, numVal(s.hs)));
    const mvp = numVal(s.mvp);
    const kd = d > 0 ? k / d : k;
    const raw = (kd * 2.4) + (adr / 38) + (a * 0.11) + (mvp * 0.22) + (hs * 0.012);
    return Math.max(1, Math.min(10, Math.round(raw * 100) / 100));
  }

  function normalizeNameToken(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
  }

  function resolvePlayerRowFromOverview(overviewDoc, hint = {}) {
    const players = Array.isArray(overviewDoc?.players) ? overviewDoc.players : [];
    if (!players.length) return null;

    const steamId = String(hint.steamId || hint.steamId64 || '').trim();
    if (steamId) {
      const bySid = players.find((p) => String(p.steamid || p.player_id || '').replace(/^steam:/, '').trim() === steamId);
      if (bySid) return bySid;
    }

    const nameHint = normalizeNameToken(hint.playerName || hint.steamPlayerName || hint.name || '');
    if (nameHint) {
      const byName = players.find((p) => {
        const pn = normalizeNameToken(p.display_name || p.name || '');
        return pn && (pn === nameHint || pn.includes(nameHint) || nameHint.includes(pn));
      });
      if (byName) return byName;
    }

    const st = hint.stats && typeof hint.stats === 'object' ? hint.stats : null;
    if (st && (numVal(st.kills) > 0 || numVal(st.deaths) > 0)) {
      const tk = numVal(st.kills);
      const td = numVal(st.deaths);
      const ta = numVal(st.assists);
      let best = null;
      let bestDiff = Infinity;
      for (const p of players) {
        const ps = p.stats && typeof p.stats === 'object' ? p.stats : p;
        const diff = Math.abs(numVal(ps.kills) - tk) * 3 + Math.abs(numVal(ps.deaths) - td) * 3 + Math.abs(numVal(ps.assists) - ta);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = p;
        }
      }
      if (best && bestDiff <= 6) return best;
    }

    return null;
  }

  /**
   * Extract deterministic CT vs T player + team round win stats from one verified demo overview.
   * Returns null if round-derived data is unavailable or unreliable (Zero-Hallucination guarantee).
   */
  function extractMapSideSplitFromOverview(overviewDoc, playerHint = {}) {
    if (!overviewDoc || typeof overviewDoc !== 'object') return null;
    const qStatus = String(overviewDoc.quality?.status || overviewDoc.quality_status || '').toLowerCase();
    const coverageRoundStatus = String(overviewDoc.coverage?.rounds?.status || '').toLowerCase();
    if (qStatus === 'invalid' || coverageRoundStatus === 'unavailable') return null;
    if (overviewDoc.round_derived_metrics_reliable === false) return null;

    const pRow = resolvePlayerRowFromOverview(overviewDoc, playerHint);
    if (!pRow) return null;

    const ctRaw = pRow.side_splits?.CT || pRow.side_splits?.ct || null;
    const tRaw = pRow.side_splits?.T || pRow.side_splits?.t || null;
    if (!ctRaw && !tRaw) return null;

    const myTeamId = String(pRow.team_id || '');
    const rounds = Array.isArray(overviewDoc.rounds) ? overviewDoc.rounds : [];
    let ctRoundsFromLog = 0;
    let ctWinsFromLog = 0;
    let tRoundsFromLog = 0;
    let tWinsFromLog = 0;

    if (myTeamId && rounds.length) {
      for (const r of rounds) {
        if (!r || r.is_knife_round === true || r.half === null || /^phase:\s*knife/i.test(String(r.round_summary || ''))) continue;
        const winTeam = String(r.winner_team_id || '');
        const winSide = String(r.winner_side || '').toUpperCase();
        if (!winTeam || (winSide !== 'CT' && winSide !== 'T')) continue;
        if (winTeam === myTeamId) {
          if (winSide === 'CT') {
            ctRoundsFromLog += 1;
            ctWinsFromLog += 1;
          } else {
            tRoundsFromLog += 1;
            tWinsFromLog += 1;
          }
        } else {
          if (winSide === 'CT') {
            tRoundsFromLog += 1;
          } else {
            ctRoundsFromLog += 1;
          }
        }
      }
    }

    const ctRounds = ctRaw?.rounds_played != null && numVal(ctRaw.rounds_played) > 0
      ? Math.round(numVal(ctRaw.rounds_played))
      : ctRoundsFromLog;
    const tRounds = tRaw?.rounds_played != null && numVal(tRaw.rounds_played) > 0
      ? Math.round(numVal(tRaw.rounds_played))
      : tRoundsFromLog;
    if (ctRounds <= 0 && tRounds <= 0) return null;

    const ctWinsVal = ctRaw?.rounds_won != null
      ? Math.max(0, Math.round(numVal(ctRaw.rounds_won)))
      : (ctRoundsFromLog > 0 ? ctWinsFromLog : null);
    const tWinsVal = tRaw?.rounds_won != null
      ? Math.max(0, Math.round(numVal(tRaw.rounds_won)))
      : (tRoundsFromLog > 0 ? tWinsFromLog : null);

    const ctKills = ctRaw ? Math.max(0, numVal(ctRaw.kills)) : 0;
    const ctDeaths = ctRaw ? Math.max(0, numVal(ctRaw.deaths)) : 0;
    const ctDmgRaw = ctRaw?.damage_dealt ?? ctRaw?.damage;
    const ctDmg = ctDmgRaw != null
      ? Math.max(0, numVal(ctDmgRaw))
      : (ctRaw?.adr != null ? numVal(ctRaw.adr) * ctRounds : 0);

    const tKills = tRaw ? Math.max(0, numVal(tRaw.kills)) : 0;
    const tDeaths = tRaw ? Math.max(0, numVal(tRaw.deaths)) : 0;
    const tDmgRaw = tRaw?.damage_dealt ?? tRaw?.damage;
    const tDmg = tDmgRaw != null
      ? Math.max(0, numVal(tDmgRaw))
      : (tRaw?.adr != null ? numVal(tRaw.adr) * tRounds : 0);

    return {
      demosCount: 1,
      ctRounds,
      ctWins: ctWinsVal,
      ctKills,
      ctDeaths,
      ctDmg,
      tRounds,
      tWins: tWinsVal,
      tKills,
      tDeaths,
      tDmg,
    };
  }

  function formatConfidenceText(conf, locale = 'fa') {
    const isEn = String(locale || 'fa').toLowerCase().startsWith('en');
    if (conf === 'high') return isEn ? 'High confidence' : 'اطمینان بالا';
    if (conf === 'medium') return isEn ? 'Medium confidence' : 'اطمینان متوسط';
    if (conf === 'low') return isEn ? 'Low confidence' : 'اطمینان پایین';
    return isEn ? 'No sample' : 'بدون داده';
  }

  function buildPickBanReason({ role, mapStat, baseline, isPreferredMap, locale = 'fa' }) {
    const isEn = String(locale || 'fa').toLowerCase().startsWith('en');
    const confTxt = formatConfidenceText(mapStat.confidence, locale);
    const wrStr = mapStat.winRatePct !== null ? `${mapStat.winRatePct}%` : '—';
    const kdStr = mapStat.kd !== null ? String(mapStat.kd) : '—';
    const adrStr = mapStat.adrAvg !== null ? String(mapStat.adrAvg) : '—';
    const sideHint = mapStat.ctSplit.available && mapStat.tSplit.available
      ? (isEn
          ? ` | CT ${mapStat.ctSplit.winPct ?? '—'}% · T ${mapStat.tSplit.winPct ?? '—'}%`
          : ` | ساید CT ${mapStat.ctSplit.winPct ?? '—'}% · ساید T ${mapStat.tSplit.winPct ?? '—'}%`)
      : '';

    if (role === 'pick') {
      const prefNote = isPreferredMap ? (isEn ? ' · Preferred comfort map' : ' · مپ منتخب پروفایل') : '';
      return isEn
        ? `${mapStat.games} match(es) (${wrStr} WR, K/D ${kdStr}, ADR ${adrStr}) · ${confTxt}${sideHint}${prefNote}`
        : `${mapStat.games} بازی (${wrStr} برد، K/D ${kdStr}، ADR ${adrStr}) · ${confTxt}${sideHint}${prefNote}`;
    }
    const wrGap = mapStat.winRatePct !== null && baseline?.winRatePct != null
      ? Math.round((mapStat.winRatePct - baseline.winRatePct) * 10) / 10
      : null;
    const gapNote = wrGap !== null && wrGap <= -5
      ? (isEn ? ` (${wrGap}% vs your avg)` : ` (${Math.abs(wrGap)}% کمتر از میانگین خودتان)`)
      : '';
    return isEn
      ? `${mapStat.games} match(es) (${wrStr} WR, K/D ${kdStr}, ADR ${adrStr})${gapNote} · ${confTxt}${sideHint}`
      : `${mapStat.games} بازی (${wrStr} برد، K/D ${kdStr}، ADR ${adrStr})${gapNote} · ${confTxt}${sideHint}`;
  }

  function buildSideBucketOutput(raw, sideKey) {
    if (!raw || numVal(raw.demosCount) <= 0) {
      return {
        available: false,
        demosCount: 0,
        rounds: 0,
        wins: null,
        winPct: null,
        kills: null,
        deaths: null,
        kd: null,
        adr: null,
      };
    }
    const rounds = Math.max(0, Math.round(numVal(sideKey === 'CT' ? raw.ctRounds : raw.tRounds)));
    if (rounds <= 0) {
      return {
        available: false,
        demosCount: 0,
        rounds: 0,
        wins: null,
        winPct: null,
        kills: null,
        deaths: null,
        kd: null,
        adr: null,
      };
    }
    const winsRaw = sideKey === 'CT' ? raw.ctWins : raw.tWins;
    const hasWins = winsRaw !== null && winsRaw !== undefined && Number.isFinite(Number(winsRaw));
    const wins = hasWins ? Math.max(0, Math.round(Number(winsRaw))) : null;
    const kills = Math.max(0, Math.round(numVal(sideKey === 'CT' ? raw.ctKills : raw.tKills)));
    const deaths = Math.max(0, Math.round(numVal(sideKey === 'CT' ? raw.ctDeaths : raw.tDeaths)));
    const dmg = Math.max(0, numVal(sideKey === 'CT' ? raw.ctDmg : raw.tDmg));
    const directWinPct = sideKey === 'CT' ? raw.ctWinPct : raw.tWinPct;
    const directKd = sideKey === 'CT' ? raw.ctKd : raw.tKd;
    const directAdr = sideKey === 'CT' ? raw.ctAdr : raw.tAdr;

    return {
      available: true,
      demosCount: Math.max(1, Math.round(numVal(raw.demosCount))),
      rounds,
      wins,
      winPct: wins !== null ? roundVal((wins / rounds) * 100, 1) : roundVal(directWinPct, 1),
      kills,
      deaths,
      kd: deaths > 0 ? roundVal(kills / deaths, 2) : (directKd != null ? roundVal(directKd, 2) : (kills > 0 ? roundVal(kills, 2) : null)),
      adr: dmg > 0 ? roundVal(dmg / rounds, 1) : roundVal(directAdr, 1),
    };
  }

  /**
   * Compute full Personal Map Analyzer & Pick/Ban recommendation purely from the user's own matches/demos.
   */
  function computePersonalMapPickBanAdvice(options = {}) {
    const {
      matches = [],
      mode = 'all',
      calibration = null,
      demoOverviewsByFileId = null,
      precomputedSideSplitsByMap = null,
      playerIdentity = null,
      locale = 'fa',
    } = options || {};

    const normLocale = String(locale || 'fa').toLowerCase().startsWith('en') ? 'en' : 'fa';
    const activeMode = normalizeModeFilter(mode);
    const listAll = Array.isArray(matches) ? matches : [];
    const scopedMatches = activeMode === 'all'
      ? listAll
      : listAll.filter((m) => String(m?.mode || 'premier').trim().toLowerCase() === activeMode);

    const modeCounts = { all: listAll.length, premier: 0, faceit: 0, competitive: 0 };
    for (const m of listAll) {
      const mm = String(m?.mode || 'premier').trim().toLowerCase();
      if (mm === 'premier') modeCounts.premier += 1;
      else if (mm === 'faceit') modeCounts.faceit += 1;
      else if (mm === 'competitive') modeCounts.competitive += 1;
    }

    const prefShortKeys = new Set(
      Array.isArray(calibration?.preferredMaps)
        ? calibration.preferredMaps.map((x) => normalizeMapInfo(x).shortKey)
        : []
    );

    const overviewLookup = demoOverviewsByFileId instanceof Map
      ? (id) => demoOverviewsByFileId.get(String(id))
      : (demoOverviewsByFileId && typeof demoOverviewsByFileId === 'object'
          ? (id) => demoOverviewsByFileId[String(id)]
          : () => null);

    let totalWins = 0;
    let totalLosses = 0;
    let totalTies = 0;
    let totalKills = 0;
    let totalDeaths = 0;
    let totalAdrSum = 0;
    let totalAdrCount = 0;
    let totalScoreSum = 0;

    const mapAccMap = new Map();

    const getOrCreateBucket = (info) => {
      if (!mapAccMap.has(info.key)) {
        mapAccMap.set(info.key, {
          mapKey: info.key,
          shortKey: info.shortKey,
          mapName: info.label,
          isActivePool: info.isActivePool,
          games: 0,
          wins: 0,
          losses: 0,
          ties: 0,
          kills: 0,
          deaths: 0,
          assists: 0,
          adrSum: 0,
          adrCount: 0,
          hsSum: 0,
          hsCount: 0,
          scoreSum: 0,
          demosCount: 0,
          sideAcc: {
            demosCount: 0,
            ctRounds: 0, ctWins: 0, hasCtWins: false, ctKills: 0, ctDeaths: 0, ctDmg: 0,
            tRounds: 0, tWins: 0, hasTWins: false, tKills: 0, tDeaths: 0, tDmg: 0,
          },
        });
      }
      return mapAccMap.get(info.key);
    };

    for (const m of scopedMatches) {
      const info = normalizeMapInfo(m?.mapName);
      const b = getOrCreateBucket(info);

      let res = String(m?.result || '').trim().toUpperCase();
      if (!['W', 'L', 'T'].includes(res)) {
        const s1 = numVal(m?.team1Score ?? m?.score1);
        const s2 = numVal(m?.team2Score ?? m?.score2);
        res = s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T';
      }

      const st = m?.stats && typeof m.stats === 'object' ? m.stats : {};
      const k = Math.max(0, numVal(st.kills));
      const d = Math.max(0, numVal(st.deaths));
      const a = Math.max(0, numVal(st.assists));
      const rating = normalizeMatchRating(st, m?.score10);

      b.games += 1;
      if (res === 'W') { b.wins += 1; totalWins += 1; }
      else if (res === 'L') { b.losses += 1; totalLosses += 1; }
      else { b.ties += 1; totalTies += 1; }

      b.kills += k;
      b.deaths += d;
      b.assists += a;
      b.scoreSum += rating;
      totalKills += k;
      totalDeaths += d;
      totalScoreSum += rating;

      if (st.adr !== null && st.adr !== undefined && st.adr !== '' && Number.isFinite(Number(st.adr))) {
        const adrVal = Math.max(0, Number(st.adr));
        b.adrSum += adrVal;
        b.adrCount += 1;
        totalAdrSum += adrVal;
        totalAdrCount += 1;
      }
      const hsRaw = st.hs !== undefined ? st.hs : st.hsPct;
      if (hsRaw !== null && hsRaw !== undefined && hsRaw !== '' && Number.isFinite(Number(hsRaw))) {
        b.hsSum += Math.max(0, Math.min(100, Number(hsRaw)));
        b.hsCount += 1;
      }

      const ovId = m?.demoArchive?.overviewFileId ? String(m.demoArchive.overviewFileId) : '';
      if (ovId) b.demosCount += 1;

      if (ovId) {
        const ovDoc = overviewLookup(ovId);
        const extracted = ovDoc ? extractMapSideSplitFromOverview(ovDoc, {
          steamId: m.steamId || playerIdentity?.steamId || playerIdentity?.steamId64,
          playerName: m.steamPlayerName || playerIdentity?.name,
          stats: st,
        }) : null;
        if (extracted) {
          b.sideAcc.demosCount += extracted.demosCount;
          b.sideAcc.ctRounds += extracted.ctRounds;
          if (extracted.ctWins !== null) {
            b.sideAcc.ctWins += extracted.ctWins;
            b.sideAcc.hasCtWins = true;
          }
          b.sideAcc.ctKills += extracted.ctKills;
          b.sideAcc.ctDeaths += extracted.ctDeaths;
          b.sideAcc.ctDmg += extracted.ctDmg;

          b.sideAcc.tRounds += extracted.tRounds;
          if (extracted.tWins !== null) {
            b.sideAcc.tWins += extracted.tWins;
            b.sideAcc.hasTWins = true;
          }
          b.sideAcc.tKills += extracted.tKills;
          b.sideAcc.tDeaths += extracted.tDeaths;
          b.sideAcc.tDmg += extracted.tDmg;
        }
      }
    }

    // Merge optional precomputed/server-supplied sideSplitsByMap when demo files weren't passed directly
    if (precomputedSideSplitsByMap && typeof precomputedSideSplitsByMap === 'object') {
      Object.entries(precomputedSideSplitsByMap).forEach(([rawMapKey, splitObj]) => {
        if (!splitObj || typeof splitObj !== 'object') return;
        const info = normalizeMapInfo(rawMapKey);
        const b = mapAccMap.get(info.key);
        if (!b || b.sideAcc.demosCount > 0) return;
        const demosCnt = Math.max(0, Math.round(numVal(splitObj.demosCount)));
        if (demosCnt <= 0) return;
        b.sideAcc = {
          demosCount: demosCnt,
          ctRounds: Math.max(0, Math.round(numVal(splitObj.ctRounds))),
          ctWins: splitObj.ctWins != null ? Math.max(0, Math.round(numVal(splitObj.ctWins))) : null,
          hasCtWins: splitObj.ctWins != null,
          ctKills: Math.max(0, numVal(splitObj.ctKills)),
          ctDeaths: Math.max(0, numVal(splitObj.ctDeaths)),
          ctDmg: Math.max(0, numVal(splitObj.ctDmg)),
          ctWinPct: splitObj.ctWinPct,
          ctKd: splitObj.ctKd,
          ctAdr: splitObj.ctAdr,
          tRounds: Math.max(0, Math.round(numVal(splitObj.tRounds))),
          tWins: splitObj.tWins != null ? Math.max(0, Math.round(numVal(splitObj.tWins))) : null,
          hasTWins: splitObj.tWins != null,
          tKills: Math.max(0, numVal(splitObj.tKills)),
          tDeaths: Math.max(0, numVal(splitObj.tDeaths)),
          tDmg: Math.max(0, numVal(splitObj.tDmg)),
          tWinPct: splitObj.tWinPct,
          tKd: splitObj.tKd,
          tAdr: splitObj.tAdr,
        };
      });
    }

    const totalDecided = totalWins + totalLosses;
    const baseline = {
      winRatePct: totalDecided > 0 ? roundVal((totalWins / totalDecided) * 100, 1) : null,
      kd: totalDeaths > 0 ? roundVal(totalKills / totalDeaths, 2) : (totalKills > 0 ? roundVal(totalKills, 2) : null),
      adrAvg: totalAdrCount > 0 ? roundVal(totalAdrSum / totalAdrCount, 1) : null,
      avgScore: scopedMatches.length > 0 ? roundVal(totalScoreSum / scopedMatches.length, 1) : null,
    };

    const clamp = (val, lo, hi) => Math.max(lo, Math.min(hi, val));

    const playedMapsRaw = Array.from(mapAccMap.values()).map((b) => {
      const decided = b.wins + b.losses;
      const winRatePct = decided > 0 ? roundVal((b.wins / decided) * 100, 1) : null;
      const smoothedWinRatePct = decided > 0 ? roundVal(((b.wins + 1) / (decided + 2)) * 100, 1) : 50;
      const kd = b.deaths > 0 ? roundVal(b.kills / b.deaths, 2) : (b.kills > 0 ? roundVal(b.kills, 2) : null);
      const adrAvg = b.adrCount > 0 ? roundVal(b.adrSum / b.adrCount, 1) : null;
      const hsPct = b.hsCount > 0 ? Math.round(b.hsSum / b.hsCount) : null;
      const avgScore = roundVal(b.scoreSum / b.games, 1);
      const confidence = b.games >= 6 ? 'high' : b.games >= 3 ? 'medium' : 'low';
      const isPreferredMap = prefShortKeys.has(b.shortKey);

      const ratingEdge = avgScore !== null && baseline.avgScore !== null ? clamp(avgScore - baseline.avgScore, -1.5, 1.5) : 0;
      const kdEdge = kd !== null && baseline.kd !== null ? clamp(kd - baseline.kd, -0.5, 0.5) : 0;
      const adrEdge = adrAvg !== null && baseline.adrAvg !== null ? clamp(adrAvg - baseline.adrAvg, -20, 20) : 0;
      const prefBonus = isPreferredMap ? 2.5 : 0;
      const pickScore = roundVal(smoothedWinRatePct + (ratingEdge * 4.0) + (kdEdge * 10) + (adrEdge * 0.25) + prefBonus, 2);

      const ctSplit = buildSideBucketOutput({
        demosCount: b.sideAcc.demosCount,
        ctRounds: b.sideAcc.ctRounds,
        ctWins: b.sideAcc.hasCtWins ? b.sideAcc.ctWins : null,
        ctKills: b.sideAcc.ctKills,
        ctDeaths: b.sideAcc.ctDeaths,
        ctDmg: b.sideAcc.ctDmg,
        ctWinPct: b.sideAcc.ctWinPct,
        ctKd: b.sideAcc.ctKd,
        ctAdr: b.sideAcc.ctAdr,
      }, 'CT');

      const tSplit = buildSideBucketOutput({
        demosCount: b.sideAcc.demosCount,
        tRounds: b.sideAcc.tRounds,
        tWins: b.sideAcc.hasTWins ? b.sideAcc.tWins : null,
        tKills: b.sideAcc.tKills,
        tDeaths: b.sideAcc.tDeaths,
        tDmg: b.sideAcc.tDmg,
        tWinPct: b.sideAcc.tWinPct,
        tKd: b.sideAcc.tKd,
        tAdr: b.sideAcc.tAdr,
      }, 'T');

      let strongerSide = null;
      if (ctSplit.available && tSplit.available && ctSplit.winPct !== null && tSplit.winPct !== null) {
        const diff = ctSplit.winPct - tSplit.winPct;
        strongerSide = Math.abs(diff) < 5 ? 'balanced' : (diff > 0 ? 'CT' : 'T');
      }

      return {
        mapKey: b.mapKey,
        shortKey: b.shortKey,
        mapName: b.mapName,
        isActivePool: b.isActivePool,
        isPreferredMap,
        games: b.games,
        wins: b.wins,
        losses: b.losses,
        ties: b.ties,
        winRatePct,
        smoothedWinRatePct,
        kd,
        adrAvg,
        hsPct,
        avgScore,
        demosCount: b.demosCount,
        confidence,
        confidenceLabel: formatConfidenceText(confidence, normLocale),
        pickScore,
        ctSplit,
        tSplit,
        strongerSide,
        recommendationRole: 'neutral',
      };
    });

    const rankedMaps = [...playedMapsRaw].sort((a, b) =>
      b.pickScore - a.pickScore || b.games - a.games || (b.avgScore ?? 0) - (a.avgScore ?? 0)
    );

    const firstPickRaw = rankedMaps[0] || null;
    const banPool = rankedMaps.length >= 2 ? rankedMaps.slice(1) : [];
    const banSorted = [...banPool].sort((a, b) =>
      a.pickScore - b.pickScore || b.games - a.games || (a.avgScore ?? 0) - (b.avgScore ?? 0)
    );
    const priorityBanRaw = banSorted[0] || null;

    // Assign clean veto roles per map row (guarantee firstPick !== priorityBan)
    const banKeySet = new Set(banSorted.slice(0, Math.min(2, Math.max(0, Math.floor(rankedMaps.length / 3)))).map((m) => m.mapKey));
    if (priorityBanRaw) banKeySet.add(priorityBanRaw.mapKey);

    const topPickCount = rankedMaps.length >= 4 ? 2 : 1;
    const pickKeySet = new Set(rankedMaps.slice(0, topPickCount).filter((m) => !banKeySet.has(m.mapKey)).map((m) => m.mapKey));

    rankedMaps.forEach((row) => {
      if (firstPickRaw && row.mapKey === firstPickRaw.mapKey) row.recommendationRole = 'first_pick';
      else if (priorityBanRaw && row.mapKey === priorityBanRaw.mapKey) row.recommendationRole = 'priority_ban';
      else if (pickKeySet.has(row.mapKey)) row.recommendationRole = 'pick';
      else if (banKeySet.has(row.mapKey)) row.recommendationRole = 'ban';
      else row.recommendationRole = 'neutral';
    });

    const firstPick = firstPickRaw
      ? {
          ...firstPickRaw,
          reason: buildPickBanReason({ role: 'pick', mapStat: firstPickRaw, baseline, isPreferredMap: firstPickRaw.isPreferredMap, locale: normLocale }),
        }
      : null;

    const topPicks = rankedMaps
      .filter((m) => m.recommendationRole === 'first_pick' || m.recommendationRole === 'pick')
      .slice(0, 3)
      .map((m) => ({
        ...m,
        reason: buildPickBanReason({ role: 'pick', mapStat: m, baseline, isPreferredMap: m.isPreferredMap, locale: normLocale }),
      }));

    const priorityBan = priorityBanRaw
      ? {
          ...priorityBanRaw,
          reason: buildPickBanReason({ role: 'ban', mapStat: priorityBanRaw, baseline, isPreferredMap: priorityBanRaw.isPreferredMap, locale: normLocale }),
        }
      : null;

    const priorityBans = banSorted
      .slice(0, Math.min(3, banSorted.length))
      .filter((m) => m.recommendationRole === 'priority_ban' || m.recommendationRole === 'ban')
      .map((m) => ({
        ...m,
        reason: buildPickBanReason({ role: 'ban', mapStat: m, baseline, isPreferredMap: m.isPreferredMap, locale: normLocale }),
      }));

    const playedKeys = new Set(rankedMaps.map((m) => m.mapKey));
    const unplayedActiveMaps = ACTIVE_COMPETITIVE_MAPS
      .filter((m) => !playedKeys.has(m.key))
      .map((m) => ({
        mapKey: m.key,
        shortKey: m.shortKey,
        mapName: m.label,
        isPreferredMap: prefShortKeys.has(m.shortKey),
      }));

    const overallConfidence = scopedMatches.length >= 12 && rankedMaps.length >= 3
      ? 'high'
      : scopedMatches.length >= 5
        ? 'medium'
        : scopedMatches.length >= 1
          ? 'low'
          : 'none';

    const totalDemoFilesInScope = rankedMaps.reduce((s, m) => s + m.demosCount, 0);
    const hasAnySideSplits = rankedMaps.some((m) => m.ctSplit.available || m.tSplit.available);

    return {
      contract: 'cs2-coach-personal-map-advice',
      version: '1.0.0',
      locale: normLocale,
      mode: activeMode,
      modeCounts,
      totalMatches: scopedMatches.length,
      decidedMatches: totalDecided,
      mapsPlayedCount: rankedMaps.length,
      totalDemoFilesInScope,
      hasAnySideSplits,
      needsDemoForSideSplits: totalDemoFilesInScope > 0 && !hasAnySideSplits,
      confidence: overallConfidence,
      confidenceLabel: formatConfidenceText(overallConfidence, normLocale),
      baseline,
      firstPick,
      topPicks,
      priorityBan,
      priorityBans,
      rankedMaps,
      unplayedActiveMaps,
    };
  }

  return {
    ACTIVE_COMPETITIVE_MAPS,
    normalizeMapInfo,
    normalizeModeFilter,
    extractMapSideSplitFromOverview,
    computePersonalMapPickBanAdvice,
  };
});
