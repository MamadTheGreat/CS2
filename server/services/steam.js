/* CS2 Coach SSRF-Safe Steam Profile Resolver (/server/services/steam.js)
 * Only parses SteamID64, steamcommunity.com/profiles/:id, or strict alphanumeric vanity slugs
 * resolved exclusively over HTTPS to https://steamcommunity.com/id/<slug>/?xml=1 with redirect: 'error'.
 */

import { getSteamWebApiKey } from '../config/env.js';

const ALLOWED_STEAM_HOSTS = new Set(['steamcommunity.com', 'www.steamcommunity.com', 'api.steampowered.com']);
const STEAM_ID64_RE = /^7656119[0-9]{10}$/;
const PROFILE_CACHE_TTL_MS = 5 * 60_000;
const PROFILE_CACHE_MAX = 200;
const STEAM_PROFILE_CACHE = new Map();

export const STEAM_BANS_CACHE_TTL_MS = 12 * 60 * 60_000; // 12 hours
export const STEAM_BANS_CACHE_MAX = 5000;
export const STEAM_BANS_BATCH_MAX = 100;
const STEAM_BANS_CACHE = new Map();
let steamBansCacheHits = 0;
let steamBansCacheMisses = 0;

export function isAllowedSteamHostname(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  return ALLOWED_STEAM_HOSTS.has(host);
}

async function fetchSteamSafe(rawUrl, opts = {}, fetchFn = globalThis.fetch) {
  const target = new URL(String(rawUrl));
  if (target.protocol !== 'https:' || !isAllowedSteamHostname(target.hostname)) {
    throw new Error('Disallowed Steam URL');
  }
  const res = await fetchFn(target.toString(), { ...opts, redirect: 'manual' });
  const status = Number(res?.status || 0);
  if (status >= 300 && status < 400) {
    const loc = res.headers?.get?.('location') || '';
    if (!loc) return res;
    const hop = new URL(loc, target);
    if (
      hop.protocol !== 'https:' ||
      !isAllowedSteamHostname(hop.hostname) ||
      !/^\/(?:id|profiles)\/[A-Za-z0-9_.-]+\/?$/i.test(hop.pathname)
    ) {
      return res;
    }
    return fetchFn(hop.toString(), { ...opts, redirect: 'manual' });
  }
  return res;
}

