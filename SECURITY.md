# Security Notes — Zayidan Muttaqin Portfolio

This document summarizes the security hardening applied to the codebase
(audit date: 2026-12-29, fixes applied 2027-01-01).

## Fixes applied

### 1. Admin authentication moved server-side (was: hardcoded client password)
- **Before:** the admin password `zayidan-admin-2024` was hardcoded in the
  client JS bundle (`NEXT_PUBLIC_ADMIN_PASSWORD` fallback) and compared
  client-side; the panel was gated only by `?admin=true`.
- **After:** the password lives only in the server environment variable
  `ADMIN_PASSWORD`. Login happens via `POST /api/admin/login`, which verifies
  the password server-side (constant-time comparison, fail-closed when the
  env var is missing) and issues an `httpOnly` + `secure` + `sameSite=lax`
  session cookie (HMAC-signed, 12h expiry). All admin API routes
  (`/api/cms`, `/api/backup`, `/api/analytics/dashboard`,
  `/api/contact-submissions`) verify the session via `src/lib/auth.ts`.
  The `?admin=true` query param is now only a UI hint, not an auth boundary.
- New endpoints: `POST /api/admin/login`, `POST /api/admin/logout`.

### 2. Security headers added (`next.config.ts`)
- `Content-Security-Policy` — `default-src 'self'` with explicit allowlists
  for Google Fonts, Google Maps embeds, and image hosts.
- `Permissions-Policy` — camera, microphone, payment, usb, sensors disabled.
- `Cross-Origin-Opener-Policy: same-origin`,
  `Cross-Origin-Resource-Policy: same-site`.
- Removed the deprecated `X-XSS-Protection` header (replaced by CSP).
- Kept: HSTS (preload), `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy`.

### 3. CORS restricted (was: wildcard `*`)
- API routes now send `Access-Control-Allow-Origin` limited to the site's own
  origin (override with the `ALLOWED_ORIGIN` env var).

### 4. Contact form anti-spam
- Honeypot field (`website`, visually hidden) — submissions with it filled are
  silently accepted but not stored.
- Minimum time-on-form check (rejects sub-2-second instant submits).
- Existing strict rate limiting (10/min per IP) retained.

### 5. Secrets hygiene
- `.env` untracked from git and added to `.gitignore` (the file previously
  only ignored `.env.local` / `.env.*`).
- `.env.example` rewritten with placeholders only (no real secrets).
- **Action required:** rotate `ADMIN_PASSWORD` — the old value
  `zayidan-admin-2024` was exposed in the public JS bundle and git history.
  Set the new value in the hosting environment variables (Vercel dashboard →
  Settings → Environment Variables), never in code.

## Required environment variables (hosting)

| Variable | Required | Purpose |
|---|---|---|
| `ADMIN_PASSWORD` | yes | Admin panel password (server-side only) |
| `ADMIN_SESSION_SECRET` | no | Separate signing secret for session cookies (defaults to ADMIN_PASSWORD) |
| `ALLOWED_ORIGIN` | no | CORS origin for API routes (defaults to the Vercel URL) |
| `DATABASE_URL` / D1 binding | yes | Prisma datasource (backend was returning 500 when unset) |
| `FORMSPREE_ID` | no | Forward contact submissions to Formspree |
| `GEMINI_API_KEY` | no | Gemini AI features |

## Residual risks / notes
- Serverless in-memory rate limiting resets per instance; for high traffic a
  shared store (e.g. Upstash) is recommended.
- The CSP keeps `'unsafe-inline'` for script/style because the Next.js
  runtime and framer-motion rely on inline styles; a nonce-based CSP is the
  stricter future upgrade.
- Old commits still contain the leaked password; rotating it (above) is the
  required mitigation — history rewriting is optional.