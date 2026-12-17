package ai.applypilot.identity;

import ai.applypilot.config.CardlessPolicy;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RealAuthBudgetTest {
    @Test void limitsAcrossIngressPeersAndHashesTheEmail() {
        var policy=mock(CardlessPolicy.class);
        when(policy.increment(eq("applypilot:real:auth:global"),eq(60))).thenReturn(9L);
        when(policy.increment(startsWith("applypilot:real:auth:email:"),eq(60))).thenReturn(9L);
        assertThrows(ResponseStatusException.class,()->new RealAuthBudget(policy).check("Person@example.com"));
        verify(policy).increment(matches("applypilot:real:auth:email:[a-f0-9]{64}"),eq(60));
    }
    @Test void rejectsGlobalExhaustionEvenForNewEmail() {
        var policy=mock(CardlessPolicy.class);
        when(policy.increment(eq("applypilot:real:auth:global"),eq(60))).thenReturn(121L);
        when(policy.increment(startsWith("applypilot:real:auth:email:"),eq(60))).thenReturn(1L);
        assertThrows(ResponseStatusException.class,()->new RealAuthBudget(policy).check("person@example.com"));
    }
}
