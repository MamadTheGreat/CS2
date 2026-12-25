/* Demo Pipeline — Map Normalization, Player Matching, AI Pair Verification & Preview Builder */
import { normalizeServerMapName } from '../../config/maps.js';
import { DEFAULT_MAPS, clean, num } from '../sheets-store.js';

export function normalizeDemoMapName(rawMap) {
  return normalizeServerMapName(rawMap, DEFAULT_MAPS, 60);
}

export function normMatchToken(str) {
  const s = String(str || '')
    .replace(/\u064a/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .replace(/[Ξξ]/g, 'e').replace(/[Λλ]/g, 'a').replace(/[Øø]/g, 'o')
    .toLowerCase()
    .replace(/^\[[^\]]+\]\s*/, '')
    .replace(/^(?:dr\.|cpt\.|general_|mr\.|pro_)/i, '');
  return s.replace(/[^a-z0-9\u0600-\u06ff]+/g, '').trim();
}

export function splitNamePartsForMatch(name) {
  const raw = String(name || '').trim();
  if (!raw) return [];
  const out = [raw];
  raw.split(/[\/|()\[\]\-]+/).forEach((seg) => {
    const t = seg.trim();
    if (t && !out.includes(t)) out.push(t);
  });
  return out;
}

export function suggestSitePlayerId(names, sitePlayers) {
  const candidates = (Array.isArray(names) ? names : [names]).flatMap((x) => splitNamePartsForMatch(x)).filter(Boolean);
  if (!candidates.length || !Array.isArray(sitePlayers) || !sitePlayers.length) return '';

  const siteTokensList = sitePlayers.map((p) => {
    const parts = [
      ...splitNamePartsForMatch(p?.name),
      ...splitNamePartsForMatch(p?.username),
    ];
    const tokens = Array.from(new Set(parts.map(normMatchToken).filter(Boolean)));
    return { id: String(p.id), tokens };
  });

  // Pass 1: exact normalized name match (full name, segment, or username)
  for (const name of candidates) {
    const nNorm = normMatchToken(name);
    if (!nNorm) continue;
    const exact = siteTokensList.find((sp) => sp.tokens.includes(nNorm));
    if (exact) return exact.id;
  }

  // Pass 2: best partial / stem overlap (at least 3 chars)
  let bestId = '';
  let bestLen = 0;
  for (const name of candidates) {
    const nNorm = normMatchToken(name);
    if (nNorm.length < 3) continue;
    const nNoDigits = nNorm.replace(/\d+$/, '');
    for (const sp of siteTokensList) {
      for (const pNorm of sp.tokens) {
        if (pNorm.length < 3) continue;
        const pNoDigits = pNorm.replace(/\d+$/, '');
        const matched =
          pNorm.includes(nNorm) ||
          nNorm.includes(pNorm) ||
          (nNoDigits.length >= 3 && pNoDigits.length >= 3 && (pNoDigits.includes(nNoDigits) || nNoDigits.includes(pNoDigits)));
        if (matched) {
          const scoreLen = Math.min(nNorm.length, pNorm.length);
          if (scoreLen > bestLen) {
            bestLen = scoreLen;
            bestId = sp.id;
          }
        }
      }
    }
  }
  return bestId;
}

export function verifyAiPairConsistency(overview, deep) {
  if (!overview || !deep) {
    return { ok: false, error: 'یکی از فایل‌های overview یا deep ناموجود است.' };
  }
  const ovMid = overview?.provenance?.match_id;
  const dpMid = deep?.provenance?.match_id;
  if (!ovMid || !dpMid || String(ovMid).trim() !== String(dpMid).trim()) {
    return { ok: false, error: `عدم تطابق match_id: overview=${ovMid} در برابر deep=${dpMid}` };
  }
  const ovSha = overview?.provenance?.source_sha256;
  const dpSha = deep?.provenance?.source_sha256;
  if (!ovSha || !dpSha || String(ovSha).toLowerCase() !== String(dpSha).toLowerCase()) {
    return { ok: false, error: `عدم تطابق source_sha256: overview=${ovSha} در برابر deep=${dpSha}` };
  }
  const ovDeepSha = overview?.provenance?.deep_file_sha256;
  if (ovDeepSha && deep._fileSha && String(ovDeepSha).toLowerCase() !== String(deep._fileSha).toLowerCase()) {
    return { ok: false, error: `عدم تطابق deep_file_sha256: overview=${ovDeepSha} در برابر فایل=${deep._fileSha}` };
  }
  return { ok: true, match_id: ovMid, source_sha256: ovSha };
}

