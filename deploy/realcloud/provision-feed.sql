-- Run as the isolated real workspace owner after Flyway completes.
-- The scheduler role must already exist and must never own application tables.
DO $$
BEGIN
  IF current_database() <> 'applypilot_real' OR current_user <> 'pilot_real'
     OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='pilot_feed')
     OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace
                AND relowner=(SELECT oid FROM pg_roles WHERE rolname='pilot_feed')) THEN
    RAISE EXCEPTION 'Unexpected database or scheduler role';
  END IF;
END $$;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM pilot_feed;
ALTER DEFAULT PRIVILEGES FOR ROLE pilot_real IN SCHEMA public REVOKE ALL ON TABLES FROM pilot_feed;
GRANT USAGE ON SCHEMA public TO pilot_feed;
GRANT SELECT,INSERT,UPDATE ON cardless_public_feed TO pilot_feed;
