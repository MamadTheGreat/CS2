/**
 * MatchMind CS2 — Centralized Policy-Driven Route Guard (/server/middleware/route-policy.js)
 * Implements v6.0 Phase 1 Action 1.1.1:
 *   - Enforces explicit, fail-closed access policy declaration at server boot time
 *   - Four strict access levels: `public_read`, `solo_owner`, `club_member`, `club_admin`
 *   - Hard red-line invariant: `club_member` and `club_admin` NEVER allow `public_user`
 *   - Zero-typo policy key allowlist, body-size pre-check, rate-limit profile binding,
 *     and async error forwarding to Express error handler
 */
import { resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from './security-headers.js';
import { requireAdmin, PLAYER_COOKIE_NAME, parseCookies, verifyOriginOrAjaxForCookie } from './auth.js';
import {
  checkAiRateLimit,
  checkAuthRateLimit,
  checkPublicRouteRateLimit,
  checkToolsRateLimit,
} from './rate-limit.js';

export const ROUTE_ACCESS_LEVELS = Object.freeze([
  'public_read',
  'solo_owner',
  'club_member',
  'club_admin',
]);
const ACCESS_LEVELS_SET = new Set(ROUTE_ACCESS_LEVELS);

export const ROUTE_HTTP_METHODS = Object.freeze([
  'get',
  'post',
  'put',
  'patch',
  'delete',
]);
const HTTP_METHODS_SET = new Set(ROUTE_HTTP_METHODS);

export const ROUTE_RATE_LIMIT_PROFILES = Object.freeze([
  'public',
  'auth',
  'user',
  'ai',
  'tools',
  'admin',
]);
const RATE_LIMIT_PROFILES_SET = new Set(ROUTE_RATE_LIMIT_PROFILES);

const ALLOWED_POLICY_KEYS = new Set([
  'access',
  'allowPublicUser',
  'rateLimitProfile',
  'rateLimitMax',
  'rateLimitWindowMs',
  'rateLimitBucket',
  'maxBodyBytes',
  'ownershipCheck',
  'pinExtractor',
  'requireOriginCheck',
  'description',
]);

const DEFAULT_RATE_LIMIT_BY_ACCESS = Object.freeze({
  public_read: 'public',
  solo_owner: 'user',
  club_member: 'user',
  club_admin: 'admin',
});

const DEFAULT_MAX_BY_PROFILE = Object.freeze({
  public: { maxCount: 90, windowMs: 60_000 },
  auth: { maxCount: 20, windowMs: 60_000 },
  user: { maxCount: 60, windowMs: 60_000 },
  ai: { maxCount: 24, windowMs: 60_000 },
  tools: { maxCount: 15, windowMs: 60_000 },
  admin: { maxCount: 30, windowMs: 60_000 },
});

const MAX_ALLOWED_BODY_BYTES = 150 * 1024 * 1024;
const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete']);

// Track registered policy metadata per Express app/router instance without mutating app internals
const appRouteRegistry = new WeakMap();
// Private marker placed on wrapped handlers so nested Express routers retain policy metadata
const ROUTE_POLICY_MARKER = Symbol('matchmind.routePolicy');

function getRegistryList(app) {
  if (!app || (typeof app !== 'object' && typeof app !== 'function')) return null;
  let list = appRouteRegistry.get(app);
  if (!list) {
    list = [];
    appRouteRegistry.set(app, list);
  }
  return list;
}

function defaultPinExtractor(req) {
  const fromBody = req?.body?.pin;
  if (fromBody !== undefined && fromBody !== null && String(fromBody).trim() !== '') {
    return String(fromBody);
  }
  const fromHeader = req?.headers?.['x-admin-pin'];
  if (fromHeader !== undefined && fromHeader !== null && String(fromHeader).trim() !== '') {
    return String(fromHeader);
  }
  return '';
}

/**
 * Validates and normalizes a route security policy at registration (boot) time.
 * Throws immediately if policy is missing, malformed, contains unknown keys,
 * or violates the club vs public_user isolation invariant.
 */
export function validateRoutePolicy(method, path, policy) {
  const normMethod = String(method || '').trim().toLowerCase();
  if (!HTTP_METHODS_SET.has(normMethod)) {
    throw new Error(`[route-policy] Invalid HTTP method "${method}" for path "${path}"`);
  }
  const normPath = String(path || '').trim();
  if (!normPath || !normPath.startsWith('/')) {
    throw new Error(`[route-policy] Invalid route path "${path}" (must start with "/")`);
  }
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    throw new Error(`[route-policy] Missing explicit security policy for ${normMethod.toUpperCase()} ${normPath}`);
  }

  for (const key of Object.keys(policy)) {
    if (!ALLOWED_POLICY_KEYS.has(key)) {
      throw new Error(`[route-policy] Unknown policy key "${key}" on ${normMethod.toUpperCase()} ${normPath}`);
    }
  }

  const access = String(policy.access || '').trim();
  if (!ACCESS_LEVELS_SET.has(access)) {
    throw new Error(
      `[route-policy] Invalid access level "${policy.access}" on ${normMethod.toUpperCase()} ${normPath}. Allowed: ${ROUTE_ACCESS_LEVELS.join(', ')}`
    );
  }

  const isClubScope = access === 'club_member' || access === 'club_admin';
  if (isClubScope && policy.allowPublicUser === true) {
    throw new Error(
      `[route-policy] Security violation: allowPublicUser=true is forbidden for ${access} route ${normMethod.toUpperCase()} ${normPath}`
    );
  }

  const allowPublicUser = isClubScope
    ? false
    : (policy.allowPublicUser !== undefined ? Boolean(policy.allowPublicUser) : true);

  const rateLimitProfile = policy.rateLimitProfile
    ? String(policy.rateLimitProfile).trim()
    : DEFAULT_RATE_LIMIT_BY_ACCESS[access];
  if (!RATE_LIMIT_PROFILES_SET.has(rateLimitProfile)) {
    throw new Error(
      `[route-policy] Invalid rateLimitProfile "${policy.rateLimitProfile}" on ${normMethod.toUpperCase()} ${normPath}`
    );
  }

  const defaults = DEFAULT_MAX_BY_PROFILE[rateLimitProfile];
  let rateLimitMax = defaults.maxCount;
  if (policy.rateLimitMax !== undefined) {
    const n = Number(policy.rateLimitMax);
    if (!Number.isFinite(n) || n < 1 || !Number.isInteger(n)) {
      throw new Error(`[route-policy] rateLimitMax must be a positive integer on ${normMethod.toUpperCase()} ${normPath}`);
    }
    rateLimitMax = n;
  }

  let rateLimitWindowMs = defaults.windowMs;
  if (policy.rateLimitWindowMs !== undefined) {
    const n = Number(policy.rateLimitWindowMs);
    if (!Number.isFinite(n) || n < 1000) {
      throw new Error(`[route-policy] rateLimitWindowMs must be >= 1000 on ${normMethod.toUpperCase()} ${normPath}`);
    }
    rateLimitWindowMs = Math.floor(n);
  }

  let maxBodyBytes = null;
  if (policy.maxBodyBytes !== undefined && policy.maxBodyBytes !== null) {
    const n = Number(policy.maxBodyBytes);
    if (!Number.isFinite(n) || n < 1 || n > MAX_ALLOWED_BODY_BYTES) {
      throw new Error(
        `[route-policy] maxBodyBytes must be between 1 and ${MAX_ALLOWED_BODY_BYTES} on ${normMethod.toUpperCase()} ${normPath}`
      );
    }
    maxBodyBytes = Math.floor(n);
  }

  if (policy.ownershipCheck !== undefined && typeof policy.ownershipCheck !== 'function') {
    throw new Error(`[route-policy] ownershipCheck must be a function on ${normMethod.toUpperCase()} ${normPath}`);
  }
  if (policy.pinExtractor !== undefined && typeof policy.pinExtractor !== 'function') {
    throw new Error(`[route-policy] pinExtractor must be a function on ${normMethod.toUpperCase()} ${normPath}`);
  }

  const defaultBucket = `${rateLimitProfile}:${normMethod}:${normPath}`;
  const rateLimitBucket = policy.rateLimitBucket
    ? String(policy.rateLimitBucket).trim().slice(0, 128)
    : defaultBucket;

  const requireOriginCheck = policy.requireOriginCheck !== undefined
    ? Boolean(policy.requireOriginCheck)
    : MUTATING_METHODS.has(normMethod);

  return Object.freeze({
    method: normMethod,
    path: normPath,
    access,
    allowPublicUser,
    rateLimitProfile,
    rateLimitMax,
    rateLimitWindowMs,
    rateLimitBucket,
    maxBodyBytes,
    ownershipCheck: policy.ownershipCheck || null,
    pinExtractor: policy.pinExtractor || defaultPinExtractor,
    requireOriginCheck,
    description: policy.description ? String(policy.description).trim().slice(0, 200) : '',
  });
}

