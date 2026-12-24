package ai.applypilot.chat;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PublicGuidanceTopicTest {
    @Test void mapsOnlyGeneralQuestionsToFixedTopics() {
        assertEquals(GeminiChatProvider.PublicTopic.RESUME, ConversationController.publicGuidanceTopic("How should I improve my resume?"));
        assertEquals(GeminiChatProvider.PublicTopic.SEARCH, ConversationController.publicGuidanceTopic("Explain internship eligibility"));
        assertNull(ConversationController.publicGuidanceTopic("Update my resume"));
        assertNull(ConversationController.publicGuidanceTopic("Find my applications"));
    }
}
