/* MatchMind CS2 5v5 Club Opponent Scouting & Counter-Tactics (/server/services/club-scouting.js)
 * Strictly isolated server-side analyzer backed ONLY by 5v5 club sheets-store data.
 * Null-safe when sample size < 3 matches. Zero personal Google Drive imports or references.
 */
import { normalizeServerLocale } from '../locales/registry.js';
import { clean, num, normalizeClubStratSlug } from './sheets-store.js';
import { computeLobbyTacticalAnalysis, roundTrendValue } from './map-advice.js';

export const CLUB_MIN_SCOUT_GAMES = 3;

function localizeClubTeamLabel(teamObj, isEn) {
  const hay = `${teamObj?.id || ''} ${teamObj?.name || ''}`.toLowerCase();
  if (hay.includes('bahare') || hay.includes('بهاره')) return isEn ? 'Bahare' : 'بهاره';
  if (hay.includes('fartang') || hay.includes('فرتنگ')) return isEn ? 'Fartang' : 'فرتنگ';
  return clean(teamObj?.name || teamObj?.id || (isEn ? 'Opponent Team' : 'تیم حریف'), 60);
}

function buildTeamCounterTactics({ targetSideName, targetAnalysis, roleCoverage, keyThreats, perMapBreakdown, targetKey, isEn }) {
  const tactics = [];
  const oppKey = targetKey === 'team_a' ? 'team_b' : 'team_a';

  // 1) Strongest map to ban / weakest map to punish
  const played = (Array.isArray(perMapBreakdown) ? perMapBreakdown : []).filter(
    (m) => num(m?.[targetKey]?.unique_matches) >= CLUB_MIN_SCOUT_GAMES
  );
  if (played.length) {
    const strongest = played
      .slice()
      .sort((a, b) => (b[targetKey].smoothed_win_rate_pct ?? -1) - (a[targetKey].smoothed_win_rate_pct ?? -1))[0];
    const weakest = played
      .slice()
      .sort((a, b) => (a[targetKey].smoothed_win_rate_pct ?? 101) - (b[targetKey].smoothed_win_rate_pct ?? 101))[0];

    if (strongest && (strongest[targetKey].win_rate_pct ?? 0) >= 60) {
      tactics.push({
        code: 'VETO_TARGET_STRONG_MAP',
        map: strongest.map_name,
        metric: 'win_rate_pct',
        evidence: {
          games: strongest[targetKey].unique_matches,
          winRate: strongest[targetKey].win_rate_pct,
        },
        text: isEn
          ? `Ban priority: ${strongest.map_name} — ${targetSideName} holds a ${strongest[targetKey].win_rate_pct}% win rate across ${strongest[targetKey].unique_matches} matches.`
          : `اولویت بن: ${strongest.map_name} — ${targetSideName} در ${strongest[targetKey].unique_matches} بازی نرخ برد ${strongest[targetKey].win_rate_pct}٪ ثبت کرده است.`,
      });
    } else if (weakest && (weakest[targetKey].win_rate_pct ?? 100) <= 42 && num(weakest[oppKey]?.unique_matches) >= 1) {
      tactics.push({
        code: 'PICK_TARGET_WEAK_MAP',
        map: weakest.map_name,
        metric: 'win_rate_pct',
        evidence: {
          games: weakest[targetKey].unique_matches,
          winRate: weakest[targetKey].win_rate_pct,
        },
        text: isEn
          ? `Punish pick: ${weakest.map_name} — ${targetSideName} drops to ${weakest[targetKey].win_rate_pct}% win rate across ${weakest[targetKey].unique_matches} matches.`
          : `انتخاب پیشنهادی: ${weakest.map_name} — نرخ برد ${targetSideName} در ${weakest[targetKey].unique_matches} بازی به ${weakest[targetKey].win_rate_pct}٪ کاهش می‌یابد.`,
      });
    }
  }

  // 2) Top opposing threat focus or missing core role gap
  const topThreat = Array.isArray(keyThreats) ? keyThreats[0] : null;
  if (tactics.length < 2 && topThreat && topThreat.games >= CLUB_MIN_SCOUT_GAMES && (topThreat.avg_rating ?? 0) > 0) {
    tactics.push({
      code: 'CONTAIN_KEY_THREAT',
      map: topThreat.best_map?.map || null,
      metric: 'avg_rating',
      evidence: {
        playerName: topThreat.name,
        games: topThreat.games,
        avgRating: topThreat.avg_rating,
        avgAdr: topThreat.avg_adr,
      },
      text: isEn
        ? `Neutralize ${topThreat.name} (rating ${topThreat.avg_rating}${topThreat.avg_adr != null ? `, ADR ${topThreat.avg_adr}` : ''} over ${topThreat.games} matches) with early trade setups and utility denial.`
        : `مهار ${topThreat.name} (امتیاز ${topThreat.avg_rating}${topThreat.avg_adr != null ? `، ADR ${topThreat.avg_adr}` : ''} در ${topThreat.games} بازی) با پوشش ترید نزدیک و یوتیلیتی ضد‌انتری.`,
    });
  }

  const missingRoles = Array.isArray(roleCoverage?.missing_core_roles_labels)
    ? roleCoverage.missing_core_roles_labels
    : [];
  if (tactics.length < 2 && missingRoles.length > 0 && targetAnalysis?.matches_analyzed >= CLUB_MIN_SCOUT_GAMES) {
    tactics.push({
      code: 'EXPLOIT_ROLE_GAP',
      map: null,
      metric: 'missing_core_roles',
      evidence: { missingRoles },
      text: isEn
        ? `${targetSideName} shows a role-coverage gap (${missingRoles.slice(0, 2).join(', ')}). Push multi-layered executes or mid-round tempo shifts.`
        : `${targetSideName} در نقش‌های کلیدی (${missingRoles.slice(0, 2).join('، ')}) کمبود پوشش دارد؛ از یوتیلیتی ترکیبی و تغییر تمپو میدراند استفاده کنید.`,
    });
  }

  return tactics.slice(0, 2);
}

