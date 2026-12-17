CREATE UNIQUE INDEX uq_daily_activity_summary
    ON in_app_notifications(user_id, ((created_at AT TIME ZONE 'UTC')::date))
    WHERE kind = 'DAILY_SUMMARY';
