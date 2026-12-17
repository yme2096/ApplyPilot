package ai.applypilot.jobs;

import org.junit.jupiter.api.Test;
import java.time.Instant;
import static org.junit.jupiter.api.Assertions.*;

class PublishedDeadlineTest {
    @Test void acceptsExplicitDatesAndOffsets() {
        assertEquals(Instant.parse("2028-06-30T23:59:59Z"), JobIngestionService.parsePublishedDeadline("2028-06-30"));
        assertEquals(Instant.parse("2028-06-30T12:00:00Z"), JobIngestionService.parsePublishedDeadline("2028-06-30T17:30:00+05:30"));
    }

    @Test void leavesMissingInvalidAndUnzonedTimesUnknown() {
        for (String value : new String[]{null, "", "2028-02-30", "2028-06-30T12:00:00", "soon"})
            assertNull(JobIngestionService.parsePublishedDeadline(value));
    }
}
