/* MatchMind CS2 — Strat Board Schema v2 Contract & Semantic Validator
 * Zero-dependency pure module (v6.0 Phase 5 · Action 5.1.1).
 *
 * Defines the canonical constants, version detector, and strict semantic invariants
 * aligned with /demo-extractor/data/strat_board/strat.schema.v2.json, supporting:
 *   - schema_version: "2.0.0" (scope: "solo" | "club", source_context, 5 layers)
 *   - Full backward compatibility with v1 documents:
 *       1. strat-board.js (`schemaVersion: 1`)
 *       2. CS2 Data/strats.json (`version: 1`, `source: "personal"`)
 *       3. /api/lobby/strats (`version: 1`, `source: "club"`)
 */

export const STRAT_SCHEMA_V2_VERSION = '2.0.0';
export const STRAT_SCHEMA_V1_VERSION = 1;

export const STRAT_SCOPES = Object.freeze(['solo', 'club']);
export const STRAT_SIDES = Object.freeze(['T', 'CT']);
export const STRAT_LEVELS = Object.freeze(['upper', 'lower']);
export const STRAT_COMPARE_MODES_V2 = Object.freeze(['overlay', 'before', 'after']);
export const STRAT_LAYER_KEYS = Object.freeze([
  'actual',
  'suggested',
  'utility',
  'sightlines',
  'timing',
]);
export const STRAT_TIMING_PHASES = Object.freeze(['phase_1', 'phase_2', 'phase_3']);
export const STRAT_PHASE_DEFAULT_OFFSETS_SEC = Object.freeze({
  phase_1: 0,
  phase_2: 3,
  phase_3: 6,
});
export const STRAT_CLUB_ROLES = Object.freeze(['entry', 'support', 'awp', 'igl', 'lurk']);
export const STRAT_SUPPORTED_MAP_SLUGS = Object.freeze([
  'mirage',
  'inferno',
  'dust2',
  'nuke',
  'ancient',
  'anubis',
  'overpass',
  'train',
  'vertigo',
]);
export const STRAT_MULTI_LEVEL_MAP_SLUGS = Object.freeze(['nuke', 'vertigo', 'train']);
export const STRAT_MISTAKE_CODES = Object.freeze([
  'CAUGHT_WITH_UTILITY',
  'FATAL_TEAM_FLASH',
  'UNTRADED_EARLY_DEATH',
  'WASTED_UTILITY_CLUSTER',
  'TEAM_DAMAGE_EXCESS',
  'EXPOSED_BOMB_PLANT',
  'LATE_RETAKE_NO_TIME',
  'REPEATED_ZONE_DEATH',
]);
export const STRAT_SOURCE_PAGES = Object.freeze([
  'replay_2d',
  'coach',
  'matches',
  'dashboard',
  'radar_overview',
]);
export const STRAT_LIMITS = Object.freeze({
  canvasMin: 0,
  canvasMax: 1024,
  maxBytes: 150 * 1024,
  maxTotalElements: 320,
  maxActualItems: 120,
  maxSuggestedItems: 200,
  maxUtilityVectors: 64,
  maxSightlines: 48,
  maxTimingMarkers: 64,
  maxArrowPoints: 180,
  maxTags: 10,
  maxTitleLen: 100,
  maxNotesLen: 600,
  maxTextLen: 48,
  maxLabelLen: 40,
});

const MULTI_LEVEL_SET = new Set(STRAT_MULTI_LEVEL_MAP_SLUGS);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_STRAT_LAYER_VISIBILITY = Object.freeze({
  actual: true,
  suggested: true,
  utility: true,
  sightlines: true,
  timing: true,
});

export function detectStratSchemaVersion(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'unknown';
  if (doc.schema_version === STRAT_SCHEMA_V2_VERSION) return 'v2';
  if (doc.schemaVersion === 1) return 'v1_board';
  if (doc.version === 1 && doc.source === 'personal') return 'v1_personal';
  if (doc.version === 1 && doc.source === 'club') return 'v1_club';
  return 'unknown';
}

export function findForbiddenPrototypeKeys(value, loc = '$', seen = new Set()) {
  if (!value || typeof value !== 'object') return [];
  if (seen.has(value)) return [];
  seen.add(value);
  const found = [];
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      found.push(...findForbiddenPrototypeKeys(value[i], `${loc}[${i}]`, seen));
    }
    return found;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      found.push(`${loc}.${key}`);
      continue;
    }
    found.push(...findForbiddenPrototypeKeys(value[key], `${loc}.${key}`, seen));
  }
  return found;
}

