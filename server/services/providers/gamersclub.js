/* MatchMind CS2 — Gamers Club Provider Adapter (/server/services/providers/gamersclub.js)
 * Honest partner_required status with manual demo upload tagging & SSRF allowlist
 * ready for official Gamers Club HTTPS domains (zero fragile HTML scraping).
 */
import { createPartnerPendingProviderAdapter } from './partner-utils.js';

export const GAMERSCLUB_PROVIDER_ALLOWED_HOSTS = Object.freeze([
  'gamersclub.com.br',
  '*.gamersclub.com.br',
]);

export const GAMERSCLUB_ENV_KEY_NAME = 'GAMERSCLUB_API_KEY';

const GAMERSCLUB_DEMO_HINT_PATTERNS = Object.freeze([
  /\bgamers[\s_.-]?club\b/i,
  /(?:^|[_.\-\s])gc[_-]\d{4,}/i,
]);

export function createGamersClubProviderAdapter({ getApiKey } = {}) {
  return createPartnerPendingProviderAdapter({
    id: 'gamersclub',
    supportTier: 'partner_required',
    label: 'Gamers Club',
    allowedHosts: GAMERSCLUB_PROVIDER_ALLOWED_HOSTS,
    envKeyName: GAMERSCLUB_ENV_KEY_NAME,
    getApiKey,
    demoHintPatterns: GAMERSCLUB_DEMO_HINT_PATTERNS,
  });
}

export const gamersClubProviderAdapter = createGamersClubProviderAdapter();
