package ai.applypilot.agent;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/** Only published or candidate-entered deadlines are eligible for reminders. */
@Service
public class JobDeadlineReminders {
    private final JdbcTemplate jdbc;
    private final boolean schedulerEnabled;
    private final boolean syntheticOnly;

    public JobDeadlineReminders(JdbcTemplate jdbc,
            @Value("${app.agent.scheduler.enabled:true}") boolean schedulerEnabled,
            @Value("${app.agent.synthetic-only:false}") boolean syntheticOnly) {
        this.jdbc = jdbc;
        this.schedulerEnabled = schedulerEnabled;
        this.syntheticOnly = syntheticOnly;
    }

    @Scheduled(fixedDelayString="${app.agent.deadline-poll-ms:3600000}", initialDelayString="${app.agent.scheduler.initial-delay-ms:15000}")
    public void scheduled() {
        if (schedulerEnabled) sync();
    }

    public void sync() {
        jdbc.update("""
            INSERT INTO in_app_notifications(user_id,kind,title,body)
            SELECT j.user_id,'JOB_DEADLINE','Application deadline approaching',
              j.title || ' · ' || j.id::text || ' · ' || j.deadline_at::text
            FROM saved_jobs j JOIN users u ON u.id=j.user_id
            LEFT JOIN user_notification_preferences p ON p.user_id=j.user_id
            WHERE j.status='saved' AND j.deadline_at > CURRENT_TIMESTAMP
              AND j.deadline_at <= CURRENT_TIMESTAMP + INTERVAL '7 days'
              AND COALESCE(p.preparation_reminders,TRUE)
              AND (?=FALSE OR lower(u.email) LIKE '%@example.test')
              AND NOT EXISTS(SELECT 1 FROM application_tracking a WHERE a.job_id=j.id
                AND a.user_id=j.user_id AND a.status IN ('APPLIED','SHORTLISTED','INTERVIEW','REJECTED','OFFER','WITHDRAWN'))
            ON CONFLICT (user_id,body) WHERE kind='JOB_DEADLINE' DO NOTHING
            """, syntheticOnly);
    }
}
