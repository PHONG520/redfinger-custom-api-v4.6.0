# Security checklist — V4.6.0

## Before publishing
- Never commit `.env`, admin tokens, access codes, Supabase service-role keys, session tokens, or database exports.
- `.env` is intentionally excluded from this release. Copy `.env.example` to `.env` only for local development and generate unique secrets.
- In production, `ADMIN_TOKEN` and `ACCESS_CODE` must each be unique random values of at least 32 characters. The server refuses placeholder/short values.
- Put `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Render Environment only. Never place the service-role key in `public/`, GitHub Actions artifacts, or GitHub Pages.
- Configure `CORS_ORIGIN` in Render with the exact origin(s), comma-separated, e.g. `https://USERNAME.github.io`. Do not include a path. Redeploy after changing it.
- Set `public/config.js` `window.API_BASE` to the actual Render service origin before publishing GitHub Pages. The API URL is not a secret.
- Use HTTPS for all public deployments. Rotate any credential that has been pasted into a chat, issue, commit, or public log.

## Included safeguards
- Helmet security headers and restrictive Content Security Policy on the API-served dashboard.
- Exact-origin CORS allowlist; no arbitrary origin reflection.
- Request body size limit, global/API login rate limits, timing-safe secret comparison.
- Expiring random bearer sessions; only SHA-256 session hashes are stored.
- `Cache-Control: no-store` on API responses.
- Admin-only CRUD, expiring/revocable access keys, audit trail, safe CSV formula escaping.
- Supabase RLS enabled in the provided additive schema; server-side service role only.

## Important limitations
- Rate limiting is in-process and resets on restart; use a shared rate-limit store for multi-instance production deployments.
- The memory fallback is temporary and loses records on restart. Confirm `/api/health` reports `database: supabase` and `persistence: persistent` before relying on stored data.
- The `device_limit` field is metadata only. This project does not provision or control real Redfinger devices.
- Do not expose the admin console to the public internet without configuring secrets, CORS, HTTPS, and Supabase appropriately.
