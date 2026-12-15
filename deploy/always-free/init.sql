-- Runs only in a new Postgres data directory. Keep the bootstrap role out of Spring.
\set ON_ERROR_STOP on
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $init$
BEGIN
    EXECUTE format('CREATE ROLE cloud_app LOGIN PASSWORD %L',
                   pg_read_file('/run/secrets/db_password'));
END;
$init$;
GRANT CONNECT ON DATABASE cloud_synthetic TO cloud_app;
GRANT USAGE, CREATE ON SCHEMA public TO cloud_app;
