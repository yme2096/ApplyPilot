CREATE TABLE recruiter_guest_sessions (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX ix_recruiter_guest_expiry ON recruiter_guest_sessions(expires_at);
