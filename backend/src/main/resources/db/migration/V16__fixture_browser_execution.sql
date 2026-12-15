ALTER TABLE application_agent_tasks
    DROP CONSTRAINT ck_agent_task_type;

ALTER TABLE application_agent_tasks
    ADD CONSTRAINT ck_agent_task_type
    CHECK (task_type IN ('DISCOVER', 'PREPARE', 'EXECUTE_FIXTURE'));

ALTER TABLE application_agent_tasks
    ADD COLUMN cancel_requested BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX ix_agent_fixture_execution_ready
    ON application_agent_tasks(available_at, created_at)
    WHERE task_type = 'EXECUTE_FIXTURE' AND status IN ('QUEUED', 'RUNNING');

CREATE UNIQUE INDEX uq_agent_fixture_bundle_once
    ON application_agent_tasks(user_id, (payload->>'bundleId'))
    WHERE task_type = 'EXECUTE_FIXTURE';
