package ai.applypilot.agent;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** A bounded, preference-aware summary produced by the existing nightly tick. */
@Service
public class DailyActivitySummary {
    private final JdbcTemplate jdbc;
    private final boolean syntheticOnly;
    public DailyActivitySummary(JdbcTemplate jdbc,@Value("${app.agent.synthetic-only:false}") boolean syntheticOnly) {
        this.jdbc=jdbc; this.syntheticOnly=syntheticOnly;
    }
    public void sync() {
        jdbc.update("""
            INSERT INTO in_app_notifications(user_id,kind,title,body)
            SELECT s.user_id,'DAILY_SUMMARY','Daily application activity',
              'Last 24 hours: ' || counts.discovered || ' discovery runs, ' ||
              counts.prepared || ' prepared drafts, ' || counts.attention || ' tasks needing attention, ' ||
              counts.pending || ' tasks still pending.'
            FROM application_agent_settings s JOIN users u ON u.id=s.user_id
            LEFT JOIN user_notification_preferences p ON p.user_id=s.user_id
            CROSS JOIN LATERAL (
              SELECT count(*) FILTER (WHERE task_type='DISCOVER' AND status='SUCCEEDED') discovered,
                count(*) FILTER (WHERE task_type='PREPARE' AND status='SUCCEEDED') prepared,
                count(*) FILTER (WHERE status IN ('NEEDS_ATTENTION','FAILED')) attention,
                count(*) FILTER (WHERE status IN ('QUEUED','RUNNING')) pending
              FROM application_agent_tasks t WHERE t.user_id=s.user_id
                AND t.updated_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours'
            ) counts
            WHERE s.enabled AND NOT s.paused AND s.mode='AUTOPILOT'
              AND COALESCE(p.status_changes,TRUE)
              AND (?=FALSE OR lower(u.email) LIKE '%@example.test')
            ON CONFLICT DO NOTHING
            """,syntheticOnly);
    }
}
