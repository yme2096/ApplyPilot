CREATE TABLE conversation_confirmed_actions (
    id UUID PRIMARY KEY,
    conversation_id UUID NOT NULL,
    user_id UUID NOT NULL,
    action_key UUID NOT NULL,
    action_type VARCHAR(32) NOT NULL,
    request_json TEXT NOT NULL,
    status VARCHAR(20) NOT NULL,
    result_json TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ,
    CONSTRAINT uq_conversation_action_key UNIQUE (conversation_id, action_key),
    CONSTRAINT fk_confirmed_action_conversation FOREIGN KEY (conversation_id, user_id)
        REFERENCES conversations(id, user_id) ON DELETE CASCADE,
    CONSTRAINT ck_confirmed_action_status CHECK (status IN ('PENDING', 'COMPLETED')),
    CONSTRAINT ck_confirmed_action_type CHECK (action_type IN ('IMPORT_JOB_URL', 'IMPORT_GREENHOUSE', 'IMPORT_LEVER', 'IMPORT_RSS', 'CREATE_BUNDLE', 'UPDATE_PROFILE', 'TAILOR_RESUME', 'CREATE_APPLICATION', 'UPDATE_APPLICATION_STATUS'))
);

CREATE INDEX idx_confirmed_actions_user_created ON conversation_confirmed_actions(user_id, created_at DESC);
