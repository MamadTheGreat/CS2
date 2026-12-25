/* MatchMind CS2 — Unified Provider Adapter Registry
 * (/server/services/providers/registry.js)
 *
 * Registers and validates all 6 CS2 match/demo provider adapters:
 *   - steam      (official_api)
 *   - faceit     (official_api)
 *   - esea       (via_partner on FACEIT infrastructure)
 *   - renown     (partner_required — zero scraping, manual upload tagging)
 *   - gamersclub (partner_required — zero scraping, manual upload tagging)
 *   - esportal   (manual_import — zero scraping, manual upload tagging)
 *
 * Never exposes API keys, Drive tokens, or secrets in returned status metadata.
 */
import { isAllowedDemoRemoteHost, validateDemoDownloadUrl } from '../demo-security.js';
import { validateFaceitDemoDownloadUrl } from '../faceit.js';
import { assertValidProviderAdapter, PROVIDER_IDS } from './contract.js';
import { steamProviderAdapter } from './steam.js';
import { faceitProviderAdapter } from './faceit.js';
import { eseaProviderAdapter } from './esea.js';
import { renownProviderAdapter } from './renown.js';
import { gamersClubProviderAdapter } from './gamersclub.js';
import { esportalProviderAdapter } from './esportal.js';
import {
  isHostnameInProviderAllowlist,
  validateProviderDemoUrlWithAllowlist,
} from './partner-utils.js';

const ALL_ADAPTERS = Object.freeze([
  steamProviderAdapter,
  faceitProviderAdapter,
  eseaProviderAdapter,
  renownProviderAdapter,
  gamersClubProviderAdapter,
  esportalProviderAdapter,
]);

const REGISTRY_ENTRIES = {};
for (const adapter of ALL_ADAPTERS) {
  assertValidProviderAdapter(adapter);
  REGISTRY_ENTRIES[adapter.id] = adapter;
}

export const PROVIDER_ADAPTER_REGISTRY = Object.freeze(REGISTRY_ENTRIES);

const PROVIDER_ID_SET = new Set(PROVIDER_IDS);

const EXTRA_DEMO_SOURCE_HINTS = Object.freeze([
  { id: 'esea', patterns: [/\besea\b/i, /(?:^|[_.\-\s])esea(?:[_.\-\s]|$)/i] },
  { id: 'faceit', patterns: [/\bfaceit\b/i, /(?:^|[_.\-\s])faceit(?:[_.\-\s]|$)/i] },
  { id: 'steam', patterns: [/\bvalve\b/i, /\bmatch730_/i, /\bpremier\b/i] },
]);

export function listProviderAdapters() {
  return [...ALL_ADAPTERS];
}

export function getProviderAdapter(providerId) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!id || !Object.prototype.hasOwnProperty.call(PROVIDER_ADAPTER_REGISTRY, id)) {
    return null;
  }
  return PROVIDER_ADAPTER_REGISTRY[id];
}

/**
 * Returns secret-free, UI-ready capability and configuration descriptors for all
 * registered providers (used by Settings / Auto-Sync UI and diagnostics).
 */
export function listProviderStatuses({ locale = 'fa' } = {}) {
  return ALL_ADAPTERS.map((adapter) => {
    if (typeof adapter.getStatusInfo === 'function') {
      return Object.freeze(adapter.getStatusInfo({ locale }));
    }
    const configured = Boolean(adapter.isConfigured());
    const autoSyncSupported = adapter.supportTier === 'official_api' || adapter.supportTier === 'via_partner';
    return Object.freeze({
      id: adapter.id,
      label: adapter.label || adapter.id,
      supportTier: adapter.supportTier,
      configured,
      hasPartnerKey: configured,
      manualImportSupported: true,
      autoSyncSupported,
      upstreamProvider: adapter.id === 'esea' ? 'faceit' : null,
      allowedHosts: Array.isArray(adapter.allowedHosts) ? [...adapter.allowedHosts] : [],
      statusCode: configured ? 'READY' : 'API_KEY_MISSING',
      message: '',
    });
  });
}

/**
 * Deterministically tags manually uploaded or imported CS2 demos with their
 * originating league/platform without scraping or fabricating stats.
 * Returns a valid provider ID or '' when unknown/generic.
 */
export function detectDemoSourceProvider({
  explicitProvider = '',
  fileName = '',
  serverName = '',
  sourceUrl = '',
  competitionName = '',
  organizerName = '',
} = {}) {
  const explicit = String(explicitProvider || '').trim().toLowerCase();
  if (explicit && PROVIDER_ID_SET.has(explicit)) {
    return explicit;
  }

  // Prefer league-specific checks (ESEA, Renown, Gamers Club, Esportal) before generic FACEIT/Steam.
  const orderedIds = ['renown', 'gamersclub', 'esportal'];
  for (const id of orderedIds) {
    const adapter = getProviderAdapter(id);
    if (
      adapter &&
      typeof adapter.matchesDemoHint === 'function' &&
      adapter.matchesDemoHint({ fileName, serverName, sourceUrl, competitionName, organizerName })
    ) {
      return id;
    }
  }

  const haystack = [fileName, serverName, competitionName, organizerName]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(' ');

  if (sourceUrl) {
    try {
      const host = new URL(String(sourceUrl)).hostname;
      if (isHostnameInProviderAllowlist(host, eseaProviderAdapter.allowedHosts) && /\besea\b/i.test(haystack)) {
        return 'esea';
      }
      if (isHostnameInProviderAllowlist(host, faceitProviderAdapter.allowedHosts)) {
        return 'faceit';
      }
      if (isAllowedDemoRemoteHost(host) || isHostnameInProviderAllowlist(host, steamProviderAdapter.allowedHosts)) {
        return 'steam';
      }
    } catch {
      // Ignore malformed sourceUrl during passive hint detection.
    }
  }

  for (const entry of EXTRA_DEMO_SOURCE_HINTS) {
    if (entry.patterns.some((re) => re.test(haystack))) {
      return entry.id;
    }
  }
  return '';
}

/**
 * Unified SSRF-safe URL validation delegating to the registered adapter's
 * official hostname allowlist.
 */
export async function validateProviderDemoUrl(providerId, rawUrl, opts = {}) {
  const adapter = getProviderAdapter(providerId);
  if (!adapter) {
    const err = new Error(`Unknown provider "${String(providerId || '')}".`);
    err.status = 400;
    err.code = 'UNKNOWN_PROVIDER';
    throw err;
  }
  if (adapter.id === 'steam') {
    return validateDemoDownloadUrl(rawUrl, opts);
  }
  if (adapter.id === 'faceit' || adapter.id === 'esea') {
    return validateFaceitDemoDownloadUrl(rawUrl, opts);
  }
  if (typeof adapter.validateDownloadUrl === 'function') {
    return adapter.validateDownloadUrl(rawUrl, opts);
  }
  return validateProviderDemoUrlWithAllowlist(rawUrl, adapter.allowedHosts || [], {
    ...opts,
    providerLabel: adapter.label || adapter.id,
  });
}
