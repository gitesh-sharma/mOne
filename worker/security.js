import { ERROR_CODES } from '../shared/constants.js';

export const BASE_SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src 'self' https://api.open-meteo.com; frame-src https://www.openstreetmap.org; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'; upgrade-insecure-requests",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin'
});

// In-isolate sliding window map. For production at scale, ALSO configure
// Cloudflare WAF Rate Limiting Rules or a Durable Object / KV counter so limits
// apply consistently across all edge PoPs and isolates.
const rateBuckets = new Map();

export function resetRateLimitsForTests() {
  rateBuckets.clear();
}

export function getRequestId(request) {
  return request.headers.get('cf-ray') || crypto.randomUUID();
}

export function getClientIp(request) {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const xff = request.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return 'unknown';
}

export function getAllowedOrigins(env) {
  const raw = String(env?.ALLOWED_ORIGINS || '').trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
}

export function withSecurityHeaders(response, corsOrigin = null, extraHeaders = {}) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(BASE_SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  if (corsOrigin) {
    headers.set('Access-Control-Allow-Origin', corsOrigin);
    headers.set('Vary', 'Origin');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Cf-Turnstile-Token');
  }
  for (const [k, v] of Object.entries(extraHeaders)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export function jsonResponse(body, status = 200, { corsOrigin = null, extraHeaders = {} } = {}) {
  const res = new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
  return withSecurityHeaders(res, corsOrigin, extraHeaders);
}

export function errorResponse(code, message, status, requestId, corsOrigin = null) {
  return jsonResponse(
    {
      error: message,
      code: code || ERROR_CODES.INTERNAL_ERROR,
      requestId
    },
    status,
    { corsOrigin }
  );
}

export function resolveCorsOrigin(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  const allowed = getAllowedOrigins(env);
  if (allowed.has(origin)) return origin;
  return false; // Explicitly disallowed browser origin
}

export function checkCsrfOrigin(request, env) {
  const secFetchSite = request.headers.get('Sec-Fetch-Site');
  if (secFetchSite && secFetchSite.toLowerCase() === 'cross-site') {
    return false;
  }
  const origin = request.headers.get('Origin');
  if (!origin) {
    // Allow requests without Origin only if same-origin / native client.
    return true;
  }
  return getAllowedOrigins(env).has(origin);
}

export function checkRateLimit(bucket, key, limitPerMinute, nowMs = Date.now()) {
  const maxReq = Math.max(1, Number(limitPerMinute) || 60);
  const windowMs = 60_000;
  const composite = `${bucket}:${key}`;
  const cutoff = nowMs - windowMs;

  let hits = rateBuckets.get(composite) || [];
  hits = hits.filter((ts) => ts > cutoff);
  if (hits.length >= maxReq) {
    rateBuckets.set(composite, hits);
    return { allowed: false, retryAfterSec: Math.ceil((hits[0] + windowMs - nowMs) / 1000) };
  }
  hits.push(nowMs);
  rateBuckets.set(composite, hits);

  // Prevent unbounded memory growth across long-lived isolates.
  if (rateBuckets.size > 5000) {
    const firstKey = rateBuckets.keys().next().value;
    if (firstKey) rateBuckets.delete(firstKey);
  }
  return { allowed: true, retryAfterSec: 0 };
}

export async function readJsonBodyWithLimit(request, maxBytes) {
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return { ok: false, status: 415, code: ERROR_CODES.UNSUPPORTED_MEDIA, error: 'Expected application/json.' };
  }
  const contentLenHeader = request.headers.get('Content-Length');
  if (contentLenHeader) {
    const declared = Number(contentLenHeader);
    if (!Number.isFinite(declared) || declared > maxBytes) {
      return { ok: false, status: 413, code: ERROR_CODES.PAYLOAD_TOO_LARGE, error: 'Request payload is too large.' };
    }
  }

  let text;
  try {
    text = await request.text();
  } catch {
    return { ok: false, status: 400, code: ERROR_CODES.BAD_REQUEST, error: 'Could not read request body.' };
  }

  const actualBytes = new TextEncoder().encode(text).byteLength;
  if (actualBytes > maxBytes) {
    return { ok: false, status: 413, code: ERROR_CODES.PAYLOAD_TOO_LARGE, error: 'Request payload is too large.' };
  }

  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, status: 400, code: ERROR_CODES.BAD_REQUEST, error: 'JSON body must be an object.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, status: 400, code: ERROR_CODES.BAD_REQUEST, error: 'Invalid JSON body.' };
  }
}

export async function verifyTurnstile(token, env, clientIp, fetchImpl = fetch) {
  if (String(env?.ENABLE_TURNSTILE) !== 'true') {
    return { ok: true, skipped: true };
  }
  const secret = String(env?.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) {
    // Fail closed if Turnstile is enabled without its secret.
    return { ok: false, error: 'Bot protection is misconfigured.' };
  }
  if (typeof token !== 'string' || !token.trim()) {
    return { ok: false, error: 'Bot verification token is required.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token.trim());
    if (clientIp && clientIp !== 'unknown') form.set('remoteip', clientIp);
    const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: controller.signal
    });
    if (!res.ok) return { ok: false, error: 'Bot verification service unavailable.' };
    const result = await res.json();
    return result && result.success === true
      ? { ok: true }
      : { ok: false, error: 'Bot verification failed.' };
  } catch {
    return { ok: false, error: 'Bot verification request failed.' };
  } finally {
    clearTimeout(timer);
  }
}
