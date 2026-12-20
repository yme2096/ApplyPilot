package ai.applypilot.agent;

import ai.applypilot.certifications.CertificationVaultService;
import ai.applypilot.config.CardlessPolicy;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class CardlessTickControllerTest {
    private final ApplicationAgentService agent=mock(ApplicationAgentService.class);
    private final AgentResourceBudget budget=mock(AgentResourceBudget.class);
    private final CardlessPolicy policy=mock(CardlessPolicy.class);
    private final JobDeadlineReminders deadlines=mock(JobDeadlineReminders.class);
    private final DailyActivitySummary summaries=mock(DailyActivitySummary.class);
    private final JdbcTemplate jdbc=mock(JdbcTemplate.class);
    private int waits;
    private final CardlessTickController controller = new CardlessTickController(policy,budget,jdbc,agent,
        mock(CertificationVaultService.class),deadlines,summaries) {
        @Override void waitForWorker() { waits++; }
    };

    private void claimTick() {
        when(budget.canScheduleDiscovery()).thenReturn(true);
        when(jdbc.update(contains("INSERT INTO cardless_ticks"),eq("run"))).thenReturn(1);
    }

    @Test void concurrent_discovery_does_not_finalize_the_summary_before_preparation() {
        claimTick();
        when(agent.processScheduledPreparation()).thenReturn(false,true);
        when(agent.scheduledWorkPending()).thenReturn(true,false);
        assertEquals("TICK_COMPLETED",controller.run("secret","run").get("status"));
        var order=inOrder(policy,agent,deadlines,summaries);
        order.verify(policy).requireScheduler("secret","run");
        order.verify(agent).recoverExpiredAttempts();
        order.verify(agent).enqueueScheduledDiscovery();
        order.verify(agent).processScheduledPreparation();
        order.verify(agent).scheduledWorkPending();
        order.verify(agent).processScheduledPreparation();
        order.verify(agent).scheduledWorkPending();
        order.verify(deadlines).sync();
        order.verify(summaries).sync();
        assertEquals(1,waits);
    }

    @Test void completed_invocation_is_never_replayed() {
        when(budget.canScheduleDiscovery()).thenReturn(true);
        when(jdbc.queryForObject(contains("finished_at IS NOT NULL"),eq(Boolean.class),eq("run"))).thenReturn(true);
        assertEquals("ALREADY_PROCESSED",controller.run("secret","run").get("status"));
        verifyNoInteractions(agent,deadlines,summaries);
    }

    @Test void insufficient_memory_blocks_a_new_tick() {
        assertThrows(ResponseStatusException.class,()->controller.run("secret","run"));
        verifyNoInteractions(jdbc,agent,deadlines,summaries);
    }

    @Test void pending_work_remains_bounded_and_honors_memory_pressure() {
        claimTick();
        when(budget.canScheduleDiscovery()).thenReturn(true,true,false);
        when(agent.scheduledWorkPending()).thenReturn(true);
        controller.run("secret","run");
        assertEquals(19,waits);
        verify(agent,times(1)).processScheduledPreparation();
        verify(summaries).sync();
    }
}
