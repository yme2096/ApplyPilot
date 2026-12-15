package ai.applypilot.agent;

import ai.applypilot.bundles.ApplicationBundle;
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
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ApplicationAgentFixtureQueueTest {
    @SuppressWarnings({"rawtypes","unchecked"})
    @Test void fixture_execution_is_owner_scoped_synthetic_and_bundle_idempotent() {
        UUID user=UUID.randomUUID(),bundleId=UUID.randomUUID(),resumeId=UUID.randomUUID(),taskId=UUID.randomUUID();
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        doReturn(Map.of("email","fixture-candidate@example.test","full_name","Fixture Candidate","phone","000-000-0000"))
                .when(jdbc).queryForMap(anyString(),any(Object[].class));
        ApplicationBundle bundle=mock(ApplicationBundle.class);
        when(bundle.getStatus()).thenReturn("READY");when(bundle.getResumeId()).thenReturn(resumeId);
        when(bundle.getResumeVersionNumber()).thenReturn(2);when(bundle.isCertificationsApproved()).thenReturn(true);
        when(bundle.getId()).thenReturn(bundleId);
        ApplicationBundleRepository repo=mock(ApplicationBundleRepository.class);
        when(repo.findByIdAndUserId(bundleId,user)).thenReturn(Optional.of(bundle));
        FixtureBrowserExecutorClient executor=mock(FixtureBrowserExecutorClient.class);when(executor.enabled()).thenReturn(true);
        when(jdbc.query(contains("INSERT INTO application_agent_tasks"),any(RowMapper.class),any(),any(),any(),any()))
                .thenReturn(java.util.List.of(taskId));
        ApplicationAgentService service=new ApplicationAgentService(jdbc,new ObjectMapper(),
                mock(PublicJobDiscoveryService.class),mock(SavedJobRepository.class),mock(JobMatchService.class),
                mock(ResumeService.class),mock(BundleService.class),repo,mock(AgentResourceBudget.class),
                executor,false,true,false);

        UUID result=service.queueFixtureExecution(user,new ApplicationAgentService.FixtureExecutionRequest("fixture-key-001",bundleId,"greenhouse","STANDARD"));

        assertEquals(taskId,result);
        verify(jdbc).query(contains("INSERT INTO application_agent_tasks"),any(RowMapper.class),any(),eq(user),eq("fixture-key-001"),contains(bundleId.toString()));
    }

    @Test void fixture_execution_rejects_real_accounts_before_queueing() {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        doReturn(Map.of("email","real.person@example.com","full_name","Candidate","phone","123"))
                .when(jdbc).queryForMap(anyString(),any(Object[].class));
        var service=service(jdbc,mock(ApplicationBundleRepository.class),true);
        assertThrows(ResponseStatusException.class,()->service.queueFixtureExecution(UUID.randomUUID(),
                new ApplicationAgentService.FixtureExecutionRequest("key-real-001",UUID.randomUUID(),"lever","STANDARD")));
        verify(jdbc,never()).update(startsWith("INSERT INTO application_agent_tasks"),any(Object[].class));
    }

    @Test void fixture_execution_requires_ready_bundle() {
        UUID user=UUID.randomUUID(),bundleId=UUID.randomUUID();
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        doReturn(Map.of("email","fixture-candidate@example.test","full_name","Fixture Candidate","phone","000-000-0000"))
                .when(jdbc).queryForMap(anyString(),any(Object[].class));
        ApplicationBundle bundle=mock(ApplicationBundle.class);when(bundle.getStatus()).thenReturn("DRAFT");
        ApplicationBundleRepository repo=mock(ApplicationBundleRepository.class);when(repo.findByIdAndUserId(bundleId,user)).thenReturn(Optional.of(bundle));
        var service=service(jdbc,repo,true);
        assertThrows(ResponseStatusException.class,()->service.queueFixtureExecution(user,
                new ApplicationAgentService.FixtureExecutionRequest("key-draft-001",bundleId,"lever","STANDARD")));
        verify(jdbc,never()).update(startsWith("INSERT INTO application_agent_tasks"),any(Object[].class));
    }

    private static ApplicationAgentService service(JdbcTemplate jdbc,ApplicationBundleRepository repo,boolean enabled) {
        var client=mock(FixtureBrowserExecutorClient.class);when(client.enabled()).thenReturn(enabled);
        return new ApplicationAgentService(jdbc,new ObjectMapper(),mock(PublicJobDiscoveryService.class),
                mock(SavedJobRepository.class),mock(JobMatchService.class),mock(ResumeService.class),
                mock(BundleService.class),repo,mock(AgentResourceBudget.class),client,false,true,false);
    }
}
