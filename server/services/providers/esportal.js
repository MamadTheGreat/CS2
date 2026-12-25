/* MatchMind CS2 — Esportal Provider Adapter (/server/services/providers/esportal.js)
 * Honest manual_import tier with league demo tagging & SSRF allowlist ready for
 * official Esportal HTTPS domains (zero fragile HTML scraping).
 */
import { createPartnerPendingProviderAdapter } from './partner-utils.js';

export const ESPORTAL_PROVIDER_ALLOWED_HOSTS = Object.freeze([
  'esportal.com',
  '*.esportal.com',
]);

const ESPORTAL_DEMO_HINT_PATTERNS = Object.freeze([
  /\besportal\b/i,
  /(?:^|[_.\-\s])esportal(?:[_.\-\s]|$)/i,
]);

export function createEsportalProviderAdapter() {
  return createPartnerPendingProviderAdapter({
    id: 'esportal',
    supportTier: 'manual_import',
    label: 'Esportal',
    allowedHosts: ESPORTAL_PROVIDER_ALLOWED_HOSTS,
    envKeyName: '',
    demoHintPatterns: ESPORTAL_DEMO_HINT_PATTERNS,
  });
}

export const esportalProviderAdapter = createEsportalProviderAdapter();
