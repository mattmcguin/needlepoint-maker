-- Run once as the owner, only against the existing production database.
-- The login is initially disabled. Set the password and enable login separately.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '3s';
CREATE ROLE needlepoint_dashboard NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB
  NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 3;
ALTER ROLE needlepoint_dashboard SET default_transaction_read_only = on;
ALTER ROLE needlepoint_dashboard SET statement_timeout = '12s';
ALTER ROLE needlepoint_dashboard SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE needlepoint_dashboard SET search_path = pg_catalog, needlepoint_reporting;
CREATE SCHEMA needlepoint_reporting;
REVOKE ALL ON SCHEMA needlepoint_reporting FROM PUBLIC;
CREATE VIEW needlepoint_reporting.events WITH (security_barrier = true) AS
  SELECT encode(sha256(convert_to(anonymous_id,'UTF8')), 'hex') AS anonymous_id,
         encode(sha256(convert_to(session_id,'UTF8')), 'hex') AS session_id,
         (CASE WHEN coalesce(nullif(rtrim(path,'/'),''),'/') IN (
                       '/',
                       '/tools/needlepoint-mesh-calculator',
                       '/guides/photo-to-needlepoint',
                       '/guides/choosing-needlepoint-mesh',
                       '/guides/prepare-photo-for-needlepoint',
                       '/examples/bear-photo-to-needlepoint',
                       '/about',
                       '/privacy',
                       '/feedback',
                       '/support'
                     ) THEN path ELSE '/other/' END)::varchar(300) AS path,
         occurred_at, event_name,
         jsonb_strip_nulls(jsonb_build_object(
           'deviceClass', properties->>'deviceClass', 'device', properties->>'device',
           'referrerDomain', properties->>'referrerDomain',
           'utmSource', properties->>'utmSource', 'utmMedium', properties->>'utmMedium',
           'utmCampaign', properties->>'utmCampaign', 'utmTerm', properties->>'utmTerm',
           'utmContent', properties->>'utmContent', 'ref', properties->>'ref',
           'exportType', properties->>'exportType', 'response', properties->>'response',
           'reason', properties->>'reason', 'errorCode', properties->>'errorCode',
           'country', properties->>'country', 'region', properties->>'region', 'city', properties->>'city',
           'browser', properties->>'browser', 'os', properties->>'os', 'engine', properties->>'engine',
           'browserVersion', properties->>'browserVersion', 'osVersion', properties->>'osVersion',
           'hostname', properties->>'hostname', 'scriptVersion', properties->>'scriptVersion'
         )) AS properties
  FROM public.analytics_events
  UNION ALL
  SELECT encode(sha256(convert_to(anonymous_id,'UTF8')), 'hex'), 'feedback:' || id, '/', created_at,
         'feedback_submitted', jsonb_build_object('feedbackCategory', feedback_type || ' · ' || coalesce(sentiment,'unrated'))
  FROM public.feedback
  UNION ALL
  SELECT encode(sha256(convert_to(anonymous_id,'UTF8')), 'hex'), 'intent:' || id, '/', created_at,
         'feature_requested', jsonb_build_object('feature', selected_option)
  FROM public.intent_responses;
REVOKE ALL ON needlepoint_reporting.events FROM PUBLIC;
GRANT USAGE ON SCHEMA needlepoint_reporting TO needlepoint_dashboard;
GRANT SELECT ON needlepoint_reporting.events TO needlepoint_dashboard;
SET LOCAL ROLE needlepoint_dashboard;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public','needlepoint_reporting') AND c.relkind IN ('r','p','v','m')
      AND (has_table_privilege(c.oid,'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
        OR (n.nspname='public' AND has_any_column_privilege(c.oid,'SELECT, INSERT, UPDATE')))
  ) OR has_schema_privilege('public','CREATE') OR has_schema_privilege('needlepoint_reporting','CREATE')
    OR has_database_privilege(current_database(),'CREATE') THEN
    RAISE EXCEPTION 'Reporting access exceeds the read-only view';
  END IF;
END $$;
SELECT current_user, count(*) AS rows_visible, min(occurred_at), max(occurred_at)
FROM needlepoint_reporting.events;
COMMIT;
