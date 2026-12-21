CREATE TABLE user_component_contacts (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    component VARCHAR(16) NOT NULL CHECK (component IN ('WINDOWS_BRIDGE','CHROME_EXTENSION')),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, component)
);
