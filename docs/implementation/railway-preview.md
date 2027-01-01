# Needlepoint Maker hosting and private analytics

As of January 1, 2027, Vercel serves https://needlepointmaker.com and manages DNS and registration. Keep Vercel live. The production candidate is installed on Railway. The legacy trial branch targets retired resources.

## Cutover status

At 16:00 UTC the apex ALIAS pointed to Railway. The ownership TXT was verified and public DNS returned Railway’s edge, but TLS still presented the wildcard certificate for the generated Railway domain. At 16:06 UTC the override was removed. Vercel served HTTPS again. All original records remain in place along with the new ownership TXT. A routing warning for the apex in Railway is expected during the hold.

Do not retry the DNS switch until the Railway edge passes HTTPS for the exact production hostname. Railway normally provisions TLS after the domain points there. If the certificate remains pending, check with Railway about pre-provisioning before attempting another switch. Keep Vercel serving for at least 48 hours after a successful switch. The rollback window has not started.

## Services

- `needlepoint-api` runs product ingestion and the private dashboard on Railway. The existing database is `Postgres`. The static login at https://needlepointmaker.com/analytics fetches its protected HTML, scripts and data from https://api.needlepointmaker.com/analytics/ using a host-only, Secure, HttpOnly, SameSite=Strict session cookie. Only the exact website origin can sign in. Sessions end after eight hours, on logout or when the API restarts. Use the existing password in `DASHBOARD_PASSWORD` on the API service. Never put it in client code or logs.
- `needlepoint-web` runs the [production candidate](https://needlepoint-web-production.up.railway.app/). The generated hostname now serves the production files. Its analytics login navigates to the canonical domain. Use isolated test storage and block event writes in browser tests.
- The trial ended early at the owner's request. The separate insights service and PreviewDB were retired. The detached preview volume `postgres-volume-2aLL` is retained for recovery. Production Postgres uses `postgres-volume`. Preview events were test data and were excluded from production reports.

## Reporting

The dashboard uses `HISTORY_DATABASE_URL` with the dedicated `needlepoint_dashboard` role, a single connection and read-only transactions. It reads the masked event view, imported Vercel totals and archived trial samples. Keep the product database connection separate. Never give this role write access. The one-time SQL in `backend/ops/reporting-reader.sql` and `backend/ops/reporting-archive.sql` is already applied. Update the view's path allowlist for new public routes.

The event history starts August 30, 2026 and follows the 365-day retention policy. Richer audience fields started December 31 at 23:11 UTC. One production verification view used campaign source `release_check`. OS version labels follow what the browser reports. Windows 10 and 11 share a reporting group. Earlier unrecorded fields cannot be reconstructed.

Production history includes comparisons for complete matched UTC days. The Vercel series is a snapshot. To add missing days, run `node scripts/sync-vercel.mjs` from an authorized Mac with both CLIs authenticated. It reads the preceding 30 complete UTC days and inserts only missing daily totals via Railway SSH. No Vercel credential is stored in the service. The trial archive holds 18 hourly samples of overlapping 24-hour totals. Do not sum these samples. The separate sampler has stopped.

## Verification before any future cutover

Run in a clean checkout of this release. The network check uses public endpoints and an authenticated reporting session. It does not send page views or write event data.

```sh
node --test tests/*.test.cjs
(cd backend && npm run check)
railway run --no-local -p 4a692c27-6032-403d-bad5-2b148d7ccdbb -e production -s needlepoint-api -- node scripts/check-railway.mjs
```

## Production deployment and rollback

Build in a clean main checkout with an empty or absent `dist/`. Run `node scripts/build-site.mjs --production`. Check the generated privacy notice, analytics settings, sitemap and login rewrite. The default build without the flag is an isolated preview with indexing, event collection and feedback disabled. Never upload the default build to production.

Use a Railway CLI with Website support to ship only the public files.

```sh
railway up dist --website --path-as-root --no-gitignore -p 4a692c27-6032-403d-bad5-2b148d7ccdbb -e production -s needlepoint-web
```

The production origin stays https://needlepointmaker.com so projects in browser storage and the API origin allowlist continue to work. The Railway build strips Vercel Web Analytics, updates the notice and serves the private login through `_redirects`. The Vercel source keeps its original hosting notice, analytics and login rewrite for rollback.

After building, run `node scripts/check-railway-edge.mjs`. It resolves Railway’s assigned target directly, validates HTTPS for the apex, and compares the remote bytes against the build without touching DNS. Check that the assigned target and deployment are still current. A successful request to the generated hostname alone is insufficient.

Only after the edge passes, the production builds match and the Vercel fallback works, use a Vercel apex ALIAS to `bed865nz.up.railway.app` with a 60-second TTL. Keep the existing Railway verification TXT, system ALIAS, API and wildcard records unchanged. Save the new record ID. Check multiple public DNS resolvers and the actual website, then run the integrated check above with `--cutover` after propagation. Test dashboard login, conversion, saved progress, downloads and production analytics. The Vercel system route had a public TTL of up to 1800 seconds even though the zone listing showed 60.

Before a rollback, confirm that the Vercel project `needlepoint-conversion` still serves the apex over HTTPS and that its system ALIAS is present (originally `82396f62003f4c77.vercel-dns-016.com`). Verify the custom ALIAS against the current zone and remove only that override using its saved ID. Confirm DNS, TLS, homepage, saved projects and dashboard login after propagation. Keep Railway serving during cache expiry. Never delete the zone or transfer the registration.