async function readBoundedText(upstream, cap = 64 * 1024) {
  if (!upstream?.ok) return '';
  const reader = upstream.body?.getReader?.();
  if (!reader) return String(await upstream.text()).slice(0, cap);
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function stripTagsAndClean(raw, maxLen = 160) {
  const unCdata = String(raw || '')
    .replace(/^<!\[CDATA\[/, '')
    .replace(/\]\]>$/, '');
  const decoded = decodeXmlEntities(unCdata);
  return decoded
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function extractXmlTag(xml, tagName, maxLen = 160) {
  const re = new RegExp(`<${tagName}>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = String(xml || '').match(re);
  return m ? stripTagsAndClean(m[1], maxLen) : '';
}

function extractXmlNumber(xml, tagName) {
  const raw = extractXmlTag(xml, tagName, 32).replace(/,/g, '');
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function safeHttpsUrl(rawUrl) {
  const txt = stripTagsAndClean(rawUrl, 512);
  if (!txt) return '';
  try {
    const parsed = new URL(txt);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function parseSteamProfileXml(xml, steamId64) {
  const text = String(xml || '');
  if (!text || /<error>/i.test(text)) return null;
  const parsedId = extractXmlTag(text, 'steamID64', 24);
  if (parsedId && !STEAM_ID64_RE.test(parsedId)) return null;

  const personaName = extractXmlTag(text, 'steamID', 64);
  const avatarUrl =
    safeHttpsUrl(extractXmlTag(text, 'avatarFull', 512)) ||
    safeHttpsUrl(extractXmlTag(text, 'avatarMedium', 512)) ||
    safeHttpsUrl(extractXmlTag(text, 'avatarIcon', 512));
  const onlineState = extractXmlTag(text, 'onlineState', 24).toLowerCase() || 'offline';
  const stateMessage = extractXmlTag(text, 'stateMessage', 80);
  const privacyState = extractXmlTag(text, 'privacyState', 24).toLowerCase() || 'private';
  const vacBanned = extractXmlTag(text, 'vacBanned', 8) === '1';
  const tradeBanState = extractXmlTag(text, 'tradeBanState', 40) || 'None';
  const memberSince = extractXmlTag(text, 'memberSince', 48);
  const location = extractXmlTag(text, 'location', 80);
  const hoursPlayed2Wk = extractXmlNumber(text, 'hoursPlayed2Wk');

  let cs2HoursTotal = null;
  let cs2Hours2Wk = null;
  const games = text.match(/<mostPlayedGame>[\s\S]*?<\/mostPlayedGame>/gi) || [];
  for (const g of games) {
    const gName = extractXmlTag(g, 'gameName', 100);
    const gLink = extractXmlTag(g, 'gameLink', 200);
    if (/\/app\/730\b/i.test(gLink) || /counter-strike/i.test(gName)) {
      cs2HoursTotal = extractXmlNumber(g, 'hoursOnRecord');
      cs2Hours2Wk = extractXmlNumber(g, 'hoursPlayed');
      break;
    }
  }

  return {
    steamId64: parsedId || steamId64,
    personaName,
    avatarUrl,
    profileUrl: `https://steamcommunity.com/profiles/${parsedId || steamId64}`,
    onlineState,
    stateMessage,
    privacyState,
    isPublic: privacyState === 'public',
    vacBanned,
    tradeBanState,
    memberSince,
    location,
    steamLevel: null,
    hoursPlayed2Wk,
    cs2HoursTotal,
    cs2Hours2Wk,
    source: 'xml',
  };
}

export function parseSteamLevelFromHtml(html) {
  const m = String(html || '').match(/class=["']friendPlayerLevelNum["'][^>]*>\s*(\d{1,5})\s*</i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 0 && n <= 10000 ? n : null;
}

export function parseSteamProfileHtml(html, steamId64) {
  const text = String(html || '');
  if (!text) return null;
  if (/class=["']error_ctn["']/i.test(text) && /specified profile could not be found/i.test(text)) {
    return null;
  }

  let embeddedId = '';
  const rgMatch = text.match(/g_rgProfileData\s*=\s*(\{[\s\S]*?\});/);
  let rgName = '';
  if (rgMatch) {
    const idInRg = rgMatch[1].match(/"steamid"\s*:\s*"(7656119[0-9]{10})"/i);
    if (idInRg) embeddedId = idInRg[1];
    const nameInRg = rgMatch[1].match(/"personaname"\s*:\s*"((?:\\.|[^"\\])*)"/i);
    if (nameInRg) {
      try {
        rgName = stripTagsAndClean(JSON.parse(`"${nameInRg[1]}"`), 64);
      } catch {
        rgName = '';
      }
    }
  }

  const resolvedId = embeddedId && STEAM_ID64_RE.test(embeddedId) ? embeddedId : steamId64;
  if (!resolvedId || !STEAM_ID64_RE.test(resolvedId)) return null;

  const nameMatch = text.match(/<span\s+class=["']actual_persona_name["'][^>]*>([\s\S]*?)<\/span>/i);
  const titleMatch = text.match(/<title>\s*Steam Community\s*::\s*([\s\S]*?)<\/title>/i);
  const personaName = stripTagsAndClean(nameMatch?.[1] || rgName || titleMatch?.[1] || '', 64);
  if (!personaName && !rgMatch && !/class=["']profile_header/i.test(text)) {
    return null;
  }

  let avatarUrl = '';
  const avatarBoxMatch = text.match(/class=["']playerAvatarAutoSizeInner["'][\s\S]{0,1600}/i);
  if (avatarBoxMatch) {
    const imgMatches = [...avatarBoxMatch[0].matchAll(/<img[^>]+src=["'](https:\/\/avatars\.[^"']+)["']/gi)];
    const fullImg = imgMatches.find((m) => /_full\./i.test(m[1]));
    const picked = (fullImg || imgMatches[0])?.[1] || '';
    avatarUrl = safeHttpsUrl(picked);
  }
  if (!avatarUrl) {
    const ogImg = text.match(/<meta\s+property=["']og:image["']\s+content=["'](https:\/\/[^"']+)["']/i);
    if (ogImg && /avatars\./i.test(ogImg[1])) avatarUrl = safeHttpsUrl(ogImg[1]);
  }

  const isPrivate = /class=["']profile_private_info["']/i.test(text);
  const inGameHeader = text.match(/class=["']profile_in_game_header["'][^>]*>([\s\S]*?)<\/div>/i);
  const inGameName = text.match(/class=["']profile_in_game_name["'][^>]*>([\s\S]*?)<\/div>/i);
  const stateHeader = stripTagsAndClean(inGameHeader?.[1] || '', 64);
  const gameName = stripTagsAndClean(inGameName?.[1] || '', 80);

  let onlineState = 'offline';
  if (/in-game/i.test(stateHeader)) onlineState = 'in-game';
  else if (/online/i.test(stateHeader)) onlineState = 'online';
  const stateMessage = gameName || stateHeader || (onlineState === 'online' ? 'Online' : 'Offline');

  let location = '';
  const locMatch = text.match(/<img[^>]*class=["']profile_flag["'][^>]*>([\s\S]*?)<\/div>/i);
  if (locMatch) {
    location = stripTagsAndClean(locMatch[1], 80);
  }

  const steamLevel = isPrivate ? null : parseSteamLevelFromHtml(text);
  const banBlockMatch = text.match(/class=["']profile_ban_status["'][\s\S]{0,600}/i);
  const vacBanned = Boolean(banBlockMatch && /VAC ban/i.test(banBlockMatch[0]));

  let cs2HoursTotal = null;
  let cs2Hours2Wk = null;
  if (!isPrivate) {
    const recentBlocks = text.split(/class=["']recent_game_content["']/i).slice(1);
    for (const rawBlock of recentBlocks) {
      const chunk = rawBlock.slice(0, 2000);
      if (!/\/app\/730\b/i.test(chunk) && !/counter-strike/i.test(chunk)) continue;
      const detailsMatch = chunk.match(/class=["']game_info_details["'][^>]*>([\s\S]*?)<\/div>/i);
      const details = stripTagsAndClean(detailsMatch?.[1] || '', 160);
      const totalM = details.match(/([\d,.]+)\s*hrs?\s+on\s+record/i);
      if (totalM) {
        const val = Number(totalM[1].replace(/,/g, ''));
        if (Number.isFinite(val) && val >= 0) cs2HoursTotal = val;
      }
      const wkM = details.match(/([\d,.]+)\s*hrs?\s+(?:past|last)\s+2\s+weeks/i);
      if (wkM) {
        const val = Number(wkM[1].replace(/,/g, ''));
        if (Number.isFinite(val) && val >= 0) cs2Hours2Wk = val;
      }
      break;
    }
  }

  return {
    steamId64: resolvedId,
    personaName,
    avatarUrl,
    profileUrl: `https://steamcommunity.com/profiles/${resolvedId}`,
    onlineState,
    stateMessage,
    privacyState: isPrivate ? 'private' : 'public',
    isPublic: !isPrivate,
    vacBanned,
    tradeBanState: 'None',
    memberSince: '',
    location,
    steamLevel,
    hoursPlayed2Wk: cs2Hours2Wk,
    cs2HoursTotal,
    cs2Hours2Wk,
    source: 'html',
  };
}

export function parseSteamProfileInput(rawInput) {
  const txt = String(rawInput || '').trim();
  if (!txt || txt.length > 260) return { kind: 'invalid' };
  if (STEAM_ID64_RE.test(txt)) {
    return { kind: 'steamId64', steamId64: txt };
  }
  const profileMatch = txt.match(
    /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/(7656119[0-9]{10})(?:\/.*|\?.*)?$/i
  );
  if (profileMatch) {
    return { kind: 'steamId64', steamId64: profileMatch[1] };
  }
  const vanityMatch = txt.match(
    /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/id\/([a-zA-Z0-9_-]{2,64})(?:\/.*|\?.*)?$/i
  );
  if (vanityMatch) {
    return { kind: 'vanity', vanity: vanityMatch[1] };
  }
  return { kind: 'invalid' };
}

export async function resolveSteamIdFromInput(rawInput, { locale = 'en', fetchFn = globalThis.fetch } = {}) {
  const isFa = String(locale || '').toLowerCase().startsWith('fa');
  const parsed = parseSteamProfileInput(rawInput);

  if (parsed.kind === 'invalid') {
    return {
      status: 400,
      body: {
        ok: false,
        error: isFa
          ? 'فرمت معتبر نیست. عدد ۱۷ رقمی (7656119...) یا لینک steamcommunity.com وارد کنید.'
          : 'Invalid format. Enter a 17-digit SteamID64 (7656119...) or a steamcommunity.com URL.',
      },
    };
  }

  if (parsed.kind === 'steamId64') {
    return {
      status: 200,
      body: { ok: true, steamId64: parsed.steamId64, source: 'direct' },
    };
  }

  const safeSlug = encodeURIComponent(parsed.vanity);
  const lookupUrl = new URL(`https://steamcommunity.com/id/${safeSlug}/?xml=1`);
  if (lookupUrl.protocol !== 'https:' || !isAllowedSteamHostname(lookupUrl.hostname)) {
    return {
      status: 400,
      body: {
        ok: false,
        error: isFa ? 'دامنهٔ استیم نامعتبر است.' : 'Invalid Steam hostname.',
      },
    };
  }

  let xml = '';
  let xmlStatus = 0;
  try {
    const upstream = await fetchFn(lookupUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      headers: {
        Accept: 'application/xml, text/xml;q=0.9',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': 'Mozilla/5.0 (compatible; MatchMindCS2/2.0)',
      },
      signal: AbortSignal.timeout(4500),
    });
    xmlStatus = Number(upstream?.status || 0);
    if (upstream?.ok) {
      xml = await readBoundedText(upstream, 64 * 1024);
    }
  } catch {
    xml = '';
  }

  let idMatch = xml.match(/<steamID64>\s*(7656119[0-9]{10})\s*<\/steamID64>/i);
  if (!idMatch) {
    const htmlUrl = new URL(`https://steamcommunity.com/id/${safeSlug}/`);
    try {
      const htmlRes = await fetchFn(htmlUrl.toString(), {
        method: 'GET',
        redirect: 'error',
        headers: {
          Accept: 'text/html,application/xhtml+xml;q=0.9',
          'Accept-Language': 'en-US,en;q=0.9',
          'User-Agent': 'Mozilla/5.0 (compatible; MatchMindCS2/2.0)',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (htmlRes?.ok) {
        const htmlText = await readBoundedText(htmlRes, 320 * 1024);
        idMatch =
          htmlText.match(/"steamid"\s*:\s*"(7656119[0-9]{10})"/i) ||
          htmlText.match(/steamcommunity\.com\/profiles\/(7656119[0-9]{10})/i);
      }
    } catch {
      // Fall through to helpful error
    }
  }

  if (idMatch) {
    return {
      status: 200,
      body: { ok: true, steamId64: idMatch[1], source: 'vanity' },
    };
  }

  return {
    status: xmlStatus === 429 ? 503 : 404,
    body: {
      ok: false,
      code: xmlStatus === 429 ? 'rate_limited' : 'vanity_not_resolved',
      error: isFa
        ? 'تبدیل خودکار لینک سفارشی استیم انجام نشد. لطفاً عدد ۱۷ رقمی SteamID64 را مستقیم وارد کنید.'
        : 'Could not auto-resolve that custom Steam link. Please paste the 17-digit SteamID64 directly.',
    },
  };
}

function getCachedProfile(steamId64) {
  const hit = STEAM_PROFILE_CACHE.get(steamId64);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    STEAM_PROFILE_CACHE.delete(steamId64);
    return null;
  }
  return hit.profile;
}

function setCachedProfile(steamId64, profile) {
  if (STEAM_PROFILE_CACHE.size >= PROFILE_CACHE_MAX) {
    const oldestKey = STEAM_PROFILE_CACHE.keys().next().value;
    if (oldestKey) STEAM_PROFILE_CACHE.delete(oldestKey);
  }
  STEAM_PROFILE_CACHE.set(steamId64, {
    profile,
    expiresAt: Date.now() + PROFILE_CACHE_TTL_MS,
  });
}

async function fetchSteamProfileViaApi(steamId64, apiKey, fetchFn) {
  const summaryUrl = new URL('https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/');
  summaryUrl.searchParams.set('key', apiKey);
  summaryUrl.searchParams.set('steamids', steamId64);

  const levelUrl = new URL('https://api.steampowered.com/IPlayerService/GetSteamLevel/v1/');
  levelUrl.searchParams.set('key', apiKey);
  levelUrl.searchParams.set('steamid', steamId64);

  const gamesUrl = new URL('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/');
  gamesUrl.searchParams.set('key', apiKey);
  gamesUrl.searchParams.set('steamid', steamId64);
  gamesUrl.searchParams.set('include_played_free_games', '1');
  gamesUrl.searchParams.set('appids_filter[0]', '730');

  const [sumRes, lvlRes, gmRes] = await Promise.all([
    fetchFn(summaryUrl.toString(), { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(4500) }).catch(() => null),
    fetchFn(levelUrl.toString(), { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(4000) }).catch(() => null),
    fetchFn(gamesUrl.toString(), { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(4000) }).catch(() => null),
  ]);
  if (!sumRes?.ok) return null;
  const sumJson = await sumRes.json().catch(() => null);
  const pl = sumJson?.response?.players?.[0];
  if (!pl) return null;

  let steamLevel = null;
  if (lvlRes?.ok) {
    const lvlJson = await lvlRes.json().catch(() => null);
    const lv = Number(lvlJson?.response?.player_level);
    if (Number.isInteger(lv) && lv >= 0) steamLevel = lv;
  }

  let cs2HoursTotal = null;
  let cs2Hours2Wk = null;
  if (gmRes?.ok) {
    const gmJson = await gmRes.json().catch(() => null);
    const cs2 = (gmJson?.response?.games || []).find((g) => Number(g?.appid) === 730);
    if (cs2) {
      if (Number.isFinite(Number(cs2.playtime_forever))) {
        cs2HoursTotal = Math.round((Number(cs2.playtime_forever) / 60) * 10) / 10;
      }
      if (Number.isFinite(Number(cs2.playtime_2weeks))) {
        cs2Hours2Wk = Math.round((Number(cs2.playtime_2weeks) / 60) * 10) / 10;
      }
    }
  }

  const isPublic = Number(pl.communityvisibilitystate) === 3;
  const personaState = Number(pl.personastate || 0);
  const onlineState = pl.gameid ? 'in-game' : personaState > 0 ? 'online' : 'offline';
  const createdSec = Number(pl.timecreated || 0);
  const memberSince =
    isPublic && createdSec > 0
      ? new Date(createdSec * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
      : '';

  return {
    steamId64,
    personaName: stripTagsAndClean(pl.personaname, 64),
    avatarUrl: safeHttpsUrl(pl.avatarfull || pl.avatarmedium || pl.avatar),
    profileUrl: `https://steamcommunity.com/profiles/${steamId64}`,
    onlineState,
    stateMessage: pl.gameextrainfo ? stripTagsAndClean(pl.gameextrainfo, 80) : onlineState === 'online' ? 'Online' : 'Offline',
    privacyState: isPublic ? 'public' : 'private',
    isPublic,
    vacBanned: false,
    tradeBanState: 'None',
    memberSince,
    location: pl.loccountrycode ? String(pl.loccountrycode).slice(0, 8) : '',
    steamLevel,
    hoursPlayed2Wk: cs2Hours2Wk,
    cs2HoursTotal,
    cs2Hours2Wk,
    source: 'web_api',
  };
}

export async function fetchSteamPublicProfile(
  rawSteamId64,
  { locale = 'en', fetchFn = globalThis.fetch, force = false } = {}
) {
  const isFa = String(locale || '').toLowerCase().startsWith('fa');
  const id = String(rawSteamId64 || '').trim();
  if (!STEAM_ID64_RE.test(id)) {
    return {
      status: 400,
      body: {
        ok: false,
        error: isFa ? 'شناسه ۱۷ رقمی SteamID64 نامعتبر است.' : 'Invalid 17-digit SteamID64.',
      },
    };
  }

  if (!force) {
    const cached = getCachedProfile(id);
    if (cached) {
      return { status: 200, body: { ok: true, profile: cached, cached: true } };
    }
  }

  const apiKey = String(process.env.STEAM_API_KEY || '').trim();
  let profile = null;
  if (apiKey) {
    profile = await fetchSteamProfileViaApi(id, apiKey, fetchFn).catch(() => null);
  }

  let rateLimited = false;
  if (!profile) {
    const xmlUrl = new URL(`https://steamcommunity.com/profiles/${id}/?xml=1`);
    const htmlUrl = new URL(`https://steamcommunity.com/profiles/${id}/`);
    if (
      xmlUrl.protocol !== 'https:' ||
      !isAllowedSteamHostname(xmlUrl.hostname) ||
      htmlUrl.protocol !== 'https:' ||
      !isAllowedSteamHostname(htmlUrl.hostname)
    ) {
      return {
        status: 400,
        body: { ok: false, error: isFa ? 'دامنهٔ استیم نامعتبر است.' : 'Invalid Steam hostname.' },
      };
    }

    const commonHeaders = {
      'Accept-Language': 'en-US,en;q=0.9',
      'User-Agent': 'Mozilla/5.0 (compatible; MatchMindCS2/2.0)',
    };

    const [xmlRes, htmlRes] = await Promise.all([
      fetchSteamSafe(
        xmlUrl.toString(),
        {
          method: 'GET',
          headers: { ...commonHeaders, Accept: 'application/xml, text/xml;q=0.9' },
          signal: AbortSignal.timeout(5000),
        },
        fetchFn
      ).catch(() => null),
      fetchSteamSafe(
        htmlUrl.toString(),
        {
          method: 'GET',
          headers: { ...commonHeaders, Accept: 'text/html,application/xhtml+xml;q=0.9' },
          signal: AbortSignal.timeout(6000),
        },
        fetchFn
      ).catch(() => null),
    ]);

    const xmlText = xmlRes?.ok ? await readBoundedText(xmlRes, 128 * 1024).catch(() => '') : '';
    const htmlText = htmlRes?.ok ? await readBoundedText(htmlRes, 320 * 1024).catch(() => '') : '';

    const xmlProfile = xmlText ? parseSteamProfileXml(xmlText, id) : null;
    const htmlProfile = htmlText ? parseSteamProfileHtml(htmlText, id) : null;

    if (xmlProfile && htmlProfile) {
      profile = {
        ...htmlProfile,
        ...xmlProfile,
        personaName: xmlProfile.personaName || htmlProfile.personaName,
        avatarUrl: xmlProfile.avatarUrl || htmlProfile.avatarUrl,
        location: xmlProfile.location || htmlProfile.location,
        steamLevel: htmlProfile.steamLevel ?? xmlProfile.steamLevel ?? null,
        cs2HoursTotal: xmlProfile.cs2HoursTotal ?? htmlProfile.cs2HoursTotal ?? null,
        cs2Hours2Wk: xmlProfile.cs2Hours2Wk ?? htmlProfile.cs2Hours2Wk ?? null,
        hoursPlayed2Wk: xmlProfile.hoursPlayed2Wk ?? htmlProfile.hoursPlayed2Wk ?? null,
        isPublic: xmlProfile.isPublic && htmlProfile.isPublic,
        privacyState: xmlProfile.isPublic && htmlProfile.isPublic ? 'public' : 'private',
      };
    } else if (htmlProfile) {
      profile = htmlProfile;
    } else if (xmlProfile) {
      profile = xmlProfile;
    } else if (xmlRes?.status === 429 || htmlRes?.status === 429) {
      rateLimited = true;
    }
  }

  if (!profile) {
    return {
      status: rateLimited ? 503 : 404,
      body: {
        ok: false,
        code: rateLimited ? 'steam_rate_limited' : 'steam_profile_unavailable',
        error: rateLimited
          ? isFa
            ? 'سرور استیم موقتاً درخواست‌ها را محدود کرده است. چند لحظه دیگر دوباره تلاش کنید.'
            : 'Steam is temporarily rate-limiting requests. Please try again in a moment.'
          : isFa
            ? 'دریافت اطلاعات پروفایل عمومی استیم ممکن نشد. مطمئن شوید پروفایل شما در استیم پابلیک است.'
            : 'Could not load public Steam profile information. Please make sure your Steam profile is set to Public.',
      },
    };
  }

  setCachedProfile(id, profile);
  return { status: 200, body: { ok: true, profile } };
}

export function redactSteamApiKey(rawMsg, apiKey = '') {
  let text = String(rawMsg || '').slice(0, 320);
  if (apiKey && text.includes(apiKey)) {
    text = text.split(apiKey).join('[REDACTED]');
  }
  return text.replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]');
}

function normalizeEconomyBanState(raw) {
  const txt = String(raw || 'none').trim().toLowerCase();
  if (!txt || txt === 'none') return 'none';
  if (txt === 'probation' || txt === 'banned') return txt;
  return txt.replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'none';
}

function normalizeBanRecord(raw) {
  const steamId64 = String(raw?.SteamId || raw?.steamId64 || '').trim();
  if (!STEAM_ID64_RE.test(steamId64)) return null;
  const vacBanned = Boolean(raw?.VACBanned ?? raw?.vacBanned);
  const numberOfVacBans = Math.max(0, Math.floor(Number(raw?.NumberOfVACBans ?? raw?.numberOfVacBans) || 0));
  const numberOfGameBans = Math.max(0, Math.floor(Number(raw?.NumberOfGameBans ?? raw?.numberOfGameBans) || 0));
  const daysSinceLastBan = Math.max(0, Math.floor(Number(raw?.DaysSinceLastBan ?? raw?.daysSinceLastBan) || 0));
  const communityBanned = Boolean(raw?.CommunityBanned ?? raw?.communityBanned);
  const economyBan = normalizeEconomyBanState(raw?.EconomyBan ?? raw?.economyBan);
  const isBanned = Boolean(vacBanned || numberOfGameBans > 0);
  const hasAnyBan = Boolean(isBanned || communityBanned);
  return {
    steamId64,
    communityBanned,
    vacBanned,
    numberOfVacBans,
    numberOfGameBans,
    daysSinceLastBan,
    economyBan,
    isBanned,
    hasAnyBan,
  };
}

function getCachedBanRecord(steamId64, nowMs = Date.now()) {
  const hit = STEAM_BANS_CACHE.get(steamId64);
  if (!hit) return null;
  if (nowMs >= hit.expiresAt) {
    STEAM_BANS_CACHE.delete(steamId64);
    return null;
  }
  // Refresh insertion order (LRU) without extending expiration timestamp
  STEAM_BANS_CACHE.delete(steamId64);
  STEAM_BANS_CACHE.set(steamId64, hit);
  return hit.record;
}

function setCachedBanRecord(steamId64, record, nowMs = Date.now()) {
  if (STEAM_BANS_CACHE.has(steamId64)) {
    STEAM_BANS_CACHE.delete(steamId64);
  } else if (STEAM_BANS_CACHE.size >= STEAM_BANS_CACHE_MAX) {
    const oldestKey = STEAM_BANS_CACHE.keys().next().value;
    if (oldestKey) STEAM_BANS_CACHE.delete(oldestKey);
  }
  STEAM_BANS_CACHE.set(steamId64, {
    record,
    expiresAt: nowMs + STEAM_BANS_CACHE_TTL_MS,
  });
}

export function getSteamBansCacheSize() {
  return STEAM_BANS_CACHE.size;
}

export function getSteamBansCacheStats() {
  const totalLookups = steamBansCacheHits + steamBansCacheMisses;
  return {
    size: STEAM_BANS_CACHE.size,
    maxSize: STEAM_BANS_CACHE_MAX,
    ttlMs: STEAM_BANS_CACHE_TTL_MS,
    hits: steamBansCacheHits,
    misses: steamBansCacheMisses,
    totalLookups,
    hitRatePct: totalLookups > 0
      ? Number(((steamBansCacheHits / totalLookups) * 100).toFixed(1))
      : null,
  };
}

export function resetSteamBansCacheForTest() {
  STEAM_BANS_CACHE.clear();
  steamBansCacheHits = 0;
  steamBansCacheMisses = 0;
}

/**
 * Batched (<= 100) cached (12h TTL, max 5,000 keys) VAC/Game Ban checker via
 * https://api.steampowered.com/ISteamUser/GetPlayerBans/v1/
 * Honest degradation when STEAM_WEB_API_KEY is unset (never fabricates clean records).
 */
export async function getPlayerBansBatch(
  rawSteamIds,
  {
    locale = 'en',
    fetchFn = globalThis.fetch,
    force = false,
    apiKey = getSteamWebApiKey(),
    nowMs = Date.now(),
    timeoutMs = 6000,
  } = {}
) {
  const isFa = String(locale || '').toLowerCase().startsWith('fa');
  const inputList = Array.isArray(rawSteamIds) ? rawSteamIds : [];
  const seen = new Set();
  const validAll = [];
  let invalidCount = 0;

  for (const raw of inputList) {
    const id = String(raw || '').trim();
    if (!STEAM_ID64_RE.test(id)) {
      if (id) invalidCount += 1;
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    validAll.push(id);
  }

  if (!validAll.length) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'invalid_steam_ids',
        error: isFa
          ? 'حداقل یک شناسهٔ ۱۷ رقمی معتبر SteamID64 ارسال کنید.'
          : 'Provide at least one valid 17-digit SteamID64.',
      },
    };
  }

  const truncated = validAll.length > STEAM_BANS_BATCH_MAX;
  const targetIds = validAll.slice(0, STEAM_BANS_BATCH_MAX);
  const bans = {};
  const uncachedIds = [];
  let cachedCount = 0;

  for (const id of targetIds) {
    if (!force) {
      const hit = getCachedBanRecord(id, nowMs);
      if (hit) {
        bans[id] = { ...hit, cached: true };
        cachedCount += 1;
        steamBansCacheHits += 1;
        continue;
      }
      steamBansCacheMisses += 1;
    }
    uncachedIds.push(id);
  }

  if (!uncachedIds.length) {
    return {
      status: 200,
      body: {
        ok: true,
        available: true,
        bans,
        cachedCount,
        fetchedCount: 0,
        apiCalls: 0,
        invalidCount,
        truncated,
        missingIds: [],
        cacheTtlMs: STEAM_BANS_CACHE_TTL_MS,
      },
    };
  }

  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    return {
      status: 200,
      body: {
        ok: true,
        available: false,
        code: 'steam_api_key_missing',
        message: isFa
          ? 'کلید وب استیم (STEAM_WEB_API_KEY) روی سرور تنظیم نشده است؛ وضعیت بن بازیکنان جدید فعلاً بررسی نشد.'
          : 'Steam Web API key (STEAM_WEB_API_KEY) is not configured on the server; uncached players were not checked.',
        bans,
        cachedCount,
        fetchedCount: 0,
        apiCalls: 0,
        invalidCount,
        truncated,
        missingIds: uncachedIds,
        cacheTtlMs: STEAM_BANS_CACHE_TTL_MS,
      },
    };
  }

  const apiUrl = new URL('https://api.steampowered.com/ISteamUser/GetPlayerBans/v1/');
  apiUrl.searchParams.set('key', cleanKey);
  apiUrl.searchParams.set('steamids', uncachedIds.join(','));

  if (apiUrl.protocol !== 'https:' || apiUrl.hostname !== 'api.steampowered.com' || !isAllowedSteamHostname(apiUrl.hostname)) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'disallowed_steam_host',
        error: isFa ? 'دامنهٔ استیم نامعتبر است.' : 'Disallowed Steam API hostname.',
      },
    };
  }

  let upstream;
  try {
    upstream = await fetchFn(apiUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MatchMindCS2/4.0',
      },
      signal: AbortSignal.timeout(Math.max(1500, Math.min(15_000, Number(timeoutMs) || 6000))),
    });
  } catch (err) {
    return {
      status: 502,
      body: {
        ok: false,
        available: false,
        code: 'steam_bans_network_error',
        error: isFa
          ? 'ارتباط با سرویس بررسی بن استیم برقرار نشد.'
          : `Failed to reach Steam bans API: ${redactSteamApiKey(err?.message || 'network error', cleanKey)}`,
        bans,
        cachedCount,
        fetchedCount: 0,
        apiCalls: 1,
      },
    };
  }

  const upstreamStatus = Number(upstream?.status || 0);
  if (!upstream?.ok) {
    const rateLimited = upstreamStatus === 429;
    return {
      status: rateLimited ? 503 : 502,
      body: {
        ok: false,
        available: false,
        code: rateLimited ? 'steam_rate_limited' : 'steam_bans_upstream_error',
        error: rateLimited
          ? isFa
            ? 'سرویس استیم موقتاً درخواست‌ها را محدود کرده است؛ چند دقیقه بعد دوباره تلاش کنید.'
            : 'Steam API is temporarily rate-limiting requests; please try again shortly.'
          : isFa
            ? `خطا در دریافت وضعیت بن از استیم (کد ${upstreamStatus}).`
            : `Steam bans API returned an error (HTTP ${upstreamStatus}).`,
        bans,
        cachedCount,
        fetchedCount: 0,
        apiCalls: 1,
      },
    };
  }

  let parsed;
  try {
    const rawText = await readBoundedText(upstream, 256 * 1024);
    parsed = JSON.parse(rawText);
  } catch {
    return {
      status: 502,
      body: {
        ok: false,
        available: false,
        code: 'steam_bans_invalid_json',
        error: isFa
          ? 'پاسخ نامعتبری از سرویس بررسی بن استیم دریافت شد.'
          : 'Received an invalid JSON payload from Steam bans API.',
        bans,
        cachedCount,
        fetchedCount: 0,
        apiCalls: 1,
      },
    };
  }

  const players = Array.isArray(parsed?.players) ? parsed.players : [];
  const requestedSet = new Set(uncachedIds);
  const fetchedIds = new Set();
  let fetchedCount = 0;

  for (const rawPlayer of players) {
    const rec = normalizeBanRecord(rawPlayer);
    if (!rec || !requestedSet.has(rec.steamId64)) continue;
    setCachedBanRecord(rec.steamId64, rec, nowMs);
    bans[rec.steamId64] = { ...rec, cached: false };
    fetchedIds.add(rec.steamId64);
    fetchedCount += 1;
  }

  const missingIds = uncachedIds.filter((id) => !fetchedIds.has(id));
  return {
    status: 200,
    body: {
      ok: true,
      available: true,
      bans,
      cachedCount,
      fetchedCount,
      apiCalls: 1,
      invalidCount,
      truncated,
      missingIds,
      cacheTtlMs: STEAM_BANS_CACHE_TTL_MS,
    },
  };
}
