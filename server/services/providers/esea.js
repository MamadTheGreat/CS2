/* MatchMind CS2 — ESEA League Provider Adapter (/server/services/providers/esea.js)
 * Official ESEA League support via FACEIT infrastructure (supportTier: 'via_partner').
 * Filters FACEIT CS2 match history strictly by ESEA competition / organizer identity
 * and reuses the FACEIT adapter's SSRF-safe demo download and scoreboard fallback paths.
 */
import { createFaceitProviderAdapter, FACEIT_PROVIDER_ALLOWED_HOSTS } from './faceit.js';

const ESEA_LABEL_RE = /\bESEA\b/i;

export function getConfiguredEseaOrganizerIds() {
  const raw = String(process.env.FACEIT_ESEA_ORGANIZER_ID || '').trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Returns true if a normalized FACEIT match history item belongs to ESEA League.
 * Matches explicit organizer UUID override (FACEIT_ESEA_ORGANIZER_ID) or
 * canonical ESEA naming in competition_name / organizer_name.
 */
export function isEseaFaceitMatch(item) {
  if (!item || typeof item !== 'object') return false;
  const orgId = String(item.organizerId ?? item.organizer_id ?? '').trim().toLowerCase();
  const configuredOrgIds = getConfiguredEseaOrganizerIds();
  if (orgId && configuredOrgIds.has(orgId)) return true;

  const competitionName = String(item.competitionName ?? item.competition_name ?? '').trim();
  const organizerName = String(item.organizerName ?? item.organizer_name ?? '').trim();
  const competitionId = String(item.competitionId ?? item.competition_id ?? '').trim();

  if (ESEA_LABEL_RE.test(competitionName)) return true;
  if (ESEA_LABEL_RE.test(organizerName)) return true;
  if (ESEA_LABEL_RE.test(orgId)) return true;
  if (ESEA_LABEL_RE.test(competitionId)) return true;
  return false;
}

export function filterEseaFaceitMatches(matches = []) {
  if (!Array.isArray(matches)) return [];
  return matches.filter((m) => isEseaFaceitMatch(m));
}

export function createEseaProviderAdapter(deps = {}) {
  return createFaceitProviderAdapter({
    ...deps,
    id: 'esea',
    supportTier: 'via_partner',
    label: 'ESEA League (via FACEIT)',
    matchFilterFn: isEseaFaceitMatch,
  });
}

export const ESEA_PROVIDER_ALLOWED_HOSTS = FACEIT_PROVIDER_ALLOWED_HOSTS;
export const eseaProviderAdapter = createEseaProviderAdapter();
