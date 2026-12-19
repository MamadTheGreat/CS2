/* CS2 Coach SSRF-Safe Steam Profile Resolver (/server/services/steam.js)
 * Only parses SteamID64, steamcommunity.com/profiles/:id, or strict alphanumeric vanity slugs
 * resolved exclusively over HTTPS to https://steamcommunity.com/id/<slug>/?xml=1 with redirect: 'error'.
 */

const ALLOWED_STEAM_HOSTS = new Set(['steamcommunity.com', 'www.steamcommunity.com']);

export function isAllowedSteamHostname(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  return ALLOWED_STEAM_HOSTS.has(host);
}

export function parseSteamProfileInput(rawInput) {
  const txt = String(rawInput || '').trim();
  if (!txt || txt.length > 260) return { kind: 'invalid' };
  if (/^7656119[0-9]{10}$/.test(txt)) {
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
  try {
    const upstream = await fetchFn(lookupUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      headers: { Accept: 'application/xml, text/xml;q=0.9' },
      signal: AbortSignal.timeout(4500),
    });
    if (upstream?.ok) {
      const reader = upstream.body?.getReader?.();
      if (reader) {
        const chunks = [];
        let total = 0;
        const cap = 64 * 1024;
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
        xml = Buffer.concat(chunks).toString('utf8');
      } else {
        xml = String(await upstream.text()).slice(0, 64 * 1024);
      }
    }
  } catch {
    xml = '';
  }

  const idMatch = xml.match(/<steamID64>\s*(7656119[0-9]{10})\s*<\/steamID64>/i);
  if (idMatch) {
    return {
      status: 200,
      body: { ok: true, steamId64: idMatch[1], source: 'vanity' },
    };
  }

  return {
    status: 404,
    body: {
      ok: false,
      code: 'vanity_not_resolved',
      error: isFa
        ? 'تبدیل خودکار لینک سفارشی استیم انجام نشد. لطفاً عدد ۱۷ رقمی SteamID64 را مستقیم وارد کنید.'
        : 'Could not auto-resolve that custom Steam link. Please paste the 17-digit SteamID64 directly.',
    },
  };
}