function buildPlayerCounterTactics({ playerRow, isEn }) {
  const tactics = [];
  if (!playerRow || playerRow.games < CLUB_MIN_SCOUT_GAMES) return tactics;

  if (playerRow.best_map?.map && playerRow.best_map.games >= 2) {
    tactics.push({
      code: 'RESPECT_PLAYER_BEST_MAP',
      map: playerRow.best_map.map,
      metric: 'best_map_rating',
      evidence: { games: playerRow.best_map.games, avgRating: playerRow.best_map.avg_rating },
      text: isEn
        ? `${playerRow.name} peaks on ${playerRow.best_map.map} (avg rating ${playerRow.best_map.avg_rating ?? '—'} in ${playerRow.best_map.games} games). Bring utility denial when contesting their comfort map.`
        : `اوج عملکرد ${playerRow.name} روی ${playerRow.best_map.map} است (میانگین ${playerRow.best_map.avg_rating ?? '—'} در ${playerRow.best_map.games} بازی)؛ برای مهار او یوتیلیتی نگه دارید.`,
    });
  }

  if (playerRow.worst_map?.map && playerRow.worst_map.games >= 2 && tactics.length < 2) {
    tactics.push({
      code: 'TARGET_PLAYER_WEAK_MAP',
      map: playerRow.worst_map.map,
      metric: 'worst_map_rating',
      evidence: { games: playerRow.worst_map.games, avgRating: playerRow.worst_map.avg_rating },
      text: isEn
        ? `${playerRow.name} struggles most on ${playerRow.worst_map.map} (avg rating ${playerRow.worst_map.avg_rating ?? '—'} across ${playerRow.worst_map.games} games).`
        : `${playerRow.name} روی ${playerRow.worst_map.map} کم‌اثرتر بوده است (میانگین ${playerRow.worst_map.avg_rating ?? '—'} در ${playerRow.worst_map.games} بازی).`,
    });
  }

  if (tactics.length < 2 && playerRow.role && playerRow.role !== 'insufficient_data') {
    const roleHint =
      playerRow.role === 'entry'
        ? (isEn ? 'Avoid solo dry peeks; anchor with crossfires and pop-flashes.' : 'از دوئل انفرادی خشک پرهیز کنید؛ کراس‌فایر و پاپ‌فلش بچینید.')
        : playerRow.role === 'support'
          ? (isEn ? 'Apply early mid-round pressure to interrupt their utility timings.' : 'با فشار سریع‌تر میدراند، زمان‌بندی یوتیلیتی او را برهم بزنید.')
          : (isEn ? 'Force rotations and trade efficiently rather than chasing isolated fights.' : 'به جای درگیری‌های ایزوله، با روتیشن سریع و ترید منظم مقابله کنید.');
    tactics.push({
      code: `COUNTER_ROLE_${String(playerRow.role).toUpperCase()}`,
      map: null,
      metric: 'role',
      evidence: { role: playerRow.role },
      text: roleHint,
    });
  }

  return tactics.slice(0, 2);
}

