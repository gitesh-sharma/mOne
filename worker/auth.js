import { ROLE_RANK } from '../shared/constants.js';

function base64UrlToUint8Array(input) {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart(segment) {
  const bytes = base64UrlToUint8Array(segment);
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text);
}

/*
 * Verifies a Cloudflare Access JWT using Web Crypto RS256 and the team JWKS.
 * Fails closed on any missing config, expired token, wrong aud/iss, or bad signature.
 */
export async function verifyCloudflareAccessJwt(token, env, fetchImpl = fetch) {
  const teamDomain = String(env?.CF_ACCESS_TEAM_DOMAIN || '').trim().replace(/^https:\/\//, '').replace(/\/+$/, '');
  const expectedAud = String(env?.CF_ACCESS_AUD || '').trim();
  if (!teamDomain || !expectedAud) {
    return { ok: false, error: 'Cloudflare Access is not configured.' };
  }
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/i.test(teamDomain)) {
    return { ok: false, error: 'Invalid Cloudflare Access team domain.' };
  }
  if (typeof token !== 'string') {
    return { ok: false, error: 'Missing Access JWT.' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, error: 'Malformed JWT.' };
  }

  let header;
  let payload;
  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch {
    return { ok: false, error: 'Unreadable JWT.' };
  }

  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string') {
    return { ok: false, error: 'Unsupported JWT algorithm.' };
  }

  const expectedIss = `https://${teamDomain}`;
  const audMatches = Array.isArray(payload?.aud)
    ? payload.aud.includes(expectedAud)
    : payload?.aud === expectedAud;
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload?.iss !== expectedIss || !audMatches) {
    return { ok: false, error: 'JWT issuer or audience mismatch.' };
  }
  if (typeof payload?.exp !== 'number' || payload.exp <= nowSec) {
    return { ok: false, error: 'JWT expired.' };
  }
  if (typeof payload?.nbf === 'number' && payload.nbf > nowSec + 30) {
    return { ok: false, error: 'JWT not yet valid.' };
  }

  const certsRes = await fetchImpl(`${expectedIss}/cdn-cgi/access/certs`);
  if (!certsRes.ok) {
    return { ok: false, error: 'Unable to fetch Access public keys.' };
  }
  const jwks = await certsRes.json();
  const jwk = Array.isArray(jwks?.keys)
    ? jwks.keys.find((k) => k.kid === header.kid && k.kty === 'RSA')
    : null;
  if (!jwk) {
    return { ok: false, error: 'Signing key not found in Access JWKS.' };
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToUint8Array(parts[2]);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signature,
    signingInput
  );

  if (!valid) {
    return { ok: false, error: 'Invalid JWT signature.' };
  }

  if (typeof payload?.email !== 'string' || !payload.email.trim()) {
    return { ok: false, error: 'JWT missing email claim.' };
  }

  return { ok: true, email: payload.email.trim().toLowerCase(), sub: payload.sub || null };
}

/*
 * Enforces server-side RBAC for admin endpoints.
 * Always fails closed if ENABLE_ADMIN_API !== 'true', D1 is unbound,
 * Cloudflare Access JWT fails verification, or user lacks required role rank.
 */
export async function authorizeAdmin(request, env, minRole = 'editor', fetchImpl = fetch) {
  if (String(env?.ENABLE_ADMIN_API) !== 'true') {
    return { ok: false, status: 503, error: 'Admin API is disabled.' };
  }
  if (!env?.DB) {
    return { ok: false, status: 503, error: 'Database binding is not configured.' };
  }

  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt) {
    return { ok: false, status: 401, error: 'Authentication required (Cloudflare Access).' };
  }

  let verified;
  try {
    verified = await verifyCloudflareAccessJwt(jwt, env, fetchImpl);
  } catch {
    return { ok: false, status: 401, error: 'Access token verification failed.' };
  }
  if (!verified.ok) {
    return { ok: false, status: 401, error: verified.error };
  }

  const row = await env.DB.prepare(
    `SELECT u.id, u.status, r.rank AS max_rank, r.code AS top_role
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.code = ur.role_code
     WHERE lower(u.email) = ? AND u.deleted_at IS NULL
     ORDER BY r.rank DESC, r.code ASC
     LIMIT 1`
  ).bind(verified.email).first();

  if (!row || row.status !== 'active') {
    return { ok: false, status: 403, error: 'Account is not authorized for admin access.' };
  }

  const requiredRank = ROLE_RANK[minRole] ?? ROLE_RANK.admin;
  if (Number(row.max_rank || 0) < requiredRank) {
    return { ok: false, status: 403, error: 'Insufficient role permissions.' };
  }

  return {
    ok: true,
    userId: row.id,
    email: verified.email,
    role: row.top_role || 'unknown'
  };
}

export async function writeAuditLog(env, { actorUserId, actorRole, action, entityType, entityId, summary, requestId }) {
  if (!env?.DB) return;
  await env.DB.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, entity_type, entity_id, summary, request_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    crypto.randomUUID(),
    actorUserId || null,
    actorRole || 'unknown',
    String(action).slice(0, 80),
    String(entityType).slice(0, 60),
    entityId ? String(entityId).slice(0, 80) : null,
    String(summary).slice(0, 400),
    requestId ? String(requestId).slice(0, 80) : null
  ).run();
}
