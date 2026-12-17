-- Extend the existing allowlist without changing any stored action records.
ALTER TABLE conversation_confirmed_actions
    DROP CONSTRAINT ck_confirmed_action_type,
    ADD CONSTRAINT ck_confirmed_action_type CHECK (action_type IN (
        'IMPORT_JOB_URL', 'IMPORT_GREENHOUSE', 'IMPORT_LEVER', 'IMPORT_RSS',
        'CREATE_BUNDLE', 'UPDATE_PROFILE', 'TAILOR_RESUME', 'CREATE_APPLICATION',
        'UPDATE_APPLICATION_STATUS', 'AGENT_DISCOVER', 'AGENT_PREPARE_ELIGIBLE',
        'AGENT_STOP', 'AGENT_RESUME'
    ));
