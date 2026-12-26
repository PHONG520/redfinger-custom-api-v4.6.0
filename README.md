# Redfinger Custom API V4.7.1 — Security Hardened

Independent API starter with a red-and-gold security-themed admin dashboard, expiring hashed sessions, audit events, metadata CRUD and optional Supabase persistence. This project **does not connect to or control real Redfinger cloud phones**.

## Compatible API routes

- `GET /api/health` — health plus database/persistence status (503 if configured Supabase is unavailable)
- `GET /api/system` — service features/version
- `POST /api/login` with `{ "code": "..." }` — compatible user code login, returns Bearer token
- `GET /api/verify` — bearer session validation
- `GET /api/devices` — metadata list for a valid session
- `POST /api/admin/devices` — compatible legacy admin route using `x-admin-token`

## Added routes

- `POST /api/admin/login` with `{ "token": "ADMIN_TOKEN" }` — creates an expiring admin session
- `POST /api/logout` — revoke current session
- `GET /api/admin/overview` — summary metrics
- `GET /api/admin/devices`, `POST /api/admin/dashboard/devices`, `DELETE /api/admin/devices/:id`
- `GET /api/admin/sessions` — non-secret session metadata
- `GET /api/admin/audit` — recent audit trail
- `GET /` — API information JSON; open `/index.html` for the dashboard

## Deploy: GitHub + Render + Supabase

1. Upload the project files to a GitHub repository on branch `main`. Do not commit `.env` or secret keys. The included `.github/workflows/pages.yml` publishes the `public/` dashboard to GitHub Pages; enable Pages with GitHub Actions if prompted.
2. In Supabase SQL Editor, review and run `supabase/schema.sql`. It only creates/adds these API tables; it does not drop tables. If the project already has tables with these names, inspect them first.
3. In Supabase project settings, copy the Project URL and **service_role** key. Add both as Render environment variables `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The service-role key belongs on the server only; never add it to GitHub or dashboard JavaScript.
4. In Render, create a Blueprint from the repository. Set `ACCESS_CODE` and a long random `ADMIN_TOKEN` in Render Environment. Set `CORS_ORIGIN` to your exact GitHub Pages origin (for example `https://USERNAME.github.io`); for a custom domain, add that origin too, comma-separated.
5. Deploy. Check `/api/health`; require `database: "supabase"` and `persistence: "persistent"` before relying on durable storage. Visit `/index.html` on the Render URL for the dashboard.
6. For GitHub Pages, edit `public/config.js` and set `window.API_BASE` to the Render service origin (no trailing slash), commit the change, and wait for the Pages workflow. Set Render `CORS_ORIGIN` to the exact published Pages origin. The dashboard is also served at the Render service `/index.html` for same-origin use. Do not put secrets in GitHub Pages.

## Security and storage notes

- Sessions store SHA-256 token hashes in Supabase, expire after `SESSION_TTL_SECONDS` (default 24 hours), and can be revoked with `/api/logout`.
- Legacy `x-admin-token` route remains for compatibility. Prefer the admin login route and expiring Bearer session for dashboard use.
- When Supabase variables are absent, the app intentionally falls back to memory to keep the starter runnable. Memory data is ephemeral; the dashboard warns about it. Configure Supabase for durable storage.
- Supabase service role bypasses RLS, so protect it as a server secret. Do not grant anonymous client access to these tables.
- Render free instances may sleep. Persistent DB records survive restarts; in-memory fallback records do not.
- Device entries are metadata only, not cloud-phone provisioning.

## Local check

- Node.js 20+
- `npm install`
- Set `ACCESS_CODE` and `ADMIN_TOKEN` (and Supabase variables if using persistence)
- `npm start`
- `npm run check`


### Admin-issued access keys (V4.3)
Admins can create access keys with a duration from 1 to 87,600 hours and a device-limit metadata value from 0 to 100,000 (0 means unlimited metadata allowance). Keys are hashed in storage and the raw key is displayed only once. They are accepted by the existing `POST /api/login` endpoint as the `code` value. Device limits are metadata only; this independent API does not register or control real Redfinger devices. Apply the additive `supabase/schema.sql` changes before enabling persistent key storage.


## V4.5 Admin Console additions
- API health and persistence status indicator in the dashboard.
- Active session metadata table (never displays session tokens or hashes).
- Device metadata search and periodic refresh every 60 seconds while the dashboard is visible.
- Audit CSV export protects spreadsheet formula-leading values.
- Visual refinements for mobile layouts and status states.
- Session listing is informational; no remote device control or real Redfinger integration is implemented.


## Local trial mode (V4.5.1)
1. Install Node.js 20 or newer.
2. Extract this ZIP, open a terminal in the `rf-upgrade` folder, and run `npm install`.
3. Run `npm start`, then open `http://localhost:3000/index.html`.
4. The local `.env` contains randomly generated trial credentials. Use `ADMIN_TOKEN` from that file for Admin login. Use `ACCESS_CODE` for user login.
5. This trial uses in-memory storage because Supabase is not configured. Test records are lost when the server restarts.
6. The `.env` is excluded by `.gitignore`. Before pushing to GitHub, keep `.env` out of Git and upload only `.env.example`; rotate credentials before any public deployment.


## Fix for CORS_FORBIDDEN
- If the dashboard and API are both opened from the same Render service, redeploy this version; same-origin requests are now accepted automatically.
- If the dashboard is hosted on GitHub Pages, set Render environment variable `CORS_ORIGIN` to the exact origin only, such as `https://yourname.github.io` (no path and no trailing slash). For a project page hosted at `https://yourname.github.io/project-name/`, the origin is still `https://yourname.github.io`.
- If you changed `CORS_ORIGIN` in Render, trigger a new deploy/restart after saving.
- Keep `ADMIN_TOKEN` secret and rotate it if it was shared publicly.


## V4.7.1 final security pass
- Removed the local `.env` from the distributable ZIP so trial credentials are not uploaded to GitHub.
- Production refuses missing, placeholder, or shorter-than-32-character admin/user secrets.
- Added no-store headers to API responses, request IDs, clearer rate-limit responses, and a documented deployment security checklist.
- Admin login disables the submit button while authenticating and clears the token field after a failed attempt.
- Run `npm run check` before deployment.
- Read `SECURITY.md` before publishing. This package has not been deployed against your actual Render/Supabase environment; configure and verify it there.


### GitHub Pages API URL configuration

On GitHub Pages, open the dashboard and enter your Render service root URL in **Địa chỉ API Render**, for example `https://your-service.onrender.com`, then click **Lưu địa chỉ API**. The URL is stored in that browser only; it contains no secret. You may also set `window.API_BASE` in `public/config.js` before publishing. Keep `CORS_ORIGIN` on Render set to `https://phong520.github.io`.


## V4.7.1 — Key Management Edition

The admin dashboard is now focused on access-key management only: create keys, search/filter by status, export key metadata as CSV, revoke keys, and view key status summaries. Raw keys are shown only once at creation; CSV exports never contain raw keys or key hashes. The API remains independent metadata software and does not connect to or control third-party cloud phones.
