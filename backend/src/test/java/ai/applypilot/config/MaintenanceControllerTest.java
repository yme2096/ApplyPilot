package ai.applypilot.config;

import ai.applypilot.agent.AgentResourceBudget;
import ai.applypilot.agent.ApplicationAgentService;
import ai.applypilot.ai.LanguageModelProvider;
import ai.applypilot.jobs.PublicJobDiscoveryService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class MaintenanceControllerTest {
    JdbcTemplate jdbc=mock(JdbcTemplate.class);
    ApplicationAgentService agent=mock(ApplicationAgentService.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<LanguageModelProvider> models=mock(ObjectProvider.class);
    MaintenanceController controller=new MaintenanceController(jdbc,agent,
        mock(PublicJobDiscoveryService.class),mock(AgentResourceBudget.class),models,true,true,"postgres");
    Authentication auth=mock(Authentication.class);
    UUID user=UUID.randomUUID();

    @Test void contact_is_scoped_to_authenticated_owner_and_rejects_unknown_components() {
        when(auth.getPrincipal()).thenReturn(user);
        assertThrows(ResponseStatusException.class,()->controller.contact(auth,"OTHER"));
        verifyNoInteractions(jdbc);
        assertEquals("RECORDED",controller.contact(auth,"WINDOWS_BRIDGE").get("status"));
        verify(jdbc).update(contains("ON CONFLICT"),eq(user),eq("WINDOWS_BRIDGE"));
    }

    @Test void retry_delegates_with_owner_and_never_accepts_an_owner_from_the_request() {
        UUID task=UUID.randomUUID();
        when(auth.getPrincipal()).thenReturn(user);
        assertEquals("QUEUED",controller.retry(auth,task).get("status"));
        verify(agent).retryPreparation(user,task);
    }

    @Test void refresh_uses_a_bounded_idempotency_window() {
        when(auth.getPrincipal()).thenReturn(user);
        when(agent.queueDiscovery(eq(user),startsWith("maintenance:discover:"))).thenReturn(UUID.randomUUID());
        assertEquals("QUEUED",controller.refresh(auth).get("status"));
        verify(agent).queueDiscovery(eq(user),startsWith("maintenance:discover:"));
    }
}