export function normalizeReplayAssetMeta(raw, { maxBytes = 16 * 1024 * 1024 } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const formatRaw = String(raw.format || '').trim().toLowerCase();
  const format = ['mmr1', 'legacy_json'].includes(formatRaw) ? formatRaw : null;
  const fileRaw = String(raw.file || '').trim().slice(0, 180);
  const sizeNum = raw.size_bytes != null && Number.isFinite(Number(raw.size_bytes)) && Number(raw.size_bytes) >= 0
    ? Math.round(Number(raw.size_bytes))
    : null;
  if (sizeNum != null && sizeNum > maxBytes) return null;
  const uncompNum = raw.uncompressed_bytes != null && Number.isFinite(Number(raw.uncompressed_bytes)) && Number(raw.uncompressed_bytes) >= 0
    ? Math.round(Number(raw.uncompressed_bytes))
    : null;
  const shaRaw = String(raw.sha256 || '').trim().toLowerCase();
  const sha256 = /^[a-f0-9]{64}$/.test(shaRaw) ? shaRaw : null;
  const versionNum = raw.version != null && Number.isInteger(Number(raw.version)) && Number(raw.version) >= 1
    ? Number(raw.version)
    : null;
  const tickrateNum = raw.tickrate != null && Number.isFinite(Number(raw.tickrate)) && Number(raw.tickrate) > 0
    ? Number(raw.tickrate)
    : null;
  const frameCountNum = raw.frame_count != null && Number.isFinite(Number(raw.frame_count)) && Number(raw.frame_count) >= 0
    ? Math.round(Number(raw.frame_count))
    : null;
  const burstCountNum = raw.combat_burst_frames != null && Number.isFinite(Number(raw.combat_burst_frames)) && Number(raw.combat_burst_frames) >= 0
    ? Math.round(Number(raw.combat_burst_frames))
    : null;
  const roundCountNum = raw.round_count != null && Number.isFinite(Number(raw.round_count)) && Number(raw.round_count) >= 0
    ? Math.round(Number(raw.round_count))
    : null;
  const adaptiveHz = typeof raw.adaptive_hz === 'boolean' ? raw.adaptive_hz : null;

  if (!fileRaw && !format && frameCountNum == null) return null;
  return {
    file: fileRaw || null,
    format,
    version: versionNum,
    adaptive_hz: adaptiveHz,
    tickrate: tickrateNum,
    size_bytes: sizeNum,
    uncompressed_bytes: uncompNum,
    sha256,
    frame_count: frameCountNum,
    combat_burst_frames: burstCountNum,
    round_count: roundCountNum,
  };
}

