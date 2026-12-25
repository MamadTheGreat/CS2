/* MatchMind CS2 — Renown Provider Adapter (/server/services/providers/renown.js)
 * Honest partner_required status with manual demo upload tagging & SSRF allowlist
 * ready for official Renown HTTPS domains (zero fragile HTML scraping).
 */
import { createPartnerPendingProviderAdapter } from './partner-utils.js';

export const RENOWN_PROVIDER_ALLOWED_HOSTS = Object.freeze([
  'renown.gg',
  '*.renown.gg',
]);

export const RENOWN_ENV_KEY_NAME = 'RENOWN_API_KEY';

const RENOWN_DEMO_HINT_PATTERNS = Object.freeze([
  /\brenown\b/i,
  /(?:^|[_.\-\s])renown(?:[_.\-\s]|$)/i,
]);

export function createRenownProviderAdapter({ getApiKey } = {}) {
  return createPartnerPendingProviderAdapter({
    id: 'renown',
    supportTier: 'partner_required',
    label: 'Renown',
    allowedHosts: RENOWN_PROVIDER_ALLOWED_HOSTS,
    envKeyName: RENOWN_ENV_KEY_NAME,
    getApiKey,
    demoHintPatterns: RENOWN_DEMO_HINT_PATTERNS,
  });
}

export const renownProviderAdapter = createRenownProviderAdapter();
