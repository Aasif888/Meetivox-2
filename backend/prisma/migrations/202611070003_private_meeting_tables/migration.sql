-- Meetivox uses verified NestJS endpoints and a private PostgreSQL connection.
-- These tables are not a Supabase browser/Data API interface.
-- Keep table-owner backend access; do not FORCE RLS or grant browser policies.
-- Existing unrelated tables, project-wide defaults and service_role are untouched.
BEGIN;
DO $private_tables$
DECLARE
  table_name text;
  column_names text;
  api_role text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['Meeting','MeetingParticipant','Recording','RecordingWebhook','MeetingGuest','MeetingAccess','MeetingAdmission','MeetingRateLimit','_prisma_migrations'] LOOP
    IF to_regclass(format('public.%I', table_name)) IS NULL THEN
      CONTINUE;
    END IF;
    -- A Prisma owner connection continues to work after RLS is enabled.
    -- Abort instead of silently locking out a differently configured backend.
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname=current_user
      WHERE c.oid=to_regclass(format('public.%I',table_name))
        AND (c.relowner=r.oid OR r.rolbypassrls OR r.rolsuper)
    ) THEN
      RAISE EXCEPTION 'Use the existing table-owner migration connection; review backend role before enabling RLS.';
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    SELECT string_agg(quote_ident(attname), ',') INTO column_names
      FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',table_name)) AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC', table_name);
    EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC', column_names, table_name);
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %I', table_name, api_role);
        EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM %I', column_names, table_name, api_role);
      END IF;
    END LOOP;
  END LOOP;
END
$private_tables$;
COMMIT;