/**
 * Pure 5v5 Club Opponent Scouting generator backed strictly by sheets-store appData.
 */
export function buildClubOpponentScouting(
  appData = {},
  {
    targetTeamId = '',
    targetPlayerId = '',
    locale = 'fa',
    minGames = CLUB_MIN_SCOUT_GAMES,
  } = {}
) {
  const safeLocale = normalizeServerLocale(locale) || 'fa';
  const isEn = safeLocale === 'en';
  const safeMinGames = Math.max(CLUB_MIN_SCOUT_GAMES, Math.floor(Number(minGames) || CLUB_MIN_SCOUT_GAMES));

  const matches = Array.isArray(appData?.matches) ? appData.matches : [];
  const teams = Array.isArray(appData?.teams) ? appData.teams : [];
  const players = Array.isArray(appData?.players) ? appData.players : [];

  const analysis = computeLobbyTacticalAnalysis(appData, { locale: safeLocale });
  const teamA = analysis?.teams?.team_a || { id: teams[0]?.id || 'team-fartang', name: teams[0]?.name || 'Fartang', roster: [] };
  const teamB = analysis?.teams?.team_b || { id: teams[1]?.id || 'team-bahare', name: teams[1]?.name || 'Bahare', roster: [] };

  const cleanTargetTeamId = clean(targetTeamId, 80);
  const targetKey = cleanTargetTeamId && String(teamB.id) === cleanTargetTeamId ? 'team_b' : 'team_a';
  const targetTeam = targetKey === 'team_b' ? teamB : teamA;
  const targetSideName = localizeClubTeamLabel(targetTeam, isEn);

  const perMap = Array.isArray(analysis?.pick_ban_recommendations?.per_map_breakdown)
    ? analysis.pick_ban_recommendations.per_map_breakdown
    : [];
  const teamMatchesPlayed = perMap.reduce((acc, m) => Math.max(acc, num(m?.[targetKey]?.unique_matches)), 0);
  const totalTeamH2h = num(analysis?.team_h2h?.matches_played);
  const totalMatchesSample = Math.max(
    matches.filter((m) => String(m?.team1Id || '') === String(targetTeam.id) || String(m?.team2Id || '') === String(targetTeam.id)).length,
    totalTeamH2h,
    teamMatchesPlayed
  );

  const availableTargets = [
    { id: String(teamA.id), name: localizeClubTeamLabel(teamA, isEn), key: 'team_a' },
    { id: String(teamB.id), name: localizeClubTeamLabel(teamB, isEn), key: 'team_b' },
  ];

  const rosterRolesAll = Array.isArray(analysis?.roles_by_team?.[targetKey])
    ? analysis.roles_by_team[targetKey]
    : [];
  const rosterOptions = rosterRolesAll.map((r) => ({
    id: String(r.player_id || ''),
    name: clean(r.name || r.player_id, 60),
    games: num(r.games),
  }));

  let teamReport;
  if (totalMatchesSample < safeMinGames) {
    teamReport = {
      status: 'insufficient_sample',
      min_games: safeMinGames,
      matches_analyzed: totalMatchesSample,
      target_team: { id: String(targetTeam.id), name: targetSideName, key: targetKey },
      favorite_maps: null,
      weakest_maps: null,
      key_threats: null,
      synergy_duos: null,
      role_coverage: null,
      counter_tactics: [],
      note: isEn
        ? `At least ${safeMinGames} recorded 5v5 club matches are required to scout ${targetSideName} (currently ${totalMatchesSample}).`
        : `برای اسکاوتینگ ${targetSideName} حداقل ${safeMinGames} مسابقهٔ ثبت‌شده در کلاب ۵v۵ لازم است (فعلاً ${totalMatchesSample} بازی).`,
    };
  } else {
    const playedMaps = perMap
      .filter((m) => num(m?.[targetKey]?.unique_matches) > 0)
      .map((m) => ({
        map: m.map_name,
        games: m[targetKey].unique_matches,
        win_rate_pct: m[targetKey].win_rate_pct,
        smoothed_win_rate_pct: m[targetKey].smoothed_win_rate_pct,
        avg_rating: m[targetKey].avg_rating,
        confidence: m[targetKey].confidence,
      }));

    const favoriteMaps = playedMaps
      .slice()
      .sort((a, b) => b.games - a.games || (b.smoothed_win_rate_pct ?? -1) - (a.smoothed_win_rate_pct ?? -1))
      .slice(0, 3);
    const weakestMaps = playedMaps
      .filter((m) => m.games >= 2)
      .sort((a, b) => (a.smoothed_win_rate_pct ?? 101) - (b.smoothed_win_rate_pct ?? 101) || b.games - a.games)
      .slice(0, 3);

    const keyThreats = rosterRolesAll
      .filter((r) => num(r.games) >= safeMinGames)
      .map((r) => ({
        player_id: String(r.player_id || ''),
        name: clean(r.name || r.player_id, 60),
        games: num(r.games),
        role: r.role,
        role_label: r.role_label,
        avg_rating: r.basis_metrics?.avgRating ?? null,
        avg_adr: r.basis_metrics?.adrAvg ?? null,
        kd: r.basis_metrics?.kd ?? null,
        win_rate_pct: r.basis_metrics?.winRatePct ?? null,
        best_map: r.best_map || null,
      }))
      .sort((a, b) => (b.avg_rating ?? -1) - (a.avg_rating ?? -1) || b.games - a.games)
      .slice(0, 3);

    const strongDuos = (Array.isArray(analysis?.synergy?.[targetKey]?.strongest_duos)
      ? analysis.synergy[targetKey].strongest_duos
      : []
    )
      .filter((d) => num(d.games_together) >= safeMinGames)
      .slice(0, 2);

    const roleCoverage = analysis?.team_role_coverage?.[targetKey] || null;
    const counterTactics = buildTeamCounterTactics({
      targetSideName,
      targetAnalysis: analysis,
      roleCoverage,
      keyThreats,
      perMapBreakdown: perMap,
      targetKey,
      isEn,
    });

    teamReport = {
      status: 'ready',
      min_games: safeMinGames,
      matches_analyzed: totalMatchesSample,
      target_team: { id: String(targetTeam.id), name: targetSideName, key: targetKey },
      favorite_maps: favoriteMaps.length ? favoriteMaps : null,
      weakest_maps: weakestMaps.length ? weakestMaps : null,
      key_threats: keyThreats.length ? keyThreats : null,
      synergy_duos: strongDuos.length ? strongDuos : null,
      role_coverage: roleCoverage,
      counter_tactics: counterTactics,
      note: null,
    };
  }

  let playerReport = null;
  const cleanTargetPlayerId = clean(targetPlayerId, 80);
  if (cleanTargetPlayerId) {
    const allRoles = [
      ...(Array.isArray(analysis?.roles_by_team?.team_a) ? analysis.roles_by_team.team_a : []),
      ...(Array.isArray(analysis?.roles_by_team?.team_b) ? analysis.roles_by_team.team_b : []),
    ];
    const foundRole = allRoles.find((r) => String(r.player_id) === cleanTargetPlayerId) || null;
    const foundPlayer = players.find((p) => String(p.id) === cleanTargetPlayerId) || null;
    const pName = clean(foundRole?.name || foundPlayer?.name || cleanTargetPlayerId, 60);
    const pGames = num(foundRole?.games);

    if (!foundRole || pGames < safeMinGames) {
      playerReport = {
        status: 'insufficient_sample',
        min_games: safeMinGames,
        player_id: cleanTargetPlayerId,
        name: pName,
        games: pGames,
        role: null,
        avg_rating: null,
        avg_adr: null,
        kd: null,
        win_rate_pct: null,
        best_map: null,
        worst_map: null,
        counter_tactics: [],
        note: isEn
          ? `At least ${safeMinGames} recorded club matches are required to scout ${pName} (currently ${pGames}).`
          : `برای اسکاوتینگ ${pName} حداقل ${safeMinGames} بازی ثبت‌شده در کلاب لازم است (فعلاً ${pGames} بازی).`,
      };
    } else {
      playerReport = {
        status: 'ready',
        min_games: safeMinGames,
        player_id: cleanTargetPlayerId,
        name: pName,
        games: pGames,
        role: foundRole.role,
        role_label: foundRole.role_label,
        avg_rating: foundRole.basis_metrics?.avgRating != null ? roundTrendValue(foundRole.basis_metrics.avgRating, 1) : null,
        avg_adr: foundRole.basis_metrics?.adrAvg != null ? roundTrendValue(foundRole.basis_metrics.adrAvg, 1) : null,
        kd: foundRole.basis_metrics?.kd != null ? roundTrendValue(foundRole.basis_metrics.kd, 2) : null,
        win_rate_pct: foundRole.basis_metrics?.winRatePct != null ? roundTrendValue(foundRole.basis_metrics.winRatePct, 1) : null,
        best_map: foundRole.best_map || null,
        worst_map: foundRole.worst_map || null,
        counter_tactics: buildPlayerCounterTactics({ playerRow: foundRole, isEn }),
        note: null,
      };
    }
  }

  return {
    ok: true,
    workspace: 'club_lobby',
    locale: safeLocale,
    minGames: safeMinGames,
    availableTargets,
    rosterOptions,
    teamReport,
    playerReport,
  };
}

