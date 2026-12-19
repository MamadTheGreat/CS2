export const CS2_BENCHMARK_TIER_ORDER = Object.freeze([
  'tier_1',
  'tier_2',
  'tier_3',
  'tier_4',
  'tier_5',
  'tier_6',
  'tier_7',
]);

export const CS2_RANK_BENCHMARKS = Object.freeze({
  tier_1: Object.freeze({ adr: 64, kd_ratio: 0.88, headshot_pct: 32, kast_pct: 64, opening_duel_win_pct: 44, utility_dmg_per_game: 75, early_death_pct: 18, untraded_death_pct: 68, clutch_win_pct: 14 }),
  tier_2: Object.freeze({ adr: 71, kd_ratio: 0.95, headshot_pct: 37, kast_pct: 68, opening_duel_win_pct: 47, utility_dmg_per_game: 105, early_death_pct: 15, untraded_death_pct: 63, clutch_win_pct: 17 }),
  tier_3: Object.freeze({ adr: 76, kd_ratio: 1.02, headshot_pct: 42, kast_pct: 71, opening_duel_win_pct: 49, utility_dmg_per_game: 135, early_death_pct: 13, untraded_death_pct: 58, clutch_win_pct: 20 }),
  tier_4: Object.freeze({ adr: 81, kd_ratio: 1.08, headshot_pct: 46, kast_pct: 73.5, opening_duel_win_pct: 51, utility_dmg_per_game: 165, early_death_pct: 11, untraded_death_pct: 54, clutch_win_pct: 22 }),
  tier_5: Object.freeze({ adr: 85, kd_ratio: 1.14, headshot_pct: 49, kast_pct: 75.5, opening_duel_win_pct: 52.5, utility_dmg_per_game: 190, early_death_pct: 9.5, untraded_death_pct: 50, clutch_win_pct: 25 }),
  tier_6: Object.freeze({ adr: 89, kd_ratio: 1.20, headshot_pct: 52, kast_pct: 77.5, opening_duel_win_pct: 54, utility_dmg_per_game: 215, early_death_pct: 8, untraded_death_pct: 46, clutch_win_pct: 27 }),
  tier_7: Object.freeze({ adr: 94, kd_ratio: 1.26, headshot_pct: 55, kast_pct: 79.5, opening_duel_win_pct: 56, utility_dmg_per_game: 240, early_death_pct: 7, untraded_death_pct: 43, clutch_win_pct: 30 }),
});

export const CS2_RANK_ROLE_MODIFIERS = Object.freeze({
  entry: Object.freeze({ adr: 3, kd_ratio: -0.03, headshot_pct: 2, utility_dmg_per_game: -15, early_death_pct: 3.5 }),
  awper: Object.freeze({ adr: 1, kd_ratio: 0.10, headshot_pct: -14, utility_dmg_per_game: -25, early_death_pct: -2.0 }),
  support: Object.freeze({ adr: -4, kd_ratio: -0.05, headshot_pct: 0, utility_dmg_per_game: 45, early_death_pct: -1.5 }),
  lurker: Object.freeze({ adr: 2, kd_ratio: 0.05, headshot_pct: 1, utility_dmg_per_game: -10, early_death_pct: -2.5 }),
  igl: Object.freeze({ adr: -3, kd_ratio: -0.04, headshot_pct: 0, utility_dmg_per_game: 25, early_death_pct: -1.0 }),
  flex: Object.freeze({ adr: 0, kd_ratio: 0, headshot_pct: 0, utility_dmg_per_game: 0, early_death_pct: 0 }),
});

export const CS2_RANK_BENCHMARK_METRIC_DEFS = Object.freeze([
  Object.freeze({ key: 'adr', unit: 'num', polarity: 'higher_better', source: 'scoreboard', decimals: 1, tolerance: 2.5 }),
  Object.freeze({ key: 'kd_ratio', unit: 'ratio', polarity: 'higher_better', source: 'scoreboard', decimals: 2, tolerance: 0.04 }),
  Object.freeze({ key: 'headshot_pct', unit: 'pct', polarity: 'higher_better', source: 'scoreboard', decimals: 1, tolerance: 2.5 }),
  Object.freeze({ key: 'utility_dmg_per_game', unit: 'num', polarity: 'higher_better', source: 'scoreboard', decimals: 1, tolerance: 15 }),
  Object.freeze({ key: 'kast_pct', unit: 'pct', polarity: 'higher_better', source: 'demo', decimals: 1, tolerance: 2.0 }),
  Object.freeze({ key: 'opening_duel_win_pct', unit: 'pct', polarity: 'higher_better', source: 'demo', decimals: 1, tolerance: 3.0 }),
  Object.freeze({ key: 'early_death_pct', unit: 'pct', polarity: 'lower_better', source: 'demo', decimals: 1, tolerance: 1.5 }),
  Object.freeze({ key: 'untraded_death_pct', unit: 'pct', polarity: 'lower_better', source: 'demo', decimals: 1, tolerance: 3.0 }),
  Object.freeze({ key: 'clutch_win_pct', unit: 'pct', polarity: 'higher_better', source: 'demo', decimals: 1, tolerance: 3.0 }),
]);
