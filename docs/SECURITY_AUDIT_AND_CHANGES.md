# mOne — Security Audit, Fixes & Senior Dev Recommendations

Audit baseline: `mOne_Complete_Project_Plan` (v1.0, 30 Dec 2026) + repository commit `e8f18fd`.

## 1. Critical & High Security Issues Fixed in This Branch

| Severity | Issue Found | Location | Fix Applied |
|---|---|---|---|
| **CRITICAL** | Client-side Gemini API key collected via `prompt()`, stored in plaintext `localStorage`, and sent in URL query string (`?key=...`) directly from browser/APK. | `www/app.js` | Removed completely. Cloud AI now routes through `POST /api/v1/scans` on Cloudflare Worker using `env.GEMINI_API_KEY` secret sent strictly via `x-goog-api-key` header. Disabled safely until Worker is deployed (`enableCloudAi: false`). |
| **CRITICAL** | Stored/Reflected/AI-output DOM XSS: LLM JSON responses, API errors, and list strings injected raw via `innerHTML`. | `www/app.js` | Rewrote all rendering using `document.createElement` + `textContent` + URL protocol validation (`isSafeActionUrl`). Zero `innerHTML` anywhere in `www/`. |
| **HIGH** | Missing Content Security Policy (CSP), inline `onclick`/`onchange`/`style` attributes, and missing HTTP security headers. | `www/index.html`, `www/_headers`, `worker/security.js` | Removed all inline handlers and inline styles; added strict CSP (`script-src 'self'`), `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, COOP/CORP. |
| **HIGH** | Service Worker cached **all** GET requests including cross-origin APIs, error responses, and potential future private `/api/*` data; never evicted stale caches. | `www/sw.js` | Hardened `mone-shell-v2`: caches ONLY same-origin `200 OK` static shell files (`res.type === 'basic'`), skips `/api/*` & `/admin*`, cleans stale caches on activate, uses network-first for HTML navigation. |
| **HIGH** | Unvalidated file uploads (`accept="image/*"`, allowed SVG/HTML/huge files), memory leak (unrevoked `ObjectURL`), and **EXIF/GPS metadata leakage** on photo upload. | `www/index.html`, `www/app.js`, `shared/validation.js` | Strict MIME allowlist (`JPEG`/`PNG`/`WebP`), 5 MB raw limit, client-side `<canvas>` resize/re-encode (strips EXIF/GPS & shrinks data for rural networks), server-side magic-byte sniffing rejecting disguised SVG/HTML. |
| **MEDIUM** | Reverse tabnabbing (`target="_blank"` missing `rel="noopener noreferrer"`). | `www/index.html`, `www/app.js` | Added `rel="noopener noreferrer"` on every external link (enforced by CI scanner). |
| **MEDIUM** | `.gitignore` missing Cloudflare secrets (`.dev.vars`, `.wrangler/`) and Android signing keys (`*.jks`, `*.keystore`, `key.properties`, `google-services.json`, `*.apk`). | `.gitignore` | Updated `.gitignore` to protect secrets and signing artifacts; added `.dev.vars.example`. |
| **MEDIUM** | Calculator inputs accepted `NaN`, negative, and unbounded values; CSV exports could trigger spreadsheet formula injection (CWE-1236). | `www/utils.js`, `www/app.js` | Strict positive/non-negative finite validation, explicit formulas/assumptions, user-configurable local Bigha/Katha factor, and formula-injection-safe CSV quoting. |
| **MEDIUM** | CI/Android workflow used broad token scope, no timeout, no concurrency cancellation, no artifact expiry, and zero pre-build security tests. | `.github/workflows/android.yml`, `.github/workflows/ci.yml` | Added `permissions: contents: read`, concurrency cancel, timeouts, 14-day artifact retention, and `npm run check` gate before APK builds. |
| **MEDIUM** | OpenStreetMap iframe leaked visitor IP immediately on opening Contact page and lacked `sandbox` / `referrerpolicy`. | `www/index.html`, `www/app.js` | Converted to click-to-load with `sandbox="allow-scripts allow-same-origin allow-popups"`, `referrerPolicy="no-referrer"`, and offline fallback. |

## 2. Bugs, Accessibility & PDF Plan Alignment Fixed

- Fixed bottom navigation to match PDF Section 4: **Home · Explore · Scan · Farming · Profile** (all secondary modules open cleanly inside the app).
- Replaced non-keyboard-accessible `<div class="card" onclick>` with semantic `<button type="button">` elements + visible `:focus-visible` outlines + 42–46px touch targets + `prefers-reduced-motion` + Light/Dark theme + Large Text mode + English/Hindi toggle.
- Fixed mixed-script typo (`"सowing से harvest तक"` → `"बुवाई (Sowing) से कटाई (Harvest) तक"`).
- Fixed timezone parsing in Weather (`+05:30` IST), added `AbortController` timeout, offline caching, and provider freshness timestamp.
- Added honest status badges (`Draft — unverified pin`, `Backend pending`, `Local draft`, `Estimate only`, `External site`).
- Replaced misleading generic `youtube.com` / `facebook.com` / `instagram.com` links with honest `Link pending` entries.
- Added GPS accuracy display, weak-signal warning (`> 25 m`), and Undo Last Point button.
- Added PWA PNG icons (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`) and upgraded `manifest.webmanifest`.
- Added D1 SQL migrations (`0001_initial_schema.sql` — 19 core entities + `0002_community_tables.sql` — 5 community entities) with `CHECK` constraints, foreign keys, explicit area units, and append-only `audit_logs` triggers.
- Added Cloudflare Worker foundation (`worker/`) with fail-closed Cloudflare Access RS256 JWKS auth, D1 server-side RBAC, CSRF/Origin checks, Turnstile hook, rate limiter, cached weather proxy, and static asset header wrapper.

## 3. PDF Plan Gaps & Senior-Dev Recommendations (Action Items for You)

1. **Unique Android `appId` before Play Store upload:** `capacitor.config.ts` currently uses `com.mone.app` (too generic, likely collides on Google Play). Switch permanently to something you own (e.g. `in.merahi.mone` or `com.sharmajitech.mone`) **before** publishing your first APK/AAB.
2. **Don't build custom password or SMS OTP auth:** SMS OTP invites costly toll-fraud/SMS-pumping attacks in India. For `/admin`, use **Cloudflare Access (Zero Trust) + MFA** (free tier covers up to 50 users). Later for optional Member accounts, prefer Passkeys/WebAuthn or OAuth/email magic links.
3. **Protect Cloud AI from wallet-draining bots:** Because mOne is guest-first, an unprotected `POST /api/v1/scans` endpoint can drain your Gemini quota fast. Keep **Cloudflare Turnstile**, WAF Rate Limiting Rules (cross-isolate), Gemini spend/budget caps, and `ENABLE_CLOUD_AI` kill switch enabled.
4. **R2 media uploads:** When enabling photo uploads for Places/Community later, always store under random UUID keys (never user filenames), re-encode/verify magic bytes, keep bucket **private by default**, and serve user uploads carefully with `X-Content-Type-Options: nosniff`.
5. **Cross-isolate rate limiting:** `worker/security.js` includes an in-isolate limiter as baseline defense-in-depth. In production, add **Cloudflare WAF Rate Limiting Rules** in the Dashboard for `/api/v1/scans` and `/api/v1/search`.
6. **Provider licensing checks before commercializing:**
   - **Open-Meteo** free API tier is **non-commercial only** and requires attribution.
   - **OpenStreetMap** public tile/embed servers prohibit heavy mobile-app traffic; migrate to Mappls / Protomaps / compliant vector tiles before high traffic.
7. **India legal compliance before public launch:** Review against **DPDP Act 2023** (plain Hindi/English consent notice, Grievance Officer details, deletion/export, child-safety if under-18 users), **Copyright** on photos, and **Insecticides Act** liability (never let AI output pesticide dosages).
8. **Scope discipline (beginner-friendly roadmap):**
   - **Ship now (v1.0):** Hardened offline-first PWA/Android (`Explore`, `Calculators`, `Crop Calendar`, `Local Drafts/Expenses`, `Weather`, `Plant Library`).
   - **Next (v1.1):** Connect Cloudflare Worker + D1 + Turnstile + weather cache + `Cloud AI` behind feature flag.
   - **Later (v2.0):** Cloudflare Access Admin console, verified village submissions, optional Member accounts/sync, on-device ML model (tested on 2–3 GB RAM Android phones).
9. **Generate & commit `package-lock.json`:** Run `npm install` once locally so `android.yml` uses reproducible `npm ci` (reduces supply-chain risk).
10. **Separate Admin Console:** Keep any future admin UI on a separate Cloudflare host/route protected by Zero Trust — never bundle admin code into `www/` or the Android APK.
