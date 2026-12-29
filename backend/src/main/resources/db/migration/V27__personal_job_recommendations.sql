-- Recommendation snapshots are separate from saved jobs and application history.
CREATE TABLE personal_job_recommendations (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    fingerprint CHAR(64) NOT NULL,
    payload JSONB NOT NULL DEFAULT '[]',
    categories JSONB NOT NULL DEFAULT '[]',
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    next_run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lease_until TIMESTAMPTZ,
    error_code VARCHAR(40),
    CHECK (status IN ('QUEUED','RUNNING','READY','FAILED'))
);
CREATE INDEX ix_personal_recommendations_due ON personal_job_recommendations(next_run_at, status);
