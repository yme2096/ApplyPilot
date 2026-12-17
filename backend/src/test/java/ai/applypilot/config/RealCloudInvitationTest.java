package ai.applypilot.config;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RealCloudInvitationTest {
    private final JdbcTemplate jdbc=mock(JdbcTemplate.class);
    private final String token="a".repeat(43);
    private final CardlessPolicy policy=new CardlessPolicy("", "s".repeat(48), jdbc, true);

    @Test void invalidInvitationsNeverReachTheDatabase() {
        assertThrows(ResponseStatusException.class,()->policy.requireInvitation("person@example.com","short"));
        verifyNoInteractions(jdbc);
    }
    @Test void requiresAnUnexpiredEmailBoundSingleUseToken() {
        when(jdbc.queryForObject("SELECT count(*) FROM users",Integer.class)).thenReturn(1);
        when(jdbc.update(anyString(),eq("person@example.com"),anyString())).thenReturn(0);
        assertThrows(ResponseStatusException.class,()->policy.requireInvitation("Person@Example.com",token));
        when(jdbc.update(anyString(),eq("person@example.com"),anyString())).thenReturn(1);
        assertDoesNotThrow(()->policy.requireInvitation("Person@Example.com",token));
        verify(jdbc,never()).update(anyString(),eq("Person@Example.com"),anyString());
    }
    @Test void syntheticPilotStillRejectsRealIdentities() {
        var pilot=new CardlessPolicy("i".repeat(48),"s".repeat(48),jdbc,false);
        assertThrows(ResponseStatusException.class,()->pilot.requireInvitation("person@example.com","i".repeat(48)));
        assertDoesNotThrow(()->pilot.requireInvitation("fiction@example.test","i".repeat(48)));
    }
}