function applyRateLimit(req, normalized, userKey = '') {
  const locale = resolveRequestLocale(req);
  if (normalized.rateLimitProfile === 'auth') {
    checkAuthRateLimit(req);
    return;
  }
  if (normalized.rateLimitProfile === 'ai') {
    checkAiRateLimit(req, locale);
    return;
  }
  if (normalized.rateLimitProfile === 'tools') {
    checkToolsRateLimit(req, userKey || '', normalized.rateLimitBucket, normalized.rateLimitMax, normalized.rateLimitWindowMs);
    return;
  }
  checkPublicRouteRateLimit(req, {
    bucket: normalized.rateLimitBucket,
    maxCount: normalized.rateLimitMax,
    windowMs: normalized.rateLimitWindowMs,
    userKey,
  });
}

function enforceDeclaredBodyLimit(req, maxBodyBytes) {
  if (!maxBodyBytes) return;
  const rawLen = req?.headers?.['content-length'];
  if (rawLen === undefined || rawLen === null || rawLen === '') return;
  const declared = Number(rawLen);
  if (Number.isFinite(declared) && declared > maxBodyBytes) {
    const err = createError('Request payload exceeds route limit.', 413);
    err.code = 'PAYLOAD_TOO_LARGE';
    throw err;
  }
}

