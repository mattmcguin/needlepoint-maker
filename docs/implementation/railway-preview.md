# Needlepoint Maker hosting and private analytics

Railway serves https://needlepointmaker.com. Vercel manages DNS and registration. GitHub `main` is the deployment source for the frontend and API. The legacy trial branch targets retired resources.

## Cutover status

The first attempt was rolled back while the certificate was pending. On January 1, 2027 at 16:11:50 UTC, the Vercel apex ALIAS was restored to `bed865nz.up.railway.app`. Railway issued a Let's Encrypt certificate and HTTPS passed at 16:42:54 UTC. Some visitors may have received certificate warnings during the transition. All 27 public files matched the release. The editor, saved progress, CSV export, dashboard sign-in, comparison view and logout passed on the custom domain.

Keep [the Vercel frontend](https://needlepoint-conversion.vercel.app/) available for rollback through at least January 3, 2027 at 16:43 UTC. Review health before retirement. The Vercel project may report an invalid configuration because the apex is intentionally routed elsewhere. Do not apply Vercel’s suggested DNS fix during normal Railway operation.

## Services

- `needlepoint-api` runs product ingestion and the private dashboard on Railway. The existing database is `Postgres`. The static login at https://needlepointmaker.com/analytics fetches its protected HTML, scripts and data from https://api.needlepointmaker.com/analytics/ using a host-only, Secure, HttpOnly, SameSite=Strict session cookie. Only the exact website origin can sign in. Sessions survive API restarts and expire eight hours after sign-in. Logging out revokes the current session. Changing `DASHBOARD_PASSWORD` invalidates cookies issued under the previous password. Never put it in client code or logs.
- `needlepoint-web` runs the [production website](https://needlepoint-web-production.up.railway.app/). The generated hostname now serves the production files. Its analytics login navigates to the canonical domain. Use isolated test storage and block event writes in browser tests.
- The trial ended early at the owner's request. The separate insights service and PreviewDB were retired. The detached preview volume `postgres-volume-2aLL` is retained for recovery. Production Postgres uses `postgres-volume`. Preview events were test data and were excluded from production reports.

## Reporting

The API uses its existing `DATABASE_URL` connection for `dashboard_sessions`. PostgreSQL stores a keyed digest of each session token and its expiration time. The API checks expiration on every protected request and removes expired rows on the next successful login.

The dashboard uses `HISTORY_DATABASE_URL` with the dedicated `needlepoint_dashboard` role, a single connection and read-only transactions. It reads the masked event view, imported Vercel totals and archived trial samples. Keep the product database connection separate. Never give this role write access. The one-time SQL in `backend/ops/reporting-reader.sql` and `backend/ops/reporting-archive.sql` is already applied. Update the view's path allowlist for new public routes.

The event history starts August 30, 2026 and follows the 365-day retention policy. Richer audience fields started December 31 at 23:11 UTC. One production verification view used campaign source `release_check`. OS version labels follow what the browser reports. Windows 10 and 11 share a reporting group. Earlier unrecorded fields cannot be reconstructed.

Production history includes comparisons for complete matched UTC days. The Vercel series is a snapshot. To add missing days, run `node scripts/sync-vercel.mjs` from an authorized Mac with both CLIs authenticated. It reads the preceding 30 complete UTC days and inserts only missing daily totals via Railway SSH. No Vercel credential is stored in the service. The trial archive holds 18 hourly samples of overlapping 24-hour totals. Do not sum these samples. The separate sampler has stopped.

## Automatic frontend deployments

Railway’s `needlepoint-web` Website tracks `mattmcguin/needlepoint-maker` on `main` at the repository root. Railway runs `npm run build` using Railpack. The build runs the frontend tests and packages the production files. A failure stops publication. The service variable `RAILPACK_SPA_OUTPUT_DIR=dist` selects the static output. The root `Staticfile` disables index fallback so unknown paths serve the custom 404. There is no start command or GitHub Actions deployment secret.

The Website watches root HTML, CSS and JS, the public page and image directories, robots.txt, sitemap.xml, vercel.json, Staticfile, the root package files, tests and scripts/build-site.mjs. Add new asset files to the builder and update the Website watch paths for new top-level directories. Backend-only pushes are handled by the separate API service. Documentation-only changes skip the Railway frontend build.

Use a clean checkout with no existing `dist/`. Run `npm ci` and `npm run build` to reproduce the release. After a push, compare the Railway deployment commit with GitHub and run `node scripts/check-railway-edge.mjs` against that same build. Only `dist/` should be published. Vercel's fallback excludes the Railway package files and Staticfile.

## Production verification

Run in a clean checkout of this release. The network check uses public endpoints and an authenticated reporting session. It does not send page views or write event data.

```sh
node --test tests/*.test.cjs
(cd backend && npm run check)
railway run --no-local -p 4a692c27-6032-403d-bad5-2b148d7ccdbb -e production -s needlepoint-api -- node scripts/check-railway.mjs --cutover
```

## Production deployment and rollback

Build from this release or a checkout containing these scripts with an empty or absent `dist/`. Run `node scripts/build-site.mjs --production`. Check the generated privacy notice, analytics settings, sitemap and login rewrite. The default build without the flag is an isolated preview with indexing, event collection and feedback disabled. Never upload the default build to production.

For manual recovery only, use a Railway CLI with Website support to ship the verified public files.

```sh
railway up dist --website --path-as-root --no-gitignore -p 4a692c27-6032-403d-bad5-2b148d7ccdbb -e production -s needlepoint-web
```

The production origin stays https://needlepointmaker.com so projects in browser storage and the API origin allowlist continue to work. The Railway build strips Vercel Web Analytics, updates the notice and serves the private login through `_redirects`. The Vercel source keeps its original hosting notice, analytics and login rewrite for rollback.

After building, run `node scripts/check-railway-edge.mjs`. It resolves Railway’s assigned target directly, validates HTTPS for the apex, and compares the remote bytes against the build without touching DNS. Check that the assigned target and deployment are still current. A successful request to the generated hostname alone is insufficient.

The custom Vercel apex ALIAS `rec_e5cc0c7de7ac075a5f78f630` points to `bed865nz.up.railway.app` with a 60-second TTL. Keep the Railway verification TXT, system ALIAS, API and wildcard records unchanged. The automatic Vercel route had a public TTL of up to 1800 seconds even though the zone listing showed 60.

Before a rollback, confirm that the Vercel project `needlepoint-conversion` still serves the apex over HTTPS and that its system ALIAS is present (originally `82396f62003f4c77.vercel-dns-016.com`). Verify the custom ALIAS against the current zone and remove only that override using its saved ID. Omit `--cutover` from the integrated check when verifying Vercel. Confirm DNS, TLS, homepage, saved projects and dashboard login after propagation. Keep Railway serving during cache expiry. Never delete the zone or transfer the registration.
