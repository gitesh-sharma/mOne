export const ROLES = Object.freeze([
  'guest',
  'member',
  'contributor',
  'editor',
  'moderator',
  'admin',
  'super_admin'
]);

export const ROLE_RANK = Object.freeze({
  guest: 0,
  member: 1,
  contributor: 2,
  editor: 3,
  moderator: 3,
  admin: 4,
  super_admin: 5
});

export const AREA_UNITS = Object.freeze([
  'sqm',
  'sqft',
  'acre',
  'hectare',
  'bigha',
  'katha'
]);

export const ALLOWED_IMAGE_MIME_TYPES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp'
]);

export const MERAHI_COORDS = Object.freeze({
  lat: 26.0720443,
  lon: 84.4041343,
  timezone: 'Asia/Kolkata'
});

export const ERROR_CODES = Object.freeze({
  BAD_REQUEST: 'BAD_REQUEST',
  CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  UNSUPPORTED_MEDIA: 'UNSUPPORTED_MEDIA',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  RATE_LIMITED: 'RATE_LIMITED',
  FEATURE_DISABLED: 'FEATURE_DISABLED',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR'
});
