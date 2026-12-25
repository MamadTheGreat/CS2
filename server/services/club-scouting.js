/* MatchMind CS2 5v5 Club Opponent Scouting & Counter-Tactics (/server/services/club-scouting.js)
 * Strictly isolated server-side analyzer backed ONLY by 5v5 club sheets-store data.
 * Null-safe when sample size < 3 matches. Zero personal Google Drive imports or references.
 */
import { normalizeServerLocale } from '../locales/registry.js';
import { clean, num } from './sheets-store.js';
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