function enforceOriginForCookieMutation(req, normalized) {
  if (!normalized.requireOriginCheck || !MUTATING_METHODS.has(normalized.method)) return;
  const authHeader = String(req?.headers?.authorization || '');
  const hasBearer = authHeader.startsWith('Bearer ') && authHeader.slice(7).trim().length > 0;
  if (hasBearer) return;
  const cookieToken = String(parseCookies(req)[PLAYER_COOKIE_NAME] || '').trim();
  if (cookieToken) {
    verifyOriginOrAjaxForCookie(req);
  }
}

/**
 * Registers a route on an Express app/router wrapped in an enforced security policy.
 * Always fails closed at boot if the policy is missing or invalid.
 */
export function definePolicyRoute(app, method, path, policy, handler, deps = {}) {
  if (!app || typeof app[String(method || '').toLowerCase()] !== 'function') {
    throw new Error(`[route-policy] Invalid Express app/router instance for ${String(method).toUpperCase()} ${path}`);
  }
  if (typeof handler !== 'function') {
    throw new Error(`[route-policy] Route handler must be a function for ${String(method).toUpperCase()} ${path}`);
  }

  const normalized = validateRoutePolicy(method, path, policy);
  const {
    requirePlayerAuth = null,
    requireAdminOrPlayer = null,
    requireAdminAuth = null,
  } = deps || {};

  if (normalized.access === 'solo_owner' && typeof requirePlayerAuth !== 'function') {
    throw new Error(`[route-policy] solo_owner route ${normalized.method.toUpperCase()} ${normalized.path} requires deps.requirePlayerAuth`);
  }
  if (normalized.access === 'club_member' && typeof requireAdminOrPlayer !== 'function') {
    throw new Error(`[route-policy] club_member route ${normalized.method.toUpperCase()} ${normalized.path} requires deps.requireAdminOrPlayer`);
  }

  const wrapped = async (req, res, next) => {
    try {
      const locale = resolveRequestLocale(req);
      enforceDeclaredBodyLimit(req, normalized.maxBodyBytes);
      enforceOriginForCookieMutation(req, normalized);
      applyRateLimit(req, normalized);

      let authContext = null;

      if (normalized.access === 'solo_owner') {
        authContext = await requirePlayerAuth(req);
      } else if (normalized.access === 'club_member') {
        const pin = normalized.pinExtractor(req);
        authContext = await requireAdminOrPlayer(req, pin, { allowPublicUser: false });
        if (!authContext || authContext.role === 'public_user' || authContext.isLobbyMember === false) {
          throw createError(tServer(locale, 'publicLobbyForbidden'), 403);
        }
      } else if (normalized.access === 'club_admin') {
        if (typeof requireAdminAuth === 'function') {
          authContext = await requireAdminAuth(req);
          if (!authContext || authContext.isAdmin !== true) {
            throw createError(tServer(locale, 'invalidAdminPin'), 403);
          }
        } else {
          const pin = normalized.pinExtractor(req);
          requireAdmin(pin, locale);
          authContext = {
            locale,
            role: 'admin',
            isAdmin: true,
            isLobbyMember: true,
            ownerKey: 'admin',
          };
        }
      }

      if (normalized.ownershipCheck) {
        const allowed = await normalized.ownershipCheck(req, authContext);
        if (allowed === false) {
          throw createError(tServer(locale, 'publicLobbyForbidden'), 403);
        }
      }

      req.routePolicy = normalized;
      if (authContext) req.authContext = authContext;

      await handler(req, res, next);
    } catch (err) {
      next(err);
    }
  };

  Object.defineProperty(wrapped, ROUTE_POLICY_MARKER, {
    value: normalized,
    enumerable: false,
    writable: false,
    configurable: false,
  });

  app[normalized.method](normalized.path, wrapped);

  const registry = getRegistryList(app);
  if (registry) {
    registry.push({
      method: normalized.method.toUpperCase(),
      path: normalized.path,
      access: normalized.access,
      allowPublicUser: normalized.allowPublicUser,
      rateLimitProfile: normalized.rateLimitProfile,
      rateLimitMax: normalized.rateLimitMax,
      rateLimitWindowMs: normalized.rateLimitWindowMs,
      maxBodyBytes: normalized.maxBodyBytes,
      hasOwnershipCheck: Boolean(normalized.ownershipCheck),
      requireOriginCheck: normalized.requireOriginCheck,
      description: normalized.description,
    });
  }

  return normalized;
}

