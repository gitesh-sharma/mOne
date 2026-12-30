# mOne — Merahi Village Digital Companion

Guest-first, offline-first PWA & Android application for Merahi Village (Hasanpura, Siwan, Bihar), deployed independently on Cloudflare so the existing Merahi Village website remains untouched.

## What's Included (Phase 1 Hardened + Phase 2 Backend Foundation)

- **Hardened PWA / Capacitor Android shell (`www/`)**
  - Strict CSP (zero inline JS/CSS, zero `innerHTML`, zero client-side API keys)
  - Hardened Service Worker (`mone-shell-v2`) with same-origin static allowlist & stale-cache eviction
  - Bottom navigation aligned with project plan: **Home · Explore · Scan · Farming · Profile**
  - English / हिन्दी toggle, Light / Dark theme, Large Text accessibility mode
  - EXIF/GPS-stripping client-side photo resize + offline Curated Plant Library fallback
  - Local crop plan drafts, GPS field boundary with accuracy warning & Undo, configurable Bigha/Katha area converter, water/seed/fertilizer calculators, and farm expense notes with formula-injection-safe CSV export
  - Click-to-load OpenStreetMap embed (privacy & offline friendly)
  - Local JSON data export & delete controls
- **Cloudflare Worker backend (`worker/`, `shared/`, `wrangler.toml`)**
  - Server-side Gemini AI adapter (`x-goog-api-key` header, magic-byte check, Turnstile hook, rate limiting, zero default image retention)
  - Cached Open-Meteo weather proxy (fixed Merahi coordinates, SSRF-safe)
  - Parameterized D1 queries (`places`, `plants`, `notices`, `search`)
  - Fail-closed Cloudflare Access RS256 JWKS verification + D1 RBAC + append-only `audit_logs`
- **D1 SQLite migrations (`database/migrations/`)**
  - `0001_initial_schema.sql` — 19 core entities from Appendix A
  - `0002_community_tables.sql` — 5 community/moderation tables from Appendix A

## Local Verification

```bash
npm run check
```

Runs static security scanner, unit & Worker security tests (`node --test`), and SQLite migration/constraint/trigger validation (`python3 tests/db_check.py`).

## Documentation

- [Security Audit, Fixes & Senior Dev Recommendations](docs/SECURITY_AUDIT_AND_CHANGES.md)
- [Cloudflare Connection Guide (Hinglish)](docs/CLOUDFLARE_SETUP_GUIDE.md)

## Android Build

```bash
npm install
npx cap add android
npx cap sync android
npx cap open android
```

**Security rules:** Never commit `.dev.vars`, `.env`, Android keystores (`*.jks`, `*.keystore`, `key.properties`), or any API key. Keep `mOne` on its own Cloudflare hostname — never modify the existing Merahi Village website repository or GitHub Pages settings.