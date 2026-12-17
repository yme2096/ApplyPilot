-- Deadline notifications use a stable job-and-deadline key in body.
CREATE UNIQUE INDEX uq_job_deadline_notification
    ON in_app_notifications(user_id, body) WHERE kind = 'JOB_DEADLINE';
