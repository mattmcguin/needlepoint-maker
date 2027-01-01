# Needlepoint Maker hosting and private analytics

Use the latest `main` for deployments. The old trial branch targets retired resources. As of January 1, 2027, Vercel serves https://needlepointmaker.com and manages DNS and registration. No domain cutover is scheduled.

## Services

- `needlepoint-api` runs product ingestion and the private dashboard on Railway. The existing database is `Postgres`. The static login at https://needlepointmaker.com/analytics fetches its protected HTML, scripts and data from https://api.needlepointmaker.com/analytics/ using a host-only, Secure, HttpOnly, SameSite=Strict session cookie. Only the exact website origin can sign in. Sessions end after eight hours, on logout or when the API restarts. Use the existing password in `DASHBOARD_PASSWORD` on the API service. Never put it in client code or logs.
- `needlepoint-web` is the [Railway Website preview](https://needlepoint-web-production.up.railway.app/). The preview is no-index, skips event collection and feedback submission, and opens analytics on the canonical domain. Use a sample project for tests. Browser storage is specific to the origin.
- The trial ended early at the owner's request. The separate insights service and PreviewDB were retired. The detached preview volume is retained for recovery. Preview events were test data and were excluded from production reports.

## Reporting

The dashboard uses `HISTORY_DATABASE_URL` with the dedicated `needlepoint_dashboard` role, a single connection and read-only transactions. It reads the masked event view, imported Vercel totals and archived trial samples. Keep the product database connection separate. Never give this role write access. The one-time SQL in `backend/ops/reporting-reader.sql` and `backend/ops/reporting-archive.sql` is already applied. Update the view's path allowlist for new public routes.

The event history starts August 30, 2026 and follows the 365-day retention policy. Richer audience fields started December 31 at 23:11 UTC. One production verification view used campaign source `release_check`. OS version labels follow what the browser reports. Windows 10 and 11 share a reporting group. Earlier unrecorded fields cannot be reconstructed.

Production history includes comparisons for complete matched UTC days. The Vercel series is a snapshot. To add missing days, run `node scripts/sync-vercel.mjs` from an authorized Mac with both CLIs authenticated. It reads the preceding 30 complete UTC days and inserts only missing daily totals via Railway SSH. No Vercel credential is stored in the service. The trial archive holds 18 hourly samples of overlapping 24-hour totals. Do not sum these samples. The separate sampler has stopped.

## Verification before any future cutover

Run in a clean checkout of main. The network check uses public endpoints and an authenticated reporting session. It does not send page views or write event data.

```sh
node --test tests/*.test.cjs
(cd backend && npm run check)
railway run --no-local -p 4a692c27-6032-403d-bad5-2b148d7ccdbb -e production -s needlepoint-api -- node scripts/check-railway.mjs
```

Run `node scripts/build-site.mjs` in a clean checkout with an empty or absent `dist/` to build the isolated preview. Upload only the contents of `dist/` using a Railway CLI with Website support. The public site uses the Vercel rewrite for `/analytics` today and the packaged `_redirects` rule on Railway. Both keep the page and its login on the main domain.

For a future switch, obtain the owner's go-ahead. Use a clean build with `--production`, review the privacy notice for the hosting change, and check indexing, analytics, feedback and assets before routing traffic. Preserve the exact HTTPS apex origin for local projects. Verify ownership, TLS, prior DNS settings and rollback. Keep registration and DNS at Vercel and leave the API record alone. Check the custom domain, saved projects and authentication after the switch. The preview build is unsuitable for live traffic.