/**
 * Convenience factory binding shared auth guards to a policy route helper.
 */
export function createPolicyRouter(app, defaultDeps = {}) {
  const register = (method, path, policy, handler, overrideDeps = {}) =>
    definePolicyRoute(app, method, path, policy, handler, { ...defaultDeps, ...overrideDeps });

  return Object.freeze({
    get: (path, policy, handler, deps) => register('get', path, policy, handler, deps),
    post: (path, policy, handler, deps) => register('post', path, policy, handler, deps),
    put: (path, policy, handler, deps) => register('put', path, policy, handler, deps),
    patch: (path, policy, handler, deps) => register('patch', path, policy, handler, deps),
    delete: (path, policy, handler, deps) => register('delete', path, policy, handler, deps),
    listPolicies: () => getPolicyRegisteredRoutes(app),
  });
}

/**
 * Returns immutable snapshots of all routes registered through `definePolicyRoute` on `app`.
 */
export function getPolicyRegisteredRoutes(app) {
  const registry = getRegistryList(app);
  if (!registry) return [];
  return registry.map((entry) => ({ ...entry }));
}

function serializePolicySnapshot(normalized) {
  if (!normalized || typeof normalized !== 'object') return null;
  return {
    access: normalized.access,
    allowPublicUser: normalized.allowPublicUser,
    rateLimitProfile: normalized.rateLimitProfile,
    rateLimitMax: normalized.rateLimitMax,
    rateLimitWindowMs: normalized.rateLimitWindowMs,
    maxBodyBytes: normalized.maxBodyBytes,
    hasOwnershipCheck: Boolean(normalized.ownershipCheck || normalized.hasOwnershipCheck),
    requireOriginCheck: normalized.requireOriginCheck,
    description: normalized.description || '',
  };
}

