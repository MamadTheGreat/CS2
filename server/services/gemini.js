/* CS2 Coach Gemini Interactions Client, Timeouts & Error Mapping (/server/services/gemini.js)
 * Centralizes GoogleGenAI client creation, timeout wrappers, retry classification,
 * BYOK key verification, and output_text extraction.
 */
import { GoogleGenAI } from '@google/genai';
import { normalizeServerLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { redactApiKeySecrets, mapByokUpstreamError } from './byok.js';

export function getGeminiClient(locale = 'fa', apiKeyOverride = '') {
  const apiKey = String(apiKeyOverride || '').trim() || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw createError(tServer(locale, 'geminiKeyMissing'), 503);
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(createError(label || 'Request timed out', 503));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

export async function verifyGeminiApiKeyLive(rawKey, locale = 'fa') {
  const ai = getGeminiClient(locale, rawKey);
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: 'gemini-helium',
        input: 'Reply with OK',
        generation_config: { thinking_level: 'minimal' },
        store: false,
      }),
      15000,
      normalizeServerLocale(locale) === 'en' ? 'Gemini key verification timed out.' : 'زمان تست کلید Gemini به پایان رسید.'
    );
    const ok = typeof interaction?.output_text === 'string' && interaction.output_text.trim().length > 0;
    return {
      ok: true,
      model: 'gemini-helium',
      verifiedAt: new Date().toISOString(),
      hasOutput: ok,
    };
  } catch (err) {
    throw mapByokUpstreamError(err, locale, rawKey);
  }
}

export function isRetryableGeminiError(err) {
  const msg = redactApiKeySecrets(err?.message || '');
  const status = Number(err?.status || err?.code || 0);
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|quota|rate limit|timeout|timed out|ECONNRESET|ETIMEDOUT/i.test(msg)
  );
}

export function mapGeminiError(err, locale = 'fa', secretToRedact = '') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const msg = redactApiKeySecrets(err?.message || '', secretToRedact);
  const status = Number(err?.status || err?.code || 0);
  let outErr;
  if (secretToRedact) {
    return mapByokUpstreamError(err, norm, secretToRedact);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiQuota'), 429);
  } else if (status === 503 || /UNAVAILABLE|high demand|overloaded|timed out|timeout/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiBusy'), 503);
  } else if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiAuth'), 403);
  } else {
    outErr = createError(tServer(norm, 'geminiGeneric'), status >= 400 && status < 600 ? status : 502);
  }
  outErr.isMappedGeminiError = true;
  return outErr;
}

export function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const parts = [];
  for (const step of interaction?.steps || []) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          parts.push(block.text);
        }
      }
    }
  }
  return parts.join('\n').trim();
}
