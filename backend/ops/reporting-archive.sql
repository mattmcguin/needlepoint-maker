-- Run once as the owner after reporting-reader.sql. Never grant writes to the dashboard.
BEGIN;
SET LOCAL lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS needlepoint_reporting.vercel_days (
  day date PRIMARY KEY, views integer NOT NULL CHECK(views >= 0),
  visitors integer NOT NULL CHECK(visitors >= 0), imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS needlepoint_reporting.trial_samples (
  sampled_at timestamptz PRIMARY KEY, views integer NOT NULL CHECK(views >= 0),
  sessions integer NOT NULL CHECK(sessions >= 0), conversions integer NOT NULL CHECK(conversions >= 0),
  exports integer NOT NULL CHECK(exports >= 0)
);
REVOKE ALL ON needlepoint_reporting.vercel_days, needlepoint_reporting.trial_samples FROM PUBLIC;
GRANT SELECT ON needlepoint_reporting.vercel_days, needlepoint_reporting.trial_samples TO needlepoint_dashboard;
COMMIT;