function extractExpressMountPrefix(layer) {
  if (!layer) return '';
  if (typeof layer.path === 'string' && layer.path.startsWith('/')) {
    return layer.path === '/' ? '' : layer.path.replace(/\/+$/, '');
  }
  const src = layer.regexp && typeof layer.regexp.source === 'string' ? layer.regexp.source : '';
  if (!src || src === '^\\/?(?=\\/|$)' || layer.regexp?.fast_slash) return '';
  const cleaned = src
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)\$?$/, '')
    .replace(/\(\?:\\\/\(\?=\$\)\)\?\$?$/, '')
    .replace(/\$$/, '')
    .replace(/\\\//g, '/')
    .replace(/\\\./g, '.');
  if (!cleaned.startsWith('/')) return '';
  // Skip dynamic regex capture segments that cannot be represented statically
  if (/[()[\]+*?]/.test(cleaned)) return '';
  return cleaned.replace(/\/+$/, '');
}

function joinRoutePaths(prefix, rawPath) {
  const p = String(rawPath || '').trim();
  if (!p) return prefix || '/';
  const pref = prefix ? prefix.replace(/\/+$/, '') : '';
  if (!pref || pref === '/') {
    return p.startsWith('/') ? p : `/${p}`;
  }
  if (p === '/') return pref;
  const suffix = p.startsWith('/') ? p : `/${p}`;
  return `${pref}${suffix}`.replace(/\/{2,}/g, '/');
}

function findPolicyMarkerOnRoute(route) {
  const stack = Array.isArray(route?.stack) ? route.stack : [];
  for (const subLayer of stack) {
    const marker = subLayer?.handle?.[ROUTE_POLICY_MARKER];
    if (marker) return serializePolicySnapshot(marker);
  }
  return null;
}

function collectExpressRoutes(stack, prefix, policyLookup, seen, out) {
  if (!Array.isArray(stack)) return;
  for (const layer of stack) {
    if (!layer) continue;
    if (layer.route) {
      const route = layer.route;
      const rawPaths = Array.isArray(route.path) ? route.path : [route.path];
      const methodMap = route.methods && typeof route.methods === 'object' ? route.methods : {};
      const methods = Object.keys(methodMap)
        .filter((m) => Boolean(methodMap[m]))
        .map((m) => m.toUpperCase())
        .filter((m) => m !== 'HEAD' && m !== 'OPTIONS');
      const finalMethods = methods.length ? methods : (methodMap._all ? ['ALL'] : []);
      const markerPolicy = findPolicyMarkerOnRoute(route);

      for (const rawPath of rawPaths) {
        if (typeof rawPath !== 'string') continue;
        const fullPath = joinRoutePaths(prefix, rawPath);
        for (const method of finalMethods) {
          const lookupKey = `${method} ${fullPath}`;
          const matchedPolicy = markerPolicy || policyLookup.get(lookupKey) || null;
          const existing = seen.get(lookupKey);
          if (existing) {
            if (!existing.policyProtected && matchedPolicy) {
              existing.policyProtected = true;
              existing.policy = matchedPolicy;
            }
            continue;
          }
          const entry = {
            method,
            path: fullPath,
            policyProtected: Boolean(matchedPolicy),
            policy: matchedPolicy,
          };
          seen.set(lookupKey, entry);
          out.push(entry);
        }
      }
      continue;
    }

    // Recurse into mounted Express Router instances
    const nestedStack = layer?.handle?.stack;
    if (Array.isArray(nestedStack) && (layer.name === 'router' || layer.name === 'bound dispatch' || !layer.route)) {
      const mountPrefix = joinRoutePaths(prefix, extractExpressMountPrefix(layer));
      collectExpressRoutes(nestedStack, mountPrefix === '/' ? '' : mountPrefix, policyLookup, seen, out);
    }
  }
}

