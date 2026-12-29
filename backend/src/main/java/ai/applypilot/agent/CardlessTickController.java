package ai.applypilot.agent;

import ai.applypilot.certifications.CertificationVaultService;
import ai.applypilot.config.CardlessPolicy;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

/** No arbitrary URLs, user IDs, answers or employer actions in the scheduler protocol. */
@Profile({"cardless", "realcloud"})
@RestController
public class CardlessTickController {
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    private ai.applypilot.jobs.PersonalRecommendations recommendations;
    private final CardlessPolicy policy;
    private final AgentResourceBudget budget;
    private final JdbcTemplate jdbc;
    private final ApplicationAgentService agent;
    private final CertificationVaultService certificates;
    private final JobDeadlineReminders deadlines;
    private final DailyActivitySummary summaries;

    public CardlessTickController(CardlessPolicy policy, AgentResourceBudget budget, JdbcTemplate jdbc,
                                  ApplicationAgentService agent, CertificationVaultService certificates, JobDeadlineReminders deadlines,
                                  DailyActivitySummary summaries) {
        this.policy = policy;
        this.budget = budget;
        this.jdbc = jdbc;
        this.agent = agent;
        this.certificates = certificates;
        this.deadlines = deadlines;
        this.summaries = summaries;
    }

    @PostMapping("/api/agent/internal/cardless/tick")
    public Map<String, String> run(@RequestHeader(value="X-ApplyPilot-Tick",required=false) String secret,
                                   @RequestHeader(value="X-ApplyPilot-Invocation",required=false) String invocation) {
        policy.requireScheduler(secret, invocation);
        // Task starts are paced by the worker itself. A recently started task
        // must not reject a genuine scheduled delivery or its idempotent replay.
        if (!budget.canScheduleDiscovery()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        // Persist the lease across process restarts. Reclaim only interrupted runs.
        int claimed = jdbc.update("""
            INSERT INTO cardless_ticks(invocation) VALUES (?) ON CONFLICT(invocation) DO UPDATE SET started_at=now()
            WHERE cardless_ticks.finished_at IS NULL AND cardless_ticks.started_at < now()-interval '10 minutes'
            """, invocation);
        if (claimed == 0) {
            if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT finished_at IS NOT NULL FROM cardless_ticks WHERE invocation=?",Boolean.class,invocation)))
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
            return Map.of("status","ALREADY_PROCESSED");
        }
        jdbc.update("DELETE FROM cardless_windows WHERE expires_at < now()");
        certificates.syncAllReminders();
        agent.recoverExpiredAttempts();
        agent.enqueueScheduledDiscovery();
        // Drain a bounded batch while preserving the resource and pacing gates.
        long deadline = System.nanoTime() + java.time.Duration.ofSeconds(120).toNanos();
        for (int i=0; i<20 && System.nanoTime()<deadline; i++) {
            if (budget.canScheduleDiscovery()) agent.processScheduledPreparation();
            if (!agent.scheduledWorkPending()) break;
            if (i<19) {
                if (System.nanoTime()+java.time.Duration.ofSeconds(6).toNanos()>=deadline) break;
                try { waitForWorker(); }
                catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
                }
            }
        }
        // Include jobs imported during this invocation and let in-flight work
        // finish before writing the once-per-day summary, within the time limit.
        deadlines.sync();
        summaries.sync();
        if(recommendations!=null) recommendations.tick();
        jdbc.update("UPDATE cardless_ticks SET finished_at=now() WHERE invocation=?",invocation);
        return Map.of("status","TICK_COMPLETED");
    }

    void waitForWorker() throws InterruptedException { Thread.sleep(5500); }
}
