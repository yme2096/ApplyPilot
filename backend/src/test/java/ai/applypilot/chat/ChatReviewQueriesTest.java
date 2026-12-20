package ai.applypilot.chat;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ChatReviewQueriesTest {
    @Test void recognizesOwnerScopedReadRequests() {
        assertTrue(ChatReviewQueries.daily("Show my daily results"));
        assertTrue(ChatReviewQueries.daily("View today's Autopilot summary"));
        assertTrue(ChatReviewQueries.pending("Show pending applications"));
        assertTrue(ChatReviewQueries.historical("Download historical resumes"));
        assertEquals("Example Labs",ChatReviewQueries.company("Show my resume for Example Labs."));
        assertEquals("Example Labs",ChatReviewQueries.company("Download my Example Labs resume"));
        assertEquals("Acme",ChatReviewQueries.company("Show the resume I submitted to Acme"));
        assertEquals("",ChatReviewQueries.company("List my resumes"));
        assertEquals("",ChatReviewQueries.company("Download historical resumes"));
        assertEquals("",ChatReviewQueries.company("Show my saved resumes"));
    }
    @Test void dailyActivityUsesOwnedCounts() {
        var user=UUID.randomUUID();
        var jdbc=mock(JdbcTemplate.class);
        when(jdbc.queryForMap(contains("WHERE user_id=?"), eq(user)))
            .thenReturn(Map.of("discovered",3,"prepared",2,"attention",1,"pending",4));
        String result=ChatReviewQueries.activity(jdbc,user);
        assertTrue(result.contains("Drafts prepared 2"));
        assertTrue(result.contains("Tasks needing attention 1"));
        assertTrue(result.contains("Discovery runs completed 3"));
    }
    @Test void materialsAreBoundToTheSameOwnerAndParameterizeCompany() {
        var user=UUID.randomUUID();
        var jdbc=mock(JdbcTemplate.class);
        ChatReviewQueries.materials(jdbc,user,"Example Labs",false,true);
        verify(jdbc).queryForList(contains("j.user_id=m.user_id"),eq(user),eq(user),
            eq("Example Labs"),eq("Example Labs"),eq(false),eq(true));
    }
}
