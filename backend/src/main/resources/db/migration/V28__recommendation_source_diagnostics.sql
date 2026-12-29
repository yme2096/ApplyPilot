ALTER TABLE personal_job_recommendations
    ADD COLUMN source_diagnostics JSONB NOT NULL DEFAULT '[]'::jsonb;
