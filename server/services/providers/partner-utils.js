/* MatchMind CS2 — Shared Partner/Manual League Adapter Helpers
 * (/server/services/providers/partner-utils.js)
 *
 * Provides SSRF-safe HTTPS hostname allowlist checks and a contract-validated
 * factory for leagues that require an official partner API key or operate via
 * manual demo upload (zero fragile HTML scraping, zero fabricated stats).
 */
import dns from 'node:dns';
import net from 'node:net';
import { tServer } from '../../locales/registry.js';
import { isPrivateOrReservedIp } from '../demo-security.js';
import { assertValidProviderAdapter, normalizeProviderHostnameAllowlist } from './contract.js';

function makeSsrfError(message, code = 'SSRF_HOST_BLOCKED', status = 400) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/**
 * Checks whether a normalized hostname matches an adapter's official allowlist
 * (exact domain or strict subdomain match for *.domain entries).
 * Always rejects IP literals, localhost, .local, and .internal hosts.
 */
export function isHostnameInProviderAllowlist(hostname, allowedHosts = []) {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253 || net.isIP(host)) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  const normalizedList = normalizeProviderHostnameAllowlist(allowedHosts);
  for (const entry of normalizedList) {
    if (entry.startsWith('*.')) {
      const suffix = entry.slice(1); // ".domain.tld"
      if (host.endsWith(suffix) && host.length > suffix.length) {
        return true;
      }
    } else if (host === entry) {
      return true;
    }
  }
  return false;
}

/**
 * Validates a candidate remote demo URL strictly against an adapter's official
 * HTTPS allowlist and optional DNS resolution against private/reserved IPs.
 */
export async function validateProviderDemoUrlWithAllowlist(
  rawUrl,
  allowedHosts = [],
  { skipDnsLookup = false, locale = 'fa', providerLabel = 'provider' } = {}
) {
  const blockedMsg = () => tServer(locale, 'providerSsrfHostBlocked', { provider: providerLabel });
  const input = String(rawUrl || '').trim();
  if (!input || input.length > 2048) {
    throw makeSsrfError(blockedMsg(), 'SSRF_INVALID_URL', 400);
  }
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw makeSsrfError(blockedMsg(), 'SSRF_INVALID_URL', 400);
  }
  if (parsed.protocol !== 'https:') {
    throw makeSsrfError(blockedMsg(), 'SSRF_PROTOCOL_BLOCKED', 400);
  }
  if (parsed.username || parsed.password) {
    throw makeSsrfError(blockedMsg(), 'SSRF_CREDENTIALS_BLOCKED', 400);
  }
  if (parsed.port && parsed.port !== '443') {
    throw makeSsrfError(blockedMsg(), 'SSRF_PORT_BLOCKED', 400);
  }
  if (!isHostnameInProviderAllowlist(parsed.hostname, allowedHosts)) {
    throw makeSsrfError(blockedMsg(), 'SSRF_HOST_BLOCKED', 400);
  }
  if (!skipDnsLookup) {
    let records;
    try {
      records = await dns.promises.lookup(parsed.hostname, { all: true });
    } catch {
      throw makeSsrfError(blockedMsg(), 'SSRF_DNS_FAILED', 400);
    }
    if (!Array.isArray(records) || records.length === 0) {
      throw makeSsrfError(blockedMsg(), 'SSRF_DNS_EMPTY', 400);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec?.address)) {
        throw makeSsrfError(blockedMsg(), 'SSRF_PRIVATE_IP_BLOCKED', 400);
      }
    }
  }
  return {
    ok: true,
    url: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
  };
}

/**
 * Builds an honest, contract-validated ProviderAdapter for leagues that require
 * an official partner API key (`partner_required`) or manual upload (`manual_import`).
 * Performs zero HTML scraping and never fabricates match data.
 */
export function createPartnerPendingProviderAdapter({
  id,
  supportTier,
  label,
  allowedHosts = [],
  envKeyName = '',
  getApiKey = null,
  demoHintPatterns = [],
} = {}) {
  if (supportTier !== 'partner_required' && supportTier !== 'manual_import') {
    throw new TypeError(`Invalid supportTier "${supportTier}" for partner/manual adapter "${id}".`);
  }
  const safeHosts = normalizeProviderHostnameAllowlist(allowedHosts);
  const readKey = typeof getApiKey === 'function'
    ? () => String(getApiKey() || '').trim()
    : () => (envKeyName ? String(process.env[envKeyName] || '').trim() : '');

  const buildUnavailableMessage = (locale = 'fa') => {
    if (supportTier === 'partner_required') {
      return tServer(locale, 'providerPartnerKeyMissing', {
        provider: label,
        envKey: envKeyName || 'PARTNER_API_KEY',
      });
    }
    return tServer(locale, 'providerManualImportOnly', { provider: label });
  };

  const buildUnavailableStatusCode = () => {
    if (supportTier === 'manual_import') return 'MANUAL_IMPORT_ONLY';
    return readKey() ? 'PARTNER_INTEGRATION_PENDING' : 'PARTNER_API_KEY_MISSING';
  };

  const adapter = {
    id,
    supportTier,
    label,
    allowedHosts: [...safeHosts],

    isConfigured() {
      // Manual-import-only providers never activate automated sync polling.
      if (supportTier === 'manual_import') return false;
      return Boolean(readKey());
    },

    async resolveAccount() {
      // Honest no-op until official partner API client is enabled (zero scraping).
      return null;
    },

    async fetchNewMatches() {
      // Honest no-op until official partner API client is enabled (zero scraping).
      return [];
    },

    async resolveDemoDownload({ locale = 'fa' } = {}) {
      const statusCode = buildUnavailableStatusCode();
      return {
        expired: false,
        provider: id,
        supportTier,
        status: supportTier === 'manual_import' ? 'manual_import_only' : 'partner_required',
        code: statusCode,
        manualImportSupported: true,
        autoSyncReady: false,
        hostnameAllowlist: [...safeHosts],
        message: buildUnavailableMessage(locale),
      };
    },

    async fetchScoreboardFallback() {
      return null;
    },

    async validateDownloadUrl(rawUrl, opts = {}) {
      return validateProviderDemoUrlWithAllowlist(rawUrl, safeHosts, {
        ...opts,
        providerLabel: label,
      });
    },

    matchesDemoHint({ fileName = '', serverName = '', sourceUrl = '', competitionName = '', organizerName = '' } = {}) {
      if (sourceUrl) {
        try {
          const host = new URL(String(sourceUrl)).hostname;
          if (isHostnameInProviderAllowlist(host, safeHosts)) return true;
        } catch {
          // Ignore malformed URLs during passive hint detection.
        }
      }
      const haystack = [fileName, serverName, competitionName, organizerName]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .join(' ');
      if (!haystack) return false;
      return demoHintPatterns.some((re) => re.test(haystack));
    },

    getStatusInfo({ locale = 'fa' } = {}) {
      const hasPartnerKey = supportTier === 'partner_required' ? Boolean(readKey()) : false;
      return {
        id,
        label,
        supportTier,
        configured: false,
        hasPartnerKey,
        manualImportSupported: true,
        autoSyncSupported: false,
        upstreamProvider: null,
        allowedHosts: [...safeHosts],
        statusCode: buildUnavailableStatusCode(),
        message: buildUnavailableMessage(locale),
      };
    },
  };

  assertValidProviderAdapter(adapter);
  return Object.freeze(adapter);
}
