package ai.applypilot.chat;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PrivateChatQueriesTest {
    @Test void routesPrivateQuestionsBeforeExternalInference() {
        assertEquals(PrivateChatQueries.Kind.NAME,PrivateChatQueries.classify("What is my name?"));
        assertEquals(PrivateChatQueries.Kind.SKILLS,PrivateChatQueries.classify("What skills do I have?"));
        assertEquals(PrivateChatQueries.Kind.PROFILE,PrivateChatQueries.classify("Show my profile"));
        assertEquals(PrivateChatQueries.Kind.AUTOPILOT,PrivateChatQueries.classify("What has Autopilot completed today?"));
        assertNull(PrivateChatQueries.classify("Which internships suit my profile?"));
        assertNull(PrivateChatQueries.classify("Which skills are required for this job?"));
        assertNull(PrivateChatQueries.classify("Find internships in India"));
    }
}
