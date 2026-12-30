import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import {
  detectImageMimeFromBytes,
  decodeBase64Strict,
  isValidId,
  isValidCoordinate,
  sanitizeSearchQuery,
  pickAllowed,
  escapeHtml
} from '../shared/validation.js';
import { handleApiRequest } from '../worker/index.js';
import { resetRateLimitsForTests } from '../worker/security.js';
import { analyzePlantWithGemini } from '../worker/providers/gemini.js';

const require = createRequire(import.meta.url);
const utils = require('../www/utils.js');

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);
const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01
]);
const FAKE_SVG_AS_JPG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

test('frontend utils validate URLs safely (blocks javascript: and data:)', () => {
  assert.equal(utils.isSafeExternalUrl('https://pmkisan.gov.in/'), true);
  assert.equal(utils.isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(utils.isSafeExternalUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(utils.isSafeActionUrl('tel:112'), true);
  assert.equal(utils.isSafeActionUrl('mailto:merahivillage@gmail.com'), true);
  assert.equal(utils.isSafeActionUrl('javascript:void(0)'), false);
});

test('frontend utils reject SVG/HTML images and invalid calculator numbers', () => {
  assert.equal(utils.isValidImageFile({ type: 'image/jpeg', size: 1024 }).ok, true);
  assert.equal(utils.isValidImageFile({ type: 'image/svg+xml', size: 1024 }).ok, false);
  assert.equal(utils.isValidImageFile({ type: 'image/png', size: 10 * 1024 * 1024 }).ok, false);

  assert.equal(utils.calculateFertilizer('-1', '100').ok, false);
  assert.equal(utils.calculateFertilizer('', '100').ok, false);
  assert.equal(utils.calculateFertilizer('2', '50').totalKg, 100);

  assert.equal(utils.calculateWaterVolume('0', '50').ok, false);
  assert.equal(utils.calculateWaterVolume('0.5', '50').liters, 250000);

  assert.equal(utils.calculateSeedRate('1', '40', '20').ok, false);
  assert.equal(utils.calculateSeedRate('0.5', '40', '50').maxKg, 25);

  assert.equal(utils.convertLandArea('1', 'bigha', '', '').ok, false);
  const acre = utils.convertLandArea('1', 'acre', '1361.25', '20');
  assert.equal(acre.ok, true);
  assert.ok(Math.abs(acre.sqm - 4046.8564224) < 0.01);
});

test('CSV export neutralizes spreadsheet formula injection', () => {
  assert.equal(utils.sanitizeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(utils.sanitizeCsvCell('+1+1'), '"\'+1+1"');
  assert.equal(utils.sanitizeCsvCell('@SUM(A1)'), '"\'@SUM(A1)"');
  assert.equal(utils.sanitizeCsvCell('Seeds'), '"Seeds"');
});

test('shared validators detect real image magic bytes and escape SQL LIKE wildcards', () => {
  assert.equal(detectImageMimeFromBytes(VALID_PNG_BYTES), 'image/png');
  assert.equal(detectImageMimeFromBytes(VALID_JPEG_BYTES), 'image/jpeg');
  assert.equal(detectImageMimeFromBytes(FAKE_SVG_AS_JPG), null);

  const decoded = decodeBase64Strict(Buffer.from(VALID_PNG_BYTES).toString('base64'), 1024);
  assert.equal(decoded.ok, true);
  assert.equal(detectImageMimeFromBytes(decoded.bytes), 'image/png');

  assert.equal(isValidId('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidId("' OR 1=1 --"), false);
  assert.equal(isValidCoordinate(26.072, 84.404), true);
  assert.equal(isValidCoordinate(99, 84.404), false);

  assert.equal(sanitizeSearchQuery('100%_test\\'), '100\\%\\_test\\\\');
  assert.deepEqual(pickAllowed({ name: 'ok', role: 'super_admin' }, ['name']), { name: 'ok' });
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
});

test('Worker health endpoint attaches strict security headers and blocks bad CORS origin', async () => {
  resetRateLimitsForTests();
  const env = {
    ENVIRONMENT: 'test',
    ALLOWED_ORIGINS: 'https://mone.example.com',
    ENABLE_CLOUD_AI: 'false',
    ENABLE_ADMIN_API: 'false'
  };

  const okRes = await handleApiRequest(new Request('https://mone.example.com/api/v1/health'), env);
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(okRes.headers.get('X-Frame-Options'), 'DENY');
  assert.match(okRes.headers.get('Content-Security-Policy') || '', /frame-ancestors 'none'/);

  const badCors = await handleApiRequest(
    new Request('https://mone.example.com/api/v1/health', {
      headers: { Origin: 'https://evil.example.net' }
    }),
    env
  );
  assert.equal(badCors.status, 403);
});

test('Worker admin endpoints fail closed by default and even when enabled without Access JWT', async () => {
  resetRateLimitsForTests();
  const disabledRes = await handleApiRequest(
    new Request('https://mone.example.com/api/v1/admin/review-queue'),
    { ENABLE_ADMIN_API: 'false' }
  );
  assert.equal(disabledRes.status, 503);

  const noJwtRes = await handleApiRequest(
    new Request('https://mone.example.com/api/v1/admin/review-queue'),
    { ENABLE_ADMIN_API: 'true', DB: {} }
  );
  assert.equal(noJwtRes.status, 401);
});

test('Worker AI scan enforces feature flag, consent, CSRF origin, and magic-byte image check', async () => {
  resetRateLimitsForTests();
  const baseEnv = {
    ALLOWED_ORIGINS: 'https://mone.example.com',
    ENABLE_CLOUD_AI: 'true',
    ENABLE_TURNSTILE: 'false',
    GEMINI_API_KEY: 'test-secret-do-not-leak'
  };

  const noConsent = await handleApiRequest(
    new Request('https://mone.example.com/api/v1/scans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://mone.example.com' },
      body: JSON.stringify({ consentAccepted: false, imageBase64: Buffer.from(VALID_PNG_BYTES).toString('base64') })
    }),
    baseEnv
  );
  assert.equal(noConsent.status, 400);

  const svgSpoof = await handleApiRequest(
    new Request('https://mone.example.com/api/v1/scans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://mone.example.com' },
      body: JSON.stringify({
        consentAccepted: true,
        mimeType: 'image/jpeg',
        imageBase64: Buffer.from(FAKE_SVG_AS_JPG).toString('base64')
      })
    }),
    baseEnv
  );
  assert.equal(svgSpoof.status, 415);

  const csrfBlocked = await handleApiRequest(
    new Request('https://mone.example.com/api/v1/scans', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'cross-site'
      },
      body: JSON.stringify({ consentAccepted: true })
    }),
    baseEnv
  );
  assert.equal(csrfBlocked.status, 403);
});

