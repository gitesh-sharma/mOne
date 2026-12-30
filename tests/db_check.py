#!/usr/bin/env python3
"""Validates mOne D1 SQLite migrations, constraints, foreign keys, and append-only audit logs."""
import pathlib
import sqlite3
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
M1 = ROOT / "database" / "migrations" / "0001_initial_schema.sql"
M2 = ROOT / "database" / "migrations" / "0002_community_tables.sql"

EXPECTED_CORE = {
    "users", "user_profiles", "roles", "user_roles", "consent_records",
    "place_categories", "places", "place_photos", "plants", "plant_scans",
    "plant_matches", "farms", "fields", "crop_catalog", "crop_plans",
    "crop_activities", "notifications", "app_settings", "audit_logs",
}
EXPECTED_COMMUNITY = {
    "announcements", "events", "issue_reports", "submissions", "moderation_actions",
}

conn = sqlite3.connect(":memory:")
conn.execute("PRAGMA foreign_keys = ON;")

conn.executescript(M1.read_text(encoding="utf-8"))
conn.executescript(M2.read_text(encoding="utf-8"))

tables = {
    row[0]
    for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
}
missing = (EXPECTED_CORE | EXPECTED_COMMUNITY) - tables
if missing:
    print(f"Missing tables: {sorted(missing)}", file=sys.stderr)
    sys.exit(1)

# Seed check
role_count = conn.execute("SELECT COUNT(*) FROM roles").fetchone()[0]
assert role_count == 7, f"Expected 7 seeded roles, got {role_count}"

# Foreign key & CHECK constraint checks
conn.execute(
    "INSERT INTO place_categories (id, slug, name_en) VALUES ('cat-1', 'worship', 'Worship')"
)

# Reject invalid latitude
try:
    conn.execute(
        "INSERT INTO places (id, category_id, name, description, latitude, longitude, source_note) "
        "VALUES ('p-bad', 'cat-1', 'Bad', 'Desc', 95.0, 84.4, 'test')"
    )
    raise AssertionError("Expected latitude CHECK failure")
except sqlite3.IntegrityError:
    pass

# Reject verified coordinates when lat/lon missing
try:
    conn.execute(
        "INSERT INTO places (id, category_id, name, description, coordinates_verified, source_note) "
        "VALUES ('p-bad2', 'cat-1', 'Bad2', 'Desc', 1, 'test')"
    )
    raise AssertionError("Expected coordinates_verified CHECK failure")
except sqlite3.IntegrityError:
    pass

# Reject invalid field area unit
conn.execute("INSERT INTO users (id, email) VALUES ('u-1', 'admin@example.com')")
conn.execute("INSERT INTO farms (id, owner_user_id, name) VALUES ('f-1', 'u-1', 'Test Farm')")
try:
    conn.execute(
        "INSERT INTO fields (id, farm_id, name, area_value, area_unit) "
        "VALUES ('fld-bad', 'f-1', 'Plot', 1.0, 'unknown_unit')"
    )
    raise AssertionError("Expected area_unit CHECK failure")
except sqlite3.IntegrityError:
    pass

# Audit log must be append-only
conn.execute(
    "INSERT INTO audit_logs (id, actor_user_id, actor_role, action, entity_type, summary) "
    "VALUES ('a-1', 'u-1', 'admin', 'place.approve', 'place', 'Approved test')"
)
try:
    conn.execute("UPDATE audit_logs SET summary = 'tampered' WHERE id = 'a-1'")
    raise AssertionError("Expected audit_logs UPDATE trigger abort")
except sqlite3.IntegrityError:
    pass

try:
    conn.execute("DELETE FROM audit_logs WHERE id = 'a-1'")
    raise AssertionError("Expected audit_logs DELETE trigger abort")
except sqlite3.IntegrityError:
    pass

# Re-applying migrations must be idempotent
conn.executescript(M1.read_text(encoding="utf-8"))
conn.executescript(M2.read_text(encoding="utf-8"))

print(f"SQL validation PASSED ({len(EXPECTED_CORE)} core + {len(EXPECTED_COMMUNITY)} community tables, constraints & append-only triggers verified).")
