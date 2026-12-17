CREATE TABLE cardless_windows (
    bucket text PRIMARY KEY,
    expires_at timestamptz NOT NULL,
    hits bigint NOT NULL DEFAULT 1
);
CREATE INDEX cardless_windows_expires ON cardless_windows(expires_at);

CREATE TABLE cardless_ticks (
    invocation varchar(64) PRIMARY KEY,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);

CREATE TABLE cardless_public_feed (
    source text PRIMARY KEY CHECK (source = 'arbeitnow'),
    payload text NOT NULL CHECK (octet_length(payload) BETWEEN 1 AND 12000000),
    fetched_at timestamptz NOT NULL,
    entry_count integer NOT NULL CHECK (entry_count > 0)
);
-- Synthetic isolation also applies to non-HTTP paths.
ALTER TABLE users ADD CONSTRAINT pilot_test_identity CHECK (lower(email) ~ '^[a-z0-9._+-]+@example[.]test$');