function buildPatternSeedDoc({ mapSlug, side, presetType, title, notes, isEn }) {
  const slug = normalizeClubStratSlug(mapSlug || 'mirage');
  const safeSide = side === 'CT' ? 'CT' : 'T';
  const prefix = safeSide === 'CT' ? 'CT' : 'T';

  const coords = presetType === 'retake_setup'
    ? [
        { role: 'entry', x: 255, y: 295, toX: 355, toY: 405, phase: 'phase_2', offset: 3, color: '#fb7185' },
        { role: 'support', x: 215, y: 365, toX: 325, toY: 445, phase: 'phase_1', offset: 0, color: '#38bdf8' },
        { role: 'awp', x: 520, y: 255, toX: 485, toY: 365, phase: 'phase_2', offset: 3, color: '#facc15' },
        { role: 'igl', x: 645, y: 310, toX: 540, toY: 420, phase: 'phase_1', offset: 0, color: '#b4f71e' },
        { role: 'lurk', x: 755, y: 380, toX: 620, toY: 445, phase: 'phase_3', offset: 6, color: '#c084fc' },
      ]
    : presetType === 'threat_contain'
      ? [
          { role: 'entry', x: 325, y: 345, toX: 395, toY: 425, phase: 'phase_2', offset: 3, color: '#fb7185' },
          { role: 'support', x: 405, y: 315, toX: 430, toY: 410, phase: 'phase_1', offset: 0, color: '#38bdf8' },
          { role: 'awp', x: 540, y: 340, toX: 515, toY: 455, phase: 'phase_2', offset: 3, color: '#facc15' },
          { role: 'igl', x: 635, y: 375, toX: 565, toY: 465, phase: 'phase_2', offset: 3, color: '#b4f71e' },
          { role: 'lurk', x: 740, y: 320, toX: 675, toY: 425, phase: 'phase_3', offset: 6, color: '#c084fc' },
        ]
      : [
          { role: 'entry', x: 310, y: 735, toX: 320, toY: 545, phase: 'phase_2', offset: 3, color: '#fb7185' },
          { role: 'support', x: 395, y: 785, toX: 380, toY: 605, phase: 'phase_1', offset: 0, color: '#38bdf8' },
          { role: 'awp', x: 512, y: 790, toX: 512, toY: 615, phase: 'phase_2', offset: 3, color: '#facc15' },
          { role: 'igl', x: 620, y: 765, toX: 575, toY: 585, phase: 'phase_1', offset: 0, color: '#b4f71e' },
          { role: 'lurk', x: 745, y: 715, toX: 720, toY: 525, phase: 'phase_3', offset: 6, color: '#c084fc' },
        ];

  const items = [];
  for (let i = 0; i < coords.length; i += 1) {
    const c = coords[i];
    items.push({
      id: `ci_tk_${presetType}_${i + 1}`,
      kind: 'token',
      label: `${prefix}${i + 1}`,
      side: safeSide,
      role: c.role,
      x: c.x,
      y: c.y,
      level: 'upper',
    });
    items.push({
      id: `ci_arr_${presetType}_${i + 1}`,
      kind: 'arrow',
      role: c.role,
      phase: c.phase,
      offset_sec: c.offset,
      color: c.color,
      level: 'upper',
      points: [
        { x: c.x, y: c.y },
        { x: c.toX, y: c.toY },
      ],
    });
  }

  const utilityItems = presetType === 'retake_setup'
    ? [
        {
          id: `ci_uv_${presetType}_1`,
          kind: 'utility_vector',
          grenade: 'smoke',
          role: 'support',
          phase: 'phase_1',
          offset_sec: 0,
          throw_style: 'stand',
          radius: 36,
          origin: { x: 215, y: 365 },
          landing: { x: 405, y: 455 },
          level: 'upper',
        },
        {
          id: `ci_uv_${presetType}_2`,
          kind: 'utility_vector',
          grenade: 'flash',
          role: 'igl',
          phase: 'phase_2',
          offset_sec: 3,
          throw_style: 'popflash',
          radius: 26,
          origin: { x: 645, y: 310 },
          landing: { x: 495, y: 430 },
          level: 'upper',
        },
        {
          id: `ci_uv_${presetType}_3`,
          kind: 'utility_vector',
          grenade: 'molotov',
          role: 'entry',
          phase: 'phase_3',
          offset_sec: 6,
          throw_style: 'runthrow',
          radius: 34,
          origin: { x: 325, y: 385 },
          landing: { x: 455, y: 465 },
          level: 'upper',
        },
      ]
    : [
        {
          id: `ci_uv_${presetType}_1`,
          kind: 'utility_vector',
          grenade: 'smoke',
          role: 'support',
          phase: 'phase_1',
          offset_sec: 0,
          throw_style: 'jumpthrow',
          radius: 38,
          origin: { x: 395, y: 785 },
          landing: { x: 365, y: 465 },
          level: 'upper',
        },
        {
          id: `ci_uv_${presetType}_2`,
          kind: 'utility_vector',
          grenade: 'smoke',
          role: 'igl',
          phase: 'phase_1',
          offset_sec: 0,
          throw_style: 'jumpthrow',
          radius: 38,
          origin: { x: 620, y: 765 },
          landing: { x: 525, y: 450 },
          level: 'upper',
        },
        {
          id: `ci_uv_${presetType}_3`,
          kind: 'utility_vector',
          grenade: 'flash',
          role: 'support',
          phase: 'phase_2',
          offset_sec: 3,
          throw_style: 'popflash',
          radius: 26,
          origin: { x: 390, y: 660 },
          landing: { x: 340, y: 495 },
          level: 'upper',
        },
      ];

  const sightlineItems = presetType === 'threat_contain'
    ? [
        {
          id: `ci_sl_${presetType}_1`,
          kind: 'sightline_cone',
          role: 'awp',
          position: { x: 540, y: 340 },
          angle_deg: 105,
          fov_deg: 28,
          length_px: 190,
          opacity: 0.28,
          level: 'upper',
          label: isEn ? 'Crossfire Hold' : 'هولد کراس‌فایر',
        },
      ]
    : [];

  return {
    version: 2,
    scope: 'club',
    source: 'club',
    slug,
    map: `de_${slug}`,
    level: 'upper',
    side: safeSide,
    title: clean(title, 100),
    items,
    utilityItems,
    ...(sightlineItems.length ? { sightlineItems } : {}),
    notes: clean(notes, 600),
  };
}