test('Gemini adapter sends API key in header (never URL query string) and normalizes output', async () => {
  let capturedUrl = '';
  let capturedHeaders = null;
  const mockFetch = async (url, init) => {
    capturedUrl = String(url);
    capturedHeaders = new Headers(init.headers);
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    crop: 'Paddy',
                    likely_issue: 'Possible leaf spot',
                    issue_type: 'disease',
                    confidence: 'medium',
                    visual_evidence: 'Brown lesions'
                  })
                }
              ]
            }
          }
        ]
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await analyzePlantWithGemini({
    imageBase64: Buffer.from(VALID_PNG_BYTES).toString('base64'),
    mimeType: 'image/png',
    env: { GEMINI_API_KEY: 'super-secret-value', GEMINI_MODEL: 'gemini-2.5-flash' },
    fetchImpl: mockFetch
  });

  assert.equal(res.ok, true);
  assert.equal(capturedUrl.includes('key='), false);
  assert.equal(capturedUrl.includes('super-secret-value'), false);
  assert.equal(capturedHeaders.get('x-goog-api-key'), 'super-secret-value');
  assert.match(res.result.safety_warning, /NOT verified agronomic/i);
});

test('Worker returns JSON 404 for unknown /api routes and validates place ID format', async () => {
  resetRateLimitsForTests();
  const r1 = await handleApiRequest(new Request('https://mone.example.com/api/v1/does-not-exist'), {});
  assert.equal(r1.status, 404);
  assert.match(r1.headers.get('Content-Type') || '', /application\/json/);

  const r2 = await handleApiRequest(new Request('https://mone.example.com/api/v1/places/not-a-uuid'), {});
  assert.equal(r2.status, 400);
});
