# Cloudflare Connection Guide (Beginner-Friendly, Hinglish)

> **Golden Rule:** Apna existing **Merahi Village GitHub Pages website** bilkul touch mat karna! `mOne` ko hamesha ek alag Worker name (`mone-app-preview` / `mone-app-prod`) aur alag hostname (`*.workers.dev` ya `mone.yourdomain.com`) par deploy karo.

> **Security Warning:** Chat me kabhi bhi Cloudflare API Token, Gemini API Key, ya Turnstile Secret paste mat karna. Ye sab sirf `npx wrangler secret put` command ya Cloudflare Dashboard ke **Secrets** section me dalo.

---

## Step 1: Cloudflare account & Wrangler login (Free plan kaafi hai)

1. Free account banao: https://dash.cloudflare.com/sign-up
2. Apne computer me repo folder kholo aur run karo:

```bash
npm install
npx wrangler login
```

Browser khulega → **Allow** dabao → terminal login ho jayega.

---

## Step 2: D1 Database aur R2 Bucket banao

```bash
# Preview environment
npx wrangler d1 create mone-db-preview
npx wrangler r2 bucket create mone-media-preview

# Production environment (jab launch ready ho)
npx wrangler d1 create mone-db-prod
npx wrangler r2 bucket create mone-media-prod
```

Command output me jo `database_id` mile, usse `wrangler.toml` ke `[env.preview]` aur `[env.production]` blocks me uncomment karke paste karo.

---

## Step 3: D1 SQL Migrations apply karo

```bash
# Local test database
npm run db:migrate:local

# Preview Cloudflare database
npm run db:migrate:preview

# Production database (review ke baad)
npm run db:migrate:prod
```

---

## Step 4: Secrets securely set karo (Source code me kabhi nahi!)

```bash
# Preview secrets
npx wrangler secret put GEMINI_API_KEY --env preview
npx wrangler secret put TURNSTILE_SECRET_KEY --env preview

# Local testing ke liye sirf .dev.vars copy karo (already gitignored!)
cp .dev.vars.example .dev.vars
```

Local test chalane ke liye:

```bash
npm run dev:worker
```

Phir browser me check karo: `http://localhost:8787/api/v1/health`

---

## Step 5: Preview deploy karo aur frontend connect karo

```bash
npm run deploy:preview
```

Deploy ke baad jo URL mile (e.g. `https://mone-app-preview.<subdomain>.workers.dev`):
1. `wrangler.toml` ke `ALLOWED_ORIGINS` me exact URL update karo (no trailing slash).
2. Browser me open karke PWA + Weather (`/api/v1/weather`) test karo.
3. **Android APK ke liye** `www/config.js` me `apiBaseUrl` set karo:
   ```js
   apiBaseUrl: 'https://mone-app-prod.YOUR_DOMAIN.com'
   ```
4. **Cloud AI enable karne se PEHLE** ye 3 cheezein zaroor laga dena:
   - Google AI Studio / Cloud Console me **hard daily budget / quota limit**
   - Cloudflare Dashboard → **Turnstile** widget (bot protection) + `ENABLE_TURNSTILE = "true"`
   - Cloudflare Dashboard → **Security → WAF → Rate limiting rules** (`/api/v1/scans` par per-IP limit)
   Phir hi `ENABLE_CLOUD_AI = "true"` aur `www/config.js` me `enableCloudAi: true` karo.

---

## Step 6: Admin API protection (Cloudflare Zero Trust Access — Free up to 50 users)

Custom admin password system banane se 10× safer:
1. Cloudflare Dashboard → **Zero Trust → Access → Applications → Add an application (Self-hosted)**.
2. Protect path: `mone.YOUR_DOMAIN.com/api/v1/admin/*` (and future `/admin/*`).
3. Policy: sirf apna verified email allow karo + **MFA / One-time PIN / Google SSO**.
4. **Team domain** (`xxxx.cloudflareaccess.com`) aur **Application Audience (AUD) Tag** copy karo.
5. `wrangler.toml` me `CF_ACCESS_TEAM_DOMAIN` aur `CF_ACCESS_AUD` set karo (ya secret/vars), D1 `users` + `user_roles` table me apna email `super_admin` insert karo, phir hi `ENABLE_ADMIN_API = "true"` karo.

---

## Step 7: D1 Backups & Rollback

- Cloudflare D1 me **Time Travel** built-in hota hai (point-in-time recovery):
  ```bash
  npx wrangler d1 time-travel info mone-db-prod
  ```
- Production release se pehle SQL export backup rakhna:
  ```bash
  npx wrangler d1 export mone-db-prod --remote --output backup.sql
  ```
  *(Backup file ko git me commit mat karna — usme user data ho sakta hai!)*
