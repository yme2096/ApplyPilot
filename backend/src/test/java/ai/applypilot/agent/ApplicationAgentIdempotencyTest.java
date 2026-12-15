package ai.applypilot.agent;

import ai.applypilot.bundles.ApplicationBundleRepository;
import ai.applypilot.bundles.BundleService;
import ai.applypilot.jobs.JobMatchService;
import ai.applypilot.jobs.PublicJobDiscoveryService;
import ai.applypilot.jobs.SavedJobRepository;
import ai.applypilot.resume.ResumeService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ApplicationAgentIdempotencyTest {
    @SuppressWarnings({"rawtypes", "unchecked"})
    @Test
    void duplicateDiscoveryKeyReturnsOriginalIdWithoutAbortingTransaction() {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        UUID user=UUID.randomUUID();
        AtomicInteger insertCount=new AtomicInteger();
        AtomicReference<UUID> insertedId=new AtomicReference<>();
        when(jdbc.query(contains("FROM application_agent_settings WHERE user_id=?"),any(RowMapper.class),eq(user)))
                .thenReturn(List.of());
        when(jdbc.query(startsWith("INSERT INTO application_agent_tasks"),any(RowMapper.class),any(),any(),any(),any(),any()))
                .thenAnswer(call->{
                    UUID id=call.getArgument(2);
                    if(insertCount.getAndIncrement()==0){insertedId.set(id);return List.of(id);}
                    return List.of();
                });
        when(jdbc.queryForObject(startsWith("SELECT id FROM application_agent_tasks"),eq(UUID.class),eq(user),eq("DISCOVER"),anyString()))
                .thenAnswer(call->insertedId.get());
        ApplicationAgentService service=new ApplicationAgentService(jdbc,new ObjectMapper(),
                mock(PublicJobDiscoveryService.class),mock(SavedJobRepository.class),mock(JobMatchService.class),
                mock(ResumeService.class),mock(BundleService.class),mock(ApplicationBundleRepository.class),
                mock(AgentResourceBudget.class),mock(FixtureBrowserExecutorClient.class),false,false,false);

        UUID first=service.queueDiscovery(user,"same-key-for-test");
        UUID second=service.queueDiscovery(user,"same-key-for-test");

        assertEquals(first,second);
        verify(jdbc,times(2)).query(startsWith("INSERT INTO application_agent_tasks"),any(RowMapper.class),any(),any(),any(),any(),any());
    }
}