/**
 * Derives recurring team strength/weakness patterns from 5v5 club match history ONLY
 * for seeding setups/retakes onto the shared club strat board.
 * Strictly isolated from personal user accounts and private archives.
 */
export function buildClubStratInsights(
  appData = {},
  {
    targetTeamId = '',
    mapSlug = '',
    side = 'T',
    locale = 'fa',
    minGames = CLUB_MIN_SCOUT_GAMES,
  } = {}
) {
  const safeLocale = normalizeServerLocale(locale) || 'fa';
  const isEn = safeLocale === 'en';
  const safeSide = String(side || 'T').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
  const wantedMap = mapSlug && String(mapSlug).trim().toLowerCase() !== 'all'
    ? normalizeClubStratSlug(mapSlug)
    : '';

  const scouting = buildClubOpponentScouting(appData, {
    targetTeamId,
    locale: safeLocale,
    minGames,
  });
  const report = scouting.teamReport;
  const targetName = report?.target_team?.name || (isEn ? 'Club Team' : 'تیم کلاب');

  if (!report || report.status !== 'ready') {
    return {
      ok: true,
      workspace: 'club_lobby',
      locale: safeLocale,
      status: 'insufficient_sample',
      minGames: scouting.minGames,
      matchesAnalyzed: num(report?.matches_analyzed),
      targetTeam: report?.target_team || null,
      availableTargets: scouting.availableTargets,
      mapFilter: wantedMap || 'all',
      sideFilter: safeSide,
      patterns: [],
      note: report?.note || (isEn
        ? `At least ${scouting.minGames} recorded 5v5 club matches are required to generate recurring team patterns.`
        : `برای استخراج الگوهای پرتکرار تیمی حداقل ${scouting.minGames} مسابقهٔ ثبت‌شده در کلاب ۵v۵ لازم است.`),
    };
  }

  const patterns = [];

  // 1) Weakest map -> structured CT retake / anchor stabilization setup
  const weakList = Array.isArray(report.weakest_maps) ? report.weakest_maps : [];
  const weakMatch = (wantedMap ? weakList.find((m) => normalizeClubStratSlug(m.map) === wantedMap) : null)
    || weakList.find((m) => m.games >= 2 && (m.win_rate_pct ?? 100) <= 50)
    || null;
  if (weakMatch) {
    const slug = normalizeClubStratSlug(weakMatch.map);
    const title = isEn
      ? `Retake Reset — ${weakMatch.map} (${weakMatch.win_rate_pct}% WR)`
      : `بازآرایی ریتیک — ${weakMatch.map} (${weakMatch.win_rate_pct}٪ برد)`;
    const summary = isEn
      ? `${targetName} sits at ${weakMatch.win_rate_pct}% win rate over ${weakMatch.games} matches on ${weakMatch.map}. Seed a synchronized 5-role retake with 0s smoke, +3s popflash, and +6s clear molly.`
      : `${targetName} در ${weakMatch.games} بازی روی ${weakMatch.map} نرخ برد ${weakMatch.win_rate_pct}٪ داشته است. چیدمان ریتیک هماهنگ با اسموک (0s)، پاپ‌فلش (+3s) و مولی پاک‌سازی (+6s).`;
    patterns.push({
      id: `club_pat_weak_${slug}`,
      code: 'WEAK_MAP_RETAKE_SETUP',
      kind: 'weakness',
      presetType: 'retake_setup',
      map: slug,
      side: 'CT',
      title,
      summary,
      evidence: { games: weakMatch.games, winRate: weakMatch.win_rate_pct, avgRating: weakMatch.avg_rating ?? null },
      recommendedRoles: ['support', 'igl', 'entry', 'awp', 'lurk'],
      seedHints: buildPatternSeedDoc({ mapSlug: slug, side: 'CT', presetType: 'retake_setup', title, notes: summary, isEn }),
    });
  }

  // 2) Strongest map -> reinforce repeatable execute default
  const favList = Array.isArray(report.favorite_maps) ? report.favorite_maps : [];
  const strongMatch = (wantedMap ? favList.find((m) => normalizeClubStratSlug(m.map) === wantedMap) : null)
    || favList.find((m) => m.games >= scouting.minGames && (m.win_rate_pct ?? 0) >= 52)
    || favList[0]
    || null;
  if (strongMatch) {
    const slug = normalizeClubStratSlug(strongMatch.map);
    const title = isEn
      ? `Core Execute — ${strongMatch.map} (${strongMatch.win_rate_pct ?? '—'}% WR)`
      : `ست‌آپ اصلی — ${strongMatch.map} (${strongMatch.win_rate_pct ?? '—'}٪ برد)`;
    const summary = isEn
      ? `Highest comfort map for ${targetName} (${strongMatch.games} matches). Lock in a repeatable 5-role layered execute with dual 0s smokes and +3s entry flash.`
      : `پرتکرارترین نقشهٔ ${targetName} (${strongMatch.games} بازی). تثبیت ست‌آپ ۵نقش با دو اسموک هم‌زمان (0s) و فلش ورود (+3s).`;
    patterns.push({
      id: `club_pat_strong_${slug}`,
      code: 'STRONG_MAP_DEFAULT_EXECUTE',
      kind: 'strength',
      presetType: 'execute_setup',
      map: slug,
      side: 'T',
      title,
      summary,
      evidence: { games: strongMatch.games, winRate: strongMatch.win_rate_pct ?? null, avgRating: strongMatch.avg_rating ?? null },
      recommendedRoles: ['support', 'igl', 'entry', 'awp', 'lurk'],
      seedHints: buildPatternSeedDoc({ mapSlug: slug, side: 'T', presetType: 'execute_setup', title, notes: summary, isEn }),
    });
  }

  // 3) Role coverage gap -> balanced 5-role template
  const missingRoles = Array.isArray(report.role_coverage?.missing_core_roles_labels)
    ? report.role_coverage.missing_core_roles_labels
    : [];
  if (missingRoles.length > 0 && patterns.length < 4) {
    const slug = wantedMap || normalizeClubStratSlug(strongMatch?.map || weakMatch?.map || 'mirage');
    const title = isEn
      ? `Role Balance Setup (${missingRoles.slice(0, 2).join(', ')})`
      : `پوشش کمبود نقش (${missingRoles.slice(0, 2).join('، ')})`;
    const summary = isEn
      ? `Recurring gap detected in ${missingRoles.slice(0, 2).join(' & ')}. Assign all 5 slots explicitly before round start so trade & utility responsibilities stay covered.`
      : `کمبود تکرارشونده در نقش‌های ${missingRoles.slice(0, 2).join(' و ')} دیده می‌شود؛ با تعیین هر ۵ نقش روی تخته، ترید و یوتیلیتی بدون خلأ می‌ماند.`;
    patterns.push({
      id: `club_pat_roles_${slug}`,
      code: 'ROLE_GAP_LAYERED_EXECUTE',
      kind: 'weakness',
      presetType: 'role_balance',
      map: slug,
      side: safeSide,
      title,
      summary,
      evidence: { missingRoles: missingRoles.slice(0, 3) },
      recommendedRoles: ['entry', 'support', 'awp', 'igl', 'lurk'],
      seedHints: buildPatternSeedDoc({ mapSlug: slug, side: safeSide, presetType: 'execute_setup', title, notes: summary, isEn }),
    });
  }

  // 4) Key opposing threat -> crossfire & utility containment setup
  const topThreat = Array.isArray(report.key_threats) ? report.key_threats[0] : null;
  if (topThreat && topThreat.games >= scouting.minGames && patterns.length < 4) {
    const slug = wantedMap || normalizeClubStratSlug(topThreat.best_map?.map || strongMatch?.map || 'mirage');
    const title = isEn
      ? `Anti-Threat Hold (${clean(topThreat.name, 40)})`
      : `چیدمان مهار (${clean(topThreat.name, 40)})`;
    const summary = isEn
      ? `${clean(topThreat.name, 40)} averages ${topThreat.avg_rating ?? '—'} rating${topThreat.avg_adr != null ? ` / ${topThreat.avg_adr} ADR` : ''} across ${topThreat.games} matches. Set up an AWP crossfire cone with close trade support.`
      : `${clean(topThreat.name, 40)} میانگین امتیاز ${topThreat.avg_rating ?? '—'}${topThreat.avg_adr != null ? ` و ADR ${topThreat.avg_adr}` : ''} در ${topThreat.games} بازی دارد؛ زاویهٔ کراس‌فایر AWP و ترید نزدیک بچینید.`;
    patterns.push({
      id: `club_pat_threat_${clean(topThreat.player_id || 'top', 40).replace(/[^a-zA-Z0-9_-]/g, '')}`,
      code: 'CONTAIN_KEY_THREAT_SETUP',
      kind: 'weakness',
      presetType: 'threat_contain',
      map: slug,
      side: 'CT',
      title,
      summary,
      evidence: {
        playerName: clean(topThreat.name, 60),
        games: topThreat.games,
        avgRating: topThreat.avg_rating ?? null,
        avgAdr: topThreat.avg_adr ?? null,
      },
      recommendedRoles: ['awp', 'support', 'entry', 'igl', 'lurk'],
      seedHints: buildPatternSeedDoc({ mapSlug: slug, side: 'CT', presetType: 'threat_contain', title, notes: summary, isEn }),
    });
  }

  return {
    ok: true,
    workspace: 'club_lobby',
    locale: safeLocale,
    status: patterns.length ? 'ready' : 'insufficient_sample',
    minGames: scouting.minGames,
    matchesAnalyzed: num(report.matches_analyzed),
    targetTeam: report.target_team,
    availableTargets: scouting.availableTargets,
    mapFilter: wantedMap || 'all',
    sideFilter: safeSide,
    patterns: patterns.slice(0, 4),
    note: patterns.length
      ? null
      : (isEn
          ? 'Not enough recurring map or role patterns yet from recorded club history.'
          : 'هنوز الگوی پرتکرار نقشه یا نقش کافی در تاریخچهٔ مسابقات کلاب ثبت نشده است.'),
  };
}