export function isMultiLevelStratSlug(slug) {
  return MULTI_LEVEL_SET.has(String(slug || '').trim().toLowerCase());
}

export function createEmptyStratLayersV2() {
  return {
    actual: [],
    suggested: [],
    utility: [],
    sightlines: [],
    timing: [],
  };
}

export function validateStratSemanticInvariants(doc) {
  const errs = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return ['strat document must be a plain object'];
  }

  const protoHits = findForbiddenPrototypeKeys(doc);
  if (protoHits.length > 0) {
    errs.push(`forbidden prototype key(s): ${protoHits.join(', ')}`);
  }

  const kind = detectStratSchemaVersion(doc);
  if (kind === 'unknown') {
    errs.push('unrecognized strat schema version (expected v2 "2.0.0" or supported v1 format)');
    return errs;
  }

  if (doc.slug && doc.map && doc.map !== `de_${doc.slug}`) {
    errs.push(`map "${doc.map}" must match "de_${doc.slug}"`);
  }

  const multi = isMultiLevelStratSlug(doc.slug);
  if (!multi && doc.level === 'lower') {
    errs.push(`single-level map "${doc.slug}" cannot use document level "lower"`);
  }

  let byteSize = 0;
  try {
    byteSize = Buffer.byteLength(JSON.stringify(doc), 'utf8');
  } catch {
    errs.push('strat document is not JSON-serializable');
    return errs;
  }
  if (byteSize > STRAT_LIMITS.maxBytes) {
    errs.push(`strat document size ${byteSize} bytes exceeds limit ${STRAT_LIMITS.maxBytes}`);
  }

  const validateItemList = (items, section, seenIds, checkGlobal) => {
    const localIds = new Set();
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!it || typeof it !== 'object') continue;
      if (it.id) {
        if (localIds.has(it.id)) {
          errs.push(`duplicate element id "${it.id}" in ${section}`);
        }
        localIds.add(it.id);
        if (checkGlobal) {
          if (seenIds.has(it.id)) {
            errs.push(`duplicate element id "${it.id}" across v2 layers (seen again in ${section})`);
          }
          seenIds.add(it.id);
        }
      }
      if (!multi && it.level === 'lower') {
        errs.push(`single-level map "${doc.slug}" element "${it.id || i}" in ${section} cannot use level "lower"`);
      }
      if (it.kind === 'token' && typeof it.label === 'string') {
        const expectedSide = it.label.startsWith('CT') ? 'CT' : 'T';
        if (it.side !== expectedSide) {
          errs.push(`token "${it.label}" in ${section} must have side "${expectedSide}", got "${it.side}"`);
        }
      }
    }
  };

  if (kind === 'v2') {
    if (doc.scope === 'solo' && doc.author !== undefined) {
      errs.push('scope "solo" must not include club "author" metadata');
    }

    const layers = doc.layers && typeof doc.layers === 'object' ? doc.layers : {};
    const allIds = new Set();
    let totalCount = 0;
    for (const layerKey of STRAT_LAYER_KEYS) {
      const arr = Array.isArray(layers[layerKey]) ? layers[layerKey] : [];
      totalCount += arr.length;
      validateItemList(arr, `layers.${layerKey}`, allIds, true);
    }
    if (totalCount > STRAT_LIMITS.maxTotalElements) {
      errs.push(`total v2 element count ${totalCount} exceeds max ${STRAT_LIMITS.maxTotalElements}`);
    }

    const timingItems = Array.isArray(layers.timing) ? layers.timing : [];
    for (const tm of timingItems) {
      if (tm?.target_item_id && !allIds.has(tm.target_item_id)) {
        errs.push(`timing_marker "${tm.id}" references missing target_item_id "${tm.target_item_id}"`);
      }
    }
    return errs;
  }

  // Backward-compatible v1 semantic checks
  const items = Array.isArray(doc.items) ? doc.items : [];
  validateItemList(items, 'items', new Set(), false);
  if (kind === 'v1_board' && Array.isArray(doc.beforeItems)) {
    validateItemList(doc.beforeItems, 'beforeItems', new Set(), false);
  }
  return errs;
}
