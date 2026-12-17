CREATE TABLE agent_master_resume (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    resume_id UUID NOT NULL REFERENCES resumes(id),
    resume_version INTEGER NOT NULL CHECK (resume_version > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