/**
 * Pure read-only discovery of all Express routes registered on `app` (Express 4 & 5,
 * including nested routers and array route paths), cross-referenced against `route-policy`.
 * Falls back to the policy registry when given a minimal mock app without a router stack.
 */
export function listRegisteredRoutes(app) {
  const registeredPolicies = getPolicyRegisteredRoutes(app);
  const policyLookup = new Map();
  for (const entry of registeredPolicies) {
    policyLookup.set(`${entry.method} ${entry.path}`, serializePolicySnapshot(entry));
  }

  const rootStack = Array.isArray(app?._router?.stack)
    ? app._router.stack
    : (Array.isArray(app?.router?.stack)
      ? app.router.stack
      : (Array.isArray(app?.stack) ? app.stack : null));

  const seen = new Map();
  const out = [];

  if (rootStack) {
    collectExpressRoutes(rootStack, '', policyLookup, seen, out);
  }

  // Include any policy-registered routes that weren't surfaced (e.g., mock app in unit tests)
  for (const entry of registeredPolicies) {
    const key = `${entry.method} ${entry.path}`;
    if (!seen.has(key)) {
      const item = {
        method: entry.method,
        path: entry.path,
        policyProtected: true,
        policy: serializePolicySnapshot(entry),
      };
      seen.set(key, item);
      out.push(item);
    }
  }

  out.sort((a, b) => {
    const pathCmp = a.path.localeCompare(b.path);
    if (pathCmp !== 0) return pathCmp;
    return a.method.localeCompare(b.method);
  });

  return out;
}

function matchesRoutePattern(routeKey, routePath, exactSet, prefixes) {
  if (exactSet.has(routeKey) || exactSet.has(routePath)) return true;
  for (const pref of prefixes) {
    if (pref && routePath.startsWith(pref)) return true;
  }
  return false;
}

/**
 * Audits policy coverage over all routes returned by `listRegisteredRoutes(app)`.
 * Flags unprotected routes (unless explicitly exempted) and any club route invariant violation.
 */
export function auditRoutePolicyCoverage(app, options = {}) {
  const {
    allowUnprotectedExact = [],
    allowUnprotectedPrefixes = [],
    apiOnly = false,
  } = options && typeof options === 'object' ? options : {};

  const exactSet = new Set(
    (Array.isArray(allowUnprotectedExact) ? allowUnprotectedExact : []).map((v) => String(v || '').trim()).filter(Boolean)
  );
  const prefixes = (Array.isArray(allowUnprotectedPrefixes) ? allowUnprotectedPrefixes : [])
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  const allRoutes = listRegisteredRoutes(app);
  const scopedRoutes = apiOnly
    ? allRoutes.filter((r) => r.path === '/api' || r.path.startsWith('/api/'))
    : allRoutes;

  const protectedRoutes = [];
  const unprotectedRoutes = [];
  const exemptRoutes = [];
  const clubViolations = [];

  for (const route of scopedRoutes) {
    const key = `${route.method} ${route.path}`;
    if (route.policyProtected) {
      protectedRoutes.push(route);
      const access = route.policy?.access;
      if ((access === 'club_member' || access === 'club_admin') && route.policy?.allowPublicUser !== false) {
        clubViolations.push(route);
      }
      continue;
    }
    if (matchesRoutePattern(key, route.path, exactSet, prefixes)) {
      exemptRoutes.push(route);
    } else {
      unprotectedRoutes.push(route);
    }
  }

  const enforceableTotal = protectedRoutes.length + unprotectedRoutes.length;
  const coveragePct = enforceableTotal === 0
    ? 100
    : Math.round((protectedRoutes.length / enforceableTotal) * 1000) / 10;

  return {
    ok: unprotectedRoutes.length === 0 && clubViolations.length === 0,
    total: scopedRoutes.length,
    protectedCount: protectedRoutes.length,
    unprotectedCount: unprotectedRoutes.length,
    exemptCount: exemptRoutes.length,
    coveragePct,
    protectedRoutes,
    unprotectedRoutes,
    exemptRoutes,
    clubViolations,
    routes: scopedRoutes,
  };
}

