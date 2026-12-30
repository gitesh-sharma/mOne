import { ERROR_CODES } from '../shared/constants.js';
import {
  decodeBase64Strict,
  detectImageMimeFromBytes,
  isValidId,
  sanitizeSearchQuery
} from '../shared/validation.js';
import {
  checkCsrfOrigin,
  checkRateLimit,
  errorResponse,
  getClientIp,
  getRequestId,
  jsonResponse,
  readJsonBodyWithLimit,
  resolveCorsOrigin,
  verifyTurnstile,
  withSecurityHeaders
} from './security.js';
import { authorizeAdmin, writeAuditLog } from './auth.js';
import { analyzePlantWithGemini } from './providers/gemini.js';
import { fetchMerahiWeather } from './providers/weather.js';

export async function handleApiRequest(request, env, { fetchImpl = fetch, cache } = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const requestId = getRequestId(request);
  const ip = getClientIp(request);

  const corsOrigin = resolveCorsOrigin(request, env);
  if (corsOrigin === false) {
    return errorResponse(ERROR_CODES.FORBIDDEN, 'Origin is not allowed.', 403, requestId);
  }

  if (method === 'OPTIONS') {
    return withSecurityHeaders(new Response(null, { status: 204 }), corsOrigin);
  }

  // Global API rate limit per IP (defense-in-depth alongside Cloudflare WAF rules).
  const apiRl = checkRateLimit('api', ip, Number(env?.API_RATE_LIMIT_PER_MIN || 60));
  if (!apiRl.allowed) {
    return errorResponse(ERROR_CODES.RATE_LIMITED, 'Too many requests. Please slow down.', 429, requestId, corsOrigin);
  }

  // CSRF / Origin check on state-changing requests.
  if (method !== 'GET' && method !== 'HEAD') {
    if (!checkCsrfOrigin(request, env)) {
      return errorResponse(ERROR_CODES.FORBIDDEN, 'Cross-site request blocked.', 403, requestId, corsOrigin);
    }
  }

  // ---- Health & feature flags (non-sensitive only) ----
  if (path === '/api/v1/health' && method === 'GET') {
    return jsonResponse(
      {
        ok: true,
        service: 'mOne',
        environment: env?.ENVIRONMENT || 'unknown',
        features: {
          cloudAiEnabled: String(env?.ENABLE_CLOUD_AI) === 'true',
          adminApiEnabled: String(env?.ENABLE_ADMIN_API) === 'true',
          databaseBound: Boolean(env?.DB),
          mediaBound: Boolean(env?.MEDIA)
        }
      },
      200,
      { corsOrigin }
    );
  }

  // ---- Weather proxy (cached, fixed Merahi coords) ----
  if (path === '/api/v1/weather' && method === 'GET') {
    const weather = await fetchMerahiWeather({ fetchImpl, cache });
    if (!weather.ok) {
      return errorResponse(ERROR_CODES.UPSTREAM_ERROR, weather.error, weather.status, requestId, corsOrigin);
    }
    return jsonResponse(weather.data, 200, {
      corsOrigin,
      extraHeaders: { 'Cache-Control': 'public, max-age=600' }
    });
  }

  // ---- Public Places Directory (D1 parameterized queries) ----
  if (path === '/api/v1/places' && method === 'GET') {
    if (!env?.DB) {
      return errorResponse(ERROR_CODES.SERVICE_UNAVAILABLE, 'Directory database is not connected yet.', 503, requestId, corsOrigin);
    }
    const { results } = await env.DB.prepare(
      `SELECT p.id, p.name, p.name_hi, p.description, p.locality, p.latitude, p.longitude,
              p.coordinates_verified, p.source_note, p.verification_status, p.last_verified_at,
              c.slug AS category_slug, c.name_en AS category_name
       FROM places p
       JOIN place_categories c ON c.id = p.category_id
       WHERE p.deleted_at IS NULL AND p.verification_status = 'verified'
       ORDER BY c.sort_order ASC, p.name ASC
       LIMIT 100`
    ).all();
    return jsonResponse({ items: results || [] }, 200, { corsOrigin });
  }

  if (path.startsWith('/api/v1/places/') && method === 'GET') {
    const placeId = path.slice('/api/v1/places/'.length);
    if (!isValidId(placeId)) {
      return errorResponse(ERROR_CODES.BAD_REQUEST, 'Invalid place identifier.', 400, requestId, corsOrigin);
    }
    if (!env?.DB) {
      return errorResponse(ERROR_CODES.SERVICE_UNAVAILABLE, 'Directory database is not connected yet.', 503, requestId, corsOrigin);
    }
    const row = await env.DB.prepare(
      `SELECT id, name, name_hi, description, locality, opening_hours, latitude, longitude,
              coordinates_verified, source_note, verification_status, last_verified_at
       FROM places
       WHERE id = ? AND deleted_at IS NULL AND verification_status = 'verified'`
    ).bind(placeId).first();
    if (!row) {
      return errorResponse(ERROR_CODES.NOT_FOUND, 'Place not found.', 404, requestId, corsOrigin);
    }
    return jsonResponse(row, 200, { corsOrigin });
  }

  // ---- Public Plants Catalogue ----
  if (path === '/api/v1/plants' && method === 'GET') {
    if (!env?.DB) {
      return errorResponse(ERROR_CODES.SERVICE_UNAVAILABLE, 'Plant catalogue database is not connected yet.', 503, requestId, corsOrigin);
    }
    const { results } = await env.DB.prepare(
      `SELECT id, common_name_en, common_name_hi, scientific_name, family,
              identification_notes, care_notes, safety_caveats, source_citation,
              regional_applicability, verification_status, last_reviewed_at
       FROM plants
       WHERE deleted_at IS NULL AND verification_status = 'reviewed'
       ORDER BY common_name_en ASC
       LIMIT 100`
    ).all();
    return jsonResponse({ items: results || [] }, 200, { corsOrigin });
  }

  // ---- Public Announcements ----
  if (path === '/api/v1/notices' && method === 'GET') {
    if (!env?.DB) {
      return errorResponse(ERROR_CODES.SERVICE_UNAVAILABLE, 'Notices database is not connected yet.', 503, requestId, corsOrigin);
    }
    const { results } = await env.DB.prepare(
      `SELECT id, title, body, severity, source_url, published_at, expires_at
       FROM announcements
       WHERE deleted_at IS NULL AND status = 'published'
       ORDER BY published_at DESC
       LIMIT 50`
    ).all();
    return jsonResponse({ items: results || [] }, 200, { corsOrigin });
  }

  // ---- Parameterized Search (immune to SQL injection + LIKE wildcard abuse) ----
  if (path === '/api/v1/search' && method === 'GET') {
    const q = sanitizeSearchQuery(url.searchParams.get('q') || '', 80);
    if (!q) {
      return jsonResponse({ places: [], plants: [] }, 200, { corsOrigin });
    }
    if (!env?.DB) {
      return errorResponse(ERROR_CODES.SERVICE_UNAVAILABLE, 'Search database is not connected yet.', 503, requestId, corsOrigin);
    }
    const pattern = `%${q}%`;
    const [placesRes, plantsRes] = await Promise.all([
      env.DB.prepare(
        `SELECT id, name, description, verification_status
         FROM places
         WHERE deleted_at IS NULL AND verification_status = 'verified'
           AND (name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')
         LIMIT 20`
      ).bind(pattern, pattern).all(),
      env.DB.prepare(
        `SELECT id, common_name_en, scientific_name
         FROM plants
         WHERE deleted_at IS NULL AND verification_status = 'reviewed'
           AND (common_name_en LIKE ? ESCAPE '\\' OR scientific_name LIKE ? ESCAPE '\\')
         LIMIT 20`
      ).bind(pattern, pattern).all()
    ]);
    return jsonResponse({ places: placesRes.results || [], plants: plantsRes.results || [] }, 200, { corsOrigin });
  }

  // ---- Cloud AI Plant Scan (feature-flagged, rate-limited, Turnstile, magic bytes, zero retention) ----
  if (path === '/api/v1/scans' && method === 'POST') {
    if (String(env?.ENABLE_CLOUD_AI) !== 'true') {
      return errorResponse(ERROR_CODES.FEATURE_DISABLED, 'Cloud AI scan is currently disabled.', 503, requestId, corsOrigin);
    }
    const aiRl = checkRateLimit('ai_scan', ip, Number(env?.AI_RATE_LIMIT_PER_MIN || 6));
    if (!aiRl.allowed) {
      return errorResponse(ERROR_CODES.RATE_LIMITED, 'Too many scan requests. Wait a minute and try again.', 429, requestId, corsOrigin);
    }

    const maxImageBytes = Math.min(Number(env?.AI_MAX_IMAGE_BYTES || 2_097_152), 4_194_304);
    // Base64 expands bytes by ~33%; add small margin for JSON wrapper.
    const maxJsonBytes = Math.ceil(maxImageBytes * 1.4) + 4096;
    const bodyRes = await readJsonBodyWithLimit(request, maxJsonBytes);
    if (!bodyRes.ok) {
      return errorResponse(bodyRes.code, bodyRes.error, bodyRes.status, requestId, corsOrigin);
    }

    if (bodyRes.data.consentAccepted !== true) {
      return errorResponse(ERROR_CODES.CONSENT_REQUIRED, 'Explicit consent is required before cloud image analysis.', 400, requestId, corsOrigin);
    }

    const turnstileToken = request.headers.get('Cf-Turnstile-Token') || bodyRes.data.turnstileToken;
    const botCheck = await verifyTurnstile(turnstileToken, env, ip, fetchImpl);
    if (!botCheck.ok) {
      return errorResponse(ERROR_CODES.FORBIDDEN, botCheck.error, 403, requestId, corsOrigin);
    }

    const decoded = decodeBase64Strict(bodyRes.data.imageBase64, maxImageBytes);
    if (!decoded.ok) {
      return errorResponse(ERROR_CODES.BAD_REQUEST, decoded.error, 400, requestId, corsOrigin);
    }

    const detectedMime = detectImageMimeFromBytes(decoded.bytes);
    if (!detectedMime) {
      return errorResponse(ERROR_CODES.UNSUPPORTED_MEDIA, 'Only valid JPEG, PNG, or WebP images are accepted.', 415, requestId, corsOrigin);
    }

    const analysis = await analyzePlantWithGemini({
      imageBase64: bodyRes.data.imageBase64.trim(),
      mimeType: detectedMime,
      env,
      fetchImpl
    });
    if (!analysis.ok) {
      return errorResponse(ERROR_CODES.UPSTREAM_ERROR, analysis.error, analysis.status, requestId, corsOrigin);
    }

    // Store ONLY metadata (never the image copy) if D1 is attached.
    if (env?.DB) {
      try {
        await env.DB.prepare(
          `INSERT INTO plant_scans (id, user_id, mode, provider_name, model_version, consent_accepted, outcome_status)
           VALUES (?, NULL, 'cloud', ?, ?, 1, ?)`
        ).bind(
          crypto.randomUUID(),
          analysis.result.provider_name,
          analysis.result.model_version,
          analysis.result.issue_type === 'uncertain' ? 'uncertain' : 'matched'
        ).run();
      } catch {
        // Non-fatal metadata write failure; user still receives safe estimate.
      }
    }

    return jsonResponse(analysis.result, 200, { corsOrigin });
  }

  // ---- Admin routes (fail-closed + Cloudflare Access RS256 + D1 RBAC + audit log) ----
  if (path.startsWith('/api/v1/admin/')) {
    const auth = await authorizeAdmin(request, env, 'editor', fetchImpl);
    if (!auth.ok) {
      const code = auth.status === 503
        ? ERROR_CODES.FEATURE_DISABLED
        : auth.status === 401
          ? ERROR_CODES.UNAUTHORIZED
          : ERROR_CODES.FORBIDDEN;
      return errorResponse(code, auth.error, auth.status, requestId, corsOrigin);
    }

    if (path === '/api/v1/admin/review-queue' && method === 'GET') {
      const [draftPlaces, draftPlants] = await Promise.all([
        env.DB.prepare(
          `SELECT id, name, verification_status, source_note, updated_at
           FROM places WHERE deleted_at IS NULL AND verification_status IN ('draft', 'pending_review')
           ORDER BY updated_at DESC LIMIT 50`
        ).all(),
        env.DB.prepare(
          `SELECT id, common_name_en, verification_status, source_citation, updated_at
           FROM plants WHERE deleted_at IS NULL AND verification_status = 'draft'
           ORDER BY updated_at DESC LIMIT 50`
        ).all()
      ]);
      return jsonResponse(
        { places: draftPlaces.results || [], plants: draftPlants.results || [] },
        200,
        { corsOrigin }
      );
    }

    const approvePlaceMatch = path.match(/^\/api\/v1\/admin\/places\/([^/]+)\/approve$/);
    if (approvePlaceMatch && method === 'POST') {
      const placeId = approvePlaceMatch[1];
      if (!isValidId(placeId)) {
        return errorResponse(ERROR_CODES.BAD_REQUEST, 'Invalid place ID.', 400, requestId, corsOrigin);
      }
      const res = await env.DB.prepare(
        `UPDATE places
         SET verification_status = 'verified',
             verified_by = ?,
             last_verified_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
             updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE id = ? AND deleted_at IS NULL`
      ).bind(auth.userId, placeId).run();

      if (!res?.meta?.changes) {
        return errorResponse(ERROR_CODES.NOT_FOUND, 'Place not found.', 404, requestId, corsOrigin);
      }
      await writeAuditLog(env, {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'place.approve',
        entityType: 'place',
        entityId: placeId,
        summary: `Approved place ${placeId}`,
        requestId
      });
      return jsonResponse({ ok: true, id: placeId, status: 'verified' }, 200, { corsOrigin });
    }

    return errorResponse(ERROR_CODES.NOT_FOUND, 'Admin route not found.', 404, requestId, corsOrigin);
  }

  return errorResponse(ERROR_CODES.NOT_FOUND, 'API endpoint not found.', 404, requestId, corsOrigin);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) {
        return await handleApiRequest(request, env);
      }
      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
        return errorResponse(
          ERROR_CODES.FEATURE_DISABLED,
          'Admin console is intentionally separated from the public app bundle. Protect it behind Cloudflare Access before enabling.',
          403,
          getRequestId(request)
        );
      }
      if (env?.ASSETS) {
        const assetRes = await env.ASSETS.fetch(request);
        return withSecurityHeaders(assetRes);
      }
      return errorResponse(ERROR_CODES.NOT_FOUND, 'Not found.', 404, getRequestId(request));
    } catch {
      return errorResponse(ERROR_CODES.INTERNAL_ERROR, 'Unexpected server error.', 500, getRequestId(request));
    }
  }
};
