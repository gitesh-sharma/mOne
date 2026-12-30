import { AREA_UNITS, ALLOWED_IMAGE_MIME_TYPES } from './constants.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export function isValidId(value) {
  if (typeof value !== 'string') return false;
  return UUID_RE.test(value) || ULID_RE.test(value);
}

export function isValidCoordinate(lat, lon) {
  if (typeof lat !== 'number' || typeof lon !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

export function isValidAreaUnit(unit) {
  return typeof unit === 'string' && AREA_UNITS.includes(unit);
}

export function sanitizeSearchQuery(raw, maxLen = 80) {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .slice(0, maxLen)
    // Escape SQL LIKE wildcards when used with ESCAPE '\'
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
}

export function pickAllowed(input, allowedKeys) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(input, key)) {
      out[key] = input[key];
    }
  }
  return out;
}

export function truncateText(value, maxLen = 400) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function decodeBase64Strict(b64, maxBytes) {
  if (typeof b64 !== 'string' || !b64.trim()) {
    return { ok: false, error: 'Missing image payload.' };
  }
  const clean = b64.trim();
  // Quick upper-bound check before allocating memory.
  const estimatedBytes = Math.ceil((clean.length * 3) / 4);
  if (estimatedBytes > maxBytes + 64) {
    return { ok: false, error: 'Image exceeds maximum allowed size.' };
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    return { ok: false, error: 'Invalid base64 encoding.' };
  }
  let binary;
  try {
    binary = atob(clean);
  } catch {
    return { ok: false, error: 'Malformed base64 payload.' };
  }
  if (binary.length === 0 || binary.length > maxBytes) {
    return { ok: false, error: 'Decoded image size is out of allowed bounds.' };
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { ok: true, bytes };
}

/*
 * Detects real image type from file magic bytes (never trusts client Content-Type
 * or extension). Blocks SVG, HTML, JS, GIF, and disguised uploads.
 */
export function detectImageMimeFromBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export function isAllowedImageMime(mime) {
  return typeof mime === 'string' && ALLOWED_IMAGE_MIME_TYPES.includes(mime);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
