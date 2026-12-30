-- mOne D1 Migration 0001: Initial schema (Appendix A — 19 core entities)
-- Rules:
--   * UUID/ULID TEXT primary keys (no sequential integer IDs exposed to clients)
--   * UTC ISO-8601 timestamps
--   * Explicit units for all area values
--   * Nullable coordinates with range checks (never fabricate pins)
--   * Append-only audit_logs enforced with SQLite triggers

PRAGMA foreign_keys = ON;

-- 1. users
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  phone_e164 TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  auth_provider TEXT NOT NULL DEFAULT 'cloudflare_access' CHECK (auth_provider IN ('cloudflare_access', 'passkey', 'email_magic', 'phone_otp')),
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  deleted_at TEXT,
  CHECK (email IS NOT NULL OR phone_e164 IS NOT NULL)
);

-- 2. user_profiles
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
  preferred_lang TEXT NOT NULL DEFAULT 'en' CHECK (preferred_lang IN ('en', 'hi')),
  village_name TEXT DEFAULT 'Merahi',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 3. roles
CREATE TABLE IF NOT EXISTS roles (
  code TEXT PRIMARY KEY CHECK (code IN ('guest', 'member', 'contributor', 'editor', 'moderator', 'admin', 'super_admin')),
  rank INTEGER NOT NULL CHECK (rank >= 0),
  description TEXT NOT NULL
);

INSERT OR IGNORE INTO roles (code, rank, description) VALUES
  ('guest', 0, 'Read public content, local tools and local drafts'),
  ('member', 1, 'Synced profile, saved content and own farm data'),
  ('contributor', 2, 'Submit place edits, plant corrections and reports for review'),
  ('editor', 3, 'Review and publish approved content within assigned areas'),
  ('moderator', 3, 'Review reports, hide abuse and manage moderation queue'),
  ('admin', 4, 'Manage roles, settings, content and operational controls'),
  ('super_admin', 5, 'Manage admin access and sensitive platform configuration');

-- 4. user_roles
CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL REFERENCES roles(code) ON DELETE RESTRICT,
  granted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  granted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (user_id, role_code)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles(role_code);

-- 5. consent_records
CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  consent_type TEXT NOT NULL CHECK (consent_type IN ('cloud_ai_scan', 'account_sync', 'location', 'notifications', 'privacy_notice')),
  policy_version TEXT NOT NULL,
  granted INTEGER NOT NULL CHECK (granted IN (0, 1)),
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_consent_user_type ON consent_records(user_id, consent_type, recorded_at);

