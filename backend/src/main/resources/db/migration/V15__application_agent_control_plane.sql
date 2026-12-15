CREATE TABLE application_agent_settings (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mode VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    paused BOOLEAN NOT NULL DEFAULT FALSE,
    discovery_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    auto_submission_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    daily_application_limit INTEGER NOT NULL DEFAULT 0,
    search_query VARCHAR(200) NOT NULL DEFAULT 'java internship',
    target_roles JSONB NOT NULL DEFAULT '["java developer intern","software engineer","backend engineer","full-stack engineer"]'::jsonb,
    target_locations JSONB NOT NULL DEFAULT '[]'::jsonb,
    graduation_year INTEGER,
    internships_only BOOLEAN NOT NULL DEFAULT TRUE,
    discovery_interval_minutes INTEGER NOT NULL DEFAULT 720,
    next_discovery_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_agent_mode CHECK (mode IN ('MANUAL','ASSISTED','AUTOPILOT')),
    CONSTRAINT ck_agent_daily_limit CHECK (daily_application_limit BETWEEN 0 AND 20),
    CONSTRAINT ck_agent_search_query CHECK (length(search_query) BETWEEN 2 AND 200),
    CONSTRAINT ck_agent_graduation_year CHECK (graduation_year IS NULL OR graduation_year BETWEEN 1950 AND 2100),
    CONSTRAINT ck_agent_discovery_interval CHECK (discovery_interval_minutes BETWEEN 60 AND 1440),
    CONSTRAINT ck_agent_submission_optin CHECK (NOT auto_submission_enabled OR (mode='AUTOPILOT' AND enabled))
);

CREATE TABLE application_agent_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_type VARCHAR(24) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'QUEUED',
    idempotency_key VARCHAR(180) NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    result JSONB,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    available_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lease_until TIMESTAMPTZ,
    last_error_code VARCHAR(80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ,
    CONSTRAINT uq_agent_task_idempotency UNIQUE(user_id, task_type, idempotency_key),
    CONSTRAINT ck_agent_task_type CHECK (task_type IN ('DISCOVER','PREPARE')),
    CONSTRAINT ck_agent_task_status CHECK (status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','NEEDS_ATTENTION','CANCELLED')),
    CONSTRAINT ck_agent_task_attempts CHECK (attempt_count >= 0 AND max_attempts BETWEEN 1 AND 5)
);
CREATE UNIQUE INDEX uq_agent_task_id_user ON application_agent_tasks(id, user_id);
CREATE INDEX ix_agent_task_ready ON application_agent_tasks(status, available_at, created_at)
    WHERE status IN ('QUEUED','RUNNING');
CREATE INDEX ix_agent_task_user_history ON application_agent_tasks(user_id, created_at DESC);

CREATE TABLE application_agent_activity (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id UUID,
    event_type VARCHAR(32) NOT NULL,
    result_code VARCHAR(80),
    safe_summary VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_agent_activity_task_owner FOREIGN KEY(task_id, user_id)
        REFERENCES application_agent_tasks(id, user_id) ON DELETE SET NULL (task_id)
);
CREATE INDEX ix_agent_activity_user_date ON application_agent_activity(user_id, created_at DESC);
