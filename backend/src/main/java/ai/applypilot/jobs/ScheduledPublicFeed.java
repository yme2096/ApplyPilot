package ai.applypilot.jobs;

import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.Instant;

@Component
@Profile({"cardless", "realcloud"})
record ScheduledPublicFeed(JdbcTemplate jdbc) {
    record Snapshot(Instant at, String json) {}
    Snapshot latest() {
        return jdbc.query("""
            SELECT fetched_at,payload FROM cardless_public_feed
            WHERE source='arbeitnow' AND fetched_at BETWEEN now()-interval '25 hours' AND now()
            """, rs -> rs.next() ? new Snapshot(rs.getTimestamp(1).toInstant(),rs.getString(2)) : null);
    }
}