-- 6. place_categories
CREATE TABLE IF NOT EXISTS place_categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_hi TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 7. places
CREATE TABLE IF NOT EXISTS places (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES place_categories(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  name_hi TEXT,
  description TEXT NOT NULL,
  locality TEXT,
  contact_phone TEXT,
  opening_hours TEXT,
  latitude REAL CHECK (latitude IS NULL OR (latitude BETWEEN -90 AND 90)),
  longitude REAL CHECK (longitude IS NULL OR (longitude BETWEEN -180 AND 180)),
  coordinates_verified INTEGER NOT NULL DEFAULT 0 CHECK (coordinates_verified IN (0, 1)),
  source_note TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'draft' CHECK (verification_status IN ('draft', 'pending_review', 'verified', 'archived')),
  last_verified_at TEXT,
  verified_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  deleted_at TEXT,
  CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL)),
  CHECK (coordinates_verified = 0 OR (latitude IS NOT NULL AND longitude IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_places_category_status ON places(category_id, verification_status);
CREATE INDEX IF NOT EXISTS idx_places_name ON places(name);

-- 8. place_photos (R2 object keys only; never binary blobs)
CREATE TABLE IF NOT EXISTS place_photos (
  id TEXT PRIMARY KEY,
  place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  r2_object_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  rights_note TEXT NOT NULL,
  is_public_approved INTEGER NOT NULL DEFAULT 0 CHECK (is_public_approved IN (0, 1)),
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_place_photos_place ON place_photos(place_id, is_public_approved);

-- 9. plants
CREATE TABLE IF NOT EXISTS plants (
  id TEXT PRIMARY KEY,
  common_name_en TEXT NOT NULL,
  common_name_hi TEXT,
  scientific_name TEXT,
  family TEXT,
  identification_notes TEXT NOT NULL,
  care_notes TEXT,
  safety_caveats TEXT NOT NULL,
  source_citation TEXT NOT NULL,
  regional_applicability TEXT DEFAULT 'Siwan / Bihar',
  verification_status TEXT NOT NULL DEFAULT 'draft' CHECK (verification_status IN ('draft', 'reviewed', 'archived')),
  last_reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_plants_status_name ON plants(verification_status, common_name_en);

-- 10. plant_scans (metadata only by default; no image retention unless user opts in)
CREATE TABLE IF NOT EXISTS plant_scans (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  mode TEXT NOT NULL CHECK (mode IN ('cloud', 'offline', 'manual_fallback')),
  provider_name TEXT,
  model_version TEXT,
  saved_r2_object_key TEXT UNIQUE,
  consent_accepted INTEGER NOT NULL CHECK (consent_accepted IN (0, 1)),
  outcome_status TEXT NOT NULL CHECK (outcome_status IN ('matched', 'uncertain', 'unable_to_identify', 'error')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_plant_scans_user_created ON plant_scans(user_id, created_at);

-- 11. plant_matches
CREATE TABLE IF NOT EXISTS plant_matches (
  id TEXT PRIMARY KEY,
  scan_id TEXT NOT NULL REFERENCES plant_scans(id) ON DELETE CASCADE,
  plant_id TEXT REFERENCES plants(id) ON DELETE SET NULL,
  rank_order INTEGER NOT NULL CHECK (rank_order >= 1),
  predicted_label TEXT NOT NULL,
  confidence_label TEXT NOT NULL,
  confidence_score REAL CHECK (confidence_score IS NULL OR (confidence_score BETWEEN 0 AND 1)),
  lookalike_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_plant_matches_scan ON plant_matches(scan_id, rank_order);

-- 12. farms
CREATE TABLE IF NOT EXISTS farms (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  village_name TEXT NOT NULL DEFAULT 'Merahi',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_farms_owner ON farms(owner_user_id, deleted_at);

-- 13. fields (explicit area unit required!)
CREATE TABLE IF NOT EXISTS fields (
  id TEXT PRIMARY KEY,
  farm_id TEXT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  area_value REAL NOT NULL CHECK (area_value > 0),
  area_unit TEXT NOT NULL CHECK (area_unit IN ('sqm', 'sqft', 'acre', 'hectare', 'bigha', 'katha')),
  soil_notes TEXT,
  irrigation_source TEXT,
  boundary_geojson TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_fields_farm ON fields(farm_id, deleted_at);

-- 14. crop_catalog
CREATE TABLE IF NOT EXISTS crop_catalog (
  id TEXT PRIMARY KEY,
  common_name_en TEXT NOT NULL,
  common_name_hi TEXT,
  season TEXT NOT NULL CHECK (season IN ('kharif', 'rabi', 'zaid', 'perennial')),
  typical_duration_days INTEGER CHECK (typical_duration_days IS NULL OR typical_duration_days > 0),
  guidance_summary TEXT NOT NULL,
  source_citation TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'draft' CHECK (verification_status IN ('draft', 'verified', 'archived')),
  last_verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 15. crop_plans
CREATE TABLE IF NOT EXISTS crop_plans (
  id TEXT PRIMARY KEY,
  field_id TEXT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
  crop_id TEXT REFERENCES crop_catalog(id) ON DELETE SET NULL,
  crop_label TEXT NOT NULL,
  season TEXT NOT NULL CHECK (season IN ('kharif', 'rabi', 'zaid', 'perennial')),
  sowing_date TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'harvested', 'archived')),
  harvest_estimate_note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_crop_plans_field ON crop_plans(field_id, status);

-- 16. crop_activities
CREATE TABLE IF NOT EXISTS crop_activities (
  id TEXT PRIMARY KEY,
  crop_plan_id TEXT NOT NULL REFERENCES crop_plans(id) ON DELETE CASCADE,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('preparation', 'sowing', 'irrigation', 'nutrient', 'pest_watch', 'harvest', 'expense', 'note')),
  title TEXT NOT NULL,
  due_date TEXT,
  completed_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_crop_activities_plan_due ON crop_activities(crop_plan_id, due_date);

-- 17. notifications
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'local', 'push')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'read')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  sent_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_status ON notifications(user_id, status);

-- 18. app_settings
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

INSERT OR IGNORE INTO app_settings (key, value, description) VALUES
  ('enable_cloud_ai', 'false', 'Kill switch for Cloud AI plant scanning'),
  ('enable_public_submissions', 'false', 'Kill switch for community submissions'),
  ('maintenance_mode', 'false', 'Graceful maintenance indicator');

-- 19. audit_logs (immutable / append-only)
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  summary TEXT NOT NULL,
  request_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only and cannot be updated');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only and cannot be deleted');
END;