export function buildMatchPreviewFromExtraction({
  jobId,
  overview = null,
  deep = null,
  dossier = null,
  raw = null,
  report = null,
  sourceFileName = '',
  sitePlayers = [],
  matchFileSizeBytes = 0,
  rawFileSizeBytes = 0,
  replayFileSizeBytes = 0,
  replayFileName = '',
}) {
  const normSideVal = (v) => {
    const s = String(v ?? '').trim().toUpperCase();
    if (s === '3' || s === 'CT' || /COUNTER/i.test(s)) return 'CT';
    if (s === '2' || s === 'T' || /TERROR/i.test(s)) return 'T';
    return '';
  };

  // Primary contract: cs2-ai-overview + cs2-ai-deep
  if (overview && overview.contract === 'cs2-ai-overview') {
    const mapName = normalizeDemoMapName(overview.match?.map_name || report?.map_name || '');
    const teams = Array.isArray(overview.teams) ? overview.teams : [];
    const t0 = teams[0] || { team_id: 'team:initial-ct', score: null };
    const t1 = teams[1] || { team_id: 'team:initial-t', score: null };

    const reportResult = Array.isArray(report?.results) && report.results[0] ? report.results[0] : (report || {});
    const webPreview = reportResult?.web_preview || report?.web_preview || {};
    const mvpsBySid = webPreview?.mvps_by_steamid || {};
    const namesSeenBySid = webPreview?.names_seen_by_steamid || {};
    const scoreboardBySid = webPreview?.scoreboard_by_steamid || {};

    const allRounds = Array.isArray(overview.rounds) ? overview.rounds : [];
    const knifeRoundsSkipped = allRounds.filter(
      (r) => r?.phase === 'knife' || String(r?.round_summary || '').toLowerCase().includes('knife')
    ).length;
    const sourceRoundsForScore = allRounds.filter(
      (r) => r?.phase !== 'knife' && !String(r?.round_summary || '').toLowerCase().includes('knife')
    );

    let group1Score = 0;
    let group2Score = 0;
    const roundWinners = [];

    const sideByHalfT0 = new Map();
    const sideByHalfT1 = new Map();
    for (const entry of (Array.isArray(t0.side_by_half) ? t0.side_by_half : [])) {
      if (entry?.half != null && (entry.side === 'CT' || entry.side === 'T')) {
        sideByHalfT0.set(Number(entry.half), entry.side);
      }
    }
    for (const entry of (Array.isArray(t1.side_by_half) ? t1.side_by_half : [])) {
      if (entry?.half != null && (entry.side === 'CT' || entry.side === 'T')) {
        sideByHalfT1.set(Number(entry.half), entry.side);
      }
    }
    const resolveGroupForSideAndHalf = (side, halfVal, roundNumVal) => {
      if (side !== 'CT' && side !== 'T') return 0;
      const rn = Number(roundNumVal) || 1;
      const h = Number(halfVal) || (rn <= 24 ? Math.floor((rn - 1) / 12) + 1 : 3 + Math.floor((rn - 25) / 3));
      const s0 = sideByHalfT0.get(h);
      const s1 = sideByHalfT1.get(h);
      if (s0 === side) return 1;
      if (s1 === side) return 2;
      // Standard CS2 MR12 / MR3 side swap fallback when side_by_half entry is absent
      const swapped = (h % 2 === 0);
      if (side === 'CT') return swapped ? 2 : 1;
      return swapped ? 1 : 2;
    };

    sourceRoundsForScore.forEach((r, idx) => {
      let wGroup = 0;
      if (r?.winner_team_id === t0.team_id) wGroup = 1;
      else if (r?.winner_team_id === t1.team_id) wGroup = 2;
      else if (r?.winner_side === 'CT' || r?.winner_side === 'T') {
        wGroup = resolveGroupForSideAndHalf(r.winner_side, r.half, r.round_number ?? (idx + 1));
      }

      if (wGroup === 1) {
        group1Score += 1;
        roundWinners.push(1);
      } else if (wGroup === 2) {
        group2Score += 1;
        roundWinners.push(2);
      }
    });

    let scoreReconciledTotal = null;
    if (t0.score != null && t1.score != null) {
      const ov1 = Number(t0.score);
      const ov2 = Number(t1.score);
      if (Number.isFinite(ov1) && Number.isFinite(ov2) && ov1 >= 0 && ov2 >= 0) {
        const headerHasScore = ov1 > 0 || ov2 > 0;
        const roundsEmpty = group1Score === 0 && group2Score === 0;
        if (headerHasScore && (roundsEmpty || group1Score !== ov1 || group2Score !== ov2)) {
          group1Score = ov1;
          group2Score = ov2;
        }
        if (headerHasScore) {
          scoreReconciledTotal = ov1 + ov2;
        }
      }
    }

    const liveRoundsCount = Math.max(
      scoreReconciledTotal || sourceRoundsForScore.length || (group1Score + group2Score),
      1
    );
    const rawPlayers = Array.isArray(overview.players) ? overview.players : [];

    const players = rawPlayers.map((p) => {
      const pid = String(p.player_id || '');
      const sid = pid.replace(/^steam:/, '');
      const st = p.stats || {};
      const sb = scoreboardBySid[sid] || {};
      const displayName = clean(p.display_name || sb.name || sid, 60);
      const namesSeen = Array.isArray(namesSeenBySid[sid]) ? namesSeenBySid[sid] : [displayName];

      const kills = st.kills != null ? Math.max(0, Math.round(num(st.kills))) : (sb.kills != null ? Math.max(0, Math.round(num(sb.kills))) : 0);
      const deaths = st.deaths != null ? Math.max(0, Math.round(num(st.deaths))) : (sb.deaths != null ? Math.max(0, Math.round(num(sb.deaths))) : 0);
      const assists = st.assists != null ? Math.max(0, Math.round(num(st.assists))) : (sb.assists != null ? Math.max(0, Math.round(num(sb.assists))) : 0);
      const headshots = st.headshot_kills != null ? Math.max(0, Math.round(num(st.headshot_kills))) : (sb.headshot_kills != null ? Math.max(0, Math.round(num(sb.headshot_kills))) : 0);
      const hs = kills > 0 ? Math.min(100, Math.round((headshots / kills) * 100)) : 0;
      const damage = st.damage_dealt != null ? Math.max(0, Math.round(num(st.damage_dealt))) : (sb.damage_dealt != null ? Math.max(0, Math.round(num(sb.damage_dealt))) : 0);
      const adr = st.adr != null
        ? Math.round(num(st.adr) * 10) / 10
        : (liveRoundsCount > 0 && damage > 0 ? Math.round((damage / liveRoundsCount) * 10) / 10 : 0);
      const ef = st.enemy_blinds != null ? Math.max(0, Math.round(num(st.enemy_blinds))) : (sb.enemy_blinds != null ? Math.max(0, Math.round(num(sb.enemy_blinds))) : 0);
      const ud = st.utility_damage != null ? Math.max(0, Math.round(num(st.utility_damage))) : (sb.utility_damage != null ? Math.max(0, Math.round(num(sb.utility_damage))) : 0);
      const mvp = mvpsBySid[sid] != null ? Math.max(0, Math.round(num(mvpsBySid[sid]))) : (sb.mvps != null ? Math.max(0, Math.round(num(sb.mvps))) : 0);

      const group = (p.team_id && p.team_id === t1.team_id) ? 2 : 1;

      return {
        steamid: sid,
        playerId: pid,
        displayName,
        namesSeen,
        group,
        kills,
        deaths,
        assists,
        hs,
        headshots,
        damage,
        adr,
        ef,
        ud,
        mvp,
        openingKills: st.opening_kills != null ? Math.max(0, Math.round(num(st.opening_kills))) : 0,
        tradeKills: st.trade_kills != null ? Math.max(0, Math.round(num(st.trade_kills))) : 0,
        flashAssists: sb.flash_assists != null ? Math.max(0, Math.round(num(sb.flash_assists))) : 0,
        clutchesWon: sb.clutches_won != null ? Math.max(0, Math.round(num(sb.clutches_won))) : 0,
        kast: st.kast_pct != null ? Math.round(num(st.kast_pct)) : null,
        suggestedSitePlayerId: suggestSitePlayerId([displayName, ...namesSeen], sitePlayers),
      };
    });

    const g1Count = players.filter((p) => p.group === 1).length;
    const g2Count = players.filter((p) => p.group === 2).length;
    if (players.length >= 6 && (g1Count === 0 || g2Count === 0)) {
      const half = Math.ceil(players.length / 2);
      players.forEach((p, idx) => {
        p.group = idx < half ? 1 : 2;
      });
    }

    players.sort((a, b) => a.group - b.group || b.kills - a.kills || a.displayName.localeCompare(b.displayName));

    const datePart = String(overview.provenance?.extracted_at_utc || new Date().toISOString()).slice(0, 10);
    const rawDefaultFolder = `${datePart} ${mapName || 'CS2'}`.replace(/[<>:"/\\|?*]+/g, ' ').trim();
    const fnDateMatch = String(sourceFileName || '').match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:[-_.T ]?(\d{2})[-_.]?(\d{2}))?/);
    let matchTimeIso = null;
    if (fnDateMatch) {
      const [, y, mo, d, hh = '00', mm = '00'] = fnDateMatch;
      const candidate = new Date(`${y}-${mo}-${d}T${hh}:${mm}:00`);
      if (!Number.isNaN(candidate.getTime())) {
        matchTimeIso = `${y}-${mo}-${d}T${hh}:${mm}`;
      }
    }

    const combinedWarnings = [
      ...(Array.isArray(overview.quality?.warnings) ? overview.quality.warnings : []),
      ...(Array.isArray(report?.warnings) ? report.warnings : []),
    ];

    const rawReplayAssetCandidate =
      overview?.replay_asset ||
      overview?.provenance?.replay_asset ||
      deep?.replay_asset ||
      reportResult?.replay_asset ||
      null;
    const normalizedReplayAsset = normalizeReplayAssetMeta(
      rawReplayAssetCandidate
        ? {
            ...rawReplayAssetCandidate,
            ...(replayFileName && !rawReplayAssetCandidate.file ? { file: replayFileName } : {}),
            ...(replayFileSizeBytes > 0 && rawReplayAssetCandidate.size_bytes == null ? { size_bytes: replayFileSizeBytes } : {}),
          }
        : null
    );
    const posCov = overview?.coverage?.player_positions;
    const snapCov = deep?.coverage?.snapshots;
    const hasReplayFrames = Boolean(
      (normalizedReplayAsset && Number(normalizedReplayAsset.frame_count) > 0) ||
      (snapCov && Number(snapCov.record_count) > 0 && (snapCov.status === 'complete' || snapCov.status === 'partial')) ||
      (posCov && Number(posCov.record_count) > 0 && (posCov.status === 'available' || posCov.status === 'partial'))
    );
    const replayFrameCount = normalizedReplayAsset?.frame_count != null
      ? normalizedReplayAsset.frame_count
      : Number(snapCov?.record_count || posCov?.record_count || 0) || 0;

    return {
      jobId,
      sourceFileName,
      defaultFolderName: rawDefaultFolder.slice(0, 80),
      matchTimeIso,
      mapName,
      group1Score,
      group2Score,
      team1Score: group1Score,
      team2Score: group2Score,
      roundWinners,
      totalRoundsRecorded: (scoreReconciledTotal && sourceRoundsForScore.length > scoreReconciledTotal)
        ? scoreReconciledTotal
        : (sourceRoundsForScore.length || (group1Score + group2Score)),
      knifeRoundsSkipped,
      players,
      qualityStatus: overview.quality?.status || 'valid',
      hasReplayFrames,
      replayFrameCount,
      ...(normalizedReplayAsset ? { replayAsset: normalizedReplayAsset } : {}),
      reportSummary: {
        elapsedSeconds: reportResult?.elapsed_seconds ?? report?.elapsed_seconds ?? null,
        warningsCount: combinedWarnings.length,
        matchFileSizeBytes: matchFileSizeBytes || 0,
        rawFileSizeBytes: rawFileSizeBytes || 0,
        ...(replayFileSizeBytes > 0 ? { replayFileSizeBytes } : {}),
      },
      warnings: Array.from(new Set(combinedWarnings)).slice(0, 10),
    };
  }

  // Legacy cs2-match-dossier + cs2-demo-extraction fallback
  const mapName = normalizeDemoMapName(dossier?.match?.map_name || report?.map_name || '');
  const resolveRoundSide = (r) => {
    let ws = String(r?.result?.winner_side || '').trim().toUpperCase();
    if (ws === 'CT' || ws === 'COUNTER-TERRORIST' || ws === 'COUNTERTERRORIST' || ws === '3') return 'CT';
    if (ws === 'T' || ws === 'TERRORIST' || ws === '2') return 'T';
    const wRaw = String(r?.result?.winner ?? r?.result?.winner_value ?? r?.result?.winner_side_raw ?? '').trim().toUpperCase();
    if (wRaw === '3' || wRaw === 'CT' || /COUNTER/i.test(wRaw)) return 'CT';
    if (wRaw === '2' || wRaw === 'T' || /TERROR/i.test(wRaw)) return 'T';
    const reason = String(r?.result?.reason || r?.result?.reason_name || '').toUpperCase();
    if (/CT|DEFUSED|SAVED|RESCUED/i.test(reason)) return 'CT';
    if (/TERRORIST|BOMBED/i.test(reason)) return 'T';
    return '';
  };

  const allRounds = [...(Array.isArray(dossier?.rounds) ? dossier.rounds : [])].sort(
    (a, b) => num(a?.round_number) - num(b?.round_number)
  );
  const knifeRoundsSkipped = allRounds.filter((r) => Boolean(r?.result?.is_knife_round)).length;
  const nonKnifeRounds = allRounds.filter((r) => {
    if (r?.result?.is_knife_round) return false;
    const ws = resolveRoundSide(r);
    if (ws) {
      r.result = r.result || {};
      r.result.winner_side = ws;
    }
    return true;
  });
  const liveRounds = nonKnifeRounds.filter((r) => Boolean(resolveRoundSide(r)));

  const group1Sids = new Set();
  const group2Sids = new Set();
  const groupVotes = new Map();
  const addVote = (sid, g) => {
    if (!sid || (g !== 1 && g !== 2)) return;
    let v = groupVotes.get(sid);
    if (!v) {
      v = { g1: 0, g2: 0 };
      groupVotes.set(sid, v);
    }
    if (g === 1) v.g1 += 1;
    else v.g2 += 1;
  };

  nonKnifeRounds.forEach((r, idx) => {
    const isFirstHalf = idx < 12;
    (r.players || []).forEach((rp) => {
      const sid = String(rp?.steamid || '').trim();
      const s = normSideVal(rp?.side);
      if (!sid || !s) return;
      const g = (isFirstHalf ? (s === 'CT' ? 1 : 2) : (s === 'CT' ? 2 : 1));
      addVote(sid, g);
      if (idx === 0) {
        if (s === 'CT') group1Sids.add(sid);
        else if (s === 'T') group2Sids.add(sid);
      }
    });
  });

  let group1Score = 0;
  let group2Score = 0;
  const roundWinners = [];
  nonKnifeRounds.forEach((r, idx) => {
    const ws = resolveRoundSide(r);
    if (!ws) return;
    const isFirstHalf = idx < 12;
    const wGroup = (isFirstHalf ? (ws === 'CT' ? 1 : 2) : (ws === 'CT' ? 2 : 1));
    if (wGroup === 1) {
      group1Score += 1;
      roundWinners.push(1);
    } else {
      group2Score += 1;
      roundWinners.push(2);
    }
  });

  const timelineStats = new Map();
  const rawKills = Array.isArray(raw?.demo?.datasets?.kills) ? raw.demo.datasets.kills : [];
  const rawDamages = Array.isArray(raw?.demo?.datasets?.damages) ? raw.demo.datasets.damages : [];
  const utilWeaponRe = /^(weapon_)?(hegrenade|inferno|molotov|incgrenade|flashbang|smokegrenade|decoy)$/i;

  const rawStats = new Map();
  const ensureRawStat = (sid) => {
    let s = rawStats.get(sid);
    if (!s) {
      s = { kills: 0, deaths: 0, assists: 0, hs: 0, dmg: 0, ef: 0, ud: 0, ok: 0, tk: 0, ctVotes: 0, tVotes: 0 };
      rawStats.set(sid, s);
    }
    return s;
  };

  rawKills.forEach((k) => {
    const aSid = String(k?.attacker_steamid || k?.attacker_steam_id || '').trim();
    const vSid = String(k?.victim_steamid || k?.victim_steam_id || '').trim();
    const assSid = String(k?.assister_steamid || k?.assister_steam_id || '').trim();
    const aSide = normSideVal(k?.attacker_side);
    const vSide = normSideVal(k?.victim_side);
    if (aSid && aSid !== '0' && aSid !== vSid) {
      const ae = ensureRawStat(aSid);
      ae.kills += 1;
      if (k?.headshot) ae.hs += 1;
      if (k?.is_trade) ae.tk += 1;
      if (aSide === 'CT') ae.ctVotes += 1;
      else if (aSide === 'T') ae.tVotes += 1;
    }
    if (vSid && vSid !== '0' && vSid !== aSid) {
      const ve = ensureRawStat(vSid);
      ve.deaths += 1;
      if (vSide === 'CT') ve.ctVotes += 1;
      else if (vSide === 'T') ve.tVotes += 1;
    }
    if (assSid && assSid !== '0' && assSid !== aSid && assSid !== vSid) {
      ensureRawStat(assSid).assists += 1;
    }
  });

  rawDamages.forEach((dm) => {
    const aSid = String(dm?.attacker_steamid || dm?.attacker_steam_id || '').trim();
    const aSide = normSideVal(dm?.attacker_side);
    const vSide = normSideVal(dm?.victim_side);
    if (aSid && aSid !== '0' && (!aSide || !vSide || aSide !== vSide)) {
      const amount = num(dm?.dmg_health ?? dm?.damage ?? dm?.dmg ?? dm?.damage_health);
      const de = ensureRawStat(aSid);
      de.dmg += amount;
      if (utilWeaponRe.test(String(dm?.weapon || ''))) {
        de.ud += amount;
      }
      if (aSide === 'CT') de.ctVotes += 1;
      else if (aSide === 'T') de.tVotes += 1;
    }
  });

  const rawBlinds = Array.isArray(raw?.demo?.datasets?.blinds) ? raw.demo.datasets.blinds : [];
  rawBlinds.forEach((bl) => {
    const aSid = String(bl?.attacker_steamid || bl?.attacker_steam_id || '').trim();
    const aSide = normSideVal(bl?.attacker_side);
    const vSide = normSideVal(bl?.victim_side);
    if (aSid && aSid !== '0' && aSide && vSide && aSide !== vSide && num(bl?.duration) >= 0.45) {
      ensureRawStat(aSid).ef += 1;
    }
  });

  const mvpFallbackBySid = new Map();
  const mvpRows = raw?.demo?.events?.tables?.round_mvp || [];
  if (Array.isArray(mvpRows)) {
    mvpRows.forEach((row) => {
      const sid = String(row?.userid_steamid || row?.steamid || row?.user_steamid || '').trim();
      if (sid && sid !== '0') {
        mvpFallbackBySid.set(sid, (mvpFallbackBySid.get(sid) || 0) + 1);
      }
    });
  }

  const rawPlayerSideBySid = new Map();
  (Array.isArray(raw?.demo?.datasets?.players) ? raw.demo.datasets.players : []).forEach((rp) => {
    const rsid = String(rp?.steamid || '').trim();
    const rside = normSideVal(rp?.side);
    if (rsid && (rside === 'CT' || rside === 'T') && !rawPlayerSideBySid.has(rsid)) {
      rawPlayerSideBySid.set(rsid, rside);
    }
  });

  const pickPositive = (...vals) => {
    for (const v of vals) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return 0;
  };

  const liveRoundsCount = Math.max(nonKnifeRounds.length, liveRounds.length, group1Score + group2Score, 1);
  const rawPlayers = Array.isArray(dossier?.players) ? dossier.players : [];

  const players = rawPlayers.map((p) => {
    const sid = String(p?.steamid || '').trim();
    const agg = p?.match_aggregate_from_decoder || {};
    const tl = timelineStats.get(sid) || {};
    const rw = rawStats.get(sid) || {};

    const rKills = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.kills), 0);
    const rDeaths = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.deaths), 0);
    const rAssists = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.assists), 0);
    const rDmg = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.damage_dealt), 0);
    const rHs = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.headshot_kills), 0);
    const rOpen = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.opening_kills), 0);
    const rTrade = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.trade_kills), 0);
    const rFlash = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.flash_assists), 0);

    const preferAgg = agg && num(agg.rounds_played) > 0;
    const kills = Math.round(preferAgg ? pickPositive(agg.kills, rKills, tl.kills, rw.kills) : pickPositive(rKills, tl.kills, rw.kills, agg.kills));
    const deaths = Math.round(preferAgg ? pickPositive(agg.deaths, rDeaths, tl.deaths, rw.deaths) : pickPositive(rDeaths, tl.deaths, rw.deaths, agg.deaths));
    const assists = Math.round(preferAgg ? pickPositive(agg.assists, rAssists, tl.assists, rw.assists) : pickPositive(rAssists, tl.assists, rw.assists, agg.assists));
    const headshots = Math.round(preferAgg ? pickPositive(agg.headshots, rHs, tl.hs, rw.hs) : pickPositive(rHs, tl.hs, rw.hs, agg.headshots));
    const hs = kills > 0 ? Math.min(100, Math.round((headshots / kills) * 100)) : 0;
    const damage = Math.round(preferAgg ? pickPositive(agg.dmg, rDmg, tl.damage, rw.dmg) : pickPositive(rDmg, tl.damage, rw.dmg, agg.dmg));
    const aggAdr = num(agg.adr);
    const adr = liveRoundsCount > 0 && damage > 0
      ? Math.round((damage / liveRoundsCount) * 10) / 10
      : (aggAdr > 0 ? Math.round(aggAdr * 10) / 10 : 0);
    const ef = Math.round(preferAgg
      ? pickPositive(agg.enemies_flashed, agg.ef, tl.ef, rw.ef)
      : pickPositive(tl.ef, rw.ef, agg.enemies_flashed, agg.ef));
    const ud = Math.round(preferAgg
      ? pickPositive(agg.utility_damage, agg.ud, tl.ud, rw.ud)
      : pickPositive(tl.ud, rw.ud, agg.utility_damage, agg.ud));
    const mvp = Math.round(pickPositive(agg.mvps, agg.mvp, mvpFallbackBySid.get(sid)));

    const votes = groupVotes.get(sid);
    let group = 1;
    if (votes && votes.g2 !== votes.g1) {
      group = votes.g2 > votes.g1 ? 2 : 1;
    } else if (group2Sids.has(sid) && !group1Sids.has(sid)) {
      group = 2;
    } else if (group1Sids.has(sid) && !group2Sids.has(sid)) {
      group = 1;
    } else {
      const rawSideVote = (rw.ctVotes || 0) !== (rw.tVotes || 0)
        ? ((rw.tVotes || 0) > (rw.ctVotes || 0) ? 'T' : 'CT')
        : '';
      const fallbackSide = String(p?.sides_seen?.[0] || rawPlayerSideBySid.get(sid) || rawSideVote || '').trim().toUpperCase();
      group = (fallbackSide === 'T' || fallbackSide === '2') ? 2 : 1;
    }
    const displayName = clean(p?.display_name || p?.names_seen?.[0] || sid, 60);

    return {
      steamid: sid,
      playerId: String(p?.player_id || `steam:${sid}`),
      displayName,
      namesSeen: Array.isArray(p?.names_seen) ? p.names_seen : [displayName],
      group,
      kills,
      deaths,
      assists,
      hs,
      headshots,
      damage,
      adr,
      ef,
      ud,
      mvp,
      openingKills: Math.round(pickPositive(rOpen, agg.opening_kills)),
      tradeKills: Math.round(pickPositive(rTrade, agg.trade_kills)),
      flashAssists: Math.round(pickPositive(rFlash, agg.flash_assists)),
      clutchesWon: Math.round(num(agg.clutches_won ?? 0)),
      kast: agg.kast != null ? Math.round(num(agg.kast <= 1 ? agg.kast * 100 : agg.kast)) : null,
      suggestedSitePlayerId: suggestSitePlayerId([displayName, ...(p?.names_seen || [])], sitePlayers),
    };
  });

  const g1Count = players.filter((p) => p.group === 1).length;
  const g2Count = players.filter((p) => p.group === 2).length;
  if (players.length >= 6 && (g1Count === 0 || g2Count === 0)) {
    const half = Math.ceil(players.length / 2);
    players.forEach((p, idx) => {
      p.group = idx < half ? 1 : 2;
    });
  }

  players.sort((a, b) => a.group - b.group || b.kills - a.kills || a.displayName.localeCompare(b.displayName));

  const datePart = String(dossier?.provenance?.extracted_at_utc || new Date().toISOString()).slice(0, 10);
  const rawDefaultFolder = `${datePart} ${mapName || 'CS2'}`.replace(/[<>:"/\\|?*]+/g, ' ').trim();
  const fnDateMatch = String(sourceFileName || '').match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:[-_.T ]?(\d{2})[-_.]?(\d{2}))?/);
  let matchTimeIso = null;
  if (fnDateMatch) {
    const [, y, mo, d, hh = '00', mm = '00'] = fnDateMatch;
    const candidate = new Date(`${y}-${mo}-${d}T${hh}:${mm}:00`);
    if (!Number.isNaN(candidate.getTime())) {
      matchTimeIso = `${y}-${mo}-${d}T${hh}:${mm}`;
    }
  }

  return {
    jobId,
    sourceFileName,
    defaultFolderName: rawDefaultFolder.slice(0, 80),
    matchTimeIso,
    mapName,
    group1Score,
    group2Score,
    roundWinners,
    totalRoundsRecorded: nonKnifeRounds.length || liveRounds.length || (group1Score + group2Score),
    knifeRoundsSkipped,
    players,
    reportSummary: {
      elapsedSeconds: report?.elapsed_seconds ?? null,
      warningsCount: Array.isArray(report?.warnings) ? report.warnings.length : 0,
      matchFileSizeBytes: matchFileSizeBytes || 0,
      rawFileSizeBytes: rawFileSizeBytes || dossier?.provenance?.raw_archive?.file_size_bytes || 0,
    },
    warnings: (Array.isArray(dossier?.coverage?.warnings) ? dossier.coverage.warnings : [])
      .filter((w) => !/round boundaries reconstructed|warmup.*relaxed|warmup flag bypassed|parseEvents extra props/i.test(String(w || '')))
      .slice(0, 10),
  };
}

